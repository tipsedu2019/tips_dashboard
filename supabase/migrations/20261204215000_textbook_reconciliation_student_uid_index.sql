-- Exact UID lookup. This live table had 542 rows / 136 KiB at read-only preflight.
-- Keep the index and receipt atomic; refuse a busy or unexpectedly large table.
set local lock_timeout = '2s';
set local statement_timeout = '5s';
do $size_guard$
begin
  lock table public.students in share mode nowait;
  if pg_relation_size('public.students'::regclass) > 2097152
     or (select count(*) from (select 1 from public.students limit 10001) rows) > 10000 then
    raise exception using errcode='55000', message='reconciliation_uid_index_requires_separate_online_rollout';
  end if;
end
$size_guard$;
-- Small, guarded and transactional. Do not wait behind an active writer.
-- squawk-ignore require-concurrent-index-creation
create index if not exists students_textbook_reconciliation_uid_idx on public.students (uid);
do $index_guard$
begin
  if not exists (
     select 1 from pg_catalog.pg_index i
     where i.indexrelid=to_regclass('public.students_textbook_reconciliation_uid_idx')
       and i.indrelid='public.students'::regclass and i.indisready and i.indisvalid
       and not i.indisunique and i.indpred is null and i.indexprs is null
       and i.indnatts=1 and pg_catalog.pg_get_indexdef(i.indexrelid,1,false)='uid'
       and pg_catalog.pg_get_indexdef(i.indexrelid) like '% USING btree (uid)'
  ) then
    raise exception using errcode='55000', message='reconciliation_uid_index_definition_drift';
  end if;
end
$index_guard$;
