begin;
set local search_path=extensions,public;
select plan(32);
create function pg_temp.sid(n int) returns uuid language sql immutable as $$
 select ('a1140000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid
$$;
create function pg_temp.challenge() returns text language sql immutable as $$
 select translate(rtrim(encode(sha256(convert_to(repeat('v',43),'UTF8')),'base64'),'='),'+/','-_')
$$;
insert into auth.users(id,instance_id,aud,role,email) values
 (pg_temp.sid(1),'00000000-0000-0000-0000-000000000000','authenticated','authenticated','independent-session-test1@example.invalid'),
 (pg_temp.sid(2),'00000000-0000-0000-0000-000000000000','authenticated','authenticated','independent-session-test2@example.invalid');
insert into public.profiles(id,role,name) values
 (pg_temp.sid(1),'admin','Synthetic teacher'),(pg_temp.sid(2),'viewer','Synthetic non-staff') on conflict(id) do update set role=excluded.role,name=excluded.name;
insert into public.teacher_catalogs(id,name,subjects,profile_id,dashboard_role)
 select pg_temp.sid(3),'Synthetic catalog',array['영어'],pg_temp.sid(1),'teacher'
 where not exists(select 1 from public.teacher_catalogs where profile_id=pg_temp.sid(1));
-- Auth sign-up initially creates a linked catalog in viewer state; model the authorized
-- staff activation explicitly rather than relying on the fixture's INSERT default.
update public.teacher_catalogs set dashboard_role='teacher', is_visible=false, subjects=array['영어']
 where profile_id=pg_temp.sid(1);
insert into auth.sessions(id,user_id) values (pg_temp.sid(101),pg_temp.sid(1)),(pg_temp.sid(102),pg_temp.sid(2));
insert into auth.refresh_tokens(instance_id,user_id,token,session_id,revoked) values
 ('00000000-0000-0000-0000-000000000000',pg_temp.sid(1)::text,'bridge_fixture_1',pg_temp.sid(101),false),
 ('00000000-0000-0000-0000-000000000000',pg_temp.sid(2)::text,'bridge_fixture_2',pg_temp.sid(102),false);
insert into dashboard_private.independent_app_callers(audience,credential_sha256,active)
 values('vocab',sha256(convert_to(repeat('k',43),'UTF8')),true);
create temp table bridge_proof(code text,receipt jsonb,expected_catalogs jsonb);
insert into bridge_proof(expected_catalogs)
 select jsonb_build_array(id) from public.teacher_catalogs where profile_id=pg_temp.sid(1);
grant select,insert,update on bridge_proof to anon,authenticated;
select ok(not has_table_privilege('anon','dashboard_private.independent_app_codes','select'),'anon has no access to code table');
select ok(not has_table_privilege('authenticated','dashboard_private.retest_eligible_staff_candidate','select'),'browser cannot read the private team cohort');
select ok(not has_function_privilege('authenticated','dashboard_private.capture_retest_projection_v1()','execute'),'browser cannot publish staff scope');
select ok(not has_function_privilege('service_role','dashboard_private.stage_retest_projection_seed_candidate(uuid,text,jsonb)','execute'),'unscoped service role cannot stage historical identities');

set local role authenticated;
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.sid(1),'session_id',pg_temp.sid(101),'role','authenticated')::text,true);
select is(auth.uid(),pg_temp.sid(1),'canonical JWT supplies subject');
select is(auth.jwt()->>'session_id',pg_temp.sid(101)::text,'canonical JWT supplies session');
select throws_ok($$select public.issue_independent_app_code_v1('vocab',pg_temp.challenge(),pg_temp.sid(2))$$,
 '42501','independent_app_access_denied','cannot issue for a different staff identity');
select throws_ok($$select public.issue_independent_app_code_v1('calendar',pg_temp.challenge(),pg_temp.sid(1))$$,
 '42501','independent_app_access_denied','only the vocabulary audience is allowed');
select throws_ok($$select public.redeem_independent_app_code_v1('vocab',repeat('c',43),repeat('v',43),repeat('k',43))$$,
 '42501','permission denied for function redeem_independent_app_code_v1','authenticated browser role cannot redeem');
update bridge_proof set code=public.issue_independent_app_code_v1('vocab',pg_temp.challenge(),pg_temp.sid(1));
select is(length((select code from bridge_proof)),43,'live scoped teacher receives one code');
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.sid(2),'session_id',pg_temp.sid(102),'role','authenticated')::text,true);
select throws_ok($$select public.issue_independent_app_code_v1('vocab',pg_temp.challenge(),pg_temp.sid(2))$$,
 '42501','independent_app_access_denied','non-staff profile denied');

reset role;
select set_config('request.jwt.claims','{"role":"anon"}',true);
set local role anon;
select throws_ok($$select public.issue_independent_app_code_v1('vocab',pg_temp.challenge(),pg_temp.sid(1))$$,
 '42501','permission denied for function issue_independent_app_code_v1','anon cannot issue');
select ok(public.redeem_independent_app_code_v1('vocab',(select code from bridge_proof),repeat('w',43),repeat('k',43)) is null,'wrong verifier denied');
select ok(public.redeem_independent_app_code_v1('vocab',(select code from bridge_proof),repeat('v',43),repeat('l',43)) is null,'wrong caller credential denied');
update bridge_proof set receipt=public.redeem_independent_app_code_v1('vocab',code,repeat('v',43),repeat('k',43));
select is((select receipt->>'role' from bridge_proof),'admin','hidden English catalog and Dashboard admin enter as admin');
select is((select receipt->'teacherCatalogIds' from bridge_proof),'[]'::jsonb,'admin does not carry teacher catalog links');
select isnt((select receipt->>'sessionId' from bridge_proof),pg_temp.sid(101)::text,'backend grant does not expose the Auth session ID');
select ok(public.redeem_independent_app_code_v1('vocab',(select code from bridge_proof),repeat('v',43),repeat('k',43)) is null,'code can be redeemed only once');
select is(public.inspect_independent_app_session_v1('vocab',(select (receipt->>'sessionId')::uuid from bridge_proof),repeat('k',43)),(select receipt from bridge_proof),'live grant can be inspected only through the backend');
reset role;
update auth.refresh_tokens set revoked=true where session_id=pg_temp.sid(101);
set local role anon;
select ok(public.inspect_independent_app_session_v1('vocab',(select (receipt->>'sessionId')::uuid from bridge_proof),repeat('k',43)) is null,'revoking the live source session invalidates the downstream grant');
reset role;
update auth.refresh_tokens set revoked=false where session_id=pg_temp.sid(101);
update public.teacher_catalogs set subjects=array['수학'] where profile_id=pg_temp.sid(1);
set local role anon;
select ok(public.inspect_independent_app_session_v1('vocab',(select (receipt->>'sessionId')::uuid from bridge_proof),repeat('k',43)) is null,
 'Dashboard subject change ends existing retest access');
reset role;
set local role authenticated;
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.sid(1),'session_id',pg_temp.sid(101),'role','authenticated')::text,true);
select throws_ok($$select public.issue_independent_app_code_v1('vocab',pg_temp.challenge(),pg_temp.sid(1))$$,
 '42501','independent_app_access_denied','Dashboard admin in another team cannot open retest');
reset role;
update public.profiles set role='assistant' where id=pg_temp.sid(1);
set local role authenticated;
select throws_ok($$select public.issue_independent_app_code_v1('vocab',pg_temp.challenge(),pg_temp.sid(1))$$,
 '42501','independent_app_access_denied','assistant role in an explicitly different team is denied');
reset role;
update public.profiles set role='admin' where id=pg_temp.sid(1);
update public.teacher_catalogs set subjects=array['조교'] where profile_id=pg_temp.sid(1);
set local role authenticated;
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.sid(1),'session_id',pg_temp.sid(101),'role','authenticated')::text,true);
select throws_ok($$select public.issue_independent_app_code_v1('vocab',pg_temp.challenge(),pg_temp.sid(1))$$,
 '42501','independent_app_access_denied','Dashboard admin with assistant catalog tag is denied');
reset role;
update public.profiles set teacher_catalog_id=null, role='admin' where id=pg_temp.sid(2);
delete from public.teacher_catalogs where profile_id=pg_temp.sid(2);
set local role authenticated;
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.sid(2),'session_id',pg_temp.sid(102),'role','authenticated')::text,true);
select throws_ok($$select public.issue_independent_app_code_v1('vocab',pg_temp.challenge(),pg_temp.sid(2))$$,
 '42501','independent_app_access_denied','teamless Dashboard admin is denied');
reset role;
update public.profiles set role='viewer' where id=pg_temp.sid(2);
update public.profiles set role='admin' where id=pg_temp.sid(1);
update public.teacher_catalogs set subjects=array['관리팀'] where profile_id=pg_temp.sid(1);
set local role authenticated;
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.sid(1),'session_id',pg_temp.sid(101),'role','authenticated')::text,true);
update bridge_proof set code=public.issue_independent_app_code_v1('vocab',pg_temp.challenge(),pg_temp.sid(1));
reset role;
set local role anon;
update bridge_proof set receipt=public.redeem_independent_app_code_v1('vocab',code,repeat('v',43),repeat('k',43));
select is((select receipt->>'role' from bridge_proof),'admin','management team admin enters as admin');
select is((select receipt->'teacherCatalogIds' from bridge_proof),'[]'::jsonb,'management team admin does not carry teacher catalog links');
reset role;
update public.profiles set role='teacher' where id=pg_temp.sid(1);
update public.teacher_catalogs set subjects=array['영어'] where profile_id=pg_temp.sid(1);
set local role authenticated;
update bridge_proof set code=public.issue_independent_app_code_v1('vocab',pg_temp.challenge(),pg_temp.sid(1));
reset role;
set local role anon;
update bridge_proof set receipt=public.redeem_independent_app_code_v1('vocab',code,repeat('v',43),repeat('k',43));
select is((select receipt->>'role' from bridge_proof),'teacher','hidden English catalog teacher still enters as teacher');
select is((select receipt->'teacherCatalogIds' from bridge_proof),(select expected_catalogs from bridge_proof),'teacher keeps linked English catalog IDs');
reset role;
update public.profiles set role='staff' where id=pg_temp.sid(1);
update public.teacher_catalogs set subjects=array['관리팀'] where profile_id=pg_temp.sid(1);
set local role authenticated;
update bridge_proof set code=public.issue_independent_app_code_v1('vocab',pg_temp.challenge(),pg_temp.sid(1));
reset role;
set local role anon;
update bridge_proof set receipt=public.redeem_independent_app_code_v1('vocab',code,repeat('v',43),repeat('k',43));
select is((select receipt->>'role' from bridge_proof),'assistant','management team opens an assistant session using its existing account');
select is((select receipt->'teacherCatalogIds' from bridge_proof),'[]'::jsonb,'assistant never inherits teacher links');
reset role;
update public.teacher_catalogs set subjects=array['수학'] where profile_id=pg_temp.sid(1);
set local role anon;
select ok(public.inspect_independent_app_session_v1('vocab',(select (receipt->>'sessionId')::uuid from bridge_proof),repeat('k',43)) is null,
 'management team departure ends existing assistant access');
reset role;
select * from finish();
rollback;
