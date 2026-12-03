begin;
select no_plan();
create function pg_temp.acid(n int) returns uuid language sql immutable as $$
 select ('aacc0000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid
$$;
insert into auth.users(id,instance_id,aud,role,email)
 values(pg_temp.acid(990),'00000000-0000-0000-0000-000000000000','authenticated','authenticated','compact-fixture@test.invalid');
insert into public.profiles(id,role,name) values(pg_temp.acid(990),'admin','compact-fixture')
 on conflict(id) do update set role='admin';
insert into public.classes(id,name,subject,status)
 select pg_temp.acid(i),'compact fixture '||i,'영어','개강 준비' from generate_series(1,26) i;
-- Selected ids are deliberately interleaved with ids outside the grant.
insert into dashboard_private.agent_credentials(label,created_by,token_hash,scopes,class_ids,expires_at) values
 ('compact-selected',pg_temp.acid(990),repeat('1',64),array['classes:read'],array(select pg_temp.acid(i) from generate_series(1,26) i where i not in(3,19)),now()+interval '1 day'),
 ('compact-legacy',pg_temp.acid(990),repeat('2',64),array['classes:read'],'{}',now()+interval '1 day'),
 ('compact-wrong',pg_temp.acid(990),repeat('3',64),array['calendar:read'],'{}',now()+interval '1 day');
create function pg_temp.request(i jsonb, kind text default '1') returns jsonb language sql as $$
 select public.agent_api_v1(repeat(kind,64),'classes',i)
$$;
create temp table results (label text primary key, data jsonb); grant all on results to service_role;
set local role service_role;
insert into results values('first',pg_temp.request('{"view":"compact"}')->'data');
insert into results values('next',pg_temp.request(jsonb_build_object('view','compact','page',2,'after',(select data->>'nextCursor' from results where label='first')))->'data');
select is((select jsonb_array_length(data->'items') from results where label='first'),20,'first page fixed at 20');
select is((select data->>'nextCursor' from results where label='first'),pg_temp.acid(22)::text,'cursor is last returned allowed row, not lookahead or global id');
select is((select jsonb_array_length(data->'items') from results where label='next'),4,'tail has every remaining authorized item');
select is((select data->'nextCursor' from results where label='next'),'null'::jsonb,'no spurious next cursor');
select is((select jsonb_agg(x->'id' order by (x->>'id')::uuid) from results r cross join lateral jsonb_array_elements(r.data->'items') x),
 (select jsonb_agg(pg_temp.acid(i) order by i) from generate_series(1,26) i where i not in(3,19)), 'pages exactly partition assigned classes');
select ok(not exists(select from results r cross join lateral jsonb_array_elements(r.data->'items') x where x-array['id','name'] <> '{}'::jsonb or not (x ?& array['id','name'])), 'items contain only id/name');
select ok(not exists(select from results where data ? 'total' or data ? 'weeklySlots'),'no total or timetable');
select is(pg_temp.request(jsonb_build_object('view','compact','page',100,'after',pg_temp.acid(0)))#>>'{data,pageLimitReached}','true','if 100th page has more rows the cap is explicit');
select is(pg_temp.request(jsonb_build_object('view','compact','page',100,'after',pg_temp.acid(0)))#>'{data,nextCursor}','null'::jsonb,'cap has no continuation');
select is(pg_temp.request(jsonb_build_object('view','compact','page',2,'after',pg_temp.acid(25)),'2')#>>'{data,items,0,id}',pg_temp.acid(26)::text,'existing all-metadata read mode preserved');
select throws_ok($q$select pg_temp.request('{"view":"compact"}','3')$q$,'42501','agent_scope_forbidden','gateway rechecks classes:read');
select throws_ok($q$select pg_temp.request('{"view":"compact","page":101}')$q$,'22023','agent_invalid','page cap enforced in DB');
select throws_ok($q$select pg_temp.request('{"view":"compact","page":2}')$q$,'22023','agent_invalid','cannot jump using an offset');
select throws_ok($q$select pg_temp.request('{"view":"compact","search":"cmp"}')$q$,'22023','agent_invalid','DB rejects unindexed substring search');
select throws_ok($q$select pg_temp.request('{"view":"compact","page":2,"after":null}')$q$,'22023','agent_invalid','DB rejects JSON null cursor');
select throws_ok($q$select pg_temp.request('{"view":"compact","page":null}')$q$,'22023','agent_invalid','DB rejects JSON null page');
reset role;
select ok(not has_function_privilege('service_role','dashboard_private.agent_compact_class_page_v1(uuid[],jsonb)','execute')
 and not has_function_privilege('authenticated','dashboard_private.agent_compact_class_page_v1(uuid[],jsonb)','execute')
 and not has_function_privilege('anon','dashboard_private.agent_compact_class_page_v1(uuid[],jsonb)','execute'),'no direct client or service execution of helper');
select ok((select rate_count>0 from dashboard_private.agent_credentials where label='compact-selected'),'bounded directory uses the same per-key rate bucket');
update dashboard_private.agent_credentials set rate_count=60,rate_window=date_trunc('minute',clock_timestamp()) where label='compact-selected';
set local role service_role;
select is(pg_temp.request('{"view":"compact"}')#>>'{error,code}','agent_rate_limited','per-minute ceiling remains enforced');
reset role;
select * from finish();
rollback;
