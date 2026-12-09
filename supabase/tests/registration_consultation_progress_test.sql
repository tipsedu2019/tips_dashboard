begin;

select no_plan();
set local timezone = 'Asia/Seoul';
set local statement_timeout = '60s';

insert into auth.users(id, instance_id, aud, role, email, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
  email, now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()
from (values
  ('99420000-0000-4000-8000-000000000001'::uuid, 'consultation-progress-admin@example.invalid'),
  ('99420000-0000-4000-8000-000000000002'::uuid, 'consultation-progress-teacher@example.invalid')
) as fixture(id, email);

insert into public.profiles(id, role, name, email)
values
  ('99420000-0000-4000-8000-000000000001', 'admin', '합성 상담 관리자', 'consultation-progress-admin@example.invalid'),
  ('99420000-0000-4000-8000-000000000002', 'teacher', '합성 상담 선생님', 'consultation-progress-teacher@example.invalid')
on conflict (id) do update set role = excluded.role, name = excluded.name, email = excluded.email;

insert into public.ops_tasks(id, title, type, status, priority, requested_by, student_name)
values ('99420000-0000-4000-8000-000000000010', 'QAFIX9942 상담 결과', 'registration',
  'requested', 'normal', '99420000-0000-4000-8000-000000000001', 'QAFIX9942 학생');
insert into public.ops_registration_details(task_id)
values ('99420000-0000-4000-8000-000000000010');
insert into public.ops_registration_subject_tracks(id, task_id, subject, pipeline_status,
  workflow_status, workflow_revision, workflow_status_entered_at)
values ('99420000-0000-4000-8000-000000000020', '99420000-0000-4000-8000-000000000010',
  '영어', 'consultation_waiting', 'consultation_requested', 1, now());
insert into public.ops_registration_consultations(id, track_id, mode, status, ready_at, ready_source)
values ('99420000-0000-4000-8000-000000000030', '99420000-0000-4000-8000-000000000020', 'phone', 'waiting', now(), 'inquiry');

create function pg_temp.consultation_progress_actor(p_id uuid)
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', jsonb_build_object(
    'sub', p_id, 'role', 'authenticated', 'email', (select email from public.profiles where id = p_id)
  )::text, true);
  perform set_config('request.jwt.claim.sub', p_id::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
end;
$$;

create function pg_temp.consultation_progress_observation_filters()
returns jsonb language sql as $$
  select '{"taskType":"registration","search":"QAFIX9942","statuses":[],"view":"observation","consultationOwnerId":null}'::jsonb;
$$;

create temp table before_result as
select (select count(*) from dashboard_private.notification_events) notification_events,
       (select count(*) from dashboard_private.notification_deliveries) notification_deliveries,
       (select count(*) from public.ops_registration_enrollments) enrollments;

select has_function('public', 'save_registration_consultation_progress_v3',
  array['uuid','text','text','text','integer','text','boolean'],
  'one authenticated RPC saves consultation and the selected workflow together');
select ok(
  not has_function_privilege('anon', 'public.save_registration_consultation_progress_v3(uuid,text,text,text,integer,text,boolean)', 'EXECUTE')
    and not has_function_privilege('service_role', 'public.save_registration_consultation_progress_v3(uuid,text,text,text,integer,text,boolean)', 'EXECUTE')
    and has_function_privilege('authenticated', 'public.save_registration_consultation_progress_v3(uuid,text,text,text,integer,text,boolean)', 'EXECUTE'),
  'new wrapper follows the authenticated-only registration grants'
);

create function pg_temp.consultation_progress_save(p_outcome text, p_note text, p_wait text,
  p_revision integer, p_key text, p_apply boolean default true)
returns jsonb language sql as $$
  select public.save_registration_consultation_progress_v3(
    '99420000-0000-4000-8000-000000000030', p_outcome, p_note, p_wait, p_revision, p_key, p_apply
  );
$$;

select ok(
  (select convalidated from pg_constraint
   where conname = 'ops_registration_subject_tracks_workflow_status_check'
     and conrelid = 'public.ops_registration_subject_tracks'::regclass),
  'follow-up migration validates the widened workflow check'
);

select pg_temp.consultation_progress_actor('99420000-0000-4000-8000-000000000002');
set local role authenticated;
select throws_ok(
  $$select pg_temp.consultation_progress_save('undecided', 'denied', null, 1, 'progress-teacher')$$,
  '42501', 'registration_access_denied', 'teacher cannot mutate consultation progress');
reset role;
select pg_temp.consultation_progress_actor('99420000-0000-4000-8000-000000000001');
set local role authenticated;

select is(pg_temp.consultation_progress_save('undecided', 'initial', null, 1, 'progress-undecided')
  ->> 'workflow_status', 'consultation_completed', 'undecided completes consultation progress');
select is(pg_temp.consultation_progress_save(' UNDECIDED ', ' initial ', null, 1, 'progress-undecided')
  ->> 'workflow_revision', '2', 'normalized exact replay returns stored revision even when expected revision is now stale');
select throws_ok(
  $$select pg_temp.consultation_progress_save('undecided', 'other', null, 1, 'progress-undecided')$$,
  '22023', 'idempotency_key_reused', 'same key cannot be reused for a changed note');

select throws_ok(
  $$select pg_temp.consultation_progress_save('waiting', 'stale', 'current_class', 1, 'progress-stale')$$,
  '23514', 'registration_workflow_status_refresh_required', 'stale workflow refuses the result and its note atomically');
select is((select note from public.ops_registration_consultations
  where id = '99420000-0000-4000-8000-000000000030'), 'initial', 'stale request did not change the note');

select throws_ok(
  $$select pg_temp.consultation_progress_save('waiting', 'ambiguous', null, 2, 'progress-no-wait-kind')$$,
  '22023', 'registration_consultation_result_invalid', 'an explicit waiting decision requires a subchoice');
select is(pg_temp.consultation_progress_save('waiting', 'wait', 'current_class', 2, 'progress-current')
  ->> 'workflow_status', 'waiting_current_class', 'current-class waiting selection works before choosing an actual class');
select is((select waiting_detail_class_id from public.ops_registration_subject_tracks
  where id = '99420000-0000-4000-8000-000000000020'), null::uuid, 'waiting progress does not invent a class');
select is(pg_temp.consultation_progress_save('waiting', 'opening', 'current_term_opening', 3, 'progress-opening')
  ->> 'workflow_status', 'waiting_new_class', 'opening waiting uses the canonical existing workflow');
select is(pg_temp.consultation_progress_save('waiting', 'opening', ' NEXT_TERM_OPENING ', 3, 'progress-opening')
  ->> 'waiting_kind', 'current_term_opening', 'historic alias and canonical opening share the same retry fingerprint');
select throws_ok(
  $$select pg_temp.consultation_progress_save('waiting', 'opening', 'current_class', 3, 'progress-opening')$$,
  '22023', 'idempotency_key_reused', 'idempotence includes the waiting subchoice');
select is(pg_temp.consultation_progress_save('not_registered', 'fact only', null, 4, 'progress-declined')
  ->> 'workflow_status', 'waiting_new_class', 'existing non-registration result remains fact-only');
select is(pg_temp.consultation_progress_save('enrollment', 'choose', null, 4, 'progress-enroll')
  ->> 'workflow_status', 'enrollment_requested', 'enrollment advances to entry, not payment or registration');
select is(pg_temp.consultation_progress_save('enrollment', 'note only', null, 5, 'progress-enroll-note', false)
  ->> 'workflow_revision', '5', 'note-only edit does not increment workflow revision');

select is(pg_temp.consultation_progress_save('observation', 'choose', null, 5, 'progress-observe')
  ->> 'workflow_status', 'observation_booking_pending', 'observation selection enters a real not-yet-booked workflow');
select is((select observation_return_workflow_status from public.ops_registration_subject_tracks
  where id = '99420000-0000-4000-8000-000000000020'), null::text, 'booking-pending never masquerades as a booked observation');
select throws_ok(
  $$select public.set_registration_workflow_status_v1(
    '99420000-0000-4000-8000-000000000020', 'observation_requested', 6, 'progress-no-direct-booked')$$,
  '23514', 'registration_observation_booking_required', 'manual setter still forbids booked status without booking');
select is(public.list_ops_task_numbered_page_v1(
  'registration', pg_temp.consultation_progress_observation_filters(), 1, 10)->>'totalCount',
  '1', 'pending track appears in the production list RPC observation filter');
select is(public.get_ops_task_list_stats_v1(
  'registration', pg_temp.consultation_progress_observation_filters()) #>> '{byView,observation}',
  '1', 'pending track is included in the production stats RPC observation badge');
reset role;
select is((select count(*) from public.ops_registration_observations where task_id = '99420000-0000-4000-8000-000000000010'),
  0::bigint, 'choosing observation creates no fictional booking');
select is((select count(*) from public.ops_registration_appointments where task_id = '99420000-0000-4000-8000-000000000010'),
  0::bigint, 'choosing a result does not create appointments');
select is((select count(*) from dashboard_private.ops_registration_mutations
  where task_id = '99420000-0000-4000-8000-000000000010' and request_key = 'progress-stale'),
  0::bigint, 'failed workflow save leaves no successful retry receipt');

select is(
  (select jsonb_build_array(
    (select count(*) from dashboard_private.notification_events),
    (select count(*) from dashboard_private.notification_deliveries),
    (select count(*) from public.ops_registration_enrollments)
  )),
  (select jsonb_build_array(notification_events, notification_deliveries, enrollments) from before_result),
  'consultation result creates neither an enrollment record nor any outbound notification'
);

-- Use the real schedule resolver rather than a hand-made observation row.
delete from public.teacher_catalogs where profile_id = '99420000-0000-4000-8000-000000000002';
insert into public.teacher_catalogs(id, name, subjects, is_visible, sort_order, profile_id, account_email, dashboard_role)
values ('99420000-0000-4000-8000-000000000101', '합성 상담 선생님', array['영어'], true, 9942,
  '99420000-0000-4000-8000-000000000002', 'consultation-progress-teacher@example.invalid', 'teacher');
update public.profiles set teacher_catalog_id = '99420000-0000-4000-8000-000000000101'
where id = '99420000-0000-4000-8000-000000000002';

insert into public.classroom_catalogs(id, name, subjects, is_visible, sort_order, campus)
values ('99420000-0000-4000-8000-000000000102', '합성 상담 강의실', array['영어'], true, 9942, '본관');
insert into public.classes(id, name, subject, status, schedule_storage_mode, schedule_plan)
values ('99420000-0000-4000-8000-000000000103', '합성 상담 영어반', '영어', '수업 진행 중',
  'normalized', '{"sessions":[]}'::jsonb);
do $$
begin
  perform dashboard_private.with_continuous_class_schedule_audit_context_v1(
    '99420000-0000-4000-8000-000000000103',
    '99420000-0000-4000-8000-000000000111',
    'registration_consultation_progress_test'
  );
end;
$$;
insert into public.class_lesson_sessions(id, class_id, session_key, session_date, schedule_state, start_time, end_time,
  teacher_catalog_id, teacher_name_snapshot, classroom_catalog_id, classroom_name_snapshot, origin, revision)
values ('99420000-0000-4000-8000-000000000104', '99420000-0000-4000-8000-000000000103',
  'consultation-progress-session', current_date + 7, 'active', '18:00', '20:00',
  '99420000-0000-4000-8000-000000000101', '합성 상담 선생님',
  '99420000-0000-4000-8000-000000000102', '합성 상담 강의실', 'manual', 1);

insert into dashboard_private.registration_observation_runtime_settings(singleton, activation_version, updated_at, updated_by)
values (true, 1, now(), '99420000-0000-4000-8000-000000000001')
on conflict (singleton) do update set activation_version = excluded.activation_version,
  updated_at = excluded.updated_at, updated_by = excluded.updated_by;
update dashboard_private.timetable_operating_write_baselines
set reference = dashboard_private.read_timetable_operating_reference_v1()
where transaction_id = txid_current();
set constraints all immediate;

create function pg_temp.consultation_progress_book(p_revision integer, p_key text)
returns jsonb language sql as $$
  select public.save_registration_observation_booking_v1(
    '99420000-0000-4000-8000-000000000020', null,
    '99420000-0000-4000-8000-000000000103', 'normalized',
    '99420000-0000-4000-8000-000000000104', null, p_revision, null, null, p_key
  );
$$;

set local role authenticated;
select throws_ok(
  $$select pg_temp.consultation_progress_book(5, 'progress-stale-booking')$$,
  '23514', 'registration_observation_stale_revision', 'a stale staged booking does not promote or reserve');
select is(pg_temp.consultation_progress_book(6, 'progress-book') -> 'appointment' ->> 'status',
  'scheduled', 'booking creates the real appointment through the existing resolver');
select is(pg_temp.consultation_progress_book(6, 'progress-book') ->> 'workflowStatus',
  'observation_requested', 'booking receipt and actual stage are promoted in the same transaction');
select is(pg_temp.consultation_progress_book(6, 'progress-book') ->> 'workflowRevision',
  '7', 'replay preserves the booked response and does not increment revision again');
select throws_ok(
  $$select pg_temp.consultation_progress_save('enrollment', 'unsafe', null, 7, 'progress-booked-conflict')$$,
  '55000', 'registration_observation_transition_requires_action', 'a conflicting result cannot regress an active booking');
select is(pg_temp.consultation_progress_save('observation', 'active booking note', null, 7, 'progress-booked-note', false)
  ->> 'workflow_status', 'observation_requested', 'a note can be edited without changing the booked status');
reset role;
select is((select observation_return_workflow_status from public.ops_registration_subject_tracks
  where id = '99420000-0000-4000-8000-000000000020'),
  'consultation_completed', 'the booked progress has the required valid return state');
select is((select count(*) from public.ops_registration_observations where task_id = '99420000-0000-4000-8000-000000000010'),
  1::bigint, 'stale/replayed requests do not create duplicate observations');

-- Reuse the actual booking to exercise a pre-v3 track whose workflow remained
-- independent of booking facts, then prepare preexisting opening/payment states.
update public.ops_registration_subject_tracks
set workflow_status = 'consultation_completed', observation_return_workflow_status = null
where id = '99420000-0000-4000-8000-000000000020';
set local role authenticated;
select throws_ok(
  $$select pg_temp.consultation_progress_save('waiting', 'unsafe', 'current_class', 7, 'progress-legacy-booked-conflict')$$,
  '55000', 'registration_observation_transition_requires_action', 'a conflicting result also protects legacy scheduled facts');
select is(pg_temp.consultation_progress_save('observation', 'found booking', null, 7, 'progress-legacy-booked')
  ->> 'workflow_status', 'observation_requested', 'legacy booking may be matched to the observation result without creating another');

select is(public.cancel_registration_observation_v1(
  (select id from public.ops_registration_observations where track_id = '99420000-0000-4000-8000-000000000020'),
  1, 1, 'progress-cancel') -> 'observation' ->> 'status',
  'canceled', 'existing cancellation clears the genuine active booking');
reset role;
update public.ops_registration_subject_tracks
set workflow_status = 'waiting_next_opening', observation_return_workflow_status = null
where id = '99420000-0000-4000-8000-000000000020';
set local role authenticated;
select is(pg_temp.consultation_progress_save('waiting', 'historic variant', 'current_term_opening', 8, 'progress-legacy-opening')
  ->> 'workflow_status', 'waiting_next_opening', 'unified opening selection preserves the stored historic variant');
reset role;
update public.ops_registration_subject_tracks set workflow_status = 'payment_in_progress'
where id = '99420000-0000-4000-8000-000000000020';
set local role authenticated;
select throws_ok(
  $$select pg_temp.consultation_progress_save('undecided', 'unsafe', null, 8, 'progress-payment-conflict')$$,
  '55000', 'registration_consultation_progress_locked', 'a changed result cannot silently regress existing payment');
select is(pg_temp.consultation_progress_save('waiting', 'correct note', null, 8, 'progress-payment-note', false)
  ->> 'workflow_status', 'payment_in_progress', 'editing an existing note does not regress existing payment');
select is(public.save_registration_consultation_result_v2(
  '99420000-0000-4000-8000-000000000030', 'undecided', 'legacy', null, null, 8, 'progress-v2-fact')
  ->> 'workflow_status', 'payment_in_progress', 'v2 remains facts-only for older callers');
reset role;
select * from finish();
rollback;
