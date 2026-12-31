begin;
set local search_path = extensions, public;
create extension if not exists pgtap with schema extensions;
grant usage on schema extensions to authenticated;
grant execute on all functions in schema extensions to authenticated;
select plan(31);

select has_column(
  'public', 'ops_registration_subject_tracks', 'workflow_status',
  '과목별 등록 트랙에 수동 진행 상태가 있다'
);
select has_column(
  'public', 'ops_registration_subject_tracks', 'workflow_revision',
  '과목별 등록 트랙에 상태 충돌 방지 리비전이 있다'
);
select has_column(
  'public', 'ops_registration_subject_tracks', 'workflow_status_entered_at',
  '과목별 등록 트랙에 상태 진입 시각이 있다'
);
select has_function(
  'public',
  'set_registration_workflow_status_v1',
  array['uuid', 'text', 'integer', 'text']
);
select function_privs_are(
  'public',
  'set_registration_workflow_status_v1',
  array['uuid', 'text', 'integer', 'text'],
  'authenticated',
  array['EXECUTE']
);
select is_empty($$
  select 1
  from information_schema.routine_privileges
  where routine_schema = 'public'
    and routine_name = 'set_registration_workflow_status_v1'
    and grantee in ('PUBLIC', 'anon')
    and privilege_type = 'EXECUTE'
$$);
select has_column(
  'public', 'ops_registration_subject_track_summaries', 'workflow_status',
  '등록 목록 뷰가 수동 진행 상태를 제공한다'
);
select has_column(
  'public', 'ops_registration_subject_track_summaries', 'workflow_revision',
  '등록 목록 뷰가 상태 리비전을 제공한다'
);
select has_column(
  'public', 'ops_registration_subject_track_summaries', 'workflow_status_entered_at',
  '등록 목록 뷰가 상태 진입 시각을 제공한다'
);

insert into auth.users(id, instance_id, aud, role, email, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
  email, now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()
from (values
  ('99550000-0000-4000-8000-000000000001'::uuid, 'manual-workflow-staff@example.invalid'),
  ('99550000-0000-4000-8000-000000000002'::uuid, 'manual-workflow-teacher@example.invalid')
) as fixture(id, email);

insert into public.profiles(id, role, name, email)
values
  ('99550000-0000-4000-8000-000000000001', 'staff', '합성 상태 관리선생님', 'manual-workflow-staff@example.invalid'),
  ('99550000-0000-4000-8000-000000000002', 'teacher', '합성 상태 교사', 'manual-workflow-teacher@example.invalid')
on conflict (id) do update set role = excluded.role, name = excluded.name, email = excluded.email;

insert into public.ops_tasks(id, title, type, status, priority, requested_by, student_name)
values ('99550000-0000-4000-8000-000000000010', 'QAFIX9955 무제한 상태 변경', 'registration',
  'requested', 'normal', '99550000-0000-4000-8000-000000000001', 'QAFIX9955 학생');
insert into public.ops_registration_details(task_id)
values ('99550000-0000-4000-8000-000000000010');
insert into public.ops_registration_subject_tracks(id, task_id, subject, pipeline_status,
  workflow_status, workflow_revision, workflow_status_entered_at)
values ('99550000-0000-4000-8000-000000000020', '99550000-0000-4000-8000-000000000010',
  '영어', 'not_registered', 'not_registered', 1, now());
insert into public.ops_registration_consultations(id, track_id, mode, status, ready_at, ready_source, outcome, note, completed_at)
values ('99550000-0000-4000-8000-000000000030', '99550000-0000-4000-8000-000000000020',
  'phone', 'completed', now(), 'inquiry', 'not_registered', '실수로 미등록 저장', now());

select set_config('request.jwt.claims', jsonb_build_object(
  'sub', '99550000-0000-4000-8000-000000000001', 'role', 'authenticated',
  'email', 'manual-workflow-staff@example.invalid'
)::text, true);
select set_config('request.jwt.claim.sub', '99550000-0000-4000-8000-000000000001', true);
select set_config('request.jwt.claim.role', 'authenticated', true);

set local role authenticated;
select is(public.set_registration_workflow_status_v1(
  '99550000-0000-4000-8000-000000000020', 'consultation_completed', 1, 'mw-not-reg-to-consult') ->> 'workflowStatus',
  'consultation_completed', 'not_registered can move back to consultation_completed');
select is(public.set_registration_workflow_status_v1(
  '99550000-0000-4000-8000-000000000020', 'registered', 2, 'mw-consult-to-reg') ->> 'workflowStatus',
  'registered', 'consultation_completed can move directly to registered');
select is(public.set_registration_workflow_status_v1(
  '99550000-0000-4000-8000-000000000020', 'consultation_completed', 3, 'mw-reg-to-consult') ->> 'workflowStatus',
  'consultation_completed', 'registered can move back to consultation_completed');
select is(public.set_registration_workflow_status_v1(
  '99550000-0000-4000-8000-000000000020', 'inquiry_only', 4, 'mw-to-inquiry-only') ->> 'workflowStatus',
  'inquiry_only', 'status can move to inquiry_only');
select is(public.set_registration_workflow_status_v1(
  '99550000-0000-4000-8000-000000000020', 'level_test_completed', 5, 'mw-inquiry-only-to-lt-done') ->> 'workflowStatus',
  'level_test_completed', 'inquiry_only can move directly to level_test_completed');
select is(public.set_registration_workflow_status_v1(
  '99550000-0000-4000-8000-000000000020', 'payment_in_progress', 6, 'mw-to-payment') ->> 'workflowStatus',
  'payment_in_progress', 'status can move to payment_in_progress');
select is(public.set_registration_workflow_status_v1(
  '99550000-0000-4000-8000-000000000020', 'consultation_completed', 7, 'mw-payment-to-consult') ->> 'workflowStatus',
  'consultation_completed', 'payment_in_progress can move back to consultation_completed via manual setter');
select is(public.set_registration_workflow_status_v1(
  '99550000-0000-4000-8000-000000000020', 'observation_requested', 8, 'mw-to-obs-req') ->> 'workflowStatus',
  'observation_requested', 'consultation_completed can move to observation_requested without booking');
select is((select observation_return_workflow_status from public.ops_registration_subject_tracks
  where id = '99550000-0000-4000-8000-000000000020'),
  'consultation_completed', 'observation_requested sets valid observation_return_workflow_status');
select is(public.set_registration_workflow_status_v1(
  '99550000-0000-4000-8000-000000000020', 'observation_completed', 9, 'mw-to-obs-done') ->> 'workflowStatus',
  'observation_completed', 'observation_requested can move to observation_completed');
select is((select observation_return_workflow_status from public.ops_registration_subject_tracks
  where id = '99550000-0000-4000-8000-000000000020'),
  'consultation_completed', 'observation_completed keeps observation_return_workflow_status');
select is(public.set_registration_workflow_status_v1(
  '99550000-0000-4000-8000-000000000020', 'not_registered', 10, 'mw-obs-done-to-not-reg') ->> 'workflowStatus',
  'not_registered', 'observation_completed can move to not_registered');
select is((select observation_return_workflow_status from public.ops_registration_subject_tracks
  where id = '99550000-0000-4000-8000-000000000020'),
  null::text, 'leaving observation clears observation_return_workflow_status');

-- Verify consultation progress v3 unlocks not_registered, inquiry_only, and registered
select is(public.save_registration_consultation_progress_v3(
  '99550000-0000-4000-8000-000000000030', 'undecided', '상담 완료로 정정', null, 11, 'mw-cp-not-reg', true,
  (select updated_at from public.ops_registration_consultations where id = '99550000-0000-4000-8000-000000000030')
) ->> 'workflow_status', 'consultation_completed', 'consultation outcome change unlocks not_registered');
reset role;
update public.ops_registration_subject_tracks set workflow_status = 'registered'
where id = '99550000-0000-4000-8000-000000000020';
set local role authenticated;
select is(public.save_registration_consultation_progress_v3(
  '99550000-0000-4000-8000-000000000030', 'waiting', '등록 완료에서 정정', null, 12, 'mw-cp-reg', true,
  (select updated_at from public.ops_registration_consultations where id = '99550000-0000-4000-8000-000000000030')
) ->> 'workflow_status', 'consultation_completed', 'consultation outcome change unlocks registered');
reset role;
update public.ops_registration_subject_tracks set workflow_status = 'inquiry_only'
where id = '99550000-0000-4000-8000-000000000020';
set local role authenticated;
select is(public.save_registration_consultation_progress_v3(
  '99550000-0000-4000-8000-000000000030', 'undecided', '문의만에서 정정', null, 13, 'mw-cp-inquiry-only', true,
  (select updated_at from public.ops_registration_consultations where id = '99550000-0000-4000-8000-000000000030')
) ->> 'workflow_status', 'consultation_completed', 'consultation outcome change unlocks inquiry_only');
reset role;
update public.ops_registration_subject_tracks set workflow_status = 'payment_in_progress'
where id = '99550000-0000-4000-8000-000000000020';
set local role authenticated;
select throws_ok(
  $$select public.save_registration_consultation_progress_v3(
    '99550000-0000-4000-8000-000000000030', 'undecided', '결제 진행 중 차단', null, 14, 'mw-cp-payment-lock', true,
    (select updated_at from public.ops_registration_consultations where id = '99550000-0000-4000-8000-000000000030'))$$,
  '55000', 'registration_consultation_progress_locked', 'payment_in_progress stays protected in consultation outcome save');

select throws_ok(
  $$select public.set_registration_workflow_status_v1(
    '99550000-0000-4000-8000-000000000020', 'inquiry', 13, 'mw-stale-rev')$$,
  '23514', 'registration_workflow_status_refresh_required', 'stale revision still rejected');
select throws_ok(
  $$select public.set_registration_workflow_status_v1(
    '99550000-0000-4000-8000-000000000020', 'observation_feedback_pending', 14, 'mw-retired-target')$$,
  '22023', 'registration_workflow_status_invalid', 'retired internal feedback stage still rejected');
select throws_ok(
  $$select public.set_registration_workflow_status_v1(
    '99550000-0000-4000-8000-000000000020', 'observation_booking_pending', 14, 'mw-retired-booking-target')$$,
  '22023', 'registration_workflow_status_invalid', 'retired internal booking-pending stage still rejected');
select throws_ok(
  $$select public.set_registration_workflow_status_v1(
    '99550000-0000-4000-8000-000000000020', 'inquiry', 14, 'mw-not-reg-to-consult')$$,
  '22023', 'idempotency_key_reused', 'reusing idempotency key with different payload still rejected');

reset role;
select set_config('request.jwt.claims', jsonb_build_object(
  'sub', '99550000-0000-4000-8000-000000000002', 'role', 'authenticated',
  'email', 'manual-workflow-teacher@example.invalid'
)::text, true);
select set_config('request.jwt.claim.sub', '99550000-0000-4000-8000-000000000002', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
set local role authenticated;
select throws_ok(
  $$select public.set_registration_workflow_status_v1(
    '99550000-0000-4000-8000-000000000020', 'inquiry', 14, 'mw-teacher-denied')$$,
  '42501', 'registration_access_denied', 'teachers remain blocked from manual workflow status edits');

select * from finish();
rollback;
