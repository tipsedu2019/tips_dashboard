-- Operator only. Roll back B before A during a quiet window.
-- Refuse if any saved start needs the new format. Never rewrite registrations.
begin;
set local search_path = '';
set local lock_timeout = '1s';
set local statement_timeout = '12s';
lock table public.ops_registration_enrollments in share row exclusive mode;
do $guard$
declare
  target constant regclass := 'public.ops_registration_enrollments'::regclass;
begin
  if not exists (
      select from pg_constraint
      where conrelid = target and conname = 'ops_registration_enrollments_class_start_session_key_check'
        and contype = 'c' and convalidated
        and encode(sha256(convert_to(regexp_replace(pg_get_constraintdef(oid), ' NOT VALID$', ''), 'UTF8')), 'hex')
          = 'ce007743c3bea2be4c91ea8a2ae1fa633b1f00b795863d396099dcc154821828'
    )
    or exists (select from pg_constraint where conrelid = target and conname = 'ops_registration_enrollments_start_lesson_key_check')
  then
    raise exception 'registration_start_lesson_key_contract_drift' using errcode = '55000';
  end if;
end
$guard$;

do $compatibility$
begin
  if exists (
    select from public.ops_registration_enrollments
    where not (
      class_start_session_key is null
      or class_start_session_key ~ '^\d{4}-\d{2}-\d{2}:[1-9]\d*$'
      or (left(class_start_session_key, 7) = 'legacy:' and nullif(btrim(substr(class_start_session_key, 8)), '') is not null)
    )
  ) then
    raise exception 'registration_start_lesson_key_in_use' using errcode = '55000';
  end if;
end
$compatibility$;

alter table public.ops_registration_enrollments
  rename constraint ops_registration_enrollments_class_start_session_key_check to ops_registration_enrollments_start_lesson_key_check;
alter table public.ops_registration_enrollments
  add constraint ops_registration_enrollments_class_start_session_key_check check (
    class_start_session_key is null
    or class_start_session_key ~ '^\d{4}-\d{2}-\d{2}:[1-9]\d*$'
    or (left(class_start_session_key, 7) = 'legacy:' and nullif(btrim(substr(class_start_session_key, 8)), '') is not null)
  ) not valid;
alter table public.ops_registration_enrollments
  validate constraint ops_registration_enrollments_class_start_session_key_check;

commit;
