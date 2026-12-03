begin;
set local track_functions='all';
select no_plan();
create function pg_temp.lid(i int) returns uuid language sql immutable as $$
 select ('aadd0000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid
$$;
insert into auth.users(id,instance_id,aud,role,email)
 values(pg_temp.lid(991),'00000000-0000-0000-0000-000000000000','authenticated','authenticated','legacy-list@test.invalid');
insert into public.profiles(id,role,name) values(pg_temp.lid(991),'admin','directory admin')
 on conflict(id) do update set role='admin';
insert into public.teacher_catalogs(id,name,subjects) values(pg_temp.lid(90),'Legacy directory teacher',array['영어']);
insert into public.classroom_catalogs(id,name,subjects) values(pg_temp.lid(91),'Legacy directory room',array['영어']);
insert into public.classes(id,name,subject,status,teacher,room,schedule,schedule_storage_mode) values
 (pg_temp.lid(4),'closed','영어','수강','Legacy directory teacher','Legacy directory room','목 12:00-13:00','legacy');
select set_config('request.jwt.claim.sub',pg_temp.lid(991)::text,true);
set local role authenticated;
select public.close_class_atomic_v1(pg_temp.lid(4),pg_temp.lid(993)) is not null;
reset role;
insert into public.classes(id,name,subject,status,teacher,room,schedule,schedule_storage_mode) values
 (pg_temp.lid(1),'same name','영어','수강','Legacy directory teacher','Legacy directory room','월 09:00-10:00','legacy'),
 (pg_temp.lid(2),'same name','영어','개강 준비','Legacy directory teacher','Legacy directory room','화 08:00-09:00','legacy'),
 (pg_temp.lid(3),'published preparing','영어','개강 준비','Legacy directory teacher','Legacy directory room','수 11:00-12:00','legacy'),
 (pg_temp.lid(5),'unresolved','영어','수강','Missing fixture teacher','Legacy directory room','금 10:00-11:00','legacy'),
 (pg_temp.lid(6),'normalized','영어','수강','Legacy directory teacher','Legacy directory room','토 11:00-12:00','normalized');
insert into dashboard_private.timetable_plan_transfers(request_key,actor_id,selected_mapping)
 values('fixture-published',pg_temp.lid(991),jsonb_build_array(jsonb_build_object('targetClassId',pg_temp.lid(3))));
select set_config('app.class_schedule_mutation','release2-rpc',true);
insert into public.class_schedule_slots(id,class_id,weekday,start_time,end_time,teacher_catalog_id,teacher_name,classroom_catalog_id,classroom_name,sort_order)
 values(pg_temp.lid(92),pg_temp.lid(6),6,'11:00','12:00',pg_temp.lid(90),'Legacy directory teacher',pg_temp.lid(91),'Legacy directory room',1);
-- Unrelated, nonmatching pages must not expand timetable work.
insert into public.classes(id,name,subject,status)
 select pg_temp.lid(i),'zz directory fixture '||i,'영어','개강 준비' from generate_series(10,35) i;
insert into dashboard_private.agent_credentials(label,created_by,token_hash,scopes,class_ids,expires_at)
 values('directory fixture',pg_temp.lid(991),repeat('c',64),array['classes:read'],
 array(select id from public.classes where id between pg_temp.lid(1) and pg_temp.lid(35) and id<>pg_temp.lid(34)),now()+interval '1 day');

-- Exact oracle from the *old* whole-school producer and original DTO builder.
create temp table expected as
 with original_reference as materialized (select dashboard_private.read_timetable_weekly_reference_v1() as ref)
 select c.id,c.name,c.status,dashboard_private.agent_class_json_v1(c,r.ref) as value
 from public.classes c cross join original_reference r
 where c.id=any((select class_ids from dashboard_private.agent_credentials where label='directory fixture')::uuid[]);
grant select on expected to service_role;
create function pg_temp.get_classes(i jsonb) returns jsonb language sql as $$
 select public.agent_api_v1(repeat('c',64),'classes',i)->'data'
$$;
create function pg_temp.expected_page(i jsonb) returns jsonb language sql as $$
 with filtered as (select e.* from expected e
 where (i->>'search' is null or strpos(lower(name),lower(i->>'search'))>0)
   and (i->>'status' is null or status=i->>'status'))
 select jsonb_build_object('total',(select count(*) from filtered),
    'page',coalesce((i->>'page')::int,1),'pageSize',20,'items',coalesce(
     (select jsonb_agg(value order by name,id) from
       (select * from filtered order by name,id limit 20 offset ((coalesce((i->>'page')::int,1)-1)*20)) x),'[]'))
$$;
select ok(jsonb_array_length((select value->'weeklySlots' from expected where id=pg_temp.lid(1)))>0,'legacy active schedule fixture is nonempty');
select ok(jsonb_array_length((select value->'weeklySlots' from expected where id=pg_temp.lid(6)))>0,'normalized fixture is nonempty');
select is((select value->>'weeklyScheduleComplete' from expected where id=pg_temp.lid(5)),'false','unresolved schedule fixture is meaningful');
select is((select jsonb_array_length(value->'weeklySlots') from expected where id=pg_temp.lid(2)),0,'unpublished preparing class excluded by original semantics');
select ok((select jsonb_array_length(value->'weeklySlots') from expected where id=pg_temp.lid(3))>0,'published preparing class included by original semantics');
create temp table reference_calls_before as select coalesce((select calls from pg_stat_xact_user_functions
 where funcid='dashboard_private.read_timetable_weekly_reference_v1()'::regprocedure),0)::bigint as calls;
set local role service_role;
select is(pg_temp.get_classes(v),pg_temp.expected_page(v),'exact legacy page: '||v::text)
 from (values ('{}'::jsonb),('{"page":2}'),('{"page":10000}'),('{"search":"Same","status":"수강"}'),('{"search":"missing"}')) cases(v);
select is(public.agent_api_v1(repeat('c',64),'class',jsonb_build_object('classId',id))->'data',value,
 'single scoped class exactly matches the original DTO including version and completeness: '||name)
 from expected where id<=pg_temp.lid(6);
select throws_ok($q$select public.agent_api_v1(repeat('c',64),'class',jsonb_build_object('classId',pg_temp.lid(34)))$q$,
 'P0002','agent_not_found','individual out-of-grant lookup unchanged');
reset role;
select is(coalesce((select calls from pg_stat_xact_user_functions
 where funcid='dashboard_private.read_timetable_weekly_reference_v1()'::regprocedure),0)::bigint,
 (select calls from reference_calls_before),'legacy list and individual reads never call the whole-school weekly reference');
select ok((select calls>0 from reference_calls_before),'runtime counter actually observed the old whole-school producer in the oracle');
select ok(not has_function_privilege('anon','dashboard_private.agent_class_read_json_v1(public.classes)','execute')
 and not has_function_privilege('authenticated','dashboard_private.agent_class_read_json_v1(public.classes)','execute')
 and not has_function_privilege('service_role','dashboard_private.agent_class_read_json_v1(public.classes)','execute'),'no direct helper grants');
select * from finish();
rollback;
