begin;
set local role postgres;
set local search_path=public,extensions;
create extension if not exists pgtap with schema extensions;
select plan(15);

create function pg_temp.id(n integer) returns uuid language sql immutable as $$
select ('af590000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;
insert into auth.users(id,instance_id,aud,role,email)
values(pg_temp.id(1),'00000000-0000-0000-0000-000000000000','authenticated','authenticated','roster-fixture@example.invalid');
insert into public.profiles(id,role,name) values(pg_temp.id(1),'admin','Synthetic roster admin') on conflict(id) do update set role='admin';

insert into public.students(id,name,grade,school,contact,parent_contact)
select pg_temp.id(n),'Synthetic student '||n,'중3',null,'PRIVATE_CONTACT','PRIVATE_PARENT'
from generate_series(100,122)n;
insert into public.classes(id,name,subject,status,schedule_storage_mode,student_ids,waitlist_ids)
values(pg_temp.id(2),'Target class','영어','수강','legacy',(select jsonb_agg(pg_temp.id(n)) from generate_series(100,120)n),jsonb_build_array(pg_temp.id(121))),
(pg_temp.id(3),'Other class','영어','수강','legacy',jsonb_build_array(pg_temp.id(122)),'[]');
create temp table fx(k text primary key,v jsonb);
grant all on fx to authenticated,service_role;
create function pg_temp.call_rpc(kname text, c uuid, p int default 1, a uuid default null) returns jsonb
language sql as $$
 select public.agent_api_v1(encode(sha256(convert_to(v->>'token','UTF8')),'hex'),'students',
 jsonb_strip_nulls(jsonb_build_object('classId',c,'page',p,'after',a))) from fx where k=kname
$$;
select set_config('request.jwt.claim.sub',pg_temp.id(1)::text,true) is not null;
set local role authenticated;
select throws_ok($q$select public.create_agent_credential_v2('All blocked',array['students:read'],'{}',now()+interval '1 day',true)$q$,
 '22023','agent_invalid','roster permission cannot issue with all-class access');
insert into fx values('roster',public.create_agent_credential_v2('Roster',array['classes:read','students:read'],array[pg_temp.id(2)],now()+interval '1 day',false));
insert into fx values('unlimited',public.create_agent_credential_v2('Unlimited roster',array['classes:read','students:read'],array[pg_temp.id(2)],'infinity',false));
select ok((select v->'expiresAt'='null'::jsonb from fx where k='unlimited'),'integrated unlimited roster key reports no expiry');
insert into fx values('old',public.create_agent_credential_v2('Old',array['classes:read'],array[pg_temp.id(2)],now()+interval '1 day',false));
select throws_ok($q$select pg_temp.call_rpc('roster',pg_temp.id(2))$q$,'42501',null,'authenticated cannot execute raw business gateway');
reset role;
set local role service_role;
select is(jsonb_array_length(pg_temp.call_rpc('unlimited',pg_temp.id(2))#>'{data,items}'),20,'integrated unlimited roster key obeys the same page policy');
select is(pg_temp.call_rpc('old',pg_temp.id(2))#>>'{error,code}','agent_scope_forbidden','legacy key without scope denied');
select is(pg_temp.call_rpc('roster',pg_temp.id(3))#>>'{error,code}','agent_scope_forbidden','another class denied even with roster scope');
select is(pg_temp.call_rpc('roster',pg_temp.id(2),101)#>>'{error,code}','agent_invalid','RPC enforces page ceiling');
select is(pg_temp.call_rpc('roster',pg_temp.id(2),2,pg_temp.id(122))#>>'{error,code}','agent_invalid','cursor from another class fails');
insert into fx values('p1',pg_temp.call_rpc('roster',pg_temp.id(2)));
select is((select jsonb_array_length(v#>'{data,items}') from fx where k='p1'),20,'first page bounded at twenty');
select is((select v#>>'{data,nextCursor}' from fx where k='p1'),pg_temp.id(119)::text,'cursor is last returned student');
insert into fx select 'p2',pg_temp.call_rpc('roster',pg_temp.id(2),2,(v#>>'{data,nextCursor}')::uuid) from fx where k='p1';
select is((select jsonb_array_length(v#>'{data,items}') from fx where k='p2'),1,'second page excludes waiting and out-of-class students');
select is((select v#>>'{data,items,0,studentId}' from fx where k='p2'),pg_temp.id(120)::text,'second page no repeats');
select is((select array_agg(x order by x) from fx cross join lateral jsonb_object_keys(v#>'{data,items,0}') x where k='p1'),
 array['class','grade','name','registrationStatus','school','studentId']::text[],'only six promised fields');
reset role;
update dashboard_private.agent_credentials set rate_count=60,rate_window=date_trunc('minute',clock_timestamp()) where id=(select (v->>'id')::uuid from fx where k='roster');
set local role service_role;
select is(pg_temp.call_rpc('roster',pg_temp.id(2))#>>'{error,code}','agent_rate_limited','existing shared cap applies');
reset role;
update dashboard_private.agent_credentials set revoked_at=now() where id=(select (v->>'id')::uuid from fx where k='roster');
set local role service_role;
select throws_ok($q$select pg_temp.call_rpc('roster',pg_temp.id(2))$q$,'28000','agent_unauthorized','revoked key denied');
reset role;
select * from finish();
rollback;
