-- Compatibility bridge: keep the published v1 total, filters, numbered pages,
-- ordering, versions and weeklySlots; build timetable details only for the
-- page's (at most twenty) authorized classes. No writer/preview paths change.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

create function dashboard_private.agent_class_read_json_v1(c public.classes)
returns jsonb language sql stable security invoker set search_path='' as $$
  select dashboard_private.agent_class_json_v1(c,
    case when dashboard_private.academic_class_status_v1(
                c.status,nullif(btrim(c.start_date),'')::date,nullif(btrim(c.end_date),'')::date)='수강'
           or (c.status='개강 준비' and exists(
                  select from dashboard_private.timetable_plan_transfers tr
                  where tr.selected_mapping @> jsonb_build_array(jsonb_build_object('targetClassId',c.id))))
         then dashboard_private.read_timetable_class_weekly_v2(c)
         else '{"shadowSlots":[],"unresolvedOccupancies":[]}'::jsonb end)
$$;
revoke all on function dashboard_private.agent_class_read_json_v1(public.classes)
  from public,anon,authenticated,service_role;

do $bridge$
declare
  def text := pg_get_functiondef('public.agent_api_v1(text,text,jsonb)'::regprocedure);
  start_branch text := 'elsif p_action in(''classes'',''class'') then';
  end_branch text := 'elsif p_action=''calendar'' then';
  block text;
  replacement text := $new$elsif p_action='class' then
 cid:=(p_input->>'classId')::uuid;
 select * into c from public.classes where id=cid and (cardinality(cred.class_ids)=0 or id=any(cred.class_ids));
 if not found then raise exception using errcode='P0002',message='agent_not_found';end if;
 result:=dashboard_private.agent_class_read_json_v1(c);
 elsif p_action='classes' then
 page:=coalesce((p_input->>'page')::int,1);
 if page<1 or page>10000 or length(coalesce(p_input->>'search',''))>100 then raise exception using errcode='22023',message='agent_invalid';end if;
 -- One pass applies the potentially expensive legacy predicates. Only id/name
 -- are materialized for counting/sorting; fetch full detail by PK for the page.
 with matches as materialized (
   select cl.id,cl.name from public.classes cl
   where (cardinality(cred.class_ids)=0 or cl.id=any(cred.class_ids))
     and (nullif(p_input->>'status','') is null or cl.status=p_input->>'status')
     and (nullif(p_input->>'search','') is null or strpos(lower(cl.name),lower(p_input->>'search'))>0)
 ), page_ids as materialized (
   select m.id from matches m order by m.name,m.id limit 20 offset (page-1)*20
 )
 select jsonb_build_object('items',(
     select coalesce(jsonb_agg(dashboard_private.agent_class_read_json_v1(cl) order by cl.name,cl.id),'[]'::jsonb)
     from page_ids p join public.classes cl on cl.id=p.id
   ),'page',page,'pageSize',20,'total',(select count(*) from matches)) into result;
 $new$;
begin
  if cardinality(string_to_array(def,start_branch))<>2 or cardinality(string_to_array(def,end_branch))<>2 then
    raise exception using errcode='55000',message='agent_legacy_class_branch_drift';
  end if;
  block:=substr(def,strpos(def,start_branch),strpos(def,end_branch)-strpos(def,start_branch));
  -- Exact prior list/detail and producer semantics. Do not overwrite adjacent
  -- students/compact/expiry/auth changes or apply if status semantics drift.
  if md5(block)<>'51d3cb02f62f9bd8235e1c54d035f6af' or
     (select md5(prosrc) from pg_proc where oid='dashboard_private.read_timetable_weekly_reference_v1()'::regprocedure)<>'8db71b2ab9ebbd275ab760a05ee616ff'
     or position('dashboard_private.agent_compact_class_page_v1(cred.class_ids,p_input)' in def)=0 then
    raise exception using errcode='55000',message='agent_legacy_class_projection_drift';
  end if;
  execute replace(def,block,replacement);
end
$bridge$;
commit;
