begin read only;
set local search_path='';
set local statement_timeout='5s';
select to_regprocedure(r.signature) as function_exists,
       pg_get_userbyid(f.proowner) as owner, f.proacl::text as acl,
       encode(sha256(convert_to(pg_get_functiondef(f.oid),'UTF8')),'hex') as definition_sha256
from (values
 ('public.agent_api_v1(text,text,jsonb)'),
 ('public.create_agent_credential_v2(text,text[],uuid[],timestamptz,boolean)'),
 ('dashboard_private.agent_class_students_read_v1(dashboard_private.agent_credentials,jsonb)'),
 ('dashboard_private.legacy_effective_context_for_dates_v1(public.classes,jsonb,date,date)'),
 ('dashboard_private.legacy_effective_input_v1(jsonb,jsonb,jsonb,integer,integer)'),
 ('dashboard_private.resolve_legacy_effective_schedule_v1(jsonb)')
) r(signature)
left join pg_catalog.pg_proc f on f.oid=to_regprocedure(r.signature);
select to_regprocedure('public.create_agent_credential_v3(text,text[],uuid[],timestamptz,boolean,boolean)') as new_issuer,
       to_regclass('dashboard_private.agent_muse_all_student_grants') as new_audit_registry;
select relname,reltuples::bigint as estimated_rows from pg_catalog.pg_class
  where oid in ('public.students'::regclass,'public.classes'::regclass);
select tablename,indexdef from pg_catalog.pg_indexes
  where schemaname='public' and tablename in ('students','classes') and indexdef~'(student_ids|\(name)';
rollback;
