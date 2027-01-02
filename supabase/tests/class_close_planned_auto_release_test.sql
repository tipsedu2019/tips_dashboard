begin;

select plan(17);

-- 1. ACL / helper existence contracts
select ok(
  pg_catalog.to_regprocedure(
    'dashboard_private.cancel_unmaterialized_planned_enrollments_for_track_v1(uuid,text,text)'
  ) is not null
  and not pg_catalog.has_function_privilege(
    'public',
    'dashboard_private.cancel_unmaterialized_planned_enrollments_for_track_v1(uuid,text,text)',
    'EXECUTE'
  )
  and not pg_catalog.has_function_privilege(
    'anon',
    'dashboard_private.cancel_unmaterialized_planned_enrollments_for_track_v1(uuid,text,text)',
    'EXECUTE'
  )
  and not pg_catalog.has_function_privilege(
    'authenticated',
    'dashboard_private.cancel_unmaterialized_planned_enrollments_for_track_v1(uuid,text,text)',
    'EXECUTE'
  )
  and not pg_catalog.has_function_privilege(
    'service_role',
    'dashboard_private.cancel_unmaterialized_planned_enrollments_for_track_v1(uuid,text,text)',
    'EXECUTE'
  ),
  'planned enrollment cleanup helper exists and is private to postgres'
);

-- Seed actor (admin)
insert into auth.users(
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
values (
  '89000000-0000-4000-8000-000000000001',
  '00000000-0000-0000-0000-000000000000',
  'authenticated',
  'authenticated',
  'class-close-auto-release-admin@runtime.invalid',
  crypt('runtime-only-password', gen_salt('bf')),
  pg_catalog.now(),
  '{"provider":"email","providers":["email"]}'::jsonb,
  '{"fixture":"class-close-planned-auto-release"}'::jsonb,
  pg_catalog.now(),
  pg_catalog.now()
);

insert into public.profiles(id, role, name, email, created_at, updated_at)
values (
  '89000000-0000-4000-8000-000000000001',
  'admin',
  '종강자동해제관리자',
  'class-close-auto-release-admin@runtime.invalid',
  pg_catalog.now(),
  pg_catalog.now()
)
on conflict (id) do update
set role = excluded.role,
    name = excluded.name,
    email = excluded.email,
    updated_at = excluded.updated_at;

create or replace function pg_temp.ccar_set_actor(p_actor_id uuid)
returns void
language plpgsql
as $$
begin
  perform pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.jsonb_build_object(
      'sub', p_actor_id::text,
      'role', 'authenticated',
      'email', (select p.email from public.profiles p where p.id = p_actor_id)
    )::text,
    true
  );
  perform pg_catalog.set_config('request.jwt.claim.sub', p_actor_id::text, true);
  perform pg_catalog.set_config('request.jwt.claim.role', 'authenticated', true);
end;
$$;

-- Seed classes
insert into public.classes(
  id, name, class_type, subject, grade, teacher, schedule, room,
  capacity, fee, status, student_ids, waitlist_ids, textbook_ids, lessons,
  schedule_storage_mode, schedule_plan
)
values
  (
    '89000000-0000-4000-8000-000000000101',
    '고1B 공통수학2 테스트반',
    '정규', '수학', '고1', '수학교사', '월 18:00-20:00', '본관 1강',
    12, 100000, '수강', '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb,
    'legacy', '{"sessions":[{"date":"2026-12-28","sessionNumber":1,"scheduleState":"active"}]}'::jsonb
  ),
  (
    '89000000-0000-4000-8000-000000000102',
    '2027년 중1C1 테스트반',
    '정규', '영어', '중1', '영어교사', '화 18:00-20:00', '본관 2강',
    12, 100000, '수강', '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb,
    'legacy', '{"sessions":[{"date":"2026-12-29","sessionNumber":1,"scheduleState":"active"}]}'::jsonb
  ),
  (
    '89000000-0000-4000-8000-000000000103',
    '열린입학배치 테스트반',
    '정규', '영어', '중1', '영어교사', '수 18:00-20:00', '본관 3강',
    12, 100000, '수강', '["89000000-0000-4000-8000-000000000201"]'::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb,
    'legacy', '{"sessions":[{"date":"2026-12-30","sessionNumber":1,"scheduleState":"active"}]}'::jsonb
  ),
  (
    '89000000-0000-4000-8000-000000000104',
    '종료전환 테스트반',
    '정규', '수학', '중1', '수학교사', '목 18:00-20:00', '본관 4강',
    12, 100000, '수강', '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb,
    'legacy', '{"sessions":[{"date":"2026-12-31","sessionNumber":1,"scheduleState":"active"}]}'::jsonb
  );

-- Seed student for open admission batch case
insert into public.students(
  id, name, uid, school, grade, contact, parent_contact, status, class_ids, waitlist_class_ids
)
values (
  '89000000-0000-4000-8000-000000000201',
  '열린배치학생',
  'ccar-open-batch-student',
  '테스트중',
  '중1',
  '01000000201',
  '01000001201',
  '재원',
  '["89000000-0000-4000-8000-000000000103"]'::jsonb,
  '[]'::jsonb
);

-- Seed registration tasks, details, tracks, and enrollments
insert into public.ops_tasks(id, type, title, student_name, status, subject, class_id)
values
  ('89000000-0000-4000-8000-000000000301', 'registration', '등록1', '잔존등록학생', 'done', '수학', '89000000-0000-4000-8000-000000000101'),
  ('89000000-0000-4000-8000-000000000302', 'registration', '등록2', '진행상담학생A', 'in_progress', '영어', '89000000-0000-4000-8000-000000000102'),
  ('89000000-0000-4000-8000-000000000303', 'registration', '등록3', '진행상담학생B', 'in_progress', '영어', '89000000-0000-4000-8000-000000000102'),
  ('89000000-0000-4000-8000-000000000304', 'registration', '등록4', '열린배치학생', 'in_progress', '영어', '89000000-0000-4000-8000-000000000103'),
  ('89000000-0000-4000-8000-000000000305', 'registration', '등록5', '전환학생등록완료', 'in_progress', '수학', '89000000-0000-4000-8000-000000000104'),
  ('89000000-0000-4000-8000-000000000306', 'registration', '등록6', '전환학생미등록', 'in_progress', '수학', '89000000-0000-4000-8000-000000000104'),
  ('89000000-0000-4000-8000-000000000307', 'registration', '등록7', '전환학생단순문의', 'in_progress', '수학', '89000000-0000-4000-8000-000000000104'),
  ('89000000-0000-4000-8000-000000000308', 'registration', '등록8', '비종료전환학생', 'in_progress', '수학', '89000000-0000-4000-8000-000000000104'),
  ('89000000-0000-4000-8000-000000000309', 'registration', '등록9', '상담미등록학생', 'in_progress', '수학', '89000000-0000-4000-8000-000000000104');

insert into public.ops_registration_details(task_id, inquiry_at, school_grade, parent_phone, common_revision, admission_notice_sent)
select
  task.id,
  pg_catalog.now(),
  '중1',
  '010-1111-2222',
  1,
  false
from public.ops_tasks task
where task.id in (
  '89000000-0000-4000-8000-000000000301',
  '89000000-0000-4000-8000-000000000302',
  '89000000-0000-4000-8000-000000000303',
  '89000000-0000-4000-8000-000000000304',
  '89000000-0000-4000-8000-000000000305',
  '89000000-0000-4000-8000-000000000306',
  '89000000-0000-4000-8000-000000000307',
  '89000000-0000-4000-8000-000000000308',
  '89000000-0000-4000-8000-000000000309'
);

insert into public.ops_registration_subject_tracks(
  id, task_id, subject, pipeline_status, workflow_status, workflow_revision,
  director_profile_id, director_assignment_source, director_assigned_at
)
values
  ('89000000-0000-4000-8000-000000000401', '89000000-0000-4000-8000-000000000301', '수학', 'registered', 'registered', 1, '89000000-0000-4000-8000-000000000001', 'manual', pg_catalog.now()),
  ('89000000-0000-4000-8000-000000000402', '89000000-0000-4000-8000-000000000302', '영어', 'enrollment_decided', 'enrollment_requested', 1, '89000000-0000-4000-8000-000000000001', 'manual', pg_catalog.now()),
  ('89000000-0000-4000-8000-000000000403', '89000000-0000-4000-8000-000000000303', '영어', 'consultation_waiting', 'consultation_completed', 1, '89000000-0000-4000-8000-000000000001', 'manual', pg_catalog.now()),
  ('89000000-0000-4000-8000-000000000404', '89000000-0000-4000-8000-000000000304', '영어', 'enrollment_processing', 'payment_in_progress', 1, '89000000-0000-4000-8000-000000000001', 'manual', pg_catalog.now()),
  ('89000000-0000-4000-8000-000000000405', '89000000-0000-4000-8000-000000000305', '수학', 'enrollment_decided', 'enrollment_requested', 1, '89000000-0000-4000-8000-000000000001', 'manual', pg_catalog.now()),
  ('89000000-0000-4000-8000-000000000406', '89000000-0000-4000-8000-000000000306', '수학', 'enrollment_decided', 'enrollment_requested', 1, '89000000-0000-4000-8000-000000000001', 'manual', pg_catalog.now()),
  ('89000000-0000-4000-8000-000000000407', '89000000-0000-4000-8000-000000000307', '수학', 'enrollment_decided', 'enrollment_requested', 1, '89000000-0000-4000-8000-000000000001', 'manual', pg_catalog.now()),
  ('89000000-0000-4000-8000-000000000408', '89000000-0000-4000-8000-000000000308', '수학', 'enrollment_decided', 'enrollment_requested', 1, '89000000-0000-4000-8000-000000000001', 'manual', pg_catalog.now()),
  ('89000000-0000-4000-8000-000000000409', '89000000-0000-4000-8000-000000000309', '수학', 'consultation_waiting', 'consultation_requested', 1, '89000000-0000-4000-8000-000000000001', 'manual', pg_catalog.now());

insert into public.ops_registration_admission_batches(
  id, task_id, revision_number, status
)
values (
  '89000000-0000-4000-8000-000000000504',
  '89000000-0000-4000-8000-000000000304',
  1,
  'draft'
);

select pg_temp.ccar_set_actor('89000000-0000-4000-8000-000000000001');

insert into public.ops_registration_enrollments(
  id, track_id, class_id, admission_batch_id, student_id, status, roster_active, sort_order
)
values
  -- Class 101: leftover planned on registered track
  ('89000000-0000-4000-8000-000000000601', '89000000-0000-4000-8000-000000000401', '89000000-0000-4000-8000-000000000101', null, null, 'planned', false, 0),
  -- Class 102: active enrollment_requested + consultation_completed tracks with planned rows
  ('89000000-0000-4000-8000-000000000602', '89000000-0000-4000-8000-000000000402', '89000000-0000-4000-8000-000000000102', null, null, 'planned', false, 0),
  ('89000000-0000-4000-8000-000000000603', '89000000-0000-4000-8000-000000000403', '89000000-0000-4000-8000-000000000102', null, null, 'planned', false, 0),
  -- Class 103: open admission batch (must stay blocked)
  ('89000000-0000-4000-8000-000000000604', '89000000-0000-4000-8000-000000000404', '89000000-0000-4000-8000-000000000103', '89000000-0000-4000-8000-000000000504', '89000000-0000-4000-8000-000000000201', 'planned', true, 0),
  -- Class 104: planned rows on tracks that will transition workflow_status
  ('89000000-0000-4000-8000-000000000605', '89000000-0000-4000-8000-000000000405', '89000000-0000-4000-8000-000000000104', null, null, 'planned', false, 0),
  ('89000000-0000-4000-8000-000000000606', '89000000-0000-4000-8000-000000000406', '89000000-0000-4000-8000-000000000104', null, null, 'planned', false, 0),
  ('89000000-0000-4000-8000-000000000607', '89000000-0000-4000-8000-000000000407', '89000000-0000-4000-8000-000000000104', null, null, 'planned', false, 0),
  ('89000000-0000-4000-8000-000000000608', '89000000-0000-4000-8000-000000000408', '89000000-0000-4000-8000-000000000104', null, null, 'planned', false, 0),
  ('89000000-0000-4000-8000-000000000609', '89000000-0000-4000-8000-000000000409', '89000000-0000-4000-8000-000000000104', null, null, 'planned', false, 0);

insert into public.ops_registration_consultations(
  id, track_id, mode, director_profile_id, status, ready_at, ready_source
)
values (
  '89000000-0000-4000-8000-000000000809',
  '89000000-0000-4000-8000-000000000409',
  'phone',
  '89000000-0000-4000-8000-000000000001',
  'waiting',
  pg_catalog.now(),
  'inquiry'
);

set local role authenticated;
select pg_temp.ccar_set_actor('89000000-0000-4000-8000-000000000001');

-- 2. Single/bulk gateway close auto-releases leftover planned enrollment on registered track
create temporary table ccar_gateway_close
on commit drop as
select public.update_class_operational_v1(
  '89000000-0000-4000-8000-000000000101',
  '{"status":"종강"}'::jsonb,
  '89000000-0000-4000-8000-000000000701',
  null
) as payload;

select ok(
  (
    select
      (payload -> 'closeResult' ->> 'status') = '종강'
      and (payload -> 'closeResult' ->> 'canceledPlannedCount')::integer = 1
      and payload -> 'closeResult' -> 'canceledPlannedEnrollmentIds'
        = '["89000000-0000-4000-8000-000000000601"]'::jsonb
      and pg_catalog.jsonb_array_length(payload -> 'closeResult' -> 'canceledPlannedEnrollments') = 1
      and (payload -> 'closeResult' -> 'canceledPlannedEnrollments' -> 0 ->> 'enrollmentId')
        = '89000000-0000-4000-8000-000000000601'
      and (payload -> 'closeResult' -> 'canceledPlannedEnrollments' -> 0 ->> 'workflowStatus')
        = 'registered'
    from ccar_gateway_close
  ),
  'update_class_operational_v1 closes class and reports auto-canceled planned enrollment'
);

select is(
  (select status from public.ops_registration_enrollments where id = '89000000-0000-4000-8000-000000000601'),
  'canceled',
  'leftover planned row on registered track is canceled during class close'
);

select is(
  (
    select count(*)
    from public.ops_task_events e
    where e.task_id = '89000000-0000-4000-8000-000000000301'
      and e.event_type = 'registration_track_event'
      and e.after_value::jsonb ->> 'event_type' = 'registration_planned_canceled_by_class_close'
      and e.after_value::jsonb -> 'metadata' ->> 'enrollmentId' = '89000000-0000-4000-8000-000000000601'
  ),
  1::bigint,
  'auto-canceled planned row writes registration_planned_canceled_by_class_close audit event'
);

-- 3. Direct atomic close also auto-releases active (in-progress) planned enrollments
create temporary table ccar_active_close
on commit drop as
select public.close_class_atomic_v1(
  '89000000-0000-4000-8000-000000000102',
  '89000000-0000-4000-8000-000000000702'
) as payload;

select ok(
  (
    select
      payload ->> 'status' = '종강'
      and (payload ->> 'canceledPlannedCount')::integer = 2
      and payload -> 'canceledPlannedEnrollmentIds'
        = '["89000000-0000-4000-8000-000000000602","89000000-0000-4000-8000-000000000603"]'::jsonb
      and pg_catalog.jsonb_array_length(payload -> 'canceledPlannedEnrollments') = 2
    from ccar_active_close
  ),
  'close_class_atomic_v1 prioritizes class close over active planned enrollments and reports them'
);

select ok(
  (
    select pg_catalog.bool_and(status = 'canceled' and not roster_active)
    from public.ops_registration_enrollments
    where id in (
      '89000000-0000-4000-8000-000000000602',
      '89000000-0000-4000-8000-000000000603'
    )
  ),
  'active tracks planned rows are canceled by class close'
);

select ok(
  (
    select workflow_status = 'enrollment_requested'
    from public.ops_registration_subject_tracks
    where id = '89000000-0000-4000-8000-000000000402'
  )
  and (
    select workflow_status = 'consultation_completed'
    from public.ops_registration_subject_tracks
    where id = '89000000-0000-4000-8000-000000000403'
  ),
  'active tracks keep their workflow_status after their planned row is released by class close'
);

-- 4. Idempotent replay returns identical canceledPlanned payload without duplicate events
select is(
  public.close_class_atomic_v1(
    '89000000-0000-4000-8000-000000000102',
    '89000000-0000-4000-8000-000000000702'
  ),
  (select payload from ccar_active_close),
  'replaying close_class_atomic_v1 returns identical canceledPlanned payload'
);

select is(
  (
    select count(*)
    from public.ops_task_events e
    where e.task_id in (
      '89000000-0000-4000-8000-000000000302',
      '89000000-0000-4000-8000-000000000303'
    )
      and e.event_type = 'registration_track_event'
      and e.after_value::jsonb ->> 'event_type' = 'registration_planned_canceled_by_class_close'
  ),
  2::bigint,
  'replaying close_class_atomic_v1 does not duplicate planned-cancel audit events'
);

-- 5. Open admission batch still blocks class close with 23514
select throws_ok(
  $$
    select public.close_class_atomic_v1(
      '89000000-0000-4000-8000-000000000103',
      '89000000-0000-4000-8000-000000000703'
    )
  $$,
  '23514',
  'class_close_open_admission_batch',
  'an open admission batch still blocks class close with SQLSTATE 23514'
);

-- 6. Terminal workflow_status transitions automatically cancel unmaterialized planned rows
select lives_ok(
  $$
    select public.set_registration_workflow_status_v1(
      '89000000-0000-4000-8000-000000000405',
      'registered',
      1,
      'ccar-terminal-registered'
    )
  $$,
  'transitioning track to registered succeeds'
);

select is(
  (select status from public.ops_registration_enrollments where id = '89000000-0000-4000-8000-000000000605'),
  'canceled',
  'transitioning track to registered cancels lingering planned row'
);

select lives_ok(
  $$
    select public.set_registration_workflow_status_v1(
      '89000000-0000-4000-8000-000000000406',
      'not_registered',
      1,
      'ccar-terminal-not-registered'
    )
  $$,
  'transitioning track to not_registered succeeds'
);

select is(
  (select status from public.ops_registration_enrollments where id = '89000000-0000-4000-8000-000000000606'),
  'canceled',
  'transitioning track to not_registered cancels lingering planned row'
);

select lives_ok(
  $$
    select public.set_registration_workflow_status_v1(
      '89000000-0000-4000-8000-000000000407',
      'inquiry_only',
      1,
      'ccar-terminal-inquiry-only'
    )
  $$,
  'transitioning track to inquiry_only succeeds'
);

select ok(
  (select status = 'canceled' from public.ops_registration_enrollments where id = '89000000-0000-4000-8000-000000000607')
  and (
    select count(*) = 1
    from public.ops_task_events e
    where e.task_id = '89000000-0000-4000-8000-000000000307'
      and e.event_type = 'registration_track_event'
      and e.after_value::jsonb ->> 'event_type' = 'registration_planned_canceled_on_terminal_status'
  ),
  'transitioning track to inquiry_only cancels lingering planned row and writes audit event'
);

-- 7. Non-terminal transition preserves planned row, and consultation progress not_registered cancels it
select public.set_registration_workflow_status_v1(
  '89000000-0000-4000-8000-000000000408',
  'waiting_current_class',
  1,
  'ccar-nonterminal-waiting'
) is not null as nonterminal_ok;

select public.save_registration_consultation_progress_v3(
  '89000000-0000-4000-8000-000000000809',
  'not_registered',
  '상담 후 미등록 결정',
  null,
  1,
  'ccar-consult-not-registered',
  true,
  (select updated_at from public.ops_registration_consultations where id = '89000000-0000-4000-8000-000000000809')
) is not null as consult_not_registered_ok;

select ok(
  (
    select status = 'planned'
    from public.ops_registration_enrollments
    where id = '89000000-0000-4000-8000-000000000608'
  )
  and (
    select status = 'canceled'
    from public.ops_registration_enrollments
    where id = '89000000-0000-4000-8000-000000000609'
  ),
  'non-terminal transition preserves planned row while consultation not_registered cancels it'
);

select * from finish();

rollback;
