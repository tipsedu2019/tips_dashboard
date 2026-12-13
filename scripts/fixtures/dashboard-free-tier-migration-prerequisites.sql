do $isolated_fixture$
begin
  if exists (select 1 from public.class_schedule_sync_groups limit 1) then
    raise exception 'isolated_supabase_db_prerequisite_state_not_empty' using errcode = '55000';
  end if;
  insert into public.class_schedule_sync_groups (id, name, sort_order, is_default)
  values ('00000000-0000-4000-8000-000000000001'::uuid, 'Isolated schema contract default period', 0, true);
  if (select count(*) from public.class_schedule_sync_groups) <> 1
    or not exists (
      select 1
      from public.class_schedule_sync_groups
      where id = '00000000-0000-4000-8000-000000000001'::uuid
        and name = 'Isolated schema contract default period'
        and sort_order = 0
        and is_default
    ) then
    raise exception 'isolated_supabase_db_prerequisite_postcondition_failed' using errcode = '55000';
  end if;
end
$isolated_fixture$;

-- Isolated fixture only. Supabase CLI 2.115.0 revokes the historical default
-- EXECUTE grants on new public functions. The archived legacy wrapper's source
-- expressly restores authenticated, but not the existing deployed service grant.
-- Represent just that known historical ACL; never opt in to broad auto-exposure.
do $isolated_legacy_level_result_acl$
declare
  v_oid oid := pg_catalog.to_regprocedure('public.save_registration_level_test_result_v1(uuid,text,text,text)');
  v_acl text;
  v_deployed_acl constant text := '{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}';
begin
  if not exists (
    select from public.class_schedule_sync_groups
    where id='00000000-0000-4000-8000-000000000001'::uuid
      and name='Isolated schema contract default period' and is_default
  ) then
    raise exception 'isolated_registration_legacy_acl_fixture_required' using errcode='55000';
  end if;
  select proacl::text into v_acl
  from pg_catalog.pg_proc
  where oid=v_oid and pg_catalog.pg_get_userbyid(proowner)='postgres'
    and not prosecdef and proconfig=array['search_path=""']::text[]
    and pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_functiondef(oid),'UTF8')),'hex')
        ='737feac6ed9a9e5986cf0036453151588a7bd5f0344a607e9915c54cd22d119d';
  if not found or v_acl is null
    or v_acl not in ('{postgres=X/postgres,authenticated=X/postgres}', v_deployed_acl)
    or not pg_catalog.has_function_privilege('authenticated',v_oid,'EXECUTE')
    or pg_catalog.has_function_privilege('anon',v_oid,'EXECUTE')
    or pg_catalog.has_function_privilege('service_role',v_oid,'EXECUTE') is distinct from (v_acl=v_deployed_acl) then
    raise exception 'isolated_registration_legacy_acl_predecessor_drift' using errcode='55000';
  end if;
  if v_acl<>v_deployed_acl then
    grant execute on function public.save_registration_level_test_result_v1(uuid,text,text,text) to service_role;
  end if;
  if (select proacl::text from pg_catalog.pg_proc where oid=v_oid) is distinct from v_deployed_acl
    or not pg_catalog.has_function_privilege('authenticated',v_oid,'EXECUTE')
    or pg_catalog.has_function_privilege('anon',v_oid,'EXECUTE')
    or not pg_catalog.has_function_privilege('service_role',v_oid,'EXECUTE') then
    raise exception 'isolated_registration_legacy_acl_parity_failed' using errcode='55000';
  end if;
end
$isolated_legacy_level_result_acl$;
