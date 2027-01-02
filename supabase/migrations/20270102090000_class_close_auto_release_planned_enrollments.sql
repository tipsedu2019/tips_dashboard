begin;
set local lock_timeout = '5s';
set local statement_timeout = '120s';

-- 1. Helper: cancel lingering unmaterialized planned enrollments when a
-- registration subject track transitions to a terminal workflow status
-- (registered, not_registered, inquiry_only).
create or replace function dashboard_private.cancel_unmaterialized_planned_enrollments_for_track_v1(
  p_track_id uuid,
  p_reason text,
  p_workflow_status text
)
returns uuid[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_task_id uuid;
  v_row record;
  v_canceled_ids uuid[] := '{}'::uuid[];
  v_reason text := coalesce(nullif(pg_catalog.btrim(p_reason), ''), 'terminal_status_transition');
begin
  if p_track_id is null then
    return v_canceled_ids;
  end if;

  select track.task_id
  into v_task_id
  from public.ops_registration_subject_tracks track
  where track.id = p_track_id;

  if not found then
    return v_canceled_ids;
  end if;

  for v_row in
    select enrollment.id, enrollment.class_id
    from public.ops_registration_enrollments enrollment
    where enrollment.track_id = p_track_id
      and enrollment.status = 'planned'
      and enrollment.admission_batch_id is null
      and enrollment.student_id is null
      and not enrollment.roster_active
    order by enrollment.id
    for update
  loop
    update public.ops_registration_enrollments enrollment
    set
      status = 'canceled',
      roster_active = false,
      roster_released_at = null,
      roster_release_reason = null,
      roster_release_source_task_id = null,
      roster_release_kind = null,
      updated_at = pg_catalog.now()
    where enrollment.id = v_row.id
      and enrollment.status = 'planned'
      and enrollment.admission_batch_id is null
      and enrollment.student_id is null
      and not enrollment.roster_active;

    if found then
      v_canceled_ids := pg_catalog.array_append(v_canceled_ids, v_row.id);
      perform dashboard_private.write_registration_track_event_v2(
        v_task_id,
        p_track_id,
        'registration_planned_canceled_on_terminal_status',
        p_workflow_status,
        p_workflow_status,
        v_reason,
        pg_catalog.jsonb_build_object(
          'enrollmentId', v_row.id,
          'classId', v_row.class_id,
          'workflowStatus', p_workflow_status
        ),
        'user',
        null
      );
    end if;
  end loop;

  if pg_catalog.cardinality(v_canceled_ids) > 0 then
    perform dashboard_private.recompute_registration_parent(v_task_id);
  end if;

  return v_canceled_ids;
end;
$$;

alter function dashboard_private.cancel_unmaterialized_planned_enrollments_for_track_v1(
  uuid, text, text
) owner to postgres;
revoke all on function dashboard_private.cancel_unmaterialized_planned_enrollments_for_track_v1(
  uuid, text, text
) from public, anon, authenticated, service_role;

-- 2. Class close: automatically cancel unmaterialized planned enrollments
-- (both terminal and active tracks) while keeping open admission batches
-- blocked, recording audit events and returning details in the close receipt.
create or replace function dashboard_private.close_class_with_validation_mode_v1(
  p_class_id uuid,
  p_request_key uuid,
  p_patch jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_actor_id uuid;
  v_operation constant text := 'close_class_atomic_v1';
  v_request_hash text;
  v_replay jsonb;
  v_response jsonb;
  v_class public.classes%rowtype;
  v_pre_status text;
  v_pre_class_students jsonb;
  v_pre_class_waitlists jsonb;
  v_pre_claims jsonb;
  v_current_claims jsonb;
  v_enrolled_student_ids uuid[] := '{}'::uuid[];
  v_waitlist_student_ids uuid[] := '{}'::uuid[];
  v_member_student_ids uuid[] := '{}'::uuid[];
  v_lock_student_ids uuid[] := '{}'::uuid[];
  v_parent_task_ids uuid[] := '{}'::uuid[];
  v_track_ids uuid[] := '{}'::uuid[];
  v_batch_ids uuid[] := '{}'::uuid[];
  v_recomputed_parent_ids uuid[] := '{}'::uuid[];
  v_released_enrollment_ids uuid[] := '{}'::uuid[];
  v_canceled_waitlist_ids uuid[] := '{}'::uuid[];
  v_canceled_planned_ids uuid[] := '{}'::uuid[];
  v_canceled_planned_details jsonb := '[]'::jsonb;
  v_task_student_name text;
  v_student_id uuid;
  v_parent_id uuid;
  v_mode text;
  v_claim public.ops_registration_enrollments%rowtype;
  v_track public.ops_registration_subject_tracks%rowtype;
  v_claim_found boolean;
  v_student_count integer;
  v_closed_at timestamptz;
  v_remove_only boolean := false;
  v_before_close public.classes;
  v_after_close public.classes;
  v_previous_class_close_context text := coalesce(
    pg_catalog.current_setting('app.class_close_mutation', true),
    ''
  );
begin
  perform dashboard_private.lock_timetable_operating_resources_v1();
  v_actor_id := dashboard_private.assert_continuous_class_schedule_actor_v1(false);
  if p_class_id is null or p_request_key is null then
    raise exception 'class_close_input_invalid' using errcode = '22023';
  end if;

  v_request_hash := dashboard_private.continuous_class_schedule_hash_v1(
    pg_catalog.jsonb_build_object('classId', p_class_id)
  );
  v_replay := dashboard_private.continuous_class_schedule_request_replay_v1(
    v_operation,
    p_request_key,
    v_request_hash
  );
  if v_replay is not null then
    if p_patch is not null and p_patch <> pg_catalog.jsonb_build_object('status', '종강')
      or exists (
        select 1
        from dashboard_private.timetable_operating_write_baselines
        where transaction_id = txid_current()
      )
    then
      perform dashboard_private.assert_timetable_operational_conflicts_v1();
    end if;
    return v_replay;
  end if;

  select class_row.*
  into v_class
  from public.classes class_row
  where class_row.id = p_class_id;
  if not found then
    raise exception 'class_close_not_found' using errcode = 'P0002';
  end if;

  v_pre_status := v_class.status;
  v_pre_class_students := coalesce(v_class.student_ids, '[]'::jsonb);
  v_pre_class_waitlists := coalesce(v_class.waitlist_ids, '[]'::jsonb);
  if pg_catalog.jsonb_typeof(v_pre_class_students) <> 'array'
    or pg_catalog.jsonb_typeof(v_pre_class_waitlists) <> 'array'
  then
    raise exception 'class_close_roster_invalid' using errcode = '23514';
  end if;
  if exists (
    select 1
    from (
      select element.value
      from pg_catalog.jsonb_array_elements(v_pre_class_students) element(value)
      union all
      select element.value
      from pg_catalog.jsonb_array_elements(v_pre_class_waitlists) element(value)
    ) roster_element
    where pg_catalog.jsonb_typeof(roster_element.value) <> 'string'
      or (roster_element.value #>> '{}') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  ) then
    raise exception 'class_close_roster_invalid' using errcode = '23514';
  end if;

  select coalesce(
    pg_catalog.array_agg(roster_id order by roster_id),
    '{}'::uuid[]
  )
  into v_enrolled_student_ids
  from (
    select (element.value #>> '{}')::uuid as roster_id
    from pg_catalog.jsonb_array_elements(v_pre_class_students) element(value)
  ) roster;
  select coalesce(
    pg_catalog.array_agg(roster_id order by roster_id),
    '{}'::uuid[]
  )
  into v_waitlist_student_ids
  from (
    select (element.value #>> '{}')::uuid as roster_id
    from pg_catalog.jsonb_array_elements(v_pre_class_waitlists) element(value)
  ) roster;

  if pg_catalog.cardinality(v_enrolled_student_ids)
      <> pg_catalog.cardinality(
        array(select distinct member_id from pg_catalog.unnest(v_enrolled_student_ids) member_id)
      )
    or pg_catalog.cardinality(v_waitlist_student_ids)
      <> pg_catalog.cardinality(
        array(select distinct member_id from pg_catalog.unnest(v_waitlist_student_ids) member_id)
      )
    or exists (
      select 1
      from pg_catalog.unnest(v_enrolled_student_ids) enrolled_id
      where enrolled_id = any(v_waitlist_student_ids)
    )
  then
    raise exception 'class_close_roster_invalid' using errcode = '23514';
  end if;

  select coalesce(
    pg_catalog.array_agg(member_id order by member_id),
    '{}'::uuid[]
  )
  into v_member_student_ids
  from (
    select member_id from pg_catalog.unnest(v_enrolled_student_ids) member_id
    union
    select member_id from pg_catalog.unnest(v_waitlist_student_ids) member_id
  ) members;

  select coalesce(
    pg_catalog.jsonb_agg(pg_catalog.to_jsonb(enrollment) order by enrollment.id),
    '[]'::jsonb
  )
  into v_pre_claims
  from public.ops_registration_enrollments enrollment
  where enrollment.class_id = p_class_id;

  select coalesce(
    pg_catalog.array_agg(distinct track.task_id order by track.task_id),
    '{}'::uuid[]
  ), coalesce(
    pg_catalog.array_agg(distinct enrollment.track_id order by enrollment.track_id),
    '{}'::uuid[]
  ), coalesce(
    pg_catalog.array_agg(distinct enrollment.admission_batch_id order by enrollment.admission_batch_id)
      filter (where enrollment.admission_batch_id is not null),
    '{}'::uuid[]
  )
  into v_parent_task_ids, v_track_ids, v_batch_ids
  from public.ops_registration_enrollments enrollment
  join public.ops_registration_subject_tracks track on track.id = enrollment.track_id
  where enrollment.class_id = p_class_id;

  select coalesce(
    pg_catalog.array_agg(student_id order by student_id),
    '{}'::uuid[]
  )
  into v_lock_student_ids
  from (
    select member_id as student_id
    from pg_catalog.unnest(v_member_student_ids) member_id
    union
    select enrollment.student_id
    from public.ops_registration_enrollments enrollment
    where enrollment.class_id = p_class_id
      and enrollment.roster_active
      and enrollment.student_id is not null
    union
    select student.id
    from public.students student
    where coalesce(student.class_ids, '[]'::jsonb) ? p_class_id::text
      or coalesce(student.waitlist_class_ids, '[]'::jsonb) ? p_class_id::text
  ) students_to_lock;

  perform 1
  from public.ops_tasks task
  where task.id = any(v_parent_task_ids)
  order by task.id
  for update;
  perform 1
  from public.ops_registration_subject_tracks track
  where track.id = any(v_track_ids)
  order by track.id
  for update;
  perform 1
  from public.students student
  where student.id = any(v_lock_student_ids)
  order by student.id
  for update;
  perform 1
  from public.ops_registration_admission_batches batch
  where batch.id = any(v_batch_ids)
  order by batch.id
  for update;
  perform 1
  from public.ops_registration_enrollments enrollment
  where enrollment.class_id = p_class_id
  order by enrollment.id
  for update;

  select class_row.*
  into v_class
  from public.classes class_row
  where class_row.id = p_class_id
  for update;
  if not found then
    raise exception 'class_close_not_found' using errcode = 'P0002';
  end if;
  select coalesce(
    pg_catalog.jsonb_agg(pg_catalog.to_jsonb(enrollment) order by enrollment.id),
    '[]'::jsonb
  )
  into v_current_claims
  from public.ops_registration_enrollments enrollment
  where enrollment.class_id = p_class_id;

  if v_class.status is distinct from v_pre_status
    or coalesce(v_class.student_ids, '[]'::jsonb) is distinct from v_pre_class_students
    or coalesce(v_class.waitlist_ids, '[]'::jsonb) is distinct from v_pre_class_waitlists
    or v_current_claims is distinct from v_pre_claims
  then
    raise exception 'class_close_refresh_required' using errcode = '23514';
  end if;
  if exists (
    select 1
    from public.students student
    where (
      coalesce(student.class_ids, '[]'::jsonb) ? p_class_id::text
      or coalesce(student.waitlist_class_ids, '[]'::jsonb) ? p_class_id::text
    )
      and not (student.id = any(v_member_student_ids))
  ) then
    raise exception 'class_close_roster_invalid' using errcode = '23514';
  end if;
  if v_class.closed_at is not null or v_class.closed_by is not null then
    raise exception 'class_already_closed' using errcode = '23514';
  end if;
  if exists (
    select 1
    from public.ops_registration_enrollments enrollment
    left join public.ops_registration_admission_batches batch
      on batch.id = enrollment.admission_batch_id
    where enrollment.class_id = p_class_id
      and (
        (
          enrollment.admission_batch_id is not null
          and coalesce(batch.status, '') not in ('completed', 'canceled')
        )
        or (
          enrollment.status = 'planned'
          and (
            enrollment.admission_batch_id is not null
            or enrollment.student_id is not null
            or enrollment.roster_active
          )
        )
      )
  ) then
    raise exception 'class_close_open_admission_batch' using errcode = '23514';
  end if;

  select pg_catalog.count(*)::integer
  into v_student_count
  from public.students student
  where student.id = any(v_member_student_ids);
  if v_student_count <> pg_catalog.cardinality(v_member_student_ids)
    or exists (
      select 1
      from public.ops_registration_enrollments enrollment
      where enrollment.class_id = p_class_id
        and enrollment.roster_active
        and (
          enrollment.student_id is null
          or not (enrollment.student_id = any(v_member_student_ids))
        )
    )
  then
    raise exception 'class_close_roster_invalid' using errcode = '23514';
  end if;

  perform dashboard_private.with_continuous_class_schedule_audit_context_v1(
    p_class_id,
    p_request_key,
    v_operation,
    'class_closed'
  );
  perform pg_catalog.set_config('app.class_close_mutation', 'v1', true);

  foreach v_student_id in array v_member_student_ids
  loop
    v_mode := case
      when v_student_id = any(v_enrolled_student_ids) then 'enrolled'
      else 'waitlist'
    end;

    if not exists (
      select 1
      from public.students student
      where student.id = v_student_id
        and pg_catalog.jsonb_typeof(coalesce(student.class_ids, '[]'::jsonb)) = 'array'
        and pg_catalog.jsonb_typeof(coalesce(student.waitlist_class_ids, '[]'::jsonb)) = 'array'
        and (
          (
            v_mode = 'enrolled'
            and coalesce(student.class_ids, '[]'::jsonb) ? p_class_id::text
            and not (coalesce(student.waitlist_class_ids, '[]'::jsonb) ? p_class_id::text)
          )
          or (
            v_mode = 'waitlist'
            and coalesce(student.waitlist_class_ids, '[]'::jsonb) ? p_class_id::text
            and not (coalesce(student.class_ids, '[]'::jsonb) ? p_class_id::text)
          )
        )
    ) then
      raise exception 'class_close_roster_invalid' using errcode = '23514';
    end if;

    select enrollment.*
    into v_claim
    from public.ops_registration_enrollments enrollment
    where enrollment.class_id = p_class_id
      and enrollment.student_id = v_student_id
      and enrollment.roster_active;
    v_claim_found := found;
    if v_claim_found
      and (
        (v_mode = 'enrolled' and v_claim.status <> 'enrolled')
        or (v_mode = 'waitlist' and v_claim.status <> 'waitlisted')
      )
    then
      raise exception 'class_close_roster_invalid' using errcode = '23514';
    end if;

    perform dashboard_private.apply_student_class_roster_mode(
      v_student_id,
      p_class_id,
      'removed',
      v_mode,
      case when v_claim_found then v_claim.id else null end,
      'class_closed',
      v_actor_id
    );

    if v_claim_found and v_mode = 'enrolled' then
      update public.ops_registration_enrollments enrollment
      set
        status = 'enrolled',
        roster_active = false,
        roster_released_at = pg_catalog.now(),
        roster_release_reason = 'class_closed',
        roster_release_source_task_id = null,
        roster_release_kind = 'class_close',
        updated_at = pg_catalog.now()
      where enrollment.id = v_claim.id
        and enrollment.status = 'enrolled'
        and enrollment.roster_active;
      if not found then
        raise exception 'class_close_roster_invalid' using errcode = '23514';
      end if;
      v_released_enrollment_ids := pg_catalog.array_append(
        v_released_enrollment_ids,
        v_claim.id
      );
      select track.*
      into v_track
      from public.ops_registration_subject_tracks track
      where track.id = v_claim.track_id;
      perform dashboard_private.write_registration_track_event(
        v_track.task_id,
        v_track.id,
        'registration_enrollment_roster_released',
        v_track.pipeline_status,
        v_track.pipeline_status,
        'class_closed',
        pg_catalog.jsonb_build_object(
          'enrollmentId', v_claim.id,
          'sourceTaskId', null,
          'releaseKind', 'class_close',
          'enrollmentSnapshot', pg_catalog.jsonb_build_object(
            'id', v_claim.id,
            'classId', v_claim.class_id,
            'textbookId', v_claim.textbook_id,
            'admissionBatchId', v_claim.admission_batch_id,
            'classStartDate', v_claim.class_start_date,
            'classStartSessionKey', v_claim.class_start_session_key,
            'classStartSession', v_claim.class_start_session,
            'status', v_claim.status,
            'sortOrder', v_claim.sort_order
          )
        )
      );
      v_recomputed_parent_ids := pg_catalog.array_append(
        v_recomputed_parent_ids,
        v_track.task_id
      );
    elsif v_claim_found and v_mode = 'waitlist' then
      update public.ops_registration_enrollments enrollment
      set
        status = 'canceled',
        roster_active = false,
        roster_released_at = null,
        roster_release_reason = null,
        roster_release_source_task_id = null,
        roster_release_kind = null,
        updated_at = pg_catalog.now()
      where enrollment.id = v_claim.id
        and enrollment.status = 'waitlisted'
        and enrollment.roster_active;
      if not found then
        raise exception 'class_close_roster_invalid' using errcode = '23514';
      end if;
      v_canceled_waitlist_ids := pg_catalog.array_append(
        v_canceled_waitlist_ids,
        v_claim.id
      );
      select track.*
      into v_track
      from public.ops_registration_subject_tracks track
      where track.id = v_claim.track_id;
      if v_track.pipeline_status <> 'waiting'
        or v_track.waiting_kind <> 'current_class'
      then
        raise exception 'class_close_roster_invalid' using errcode = '23514';
      end if;
      perform dashboard_private.transition_registration_track_status(
        v_track.id,
        'not_registered',
        null,
        null,
        false
      );
      perform dashboard_private.write_registration_track_event(
        v_track.task_id,
        v_track.id,
        'registration_waitlist_canceled_by_class_close',
        'waiting',
        'not_registered',
        'class_closed',
        pg_catalog.jsonb_build_object(
          'enrollmentId', v_claim.id,
          'releaseKind', 'class_close'
        )
      );
      v_recomputed_parent_ids := pg_catalog.array_append(
        v_recomputed_parent_ids,
        v_track.task_id
      );
    end if;
  end loop;

  for v_claim in
    select enrollment.*
    from public.ops_registration_enrollments enrollment
    where enrollment.class_id = p_class_id
      and enrollment.status = 'planned'
      and enrollment.admission_batch_id is null
      and enrollment.student_id is null
      and not enrollment.roster_active
    order by enrollment.id
  loop
    update public.ops_registration_enrollments enrollment
    set
      status = 'canceled',
      roster_active = false,
      roster_released_at = null,
      roster_release_reason = null,
      roster_release_source_task_id = null,
      roster_release_kind = null,
      updated_at = pg_catalog.now()
    where enrollment.id = v_claim.id
      and enrollment.status = 'planned'
      and enrollment.admission_batch_id is null
      and enrollment.student_id is null
      and not enrollment.roster_active;
    if not found then
      raise exception 'class_close_roster_invalid' using errcode = '23514';
    end if;

    v_canceled_planned_ids := pg_catalog.array_append(
      v_canceled_planned_ids,
      v_claim.id
    );

    select track.*
    into v_track
    from public.ops_registration_subject_tracks track
    where track.id = v_claim.track_id;

    if found then
      select task.student_name
      into v_task_student_name
      from public.ops_tasks task
      where task.id = v_track.task_id;

      v_canceled_planned_details := v_canceled_planned_details || pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object(
          'enrollmentId', v_claim.id,
          'taskId', v_track.task_id,
          'trackId', v_track.id,
          'studentName', coalesce(v_task_student_name, ''),
          'subject', coalesce(v_track.subject, ''),
          'workflowStatus', coalesce(v_track.workflow_status, v_track.pipeline_status, '')
        )
      );

      perform dashboard_private.write_registration_track_event(
        v_track.task_id,
        v_track.id,
        'registration_planned_canceled_by_class_close',
        coalesce(v_track.workflow_status, v_track.pipeline_status),
        coalesce(v_track.workflow_status, v_track.pipeline_status),
        'class_closed',
        pg_catalog.jsonb_build_object(
          'enrollmentId', v_claim.id,
          'classId', p_class_id,
          'className', v_class.name,
          'releaseKind', 'class_close',
          'workflowStatus', v_track.workflow_status
        )
      );

      v_recomputed_parent_ids := pg_catalog.array_append(
        v_recomputed_parent_ids,
        v_track.task_id
      );
    end if;
  end loop;

  select class_row.*
  into v_class
  from public.classes class_row
  where class_row.id = p_class_id;
  if pg_catalog.jsonb_array_length(coalesce(v_class.student_ids, '[]'::jsonb)) <> 0
    or pg_catalog.jsonb_array_length(coalesce(v_class.waitlist_ids, '[]'::jsonb)) <> 0
  then
    raise exception 'class_close_roster_invalid' using errcode = '23514';
  end if;

  select coalesce(
    pg_catalog.array_agg(distinct parent_id order by parent_id),
    '{}'::uuid[]
  )
  into v_recomputed_parent_ids
  from pg_catalog.unnest(v_recomputed_parent_ids) parent_id;
  foreach v_parent_id in array v_recomputed_parent_ids
  loop
    perform dashboard_private.recompute_registration_parent(v_parent_id);
  end loop;

  v_closed_at := pg_catalog.now();
  select * into strict v_before_close from public.classes where id = p_class_id;
  v_remove_only := dashboard_private.class_close_patch_is_remove_only_v1(v_before_close, p_patch) and not exists (
    select 1 from dashboard_private.timetable_operating_write_baselines where transaction_id = txid_current()
  );
  if v_remove_only then
    v_after_close := v_before_close;
    v_after_close.status := '종강';
    v_after_close.closed_at := v_closed_at;
    v_after_close.closed_by := v_actor_id;
    perform dashboard_private.begin_class_lesson_input_scope_v1(
      p_class_id, p_request_key, v_operation, 'public.classes'::regclass, 'UPDATE',
      pg_catalog.jsonb_build_object(p_class_id::text, pg_catalog.jsonb_build_object(
        'before', pg_catalog.to_jsonb(v_before_close) - 'updated_at',
        'after', pg_catalog.to_jsonb(v_after_close) - 'updated_at'
      ))
    );
  end if;
  update public.classes
  set
    status = '종강',
    closed_at = v_closed_at,
    closed_by = v_actor_id
  where id = p_class_id
    and closed_at is null
    and closed_by is null
  returning * into v_class;
  if not found then
    raise exception 'class_already_closed' using errcode = '23514';
  end if;
  if v_remove_only then
    perform dashboard_private.end_class_lesson_input_scope_v1();
    update public.timetable_invalidation_signals
      set change_sequence = change_sequence + 1, updated_at = clock_timestamp() where id = 'operating';
  end if;
  perform pg_catalog.set_config(
    'app.class_close_mutation',
    v_previous_class_close_context,
    true
  );

  v_response := pg_catalog.jsonb_build_object(
    'id', p_class_id,
    'classId', p_class_id,
    'status', '종강',
    'closedAt', v_closed_at,
    'removedStudentCount', pg_catalog.cardinality(v_member_student_ids),
    'removedEnrolledCount', pg_catalog.cardinality(v_enrolled_student_ids),
    'removedWaitlistCount', pg_catalog.cardinality(v_waitlist_student_ids),
    'releasedEnrollmentIds', pg_catalog.to_jsonb(v_released_enrollment_ids),
    'canceledWaitlistEnrollmentIds', pg_catalog.to_jsonb(v_canceled_waitlist_ids),
    'canceledPlannedCount', pg_catalog.cardinality(v_canceled_planned_ids),
    'canceledPlannedEnrollmentIds', pg_catalog.to_jsonb(v_canceled_planned_ids),
    'canceledPlannedEnrollments', v_canceled_planned_details
  );
  declare
    timetable_result jsonb;
  begin
    timetable_result := dashboard_private.record_continuous_class_schedule_receipt_v1(
      v_operation,
      p_request_key,
      v_request_hash,
      v_response
    );
    if not v_remove_only then
      perform dashboard_private.assert_timetable_operational_conflicts_v1();
    end if;
    return timetable_result;
  end;
end;
$$;

alter function dashboard_private.close_class_with_validation_mode_v1(uuid, uuid, jsonb)
  owner to postgres;
revoke all on function dashboard_private.close_class_with_validation_mode_v1(uuid, uuid, jsonb)
  from public, anon, authenticated, service_role;

-- 3. Manual workflow status change: clean up unmaterialized planned rows when
-- transitioning into a terminal status (registered, not_registered, inquiry_only).
create or replace function dashboard_private.set_registration_workflow_status_v1_impl(
  p_track_id uuid,
  p_workflow_status text,
  p_expected_workflow_revision integer,
  p_request_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := (select auth.uid());
  v_request_key text := nullif(pg_catalog.btrim(p_request_key), '');
  v_workflow_status text := nullif(pg_catalog.btrim(p_workflow_status), '');
  v_track public.ops_registration_subject_tracks%rowtype;
  v_target_fingerprint jsonb;
  v_response jsonb;
  v_receipt_matches boolean;
  v_receipt_found boolean := false;
  v_status_changed boolean;
  v_previous_workflow_status text;
  v_source_event_id uuid;
  v_source_event_ids jsonb := '[]'::jsonb;
begin
  if v_actor_id is null then
    raise exception 'registration_access_denied' using errcode = '42501';
  end if;
  if v_request_key is null then
    raise exception 'request_key_required' using errcode = '22023';
  end if;
  if p_expected_workflow_revision is null or p_expected_workflow_revision < 1 then
    raise exception 'registration_workflow_revision_invalid' using errcode = '22023';
  end if;
  if v_workflow_status not in (
    'inquiry',
    'level_test_requested',
    'level_test_completed',
    'consultation_requested',
    'consultation_completed',
    'waiting_current_class',
    'waiting_new_class',
    'waiting_next_opening',
    'observation_requested',
    'observation_completed',
    'enrollment_requested',
    'payment_in_progress',
    'registered',
    'not_registered',
    'inquiry_only'
  ) then
    raise exception 'registration_workflow_status_invalid' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_actor_id::text || ':' || v_request_key, 0)
  );

  perform 1
  from public.ops_tasks task
  join public.ops_registration_subject_tracks track
    on track.task_id = task.id
  where track.id = p_track_id
    and task.type = 'registration'
  order by task.id
  for update of task;
  if not found then
    raise exception 'registration_track_not_found' using errcode = 'P0002';
  end if;

  select track.*
  into v_track
  from public.ops_registration_subject_tracks track
  where track.id = p_track_id
  for update;
  if not found then
    raise exception 'registration_track_not_found' using errcode = 'P0002';
  end if;

  perform dashboard_private.assert_registration_workflow_status_access(
    v_track.id,
    v_workflow_status
  );

  v_target_fingerprint := pg_catalog.jsonb_build_object(
    'trackId', v_track.id,
    'workflowStatus', v_workflow_status,
    'expectedWorkflowRevision', p_expected_workflow_revision
  );
  select
    mutation.response_payload,
    mutation.task_id = v_track.task_id
      and mutation.mutation_type = 'set_workflow_status'
      and mutation.target_fingerprint = v_target_fingerprint
  into v_response, v_receipt_matches
  from dashboard_private.ops_registration_mutations mutation
  where mutation.actor_id = v_actor_id
    and mutation.request_key = v_request_key;
  v_receipt_found := found;
  if v_receipt_found and not v_receipt_matches then
    raise exception 'idempotency_key_reused' using errcode = '22023';
  end if;
  if v_receipt_found then
    v_response := v_response || pg_catalog.jsonb_build_object(
      'enrollmentFinalization',
      null
    );
    update dashboard_private.ops_registration_mutations mutation
    set response_payload = v_response
    where mutation.actor_id = v_actor_id
      and mutation.request_key = v_request_key
      and mutation.task_id = v_track.task_id
      and mutation.mutation_type = 'set_workflow_status';
    if not found then
      raise exception 'registration_workflow_receipt_missing' using errcode = '23514';
    end if;
    return v_response;
  end if;

  if v_track.workflow_revision <> p_expected_workflow_revision then
    raise exception 'registration_workflow_status_refresh_required'
      using errcode = '23514';
  end if;

  v_status_changed := v_track.workflow_status is distinct from v_workflow_status;
  if v_status_changed then
    v_previous_workflow_status := v_track.workflow_status;
    update public.ops_registration_subject_tracks track
    set workflow_status = v_workflow_status,
        observation_return_workflow_status = case
          when v_workflow_status in ('observation_requested', 'observation_completed') then coalesce(
            track.observation_return_workflow_status,
            case
              when track.workflow_status in (
                'consultation_completed',
                'waiting_current_class',
                'waiting_new_class',
                'waiting_next_opening'
              ) then track.workflow_status
              else 'consultation_completed'
            end
          ) else null end,
        workflow_revision = track.workflow_revision + 1,
        workflow_status_entered_at = pg_catalog.now(),
        updated_at = pg_catalog.now()
    where track.id = v_track.id
    returning track.* into v_track;

    v_source_event_id := dashboard_private.write_registration_track_event_v2(
      v_track.task_id,
      v_track.id,
      'registration_workflow_status_changed',
      v_previous_workflow_status,
      v_workflow_status,
      'manual_status_change',
      pg_catalog.jsonb_build_object(
        'workflowStatus', v_workflow_status,
        'workflowRevision', v_track.workflow_revision
      ),
      'user',
      null
    );
    if v_workflow_status in ('not_registered', 'inquiry_only')
      or (v_workflow_status = 'registered' and v_track.pipeline_status <> 'enrollment_processing')
    then
      perform dashboard_private.cancel_unmaterialized_planned_enrollments_for_track_v1(
        v_track.id,
        'manual_status_change',
        v_workflow_status
      );
    end if;
    if v_workflow_status = 'registered' and not v_track.migration_review_required then
      perform dashboard_private.record_registration_subject_completion_v1(
        v_track.task_id,
        v_track.id,
        v_source_event_id,
        v_previous_workflow_status,
        v_track.workflow_revision
      );
      v_source_event_ids := pg_catalog.jsonb_build_array(v_source_event_id);
    end if;
  end if;

  v_response := pg_catalog.jsonb_build_object(
    'trackId', v_track.id,
    'workflowStatus', v_track.workflow_status,
    'workflowRevision', v_track.workflow_revision,
    'workflowStatusEnteredAt', v_track.workflow_status_entered_at,
    'enrollmentFinalization', null,
    'sourceEventIds', v_source_event_ids
  );

  insert into dashboard_private.ops_registration_mutations(
    actor_id,
    request_key,
    task_id,
    mutation_type,
    target_fingerprint,
    response_payload
  ) values (
    v_actor_id,
    v_request_key,
    v_track.task_id,
    'set_workflow_status',
    v_target_fingerprint,
    v_response
  );
  return v_response;
end;
$$;

alter function dashboard_private.set_registration_workflow_status_v1_impl(
  uuid, text, integer, text
) owner to postgres;
revoke all on function dashboard_private.set_registration_workflow_status_v1_impl(
  uuid, text, integer, text
) from public, anon, authenticated, service_role;
grant execute on function dashboard_private.set_registration_workflow_status_v1_impl(
  uuid, text, integer, text
) to authenticated;

comment on function dashboard_private.set_registration_workflow_status_v1_impl(
  uuid, text, integer, text
) is 'Allows authorized managers to change registration subject track workflow status freely between all 15 user-facing statuses with audit, idempotency, and automatic cleanup of unmaterialized planned enrollments on terminal transitions.';

-- 4. Consultation progress v3: also clean up unmaterialized planned rows when
-- consultation outcome transitions the track into a terminal status.
do $patch_consultation_progress_terminal_planned$
declare
  v_def text := pg_catalog.pg_get_functiondef(
    'dashboard_private.save_registration_consultation_progress_v3_impl(uuid,text,text,text,integer,text,boolean,timestamptz)'::regprocedure
  );
  v_old_block text := $old$    perform dashboard_private.write_registration_track_event_v2(
      v_task_id, v_track_id, 'registration_workflow_status_changed',
      v_previous, v_target, 'consultation_result',
      pg_catalog.jsonb_build_object('workflowStatus', v_target, 'workflowRevision', v_track.workflow_revision),
      'user', null
    );
  end if;$old$;
  v_new_block text := $new$    perform dashboard_private.write_registration_track_event_v2(
      v_task_id, v_track_id, 'registration_workflow_status_changed',
      v_previous, v_target, 'consultation_result',
      pg_catalog.jsonb_build_object('workflowStatus', v_target, 'workflowRevision', v_track.workflow_revision),
      'user', null
    );
    if v_target in ('registered', 'not_registered', 'inquiry_only') then
      perform dashboard_private.cancel_unmaterialized_planned_enrollments_for_track_v1(
        v_track_id,
        'consultation_result',
        v_target
      );
    end if;
  end if;$new$;
begin
  if pg_catalog.length(v_def) - pg_catalog.length(pg_catalog.replace(v_def, v_old_block, '')) <> pg_catalog.length(v_old_block) then
    raise exception 'registration_consultation_terminal_planned_patch_drift' using errcode = '55000';
  end if;
  v_def := pg_catalog.replace(v_def, v_old_block, v_new_block);
  execute v_def;
end;
$patch_consultation_progress_terminal_planned$;

alter function dashboard_private.save_registration_consultation_progress_v3_impl(
  uuid, text, text, text, integer, text, boolean, timestamptz
) owner to postgres;
revoke all on function dashboard_private.save_registration_consultation_progress_v3_impl(
  uuid, text, text, text, integer, text, boolean, timestamptz
) from public, anon, authenticated, service_role;
grant execute on function dashboard_private.save_registration_consultation_progress_v3_impl(
  uuid, text, text, text, integer, text, boolean, timestamptz
) to authenticated;

-- 5. One-time idempotent backfill: cancel lingering unmaterialized planned
-- enrollments on already-terminal registration subject tracks (~110 rows in
-- production: registered / not_registered / inquiry_only).
do $cleanup_terminal_planned_enrollments$
declare
  v_row record;
  v_recomputed_task_ids uuid[] := '{}'::uuid[];
  v_task_id uuid;
begin
  for v_row in
    select
      e.id as enrollment_id,
      e.track_id,
      e.class_id,
      t.task_id,
      t.workflow_status
    from public.ops_registration_enrollments e
    join public.ops_registration_subject_tracks t
      on t.id = e.track_id
    where e.status = 'planned'
      and e.admission_batch_id is null
      and e.student_id is null
      and not e.roster_active
      and t.workflow_status in ('registered', 'not_registered', 'inquiry_only')
    order by e.id
    for update of e
  loop
    update public.ops_registration_enrollments
    set
      status = 'canceled',
      roster_active = false,
      roster_released_at = null,
      roster_release_reason = null,
      roster_release_source_task_id = null,
      roster_release_kind = null,
      updated_at = pg_catalog.now()
    where id = v_row.enrollment_id
      and status = 'planned'
      and admission_batch_id is null
      and student_id is null
      and not roster_active;

    if found then
      perform dashboard_private.write_registration_track_event_v2(
        v_row.task_id,
        v_row.track_id,
        'registration_planned_canceled_on_terminal_status',
        v_row.workflow_status,
        v_row.workflow_status,
        'terminal_status_planned_backfill',
        pg_catalog.jsonb_build_object(
          'enrollmentId', v_row.enrollment_id,
          'classId', v_row.class_id,
          'workflowStatus', v_row.workflow_status
        ),
        'migration',
        '20270102090000_class_close_auto_release_planned_enrollments'
      );
      v_recomputed_task_ids := pg_catalog.array_append(v_recomputed_task_ids, v_row.task_id);
    end if;
  end loop;

  for v_task_id in
    select distinct task_id
    from pg_catalog.unnest(v_recomputed_task_ids) as task_id
    order by task_id
  loop
    perform dashboard_private.recompute_registration_parent(v_task_id);
  end loop;
end;
$cleanup_terminal_planned_enrollments$;

notify pgrst, 'reload schema';
commit;
