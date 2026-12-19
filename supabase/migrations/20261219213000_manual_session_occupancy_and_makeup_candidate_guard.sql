-- Enforce atomic occupied-date checking inside create_class_lesson_session_v1
-- and exclude linked makeup / non-standalone rows from generation occupancy.
--
-- Fixes two Codex P2 findings on PR #414:
-- 1. (4987447956) create_class_lesson_session_v1 serialized on
--    lock_timetable_operating_resources_v1 but did not recheck occupancy after
--    acquiring the lock, allowing two concurrent manual creates on the same
--    empty date to both insert. Rechecking after lock acquisition and after
--    idempotency replay rejects the second caller with SQLSTATE 22023 /
--    class_schedule_date_occupied while preserving idempotent retries and
--    allowing dates whose only rows are 'skipped'.
-- 2. (4987447958) 20261219102546 matched origin='manual' AND
--    source_schedule_slot_id IS NULL AND schedule_state <> 'skipped', which
--    also caught linked makeup rows (makeup_of_session_id IS NOT NULL) and
--    manually-keyed rows tested by class_lesson_input_policy_test.sql.
--    Restricting the predicate to standalone manual-create rows
--    (makeup_of_session_id IS NULL AND session_key LIKE 'manual-%') ensures
--    linked makeups and manually-keyed rows never suppress default weekly slots.
--
-- No tables, columns, RLS policies, or function signatures change.
-- Rollback: supabase/rollbacks/20261219213000_manual_session_occupancy_and_makeup_candidate_guard.sql
begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';
set local search_path = '';

-- Verify exact predecessor function bodies, ownership, SECURITY DEFINER, and ACLs.
do $predecessor$
begin
  if not exists (
    select 1
    from pg_proc
    where oid = 'dashboard_private.continuous_class_schedule_generation_candidates_v1(uuid,date,date)'::regprocedure
      and proowner = 'postgres'::regrole
      and prosecdef = true
      and proacl::text = '{postgres=X/postgres}'
      and encode(sha256(convert_to(prosrc, 'UTF8')), 'hex') = '578f0ef7496ce890ca9853992654851f5c9742a43c3c2a394162bc4d47e66fa9'
  ) then
    raise exception 'generation_candidates_drift' using errcode = '55000';
  end if;

  if not exists (
    select 1
    from pg_proc
    where oid = 'public.create_class_lesson_session_v1(uuid,bigint,date,text,time,time,uuid,uuid,text,text,text,uuid,text)'::regprocedure
      and proowner = 'postgres'::regrole
      and prosecdef = true
      and proacl::text = '{postgres=X/postgres,authenticated=X/postgres}'
      and encode(sha256(convert_to(prosrc, 'UTF8')), 'hex') = '1b1e1e84ef9db7c05534f2c81ca34bc79ca0393c682f5fce34912015abfd77cf'
  ) then
    raise exception 'create_class_lesson_session_drift' using errcode = '55000';
  end if;
end
$predecessor$;

create or replace function dashboard_private.continuous_class_schedule_generation_candidates_v1(
  p_class_id uuid,
  p_date_from date,
  p_date_to date
)
returns table(
  session_key text,
  session_date date,
  source_schedule_slot_id uuid,
  start_time time,
  end_time time,
  teacher_catalog_id uuid,
  teacher_name_snapshot text,
  classroom_catalog_id uuid,
  classroom_name_snapshot text,
  existing boolean
)
language sql
security definer
set search_path = ''
as $$
  select
    'default:' || s.id::text || ':' || d.day::text,
    d.day,
    s.id,
    s.start_time,
    s.end_time,
    s.teacher_catalog_id,
    s.teacher_name,
    s.classroom_catalog_id,
    s.classroom_name,
    exists(
      select 1
      from public.class_lesson_sessions x
      where x.class_id = p_class_id
        and (
          x.session_key = 'default:' || s.id::text || ':' || d.day::text
          or (x.session_date = d.day and x.source_schedule_slot_id = s.id)
          or (
            x.session_date = d.day
            and x.origin = 'legacy'
            and x.source_schedule_slot_id is null
          )
          or (
            x.session_date = d.day
            and x.origin = 'manual'
            and x.source_schedule_slot_id is null
            and x.makeup_of_session_id is null
            and x.session_key like 'manual-%'
            and x.schedule_state <> 'skipped'
          )
        )
    )
  from public.class_schedule_slots s
  cross join lateral (
    select generated_day::date as day
    from generate_series(
      p_date_from::timestamp,
      p_date_to::timestamp,
      interval '1 day'
    ) generated_day
  ) d
  where s.class_id = p_class_id
    and extract(dow from d.day)::smallint = s.weekday;
$$;

revoke all on function dashboard_private.continuous_class_schedule_generation_candidates_v1(uuid, date, date)
  from public, anon, authenticated, service_role;

create or replace function public.create_class_lesson_session_v1(
  p_class_id uuid,
  p_expected_schedule_revision bigint,
  p_session_date date,
  p_schedule_state text,
  p_start_time time without time zone,
  p_end_time time without time zone,
  p_teacher_catalog_id uuid,
  p_classroom_catalog_id uuid,
  p_memo text,
  p_public_note text,
  p_teacher_note text,
  p_request_key uuid,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $f$
declare
  v_class public.classes;
  v_hash text;
  v_replay jsonb;
  v_actor uuid;
  v_teacher text;
  v_room text;
  v_bp jsonb;
  v_new_id uuid;
  v_new_row public.class_lesson_sessions;
  v_response jsonb;
begin
  perform dashboard_private.assert_continuous_class_schedule_actor_v1(false);
  perform dashboard_private.lock_timetable_operating_resources_v1();
  v_hash := dashboard_private.continuous_class_schedule_hash_v1(jsonb_build_object(
    'classId', p_class_id,
    'revision', p_expected_schedule_revision,
    'date', p_session_date,
    'state', p_schedule_state,
    'start', p_start_time,
    'end', p_end_time,
    'teacher', p_teacher_catalog_id,
    'room', p_classroom_catalog_id,
    'memo', p_memo,
    'publicNote', p_public_note,
    'teacherNote', p_teacher_note,
    'reason', p_reason
  ));
  v_replay := dashboard_private.continuous_class_schedule_request_replay_v1('create_class_lesson_session_v1', p_request_key, v_hash);
  if v_replay is not null then
    return v_replay;
  end if;

  v_class := dashboard_private.require_continuous_class_schedule_mutation_v1(p_class_id, true, true, false, p_reason);
  if v_class.schedule_revision <> p_expected_schedule_revision then
    raise exception using errcode = 'P0001', message = 'class_schedule_stale';
  end if;

  if p_session_date is null
    or p_schedule_state is null
    or p_schedule_state not in ('active', 'exception', 'makeup', 'tbd', 'skipped')
    or (p_start_time is null) <> (p_end_time is null)
    or (p_start_time is not null and p_start_time >= p_end_time)
  then
    raise exception using errcode = '22023', message = 'class_schedule_validation';
  end if;

  if exists (
    select 1
    from public.class_lesson_sessions x
    where x.class_id = p_class_id
      and x.session_date = p_session_date
      and x.schedule_state <> 'skipped'
  ) then
    raise exception using errcode = '22023', message = 'class_schedule_date_occupied';
  end if;

  v_teacher := dashboard_private.resolve_continuous_schedule_catalog_name_v1('teacher', p_teacher_catalog_id, v_class.subject);
  v_room := dashboard_private.resolve_continuous_schedule_catalog_name_v1('classroom', p_classroom_catalog_id, v_class.subject);
  v_bp := dashboard_private.resolve_class_billing_period_for_date_v1(v_class.schedule_plan, p_session_date);

  perform dashboard_private.with_continuous_class_schedule_audit_context_v1(p_class_id, p_request_key, 'create_class_lesson_session_v1', p_reason);
  v_actor := dashboard_private.assert_continuous_class_schedule_actor_v1(false);

  v_new_id := gen_random_uuid();
  v_new_row := jsonb_populate_record(null::public.class_lesson_sessions, jsonb_build_object(
    'id', v_new_id,
    'class_id', p_class_id,
    'session_key', 'manual-' || v_new_id::text,
    'source_schedule_slot_id', null,
    'session_date', p_session_date,
    'schedule_state', p_schedule_state,
    'start_time', p_start_time,
    'end_time', p_end_time,
    'teacher_catalog_id', p_teacher_catalog_id,
    'teacher_name_snapshot', v_teacher,
    'classroom_catalog_id', p_classroom_catalog_id,
    'classroom_name_snapshot', v_room,
    'origin', 'manual',
    'makeup_of_session_id', null,
    'legacy_billing_id', v_bp->>'id',
    'legacy_billing_label', v_bp->>'label',
    'legacy_billing_color', v_bp->>'color',
    'memo', coalesce(p_memo, ''),
    'public_note', coalesce(p_public_note, ''),
    'teacher_note', coalesce(p_teacher_note, ''),
    'revision', 0,
    'created_by', v_actor,
    'updated_by', v_actor
  ));

  perform dashboard_private.begin_class_lesson_input_scope_v1(
    p_class_id,
    p_request_key,
    'create_class_lesson_session_v1',
    'public.class_lesson_sessions'::regclass,
    'INSERT',
    jsonb_build_object(v_new_id::text, jsonb_build_object('before', null, 'after', to_jsonb(v_new_row) - 'created_at' - 'updated_at'))
  );
  insert into public.class_lesson_sessions(
    id, class_id, session_key, source_schedule_slot_id, session_date, schedule_state,
    start_time, end_time, teacher_catalog_id, teacher_name_snapshot,
    classroom_catalog_id, classroom_name_snapshot, origin, makeup_of_session_id,
    legacy_billing_id, legacy_billing_label, legacy_billing_color,
    memo, public_note, teacher_note, revision, created_by, updated_by
  ) values (
    v_new_row.id, v_new_row.class_id, v_new_row.session_key, null, v_new_row.session_date, v_new_row.schedule_state,
    v_new_row.start_time, v_new_row.end_time, v_new_row.teacher_catalog_id, v_new_row.teacher_name_snapshot,
    v_new_row.classroom_catalog_id, v_new_row.classroom_name_snapshot, 'manual', null,
    v_new_row.legacy_billing_id, v_new_row.legacy_billing_label, v_new_row.legacy_billing_color,
    v_new_row.memo, v_new_row.public_note, v_new_row.teacher_note, 0, v_actor, v_actor
  );
  perform dashboard_private.end_class_lesson_input_scope_v1();

  perform dashboard_private.project_class_lesson_input_sessions_v1(p_class_id, array[v_new_id], p_request_key, 'create_class_lesson_session_v1');
  update public.timetable_invalidation_signals
  set change_sequence = change_sequence + 1, updated_at = clock_timestamp()
  where id = 'operating';

  select to_jsonb(s) into v_response from public.class_lesson_sessions s where id = v_new_id;
  return dashboard_private.record_continuous_class_schedule_receipt_v1('create_class_lesson_session_v1', p_request_key, v_hash, v_response);
end $f$;

revoke all on function public.create_class_lesson_session_v1(
  uuid, bigint, date, text, time, time, uuid, uuid, text, text, text, uuid, text
) from public, anon, service_role;
grant execute on function public.create_class_lesson_session_v1(
  uuid, bigint, date, text, time, time, uuid, uuid, text, text, text, uuid, text
) to authenticated;

commit;
