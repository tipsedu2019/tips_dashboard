begin;

set local search_path = extensions, public;
create extension if not exists pgtap with schema extensions;
grant usage on schema extensions to authenticated;
grant execute on all functions in schema extensions to authenticated;
-- Post-153151 contract only. Run the frozen #360 suite before the cutover.
-- An old waiting choice round-trips in the receipt fingerprint, not in a placement.
select plan(85);
set local timezone = 'Asia/Seoul';
set local statement_timeout = '60s';

insert into auth.users(id, instance_id, aud, role, email, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
  email, now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()
from (values
  ('99420000-0000-4000-8000-000000000001'::uuid, 'consultation-progress-admin@example.invalid'),
  ('99420000-0000-4000-8000-000000000002'::uuid, 'consultation-progress-teacher@example.invalid'),
  ('99420000-0000-4000-8000-000000000003'::uuid, 'consultation-progress-staff@example.invalid')
) as fixture(id, email);

insert into public.profiles(id, role, name, email)
values
  ('99420000-0000-4000-8000-000000000001', 'admin', '합성 상담 관리자', 'consultation-progress-admin@example.invalid'),
  ('99420000-0000-4000-8000-000000000002', 'teacher', '합성 상담 선생님', 'consultation-progress-teacher@example.invalid'),
  ('99420000-0000-4000-8000-000000000003', 'staff', '합성 상담 관리선생님', 'consultation-progress-staff@example.invalid')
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
  array['uuid','text','text','text','integer','text','boolean','timestamp with time zone'],
  'one authenticated RPC saves consultation and the selected workflow together');
select ok(
  not has_function_privilege('anon', 'public.save_registration_consultation_progress_v3(uuid,text,text,text,integer,text,boolean,timestamptz)', 'EXECUTE')
    and not has_function_privilege('service_role', 'public.save_registration_consultation_progress_v3(uuid,text,text,text,integer,text,boolean,timestamptz)', 'EXECUTE')
    and has_function_privilege('authenticated', 'public.save_registration_consultation_progress_v3(uuid,text,text,text,integer,text,boolean,timestamptz)', 'EXECUTE'),
  'new wrapper follows the authenticated-only registration grants'
);

create temp table saved_progress_tokens(idempotency_key text primary key, version timestamptz not null);
grant select, insert on saved_progress_tokens to authenticated;
create function pg_temp.consultation_progress_save(p_outcome text, p_note text, p_wait text,
  p_revision integer, p_key text, p_apply boolean default true,
  p_id uuid default '99420000-0000-4000-8000-000000000030',
  p_version timestamptz default null)
returns jsonb language plpgsql as $$
declare
  v_expected timestamptz;
  v_response jsonb;
begin
  v_expected := coalesce(p_version,
    (select version from saved_progress_tokens where idempotency_key = p_key),
    (select consultation.updated_at from public.ops_registration_consultations consultation where id = p_id));
  v_response := public.save_registration_consultation_progress_v3(
    p_id, p_outcome, p_note, p_wait, p_revision, p_key, p_apply, v_expected
  );
  insert into saved_progress_tokens values (p_key, v_expected) on conflict do nothing;
  return v_response;
end;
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
  $$select pg_temp.consultation_progress_save('undecided', 'denied', null, 1, 'progress-teacher', true, '99420000-0000-4000-8000-000000000030', now())$$,
  '42501', 'registration_access_denied', 'teacher cannot mutate consultation progress');
reset role;
select pg_temp.consultation_progress_actor('99420000-0000-4000-8000-000000000001');
set local role authenticated;

select is(pg_temp.consultation_progress_save(null, 'first note', null, 1, 'progress-first-note', false)
  ->> 'status', 'waiting', 'note without a prior outcome does not complete consultation or change progress');
select is((select outcome from public.ops_registration_consultations where id = '99420000-0000-4000-8000-000000000030'),
  null::text, 'a note on the unanswered visit or call leaves outcome null');
select throws_ok(
  $$select pg_temp.consultation_progress_save(null, 'stale note', null, 1, 'progress-stale-note', false,
    '99420000-0000-4000-8000-000000000030',
    (select version from saved_progress_tokens where idempotency_key = 'progress-first-note'))$$,
  '23514', 'registration_consultation_fact_refresh_required', 'two notes at the same workflow revision cannot overwrite each other');
select throws_ok(
  $$select pg_temp.consultation_progress_save('enrollment', 'unsafe note', null, 1, 'progress-wrong-result-note', false)$$,
  '23514', 'registration_consultation_fact_refresh_required', 'note-only RPC cannot select a different outcome or progress');
select throws_ok(
  $$select pg_temp.consultation_progress_save('enrollment', E'  \t\n', null, 1, 'progress-empty-note')$$,
  '22023', 'registration_consultation_result_invalid', 'whitespace does not count as consultation notes');
select is((select workflow_revision from public.ops_registration_subject_tracks
  where id='99420000-0000-4000-8000-000000000020'), 1, 'missing note does not advance progress');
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

select is(pg_temp.consultation_progress_save('waiting', 'interest', null, 2, 'progress-no-wait-kind')
  ->> 'workflow_status', 'consultation_completed', 'waiting subchoice belongs to the next form');
select throws_ok(
  $$select pg_temp.consultation_progress_save('waiting', 'bad kind', 'invalid', 2, 'progress-invalid-wait-kind')$$,
  '22023', 'registration_consultation_result_invalid', 'an invalid waiting subtype is rejected');
select is(pg_temp.consultation_progress_save('waiting', 'wait', 'current_class', 2, 'progress-current')
  ->> 'workflow_status', 'consultation_completed', 'current-class interest alone cannot reserve a place');
select is((select waiting_detail_class_id from public.ops_registration_subject_tracks
  where id = '99420000-0000-4000-8000-000000000020'), null::uuid, 'waiting progress does not invent a class');
select is(pg_temp.consultation_progress_save('waiting', 'opening', 'current_term_opening', 2, 'progress-opening')
  ->> 'workflow_status', 'consultation_completed', 'opening interest alone cannot create a waiting record');
select is(pg_temp.consultation_progress_save('waiting', 'opening', ' NEXT_TERM_OPENING ', 2, 'progress-opening')
  ->> 'workflow_revision', '2', 'historic alias and canonical opening share the same retry fingerprint');
select is(pg_temp.consultation_progress_save('waiting', 'opening', 'next_term_opening', 2, 'progress-opening')
  ->> 'waiting_kind', null::text, 'a replayed opening intent must not report a saved placement');
select is((select workflow_status from public.ops_registration_subject_tracks
  where id = '99420000-0000-4000-8000-000000000020'), 'consultation_completed',
  'replaying an old opening alias leaves the saved stage at consultation completed');
select throws_ok(
  $$select pg_temp.consultation_progress_save('waiting', 'opening', 'current_class', 2, 'progress-opening')$$,
  '22023', 'idempotency_key_reused', 'idempotence includes the waiting subchoice');
select is(pg_temp.consultation_progress_save('not_registered', 'fact only', null, 2, 'progress-declined', false)
  ->> 'workflow_status', 'consultation_completed', 'existing non-registration result remains fact-only');
select is(pg_temp.consultation_progress_save('enrollment', 'choose', null, 2, 'progress-enroll')
  ->> 'workflow_status', 'consultation_completed', 'enrollment interest requires a separate saved class and start session');
select is(pg_temp.consultation_progress_save('enrollment', 'note only', null, 2, 'progress-enroll-note', false)
  ->> 'workflow_revision', '2', 'note-only edit does not increment workflow revision');

select is(pg_temp.consultation_progress_save('observation', 'choose', null, 2, 'progress-observe')
  ->> 'workflow_status', 'consultation_completed', 'observation interest creates no observation stage');
select is((select observation_return_workflow_status from public.ops_registration_subject_tracks
  where id = '99420000-0000-4000-8000-000000000020'), null::text, 'booking-pending never masquerades as a booked observation');
select is((select count(*) from public.ops_registration_subject_tracks
  where id='99420000-0000-4000-8000-000000000020' and waiting_detail_kind is not null),
  0::bigint, 'a consultation intent never persists waiting facts');
-- Compatibility for pending rows written before the fact-driven cutover.
reset role;
update public.ops_registration_subject_tracks set workflow_status='observation_booking_pending', workflow_revision=6
where id='99420000-0000-4000-8000-000000000020';
set local role authenticated;
select is(
  public.set_registration_workflow_status_v1(
    '99420000-0000-4000-8000-000000000020', 'observation_requested', 6, 'progress-direct-booked')
  ->> 'workflowStatus',
  'observation_requested', 'manual setter allows unrestricted transition to observation_requested');
reset role;
update public.ops_registration_subject_tracks
set workflow_status='observation_booking_pending', observation_return_workflow_status=null, workflow_revision=6
where id='99420000-0000-4000-8000-000000000020';
set local role authenticated;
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
select is((select array_agg(request_key::text order by request_key)
  from dashboard_private.ops_registration_mutations
  where task_id = '99420000-0000-4000-8000-000000000010'
    and mutation_type = 'save_consultation_progress_v3'
    and target_fingerprint->>'outcome' = 'waiting'
    and target_fingerprint->>'applyProgress' = 'true'
    and target_fingerprint->>'waitingKind' is null),
  array['progress-no-wait-kind'], 'only the waiting receipt without a subtype needs the new V3 reader');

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
  to_char(current_date + 7, 'YYYY-MM-DD') || ':1', current_date + 7, 'active', '18:00', '20:00',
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
  select public.save_registration_pending_observation_booking_v1(
    '99420000-0000-4000-8000-000000000020',
    '99420000-0000-4000-8000-000000000103', 'normalized',
    '99420000-0000-4000-8000-000000000104', null, p_revision, p_key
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
select throws_ok(
  $$select pg_temp.consultation_progress_save('not_registered', 'unsafe', null, 7, 'progress-decline-booked-conflict')$$,
  '55000', 'registration_observation_transition_requires_action', 'declining does not silently discard an actual observation booking');
select is(pg_temp.consultation_progress_save('observation', 'found booking', null, 7, 'progress-legacy-booked')
  ->> 'workflow_status', 'observation_requested', 'legacy booking may be matched to the observation result without creating another');

select is(public.cancel_registration_observation_v1(
  (select id from public.ops_registration_observations where track_id = '99420000-0000-4000-8000-000000000020'),
  1, 1, 'progress-cancel') -> 'observation' ->> 'status',
  'canceled', 'existing cancellation clears the genuine active booking');
select is((select workflow_revision from public.ops_registration_subject_tracks
  where id='99420000-0000-4000-8000-000000000020'),9,'booking cancellation bumps the current track once');
select throws_ok($$select pg_temp.consultation_progress_save(
  'waiting','stale after cancellation','current_class',8,'progress-stale-post-cancel')$$,
  '23514','registration_workflow_status_refresh_required','a pre-cancellation draft cannot override canceled progress');
select is((select note from public.ops_registration_consultations where id='99420000-0000-4000-8000-000000000030'),
  'found booking','rejected cancellation race leaves consultation data intact');
reset role;
update public.ops_registration_subject_tracks
set workflow_status = 'waiting_next_opening', observation_return_workflow_status = null
where id = '99420000-0000-4000-8000-000000000020';
set local role authenticated;
select is(pg_temp.consultation_progress_save('waiting', 'historic variant', 'current_term_opening', 9, 'progress-legacy-opening')
  ->> 'workflow_status', 'waiting_next_opening', 'unified opening selection preserves the stored historic variant');
reset role;
update public.ops_registration_subject_tracks set workflow_status = 'payment_in_progress'
where id = '99420000-0000-4000-8000-000000000020';
set local role authenticated;
select throws_ok(
  $$select pg_temp.consultation_progress_save('undecided', 'unsafe', null, 9, 'progress-payment-conflict')$$,
  '55000', 'registration_consultation_progress_locked', 'a changed result cannot silently regress existing payment');
select throws_ok(
  $$select pg_temp.consultation_progress_save('not_registered', 'unsafe', null, 9, 'progress-decline-payment-conflict')$$,
  '55000', 'registration_consultation_progress_locked', 'declining does not silently regress a payment-stage case');
select is(pg_temp.consultation_progress_save('waiting', 'correct note', null, 9, 'progress-payment-note', false)
  ->> 'workflow_status', 'payment_in_progress', 'editing an existing note does not regress existing payment');
insert into saved_progress_tokens
select 'token-before-legacy-v2', updated_at from public.ops_registration_consultations
where id = '99420000-0000-4000-8000-000000000030';
select is(public.save_registration_consultation_result_v2(
  '99420000-0000-4000-8000-000000000030', 'undecided', 'legacy', null, null, 9, 'progress-v2-fact')
  ->> 'workflow_status', 'payment_in_progress', 'v2 remains facts-only for older callers');
select throws_ok($$select pg_temp.consultation_progress_save('undecided', 'stale note after legacy write', null, 9,
  'progress-older-legacy-note', false, '99420000-0000-4000-8000-000000000030',
  (select version from saved_progress_tokens where idempotency_key = 'token-before-legacy-v2'))$$,
  '23514','registration_consultation_fact_refresh_required','legacy writer also advances the fact fence in the same transaction');
insert into saved_progress_tokens
select 'receipt-new-note',
  (pg_temp.consultation_progress_save('undecided','fresh note after legacy write',null,9,'progress-fresh-legacy-note',false)
    ->> 'consultation_updated_at')::timestamptz;
select is(
  (select version from saved_progress_tokens where idempotency_key = 'receipt-new-note'),
  (select consultation.updated_at from public.ops_registration_consultations consultation
    where consultation.id = '99420000-0000-4000-8000-000000000030'),
  'receipt returns the exact timestamp token for the newly saved note');
reset role;
-- Shared visit contains two scheduled subjects and one previously canceled
-- subject. Staff can finish each active consultation, in either save sequence.
-- These booked subjects exercise the shared parent lifecycle, not the separate
-- historical repair path. Give only the two scheduled subjects a linked owner.
insert into public.teacher_catalogs(name,subjects,is_visible,profile_id)
select '합성 방문 담당',array['영어팀','수학팀'],true,'99420000-0000-4000-8000-000000000001'::uuid
where not exists (select 1 from public.teacher_catalogs where profile_id='99420000-0000-4000-8000-000000000001');
update public.teacher_catalogs set is_visible=true where profile_id='99420000-0000-4000-8000-000000000001';
set constraints all deferred;
insert into public.ops_tasks(id, title, type, status, priority, requested_by, student_name)
values ('99420000-0000-4000-8000-000000000011', '합성 두 과목 방문', 'registration',
  'requested','normal','99420000-0000-4000-8000-000000000001','합성 두 과목 방문학생');
insert into public.ops_registration_details(task_id)
values ('99420000-0000-4000-8000-000000000011');
insert into public.ops_registration_subject_tracks(
  id, task_id, subject, pipeline_status, workflow_status, workflow_revision, workflow_status_entered_at,
  director_profile_id, director_assignment_source, director_assigned_at
)
select id, '99420000-0000-4000-8000-000000000011', subject,
  'consultation_waiting', 'consultation_requested', 1, now(),
  case when subject in ('영어','수학') then '99420000-0000-4000-8000-000000000001'::uuid end,
  case when subject in ('영어','수학') then 'manual' end,
  case when subject in ('영어','수학') then now() end
from (values
  ('99420000-0000-4000-8000-000000000021'::uuid,'영어'),
  ('99420000-0000-4000-8000-000000000022'::uuid,'수학'),
  ('99420000-0000-4000-8000-000000000023'::uuid,'과학')
) fixture(id, subject);
insert into public.ops_registration_appointments(id, task_id, kind, status, scheduled_at, place)
values ('99420000-0000-4000-8000-000000000050', '99420000-0000-4000-8000-000000000011',
  'visit_consultation','scheduled',date_trunc('minute', now()) + interval '1 day','본관');
insert into public.ops_registration_consultations(id, track_id, appointment_id, mode, status, created_at, updated_at, director_profile_id)
select id, track_id, '99420000-0000-4000-8000-000000000050', 'visit', status,
  now() - interval '1 day', now() - interval '1 day',
  case when status='scheduled' then '99420000-0000-4000-8000-000000000001'::uuid end
from (values
 ('99420000-0000-4000-8000-000000000031'::uuid,'99420000-0000-4000-8000-000000000021'::uuid,'scheduled'),
 ('99420000-0000-4000-8000-000000000032'::uuid,'99420000-0000-4000-8000-000000000022'::uuid,'scheduled'),
 ('99420000-0000-4000-8000-000000000033'::uuid,'99420000-0000-4000-8000-000000000023'::uuid,'canceled')
) fixture(id, track_id, status);
set constraints all immediate;
select pg_temp.consultation_progress_actor('99420000-0000-4000-8000-000000000003');
set local role authenticated;
select is(pg_temp.consultation_progress_save(null,'방문 전 메모',null,1,'progress-first-visit-note',false,
  '99420000-0000-4000-8000-000000000031')->>'status','scheduled',
  'staff note on visit keeps its child and appointment scheduled');
select is(pg_temp.consultation_progress_save('observation','첫 과목 청강',null,1,'progress-visit-first',true,
  '99420000-0000-4000-8000-000000000031')->>'workflow_status','consultation_completed',
  'first visit result completes only its own consultation');
select is((select status from public.ops_registration_appointments where id = '99420000-0000-4000-8000-000000000050'),
  'scheduled','shared appointment remains scheduled while another active subject remains');
select throws_ok($$select pg_temp.consultation_progress_save('undecided','must not reopen',null,1,'progress-visit-canceled',true,
  '99420000-0000-4000-8000-000000000033')$$,
  '23514','registration_consultation_fact_refresh_required','canceled visit subject cannot be completed by outcome save');
-- Set deferred again to validate the same parent/child transaction boundary as COMMIT.
set constraints all deferred;
select is(pg_temp.consultation_progress_save('undecided','두번째 과목 완료',null,1,'progress-visit-last',true,
  '99420000-0000-4000-8000-000000000032')->>'workflow_status','consultation_completed',
  'last visit subject completes in the same transaction');
set constraints all immediate;
select is((select status from public.ops_registration_appointments where id = '99420000-0000-4000-8000-000000000050'),
  'completed','parent is completed with no scheduled children, including when a canceled sibling exists');
select is(pg_temp.consultation_progress_save('undecided','두번째 과목 완료',null,1,'progress-visit-last',true,
  '99420000-0000-4000-8000-000000000032')->>'status','completed','replaying last result does not reopen the parent');
select is((select notification_revision from public.ops_registration_appointments where id = '99420000-0000-4000-8000-000000000050'),
  2,'existing completion advances parent revision once');
reset role;

-- Appointment facts and workflow revisions can change independently. A newly
-- created call invalidates the older outcome even if the workflow did not move.
insert into public.ops_registration_consultations(id, track_id, mode, status, ready_at, ready_source, director_profile_id)
values ('99420000-0000-4000-8000-000000000034', '99420000-0000-4000-8000-000000000022',
  'phone','waiting',now(),'inquiry','99420000-0000-4000-8000-000000000001');
set local role authenticated;
select throws_ok($$select pg_temp.consultation_progress_save('enrollment','old visit',null,2,'progress-superseded-visit',true,
  '99420000-0000-4000-8000-000000000032')$$,
  '23514','registration_consultation_fact_refresh_required','newer phone fact fences an older unchanged visit result');

-- A legacy pending row created before the cutover.
reset role;
update public.ops_registration_subject_tracks set workflow_status='observation_booking_pending'
where id='99420000-0000-4000-8000-000000000021';
set local role authenticated;
-- A complete enrollment form may intentionally move an unbooked observation
-- into enrollment. The same draft without a start session does not do so.
create function pg_temp.consultation_progress_rows(p_complete boolean)
returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object(
    'classId','99420000-0000-4000-8000-000000000103',
    'textbookIds','[]'::jsonb,'sortOrder',0,
    'classStartDate',case when p_complete then current_date + 7 end,
    'classStartSessionKey',case when p_complete then to_char(current_date + 7, 'YYYY-MM-DD') || ':1' end,
    'classStartSession',case when p_complete then '18:00' end,
    'classStartLessonSessionId',case when p_complete then '99420000-0000-4000-8000-000000000104' end
  ));
$$;
create temp table progress_enrollment_result(response jsonb);
grant all on progress_enrollment_result to authenticated;
insert into progress_enrollment_result
select public.save_registration_enrollment_details_guarded_v2(
  '99420000-0000-4000-8000-000000000021', pg_temp.consultation_progress_rows(false), '[]', 2, 'progress-enrollment-draft'
);
select is((select response->>'workflowStatus' from progress_enrollment_result),
  'observation_booking_pending','incomplete enrollment draft does not advance an unbooked observation');
insert into progress_enrollment_result
select public.save_registration_enrollment_details_guarded_v2(
  '99420000-0000-4000-8000-000000000021', pg_temp.consultation_progress_rows(true),
  (select response->'rows' from progress_enrollment_result), 2, 'progress-enrollment-complete'
);
select is((select response->>'workflowRevision' from progress_enrollment_result
  where response->>'workflowStatus' = 'enrollment_requested'), '3',
  'complete enrollment advances a pending observation once to enrollment entry');
select throws_ok($$select public.save_registration_pending_observation_booking_v1(
  '99420000-0000-4000-8000-000000000021','99420000-0000-4000-8000-000000000103','normalized',
  '99420000-0000-4000-8000-000000000104',null,2,'progress-book-left-pending')$$,
  '23514','registration_observation_stale_revision','a booking opened while pending is rejected after leaving that stage');
reset role;
select is((select count(*) from public.ops_registration_observations where task_id = '99420000-0000-4000-8000-000000000011'),
  0::bigint,'stale pending submission did not create an observation');
select is((select count(*) from public.ops_registration_appointments where task_id = '99420000-0000-4000-8000-000000000011'
  and kind = 'observation_class'), 0::bigint,'stale pending submission did not create an appointment');
select is((select count(*) from dashboard_private.registration_observation_mutation_requests
  where request_key = 'progress-book-left-pending'), 0::bigint,'stale pending submission leaves no booking receipt');
select is((select count(*) from dashboard_private.registration_observation_domain_events event
  join public.ops_registration_appointments appointment on appointment.id = event.appointment_id
  where appointment.task_id = '99420000-0000-4000-8000-000000000011'), 0::bigint,
  'stale pending submission leaves no scheduled booking event');

-- Explicit decline is an atomic workflow change; an old fact-only mismatch
-- stays intact on note edits but can be repaired by reselecting the outcome.
set local role authenticated;
select is(pg_temp.consultation_progress_save('not_registered','기존 방식',null,3,'progress-decline-legacy',false,
  '99420000-0000-4000-8000-000000000031')->>'workflow_status','enrollment_requested',
  'legacy fact-only declines remain compatible');
select is(pg_temp.consultation_progress_save('not_registered','메모만 수정',null,3,'progress-decline-note',false,
  '99420000-0000-4000-8000-000000000031')->>'workflow_status','enrollment_requested',
  'editing the note of a previously saved decline never advances the workflow');
select is(pg_temp.consultation_progress_save('not_registered','다시 선택',null,3,'progress-decline-correct',true,
  '99420000-0000-4000-8000-000000000031')->>'workflow_status','not_registered',
  'reselecting an old fact-only decline repairs the workflow in one save');
select is(pg_temp.consultation_progress_save('not_registered','다시 선택',null,3,'progress-decline-correct',true,
  '99420000-0000-4000-8000-000000000031')->>'workflow_revision','4',
  'exact retry returns the one committed workflow revision');
select is((select outcome from public.ops_registration_consultations
  where id='99420000-0000-4000-8000-000000000031'), 'not_registered',
  'the consultation outcome was committed with the progress');
select throws_ok($$select pg_temp.consultation_progress_save('not_registered','오래된 화면',null,3,
  'progress-decline-stale',true,'99420000-0000-4000-8000-000000000031')$$,
  '23514','registration_workflow_status_refresh_required','a stale explicit decline cannot overwrite either result');
select is((select note from public.ops_registration_consultations
  where id='99420000-0000-4000-8000-000000000031'), '다시 선택',
  'stale decline does not overwrite the committed consultation note');
select is(pg_temp.consultation_progress_save('not_registered','새로운 미등록',null,2,'progress-decline-first',true,
  '99420000-0000-4000-8000-000000000034')->>'workflow_status','not_registered',
  'a first-time decline immediately advances the consultation workflow');
select is((select workflow_status from public.ops_registration_subject_tracks
  where id='99420000-0000-4000-8000-000000000021'), 'not_registered',
  'other subject remains in its independently saved stage');
reset role;

select * from finish();
rollback;
