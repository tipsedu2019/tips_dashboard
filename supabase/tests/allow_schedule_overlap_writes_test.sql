begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
set local statement_timeout = '60s';

-- Save-first policy regression test: synthetic fixtures only.
create function pg_temp.ov_id(n integer) returns uuid language sql immutable as $$
  select ('af710000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid
$$;
create function pg_temp.next_kst_monday() returns date language sql stable as $$
  select date_trunc('week', now() at time zone 'Asia/Seoul')::date + 7
$$;

insert into dashboard_private.continuous_class_schedule_runtime(singleton, version)
values (true, 1)
on conflict (singleton) do update set version = excluded.version;

insert into auth.users(id, instance_id, aud, role, email) values
  (pg_temp.ov_id(901), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'overlap-admin@test.invalid'),
  (pg_temp.ov_id(902), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'overlap-teacher@test.invalid');
insert into public.profiles(id, role, name) values
  (pg_temp.ov_id(901), 'admin', 'Overlap Admin'),
  (pg_temp.ov_id(902), 'teacher', 'Overlap Teacher')
on conflict (id) do update set role = excluded.role;

insert into public.teacher_catalogs(id, name, subjects, is_visible, sort_order) values
  (pg_temp.ov_id(101), 'Overlap Teacher A', array['영어', '수학'], true, 901),
  (pg_temp.ov_id(102), 'Overlap Teacher B', array['영어', '수학'], true, 902);
insert into public.classroom_catalogs(id, name, subjects, is_visible, sort_order, campus) values
  (pg_temp.ov_id(201), 'Overlap Room 1', array['영어', '수학'], true, 901, '본관'),
  (pg_temp.ov_id(202), 'Overlap Room 2', array['영어', '수학'], true, 902, '본관');

insert into public.classes(id, name, subject, status, schedule_storage_mode, schedule, teacher, room, schedule_plan) values
  (pg_temp.ov_id(301), 'Prep Overlap', '영어', '개강 준비', 'normalized', '월 19:30-21:30', 'Overlap Teacher A', 'Overlap Room 1', '{}'),
  (pg_temp.ov_id(302), 'Active A', '영어', '수강', 'normalized', '화 10:00-11:00', 'Overlap Teacher A', 'Overlap Room 1', '{}'),
  (pg_temp.ov_id(303), 'Active B', '영어', '수강', 'normalized', '월 09:00-10:00', 'Overlap Teacher A', 'Overlap Room 1', '{}'),
  (pg_temp.ov_id(304), 'Legacy Active', '수학', '수강', 'legacy', '수 14:00-15:00', 'Overlap Teacher A', 'Overlap Room 1', '{}'),
  (pg_temp.ov_id(305), 'Legacy Past Correction', '수학', '수강', 'legacy', '수 16:00-17:00', 'Overlap Teacher A', 'Overlap Room 1',
    jsonb_build_object(
      'sessions', jsonb_build_array(
        jsonb_build_object(
          'id', 'legacy-past-1',
          'date', '2025-01-06',
          'scheduleState', 'exception',
          'startTime', '09:00',
          'endTime', '10:00',
          'teacherCatalogId', pg_temp.ov_id(101),
          'classroomCatalogId', pg_temp.ov_id(201)
        )
      )
    )
  );

select set_config('app.class_schedule_mutation', 'release2-rpc', true);
insert into public.class_schedule_slots(id, class_id, weekday, start_time, end_time, teacher_catalog_id, teacher_name, classroom_catalog_id, classroom_name, sort_order) values
  (pg_temp.ov_id(401), pg_temp.ov_id(301), 1, '19:30', '21:30', pg_temp.ov_id(101), 'Overlap Teacher A', pg_temp.ov_id(201), 'Overlap Room 1', 0),
  (pg_temp.ov_id(402), pg_temp.ov_id(302), 2, '10:00', '11:00', pg_temp.ov_id(101), 'Overlap Teacher A', pg_temp.ov_id(201), 'Overlap Room 1', 0),
  (pg_temp.ov_id(403), pg_temp.ov_id(303), 1, '09:00', '10:00', pg_temp.ov_id(101), 'Overlap Teacher A', pg_temp.ov_id(201), 'Overlap Room 1', 0);
select set_config('app.class_schedule_mutation', '', true);

select set_config('request.jwt.claim.sub', pg_temp.ov_id(901)::text, true);
select set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.ov_id(901), 'role', 'authenticated')::text, true);

-- 1. Overlapping save_class_schedule_defaults_v1 succeeds on both 개강 준비 and 수강 without baseline capture.
create temp table sig_before_defaults as
  select change_sequence from public.timetable_invalidation_signals where id = 'operating';
set local role authenticated;
select lives_ok(
  $$select public.save_class_schedule_defaults_v1(
    pg_temp.ov_id(301), 0,
    jsonb_build_array(jsonb_build_object('id', pg_temp.ov_id(401), 'weekday', 1, 'startTime', '09:00', 'endTime', '10:00',
      'teacherCatalogId', pg_temp.ov_id(101), 'classroomCatalogId', pg_temp.ov_id(201), 'sortOrder', 0)),
    pg_temp.ov_id(601), null
  )$$,
  '1a. preparing class saves exact overlapping teacher/room default without 23P01'
);
select lives_ok(
  $$select public.save_class_schedule_defaults_v1(
    pg_temp.ov_id(302), 0,
    jsonb_build_array(jsonb_build_object('id', pg_temp.ov_id(402), 'weekday', 1, 'startTime', '09:00', 'endTime', '10:00',
      'teacherCatalogId', pg_temp.ov_id(101), 'classroomCatalogId', pg_temp.ov_id(201), 'sortOrder', 0)),
    pg_temp.ov_id(602), null
  )$$,
  '1b. active class saves exact overlapping teacher/room default without 23P01'
);
reset role;
select is(
  (select count(*)::int from dashboard_private.timetable_operating_write_baselines where transaction_id = txid_current()),
  0,
  '1c. overlapping defaults save captures no operating baseline'
);
select ok(
  (select change_sequence from public.timetable_invalidation_signals where id = 'operating')
    > (select change_sequence from sig_before_defaults),
  '1d. overlapping defaults save still bumps timetable_invalidation_signals'
);

-- 2. update_class_operational_v1 (mixed schedule + schedule_plan) and direct DML allow overlap without baseline.
set local role authenticated;
select lives_ok(
  $$select public.update_class_operational_v1(
    pg_temp.ov_id(304),
    jsonb_build_object('schedule', '월 09:00-10:00', 'teacher', 'Overlap Teacher A', 'room', 'Overlap Room 1',
      'schedule_plan', jsonb_build_object('sessions', jsonb_build_array(
        jsonb_build_object('id', 'ov-session-1', 'date', pg_temp.next_kst_monday()::text, 'scheduleState', 'active',
          'startTime', '09:00', 'endTime', '10:00', 'teacherCatalogId', pg_temp.ov_id(101), 'classroomCatalogId', pg_temp.ov_id(201))
      ))),
    pg_temp.ov_id(603),
    (select schedule_plan from public.classes where id = pg_temp.ov_id(304))
  )$$,
  '2a. mixed operational class update allows overlapping schedule and session'
);
reset role;
select is(
  (select count(*)::int from dashboard_private.timetable_operating_write_baselines where transaction_id = txid_current()),
  0,
  '2b. mixed operational update captures no operating baseline'
);

-- 3. Post-save read-only monitoring still sees the saved overlaps.
select ok(
  exists (
    select 1
    from dashboard_private.timetable_effective_date_v1(
      dashboard_private.read_timetable_operating_reference_v1(),
      pg_temp.next_kst_monday()
    ) a
    join dashboard_private.timetable_effective_date_v1(
      dashboard_private.read_timetable_operating_reference_v1(),
      pg_temp.next_kst_monday()
    ) b on dashboard_private.timetable_intersects_v1(a, b)
    where a->>'classId' = pg_temp.ov_id(302)::text
      and b->>'classId' = pg_temp.ov_id(303)::text
  ),
  '3. read-only monitoring still detects saved overlapping classes after save'
);

-- 4. Timetable plan single save, batch save, and transfer allow overlaps; invalid catalog/time still rejected (22023).
set local role authenticated;
select public.mutate_timetable_plan_v1(jsonb_build_object(
  'operation', 'create', 'planId', pg_temp.ov_id(701), 'name', 'Overlap Plan', 'requestKey', 'ov-plan-create'
));
select lives_ok(
  $$select public.mutate_timetable_plan_item_v1(jsonb_build_object(
    'operation', 'save', 'planId', pg_temp.ov_id(701),
    'expectedMetaRevision', 0,
    'expectedShadowFingerprint', public.get_timetable_plan_revision_v1(pg_temp.ov_id(701))->>'shadowFingerprint',
    'expectedItemRevision', null,
    'requestKey', 'ov-plan-item-1',
    'item', jsonb_build_object('id', pg_temp.ov_id(711), 'planId', pg_temp.ov_id(701), 'name', 'Plan Class 1',
      'subject', '영어', 'subjectAreaKey', null, 'grade', '중2', 'capacity', 10, 'tuition', 100,
      'defaultTeacherId', pg_temp.ov_id(101), 'defaultClassroomId', pg_temp.ov_id(201), 'durationMinutes', 60, 'pendingSlots', '[]'::jsonb),
    'slots', jsonb_build_array(
      jsonb_build_object('id', pg_temp.ov_id(721), 'itemId', pg_temp.ov_id(711), 'planId', pg_temp.ov_id(701),
        'weekday', 1, 'startMinute', 540, 'endMinute', 600, 'teacherId', pg_temp.ov_id(101), 'classroomId', pg_temp.ov_id(201), 'sourceSlotId', null),
      jsonb_build_object('id', pg_temp.ov_id(722), 'itemId', pg_temp.ov_id(711), 'planId', pg_temp.ov_id(701),
        'weekday', 1, 'startMinute', 570, 'endMinute', 630, 'teacherId', pg_temp.ov_id(101), 'classroomId', pg_temp.ov_id(201), 'sourceSlotId', null)
    )
  ))$$,
  '4a. plan single save allows overlapping slots for same class/teacher/room'
);
select throws_ok(
  $$select public.mutate_timetable_plan_item_v1(jsonb_build_object(
    'operation', 'save', 'planId', pg_temp.ov_id(701),
    'expectedMetaRevision', 0,
    'expectedShadowFingerprint', public.get_timetable_plan_revision_v1(pg_temp.ov_id(701))->>'shadowFingerprint',
    'expectedItemRevision', 1,
    'requestKey', 'ov-plan-invalid-time',
    'item', jsonb_build_object('id', pg_temp.ov_id(711), 'planId', pg_temp.ov_id(701), 'name', 'Plan Class 1',
      'subject', '영어', 'subjectAreaKey', null, 'grade', '중2', 'capacity', 10, 'tuition', 100,
      'defaultTeacherId', pg_temp.ov_id(101), 'defaultClassroomId', pg_temp.ov_id(201), 'durationMinutes', 60, 'pendingSlots', '[]'::jsonb),
    'slots', jsonb_build_array(
      jsonb_build_object('id', pg_temp.ov_id(721), 'itemId', pg_temp.ov_id(711), 'planId', pg_temp.ov_id(701),
        'weekday', 1, 'startMinute', 600, 'endMinute', 540, 'teacherId', pg_temp.ov_id(101), 'classroomId', pg_temp.ov_id(201), 'sourceSlotId', null)
    )
  ))$$,
  '22023', 'timetable_invalid',
  '4b. invalid time range still rejected with 22023'
);
select is(
  jsonb_array_length(public.preview_timetable_plan_transfer_v1(jsonb_build_object(
    'source', jsonb_build_object('kind', 'plan', 'planId', pg_temp.ov_id(701)),
    'target', jsonb_build_object('kind', 'operational', 'status', '수강'),
    'mode', 'copy',
    'itemIds', jsonb_build_array(pg_temp.ov_id(711)),
    'onConflict', 'reject'
  ))->'blockers'),
  0,
  '4c. operational transfer preview emits zero conflict blockers for overlapping slots'
);
select lives_ok(
  $$select public.commit_timetable_plan_transfer_v1(jsonb_build_object(
    'request', jsonb_build_object(
      'source', jsonb_build_object('kind', 'plan', 'planId', pg_temp.ov_id(701)),
      'target', jsonb_build_object('kind', 'operational', 'status', '수강'),
      'mode', 'copy',
      'itemIds', jsonb_build_array(pg_temp.ov_id(711)),
      'onConflict', 'reject'
    ),
    'previewFingerprint', public.preview_timetable_plan_transfer_v1(jsonb_build_object(
      'source', jsonb_build_object('kind', 'plan', 'planId', pg_temp.ov_id(701)),
      'target', jsonb_build_object('kind', 'operational', 'status', '수강'),
      'mode', 'copy',
      'itemIds', jsonb_build_array(pg_temp.ov_id(711)),
      'onConflict', 'reject'
    ))->>'fingerprint',
    'requestKey', 'ov-transfer-commit'
  ))$$,
  '4d. operational transfer commit succeeds with overlapping slots'
);
reset role;

-- 5. Overlapping makeup rooms are allowed by notification_assert_makeup_room_available_v1 (missing request still P0002).
insert into public.makeup_requests(id, status, subject, approval_group, requester_id, class_id, class_name, request_kind, makeup_slots) values
  (pg_temp.ov_id(801), 'completed', '영어', 'english', pg_temp.ov_id(901), pg_temp.ov_id(302), 'Active A', 'makeup_only',
    jsonb_build_array(jsonb_build_object('startAt', pg_temp.next_kst_monday()::text || 'T09:00:00+09:00', 'endAt', pg_temp.next_kst_monday()::text || 'T10:00:00+09:00', 'classroom', 'Overlap Room 1'))),
  (pg_temp.ov_id(802), 'approval_pending', '영어', 'english', pg_temp.ov_id(901), pg_temp.ov_id(303), 'Active B', 'makeup_only',
    jsonb_build_array(jsonb_build_object('startAt', pg_temp.next_kst_monday()::text || 'T09:00:00+09:00', 'endAt', pg_temp.next_kst_monday()::text || 'T10:00:00+09:00', 'classroom', 'Overlap Room 1')));
select lives_ok(
  $$select dashboard_private.notification_assert_makeup_room_available_v1(pg_temp.ov_id(802))$$,
  '5a. overlapping makeup rooms are allowed'
);
select throws_ok(
  $$select dashboard_private.notification_assert_makeup_room_available_v1(pg_temp.ov_id(899))$$,
  'P0002', 'makeup_request_not_found',
  '5b. missing makeup request still fails with P0002'
);

-- 6. prepare_past_lesson_state_correction_v1 allows overlapping past lesson state correction without 23P01.
select lives_ok(
  $$select dashboard_private.prepare_past_lesson_state_correction_v1(
    pg_temp.ov_id(305),
    jsonb_build_object(
      'kind', 'past_lesson_state_correction',
      'lessonId', 'legacy-past-1',
      'date', '2025-01-06',
      'expectedState', 'exception',
      'state', 'active',
      'reason', 'allow overlap test',
      'window', jsonb_build_object('from', '2025-01-06', 'to', '2025-01-06')
    )
  )$$,
  '6. past lesson state correction preview succeeds without full scan or 23P01'
);

-- 7. Security boundaries remain intact: teacher cannot save defaults (42501); anon cannot read baselines (42501).
select set_config('request.jwt.claim.sub', pg_temp.ov_id(902)::text, true);
select set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.ov_id(902), 'role', 'authenticated')::text, true);
set local role authenticated;
select throws_ok(
  $$select public.save_class_schedule_defaults_v1(pg_temp.ov_id(301), 1, '[]'::jsonb, pg_temp.ov_id(609), null)$$,
  '42501', 'class_schedule_forbidden',
  '7a. teacher role still forbidden from saving defaults'
);
reset role;
set local role anon;
select throws_ok(
  $$select * from dashboard_private.timetable_operating_write_baselines$$,
  '42501', null::text,
  '7b. anon still cannot read timetable_operating_write_baselines'
);
reset role;

select * from finish();
rollback;
