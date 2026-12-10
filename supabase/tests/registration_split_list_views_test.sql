begin;
select no_plan();
set local timezone = 'Asia/Seoul';
set local statement_timeout = '30s';
set constraints all deferred;

insert into auth.users(id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('9a100000-0000-4000-8000-000000000001','00000000-0000-0000-0000-000000000000',
  'authenticated','authenticated','registration-list-split@example.invalid','',now(),'{"provider":"email"}','{}',now(),now());
insert into public.profiles(id,role,name,email)
values ('9a100000-0000-4000-8000-000000000001','staff','합성 관리','registration-list-split@example.invalid')
on conflict(id) do update set role=excluded.role;

create temp table split_tracks(n int, subject text, pipeline text, workflow text, waiting text);
insert into split_tracks select n,'영어','waiting',
  case when n % 2 = 1 then 'waiting_new_class' else 'waiting_next_opening' end,
  case when n % 2 = 1 then 'current_term_opening' else 'next_term_opening' end
from generate_series(1,22) n;
insert into split_tracks values
  (1,'수학','waiting','waiting_next_opening','next_term_opening'), -- same case must count once
  (2,'수학','waiting','waiting_current_class','current_class'), -- same case, other tab
  (23,'영어','waiting','waiting_current_class','current_class'),
  (24,'영어','registered','registered',''),
  (24,'수학','not_registered','not_registered',''),
  (25,'영어','inquiry_closed','inquiry_only',''),
  (26,'영어','inquiry','observation_booking_pending','');

insert into public.ops_tasks(id,title,type,status,priority,requested_by,student_name)
select md5('split-list-case-'||n)::uuid,'split-list-fixture','registration','requested','normal',
 '9a100000-0000-4000-8000-000000000001','split-list-fixture '||n
from (select distinct n from split_tracks) r;
insert into public.ops_registration_details(task_id)
select md5('split-list-case-'||n)::uuid from (select distinct n from split_tracks) r;
insert into public.ops_registration_subject_tracks(id,task_id,subject,pipeline_status,workflow_status,workflow_revision,waiting_kind)
select md5('split-list-track-'||n||subject)::uuid,md5('split-list-case-'||n)::uuid,subject,pipeline,workflow,1,nullif(waiting,'')
from split_tracks;

create function pg_temp.split_filter(v text)
returns jsonb language sql stable set search_path='' as $fn$
  select jsonb_build_object('taskType','registration','search','split-list-fixture',
    'statuses','[]'::jsonb,'view',v,'consultationOwnerId',null);
$fn$;
create function pg_temp.split_page(v text, p int default 1)
returns jsonb language sql stable set search_path='' as $fn$
  select public.list_ops_task_numbered_page_v1('registration',pg_temp.split_filter(v),p,20);
$fn$;
select set_config('request.jwt.claims','{"sub":"9a100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select set_config('request.jwt.claim.sub','9a100000-0000-4000-8000-000000000001',true);
set local role authenticated;

select is((pg_temp.split_page('waiting_opening')->>'totalCount')::int,22,'both historical opening states count once per case');
select is(jsonb_array_length(pg_temp.split_page('waiting_opening')->'rows'),20,'opening first page has 20 selected by server');
select is(jsonb_array_length(pg_temp.split_page('waiting_opening',2)->'rows'),2,'opening second page has its remaining two cases');
select is((pg_temp.split_page('waiting_current_class')->>'totalCount')::int,2,'only current-class waiting cases match');
select is((pg_temp.split_page('waiting')->>'totalCount')::int,23,'old waiting links still return the union with dedup');
select is((pg_temp.split_page('registered')->>'totalCount')::int,1,'only registered cases match');
select is((pg_temp.split_page('not_registered')->>'totalCount')::int,1,'only unregistered cases match, independently of registered sibling');
select is((pg_temp.split_page('inquiry_only')->>'totalCount')::int,1,'only inquiry-only cases match');
select is((pg_temp.split_page('completed')->>'totalCount')::int,2,'old completed links still combine closed cases with dedup');
select is((pg_temp.split_page('observation')->>'totalCount')::int,1,'observation booking pending remains in its existing view');
select is((pg_temp.split_page('inquiry')->>'totalCount')::int,0,'inquiry and inquiry-only do not overlap');
select is((public.list_ops_task_numbered_page_v1('registration',
  pg_temp.split_filter('waiting_opening') || '{"search":"수학"}',1,20)->>'totalCount')::int,
  1,'alternate-subject search matches only the opening track rather than the current-class sibling');
select is((public.list_ops_task_numbered_page_v1('registration',
  pg_temp.split_filter('waiting_current_class') || '{"search":"수학"}',1,20)->>'totalCount')::int,
  1,'the same subject search in current wait matches its own case only');
select is(
 (public.get_ops_task_list_stats_v1('registration',pg_temp.split_filter('waiting_opening'))->'byView')
  - array['inquiry','level_test','consultation_requested','consultation_completed','observation','enrollment','payment'],
 '{"waiting_opening":22,"waiting_current_class":2,"waiting":23,"registered":1,"not_registered":1,"inquiry_only":1,"completed":2}'::jsonb,
 'split counts exactly match numbered pages and preserve legacy badges');
select throws_ok(
 $$select pg_temp.split_page('unknown')$$,'22023','ops_task_filters_invalid','unrecognized workflow view still rejected');
reset role;
select * from finish();
rollback;
