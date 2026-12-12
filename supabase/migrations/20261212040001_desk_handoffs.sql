-- Local proposal: empty allowlist, no notification provider, no credentials,
-- no worker. Membership approval and verified retention cleanup precede use.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '5s';

create table dashboard_private.desk_management_members (
  site text not null check (site in ('본관','별관')),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  active boolean not null default false,
  expires_at timestamptz not null check (isfinite(expires_at)),
  primary key (profile_id, site)
);

-- One row is both the management item and the receipt. The visitor key never
-- reaches staff. Delivery IDs are unrelated to registration or student IDs.
create table dashboard_private.desk_handoffs (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references dashboard_private.desk_devices(id),
  site text not null check (site in ('본관','별관')),
  visit_hash bytea not null check (octet_length(visit_hash) = 32),
  visitor_name text check (char_length(visitor_name) between 2 and 40),
  purpose text check (purpose in ('consultation','class','payment','other')),
  created_at timestamptz not null default clock_timestamp(),
  acknowledged_at timestamptz,
  check ((visitor_name is null) = (purpose is null)),
  check (acknowledged_at is null or visitor_name is null),
  unique (device_id, visit_hash)
);
create index desk_handoffs_site_time on dashboard_private.desk_handoffs(site, created_at, id);
create index desk_handoffs_device_time on dashboard_private.desk_handoffs(device_id, created_at);
create index desk_handoffs_expiry on dashboard_private.desk_handoffs(created_at) where visitor_name is not null;
alter table dashboard_private.desk_management_members enable row level security;
alter table dashboard_private.desk_handoffs enable row level security;
revoke all on dashboard_private.desk_handoffs, dashboard_private.desk_management_members
  from public, anon, authenticated, service_role;

-- An explicit site allowlist alone is not enough. The current reciprocal
-- roster must unambiguously identify an active management-only staff member.
create function dashboard_private.desk_management_member_v1(p_site text, p_actor uuid)
returns boolean language sql stable set search_path = '' as $$
  select exists (
    select 1 from dashboard_private.desk_management_members m
    join public.profiles p on p.id = m.profile_id and p.role = 'staff' and p.must_change_password is false
    join auth.users u on u.id = p.id and u.deleted_at is null and (u.banned_until is null or u.banned_until <= now())
    join public.teacher_catalogs t on t.id = p.teacher_catalog_id and t.profile_id = p.id
    where m.site = p_site and (p_actor is null or m.profile_id = p_actor)
      and m.active and m.expires_at > now() and t.is_visible and t.dashboard_role = 'staff'
      and cardinality(t.subjects) = 1 and lower(btrim(t.subjects[1])) in
        ('관리팀','관리','운영','관리자','운영자','admin','staff')
      and not exists (select 1 from public.teacher_catalogs x where x.profile_id = p.id and x.id <> t.id)
  )
$$;
revoke all on function dashboard_private.desk_management_member_v1(text,uuid)
  from public, anon, authenticated, service_role;

-- Only the trusted desk gateway knows the dedicated session bearer. No path
-- accepts a destination, profile, free text, teacher mention or user-supplied site.
create function public.desk_handoff_v1(
  p_token_hash text, p_action text, p_visit_id uuid, p_name text, p_purpose text, p_consent boolean
) returns jsonb language plpgsql security definer set search_path = '' set lock_timeout = '750ms' as $$
declare
  device dashboard_private.desk_devices;
  receipt dashboard_private.desk_handoffs;
  visit_digest bytea;
  stamp timestamptz;
begin
  select * into device from dashboard_private.desk_devices
    where token_hash = p_token_hash and active and handoffs_enabled and expires_at > clock_timestamp() for share;
  if not found then raise exception 'desk_forbidden' using errcode = '42501'; end if;
  if p_visit_id is null or p_visit_id::text !~ '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab]'
    or p_action is null or p_action not in ('status','submit')
    or (p_action = 'status' and (p_name is not null or p_purpose is not null or p_consent is not null))
    or (p_action = 'submit' and (p_consent is not true or p_purpose is null
      or p_purpose not in ('consultation','class','payment','other')
      or p_name is null or char_length(p_name) not between 2 and 40 or p_name <> btrim(p_name)
      or p_name collate "C" !~ '^[A-Za-z가-힣一-龥ぁ-ヿ]([ ·''-]?[A-Za-z가-힣一-龥ぁ-ヿ])+$')) then
    raise exception 'desk_invalid' using errcode = '22023';
  end if;
  visit_digest := sha256(uuid_send(device.id) || uuid_send(p_visit_id));
  if p_action = 'submit' then
    -- Serialize short admissions per site (including across devices) for
    -- strict limits without extra writes per call or an unbounded receipt scan.
    perform pg_advisory_xact_lock(hashtextextended('desk-visit:' || device.site, 0));
  end if;
  stamp := clock_timestamp();
  if device.expires_at <= stamp then raise exception 'desk_forbidden' using errcode = '42501'; end if;
  select * into receipt from dashboard_private.desk_handoffs
    where device_id = device.id and site = device.site and visit_hash = visit_digest;
  if found then
    if receipt.acknowledged_at is not null then
      -- Erasure prevents comparing a repeated payload. A status read is
      -- authoritative; never certify a fresh name against the old receipt.
      if p_action = 'submit' then raise exception 'desk_visit_conflict' using errcode = '23514'; end if;
      return '{"status":"acknowledged"}'::jsonb;
    end if;
    if receipt.visitor_name is null or receipt.created_at <= stamp - interval '15 minutes' then
      return '{"status":"failed"}'::jsonb;
    end if;
    if p_action = 'submit' and (receipt.visitor_name <> p_name or receipt.purpose <> p_purpose) then
      raise exception 'desk_visit_conflict' using errcode = '23514';
    end if;
    return '{"status":"received"}'::jsonb;
  end if;
  if p_action = 'status' then return '{"status":"unknown"}'::jsonb; end if;
  if exists (select 1 from dashboard_private.desk_handoffs
      where device_id = device.id and created_at > stamp - interval '1 minute' limit 1 offset 5)
    or exists (select 1 from dashboard_private.desk_handoffs
      where site = device.site and created_at > stamp - interval '1 minute' limit 1 offset 23)
    then raise exception 'desk_rate_limited' using errcode = '54000';
  end if;
  if not dashboard_private.desk_management_member_v1(device.site, null) then
    return '{"status":"failed"}'::jsonb;
  end if;
  insert into dashboard_private.desk_handoffs(device_id, site, visit_hash, visitor_name, purpose, created_at)
    values (device.id, device.site, visit_digest, p_name, p_purpose, stamp);
  return '{"status":"received"}'::jsonb;
end
$$;
revoke all on function public.desk_handoff_v1(text,text,uuid,text,text,boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.desk_handoff_v1(text,text,uuid,text,text,boolean) to service_role;

create function public.desk_management_inbox_v1(p_site text, p_ack uuid default null)
returns jsonb language plpgsql security definer set search_path = '' set lock_timeout = '750ms' as $$
declare
  actor uuid := auth.uid();
  session_id text := auth.jwt()->>'session_id';
  stamp timestamptz := clock_timestamp();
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
    update dashboard_private.desk_handoffs
      set visitor_name = null, purpose = null, acknowledged_at = stamp
      where id = p_ack and site = p_site and visitor_name is not null
        and created_at > stamp - interval '15 minutes';
    if not found then raise exception 'desk_forbidden' using errcode = '42501'; end if;
    return '{"status":"acknowledged"}'::jsonb;
  end if;
  with pending as materialized (
    select id,visitor_name,purpose,created_at from dashboard_private.desk_handoffs
    where site = p_site and visitor_name is not null and created_at > stamp - interval '15 minutes'
    order by created_at,id limit 21
  )
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(jsonb_build_object(
        'id',q.id,'name',q.visitor_name,'purpose',q.purpose,'createdAt',q.created_at
      ) order by q.created_at,q.id) from (select * from pending order by created_at,id limit 20) q),'[]'::jsonb),
    'hasMore', exists(select 1 from pending limit 1 offset 20)
  ) into reply;
  return reply;
end
$$;
revoke all on function public.desk_management_inbox_v1(text,uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.desk_management_inbox_v1(text,uuid) to authenticated;

-- Private, bounded housekeeping only. No cron/job or service role grant here.
-- After a 15-minute window the inbox can't return any visitor data even when
-- cleanup is late. Keep only the receipt through device expiry to fence replays.
create function dashboard_private.prune_desk_handoffs_v1() returns void
language plpgsql set search_path = '' as $$
begin
  update dashboard_private.desk_handoffs
     set visitor_name = null, purpose = null
   where id in (select id from dashboard_private.desk_handoffs
      where created_at <= now() - interval '15 minutes' and visitor_name is not null
      order by created_at limit 256 for update skip locked);
  delete from dashboard_private.desk_handoffs
   where id in (select h.id from dashboard_private.desk_handoffs h
      join dashboard_private.desk_devices d on d.id = h.device_id
      where d.expires_at <= now() and h.visitor_name is null
      order by h.created_at limit 256 for update of h skip locked);
end
$$;
revoke all on function dashboard_private.prune_desk_handoffs_v1()
  from public, anon, authenticated, service_role;
commit;
