-- Operator-only rollback of B to the sealed, inactive A state.
-- The no-name constraints, restricted helpers and revoked v1 must survive.
-- Do not run while a visit is live. This script never edits receipts.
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
  if exists (select from dashboard_private.desk_handoffs where purpose is not null) then
    raise exception 'desk_purposes_remaining' using errcode = '55000';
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
        and proname in ('desk_handoff_v1','desk_handoff_v2')) <> 2
    or not exists (select from pg_catalog.pg_trigger
      where tgrelid = 'dashboard_private.desk_handoffs'::regclass and tgname = 'desk_reject_visitor_name'
        and tgenabled = 'O' and pg_get_triggerdef(oid) =
          'CREATE TRIGGER desk_reject_visitor_name BEFORE INSERT OR UPDATE ON dashboard_private.desk_handoffs FOR EACH ROW WHEN ((new.visitor_name IS NOT NULL)) EXECUTE FUNCTION dashboard_private.desk_reject_visitor_name_v1()')
    or exists (
      select from (values
        ('desk_handoffs_device_id_visit_hash_key', 'UNIQUE (device_id, visit_hash)'),
        ('desk_handoffs_purpose_check', $enum$CHECK ((purpose = ANY (ARRAY['consultation'::text, 'class'::text, 'payment'::text, 'other'::text])))$enum$),
        ('desk_handoffs_no_visitor_name', 'CHECK ((visitor_name IS NULL))'),
        ('desk_handoffs_ack_clears_purpose', 'CHECK (((acknowledged_at IS NULL) OR (purpose IS NULL)))')
      ) as expected(constraint_name, definition)
      left join pg_catalog.pg_constraint c on c.conrelid = 'dashboard_private.desk_handoffs'::regclass
        and c.conname = expected.constraint_name
      where not c.convalidated or pg_get_constraintdef(c.oid) is distinct from expected.definition
    )
    or exists (
      select from (values
        ('public.desk_handoff_v2(text,text,uuid,text,boolean)',
         'ec5a9f6096d59dec68bb72bacb1d1c0c6656230e619f181c93c195b1088c9ca7', '{postgres=X/postgres,service_role=X/postgres}'),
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
    raise exception 'desk_handoff_rollback_drift' using errcode = '55000';
  end if;
end
$guard$;

-- The guard has verified the entire prior pairing under the write lock.
-- Keep both validated A constraints. The pairing rules out a new purpose
-- until a separately approved re-application of B.
alter table dashboard_private.desk_handoffs
  add constraint desk_handoffs_check check ((visitor_name is null) = (purpose is null)) not valid;
revoke all on function public.desk_handoff_v2(text,text,uuid,text,boolean)
  from public, anon, authenticated, service_role;
drop function public.desk_handoff_v2(text,text,uuid,text,boolean);
commit;
