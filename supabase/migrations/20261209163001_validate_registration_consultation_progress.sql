begin;

set local lock_timeout = '5s';
set local statement_timeout = '120s';

-- New writes were checked immediately by the preceding migration. Scan older
-- workflow rows now, with PostgreSQL's weaker SHARE UPDATE EXCLUSIVE lock.
alter table public.ops_registration_subject_tracks
  validate constraint ops_registration_subject_tracks_workflow_status_check;

commit;
