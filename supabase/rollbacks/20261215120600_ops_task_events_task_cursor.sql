begin;

set local search_path = '';
set local lock_timeout = '500ms';
set local statement_timeout = '2s';

-- Never remove a pre-existing index, a replacement or an online build.
do $history$
begin
  lock table public.ops_task_events in access exclusive mode nowait;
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
      and pg_catalog.obj_description(i.indexrelid, 'pg_class') = 'tips:20261215120600:task-event-cursor'
  ) then
    raise exception using errcode = '55000', message = 'task_event_cursor_rollback_unsafe';
  end if;
  drop index public.ops_task_events_task_id_id_idx restrict;
end
$history$;

commit;
