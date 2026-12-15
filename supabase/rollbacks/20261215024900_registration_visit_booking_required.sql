-- Proposal only. Requires separate SQL review and approval. Do not run on a shared database for QA.
begin;
set local search_path = '';
set local lock_timeout = '3s';
set local statement_timeout = '45s';

-- Restore only on the reviewed post-image, after rolling the client back. Durable bookings,
-- history and receipts stay in place. This restores the pre-change admission policy.
do $guard$
declare
  v_fn record;
  v_oid regprocedure;
begin
  for v_fn in select * from (values
    ('dashboard_private.save_registration_consultation_application_v1_impl(uuid,text,uuid,integer,text,uuid,timestamptz,uuid,boolean)',
     '5af086364cfebe9b8f20523a5309ae5805aab8cedc9d096e7c6b70dce1a01b88'),
    ('dashboard_private.save_registration_appointment_details_impl(uuid,uuid,text,timestamptz,text,uuid[],integer,text)',
     'c57650caec8690c522c6cfab0f7d5e810d6aae9faac388521fbf659e447683ea'),
    ('dashboard_private.save_registration_consultation_application_v2_impl(uuid,text,uuid,integer,text,uuid,timestamptz,uuid,boolean,text,text,text,uuid,integer)',
     '2bee1ea1f6f1c66d3d737a86d42560795126e85dfb87ed4052229191f6dc77af'),
    ('public.save_registration_visit_application_v1(uuid,uuid,integer,text,uuid,timestamptz,uuid,text,text,text,uuid,integer)',
     'f10c65f1e7b149e777c1a0c3b05377df7701f839eee38b722a69927ae1a30f20'),
    ('dashboard_private.require_booking_on_visit_completion_v1()',
     '274b02565b092e1063ed69ceaa693d3cab18befe7415046429a0f8f985577d32')
  ) expected(signature, digest) loop
    v_oid := pg_catalog.to_regprocedure(v_fn.signature);
    if v_oid is null or pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
        pg_catalog.pg_get_functiondef(v_oid), 'UTF8')), 'hex') is distinct from v_fn.digest
      or not exists (select 1 from pg_catalog.pg_proc p where p.oid = v_oid
        and p.proowner = 'postgres'::regrole) then
      raise exception 'registration_visit_dependency_drift: %', v_fn.signature using errcode='55000';
    end if;
  end loop;
end
$guard$;

do $guard$
begin
  if not exists (select 1 from pg_catalog.pg_trigger g
    where g.tgname='require_booking_on_visit_completion_v1'
      and g.tgrelid='public.ops_registration_consultations'::regclass
      and g.tgenabled='O' and not g.tgisinternal
      and pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
        pg_catalog.pg_get_triggerdef(g.oid),'UTF8')),'hex')
          ='fc2dedda6b0bd7a47cba0fa1250ced740c3ea3f31b2e2f7488caddd38b5cb6fb') then
    raise exception 'registration_visit_completion_guard_drift' using errcode='55000';
  end if;
end
$guard$;
drop trigger require_booking_on_visit_completion_v1 on public.ops_registration_consultations;
drop function dashboard_private.require_booking_on_visit_completion_v1();

do $writer$
declare
  v_source text := pg_catalog.pg_get_functiondef('dashboard_private.save_registration_appointment_details_impl(uuid,uuid,text,timestamptz,text,uuid[],integer,text)'::regprocedure);
  v_anchor text := $old$  if p_kind = 'visit_consultation' then
    if not pg_catalog.isfinite(p_scheduled_at)
      or (p_scheduled_at <> pg_catalog.date_trunc('minute', p_scheduled_at) and not exists (
        select 1 from public.ops_registration_appointments existing
        where existing.id=p_appointment_id and existing.task_id=p_task_id
          and existing.kind='visit_consultation' and existing.scheduled_at=p_scheduled_at
      ))
      or (v_place !~ '^(본관|별관)([[:space:]]+[^[:space:]].*)?$' and not exists (
        select 1 from public.ops_registration_appointments existing
        where existing.id=p_appointment_id and existing.task_id=p_task_id
          and existing.kind='visit_consultation' and existing.place=v_place
      )) then
      raise exception 'registration_visit_appointment_required' using errcode='22023';
    end if;
    if exists (
      select 1 from public.ops_registration_subject_tracks t
      where t.id = any(v_track_ids)
        and not dashboard_private.is_active_subject_director(t.director_profile_id, t.subject)
        -- Repair one imported review-only track without promoting it or assigning a director.
        and not (p_appointment_id is null and cardinality(v_track_ids)=1
          and t.director_profile_id is null and t.pipeline_status='migration_review'
          and t.migration_review_required and t.archived_at is null)
    ) then
      raise exception 'registration_director_not_allowed' using errcode='23514';
    end if;
  end if;

  if p_appointment_id is null then
    insert into public.ops_registration_appointments($old$;
begin
  if pg_catalog.length(v_source) - pg_catalog.length(pg_catalog.replace(v_source, v_anchor, ''))
      <> pg_catalog.length(v_anchor) then
    raise exception 'registration_visit_writer_drift' using errcode='55000';
  end if;
  execute pg_catalog.replace(v_source, v_anchor, $new$  if p_appointment_id is null then
    insert into public.ops_registration_appointments($new$);
end
$writer$;

CREATE OR REPLACE FUNCTION dashboard_private.save_registration_consultation_application_v1_impl(p_track_id uuid, p_mode text, p_director_profile_id uuid, p_expected_workflow_revision integer, p_request_key text, p_expected_consultation_id uuid, p_expected_consultation_updated_at timestamp with time zone, p_expected_director_profile_id uuid, p_cancel boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := (select auth.uid());
  v_key text := nullif(pg_catalog.btrim(p_request_key),'');
  v_mode text := nullif(pg_catalog.lower(pg_catalog.btrim(p_mode)),'');
  v_task_id uuid;
  v_track public.ops_registration_subject_tracks%rowtype;
  v_consultation public.ops_registration_consultations%rowtype;
  v_receipt dashboard_private.ops_registration_mutations%rowtype;
  v_fingerprint jsonb;
  v_response jsonb;
  v_previous text;
begin
  perform dashboard_private.assert_registration_actor_is_active_manager_v1(v_actor);
  if p_track_id is null or v_key is null or p_cancel is null
    or p_expected_workflow_revision is null or p_expected_workflow_revision < 1
    or (p_expected_consultation_id is null) <> (p_expected_consultation_updated_at is null)
    or not pg_catalog.isfinite(p_expected_consultation_updated_at)
    or (p_cancel and (p_expected_consultation_id is null or v_mode is not null
      or p_director_profile_id is not null or p_expected_director_profile_id is not null))
    or (not p_cancel and (v_mode is null or v_mode not in ('phone','visit') or p_director_profile_id is null))
  then
    raise exception 'registration_consultation_application_invalid' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_actor::text || ':' || v_key,0));
  select task.id into v_task_id from public.ops_tasks task
  join public.ops_registration_subject_tracks track on track.task_id=task.id
  where track.id=p_track_id and task.type='registration'
  for no key update of task;
  if not found then raise exception 'registration_track_not_found' using errcode = 'P0002'; end if;
  select t.* into v_track from public.ops_registration_subject_tracks t
  where t.id=p_track_id and t.task_id=v_task_id for update;
  if not found then raise exception 'registration_track_not_found' using errcode = 'P0002'; end if;
  perform dashboard_private.assert_registration_mutation_access(v_task_id, p_track_id, 'complete_consultation');
  if not p_cancel then
    perform dashboard_private.assert_registration_mutation_access(v_task_id, p_track_id, 'assign_director');
    perform dashboard_private.assert_registration_workflow_status_access(p_track_id,'consultation_requested');
  end if;

  v_fingerprint := pg_catalog.jsonb_build_object(
    'trackId',p_track_id,'mode',v_mode,'directorId',p_director_profile_id,'cancel',p_cancel,
    'expectedWorkflowRevision',p_expected_workflow_revision,'expectedDirectorId',p_expected_director_profile_id,
    'expectedConsultationId',p_expected_consultation_id,
    'expectedConsultationVersion',extract(epoch from p_expected_consultation_updated_at));
  select m.* into v_receipt from dashboard_private.ops_registration_mutations m
  where m.actor_id=v_actor and m.request_key=v_key;
  if found then
    if v_receipt.task_id is distinct from v_task_id
      or v_receipt.mutation_type is distinct from 'consultation_application_v1'
      or v_receipt.target_fingerprint is distinct from v_fingerprint then
      raise exception 'idempotency_key_reused' using errcode = '22023';
    end if;
    return v_receipt.response_payload;
  end if;

  if v_track.workflow_revision is distinct from p_expected_workflow_revision then
    raise exception 'registration_workflow_status_refresh_required' using errcode = '23514';
  end if;
  select c.* into v_consultation from public.ops_registration_consultations c
  where c.track_id=p_track_id and c.status in ('waiting','scheduled')
  for update nowait;
  if v_consultation.id is distinct from p_expected_consultation_id
    or v_consultation.updated_at is distinct from p_expected_consultation_updated_at
    or (not p_cancel and v_track.director_profile_id is distinct from p_expected_director_profile_id)
  then
    raise exception 'registration_consultation_fact_refresh_required' using errcode = '23514';
  end if;
  -- The legacy phone form permitted a scheduled phone call with no
  -- appointment. Only a genuine parent requires the appointment cancel RPC.
  if v_consultation.appointment_id is not null and (p_cancel or v_mode <> 'visit') then
    raise exception 'registration_consultation_appointment_requires_action' using errcode = '55000';
  end if;

  if p_cancel then
    update public.ops_registration_consultations c set status='canceled'
    where c.id=v_consultation.id returning c.* into v_consultation;
    select t.* into v_track from public.ops_registration_subject_tracks t where t.id=p_track_id;
  else
    if v_track.workflow_status not in ('inquiry','level_test_requested','level_test_completed','consultation_requested') then
      raise exception 'registration_consultation_progress_locked' using errcode = '55000';
    end if;
    if not dashboard_private.is_active_subject_director(p_director_profile_id,v_track.subject) then
      raise exception 'registration_director_not_allowed' using errcode = '23514';
    end if;
    v_previous := dashboard_private.effective_level_test_stage_v2(v_track.id,v_track.task_id,v_track.workflow_status,v_track.workflow_revision);
    update public.ops_registration_subject_tracks t
    set director_profile_id=p_director_profile_id,
        director_assignment_source=case when t.director_profile_id=p_director_profile_id then t.director_assignment_source else 'manual' end,
        director_assignment_rule_key=case when t.director_profile_id=p_director_profile_id then t.director_assignment_rule_key end,
        director_assigned_at=case when t.director_profile_id=p_director_profile_id then t.director_assigned_at else pg_catalog.now() end,
        workflow_status='consultation_requested',
        workflow_revision=t.workflow_revision + case when v_previous='consultation_requested' then 0 else 1 end,
        workflow_status_entered_at=case when v_previous='consultation_requested' then t.workflow_status_entered_at else pg_catalog.now() end,
        updated_at=pg_catalog.now()
    where t.id=p_track_id returning t.* into v_track;

    if v_consultation.id is null then
      insert into public.ops_registration_consultations(track_id,mode,status,director_profile_id,ready_at,ready_source,created_at)
      values (p_track_id,v_mode,'waiting',p_director_profile_id,
        case when v_mode='phone' then pg_catalog.now() end,
        case when v_mode='phone' then 'inquiry' end,pg_catalog.clock_timestamp())
      returning * into v_consultation;
    else
      update public.ops_registration_consultations c
      set mode=v_mode, director_profile_id=p_director_profile_id,
          status=case when c.appointment_id is null and c.mode<>v_mode then 'waiting' else c.status end,
          ready_at=case when v_mode='phone' then coalesce(c.ready_at,pg_catalog.now()) end,
          ready_source=case when v_mode='phone' then coalesce(c.ready_source,'inquiry') end
      where c.id=v_consultation.id returning c.* into v_consultation;
    end if;
    if v_previous <> 'consultation_requested' then
      perform dashboard_private.write_registration_track_event_v2(
        v_task_id,p_track_id,'registration_workflow_status_changed',v_previous,
        'consultation_requested','consultation_application',
        pg_catalog.jsonb_build_object('workflowStatus',v_track.workflow_status,'workflowRevision',v_track.workflow_revision),
        'user',null);
    end if;
  end if;

  perform dashboard_private.record_registration_fact_audit_v1(
    v_task_id,p_track_id,'consultation_application',
    pg_catalog.jsonb_build_object('consultationId',v_consultation.id,'mode',v_consultation.mode,
      'directorProfileId',v_consultation.director_profile_id,'status',v_consultation.status));
  v_response := pg_catalog.to_jsonb(v_consultation) || pg_catalog.jsonb_build_object(
    'workflow_status',v_track.workflow_status,'workflow_revision',v_track.workflow_revision);
  insert into dashboard_private.ops_registration_mutations(
    actor_id,request_key,task_id,mutation_type,target_fingerprint,response_payload)
  values(v_actor,v_key,v_task_id,'consultation_application_v1',v_fingerprint,v_response)
  on conflict (actor_id,request_key) do nothing;
  if not found then raise exception 'idempotency_key_reused' using errcode='22023'; end if;
  return v_response;
end;
$function$;

drop function public.save_registration_visit_application_v1(uuid,uuid,integer,text,uuid,timestamptz,uuid,text,text,text,uuid,integer);
drop function dashboard_private.save_registration_consultation_application_v2_impl(uuid,text,uuid,integer,text,uuid,timestamptz,uuid,boolean,text,text,text,uuid,integer);

do $guard$
declare
  v_fn record;
  v_oid regprocedure;
begin
  for v_fn in select * from (values
    ('dashboard_private.save_registration_consultation_application_v1_impl(uuid,text,uuid,integer,text,uuid,timestamptz,uuid,boolean)',
     'add1be62d384c29b81c4fde4e1a8f0b24414440b0e45884a2799f0c84eeb3ccf'),
    ('dashboard_private.save_registration_appointment_details_impl(uuid,uuid,text,timestamptz,text,uuid[],integer,text)',
     'b3d737b6a7dd25058480eab19d00ef306f0b9d24c8e56dd1af3d80a477174efe')
  ) expected(signature, digest) loop
    v_oid := pg_catalog.to_regprocedure(v_fn.signature);
    if v_oid is null or pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
        pg_catalog.pg_get_functiondef(v_oid), 'UTF8')), 'hex') is distinct from v_fn.digest
      or not exists (select 1 from pg_catalog.pg_proc p where p.oid = v_oid
        and p.proowner = 'postgres'::regrole) then
      raise exception 'registration_visit_dependency_drift: %', v_fn.signature using errcode='55000';
    end if;
  end loop;
end
$guard$;

commit;
