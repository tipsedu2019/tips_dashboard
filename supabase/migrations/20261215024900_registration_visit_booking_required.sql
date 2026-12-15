-- Proposal only. Requires separate SQL review and approval. Do not run on a shared database for QA.
begin;
set local search_path = '';
set local lock_timeout = '3s';
set local statement_timeout = '45s';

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

-- The separate appointment editor must also refuse invalid visit branches and unlinked owners.
-- No changes to level tests, receipt replays, table permissions, or notification actions.
do $writer$
declare
  v_source text := pg_catalog.pg_get_functiondef('dashboard_private.save_registration_appointment_details_impl(uuid,uuid,text,timestamptz,text,uuid[],integer,text)'::regprocedure);
  v_anchor text := $old$  if p_appointment_id is null then
    insert into public.ops_registration_appointments($old$;
begin
  if pg_catalog.length(v_source) - pg_catalog.length(pg_catalog.replace(v_source, v_anchor, ''))
      <> pg_catalog.length(v_anchor) then
    raise exception 'registration_visit_writer_drift' using errcode='55000';
  end if;
  execute pg_catalog.replace(v_source, v_anchor, $new$  if p_kind = 'visit_consultation' then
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
    insert into public.ops_registration_appointments($new$);
end
$writer$;

-- Derived from the locked final v1 body, including effective_level_test_stage_v2.
-- Old phone/cancel requests and exact replays retain their original fingerprint.
create function dashboard_private.save_registration_consultation_application_v2_impl(
  p_track_id uuid, p_mode text, p_director_profile_id uuid, p_expected_workflow_revision integer,
  p_request_key text, p_expected_consultation_id uuid, p_expected_consultation_updated_at timestamptz,
  p_expected_director_profile_id uuid, p_cancel boolean,
  p_visit_date text, p_visit_time text, p_visit_place text,
  p_expected_appointment_id uuid, p_expected_notification_revision integer
)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $function$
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
  v_appointment public.ops_registration_appointments%rowtype;
  v_when timestamptz;
  v_place text := nullif(pg_catalog.btrim(p_visit_place),'');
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
  if p_visit_date is not null or p_visit_time is not null or p_visit_place is not null
      or p_expected_appointment_id is not null or p_expected_notification_revision is not null then
    if v_mode is distinct from 'visit' then
      raise exception 'registration_consultation_application_invalid' using errcode='22023';
    end if;
    v_fingerprint := v_fingerprint || pg_catalog.jsonb_build_object(
      'visitDate',p_visit_date,'visitTime',p_visit_time,'visitPlace',v_place,
      'expectedAppointmentId',p_expected_appointment_id,'expectedNotificationRevision',p_expected_notification_revision);
  end if;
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

  if v_mode = 'visit' then
    -- A typed timestamptz alone cannot distinguish a bare date from explicit midnight.
    if p_visit_date is null or p_visit_date !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      or p_visit_time is null or p_visit_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      or v_place is null or (p_expected_appointment_id is null and v_place not in ('본관','별관'))
      or (p_expected_appointment_id is null) <> (p_expected_notification_revision is null)
      or p_expected_notification_revision < 1 then
      raise exception 'registration_visit_appointment_required' using errcode='22023';
    end if;
    begin
      v_when := (p_visit_date || ' ' || p_visit_time)::timestamp at time zone 'Asia/Seoul';
    exception when invalid_datetime_format or datetime_field_overflow then
      raise exception 'registration_visit_appointment_required' using errcode='22023';
    end;
    perform dashboard_private.assert_registration_mutation_access(v_task_id,null,'save_appointment');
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
    if v_mode = 'visit' then
      if v_consultation.appointment_id is distinct from p_expected_appointment_id then
        raise exception 'registration_appointment_revision_conflict' using errcode='23514';
      end if;
      if p_expected_appointment_id is not null then
        -- Owner-only edits cannot overwrite a reschedule, shared visit or historical venue.
        select a.* into v_appointment from public.ops_registration_appointments a
        where a.id=p_expected_appointment_id and a.task_id=v_task_id
          and a.kind='visit_consultation' and a.status='scheduled'
          and pg_catalog.date_trunc('minute', a.scheduled_at)=v_when and a.place=v_place
          and a.notification_revision=p_expected_notification_revision for update;
        if not found or v_consultation.mode <> 'visit' or v_consultation.status <> 'scheduled' then
          raise exception 'registration_appointment_revision_conflict' using errcode='23514';
        end if;
      end if;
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
    if v_mode = 'visit' and p_expected_appointment_id is null then
      -- Bind the same waiting consultation. Never reuse a caller-controlled receipt for this
      -- nested mutation. A failure rolls back the owner, stage, and both facts.
      perform dashboard_private.save_registration_appointment_details_impl(
        null,v_task_id,'visit_consultation',v_when,v_place,array[p_track_id],null,
        'consultation-visit:' || pg_catalog.gen_random_uuid()::text);
      select c.* into strict v_consultation from public.ops_registration_consultations c
        where c.id=v_consultation.id and c.track_id=p_track_id and c.mode='visit'
          and c.status='scheduled' and c.director_profile_id=p_director_profile_id;
      select a.* into strict v_appointment from public.ops_registration_appointments a
        where a.id=v_consultation.appointment_id and a.task_id=v_task_id
          and a.kind='visit_consultation' and a.status='scheduled'
          and a.scheduled_at=v_when and a.place=v_place;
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
  if v_mode='visit' then
    v_response := v_response || pg_catalog.jsonb_build_object(
      'scheduled_at',v_appointment.scheduled_at,'place',v_appointment.place,
      'notification_revision',v_appointment.notification_revision);
  end if;
  insert into dashboard_private.ops_registration_mutations(
    actor_id,request_key,task_id,mutation_type,target_fingerprint,response_payload)
  values(v_actor,v_key,v_task_id,'consultation_application_v1',v_fingerprint,v_response)
  on conflict (actor_id,request_key) do nothing;
  if not found then raise exception 'idempotency_key_reused' using errcode='22023'; end if;
  return v_response;
end;
$function$;

-- Preserve the legacy identity, ACL, phone behavior and cancellation guard. A fresh visit
-- through this old signature now fails closed instead of admitting an unbooked request.
create or replace function dashboard_private.save_registration_consultation_application_v1_impl(
  p_track_id uuid, p_mode text, p_director_profile_id uuid, p_expected_workflow_revision integer,
  p_request_key text, p_expected_consultation_id uuid, p_expected_consultation_updated_at timestamptz,
  p_expected_director_profile_id uuid, p_cancel boolean
)
returns jsonb language sql volatile security definer set search_path = ''
as $function$
  select dashboard_private.save_registration_consultation_application_v2_impl(
    $1,$2,$3,$4,$5,$6,$7,$8,$9,null,null,null,null,null);
$function$;

create function public.save_registration_visit_application_v1(
  p_track_id uuid, p_director_profile_id uuid, p_expected_workflow_revision integer,
  p_request_key text, p_expected_consultation_id uuid, p_expected_consultation_updated_at timestamptz,
  p_expected_director_profile_id uuid,
  p_visit_date text, p_visit_time text, p_visit_place text,
  p_expected_appointment_id uuid, p_expected_notification_revision integer
)
returns jsonb language sql volatile security invoker set search_path = ''
as $function$
  select dashboard_private.save_registration_consultation_application_v2_impl(
    $1,'visit',$2,$3,$4,$5,$6,$7,false,$8,$9,$10,$11,$12);
$function$;

alter function dashboard_private.save_registration_consultation_application_v2_impl(uuid,text,uuid,integer,text,uuid,timestamptz,uuid,boolean,text,text,text,uuid,integer) owner to postgres;
alter function public.save_registration_visit_application_v1(uuid,uuid,integer,text,uuid,timestamptz,uuid,text,text,text,uuid,integer) owner to postgres;
revoke all on function
  dashboard_private.save_registration_consultation_application_v2_impl(uuid,text,uuid,integer,text,uuid,timestamptz,uuid,boolean,text,text,text,uuid,integer),
  public.save_registration_visit_application_v1(uuid,uuid,integer,text,uuid,timestamptz,uuid,text,text,text,uuid,integer)
from public, anon, authenticated, service_role;
grant execute on function
  dashboard_private.save_registration_consultation_application_v2_impl(uuid,text,uuid,integer,text,uuid,timestamptz,uuid,boolean,text,text,text,uuid,integer),
  public.save_registration_visit_application_v1(uuid,uuid,integer,text,uuid,timestamptz,uuid,text,text,text,uuid,integer)
to authenticated;

-- A pre-change waiting visit can still arrive through either result RPC. Keep notes and
-- historical corrections available, but require a booking before completing the visit.
create function dashboard_private.require_booking_on_visit_completion_v1()
returns trigger language plpgsql security invoker set search_path = ''
as $function$
begin
  if not exists (
    select 1 from public.ops_registration_subject_tracks t
    join public.ops_registration_appointments a on a.task_id=t.task_id and a.id=new.appointment_id
    where t.id=new.track_id and a.kind='visit_consultation' and a.status='scheduled'
      and pg_catalog.isfinite(a.scheduled_at) and nullif(pg_catalog.btrim(a.place),'') is not null
  ) then
    raise exception 'registration_visit_appointment_required' using errcode='23514';
  end if;
  if not exists (
    select 1 from public.ops_registration_subject_tracks t
    where t.id=new.track_id and t.archived_at is null
      and dashboard_private.is_active_subject_director(new.director_profile_id,t.subject)
      and dashboard_private.is_active_subject_director(t.director_profile_id,t.subject)
  ) then
    raise exception 'registration_director_not_allowed' using errcode='23514';
  end if;
  return new;
end;
$function$;
alter function dashboard_private.require_booking_on_visit_completion_v1() owner to postgres;
revoke all on function dashboard_private.require_booking_on_visit_completion_v1() from public, anon, authenticated, service_role;
create trigger require_booking_on_visit_completion_v1
before update of status on public.ops_registration_consultations
for each row when (new.mode='visit' and old.status in ('waiting','scheduled')
  and new.status='completed')
execute function dashboard_private.require_booking_on_visit_completion_v1();

commit;
