-- Required phase B: HOLD until the authorized owner explicitly approves the pinned release bytes. Verify exact A committed and shipped #360 is present once; never replay #360 or deploy newer web before both phases are verified.
begin;
set local lock_timeout='5s';
set local statement_timeout='120s';
set local search_path='';
do $registration_validation_writer$
declare writer oid := pg_catalog.to_regprocedure('public.save_registration_level_test_result_v2(uuid,text,bigint,text)');
begin
  if writer is null or pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_functiondef(writer),'UTF8')),'hex')
      is distinct from 'f291d6f5e375558be5cf75683d4b9735a82750c997f1753716fd5881a99f7587' then
    raise exception 'registration_integrated_validation_predecessor_drift' using errcode='55000';
  end if;
end
$registration_validation_writer$;
do $registration_check_pending$
declare
  rec record;
  p record;
begin
  for rec in select * from (values
    ('public.ops_registration_subject_tracks','ops_registration_subject_tracks_workflow_status_check','0bf474810594020113832652414b894e3ffabeb361a199a3767bcdad05dd4a16'),
    ('public.ops_registration_consultations','ops_registration_consultations_check','fa7bc4d14629acf2aeb73454f916a67b77c2c15bdd155cd15373e1be50a05fd4')
  ) pins(relation_name,constraint_name,sha) loop
    select c.contype,c.convalidated,
      pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_constraintdef(c.oid),'UTF8')),'hex') as sha
      into p from pg_catalog.pg_constraint c
      where c.conrelid=pg_catalog.to_regclass(rec.relation_name) and c.conname=rec.constraint_name;
    if not found or p.contype is distinct from 'c' or p.convalidated is distinct from false
      or p.sha is distinct from rec.sha then
      raise exception 'registration_integrated_pending_constraint_drift: %',rec.constraint_name using errcode='55000';
    end if;
  end loop;
end
$registration_check_pending$;
alter table public.ops_registration_subject_tracks
  validate constraint ops_registration_subject_tracks_workflow_status_check;
alter table public.ops_registration_consultations
  validate constraint ops_registration_consultations_check;
do $registration_check_validated$
declare
  rec record;
  p record;
begin
  for rec in select * from (values
    ('public.ops_registration_subject_tracks','ops_registration_subject_tracks_workflow_status_check','cda299975a28be94d8afd78ec784f8fc1f8e9894a7fc0a5882af6f86511c427a'),
    ('public.ops_registration_consultations','ops_registration_consultations_check','84eb8c440af07f45b066ac3e445a6e6ddfe45a497fe8dfa40bcdacd6e0a10a29')
  ) pins(relation_name,constraint_name,sha) loop
    select c.contype,c.convalidated,
      pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_constraintdef(c.oid),'UTF8')),'hex') as sha
      into p from pg_catalog.pg_constraint c
      where c.conrelid=pg_catalog.to_regclass(rec.relation_name) and c.conname=rec.constraint_name;
    if not found or p.contype is distinct from 'c' or p.convalidated is distinct from true
      or p.sha is distinct from rec.sha then
      raise exception 'registration_integrated_validated_constraint_drift: %',rec.constraint_name using errcode='55000';
    end if;
  end loop;
end
$registration_check_validated$;
commit;
