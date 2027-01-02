begin;

select plan(10);

-- 1. ACL / helper security boundaries
select ok(
  pg_catalog.to_regprocedure(
    'dashboard_private.cancel_open_observations_for_class_close_v1(uuid,text,uuid)'
  ) is not null
  and pg_catalog.to_regprocedure(
    'dashboard_private.cancel_active_children_for_abandoned_track_v1(uuid,text,text,uuid,boolean)'
  ) is not null
  and not pg_catalog.has_function_privilege(
    'authenticated',
    'dashboard_private.cancel_open_observations_for_class_close_v1(uuid,text,uuid)',
    'EXECUTE'
  )
  and not pg_catalog.has_function_privilege(
    'authenticated',
    'dashboard_private.cancel_active_children_for_abandoned_track_v1(uuid,text,text,uuid,boolean)',
    'EXECUTE'
  )
  and not pg_catalog.has_function_privilege(
    'anon',
    'dashboard_private.cancel_open_observations_for_class_close_v1(uuid,text,uuid)',
    'EXECUTE'
  )
  and not pg_catalog.has_function_privilege(
    'service_role',
    'dashboard_private.cancel_active_children_for_abandoned_track_v1(uuid,text,text,uuid,boolean)',
    'EXECUTE'
  ),
  'structural lifecycle hygiene helpers exist and are revoked from non-owner roles'
);

create or replace function pg_temp.slh_set_actor(p_actor uuid)
returns void
language plpgsql
as $$
begin
  perform pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.jsonb_build_object(
      'sub', p_actor::text,
      'role', 'authenticated',
      'aud', 'authenticated'
    )::text,
    true
  );
  perform pg_catalog.set_config('request.jwt.claim.sub', p_actor::text, true);
  perform pg_catalog.set_config('request.jwt.claim.role', 'authenticated', true);
end;
$$;

-- Seed admin actor
insert into auth.users(
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
values (
  '9a000000-0000-4000-8000-000000000001',
  '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'slh-admin@example.invalid',
  crypt('slh-pass', gen_salt('bf')), pg_catalog.now(),
  '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb,
  pg_catalog.now(), pg_catalog.now()
)
on conflict (id) do nothing;

insert into public.profiles(id, role, name, email, created_at, updated_at)
values (
  '9a000000-0000-4000-8000-000000000001',
  'admin', '구조점검 관리자', 'slh-admin@example.invalid',
  pg_catalog.now(), pg_catalog.now()
)
on conflict (id) do update
set role = excluded.role, name = excluded.name, email = excluded.email;

-- Seed active class to close with an open observation
insert into public.classes(id, name, subject, grade, status, schedule, teacher, room)
values (
  '9a000000-0000-4000-8000-000000000101',
  '구조점검 청강 종강반', '수학', '중3', '수강', '월 17:00-19:00', '김선생', '본관 2강'
);

-- Seed 3 registration tasks:
-- 301: track 401 with open observation on class 101
-- 302: track 402 (수학) & track 403 (영어) sharing one level_test appointment + track 402 has phone consultation + observation
-- 303: track 404 transitioning to registered (must preserve observation independence)
insert into public.ops_tasks(id, type, title, student_name, status, subject)
values
  ('9a000000-0000-4000-8000-000000000301', 'registration', '등록: 청강종강테스트', '청강종강테스트', 'in_progress', '수학'),
  ('9a000000-0000-4000-8000-000000000302', 'registration', '등록: 미등록정리테스트', '미등록정리테스트', 'in_progress', '수학, 영어'),
  ('9a000000-0000-4000-8000-000000000303', 'registration', '등록: 등록청강독립테스트', '등록청강독립테스트', 'in_progress', '수학');

insert into public.ops_registration_details(task_id, inquiry_at, school_grade, parent_phone, common_revision, admission_notice_sent)
values
  ('9a000000-0000-4000-8000-000000000301', pg_catalog.now(), '중3', '010-1234-5678', 1, false),
  ('9a000000-0000-4000-8000-000000000302', pg_catalog.now(), '중3', '010-1234-5679', 1, false),
  ('9a000000-0000-4000-8000-000000000303', pg_catalog.now(), '중3', '010-1234-5680', 1, false);

insert into public.ops_registration_subject_tracks(
  id, task_id, subject, pipeline_status, workflow_status, workflow_revision,
  observation_return_workflow_status,
  director_profile_id, director_assignment_source, director_assigned_at
)
values
  ('9a000000-0000-4000-8000-000000000401', '9a000000-0000-4000-8000-000000000301', '수학', 'consultation_waiting', 'observation_requested', 1, 'consultation_completed', '9a000000-0000-4000-8000-000000000001', 'manual', pg_catalog.now()),
  ('9a000000-0000-4000-8000-000000000402', '9a000000-0000-4000-8000-000000000302', '수학', 'consultation_waiting', 'consultation_requested', 1, null, '9a000000-0000-4000-8000-000000000001', 'manual', pg_catalog.now()),
  ('9a000000-0000-4000-8000-000000000403', '9a000000-0000-4000-8000-000000000302', '영어', 'level_test_scheduled', 'level_test_requested', 1, null, '9a000000-0000-4000-8000-000000000001', 'manual', pg_catalog.now()),
  ('9a000000-0000-4000-8000-000000000404', '9a000000-0000-4000-8000-000000000303', '수학', 'consultation_waiting', 'consultation_completed', 1, null, '9a000000-0000-4000-8000-000000000001', 'manual', pg_catalog.now());

-- Appointments
insert into public.ops_registration_appointments(id, task_id, kind, scheduled_at, place, status)
values
  ('9a000000-0000-4000-8000-000000000501', '9a000000-0000-4000-8000-000000000301', 'observation_class', pg_catalog.now() + interval '2 days', '본관 2강', 'scheduled'),
  ('9a000000-0000-4000-8000-000000000502', '9a000000-0000-4000-8000-000000000302', 'level_test', pg_catalog.now() + interval '2 days', '본관', 'scheduled'),
  ('9a000000-0000-4000-8000-000000000503', '9a000000-0000-4000-8000-000000000302', 'visit_consultation', pg_catalog.now() + interval '3 days', '본관', 'scheduled'),
  ('9a000000-0000-4000-8000-000000000504', '9a000000-0000-4000-8000-000000000303', 'observation_class', pg_catalog.now() + interval '4 days', '본관 2강', 'scheduled');

delete from public.teacher_catalogs where profile_id = '9a000000-0000-4000-8000-000000000001';
insert into public.teacher_catalogs(id, name, subjects, is_visible, sort_order, profile_id, account_email, dashboard_role)
values ('9a000000-0000-4000-8000-000000000011', '구조점검 선생님', array['수학']::text[], true, 9991, '9a000000-0000-4000-8000-000000000001', 'slh-admin@example.invalid', 'admin');

insert into public.classroom_catalogs(id, name, subjects, is_visible, sort_order, campus)
values ('9a000000-0000-4000-8000-000000000012', '본관 2강', array['수학']::text[], true, 9992, '본관');

-- Observations
insert into public.ops_registration_observations(
  id, task_id, track_id, appointment_id, class_id, subject,
  session_authority, legacy_session_key, legacy_session_source_hash,
  session_date, starts_at, ends_at,
  session_schedule_state, source_revision, booking_fact_hash,
  teacher_catalog_id, teacher_profile_id, classroom_catalog_id, campus,
  class_name_snapshot, teacher_name_snapshot, classroom_name_snapshot,
  status, created_by, updated_by
)
values
  (
    '9a000000-0000-4000-8000-000000000601',
    '9a000000-0000-4000-8000-000000000301',
    '9a000000-0000-4000-8000-000000000401',
    '9a000000-0000-4000-8000-000000000501',
    '9a000000-0000-4000-8000-000000000101',
    '수학', 'legacy', 'slh-session-1', 'slh-legacy-hash-1',
    current_date + 2, pg_catalog.now() + interval '2 days', pg_catalog.now() + interval '2 days 2 hours',
    'active', pg_catalog.jsonb_build_object('authority', 'legacy', 'sessionKey', 'slh-session-1', 'contentHash', 'slh-legacy-hash-1'), 'slh-fact-hash-1',
    '9a000000-0000-4000-8000-000000000011', '9a000000-0000-4000-8000-000000000001', '9a000000-0000-4000-8000-000000000012', '본관',
    '구조점검 청강 종강반', '김선생', '본관 2강',
    'scheduled', '9a000000-0000-4000-8000-000000000001', '9a000000-0000-4000-8000-000000000001'
  ),
  (
    '9a000000-0000-4000-8000-000000000604',
    '9a000000-0000-4000-8000-000000000303',
    '9a000000-0000-4000-8000-000000000404',
    '9a000000-0000-4000-8000-000000000504',
    '9a000000-0000-4000-8000-000000000101',
    '수학', 'legacy', 'slh-session-4', 'slh-legacy-hash-4',
    current_date + 4, pg_catalog.now() + interval '4 days', pg_catalog.now() + interval '4 days 2 hours',
    'active', pg_catalog.jsonb_build_object('authority', 'legacy', 'sessionKey', 'slh-session-4', 'contentHash', 'slh-legacy-hash-4'), 'slh-fact-hash-4',
    '9a000000-0000-4000-8000-000000000011', '9a000000-0000-4000-8000-000000000001', '9a000000-0000-4000-8000-000000000012', '본관',
    '구조점검 청강 종강반', '김선생', '본관 2강',
    'scheduled', '9a000000-0000-4000-8000-000000000001', '9a000000-0000-4000-8000-000000000001'
  );

-- Consultations & level tests on task 302 (tracks 402 and 403 share appointment 502)
insert into public.ops_registration_consultations(id, track_id, appointment_id, mode, director_profile_id, status)
values (
  '9a000000-0000-4000-8000-000000000702',
  '9a000000-0000-4000-8000-000000000402',
  '9a000000-0000-4000-8000-000000000503',
  'visit', '9a000000-0000-4000-8000-000000000001', 'scheduled'
);

insert into public.ops_registration_level_tests(id, track_id, appointment_id, attempt_number, status)
values
  ('9a000000-0000-4000-8000-000000000802', '9a000000-0000-4000-8000-000000000402', '9a000000-0000-4000-8000-000000000502', 1, 'scheduled'),
  ('9a000000-0000-4000-8000-000000000803', '9a000000-0000-4000-8000-000000000403', '9a000000-0000-4000-8000-000000000502', 1, 'scheduled');

-- Detach observation 604 to a separate active class so test 2 only closes class 101 with observation 601
insert into public.classes(id, name, subject, grade, status, schedule, teacher, room)
values (
  '9a000000-0000-4000-8000-000000000102',
  '구조점검 활성반', '수학', '중3', '수강', '화 17:00-19:00', '김선생', '본관 2강'
);
update public.ops_registration_observations
set class_id = '9a000000-0000-4000-8000-000000000102'
where id = '9a000000-0000-4000-8000-000000000604';

-- Capture domain event count before close (no-send boundary check)
create temporary table slh_domain_events_before on commit drop as
select count(*) as cnt from dashboard_private.registration_observation_domain_events;

set local role authenticated;
select pg_temp.slh_set_actor('9a000000-0000-4000-8000-000000000001');

-- 2. Closing class 101 auto-cancels open observation 601 and its appointment 501 without external domain events
create temporary table slh_close_result on commit drop as
select public.close_class_atomic_v1(
  '9a000000-0000-4000-8000-000000000101',
  '9a000000-0000-4000-8000-000000000901'
) as payload;

select ok(
  (
    select (payload ->> 'status') = '종강'
      and (payload ->> 'canceledObservationCount')::integer = 1
      and payload -> 'canceledObservationIds' = '["9a000000-0000-4000-8000-000000000601"]'::jsonb
    from slh_close_result
  ),
  'close_class_atomic_v1 returns canceledObservationCount and canceledObservationIds'
);

reset role;
select is(
  (select status from public.ops_registration_observations where id = '9a000000-0000-4000-8000-000000000601'),
  'canceled',
  'open observation on closed class is automatically canceled'
);

select is(
  (select status from public.ops_registration_appointments where id = '9a000000-0000-4000-8000-000000000501'),
  'canceled',
  'orphaned observation appointment on closed class is automatically canceled'
);

select is(
  (select count(*) from dashboard_private.registration_observation_domain_events),
  (select cnt from slh_domain_events_before),
  'automatic class-close observation cleanup does not emit external notification domain events'
);

select is(
  (
    select count(*)
    from public.ops_task_events e
    where e.task_id = '9a000000-0000-4000-8000-000000000301'
      and e.event_type = 'registration_track_event'
      and e.after_value::jsonb ->> 'event_type' = 'registration_observation_canceled_by_class_close'
  ),
  1::bigint,
  'class-close observation cleanup writes registration_observation_canceled_by_class_close audit event'
);

-- 3. Transitioning track 402 to not_registered cancels its consultation, level_test, and sole appointment 503,
--    while PRESERVING shared appointment 502 because track 403 still has active level_test 803.
set local role authenticated;
select pg_temp.slh_set_actor('9a000000-0000-4000-8000-000000000001');

select public.set_registration_workflow_status_v1(
  '9a000000-0000-4000-8000-000000000402',
  'not_registered',
  1,
  'slh-not-registered-402'
) is not null as slh_not_reg_ok;

reset role;
select ok(
  (select status = 'canceled' from public.ops_registration_consultations where id = '9a000000-0000-4000-8000-000000000702')
  and (select status = 'canceled' from public.ops_registration_level_tests where id = '9a000000-0000-4000-8000-000000000802')
  and (select status = 'canceled' from public.ops_registration_appointments where id = '9a000000-0000-4000-8000-000000000503'),
  'not_registered transition cancels track consultation, level_test, and exclusive appointment'
);

select ok(
  (select status = 'scheduled' from public.ops_registration_level_tests where id = '9a000000-0000-4000-8000-000000000803')
  and (select status = 'scheduled' from public.ops_registration_appointments where id = '9a000000-0000-4000-8000-000000000502'),
  'shared appointment remains scheduled while sibling subject track still has active level_test'
);

-- 4. Transitioning sibling track 403 to inquiry_only now cancels level_test 803 AND shared appointment 502
set local role authenticated;
select pg_temp.slh_set_actor('9a000000-0000-4000-8000-000000000001');

select public.set_registration_workflow_status_v1(
  '9a000000-0000-4000-8000-000000000403',
  'inquiry_only',
  1,
  'slh-inquiry-only-403'
) is not null as slh_inq_ok;

reset role;
select ok(
  (select status = 'canceled' from public.ops_registration_level_tests where id = '9a000000-0000-4000-8000-000000000803')
  and (select status = 'canceled' from public.ops_registration_appointments where id = '9a000000-0000-4000-8000-000000000502'),
  'inquiry_only transition on final sibling track cancels remaining level_test and now-orphaned shared appointment'
);

-- 5. Transitioning track 404 to registered preserves observation 604 (observation status independence)
set local role authenticated;
select pg_temp.slh_set_actor('9a000000-0000-4000-8000-000000000001');

select public.set_registration_workflow_status_v1(
  '9a000000-0000-4000-8000-000000000404',
  'registered',
  1,
  'slh-registered-404'
) is not null as slh_reg_ok;

reset role;
select ok(
  (select status = 'scheduled' from public.ops_registration_observations where id = '9a000000-0000-4000-8000-000000000604')
  and (select status = 'scheduled' from public.ops_registration_appointments where id = '9a000000-0000-4000-8000-000000000504'),
  'registered transition preserves independent scheduled observation'
);

select * from finish();

rollback;
