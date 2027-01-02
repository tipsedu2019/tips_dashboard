begin;
set local lock_timeout = '5s';
set local statement_timeout = '120s';

-- 1. Helper: cancel open observations (and their orphaned scheduled appointments)
-- when a class is closed, without triggering external notification sends.
create or replace function dashboard_private.cancel_open_observations_for_class_close_v1(
  p_class_id uuid,
  p_class_name text,
  p_actor_id uuid default null
)
returns uuid[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row record;
  v_canceled_ids uuid[] := '{}'::uuid[];
  v_track_status text;
begin
  if p_class_id is null then
    return v_canceled_ids;
  end if;

  for v_row in
    select
      o.id,
      o.task_id,
      o.track_id,
      o.appointment_id,
      o.status
    from public.ops_registration_observations o
    where o.class_id = p_class_id
      and o.status = 'scheduled'
    order by o.id
    for update
  loop
    update public.ops_registration_observations o
    set
      status = 'canceled',
      revision = o.revision + 1,
      updated_by = coalesce(p_actor_id, o.updated_by),
      updated_at = pg_catalog.now()
    where o.id = v_row.id
      and o.status = 'scheduled';

    if found then
      v_canceled_ids := pg_catalog.array_append(v_canceled_ids, v_row.id);

      if v_row.appointment_id is not null then
        update public.ops_registration_appointments a
        set
          status = 'canceled',
          notification_revision = a.notification_revision + 1,
          updated_at = pg_catalog.now()
        where a.id = v_row.appointment_id
          and a.status = 'scheduled'
          and not exists (
            select 1 from public.ops_registration_observations o2
            where o2.appointment_id = a.id
              and o2.status = 'scheduled'
          )
          and not exists (
            select 1 from public.ops_registration_consultations c2
            where c2.appointment_id = a.id
              and c2.status in ('waiting', 'scheduled')
          )
          and not exists (
            select 1 from public.ops_registration_level_tests l2
            where l2.appointment_id = a.id
              and l2.status in ('scheduled', 'in_progress')
          );
      end if;

      select coalesce(t.workflow_status, t.pipeline_status)
      into v_track_status
      from public.ops_registration_subject_tracks t
      where t.id = v_row.track_id;

      perform dashboard_private.write_registration_track_event_v2(
        v_row.task_id,
        v_row.track_id,
        'registration_observation_canceled_by_class_close',
        v_track_status,
        v_track_status,
        'class_closed',
        pg_catalog.jsonb_build_object(
          'observationId', v_row.id,
          'appointmentId', v_row.appointment_id,
          'classId', p_class_id,
          'className', coalesce(p_class_name, '')
        ),
        case when p_actor_id is null then 'migration' else 'user' end,
        case when p_actor_id is null then '20270102120000_structural_lifecycle_hygiene' else null end
      );
    end if;
  end loop;

  return v_canceled_ids;
end;
$$;

alter function dashboard_private.cancel_open_observations_for_class_close_v1(
  uuid, text, uuid
) owner to postgres;
revoke all on function dashboard_private.cancel_open_observations_for_class_close_v1(
  uuid, text, uuid
) from public, anon, authenticated, service_role;

-- 2. Helper: cancel lingering active child records (consultations, level tests,
-- observations, and orphaned scheduled appointments) when a registration track
-- is abandoned (not_registered / inquiry_only) or archived, without triggering
-- external notification sends.
create or replace function dashboard_private.cancel_active_children_for_abandoned_track_v1(
  p_track_id uuid,
  p_reason text,
  p_workflow_status text,
  p_actor_id uuid default null,
  p_include_observations boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_task_id uuid;
  v_reason text := coalesce(nullif(pg_catalog.btrim(p_reason), ''), 'terminal_status_transition');
  v_canceled_consultation_ids uuid[] := '{}'::uuid[];
  v_canceled_level_test_ids uuid[] := '{}'::uuid[];
  v_canceled_observation_ids uuid[] := '{}'::uuid[];
  v_canceled_appointment_ids uuid[] := '{}'::uuid[];
  v_candidate_appointment_ids uuid[] := '{}'::uuid[];
  v_row record;
  v_appt_id uuid;
begin
  if p_track_id is null then
    return pg_catalog.jsonb_build_object(
      'consultationIds', '[]'::jsonb,
      'levelTestIds', '[]'::jsonb,
      'observationIds', '[]'::jsonb,
      'appointmentIds', '[]'::jsonb
    );
  end if;

  select track.task_id
  into v_task_id
  from public.ops_registration_subject_tracks track
  where track.id = p_track_id;

  if not found then
    return pg_catalog.jsonb_build_object(
      'consultationIds', '[]'::jsonb,
      'levelTestIds', '[]'::jsonb,
      'observationIds', '[]'::jsonb,
      'appointmentIds', '[]'::jsonb
    );
  end if;

  for v_row in
    select c.id, c.appointment_id
    from public.ops_registration_consultations c
    where c.track_id = p_track_id
      and c.status in ('waiting', 'scheduled')
    order by c.id
    for update
  loop
    update public.ops_registration_consultations c
    set
      status = 'canceled',
      updated_at = pg_catalog.now()
    where c.id = v_row.id
      and c.status in ('waiting', 'scheduled');
    if found then
      v_canceled_consultation_ids := pg_catalog.array_append(v_canceled_consultation_ids, v_row.id);
      if v_row.appointment_id is not null then
        v_candidate_appointment_ids := pg_catalog.array_append(v_candidate_appointment_ids, v_row.appointment_id);
      end if;
    end if;
  end loop;

  for v_row in
    select l.id, l.appointment_id
    from public.ops_registration_level_tests l
    where l.track_id = p_track_id
      and l.status in ('scheduled', 'in_progress')
    order by l.id
    for update
  loop
    update public.ops_registration_level_tests l
    set
      status = 'canceled',
      completed_at = coalesce(l.completed_at, pg_catalog.now()),
      updated_at = pg_catalog.now()
    where l.id = v_row.id
      and l.status in ('scheduled', 'in_progress');
    if found then
      v_canceled_level_test_ids := pg_catalog.array_append(v_canceled_level_test_ids, v_row.id);
      if v_row.appointment_id is not null then
        v_candidate_appointment_ids := pg_catalog.array_append(v_candidate_appointment_ids, v_row.appointment_id);
      end if;
    end if;
  end loop;

  if p_include_observations then
    for v_row in
      select o.id, o.appointment_id
      from public.ops_registration_observations o
      where o.track_id = p_track_id
        and o.status = 'scheduled'
      order by o.id
      for update
    loop
      update public.ops_registration_observations o
      set
        status = 'canceled',
        revision = o.revision + 1,
        updated_by = coalesce(p_actor_id, o.updated_by),
        updated_at = pg_catalog.now()
      where o.id = v_row.id
        and o.status = 'scheduled';
      if found then
        v_canceled_observation_ids := pg_catalog.array_append(v_canceled_observation_ids, v_row.id);
        if v_row.appointment_id is not null then
          v_candidate_appointment_ids := pg_catalog.array_append(v_candidate_appointment_ids, v_row.appointment_id);
        end if;
      end if;
    end loop;
  end if;

  for v_appt_id in
    select distinct appt_id
    from pg_catalog.unnest(v_candidate_appointment_ids) as appt_id
    order by appt_id
  loop
    update public.ops_registration_appointments a
    set
      status = 'canceled',
      notification_revision = a.notification_revision + 1,
      updated_at = pg_catalog.now()
    where a.id = v_appt_id
      and a.status = 'scheduled'
      and not exists (
        select 1 from public.ops_registration_consultations c2
        where c2.appointment_id = a.id
          and c2.status in ('waiting', 'scheduled')
      )
      and not exists (
        select 1 from public.ops_registration_level_tests l2
        where l2.appointment_id = a.id
          and l2.status in ('scheduled', 'in_progress')
      )
      and not exists (
        select 1 from public.ops_registration_observations o2
        where o2.appointment_id = a.id
          and o2.status = 'scheduled'
      );
    if found then
      v_canceled_appointment_ids := pg_catalog.array_append(v_canceled_appointment_ids, v_appt_id);
    end if;
  end loop;

  if pg_catalog.cardinality(v_canceled_consultation_ids) > 0
    or pg_catalog.cardinality(v_canceled_level_test_ids) > 0
    or pg_catalog.cardinality(v_canceled_observation_ids) > 0
    or pg_catalog.cardinality(v_canceled_appointment_ids) > 0
  then
    perform dashboard_private.write_registration_track_event_v2(
      v_task_id,
      p_track_id,
      'registration_children_canceled_on_terminal_status',
      p_workflow_status,
      p_workflow_status,
      v_reason,
      pg_catalog.jsonb_build_object(
        'workflowStatus', p_workflow_status,
        'consultationIds', pg_catalog.to_jsonb(v_canceled_consultation_ids),
        'levelTestIds', pg_catalog.to_jsonb(v_canceled_level_test_ids),
        'observationIds', pg_catalog.to_jsonb(v_canceled_observation_ids),
        'appointmentIds', pg_catalog.to_jsonb(v_canceled_appointment_ids)
      ),
      case when p_actor_id is null then 'migration' else 'user' end,
      case when p_actor_id is null then '20270102120000_structural_lifecycle_hygiene' else null end
    );
  end if;

  return pg_catalog.jsonb_build_object(
    'consultationIds', pg_catalog.to_jsonb(v_canceled_consultation_ids),
    'levelTestIds', pg_catalog.to_jsonb(v_canceled_level_test_ids),
    'observationIds', pg_catalog.to_jsonb(v_canceled_observation_ids),
    'appointmentIds', pg_catalog.to_jsonb(v_canceled_appointment_ids)
  );
end;
$$;

alter function dashboard_private.cancel_active_children_for_abandoned_track_v1(
  uuid, text, text, uuid, boolean
) owner to postgres;
revoke all on function dashboard_private.cancel_active_children_for_abandoned_track_v1(
  uuid, text, text, uuid, boolean
) from public, anon, authenticated, service_role;

-- 3. Patch close_class_with_validation_mode_v1 to also cancel open observations
-- on the closing class and include them in the close receipt.
do $patch_close_class_observations$
declare
  v_def text := pg_catalog.pg_get_functiondef(
    'dashboard_private.close_class_with_validation_mode_v1(uuid,uuid,jsonb)'::regprocedure
  );
  v_old_decl text := $old$  v_canceled_planned_ids uuid[] := '{}'::uuid[];
  v_canceled_planned_details jsonb := '[]'::jsonb;$old$;
  v_new_decl text := $new$  v_canceled_planned_ids uuid[] := '{}'::uuid[];
  v_canceled_planned_details jsonb := '[]'::jsonb;
  v_canceled_observation_ids uuid[] := '{}'::uuid[];$new$;
  v_old_call text := $old$  select class_row.*
  into v_class
  from public.classes class_row
  where class_row.id = p_class_id;
  if pg_catalog.jsonb_array_length(coalesce(v_class.student_ids, '[]'::jsonb)) <> 0$old$;
  v_new_call text := $new$  v_canceled_observation_ids := dashboard_private.cancel_open_observations_for_class_close_v1(
    p_class_id,
    v_class.name,
    v_actor_id
  );

  select class_row.*
  into v_class
  from public.classes class_row
  where class_row.id = p_class_id;
  if pg_catalog.jsonb_array_length(coalesce(v_class.student_ids, '[]'::jsonb)) <> 0$new$;
  v_old_resp text := $old$    'canceledPlannedCount', pg_catalog.cardinality(v_canceled_planned_ids),
    'canceledPlannedEnrollmentIds', pg_catalog.to_jsonb(v_canceled_planned_ids),
    'canceledPlannedEnrollments', v_canceled_planned_details
  );$old$;
  v_new_resp text := $new$    'canceledPlannedCount', pg_catalog.cardinality(v_canceled_planned_ids),
    'canceledPlannedEnrollmentIds', pg_catalog.to_jsonb(v_canceled_planned_ids),
    'canceledPlannedEnrollments', v_canceled_planned_details,
    'canceledObservationCount', pg_catalog.cardinality(v_canceled_observation_ids),
    'canceledObservationIds', pg_catalog.to_jsonb(v_canceled_observation_ids)
  );$new$;
begin
  if pg_catalog.length(v_def) - pg_catalog.length(pg_catalog.replace(v_def, v_old_decl, '')) <> pg_catalog.length(v_old_decl)
    or pg_catalog.length(v_def) - pg_catalog.length(pg_catalog.replace(v_def, v_old_call, '')) <> pg_catalog.length(v_old_call)
    or pg_catalog.length(v_def) - pg_catalog.length(pg_catalog.replace(v_def, v_old_resp, '')) <> pg_catalog.length(v_old_resp)
  then
    raise exception 'close_class_observation_patch_drift' using errcode = '55000';
  end if;
  v_def := pg_catalog.replace(v_def, v_old_decl, v_new_decl);
  v_def := pg_catalog.replace(v_def, v_old_call, v_new_call);
  v_def := pg_catalog.replace(v_def, v_old_resp, v_new_resp);
  execute v_def;
end;
$patch_close_class_observations$;

alter function dashboard_private.close_class_with_validation_mode_v1(uuid, uuid, jsonb)
  owner to postgres;
revoke all on function dashboard_private.close_class_with_validation_mode_v1(uuid, uuid, jsonb)
  from public, anon, authenticated, service_role;

-- 4. Patch set_registration_workflow_status_v1_impl to cancel lingering active
-- children when a track transitions to abandoned terminal states (not_registered
-- or inquiry_only). Keeps 'registered' observation independence intact.
do $patch_workflow_abandoned_children$
declare
  v_def text := pg_catalog.pg_get_functiondef(
    'dashboard_private.set_registration_workflow_status_v1_impl(uuid,text,integer,text)'::regprocedure
  );
  v_old_block text := $old$    if v_workflow_status in ('not_registered', 'inquiry_only')
      or (v_workflow_status = 'registered' and v_track.pipeline_status <> 'enrollment_processing')
    then
      perform dashboard_private.cancel_unmaterialized_planned_enrollments_for_track_v1(
        v_track.id,
        'manual_status_change',
        v_workflow_status
      );
    end if;$old$;
  v_new_block text := $new$    if v_workflow_status in ('not_registered', 'inquiry_only')
      or (v_workflow_status = 'registered' and v_track.pipeline_status <> 'enrollment_processing')
    then
      perform dashboard_private.cancel_unmaterialized_planned_enrollments_for_track_v1(
        v_track.id,
        'manual_status_change',
        v_workflow_status
      );
    end if;
    if v_workflow_status in ('not_registered', 'inquiry_only') then
      perform dashboard_private.cancel_active_children_for_abandoned_track_v1(
        v_track.id,
        'manual_status_change',
        v_workflow_status,
        v_actor_id,
        true
      );
    end if;$new$;
begin
  if pg_catalog.length(v_def) - pg_catalog.length(pg_catalog.replace(v_def, v_old_block, '')) <> pg_catalog.length(v_old_block) then
    raise exception 'workflow_abandoned_children_patch_drift' using errcode = '55000';
  end if;
  v_def := pg_catalog.replace(v_def, v_old_block, v_new_block);
  execute v_def;
end;
$patch_workflow_abandoned_children$;

alter function dashboard_private.set_registration_workflow_status_v1_impl(
  uuid, text, integer, text
) owner to postgres;
revoke all on function dashboard_private.set_registration_workflow_status_v1_impl(
  uuid, text, integer, text
) from public, anon, authenticated, service_role;
grant execute on function dashboard_private.set_registration_workflow_status_v1_impl(
  uuid, text, integer, text
) to authenticated;

-- 5. One-time idempotent backfills
-- 5a. Cancel open observations attached to already-closed classes (5 rows in prod).
do $backfill_closed_class_observations$
declare
  v_class record;
begin
  for v_class in
    select distinct c.id, c.name
    from public.classes c
    join public.ops_registration_observations o
      on o.class_id = c.id
    where (c.status = '종강' or c.closed_at is not null)
      and o.status = 'scheduled'
    order by c.id
  loop
    perform dashboard_private.cancel_open_observations_for_class_close_v1(
      v_class.id,
      v_class.name,
      null
    );
  end loop;
end;
$backfill_closed_class_observations$;

-- 5b. Backfill closed_at for legacy status-only closed classes (3 rows in prod).
do $backfill_legacy_closed_at$
declare
  v_prev text := coalesce(pg_catalog.current_setting('app.class_close_mutation', true), '');
begin
  perform pg_catalog.set_config('app.class_close_mutation', 'v1', true);
  update public.classes
  set closed_at = coalesce(created_at, pg_catalog.now())
  where status = '종강'
    and closed_at is null;
  perform pg_catalog.set_config('app.class_close_mutation', v_prev, true);
end;
$backfill_legacy_closed_at$;

-- 5c. Strip dangling deleted textbook UUIDs from classes.textbook_ids (3 refs in prod).
do $backfill_dangling_class_textbooks$
declare
  v_row record;
  v_clean jsonb;
begin
  for v_row in
    select c.id, c.textbook_ids
    from public.classes c
    where c.textbook_ids is not null
      and pg_catalog.jsonb_typeof(c.textbook_ids) = 'array'
      and pg_catalog.jsonb_array_length(c.textbook_ids) > 0
      and exists (
        select 1
        from pg_catalog.jsonb_array_elements_text(c.textbook_ids) elem(val)
        where not exists (
          select 1
          from public.textbooks tb
          where tb.id::text = elem.val
        )
      )
    order by c.id
    for update
  loop
    select coalesce(
      pg_catalog.jsonb_agg(pg_catalog.to_jsonb(elem.val) order by elem.ord),
      '[]'::jsonb
    )
    into v_clean
    from pg_catalog.jsonb_array_elements_text(v_row.textbook_ids) with ordinality as elem(val, ord)
    where exists (
      select 1
      from public.textbooks tb
      where tb.id::text = elem.val
    );

    update public.classes
    set textbook_ids = v_clean
    where id = v_row.id;
  end loop;
end;
$backfill_dangling_class_textbooks$;

-- 5d. Cancel lingering active child records on already-abandoned/archived tracks
-- (and lingering consultations/level tests on already-registered tracks, leaving
-- registered-track observations intact).
do $backfill_terminal_registration_children$
declare
  v_track record;
begin
  for v_track in
    select
      t.id,
      coalesce(t.workflow_status, t.pipeline_status) as effective_status,
      (t.archived_at is not null or t.workflow_status in ('not_registered', 'inquiry_only')) as include_observations
    from public.ops_registration_subject_tracks t
    where (
      t.archived_at is not null
      or t.workflow_status in ('not_registered', 'inquiry_only', 'registered')
    )
      and (
        exists (
          select 1 from public.ops_registration_consultations c
          where c.track_id = t.id and c.status in ('waiting', 'scheduled')
        )
        or exists (
          select 1 from public.ops_registration_level_tests l
          where l.track_id = t.id and l.status in ('scheduled', 'in_progress')
        )
        or (
          (t.archived_at is not null or t.workflow_status in ('not_registered', 'inquiry_only'))
          and exists (
            select 1 from public.ops_registration_observations o
            where o.track_id = t.id and o.status = 'scheduled'
          )
        )
      )
    order by t.id
  loop
    perform dashboard_private.cancel_active_children_for_abandoned_track_v1(
      v_track.id,
      'terminal_status_children_backfill',
      v_track.effective_status,
      null,
      v_track.include_observations
    );
  end loop;
end;
$backfill_terminal_registration_children$;

notify pgrst, 'reload schema';
commit;
