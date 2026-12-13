begin;
set local role postgres;
set local search_path = extensions, public;
create extension if not exists pgtap with schema extensions;

create or replace function pg_temp.registration_workflow_function_boundary_is_exact(
  p_function pg_catalog.regprocedure
)
returns boolean
language sql
stable
set search_path = ''
as $$
  select
    pg_catalog.pg_get_userbyid(procedure.proowner) = 'postgres'
    and pg_catalog.cardinality(procedure.proconfig) = 1
    and procedure.proconfig[1] = any (array['search_path=', 'search_path=""'])
    and not pg_catalog.has_function_privilege('public', procedure.oid, 'EXECUTE')
    and not pg_catalog.has_function_privilege('anon', procedure.oid, 'EXECUTE')
    and not pg_catalog.has_function_privilege('service_role', procedure.oid, 'EXECUTE')
    and (
      select
        pg_catalog.count(*) = 2
        and pg_catalog.count(*) filter (
          where (
            case
              when acl.grantee = 0 then 'PUBLIC'
              else pg_catalog.pg_get_userbyid(acl.grantee)::text
            end
          ) in ('postgres', 'authenticated')
          and pg_catalog.pg_get_userbyid(acl.grantor)::text = 'postgres'
          and acl.privilege_type = 'EXECUTE'
          and not acl.is_grantable
        ) = 2
      from pg_catalog.aclexplode(
        coalesce(
          procedure.proacl,
          pg_catalog.acldefault('f', procedure.proowner)
        )
      ) acl
    )
  from pg_catalog.pg_proc procedure
  where procedure.oid = p_function;
$$;

select plan(34);

select ok(
  pg_catalog.to_regprocedure('public.set_registration_workflow_status_v1(uuid,text,integer,text)') is not null,
  'public registration workflow status wrapper exists with its exact signature'
);

select ok(
  pg_catalog.to_regprocedure('dashboard_private.set_registration_workflow_status_v1_impl(uuid,text,integer,text)') is not null,
  'private registration workflow status implementation exists with its exact signature'
);

select ok(
  pg_catalog.strpos(
    pg_catalog.pg_get_functiondef(pg_catalog.to_regprocedure('public.set_registration_workflow_status_v1(uuid,text,integer,text)')),
    'dashboard_private.set_registration_workflow_status_v1_impl'
  ) > 0,
  'public wrapper delegates to the private implementation'
);

select is(
  (
    select not procedure.prosecdef
    from pg_catalog.pg_proc procedure
    where procedure.oid = pg_catalog.to_regprocedure('public.set_registration_workflow_status_v1(uuid,text,integer,text)')
  ),
  true,
  'public wrapper remains security invoker'
);

select is(
  (
    select procedure.prosecdef
    from pg_catalog.pg_proc procedure
    where procedure.oid = pg_catalog.to_regprocedure('dashboard_private.set_registration_workflow_status_v1_impl(uuid,text,integer,text)')
  ),
  true,
  'private implementation remains security definer'
);

select is(
  (
    select pg_catalog.pg_get_userbyid(procedure.proowner)
    from pg_catalog.pg_proc procedure
    where procedure.oid = pg_catalog.to_regprocedure('public.set_registration_workflow_status_v1(uuid,text,integer,text)')
  ),
  'postgres',
  'public wrapper remains owned by postgres'
);

select is(
  (
    select pg_catalog.pg_get_userbyid(procedure.proowner)
    from pg_catalog.pg_proc procedure
    where procedure.oid = pg_catalog.to_regprocedure('dashboard_private.set_registration_workflow_status_v1_impl(uuid,text,integer,text)')
  ),
  'postgres',
  'private implementation remains owned by postgres'
);

select ok(
  (
    select
      pg_catalog.cardinality(procedure.proconfig) = 1
      and procedure.proconfig[1] = any (array['search_path=', 'search_path=""'])
    from pg_catalog.pg_proc procedure
    where procedure.oid = pg_catalog.to_regprocedure('public.set_registration_workflow_status_v1(uuid,text,integer,text)')
  ),
  'public wrapper has exactly one empty search_path setting'
);

select ok(
  (
    select
      pg_catalog.cardinality(procedure.proconfig) = 1
      and procedure.proconfig[1] = any (array['search_path=', 'search_path=""'])
    from pg_catalog.pg_proc procedure
    where procedure.oid = pg_catalog.to_regprocedure('dashboard_private.set_registration_workflow_status_v1_impl(uuid,text,integer,text)')
  ),
  'private implementation has exactly one empty search_path setting'
);

select ok(
  (
    select
      pg_catalog.count(*) = 2
      and pg_catalog.count(*) filter (
        where pg_catalog.pg_get_userbyid(acl.grantee)::text in ('postgres', 'authenticated')
          and pg_catalog.pg_get_userbyid(acl.grantor)::text = 'postgres'
          and acl.privilege_type = 'EXECUTE'
          and not acl.is_grantable
      ) = 2
    from pg_catalog.pg_proc procedure
    cross join lateral pg_catalog.aclexplode(
      coalesce(procedure.proacl, pg_catalog.acldefault('f', procedure.proowner))
    ) acl
    where procedure.oid = pg_catalog.to_regprocedure(
      'public.set_registration_workflow_status_v1(uuid,text,integer,text)'
    )
  ),
  'public wrapper has only direct non-grantable postgres and authenticated EXECUTE ACL rows'
);

select ok(
  (
    select
      pg_catalog.count(*) = 2
      and pg_catalog.count(*) filter (
        where pg_catalog.pg_get_userbyid(acl.grantee)::text in ('postgres', 'authenticated')
          and pg_catalog.pg_get_userbyid(acl.grantor)::text = 'postgres'
          and acl.privilege_type = 'EXECUTE'
          and not acl.is_grantable
      ) = 2
    from pg_catalog.pg_proc procedure
    cross join lateral pg_catalog.aclexplode(
      coalesce(procedure.proacl, pg_catalog.acldefault('f', procedure.proowner))
    ) acl
    where procedure.oid = pg_catalog.to_regprocedure(
      'dashboard_private.set_registration_workflow_status_v1_impl(uuid,text,integer,text)'
    )
  ),
  'private implementation has only direct non-grantable postgres and authenticated EXECUTE ACL rows'
);

select ok(
  not exists (
    select 1
    from (
      values
        ('public.set_registration_workflow_status_v1(uuid,text,integer,text)'::text, 'public'::text),
        ('public.set_registration_workflow_status_v1(uuid,text,integer,text)'::text, 'anon'::text),
        ('public.set_registration_workflow_status_v1(uuid,text,integer,text)'::text, 'service_role'::text),
        ('dashboard_private.set_registration_workflow_status_v1_impl(uuid,text,integer,text)'::text, 'public'::text),
        ('dashboard_private.set_registration_workflow_status_v1_impl(uuid,text,integer,text)'::text, 'anon'::text),
        ('dashboard_private.set_registration_workflow_status_v1_impl(uuid,text,integer,text)'::text, 'service_role'::text)
    ) boundary(function_name, role_name)
    where pg_catalog.has_function_privilege(
      boundary.role_name::pg_catalog.name,
      pg_catalog.to_regprocedure(boundary.function_name),
      'EXECUTE'
    )
  ),
  'PUBLIC, anon, and service_role cannot execute either registration workflow function'
);

select ok(
  pg_catalog.strpos(
    pg_catalog.pg_get_functiondef(pg_catalog.to_regprocedure('public.set_registration_workflow_status_v1(uuid,text,integer,text)')),
    '40001'
  ) = 0,
  'public wrapper does not manually raise SQLSTATE 40001'
);

select ok(
  pg_catalog.strpos(
    pg_catalog.pg_get_functiondef(pg_catalog.to_regprocedure('dashboard_private.set_registration_workflow_status_v1_impl(uuid,text,integer,text)')),
    '40001'
  ) = 0,
  'private implementation does not manually raise SQLSTATE 40001'
);

select ok(
  pg_catalog.strpos(
    pg_catalog.pg_get_functiondef(pg_catalog.to_regprocedure('dashboard_private.set_registration_workflow_status_v1_impl(uuid,text,integer,text)')),
    'registration_workflow_status_refresh_required'
  ) > 0
  and pg_catalog.strpos(
    pg_catalog.pg_get_functiondef(pg_catalog.to_regprocedure('dashboard_private.set_registration_workflow_status_v1_impl(uuid,text,integer,text)')),
    '23514'
  ) > 0,
  'private implementation maps stale revisions to registration_workflow_status_refresh_required with 23514'
);

select ok(
  pg_catalog.to_regprocedure('public.enter_registration_observation_v1(uuid,integer,text)') is not null,
  'public observation entry wrapper exists with its exact signature'
);

select ok(
  pg_catalog.to_regprocedure('dashboard_private.enter_registration_observation_v1_impl(uuid,integer,text)') is not null,
  'private observation entry implementation exists with its exact signature'
);

select ok(
  pg_catalog.strpos(
    pg_catalog.pg_get_functiondef(pg_catalog.to_regprocedure('public.enter_registration_observation_v1(uuid,integer,text)')),
    'dashboard_private.enter_registration_observation_v1_impl'
  ) > 0,
  'public observation entry wrapper delegates to the private implementation'
);

select is(
  (
    select not procedure.prosecdef
    from pg_catalog.pg_proc procedure
    where procedure.oid = pg_catalog.to_regprocedure('public.enter_registration_observation_v1(uuid,integer,text)')
  ),
  true,
  'public observation entry wrapper remains security invoker'
);

select is(
  (
    select procedure.prosecdef
    from pg_catalog.pg_proc procedure
    where procedure.oid = pg_catalog.to_regprocedure('dashboard_private.enter_registration_observation_v1_impl(uuid,integer,text)')
  ),
  true,
  'private observation entry implementation remains security definer'
);

select ok(
  pg_temp.registration_workflow_function_boundary_is_exact(
    'public.enter_registration_observation_v1(uuid,integer,text)'::pg_catalog.regprocedure
  ),
  'public observation entry wrapper preserves exact owner search path and ACL boundary'
);

select ok(
  pg_temp.registration_workflow_function_boundary_is_exact(
    'dashboard_private.enter_registration_observation_v1_impl(uuid,integer,text)'::pg_catalog.regprocedure
  ),
  'private observation entry implementation preserves exact owner search path and ACL boundary'
);

select ok(
  pg_catalog.strpos(
    pg_catalog.pg_get_functiondef(pg_catalog.to_regprocedure('dashboard_private.enter_registration_observation_v1_impl(uuid,integer,text)')),
    '40001'
  ) = 0,
  'private observation entry implementation does not manually raise SQLSTATE 40001'
);

select ok(
  pg_catalog.strpos(
    pg_catalog.pg_get_functiondef(pg_catalog.to_regprocedure('dashboard_private.enter_registration_observation_v1_impl(uuid,integer,text)')),
    'registration_observation_stale_revision'
  ) = 0
  and pg_catalog.strpos(
    pg_catalog.pg_get_functiondef(pg_catalog.to_regprocedure('dashboard_private.enter_registration_observation_v1_impl(uuid,integer,text)')),
    'set workflow_status'
  ) = 0,
  'private observation entry is a compatibility no-op without a workflow revision gate or status mutation'
);

savepoint public_execute_grant_mutation;
grant execute on function public.set_registration_workflow_status_v1(uuid, text, integer, text) to public;
select is(
  pg_temp.registration_workflow_function_boundary_is_exact(
    'public.set_registration_workflow_status_v1(uuid,text,integer,text)'::pg_catalog.regprocedure
  ),
  false,
  'exact function boundary rejects public execute grant'
);
rollback to savepoint public_execute_grant_mutation;

savepoint anon_execute_grant_mutation;
grant execute on function public.set_registration_workflow_status_v1(uuid, text, integer, text) to anon;
select is(
  pg_temp.registration_workflow_function_boundary_is_exact(
    'public.set_registration_workflow_status_v1(uuid,text,integer,text)'::pg_catalog.regprocedure
  ),
  false,
  'exact function boundary rejects anon execute grant'
);
rollback to savepoint anon_execute_grant_mutation;

savepoint wrapper_owner_mutation;
grant create on schema public to authenticated;
alter function public.set_registration_workflow_status_v1(uuid, text, integer, text)
  owner to authenticated;
select is(
  pg_temp.registration_workflow_function_boundary_is_exact(
    'public.set_registration_workflow_status_v1(uuid,text,integer,text)'::pg_catalog.regprocedure
  ),
  false,
  'exact function boundary rejects wrapper owner drift'
);
rollback to savepoint wrapper_owner_mutation;

savepoint wrapper_search_path_mutation;
alter function public.set_registration_workflow_status_v1(uuid, text, integer, text)
  set search_path = public;
select is(
  pg_temp.registration_workflow_function_boundary_is_exact(
    'public.set_registration_workflow_status_v1(uuid,text,integer,text)'::pg_catalog.regprocedure
  ),
  false,
  'exact function boundary rejects wrapper search path drift'
);
rollback to savepoint wrapper_search_path_mutation;

create function pg_temp.postdeploy_null_proconfig_boundary()
returns boolean
language sql
as $$
  select true;
$$;

select is(
  (
    select procedure.proconfig is null
    from pg_catalog.pg_proc procedure
    where procedure.oid = 'pg_temp.postdeploy_null_proconfig_boundary()'::pg_catalog.regprocedure
  ),
  true,
  'postdeploy exact empty search path fixture has NULL proconfig'
);

select is(
  (
    select (
      pg_catalog.cardinality(procedure.proconfig) = 1
      and procedure.proconfig[1] in ('search_path=', 'search_path=""')
    ) is distinct from true
    from pg_catalog.pg_proc procedure
    where procedure.oid = 'pg_temp.postdeploy_null_proconfig_boundary()'::pg_catalog.regprocedure
  ),
  true,
  'postdeploy exact empty search path boundary rejects NULL proconfig'
);

-- Exercise the actual v3 writer for a first explicit decline without
-- changing the other existing SQLSTATE or historical privilege assertions.
insert into auth.users(id, instance_id, aud, role, email, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('99430000-0000-4000-8000-000000000001','00000000-0000-0000-0000-000000000000',
  'authenticated','authenticated','consultation-decline-ci@example.invalid',now(),
  '{"provider":"email","providers":["email"]}'::jsonb,'{}'::jsonb,now(),now());
insert into public.profiles(id, role, name, email)
values ('99430000-0000-4000-8000-000000000001','admin','합성 관리자','consultation-decline-ci@example.invalid')
on conflict (id) do update set role=excluded.role, name=excluded.name, email=excluded.email;
insert into public.ops_tasks(id, title, type, status, priority, requested_by, student_name)
values ('99430000-0000-4000-8000-000000000010','합성 상담','registration','requested','normal',
  '99430000-0000-4000-8000-000000000001','합성 학생');
insert into public.ops_registration_details(task_id)
values ('99430000-0000-4000-8000-000000000010');
insert into public.ops_registration_subject_tracks(id, task_id, subject, pipeline_status,
  workflow_status, workflow_revision, workflow_status_entered_at)
values ('99430000-0000-4000-8000-000000000020','99430000-0000-4000-8000-000000000010','영어',
  'consultation_waiting','consultation_requested',1,now());
insert into public.ops_registration_consultations(id, track_id, mode, status, ready_at, ready_source)
values ('99430000-0000-4000-8000-000000000030','99430000-0000-4000-8000-000000000020','phone','waiting',now(),'inquiry');
create temp table registration_decline_receipt(response jsonb);
grant insert,select on registration_decline_receipt to authenticated;
select pg_catalog.set_config('request.jwt.claims',
  '{"sub":"99430000-0000-4000-8000-000000000001","role":"authenticated","email":"consultation-decline-ci@example.invalid"}', true);
select pg_catalog.set_config('request.jwt.claim.sub','99430000-0000-4000-8000-000000000001',true);
select pg_catalog.set_config('request.jwt.claim.role','authenticated',true);
set local role authenticated;
insert into registration_decline_receipt
select public.save_registration_consultation_progress_v3(id,'not_registered','합성',null,
  1,'registration-ci-explicit-decline',true,updated_at)
from public.ops_registration_consultations where id='99430000-0000-4000-8000-000000000030';
set local role postgres;
select is((select response->>'outcome' from registration_decline_receipt),'not_registered','decline saves the consultation outcome');
select is((select response->>'workflow_status' from registration_decline_receipt),'not_registered','same save advances to 미등록');
select is((select workflow_revision from public.ops_registration_subject_tracks
  where id='99430000-0000-4000-8000-000000000020'),2,'decline changes workflow revision exactly once');
select is((select workflow_status from public.ops_registration_subject_tracks
  where id='99430000-0000-4000-8000-000000000020'),'not_registered','decline status is persisted in the track');

select * from finish();
rollback;
