-- A. Keep the validated legacy barrier active until B is committed.
-- Every existing row satisfies this superset. No table scan under the DDL lock.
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
    or exists (select from pg_constraint where conrelid = target and conname = 'ops_registration_enrollments_start_lesson_key_check')
  then
    raise exception 'registration_start_lesson_key_contract_drift' using errcode = '55000';
  end if;
end
$guard$;

alter table public.ops_registration_enrollments
  add constraint ops_registration_enrollments_start_lesson_key_check check (
    class_start_session_key is null
    or class_start_session_key ~ '^\d{4}-\d{2}-\d{2}:[1-9]\d*$'
    or (left(class_start_session_key, 7) = 'legacy:' and nullif(btrim(substr(class_start_session_key, 8)), '') is not null)
    or (class_start_lesson_session_id is not null
      and class_start_date is not null
      and class_start_session_key = btrim(class_start_session_key)
      and class_start_session_key <> ''
      and left(class_start_session_key, 7) <> 'legacy:')
  ) not valid;

commit;
