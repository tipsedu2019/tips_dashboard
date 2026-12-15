-- Synthetic only. Existing issuer revoke, not a direct key mutation.
do $expect$
declare k uuid;
begin
 perform set_config('request.jwt.claim.sub','d1351000-0000-4000-8000-000000000001',true);
 select credential_id into strict k from dashboard_private.agent_muse_all_student_grants;
 perform public.revoke_agent_credential_v1(k);
end $expect$;
