-- A short-lived, specifically approved Muse login is NOT a Dashboard staff
-- session. Nothing in this migration issues tokens, activates a device, or
-- grants an existing principal desk access. A fresh login requires a new row.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '5s';

create table dashboard_private.desk_devices (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
  muse_subject_hash text not null check (muse_subject_hash ~ '^[a-f0-9]{64}$'),
  site text not null check (site in ('본관', '별관')),
  class_ids uuid[] not null default '{}' check (
    coalesce(array_ndims(class_ids), 1) = 1 and cardinality(class_ids) <= 100
    and array_position(class_ids, null) is null
  ),
  active boolean not null default false,
  handoffs_enabled boolean not null default false,
  expires_at timestamptz not null check (isfinite(expires_at))
);
alter table dashboard_private.desk_devices enable row level security;
revoke all on dashboard_private.desk_devices from public, anon, authenticated, service_role;

-- Binding fields never rotate in place: another login may not replay an old
-- visitor's receipt or inherit a previous session's private grant.
create function dashboard_private.desk_device_binding_guard_v1() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.id is distinct from old.id or new.site is distinct from old.site
    or new.muse_subject_hash is distinct from old.muse_subject_hash
    or new.token_hash is distinct from old.token_hash
    or new.expires_at > old.expires_at then
    raise exception 'desk_binding_immutable' using errcode = '55000';
  end if;
  return new;
end
$$;
revoke all on function dashboard_private.desk_device_binding_guard_v1()
  from public, anon, authenticated, service_role;
create trigger desk_device_binding_guard before update on dashboard_private.desk_devices
  for each row execute function dashboard_private.desk_device_binding_guard_v1();
commit;
