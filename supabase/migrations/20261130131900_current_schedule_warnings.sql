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

  -- The server supplies only actor-visible canonical IDs from the same
  -- initial dated reference. The untrusted input is used only to select from
  -- SECURITY INVOKER class/student rows, never as a grant or a raw reference.
  -- Keep the old date-only active/makeup fallback with its existing RLS.
  old:=$session$    session_rows as materialized (
      select class.id as class_id, class.name as class_name, class.subject,
        class.student_ids, session.session_date
      from visible_classes class
      join public.list_dashboard_class_session_dates_v1(range_from, range_to) session
        on session.class_id = class.id
    ),$session$;
  if cardinality(string_to_array(branch,old))<>2
  then raise exception 'current_schedule_warning_session_source_changed' using errcode='55000';end if;
  branch:=replace(branch,old,$session$    class_dates as materialized (
      select session.class_id::text as class_id
      from public.list_dashboard_class_session_dates_v1(range_from,range_to) session
      union
      select id::text from unnest(p_class_ids) ids(id)
    ),
    session_rows as materialized (
      select class.id as class_id, class.name as class_name, class.subject,
        class.student_ids, range_from as session_date
      from visible_classes class
      join class_dates session on session.class_id = class.id::text
    ),$session$);

  -- The visible class row may carry references to students outside the caller's
  -- student RLS. A staff warning only needs the names of the two visible classes.
  -- Do not aggregate or return the weekly roster arrays in this new read.
  old:=$roster$        'affectedStudentIds', dashboard_private.dashboard_statistics_unique_text_jsonb_v1(pair.left_student_ids, pair.right_student_ids),
$roster$;
  if cardinality(string_to_array(branch,old))<>3
  then raise exception 'current_schedule_warning_weekly_projection_changed' using errcode='55000';end if;
  branch:=replace(branch,old,'');

  -- Same-day and next-day exam data suffice for the original rules, including
  -- modern-source precedence and same-subject suppression.
  foreach old in array sources loop
    if cardinality(string_to_array(branch,old||' is not null'))<>2
    then raise exception 'current_schedule_warning_exam_source_changed' using errcode='55000';end if;
    branch:=replace(branch,old||' is not null',old||' between range_from and range_to + 1');
  end loop;
  branch:=replace(branch,E'    return result;\n  end if;',
    $result$    return (result - 'range') || jsonb_build_object('asOf',statement_timestamp());$result$);
  old:=$scope$      'range', pg_catalog.jsonb_build_object('dateFrom', range_from, 'dateTo', range_to),$scope$;
  if cardinality(string_to_array(branch,old))<>2 then
    raise exception 'current_schedule_warning_result_boundary_changed' using errcode='55000';end if;
  branch:=replace(branch,old,$scope$      'examCoverage', case when p_partial or exists (
        select from visible_classes class
        where class.id=any(p_unknown_ids) and class.student_ids <> '[]'::jsonb
          and not exists (select from class_dates session where session.class_id=class.id::text)
      ) then 'partial' else 'complete' end,$scope$);
  execute format('create function public.get_current_schedule_warnings_v1(p_day date,p_class_ids uuid[],p_unknown_ids uuid[],p_partial boolean)
    returns jsonb language plpgsql stable security invoker set search_path='''' as %L',
    $head$declare
      range_from date := (statement_timestamp() at time zone 'Asia/Seoul')::date;
      range_to date := range_from;
      result jsonb;
    begin
      if auth.uid() is null or coalesce(public.current_dashboard_role(),'') not in ('admin','staff','teacher')
      then raise exception 'current_schedule_warnings_forbidden' using errcode='42501';end if;
      if p_day is distinct from range_from or p_partial is null
        or p_class_ids is null or cardinality(p_class_ids)>1000 or array_position(p_class_ids,null) is not null
        or p_unknown_ids is null or cardinality(p_unknown_ids)>1000 or array_position(p_unknown_ids,null) is not null
      then raise exception 'current_schedule_warnings_invalid_scope' using errcode='22023';end if;
    $head$ || branch || 'end;');
end $projection$;

alter function public.get_current_schedule_warnings_v1(date,uuid[],uuid[],boolean) owner to postgres;
revoke all on function public.get_current_schedule_warnings_v1(date,uuid[],uuid[],boolean) from public,anon,authenticated,service_role;
grant execute on function public.get_current_schedule_warnings_v1(date,uuid[],uuid[],boolean) to authenticated;
notify pgrst,'reload schema';
commit;
