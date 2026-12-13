-- Operator rollback. Not an active migration. Scope matches only the managed
-- Desk prune schedule. Never delete a handoff or cancel an in-flight worker.
begin isolation level serializable;
set local lock_timeout = '2s';
set local statement_timeout = '5s';
set local row_security = off;
set local search_path = '';

do $desk_retention_rollback$
declare
  v_name constant text := 'tips-desk-handoff-prune-v1';
  v_command constant text := 'set transaction_timeout = ''0''; set transaction_timeout = ''5s''; set statement_timeout = ''3s''; set lock_timeout = ''500ms''; select dashboard_private.prune_desk_handoffs_v1();';
  v_job record;
begin
  if current_user <> 'postgres'
    or pg_catalog.current_setting('transaction_isolation') is distinct from 'serializable'
    or pg_catalog.current_database() is distinct from pg_catalog.current_setting('cron.database_name', true)
    or not pg_catalog.has_table_privilege(current_user, 'cron.job', 'SELECT')
    or not pg_catalog.has_function_privilege(current_user, 'cron.unschedule(text)', 'EXECUTE') then
    raise exception 'desk_retention_rollback_prerequisites_missing' using errcode = '55000';
  end if;
  if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended(v_name, 0)) then
    raise exception 'desk_retention_schedule_busy' using errcode = '55000';
  end if;
  if (select count(*) from cron.job j where j.jobname = v_name) > 1 then
    raise exception 'desk_retention_rollback_schedule_conflict' using errcode = '55000';
  end if;
  select j.* into v_job from cron.job j where j.jobname = v_name;
  if not found then return; end if;
  if v_job.username is distinct from current_user or v_job.database is distinct from pg_catalog.current_database()
    or v_job.schedule is distinct from '* * * * *' or v_job.command is distinct from v_command then
    raise exception 'desk_retention_rollback_schedule_conflict' using errcode = '55000';
  end if;
  if cron.unschedule('tips-desk-handoff-prune-v1') is distinct from true then
    raise exception 'desk_retention_rollback_unschedule_failed' using errcode = '55000';
  end if;
end
$desk_retention_rollback$;
commit;
