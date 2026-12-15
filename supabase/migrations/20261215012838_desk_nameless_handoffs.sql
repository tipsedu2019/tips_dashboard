-- A: seal old intake. No account, data conversion, schedule or delivery.
-- Apply with both intake flags off, after the owner has stopped the old job.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '5s';
set local search_path = '';

-- Keep activation and writes out of the check/DDL window. Take device locks
-- first, like the gateway. Never repair an unexpected retained value in place.
lock table dashboard_private.desk_devices in share mode;
lock table dashboard_private.desk_handoffs in share row exclusive mode;
do $guard$
begin
  if exists (select from dashboard_private.desk_handoffs where visitor_name is not null) then
    raise exception 'desk_retained_names' using errcode = '55000';
  end if;
  if exists (select from dashboard_private.desk_devices
             where active and handoffs_enabled and expires_at > clock_timestamp()) then
    raise exception 'desk_intake_active' using errcode = '55000';
  end if;
  if not pg_try_advisory_xact_lock(hashtextextended('tips-desk-handoff-prune-v1', 0))
    or exists (select from cron.job where active and
      (jobname = 'tips-desk-handoff-prune-v1' or command ilike '%prune_desk_handoffs%')) then
    raise exception 'desk_retention_active' using errcode = '55000';
  end if;
  if current_user <> 'postgres'
    or not exists (select from pg_catalog.pg_constraint
      where conrelid = 'dashboard_private.desk_handoffs'::regclass and conname = 'desk_handoffs_check'
        and convalidated and pg_get_constraintdef(oid) = 'CHECK (((visitor_name IS NULL) = (purpose IS NULL)))')
    -- Column grants can survive a table-only privilege check. A replay
    -- fence also depends on the original non-renewable device binding.
    or (select count(*) from pg_catalog.pg_class c
      where c.oid in ('dashboard_private.desk_devices'::regclass,
        'dashboard_private.desk_management_members'::regclass, 'dashboard_private.desk_handoffs'::regclass)
        and c.relrowsecurity and c.relowner = current_user::regrole
        and not exists (select from unnest(array['anon','authenticated','service_role']) r
          where has_any_column_privilege(r, c.oid, 'SELECT,INSERT,UPDATE,REFERENCES')
             or has_table_privilege(r, c.oid, 'DELETE,TRUNCATE,TRIGGER'))) <> 3
    or not exists (select from pg_catalog.pg_trigger
      where tgrelid = 'dashboard_private.desk_devices'::regclass and tgname = 'desk_device_binding_guard'
        and tgenabled = 'O' and pg_get_triggerdef(oid) =
          'CREATE TRIGGER desk_device_binding_guard BEFORE UPDATE ON dashboard_private.desk_devices FOR EACH ROW EXECUTE FUNCTION dashboard_private.desk_device_binding_guard_v1()')
    or (select count(*) from pg_catalog.pg_proc where pronamespace = 'public'::regnamespace
        and proname in ('desk_handoff_v1','desk_handoff_v2')) <> 1
    or exists (
      select from (values
        ('public.desk_handoff_v1(text,text,uuid,text,text,boolean)',
         '35e54d4aa6e7b787f724166775314e59499068743322c4b8c9b7d89cec29721a', '{postgres=X/postgres,service_role=X/postgres}'),
        ('dashboard_private.desk_device_binding_guard_v1()',
         'c7ad78a1bd5bc5501ab52cdffd275666f075c36a326697893dcb2b39a0a4f67b', '{postgres=X/postgres}'),
        ('dashboard_private.desk_management_member_v1(text,uuid)',
         '3aa9add165b0525a9985d0e58e8bd0e585fd3c14560c496ccc1b99242fbb020b', '{postgres=X/postgres}'),
        ('public.desk_management_inbox_timed_v1(text)',
         '4287ff49d74d8ac596a478cdc158efb6fa96b7f36b7ed09fc358972951132763', '{postgres=X/postgres,authenticated=X/postgres}'),
        ('public.desk_management_inbox_v1(text,uuid)',
         'a2be2eba5632cdb64d5a524d6ce8d9b5c1dafb91edac82ca96dc38bc69e3dfe7', '{postgres=X/postgres,authenticated=X/postgres}'),
        ('dashboard_private.prune_desk_handoffs_v1()',
         'eadbdc98df008c6c3f37dedc9f15832944bef99da0fb6a31f2ccd03a8070c991', '{postgres=X/postgres}')
      ) as expected(signature, digest, acl)
      left join pg_catalog.pg_proc p on p.oid = to_regprocedure(expected.signature)
      where p.proowner is distinct from current_user::regrole
        or p.proacl::text is distinct from expected.acl
        or encode(sha256(convert_to(pg_get_functiondef(p.oid), 'UTF8')), 'hex') is distinct from expected.digest
    ) then
    raise exception 'desk_handoff_previous_drift' using errcode = '55000';
  end if;
end
$guard$;

-- Keep the column, the nullable enum, device/visit uniqueness, RLS, foreign
-- keys and every existing receipt. Keep the old pairing until B validates both.
alter table dashboard_private.desk_handoffs
  add constraint desk_handoffs_no_visitor_name check (visitor_name is null) not valid,
  add constraint desk_handoffs_ack_clears_purpose check (acknowledged_at is null or purpose is null) not valid;

-- Reject even a privileged stale write before a CHECK error can include
-- the failing row in DETAIL. The validated CHECK also holds without triggers.
create function dashboard_private.desk_reject_visitor_name_v1() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  raise exception 'desk_visitor_name_forbidden' using errcode = '23514';
end
$$;
revoke all on function dashboard_private.desk_reject_visitor_name_v1()
  from public, anon, authenticated, service_role;
create trigger desk_reject_visitor_name before insert or update on dashboard_private.desk_handoffs
  for each row when (new.visitor_name is not null)
  execute function dashboard_private.desk_reject_visitor_name_v1();

-- A stale gateway must fail even if its old EXECUTE grant is ever restored.
create or replace function public.desk_handoff_v1(
  p_token_hash text, p_action text, p_visit_id uuid, p_name text, p_purpose text, p_consent boolean
) returns jsonb language plpgsql security invoker set search_path = '' as $$
begin
  raise exception 'desk_forbidden' using errcode = '42501';
end
$$;
revoke all on function public.desk_handoff_v1(text,text,uuid,text,text,boolean)
  from public, anon, authenticated, service_role;

-- Only a successful new admission at this site (or an owner sweep) does
-- bounded work. A device expiring early cannot erase a still-visible item.
create function dashboard_private.prune_desk_handoffs_v2(p_site text) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  stamp timestamptz := clock_timestamp();
begin
  if p_site is null or p_site not in ('본관','별관') then
    raise exception 'desk_invalid' using errcode = '22023';
  end if;
  update dashboard_private.desk_handoffs set purpose = null
   where id in (select h.id from dashboard_private.desk_handoffs h
      where h.site = p_site and h.purpose is not null and h.created_at <= stamp - interval '15 minutes'
      order by h.created_at, h.id limit 128 for update of h skip locked);
  delete from dashboard_private.desk_handoffs
   where id in (select h.id from dashboard_private.desk_handoffs h
      join dashboard_private.desk_devices d on d.id = h.device_id and d.site = h.site
      where h.site = p_site and h.purpose is null and h.created_at <= stamp - interval '15 minutes'
        and d.expires_at <= stamp
      order by h.created_at, h.id limit 128 for update of h skip locked);
end
$$;
revoke all on function dashboard_private.prune_desk_handoffs_v2(text)
  from public, anon, authenticated, service_role;

-- Owner-only manual drain for an idle/retired site. Preserve the prior
-- aggregate bound of 256 per phase. No schedule is installed or changed.
create or replace function dashboard_private.prune_desk_handoffs_v1() returns void
language plpgsql security invoker set search_path = '' as $$
begin
  perform dashboard_private.prune_desk_handoffs_v2('본관');
  perform dashboard_private.prune_desk_handoffs_v2('별관');
end
$$;

-- Keep the timed reader, session checks, reciprocal roster and membership ACL.
create or replace function public.desk_management_inbox_v1(p_site text, p_ack uuid default null)
returns jsonb language plpgsql security definer set search_path = '' set lock_timeout = '750ms' as $$
declare
  actor uuid := auth.uid();
  session_id text := auth.jwt()->>'session_id';
  stamp timestamptz;
  reply jsonb;
begin
  if actor is null or (select auth.role()) is distinct from 'authenticated'
    or coalesce(session_id,'') !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
    or p_site is null or p_site not in ('본관','별관') then
    raise exception 'desk_forbidden' using errcode = '42501';
  end if;
  if dashboard_private.independent_app_staff_role_v1(actor,session_id::uuid) is distinct from 'staff'
    or not dashboard_private.desk_management_member_v1(p_site,actor) then
    raise exception 'desk_forbidden' using errcode = '42501';
  end if;
  if p_ack is not null then
    -- Check the deadline after any row-lock wait, including a racing ack.
    perform 1 from dashboard_private.desk_handoffs
      where id = p_ack and site = p_site and purpose is not null for update;
    if not found then raise exception 'desk_forbidden' using errcode = '42501'; end if;
    stamp := clock_timestamp();
    update dashboard_private.desk_handoffs
      set purpose = null, acknowledged_at = stamp
      where id = p_ack and site = p_site and purpose is not null
        and created_at > stamp - interval '15 minutes';
    if not found then raise exception 'desk_forbidden' using errcode = '42501'; end if;
    return '{"status":"acknowledged"}'::jsonb;
  end if;
  stamp := clock_timestamp();
  with pending as materialized (
    select id, site, purpose, created_at from dashboard_private.desk_handoffs
    where site = p_site and purpose is not null and created_at > stamp - interval '15 minutes'
    order by created_at,id limit 21
  )
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(jsonb_build_object(
        'id',q.id,'site',q.site,'purpose',q.purpose,'createdAt',q.created_at
      ) order by q.created_at,q.id) from (select * from pending order by created_at,id limit 20) q),'[]'::jsonb),
    'hasMore', exists(select 1 from pending limit 1 offset 20)
  ) into reply;
  return reply;
end
$$;
commit;
