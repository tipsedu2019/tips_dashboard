begin;
select no_plan();
-- Operating weekly defaults intentionally do not occupy past dates. Keep this
-- scenario on next KST Monday and preserve every relative day/weekday, including
-- timestamps inside JSON. The explicit 2020 fixture below remains historical.
create function pg_temp.fixture_date(day_offset integer) returns date
language sql stable as $f$
 select date_trunc('week',now() at time zone 'Asia/Seoul')::date + 7 + day_offset
$f$;
create function pg_temp.fixture_jsonb(payload text) returns jsonb
language plpgsql stable as $f$
declare marker text[];
begin
 for marker in select regexp_matches(payload,'@date\((-?[0-9]+)\)@','g') loop
  payload:=replace(payload,'@date('||marker[1]||')@',pg_temp.fixture_date(marker[1]::integer)::text);
 end loop;
 return payload::jsonb;
end
$f$;
update public.classes set textbook_ids='[]' where false;
select ok(not exists(select 1 from pg_locks where pid=pg_backend_pid() and locktype='advisory'),'unrelated textbook metadata takes no operating lock');
create temporary table no_send_before as select (select count(*) from dashboard_private.notification_events) events,(select count(*) from dashboard_private.notification_deliveries) deliveries,(select count(*) from public.student_class_enrollment_history) history;
insert into dashboard_private.continuous_class_schedule_runtime(singleton,version) values(true,1) on conflict(singleton) do update set version=1;
insert into auth.users(id,instance_id,aud,role,email,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values ('ad240000-0000-4000-8000-000000000901','00000000-0000-0000-0000-000000000000','authenticated','authenticated','task4@test.invalid','{}','{}',now(),now());
insert into public.profiles(id,role,name) values('ad240000-0000-4000-8000-000000000901','admin','운영 검증') on conflict(id) do update set role='admin';
insert into public.teacher_catalogs(id,name,subjects) values ('ad240000-0000-4000-8000-000000000101','운영 A',array['영어','수학']),('ad240000-0000-4000-8000-000000000102','운영 B',array['영어','수학']);
insert into public.classroom_catalogs(id,name,subjects) values ('ad240000-0000-4000-8000-000000000201','운영 1',array['영어','수학']),('ad240000-0000-4000-8000-000000000202','운영 2',array['영어','수학']);
insert into public.classes(id,name,subject,status,schedule_storage_mode,schedule,teacher,room,schedule_plan) values
('ad240000-0000-4000-8000-000000000301','영어 운영','영어','수강','normalized','월 09:00-10:00','운영 A','운영 1','{}'),
('ad240000-0000-4000-8000-000000000302','수학 운영','수학','수강','normalized','화 11:00-12:00','운영 B','운영 2','{}'),
('ad240000-0000-4000-8000-000000000303','수학 준비','수학','개강 준비','legacy','월 09:30-10:30','운영 A','운영 2','{}');
select set_config('app.class_schedule_mutation','release2-rpc',true);
insert into public.class_schedule_slots(id,class_id,weekday,start_time,end_time,teacher_catalog_id,teacher_name,classroom_catalog_id,classroom_name) values
('ad240000-0000-4000-8000-000000000401','ad240000-0000-4000-8000-000000000301',1,'09:00','10:00','ad240000-0000-4000-8000-000000000101','운영 A','ad240000-0000-4000-8000-000000000201','운영 1'),
('ad240000-0000-4000-8000-000000000402','ad240000-0000-4000-8000-000000000302',2,'11:00','12:00','ad240000-0000-4000-8000-000000000102','운영 B','ad240000-0000-4000-8000-000000000202','운영 2');
set constraints all immediate;
set constraints all deferred;
select set_config('request.jwt.claim.sub','ad240000-0000-4000-8000-000000000901',true);
create function pg_temp.direct_write(q text) returns void language plpgsql as $$begin execute q; set constraints all immediate; set constraints all deferred; end$$;
savepoint overlap_legacy_activation;
select lives_ok($q$select pg_temp.direct_write($w$update public.classes set status='수강' where id='ad240000-0000-4000-8000-000000000303'$w$)$q$,'save-first allows legacy status activation with teacher overlap across subjects');
rollback to savepoint overlap_legacy_activation;
release savepoint overlap_legacy_activation;
savepoint overlap_defaults_room;
select lives_ok($q$select public.save_class_schedule_defaults_v1('ad240000-0000-4000-8000-000000000302',0,'[{"id":"ad240000-0000-4000-8000-000000000402","weekday":1,"startTime":"09:30","endTime":"10:30","teacherCatalogId":"ad240000-0000-4000-8000-000000000102","classroomCatalogId":"ad240000-0000-4000-8000-000000000201","sortOrder":0}]','ad240000-0000-4000-8000-000000000501')$q$,'save-first allows defaults RPC room-only overlap');
rollback to savepoint overlap_defaults_room;
release savepoint overlap_defaults_room;
savepoint overlap_direct_makeup;
select lives_ok($q$select pg_temp.direct_write($w$insert into public.class_lesson_sessions(class_id,session_key,session_date,schedule_state,start_time,end_time,teacher_catalog_id,classroom_catalog_id,origin) values('ad240000-0000-4000-8000-000000000302','conflict',pg_temp.fixture_date(0),'makeup','09:30','10:30','ad240000-0000-4000-8000-000000000101','ad240000-0000-4000-8000-000000000202','manual')$w$)$q$,'save-first allows direct dated makeup overlapping effective weekly teacher');
rollback to savepoint overlap_direct_makeup;
release savepoint overlap_direct_makeup;
select throws_ok($q$select public.initialize_new_class_schedule_v1('ad240000-0000-4000-8000-000000000303',999,'bad','[]','ad240000-0000-4000-8000-000000000502')$q$,'P0001','class_schedule_stale','initialize stale uses domain SQLSTATE');
select throws_ok($q$select public.preview_class_lesson_session_generation_v1('ad240000-0000-4000-8000-000000000301',999,pg_temp.fixture_date(-4),pg_temp.fixture_date(2))$q$,'P0001','class_schedule_stale','preview stale uses domain SQLSTATE');
select throws_ok($q$select public.generate_class_lesson_sessions_v1('ad240000-0000-4000-8000-000000000301',999,pg_temp.fixture_date(-4),pg_temp.fixture_date(2),'ad240000-0000-4000-8000-000000000503',null)$q$,'P0001','class_schedule_stale','generation stale uses domain SQLSTATE');

-- Remaining final stale producers, with actual calls (not source string checks).
insert into public.class_lesson_sessions(id,class_id,session_key,source_schedule_slot_id,session_date,schedule_state,start_time,end_time,teacher_catalog_id,classroom_catalog_id,origin) values('ad240000-0000-4000-8000-000000000601','ad240000-0000-4000-8000-000000000301','authority','ad240000-0000-4000-8000-000000000401',pg_temp.fixture_date(0),'skipped',null,null,null,null,'default');
set constraints all immediate; set constraints all deferred;
select throws_ok($q$select public.save_class_lesson_session_v1('ad240000-0000-4000-8000-000000000601',999,'skipped',pg_temp.fixture_date(0),null,null,null,null,'','','','ad240000-0000-4000-8000-000000000504')$q$,'P0001','class_schedule_stale','session stale uses domain SQLSTATE');
select throws_ok($q$select public.save_class_lesson_content_v1('ad240000-0000-4000-8000-000000000301','bad','{}','ad240000-0000-4000-8000-000000000505')$q$,'P0001','class_schedule_stale','content stale uses domain SQLSTATE');
select throws_ok($q$select public.backfill_class_schedule_shadow_v1('ad240000-0000-4000-8000-000000000303','bad','[]','[]','ad240000-0000-4000-8000-000000000506')$q$,'P0001','class_schedule_stale','backfill stale uses domain SQLSTATE');
update public.classes set schedule_storage_mode='shadow' where id='ad240000-0000-4000-8000-000000000303';
select throws_ok($q$select public.verify_class_schedule_shadow_v1('ad240000-0000-4000-8000-000000000303','bad')$q$,'P0001','class_schedule_stale','verify stale uses domain SQLSTATE');
select throws_ok($q$select public.activate_class_schedule_storage_v1('ad240000-0000-4000-8000-000000000303',999,'bad','ad240000-0000-4000-8000-000000000507')$q$,'P0001','class_schedule_stale','activate stale uses domain SQLSTATE');
select is((select count(*)::int from dashboard_private.timetable_effective_date_v1(dashboard_private.read_timetable_operating_reference_v1(),pg_temp.fixture_date(0)) x where x->>'classId'='ad240000-0000-4000-8000-000000000301'),0,'skipped source-slot/date replaces weekly default with no reservation');
select lives_ok($q$select pg_temp.direct_write($w$insert into public.class_lesson_sessions(id,class_id,session_key,session_date,schedule_state,start_time,end_time,teacher_catalog_id,classroom_catalog_id,origin) values('ad240000-0000-4000-8000-000000000602','ad240000-0000-4000-8000-000000000302','safe-skipped',pg_temp.fixture_date(0),'makeup','09:30','10:00','ad240000-0000-4000-8000-000000000101','ad240000-0000-4000-8000-000000000202','manual')$w$)$q$,'actual makeup can use a date released by skipped authoritative session');
savepoint overlap_delete_skipped;
select lives_ok($q$select pg_temp.direct_write($w$delete from public.class_lesson_sessions where id='ad240000-0000-4000-8000-000000000601'$w$)$q$,'save-first allows removing skipped override exposing an overlapping default');
rollback to savepoint overlap_delete_skipped;
release savepoint overlap_delete_skipped;
-- Isolate the accepted manual input so later preset and makeup fixtures keep
-- their original source rows and revisions; those workflows remain strict.
savepoint manual_session_input;
select lives_ok($q$select public.save_class_lesson_session_v1('ad240000-0000-4000-8000-000000000601',0,'active',pg_temp.fixture_date(0),'09:00','10:00','ad240000-0000-4000-8000-000000000101','ad240000-0000-4000-8000-000000000201','','','','ad240000-0000-4000-8000-000000000508')$q$,'session RPC accepts the requested dated restoration despite another occupancy');
select ok((select schedule_state='active' and start_time='09:00'::time and end_time='10:00'::time
 and teacher_catalog_id='ad240000-0000-4000-8000-000000000101'::uuid
 and classroom_catalog_id='ad240000-0000-4000-8000-000000000201'::uuid and revision=1
 from public.class_lesson_sessions where id='ad240000-0000-4000-8000-000000000601'),
 'accepted restoration keeps the exact input and advances its existing revision');
set constraints all immediate;set constraints all deferred;
rollback to manual_session_input;
release savepoint manual_session_input;
select lives_ok($q$select public.save_class_lesson_session_v1('ad240000-0000-4000-8000-000000000601',0,'exception',pg_temp.fixture_date(0),'08:00','09:00','ad240000-0000-4000-8000-000000000101','ad240000-0000-4000-8000-000000000201','','','','ad240000-0000-4000-8000-000000000509')$q$,'exception session uses exact half-open safe interval');
select is((select count(*)::int from dashboard_private.timetable_effective_date_v1(dashboard_private.read_timetable_operating_reference_v1(),pg_temp.fixture_date(0)) x where x->>'classId'='ad240000-0000-4000-8000-000000000301'),1,'actual exception replaces weekly source reservation once');
set constraints all immediate; set constraints all deferred;
select lives_ok($q$select public.update_class_operational_v1('ad240000-0000-4000-8000-000000000303','{"schedule":"금 15:00-16:00","teacher":"운영 B","room":"운영 2","status":"수강"}','ad240000-0000-4000-8000-000000000510')$q$,'gateway updates legacy defaults and status atomically');
savepoint manual_legacy_input;
select lives_ok($q$select public.update_class_operational_v1('ad240000-0000-4000-8000-000000000303',pg_temp.fixture_jsonb('{"schedule_plan":{"sessions":[{"id":"l1","date":"@date(1)@","startTime":"11:30","endTime":"12:30","teacherName":"운영 B","classroomName":"운영 1"}]}}'),'ad240000-0000-4000-8000-000000000511','{}')$q$,'legacy schedule_plan-only input accepts the selected dated teacher despite a collision');
select is((select schedule_plan from public.classes where id='ad240000-0000-4000-8000-000000000303'),
 pg_temp.fixture_jsonb('{"sessions":[{"id":"l1","date":"@date(1)@","startTime":"11:30","endTime":"12:30","teacherName":"운영 B","classroomName":"운영 1"}]}'),
 'legacy schedule-plan input reads back exactly as submitted');
set constraints all immediate;set constraints all deferred;
rollback to manual_legacy_input;
release savepoint manual_legacy_input;
select throws_ok($q$select public.update_class_operational_v1('ad240000-0000-4000-8000-000000000303','{"schedule_plan":{"sessions":[]}}','ad240000-0000-4000-8000-000000000512','{"changed":true}')$q$,'P0001','class_schedule_stale','legacy gateway detects stale source JSON');
select throws_ok($q$select public.update_class_operational_v1('ad240000-0000-4000-8000-000000000303','{"schedule":"판독 불가"}','ad240000-0000-4000-8000-000000000513')$q$,'22023','class_schedule_validation','malformed new basic schedule input is rejected without inspecting historical occupancy');
savepoint overlap_unresolved_defaults;
select lives_ok($q$select public.save_class_schedule_defaults_v1('ad240000-0000-4000-8000-000000000301',0,'[{"id":"ad240000-0000-4000-8000-000000000401","weekday":1,"startTime":"09:00","endTime":"10:00","teacherCatalogId":null,"classroomCatalogId":null,"sortOrder":0}]','ad240000-0000-4000-8000-000000000514')$q$,'save-first allows active normalized defaults with unresolved resources');
rollback to savepoint overlap_unresolved_defaults;
release savepoint overlap_unresolved_defaults;
set constraints all immediate; set constraints all deferred;
-- Seed an explicitly pre-existing conflicting pair, then seal fixture baseline.
update public.class_schedule_slots set weekday=1,start_time='09:30',end_time='10:30',teacher_catalog_id='ad240000-0000-4000-8000-000000000101' where id='ad240000-0000-4000-8000-000000000402';
update dashboard_private.timetable_operating_write_baselines set reference=dashboard_private.read_timetable_operating_reference_v1();
set constraints all immediate; set constraints all deferred;
select lives_ok($q$select public.update_class_operational_v1('ad240000-0000-4000-8000-000000000302','{"name":"수학 이름 수정"}','ad240000-0000-4000-8000-000000000515')$q$,'existing conflict permits metadata-only edit');
savepoint overlap_changed_coords;
select lives_ok($q$select pg_temp.direct_write($w$update public.class_schedule_slots set start_time='09:45' where id='ad240000-0000-4000-8000-000000000402'$w$)$q$,'save-first allows changed overlapping coordinates');
rollback to savepoint overlap_changed_coords;
release savepoint overlap_changed_coords;
select lives_ok($q$select public.update_class_operational_v1('ad240000-0000-4000-8000-000000000303','{"schedule":"금 16:00-17:00"}','ad240000-0000-4000-8000-000000000516')$q$,'unrelated safe occupancy edit preserves existing conflict');
select lives_ok($q$select pg_temp.direct_write($w$update public.class_schedule_slots set start_time='10:00',end_time='11:00' where id='ad240000-0000-4000-8000-000000000402'$w$)$q$,'existing overlap can be repaired to adjacent safe time');
select is((select count(*)::int from dashboard_private.timetable_operating_write_baselines),0,'deferred flush cleans baseline after multiple RPCs');
select lives_ok($q$select pg_temp.direct_write($w$update public.classes set schedule='irrelevant' where false$w$)$q$,'zero-row guarded statement is harmless');
select is((select count(*)::int from dashboard_private.timetable_operating_write_baselines),0,'zero-row statement baseline is cleaned');
set constraints all immediate;
select lives_ok($q$update public.classes set schedule='금 17:00-18:00' where id='ad240000-0000-4000-8000-000000000303'$q$,'immediate constraints support safe subsequent statement');
savepoint overlap_immediate_stmt;
select lives_ok($q$update public.classes set schedule='월 09:30-10:30',teacher='운영 A' where id='ad240000-0000-4000-8000-000000000303'$q$,'save-first allows overlapping statement under immediate constraints');
rollback to savepoint overlap_immediate_stmt;
release savepoint overlap_immediate_stmt;
select is((select count(*)::int from dashboard_private.timetable_operating_write_baselines),0,'save-first leaves no baseline');
set constraints all deferred;
set local role authenticated;
select is(public.get_timetable_operational_reference_v1()->>'datedComplete','true','authenticated authorized reference includes complete dated contract');
select ok((public.get_timetable_operational_reference_v1()#>>'{shadowSlots,0,id}') like 'live:%','shadow identity is class and source slot based');
select throws_ok($q$select * from dashboard_private.timetable_operating_write_baselines$q$,'42501',null,'authenticated cannot read or forge guard baseline');
select lives_ok($q$select public.update_class_operational_v1('ad240000-0000-4000-8000-000000000303','{"name":"인증 저장"}','ad240000-0000-4000-8000-000000000517')$q$,'gateway works as actual authenticated role');
reset role;
set local role anon;
select throws_ok($q$select public.get_timetable_operational_reference_v1()$q$,'42501',null,'anon cannot read operating reference');
select throws_ok($q$select public.update_class_operational_v1('ad240000-0000-4000-8000-000000000303','{}','ad240000-0000-4000-8000-000000000518')$q$,'42501',null,'anon cannot mutate operating gateway');
reset role;


-- Generation from preparing classes is still real dated occupancy.
insert into public.classes(id,name,subject,status,schedule_storage_mode,schedule_plan) values('ad240000-0000-4000-8000-000000000304','준비 생성','영어','개강 준비','normalized','{}');
insert into public.class_schedule_slots(id,class_id,weekday,start_time,end_time,teacher_catalog_id,classroom_catalog_id) values('ad240000-0000-4000-8000-000000000404','ad240000-0000-4000-8000-000000000304',1,'09:30','10:30','ad240000-0000-4000-8000-000000000101','ad240000-0000-4000-8000-000000000202');
set constraints all immediate;set constraints all deferred;
savepoint manual_generation_input;
select lives_ok($q$select public.generate_class_lesson_sessions_v1('ad240000-0000-4000-8000-000000000304',0,pg_temp.fixture_date(7),pg_temp.fixture_date(7),'ad240000-0000-4000-8000-000000000519')$q$,'generation accepts the requested class dates despite another dated occupancy');
select ok((select count(*)=1 and bool_and(session_date=pg_temp.fixture_date(7)
 and start_time='09:30'::time and end_time='10:30'::time)
 from public.class_lesson_sessions where class_id='ad240000-0000-4000-8000-000000000304'),
 'accepted generation preserves the requested date and source times');
set constraints all immediate;set constraints all deferred;
rollback to manual_generation_input;
release savepoint manual_generation_input;
update public.class_schedule_slots set start_time='12:00',end_time='13:00' where id='ad240000-0000-4000-8000-000000000404';
select lives_ok($q$select public.generate_class_lesson_sessions_v1('ad240000-0000-4000-8000-000000000304',0,pg_temp.fixture_date(7),pg_temp.fixture_date(7),'ad240000-0000-4000-8000-000000000520')$q$,'safe generation retains existing projection and receipt behavior');
select is((select count(*)::int from public.class_lesson_sessions where class_id='ad240000-0000-4000-8000-000000000304'),1,'safe generation creates exactly one session after the isolated input case');
-- Closing releases all future types, including explicit makeup, without
-- deleting the source history. A pre-close dated makeup remains historical.
insert into public.class_lesson_sessions(id,class_id,session_key,session_date,schedule_state,start_time,end_time,teacher_catalog_id,classroom_catalog_id,origin)
values('ad240000-0000-4000-8000-000000000699','ad240000-0000-4000-8000-000000000302','past-close-history',pg_temp.fixture_date(-21),'makeup','08:00','09:00','ad240000-0000-4000-8000-000000000102','ad240000-0000-4000-8000-000000000202','manual');
create temp table close_makeup_before as select jsonb_agg(to_jsonb(s) order by id) rows
from public.class_lesson_sessions s where class_id='ad240000-0000-4000-8000-000000000302';
select set_config('app.class_close_mutation','v1',true);
update public.classes set status='종강' where id='ad240000-0000-4000-8000-000000000302';
set constraints all immediate;set constraints all deferred;
select is((select count(*)::int from dashboard_private.timetable_effective_date_v1(dashboard_private.read_timetable_operating_reference_v1(),pg_temp.fixture_date(0)) x where x->>'classId'='ad240000-0000-4000-8000-000000000302'),0,'closed class releases future actual makeup occupancy');
select is((select count(*)::int from dashboard_private.timetable_effective_date_v1(dashboard_private.read_timetable_operating_reference_v1(),pg_temp.fixture_date(-21)) x where x->>'classId'='ad240000-0000-4000-8000-000000000302'),1,'closed class preserves pre-close dated makeup occupancy');
select is((select jsonb_agg(to_jsonb(s) order by id) from public.class_lesson_sessions s where class_id='ad240000-0000-4000-8000-000000000302'),(select rows from close_makeup_before),'closing projection preserves raw makeup history');
select is((select count(*)::int from dashboard_private.timetable_effective_date_v1(dashboard_private.read_timetable_operating_reference_v1(),pg_temp.fixture_date(0)) x where x->>'classId'='ad240000-0000-4000-8000-000000000301'),1,'closing one class preserves other active occupancy');
-- Target-period plan placement and the server snapshot use the same authority.
select public.mutate_timetable_plan_v1(pg_temp.fixture_jsonb('{"operation":"create","planId":"ad240000-0000-4000-8000-000000000701","name":"기간 계획","targetStartDate":"@date(0)@","targetEndDate":"@date(0)@","requestKey":"period-plan"}'));
create function pg_temp.plan_cmd(n int,a int,b int) returns jsonb language sql as $f$
select jsonb_build_object('operation','save','planId','ad240000-0000-4000-8000-000000000701','expectedMetaRevision',0,'expectedShadowFingerprint',public.get_timetable_plan_revision_v1('ad240000-0000-4000-8000-000000000701')->>'shadowFingerprint','expectedItemRevision',null,'requestKey','period-'||n,'item',jsonb_build_object('id',('ad240000-0000-4000-8000-'||lpad(n::text,12,'0')),'planId','ad240000-0000-4000-8000-000000000701','name','날짜 초안','subject','영어','subjectAreaKey',null,'grade','중2','capacity',12,'tuition',100,'defaultTeacherId','ad240000-0000-4000-8000-000000000101','defaultClassroomId','ad240000-0000-4000-8000-000000000201','durationMinutes',b-a,'pendingSlots','[]'::jsonb),'slots',jsonb_build_array(jsonb_build_object('id',('ad240000-0000-4000-8000-'||lpad((n+100)::text,12,'0')),'itemId',('ad240000-0000-4000-8000-'||lpad(n::text,12,'0')),'planId','ad240000-0000-4000-8000-000000000701','weekday',1,'startMinute',a,'endMinute',b,'teacherId','ad240000-0000-4000-8000-000000000101','classroomId','ad240000-0000-4000-8000-000000000201','sourceSlotId',null)))
$f$;
set local role authenticated;
savepoint independent_preset;
select lives_ok($q$select public.mutate_timetable_plan_item_v1(pg_temp.plan_cmd(711,540,560))$q$,'preset weekly placement ignores operating weekly default');
rollback to independent_preset;
select lives_ok($q$select public.mutate_timetable_plan_item_v1(pg_temp.plan_cmd(714,1020,1040))$q$,'period plan saves safe weekly and dated position');
select throws_ok($q$select public.mutate_timetable_plan_v1(pg_temp.fixture_jsonb('{"operation":"rename","planId":"ad240000-0000-4000-8000-000000000701","expectedMetaRevision":0,"name":"기간","targetStartDate":"@date(0)@","requestKey":"half-period"}'))$q$,'22023','timetable_invalid','half-specified target period is rejected');
savepoint independent_preset;
select lives_ok($q$select public.mutate_timetable_plan_item_v1(pg_temp.plan_cmd(712,510,530))$q$,'preset placement ignores operating dated exception');
rollback to independent_preset;
savepoint independent_preset;
select lives_ok($q$select public.mutate_timetable_plan_item_v1(pg_temp.plan_cmd(713,570,590))$q$,'preset placement ignores operating makeup');
rollback to independent_preset;
reset role;
-- Future drafts never reserve operating resources.
select lives_ok($q$select public.update_class_operational_v1('ad240000-0000-4000-8000-000000000303','{"schedule":"월 17:00-17:20","teacher":"운영 A","room":"운영 1"}','ad240000-0000-4000-8000-000000000521')$q$,'safe operating update ignores future plan draft occupancy');
-- Normalized makeup adapter resolves only a unique exact room name and uses KST.
insert into public.makeup_requests(id,status,subject,approval_group,requester_id,class_id,class_name,request_kind,original_lesson_session_id,original_lesson_session_revision,makeup_slots)
select 'ad240000-0000-4000-8000-000000000801','approval_pending','영어','english','ad240000-0000-4000-8000-000000000901','ad240000-0000-4000-8000-000000000304','준비 생성','makeup_only',id,revision,pg_temp.fixture_jsonb('[{"startAt":"@date(7)@T09:30:00+09:00","endAt":"@date(7)@T10:00:00+09:00","classroom":"운영 2"}]') from public.class_lesson_sessions where class_id='ad240000-0000-4000-8000-000000000304';
create function pg_temp.apply_makeup() returns void language plpgsql as $f$begin perform dashboard_private.apply_normalized_makeup_effect_v1('ad240000-0000-4000-8000-000000000801','ad240000-0000-4000-8000-000000000304','[]');set constraints all immediate;set constraints all deferred;end$f$;
savepoint overlap_makeup_kst;
select lives_ok($q$select pg_temp.apply_makeup()$q$,'save-first allows normalized makeup overlapping at KST time');
rollback to savepoint overlap_makeup_kst;
release savepoint overlap_makeup_kst;
update public.makeup_requests set makeup_slots=pg_temp.fixture_jsonb('[{"startAt":"@date(7)@T14:00:00+09:00","endAt":"@date(7)@T15:00:00+09:00","classroom":"unknown"}]') where id='ad240000-0000-4000-8000-000000000801';
savepoint overlap_makeup_unknown_room;
select lives_ok($q$select pg_temp.apply_makeup()$q$,'save-first allows normalized makeup with unresolved room');
rollback to savepoint overlap_makeup_unknown_room;
release savepoint overlap_makeup_unknown_room;
update public.makeup_requests set makeup_slots=pg_temp.fixture_jsonb('[{"startAt":"@date(7)@T14:00:00+09:00","endAt":"@date(7)@T15:00:00+09:00","classroom":"운영 2"}]') where id='ad240000-0000-4000-8000-000000000801';
select lives_ok($q$select pg_temp.apply_makeup()$q$,'normalized makeup adapter accepts unique exact room');
select is((select classroom_catalog_id from public.class_lesson_sessions where class_id='ad240000-0000-4000-8000-000000000304' and schedule_state='makeup'),'ad240000-0000-4000-8000-000000000202'::uuid,'makeup stores exact stable room ID');
select is((select start_time from public.class_lesson_sessions where class_id='ad240000-0000-4000-8000-000000000304' and schedule_state='makeup'),'14:00'::time,'makeup KST start preserved independently of DB timezone');
select lives_ok($q$select pg_temp.direct_write($w$select dashboard_private.revert_normalized_makeup_effect_v1('ad240000-0000-4000-8000-000000000801','ad240000-0000-4000-8000-000000000304')$w$)$q$,'normalized revert remains guarded and restores original active session');
select is((select count(*)::int from public.class_lesson_sessions where class_id='ad240000-0000-4000-8000-000000000304'),1,'makeup revert preserves original session history identity');

set local timezone='UTC';
update public.makeup_requests set original_lesson_session_revision=(select revision from public.class_lesson_sessions where id=original_lesson_session_id),makeup_slots=pg_temp.fixture_jsonb('[{"startAt":"@date(8)@T00:30:00+09:00","endAt":"@date(8)@T01:00:00+09:00","classroom":"운영 2"}]') where id='ad240000-0000-4000-8000-000000000801';
select lives_ok($q$select pg_temp.apply_makeup()$q$,'early KST makeup works when UTC instant is previous date');
select is((select session_date from public.class_lesson_sessions where class_id='ad240000-0000-4000-8000-000000000304' and schedule_state='makeup'),pg_temp.fixture_date(8)::date,'early KST session keeps local date');
select pg_temp.direct_write($w$select dashboard_private.revert_normalized_makeup_effect_v1('ad240000-0000-4000-8000-000000000801','ad240000-0000-4000-8000-000000000304')$w$);
update public.makeup_requests set original_lesson_session_revision=(select revision from public.class_lesson_sessions where id=original_lesson_session_id),makeup_slots=pg_temp.fixture_jsonb('[{"startAt":"@date(8)@T23:30:00+09:00","endAt":"@date(9)@T00:00:00+09:00","classroom":"운영 2"}]') where id='ad240000-0000-4000-8000-000000000801';
select lives_ok($q$select pg_temp.apply_makeup()$q$,'KST 23:30 to next midnight is represented on start date');
select is((select end_time from public.class_lesson_sessions where class_id='ad240000-0000-4000-8000-000000000304' and schedule_state='makeup'),'24:00'::time,'midnight endpoint remains legal 1440 minutes');
select pg_temp.direct_write($w$select dashboard_private.revert_normalized_makeup_effect_v1('ad240000-0000-4000-8000-000000000801','ad240000-0000-4000-8000-000000000304')$w$);
update public.makeup_requests set original_lesson_session_revision=(select revision from public.class_lesson_sessions where id=original_lesson_session_id),makeup_slots=pg_temp.fixture_jsonb('[{"startAt":"@date(8)@T23:30:00+09:00","endAt":"@date(9)@T00:30:00+09:00","classroom":"운영 2"}]') where id='ad240000-0000-4000-8000-000000000801';
select throws_ok($q$select pg_temp.apply_makeup()$q$,'22023','class_schedule_validation','cross-midnight interior requires separate slots');
-- Legacy calendar effects follow the same final-state guard.
create function pg_temp.legacy_effect(p_date text) returns void language plpgsql as $f$
begin
 perform dashboard_private.notification_apply_makeup_calendar_effects_legacy_v1('ad240000-0000-4000-8000-000000000801','ad240000-0000-4000-8000-000000000303','{}',jsonb_build_object('sessions',jsonb_build_array(jsonb_build_object('id','legacy-effect','date',p_date,'scheduleState','makeup','startTime','09:30','endTime','10:00','teacherName','운영 A','classroomName','운영 1'))),'ad240000-0000-4000-8000-000000000851',null,'[]',jsonb_build_array(jsonb_build_object('id','ad240000-0000-4000-8000-000000000851','title','fixture','date',p_date,'type','팁스','grade','all','note','[[TIPS_MAKEUP]] ad240000-0000-4000-8000-000000000801')));
 set constraints all immediate;set constraints all deferred;
end $f$;
savepoint overlap_legacy_effect;
select lives_ok($q$select pg_temp.legacy_effect(pg_temp.fixture_date(7)::text)$q$,'save-first allows legacy makeup effect with teacher overlap');
rollback to savepoint overlap_legacy_effect;
release savepoint overlap_legacy_effect;
select is((select count(*)::int from public.academic_events where id='ad240000-0000-4000-8000-000000000851'),0,'rolled-back legacy effect leaves no calendar event');
select lives_ok($q$select pg_temp.legacy_effect(pg_temp.fixture_date(8)::text)$q$,'legacy safe dated effect remains supported');
select lives_ok($q$select pg_temp.direct_write($w$select dashboard_private.notification_revert_makeup_calendar_effects_legacy_v1('ad240000-0000-4000-8000-000000000801','ad240000-0000-4000-8000-000000000303','{}',(select schedule_plan from public.classes where id='ad240000-0000-4000-8000-000000000303'),'ad240000-0000-4000-8000-000000000851',null,'[]')$w$)$q$,'legacy revert restores original and guarded calendar state');
-- Content projection needs global-before-class ordering, but produces no changed occupancy signal.
create temporary table content_signal_before as select change_sequence from public.timetable_invalidation_signals where id='operating';
select lives_ok($q$select public.save_class_lesson_content_v1('ad240000-0000-4000-8000-000000000301',(select dashboard_private.continuous_class_schedule_content_hash_v1(schedule_plan) from public.classes where id='ad240000-0000-4000-8000-000000000301'),'{"textbooks":[]}','ad240000-0000-4000-8000-000000000522')$q$,'content-only mixed projection keeps existing contract');
set constraints all immediate;set constraints all deferred;
select ok((select change_sequence from public.timetable_invalidation_signals where id='operating')>=(select change_sequence from content_signal_before),'content-only projection advances or preserves operating invalidation signal');
create temporary table catalog_signal_before as select change_sequence from public.timetable_invalidation_signals where id='operating';
update public.classroom_catalogs set is_visible=false where id='ad240000-0000-4000-8000-000000000202';
set constraints all immediate;set constraints all deferred;
select ok((select change_sequence from public.timetable_invalidation_signals where id='operating')>(select change_sequence from catalog_signal_before),'resource catalog changes emit sanitized operating invalidation');
select is((select count(*)::int from dashboard_private.timetable_operating_write_baselines),0,'all final guard baselines cleaned');
select is((select count(*) from dashboard_private.notification_events),(select events from no_send_before),'schedule guards do not create notification events');
select is((select count(*) from dashboard_private.notification_deliveries),(select deliveries from no_send_before),'schedule guards do not enqueue deliveries');
select is((select count(*) from public.student_class_enrollment_history),(select history from no_send_before),'schedule guards preserve student enrollment history');

savepoint overlap_sourceless;
select lives_ok($q$select pg_temp.direct_write($w$insert into public.class_lesson_sessions(class_id,session_key,session_date,schedule_state,start_time,end_time,teacher_catalog_id,classroom_catalog_id,origin) values('ad240000-0000-4000-8000-000000000301','source-less',pg_temp.fixture_date(14),'active','09:00','10:00','ad240000-0000-4000-8000-000000000101','ad240000-0000-4000-8000-000000000201','legacy')$w$)$q$,'save-first allows source-less overlapping session');
rollback to savepoint overlap_sourceless;
release savepoint overlap_sourceless;
set local role authenticated;
savepoint overlap_auth_create;
select lives_ok($q$select pg_temp.direct_write($w$select public.create_class_with_group_memberships_v1('{"id":"ad240000-0000-4000-8000-000000000306","name":"생성 충돌","subject":"영어","grade":"중1","status":"수강","schedule":"월 09:30-10:00","teacher":"운영 A","room":"운영 1"}','{}')$w$)$q$,'save-first allows authenticated create gateway with overlapping legacy occupancy');
rollback to savepoint overlap_auth_create;
release savepoint overlap_auth_create;
reset role;
-- Explicit synthetic pre-existing ambiguous dated data, not a newly admitted write.
insert into public.classes(id,name,subject,status,schedule_plan) values('ad240000-0000-4000-8000-000000000305','기존 미해결','영어','개강 준비','{"sessions":[{"id":"unresolved","date":"not-a-date","startTime":"09:00"}]}');
update dashboard_private.timetable_operating_write_baselines set reference=dashboard_private.read_timetable_operating_reference_v1();
set constraints all immediate;set constraints all deferred;
select is(public.get_timetable_plan_v1('ad240000-0000-4000-8000-000000000701')->>'complete','true','bounded preset remains complete independently of unresolved operating data');
select is(public.get_timetable_plan_revision_v1('ad240000-0000-4000-8000-000000000701')->>'complete','true','revision poll agrees with bounded snapshot completeness');
select lives_ok($q$select public.update_class_operational_v1('ad240000-0000-4000-8000-000000000303','{"schedule":"금 20:00-21:00"}','ad240000-0000-4000-8000-000000000523')$q$,'unscoped old dated input does not block explicit basic schedule changes');
select lives_ok($q$select public.update_class_operational_v1('ad240000-0000-4000-8000-000000000305','{"name":"미해결 이름 변경"}','ad240000-0000-4000-8000-000000000524')$q$,'existing unresolved data allows metadata-only edit');
-- Review regression: explicitly seed pre-existing malformed data, without admitting it as a new client write.
create function pg_temp.seed_review_sessions(p_sessions jsonb) returns void language plpgsql as $f$
begin
 update public.classes set schedule_plan=jsonb_build_object('sessions',p_sessions) where id='ad240000-0000-4000-8000-000000000305';
 update dashboard_private.timetable_operating_write_baselines set reference=dashboard_private.read_timetable_operating_reference_v1();
 set constraints all immediate; set constraints all deferred;
end $f$;
select lives_ok($q$select pg_temp.seed_review_sessions('[{"id": "past", "date": "2020-01-06", "startTime": "09:00", "endTime": "10:00", "teacherName": "unknown", "classroomName": "운영 1"}]')$q$,'past unresolved fixture remains readable');
select is((select value->>'date' from jsonb_array_elements(public.get_timetable_operational_reference_v1()->'datedUnresolvedOccupancies') where value->>'classId'='ad240000-0000-4000-8000-000000000305'),'2020-01-06'::text,'past blocker retains independently known date');
select is(public.get_timetable_plan_v1('ad240000-0000-4000-8000-000000000701')->>'complete','true','past get_timetable_plan_v1 scopes completeness to review period');
select is(public.get_timetable_plan_revision_v1('ad240000-0000-4000-8000-000000000701')->>'complete','true','past get_timetable_plan_revision_v1 scopes completeness to review period');
select lives_ok($q$select pg_temp.direct_write($w$update public.classes set schedule='월 18:00-19:00' where id='ad240000-0000-4000-8000-000000000303'$w$)$q$,'past blocker allows unrelated new operating occupancy');
select lives_ok($q$select pg_temp.seed_review_sessions(pg_temp.fixture_jsonb('[{"id": "inside", "date": "@date(0)@", "startTime": "09:00", "endTime": "10:00", "teacherName": "unknown", "classroomName": "운영 1"}]'))$q$,'inside unresolved fixture remains readable');
select is((select value->>'date' from jsonb_array_elements(public.get_timetable_operational_reference_v1()->'datedUnresolvedOccupancies') where value->>'classId'='ad240000-0000-4000-8000-000000000305'),pg_temp.fixture_date(0)::text,'inside blocker retains independently known date');
select is(public.get_timetable_plan_v1('ad240000-0000-4000-8000-000000000701')->>'complete','true','inside get_timetable_plan_v1 ignores operating uncertainty in review period');
select is(public.get_timetable_plan_revision_v1('ad240000-0000-4000-8000-000000000701')->>'complete','true','inside get_timetable_plan_revision_v1 ignores operating uncertainty in review period');
select lives_ok($q$select pg_temp.direct_write($w$update public.classes set schedule='월 19:00-20:00' where id='ad240000-0000-4000-8000-000000000303'$w$)$q$,'inside date with morning uncertainty allows unrelated evening occupancy');
savepoint overlap_inside_blocker;
select lives_ok($q$select pg_temp.direct_write($w$update public.classes set schedule='월 09:00-10:00' where id='ad240000-0000-4000-8000-000000000303'$w$)$q$,'save-first allows writing over inside blocker interval');
rollback to savepoint overlap_inside_blocker;
release savepoint overlap_inside_blocker;
select lives_ok($q$select pg_temp.seed_review_sessions(pg_temp.fixture_jsonb('[{"id": "outside", "date": "@date(1)@", "startTime": "09:00", "endTime": "10:00", "teacherName": "unknown", "classroomName": "운영 1"}]'))$q$,'outside unresolved fixture remains readable');
select is((select value->>'date' from jsonb_array_elements(public.get_timetable_operational_reference_v1()->'datedUnresolvedOccupancies') where value->>'classId'='ad240000-0000-4000-8000-000000000305'),pg_temp.fixture_date(1)::text,'outside blocker retains independently known date');
select is(public.get_timetable_plan_v1('ad240000-0000-4000-8000-000000000701')->>'complete','true','outside get_timetable_plan_v1 scopes completeness to review period');
select is(public.get_timetable_plan_revision_v1('ad240000-0000-4000-8000-000000000701')->>'complete','true','outside get_timetable_plan_revision_v1 scopes completeness to review period');
select lives_ok($q$select pg_temp.direct_write($w$update public.classes set schedule='월 20:00-21:00' where id='ad240000-0000-4000-8000-000000000303'$w$)$q$,'outside blocker allows unrelated new operating occupancy');
select lives_ok($q$select pg_temp.seed_review_sessions('[{"id": "unknown", "date": "not-a-date", "startTime": "09:00", "endTime": "10:00", "teacherName": "unknown", "classroomName": "운영 1"}]')$q$,'unknown unresolved fixture remains readable');
select is((select value->>'date' from jsonb_array_elements(public.get_timetable_operational_reference_v1()->'datedUnresolvedOccupancies') where value->>'classId'='ad240000-0000-4000-8000-000000000305'),null::text,'unknown blocker retains independently known date');
select is(public.get_timetable_plan_v1('ad240000-0000-4000-8000-000000000701')->>'complete','true','unknown get_timetable_plan_v1 ignores operating uncertainty in review period');
select is(public.get_timetable_plan_revision_v1('ad240000-0000-4000-8000-000000000701')->>'complete','true','unknown get_timetable_plan_revision_v1 ignores operating uncertainty in review period');
select lives_ok($q$select pg_temp.direct_write($w$update public.classes set schedule='월 21:00-22:00' where id='ad240000-0000-4000-8000-000000000303'$w$)$q$,'unknown date retains known morning bounds and allows evening occupancy');
savepoint overlap_unknown_date;
select lives_ok($q$select pg_temp.direct_write($w$update public.classes set schedule='목 09:00-10:00' where id='ad240000-0000-4000-8000-000000000303'$w$)$q$,'save-first allows writing over unknown-date interval');
rollback to savepoint overlap_unknown_date;
release savepoint overlap_unknown_date;
select lives_ok($q$select pg_temp.seed_review_sessions(pg_temp.fixture_jsonb('[{"id": "seconds", "date": "@date(0)@", "startTime": "09:00", "endTime": "10:00:30", "teacherName": "운영 A", "classroomName": "운영 1"}]'))$q$,'legacy 10:00:30 remains diagnostic without rewriting source');
select is((select schedule_plan->'sessions' from public.classes where id='ad240000-0000-4000-8000-000000000305'),pg_temp.fixture_jsonb('[{"id": "seconds", "date": "@date(0)@", "startTime": "09:00", "endTime": "10:00:30", "teacherName": "운영 A", "classroomName": "운영 1"}]')::jsonb,'legacy 10:00:30 source is preserved exactly');
select is((select value->>'date' from jsonb_array_elements(public.get_timetable_operational_reference_v1()->'datedUnresolvedOccupancies') where value->>'classId'='ad240000-0000-4000-8000-000000000305'),pg_temp.fixture_date(0)::text,'legacy 10:00:30 becomes date-scoped blocker');
select is((select count(*) from jsonb_array_elements(public.get_timetable_operational_reference_v1()->'datedSessions') where value->>'classId'='ad240000-0000-4000-8000-000000000305'),0::bigint,'legacy 10:00:30 never becomes truncated canonical minutes');
select is(public.get_timetable_plan_v1('ad240000-0000-4000-8000-000000000701')->>'complete','true','legacy 10:00:30 makes affected preset independent of operating uncertainty');
savepoint overlap_legacy_seconds;
select lives_ok($q$select pg_temp.direct_write($w$update public.classes set schedule='월 10:00-11:00' where id='ad240000-0000-4000-8000-000000000303'$w$)$q$,'save-first allows write adjacent to legacy 10:00:30');
rollback to savepoint overlap_legacy_seconds;
release savepoint overlap_legacy_seconds;
select lives_ok($q$select pg_temp.seed_review_sessions(pg_temp.fixture_jsonb('[{"id": "seconds", "date": "@date(0)@", "startTime": "09:00", "endTime": "10:00:00.125", "teacherName": "운영 A", "classroomName": "운영 1"}]'))$q$,'legacy 10:00:00.125 remains diagnostic without rewriting source');
select is((select schedule_plan->'sessions' from public.classes where id='ad240000-0000-4000-8000-000000000305'),pg_temp.fixture_jsonb('[{"id": "seconds", "date": "@date(0)@", "startTime": "09:00", "endTime": "10:00:00.125", "teacherName": "운영 A", "classroomName": "운영 1"}]')::jsonb,'legacy 10:00:00.125 source is preserved exactly');
select is((select value->>'date' from jsonb_array_elements(public.get_timetable_operational_reference_v1()->'datedUnresolvedOccupancies') where value->>'classId'='ad240000-0000-4000-8000-000000000305'),pg_temp.fixture_date(0)::text,'legacy 10:00:00.125 becomes date-scoped blocker');
select is((select count(*) from jsonb_array_elements(public.get_timetable_operational_reference_v1()->'datedSessions') where value->>'classId'='ad240000-0000-4000-8000-000000000305'),0::bigint,'legacy 10:00:00.125 never becomes truncated canonical minutes');
select is(public.get_timetable_plan_v1('ad240000-0000-4000-8000-000000000701')->>'complete','true','legacy 10:00:00.125 makes affected preset independent of operating uncertainty');
savepoint overlap_legacy_frac_seconds;
select lives_ok($q$select pg_temp.direct_write($w$update public.classes set schedule='월 10:00-11:00' where id='ad240000-0000-4000-8000-000000000303'$w$)$q$,'save-first allows write adjacent to legacy 10:00:00.125');
rollback to savepoint overlap_legacy_frac_seconds;
release savepoint overlap_legacy_frac_seconds;
select lives_ok($q$select pg_temp.seed_review_sessions('[null]')$q$,'legacy null session never crashes reader or baseline');
select is((select schedule_plan->'sessions' from public.classes where id='ad240000-0000-4000-8000-000000000305'),'[null]'::jsonb,'legacy null element remains intact');
select ok(exists(select 1 from jsonb_array_elements(public.get_timetable_operational_reference_v1()->'datedUnresolvedOccupancies') where value->>'classId'='ad240000-0000-4000-8000-000000000305' and value->>'date' is null and value->>'occupancyFingerprint' is not null),'legacy null has stable unknown-date blocker');
select is(public.get_timetable_plan_v1('ad240000-0000-4000-8000-000000000701')->>'complete','true','legacy null keeps bounded preset independent of operating uncertainty');
savepoint overlap_legacy_null;
select lives_ok($q$select pg_temp.direct_write($w$update public.classes set schedule='금 20:00-21:00' where id='ad240000-0000-4000-8000-000000000303'$w$)$q$,'save-first allows write alongside legacy null session');
rollback to savepoint overlap_legacy_null;
release savepoint overlap_legacy_null;
select lives_ok($q$select pg_temp.seed_review_sessions('["bad"]')$q$,'legacy string session never crashes reader or baseline');
select is((select schedule_plan->'sessions' from public.classes where id='ad240000-0000-4000-8000-000000000305'),'["bad"]'::jsonb,'legacy string element remains intact');
select ok(exists(select 1 from jsonb_array_elements(public.get_timetable_operational_reference_v1()->'datedUnresolvedOccupancies') where value->>'classId'='ad240000-0000-4000-8000-000000000305' and value->>'date' is null and value->>'occupancyFingerprint' is not null),'legacy string has stable unknown-date blocker');
select is(public.get_timetable_plan_v1('ad240000-0000-4000-8000-000000000701')->>'complete','true','legacy string keeps bounded preset independent of operating uncertainty');
savepoint overlap_legacy_string;
select lives_ok($q$select pg_temp.direct_write($w$update public.classes set schedule='금 20:00-21:00' where id='ad240000-0000-4000-8000-000000000303'$w$)$q$,'save-first allows write alongside legacy string session');
rollback to savepoint overlap_legacy_string;
release savepoint overlap_legacy_string;
select lives_ok($q$select pg_temp.seed_review_sessions('[7]')$q$,'legacy number session never crashes reader or baseline');
select is((select schedule_plan->'sessions' from public.classes where id='ad240000-0000-4000-8000-000000000305'),'[7]'::jsonb,'legacy number element remains intact');
select ok(exists(select 1 from jsonb_array_elements(public.get_timetable_operational_reference_v1()->'datedUnresolvedOccupancies') where value->>'classId'='ad240000-0000-4000-8000-000000000305' and value->>'date' is null and value->>'occupancyFingerprint' is not null),'legacy number has stable unknown-date blocker');
select is(public.get_timetable_plan_v1('ad240000-0000-4000-8000-000000000701')->>'complete','true','legacy number keeps bounded preset independent of operating uncertainty');
savepoint overlap_legacy_number;
select lives_ok($q$select pg_temp.direct_write($w$update public.classes set schedule='금 20:00-21:00' where id='ad240000-0000-4000-8000-000000000303'$w$)$q$,'save-first allows write alongside legacy number session');
rollback to savepoint overlap_legacy_number;
release savepoint overlap_legacy_number;
select * from finish();
rollback;
