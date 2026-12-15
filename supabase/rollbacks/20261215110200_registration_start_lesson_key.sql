-- Roll back A only after confirming the original validated guard is active.
begin;
set local search_path = '';
set local lock_timeout = '1s';
set local statement_timeout = '12s';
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
        and contype = 'c'
        and encode(sha256(convert_to(regexp_replace(pg_get_constraintdef(oid), ' NOT VALID$', ''), 'UTF8')), 'hex')
          = 'ce007743c3bea2be4c91ea8a2ae1fa633b1f00b795863d396099dcc154821828'
    )
  then
    raise exception 'registration_start_lesson_key_contract_drift' using errcode = '55000';
  end if;
end
$guard$;

alter table public.ops_registration_enrollments
  drop constraint ops_registration_enrollments_start_lesson_key_check;

commit;
