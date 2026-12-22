-- Rollback for 20261222120000_allow_schedule_overlap_writes.sql
-- Restores exact pre-change definitions, owners, configs, and ACLs of all 12 functions.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '120s';

CREATE OR REPLACE FUNCTION dashboard_private.agent_apply_weekly_time_v1(p_class_id uuid, p_command jsonb, p_key uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c public.classes; r jsonb; slot jsonb; row jsonb; slots jsonb:='[]'; schedule text:=''; teacher text; room text; a int; b int; sorder int;
begin
 perform dashboard_private.assert_continuous_class_schedule_actor_v1(false);
 perform dashboard_private.lock_timetable_operating_resources_v1();
 select * into c from public.classes where id=p_class_id for update;
 if not found then raise exception using errcode='P0002',message='agent_not_found';end if;
 if c.closed_at is not null or c.status<>'수강' then raise exception using errcode='42501',message='agent_class_not_active';end if;
 r:=dashboard_private.read_timetable_weekly_reference_v1();
 if exists(select 1 from jsonb_array_elements(r->'unresolvedOccupancies') x where x->>'classId'=c.id::text) then raise exception using errcode='23P01',message='timetable_resource_conflict';end if;
 select s into slot from jsonb_array_elements(r->'shadowSlots') s where s->>'classId'=c.id::text and s->>'id'=p_command->>'slotId';
 if slot is null then raise exception using errcode='P0001',message='agent_stale';end if;
 a:=(p_command->>'startMinute')::int;b:=(p_command->>'endMinute')::int;
 if a is null or b is null or a<0 or a>=b or b>1440 then raise exception using errcode='22023',message='agent_invalid';end if;
 if a=(slot->>'startMinute')::int and b=(slot->>'endMinute')::int then raise exception using errcode='22023',message='agent_no_change';end if;
 for row in select s from jsonb_array_elements(r->'shadowSlots') s where s->>'classId'=c.id::text order by s->>'id' loop
 if row->>'id'=slot->>'id' then row:=row||jsonb_build_object('startMinute',a,'endMinute',b);end if;
 if c.schedule_storage_mode='normalized' then
 select sort_order into sorder from public.class_schedule_slots where id=(row->>'sourceSlotId')::uuid;
 slots:=slots||jsonb_build_array(jsonb_build_object('id',row->>'sourceSlotId','weekday',(row->>'weekday')::int,'startTime',lpad(((row->>'startMinute')::int/60)::text,2,'0')||':'||lpad(((row->>'startMinute')::int%60)::text,2,'0'),'endTime',lpad(((row->>'endMinute')::int/60)::text,2,'0')||':'||lpad(((row->>'endMinute')::int%60)::text,2,'0'),'teacherCatalogId',row->>'teacherId','classroomCatalogId',row->>'classroomId','sortOrder',sorder));
 else
 select name into teacher from public.teacher_catalogs where id=(row->>'teacherId')::uuid;
 select name into room from public.classroom_catalogs where id=(row->>'classroomId')::uuid;
 if teacher ~ '[,();\n]' or room ~ '[,();\n]' then raise exception using errcode='22023',message='agent_unsupported_catalog_label';end if;
 schedule:=schedule||case when schedule='' then '' else '; ' end||substr('일월화수목금토',(row->>'weekday')::int+1,1)||' '||lpad(((row->>'startMinute')::int/60)::text,2,'0')||':'||lpad(((row->>'startMinute')::int%60)::text,2,'0')||'-'||lpad(((row->>'endMinute')::int/60)::text,2,'0')||':'||lpad(((row->>'endMinute')::int%60)::text,2,'0')||' ('||teacher||', '||room||')';
 end if;
 end loop;
 if c.schedule_storage_mode='normalized' then
 perform public.save_class_schedule_defaults_v1(c.id,c.schedule_revision,slots,p_key,p_command->>'reason');
 else
 perform public.update_class_operational_v1(c.id,jsonb_build_object('schedule',schedule),p_key,null);
 end if;
 perform dashboard_private.assert_timetable_operational_conflicts_v1();
end$function$;
alter function dashboard_private.agent_apply_weekly_time_v1(p_class_id uuid, p_command jsonb, p_key uuid) owner to postgres;
revoke all on function dashboard_private.agent_apply_weekly_time_v1(p_class_id uuid, p_command jsonb, p_key uuid) from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION dashboard_private.assert_timetable_operational_conflicts_v1()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare p dashboard_private.timetable_close_validation_proofs; r jsonb; baseline jsonb; actor jsonb;
begin
 -- Consume before checking. No user-set GUC, request key or saved client draft
 -- can manufacture this private capability or make it affect another boundary.
 delete from dashboard_private.timetable_close_validation_proofs where transaction_id=txid_current() returning * into p;
 if found and p.reuse_requested and p.class_row is not null
 and dashboard_private.timetable_close_validation_reuse_eligible_v1()
 and p.actor_context=dashboard_private.timetable_validation_actor_context_v1()
 and exists(select 1 from dashboard_private.timetable_operating_write_baselines b
   where b.transaction_id=txid_current() and sha256(convert_to(b.reference::text,'UTF8'))=p.baseline_hash)
 and exists(select 1 from public.classes c where c.id=p.class_id and to_jsonb(c)=p.class_row)
 then return;end if;
 -- Capture the exact baseline/context being validated, not a changed baseline
 -- observed later after close returns. Further operating writes invalidate it.
 select reference into baseline from dashboard_private.timetable_operating_write_baselines where transaction_id=txid_current();
 actor:=dashboard_private.timetable_validation_actor_context_v1();
 r:=dashboard_private.validate_timetable_operating_reference_v1();
 if r is not null and baseline is not null and actor is not null
 and actor=dashboard_private.timetable_validation_actor_context_v1()
 and dashboard_private.timetable_close_validation_reuse_eligible_v1()
 and exists(select 1 from dashboard_private.timetable_operating_write_baselines b
   where b.transaction_id=txid_current() and b.reference=baseline) then
  insert into dashboard_private.timetable_close_validation_proofs(transaction_id,baseline_hash,actor_context)
  values(txid_current(),sha256(convert_to(baseline::text,'UTF8')),actor);
 end if;
end $function$;
alter function dashboard_private.assert_timetable_operational_conflicts_v1() owner to postgres;
revoke all on function dashboard_private.assert_timetable_operational_conflicts_v1() from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION dashboard_private.begin_class_lesson_input_scope_v1(p_class_id uuid, p_request_key uuid, p_operation text, p_relation regclass, p_write_operation text, p_expected_rows jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
alter function dashboard_private.begin_class_lesson_input_scope_v1(p_class_id uuid, p_request_key uuid, p_operation text, p_relation regclass, p_write_operation text, p_expected_rows jsonb) owner to postgres;
revoke all on function dashboard_private.begin_class_lesson_input_scope_v1(p_class_id uuid, p_request_key uuid, p_operation text, p_relation regclass, p_write_operation text, p_expected_rows jsonb) from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION dashboard_private.evaluate_timetable_transfer_v1(r jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare source_id uuid:=(r#>>'{source,planId}')::uuid; target_id uuid:=(r#>>'{target,planId}')::uuid;
 source_snapshot jsonb; target_snapshot jsonb; ref jsonb; selected uuid[];
 i public.timetable_plan_items; s public.timetable_plan_slots; code text; label text;
 blockers jsonb:='[]'; warnings jsonb:='[]'; mappings jsonb:='[]'; pending_ids jsonb:='[]'; entry jsonb;
 keep_pending boolean:=r->>'onConflict'='keep_pending'; period_from date; period_to date;
begin
 source_snapshot:=public.get_timetable_plan_v1(source_id);
 if target_id is not null then target_snapshot:=public.get_timetable_plan_v1(target_id); end if;
 -- Operating publication keeps its existing occupancy policy. Plan targets use
 -- their own draft/applied placements and catalog token only.
 if target_id is null then ref:=dashboard_private.read_timetable_operating_reference_v1();
 else ref:=target_snapshot; end if;
 select array_agg(value::uuid order by value::uuid) into selected from jsonb_array_elements_text(r->'itemIds');
 if source_snapshot#>>'{plan,state}'<>'draft' or (target_id is not null and target_snapshot#>>'{plan,state}'<>'draft') then
   raise exception using errcode='42501',message='timetable_forbidden';
 end if;
 perform dashboard_private.timetable_check_capacity_v1(source_id);
 if target_id is not null then
   perform dashboard_private.timetable_check_capacity_v1(target_id);
   period_from:=(target_snapshot#>>'{plan,targetStartDate}')::date;
   period_to:=(target_snapshot#>>'{plan,targetEndDate}')::date;
   if (target_snapshot#>>'{capacity,itemCount}')::int+cardinality(selected)>500 then
     raise exception using errcode='22023',message='timetable_capacity'; end if;
 else period_from:=(ref->>'asOfDate')::date; period_to:='infinity'::date;
 end if;
 foreach source_id in array selected loop
   select * into i from public.timetable_plan_items where id=source_id and plan_id=(r#>>'{source,planId}')::uuid;
   if not found or i.state<>'draft' then raise exception using errcode='22023',message='timetable_invalid'; end if;
   mappings:=mappings||jsonb_build_array(jsonb_build_object('sourceId',i.id,'action',case when target_id is null then case when r#>>'{target,status}'='개강 준비' then 'create_preparing_class' else 'create_active_class' end else 'create_plan_item' end));
   if jsonb_array_length(i.pending_slots)>0 or not exists(select 1 from public.timetable_plan_slots where item_id=i.id) then
     entry:=jsonb_build_object('sourceId',i.id,'code','unplaced','label','미배치 슬롯을 모두 해결하세요.','relatedIds','[]'::jsonb);
     if keep_pending then warnings:=warnings||jsonb_build_array(entry); else blockers:=blockers||jsonb_build_array(entry); end if;
   end if;
   if target_id is null and ((select count(*) from public.timetable_plan_slots where item_id=i.id)>64
     or (i.subject='과학' and (i.grade not in('고1','고2','고3') or i.subject_area_key is null))
     or (i.subject<>'과학' and i.subject_area_key is not null)
     or (i.subject_area_key is not null and not exists(select 1 from public.academic_subject_areas a where a.subject=i.subject and a.area_key=i.subject_area_key and a.is_active))) then
     blockers:=blockers||jsonb_build_array(jsonb_build_object('sourceId',i.id,'code','metadata','label','수업 기본정보 또는 배치 개수를 확인하세요.','relatedIds','[]'::jsonb));
   end if;
   for s in select * from public.timetable_plan_slots where item_id=i.id order by id loop
     code:=null; label:=null;
     if not exists(select 1 from public.teacher_catalogs t where t.id=s.teacher_catalog_id and t.is_visible and dashboard_private.registration_observation_teacher_subject_matches_v1(i.subject,t.subjects))
       or not exists(select 1 from public.classroom_catalogs c where c.id=s.classroom_catalog_id and c.is_visible and (cardinality(c.subjects)=0 or i.subject=any(c.subjects))) then
       code:='missing_resource'; label:='사용 가능한 선생님·강의실을 선택하세요.';
     elsif exists(select 1 from jsonb_array_elements(ref->'unresolvedOccupancies') x where dashboard_private.timetable_blocker_intersects_v2(jsonb_build_object('weekday',s.weekday,'startMinute',s.start_minute,'endMinute',s.end_minute,'teacherId',s.teacher_catalog_id,'classroomId',s.classroom_catalog_id),x))
       or exists(select 1 from public.timetable_plan_slots x where x.item_id=any(selected) and x.id<>s.id and x.weekday=s.weekday and x.start_minute<s.end_minute and x.end_minute>s.start_minute and (x.item_id=s.item_id or x.teacher_catalog_id=s.teacher_catalog_id or x.classroom_catalog_id=s.classroom_catalog_id))
       or exists(select 1 from public.timetable_plan_slots x join public.timetable_plan_items xi on xi.id=x.item_id where x.plan_id=target_id and x.weekday=s.weekday and x.start_minute<s.end_minute and x.end_minute>s.start_minute and (x.teacher_catalog_id=s.teacher_catalog_id or x.classroom_catalog_id=s.classroom_catalog_id))
       or exists(select 1 from jsonb_array_elements(ref->'shadowSlots') x where (x->>'weekday')::int=s.weekday and (x->>'startMinute')::int<s.end_minute and (x->>'endMinute')::int>s.start_minute and ((x->>'teacherId')::uuid=s.teacher_catalog_id or (x->>'classroomId')::uuid=s.classroom_catalog_id))
       or (period_from is not null and exists(select 1 from jsonb_array_elements(ref->'datedUnresolvedOccupancies') x where (x->>'date' is null or (x->>'date')::date between period_from and period_to) and dashboard_private.timetable_blocker_intersects_v2(jsonb_build_object('weekday',s.weekday,'startMinute',s.start_minute,'endMinute',s.end_minute,'teacherId',s.teacher_catalog_id,'classroomId',s.classroom_catalog_id),x)))
       or (period_from is not null and exists(select 1 from jsonb_array_elements(ref->'datedSessions') x where x->>'state' in('active','exception','makeup') and (x->>'date')::date between period_from and period_to and extract(dow from (x->>'date')::date)::int=s.weekday and (x->>'startMinute')::int<s.end_minute and (x->>'endMinute')::int>s.start_minute and ((x->>'teacherId')::uuid=s.teacher_catalog_id or (x->>'classroomId')::uuid=s.classroom_catalog_id))) then
       code:='conflict'; label:='선택한 수업 또는 목적지 시간표와 겹칩니다.';
     end if;
     if code is not null then
       entry:=jsonb_build_object('sourceId',i.id,'code',code,'label',label,'relatedIds',jsonb_build_array(s.id));
       if keep_pending then warnings:=warnings||jsonb_build_array(entry); pending_ids:=pending_ids||jsonb_build_array(s.id);
       else blockers:=blockers||jsonb_build_array(entry); end if;
     end if;
   end loop;
   if keep_pending and jsonb_array_length(i.pending_slots)+(select count(*) from public.timetable_plan_slots where item_id=i.id and pending_ids ? id::text)>2000 then
     raise exception using errcode='22023',message='timetable_capacity';
   end if;
 end loop;
 if target_id is not null and (target_snapshot#>>'{capacity,slotCount}')::int+(select count(*) from public.timetable_plan_slots where item_id=any(selected) and not pending_ids ? id::text)>2000 then
   raise exception using errcode='22023',message='timetable_capacity'; end if;
 return jsonb_build_object('request',r,'fingerprint',md5(jsonb_build_object('request',r,'source',source_snapshot,'target',target_snapshot,'reference',ref,'actor',auth.uid(),'role',dashboard_private.timetable_actor_role_v1(),'subjectAreas',(select jsonb_agg(to_jsonb(a) order by a.subject,a.area_key) from public.academic_subject_areas a))::text),
   'shadowFingerprint',ref->>'shadowFingerprint','mappings',mappings,'blockers',blockers,'warnings',warnings,'pendingSlotIds',pending_ids);
end $function$;
alter function dashboard_private.evaluate_timetable_transfer_v1(r jsonb) owner to postgres;
revoke all on function dashboard_private.evaluate_timetable_transfer_v1(r jsonb) from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION dashboard_private.makeup_assert_legacy_adoption_v1(p_request public.makeup_requests, p_patch jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
 SET "TimeZone" TO 'UTC'
AS $function$
declare c public.classes; pair jsonb; expected jsonb; teacher jsonb; room jsonb; proof jsonb; result jsonb; occupied jsonb;
begin
 select * into c from public.classes where id=p_request.class_id;
 -- Existing normalized and normal-active legacy approval paths are unchanged.
 if c.schedule_storage_mode='normalized' then return;end if;
 if not exists(select 1 from jsonb_array_elements(case when jsonb_typeof(c.schedule_plan->'sessions')='array' then c.schedule_plan->'sessions' else '[]'::jsonb end) s
  where s->>'date'=p_request.cancel_date::text and coalesce(nullif(s->>'scheduleState',''),s->>'state')='exception')
  and not exists(select 1 from jsonb_array_elements(case when jsonb_typeof(p_patch#>'{schedule_plan_after,sessions}')='array' then p_patch#>'{schedule_plan_after,sessions}' else '[]'::jsonb end) s where s ? 'makeupAdoption' and s->>'makeupRequestId'=p_request.id::text) then return;end if;
 pair:=dashboard_private.makeup_legacy_pair_v1(c.schedule_plan,to_jsonb(p_request));
 if pair is null or dashboard_private.makeup_legacy_pair_competing_v1(p_request,pair)
  or p_request.schedule_plan_before is not null or p_request.schedule_plan_after is not null
  or p_request.cancel_academic_event_id is not null or p_request.makeup_academic_event_id is not null
  or coalesce(p_request.makeup_academic_event_ids,'[]'::jsonb)<>'[]'::jsonb
  or exists(select 1 from public.makeup_request_events e where e.request_id=p_request.id and e.event_type='approved') then
  raise exception using errcode='P0001',message='makeup_legacy_pair_invalid';end if;
 select jsonb_build_object('id',id,'name',name) into teacher from public.teacher_catalogs where id=p_request.teacher_catalog_id;
 select jsonb_build_object('id',min(id::text),'name',min(name)) into room from public.classroom_catalogs where name=pair->>'classroom' having count(*)=1;
 expected:=dashboard_private.makeup_legacy_adoption_plan_v1(c.schedule_plan,to_jsonb(p_request),teacher,room);
 if p_patch->'schedule_plan_before' is distinct from c.schedule_plan
  or p_patch#>>array['schedule_plan_after','sessions',pair->>'makeupIndex','makeupAdoption','requestUpdatedAt'] is distinct from to_jsonb(p_request)->>'updated_at' then
  raise exception using errcode='P0001',message='makeup_legacy_pair_stale';end if;
 if expected is null or p_patch->'schedule_plan_after' is distinct from expected then
  raise exception using errcode='P0001',message='makeup_legacy_pair_invalid';end if;
 result:=dashboard_private.makeup_legacy_bindings_v1(jsonb_build_object('kind','legacyAdoption','requestIds',jsonb_build_array(p_request.id),
  'slots',jsonb_build_array(jsonb_build_object('startAt',pair->>'startAt','endAt',pair->>'endAt'))));
 if jsonb_array_length(result)<>1 then raise exception using errcode='P0001',message='makeup_legacy_pair_invalid';end if;
 proof:=result->0;
 result:=dashboard_private.makeup_effective_class_context_v1(jsonb_build_array(jsonb_build_object('startAt',pair->>'startAt','endAt',pair->>'endAt')))->'occupancies';
 for occupied in select value from jsonb_array_elements(result) loop
  if occupied is distinct from proof->'occupancy' and (occupied->'allRooms'='true'::jsonb or occupied->>'classroom'=pair->>'classroom') then
   raise exception using errcode='23P01',message='timetable_resource_conflict';end if;
 end loop;
end $function$;
alter function dashboard_private.makeup_assert_legacy_adoption_v1(p_request public.makeup_requests, p_patch jsonb) owner to postgres;
revoke all on function dashboard_private.makeup_assert_legacy_adoption_v1(p_request public.makeup_requests, p_patch jsonb) from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION dashboard_private.notification_assert_makeup_room_available_v1(p_request_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_room text;
begin
  if p_request_id is null or not exists (
    select 1 from public.makeup_requests request_row where request_row.id = p_request_id
  ) then
    raise exception 'makeup_request_not_found' using errcode = 'P0002';
  end if;

  -- 여러 슬롯의 잠금 순서를 고정해 교차 강의실 승인도 교착 없이 직렬화한다.
  for v_room in
    select distinct slot.room_key
    from dashboard_private.notification_makeup_room_slots_v1(p_request_id) slot
    order by slot.room_key
  loop
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('makeup-room:' || v_room, 0)
    );
  end loop;

  -- advisory lock 대기 뒤 최신 커밋 상태를 다시 읽는다. 먼저 완료된 승인만
  -- 점유로 간주하므로 동일 시각 동시 승인 두 건 중 하나만 성공한다.
  if exists (
    select 1
    from dashboard_private.notification_makeup_room_slots_v1(p_request_id) current_slot
    join public.makeup_requests other_request
      on other_request.id <> p_request_id
     and other_request.status in ('makeup_pending', 'completed')
    cross join lateral dashboard_private.notification_makeup_room_slots_v1(
      other_request.id
    ) occupied_slot
    where current_slot.room_key = occupied_slot.room_key
      and current_slot.start_at < occupied_slot.end_at
      and occupied_slot.start_at < current_slot.end_at
  ) then
    raise exception 'makeup_room_collision' using errcode = '23P01';
  end if;
end;
$function$;
alter function dashboard_private.notification_assert_makeup_room_available_v1(p_request_id uuid) owner to postgres;
revoke all on function dashboard_private.notification_assert_makeup_room_available_v1(p_request_id uuid) from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION dashboard_private.prepare_past_lesson_state_correction_v1(p_class_id uuid, p_command jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid; c public.classes; d date; v jsonb; old_state text; next_state text;
 ident text; ordinal bigint; a int; b int; tid uuid; rid uuid; state_map jsonb; detail_map jsonb;
 next_plan jsonb; next_row jsonb; reference jsonb; candidate jsonb; blockers jsonb; review_hash text;
 before_hash text; after_hash text; summary jsonb;
begin
 actor:=dashboard_private.agent_require_admin_v1();
 perform dashboard_private.lock_timetable_operating_resources_v1();
 if p_class_id is null or jsonb_typeof(p_command) is distinct from 'object'
 or p_command->>'kind' is distinct from 'past_lesson_state_correction'
 or exists(select 1 from jsonb_object_keys(p_command) k where k not in('kind','lessonId','date','expectedState','state','reason','window','unknownOccupancyReviewHash','acknowledgeUnknownOccupancy'))
 or jsonb_typeof(p_command->'lessonId') is distinct from 'string'
 or length(p_command->>'lessonId') not between 1 and 240
 or jsonb_typeof(p_command->'date') is distinct from 'string'
 or (p_command->>'date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
 or jsonb_typeof(p_command->'expectedState') is distinct from 'string'
 or p_command->>'expectedState' not in('active','exception','skipped')
 or jsonb_typeof(p_command->'state') is distinct from 'string'
 or p_command->>'state' not in('active','exception')
 or jsonb_typeof(p_command->'reason') is distinct from 'string'
 or length(btrim(p_command->>'reason')) not between 1 and 300
 or jsonb_typeof(p_command->'window') is distinct from 'object'
 or p_command#>>'{window,from}' is distinct from p_command->>'date'
 or p_command#>>'{window,to}' is distinct from p_command->>'date'
 or exists(select 1 from jsonb_object_keys(p_command->'window') k where k not in('from','to'))
 or (p_command ? 'acknowledgeUnknownOccupancy' and jsonb_typeof(p_command->'acknowledgeUnknownOccupancy') is distinct from 'boolean')
 or (p_command ? 'unknownOccupancyReviewHash' and (jsonb_typeof(p_command->'unknownOccupancyReviewHash') is distinct from 'string' or (p_command->>'unknownOccupancyReviewHash') !~ '^[a-f0-9]{64}$')) then
 raise exception using errcode='22023',message='agent_invalid';end if;
 begin d:=(p_command->>'date')::date;
 exception when invalid_datetime_format or datetime_field_overflow then
 raise exception using errcode='22023',message='agent_invalid_range';end;
 if d >= (clock_timestamp() at time zone 'Asia/Seoul')::date then
 raise exception using errcode='22023',message='agent_invalid_range';end if;
 select * into c from public.classes where id=p_class_id for update;
 if not found then raise exception using errcode='P0002',message='agent_not_found';end if;
 if c.schedule_storage_mode is distinct from 'legacy' or c.status<>'수강' or c.closed_at is not null then
 raise exception using errcode='42501',message='agent_class_not_active';end if;
 if jsonb_typeof(c.schedule_plan) is distinct from 'object'
 or jsonb_typeof(c.schedule_plan->'sessions') is distinct from 'array'
 or (c.schedule_plan ? 'sessionStates' and jsonb_typeof(c.schedule_plan->'sessionStates') is distinct from 'object')
 or (c.schedule_plan ? 'sessionSchedules' and jsonb_typeof(c.schedule_plan->'sessionSchedules') is distinct from 'object') then
 raise exception using errcode='22023',message='agent_invalid';end if;
 if (select count(*) from jsonb_array_elements(c.schedule_plan->'sessions') x where x->>'date'=d::text)<>1
 or (select count(*) from jsonb_array_elements(c.schedule_plan->'sessions') x where coalesce(nullif(x->>'id',''),nullif(x->>'sessionKey',''))=p_command->>'lessonId')<>1 then
 raise exception using errcode='22023',message='agent_ambiguous_lesson';end if;
 select x,ord into v,ordinal from jsonb_array_elements(c.schedule_plan->'sessions') with ordinality entries(x,ord)
 where x->>'date'=d::text and x->>'id'=p_command->>'lessonId';
 if v is null then raise exception using errcode='P0001',message='agent_stale';end if;
 if jsonb_typeof(v->'id') is distinct from 'string' or length(v->>'id') not between 1 and 240
 or btrim(v->>'id')='' or btrim(v->>'id')<>v->>'id' then
 raise exception using errcode='22023',message='agent_ambiguous_lesson';end if;
 ident:=v->>'id';
 old_state:=coalesce(nullif(v->>'scheduleState',''),nullif(v->>'state',''),'active');
 next_state:=p_command->>'state';
 if old_state is distinct from p_command->>'expectedState' then raise exception using errcode='P0001',message='agent_stale';end if;
 if old_state=next_state then raise exception using errcode='22023',message='agent_no_change';end if;
 if old_state not in('active','exception','skipped')
 or (v ? 'isForced' and v->'isForced' is distinct from 'false'::jsonb)
 or coalesce(v->>'originalDate','')<>'' or coalesce(v->>'makeupDate','')<>''
 or coalesce(v->>'makeupOf','')<>'' or coalesce(v->>'makeupOfSessionId','')<>''
 or coalesce(v->>'makeup_of_session_id','')<>''
 or exists(select 1 from jsonb_array_elements(c.schedule_plan->'sessions') x where x->>'originalDate'=d::text or x->>'makeupDate'=d::text) then
 raise exception using errcode='22023',message='agent_edit_makeup_source';end if;
 state_map:=c.schedule_plan#>array['sessionStates',d::text];
 detail_map:=c.schedule_plan#>array['sessionSchedules',d::text];
 if (state_map is not null and jsonb_typeof(state_map)<>'object')
 or (detail_map is not null and jsonb_typeof(detail_map)<>'object') then
 raise exception using errcode='22023',message='agent_invalid';end if;
 if coalesce(state_map->>'makeupDate','')<>'' or coalesce(state_map->>'originalDate','')<>''
 or (state_map->>'state' is not null and state_map->>'state'<>old_state) then
 raise exception using errcode='22023',message='agent_edit_makeup_source';end if;
 -- No inference from today's weekly defaults, date-map values or catalog labels.
 -- Historical catalog IDs may be hidden; preserving an existing known reservation
 -- does not reassign a resource and does not require current catalog visibility.
 if not (v ?& array['startTime','endTime','teacherCatalogId','classroomCatalogId'])
 or jsonb_typeof(v->'startTime') is distinct from 'string'
 or jsonb_typeof(v->'endTime') is distinct from 'string'
 or jsonb_typeof(v->'teacherCatalogId') is distinct from 'string'
 or jsonb_typeof(v->'classroomCatalogId') is distinct from 'string'
 or (v->>'startTime') !~ '^[0-9]{1,2}:[0-9]{2}(:00([.]0+)?)?$'
 or (v->>'endTime') !~ '^[0-9]{1,2}:[0-9]{2}(:00([.]0+)?)?$' then
 raise exception using errcode='22023',message='agent_timing_required';end if;
 begin
 a:=extract(epoch from (v->>'startTime')::time)::int/60;
 b:=extract(epoch from (v->>'endTime')::time)::int/60;
 tid:=(v->>'teacherCatalogId')::uuid;rid:=(v->>'classroomCatalogId')::uuid;
 exception when others then raise exception using errcode='22023',message='agent_timing_required';end;
 if a is null or b is null or a<0 or a>=b or b>1440 or tid is null or rid is null
 or not exists(select 1 from public.teacher_catalogs where id=tid)
 or not exists(select 1 from public.classroom_catalogs where id=rid)
 or exists(select 1 from jsonb_object_keys(coalesce(detail_map,'{}')) k
           where k in('startTime','endTime','teacherCatalogId','classroomCatalogId','teacherName','classroomName')
           and (not v ? k or detail_map->k is distinct from v->k)) then
 raise exception using errcode='22023',message='agent_timing_required';end if;
 if exists(select 1 from public.makeup_requests m where m.class_id=c.id and (
 m.status in('approval_pending','revision_requested','manager_pending')
 or (m.status='completed' and (m.cancel_date=d or (m.makeup_start_at at time zone 'Asia/Seoul')::date=d
 or exists(select 1 from jsonb_array_elements(m.makeup_slots) x where (coalesce(x->>'startAt',x->>'start_at')::timestamptz at time zone 'Asia/Seoul')::date=d))))) then
 raise exception using errcode='P0001',message='agent_approval_workflow_required';end if;
 next_row:=v;
 if v ? 'scheduleState' then next_row:=jsonb_set(next_row,'{scheduleState}',to_jsonb(next_state));end if;
 if v ? 'state' or not v ? 'scheduleState' then next_row:=jsonb_set(next_row,'{state}',to_jsonb(next_state));end if;
 next_plan:=jsonb_set(c.schedule_plan,'{sessions}',(select jsonb_agg(case when ord=ordinal then next_row else x end order by ord) from jsonb_array_elements(c.schedule_plan->'sessions') with ordinality entries(x,ord)));
 next_plan:=jsonb_set(next_plan,'{sessionStates}',coalesce(c.schedule_plan->'sessionStates','{}')
            ||jsonb_build_object(d::text,coalesce(state_map,'{}')||jsonb_build_object('state',next_state)));
 candidate:=jsonb_build_object('id','legacy-session:'||c.id::text||':'||ident,'classId',c.id,'date',d,
             'state','active','startMinute',a,'endMinute',b,'teacherId',tid,'classroomId',rid);
 reference:=dashboard_private.read_timetable_operating_reference_v1();
 if exists(select 1 from dashboard_private.timetable_effective_date_v1(reference,d) x
           where dashboard_private.timetable_intersects_v1(candidate,x)) then
 raise exception using errcode='23P01',message='timetable_resource_conflict';end if;
 select coalesce(jsonb_agg(x-'label' order by (x-'label')::text),'[]') into blockers
 from jsonb_array_elements((reference->'unresolvedOccupancies')||(reference->'datedUnresolvedOccupancies')) x
 where (x->>'date' is null or (x->>'date')::date=d)
 and dashboard_private.timetable_blocker_intersects_v2(candidate,x);
 before_hash:=encode(sha256(convert_to(c.schedule_plan::text,'UTF8')),'hex');
 after_hash:=encode(sha256(convert_to(next_plan::text,'UTF8')),'hex');
 review_hash:=encode(sha256(convert_to(jsonb_build_object('actor',actor,'classId',c.id,'lessonId',ident,'date',d,
              'expectedState',old_state,'state',next_state,'beforePlanHash',before_hash,'occupancy',candidate,'blockers',blockers)::text,'UTF8')),'hex');
 summary:=jsonb_build_object('kind','past_lesson_state_correction','classId',c.id,'lessonId',ident,'date',d,
          'expectedState',old_state,'state',next_state,'planHash',before_hash,
          'unknownOccupancyReviewHash',review_hash,'unknownOccupancyCount',jsonb_array_length(blockers),
          'warnings',case when blockers='[]'::jsonb then '[]'::jsonb else jsonb_build_array(jsonb_build_object('code','unknown_occupancy','count',jsonb_array_length(blockers))) end);
 return jsonb_build_object('summary',summary,'beforePlan',c.schedule_plan,'afterPlan',next_plan,'beforePlanHash',before_hash,
                          'afterPlanHash',after_hash,'targetOccupancy',candidate,'reviewedBlockers',blockers,'operatingReference',reference);
end $function$;
alter function dashboard_private.prepare_past_lesson_state_correction_v1(p_class_id uuid, p_command jsonb) owner to postgres;
revoke all on function dashboard_private.prepare_past_lesson_state_correction_v1(p_class_id uuid, p_command jsonb) from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION dashboard_private.timetable_operating_after_statement_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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

CREATE OR REPLACE FUNCTION dashboard_private.timetable_operating_before_statement_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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

CREATE OR REPLACE FUNCTION dashboard_private.timetable_operating_finalize_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare oldref jsonb; r jsonb;
begin
 select reference into oldref from dashboard_private.timetable_operating_write_baselines where transaction_id=new.transaction_id;
 if oldref is null then return null;end if;
 r:=dashboard_private.validate_timetable_operating_reference_v1();
 if oldref->>'shadowFingerprint' is distinct from r->>'shadowFingerprint' then
 update public.timetable_invalidation_signals set change_sequence=change_sequence+1,updated_at=clock_timestamp() where id='operating';
 end if;
 delete from dashboard_private.timetable_operating_write_baselines where transaction_id=new.transaction_id;
 return null;
end $function$;
alter function dashboard_private.timetable_operating_finalize_v1() owner to postgres;
revoke all on function dashboard_private.timetable_operating_finalize_v1() from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION dashboard_private.validate_timetable_item_slots_v1(p_plan uuid, p_item uuid, p_subject text, p_slots jsonb, p_reference jsonb)
 RETURNS void
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare v jsonb; old public.timetable_plan_slots; changed boolean; tid uuid; rid uuid; sid uuid; day int; a int; b int;
begin
 if jsonb_typeof(p_slots) is distinct from 'array' then raise exception using errcode='22023',message='timetable_invalid';end if;
 if jsonb_array_length(p_slots)>2000 then raise exception using errcode='22023',message='timetable_capacity';end if;
 if (select count(*)<>count(distinct (x->>'id')::uuid) from jsonb_array_elements(p_slots) x) then raise exception using errcode='22023',message='timetable_invalid';end if;
 for v in select value from jsonb_array_elements(p_slots) loop
 if jsonb_typeof(v)<>'object' or exists(select 1 from jsonb_object_keys(v) k where k not in('id','itemId','planId','weekday','startMinute','endMinute','teacherId','classroomId','sourceSlotId','teacherName','classroomName')) then raise exception using errcode='22023',message='timetable_invalid';end if;
 sid:=(v->>'id')::uuid;tid:=(v->>'teacherId')::uuid;rid:=(v->>'classroomId')::uuid;day:=(v->>'weekday')::int;a:=(v->>'startMinute')::int;b:=(v->>'endMinute')::int;
 if sid is null or tid is null or rid is null or (v->>'planId')::uuid is distinct from p_plan or (v->>'itemId')::uuid is distinct from p_item or day is null or day not between 0 and 6 or a is null or b is null or a<0 or b>1440 or a>=b then raise exception using errcode='22023',message='timetable_invalid';end if;
 select * into old from public.timetable_plan_slots where id=sid;
 if found and (old.plan_id<>p_plan or old.item_id<>p_item) then raise exception using errcode='22023',message='timetable_invalid';end if;
 if (v->>'sourceSlotId')::uuid is distinct from old.source_slot_id then raise exception using errcode='22023',message='timetable_invalid';end if;
 changed:=old.id is null or (old.weekday,old.start_minute,old.end_minute,old.teacher_catalog_id,old.classroom_catalog_id) is distinct from (day,a,b,tid,rid);
 if not changed then continue;end if;
 if not exists(select 1 from public.teacher_catalogs where id=tid and is_visible and dashboard_private.registration_observation_teacher_subject_matches_v1(p_subject,subjects)) or not exists(select 1 from public.classroom_catalogs where id=rid and is_visible and (cardinality(subjects)=0 or p_subject=any(subjects))) then raise exception using errcode='22023',message='timetable_invalid';end if;
 if exists(select 1 from jsonb_array_elements(p_slots) x where (x->>'id')::uuid<>sid and (x->>'weekday')::int=day and (x->>'startMinute')::int<b and (x->>'endMinute')::int>a) then raise exception using errcode='23P01',message='timetable_resource_conflict';end if;
 if exists(select 1 from public.timetable_plan_slots s join public.timetable_plan_items i on i.id=s.item_id where s.plan_id=p_plan and s.item_id<>p_item and s.weekday=day and s.start_minute<b and s.end_minute>a and (s.teacher_catalog_id=tid or s.classroom_catalog_id=rid)) then raise exception using errcode='23P01',message='timetable_resource_conflict';end if;
 end loop;
end $function$;
alter function dashboard_private.validate_timetable_item_slots_v1(p_plan uuid, p_item uuid, p_subject text, p_slots jsonb, p_reference jsonb) owner to postgres;
revoke all on function dashboard_private.validate_timetable_item_slots_v1(p_plan uuid, p_item uuid, p_subject text, p_slots jsonb, p_reference jsonb) from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.mutate_timetable_plan_item_v1(p_command jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare pid uuid:=(p_command->>'planId')::uuid; iid uuid; op text:=p_command->>'operation'; p public.timetable_plans; old public.timetable_plan_items; i public.timetable_plan_items; v jsonb; s public.timetable_plan_slots; ref jsonb; response jsonb; item jsonb:=p_command->'item'; removed jsonb:='[]'; slots jsonb;
batch_edits jsonb; batch_edit jsonb; edit_op text; edit_ids uuid[]:='{}'; slot_ids uuid[]:='{}'; submitted_slot_count integer:=0; baseline_slots jsonb; candidate_slots jsonb; slot_old public.timetable_plan_slots; batch_item public.timetable_plan_items; final_item_count bigint; final_slot_count bigint; acknowledgements jsonb:='[]'; sid uuid; tid uuid; rid uuid; day integer; a integer; b integer; changed boolean;
begin
 perform dashboard_private.timetable_require_v1(pid,true,false);
 perform dashboard_private.lock_timetable_operating_resources_v1();
 select * into p from public.timetable_plans where id=pid for update;
 perform dashboard_private.timetable_require_v1(pid,true,false);
 response:=dashboard_private.timetable_receipt_v1('item.'||op,p_command);if response is not null then return response;end if;
 if op='save_batch' then
  if p.id is null or jsonb_typeof(p_command) is distinct from 'object'
   or exists(select 1 from jsonb_object_keys(p_command) k where k not in('operation','planId','expectedMetaRevision','expectedChangeSequence','expectedShadowFingerprint','requestKey','edits'))
   or jsonb_typeof(p_command->'expectedMetaRevision') is distinct from 'number'
   or p_command->>'expectedMetaRevision' !~ '^(0|[1-9][0-9]*)$'
   or jsonb_typeof(p_command->'expectedChangeSequence') is distinct from 'number'
   or p_command->>'expectedChangeSequence' !~ '^(0|[1-9][0-9]*)$'
   or jsonb_typeof(p_command->'expectedShadowFingerprint') is distinct from 'string'
   or nullif(btrim(p_command->>'expectedShadowFingerprint'),'') is null
   or jsonb_typeof(p_command->'requestKey') is distinct from 'string'
   or jsonb_typeof(p_command->'edits') is distinct from 'array'
  then raise exception using errcode='22023',message='timetable_invalid';end if;
  batch_edits:=p_command->'edits';
  if jsonb_array_length(batch_edits) not between 1 and 500 then
   raise exception using errcode='22023',message='timetable_invalid';end if;
  if p.state<>'draft' then raise exception using errcode='42501',message='timetable_forbidden';end if;
  if p.meta_revision is distinct from (p_command->>'expectedMetaRevision')::bigint
   or p.change_sequence is distinct from (p_command->>'expectedChangeSequence')::bigint
  then raise exception using errcode='P0001',message='timetable_stale';end if;

  -- Check shapes before casting identifiers or acquiring deterministic item locks.
  for batch_edit in select value from jsonb_array_elements(batch_edits) loop
   edit_op:=batch_edit->>'operation';
   if jsonb_typeof(batch_edit) is distinct from 'object' then raise exception using errcode='22023',message='timetable_invalid';end if;
   if edit_op is null or edit_op not in('save','delete')
    or not batch_edit?'expectedItemRevision'
    or (jsonb_typeof(batch_edit->'expectedItemRevision') is distinct from 'null'
     and (jsonb_typeof(batch_edit->'expectedItemRevision') is distinct from 'number'
      or batch_edit->>'expectedItemRevision' !~ '^[1-9][0-9]*$'))
    or (edit_op='delete' and jsonb_typeof(batch_edit->'expectedItemRevision')='null')
    or exists(select 1 from jsonb_object_keys(batch_edit) k where
     (edit_op='save' and k not in('operation','item','expectedItemRevision','slots'))
     or (edit_op='delete' and k not in('operation','itemId','expectedItemRevision')))
   then raise exception using errcode='22023',message='timetable_invalid';end if;
   if edit_op='save' and (jsonb_typeof(batch_edit->'item') is distinct from 'object'
    or jsonb_typeof(batch_edit->'slots') is distinct from 'array')
   then raise exception using errcode='22023',message='timetable_invalid';end if;
   iid:=case when edit_op='delete' then (batch_edit->>'itemId')::uuid else (batch_edit#>>'{item,id}')::uuid end;
   if iid is null or iid=any(edit_ids) then raise exception using errcode='22023',message='timetable_invalid';end if;
   edit_ids:=array_append(edit_ids,iid);
   if edit_op='save' then
    submitted_slot_count:=submitted_slot_count+jsonb_array_length(batch_edit->'slots');
    if submitted_slot_count>2000 then raise exception using errcode='22023',message='timetable_capacity';end if;
   end if;
  end loop;
  perform id from public.timetable_plan_items where id=any(edit_ids) order by id for update;
  perform dashboard_private.timetable_require_v1(pid,true,false);
  perform dashboard_private.timetable_check_capacity_v1(pid);
  ref:=public.get_timetable_plan_v1(pid);
  if ref->>'shadowFingerprint' is distinct from p_command->>'expectedShadowFingerprint' then
   raise exception using errcode='P0001',message='timetable_stale';end if;
  select coalesce(jsonb_object_agg(z.id::text,to_jsonb(z)),'{}') into baseline_slots
   from public.timetable_plan_slots z where z.plan_id=pid;

  -- Keep the untouched baseline for revision, provenance and resource grandfathering.
  -- Every edit is validated before building a separate final draft occupancy set.
  for batch_edit in select value from jsonb_array_elements(batch_edits) loop
   edit_op:=batch_edit->>'operation';item:=batch_edit->'item';
   iid:=case when edit_op='delete' then (batch_edit->>'itemId')::uuid else (item->>'id')::uuid end;
   select * into old from public.timetable_plan_items where id=iid;
   if old.id is not null and old.plan_id<>pid then raise exception using errcode='22023',message='timetable_invalid';end if;
   if old.state='applied' then raise exception using errcode='42501',message='timetable_forbidden';end if;
   if old.revision is distinct from (batch_edit->>'expectedItemRevision')::bigint then
    raise exception using errcode='P0001',message='timetable_stale';end if;
   if edit_op='delete' then
    if old.id is null then raise exception using errcode='22023',message='timetable_invalid';end if;
    continue;
   end if;
   if (item->>'planId')::uuid is distinct from pid
    or exists(select 1 from jsonb_object_keys(item) k where k not in('id','planId','name','subject','subjectAreaKey','grade','capacity','tuition','defaultTeacherId','defaultClassroomId','durationMinutes','pendingSlots'))
    or jsonb_typeof(item->'pendingSlots') is distinct from 'array'
   then raise exception using errcode='22023',message='timetable_invalid';end if;
   if jsonb_array_length(item->'pendingSlots')>2000 then raise exception using errcode='22023',message='timetable_invalid';end if;
   for v in select value from jsonb_array_elements(item->'pendingSlots') loop
    if jsonb_typeof(v)<>'object' or v->>'reason' is null or v->>'reason' not in('missing_resource','conflict','invalid_time')
     or (v->>'id')::uuid is null or jsonb_typeof(v->'sourceText') is distinct from 'string'
    then raise exception using errcode='22023',message='timetable_invalid';end if;
   end loop;
   -- Match the existing metadata cast and table CHECK contract before any writes.
   batch_item:=jsonb_populate_record(null::public.timetable_plan_items,jsonb_build_object(
    'name',item->>'name','subject',item->>'subject','grade',coalesce(item->>'grade',''),
    'capacity',(item->>'capacity')::int,'tuition',(item->>'tuition')::int,
    'default_teacher_id',(item->>'defaultTeacherId')::uuid,'default_classroom_id',(item->>'defaultClassroomId')::uuid,
    'duration_minutes',(item->>'durationMinutes')::int));
   if batch_item.name is null or length(btrim(batch_item.name)) not between 1 and 200
    or batch_item.subject is null or length(btrim(batch_item.subject)) not between 1 and 80
    or batch_item.capacity<0 or batch_item.tuition<0
    or (batch_item.duration_minutes is not null and batch_item.duration_minutes not between 1 and 1440)
   then raise exception using errcode='22023',message='timetable_invalid';end if;
   for v in select value from jsonb_array_elements(batch_edit->'slots') loop
    if jsonb_typeof(v) is distinct from 'object' then raise exception using errcode='22023',message='timetable_invalid';end if;
    if exists(select 1 from jsonb_object_keys(v) k where k not in('id','itemId','planId','weekday','startMinute','endMinute','teacherId','classroomId','sourceSlotId','teacherName','classroomName'))
    then raise exception using errcode='22023',message='timetable_invalid';end if;
    sid:=(v->>'id')::uuid;tid:=(v->>'teacherId')::uuid;rid:=(v->>'classroomId')::uuid;
    day:=(v->>'weekday')::int;a:=(v->>'startMinute')::int;b:=(v->>'endMinute')::int;
    if sid is null or tid is null or rid is null or (v->>'planId')::uuid is distinct from pid
     or (v->>'itemId')::uuid is distinct from iid or day is null or day not between 0 and 6
     or a is null or b is null or a<0 or b>1440 or a>=b or sid=any(slot_ids)
    then raise exception using errcode='22023',message='timetable_invalid';end if;
    slot_ids:=array_append(slot_ids,sid);
    slot_old:=jsonb_populate_record(null::public.timetable_plan_slots,coalesce(baseline_slots->sid::text,'{}'::jsonb));
    if slot_old.id is not null and (slot_old.plan_id<>pid or slot_old.item_id<>iid) then
     raise exception using errcode='22023',message='timetable_invalid';end if;
    if slot_old.id is null and exists(select 1 from public.timetable_plan_slots z where z.id=sid) then
     raise exception using errcode='22023',message='timetable_invalid';end if;
    if (v->>'sourceSlotId')::uuid is distinct from slot_old.source_slot_id then
     raise exception using errcode='22023',message='timetable_invalid';end if;
   end loop;
  end loop;
  select count(*)+(select count(*) from jsonb_array_elements(batch_edits) e where e->>'operation'='save')
   into final_item_count from public.timetable_plan_items z where z.plan_id=pid and not z.id=any(edit_ids);
  select count(*)+submitted_slot_count into final_slot_count from public.timetable_plan_slots z
   where z.plan_id=pid and not z.item_id=any(edit_ids);
  if final_item_count>500 or final_slot_count>2000 then raise exception using errcode='22023',message='timetable_capacity';end if;
  select coalesce(jsonb_agg(q.slot),'[]') into candidate_slots from (
   select dashboard_private.timetable_slot_json_v1(z) slot from public.timetable_plan_slots z
    join public.timetable_plan_items zi on zi.id=z.item_id
    where z.plan_id=pid and not z.item_id=any(edit_ids)
   union all
   select x from jsonb_array_elements(batch_edits) e cross join lateral jsonb_array_elements(e->'slots') x
    where e->>'operation'='save'
  ) q;

  -- Validate changed/new slots against final occupancy, with unchanged baseline slots grandfathered.
  -- This is the final single-item validator's rule set; only cross-item occupancy reads the candidate.
  for batch_edit in select value from jsonb_array_elements(batch_edits) where value->>'operation'='save' loop
   item:=batch_edit->'item';iid:=(item->>'id')::uuid;
   for v in select value from jsonb_array_elements(batch_edit->'slots') loop
    sid:=(v->>'id')::uuid;tid:=(v->>'teacherId')::uuid;rid:=(v->>'classroomId')::uuid;
    day:=(v->>'weekday')::int;a:=(v->>'startMinute')::int;b:=(v->>'endMinute')::int;
    slot_old:=jsonb_populate_record(null::public.timetable_plan_slots,coalesce(baseline_slots->sid::text,'{}'::jsonb));
    changed:=slot_old.id is null or (slot_old.weekday,slot_old.start_minute,slot_old.end_minute,slot_old.teacher_catalog_id,slot_old.classroom_catalog_id)
     is distinct from (day,a,b,tid,rid);
    if not changed then continue;end if;
    if not exists(select 1 from public.teacher_catalogs where id=tid and is_visible and dashboard_private.registration_observation_teacher_subject_matches_v1(item->>'subject',subjects))
     or not exists(select 1 from public.classroom_catalogs where id=rid and is_visible and (cardinality(subjects)=0 or item->>'subject'=any(subjects)))
    then raise exception using errcode='22023',message='timetable_invalid';end if;
    if exists(select 1 from jsonb_array_elements(batch_edit->'slots') x where (x->>'id')::uuid<>sid
     and (x->>'weekday')::int=day and (x->>'startMinute')::int<b and (x->>'endMinute')::int>a) then
     raise exception using errcode='23P01',message='timetable_resource_conflict';end if;
    if exists(select 1 from jsonb_array_elements(candidate_slots) x where (x->>'itemId')::uuid<>iid
     and (x->>'weekday')::int=day and (x->>'startMinute')::int<b and (x->>'endMinute')::int>a
     and ((x->>'teacherId')::uuid=tid or (x->>'classroomId')::uuid=rid)) then
     raise exception using errcode='23P01',message='timetable_resource_conflict';end if;
   end loop;
  end loop;
 -- All baseline/final-candidate checks have passed; write the batch once.
  for batch_edit in select value from jsonb_array_elements(batch_edits) loop
   item:=batch_edit->'item';edit_op:=batch_edit->>'operation';
   iid:=case when edit_op='delete' then (batch_edit->>'itemId')::uuid else (item->>'id')::uuid end;
   if edit_op='delete' then
    delete from public.timetable_plan_items where id=iid;
    acknowledgements:=acknowledgements||jsonb_build_array(jsonb_build_object('itemId',iid,'operation','delete','itemRevision',null));
   else
    insert into public.timetable_plan_items(id,plan_id,name,subject,subject_area_key,grade,capacity,tuition,default_teacher_id,default_classroom_id,duration_minutes,pending_slots)
    values(iid,pid,item->>'name',item->>'subject',item->>'subjectAreaKey',coalesce(item->>'grade',''),(item->>'capacity')::int,(item->>'tuition')::int,(item->>'defaultTeacherId')::uuid,(item->>'defaultClassroomId')::uuid,(item->>'durationMinutes')::int,item->'pendingSlots')
    on conflict(id) do update set name=excluded.name,subject=excluded.subject,subject_area_key=excluded.subject_area_key,grade=excluded.grade,capacity=excluded.capacity,tuition=excluded.tuition,default_teacher_id=excluded.default_teacher_id,default_classroom_id=excluded.default_classroom_id,duration_minutes=excluded.duration_minutes,pending_slots=excluded.pending_slots,revision=public.timetable_plan_items.revision+1 returning * into i;
    delete from public.timetable_plan_slots where item_id=iid and id not in(select (x->>'id')::uuid from jsonb_array_elements(batch_edit->'slots') x);
    for v in select value from jsonb_array_elements(batch_edit->'slots') loop
     s:=jsonb_populate_record(null::public.timetable_plan_slots,coalesce(baseline_slots->((v->>'id')::uuid::text),'{}'::jsonb));
     insert into public.timetable_plan_slots(id,plan_id,item_id,weekday,start_minute,end_minute,teacher_catalog_id,classroom_catalog_id,teacher_name,classroom_name,source_slot_id)
     values((v->>'id')::uuid,pid,iid,(v->>'weekday')::int,(v->>'startMinute')::int,(v->>'endMinute')::int,(v->>'teacherId')::uuid,(v->>'classroomId')::uuid,coalesce((select name from public.teacher_catalogs where id=(v->>'teacherId')::uuid),s.teacher_name),coalesce((select name from public.classroom_catalogs where id=(v->>'classroomId')::uuid),s.classroom_name),s.source_slot_id)
     on conflict(id) do update set weekday=excluded.weekday,start_minute=excluded.start_minute,end_minute=excluded.end_minute,teacher_catalog_id=excluded.teacher_catalog_id,classroom_catalog_id=excluded.classroom_catalog_id,teacher_name=excluded.teacher_name,classroom_name=excluded.classroom_name;
    end loop;
    acknowledgements:=acknowledgements||jsonb_build_array(jsonb_build_object('itemId',iid,'operation','save','itemRevision',i.revision));
   end if;
  end loop;
  update public.timetable_plans set change_sequence=change_sequence+1,updated_by=auth.uid(),updated_at=clock_timestamp() where id=pid returning * into p;
  response:=jsonb_build_object('planId',pid,'requestKey',p_command->>'requestKey','committedMetaRevision',p.meta_revision,
   'committedChangeSequence',p.change_sequence,'acknowledgements',acknowledgements,'snapshot',public.get_timetable_plan_v1(pid));
  perform dashboard_private.timetable_record_receipt_v1('item.save_batch',p_command,response);return response;
 end if;
 -- Existing single-item save/delete compatibility branch.
 if p.id is null or op not in('save','delete') or op is null or exists(select 1 from jsonb_object_keys(p_command) k where k not in('operation','planId','expectedMetaRevision','expectedShadowFingerprint','expectedItemRevision','requestKey','item','itemId','slots')) then raise exception using errcode='22023',message='timetable_invalid';end if;
 if p.state<>'draft' then raise exception using errcode='42501',message='timetable_forbidden';end if;
 if p.meta_revision is distinct from (p_command->>'expectedMetaRevision')::bigint then raise exception using errcode='P0001',message='timetable_stale';end if;
 iid:=case when op='delete' then (p_command->>'itemId')::uuid else (item->>'id')::uuid end;
 if iid is null then raise exception using errcode='22023',message='timetable_invalid';end if;
 select * into old from public.timetable_plan_items where id=iid for update;
 if old.id is not null and old.plan_id<>pid then raise exception using errcode='22023',message='timetable_invalid';end if;
 if old.state='applied' then raise exception using errcode='42501',message='timetable_forbidden';end if;
 if old.revision is distinct from (p_command->>'expectedItemRevision')::bigint then raise exception using errcode='P0001',message='timetable_stale';end if;
 perform dashboard_private.timetable_check_capacity_v1(pid);
 ref:=public.get_timetable_plan_v1(pid);
 if ref->>'shadowFingerprint' is distinct from p_command->>'expectedShadowFingerprint' then raise exception using errcode='P0001',message='timetable_stale';end if;
 if op='delete' then
 if old.id is null then raise exception using errcode='22023',message='timetable_invalid';end if;
 delete from public.timetable_plan_items where id=iid;removed:=jsonb_build_array(iid);slots:='[]';
 else
 if jsonb_typeof(item) is distinct from 'object' or (item->>'planId')::uuid is distinct from pid or exists(select 1 from jsonb_object_keys(item) k where k not in('id','planId','name','subject','subjectAreaKey','grade','capacity','tuition','defaultTeacherId','defaultClassroomId','durationMinutes','pendingSlots')) then raise exception using errcode='22023',message='timetable_invalid';end if;
 if jsonb_typeof(item->'pendingSlots') is distinct from 'array' or jsonb_array_length(item->'pendingSlots')>2000 then raise exception using errcode='22023',message='timetable_invalid';end if;
 for v in select value from jsonb_array_elements(item->'pendingSlots') loop
 if jsonb_typeof(v)<>'object' or v->>'reason' is null or v->>'reason' not in('missing_resource','conflict','invalid_time') or (v->>'id')::uuid is null or jsonb_typeof(v->'sourceText') is distinct from 'string' then raise exception using errcode='22023',message='timetable_invalid';end if;
 end loop;
 perform dashboard_private.validate_timetable_item_slots_v1(pid,iid,item->>'subject',p_command->'slots',ref);
 if (select count(*) from public.timetable_plan_items where plan_id=pid)+(case when old.id is null then 1 else 0 end)>500 or (select count(*) from public.timetable_plan_slots where plan_id=pid and item_id<>iid)+jsonb_array_length(p_command->'slots')>2000 then raise exception using errcode='22023',message='timetable_capacity';end if;
 insert into public.timetable_plan_items(id,plan_id,name,subject,subject_area_key,grade,capacity,tuition,default_teacher_id,default_classroom_id,duration_minutes,pending_slots)
 values(iid,pid,item->>'name',item->>'subject',item->>'subjectAreaKey',coalesce(item->>'grade',''),(item->>'capacity')::int,(item->>'tuition')::int,(item->>'defaultTeacherId')::uuid,(item->>'defaultClassroomId')::uuid,(item->>'durationMinutes')::int,item->'pendingSlots')
 on conflict(id) do update set name=excluded.name,subject=excluded.subject,subject_area_key=excluded.subject_area_key,grade=excluded.grade,capacity=excluded.capacity,tuition=excluded.tuition,default_teacher_id=excluded.default_teacher_id,default_classroom_id=excluded.default_classroom_id,duration_minutes=excluded.duration_minutes,pending_slots=excluded.pending_slots,revision=public.timetable_plan_items.revision+1 returning * into i;
 delete from public.timetable_plan_slots where item_id=iid and id not in(select (x->>'id')::uuid from jsonb_array_elements(p_command->'slots') x);
 for v in select value from jsonb_array_elements(p_command->'slots') loop
 select * into s from public.timetable_plan_slots where id=(v->>'id')::uuid;
 insert into public.timetable_plan_slots(id,plan_id,item_id,weekday,start_minute,end_minute,teacher_catalog_id,classroom_catalog_id,teacher_name,classroom_name,source_slot_id)
 values((v->>'id')::uuid,pid,iid,(v->>'weekday')::int,(v->>'startMinute')::int,(v->>'endMinute')::int,(v->>'teacherId')::uuid,(v->>'classroomId')::uuid,coalesce((select name from public.teacher_catalogs where id=(v->>'teacherId')::uuid),s.teacher_name),coalesce((select name from public.classroom_catalogs where id=(v->>'classroomId')::uuid),s.classroom_name),s.source_slot_id)
 on conflict(id) do update set weekday=excluded.weekday,start_minute=excluded.start_minute,end_minute=excluded.end_minute,teacher_catalog_id=excluded.teacher_catalog_id,classroom_catalog_id=excluded.classroom_catalog_id,teacher_name=excluded.teacher_name,classroom_name=excluded.classroom_name;
 end loop;
 select coalesce(jsonb_agg(dashboard_private.timetable_slot_json_v1(t) order by id),'[]') into slots from public.timetable_plan_slots t where item_id=iid;
 end if;
 update public.timetable_plans set change_sequence=change_sequence+1,updated_by=auth.uid(),updated_at=clock_timestamp() where id=pid returning * into p;
 response:=jsonb_build_object('planId',pid,'metaRevision',p.meta_revision,'changeSequence',p.change_sequence,'shadowFingerprint',ref->>'shadowFingerprint','item',case when op='save' then dashboard_private.timetable_item_json_v1(i) else null end,'slots',slots,'removedItemIds',removed);
 perform dashboard_private.timetable_record_receipt_v1('item.'||op,p_command,response);return response;
exception when invalid_text_representation or numeric_value_out_of_range or check_violation or not_null_violation then raise exception using errcode='22023',message='timetable_invalid';
end $function$;
alter function public.mutate_timetable_plan_item_v1(p_command jsonb) owner to postgres;
revoke all on function public.mutate_timetable_plan_item_v1(p_command jsonb) from public, anon;
grant execute on function public.mutate_timetable_plan_item_v1(p_command jsonb) to authenticated, service_role;

commit;
