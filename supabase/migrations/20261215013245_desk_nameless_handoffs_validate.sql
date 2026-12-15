-- B: only after the no-name barrier (A) committed. Retain the same off gates.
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
    or not exists (select from pg_catalog.pg_trigger
      where tgrelid = 'dashboard_private.desk_handoffs'::regclass and tgname = 'desk_reject_visitor_name'
        and tgenabled = 'O' and pg_get_triggerdef(oid) =
          'CREATE TRIGGER desk_reject_visitor_name BEFORE INSERT OR UPDATE ON dashboard_private.desk_handoffs FOR EACH ROW WHEN ((new.visitor_name IS NOT NULL)) EXECUTE FUNCTION dashboard_private.desk_reject_visitor_name_v1()')
    or exists (
      select from (values
        ('desk_handoffs_device_id_visit_hash_key', 'UNIQUE (device_id, visit_hash)'),
        ('desk_handoffs_purpose_check', $enum$CHECK ((purpose = ANY (ARRAY['consultation'::text, 'class'::text, 'payment'::text, 'other'::text])))$enum$),
        ('desk_handoffs_check', 'CHECK (((visitor_name IS NULL) = (purpose IS NULL)))'),
        ('desk_handoffs_no_visitor_name', 'CHECK ((visitor_name IS NULL))'),
        ('desk_handoffs_ack_clears_purpose', 'CHECK (((acknowledged_at IS NULL) OR (purpose IS NULL)))')
      ) as expected(constraint_name, definition)
      left join pg_catalog.pg_constraint c on c.conrelid = 'dashboard_private.desk_handoffs'::regclass
        and c.conname = expected.constraint_name
      where regexp_replace(pg_get_constraintdef(c.oid), ' NOT VALID$', '') is distinct from expected.definition
         or (c.conname = 'desk_handoffs_purpose_check' and not c.convalidated)
    )
    or exists (
      select from (values
        ('public.desk_handoff_v1(text,text,uuid,text,text,boolean)',
         'bbb186a02d1318744ad52677b5ebdad7bb82cc01e638d0b1cc7f3afcb2f580eb', '{postgres=X/postgres}'),
        ('dashboard_private.desk_device_binding_guard_v1()',
         'c7ad78a1bd5bc5501ab52cdffd275666f075c36a326697893dcb2b39a0a4f67b', '{postgres=X/postgres}'),
        ('dashboard_private.desk_management_member_v1(text,uuid)',
         '3aa9add165b0525a9985d0e58e8bd0e585fd3c14560c496ccc1b99242fbb020b', '{postgres=X/postgres}'),
        ('public.desk_management_inbox_timed_v1(text)',
         '4287ff49d74d8ac596a478cdc158efb6fa96b7f36b7ed09fc358972951132763', '{postgres=X/postgres,authenticated=X/postgres}'),
        ('public.desk_management_inbox_v1(text,uuid)',
         '78708bace9d07fba3c27c620dc7b74088e43b499406ac5a68c23ecf4ff0a8bfd', '{postgres=X/postgres,authenticated=X/postgres}'),
        ('dashboard_private.desk_reject_visitor_name_v1()',
         'b9ac03723d056ea7450c9482c1fdf222ad64c582c7c94905e7ae6c0f32f621d0', '{postgres=X/postgres}'),
        ('dashboard_private.prune_desk_handoffs_v1()',
         'b0d336e3496329a5eacdef99385414866efdcf185e5d91011a7c88853ccc1233', '{postgres=X/postgres}'),
        ('dashboard_private.prune_desk_handoffs_v2(text)',
         '2f9dfcc5d4347f022470c33dcde8cbf1c351eac7dd00a099cf4c9c083ba544b4', '{postgres=X/postgres}')
      ) as expected(signature, digest, acl)
      left join pg_catalog.pg_proc p on p.oid = to_regprocedure(expected.signature)
      where p.proowner is distinct from current_user::regrole
        or p.proacl::text is distinct from expected.acl
        or encode(sha256(convert_to(pg_get_functiondef(p.oid), 'UTF8')), 'hex') is distinct from expected.digest
    ) then
    raise exception 'desk_handoff_seal_drift' using errcode = '55000';
  end if;
end
$guard$;

alter table dashboard_private.desk_handoffs
  validate constraint desk_handoffs_no_visitor_name,
  validate constraint desk_handoffs_ack_clears_purpose;

-- Only now permit a pending purpose alongside an always-NULL legacy column.
alter table dashboard_private.desk_handoffs drop constraint desk_handoffs_check;

create function public.desk_handoff_v2(
  p_token_hash text, p_action text, p_visit_id uuid, p_purpose text, p_consent boolean
) returns jsonb language plpgsql security definer set search_path = '' set lock_timeout = '750ms' as $$
declare
  device record;
  receipt record;
  visit_digest bytea;
  stamp timestamptz;
begin
  select id, site, expires_at into device from dashboard_private.desk_devices
    where token_hash = p_token_hash and active and handoffs_enabled and expires_at > clock_timestamp() for share;
  if not found then raise exception 'desk_forbidden' using errcode = '42501'; end if;
  if p_visit_id is null or p_visit_id::text !~ '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab]'
    or p_action is null or p_action not in ('status','submit')
    or (p_action = 'status' and (p_purpose is not null or p_consent is not null))
    or (p_action = 'submit' and (p_consent is not true or p_purpose is null
      or p_purpose not in ('consultation','class','payment','other'))) then
    raise exception 'desk_invalid' using errcode = '22023';
  end if;
  visit_digest := sha256(uuid_send(device.id) || uuid_send(p_visit_id));
  if p_action = 'submit' then
    perform pg_advisory_xact_lock(hashtextextended('desk-visit:' || device.site, 0));
  end if;
  stamp := clock_timestamp();
  if device.expires_at <= stamp then raise exception 'desk_forbidden' using errcode = '42501'; end if;
  select acknowledged_at, purpose, created_at into receipt from dashboard_private.desk_handoffs
    where device_id = device.id and site = device.site and visit_hash = visit_digest;
  if found then
    if receipt.acknowledged_at is not null then
      -- The purpose has been erased. Status is authoritative, never a new submit.
      if p_action = 'submit' then raise exception 'desk_visit_conflict' using errcode = '23514'; end if;
      return '{"status":"acknowledged"}'::jsonb;
    end if;
    if receipt.purpose is null or receipt.created_at <= stamp - interval '15 minutes' then
      return '{"status":"failed"}'::jsonb;
    end if;
    if p_action = 'submit' and receipt.purpose <> p_purpose then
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
  insert into dashboard_private.desk_handoffs(device_id, site, visit_hash, purpose, created_at)
    values (device.id, device.site, visit_digest, p_purpose, stamp);
  perform dashboard_private.prune_desk_handoffs_v2(device.site);
  return '{"status":"received"}'::jsonb;
end
$$;
revoke all on function public.desk_handoff_v2(text,text,uuid,text,boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.desk_handoff_v2(text,text,uuid,text,boolean) to service_role;

-- Default privileges can also include custom roles. Do not publish this
-- endpoint unless the effective ACL is exactly the reviewed gateway grant.
do $writer$
begin
  if not exists (select from pg_catalog.pg_proc p
    where p.oid = 'public.desk_handoff_v2(text,text,uuid,text,boolean)'::regprocedure
      and p.proowner = current_user::regrole
      and p.proacl::text = '{postgres=X/postgres,service_role=X/postgres}') then
    raise exception 'desk_handoff_writer_drift' using errcode = '55000';
  end if;
end
$writer$;
commit;
