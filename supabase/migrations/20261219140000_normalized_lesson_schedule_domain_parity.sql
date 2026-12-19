-- Normalized lesson schedule domain parity:
-- 1. Persistent billingPeriods save + metadata re-tagging (save_class_billing_period_v1)
-- 2. Billing-period-aware session generation & annual month summary counts
-- 3. Empty-date manual session creation (create_class_lesson_session_v1)
-- 4. Atomic exception + linked makeup pair save/move/unlink (save_class_lesson_makeup_pair_v1)
--
-- No tables, columns, RLS policies, notification paths, or existing public signatures change.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';
set local search_path = '';

-- Verify exact predecessor function bodies and ownership before replacing.
do $predecessor$
begin
  if not exists (
    select 1
    from pg_proc
    where oid = 'dashboard_private.begin_class_lesson_input_scope_v1(uuid,uuid,text,regclass,text,jsonb)'::regprocedure
      and proowner = 'postgres'::regrole
      and proacl::text = '{postgres=X/postgres}'
      and encode(sha256(convert_to(prosrc, 'UTF8')), 'hex') = 'cbba5491d3001ae653bc2155798cc28efd6c93ed2db8859eb0ce48c9077cdf58'
  ) then
    raise exception 'begin_class_lesson_input_scope_drift' using errcode = '55000';
  end if;

  if not exists (
    select 1
    from pg_proc
    where oid = 'public.generate_class_lesson_sessions_v1(uuid,bigint,date,date,uuid,text)'::regprocedure
      and proowner = 'postgres'::regrole
      and encode(sha256(convert_to(prosrc, 'UTF8')), 'hex') = 'e6c942d90af10c646a0c4061034c668ec1b864ad0a060c3149d3d80088f6235f'
  ) then
    raise exception 'generate_class_lesson_sessions_drift' using errcode = '55000';
  end if;

  if not exists (
    select 1
    from pg_proc
    where oid = 'public.get_class_schedule_month_summary_v1(uuid,integer)'::regprocedure
      and proowner = 'postgres'::regrole
      and proacl::text = '{postgres=X/postgres,authenticated=X/postgres}'
      and encode(sha256(convert_to(prosrc, 'UTF8')), 'hex') = '1941b4e54198b02895a05d2567ce2705644ecdc4412d785060573c0d64d8ea6e'
  ) then
    raise exception 'get_class_schedule_month_summary_drift' using errcode = '55000';
  end if;
end
$predecessor$;

-- Helper: derive canonical YYYY-MM key owned by a billingPeriods entry.
-- Supports both canonical period:YYYY-MM IDs and legacy IDs with month/label/startDate/endDate.
create or replace function dashboard_private.billing_period_owned_month_key_v1(p_period jsonb)
returns text
language plpgsql
immutable
set search_path = ''
as $f$
declare
  v_id text;
  v_start_text text;
  v_end_text text;
  v_start date;
  v_end date;
  v_month integer;
  v_label_match text[];
  v_year integer;
  v_occ text;
begin
  if jsonb_typeof(p_period) is distinct from 'object' then
    return null;
  end if;

  v_id := coalesce(p_period->>'id', '');
  if v_id ~ '^period:[1-9][0-9]{3}-(0[1-9]|1[0-2])$' then
    return substring(v_id from 8);
  end if;

  v_start_text := coalesce(nullif(p_period->>'startDate', ''), nullif(p_period->>'start_date', ''));
  v_end_text := coalesce(nullif(p_period->>'endDate', ''), nullif(p_period->>'end_date', ''));
  if v_start_text is null or v_end_text is null
    or v_start_text !~ '^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$'
    or v_end_text !~ '^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$'
  then
    return null;
  end if;

  v_start := v_start_text::date;
  v_end := v_end_text::date;
  if to_char(v_start, 'YYYY-MM-DD') <> v_start_text
    or to_char(v_end, 'YYYY-MM-DD') <> v_end_text
    or v_start > v_end
  then
    return null;
  end if;

  if jsonb_typeof(p_period->'month') = 'number' and (p_period->>'month') ~ '^[0-9]+$' then
    v_month := (p_period->>'month')::integer;
  elsif jsonb_typeof(p_period->'month') = 'string' and (p_period->>'month') ~ '^[0-9]+$' then
    v_month := (p_period->>'month')::integer;
  else
    v_label_match := regexp_match(coalesce(p_period->>'label', ''), '^([1-9]|1[0-2])\s*월$');
    if v_label_match is not null then
      v_month := v_label_match[1]::integer;
    end if;
  end if;

  if v_month is null or v_month < 1 or v_month > 12 then
    return null;
  end if;

  v_year := extract(year from v_end)::integer;
  if extract(year from v_start)::integer <> extract(year from v_end)::integer then
    v_year := extract(year from v_start)::integer
      + case when v_month < extract(month from v_start)::integer then 1 else 0 end;
    v_occ := lpad(v_year::text, 4, '0') || '-' || lpad(v_month::text, 2, '0');
    if v_occ < to_char(v_start, 'YYYY-MM') or v_occ > to_char(v_end, 'YYYY-MM') then
      v_year := extract(year from v_end)::integer;
    end if;
  end if;

  return lpad(v_year::text, 4, '0') || '-' || lpad(v_month::text, 2, '0');
exception
  when invalid_datetime_format or datetime_field_overflow or invalid_text_representation then
    return null;
end;
$f$;

-- Helper: resolve legacy_billing_id/label/color for a session date from saved billingPeriods,
-- falling back to the standard calendar-month tag.
create or replace function dashboard_private.resolve_class_billing_period_for_date_v1(
  p_schedule_plan jsonb,
  p_session_date date
)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $f$
declare
  v_match jsonb;
  v_start_text text;
  v_end_text text;
  v_start date;
  v_end date;
  v_entry jsonb;
  v_best_len integer := null;
  v_best_id text := null;
  v_len integer;
  v_id text;
  v_label text;
  v_color text;
begin
  if p_session_date is null then
    return jsonb_build_object('id', '', 'label', '', 'color', '#3182f6');
  end if;

  if jsonb_typeof(p_schedule_plan->'billingPeriods') = 'array' then
    for v_entry in select value from jsonb_array_elements(p_schedule_plan->'billingPeriods') loop
      if jsonb_typeof(v_entry) is distinct from 'object' then
        continue;
      end if;
      v_start_text := coalesce(nullif(v_entry->>'startDate', ''), nullif(v_entry->>'start_date', ''));
      v_end_text := coalesce(nullif(v_entry->>'endDate', ''), nullif(v_entry->>'end_date', ''));
      if v_start_text is null or v_end_text is null
        or v_start_text !~ '^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$'
        or v_end_text !~ '^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$'
      then
        continue;
      end if;
      begin
        v_start := v_start_text::date;
        v_end := v_end_text::date;
      exception
        when invalid_datetime_format or datetime_field_overflow then
          continue;
      end;
      if to_char(v_start, 'YYYY-MM-DD') <> v_start_text
        or to_char(v_end, 'YYYY-MM-DD') <> v_end_text
        or v_start > v_end
        or (v_end - v_start) > 62
        or p_session_date < v_start
        or p_session_date > v_end
      then
        continue;
      end if;
      v_len := v_end - v_start;
      v_id := coalesce(nullif(btrim(v_entry->>'id'), ''), 'period:' || to_char(p_session_date, 'YYYY-MM'));
      if v_best_len is null or v_len < v_best_len or (v_len = v_best_len and v_id < v_best_id) then
        v_best_len := v_len;
        v_best_id := v_id;
        v_label := coalesce(nullif(btrim(v_entry->>'label'), ''), to_char(p_session_date, 'YYYY"년" FMMonth "월"'));
        v_color := coalesce(nullif(btrim(v_entry->>'color'), ''), '#3182f6');
        v_match := jsonb_build_object('id', v_id, 'label', v_label, 'color', v_color);
      end if;
    end loop;
  end if;

  if v_match is not null then
    return v_match;
  end if;

  return jsonb_build_object(
    'id', 'period:' || to_char(p_session_date, 'YYYY-MM'),
    'label', to_char(p_session_date, 'YYYY"년" FMMonth "월"'),
    'color', '#3182f6'
  );
end;
$f$;

-- Extend private input scope whitelist with the three new normalized RPC operations.
create or replace function dashboard_private.begin_class_lesson_input_scope_v1(
  p_class_id uuid,
  p_request_key uuid,
  p_operation text,
  p_relation regclass,
  p_write_operation text,
  p_expected_rows jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $f$
declare actor uuid; oldref jsonb; currentref jsonb;
begin
 actor:=dashboard_private.assert_continuous_class_schedule_actor_v1(false);
 perform dashboard_private.lock_timetable_operating_resources_v1();
 if pg_trigger_depth()<>0 or p_class_id is null or p_request_key is null or p_operation is null or p_relation is null or p_write_operation is null
 or p_operation not in(
  'update_class_operational_v1',
  'generate_class_lesson_sessions_v1',
  'save_class_lesson_session_v1',
  'close_class_atomic_v1',
  'save_class_billing_period_v1',
  'create_class_lesson_session_v1',
  'save_class_lesson_makeup_pair_v1'
 )
 or (p_operation='close_class_atomic_v1' and (p_relation<>'public.classes'::regclass or p_write_operation<>'UPDATE'))
 or (p_operation='save_class_billing_period_v1' and (p_relation<>'public.classes'::regclass or p_write_operation<>'UPDATE'))
 or (p_operation='create_class_lesson_session_v1' and (
  (p_relation='public.classes'::regclass and p_write_operation<>'UPDATE')
  or (p_relation='public.class_lesson_sessions'::regclass and p_write_operation<>'INSERT')
 ))
 or p_relation not in('public.classes'::regclass,'public.class_lesson_sessions'::regclass)
 or p_write_operation not in('INSERT','UPDATE')
 or (p_relation='public.classes'::regclass and p_write_operation<>'UPDATE')
 or jsonb_typeof(p_expected_rows) is distinct from 'object' then
  raise exception using errcode='42501',message='class_lesson_input_scope_invalid';
 end if;
 -- Finish the preceding strict segment before opening this input scope.
 -- Its immutable baseline must never include the newly accepted input. Queued
 -- constraint events see no baseline, or a subsequent strict segment's own one.
 if exists(select 1 from dashboard_private.class_lesson_input_scopes where transaction_id=txid_current()) then
  raise exception using errcode='42501',message='class_lesson_input_scope_invalid';
 end if;
 select reference into oldref from dashboard_private.timetable_operating_write_baselines where transaction_id=txid_current();
 if oldref is not null then
  currentref:=dashboard_private.validate_timetable_operating_reference_v1();
  if oldref->>'shadowFingerprint' is distinct from currentref->>'shadowFingerprint' then
   update public.timetable_invalidation_signals set change_sequence=change_sequence+1,updated_at=clock_timestamp() where id='operating';
  end if;
  delete from dashboard_private.timetable_operating_write_baselines where transaction_id=txid_current();
 end if;
 insert into dashboard_private.class_lesson_input_scopes(transaction_id,actor_id,api_role,class_id,request_key,operation,relation_id,write_operation,expected_rows)
 values(txid_current(),actor,coalesce(current_setting('role',true),'none'),p_class_id,p_request_key,p_operation,p_relation,p_write_operation,p_expected_rows);
end $f$;

-- Update generate_class_lesson_sessions_v1 to tag generated rows from saved billingPeriods when present.
create or replace function public.generate_class_lesson_sessions_v1(
  p_class_id uuid,
  p_expected_schedule_revision bigint,
  p_date_from date,
  p_date_to date,
  p_request_key uuid,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $f$
declare v_class public.classes; v_hash text; v_replay jsonb; v_actor uuid; v_response jsonb;
 rows_to_insert jsonb; expected jsonb; session_ids uuid[];
begin
 perform dashboard_private.lock_timetable_operating_resources_v1();
 v_hash:=dashboard_private.continuous_class_schedule_hash_v1(jsonb_build_object('classId',p_class_id,'revision',p_expected_schedule_revision,'dateFrom',p_date_from,'dateTo',p_date_to,'reason',p_reason));
 v_replay:=dashboard_private.continuous_class_schedule_request_replay_v1('generate_class_lesson_sessions_v1',p_request_key,v_hash);
 if v_replay is not null then return v_replay;end if;
 v_class:=dashboard_private.require_continuous_class_schedule_mutation_v1(p_class_id,true,true,false,p_reason);
 if v_class.schedule_revision<>p_expected_schedule_revision then raise exception using errcode='P0001',message='class_schedule_stale';end if;
 if p_date_from is null or p_date_to is null or p_date_from>p_date_to or p_date_to-p_date_from>366 then raise exception using errcode='22023',message='class_schedule_validation';end if;
 perform dashboard_private.with_continuous_class_schedule_audit_context_v1(p_class_id,p_request_key,'generate_class_lesson_sessions_v1',p_reason);
 v_actor:=dashboard_private.assert_continuous_class_schedule_actor_v1(false);
 -- Allocate exact IDs first, preserving the existing generation/deduplication
 -- query. No inserted row can fall outside the private statement target set.
 select coalesce(jsonb_agg(to_jsonb(s) order by (s).session_date,(s).start_time,(s).session_key),'[]'::jsonb) into rows_to_insert
 from (
  select jsonb_populate_record(null::public.class_lesson_sessions,jsonb_build_object(
   'id',gen_random_uuid(),'class_id',p_class_id,'session_key',candidate.session_key,
   'source_schedule_slot_id',candidate.source_schedule_slot_id,'session_date',candidate.session_date,'schedule_state','active',
   'start_time',candidate.start_time,'end_time',candidate.end_time,'teacher_catalog_id',candidate.teacher_catalog_id,
   'teacher_name_snapshot',candidate.teacher_name_snapshot,'classroom_catalog_id',candidate.classroom_catalog_id,
   'classroom_name_snapshot',candidate.classroom_name_snapshot,'origin','default','makeup_of_session_id',null,
   'legacy_billing_id',bp.meta->>'id',
   'legacy_billing_label',bp.meta->>'label',
   'legacy_billing_color',bp.meta->>'color',
   'memo','','public_note','','teacher_note','','revision',0,'created_by',v_actor,'updated_by',v_actor)) s
  from dashboard_private.continuous_class_schedule_generation_candidates_v1(p_class_id,p_date_from,p_date_to) candidate
  cross join lateral (
   select dashboard_private.resolve_class_billing_period_for_date_v1(v_class.schedule_plan,candidate.session_date) as meta
  ) bp
  where not candidate.existing
 ) candidate_rows;
 select coalesce(jsonb_object_agg(s.id::text,jsonb_build_object('before',null,'after',to_jsonb(s)-'created_at'-'updated_at')),'{}'::jsonb),
  coalesce(array_agg(s.id),'{}'::uuid[]) into expected,session_ids
 from jsonb_populate_recordset(null::public.class_lesson_sessions,rows_to_insert) s;
 perform dashboard_private.begin_class_lesson_input_scope_v1(p_class_id,p_request_key,'generate_class_lesson_sessions_v1','public.class_lesson_sessions'::regclass,'INSERT',expected);
 insert into public.class_lesson_sessions(id,class_id,session_key,source_schedule_slot_id,session_date,schedule_state,start_time,end_time,
  teacher_catalog_id,teacher_name_snapshot,classroom_catalog_id,classroom_name_snapshot,origin,legacy_billing_id,legacy_billing_label,
  legacy_billing_color,created_by,updated_by)
 select s.id,s.class_id,s.session_key,s.source_schedule_slot_id,s.session_date,s.schedule_state,s.start_time,s.end_time,
  s.teacher_catalog_id,s.teacher_name_snapshot,s.classroom_catalog_id,s.classroom_name_snapshot,s.origin,s.legacy_billing_id,s.legacy_billing_label,
  s.legacy_billing_color,s.created_by,s.updated_by
 from jsonb_populate_recordset(null::public.class_lesson_sessions,rows_to_insert) s;
 perform dashboard_private.end_class_lesson_input_scope_v1();
 if cardinality(session_ids)>0 then
  perform dashboard_private.project_class_lesson_input_sessions_v1(p_class_id,session_ids,p_request_key,'generate_class_lesson_sessions_v1');
  update public.timetable_invalidation_signals set change_sequence=change_sequence+1,updated_at=clock_timestamp() where id='operating';
 end if;
 select jsonb_build_object('generatedCount',count(*),'scheduleRevision',v_class.schedule_revision) into v_response
 from public.class_lesson_sessions where class_id=p_class_id and session_date between p_date_from and p_date_to;
 return dashboard_private.record_continuous_class_schedule_receipt_v1('generate_class_lesson_sessions_v1',p_request_key,v_hash,v_response);
end $f$;

-- Update get_class_schedule_month_summary_v1 to count active/makeup sessions per authoritative
-- billing period ownership (preventing cross-month and cross-year double-counting).
create or replace function public.get_class_schedule_month_summary_v1(p_class_id uuid, p_year integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_class public.classes%rowtype;
  v_entry jsonb;
  v_entry_key text;
  v_entry_year text;
  v_start_text text;
  v_end_text text;
  v_start date;
  v_end date;
  v_period_keys text[] := '{}'::text[];
  v_period_starts date[] := '{}'::date[];
  v_period_ends date[] := '{}'::date[];
  v_from date;
  v_to date;
  v_months jsonb;
begin
  -- Keep the final get_class_schedule_v1 actor boundary, before existence checks.
  if public.current_dashboard_role() = 'teacher' then
    if not exists (
      select 1 from public.profiles p join auth.users u on u.id = p.id
      where p.id = auth.uid() and p.role = 'teacher' and u.deleted_at is null
        and (u.banned_until is null or u.banned_until <= now())
    ) then
      raise exception 'operational_common_read_forbidden' using errcode = '42501';
    end if;
  else
    perform dashboard_private.assert_continuous_class_schedule_actor_v1(false);
  end if;
  if p_year is null or p_year < 1 or p_year > 9998 then
    raise exception 'class_schedule_validation' using errcode = '22023';
  end if;
  select * into v_class from public.classes where id = p_class_id;
  if not found then raise exception 'class_schedule_not_found' using errcode = 'P0002'; end if;
  if public.continuous_class_schedule_runtime_version() <> 1 or v_class.schedule_storage_mode <> 'normalized' then
    return pg_catalog.jsonb_build_object('classId', p_class_id, 'year', p_year, 'authoritativeSource', 'legacy', 'months', '[]'::jsonb);
  end if;

  v_entry_year := lpad(p_year::text, 4, '0');
  v_from := pg_catalog.make_date(p_year, 1, 1);
  v_to := pg_catalog.make_date(p_year, 12, 31);

  if jsonb_typeof(v_class.schedule_plan->'billingPeriods') = 'array' then
    for v_entry in select value from jsonb_array_elements(v_class.schedule_plan->'billingPeriods') loop
      v_entry_key := dashboard_private.billing_period_owned_month_key_v1(v_entry);
      if v_entry_key is null then
        continue;
      end if;
      v_start_text := coalesce(nullif(v_entry->>'startDate', ''), nullif(v_entry->>'start_date', ''));
      v_end_text := coalesce(nullif(v_entry->>'endDate', ''), nullif(v_entry->>'end_date', ''));
      if v_start_text is null or v_end_text is null
        or v_start_text !~ '^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$'
        or v_end_text !~ '^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$'
      then
        continue;
      end if;
      begin
        v_start := v_start_text::date;
        v_end := v_end_text::date;
      exception
        when invalid_datetime_format or datetime_field_overflow then
          continue;
      end;
      if to_char(v_start, 'YYYY-MM-DD') <> v_start_text
        or to_char(v_end, 'YYYY-MM-DD') <> v_end_text
        or v_start > v_end
        or (v_end - v_start) > 62
      then
        continue;
      end if;
      v_period_keys := array_append(v_period_keys, v_entry_key);
      v_period_starts := array_append(v_period_starts, v_start);
      v_period_ends := array_append(v_period_ends, v_end);
      if left(v_entry_key, 4) = v_entry_year then
        if v_start < v_from then v_from := v_start; end if;
        if v_end > v_to then v_to := v_end; end if;
      end if;
    end loop;
  end if;

  with valid_periods as (
    select
      p.month_key,
      p.date_from,
      p.date_to,
      (p.date_to - p.date_from) as span_days
    from unnest(v_period_keys, v_period_starts, v_period_ends) as p(month_key, date_from, date_to)
  ),
  owned_sessions as (
    select
      coalesce(
        (
          select vp.month_key
          from valid_periods vp
          where s.session_date >= vp.date_from
            and s.session_date <= vp.date_to
          order by vp.span_days asc, vp.month_key asc
          limit 1
        ),
        pg_catalog.to_char(s.session_date, 'YYYY-MM')
      ) as owner_month_key
    from public.class_lesson_sessions s
    where s.class_id = p_class_id
      and s.session_date >= v_from
      and s.session_date <= v_to
      and s.schedule_state in ('active', 'makeup')
  ),
  month_counts as (
    select
      substring(os.owner_month_key from 6 for 2)::integer as month,
      pg_catalog.count(*) as total
    from owned_sessions os
    where left(os.owner_month_key, 4) = v_entry_year
    group by substring(os.owner_month_key from 6 for 2)::integer
  )
  select pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_object(
      'month', m.month,
      'count', coalesce(mc.total, 0)
    )
    order by m.month
  )
  into v_months
  from pg_catalog.generate_series(1, 12) as m(month)
  left join month_counts mc using (month);

  return pg_catalog.jsonb_build_object(
    'classId', p_class_id,
    'year', p_year,
    'authoritativeSource', 'normalized',
    'months', v_months
  );
end;
$$;

-- New RPC 1: persist a normalized class billing period (cross-month startDate/endDate)
-- and re-tag affected class_lesson_sessions rows (metadata-only; does not touch schedule slots/times).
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
    'reason', p_reason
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

-- New RPC 2: create a manual lesson session on any date (including empty dates).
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

-- New RPC 3: atomically mark source session as exception and create/move/unlink its linked makeup session.
create or replace function public.save_class_lesson_makeup_pair_v1(
  p_source_session_id uuid,
  p_expected_source_revision bigint,
  p_makeup_date date,
  p_makeup_start_time time without time zone,
  p_makeup_end_time time without time zone,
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
  v_source public.class_lesson_sessions;
  v_next_source public.class_lesson_sessions;
  v_existing_makeup public.class_lesson_sessions;
  v_next_makeup public.class_lesson_sessions;
  v_has_existing_makeup boolean := false;
  v_makeup_id uuid := null;
  v_class public.classes;
  v_hash text;
  v_replay jsonb;
  v_actor uuid;
  v_teacher text;
  v_room text;
  v_bp jsonb;
  v_project_ids uuid[];
  v_source_json jsonb;
  v_makeup_json jsonb := null;
  v_response jsonb;
begin
  perform dashboard_private.assert_continuous_class_schedule_actor_v1(false);
  perform dashboard_private.lock_timetable_operating_resources_v1();
  select * into v_source from public.class_lesson_sessions where id = p_source_session_id;
  if not found then
    raise exception using errcode = 'P0002', message = 'class_schedule_not_found';
  end if;

  v_hash := dashboard_private.continuous_class_schedule_hash_v1(jsonb_build_object(
    'sourceSessionId', p_source_session_id,
    'expectedSourceRevision', p_expected_source_revision,
    'makeupDate', p_makeup_date,
    'makeupStartTime', p_makeup_start_time,
    'makeupEndTime', p_makeup_end_time,
    'teacherCatalogId', p_teacher_catalog_id,
    'classroomCatalogId', p_classroom_catalog_id,
    'memo', p_memo,
    'publicNote', p_public_note,
    'teacherNote', p_teacher_note,
    'reason', p_reason
  ));
  v_replay := dashboard_private.continuous_class_schedule_request_replay_v1('save_class_lesson_makeup_pair_v1', p_request_key, v_hash);
  if v_replay is not null then
    return v_replay;
  end if;

  v_class := dashboard_private.require_continuous_class_schedule_mutation_v1(v_source.class_id, true, true, true, p_reason);
  select * into v_source from public.class_lesson_sessions where id = p_source_session_id for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'class_schedule_not_found';
  end if;
  if v_source.revision <> p_expected_source_revision then
    raise exception using errcode = 'P0001', message = 'class_schedule_stale';
  end if;

  if v_source.makeup_of_session_id is not null or v_source.schedule_state = 'makeup' then
    raise exception using errcode = '22023', message = 'class_schedule_validation';
  end if;

  if p_makeup_date is not null then
    if p_makeup_date = v_source.session_date
      or (p_makeup_start_time is null) <> (p_makeup_end_time is null)
      or (p_makeup_start_time is not null and p_makeup_start_time >= p_makeup_end_time)
    then
      raise exception using errcode = '22023', message = 'class_schedule_validation';
    end if;
    v_teacher := dashboard_private.resolve_continuous_schedule_catalog_name_v1('teacher', p_teacher_catalog_id, v_class.subject);
    v_room := dashboard_private.resolve_continuous_schedule_catalog_name_v1('classroom', p_classroom_catalog_id, v_class.subject);
    v_bp := dashboard_private.resolve_class_billing_period_for_date_v1(v_class.schedule_plan, p_makeup_date);
  end if;

  select * into v_existing_makeup
  from public.class_lesson_sessions
  where class_id = v_source.class_id
    and makeup_of_session_id = v_source.id
  order by created_at desc, id desc
  limit 1
  for update;
  v_has_existing_makeup := found;

  perform dashboard_private.with_continuous_class_schedule_audit_context_v1(v_class.id, p_request_key, 'save_class_lesson_makeup_pair_v1', p_reason);
  v_actor := dashboard_private.assert_continuous_class_schedule_actor_v1(false);

  -- Statement 1: mark source session as exception.
  v_next_source := v_source;
  v_next_source.schedule_state := 'exception';
  v_next_source.revision := v_source.revision + 1;
  v_next_source.updated_by := v_actor;

  perform dashboard_private.begin_class_lesson_input_scope_v1(
    v_class.id,
    p_request_key,
    'save_class_lesson_makeup_pair_v1',
    'public.class_lesson_sessions'::regclass,
    'UPDATE',
    jsonb_build_object(
      v_source.id::text,
      jsonb_build_object('before', to_jsonb(v_source) - 'updated_at', 'after', to_jsonb(v_next_source) - 'updated_at')
    )
  );
  update public.class_lesson_sessions
  set schedule_state = v_next_source.schedule_state,
      revision = v_next_source.revision,
      updated_by = v_next_source.updated_by
  where id = v_source.id;
  perform dashboard_private.end_class_lesson_input_scope_v1();

  -- Statement 2: create, move, or unlink (skip) the linked makeup session.
  if p_makeup_date is not null then
    if v_has_existing_makeup then
      v_makeup_id := v_existing_makeup.id;
      v_next_makeup := v_existing_makeup;
      v_next_makeup.session_date := p_makeup_date;
      v_next_makeup.schedule_state := 'makeup';
      v_next_makeup.start_time := p_makeup_start_time;
      v_next_makeup.end_time := p_makeup_end_time;
      v_next_makeup.teacher_catalog_id := p_teacher_catalog_id;
      v_next_makeup.teacher_name_snapshot := v_teacher;
      v_next_makeup.classroom_catalog_id := p_classroom_catalog_id;
      v_next_makeup.classroom_name_snapshot := v_room;
      v_next_makeup.legacy_billing_id := v_bp->>'id';
      v_next_makeup.legacy_billing_label := v_bp->>'label';
      v_next_makeup.legacy_billing_color := v_bp->>'color';
      v_next_makeup.memo := coalesce(p_memo, '');
      v_next_makeup.public_note := coalesce(p_public_note, '');
      v_next_makeup.teacher_note := coalesce(p_teacher_note, '');
      v_next_makeup.revision := v_existing_makeup.revision + 1;
      v_next_makeup.updated_by := v_actor;

      perform dashboard_private.begin_class_lesson_input_scope_v1(
        v_class.id,
        p_request_key,
        'save_class_lesson_makeup_pair_v1',
        'public.class_lesson_sessions'::regclass,
        'UPDATE',
        jsonb_build_object(
          v_makeup_id::text,
          jsonb_build_object('before', to_jsonb(v_existing_makeup) - 'updated_at', 'after', to_jsonb(v_next_makeup) - 'updated_at')
        )
      );
      update public.class_lesson_sessions
      set session_date = v_next_makeup.session_date,
          schedule_state = v_next_makeup.schedule_state,
          start_time = v_next_makeup.start_time,
          end_time = v_next_makeup.end_time,
          teacher_catalog_id = v_next_makeup.teacher_catalog_id,
          teacher_name_snapshot = v_next_makeup.teacher_name_snapshot,
          classroom_catalog_id = v_next_makeup.classroom_catalog_id,
          classroom_name_snapshot = v_next_makeup.classroom_name_snapshot,
          legacy_billing_id = v_next_makeup.legacy_billing_id,
          legacy_billing_label = v_next_makeup.legacy_billing_label,
          legacy_billing_color = v_next_makeup.legacy_billing_color,
          memo = v_next_makeup.memo,
          public_note = v_next_makeup.public_note,
          teacher_note = v_next_makeup.teacher_note,
          revision = v_next_makeup.revision,
          updated_by = v_next_makeup.updated_by
      where id = v_makeup_id;
      perform dashboard_private.end_class_lesson_input_scope_v1();
    else
      v_makeup_id := gen_random_uuid();
      v_next_makeup := jsonb_populate_record(null::public.class_lesson_sessions, jsonb_build_object(
        'id', v_makeup_id,
        'class_id', v_class.id,
        'session_key', 'makeup-' || v_makeup_id::text,
        'source_schedule_slot_id', null,
        'session_date', p_makeup_date,
        'schedule_state', 'makeup',
        'start_time', p_makeup_start_time,
        'end_time', p_makeup_end_time,
        'teacher_catalog_id', p_teacher_catalog_id,
        'teacher_name_snapshot', v_teacher,
        'classroom_catalog_id', p_classroom_catalog_id,
        'classroom_name_snapshot', v_room,
        'origin', 'manual',
        'makeup_of_session_id', v_source.id,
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
        v_class.id,
        p_request_key,
        'save_class_lesson_makeup_pair_v1',
        'public.class_lesson_sessions'::regclass,
        'INSERT',
        jsonb_build_object(
          v_makeup_id::text,
          jsonb_build_object('before', null, 'after', to_jsonb(v_next_makeup) - 'created_at' - 'updated_at')
        )
      );
      insert into public.class_lesson_sessions(
        id, class_id, session_key, source_schedule_slot_id, session_date, schedule_state,
        start_time, end_time, teacher_catalog_id, teacher_name_snapshot,
        classroom_catalog_id, classroom_name_snapshot, origin, makeup_of_session_id,
        legacy_billing_id, legacy_billing_label, legacy_billing_color,
        memo, public_note, teacher_note, revision, created_by, updated_by
      ) values (
        v_next_makeup.id, v_next_makeup.class_id, v_next_makeup.session_key, null, v_next_makeup.session_date, 'makeup',
        v_next_makeup.start_time, v_next_makeup.end_time, v_next_makeup.teacher_catalog_id, v_next_makeup.teacher_name_snapshot,
        v_next_makeup.classroom_catalog_id, v_next_makeup.classroom_name_snapshot, 'manual', v_source.id,
        v_next_makeup.legacy_billing_id, v_next_makeup.legacy_billing_label, v_next_makeup.legacy_billing_color,
        v_next_makeup.memo, v_next_makeup.public_note, v_next_makeup.teacher_note, 0, v_actor, v_actor
      );
      perform dashboard_private.end_class_lesson_input_scope_v1();
    end if;
  elsif v_has_existing_makeup then
    v_makeup_id := v_existing_makeup.id;
    v_next_makeup := v_existing_makeup;
    v_next_makeup.schedule_state := 'skipped';
    v_next_makeup.revision := v_existing_makeup.revision + 1;
    v_next_makeup.updated_by := v_actor;

    perform dashboard_private.begin_class_lesson_input_scope_v1(
      v_class.id,
      p_request_key,
      'save_class_lesson_makeup_pair_v1',
      'public.class_lesson_sessions'::regclass,
      'UPDATE',
      jsonb_build_object(
        v_makeup_id::text,
        jsonb_build_object('before', to_jsonb(v_existing_makeup) - 'updated_at', 'after', to_jsonb(v_next_makeup) - 'updated_at')
      )
    );
    update public.class_lesson_sessions
    set schedule_state = v_next_makeup.schedule_state,
        revision = v_next_makeup.revision,
        updated_by = v_next_makeup.updated_by
    where id = v_makeup_id;
    perform dashboard_private.end_class_lesson_input_scope_v1();
  end if;

  v_project_ids := case when v_makeup_id is null then array[v_source.id] else array[v_source.id, v_makeup_id] end;
  perform dashboard_private.project_class_lesson_input_sessions_v1(v_class.id, v_project_ids, p_request_key, 'save_class_lesson_makeup_pair_v1');

  update public.timetable_invalidation_signals
  set change_sequence = change_sequence + 1, updated_at = clock_timestamp()
  where id = 'operating';

  select to_jsonb(s) into v_source_json from public.class_lesson_sessions s where id = v_source.id;
  if v_makeup_id is not null then
    select to_jsonb(s) into v_makeup_json from public.class_lesson_sessions s where id = v_makeup_id;
  end if;

  v_response := jsonb_build_object(
    'sourceSession', v_source_json,
    'makeupSession', v_makeup_json
  );
  return dashboard_private.record_continuous_class_schedule_receipt_v1('save_class_lesson_makeup_pair_v1', p_request_key, v_hash, v_response);
end $f$;

-- Ownership and strict ACLs.
alter function dashboard_private.billing_period_owned_month_key_v1(jsonb) owner to postgres;
alter function dashboard_private.resolve_class_billing_period_for_date_v1(jsonb, date) owner to postgres;
alter function public.save_class_billing_period_v1(uuid, bigint, integer, integer, date, date, uuid, text, text, text) owner to postgres;
alter function public.create_class_lesson_session_v1(uuid, bigint, date, text, time without time zone, time without time zone, uuid, uuid, text, text, text, uuid, text) owner to postgres;
alter function public.save_class_lesson_makeup_pair_v1(uuid, bigint, date, time without time zone, time without time zone, uuid, uuid, text, text, text, uuid, text) owner to postgres;

revoke all on function
  dashboard_private.billing_period_owned_month_key_v1(jsonb),
  dashboard_private.resolve_class_billing_period_for_date_v1(jsonb, date)
from public, anon, authenticated, service_role;

revoke all on function
  public.save_class_billing_period_v1(uuid, bigint, integer, integer, date, date, uuid, text, text, text),
  public.create_class_lesson_session_v1(uuid, bigint, date, text, time without time zone, time without time zone, uuid, uuid, text, text, text, uuid, text),
  public.save_class_lesson_makeup_pair_v1(uuid, bigint, date, time without time zone, time without time zone, uuid, uuid, text, text, text, uuid, text)
from public, anon, authenticated, service_role;

grant execute on function
  public.save_class_billing_period_v1(uuid, bigint, integer, integer, date, date, uuid, text, text, text),
  public.create_class_lesson_session_v1(uuid, bigint, date, text, time without time zone, time without time zone, uuid, uuid, text, text, text, uuid, text),
  public.save_class_lesson_makeup_pair_v1(uuid, bigint, date, time without time zone, time without time zone, uuid, uuid, text, text, text, uuid, text)
to authenticated;

commit;
