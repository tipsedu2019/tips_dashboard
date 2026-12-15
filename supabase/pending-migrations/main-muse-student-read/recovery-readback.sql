do $proof$
begin
 if to_regprocedure('public.create_agent_credential_v3(text,text[],uuid[],timestamptz,boolean,boolean)') is not null
 or to_regprocedure('dashboard_private.agent_muse_all_student_allowed_v1(dashboard_private.agent_credentials)') is not null
 or to_regprocedure('dashboard_private.agent_student_name_lookup_v1(dashboard_private.agent_credentials,jsonb)') is not null
 or (select count(*) from dashboard_private.agent_muse_all_student_grants m
     join dashboard_private.agent_credentials c on c.id=m.credential_id where c.revoked_at is not null)<>1
 then raise exception 'rollback lost a revoked audit record or access route remained'; end if;
end $proof$;
select 'PASS issued-key rollback retained revoked marker, no added RPC' as proof;
