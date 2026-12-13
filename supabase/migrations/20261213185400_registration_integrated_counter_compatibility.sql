-- Phase A: HOLD until the authorized owner explicitly approves these exact release bytes. Verify the previously shipped #360 is present exactly once and never replay it; A precedes B, and both must be verified before newer web deployment.
begin;
-- Catalog-only fence: #360 must already be installed once, with its shipped shapes.
do $pre_shipped_360$
declare
  rec record;
  p record;
begin
  for rec in select * from (values
    ('dashboard_private.save_registration_consultation_progress_v3_impl(uuid,text,text,text,integer,text,boolean,timestamptz)',
      'b0a9b40a6107ba4022b48ce4a9b32b717b37c042705b32ad7ebbbba8c9de0df5'),
    ('public.save_registration_consultation_result_v2(uuid,text,text,text,uuid,integer,text)',
      'df266d9debf757610b7146ccb52e6581f48072f77d4cd6db44ec9a56b9160665')
  ) pins(signature,sha) loop
    select pg_catalog.pg_get_userbyid(proowner) as owner,prosecdef,proacl::text as acl,
           pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_functiondef(oid),'UTF8')),'hex') as sha
      into p from pg_catalog.pg_proc where oid=pg_catalog.to_regprocedure(rec.signature);
    if not found or p.owner is distinct from 'postgres' or p.prosecdef is distinct from true
      or p.acl is distinct from '{postgres=X/postgres,authenticated=X/postgres}' or p.sha is distinct from rec.sha then
      raise exception 'registration_integrated_shipped_360_predecessor_drift: %',rec.signature using errcode='55000';
    end if;
  end loop;
  if pg_catalog.to_regprocedure('dashboard_private.advance_registration_level_test_fact_v1(uuid,uuid)') is not null
    or pg_catalog.to_regprocedure('public.list_ops_task_numbered_page_v2(text,jsonb,integer,integer)') is not null
    or pg_catalog.to_regprocedure('public.get_ops_task_list_stats_v2(text,jsonb)') is not null
    or pg_catalog.to_regprocedure('public.save_registration_level_test_result_v2(uuid,text,timestamptz,text)') is not null
    or pg_catalog.to_regprocedure('public.save_registration_level_test_result_v2(uuid,text,integer,text)') is not null
    or pg_catalog.to_regprocedure('public.save_registration_level_test_result_v2(uuid,text,bigint,text)') is not null
    or pg_catalog.to_regprocedure('dashboard_private.advance_level_result_write_revision_v1()') is not null
    or exists(select from pg_catalog.pg_attribute where attrelid='public.ops_registration_level_tests'::regclass
      and attname in ('level_stage_v2_revision','result_write_revision') and not attisdropped) then
    raise exception 'registration_integrated_predecessor_already_or_partially_installed' using errcode='55000';
  end if;
end
$pre_shipped_360$;

-- The exact validated predecessor predicates are stricter than the replacements.
-- Workflow adds only one accepted value; consultation relaxes visit-with-parent
-- to allow non-scheduled visit facts. Their CHECK NULL semantics are unchanged.
do $registration_check_old$
declare
  rec record;
  p record;
begin
  for rec in select * from (values
    ('public.ops_registration_subject_tracks','ops_registration_subject_tracks_workflow_status_check','ca8390ca500729cbd38b7b939f897e5b44d9bd4120ed595a73e2f82315df38bb'),
    ('public.ops_registration_consultations','ops_registration_consultations_check','77751ac012bc075dbe006c7b111520b11e463c30125111b290a765479b86c3e2')
  ) pins(relation_name,constraint_name,sha) loop
    select c.contype,c.convalidated,
      pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_constraintdef(c.oid),'UTF8')),'hex') as sha
      into p from pg_catalog.pg_constraint c
      where c.conrelid=pg_catalog.to_regclass(rec.relation_name) and c.conname=rec.constraint_name;
    if not found or p.contype is distinct from 'c' or p.convalidated is distinct from true
      or p.sha is distinct from rec.sha then
      raise exception 'registration_integrated_old_constraint_drift: %',rec.constraint_name using errcode='55000';
    end if;
  end loop;
end
$registration_check_old$;

-- 20261212145500_registration_level_test_fact_progress.sql original SHA-256 89dbdab136b9acf4d1a76d8c81622e8960d208561ae5b86e00f0a9956d6fa33d
set local search_path to default;
set local lock_timeout to default;
set local statement_timeout to default;
set local lock_timeout = '5s';
set local statement_timeout = '120s';

-- This migration does not backfill legacy registrations.
alter table public.ops_registration_subject_tracks
  drop constraint ops_registration_subject_tracks_workflow_status_check,
  add constraint ops_registration_subject_tracks_workflow_status_check
  check (workflow_status in (
    'inquiry', 'level_test_requested', 'level_test_completed',
    'consultation_requested', 'consultation_completed',
    'observation_booking_pending', 'observation_requested',
    'observation_feedback_pending', 'observation_completed',
    'waiting_current_class', 'waiting_new_class', 'waiting_next_opening',
    'enrollment_requested', 'payment_in_progress', 'registered',
    'not_registered', 'inquiry_only'
  )) not valid;

-- Called only by the existing authenticated manager writers after the fact and
-- all relevant locks are in place, before their one request receipt is stored.
create function dashboard_private.advance_registration_level_test_fact_v1(
  p_track_id uuid, p_attempt_id uuid
)
returns void language plpgsql volatile security invoker set search_path = ''
as $function$
declare
  v_track public.ops_registration_subject_tracks%rowtype;
  v_target text;
begin
  select track.* into v_track
  from public.ops_registration_subject_tracks track
  where track.id = p_track_id and track.archived_at is null
    and track.workflow_status in ('inquiry', 'level_test_requested', 'level_test_completed');
  if not found then return; end if;

  select case
      when attempt.status = 'completed' and attempt.completed_at is not null
        and nullif(pg_catalog.btrim(attempt.material_link), '') is not null
      then 'level_test_completed'
      when attempt.status in ('scheduled', 'in_progress')
        and appointment.status = 'scheduled' and appointment.scheduled_at is not null
        and nullif(pg_catalog.btrim(appointment.place), '') is not null
      then 'level_test_requested'
      when attempt.status in ('absent', 'canceled')
        and v_track.workflow_status in ('level_test_requested', 'level_test_completed')
      then 'inquiry'
    end
  into v_target
  from public.ops_registration_level_tests attempt
  join public.ops_registration_appointments appointment
    on appointment.id = attempt.appointment_id
    and appointment.task_id = v_track.task_id
    and appointment.kind = 'level_test'
  where attempt.id = p_attempt_id and attempt.track_id = v_track.id
    and not exists (
      select from public.ops_registration_level_tests newer
      where newer.track_id = attempt.track_id
        and newer.attempt_number > attempt.attempt_number
    );

  if v_target is null or v_target is not distinct from v_track.workflow_status then return; end if;
  update public.ops_registration_subject_tracks track
  set workflow_status = v_target,
      workflow_revision = track.workflow_revision + 1,
      workflow_status_entered_at = pg_catalog.now(),
      updated_at = pg_catalog.now()
  where track.id = v_track.id and track.workflow_revision = v_track.workflow_revision;

  perform dashboard_private.write_registration_track_event_v2(
    v_track.task_id, v_track.id, 'registration_workflow_status_changed',
    v_track.workflow_status, v_target, 'level_test_fact_saved',
    pg_catalog.jsonb_build_object(
      'workflowStatus', v_target, 'workflowRevision', v_track.workflow_revision + 1,
      'attemptId', p_attempt_id
    ), 'user', null
  );
end;
$function$;
alter function dashboard_private.advance_registration_level_test_fact_v1(uuid,uuid) owner to postgres;
revoke all on function dashboard_private.advance_registration_level_test_fact_v1(uuid,uuid)
  from public, anon, authenticated, service_role;

-- Patch the exact known implementations; any drift fails atomically, rather
-- than leaving UI and workflow disagreeing or weakening an existing writer.
do $writers$
declare v_definition text; v_anchor text;
begin
  v_definition := pg_catalog.pg_get_functiondef(
    'dashboard_private.save_registration_appointment_details_impl(uuid,uuid,text,timestamptz,text,uuid[],integer,text)'::regprocedure
  );
  v_anchor := '    v_activity_ids := pg_catalog.array_append(v_activity_ids, v_activity_id);';
  if length(v_definition)-length(replace(v_definition,v_anchor,'')) <> length(v_anchor) then
    raise exception 'registration_level_test_booking_writer_drift' using errcode = '55000';
  end if;
  execute replace(v_definition,v_anchor,$insert$
    if p_kind = 'level_test' then
      perform dashboard_private.advance_registration_level_test_fact_v1(v_track.id, v_activity_id);
    end if;
$insert$ || v_anchor);

  v_definition := pg_catalog.pg_get_functiondef(
    'dashboard_private.save_registration_level_test_result_impl(uuid,text,text,text)'::regprocedure
  );
  v_anchor := $anchor$  v_response := pg_catalog.jsonb_build_object(
    'attemptId', v_attempt.id,$anchor$;
  if length(v_definition)-length(replace(v_definition,v_anchor,'')) <> length(v_anchor) then
    raise exception 'registration_level_test_result_writer_drift' using errcode = '55000';
  end if;
  v_definition := replace(v_definition,v_anchor,$insert$
  perform dashboard_private.advance_registration_level_test_fact_v1(v_track.id, v_attempt.id);
$insert$ || v_anchor);
  v_anchor := $anchor$  update public.ops_registration_level_tests attempt
  set status = p_status,$anchor$;
  if length(v_definition)-length(replace(v_definition,v_anchor,'')) <> length(v_anchor) then
    raise exception 'registration_level_test_result_validation_drift' using errcode = '55000';
  end if;
  execute replace(v_definition,v_anchor,$insert$
  if p_status = 'completed'
    and v_link !~* '^https?://[^/?#[:space:]]+([/?#][^[:space:]]*)?$'
  then
    raise exception 'registration_level_test_result_invalid' using errcode = '22023';
  end if;
$insert$ || v_anchor);

  v_definition := pg_catalog.pg_get_functiondef(
    'dashboard_private.save_registration_enrollment_details_guarded_v2_impl(uuid,jsonb,jsonb,integer,text)'::regprocedure
  );
  v_anchor := $anchor$'inquiry', 'level_test_requested', 'consultation_requested'$anchor$;
  if length(v_definition)-length(replace(v_definition,v_anchor,'')) <> length(v_anchor) then
    raise exception 'registration_level_test_enrollment_writer_drift' using errcode = '55000';
  end if;
  execute replace(v_definition,v_anchor,$insert$'inquiry', 'level_test_requested', 'level_test_completed', 'consultation_requested'$insert$);
end;
$writers$;

-- Preserve the established aggregate route for older browser sessions.
do $readers$
declare v_target regprocedure; v_definition text; v_anchor text; v_alias text;
begin
  v_definition := pg_catalog.pg_get_functiondef('dashboard_private.ops_task_page_assert_filters_v1(text,jsonb)'::regprocedure);
  v_anchor := $old$'inquiry','level_test','consultation_requested'$old$;
  if length(v_definition)-length(replace(v_definition,v_anchor,'')) <> length(v_anchor) then
    raise exception 'registration_level_test_filter_drift' using errcode = '55000';
  end if;
  execute replace(v_definition,v_anchor,$new$'inquiry','level_test','level_test_requested','level_test_completed','consultation_requested'$new$);

  foreach v_target in array array[
    'dashboard_private.ops_task_numbered_keys_v1(text,jsonb)'::regprocedure,
    'dashboard_private.ops_task_page_source_v1(text,jsonb)'::regprocedure
  ] loop
    v_definition := pg_catalog.pg_get_functiondef(v_target);
    foreach v_alias in array array['summary','search_track'] loop
      v_anchor := format($old$when 'level_test' then %1$s.workflow_status = 'level_test_requested'$old$,v_alias);
      if length(v_definition)-length(replace(v_definition,v_anchor,'')) <> length(v_anchor) then
        raise exception 'registration_level_test_page_drift' using errcode = '55000';
      end if;
      v_definition := replace(v_definition,v_anchor,format($new$when 'level_test' then %1$s.workflow_status in ('level_test_requested','level_test_completed')
          when 'level_test_requested' then %1$s.workflow_status = 'level_test_requested'
          when 'level_test_completed' then %1$s.workflow_status = 'level_test_completed'$new$,v_alias));
    end loop;
    execute v_definition;
  end loop;

  v_definition := pg_catalog.pg_get_functiondef('dashboard_private.ops_registration_task_stats_v1(jsonb)'::regprocedure);
  v_anchor := $old$when summary.workflow_status = 'level_test_requested' then 'level_test'$old$;
  if length(v_definition)-length(replace(v_definition,v_anchor,'')) <> length(v_anchor) then
    raise exception 'registration_level_test_stats_membership_drift' using errcode = '55000';
  end if;
  v_definition := replace(v_definition,v_anchor,$new$when summary.workflow_status in ('level_test_requested','level_test_completed') then summary.workflow_status$new$);
  v_anchor := $old$  ), selected as materialized ($old$;
  if length(v_definition)-length(replace(v_definition,v_anchor,'')) <> length(v_anchor) then
    raise exception 'registration_level_test_stats_alias_drift' using errcode = '55000';
  end if;
  v_definition := replace(v_definition,v_anchor,$new$    union all
    select task_id, task_status, 'level_test', director_profile_id
    from exact_memberships
    where view_key in ('level_test_requested','level_test_completed')
  ), selected as materialized ($new$);
  v_anchor := $old$('completed'::text),$old$;
  if length(v_definition)-length(replace(v_definition,v_anchor,'')) <> length(v_anchor) then
    raise exception 'registration_level_test_stats_keys_drift' using errcode = '55000';
  end if;
  execute replace(v_definition,v_anchor,$new$('completed'::text), ('level_test_requested'), ('level_test_completed'),$new$);

  v_definition := pg_catalog.pg_get_functiondef('dashboard_private.dashboard_workload_items_v1()'::regprocedure);
  v_anchor := $old$when 'level_test_requested' then '레벨테스트 신청'$old$;
  if length(v_definition)-length(replace(v_definition,v_anchor,'')) <> length(v_anchor) then
    raise exception 'registration_level_test_workload_label_drift' using errcode = '55000';
  end if;
  execute replace(v_definition,v_anchor,v_anchor || $new$ when 'level_test_completed' then '레벨테스트 완료'$new$);
end;
$readers$;

notify pgrst, 'reload schema';

-- 20261212153151_registration_consultation_saved_facts.sql original SHA-256 8f24c6e661b2cddc48bf5b64c6eeef32d6e283bebeced33741069b44a181c522
set local search_path to default;
set local lock_timeout to default;
set local statement_timeout to default;
set local lock_timeout = '5s';
set local statement_timeout = '120s';

-- Apply after either the original v3 writer or the explicit-decline fix (#360).
-- Keep the same ACL, locks, receipt fingerprint, audit and visit reconciliation.
do $progress$
declare
  v_def text := pg_catalog.pg_get_functiondef(
    'dashboard_private.save_registration_consultation_progress_v3_impl(uuid,text,text,text,integer,text,boolean,timestamptz)'::regprocedure);
  v_choice text := $old$    or (v_outcome = 'waiting' and p_apply_progress and v_wait is null)$old$;
  v_completion text := $old$  if v_complete and v_consultation.mode = 'visit' and v_consultation.appointment_id is not null then$old$;
  v_old text := $old$          when 'enrollment' then 'enrollment_requested'
          when 'observation' then 'observation_booking_pending'
          when 'waiting' then case
            when v_wait = 'current_class' then 'waiting_current_class'
            when v_track.workflow_status = 'waiting_next_opening' then 'waiting_next_opening'
            else 'waiting_new_class'
          end$old$;
  v_lineage text := '  -- Consultation predecessor: v3';
  v_fence text := $old$      where newer.track_id = v_track_id and newer.status <> 'canceled'
        and (newer.created_at, newer.id) > (v_consultation.created_at, v_consultation.id)$old$;
begin
  -- Both known predecessors have the same receipt format and differ only
  -- in this explicit (apply_progress = true) decline branch.
  if strpos(v_def, $decline$          when 'not_registered' then case when p_apply_progress then 'not_registered' end$decline$) > 0 then
    v_lineage := '  -- Consultation predecessor: #360';
    v_old := $decline$          when 'not_registered' then case when p_apply_progress then 'not_registered' end
$decline$ || v_old;
  end if;
  v_old := $target$        v_target := case v_outcome
          when 'undecided' then 'consultation_completed'
$target$ || v_old;
  if length(v_def)-length(replace(v_def,v_choice,'')) <> length(v_choice)
    or length(v_def)-length(replace(v_def,v_completion,'')) <> length(v_completion)
    or length(v_def)-length(replace(v_def,v_fence,'')) <> length(v_fence)
    or length(v_def)-length(replace(v_def,v_old,'')) <> length(v_old) then
    raise exception 'registration_consultation_result_writer_drift' using errcode = '55000';
  end if;
  v_def := replace(v_def,v_choice,v_lineage);
  -- New validation follows exact receipt replay. Old receipts remain readable.
  v_def := replace(v_def,v_completion,$guard$  if v_complete and v_consultation.status in ('waiting','scheduled')
    and v_consultation.director_profile_id is distinct from v_track.director_profile_id
  then
    raise exception 'registration_consultation_fact_refresh_required' using errcode = '23514';
  end if;
  if (v_complete or v_consultation.status = 'completed') and
      (v_note is null or v_note !~ '[^[:space:]]') then
    raise exception 'registration_consultation_result_invalid' using errcode = '22023';
  end if;
$guard$ || v_completion);
  v_def := replace(v_def,v_fence,$guard$      where newer.track_id = v_track_id and newer.id <> v_consultation.id
        and newer.status <> 'canceled'
        and (newer.status in ('waiting', 'scheduled') or
          (newer.created_at, newer.id) > (v_consultation.created_at, v_consultation.id))$guard$);
  -- A result is an intention. Only the later detail writers may advance it.
  -- Never demote a saved waiting placement, observation or enrollment.
  execute replace(v_def,v_old,$new$        v_target := case
          when not p_apply_progress then null
          when v_outcome = 'not_registered' then 'not_registered'
          when v_track.workflow_status in ('inquiry','level_test_requested','level_test_completed',
            'consultation_requested','consultation_completed') then 'consultation_completed'$new$);
end;
$progress$;

-- Legacy detail and result saves are still fact-only. Check after receipt
-- replay so an old request cannot erase a result or revive a canceled visit.
do $legacy$
declare
  v_rpc regprocedure;
  v_def text;
  v_anchor text := $anchor$  update public.ops_registration_consultations consultation
  set status = $anchor$;
  v_guard text;
begin
  foreach v_rpc in array array[
    'dashboard_private.save_registration_consultation_details_impl(uuid,text,text,text,text)'::regprocedure,
    'public.save_registration_consultation_result_v2(uuid,text,text,text,uuid,integer,text)'::regprocedure
  ] loop
    v_def := pg_catalog.pg_get_functiondef(v_rpc);
    if length(v_def)-length(replace(v_def,v_anchor,'')) <> length(v_anchor) then
      raise exception 'registration_legacy_consultation_writer_drift' using errcode = '55000';
    end if;
    v_guard := $guard$  -- Begin saved consultation guard
  if v_consultation.status = 'canceled' or exists (
    select 1 from public.ops_registration_consultations newer
    where newer.track_id = v_consultation.track_id and newer.id <> v_consultation.id
      and newer.status <> 'canceled' and (newer.status in ('waiting','scheduled') or
        (newer.created_at, newer.id) > (v_consultation.created_at, v_consultation.id))
  ) then
    raise exception 'registration_consultation_fact_refresh_required' using errcode = '23514';
  end if;
$guard$;
    if v_rpc = 'dashboard_private.save_registration_consultation_details_impl(uuid,text,text,text,text)'::regprocedure then
      v_guard := v_guard || $guard$  if (v_consultation.status = 'completed' and p_status <> 'completed')
    or (p_status = 'canceled' and (v_consultation.appointment_id is not null
      or v_note is distinct from v_consultation.note)) then
    raise exception 'registration_consultation_fact_refresh_required' using errcode = '23514';
  end if;
  if p_status = 'completed' and (v_note is null or v_note !~ '[^[:space:]]') then
$guard$;
    else
      v_guard := v_guard || $guard$  if v_note is null or v_note !~ '[^[:space:]]' then
$guard$;
    end if;
    execute replace(v_def,v_anchor,v_guard || $guard$    raise exception 'registration_consultation_result_invalid' using errcode = '22023';
  end if;
  -- End saved consultation guard
$guard$ || v_anchor);
  end loop;
end;
$legacy$;

-- A visit request is independent of a booked appointment. The scheduled state
-- must still have a parent. Phone and visit readiness constraints are unchanged.
alter table public.ops_registration_consultations
  drop constraint ops_registration_consultations_check,
  add constraint ops_registration_consultations_check check (
    (mode = 'phone' and appointment_id is null)
    or (mode = 'visit' and (appointment_id is not null or status in ('waiting','completed','canceled')))
  ) not valid;

-- The appointment writer already locks the parent and selected tracks. Bind the
-- waiting visit, preserving its id and notes, before the existing insert path.
do $visit$
declare
  v_def text := pg_catalog.pg_get_functiondef(
    'dashboard_private.save_registration_appointment_details_impl(uuid,uuid,text,timestamptz,text,uuid[],integer,text)'::regprocedure);
  v_anchor text := $old$      select consultation.*
      into v_consultation
      from public.ops_registration_consultations consultation
      where consultation.appointment_id = v_appointment_id$old$;
begin
  if length(v_def)-length(replace(v_def,v_anchor,'')) <> length(v_anchor) then
    raise exception 'registration_consultation_booking_writer_drift' using errcode = '55000';
  end if;
  execute replace(v_def,v_anchor,$new$      update public.ops_registration_consultations waiting
      set status = 'scheduled', appointment_id = v_appointment_id
      where waiting.track_id = v_track.id and waiting.mode = 'visit'
        and waiting.status = 'waiting' and waiting.appointment_id is null;
$new$ || v_anchor);
end;
$visit$;

-- Recompute only the stage supported by the canceled, active consultation.
-- Neither a historic correction nor a later stage can undo independent facts.
create function dashboard_private.reconcile_canceled_consultation_v1()
returns trigger language plpgsql security invoker set search_path = ''
as $$
declare
  v_track public.ops_registration_subject_tracks%rowtype;
  v_target text;
begin
  select t.* into v_track from public.ops_registration_subject_tracks t
  where t.id = new.track_id and t.archived_at is null
    and t.workflow_status = 'consultation_requested'
  for update;
  if not found or exists (
    select 1 from public.ops_registration_consultations c
    where c.track_id = new.track_id and c.status in ('waiting','scheduled')
  ) then return null; end if;

  select case
    when a.status = 'completed' and a.completed_at is not null and nullif(pg_catalog.btrim(a.material_link),'') is not null
      then 'level_test_completed'
    when a.status in ('scheduled','in_progress') and p.status = 'scheduled'
      and p.scheduled_at is not null and nullif(pg_catalog.btrim(p.place),'') is not null then 'level_test_requested'
  end into v_target
  from public.ops_registration_level_tests a
  join public.ops_registration_appointments p on p.id=a.appointment_id
    and p.task_id=v_track.task_id and p.kind='level_test'
  where a.track_id = new.track_id order by a.attempt_number desc limit 1;
  v_target := coalesce(v_target,'inquiry');
  perform dashboard_private.assert_registration_workflow_status_access(v_track.id, v_target);
  update public.ops_registration_subject_tracks t
  set workflow_status=v_target, workflow_revision=t.workflow_revision+1,
      workflow_status_entered_at=pg_catalog.now(), updated_at=pg_catalog.now()
  where t.id=v_track.id;
  perform dashboard_private.write_registration_track_event_v2(
    v_track.task_id, v_track.id, 'registration_workflow_status_changed',
    v_track.workflow_status, v_target, 'consultation_canceled',
    pg_catalog.jsonb_build_object('workflowStatus',v_target,'workflowRevision',v_track.workflow_revision+1),
    'user', null);
  return null;
end;
$$;
alter function dashboard_private.reconcile_canceled_consultation_v1() owner to postgres;
revoke all on function dashboard_private.reconcile_canceled_consultation_v1() from public, anon, authenticated, service_role;
create trigger reconcile_canceled_consultation
after update of status on public.ops_registration_consultations
for each row when (old.status in ('waiting','scheduled') and new.status='canceled')
execute function dashboard_private.reconcile_canceled_consultation_v1();

-- The application and cancellation wrappers share one scope and retry boundary.
create function dashboard_private.save_registration_consultation_application_v1_impl(
  p_track_id uuid, p_mode text, p_director_profile_id uuid, p_expected_workflow_revision integer,
  p_request_key text, p_expected_consultation_id uuid, p_expected_consultation_updated_at timestamptz,
  p_expected_director_profile_id uuid, p_cancel boolean
)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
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
    v_previous := v_track.workflow_status;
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
$$;

create function public.save_registration_consultation_application_v1(
  p_track_id uuid, p_mode text, p_director_profile_id uuid, p_expected_workflow_revision integer,
  p_request_key text, p_expected_consultation_id uuid, p_expected_consultation_updated_at timestamptz,
  p_expected_director_profile_id uuid
)
returns jsonb language sql volatile security invoker set search_path = ''
as $$
  select dashboard_private.save_registration_consultation_application_v1_impl($1,$2,$3,$4,$5,$6,$7,$8,false);
$$;

create function public.cancel_registration_consultation_application_v1(
  p_track_id uuid, p_consultation_id uuid, p_expected_workflow_revision integer,
  p_expected_consultation_updated_at timestamptz, p_request_key text
)
returns jsonb language sql volatile security invoker set search_path = ''
as $$
  select dashboard_private.save_registration_consultation_application_v1_impl($1,null,null,$3,$5,$2,$4,null,true);
$$;

alter function dashboard_private.save_registration_consultation_application_v1_impl(uuid,text,uuid,integer,text,uuid,timestamptz,uuid,boolean) owner to postgres;
alter function public.save_registration_consultation_application_v1(uuid,text,uuid,integer,text,uuid,timestamptz,uuid) owner to postgres;
alter function public.cancel_registration_consultation_application_v1(uuid,uuid,integer,timestamptz,text) owner to postgres;
revoke all on function
  dashboard_private.save_registration_consultation_application_v1_impl(uuid,text,uuid,integer,text,uuid,timestamptz,uuid,boolean),
  public.save_registration_consultation_application_v1(uuid,text,uuid,integer,text,uuid,timestamptz,uuid),
  public.cancel_registration_consultation_application_v1(uuid,uuid,integer,timestamptz,text)
  from public, anon, authenticated, service_role;
grant execute on function
  dashboard_private.save_registration_consultation_application_v1_impl(uuid,text,uuid,integer,text,uuid,timestamptz,uuid,boolean),
  public.save_registration_consultation_application_v1(uuid,text,uuid,integer,text,uuid,timestamptz,uuid),
  public.cancel_registration_consultation_application_v1(uuid,uuid,integer,timestamptz,text)
  to authenticated;
notify pgrst, 'reload schema';

-- 20261212153711_registration_saved_stage_transitions.sql original SHA-256 031fec640b82247e6743da966e904c5d2e7514a61dcbf72cb087614ba24224d6
set local search_path to default;
set local lock_timeout to default;
set local statement_timeout to default;
set local lock_timeout = '5s';
set local statement_timeout = '120s';

-- Undo belongs to the reservation that actually created a stage. Keep its
-- source on that subject, never on the shared case or a sibling subject.
alter table public.ops_registration_subject_tracks
  add column waiting_return_workflow_status text,
  add column waiting_return_observation_status text;

-- Only a booking which advanced the subject owns its undo. Do not infer
-- ownership from an older decision or an unrelated legacy appointment.
alter table public.ops_registration_observations add column booking_stage_origin text;

-- Only the manager-detail reader below exposes a decision memo. Teacher
-- feedback, public observation rows and notification payloads are unchanged.
create table dashboard_private.registration_observation_decision_notes (
  observation_id uuid primary key references public.ops_registration_observations(id) on delete cascade,
  note text not null check (note ~ '[^[:space:]]')
);
alter table dashboard_private.registration_observation_decision_notes enable row level security;
revoke all on dashboard_private.registration_observation_decision_notes from public, anon, authenticated, service_role;

-- Both callers hold the subject lock. A consultation or level attempt may
-- have been canceled or completed since the wait or observation was booked.
create function dashboard_private.registration_prior_saved_stage_v1(p_task_id uuid, p_track_id uuid)
returns text language plpgsql stable security invoker set search_path = ''
as $fn$
declare
  target text;
begin
  select case when c.status='completed' and c.outcome is not null and c.note ~ '[^[:space:]]'
      then 'consultation_completed'
    when c.status in ('waiting','scheduled') and c.director_profile_id is not null then 'consultation_requested' end
  into target from public.ops_registration_consultations c
  where c.track_id=p_track_id and c.status <> 'canceled'
  order by c.created_at desc,c.id desc limit 1;
  if target is null then
    select case when l.status='completed' and l.completed_at is not null and l.material_link ~* '^https?://[^/?#[:space:]]+'
        then 'level_test_completed'
      when l.status in ('scheduled','in_progress') and a.status='scheduled' and a.scheduled_at is not null
        and a.place ~ '[^[:space:]]' then 'level_test_requested' end
    into target from public.ops_registration_level_tests l join public.ops_registration_appointments a
      on a.id=l.appointment_id and a.task_id=p_task_id and a.kind='level_test'
    where l.track_id=p_track_id order by l.attempt_number desc limit 1;
  end if;
  return coalesce(target,'inquiry');
end;
$fn$;
alter function dashboard_private.registration_prior_saved_stage_v1(uuid,uuid) owner to postgres;
revoke all on function dashboard_private.registration_prior_saved_stage_v1(uuid,uuid)
  from public, anon, authenticated, service_role;

create function dashboard_private.save_registration_waiting_details_v3_impl(
  p_track_id uuid, p_waiting_kind text, p_class_id uuid, p_retake_decision text,
  p_expected_workflow_revision integer, p_request_key text
) returns jsonb language plpgsql volatile security definer set search_path = ''
as $fn$
declare
  actor uuid := (select auth.uid());
  key_text text := nullif(pg_catalog.btrim(p_request_key),'');
  kind text := nullif(pg_catalog.btrim(p_waiting_kind),'');
  retake text := nullif(pg_catalog.btrim(p_retake_decision),'');
  subject_track public.ops_registration_subject_tracks%rowtype;
  saved dashboard_private.ops_registration_mutations%rowtype;
  fingerprint jsonb;
  response jsonb;
  target text;
  origin text;
  origin_observation text;
begin
  perform dashboard_private.assert_registration_actor_is_active_manager_v1(actor);
  if p_track_id is null or key_text is null or coalesce(p_expected_workflow_revision,0)<1
    or kind not in ('current_class','current_term_opening','next_term_opening')
    or (kind is null and (p_class_id is not null or retake is not null))
    or (kind is not null and (kind='current_class') <> (p_class_id is not null))
    or retake not in ('required','not_required') then
    raise exception 'registration_waiting_details_invalid' using errcode='22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text || ':' || key_text,0));
  perform 1 from public.ops_tasks parent join public.ops_registration_subject_tracks t on parent.id=t.task_id
    where t.id=p_track_id and parent.type='registration' for no key update of parent;
  select t.* into subject_track from public.ops_registration_subject_tracks t
    where t.id=p_track_id and t.archived_at is null for update;
  if not found then raise exception 'registration_track_not_found' using errcode='P0002'; end if;
  perform dashboard_private.assert_registration_actor_is_active_manager_v1(actor);
  perform dashboard_private.assert_registration_mutation_access(subject_track.task_id,p_track_id,'change_waiting_kind');
  fingerprint := pg_catalog.jsonb_build_object('trackId',p_track_id,'waitingKind',kind,
    'classId',p_class_id,'retakeDecision',retake,'expectedWorkflowRevision',p_expected_workflow_revision);
  select m.* into saved from dashboard_private.ops_registration_mutations m
    where m.actor_id=actor and m.request_key=key_text;
  if found then
    if saved.task_id is distinct from subject_track.task_id or saved.mutation_type <> 'save_registration_waiting_details_v3'
      or saved.target_fingerprint is distinct from fingerprint then
      raise exception 'registration_mutation_request_conflict' using errcode='22023';
    end if;
    return saved.response_payload;
  end if;
  if subject_track.workflow_revision <> p_expected_workflow_revision then
    raise exception 'registration_workflow_status_refresh_required' using errcode='23514';
  end if;
  if subject_track.migration_review_required or subject_track.workflow_status not in (
    'inquiry','level_test_requested','level_test_completed','consultation_requested','consultation_completed',
    'waiting_new_class','waiting_next_opening','waiting_current_class','observation_completed')
    or exists(select from public.ops_registration_observations o where o.track_id=p_track_id
      and o.decision_kind is null and o.status in ('scheduled','attended_feedback_pending')) then
    raise exception 'registration_waiting_progress_locked' using errcode='55000';
  end if;
  if p_class_id is not null then
    perform 1 from public.classes c where c.id=p_class_id and c.subject=subject_track.subject
      and c.closed_at is null and c.status in ('수강','개강','수업 진행 중')
      and dashboard_private.academic_class_status_v1(c.status,nullif(pg_catalog.btrim(c.start_date),'')::date,
        nullif(pg_catalog.btrim(c.end_date),'')::date) not in ('종강','개강 준비') for share;
    if not found then raise exception 'registration_waiting_class_invalid' using errcode='23514'; end if;
  end if;
  if subject_track.workflow_status in ('waiting_new_class','waiting_next_opening','waiting_current_class') then
    origin := subject_track.waiting_return_workflow_status;
    origin_observation := subject_track.waiting_return_observation_status;
  else
    if kind is null then raise exception 'registration_waiting_progress_locked' using errcode='55000'; end if;
    origin := subject_track.workflow_status;
    origin_observation := subject_track.observation_return_workflow_status;
  end if;
  if kind is null then
    -- Pre-cutover waits have no origin. Derive it from surviving facts.
    -- An old booking or consultation may have been canceled during this wait.
    if origin is distinct from 'observation_completed' then
      target := dashboard_private.registration_prior_saved_stage_v1(subject_track.task_id,p_track_id);
    else
      target := origin;
    end if;
  else
    target := case kind when 'current_class' then 'waiting_current_class'
      when 'next_term_opening' then 'waiting_next_opening' else 'waiting_new_class' end;
  end if;
  perform dashboard_private.assert_registration_workflow_status_access(p_track_id,target);
  update public.ops_registration_subject_tracks t
    set waiting_detail_kind=kind, waiting_detail_class_id=p_class_id, waiting_detail_retake_decision=retake,
      waiting_return_workflow_status=case when kind is not null then origin end,
      waiting_return_observation_status=case when kind is not null then origin_observation end,
      workflow_status=target, workflow_revision=t.workflow_revision+1,
      observation_return_workflow_status=case when target='observation_completed' then origin_observation end,
      workflow_status_entered_at=case when t.workflow_status=target then t.workflow_status_entered_at else pg_catalog.now() end,
      updated_at=pg_catalog.now()
    where t.id=p_track_id;
  response := pg_catalog.jsonb_build_object('trackId',p_track_id,'waitingKind',kind,'classId',p_class_id,
    'retakeDecision',retake,'workflowStatus',target,'workflowRevision',subject_track.workflow_revision+1);
  perform dashboard_private.record_registration_fact_audit_v1(subject_track.task_id,p_track_id,'waiting_details',response);
  if subject_track.workflow_status <> target then
    perform dashboard_private.write_registration_track_event_v2(subject_track.task_id,p_track_id,
      'registration_workflow_status_changed',subject_track.workflow_status,target,'waiting_details_saved',response,'user',null);
  end if;
  insert into dashboard_private.ops_registration_mutations(actor_id,request_key,task_id,mutation_type,target_fingerprint,response_payload)
    values(actor,key_text,subject_track.task_id,'save_registration_waiting_details_v3',fingerprint,response);
  return response;
end;
$fn$;

create function public.save_registration_waiting_details_v3(
  p_track_id uuid, p_waiting_kind text, p_class_id uuid, p_retake_decision text,
  p_expected_workflow_revision integer, p_request_key text
) returns jsonb language sql volatile security invoker set search_path = ''
as $$ select dashboard_private.save_registration_waiting_details_v3_impl($1,$2,$3,$4,$5,$6) $$;

-- Preserve the existing attendance/session checks, domain events, decision
-- checks and individual receipts. Failure of either operation aborts both.
create function dashboard_private.complete_registration_observation_v1_impl(
  p_track_id uuid, p_observation_id uuid, p_decision_kind text, p_decision_note text,
  p_waiting_class_id uuid, p_confirm_attendance boolean, p_expected_observation_revision bigint,
  p_expected_feedback_revision bigint, p_expected_track_workflow_revision integer,
  p_expected_appointment_notification_revision integer, p_request_key text
) returns jsonb language plpgsql volatile security definer set search_path = ''
as $fn$
declare
  actor uuid := (select auth.uid());
  key_text text := nullif(pg_catalog.btrim(p_request_key),'');
  memo text := nullif(pg_catalog.btrim(p_decision_note),'');
  subject_track public.ops_registration_subject_tracks%rowtype;
  attempt public.ops_registration_observations%rowtype;
  appointment public.ops_registration_appointments%rowtype;
  saved dashboard_private.ops_registration_mutations%rowtype;
  fingerprint jsonb;
  response jsonb;
  previous_status text;
  inner_key text;
begin
  perform dashboard_private.assert_registration_actor_is_active_manager_v1(actor);
  if p_track_id is null or p_observation_id is null or key_text is null or memo is null or memo !~ '[^[:space:]]'
    or p_confirm_attendance is null or coalesce(p_expected_observation_revision,0)<1
    or coalesce(p_expected_feedback_revision,-1)<0 or coalesce(p_expected_track_workflow_revision,0)<1
    or coalesce(p_expected_appointment_notification_revision,0)<1 then
    raise exception 'registration_observation_decision_invalid' using errcode='22023';
  end if;
  fingerprint := pg_catalog.jsonb_build_object('trackId',p_track_id,'observationId',p_observation_id,
    'decisionKind',p_decision_kind,'noteHash',dashboard_private.registration_observation_request_fingerprint_v1(pg_catalog.to_jsonb(memo)),
    'waitingClassId',p_waiting_class_id,'attendance',p_confirm_attendance,'revision',p_expected_observation_revision,
    'feedbackRevision',p_expected_feedback_revision,'trackRevision',p_expected_track_workflow_revision,
    'appointmentRevision',p_expected_appointment_notification_revision);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text || ':' || key_text,0));
  perform 1 from public.ops_tasks parent join public.ops_registration_subject_tracks t on t.task_id=parent.id
    where t.id=p_track_id and parent.type='registration' for no key update of parent;
  select t.* into subject_track from public.ops_registration_subject_tracks t where t.id=p_track_id for update;
  perform dashboard_private.assert_registration_observation_manager_access_v1(p_track_id);
  select o.* into attempt from public.ops_registration_observations o
    where o.id=p_observation_id and o.track_id=p_track_id and o.task_id=subject_track.task_id for update;
  if not found then raise exception 'registration_observation_not_found' using errcode='P0002'; end if;
  select m.* into saved from dashboard_private.ops_registration_mutations m
    where m.actor_id=actor and m.request_key=key_text;
  if found then
    if saved.task_id is distinct from subject_track.task_id or saved.mutation_type <> 'complete_registration_observation_v1'
      or saved.target_fingerprint is distinct from fingerprint then
      raise exception 'registration_observation_request_key_conflict' using errcode='23505';
    end if;
    return saved.response_payload;
  end if;
  select a.* into appointment from public.ops_registration_appointments a
    where a.id=attempt.appointment_id and a.task_id=subject_track.task_id and a.kind='observation_class' for update;
  if not found then raise exception 'registration_observation_not_found' using errcode='P0002'; end if;
  if subject_track.workflow_revision <> p_expected_track_workflow_revision
    or attempt.revision <> p_expected_observation_revision or attempt.feedback_revision <> p_expected_feedback_revision
    or appointment.notification_revision <> p_expected_appointment_notification_revision
    or exists(select from public.ops_registration_observations newer where newer.track_id=p_track_id
      and (newer.created_at,newer.id)>(attempt.created_at,attempt.id)) then
    raise exception 'registration_observation_stale_revision' using errcode='23514';
  end if;
  if subject_track.workflow_status not in ('observation_requested','observation_feedback_pending')
    or subject_track.migration_review_required or attempt.decision_kind is not null
    or attempt.status not in ('scheduled','attended_feedback_pending')
    or (attempt.status='scheduled') <> p_confirm_attendance then
    raise exception 'registration_observation_transition_rejected' using errcode='55000';
  end if;
  -- Private subordinate keys cannot collide with a client-selected key.
  inner_key := pg_catalog.gen_random_uuid()::text;
  if p_confirm_attendance then
    perform dashboard_private.record_registration_observation_attendance_v1_impl(
      attempt.id,attempt.revision,appointment.notification_revision,inner_key || ':attendance');
    select o.* into strict attempt from public.ops_registration_observations o where o.id=p_observation_id;
  end if;
  perform dashboard_private.decide_registration_observation_v1_impl(
    attempt.id,p_decision_kind,p_waiting_class_id,attempt.revision,attempt.feedback_revision,
    subject_track.workflow_revision,inner_key || ':decision');
  select o.* into strict attempt from public.ops_registration_observations o where o.id=p_observation_id;
  select a.* into strict appointment from public.ops_registration_appointments a where a.id=attempt.appointment_id;
  if attempt.attendance is distinct from 'attended' or attempt.decision_kind is distinct from p_decision_kind
    or appointment.status <> 'completed' then
    raise exception 'registration_observation_transition_rejected' using errcode='55000';
  end if;
  insert into dashboard_private.registration_observation_decision_notes(observation_id,note) values(p_observation_id,memo);
  previous_status := subject_track.workflow_status;
  perform dashboard_private.assert_registration_workflow_status_access(p_track_id,'observation_completed');
  update public.ops_registration_subject_tracks t
    set workflow_status='observation_completed', workflow_revision=t.workflow_revision+1,
        workflow_status_entered_at=pg_catalog.now(), updated_at=pg_catalog.now()
    where t.id=p_track_id returning t.* into subject_track;
  perform dashboard_private.write_registration_track_event_v2(subject_track.task_id,p_track_id,
    'registration_workflow_status_changed',previous_status,'observation_completed','observation_result_saved',
    pg_catalog.jsonb_build_object('workflowStatus',subject_track.workflow_status,'workflowRevision',subject_track.workflow_revision,
      'observationId',p_observation_id),'user',null);
  response := dashboard_private.registration_observation_response_v1('decide',key_text,subject_track,attempt,appointment,true);
  insert into dashboard_private.ops_registration_mutations(actor_id,request_key,task_id,mutation_type,target_fingerprint,response_payload)
    values(actor,key_text,subject_track.task_id,'complete_registration_observation_v1',fingerprint,response);
  return response;
end;
$fn$;

create function public.complete_registration_observation_v1(
  p_track_id uuid, p_observation_id uuid, p_decision_kind text, p_decision_note text,
  p_waiting_class_id uuid, p_confirm_attendance boolean, p_expected_observation_revision bigint,
  p_expected_feedback_revision bigint, p_expected_track_workflow_revision integer,
  p_expected_appointment_notification_revision integer, p_request_key text
) returns jsonb language sql volatile security invoker set search_path = ''
as $$ select dashboard_private.complete_registration_observation_v1_impl($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) $$;

alter table dashboard_private.registration_observation_decision_notes owner to postgres;
alter function public.complete_registration_observation_v1(uuid,uuid,text,text,uuid,boolean,bigint,bigint,integer,integer,text) owner to postgres;
alter function dashboard_private.complete_registration_observation_v1_impl(uuid,uuid,text,text,uuid,boolean,bigint,bigint,integer,integer,text) owner to postgres;
alter function public.save_registration_waiting_details_v3(uuid,text,uuid,text,integer,text) owner to postgres;
alter function dashboard_private.save_registration_waiting_details_v3_impl(uuid,text,uuid,text,integer,text) owner to postgres;
revoke all on function
  public.complete_registration_observation_v1(uuid,uuid,text,text,uuid,boolean,bigint,bigint,integer,integer,text),
  dashboard_private.complete_registration_observation_v1_impl(uuid,uuid,text,text,uuid,boolean,bigint,bigint,integer,integer,text),
  public.save_registration_waiting_details_v3(uuid,text,uuid,text,integer,text),
  dashboard_private.save_registration_waiting_details_v3_impl(uuid,text,uuid,text,integer,text)
  from public, anon, authenticated, service_role;
grant execute on function
  public.complete_registration_observation_v1(uuid,uuid,text,text,uuid,boolean,bigint,bigint,integer,integer,text),
  dashboard_private.complete_registration_observation_v1_impl(uuid,uuid,text,text,uuid,boolean,bigint,bigint,integer,integer,text),
  public.save_registration_waiting_details_v3(uuid,text,uuid,text,integer,text),
  dashboard_private.save_registration_waiting_details_v3_impl(uuid,text,uuid,text,integer,text)
  to authenticated;

-- Each patch must match the active definition exactly once. The helper is
-- transactional, ungranted and dropped before commit.
create function dashboard_private.patch_saved_stage_writer_v1(target regprocedure, anchor text, replacement text)
returns void language plpgsql security invoker set search_path = ''
as $fn$
declare definition text := pg_catalog.pg_get_functiondef(target);
begin
  if length(definition)-length(replace(definition,anchor,'')) <> length(anchor) then
    raise exception 'registration_saved_stage_definition_drift: %',target using errcode='55000';
  end if;
  execute replace(definition,anchor,replacement);
end;
$fn$;
revoke all on function dashboard_private.patch_saved_stage_writer_v1(regprocedure,text,text)
  from public, anon, authenticated, service_role;

-- Only the strict booking entry point opts into automatic advancement.
-- Legacy independent bookings continue to leave even terminal cases alone.
select dashboard_private.patch_saved_stage_writer_v1(
  'dashboard_private.save_registration_pending_observation_booking_v1_impl(uuid,uuid,text,uuid,text,integer,text)',
  $a$  elsif v_track.workflow_status <> 'observation_booking_pending'$a$,
  $b$  elsif v_track.workflow_status not in ('inquiry','level_test_requested','level_test_completed',
      'consultation_requested','observation_booking_pending','consultation_completed',
      'waiting_current_class','waiting_new_class','waiting_next_opening','observation_completed')
    or v_track.migration_review_required$b$);
select dashboard_private.patch_saved_stage_writer_v1(
  'dashboard_private.save_registration_pending_observation_booking_v1_impl(uuid,uuid,text,uuid,text,integer,text)',
  $a$  return dashboard_private.save_registration_observation_booking_v1_impl(
    p_track_id, null, p_class_id, p_session_authority, p_class_lesson_session_id,
    p_legacy_session_key, p_expected_workflow_revision, null, null, p_request_key
  );$a$,
  $b$  declare
    response jsonb;
    previous_status text := v_track.workflow_status;
  begin
    response := dashboard_private.save_registration_observation_booking_v1_impl(
      p_track_id, null, p_class_id, p_session_authority, p_class_lesson_session_id,
      p_legacy_session_key, p_expected_workflow_revision, null, null, p_request_key);
    if v_receipt.request_key is not null then return response; end if;
    update public.ops_registration_observations o set booking_stage_origin=previous_status
    where o.id=(response#>>'{observation,observationId}')::uuid and o.track_id=p_track_id;
    if not found then raise exception 'registration_observation_not_found' using errcode='P0002'; end if;
    if previous_status='observation_booking_pending' then return response; end if;
    perform dashboard_private.assert_registration_workflow_status_access(p_track_id,'observation_requested');
    update public.ops_registration_subject_tracks t
    set workflow_status='observation_requested', workflow_revision=t.workflow_revision+1,
        -- The legacy return pair has a four-value CHECK. Match the existing
        -- booking writer's fallback for older readers. Cancellation uses the
        -- exact booking_stage_origin recorded above, never this fallback.
        observation_return_workflow_status=case
          when previous_status='observation_completed' then v_track.observation_return_workflow_status
          when previous_status in ('waiting_new_class','waiting_current_class','waiting_next_opening') then previous_status
          else 'consultation_completed' end,
        workflow_status_entered_at=pg_catalog.now(), updated_at=pg_catalog.now()
    where t.id=p_track_id returning t.* into v_track;
    response := response || pg_catalog.jsonb_build_object('workflowStatus','observation_requested',
      'workflowRevision',v_track.workflow_revision);
    update dashboard_private.registration_observation_mutation_requests r set response_payload=response
    where r.actor_profile_id=v_actor and r.request_key=p_request_key and r.track_id=p_track_id and r.operation='book';
    if not found then raise exception 'registration_observation_not_found' using errcode='P0002'; end if;
    perform dashboard_private.write_registration_track_event_v2(v_track.task_id,p_track_id,
      'registration_workflow_status_changed',previous_status,'observation_requested','observation_booked',
      pg_catalog.jsonb_build_object('workflowStatus','observation_requested','workflowRevision',v_track.workflow_revision,
        'observationId',response#>>'{observation,observationId}'),'user',null);
    return response;
  end;$b$);

select dashboard_private.patch_saved_stage_writer_v1(
  'dashboard_private.get_registration_observation_manager_detail_v1_impl(uuid,integer)',
  $a$'feedbackRevision', observation.feedback_revision
      ),$a$,
  $b$'feedbackRevision', observation.feedback_revision
      ) || coalesce((select pg_catalog.jsonb_build_object('decisionNote', n.note)
          from dashboard_private.registration_observation_decision_notes n
          where n.observation_id=observation.id), '{}'::jsonb),$b$);

-- The existing cancel RPC already owns the appointment and revision checks.
-- A terminal, independent, or superseded booking cannot rewind this track.
create function dashboard_private.reconcile_registration_booking_cancel_v1(
  p_track_id uuid,p_observation_id uuid
) returns public.ops_registration_subject_tracks language plpgsql security invoker set search_path = ''
as $fn$
declare
  t public.ops_registration_subject_tracks%rowtype;
  target text;
begin
  select track.* into strict t from public.ops_registration_subject_tracks track where track.id=p_track_id for update;
  select o.booking_stage_origin into target from public.ops_registration_observations o
    where o.track_id=t.id and o.id=p_observation_id and o.status='canceled';
  if target is not null and t.workflow_status='observation_requested' and t.archived_at is null and not exists (
    select from public.ops_registration_observations o
    where o.track_id=t.id and o.id<>p_observation_id and o.status in ('scheduled','attended_feedback_pending')
      and o.decision_kind is null
  ) then
    if target in ('inquiry','level_test_requested','level_test_completed','consultation_requested',
        'consultation_completed','observation_booking_pending') then
      target := dashboard_private.registration_prior_saved_stage_v1(t.task_id,t.id);
    end if;
    perform dashboard_private.assert_registration_workflow_status_access(t.id,target);
    update public.ops_registration_subject_tracks track set workflow_status=target,
      workflow_revision=track.workflow_revision+1, workflow_status_entered_at=pg_catalog.now(),
      observation_return_workflow_status=case when target='observation_completed' then track.observation_return_workflow_status end,
      updated_at=pg_catalog.now()
      where track.id=p_track_id returning track.* into t;
    perform dashboard_private.write_registration_track_event_v2(t.task_id,t.id,
      'registration_workflow_status_changed','observation_requested',target,'observation_canceled',
      pg_catalog.jsonb_build_object('workflowStatus',target,'workflowRevision',t.workflow_revision,
        'observationId',p_observation_id),'user',null);
  end if;
  return t;
end;
$fn$;
alter function dashboard_private.reconcile_registration_booking_cancel_v1(uuid,uuid) owner to postgres;
revoke all on function dashboard_private.reconcile_registration_booking_cancel_v1(uuid,uuid)
  from public, anon, authenticated, service_role;
select dashboard_private.patch_saved_stage_writer_v1(
  'dashboard_private.cancel_registration_observation_v1_impl(uuid,integer,bigint,text)',
  $a$  v_response := dashboard_private.registration_observation_response_v1($a$,
  $b$  v_track := dashboard_private.reconcile_registration_booking_cancel_v1(v_track.id,v_observation.id);
  v_response := dashboard_private.registration_observation_response_v1($b$);

-- Canceling the parent and removing a subject from a shared reservation
-- both cancel a child attempt. The helper ignores superseded attempts.
create function dashboard_private.reconcile_canceled_level_attempt_v1()
returns trigger language plpgsql security invoker set search_path = ''
as $fn$
begin
  perform dashboard_private.advance_registration_level_test_fact_v1(new.track_id,new.id);
  return new;
end;
$fn$;
alter function dashboard_private.reconcile_canceled_level_attempt_v1() owner to postgres;
revoke all on function dashboard_private.reconcile_canceled_level_attempt_v1() from public,anon,authenticated,service_role;
create trigger reconcile_canceled_level_attempt
after update of status on public.ops_registration_level_tests
for each row when (old.status in ('scheduled','in_progress') and new.status='canceled')
execute function dashboard_private.reconcile_canceled_level_attempt_v1();

-- Keep replay, access, and booked-session checks first. A legacy operation
-- may acknowledge a real reservation or final subject completion only.
select dashboard_private.patch_saved_stage_writer_v1(
  'dashboard_private.set_registration_workflow_status_v1_impl(uuid,text,integer,text)',
  $a$  v_status_changed := v_track.workflow_status is distinct from v_workflow_status;$a$,
  $b$  v_status_changed := v_track.workflow_status is distinct from v_workflow_status;
  if v_status_changed and not (
    (v_workflow_status='observation_requested' and v_track.workflow_status in (
      'inquiry','consultation_requested','consultation_completed','observation_booking_pending',
      'waiting_current_class','waiting_new_class','waiting_next_opening'))
    or (v_workflow_status='registered' and not v_track.migration_review_required
      and v_track.workflow_status in ('enrollment_requested','payment_in_progress')
      -- Keep existing payment processing independent from the shared checklist.
      and (v_track.workflow_status='payment_in_progress' or exists (
        select from public.ops_registration_details d where d.task_id=v_track.task_id
          and d.admission_checklist->>'registrationCompleted'='true'))
      and case when pg_catalog.jsonb_array_length(v_track.enrollment_detail_rows)>0 then
        not exists (select from pg_catalog.jsonb_array_elements(v_track.enrollment_detail_rows) r
          where nullif(pg_catalog.btrim(r->>'classId'),'') is null
            or nullif(pg_catalog.btrim(r->>'classStartDate'),'') is null
            or nullif(pg_catalog.btrim(r->>'classStartSessionKey'),'') is null
            or nullif(pg_catalog.btrim(r->>'classStartSession'),'') is null)
      else coalesce((select pg_catalog.bool_and(
          e.class_id is not null and e.class_start_date is not null
          and nullif(pg_catalog.btrim(e.class_start_session_key),'') is not null
          and nullif(pg_catalog.btrim(e.class_start_session),'') is not null)
        from public.ops_registration_enrollments e where e.track_id=v_track.id
          and e.status in ('planned','enrolled')),false) end)
  ) then
    raise exception 'registration_workflow_fact_required' using errcode='23514';
  end if;$b$);

-- A legacy waiting edit must not erase a guarded placement.
select dashboard_private.patch_saved_stage_writer_v1(
  'dashboard_private.save_registration_waiting_details_v2_impl(uuid,text,uuid,text,text)',
  $a$  update public.ops_registration_subject_tracks track
  set waiting_detail_kind$a$,
  $b$  if exists(select from public.ops_registration_subject_tracks locked where locked.id=p_track_id
    and (locked.workflow_status in ('waiting_current_class','waiting_new_class','waiting_next_opening')
      or locked.observation_return_workflow_status in ('waiting_current_class','waiting_new_class','waiting_next_opening'))) then
    raise exception 'registration_workflow_status_refresh_required' using errcode='23514';
  end if;
  update public.ops_registration_subject_tracks track
  set waiting_detail_kind$b$);

-- Exact observation tabs plus the previous aggregate view and count.
select dashboard_private.patch_saved_stage_writer_v1(
  'dashboard_private.ops_task_page_assert_filters_v1(text,jsonb)',
  $a$'observation','enrollment','payment','completed'$a$,
  $b$'observation','observation_requested','observation_completed','enrollment','payment','completed'$b$);
do $views$
declare target regprocedure; alias_name text; anchor text;
begin
  foreach target in array array[
    'dashboard_private.ops_task_numbered_keys_v1(text,jsonb)'::regprocedure,
    'dashboard_private.ops_task_page_source_v1(text,jsonb)'::regprocedure
  ] loop
    foreach alias_name in array array['summary','search_track'] loop
      anchor := format($a$when 'enrollment' then %s.workflow_status = 'enrollment_requested'$a$,alias_name);
      perform dashboard_private.patch_saved_stage_writer_v1(target,anchor,format(
        $b$when 'observation_requested' then %1$s.workflow_status in ('observation_booking_pending','observation_requested','observation_feedback_pending')
          when 'observation_completed' then %1$s.workflow_status = 'observation_completed'
          $b$,alias_name) || anchor);
    end loop;
  end loop;
end;
$views$;
select dashboard_private.patch_saved_stage_writer_v1(
  'dashboard_private.ops_registration_task_stats_v1(jsonb)',
  $a$) then 'observation'$a$,
  $b$) then case when summary.workflow_status='observation_completed' then 'observation_completed' else 'observation_requested' end$b$);
select dashboard_private.patch_saved_stage_writer_v1(
  'dashboard_private.ops_registration_task_stats_v1(jsonb)',
  $a$  ), selected as materialized ($a$,
  $b$    union all
    select task_id, task_status, 'observation', director_profile_id
    from exact_memberships where view_key in ('observation_requested','observation_completed')
  ), selected as materialized ($b$);
select dashboard_private.patch_saved_stage_writer_v1(
  'dashboard_private.ops_registration_task_stats_v1(jsonb)',
  $a$('observation'::text),$a$,
  $b$('observation'::text), ('observation_requested'), ('observation_completed'),$b$);
drop function dashboard_private.patch_saved_stage_writer_v1(regprocedure,text,text);
notify pgrst, 'reload schema';

-- This one prerequisite intentionally pins the exact pending checks; validation is a separate required migration.

-- 20261212174600_ops_terminal_count_free_pages.sql original SHA-256 b0c745afac868185b1acdc274fe3e8e99c40be91979429536a869ca9d72ff350
set local search_path to default;
set local lock_timeout to default;
set local statement_timeout to default;
set local lock_timeout = '5s';
set local statement_timeout = '30s';
set local search_path = '';

-- Only an unapplied 174600 may be installed. A version in the ledger cannot
-- attest the original file bytes. Resolve it separately without reusing it.
do $prerequisites$
declare
  stats_body text;
begin
  if to_regclass('supabase_migrations.schema_migrations') is not null then
    if exists (select from supabase_migrations.schema_migrations where version = '20261212174600') then
      raise exception 'ops_terminal_version_already_recorded' using errcode='55000';
    end if;
  end if;

  -- Preserve the existing anchor diagnostic even before the patch helper exists.
  select prosrc into stats_body from pg_catalog.pg_proc
  where oid=to_regprocedure('dashboard_private.ops_registration_task_stats_v1(jsonb)');
  if strpos(stats_body,'where track.archived_at is null') = 0 then
    raise exception 'ops_terminal_count_definition_drift: where track.archived_at is null' using errcode='55000';
  end if;

  -- Exact PG17 definitions after the four saved-fact migrations, including
  -- both split views, their writers and their role boundaries.
  if exists (
    select from (values
      ('dashboard_private.advance_registration_level_test_fact_v1(uuid,uuid)',
       'd850a67420f57e981d2ca959cf59d0e151b9dfe349410ac185ef2d50acd7a334', false),
      ('dashboard_private.complete_registration_observation_v1_impl(uuid,uuid,text,text,uuid,boolean,bigint,bigint,integer,integer,text)',
       '680307bca14f8ac2a4215c2b10f299f225f196c709af3a3239229561631952bc', true),
      ('dashboard_private.ops_registration_task_stats_v1(jsonb)',
       'd01a57b08ce8c9a361b53f49ca9768e5dd88af6c61550fd842d32b91be3db71d', true),
      ('dashboard_private.ops_task_numbered_keys_v1(text,jsonb)',
       '8174288a9fe5e8d64541185727e409bdcfab80b880fc381d83ce3c6e39d215a7', true),
      ('dashboard_private.ops_task_page_assert_filters_v1(text,jsonb)',
       '9ebe1460c8a00e21b10bcc0875787734b589057b6b0d8c019cf0a368b4b38c37', true),
      ('dashboard_private.ops_task_page_source_v1(text,jsonb)',
       '93e054de368d53557834a31adcf634e1f375b14af6735f0516ca76be7bff1625', true),
      ('dashboard_private.registration_prior_saved_stage_v1(uuid,uuid)',
       '3d13425482ac3ab2d69ae31cfefeb5118e9c216f86091680870fa1ddbe0b61f8', false),
      ('dashboard_private.save_registration_consultation_progress_v3_impl(uuid,text,text,text,integer,text,boolean,timestamp with time zone)',
       '3a5eaaa97906eec406bf218da46e68044fb3875634287f0b1e93e5ca82af429e', true),
      ('dashboard_private.save_registration_waiting_details_v3_impl(uuid,text,uuid,text,integer,text)',
       '3e4ec544fe26be7ec5f7b9152dcf26a7ee785dcc6bf139b2201db6f9034a1d54', true)
    ) as expected(signature, digest, callable)
    left join pg_catalog.pg_proc p on p.oid=pg_catalog.to_regprocedure(expected.signature)
    where p.proowner is distinct from 'postgres'::regrole
       or encode(sha256(convert_to(pg_get_functiondef(p.oid),'UTF8')),'hex') is distinct from expected.digest
       or array(select item::text from unnest(p.proacl) item order by item::text collate "C")
          is distinct from case when expected.callable
            then array['authenticated=X/postgres','postgres=X/postgres']
            else array['postgres=X/postgres'] end
  ) or exists (
    select from (values
      ('public.ops_registration_subject_tracks','waiting_return_workflow_status'),
      ('public.ops_registration_subject_tracks','waiting_return_observation_status'),
      ('public.ops_registration_observations','booking_stage_origin')
    ) as required(relation, column_name)
    where not exists (
      select from pg_catalog.pg_attribute a
      where a.attrelid=to_regclass(required.relation) and a.attname=required.column_name
        and a.atttypid='text'::regtype and not a.attisdropped
    )
  ) or not exists (
    select from pg_catalog.pg_class
    where oid=to_regclass('dashboard_private.registration_observation_decision_notes') and relrowsecurity
  ) or exists (
    select from (values
      ('public.ops_registration_subject_tracks','ops_registration_subject_tracks_workflow_status_check',
       '0bf474810594020113832652414b894e3ffabeb361a199a3767bcdad05dd4a16'),
      ('public.ops_registration_consultations','ops_registration_consultations_check',
       'fa7bc4d14629acf2aeb73454f916a67b77c2c15bdd155cd15373e1be50a05fd4')
    ) as required(relation, constraint_name, digest)
    where not exists (
      select from pg_catalog.pg_constraint c
      where c.conrelid=to_regclass(required.relation) and c.conname=required.constraint_name
        and c.contype='c' and not c.convalidated
        and encode(sha256(convert_to(pg_get_constraintdef(c.oid),'UTF8')),'hex')=required.digest
    )
  ) then
    raise exception 'registration_terminal_stats_prerequisite_drift' using errcode='55000';
  end if;
end
$prerequisites$;

-- Generate additive definitions from the final migration-chain bodies. Keep
-- v1 callers/ACL intact and fail closed if an expected source anchor drifts.
create function pg_temp.terminal_patch(body text, old text, replacement text, expected integer default 1)
returns text language plpgsql as $patch$
begin
  if old = '' or (length(body)-length(replace(body,old,'')))/length(old) <> expected then
    raise exception 'ops_terminal_count_definition_drift: %', left(old,120) using errcode='55000';
  end if;
  return replace(body,old,replacement);
end
$patch$;

-- Keep the exact pre-existing catalog entries for an atomic replay check.
create temporary table terminal_reader_targets on commit drop as
select signature, to_jsonb(p) as prior
from unnest(array[
    'public.list_ops_task_numbered_page_v2(text,jsonb,integer,integer)',
    'public.list_makeup_numbered_page_v2(jsonb,integer,integer)',
    'public.get_ops_task_list_stats_v2(text,jsonb)',
    'dashboard_private.list_ops_task_numbered_page_v2_common_impl_v1(text,jsonb,integer,integer)',
    'dashboard_private.list_makeup_numbered_page_v2_common_impl_v1(jsonb,integer,integer)',
    'dashboard_private.teacher_operational_numbered_v2(text,text,jsonb,integer,integer)',
    'dashboard_private.ops_registration_task_stats_v2(jsonb)',
    'dashboard_private.ops_task_list_stats_active_v2(text,jsonb)',
    'dashboard_private.ops_task_terminal_list_stats_v2(text,jsonb)'
]) as targets(signature)
left join pg_catalog.pg_proc p on p.oid=pg_catalog.to_regprocedure(signature);

do $pages$
declare source regprocedure; def text;
begin
  foreach source in array array[
    'public.list_ops_task_numbered_page_v1(text,jsonb,integer,integer)'::regprocedure,
    'dashboard_private.list_ops_task_numbered_page_v1_common_impl_v1(text,jsonb,integer,integer)'::regprocedure
  ] loop
    def := pg_get_functiondef(source);
    if (select pronamespace = 'dashboard_private'::regnamespace from pg_proc where oid=source) then
      def := pg_temp.terminal_patch(def,'dashboard_private.list_ops_task_numbered_page_v1_common_impl_v1(', 'dashboard_private.list_ops_task_numbered_page_v2_common_impl_v1(');
    else
      def := pg_temp.terminal_patch(def,'public.list_ops_task_numbered_page_v1(', 'public.list_ops_task_numbered_page_v2(');
      def := pg_temp.terminal_patch(def,$old$'ops_page',jsonb_build_object($old$,$new$'ops_page_v2',jsonb_build_object($new$);
    end if;
    def := pg_temp.terminal_patch(def,'  is_header boolean;', $new$  is_header boolean;
  terminal boolean := coalesce(
    (p_type='registration' and p_filters->>'view' in ('registered','not_registered','inquiry_only','completed'))
    or (p_type in ('transfer','withdrawal') and p_filters->>'view'='closed'), false);$new$);
    def := pg_temp.terminal_patch(def,$old$offset ((p_page::bigint - 1) * p_page_size::bigint) limit p_page_size
  ), page_input$old$,$new$offset ((p_page::bigint - 1) * p_page_size::bigint) limit (p_page_size + terminal::integer)
  ), selected_visible as materialized (
    select * from selected order by ordinal limit p_page_size
  ), page_input$new$);
    def := pg_temp.terminal_patch(def,' as matching_ids from selected',' as matching_ids from selected_visible');
    def := pg_temp.terminal_patch(def,'from projected join selected using(id)','from projected join selected_visible selected using(id)');
    def := pg_temp.terminal_patch(def,$old$'totalCount',(select pg_catalog.count(*) from eligible)
  ) into result;$old$,$new$'totalCount',case when terminal then null::bigint else (select pg_catalog.count(*) from eligible) end
  ) || case when terminal then pg_catalog.jsonb_build_object('hasNextPage',
    exists(select 1 from selected order by ordinal offset p_page_size))
    else '{}'::jsonb end into result;$new$);
    execute def;
  end loop;
end
$pages$;

do $makeup$
declare source regprocedure; def text;
begin
  foreach source in array array[
    'public.list_makeup_numbered_page_v1(jsonb,integer,integer)'::regprocedure,
    'dashboard_private.list_makeup_numbered_page_v1_common_impl_v1(jsonb,integer,integer)'::regprocedure
  ] loop
    def := pg_get_functiondef(source);
    if (select pronamespace = 'dashboard_private'::regnamespace from pg_proc where oid=source) then
      def := pg_temp.terminal_patch(def,'dashboard_private.list_makeup_numbered_page_v1_common_impl_v1(', 'dashboard_private.list_makeup_numbered_page_v2_common_impl_v1(');
    else
      def := pg_temp.terminal_patch(def,'public.list_makeup_numbered_page_v1(', 'public.list_makeup_numbered_page_v2(');
      def := pg_temp.terminal_patch(def,$old$'makeup_page',jsonb_build_object($old$,$new$'makeup_page_v2',jsonb_build_object($new$);
    end if;
    def := pg_temp.terminal_patch(def,'needs_keys boolean;', $new$needs_keys boolean; terminal boolean := coalesce(p_filters->>'view'='closed',false);$new$);
    -- A live view and all four live badges can be served without copying
    -- historical requests (including their slot payloads) into membership.
    def := pg_temp.terminal_patch(def,$old$from public.makeup_requests r
 ), membership as materialized ($old$,$new$from public.makeup_requests r
  where terminal or r.status not in ('completed','rejected','canceled')
 ), membership as materialized ($new$);
    def := pg_temp.terminal_patch(def,$old$limit p_page_size offset (p_page::bigint-1)*p_page_size
 ), teacher_sources$old$,$new$limit (p_page_size + terminal::integer) offset (p_page::bigint-1)*p_page_size
 ), selected_visible as materialized (
  select * from selected order by position limit p_page_size
 ), teacher_sources$new$);
    def := pg_temp.terminal_patch(def,$old$0::bigint count,0 source,$old$,$new$case when terminal then null::bigint else 0::bigint end count,0 source,$new$);
    def := pg_temp.terminal_patch(def,$old$count(*),1,0 from current_view a where f->>'subject'='all' or public.makeup_numbered_trim_v1(a.subject)=f->>'subject' group by 1,2$old$,$new$count(*),1,0 from current_view a where not terminal and (f->>'subject'='all' or public.makeup_numbered_trim_v1(a.subject)=f->>'subject') group by 1,2
  union all
  select distinct case when a.teacher_catalog_id is not null then 'id:'||a.teacher_catalog_id else 'name:'||a.teacher_label end,a.teacher_label,null::bigint,1,0
  from current_view a where terminal and (f->>'subject'='all' or public.makeup_numbered_trim_v1(a.subject)=f->>'subject')$new$);
    def := pg_temp.terminal_patch(def,$old$'totalCount',(select count(*) from filtered),$old$,$new$'totalCount',case when terminal then null::bigint else (select count(*) from filtered) end,$new$);
    def := pg_temp.terminal_patch(def,$old$array['mine','approvalPending','makeupPending','refundPending','closed'])v$old$,$new$array['mine','approvalPending','makeupPending','refundPending'])v$new$);
    def := pg_temp.terminal_patch(def,$old$'count',(select count(*) from current_view where public.makeup_numbered_trim_v1(subject)=s)$old$,$new$'count',case when terminal then null::bigint else (select count(*) from current_view where public.makeup_numbered_trim_v1(subject)=s) end$new$);
    def := pg_temp.terminal_patch(def,$old$ from selected),'[]')) into result;$old$,$new$ from selected_visible),'[]')) || case when terminal then
   jsonb_build_object('hasNextPage',exists(select 1 from selected order by position offset p_page_size)) else '{}'::jsonb end into result;$new$);
    execute def;
  end loop;
end
$makeup$;

do $reg_stats$
declare def text := pg_get_functiondef('dashboard_private.ops_registration_task_stats_v1(jsonb)'::regprocedure);
begin
  def := pg_temp.terminal_patch(def,'dashboard_private.ops_registration_task_stats_v1(', 'dashboard_private.ops_registration_task_stats_v2(');
  def := pg_temp.terminal_patch(def,'where track.archived_at is null',
    $new$where track.archived_at is null
        and track.workflow_status not in ('registered','not_registered','inquiry_only')$new$);
  def := pg_temp.terminal_patch(def,$old$where view_key in ('waiting_current_class','waiting_opening','registered','not_registered','inquiry_only')$old$,
    $new$where view_key in ('waiting_current_class','waiting_opening')$new$);
  def := pg_temp.terminal_patch(def,$old$      ('completed'::text),$old$,$new$      $new$);
  def := pg_temp.terminal_patch(def,$old$('waiting_opening'), ('waiting_current_class'), ('registered'), ('not_registered'), ('inquiry_only')$old$,
    $new$('waiting_opening'), ('waiting_current_class')$new$);
  def := pg_temp.terminal_patch(def,$old$'total', (select pg_catalog.count(*) from selected),$old$,$new$'total', case when p_filters->>'view' in ('registered','not_registered','inquiry_only','completed') then null::bigint else (select pg_catalog.count(*) from selected) end,$new$);
  execute def;
end
$reg_stats$;

do $ops_stats$
declare def text := pg_get_functiondef('dashboard_private.ops_task_list_stats_legacy_v1(text,jsonb)'::regprocedure);
begin
  def := pg_temp.terminal_patch(def,'dashboard_private.ops_task_list_stats_legacy_v1(', 'dashboard_private.ops_task_list_stats_active_v2(');
  def := pg_temp.terminal_patch(def,$old$('applicant'),('operations'),('closed')$old$,$new$('applicant'),('operations')$new$,3);
  def := pg_temp.terminal_patch(def,$old$values ('applicant'::text), ('operations'::text), ('closed'::text)$old$,
    $new$values ('applicant'::text), ('operations'::text)$new$);
  -- Closed facet options retain labels, but all aggregations of terminal rows
  -- are bypassed. Active role-specific reuse/deep facet paths stay as they are.
  def := pg_temp.terminal_patch(def,$old$begin

  if public.current_dashboard_role()='teacher'$old$,$new$begin

  -- The legacy key reader's ELSE branch treats a JSON-null view as closed.
  if p_type in ('transfer','withdrawal') and p_filters->>'view' is null then
    raise exception 'ops_task_filters_invalid' using errcode='22023';
  end if;
  if p_type in ('transfer','withdrawal') and p_filters->>'view'='closed' then
    return dashboard_private.ops_task_terminal_list_stats_v2(p_type,p_filters);
  end if;
  if public.current_dashboard_role()='teacher'$new$);
  execute def;
end
$ops_stats$;

create or replace function dashboard_private.ops_task_terminal_list_stats_v2(p_type text,p_filters jsonb)
returns jsonb language plpgsql stable security invoker set search_path='' set timezone='Asia/Seoul' as $body$
declare
  scoped_teacher boolean:=public.current_dashboard_role()='teacher';
  reuse_keys boolean:=nullif(p_filters->>'subject','') is null and nullif(p_filters->>'teacher','') is null;
  result jsonb;
begin
  if p_type not in ('transfer','withdrawal') or p_filters->>'view' is distinct from 'closed' then
    raise exception 'ops_terminal_list_stats_scope_invalid' using errcode='22023';
  end if;
  perform dashboard_private.ops_task_page_assert_filters_v1(p_type,p_filters);
  if scoped_teacher then perform dashboard_private.assert_teacher_operational_filters_v1(p_type,p_filters);end if;
  with live_views(key) as (values ('applicant'::text),('operations'::text)),
  -- With neither facet selected, the two self-excluding scopes coincide.
  subject_keys as materialized (
    select id from dashboard_private.ops_task_numbered_keys_v1(p_type,jsonb_set(p_filters,'{subject}','null'))
  ), teacher_keys as (
    select id from subject_keys where reuse_keys
    union all
    select id from dashboard_private.ops_task_numbered_keys_v1(p_type,jsonb_set(p_filters,'{teacher}','null')) where not reuse_keys
  ), subjects as (
    select distinct coalesce(nullif(t.subject,''),'-') collate dashboard_private.ko_numeric label
    from subject_keys k
    join public.ops_tasks t on t.id=k.id
    order by label
    limit case when scoped_teacher then null else 100 end
  ), teacher_names as (
    select case p_type when 'withdrawal' then w.teacher_name else x.from_teacher_name end as name
    from teacher_keys k
    left join public.ops_withdrawal_details w on w.task_id=k.id
    left join public.ops_transfer_details x on x.task_id=k.id
  ), teachers as (
    -- V1 staff facets use the display scalar. Teacher facets use the raw label.
    select distinct case when scoped_teacher then coalesce(nullif(name,''),'미지정')
      else dashboard_private.ops_task_page_text_v1(name,'미지정') end collate dashboard_private.ko_numeric label
    from teacher_names
    order by label
    limit case when scoped_teacher then null else 100 end
  )
  select jsonb_build_object('total',null::bigint,'byStatus','{}'::jsonb,
    'byView',(select jsonb_object_agg(key,(select count(*) from dashboard_private.ops_task_numbered_keys_v1(
      p_type,jsonb_set(p_filters,'{view}',to_jsonb(key))))) from live_views),
    'metrics','{}'::jsonb,
    'facets',jsonb_build_object(
      'subject',coalesce((select jsonb_agg(jsonb_build_object('value',label,'label',label,'count',null::bigint) order by label collate dashboard_private.ko_numeric) from subjects),'[]'),
      'teacher',coalesce((select jsonb_agg(jsonb_build_object('value',label,'label',label,'count',null::bigint) order by label collate dashboard_private.ko_numeric) from teachers),'[]')
    )) into result;
  return result;
end
$body$;

-- Keep exact teacher profile check and restricted columns. The private
-- invoker-preserved page implementation is reachable only from this gateway.
create or replace function dashboard_private.teacher_operational_numbered_v2(p_operation text,p_type text,p_filters jsonb,p_page integer,p_page_size integer)
returns jsonb language plpgsql stable security definer set search_path='' as $body$
declare result jsonb;
begin
  if not exists(select 1 from public.profiles p join auth.users u on u.id=p.id
    where p.id=auth.uid() and p.role='teacher' and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())) then
    raise exception 'operational_common_read_forbidden' using errcode='42501';
  end if;
  if p_operation in ('ops_page_v2','ops_stats_v2') then
    perform dashboard_private.assert_teacher_operational_filters_v1(p_type,p_filters);
    if p_operation='ops_stats_v2' then
      if p_type='registration' then return dashboard_private.ops_registration_task_stats_v2(p_filters);end if;
      return dashboard_private.ops_task_list_stats_active_v2(p_type,p_filters);
    end if;
    result:=dashboard_private.list_ops_task_numbered_page_v2_common_impl_v1(p_type,p_filters,p_page,p_page_size);
    return jsonb_set(result,'{rows}',coalesce((select jsonb_agg(dashboard_private.teacher_operational_common_ops_v1(r) order by ord)
      from jsonb_array_elements(result->'rows') with ordinality a(r,ord)),'[]'));
  elsif p_operation='makeup_page_v2' then
    if (nullif(p_filters->>'filterColumn','') is not null and p_filters->>'filterColumn' not in(
      'status','className','subject','teacher','requester','cancelDate','makeupAt','makeupRoom','approver','submittedAt','revisionRequestedAt','approvedAt','rejectedAt','canceledAt'))
      or (nullif(p_filters->>'sortColumn','') is not null and p_filters->>'sortColumn' not in(
      'status','className','subject','teacher','requester','cancelDate','makeupAt','makeupRoom','approver','submittedAt','revisionRequestedAt','approvedAt','rejectedAt','canceledAt')) then
      raise exception 'operational_common_filter_forbidden' using errcode='42501';
    end if;
    result:=dashboard_private.list_makeup_numbered_page_v2_common_impl_v1(p_filters,p_page,p_page_size);
    return jsonb_set(result,'{rows}',coalesce((select jsonb_agg(dashboard_private.teacher_common_makeup_v1(r) order by ord)
      from jsonb_array_elements(result->'rows') with ordinality a(r,ord)),'[]'));
  end if;
  raise exception 'operational_common_read_forbidden' using errcode='42501';
end
$body$;

create or replace function public.get_ops_task_list_stats_v2(p_type text,p_filters jsonb)
returns jsonb language plpgsql stable security invoker set search_path='' as $body$
begin
  if auth.uid() is null then raise exception 'ops_task_auth_required' using errcode='42501';end if;
  if public.current_dashboard_role()='teacher' and p_type in ('registration','transfer','withdrawal') then
    return dashboard_private.teacher_operational_numbered_v2('ops_stats_v2',p_type,p_filters,null,null);
  end if;
  if p_type='registration' then return dashboard_private.ops_registration_task_stats_v2(p_filters);end if;
  if p_type in ('transfer','withdrawal') then return dashboard_private.ops_task_list_stats_active_v2(p_type,p_filters);end if;
  return public.get_ops_task_list_stats_v1(p_type,p_filters);
end
$body$;

do $bind$
declare def text; f regprocedure; target record;
begin
  def:=pg_get_functiondef('public.list_ops_task_numbered_page_v2(text,jsonb,integer,integer)'::regprocedure);
  execute pg_temp.terminal_patch(def,
    $old$dashboard_private.teacher_operational_read_v1('ops_page_v2',jsonb_build_object('p_type',p_type,'p_filters',p_filters,'p_page',p_page,'p_page_size',p_page_size))$old$,
    $new$dashboard_private.teacher_operational_numbered_v2('ops_page_v2',p_type,p_filters,p_page,p_page_size)$new$);
  def:=pg_get_functiondef('public.list_makeup_numbered_page_v2(jsonb,integer,integer)'::regprocedure);
  execute pg_temp.terminal_patch(def,
    $old$dashboard_private.teacher_operational_read_v1('makeup_page_v2',jsonb_build_object('p_filters',p_filters,'p_page',p_page,'p_page_size',p_page_size))$old$,
    $new$dashboard_private.teacher_operational_numbered_v2('makeup_page_v2',null,p_filters,p_page,p_page_size)$new$);
  if (select count(prior) not in (0,count(*)) from pg_temp.terminal_reader_targets) then
    raise exception 'ops_terminal_partial_install' using errcode='55000';
  end if;
  for target in select * from pg_temp.terminal_reader_targets loop
    f := target.signature::regprocedure;
    execute format('alter function %s owner to postgres',f);
    execute format('revoke all on function %s from public,anon,authenticated,service_role',f);
    if f::text not like '%_common_impl_v1(%' then execute format('grant execute on function %s to authenticated',f);end if;
    -- Replaying an identical migration must never replace a changed function,
    -- owner or grant. A changed V1 requires a separately reviewed upgrade.
    if target.prior is not null and target.prior is distinct from
      (select to_jsonb(p) from pg_catalog.pg_proc p where p.oid=f) then
      raise exception 'ops_terminal_existing_reader_drift: %', f using errcode='55000';
    end if;
  end loop;
end
$bind$;

drop function pg_temp.terminal_patch(text,text,text,integer);
notify pgrst,'reload schema';

-- compatibility-exploratory.sql original SHA-256 b57b2b417a21091e18b9fb785d445949acbb2d5a23c723ec5bf3b9dbd7cb6381
set local search_path to default;
set local lock_timeout to default;
set local statement_timeout to default;
-- Legacy compatibility follows the versioned readers in the same Phase A transaction.
set local lock_timeout='5s';
set local statement_timeout='30s';
set local search_path='';
create temporary table old_contract on commit drop as
select oid,proowner,proacl,prosecdef,provolatile,proconfig
from pg_catalog.pg_proc
where oid in (
 'public.list_ops_task_numbered_page_v1(text,jsonb,integer,integer)'::regprocedure,
 'dashboard_private.advance_registration_level_test_fact_v1(uuid,uuid)'::regprocedure,
 'dashboard_private.save_registration_level_test_result_impl(uuid,text,text,text)'::regprocedure
);
create function pg_temp.exact_swap(body text,old text,replacement text)
returns text language plpgsql security invoker as $fn$
begin
 if old='' or (length(body)-length(replace(body,old,'')))/length(old)<>1 then
   raise exception 'registration_legacy_compatibility_definition_drift' using errcode='55000';
 end if;
 return replace(body,old,replacement);
end
$fn$;
do $proof$
declare go text; before_v2 text;
begin
 before_v2 := pg_catalog.pg_get_functiondef('public.list_ops_task_numbered_page_v2(text,jsonb,integer,integer)'::regprocedure);
 go := pg_catalog.pg_get_functiondef('public.list_ops_task_numbered_page_v1(text,jsonb,integer,integer)'::regprocedure);
 go := pg_temp.exact_swap(go,
$a$then return dashboard_private.teacher_operational_read_v1('ops_page',jsonb_build_object('p_type',p_type,'p_filters',p_filters,'p_page',p_page,'p_page_size',p_page_size));end if;$a$,
$b$then
   result := dashboard_private.teacher_operational_read_v1('ops_page',jsonb_build_object('p_type',p_type,'p_filters',p_filters,'p_page',p_page,'p_page_size',p_page_size));
 else$b$);
 go := pg_temp.exact_swap(go, $a$  return result;$a$,$b$  end if;
  -- Transform only the already-scoped response for legacy clients. The V2
  -- definition passes canonical values through, including exact terminal behavior.
  if p_type='registration' and pg_catalog.jsonb_typeof(result->'rows')='array' then
    select pg_catalog.jsonb_set(result,'{rows}',coalesce(pg_catalog.jsonb_agg(
      case when pg_catalog.jsonb_typeof(r.row_data->'registrationTracks')='array' then
        pg_catalog.jsonb_set(r.row_data,'{registrationTracks}',(
          select coalesce(pg_catalog.jsonb_agg(
            case when t.track->>'workflowStatus'='level_test_completed'
              then pg_catalog.jsonb_set(t.track,'{workflowStatus}','"level_test_requested"'::jsonb,false)
              else t.track end order by t.track_index
          ),'[]'::jsonb)
          from pg_catalog.jsonb_array_elements(r.row_data->'registrationTracks')
             with ordinality as t(track,track_index)
        ),false)
      else r.row_data end order by r.row_index),'[]'::jsonb),false)
    into result
    from pg_catalog.jsonb_array_elements(result->'rows') with ordinality as r(row_data,row_index);
  end if;
  return result;$b$);
 execute go;
 if before_v2 is distinct from pg_catalog.pg_get_functiondef('public.list_ops_task_numbered_page_v2(text,jsonb,integer,integer)'::regprocedure) then
   raise exception 'registration_legacy_compatibility_v2_changed';
 end if;

 go := pg_catalog.pg_get_functiondef('dashboard_private.advance_registration_level_test_fact_v1(uuid,uuid)'::regprocedure);
 go := pg_temp.exact_swap(go,$a$  set workflow_status = v_target,
      workflow_revision$a$,$b$  set workflow_status = v_target,
      -- The deployed direct-detail DTO falls back to this already-existing
      -- field. Change only known level/inquiry snapshots for explicit new
      -- completed results; never touch waiting or migration fields.
      pipeline_status = case when v_target = 'level_test_completed'
        and track.pipeline_status in ('inquiry','level_test_scheduled','level_test_in_progress')
        and track.waiting_kind is null and not track.migration_review_required
        then 'level_test_scheduled' else track.pipeline_status end,
      workflow_revision$b$);
 execute go;

 go := pg_catalog.pg_get_functiondef('dashboard_private.save_registration_level_test_result_impl(uuid,text,text,text)'::regprocedure);
 go := pg_temp.exact_swap(go,$a$  if v_receipt_found then
    return v_response;
  end if;$a$,$b$  if v_receipt_found then
    return v_response;
  end if;
  -- Same identity, visibility and record locks; do not downgrade a current
  -- completed fact through the old signature. A real retest starts with a new
  -- attempt and keeps this completed fact as history.
  if v_track.workflow_status = 'level_test_completed' and v_attempt.status = 'completed'
    and p_status <> 'completed' then
    raise exception 'registration_level_test_fact_refresh_required' using errcode='23514';
  end if;$b$);
 execute go;

 if exists(select from pg_temp.old_contract old
  join pg_catalog.pg_proc new using(oid)
  where (old.proowner,old.proacl,old.prosecdef,old.provolatile,old.proconfig)
    is distinct from (new.proowner,new.proacl,new.prosecdef,new.provolatile,new.proconfig)) then
  raise exception 'registration_legacy_compatibility_acl_or_context_changed';
 end if;
end
$proof$;
drop function pg_temp.exact_swap(text,text,text);
notify pgrst,'reload schema';

-- marker-bounded-bigint.sql original SHA-256 78e1ca568a6cf39ddc31155ad84534c2d4d96c3f6555f86a6f245c87e4700b7d
set local search_path to default;
set local lock_timeout to default;
set local statement_timeout to default;
-- Phase A compatibility marker installation; retain its explicit lock and statement bounds.
set local lock_timeout='5s';
set local statement_timeout='30s';
set local search_path='';
alter table public.ops_registration_level_tests
  add column level_stage_v2_revision bigint check (level_stage_v2_revision > 0);

-- Result-only metadata on its existing RLS-scoped row; no policy/table/old RPC ACL edits.
create function dashboard_private.effective_level_test_stage_v2(
  track_id uuid,task_id uuid,legacy_status text,revision integer
) returns text language sql stable security invoker set search_path='' as $sql$
  select case when legacy_status='level_test_requested' and exists (
    select from (
      select l.status,l.appointment_id,l.completed_at,l.material_link,l.level_stage_v2_revision
      from public.ops_registration_level_tests l
      where l.track_id = effective_level_test_stage_v2.track_id
      order by l.attempt_number desc limit 1
    ) a
    join public.ops_registration_appointments b on b.id=a.appointment_id
      and b.task_id=effective_level_test_stage_v2.task_id and b.kind='level_test'
    where a.status='completed' and a.completed_at is not null and a.material_link ~* '^https?://[^/?#[:space:]]+([/?#][^[:space:]]*)?$'
      and a.level_stage_v2_revision=effective_level_test_stage_v2.revision
  ) then 'level_test_completed' else legacy_status end
$sql$;
revoke all on function dashboard_private.effective_level_test_stage_v2(uuid,uuid,text,integer)
  from public,anon,authenticated,service_role;
grant execute on function dashboard_private.effective_level_test_stage_v2(uuid,uuid,text,integer) to authenticated;

create temporary table pre_marker_acl on commit drop as select oid,proowner,proacl,prosecdef,provolatile,proconfig
from pg_catalog.pg_proc where oid in (
 'dashboard_private.advance_registration_level_test_fact_v1(uuid,uuid)'::regprocedure,
 'dashboard_private.save_registration_level_test_result_impl(uuid,text,text,text)'::regprocedure,
 'dashboard_private.ops_task_numbered_keys_v1(text,jsonb)'::regprocedure,
 'dashboard_private.ops_task_numbered_project_v1(text,uuid[],uuid[])'::regprocedure,
 'dashboard_private.ops_registration_task_stats_v2(jsonb)'::regprocedure
);

create function pg_temp.marker_swap(body text,old text,replacement text)
returns text language plpgsql security invoker as $fn$
begin
 if old='' or (length(body)-length(replace(body,old,'')))/length(old) <> 1 then
   raise exception 'bounded_level_marker_definition_drift: %',old using errcode='55000';
 end if;
 return replace(body,old,replacement);
end
$fn$;
do $compat$
declare go text;
begin
 go := pg_catalog.pg_get_functiondef('dashboard_private.advance_registration_level_test_fact_v1(uuid,uuid)'::regprocedure);
 go := pg_temp.marker_swap(go,$a$  v_target text;$a$,$b$  v_target text;
  previous_stage text;$b$);
 go := pg_temp.marker_swap(go,$a$  if not found then return; end if;$a$,$b$  if not found then return; end if;
  -- Older state is revision-bound and read after the writer changes the attempt.
  -- A newer booking must not hide the completed prior state before audit.
  previous_stage := case when v_track.workflow_status = 'level_test_requested'
    and exists(select from public.ops_registration_level_tests prior
      where prior.track_id=v_track.id and prior.level_stage_v2_revision=v_track.workflow_revision)
    then 'level_test_completed' else v_track.workflow_status end;$b$);
 go := pg_temp.marker_swap(go,
$a$  if v_target is null or v_target is not distinct from v_track.workflow_status then return; end if;
  update public.ops_registration_subject_tracks track
  set workflow_status = v_target,
      -- The deployed direct-detail DTO falls back to this already-existing
      -- field. Change only known level/inquiry snapshots for explicit new
      -- completed results; never touch waiting or migration fields.
      pipeline_status = case when v_target = 'level_test_completed'
        and track.pipeline_status in ('inquiry','level_test_scheduled','level_test_in_progress')
        and track.waiting_kind is null and not track.migration_review_required
        then 'level_test_scheduled' else track.pipeline_status end,
      workflow_revision$a$,
$b$  if v_target is null or v_target is not distinct from previous_stage then return; end if;
  update public.ops_registration_subject_tracks track
  set workflow_status = case when v_target='level_test_completed' then 'level_test_requested' else v_target end,
      workflow_revision$b$);
 go := pg_temp.marker_swap(go,
$a$  where track.id = v_track.id and track.workflow_revision = v_track.workflow_revision;

  perform dashboard_private.write_registration_track_event_v2($a$,
$b$  where track.id = v_track.id and track.workflow_revision = v_track.workflow_revision;
  if not found then raise exception 'registration_workflow_status_refresh_required' using errcode='23514'; end if;
  if v_target='level_test_completed' then
    update public.ops_registration_level_tests a
    set level_stage_v2_revision=v_track.workflow_revision+1
    where a.id=p_attempt_id and a.track_id=v_track.id and a.status='completed';
    if not found then raise exception 'registration_level_test_fact_refresh_required' using errcode='23514'; end if;
  end if;

  perform dashboard_private.write_registration_track_event_v2($b$);
 go := pg_temp.marker_swap(go,
$a$    v_track.workflow_status, v_target, 'level_test_fact_saved',$a$,
$b$    previous_stage, v_target, 'level_test_fact_saved',$b$);
 execute go;

 go := pg_catalog.pg_get_functiondef('dashboard_private.save_registration_level_test_result_impl(uuid,text,text,text)'::regprocedure);
 go := pg_temp.marker_swap(go,
$a$  if v_track.workflow_status = 'level_test_completed' and v_attempt.status = 'completed'$a$,
$b$  if dashboard_private.effective_level_test_stage_v2(v_track.id,v_track.task_id,v_track.workflow_status,v_track.workflow_revision) = 'level_test_completed'
    and v_attempt.status = 'completed'$b$);
 execute go;

 go := pg_catalog.pg_get_functiondef('dashboard_private.ops_task_numbered_keys_v1(text,jsonb)'::regprocedure);
 go := pg_temp.marker_swap(go,
$a$          track.workflow_status, track.director_profile_id,$a$,
$b$          dashboard_private.effective_level_test_stage_v2(track.id,track.task_id,track.workflow_status,track.workflow_revision) as workflow_status, track.director_profile_id,$b$);
 go := pg_temp.marker_swap(go,
$a$            from (select task_id, workflow_status, director_profile_id, subject
              from public.ops_registration_subject_tracks where archived_at is null) search_track$a$,
$b$            from (select t.task_id,
              dashboard_private.effective_level_test_stage_v2(t.id,t.task_id,t.workflow_status,t.workflow_revision) as workflow_status,
              t.director_profile_id,t.subject from public.ops_registration_subject_tracks t where t.archived_at is null) search_track$b$);
 execute go;
 go := pg_catalog.pg_get_functiondef('dashboard_private.ops_task_numbered_project_v1(text,uuid[],uuid[])'::regprocedure);
 go := pg_temp.marker_swap(go,
$a$          'workflowStatus', summary.workflow_status,$a$,
$b$          'workflowStatus', dashboard_private.effective_level_test_stage_v2(summary.id,summary.task_id,summary.workflow_status,summary.workflow_revision),$b$);
 execute go;
 go := pg_catalog.pg_get_functiondef('dashboard_private.ops_registration_task_stats_v2(jsonb)'::regprocedure);
 go := pg_temp.marker_swap(go,
$a$      select track.task_id, track.workflow_status, track.subject,$a$,
$b$      select track.task_id,dashboard_private.effective_level_test_stage_v2(track.id,track.task_id,track.workflow_status,track.workflow_revision) as workflow_status, track.subject,$b$);
 execute go;

 if exists(select from pg_temp.pre_marker_acl old
   join pg_catalog.pg_proc new using(oid)
   where (old.proowner,old.proacl,old.prosecdef,old.provolatile,old.proconfig)
    is distinct from (new.proowner,new.proacl,new.prosecdef,new.provolatile,new.proconfig)) then
  raise exception 'registration_marker_acl_or_security_changed';
 end if;
end
$compat$;
drop function pg_temp.marker_swap(text,text,text);
notify pgrst,'reload schema';

-- marker-history-guard.sql original SHA-256 af5310a90d31143fe20e216d87ff792425692a027495c40418bbb122ea012bda
set local search_path to default;
set local lock_timeout to default;
set local statement_timeout to default;
-- History-guard supplement: existing active-manager/role checks and locks run first.
set local search_path='';
do $patch$
declare
 go text := pg_catalog.pg_get_functiondef('dashboard_private.save_registration_level_test_result_impl(uuid,text,text,text)'::regprocedure);
 prior text:=$a$  if dashboard_private.effective_level_test_stage_v2(v_track.id,v_track.task_id,v_track.workflow_status,v_track.workflow_revision) = 'level_test_completed'
    and v_attempt.status = 'completed'$a$;
 replacement text:=$b$  if (v_attempt.level_stage_v2_revision is not null
      or dashboard_private.effective_level_test_stage_v2(v_track.id,v_track.task_id,v_track.workflow_status,v_track.workflow_revision) = 'level_test_completed')
    and v_attempt.status = 'completed'$b$;
begin
 if (length(go)-length(replace(go,prior,'')))/length(prior) <> 1 then
  raise exception 'bounded_level_history_guard_drift' using errcode='55000';
 end if;
 execute replace(go,prior,replacement);
end
$patch$;

-- marker-consultation-restore.sql original SHA-256 57bd5012d7803d88fd75d25cc3963755d0777d9d47acdda96552b0d6b57e62d9
set local search_path to default;
set local lock_timeout to default;
set local statement_timeout to default;
-- Consultation return-writer compatibility; isolated proof does not authorize release.
set local search_path='';
create function pg_temp.marker_restore_swap(body text,old text,replacement text)
returns text language plpgsql security invoker as $fn$
begin
 if old='' or (length(body)-length(replace(body,old,'')))/length(old)<>1 then
   raise exception 'bounded_level_restore_definition_drift: %',old using errcode='55000';
 end if;
 return replace(body,old,replacement);
end
$fn$;
do $patch$
declare go text;
begin
 go:=pg_catalog.pg_get_functiondef('dashboard_private.reconcile_canceled_consultation_v1()'::regprocedure);
 go:=pg_temp.marker_restore_swap(go,$a$  v_target text;$a$,$b$  v_target text;
  v_attempt_id uuid;$b$);
 go:=pg_temp.marker_restore_swap(go,
$a$    when a.status = 'completed' and a.completed_at is not null and nullif(pg_catalog.btrim(a.material_link),'') is not null
      then 'level_test_completed'$a$,
$b$    when a.status = 'completed' and a.completed_at is not null and nullif(pg_catalog.btrim(a.material_link),'') is not null
      then case when a.level_stage_v2_revision is not null
        and a.material_link ~* '^https?://[^/?#[:space:]]+([/?#][^[:space:]]*)?$'
        then 'level_test_completed' else 'level_test_requested' end$b$);
 go:=pg_temp.marker_restore_swap(go,$a$  end into v_target$a$,$b$  end, a.id into v_target,v_attempt_id$b$);
 go:=pg_temp.marker_restore_swap(go,
$a$  set workflow_status=v_target, workflow_revision=t.workflow_revision+1,$a$,
$b$  set workflow_status=case when v_target='level_test_completed' then 'level_test_requested' else v_target end, workflow_revision=t.workflow_revision+1,$b$);
 go:=pg_temp.marker_restore_swap(go,
$a$  where t.id=v_track.id;
  perform dashboard_private.write_registration_track_event_v2($a$,
$b$  where t.id=v_track.id;
  if v_target='level_test_completed' then
    update public.ops_registration_level_tests a set level_stage_v2_revision=v_track.workflow_revision+1
    where a.id=v_attempt_id and a.track_id=v_track.id and a.level_stage_v2_revision is not null and a.status='completed';
    if not found then raise exception 'registration_level_test_fact_refresh_required' using errcode='23514'; end if;
  end if;
  perform dashboard_private.write_registration_track_event_v2($b$);
 execute go;

 go:=pg_catalog.pg_get_functiondef('dashboard_private.save_registration_consultation_application_v1_impl(uuid,text,uuid,integer,text,uuid,timestamptz,uuid,boolean)'::regprocedure);
 go:=pg_temp.marker_restore_swap(go,
$a$    v_previous := v_track.workflow_status;$a$,
$b$    v_previous := dashboard_private.effective_level_test_stage_v2(v_track.id,v_track.task_id,v_track.workflow_status,v_track.workflow_revision);$b$);
 execute go;
end
$patch$;
drop function pg_temp.marker_restore_swap(text,text,text);

-- marker-waiting-observation-restore.sql original SHA-256 3f4107c2d4976e46b1d70a0d086ad34bec9bd7d23804b863c6077bcdb0f8e7e5
set local search_path to default;
set local lock_timeout to default;
set local statement_timeout to default;
-- Waiting and observation return-writer compatibility; isolated proof does not certify hosted UI or authorize a live rollback.
set local search_path='';
create function dashboard_private.reattach_explicit_level_stage_marker_v2(p_task_id uuid,p_track_id uuid,p_revision integer)
returns void language plpgsql volatile security invoker set search_path='' as $fn$
begin
 update public.ops_registration_level_tests a set level_stage_v2_revision=p_revision
 where a.id=(select l.id from public.ops_registration_level_tests l
   join public.ops_registration_appointments p on p.id=l.appointment_id and p.task_id=p_task_id and p.kind='level_test'
   where l.track_id=p_track_id order by l.attempt_number desc limit 1)
   and a.status='completed' and a.level_stage_v2_revision is not null and a.completed_at is not null
   and a.material_link ~* '^https?://[^/?#[:space:]]+([/?#][^[:space:]]*)?$';
 if not found then raise exception 'registration_level_test_fact_refresh_required' using errcode='23514'; end if;
end
$fn$;
revoke all on function dashboard_private.reattach_explicit_level_stage_marker_v2(uuid,uuid,integer)
 from public,anon,authenticated,service_role;
create function pg_temp.marker_restore_swap(body text,old text,replacement text)
returns text language plpgsql security invoker as $fn$
begin
 if old='' or (length(body)-length(replace(body,old,'')))/length(old)<>1 then
   raise exception 'bounded_level_restore_definition_drift: %',old using errcode='55000';
 end if;
 return replace(body,old,replacement);
end
$fn$;
do $patch$
declare go text;
begin
 go:=pg_catalog.pg_get_functiondef('dashboard_private.registration_prior_saved_stage_v1(uuid,uuid)'::regprocedure);
 go:=pg_temp.marker_restore_swap(go,
$a$        then 'level_test_completed'$a$,
$b$        then case when l.level_stage_v2_revision is not null
          and l.material_link ~* '^https?://[^/?#[:space:]]+([/?#][^[:space:]]*)?$'
          then 'level_test_completed' else 'level_test_requested' end$b$);
 execute go;

 go:=pg_catalog.pg_get_functiondef('dashboard_private.save_registration_waiting_details_v3_impl(uuid,text,uuid,text,integer,text)'::regprocedure);
 go:=pg_temp.marker_restore_swap(go,$a$  origin_observation text;$a$,$b$  origin_observation text;
  previous_effective text;$b$);
 go:=pg_temp.marker_restore_swap(go,
$a$  if subject_track.workflow_status in ('waiting_new_class','waiting_next_opening','waiting_current_class') then$a$,
$b$  previous_effective := dashboard_private.effective_level_test_stage_v2(
    subject_track.id,subject_track.task_id,subject_track.workflow_status,subject_track.workflow_revision);
  if subject_track.workflow_status in ('waiting_new_class','waiting_next_opening','waiting_current_class') then$b$);
 go:=pg_temp.marker_restore_swap(go,$a$    origin := subject_track.workflow_status;$a$,$b$    origin := previous_effective;$b$);
 go:=pg_temp.marker_restore_swap(go,
$a$      workflow_status=target, workflow_revision=t.workflow_revision+1,$a$,
$b$      workflow_status=case when target='level_test_completed' then 'level_test_requested' else target end,
      workflow_revision=t.workflow_revision+1,$b$);
 go:=pg_temp.marker_restore_swap(go,$a$case when t.workflow_status=target then$a$,$b$case when previous_effective=target then$b$);
 go:=pg_temp.marker_restore_swap(go,
$a$    where t.id=p_track_id;
  response :=$a$,
$b$    where t.id=p_track_id;
  if target='level_test_completed' then perform dashboard_private.reattach_explicit_level_stage_marker_v2(
    subject_track.task_id,p_track_id,subject_track.workflow_revision+1); end if;
  response :=$b$);
 go:=pg_temp.marker_restore_swap(go,
$a$  if subject_track.workflow_status <> target then$a$,$b$  if previous_effective <> target then$b$);
 go:=pg_temp.marker_restore_swap(go,
$a$'registration_workflow_status_changed',subject_track.workflow_status,target,'waiting_details_saved'$a$,
$b$'registration_workflow_status_changed',previous_effective,target,'waiting_details_saved'$b$);
 execute go;

 go:=pg_catalog.pg_get_functiondef('dashboard_private.reconcile_registration_booking_cancel_v1(uuid,uuid)'::regprocedure);
 go:=pg_temp.marker_restore_swap(go,
$a$    update public.ops_registration_subject_tracks track set workflow_status=target,$a$,
$b$    update public.ops_registration_subject_tracks track set
      workflow_status=case when target='level_test_completed' then 'level_test_requested' else target end,$b$);
 go:=pg_temp.marker_restore_swap(go,
$a$      where track.id=p_track_id returning track.* into t;
    perform dashboard_private.write_registration_track_event_v2($a$,
$b$      where track.id=p_track_id returning track.* into t;
    if target='level_test_completed' then perform dashboard_private.reattach_explicit_level_stage_marker_v2(
      t.task_id,t.id,t.workflow_revision); end if;
    perform dashboard_private.write_registration_track_event_v2($b$);
 execute go;
end
$patch$;
drop function pg_temp.marker_restore_swap(text,text,text);

-- legacy-result-stale-guard-local.sql original SHA-256 2117e8d35b054d94f3566703d53721cf74e2438acc24698308c550fff650b740
set local search_path to default;
set local lock_timeout to default;
set local statement_timeout to default;
-- The legacy result guard follows the compatible marker installation in this same Phase A transaction.
set local lock_timeout='5s';
set local statement_timeout='30s';
set local search_path='';
do $patch$
declare
  f oid := 'dashboard_private.save_registration_level_test_result_impl(uuid,text,text,text)'::regprocedure;
  before_acl jsonb;
  after_acl jsonb;
  body text := pg_catalog.pg_get_functiondef(f);
  anchors text[] := array[
$old$  v_receipt_matches boolean := false;$old$,
$old$  if (v_attempt.level_stage_v2_revision is not null
      or dashboard_private.effective_level_test_stage_v2(v_track.id,v_track.task_id,v_track.workflow_status,v_track.workflow_revision) = 'level_test_completed')
    and v_attempt.status = 'completed'
    and p_status <> 'completed' then
    raise exception 'registration_level_test_fact_refresh_required' using errcode='23514';
  end if;$old$,
$old$  if p_status = 'completed'
    and v_link !~* '^https?://[^/?#[:space:]]+([/?#][^[:space:]]*)?$'$old$,
$old$  perform dashboard_private.advance_registration_level_test_fact_v1(v_track.id, v_attempt.id);
  v_response := pg_catalog.jsonb_build_object($old$
  ];
  replacements text[] := array[
$new$  v_receipt_matches boolean := false;
  v_same_completed_result boolean := false;$new$,
$new$  if (v_attempt.level_stage_v2_revision is not null
      or dashboard_private.effective_level_test_stage_v2(v_track.id,v_track.task_id,v_track.workflow_status,v_track.workflow_revision) = 'level_test_completed')
    and v_attempt.status = 'completed' then
    if p_status <> 'completed' or v_link is distinct from v_attempt.material_link then
      raise exception 'registration_level_test_fact_refresh_required' using errcode='23514';
    end if;
    -- Bind a fresh equal request key to its response without touching facts,
    -- result timestamps, parent, stage, or audit. Prior receipts return above.
    v_same_completed_result := true;
  end if;$new$,
$new$  if not v_same_completed_result then
  if p_status = 'completed'
    and v_link !~* '^https?://[^/?#[:space:]]+([/?#][^[:space:]]*)?$'$new$,
$new$  perform dashboard_private.advance_registration_level_test_fact_v1(v_track.id, v_attempt.id);
  end if;
  v_response := pg_catalog.jsonb_build_object($new$
  ];
  i integer;
begin
  select pg_catalog.jsonb_build_array(p.proowner,p.proacl,p.prosecdef,p.proconfig,p.provolatile)
    into strict before_acl from pg_catalog.pg_proc p where p.oid=f;
  for i in 1..pg_catalog.array_length(anchors,1) loop
    if (length(body)-length(replace(body,anchors[i],'')))<>length(anchors[i]) then
      raise exception 'legacy_level_result_anchor_drift_%',i using errcode='55000';
    end if;
    body:=replace(body,anchors[i],replacements[i]);
  end loop;
  execute body;
  select pg_catalog.jsonb_build_array(p.proowner,p.proacl,p.prosecdef,p.proconfig,p.provolatile)
    into strict after_acl from pg_catalog.pg_proc p where p.oid=f;
  if before_acl is distinct from after_acl then
    raise exception 'legacy_level_result_metadata_drift' using errcode='55000';
  end if;
end
$patch$;

-- guarded-result-correction-bigint-v2-local.sql original SHA-256 2a3cb214a519a3722c2228c5ab37684f06caa00035adb5df46f4a82d1a29aa53
set local search_path to default;
set local lock_timeout to default;
set local statement_timeout to default;
-- Versioned result correction follows the marker and legacy result guard in this same Phase A transaction.
set local lock_timeout='5s';
set local statement_timeout='30s';
set local search_path='';
-- Separate a result's edit version from the transaction-stable updated_at
-- trigger. Old and new writers share the same monotonic, database-owned token.
alter table public.ops_registration_level_tests
  add column result_write_revision bigint not null default 0 check (result_write_revision >= 0);
create function dashboard_private.advance_level_result_write_revision_v1()
returns trigger language plpgsql security invoker set search_path=''
as $version$
begin
  new.result_write_revision := old.result_write_revision;
  if (new.status,new.material_link,new.completed_at)
      is distinct from (old.status,old.material_link,old.completed_at) then
    new.result_write_revision := old.result_write_revision + 1;
  end if;
  return new;
end
$version$;
alter function dashboard_private.advance_level_result_write_revision_v1() owner to postgres;
revoke all on function dashboard_private.advance_level_result_write_revision_v1() from public,anon,authenticated,service_role;
create trigger pin_registration_level_test_result_revision
  before update on public.ops_registration_level_tests
  for each row execute function dashboard_private.advance_level_result_write_revision_v1();

do $patch$
declare
  before_v1 text := pg_catalog.pg_get_functiondef('dashboard_private.save_registration_level_test_result_impl(uuid,text,text,text)'::regprocedure);
  body text := before_v1;
  anchors text[] := array[
$old$dashboard_private.save_registration_level_test_result_impl(p_attempt_id uuid, p_status text, p_material_link text, p_request_key text)$old$,
$old$  v_actor_id uuid := (select auth.uid());$old$,
$old$    or v_request_key is null$old$,
$old$    'materialLink', case when p_status = 'completed' then v_link else null end$old$,
$old$  if (v_attempt.level_stage_v2_revision is not null
      or dashboard_private.effective_level_test_stage_v2(v_track.id,v_track.task_id,v_track.workflow_status,v_track.workflow_revision) = 'level_test_completed')
    and v_attempt.status = 'completed' then
    if p_status <> 'completed' or v_link is distinct from v_attempt.material_link then
      raise exception 'registration_level_test_fact_refresh_required' using errcode='23514';
    end if;
    -- Bind a fresh equal request key to its response without touching facts,
    -- result timestamps, parent, stage, or audit. Prior receipts return above.
    v_same_completed_result := true;
  end if;$old$
  ];
  replacements text[] := array[
$new$dashboard_private.save_registration_level_test_result_v2_impl(p_attempt_id uuid, p_material_link text, p_expected_result_write_revision bigint, p_request_key text)$new$,
$new$  p_status constant text := 'completed';
  v_actor_id uuid := (select auth.uid());$new$,
$new$    or v_request_key is null
    or p_expected_result_write_revision is null
    or p_expected_result_write_revision < 0$new$,
$new$    'materialLink', case when p_status = 'completed' then v_link else null end,
    'expectedResultWriteRevision', p_expected_result_write_revision$new$,
$new$  -- Access and the original ordered task, track, appointment, and attempt
  -- locks precede this check. Exact request receipts still return above.
  if v_attempt.result_write_revision is distinct from p_expected_result_write_revision
    or v_attempt.status not in ('scheduled','in_progress','completed')
    or exists (select from public.ops_registration_level_tests newer
      where newer.track_id=v_attempt.track_id and newer.attempt_number>v_attempt.attempt_number)
  then
    raise exception 'registration_level_test_fact_refresh_required' using errcode='23514';
  end if;
  v_same_completed_result := v_attempt.status='completed'
    and v_link is not distinct from v_attempt.material_link;$new$
  ];
  i integer;
begin
  if to_regprocedure('dashboard_private.save_registration_level_test_result_v2_impl(uuid,text,bigint,text)') is not null
    or to_regprocedure('public.save_registration_level_test_result_v2(uuid,text,bigint,text)') is not null then
    raise exception 'registration_level_test_guarded_result_existing' using errcode='55000';
  end if;
  for i in 1..pg_catalog.array_length(anchors,1) loop
    if (length(body)-length(replace(body,anchors[i],'')))<>length(anchors[i]) then
      raise exception 'registration_level_result_v2_anchor_drift_%',i using errcode='55000';
    end if;
    body:=replace(body,anchors[i],replacements[i]);
  end loop;
  execute body;
  if pg_catalog.pg_get_functiondef('dashboard_private.save_registration_level_test_result_impl(uuid,text,text,text)'::regprocedure) is distinct from before_v1 then
    raise exception 'registration_level_result_v1_definition_drift' using errcode='55000';
  end if;
end
$patch$;
alter function dashboard_private.save_registration_level_test_result_v2_impl(uuid,text,bigint,text) owner to postgres;
revoke all on function dashboard_private.save_registration_level_test_result_v2_impl(uuid,text,bigint,text) from public,anon,authenticated,service_role;
grant execute on function dashboard_private.save_registration_level_test_result_v2_impl(uuid,text,bigint,text) to authenticated;
create function public.save_registration_level_test_result_v2(p_attempt_id uuid, p_material_link text, p_expected_result_write_revision bigint, p_request_key text)
returns jsonb language sql security invoker set search_path=''
as $fn$
  select dashboard_private.save_registration_level_test_result_v2_impl($1,$2,$3,$4);
$fn$;
alter function public.save_registration_level_test_result_v2(uuid,text,bigint,text) owner to postgres;
revoke all on function public.save_registration_level_test_result_v2(uuid,text,bigint,text) from public,anon,authenticated,service_role;
grant execute on function public.save_registration_level_test_result_v2(uuid,text,bigint,text) to authenticated;
notify pgrst,'reload schema';
-- All coupled readers, writers and known scope must exist before COMMIT.
do $post_registration$
declare
  rec record;
  p record;
begin
  for rec in select * from (values
    ('dashboard_private.save_registration_consultation_progress_v3_impl(uuid,text,text,text,integer,text,boolean,timestamptz)',
      '3a5eaaa97906eec406bf218da46e68044fb3875634287f0b1e93e5ca82af429e',true,false),
    ('public.save_registration_consultation_result_v2(uuid,text,text,text,uuid,integer,text)',
      '1eb82150558fdf19cd2fa5dcb5995658b374221b87fe2be239d1bab70b7f6af8',true,false),
    ('dashboard_private.effective_level_test_stage_v2(uuid,uuid,text,integer)',
      '9794e3c34a3c009d93425ed7649f50268dc48e6cc4ddd2a88db101d3b811009c',false,false),
    ('dashboard_private.save_registration_level_test_result_impl(uuid,text,text,text)',
      '51735240ce89b1b7d99c567bcae599e01368818b588dcad64b3b24a6edb06f78',true,false),
    ('public.save_registration_level_test_result_v1(uuid,text,text,text)',
      '737feac6ed9a9e5986cf0036453151588a7bd5f0344a607e9915c54cd22d119d',false,true),
    ('dashboard_private.save_registration_level_test_result_v2_impl(uuid,text,bigint,text)',
      'a49c63fd929c71d6470cd1f8fa26d8ddeb397e319c6889fa83e372174a14aae7',true,false),
    ('public.save_registration_level_test_result_v2(uuid,text,bigint,text)',
      'f291d6f5e375558be5cf75683d4b9735a82750c997f1753716fd5881a99f7587',false,false),
    ('public.list_ops_task_numbered_page_v2(text,jsonb,integer,integer)',
      'd4e17f74e207de773bb7a2d15886cee3c9badb6881048d5f7b1ab5e1c32626e1',false,false),
    ('public.get_ops_task_list_stats_v2(text,jsonb)',
      '88ba0f4f2b8a0054a7ebc02744834124510340dd8b191e864088e8d863e88f3d',false,false)
  ) pins(signature,sha,definer,service_exec) loop
    select pg_catalog.pg_get_userbyid(proowner) as owner,prosecdef,
           pg_catalog.has_function_privilege('authenticated',oid,'EXECUTE') as auth_exec,
           pg_catalog.has_function_privilege('anon',oid,'EXECUTE') as anon_exec,
           pg_catalog.has_function_privilege('service_role',oid,'EXECUTE') as service_exec,
           pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_functiondef(oid),'UTF8')),'hex') as sha
      into p from pg_catalog.pg_proc where oid=pg_catalog.to_regprocedure(rec.signature);
    if not found or p.owner is distinct from 'postgres' or p.prosecdef is distinct from rec.definer
      or p.auth_exec is distinct from true or p.anon_exec is distinct from false
      or p.service_exec is distinct from rec.service_exec or p.sha is distinct from rec.sha then
      raise exception 'registration_integrated_final_contract_drift: %',rec.signature using errcode='55000';
    end if;
  end loop;
  select pg_catalog.pg_get_userbyid(proowner) as owner,prosecdef,proacl::text as acl,
    pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_functiondef(oid),'UTF8')),'hex') as sha
    into p from pg_catalog.pg_proc
    where oid=pg_catalog.to_regprocedure('dashboard_private.advance_level_result_write_revision_v1()');
  if not found or p.owner is distinct from 'postgres' or p.prosecdef is distinct from false
    or p.acl is distinct from '{postgres=X/postgres}'
    or p.sha is distinct from '0728c57b77387d0ca6016ca69daeea9429929f3e2d258cc9800090ccdb5b1b14'
    or not exists(select from pg_catalog.pg_trigger
      where tgrelid='public.ops_registration_level_tests'::regclass
        and tgname='pin_registration_level_test_result_revision' and tgenabled='O'
        and tgfoid='dashboard_private.advance_level_result_write_revision_v1()'::regprocedure)
    or not exists(select from pg_catalog.pg_attribute
      where attrelid='public.ops_registration_level_tests'::regclass and attname='result_write_revision'
        and atttypid='bigint'::regtype and attnotnull and not attisdropped) then
    raise exception 'registration_integrated_counter_contract_drift' using errcode='55000';
  end if;
  if pg_catalog.has_column_privilege('authenticated','public.ops_registration_level_tests','level_stage_v2_revision','UPDATE')
    or pg_catalog.has_column_privilege('authenticated','public.ops_registration_level_tests','result_write_revision','UPDATE')
    or not exists(select from pg_catalog.pg_class where oid='public.ops_registration_level_tests'::regclass and relrowsecurity) then
    raise exception 'registration_integrated_result_storage_acl_drift' using errcode='55000';
  end if;
end
$post_registration$;

-- NOT VALID still enforces every new insert/update; the low-lock scan is separate.
do $registration_check_pending$
declare
  rec record;
  p record;
begin
  for rec in select * from (values
    ('public.ops_registration_subject_tracks','ops_registration_subject_tracks_workflow_status_check','0bf474810594020113832652414b894e3ffabeb361a199a3767bcdad05dd4a16'),
    ('public.ops_registration_consultations','ops_registration_consultations_check','fa7bc4d14629acf2aeb73454f916a67b77c2c15bdd155cd15373e1be50a05fd4')
  ) pins(relation_name,constraint_name,sha) loop
    select c.contype,c.convalidated,
      pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_constraintdef(c.oid),'UTF8')),'hex') as sha
      into p from pg_catalog.pg_constraint c
      where c.conrelid=pg_catalog.to_regclass(rec.relation_name) and c.conname=rec.constraint_name;
    if not found or p.contype is distinct from 'c' or p.convalidated is distinct from false
      or p.sha is distinct from rec.sha then
      raise exception 'registration_integrated_pending_constraint_drift: %',rec.constraint_name using errcode='55000';
    end if;
  end loop;
end
$registration_check_pending$;

commit;
