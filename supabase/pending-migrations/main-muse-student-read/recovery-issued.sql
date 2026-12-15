-- Synthetic only, for two-stage apply/rollback-with-use tests.
insert into auth.users(id) values('d1351000-0000-4000-8000-000000000001');
insert into public.profiles(id,role) values('d1351000-0000-4000-8000-000000000001','admin') on conflict(id) do update set role=excluded.role;
do $seed$
begin
 perform set_config('request.jwt.claim.sub','d1351000-0000-4000-8000-000000000001',true);
 perform public.create_agent_credential_v3('rollback synthetic new key',array['students:read','classes:read','class-details:read'],'{}','infinity',true,true);
end $seed$;
