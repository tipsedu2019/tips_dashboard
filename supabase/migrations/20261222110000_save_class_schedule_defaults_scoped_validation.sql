-- Scope standalone save_class_schedule_defaults_v1 writes so saving basic
-- weekly defaults never scans legacy historical schedule_plan sessions twice.
-- Preserves all weekly/unresolved/future-dated conflict guards, locks, ACLs,
-- idempotency receipts, invalidation signals, and compound-transaction fallback.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '120s';

create table dashboard_private.timetable_defaults_write_scopes (
  transaction_id bigint primary key,
  actor_id uuid not null,
  api_role text not null,
  class_id uuid not null,
  request_key uuid not null
);
alter table dashboard_private.timetable_defaults_write_scopes owner to postgres;
alter table dashboard_private.timetable_defaults_write_scopes enable row level security;
revoke all on dashboard_private.timetable_defaults_write_scopes from public, anon, authenticated, service_role;

create or replace function dashboard_private.validate_timetable_defaults_weekly_change_v1(
  p_old_weekly jsonb,
  p_new_weekly jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $f$
declare
  comparison_cutoff date := (now() at time zone 'Asia/Seoul')::date;
  old_weekly_keys jsonb[];
  new_weekly_slots jsonb[] := '{}'::jsonb[];
  new_weekdays integer[];
  x jsonb;
  y jsonb;
  b jsonb;
  d date;
  s record;
  c public.classes;
  v jsonb;
  dt date;
  state text;
  ident text;
  a int;
  end_m int;
  tid uuid;
  rid uuid;
  catalogs jsonb;
  effective_context jsonb;
  defaults jsonb;
  lookup_plan jsonb;
  identity_counts jsonb;
  date_counts jsonb;
  default_bounds_complete boolean;
  default_weekdays integer[];
  c_is_operating_weekly boolean;
  c_is_closed boolean;
  c_close_cutoff date;
  effective_input jsonb;
  effective jsonb;
  blocker jsonb;
  session_obj jsonb;
  occupancy jsonb;
  future_rows jsonb[];
  dated_confirmed jsonb := '[]'::jsonb;
  dated_unresolved jsonb := '[]'::jsonb;
  diagnostic_mode text;
  diagnostic_message text;
  diagnostic_detail text;
  diagnostic_confirmed jsonb := '[]'::jsonb;
  diagnostic_unresolved jsonb := '[]'::jsonb;
  diagnostic_confirmed_count int := 0;
  diagnostic_unresolved_count int := 0;
  diagnostic_missing text[];
  diagnostic_row jsonb;
  diagnostic_class_name text;
  diagnostic_teacher_name text;
  diagnostic_classroom_name text;
begin
  if p_old_weekly->'shadowSlots' = p_new_weekly->'shadowSlots'
     and p_old_weekly->'unresolvedOccupancies' = p_new_weekly->'unresolvedOccupancies' then
    return;
  end if;

  -- Check 1: newly introduced weekly unresolved occupancies.
  if exists (
    select u - 'label' from jsonb_array_elements(p_new_weekly->'unresolvedOccupancies') u
    except
    select ou - 'label' from jsonb_array_elements(p_old_weekly->'unresolvedOccupancies') ou
  ) then
    diagnostic_mode := 'introduced_unknown';
    raise exception using errcode = '23P01', message = 'timetable_resource_conflict';
  end if;

  select coalesce(array_agg(dashboard_private.timetable_occupancy_key_v1(ow)), '{}'::jsonb[])
  into old_weekly_keys
  from jsonb_array_elements(p_old_weekly->'shadowSlots') ow;

  for x in select value from jsonb_array_elements(p_new_weekly->'shadowSlots') loop
    if dashboard_private.timetable_occupancy_key_v1(x) = any(old_weekly_keys) then
      continue;
    end if;
    new_weekly_slots := array_append(new_weekly_slots, x);
  end loop;

  if cardinality(new_weekly_slots) = 0 then
    return;
  end if;

  -- Check 2: newly introduced weekly slots vs operating weekly slots and blockers.
  foreach x in array new_weekly_slots loop
    if exists (
      select 1 from jsonb_array_elements(p_new_weekly->'unresolvedOccupancies') u
      where dashboard_private.timetable_blocker_intersects_v2(x, u)
    ) or exists (
      select 1 from jsonb_array_elements(p_new_weekly->'shadowSlots') ws
      where ws->>'weekday' = x->>'weekday'
        and dashboard_private.timetable_intersects_v1(x, ws)
    ) then
      diagnostic_mode := 'weekly';
      raise exception using errcode = '23P01', message = 'timetable_resource_conflict';
    end if;
  end loop;

  select coalesce(array_agg(distinct (slot->>'weekday')::int), '{}'::integer[])
  into new_weekdays
  from unnest(new_weekly_slots) slot;

  -- Check 3a: future normalized dated sessions on changed weekdays.
  for s in
    select
      lesson.id,
      lesson.class_id,
      lesson.source_schedule_slot_id,
      lesson.session_date,
      lesson.schedule_state,
      lesson.start_time,
      lesson.end_time,
      lesson.revision,
      lesson.classroom_name_snapshot,
      class_row.name as class_name,
      (lesson.classroom_catalog_id is null
       and btrim(coalesce(lesson.classroom_name_snapshot, '')) in ('', '미정', '강의실 미정')
       and not exists (select 1 from public.classroom_catalogs where name = btrim(lesson.classroom_name_snapshot))) as classroom_unassigned,
      coalesce(lesson.teacher_catalog_id, (select min(id::text)::uuid from public.teacher_catalogs where name = btrim(lesson.teacher_name_snapshot) having count(*) = 1)) as teacher_catalog_id,
      coalesce(lesson.classroom_catalog_id, (select min(id::text)::uuid from public.classroom_catalogs where name = btrim(lesson.classroom_name_snapshot) having count(*) = 1)) as classroom_catalog_id
    from public.class_lesson_sessions lesson
    join public.classes class_row on class_row.id = lesson.class_id
    where class_row.schedule_storage_mode = 'normalized'
      and lesson.session_date >= comparison_cutoff
      and extract(dow from lesson.session_date)::int = any(new_weekdays)
      and lesson.schedule_state in ('active', 'exception', 'makeup')
      and (
        dashboard_private.academic_class_status_v1(
          class_row.status,
          nullif(btrim(class_row.start_date), '')::date,
          nullif(btrim(class_row.end_date), '')::date
        ) <> '종강'
        or lesson.session_date < coalesce((class_row.closed_at at time zone 'Asia/Seoul')::date, comparison_cutoff)
      )
    order by lesson.session_date, lesson.id
  loop
    foreach x in array new_weekly_slots loop
      if (x->>'weekday')::int <> extract(dow from s.session_date)::int then
        continue;
      end if;
      -- Respect exact timetable_effective_date_v1 override rule: an authoritative
      -- dated session for this class+sourceSlotId replaces the weekly default on s.session_date.
      if x->>'sourceSlotId' is not null and exists (
        select 1 from public.class_lesson_sessions ov
        where ov.class_id = (x->>'classId')::uuid
          and ov.session_date = s.session_date
          and ov.source_schedule_slot_id = (x->>'sourceSlotId')::uuid
      ) then
        continue;
      end if;
      if s.teacher_catalog_id is null
         or (s.classroom_catalog_id is null and not s.classroom_unassigned)
         or s.start_time is null
         or s.end_time is null
         or extract(second from s.start_time) <> 0
         or extract(second from s.end_time) <> 0 then
        blocker := jsonb_build_object(
          'classId', s.class_id,
          'label', s.class_name,
          'scope', 'all',
          'resourceId', null,
          'reason', 'incomplete_read',
          'date', s.session_date,
          'startMinute', case when extract(second from s.start_time) = 0 and extract(second from s.end_time) = 0 then extract(epoch from s.start_time)::int / 60 end,
          'endMinute', case when extract(second from s.start_time) = 0 and extract(second from s.end_time) = 0 then extract(epoch from s.end_time)::int / 60 end,
          'teacherId', s.teacher_catalog_id,
          'classroomId', s.classroom_catalog_id,
          'sessionId', s.id,
          'occupancyFingerprint', md5((jsonb_build_array(s.class_id, s.source_schedule_slot_id, s.session_date, s.schedule_state, s.start_time, s.end_time, s.teacher_catalog_id, s.classroom_catalog_id) || case when s.classroom_catalog_id is null and not s.classroom_unassigned then jsonb_build_array(s.classroom_name_snapshot) else '[]'::jsonb end)::text)
        );
        if dashboard_private.timetable_blocker_intersects_v2(x || jsonb_build_object('date', s.session_date), blocker) then
          d := s.session_date;
          dated_unresolved := jsonb_build_array(blocker);
          diagnostic_mode := 'dated';
          raise exception using errcode = '23P01', message = 'timetable_resource_conflict';
        end if;
      else
        session_obj := jsonb_build_object(
          'id', 'session:' || s.id::text,
          'classId', s.class_id,
          'sourceSlotId', s.source_schedule_slot_id,
          'date', s.session_date,
          'state', s.schedule_state,
          'startMinute', extract(epoch from s.start_time)::int / 60,
          'endMinute', extract(epoch from s.end_time)::int / 60,
          'teacherId', s.teacher_catalog_id,
          'classroomId', s.classroom_catalog_id,
          'revision', s.revision
        );
        if dashboard_private.timetable_intersects_v1(x, session_obj) then
          d := s.session_date;
          dated_confirmed := jsonb_build_array(session_obj);
          diagnostic_mode := 'dated';
          raise exception using errcode = '23P01', message = 'timetable_resource_conflict';
        end if;
      end if;
    end loop;
  end loop;

  -- Check 3b: future legacy dated sessions on changed weekdays, plus scalar/dateless/
  -- invalid-calendar-date legacy entries which produce date:null blockers (exact parity
  -- with read_timetable_operating_reference_v1 / project_class_close_occupancy_v1).
  for c in
    select * from public.classes cl
    where cl.schedule_storage_mode <> 'normalized'
      and (
        (cl.schedule_plan ? 'sessions' and jsonb_typeof(cl.schedule_plan->'sessions') <> 'array')
        or exists (
          select 1
          from jsonb_array_elements(
            case when jsonb_typeof(cl.schedule_plan->'sessions') = 'array'
                 then cl.schedule_plan->'sessions' else '[]'::jsonb end
          ) lv
          where case
            when jsonb_typeof(lv) <> 'object'
              or lv->>'date' is null
              or lv->>'date' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
              then true
            when (lv->>'date') >= to_char(comparison_cutoff, 'YYYY-MM-DD')
              then true
            else
              substring(lv->>'date' from 6 for 2)::int not between 1 and 12
              or substring(lv->>'date' from 9 for 2)::int not between 1 and 31
              or (substring(lv->>'date' from 6 for 2)::int = 2 and substring(lv->>'date' from 9 for 2)::int > 28)
              or (substring(lv->>'date' from 6 for 2)::int in (4, 6, 9, 11) and substring(lv->>'date' from 9 for 2)::int > 30)
          end
        )
      )
    order by cl.id
  loop
    c_is_closed := dashboard_private.academic_class_status_v1(
      c.status,
      nullif(btrim(c.start_date), '')::date,
      nullif(btrim(c.end_date), '')::date
    ) = '종강';
    c_close_cutoff := case when c_is_closed then coalesce((c.closed_at at time zone 'Asia/Seoul')::date, comparison_cutoff) else null end;

    if c.schedule_plan ? 'sessions' and jsonb_typeof(c.schedule_plan->'sessions') <> 'array' then
      blocker := jsonb_build_object(
        'classId', c.id,
        'label', c.name,
        'scope', 'all',
        'resourceId', null,
        'reason', 'incomplete_read',
        'date', null
      );
      foreach x in array new_weekly_slots loop
        if dashboard_private.timetable_blocker_intersects_v2(x, blocker) then
          d := null;
          dated_unresolved := jsonb_build_array(blocker);
          diagnostic_mode := 'dated';
          raise exception using errcode = '23P01', message = 'timetable_resource_conflict';
        end if;
      end loop;
      continue;
    end if;

    -- Collect valid future sessions on new_weekdays plus scalar/dateless/malformed/
    -- invalid-calendar-date entries safely (no throwing to_date in SQL).
    future_rows := '{}'::jsonb[];
    for v in
      select value from jsonb_array_elements(c.schedule_plan->'sessions')
      where case
        when jsonb_typeof(value) <> 'object'
          or value->>'date' is null
          or value->>'date' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
          then true
        when (value->>'date') >= to_char(comparison_cutoff, 'YYYY-MM-DD')
          then true
        else
          substring(value->>'date' from 6 for 2)::int not between 1 and 12
          or substring(value->>'date' from 9 for 2)::int not between 1 and 31
          or (substring(value->>'date' from 6 for 2)::int = 2 and substring(value->>'date' from 9 for 2)::int > 28)
          or (substring(value->>'date' from 6 for 2)::int in (4, 6, 9, 11) and substring(value->>'date' from 9 for 2)::int > 30)
      end
    loop
      if jsonb_typeof(v) <> 'object'
         or v->>'date' is null
         or v->>'date' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
        future_rows := array_append(future_rows, v);
        continue;
      end if;

      dt := null;
      begin
        dt := (v->>'date')::date;
        if dt::text is distinct from v->>'date' then
          dt := null;
        end if;
      exception when invalid_datetime_format or datetime_field_overflow then
        dt := null;
      end;

      if dt is null then
        future_rows := array_append(future_rows, v);
        continue;
      end if;

      if dt < comparison_cutoff
         or not (extract(dow from dt)::int = any(new_weekdays))
         or (c_is_closed and dt >= c_close_cutoff) then
        continue;
      end if;

      future_rows := array_append(future_rows, v);
    end loop;

    if cardinality(future_rows) = 0 then
      continue;
    end if;

    if catalogs is null then
      select jsonb_build_object(
        'teachers', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by id), '[]'::jsonb) from public.teacher_catalogs),
        'rooms', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by id), '[]'::jsonb) from public.classroom_catalogs)
      ) into catalogs;
    end if;

    c_is_operating_weekly :=
      dashboard_private.academic_class_status_v1(
        c.status,
        nullif(btrim(c.start_date), '')::date,
        nullif(btrim(c.end_date), '')::date
      ) = '수강'
      or (
        c.status = '개강 준비'
        and exists (
          select 1 from dashboard_private.timetable_plan_transfers tr
          where tr.selected_mapping @> jsonb_build_array(jsonb_build_object('targetClassId', c.id))
        )
      );

    lookup_plan := jsonb_build_object('sessionSchedules', c.schedule_plan->'sessionSchedules');
    effective_context := dashboard_private.legacy_effective_context_v1(c, catalogs);
    defaults := effective_context->'weekly';

    select not exists (
             select 1 from jsonb_array_elements(defaults->'unresolvedOccupancies') z
             where z->>'weekday' is null or z->>'startMinute' is null or z->>'endMinute' is null
           ),
           coalesce((
             select array_agg(distinct (z->>'weekday')::int)
             from jsonb_array_elements((defaults->'shadowSlots') || (defaults->'unresolvedOccupancies')) z
             where z->>'weekday' is not null
           ), '{}'::integer[])
    into default_bounds_complete, default_weekdays;

    select coalesce(jsonb_object_agg(identity_key, n), '{}'::jsonb)
    into identity_counts
    from (
      select coalesce(lx->>'id', lx->>'sessionKey') identity_key, count(*) n
      from jsonb_array_elements(c.schedule_plan->'sessions') lx
      where coalesce(lx->>'id', lx->>'sessionKey') is not null
      group by 1
    ) counts;

    select coalesce(jsonb_object_agg(date_key, n), '{}'::jsonb)
    into date_counts
    from (
      select lx->>'date' date_key, count(*) n
      from jsonb_array_elements(c.schedule_plan->'sessions') lx
      where lx->>'date' is not null
      group by 1
    ) counts;

    foreach v in array future_rows loop
      dt := null;
      if jsonb_typeof(v) = 'object' and v->>'date' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
        begin
          dt := (v->>'date')::date;
          if dt::text is distinct from v->>'date' then
            dt := null;
          end if;
        exception when invalid_datetime_format or datetime_field_overflow then
          dt := null;
        end;
      end if;

      if jsonb_typeof(v) <> 'object' then
        blocker := jsonb_build_object(
          'classId', c.id,
          'label', c.name,
          'scope', 'all',
          'resourceId', null,
          'reason', 'incomplete_read',
          'date', null,
          'startMinute', null,
          'endMinute', null,
          'teacherId', null,
          'classroomId', null,
          'occupancyFingerprint', md5(jsonb_build_array(v)::text)
        );
        foreach x in array new_weekly_slots loop
          if dashboard_private.timetable_blocker_intersects_v2(x, blocker) then
            d := null;
            dated_unresolved := jsonb_build_array(blocker);
            diagnostic_mode := 'dated';
            raise exception using errcode = '23P01', message = 'timetable_resource_conflict';
          end if;
        end loop;
        continue;
      end if;

      state := coalesce(nullif(v->>'scheduleState', ''), nullif(v->>'state', ''), 'active');
      ident := coalesce(nullif(v->>'id', ''), nullif(v->>'sessionKey', ''));

      -- Valid unique cancellation suppresses weekly defaults without occupying resources.
      if dt is not null
         and state in ('exception', 'skipped', 'tbd')
         and ident is not null
         and coalesce((identity_counts->>ident)::bigint, 0) = 1
         and coalesce((date_counts->>(v->>'date'))::bigint, 0) = 1 then
        continue;
      end if;

      -- Inherited active weekly row on an operating class is already checked by Check 2.
      if dt is not null
         and c_is_operating_weekly
         and state = 'active'
         and coalesce(v->'isForced', 'false'::jsonb) = 'false'::jsonb
         and coalesce(v->>'originalDate', '') = ''
         and coalesce(v->>'makeupDate', '') = ''
         and not (v ?| array['startTime', 'endTime', 'teacherCatalogId', 'classroomCatalogId', 'teacherName', 'classroomName'])
         and not (v ? 'sourceSlotId')
         and jsonb_typeof(lookup_plan#>array['sessionSchedules', v->>'date']) is distinct from 'object'
         and not ((effective_context->'approvedByIdentity') ? coalesce(v->>'id', ''))
         and ident is not null
         and coalesce((identity_counts->>ident)::bigint, 0) = 1
         and coalesce((date_counts->>(v->>'date'))::int, 0) = 1
         and default_bounds_complete
         and coalesce(extract(dow from dt)::int = any(default_weekdays), false) then
        continue;
      end if;

      effective_input := dashboard_private.legacy_effective_input_v1(
        lookup_plan,
        v,
        effective_context,
        coalesce((identity_counts->>ident)::int, 0),
        coalesce((date_counts->>(v->>'date'))::int, 0)
      );
      effective := dashboard_private.resolve_legacy_effective_schedule_v1(effective_input);
      a := null;
      end_m := null;
      if effective#>>'{values,startTime}' is not null then
        a := extract(epoch from (effective#>>'{values,startTime}')::time)::int / 60;
      end if;
      if effective#>>'{values,endTime}' is not null then
        end_m := extract(epoch from (effective#>>'{values,endTime}')::time)::int / 60;
      end if;
      if effective->'errors' ? 'invalid_time_range' then
        a := null;
        end_m := null;
      end if;
      tid := (effective#>>'{values,teacherCatalogId}')::uuid;
      rid := (effective#>>'{values,classroomCatalogId}')::uuid;

      if effective->>'kind' = 'resolved' and dt is not null then
        session_obj := jsonb_build_object(
          'id', 'legacy-session:' || c.id::text || ':' || coalesce(ident, ''),
          'classId', c.id,
          'sourceSlotId', null,
          'date', dt,
          'state', state,
          'startMinute', a,
          'endMinute', end_m,
          'teacherId', tid,
          'classroomId', rid,
          'revision', 0
        );
        foreach x in array new_weekly_slots loop
          if (x->>'weekday')::int <> extract(dow from dt)::int then
            continue;
          end if;
          if dashboard_private.timetable_intersects_v1(x, session_obj) then
            d := dt;
            dated_confirmed := jsonb_build_array(session_obj);
            diagnostic_mode := 'dated';
            raise exception using errcode = '23P01', message = 'timetable_resource_conflict';
          end if;
        end loop;
      else
        occupancy := v - array['memo', 'publicNote', 'teacherNote', 'textbook', 'textbooks', 'homework', 'content', 'lessonContent', 'learningContent', 'textbookEntries', 'progressStatus', 'sessionKey', 'session_key', 'billingId', 'billingLabel', 'billingColor', 'sessionNumber', 'state']
          || jsonb_build_object('identity', ident, 'scheduleState', state);
        blocker := jsonb_build_object(
          'classId', c.id,
          'label', c.name,
          'scope', 'all',
          'resourceId', null,
          'reason', 'incomplete_read',
          'date', dt,
          'startMinute', a,
          'endMinute', end_m,
          'teacherId', tid,
          'classroomId', rid,
          'occupancyFingerprint', md5(jsonb_build_array(occupancy, effective_input->'dateOverride', effective->'values', effective->'errors')::text)
        );
        foreach x in array new_weekly_slots loop
          if dt is not null and (x->>'weekday')::int <> extract(dow from dt)::int then
            continue;
          end if;
          if dashboard_private.timetable_blocker_intersects_v2(
               case when dt is not null then x || jsonb_build_object('date', dt) else x end,
               blocker
             ) then
            d := dt;
            dated_unresolved := jsonb_build_array(blocker);
            diagnostic_mode := 'dated';
            raise exception using errcode = '23P01', message = 'timetable_resource_conflict';
          end if;
        end loop;
      end if;
    end loop;
  end loop;

exception when exclusion_violation then
  get stacked diagnostics diagnostic_message = MESSAGE_TEXT;
  if diagnostic_message <> 'timetable_resource_conflict'
     or current_setting('role', true) is distinct from 'authenticated' then
    raise;
  end if;
  begin
    perform dashboard_private.agent_require_admin_v1();
    if diagnostic_mode in ('weekly', 'dated') then
      for y in
        select value from jsonb_array_elements(
          case when diagnostic_mode = 'weekly'
               then p_new_weekly->'shadowSlots'
               else dated_confirmed end
        )
        where (diagnostic_mode <> 'weekly' or value->>'weekday' = x->>'weekday')
          and dashboard_private.timetable_intersects_v1(x, value)
        order by value->>'classId', value->>'id'
      loop
        if x->>'teacherId' is null or y->>'teacherId' is null
           or x->>'startMinute' is null or x->>'endMinute' is null
           or y->>'startMinute' is null or y->>'endMinute' is null then
          continue;
        end if;
        diagnostic_confirmed_count := diagnostic_confirmed_count + 1;
        if diagnostic_confirmed_count > 20 then continue; end if;
        select name into diagnostic_class_name from public.classes where id = (y->>'classId')::uuid;
        diagnostic_teacher_name := null;
        diagnostic_classroom_name := null;
        if x->>'teacherId' = y->>'teacherId' then
          select name into diagnostic_teacher_name from public.teacher_catalogs where id = (y->>'teacherId')::uuid;
        end if;
        if x->>'classroomId' = y->>'classroomId' then
          select name into diagnostic_classroom_name from public.classroom_catalogs where id = (y->>'classroomId')::uuid;
        end if;
        diagnostic_row := jsonb_strip_nulls(jsonb_build_object(
          'className', diagnostic_class_name,
          'date', case when diagnostic_mode = 'dated' then to_jsonb(d) end,
          'weekday', case when diagnostic_mode = 'weekly' then y->'weekday' end,
          'startMinute', (y->>'startMinute')::int,
          'endMinute', (y->>'endMinute')::int,
          'overlapStartMinute', greatest((x->>'startMinute')::int, (y->>'startMinute')::int),
          'overlapEndMinute', least((x->>'endMinute')::int, (y->>'endMinute')::int),
          'teacherName', diagnostic_teacher_name,
          'classroomName', diagnostic_classroom_name,
          'sameClass', case when x->>'classId' = y->>'classId' then true end
        ));
        diagnostic_confirmed := diagnostic_confirmed || jsonb_build_array(diagnostic_row);
      end loop;
    end if;
    for y in
      select ub from jsonb_array_elements(
        case when diagnostic_mode = 'dated'
             then dated_unresolved
             else p_new_weekly->'unresolvedOccupancies' end
      ) ub
      where case
        when diagnostic_mode = 'introduced_unknown' then
          not exists (
            select 1 from jsonb_array_elements(p_old_weekly->'unresolvedOccupancies') ob
            where ob - 'label' = ub - 'label'
          )
        when diagnostic_mode = 'weekly' then
          dashboard_private.timetable_blocker_intersects_v2(x, ub)
        when diagnostic_mode = 'dated' then
          (ub->>'date' is null or (ub->>'date')::date = d)
          and dashboard_private.timetable_blocker_intersects_v2(x || jsonb_build_object('date', d), ub)
        else false
      end
      order by ub->>'classId', ub->>'date', ub->>'occupancyFingerprint'
    loop
      diagnostic_unresolved_count := diagnostic_unresolved_count + 1;
      if diagnostic_unresolved_count > 20 then continue; end if;
      select name into diagnostic_class_name from public.classes where id = (y->>'classId')::uuid;
      diagnostic_missing := '{}';
      if y->>'date' is null and y->>'weekday' is null then diagnostic_missing := array_append(diagnostic_missing, 'date'); end if;
      if y->>'startMinute' is null or y->>'endMinute' is null then diagnostic_missing := array_append(diagnostic_missing, 'time'); end if;
      if y->>'teacherId' is null then diagnostic_missing := array_append(diagnostic_missing, 'teacher'); end if;
      if y->>'classroomId' is null then diagnostic_missing := array_append(diagnostic_missing, 'classroom'); end if;
      if cardinality(diagnostic_missing) = 0 then diagnostic_missing := array['schedule']; end if;
      diagnostic_unresolved := diagnostic_unresolved || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
        'className', diagnostic_class_name,
        'date', y->'date',
        'weekday', y->'weekday',
        'missingFields', to_jsonb(diagnostic_missing)
      )));
    end loop;
    diagnostic_detail := jsonb_build_object(
      'version', 1,
      'confirmed', diagnostic_confirmed,
      'unresolved', diagnostic_unresolved,
      'confirmedCount', diagnostic_confirmed_count,
      'unresolvedCount', diagnostic_unresolved_count,
      'truncated', diagnostic_confirmed_count > 20 or diagnostic_unresolved_count > 20
    )::text;
  exception when others then
    diagnostic_detail := null;
  end;
  if diagnostic_detail is null then
    raise;
  end if;
  raise exception using errcode = '23P01', message = 'timetable_resource_conflict', detail = diagnostic_detail;
end $f$;
alter function dashboard_private.validate_timetable_defaults_weekly_change_v1(jsonb, jsonb) owner to postgres;
revoke all on function dashboard_private.validate_timetable_defaults_weekly_change_v1(jsonb, jsonb) from public, anon, authenticated, service_role;

create or replace function dashboard_private.timetable_operating_before_statement_v1()
returns trigger
language plpgsql
security definer
set search_path = ''
as $f$
declare
  scope dashboard_private.class_lesson_input_scopes;
  d_scope dashboard_private.timetable_defaults_write_scopes;
begin
  select * into scope from dashboard_private.class_lesson_input_scopes where transaction_id = txid_current();
  if found then
    if pg_trigger_depth() <> 1
       or (case when scope.operation = 'makeup_approve'
                then dashboard_private.makeup_approval_scope_actor_matches_v1(scope) is not true
                else scope.actor_id is distinct from auth.uid() end)
       or scope.api_role is distinct from coalesce(current_setting('role', true), 'none')
       or scope.relation_id <> tg_relid
       or scope.write_operation <> tg_op
       or scope.statement_started
       or scope.statement_finished then
      raise exception using errcode = '42501', message = 'class_lesson_input_scope_invalid';
    end if;
    update dashboard_private.class_lesson_input_scopes set statement_started = true where transaction_id = txid_current();
    return null;
  end if;
  select * into d_scope from dashboard_private.timetable_defaults_write_scopes where transaction_id = txid_current();
  if found then
    if d_scope.actor_id is distinct from auth.uid()
       or d_scope.api_role is distinct from coalesce(current_setting('role', true), 'none')
       or not (
         (tg_relid = 'public.class_schedule_slots'::regclass and tg_op in ('INSERT', 'UPDATE', 'DELETE') and pg_trigger_depth() = 1)
         or (tg_relid = 'public.classes'::regclass and tg_op = 'UPDATE' and pg_trigger_depth() = 1)
         or (tg_relid = 'public.class_lesson_sessions'::regclass and tg_op = 'UPDATE' and pg_trigger_depth() >= 1)
       ) then
      raise exception using errcode = '42501', message = 'timetable_defaults_write_scope_invalid';
    end if;
    return null;
  end if;
  perform dashboard_private.lock_timetable_operating_resources_v1();
  if not exists (select 1 from dashboard_private.timetable_operating_write_baselines where transaction_id = txid_current()) then
    insert into dashboard_private.timetable_operating_write_baselines(transaction_id, reference)
    values (txid_current(), dashboard_private.read_timetable_operating_reference_v1());
  end if;
  return null;
end $f$;
alter function dashboard_private.timetable_operating_before_statement_v1() owner to postgres;
revoke all on function dashboard_private.timetable_operating_before_statement_v1() from public, anon, authenticated, service_role;

create or replace function dashboard_private.timetable_operating_after_statement_v1()
returns trigger
language plpgsql
security definer
set search_path = ''
as $f$
declare
  scope dashboard_private.class_lesson_input_scopes;
  d_scope dashboard_private.timetable_defaults_write_scopes;
begin
  select * into scope from dashboard_private.class_lesson_input_scopes where transaction_id = txid_current();
  if found then
    if pg_trigger_depth() <> 1
       or (case when scope.operation = 'makeup_approve'
                then dashboard_private.makeup_approval_scope_actor_matches_v1(scope) is not true
                else scope.actor_id is distinct from auth.uid() end)
       or scope.api_role is distinct from coalesce(current_setting('role', true), 'none')
       or scope.relation_id <> tg_relid
       or scope.write_operation <> tg_op
       or not scope.statement_started
       or scope.statement_finished
       or cardinality(scope.consumed_ids) <> (select count(*) from jsonb_object_keys(scope.expected_rows)) then
      raise exception using errcode = '42501', message = 'class_lesson_input_scope_invalid';
    end if;
    update dashboard_private.class_lesson_input_scopes set statement_finished = true where transaction_id = txid_current();
    return null;
  end if;
  select * into d_scope from dashboard_private.timetable_defaults_write_scopes where transaction_id = txid_current();
  if found then
    if d_scope.actor_id is distinct from auth.uid()
       or d_scope.api_role is distinct from coalesce(current_setting('role', true), 'none')
       or not (
         (tg_relid = 'public.class_schedule_slots'::regclass and tg_op in ('INSERT', 'UPDATE', 'DELETE') and pg_trigger_depth() = 1)
         or (tg_relid = 'public.classes'::regclass and tg_op = 'UPDATE' and pg_trigger_depth() = 1)
         or (tg_relid = 'public.class_lesson_sessions'::regclass and tg_op = 'UPDATE' and pg_trigger_depth() >= 1)
       ) then
      raise exception using errcode = '42501', message = 'timetable_defaults_write_scope_invalid';
    end if;
    return null;
  end if;
  delete from dashboard_private.timetable_close_validation_proofs where transaction_id = txid_current();
  update dashboard_private.timetable_operating_write_baselines set ready = true where transaction_id = txid_current();
  return null;
end $f$;
alter function dashboard_private.timetable_operating_after_statement_v1() owner to postgres;
revoke all on function dashboard_private.timetable_operating_after_statement_v1() from public, anon, authenticated, service_role;

create or replace function dashboard_private.class_lesson_input_after_row_v1()
returns trigger
language plpgsql
security definer
set search_path = ''
as $f$
declare
  scope dashboard_private.class_lesson_input_scopes;
  d_scope dashboard_private.timetable_defaults_write_scopes;
  ident text;
  before_row jsonb;
  after_row jsonb;
  expected jsonb;
begin
  select * into scope from dashboard_private.class_lesson_input_scopes where transaction_id = txid_current();
  if not found then
    select * into d_scope from dashboard_private.timetable_defaults_write_scopes where transaction_id = txid_current();
    if not found then
      return null;
    end if;
    if d_scope.actor_id is distinct from auth.uid()
       or d_scope.api_role is distinct from coalesce(current_setting('role', true), 'none') then
      raise exception using errcode = '42501', message = 'timetable_defaults_write_scope_invalid';
    end if;
    if tg_relid = 'public.class_schedule_slots'::regclass then
      if pg_trigger_depth() <> 1 then
        raise exception using errcode = '42501', message = 'timetable_defaults_write_scope_invalid';
      end if;
      if tg_op = 'INSERT' then
        if new.class_id is distinct from d_scope.class_id then
          raise exception using errcode = '42501', message = 'timetable_defaults_write_scope_invalid';
        end if;
      elsif tg_op = 'UPDATE' then
        if old.class_id is distinct from d_scope.class_id or new.class_id is distinct from d_scope.class_id then
          raise exception using errcode = '42501', message = 'timetable_defaults_write_scope_invalid';
        end if;
      elsif tg_op = 'DELETE' then
        if old.class_id is distinct from d_scope.class_id then
          raise exception using errcode = '42501', message = 'timetable_defaults_write_scope_invalid';
        end if;
      else
        raise exception using errcode = '42501', message = 'timetable_defaults_write_scope_invalid';
      end if;
      return null;
    elsif tg_relid = 'public.classes'::regclass then
      if pg_trigger_depth() <> 1 or tg_op <> 'UPDATE' then
        raise exception using errcode = '42501', message = 'timetable_defaults_write_scope_invalid';
      end if;
      if old.id <> d_scope.class_id
         or new.id <> d_scope.class_id
         or (to_jsonb(new) - array['schedule_revision', 'schedule', 'teacher', 'room', 'updated_at'])
            is distinct from (to_jsonb(old) - array['schedule_revision', 'schedule', 'teacher', 'room', 'updated_at']) then
        raise exception using errcode = '42501', message = 'timetable_defaults_write_scope_invalid';
      end if;
      return null;
    elsif tg_relid = 'public.class_lesson_sessions'::regclass then
      if tg_op <> 'UPDATE' then
        raise exception using errcode = '42501', message = 'timetable_defaults_write_scope_invalid';
      end if;
      if old.class_id <> d_scope.class_id
         or new.class_id <> d_scope.class_id
         or old.source_schedule_slot_id is null
         or new.source_schedule_slot_id is not null
         or (to_jsonb(new) - array['source_schedule_slot_id', 'updated_at'])
            is distinct from (to_jsonb(old) - array['source_schedule_slot_id', 'updated_at']) then
        raise exception using errcode = '42501', message = 'timetable_defaults_write_scope_invalid';
      end if;
      return null;
    end if;
    raise exception using errcode = '42501', message = 'timetable_defaults_write_scope_invalid';
  end if;
  if pg_trigger_depth() <> 1
     or (case when scope.operation = 'makeup_approve'
              then dashboard_private.makeup_approval_scope_actor_matches_v1(scope) is not true
              else scope.actor_id is distinct from auth.uid() end)
     or scope.api_role is distinct from coalesce(current_setting('role', true), 'none')
     or scope.relation_id <> tg_relid
     or scope.write_operation <> tg_op
     or not scope.statement_started
     or scope.statement_finished then
    raise exception using errcode = '42501', message = 'class_lesson_input_scope_invalid';
  end if;
  ident := new.id::text;
  if ident = any(scope.consumed_ids) or not scope.expected_rows ? ident then
    raise exception using errcode = '42501', message = 'class_lesson_input_scope_invalid';
  end if;
  expected := scope.expected_rows->ident;
  after_row := to_jsonb(new) - 'updated_at';
  if tg_op = 'INSERT' then
    before_row := 'null'::jsonb;
    after_row := after_row - 'created_at';
  else
    before_row := to_jsonb(old) - 'updated_at';
  end if;
  if before_row is distinct from expected->'before'
     or after_row is distinct from expected->'after'
     or (tg_relid = 'public.classes'::regclass and new.id <> scope.class_id)
     or (tg_relid = 'public.class_lesson_sessions'::regclass and (after_row->>'class_id')::uuid <> scope.class_id) then
    raise exception using errcode = '42501', message = 'class_lesson_input_scope_invalid';
  end if;
  update dashboard_private.class_lesson_input_scopes set consumed_ids = array_append(consumed_ids, ident) where transaction_id = txid_current();
  return null;
end $f$;
alter function dashboard_private.class_lesson_input_after_row_v1() owner to postgres;
revoke all on function dashboard_private.class_lesson_input_after_row_v1() from public, anon, authenticated, service_role;

create or replace function public.save_class_schedule_defaults_v1(
  p_class_id uuid,
  p_expected_schedule_revision bigint,
  p_slots jsonb,
  p_request_key uuid,
  p_reason text default null::text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_class public.classes%rowtype;
  v_hash text;
  v_replay jsonb;
  v_change jsonb;
  v_response jsonb;
  v_use_scoped boolean;
  v_is_operating_weekly boolean;
  v_old_weekly jsonb;
  v_new_weekly jsonb;
  v_linked_sessions_before bigint;
  v_linked_sessions_after bigint;
  timetable_result jsonb;
begin
  perform dashboard_private.lock_timetable_operating_resources_v1();
  v_hash := dashboard_private.continuous_class_schedule_hash_v1(jsonb_build_object(
    'classId', p_class_id,
    'revision', p_expected_schedule_revision,
    'slots', p_slots,
    'reason', p_reason
  ));
  v_replay := dashboard_private.continuous_class_schedule_request_replay_v1(
    'save_class_schedule_defaults_v1', p_request_key, v_hash
  );
  if v_replay is not null then
    timetable_result := v_replay;
    perform dashboard_private.assert_timetable_operational_conflicts_v1();
    return timetable_result;
  end if;
  v_class := dashboard_private.require_continuous_class_schedule_mutation_v1(
    p_class_id, true, true, false, p_reason
  );
  if v_class.schedule_revision <> p_expected_schedule_revision then
    raise exception 'class_schedule_stale' using errcode = 'P0001';
  end if;
  perform dashboard_private.with_continuous_class_schedule_audit_context_v1(
    p_class_id, p_request_key, 'save_class_schedule_defaults_v1', p_reason
  );

  v_use_scoped := pg_trigger_depth() = 0
    and not exists (select 1 from dashboard_private.timetable_operating_write_baselines where transaction_id = txid_current())
    and not exists (select 1 from dashboard_private.class_lesson_input_scopes where transaction_id = txid_current())
    and not exists (select 1 from dashboard_private.timetable_defaults_write_scopes where transaction_id = txid_current());

  if v_use_scoped then
    v_is_operating_weekly :=
      dashboard_private.academic_class_status_v1(
        v_class.status,
        nullif(btrim(v_class.start_date), '')::date,
        nullif(btrim(v_class.end_date), '')::date
      ) = '수강'
      or (
        v_class.status = '개강 준비'
        and exists (
          select 1
          from dashboard_private.timetable_plan_transfers tr
          where tr.selected_mapping @> jsonb_build_array(jsonb_build_object('targetClassId', v_class.id))
        )
      );

    if v_is_operating_weekly then
      v_old_weekly := dashboard_private.read_timetable_weekly_reference_v1();
    else
      select count(*) into v_linked_sessions_before
      from public.class_lesson_sessions
      where class_id = p_class_id and source_schedule_slot_id is not null;
    end if;

    insert into dashboard_private.timetable_defaults_write_scopes (
      transaction_id, actor_id, api_role, class_id, request_key
    ) values (
      txid_current(),
      auth.uid(),
      coalesce(current_setting('role', true), 'none'),
      p_class_id,
      p_request_key
    );

    v_change := dashboard_private.save_continuous_schedule_defaults_rows_v1(v_class, p_slots);

    delete from dashboard_private.timetable_defaults_write_scopes
    where transaction_id = txid_current();

    if v_is_operating_weekly then
      if coalesce((v_change->>'changed')::boolean, false) then
        v_new_weekly := dashboard_private.read_timetable_weekly_reference_v1();
        perform dashboard_private.validate_timetable_defaults_weekly_change_v1(v_old_weekly, v_new_weekly);
        if v_old_weekly->>'shadowFingerprint' is distinct from v_new_weekly->>'shadowFingerprint' then
          update public.timetable_invalidation_signals
          set change_sequence = change_sequence + 1,
              updated_at = clock_timestamp()
          where id = 'operating';
        end if;
      end if;
    elsif coalesce((v_change->>'changed')::boolean, false) then
      select count(*) into v_linked_sessions_after
      from public.class_lesson_sessions
      where class_id = p_class_id and source_schedule_slot_id is not null;
      if v_linked_sessions_after < v_linked_sessions_before then
        update public.timetable_invalidation_signals
        set change_sequence = change_sequence + 1,
            updated_at = clock_timestamp()
        where id = 'operating';
      end if;
    end if;

    select jsonb_build_object(
      'changed', v_change -> 'changed',
      'scheduleRevision', schedule_revision,
      'projectionHash', dashboard_private.continuous_class_schedule_hash_v1(coalesce(schedule_plan, '{}'::jsonb)),
      'slots', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'id', id,
          'weekday', weekday,
          'startTime', to_char(start_time, 'HH24:MI'),
          'endTime', to_char(end_time, 'HH24:MI'),
          'teacherCatalogId', teacher_catalog_id,
          'teacherName', teacher_name,
          'classroomCatalogId', classroom_catalog_id,
          'classroomName', classroom_name,
          'sortOrder', sort_order
        ) order by weekday, start_time, sort_order), '[]'::jsonb)
        from public.class_schedule_slots
        where class_id = p_class_id
      )
    ) into v_response
    from public.classes
    where id = p_class_id;

    return dashboard_private.record_continuous_class_schedule_receipt_v1(
      'save_class_schedule_defaults_v1', p_request_key, v_hash, v_response
    );
  end if;

  v_change := dashboard_private.save_continuous_schedule_defaults_rows_v1(v_class, p_slots);
  select jsonb_build_object(
    'changed', v_change -> 'changed',
    'scheduleRevision', schedule_revision,
    'projectionHash', dashboard_private.continuous_class_schedule_hash_v1(coalesce(schedule_plan, '{}'::jsonb)),
    'slots', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', id,
        'weekday', weekday,
        'startTime', to_char(start_time, 'HH24:MI'),
        'endTime', to_char(end_time, 'HH24:MI'),
        'teacherCatalogId', teacher_catalog_id,
        'teacherName', teacher_name,
        'classroomCatalogId', classroom_catalog_id,
        'classroomName', classroom_name,
        'sortOrder', sort_order
      ) order by weekday, start_time, sort_order), '[]'::jsonb)
      from public.class_schedule_slots
      where class_id = p_class_id
    )
  ) into v_response
  from public.classes
  where id = p_class_id;
  timetable_result := dashboard_private.record_continuous_class_schedule_receipt_v1(
    'save_class_schedule_defaults_v1', p_request_key, v_hash, v_response
  );
  perform dashboard_private.assert_timetable_operational_conflicts_v1();
  return timetable_result;
end;
$function$;
alter function public.save_class_schedule_defaults_v1(uuid, bigint, jsonb, uuid, text) owner to postgres;
revoke all on function public.save_class_schedule_defaults_v1(uuid, bigint, jsonb, uuid, text) from public, anon;
grant execute on function public.save_class_schedule_defaults_v1(uuid, bigint, jsonb, uuid, text) to authenticated, service_role;

commit;
