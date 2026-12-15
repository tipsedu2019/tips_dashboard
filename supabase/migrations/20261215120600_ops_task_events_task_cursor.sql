begin;

set local search_path = '';
set local lock_timeout = '500ms';
set local statement_timeout = '2s';

-- A status-only or request-id index cannot serve the general history cursor.
-- A matching online build may be prepared separately for a large installation.
-- On small tables only, fail immediately on an active writer and cap all work.
do $history$
begin
  if pg_catalog.to_regclass('public.ops_task_events_task_id_id_idx') is null then
    lock table public.ops_task_events in share mode nowait;
    if pg_catalog.pg_relation_size('public.ops_task_events'::regclass) > 16777216
       or (select count(*) from (select 1 from public.ops_task_events limit 50001) sample) > 50000 then
      raise exception using errcode = '55000', message = 'task_event_cursor_requires_online_build';
    end if;
    if exists (
      select 1 from pg_catalog.pg_index i
      join pg_catalog.pg_class c on c.oid = i.indexrelid
      join pg_catalog.pg_am am on am.oid = c.relam
      where i.indrelid = 'public.ops_task_events'::regclass
        and am.amname = 'btree' and i.indpred is null and i.indnkeyatts >= 2
        and pg_catalog.pg_get_indexdef(i.indexrelid, 1, false) = 'task_id'
        and pg_catalog.pg_get_indexdef(i.indexrelid, 2, false) = 'id'
    ) then
      raise exception using errcode = '55000', message = 'task_event_cursor_existing_index_review';
    end if;

    -- squawk-ignore require-concurrent-index-creation
    create index ops_task_events_task_id_id_idx on public.ops_task_events (task_id, id);
    comment on index public.ops_task_events_task_id_id_idx is 'tips:20261215120600:task-event-cursor';
  end if;

  if not exists (
    select 1 from pg_catalog.pg_index i
    where i.indexrelid = pg_catalog.to_regclass('public.ops_task_events_task_id_id_idx')
      and i.indrelid = 'public.ops_task_events'::regclass
      and i.indisready and i.indisvalid and i.indislive
      and not i.indisunique and not i.indisprimary and not i.indisreplident
      and not i.indisclustered and i.indpred is null and i.indexprs is null
      and i.indnatts = 2 and i.indnkeyatts = 2
      and pg_catalog.pg_get_indexdef(i.indexrelid) =
        'CREATE INDEX ops_task_events_task_id_id_idx ON public.ops_task_events USING btree (task_id, id)'
  ) then
    raise exception using errcode = '55000', message = 'task_event_cursor_index_drift';
  end if;
end
$history$;

commit;
