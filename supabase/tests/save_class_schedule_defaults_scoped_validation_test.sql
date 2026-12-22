begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
set local statement_timeout = '60s';

-- Synthetic fixtures only. Test dates anchor to next KST Monday so future checks stay stable.
create function pg_temp.def_id(n integer) returns uuid language sql immutable as $$
  select ('ae610000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid
$$;
create function pg_temp.next_weekday_date(dow_target integer) returns date language sql stable as $$
  -- Next week's Monday (offset 0) .. Sunday (offset 6) in KST
  select date_trunc('week', now() at time zone 'Asia/Seoul')::date + 7 + case when dow_target = 0 then 6 else dow_target - 1 end
$$;

insert into dashboard_private.continuous_class_schedule_runtime(singleton, version)
values (true, 1)
on conflict (singleton) do update set version = excluded.version;

insert into auth.users(id, instance_id, aud, role, email) values
  (pg_temp.def_id(901), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'defaults-scoped-admin@test.invalid'),
  (pg_temp.def_id(902), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'defaults-scoped-teacher@test.invalid');
insert into public.profiles(id, role, name) values
  (pg_temp.def_id(901), 'admin', 'Synthetic Defaults Admin'),
  (pg_temp.def_id(902), 'teacher', 'Synthetic Defaults Teacher')
on conflict (id) do update set role = excluded.role;

insert into public.teacher_catalogs(id, name, subjects, is_visible, sort_order) values
  (pg_temp.def_id(101), 'Scoped Teacher A', array['영어', '수학'], true, 901),
  (pg_temp.def_id(102), 'Scoped Teacher B', array['영어', '수학'], true, 902);
insert into public.classroom_catalogs(id, name, subjects, is_visible, sort_order, campus) values
  (pg_temp.def_id(201), 'Scoped Room 1', array['영어', '수학'], true, 901, '본관'),
  (pg_temp.def_id(202), 'Scoped Room 2', array['영어', '수학'], true, 902, '본관');

-- Preparing normalized class (non-operating), active normalized peer, active normalized target,
-- legacy class with a future dated session on next KST Thursday (dow=4), and legacy class with
-- a large synthetic historical payload to verify the fast path skips baseline capture.
insert into public.classes(id, name, subject, status, schedule_storage_mode, schedule, teacher, room, schedule_plan) values
  (pg_temp.def_id(301), 'Prep Normalized', '영어', '개강 준비', 'normalized', '월 19:30-21:30', 'Scoped Teacher A', 'Scoped Room 1', '{}'),
  (pg_temp.def_id(302), 'Active Target', '영어', '수강', 'normalized', '화 10:00-11:00', 'Scoped Teacher A', 'Scoped Room 1', '{}'),
  (pg_temp.def_id(303), 'Active Peer', '영어', '수강', 'normalized', '월 09:00-10:00', 'Scoped Teacher B', 'Scoped Room 2', '{}'),
  (pg_temp.def_id(304), 'Legacy Future', '수학', '개강 준비', 'legacy', '', '', '',
    jsonb_build_object(
      'sessions', jsonb_build_array(
        jsonb_build_object(
          'id', 'legacy-future-1',
          'date', pg_temp.next_weekday_date(4)::text,
          'scheduleState', 'active',
          'startTime', '15:00',
          'endTime', '16:00',
          'teacherCatalogId', pg_temp.def_id(101),
          'classroomCatalogId', pg_temp.def_id(201)
        )
      )
    )
  ),
  (pg_temp.def_id(305), 'Legacy Historical', '영어', '수강', 'legacy', '일 06:00-07:00', 'Scoped Teacher B', 'Scoped Room 2',
    jsonb_build_object(
      'sessions', (
        select jsonb_agg(jsonb_build_object(
          'id', 'hist-' || i,
          'date', (date '2024-01-01' + i)::text,
          'scheduleState', 'active',
          'startTime', '08:00',
          'endTime', '09:00',
          'teacherCatalogId', pg_temp.def_id(102),
          'classroomCatalogId', pg_temp.def_id(202)
        ))
        from generate_series(1, 200) i
      )
    )
  ),
  (pg_temp.def_id(306), 'Prep Peer Makeup', '영어', '개강 준비', 'normalized', '', '', '', '{}');

select set_config('app.class_schedule_mutation', 'release2-rpc', true);
insert into public.class_schedule_slots(id, class_id, weekday, start_time, end_time, teacher_catalog_id, teacher_name, classroom_catalog_id, classroom_name, sort_order) values
  (pg_temp.def_id(401), pg_temp.def_id(301), 1, '19:30', '21:30', pg_temp.def_id(101), 'Scoped Teacher A', pg_temp.def_id(201), 'Scoped Room 1', 0),
  (pg_temp.def_id(402), pg_temp.def_id(301), 3, '19:30', '21:30', pg_temp.def_id(101), 'Scoped Teacher A', pg_temp.def_id(201), 'Scoped Room 1', 1),
  (pg_temp.def_id(403), pg_temp.def_id(302), 2, '10:00', '11:00', pg_temp.def_id(101), 'Scoped Teacher A', pg_temp.def_id(201), 'Scoped Room 1', 0),
  (pg_temp.def_id(404), pg_temp.def_id(303), 1, '09:00', '10:00', pg_temp.def_id(102), 'Scoped Teacher B', pg_temp.def_id(202), 'Scoped Room 2', 0);

-- Linked session on Prep Normalized slot 402 (to test ON DELETE SET NULL)
-- and future makeup session on Active/Prep Peer for Wednesday (dow=3) 14:00-15:00.
insert into public.class_lesson_sessions(id, class_id, session_key, source_schedule_slot_id, session_date, schedule_state, start_time, end_time, teacher_catalog_id, teacher_name_snapshot, classroom_catalog_id, classroom_name_snapshot, origin) values
  (pg_temp.def_id(501), pg_temp.def_id(301), 'prep-linked-1', pg_temp.def_id(402), pg_temp.next_weekday_date(3), 'active', '19:30', '21:30', pg_temp.def_id(101), 'Scoped Teacher A', pg_temp.def_id(201), 'Scoped Room 1', 'default'),
  (pg_temp.def_id(502), pg_temp.def_id(306), 'future-makeup-wed', null, pg_temp.next_weekday_date(3), 'makeup', '14:00', '15:00', pg_temp.def_id(101), 'Scoped Teacher A', pg_temp.def_id(202), 'Scoped Room 2', 'manual');
select set_config('app.class_schedule_mutation', '', true);

-- Flush setup transaction baseline cleanly before exercising standalone RPCs.
set constraints all immediate;
set constraints all deferred;
delete from dashboard_private.timetable_operating_write_baselines where transaction_id = txid_current();
delete from dashboard_private.timetable_close_validation_proofs where transaction_id = txid_current();

select set_config('request.jwt.claim.sub', pg_temp.def_id(901)::text, true);
select set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.def_id(901), 'role', 'authenticated')::text, true);

-- 1. Non-operating 개강 준비 save succeeds as authenticated admin without creating global baseline.
set local role authenticated;
select lives_ok(
  $$select public.save_class_schedule_defaults_v1(
    pg_temp.def_id(301),
    0,
    jsonb_build_array(
      jsonb_build_object('id', pg_temp.def_id(401), 'weekday', 6, 'startTime', '16:00', 'endTime', '18:00',
        'teacherCatalogId', pg_temp.def_id(101), 'classroomCatalogId', pg_temp.def_id(201), 'sortOrder', 0),
      jsonb_build_object('id', pg_temp.def_id(402), 'weekday', 3, 'startTime', '19:30', 'endTime', '21:30',
        'teacherCatalogId', pg_temp.def_id(101), 'classroomCatalogId', pg_temp.def_id(201), 'sortOrder', 1)
    ),
    pg_temp.def_id(601),
    null
  )$$,
  '1. non-operating preparing class saves defaults on scoped fast path'
);
reset role;
select is(
  (select count(*)::int from dashboard_private.timetable_operating_write_baselines where transaction_id = txid_current()),
  0,
  '1b. non-operating scoped save creates no global baseline'
);
select is(
  (select count(*)::int from dashboard_private.timetable_defaults_write_scopes where transaction_id = txid_current()),
  0,
  '1c. non-operating scoped save cleans up scope row'
);
select is(
  (select weekday::int from public.class_schedule_slots where id = pg_temp.def_id(401)),
  6,
  '1d. updated slot weekday persisted as Saturday'
);

-- 2. Deleting a slot with linked class_lesson_sessions row (ON DELETE SET NULL) succeeds and clears FK.
create temp table signal_before_fk as
  select change_sequence from public.timetable_invalidation_signals where id = 'operating';
set local role authenticated;
select lives_ok(
  $$select public.save_class_schedule_defaults_v1(
    pg_temp.def_id(301),
    1,
    jsonb_build_array(
      jsonb_build_object('id', pg_temp.def_id(401), 'weekday', 6, 'startTime', '16:00', 'endTime', '18:00',
        'teacherCatalogId', pg_temp.def_id(101), 'classroomCatalogId', pg_temp.def_id(201), 'sortOrder', 0)
    ),
    pg_temp.def_id(602),
    null
  )$$,
  '2. deleting a slot linked by class_lesson_sessions succeeds via ON DELETE SET NULL'
);
reset role;
select is(
  (select source_schedule_slot_id from public.class_lesson_sessions where id = pg_temp.def_id(501)),
  null::uuid,
  '2b. ON DELETE SET NULL cleared source_schedule_slot_id'
);
select ok(
  (select change_sequence from public.timetable_invalidation_signals where id = 'operating')
    > (select change_sequence from signal_before_fk),
  '2c. invalidation signal bumped when linked session FK was cleared'
);

-- 3. Active 수강 normalized class weekly collision throws 23P01 with v1 admin diagnostic DETAIL JSON.
set local role authenticated;
do $$
declare
  v_sqlstate text;
  v_msg text;
  v_detail text;
begin
  perform public.save_class_schedule_defaults_v1(
    pg_temp.def_id(302),
    0,
    jsonb_build_array(
      jsonb_build_object('id', pg_temp.def_id(403), 'weekday', 1, 'startTime', '09:30', 'endTime', '10:30',
        'teacherCatalogId', pg_temp.def_id(101), 'classroomCatalogId', pg_temp.def_id(202), 'sortOrder', 0)
    ),
    pg_temp.def_id(603),
    null
  );
  raise exception 'expected timetable_resource_conflict';
exception when exclusion_violation then
  get stacked diagnostics v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT, v_detail = PG_EXCEPTION_DETAIL;
  if v_sqlstate <> '23P01' or v_msg <> 'timetable_resource_conflict' then
    raise;
  end if;
  if v_detail is null or (v_detail::jsonb->>'version') <> '1' or (v_detail::jsonb->>'confirmedCount')::int < 1 then
    raise exception 'unexpected diagnostic detail: %', v_detail;
  end if;
end $$;
reset role;
select pass('3. active weekly room collision raises 23P01 with v1 admin diagnostic DETAIL JSON');

-- 4. Active 수강 normalized class introducing unresolved resources throws 23P01.
set local role authenticated;
select throws_ok(
  $$select public.save_class_schedule_defaults_v1(
    pg_temp.def_id(302),
    0,
    jsonb_build_array(
      jsonb_build_object('id', pg_temp.def_id(403), 'weekday', 2, 'startTime', '10:00', 'endTime', '11:00',
        'teacherCatalogId', null, 'classroomCatalogId', null, 'sortOrder', 0)
    ),
    pg_temp.def_id(604),
    null
  )$$,
  '23P01',
  'timetable_resource_conflict',
  '4. active normalized defaults introducing unresolved resources throws 23P01'
);

-- 5. Active 수강 normalized class colliding with future normalized makeup session throws 23P01.
select throws_ok(
  $$select public.save_class_schedule_defaults_v1(
    pg_temp.def_id(302),
    0,
    jsonb_build_array(
      jsonb_build_object('id', pg_temp.def_id(403), 'weekday', 3, 'startTime', '14:30', 'endTime', '15:30',
        'teacherCatalogId', pg_temp.def_id(101), 'classroomCatalogId', pg_temp.def_id(201), 'sortOrder', 0)
    ),
    pg_temp.def_id(605),
    null
  )$$,
  '23P01',
  'timetable_resource_conflict',
  '5. active normalized defaults colliding with future normalized makeup session throws 23P01'
);

-- 6. Active 수강 normalized class colliding with future legacy session throws 23P01.
select throws_ok(
  $$select public.save_class_schedule_defaults_v1(
    pg_temp.def_id(302),
    0,
    jsonb_build_array(
      jsonb_build_object('id', pg_temp.def_id(403), 'weekday', 4, 'startTime', '15:30', 'endTime', '16:30',
        'teacherCatalogId', pg_temp.def_id(101), 'classroomCatalogId', pg_temp.def_id(202), 'sortOrder', 0)
    ),
    pg_temp.def_id(606),
    null
  )$$,
  '23P01',
  'timetable_resource_conflict',
  '6. active normalized defaults colliding with future legacy session throws 23P01'
);
reset role;

-- 7. Safe active 수강 normalized class save succeeds, bumps invalidation signal, cleans scope.
create temp table signal_before_active as
  select change_sequence from public.timetable_invalidation_signals where id = 'operating';
set local role authenticated;
select lives_ok(
  $$select public.save_class_schedule_defaults_v1(
    pg_temp.def_id(302),
    0,
    jsonb_build_array(
      jsonb_build_object('id', pg_temp.def_id(403), 'weekday', 5, 'startTime', '17:00', 'endTime', '18:00',
        'teacherCatalogId', pg_temp.def_id(101), 'classroomCatalogId', pg_temp.def_id(201), 'sortOrder', 0)
    ),
    pg_temp.def_id(607),
    null
  )$$,
  '7. safe active normalized defaults save succeeds on scoped path'
);
reset role;
select ok(
  (select change_sequence from public.timetable_invalidation_signals where id = 'operating')
    > (select change_sequence from signal_before_active),
  '7b. safe active save bumps timetable_invalidation_signals'
);
select is(
  (select count(*)::int from dashboard_private.timetable_defaults_write_scopes where transaction_id = txid_current()),
  0,
  '7c. safe active save cleans up scope row'
);
select is(
  (select count(*)::int from dashboard_private.timetable_operating_write_baselines where transaction_id = txid_current()),
  0,
  '7d. safe active save creates no global baseline'
);

-- 8. Direct access to scope table and helper function denied for authenticated and anon.
set local role authenticated;
select throws_ok(
  $$select * from dashboard_private.timetable_defaults_write_scopes$$,
  '42501',
  null::text,
  '8a. authenticated cannot read timetable_defaults_write_scopes'
);
select throws_ok(
  $$select dashboard_private.validate_timetable_defaults_weekly_change_v1('{}'::jsonb, '{}'::jsonb)$$,
  '42501',
  null::text,
  '8b. authenticated cannot execute validate_timetable_defaults_weekly_change_v1'
);
reset role;
set local role anon;
select throws_ok(
  $$select * from dashboard_private.timetable_defaults_write_scopes$$,
  '42501',
  null::text,
  '8c. anon cannot read timetable_defaults_write_scopes'
);
select throws_ok(
  $$select dashboard_private.validate_timetable_defaults_weekly_change_v1('{}'::jsonb, '{}'::jsonb)$$,
  '42501',
  null::text,
  '8d. anon cannot execute validate_timetable_defaults_weekly_change_v1'
);
reset role;

-- 9. Compound transaction with existing baseline falls back to strict global validation.
create function pg_temp.compound_with_baseline() returns void language plpgsql as $$
begin
  -- Introduce a conflicting active legacy direct write (creates global baseline)
  update public.classes
  set status = '수강', schedule = '월 09:30-10:30', teacher = 'Scoped Teacher B', room = 'Scoped Room 1'
  where id = pg_temp.def_id(304);
  perform public.save_class_schedule_defaults_v1(
    pg_temp.def_id(301),
    2,
    jsonb_build_array(
      jsonb_build_object('id', pg_temp.def_id(401), 'weekday', 6, 'startTime', '16:00', 'endTime', '18:00',
        'teacherCatalogId', pg_temp.def_id(101), 'classroomCatalogId', pg_temp.def_id(201), 'sortOrder', 0)
    ),
    pg_temp.def_id(609),
    null
  );
end $$;
select throws_ok(
  'select pg_temp.compound_with_baseline()',
  '23P01',
  'timetable_resource_conflict',
  '9. compound transaction with existing baseline falls back to strict global guard'
);

-- 10. Unauthorized write to non-defaults column or another class while scope is active throws 42501.
create function pg_temp.forbidden_status_write_in_scope() returns void language plpgsql as $$
begin
  insert into dashboard_private.timetable_defaults_write_scopes(transaction_id, actor_id, api_role, class_id, request_key)
  values (txid_current(), pg_temp.def_id(901), 'none', pg_temp.def_id(301), pg_temp.def_id(610));
  update public.classes set status = '수강' where id = pg_temp.def_id(301);
end $$;
select throws_ok(
  'select pg_temp.forbidden_status_write_in_scope()',
  '42501',
  'timetable_defaults_write_scope_invalid',
  '10a. updating non-defaults column on target class inside scope throws 42501'
);

create function pg_temp.forbidden_other_class_write_in_scope() returns void language plpgsql as $$
begin
  insert into dashboard_private.timetable_defaults_write_scopes(transaction_id, actor_id, api_role, class_id, request_key)
  values (txid_current(), pg_temp.def_id(901), 'none', pg_temp.def_id(301), pg_temp.def_id(611));
  update public.classes set schedule_revision = schedule_revision + 1 where id = pg_temp.def_id(302);
end $$;
select throws_ok(
  'select pg_temp.forbidden_other_class_write_in_scope()',
  '42501',
  'timetable_defaults_write_scope_invalid',
  '10b. updating another class inside scope throws 42501'
);

create function pg_temp.forbidden_class_insert_in_scope() returns void language plpgsql as $$
begin
  insert into dashboard_private.timetable_defaults_write_scopes(transaction_id, actor_id, api_role, class_id, request_key)
  values (txid_current(), pg_temp.def_id(901), 'none', pg_temp.def_id(301), pg_temp.def_id(612));
  insert into public.classes(id, name, subject, status, schedule_storage_mode, schedule_plan)
  values (pg_temp.def_id(399), 'Forbidden Insert', '영어', '개강 준비', 'normalized', '{}');
end $$;
select throws_ok(
  'select pg_temp.forbidden_class_insert_in_scope()',
  '42501',
  'timetable_defaults_write_scope_invalid',
  '10c. inserting into public.classes inside scope throws 42501 (not 55000)'
);

create function pg_temp.forbidden_other_slot_write_in_scope() returns void language plpgsql as $$
begin
  perform set_config('app.class_schedule_mutation', 'release2-rpc', true);
  insert into dashboard_private.timetable_defaults_write_scopes(transaction_id, actor_id, api_role, class_id, request_key)
  values (txid_current(), pg_temp.def_id(901), 'none', pg_temp.def_id(301), pg_temp.def_id(613));
  update public.class_schedule_slots set weekday = 4 where id = pg_temp.def_id(404);
end $$;
select throws_ok(
  'select pg_temp.forbidden_other_slot_write_in_scope()',
  '42501',
  'timetable_defaults_write_scope_invalid',
  '10d. mutating another class slot inside scope throws 42501'
);

create function pg_temp.forbidden_session_memo_write_in_scope() returns void language plpgsql as $$
begin
  perform set_config('app.class_schedule_mutation', 'release2-rpc', true);
  insert into dashboard_private.timetable_defaults_write_scopes(transaction_id, actor_id, api_role, class_id, request_key)
  values (txid_current(), pg_temp.def_id(901), 'none', pg_temp.def_id(301), pg_temp.def_id(614));
  update public.class_lesson_sessions set memo = 'nope' where id = pg_temp.def_id(501);
end $$;
select throws_ok(
  'select pg_temp.forbidden_session_memo_write_in_scope()',
  '42501',
  'timetable_defaults_write_scope_invalid',
  '10e. mutating non-FK session column inside scope throws 42501'
);

create function pg_temp.forbidden_role_mismatch_in_scope() returns void language plpgsql as $$
begin
  insert into dashboard_private.timetable_defaults_write_scopes(transaction_id, actor_id, api_role, class_id, request_key)
  values (txid_current(), pg_temp.def_id(901), 'authenticated', pg_temp.def_id(301), pg_temp.def_id(615));
  update public.classes set schedule_revision = schedule_revision + 1 where id = pg_temp.def_id(301);
end $$;
select throws_ok(
  'select pg_temp.forbidden_role_mismatch_in_scope()',
  '42501',
  'timetable_defaults_write_scope_invalid',
  '10f. api_role mismatch inside scope throws 42501'
);

-- 11. Invalid calendar date / dateless / scalar legacy sessions still block with 23P01 (exact parity).
savepoint bad_legacy_entry;
insert into public.classes(id, name, subject, status, schedule_storage_mode, schedule_plan)
values (pg_temp.def_id(307), 'Legacy Bad Date', '수학', '개강 준비', 'legacy', '{"sessions":[{"id":"bad-cal","date":"2026-02-30"}]}');
update dashboard_private.timetable_operating_write_baselines
set reference = dashboard_private.read_timetable_operating_reference_v1()
where transaction_id = txid_current();
set constraints all immediate;
set constraints all deferred;
delete from dashboard_private.timetable_operating_write_baselines where transaction_id = txid_current();
delete from dashboard_private.timetable_close_validation_proofs where transaction_id = txid_current();
set local role authenticated;
select throws_ok(
  $$select public.save_class_schedule_defaults_v1(
    pg_temp.def_id(302),
    1,
    jsonb_build_array(
      jsonb_build_object('id', pg_temp.def_id(403), 'weekday', 5, 'startTime', '18:00', 'endTime', '19:00',
        'teacherCatalogId', pg_temp.def_id(101), 'classroomCatalogId', pg_temp.def_id(201), 'sortOrder', 0)
    ),
    pg_temp.def_id(616),
    null
  )$$,
  '23P01',
  'timetable_resource_conflict',
  '11a. invalid calendar date legacy entry blocks operating weekly save with 23P01'
);
reset role;
rollback to savepoint bad_legacy_entry;
release savepoint bad_legacy_entry;

savepoint scalar_legacy_entry;
insert into public.classes(id, name, subject, status, schedule_storage_mode, schedule_plan)
values (pg_temp.def_id(308), 'Legacy Scalar', '수학', '개강 준비', 'legacy', '{"sessions":["corrupt-scalar"]}');
update dashboard_private.timetable_operating_write_baselines
set reference = dashboard_private.read_timetable_operating_reference_v1()
where transaction_id = txid_current();
set constraints all immediate;
set constraints all deferred;
delete from dashboard_private.timetable_operating_write_baselines where transaction_id = txid_current();
delete from dashboard_private.timetable_close_validation_proofs where transaction_id = txid_current();
set local role authenticated;
select throws_ok(
  $$select public.save_class_schedule_defaults_v1(
    pg_temp.def_id(302),
    1,
    jsonb_build_array(
      jsonb_build_object('id', pg_temp.def_id(403), 'weekday', 5, 'startTime', '18:00', 'endTime', '19:00',
        'teacherCatalogId', pg_temp.def_id(101), 'classroomCatalogId', pg_temp.def_id(201), 'sortOrder', 0)
    ),
    pg_temp.def_id(617),
    null
  )$$,
  '23P01',
  'timetable_resource_conflict',
  '11b. scalar legacy entry blocks operating weekly save with 23P01'
);
reset role;
rollback to savepoint scalar_legacy_entry;
release savepoint scalar_legacy_entry;

-- 12. Non-admin (staff) 23P01 suppresses DETAIL JSON.
insert into auth.users(id, instance_id, aud, role, email)
values (pg_temp.def_id(903), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'defaults-scoped-staff@test.invalid');
insert into public.profiles(id, role, name)
values (pg_temp.def_id(903), 'staff', 'Synthetic Defaults Staff')
on conflict (id) do update set role = excluded.role;
select set_config('request.jwt.claim.sub', pg_temp.def_id(903)::text, true);
select set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.def_id(903), 'role', 'authenticated')::text, true);
set local role authenticated;
do $$
declare
  v_sqlstate text;
  v_detail text;
begin
  perform public.save_class_schedule_defaults_v1(
    pg_temp.def_id(302),
    1,
    jsonb_build_array(
      jsonb_build_object('id', pg_temp.def_id(403), 'weekday', 1, 'startTime', '09:30', 'endTime', '10:30',
        'teacherCatalogId', pg_temp.def_id(101), 'classroomCatalogId', pg_temp.def_id(202), 'sortOrder', 0)
    ),
    pg_temp.def_id(618),
    null
  );
  raise exception 'expected timetable_resource_conflict';
exception when exclusion_violation then
  get stacked diagnostics v_sqlstate = RETURNED_SQLSTATE, v_detail = PG_EXCEPTION_DETAIL;
  if v_sqlstate <> '23P01' or coalesce(v_detail, '') <> '' then
    raise exception 'expected suppressed detail for staff, got sqlstate=% detail=%', v_sqlstate, v_detail;
  end if;
end $$;
reset role;
select pass('12. non-admin (staff) 23P01 suppresses diagnostic DETAIL JSON');

select * from finish();
rollback;
