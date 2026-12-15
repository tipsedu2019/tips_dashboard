-- Restore the old UI first. Keep the additive read contract until scoped clients have drained.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';
set local search_path='';
do $helper$
begin
  if not exists (
    select from pg_proc where oid='dashboard_private.registration_list_scope_v2(jsonb,integer,integer,boolean)'::regprocedure
      and proowner='postgres'::regrole
      and proacl::text='{postgres=X/postgres,authenticated=X/postgres}'
      and encode(sha256(convert_to(pg_get_functiondef(oid),'UTF8')),'hex')='a181bf0107d4b4dea1bc939e760e56e9a66271aa4a9bd89c22ab6dbf2c55fb3d'
  ) then raise exception 'registration_list_scope_helper_drift' using errcode='55000'; end if;
end
$helper$;
-- Install only exact, reviewed source replacements. No request text is executed.
do $guard$
declare
  kind integer;
  target regprocedure;
  before_sha text;
  after_sha text;
  acl text;
  definition text;
begin
  for kind,target,before_sha,after_sha,acl in values
    (1,'public.list_ops_task_numbered_page_v2(text,jsonb,integer,integer)'::regprocedure,
      '00f656f400b39fee1bcb4e0e63734d5259d864de7cfe591d4b278ff523477536','d4e17f74e207de773bb7a2d15886cee3c9badb6881048d5f7b1ab5e1c32626e1',
      '{postgres=X/postgres,authenticated=X/postgres}'),
    (1,'dashboard_private.list_ops_task_numbered_page_v2_common_impl_v1(text,jsonb,integer,integer)'::regprocedure,
      'd964674cff703f9e68292e22a12095440a1e5bfa743cf5a98d91cc71bc80b16a','938eed29cde5f098868c10a2aabfb4b1087a3bc86f8edfc0b43835f34355c729',
      '{postgres=X/postgres}'),
    (2,'dashboard_private.teacher_operational_numbered_v2(text,text,jsonb,integer,integer)'::regprocedure,
      '7018067803231e1ceedace0bb2bba08b58a1d92060ea993cbe24045956f36bfa','a3c9342a3a93f42e6a0e844224ccbbe39ba8063e93b62ff4662689f0f9855804',
      '{postgres=X/postgres,authenticated=X/postgres}'),
    (3,'dashboard_private.ops_registration_task_stats_v2(jsonb)'::regprocedure,
      '558364944aac60a08a7be352b3d7ac70138243019ec05a9cb800b9409247bc65','a47f8645b0b1f2ed1eb406a49346f4fbae3dd789bf37ba0dc7b2a91ecb89b80d',
      '{postgres=X/postgres,authenticated=X/postgres}')
  loop
    definition := pg_get_functiondef(target);
    if encode(sha256(convert_to(definition,'UTF8')),'hex') is distinct from before_sha
      or not exists (select from pg_proc where oid=target and proowner='postgres'::regrole and proacl::text=acl) then
      raise exception 'registration_list_scope_source_drift' using errcode='55000';
    end if;
    if kind=1 then
      definition := replace(definition,$old$  if p_type='registration' and p_filters ? 'registrationScope' then
    return dashboard_private.registration_list_scope_v2(p_filters,p_page,p_page_size,false);
  end if;
  perform dashboard_private.ops_task_page_assert_filters_v1(p_type,p_filters);$old$,$new$  perform dashboard_private.ops_task_page_assert_filters_v1(p_type,p_filters);$new$);
    elsif kind=2 then
      definition := replace(definition,$old$    -- Scoped reads run this same teacher assertion on the five keys after validating the scope.
    if not coalesce(p_type='registration' and p_filters ? 'registrationScope',false) then
      perform dashboard_private.assert_teacher_operational_filters_v1(p_type,p_filters);
    end if;$old$,$new$    perform dashboard_private.assert_teacher_operational_filters_v1(p_type,p_filters);$new$);
    elsif kind=3 then
      definition := replace(definition,$old$  select case when p_filters ? 'registrationScope' then
    dashboard_private.registration_list_scope_v2(p_filters,null,null,true)
  else (
  with asserted as materialized ($old$,$new$  with asserted as materialized ($new$);
    end if;
    if kind=3 then
      definition := replace(definition,$old$    'facets', '{}'::jsonb
  )
  ) end$old$,$new$    'facets', '{}'::jsonb
  )$new$);
    end if;
    if encode(sha256(convert_to(definition,'UTF8')),'hex') is distinct from after_sha then
      raise exception 'registration_list_scope_anchor_drift' using errcode='55000';
    end if;
    execute definition;
    if encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex') is distinct from after_sha then
      raise exception 'registration_list_scope_result_drift' using errcode='55000';
    end if;
  end loop;
end
$guard$;
drop function dashboard_private.registration_list_scope_v2(jsonb,integer,integer,boolean);
commit;
