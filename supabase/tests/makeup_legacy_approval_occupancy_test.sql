begin;
select no_plan();
-- Generated from the actual JS producers by tests/fixtures/makeup-approval-db-fixture.mjs.
create function pg_temp.fixture() returns jsonb language sql immutable as $fn$ select $json${"request":{"id":"aa041004-0000-4000-8000-000000000003","class_id":"aa041004-0000-4000-8000-000000000004","class_name":"Synthetic approval","subject":"영어","request_kind":"cancel_makeup","cancel_date":"2050-10-07","teacher_catalog_id":"aa041004-0000-4000-8000-000000000001","makeup_start_at":"2050-10-06T06:00:00Z","makeup_end_at":"2050-10-06T08:00:00Z","makeup_classroom":"Synthetic requested room","makeup_slots":[{"startAt":"2050-10-06T10:00:00+09:00","endAt":"2050-10-06T11:00:00+09:00","classroom":"Synthetic requested room"},{"startAt":"2050-10-06T12:00:00+09:00","endAt":"2050-10-06T13:00:00+09:00","classroom":"Synthetic requested room"},{"startAt":"2050-10-08T12:00:00+09:00","endAt":"2050-10-08T13:00:00+09:00","classroom":"Synthetic requested room"}]},"plan":{"subject":"영어","className":"Synthetic approval","selectedDays":[5],"billingPeriods":[{"id":"oct","month":10,"label":"10월","startDate":"2050-10-01","endDate":"2050-10-31"}],"sessionStates":{},"extension":{"keep":true},"sessions":[{"id":"history","date":"2020-01-01","scheduleState":"active","teacherNote":"Historical content unchanged"},{"id":"original","sessionKey":"original","date":"2050-10-07","scheduleState":"active","state":"active","isForced":false,"originalDate":"","makeupDate":"","billingId":"oct","billingLabel":"10월","sessionNumber":1,"startTime":"18:00","endTime":"20:00","teacherCatalogId":"aa041004-0000-4000-8000-000000000009","classroomCatalogId":"aa041004-0000-4000-8000-000000000008","teacherNote":"Original exception retained","textbookEntries":[{"textbookId":"book","actual":{"start":8,"end":10}}],"progressStatus":"done"}]},"baseline":{"version":2,"subject":"영어","className":"Synthetic approval","selectedDays":[5],"globalSessionCount":4,"billingPeriods":[{"id":"oct","month":10,"label":"10월","startDate":"2050-10-01","endDate":"2050-10-31","totalSessions":0,"color":"#5c8f7d"}],"sessionStates":{"2050-10-07":{"state":"exception","memo":"휴강","makeupMemo":"보강 2050-10-06 10:00-11:00 · Synthetic requested room · 보강 2050-10-06 12:00-13:00 · Synthetic requested room · 보강 2050-10-08 12:00-13:00 · Synthetic requested room","makeupDate":"2050-10-06"},"2050-10-08":{"state":"makeup","memo":"보강: Synthetic approval · Synthetic requested room","makeupMemo":"","makeupDate":""}},"sessionSchedules":{"2050-10-07":{"startTime":"18:00","endTime":"20:00","teacherCatalogId":"aa041004-0000-4000-8000-000000000009","classroomCatalogId":"aa041004-0000-4000-8000-000000000008"}},"textbooks":[],"sessions":[{"id":"original","sessionKey":"original","billingId":"oct","billingLabel":"10월","billingColor":"#5c8f7d","sessionNumber":1,"date":"2050-10-06","scheduleState":"makeup","state":"makeup","memo":"보강 2050-10-06 10:00-11:00 · Synthetic requested room · 보강 2050-10-06 12:00-13:00 · Synthetic requested room · 보강 2050-10-08 12:00-13:00 · Synthetic requested room","makeupDate":"","originalDate":"2050-10-07","isForced":false,"progressStatus":"pending","publicNote":"","teacherNote":"Original exception retained","textbookEntries":[]},{"startTime":"18:00","endTime":"20:00","teacherCatalogId":"aa041004-0000-4000-8000-000000000009","classroomCatalogId":"aa041004-0000-4000-8000-000000000008","id":"session:2050-10-07:oct:2050-10-06:exception","sessionKey":"session:2050-10-07:oct:2050-10-06:exception","billingId":"oct","billingLabel":"10월","billingColor":"#5c8f7d","sessionNumber":null,"date":"2050-10-07","scheduleState":"exception","state":"exception","memo":"휴강","makeupDate":"2050-10-06","originalDate":"","isForced":false,"progressStatus":"pending","publicNote":"","teacherNote":"","textbookEntries":[]},{"id":"session:002:2050-10-08:oct:makeup","sessionKey":"session:002:2050-10-08:oct:makeup","billingId":"oct","billingLabel":"10월","billingColor":"#5c8f7d","sessionNumber":2,"date":"2050-10-08","scheduleState":"makeup","state":"makeup","memo":"보강: Synthetic approval · Synthetic requested room","makeupDate":"","originalDate":"","isForced":true,"progressStatus":"pending","publicNote":"","teacherNote":"","textbookEntries":[]},{"id":"session:003:2050-10-14:oct:active","sessionKey":"session:003:2050-10-14:oct:active","billingId":"oct","billingLabel":"10월","billingColor":"#5c8f7d","sessionNumber":3,"date":"2050-10-14","scheduleState":"active","state":"active","memo":"","makeupDate":"","originalDate":"","isForced":false,"progressStatus":"pending","publicNote":"","teacherNote":"","textbookEntries":[]},{"id":"session:004:2050-10-21:oct:active","sessionKey":"session:004:2050-10-21:oct:active","billingId":"oct","billingLabel":"10월","billingColor":"#5c8f7d","sessionNumber":4,"date":"2050-10-21","scheduleState":"active","state":"active","memo":"","makeupDate":"","originalDate":"","isForced":false,"progressStatus":"pending","publicNote":"","teacherNote":"","textbookEntries":[]},{"id":"session:005:2050-10-28:oct:active","sessionKey":"session:005:2050-10-28:oct:active","billingId":"oct","billingLabel":"10월","billingColor":"#5c8f7d","sessionNumber":5,"date":"2050-10-28","scheduleState":"active","state":"active","memo":"","makeupDate":"","originalDate":"","isForced":false,"progressStatus":"pending","publicNote":"","teacherNote":"","textbookEntries":[]}]},"after":{"subject":"영어","className":"Synthetic approval","selectedDays":[5],"billingPeriods":[{"id":"oct","month":10,"label":"10월","startDate":"2050-10-01","endDate":"2050-10-31"}],"sessionStates":{"2050-10-07":{"state":"exception","memo":"휴강","makeupDate":""}},"extension":{"keep":true},"sessions":[{"id":"history","date":"2020-01-01","scheduleState":"active","teacherNote":"Historical content unchanged"},{"id":"original","sessionKey":"original","date":"2050-10-07","scheduleState":"exception","state":"exception","isForced":false,"originalDate":"","makeupDate":"","billingId":"oct","billingLabel":"10월","sessionNumber":1,"startTime":"18:00","endTime":"20:00","teacherCatalogId":"aa041004-0000-4000-8000-000000000009","classroomCatalogId":"aa041004-0000-4000-8000-000000000008","teacherNote":"Original exception retained","textbookEntries":[{"textbookId":"book","actual":{"start":8,"end":10}}],"progressStatus":"done","makeupRequestId":"aa041004-0000-4000-8000-000000000003","makeupRequestRole":"cancel","memo":"휴강"},{"billingId":"oct","billingLabel":"10월","id":"makeup-request:aa041004-0000-4000-8000-000000000003:0","sessionKey":"makeup-request:aa041004-0000-4000-8000-000000000003:0","makeupRequestId":"aa041004-0000-4000-8000-000000000003","date":"2050-10-06","startTime":"10:00","endTime":"11:00","teacherCatalogId":"aa041004-0000-4000-8000-000000000001","teacherName":"Synthetic requested teacher","classroomCatalogId":"aa041004-0000-4000-8000-000000000002","classroomName":"Synthetic requested room","scheduleState":"makeup","state":"makeup","originalDate":"2050-10-07","makeupDate":"","isForced":false,"sessionNumber":null,"memo":"보강","publicNote":"","teacherNote":"","progressStatus":"pending","textbookEntries":[]},{"billingId":"oct","billingLabel":"10월","id":"makeup-request:aa041004-0000-4000-8000-000000000003:1","sessionKey":"makeup-request:aa041004-0000-4000-8000-000000000003:1","makeupRequestId":"aa041004-0000-4000-8000-000000000003","date":"2050-10-06","startTime":"12:00","endTime":"13:00","teacherCatalogId":"aa041004-0000-4000-8000-000000000001","teacherName":"Synthetic requested teacher","classroomCatalogId":"aa041004-0000-4000-8000-000000000002","classroomName":"Synthetic requested room","scheduleState":"makeup","state":"makeup","originalDate":"2050-10-07","makeupDate":"","isForced":false,"sessionNumber":null,"memo":"보강","publicNote":"","teacherNote":"","progressStatus":"pending","textbookEntries":[]},{"billingId":"oct","billingLabel":"10월","id":"makeup-request:aa041004-0000-4000-8000-000000000003:2","sessionKey":"makeup-request:aa041004-0000-4000-8000-000000000003:2","makeupRequestId":"aa041004-0000-4000-8000-000000000003","date":"2050-10-08","startTime":"12:00","endTime":"13:00","teacherCatalogId":"aa041004-0000-4000-8000-000000000001","teacherName":"Synthetic requested teacher","classroomCatalogId":"aa041004-0000-4000-8000-000000000002","classroomName":"Synthetic requested room","scheduleState":"makeup","state":"makeup","originalDate":"2050-10-07","makeupDate":"","isForced":false,"sessionNumber":null,"memo":"보강","publicNote":"","teacherNote":"","progressStatus":"pending","textbookEntries":[]}]},"patch":{"actor_profile_id":"aa041004-0000-4000-8000-000000000901","final_note":"Synthetic approval regression","schedule_plan_before":{"subject":"영어","className":"Synthetic approval","selectedDays":[5],"billingPeriods":[{"id":"oct","month":10,"label":"10월","startDate":"2050-10-01","endDate":"2050-10-31"}],"sessionStates":{},"extension":{"keep":true},"sessions":[{"id":"history","date":"2020-01-01","scheduleState":"active","teacherNote":"Historical content unchanged"},{"id":"original","sessionKey":"original","date":"2050-10-07","scheduleState":"active","state":"active","isForced":false,"originalDate":"","makeupDate":"","billingId":"oct","billingLabel":"10월","sessionNumber":1,"startTime":"18:00","endTime":"20:00","teacherCatalogId":"aa041004-0000-4000-8000-000000000009","classroomCatalogId":"aa041004-0000-4000-8000-000000000008","teacherNote":"Original exception retained","textbookEntries":[{"textbookId":"book","actual":{"start":8,"end":10}}],"progressStatus":"done"}]},"schedule_plan_after":{"subject":"영어","className":"Synthetic approval","selectedDays":[5],"billingPeriods":[{"id":"oct","month":10,"label":"10월","startDate":"2050-10-01","endDate":"2050-10-31"}],"sessionStates":{"2050-10-07":{"state":"exception","memo":"휴강","makeupDate":""}},"extension":{"keep":true},"sessions":[{"id":"history","date":"2020-01-01","scheduleState":"active","teacherNote":"Historical content unchanged"},{"id":"original","sessionKey":"original","date":"2050-10-07","scheduleState":"exception","state":"exception","isForced":false,"originalDate":"","makeupDate":"","billingId":"oct","billingLabel":"10월","sessionNumber":1,"startTime":"18:00","endTime":"20:00","teacherCatalogId":"aa041004-0000-4000-8000-000000000009","classroomCatalogId":"aa041004-0000-4000-8000-000000000008","teacherNote":"Original exception retained","textbookEntries":[{"textbookId":"book","actual":{"start":8,"end":10}}],"progressStatus":"done","makeupRequestId":"aa041004-0000-4000-8000-000000000003","makeupRequestRole":"cancel","memo":"휴강"},{"billingId":"oct","billingLabel":"10월","id":"makeup-request:aa041004-0000-4000-8000-000000000003:0","sessionKey":"makeup-request:aa041004-0000-4000-8000-000000000003:0","makeupRequestId":"aa041004-0000-4000-8000-000000000003","date":"2050-10-06","startTime":"10:00","endTime":"11:00","teacherCatalogId":"aa041004-0000-4000-8000-000000000001","teacherName":"Synthetic requested teacher","classroomCatalogId":"aa041004-0000-4000-8000-000000000002","classroomName":"Synthetic requested room","scheduleState":"makeup","state":"makeup","originalDate":"2050-10-07","makeupDate":"","isForced":false,"sessionNumber":null,"memo":"보강","publicNote":"","teacherNote":"","progressStatus":"pending","textbookEntries":[]},{"billingId":"oct","billingLabel":"10월","id":"makeup-request:aa041004-0000-4000-8000-000000000003:1","sessionKey":"makeup-request:aa041004-0000-4000-8000-000000000003:1","makeupRequestId":"aa041004-0000-4000-8000-000000000003","date":"2050-10-06","startTime":"12:00","endTime":"13:00","teacherCatalogId":"aa041004-0000-4000-8000-000000000001","teacherName":"Synthetic requested teacher","classroomCatalogId":"aa041004-0000-4000-8000-000000000002","classroomName":"Synthetic requested room","scheduleState":"makeup","state":"makeup","originalDate":"2050-10-07","makeupDate":"","isForced":false,"sessionNumber":null,"memo":"보강","publicNote":"","teacherNote":"","progressStatus":"pending","textbookEntries":[]},{"billingId":"oct","billingLabel":"10월","id":"makeup-request:aa041004-0000-4000-8000-000000000003:2","sessionKey":"makeup-request:aa041004-0000-4000-8000-000000000003:2","makeupRequestId":"aa041004-0000-4000-8000-000000000003","date":"2050-10-08","startTime":"12:00","endTime":"13:00","teacherCatalogId":"aa041004-0000-4000-8000-000000000001","teacherName":"Synthetic requested teacher","classroomCatalogId":"aa041004-0000-4000-8000-000000000002","classroomName":"Synthetic requested room","scheduleState":"makeup","state":"makeup","originalDate":"2050-10-07","makeupDate":"","isForced":false,"sessionNumber":null,"memo":"보강","publicNote":"","teacherNote":"","progressStatus":"pending","textbookEntries":[]}]},"cancel_academic_event_id":"aa041004-0000-4000-8000-000000000100","makeup_academic_event_id":"aa041004-0000-4000-8000-000000000101","makeup_academic_event_ids":["aa041004-0000-4000-8000-000000000101","aa041004-0000-4000-8000-000000000102","aa041004-0000-4000-8000-000000000103"],"calendar_events":[{"id":"aa041004-0000-4000-8000-000000000100","title":"[휴강] Synthetic approval","date":"2050-10-07","type":"팁스","grade":"all","note":"[[TIPS_MAKEUP]] {\"kind\":\"cancel\",\"requestId\":\"aa041004-0000-4000-8000-000000000003\",\"className\":\"Synthetic approval\",\"subject\":\"영어\",\"cancelDate\":\"2050-10-07\",\"reason\":\"\"}"},{"id":"aa041004-0000-4000-8000-000000000101","title":"[보강] Synthetic approval · Synthetic requested room","date":"2050-10-06","type":"팁스","grade":"all","note":"[[TIPS_MAKEUP]] {\"kind\":\"makeup\",\"requestId\":\"aa041004-0000-4000-8000-000000000003\",\"className\":\"Synthetic approval\",\"subject\":\"영어\",\"classroom\":\"Synthetic requested room\",\"startAt\":\"2050-10-06T10:00:00+09:00\",\"endAt\":\"2050-10-06T11:00:00+09:00\",\"slotIndex\":0,\"reason\":\"\"}"},{"id":"aa041004-0000-4000-8000-000000000102","title":"[보강] Synthetic approval · Synthetic requested room","date":"2050-10-06","type":"팁스","grade":"all","note":"[[TIPS_MAKEUP]] {\"kind\":\"makeup\",\"requestId\":\"aa041004-0000-4000-8000-000000000003\",\"className\":\"Synthetic approval\",\"subject\":\"영어\",\"classroom\":\"Synthetic requested room\",\"startAt\":\"2050-10-06T12:00:00+09:00\",\"endAt\":\"2050-10-06T13:00:00+09:00\",\"slotIndex\":1,\"reason\":\"\"}"},{"id":"aa041004-0000-4000-8000-000000000103","title":"[보강] Synthetic approval · Synthetic requested room","date":"2050-10-08","type":"팁스","grade":"all","note":"[[TIPS_MAKEUP]] {\"kind\":\"makeup\",\"requestId\":\"aa041004-0000-4000-8000-000000000003\",\"className\":\"Synthetic approval\",\"subject\":\"영어\",\"classroom\":\"Synthetic requested room\",\"startAt\":\"2050-10-08T12:00:00+09:00\",\"endAt\":\"2050-10-08T13:00:00+09:00\",\"slotIndex\":2,\"reason\":\"\"}"}]}}$json$::jsonb $fn$;
-- End generated fixture
create function pg_temp.sid(n int) returns uuid language sql immutable as $$select ('aa041004-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid$$;
insert into auth.users(id,instance_id,aud,role,email) values(pg_temp.sid(901),'00000000-0000-0000-0000-000000000000','authenticated','authenticated','approval-occupancy@test.invalid');
insert into public.profiles(id,role,name) values(pg_temp.sid(901),'admin','Synthetic approval admin') on conflict(id) do update set role='admin';
delete from public.teacher_catalogs where profile_id=pg_temp.sid(901);
insert into public.teacher_catalogs(id,name,subjects,profile_id) values(pg_temp.sid(1),'Synthetic requested teacher',array['영어'],pg_temp.sid(901)),(pg_temp.sid(9),'Synthetic historical teacher',array['영어'],null);
update public.profiles set teacher_catalog_id=pg_temp.sid(1) where id=pg_temp.sid(901);
insert into dashboard_private.makeup_subject_directors_v1 values('영어',pg_temp.sid(901),pg_temp.sid(1));
insert into public.classroom_catalogs(id,name,subjects) values(pg_temp.sid(2),'Synthetic requested room',array['영어']),(pg_temp.sid(8),'Synthetic historical room',array['영어']);
insert into public.classes(id,name,subject,teacher,room,schedule,status,schedule_storage_mode,schedule_plan)
values(pg_temp.sid(4),'Synthetic approval','영어','Synthetic requested teacher','Synthetic requested room','금 18:00-20:00','수강','legacy',pg_temp.fixture()->'plan');
insert into public.makeup_requests(id,status,request_kind,subject,approval_group,requester_id,class_id,class_name,teacher_catalog_id,teacher_profile_id,approver_teacher_catalog_id,approver_profile_id,cancel_date,makeup_start_at,makeup_end_at,makeup_classroom,makeup_slots)
values(pg_temp.sid(3),'approval_pending','cancel_makeup','영어','english',pg_temp.sid(901),pg_temp.sid(4),'Synthetic approval',pg_temp.sid(1),pg_temp.sid(901),pg_temp.sid(1),pg_temp.sid(901),'2050-10-07','2050-10-06T06:00:00Z','2050-10-06T08:00:00Z','Synthetic requested room',pg_temp.fixture()#>'{request,makeup_slots}');
-- Establish the preexisting incomplete history only during fixture setup.
-- Tested operations below run the final public RPC and real conflict guards.
update dashboard_private.timetable_operating_write_baselines set reference=dashboard_private.read_timetable_operating_reference_v1() where transaction_id=txid_current();
set constraints all immediate; set constraints all deferred;
select set_config('request.jwt.claim.sub',pg_temp.sid(901)::text,true);
select set_config('request.jwt.claim.role','service_role',true);
create function pg_temp.approve(after_plan jsonb,key_number int) returns jsonb language sql as $$
 select public.transition_makeup_request_v2(pg_temp.sid(3),'approve',jsonb_set(pg_temp.fixture()->'patch','{schedule_plan_after}',after_plan),'approval_pending',pg_temp.sid(key_number))
$$;
create function pg_temp.approve_fixed(key_number int) returns jsonb language sql as $$select pg_temp.approve(pg_temp.fixture()->'after',key_number)$$;
create temp table before_counts as select (select count(*) from public.academic_events) calendars,(select count(*) from public.makeup_request_events) events,(select count(*) from dashboard_private.notification_deliveries) deliveries;

set local role service_role;
select throws_ok($$select pg_temp.approve(pg_temp.fixture()->'baseline',501)$$,'22023','makeup_approval_schedule_incomplete','noncanonical producer cannot replace unrelated plan data');
reset role;
select is((select status from public.makeup_requests where id=pg_temp.sid(3)),'approval_pending','failed approval rolls back request state');
select is((select schedule_plan from public.classes where id=pg_temp.sid(4)),pg_temp.fixture()->'plan','failed approval rolls back the complete plan');
select is((select count(*) from public.academic_events),(select calendars from before_counts),'failed approval rolls back calendar effects');
select is((select count(*) from public.makeup_request_events),(select events from before_counts),'failed approval rolls back request events');

set local role service_role;
select throws_ok($$select pg_temp.approve(jsonb_set(pg_temp.fixture()->'after','{sessions,2}',(pg_temp.fixture()#>'{after,sessions,2}')||'{"teacherCatalogId":null,"teacherName":null}'::jsonb),502)$$,'22023','makeup_approval_schedule_incomplete','the approved slot must retain its requested teacher');
select throws_ok($$select pg_temp.approve(jsonb_set(pg_temp.fixture()->'after','{sessions,2}',(pg_temp.fixture()#>'{after,sessions,2}')||'{"classroomCatalogId":null,"classroomName":null}'::jsonb),503)$$,'22023','makeup_approval_schedule_incomplete','the approved slot must retain its requested classroom');
select throws_ok($$select pg_temp.approve(jsonb_set(pg_temp.fixture()->'after','{sessions,2,id}','"original"'),504)$$,'22023','makeup_approval_schedule_incomplete','duplicate destination identity cannot replace a different lesson');
reset role;

select is((select count(*) from dashboard_private.notification_request_ledger
 where request_id in (pg_temp.sid(501),pg_temp.sid(502),pg_temp.sid(503),pg_temp.sid(504))),0::bigint,
 'invalid plans produce no command receipts');
select is((select schedule_plan from public.classes where id=pg_temp.sid(4)),pg_temp.fixture()->'plan','invalid approved slots leave the source plan intact');
select is((select status from public.makeup_requests where id=pg_temp.sid(3)),'approval_pending','invalid slots leave the request pending');

-- The ordinary class is committed to the test baseline before approval.
-- Force deferred checks after the public writer, before undoing each scenario.
savepoint room_conflict;
insert into public.classes(id,name,subject,teacher,room,schedule,status,schedule_storage_mode,schedule_plan)
values(pg_temp.sid(20),'Synthetic room conflict','영어','Synthetic historical teacher','Synthetic requested room','목 10:00-11:00','수강','legacy','{}');
set constraints all immediate;set constraints all deferred;
set local role service_role;
select lives_ok('select pg_temp.approve_fixed(505)','approval accepts a real room-only overlap');
reset role;
set constraints all immediate;set constraints all deferred;
select is((select schedule_plan from public.classes where id=pg_temp.sid(4)),pg_temp.fixture()->'after','room overlap preserves the exact approved slots');
select is((select count(*) from dashboard_private.notification_request_ledger where request_id=pg_temp.sid(505)),1::bigint,'room overlap approval has one receipt');
select is((select count(*) from public.academic_events),(select calendars from before_counts),'room overlap approval adds no personal calendar rows');
rollback to room_conflict;
savepoint teacher_conflict;
insert into public.classes(id,name,subject,teacher,room,schedule,status,schedule_storage_mode,schedule_plan)
values(pg_temp.sid(21),'Synthetic teacher conflict','영어','Synthetic requested teacher','Synthetic historical room','목 10:00-11:00','수강','legacy','{}');
set constraints all immediate;set constraints all deferred;
set local role service_role;
select lives_ok('select pg_temp.approve_fixed(506)','approval accepts a real teacher-only overlap');
reset role;
set constraints all immediate;set constraints all deferred;
select is((select schedule_plan from public.classes where id=pg_temp.sid(4)),pg_temp.fixture()->'after','teacher overlap preserves the exact approved slots');
select is((select count(*) from dashboard_private.notification_request_ledger where request_id=pg_temp.sid(506)),1::bigint,'teacher overlap approval has one receipt');
select is((select count(*) from public.academic_events),(select calendars from before_counts),'teacher overlap approval adds no personal calendar rows');
rollback to teacher_conflict;

-- An ordinary schedule insert and this approval share a transaction.
-- Under save-first policy, neither captures or retains a write baseline.
savepoint mixed_ordinary_write;
insert into public.classes(id,name,subject,teacher,room,schedule,status,schedule_storage_mode,schedule_plan)
values(pg_temp.sid(22),'Synthetic earlier ordinary class','영어','Synthetic historical teacher',
       'Synthetic historical room','화 06:00-07:00','수강','legacy','{}');
select is((select count(*) from dashboard_private.timetable_operating_write_baselines where transaction_id=txid_current()),
 0::bigint,'save-first ordinary class insert leaves no write baseline');
set local role service_role;
select lives_ok('select pg_temp.approve_fixed(507)','valid approval may follow an ordinary class insert');
reset role;
select is((select count(*) from dashboard_private.timetable_operating_write_baselines where transaction_id=txid_current()),
 0::bigint,'save-first approval leaves no write baseline');
set constraints all immediate;
select is((select count(*) from dashboard_private.timetable_operating_write_baselines where transaction_id=txid_current()),
 0::bigint,'save-first deferred boundary leaves no write baseline');
rollback to mixed_ordinary_write;

set local role service_role;
select lives_ok('select pg_temp.approve_fixed(510)','fixed JS producer passes final approval consumer with three makeups');
reset role;
set constraints all immediate;set constraints all deferred;
select is((select status from public.makeup_requests where id=pg_temp.sid(3)),'completed','cancel/makeup approval advances request state');
select is((select schedule_plan from public.classes where id=pg_temp.sid(4)),pg_temp.fixture()->'after','exact producer output is persisted');
select is((select schedule_plan#>'{sessions,0}' from public.classes where id=pg_temp.sid(4)),pg_temp.fixture()#>'{plan,sessions,0}','existing incomplete historical session is byte-for-byte preserved');
select is((select schedule_plan#>'{sessions,1,textbookEntries}' from public.classes where id=pg_temp.sid(4)),pg_temp.fixture()#>'{plan,sessions,1,textbookEntries}','canceled original lesson content is preserved');
select is((select schedule_plan#>>'{sessions,1,teacherCatalogId}' from public.classes where id=pg_temp.sid(4)),pg_temp.sid(9)::text,'historical exception teacher is not replaced by current defaults');
select is((select count(*)::int from dashboard_private.timetable_effective_date_v1(dashboard_private.read_timetable_operating_reference_v1(),'2050-10-06') x where x->>'classId'=pg_temp.sid(4)::text),2,'real occupancy reader retains both same-day makeups');
select is((select count(*)::int from dashboard_private.timetable_effective_date_v1(dashboard_private.read_timetable_operating_reference_v1(),'2050-10-08') x where x->>'classId'=pg_temp.sid(4)::text),1,'real occupancy reader retains the other-date makeup');
select is((select count(*)::int from dashboard_private.timetable_effective_date_v1(dashboard_private.read_timetable_operating_reference_v1(),'2050-10-07') x where x->>'classId'=pg_temp.sid(4)::text),0,'real cancellation suppresses original date only');
select is((select count(*)::int from dashboard_private.timetable_effective_date_v1(dashboard_private.read_timetable_operating_reference_v1(),'2050-10-14') x where x->>'classId'=pg_temp.sid(4)::text),1,'next recurring week is preserved');
select is((select count(*) from public.academic_events),(select calendars from before_counts),'new multi-slot approval publishes no personal calendar rows');
-- Edit only the generated destination rows through the same authenticated
-- plan-only save as the timetable. A competing date default makes an incorrect
-- fallback distinguishable from a verified per-slot approval.
create function pg_temp.clear_generated_starts(class_key uuid, request_key uuid, edit_key uuid)
returns boolean language sql volatile security invoker as $f$
 select public.update_class_operational_v1(c.id,jsonb_build_object('schedule_plan',
   c.schedule_plan || jsonb_build_object('sessions',edits.sessions,
      'sessionSchedules',coalesce(c.schedule_plan->'sessionSchedules','{}') || edits.dates)),
   edit_key,c.schedule_plan) is not null
 from public.classes c cross join lateral (
   select jsonb_agg(case when dest then lesson-'startTime' else lesson end order by ord) sessions,
          jsonb_object_agg(lesson->>'date','{"startTime":"08:17"}'::jsonb) filter(where dest) dates
   from jsonb_array_elements(c.schedule_plan->'sessions') with ordinality v(lesson,ord)
   cross join lateral (select lesson->>'makeupRequestId'=request_key::text and lesson->>'scheduleState'='makeup' as dest) owned
 ) edits where c.id=class_key and edits.dates is not null
$f$;

-- Keep the dated branch under the caller's privileges. The full reader is
-- accessed only by the test owner. Include the ordinal so swapped slots fail.
create function pg_temp.generated_intervals(class_key uuid, request_key uuid, day date, dated boolean)
returns jsonb language plpgsql stable security invoker as $f$
declare rows_json jsonb; prefix text := 'legacy-session:'||class_key||':makeup-request:'||request_key||':';
begin
 if dated then
   rows_json:=public.get_makeup_effective_occupancy_v1(jsonb_build_array(jsonb_build_object(
      'startAt',to_char(day,'YYYY-MM-DD')||'T00:00:00.000Z','endAt',to_char(day,'YYYY-MM-DD')||'T14:59:00.000Z')))->'occupancies';
 else
   select jsonb_agg(x) into rows_json from dashboard_private.timetable_effective_date_v1(
      dashboard_private.read_timetable_operating_reference_v1(),day) x;
 end if;
 return (select coalesce(jsonb_agg(jsonb_build_array(substr(x->>'id',length(prefix)+1),x->'startMinute',x->'endMinute')
                                    order by x->>'id'),'[]'::jsonb)
         from jsonb_array_elements(rows_json) x where x->>'classId'=class_key::text and starts_with(x->>'id',prefix));
end $f$;

savepoint sparse_generated_multi;
set local role authenticated;
set local request.jwt.claim.role='authenticated';
set local request.method='POST';
select ok(pg_temp.clear_generated_starts(pg_temp.sid(4),pg_temp.sid(3),pg_temp.sid(550)),
 'an authenticated plan-only save removes the explicit starts of three generated lessons');
select ok((select count(*)=3 and bool_and(not (v ? 'startTime')
   and c.schedule_plan#>>array['sessionSchedules',v->>'date','startTime']='08:17')
 from public.classes c cross join lateral jsonb_array_elements(c.schedule_plan->'sessions') v
 where c.id=pg_temp.sid(4) and v->>'scheduleState'='makeup'),
 'three stored lessons are sparse and have the conflicting date default');
select is(pg_temp.generated_intervals(pg_temp.sid(4),pg_temp.sid(3),'2050-10-06',true),
 '[["0",600,660],["1",720,780]]'::jsonb,'public dated read restores two same-day generated slots by their ordinal');
select is(pg_temp.generated_intervals(pg_temp.sid(4),pg_temp.sid(3),'2050-10-08',true),
 '[["2",720,780]]'::jsonb,'public dated read restores the third slot on its own date');
reset role;
select is(pg_temp.generated_intervals(pg_temp.sid(4),pg_temp.sid(3),'2050-10-06',false),
 '[["0",600,660],["1",720,780]]'::jsonb,'full timetable restores both generated intervals on the first date');
select is(pg_temp.generated_intervals(pg_temp.sid(4),pg_temp.sid(3),'2050-10-08',false),
 '[["2",720,780]]'::jsonb,'full timetable restores only the third generated interval on its date');

-- Same set of slots, other order. The receipt and approved plan keep their
-- original order; containment alone cannot prove the first two ordinals.
update public.makeup_requests set makeup_slots=jsonb_build_array(makeup_slots->1,makeup_slots->0,makeup_slots->2)
where id=pg_temp.sid(3);
set local role authenticated;
select is(pg_temp.generated_intervals(pg_temp.sid(4),pg_temp.sid(3),'2050-10-06',true),
 '[]'::jsonb,'the public dated read rejects a reordered live slot array as evidence for the approved starts');
reset role;
select is(pg_temp.generated_intervals(pg_temp.sid(4),pg_temp.sid(3),'2050-10-06',false),
 '[]'::jsonb,'the full timetable also rejects the two mismatched ordinals');
rollback to sparse_generated_multi;

create temp table after_counts as select (select count(*) from public.academic_events) calendars,(select count(*) from public.makeup_request_events) events;
set local role service_role;
select lives_ok('select pg_temp.approve_fixed(510)','same mutation key replays successfully');
reset role;
select is((select count(*) from public.academic_events),(select calendars from after_counts),'replay creates no duplicate calendar events');
select is((select count(*) from public.makeup_request_events),(select events from after_counts),'replay creates no duplicate request events');
select is((select count(*) from dashboard_private.notification_deliveries),(select deliveries from before_counts),'approval does not dispatch notification deliveries');
select ok(not has_function_privilege('anon','public.transition_makeup_request_v2(uuid,text,jsonb,text,uuid)','execute'),'anonymous approval remains forbidden');
select ok(not has_function_privilege('authenticated','dashboard_private.read_timetable_operating_reference_v1()','execute'),'private reference remains private');
set local role service_role;
select lives_ok($$select public.transition_makeup_request_v2(pg_temp.sid(3),'approval_canceled',jsonb_build_object('note','Synthetic approval cancellation'),'completed',pg_temp.sid(511))$$,'approval cancellation restores the original legacy plan');
reset role;
select is((select schedule_plan from public.classes where id=pg_temp.sid(4)),pg_temp.fixture()->'plan','approval cancellation restores exact original identities, resources and contents');
select is((select count(*) from public.academic_events),(select calendars from before_counts),'approval cancellation removes only its synthetic calendar effects');

-- Final production resolver: same 54 immutable contract assertions.
create temp table effective_contract_fixtures as select value f from jsonb_array_elements($fixture$[{"name": "past absence inherits present class basics", "input": {"session": {"id": "synthetic:2026-10-02:active", "date": "2026-10-02", "scheduleState": "active"}, "basicSlots": [{"id": "base-fri", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, "expected": {"date": "2026-10-02", "state": "active", "kind": "resolved", "values": {"startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}, "provenance": {"startTime": "basic_weekday", "endTime": "basic_weekday", "teacherCatalogId": "basic_weekday", "classroomCatalogId": "basic_weekday"}, "missing": [], "errors": []}}, {"name": "future absence uses identical contract", "input": {"session": {"id": "future", "date": "2050-10-07", "state": "active"}, "basicSlots": [{"id": "base-fri", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, "expected": {"date": "2050-10-07", "state": "active", "kind": "resolved", "values": {"startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}, "provenance": {"startTime": "basic_weekday", "endTime": "basic_weekday", "teacherCatalogId": "basic_weekday", "classroomCatalogId": "basic_weekday"}, "missing": [], "errors": []}}, {"name": "changed current basics affect absent fields only", "input": {"session": {"id": "synthetic:2026-10-02:active", "date": "2026-10-02", "scheduleState": "active"}, "basicSlots": [{"id": "new-basic", "weekday": 5, "startTime": "17:00", "endTime": "18:00", "teacherCatalogId": "teacher-b", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, "expected": {"date": "2026-10-02", "state": "active", "kind": "resolved", "values": {"startTime": "17:00", "endTime": "18:00", "teacherCatalogId": "teacher-b", "classroomCatalogId": "room-a"}, "provenance": {"startTime": "basic_weekday", "endTime": "basic_weekday", "teacherCatalogId": "basic_weekday", "classroomCatalogId": "basic_weekday"}, "missing": [], "errors": []}}, {"name": "partial start override inherits three remaining values", "input": {"session": {"id": "partial", "date": "2026-10-02", "state": "active", "startTime": "16:00"}, "basicSlots": [{"id": "base-fri", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, "expected": {"date": "2026-10-02", "state": "active", "kind": "resolved", "values": {"startTime": "16:00", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}, "provenance": {"startTime": "session", "endTime": "basic_weekday", "teacherCatalogId": "basic_weekday", "classroomCatalogId": "basic_weekday"}, "missing": [], "errors": []}}, {"name": "resource-name override wins over basic identity", "input": {"session": {"id": "name", "date": "2026-10-02", "teacherName": "다른 교사"}, "basicSlots": [{"id": "base-fri", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, "expected": {"date": "2026-10-02", "state": "active", "kind": "resolved", "values": {"startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-b", "classroomCatalogId": "room-a"}, "provenance": {"startTime": "basic_weekday", "endTime": "basic_weekday", "teacherCatalogId": "session", "classroomCatalogId": "basic_weekday"}, "missing": [], "errors": []}}, {"name": "full explicit override needs no basics", "input": {"session": {"id": "full", "date": "2026-10-02", "state": "makeup", "startTime": "21:30", "endTime": "23:30", "teacherCatalogId": "teacher-b", "classroomCatalogId": "room-b"}, "basicSlots": [], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, "expected": {"date": "2026-10-02", "state": "makeup", "kind": "resolved", "values": {"startTime": "21:30", "endTime": "23:30", "teacherCatalogId": "teacher-b", "classroomCatalogId": "room-b"}, "provenance": {"startTime": "session", "endTime": "session", "teacherCatalogId": "session", "classroomCatalogId": "session"}, "missing": [], "errors": []}}, {"name": "date override affects only its own fields", "input": {"session": {"id": "synthetic:2026-10-02:active", "date": "2026-10-02", "scheduleState": "active"}, "basicSlots": [{"id": "base-fri", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}, "dateOverride": {"endTime": "18:00"}}, "expected": {"date": "2026-10-02", "state": "active", "kind": "resolved", "values": {"startTime": "15:30", "endTime": "18:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}, "provenance": {"startTime": "basic_weekday", "endTime": "date_override", "teacherCatalogId": "basic_weekday", "classroomCatalogId": "basic_weekday"}, "missing": [], "errors": []}}, {"name": "explicit row time wins while the date map supplies absent fields", "input": {"session": {"id": "specific", "date": "2026-10-02", "startTime": "16:00"}, "basicSlots": [{"id": "base-fri", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}, "dateOverride": {"startTime": "14:00", "endTime": "18:00"}}, "expected": {"date": "2026-10-02", "state": "active", "kind": "resolved", "values": {"startTime": "16:00", "endTime": "18:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}, "provenance": {"startTime": "session", "endTime": "date_override", "teacherCatalogId": "basic_weekday", "classroomCatalogId": "basic_weekday"}, "missing": [], "errors": []}}, {"name": "date map preserves explicit row time and resource ID", "input": {"session": {"id": "stale-raw", "date": "2026-10-02", "startTime": "16:00", "teacherCatalogId": "teacher-b"}, "basicSlots": [{"id": "base-fri", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}, "dateOverride": {"endTime": "18:00"}}, "expected": {"date": "2026-10-02", "state": "active", "kind": "resolved", "values": {"startTime": "16:00", "endTime": "18:00", "teacherCatalogId": "teacher-b", "classroomCatalogId": "room-a"}, "provenance": {"startTime": "session", "endTime": "date_override", "teacherCatalogId": "session", "classroomCatalogId": "basic_weekday"}, "missing": [], "errors": []}}, {"name": "empty date map does not erase an explicit row time", "input": {"session": {"id": "stale-raw", "date": "2026-10-02", "startTime": "16:00"}, "basicSlots": [{"id": "base-fri", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}, "dateOverride": {}}, "expected": {"date": "2026-10-02", "state": "active", "kind": "resolved", "values": {"startTime": "16:00", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}, "provenance": {"startTime": "session", "endTime": "basic_weekday", "teacherCatalogId": "basic_weekday", "classroomCatalogId": "basic_weekday"}, "missing": [], "errors": []}}, {"name": "request-owned makeup ignores shared date map", "input": {"session": {"id": "makeup-request:11111111-1111-4111-8111-111111111111:0", "sessionKey": "makeup-request:11111111-1111-4111-8111-111111111111:0", "makeupRequestId": "11111111-1111-4111-8111-111111111111", "date": "2026-10-02", "state": "makeup", "startTime": "16:00"}, "basicSlots": [{"id": "base-fri", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}, "dateOverride": {"startTime": "14:00", "endTime": "18:00"}, "sessionCountOnDate": 2}, "expected": {"date": "2026-10-02", "state": "makeup", "kind": "resolved", "values": {"startTime": "16:00", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}, "provenance": {"startTime": "session", "endTime": "basic_weekday", "teacherCatalogId": "basic_weekday", "classroomCatalogId": "basic_weekday"}, "missing": [], "errors": []}}, {"name": "invalid request tag keeps ordinary field-level inheritance", "input": {"session": {"id": "makeup-request:11111111-1111-4111-8111-111111111111:0", "sessionKey": "makeup-request:11111111-1111-4111-8111-111111111111:0", "makeupRequestId": "invalid", "date": "2026-10-02", "state": "makeup", "startTime": "16:00"}, "basicSlots": [{"id": "base-fri", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}, "dateOverride": {"startTime": "14:00"}}, "expected": {"date": "2026-10-02", "state": "makeup", "kind": "resolved", "values": {"startTime": "16:00", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}, "provenance": {"startTime": "session", "endTime": "basic_weekday", "teacherCatalogId": "basic_weekday", "classroomCatalogId": "basic_weekday"}, "missing": [], "errors": []}}, {"name": "whole-minute legacy time normalizes without precision loss", "input": {"session": {"id": "whole-minute", "date": "2026-10-02", "startTime": "9:00:00.000", "endTime": "10:00:00"}, "basicSlots": [{"id": "base-fri", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, "expected": {"date": "2026-10-02", "state": "active", "kind": "resolved", "values": {"startTime": "09:00", "endTime": "10:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}, "provenance": {"startTime": "session", "endTime": "session", "teacherCatalogId": "basic_weekday", "classroomCatalogId": "basic_weekday"}, "missing": [], "errors": []}}, {"name": "fractional-minute explicit time remains unresolved", "input": {"session": {"id": "fraction", "date": "2026-10-02", "startTime": "15:30:00.0000001"}, "basicSlots": [{"id": "base-fri", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, "expected": {"date": "2026-10-02", "state": "active", "kind": "unresolved", "values": {"startTime": null, "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}, "provenance": {"startTime": "session", "endTime": "basic_weekday", "teacherCatalogId": "basic_weekday", "classroomCatalogId": "basic_weekday"}, "missing": ["startTime"], "errors": []}}, {"name": "end at midnight remains valid", "input": {"session": {"id": "midnight", "date": "2026-10-02", "endTime": "24:00"}, "basicSlots": [{"id": "base-fri", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, "expected": {"date": "2026-10-02", "state": "active", "kind": "resolved", "values": {"startTime": "15:30", "endTime": "24:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}, "provenance": {"startTime": "basic_weekday", "endTime": "session", "teacherCatalogId": "basic_weekday", "classroomCatalogId": "basic_weekday"}, "missing": [], "errors": []}}, {"name": "explicit clear does not inherit null", "input": {"session": {"id": "clear", "date": "2026-10-02", "teacherCatalogId": null}, "basicSlots": [{"id": "base-fri", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, "expected": {"date": "2026-10-02", "state": "active", "kind": "unresolved", "values": {"startTime": "15:30", "endTime": "17:00", "teacherCatalogId": null, "classroomCatalogId": "room-a"}, "provenance": {"startTime": "basic_weekday", "endTime": "basic_weekday", "teacherCatalogId": "session", "classroomCatalogId": "basic_weekday"}, "missing": ["teacherCatalogId"], "errors": []}}, {"name": "explicit clear does not inherit \"\"", "input": {"session": {"id": "clear", "date": "2026-10-02", "teacherCatalogId": ""}, "basicSlots": [{"id": "base-fri", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, "expected": {"date": "2026-10-02", "state": "active", "kind": "unresolved", "values": {"startTime": "15:30", "endTime": "17:00", "teacherCatalogId": null, "classroomCatalogId": "room-a"}, "provenance": {"startTime": "basic_weekday", "endTime": "basic_weekday", "teacherCatalogId": "session", "classroomCatalogId": "basic_weekday"}, "missing": ["teacherCatalogId"], "errors": []}}, {"name": "explicit cleared name does not inherit", "input": {"session": {"id": "clear-name", "date": "2026-10-02", "classroomName": null}, "basicSlots": [{"id": "base-fri", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, "expected": {"date": "2026-10-02", "state": "active", "kind": "resolved", "values": {"startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": null}, "provenance": {"startTime": "basic_weekday", "endTime": "basic_weekday", "teacherCatalogId": "basic_weekday", "classroomCatalogId": "session"}, "missing": [], "errors": []}}, {"name": "missing room basic retains known time and teacher", "input": {"session": {"id": "synthetic:2026-10-02:active", "date": "2026-10-02", "scheduleState": "active"}, "basicSlots": [{"id": "missing-room", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": null}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, "expected": {"date": "2026-10-02", "state": "active", "kind": "resolved", "values": {"startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": null}, "provenance": {"startTime": "basic_weekday", "endTime": "basic_weekday", "teacherCatalogId": "basic_weekday", "classroomCatalogId": "basic_weekday"}, "missing": [], "errors": []}}, {"name": "missing basic time stays unknown", "input": {"session": {"id": "synthetic:2026-10-02:active", "date": "2026-10-02", "scheduleState": "active"}, "basicSlots": [{"id": "missing-time", "weekday": 5, "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, "expected": {"date": "2026-10-02", "state": "active", "kind": "unresolved", "values": {"startTime": null, "endTime": null, "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}, "provenance": {"startTime": "basic_weekday", "endTime": "basic_weekday", "teacherCatalogId": "basic_weekday", "classroomCatalogId": "basic_weekday"}, "missing": ["startTime", "endTime"], "errors": []}}, {"name": "invalid explicit identity never falls through to default", "input": {"session": {"id": "bad-identity", "date": "2026-10-02", "teacherCatalogId": "unknown-teacher"}, "basicSlots": [{"id": "base-fri", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, "expected": {"date": "2026-10-02", "state": "active", "kind": "unresolved", "values": {"startTime": "15:30", "endTime": "17:00", "teacherCatalogId": null, "classroomCatalogId": "room-a"}, "provenance": {"startTime": "basic_weekday", "endTime": "basic_weekday", "teacherCatalogId": "session", "classroomCatalogId": "basic_weekday"}, "missing": ["teacherCatalogId"], "errors": []}}, {"name": "hidden catalog identity still occupies a resource", "input": {"session": {"id": "hidden", "date": "2026-10-02", "teacherCatalogId": "teacher-hidden"}, "basicSlots": [{"id": "base-fri", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, "expected": {"date": "2026-10-02", "state": "active", "kind": "resolved", "values": {"startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-hidden", "classroomCatalogId": "room-a"}, "provenance": {"startTime": "basic_weekday", "endTime": "basic_weekday", "teacherCatalogId": "session", "classroomCatalogId": "basic_weekday"}, "missing": [], "errors": []}}, {"name": "legacy exception stays cancelled", "input": {"session": {"id": "tombstone", "date": "2026-10-02", "scheduleState": "exception"}, "basicSlots": [], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, "expected": {"date": "2026-10-02", "state": "exception", "kind": "cancelled", "values": {}, "provenance": {}, "missing": [], "errors": []}}, {"name": "legacy skipped stays cancelled", "input": {"session": {"id": "tombstone", "date": "2026-10-02", "scheduleState": "skipped"}, "basicSlots": [], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, "expected": {"date": "2026-10-02", "state": "skipped", "kind": "cancelled", "values": {}, "provenance": {}, "missing": [], "errors": []}}, {"name": "legacy tbd stays cancelled", "input": {"session": {"id": "tombstone", "date": "2026-10-02", "scheduleState": "tbd"}, "basicSlots": [], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, "expected": {"date": "2026-10-02", "state": "tbd", "kind": "cancelled", "values": {}, "provenance": {}, "missing": [], "errors": []}}, {"name": "id suffix does not cancel an active lesson", "input": {"session": {"id": "synthetic:2026-10-02:skipped", "date": "2026-10-02", "state": "active"}, "basicSlots": [{"id": "base-fri", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, "expected": {"date": "2026-10-02", "state": "active", "kind": "resolved", "values": {"startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}, "provenance": {"startTime": "basic_weekday", "endTime": "basic_weekday", "teacherCatalogId": "basic_weekday", "classroomCatalogId": "basic_weekday"}, "missing": [], "errors": []}}, {"name": "explicit historical date is never moved to basic weekday", "input": {"session": {"id": "stale-id:2026-10-07", "date": "2026-10-03", "state": "active"}, "basicSlots": [{"id": "base-fri", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, "expected": {"date": "2026-10-03", "state": "active", "kind": "resolved", "values": {"startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}, "provenance": {"startTime": "basic_shared", "endTime": "basic_shared", "teacherCatalogId": "basic_shared", "classroomCatalogId": "basic_shared"}, "missing": [], "errors": []}}, {"name": "off-weekday different basic times remain ambiguous per field", "input": {"session": {"id": "dated-exception", "date": "2026-10-03", "state": "active"}, "basicSlots": [{"id": "base-fri", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}, {"id": "base-wed", "weekday": 3, "startTime": "18:00", "endTime": "20:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, "expected": {"date": "2026-10-03", "state": "active", "kind": "unresolved", "values": {"startTime": null, "endTime": null, "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}, "provenance": {"startTime": "basic_shared", "endTime": "basic_shared", "teacherCatalogId": "basic_shared", "classroomCatalogId": "basic_shared"}, "missing": ["startTime", "endTime"], "errors": []}}, {"name": "explicit source slot selects basics without changing actual date", "input": {"session": {"id": "bound", "date": "2026-10-03", "sourceSlotId": "base-fri"}, "basicSlots": [{"id": "base-fri", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}, {"id": "other-sat", "weekday": 6, "startTime": "18:00", "endTime": "20:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, "expected": {"date": "2026-10-03", "state": "active", "kind": "resolved", "values": {"startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}, "provenance": {"startTime": "basic_bound_slot", "endTime": "basic_bound_slot", "teacherCatalogId": "basic_bound_slot", "classroomCatalogId": "basic_bound_slot"}, "missing": [], "errors": []}}, {"name": "partial override can resolve ambiguous basic start only", "input": {"session": {"id": "partial-ambiguous", "date": "2026-10-03", "startTime": "16:00"}, "basicSlots": [{"id": "base-fri", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}, {"id": "base-wed", "weekday": 3, "startTime": "15:00", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, "expected": {"date": "2026-10-03", "state": "active", "kind": "resolved", "values": {"startTime": "16:00", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}, "provenance": {"startTime": "session", "endTime": "basic_shared", "teacherCatalogId": "basic_shared", "classroomCatalogId": "basic_shared"}, "missing": [], "errors": []}}, {"name": "verified approved makeup values precede missing row and basics", "input": {"session": {"id": "prior-makeup", "date": "2026-10-15", "state": "makeup", "originalDate": "2026-10-14"}, "basicSlots": [{"id": "base-fri", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}, "approvedOverride": {"startTime": "15:00", "endTime": "17:00", "teacherCatalogId": "teacher-b", "classroomCatalogId": "room-b"}, "approvedOverrideVerified": true}, "expected": {"date": "2026-10-15", "state": "makeup", "kind": "resolved", "values": {"startTime": "15:00", "endTime": "17:00", "teacherCatalogId": "teacher-b", "classroomCatalogId": "room-b"}, "provenance": {"startTime": "approved_override", "endTime": "approved_override", "teacherCatalogId": "approved_override", "classroomCatalogId": "approved_override"}, "missing": [], "errors": []}}, {"name": "unverified approval source is not silently defaulted", "input": {"session": {"id": "unverified", "date": "2026-10-02"}, "basicSlots": [{"id": "base-fri", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}, "approvedOverride": {"startTime": "16:00"}, "approvedOverrideVerified": false}, "expected": {"date": "2026-10-02", "state": "active", "kind": "unresolved", "values": {"startTime": null, "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}, "provenance": {"startTime": "approved_override", "endTime": "basic_weekday", "teacherCatalogId": "basic_weekday", "classroomCatalogId": "basic_weekday"}, "missing": ["startTime"], "errors": ["startTime:unverified_approved_override"]}}, {"name": "same-day distinct IDs may share a date fallback", "input": {"session": {"id": "synthetic:2026-10-02:active", "date": "2026-10-02", "scheduleState": "active"}, "basicSlots": [{"id": "base-fri", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}, "sessionCountOnDate": 2, "dateOverride": {"teacherCatalogId": "teacher-b"}}, "expected": {"date": "2026-10-02", "state": "active", "kind": "resolved", "values": {"startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-b", "classroomCatalogId": "room-a"}, "provenance": {"startTime": "basic_weekday", "endTime": "basic_weekday", "teacherCatalogId": "date_override", "classroomCatalogId": "basic_weekday"}, "missing": [], "errors": []}}, {"name": "known invalid override interval stays invalid", "input": {"session": {"id": "invalid-range", "date": "2026-10-02", "startTime": "18:00"}, "basicSlots": [{"id": "base-fri", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, "expected": {"date": "2026-10-02", "state": "active", "kind": "unresolved", "values": {"startTime": "18:00", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}, "provenance": {"startTime": "session", "endTime": "basic_weekday", "teacherCatalogId": "basic_weekday", "classroomCatalogId": "basic_weekday"}, "missing": [], "errors": ["invalid_time_range"]}}, {"name": "invalid date cannot create a new date", "input": {"session": {"id": "bad-date", "date": "2026-02-30"}, "basicSlots": [{"id": "base-fri", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, "expected": {"date": "2026-02-30", "state": "active", "kind": "unresolved", "values": {}, "provenance": {}, "missing": [], "errors": ["invalid_date"]}}, {"name": "duplicate identity stays unresolved", "input": {"session": {"id": "synthetic:2026-10-02:active", "date": "2026-10-02", "scheduleState": "active"}, "basicSlots": [{"id": "base-fri", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}, "identityCount": 2}, "expected": {"date": "2026-10-02", "state": "active", "kind": "unresolved", "values": {}, "provenance": {}, "missing": [], "errors": ["ambiguous_identity"]}}]$fixture$::jsonb);
select is(dashboard_private.resolve_legacy_effective_schedule_v1(f->'input'),f->'expected','effective inheritance parity: '||(f->>'name')) from effective_contract_fixtures;

create function pg_temp.effective_contract_occupancy(p jsonb,class_key text) returns jsonb language plpgsql as $fn$
declare r jsonb:=dashboard_private.resolve_legacy_effective_schedule_v1(p);a text:=r#>>'{values,startTime}';b text:=r#>>'{values,endTime}';
begin
 if r->>'kind'='cancelled' then return null;end if;
 return jsonb_build_object('id',p#>>'{session,id}','classId',class_key,'date',r->>'date','state',r->>'state',
 'scope','all','startMinute',case when a is not null and not (r->'errors' ? 'invalid_time_range') then split_part(a,':',1)::int*60+split_part(a,':',2)::int end,
 'endMinute',case when b is not null and not (r->'errors' ? 'invalid_time_range') then split_part(b,':',1)::int*60+split_part(b,':',2)::int end,
 'teacherId',r#>>'{values,teacherCatalogId}','classroomId',r#>>'{values,classroomCatalogId}');
end $fn$;
create temp table effective_incidents as select value f from jsonb_array_elements($incident$[{"name": "central1b-1015", "candidate": {"session": {"id": "request-central1b", "date": "2026-10-15", "scheduleState": "makeup", "startTime": "15:00", "endTime": "17:00", "teacherCatalogId": "teacher-b", "classroomCatalogId": "room-b"}, "basicSlots": [{"id": "basic-request-central1b", "weekday": 4, "startTime": "15:00", "endTime": "17:00", "teacherCatalogId": "teacher-b", "classroomCatalogId": "room-b"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, "existing": [{"session": {"id": "prior-approved-makeup", "date": "2026-10-15", "scheduleState": "makeup", "originalDate": "2026-10-14"}, "basicSlots": [{"id": "basic-prior-approved-makeup", "weekday": 3, "startTime": "19:30", "endTime": "21:30", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}, "approvedOverride": {"startTime": "15:00", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}, "approvedOverrideVerified": true}], "expected_unresolved": 0}, {"name": "daegi2a-1009-not-a-confirmed-failure", "candidate": {"session": {"id": "request-daegi2a", "date": "2026-10-09", "scheduleState": "makeup", "startTime": "13:00", "endTime": "15:00", "teacherCatalogId": "teacher-b", "classroomCatalogId": "room-b"}, "basicSlots": [{"id": "basic-request-daegi2a", "weekday": 5, "startTime": "13:00", "endTime": "15:00", "teacherCatalogId": "teacher-b", "classroomCatalogId": "room-b"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, "existing": [], "expected_unresolved": 0}, {"name": "ohyun1a-1002", "candidate": {"session": {"id": "request-ohyun1a", "date": "2026-10-02", "scheduleState": "makeup", "startTime": "21:30", "endTime": "23:30", "teacherCatalogId": "teacher-b", "classroomCatalogId": "room-b"}, "basicSlots": [{"id": "basic-request-ohyun1a", "weekday": 5, "startTime": "21:30", "endTime": "23:30", "teacherCatalogId": "teacher-b", "classroomCatalogId": "room-b"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, "existing": [{"session": {"id": "history-2-0", "date": "2026-10-02", "scheduleState": "active"}, "basicSlots": [{"id": "basic-history-2-0", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, {"session": {"id": "history-2-1", "date": "2026-10-02", "scheduleState": "active"}, "basicSlots": [{"id": "basic-history-2-1", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, {"session": {"id": "history-2-2", "date": "2026-10-02", "scheduleState": "active"}, "basicSlots": [{"id": "basic-history-2-2", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, {"session": {"id": "history-2-3", "date": "2026-10-02", "scheduleState": "active"}, "basicSlots": [{"id": "basic-history-2-3", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, {"session": {"id": "history-2-4", "date": "2026-10-02", "scheduleState": "active"}, "basicSlots": [{"id": "basic-history-2-4", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, {"session": {"id": "history-2-5", "date": "2026-10-02", "scheduleState": "active"}, "basicSlots": [{"id": "basic-history-2-5", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, {"session": {"id": "history-2-6", "date": "2026-10-02", "scheduleState": "active"}, "basicSlots": [{"id": "basic-history-2-6", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, {"session": {"id": "history-2-7", "date": "2026-10-02", "scheduleState": "active"}, "basicSlots": [{"id": "basic-history-2-7", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, {"session": {"id": "history-2-8", "date": "2026-10-02", "scheduleState": "active"}, "basicSlots": [{"id": "basic-history-2-8", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, {"session": {"id": "history-2-9", "date": "2026-10-02", "scheduleState": "active"}, "basicSlots": [{"id": "basic-history-2-9", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, {"session": {"id": "history-2-10", "date": "2026-10-02", "scheduleState": "active"}, "basicSlots": [{"id": "basic-history-2-10", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, {"session": {"id": "history-2-11", "date": "2026-10-02", "scheduleState": "active"}, "basicSlots": [{"id": "basic-history-2-11", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, {"session": {"id": "history-2-12", "date": "2026-10-02", "scheduleState": "active"}, "basicSlots": [{"id": "basic-history-2-12", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, {"session": {"id": "history-2-13", "date": "2026-10-02", "scheduleState": "active"}, "basicSlots": [{"id": "basic-history-2-13", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, {"session": {"id": "history-2-14", "date": "2026-10-02", "scheduleState": "active"}, "basicSlots": [{"id": "basic-history-2-14", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, {"session": {"id": "history-2-15", "date": "2026-10-02", "scheduleState": "active"}, "basicSlots": [{"id": "basic-history-2-15", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, {"session": {"id": "history-2-16", "date": "2026-10-02", "scheduleState": "active"}, "basicSlots": [{"id": "basic-history-2-16", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, {"session": {"id": "history-2-17", "date": "2026-10-02", "scheduleState": "active"}, "basicSlots": [{"id": "basic-history-2-17", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, {"session": {"id": "history-2-18", "date": "2026-10-02", "scheduleState": "active"}, "basicSlots": [{"id": "basic-history-2-18", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, {"session": {"id": "history-2-19", "date": "2026-10-02", "scheduleState": "active"}, "basicSlots": [{"id": "basic-history-2-19", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, {"session": {"id": "history-2-20", "date": "2026-10-02", "scheduleState": "active"}, "basicSlots": [{"id": "basic-history-2-20", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, {"session": {"id": "history-2-21", "date": "2026-10-02", "scheduleState": "active"}, "basicSlots": [{"id": "basic-history-2-21", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, {"session": {"id": "history-2-22", "date": "2026-10-02", "scheduleState": "active"}, "basicSlots": [{"id": "basic-history-2-22", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, {"session": {"id": "history-2-23", "date": "2026-10-02", "scheduleState": "active"}, "basicSlots": [{"id": "basic-history-2-23", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, {"session": {"id": "history-2-24", "date": "2026-10-02", "scheduleState": "active"}, "basicSlots": [{"id": "basic-history-2-24", "weekday": 5, "startTime": "15:30", "endTime": "17:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}], "expected_unresolved": 0}, {"name": "daegi1b-1003", "candidate": {"session": {"id": "request-daegi1b", "date": "2026-10-03", "scheduleState": "makeup", "startTime": "18:00", "endTime": "20:00", "teacherCatalogId": "teacher-b", "classroomCatalogId": "room-b"}, "basicSlots": [{"id": "basic-request-daegi1b", "weekday": 6, "startTime": "18:00", "endTime": "20:00", "teacherCatalogId": "teacher-b", "classroomCatalogId": "room-b"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, "existing": [{"session": {"id": "history-3-0", "date": "2026-10-03", "scheduleState": "active"}, "basicSlots": [{"id": "basic-history-3-0", "weekday": 6, "startTime": "14:00", "endTime": "15:30", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, {"session": {"id": "history-3-1", "date": "2026-10-03", "scheduleState": "active"}, "basicSlots": [{"id": "basic-history-3-1", "weekday": 6, "startTime": "14:00", "endTime": "15:30", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, {"session": {"id": "history-3-2", "date": "2026-10-03", "scheduleState": "active"}, "basicSlots": [{"id": "basic-history-3-2", "weekday": 6, "startTime": "14:00", "endTime": "15:30", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, {"session": {"id": "history-3-3", "date": "2026-10-03", "scheduleState": "active"}, "basicSlots": [{"id": "basic-history-3-3", "weekday": 6, "startTime": "14:00", "endTime": "15:30", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, {"session": {"id": "history-3-4", "date": "2026-10-03", "scheduleState": "active"}, "basicSlots": [{"id": "basic-history-3-4", "weekday": 6, "startTime": "14:00", "endTime": "15:30", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, {"session": {"id": "history-3-5", "date": "2026-10-03", "scheduleState": "active"}, "basicSlots": [{"id": "basic-history-3-5", "weekday": 6, "startTime": "14:00", "endTime": "15:30", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, {"session": {"id": "history-3-6", "date": "2026-10-03", "scheduleState": "active"}, "basicSlots": [{"id": "basic-history-3-6", "weekday": 6, "startTime": "14:00", "endTime": "15:30", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, {"session": {"id": "history-3-7", "date": "2026-10-03", "scheduleState": "active"}, "basicSlots": [{"id": "basic-history-3-7", "weekday": 6, "startTime": "14:00", "endTime": "15:30", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, {"session": {"id": "history-3-8", "date": "2026-10-03", "scheduleState": "active"}, "basicSlots": [{"id": "basic-history-3-8", "weekday": 6, "startTime": "14:00", "endTime": "15:30", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, {"session": {"id": "history-3-9", "date": "2026-10-03", "scheduleState": "active"}, "basicSlots": [{"id": "basic-history-3-9", "weekday": 6, "startTime": "14:00", "endTime": "15:30", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, {"session": {"id": "history-3-10", "date": "2026-10-03", "scheduleState": "active"}, "basicSlots": [{"id": "basic-history-3-10", "weekday": 6, "startTime": "14:00", "endTime": "15:30", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, {"session": {"id": "history-3-11", "date": "2026-10-03", "scheduleState": "active"}, "basicSlots": [{"id": "basic-history-3-11", "weekday": 6, "startTime": "14:00", "endTime": "15:30", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, {"session": {"id": "history-3-12", "date": "2026-10-03", "scheduleState": "active"}, "basicSlots": [{"id": "basic-history-3-12", "weekday": 6, "startTime": "14:00", "endTime": "15:30", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, {"session": {"id": "history-3-13", "date": "2026-10-03", "scheduleState": "active"}, "basicSlots": [{"id": "basic-history-3-13", "weekday": 6, "startTime": "14:00", "endTime": "15:30", "teacherCatalogId": "teacher-a", "classroomCatalogId": "room-a"}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}, {"session": {"id": "past-makeup-missing-basic-room", "date": "2026-10-03", "scheduleState": "makeup", "originalDate": "2026-10-04"}, "basicSlots": [{"id": "basic-past-makeup-missing-basic-room", "weekday": 6, "startTime": "16:30", "endTime": "18:00", "teacherCatalogId": "teacher-a", "classroomCatalogId": null}], "catalogs": {"teachers": [{"id": "teacher-a", "name": "기본 교사"}, {"id": "teacher-b", "name": "다른 교사"}, {"id": "teacher-hidden", "name": "숨김 교사", "isVisible": false}], "rooms": [{"id": "room-a", "name": "기본 강의실"}, {"id": "room-b", "name": "다른 강의실"}]}}], "expected_unresolved": 0}]$incident$::jsonb);

select is(dashboard_private.resolve_legacy_effective_schedule_v1(f->'candidate')->>'kind','resolved','current target candidate resolves: '||(f->>'name')) from effective_incidents;
select is((select count(*)::int from jsonb_array_elements(f->'existing') b where dashboard_private.resolve_legacy_effective_schedule_v1(b)->>'kind'='unresolved'),(f->>'expected_unresolved')::int,'only genuinely missing basics remain unresolved: '||(f->>'name')) from effective_incidents;
select ok(not exists(select 1 from jsonb_array_elements(f->'existing') b where
 case when dashboard_private.resolve_legacy_effective_schedule_v1(b)->>'kind'='resolved'
 then dashboard_private.timetable_intersects_v1(pg_temp.effective_contract_occupancy(f->'candidate','requested'),pg_temp.effective_contract_occupancy(b,'existing'))
 else dashboard_private.timetable_blocker_intersects_v2(pg_temp.effective_contract_occupancy(f->'candidate','requested'),pg_temp.effective_contract_occupancy(b,'existing')) end),
 'unchanged real predicates do not falsely block incident shape: '||(f->>'name')) from effective_incidents;
-- Positive controls: resolution must not disable any collision predicate.
create temp table effective_collision_controls as
select pg_temp.effective_contract_occupancy(f->'candidate','requested') candidate from effective_incidents where f->>'name'='ohyun1a-1002';
select ok(dashboard_private.timetable_intersects_v1(candidate,candidate||'{"id":"other-room","classId":"different","teacherId":"teacher-a"}'::jsonb),'known same-room conflict remains rejected by real predicate') from effective_collision_controls;
select ok(dashboard_private.timetable_intersects_v1(candidate,candidate||'{"id":"other-teacher","classId":"different","classroomId":"room-a"}'::jsonb),'known same-teacher conflict remains rejected by real predicate') from effective_collision_controls;
select ok(dashboard_private.timetable_blocker_intersects_v2(candidate,candidate||'{"id":"missing-room","classId":"different","teacherId":"teacher-a","classroomId":null,"scope":"all"}'::jsonb),'genuinely missing basic room still blocks overlapping occupancy') from effective_collision_controls;
select ok(dashboard_private.timetable_blocker_intersects_v2(candidate,candidate||'{"id":"cleared-teacher","classId":"different","teacherId":null,"classroomId":"room-a","scope":"all"}'::jsonb),'explicitly cleared teacher still blocks overlapping occupancy') from effective_collision_controls;
select ok(not dashboard_private.timetable_intersects_v1(candidate,candidate||'{"id":"adjacent","startMinute":1200,"endMinute":1290}'::jsonb),'known adjacent lessons do not overlap at a shared endpoint') from effective_collision_controls;
select ok(dashboard_private.timetable_blocker_intersects_v2(candidate||'{"teacherId":"teacher-a"}'::jsonb,pg_temp.effective_contract_occupancy(f->'input','different')),'invalid interval retains unknown bounds and cannot evade real blocker predicate') from effective_collision_controls cross join effective_contract_fixtures where f->>'name'='known invalid override interval stays invalid';

-- BEGIN EFFECTIVE APPROVAL PRODUCER FIXTURE
create function pg_temp.effective_approvals() returns jsonb language sql immutable as $f$ select $effective_approvals$[{"n":1,"schedule":"금 10:00-11:00","teacher":{"id":"ae041004-0000-4000-8000-000000000001","name":"Inheritance teacher 1"},"room":{"id":"ae041004-0000-4000-8000-000000000011","name":"Inheritance room 11"},"request":{"id":"ae041004-0000-4000-8000-000000000101","class_id":"ae041004-0000-4000-8000-000000000201","class_name":"Inheritance approval 1","subject":"영어","request_kind":"cancel_makeup","cancel_date":"2026-10-16","teacher_catalog_id":"ae041004-0000-4000-8000-000000000001","makeup_start_at":"2026-10-15T15:00:00+09:00","makeup_end_at":"2026-10-15T17:00:00+09:00","makeup_classroom":"Inheritance room 11","makeup_slots":[{"startAt":"2026-10-15T15:00:00+09:00","endAt":"2026-10-15T17:00:00+09:00","classroom":"Inheritance room 11"}]},"plan":{"sessions":[{"id":"original-1","sessionKey":"original-1","date":"2026-10-16","state":"active","scheduleState":"active","isForced":false,"originalDate":"","makeupDate":"","teacherNote":"Synthetic content must remain","textbookEntries":[{"textbookId":"synthetic-book","actual":{"start":1,"end":3}}]}],"sessionStates":{}},"after":{"sessions":[{"id":"original-1","sessionKey":"original-1","date":"2026-10-16","state":"exception","scheduleState":"exception","isForced":false,"originalDate":"","makeupDate":"","teacherNote":"Synthetic content must remain","textbookEntries":[{"textbookId":"synthetic-book","actual":{"start":1,"end":3}}],"makeupRequestId":"ae041004-0000-4000-8000-000000000101","makeupRequestRole":"cancel","memo":"휴강"},{"id":"makeup-request:ae041004-0000-4000-8000-000000000101:0","sessionKey":"makeup-request:ae041004-0000-4000-8000-000000000101:0","makeupRequestId":"ae041004-0000-4000-8000-000000000101","date":"2026-10-15","startTime":"15:00","endTime":"17:00","teacherCatalogId":"ae041004-0000-4000-8000-000000000001","teacherName":"Inheritance teacher 1","classroomCatalogId":"ae041004-0000-4000-8000-000000000011","classroomName":"Inheritance room 11","scheduleState":"makeup","state":"makeup","originalDate":"2026-10-16","makeupDate":"","isForced":false,"sessionNumber":null,"memo":"보강","publicNote":"","teacherNote":"","progressStatus":"pending","textbookEntries":[]}],"sessionStates":{"2026-10-16":{"state":"exception","memo":"휴강","makeupDate":""}}},"patch":{"actor_profile_id":"ae041004-0000-4000-8000-000000000901","final_note":"Synthetic inheritance integration","schedule_plan_before":{"sessions":[{"id":"original-1","sessionKey":"original-1","date":"2026-10-16","state":"active","scheduleState":"active","isForced":false,"originalDate":"","makeupDate":"","teacherNote":"Synthetic content must remain","textbookEntries":[{"textbookId":"synthetic-book","actual":{"start":1,"end":3}}]}],"sessionStates":{}},"schedule_plan_after":{"sessions":[{"id":"original-1","sessionKey":"original-1","date":"2026-10-16","state":"exception","scheduleState":"exception","isForced":false,"originalDate":"","makeupDate":"","teacherNote":"Synthetic content must remain","textbookEntries":[{"textbookId":"synthetic-book","actual":{"start":1,"end":3}}],"makeupRequestId":"ae041004-0000-4000-8000-000000000101","makeupRequestRole":"cancel","memo":"휴강"},{"id":"makeup-request:ae041004-0000-4000-8000-000000000101:0","sessionKey":"makeup-request:ae041004-0000-4000-8000-000000000101:0","makeupRequestId":"ae041004-0000-4000-8000-000000000101","date":"2026-10-15","startTime":"15:00","endTime":"17:00","teacherCatalogId":"ae041004-0000-4000-8000-000000000001","teacherName":"Inheritance teacher 1","classroomCatalogId":"ae041004-0000-4000-8000-000000000011","classroomName":"Inheritance room 11","scheduleState":"makeup","state":"makeup","originalDate":"2026-10-16","makeupDate":"","isForced":false,"sessionNumber":null,"memo":"보강","publicNote":"","teacherNote":"","progressStatus":"pending","textbookEntries":[]}],"sessionStates":{"2026-10-16":{"state":"exception","memo":"휴강","makeupDate":""}}},"cancel_academic_event_id":"ae041004-0000-4000-8000-000000001010","makeup_academic_event_id":"ae041004-0000-4000-8000-000000001011","makeup_academic_event_ids":["ae041004-0000-4000-8000-000000001011"],"calendar_events":[{"id":"ae041004-0000-4000-8000-000000001010","title":"[휴강] Inheritance approval 1","date":"2026-10-16","type":"팁스","grade":"all","note":"[[TIPS_MAKEUP]] {\"kind\":\"cancel\",\"requestId\":\"ae041004-0000-4000-8000-000000000101\",\"className\":\"Inheritance approval 1\",\"subject\":\"영어\",\"cancelDate\":\"2026-10-16\",\"reason\":\"\"}"},{"id":"ae041004-0000-4000-8000-000000001011","title":"[보강] Inheritance approval 1 · Inheritance room 11","date":"2026-10-15","type":"팁스","grade":"all","note":"[[TIPS_MAKEUP]] {\"kind\":\"makeup\",\"requestId\":\"ae041004-0000-4000-8000-000000000101\",\"className\":\"Inheritance approval 1\",\"subject\":\"영어\",\"classroom\":\"Inheritance room 11\",\"startAt\":\"2026-10-15T15:00:00+09:00\",\"endAt\":\"2026-10-15T17:00:00+09:00\",\"slotIndex\":0,\"reason\":\"\"}"}]}},{"n":2,"schedule":"월 10:00-11:00","teacher":{"id":"ae041004-0000-4000-8000-000000000001","name":"Inheritance teacher 1"},"room":{"id":"ae041004-0000-4000-8000-000000000011","name":"Inheritance room 11"},"request":{"id":"ae041004-0000-4000-8000-000000000102","class_id":"ae041004-0000-4000-8000-000000000202","class_name":"Inheritance approval 2","subject":"영어","request_kind":"cancel_makeup","cancel_date":"2026-10-12","teacher_catalog_id":"ae041004-0000-4000-8000-000000000001","makeup_start_at":"2026-10-09T13:00:00+09:00","makeup_end_at":"2026-10-09T15:00:00+09:00","makeup_classroom":"Inheritance room 11","makeup_slots":[{"startAt":"2026-10-09T13:00:00+09:00","endAt":"2026-10-09T15:00:00+09:00","classroom":"Inheritance room 11"}]},"plan":{"sessions":[{"id":"original-2","sessionKey":"original-2","date":"2026-10-12","state":"active","scheduleState":"active","isForced":false,"originalDate":"","makeupDate":"","teacherNote":"Synthetic content must remain","textbookEntries":[{"textbookId":"synthetic-book","actual":{"start":1,"end":3}}]}],"sessionStates":{}},"after":{"sessions":[{"id":"original-2","sessionKey":"original-2","date":"2026-10-12","state":"exception","scheduleState":"exception","isForced":false,"originalDate":"","makeupDate":"","teacherNote":"Synthetic content must remain","textbookEntries":[{"textbookId":"synthetic-book","actual":{"start":1,"end":3}}],"makeupRequestId":"ae041004-0000-4000-8000-000000000102","makeupRequestRole":"cancel","memo":"휴강"},{"id":"makeup-request:ae041004-0000-4000-8000-000000000102:0","sessionKey":"makeup-request:ae041004-0000-4000-8000-000000000102:0","makeupRequestId":"ae041004-0000-4000-8000-000000000102","date":"2026-10-09","startTime":"13:00","endTime":"15:00","teacherCatalogId":"ae041004-0000-4000-8000-000000000001","teacherName":"Inheritance teacher 1","classroomCatalogId":"ae041004-0000-4000-8000-000000000011","classroomName":"Inheritance room 11","scheduleState":"makeup","state":"makeup","originalDate":"2026-10-12","makeupDate":"","isForced":false,"sessionNumber":null,"memo":"보강","publicNote":"","teacherNote":"","progressStatus":"pending","textbookEntries":[]}],"sessionStates":{"2026-10-12":{"state":"exception","memo":"휴강","makeupDate":""}}},"patch":{"actor_profile_id":"ae041004-0000-4000-8000-000000000901","final_note":"Synthetic inheritance integration","schedule_plan_before":{"sessions":[{"id":"original-2","sessionKey":"original-2","date":"2026-10-12","state":"active","scheduleState":"active","isForced":false,"originalDate":"","makeupDate":"","teacherNote":"Synthetic content must remain","textbookEntries":[{"textbookId":"synthetic-book","actual":{"start":1,"end":3}}]}],"sessionStates":{}},"schedule_plan_after":{"sessions":[{"id":"original-2","sessionKey":"original-2","date":"2026-10-12","state":"exception","scheduleState":"exception","isForced":false,"originalDate":"","makeupDate":"","teacherNote":"Synthetic content must remain","textbookEntries":[{"textbookId":"synthetic-book","actual":{"start":1,"end":3}}],"makeupRequestId":"ae041004-0000-4000-8000-000000000102","makeupRequestRole":"cancel","memo":"휴강"},{"id":"makeup-request:ae041004-0000-4000-8000-000000000102:0","sessionKey":"makeup-request:ae041004-0000-4000-8000-000000000102:0","makeupRequestId":"ae041004-0000-4000-8000-000000000102","date":"2026-10-09","startTime":"13:00","endTime":"15:00","teacherCatalogId":"ae041004-0000-4000-8000-000000000001","teacherName":"Inheritance teacher 1","classroomCatalogId":"ae041004-0000-4000-8000-000000000011","classroomName":"Inheritance room 11","scheduleState":"makeup","state":"makeup","originalDate":"2026-10-12","makeupDate":"","isForced":false,"sessionNumber":null,"memo":"보강","publicNote":"","teacherNote":"","progressStatus":"pending","textbookEntries":[]}],"sessionStates":{"2026-10-12":{"state":"exception","memo":"휴강","makeupDate":""}}},"cancel_academic_event_id":"ae041004-0000-4000-8000-000000001020","makeup_academic_event_id":"ae041004-0000-4000-8000-000000001021","makeup_academic_event_ids":["ae041004-0000-4000-8000-000000001021"],"calendar_events":[{"id":"ae041004-0000-4000-8000-000000001020","title":"[휴강] Inheritance approval 2","date":"2026-10-12","type":"팁스","grade":"all","note":"[[TIPS_MAKEUP]] {\"kind\":\"cancel\",\"requestId\":\"ae041004-0000-4000-8000-000000000102\",\"className\":\"Inheritance approval 2\",\"subject\":\"영어\",\"cancelDate\":\"2026-10-12\",\"reason\":\"\"}"},{"id":"ae041004-0000-4000-8000-000000001021","title":"[보강] Inheritance approval 2 · Inheritance room 11","date":"2026-10-09","type":"팁스","grade":"all","note":"[[TIPS_MAKEUP]] {\"kind\":\"makeup\",\"requestId\":\"ae041004-0000-4000-8000-000000000102\",\"className\":\"Inheritance approval 2\",\"subject\":\"영어\",\"classroom\":\"Inheritance room 11\",\"startAt\":\"2026-10-09T13:00:00+09:00\",\"endAt\":\"2026-10-09T15:00:00+09:00\",\"slotIndex\":0,\"reason\":\"\"}"}]}},{"n":3,"schedule":"목 10:00-11:00","teacher":{"id":"ae041004-0000-4000-8000-000000000001","name":"Inheritance teacher 1"},"room":{"id":"ae041004-0000-4000-8000-000000000011","name":"Inheritance room 11"},"request":{"id":"ae041004-0000-4000-8000-000000000103","class_id":"ae041004-0000-4000-8000-000000000203","class_name":"Inheritance approval 3","subject":"영어","request_kind":"cancel_makeup","cancel_date":"2026-10-15","teacher_catalog_id":"ae041004-0000-4000-8000-000000000001","makeup_start_at":"2026-10-02T21:30:00+09:00","makeup_end_at":"2026-10-02T23:30:00+09:00","makeup_classroom":"Inheritance room 11","makeup_slots":[{"startAt":"2026-10-02T21:30:00+09:00","endAt":"2026-10-02T23:30:00+09:00","classroom":"Inheritance room 11"}]},"plan":{"sessions":[{"id":"original-3","sessionKey":"original-3","date":"2026-10-15","state":"active","scheduleState":"active","isForced":false,"originalDate":"","makeupDate":"","teacherNote":"Synthetic content must remain","textbookEntries":[{"textbookId":"synthetic-book","actual":{"start":1,"end":3}}]}],"sessionStates":{}},"after":{"sessions":[{"id":"original-3","sessionKey":"original-3","date":"2026-10-15","state":"exception","scheduleState":"exception","isForced":false,"originalDate":"","makeupDate":"","teacherNote":"Synthetic content must remain","textbookEntries":[{"textbookId":"synthetic-book","actual":{"start":1,"end":3}}],"makeupRequestId":"ae041004-0000-4000-8000-000000000103","makeupRequestRole":"cancel","memo":"휴강"},{"id":"makeup-request:ae041004-0000-4000-8000-000000000103:0","sessionKey":"makeup-request:ae041004-0000-4000-8000-000000000103:0","makeupRequestId":"ae041004-0000-4000-8000-000000000103","date":"2026-10-02","startTime":"21:30","endTime":"23:30","teacherCatalogId":"ae041004-0000-4000-8000-000000000001","teacherName":"Inheritance teacher 1","classroomCatalogId":"ae041004-0000-4000-8000-000000000011","classroomName":"Inheritance room 11","scheduleState":"makeup","state":"makeup","originalDate":"2026-10-15","makeupDate":"","isForced":false,"sessionNumber":null,"memo":"보강","publicNote":"","teacherNote":"","progressStatus":"pending","textbookEntries":[]}],"sessionStates":{"2026-10-15":{"state":"exception","memo":"휴강","makeupDate":""}}},"patch":{"actor_profile_id":"ae041004-0000-4000-8000-000000000901","final_note":"Synthetic inheritance integration","schedule_plan_before":{"sessions":[{"id":"original-3","sessionKey":"original-3","date":"2026-10-15","state":"active","scheduleState":"active","isForced":false,"originalDate":"","makeupDate":"","teacherNote":"Synthetic content must remain","textbookEntries":[{"textbookId":"synthetic-book","actual":{"start":1,"end":3}}]}],"sessionStates":{}},"schedule_plan_after":{"sessions":[{"id":"original-3","sessionKey":"original-3","date":"2026-10-15","state":"exception","scheduleState":"exception","isForced":false,"originalDate":"","makeupDate":"","teacherNote":"Synthetic content must remain","textbookEntries":[{"textbookId":"synthetic-book","actual":{"start":1,"end":3}}],"makeupRequestId":"ae041004-0000-4000-8000-000000000103","makeupRequestRole":"cancel","memo":"휴강"},{"id":"makeup-request:ae041004-0000-4000-8000-000000000103:0","sessionKey":"makeup-request:ae041004-0000-4000-8000-000000000103:0","makeupRequestId":"ae041004-0000-4000-8000-000000000103","date":"2026-10-02","startTime":"21:30","endTime":"23:30","teacherCatalogId":"ae041004-0000-4000-8000-000000000001","teacherName":"Inheritance teacher 1","classroomCatalogId":"ae041004-0000-4000-8000-000000000011","classroomName":"Inheritance room 11","scheduleState":"makeup","state":"makeup","originalDate":"2026-10-15","makeupDate":"","isForced":false,"sessionNumber":null,"memo":"보강","publicNote":"","teacherNote":"","progressStatus":"pending","textbookEntries":[]}],"sessionStates":{"2026-10-15":{"state":"exception","memo":"휴강","makeupDate":""}}},"cancel_academic_event_id":"ae041004-0000-4000-8000-000000001030","makeup_academic_event_id":"ae041004-0000-4000-8000-000000001031","makeup_academic_event_ids":["ae041004-0000-4000-8000-000000001031"],"calendar_events":[{"id":"ae041004-0000-4000-8000-000000001030","title":"[휴강] Inheritance approval 3","date":"2026-10-15","type":"팁스","grade":"all","note":"[[TIPS_MAKEUP]] {\"kind\":\"cancel\",\"requestId\":\"ae041004-0000-4000-8000-000000000103\",\"className\":\"Inheritance approval 3\",\"subject\":\"영어\",\"cancelDate\":\"2026-10-15\",\"reason\":\"\"}"},{"id":"ae041004-0000-4000-8000-000000001031","title":"[보강] Inheritance approval 3 · Inheritance room 11","date":"2026-10-02","type":"팁스","grade":"all","note":"[[TIPS_MAKEUP]] {\"kind\":\"makeup\",\"requestId\":\"ae041004-0000-4000-8000-000000000103\",\"className\":\"Inheritance approval 3\",\"subject\":\"영어\",\"classroom\":\"Inheritance room 11\",\"startAt\":\"2026-10-02T21:30:00+09:00\",\"endAt\":\"2026-10-02T23:30:00+09:00\",\"slotIndex\":0,\"reason\":\"\"}"}]}},{"n":4,"schedule":"수 10:00-11:00","teacher":{"id":"ae041004-0000-4000-8000-000000000001","name":"Inheritance teacher 1"},"room":{"id":"ae041004-0000-4000-8000-000000000011","name":"Inheritance room 11"},"request":{"id":"ae041004-0000-4000-8000-000000000104","class_id":"ae041004-0000-4000-8000-000000000204","class_name":"Inheritance approval 4","subject":"영어","request_kind":"cancel_makeup","cancel_date":"2026-10-14","teacher_catalog_id":"ae041004-0000-4000-8000-000000000001","makeup_start_at":"2026-10-03T18:00:00+09:00","makeup_end_at":"2026-10-03T20:00:00+09:00","makeup_classroom":"Inheritance room 11","makeup_slots":[{"startAt":"2026-10-03T18:00:00+09:00","endAt":"2026-10-03T20:00:00+09:00","classroom":"Inheritance room 11"}]},"plan":{"sessions":[{"id":"original-4","sessionKey":"original-4","date":"2026-10-14","state":"active","scheduleState":"active","isForced":false,"originalDate":"","makeupDate":"","teacherNote":"Synthetic content must remain","textbookEntries":[{"textbookId":"synthetic-book","actual":{"start":1,"end":3}}]}],"sessionStates":{}},"after":{"sessions":[{"id":"original-4","sessionKey":"original-4","date":"2026-10-14","state":"exception","scheduleState":"exception","isForced":false,"originalDate":"","makeupDate":"","teacherNote":"Synthetic content must remain","textbookEntries":[{"textbookId":"synthetic-book","actual":{"start":1,"end":3}}],"makeupRequestId":"ae041004-0000-4000-8000-000000000104","makeupRequestRole":"cancel","memo":"휴강"},{"id":"makeup-request:ae041004-0000-4000-8000-000000000104:0","sessionKey":"makeup-request:ae041004-0000-4000-8000-000000000104:0","makeupRequestId":"ae041004-0000-4000-8000-000000000104","date":"2026-10-03","startTime":"18:00","endTime":"20:00","teacherCatalogId":"ae041004-0000-4000-8000-000000000001","teacherName":"Inheritance teacher 1","classroomCatalogId":"ae041004-0000-4000-8000-000000000011","classroomName":"Inheritance room 11","scheduleState":"makeup","state":"makeup","originalDate":"2026-10-14","makeupDate":"","isForced":false,"sessionNumber":null,"memo":"보강","publicNote":"","teacherNote":"","progressStatus":"pending","textbookEntries":[]}],"sessionStates":{"2026-10-14":{"state":"exception","memo":"휴강","makeupDate":""}}},"patch":{"actor_profile_id":"ae041004-0000-4000-8000-000000000901","final_note":"Synthetic inheritance integration","schedule_plan_before":{"sessions":[{"id":"original-4","sessionKey":"original-4","date":"2026-10-14","state":"active","scheduleState":"active","isForced":false,"originalDate":"","makeupDate":"","teacherNote":"Synthetic content must remain","textbookEntries":[{"textbookId":"synthetic-book","actual":{"start":1,"end":3}}]}],"sessionStates":{}},"schedule_plan_after":{"sessions":[{"id":"original-4","sessionKey":"original-4","date":"2026-10-14","state":"exception","scheduleState":"exception","isForced":false,"originalDate":"","makeupDate":"","teacherNote":"Synthetic content must remain","textbookEntries":[{"textbookId":"synthetic-book","actual":{"start":1,"end":3}}],"makeupRequestId":"ae041004-0000-4000-8000-000000000104","makeupRequestRole":"cancel","memo":"휴강"},{"id":"makeup-request:ae041004-0000-4000-8000-000000000104:0","sessionKey":"makeup-request:ae041004-0000-4000-8000-000000000104:0","makeupRequestId":"ae041004-0000-4000-8000-000000000104","date":"2026-10-03","startTime":"18:00","endTime":"20:00","teacherCatalogId":"ae041004-0000-4000-8000-000000000001","teacherName":"Inheritance teacher 1","classroomCatalogId":"ae041004-0000-4000-8000-000000000011","classroomName":"Inheritance room 11","scheduleState":"makeup","state":"makeup","originalDate":"2026-10-14","makeupDate":"","isForced":false,"sessionNumber":null,"memo":"보강","publicNote":"","teacherNote":"","progressStatus":"pending","textbookEntries":[]}],"sessionStates":{"2026-10-14":{"state":"exception","memo":"휴강","makeupDate":""}}},"cancel_academic_event_id":"ae041004-0000-4000-8000-000000001040","makeup_academic_event_id":"ae041004-0000-4000-8000-000000001041","makeup_academic_event_ids":["ae041004-0000-4000-8000-000000001041"],"calendar_events":[{"id":"ae041004-0000-4000-8000-000000001040","title":"[휴강] Inheritance approval 4","date":"2026-10-14","type":"팁스","grade":"all","note":"[[TIPS_MAKEUP]] {\"kind\":\"cancel\",\"requestId\":\"ae041004-0000-4000-8000-000000000104\",\"className\":\"Inheritance approval 4\",\"subject\":\"영어\",\"cancelDate\":\"2026-10-14\",\"reason\":\"\"}"},{"id":"ae041004-0000-4000-8000-000000001041","title":"[보강] Inheritance approval 4 · Inheritance room 11","date":"2026-10-03","type":"팁스","grade":"all","note":"[[TIPS_MAKEUP]] {\"kind\":\"makeup\",\"requestId\":\"ae041004-0000-4000-8000-000000000104\",\"className\":\"Inheritance approval 4\",\"subject\":\"영어\",\"classroom\":\"Inheritance room 11\",\"startAt\":\"2026-10-03T18:00:00+09:00\",\"endAt\":\"2026-10-03T20:00:00+09:00\",\"slotIndex\":0,\"reason\":\"\"}"}]}},{"n":5,"schedule":"수 19:30-21:30","teacher":{"id":"ae041004-0000-4000-8000-000000000002","name":"Inheritance teacher 2"},"room":{"id":"ae041004-0000-4000-8000-000000000012","name":"Inheritance room 12"},"request":{"id":"ae041004-0000-4000-8000-000000000105","class_id":"ae041004-0000-4000-8000-000000000205","class_name":"Inheritance approval 5","subject":"영어","request_kind":"cancel_makeup","cancel_date":"2026-10-14","teacher_catalog_id":"ae041004-0000-4000-8000-000000000002","makeup_start_at":"2026-10-15T15:00:00+09:00","makeup_end_at":"2026-10-15T17:00:00+09:00","makeup_classroom":"Inheritance room 12","makeup_slots":[{"startAt":"2026-10-15T15:00:00+09:00","endAt":"2026-10-15T17:00:00+09:00","classroom":"Inheritance room 12"}]},"plan":{"sessions":[{"id":"original-5","sessionKey":"original-5","date":"2026-10-14","state":"active","scheduleState":"active","isForced":false,"originalDate":"","makeupDate":"","teacherNote":"Synthetic content must remain","textbookEntries":[{"textbookId":"synthetic-book","actual":{"start":1,"end":3}}]}],"sessionStates":{}},"after":{"sessions":[{"id":"original-5","sessionKey":"original-5","date":"2026-10-14","state":"exception","scheduleState":"exception","isForced":false,"originalDate":"","makeupDate":"","teacherNote":"Synthetic content must remain","textbookEntries":[{"textbookId":"synthetic-book","actual":{"start":1,"end":3}}],"makeupRequestId":"ae041004-0000-4000-8000-000000000105","makeupRequestRole":"cancel","memo":"휴강"},{"id":"historical-approved-makeup","sessionKey":"historical-approved-makeup","date":"2026-10-15","scheduleState":"makeup","state":"makeup","originalDate":"2026-10-14","makeupDate":"","isForced":false,"sessionNumber":null,"memo":"보강","publicNote":"","teacherNote":"","progressStatus":"pending","textbookEntries":[]}],"sessionStates":{"2026-10-14":{"state":"exception","memo":"휴강","makeupDate":""}}},"patch":{"actor_profile_id":"ae041004-0000-4000-8000-000000000901","final_note":"Synthetic inheritance integration","schedule_plan_before":{"sessions":[{"id":"original-5","sessionKey":"original-5","date":"2026-10-14","state":"active","scheduleState":"active","isForced":false,"originalDate":"","makeupDate":"","teacherNote":"Synthetic content must remain","textbookEntries":[{"textbookId":"synthetic-book","actual":{"start":1,"end":3}}]}],"sessionStates":{}},"schedule_plan_after":{"sessions":[{"id":"original-5","sessionKey":"original-5","date":"2026-10-14","state":"exception","scheduleState":"exception","isForced":false,"originalDate":"","makeupDate":"","teacherNote":"Synthetic content must remain","textbookEntries":[{"textbookId":"synthetic-book","actual":{"start":1,"end":3}}],"makeupRequestId":"ae041004-0000-4000-8000-000000000105","makeupRequestRole":"cancel","memo":"휴강"},{"id":"historical-approved-makeup","sessionKey":"historical-approved-makeup","date":"2026-10-15","scheduleState":"makeup","state":"makeup","originalDate":"2026-10-14","makeupDate":"","isForced":false,"sessionNumber":null,"memo":"보강","publicNote":"","teacherNote":"","progressStatus":"pending","textbookEntries":[]}],"sessionStates":{"2026-10-14":{"state":"exception","memo":"휴강","makeupDate":""}}},"cancel_academic_event_id":"ae041004-0000-4000-8000-000000001050","makeup_academic_event_id":"ae041004-0000-4000-8000-000000001051","makeup_academic_event_ids":["ae041004-0000-4000-8000-000000001051"],"calendar_events":[{"id":"ae041004-0000-4000-8000-000000001050","title":"[휴강] Inheritance approval 5","date":"2026-10-14","type":"팁스","grade":"all","note":"[[TIPS_MAKEUP]] {\"kind\":\"cancel\",\"requestId\":\"ae041004-0000-4000-8000-000000000105\",\"className\":\"Inheritance approval 5\",\"subject\":\"영어\",\"cancelDate\":\"2026-10-14\",\"reason\":\"\"}"},{"id":"ae041004-0000-4000-8000-000000001051","title":"[보강] Inheritance approval 5 · Inheritance room 12","date":"2026-10-15","type":"팁스","grade":"all","note":"[[TIPS_MAKEUP]] {\"kind\":\"makeup\",\"requestId\":\"ae041004-0000-4000-8000-000000000105\",\"className\":\"Inheritance approval 5\",\"subject\":\"영어\",\"classroom\":\"Inheritance room 12\",\"startAt\":\"2026-10-15T15:00:00+09:00\",\"endAt\":\"2026-10-15T17:00:00+09:00\",\"slotIndex\":0,\"reason\":\"\"}"}]}},{"n":6,"schedule":"수 21:30-22:30","teacher":{"id":"ae041004-0000-4000-8000-000000000002","name":"Inheritance teacher 2"},"room":{"id":"ae041004-0000-4000-8000-000000000012","name":"Inheritance room 12"},"request":{"id":"ae041004-0000-4000-8000-000000000106","class_id":"ae041004-0000-4000-8000-000000000206","class_name":"Inheritance approval 6","subject":"영어","request_kind":"cancel_makeup","cancel_date":"2026-10-14","teacher_catalog_id":"ae041004-0000-4000-8000-000000000002","makeup_start_at":"2026-10-15T23:00:00+09:00","makeup_end_at":"2026-10-16T00:00:00+09:00","makeup_classroom":"Inheritance room 12","makeup_slots":[{"startAt":"2026-10-15T23:00:00+09:00","endAt":"2026-10-16T00:00:00+09:00","classroom":"Inheritance room 12"}]},"plan":{"sessions":[{"id":"original-6","sessionKey":"original-6","date":"2026-10-14","state":"active","scheduleState":"active","isForced":false,"originalDate":"","makeupDate":"","teacherNote":"Synthetic content must remain","textbookEntries":[{"textbookId":"synthetic-book","actual":{"start":1,"end":3}}]}],"sessionStates":{}},"after":{"sessions":[{"id":"original-6","sessionKey":"original-6","date":"2026-10-14","state":"exception","scheduleState":"exception","isForced":false,"originalDate":"","makeupDate":"","teacherNote":"Synthetic content must remain","textbookEntries":[{"textbookId":"synthetic-book","actual":{"start":1,"end":3}}],"makeupRequestId":"ae041004-0000-4000-8000-000000000106","makeupRequestRole":"cancel","memo":"휴강"},{"id":"historical-midnight-makeup","sessionKey":"historical-midnight-makeup","date":"2026-10-15","scheduleState":"makeup","state":"makeup","originalDate":"2026-10-14","makeupDate":"","isForced":false,"sessionNumber":null,"memo":"보강","publicNote":"","teacherNote":"","progressStatus":"pending","textbookEntries":[]}],"sessionStates":{"2026-10-14":{"state":"exception","memo":"휴강","makeupDate":""}}},"patch":{"actor_profile_id":"ae041004-0000-4000-8000-000000000901","final_note":"Synthetic inheritance integration","schedule_plan_before":{"sessions":[{"id":"original-6","sessionKey":"original-6","date":"2026-10-14","state":"active","scheduleState":"active","isForced":false,"originalDate":"","makeupDate":"","teacherNote":"Synthetic content must remain","textbookEntries":[{"textbookId":"synthetic-book","actual":{"start":1,"end":3}}]}],"sessionStates":{}},"schedule_plan_after":{"sessions":[{"id":"original-6","sessionKey":"original-6","date":"2026-10-14","state":"exception","scheduleState":"exception","isForced":false,"originalDate":"","makeupDate":"","teacherNote":"Synthetic content must remain","textbookEntries":[{"textbookId":"synthetic-book","actual":{"start":1,"end":3}}],"makeupRequestId":"ae041004-0000-4000-8000-000000000106","makeupRequestRole":"cancel","memo":"휴강"},{"id":"historical-midnight-makeup","sessionKey":"historical-midnight-makeup","date":"2026-10-15","scheduleState":"makeup","state":"makeup","originalDate":"2026-10-14","makeupDate":"","isForced":false,"sessionNumber":null,"memo":"보강","publicNote":"","teacherNote":"","progressStatus":"pending","textbookEntries":[]}],"sessionStates":{"2026-10-14":{"state":"exception","memo":"휴강","makeupDate":""}}},"cancel_academic_event_id":"ae041004-0000-4000-8000-000000001060","makeup_academic_event_id":"ae041004-0000-4000-8000-000000001061","makeup_academic_event_ids":["ae041004-0000-4000-8000-000000001061"],"calendar_events":[{"id":"ae041004-0000-4000-8000-000000001060","title":"[휴강] Inheritance approval 6","date":"2026-10-14","type":"팁스","grade":"all","note":"[[TIPS_MAKEUP]] {\"kind\":\"cancel\",\"requestId\":\"ae041004-0000-4000-8000-000000000106\",\"className\":\"Inheritance approval 6\",\"subject\":\"영어\",\"cancelDate\":\"2026-10-14\",\"reason\":\"\"}"},{"id":"ae041004-0000-4000-8000-000000001061","title":"[보강] Inheritance approval 6 · Inheritance room 12","date":"2026-10-15","type":"팁스","grade":"all","note":"[[TIPS_MAKEUP]] {\"kind\":\"makeup\",\"requestId\":\"ae041004-0000-4000-8000-000000000106\",\"className\":\"Inheritance approval 6\",\"subject\":\"영어\",\"classroom\":\"Inheritance room 12\",\"startAt\":\"2026-10-15T23:00:00+09:00\",\"endAt\":\"2026-10-16T00:00:00+09:00\",\"slotIndex\":0,\"reason\":\"\"}"}]}}]$effective_approvals$::jsonb $f$;
-- END EFFECTIVE APPROVAL PRODUCER FIXTURE
-- Actual producer -> final reader -> public approval -> replay -> cancellation.
-- Everything below uses synthetic data in this rollback-only isolated fixture.
-- The captured baseline retains July's payload writer and omits this exact
-- existing August function. Restore only that prerequisite in this disposable
-- fixture transaction; do not change the runner, production migration or guard.
-- BEGIN CURRENT MAKEUP PAYLOAD WRITER
create or replace function dashboard_private.notification_makeup_payload_v1(
  p_request_id uuid,
  p_source_event_id uuid,
  p_event_key text
)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
    'makeup_request_id', request.id,
    'process', case p_event_key
      when 'makeup.submitted' then '신청 제출'
      when 'makeup.refund_requested' then '환불 신청'
      when 'makeup.approved' then '결재 승인'
      when 'makeup.refund_completed' then '환불 완료'
      when 'makeup.approval_canceled' then '승인 취소'
      when 'makeup.revision_requested' then '보완 요청'
      when 'makeup.rejected' then '반려'
      when 'makeup.deleted' then '삭제'
      else p_event_key
    end,
    'status', case request.status
      when 'approval_pending' then '결재자 승인 대기'
      when 'revision_requested' then '보완 요청'
      when 'rejected' then '반려'
      when 'manager_pending' then '이전 관리팀 전달'
      when 'makeup_pending' then '보강대기'
      when 'refund_pending' then '환불대기'
      when 'completed' then '완료'
      when 'canceled' then '승인 취소'
      else request.status
    end,
    'workflow_status', request.status,
    'request_kind', request.request_kind,
    'class_name', request.class_name,
    'subject', request.subject,
    'approval_group', request.approval_group,
    'subject_team_key', request.approval_group,
    'teacher_name', teacher.name,
    'reason', request.reason,
    'memo', request.final_note,
    'event_note', source_event.note,
    'cancel_date', request.cancel_date,
    'makeup_schedule', coalesce(
      nullif(
        (
          select pg_catalog.jsonb_agg(
            pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
              'start_at', coalesce(slot.value ->> 'startAt', slot.value ->> 'start_at'),
              'end_at', coalesce(slot.value ->> 'endAt', slot.value ->> 'end_at'),
              'place', coalesce(
                nullif(pg_catalog.btrim(coalesce(
                  slot.value ->> 'classroom', slot.value ->> 'place', slot.value ->> 'room'
                )), ''),
                nullif(pg_catalog.btrim(request.makeup_classroom), '')
              )
            ))
            order by slot.ordinality
          )
          from pg_catalog.jsonb_array_elements(
            case when pg_catalog.jsonb_typeof(request.makeup_slots) = 'array'
              then request.makeup_slots else '[]'::jsonb end
          ) with ordinality slot(value, ordinality)
        ),
        '[]'::jsonb
      ),
      case when request.makeup_start_at is not null
        then pg_catalog.jsonb_build_array(pg_catalog.jsonb_strip_nulls(
          pg_catalog.jsonb_build_object(
            'start_at', request.makeup_start_at,
            'end_at', request.makeup_end_at,
            'place', nullif(pg_catalog.btrim(request.makeup_classroom), '')
          )
        ))
        else '[]'::jsonb
      end
    ),
    'makeup_places', coalesce(
      (
        select pg_catalog.jsonb_agg(place_row.place order by place_row.place)
        from (
          select distinct coalesce(
            nullif(pg_catalog.btrim(coalesce(
              slot.value ->> 'classroom', slot.value ->> 'place', slot.value ->> 'room'
            )), ''),
            nullif(pg_catalog.btrim(request.makeup_classroom), '')
          ) as place
          from pg_catalog.jsonb_array_elements(
            case when pg_catalog.jsonb_typeof(request.makeup_slots) = 'array'
              then request.makeup_slots else '[]'::jsonb end
          ) slot(value)
        ) place_row
        where place_row.place is not null
      ),
      case when nullif(pg_catalog.btrim(request.makeup_classroom), '') is null
        then '[]'::jsonb
        else pg_catalog.jsonb_build_array(pg_catalog.btrim(request.makeup_classroom))
      end
    ),
    'makeup_at', coalesce(
      (
        select pg_catalog.string_agg(
          coalesce(slot.value ->> 'startAt', slot.value ->> 'start_at', '')
            || case when coalesce(slot.value ->> 'endAt', slot.value ->> 'end_at', '') = ''
              then '' else ' - ' || coalesce(slot.value ->> 'endAt', slot.value ->> 'end_at') end,
          ', ' order by slot.ordinality
        )
        from pg_catalog.jsonb_array_elements(
          case when pg_catalog.jsonb_typeof(request.makeup_slots) = 'array'
            then request.makeup_slots else '[]'::jsonb end
        ) with ordinality slot(value, ordinality)
      ),
      request.makeup_start_at::text
    ),
    'makeup_room_spaced', request.makeup_classroom,
    'makeup_room', request.makeup_classroom,
    'requester_name', requester.name,
    'approver_name', approver.name,
    'actor_name', actor.name,
    'requester_profile_id', case
      when dashboard_private.notification_profile_is_active_v1(request.requester_id)
        then request.requester_id
      else null
    end,
    'approver_profile_id', case
      when dashboard_private.notification_profile_is_active_v1(request.approver_profile_id)
        then request.approver_profile_id
      else null
    end,
    'management_profile_ids', (
      select coalesce(pg_catalog.jsonb_agg(profile.id order by profile.id), '[]'::jsonb)
      from public.profiles profile
      where profile.role in ('admin', 'staff')
        and dashboard_private.notification_profile_is_active_v1(profile.id)
    ),
    'submitted_at', coalesce(
      (
        select pg_catalog.max(history.created_at)
        from public.makeup_request_events history
        where history.request_id = request.id
          and history.event_type in ('submitted', 'resubmitted')
      ),
      request.created_at
    ),
    'revision_requested_at', (
      select pg_catalog.max(history.created_at)
      from public.makeup_request_events history
      where history.request_id = request.id
        and history.event_type = 'revision_requested'
    ),
    'revision_reason', (
      select history.note
      from public.makeup_request_events history
      where history.request_id = request.id
        and history.event_type = 'revision_requested'
      order by history.created_at desc, history.id desc
      limit 1
    ),
    'approved_at', request.approved_at,
    'approval_note', coalesce(
      (
        select history.note
        from public.makeup_request_events history
        where history.request_id = request.id
          and history.event_type = 'approved'
        order by history.created_at desc, history.id desc
        limit 1
      ),
      request.final_note
    ),
    'rejected_at', (
      select pg_catalog.max(history.created_at)
      from public.makeup_request_events history
      where history.request_id = request.id
        and history.event_type = 'rejected'
    ),
    'rejected_reason', coalesce(
      (
        select history.note
        from public.makeup_request_events history
        where history.request_id = request.id
          and history.event_type = 'rejected'
        order by history.created_at desc, history.id desc
        limit 1
      ),
      request.rejected_reason
    ),
    'canceled_at', request.canceled_at,
    'canceled_note', (
      select history.note
      from public.makeup_request_events history
      where history.request_id = request.id
        and history.event_type in ('approval_canceled', 'completed_canceled')
      order by history.created_at desc, history.id desc
      limit 1
    ),
    'status_changed_at', source_event.created_at,
    'attachment_count', 0,
    'attachment_types', '[]'::jsonb,
    'fallback_title', '휴보강 알림',
    'fallback_body', request.class_name || ' · ' || request.status,
    'occurred_at', source_event.created_at
  ))
  from public.makeup_requests request
  join public.makeup_request_events source_event
    on source_event.id = p_source_event_id
   and source_event.request_id = request.id
  left join public.profiles requester on requester.id = request.requester_id
  left join public.profiles actor on actor.id = source_event.actor_id
  left join public.teacher_catalogs teacher on teacher.id = request.teacher_catalog_id
  left join public.teacher_catalogs approver on approver.id = request.approver_teacher_catalog_id
  where request.id = p_request_id;
$$;
-- END CURRENT MAKEUP PAYLOAD WRITER
create function pg_temp.eid(n int) returns uuid language sql immutable as $$select ('ae041004-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid$$;
insert into auth.users(id,instance_id,aud,role,email) values(pg_temp.eid(901),'00000000-0000-0000-0000-000000000000','authenticated','authenticated','effective-integration@test.invalid');
insert into public.profiles(id,role,name) values(pg_temp.eid(901),'admin','Synthetic inheritance operator') on conflict(id) do update set role='admin';
delete from public.teacher_catalogs where profile_id=pg_temp.eid(901);
insert into public.teacher_catalogs(id,name,subjects,profile_id) values(pg_temp.eid(1),'Inheritance teacher 1',array['영어'],pg_temp.eid(901)),(pg_temp.eid(2),'Inheritance teacher 2',array['영어'],null);
update public.profiles set teacher_catalog_id=pg_temp.eid(1) where id=pg_temp.eid(901);
insert into dashboard_private.makeup_subject_directors_v1 values('영어',pg_temp.eid(901),pg_temp.eid(1));
insert into public.classroom_catalogs(id,name,subjects) values(pg_temp.eid(11),'Inheritance room 11',array['영어']),(pg_temp.eid(12),'Inheritance room 12',array['영어']);
create temp table effective_approval_fixtures as select f from jsonb_array_elements(pg_temp.effective_approvals()) f;
insert into public.classes(id,name,subject,schedule_storage_mode,status,teacher,room,schedule,schedule_plan)
select (f#>>'{request,class_id}')::uuid,f#>>'{request,class_name}','영어','legacy','수강',f#>>'{teacher,name}',f#>>'{room,name}',f->>'schedule',f->'plan' from effective_approval_fixtures;
insert into public.makeup_requests(id,status,request_kind,subject,approval_group,requester_id,class_id,class_name,teacher_catalog_id,teacher_profile_id,approver_teacher_catalog_id,approver_profile_id,cancel_date,makeup_start_at,makeup_end_at,makeup_classroom,makeup_slots)
select (f#>>'{request,id}')::uuid,'approval_pending','cancel_makeup','영어','english',pg_temp.eid(901),(f#>>'{request,class_id}')::uuid,f#>>'{request,class_name}',(f#>>'{teacher,id}')::uuid,
case when f#>>'{teacher,id}'=pg_temp.eid(1)::text then pg_temp.eid(901) else null end,pg_temp.eid(1),pg_temp.eid(901),(f#>>'{request,cancel_date}')::date,(f#>>'{request,makeup_start_at}')::timestamptz,(f#>>'{request,makeup_end_at}')::timestamptz,f#>>'{room,name}',f#>'{request,makeup_slots}' from effective_approval_fixtures;
-- 25 dated ordinary rows, 14 earlier same-day rows, one genuinely missing room.
insert into public.classes(id,name,subject,schedule_storage_mode,status,teacher,room,schedule,schedule_plan)
select pg_temp.eid(300+n),'Inherited historical row '||n,'영어','legacy','개강 준비','Inheritance teacher 2',
case when n=40 then '미정' else 'Inheritance room 12' end,
case when n<=25 then '수 15:30-17:00' when n<40 then '토 14:00-15:30' else '토 16:30-18:00' end,
jsonb_build_object('sessions',jsonb_build_array(jsonb_build_object('id','history-'||n,'date',case when n<=25 then '2026-10-02' else '2026-10-03' end,
'scheduleState',case when n=40 then 'makeup' else 'active' end,'isForced',false,'teacherNote','Synthetic retained content')))
from generate_series(1,40) n;
-- Setup only: preexisting overlap/unknown history is not the operation tested.
update dashboard_private.timetable_operating_write_baselines set reference=dashboard_private.read_timetable_operating_reference_v1() where transaction_id=txid_current();
set constraints all immediate;set constraints all deferred;
select set_config('request.jwt.claim.sub',pg_temp.eid(901)::text,true);
select set_config('request.jwt.claim.role','service_role',true);
create function pg_temp.effective_approve(n int,key_number int) returns jsonb language plpgsql as $$
declare result jsonb; detail text; error_context text;
begin
select public.transition_makeup_request_v2((f#>>'{request,id}')::uuid,'approve',f->'patch','approval_pending',pg_temp.eid(key_number)) into result from effective_approval_fixtures where (f->>'n')::int=n;
return result;
exception when others then
 get stacked diagnostics detail=pg_exception_detail,error_context=pg_exception_context;
 raise notice 'EFFECTIVE_APPROVAL_FAILURE n=% code=% message=% detail=% context=%',n,sqlstate,sqlerrm,detail,error_context;
 raise;
end $$;
create function pg_temp.effective_cancel(n int,key_number int) returns jsonb language sql as $$
select public.transition_makeup_request_v2((f#>>'{request,id}')::uuid,'approval_canceled','{"note":"Synthetic cancellation"}','completed',pg_temp.eid(key_number)) from effective_approval_fixtures where (f->>'n')::int=n
$$;
grant select on effective_approval_fixtures to service_role;
create temp table effective_before as select (select count(*) from dashboard_private.notification_deliveries) deliveries;
-- Two archived plans contain source-only makeup rows. They are valid old read
-- and cancellation fixtures, while new approvals must supply exact lesson effects.
set local role service_role;
select throws_ok(format('select pg_temp.effective_approve(%s,%s)',n,2000+n),'22023','makeup_approval_schedule_incomplete',
 'a new approval cannot submit a historical source-only patch: '||n) from generate_series(5,6)n;
reset role;
select is((select count(*) from dashboard_private.notification_request_ledger where request_id in(pg_temp.eid(2005),pg_temp.eid(2006))),0::bigint,'rejected source-only patches produce no receipt');
select is((select count(*) from public.makeup_requests where id in(pg_temp.eid(105),pg_temp.eid(106)) and status='approval_pending'),2::bigint,'both historical-only inputs remain pending');

-- Materialize the retained old storage layout from its pinned producer output.
-- Use the existing historical effects and event writers to keep the original
-- snapshots, links and source payloads together for the actual reader below.
do $history$
declare f jsonb; p jsonb; actor uuid:=pg_temp.eid(901); cmd uuid;
begin
 for f in select fixtures.f from effective_approval_fixtures fixtures where fixtures.f->>'n' in ('5','6') loop
   p:=f->'patch'; cmd:=pg_temp.eid(3000+(f->>'n')::int);
   perform dashboard_private.notification_apply_makeup_calendar_effects_v1(
     (f#>>'{request,id}')::uuid,(f#>>'{request,class_id}')::uuid,f->'plan',f->'after',
     (p->>'cancel_academic_event_id')::uuid,(p->>'makeup_academic_event_id')::uuid,p->'makeup_academic_event_ids',p->'calendar_events');
   update public.makeup_requests set status='completed',approved_by=actor,approved_at=now(),completed_by=actor,completed_at=now(),
     final_note=p->>'final_note',schedule_plan_before=f->'plan',schedule_plan_after=f->'after',
     cancel_academic_event_id=(p->>'cancel_academic_event_id')::uuid,makeup_academic_event_id=(p->>'makeup_academic_event_id')::uuid,
     makeup_academic_event_ids=p->'makeup_academic_event_ids' where id=(f#>>'{request,id}')::uuid;
   perform dashboard_private.record_makeup_notification_source_v2(
     (f#>>'{request,id}')::uuid,'approved','approval_pending','completed',p->>'final_note',cmd,actor);
 end loop;
end $history$;
set constraints all immediate;set constraints all deferred;
select is((select schedule_plan from public.classes where id=pg_temp.eid(205)),(select f->'after' from effective_approval_fixtures where f->>'n'='5'),'source-only approval preserves exact raw row and after snapshot');
select is((select x->>'startMinute' from dashboard_private.timetable_effective_date_v1(dashboard_private.read_timetable_operating_reference_v1(),'2026-10-15') x where x->>'classId'=pg_temp.eid(205)::text),'900','approved historical makeup uses explicit 15:00, not current 19:30 basic');
select is((select count(*)::int from jsonb_array_elements(dashboard_private.read_timetable_operating_reference_v1()->'datedUnresolvedOccupancies') b where b->>'classId' in(select pg_temp.eid(300+n)::text from generate_series(1,40)n)),0,'an unassigned basic room does not leave unresolved rows across forty history rows');
select is((select b->>'endMinute' from jsonb_array_elements(dashboard_private.read_timetable_operating_reference_v1()->'datedSessions') b where b->>'classId'=pg_temp.eid(340)::text),'1080','unassigned room retains known 18:00 endpoint');
select is((select (dashboard_private.legacy_effective_context_v1(c)#>>'{approvedByIdentity,historical-approved-makeup,approvedOverrideVerified}')::boolean from public.classes c where id=pg_temp.eid(205)),true,'approved event, calendar, slot, teacher and after-row binding are verified by real adapter');

savepoint unresolved_approved_catalog;
update public.classroom_catalogs set name='Renamed synthetic approved room' where id=pg_temp.eid(12);
select is((select dashboard_private.legacy_effective_context_v1(c)#>'{approvedByIdentity,historical-approved-makeup,approvedOverride,classroomUnresolved}'
 from public.classes c where id=pg_temp.eid(205)),'true'::jsonb,
 'approved source retains a nonempty room name resolution failure');
select is((select dashboard_private.legacy_effective_context_for_dates_v1(c,null,'2026-10-15','2026-10-15')->'approvedByIdentity'
 from public.classes c where id=pg_temp.eid(205)),
 (select dashboard_private.legacy_effective_context_v1(c)->'approvedByIdentity' from public.classes c where id=pg_temp.eid(205)),
 'bounded and full contexts agree about the invalid approved room');
select is((select dashboard_private.resolve_legacy_effective_schedule_v1(
 dashboard_private.legacy_effective_input_v1(c.schedule_plan,v,dashboard_private.legacy_effective_context_v1(c),1,1))->>'kind'
 from public.classes c cross join lateral jsonb_array_elements(c.schedule_plan->'sessions') v
 where c.id=pg_temp.eid(205) and v->>'id'='historical-approved-makeup'),'unresolved',
 'verified approval cannot turn an invalid room name into a valid unassigned room');
rollback to savepoint unresolved_approved_catalog;

-- The new caller-visible context contains occupancy metadata only, never raw
-- plans, learning notes, students, source bindings, or approval event payloads.
create temp table bounded_effective_wire as select public.get_makeup_effective_occupancy_v1('[{"startAt":"2026-10-15T06:00:00.000Z","endAt":"2026-10-15T08:00:00.000Z"}]') value;
select ok((select jsonb_array_length(value->'occupancies')>0 from bounded_effective_wire),'bounded security test exercises a nonempty real occupancy DTO');
select ok(not exists(select 1 from bounded_effective_wire,jsonb_array_elements(value->'occupancies') x,jsonb_object_keys(x) k where k<>all(array['id','classId','className','date','startMinute','endMinute','classroom','uncertain','allRooms'])),'bounded helper exposes only allowed class occupancy keys');
set local role authenticated;
select lives_ok($q$select public.get_makeup_effective_occupancy_v1('[{"startAt":"2026-10-15T06:00:00.000Z","endAt":"2026-10-15T08:00:00.000Z"}]')$q$,'authenticated bounded RPC executes occupancy helper without exposing private source adapter');
select set_config('request.jwt.claim.sub','',true);
select throws_ok($q$select dashboard_private.makeup_effective_class_context_v1('[]')$q$,'42501','makeup_auth_required','authenticated role without user identity is denied');
reset role;
select set_config('request.jwt.claim.sub',pg_temp.eid(901)::text,true);
select is((select dashboard_private.legacy_effective_context_for_dates_v1(c,null,'2026-10-15','2026-10-15')->'approvedByIdentity' from public.classes c where id=pg_temp.eid(205)),
 (select dashboard_private.legacy_effective_context_v1(c)->'approvedByIdentity' from public.classes c where id=pg_temp.eid(205)),'scoped adapter retains verified source-only approved makeup');
select is((select dashboard_private.legacy_effective_context_for_dates_v1(c,null,'2026-10-16','2026-10-16')->'approvedByIdentity' from public.classes c where id=pg_temp.eid(205)),
 '{}'::jsonb,'outside-window approved source is excluded before source materialization');
create temp table bounded_slot_normalizer_definition as select pg_get_functiondef('public.makeup_numbered_slots_v1(jsonb)'::regprocedure) ddl;
do $test$begin execute replace((select ddl from bounded_slot_normalizer_definition),'public.makeup_numbered_slots_v1','pg_temp.original_makeup_slots');end $test$;
create or replace function public.makeup_numbered_slots_v1(r jsonb) returns jsonb
language plpgsql immutable security invoker set search_path='' as $test$
begin
 if r-array['makeup_slots','makeup_start_at','makeup_end_at','makeup_classroom']<>'{}'::jsonb then
  raise exception using errcode='P0001',message='unexpected_request_history_projection';
 end if;
 return pg_temp.original_makeup_slots(r);
end $test$;
select is((select (dashboard_private.legacy_effective_context_for_dates_v1(c,null,'2026-10-15','2026-10-15')#>>'{approvedByIdentity,historical-approved-makeup,approvedOverrideVerified}')::boolean from public.classes c where id=pg_temp.eid(205)),
 true,'eligible source normalization receives four slot fields, never complete request/snapshots');
select is((select dashboard_private.legacy_effective_context_for_dates_v1(c,null,'2026-10-16','2026-10-16')->'approvedByIdentity' from public.classes c where id=pg_temp.eid(205)),
 '{}'::jsonb,'out-of-window source does not reach slot normalization');
do $test$begin execute (select ddl from bounded_slot_normalizer_definition);end $test$;

-- Exact midnight and source tampering use the actual database adapter.
select is((select x->>'endMinute' from dashboard_private.timetable_effective_date_v1(dashboard_private.read_timetable_operating_reference_v1(),'2026-10-15') x where x->>'classId'=pg_temp.eid(206)::text),'1440','approved source ends at 24:00 on exact makeup date');
select is((select count(*)::int from dashboard_private.timetable_effective_date_v1(dashboard_private.read_timetable_operating_reference_v1(),'2026-10-16') x where x->>'classId'=pg_temp.eid(206)::text),0,'midnight endpoint creates no next-day lesson');
savepoint tampered_source;
update public.academic_events set note='[[TIPS_MAKEUP]] {}' where id=(select makeup_academic_event_id from public.makeup_requests where id=pg_temp.eid(105));
select is((select (dashboard_private.legacy_effective_context_v1(c)#>>'{approvedByIdentity,historical-approved-makeup,approvedOverrideVerified}')::boolean from public.classes c where id=pg_temp.eid(205)),false,'missing calendar proof leaves source unverified');
select is((select count(*)::int from jsonb_array_elements(dashboard_private.read_timetable_operating_reference_v1()->'datedUnresolvedOccupancies') b where b->>'classId'=pg_temp.eid(205)::text),1,'tampered source cannot silently fall back to basics');
rollback to tampered_source;

savepoint legacy_payload;
update public.makeup_request_events set payload=payload-'makeup_schedule' where request_id=pg_temp.eid(105) and event_type='approved';
select is((select (dashboard_private.legacy_effective_context_v1(c)#>>'{approvedByIdentity,historical-approved-makeup,approvedOverrideVerified}')::boolean from public.classes c where id=pg_temp.eid(205)),false,'legacy payload without structured slot proof stays unverified');
rollback to legacy_payload;

savepoint renamed_teacher;
update public.teacher_catalogs set name='Renamed inheritance teacher 2' where id=pg_temp.eid(2);
select is((select (dashboard_private.legacy_effective_context_v1(c)#>>'{approvedByIdentity,historical-approved-makeup,approvedOverrideVerified}')::boolean from public.classes c where id=pg_temp.eid(205)),true,'approved teacher UUID remains verified after current label changes');
rollback to renamed_teacher;

-- The approval adds its requested occupancy even when another class uses the room.
savepoint effective_conflict;
insert into public.classes(id,name,subject,status,schedule_storage_mode,schedule_plan)
values(pg_temp.eid(401),'Synthetic genuine dated conflict','영어','개강 준비','legacy',jsonb_build_object('sessions',jsonb_build_array(jsonb_build_object('id','true-conflict','date','2026-10-15','scheduleState','active','startTime','15:00','endTime','17:00','teacherCatalogId',pg_temp.eid(2),'classroomCatalogId',pg_temp.eid(11)))));
update dashboard_private.timetable_operating_write_baselines set reference=dashboard_private.read_timetable_operating_reference_v1() where transaction_id=txid_current();
set constraints all immediate;set constraints all deferred;
set local role service_role;
select lives_ok('select pg_temp.effective_approve(1,2401)','actual approval accepts a dated room overlap');
reset role;
set constraints all immediate;set constraints all deferred;
select is((select status from public.makeup_requests where id=pg_temp.eid(101)),'completed','overlapping approval completes');
select is((select schedule_plan from public.classes where id=pg_temp.eid(201)),(select f->'after' from effective_approval_fixtures where f->>'n'='1'),'overlapping approval stores the requested plan');
select is((select count(distinct x->>'classId') from dashboard_private.timetable_effective_date_v1(
 dashboard_private.read_timetable_operating_reference_v1(),'2026-10-15') x
 where x->>'classId' in(pg_temp.eid(201)::text,pg_temp.eid(401)::text)
 and x->>'classroomId'=pg_temp.eid(11)::text and (x->>'startMinute')::int=900 and (x->>'endMinute')::int=1020),
 2::bigint,'both classes occupy the same room and interval in the independent reader');
rollback to effective_conflict;

set local role service_role;
select lives_ok(format('select pg_temp.effective_approve(%s,%s)',n,2100+n),'current pending target shape approves through real reader/guard: '||n) from generate_series(1,4)n;
reset role;
set constraints all immediate;set constraints all deferred;
select is((select schedule_plan from public.classes where id=(f#>>'{request,class_id}')::uuid),f->'after','exact producer plan preserved for current target shape '||(f->>'n')) from effective_approval_fixtures where (f->>'n')::int<=4;
select is((select count(*)::int from dashboard_private.timetable_effective_date_v1(dashboard_private.read_timetable_operating_reference_v1(),(f#>>'{request,cancel_date}')::date) s where s->>'classId'=f#>>'{request,class_id}'),0,'cancelled original has no occupancy for target '||(f->>'n')) from effective_approval_fixtures where (f->>'n')::int<=4;
-- The first normal single-slot request above also has a real approval receipt.
-- The historical fixtures deliberately own other calendar rows.
select is((select count(*) from public.academic_events e where
 dashboard_private.makeup_approval_event_meta_v1(e.note)->>'requestId'=pg_temp.eid(101)::text),
 0::bigint,'the newly approved single-slot request creates no personal academic event');
savepoint sparse_generated_single;
set local role authenticated;
set local request.jwt.claim.role='authenticated';
set local request.method='POST';
select ok(pg_temp.clear_generated_starts(pg_temp.eid(201),pg_temp.eid(101),pg_temp.eid(2901)),
 'the authenticated plan-only save removes the single generated lesson start');
select ok((select count(*)=1 and bool_and(not (v ? 'startTime')
   and c.schedule_plan#>>array['sessionSchedules',v->>'date','startTime']='08:17')
 from public.classes c cross join lateral jsonb_array_elements(c.schedule_plan->'sessions') v
 where c.id=pg_temp.eid(201) and v->>'scheduleState'='makeup'),
 'the stored single destination is sparse and has the conflicting date default');
select is(pg_temp.generated_intervals(pg_temp.eid(201),pg_temp.eid(101),'2026-10-15',true),
 '[["0",900,1020]]'::jsonb,'the authenticated dated read restores the one approved 15:00–17:00 interval');
reset role;
select is(pg_temp.generated_intervals(pg_temp.eid(201),pg_temp.eid(101),'2026-10-15',false),
 '[["0",900,1020]]'::jsonb,'the full timetable restores the same single generated interval');
rollback to sparse_generated_single;

create temp table effective_after_counts as select (select count(*) from public.academic_events) calendars,(select count(*) from public.makeup_request_events) events;
set local role service_role;
select lives_ok('select pg_temp.effective_approve(4,2104)','same approval key replays after inherited occupancy approval');
reset role;
select is((select count(*) from public.academic_events),(select calendars from effective_after_counts),'replay does not duplicate calendar effects');
select is((select count(*) from public.makeup_request_events),(select events from effective_after_counts),'replay does not duplicate approval events');
set local role service_role;
select lives_ok(format('select pg_temp.effective_cancel(%s,%s)',n,2200+n),'actual cancellation restores raw snapshot for target '||n) from generate_series(1,6)n;
reset role;
set constraints all immediate;set constraints all deferred;
select is((select schedule_plan from public.classes where id=(f#>>'{request,class_id}')::uuid),f->'plan','cancellation restores byte-exact absent/explicit/content state '||(f->>'n')) from effective_approval_fixtures;
select is((select count(*) from dashboard_private.notification_deliveries),(select deliveries from effective_before),'inheritance approvals and cancellations dispatch no delivery');
select ok(not has_function_privilege('authenticated','dashboard_private.resolve_legacy_effective_schedule_v1(jsonb)','execute'),'pure private resolver grants no client access');
select ok(not has_function_privilege('authenticated','dashboard_private.legacy_effective_context_v1(public.classes,jsonb)','execute'),'source adapter grants no client access');
select ok(not has_function_privilege('anon','dashboard_private.makeup_effective_class_context_v1(jsonb)','execute'),'anonymous user cannot read bounded class occupancy');

-- A bound ordinary row uses precisely its source slot; cancellation remains
-- date-wide because the existing legacy producer cancels a whole date.
insert into public.classes(id,name,subject,status,schedule_storage_mode,teacher,room,schedule,schedule_plan)
values(pg_temp.eid(460),'Synthetic bound slot','영어','수강','legacy','Inheritance teacher 2','Inheritance room 12','월 06:00-07:00; 월 08:00-09:00','{}');
update public.classes c set schedule_plan=jsonb_build_object('sessions',jsonb_build_array(jsonb_build_object('id','bound-row','date','2050-10-10','scheduleState','active','sourceSlotId',dashboard_private.read_timetable_class_weekly_v2(c)#>>'{shadowSlots,0,id}'))) where id=pg_temp.eid(460);
select is((select count(*)::int from jsonb_array_elements(dashboard_private.read_timetable_operating_reference_v1()->'datedSessions') x where x->>'classId'=pg_temp.eid(460)::text),1,'bound row does not expand all same-weekday basic slots');
select is((select count(*)::int from dashboard_private.timetable_effective_date_v1(dashboard_private.read_timetable_operating_reference_v1(),'2050-10-10') x where x->>'classId'=pg_temp.eid(460)::text),2,'bound dated row replaces precisely its weekly slot without duplication');
update public.classes set schedule_plan=jsonb_set(schedule_plan,'{sessions,0,sourceSlotId}','null') where id=pg_temp.eid(460);
select is((select count(*)::int from jsonb_array_elements(dashboard_private.read_timetable_operating_reference_v1()->'datedUnresolvedOccupancies') x where x->>'classId'=pg_temp.eid(460)::text),1,'explicit null source binding does not take the ordinary fast path');
update public.classes set schedule_plan=jsonb_set(schedule_plan,'{sessions,0,scheduleState}','"skipped"') where id=pg_temp.eid(460);
select is((select count(*)::int from dashboard_private.timetable_effective_date_v1(dashboard_private.read_timetable_operating_reference_v1(),'2050-10-10') x where x->>'classId'=pg_temp.eid(460)::text),0,'unique legacy cancellation still suppresses every period on that date');

-- Bounded read contract: real-source parity before any invocation sentinels.
create temp table bounded_original_functions as select p.oid::regprocedure::text identity,pg_get_functiondef(p.oid) ddl from pg_proc p where p.oid in('dashboard_private.resolve_legacy_effective_schedule_v1(jsonb)'::regprocedure,'dashboard_private.read_makeup_operating_reference_v1(date,date)'::regprocedure);
insert into public.classes(id,name,subject,status,schedule_storage_mode,teacher,room,schedule,schedule_plan)
values(pg_temp.eid(470),'Scoped duplicate and unknown','영어','개강 준비','legacy','Inheritance teacher 2','Inheritance room 12','월 06:00-07:00',
 '{"sessions":[{"id":"shared-id","date":"2050-10-10","scheduleState":"makeup"},{"id":"shared-id","date":"1900-01-01","scheduleState":"makeup"},{"id":"unknown-date","date":"2050-10-10 00:00","startTime":"09:00","endTime":"10:00"},42]}'),
 (pg_temp.eid(471),'Scoped moved override','영어','수강','legacy','Inheritance teacher 2','Inheritance room 12','월 06:00-07:00',
 '{"sessions":[{"id":"moved","date":"2050-10-10","scheduleState":"active","startTime":"18:00","endTime":"19:00"}]}');
create temp table bounded_reference_pair as select dashboard_private.read_timetable_operating_reference_v1() full_value,
 dashboard_private.read_makeup_operating_reference_v1('2050-10-10','2050-10-10') scoped;
select is((select scoped->'datedSessions' from bounded_reference_pair),
 (select coalesce(jsonb_agg(x),'[]') from bounded_reference_pair,jsonb_array_elements(full_value->'datedSessions') x where x->>'date'='2050-10-10'),
 'scoped dated rows match full reader on selected date, including tombstones and inactive classes');
select is((select scoped->'datedUnresolvedOccupancies' from bounded_reference_pair),
 (select coalesce(jsonb_agg(x),'[]') from bounded_reference_pair,jsonb_array_elements(full_value->'datedUnresolvedOccupancies') x where x->>'date' is null or x->>'date'='2050-10-10'),
 'scoped unknowns match full reader including outside-window duplicate IDs, scalar and noncanonical dates');
select is((select scoped->'unresolvedOccupancies' from bounded_reference_pair),(select full_value->'unresolvedOccupancies' from bounded_reference_pair),'all weekly unknown basics are retained');
select ok(not exists(select 1 from bounded_reference_pair,jsonb_array_elements(scoped->'datedSessions') x where x->>'date'<>'2050-10-10'),'canonical out-of-window dated history is absent');
select ok(exists(select 1 from bounded_reference_pair,jsonb_array_elements(scoped->'datedUnresolvedOccupancies') x where x->>'classId'=pg_temp.eid(470)::text and x->>'date'='2050-10-10'),'outside-window duplicate still blocks selected row');
select ok(not exists(select 1 from jsonb_array_elements(public.get_makeup_effective_occupancy_v1('[{"startAt":"2050-10-09T21:00:00.000Z","endAt":"2050-10-09T22:00:00.000Z"}]')->'occupancies') x where x->>'classId'=pg_temp.eid(471)::text),'later override suppresses original weekly time before envelope overlap filtering');
select ok(not has_function_privilege('authenticated','dashboard_private.read_makeup_operating_reference_v1(date,date)','execute'),'raw scoped reference is not client-callable');
select ok(not has_function_privilege('service_role','dashboard_private.legacy_effective_context_for_dates_v1(public.classes,jsonb,date,date)','execute'),'source verification remains private');

-- Build the date-specific context only for rows in scope or with an unknown date.
-- Weekly occupancy is a separate reference and must survive a date-specific skip.
insert into public.classes(id,name,subject,status,schedule_storage_mode,teacher,room,schedule,schedule_plan)
values
 (pg_temp.eid(472),'Context skip proof','영어','수강','legacy','Inheritance teacher 2','Inheritance room 12','월 06:00-07:00',
  '{"sessions":[{"id":"far-history","date":"1900-01-02","scheduleState":"active"}]}'),
 (pg_temp.eid(473),'Malformed scope proof','영어','수강','legacy','Inheritance teacher 2','Inheritance room 12','월 06:00-07:00',
  '{"sessions":{"unexpected":"shape"}}');
create temp table bounded_context_original as
 select pg_get_functiondef('dashboard_private.legacy_effective_context_for_dates_v1(public.classes,jsonb,date,date)'::regprocedure) ddl;
do $test$begin execute replace((select ddl from bounded_context_original),
 'dashboard_private.legacy_effective_context_for_dates_v1','pg_temp.original_bounded_context');end $test$;
create or replace function dashboard_private.legacy_effective_context_for_dates_v1(c public.classes,p_catalogs jsonb,p_date_from date,p_date_to date)
returns jsonb language plpgsql stable security invoker set search_path='' as $test$
begin
 if c.id=pg_temp.eid(472) then raise exception 'unnecessary_date_context';end if;
 return pg_temp.original_bounded_context(c,p_catalogs,p_date_from,p_date_to);
end $test$;
select lives_ok($q$select dashboard_private.read_makeup_operating_reference_v1('2050-10-10','2050-10-10')$q$,
 'class with no relevant or unknown dated row does not build dated context');
select throws_ok($q$select dashboard_private.legacy_effective_context_for_dates_v1(c,null,'2050-10-10','2050-10-10')
 from public.classes c where id=pg_temp.eid(472)$q$,'P0001','unnecessary_date_context','context invocation sentinel is active');
select ok(exists(select from jsonb_array_elements(dashboard_private.read_makeup_operating_reference_v1('2050-10-10','2050-10-10')->'shadowSlots') x
 where x->>'classId'=pg_temp.eid(472)::text),'date-context skip does not omit known weekly occupancy');
select ok(exists(select from jsonb_array_elements(dashboard_private.read_makeup_operating_reference_v1('2050-10-10','2050-10-10')->'datedUnresolvedOccupancies') x
 where x->>'classId'=pg_temp.eid(473)::text and x->>'date' is null),'malformed session list still emits a blocker with unknown date');
do $test$begin execute (select ddl from bounded_context_original);end $test$;

-- Replace only inside this rolled-back fixture: a forbidden history row proves
-- the scoped resolver skips its interpretation, not merely its output.

do $test$begin execute replace(pg_get_functiondef('dashboard_private.resolve_legacy_effective_schedule_v1(jsonb)'::regprocedure),
 'dashboard_private.resolve_legacy_effective_schedule_v1','pg_temp.original_effective_resolver');end $test$;
create or replace function dashboard_private.resolve_legacy_effective_schedule_v1(p jsonb)
returns jsonb language plpgsql immutable security invoker set search_path='' as $test$
begin
 if p#>>'{session,date}'='1900-01-01' then raise exception using errcode='P0001',message='out_of_window_resolution';end if;
 return pg_temp.original_effective_resolver(p);
end $test$;
select lives_ok($q$select dashboard_private.read_makeup_operating_reference_v1('2050-10-10','2050-10-10')$q$,'date filtering precedes legacy resolution');
select throws_ok($q$select dashboard_private.read_timetable_operating_reference_v1()$q$,'P0001','out_of_window_resolution','sentinel would detect an accidental full-reader path');
do $test$begin execute (select ddl from bounded_original_functions where identity='dashboard_private.resolve_legacy_effective_schedule_v1(jsonb)');end $test$;

-- Input guards must fail before source construction. Empty input is cheap.

create or replace function dashboard_private.read_makeup_operating_reference_v1(p_date_from date,p_date_to date)
returns jsonb language plpgsql stable security definer set search_path='' as $test$
begin raise exception using errcode='P0001',message='source_read_invoked';end $test$;
select is(public.get_makeup_effective_occupancy_v1('[]'),' {"version":1,"occupancies":[]}'::jsonb,'empty input invokes no source reader');
select throws_ok(format('select public.get_makeup_effective_occupancy_v1(%L::jsonb)',jsonb_agg(jsonb_build_object('startAt',to_char(d,'YYYY-MM-DD')||'T00:00:00.000Z','endAt',to_char(d,'YYYY-MM-DD')||'T01:00:00.000Z'))),
 '22023','makeup_effective_window_invalid','fifteen envelopes fail before source read') from generate_series('2050-10-01'::timestamp,'2050-10-15',interval '1 day') d;
select throws_ok($q$select public.get_makeup_effective_occupancy_v1('[{"startAt":"2050-10-01T00:00:00.000Z","endAt":"2050-10-01T01:00:00.000Z"},{"startAt":"2050-10-15T00:00:00.000Z","endAt":"2050-10-15T01:00:00.000Z"}]')$q$,'22023','makeup_effective_window_invalid','two dates spanning fifteen days fail before source read');
select throws_ok($q$select public.get_makeup_effective_occupancy_v1('[{"startAt":"2050-10-01T00:00:00.000Z","endAt":"2050-10-01T01:00:00.000Z"},{"startAt":"2050-10-01T02:00:00.000Z","endAt":"2050-10-01T03:00:00.000Z"}]')$q$,'22023','makeup_effective_window_invalid','duplicate-date envelopes fail before source read');
select throws_ok($q$select public.get_makeup_effective_occupancy_v1('[{"startAt":"2050-02-30T00:00:00.000Z","endAt":"2050-03-01T01:00:00.000Z"}]')$q$,'22023','makeup_effective_window_invalid','non-round-trip date fails before source read');
select throws_ok($q$select public.get_makeup_effective_occupancy_v1('[{"startAt":"2050-10-01T00:00:00.000Z","endAt":"2050-10-02T00:00:00.000Z"}]')$q$,'22023','makeup_effective_window_invalid','unsplit multi-day envelope fails before source read');
select throws_ok($q$select public.get_makeup_effective_occupancy_v1('[{"startAt":"2050-10-01T00:00:00.000Z","endAt":"2050-10-01T01:00:00.000Z","extra":1}]')$q$,'22023','makeup_effective_window_invalid','extra fields fail before source read');
select throws_ok($q$select public.get_makeup_effective_occupancy_v1('[{"startAt":"2050-10-01T00:00:00.000Z","endAt":"2050-10-01T01:00:00.000Z"},{"startAt":"2050-10-14T14:00:00.000Z","endAt":"2050-10-14T15:00:00.000Z"}]')$q$,'P0001','source_read_invoked','fourteen inclusive dates with next-midnight endpoint reaches source');
do $test$begin execute (select ddl from bounded_original_functions where identity='dashboard_private.read_makeup_operating_reference_v1(date,date)');end $test$;

-- Capacity applies after effective-date state and interval filtering, not to raw
-- candidate count. Stub definitions are restored exactly before the final transaction rollback.

create or replace function dashboard_private.read_makeup_operating_reference_v1(p_date_from date,p_date_to date)
returns jsonb language sql stable security definer set search_path='' as $test$
 select jsonb_build_object('asOfDate','2050-01-01','shadowSlots','[]'::jsonb,'unresolvedOccupancies','[]'::jsonb,'datedUnresolvedOccupancies','[]'::jsonb,
 'datedSessions',(select jsonb_agg(jsonb_build_object('id','capacity:'||n,'classId',pg_temp.eid(471),'date',p_date_from,'state',case when n>2000 and current_setting('test.makeup_capacity')='cancelled' then 'skipped' else 'active' end,
 'startMinute',540,'endMinute',600,'classroomId',pg_temp.eid(12),'teacherId',pg_temp.eid(2))) from generate_series(1,case when current_setting('test.makeup_capacity')='2000' then 2000 else 2001 end) n))
$test$;
select set_config('test.makeup_capacity','2000',true);
select is(jsonb_array_length(public.get_makeup_effective_occupancy_v1('[{"startAt":"2050-10-10T00:00:00.000Z","endAt":"2050-10-10T01:00:00.000Z"}]')->'occupancies'),2000,'exactly 2000 final occupancies succeeds without truncation');
select set_config('test.makeup_capacity','2001',true);
select throws_ok($q$select public.get_makeup_effective_occupancy_v1('[{"startAt":"2050-10-10T00:00:00.000Z","endAt":"2050-10-10T01:00:00.000Z"}]')$q$,'22023','makeup_effective_capacity_exceeded','2001 final occupancies explicitly fails closed');
select set_config('test.makeup_capacity','cancelled',true);
select is(jsonb_array_length(public.get_makeup_effective_occupancy_v1('[{"startAt":"2050-10-10T00:00:00.000Z","endAt":"2050-10-10T01:00:00.000Z"}]')->'occupancies'),2000,'2001 candidates with a cancellation still produces the supported 2000 rows');
select is(jsonb_array_length(public.get_makeup_effective_occupancy_v1('[{"startAt":"2050-10-10T03:00:00.000Z","endAt":"2050-10-10T04:00:00.000Z"}]')->'occupancies'),0,'nonoverlapping candidates do not consume response capacity');
do $test$begin execute (select ddl from bounded_original_functions where identity='dashboard_private.read_makeup_operating_reference_v1(date,date)');end $test$;

-- Same-day cancel_makeup approval (moving a class to another time on the same day)
-- must succeed, persist both the canceled original and the new makeup slot, suppress
-- the canceled weekly default without incomplete_read blockers or self-conflicts in
-- the live makeup/conflict readers, revert byte-for-byte on approval_canceled, fail
-- closed on forged same-day cancel pairs, and preserve private function ACLs.
insert into public.makeup_requests(
  id,status,request_kind,subject,approval_group,requester_id,class_id,class_name,
  teacher_catalog_id,teacher_profile_id,approver_teacher_catalog_id,approver_profile_id,
  cancel_date,makeup_start_at,makeup_end_at,makeup_classroom,makeup_slots
) values (
  pg_temp.sid(33),'approval_pending','cancel_makeup','영어','english',pg_temp.sid(901),
  pg_temp.sid(4),'Synthetic approval',pg_temp.sid(1),pg_temp.sid(901),pg_temp.sid(1),pg_temp.sid(901),
  '2050-10-07','2050-10-07T10:00:00Z','2050-10-07T12:00:00Z','Synthetic requested room',
  '[{"startAt":"2050-10-07T10:00:00.000Z","endAt":"2050-10-07T21:00:00+09:00","classroom":"Synthetic requested room"}]'::jsonb
);
create temp table same_day_plans on commit drop as
select
  c.schedule_plan as before_plan,
  jsonb_set(
    c.schedule_plan || jsonb_build_object(
      'sessionStates',
      coalesce(c.schedule_plan->'sessionStates','{}') || jsonb_build_object(
        '2050-10-07',
        coalesce(c.schedule_plan#>'{sessionStates,2050-10-07}','{}') || '{"state":"exception","memo":"휴강","makeupDate":""}'::jsonb
      )
    ),
    '{sessions}',
    jsonb_build_array(
      c.schedule_plan#>'{sessions,0}',
      (c.schedule_plan#>'{sessions,1}') || jsonb_build_object(
        'makeupRequestId',pg_temp.sid(33),'makeupRequestRole','cancel',
        'scheduleState','exception','state','exception','memo','휴강','makeupDate',''
      ),
      jsonb_build_object(
        'billingId','oct','billingLabel','10월',
        'id','makeup-request:'||pg_temp.sid(33)::text||':0',
        'sessionKey','makeup-request:'||pg_temp.sid(33)::text||':0',
        'makeupRequestId',pg_temp.sid(33),
        'date','2050-10-07','startTime','19:00','endTime','21:00',
        'teacherCatalogId',pg_temp.sid(1),'teacherName','Synthetic requested teacher',
        'classroomCatalogId',pg_temp.sid(2),'classroomName','Synthetic requested room',
        'scheduleState','makeup','state','makeup','originalDate','2050-10-07',
        'makeupDate','','isForced',false,'sessionNumber',null,'memo','보강',
        'publicNote','','teacherNote','','progressStatus','pending','textbookEntries','[]'::jsonb
      )
    )
  ) as after_plan
from public.classes c where c.id=pg_temp.sid(4);
grant select on same_day_plans to service_role;
select set_config('request.jwt.claim.sub',pg_temp.sid(901)::text,true);
select set_config('request.jwt.claim.role','service_role',true);
set local role service_role;
select lives_ok($q$
  select public.transition_makeup_request_v2(
    pg_temp.sid(33),'approve',
    jsonb_build_object(
      'actor_profile_id',pg_temp.sid(901),
      'final_note','Same-day reschedule approval',
      'schedule_plan_before',(select before_plan from same_day_plans),
      'schedule_plan_after',(select after_plan from same_day_plans),
      'cancel_academic_event_id',pg_temp.sid(330),
      'makeup_academic_event_id',pg_temp.sid(331),
      'makeup_academic_event_ids',jsonb_build_array(pg_temp.sid(331)),
      'calendar_events',jsonb_build_array(
        jsonb_build_object('id',pg_temp.sid(330),'title','[휴강] Synthetic approval','date','2050-10-07','type','팁스','grade','all','note','[[TIPS_MAKEUP]] {"kind":"cancel","requestId":"'||pg_temp.sid(33)::text||'"}'),
        jsonb_build_object('id',pg_temp.sid(331),'title','[보강] Synthetic approval · Synthetic requested room','date','2050-10-07','type','팁스','grade','all','note','[[TIPS_MAKEUP]] {"kind":"makeup","requestId":"'||pg_temp.sid(33)::text||'"}')
      )
    ),
    'approval_pending',pg_temp.sid(533)
  )
$q$,'same-day cancel_makeup approval succeeds through transition_makeup_request_v2');
reset role;
set constraints all immediate;set constraints all deferred;
select is((select status from public.makeup_requests where id=pg_temp.sid(33)),'completed','same-day cancel_makeup advances status to completed');
select is((select schedule_plan from public.classes where id=pg_temp.sid(4)),(select after_plan from same_day_plans),'same-day cancel_makeup persists both canceled original and same-day makeup slot');

create temp table same_day_approved_ref on commit drop as
select dashboard_private.read_makeup_operating_reference_v1('2050-10-07','2050-10-07') as ref;
select ok(
  not exists (
    select 1 from same_day_approved_ref r, jsonb_array_elements(r.ref->'datedUnresolvedOccupancies') x
    where x->>'classId'=pg_temp.sid(4)::text and x->>'date'='2050-10-07'
  ),
  'approved same-day cancel_makeup emits no incomplete_read blocker in makeup reference'
);
select is(
  (select jsonb_agg(jsonb_build_object('state',x->>'state','start',(x->>'startMinute')::int,'end',(x->>'endMinute')::int) order by x->>'id')
   from same_day_approved_ref r, dashboard_private.timetable_effective_date_v1(r.ref,'2050-10-07') x
   where x->>'classId'=pg_temp.sid(4)::text),
  '[{"state":"makeup","start":1140,"end":1260}]'::jsonb,
  'approved same-day cancel_makeup suppresses canceled weekly default and exposes only rescheduled makeup slot'
);
select is(
  (select count(*)
   from jsonb_array_elements(public.get_makeup_effective_occupancy_v1('[{"startAt":"2050-10-07T09:00:00.000Z","endAt":"2050-10-07T10:00:00.000Z"}]')->'occupancies') x
   where x->>'classId'=pg_temp.sid(4)::text),
  0::bigint,
  'get_makeup_effective_occupancy_v1 leaves canceled original hour free with no uncertain all-rooms blocker'
);
select is(
  (select jsonb_agg(jsonb_build_object('start',(x->>'startMinute')::int,'end',(x->>'endMinute')::int,'uncertain',x->'uncertain','allRooms',x->'allRooms'))
   from jsonb_array_elements(public.get_makeup_effective_occupancy_v1('[{"startAt":"2050-10-07T10:00:00.000Z","endAt":"2050-10-07T12:00:00.000Z"}]')->'occupancies') x
   where x->>'classId'=pg_temp.sid(4)::text),
  '[{"start":1140,"end":1260,"uncertain":false,"allRooms":false}]'::jsonb,
  'get_makeup_effective_occupancy_v1 reports exact non-uncertain occupancy for same-day makeup slot'
);

select set_config('request.jwt.claim.role','service_role',true);
set local role service_role;
create temp table same_day_conflicts on commit drop as
select public.get_current_dated_conflict_rows_v1(
  array['2050-10-07']::date[],
  (statement_timestamp() at time zone 'Asia/Seoul')::date,
  false
) as doc;
reset role;
select ok(
  not exists (
    select 1 from same_day_conflicts c, jsonb_array_elements(c.doc->'warnings') w
    where (w->'classIds') ? pg_temp.sid(4)::text
  ),
  'post-save conflict monitoring emits zero self-conflicts between canceled weekly slot and overlapping same-day makeup'
);
select ok(
  not ((select doc->'unknownClassIds' from same_day_conflicts) ? pg_temp.sid(4)::text),
  'post-save conflict monitoring does not mark same-day cancel_makeup class as unknown'
);

select set_config('request.jwt.claim.sub',pg_temp.sid(901)::text,true);
select set_config('request.jwt.claim.role','service_role',true);
set local role service_role;
select lives_ok($q$
  select public.transition_makeup_request_v2(
    pg_temp.sid(33),'approval_canceled',
    '{"note":"Cancel same-day approval"}'::jsonb,
    'completed',pg_temp.sid(534)
  )
$q$,'same-day cancel_makeup approval cancellation succeeds');
reset role;
set constraints all immediate;set constraints all deferred;
select is((select status from public.makeup_requests where id=pg_temp.sid(33)),'canceled','same-day approval cancellation marks request canceled');
select is((select schedule_plan from public.classes where id=pg_temp.sid(4)),(select before_plan from same_day_plans),'same-day approval cancellation restores original schedule_plan byte-for-byte');
select is(
  (select jsonb_agg(jsonb_build_object('state',x->>'state','start',(x->>'startMinute')::int,'end',(x->>'endMinute')::int) order by x->>'id')
   from dashboard_private.timetable_effective_date_v1(dashboard_private.read_makeup_operating_reference_v1('2050-10-07','2050-10-07'),'2050-10-07') x
   where x->>'classId'=pg_temp.sid(4)::text),
  '[{"state":"active","start":1080,"end":1200}]'::jsonb,
  'same-day approval cancellation restores original 18:00-20:00 occupancy'
);

-- Fail-closed check: a forged same-day cancel+makeup pair without an approved
-- cancel_makeup request must NOT suppress weekly defaults and must emit a blocker.
update public.classes
set schedule_plan=(select after_plan from same_day_plans)
where id=pg_temp.sid(4);
select ok(
  exists (
    select 1
    from jsonb_array_elements(dashboard_private.read_makeup_operating_reference_v1('2050-10-07','2050-10-07')->'datedUnresolvedOccupancies') x
    where x->>'classId'=pg_temp.sid(4)::text and x->>'date'='2050-10-07'
  ),
  'forged/canceled same-day pair still fails closed in read_makeup_operating_reference_v1'
);
select ok(
  exists (
    select 1
    from jsonb_array_elements(dashboard_private.current_warning_reference_v1(array['2050-10-07']::date[])->'datedUnresolvedOccupancies') x
    where x->>'classId'=pg_temp.sid(4)::text and x->>'date'='2050-10-07'
  ),
  'forged/canceled same-day pair still fails closed in current_warning_reference_v1'
);

select ok(
  not has_function_privilege('public','dashboard_private.makeup_approval_lesson_plan_v1(public.makeup_requests,public.classes,jsonb)','execute')
  and not has_function_privilege('anon','dashboard_private.makeup_approval_lesson_plan_v1(public.makeup_requests,public.classes,jsonb)','execute')
  and not has_function_privilege('authenticated','dashboard_private.makeup_approval_lesson_plan_v1(public.makeup_requests,public.classes,jsonb)','execute')
  and not has_function_privilege('service_role','dashboard_private.makeup_approval_lesson_plan_v1(public.makeup_requests,public.classes,jsonb)','execute')
  and not has_function_privilege('public','dashboard_private.read_makeup_operating_reference_v1(date,date)','execute')
  and not has_function_privilege('anon','dashboard_private.read_makeup_operating_reference_v1(date,date)','execute')
  and not has_function_privilege('authenticated','dashboard_private.read_makeup_operating_reference_v1(date,date)','execute')
  and not has_function_privilege('service_role','dashboard_private.read_makeup_operating_reference_v1(date,date)','execute')
  and not has_function_privilege('public','dashboard_private.current_warning_reference_v1(date[])','execute')
  and not has_function_privilege('anon','dashboard_private.current_warning_reference_v1(date[])','execute')
  and not has_function_privilege('authenticated','dashboard_private.current_warning_reference_v1(date[])','execute')
  and not has_function_privilege('service_role','dashboard_private.current_warning_reference_v1(date[])','execute'),
  'all modified private same-day makeup functions remain private to postgres'
);

select * from finish();
rollback;
