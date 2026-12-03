-- Local freeze candidate. Preserve the v1 default contract and service-only gateway.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

-- Invoker only. The authenticated gateway supplies the stored allowed class ids;
-- this helper is never an RPC or a client-/request-selected scope.
create function dashboard_private.agent_compact_class_page_v1(p_class_ids uuid[], p_input jsonb)
returns jsonb language plpgsql stable security invoker set search_path='' as $compact$
declare
  page_no integer;
  after_id uuid;
  lower_id uuid;
  all_metadata boolean := cardinality(p_class_ids) = 0;
  seen integer := 0;
  more boolean := false;
  last_id uuid;
  item record;
  items jsonb := '[]'::jsonb;
begin
  if p_class_ids is null or jsonb_typeof(p_input) is distinct from 'object'
     or p_input->>'view' is distinct from 'compact'
     or (p_input - array['view','page','after']) <> '{}'::jsonb
     or (p_input ? 'page' and (jsonb_typeof(p_input->'page') <> 'number'
                               or p_input->>'page' !~ '^([1-9][0-9]?|100)$')) then
    raise exception using errcode='22023', message='agent_invalid';
  end if;
  page_no := coalesce((p_input->>'page')::int,1);
  if (page_no=1) = (p_input ? 'after')
     or (p_input ? 'after' and (jsonb_typeof(p_input->'after') <> 'string'
       or p_input->>'after' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')) then
    raise exception using errcode='22023', message='agent_invalid';
  end if;
  after_id := (p_input->>'after')::uuid;
  -- Include even the all-zero UUID on page one. A real cursor is exclusive.
  lower_id := coalesce(after_id, '00000000-0000-0000-0000-000000000000'::uuid);
  -- Separate mutually exclusive plans: both branches seek by the classes PK,
  -- and the selected branch applies the grant *before* its bounded LIMIT.
  for item in
    select q.id,q.name from (
      (select c.id,c.name from public.classes c
       where all_metadata and c.id >= lower_id and c.id is distinct from after_id
       order by c.id limit 21)
      union all
      (select c.id,c.name from public.classes c
       where not all_metadata and c.id=any(p_class_ids) and c.id >= lower_id and c.id is distinct from after_id
       order by c.id limit 21)
    ) as q order by q.id
  loop
    if seen=20 then more:=true; exit; end if;
    items:=items || jsonb_build_array(jsonb_build_object('id',item.id,'name',item.name));
    last_id:=item.id;
    seen:=seen+1;
  end loop;
  return jsonb_build_object('items',items,'page',page_no,'pageSize',20,
    'nextCursor', case when more and page_no<100 then last_id end,
    'pageLimitReached', more and page_no=100);
end
$compact$;

revoke all on function dashboard_private.agent_compact_class_page_v1(uuid[],jsonb)
  from public,anon,authenticated,service_role;

-- Insert after the unmodified auth/issuer/scope/rate/claims gates. No second
-- gateway, new public role grant, rate bucket or independent credential lookup.
do $wire$
declare
  proc regprocedure := 'public.agent_api_v1(text,text,jsonb)'::regprocedure;
  def text := pg_get_functiondef(proc);
  anchor text := 'elsif p_action in(''classes'',''class'') then';
  body text := $branch$elsif p_action='classes' and p_input ? 'view' then
 result:=dashboard_private.agent_compact_class_page_v1(cred.class_ids,p_input);
 $branch$;
begin
  if cardinality(string_to_array(def,anchor)) <> 2
     or position('when ''classes'' then ''classes:read''' in def) = 0
     or position('dashboard_private.agent_compact_class_page_v1' in def) <> 0 then
    raise exception using errcode='55000',message='agent_compact_classes_gateway_drift';
  end if;
  execute replace(def,anchor,body||anchor);
end
$wire$;
commit;
