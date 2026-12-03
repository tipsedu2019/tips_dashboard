-- Opt-in for one explicitly approved business credential. A deployment alone
-- does not grant any live credential additional access.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

create table dashboard_private.agent_textbook_roster_grants (
  credential_id uuid primary key references dashboard_private.agent_credentials(id) on delete cascade,
  singleton boolean not null default true unique check (singleton),
  granted_at timestamptz not null default clock_timestamp()
);
alter table dashboard_private.agent_textbook_roster_grants enable row level security;
revoke all on table dashboard_private.agent_textbook_roster_grants from public, anon, authenticated, service_role;

create function dashboard_private.agent_textbook_dynamic_roster_v1(credential dashboard_private.agent_credentials)
returns boolean
language sql stable security invoker set search_path = '' as $$
  select coalesce(
    not credential.all_classes
    and cardinality(credential.class_ids)>0
    and cardinality(credential.scopes)=2
    and credential.scopes @> array['classes:read','students:read']::text[]
    and credential.expires_at='infinity'::timestamptz
    and credential.revoked_at is null
    and exists(select from dashboard_private.agent_textbook_roster_grants grant_row
               where grant_row.credential_id=credential.id), false)
$$;
revoke all on function dashboard_private.agent_textbook_dynamic_roster_v1(dashboard_private.agent_credentials)
  from public, anon, authenticated, service_role;

-- The close-proof catalog hashes table metadata, columns, policies, and every
-- index. In the same bounded index transaction, rebind just the classes pin
-- after proving its old shape and that this exact index is the only delta.
set local lock_timeout = '1s';
set local statement_timeout = '5s';
do $index_contract$
declare
  classes_oid oid:='public.classes'::regclass;
  new_index oid;
  before_state jsonb;
  after_state jsonb;
  pinned bytea;
  observed jsonb;
  changed integer;
begin
  lock table public.classes in share mode;
  select c.fingerprint into strict pinned
  from dashboard_private.timetable_validation_reuse_contracts c
  where c.object_kind='relation' and c.object_oid=classes_oid for update;
  for phase in 0..1 loop
    select jsonb_build_object(
      'relation',to_jsonb(r)-array['relfilenode','relpages','reltuples','relallvisible','relallfrozen','relfrozenxid','relminmxid'],
      'columns',(select jsonb_agg(to_jsonb(a) order by a.attnum) from pg_catalog.pg_attribute a where a.attrelid=r.oid),
      'policies',(select coalesce(jsonb_agg(to_jsonb(p) order by p.oid),'[]') from pg_catalog.pg_policy p where p.polrelid=r.oid),
      'indexes',(select coalesce(jsonb_agg(to_jsonb(i) order by i.indexrelid),'[]') from pg_catalog.pg_index i where i.indrelid=r.oid)
    ) into strict observed from pg_catalog.pg_class r where r.oid=classes_oid;
    if phase=0 then
      before_state:=observed;
      if sha256(convert_to(before_state::text,'UTF8')) is distinct from pinned then
        raise exception using errcode='55000',message='textbook_roster_close_pin_drift';
      end if;
      create index classes_textbook_roster_open_id_idx on public.classes (id) include (name)
        where closed_at is null and status in ('수강','개강 준비');
      new_index:='public.classes_textbook_roster_open_id_idx'::regclass;
    else
      after_state:=observed;
    end if;
  end loop;
  if not exists(select from pg_catalog.pg_index i
       where i.indexrelid=new_index and i.indrelid=classes_oid and i.indisvalid and i.indisready
         and i.indislive and not i.indisunique)
    or jsonb_array_length(after_state->'indexes')<>jsonb_array_length(before_state->'indexes')+1
    or jsonb_set(after_state,'{indexes}',(
         select coalesce(jsonb_agg(entry order by ordinality),'[]')
         from jsonb_array_elements(after_state->'indexes') with ordinality as entries(entry,ordinality)
         where entry->>'indexrelid' is distinct from new_index::text
       )) is distinct from before_state
  then raise exception using errcode='55000',message='textbook_roster_index_unexpected_delta';end if;
  update dashboard_private.timetable_validation_reuse_contracts c
  set fingerprint=sha256(convert_to(after_state::text,'UTF8'))
  where c.object_kind='relation' and c.object_oid=classes_oid and c.fingerprint=pinned;
  get diagnostics changed=row_count;
  if changed<>1 then raise exception using errcode='55000',message='textbook_roster_close_pin_drift';end if;
end
$index_contract$;
set local statement_timeout = '30s';

-- The row predicate is identical to the roster gate and partial index;
-- process at most 21 qualifying rows per page.
create function dashboard_private.agent_textbook_class_page_v1(p_input jsonb)
returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare page_no integer; after_id uuid; lower_id uuid; items jsonb; row_count integer; last_id uuid;
begin
  if jsonb_typeof(p_input) is distinct from 'object'
    or p_input->>'view' is distinct from 'compact'
    or (p_input - array['view','page','after']) <> '{}'::jsonb
    or (p_input ? 'page' and (jsonb_typeof(p_input->'page') is distinct from 'number' or p_input->>'page' !~ '^([1-9][0-9]?|100)$'))
    or (p_input ? 'after' and (jsonb_typeof(p_input->'after') is distinct from 'string'
      or p_input->>'after' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')) then
    raise exception using errcode='22023',message='agent_invalid';
  end if;
  page_no:=coalesce((p_input->>'page')::integer,1);
  after_id:=(p_input->>'after')::uuid;
  if (page_no=1) is distinct from (after_id is null) then
    raise exception using errcode='22023',message='agent_invalid';
  end if;
  lower_id:=coalesce(after_id,'00000000-0000-0000-0000-000000000000'::uuid);
  with candidates as (
    select c.id,c.name from public.classes c
    where c.id>=lower_id and c.id is distinct from after_id
      and c.closed_at is null and c.status in ('수강','개강 준비')
    order by c.id limit 21
  ), page_rows as (
    select id,name,row_number() over (order by id) as ordinal from candidates
  )
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name) order by id) filter (where ordinal<=20),'[]'::jsonb),
    pg_catalog.count(*)::integer,(array_agg(id order by ordinal) filter (where ordinal<=20))[20]
    into items,row_count,last_id from page_rows;
  return jsonb_build_object('items',items,'page',page_no,'pageSize',20,
    'nextCursor',case when row_count>20 and page_no<100 then last_id end,
    'pageLimitReached',row_count>20 and page_no=100);
end
$$;
revoke all on function dashboard_private.agent_textbook_class_page_v1(jsonb)
  from public, anon, authenticated, service_role;

-- Preserve all existing auth, issuer, revoke, action and shared 60/min gates.
-- Refuse to install if any reviewed anchor no longer occurs exactly once.
do $wire$
declare s text; old text; new text; routine regprocedure; replacement record;
begin
  for replacement in select * from (values
    ('dashboard_private.agent_class_students_read_v1(dashboard_private.agent_credentials,jsonb)',
      $old$  roster jsonb; result jsonb; next_cursor uuid;$old$,
      $new$  roster jsonb; result jsonb; next_cursor uuid;
  dynamic_roster boolean:=dashboard_private.agent_textbook_dynamic_roster_v1(credential);$new$),
    ('dashboard_private.agent_class_students_read_v1(dashboard_private.agent_credentials,jsonb)',
      $old$  if not coalesce(target=any(credential.class_ids),false) then$old$,
      $new$  if not dynamic_roster and not coalesce(target=any(credential.class_ids),false) then$new$),
    ('dashboard_private.agent_class_students_read_v1(dashboard_private.agent_credentials,jsonb)',
      $old$where c.id=target and c.status='수강' and c.closed_at is null;$old$,
      $new$where c.id=target and c.closed_at is null
       and (c.status='수강' or (dynamic_roster and c.status='개강 준비'));$new$),
    ('public.agent_api_v1(text,text,jsonb)',
      $old$ err text; errcode text;$old$,
      $new$ err text; errcode text; dynamic_roster boolean:=false;$new$),
    ('public.agent_api_v1(text,text,jsonb)',
      $old$ if p_action='health' then$old$,
      $new$ if p_action in ('health','classes') then
   dynamic_roster:=dashboard_private.agent_textbook_dynamic_roster_v1(cred);
 end if;
 if p_action='health' then$new$),
    ('public.agent_api_v1(text,text,jsonb)',
      $old$case when cred.all_classes then 'all' when cardinality(cred.class_ids)=0 then 'legacy_all_read' else 'selected' end,'includesFutureClasses',cred.all_classes$old$,
      $new$case when dynamic_roster then 'textbook_active' when cred.all_classes then 'all' when cardinality(cred.class_ids)=0 then 'legacy_all_read' else 'selected' end,'includesFutureClasses',dynamic_roster or cred.all_classes$new$),
    ('public.agent_api_v1(text,text,jsonb)',
      $old$ result:=dashboard_private.agent_compact_class_page_v1(cred.class_ids,p_input);$old$,
      $new$ if dynamic_roster then
   result:=dashboard_private.agent_textbook_class_page_v1(p_input);
 else
   result:=dashboard_private.agent_compact_class_page_v1(cred.class_ids,p_input);
 end if;$new$),
    ('public.agent_api_v1(text,text,jsonb)',
      $old$where (cardinality(cred.class_ids)=0 or cl.id=any(cred.class_ids))$old$,
      $new$where (cardinality(cred.class_ids)=0 or cl.id=any(cred.class_ids))
     and (not dynamic_roster or (cl.closed_at is null and cl.status in ('수강','개강 준비')))$new$)
  ) as edits(signature,before_text,after_text)
  loop
    routine:=replacement.signature::regprocedure;
    old:=replacement.before_text;
    new:=replacement.after_text;
    s:=pg_get_functiondef(routine);
    if cardinality(string_to_array(s,old))<>2 then
      raise exception using errcode='55000',message='agent_textbook_dynamic_roster_anchor_drift';
    end if;
    execute replace(s,old,new);
  end loop;
end
$wire$;
commit;
