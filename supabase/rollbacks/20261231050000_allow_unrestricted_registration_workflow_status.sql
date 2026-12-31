begin;
set local lock_timeout = '5s';
set local statement_timeout = '120s';

-- Restore prior guarded set_registration_workflow_status_v1_impl (including
-- registration_observation_booking_required and registration_workflow_fact_required)
-- and restore terminal-stage locks in save_registration_consultation_progress_v3_impl.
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
    'consultation_requested',
    'consultation_completed',
    'observation_requested',
    'waiting_current_class',
    'waiting_new_class',
    'waiting_next_opening',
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

  if v_workflow_status = 'observation_requested' and not exists (
    select 1 from public.ops_registration_observations observation
    join public.ops_registration_appointments appointment
      on appointment.id = observation.appointment_id
     and appointment.task_id = v_track.task_id
     and appointment.kind = 'observation_class'
     and appointment.status = 'scheduled'
    where observation.task_id = v_track.task_id and observation.track_id = v_track.id
      and observation.status = 'scheduled'
      and observation.decision_kind is null
      and observation.session_date is not null
      and ((observation.session_authority = 'normalized' and observation.class_lesson_session_id is not null)
        or (observation.session_authority = 'legacy' and nullif(pg_catalog.btrim(observation.legacy_session_key), '') is not null))
  ) then
    raise exception 'registration_observation_booking_required' using errcode = '23514';
  end if;

  v_status_changed := v_track.workflow_status is distinct from v_workflow_status;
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
  end if;
  if v_status_changed then
    v_previous_workflow_status := v_track.workflow_status;
    update public.ops_registration_subject_tracks track
    set workflow_status = v_workflow_status,
        observation_return_workflow_status = case
          when v_workflow_status = 'observation_requested' then coalesce(
            track.observation_return_workflow_status,
            case when track.workflow_status in ('consultation_completed', 'waiting_current_class',
              'waiting_new_class', 'waiting_next_opening') then track.workflow_status
              else 'consultation_completed' end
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
    if v_workflow_status='registered' and not v_track.migration_review_required then
      perform dashboard_private.record_registration_subject_completion_v1(
        v_track.task_id,v_track.id,v_source_event_id,v_previous_workflow_status,v_track.workflow_revision);
      v_source_event_ids:=pg_catalog.jsonb_build_array(v_source_event_id);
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
) is 'Changes only the manual registration status property and its audit record.';

do $restore_consultation_terminal_locks$
declare
  v_def text := pg_catalog.pg_get_functiondef(
    'dashboard_private.save_registration_consultation_progress_v3_impl(uuid,text,text,text,integer,text,boolean,timestamptz)'::regprocedure
  );
  v_old_lock text := $old$    if v_track.workflow_status = 'payment_in_progress' then
      if v_outcome <> 'enrollment' then
        raise exception 'registration_consultation_progress_locked' using errcode = '55000';
      end if;$old$;
  v_new_lock text := $new$    if v_track.workflow_status in ('payment_in_progress', 'registered', 'not_registered', 'inquiry_only') then
      if (v_track.workflow_status in ('payment_in_progress', 'registered') and v_outcome <> 'enrollment')
        or (v_track.workflow_status = 'not_registered' and v_outcome <> 'not_registered')
        or (v_track.workflow_status = 'inquiry_only' and v_outcome <> 'undecided')
      then
        raise exception 'registration_consultation_progress_locked' using errcode = '55000';
      end if;$new$;
  v_old_target text := $old$          when v_track.workflow_status in ('inquiry','level_test_requested','level_test_completed',
            'consultation_requested','consultation_completed',
            'not_registered','inquiry_only','registered') then 'consultation_completed'$old$;
  v_new_target text := $new$          when v_track.workflow_status in ('inquiry','level_test_requested','level_test_completed',
            'consultation_requested','consultation_completed') then 'consultation_completed'$new$;
begin
  if pg_catalog.length(v_def) - pg_catalog.length(pg_catalog.replace(v_def, v_old_lock, '')) <> pg_catalog.length(v_old_lock) then
    raise exception 'registration_consultation_lock_rollback_drift' using errcode = '55000';
  end if;
  if pg_catalog.length(v_def) - pg_catalog.length(pg_catalog.replace(v_def, v_old_target, '')) <> pg_catalog.length(v_old_target) then
    raise exception 'registration_consultation_target_rollback_drift' using errcode = '55000';
  end if;
  v_def := pg_catalog.replace(v_def, v_old_lock, v_new_lock);
  v_def := pg_catalog.replace(v_def, v_old_target, v_new_target);
  execute v_def;
end;
$restore_consultation_terminal_locks$;

alter function dashboard_private.save_registration_consultation_progress_v3_impl(
  uuid, text, text, text, integer, text, boolean, timestamptz
) owner to postgres;
revoke all on function dashboard_private.save_registration_consultation_progress_v3_impl(
  uuid, text, text, text, integer, text, boolean, timestamptz
) from public, anon, authenticated, service_role;
grant execute on function dashboard_private.save_registration_consultation_progress_v3_impl(
  uuid, text, text, text, integer, text, boolean, timestamptz
) to authenticated;

notify pgrst, 'reload schema';
commit;
