begin;
set local search_path = extensions, public;
select plan(54);
select has_table('dashboard_private', 'desk_devices', 'desk session binding exists separately from staff login');
select has_table('dashboard_private', 'desk_management_members', 'site management membership is explicit');
select has_table('dashboard_private', 'desk_handoffs', 'visit receipts have a private queue');
select ok((select bool_and(relrowsecurity) from pg_class where relnamespace='dashboard_private'::regnamespace
   and relname in ('desk_devices','desk_handoffs','desk_management_members')),'all private rows protected by RLS');
select ok(not exists (select 1 from unnest(array['anon','authenticated','service_role']) as r
 cross join unnest(array['desk_devices','desk_management_members','desk_handoffs']) as t
 where has_table_privilege(r,'dashboard_private.'||t,'select,insert,update,delete')),
 'browser and service roles have no direct table access');
select ok(not has_function_privilege('authenticated','public.desk_handoff_v1(text,text,uuid,text,text,boolean)','execute'),
 'ordinary dashboard users cannot impersonate a desk');
select ok(not has_function_privilege('service_role','public.desk_management_inbox_v1(text,uuid)','execute'),
 'the machine role cannot read the management queue');
select ok(not has_function_privilege('anon','public.desk_management_inbox_v1(text,uuid)','execute'),
 'anon cannot read the management queue');
create function pg_temp.desk_id(n int) returns uuid language sql immutable as $$
 select ('b5840000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid
$$;
insert into auth.users(id,instance_id,aud,role,email)
select pg_temp.desk_id(i),'00000000-0000-0000-0000-000000000000','authenticated','authenticated',
       'desk-fixture'||i||'@example.invalid' from generate_series(1,4) i;
update public.profiles set role=case when id = pg_temp.desk_id(2) then 'teacher' else 'staff' end
  where id in (select pg_temp.desk_id(i) from generate_series(1,4) i);
update public.teacher_catalogs set
  subjects=case when profile_id=pg_temp.desk_id(2) then array['영어팀'] else array['관리팀'] end,
  dashboard_role=case when profile_id=pg_temp.desk_id(2) then 'teacher' else 'staff' end, is_visible=true
  where profile_id in (select pg_temp.desk_id(i) from generate_series(1,4) i);
insert into auth.sessions(id,user_id)
select pg_temp.desk_id(i+10),pg_temp.desk_id(i) from generate_series(1,4) i;
insert into auth.refresh_tokens(instance_id,user_id,token,session_id,revoked)
select '00000000-0000-0000-0000-000000000000',pg_temp.desk_id(i)::text,'synthetic-desk-'||i,
       pg_temp.desk_id(i+10),false from generate_series(1,4) i;
create function pg_temp.desk_login(n int) returns text language sql as $$
 select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.desk_id(n),
         'session_id',pg_temp.desk_id(n+10),'role','authenticated')::text,true)
$$;

insert into dashboard_private.desk_devices
 (id,token_hash,muse_subject_hash,site,active,handoffs_enabled,expires_at)
values
 (pg_temp.desk_id(21),repeat('a',64),repeat('f',64),'본관',true,true,now()+interval '2 hours'),
 (pg_temp.desk_id(22),repeat('b',64),repeat('f',64),'별관',true,true,now()+interval '2 hours'),
 (pg_temp.desk_id(23),repeat('c',64),repeat('f',64),'본관',false,true,now()+interval '2 hours'),
 (pg_temp.desk_id(24),repeat('d',64),repeat('f',64),'본관',true,true,now()-interval '1 minute'),
 (pg_temp.desk_id(25),repeat('e',64),repeat('f',64),'본관',true,false,now()+interval '2 hours');
select throws_ok($$update dashboard_private.desk_devices set site='별관' where id=pg_temp.desk_id(21)$$,
 '55000','desk_binding_immutable','cannot retarget a device across sites');
insert into dashboard_private.desk_management_members(site,profile_id,active,expires_at) values
 ('본관', pg_temp.desk_id(1), true, now()+interval '2 hours'),
 ('본관', pg_temp.desk_id(2), true, now()+interval '2 hours'),
 ('별관', pg_temp.desk_id(3), true, now()+interval '2 hours');

set local role service_role;
select throws_ok($$select public.desk_handoff_v1(repeat('c',64),'status',pg_temp.desk_id(111),null,null,null)$$,
 '42501','desk_forbidden','disabled device denied');
select throws_ok($$select public.desk_handoff_v1(repeat('d',64),'status',pg_temp.desk_id(111),null,null,null)$$,
 '42501','desk_forbidden','expired device denied');
select throws_ok($$select public.desk_handoff_v1(repeat('e',64),'status',pg_temp.desk_id(111),null,null,null)$$,
 '42501','desk_forbidden','lookup-only device denied');
select throws_ok($$select public.desk_handoff_v1(repeat('a',64),'submit',pg_temp.desk_id(111),'합성방문','class',false)$$,
 '22023','desk_invalid','consent required by DB');
select throws_ok($$select public.desk_handoff_v1(repeat('a',64),'submit',pg_temp.desk_id(111),'합성방문','teacher',true)$$,
 '22023','desk_invalid','no teacher destination even at DB boundary');
select throws_ok($$select public.desk_handoff_v1(repeat('a',64),'status',pg_temp.desk_id(111),'합성방문',null,null)$$,
 '22023','desk_invalid','status is not another submission');
select is(public.desk_handoff_v1(repeat('a',64),'status',pg_temp.desk_id(111),null,null,null),
 '{"status":"unknown"}'::jsonb,'no receipt is unknown, not success');
select is(public.desk_handoff_v1(repeat('a',64),'submit',pg_temp.desk_id(111),'합성방문','class',true),
 '{"status":"received"}'::jsonb,'one request produces a nonpersonal receipt only');
select is(public.desk_handoff_v1(repeat('a',64),'submit',pg_temp.desk_id(111),'합성방문','class',true),
 '{"status":"received"}'::jsonb,'same request idempotent');
select throws_ok($$select public.desk_handoff_v1(repeat('a',64),'submit',pg_temp.desk_id(111),'다른방문','class',true)$$,
 '23514','desk_visit_conflict','disallow replacing the visitor under the same key');
select is(public.desk_handoff_v1(repeat('b',64),'status',pg_temp.desk_id(111),null,null,null),
 '{"status":"unknown"}'::jsonb,'another station cannot read a receipt');
reset role;
select is((select count(*)::int from dashboard_private.desk_handoffs where device_id=pg_temp.desk_id(21)),1,
 'only one receipt and one queue item after double submission');
create temp table desk_proof as select id from dashboard_private.desk_handoffs where device_id=pg_temp.desk_id(21);
grant select on desk_proof to authenticated;

set local role authenticated;
select pg_temp.desk_login(2);
select throws_ok($$select public.desk_management_inbox_v1('본관')$$,
 '42501','desk_forbidden','teacher denied even with a stale membership');
select pg_temp.desk_login(4);
select throws_ok($$select public.desk_management_inbox_v1('본관')$$,
 '42501','desk_forbidden','generic management staff without site approval denied');
select pg_temp.desk_login(3);
select is(public.desk_management_inbox_v1('별관'),'{"items":[],"hasMore":false}'::jsonb,
 'another site receives no item');
select throws_ok($$select public.desk_management_inbox_v1('본관')$$,
 '42501','desk_forbidden','site selection is not authority');
select throws_ok($$select public.desk_management_inbox_v1('별관',(select id from desk_proof))$$,
 '42501','desk_forbidden','cross-site acknowledgement denied');
select pg_temp.desk_login(1);
select is(public.desk_management_inbox_v1('본관') #>> '{items,0,name}', '합성방문',
 'explicitly approved staff can see a pending visitor at their own site');
select is((select array_agg(k order by k) from jsonb_object_keys(
 public.desk_management_inbox_v1('본관') #> '{items,0}') k),
 array['createdAt','id','name','purpose'],'minimal management DTO');
select set_config('request.jwt.claims',jsonb_set(auth.jwt(),'{role}','"anon"'::jsonb)::text,true);
select throws_ok($$select public.desk_management_inbox_v1('본관')$$,
 '42501','desk_forbidden','session claims must also identify the authenticated role');
select pg_temp.desk_login(1);
reset role;
update public.profiles set must_change_password=true where id=pg_temp.desk_id(1);
set local role authenticated;
select throws_ok($$select public.desk_management_inbox_v1('본관')$$,
 '42501','desk_forbidden','password reset pending: management cannot read the inbox');
set local role service_role;
select is(public.desk_handoff_v1(repeat('a',64),'submit',pg_temp.desk_id(115),'합성방문','class',true),
 '{"status":"failed"}'::jsonb,'a blocked management account cannot be the only recipient');
reset role;
update public.profiles set must_change_password=false where id=pg_temp.desk_id(1);
update auth.refresh_tokens set revoked=true where session_id=pg_temp.desk_id(11);
set local role authenticated;
select throws_ok($$select public.desk_management_inbox_v1('본관')$$,
 '42501','desk_forbidden','revoked staff session cannot read');
reset role;
update auth.refresh_tokens set revoked=false where session_id=pg_temp.desk_id(11);
update public.teacher_catalogs set subjects=array['관리팀','영어팀'] where profile_id=pg_temp.desk_id(1);
set local role authenticated;
select throws_ok($$select public.desk_management_inbox_v1('본관')$$,
 '42501','desk_forbidden','mixed subject teams do not silently receive visits');
set local role service_role;
select is(public.desk_handoff_v1(repeat('a',64),'submit',pg_temp.desk_id(112),'합성방문','class',true),
 '{"status":"failed"}'::jsonb,'no verified recipient: fail, no generic fallback or queued lie');
reset role;
update public.teacher_catalogs set subjects=array['관리팀'] where profile_id=pg_temp.desk_id(1);
set local role authenticated;
select is(public.desk_management_inbox_v1('본관',(select id from desk_proof)), '{"status":"acknowledged"}'::jsonb,
 'management explicitly acknowledges');
select is(public.desk_management_inbox_v1('본관'),'{"items":[],"hasMore":false}'::jsonb,
 'no acknowledged visitor remains visible');
reset role;
select ok((select visitor_name is null and purpose is null from dashboard_private.desk_handoffs where id=(select id from desk_proof)),
 'acknowledgement erases the name and purpose');
set local role service_role;
select is(public.desk_handoff_v1(repeat('a',64),'status',pg_temp.desk_id(111),null,null,null),
 '{"status":"acknowledged"}'::jsonb,'a fresh status check returns only staff acknowledgement');
select is(public.desk_handoff_v1(repeat('a',64),'submit',pg_temp.desk_id(113),'시간검사','other',true),
 '{"status":"received"}'::jsonb,'another visitor gets a separate receipt');
reset role;
update dashboard_private.desk_handoffs set created_at=now()-interval '20 minutes'
  where device_id=pg_temp.desk_id(21) and acknowledged_at is null;
set local role authenticated;
select is(public.desk_management_inbox_v1('본관'),'{"items":[],"hasMore":false}'::jsonb,
 'expired visitor is inaccessible even before cleanup runs');
set local role service_role;
select is(public.desk_handoff_v1(repeat('a',64),'status',pg_temp.desk_id(113),null,null,null),
 '{"status":"failed"}'::jsonb,'unacknowledged expiry is not a successful contact');
reset role;
select dashboard_private.prune_desk_handoffs_v1();
select ok(not exists(select 1 from dashboard_private.desk_handoffs where device_id=pg_temp.desk_id(21)
 and (visitor_name is not null or purpose is not null)),'pruning erases stale pending names too');
select is((select count(*)::int from dashboard_private.desk_handoffs where device_id=pg_temp.desk_id(21)),2,
 'only nonpersonal tombstones remain until session expiry');
set local role service_role;
select is(public.desk_handoff_v1(repeat('a',64),'submit',pg_temp.desk_id(113),'시간검사','other',true),
 '{"status":"failed"}'::jsonb,'expired visit key is not delivered again');
reset role;
set local role service_role;
select throws_ok($$select public.desk_handoff_v1(repeat('a',64),'submit',pg_temp.desk_id(111),'다른방문','class',true)$$,
 '23514','desk_visit_conflict','a scrubbed receipt is status-only and cannot confirm a substitute name');
select throws_ok($$select public.desk_handoff_v1(repeat('a',64),'submit',pg_temp.desk_id(114),'----','class',true)$$,
 '22023','desk_invalid','punctuation alone is not a visitor name');
reset role;
update dashboard_private.desk_management_members set active=false where profile_id=pg_temp.desk_id(1);
set local role authenticated;
select throws_ok($$select public.desk_management_inbox_v1('본관')$$,
 '42501','desk_forbidden','membership removal takes effect independently of the JWT');
reset role;
update dashboard_private.desk_management_members set active=true where profile_id=pg_temp.desk_id(1);
set local role service_role;
select is((select count(*)::int from generate_series(121,125) i
 where public.desk_handoff_v1(repeat('a',64),'submit',pg_temp.desk_id(i),'합성방문','payment',true)->>'status'='received'),5,
 'up to six distinct accepted visits per minute per tablet');
select throws_ok($$select public.desk_handoff_v1(repeat('a',64),'submit',pg_temp.desk_id(126),'합성방문','payment',true)$$,
 '54000','desk_rate_limited','seventh visit in rolling minute is not enqueued');
select is(public.desk_handoff_v1(repeat('a',64),'submit',pg_temp.desk_id(121),'합성방문','payment',true),
 '{"status":"received"}'::jsonb,'idempotent replay before quota does not incur another slot');
reset role;
insert into dashboard_private.desk_devices(id,token_hash,muse_subject_hash,site,active,handoffs_enabled,expires_at)
   values (pg_temp.desk_id(26),repeat('9',64),repeat('f',64),'본관',true,true,now()+interval '2 hours');
insert into dashboard_private.desk_handoffs(device_id,site,visit_hash,visitor_name,purpose)
select pg_temp.desk_id(21),'본관',sha256(uuid_send(pg_temp.desk_id(i))),'다른방문','other' from generate_series(140,157) i;
set local role service_role;
select throws_ok($$select public.desk_handoff_v1(repeat('9',64),'submit',pg_temp.desk_id(161),'합성방문','payment',true)$$,
 '54000','desk_rate_limited','second tablet cannot bypass the per-site limit of 24 starts');
select is(public.desk_handoff_v1(repeat('9',64),'status',pg_temp.desk_id(121),null,null,null),
 '{"status":"unknown"}'::jsonb,'even another device at the same site cannot check a visitor receipt');
set local role authenticated;
select is(jsonb_array_length(public.desk_management_inbox_v1('본관')->'items'),20,'management list has a hard bound');
select is(public.desk_management_inbox_v1('본관')->>'hasMore','true','a full page does not silently claim completeness');
reset role;
select * from finish();
rollback;
