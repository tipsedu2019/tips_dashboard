begin;

set local lock_timeout = '5s';
set local statement_timeout = '120s';

-- A pending selection is not a reservation. Leave the existing booked-status
-- pair check unchanged so a pending track cannot acquire a booking return state.
alter table public.ops_registration_subject_tracks
  drop constraint ops_registration_subject_tracks_workflow_status_check,
  add constraint ops_registration_subject_tracks_workflow_status_check
  check (workflow_status in (
    'inquiry', 'level_test_requested', 'consultation_requested', 'consultation_completed',
    'observation_booking_pending', 'observation_requested',
    'observation_feedback_pending', 'observation_completed',
    'waiting_current_class', 'waiting_new_class', 'waiting_next_opening',
    'enrollment_requested', 'payment_in_progress', 'registered',
    'not_registered', 'inquiry_only'
  )) not valid;

create function dashboard_private.save_registration_consultation_progress_v3_impl(
  p_consultation_id uuid,
  p_outcome text,
  p_note text,
  p_waiting_kind text,
  p_expected_workflow_revision integer,
  p_request_key text,
  p_apply_progress boolean
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_key text := nullif(pg_catalog.btrim(p_request_key), '');
  v_outcome text := nullif(pg_catalog.lower(pg_catalog.btrim(p_outcome)), '');
  v_note text := nullif(pg_catalog.btrim(p_note), '');
  v_wait text := nullif(pg_catalog.lower(pg_catalog.btrim(p_waiting_kind)), '');
  v_task_id uuid;
  v_track_id uuid;
  v_consultation public.ops_registration_consultations%rowtype;
  v_track public.ops_registration_subject_tracks%rowtype;
  v_receipt dashboard_private.ops_registration_mutations%rowtype;
  v_fingerprint jsonb;
  v_response jsonb;
  v_target text;
  v_previous text;
  v_active_observation_status text;
begin
  perform dashboard_private.assert_registration_actor_is_active_manager_v1(v_actor);
  -- The two old opening variants are one choice on newer clients.
  if v_wait = 'next_term_opening' then v_wait := 'current_term_opening'; end if;
  if p_consultation_id is null or v_key is null or p_apply_progress is null
    or p_expected_workflow_revision is null or p_expected_workflow_revision < 1
    or v_outcome is null
    or v_outcome not in ('undecided', 'waiting', 'observation', 'enrollment', 'not_registered')
    or (v_wait is not null and (
      v_outcome <> 'waiting' or v_wait not in ('current_class', 'current_term_opening')
    ))
    or (v_outcome = 'waiting' and p_apply_progress and v_wait is null)
  then
    raise exception 'registration_consultation_result_invalid' using errcode = '22023';
  end if;

  select track.task_id, track.id into v_task_id, v_track_id
  from public.ops_registration_consultations consultation
  join public.ops_registration_subject_tracks track on track.id = consultation.track_id
  where consultation.id = p_consultation_id;
  if not found then
    raise exception 'registration_consultation_not_found' using errcode = 'P0002';
  end if;

  -- Match guarded enrollment/archive's task-before-track order; NO KEY UPDATE
  -- permits the KEY SHARE locks required by existing track-linked audit writes.
  perform 1 from public.ops_tasks task
  where task.id = v_task_id and task.type = 'registration'
  for no key update;
  if not found then
    raise exception 'registration_track_not_found' using errcode = 'P0002';
  end if;

  select track.* into v_track
  from public.ops_registration_subject_tracks track
  where track.id = v_track_id and track.task_id = v_task_id
  for update;
  if not found then
    raise exception 'registration_track_not_found' using errcode = 'P0002';
  end if;
  perform dashboard_private.assert_registration_mutation_access(
    v_task_id, v_track_id, 'complete_consultation'
  );

  -- v2 holds the consultation before the track. Do not wait while holding the
  -- track if that legacy writer already owns the consultation.
  select consultation.* into v_consultation
  from public.ops_registration_consultations consultation
  where consultation.id = p_consultation_id and consultation.track_id = v_track_id
  for update nowait;
  if not found then
    raise exception 'registration_consultation_not_found' using errcode = 'P0002';
  end if;

  v_fingerprint := pg_catalog.jsonb_build_object(
    'consultationId', p_consultation_id,
    'outcome', v_outcome,
    'note', v_note,
    'waitingKind', v_wait,
    'expectedWorkflowRevision', p_expected_workflow_revision,
    'applyProgress', p_apply_progress
  );
  select mutation.* into v_receipt
  from dashboard_private.ops_registration_mutations mutation
  where mutation.actor_id = v_actor and mutation.request_key = v_key;
  if found then
    if v_receipt.task_id is distinct from v_task_id
      or v_receipt.mutation_type is distinct from 'save_consultation_progress_v3'
      or v_receipt.target_fingerprint is distinct from v_fingerprint
    then
      raise exception 'idempotency_key_reused' using errcode = '22023';
    end if;
    return v_receipt.response_payload;
  end if;

  if v_track.workflow_revision <> p_expected_workflow_revision
    or v_consultation.status = 'canceled'
  then
    raise exception 'registration_workflow_status_refresh_required' using errcode = '23514';
  end if;
  if v_outcome = 'waiting' and v_outcome is distinct from v_consultation.outcome and v_wait is null then
    raise exception 'registration_consultation_result_invalid' using errcode = '22023';
  end if;

  if p_apply_progress or v_outcome is distinct from v_consultation.outcome then
    if v_track.workflow_status in ('payment_in_progress', 'registered', 'not_registered', 'inquiry_only') then
      if (v_track.workflow_status in ('payment_in_progress', 'registered') and v_outcome <> 'enrollment')
        or (v_track.workflow_status = 'not_registered' and v_outcome <> 'not_registered')
        or (v_track.workflow_status = 'inquiry_only' and v_outcome <> 'undecided')
      then
        raise exception 'registration_consultation_progress_locked' using errcode = '55000';
      end if;
    else
      -- Older booking writers deliberately did not set the manual workflow.
      -- An unresolved attempt on such a track must not be regressed or duplicated.
      select observation.status into v_active_observation_status
      from public.ops_registration_observations observation
      join public.ops_registration_appointments appointment
        on appointment.id = observation.appointment_id
       and appointment.task_id = v_task_id
       and appointment.kind = 'observation_class'
      where observation.track_id = v_track_id
        and observation.decision_kind is null
        and observation.status in ('scheduled', 'attended_feedback_pending', 'completed', 'no_show')
      order by observation.created_at desc, observation.id desc
      limit 1;

      if v_track.workflow_status in ('observation_feedback_pending', 'observation_completed')
        or (v_track.workflow_status = 'observation_requested' and v_active_observation_status is not null)
      then
        if v_outcome <> 'observation' then
          raise exception 'registration_observation_transition_requires_action' using errcode = '55000';
        end if;
      elsif v_active_observation_status is null then
        v_target := case v_outcome
          when 'undecided' then 'consultation_completed'
          when 'enrollment' then 'enrollment_requested'
          when 'observation' then 'observation_booking_pending'
          when 'waiting' then case
            when v_wait = 'current_class' then 'waiting_current_class'
            when v_track.workflow_status = 'waiting_next_opening' then 'waiting_next_opening'
            else 'waiting_new_class'
          end
        end;
      elsif v_outcome = 'observation' and v_active_observation_status = 'scheduled' and exists (
        select 1 from public.ops_registration_observations observation
        join public.ops_registration_appointments appointment
          on appointment.id = observation.appointment_id
         and appointment.task_id = v_task_id
         and appointment.kind = 'observation_class'
         and appointment.status = 'scheduled'
        where observation.track_id = v_track_id and observation.status = 'scheduled'
          and observation.decision_kind is null and observation.session_date is not null
          and ((observation.session_authority = 'normalized' and observation.class_lesson_session_id is not null)
            or (observation.session_authority = 'legacy' and nullif(pg_catalog.btrim(observation.legacy_session_key), '') is not null))
      ) then
        v_target := 'observation_requested';
      else
        raise exception 'registration_observation_transition_requires_action' using errcode = '55000';
      end if;
    end if;
  end if;

  if v_target is not null and v_target is distinct from v_track.workflow_status then
    perform dashboard_private.assert_registration_workflow_status_access(v_track_id, v_target);
    v_previous := v_track.workflow_status;
    -- Waiting placement facts (class/retake/detail) remain a separate write.
    update public.ops_registration_subject_tracks track
    set workflow_status = v_target,
        workflow_revision = track.workflow_revision + 1,
        workflow_status_entered_at = pg_catalog.now(),
        observation_return_workflow_status = case
          when v_target = 'observation_requested' and v_previous in (
            'waiting_current_class', 'waiting_new_class', 'waiting_next_opening'
          ) then v_previous
          when v_target = 'observation_requested' then 'consultation_completed'
          else null
        end,
        updated_at = pg_catalog.now()
    where track.id = v_track_id
    returning track.* into v_track;
    perform dashboard_private.write_registration_track_event_v2(
      v_task_id, v_track_id, 'registration_workflow_status_changed',
      v_previous, v_target, 'consultation_result',
      pg_catalog.jsonb_build_object('workflowStatus', v_target, 'workflowRevision', v_track.workflow_revision),
      'user', null
    );
  end if;

  update public.ops_registration_consultations consultation
  set status = 'completed',
      completed_at = coalesce(consultation.completed_at, pg_catalog.now()),
      outcome = v_outcome,
      note = v_note,
      updated_at = pg_catalog.now()
  where consultation.id = p_consultation_id
  returning consultation.* into v_consultation;
  perform dashboard_private.record_registration_fact_audit_v1(
    v_task_id, v_track_id, 'consultation_result',
    pg_catalog.jsonb_build_object('consultationId', p_consultation_id,
      'outcome', v_outcome, 'note', v_note, 'waitingChoice', v_wait)
  );

  v_response := pg_catalog.jsonb_build_object(
    'consultation_id', v_consultation.id,
    'status', v_consultation.status,
    'outcome', v_consultation.outcome,
    'note', v_consultation.note,
    'track_id', v_track.id,
    'workflow_status', v_track.workflow_status,
    'workflow_revision', v_track.workflow_revision,
    'waiting_kind', case v_track.workflow_status
      when 'waiting_current_class' then 'current_class'
      when 'waiting_new_class' then 'current_term_opening'
      when 'waiting_next_opening' then 'next_term_opening'
      else v_track.waiting_detail_kind end,
    'prepared_enrollment_id', null
  );
  insert into dashboard_private.ops_registration_mutations(
    actor_id, request_key, task_id, mutation_type, target_fingerprint, response_payload
  ) values (
    v_actor, v_key, v_task_id, 'save_consultation_progress_v3', v_fingerprint, v_response
  )
  on conflict (actor_id, request_key) do nothing;
  if not found then
    -- A different locked track (or an older endpoint) used this key concurrently.
    -- Raising also rolls back the facts and events written above.
    raise exception 'idempotency_key_reused' using errcode = '22023';
  end if;
  return v_response;
end;
$$;

create function public.save_registration_consultation_progress_v3(
  p_consultation_id uuid,
  p_outcome text,
  p_note text,
  p_waiting_kind text,
  p_expected_workflow_revision integer,
  p_request_key text,
  p_apply_progress boolean
)
returns jsonb
language sql
volatile
security invoker
set search_path = ''
as $$
  select dashboard_private.save_registration_consultation_progress_v3_impl(
    p_consultation_id, p_outcome, p_note, p_waiting_kind,
    p_expected_workflow_revision, p_request_key, p_apply_progress
  );
$$;

alter function dashboard_private.save_registration_consultation_progress_v3_impl(uuid, text, text, text, integer, text, boolean) owner to postgres;
revoke all on function dashboard_private.save_registration_consultation_progress_v3_impl(uuid, text, text, text, integer, text, boolean)
  from public, anon, authenticated, service_role;
grant execute on function dashboard_private.save_registration_consultation_progress_v3_impl(uuid, text, text, text, integer, text, boolean) to authenticated;
alter function public.save_registration_consultation_progress_v3(uuid, text, text, text, integer, text, boolean) owner to postgres;
revoke all on function public.save_registration_consultation_progress_v3(uuid, text, text, text, integer, text, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.save_registration_consultation_progress_v3(uuid, text, text, text, integer, text, boolean) to authenticated;

-- The active booking writer keeps historical behavior for all other statuses.
-- Only the newly staged status opts in to promotion after creating the genuine
-- observation and appointment, with the same transaction/replay boundary.
do $adjust_booking$
declare
  v_def text := pg_catalog.pg_get_functiondef(
    'dashboard_private.save_registration_observation_booking_v1_impl(uuid,uuid,uuid,text,uuid,text,integer,integer,bigint,text)'::regprocedure
  );
  v_old text;
begin
  v_old := $old$  if v_operation = 'book' then
    if exists ($old$;
  if length(v_def) - length(replace(v_def, v_old, '')) <> length(v_old) then
    raise exception 'registration_observation_pending_booking_guard_drift' using errcode = '55000';
  end if;
  v_def := replace(v_def, v_old, $new$  if v_operation = 'book' then
    if v_track.workflow_status = 'observation_booking_pending'
      and v_track.workflow_revision is distinct from p_expected_workflow_revision then
      raise exception 'registration_observation_stale_revision' using errcode = '23514';
    end if;
    if exists ($new$);

  v_old := $old$    v_attempt_count_before := v_track.observation_attempt_count;
    update public.ops_registration_subject_tracks track
    set observation_attempt_count = track.observation_attempt_count + 1,
        updated_at = pg_catalog.now()
    where track.id = v_track.id
    returning track.* into v_track;$old$;
  if length(v_def) - length(replace(v_def, v_old, '')) <> length(v_old) then
    raise exception 'registration_observation_pending_booking_update_drift' using errcode = '55000';
  end if;
  execute replace(v_def, v_old, $new$    v_attempt_count_before := v_track.observation_attempt_count;
    if v_track.workflow_status = 'observation_booking_pending' then
      perform dashboard_private.assert_registration_workflow_status_access(v_track.id, 'observation_requested');
      update public.ops_registration_subject_tracks track
      set workflow_status = 'observation_requested',
          workflow_revision = track.workflow_revision + 1,
          workflow_status_entered_at = pg_catalog.now(),
          observation_return_workflow_status = 'consultation_completed',
          observation_attempt_count = track.observation_attempt_count + 1,
          updated_at = pg_catalog.now()
      where track.id = v_track.id
      returning track.* into v_track;
      perform dashboard_private.write_registration_track_event_v2(
        v_track.task_id, v_track.id, 'registration_workflow_status_changed',
        'observation_booking_pending', 'observation_requested', 'observation_booked',
        pg_catalog.jsonb_build_object('workflowStatus', v_track.workflow_status,
          'workflowRevision', v_track.workflow_revision),
        'user', null
      );
    else
      update public.ops_registration_subject_tracks track
      set observation_attempt_count = track.observation_attempt_count + 1,
          updated_at = pg_catalog.now()
      where track.id = v_track.id
      returning track.* into v_track;
    end if;$new$);
end;
$adjust_booking$;

-- Both sides of the server list (representative + search) and badges use the
-- same canonical view membership as the displayed pending status.
do $adjust_reads$
declare
  v_def text := pg_catalog.pg_get_functiondef('dashboard_private.ops_task_numbered_keys_v1(text,jsonb)'::regprocedure);
  v_old text := $old$'observation_requested','observation_feedback_pending','observation_completed'$old$;
begin
  if length(v_def) - length(replace(v_def, v_old, '')) <> 2 * length(v_old) then
    raise exception 'registration_observation_pending_list_drift' using errcode = '55000';
  end if;
  execute replace(v_def, v_old, '''observation_booking_pending'',' || v_old);

  v_def := pg_catalog.pg_get_functiondef('dashboard_private.ops_registration_task_stats_v1(jsonb)'::regprocedure);
  v_old := $old$'observation_requested', 'observation_feedback_pending', 'observation_completed'$old$;
  if length(v_def) - length(replace(v_def, v_old, '')) <> length(v_old) then
    raise exception 'registration_observation_pending_stats_drift' using errcode = '55000';
  end if;
  execute replace(v_def, v_old, '''observation_booking_pending'', ' || v_old);
end;
$adjust_reads$;

notify pgrst, 'reload schema';
commit;
