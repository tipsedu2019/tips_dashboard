-- Make manual-session conflict validation atomic with generation.
--
-- generate_class_lesson_sessions_v1 already runs inside one transaction and
-- holds lock_timetable_operating_resources_v1, the same lock
-- create_class_lesson_session_v1 takes. The only gap was the candidate
-- query: it did not treat origin='manual' rows as existing, so a manual
-- session created after the client's conflict recheck could still be
-- duplicated by generation. Counting manual rows as existing here moves
-- the conflict check inside the generator transaction, so preview and
-- generation share one authoritative occupancy rule.
--
-- No tables, columns, RLS policies, or public signatures change.
-- Rollback: re-apply the candidates definition from
-- 20260729121500_continuous_class_schedule_generation_dedupe.sql.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';
set local search_path = '';

-- Verify the exact predecessor function body, ownership, and ACL.
do $predecessor$
begin
  if not exists (
    select 1
    from pg_proc
    where oid = 'dashboard_private.continuous_class_schedule_generation_candidates_v1(uuid,date,date)'::regprocedure
      and proowner = 'postgres'::regrole
      and proacl::text = '{postgres=X/postgres}'
      and encode(sha256(convert_to(prosrc, 'UTF8')), 'hex') = '92d7278ccf6035204b2865251bab48ca0e6e2c9b3e3d3ae6f924ff8c24a317a9'
  ) then
    raise exception 'generation_candidates_drift' using errcode = '55000';
  end if;
end
$predecessor$;

create or replace function dashboard_private.continuous_class_schedule_generation_candidates_v1(
  p_class_id uuid,
  p_date_from date,
  p_date_to date
)
returns table(
  session_key text,
  session_date date,
  source_schedule_slot_id uuid,
  start_time time,
  end_time time,
  teacher_catalog_id uuid,
  teacher_name_snapshot text,
  classroom_catalog_id uuid,
  classroom_name_snapshot text,
  existing boolean
)
language sql
security definer
set search_path = ''
as $$
  select
    'default:' || s.id::text || ':' || d.day::text,
    d.day,
    s.id,
    s.start_time,
    s.end_time,
    s.teacher_catalog_id,
    s.teacher_name,
    s.classroom_catalog_id,
    s.classroom_name,
    exists(
      select 1
      from public.class_lesson_sessions x
      where x.class_id = p_class_id
        and (
          x.session_key = 'default:' || s.id::text || ':' || d.day::text
          or (x.session_date = d.day and x.source_schedule_slot_id = s.id)
          or (
            x.session_date = d.day
            and x.origin = 'legacy'
            and x.source_schedule_slot_id is null
          )
          or (
            x.session_date = d.day
            and x.origin = 'manual'
            and x.source_schedule_slot_id is null
            and x.schedule_state <> 'skipped'
          )
        )
    )
  from public.class_schedule_slots s
  cross join lateral (
    select generated_day::date as day
    from generate_series(
      p_date_from::timestamp,
      p_date_to::timestamp,
      interval '1 day'
    ) generated_day
  ) d
  where s.class_id = p_class_id
    and extract(dow from d.day)::smallint = s.weekday;
$$;

revoke all on function dashboard_private.continuous_class_schedule_generation_candidates_v1(uuid, date, date)
  from public, anon, authenticated, service_role;

commit;
