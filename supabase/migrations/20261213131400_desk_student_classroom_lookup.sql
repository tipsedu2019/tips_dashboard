-- Private staff handoff only. No account, grant, token, production seed or worker.
-- A binding is made out of band for a specific private login and device login.
begin;
set local lock_timeout='2s';
set local statement_timeout='10s';

create table dashboard_private.desk_lookup_sessions (
  staff_session_id uuid primary key,
  staff_id uuid not null,
  device_id uuid not null references dashboard_private.desk_devices(id) on delete cascade,
  class_ids uuid[] not null check (
    array_ndims(class_ids)=1 and cardinality(class_ids) between 1 and 100
    and array_position(class_ids,null) is null
  ),
  active boolean not null default false,
  expires_at timestamptz not null check (isfinite(expires_at))
);
alter table dashboard_private.desk_lookup_sessions enable row level security;
revoke all on dashboard_private.desk_lookup_sessions from public,anon,authenticated,service_role;

-- Resolve only an already scoped class. Dated rows, not stale summaries or
-- class.room, are authoritative. No personal data is exposed by this helper.
create function dashboard_private.desk_class_occurrence_v1(
  c public.classes, p_from date, p_to date, p_clock timestamp, p_site text, p_first jsonb
) returns jsonb language plpgsql stable security invoker set search_path='' as $body$
declare
  plan jsonb := c.schedule_plan;
  sessions jsonb;
  ctx jsonb;
  overflow_day date;
  resolve_through date:=p_to;
  chosen record;
  result_status text := 'check';
  result_date date;
  start_label text;
  room_label text;
  view_site text;
begin
  if c.schedule_storage_mode in ('legacy','shadow') then
    -- A weekly plan may have no materialized sessions. Rejected evidence is
    -- different: an unmatched approval for a later day must not stand in for
    -- an unusable plan. Abort only this class and preserve a verified sibling.
    sessions:=coalesce(plan->'sessions','[]'::jsonb);
    if (case
      when (plan is not null and jsonb_typeof(plan)<>'object')
        or (plan?'session_list' and not (plan?'sessions'))
        or jsonb_typeof(sessions)<>'array' then true
      when jsonb_array_length(sessions)>2500 then true
      else exists(select from jsonb_array_elements(sessions) item
        where dashboard_private.makeup_effective_date_key_v1(item->>'date') is null)
    end) then
      return null;
    end if;
    -- A resource budget, not a domain limit: at most 56 expensive resolutions
    -- per class (four per day on average across the 14-day horizon). Inspect
    -- only date headers to find the 57th row. Do not partially resolve its day.
    select (item->>'date')::date into overflow_day from jsonb_array_elements(sessions) item
    where item->>'date' between p_from::text and p_to::text
    order by item->>'date' offset 56 limit 1;
    if overflow_day is not null then resolve_through:=overflow_day-1; end if;
    if resolve_through>=p_from and exists(select from jsonb_array_elements(sessions) item
        where item->>'date' between p_from::text and resolve_through::text) then
      ctx:=dashboard_private.legacy_effective_context_for_dates_v1(c,null,p_from,resolve_through);
    end if;
  end if;

  -- The registration key is an authored legacy identity or a date:number,
  -- never the ordinal of a row in the plan. Count identities across ALL dates.
  with legacy as materialized (
    select item, ident, count(*) over(partition by ident)::int ident_count,
      count(*) over(partition by item->>'date')::int on_date
    from jsonb_array_elements(case when ctx is not null then sessions else '[]'::jsonb end) item
    cross join lateral (select coalesce(
      case when jsonb_typeof(item->'id')='string' then nullif(btrim(item->>'id'),'') end,
      case when jsonb_typeof(item->'session_id')='string' then nullif(btrim(item->>'session_id'),'') end,
      case when jsonb_typeof(item->'sessionKey')='string' then nullif(btrim(item->>'sessionKey'),'') end,
      case when jsonb_typeof(item->'session_key')='string' then nullif(btrim(item->>'session_key'),'') end
    ) as ident) identity_key
  ), resolved as materialized (
    select (p_first->>'id' is null and case when left(p_first->>'key',7)='legacy:'
        then ident_count=1 and 'legacy:'||ident=p_first->>'key'
        else (item->>'date')||':'||coalesce(nullif(btrim(item->>'sessionNumber'),''),btrim(item->>'session_number'))=p_first->>'key'
      end) as booked,
      dashboard_private.resolve_legacy_effective_schedule_v1(
      dashboard_private.legacy_effective_input_v1(plan,item,ctx,ident_count,on_date)) as value
    from legacy where item->>'date' between p_from::text and resolve_through::text
    and ctx is not null
  ), occurrences as materialized (
    select s.id, s.session_date as day, s.schedule_state as state, s.start_time as starts,
      s.end_time as ends, s.classroom_catalog_id as room, true as valid,
      s.id::text=p_first->>'id' and s.session_key=p_first->>'key' as booked
    from public.class_lesson_sessions s
    where c.schedule_storage_mode='normalized' and s.class_id=c.id and s.session_date between p_from and p_to
    union all
    select null::uuid, (value->>'date')::date, value->>'state',
      (value#>>'{values,startTime}')::time, (value#>>'{values,endTime}')::time,
      -- A weekly/basic room may come from the obsolete class default. Only a
      -- dated authored room or a verified dated override can prove this site.
      case when value#>>'{provenance,classroomCatalogId}' in ('session','date_override','approved_override')
        then (value#>>'{values,classroomCatalogId}')::uuid end,
      value->>'kind' in ('resolved','cancelled'), booked
    from resolved
  ), approved_cancellations as materialized (
    select m.original_lesson_session_id as lesson_id, m.cancel_date as day
    from public.makeup_requests m
    where m.class_id=c.id and m.cancel_date between p_from and p_to
      and m.status in ('makeup_pending','completed') and m.approved_at is not null
      and m.canceled_at is null and m.request_kind in ('cancel_only','cancel_makeup')
  ), classified as materialized (
    select o.id,o.day,o.state,o.starts,o.ends,o.room,o.valid, case
      when not o.valid or o.state='tbd' then 'check'
      when o.state='skipped' or (o.state='exception' and o.id is null)
        or exists (select from approved_cancellations m
          where m.day=o.day and (m.lesson_id=o.id or (m.lesson_id is null and o.state <> 'makeup')))
        then 'cancelled'
      -- Some normalized exception rows represent a timetable override; without
      -- positive attendance/cancellation evidence do not direct anyone there.
      when o.state not in ('active','makeup') or o.starts is null or o.ends is null
        or o.starts>=o.ends or extract(second from o.starts)<>0 or o.room is null then 'check'
      -- Once the booked lesson ends, a later class-wide occurrence is
      -- neither proof of attendance nor proof the next lesson is tomorrow.
      when o.day=p_from and o.booked and o.day+o.ends<=p_clock and exists (
        select from occurrences later where later.day=o.day and later.booked is not true
          and (later.ends is null or later.day+later.ends>p_clock)
      ) then 'check'
      when o.state='makeup' then 'makeup' else 'confirmed' end as disposition
    from occurrences o
    where (nullif(btrim(c.start_date),'') is null or o.day::text>=c.start_date)
      and (nullif(btrim(c.end_date),'') is null or o.day::text<=c.end_date)
      and (p_first is null or o.day<>p_from or o.booked)
    union all
    -- A missing, conflicting or repeated booking may not silently fall through
    -- to the class-wide first room or the next day.
    select null::uuid,p_from,'tbd',null::time,null::time,null::uuid,false,'check'
    where p_first is not null and overflow_day is distinct from p_from
      and (select count(*) from occurrences where day=p_from and booked)<>1
    union all
    -- Keep a dated blocker instead of partially resolving a dense day. The
    -- legacy makeup approval writer certifies one source occurrence, not every
    -- lesson on a date. A null normalized ID or raw legacy state (in either
    -- spelling) cannot prove whole-day cancellation or rule out a makeup.
    select null::uuid,overflow_day,'tbd',null::time,null::time,null::uuid,false,'check'
    where overflow_day is not null and (nullif(btrim(c.end_date),'') is null or overflow_day::text<=c.end_date)
    union all
    select null::uuid,m.day,'skipped',null::time,null::time,null::uuid,true,'cancelled'
    from approved_cancellations m
    where m.day is distinct from overflow_day and not exists(select from occurrences o where o.day=m.day)
      and (nullif(btrim(c.end_date),'') is null or m.day::text<=c.end_date)
  ), scoped as (
    select t.*, r.name as room_name, r.campus, r.is_visible,
      count(*) over occurrence as simultaneous,
      bool_and(r.campus is not null and r.campus is not distinct from p_site) over occurrence as site_verified
    from classified t left join public.classroom_catalogs r on r.id=t.room
    window occurrence as (partition by t.day,t.starts)
  )
  select x.* into chosen from scoped x
  where x.disposition in ('check','cancelled') or (x.day+x.ends)>p_clock
  order by x.day, case x.disposition when 'check' then 0 when 'cancelled' then 2 else 1 end, x.starts
  limit 1;

  -- Authorize after selecting the next relevant occurrence: filtering sites
  -- earlier would skip an unresolved current day or an ambiguous tie.
  if not found or chosen.site_verified is not true then return null; end if;
  result_date:=chosen.day;
  if chosen.disposition='cancelled' then
    result_status:='cancelled';
  elsif chosen.disposition in ('confirmed','makeup') and chosen.simultaneous=1
    and chosen.is_visible and nullif(btrim(chosen.room_name),'') is not null then
    result_status:=chosen.disposition;
    start_label:=to_char(chosen.starts,'HH24:MI');
    view_site:=chosen.campus;
    room_label:=chosen.room_name;
  end if;
  return jsonb_build_object('className',c.name,'status',result_status,'date',result_date,
    'startTime',start_label,'site',view_site,'room',room_label);
end $body$;
revoke all on function dashboard_private.desk_class_occurrence_v1(public.classes,date,date,timestamp,text,jsonb)
  from public,anon,authenticated,service_role;

-- PostgREST validates the private staff JWT. A user-controlled body, a shared
-- tablet credential, an admin profile, or an expired session is never enough.
create function public.desk_student_classroom_lookup_v1(p_input jsonb)
returns jsonb language plpgsql stable security definer set search_path='' as $body$
declare
  actor uuid:=(select auth.uid());
  session_key text:=(select auth.jwt()->>'session_id');
  allowed uuid[];
  branch text;
  kst timestamp:=statement_timestamp() at time zone 'Asia/Seoul';
  first_day date:=kst::date;
  last_day date:=first_day+13;
  answer jsonb;
begin
  if actor is null or (select auth.role()) is distinct from 'authenticated'
    or coalesce(session_key,'') !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' then
    raise exception 'desk_access_denied' using errcode='42501';
  end if;
  select d.site, array(select distinct g from unnest(b.class_ids) g where g=any(d.class_ids))
    into branch,allowed
    from dashboard_private.desk_lookup_sessions b
    join dashboard_private.desk_devices d on d.id=b.device_id
    join public.profiles staff on staff.id=b.staff_id and staff.must_change_password=false
    where b.staff_session_id=session_key::uuid and b.staff_id=actor and b.active and d.active
      and b.expires_at>statement_timestamp() and d.expires_at>statement_timestamp()
      and dashboard_private.independent_app_staff_role_v1(actor,b.staff_session_id)='staff';
  if not found or coalesce(cardinality(allowed),0)=0 then
    raise exception 'desk_access_denied' using errcode='42501';
  end if;

  if jsonb_typeof(p_input) is distinct from 'object' or pg_column_size(p_input)>2048
    or p_input-array['name','school','grade','className','date']::text[]<>'{}'::jsonb
    or not (p_input?'name') or (p_input->>'name') ~ '[%_]'
    or exists(select from jsonb_each(p_input) it
      where jsonb_typeof(it.value)<>'string' or length(btrim(it.value#>>'{}')) not between 1 and 100
        or (it.value#>>'{}') ~ '[[:cntrl:]]') then
    raise exception 'desk_invalid' using errcode='22023';
  end if;
  if p_input?'date' then
    first_day:=dashboard_private.makeup_effective_date_key_v1(p_input->>'date');
    if first_day is null or first_day not between kst::date and last_day then
      raise exception 'desk_invalid' using errcode='22023';
    end if;
    last_day:=first_day;
  end if;

  with scope as materialized (
    select c.id,c.student_ids,c.waitlist_ids from unnest(allowed) a(id)
    cross join lateral (
      select x.id,x.student_ids,x.waitlist_ids from public.classes x
      where x.id=a.id and x.status='수강' and x.closed_at is null
        and (not (p_input?'className') or x.name=p_input->>'className')
        and (nullif(btrim(x.start_date),'') is null or x.start_date<=kst::date::text)
        and (nullif(btrim(x.end_date),'') is null or x.end_date>=first_day::text)
      limit 1
    ) c
  ), candidates as materialized (
    select s.id,s.name,s.grade,s.school,a.rows,a.first_lessons
    from public.students s
    cross join lateral (
      with enrollment as materialized (
        -- The unique active student/class claim supplies the exact first
        -- occurrence. Reuse this scoped read rather than a second student lookup.
        select x.class_id, bool_or(x.status='enrolled' and x.roster_active and x.class_start_date<=kst::date) as enrolled,
          (jsonb_agg(jsonb_build_object('id',x.class_start_lesson_session_id,'key',x.class_start_session_key))
            filter (where x.status='enrolled' and x.roster_active and x.class_start_date=first_day))->0 as first_lesson
        from public.ops_registration_enrollments x
        where x.student_id=s.id and x.class_id=any(allowed)
        group by x.class_id
      )
      select array_agg(case when claim.accepted then claim.id end) as rows,
        jsonb_object_agg(claim.id::text,claim.first_lesson) filter (where claim.first_lesson is not null) as first_lessons
      from (
        select c.id,e.first_lesson,
          not is_waiting and ((direct_link and reverse_link and e.class_id is null)
            or (e.enrolled and direct_link=reverse_link)) as accepted
        from scope c
        cross join lateral (select
          coalesce(s.class_ids ? c.id::text,false) as direct_link,
          coalesce(c.student_ids ? s.id::text,false) as reverse_link,
          coalesce(s.waitlist_class_ids ? c.id::text,false)
            or coalesce(c.waitlist_ids ? s.id::text,false) as is_waiting) links
        left join enrollment e on e.class_id=c.id
        where direct_link or reverse_link or e.enrolled
        limit 11
      ) claim
    ) a
    where s.name=p_input->>'name' and s.status='재원'
      and (not (p_input?'school') or s.school=p_input->>'school')
      and a.rows is not null
    limit 6
  ), selected as materialized (
    select q.* from candidates q where not exists(select from candidates offset 1)
      and cardinality(q.rows)<=10 and array_position(q.rows,null) is null
      and (not (p_input?'grade') or q.grade=p_input->>'grade' or p_input?'school')
  ), answers as materialized (
    select s.name,s.school,s.grade,
      dashboard_private.desk_class_occurrence_v1(c,first_day,last_day,kst,branch,s.first_lessons->c.id::text) as lesson
    from selected s cross join lateral unnest(s.rows) cid
    join public.classes c on c.id=cid
  )
  select jsonb_build_object('outcome','matched',
    'student',jsonb_build_object('name',name,'school',nullif(school,''),'grade',nullif(grade,''),
      'gradeMismatch',p_input?'grade' and grade is distinct from p_input->>'grade'),
    'classes',jsonb_agg(lesson order by lesson->>'date',lesson->>'startTime',lesson->>'className'))
  into answer from answers where lesson is not null group by name,school,grade;
  return coalesce(answer,'{"outcome":"confirm"}'::jsonb);
end $body$;
revoke all on function public.desk_student_classroom_lookup_v1(jsonb)
  from public,anon,authenticated,service_role;
grant execute on function public.desk_student_classroom_lookup_v1(jsonb) to authenticated;
commit;
