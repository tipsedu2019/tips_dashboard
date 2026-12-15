-- B. Validate under SHARE UPDATE EXCLUSIVE first. Only the final swap
-- needs ACCESS EXCLUSIVE. If that lock is busy, leave A in force.
-- The enabled BEFORE trigger verifies exact class, date, key, active/makeup
-- lesson UUID and observation origin. Check all dependencies before widening.
begin;
set local search_path = '';
set local lock_timeout = '1s';
set local statement_timeout = '12s';

alter table public.ops_registration_enrollments
  validate constraint ops_registration_enrollments_start_lesson_key_check;

lock table public.ops_registration_enrollments in access exclusive mode;
do $guard$
declare
  target constant regclass := 'public.ops_registration_enrollments'::regclass;
begin
  if not exists (
      select from pg_constraint
      where conrelid = target and conname = 'ops_registration_enrollments_class_start_session_key_check'
        and contype = 'c' and convalidated
        and encode(sha256(convert_to(regexp_replace(pg_get_constraintdef(oid), ' NOT VALID$', ''), 'UTF8')), 'hex')
          = '4006366947c862fb658e8c6498d36aafca6643427567ea6cfb404623579d3ac2'
    )
    or not exists (
      select from pg_constraint
      where conrelid = target and conname = 'ops_registration_enrollments_start_lesson_key_check'
        and contype = 'c' and convalidated
        and encode(sha256(convert_to(regexp_replace(pg_get_constraintdef(oid), ' NOT VALID$', ''), 'UTF8')), 'hex')
          = 'ce007743c3bea2be4c91ea8a2ae1fa633b1f00b795863d396099dcc154821828'
    )
    or not exists (
      select from pg_constraint
      where conrelid = target and contype = 'f' and convalidated
        and pg_get_constraintdef(oid) = 'FOREIGN KEY (class_start_lesson_session_id) REFERENCES public.class_lesson_sessions(id) ON DELETE SET NULL'
    )
    or not exists (
      select from pg_trigger
      where tgrelid = target and tgname = 'ops_registration_enrollments_sync_lesson_session'
        and tgenabled = 'O' and not tgisinternal
        and encode(sha256(convert_to(pg_get_triggerdef(oid), 'UTF8')), 'hex')
          = '614fb38da967a038cceb924ab2f296d4fba8d8db9ce6ea5fb372c648834858eb'
    )
    or exists (
      select from (values
        ('dashboard_private.sync_registration_enrollment_lesson_session_v1()',
         'f4dbf13bcf880a98d23485ae85229339c424530b36fad2c99db7c0bfe03f2b14'),
        ('dashboard_private.validate_registration_class_session(uuid,date,text)',
         '9e13aca0cf905683eae8c2b23af55089a927850335d9acbd4be5a6c23e6cc809'),
        ('dashboard_private.validate_registration_observation_class_start_source_v1(uuid,uuid,uuid,date,text,uuid)',
         '39ee31e533d974d5c878e32241a158219f4796ab81eeb6d9157660815bc3bb38')
      ) as required(signature, digest)
      left join pg_proc p on p.oid = to_regprocedure(required.signature)
      where encode(sha256(convert_to(pg_get_functiondef(p.oid), 'UTF8')), 'hex') is distinct from required.digest
    )
  then
    raise exception 'registration_start_lesson_key_contract_drift' using errcode = '55000';
  end if;
end
$guard$;

alter table public.ops_registration_enrollments
  drop constraint ops_registration_enrollments_class_start_session_key_check;
alter table public.ops_registration_enrollments
  rename constraint ops_registration_enrollments_start_lesson_key_check to ops_registration_enrollments_class_start_session_key_check;

commit;
