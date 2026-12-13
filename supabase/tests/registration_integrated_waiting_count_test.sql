begin; set local search_path=public,extensions;
select plan(1);
set local timezone = 'Asia/Seoul';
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
values ('99460000-0000-4000-8000-000000000010', 'WAITPROOF-MATRIX 상담 결과', 'registration',
  'requested', 'normal', '99460000-0000-4000-8000-000000000001', 'WAITPROOF-MATRIX 학생');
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

-- Use the real schedule resolver rather than a hand-made observation row.
delete from public.teacher_catalogs where profile_id = '99460000-0000-4000-8000-000000000002';
insert into public.teacher_catalogs(id, name, subjects, is_visible, sort_order, profile_id, account_email, dashboard_role)
values ('99460000-0000-4000-8000-000000000101', '합성 상담 선생님', array['영어'], true, 9942,
  '99460000-0000-4000-8000-000000000002', 'registration-stages-teacher@example.invalid', 'teacher');
update public.profiles set teacher_catalog_id = '99460000-0000-4000-8000-000000000101'
where id = '99460000-0000-4000-8000-000000000002';

insert into public.classroom_catalogs(id, name, subjects, is_visible, sort_order, campus)
values ('99460000-0000-4000-8000-000000000102', '합성 상담 강의실', array['영어'], true, 9942, '본관');
insert into public.classes(id, name, subject, status, schedule_storage_mode, schedule_plan)
values ('99460000-0000-4000-8000-000000000103', '합성 상담 영어반', '영어', '수업 진행 중',
  'normalized', '{"sessions":[]}'::jsonb);
do $$
begin
  perform dashboard_private.with_continuous_class_schedule_audit_context_v1(
    '99460000-0000-4000-8000-000000000103',
    '99460000-0000-4000-8000-000000000111',
    'registration_consultation_progress_test'
  );
end;
$$;
insert into public.class_lesson_sessions(id, class_id, session_key, session_date, schedule_state, start_time, end_time,
  teacher_catalog_id, teacher_name_snapshot, classroom_catalog_id, classroom_name_snapshot, origin, revision)
values ('99460000-0000-4000-8000-000000000104', '99460000-0000-4000-8000-000000000103',
  to_char(current_date + 7, 'YYYY-MM-DD') || ':1', current_date + 7, 'active', '18:00', '20:00',
  '99460000-0000-4000-8000-000000000101', '합성 상담 선생님',
  '99460000-0000-4000-8000-000000000102', '합성 상담 강의실', 'manual', 1);

insert into dashboard_private.registration_observation_runtime_settings(singleton, activation_version, updated_at, updated_by)
values (true, 1, now(), '99460000-0000-4000-8000-000000000001')
on conflict (singleton) do update set activation_version = excluded.activation_version,
  updated_at = excluded.updated_at, updated_by = excluded.updated_by;
update dashboard_private.timetable_operating_write_baselines
set reference = dashboard_private.read_timetable_operating_reference_v1()
where transaction_id = txid_current();
set constraints all immediate;

create function pg_temp.consultation_progress_book(p_revision integer, p_key text)
returns jsonb language sql as $$
  select public.save_registration_pending_observation_booking_v1(
    '99460000-0000-4000-8000-000000000020',
    '99460000-0000-4000-8000-000000000103', 'normalized',
    '99460000-0000-4000-8000-000000000104', null, p_revision, p_key
  );
$$;
insert into public.ops_tasks(id,title,type,status,priority,requested_by,student_name,campus)
values
 ('99460000-0000-4000-8000-000000000500','WAITPROOF-MATRIX A','registration','requested','normal','99460000-0000-4000-8000-000000000001','WAITPROOF-MATRIX A','본관'),
 ('99460000-0000-4000-8000-000000000501','WAITPROOF-MATRIX B','registration','requested','normal','99460000-0000-4000-8000-000000000001','WAITPROOF-MATRIX B','별관'),
 ('99460000-0000-4000-8000-000000000502','WAITPROOF-MATRIX C','registration','requested','normal','99460000-0000-4000-8000-000000000001','WAITPROOF-MATRIX C','별관'),
 ('99460000-0000-4000-8000-000000000503','WAITPROOF-MATRIX D','registration','requested','normal','99460000-0000-4000-8000-000000000001','WAITPROOF-MATRIX D','본관');
insert into public.ops_registration_details(task_id)
select t.id from public.ops_tasks t where t.id::text like '99460000-0000-4000-8000-00000000050_';
insert into public.ops_registration_subject_tracks(id,task_id,subject,pipeline_status,workflow_status,workflow_revision,waiting_kind,waiting_detail_kind,archived_at,archived_by)
select
 ('99460000-0000-4000-8000-000000000'||node)::uuid,
 ('99460000-0000-4000-8000-000000000'||parent)::uuid,sub,'inquiry',status,1,null,null,
 case when archived then now() end,case when archived then '99460000-0000-4000-8000-000000000001'::uuid end
from (values
 ('510','500','영어','waiting_current_class',false),
 ('511','500','수학','waiting_new_class',false),
 ('512','501','영어','waiting_next_opening',false),
 ('513','501','수학','waiting_new_class',false),
 ('514','502','영어','waiting_current_class',false),
 ('515','502','과학','waiting_current_class',false),
 ('516','503','영어','waiting_current_class',true)
) f(node,parent,sub,status,archived);
set constraints all deferred;

create function pg_temp.waiting_matrix(label text,want_current int,want_opening int,want_union int,q text DEFAULT 'WAITPROOF-MATRIX')
returns void language plpgsql security invoker as $fn$
declare
 f jsonb;
 v text;
 want int;
 p1 jsonb;
 p2 jsonb;
 s1 jsonb;
 s2 jsonb;
 ids int;
 old_ids int;
 blank_current boolean;
 blank_opening boolean;
begin
 foreach v in array array['waiting_current_class','waiting_opening','waiting'] loop
   want:=case v when 'waiting_current_class' then want_current when 'waiting_opening' then want_opening else want_union end;
   f:=jsonb_build_object('taskType','registration','view',v,'search',q,'statuses','[]'::jsonb,'consultationOwnerId',null);
   p1:=public.list_ops_task_numbered_page_v1('registration',f,1,10);
   p2:=public.list_ops_task_numbered_page_v2('registration',f,1,10);
   s1:=public.get_ops_task_list_stats_v1('registration',f);
   s2:=public.get_ops_task_list_stats_v2('registration',f);
   select count(distinct row->>'id') into ids from jsonb_array_elements(p2->'rows') as r(row);
   select count(distinct row->>'id') into old_ids from jsonb_array_elements(p1->'rows') as r(row);
   if ids is distinct from want or old_ids is distinct from want
    or jsonb_array_length(p1->'rows')<>want or jsonb_array_length(p2->'rows')<>want
    or (p1->>'totalCount')::int is distinct from want or (p2->>'totalCount')::int is distinct from want
    or (s1->>'total')::int is distinct from want or (s2->>'total')::int is distinct from want
    or (s1->'byView'->>v)::int is distinct from want or (s2->'byView'->>v)::int is distinct from want then
       raise exception '% role % search % bucket % expected %, v1 %,v2 %,s1 %,s2 %,rows %',label,public.current_dashboard_role(),q,v,want,p1->>'totalCount',p2->>'totalCount',s1->>'total',s2->>'total',ids;
   end if;
   if q='WAITPROOF-MATRIX' then
    if not exists (select from jsonb_array_elements(p2->'rows') r(row) where r.row->>'campus'='본관')
        or not exists(select from jsonb_array_elements(p2->'rows') r(row) where r.row->>'campus'='별관')
        or exists(select from jsonb_array_elements(p2->'rows') r(row) where r.row->>'id'='99460000-0000-4000-8000-000000000503')
    then raise exception '% % incorrect campus visibility or archived fixture surfaced',label,v; end if;
    select exists(select from jsonb_array_elements(p2->'rows') as r(row)
      cross join lateral jsonb_array_elements(r.row->'registrationTracks') as t(track)
      where t.track->>'workflowStatus'='waiting_current_class' and t.track->>'waitingKind'='' and t.track->>'waitingDetailKind'='')
    into blank_current;
    select exists(select from jsonb_array_elements(p2->'rows') as r(row)
      cross join lateral jsonb_array_elements(r.row->'registrationTracks') as t(track)
      where t.track->>'workflowStatus' in ('waiting_new_class','waiting_next_opening') and t.track->>'waitingKind'='' and t.track->>'waitingDetailKind'='')
    into blank_opening;
    if (v='waiting_current_class' and not blank_current) or (v='waiting_opening' and not blank_opening)
      or (v='waiting' and not (blank_current and blank_opening)) then
      raise exception '% % blank legacy wait markers hidden',label,v;
    end if;
   end if;
 end loop;
 raise notice '% / role=% / search=% / expected and observed distinct current=% opening=% union=% (V1/V2 rows, totals, badges all equal)',label,public.current_dashboard_role(),q,want_current,want_opening,want_union;
end
$fn$;

select pg_temp.consultation_progress_actor('99460000-0000-4000-8000-000000000001');
set local role authenticated;
select pg_temp.waiting_matrix('before result/admin',2,2,3);
select pg_temp.consultation_progress_actor('99460000-0000-4000-8000-000000000003');
select pg_temp.waiting_matrix('before result/staff',2,2,3);
select pg_temp.waiting_matrix('authorized math subject search',0,2,2,'수학');
select pg_temp.waiting_matrix('authorized science subject search',1,0,1,'과학');
select pg_temp.consultation_progress_actor('99460000-0000-4000-8000-000000000002');
select pg_temp.waiting_matrix('before result/teacher existing scoped reader',2,2,3);
select pg_temp.consultation_progress_actor('99460000-0000-4000-8000-000000000003');

do $matrix$
declare
 t uuid:='99460000-0000-4000-8000-000000000020';
 x uuid:='99460000-0000-4000-8000-000000000010';
 admin uuid:='99460000-0000-4000-8000-000000000001';
 a uuid;
 b jsonb;
 con jsonb;
 r integer;
begin
 perform public.save_registration_appointment_details_v1(null,x,'level_test',now()+interval '3 days','본관',array[t],null,'wait-proof-level');
 select id into strict a from public.ops_registration_level_tests where track_id=t;
 perform public.save_registration_level_test_result_v1(a,'completed','https://example.invalid/fixture-wait-proof','wait-proof-level-complete');
 perform pg_temp.waiting_matrix('after real level result',2,2,3);

 perform public.save_registration_waiting_details_v3(t,'current_term_opening',null,'not_required',3,'wait-proof-set-opening');
 perform pg_temp.waiting_matrix('after opening placement',2,3,4);
 perform public.save_registration_waiting_details_v3(t,null,null,null,4,'wait-proof-clear-opening');
 perform pg_temp.waiting_matrix('after opening return',2,2,3);

 perform public.save_registration_waiting_details_v3(t,'current_class','99460000-0000-4000-8000-000000000103','not_required',5,'wait-proof-set-current');
 perform pg_temp.waiting_matrix('after current placement',3,2,4);
 perform public.save_registration_waiting_details_v3(t,null,null,null,6,'wait-proof-clear-current');
 perform pg_temp.waiting_matrix('after current return',2,2,3);

 con:=public.save_registration_consultation_application_v1(t,'phone',admin,7,'wait-proof-consult-open',null,null,admin);
 perform pg_temp.waiting_matrix('after real consultation application',2,2,3);
 select workflow_revision into strict r from public.ops_registration_subject_tracks where id=t;
 perform public.cancel_registration_consultation_application_v1(
   t,(con->>'id')::uuid,r,(con->>'updated_at')::timestamptz,'wait-proof-consult-cancel');
 perform pg_temp.waiting_matrix('after real consultation return',2,2,3);

 select workflow_revision into strict r from public.ops_registration_subject_tracks where id=t;
 b:=pg_temp.consultation_progress_book(r,'wait-proof-obs-book');
 perform pg_temp.waiting_matrix('after real normalized observation booking',2,2,3);
 perform public.cancel_registration_observation_v1((b#>>'{observation,observationId}')::uuid,1,1,'wait-proof-obs-cancel');
 perform pg_temp.waiting_matrix('after real observation return',2,2,3);

 begin
  perform public.list_ops_task_numbered_page_v2('registration','{"taskType":"registration","view":"waiting_opening","search":"WAITPROOF-MATRIX","statuses":[],"consultationOwnerId":null,"campus":"본관"}',1,10);
  raise exception 'unsupported direct campus filter must not silently affect counts';
 exception when invalid_parameter_value then
  if sqlerrm <> 'ops_task_filters_invalid' then raise; end if;
 end;
end
$matrix$;
set constraints all immediate;

reset role;
select pass('current and opening waiting rows, counts, roles and stored return facts stay coherent');
select * from finish();
rollback;
