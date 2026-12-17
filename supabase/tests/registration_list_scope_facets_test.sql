-- Isolated fixtures only. Verify registrationSubject and registrationOwner
-- facet counts in registration_list_scope_v2 without leaking teacher-hidden fields.
begin;
select plan(22);

create function pg_temp.oid_for(i integer) returns uuid language sql immutable as $$
  select ('fee17611-0000-4000-8000-' || lpad(i::text,12,'0'))::uuid
$$;
create function pg_temp.scope_for(v text, o text default 'all', s text default 'all', q text default '')
returns jsonb language sql immutable as $$
  select jsonb_build_object('taskType','registration','view',v,'search',q,'statuses','[]'::jsonb,
    'consultationOwnerId',null,'registrationScope',jsonb_build_object('owner',o,'subject',s))
$$;
create function pg_temp.stats_for(f jsonb) returns jsonb language sql stable as $$
  select public.get_ops_task_list_stats_v2('registration',f)
$$;
create function pg_temp.as_actor(i integer) returns boolean language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.oid_for(i),'role','authenticated')::text,true) is not null
$$;

-- 1. Function metadata and ACL contract preserved.
select ok(
  p.proowner='postgres'::regrole
  and not p.prosecdef
  and p.provolatile='s'
  and p.proacl::text='{postgres=X/postgres,authenticated=X/postgres}'
  and p.proconfig @> array['search_path=""','TimeZone=Asia/Seoul','plan_cache_mode=auto'],
  'registration_list_scope_v2 preserves postgres owner, invoker boundary, ACL, and plan config'
) from pg_proc p
where oid='dashboard_private.registration_list_scope_v2(jsonb,integer,integer,boolean)'::regprocedure;

-- Seed synthetic users, profiles, teacher catalogs, and science capability.
insert into auth.users(id,instance_id,aud,role,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
select pg_temp.oid_for(i),'00000000-0000-0000-0000-000000000000','authenticated','authenticated',
       'facet-scope-'||i||'@example.invalid',now(),'{}','{}',now(),now()
from generate_series(1,10) i;

insert into public.profiles(id,role,name,email)
select pg_temp.oid_for(i),case when i<=5 then 'admin' when i=6 then 'teacher' else 'staff' end,
  '패싯프로필'||i,'facet-scope-'||i||'@example.invalid'
from generate_series(1,10) i
on conflict(id) do update set role=excluded.role,name=excluded.name,email=excluded.email;

insert into public.teacher_catalogs(id,name,profile_id,subjects,is_visible,sort_order,dashboard_role)
select pg_temp.oid_for(i+100),label,pg_temp.oid_for(i),array[subj||'팀'],true,i,
       case when i=6 then 'teacher' else 'admin' end
from (values (1,'강부희','영어'),(2,'김민경','영어'),(3,'정보영','영어'),
             (4,'강정은','수학'),(5,'양소윤','수학'),(6,'김법균','과학')) as t(i,label,subj)
on conflict(profile_id) where profile_id is not null do update set
  name=excluded.name, subjects=excluded.subjects, is_visible=true, dashboard_role=excluded.dashboard_role;

update public.profiles p set teacher_catalog_id=c.id
from public.teacher_catalogs c
where c.profile_id=p.id and p.email like 'facet-scope-%@example.invalid';

insert into public.academic_subject_settings(subject,is_active,registration_create_enabled,grade_levels,sort_order,default_director_profile_id)
values ('과학',true,true,array['고1'],3,pg_temp.oid_for(6))
on conflict(subject) do update set is_active=true, default_director_profile_id=excluded.default_director_profile_id;

create function pg_temp.add_case(n integer, student text, subj text, stage text, director integer)
returns void language plpgsql as $$
declare
  k uuid := pg_temp.oid_for(3000+n);
  track uuid := pg_temp.oid_for(4000+n*3+case subj when '영어' then 0 when '수학' then 1 else 2 end);
begin
  insert into public.ops_tasks(id,title,type,status,priority,requested_by,student_name,updated_at)
  values(k,'비밀제목'||n,'registration','requested','normal',pg_temp.oid_for(10),student,'2026-01-01 12:00+09')
  on conflict(id) do nothing;
  insert into public.ops_registration_details(task_id,school_grade,school_name,request_note,parent_phone,student_phone)
  values(k,'고1','패싯학교','비밀메모'||n,'010-9999-8888','010-7777-6666')
  on conflict(task_id) do nothing;
  if subj is null then return; end if;
  insert into public.ops_registration_subject_tracks(id,task_id,subject,pipeline_status,workflow_status,workflow_revision,
    workflow_status_entered_at,director_profile_id,director_assignment_source,director_assigned_at)
  values(track,k,subj,case when stage='consultation_requested' then 'consultation_waiting' else 'inquiry' end,
    stage,1,now(),pg_temp.oid_for(director),case when director is not null then 'manual' end,
    case when director is not null then now() end);
end
$$;

-- Inquiry cases (4 distinct tasks under prefix '패싯공통'):
-- task 1: multi-subject (영어=강부희[1], 수학=강정은[4])
select pg_temp.add_case(1,'패싯공통1번','영어','inquiry',1);
select pg_temp.add_case(1,'패싯공통1번','수학','inquiry',4);
-- task 2: 수학=강정은[4]
select pg_temp.add_case(2,'패싯공통2번','수학','inquiry',4);
-- task 3: 과학=김법균[6]
select pg_temp.add_case(3,'패싯공통3번','과학','inquiry',6);
-- task 4: untracked parent (inquiry under subject='all' only)
select pg_temp.add_case(4,'패싯공통4번',null,null,null);

-- Consultation requested cases (2 distinct tasks under prefix '패싯상담'):
-- task 5: 영어=강부희[1] & 수학=강정은[4]
select pg_temp.add_case(5,'패싯상담1번','영어','consultation_requested',1);
select pg_temp.add_case(5,'패싯상담1번','수학','consultation_requested',4);
-- task 6: 수학=양소윤[5]
select pg_temp.add_case(6,'패싯상담2번','수학','consultation_requested',5);

-- Level test completed case (1 task under prefix '패싯레테'):
select pg_temp.add_case(7,'패싯레테1번','영어','level_test_completed',2);

-- Terminal case (registered)
select pg_temp.add_case(8,'패싯완료1번','수학','registered',4);

-- Scheduled visit appointment with hidden place on task 1 math track (id 4004)
insert into public.ops_registration_appointments(id,task_id,kind,scheduled_at,place,status,notification_revision)
values(pg_temp.oid_for(9990),pg_temp.oid_for(3001),'visit_consultation','2026-10-01 19:00+09','비밀방문장소','scheduled',1);
insert into public.ops_registration_consultations(id,track_id,appointment_id,mode,status,director_profile_id)
values(pg_temp.oid_for(9991),pg_temp.oid_for(4004),pg_temp.oid_for(9990),'visit','scheduled',pg_temp.oid_for(4));

set local role authenticated;
select pg_temp.as_actor(4);

-- 2-3. Inquiry subject='all', owner='all' facets (distinct task counts + untracked parent in all)
select is(
  pg_temp.stats_for(pg_temp.scope_for('inquiry','all','all','패싯공통'))#>'{facets,registrationSubject}',
  '[{"value":"all","label":"전체 과목","count":4},{"value":"영어","label":"영어","count":1},{"value":"수학","label":"수학","count":2},{"value":"과학","label":"과학","count":1}]'::jsonb,
  'inquiry subject facets count distinct tasks across all subjects including untracked parents in all'
);
select is(
  pg_temp.stats_for(pg_temp.scope_for('inquiry','all','all','패싯공통'))#>'{facets,registrationOwner}',
  '[{"value":"mine","label":"내 담당","count":2},{"value":"all","label":"전체","count":4},{"value":"english-1","label":"강부희","count":1},{"value":"english-2","label":"김민경","count":0},{"value":"english-3","label":"정보영","count":0},{"value":"math-1","label":"강정은","count":2},{"value":"math-2","label":"양소윤","count":0},{"value":"science-1","label":"김법균","count":1}]'::jsonb,
  'inquiry owner facets include mine, all, and all six named owners under subject=all'
);

-- 4-7. Selecting subject='수학' & owner='math-2' keeps full subject facets, scopes owner facets to math, and preserves total/byView
select is(
  pg_temp.stats_for(pg_temp.scope_for('inquiry','math-2','수학','패싯공통'))#>'{facets,registrationSubject}',
  '[{"value":"all","label":"전체 과목","count":4},{"value":"영어","label":"영어","count":1},{"value":"수학","label":"수학","count":2},{"value":"과학","label":"과학","count":1}]'::jsonb,
  'selecting subject and owner does not shrink sibling registrationSubject facets'
);
select is(
  pg_temp.stats_for(pg_temp.scope_for('inquiry','math-2','수학','패싯공통'))#>'{facets,registrationOwner}',
  '[{"value":"mine","label":"내 담당","count":2},{"value":"all","label":"전체","count":2},{"value":"math-1","label":"강정은","count":2},{"value":"math-2","label":"양소윤","count":0}]'::jsonb,
  'selecting subject=수학 scopes registrationOwner facets to mine, all, and math owners'
);
select is(
  pg_temp.stats_for(pg_temp.scope_for('inquiry','math-2','수학','패싯공통'))->>'total',
  '0',
  'selected total still reflects explicit subject and owner filter'
);
select is(
  pg_temp.stats_for(pg_temp.scope_for('inquiry','math-2','수학','패싯공통'))#>>'{byView,inquiry}',
  '2',
  'byView still reflects explicit subject filter'
);

-- 8. Explicit subject='영어' scopes owner facets to English owners
select is(
  pg_temp.stats_for(pg_temp.scope_for('inquiry','english-1','영어','패싯공통'))#>'{facets,registrationOwner}',
  '[{"value":"mine","label":"내 담당","count":0},{"value":"all","label":"전체","count":1},{"value":"english-1","label":"강부희","count":1},{"value":"english-2","label":"김민경","count":0},{"value":"english-3","label":"정보영","count":0}]'::jsonb,
  'selecting subject=영어 scopes registrationOwner facets to English owners'
);

-- 9. Explicit subject='과학' scopes owner facets to Science owner
select is(
  pg_temp.stats_for(pg_temp.scope_for('inquiry','all','과학','패싯공통'))#>'{facets,registrationOwner}',
  '[{"value":"mine","label":"내 담당","count":0},{"value":"all","label":"전체","count":1},{"value":"science-1","label":"김법균","count":1}]'::jsonb,
  'selecting subject=과학 scopes registrationOwner facets to Science owner'
);

-- 10-12. consultation_requested multi-subject task counts once in all, per-subject in facets, metrics unchanged
select is(
  pg_temp.stats_for(pg_temp.scope_for('consultation_requested','all','all','패싯상담'))#>'{facets,registrationSubject}',
  '[{"value":"all","label":"전체 과목","count":2},{"value":"영어","label":"영어","count":1},{"value":"수학","label":"수학","count":2},{"value":"과학","label":"과학","count":0}]'::jsonb,
  'consultation_requested subject facets count distinct tasks'
);
select is(
  pg_temp.stats_for(pg_temp.scope_for('consultation_requested','all','all','패싯상담'))#>'{facets,registrationOwner}',
  '[{"value":"mine","label":"내 담당","count":1},{"value":"all","label":"전체","count":2},{"value":"english-1","label":"강부희","count":1},{"value":"english-2","label":"김민경","count":0},{"value":"english-3","label":"정보영","count":0},{"value":"math-1","label":"강정은","count":1},{"value":"math-2","label":"양소윤","count":1},{"value":"science-1","label":"김법균","count":0}]'::jsonb,
  'consultation_requested owner facets match assigned directors'
);
select is(
  pg_temp.stats_for(pg_temp.scope_for('consultation_requested','math-2','all','패싯상담'))->'metrics',
  '{"consultationMine":1,"consultationAll":2}'::jsonb,
  'consultation metrics remain unchanged alongside facets'
);

-- 13-14. level_test_completed facets
select is(
  pg_temp.stats_for(pg_temp.scope_for('level_test_completed','all','all','패싯레테'))#>'{facets,registrationSubject}',
  '[{"value":"all","label":"전체 과목","count":1},{"value":"영어","label":"영어","count":1},{"value":"수학","label":"수학","count":0},{"value":"과학","label":"과학","count":0}]'::jsonb,
  'level_test_completed subject facets reflect matching tracks'
);
select is(
  pg_temp.stats_for(pg_temp.scope_for('level_test_completed','all','영어','패싯레테'))#>'{facets,registrationOwner}',
  '[{"value":"mine","label":"내 담당","count":0},{"value":"all","label":"전체","count":1},{"value":"english-1","label":"강부희","count":0},{"value":"english-2","label":"김민경","count":1},{"value":"english-3","label":"정보영","count":0}]'::jsonb,
  'level_test_completed owner facets reflect assigned director'
);

-- 15-16. Search scopes both subject and owner facets
select is(
  pg_temp.stats_for(pg_temp.scope_for('inquiry','all','all','패싯공통1번'))#>'{facets,registrationSubject}',
  '[{"value":"all","label":"전체 과목","count":1},{"value":"영어","label":"영어","count":1},{"value":"수학","label":"수학","count":1},{"value":"과학","label":"과학","count":0}]'::jsonb,
  'search narrows registrationSubject facets'
);
select is(
  pg_temp.stats_for(pg_temp.scope_for('inquiry','all','all','패싯공통1번'))#>'{facets,registrationOwner}',
  '[{"value":"mine","label":"내 담당","count":1},{"value":"all","label":"전체","count":1},{"value":"english-1","label":"강부희","count":1},{"value":"english-2","label":"김민경","count":0},{"value":"english-3","label":"정보영","count":0},{"value":"math-1","label":"강정은","count":1},{"value":"math-2","label":"양소윤","count":0},{"value":"science-1","label":"김법균","count":0}]'::jsonb,
  'search narrows registrationOwner facets'
);

-- 17-20. Terminal views return empty facets object
select is(
  pg_temp.stats_for(pg_temp.scope_for(v,'all','all','패싯완료'))->'facets',
  '{}'::jsonb,
  'terminal view '||v||' returns empty facets'
) from unnest(array['registered','not_registered','inquiry_only','completed']) v;

-- 21-22. Teacher isolation: hidden fields never leak via subject or owner facets
select pg_temp.as_actor(6);
select ok(
  not exists (
    select from unnest(array['비밀제목1','비밀메모1','01099998888','비밀방문장소']) q
    cross join lateral jsonb_array_elements(
      pg_temp.stats_for(pg_temp.scope_for('inquiry','all','all',q))#>'{facets,registrationSubject}'
    ) item
    where (item->>'count')::integer <> 0
  ),
  'teacher registrationSubject facets never leak hidden title, memo, phone, or visit place'
);
select ok(
  not exists (
    select from unnest(array['비밀제목1','비밀메모1','01099998888','비밀방문장소']) q
    cross join lateral jsonb_array_elements(
      pg_temp.stats_for(pg_temp.scope_for('inquiry','all','all',q))#>'{facets,registrationOwner}'
    ) item
    where (item->>'count')::integer <> 0
  ),
  'teacher registrationOwner facets never leak hidden title, memo, phone, or visit place'
);

select * from finish();
rollback;
