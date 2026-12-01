-- Roll back the app before removing its current warning RPC.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';
drop function public.get_current_schedule_warnings_v1(date,uuid[],uuid[],boolean);
notify pgrst,'reload schema';
commit;
