-- Exact candidate only, not an automatic migration. Timing and live digests remain review gates.
begin;
set local search_path='';
set local lock_timeout='2s';
set local statement_timeout='30s';

-- A drifted function/ACL is not the reviewed target. Catalog-only preflight.
do $guard$
declare r record;
begin
  for r in select * from (values
    ('public.agent_api_v1(text,text,jsonb)','c2c0c4280307d028a3fbba5b39fdefef34d0d5934c09b1d33ddf6e471be7a4d0','{postgres=X/postgres,service_role=X/postgres}'),
    ('public.create_agent_credential_v2(text,text[],uuid[],timestamptz,boolean)','f82f75cd0a2a33b18f8a12d30093cda7b66357ec66104b650eb2b847c8e13e6b','{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'),
    ('dashboard_private.agent_class_students_read_v1(dashboard_private.agent_credentials,jsonb)','4305c0e4b01641c8df7aebc4f3741463ce03cb72921e95cc290343fbf6087044','{postgres=X/postgres}') ,
    ('dashboard_private.legacy_effective_context_for_dates_v1(public.classes,jsonb,date,date)','4e35b5c6f315c2d3c3b4dcfa1aded5798b0041a0b25af968e9601d5e15aedb0e','{postgres=X/postgres}'),
    ('dashboard_private.legacy_effective_input_v1(jsonb,jsonb,jsonb,integer,integer)','66508d93cf88ff58820239942452629075c90040abc92e4cc482c1ad024f32a8','{postgres=X/postgres}'),
    ('dashboard_private.resolve_legacy_effective_schedule_v1(jsonb)','b938dfc9f0cfdcf97f20fc5dbd56390c1542c7555d638b8a509e35dfe4e43ca5','{postgres=X/postgres}')
  ) observed(signature,digest,acl)
  loop
    if not exists (select from pg_catalog.pg_proc f where f.oid=to_regprocedure(r.signature)
      and pg_get_userbyid(f.proowner)='postgres' and f.proacl::text=r.acl
      and encode(sha256(convert_to(pg_get_functiondef(f.oid),'UTF8')),'hex')=r.digest) then
      raise exception 'agent_muse_predecessor_drift: %',r.signature using errcode='55000';
    end if;
  end loop;
end $guard$;

create table dashboard_private.agent_muse_all_student_grants (
  credential_id uuid primary key references dashboard_private.agent_credentials(id) on delete restrict
);
alter table dashboard_private.agent_muse_all_student_grants enable row level security;
revoke all on dashboard_private.agent_muse_all_student_grants from public,anon,authenticated,service_role;

create function dashboard_private.agent_muse_all_student_allowed_v1(c dashboard_private.agent_credentials)
returns boolean language sql stable security invoker set search_path='' as $f$
 select c.all_classes is true and c.scopes @> array['students:read','classes:read','class-details:read']::text[]
    and exists(select from dashboard_private.agent_muse_all_student_grants a where a.credential_id=c.id);
$f$;
revoke all on function dashboard_private.agent_muse_all_student_allowed_v1(dashboard_private.agent_credentials) from public,anon,authenticated,service_role;

-- Same-date legacy/shadow is resolved via the existing canonical dated planner,
-- never via its weak basic-weekday/name fallback or a tablet/staff credential.
create function dashboard_private.agent_muse_legacy_occurrence_v1(
 c public.classes,p_day date,p_first boolean,p_first_id text,p_first_key text,p_catalogs jsonb
) returns jsonb language plpgsql stable security invoker set search_path='' as $f$
declare plan jsonb:=c.schedule_plan; sessions jsonb; picked jsonb;
  day_key text:=to_char(p_day,'YYYY-MM-DD'); identity text;
  dated_count int; identity_count int; cancel_count int; cancel_id text; cancel_lesson uuid;
  context jsonb; input jsonb; evidence jsonb; state text; teacher_id text; room_id text;
  no_proof constant jsonb:='{"status":"check"}'::jsonb;
begin
 if c.schedule_storage_mode not in ('legacy','shadow') or p_day is null or jsonb_typeof(plan) is distinct from 'object'
   or (plan?'session_list' and not (plan?'sessions')) then return no_proof; end if;
 sessions:=plan->'sessions';
 if jsonb_typeof(sessions) is distinct from 'array' then return no_proof; end if;
 if jsonb_array_length(sessions) not between 1 and 2500 then return no_proof; end if;
 if exists(select from jsonb_array_elements(sessions) item
   where jsonb_typeof(item) is distinct from 'object'
      or dashboard_private.makeup_effective_date_key_v1(item->>'date') is null) then return no_proof; end if;

 -- Exact singular dated record; the planner's date-wide fields do not
 -- distinguish multiple real occurrences, so this answer intentionally refuses.
 select count(*)::int,(jsonb_agg(item))->0 into dated_count,picked
 from (select item from jsonb_array_elements(sessions) item where item->>'date'=day_key limit 2) d;
 if dated_count<>1
   or (nullif(btrim(picked->>'state'),'') is not null and nullif(btrim(picked->>'scheduleState'),'') is not null
      and btrim(picked->>'state')<>btrim(picked->>'scheduleState'))
 then return no_proof; end if;
 identity:=coalesce(nullif(btrim(picked->>'id'),''),
   nullif(btrim(picked->>'session_id'),''),nullif(btrim(picked->>'sessionKey'),''),nullif(btrim(picked->>'session_key'),''));
 if identity is null or length(identity)>160 or identity~'[[:cntrl:]]' then return no_proof; end if;
 select count(*)::int into identity_count from jsonb_array_elements(sessions) r
 where coalesce(nullif(btrim(r->>'id'),''),nullif(btrim(r->>'session_id'),''),
   nullif(btrim(r->>'sessionKey'),''),nullif(btrim(r->>'session_key'),''))=identity;
 if identity_count<>1 then return no_proof; end if;
 if p_first and (p_first_id is not null or p_first_key is null or
      not (p_first_key='legacy:'||identity or p_first_key=day_key||':'||
        coalesce(nullif(btrim(picked->>'sessionNumber'),''),nullif(btrim(picked->>'session_number'),''),'-'))) then
   return no_proof;
 end if;

 select count(*)::int,min(m.id::text),min(m.original_lesson_session_id::text)::uuid
 into cancel_count,cancel_id,cancel_lesson
 from (select a.id,a.original_lesson_session_id from public.makeup_requests a
   where a.class_id=c.id and a.cancel_date=p_day and a.status in ('makeup_pending','completed')
     and a.approved_at is not null and a.canceled_at is null and a.request_kind in ('cancel_only','cancel_makeup')
   limit 2) m;
 if cancel_count>1 or cancel_lesson is not null then return no_proof; end if;

 -- The reused helper bounds materialization to one date and includes exact
 -- approved override provenance. It does not change schedule state.
 context:=dashboard_private.legacy_effective_context_for_dates_v1(c,p_catalogs,p_day,p_day);
 input:=dashboard_private.legacy_effective_input_v1(plan,picked,context,identity_count,dated_count);
 evidence:=dashboard_private.resolve_legacy_effective_schedule_v1(input);
 state:=evidence->>'state';
 if evidence->>'date' is distinct from day_key then return no_proof; end if;
 if cancel_count=1 then
   if evidence->>'kind'='cancelled' and state in ('exception','skipped')
     and picked->>'makeupRequestId'=cancel_id
     and (picked->>'makeupRequestRole'='cancel'
          or (picked->>'id'='makeup-cancel:'||cancel_id and picked->>'sessionKey'=picked->>'id'))
     and (left(picked->>'id',length('makeup-cancel:')) is distinct from 'makeup-cancel:' or picked->>'id'='makeup-cancel:'||cancel_id)
     and (left(picked->>'sessionKey',length('makeup-cancel:')) is distinct from 'makeup-cancel:' or picked->>'sessionKey'='makeup-cancel:'||cancel_id)
   then return '{"status":"cancelled"}'::jsonb; end if;
   return no_proof;
 end if;
 if evidence->>'kind' is distinct from 'resolved' or state not in ('active','makeup')
    or coalesce(evidence#>>'{provenance,teacherCatalogId}','') not in ('session','date_override','approved_override')
    or coalesce(evidence#>>'{provenance,classroomCatalogId}','') not in ('session','date_override','approved_override')
    or (state='makeup' and input->'approvedOverrideVerified' is distinct from 'true'::jsonb) then
   return no_proof;
 end if;
 teacher_id:=evidence#>>'{values,teacherCatalogId}';
 room_id:=evidence#>>'{values,classroomCatalogId}';
 if coalesce(teacher_id,'') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    or coalesce(room_id,'') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
  return no_proof;
 end if;
 return jsonb_build_object('status','confirmed','teacherId',teacher_id,'roomId',room_id);
exception when invalid_text_representation or numeric_value_out_of_range or datetime_field_overflow or invalid_parameter_value
 then return no_proof;
end $f$;
revoke all on function dashboard_private.agent_muse_legacy_occurrence_v1(public.classes,date,boolean,text,text,jsonb) from public,anon,authenticated,service_role;

create function dashboard_private.agent_student_name_lookup_v1(c dashboard_private.agent_credentials,input jsonb)
returns jsonb language plpgsql stable security invoker set search_path='' as $f$
declare day date; today date:=(statement_timestamp() at time zone 'Asia/Seoul')::date;
  exact_name text; possible uuid[]; student_id uuid; student_class_ids jsonb; student_waitlist_class_ids jsonb;
  answer jsonb; claims_bad boolean; answer_count int;
begin
  -- A JWT, legacy all key, selected roster key or textbook key is not an
  -- approval for this new action. Only V3-issued, marked credentials reach it.
  if not coalesce(dashboard_private.agent_muse_all_student_allowed_v1(c),false)
     or dashboard_private.agent_textbook_dynamic_roster_v1(c) then
    return '{"error":{"code":"agent_scope_forbidden"}}'::jsonb;
  end if;
  if jsonb_typeof(input) is distinct from 'object' or pg_column_size(input)>512
     or input-array['name','date']::text[] <> '{}'::jsonb or jsonb_typeof(input->'name') is distinct from 'string' then
    return '{"error":{"code":"agent_invalid"}}'::jsonb;
  end if;
  exact_name:=input->>'name';
  if char_length(exact_name) not between 2 and 40 or exact_name<>btrim(exact_name)
     or exact_name ~ '[%_[:cntrl:]]' then
    return '{"error":{"code":"agent_invalid"}}'::jsonb;
  end if;
  day:=today;
  if input?'date' then
    if jsonb_typeof(input->'date') is distinct from 'string' or input->>'date' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
      return '{"error":{"code":"agent_invalid"}}'::jsonb;
    end if;
    day:=dashboard_private.makeup_effective_date_key_v1(input->>'date');
    if day is null or day not between today and today+13 then
      return '{"error":{"code":"agent_invalid"}}'::jsonb;
    end if;
  end if;

  -- All-class scope was explicitly issued. Never guess among distinct active
  -- student rows with the same exact name, even when one lacks dated evidence.
  select array_agg(x.id) into possible from (
    select st.id from public.students st where st.name=exact_name and st.status='재원' limit 2
  ) x;
  if coalesce(cardinality(possible),0)=0 then return '{"data":{"outcome":"no_match"}}'::jsonb; end if;
  if cardinality(possible)>1 then return '{"data":{"outcome":"ambiguous"}}'::jsonb; end if;
  select st.id,st.class_ids,st.waitlist_class_ids into strict student_id,student_class_ids,student_waitlist_class_ids
    from public.students st where st.id=possible[1];

  with enrol as materialized (
    select e.class_id, count(*) as claim_count,
      count(*) filter(where e.status='enrolled' and e.roster_active and e.roster_released_at is null and e.class_start_date<=day) as active_count,
      max(e.class_start_lesson_session_id::text) filter(where e.status='enrolled' and e.roster_active and e.roster_released_at is null and e.class_start_date=day) as first_lesson_id,
      max(e.class_start_session_key) filter(where e.status='enrolled' and e.roster_active and e.roster_released_at is null and e.class_start_date=day) as first_lesson_key,
      bool_or(e.status='enrolled' and e.roster_active and e.roster_released_at is null and e.class_start_date=day) as first_day
    from public.ops_registration_enrollments e where e.student_id=possible[1]
    group by e.class_id
  ), candidate_ids as materialized (
    select case when raw.id ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then raw.id::uuid end id
      from jsonb_object_keys(case when jsonb_typeof(student_class_ids)='object' then student_class_ids else '{}'::jsonb end) raw(id)
    union
    select case when raw.id ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then raw.id::uuid end
      from jsonb_array_elements_text(case when jsonb_typeof(student_class_ids)='array' then student_class_ids else '[]'::jsonb end) raw(id)
    union select class_id from enrol where active_count>0
    union select cl.id from public.classes cl
      where cl.status='수강' and cl.closed_at is null and cl.student_ids ? student_id::text
  ), related as materialized (
    select cl.id,cl.name,cl.schedule_storage_mode,
      coalesce(e.first_day,false) first_day,e.first_lesson_id,e.first_lesson_key,
      not (coalesce(student_waitlist_class_ids ? cl.id::text,false) or coalesce(cl.waitlist_ids ? student_id::text,false))
        and ((coalesce(student_class_ids ? cl.id::text,false) and coalesce(cl.student_ids ? student_id::text,false)
             and e.class_id is null)
          or (e.active_count=1 and coalesce(student_class_ids ? cl.id::text,false)=coalesce(cl.student_ids ? student_id::text,false))) as valid
    from candidate_ids ids join public.classes cl on cl.id=ids.id
    left join enrol e on e.class_id=cl.id
    where cl.status='수강' and cl.closed_at is null
      and (nullif(btrim(cl.start_date),'') is null or dashboard_private.makeup_effective_date_key_v1(cl.start_date)<=day)
      and (nullif(btrim(cl.end_date),'') is null or dashboard_private.makeup_effective_date_key_v1(cl.end_date)>=day)
    order by cl.id limit 21
  ), legacy_catalog as materialized (
    select jsonb_build_object(
      'teachers',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name) order by id),'[]'::jsonb) from public.teacher_catalogs),
      'rooms',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name) order by id),'[]'::jsonb) from public.classroom_catalogs)
    ) as catalog
    where exists(select from related r where r.valid and r.schedule_storage_mode in ('legacy','shadow'))
  ), dated_legacy as materialized (
    select r.id,dashboard_private.agent_muse_legacy_occurrence_v1(cl,day,r.first_day,r.first_lesson_id,r.first_lesson_key,cat.catalog) as proof
    from related r join public.classes cl on cl.id=r.id cross join legacy_catalog cat
    where r.valid and r.schedule_storage_mode in ('legacy','shadow')
  ), examined as materialized (
    select r.id,r.name,
      case when r.schedule_storage_mode in ('legacy','shadow') then
        case when dated_legacy.proof->>'status'='cancelled' then 'cancelled'
             when dated_legacy.proof->>'status'='confirmed' and t.is_visible and room.is_visible
               and room.campus in ('본관','별관') and length(btrim(t.name)) between 1 and 100 and t.name !~ '[[:cntrl:]]'
               and length(btrim(room.name)) between 1 and 100 and room.name !~ '[[:cntrl:]]' then 'confirmed'
             else 'check' end
        when r.schedule_storage_mode<>'normalized' or m.n<>1
            or (r.first_day and (r.first_lesson_id is distinct from m.id::text or r.first_lesson_key is distinct from m.session_key))
        then 'check'
        when approvals.total=1 and approvals.exact=1 then 'cancelled'
        when approvals.total>0 then 'check'
        when m.schedule_state in ('active','makeup') and m.start_time is not null and m.end_time>m.start_time
          and t.is_visible and room.is_visible and room.campus in ('본관','별관')
          and length(btrim(t.name)) between 1 and 100 and t.name !~ '[[:cntrl:]]'
          and length(btrim(room.name)) between 1 and 100 and room.name !~ '[[:cntrl:]]'
        then 'confirmed' else 'check' end as result_status,
      t.name as teacher,room.name as room,r.valid
    from related r
    left join lateral (
      select lesson.*,count(*) over() n from (
       select ls.id,ls.session_key,ls.schedule_state,ls.start_time,ls.end_time,ls.teacher_catalog_id,ls.classroom_catalog_id
        from public.class_lesson_sessions ls where r.schedule_storage_mode='normalized' and ls.class_id=r.id and ls.session_date=day
        order by ls.start_time,ls.id limit 2
      ) lesson limit 1
    ) m on true
    left join lateral (
      select count(*) as total,count(*) filter(where approved.original_lesson_session_id=m.id) as exact
      from (select a.original_lesson_session_id from public.makeup_requests a
       where a.class_id=r.id and a.cancel_date=day and a.status in ('makeup_pending','completed')
         and a.approved_at is not null and a.canceled_at is null and a.request_kind in ('cancel_only','cancel_makeup')
       limit 2) approved
    ) approvals on r.schedule_storage_mode='normalized' and m.n=1
    left join dated_legacy on dated_legacy.id=r.id
    left join public.teacher_catalogs t on t.id=coalesce(m.teacher_catalog_id,(dated_legacy.proof->>'teacherId')::uuid)
    left join public.classroom_catalogs room on room.id=coalesce(m.classroom_catalog_id,(dated_legacy.proof->>'roomId')::uuid)
  )
  select count(*)::int,coalesce(bool_or(valid is not true or name is null or length(btrim(name)) not between 1 and 100
    or name ~ '[[:cntrl:]]'),false) or count(*)<>count(distinct btrim(name)),
    jsonb_agg(jsonb_build_object('className',name,'teacher',case when result_status='confirmed' then teacher end,
      'room',case when result_status='confirmed' then room end,'status',result_status) order by name,id)
  into answer_count,claims_bad,answer from examined;
  if claims_bad or answer_count not between 1 and 20 then return '{"data":{"outcome":"check"}}'::jsonb; end if;
  return jsonb_build_object('data',jsonb_build_object('outcome','match','classes',answer));
end $f$;
revoke all on function dashboard_private.agent_student_name_lookup_v1(dashboard_private.agent_credentials,jsonb) from public,anon,authenticated,service_role;

-- Clone the vetted V2 issuance body with one narrower dedicated opt-in, retain V2 untouched.
do $wire$
declare definition text; old_fragment text; new_fragment text; target regprocedure; edited record;
begin
  target:='public.create_agent_credential_v2(text,text[],uuid[],timestamptz,boolean)'::regprocedure;
  definition:=pg_get_functiondef(target);
  for edited in select * from (values
    ($a$CREATE OR REPLACE FUNCTION public.create_agent_credential_v2($a$,$b$CREATE FUNCTION public.create_agent_credential_v3($b$),
    ($a$p_all_classes boolean)$a$,$b$p_all_classes boolean, p_confirm_all_student_roster boolean)$b$),
    ($a$or ('students:read'=any(p_scopes) and (p_all_classes or coalesce(cardinality(p_class_ids),0)=0))$a$,
      $b$or p_confirm_all_student_roster is distinct from true or p_all_classes is distinct from true
 or not coalesce(p_scopes @> array['students:read','classes:read','class-details:read']::text[],false)$b$),
    ($a$return jsonb_build_object('id',row.id,'label',row.label,'token',raw$a$,
      $b$insert into dashboard_private.agent_muse_all_student_grants(credential_id) values(row.id);
 return jsonb_build_object('id',row.id,'label',row.label,'token',raw$b$)
  ) as changes(before_text,after_text) loop
    if cardinality(string_to_array(definition,edited.before_text))<>2 then raise exception 'agent_muse_v2_issuer_anchor_drift' using errcode='55000'; end if;
    definition:=replace(definition,edited.before_text,edited.after_text);
  end loop;
  execute definition;
  for edited in select * from (values
    ('public.agent_api_v1(text,text,jsonb)',
      $a$ if p_action='students' then return dashboard_private.agent_class_students_read_v1(cred,p_input); end if;$a$,
      $b$ if p_action='students' then return dashboard_private.agent_class_students_read_v1(cred,p_input); end if;
 if p_action='student_name_lookup' then return dashboard_private.agent_student_name_lookup_v1(cred,p_input); end if;$b$),
    ('dashboard_private.agent_class_students_read_v1(dashboard_private.agent_credentials,jsonb)',
      $a$  dynamic_roster boolean:=dashboard_private.agent_textbook_dynamic_roster_v1(credential);$a$,
      $b$  dynamic_roster boolean:=dashboard_private.agent_textbook_dynamic_roster_v1(credential);
  muse_all_roster boolean:=coalesce(dashboard_private.agent_muse_all_student_allowed_v1(credential),false);$b$),
    ('dashboard_private.agent_class_students_read_v1(dashboard_private.agent_credentials,jsonb)',
      $a$     or credential.all_classes or coalesce(cardinality(credential.class_ids),0)=0 then$a$,
      $b$     or (not muse_all_roster and (credential.all_classes or coalesce(cardinality(credential.class_ids),0)=0)) then$b$),
    ('dashboard_private.agent_class_students_read_v1(dashboard_private.agent_credentials,jsonb)',
      $a$  if not dynamic_roster and not coalesce(target=any(credential.class_ids),false) then$a$,
      $b$  if not muse_all_roster and not dynamic_roster and not coalesce(target=any(credential.class_ids),false) then$b$)
  ) as changes(signature,before_text,after_text) loop
    target:=edited.signature::regprocedure;
    definition:=pg_get_functiondef(target);
    if cardinality(string_to_array(definition,edited.before_text))<>2 then raise exception 'agent_muse_route_anchor_drift' using errcode='55000'; end if;
    execute replace(definition,edited.before_text,edited.after_text);
  end loop;
end $wire$;
revoke all on function public.create_agent_credential_v3(text,text[],uuid[],timestamptz,boolean,boolean) from public,anon,authenticated,service_role;
grant execute on function public.create_agent_credential_v3(text,text[],uuid[],timestamptz,boolean,boolean) to authenticated;
commit;
