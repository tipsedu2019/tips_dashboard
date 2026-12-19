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
-- 3. (4987790788) save_class_billing_period_v1 left schedule_revision
--    unchanged and did not compare the previously loaded range for that month,
--    allowing a stale endpoint edit to overwrite another operator's change.
--    Adding an optional p_expected_period jsonb default null compare-and-set
--    parameter (and including it in the idempotency hash) rejects stale
--    same-month writes with P0001 / class_schedule_stale while keeping
--    idempotent retries safe.
--
-- No tables, columns, or RLS policies change. Only save_class_billing_period_v1
-- gains an optional trailing p_expected_period jsonb default null parameter
-- (old 10-arg overload dropped atomically in the same transaction).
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

  -- Accept the exact repo migration body (isolated CI) and its comment-stripped
  -- equivalent applied directly in PR #413 (live production).
  if not exists (
    select 1
    from pg_proc
    where oid = 'public.save_class_billing_period_v1(uuid,bigint,integer,integer,date,date,uuid,text,text,text)'::regprocedure
      and proowner = 'postgres'::regrole
      and prosecdef = true
      and proacl::text = '{postgres=X/postgres,authenticated=X/postgres}'
      and encode(sha256(convert_to(prosrc, 'UTF8')), 'hex') in (
        '5c38aa5ca85dfec8464ceb400fdc9a35679222bd2d94a979ee6c63c2fa0f91a5',
        'bfc3185a57bc1257e2787e2f461e35c4e6661809ca6fa93209b5e87372e1f68f'
      )
  ) then
    raise exception 'save_class_billing_period_drift' using errcode = '55000';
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

drop function public.save_class_billing_period_v1(
  uuid, bigint, integer, integer, date, date, uuid, text, text, text
);

create or replace function public.save_class_billing_period_v1(
  p_class_id uuid,
  p_expected_schedule_revision bigint,
  p_year integer,
  p_month integer,
  p_start_date date,
  p_end_date date,
  p_request_key uuid,
  p_label text default null,
  p_color text default null,
  p_reason text default null,
  p_expected_period jsonb default null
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
  v_month_key text;
  v_cal_start date;
  v_cal_end date;
  v_prev_bound date;
  v_next_bound date;
  v_old_plan jsonb;
  v_old_periods jsonb;
  v_new_periods jsonb := '[]'::jsonb;
  v_next_plan jsonb;
  v_entry jsonb;
  v_entry_key text;
  v_other_start_text text;
  v_other_end_text text;
  v_other_start date;
  v_other_end date;
  v_found_existing boolean := false;
  v_period_id text;
  v_period_label text;
  v_period_color text;
  v_saved_period jsonb;
  v_retagged_ids uuid[] := '{}'::uuid[];
  v_in_range_ids uuid[] := '{}'::uuid[];
  v_restored_ids uuid[] := '{}'::uuid[];
  v_expect_existing boolean;
  v_expected_start_text text;
  v_expected_end_text text;
  v_existing_start_text text;
  v_existing_end_text text;
  v_has_existing boolean;
  v_response jsonb;
begin
  perform dashboard_private.assert_continuous_class_schedule_actor_v1(false);
  perform dashboard_private.lock_timetable_operating_resources_v1();
  v_hash := dashboard_private.continuous_class_schedule_hash_v1(jsonb_build_object(
    'classId', p_class_id,
    'revision', p_expected_schedule_revision,
    'year', p_year,
    'month', p_month,
    'startDate', p_start_date,
    'endDate', p_end_date,
    'label', p_label,
    'color', p_color,
    'reason', p_reason,
    'expectedPeriod', p_expected_period
  ));
  v_replay := dashboard_private.continuous_class_schedule_request_replay_v1('save_class_billing_period_v1', p_request_key, v_hash);
  if v_replay is not null then
    return v_replay;
  end if;

  v_class := dashboard_private.require_continuous_class_schedule_mutation_v1(p_class_id, true, true, false, p_reason);
  if v_class.schedule_revision <> p_expected_schedule_revision then
    raise exception using errcode = 'P0001', message = 'class_schedule_stale';
  end if;

  if p_year is null or p_year < 1 or p_year > 9998
    or p_month is null or p_month < 1 or p_month > 12
    or p_start_date is null or p_end_date is null
    or not isfinite(p_start_date) or not isfinite(p_end_date)
    or p_start_date > p_end_date
    or (p_end_date - p_start_date) > 62
  then
    raise exception using errcode = '22023', message = 'class_schedule_validation';
  end if;

  if p_expected_period is not null then
    if jsonb_typeof(p_expected_period) is distinct from 'object'
      or jsonb_typeof(p_expected_period->'exists') is distinct from 'boolean'
    then
      raise exception using errcode = '22023', message = 'class_schedule_validation';
    end if;
    v_expect_existing := (p_expected_period->>'exists')::boolean;
    if v_expect_existing then
      if jsonb_typeof(p_expected_period->'startDate') is distinct from 'string'
        or jsonb_typeof(p_expected_period->'endDate') is distinct from 'string'
      then
        raise exception using errcode = '22023', message = 'class_schedule_validation';
      end if;
      v_expected_start_text := nullif(btrim(p_expected_period->>'startDate'), '');
      v_expected_end_text := nullif(btrim(p_expected_period->>'endDate'), '');
      if v_expected_start_text is null or v_expected_end_text is null then
        raise exception using errcode = '22023', message = 'class_schedule_validation';
      end if;
    end if;
  end if;

  v_cal_start := pg_catalog.make_date(p_year, p_month, 1);
  v_cal_end := (v_cal_start + interval '1 month' - interval '1 day')::date;
  v_prev_bound := case when p_year = 1 and p_month = 1 then v_cal_start else (v_cal_start - interval '1 month')::date end;
  v_next_bound := (v_cal_start + interval '2 months' - interval '1 day')::date;
  if p_start_date < v_prev_bound
    or p_end_date > v_next_bound
    or p_end_date < v_cal_start
    or p_start_date > v_cal_end
  then
    raise exception using errcode = '22023', message = 'class_schedule_validation';
  end if;

  v_month_key := lpad(p_year::text, 4, '0') || '-' || lpad(p_month::text, 2, '0');
  v_old_plan := coalesce(v_class.schedule_plan, '{}'::jsonb);
  v_old_periods := case
    when jsonb_typeof(v_old_plan->'billingPeriods') = 'array' then v_old_plan->'billingPeriods'
    else '[]'::jsonb
  end;

  if p_expected_period is not null then
    select
      coalesce(nullif(btrim(coalesce(e.value->>'startDate', '')), ''), nullif(btrim(coalesce(e.value->>'start_date', '')), '')),
      coalesce(nullif(btrim(coalesce(e.value->>'endDate', '')), ''), nullif(btrim(coalesce(e.value->>'end_date', '')), ''))
    into v_existing_start_text, v_existing_end_text
    from jsonb_array_elements(v_old_periods) with ordinality as e(value, ord)
    where jsonb_typeof(e.value) = 'object'
      and dashboard_private.billing_period_owned_month_key_v1(e.value) = v_month_key
    order by e.ord asc
    limit 1;

    v_has_existing := found;
    if v_expect_existing then
      if not v_has_existing
        or v_existing_start_text is distinct from v_expected_start_text
        or v_existing_end_text is distinct from v_expected_end_text
      then
        raise exception using errcode = 'P0001', message = 'class_schedule_stale';
      end if;
    elsif v_has_existing then
      raise exception using errcode = 'P0001', message = 'class_schedule_stale';
    end if;
  end if;

  v_period_id := 'period:' || v_month_key;
  v_period_label := coalesce(nullif(btrim(coalesce(p_label, '')), ''), p_month::text || '월');
  v_period_color := coalesce(nullif(btrim(coalesce(p_color, '')), ''), '#3182f6');

  for v_entry in select value from jsonb_array_elements(v_old_periods) loop
    if jsonb_typeof(v_entry) is distinct from 'object' then
      v_new_periods := v_new_periods || jsonb_build_array(v_entry);
      continue;
    end if;

    v_entry_key := dashboard_private.billing_period_owned_month_key_v1(v_entry);
    if v_entry_key = v_month_key then
      if not v_found_existing then
        v_found_existing := true;
        v_period_id := coalesce(nullif(btrim(coalesce(v_entry->>'id', '')), ''), v_period_id);
        v_period_label := coalesce(
          nullif(btrim(coalesce(p_label, '')), ''),
          nullif(btrim(coalesce(v_entry->>'label', '')), ''),
          v_period_label
        );
        v_period_color := coalesce(
          nullif(btrim(coalesce(p_color, '')), ''),
          nullif(btrim(coalesce(v_entry->>'color', '')), ''),
          v_period_color
        );
        v_saved_period := (v_entry - 'start_date' - 'end_date') || jsonb_build_object(
          'id', v_period_id,
          'month', p_month,
          'label', v_period_label,
          'color', v_period_color,
          'startDate', to_char(p_start_date, 'YYYY-MM-DD'),
          'endDate', to_char(p_end_date, 'YYYY-MM-DD')
        );
        v_new_periods := v_new_periods || jsonb_build_array(v_saved_period);
      end if;
      continue;
    end if;

    -- Reject overlap with any other valid saved period.
    v_other_start_text := coalesce(nullif(v_entry->>'startDate', ''), nullif(v_entry->>'start_date', ''));
    v_other_end_text := coalesce(nullif(v_entry->>'endDate', ''), nullif(v_entry->>'end_date', ''));
    if v_other_start_text ~ '^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$'
      and v_other_end_text ~ '^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$'
    then
      begin
        v_other_start := v_other_start_text::date;
        v_other_end := v_other_end_text::date;
        if to_char(v_other_start, 'YYYY-MM-DD') = v_other_start_text
          and to_char(v_other_end, 'YYYY-MM-DD') = v_other_end_text
          and v_other_start <= v_other_end
          and v_other_start <= p_end_date
          and v_other_end >= p_start_date
        then
          raise exception using errcode = '22023', message = 'class_schedule_billing_period_overlap';
        end if;
      exception
        when invalid_datetime_format or datetime_field_overflow then
          null;
      end;
    end if;

    v_new_periods := v_new_periods || jsonb_build_array(v_entry);
  end loop;

  if not v_found_existing then
    v_saved_period := jsonb_build_object(
      'id', v_period_id,
      'month', p_month,
      'label', v_period_label,
      'color', v_period_color,
      'startDate', to_char(p_start_date, 'YYYY-MM-DD'),
      'endDate', to_char(p_end_date, 'YYYY-MM-DD')
    );
    v_new_periods := v_new_periods || jsonb_build_array(v_saved_period);
  end if;

  v_next_plan := jsonb_set(v_old_plan, '{billingPeriods}', v_new_periods, true);

  perform dashboard_private.with_continuous_class_schedule_audit_context_v1(p_class_id, p_request_key, 'save_class_billing_period_v1', p_reason);
  v_actor := dashboard_private.assert_continuous_class_schedule_actor_v1(false);

  perform dashboard_private.write_class_lesson_plan_input_v1(p_class_id, v_old_plan, v_next_plan, p_request_key, 'save_class_billing_period_v1');

  -- Metadata-only update: does NOT touch any column in timetable_operating_before/after triggers,
  -- so no class_lesson_input_scope is opened around this statement.
  with updated_in_range as (
    update public.class_lesson_sessions s
    set legacy_billing_id = v_period_id,
        legacy_billing_label = v_period_label,
        legacy_billing_color = v_period_color,
        revision = s.revision + 1,
        updated_by = v_actor
    where s.class_id = p_class_id
      and s.session_date between p_start_date and p_end_date
      and (
        s.legacy_billing_id is distinct from v_period_id
        or s.legacy_billing_label is distinct from v_period_label
        or s.legacy_billing_color is distinct from v_period_color
      )
    returning s.id
  )
  select coalesce(array_agg(id), '{}'::uuid[]) into v_in_range_ids from updated_in_range;

  with updated_outside as (
    update public.class_lesson_sessions s
    set legacy_billing_id = bp.meta->>'id',
        legacy_billing_label = bp.meta->>'label',
        legacy_billing_color = bp.meta->>'color',
        revision = s.revision + 1,
        updated_by = v_actor
    from (
      select s2.id, dashboard_private.resolve_class_billing_period_for_date_v1(v_next_plan, s2.session_date) as meta
      from public.class_lesson_sessions s2
      where s2.class_id = p_class_id
        and s2.legacy_billing_id = v_period_id
        and (s2.session_date < p_start_date or s2.session_date > p_end_date)
    ) bp
    where s.id = bp.id
      and (
        s.legacy_billing_id is distinct from bp.meta->>'id'
        or s.legacy_billing_label is distinct from bp.meta->>'label'
        or s.legacy_billing_color is distinct from bp.meta->>'color'
      )
    returning s.id
  )
  select coalesce(array_agg(id), '{}'::uuid[]) into v_restored_ids from updated_outside;

  v_retagged_ids := v_in_range_ids || v_restored_ids;

  if cardinality(v_retagged_ids) > 0 then
    perform dashboard_private.project_class_lesson_input_sessions_v1(p_class_id, v_retagged_ids, p_request_key, 'save_class_billing_period_v1');
  end if;

  if v_next_plan is distinct from v_old_plan or cardinality(v_retagged_ids) > 0 then
    update public.timetable_invalidation_signals
    set change_sequence = change_sequence + 1, updated_at = clock_timestamp()
    where id = 'operating';
  end if;

  v_response := jsonb_build_object(
    'classId', p_class_id,
    'scheduleRevision', v_class.schedule_revision,
    'billingPeriod', v_saved_period,
    'retaggedCount', cardinality(v_retagged_ids)
  );
  return dashboard_private.record_continuous_class_schedule_receipt_v1('save_class_billing_period_v1', p_request_key, v_hash, v_response);
end $f$;

revoke all on function public.save_class_billing_period_v1(
  uuid, bigint, integer, integer, date, date, uuid, text, text, text, jsonb
) from public, anon, service_role;
grant execute on function public.save_class_billing_period_v1(
  uuid, bigint, integer, integer, date, date, uuid, text, text, text, jsonb
) to authenticated;

commit;
