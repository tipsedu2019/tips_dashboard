-- Replace only the existing private occurrence reader; no data or grants change.
begin;
set local lock_timeout='2s';
set local statement_timeout='5s';
set local search_path='';

do $guard$
declare
  f regprocedure := pg_catalog.to_regprocedure('dashboard_private.desk_class_occurrence_v1(public.classes,date,date,timestamp,text,jsonb)');
begin
  if not exists (
    select from pg_catalog.pg_proc p where p.oid=f
      and pg_catalog.pg_get_userbyid(p.proowner)='postgres'
      and p.proacl::text='{postgres=X/postgres}'
      and p.provolatile='s' and not p.prosecdef
      and p.proconfig=array['search_path=""']
      and pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_functiondef(p.oid),'UTF8')),'hex')='9090559d24a2255e369a532a383d90b69b8665383c98ff5179a5d783cc8d3b87'
  ) then
    raise exception 'desk_occurrence_previous_drift' using errcode='55000';
  end if;
end
$guard$;

create or replace function dashboard_private.desk_class_occurrence_v1(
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
      case when item->>'makeupRequestRole'='cancel'
        or left(item->>'id',length('makeup-cancel:'))='makeup-cancel:'
        or left(item->>'sessionKey',length('makeup-cancel:'))='makeup-cancel:'
        then jsonb_build_object(
          'request',item->>'makeupRequestId',
          'idRequest',case when left(item->>'id',length('makeup-cancel:'))='makeup-cancel:' then substr(item->>'id',length('makeup-cancel:')+1) end,
          'keyRequest',case when left(item->>'sessionKey',length('makeup-cancel:'))='makeup-cancel:' then substr(item->>'sessionKey',length('makeup-cancel:')+1) end,
          'validIdentity', ident is not null and ident_count=1 and
            ((jsonb_typeof(item->'id')='string' and nullif(btrim(item->>'id'),'')=ident)
              or (coalesce(item->>'id','')='' and jsonb_typeof(item->'sessionKey')='string'
                and nullif(btrim(item->>'sessionKey'),'')=ident)),
          'canonicalTag', item->>'makeupRequestRole'='cancel'
            or (item->>'id'='makeup-cancel:'||(item->>'makeupRequestId') and item->>'sessionKey'=item->>'id'))
        end as legacy_cancel_marker,
      dashboard_private.resolve_legacy_effective_schedule_v1(
      dashboard_private.legacy_effective_input_v1(plan,item,ctx,ident_count,on_date)) as value
    from legacy where item->>'date' between p_from::text and resolve_through::text
    and ctx is not null
  ), occurrences as materialized (
    select s.id, s.session_date as day, s.schedule_state as state, s.start_time as starts,
      s.end_time as ends, s.classroom_catalog_id as room, true as valid,
      s.id::text=p_first->>'id' and s.session_key=p_first->>'key' as booked,
      null::jsonb as legacy_cancel_marker
    from public.class_lesson_sessions s
    where c.schedule_storage_mode='normalized' and s.class_id=c.id and s.session_date between p_from and p_to
    union all
    select null::uuid, (value->>'date')::date, value->>'state',
      (value#>>'{values,startTime}')::time, (value#>>'{values,endTime}')::time,
      -- A weekly/basic room may come from the obsolete class default. Only a
      -- dated authored room or a verified dated override can prove this site.
      case when value#>>'{provenance,classroomCatalogId}' in ('session','date_override','approved_override')
        then (value#>>'{values,classroomCatalogId}')::uuid end,
      value->>'kind' in ('resolved','cancelled'), booked, legacy_cancel_marker
    from resolved
  ), approved_cancellations as materialized (
    select m.id as request_id, m.original_lesson_session_id as lesson_id, m.cancel_date as day
    from public.makeup_requests m
    where m.class_id=c.id and m.cancel_date between p_from and p_to
      and m.status in ('makeup_pending','completed') and m.approved_at is not null
      and m.canceled_at is null and m.request_kind in ('cancel_only','cancel_makeup')
  ), cancellation_bindings as materialized (
    -- Legacy approval writes an exact request-owned occurrence. A null
    -- normalized ID is not a wildcard. An orphan or duplicate marker must not
    -- turn any otherwise active occurrence into a definite cancellation.
    select m.*, (select count(*)=1 and coalesce(bool_and(
      o.id=m.lesson_id or (o.valid and o.state in ('exception','skipped')
        and (o.legacy_cancel_marker->'validIdentity')='true'::jsonb
        and (o.legacy_cancel_marker->'canonicalTag')='true'::jsonb
        and o.legacy_cancel_marker->>'request'=m.request_id::text
        and coalesce(o.legacy_cancel_marker->>'idRequest',m.request_id::text)=m.request_id::text
        and coalesce(o.legacy_cancel_marker->>'keyRequest',m.request_id::text)=m.request_id::text)),false)
      from occurrences o where o.day=m.day and (o.id=m.lesson_id or
        (m.lesson_id is null and m.request_id::text in (
          o.legacy_cancel_marker->>'request',o.legacy_cancel_marker->>'idRequest',
          o.legacy_cancel_marker->>'keyRequest')))) as bound
    from approved_cancellations m
  ), classified as materialized (
    -- A malformed request-owned active row bypassed the common resolver's
    -- date override. Its raw room cannot prove the student's campus.
    select o.id,o.day,o.state,o.starts,o.ends,
      case when o.legacy_cancel_marker is null then o.room end as room,o.valid, case
      when not o.valid or o.state='tbd' then 'check'
      when o.legacy_cancel_marker is not null and o.state not in ('skipped','exception') then 'check'
      when o.state='skipped' or (o.state='exception' and o.id is null)
        or exists (select from cancellation_bindings m
          where m.day=o.day and m.bound and m.lesson_id=o.id)
        then 'cancelled'
      when o.state<>'makeup' and exists (select from cancellation_bindings m
        where m.day=o.day and not m.bound) then 'check'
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
    -- A dated approval without any authoritative occurrence is a blocker,
    -- not evidence of cancellation or of the student's branch.
    select null::uuid,m.day,'tbd',null::time,null::time,null::uuid,false,'check'
    from approved_cancellations m
    where m.day is distinct from overflow_day and not exists(select from occurrences o where o.day=m.day)
      and (nullif(btrim(c.end_date),'') is null or m.day::text<=c.end_date)
  ), scoped as (
    select t.*, r.name as room_name, r.campus, r.is_visible,
      count(*) filter (where t.disposition<>'cancelled') over occurrence as simultaneous,
      case when t.disposition='cancelled'
        then bool_and(r.campus is not null and r.campus is not distinct from p_site) over occurrence
        else bool_and(r.campus is not null and r.campus is not distinct from p_site)
          filter (where t.disposition<>'cancelled') over occurrence
      end as site_verified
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

do $guard$
declare
  f regprocedure := pg_catalog.to_regprocedure('dashboard_private.desk_class_occurrence_v1(public.classes,date,date,timestamp,text,jsonb)');
begin
  if not exists (
    select from pg_catalog.pg_proc p where p.oid=f
      and pg_catalog.pg_get_userbyid(p.proowner)='postgres'
      and p.proacl::text='{postgres=X/postgres}'
      and p.provolatile='s' and not p.prosecdef
      and p.proconfig=array['search_path=""']
      and pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_functiondef(p.oid),'UTF8')),'hex')='819cdeb657a6405114155c77994094a3a70e713383a051c376a1fadd9031287c'
  ) then
    raise exception 'desk_occurrence_installed_drift' using errcode='55000';
  end if;
end
$guard$;
commit;
