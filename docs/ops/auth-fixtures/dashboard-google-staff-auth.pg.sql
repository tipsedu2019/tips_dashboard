\set ON_ERROR_STOP on
begin;
insert into auth.users values
 ('00000000-0000-4000-8000-000000000001', 'fixture@gmail.com',now(),null);
insert into public.profiles values
 ('00000000-0000-4000-8000-000000000001','fixture@gmail.com','teacher');
insert into auth.identities values
 ('00000000-0000-4000-8000-000000000001','google','{"email":"fixture@gmail.com","email_verified":true}');
create function pg_temp.access_event(method text) returns jsonb language sql as $$
 select jsonb_build_object('user_id','00000000-0000-4000-8000-000000000001','authentication_method',method,
 'claims','{"sub":"00000000-0000-4000-8000-000000000001","amr":[{"method":"oauth"}]}'::jsonb)
$$;
do $$begin
 if has_function_privilege('anon','public.dashboard_google_staff_token_v1(jsonb)','EXECUTE')
 or has_function_privilege('authenticated','public.dashboard_reject_new_google_user_v1(jsonb)','EXECUTE')
 or not has_function_privilege('supabase_auth_admin','public.dashboard_google_staff_token_v1(jsonb)','EXECUTE')
 then raise exception 'unexpected ACL'; end if;
end$$;
set local role supabase_auth_admin;
do $$begin
 if public.dashboard_google_staff_token_v1(pg_temp.access_event('oauth')) <> pg_temp.access_event('oauth')
 or public.dashboard_google_staff_token_v1(pg_temp.access_event('token_refresh')) <> pg_temp.access_event('token_refresh')
 or public.dashboard_reject_new_google_user_v1('{"user":{"app_metadata":{"provider":"email"}}}') <> '{}'
 or not public.dashboard_reject_new_google_user_v1('{"user":{"app_metadata":{"provider":"google"}}}') ? 'error'
 then raise exception 'initial OAuth, refresh or signup contract differs'; end if;
end$$;
reset role;
update public.profiles set role='viewer';
set local role supabase_auth_admin;
do $$begin
 if not public.dashboard_google_staff_token_v1(pg_temp.access_event('oauth')) ? 'error'
 or not public.dashboard_google_staff_token_v1(pg_temp.access_event('token_refresh')) ? 'error'
 or public.dashboard_google_staff_token_v1(pg_temp.access_event('password')) <> pg_temp.access_event('password')
 or public.dashboard_google_staff_token_v1(pg_temp.access_event('recovery')) <> pg_temp.access_event('recovery')
 or public.dashboard_google_staff_token_v1(jsonb_set(pg_temp.access_event('token_refresh'),'{claims,amr}','[{"method":"password"}]'))
    ? 'error'
 then raise exception 'inactive actor or fallback contract differs'; end if;
end$$;
reset role;
update public.profiles set role='staff', email='other@gmail.com';
do $$begin
 if not public.dashboard_google_staff_token_v1(pg_temp.access_event('oauth')) ? 'error'
 then raise exception 'email mismatch accepted'; end if;
end$$;
update public.profiles set email='fixture@gmail.com';
update auth.identities set identity_data=jsonb_set(identity_data,'{email_verified}','false');
do $$begin
 if not public.dashboard_google_staff_token_v1(pg_temp.access_event('oauth')) ? 'error'
 then raise exception 'unverified Google identity accepted'; end if;
end$$;
update auth.identities set identity_data=jsonb_set(identity_data,'{email_verified}','true');
update auth.users set banned_until=now()+interval '1 hour';
do $$begin
 if not public.dashboard_google_staff_token_v1(pg_temp.access_event('oauth')) ? 'error'
 then raise exception 'banned employee accepted'; end if;
end$$;
rollback;
\echo ISOLATED_GOOGLE_AUTH_HOOK_FIXTURE_PASSED
