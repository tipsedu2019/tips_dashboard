-- Read-only release prerequisite. This migration creates no schedule, grant,
-- extension, function, or record. See the separately approved operator SQL.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '5s';
set local search_path = '';

do $desk_retention_prerequisite$
declare
  v_prune regprocedure;
begin
  if current_user <> 'postgres'
    or not exists (select from pg_catalog.pg_extension where extname = 'pg_cron')
    or pg_catalog.to_regclass('cron.job') is null then
    raise exception 'desk_retention_prerequisites_missing' using errcode = '55000';
  end if;
  v_prune := pg_catalog.to_regprocedure('dashboard_private.prune_desk_handoffs_v1()');
  if not exists (
      select from pg_catalog.pg_proc p
      where p.oid = v_prune and p.proowner = current_user::regrole
        and not p.prosecdef and p.proconfig = array['search_path=""']
        and pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
          pg_catalog.pg_get_functiondef(p.oid), 'UTF8')), 'hex') = 'eadbdc98df008c6c3f37dedc9f15832944bef99da0fb6a31f2ccd03a8070c991'
        and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
        and not pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
        and not pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE')
        and not exists (
          select from pg_catalog.aclexplode(coalesce(p.proacl, pg_catalog.acldefault('f', p.proowner))) a
          where a.privilege_type = 'EXECUTE' and a.grantee <> p.proowner
        )
    ) then
    raise exception 'desk_retention_target_drift' using errcode = '55000';
  end if;
end
$desk_retention_prerequisite$;
commit;
