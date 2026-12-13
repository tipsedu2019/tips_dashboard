begin;
set local lock_timeout = '2s';
set local statement_timeout = '5s';
-- Read-only wrapper: the existing function remains the site/role authority
-- and existing acknowledgement callers keep their unchanged contract.
create function public.desk_management_inbox_timed_v1(p_site text)
returns jsonb language plpgsql volatile security invoker set search_path = '' as $$
declare
  accepted_inbox jsonb;
begin
  accepted_inbox := public.desk_management_inbox_v1(p_site, null::uuid);
  return accepted_inbox || pg_catalog.jsonb_build_object('serverNow', pg_catalog.clock_timestamp());
end
$$;
revoke all on function public.desk_management_inbox_timed_v1(text)
  from public, anon, authenticated, service_role;
grant execute on function public.desk_management_inbox_timed_v1(text) to authenticated;
commit;
