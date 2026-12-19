-- Rollback for 20261219140000_normalized_lesson_schedule_domain_parity.sql.
-- Drops the 3 new public RPCs and 2 private helpers, and restores the exact
-- predecessor definitions of begin_class_lesson_input_scope_v1,
-- generate_class_lesson_sessions_v1, and get_class_schedule_month_summary_v1.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';
set local search_path = '';

drop function if exists public.save_class_lesson_makeup_pair_v1(uuid, bigint, date, time without time zone, time without time zone, uuid, uuid, text, text, text, uuid, text);
drop function if exists public.create_class_lesson_session_v1(uuid, bigint, date, text, time without time zone, time without time zone, uuid, uuid, text, text, text, uuid, text);
drop function if exists public.save_class_billing_period_v1(uuid, bigint, integer, integer, date, date, uuid, text, text, text);
drop function if exists dashboard_private.resolve_class_billing_period_for_date_v1(jsonb, date);
drop function if exists dashboard_private.billing_period_owned_month_key_v1(jsonb);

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
as $function$
declare actor uuid; oldref jsonb; currentref jsonb;
begin
 actor:=dashboard_private.assert_continuous_class_schedule_actor_v1(false);
 perform dashboard_private.lock_timetable_operating_resources_v1();
 if pg_trigger_depth()<>0 or p_class_id is null or p_request_key is null or p_operation is null or p_relation is null or p_write_operation is null
 or p_operation not in('update_class_operational_v1','generate_class_lesson_sessions_v1','save_class_lesson_session_v1','close_class_atomic_v1')
 or (p_operation='close_class_atomic_v1' and (p_relation<>'public.classes'::regclass or p_write_operation<>'UPDATE'))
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
end $function$;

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
as $function$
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
   'legacy_billing_id','period:'||to_char(candidate.session_date,'YYYY-MM'),
   'legacy_billing_label',to_char(candidate.session_date,'YYYY"년" FMMonth "월"'),'legacy_billing_color','#3182f6',
   'memo','','public_note','','teacher_note','','revision',0,'created_by',v_actor,'updated_by',v_actor)) s
  from dashboard_private.continuous_class_schedule_generation_candidates_v1(p_class_id,p_date_from,p_date_to) candidate where not candidate.existing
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
end $function$;

create or replace function public.get_class_schedule_month_summary_v1(p_class_id uuid, p_year integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_class public.classes%rowtype;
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
  v_from := pg_catalog.make_date(p_year, 1, 1);
  v_to := pg_catalog.make_date(p_year + 1, 1, 1);
  -- Use the existing class/date index. Count rows, not distinct dates: multiple
  -- lessons on one date are independent sessions. Excluded states do not count.
  select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('month', m.month, 'count', coalesce(c.total, 0)) order by m.month)
  into v_months
  from pg_catalog.generate_series(1, 12) as m(month)
  left join (
    select extract(month from s.session_date)::integer as month, pg_catalog.count(*) as total
    from public.class_lesson_sessions s
    where s.class_id = p_class_id and s.session_date >= v_from and s.session_date < v_to
      and s.schedule_state in ('active', 'makeup')
    group by extract(month from s.session_date)::integer
  ) c using (month);
  return pg_catalog.jsonb_build_object('classId', p_class_id, 'year', p_year, 'authoritativeSource', 'normalized', 'months', v_months);
end;
$$;

commit;
