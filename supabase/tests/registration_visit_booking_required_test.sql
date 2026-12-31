begin; set local search_path=public,extensions;
select plan(46);
set local timezone = 'America/Los_Angeles';
set local statement_timeout = '60s';

insert into auth.users(id, instance_id, aud, role, email, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
  email, now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()
from (values
  ('99460000-0000-4000-8000-000000000001'::uuid, 'registration-stages-admin@example.invalid'),
  ('99460000-0000-4000-8000-000000000002'::uuid, 'registration-stages-teacher@example.invalid'),
  ('99460000-0000-4000-8000-000000000003'::uuid, 'registration-stages-staff@example.invalid')
) as fixture(id, email);

insert into public.profiles(id, role, name, email)
values
  ('99460000-0000-4000-8000-000000000001', 'admin', '합성 상담 관리자', 'registration-stages-admin@example.invalid'),
  ('99460000-0000-4000-8000-000000000002', 'teacher', '합성 상담 선생님', 'registration-stages-teacher@example.invalid'),
  ('99460000-0000-4000-8000-000000000003', 'staff', '합성 상담 관리선생님', 'registration-stages-staff@example.invalid')
on conflict (id) do update set role = excluded.role, name = excluded.name, email = excluded.email;

insert into public.ops_tasks(id, title, type, status, priority, requested_by, student_name)
values ('99460000-0000-4000-8000-000000000010', '방문 합성 상담 결과', 'registration',
  'requested', 'normal', '99460000-0000-4000-8000-000000000001', '방문 합성 학생');
insert into public.ops_registration_details(task_id)
values ('99460000-0000-4000-8000-000000000010');
insert into public.ops_registration_subject_tracks(id, task_id, subject, pipeline_status,
  workflow_status, workflow_revision, workflow_status_entered_at,waiting_kind,director_profile_id,director_assignment_source,director_assigned_at)
values ('99460000-0000-4000-8000-000000000020', '99460000-0000-4000-8000-000000000010',
  '영어', 'waiting', 'inquiry', 1, now(),'current_class','99460000-0000-4000-8000-000000000001','manual',now());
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

-- A second subject on the same task must remain independent.
insert into public.ops_registration_subject_tracks(id, task_id, subject, pipeline_status,
  workflow_status, workflow_revision, workflow_status_entered_at,waiting_kind)
values ('99460000-0000-4000-8000-000000000021', '99460000-0000-4000-8000-000000000010',
  '수학', 'waiting', 'inquiry', 1, now(),'current_class');

create function pg_temp.visit(
  visit_date text default '2026-12-18', visit_time text default '00:47', venue text default '별관',
  owner_id uuid default '99460000-0000-4000-8000-000000000001', request_key text default 'book',
  rev integer default 1, previous jsonb default null, expected_rev integer default null
) returns jsonb language sql security invoker as $$
  select public.save_registration_visit_application_v1(
    '99460000-0000-4000-8000-000000000020',owner_id,rev,request_key,
    (previous->>'id')::uuid,(previous->>'updated_at')::timestamptz,'99460000-0000-4000-8000-000000000001',
    visit_date,visit_time,venue,(previous->>'appointment_id')::uuid,expected_rev);
$$;

create function pg_temp.write_counts() returns jsonb language sql as $$
  select jsonb_build_array(
    (select count(*) from public.ops_registration_consultations),
    (select count(*) from public.ops_registration_appointments),
    (select count(*) from public.ops_task_events),
    (select count(*) from dashboard_private.ops_registration_mutations));
$$;
create function pg_temp.send_counts() returns jsonb language sql as $$
  select jsonb_build_array(
    (select count(*) from dashboard_private.notification_events),
    (select count(*) from dashboard_private.notification_event_fanout_jobs),
    (select count(*) from dashboard_private.notification_deliveries),
    (select count(*) from public.ops_registration_messages),
    (select count(*) from public.ops_registration_customer_messages),
    (select count(*) from public.ops_task_notification_deliveries),
    (select count(*) from dashboard_private.chat_delivery_outbox));
$$;
create temporary table before_visit as select pg_temp.write_counts() writes, pg_temp.send_counts() sends;
select ok(not has_function_privilege('anon',
  'public.save_registration_visit_application_v1(uuid,uuid,integer,text,uuid,timestamptz,uuid,text,text,text,uuid,integer)', 'execute'),
  'anonymous access stays closed');
select ok(not has_function_privilege('service_role',
  'dashboard_private.save_registration_consultation_application_v2_impl(uuid,text,uuid,integer,text,uuid,timestamptz,uuid,boolean,text,text,text,uuid,integer)', 'execute'),
  'no direct service role execution');
select pg_temp.consultation_progress_actor('99460000-0000-4000-8000-000000000002');
set local role authenticated;
select throws_ok($$select pg_temp.visit()$$,'42501','registration_access_denied','a teacher cannot book through the new endpoint');
reset role;
select pg_temp.consultation_progress_actor('99460000-0000-4000-8000-000000000003');
set local role authenticated;
select throws_ok($$insert into ops_registration_consultations default values$$,'42501',null,'no direct consultation insert');
select throws_ok($$update ops_registration_appointments set place='본관'$$,'42501',null,'no direct appointment update');
select throws_ok($$update ops_registration_subject_tracks set workflow_status='consultation_requested'$$,'42501',null,'no direct promotion');
select throws_ok($$select public.set_registration_workflow_status_v1(
  '99460000-0000-4000-8000-000000000020','observation_feedback_pending',1,'direct-stage')$$,
  '22023','registration_workflow_status_invalid','retired internal observation stage remains rejected');
select throws_ok($$select public.save_registration_consultation_application_v1(
  '99460000-0000-4000-8000-000000000020','visit','99460000-0000-4000-8000-000000000001',1,
  'empty-visit',null,null,'99460000-0000-4000-8000-000000000001')$$,
  '22023','registration_visit_appointment_required','legacy visit admission cannot bypass the booking');
select throws_ok($$select dashboard_private.save_registration_consultation_application_v1_impl(
  '99460000-0000-4000-8000-000000000020','visit','99460000-0000-4000-8000-000000000001',1,
  'empty-visit',null,null,'99460000-0000-4000-8000-000000000001',false)$$,
  '22023','registration_visit_appointment_required','old private signature also fails closed');
select throws_ok($$select pg_temp.visit(visit_date=>null)$$,'22023','registration_visit_appointment_required','date is required');
select throws_ok($$select pg_temp.visit(visit_time=>null)$$,'22023','registration_visit_appointment_required','no inferred midnight');
select throws_ok($$select pg_temp.visit(visit_date=>'2026-02-29')$$,'22023','registration_visit_appointment_required','reject imaginary calendar date');
select throws_ok($$select pg_temp.visit(visit_time=>'24:00')$$,'22023','registration_visit_appointment_required','reject rollover');
select throws_ok($$select pg_temp.visit(visit_time=>'00:4')$$,'22023','registration_visit_appointment_required','reject partial minute');
select throws_ok($$select pg_temp.visit(venue=>' ')$$,'22023','registration_visit_appointment_required','reject blank venue');
select throws_ok($$select pg_temp.visit(venue=>'강의실')$$,'22023','registration_visit_appointment_required','reject arbitrary new venue');
select throws_ok($$select pg_temp.visit(owner_id=>null)$$,'22023','registration_consultation_application_invalid','owner required');
select throws_ok($$select pg_temp.visit(owner_id=>'99460000-0000-4000-8000-000000000003')$$,
  '23514','registration_director_not_allowed','unlinked owner rejected');
select throws_ok($$select pg_temp.visit(rev=>2)$$,'23514','registration_workflow_status_refresh_required','stale revision refused');
select throws_ok($$select public.save_registration_appointment_details_v1(null,'99460000-0000-4000-8000-000000000010',
  'visit_consultation','2026-12-18 00:47+09','별관',array['99460000-0000-4000-8000-000000000021'::uuid],null,'writer-owner')$$,
  '23514','registration_director_not_allowed','separate booking writer requires a linked director');
select throws_ok($$select public.save_registration_appointment_details_v1(null,'99460000-0000-4000-8000-000000000010',
  'visit_consultation','2026-12-18 00:47+09','임의 장소',array['99460000-0000-4000-8000-000000000020'::uuid],null,'writer-place')$$,
  '22023','registration_visit_appointment_required','separate booking writer rejects new free-text location');
reset role;

-- Force a failure *inside* the nested appointment write, after the consultation and stage update.
create function pg_temp.stop_booking() returns trigger language plpgsql as $$
begin
  if new.kind='visit_consultation' then raise exception 'synthetic_booking_failure' using errcode='23514'; end if;
  return new;
end;
$$;
create trigger isolated_booking_failure before insert on public.ops_registration_appointments
  for each row execute function pg_temp.stop_booking();
set local role authenticated;
select throws_ok($$select pg_temp.visit()$$,'23514','synthetic_booking_failure','nested failure reaches caller');
reset role;
drop trigger isolated_booking_failure on public.ops_registration_appointments;
select is(pg_temp.write_counts(),(select writes from before_visit),'invalid and interrupted saves leave no rows, events or receipts');
select is((select workflow_status||':'||workflow_revision from public.ops_registration_subject_tracks
  where id='99460000-0000-4000-8000-000000000020'),'inquiry:1','prior workflow survives');

set local role authenticated;
create temporary table visit_reply as select pg_temp.visit() saved;
select is(pg_temp.visit(), (select saved from visit_reply), 'exact retry replays the combined response');
select throws_ok($$select pg_temp.visit(visit_time=>'00:48')$$,'22023','idempotency_key_reused','time is part of the receipt');
select throws_ok($$select pg_temp.visit(venue=>'본관')$$,'22023','idempotency_key_reused','venue is part of the receipt');
select throws_ok($$select pg_temp.visit(rev=>2,request_key=>'lost-parent')$$,
  '23514','registration_consultation_fact_refresh_required','stale consultation refused');
select throws_ok($$select pg_temp.visit(rev=>2,request_key=>'stale',previous=>(select saved from visit_reply),expected_rev=>2)$$,
  '23514','registration_appointment_revision_conflict','stale appointment refused');
select throws_ok($$select pg_temp.visit(rev=>2,request_key=>'wrong-venue',previous=>(select saved from visit_reply),expected_rev=>1,venue=>'본관')$$,
  '23514','registration_appointment_revision_conflict','owner save cannot change a parent booking');
select is((select pg_temp.visit(rev=>2,request_key=>'edit',previous=>saved,expected_rev=>1)->>'appointment_id' from visit_reply),
  (select saved->>'appointment_id' from visit_reply),'owner-only resave retains the existing appointment');
reset role;
set constraints all immediate;
set constraints all deferred;
select is((select count(*) from public.ops_registration_appointments
  where task_id='99460000-0000-4000-8000-000000000010'),1::bigint,'one booking after retry and owner edit');
select ok(exists (
  select 1 from public.ops_registration_subject_tracks t
  join public.ops_registration_consultations c on c.track_id=t.id and c.director_profile_id=t.director_profile_id
  join public.ops_registration_appointments a on a.task_id=t.task_id and a.id=c.appointment_id
  cross join visit_reply r
  where t.id='99460000-0000-4000-8000-000000000020' and t.workflow_status='consultation_requested' and t.workflow_revision=2
    and c.mode='visit' and c.status='scheduled' and a.kind='visit_consultation' and a.status='scheduled'
    and a.place='별관' and a.scheduled_at='2026-12-17 15:47:00+00' and a.notification_revision=1
    and r.saved->>'id'=c.id::text and r.saved->>'appointment_id'=a.id::text
    and r.saved->>'place'=a.place and (r.saved->>'scheduled_at')::timestamptz=a.scheduled_at
    and (r.saved->>'notification_revision')::int=1
), 'Seoul 00:47, venue, linked owner, workflow and reply read back together in a non-Seoul session');
select is((select workflow_status from public.ops_registration_subject_tracks
  where id='99460000-0000-4000-8000-000000000021'),'inquiry','parallel subject untouched');

select pg_temp.consultation_progress_actor('99460000-0000-4000-8000-000000000001');
set local role authenticated;
create temporary table phone_reply as select public.save_registration_consultation_application_v1(
  '99460000-0000-4000-8000-000000000021','phone','99460000-0000-4000-8000-000000000001',1,
  'phone',null,null,null) saved;
select ok((select saved->>'mode'='phone' and saved->>'status'='waiting' and saved->>'appointment_id' is null
  and saved->>'workflow_status'='consultation_requested' from phone_reply),'phone + director only, no appointment');
select is((select public.save_registration_visit_application_v1(
  '99460000-0000-4000-8000-000000000021','99460000-0000-4000-8000-000000000001',2,'switch',
  (saved->>'id')::uuid,(saved->>'updated_at')::timestamptz,'99460000-0000-4000-8000-000000000001',
  '2028-02-29','00:00','본관',null,null)->>'id' from phone_reply),
  (select saved->>'id' from phone_reply),'admin switches phone to a booked visit in place');
reset role;
set constraints all immediate;
select ok(exists (select 1 from public.ops_registration_appointments a
  join public.ops_registration_consultations c on c.appointment_id=a.id
  where c.track_id='99460000-0000-4000-8000-000000000021' and a.place='본관'
    and a.scheduled_at='2028-02-28 15:00:00+00' and c.status='scheduled'),'explicit midnight at 본관');
set constraints all deferred;

-- Simulate an already saved import with seconds: owner and location edits must not truncate it.
update public.ops_registration_appointments
set scheduled_at='2026-12-18 00:47:29.123456+09'
where id=(select (saved->>'appointment_id')::uuid from visit_reply);
set local role authenticated;
create temporary table imported_precision as
select to_jsonb(c) consultation, a.notification_revision, a.id, t.workflow_revision
from ops_registration_consultations c
join ops_registration_appointments a on a.id=c.appointment_id
join ops_registration_subject_tracks t on t.id=c.track_id
where c.track_id='99460000-0000-4000-8000-000000000020';
select is((select pg_temp.visit(rev=>workflow_revision,request_key=>'owner-legacy-time',
        previous=>consultation,expected_rev=>notification_revision)->>'appointment_id' from imported_precision),
  (select id::text from imported_precision),'owner-only change keeps an imported visit with seconds');
select ok((select public.save_registration_appointment_details_v1(id,
    '99460000-0000-4000-8000-000000000010','visit_consultation','2026-12-18 00:47:29.123456+09','본관',
    array['99460000-0000-4000-8000-000000000020'::uuid], notification_revision,'legacy-venue-edit') is not null
  from imported_precision),'existing exact instant can be kept while changing the venue');
reset role;
select ok(exists(select 1 from public.ops_registration_appointments a join imported_precision p on p.id=a.id
  where a.scheduled_at='2026-12-18 00:47:29.123456+09' and a.place='본관'),
  'existing seconds and microseconds still match after the venue edit');

-- Pre-change waiting visit with a retained note. Both result writers must leave it open.
insert into public.ops_tasks(id, title, type, status, priority, requested_by, student_name)
values ('99460000-0000-4000-8000-000000000011','기존 합성 방문','registration',
  'requested','normal','99460000-0000-4000-8000-000000000001','합성 학생');
insert into public.ops_registration_details(task_id) values ('99460000-0000-4000-8000-000000000011');
insert into public.ops_registration_subject_tracks(id, task_id, subject, pipeline_status,
  workflow_status, workflow_revision, workflow_status_entered_at,waiting_kind,director_profile_id,director_assignment_source,director_assigned_at)
values ('99460000-0000-4000-8000-000000000022','99460000-0000-4000-8000-000000000011',
  '영어','waiting','consultation_requested',1,now(),'current_class','99460000-0000-4000-8000-000000000001','manual',now());
insert into public.ops_registration_consultations(id,track_id,mode,status,director_profile_id,note)
values ('99460000-0000-4000-8000-000000000030','99460000-0000-4000-8000-000000000022',
  'visit','waiting','99460000-0000-4000-8000-000000000001','기존 합성 메모');
set local role authenticated;
select throws_ok($$select public.save_registration_consultation_progress_v3(
  '99460000-0000-4000-8000-000000000030','undecided','test',null,1,'progress',true,
  (select updated_at from ops_registration_consultations where id='99460000-0000-4000-8000-000000000030'))$$,
  '23514','registration_visit_appointment_required','cannot complete an unbooked visit');
select throws_ok($$select public.save_registration_consultation_result_v2(
  '99460000-0000-4000-8000-000000000030','enrollment','test',null,null,1,'v2')$$,
  '23514','registration_visit_appointment_required','older result endpoint cannot complete an unbooked visit');
select is((select public.save_registration_visit_application_v1(
  track_id,director_profile_id,1,'repair',id,updated_at,director_profile_id,'2027-01-20','23:59','별관',null,null)->>'id'
  from ops_registration_consultations where id='99460000-0000-4000-8000-000000000030'),
  '99460000-0000-4000-8000-000000000030','repair reuses the historical waiting row');
reset role;
select ok(exists (
  select 1 from public.ops_registration_subject_tracks t
  join public.ops_registration_consultations c on c.track_id=t.id
  join public.ops_registration_appointments a on a.id=c.appointment_id and a.task_id=t.task_id
  where c.id='99460000-0000-4000-8000-000000000030' and c.status='scheduled' and c.note='기존 합성 메모'
    and a.scheduled_at='2027-01-20 23:59:00+09' and a.place='별관'
    and t.workflow_status='consultation_requested' and t.workflow_revision=1
), 'no loss of notes or duplicate promotion on repair');
set local role authenticated;
select is((select public.save_registration_consultation_progress_v3(
  id,'undecided','합성 상담 완료',null,1,'complete-valid',true,updated_at)->>'workflow_status'
  from ops_registration_consultations where id='99460000-0000-4000-8000-000000000030'),
  'consultation_completed','a booked visit can still complete normally');
reset role;
set constraints all immediate;
select is(pg_temp.send_counts(),(select sends from before_visit),'no sends, notifications, jobs or outbox entries');
select * from finish();
rollback;
