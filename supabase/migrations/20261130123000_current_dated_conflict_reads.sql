-- Local product-shaped candidate. Additive; existing statistics/read ACLs stay intact.
begin;
set local lock_timeout='5s';
set local statement_timeout='120s';

do $copy$
declare src text; old text; repl text;
begin
  select prosrc into strict src from pg_proc where oid='dashboard_private.legacy_effective_context_for_dates_v1(public.classes,jsonb,date,date)'::regprocedure;
  if md5(src)<>'935aa55376b9378b8f945abb2b529da2' then raise exception 'legacy dated context source drift: %',md5(src);end if;
  old:='dashboard_private.makeup_effective_date_key_v1(v->>''date'') between p_date_from and p_date_to';
  repl:='dashboard_private.makeup_effective_date_key_v1(v->>''date'') = any(p_dates)';
  if cardinality(string_to_array(src,old))<>2 then raise exception 'expected one legacy adoption date accept predicate';end if;
  src:=replace(src,old,repl);
  if src like '%p_date_from%' or src like '%p_date_to%' then raise exception 'unexpected range dependency in bounded legacy context';end if;
  execute format('create function dashboard_private.current_warning_legacy_context_v1(c public.classes,p_catalogs jsonb,p_dates date[])
   returns jsonb language plpgsql stable security invoker set search_path='''' as %L',src);

  select prosrc into strict src from pg_proc where oid='dashboard_private.read_makeup_operating_reference_v1(date,date)'::regprocedure;
  if md5(src)<>'a1b5e5b729c1a92d3c7539c6d1765890' then raise exception 'bounded canonical reference source drift: %',md5(src);end if;
  old:=$old$ if p_date_from is null or p_date_to is null or p_date_to<p_date_from or p_date_to-p_date_from>13 then
  raise exception using errcode='22023',message='makeup_effective_window_invalid';
 end if;$old$;
  repl:=$new$ if p_dates is null or cardinality(p_dates) not between 1 and 8
   or exists(select from unnest(p_dates) d where d is null or not isfinite(d))
   or (select count(distinct d) from unnest(p_dates) d)<>cardinality(p_dates) then
     raise exception 'dated_conflict_dates_invalid' using errcode='22023';
 end if;$new$;
  if cardinality(string_to_array(src,old))<>2 then raise exception 'expected one canonical range guard';end if;
  src:=replace(src,old,repl);
  old:='lesson.session_date between p_date_from and p_date_to';
  if cardinality(string_to_array(src,old))<>2 then raise exception 'expected one normalized date accept predicate';end if;
  src:=replace(src,old,'lesson.session_date = any(p_dates)');
  old:='dashboard_private.legacy_effective_context_for_dates_v1(c,catalogs,p_date_from,p_date_to)';
  if cardinality(string_to_array(src,old))<>2 then raise exception 'expected one legacy context call';end if;
  src:=replace(src,old,'dashboard_private.current_warning_legacy_context_v1(c,catalogs,p_dates)');
  old:='dashboard_private.makeup_effective_date_key_v1(value->>''date'') between p_date_from and p_date_to';
  if cardinality(string_to_array(src,old))<>2 then raise exception 'expected one dated lookup';end if;
  src:=replace(src,old,'dashboard_private.makeup_effective_date_key_v1(value->>''date'') = any(p_dates)');
  if src like '%p_date_from%' or src like '%p_date_to%' then raise exception 'unexpected range dependency in canonical reference';end if;
  if cardinality(string_to_array(src,'dashboard_private.read_timetable_weekly_reference_v1()'))<>2
  then raise exception 'expected exactly one weekly projection';end if;
  execute format('create function dashboard_private.current_warning_reference_v1(p_dates date[])
   returns jsonb language plpgsql stable security invoker set search_path='''' as %L',src);
end $copy$;
revoke all on function dashboard_private.current_warning_legacy_context_v1(public.classes,jsonb,date[]),
 dashboard_private.current_warning_reference_v1(date[]) from public,anon,authenticated,service_role;

create function dashboard_private.current_warning_effective_day_v1(reference jsonb, target_date date, as_of timestamptz, p_collect_classes boolean)
returns jsonb language plpgsql stable security invoker set search_path='' as $report$
declare warnings jsonb; unknown_ids jsonb; confirmed_ids jsonb;
begin
  if reference is null or target_date is null or as_of is null
    or jsonb_typeof(reference->'shadowSlots') is distinct from 'array'
    or jsonb_typeof(reference->'datedSessions') is distinct from 'array'
    or jsonb_typeof(reference->'unresolvedOccupancies') is distinct from 'array'
    or jsonb_typeof(reference->'datedUnresolvedOccupancies') is distinct from 'array'
    or reference->>'asOfDate' is distinct from ((as_of at time zone 'Asia/Seoul')::date)::text
  then return jsonb_build_object('date',target_date,'status','incomplete','error','missing_reference','warnings','[]'::jsonb);end if;
  with dated as materialized (
    select v->>'classId' class_id,v->>'id' slot_id
    from jsonb_array_elements(reference->'datedSessions') v
    where v->>'date'=target_date::text and v->>'state' in ('active','exception','makeup')
      and (v->>'state' in ('exception','makeup') or v->>'inheritedWeeklySlotId' is null)
  ), e as materialized (
    select v->>'classId' class_id, v->>'id' slot_id, v->>'state' state,
      v->>'teacherId' teacher_id, v->>'classroomId' room_id,
      (v->>'startMinute')::int a,(v->>'endMinute')::int b
    from dashboard_private.timetable_effective_date_v1(reference,target_date) v
  ), resources as materialized (
    select e.*, q.kind,q.resource_id from e
    cross join lateral (values ('classroom',e.room_id),('teacher',e.teacher_id)) q(kind,resource_id)
    where e.class_id is not null and e.slot_id is not null
      and q.resource_id is not null and e.a>=0 and e.b<=1440 and e.a<e.b
  ), pairs as (
    select distinct l.kind,l.resource_id,l.class_id left_class,r.class_id right_class,
      l.slot_id left_slot,r.slot_id right_slot,greatest(l.a,r.a) starts,least(l.b,r.b) ends
    from resources l join resources r on l.kind=r.kind and l.resource_id=r.resource_id
      and (l.class_id collate "C",l.slot_id collate "C")<(r.class_id collate "C",r.slot_id collate "C")
      and l.a<r.b and r.a<l.b
    where (exists(select from dated d where d.class_id=l.class_id and d.slot_id=l.slot_id)
      or exists(select from dated d where d.class_id=r.class_id and d.slot_id=r.slot_id))
      and ((target_date::timestamp + make_interval(mins=>least(l.b,r.b))) at time zone 'Asia/Seoul')>as_of
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'key',encode(sha256(convert_to(jsonb_build_array(target_date,p.kind,p.resource_id,p.left_class,p.left_slot,p.right_class,p.right_slot,p.starts,p.ends)::text,'UTF8')),'hex'),
    'date',target_date,'type',p.kind,'resourceId',p.resource_id,
    'classIds',jsonb_build_array(p.left_class,p.right_class),'startMinute',p.starts,'endMinute',p.ends)
    order by p.starts,p.kind,p.resource_id,p.left_class,p.left_slot,p.right_class,p.right_slot,p.ends),'[]'::jsonb)
  ,case when p_collect_classes then (select coalesce(jsonb_agg(id order by id),'[]'::jsonb)
    from (select distinct class_id id from e where class_id is not null) ids) end
  into warnings,confirmed_ids from pairs p;
  select coalesce(jsonb_agg(distinct v->>'classId'),'[]'::jsonb) into unknown_ids
    from jsonb_array_elements((reference->'unresolvedOccupancies')||(reference->'datedUnresolvedOccupancies')) v
    where (v->>'date' is null or v->>'date'=target_date::text)
      and (v->>'weekday' is null or (v->>'weekday')::int=extract(dow from target_date)::int);
  return jsonb_build_object('date',target_date,'status',case when unknown_ids='[]'::jsonb then 'checked' else 'incomplete' end,
    'warnings',warnings,'unknownClassIds',unknown_ids,'confirmedClassIds',confirmed_ids);
end $report$;


create function public.get_current_dated_conflict_dates_v1(p_after_date date default null)
returns jsonb language plpgsql stable security invoker set search_path='' as $enum$
declare local_today date:=(statement_timestamp() at time zone 'Asia/Seoul')::date;
 p_max constant integer:=7; role_name text; date_rows date[]; trimmed date[]; uncertain boolean; has_classes boolean;
 visible uuid[]; relevant_exam boolean;
begin
 role_name:=public.current_dashboard_role();
 if auth.uid() is null or role_name is null or role_name not in ('admin','staff','teacher')
 then raise exception 'dated_conflict_forbidden' using errcode='42501';end if;
 if p_max is null or p_max not between 1 and 7 or (p_after_date is not null and not isfinite(p_after_date))
 then raise exception 'dated_conflict_cursor_invalid' using errcode='22023';end if;
 with classes as materialized (
  select id,schedule_storage_mode,schedule_plan,student_ids from public.classes
 ), legacy_input as materialized (
  select case when jsonb_typeof(v)='object' and v->>'date' collate "C" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
       and pg_input_is_valid(v->>'date','date') then (v->>'date')::date end d
   from classes c cross join lateral jsonb_array_elements(
     case when jsonb_typeof(c.schedule_plan->'sessions')='array' then c.schedule_plan->'sessions' else '[]'::jsonb end) v
   where c.schedule_storage_mode is distinct from 'normalized'
 ), candidates as (
  select d from legacy_input where d>=local_today and (p_after_date is null or d>p_after_date)
  union
  select s.session_date from public.class_lesson_sessions s join classes c on c.id=s.class_id
  where c.schedule_storage_mode='normalized' and s.session_date>=local_today and isfinite(s.session_date)
    and (p_after_date is null or s.session_date>p_after_date)
 )
 select
  coalesce((select array_agg(d order by d) from (select d from candidates order by d limit p_max+1) page),'{}'::date[]),
  (exists(select from legacy_input where d is null) or exists(select from classes c
   where c.schedule_storage_mode is distinct from 'normalized' and c.schedule_plan?'sessions'
      and jsonb_typeof(c.schedule_plan->'sessions') is distinct from 'array')),
  exists(select from classes),
  case when p_after_date is null then array(select id from classes order by id limit 1001) end,
  case when p_after_date is null then
    exists (select from classes where student_ids <> '[]'::jsonb) and (
      exists (select from public.academic_event_exam_details e where e.exam_date between local_today and local_today+1)
      or exists (select from public.academic_exam_days e where e.exam_date between local_today and local_today+1)
      or exists (select from public.academic_events e where e.date between local_today and local_today+1
        and dashboard_private.dashboard_conflict_event_type_v1(to_jsonb(e)) in ('영어시험일','수학시험일','과학시험일'))
    ) end
 into date_rows,uncertain,has_classes,visible,relevant_exam;
 trimmed:=date_rows[1:p_max];
 return jsonb_build_object('status',case when not has_classes then 'restricted' when uncertain then 'incomplete' else 'checked' end,
  'dates',to_jsonb(trimmed),'hasMore',cardinality(date_rows)>p_max,
  'nextAfter',case when cardinality(date_rows)>p_max then trimmed[p_max] end,
  'coverage','actor_visible_dated_candidates_only','asOfDate',local_today,
  'visibleClassIds',case when p_after_date is null then to_jsonb(visible[1:1000]) end,
  'visibleClassOverflow',case when p_after_date is null then cardinality(visible)>1000 end,
  'needsToday',relevant_exam);
end $enum$;

-- This service-only result is not an actor-authorized DTO. The server must
-- intersect each returned class and resource with the caller's own reads.
-- No raw canonical reference, request, slot key, login or student fields leave.
create function public.get_current_dated_conflict_rows_v1(p_dates date[],p_local_day date,p_include_today boolean)
returns jsonb language plpgsql stable security definer set search_path='' as $worker$
declare as_of timestamptz:=statement_timestamp(); as_of_day date:=(as_of at time zone 'Asia/Seoul')::date;
 reference jsonb; result jsonb; read_dates date[];
begin
 if auth.role() is distinct from 'service_role' then
   raise exception 'current_conflicts_service_required' using errcode='42501';
 end if;
 if p_local_day is distinct from as_of_day or p_dates is null or p_include_today is null
  or cardinality(p_dates)>7 or (cardinality(p_dates)=0 and not p_include_today)
  or exists(select from unnest(p_dates) d where d is null or not isfinite(d) or d<as_of_day)
  or (select count(distinct d) from unnest(p_dates) d)<>cardinality(p_dates)
 then raise exception 'dated_conflict_dates_invalid' using errcode='22023';end if;
 read_dates:=case when p_include_today and not as_of_day=any(p_dates)
   then array_append(p_dates,as_of_day) else p_dates end;
 reference:=dashboard_private.current_warning_reference_v1(read_dates);
 with all_reports as materialized (
  select d,dashboard_private.current_warning_effective_day_v1(reference,d,as_of,p_include_today and d=as_of_day) doc from unnest(read_dates) d
 ), reports as materialized (
  select * from all_reports where d=any(p_dates)
 ), today as (
  select doc from all_reports where p_include_today and d=as_of_day
 ), warnings as materialized (
  select r.d,w,pos from reports r cross join lateral jsonb_array_elements(r.doc->'warnings') with ordinality a(w,pos)
  order by r.d,pos limit 351
 ), unknowns as materialized (
  select distinct u from reports r cross join lateral jsonb_array_elements(coalesce(r.doc->'unknownClassIds','[]'::jsonb)) a(u)
  union
  select 'null'::jsonb from reports r where r.doc?'error'
 ), bounded_unknown as materialized (
  select u from unknowns order by u limit 351
 )
 select jsonb_build_object('asOf',as_of,
  'warnings',coalesce((select jsonb_agg(w order by d,pos) from (select * from warnings order by d,pos limit 350) bounded),'[]'::jsonb),
  'unknownClassIds',coalesce((select jsonb_agg(u order by u) from (select * from bounded_unknown order by u limit 350) unknown_page),'[]'::jsonb),
  'overflow',(select count(*)>350 from warnings) or (select count(*)>350 from bounded_unknown),
  'today',(select jsonb_build_object(
    'classIds',coalesce((select jsonb_agg(value order by ord)
      from jsonb_array_elements(doc->'confirmedClassIds') with ordinality ids(value,ord) where ord<=1000),'[]'::jsonb),
    'unknownClassIds',coalesce((select jsonb_agg(value order by ord)
      from jsonb_array_elements(doc->'unknownClassIds') with ordinality ids(value,ord)
      where ord<=1000 and value<>'null'::jsonb),'[]'::jsonb),
    'overflow',doc?'error' or coalesce(jsonb_array_length(doc->'confirmedClassIds')>1000,true)
      or coalesce(jsonb_array_length(doc->'unknownClassIds')>1000,true)
      or coalesce(doc->'unknownClassIds' @> '[null]'::jsonb,false)
  ) from today))
 into strict result;
 return result;
end $worker$;

alter function dashboard_private.current_warning_legacy_context_v1(public.classes,jsonb,date[]) owner to postgres;
alter function dashboard_private.current_warning_reference_v1(date[]) owner to postgres;
alter function dashboard_private.current_warning_effective_day_v1(jsonb,date,timestamptz,boolean) owner to postgres;
alter function public.get_current_dated_conflict_dates_v1(date) owner to postgres;
revoke all on function dashboard_private.current_warning_effective_day_v1(jsonb,date,timestamptz,boolean)
 from public,anon,authenticated,service_role;
revoke all on function public.get_current_dated_conflict_dates_v1(date) from public,anon,authenticated,service_role;
grant execute on function public.get_current_dated_conflict_dates_v1(date) to authenticated;
alter function public.get_current_dated_conflict_rows_v1(date[],date,boolean) owner to postgres;
revoke all on function public.get_current_dated_conflict_rows_v1(date[],date,boolean) from public,anon,authenticated,service_role;
grant execute on function public.get_current_dated_conflict_rows_v1(date[],date,boolean) to service_role;
notify pgrst, 'reload schema';
commit;
