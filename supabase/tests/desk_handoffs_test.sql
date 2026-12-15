begin;
set local search_path = extensions, public;
select plan(105);
select has_table('dashboard_private', 'desk_devices', 'desk session binding exists separately from staff login');
select has_table('dashboard_private', 'desk_management_members', 'site management membership is explicit');
select has_table('dashboard_private', 'desk_handoffs', 'visit receipts have a private queue');
select ok((select bool_and(relrowsecurity) from pg_class where relnamespace='dashboard_private'::regnamespace
   and relname in ('desk_devices','desk_handoffs','desk_management_members')),'all private rows protected by RLS');
select ok(not exists (select 1 from unnest(array['anon','authenticated','service_role']) as r
 cross join unnest(array['desk_devices','desk_management_members','desk_handoffs']) as t
 where has_table_privilege(r,'dashboard_private.'||t,'select,insert,update,delete')),
 'browser and service roles have no direct table access');
select ok(not exists (select 1 from unnest(array['anon','authenticated','service_role']) as r
 cross join unnest(array['desk_devices','desk_management_members','desk_handoffs']) as t
 where has_any_column_privilege(r,'dashboard_private.'||t,'select,insert,update,references')
    or has_table_privilege(r,'dashboard_private.'||t,'truncate,trigger')),
 'no column-only access, truncation or custom triggers on private desk records');
select ok((select p.proowner='postgres'::regrole and p.prosecdef
  and p.proacl::text='{postgres=X/postgres,service_role=X/postgres}'
  and p.proargnames=array['p_token_hash','p_action','p_visit_id','p_purpose','p_consent']
  from pg_proc p where p.oid='public.desk_handoff_v2(text,text,uuid,text,boolean)'::regprocedure),
 'only the owner and server gateway have the reviewed five-argument writer');
select ok(not has_function_privilege('authenticated','public.desk_handoff_v2(text,text,uuid,text,boolean)','execute'),
 'ordinary dashboard users cannot impersonate a desk');
select ok(not has_function_privilege('service_role','public.desk_management_inbox_v1(text,uuid)','execute'),
 'the machine role cannot read the management queue');
select ok(not has_function_privilege('anon','public.desk_management_inbox_v1(text,uuid)','execute'),
 'anon cannot read the management queue');
select ok(has_function_privilege('service_role','public.desk_handoff_v2(text,text,uuid,text,boolean)','execute')
 and not has_function_privilege('anon','public.desk_handoff_v2(text,text,uuid,text,boolean)','execute')
 and not exists (select from pg_proc where pronamespace='public'::regnamespace
   and proname='desk_handoff_v2' and 'p_name'=any(proargnames)), 'only the dedicated gateway can submit; no name input');
select ok(not exists (select from unnest(array['anon','authenticated','service_role']) r
  cross join unnest(array['public.desk_handoff_v1(text,text,uuid,text,text,boolean)',
    'dashboard_private.prune_desk_handoffs_v1()','dashboard_private.prune_desk_handoffs_v2(text)',
    'dashboard_private.desk_reject_visitor_name_v1()']) f
  where has_function_privilege(r,f,'execute')), 'no API role can call the stale writer or private helpers');
select ok(not has_function_privilege('anon','public.desk_management_inbox_timed_v1(text)','execute')
  and not has_function_privilege('service_role','public.desk_management_inbox_timed_v1(text)','execute'),
  'the timed reader has the same authenticated-only boundary');
select ok((select count(*)=2 from pg_constraint where conrelid='dashboard_private.desk_handoffs'::regclass
  and conname in ('desk_handoffs_no_visitor_name','desk_handoffs_ack_clears_purpose') and convalidated),
  'both nameless constraints were validated, not merely installed');
select ok((select pg_get_constraintdef(oid)='CHECK ((visitor_name IS NULL))' from pg_constraint
  where conrelid='dashboard_private.desk_handoffs'::regclass and conname='desk_handoffs_no_visitor_name'),
  'visitor_name is physically constrained to NULL even without triggers');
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
select throws_ok($$update dashboard_private.desk_devices set expires_at=now()+interval '1 hour'
 where id=pg_temp.desk_id(24)$$,
 '55000','desk_binding_immutable','an expired binding cannot be renewed after its receipts were drained');
insert into dashboard_private.desk_management_members(site,profile_id,active,expires_at) values
 ('본관', pg_temp.desk_id(1), true, now()+interval '2 hours'),
 ('본관', pg_temp.desk_id(2), true, now()+interval '2 hours'),
 ('별관', pg_temp.desk_id(3), true, now()+interval '2 hours');

select throws_ok($$select public.desk_handoff_v1(repeat('a',64),'submit',pg_temp.desk_id(111),'합성방문','class',true)$$,
  '42501','desk_forbidden','old RPC cannot write a name even for the function owner');
select throws_ok($$insert into dashboard_private.desk_handoffs(device_id,site,visit_hash,visitor_name,purpose)
  values (pg_temp.desk_id(21),'본관',sha256('bad'::bytea),'합성방문','class')$$,
  '23514','desk_visitor_name_forbidden','direct old-style writes get a constant error before a row detail');
select throws_ok($$select dashboard_private.prune_desk_handoffs_v2(null)$$,
  '22023','desk_invalid','missing cleanup scope never means all sites');
select throws_ok($$select dashboard_private.prune_desk_handoffs_v2('전체')$$,
  '22023','desk_invalid','a free-form site cannot widen a sweep');
set local role service_role;
select throws_ok($$select public.desk_handoff_v1(repeat('a',64),'submit',pg_temp.desk_id(111),'합성방문','class',true)$$,
  '42501','permission denied for function desk_handoff_v1','the stale service call is denied before its body');
select throws_ok($$select public.desk_handoff_v2(repeat('a',64),'submit',pg_temp.desk_id(111),'합성방문','class',true)$$,
  '42883',null::text,'no six-argument overload for an old named payload');
select throws_ok($$select public.desk_handoff_v2(repeat('a',64),'submit',pg_temp.desk_id(111),null,true)$$,
  '22023','desk_invalid','missing purpose denied');
select throws_ok($$select public.desk_handoff_v2(repeat('a',64),'submit',pg_temp.desk_id(111),'class',null)$$,
  '22023','desk_invalid','missing consent denied');
select throws_ok($$select public.desk_handoff_v2(repeat('a',64),'submit',null,'class',true)$$,
  '22023','desk_invalid','missing opaque key denied');
select throws_ok($$select public.desk_handoff_v2(repeat('a',64),'status',pg_temp.desk_id(111),null,true)$$,
  '22023','desk_invalid','status accepts only a visit key');
select throws_ok($$select public.desk_handoff_v2(repeat('0',64),'submit',pg_temp.desk_id(111),'class',true)$$,
 '42501','desk_forbidden','unknown device cannot create a receipt');
select throws_ok($$select public.desk_handoff_v2(repeat('a',64),'submit','00000000-0000-1000-8000-000000000111','class',true)$$,
 '22023','desk_invalid','a nonrandom UUID is denied by the database');
select throws_ok($$select public.desk_handoff_v2(repeat('c',64),'status',pg_temp.desk_id(111),null,null)$$,
 '42501','desk_forbidden','disabled device denied');
select throws_ok($$select public.desk_handoff_v2(repeat('d',64),'status',pg_temp.desk_id(111),null,null)$$,
 '42501','desk_forbidden','expired device denied');
select throws_ok($$select public.desk_handoff_v2(repeat('e',64),'status',pg_temp.desk_id(111),null,null)$$,
 '42501','desk_forbidden','lookup-only device denied');
select throws_ok($$select public.desk_handoff_v2(repeat('a',64),'submit',pg_temp.desk_id(111),'class',false)$$,
 '22023','desk_invalid','consent required by DB');
select throws_ok($$select public.desk_handoff_v2(repeat('a',64),'submit',pg_temp.desk_id(111),'teacher',true)$$,
 '22023','desk_invalid','no teacher destination even at DB boundary');
select throws_ok($$select public.desk_handoff_v2(repeat('a',64),'status',pg_temp.desk_id(111),'class',null)$$,
 '22023','desk_invalid','status is not another submission');
select is(public.desk_handoff_v2(repeat('a',64),'status',pg_temp.desk_id(111),null,null),
 '{"status":"unknown"}'::jsonb,'no receipt is unknown, not success');
select is(public.desk_handoff_v2(repeat('a',64),'submit',pg_temp.desk_id(111),'class',true),
 '{"status":"received"}'::jsonb,'one request produces a nonpersonal receipt only');
select is(public.desk_handoff_v2(repeat('a',64),'submit',pg_temp.desk_id(111),'class',true),
 '{"status":"received"}'::jsonb,'same request idempotent');
select throws_ok($$select public.desk_handoff_v2(repeat('a',64),'submit',pg_temp.desk_id(111),'consultation',true)$$,
 '23514','desk_visit_conflict','a duplicate key cannot replace the purpose');
select is(public.desk_handoff_v2(repeat('a',64),'status',pg_temp.desk_id(111),null,null),
 '{"status":"received"}'::jsonb,'a lost submit reply can be checked with the original key after a conflict');
select is(public.desk_handoff_v2(repeat('b',64),'status',pg_temp.desk_id(111),null,null),
 '{"status":"unknown"}'::jsonb,'another station cannot read a receipt');
reset role;
select is((select count(*)::int from dashboard_private.desk_handoffs where device_id=pg_temp.desk_id(21)),1,
 'only one receipt and one queue item after double submission');
create temp table desk_proof as select id from dashboard_private.desk_handoffs where device_id=pg_temp.desk_id(21);
select ok((select visitor_name is null and purpose='class' and acknowledged_at is null and site='본관'
  and visit_hash=sha256(uuid_send(pg_temp.desk_id(21))||uuid_send(pg_temp.desk_id(111)))
  from dashboard_private.desk_handoffs where id=(select id from desk_proof)),
  'only the purpose, bound site, receipt metadata and scoped digest are stored');
select throws_ok($$update dashboard_private.desk_handoffs set visitor_name='합성방문' where id=(select id from desk_proof)$$,
  '23514','desk_visitor_name_forbidden','a later update cannot attach a visitor name');
select throws_ok($$update dashboard_private.desk_handoffs set acknowledged_at=now() where id=(select id from desk_proof)$$,
  '23514',null::text,'an acknowledged receipt cannot retain its purpose');
grant select on desk_proof to authenticated;

set local role authenticated;
select pg_temp.desk_login(2);
select throws_ok($$select public.desk_management_inbox_v1('본관')$$,
 '42501','desk_forbidden','teacher denied even with a stale membership');
select throws_ok($$select public.desk_management_inbox_v1('본관',(select id from desk_proof))$$,
 '42501','desk_forbidden','teacher denied acknowledgement even with a stale membership');
select pg_temp.desk_login(4);
select throws_ok($$select public.desk_management_inbox_v1('본관')$$,
 '42501','desk_forbidden','generic management staff without site approval denied');
select throws_ok($$select public.desk_management_inbox_timed_v1('본관')$$,
 '42501','desk_forbidden','timed wrapper does not bypass approval');
select pg_temp.desk_login(3);
select is(public.desk_management_inbox_v1('별관'),'{"items":[],"hasMore":false}'::jsonb,
 'another site receives no item');
select throws_ok($$select public.desk_management_inbox_v1('본관')$$,
 '42501','desk_forbidden','site selection is not authority');
select throws_ok($$select public.desk_management_inbox_v1('별관',(select id from desk_proof))$$,
 '42501','desk_forbidden','cross-site acknowledgement denied');
select pg_temp.desk_login(1);
select is(public.desk_management_inbox_v1('본관') #>> '{items,0,purpose}', 'class',
 'explicitly approved staff see the pending purpose at their own site');
select is((select array_agg(k order by k) from jsonb_object_keys(
 public.desk_management_inbox_v1('본관') #> '{items,0}') k),
 array['createdAt','id','purpose','site'],'minimal management DTO');
select is((select (r - 'serverNow') from public.desk_management_inbox_timed_v1('본관') r),
 public.desk_management_inbox_v1('본관'),'timed output has the same minimal list');
select is(public.desk_management_inbox_timed_v1('본관') #>> '{items,0,site}','본관','item carries the verified branch');
select set_config('request.jwt.claims',jsonb_set(auth.jwt(),'{role}','"anon"'::jsonb)::text,true);
select throws_ok($$select public.desk_management_inbox_v1('본관')$$,
 '42501','desk_forbidden','session claims must also identify the authenticated role');
select pg_temp.desk_login(1);
reset role;
update dashboard_private.desk_management_members set expires_at=now() where profile_id=pg_temp.desk_id(1);
set local role authenticated;
select throws_ok($$select public.desk_management_inbox_timed_v1('본관')$$,
 '42501','desk_forbidden','an expired site approval cannot list pending purposes');
select throws_ok($$select public.desk_management_inbox_v1('본관',(select id from desk_proof))$$,
 '42501','desk_forbidden','an expired site approval cannot confirm a known receipt');
set local role service_role;
select is(public.desk_handoff_v2(repeat('a',64),'submit',pg_temp.desk_id(116),'other',true),
 '{"status":"failed"}'::jsonb,'an expired site approval cannot receive new visits');
select is(public.desk_handoff_v2(repeat('a',64),'status',pg_temp.desk_id(116),null,null),
 '{"status":"unknown"}'::jsonb,'recipient failure leaves no receipt for a status read');
reset role;
update dashboard_private.desk_management_members set expires_at=now()+interval '2 hours' where profile_id=pg_temp.desk_id(1);
update public.profiles set must_change_password=true where id=pg_temp.desk_id(1);
set local role authenticated;
select throws_ok($$select public.desk_management_inbox_v1('본관')$$,
 '42501','desk_forbidden','password reset pending: management cannot read the inbox');
set local role service_role;
select is(public.desk_handoff_v2(repeat('a',64),'submit',pg_temp.desk_id(115),'class',true),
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
select is(public.desk_handoff_v2(repeat('a',64),'submit',pg_temp.desk_id(112),'class',true),
 '{"status":"failed"}'::jsonb,'no verified recipient: fail, no generic fallback or queued lie');
reset role;
update public.teacher_catalogs set subjects=array['관리팀'] where profile_id=pg_temp.desk_id(1);
set local role authenticated;
select is(public.desk_management_inbox_v1('본관',(select id from desk_proof)), '{"status":"acknowledged"}'::jsonb,
 'management explicitly acknowledges');
select throws_ok($$select public.desk_management_inbox_v1('본관',(select id from desk_proof))$$,
 '42501','desk_forbidden','a second acknowledgement is not success');
select is(public.desk_management_inbox_v1('본관'),'{"items":[],"hasMore":false}'::jsonb,
 'no acknowledged visitor remains visible');
reset role;
select ok((select visitor_name is null and purpose is null from dashboard_private.desk_handoffs where id=(select id from desk_proof)),
 'acknowledgement erases purpose and no name is retained');
set local role service_role;
select is(public.desk_handoff_v2(repeat('a',64),'status',pg_temp.desk_id(111),null,null),
 '{"status":"acknowledged"}'::jsonb,'a fresh status check returns only staff acknowledgement');
select throws_ok($$select public.desk_handoff_v2(repeat('a',64),'submit',pg_temp.desk_id(111),'class',true)$$,
 '23514','desk_visit_conflict','even the same purpose cannot be resubmitted after acknowledgement');
select is(public.desk_handoff_v2(repeat('a',64),'submit',pg_temp.desk_id(113),'other',true),
 '{"status":"received"}'::jsonb,'another visitor gets a separate receipt');
reset role;
update dashboard_private.desk_handoffs set created_at=now()-interval '20 minutes'
  where device_id=pg_temp.desk_id(21) and acknowledged_at is null;
create temp table expired_proof as select id from dashboard_private.desk_handoffs
 where device_id=pg_temp.desk_id(21) and acknowledged_at is null;
grant select on expired_proof to authenticated;
set local role authenticated;
select is(public.desk_management_inbox_v1('본관'),'{"items":[],"hasMore":false}'::jsonb,
 'expired visitor is inaccessible even before cleanup runs');
select throws_ok($$select public.desk_management_inbox_v1('본관',(select id from expired_proof))$$,
 '42501','desk_forbidden','expired item cannot be acknowledged before physical cleanup');
set local role service_role;
select is(public.desk_handoff_v2(repeat('a',64),'status',pg_temp.desk_id(113),null,null),
 '{"status":"failed"}'::jsonb,'unacknowledged expiry is not a successful contact');
select is(public.desk_handoff_v2(repeat('a',64),'submit',pg_temp.desk_id(113),'class',true),
 '{"status":"failed"}'::jsonb,'an expired key cannot be repurposed, even before cleanup');
reset role;
select dashboard_private.prune_desk_handoffs_v1();
select ok(not exists(select 1 from dashboard_private.desk_handoffs where device_id=pg_temp.desk_id(21)
 and (visitor_name is not null or purpose is not null)),'pruning erases expired purposes while names remain null');
select is((select count(*)::int from dashboard_private.desk_handoffs where device_id=pg_temp.desk_id(21)),2,
 'only nonpersonal tombstones remain until session expiry');
set local role service_role;
select is(public.desk_handoff_v2(repeat('a',64),'submit',pg_temp.desk_id(113),'other',true),
 '{"status":"failed"}'::jsonb,'expired visit key is not delivered again');
select throws_ok($$select public.desk_handoff_v2(repeat('a',64),'submit',pg_temp.desk_id(111),'consultation',true)$$,
 '23514','desk_visit_conflict','a scrubbed receipt is status-only and cannot confirm a new purpose');
select throws_ok($$select public.desk_handoff_v2(repeat('a',64),'submit',pg_temp.desk_id(114),'----',true)$$,
 '22023','desk_invalid','arbitrary text is not a purpose');
reset role;
update dashboard_private.desk_management_members set active=false where profile_id=pg_temp.desk_id(1);
set local role authenticated;
select throws_ok($$select public.desk_management_inbox_v1('본관')$$,
 '42501','desk_forbidden','membership removal takes effect independently of the JWT');
reset role;
update dashboard_private.desk_management_members set active=true where profile_id=pg_temp.desk_id(1);
set local role service_role;
select is((select count(*)::int from generate_series(121,125) i
 where public.desk_handoff_v2(repeat('a',64),'submit',pg_temp.desk_id(i),'payment',true)->>'status'='received'),5,
 'up to six distinct accepted visits per minute per tablet');
select throws_ok($$select public.desk_handoff_v2(repeat('a',64),'submit',pg_temp.desk_id(126),'payment',true)$$,
 '54000','desk_rate_limited','seventh visit in rolling minute is not enqueued');
select is(public.desk_handoff_v2(repeat('a',64),'submit',pg_temp.desk_id(121),'payment',true),
 '{"status":"received"}'::jsonb,'idempotent replay before quota does not incur another slot');
reset role;
insert into dashboard_private.desk_devices(id,token_hash,muse_subject_hash,site,active,handoffs_enabled,expires_at)
   values (pg_temp.desk_id(26),repeat('9',64),repeat('f',64),'본관',true,true,now()+interval '2 hours');
insert into dashboard_private.desk_handoffs(device_id,site,visit_hash,purpose)
select pg_temp.desk_id(21),'본관',sha256(uuid_send(pg_temp.desk_id(i))),'other' from generate_series(140,157) i;
set local role service_role;
select throws_ok($$select public.desk_handoff_v2(repeat('9',64),'submit',pg_temp.desk_id(161),'payment',true)$$,
 '54000','desk_rate_limited','second tablet cannot bypass the per-site limit of 24 starts');
select is(public.desk_handoff_v2(repeat('9',64),'status',pg_temp.desk_id(121),null,null),
 '{"status":"unknown"}'::jsonb,'even another device at the same site cannot check a visitor receipt');
set local role authenticated;
select is(jsonb_array_length(public.desk_management_inbox_v1('본관')->'items'),20,'management list has a hard bound');
select is(public.desk_management_inbox_v1('본관')->>'hasMore','true','a full page does not silently claim completeness');
reset role;

-- A site with activity drains its own expired receipts. The other site and
-- every live replay fence are independent of that activity.
update dashboard_private.desk_handoffs set created_at=now()-interval '2 minutes'
 where created_at>now()-interval '1 minute';
insert into dashboard_private.desk_devices(id,token_hash,muse_subject_hash,site,active,handoffs_enabled,expires_at)
 values (pg_temp.desk_id(27),repeat('7',64),repeat('f',64),'별관',false,true,now()-interval '1 minute');
insert into dashboard_private.desk_handoffs(id,device_id,site,visit_hash,purpose,created_at) values
 (pg_temp.desk_id(301),pg_temp.desk_id(24),'본관',sha256('old'::bytea),'payment',now()-interval '25 minutes'),
 (pg_temp.desk_id(302),pg_temp.desk_id(24),'본관',sha256('recent'::bytea),'other',now()-interval '5 minutes'),
 (pg_temp.desk_id(303),pg_temp.desk_id(27),'별관',sha256('other'::bytea),'class',now()-interval '20 minutes'),
 (pg_temp.desk_id(304),pg_temp.desk_id(23),'본관',sha256('disabled'::bytea),'class',now()-interval '15 minutes');
set local role service_role;
select is(public.desk_handoff_v2(repeat('a',64),'status',pg_temp.desk_id(113),null,null),
 '{"status":"failed"}'::jsonb,'expired status remains failed on the bound live device');
select is(public.desk_handoff_v2(repeat('a',64),'submit',pg_temp.desk_id(121),'payment',true),
 '{"status":"received"}'::jsonb,'duplicate is still read-only');
reset role;
select is((select count(*)::int from dashboard_private.desk_handoffs
 where id in (pg_temp.desk_id(301),pg_temp.desk_id(302),pg_temp.desk_id(303),pg_temp.desk_id(304)) and purpose is not null),
 4, 'status and replay do not mutate queues');
set local role service_role;
select is(public.desk_handoff_v2(repeat('9',64),'submit',pg_temp.desk_id(162),'consultation',true),
 '{"status":"received"}'::jsonb,'accepted submission drives bounded maintenance without a poll');
reset role;
select ok(not exists (select from dashboard_private.desk_handoffs where id=pg_temp.desk_id(301)),
 'expired device plus expired visit is removed on same-branch admission');
select is((select purpose from dashboard_private.desk_handoffs where id=pg_temp.desk_id(302)),'other',
 'early device expiry never shortens the fifteen-minute management window');
select is((select purpose from dashboard_private.desk_handoffs where id=pg_temp.desk_id(303)),'class',
 'no cleanup in another branch');
select ok((select purpose is null from dashboard_private.desk_handoffs where id=pg_temp.desk_id(304)),
 'a disabled but unexpired device keeps its replay fence, with no expired purpose');
select ok(exists (select from dashboard_private.desk_handoffs where id=(select id from desk_proof))
 and exists (select from dashboard_private.desk_handoffs where id=(select id from expired_proof)),
 'acknowledged and expired replay fences both survive new activity');
set local role authenticated;
select pg_temp.desk_login(1);
select is(public.desk_management_inbox_v1('본관',pg_temp.desk_id(302)), '{"status":"acknowledged"}'::jsonb,
 'pending item is still confirmable by its branch after the tablet expires');
reset role;
select dashboard_private.prune_desk_handoffs_v2('본관');
select ok(exists(select from dashboard_private.desk_handoffs where id=pg_temp.desk_id(302)
 and purpose is null and acknowledged_at is not null),
 'confirmation on an expired tablet retains the receipt through the visit window');
select dashboard_private.prune_desk_handoffs_v2('별관');
select ok(not exists(select from dashboard_private.desk_handoffs where id=pg_temp.desk_id(303)),
 'owner can drain the retired branch without traffic');
insert into dashboard_private.desk_handoffs(device_id,site,visit_hash,purpose,created_at)
 select pg_temp.desk_id(24),'본관',sha256(uuid_send(pg_temp.desk_id(i))),'other',now()-interval '20 minutes'
 from generate_series(401,529) i;
select dashboard_private.prune_desk_handoffs_v2('본관');
select is((select count(*)::int from dashboard_private.desk_handoffs
 where device_id=pg_temp.desk_id(24) and created_at<=now()-interval '15 minutes'),1,
 'one sweep is capped at 128 rows per phase and branch');
select dashboard_private.prune_desk_handoffs_v1();
select is((select count(*)::int from dashboard_private.desk_handoffs
 where device_id=pg_temp.desk_id(24) and created_at<=now()-interval '15 minutes'),0,
 'a later owner sweep drains the bounded tail');
select ok(not exists(select from dashboard_private.desk_handoffs where visitor_name is not null),
 'no visitor identity survives any path');
select * from finish();
rollback;
