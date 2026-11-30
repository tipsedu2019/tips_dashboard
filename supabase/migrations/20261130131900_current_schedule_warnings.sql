-- Keep the legacy 90/180/400-day API intact for existing consumers. The menu
-- needs active recurring pairs plus only today's effective exam-related classes.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '120s';

do $projection$
declare
  src text;
  branch text;
  old text;
  newer text;
  sources constant text[] := array['detail.exam_date','event.date','exam_day.exam_date'];
begin
  select p.prosrc into strict src
  from pg_catalog.pg_proc p
  where p.oid='public.get_dashboard_statistics_sources_v1(text,text,text,date,date)'::regprocedure
    and not p.prosecdef and p.provolatile='s';
  if md5(src) <> '30931e84f68751511f9a4461ccb278b7'
  then raise exception 'current_schedule_warning_projection_source_changed' using errcode='55000';end if;

  old := '    with withdrawal_cutoffs as materialized (';
  newer := E'\n  if normalized_subject <> all(array[';
  if cardinality(string_to_array(src,old))<>2
    or cardinality(string_to_array(src,newer))<>2
    or strpos(src,newer)<=strpos(src,old)
  then raise exception 'current_schedule_warning_projection_source_changed' using errcode='55000';end if;
  branch:=substr(src,strpos(src,old),strpos(src,newer)-strpos(src,old));
  old:=E'    return result;\n  end if;';
  if cardinality(string_to_array(branch,old))<>2 or branch not like '%'||old||E'\n'
    or strpos(branch,'public.list_dashboard_class_session_dates_v1(range_from, range_to)')=0
    or strpos(branch,'cutoff.last_lesson_date is null or session.session_date <= cutoff.last_lesson_date')=0
  then raise exception 'current_schedule_warning_projection_boundary_changed' using errcode='55000';end if;

  -- Keep date-only recorded active/makeup lessons for existing consumers.
  -- Add confirmed effective lessons from the already-authorized canonical
  -- reader: weekly defaults, native exceptions and legacy cancellations retain
  -- their own precedence. Consume only class IDs and rejoin caller-RLS classes
  -- before touching rosters; uncertain occupancy is not a confirmed lesson.
  old:=$session$    session_rows as materialized (
      select class.id as class_id, class.name as class_name, class.subject,
        class.student_ids, session.session_date
      from visible_classes class
      join public.list_dashboard_class_session_dates_v1(range_from, range_to) session
        on session.class_id = class.id
    ),$session$;
  if cardinality(string_to_array(branch,old))<>2
  then raise exception 'current_schedule_warning_session_source_changed' using errcode='55000';end if;
  branch:=replace(branch,old,$session$    canonical_today as materialized (
      select public.get_makeup_effective_occupancy_v1(pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
        'startAt', pg_catalog.to_char((range_from::timestamp at time zone 'Asia/Seoul') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'endAt', pg_catalog.to_char(((range_from+1)::timestamp at time zone 'Asia/Seoul') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
      ))) as output
      where exists (select from visible_classes class where class.student_ids <> '[]'::jsonb)
        and (
          exists (select from public.academic_event_exam_details e where e.exam_date between range_from and range_to + 1)
          or exists (select from public.academic_exam_days e where e.exam_date between range_from and range_to + 1)
          or exists (select from public.academic_events e where e.date between range_from and range_to + 1
            and dashboard_private.dashboard_conflict_event_type_v1(pg_catalog.to_jsonb(e))
              in ('영어시험일', '수학시험일', '과학시험일'))
        )
    ),
    class_dates as materialized (
      select session.class_id::text as class_id
      from public.list_dashboard_class_session_dates_v1(range_from,range_to) session
      union
      select occ->>'classId'
      from canonical_today
      cross join lateral pg_catalog.jsonb_array_elements(canonical_today.output->'occupancies') occ
      where occ->'uncertain' = 'false'::jsonb
    ),
    session_rows as materialized (
      select class.id as class_id, class.name as class_name, class.subject,
        class.student_ids, range_from as session_date
      from visible_classes class
      join class_dates session on session.class_id = class.id::text
    ),$session$);

  -- Same-day and next-day exam data suffice for the original rules, including
  -- modern-source precedence and same-subject suppression.
  foreach old in array sources loop
    if cardinality(string_to_array(branch,old||' is not null'))<>2
    then raise exception 'current_schedule_warning_exam_source_changed' using errcode='55000';end if;
    branch:=replace(branch,old||' is not null',old||' between range_from and range_to + 1');
  end loop;
  branch:=replace(branch,E'    return result;\n  end if;',
    E'    return (result - ''range'') || jsonb_build_object(''asOf'',statement_timestamp());');
  execute format('create function public.get_current_schedule_warnings_v1()
    returns jsonb language plpgsql stable security invoker set search_path='''' as %L',
    $head$declare
      range_from date := (statement_timestamp() at time zone 'Asia/Seoul')::date;
      range_to date := range_from;
      result jsonb;
    begin
      if auth.uid() is null or coalesce(public.current_dashboard_role(),'') not in ('admin','staff','teacher')
      then raise exception 'current_schedule_warnings_forbidden' using errcode='42501';end if;
    $head$ || branch || 'end;');
end $projection$;

alter function public.get_current_schedule_warnings_v1() owner to postgres;
revoke all on function public.get_current_schedule_warnings_v1() from public,anon,authenticated,service_role;
grant execute on function public.get_current_schedule_warnings_v1() to authenticated;
notify pgrst,'reload schema';
commit;
