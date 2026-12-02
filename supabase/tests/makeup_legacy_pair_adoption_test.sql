-- All accounts, IDs, rooms, dates, plans and events below are synthetic.
-- Run through the complete ordered migration chain in the isolated database.
begin;
select no_plan();
create function pg_temp.sid(n int) returns uuid language sql immutable as $$
 select ('af061106-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid
$$;
create function pg_temp.plan() returns jsonb language sql immutable as $f$ select $j${"subject":"영어","className":"Synthetic legacy adoption","selectedDays":[3,5],"billingPeriods":[{"id":"synthetic-billing","month":10,"label":"Synthetic billing","startDate":"2050-10-01","endDate":"2050-10-31"}],"sessionStates":{"2050-10-20":{"state":"exception","makeupDate":"2050-10-06","memo":"Preserved cancellation memo"}},"sessionSchedules":{},"extension":{"keep":true},"sessions":[{"id":"legacy-original-alpha","sessionKey":"legacy-original-alpha","date":"2050-10-20","state":"exception","scheduleState":"exception","makeupDate":"2050-10-06","billingId":"synthetic-billing","teacherNote":"Preserved original note","memo":"Preserved original memo","textbookEntries":[{"textbookId":"synthetic-book","actual":{"start":8,"end":10}}],"progressStatus":"done"},{"id":"legacy-makeup-alpha","sessionKey":"legacy-makeup-alpha","date":"2050-10-06","state":"makeup","scheduleState":"makeup","originalDate":"2050-10-20","originalSessionId":"legacy-original-alpha","billingId":"synthetic-billing","teacherNote":"Preserved makeup note","memo":"Preserved makeup memo","textbookEntries":[{"textbookId":"synthetic-book","actual":{"start":11,"end":14}}],"progressStatus":"done"}]}$j$::jsonb $f$;
create function pg_temp.request() returns jsonb language sql immutable as $f$ select $j${"id":"af061106-0000-4000-8000-000000000003","class_id":"af061106-0000-4000-8000-000000000004","class_name":"Synthetic legacy adoption","subject":"영어","status":"approval_pending","request_kind":"cancel_makeup","cancel_date":"2050-10-20","teacher_catalog_id":"af061106-0000-4000-8000-000000000001","makeup_start_at":"2050-10-06T09:00:00Z","makeup_end_at":"2050-10-06T11:00:00Z","makeup_classroom":"Synthetic requested room","makeup_slots":[{"startAt":"2050-10-06T18:00:00+09:00","endAt":"2050-10-06T20:00:00+09:00","classroom":"Synthetic requested room"}],"updated_at":"2050-10-01T00:00:00.123456+00:00"}$j$::jsonb $f$;
create function pg_temp.teacher() returns jsonb language sql immutable as $f$ select $j${"id":"af061106-0000-4000-8000-000000000001","name":"Synthetic requested teacher"}$j$::jsonb $f$;
create function pg_temp.room() returns jsonb language sql immutable as $f$ select $j${"id":"af061106-0000-4000-8000-000000000002","name":"Synthetic requested room"}$j$::jsonb $f$;
-- Independent expected delta: do not use the product adoption helper as oracle.
create function pg_temp.expected(p_request jsonb) returns jsonb language sql immutable as $f$
 select jsonb_set(jsonb_set(pg_temp.plan(),'{sessions,0}',
  pg_temp.plan()#>'{sessions,0}'||jsonb_build_object('makeupRequestId',p_request->>'id','makeupRequestRole','cancel')),
  '{sessions,1}',pg_temp.plan()#>'{sessions,1}'||jsonb_build_object(
   'makeupRequestId',p_request->>'id','makeupRequestRole','makeup',
   'makeupAdoption',jsonb_build_object('version',1,'requestUpdatedAt',p_request->>'updated_at','originalId','legacy-original-alpha','makeupId','legacy-makeup-alpha'),
   'startTime','18:00','endTime','20:00','teacherCatalogId',pg_temp.sid(1),'teacherName','Synthetic requested teacher',
   'classroomCatalogId',pg_temp.sid(2),'classroomName','Synthetic requested room'))
$f$;
-- BEGIN ACTUAL ADOPTION PRODUCER
create function pg_temp.producer_fixture() returns jsonb language sql immutable as $fn$ select $json${"plan":{"subject":"영어","className":"Synthetic legacy adoption","selectedDays":[3,5],"billingPeriods":[{"id":"synthetic-billing","month":10,"label":"Synthetic billing","startDate":"2050-10-01","endDate":"2050-10-31"}],"sessionStates":{"2050-10-20":{"state":"exception","makeupDate":"2050-10-06","memo":"Preserved cancellation memo"}},"sessionSchedules":{},"extension":{"keep":true},"sessions":[{"id":"legacy-original-alpha","sessionKey":"legacy-original-alpha","date":"2050-10-20","state":"exception","scheduleState":"exception","makeupDate":"2050-10-06","billingId":"synthetic-billing","teacherNote":"Preserved original note","memo":"Preserved original memo","textbookEntries":[{"textbookId":"synthetic-book","actual":{"start":8,"end":10}}],"progressStatus":"done"},{"id":"legacy-makeup-alpha","sessionKey":"legacy-makeup-alpha","date":"2050-10-06","state":"makeup","scheduleState":"makeup","originalDate":"2050-10-20","originalSessionId":"legacy-original-alpha","billingId":"synthetic-billing","teacherNote":"Preserved makeup note","memo":"Preserved makeup memo","textbookEntries":[{"textbookId":"synthetic-book","actual":{"start":11,"end":14}}],"progressStatus":"done"}]},"request":{"id":"af061106-0000-4000-8000-000000000003","class_id":"af061106-0000-4000-8000-000000000004","class_name":"Synthetic legacy adoption","subject":"영어","status":"approval_pending","request_kind":"cancel_makeup","cancel_date":"2050-10-20","teacher_catalog_id":"af061106-0000-4000-8000-000000000001","makeup_start_at":"2050-10-06T09:00:00Z","makeup_end_at":"2050-10-06T11:00:00Z","makeup_classroom":"Synthetic requested room","makeup_slots":[{"startAt":"2050-10-06T18:00:00+09:00","endAt":"2050-10-06T20:00:00+09:00","classroom":"Synthetic requested room"}],"updated_at":"2050-10-01T00:00:00.123456+00:00"},"teacher":{"id":"af061106-0000-4000-8000-000000000001","name":"Synthetic requested teacher"},"room":{"id":"af061106-0000-4000-8000-000000000002","name":"Synthetic requested room"},"binding":{"version":1,"mode":"reuse","requestId":"af061106-0000-4000-8000-000000000003","classId":"af061106-0000-4000-8000-000000000004","requestUpdatedAt":"2050-10-01T00:00:00.123456+00:00","cancelDate":"2050-10-20","originalId":"legacy-original-alpha","makeupId":"legacy-makeup-alpha","startAt":"2050-10-06T09:00:00.000Z","endAt":"2050-10-06T11:00:00.000Z","classroom":"Synthetic requested room","occupancy":{"id":"legacy-session:af061106-0000-4000-8000-000000000004:legacy-makeup-alpha","classId":"af061106-0000-4000-8000-000000000004","className":"Synthetic legacy adoption","date":"2050-10-06","startMinute":1170,"endMinute":1290,"classroom":"Synthetic requested room","uncertain":false,"allRooms":false}},"after":{"subject":"영어","className":"Synthetic legacy adoption","selectedDays":[3,5],"billingPeriods":[{"id":"synthetic-billing","month":10,"label":"Synthetic billing","startDate":"2050-10-01","endDate":"2050-10-31"}],"sessionStates":{"2050-10-20":{"state":"exception","makeupDate":"2050-10-06","memo":"Preserved cancellation memo"}},"sessionSchedules":{},"extension":{"keep":true},"sessions":[{"id":"legacy-original-alpha","sessionKey":"legacy-original-alpha","date":"2050-10-20","state":"exception","scheduleState":"exception","makeupDate":"2050-10-06","billingId":"synthetic-billing","teacherNote":"Preserved original note","memo":"Preserved original memo","textbookEntries":[{"textbookId":"synthetic-book","actual":{"start":8,"end":10}}],"progressStatus":"done","makeupRequestId":"af061106-0000-4000-8000-000000000003","makeupRequestRole":"cancel"},{"id":"legacy-makeup-alpha","sessionKey":"legacy-makeup-alpha","date":"2050-10-06","state":"makeup","scheduleState":"makeup","originalDate":"2050-10-20","originalSessionId":"legacy-original-alpha","billingId":"synthetic-billing","teacherNote":"Preserved makeup note","memo":"Preserved makeup memo","textbookEntries":[{"textbookId":"synthetic-book","actual":{"start":11,"end":14}}],"progressStatus":"done","startTime":"18:00","endTime":"20:00","teacherCatalogId":"af061106-0000-4000-8000-000000000001","teacherName":"Synthetic requested teacher","classroomCatalogId":"af061106-0000-4000-8000-000000000002","classroomName":"Synthetic requested room","makeupRequestId":"af061106-0000-4000-8000-000000000003","makeupRequestRole":"makeup","makeupAdoption":{"version":1,"requestUpdatedAt":"2050-10-01T00:00:00.123456+00:00","originalId":"legacy-original-alpha","makeupId":"legacy-makeup-alpha"}}]},"patch":{"actor_profile_id":"af061106-0000-4000-8000-000000000801","final_note":"Synthetic pair adoption","schedule_plan_before":{"subject":"영어","className":"Synthetic legacy adoption","selectedDays":[3,5],"billingPeriods":[{"id":"synthetic-billing","month":10,"label":"Synthetic billing","startDate":"2050-10-01","endDate":"2050-10-31"}],"sessionStates":{"2050-10-20":{"state":"exception","makeupDate":"2050-10-06","memo":"Preserved cancellation memo"}},"sessionSchedules":{},"extension":{"keep":true},"sessions":[{"id":"legacy-original-alpha","sessionKey":"legacy-original-alpha","date":"2050-10-20","state":"exception","scheduleState":"exception","makeupDate":"2050-10-06","billingId":"synthetic-billing","teacherNote":"Preserved original note","memo":"Preserved original memo","textbookEntries":[{"textbookId":"synthetic-book","actual":{"start":8,"end":10}}],"progressStatus":"done"},{"id":"legacy-makeup-alpha","sessionKey":"legacy-makeup-alpha","date":"2050-10-06","state":"makeup","scheduleState":"makeup","originalDate":"2050-10-20","originalSessionId":"legacy-original-alpha","billingId":"synthetic-billing","teacherNote":"Preserved makeup note","memo":"Preserved makeup memo","textbookEntries":[{"textbookId":"synthetic-book","actual":{"start":11,"end":14}}],"progressStatus":"done"}]},"schedule_plan_after":{"subject":"영어","className":"Synthetic legacy adoption","selectedDays":[3,5],"billingPeriods":[{"id":"synthetic-billing","month":10,"label":"Synthetic billing","startDate":"2050-10-01","endDate":"2050-10-31"}],"sessionStates":{"2050-10-20":{"state":"exception","makeupDate":"2050-10-06","memo":"Preserved cancellation memo"}},"sessionSchedules":{},"extension":{"keep":true},"sessions":[{"id":"legacy-original-alpha","sessionKey":"legacy-original-alpha","date":"2050-10-20","state":"exception","scheduleState":"exception","makeupDate":"2050-10-06","billingId":"synthetic-billing","teacherNote":"Preserved original note","memo":"Preserved original memo","textbookEntries":[{"textbookId":"synthetic-book","actual":{"start":8,"end":10}}],"progressStatus":"done","makeupRequestId":"af061106-0000-4000-8000-000000000003","makeupRequestRole":"cancel"},{"id":"legacy-makeup-alpha","sessionKey":"legacy-makeup-alpha","date":"2050-10-06","state":"makeup","scheduleState":"makeup","originalDate":"2050-10-20","originalSessionId":"legacy-original-alpha","billingId":"synthetic-billing","teacherNote":"Preserved makeup note","memo":"Preserved makeup memo","textbookEntries":[{"textbookId":"synthetic-book","actual":{"start":11,"end":14}}],"progressStatus":"done","startTime":"18:00","endTime":"20:00","teacherCatalogId":"af061106-0000-4000-8000-000000000001","teacherName":"Synthetic requested teacher","classroomCatalogId":"af061106-0000-4000-8000-000000000002","classroomName":"Synthetic requested room","makeupRequestId":"af061106-0000-4000-8000-000000000003","makeupRequestRole":"makeup","makeupAdoption":{"version":1,"requestUpdatedAt":"2050-10-01T00:00:00.123456+00:00","originalId":"legacy-original-alpha","makeupId":"legacy-makeup-alpha"}}]},"cancel_academic_event_id":"af061106-0000-4000-8000-000000000100","makeup_academic_event_id":"af061106-0000-4000-8000-000000000101","makeup_academic_event_ids":["af061106-0000-4000-8000-000000000101"],"calendar_events":[{"id":"af061106-0000-4000-8000-000000000100","title":"[휴강] Synthetic legacy adoption","date":"2050-10-20","type":"팁스","grade":"all","note":"[[TIPS_MAKEUP]] {\"kind\":\"cancel\",\"requestId\":\"af061106-0000-4000-8000-000000000003\",\"className\":\"Synthetic legacy adoption\",\"subject\":\"영어\",\"cancelDate\":\"2050-10-20\",\"reason\":\"\"}"},{"id":"af061106-0000-4000-8000-000000000101","title":"[보강] Synthetic legacy adoption · Synthetic requested room","date":"2050-10-06","type":"팁스","grade":"all","note":"[[TIPS_MAKEUP]] {\"kind\":\"makeup\",\"requestId\":\"af061106-0000-4000-8000-000000000003\",\"className\":\"Synthetic legacy adoption\",\"subject\":\"영어\",\"classroom\":\"Synthetic requested room\",\"startAt\":\"2050-10-06T18:00:00+09:00\",\"endAt\":\"2050-10-06T20:00:00+09:00\",\"slotIndex\":0,\"reason\":\"\"}"}]}}$json$::jsonb $fn$;
-- END ACTUAL ADOPTION PRODUCER
select is(pg_temp.producer_fixture()->'plan',pg_temp.plan(),'real JS producer uses the exact independent SQL before fixture');
select is(pg_temp.producer_fixture()->'after',pg_temp.expected(pg_temp.request()),'real JS planner output equals independently expected preserved SQL plan');
select is(dashboard_private.legacy_effective_binding_v1(pg_temp.plan()#>'{sessions,1}'),
 jsonb_build_object('id','legacy-makeup-alpha','date','2050-10-06','state','makeup','scheduleState','makeup','originalDate','2050-10-20'),
 'ordinary row with originalSessionId retains exact old binding projection');
select is(dashboard_private.legacy_effective_binding_v1(pg_temp.expected(pg_temp.request())#>'{sessions,1}'),
 jsonb_build_object('id','legacy-makeup-alpha','date','2050-10-06','state','makeup','scheduleState','makeup','originalDate','2050-10-20',
  'makeupRequestId',pg_temp.request()->>'id','makeupRequestRole','makeup','originalSessionId','legacy-original-alpha',
  'makeupAdoption',pg_temp.expected(pg_temp.request())#>'{sessions,1,makeupAdoption}'),
 'adopted marker adds exact provenance keys without changing ordinary binding');
select is(dashboard_private.makeup_legacy_pair_v1(pg_temp.plan(),pg_temp.request()),
 jsonb_build_object('originalId','legacy-original-alpha','makeupId','legacy-makeup-alpha','originalIndex',0,'makeupIndex',1,
  'cancelDate','2050-10-20','makeupDate','2050-10-06','startAt','2050-10-06T09:00:00.000Z','endAt','2050-10-06T11:00:00.000Z','classroom','Synthetic requested room'),
 'one reciprocal legacy pair resolves with stable IDs and requested instants');
select is(dashboard_private.makeup_legacy_adoption_plan_v1(pg_temp.plan(),pg_temp.request(),pg_temp.teacher(),pg_temp.room()),
 pg_temp.expected(pg_temp.request()),'adoption changes only ownership and requested makeup resources, preserving maps, IDs and lesson content');
select is(dashboard_private.makeup_legacy_adoption_plan_v1(pg_temp.plan(),pg_temp.request(),pg_temp.teacher(),pg_temp.room())#>>'{sessions,1,makeupAdoption,requestUpdatedAt}',
 '2050-10-01T00:00:00.123456+00:00','generation marker preserves PostgreSQL microseconds exactly');
select ok(dashboard_private.makeup_legacy_pair_v1(candidate,pg_temp.request()) is null,label)
from (values
 (jsonb_set(pg_temp.plan(),'{sessions,0,makeupDate}','"2050-10-05"'),'wrong reciprocal makeup date fails closed'),
 (jsonb_set(pg_temp.plan(),'{sessions,1,originalDate}','"2050-10-19"'),'wrong reciprocal original date fails closed'),
 (jsonb_set(pg_temp.plan(),'{sessions,1,originalSessionId}','"another-original"'),'wrong original identity fails closed'),
 (jsonb_set(pg_temp.plan(),'{sessions,0,originalSessionId}','"earlier-original"'),'unexpected original row ancestry fails closed'),
 (jsonb_set(pg_temp.plan(),'{sessionStates,2050-10-20,originalSessionId}','"earlier-original"'),'unexpected original map ancestry fails closed'),
 (jsonb_set(pg_temp.plan(),'{sessions,1,sessionKey}','"another-key"'),'conflicting stable key fails closed'),
 (jsonb_set(pg_temp.plan(),'{sessions}',pg_temp.plan()->'sessions'||jsonb_build_array(pg_temp.plan()#>'{sessions,0}')),'duplicate original date row fails closed'),
 (jsonb_set(pg_temp.plan(),'{sessions}',pg_temp.plan()->'sessions'||jsonb_build_array(pg_temp.plan()#>'{sessions,1}')),'duplicate makeup date row fails closed'),
 (jsonb_set(pg_temp.plan(),'{sessions}',pg_temp.plan()->'sessions'||jsonb_build_array(jsonb_build_object('id','legacy-original-alpha','date','2050-10-22','state','active'))),'duplicate identity on another date fails closed'),
 (jsonb_set(pg_temp.plan(),'{sessions,0,makeupRequestId}',to_jsonb(pg_temp.sid(99)::text)),'existing original owner fails closed'),
 (jsonb_set(pg_temp.plan(),'{sessions,1,makeupRequestId}',to_jsonb(pg_temp.sid(99)::text)),'existing makeup owner fails closed'),
 (jsonb_set(pg_temp.plan(),'{sessions,0,state}','"active"'),'contradictory original states fail closed'),
 (jsonb_set(pg_temp.plan(),'{sessionStates,2050-10-20,state}','"active"'),'conflicting date-map state fails closed'),
 (jsonb_set(pg_temp.plan(),'{sessionStates,2050-10-06}',jsonb_build_object('state','makeup','originalSessionId','another-original')),'conflicting map identity fails closed'),
 (jsonb_set(pg_temp.plan(),'{sessions}',pg_temp.plan()->'sessions'||jsonb_build_array(jsonb_build_object('id','another-makeup','date','2050-10-22','state','makeup','originalSessionId','legacy-original-alpha'))),'second linked makeup on another date fails closed')
) variants(candidate,label);
select ok(dashboard_private.makeup_legacy_pair_v1(pg_temp.plan(),candidate) is null,label)
from (values
 (pg_temp.request()||jsonb_build_object('request_kind','makeup_only'),'makeup-only request cannot adopt cancellation pair'),
 (pg_temp.request()||jsonb_build_object('original_lesson_session_id',pg_temp.sid(80)),'normalized original cannot use legacy adoption'),
 (jsonb_set(pg_temp.request(),'{makeup_slots}',pg_temp.request()->'makeup_slots'||pg_temp.request()->'makeup_slots'),'multiple slots fail closed'),
 (jsonb_set(pg_temp.request(),'{makeup_slots}',pg_temp.request()->'makeup_slots'||'[{}]'::jsonb),'invalid second raw slot cannot be normalized away'),
 (jsonb_set(pg_temp.request(),'{makeup_slots}','[{}]'),'invalid raw slot cannot fall back to top-level times'),
 (jsonb_set(pg_temp.request(),'{makeup_slots}','[null]'),'null raw slot cannot fall back to top-level times'),
 (jsonb_set(pg_temp.request(),'{makeup_slots,0,startAt}','"2050-10-06T18:00:01+09:00"'),'non-minute slot fails closed'),
 (jsonb_set(pg_temp.request(),'{makeup_slots,0,startAt}','"2050-10-06T18:00:00"'),'offset-free slot fails closed'),
 (jsonb_set(pg_temp.request(),'{makeup_slots,0,startAt}','"2050-10-06T18:00:00.000001+09:00"'),'sub-millisecond instant fails closed'),
 (jsonb_set(pg_temp.request()||jsonb_build_object('makeup_classroom',''),'{makeup_slots,0,classroom}','""'),'unknown room fails closed')
) variants(candidate,label);
select ok(dashboard_private.makeup_legacy_adoption_plan_v1(pg_temp.plan(),pg_temp.request(),pg_temp.teacher()||jsonb_build_object('id',pg_temp.sid(99)),pg_temp.room()) is null,'different teacher catalog cannot be adopted');
select ok(dashboard_private.makeup_legacy_adoption_plan_v1(pg_temp.plan(),pg_temp.request(),pg_temp.teacher(),pg_temp.room()||jsonb_build_object('name','Other room')) is null,'different room name cannot be adopted');
set local timezone='UTC';
create temp table utc_pair as select dashboard_private.makeup_legacy_pair_v1(pg_temp.plan(),pg_temp.request()) value;
set local timezone='Asia/Seoul';
select is(dashboard_private.makeup_legacy_pair_v1(pg_temp.plan(),pg_temp.request()),(select value from utc_pair),'UTC and Seoul sessions project the same request pair');
set local timezone='UTC';
select ok(not has_function_privilege(role_name,'dashboard_private.makeup_legacy_pair_v1(jsonb,jsonb)','execute'),'pair helper remains owner-only for '||role_name) from unnest(array['anon','authenticated','service_role']) role_name;
select ok(not has_function_privilege(role_name,'dashboard_private.makeup_legacy_adoption_plan_v1(jsonb,jsonb,jsonb,jsonb)','execute'),'plan helper remains owner-only for '||role_name) from unnest(array['anon','authenticated','service_role']) role_name;

-- Final writer integration; actual legacy row initially inherits 19:30-21:30.
insert into auth.users(id,instance_id,aud,role,email)
select pg_temp.sid(n),'00000000-0000-0000-0000-000000000000','authenticated','authenticated','legacy-adoption-'||n||'@synthetic.invalid' from generate_series(801,803)n;
insert into public.profiles(id,role,name)
select pg_temp.sid(n),case n when 801 then 'admin' when 802 then 'viewer' else 'assistant' end,'Synthetic actor '||n from generate_series(801,803)n
on conflict(id) do update set role=excluded.role;
delete from public.teacher_catalogs where profile_id=pg_temp.sid(801);
insert into public.teacher_catalogs(id,name,subjects,profile_id) values(pg_temp.sid(1),'Synthetic requested teacher',array['영어'],pg_temp.sid(801));
insert into public.classroom_catalogs(id,name,subjects) values(pg_temp.sid(2),'Synthetic requested room',array['영어']);
update public.profiles set teacher_catalog_id=pg_temp.sid(1) where id=pg_temp.sid(801);
insert into dashboard_private.makeup_subject_directors_v1 values('영어',pg_temp.sid(801),pg_temp.sid(1));
insert into public.classes(id,name,subject,teacher,room,schedule,status,schedule_storage_mode,schedule_plan)
values(pg_temp.sid(4),'Synthetic legacy adoption','영어','Synthetic requested teacher','Synthetic requested room','수금 19:30-21:30','수강','legacy',pg_temp.plan());
insert into public.makeup_requests(id,status,request_kind,subject,approval_group,requester_id,class_id,class_name,teacher_catalog_id,teacher_profile_id,approver_teacher_catalog_id,approver_profile_id,cancel_date,makeup_start_at,makeup_end_at,makeup_classroom,makeup_slots)
values(pg_temp.sid(3),'approval_pending','cancel_makeup','영어','english',pg_temp.sid(801),pg_temp.sid(4),'Synthetic legacy adoption',pg_temp.sid(1),pg_temp.sid(801),pg_temp.sid(1),pg_temp.sid(801),'2050-10-20','2050-10-06T09:00:00Z','2050-10-06T11:00:00Z','Synthetic requested room',pg_temp.request()->'makeup_slots');
-- Establish historical fixture reference once, before testing the real guards.
update dashboard_private.timetable_operating_write_baselines set reference=dashboard_private.read_timetable_operating_reference_v1() where transaction_id=txid_current();
set constraints all immediate;set constraints all deferred;
create temp table initial_request as select to_jsonb(r) value from public.makeup_requests r where id=pg_temp.sid(3);
create temp table before_counts as select (select count(*) from public.academic_events) calendars,(select count(*) from public.makeup_request_events) events,(select count(*) from dashboard_private.notification_deliveries) deliveries;
create function pg_temp.actor(n int,claim text default 'authenticated') returns void language sql as $f$
 select set_config('request.jwt.claim.sub',pg_temp.sid(n)::text,true),set_config('request.jwt.claim.role',claim,true),set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.sid(n),'role',claim)::text,true)
$f$;
create function pg_temp.slots() returns jsonb language sql immutable as $f$
 select jsonb_build_array(jsonb_build_object('startAt','2050-10-06T09:00:00.000Z','endAt','2050-10-06T11:00:00.000Z','classroom','Synthetic requested room','requestIds',jsonb_build_array(pg_temp.sid(3))))
$f$;
create function pg_temp.windows() returns jsonb language sql immutable as $f$
 select '[{"startAt":"2050-10-06T09:00:00.000Z","endAt":"2050-10-06T11:00:00.000Z"}]'::jsonb
$f$;
-- A session GUC stores only the synthetic expected patch, accessible under the
-- real application role without granting access to any product or temp table.
select set_config('test.legacy_adoption_patch',jsonb_set(pg_temp.producer_fixture()->'patch','{schedule_plan_after,sessions,1,makeupAdoption,requestUpdatedAt}',(select value->'updated_at' from initial_request))::text,true);
create function pg_temp.patch() returns jsonb language sql stable as $$select current_setting('test.legacy_adoption_patch')::jsonb$$;
create function pg_temp.approve(keyn int,p_patch jsonb default null) returns jsonb language sql as $f$
 select public.transition_makeup_request_v2(pg_temp.sid(3),'approve',coalesce(p_patch,pg_temp.patch()),'approval_pending',pg_temp.sid(keyn))
$f$;
select pg_temp.actor(801);
set local role authenticated;
select is(jsonb_array_length(public.get_makeup_reservation_context_v1(pg_temp.slots(),array[]::uuid[])->'legacyBindings'),1,'authorized list context proves one eligible legacy pair');
select is(public.get_makeup_reservation_context_v1(pg_temp.slots(),array[]::uuid[])#>>'{legacyBindings,0,mode}','reuse','pending binding is reuse, not completed ownership');
select is((public.get_makeup_reservation_context_v1(pg_temp.slots(),array[]::uuid[])#>>'{legacyBindings,0,occupancy,startMinute}')::int,1170,'reuse proof identifies old inherited 19:30 occupancy, not requested 18:00');
select is((public.get_makeup_reservation_context_v1(pg_temp.slots(),array[]::uuid[])#>>'{legacyBindings,0,occupancy,endMinute}')::int,1290,'reuse proof identifies old inherited 21:30 end');
select throws_ok($$select public.get_makeup_reservation_context_v1(jsonb_set(pg_temp.slots(),'{0,requestIds}',jsonb_build_array(pg_temp.sid(3),pg_temp.sid(3))),array[]::uuid[])$$,'22023','makeup_legacy_binding_request_invalid','duplicate proof request IDs fail closed');
select throws_ok($$select public.get_makeup_reservation_context_v1(jsonb_set(pg_temp.slots(),'{0,requestIds}','["not-a-uuid"]'),array[]::uuid[])$$,'22023','makeup_legacy_binding_request_invalid','malformed proof request ID fails closed');
select throws_ok($$select public.get_makeup_reservation_context_v1(pg_temp.slots()||pg_temp.slots(),array[]::uuid[])$$,'22023','makeup_legacy_binding_request_invalid','proof selectors outside first envelope fail closed');
select is(jsonb_array_length(public.get_makeup_reservation_context_v1(pg_temp.slots()||'[{"startAt":"2050-10-21T09:00:00.000Z","endAt":"2050-10-21T11:00:00.000Z"}]'::jsonb,array[]::uuid[])->'legacyBindings'),1,'wide reservation page preserves read and batches eligible proof');
select is(jsonb_array_length(public.get_makeup_reservation_context_v1(pg_temp.slots()||'[{"startAt":"2050-10-01T09:00:00.000Z","endAt":"2050-10-31T11:00:00.000Z"}]'::jsonb,array[]::uuid[])->'legacyBindings'),1,'long historical reservation does not invalidate eligible single-slot proof');
select is(jsonb_array_length(public.get_makeup_reservation_context_v1(pg_temp.slots()||(select jsonb_agg(pg_temp.windows()->0) from generate_series(1,300)),array[]::uuid[])->'legacyBindings'),1,'more than256 reservation windows are chunked and duplicate proof is deduplicated');
select throws_ok($$select dashboard_private.makeup_effective_class_context_v1(jsonb_build_object('kind','legacyAdoption','requestIds',jsonb_build_array(pg_temp.sid(3)),'slots',pg_temp.windows()||'[{"startAt":"2050-10-21T09:00:00.000Z","endAt":"2050-10-21T11:00:00.000Z"}]'::jsonb))$$,'22023','makeup_legacy_binding_request_invalid','each trusted proof batch retains fourteen-day maximum span');
select is(public.get_makeup_reservation_context_v1(jsonb_set(jsonb_set(pg_temp.slots(),'{0,startAt}','"2050-10-07T09:00:00.000Z"'),'{0,endAt}','"2050-10-07T11:00:00.000Z"'),array[]::uuid[])->'legacyBindings','[]'::jsonb,'request outside supplied windows yields no proof');
select throws_ok($$select pg_temp.approve(201)$$,'42501','makeup_approval_server_required','authenticated browser cannot invoke approval writer');
reset role;
select pg_temp.actor(802);set local role authenticated;
select is(coalesce(public.get_makeup_reservation_context_v1(pg_temp.slots(),array[]::uuid[])->'legacyBindings','[]'::jsonb),'[]'::jsonb,'unrelated viewer obtains no binding or hidden competitor information');
reset role;
select pg_temp.actor(803);set local role authenticated;
select is(coalesce(public.get_makeup_reservation_context_v1(pg_temp.slots(),array[]::uuid[])->'legacyBindings','[]'::jsonb),'[]'::jsonb,'assistant obtains no binding');
reset role;
select pg_temp.actor(801,'service_role');set local role service_role;
select is(jsonb_array_length(public.get_makeup_approval_collision_context_v1(pg_temp.slots())->'legacyBindings'),1,'server context proves the same eligible request');
select throws_ok($$select pg_temp.approve(202,jsonb_set(pg_temp.patch(),'{schedule_plan_after,sessions,1,teacherNote}','"Tampered lesson"'))$$,'P0001','makeup_legacy_pair_invalid','writer rejects changes beyond exact approved pair delta');
select throws_ok($$select pg_temp.approve(203,jsonb_set(pg_temp.patch(),'{schedule_plan_after,sessions,1,makeupAdoption,requestUpdatedAt}','"2000-01-01T00:00:00+00:00"'))$$,'P0001','makeup_legacy_pair_stale','writer rejects stale request generation even with unchanged status');
select throws_ok($$select pg_temp.approve(212,jsonb_set(pg_temp.patch(),'{schedule_plan_after,sessions}',
  (pg_temp.patch()#>'{schedule_plan_after,sessions}')||jsonb_build_array(jsonb_build_object(
    'id','unrelated-next-week','date','2050-10-13','scheduleState','active','startTime','18:00','endTime','19:00'))))$$,
 'P0001','makeup_legacy_pair_invalid','an exact adoption cannot append a lesson on an unrelated date');
reset role;
select ok(
 (select status='approval_pending' from public.makeup_requests where id=pg_temp.sid(3))
 and (select schedule_plan=pg_temp.plan() from public.classes where id=pg_temp.sid(4))
 and not exists(select from public.makeup_request_events where request_id=pg_temp.sid(3) and event_type='approved')
 and not exists(select from dashboard_private.notification_request_ledger where request_id=pg_temp.sid(212)),
 'out-of-pair writes preserve the original plan, pending status and absence of an approval receipt or event');

-- #249: a prior whole-class snapshot is not itself ownership of a later pair.
savepoint unrelated_completed_snapshot;
set local session_replication_role=replica;
create temp table snapshot_history_fixture as
select jsonb_build_object('sessions',jsonb_build_array(
 ((pg_temp.plan()#>'{sessions,0}')-array['makeupDate','originalDate','originalSessionId'])||jsonb_build_object('state','active','scheduleState','active','progress',1),
 jsonb_build_object('id','history-original','date','2050-09-20','state','active')),
 'sessionStates','{}'::jsonb,'sessionSchedules','{}'::jsonb) before_plan;
insert into public.makeup_requests
select (jsonb_populate_record(null::public.makeup_requests,to_jsonb(r)||jsonb_build_object(
 'id',pg_temp.sid(30),'status','completed','cancel_date','2050-09-20',
 'makeup_start_at','2050-09-23T09:00:00Z','makeup_end_at','2050-09-23T11:00:00Z',
 'makeup_slots',jsonb_build_array(jsonb_build_object('startAt','2050-09-23T09:00:00Z','endAt','2050-09-23T11:00:00Z','classroom','Synthetic requested room')),
 'approved_at','2050-09-01T00:00:00Z','approved_by',pg_temp.sid(801),
 'schedule_plan_before',f.before_plan,
 'schedule_plan_after',jsonb_set(jsonb_set(f.before_plan,'{sessions,1,state}','"exception"'),'{sessions}',
 jsonb_build_array(f.before_plan#>'{sessions,0}',jsonb_build_object('id','history-original','date','2050-09-20','state','exception'),
 jsonb_build_object('id','history-makeup','date','2050-09-23','state','makeup','originalDate','2050-09-20','originalSessionId','history-original')))))).*
from public.makeup_requests r cross join snapshot_history_fixture f where r.id=pg_temp.sid(3);
insert into public.makeup_request_events(request_id,event_type,actor_id) values(pg_temp.sid(30),'approved',pg_temp.sid(801));
set local session_replication_role=origin;
create function pg_temp.snapshot_competes() returns boolean language sql stable as $f$
 select dashboard_private.makeup_legacy_pair_competing_v1(r,dashboard_private.makeup_legacy_pair_v1(pg_temp.plan(),to_jsonb(r)))
 from public.makeup_requests r where r.id=pg_temp.sid(3)
$f$;
select ok(not pg_temp.snapshot_competes(),'unchanged ordinary row in unrelated completed snapshot is not pair ownership');
select pg_temp.actor(801);set local role authenticated;
select is(jsonb_array_length(public.get_makeup_reservation_context_v1(pg_temp.slots(),array[]::uuid[])->'legacyBindings'),1,'authenticated reader retains verified self binding despite unrelated whole snapshot');
reset role;
set local timezone='Asia/Seoul';
select ok(not pg_temp.snapshot_competes(),'unrelated snapshot classification is correct in Seoul');
set local timezone='UTC';
select ok(not pg_temp.snapshot_competes(),'unrelated snapshot classification is correct in UTC');
-- Keep every genuine or ambiguous claimant blocked. Fixture writes do not run
-- production triggers; the real reader and writer checks below do.
set local session_replication_role=replica;
savepoint snapshot_variant;
update public.makeup_requests set cancel_date='2050-10-20' where id=pg_temp.sid(30);
select ok(pg_temp.snapshot_competes(),'same cancellation keeps ownership conflict');
rollback to snapshot_variant;
savepoint snapshot_variant;
update public.makeup_requests set status='approval_pending' where id=pg_temp.sid(30);
select ok(pg_temp.snapshot_competes(),'pending history keeps ownership conflict');
rollback to snapshot_variant;
savepoint snapshot_variant;
update public.makeup_requests set status='revision_requested' where id=pg_temp.sid(30);
select ok(pg_temp.snapshot_competes(),'revision history keeps ownership conflict');
rollback to snapshot_variant;
savepoint snapshot_variant;
update public.makeup_requests set status='refund_pending' where id=pg_temp.sid(30);
select ok(pg_temp.snapshot_competes(),'refund history keeps ownership conflict');
rollback to snapshot_variant;
savepoint snapshot_variant;
update public.makeup_requests set approved_at=null where id=pg_temp.sid(30);
select ok(pg_temp.snapshot_competes(),'no approval timestamp keeps ownership conflict');
rollback to snapshot_variant;
savepoint snapshot_variant;
update public.makeup_requests set approved_by=null where id=pg_temp.sid(30);
select ok(pg_temp.snapshot_competes(),'no approver keeps ownership conflict');
rollback to snapshot_variant;
savepoint snapshot_variant;
update public.makeup_requests set original_lesson_session_id='ab101110-0000-4000-8000-000000000090' where id=pg_temp.sid(30);
select ok(pg_temp.snapshot_competes(),'normalized history keeps ownership conflict');
rollback to snapshot_variant;
savepoint snapshot_variant;
update public.makeup_requests set schedule_plan_before=null where id=pg_temp.sid(30);
select ok(pg_temp.snapshot_competes(),'null before keeps ownership conflict');
rollback to snapshot_variant;
savepoint snapshot_variant;
update public.makeup_requests set schedule_plan_before='{}'::jsonb where id=pg_temp.sid(30);
select ok(pg_temp.snapshot_competes(),'wrong before sessions keeps ownership conflict');
rollback to snapshot_variant;
savepoint snapshot_variant;
update public.makeup_requests set makeup_slots='{}'::jsonb where id=pg_temp.sid(30);
select ok(pg_temp.snapshot_competes(),'slot malformed keeps ownership conflict');
rollback to snapshot_variant;
savepoint snapshot_variant;
update public.makeup_requests set makeup_slots='[]'::jsonb where id=pg_temp.sid(30);
select ok(pg_temp.snapshot_competes(),'missing slot keeps ownership conflict');
rollback to snapshot_variant;
savepoint snapshot_variant;
update public.makeup_requests set makeup_start_at=makeup_start_at+interval '1 hour' where id=pg_temp.sid(30);
select ok(pg_temp.snapshot_competes(),'slot disagrees keeps ownership conflict');
rollback to snapshot_variant;
savepoint snapshot_variant;
update public.makeup_requests set schedule_plan_after=jsonb_set(schedule_plan_after,'{sessions,0,progress}','2') where id=pg_temp.sid(30);
select ok(pg_temp.snapshot_competes(),'original changed keeps ownership conflict');
rollback to snapshot_variant;
savepoint snapshot_variant;
update public.makeup_requests set schedule_plan_after=jsonb_set(schedule_plan_after,'{sessions,0,progress}','1.0') where id=pg_temp.sid(30);
select ok(pg_temp.snapshot_competes(),'numeric representation changed keeps ownership conflict');
rollback to snapshot_variant;
savepoint snapshot_variant;
update public.makeup_requests set schedule_plan_after=jsonb_set(schedule_plan_after,'{sessions}',(schedule_plan_after->'sessions')-0) where id=pg_temp.sid(30);
select ok(pg_temp.snapshot_competes(),'original removed keeps ownership conflict');
rollback to snapshot_variant;
savepoint snapshot_variant;
update public.makeup_requests set schedule_plan_after=jsonb_set(schedule_plan_after,'{sessions}',(schedule_plan_after->'sessions')||jsonb_build_array(schedule_plan_after#>'{sessions,0}')) where id=pg_temp.sid(30);
select ok(pg_temp.snapshot_competes(),'original duplicated keeps ownership conflict');
rollback to snapshot_variant;
savepoint snapshot_variant;
update public.makeup_requests set schedule_plan_after=jsonb_set(schedule_plan_after,'{sessions}',(schedule_plan_after->'sessions')||'[{"id":"alias","sessionKey":"legacy-original-alpha"}]'::jsonb) where id=pg_temp.sid(30);
select ok(pg_temp.snapshot_competes(),'original alias added keeps ownership conflict');
rollback to snapshot_variant;
savepoint snapshot_variant;
update public.makeup_requests set schedule_plan_before=jsonb_set(schedule_plan_before,'{sessions}',(schedule_plan_before->'sessions')||'[{"id":"legacy-makeup-alpha"}]'::jsonb) where id=pg_temp.sid(30);
select ok(pg_temp.snapshot_competes(),'makeup identity present keeps ownership conflict');
rollback to snapshot_variant;
savepoint snapshot_variant;
update public.makeup_requests set schedule_plan_after=jsonb_set(schedule_plan_after,'{sessions}',(schedule_plan_after->'sessions')||'[{"id":"alias","sessionKey":"legacy-makeup-alpha"}]'::jsonb) where id=pg_temp.sid(30);
select ok(pg_temp.snapshot_competes(),'makeup alias present keeps ownership conflict');
rollback to snapshot_variant;
savepoint snapshot_variant;
update public.makeup_requests set schedule_plan_after=jsonb_set(schedule_plan_after,'{sessions,2,originalSessionId}','"legacy-original-alpha"') where id=pg_temp.sid(30);
select ok(pg_temp.snapshot_competes(),'crosslink present keeps ownership conflict');
rollback to snapshot_variant;
savepoint snapshot_variant;
update public.makeup_requests set schedule_plan_after=jsonb_set(schedule_plan_after,'{sessionStates}', '{"2050-10-20":{"state":"exception"}}') where id=pg_temp.sid(30);
select ok(pg_temp.snapshot_competes(),'date override changed keeps ownership conflict');
rollback to snapshot_variant;
savepoint snapshot_variant;
update public.makeup_requests set schedule_plan_after=jsonb_set(schedule_plan_after,'{sessionSchedules}','null') where id=pg_temp.sid(30);
select ok(pg_temp.snapshot_competes(),'date map malformed keeps ownership conflict');
rollback to snapshot_variant;
savepoint snapshot_variant;
update public.makeup_requests set schedule_plan_after=jsonb_set(schedule_plan_after,'{sessions}',(schedule_plan_after->'sessions')||'[null]'::jsonb) where id=pg_temp.sid(30);
select ok(pg_temp.snapshot_competes(),'invalid snapshot row keeps ownership conflict');
rollback to snapshot_variant;
savepoint snapshot_variant;
update public.makeup_requests set schedule_plan_before=jsonb_set(schedule_plan_before,'{sessions,0,state}','"exception"'::jsonb),schedule_plan_after=jsonb_set(schedule_plan_after,'{sessions,0,state}','"exception"'::jsonb) where id=pg_temp.sid(30);
select ok(pg_temp.snapshot_competes(),'unchanged claimed row state stays blocked');
rollback to snapshot_variant;
savepoint snapshot_variant;
update public.makeup_requests set schedule_plan_before=jsonb_set(schedule_plan_before,'{sessions,0,makeupRequestId}','"other"'::jsonb),schedule_plan_after=jsonb_set(schedule_plan_after,'{sessions,0,makeupRequestId}','"other"'::jsonb) where id=pg_temp.sid(30);
select ok(pg_temp.snapshot_competes(),'unchanged claimed row makeupRequestId stays blocked');
rollback to snapshot_variant;
savepoint snapshot_variant;
update public.makeup_requests set schedule_plan_before=jsonb_set(schedule_plan_before,'{sessions,0,makeupRequestRole}','"cancel"'::jsonb),schedule_plan_after=jsonb_set(schedule_plan_after,'{sessions,0,makeupRequestRole}','"cancel"'::jsonb) where id=pg_temp.sid(30);
select ok(pg_temp.snapshot_competes(),'unchanged claimed row makeupRequestRole stays blocked');
rollback to snapshot_variant;
savepoint snapshot_variant;
update public.makeup_requests set schedule_plan_before=jsonb_set(schedule_plan_before,'{sessions,0,makeupAdoption}','null'::jsonb),schedule_plan_after=jsonb_set(schedule_plan_after,'{sessions,0,makeupAdoption}','null'::jsonb) where id=pg_temp.sid(30);
select ok(pg_temp.snapshot_competes(),'unchanged claimed row makeupAdoption stays blocked');
rollback to snapshot_variant;
savepoint snapshot_variant;
update public.makeup_requests set schedule_plan_before=jsonb_set(schedule_plan_before,'{sessions,0,originalDate}','"2050-09-20"'::jsonb),schedule_plan_after=jsonb_set(schedule_plan_after,'{sessions,0,originalDate}','"2050-09-20"'::jsonb) where id=pg_temp.sid(30);
select ok(pg_temp.snapshot_competes(),'unchanged claimed row originalDate stays blocked');
rollback to snapshot_variant;
savepoint snapshot_variant;
delete from public.makeup_request_events where request_id=pg_temp.sid(30);
select ok(pg_temp.snapshot_competes(),'missing approval audit keeps historical ownership ambiguous');
rollback to snapshot_variant;
set local session_replication_role=origin;
-- The actual approved transition must accept this case, keeping all ordinary
-- source, authority, collision, audit, lock and idempotency validation.
update dashboard_private.timetable_operating_write_baselines set reference=dashboard_private.read_timetable_operating_reference_v1() where transaction_id=txid_current();
set constraints all immediate;set constraints all deferred;
select pg_temp.actor(801,'service_role');set local role service_role;
select lives_ok($$select pg_temp.approve(211)$$,'actual approval accepts verified pair with unrelated completed history');
reset role;
select is((select schedule_plan from public.classes where id=pg_temp.sid(4)),pg_temp.patch()->'schedule_plan_after','approval changes only exact requested pair delta');
select is((select status from public.makeup_requests where id=pg_temp.sid(3)),'completed','actual approval reaches completed state');
rollback to unrelated_completed_snapshot;

savepoint competitor;
insert into public.makeup_requests(id,status,request_kind,subject,approval_group,requester_id,class_id,class_name,teacher_catalog_id,teacher_profile_id,approver_teacher_catalog_id,approver_profile_id,cancel_date,makeup_start_at,makeup_end_at,makeup_classroom,makeup_slots)
values(pg_temp.sid(30),'approval_pending','cancel_makeup','영어','english',pg_temp.sid(802),pg_temp.sid(4),'Synthetic legacy adoption',pg_temp.sid(1),pg_temp.sid(801),pg_temp.sid(1),pg_temp.sid(801),'2050-10-20','2050-10-07T00:00:00Z','2050-10-07T01:00:00Z','Synthetic requested room','[{"startAt":"2050-10-07T09:00:00+09:00","endAt":"2050-10-07T10:00:00+09:00","classroom":"Synthetic requested room"}]');
select pg_temp.actor(801,'service_role');set local role service_role;
select is(public.get_makeup_approval_collision_context_v1(pg_temp.slots())->'legacyBindings','[]'::jsonb,'nonoverlapping active request for same original removes proof');
select throws_ok($$select pg_temp.approve(204)$$,'P0001','makeup_legacy_pair_invalid','locked writer rejects other active ownership even outside requested time');
reset role;
update public.makeup_requests set status='revision_requested' where id=pg_temp.sid(30);
select is(public.get_makeup_approval_collision_context_v1(pg_temp.slots())->'legacyBindings','[]'::jsonb,'revision-requested competitor also prevents adoption');
update public.makeup_requests set status='refund_pending' where id=pg_temp.sid(30);
select is(public.get_makeup_approval_collision_context_v1(pg_temp.slots())->'legacyBindings','[]'::jsonb,'refund-pending competitor also prevents adoption');
update public.makeup_requests set status='rejected' where id=pg_temp.sid(30);
select is(jsonb_array_length(public.get_makeup_approval_collision_context_v1(pg_temp.slots())->'legacyBindings'),1,'terminal rejected competitor does not claim legacy pair');
rollback to competitor;

savepoint class_stale;
update public.classes set schedule_plan=jsonb_set(schedule_plan,'{extension,concurrentEdit}','true') where id=pg_temp.sid(4);
set local role service_role;
select throws_ok($$select pg_temp.approve(205)$$,'P0001','makeup_legacy_pair_stale','writer rejects stale before plan after concurrent schedule edit');
reset role;
rollback to class_stale;

-- This other class ends before the old 19:30 row and overlaps the requested
-- 18:00-20:00. Pair adoption may create that overlap without changing other rows.
savepoint other_class;
insert into public.teacher_catalogs(id,name,subjects) values(pg_temp.sid(41),'Synthetic other teacher',array['영어']);
insert into public.classes(id,name,subject,teacher,room,schedule,status,schedule_storage_mode,schedule_plan)
values(pg_temp.sid(40),'Synthetic other class','영어','Synthetic other teacher','Synthetic requested room','목 18:30-19:00','수강','legacy',
 jsonb_build_object('subject','영어','className','Synthetic other class','selectedDays',jsonb_build_array(4),'sessions',jsonb_build_array(
 jsonb_build_object('id','other-class-lesson','date','2050-10-06','state','active','scheduleState','active','startTime','18:30','endTime','19:00'))));
update dashboard_private.timetable_operating_write_baselines set reference=dashboard_private.read_timetable_operating_reference_v1() where transaction_id=txid_current();
select ok(exists(select 1 from jsonb_array_elements(public.get_makeup_effective_occupancy_v1(pg_temp.windows())->'occupancies') o where o->>'classId'=pg_temp.sid(40)::text),'effective occupancy keeps other class beside exact reused row');
set constraints all immediate;set constraints all deferred;
select pg_temp.actor(801,'service_role');set local role service_role;
select lives_ok($$select pg_temp.approve(206)$$,'another class occupying the room does not veto exact pair adoption');
reset role;
set constraints all immediate;set constraints all deferred;
select is((select status from public.makeup_requests where id=pg_temp.sid(3)),'completed','overlapping adoption completes');
select is((select schedule_plan from public.classes where id=pg_temp.sid(4)),pg_temp.patch()->'schedule_plan_after','overlapping adoption changes exactly the claimed pair');
select is((select count(*) from dashboard_private.notification_request_ledger where request_id=pg_temp.sid(206)),1::bigint,'overlapping adoption creates one receipt');
select is((select count(*) from public.academic_events),(select calendars from before_counts),'overlapping adoption adds no personal calendar events');
rollback to other_class;

savepoint same_class_other_lesson;
update public.classes set schedule_plan=jsonb_set(schedule_plan,'{sessions}',schedule_plan->'sessions'||jsonb_build_array(
 jsonb_build_object('id','separate-same-class-lesson','date','2050-10-06','state','active','scheduleState','active','startTime','18:30','endTime','19:00')))
where id=pg_temp.sid(4);
update dashboard_private.timetable_operating_write_baselines set reference=dashboard_private.read_timetable_operating_reference_v1() where transaction_id=txid_current();
select is(public.get_makeup_approval_collision_context_v1(pg_temp.slots())->'legacyBindings','[]'::jsonb,'same-class separate target-date row creates ambiguity, never broad self-exclusion');
select ok(exists(select 1 from jsonb_array_elements(public.get_makeup_effective_occupancy_v1(pg_temp.windows())->'occupancies') o where o->>'id' like '%separate-same-class-lesson%'),'same-class separate lesson remains in occupancy result');
rollback to same_class_other_lesson;

select pg_temp.actor(801,'service_role');set local role service_role;
reset role;
set local timezone='Asia/Seoul';
select lives_ok($$select dashboard_private.makeup_assert_legacy_adoption_v1((select r from public.makeup_requests r where id=pg_temp.sid(3)),pg_temp.patch())$$,'Seoul locked guard accepts exact UTC request generation without truncation');
select is(public.get_makeup_reservation_context_v1(pg_temp.slots(),array[]::uuid[])#>>'{legacyBindings,0,requestUpdatedAt}',(select value->>'updated_at' from initial_request),'Seoul context preserves the UTC microsecond proof generation');
set local timezone='UTC';
set local role service_role;
select lives_ok($$select pg_temp.approve(210)$$,'final UTC server writer adopts verified pair without duplicate creation');
reset role;
select is((select status from public.makeup_requests where id=pg_temp.sid(3)),'completed','successful adoption completes synthetic request');
select is((select schedule_plan from public.classes where id=pg_temp.sid(4)),pg_temp.expected((select value from initial_request)),'writer stores precisely the independently expected preserved plan');
select is((select schedule_plan_before from public.makeup_requests where id=pg_temp.sid(3)),pg_temp.plan(),'cancellation snapshot is truthful preexisting pair');
select is(jsonb_array_length((select schedule_plan->'sessions' from public.classes where id=pg_temp.sid(4))),2,'adoption never appends a second makeup row');
select is((select count(*) from public.academic_events),(select calendars from before_counts),'new adoption adds no personal calendar events');
select is((select count(*) from public.makeup_request_events where request_id=pg_temp.sid(3) and event_type='approved'),1::bigint,'one approved audit event records adoption');
create temp table approved_counts as select (select count(*) from public.academic_events) calendars,(select count(*) from public.makeup_request_events) events;
select pg_temp.actor(801,'service_role');set local role service_role;
select lives_ok($$select pg_temp.approve(210)$$,'same receipt replays after adoption without requiring unowned pair again');
select throws_ok($$select pg_temp.approve(211)$$,'P0001','makeup_request_stale_status','new mutation cannot reapprove completed pair');
reset role;
select is((select count(*) from public.academic_events),(select calendars from approved_counts),'receipt replay does not duplicate calendar effects');
select is((select count(*) from public.makeup_request_events),(select events from approved_counts),'receipt replay does not duplicate audit events');

-- New approvals are self-contained. Their scheduled destination must remain
-- usable by the actual timetable consumer without an academic-event link.
select is((select count(*) from dashboard_private.timetable_effective_date_v1(
 dashboard_private.read_timetable_operating_reference_v1(),'2050-10-06') x
 where x->>'classId'=pg_temp.sid(4)::text and x->>'classroomId'=pg_temp.sid(2)::text
 and (x->>'startMinute')::int=1080 and (x->>'endMinute')::int=1200),1::bigint,
 'new adopted destination is visible at the exact requested room and time');
select pg_temp.actor(801);set local role authenticated;
select is(public.get_makeup_reservation_context_v1(pg_temp.slots(),array[]::uuid[])#>>'{legacyBindings,0,mode}','bound',
 'a new calendar-free approval proves ownership of the preexisting destination');
select is((public.get_makeup_reservation_context_v1(pg_temp.slots(),array[]::uuid[])#>>'{legacyBindings,0,occupancy,startMinute}')::int,1080,
 'the authorized owner resolves the adopted destination at the approved time');
reset role;

-- Exercise the calendar-free binding through its authenticated read path.
create function pg_temp.current_pair_bindings() returns jsonb language sql stable security invoker as $$
 select public.get_makeup_reservation_context_v1(pg_temp.slots(),array[]::uuid[])->'legacyBindings'
$$;

set local role authenticated;
select throws_ok($$select response_payload from dashboard_private.notification_request_ledger where request_id=pg_temp.sid(210)$$,
 '42501',null,'an authenticated reader has no direct access to approval receipts');
reset role;

-- Read a specific dated lesson from each real projection. Only the test owner
-- runs the private full reader. The two public calls use the authorized caller.
create function pg_temp.public_pair_row() returns jsonb language sql stable security invoker as $$
 select (select x from jsonb_array_elements(public.get_makeup_effective_occupancy_v1(pg_temp.windows())->'occupancies') x
 where x->>'id'='legacy-session:'||pg_temp.sid(4)::text||':legacy-makeup-alpha')
$$;
create function pg_temp.full_pair_row() returns jsonb language sql stable security invoker as $$
 select (select x from dashboard_private.timetable_effective_date_v1(
 dashboard_private.read_timetable_operating_reference_v1(),'2050-10-06') x
 where x->>'id'='legacy-session:'||pg_temp.sid(4)::text||':legacy-makeup-alpha')
$$;
create function pg_temp.check_no_approval_source(label text) returns text language plpgsql security invoker as $$
declare observed jsonb;
begin
 set local role authenticated;
 select jsonb_build_array(pg_temp.current_pair_bindings(),coalesce(pg_temp.public_pair_row()
        @> '{"startMinute":1080,"uncertain":false}',false)) into observed;
 reset role;
 return is(observed||jsonb_build_array(coalesce(pg_temp.full_pair_row() @> '{"startMinute":1080}',false)),
           '[[],false,false]'::jsonb,label);
end $$;

savepoint wrong_receipt_source;
update dashboard_private.notification_request_ledger
set response_payload=jsonb_set(response_payload,'{sourceEventId}',to_jsonb(pg_temp.sid(98)))
where request_id=pg_temp.sid(210);
set local role authenticated;
select is(pg_temp.current_pair_bindings(),'[]'::jsonb,'a receipt pointing to another event cannot bind the pair');
rollback to wrong_receipt_source;
set local role authenticated;
select is(pg_temp.current_pair_bindings()#>>'{0,mode}','bound','restoring the original source event restores proof');
reset role;

savepoint missing_receipt_calendar_key;
update dashboard_private.notification_request_ledger
set response_payload=response_payload #- '{request,cancel_academic_event_id}'
where request_id=pg_temp.sid(210);
set local role authenticated;
select is(pg_temp.current_pair_bindings(),'[]'::jsonb,'a missing receipt key cannot prove an explicitly null cancellation calendar ID');
rollback to missing_receipt_calendar_key;
set local role authenticated;
select is(pg_temp.current_pair_bindings()#>>'{0,mode}','bound','restoring the explicit null calendar field restores proof');
reset role;

savepoint duplicate_approval_event;
insert into public.makeup_request_events(request_id,event_type,actor_id,payload)
values(pg_temp.sid(3),'approved',pg_temp.sid(801),'{}'::jsonb);
set local role authenticated;
select is(pg_temp.current_pair_bindings(),'[]'::jsonb,'a second malformed approval event still makes ownership ambiguous');
rollback to duplicate_approval_event;
set local role authenticated;
select is(pg_temp.current_pair_bindings()#>>'{0,mode}','bound','one original approval event again proves the pair');
reset role;

savepoint different_lesson_teacher;
insert into public.teacher_catalogs(id,name,subjects) values(pg_temp.sid(42),'Synthetic reassigned teacher',array['영어']);
update public.classes set schedule_plan=jsonb_set(jsonb_set(schedule_plan,
 '{sessions,1,teacherCatalogId}',to_jsonb(pg_temp.sid(42))),'{sessions,1,teacherName}','"Synthetic reassigned teacher"')
 where id=pg_temp.sid(4);
set local role authenticated;
select is(pg_temp.current_pair_bindings(),'[]'::jsonb,'an unchanged room and time cannot bind a destination taught by another teacher');
rollback to different_lesson_teacher;
set local role authenticated;
select is(pg_temp.current_pair_bindings()#>>'{0,mode}','bound','restoring the actual approved teacher restores the dated binding');
reset role;

-- A normal plan-only save can remove the per-lesson time while the dated
-- map supplies a different value. The verified approval still owns 18:00.
savepoint edited_adopted_start;
select pg_temp.actor(801);set local role authenticated;
select public.update_class_operational_v1(pg_temp.sid(4),jsonb_build_object('schedule_plan',
 jsonb_set((schedule_plan #- '{sessions,1,startTime}'),'{sessionSchedules}',coalesce(schedule_plan->'sessionSchedules','{}'::jsonb)||jsonb_build_object('2050-10-06',jsonb_build_object('startTime','19:30')))),
 pg_temp.sid(660),schedule_plan) is not null from public.classes where id=pg_temp.sid(4);
select is((select jsonb_build_array((schedule_plan#>'{sessions,1}') ? 'startTime',
 schedule_plan#>>'{sessionSchedules,2050-10-06,startTime}',b#>>'{0,mode}',b#>'{0,occupancy,startMinute}')
 from public.classes cross join lateral (select pg_temp.current_pair_bindings() b) bindings where id=pg_temp.sid(4)),
 '[false,"19:30","bound",1080]'::jsonb,'after a real plan-only save the dated binding still uses approved 18:00');
reset role;
select is((select jsonb_agg(x->'startMinute') from dashboard_private.timetable_effective_date_v1(
 dashboard_private.read_timetable_operating_reference_v1(),'2050-10-06') x
 where x->>'classId'=pg_temp.sid(4)::text and x->>'id'='legacy-session:'||pg_temp.sid(4)::text||':legacy-makeup-alpha'),
 '[1080]'::jsonb,'the full timetable also retains exactly one adopted destination at approved 18:00');
-- The row has no explicit start here. Neither dated nor full readers may
-- reconstruct 18:00 from a missing, incomplete or differently owned receipt.
savepoint moved_command_receipt;
update dashboard_private.notification_request_ledger set request_id=pg_temp.sid(667) where request_id=pg_temp.sid(210);
select pg_temp.check_no_approval_source('a matching payload under a different command key supplies no approved start');
rollback to moved_command_receipt;
savepoint receipt_without_array;
update dashboard_private.notification_request_ledger set response_payload=response_payload #- '{request,makeup_academic_event_ids}'
 where request_id=pg_temp.sid(210);
select pg_temp.check_no_approval_source('a receipt missing its explicit empty calendar array supplies no approved start');
rollback to receipt_without_array;
savepoint different_source_event;
update dashboard_private.notification_request_ledger set response_payload=jsonb_set(response_payload,'{sourceEventId}',to_jsonb(pg_temp.sid(98)))
 where request_id=pg_temp.sid(210);
select pg_temp.check_no_approval_source('another source event supplies no approved start');
rollback to different_source_event;
savepoint different_approver;
update public.makeup_request_events set actor_id=pg_temp.sid(802) where request_id=pg_temp.sid(3) and event_type='approved';
select pg_temp.check_no_approval_source('another approving actor supplies no approved start');
rollback to different_approver;
savepoint second_approval_source;
insert into public.makeup_request_events(request_id,event_type,actor_id,payload)
 values(pg_temp.sid(3),'approved',pg_temp.sid(801),'{}');
select pg_temp.check_no_approval_source('two approved events cannot supply an approved start');
rollback to second_approval_source;

-- A subsequent ordinary save supplies a complete explicit destination.
insert into public.teacher_catalogs(id,name,subjects) values(pg_temp.sid(42),'Synthetic reassigned teacher',array['영어']);
insert into public.classroom_catalogs(id,name,subjects) values(pg_temp.sid(43),'Synthetic reassigned room',array['영어']);
set local role authenticated;
select public.update_class_operational_v1(pg_temp.sid(4),jsonb_build_object('schedule_plan',
 jsonb_set(schedule_plan,'{sessions,1}',(schedule_plan#>'{sessions,1}')||jsonb_build_object(
 'startTime','18:30','teacherCatalogId',pg_temp.sid(42),'teacherName','Synthetic reassigned teacher',
 'classroomCatalogId',pg_temp.sid(43),'classroomName','Synthetic reassigned room'))),
 pg_temp.sid(668),schedule_plan) is not null from public.classes where id=pg_temp.sid(4);
select is(jsonb_build_array(pg_temp.current_pair_bindings(),pg_temp.public_pair_row()
 @> '{"startMinute":1110,"endMinute":1200,"classroom":"Synthetic reassigned room","uncertain":false}'),
 '[[],true]'::jsonb,'public dated occupancy uses the explicitly edited time and room without giving the old pair ownership');
reset role;
select ok(coalesce(pg_temp.full_pair_row() @> jsonb_build_object('startMinute',1110,'endMinute',1200,
 'teacherId',pg_temp.sid(42),'classroomId',pg_temp.sid(43)),false),
 'full timetable keeps the explicit start and both new resource identities ahead of the old approval');
rollback to edited_adopted_start;

-- Reconstruct the archived layout around the retained plan, original actor and
-- approved source event. This savepoint alone contains old linked calendar rows.
savepoint archived_calendar_layout;
insert into public.academic_events(id,title,date,type,grade,note)
select (item->>'id')::uuid,item->>'title',(item->>'date')::date,item->>'type',item->>'grade',item->>'note'
 from jsonb_array_elements(pg_temp.patch()->'calendar_events') item;
update public.makeup_requests set
 cancel_academic_event_id=(pg_temp.patch()->>'cancel_academic_event_id')::uuid,
 makeup_academic_event_id=(pg_temp.patch()->>'makeup_academic_event_id')::uuid,
 makeup_academic_event_ids=pg_temp.patch()->'makeup_academic_event_ids' where id=pg_temp.sid(3);
select is((select count(*) from public.academic_events),(select calendars+2 from before_counts),'archived proof fixture contains its two personal calendar events');
select pg_temp.actor(801);set local role authenticated;
select is(public.get_makeup_reservation_context_v1(pg_temp.slots(),array[]::uuid[])#>>'{legacyBindings,0,mode}','bound','archived completed request has independently validated bound proof');
select is((public.get_makeup_reservation_context_v1(pg_temp.slots(),array[]::uuid[])#>>'{legacyBindings,0,occupancy,startMinute}')::int,1080,'bound proof identifies current requested 18:00 row');
reset role;

savepoint completed_peer;
update public.classes set schedule_plan=jsonb_set(schedule_plan,'{sessions}',schedule_plan->'sessions'||jsonb_build_array(
 jsonb_build_object('id','makeup-request:'||pg_temp.sid(91)::text||':0','sessionKey','makeup-request:'||pg_temp.sid(91)::text||':0',
 'date','2050-10-06','scheduleState','makeup','makeupRequestId',pg_temp.sid(91),'makeupRequestRole','makeup','originalDate','2050-10-22',
 'startTime','21:00','endTime','22:00','teacherCatalogId',pg_temp.sid(1),'classroomCatalogId',pg_temp.sid(2)))) where id=pg_temp.sid(4);
update dashboard_private.timetable_operating_write_baselines set reference=dashboard_private.read_timetable_operating_reference_v1() where transaction_id=txid_current();
select is(public.get_makeup_approval_collision_context_v1(pg_temp.slots())#>>'{legacyBindings,0,mode}','bound','later canonical peer on same date preserves exact adopted self-binding');
select ok(exists(select 1 from jsonb_array_elements(public.get_makeup_effective_occupancy_v1('[{"startAt":"2050-10-06T12:00:00.000Z","endAt":"2050-10-06T13:00:00.000Z"}]')->'occupancies') o where o->>'id' like '%:000000000091%' or o->>'id' like '%000000000091:0'),'later canonical peer occupancy remains visible');
update public.classes set schedule_plan=jsonb_set(jsonb_set(schedule_plan,'{sessions,2,startTime}','"18:30"'),'{sessions,2,endTime}','"19:00"') where id=pg_temp.sid(4);
select is(public.get_makeup_approval_collision_context_v1(pg_temp.slots())#>>'{legacyBindings,0,mode}','bound','overlapping peer does not broaden or erase exact self-binding');
select is(jsonb_array_length(public.get_makeup_effective_occupancy_v1(pg_temp.windows())->'occupancies'),2,'overlapping peer is retained beside exact own occupancy for real collision');
rollback to completed_peer;

savepoint missing_event;
delete from public.makeup_request_events where request_id=pg_temp.sid(3) and event_type='approved';
select is(public.get_makeup_approval_collision_context_v1(pg_temp.slots())->'legacyBindings','[]'::jsonb,'missing approved event cannot establish bound proof');
rollback to missing_event;
savepoint wrong_event_time;
update public.makeup_request_events set payload=jsonb_set(payload,'{approved_at}','"2000-01-01T00:00:00.000000+00:00"') where request_id=pg_temp.sid(3) and event_type='approved';
select is(public.get_makeup_approval_collision_context_v1(pg_temp.slots())->'legacyBindings','[]'::jsonb,'mismatched approved event instant cannot establish bound proof');
rollback to wrong_event_time;
savepoint wrong_event_identity;
update public.makeup_request_events set payload=jsonb_set(payload,'{makeup_request_id}',to_jsonb(pg_temp.sid(99)::text)) where request_id=pg_temp.sid(3) and event_type='approved';
select is(public.get_makeup_approval_collision_context_v1(pg_temp.slots())->'legacyBindings','[]'::jsonb,'mismatched approved event request cannot establish bound proof');
rollback to wrong_event_identity;
savepoint missing_calendar;
delete from public.academic_events where id=pg_temp.sid(101);
select is(public.get_makeup_approval_collision_context_v1(pg_temp.slots())->'legacyBindings','[]'::jsonb,'missing linked calendar cannot establish bound proof');
rollback to missing_calendar;

-- The archived receipt still identifies its original calendar rows after
-- both rows and their live request links disappear. It cannot prove a newer
-- calendar-free approval or recover a sparse lesson's approved start.
savepoint removed_archived_calendars;
update dashboard_private.notification_request_ledger set response_payload=jsonb_set(response_payload,'{request}',
 (select to_jsonb(r) from public.makeup_requests r where r.id=pg_temp.sid(3))) where request_id=pg_temp.sid(210);
delete from public.academic_events where id in(pg_temp.sid(100),pg_temp.sid(101));
update public.makeup_requests set cancel_academic_event_id=null,makeup_academic_event_id=null,makeup_academic_event_ids='[]'
 where id=pg_temp.sid(3);
update public.classes set schedule_plan=jsonb_set(schedule_plan #- '{sessions,1,startTime}',
 '{sessionSchedules,2050-10-06}','{"startTime":"19:30"}') where id=pg_temp.sid(4);
select pg_temp.check_no_approval_source('deleted historical calendars cannot be substituted with their old approval receipt');
rollback to removed_archived_calendars;
savepoint changed_original_ancestry;
update public.classes set schedule_plan=jsonb_set(schedule_plan,'{sessions,0,originalSessionId}','"unexpected-earlier-original"') where id=pg_temp.sid(4);
select is(public.get_makeup_approval_collision_context_v1(pg_temp.slots())->'legacyBindings','[]'::jsonb,'unexpected original ancestry cannot bypass conditional binding projection');
rollback to changed_original_ancestry;
savepoint malformed_original_marker;
update public.classes set schedule_plan=jsonb_set(schedule_plan,'{sessions,0,makeupAdoption}','null') where id=pg_temp.sid(4);
select is(public.get_makeup_approval_collision_context_v1(pg_temp.slots())->'legacyBindings','[]'::jsonb,'malformed marker on original row cannot bypass conditional binding projection');
rollback to malformed_original_marker;

savepoint changed_binding;
update public.classes set schedule_plan=jsonb_set(schedule_plan,'{sessions,1,makeupAdoption,originalId}','"different-original"') where id=pg_temp.sid(4);
select is(public.get_makeup_approval_collision_context_v1(pg_temp.slots())->'legacyBindings','[]'::jsonb,'changed current marker cannot reuse saved binding');
rollback to changed_binding;

savepoint forged_bound;
update public.makeup_requests set schedule_plan_before='{}'::jsonb where id=pg_temp.sid(3);
select is(public.get_makeup_approval_collision_context_v1(pg_temp.slots())->'legacyBindings','[]'::jsonb,'ownership marker alone does not grant completed self-exclusion');
rollback to forged_bound;

savepoint stale_cancel;
update public.classes set schedule_plan=jsonb_set(schedule_plan,'{extension,concurrentEdit}','true') where id=pg_temp.sid(4);
select pg_temp.actor(801);set local role authenticated;
select throws_ok($$select public.transition_makeup_request_v2(pg_temp.sid(3),'approval_canceled','{"note":"Synthetic cancel"}','completed',pg_temp.sid(220))$$,'P0001','makeup_schedule_plan_stale','cancel refuses to overwrite later class edits');
reset role;
rollback to stale_cancel;
select pg_temp.actor(801);set local role authenticated;
select lives_ok($$select public.transition_makeup_request_v2(pg_temp.sid(3),'approval_canceled','{"note":"Synthetic cancel"}','completed',pg_temp.sid(221))$$,'authorized cancellation restores actual prior pair');
reset role;
select is((select schedule_plan from public.classes where id=pg_temp.sid(4)),pg_temp.plan(),'cancel restores original generic IDs, inherited times, content and date maps');
select is((select count(*) from public.academic_events),(select calendars from before_counts),'archived approval cancellation removes only its old linked events');
rollback to archived_calendar_layout;

select pg_temp.actor(801);set local role authenticated;
select lives_ok($$select public.transition_makeup_request_v2(pg_temp.sid(3),'approval_canceled','{"note":"Synthetic cancel"}','completed',pg_temp.sid(222))$$,'authorized cancellation of a new adoption works without calendar IDs');
reset role;
set constraints all immediate;set constraints all deferred;
select is((select schedule_plan from public.classes where id=pg_temp.sid(4)),pg_temp.plan(),'new adoption cancellation restores the same original pair and contents');
select is((select count(*) from public.academic_events),(select calendars from before_counts),'new adoption and its cancellation leave the calendar intact');
select is((select count(*) from dashboard_private.notification_deliveries),(select deliveries from before_counts),'isolated approval/replay/cancel never sends provider notifications');
select * from finish();
rollback;
