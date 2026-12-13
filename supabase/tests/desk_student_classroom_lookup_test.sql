-- Savepoint only; these are fabricated records, never send a notification.
begin;
set local search_path=extensions,public;
select no_plan();
select ok(to_regprocedure('public.desk_student_classroom_lookup_v1(jsonb)') is not null,
 'a dedicated single read exists without changing the class-first API');
select ok(not has_function_privilege('anon','public.desk_student_classroom_lookup_v1(jsonb)','execute')
  and not has_function_privilege('service_role','public.desk_student_classroom_lookup_v1(jsonb)','execute'),
  'neither anonymous callers nor the device gateway can read students');
select ok(not has_table_privilege('authenticated','dashboard_private.desk_lookup_sessions','select')
  and not has_table_privilege('authenticated','dashboard_private.desk_lookup_sessions','insert')
  and not has_function_privilege('authenticated','dashboard_private.desk_class_occurrence_v1(public.classes,date,date,timestamp,text,jsonb)','execute'),
  'staff cannot supply their own scope or call the occurrence helper');
select ok(p.provolatile='s' and p.prosecdef and p.proconfig::text like '%search_path=%',
 'read function is stable and search path pinned') from pg_proc p where p.oid='public.desk_student_classroom_lookup_v1(jsonb)'::regprocedure;
select ok(exists(select from pg_class where oid='dashboard_private.desk_lookup_sessions'::regclass and relrowsecurity),
 'staff/device binding has row-level security');
create function pg_temp.d(n int) returns uuid language sql immutable as $$
 select ('de5c0000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid
$$;
create function pg_temp.day(n int) returns date language sql stable as $$
 select (statement_timestamp() at time zone 'Asia/Seoul')::date+n
$$;

-- Only synthetic fixture construction; restore the real actor and guards before every lookup.
set local session_replication_role=replica;
insert into auth.users(id,email) values (pg_temp.d(1),'desk-local@example.invalid');
insert into public.profiles(id,role,name,must_change_password) values(pg_temp.d(1),'staff','연습직원',false);
insert into auth.sessions(id,user_id) values(pg_temp.d(2),pg_temp.d(1)),(pg_temp.d(3),pg_temp.d(1));
insert into auth.refresh_tokens(instance_id,user_id,token,session_id,revoked)
  select pg_temp.d(4),pg_temp.d(1)::text,'local-desk-refresh-'||i,pg_temp.d(i),false from generate_series(2,3) i;
insert into public.classroom_catalogs(id,name,campus,subjects) values
  (pg_temp.d(10),'연습방','본관',array['수학']),(pg_temp.d(11),'당일변경방','본관',array['수학']),
  (pg_temp.d(12),'범위밖방','별관',array['수학']);
insert into public.teacher_catalogs(id,name,subjects) values (pg_temp.d(13),'연습교사',array['수학']);
insert into public.students(id,name,school,grade,status,class_ids,waitlist_class_ids) values
  (pg_temp.d(20),'연습학생','가상고','고2','재원',jsonb_build_array(pg_temp.d(50)),'[]'),
  (pg_temp.d(21),'범위밖학생','비공개고','고2','재원',jsonb_build_array(pg_temp.d(51)),'[]'),
  (pg_temp.d(22),'퇴원학생','가상고','고1','퇴원',jsonb_build_array(pg_temp.d(50)),'[]'),
  (pg_temp.d(23),'대기학생','가상고','고2','재원','[]',jsonb_build_array(pg_temp.d(50))),
  (pg_temp.d(24),'동명이인','학교가','고1','재원',jsonb_build_array(pg_temp.d(50)),'[]'),
  (pg_temp.d(25),'동명이인','학교나','고2','재원',jsonb_build_array(pg_temp.d(50)),'[]'),
  (pg_temp.d(26),'종강학생','가상고','고2','재원',jsonb_build_array(pg_temp.d(52)),'[]'),
  (pg_temp.d(27),'불일치학생','가상고','고2','재원',jsonb_build_array(pg_temp.d(50)),'[]'),
  (pg_temp.d(28),'다른관학생','가상고','고2','재원',jsonb_build_array(pg_temp.d(53)),'[]'),
  (pg_temp.d(29),'기존학생','가상고','고2','재원',jsonb_build_array(pg_temp.d(54)),'[]'),
  (pg_temp.d(30),'등록학생','가상고','고2','재원','[]','[]'),
  (pg_temp.d(31),'종료이력','가상고','고2','재원',jsonb_build_array(pg_temp.d(50)),'[]'),
  (pg_temp.d(32),'과다수업','가상고','고2','재원',(select jsonb_agg(pg_temp.d(n)) from generate_series(60,70) n),'[]');
insert into public.classes(id,name,subject,status,schedule_storage_mode,student_ids,room,schedule_plan) values
  (pg_temp.d(50),'확인수업','수학','수강','normalized',jsonb_build_array(pg_temp.d(20),pg_temp.d(22),pg_temp.d(24),pg_temp.d(25),pg_temp.d(31)),'옛교실','{}'),
  (pg_temp.d(51),'범위밖수업','수학','수강','normalized',jsonb_build_array(pg_temp.d(21)),'','{}'),
  (pg_temp.d(52),'종강수업','수학','종강','normalized',jsonb_build_array(pg_temp.d(26)),'','{}'),
  (pg_temp.d(53),'다른지점','수학','수강','normalized',jsonb_build_array(pg_temp.d(28)),'','{}'),
  (pg_temp.d(54),'기존수업','수학','수강','legacy',jsonb_build_array(pg_temp.d(29)),'옛교실',
    jsonb_build_object('sessions',jsonb_build_array(
      jsonb_build_object('date',pg_temp.day(1),'id','abc','scheduleState','active'),
      jsonb_build_object('date',pg_temp.day(2),'id','xyz','scheduleState','exception')),
      'sessionSchedules',jsonb_build_object(pg_temp.day(1)::text,jsonb_build_object(
        'classroomCatalogId',pg_temp.d(11),'teacherCatalogId',pg_temp.d(13),'startTime','18:30','endTime','20:00'))));
insert into public.classes(id,name,status,subject,student_ids)
  select pg_temp.d(n),'다수'||n,'수강','수학',jsonb_build_array(pg_temp.d(32)) from generate_series(60,70) n;
insert into public.ops_registration_enrollments(track_id,student_id,admission_batch_id,class_id,status,
  class_start_date,class_start_session_key,class_start_session,roster_active,roster_released_at,roster_release_kind,roster_release_reason)
  values(pg_temp.d(40),pg_temp.d(30),pg_temp.d(41),pg_temp.d(50),'enrolled',pg_temp.day(-1),pg_temp.day(-1)::text||':1','1회차',true,null,null,null),
        (pg_temp.d(42),pg_temp.d(31),pg_temp.d(43),pg_temp.d(50),'enrolled',pg_temp.day(-1),pg_temp.day(-1)::text||':1','1회차',false,now(),'class_close','수강종료');
insert into public.class_lesson_sessions(id,class_id,session_key,session_date,schedule_state,start_time,end_time,classroom_catalog_id,teacher_catalog_id,origin) values
  (pg_temp.d(100),pg_temp.d(50),'first',pg_temp.day(1),'active','16:00','17:00',pg_temp.d(10),pg_temp.d(13),'manual'),
  (pg_temp.d(101),pg_temp.d(50),'cancel',pg_temp.day(2),'exception','16:00','17:00',pg_temp.d(10),pg_temp.d(13),'manual'),
  (pg_temp.d(102),pg_temp.d(50),'makeup',pg_temp.day(3),'makeup','17:00','18:00',pg_temp.d(11),pg_temp.d(13),'manual'),
  (pg_temp.d(103),pg_temp.d(50),'missing',pg_temp.day(4),'tbd',null,null,null,pg_temp.d(13),'manual'),
  (pg_temp.d(104),pg_temp.d(53),'other',pg_temp.day(1),'active','15:00','16:00',pg_temp.d(12),pg_temp.d(13),'manual'),
  (pg_temp.d(105),pg_temp.d(50),'stale',pg_temp.day(5),'active','16:00','17:00',pg_temp.d(10),pg_temp.d(13),'manual'),
  (pg_temp.d(106),pg_temp.d(50),'conflict',pg_temp.day(6),'active','16:00','17:00',pg_temp.d(10),pg_temp.d(13),'manual'),
  (pg_temp.d(107),pg_temp.d(50),'conflict2',pg_temp.day(6),'active','16:00','17:00',pg_temp.d(11),pg_temp.d(13),'manual');
insert into public.makeup_requests(id,status,subject,approval_group,class_id,request_kind,cancel_date,approved_at,original_lesson_session_id)
  values(pg_temp.d(108),'completed','수학','math_high',pg_temp.d(50),'cancel_only',pg_temp.day(2),now(),pg_temp.d(101)),
    (pg_temp.d(109),'completed','수학','math_high',pg_temp.d(50),'cancel_only',pg_temp.day(5),now(),pg_temp.d(105)),
    (pg_temp.d(111),'makeup_pending','수학','math_high',pg_temp.d(50),'cancel_only',pg_temp.day(8),now(),null);
insert into dashboard_private.desk_devices(id,token_hash,muse_subject_hash,site,active,class_ids,expires_at)
  values(pg_temp.d(7),repeat('a',64),repeat('b',64),'본관',true,
    array(select pg_temp.d(n) from generate_series(50,70) n where n<>51),now()+interval '1 hour');
insert into dashboard_private.desk_lookup_sessions(staff_session_id,staff_id,device_id,active,class_ids,expires_at)
  values(pg_temp.d(2),pg_temp.d(1),pg_temp.d(7),true,array(select pg_temp.d(n) from generate_series(50,70) n),now()+interval '1 hour');
set local session_replication_role=origin;
create function pg_temp.lookup(n text,extra jsonb default '{}') returns jsonb language sql as $$
 select public.desk_student_classroom_lookup_v1(jsonb_build_object('name',n)||extra)
$$;
create function pg_temp.on_day(n int,name text default '연습학생') returns jsonb language sql as $$
 select pg_temp.lookup(name,jsonb_build_object('date',pg_temp.day(n)))#>'{classes,0}'
$$;
create function pg_temp.confirm() returns jsonb language sql immutable as $$
 select '{"outcome":"confirm"}'::jsonb
$$;
create function pg_temp.confirm_on_day(n int,name text default '연습학생') returns jsonb language sql as $$
 select pg_temp.lookup(name,jsonb_build_object('date',pg_temp.day(n)))
$$;

set local role authenticated;
select throws_ok($$select pg_temp.lookup('연습학생')$$,'42501','desk_access_denied','missing private session');
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.d(1),'session_id',pg_temp.d(3),'role','authenticated')::text,true);
select throws_ok($$select pg_temp.lookup('연습학생')$$,'42501','desk_access_denied','other session of the same staff is not an approved recipient');
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.d(1),'session_id',pg_temp.d(2),'role','authenticated')::text,true);
select throws_ok($$select pg_temp.lookup('연습학생','{"role":"staff"}')$$,'22023','desk_invalid','scope fields rejected');
select throws_ok($$select pg_temp.lookup('연습학생',jsonb_build_object('date',pg_temp.day(14)))$$,'22023','desk_invalid','14-day horizon is hard');
select throws_ok($$select pg_temp.lookup('%학생')$$,'22023','desk_invalid','no wildcard');
select is(pg_temp.lookup('연습학생','{"school":"가상고","grade":"고1"}'),jsonb_build_object(
  'outcome','matched','student',jsonb_build_object('name','연습학생','school','가상고','grade','고2','gradeMismatch',true),
  'classes',jsonb_build_array(jsonb_build_object('className','확인수업','date',pg_temp.day(1),'status','confirmed',
     'startTime','16:00','site','본관','room','연습방'))), 'first valid lesson + true grade; no other fields');
select is(pg_temp.lookup(n),'{"outcome":"confirm"}'::jsonb,n||' has no disclosing hint')
  from unnest(array['없는학생','범위밖학생','퇴원학생','대기학생','동명이인','종강학생','불일치학생','다른관학생','종료이력','과다수업']) n;
select is(pg_temp.lookup('동명이인','{"school":"학교가"}')#>>'{student,grade}','고1','exact school resolves a unique in-scope student');
select is(pg_temp.lookup('동명이인','{"grade":"고1"}'),'{"outcome":"confirm"}'::jsonb,'grade alone does not disambiguate names');
select is(pg_temp.lookup('연습학생','{"school":"다른고"}'),'{"outcome":"confirm"}'::jsonb,'wrong school does not reveal the actual school');
select is(pg_temp.lookup('등록학생')#>>'{classes,0,room}','연습방','active registration without reciprocal legacy arrays');
select is(pg_temp.on_day(2),jsonb_build_object('status','cancelled','date',pg_temp.day(2),'className','확인수업','room',null,'site',null,'startTime',null),'confirmed cancellation never returns old room or time');
select is(pg_temp.on_day(3)->>'status','makeup','makeup is distinguished');
select is(pg_temp.confirm_on_day(4),pg_temp.confirm(),'unresolved timing and unassigned site disclose no identity or class');
select is(pg_temp.on_day(5)->>'status','cancelled','current approval trumps stale active lesson');
select is(pg_temp.on_day(6),
  jsonb_build_object('status','check','date',pg_temp.day(6),'className','확인수업','room',null,'site',null,'startTime',null),
  'same-site simultaneous rooms return check without choosing a room');
select is(pg_temp.confirm_on_day(7),pg_temp.confirm(),'no day-specific proof never falls back to weekly room');
select is(pg_temp.confirm_on_day(8),pg_temp.confirm(),'standalone cancellation without a verified site reveals nothing');
select is(pg_temp.lookup('연습학생','{"className":"미확인수업"}'),'{"outcome":"confirm"}'::jsonb,'unmatched class hint stays private');
select is(pg_temp.on_day(1,'기존학생')->>'room','당일변경방','legacy dated override is resolved from current plan');
reset role;
set local session_replication_role=replica;
update public.class_lesson_sessions set classroom_catalog_id=pg_temp.d(12) where id=pg_temp.d(107);
set local session_replication_role=origin;
set local role authenticated;
select is(pg_temp.confirm_on_day(6),pg_temp.confirm(),'simultaneous rooms at both branches disclose no identifying fields (local row first)');
reset role;
set local session_replication_role=replica;
update public.class_lesson_sessions set classroom_catalog_id=
  case id when pg_temp.d(106) then pg_temp.d(12) else pg_temp.d(10) end
  where id in (pg_temp.d(106),pg_temp.d(107));
set local session_replication_role=origin;
set local role authenticated;
select is(pg_temp.confirm_on_day(6),pg_temp.confirm(),'simultaneous rooms at both branches disclose no identifying fields (other-site row first)');
select is(pg_temp.confirm_on_day(2,'기존학생'),pg_temp.confirm(),'legacy cancellation without dated room evidence reveals nothing');
reset role;
set local session_replication_role=replica;
update public.class_lesson_sessions set classroom_catalog_id=pg_temp.d(11) where id=pg_temp.d(100);
insert into public.class_lesson_sessions(id,class_id,session_key,session_date,schedule_state,start_time,end_time,classroom_catalog_id,teacher_catalog_id,origin)
  values(pg_temp.d(110),pg_temp.d(50),'today',pg_temp.day(0),'active','00:00','24:00',pg_temp.d(10),pg_temp.d(13),'manual');
set local session_replication_role=origin;
set local role authenticated;
select is(pg_temp.on_day(1)->>'room','당일변경방','re-read reflects new room without waiting for a cache window');
select is(pg_temp.lookup('연습학생')#>>'{classes,0,room}','연습방','current day beats next day');
reset role;
set local session_replication_role=replica;
update public.class_lesson_sessions set classroom_catalog_id=null where id=pg_temp.d(110);
update public.classes set room='연습방' where id=pg_temp.d(50);
set local session_replication_role=origin;
set local role authenticated;
select is(pg_temp.lookup('연습학생'),pg_temp.confirm(),'roomless today never uses stale class room or a verified room tomorrow');
reset role;
set local session_replication_role=replica;
update public.class_lesson_sessions set classroom_catalog_id=pg_temp.d(190) where id=pg_temp.d(110);
set local session_replication_role=origin;
set local role authenticated;
select is(pg_temp.lookup('연습학생'),pg_temp.confirm(),'missing dated room catalog entry never falls through');
reset role;
set local session_replication_role=replica;
update public.class_lesson_sessions set classroom_catalog_id=pg_temp.d(12) where id=pg_temp.d(110);
set local session_replication_role=origin;
set local role authenticated;
select is(pg_temp.lookup('연습학생'),pg_temp.confirm(),'other-site room never falls through to a verified room tomorrow');
reset role;
set local session_replication_role=replica;
update public.class_lesson_sessions set classroom_catalog_id=pg_temp.d(11) where id=pg_temp.d(110);
set local session_replication_role=origin;
set local role authenticated;
select is(pg_temp.lookup('연습학생')#>>'{classes,0,room}','당일변경방','same-day override is immediately visible');
reset role;
set local session_replication_role=replica;
insert into public.makeup_requests(id,status,subject,approval_group,class_id,request_kind,cancel_date,approved_at,original_lesson_session_id)
 values(pg_temp.d(112),'completed','수학','math_high',pg_temp.d(50),'cancel_only',pg_temp.day(0),now(),pg_temp.d(110));
set local session_replication_role=origin;
set local role authenticated;
select is(pg_temp.lookup('연습학생')#>>'{classes,0,status}','cancelled','same-day cancellation replaces room results immediately');
reset role;
-- On the first KST date, the student's second booking is not the class's
-- first occurrence. Non-overlapping rooms expose a wrong-but-plausible result.
set local session_replication_role=replica;
insert into public.students(id,name,school,grade,status,class_ids,waitlist_class_ids) values
  (pg_temp.d(33),'첫날학생','가상고','고2','재원','[]','[]'),
  (pg_temp.d(34),'첫날기존','가상고','고2','재원','[]','[]');
insert into public.classes(id,name,subject,status,schedule_storage_mode,student_ids,schedule_plan) values
  (pg_temp.d(55),'첫날수업','수학','수강','normalized','[]','{}'),
  (pg_temp.d(56),'첫날기존수업','수학','수강','legacy','[]',jsonb_build_object('sessions',jsonb_build_array(
    jsonb_build_object('date',pg_temp.day(0),'id','early','sessionNumber',1,'scheduleState','active',
      'startTime','00:00','endTime','23:59','classroomCatalogId',pg_temp.d(10),'teacherCatalogId',pg_temp.d(13)),
    jsonb_build_object('date',pg_temp.day(0),'id','bound','sessionNumber',2,'scheduleState','active',
      'startTime','23:59','endTime','24:00','classroomCatalogId',pg_temp.d(11),'teacherCatalogId',pg_temp.d(13)))));
insert into public.class_lesson_sessions(id,class_id,session_key,session_date,schedule_state,start_time,end_time,classroom_catalog_id,teacher_catalog_id,origin) values
  (pg_temp.d(121),pg_temp.d(55),pg_temp.day(0)::text||':1',pg_temp.day(0),'active','00:00','23:59',pg_temp.d(10),pg_temp.d(13),'manual'),
  (pg_temp.d(122),pg_temp.d(55),pg_temp.day(0)::text||':2',pg_temp.day(0),'active','23:59','24:00',pg_temp.d(11),pg_temp.d(13),'manual'),
  (pg_temp.d(123),pg_temp.d(55),pg_temp.day(1)::text||':1',pg_temp.day(1),'active','14:00','15:00',pg_temp.d(10),pg_temp.d(13),'manual');
insert into public.ops_registration_enrollments(track_id,student_id,admission_batch_id,class_id,status,
  class_start_date,class_start_session_key,class_start_lesson_session_id,class_start_session,roster_active) values
  (pg_temp.d(44),pg_temp.d(33),pg_temp.d(45),pg_temp.d(55),'enrolled',pg_temp.day(0),pg_temp.day(0)::text||':2',pg_temp.d(122),'2회차',true),
  (pg_temp.d(46),pg_temp.d(34),pg_temp.d(47),pg_temp.d(56),'enrolled',pg_temp.day(0),'legacy:bound',null,'2회차',true);
set local session_replication_role=origin;
set local role authenticated;
select is(pg_temp.lookup('첫날학생')#>>'{classes,0,room}','당일변경방','first day: normalized ID, key, class and date choose the second room');
select is(pg_temp.on_day(0,'첫날학생')->>'startTime','23:59','first day: normalized second start time');
select is(pg_temp.on_day(1,'첫날학생')->>'room','연습방','the first-day binding does not filter subsequent days');
select is(pg_temp.on_day(0,'첫날기존')->>'room','당일변경방','first day: legacy authored ID chooses the second room');
reset role;
-- The server clock is not injectable through the public RPC. Exercise the
-- private resolver at the exact handoff boundary, independent of test time.
select is(dashboard_private.desk_class_occurrence_v1(c,pg_temp.day(0),pg_temp.day(1),
    pg_temp.day(0)+time '23:59','본관',jsonb_build_object('id',pg_temp.d(121),'key',pg_temp.day(0)::text||':1')),
  jsonb_build_object('status','check','date',pg_temp.day(0),'className','첫날수업','room',null,'site',null,'startTime',null),
  'elapsed first booking plus later same-day room must not jump to tomorrow')
from public.classes c where c.id=pg_temp.d(55);
select is(dashboard_private.desk_class_occurrence_v1(c,pg_temp.day(0),pg_temp.day(1),
    pg_temp.day(0)+time '23:59','본관','{"id":null,"key":"legacy:early"}'),
  jsonb_build_object('status','check','date',pg_temp.day(0),'className','첫날기존수업','room',null,'site',null,'startTime',null),
  'legacy elapsed first booking also keeps the affected day without guessing')
from public.classes c where c.id=pg_temp.d(56);
set local session_replication_role=replica;
update public.ops_registration_enrollments set class_start_session_key=pg_temp.day(0)::text||':1' where student_id=pg_temp.d(33);
update public.ops_registration_enrollments set class_start_session_key=pg_temp.day(0)::text||':2' where student_id=pg_temp.d(34);
set local session_replication_role=origin;
set local role authenticated;
select is(pg_temp.lookup('첫날학생'),pg_temp.confirm(),'stale normalized key never discloses an identity or falls through to another room or date');
select is(pg_temp.lookup('첫날기존')#>>'{classes,0,room}','당일변경방','first day: unique legacy number chooses the second room');
reset role;
set local session_replication_role=replica;
update public.ops_registration_enrollments set class_start_lesson_session_id=null where student_id=pg_temp.d(33);
update public.classes set schedule_plan=jsonb_set(schedule_plan,'{sessions,0,sessionNumber}','2') where id=pg_temp.d(56);
set local session_replication_role=origin;
set local role authenticated;
select is(pg_temp.confirm_on_day(0,'첫날학생'),pg_temp.confirm(),'first day: missing normalized session ID is not a verified booking');
select is(pg_temp.confirm_on_day(0,'첫날기존'),pg_temp.confirm(),'first day: repeated legacy number is not a verified booking');
reset role;
set local session_replication_role=replica;
update public.ops_registration_enrollments set class_start_lesson_session_id=pg_temp.d(122),
  class_start_session_key=pg_temp.day(0)::text||':2' where student_id=pg_temp.d(33);
insert into public.makeup_requests(id,status,subject,approval_group,class_id,request_kind,cancel_date,approved_at,original_lesson_session_id)
 values(pg_temp.d(124),'completed','수학','math_high',pg_temp.d(55),'cancel_only',pg_temp.day(0),now(),pg_temp.d(122));
update public.ops_registration_enrollments set class_start_session_key='legacy:missing' where student_id=pg_temp.d(34);
set local session_replication_role=origin;
set local role authenticated;
select is(pg_temp.on_day(0,'첫날학생')->>'status','cancelled','first day: the second booking is cancelled, do not send to first room');
select is(pg_temp.confirm_on_day(0,'첫날기존'),pg_temp.confirm(),'first day: missing authored legacy ID never falls back to the class');
reset role;
-- A legacy cancel approval owns one authored occurrence, not every regular
-- booking added on that date later. Mirror the writer's row tag and date map.
set local session_replication_role=replica;
insert into public.students(id,name,school,grade,status,class_ids,waitlist_class_ids)
  values(pg_temp.d(37),'취소범위합성','합성학교','고2','재원','[]','[]');
insert into public.classes(id,name,subject,status,schedule_storage_mode,student_ids,schedule_plan)
  values(pg_temp.d(71),'취소범위합성수업','수학','수강','legacy','[]',
    jsonb_build_object('sessions',jsonb_build_array(
      jsonb_build_object('date',pg_temp.day(0),'id','legacy-cancelled-source','sessionNumber',1,
        'scheduleState','exception','state','exception','makeupRequestId',pg_temp.d(140),'makeupRequestRole','cancel',
        'startTime','00:00','endTime','23:59','classroomCatalogId',pg_temp.d(10),'teacherCatalogId',pg_temp.d(13)),
      jsonb_build_object('date',pg_temp.day(0),'id','legacy-added-sibling','sessionNumber',2,
        'scheduleState','active','startTime','23:59','endTime','24:00',
        'classroomCatalogId',pg_temp.d(11),'teacherCatalogId',pg_temp.d(13))),
      'sessionStates',jsonb_build_object(pg_temp.day(0),jsonb_build_object('state','exception'))));
insert into public.makeup_requests(id,status,subject,approval_group,class_id,request_kind,cancel_date,approved_at,original_lesson_session_id)
  values(pg_temp.d(140),'completed','수학','math_high',pg_temp.d(71),'cancel_only',pg_temp.day(0),now(),null);
insert into public.ops_registration_enrollments(track_id,student_id,admission_batch_id,class_id,status,
  class_start_date,class_start_session_key,class_start_lesson_session_id,class_start_session,roster_active)
  values(pg_temp.d(48),pg_temp.d(37),pg_temp.d(49),pg_temp.d(71),'enrolled',pg_temp.day(0),'legacy:legacy-added-sibling',null,'2회차',true);
update dashboard_private.desk_devices set class_ids=array_append(class_ids,pg_temp.d(71)) where id=pg_temp.d(7);
update dashboard_private.desk_lookup_sessions set class_ids=array_append(class_ids,pg_temp.d(71)) where staff_session_id=pg_temp.d(2);
set local session_replication_role=origin;
set local role authenticated;
select is(pg_temp.on_day(0,'취소범위합성'),jsonb_build_object(
  'className','취소범위합성수업','status','confirmed','date',pg_temp.day(0),
  'room','당일변경방','site','본관','startTime','23:59'),
  'legacy tagged first cancellation leaves the independently booked same-day sibling room intact');
reset role;

-- Without the per-occurrence tag, a legacy NULL-ID approval cannot prove
-- which of the two valid regular lessons was canceled. It is not a date-wide
-- cancellation, and it is not evidence the later booked room may be used.
set local session_replication_role=replica;
update public.classes set schedule_plan=(
  jsonb_set(schedule_plan,'{sessions,0}',
    ((schedule_plan#>'{sessions,0}')-'makeupRequestId'-'makeupRequestRole'-'state')||
      '{"scheduleState":"active"}'::jsonb)
  )-'sessionStates' where id=pg_temp.d(71);
set local session_replication_role=origin;
select is(dashboard_private.desk_class_occurrence_v1(c,pg_temp.day(0),pg_temp.day(0),
    pg_temp.day(0)+time '12:00','본관','{"id":null,"key":"legacy:legacy-added-sibling"}'),
    jsonb_build_object('className','취소범위합성수업','status','check','date',pg_temp.day(0),
      'room',null,'site',null,'startTime',null),
    'unmatched legacy approval with multiple dated lessons requires checking rather than room or cancellation')
from public.classes c where c.id=pg_temp.d(71);

-- Even after the approval can be tied to its own occurrence again, the
-- sibling's independently resolved location must not authorize another site.
set local session_replication_role=replica;
update public.classes set schedule_plan=jsonb_set(
  jsonb_set(schedule_plan,'{sessions,0}',(schedule_plan#>'{sessions,0}')||
    jsonb_build_object('scheduleState','exception','state','exception','makeupRequestId',pg_temp.d(140),'makeupRequestRole','cancel')),
  '{sessions,1,classroomCatalogId}',to_jsonb(pg_temp.d(12))) where id=pg_temp.d(71);
set local session_replication_role=origin;
set local role authenticated;
select is(pg_temp.confirm_on_day(0,'취소범위합성'),pg_temp.confirm(),
  'tagged legacy cancellation never discloses the other-site sibling, class, or student');
reset role;

-- A second marker for the same approval is not harmless just because the
-- duplicate is still labeled active. Its authored and default rooms are not
-- usable site evidence, and the legitimate exception cannot bind the request.
set local session_replication_role=replica;
update public.classes set room='연습방',schedule_plan=jsonb_set(schedule_plan,'{sessions,1}',
  (schedule_plan#>'{sessions,1}')||jsonb_build_object(
    'classroomCatalogId',pg_temp.d(11),'makeupRequestId',pg_temp.d(140),'makeupRequestRole','cancel'))
  where id=pg_temp.d(71);
set local session_replication_role=origin;
set local role authenticated;
select is(pg_temp.confirm_on_day(0,'취소범위합성'),pg_temp.confirm(),
  'active duplicate legacy cancellation marker never exposes the booked student, class, or authored room');
reset role;

-- Another untagged booking is not the malformed row, but the conflicting
-- markers leave the approval ambiguous. Keep only its safe check result.
set local session_replication_role=replica;
update public.classes set schedule_plan=jsonb_set(schedule_plan,'{sessions}',(schedule_plan->'sessions')||
  jsonb_build_array(jsonb_build_object('date',pg_temp.day(0),'id','legacy-untagged-booking','sessionNumber',3,
    'scheduleState','active','startTime','22:59','endTime','23:59',
    'classroomCatalogId',pg_temp.d(10),'teacherCatalogId',pg_temp.d(13))))
  where id=pg_temp.d(71);
set local session_replication_role=origin;
select is(dashboard_private.desk_class_occurrence_v1(c,pg_temp.day(0),pg_temp.day(0),
    pg_temp.day(0)+time '12:00','본관','{"id":null,"key":"legacy:legacy-untagged-booking"}'),
    jsonb_build_object('className','취소범위합성수업','status','check','date',pg_temp.day(0),
      'room',null,'site',null,'startTime',null),
    'duplicate legacy cancellation markers keep an untagged same-day booking unresolved with no room or time')
from public.classes c where c.id=pg_temp.d(71);

-- A textified number is not an authored cancellation identity. Restore
-- the sibling's own room before testing the exact canonical synthetic key.
set local session_replication_role=replica;
update public.classes set schedule_plan=jsonb_set(
  jsonb_set(schedule_plan,'{sessions,0}',((schedule_plan#>'{sessions,0}')-'sessionKey')||'{"id":13456}'::jsonb),
  '{sessions,1}',((schedule_plan#>'{sessions,1}')-'makeupRequestId')-'makeupRequestRole')
  where id=pg_temp.d(71);
set local session_replication_role=origin;
set local role authenticated;
select is(pg_temp.on_day(0,'취소범위합성'),jsonb_build_object(
  'className','취소범위합성수업','status','check','date',pg_temp.day(0),
  'room',null,'site',null,'startTime',null),
  'a numeric legacy id cannot turn an exception tag into proof of which lesson was cancelled');
reset role;
set local session_replication_role=replica;
update public.classes set schedule_plan=jsonb_set(schedule_plan,'{sessions,0}',
  ((schedule_plan#>'{sessions,0}')-'makeupRequestRole')||jsonb_build_object(
    'id','makeup-cancel:'||pg_temp.d(140),'sessionKey','makeup-cancel:'||pg_temp.d(140)))
  where id=pg_temp.d(71);
set local session_replication_role=origin;
set local role authenticated;
select is(pg_temp.on_day(0,'취소범위합성'),jsonb_build_object(
  'className','취소범위합성수업','status','confirmed','date',pg_temp.day(0),
  'room','당일변경방','site','본관','startTime','23:59'),
  'a uniquely bound canonical synthetic cancellation key leaves a separate booked room visible');
reset role;

-- A normalized UUID cancellation removes only its one dated occurrence from
-- the active same-time tie. Another simultaneous active site still blocks.
set local session_replication_role=replica;
insert into public.students(id,name,school,grade,status,class_ids,waitlist_class_ids)
  values(pg_temp.d(38),'동시수업합성','합성학교','고2','재원',jsonb_build_array(pg_temp.d(72)),'[]');
insert into public.classes(id,name,subject,status,schedule_storage_mode,student_ids,schedule_plan)
  values(pg_temp.d(72),'동시수업합성수업','수학','수강','normalized',jsonb_build_array(pg_temp.d(38)),'{}');
insert into public.class_lesson_sessions(id,class_id,session_key,session_date,schedule_state,start_time,end_time,classroom_catalog_id,teacher_catalog_id,origin)
  values (pg_temp.d(141),pg_temp.d(72),'cancelled-at-same-time',pg_temp.day(1),'active','16:00','17:00',pg_temp.d(10),pg_temp.d(13),'manual'),
         (pg_temp.d(142),pg_temp.d(72),'active-at-same-time',pg_temp.day(1),'active','16:00','17:00',pg_temp.d(11),pg_temp.d(13),'manual');
insert into public.makeup_requests(id,status,subject,approval_group,class_id,request_kind,cancel_date,approved_at,original_lesson_session_id)
  values(pg_temp.d(144),'completed','수학','math_high',pg_temp.d(72),'cancel_only',pg_temp.day(1),now(),pg_temp.d(141));
update dashboard_private.desk_devices set class_ids=array_append(class_ids,pg_temp.d(72)) where id=pg_temp.d(7);
update dashboard_private.desk_lookup_sessions set class_ids=array_append(class_ids,pg_temp.d(72)) where staff_session_id=pg_temp.d(2);
set local session_replication_role=origin;
set local role authenticated;
select is(pg_temp.on_day(1,'동시수업합성'),jsonb_build_object(
  'className','동시수업합성수업','status','confirmed','date',pg_temp.day(1),
  'room','당일변경방','site','본관','startTime','16:00'),
  'same-time canceled normalized UUID does not suppress the distinct live classroom');
reset role;
set local session_replication_role=replica;
update public.class_lesson_sessions set classroom_catalog_id=pg_temp.d(12) where id=pg_temp.d(141);
set local session_replication_role=origin;
set local role authenticated;
select is(pg_temp.on_day(1,'동시수업합성'),jsonb_build_object(
  'className','동시수업합성수업','status','confirmed','date',pg_temp.day(1),
  'room','당일변경방','site','본관','startTime','16:00'),
  'sole other-site canceled UUID neither suppresses the allowed room nor exposes the canceled site');
reset role;
set local session_replication_role=replica;
insert into public.class_lesson_sessions(id,class_id,session_key,session_date,schedule_state,start_time,end_time,classroom_catalog_id,teacher_catalog_id,origin)
  values(pg_temp.d(143),pg_temp.d(72),'other-site-at-same-time',pg_temp.day(1),'active','16:00','17:00',pg_temp.d(12),pg_temp.d(13),'manual');
set local session_replication_role=origin;
set local role authenticated;
select is(pg_temp.confirm_on_day(1,'동시수업합성'),pg_temp.confirm(),
  'live same-time tie spanning sites still discloses no class, student, or room after a cancellation');
reset role;

-- Descending source order; no time-sensitive expectation about a current row.
create function pg_temp.busy(d int,n int) returns jsonb language sql stable as $$
 select jsonb_agg(jsonb_build_object('date',pg_temp.day(d),'id','busy-'||d||'-'||i,'scheduleState','active',
   'teacherCatalogId',pg_temp.d(13),'classroomCatalogId',pg_temp.d(10),
   'startTime',to_char(time '00:00'+i*interval '10 minutes','HH24:MI'),
   'endTime',to_char(time '00:00'+(i+1)*interval '10 minutes','HH24:MI')) order by i desc)
 from generate_series(0,n-1) i
$$;
set local session_replication_role=replica;
update public.classes set schedule_plan=jsonb_build_object('sessions',pg_temp.busy(1,56)||
  (select jsonb_agg(jsonb_build_object('date',pg_temp.day(-i),'id','past-'||i)) from generate_series(1,2444) i))
  where id=pg_temp.d(54);
update public.classes set schedule_plan=jsonb_build_object('sessions',pg_temp.busy(1,57)||(schedule_plan->'sessions'))
  where id=pg_temp.d(56);
update public.ops_registration_enrollments set class_start_session_key='legacy:bound' where student_id=pg_temp.d(34);
-- Cancel the elapsed first row only; the later same-day room remains live.
update public.makeup_requests set original_lesson_session_id=pg_temp.d(121) where id=pg_temp.d(124);
set local session_replication_role=origin;
select is(dashboard_private.desk_class_occurrence_v1(c,pg_temp.day(0),pg_temp.day(1),
    pg_temp.day(0)+time '23:59','본관',jsonb_build_object('id',pg_temp.d(121),'key',pg_temp.day(0)::text||':1'))->>'status',
  'cancelled','authoritative cancellation wins even after the first room elapsed with another slot')
from public.classes c where c.id=pg_temp.d(55);
select is(dashboard_private.desk_class_occurrence_v1(c,pg_temp.day(0),pg_temp.day(0),
    pg_temp.day(0)+time '23:59','본관',jsonb_build_object('id',pg_temp.d(122),'key',pg_temp.day(0)::text||':2')),
    jsonb_build_object('className','첫날수업','status','confirmed','date',pg_temp.day(0),
      'room','당일변경방','site','본관','startTime','23:59'),
    'normalized UUID cancellation is still exact and does not cancel the separately booked sibling')
from public.classes c where c.id=pg_temp.d(55);
set local role authenticated;
select is(pg_temp.lookup('기존학생')#>>'{classes,0,startTime}','00:00',
  '2500 legacy records with 56 in range: resolve the full window, not the first physical row');
select is(pg_temp.lookup('첫날기존')#>>'{classes,0,room}','당일변경방',
  'later overflow cannot hide the earlier authored first-day booking');
select is(pg_temp.confirm_on_day(1,'첫날기존'),pg_temp.confirm(),'57 rows in a requested day: do not guess any room, branch or identity');
reset role;
set local session_replication_role=replica;
update public.classes set schedule_plan=jsonb_build_object('sessions',pg_temp.busy(2,1)||pg_temp.busy(1,57)) where id=pg_temp.d(54);
set local session_replication_role=origin;
set local role authenticated;
select is(pg_temp.lookup('기존학생'),pg_temp.confirm(),'overflow cannot skip to a later day or prove an identity');
reset role;
set local session_replication_role=replica;
insert into public.makeup_requests(id,status,subject,approval_group,class_id,request_kind,cancel_date,approved_at)
 values(pg_temp.d(126),'completed','수학','math_high',pg_temp.d(54),'cancel_only',pg_temp.day(1),now());
set local session_replication_role=origin;
set local role authenticated;
select is(pg_temp.confirm_on_day(1,'기존학생'),pg_temp.confirm(),'approved null-ID cancellation does not prove whole-day scope for 57 active legacy lessons');
reset role;
set local session_replication_role=replica;
-- Keep only the snake-case state on one row. Both aliases are found in old
-- data, so defaulting an unrecognized or absent camel-case field to active
-- cannot establish that there are no separate makeups.
update public.classes set schedule_plan=jsonb_set(schedule_plan,'{sessions,57}',
  (schedule_plan#>'{sessions,57}')-'scheduleState'||'{"schedule_state":"makeup"}'::jsonb)
  where id=pg_temp.d(54);
set local session_replication_role=origin;
set local role authenticated;
select is(pg_temp.confirm_on_day(1,'기존학생'),pg_temp.confirm(),'snake-case makeup is not silently counted as a cancelled regular lesson');
reset role;
set local session_replication_role=replica;
update public.classes set schedule_plan=jsonb_set(schedule_plan,'{sessions,57,schedule_state}','"unrecognized"')
  where id=pg_temp.d(54);
set local session_replication_role=origin;
set local role authenticated;
select is(pg_temp.confirm_on_day(1,'기존학생'),pg_temp.confirm(),'unknown legacy state and null-ID request cannot certify an overflowing day');
reset role;
set local session_replication_role=replica;
-- The canonical date marker mirrors the single-occurrence legacy approval.
-- It still cannot account for active siblings added since the approval.
update public.classes set schedule_plan=
  jsonb_set(
    jsonb_set(schedule_plan,'{sessions,57}',
      ((schedule_plan#>'{sessions,57}')-'schedule_state')||jsonb_build_object(
        'state','exception','scheduleState','exception','makeupRequestId',pg_temp.d(126),'makeupRequestRole','cancel')),
    '{sessionStates}',jsonb_build_object(pg_temp.day(1),jsonb_build_object('state','exception')))
  where id=pg_temp.d(54);
set local session_replication_role=origin;
set local role authenticated;
select is(pg_temp.lookup('기존학생'),pg_temp.confirm(),'a legacy request-tagged exception plus date map proves no blanket cancellation of siblings');
reset role;
set local session_replication_role=replica;
update public.classes set schedule_plan=jsonb_set(schedule_plan,'{sessions,57,scheduleState}','"makeup"') where id=pg_temp.d(54);
set local session_replication_role=origin;
set local role authenticated;
select is(pg_temp.lookup('기존학생'),pg_temp.confirm(),'a possible makeup outside any truncated prefix prevents a blanket cancellation');
reset role;
-- Rejected plans are not absence of a scheduled occurrence. Keep today's
-- uncertainty even if an approved later-date cancellation has no matching row.
set local session_replication_role=replica;
insert into public.students(id,name,school,grade,status,class_ids,waitlist_class_ids) values
  (pg_temp.d(35),'혼합일정','가상고','고2','재원',jsonb_build_array(pg_temp.d(57),pg_temp.d(59)),'[]'),
  (pg_temp.d(36),'날짜오류','가상고','고2','재원',jsonb_build_array(pg_temp.d(58)),'[]');
insert into public.classes(id,name,subject,status,schedule_storage_mode,student_ids,schedule_plan) values
  (pg_temp.d(57),'상한초과수업','수학','수강','legacy',jsonb_build_array(pg_temp.d(35)),
    jsonb_build_object('sessions',
      jsonb_build_array(jsonb_build_object('date',pg_temp.day(0),'id','oversized-today','scheduleState','active',
        'startTime','00:00','endTime','24:00','classroomCatalogId',pg_temp.d(10),'teacherCatalogId',pg_temp.d(13)))
      ||(select jsonb_agg(jsonb_build_object('date',pg_temp.day(-i),'id','oversized-past-'||i)) from generate_series(1,2500) i))),
  (pg_temp.d(58),'날짜오류수업','수학','수강','shadow',jsonb_build_array(pg_temp.d(36)),
    jsonb_build_object('sessions',jsonb_build_array(
      jsonb_build_object('date',pg_temp.day(0),'id','shadow-today','scheduleState','active',
        'startTime','00:00','endTime','24:00','classroomCatalogId',pg_temp.d(10),'teacherCatalogId',pg_temp.d(13)),
      jsonb_build_object('date','2050-02-29','id','invalid-calendar-date','scheduleState','active')))),
  (pg_temp.d(59),'확정당일수업','수학','수강','normalized',jsonb_build_array(pg_temp.d(35)),
    '{"sessions":[{"date":"invalid legacy metadata ignored"}]}');
insert into public.class_lesson_sessions(id,class_id,session_key,session_date,schedule_state,start_time,end_time,classroom_catalog_id,teacher_catalog_id,origin)
  values(pg_temp.d(127),pg_temp.d(59),'today-certain',pg_temp.day(0),'active','00:00','24:00',pg_temp.d(11),pg_temp.d(13),'manual');
insert into public.makeup_requests(id,status,subject,approval_group,class_id,request_kind,cancel_date,approved_at)
  values(pg_temp.d(128),'completed','수학','math_high',pg_temp.d(57),'cancel_only',pg_temp.day(1),now()),
        (pg_temp.d(129),'completed','수학','math_high',pg_temp.d(58),'cancel_only',pg_temp.day(1),now()),
        (pg_temp.d(130),'completed','수학','math_high',pg_temp.d(59),'cancel_only',pg_temp.day(1),now());
set local session_replication_role=origin;
set local role authenticated;
select is(pg_temp.lookup('혼합일정','{"className":"상한초과수업"}'),pg_temp.confirm(),
  '2501-row legacy plan: unsupported scope cannot expose the student, nor substitute tomorrow cancellation');
select is(pg_temp.lookup('날짜오류'),pg_temp.confirm(),'impossible date in shadow plan cannot confirm branch or expose student');
select is(pg_temp.confirm_on_day(1,'날짜오류'),pg_temp.confirm(),'a date filter cannot promote cancellation from a rejected plan');
select is(pg_temp.lookup('혼합일정')->'classes', jsonb_build_array(
    jsonb_build_object('className','확정당일수업','status','confirmed','date',pg_temp.day(0),
      'site','본관','room','당일변경방','startTime','00:00')),
  'verified same-day class remains, the unknown sibling disappears without a count or placeholder');
select is(pg_temp.lookup('혼합일정',jsonb_build_object('date',pg_temp.day(1),'className','확정당일수업')),pg_temp.confirm(),
  'even a normalized class cannot use an orphan cancellation as branch proof');
reset role;
set local session_replication_role=replica;
update public.classes set schedule_plan='{"sessions":{"date":"corrupt"}}' where id=pg_temp.d(58);
set local session_replication_role=origin;
set local role authenticated;
select is(pg_temp.lookup('날짜오류'),pg_temp.confirm(),'malformed sessions object cannot prove a branch');
reset role;
set local session_replication_role=replica;
update public.classes set schedule_plan=jsonb_build_object('session_list',pg_temp.busy(0,1)) where id=pg_temp.d(58);
set local session_replication_role=origin;
set local role authenticated;
select is(pg_temp.lookup('날짜오류'),pg_temp.confirm(),'unsupported alternate lesson list cannot prove a branch');
reset role;
set local session_replication_role=replica;
update public.classes set schedule_plan=jsonb_build_object('sessions',pg_temp.busy(0,1),
  'session_list','[{"date":"invalid ignored alternate"}]'::jsonb)
  where id=pg_temp.d(58);
update public.classes set schedule_plan=jsonb_set(schedule_plan,'{sessions,0,endTime}','"24:00"')
  where id=pg_temp.d(58);
set local session_replication_role=origin;
set local role authenticated;
select is(pg_temp.lookup('날짜오류')#>>'{classes,0,room}','연습방',
  'present canonical sessions remain the authority when an alternate field also exists');
reset role;
set local session_replication_role=replica;
-- A matching weekly/default room is not a verified dated branch.
update public.classes set room='연습방',teacher='연습교사',schedule=substr('일월화수목금토',extract(dow from pg_temp.day(2))::int+1,1)||' 16:00 - 17:00',
  schedule_plan=jsonb_build_object('sessions',jsonb_build_array(
      jsonb_build_object('date',pg_temp.day(2),'id','no-dated-room','scheduleState','active','startTime','16:00','endTime','17:00','teacherCatalogId',pg_temp.d(13))))
  where id=pg_temp.d(58);
set local session_replication_role=origin;
set local role authenticated;
select is(pg_temp.confirm_on_day(2,'날짜오류'),pg_temp.confirm(),'legacy weekly/default room cannot attest a dated branch');
reset role;
set local session_replication_role=replica;
update public.classes set schedule_plan='{"sessions":[]}' where id=pg_temp.d(58);
set local session_replication_role=origin;
set local role authenticated;
select is(pg_temp.lookup('날짜오류'),pg_temp.confirm(),'empty dated evidence cannot certify a branch from a bare weekly cancellation');
reset role;
set local session_replication_role=replica;
update public.classes set schedule_plan='{}' where id=pg_temp.d(58);
set local session_replication_role=origin;
set local role authenticated;
select is(pg_temp.lookup('날짜오류'),pg_temp.confirm(),'absent dated evidence cannot certify a branch from a bare weekly cancellation');
reset role;
set local session_replication_role=replica;
update public.classes set schedule_plan=null where id=pg_temp.d(58);
set local session_replication_role=origin;
set local role authenticated;
select is(pg_temp.lookup('날짜오류'),pg_temp.confirm(),'SQL null dated evidence cannot certify a branch from a bare weekly cancellation');
reset role;
update dashboard_private.desk_lookup_sessions set class_ids=array[pg_temp.d(51)] where staff_session_id=pg_temp.d(2);
set local role authenticated;
select throws_ok($$select pg_temp.lookup('연습학생')$$,'42501','desk_access_denied','no intersection is not all classes');
reset role;
update dashboard_private.desk_lookup_sessions set class_ids=array[pg_temp.d(50)] where staff_session_id=pg_temp.d(2);
set local role authenticated;
select is(pg_temp.lookup('기존학생'),'{"outcome":"confirm"}'::jsonb,'employee restriction narrows a wider device');
reset role;
update dashboard_private.desk_devices set active=false where id=pg_temp.d(7);
set local role authenticated;
select throws_ok($$select pg_temp.lookup('연습학생')$$,'42501','desk_access_denied','revocation takes effect now');
reset role;
update dashboard_private.desk_devices set active=true where id=pg_temp.d(7);
update dashboard_private.desk_lookup_sessions set expires_at=now()-interval '1 minute' where staff_session_id=pg_temp.d(2);
set local role authenticated;
select throws_ok($$select pg_temp.lookup('연습학생')$$,'42501','desk_access_denied','expired pairing denied');
reset role;
update dashboard_private.desk_lookup_sessions set expires_at=now()+interval '10 minutes' where staff_session_id=pg_temp.d(2);
set local session_replication_role=replica;
update public.profiles set must_change_password=true where id=pg_temp.d(1);
set local session_replication_role=origin;
set local role authenticated;
select throws_ok($$select pg_temp.lookup('연습학생')$$,'42501','desk_access_denied','pending password change blocks the private desk');
reset role;
set local session_replication_role=replica;
update public.profiles set must_change_password=false, role='admin' where id=pg_temp.d(1);
set local session_replication_role=origin;
set local role authenticated;
select throws_ok($$select pg_temp.lookup('연습학생')$$,'42501','desk_access_denied','administrator credentials are not used to impersonate Muse');
reset role;
set local session_replication_role=replica;
update public.profiles set role='teacher' where id=pg_temp.d(1);
set local session_replication_role=origin;
set local role authenticated;
select throws_ok($$select pg_temp.lookup('연습학생')$$,'42501','desk_access_denied','teacher role cannot inherit the private desk');
reset role;
set local session_replication_role=replica;
update public.profiles set role='staff' where id=pg_temp.d(1);
update auth.refresh_tokens set revoked=true where session_id=pg_temp.d(2);
set local session_replication_role=origin;
set local role authenticated;
select throws_ok($$select pg_temp.lookup('연습학생')$$,'42501','desk_access_denied','logged-out staff credential denied even with binding');
select * from finish();
rollback;
