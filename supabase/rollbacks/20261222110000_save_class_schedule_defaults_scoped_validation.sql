-- Rollback for 20261222110000_save_class_schedule_defaults_scoped_validation.sql
begin;
set local lock_timeout = '5s';
set local statement_timeout = '120s';

create or replace function public.save_class_schedule_defaults_v1(
  p_class_id uuid,
  p_expected_schedule_revision bigint,
  p_slots jsonb,
  p_request_key uuid,
  p_reason text default null::text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare v_class public.classes%rowtype; v_hash text; v_replay jsonb; v_change jsonb; v_response jsonb;
begin
  perform dashboard_private.lock_timetable_operating_resources_v1();
  v_hash := dashboard_private.continuous_class_schedule_hash_v1(jsonb_build_object('classId', p_class_id, 'revision', p_expected_schedule_revision, 'slots', p_slots, 'reason', p_reason));
  v_replay := dashboard_private.continuous_class_schedule_request_replay_v1('save_class_schedule_defaults_v1', p_request_key, v_hash);
  if v_replay is not null then declare timetable_result jsonb; begin timetable_result := v_replay; perform dashboard_private.assert_timetable_operational_conflicts_v1(); return timetable_result; end; end if;
  v_class := dashboard_private.require_continuous_class_schedule_mutation_v1(p_class_id, true, true, false, p_reason);
  if v_class.schedule_revision <> p_expected_schedule_revision then raise exception 'class_schedule_stale' using errcode = 'P0001'; end if;
  perform dashboard_private.with_continuous_class_schedule_audit_context_v1(p_class_id, p_request_key, 'save_class_schedule_defaults_v1', p_reason);
  v_change := dashboard_private.save_continuous_schedule_defaults_rows_v1(v_class, p_slots);
  select jsonb_build_object('changed', v_change -> 'changed', 'scheduleRevision', schedule_revision,
    'projectionHash', dashboard_private.continuous_class_schedule_hash_v1(coalesce(schedule_plan, '{}'::jsonb)),
    'slots', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'weekday', weekday, 'startTime', to_char(start_time, 'HH24:MI'), 'endTime', to_char(end_time, 'HH24:MI'), 'teacherCatalogId', teacher_catalog_id, 'teacherName', teacher_name, 'classroomCatalogId', classroom_catalog_id, 'classroomName', classroom_name, 'sortOrder', sort_order) order by weekday, start_time, sort_order), '[]'::jsonb) from public.class_schedule_slots where class_id = p_class_id)
  ) into v_response from public.classes where id = p_class_id;
  declare timetable_result jsonb; begin timetable_result := dashboard_private.record_continuous_class_schedule_receipt_v1('save_class_schedule_defaults_v1', p_request_key, v_hash, v_response); perform dashboard_private.assert_timetable_operational_conflicts_v1(); return timetable_result; end;
end;
$function$;
alter function public.save_class_schedule_defaults_v1(uuid, bigint, jsonb, uuid, text) owner to postgres;
revoke all on function public.save_class_schedule_defaults_v1(uuid, bigint, jsonb, uuid, text) from public, anon;
grant execute on function public.save_class_schedule_defaults_v1(uuid, bigint, jsonb, uuid, text) to authenticated, service_role;

create or replace function dashboard_private.class_lesson_input_after_row_v1()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare scope dashboard_private.class_lesson_input_scopes; ident text; before_row jsonb; after_row jsonb; expected jsonb;
begin
 select * into scope from dashboard_private.class_lesson_input_scopes where transaction_id=txid_current();
 if not found then return null;end if;
 if pg_trigger_depth()<>1 or (case when scope.operation='makeup_approve'
     then dashboard_private.makeup_approval_scope_actor_matches_v1(scope) is not true
     else scope.actor_id is distinct from auth.uid() end)
 or scope.api_role is distinct from coalesce(current_setting('role',true),'none')
 or scope.relation_id<>tg_relid or scope.write_operation<>tg_op
 or not scope.statement_started or scope.statement_finished then
  raise exception using errcode='42501',message='class_lesson_input_scope_invalid';
 end if;
 ident:=new.id::text;
 if ident=any(scope.consumed_ids) or not scope.expected_rows ? ident then
  raise exception using errcode='42501',message='class_lesson_input_scope_invalid';
 end if;
 expected:=scope.expected_rows->ident;
 after_row:=to_jsonb(new)-'updated_at';
 if tg_op='INSERT' then
  before_row:='null'::jsonb;after_row:=after_row-'created_at';
 else before_row:=to_jsonb(old)-'updated_at';end if;
 if before_row is distinct from expected->'before' or after_row is distinct from expected->'after'
 or (tg_relid='public.classes'::regclass and new.id<>scope.class_id)
 or (tg_relid='public.class_lesson_sessions'::regclass and (after_row->>'class_id')::uuid<>scope.class_id) then
  raise exception using errcode='42501',message='class_lesson_input_scope_invalid';
 end if;
 update dashboard_private.class_lesson_input_scopes set consumed_ids=array_append(consumed_ids,ident) where transaction_id=txid_current();
 return null;
end $function$;
alter function dashboard_private.class_lesson_input_after_row_v1() owner to postgres;
revoke all on function dashboard_private.class_lesson_input_after_row_v1() from public, anon, authenticated, service_role;

create or replace function dashboard_private.timetable_operating_after_statement_v1()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare scope dashboard_private.class_lesson_input_scopes;
begin
 select * into scope from dashboard_private.class_lesson_input_scopes where transaction_id=txid_current();
 if found then
  if pg_trigger_depth()<>1 or (case when scope.operation='makeup_approve'
     then dashboard_private.makeup_approval_scope_actor_matches_v1(scope) is not true
     else scope.actor_id is distinct from auth.uid() end)
  or scope.api_role is distinct from coalesce(current_setting('role',true),'none')
  or scope.relation_id<>tg_relid or scope.write_operation<>tg_op
  or not scope.statement_started or scope.statement_finished
  or cardinality(scope.consumed_ids)<>(select count(*) from jsonb_object_keys(scope.expected_rows)) then
   raise exception using errcode='42501',message='class_lesson_input_scope_invalid';
  end if;
  update dashboard_private.class_lesson_input_scopes set statement_finished=true where transaction_id=txid_current();
  return null;
 end if;
 delete from dashboard_private.timetable_close_validation_proofs where transaction_id=txid_current();
 update dashboard_private.timetable_operating_write_baselines set ready=true where transaction_id=txid_current();
 return null;
end $function$;
alter function dashboard_private.timetable_operating_after_statement_v1() owner to postgres;
revoke all on function dashboard_private.timetable_operating_after_statement_v1() from public, anon, authenticated, service_role;

create or replace function dashboard_private.timetable_operating_before_statement_v1()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare scope dashboard_private.class_lesson_input_scopes;
begin
 select * into scope from dashboard_private.class_lesson_input_scopes where transaction_id=txid_current();
 if found then
  if pg_trigger_depth()<>1 or (case when scope.operation='makeup_approve'
     then dashboard_private.makeup_approval_scope_actor_matches_v1(scope) is not true
     else scope.actor_id is distinct from auth.uid() end)
  or scope.api_role is distinct from coalesce(current_setting('role',true),'none')
  or scope.relation_id<>tg_relid or scope.write_operation<>tg_op
  or scope.statement_started or scope.statement_finished then
   raise exception using errcode='42501',message='class_lesson_input_scope_invalid';
  end if;
  update dashboard_private.class_lesson_input_scopes set statement_started=true where transaction_id=txid_current();
  return null;
 end if;
 perform dashboard_private.lock_timetable_operating_resources_v1();
 if not exists(select 1 from dashboard_private.timetable_operating_write_baselines where transaction_id=txid_current()) then
  insert into dashboard_private.timetable_operating_write_baselines(transaction_id,reference)
  values(txid_current(),dashboard_private.read_timetable_operating_reference_v1());
 end if;
 return null;
end $function$;
alter function dashboard_private.timetable_operating_before_statement_v1() owner to postgres;
revoke all on function dashboard_private.timetable_operating_before_statement_v1() from public, anon, authenticated, service_role;

drop function if exists dashboard_private.validate_timetable_defaults_weekly_change_v1(jsonb, jsonb);
drop table if exists dashboard_private.timetable_defaults_write_scopes;

commit;
