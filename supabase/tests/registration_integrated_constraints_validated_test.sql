begin;
select plan(3);
select ok(
  exists(select from pg_constraint c where c.conrelid='public.ops_registration_subject_tracks'::regclass
    and c.conname='ops_registration_subject_tracks_workflow_status_check'
    and c.contype='c' and c.convalidated
    and encode(sha256(convert_to(pg_get_constraintdef(c.oid),'UTF8')),'hex')='cda299975a28be94d8afd78ec784f8fc1f8e9894a7fc0a5882af6f86511c427a'),
  'separate validation must complete for the exact workflow check before release'
);
select ok(
  exists(select from pg_constraint c where c.conrelid='public.ops_registration_consultations'::regclass
    and c.conname='ops_registration_consultations_check'
    and c.contype='c' and c.convalidated
    and encode(sha256(convert_to(pg_get_constraintdef(c.oid),'UTF8')),'hex')='84eb8c440af07f45b066ac3e445a6e6ddfe45a497fe8dfa40bcdacd6e0a10a29'),
  'separate validation must complete for the exact consultation check before release'
);
select ok(
  (select count(*)=2 from pg_attribute a where a.attrelid='public.ops_registration_level_tests'::regclass
    and a.attname in ('level_stage_v2_revision','result_write_revision') and a.atttypid='bigint'::regtype and not a.attisdropped)
   and not has_column_privilege('authenticated','public.ops_registration_level_tests','result_write_revision','UPDATE'),
  'both counters use bigint and the result counter stays server owned'
);
select * from finish();
rollback;
