-- Owner-only operator SQL, not a migration or CI/deploy step.
-- Execute this exact file only after separate approval and an inactive app preflight.
begin isolation level serializable;
set local lock_timeout = '2s';
set local statement_timeout = '5s';
-- If catalog RLS would hide another owner's job, this transaction must error.
set local row_security = off;
set local search_path = '';

do $desk_retention$
declare
  v_name constant text := 'tips-desk-handoff-prune-v1';
  v_schedule constant text := '* * * * *';
  v_command constant text := 'set transaction_timeout = ''0''; set transaction_timeout = ''5s''; set statement_timeout = ''3s''; set lock_timeout = ''500ms''; select dashboard_private.prune_desk_handoffs_v1();';
  v_prune regprocedure;
  v_job_id bigint;
  v_count integer;
  v_exact boolean;
begin
  if current_user <> 'postgres'
    or pg_catalog.current_setting('transaction_isolation') is distinct from 'serializable'
    or not exists (select from pg_catalog.pg_extension where extname = 'pg_cron')
    or pg_catalog.current_database() is distinct from pg_catalog.current_setting('cron.database_name', true)
    or pg_catalog.to_regclass('cron.job') is null
    or pg_catalog.to_regprocedure('cron.schedule(text,text,text)') is null
    or pg_catalog.to_regprocedure('cron.unschedule(text)') is null
    or pg_catalog.current_setting('transaction_timeout', true) is null
    or pg_catalog.current_setting('cron.launch_active_jobs', true) is distinct from 'on'
    or not exists (select from pg_catalog.pg_stat_activity where backend_type = 'pg_cron launcher') then
    raise exception 'desk_retention_prerequisites_missing' using errcode = '55000';
  end if;
  v_prune := pg_catalog.to_regprocedure('dashboard_private.prune_desk_handoffs_v1()');
  if not pg_catalog.has_schema_privilege(current_user, 'cron', 'USAGE')
    or not pg_catalog.has_table_privilege(current_user, 'cron.job', 'SELECT')
    or not pg_catalog.has_function_privilege(current_user, 'cron.schedule(text,text,text)', 'EXECUTE')
    or not pg_catalog.has_function_privilege(current_user, 'cron.unschedule(text)', 'EXECUTE') then
    raise exception 'desk_retention_permission_drift' using errcode = '55000';
  end if;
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
  if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended(v_name, 0)) then
    raise exception 'desk_retention_schedule_busy' using errcode = '55000';
  end if;

  -- Do not upsert a conflicting named job, resurrect an intentionally paused
  -- schedule, or create a second schedule for the same private function.
  select count(*), bool_and(j.jobname = v_name and j.username = current_user
    and j.database = pg_catalog.current_database() and j.schedule = v_schedule
    and j.command = v_command and j.active)
    into v_count, v_exact
  from cron.job j
  where j.jobname = v_name or pg_catalog.strpos(pg_catalog.lower(j.command), 'prune_desk_handoffs_v1') > 0;
  if v_count > 0 then
    if v_count <> 1 or v_exact is distinct from true then
      raise exception 'desk_retention_schedule_conflict' using errcode = '55000';
    end if;
    return;
  end if;

  select cron.schedule(v_name, v_schedule, v_command) into strict v_job_id;
  if not exists (
    select from cron.job j where j.jobid = v_job_id and j.jobname = v_name
      and j.username = current_user and j.database = pg_catalog.current_database()
      and j.schedule = v_schedule and j.command = v_command and j.active
  ) then
    raise exception 'desk_retention_schedule_postcondition_failed' using errcode = '55000';
  end if;
end
$desk_retention$;
commit;
