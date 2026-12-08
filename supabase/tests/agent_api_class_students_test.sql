begin;
-- Synthetic roster and operating states only. No deployed grant, student,
-- credential or secret is consulted; all writes roll back.
set local role postgres;
set local search_path=extensions,public;
create extension if not exists pgtap with schema extensions;
grant usage on schema extensions to authenticated,service_role;
grant execute on all functions in schema extensions to authenticated,service_role;
select plan(72);

create function pg_temp.fxid(n integer) returns uuid language sql immutable as $$
  select ('daf50000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid
$$;

insert into auth.users(id,instance_id,aud,role,email) values
  (pg_temp.fxid(900),'00000000-0000-0000-0000-000000000000','authenticated','authenticated','textbook-dynamic@example.invalid');
insert into public.profiles(id,role,name) values
  (pg_temp.fxid(900),'admin','Synthetic textbook admin') on conflict(id) do update set role='admin';

insert into public.students(id,name,grade,school,contact,parent_contact)
select pg_temp.fxid(i), 'Synthetic student '||i, '중3', null, 'PRIVATE_STUDENT_CONTACT', 'PRIVATE_PARENT_CONTACT'
from generate_series(1000,1022) i;
-- 105 allowed classes in two operational states, well above the 50-id issuing
-- cap and beyond five compact pages. Class 103 is a ready class with a full
-- student page; its waitlist, unrelated class, and closed rows must not leak.
insert into public.classes(id,name,subject,grade,status,schedule_storage_mode,student_ids,waitlist_ids)
select pg_temp.fxid(i), 'Synthetic class '||i, case when i=21 then '수학' else '영어' end,
  case when i=1 then ' 중3 ' when i=21 then '고1' else null end,
  case when i%2=0 then '수강' else '개강 준비' end,
  'legacy',
  case when i=103 then (select jsonb_agg(pg_temp.fxid(s)) from generate_series(1000,1020) s)
       else jsonb_build_array(pg_temp.fxid(1022)) end,
  jsonb_build_array(pg_temp.fxid(1021))
from generate_series(1,105) i;

-- Represent two historical states: legacy 종강 without a close timestamp and
-- a stale active label with a close timestamp. Seed the isolated historical
-- rows with the close writer's postgres-only transaction marker, then clear it.
select set_config('app.class_close_mutation','v1',true) is not null;
insert into public.classes(id,name,subject,status,schedule_storage_mode,student_ids,closed_at)
values
  (pg_temp.fxid(106),'Synthetic historical closed','영어','종강','legacy',jsonb_build_array(pg_temp.fxid(1022)),null),
  (pg_temp.fxid(107),'Synthetic stale active','영어','수강','legacy',jsonb_build_array(pg_temp.fxid(1022)),clock_timestamp()),
  (pg_temp.fxid(108),'Synthetic stale preparation','영어','개강 준비','legacy',jsonb_build_array(pg_temp.fxid(1022)),clock_timestamp());
select set_config('app.class_close_mutation','',true) is not null;

insert into dashboard_private.agent_credentials(id,created_by,label,token_hash,scopes,class_ids,expires_at) values
  (pg_temp.fxid(910),pg_temp.fxid(900),'Same textbook label',repeat('1',64),array['classes:read','students:read'],array[pg_temp.fxid(2)],'infinity'),
  (pg_temp.fxid(911),pg_temp.fxid(900),'Same textbook label',repeat('2',64),array['classes:read','students:read'],array[pg_temp.fxid(2)],'infinity'),
  (pg_temp.fxid(912),pg_temp.fxid(900),'Same textbook label',repeat('3',64),array['classes:read'],'{}','infinity');

create function pg_temp.directory(p_hash text default '1', p integer default 1, a uuid default null)
returns jsonb language sql as $$
  select public.agent_api_v1(repeat(p_hash,64),'classes',
    jsonb_strip_nulls(jsonb_build_object('view','compact','page',p,'after',a)))
$$;
create function pg_temp.roster(p_hash text, c uuid, p integer default 1, a uuid default null)
returns jsonb language sql as $$
  select public.agent_api_v1(repeat(p_hash,64),'students',
    jsonb_strip_nulls(jsonb_build_object('classId',c,'page',p,'after',a)))
$$;
create function pg_temp.collect_directory(p_hash text default '1') returns jsonb language plpgsql as $$
declare p integer:=1; a uuid; page_body jsonb; items jsonb:='[]';
begin
  loop
    page_body:=pg_temp.directory(p_hash,p,a)->'data';
    if page_body is null or page_body->'pageSize' <> '20'::jsonb
       or jsonb_array_length(page_body->'items')>20 or p>100 then
      raise exception 'invalid compact fixture page';
    end if;
    items:=items||(page_body->'items');
    a:=(page_body->>'nextCursor')::uuid;
    exit when a is null;
    p:=p+1;
  end loop;
  return items;
end $$;
create temp table evidence (k text primary key, v jsonb);
grant all on evidence to service_role;
create function pg_temp.health(fingerprint text) returns jsonb language sql as $$
  select public.agent_api_v1(repeat(fingerprint,64),'health')#>'{data,classAccess}'
$$;


select is((select count(*) from dashboard_private.agent_textbook_roster_grants),0::bigint,
  'migration grants no credential operating rosters by default');
select ok((select relrowsecurity from pg_class where oid='dashboard_private.agent_textbook_roster_grants'::regclass),
  'private grant binding is RLS-enabled');
select ok(not exists (
  select from unnest(array['anon','authenticated','service_role']) r(role_name)
  where has_table_privilege(r.role_name,'dashboard_private.agent_textbook_roster_grants','SELECT')
     or has_table_privilege(r.role_name,'dashboard_private.agent_textbook_roster_grants','INSERT,UPDATE,DELETE')
), 'API-facing roles cannot read or modify private grant bindings');
set local role service_role;
select is(pg_temp.directory()#>'{data,items,0,id}',to_jsonb(pg_temp.fxid(2)),
  'same key with no grant initially sees only its explicit class');
select is(pg_temp.roster('1',pg_temp.fxid(103))#>>'{error,code}','agent_scope_forbidden',
  'same key with no grant cannot read a roster outside explicit IDs');
reset role;

-- Model an independently approved one-key binding without invoking any real
-- operation. Same label, hash format, scopes and expiry do not copy the grant.
insert into dashboard_private.agent_textbook_roster_grants(credential_id) values(pg_temp.fxid(910));
select throws_ok($q$insert into dashboard_private.agent_textbook_roster_grants(credential_id) values(pg_temp.fxid(911))$q$,
  '23505',null,'duplicate grant is impossible, even for an eligible same-label key');


set local role service_role;
select is(pg_temp.directory()#>'{data,pageSize}','20'::jsonb,'granted compact directory page size remains fixed');
select is(jsonb_array_length(pg_temp.directory()#>'{data,items}'),20,'granted compact directory returns only its first 20 items');
insert into evidence values('directory',pg_temp.collect_directory());
select is((select jsonb_agg(item->'id' order by item->>'id') from evidence
    cross join lateral jsonb_array_elements(v) item where k='directory'),
  (select jsonb_agg(pg_temp.fxid(i) order by i) from generate_series(1,105) i),
  'all 105 operating IDs and no closed rows are returned exactly once over cursor pages');
select ok(not exists (
  select from evidence cross join lateral jsonb_array_elements(v) item
  where k='directory' and (item-array['id','name']<>'{}'::jsonb or not item?&array['id','name'])
), 'compact dynamic rows retain only class ID and name');
select is(public.agent_api_v1(repeat('1',64),'classes','{"view":"compact","include":"classification"}')
  #>'{data,items,0}',jsonb_build_object('id',pg_temp.fxid(1),'name','Synthetic class 1','subject','영어','grade','중3'),
  'classification reads canonical subject and trimmed grade, without guessing from the class name');
select is(public.agent_api_v1(repeat('1',64),'classes','{"view":"compact","include":"classification"}')
  #>'{data,items,1,grade}','null'::jsonb,'classification explicitly returns null for an absent grade');
select is(public.agent_api_v1(repeat('1',64),'classes',jsonb_build_object(
  'view','compact','include','classification','page',2,'after',pg_temp.fxid(20)))
  #>'{data,items,0}',jsonb_build_object('id',pg_temp.fxid(21),'name','Synthetic class 21','subject','수학','grade','고1'),
  'classification is preserved on the next cursor page');
select throws_ok($q$select public.agent_api_v1(repeat('2',64),'classes','{"view":"compact","include":"classification"}')$q$,
  '22023','agent_invalid','same-label unbound key cannot request classification');
select throws_ok($q$select public.agent_api_v1(repeat('1',64),'classes','{"view":"compact","include":null}')$q$,
  '22023','agent_invalid','classification does not accept arbitrary includes');
select is(pg_temp.directory('2')#>'{data,items,0,id}',to_jsonb(pg_temp.fxid(2)),
  'same-label identically scoped key keeps its explicit class directory only');
select is(pg_temp.health('1'), '{"mode":"textbook_active","includesFutureClasses":true}'::jsonb,
  'health advertises only the approved operating class mode and future classes');
select is(pg_temp.health('2'), '{"mode":"selected","includesFutureClasses":false}'::jsonb,
  'health never labels an unbound same-name key as dynamic');
insert into evidence values ('legacy',public.agent_api_v1(repeat('1',64),'classes',jsonb_build_object('page',1))->'data');
select is((select jsonb_agg(item->'id' order by item->>'id') from evidence
    cross join lateral jsonb_array_elements(v->'items') item where k='legacy'),
  jsonb_build_array(pg_temp.fxid(2)),
  'legacy full directory only exposes original explicit class IDs, not dynamic timetable data');
select ok((select v->'total'='1'::jsonb and v->'pageSize'='20'::jsonb
    and jsonb_array_length(v->'items')=1 and (v->'items'->0)?'weeklySlots' from evidence where k='legacy'),
  'explicit class retains legacy numbered shape without widening weeklySlots');
select is(public.agent_api_v1(repeat('1',64),'classes','{"status":"종강"}')#>'{data,items}','[]'::jsonb,
  'legacy status filter cannot override the granted operating-only boundary');
select throws_ok($q$select public.agent_api_v1(repeat('1',64),'preview',jsonb_build_object('classId',pg_temp.fxid(103)))$q$,
  '42501','agent_scope_forbidden','dynamic roster adds no business write or preview access');
select throws_ok($q$select public.agent_api_v2(repeat('1',64),'health')$q$,
  '42501','agent_scope_forbidden','dynamic roster does not grant v2 class details');

select is(pg_temp.roster('2',pg_temp.fxid(103))#>>'{error,code}','agent_scope_forbidden',
  'same-label identically scoped but unbound key cannot extend its roster');
select is(pg_temp.roster('3',pg_temp.fxid(104))#>>'{error,code}','agent_scope_forbidden',
  'old all-class metadata key lacks students:read, even with same label and expiry');
select is(jsonb_array_length(pg_temp.roster('2',pg_temp.fxid(2))#>'{data,items}'),1,
  'normal selected roster still succeeds for its active class');
select is(jsonb_array_length(pg_temp.roster('1',pg_temp.fxid(104))#>'{data,items}'),1,
  'newly authorized active class roster is readable outside explicit IDs');
select ok(not (pg_temp.roster('1',pg_temp.fxid(106)) ? 'data'), 'legacy closed class roster stays inaccessible');
select ok(not (pg_temp.roster('1',pg_temp.fxid(107)) ? 'data'), 'active label with closed_at cannot authorize a roster');
select ok(not (pg_temp.roster('1',pg_temp.fxid(108)) ? 'data'), 'preparation label with closed_at cannot authorize a roster');
insert into evidence values('p1',pg_temp.roster('1',pg_temp.fxid(103))->'data');
select is(jsonb_array_length((select v->'items' from evidence where k='p1')),20,
  'ready class students are visible, first page fixed at twenty');
select is((select v->>'nextCursor' from evidence where k='p1'),pg_temp.fxid(1019)::text,'roster uses the final returned member as the cursor');
insert into evidence select 'p2',pg_temp.roster('1',pg_temp.fxid(103),2,(v->>'nextCursor')::uuid)->'data' from evidence where k='p1';
select is((select jsonb_agg(item->'studentId' order by item->>'studentId') from evidence
    cross join lateral jsonb_array_elements(v->'items') item where k in('p1','p2')),
  (select jsonb_agg(pg_temp.fxid(i) order by i) from generate_series(1000,1020) i),
  'pages partition only the ready roster, not its waitlist or other class');
select ok(not exists (
  select from evidence cross join lateral jsonb_array_elements(v->'items') item
  where k in('p1','p2') and (item-array['studentId','name','class','school','grade','registrationStatus']<>'{}'::jsonb
    or not item?&array['studentId','name','class','school','grade','registrationStatus']
    or item#>>'{class,id}'<>pg_temp.fxid(103)::text)
), 'student projection includes only the six agreed fields and the requested class');
select ok(not exists(select from evidence where k in('p1','p2') and v::text like '%PRIVATE_%'),
  'sensitive fixture contact values never leave the database');
select is(pg_temp.roster('1',pg_temp.fxid(103),101)#>>'{error,code}','agent_invalid','roster cap still applies');
select throws_ok($q$select pg_temp.directory('1',101,pg_temp.fxid(1))$q$,'22023','agent_invalid','compact cap still applies');
select ok(not (pg_temp.roster('1',pg_temp.fxid(109)) ? 'data'),'class not yet created cannot have a readable roster');
reset role;

-- These results must follow current state, not a grant-time allowlist/cache.
insert into public.classes(id,name,subject,status,schedule_storage_mode,student_ids)
values(pg_temp.fxid(109),'Synthetic new ready','영어','개강 준비','legacy',jsonb_build_array(pg_temp.fxid(1023)));
-- Reciprocal membership is required by the real close writer.
insert into public.students(id,name,grade,class_ids)
values(pg_temp.fxid(1023),'Synthetic lifecycle student','중3',jsonb_build_array(pg_temp.fxid(109)));
set local role service_role;
select is(pg_temp.directory('1',2,pg_temp.fxid(108))#>'{data,items,0,id}',to_jsonb(pg_temp.fxid(109)),
  'newly created ready class enters compact discovery without key reissue');
select is(pg_temp.roster('1',pg_temp.fxid(109))#>'{data,items,0,studentId}',to_jsonb(pg_temp.fxid(1023)),
  'newly created ready class roster is immediately readable');
reset role;
update public.classes set status='수강' where id=pg_temp.fxid(109);
set local role service_role;
select is(pg_temp.directory('1',2,pg_temp.fxid(108))#>'{data,items,0,id}',to_jsonb(pg_temp.fxid(109)),
  'ready-to-active transition keeps discovery');
select is(pg_temp.roster('1',pg_temp.fxid(109))#>'{data,items,0,studentId}',to_jsonb(pg_temp.fxid(1023)),
  'ready-to-active transition keeps the roster visible');
reset role;
select set_config('request.jwt.claim.sub',pg_temp.fxid(900)::text,true) is not null;
select set_config('request.jwt.claim.role','authenticated',true) is not null;
set local role authenticated;
select lives_ok($q$select public.update_class_operational_v1(pg_temp.fxid(109),'{"status":"종강"}',pg_temp.fxid(901),null)$q$,
  'real authorized class close changes lifecycle state in the isolated fixture');
reset role;
set local role service_role;
select is(pg_temp.directory('1',2,pg_temp.fxid(108))#>'{data,items}','[]'::jsonb,
  'closing the class removes it from the dynamic directory without reissue');
select ok(not (pg_temp.roster('1',pg_temp.fxid(109)) ? 'data'),'closing the class revokes its dynamic roster');
reset role;

-- Deliberately change eligibility on the already-bound synthetic DB row to
-- ensure the private foreign key alone cannot grant a broader scope.
update dashboard_private.agent_credentials set expires_at=clock_timestamp()+interval '1 day'
where id=pg_temp.fxid(910);
set local role service_role;
select is(pg_temp.health('1')->>'mode','selected','finite lifetime disables stale dynamic binding');
select is(pg_temp.directory()#>'{data,items,0,id}',to_jsonb(pg_temp.fxid(2)),
  'finite lifetime keeps only the explicit directory');
select is(pg_temp.roster('1',pg_temp.fxid(103))#>>'{error,code}','agent_scope_forbidden',
  'finite lifetime cannot use the dynamic roster');
reset role;
update dashboard_private.agent_credentials set expires_at='infinity', scopes=array['classes:read','students:read','calendar:read']
where id=pg_temp.fxid(910);
set local role service_role;
select is(pg_temp.health('1')->>'mode','selected','additional scope disables stale dynamic binding');
select is(pg_temp.roster('1',pg_temp.fxid(103))#>>'{error,code}','agent_scope_forbidden',
  'additional scope cannot use dynamic roster reach');
select is(jsonb_array_length(pg_temp.roster('1',pg_temp.fxid(2))#>'{data,items}'),1,
  'ineligible binding does not remove valid selected-only roster');
reset role;
update dashboard_private.agent_credentials set expires_at=clock_timestamp()-interval '1 day' where id=pg_temp.fxid(910);
set local role service_role;
select throws_ok($q$select pg_temp.directory()$q$,'28000','agent_unauthorized','expired binding cannot act as a credential');
reset role;
update dashboard_private.agent_credentials
set expires_at='infinity',scopes=array['classes:read','students:read'],
    rate_window=date_trunc('minute',clock_timestamp()),rate_count=60
where id=pg_temp.fxid(910);
set local role service_role;
select is(pg_temp.directory()#>>'{error,code}','agent_rate_limited','granted key compact directory is subject to shared 60/minute rule');
select is(pg_temp.roster('1',pg_temp.fxid(103))#>>'{error,code}','agent_rate_limited','granted key roster is subject to same 60/minute rule');
reset role;
update dashboard_private.agent_credentials set revoked_at=clock_timestamp() where id=pg_temp.fxid(910);
set local role service_role;
select throws_ok($q$select pg_temp.directory()$q$,'28000','agent_unauthorized','revocation stops dynamic discovery');
select throws_ok($q$select pg_temp.roster('1',pg_temp.fxid(103))$q$,'28000','agent_unauthorized','revocation stops dynamic roster');
reset role;
-- Put a long closed-history tail before the active fixture in UUID order.
-- This block tests query shape only; bypass fixture triggers only to populate
-- synthetic historical rows and restore them before planning the query.
set local session_replication_role=replica;
insert into public.classes(id,name,subject,status,schedule_storage_mode)
select ('dac00000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,
  'Synthetic closed history '||i,'영어','종강','legacy'
from generate_series(1,3000) i;
set local session_replication_role=origin;
analyze public.classes;
create function pg_temp.textbook_open_tail_explain() returns jsonb language plpgsql as $plan$
declare p jsonb;
begin
  explain (analyze,buffers,format json)
  select c.id,c.name,c.subject,c.grade from public.classes c
   where c.id >= 'dac00000-0000-4000-8000-000000000000'::uuid
     and c.id is distinct from 'dac00000-0000-4000-8000-000000000000'::uuid
     and c.closed_at is null and c.status in ('수강','개강 준비')
   order by c.id limit 21 into p;
  return p;
end
$plan$;
select ok(strpos(pg_temp.textbook_open_tail_explain()::text,'classes_textbook_roster_open_id_idx')>0,
  'compact keyset uses the active-only index rather than scanning the closed history');

-- Preserve the original selected-key roster regression. Run it after the
-- dynamic directory check so its independent fixtures do not add active rows
-- to the exact directory inventory above. Both cases share one TAP stream.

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
