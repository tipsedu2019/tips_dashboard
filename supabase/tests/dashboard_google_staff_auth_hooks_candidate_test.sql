-- Explicit isolated runner only; apply the pending migration first.
begin;
select plan(20);
insert into auth.users(id,email,email_confirmed_at,banned_until) values
 ('00000000-0000-4000-8000-000000000001','eligible@gmail.com',now(),null),
 ('00000000-0000-4000-8000-000000000002','pending@gmail.com',null,null),
 ('00000000-0000-4000-8000-000000000003','viewer@gmail.com',now(),null),
 ('00000000-0000-4000-8000-000000000004','banned@gmail.com',now(),now()+interval '1 hour');
insert into public.profiles(id,email,role) values
 ('00000000-0000-4000-8000-000000000001','eligible@gmail.com','teacher'),
 ('00000000-0000-4000-8000-000000000002','pending@gmail.com','staff'),
 ('00000000-0000-4000-8000-000000000003','viewer@gmail.com','viewer'),
 ('00000000-0000-4000-8000-000000000004','banned@gmail.com','staff');
create function pg_temp.access_event(method text, amr text default 'oauth') returns jsonb
language sql as $$
 select jsonb_build_object('user_id','00000000-0000-4000-8000-000000000001','authentication_method',method,
 'claims',jsonb_build_object('sub','00000000-0000-4000-8000-000000000001','amr',jsonb_build_array(jsonb_build_object('method',amr))))
$$;
select ok(not has_function_privilege('anon','public.dashboard_google_staff_token_v1(jsonb)','EXECUTE'),'anon cannot execute token hook');
select ok(not has_function_privilege('authenticated','public.dashboard_reject_new_google_user_v1(jsonb)','EXECUTE'),'browser cannot execute signup hook');
select ok(not has_function_privilege('authenticated','public.dashboard_guard_google_identity_link_v1()','EXECUTE'),'browser cannot execute link guard');
select ok(has_function_privilege('supabase_auth_admin','public.dashboard_google_staff_token_v1(jsonb)','EXECUTE'),'Auth can execute token hook');
select ok(has_function_privilege('supabase_auth_admin','public.dashboard_reject_new_google_user_v1(jsonb)','EXECUTE'),'Auth can execute signup hook');
select is(public.dashboard_reject_new_google_user_v1('{"user":{"app_metadata":{"provider":"email"}}}'),'{}'::jsonb,'legacy email signup stays unchanged');
select ok(public.dashboard_reject_new_google_user_v1('{"user":{"app_metadata":{"provider":"google"}}}') ? 'error','new Google account denied');
select throws_ok($$insert into auth.identities(user_id,provider,provider_id,identity_data) values
 ('00000000-0000-4000-8000-000000000002','google','fixture-subject-1','{"email":"pending@gmail.com","email_verified":true}')$$,
 '42501','dashboard_google_link_not_eligible','reject before OAuth can confirm an unconfirmed employee');
select is((select email_confirmed_at from auth.users where email='pending@gmail.com'),null::timestamptz,'account remains unconfirmed');
select throws_ok($$insert into auth.identities(user_id,provider,provider_id,identity_data) values
 ('00000000-0000-4000-8000-000000000003','google','fixture-subject-2','{"email":"viewer@gmail.com","email_verified":true}')$$,
 '42501','dashboard_google_link_not_eligible','viewer cannot link Google');
select throws_ok($$insert into auth.identities(user_id,provider,provider_id,identity_data) values
 ('00000000-0000-4000-8000-000000000004','google','fixture-subject-3','{"email":"banned@gmail.com","email_verified":true}')$$,
 '42501','dashboard_google_link_not_eligible','banned employee cannot link Google');
select throws_ok($$insert into auth.identities(user_id,provider,provider_id,identity_data) values
 ('00000000-0000-4000-8000-000000000001','google','fixture-subject-4','{"email":"eligible@gmail.com","email_verified":false}')$$,
 '42501','dashboard_google_link_not_eligible','unverified Google identity cannot link');
select lives_ok($$insert into auth.identities(user_id,provider,provider_id,identity_data) values
 ('00000000-0000-4000-8000-000000000001','google','fixture-subject-5','{"email":"eligible@gmail.com","email_verified":true}')$$,'confirmed matching employee may link Google');
select is(public.dashboard_google_staff_token_v1(pg_temp.access_event('oauth')),pg_temp.access_event('oauth'),'eligible OAuth claims unchanged');
select is(public.dashboard_google_staff_token_v1(pg_temp.access_event('token_refresh')),pg_temp.access_event('token_refresh'),'eligible OAuth refresh unchanged');
update public.profiles set role='viewer' where email='eligible@gmail.com';
select ok(public.dashboard_google_staff_token_v1(pg_temp.access_event('oauth')) ? 'error','demotion rejects OAuth');
select ok(public.dashboard_google_staff_token_v1(pg_temp.access_event('token_refresh')) ? 'error','demotion rejects OAuth refresh');
select is(public.dashboard_google_staff_token_v1(pg_temp.access_event('password')),pg_temp.access_event('password'),'password unchanged');
select is(public.dashboard_google_staff_token_v1(pg_temp.access_event('recovery')),pg_temp.access_event('recovery'),'recovery unchanged');
select is(public.dashboard_google_staff_token_v1(pg_temp.access_event('token_refresh','password')),pg_temp.access_event('token_refresh','password'),'password refresh unchanged');
select * from finish();
rollback;
