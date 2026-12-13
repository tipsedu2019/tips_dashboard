begin;
select plan(1);
insert into auth.users(id,instance_id,aud,role,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
values ('99575036-0000-4000-8000-000000000081','00000000-0000-0000-0000-000000000000','authenticated','authenticated','atomic-ci-regression@example.invalid',now(),'{}','{}',now(),now());
insert into public.profiles(id,role,name,email)
values ('99575036-0000-4000-8000-000000000081','staff','합성 기준 권한','atomic-ci-regression@example.invalid')
on conflict(id) do update set role=excluded.role,name=excluded.name,email=excluded.email;
set local statement_timeout='15s';
insert into public.ops_tasks(id,title,type,status,priority,requested_by,student_name)
values ('99575018-0000-4000-8000-000000000010','합성 V2 역할 계약','registration','requested','normal','99575036-0000-4000-8000-000000000081','합성 V2 역할 계약');
insert into public.ops_registration_details(task_id,school_grade,school_name,parent_phone)
values ('99575018-0000-4000-8000-000000000010','중1','합성중','01000007530');
insert into public.ops_registration_subject_tracks(id,task_id,subject,pipeline_status,waiting_kind,workflow_status,workflow_revision,workflow_status_entered_at)
values ('99575018-0000-4000-8000-000000000020','99575018-0000-4000-8000-000000000010','영어','waiting','current_class','level_test_requested',2,now());
insert into public.ops_registration_subject_tracks(id,task_id,subject,pipeline_status,workflow_status,workflow_revision,workflow_status_entered_at)
values ('99575018-0000-4000-8000-000000000021','99575018-0000-4000-8000-000000000010','수학','consultation_waiting','consultation_requested',1,now());
insert into auth.users(id,instance_id,aud,role,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
values ('99575018-0000-4000-8000-000000000081','00000000-0000-0000-0000-000000000000','authenticated','authenticated','marker-fixture-admin@example.invalid',now(),'{}','{}',now(),now()),
       ('99575018-0000-4000-8000-000000000082','00000000-0000-0000-0000-000000000000','authenticated','authenticated','marker-fixture-teacher@example.invalid',now(),'{}','{}',now(),now());
insert into public.profiles(id,role,name,email)
values ('99575018-0000-4000-8000-000000000081','admin','합성 계약 관리자','marker-fixture-admin@example.invalid'),
       ('99575018-0000-4000-8000-000000000082','teacher','합성 계약 교사','marker-fixture-teacher@example.invalid')
on conflict(id) do update set role=excluded.role,name=excluded.name,email=excluded.email;
set local role authenticated;
select pg_catalog.set_config('request.jwt.claims',jsonb_build_object('sub','99575036-0000-4000-8000-000000000081','role','authenticated')::text,true) is not null as authenticated_existing_fixture;
do $local$
declare
 t uuid := '99575018-0000-4000-8000-000000000020';
 x uuid := '99575018-0000-4000-8000-000000000010';
 b jsonb;
 attempt uuid;
 phase_link text := 'https://example.invalid/fixture-narrow-marker';
 raw public.ops_registration_subject_tracks;
 fk jsonb := '{"taskType":"registration","search":"합성 V2 역할 계약","view":"level_test","statuses":[],"consultationOwnerId":null}';
 before jsonb;
 v1 jsonb;
 v2 jsonb;
 expected jsonb;
 selected_index integer;
 saved_staff uuid:=auth.uid();
 actor_to_check uuid;
 required_role text;
 direct_marker_rows integer;
begin
 b := public.save_registration_appointment_details_v1(null,x,'level_test',now()+interval '3 days','본관',array[t],null,'fixture-marker-role-book');
 select id into strict attempt from public.ops_registration_level_tests where track_id=t and appointment_id=(b->>'appointmentId')::uuid;
 v1:=public.list_ops_task_numbered_page_v1('registration',fk,1,10);
 v2:=public.list_ops_task_numbered_page_v2('registration',fk,1,10);
 if v1 is distinct from v2 or v1->>'totalCount' is distinct from '1' then
   raise exception 'unmarked legacy rows must match byte-for-byte JSON structure and exact count';
 end if;
 before:=public.save_registration_level_test_result_v1(attempt,'completed',phase_link,'fixture-marker-role-complete');
 if before is distinct from public.save_registration_level_test_result_v1(attempt,'completed',phase_link,'fixture-marker-role-complete') then
   raise exception 'exact replay changed its response';
 end if;
 select * into strict raw from public.ops_registration_subject_tracks where id=t;
 if (raw.workflow_status,raw.workflow_revision,raw.pipeline_status,raw.waiting_kind) is distinct from row('level_test_requested'::text,3,'waiting'::text,'current_class'::text) then
   raise exception 'legacy raw detail or waiting facts changed: %,%,%,%',raw.workflow_status,raw.workflow_revision,raw.pipeline_status,raw.waiting_kind;
 end if;
 if (select level_stage_v2_revision from public.ops_registration_level_tests where id=attempt) is distinct from 3 then raise exception 'marker not saved atomically'; end if;
 if (public.list_ops_task_numbered_page_v1('registration',fk,1,10)#>>'{rows,0,registrationTracks,0,workflowStatus}') is distinct from 'level_test_requested'
   or (public.list_ops_task_numbered_page_v2('registration',fk||'{"view":"level_test_completed"}',1,10)#>>'{rows,0,registrationTracks,0,workflowStatus}') is distinct from 'level_test_completed'
   or (public.list_ops_task_numbered_page_v2('registration',fk||'{"view":"level_test_requested"}',1,10)->>'totalCount') is distinct from '0'
   or (public.get_ops_task_list_stats_v2('registration',fk||'{"view":"level_test_completed"}')->'byView'->>'level_test_completed') is distinct from '1' then
  raise exception 'V2 page membership, payload or badge diverged';
 end if;
 v1:=public.list_ops_task_numbered_page_v1('registration',fk,1,10);
 v2:=public.list_ops_task_numbered_page_v2('registration',fk,1,10);
 select ordinality-1 into strict selected_index
 from pg_catalog.jsonb_array_elements(v1#>'{rows,0,registrationTracks}') with ordinality as p(track,ordinality)
 where track->>'id'=t::text;
 expected:=jsonb_set(v1,array['rows','0','registrationTracks',selected_index::text,'workflowStatus'],'"level_test_completed"'::jsonb,false);
 if v1->>'totalCount' is distinct from '1' or v2 is distinct from expected then
   raise exception 'marked fixture may differ only on that one verified track status; all other fields, order and exact page count unchanged';
 end if;
 for actor_to_check,required_role in values
   ('99575018-0000-4000-8000-000000000081'::uuid,'admin'),
   (saved_staff,'staff'),
   ('99575018-0000-4000-8000-000000000082'::uuid,'teacher')
 loop
   perform set_config('request.jwt.claims',jsonb_build_object('sub',actor_to_check,'role','authenticated')::text,true);
   if public.current_dashboard_role()::text is distinct from required_role then
    raise exception 'bad synthetic role %',required_role;
   end if;
   v1:=public.list_ops_task_numbered_page_v1('registration',fk,1,10);
   v2:=public.list_ops_task_numbered_page_v2('registration',fk,1,10);
   select ordinality-1 into strict selected_index
   from pg_catalog.jsonb_array_elements(v1#>'{rows,0,registrationTracks}') with ordinality as q(subject_track,ordinality)
   where subject_track->>'id'=t::text;
   expected:=jsonb_set(v1,array['rows','0','registrationTracks',selected_index::text,'workflowStatus'],'"level_test_completed"'::jsonb,false);
   if v1->>'totalCount' is distinct from '1' or v2 is distinct from expected then
     raise exception 'unexpected role-specific difference %, v1 rows %, v2 rows %',required_role,v1->>'totalCount',v2->>'totalCount';
   end if;
   select count(*) into direct_marker_rows from public.ops_registration_level_tests l where l.track_id=t and l.level_stage_v2_revision=3;
   if required_role='teacher' then
    begin
     perform public.save_registration_level_test_result_v1(attempt,'completed',phase_link,'fixture-marker-teacher-store');
     raise exception 'teacher newly gained writer access';
    exception when insufficient_privilege then null;
    end;
   end if;
   raise notice 'role %: exact ordered JSON apart from one explicit status, direct attempt marker rows=%',required_role,direct_marker_rows;
 end loop;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',saved_staff,'role','authenticated')::text,true);
 if has_function_privilege('anon','dashboard_private.effective_level_test_stage_v2(uuid,uuid,text,integer)','EXECUTE')
   or has_column_privilege('authenticated','public.ops_registration_level_tests','level_stage_v2_revision','UPDATE') then
   raise exception 'anonymous helper access or direct authenticated marker write';
 end if;
 begin
   perform public.save_registration_level_test_result_v1(attempt,'absent',null,'fixture-marker-role-demote');
   raise exception 'legacy mutating call demoted current marker';
 exception when check_violation then
   if sqlerrm <> 'registration_level_test_fact_refresh_required' then raise; end if;
 end;
 if (select material_link from public.ops_registration_level_tests where id=attempt) is distinct from phase_link then raise exception 'legacy rejected write changed link'; end if;
 b:=public.save_registration_appointment_details_v1(null,x,'level_test',now()+interval '4 days','본관',array[t],null,'fixture-marker-role-retest');
 select * into strict raw from public.ops_registration_subject_tracks where id=t;
 if (raw.workflow_status,raw.workflow_revision,raw.pipeline_status,raw.waiting_kind) is distinct from row('level_test_requested'::text,4,'waiting'::text,'current_class'::text) then
    raise exception 'prior state evidence was lost on retest';
 end if;
 if (public.list_ops_task_numbered_page_v2('registration',fk||'{"view":"level_test_completed"}',1,10)->>'totalCount') is distinct from '0'
   or (public.list_ops_task_numbered_page_v2('registration',fk||'{"view":"level_test_requested"}',1,10)->>'totalCount') is distinct from '1'
   or (public.get_ops_task_list_stats_v2('registration',fk||'{"view":"level_test_completed"}')->'byView'->>'level_test_completed') is distinct from '0' then
  raise exception 'old completion incorrectly survived retest';
 end if;
 begin
   perform public.save_registration_level_test_result_v1(attempt,'absent',null,'fixture-marker-historical-demote');
   raise exception 'legacy mutating call demoted historic marker';
 exception when check_violation then
   if sqlerrm <> 'registration_level_test_fact_refresh_required' then raise; end if;
 end;
 if (select material_link from public.ops_registration_level_tests where id=attempt) is distinct from phase_link then raise exception 'legacy rejected history write changed link'; end if;
 if not exists(select from public.ops_task_events where task_id=x and event_type='registration_track_event'
   and after_value::jsonb @> '{"source":"level_test_completed","destination":"level_test_requested","metadata":{"workflowRevision":4}}') then
  raise exception 'retest did not audit prior completed stage';
 end if;
end
$local$;

reset role;
select pass('strict latest registration marker equality and existing staff, admin and teacher boundaries');
select * from finish();
rollback;
