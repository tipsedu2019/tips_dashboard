-- Keep the legacy 90/180/400-day API intact for existing consumers. The menu
-- needs active recurring pairs plus only today's exam-related class sessions.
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
