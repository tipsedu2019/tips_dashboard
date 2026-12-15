-- Do not remove audit markers. Before reverting code, revoke any remaining
-- active V3 key through its existing admin's revoke path; never alter old keys.
begin;
set local search_path='';
set local lock_timeout='2s';
set local statement_timeout='30s';

lock table dashboard_private.agent_muse_all_student_grants in access exclusive mode;
do $rollback$
declare r record; f regprocedure; definition text;
begin
  if exists(select from dashboard_private.agent_muse_all_student_grants mark
    join dashboard_private.agent_credentials c on c.id=mark.credential_id
    where c.revoked_at is null and c.expires_at>clock_timestamp()) then
    raise exception 'agent_muse_revoke_new_active_keys_before_rollback' using errcode='55000';
  end if;

  for r in select * from (values
    ('public.agent_api_v1(text,text,jsonb)','771a5097ee1f1e9a4dae65c6379a2f168371a25951ae5a8985d184587fa0aa7d','{postgres=X/postgres,service_role=X/postgres}'),
    ('dashboard_private.agent_class_students_read_v1(dashboard_private.agent_credentials,jsonb)','7e8b3bd6150d96a0a93cbfe94d1d356c419ba6593356b6112c25de1ff2d9ce63','{postgres=X/postgres}')
  ) observed(signature,digest,acl)
  loop
    if not exists (select from pg_catalog.pg_proc routine where routine.oid=to_regprocedure(r.signature)
      and pg_get_userbyid(routine.proowner)='postgres' and routine.proacl::text=r.acl
      and encode(sha256(convert_to(pg_get_functiondef(routine.oid),'UTF8')),'hex')=r.digest) then
      raise exception 'agent_muse_rollback_drift: %',r.signature using errcode='55000';
    end if;
  end loop;
  for r in select * from (values
    ('public.agent_api_v1(text,text,jsonb)',
     $a$
 if p_action='student_name_lookup' then return dashboard_private.agent_student_name_lookup_v1(cred,p_input); end if;$a$,
     ''::text),
    ('dashboard_private.agent_class_students_read_v1(dashboard_private.agent_credentials,jsonb)',
     $a$
  muse_all_roster boolean:=coalesce(dashboard_private.agent_muse_all_student_allowed_v1(credential),false);$a$,''),
    ('dashboard_private.agent_class_students_read_v1(dashboard_private.agent_credentials,jsonb)',
      $a$     or (not muse_all_roster and (credential.all_classes or coalesce(cardinality(credential.class_ids),0)=0)) then$a$,
      $b$     or credential.all_classes or coalesce(cardinality(credential.class_ids),0)=0 then$b$),
    ('dashboard_private.agent_class_students_read_v1(dashboard_private.agent_credentials,jsonb)',
      $a$  if not muse_all_roster and not dynamic_roster and not coalesce(target=any(credential.class_ids),false) then$a$,
      $b$  if not dynamic_roster and not coalesce(target=any(credential.class_ids),false) then$b$)
  ) edits(signature,original,replacement)
  loop
    f:=r.signature::regprocedure;definition:=pg_get_functiondef(f);
    if cardinality(string_to_array(definition,r.original))<>2 then raise exception 'agent_muse_rollback_anchor_drift' using errcode='55000'; end if;
    execute replace(definition,r.original,r.replacement);
  end loop;
end $rollback$;
drop function public.create_agent_credential_v3(text,text[],uuid[],timestamptz,boolean,boolean) restrict;
drop function dashboard_private.agent_student_name_lookup_v1(dashboard_private.agent_credentials,jsonb) restrict;
drop function dashboard_private.agent_muse_legacy_occurrence_v1(public.classes,date,boolean,text,text,jsonb) restrict;
drop function dashboard_private.agent_muse_all_student_allowed_v1(dashboard_private.agent_credentials) restrict;
do $cleanup$
begin
  if not exists(select from dashboard_private.agent_muse_all_student_grants) then
    drop table dashboard_private.agent_muse_all_student_grants restrict;
  end if;
end $cleanup$;
commit;
