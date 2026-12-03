begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

-- The only caller is the existing service-only business-key gateway. The
-- helper also validates the row's explicit grant before touching a roster.
create function dashboard_private.agent_class_students_read_v1(
  credential dashboard_private.agent_credentials, input jsonb
) returns jsonb language plpgsql stable security invoker set search_path='' as $fn$
declare target uuid; after_id uuid; page_number integer; target_row public.classes;
  roster jsonb; result jsonb; next_cursor uuid;
begin
  if not coalesce('students:read'=any(credential.scopes),false)
     or credential.all_classes or coalesce(cardinality(credential.class_ids),0)=0 then
    return jsonb_build_object('error',jsonb_build_object('code','agent_scope_forbidden'));
  end if;
  if jsonb_typeof(input) is distinct from 'object'
     or input - array['classId','page','after']::text[] <> '{}'::jsonb
     or jsonb_typeof(input->'classId') is distinct from 'string'
     or input->>'classId' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or (input ? 'page' and (jsonb_typeof(input->'page') is distinct from 'number' or input->>'page' !~ '^([1-9][0-9]?|100)$'))
     or (input ? 'after' and (jsonb_typeof(input->'after') is distinct from 'string' or input->>'after' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')) then
    return jsonb_build_object('error',jsonb_build_object('code','agent_invalid'));
  end if;
  target := (input->>'classId')::uuid;
  if not coalesce(target=any(credential.class_ids),false) then
    return jsonb_build_object('error',jsonb_build_object('code','agent_scope_forbidden'));
  end if;
  page_number := coalesce((input->>'page')::integer,1);
  after_id := (input->>'after')::uuid;
  if (page_number=1) is distinct from (after_id is null) then
    return jsonb_build_object('error',jsonb_build_object('code','agent_invalid'));
  end if;

  select c.id,c.name,c.student_ids into target_row.id,target_row.name,target_row.student_ids
    from public.classes c where c.id=target and c.status='수강' and c.closed_at is null;
  if not found then return jsonb_build_object('error',jsonb_build_object('code','agent_not_found')); end if;
  roster := dashboard_private.textbook_context_roster_v1(target_row.student_ids);
  if after_id is not null and not exists (
    select from jsonb_array_elements_text(roster) r(id) where lower(r.id)=after_id::text
  ) then return jsonb_build_object('error',jsonb_build_object('code','agent_invalid')); end if;

  -- Normalize only this selected class's stored roster. Resolve eligible
  -- UUIDs through the students PK, not a cast or arbitrary search on students.
  with roster_ids as materialized (
    select distinct case when r.id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                         then r.id::uuid end id
    from jsonb_array_elements_text(roster) r(id)
  ), window_rows as materialized (
    select s.id,s.name,s.school,s.grade
    from roster_ids r
    cross join lateral (
      select st.id,st.name,st.school,st.grade from public.students st where st.id=r.id limit 1
    ) s
    where r.id is not null and (after_id is null or r.id>after_id)
    order by r.id limit 21
  ), response_rows as materialized (
    select * from window_rows order by id limit 20
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'studentId',id,'name',coalesce(name,''),
      'class',jsonb_build_object('id',target,'name',coalesce(target_row.name,'')),
      'school',school,'grade',grade,'registrationStatus','enrolled')
      order by id),'[]'::jsonb),
    case when page_number<100 and exists(
      select from window_rows extra where extra.id>(select id from response_rows order by id desc limit 1)
    ) then (select id from response_rows order by id desc limit 1) end
  into result,next_cursor from response_rows;
  return jsonb_build_object('data',jsonb_build_object('items',result,'page',page_number,'pageSize',20,'nextCursor',next_cursor));
end $fn$;
revoke all on function dashboard_private.agent_class_students_read_v1(dashboard_private.agent_credentials,jsonb)
from public,anon,authenticated,service_role;

-- Reuse the existing digest lookup, revocation, issuer status and shared
-- per-key rate counter. No timetable locks, claim rewriting or roster access
-- are needed before the new action validates its scope and class.
do $edit$
declare body text; marker text; signature regprocedure;
begin
  signature:='public.agent_api_v1(text,text,jsonb)'::regprocedure;
  body:=pg_get_functiondef(signature);
  marker:=' scope:=case p_action';
  if cardinality(string_to_array(body,marker))<>2
     or strpos(body,'rate_count=cred.rate_count+1 where id=cred.id;')=0 then
    raise exception 'agent student gateway fixture drift';
  end if;
  execute replace(body,marker,
    ' if p_action=''students'' then return dashboard_private.agent_class_students_read_v1(cred,p_input); end if;'||chr(10)||marker);

  signature:='public.create_agent_credential_v2(text,text[],uuid[],timestamptz,boolean)'::regprocedure;
  body:=pg_get_functiondef(signature);
  marker:=$m$'lesson-plan:write','calendar:write']::text[]$m$;
  if cardinality(string_to_array(body,marker))<>2 then raise exception 'agent student issuer fixture drift'; end if;
  body:=replace(body,marker,$r$'lesson-plan:write','calendar:write','students:read']::text[]$r$);
  marker:=$m$ or p_class_ids is null or cardinality(p_class_ids)>50$m$;
  if cardinality(string_to_array(body,marker))<>2 then raise exception 'agent student issuer grant fixture drift'; end if;
  execute replace(body,marker,
    $r$ or ('students:read'=any(p_scopes) and (p_all_classes or coalesce(cardinality(p_class_ids),0)=0))$r$||chr(10)||marker);
end $edit$;
commit;
