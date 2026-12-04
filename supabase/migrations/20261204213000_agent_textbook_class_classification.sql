set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- Opt-in only for the existing textbook_active policy; no grant, table, or
-- roster change. Keep the ordinary compact response byte-for-byte compatible.
do $guard$
begin
  if md5(pg_get_functiondef('dashboard_private.agent_textbook_class_page_v1(jsonb)'::regprocedure))
      is distinct from 'e08acb1cd5c00d6876fb5d6be7dcec31' then
    raise exception using errcode='55000',message='agent_textbook_classification_anchor_drift';
  end if;
end
$guard$;

create or replace function dashboard_private.agent_textbook_class_page_v1(p_input jsonb)
returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare page_no integer; after_id uuid; lower_id uuid; items jsonb; row_count integer; last_id uuid; classification boolean;
begin
  if jsonb_typeof(p_input) is distinct from 'object'
    or p_input->>'view' is distinct from 'compact'
    or (p_input - array['view','page','after','include']) <> '{}'::jsonb
    or (p_input ? 'include' and p_input->>'include' is distinct from 'classification')
    or (p_input ? 'page' and (jsonb_typeof(p_input->'page') is distinct from 'number' or p_input->>'page' !~ '^([1-9][0-9]?|100)$'))
    or (p_input ? 'after' and (jsonb_typeof(p_input->'after') is distinct from 'string'
      or p_input->>'after' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')) then
    raise exception using errcode='22023',message='agent_invalid';
  end if;
  classification:=p_input ? 'include';
  page_no:=coalesce((p_input->>'page')::integer,1);
  after_id:=(p_input->>'after')::uuid;
  if (page_no=1) is distinct from (after_id is null) then
    raise exception using errcode='22023',message='agent_invalid';
  end if;
  lower_id:=coalesce(after_id,'00000000-0000-0000-0000-000000000000'::uuid);
  with candidates as (
    select c.id,c.name,c.subject,c.grade from public.classes c
    where c.id>=lower_id and c.id is distinct from after_id
      and c.closed_at is null and c.status in ('수강','개강 준비')
    order by c.id limit 21
  ), page_rows as (
    select id,name,subject,grade,row_number() over (order by id) as ordinal from candidates
  )
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name) ||
      case when classification then jsonb_build_object('subject',nullif(btrim(subject),''),'grade',nullif(btrim(grade),'')) else '{}'::jsonb end order by id) filter (where ordinal<=20),'[]'::jsonb),
    pg_catalog.count(*)::integer,(array_agg(id order by ordinal) filter (where ordinal<=20))[20]
    into items,row_count,last_id from page_rows;
  return jsonb_build_object('items',items,'page',page_no,'pageSize',20,
    'nextCursor',case when row_count>20 and page_no<100 then last_id end,
    'pageLimitReached',row_count>20 and page_no=100);
end
$$;
revoke all on function dashboard_private.agent_textbook_class_page_v1(jsonb)
  from public, anon, authenticated, service_role;

