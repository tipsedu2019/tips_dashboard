-- Synthetic only; API key output is never printed; entire exercise rolled back.
begin;
set local search_path='';
insert into auth.users(id) values('d1350000-0000-4000-8000-000000000001'),('d1350000-0000-4000-8000-000000000002');
insert into public.profiles(id,role) values('d1350000-0000-4000-8000-000000000001','admin'),('d1350000-0000-4000-8000-000000000002','staff') on conflict(id) do update set role=excluded.role;
insert into public.classes(id,name,status,schedule_storage_mode,student_ids) values
 ('d1350000-0000-4000-8000-000000000003','합성수업A','수강','normalized','["d1350000-0000-4000-8000-000000000005"]'),
 ('d1350000-0000-4000-8000-000000000004','합성수업B','수강','legacy','["d1350000-0000-4000-8000-000000000006"]');
insert into public.students(id,name,status,class_ids) values
 ('d1350000-0000-4000-8000-000000000005','합성학생가','재원','["d1350000-0000-4000-8000-000000000003"]'),
 ('d1350000-0000-4000-8000-000000000006','합성학생나','재원','["d1350000-0000-4000-8000-000000000004"]');
insert into public.teacher_catalogs(id,name,is_visible) values ('d1350000-0000-4000-8000-000000000007','합성교사',true);
insert into public.classroom_catalogs(id,name,campus,is_visible,subjects) values ('d1350000-0000-4000-8000-000000000008','합성강의실','본관',true,array['영어']);
set local app.class_schedule_mutation='release2-rpc';
insert into public.class_lesson_sessions(id,class_id,session_key,session_date,schedule_state,teacher_catalog_id,classroom_catalog_id,start_time,end_time,origin) values
 ('d1350000-0000-4000-8000-000000000009','d1350000-0000-4000-8000-000000000003','fixture:one',(statement_timestamp() at time zone 'Asia/Seoul')::date,'active','d1350000-0000-4000-8000-000000000007','d1350000-0000-4000-8000-000000000008','12:00','13:00','manual');
set local app.class_schedule_mutation='';

do $test$
declare scopes text[]:=array['students:read','classes:read','class-details:read','class-info:write','weekly-plan:write','lesson-plan:write','schedule:preview','schedule:write','calendar:read','calendar:write'];
 admin_id uuid:='d1350000-0000-4000-8000-000000000001'; staff_id uuid:='d1350000-0000-4000-8000-000000000002';
 class_a uuid:='d1350000-0000-4000-8000-000000000003'; class_b uuid:='d1350000-0000-4000-8000-000000000004';
 student_b uuid:='d1350000-0000-4000-8000-000000000006';
 day date:=(statement_timestamp() at time zone 'Asia/Seoul')::date;
 key_body jsonb; digest text; old_digest text:=repeat('a',64); old_id uuid:='d1350000-0000-4000-8000-000000000012'; key_id uuid;
 out jsonb; bad jsonb; legacy_lesson jsonb; dated_override jsonb; sel_digest text; textbook_digest text:=repeat('b',64); n int:=0;
begin
 perform set_config('request.jwt.claim.sub',admin_id::text,true);
 -- Simulated pre-existing all+students row remains denied when not explicitly registered.
 insert into dashboard_private.agent_credentials(id,created_by,label,token_hash,scopes,class_ids,expires_at,all_classes)
 values(old_id,admin_id,'old synthetic',old_digest,scopes,'{}','infinity',true);

 begin perform public.create_agent_credential_v2('fixture',scopes,'{}','infinity',true);
   raise exception 'V2 bypassed';
 exception when sqlstate '22023' then n:=n+1; end;
 begin perform public.create_agent_credential_v3('fixture',scopes,'{}','infinity',true,false);
   raise exception 'V3 bypassed';
 exception when sqlstate '22023' then n:=n+1; end;
 begin perform public.create_agent_credential_v3('fixture',scopes,'{}','infinity',true,null);
   raise exception 'NULL V3 bypassed';
 exception when sqlstate '22023' then n:=n+1; end;
 perform set_config('request.jwt.claim.sub',staff_id::text,true);
 begin perform public.create_agent_credential_v3('fixture',scopes,'{}','infinity',true,true);
   raise exception 'staff V3 bypassed';
 exception when sqlstate '42501' then n:=n+1; end;
 perform set_config('request.jwt.claim.sub',admin_id::text,true);
 key_body:=public.create_agent_credential_v3('fixture',scopes,'{}','infinity',true,true);
 key_id:=(key_body->>'id')::uuid;
 digest:=encode(sha256(convert_to(key_body->>'token','UTF8')),'hex');
 if key_body->'expiresAt' is distinct from 'null'::jsonb or key_body#>>'{classAccess,mode}' is distinct from 'all'
   or not ((key_body->'scopes') @> to_jsonb(scopes))
   or not exists(select from dashboard_private.agent_muse_all_student_grants where credential_id=key_id) then raise exception 'V3 registration'; end if; n:=n+1;

 out:=public.agent_api_v1(digest,'student_name_lookup','{"name":"합성학생가"}');
 if out is distinct from '{"data":{"outcome":"match","classes":[{"className":"합성수업A","room":"합성강의실","teacher":"합성교사","status":"confirmed"}]}}'::jsonb then raise exception 'positive response %',out; end if; n:=n+1;
 out:=public.agent_api_v1(digest,'student_name_lookup','{"name":"합성학생나"}');
 if out is distinct from '{"data":{"outcome":"match","classes":[{"className":"합성수업B","room":null,"teacher":null,"status":"check"}]}}'::jsonb then raise exception 'legacy response %',out; end if; n:=n+1;
 legacy_lesson:=jsonb_build_object('date',day,'id','fixture-legacy','sessionNumber',1,'scheduleState','active');
 dated_override:=jsonb_build_object('teacherCatalogId','d1350000-0000-4000-8000-000000000007',
    'classroomCatalogId','d1350000-0000-4000-8000-000000000008','startTime','15:00','endTime','16:00');
 perform set_config('app.class_schedule_mutation','release2-rpc',true);
 update public.classes set schedule_plan=jsonb_build_object('sessions',jsonb_build_array(legacy_lesson),
   'sessionSchedules',jsonb_build_object(day::text,dated_override)) where id=class_b;
 out:=public.agent_api_v1(digest,'student_name_lookup','{"name":"합성학생나"}');
 if out#>'{data,classes,0}' is distinct from '{"className":"합성수업B","room":"합성강의실","teacher":"합성교사","status":"confirmed"}'::jsonb then raise exception 'legacy dated override not confirmed %',out; end if; n:=n+1;

 update public.classes set schedule_plan=jsonb_build_object('sessions',jsonb_build_array(legacy_lesson||dated_override)),
    schedule_storage_mode='shadow' where id=class_b;
 out:=public.agent_api_v1(digest,'student_name_lookup','{"name":"합성학생나"}');
 if out#>'{data,classes,0}' is distinct from '{"className":"합성수업B","room":"합성강의실","teacher":"합성교사","status":"confirmed"}'::jsonb then raise exception 'shadow exact dated session not confirmed %',out; end if; n:=n+1;

 update public.classes set schedule_plan=jsonb_build_object('sessions',jsonb_build_array(
   legacy_lesson||dated_override,legacy_lesson||dated_override||'{"id":"second-dated","sessionNumber":2}'::jsonb)) where id=class_b;
 out:=public.agent_api_v1(digest,'student_name_lookup','{"name":"합성학생나"}');
 if out#>>'{data,classes,0,status}' is distinct from 'check' or out#>'{data,classes,0,room}' is distinct from 'null'::jsonb then raise exception 'multiple legacy day leaked %',out; end if; n:=n+1;

 update public.classes set schedule_plan=jsonb_build_object('sessions',jsonb_build_array(
   legacy_lesson||dated_override,legacy_lesson||dated_override||jsonb_build_object('date',day+1))) where id=class_b;
 out:=public.agent_api_v1(digest,'student_name_lookup','{"name":"합성학생나"}');
 if out#>>'{data,classes,0,status}' is distinct from 'check' then raise exception 'duplicate identity accepted'; end if; n:=n+1;

 update public.classes set schedule_plan=jsonb_build_object('sessions',jsonb_build_array(
   legacy_lesson||dated_override,legacy_lesson||dated_override||'{"date":"nonsense"}'::jsonb)) where id=class_b;
 out:=public.agent_api_v1(digest,'student_name_lookup','{"name":"합성학생나"}');
 if out#>>'{data,classes,0,status}' is distinct from 'check' then raise exception 'malformed plan accepted'; end if; n:=n+1;

 update public.classes set schedule_plan=jsonb_build_object('sessions',jsonb_build_array(
   legacy_lesson||(dated_override-'teacherCatalogId'))) where id=class_b;
 out:=public.agent_api_v1(digest,'student_name_lookup','{"name":"합성학생나"}');
 if out#>>'{data,classes,0,status}' is distinct from 'check' then raise exception 'teacher fallback accepted'; end if; n:=n+1;

 update public.classes set schedule_plan=jsonb_build_object('sessions',jsonb_build_array(legacy_lesson||dated_override)),
   schedule_storage_mode='legacy' where id=class_b;
 update public.teacher_catalogs set is_visible=false where id='d1350000-0000-4000-8000-000000000007';
 out:=public.agent_api_v1(digest,'student_name_lookup','{"name":"합성학생나"}');
 if out#>>'{data,classes,0,status}' is distinct from 'check' or out#>'{data,classes,0,teacher}' is distinct from 'null'::jsonb then raise exception 'hidden legacy teacher exposed'; end if; n:=n+1;
 update public.teacher_catalogs set is_visible=true where id='d1350000-0000-4000-8000-000000000007';
 update public.classroom_catalogs set is_visible=false where id='d1350000-0000-4000-8000-000000000008';
 out:=public.agent_api_v1(digest,'student_name_lookup','{"name":"합성학생나"}');
 if out#>>'{data,classes,0,status}' is distinct from 'check' or out#>'{data,classes,0,room}' is distinct from 'null'::jsonb then raise exception 'hidden legacy room exposed'; end if; n:=n+1;
 update public.classroom_catalogs set is_visible=true where id='d1350000-0000-4000-8000-000000000008';

 insert into public.makeup_requests(id,status,subject,approval_group,class_id,request_kind,cancel_date,approved_at,original_lesson_session_id)
 values('d1350000-0000-4000-8000-000000000014','completed','영어','english',class_b,'cancel_only',day,now(),null);
 out:=public.agent_api_v1(digest,'student_name_lookup','{"name":"합성학생나"}');
 if out#>>'{data,classes,0,status}' is distinct from 'check' then raise exception 'orphan legacy cancellation lied'; end if; n:=n+1;
 update public.classes set schedule_plan=jsonb_build_object('sessions',jsonb_build_array(
   legacy_lesson||dated_override||'{"scheduleState":"exception","state":"exception","makeupRequestRole":"cancel","makeupRequestId":"d1350000-0000-4000-8000-000000000014"}'::jsonb)) where id=class_b;
 out:=public.agent_api_v1(digest,'student_name_lookup','{"name":"합성학생나"}');
 if out#>'{data,classes,0}' is distinct from '{"className":"합성수업B","room":null,"teacher":null,"status":"cancelled"}'::jsonb then raise exception 'exact tagged legacy cancellation not recognized %',out; end if; n:=n+1;

 update public.classes set schedule_plan=jsonb_build_object('sessions',jsonb_build_array(
   legacy_lesson||dated_override||'{"scheduleState":"exception","state":"active","makeupRequestRole":"cancel","makeupRequestId":"d1350000-0000-4000-8000-000000000014"}'::jsonb)) where id=class_b;
 out:=public.agent_api_v1(digest,'student_name_lookup','{"name":"합성학생나"}');
 if out#>>'{data,classes,0,status}' is distinct from 'check' then raise exception 'conflicting legacy cancellation lied'; end if; n:=n+1;
 perform set_config('app.class_schedule_mutation','',true);

 out:=public.agent_api_v1(digest,'student_name_lookup','{"name":"합성없음"}');
 if out is distinct from '{"data":{"outcome":"no_match"}}'::jsonb then raise exception 'false positive'; end if; n:=n+1;
 update public.students set name='합성학생가' where id=student_b;
 out:=public.agent_api_v1(digest,'student_name_lookup','{"name":"합성학생가"}');
 if out is distinct from '{"data":{"outcome":"ambiguous"}}'::jsonb then raise exception 'same name disclosed'; end if; n:=n+1;
 key_body:=public.create_agent_credential_v2('selected fixture',array['students:read','classes:read','class-details:read'],array[class_a],clock_timestamp()+interval '1 day',false);
 sel_digest:=encode(sha256(convert_to(key_body->>'token','UTF8')),'hex');
 out:=public.agent_api_v1(sel_digest,'student_name_lookup','{"name":"합성학생가"}');
 if out#>>'{error,code}' is distinct from 'agent_scope_forbidden' then raise exception 'old selected scope expanded'; end if; n:=n+1;
 out:=public.agent_api_v1(sel_digest,'students',jsonb_build_object('classId',class_a));
 if jsonb_array_length(out#>'{data,items}')<>1 then raise exception 'selected roster changed'; end if; n:=n+1;
 out:=public.agent_api_v1(sel_digest,'students',jsonb_build_object('classId',class_b));
 if out#>>'{error,code}' is distinct from 'agent_scope_forbidden' then raise exception 'selected roster leaked outside grant'; end if; n:=n+1;

 update public.students set name='합성학생나' where id=student_b;

 foreach bad in array array['{"name":"합성%"}','{"name":"가"}','{"name":" 합성학생가"}','{"name":"합성학생가","site":"본관"}','{"name":"합성학생가","date":null}','{"name":"합성학생가","date":"2026-02-30"}','{"name":"합성학생가","date":"2099-01-01"}']::jsonb[] loop
  out:=public.agent_api_v1(digest,'student_name_lookup',bad);
  if out#>>'{error,code}' is distinct from 'agent_invalid' then raise exception 'invalid input accepted'; end if; n:=n+1;
 end loop;
 out:=public.agent_api_v1(old_digest,'student_name_lookup','{"name":"합성학생가"}');
 if out#>>'{error,code}' is distinct from 'agent_scope_forbidden' then raise exception 'old scope expanded'; end if; n:=n+1;
 out:=public.agent_api_v1(old_digest,'students',jsonb_build_object('classId',class_a));
 if out#>>'{error,code}' is distinct from 'agent_scope_forbidden' then raise exception 'old roster expanded'; end if; n:=n+1;
 out:=public.agent_api_v1(digest,'students',jsonb_build_object('classId',class_b));
 if jsonb_array_length(out#>'{data,items}')<>1 or out#>>'{data,items,0,name}' is distinct from '합성학생나' then raise exception 'capability roster GET %',out; end if; n:=n+1;
 update public.classroom_catalogs set is_visible=false where id='d1350000-0000-4000-8000-000000000008';
 out:=public.agent_api_v1(digest,'student_name_lookup',jsonb_build_object('name','합성학생가','date',day::text));
 if out#>>'{data,classes,0,status}' is distinct from 'check' or out#>'{data,classes,0,room}' is distinct from 'null'::jsonb then raise exception 'hidden room exposed'; end if; n:=n+1;
 update public.classroom_catalogs set is_visible=true where id='d1350000-0000-4000-8000-000000000008';
 insert into public.makeup_requests(id,status,subject,approval_group,class_id,request_kind,cancel_date,approved_at,original_lesson_session_id)
 values('d1350000-0000-4000-8000-000000000011','completed','영어','english',class_a,'cancel_only',day,now(),'d1350000-0000-4000-8000-000000000009');
 out:=public.agent_api_v1(digest,'student_name_lookup','{"name":"합성학생가"}');
 if out#>'{data,classes,0}' is distinct from '{"className":"합성수업A","room":null,"teacher":null,"status":"cancelled"}'::jsonb then raise exception 'exact cancellation not recognized %',out; end if; n:=n+1;
 update public.makeup_requests set original_lesson_session_id=null where id='d1350000-0000-4000-8000-000000000011';
 out:=public.agent_api_v1(digest,'student_name_lookup','{"name":"합성학생가"}');
 if out#>>'{data,classes,0,status}' is distinct from 'check' then raise exception 'orphan cancellation lied'; end if; n:=n+1;

 insert into dashboard_private.agent_credentials(id,created_by,label,token_hash,scopes,class_ids,expires_at,all_classes)
 values('d1350000-0000-4000-8000-000000000013',admin_id,'textbook synthetic',textbook_digest,array['students:read','classes:read'],array[class_a],'infinity',false);
 insert into dashboard_private.agent_textbook_roster_grants(credential_id) values('d1350000-0000-4000-8000-000000000013');
 out:=public.agent_api_v1(textbook_digest,'health','{}');
 if out#>>'{data,classAccess,mode}' is distinct from 'textbook_active' then raise exception 'textbook access scope changed'; end if; n:=n+1;
 out:=public.agent_api_v1(textbook_digest,'students',jsonb_build_object('classId',class_b));
 if out#>>'{data,items,0,name}' is distinct from '합성학생나' then raise exception 'textbook roster changed'; end if; n:=n+1;
 out:=public.agent_api_v1(textbook_digest,'student_name_lookup','{"name":"합성학생가"}');
 if out#>>'{error,code}' is distinct from 'agent_scope_forbidden' then raise exception 'textbook authorized new name route'; end if; n:=n+1;

 if has_function_privilege('anon','public.create_agent_credential_v3(text,text[],uuid[],timestamptz,boolean,boolean)','EXECUTE')
 or has_function_privilege('authenticated','public.agent_api_v1(text,text,jsonb)','EXECUTE')
 or has_function_privilege('service_role','dashboard_private.agent_student_name_lookup_v1(dashboard_private.agent_credentials,jsonb)','EXECUTE')
 or has_table_privilege('authenticated','dashboard_private.agent_muse_all_student_grants','INSERT') then raise exception 'new direct access'; end if; n:=n+1;
 update dashboard_private.agent_credentials set rate_window=date_trunc('minute',clock_timestamp()),rate_count=60 where id=key_id;
 out:=public.agent_api_v1(digest,'student_name_lookup','{"name":"합성학생가"}');
 if out#>>'{error,code}' is distinct from 'agent_rate_limited' then raise exception 'rate bucket bypass';end if; n:=n+1;

 update dashboard_private.agent_credentials set revoked_at=clock_timestamp() where id=key_id;
 begin perform public.agent_api_v1(digest,'student_name_lookup','{"name":"합성학생가"}'); raise exception 'revoked used';
 exception when sqlstate '28000' then n:=n+1; end;
 if n<>42 then raise exception 'unexpected assertion count %',n;end if;
 raise notice 'PASS % runtime assertions',n;
end $test$;
rollback;
