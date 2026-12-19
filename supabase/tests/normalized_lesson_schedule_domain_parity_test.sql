begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
set local statement_timeout = '30s';

create function pg_temp.pid(n integer) returns uuid language sql immutable as $$
  select ('ce200000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid
$$;

insert into dashboard_private.continuous_class_schedule_runtime(singleton, version)
values (true, 1)
on conflict (singleton) do update set version = 1;

insert into auth.users(id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  (pg_temp.pid(1), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'parity-admin@test.invalid', '{}', '{}', now(), now()),
  (pg_temp.pid(2), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'parity-teacher@test.invalid', '{}', '{}', now(), now());

insert into public.profiles(id, role, name, email)
values
  (pg_temp.pid(1), 'admin', 'Synthetic Parity Admin', 'parity-admin@test.invalid'),
  (pg_temp.pid(2), 'teacher', 'Synthetic Parity Teacher', 'parity-teacher@test.invalid')
on conflict (id) do update set role = excluded.role;

insert into public.teacher_catalogs(id, name, subjects, is_visible)
values (pg_temp.pid(101), 'Synthetic Parity Teacher Cat', array['수학'], true);

insert into public.classroom_catalogs(id, name, subjects, is_visible)
values (pg_temp.pid(201), 'Synthetic Parity Room Cat', array['수학'], true);

insert into public.classes(
  id, name, class_type, subject, grade, teacher, schedule, room, capacity, fee, status,
  student_ids, waitlist_ids, textbook_ids, lessons, schedule_plan, schedule_storage_mode, schedule_revision
) values (
  pg_temp.pid(301), 'SYNTHETIC PARITY CLASS', '정규', '수학', '고1', '', '', '', 12, 0, '수강',
  '[]', '[]', '[]', '[]', '{}'::jsonb, 'normalized', 0
);

select set_config('app.class_schedule_mutation', 'release2-rpc', true);
insert into public.class_schedule_slots(
  id, class_id, weekday, start_time, end_time,
  teacher_catalog_id, teacher_name, classroom_catalog_id, classroom_name, sort_order
) values (
  pg_temp.pid(401), pg_temp.pid(301), 1, '18:00', '20:00',
  pg_temp.pid(101), 'Synthetic Parity Teacher Cat', pg_temp.pid(201), 'Synthetic Parity Room Cat', 0
);
select set_config('app.class_schedule_mutation', '', true);

-- ACL assertions
select ok(to_regprocedure('public.save_class_billing_period_v1(uuid,bigint,integer,integer,date,date,uuid,text,text,text)') is null, 'old 10-arg save_class_billing_period_v1 overload removed');
select ok(not has_function_privilege('anon', 'public.save_class_billing_period_v1(uuid,bigint,integer,integer,date,date,uuid,text,text,text,jsonb)', 'execute'), 'anon cannot save billing period');
select ok(not has_function_privilege('service_role', 'public.save_class_billing_period_v1(uuid,bigint,integer,integer,date,date,uuid,text,text,text,jsonb)', 'execute'), 'service_role cannot save billing period');
select ok(has_function_privilege('authenticated', 'public.save_class_billing_period_v1(uuid,bigint,integer,integer,date,date,uuid,text,text,text,jsonb)', 'execute'), 'authenticated can invoke billing period RPC');

select ok(not has_function_privilege('anon', 'public.create_class_lesson_session_v1(uuid,bigint,date,text,time,time,uuid,uuid,text,text,text,uuid,text)', 'execute'), 'anon cannot create manual session');
select ok(not has_function_privilege('service_role', 'public.create_class_lesson_session_v1(uuid,bigint,date,text,time,time,uuid,uuid,text,text,text,uuid,text)', 'execute'), 'service_role cannot create manual session');
select ok(has_function_privilege('authenticated', 'public.create_class_lesson_session_v1(uuid,bigint,date,text,time,time,uuid,uuid,text,text,text,uuid,text)', 'execute'), 'authenticated can invoke manual session RPC');

select ok(to_regprocedure('public.save_class_lesson_makeup_pair_v1(uuid,bigint,date,time,time,uuid,uuid,text,text,text,uuid,text)') is null, 'old 12-arg save_class_lesson_makeup_pair_v1 overload removed');
select ok(not has_function_privilege('anon', 'public.save_class_lesson_makeup_pair_v1(uuid,bigint,date,time,time,uuid,uuid,text,text,text,uuid,text,jsonb)', 'execute'), 'anon cannot save makeup pair');
select ok(not has_function_privilege('service_role', 'public.save_class_lesson_makeup_pair_v1(uuid,bigint,date,time,time,uuid,uuid,text,text,text,uuid,text,jsonb)', 'execute'), 'service_role cannot save makeup pair');
select ok(has_function_privilege('authenticated', 'public.save_class_lesson_makeup_pair_v1(uuid,bigint,date,time,time,uuid,uuid,text,text,text,uuid,text,jsonb)', 'execute'), 'authenticated can invoke makeup pair RPC');

select ok(not has_function_privilege('authenticated', 'dashboard_private.billing_period_owned_month_key_v1(jsonb)', 'execute'), 'billing period key helper stays private');
select ok(not has_function_privilege('authenticated', 'dashboard_private.resolve_class_billing_period_for_date_v1(jsonb,date)', 'execute'), 'billing period resolver helper stays private');

create temp table parity_state(name text primary key, payload jsonb);
grant select, insert on parity_state to authenticated;

create temp table parity_notify_baseline as
select
  (select count(*) from dashboard_private.notification_events) as events,
  (select count(*) from dashboard_private.notification_deliveries) as deliveries;

select set_config('request.jwt.claim.sub', pg_temp.pid(2)::text, true);
select set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.pid(2), 'role', 'authenticated')::text, true);
set local role authenticated;

-- Teacher denied on all 3 new write RPCs (including missing UUID before existence check)
select throws_ok(
  $$select public.save_class_billing_period_v1(pg_temp.pid(301), 0, 2026, 12, '2026-11-30', '2026-12-31', pg_temp.pid(501), '12월', '#4f8e87', null)$$,
  '42501', 'class_schedule_forbidden', 'teacher cannot save billing period'
);
select throws_ok(
  $$select public.create_class_lesson_session_v1(pg_temp.pid(301), 0, '2026-12-03', 'active', '18:00', '20:00', pg_temp.pid(101), pg_temp.pid(201), '', '', '', pg_temp.pid(502), null)$$,
  '42501', 'class_schedule_forbidden', 'teacher cannot create manual session'
);
select throws_ok(
  $$select public.save_class_lesson_makeup_pair_v1(pg_temp.pid(999), 0, '2026-12-05', '18:00', '20:00', pg_temp.pid(101), pg_temp.pid(201), '', '', '', pg_temp.pid(503), null)$$,
  '42501', 'class_schedule_forbidden', 'teacher denied on makeup pair before existence check'
);

-- Switch to admin
select set_config('request.jwt.claim.sub', pg_temp.pid(1)::text, true);
select set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.pid(1), 'role', 'authenticated')::text, true);

-- Validation & stale checks for billing periods
select throws_ok(
  $$select public.save_class_billing_period_v1(pg_temp.pid(999), 0, 2026, 12, '2026-11-30', '2026-12-31', pg_temp.pid(510), null, null, null)$$,
  'P0002', 'class_schedule_not_found', 'missing class rejected'
);
select throws_ok(
  $$select public.save_class_billing_period_v1(pg_temp.pid(301), 99, 2026, 12, '2026-11-30', '2026-12-31', pg_temp.pid(511), null, null, null)$$,
  'P0001', 'class_schedule_stale', 'stale schedule revision rejected'
);
select throws_ok(
  $$select public.save_class_billing_period_v1(pg_temp.pid(301), 0, 2026, 12, '2026-12-31', '2026-12-01', pg_temp.pid(512), null, null, null)$$,
  '22023', 'class_schedule_validation', 'reversed range rejected'
);
select throws_ok(
  $$select public.save_class_billing_period_v1(pg_temp.pid(301), 0, 2026, 12, '2026-10-01', '2026-12-31', pg_temp.pid(513), null, null, null)$$,
  '22023', 'class_schedule_validation', 'range exceeding 62 days rejected'
);
select throws_ok(
  $$select public.save_class_billing_period_v1(pg_temp.pid(301), 0, 2026, 12, '2026-10-31', '2026-12-05', pg_temp.pid(514), null, null, null)$$,
  '22023', 'class_schedule_validation', 'start outside adjacent month window rejected'
);
select throws_ok(
  $$select public.save_class_billing_period_v1(pg_temp.pid(301), 0, 2026, 12, '2026-11-01', '2026-11-30', pg_temp.pid(515), null, null, null)$$,
  '22023', 'class_schedule_validation', 'range wholly in previous month rejected'
);
select throws_ok(
  $$select public.save_class_billing_period_v1(pg_temp.pid(301), 0, 2026, 12, '2027-01-01', '2027-01-15', pg_temp.pid(516), null, null, null)$$,
  '22023', 'class_schedule_validation', 'range wholly in next month rejected'
);

-- 1. Save cross-month December 2026 billing period (2026-11-30 ~ 2026-12-28)
select lives_ok(
  $$insert into parity_state values ('bp-dec', public.save_class_billing_period_v1(pg_temp.pid(301), 0, 2026, 12, '2026-11-30', '2026-12-28', pg_temp.pid(520), '12월', '#4f8e87', null))$$,
  'save cross-month December billing period succeeds'
);
select is(
  public.save_class_billing_period_v1(pg_temp.pid(301), 0, 2026, 12, '2026-11-30', '2026-12-28', pg_temp.pid(520), '12월', '#4f8e87', null),
  (select payload from parity_state where name = 'bp-dec'),
  'billing period save replays idempotently'
);
select throws_ok(
  $$select public.save_class_billing_period_v1(pg_temp.pid(301), 0, 2026, 12, '2026-12-01', '2026-12-31', pg_temp.pid(520), '12월', '#4f8e87', null)$$,
  '22023', 'idempotency_key_reused', 'reusing billing period request key with different dates rejected'
);
select throws_ok(
  $$select public.save_class_billing_period_v1(pg_temp.pid(301), 0, 2026, 11, '2026-11-01', '2026-11-30', pg_temp.pid(521), '11월', '#3182f6', null)$$,
  '22023', 'class_schedule_billing_period_overlap', 'overlapping billing period rejected'
);

-- 2. Generate sessions across 2026-11-30..2026-12-28 (Mondays: 11/30, 12/7, 12/14, 12/21, 12/28 = 5 sessions)
select lives_ok(
  $$select public.generate_class_lesson_sessions_v1(pg_temp.pid(301), 0, '2026-11-30', '2026-12-28', pg_temp.pid(530), null)$$,
  'generate sessions across cross-month period succeeds'
);
select is(
  (select legacy_billing_id from public.class_lesson_sessions where class_id = pg_temp.pid(301) and session_date = '2026-11-30'),
  'period:2026-12',
  'generated 11/30 session is tagged with December billing period'
);
select is(
  (select legacy_billing_color from public.class_lesson_sessions where class_id = pg_temp.pid(301) and session_date = '2026-11-30'),
  '#4f8e87',
  'generated 11/30 session inherits December billing color'
);
select is(
  public.get_class_schedule_month_summary_v1(pg_temp.pid(301), 2026)#>>'{months,11,count}',
  '5',
  'month summary counts cross-month 11/30 inside December (5 total)'
);
select is(
  public.get_class_schedule_month_summary_v1(pg_temp.pid(301), 2026)#>>'{months,10,count}',
  '0',
  'month summary returns 0 for November when 11/30 belongs to December'
);

-- Retagging check: shrink December start to 2026-12-01 -> 11/30 restores to period:2026-11
select lives_ok(
  $$select public.save_class_billing_period_v1(pg_temp.pid(301), 0, 2026, 12, '2026-12-01', '2026-12-28', pg_temp.pid(531), '12월', '#4f8e87', null)$$,
  'shrinking December billing period re-tags outside session'
);
select is(
  (select legacy_billing_id from public.class_lesson_sessions where class_id = pg_temp.pid(301) and session_date = '2026-11-30'),
  'period:2026-11',
  '11/30 session restored to period:2026-11 after leaving December range'
);
select is(
  public.get_class_schedule_month_summary_v1(pg_temp.pid(301), 2026)#>>'{months,11,count}',
  '4',
  'December summary drops from 5 to 4 after shrinking period'
);
select is(
  public.get_class_schedule_month_summary_v1(pg_temp.pid(301), 2026)#>>'{months,10,count}',
  '1',
  'November summary rises from 0 to 1 after shrinking December period'
);

-- 3. Create manual lesson session on empty date (2026-12-03)
select throws_ok(
  $$select public.create_class_lesson_session_v1(pg_temp.pid(301), 99, '2026-12-03', 'active', '18:00', '20:00', pg_temp.pid(101), pg_temp.pid(201), '', '', '', pg_temp.pid(540), null)$$,
  'P0001', 'class_schedule_stale', 'manual create rejects stale schedule revision'
);
select throws_ok(
  $$select public.create_class_lesson_session_v1(pg_temp.pid(301), 0, '2026-12-03', 'active', '18:00', null, pg_temp.pid(101), pg_temp.pid(201), '', '', '', pg_temp.pid(541), null)$$,
  '22023', 'class_schedule_validation', 'manual create rejects unpaired time'
);
select lives_ok(
  $$insert into parity_state values ('manual-1', public.create_class_lesson_session_v1(pg_temp.pid(301), 0, '2026-12-03', 'active', '18:00', '20:00', pg_temp.pid(101), pg_temp.pid(201), 'manual memo', '', 'teacher note', pg_temp.pid(542), null))$$,
  'create manual session on empty date succeeds'
);
select is(
  public.create_class_lesson_session_v1(pg_temp.pid(301), 0, '2026-12-03', 'active', '18:00', '20:00', pg_temp.pid(101), pg_temp.pid(201), 'manual memo', '', 'teacher note', pg_temp.pid(542), null),
  (select payload from parity_state where name = 'manual-1'),
  'manual create replays idempotently'
);
select is(
  (select payload->>'origin' from parity_state where name = 'manual-1'),
  'manual',
  'manual session stores origin = manual'
);
select is(
  (select payload->>'legacy_billing_id' from parity_state where name = 'manual-1'),
  'period:2026-12',
  'manual session picks up active December billing period'
);

-- 4. Atomic exception + linked makeup pair: create, move, unlink, validations
select set_config('request.jwt.claim.sub', pg_temp.pid(2)::text, true);
select set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.pid(2), 'role', 'authenticated')::text, true);
select throws_ok(
  $$select public.save_class_lesson_makeup_pair_v1(((select payload->>'id' from parity_state where name = 'manual-1'))::uuid, 0, '2026-12-05', '18:00', '20:00', pg_temp.pid(101), pg_temp.pid(201), '', '', '', pg_temp.pid(550), null)$$,
  '42501', 'class_schedule_forbidden', 'teacher cannot save makeup pair'
);
select set_config('request.jwt.claim.sub', pg_temp.pid(1)::text, true);
select set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.pid(1), 'role', 'authenticated')::text, true);

select throws_ok(
  $$select public.save_class_lesson_makeup_pair_v1(((select payload->>'id' from parity_state where name = 'manual-1'))::uuid, 0, '2026-12-03', '18:00', '20:00', pg_temp.pid(101), pg_temp.pid(201), '', '', '', pg_temp.pid(551), null)$$,
  '22023', 'class_schedule_validation', 'same-day makeup rejected'
);
select throws_ok(
  $$select public.save_class_lesson_makeup_pair_v1(((select payload->>'id' from parity_state where name = 'manual-1'))::uuid, 99, '2026-12-05', '18:00', '20:00', pg_temp.pid(101), pg_temp.pid(201), '', '', '', pg_temp.pid(552), null)$$,
  'P0001', 'class_schedule_stale', 'makeup pair rejects stale source revision'
);
select throws_ok(
  $$select public.save_class_lesson_makeup_pair_v1(pg_temp.pid(999), 0, '2026-12-05', '18:00', '20:00', pg_temp.pid(101), pg_temp.pid(201), '', '', '', pg_temp.pid(553), null)$$,
  'P0002', 'class_schedule_not_found', 'makeup pair rejects missing source'
);

-- Create pair
select lives_ok(
  $$insert into parity_state values ('pair-1', public.save_class_lesson_makeup_pair_v1(((select payload->>'id' from parity_state where name = 'manual-1'))::uuid, 0, '2026-12-05', '18:00', '20:00', pg_temp.pid(101), pg_temp.pid(201), 'makeup memo', '', '', pg_temp.pid(554), null))$$,
  'create atomic exception + makeup pair succeeds'
);
select is(
  public.save_class_lesson_makeup_pair_v1(((select payload->>'id' from parity_state where name = 'manual-1'))::uuid, 0, '2026-12-05', '18:00', '20:00', pg_temp.pid(101), pg_temp.pid(201), 'makeup memo', '', '', pg_temp.pid(554), null),
  (select payload from parity_state where name = 'pair-1'),
  'makeup pair create replays idempotently'
);
select is(
  (select payload#>>'{sourceSession,schedule_state}' from parity_state where name = 'pair-1'),
  'exception',
  'source session marked exception'
);
select is(
  (select payload#>>'{makeupSession,schedule_state}' from parity_state where name = 'pair-1'),
  'makeup',
  'linked session created with makeup state'
);
select is(
  (select payload#>>'{makeupSession,makeup_of_session_id}' from parity_state where name = 'pair-1'),
  (select payload->>'id' from parity_state where name = 'manual-1'),
  'makeup row links back to source session ID'
);

-- Reject makeup-of-makeup
select throws_ok(
  $$select public.save_class_lesson_makeup_pair_v1(((select payload#>>'{makeupSession,id}' from parity_state where name = 'pair-1'))::uuid, 0, '2026-12-06', '18:00', '20:00', pg_temp.pid(101), pg_temp.pid(201), '', '', '', pg_temp.pid(555), null)$$,
  '22023', 'class_schedule_validation', 'makeup-of-makeup rejected'
);

-- Move existing linked makeup
select lives_ok(
  $$insert into parity_state values ('pair-2', public.save_class_lesson_makeup_pair_v1(((select payload->>'id' from parity_state where name = 'manual-1'))::uuid, 1, '2026-12-06', '19:00', '21:00', pg_temp.pid(101), pg_temp.pid(201), 'moved makeup', '', '', pg_temp.pid(556), null))$$,
  'move existing linked makeup succeeds'
);
select is(
  (select payload#>>'{makeupSession,id}' from parity_state where name = 'pair-2'),
  (select payload#>>'{makeupSession,id}' from parity_state where name = 'pair-1'),
  'moving makeup reuses the same linked row ID'
);
select is(
  (select payload#>>'{makeupSession,session_date}' from parity_state where name = 'pair-2'),
  '2026-12-06',
  'moved makeup updates date'
);

-- Unlink (skip) existing makeup
select lives_ok(
  $$insert into parity_state values ('pair-3', public.save_class_lesson_makeup_pair_v1(((select payload->>'id' from parity_state where name = 'manual-1'))::uuid, 2, null, null, null, null, null, '', '', '', pg_temp.pid(557), null))$$,
  'unlink existing linked makeup marks it skipped'
);
select is(
  (select payload#>>'{makeupSession,schedule_state}' from parity_state where name = 'pair-3'),
  'skipped',
  'unlinked makeup session transitions to skipped'
);

-- Cross-year period ownership: 2027-01 starting 2026-12-30 owns 2026-12-30 in 2027 Jan (not 2026 Dec)
select lives_ok(
  $$select public.save_class_billing_period_v1(pg_temp.pid(301), 0, 2027, 1, '2026-12-30', '2027-01-29', pg_temp.pid(560), '1월', '#5c8f7d', null)$$,
  'save cross-year January 2027 billing period starting 2026-12-30 succeeds'
);
select lives_ok(
  $$select public.create_class_lesson_session_v1(pg_temp.pid(301), 0, '2026-12-30', 'active', '18:00', '20:00', pg_temp.pid(101), pg_temp.pid(201), 'cross-year', '', '', pg_temp.pid(561), null)$$,
  'create session on 2026-12-30 inside 2027-01 billing period succeeds'
);
select is(
  public.get_class_schedule_month_summary_v1(pg_temp.pid(301), 2027)#>>'{months,0,count}',
  '1',
  '2027 January summary includes cross-year 2026-12-30 session'
);
select is(
  public.get_class_schedule_month_summary_v1(pg_temp.pid(301), 2026)#>>'{months,11,count}',
  '4',
  '2026 December summary excludes 2026-12-30 owned by 2027-01 (still 4 active/makeup)'
);

-- 5. Locked server-side occupied-date check in create_class_lesson_session_v1
--    and standalone manual-only generation occupancy guard (PR #414 Codex P2s).
select throws_ok(
  $$select public.create_class_lesson_session_v1(pg_temp.pid(301), 0, '2026-12-07', 'active', '18:00', '20:00', pg_temp.pid(101), pg_temp.pid(201), 'dup default', '', '', pg_temp.pid(570), null)$$,
  '22023', 'class_schedule_date_occupied', 'manual create rejects date occupied by active default session'
);
select throws_ok(
  $$select public.create_class_lesson_session_v1(pg_temp.pid(301), 0, '2026-12-03', 'active', '18:00', '20:00', pg_temp.pid(101), pg_temp.pid(201), 'dup exception', '', '', pg_temp.pid(571), null)$$,
  '22023', 'class_schedule_date_occupied', 'manual create rejects date occupied by exception session'
);
select is(
  (select count(*) from public.class_lesson_sessions where class_id = pg_temp.pid(301) and session_date = '2026-12-07'),
  1::bigint,
  'rejected manual create on active date inserts no extra row'
);
select is(
  (select count(*) from public.class_lesson_sessions where class_id = pg_temp.pid(301) and session_date = '2026-12-03'),
  1::bigint,
  'rejected manual create on exception date inserts no extra row'
);

-- Date holding only a skipped unlinked makeup (2026-12-06) remains creatable and replays idempotently.
select lives_ok(
  $$insert into parity_state values ('manual-skipped-date', public.create_class_lesson_session_v1(pg_temp.pid(301), 0, '2026-12-06', 'active', '18:00', '20:00', pg_temp.pid(101), pg_temp.pid(201), 'reuse skipped date', '', '', pg_temp.pid(572), null))$$,
  'manual create allows date whose only existing row is skipped'
);
select is(
  public.create_class_lesson_session_v1(pg_temp.pid(301), 0, '2026-12-06', 'active', '18:00', '20:00', pg_temp.pid(101), pg_temp.pid(201), 'reuse skipped date', '', '', pg_temp.pid(572), null),
  (select payload from parity_state where name = 'manual-skipped-date'),
  'manual create on formerly skipped date replays idempotently even after date becomes occupied'
);

-- Standalone manual-* session on Monday 2027-01-04 suppresses duplicate generation.
select lives_ok(
  $$select public.create_class_lesson_session_v1(pg_temp.pid(301), 0, '2027-01-04', 'active', '18:00', '20:00', pg_temp.pid(101), pg_temp.pid(201), 'standalone manual monday', '', '', pg_temp.pid(573), null)$$,
  'create standalone manual session on future Monday 2027-01-04'
);
select lives_ok(
  $$select public.generate_class_lesson_sessions_v1(pg_temp.pid(301), 0, '2027-01-04', '2027-01-04', pg_temp.pid(574), null)$$,
  'generation over standalone manual Monday succeeds as safe no-op'
);
select is(
  (select count(*) from public.class_lesson_sessions where class_id = pg_temp.pid(301) and session_date = '2027-01-04'),
  1::bigint,
  'standalone manual-* session prevents duplicate default generation on 2027-01-04'
);

-- Linked makeup placed on Monday 2027-01-11 does NOT suppress regular weekly slot generation.
select lives_ok(
  $$select public.save_class_lesson_makeup_pair_v1(((select payload->>'id' from parity_state where name = 'manual-1'))::uuid, 3, '2027-01-11', '18:00', '20:00', pg_temp.pid(101), pg_temp.pid(201), 'monday linked makeup', '', '', pg_temp.pid(575), null)$$,
  'place linked makeup onto future Monday 2027-01-11'
);
select lives_ok(
  $$select public.generate_class_lesson_sessions_v1(pg_temp.pid(301), 0, '2027-01-11', '2027-01-11', pg_temp.pid(576), null)$$,
  'generation over linked-makeup Monday succeeds'
);
select is(
  (select count(*) from public.class_lesson_sessions where class_id = pg_temp.pid(301) and session_date = '2027-01-11'),
  2::bigint,
  'linked makeup on 2027-01-11 coexists with generated default session (not suppressed)'
);
select is(
  (select count(*) from public.class_lesson_sessions where class_id = pg_temp.pid(301) and session_date = '2027-01-11' and origin = 'default'),
  1::bigint,
  'default weekly session is generated on 2027-01-11 despite linked makeup'
);

-- Atomic per-month CAS on save_class_billing_period_v1 (Codex P2 4987790788).
-- At this point 2026-12 is saved as 2026-12-01..2026-12-28.
select throws_ok(
  $$select public.save_class_billing_period_v1(pg_temp.pid(301), 0, 2026, 12, '2026-12-01', '2026-12-29', pg_temp.pid(580), '12월', '#4f8e87', null, '{"exists":false}'::jsonb)$$,
  'P0001', 'class_schedule_stale', 'billing period CAS rejects exists=false when month is already saved'
);
select throws_ok(
  $$select public.save_class_billing_period_v1(pg_temp.pid(301), 0, 2026, 12, '2026-12-01', '2026-12-29', pg_temp.pid(581), '12월', '#4f8e87', null, '{"exists":true,"startDate":"2026-11-30","endDate":"2026-12-28"}'::jsonb)$$,
  'P0001', 'class_schedule_stale', 'billing period CAS rejects stale expected range'
);
select throws_ok(
  $$select public.save_class_billing_period_v1(pg_temp.pid(301), 0, 2026, 12, '2026-12-01', '2026-12-29', pg_temp.pid(582), '12월', '#4f8e87', null, '{"exists":"yes"}'::jsonb)$$,
  '22023', 'class_schedule_validation', 'billing period CAS rejects malformed expectedPeriod object'
);
select lives_ok(
  $$insert into parity_state values ('bp-dec-cas', public.save_class_billing_period_v1(pg_temp.pid(301), 0, 2026, 12, '2026-12-01', '2026-12-29', pg_temp.pid(583), '12월', '#4f8e87', null, '{"exists":true,"startDate":"2026-12-01","endDate":"2026-12-28"}'::jsonb))$$,
  'billing period CAS accepts matching expected range'
);
select is(
  public.save_class_billing_period_v1(pg_temp.pid(301), 0, 2026, 12, '2026-12-01', '2026-12-29', pg_temp.pid(583), '12월', '#4f8e87', null, '{"exists":true,"startDate":"2026-12-01","endDate":"2026-12-28"}'::jsonb),
  (select payload from parity_state where name = 'bp-dec-cas'),
  'billing period CAS replays idempotently after server period changed'
);
select lives_ok(
  $$select public.save_class_billing_period_v1(pg_temp.pid(301), 0, 2027, 2, '2027-02-01', '2027-02-28', pg_temp.pid(584), '2월', '#3182f6', null, '{"exists":false}'::jsonb)$$,
  'billing period CAS accepts exists=false for unsaved month 2027-02'
);
select throws_ok(
  $$select public.save_class_billing_period_v1(pg_temp.pid(301), 0, 2027, 2, '2027-02-01', '2027-02-27', pg_temp.pid(585), '2월', '#3182f6', null, '{"exists":false}'::jsonb)$$,
  'P0001', 'class_schedule_stale', 'billing period CAS rejects second exists=false write after month was created'
);

-- Linked makeup revision CAS on save_class_lesson_makeup_pair_v1 (Codex P2 4987881505).
-- After line 360 (pid 575), manual-1 has revision = 4 and its linked makeup row has revision = 3.
select throws_ok(
  $$select public.save_class_lesson_makeup_pair_v1(((select payload->>'id' from parity_state where name = 'manual-1'))::uuid, 4, '2027-01-12', '18:00', '20:00', pg_temp.pid(101), pg_temp.pid(201), 'stale makeup rev', '', '', pg_temp.pid(590), null, jsonb_build_object('exists', true, 'id', ((select payload#>>'{makeupSession,id}' from parity_state where name = 'pair-1'))::uuid, 'revision', 0))$$,
  'P0001', 'class_schedule_stale', 'makeup pair CAS rejects stale linked makeup revision'
);
select throws_ok(
  $$select public.save_class_lesson_makeup_pair_v1(((select payload->>'id' from parity_state where name = 'manual-1'))::uuid, 4, '2027-01-12', '18:00', '20:00', pg_temp.pid(101), pg_temp.pid(201), 'expect absent', '', '', pg_temp.pid(591), null, '{"exists":false}'::jsonb)$$,
  'P0001', 'class_schedule_stale', 'makeup pair CAS rejects exists=false when linked row exists'
);
select throws_ok(
  $$select public.save_class_lesson_makeup_pair_v1(((select payload->>'id' from parity_state where name = 'manual-1'))::uuid, 4, '2027-01-12', '18:00', '20:00', pg_temp.pid(101), pg_temp.pid(201), 'malformed cas', '', '', pg_temp.pid(592), null, '{"exists":true,"id":"not-a-uuid","revision":0}'::jsonb)$$,
  '22023', 'class_schedule_validation', 'makeup pair CAS rejects malformed expectedMakeup payload'
);
select lives_ok(
  $$insert into parity_state values ('pair-cas-ok', public.save_class_lesson_makeup_pair_v1(((select payload->>'id' from parity_state where name = 'manual-1'))::uuid, 4, '2027-01-12', '18:00', '20:00', pg_temp.pid(101), pg_temp.pid(201), 'cas moved makeup', '', '', pg_temp.pid(593), null, jsonb_build_object('exists', true, 'id', ((select payload#>>'{makeupSession,id}' from parity_state where name = 'pair-1'))::uuid, 'revision', 3)))$$,
  'makeup pair CAS accepts matching linked makeup id and revision'
);
select is(
  public.save_class_lesson_makeup_pair_v1(((select payload->>'id' from parity_state where name = 'manual-1'))::uuid, 4, '2027-01-12', '18:00', '20:00', pg_temp.pid(101), pg_temp.pid(201), 'cas moved makeup', '', '', pg_temp.pid(593), null, jsonb_build_object('exists', true, 'id', ((select payload#>>'{makeupSession,id}' from parity_state where name = 'pair-1'))::uuid, 'revision', 3)),
  (select payload from parity_state where name = 'pair-cas-ok'),
  'makeup pair CAS replays idempotently after linked makeup revision advances'
);

reset role;
select is(
  (select count(*) from dashboard_private.class_schedule_mutation_receipts where request_key = any(array[pg_temp.pid(570), pg_temp.pid(571), pg_temp.pid(580), pg_temp.pid(581), pg_temp.pid(582), pg_temp.pid(585), pg_temp.pid(590), pg_temp.pid(591), pg_temp.pid(592)])),
  0::bigint,
  'rejected occupied-date creates, stale period CAS, and stale makeup CAS leave no receipt'
);
select is(
  (select count(*) from dashboard_private.class_lesson_input_scopes where transaction_id = txid_current()),
  0::bigint,
  'all operations leave zero dangling input scopes'
);
select is(
  (select count(*) from dashboard_private.notification_events),
  (select events from parity_notify_baseline),
  'no notification events emitted'
);
select is(
  (select count(*) from dashboard_private.notification_deliveries),
  (select deliveries from parity_notify_baseline),
  'no notification deliveries emitted'
);
select lives_ok('set constraints all immediate', 'deferred constraints finalize cleanly');

select * from finish();
rollback;
