-- Only after operator approval, in an existing authorized read-only session.
-- These statements read catalog/statistics only; they do not count business
-- rows or inspect application data. Approximate estimates are not lock bounds.
begin read only;
set local statement_timeout = '3s';
select c.oid::regclass as relation_name,
       pg_catalog.pg_relation_size(c.oid) as heap_bytes,
       pg_catalog.pg_total_relation_size(c.oid) as total_bytes,
       s.n_live_tup as approximate_live_rows,
       s.last_analyze, s.last_autoanalyze
from pg_catalog.pg_class c
left join pg_catalog.pg_stat_user_tables s on s.relid=c.oid
where c.oid in ('public.ops_registration_level_tests'::regclass,
                'public.ops_registration_subject_tracks'::regclass,
                'public.ops_registration_consultations'::regclass)
order by c.oid::regclass::text;

select relation::regclass as relation_name,mode,granted,count(*) as locks
from pg_catalog.pg_locks
where relation in ('public.ops_registration_level_tests'::regclass,
                   'public.ops_registration_subject_tracks'::regclass,
                   'public.ops_registration_consultations'::regclass)
group by relation,mode,granted
order by relation::regclass::text,mode,granted;
rollback;
