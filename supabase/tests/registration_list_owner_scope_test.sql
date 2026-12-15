-- Isolated fixtures only. Exercise the public entry points, including the teacher gateway.
begin;
select plan(194);
create function pg_temp.oid_for(i integer) returns uuid language sql immutable as $$
  select ('fee17610-0000-4000-8000-' || lpad(i::text,12,'0'))::uuid
$$;
create function pg_temp.scope_for(v text, o text default 'all', s text default 'all', q text default '')
returns jsonb language sql immutable as $$
  select jsonb_build_object('taskType','registration','view',v,'search',q,'statuses','[]'::jsonb,
    'consultationOwnerId',null,'registrationScope',jsonb_build_object('owner',o,'subject',s))
$$;
create function pg_temp.page_for(f jsonb, n integer default 1, size integer default 10)
returns jsonb language sql stable as $$
  select public.list_ops_task_numbered_page_v2('registration',f,n,size)
$$;
create function pg_temp.stats_for(f jsonb) returns jsonb language sql stable as $$
  select public.get_ops_task_list_stats_v2('registration',f)
$$;
create function pg_temp.as_actor(i integer) returns boolean language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.oid_for(i),'role','authenticated')::text,true) is not null
$$;

insert into auth.users(id,instance_id,aud,role,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
select pg_temp.oid_for(i),'00000000-0000-0000-0000-000000000000','authenticated','authenticated',
       'owner-scope-'||i||'@example.invalid',now(),'{}','{}',now(),now()
from generate_series(1,11) i;
insert into public.profiles(id,role,name,email)
select pg_temp.oid_for(i),case when i<=5 then 'admin' when i in (6,7) then 'teacher'
  when i=8 then 'assistant' when i=9 then 'viewer' else 'staff' end,
  '합성프로필'||i,'owner-scope-'||i||'@example.invalid'
from generate_series(1,11) i
on conflict(id) do update set role=excluded.role,name=excluded.name,email=excluded.email;
insert into public.teacher_catalogs(id,name,profile_id,subjects,is_visible,sort_order,dashboard_role)
select pg_temp.oid_for(i+100),label,pg_temp.oid_for(i),array[subj||'팀'],true,i,
       case when i=6 then 'teacher' else 'admin' end
from (values (1,'강부희','영어'),(2,'김민경','영어'),(3,'정보영','영어'),
             (4,'강정은','수학'),(5,'양소윤','수학'),(6,'김법균','과학')) as t(i,label,subj)
on conflict(profile_id) where profile_id is not null do update set
  name=excluded.name, subjects=excluded.subjects, is_visible=true, dashboard_role=excluded.dashboard_role;
update public.profiles p set teacher_catalog_id=c.id from public.teacher_catalogs c where c.profile_id=p.id and p.email like 'owner-scope-%@example.invalid';
insert into public.academic_subject_settings(subject,is_active,registration_create_enabled,grade_levels,sort_order,default_director_profile_id)
values ('과학',true,true,array['고1'],3,pg_temp.oid_for(6))
on conflict(subject) do update set is_active=true, default_director_profile_id=excluded.default_director_profile_id;

-- Entries 1..6 deliberately have a profile name different from the catalog label.
select ok(not p.prosecdef and p.provolatile='s'
  and p.proconfig @> array['search_path=""','TimeZone=Asia/Seoul','plan_cache_mode=auto']
  and has_function_privilege('authenticated',p.oid,'execute')
  and not has_function_privilege('anon',p.oid,'execute'),
  'scope helper keeps the fixed search path and allows plan reuse in nested RLS checks')
from pg_proc p where oid='dashboard_private.registration_list_scope_v2(jsonb,integer,integer,boolean)'::regprocedure;
select ok(bool_and(not p.prosecdef and has_function_privilege('authenticated',p.oid,'execute')
  and not has_function_privilege('anon',p.oid,'execute')) and count(*)=2,
  'both public V2 readers retain their existing invoker boundary')
from pg_proc p where oid in ('public.list_ops_task_numbered_page_v2(text,jsonb,integer,integer)'::regprocedure,
  'public.get_ops_task_list_stats_v2(text,jsonb)'::regprocedure);

insert into public.ops_tasks(id,title,type,status,priority,requested_by,student_name,updated_at)
select pg_temp.oid_for(1000+i),'제한제목','registration','requested','normal',pg_temp.oid_for(10),
  '합성대상'||i||'번',timestamptz '2026-01-01 12:00+09'
from generate_series(1,6) i;
insert into public.ops_registration_details(task_id,school_grade,school_name,request_note,parent_phone,student_phone)
select pg_temp.oid_for(1000+i),'고1','합성학교','제한메모','000-0000-1111','000-0000-2222' from generate_series(1,6) i;
insert into public.ops_registration_subject_tracks(id,task_id,subject,pipeline_status,workflow_status,workflow_revision,
  workflow_status_entered_at,director_profile_id,director_assignment_source,director_assigned_at)
select pg_temp.oid_for(2000+i),pg_temp.oid_for(1000+i),case when i<4 then '영어' when i<6 then '수학' else '과학' end,
  'inquiry','inquiry',1,now(),pg_temp.oid_for(i),'manual',now() from generate_series(1,6) i;

create function pg_temp.delivery_counts() returns jsonb language sql stable as $$
  select jsonb_build_array((select count(*) from dashboard_private.notification_deliveries),
    (select count(*) from public.ops_registration_messages))
$$;
create temp table before_reads on commit drop as select pg_temp.delivery_counts() as queues;
set local role authenticated;
select pg_temp.as_actor(10);
select lives_ok($$select pg_temp.page_for(pg_temp.scope_for('inquiry','english-1'))$$,
  'a staff member can select an owner on the inquiry page');
select lives_ok($$select pg_temp.stats_for(pg_temp.scope_for('inquiry','english-1'))$$,
  'the matching active stats accept the identical filter');
select is(
  (select jsonb_build_array(p->'totalCount',p#>'{rows,0,id}',p#>'{rows,0,registrationTracks,0,subject}',b->'total',
    b#>'{byView,inquiry}',b#>'{byStatus,requested}')
   from (select pg_temp.page_for(f) p,pg_temp.stats_for(f) b offset 0) reads),
  jsonb_build_array(1,pg_temp.oid_for(1000+i),subj,1,6,1),k||' uses its catalog link and leaves sibling counts intact')
from (values (1,'english-1','영어'),(2,'english-2','영어'),(3,'english-3','영어'),
  (4,'math-1','수학'),(5,'math-2','수학'),(6,'science-1','과학')) x(i,k,subj)
cross join lateral (select pg_temp.scope_for('inquiry',k) f) s;
select is(pg_temp.stats_for(pg_temp.scope_for('inquiry','english-1','영어'))#>>'{byView,inquiry}',
  '3','explicit subject restricts siblings while the selected owner does not');
select is(pg_temp.page_for(pg_temp.scope_for('inquiry','all','all','제한메모'))->>'totalCount',
  '6','staff retains authorized common-field search');
select is(pg_temp.page_for(pg_temp.scope_for('inquiry','all','all','합 성-대 상')) ->> 'totalCount',
  '6','existing case/space/hyphen search normalization');
select is(pg_temp.page_for(pg_temp.scope_for('inquiry','all','all')||'{"statuses":["done"]}')->>'totalCount',
  '0','status restriction precedes paging');
select is(pg_temp.stats_for(pg_temp.scope_for('inquiry')||'{"statuses":["done"]}')#>>'{byView,inquiry}',
  '0','status restriction precedes active badge counts');

-- Old callers and the cursor/V1 validation stay independent of the new contract.
select is(pg_temp.page_for(old),public.list_ops_task_numbered_page_v1('registration',old,1,10),
  'legacy inquiry still ignores an unrelated consultation owner')
from (select pg_temp.scope_for('inquiry')-'registrationScope'||jsonb_build_object('consultationOwnerId',pg_temp.oid_for(2)) old) s;
select throws_ok($$ select public.list_ops_task_numbered_page_v1('registration',pg_temp.scope_for('inquiry'),1,10) $$,
  '22023','ops_task_filters_invalid','V1 remains strict');
select throws_ok($$ select public.list_ops_task_numbered_page_v2('general',
  '{"taskType":"general","queue":"inbox","focus":"none","sort":"due","search":"","statuses":[],
    "requestedById":null,"requestedTeam":null,"assigneeId":null,"assigneeTeam":null,
    "registrationScope":{"subject":"all","owner":"all"}}',1,10) $$,
  '22023','ops_task_filters_invalid','other tasks are not opted in');
select throws_ok(format('select pg_temp.%I(%L::jsonb)',op,bad),'22023',null,op||' rejects invalid '||reason)
from (values ('page_for'),('stats_for')) r(op)
cross join lateral (select pg_temp.scope_for('inquiry') f) s
cross join lateral (values
  ('null object', f||'{"registrationScope":null}'),
  ('array',f||'{"registrationScope":[]}'),
  ('missing owner', f#-'{registrationScope,owner}'),
  ('missing subject',f#-'{registrationScope,subject}'),
  ('extra key',jsonb_set(f,'{registrationScope,other}','1')),
  ('non-string owner',jsonb_set(f,'{registrationScope,owner}','["mine"]')),
  ('non-string subject',jsonb_set(f,'{registrationScope,subject}','1')),
  ('null owner',pg_temp.scope_for('inquiry',null)),
  ('null subject',pg_temp.scope_for('inquiry','all',null)),
  ('unexpected owner',pg_temp.scope_for('inquiry','english-4')),
  ('profile id',pg_temp.scope_for('inquiry',pg_temp.oid_for(1)::text)),
  ('unknown subject',pg_temp.scope_for('inquiry','all','국어')),
  ('mismatched subject',pg_temp.scope_for('inquiry','science-1','영어')),
  ('non-null old owner',f||'{"consultationOwnerId":""}'),
  ('missing old owner',f-'consultationOwnerId'),
  ('extra outer key',f||'{"foo":true}'),
  ('null search',f||'{"search":null}'),
  ('wrong task',f||'{"taskType":"general"}'),
  ('invalid status',f||'{"statuses":[null]}'),
  ('null view',f||'{"view":null}'),
  ('unknown view',f||'{"view":"deleted"}')
) cases(reason,bad);
select throws_ok(format('select pg_temp.page_for(pg_temp.scope_for(''inquiry''),%L,%L)',n,size),
  '22023','ops_task_numbered_request_invalid','invalid page or size')
from (values(0,10),(null,20),(1,11),(1,null)) p(n,size);

-- No bypass of role checks or teacher redaction, including searches that would leak via counts.
select pg_temp.as_actor(1);
select is(pg_temp.page_for(pg_temp.scope_for('inquiry','mine'))->>'totalCount','1','admin reads own tracks');
select pg_temp.as_actor(6);
select is(pg_temp.page_for(pg_temp.scope_for('inquiry','mine')),pg_temp.page_for(pg_temp.scope_for('inquiry','science-1')),
  'teacher mine and the verified science link produce the same safe DTO');
select is(pg_temp.page_for(pg_temp.scope_for('inquiry','english-2'))#>>'{rows,0,id}',pg_temp.oid_for(1002)::text,
  'authenticated teacher uses the restricted common lookup, not a raw roster read');
select is(pg_temp.stats_for(pg_temp.scope_for('inquiry','english-1'))->>'total','1','teacher stats keep the same owner');
select is(pg_temp.page_for(pg_temp.scope_for('inquiry')),pg_temp.page_for(pg_temp.scope_for('inquiry')-'registrationScope'),
  'teacher projection for an unrestricted list is unchanged');
select ok(r->>'title'<>'제한제목' and r->>'memo'='' and r#>>'{registration,requestNote}'=''
  and r#>>'{registration,parentPhone}'='' and r#>>'{registration,studentPhone}'=''
  and r#>>'{registrationTracks,0,directorAssignmentSource}'=''
  and r#>'{registrationTracks,0,observationSummaryVisible}'='false'::jsonb,
  'the named teacher response is sanitized even for a different owner')
from (select pg_temp.page_for(pg_temp.scope_for('inquiry','english-1'))#>'{rows,0}' r offset 0) s;
select is(pg_temp.page_for(pg_temp.scope_for('inquiry','all','all',secret))->>'totalCount','0','teacher page excludes '||secret)
from (values ('제한제목'),('제한메모'),('00000001111'),('00000002222')) hidden(secret);
select is(pg_temp.stats_for(pg_temp.scope_for('inquiry','all','all',secret))->>'total','0','teacher stats exclude '||secret)
from (values ('제한제목'),('제한메모'),('00000001111'),('00000002222')) hidden(secret);
select throws_ok($$ select dashboard_private.registration_list_scope_v2(pg_temp.scope_for('inquiry'),1,10,false) $$,
  '42501','operational_common_read_forbidden','an authenticated teacher cannot invoke the raw helper');
select throws_ok($$ select pg_temp.stats_for(pg_temp.scope_for('inquiry','science-1','수학')) $$,
  '22023','ops_task_filters_invalid','teacher statistics also enforce strict scope');
reset role;
update auth.users set banned_until=now()+interval '1 day' where id in (pg_temp.oid_for(7),pg_temp.oid_for(11));
set local role authenticated;
select pg_temp.as_actor(7);
select throws_ok($$ select pg_temp.page_for(pg_temp.scope_for('inquiry')) $$,'42501','operational_common_read_forbidden','banned teacher denied');
select throws_ok($$ select pg_temp.stats_for(pg_temp.scope_for('inquiry')) $$,'42501','operational_common_read_forbidden','banned teacher stats denied');
select pg_temp.as_actor(8);
select throws_ok($$ select pg_temp.page_for(pg_temp.scope_for('inquiry')) $$,'42501','operational_common_read_forbidden','assistant denied');
select throws_ok($$ select pg_temp.stats_for(pg_temp.scope_for('inquiry')) $$,'42501','operational_common_read_forbidden','assistant stats denied');
select pg_temp.as_actor(9);
select throws_ok($$ select pg_temp.page_for(pg_temp.scope_for('inquiry')) $$,'42501','operational_common_read_forbidden','viewer page denied');
select throws_ok($$ select pg_temp.stats_for(pg_temp.scope_for('inquiry')) $$,'42501','operational_common_read_forbidden','viewer denied');
select pg_temp.as_actor(11);
select throws_ok($$ select pg_temp.page_for(pg_temp.scope_for('inquiry')) $$,'42501','operational_common_read_forbidden','banned staff denied');
select throws_ok($$ select pg_temp.stats_for(pg_temp.scope_for('inquiry')) $$,'42501','operational_common_read_forbidden','banned staff stats denied');
select set_config('request.jwt.claims','{}',true) is not null;
select throws_ok($$ select pg_temp.page_for(pg_temp.scope_for('inquiry')) $$,'42501','ops_task_auth_required','missing identity denied');
select throws_ok($$ select pg_temp.stats_for(pg_temp.scope_for('inquiry')) $$,'42501','ops_task_auth_required','missing identity stats denied');
select pg_temp.as_actor(10);
reset role;
select is(pg_temp.delivery_counts(),(select queues from before_reads),'role and scope reads leave delivery queues unchanged');

create function pg_temp.add_track(n integer, group_key text, subj text, stage text, director integer, archived boolean default false)
returns void language plpgsql as $$
declare
  k uuid := pg_temp.oid_for(3000+n);
  track uuid := pg_temp.oid_for(4000+n*3+case subj when '영어' then 0 when '수학' then 1 else 2 end);
begin
  insert into public.ops_tasks(id,title,type,status,priority,requested_by,student_name,updated_at)
  values(k,'합성','registration','requested','normal',pg_temp.oid_for(10),group_key||n||'번','2026-01-01 12:00+09')
  on conflict(id) do nothing;
  insert into public.ops_registration_details(task_id,school_grade,school_name) values(k,'고1','합성학교')
    on conflict(task_id) do nothing;
  if subj is null then return; end if;
  insert into public.ops_registration_subject_tracks(id,task_id,subject,pipeline_status,workflow_status,workflow_revision,
    workflow_status_entered_at,director_profile_id,director_assignment_source,director_assigned_at,
    observation_return_workflow_status,archived_at,archived_by)
  values(track,k,subj,case when stage='consultation_requested' then 'consultation_waiting' else 'inquiry' end,
    stage,1,now(),pg_temp.oid_for(director),case when director is not null then 'manual' end,
    case when director is not null then now() end,
    case when stage in ('observation_requested','observation_feedback_pending','observation_completed') then 'consultation_completed' end,
    case when archived then now() end,case when archived then pg_temp.oid_for(10) end);
end
$$;

-- Exact views as well as pre-split aggregates must use the same assigned track.
select pg_temp.add_track(i::integer,'단계표','수학',stage,4) from unnest(array[
  'inquiry','level_test_requested','level_test_completed','consultation_requested','consultation_completed',
  'waiting_new_class','waiting_next_opening','waiting_current_class','observation_booking_pending',
  'observation_requested','observation_feedback_pending','observation_completed','enrollment_requested',
  'payment_in_progress','registered','not_registered','inquiry_only'
]) with ordinality x(stage,i);
select pg_temp.add_track(i,'단계표','영어','inquiry',1) from generate_series(1,17) i;
select pg_temp.add_track(20,'교차표','영어','payment_in_progress',1);
select pg_temp.add_track(20,'교차표','수학','inquiry',4);
select pg_temp.add_track(21,'교차표','수학','payment_in_progress',1);
select pg_temp.add_track(22,'보관표','영어','inquiry',1,true);
select pg_temp.add_track(23,'보관표',null,null,null);
select pg_temp.add_track(24,'보관표','영어','inquiry',null);
select pg_temp.add_track(25,'보관표','영어','inquiry',1,true);
select pg_temp.add_track(25,'보관표','수학','registered',4);
select pg_temp.add_track(26,'상담표','영어','consultation_requested',1);
select pg_temp.add_track(26,'상담표','수학','consultation_requested',4);
select pg_temp.add_track(27,'상담표','수학','consultation_requested',5);
select pg_temp.add_track(28,'상담표','수학','consultation_requested',4);
insert into public.ops_registration_consultations(id,track_id,mode,status,director_profile_id,ready_at,ready_source)
select pg_temp.oid_for(9000+i),pg_temp.oid_for(4000+i),'phone','waiting',pg_temp.oid_for(d),
  timestamptz '2026-01-02 09:00+09'+minutes*interval '1 minute','inquiry'
from (values (78,1,50),(79,4,20),(82,5,10)) x(i,d,minutes);
insert into public.ops_registration_appointments(id,task_id,kind,scheduled_at,place,status,notification_revision)
values(pg_temp.oid_for(9990),pg_temp.oid_for(3020),'visit_consultation','2026-10-01 19:00+09','비공개장소','scheduled',1);
insert into public.ops_registration_consultations(id,track_id,appointment_id,mode,status,director_profile_id)
values(pg_temp.oid_for(9991),pg_temp.oid_for(4061),pg_temp.oid_for(9990),'visit','scheduled',pg_temp.oid_for(4));

set local role authenticated;
select pg_temp.as_actor(10);
with expected(v,n,history) as (values
  ('inquiry',1,false),('level_test_requested',1,false),('level_test_completed',1,false),
  ('consultation_requested',1,false),('consultation_completed',1,false),
  ('waiting_opening',2,false),('waiting_current_class',1,false),
  ('observation_requested',3,false),('observation_completed',1,false),
  ('enrollment',1,false),('payment',1,false),('registered',1,true),('not_registered',1,true),('inquiry_only',1,true),
  ('level_test',2,false),('waiting',3,false),('observation',4,false),('completed',3,true)
), reads as materialized (
  select *,pg_temp.page_for(f) p,case when not history then pg_temp.stats_for(f) end b
  from expected cross join lateral (select pg_temp.scope_for(v,'math-1','수학','단계표') f) filters
)
select ok(jsonb_array_length(p->'rows')=n
  and not exists(select from jsonb_array_elements(p->'rows') r
    where r#>>'{registrationTracks,0,subject}' is distinct from '수학'
       or jsonb_array_length(r->'registrationTracks')<>2)
  and case when history then p->'totalCount'='null'::jsonb and p->'hasNextPage'='false'::jsonb
    else not (p ? 'hasNextPage') and p->>'totalCount'=n::text and b->>'total'=n::text
      and b#>>'{byStatus,requested}'=n::text and b->'byView'->>v=n::text end,
  v||' filters before selecting the representative and preserves siblings')
from reads;
select is(pg_temp.stats_for(pg_temp.scope_for('completed','math-1','수학','단계표')) - 'byView',
  '{"total":null,"byStatus":{},"facets":{},"metrics":{"consultationMine":0,"consultationAll":0}}'::jsonb,
  'direct stats calls do not count terminal tasks');
select ok(not (pg_temp.stats_for(pg_temp.scope_for('inquiry'))->'byView' ?| array['completed','registered','not_registered','inquiry_only']),
  'no history badges');
select is(pg_temp.page_for(f)->>'totalCount','0',description||' page')
from (values
  ('wrong owner for the stage',pg_temp.scope_for('payment','math-1','all','교차표')),
  ('wrong subject for a valid owner',pg_temp.scope_for('payment','english-1','all','교차표21번')),
  ('sibling subject search',pg_temp.scope_for('payment','english-1','all','수학')),
  ('sibling director search',pg_temp.scope_for('payment','english-1','all','합성프로필4')),
  ('sibling visit search',pg_temp.scope_for('payment','english-1','all','비공개장소'))
) denied(description,f);
select is(pg_temp.stats_for(pg_temp.scope_for('payment','english-1','all',q))->>'total','0',
  'no sibling match in selected stats for '||q) from unnest(array['수학','합성프로필4','비공개장소']) q;
select is(pg_temp.page_for(pg_temp.scope_for('inquiry','math-1','수학','비공개장소'))->>'totalCount','1','authorized matching visit search');
select pg_temp.as_actor(6);
select is(pg_temp.page_for(pg_temp.scope_for('inquiry','math-1','수학','비공개장소'))->>'totalCount','0','teacher cannot search hidden visit place');
select is(pg_temp.stats_for(pg_temp.scope_for('inquiry','math-1','수학','비공개장소'))->>'total','0','teacher stats cannot search hidden visit place');
select pg_temp.as_actor(10);
select is(jsonb_build_array(pg_temp.page_for(f)->'totalCount',pg_temp.stats_for(f)->'total'),jsonb_build_array(n,n),
  'archive, unassigned and parent-only membership for '||o||'/'||s)
from (values ('all','all',3),('all','영어',1),('english-1','all',0),('mine','all',0)) x(o,s,n)
cross join lateral (select pg_temp.scope_for('inquiry',o,s,'보관표') f) y;
select is(pg_temp.stats_for(pg_temp.scope_for('inquiry','english-1','all','보관표'))#>>'{byView,inquiry}',
  '3','unassigned and untracked parents stay in unrestricted sibling counts');
select pg_temp.as_actor(4);
select is(pg_temp.stats_for(pg_temp.scope_for('consultation_requested','math-2','수학','상담표'))->'metrics',
  '{"consultationMine":2,"consultationAll":3}'::jsonb,'named selection does not redefine mine/all metrics');
select is(pg_temp.stats_for(pg_temp.scope_for('consultation_requested','all','all','상담표'))->>'total',
  '3','duplicate matching subjects count once');
select is(pg_temp.page_for(pg_temp.scope_for('consultation_requested','all','all','상담표'))#>>'{rows,1,registrationTracks,0,id}',
  pg_temp.oid_for(4079)::text,'earlier phone wins within a task, null readiness sorts last');
select is(pg_temp.page_for(pg_temp.scope_for('consultation_requested','english-1','all','상담표'))#>>'{rows,0,registrationTracks,0,id}',
  pg_temp.oid_for(4078)::text,'a faster sibling cannot replace the selected owner');
select is(pg_temp.page_for(pg_temp.scope_for('consultation_requested','all','all','합성프로필1'))#>>'{rows,0,registrationTracks,0,id}',
  pg_temp.oid_for(4078)::text,'a faster sibling cannot replace the search match');
select is(pg_temp.page_for(pg_temp.scope_for('consultation_requested','mine','all','상담표')),
  pg_temp.page_for(pg_temp.scope_for('consultation_requested','all','all','상담표')-'registrationScope'||
    jsonb_build_object('consultationOwnerId',pg_temp.oid_for(4))),'legacy consultation ownership remains compatible');
reset role;

-- Interleave a nonmatching track before every hit, with identical task timestamps.
-- For every page size there is exactly one final row. No skipped or repeated ids.
select pg_temp.add_track(100+v*200+i,'경계표','영어',case v when 0 then 'inquiry' else 'registered' end,
  case when i%2=0 then 3 else 2 end)
from generate_series(1,122) i cross join generate_series(0,1) v;
set local role authenticated;
select pg_temp.as_actor(10);
with sizes as (
  select v,size,n,pg_temp.scope_for(case when v=0 then 'inquiry' else 'registered' end,'english-3','all','경계표') f
  from generate_series(0,1) v cross join unnest(array[10,15,20]) size
  cross join lateral generate_series(1,60/size+2) n
), pages as materialized (
  select *,pg_temp.page_for(f,n,size) p from sizes
)
select ok(p->>'page'=n::text and p->>'pageSize'=size::text
  and array(select r->>'id' from jsonb_array_elements(p->'rows') r)
    =array(select pg_temp.oid_for(3100+v*200+2*i)::text from generate_series((n-1)*size+1,least(n*size,61)) i)
  and case when v=0 then p->>'totalCount'='61' and not p ? 'hasNextPage'
           else p->'totalCount'='null'::jsonb and p->'hasNextPage'=to_jsonb(n*size<61) end,
  (f->>'view')||' ordered IDs, size '||size||', page '||n)
from pages;
select is(pg_temp.stats_for(pg_temp.scope_for('inquiry','english-3','all','경계표'))->>'total','61',
  'active total is independent of page size');
select is(pg_temp.page_for(pg_temp.scope_for('registered','english-1','영어','경계표')),
  '{"rows":[],"page":1,"pageSize":10,"totalCount":null,"hasNextPage":false}'::jsonb,
  'zero history matches have no count and no next page');
select is(pg_temp.page_for(pg_temp.scope_for('registered','english-3','영어','경계표'),2147483647,20)->'rows',
  '[]'::jsonb,'largest legal page has bigint offset');
reset role;

-- Saved level facts outrank the raw requested state, even for named owner scopes.
select pg_temp.add_track(30,'저장표','영어','level_test_requested',2);
set local role authenticated;
do $fact$
declare
  task uuid := pg_temp.oid_for(3030);
  track uuid := pg_temp.oid_for(4090);
  booking jsonb;
  attempt uuid;
begin
  booking := public.save_registration_appointment_details_v1(null,task,'level_test',now()+interval '3 days',
    '합성',array[track],null,'owner-scope-level-book');
  select id into strict attempt from public.ops_registration_level_tests
   where track_id=track and appointment_id=(booking->>'appointmentId')::uuid;
  perform public.save_registration_level_test_result_v1(attempt,'completed','https://example.invalid/owner-proof',
    'owner-scope-level-save');
end
$fact$;
select is(pg_temp.page_for(pg_temp.scope_for('level_test_completed','english-2','all','저장표'))#>>'{rows,0,registrationTracks,0,workflowStatus}',
  'level_test_completed','saved status is used in scoped membership and projection');
select is(pg_temp.page_for(pg_temp.scope_for('level_test_requested','english-2','all','저장표'))->>'totalCount',
  '0','the saved result leaves the requested list');
select is(pg_temp.stats_for(pg_temp.scope_for('level_test_completed','english-2','all','저장표'))->>'total',
  '1','saved facts also drive counts');
reset role;

-- Rare match at the end of 2,001 candidates. No detail rows are needed for a
-- task-field hit. Each public page is called once, and only inquiry asks for stats.
insert into public.ops_tasks(id,type,title,student_name,status,priority,requested_by,updated_at)
select pg_temp.oid_for(100000+v*10000+i),'registration','합성 업무','광역표'||i||'번','requested','normal',
  pg_temp.oid_for(10),timestamptz '2026-02-01 12:00+09'-i*interval '1 second'
from generate_series(1,2001) i cross join generate_series(0,1) v;
insert into public.ops_registration_subject_tracks(id,task_id,subject,pipeline_status,workflow_status,workflow_revision,
  workflow_status_entered_at,director_profile_id,director_assignment_source,director_assigned_at)
select pg_temp.oid_for(200000+v*10000+i),pg_temp.oid_for(100000+v*10000+i),'영어',
  case when v=0 then 'inquiry' else 'registered' end,case when v=0 then 'inquiry' else 'registered' end,
  1,now(),pg_temp.oid_for(case when i=2001 then 1 else 2 end),'manual',now()
from generate_series(1,2001) i cross join generate_series(0,1) v;
set local role authenticated;
select pg_temp.as_actor(1);
with reads as materialized (
  select v,pg_temp.page_for(pg_temp.scope_for(view_key,'mine','영어','광역표')) p
  from (values(0,'inquiry'),(1,'registered')) views(v,view_key)
)
select ok(jsonb_array_length(p->'rows')=1 and p#>>'{rows,0,id}'=pg_temp.oid_for(102001+v*10000)::text
  and p#>>'{rows,0,registrationTracks,0,id}'=pg_temp.oid_for(202001+v*10000)::text
  and case when v=0 then p->>'totalCount'='1' and not p ? 'hasNextPage'
           else p->'totalCount'='null'::jsonb and p->'hasNextPage'='false'::jsonb end,
  'last of 2,001 is the only result on '||case v when 0 then 'active' else 'history' end||' page 1')
from reads;
select is(jsonb_build_array(b->'total',b#>'{byStatus,requested}',b#>'{byView,inquiry}'),jsonb_build_array(1,1,2001),
  'one active stats call separates the selected total from the candidate count')
from (select pg_temp.stats_for(pg_temp.scope_for('inquiry','mine','영어','광역표')) b offset 0) s;
select pg_temp.as_actor(10);
reset role;

-- Missing, hidden, ambiguous, mismatched and inactive links all fail closed.
update public.teacher_catalogs set is_visible=false where profile_id=pg_temp.oid_for(1);
update public.teacher_catalogs set profile_id=null where profile_id=pg_temp.oid_for(2);
insert into public.teacher_catalogs(name,subjects,is_visible,sort_order) values (' 정보영 ',array['영어팀'],true,18);
update public.profiles set role='staff' where id=pg_temp.oid_for(4);
update public.profiles set teacher_catalog_id=(select id from public.teacher_catalogs where profile_id=pg_temp.oid_for(4))
  where id=pg_temp.oid_for(5);
update public.academic_subject_settings set is_active=false where subject='과학';
set local role authenticated;
select throws_ok(format('select pg_temp.%I(pg_temp.scope_for(''inquiry'',%L))',op,k),
  '22023','registration_owner_unavailable',op||' rejects unresolved '||k)
from (values ('page_for'),('stats_for')) r(op)
cross join unnest(array['english-1','english-2','english-3','math-1','math-2','science-1']) k;
reset role;
update public.academic_subject_settings set is_active=true, default_director_profile_id=pg_temp.oid_for(5) where subject='과학';
set local role authenticated;
select throws_ok($$select pg_temp.page_for(pg_temp.scope_for('inquiry','science-1'))$$,
  '22023','registration_owner_unavailable','science requires the exact active default');
reset role;
update public.academic_subject_settings set default_director_profile_id=pg_temp.oid_for(6) where subject='과학';
update public.teacher_catalogs set subjects=array['영어팀'] where profile_id=pg_temp.oid_for(6);
set local role authenticated;
select throws_ok($$select pg_temp.page_for(pg_temp.scope_for('inquiry','science-1'))$$,
  '22023','registration_owner_unavailable','science requires the exact team');
reset role;

select * from finish();
rollback;
