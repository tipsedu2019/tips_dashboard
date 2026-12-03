begin;
select no_plan();

set local timezone = 'Asia/Seoul';
set local statement_timeout = '30s';
set local lock_timeout = '5s';

select has_function(
  'public',
  'get_dashboard_statistics_sources_v1',
  array['text', 'text', 'text', 'date', 'date'],
  'statistics aggregate RPC exists'
);
select volatility_is(
  'public',
  'get_dashboard_statistics_sources_v1',
  array['text', 'text', 'text', 'date', 'date'],
  'stable',
  'statistics aggregate RPC is stable'
);

select ok(
  not (
    select function_row.prosecdef
    from pg_catalog.pg_proc function_row
    where function_row.oid =
      'public.get_dashboard_statistics_sources_v1(text,text,text,date,date)'::pg_catalog.regprocedure
  ),
  'statistics aggregate RPC is security invoker'
);
select ok(
  (
    select function_row.proconfig in (array['search_path=']::text[], array['search_path=""']::text[])
    from pg_catalog.pg_proc function_row
    where function_row.oid =
      'public.get_dashboard_statistics_sources_v1(text,text,text,date,date)'::pg_catalog.regprocedure
  ),
  'statistics aggregate RPC has an empty search_path'
);

with expected(function_signature) as (
  values
    ('public.get_dashboard_statistics_sources_v1(text,text,text,date,date)'::text),
    ('public.list_dashboard_statistics_student_roster_v1(text,text,text,text,text,text,uuid,integer)'::text),
    ('public.list_dashboard_statistics_class_group_v1(text,text,text,text,text,uuid,integer)'::text),
    ('public.list_dashboard_statistics_class_roster_v1(uuid,text,uuid,integer)'::text)
)
select ok(
  pg_catalog.has_function_privilege('authenticated', function_signature, 'EXECUTE')
    and not pg_catalog.has_function_privilege('anon', function_signature, 'EXECUTE')
    and not exists (
      select 1
      from pg_catalog.pg_proc function_row
      cross join lateral pg_catalog.aclexplode(
        coalesce(function_row.proacl, pg_catalog.acldefault('f', function_row.proowner))
      ) acl
      where function_row.oid = function_signature::pg_catalog.regprocedure
        and acl.grantee = 0
        and acl.privilege_type = 'EXECUTE'
    ),
  function_signature || ' is authenticated-only'
)
from expected;

select is(
  (
    select namespace_row.nspname || '.' || collation_row.collname
    from pg_catalog.pg_collation collation_row
    join pg_catalog.pg_namespace namespace_row
      on namespace_row.oid = collation_row.collnamespace
    where namespace_row.nspname = 'dashboard_private'
      and collation_row.collname = 'ko_numeric'
      and collation_row.collprovider = 'i'
      and collation_row.collisdeterministic
      and coalesce(
        pg_catalog.to_jsonb(collation_row) ->> 'colllocale',
        pg_catalog.to_jsonb(collation_row) ->> 'colliculocale',
        pg_catalog.to_jsonb(collation_row) ->> 'collcollate'
      ) in ('ko-u-kn', 'ko-u-kn-true')
  ),
  'dashboard_private.ko_numeric',
  'Korean numeric collation is deterministic and exact'
);

select throws_ok(
  $$select public.get_dashboard_statistics_sources_v1('', null, null, null, null)$$,
  '22023',
  'dashboard_statistics_request_invalid',
  'empty tab is rejected'
);
select throws_ok(
  $$select public.get_dashboard_statistics_sources_v1('unknown', null, null, null, null)$$,
  '22023',
  'dashboard_statistics_request_invalid',
  'unknown tab is rejected'
);
select throws_ok(
  $$select public.get_dashboard_statistics_sources_v1('schedule_conflicts', 'all', null, current_date, current_date + 90)$$,
  '22023',
  'dashboard_statistics_request_invalid',
  'academy-wide conflicts reject subject filters'
);
select throws_ok(
  $$select public.get_dashboard_statistics_sources_v1('overview', 'all', 'all', current_date, current_date + 90)$$,
  '22023',
  'dashboard_statistics_request_invalid',
  'snapshot tabs reject date filters'
);
select throws_ok(
  $$select public.get_dashboard_statistics_sources_v1('textbooks', 'all', null, current_date - 30, current_date)$$,
  '22023',
  'dashboard_statistics_date_range_invalid',
  'textbook range outside the exact preset is rejected'
);

-- Real parity fixtures: 31 roster students, duplicate JSON ids, inferred grades,
-- weekly overlaps, two exam rules, and one class hidden by an authenticated RLS policy.
insert into public.academic_schools(id, name, category)
values
  ('86200000-0000-4000-8000-000000000601', '통계검증고', 'high'),
  ('86200000-0000-4000-8000-000000000602', '통계검증중', 'middle');

insert into public.students(
  id, name, uid, school, grade, contact, parent_contact, status,
  class_ids, waitlist_class_ids
)
select
  ('86200000-0000-4000-8000-' || pg_catalog.lpad(series_value::text, 12, '0'))::uuid,
  '통계 학생 ' || series_value,
  'statistics-fixture-' || series_value,
  '통계검증고',
  '고3',
  '0108' || pg_catalog.lpad(series_value::text, 7, '0'),
  '0109' || pg_catalog.lpad(series_value::text, 7, '0'),
  '재원',
  pg_catalog.jsonb_build_array('86200000-0000-4000-8000-000000000301'),
  '[]'::jsonb
from pg_catalog.generate_series(1, 31) series_value;

insert into public.students(
  id, name, uid, school, grade, contact, parent_contact, status,
  class_ids, waitlist_class_ids
)
values
  (
    '86200000-0000-4000-8000-000000000041', '추론 고등학생',
    'statistics-inferred-high', '통계검증고', '고1', 'fixture-contact-b-01070020002', 'fixture-contact-c-01070030002', '재원',
    pg_catalog.jsonb_build_array('86200000-0000-4000-8000-000000000306'), '[]'::jsonb
  ),
  (
    '86200000-0000-4000-8000-000000000042', '추론 중학생',
    'statistics-inferred-middle', '통계검증중', '중3', 'fixture-contact-d-01070040003', 'fixture-contact-e-01070050003', '재원',
    pg_catalog.jsonb_build_array(
      '86200000-0000-4000-8000-000000000306',
      '86200000-0000-4000-8000-000000000307'
    ),
    '[]'::jsonb
  ),
  (
    '86200000-0000-4000-8000-000000000043', '다른 학년 학생',
    'statistics-other-grade', '통계검증고', '고2', 'fixture-contact-f-01070060004', 'fixture-contact-g-01070070004', '재원',
    pg_catalog.jsonb_build_array('86200000-0000-4000-8000-000000000305'), '[]'::jsonb
  ),
  (
    '86200000-0000-4000-8000-000000000044', '학년 미정 학생',
    'statistics-missing-grade', '통계검증고', '', 'fixture-contact-h-01070080005', 'fixture-contact-i-01070090005', '재원',
    pg_catalog.jsonb_build_array('86200000-0000-4000-8000-000000000305'), '[]'::jsonb
  );

insert into public.academic_subject_settings(subject,is_active,registration_create_enabled,grade_levels,sort_order)
values ('과학',true,true,array['고1','고2','고3'],30)
on conflict (subject) do update set is_active=true;
insert into public.academic_subject_areas(subject,area_key,label,sort_order,is_active)
values ('과학','physics','물리학',20,true)
on conflict (subject,area_key) do update set is_active=true,label=excluded.label,sort_order=excluded.sort_order;

-- Production can contain legacy science rows created before the taxonomy check
-- was added NOT VALID; drop it only inside this rolled-back fixture to preserve
-- that parity case without weakening the candidate migration.
alter table public.classes drop constraint classes_science_taxonomy_check;

insert into public.classes(
  id, name, class_type, subject, subject_area_key, grade, teacher, schedule, room,
  capacity, fee, status, student_ids, waitlist_ids, textbook_ids,
  lessons, schedule_plan
)
select
  '86200000-0000-4000-8000-000000000301'::uuid, '통계검증 고3', '정규',
  '과학', 'physics', '고3', '통계검증 선생님', '월수 10:00-11:00', '통계 1강',
  40, 100000, '수업 진행 중',
  (select pg_catalog.jsonb_agg(student.id::text order by student.id)
   from public.students student where student.uid like 'statistics-fixture-%')
    || pg_catalog.jsonb_build_array('86200000-0000-4000-8000-000000000001'),
  pg_catalog.jsonb_build_array(
    '86200000-0000-4000-8000-000000000031',
    '86200000-0000-4000-8000-000000000031'
  ),
  '[]'::jsonb, '[]'::jsonb, '{}'::jsonb
union all
select
  '86200000-0000-4000-8000-000000000302', '통계 RLS 숨김', '정규',
  '과학', 'physics', '고3', '통계검증 선생님', '화 10:00-11:00', '통계 2강',
  10, 100000, '수업 진행 중',
  pg_catalog.jsonb_build_array('86200000-0000-4000-8000-000000000001'),
  '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb
union all
select
  '86200000-0000-4000-8000-000000000303', '주간 충돌 A', '정규',
  '수학', null, '고3', '충돌 선생님', '월 09:00-11:00', '충돌강의실',
  10, 100000, '수업 진행 중', '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb
union all
select
  '86200000-0000-4000-8000-000000000304', '주간 충돌 B', '정규',
  '수학', null, '고3', '충돌 선생님', '월 10:00-12:00', '충돌강의실',
  10, 100000, '수업 진행 중', '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb
union all
select
  '86200000-0000-4000-8000-000000000305', '시험 충돌 영어', '정규',
  '영어', null, null, '시험 선생님', '화 18:00-20:00', '시험강의실',
  10, 100000, '수업 진행 중',
  pg_catalog.jsonb_build_array(
    '86200000-0000-4000-8000-000000000001',
    '86200000-0000-4000-8000-000000000002',
    '86200000-0000-4000-8000-000000000002',
    '86200000-0000-4000-8000-000000000043',
    '86200000-0000-4000-8000-000000000044'
  ),
  '[]'::jsonb, '[]'::jsonb, '[]'::jsonb,
  pg_catalog.jsonb_build_object('sessions', pg_catalog.jsonb_build_array(
    pg_catalog.jsonb_build_object(
      'date', (current_date + 10)::text,
      'sessionNumber', 1,
      'scheduleState', 'active'
    ),
    pg_catalog.jsonb_build_object(
      'date', (current_date + 30)::text,
      'sessionNumber', 2,
      'scheduleState', 'active'
    ),
    pg_catalog.jsonb_build_object(
      'date', (current_date + 39)::text,
      'sessionNumber', 3,
      'scheduleState', 'active'
    )
  ))
union all
select
  '86200000-0000-4000-8000-000000000306', '통계 추론 중2', '정규',
  '과학', 'physics', null, '추론 선생님', '목 17:00-18:00', '통계 3강',
  10, 100000, '수업 진행 중',
  pg_catalog.jsonb_build_array(
    '86200000-0000-4000-8000-000000000041',
    '86200000-0000-4000-8000-000000000042'
  ),
  '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb
union all
select
  '86200000-0000-4000-8000-000000000307', '직접 학사 과학', '정규',
  '과학', 'physics', '중3', '학사 선생님', '금 17:00-18:00', '통계 4강',
  10, 100000, '수업 진행 중',
  pg_catalog.jsonb_build_array('86200000-0000-4000-8000-000000000042'),
  '[]'::jsonb, '[]'::jsonb, '[]'::jsonb,
  pg_catalog.jsonb_build_object('sessions', pg_catalog.jsonb_build_array(
    pg_catalog.jsonb_build_object(
      'date', (current_date + 20)::text,
      'sessionNumber', 1,
      'scheduleState', 'active'
    )
  ));

insert into public.academic_events(id, title, date, type, grade, note, school_id)
values
  (
    '86200000-0000-4000-8000-000000000501', '통계검증 시험기간',
    current_date + 10, '시험기간', '고3', 'statistics pgTAP',
    '86200000-0000-4000-8000-000000000601'
  ),
  (
    '86200000-0000-4000-8000-000000000502', '통계검증 과학 시험일',
    current_date + 20, '과학시험일', '중2, 중3', 'subject event parity',
    '86200000-0000-4000-8000-000000000602'
  ),
  (
    '86200000-0000-4000-8000-000000000503', '통계검증 비시험 상세',
    current_date + 40, '체험학습', '고3', 'detail rows do not type-filter',
    '86200000-0000-4000-8000-000000000601'
  );

insert into public.academic_event_exam_details(
  id, academic_event_id, school_id, grade, subject, exam_date, exam_date_status, sort_order
)
values
  (
    '86200000-0000-4000-8000-000000000511',
    '86200000-0000-4000-8000-000000000501',
    '86200000-0000-4000-8000-000000000601',
    null, '영어', current_date + 10, 'exact', 1
  ),
  (
    '86200000-0000-4000-8000-000000000512',
    '86200000-0000-4000-8000-000000000501',
    '86200000-0000-4000-8000-000000000601',
    '고2, 고3', '수학', current_date + 11, 'exact', 2
  ),
  (
    '86200000-0000-4000-8000-000000000513',
    '86200000-0000-4000-8000-000000000503',
    '86200000-0000-4000-8000-000000000601',
    '고3', '영어', current_date + 40, 'exact', 3
  );

insert into public.academic_exam_days(
  id, school_id, grade, subject, exam_date, label, note, sort_order
)
values
  (
    '86200000-0000-4000-8000-000000000521',
    '86200000-0000-4000-8000-000000000601', '고2, 고3', '수학',
    current_date + 31, 'legacy 수학 시험', 'fallback parity', 1
  ),
  (
    '86200000-0000-4000-8000-000000000522',
    '86200000-0000-4000-8000-000000000601', '고3', '수학',
    current_date + 40, 'legacy suppressed by modern detail date', 'fallback date precedence', 2
  );

select is(
  dashboard_private.dashboard_statistics_weekly_minutes_v1('월수 10:00-11:00'),
  120,
  'weekly minutes expands one time range across multiple schedule days'
);
select is(
  dashboard_private.dashboard_statistics_weekly_minutes_v1('10:00-11:00'),
  60,
  'weekly minutes preserves the legacy dayless range fallback'
);
select is(
  dashboard_private.dashboard_statistics_distinct_jsonb_count_v1('["a", "a", "b"]'::jsonb),
  2,
  'student and waitlist JSON ids are deduplicated before counts'
);
select is(
  dashboard_private.dashboard_statistics_textbook_active_v1('사용중'), true,
  'legacy 사용중 is active'
);
select is(
  dashboard_private.dashboard_statistics_textbook_active_v1('미사용'), false,
  'legacy 미사용 is inactive'
);
select is(
  dashboard_private.dashboard_statistics_inferred_grade_labels_v1('고3', '중2 반', array['고1']),
  array['고3']::text[],
  'direct grade wins over class-name and student grades'
);
select is(
  dashboard_private.dashboard_statistics_inferred_grade_labels_v1(null, '중2 반', array['고1']),
  array['고1', '중2']::text[],
  'name and enrolled grades are combined when direct grade is absent'
);
select is(
  dashboard_private.dashboard_statistics_inferred_grade_labels_v1(null, '이름 미정', array['고1']),
  array['고1']::text[],
  'student grade is the final inference source'
);

select ok(
  pg_catalog.strpos(
    pg_catalog.pg_get_functiondef('public.get_dashboard_statistics_sources_v1(text,text,text,date,date)'::pg_catalog.regprocedure),
    'list_dashboard_statistics_student_roster_v1'
  ) = 0,
  'aggregate does not execute drilldown RPCs'
);
select ok(
  pg_catalog.strpos(
    pg_catalog.pg_get_functiondef('public.get_dashboard_statistics_sources_v1(text,text,text,date,date)'::pg_catalog.regprocedure),
    'list_dashboard_statistics_class_group_v1'
  ) = 0,
  'aggregate does not execute class drilldown RPCs'
);

-- These pre-existing legacy fixtures intentionally include overlapping or incomplete
-- schedules. Seal only the fixture baseline; all guards remain active for assertions.
update dashboard_private.timetable_operating_write_baselines
set reference=dashboard_private.read_timetable_operating_reference_v1()
where transaction_id=txid_current();
set constraints all immediate;

do $fixture_policy$
declare
  policy_row record;
begin
  for policy_row in
    select policyname
    from pg_catalog.pg_policies
    where schemaname = 'public'
      and tablename = 'classes'
      and cmd in ('SELECT', 'ALL')
  loop
    execute pg_catalog.format('drop policy %I on public.classes', policy_row.policyname);
  end loop;
end;
$fixture_policy$;

alter table public.classes enable row level security;
create policy dashboard_statistics_fixture_classes_select
on public.classes for select to authenticated
using (id <> '86200000-0000-4000-8000-000000000302'::uuid);

-- Authenticated snapshot reads and the later task-link checks share this user.
insert into auth.users(id, aud, role, email, raw_app_meta_data, raw_user_meta_data)
values ('86200000-0000-4000-8000-000000000901', 'authenticated', 'authenticated',
  'statistics-conflict-contract@runtime.invalid', '{}'::jsonb, '{}'::jsonb);
insert into public.profiles(id, role, name, email)
values ('86200000-0000-4000-8000-000000000901', 'admin', '통계 계약 검증',
  'statistics-conflict-contract@runtime.invalid')
on conflict (id) do update set role = excluded.role;
select set_config('request.jwt.claim.sub', '86200000-0000-4000-8000-000000000901', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claims', '{"sub":"86200000-0000-4000-8000-000000000901","role":"authenticated"}', true);
set local role authenticated;

select is(
  pg_catalog.jsonb_array_length(
    public.list_dashboard_statistics_student_roster_v1(
      'science', 'high', 'grade', '고3', null, null, null, 30
    ) -> 'rows'
  ),
  30,
  '31 rows read and 30 returned'
);
select is(
  (
    public.list_dashboard_statistics_student_roster_v1(
      'science', 'high', 'grade', '고3', null, null, null, 30
    ) ->> 'hasMore'
  )::boolean,
  true,
  '31-row fixture reports hasMore'
);
select is(
  public.list_dashboard_statistics_student_roster_v1(
    'science', 'high', 'grade', '고3', null, null, null, 30
  ) #>> '{nextCursor,sortValue}',
  '통계 학생 30',
  'normalized-name cursor parity ends the first page at student 30'
);
with first_page as (
  select public.list_dashboard_statistics_student_roster_v1(
    'science', 'high', 'grade', '고3', null, null, null, 30
  ) as payload
), second_page as (
  select public.list_dashboard_statistics_student_roster_v1(
    'science', 'high', 'grade', '고3',
    null,
    first_page.payload #>> '{nextCursor,sortValue}',
    (first_page.payload #>> '{nextCursor,id}')::uuid,
    30
  ) as payload
  from first_page
)
select is(
  pg_catalog.jsonb_array_length(second_page.payload -> 'rows'),
  1,
  'cursor reads the remaining 31st row exactly once'
)
from second_page;

select is(
  pg_catalog.jsonb_array_length(
    public.list_dashboard_statistics_class_group_v1(
      'science', 'high', 'teacher', '통계검증 선생님', null, null, 30
    ) -> 'rows'
  ),
  1,
  'RLS-hidden statistics rows are excluded by the security-invoker class drilldown'
);

select is(
  (
    select pg_catalog.jsonb_array_length(class.student_ids)
      - pg_catalog.count(distinct enrolled.student_id)
    from public.classes class
    cross join lateral pg_catalog.jsonb_array_elements_text(class.student_ids) enrolled(student_id)
    where class.id = '86200000-0000-4000-8000-000000000301'
    group by class.student_ids
  ),
  1::bigint,
  'registered duplicate id is present in class 301 source'
);

select is(
  public.get_dashboard_statistics_sources_v1(
    'students_classes', 'science', 'high', null, null
  ) #>> '{summary,registeredEnrollmentCount}',
  '33',
  'registered aggregate count deduplicates class 301 source'
);

with payload as (
  select public.get_dashboard_statistics_sources_v1(
    'students_classes', 'science', 'high', null, null
  ) as value
)
select is(
  (
    select group_row.value ->> 'enrollmentCount'
    from payload
    cross join lateral pg_catalog.jsonb_array_elements(
      payload.value #> '{classGroups,byTeacher}'
    ) group_row(value)
    where group_row.value ->> 'key' = '통계검증 선생님'
  ),
  '31',
  'class group count matches deduplicated class 301 source'
);

with first_page as (
  select public.list_dashboard_statistics_class_roster_v1(
    '86200000-0000-4000-8000-000000000301', null, null, 30
  ) as payload
), second_page as (
  select public.list_dashboard_statistics_class_roster_v1(
    '86200000-0000-4000-8000-000000000301',
    first_page.payload #>> '{nextCursor,sortValue}',
    (first_page.payload #>> '{nextCursor,id}')::uuid,
    30
  ) as payload
  from first_page
), roster_ids as (
  select row_value ->> 'id' as student_id
  from first_page
  cross join lateral pg_catalog.jsonb_array_elements(first_page.payload -> 'rows') row_value
  union all
  select row_value ->> 'id'
  from second_page
  cross join lateral pg_catalog.jsonb_array_elements(second_page.payload -> 'rows') row_value
)
select ok(
  (select pg_catalog.count(*) = 31 and pg_catalog.count(distinct student_id) = 31 from roster_ids),
  'class roster drilldown deduplicates class 301 source'
);

with payload as (
  select public.get_dashboard_statistics_sources_v1(
    'students_classes', 'science', 'all', null, null
  ) as value
), aggregate_grade as (
  select group_row.value
  from payload
  cross join lateral pg_catalog.jsonb_array_elements(
    payload.value #> '{classGroups,byGrade}'
  ) group_row(value)
  where group_row.value ->> 'key' = '중2'
), drilldown as (
  select public.list_dashboard_statistics_class_group_v1(
    'science', 'all', 'grade', '중2', null, null, 30
  ) as value
)
select ok(
  (select value ->> 'classCount' = '1' from aggregate_grade)
    and (select pg_catalog.jsonb_array_length(value -> 'rows') = 1 from drilldown)
    and (select value #>> '{rows,0,id}' = '86200000-0000-4000-8000-000000000306' from drilldown),
  'inferred grade aggregate and drilldown stay in parity'
);

select ok(
  (
    select pg_catalog.octet_length(
      public.get_dashboard_statistics_sources_v1('overview', 'all', 'all', null, null)::text
    )
  ) <= 204800,
  'overview fixture payload stays under 200 KiB'
);
select ok(
  (
    select pg_catalog.octet_length(
      public.get_dashboard_statistics_sources_v1('students_classes', 'all', 'all', null, null)::text
    )
  ) <= 204800,
  'students/classes fixture payload stays under 200 KiB'
);
select ok(
  (
    select pg_catalog.octet_length(
      public.get_dashboard_statistics_sources_v1(
        'schedule_conflicts', null, null, current_date, current_date + 400
      )::text
    )
  ) <= 204800,
  '400-day academy-wide conflict parity payload stays under 200 KiB'
);
select ok(
  (
    select pg_catalog.octet_length(
      public.get_dashboard_statistics_sources_v1(
        'textbooks', 'all', null, current_date - 89, current_date
      )::text
    )
  ) <= 204800,
  'textbooks fixture payload stays under 200 KiB'
);

select ok(
  not (
    public.get_dashboard_statistics_sources_v1(
      'students_classes', 'all', 'all', null, null
    )::text ~ 'studentRoster|classSummaries|parent_contact|contact'
  ),
  'aggregate excludes rosters, class summaries, and contact fields'
);

select ok(
  public.get_dashboard_statistics_sources_v1(
    'schedule_conflicts', null, null, current_date, current_date + 400
  ) ?& array['range', 'teacherConflicts', 'classroomConflicts', 'examConflicts'],
  '400-day academy-wide conflict parity exposes the exact conflict branches'
);

with payload as (
  select public.get_dashboard_statistics_sources_v1(
    'schedule_conflicts', null, null, current_date, current_date + 400
  ) as value
)
select is(
  (
    select pg_catalog.count(*)
    from payload
    cross join lateral pg_catalog.jsonb_array_elements(payload.value -> 'teacherConflicts') conflict(value)
    where conflict.value -> 'classIds' ? '86200000-0000-4000-8000-000000000303'
      and conflict.value -> 'classIds' ? '86200000-0000-4000-8000-000000000304'
      and conflict.value #>> '{source,overlapStart}' = '10:00'
      and conflict.value #>> '{source,overlapEnd}' = '11:00'
  ),
  1::bigint,
  '400-day academy-wide conflict parity returns the exact teacher overlap once'
);

with payload as (
  select public.get_dashboard_statistics_sources_v1(
    'schedule_conflicts', null, null, current_date, current_date + 400
  ) as value
)
select is(
  (
    select pg_catalog.count(*)
    from payload
    cross join lateral pg_catalog.jsonb_array_elements(payload.value -> 'classroomConflicts') conflict(value)
    where conflict.value -> 'classIds' ? '86200000-0000-4000-8000-000000000303'
      and conflict.value -> 'classIds' ? '86200000-0000-4000-8000-000000000304'
  ),
  1::bigint,
  '400-day academy-wide conflict parity returns the exact classroom overlap once'
);

with payload as (
  select public.get_dashboard_statistics_sources_v1(
    'schedule_conflicts', null, null, current_date, current_date + 400
  ) as value
)
select is(
  (
    select pg_catalog.count(*)
    from payload
    cross join lateral pg_catalog.jsonb_array_elements(payload.value -> 'examConflicts') conflict(value)
    where conflict.value #>> '{source,examRule}' in ('same-day-subject', 'day-before-other-subject')
      and conflict.value -> 'classIds' ? '86200000-0000-4000-8000-000000000305'
  ),
  3::bigint,
  '400-day exact parity preserves stable conflict grouping and merges affected students by key'
);

with payload as (
  select public.get_dashboard_statistics_sources_v1(
    'schedule_conflicts', null, null, current_date, current_date + 400
  ) as value
)
select ok(
  exists (
    select 1
    from payload
    cross join lateral pg_catalog.jsonb_array_elements(payload.value -> 'examConflicts') conflict(value)
    where conflict.value ->> 'key' = 'exam:v1:86200000-0000-4000-8000-000000000305:'
        || (current_date + 10)::text || ':same-day-subject'
      and conflict.value #> '{source,examDetailIds}'
        = pg_catalog.jsonb_build_array('86200000-0000-4000-8000-000000000511')
      and conflict.value -> 'affectedStudentIds' ? '86200000-0000-4000-8000-000000000001'
  ),
  'null detail inherits its parent academic event grade'
);

with payload as (
  select public.get_dashboard_statistics_sources_v1(
    'schedule_conflicts', null, null, current_date, current_date + 400
  ) as value
)
select ok(
  exists (
    select 1
    from payload
    cross join lateral pg_catalog.jsonb_array_elements(payload.value -> 'examConflicts') conflict(value)
    where conflict.value ->> 'key' = 'exam:v1:86200000-0000-4000-8000-000000000305:'
        || (current_date + 11)::text || ':day-before-other-subject'
      and conflict.value -> 'affectedStudentIds' ?& array[
        '86200000-0000-4000-8000-000000000001',
        '86200000-0000-4000-8000-000000000002',
        '86200000-0000-4000-8000-000000000043',
        '86200000-0000-4000-8000-000000000044'
      ]
  ),
  'comma-separated detail grades match every listed grade'
);

with payload as (
  select public.get_dashboard_statistics_sources_v1(
    'schedule_conflicts', null, null, current_date, current_date + 400
  ) as value
)
select ok(
  exists (
    select 1
    from payload
    cross join lateral pg_catalog.jsonb_array_elements(payload.value -> 'examConflicts') conflict(value)
    where conflict.value ->> 'key' = 'exam:v1:86200000-0000-4000-8000-000000000305:'
        || (current_date + 10)::text || ':same-day-subject'
      and conflict.value -> 'affectedStudentIds' ? '86200000-0000-4000-8000-000000000044'
  ),
  'student without a grade matches an inherited parent grade'
);

with payload as (
  select public.get_dashboard_statistics_sources_v1(
    'schedule_conflicts', null, null, current_date, current_date + 400
  ) as value
)
select ok(
  not exists (
    select 1
    from payload
    cross join lateral pg_catalog.jsonb_array_elements(payload.value -> 'examConflicts') conflict(value)
    where conflict.value ->> 'key' = 'exam:v1:86200000-0000-4000-8000-000000000305:'
        || (current_date + 10)::text || ':same-day-subject'
      and conflict.value -> 'affectedStudentIds' ? '86200000-0000-4000-8000-000000000043'
  ),
  'parent high-school grade excludes a different student grade'
);

with payload as (
  select public.get_dashboard_statistics_sources_v1(
    'schedule_conflicts', null, null, current_date, current_date + 400
  ) as value
)
select ok(
  exists (
    select 1
    from payload
    cross join lateral pg_catalog.jsonb_array_elements(payload.value -> 'examConflicts') conflict(value)
    where conflict.value ->> 'key' = 'exam:v1:86200000-0000-4000-8000-000000000307:'
        || (current_date + 20)::text || ':same-day-subject'
      and conflict.value #> '{source,examEventIds}'
        = pg_catalog.jsonb_build_array('86200000-0000-4000-8000-000000000502')
      and conflict.value #> '{source,examDetailIds}' = '[]'::jsonb
  ),
  'comma-separated subject event grades use the shared matcher'
);

with payload as (
  select public.get_dashboard_statistics_sources_v1(
    'schedule_conflicts', null, null, current_date, current_date + 400
  ) as value
)
select ok(
  exists (
    select 1
    from payload
    cross join lateral pg_catalog.jsonb_array_elements(payload.value -> 'examConflicts') conflict(value)
    where conflict.value ->> 'key' = 'exam:v1:86200000-0000-4000-8000-000000000305:'
        || (current_date + 31)::text || ':day-before-other-subject'
      and conflict.value #> '{source,examEventIds}' = '[]'::jsonb
      and conflict.value #> '{source,examDetailIds}' = '[]'::jsonb
      and conflict.value -> 'affectedStudentIds' ? '86200000-0000-4000-8000-000000000043'
  ),
  'comma-separated fallback grades use the shared matcher'
);

with payload as (
  select public.get_dashboard_statistics_sources_v1(
    'schedule_conflicts', null, null, current_date, current_date + 400
  ) as value
)
select ok(
  not exists (
    select 1
    from payload
    cross join lateral pg_catalog.jsonb_array_elements(payload.value -> 'examConflicts') conflict(value)
    where conflict.value ->> 'key' = 'exam:v1:86200000-0000-4000-8000-000000000305:'
        || (current_date + 40)::text || ':day-before-other-subject'
  ),
  'non-exam parent event detail keeps legacy no-type-filter date precedence'
);

-- Q-09: occupied classes must produce sources accepted by the task-link RPC.
-- Earlier overlap fixtures had no students and missed this integration boundary.
reset role;
update public.classes
set student_ids = '["86200000-0000-4000-8000-000000000001"]'::jsonb
where id in ('86200000-0000-4000-8000-000000000303', '86200000-0000-4000-8000-000000000304');
set local role authenticated;

create temporary table quality_conflict_rows as
with payload as (
  select public.get_dashboard_statistics_sources_v1(
    'schedule_conflicts', null, null, current_date, current_date + 90
  ) as value
)
select conflict.value as row_value,
  (conflict.value -> 'source') || jsonb_build_object(
    'type', conflict.value ->> 'type',
    'occurrenceKind', conflict.value ->> 'occurrenceKind'
  ) as rpc_input
from payload
cross join lateral jsonb_array_elements(
  (payload.value -> 'teacherConflicts') || (payload.value -> 'classroomConflicts')
) conflict(value)
where conflict.value -> 'classIds' ? '86200000-0000-4000-8000-000000000303'
  and conflict.value -> 'classIds' ? '86200000-0000-4000-8000-000000000304';

select is((select count(*) from quality_conflict_rows), 2::bigint,
  'occupied classes produce teacher and classroom conflicts');
select ok((select bool_and(row_value -> 'affectedStudentIds' ? '86200000-0000-4000-8000-000000000001')
  from quality_conflict_rows), 'display data retains affected students');
select ok((select bool_and(rpc_input -> 'studentIds' = '[]'::jsonb)
  from quality_conflict_rows), 'resource conflict identity does not contain affected student IDs');
select throws_ok(
  $$select public.list_dashboard_conflict_task_links_v1(
    (select jsonb_agg(rpc_input order by row_value ->> 'key') from quality_conflict_rows))$$,
  '42501', null,
  'statistics monitoring does not reopen the retired task-link RPC'
);

reset role;
select throws_ok(
  $$select dashboard_private.normalize_dashboard_conflict_v1(
    (select rpc_input || '{"studentIds":["86200000-0000-4000-8000-000000000001"]}'::jsonb
      from quality_conflict_rows where rpc_input ->> 'type' = 'teacher'))$$,
  '22023', 'dashboard_conflict_input_invalid',
  'the final validator still rejects a malformed resource identity with exact SQLSTATE'
);

-- The new menu preserves recurring source identity. Exam reads only include
-- today's classes; today's class can still conflict with tomorrow's exam.
select ok(not has_function_privilege('anon', 'public.get_current_schedule_warnings_v1(date,uuid[],uuid[],boolean)', 'EXECUTE'),
  'anonymous clients cannot read current warnings');
select ok(not (select prosecdef from pg_proc where oid='public.get_current_schedule_warnings_v1(date,uuid[],uuid[],boolean)'::regprocedure),
  'current warning data stays within caller RLS');
-- This fixture changes dates only inside the rollback; never flush its writer.
set constraints all deferred;
update public.classes
set schedule_plan = jsonb_set(schedule_plan, '{sessions,0,date}', to_jsonb(current_date::text))
where id='86200000-0000-4000-8000-000000000305';
update public.academic_event_exam_details
set exam_date = current_date + case when subject='영어' then 0 else 1 end
where id in ('86200000-0000-4000-8000-000000000511','86200000-0000-4000-8000-000000000512');

set local role authenticated;
create temporary table current_warning_fixture as select public.get_current_schedule_warnings_v1(
  (statement_timestamp() at time zone 'Asia/Seoul')::date,'{}','{}',false) value;
select ok((select value ? 'asOf' and not value ? 'range' from current_warning_fixture),
  'current menu uses server time and exposes no arbitrary date range');
select is((select count(*) from current_warning_fixture,
  jsonb_array_elements((value->'teacherConflicts')||(value->'classroomConflicts')) r
  where r->'classIds' ?& array['86200000-0000-4000-8000-000000000303','86200000-0000-4000-8000-000000000304']),
  2::bigint, 'the current resource warning retains recurring teacher and classroom pairs');
select ok(not exists(select from current_warning_fixture,
  jsonb_array_elements((value->'teacherConflicts')||(value->'classroomConflicts')) r
  where r ? 'affectedStudentIds' or r->'source'->'studentIds' <> '[]'::jsonb),
  'a recurring resource warning never publishes class roster references');

select ok(exists(select 1 from current_warning_fixture,jsonb_array_elements(value->'examConflicts') r
  where r->>'key'='exam:v1:86200000-0000-4000-8000-000000000305:'||current_date||':same-day-subject'),
  'today’s same-subject exam warning is retained');
select ok(exists(select 1 from current_warning_fixture,jsonb_array_elements(value->'examConflicts') r
  where r->>'key'='exam:v1:86200000-0000-4000-8000-000000000305:'||(current_date+1)||':day-before-other-subject'),
  'today’s class can still conflict with tomorrow’s exam');
select ok(not exists(select 1 from current_warning_fixture,jsonb_array_elements(value->'examConflicts') r
  where r->>'key'='exam:v1:86200000-0000-4000-8000-000000000305:'||(current_date+31)||':day-before-other-subject'),
  'a future-only planned class is not an exam warning in current view');
reset role;

-- Canonical today exams: keep this additive fixture in the established CI suite.
create function pg_temp.exam_id(n integer) returns uuid language sql immutable as $$
  select ('86210000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid
$$;
create function pg_temp.exam_day() returns date language sql stable as $$
  select (statement_timestamp() at time zone 'Asia/Seoul')::date
$$;

insert into auth.users(id, aud, role, email)
values (pg_temp.exam_id(901), 'authenticated', 'authenticated', 'current-exam-fixture@runtime.invalid');
insert into public.profiles(id, role, name)
values (pg_temp.exam_id(901), 'admin', 'Current exam reader')
on conflict (id) do update set role=excluded.role;

insert into public.academic_schools(id, name, category)
values (pg_temp.exam_id(601), 'Current exam fixture school', 'high');
insert into public.academic_events(id,title,date,type,grade,school_id)
values (pg_temp.exam_id(501),'Current exam fixture',pg_temp.exam_day(),'영어시험일','고1',pg_temp.exam_id(601));

insert into public.teacher_catalogs(id, name, subjects)
values (pg_temp.exam_id(201), 'Current exam fixture teacher', array['영어']);
insert into public.classroom_catalogs(id, name, subjects)
values (pg_temp.exam_id(211), 'Current exam fixture room', array['영어']);

insert into public.students(id,name,uid,school,grade,status,class_ids)
select pg_temp.exam_id(student_no), 'Current exam fixture student ' || student_no,
  'current-exam-fixture-' || student_no,'Current exam fixture school',case when student_no=2 then '고2' else '고1' end,'재원',
  jsonb_build_array(pg_temp.exam_id(class_no))
from (values (1,101),(2,101),(3,101),(4,102),(5,103),(6,104),(7,105),(8,106),(9,107)) roster(student_no,class_no);

-- Fixture arrangement uses the same trusted setup context as the existing
-- normalized-time tests. Restore it before exercising any actor reads.
select set_config('app.class_schedule_mutation','release2-rpc',true);
insert into public.classes(id,name,subject,status,teacher,room,schedule,schedule_plan,schedule_storage_mode,student_ids)
select pg_temp.exam_id(n),'Current exam fixture class ' || n,'영어','수강',
  'Current exam fixture teacher','Current exam fixture room',
  substr('일월화수목금토',extract(dow from pg_temp.exam_day()+delta)::integer+1,1) || ' ' || bounds,
  case when state is null then '{}'::jsonb else jsonb_build_object('sessions',jsonb_build_array(
    jsonb_strip_nulls(jsonb_build_object('id',legacy_id,'date',pg_temp.exam_day(),'scheduleState',state)))) end,
  mode,
  (select jsonb_agg(pg_temp.exam_id(student_no)) from unnest(student_nos) student_no)
from (values
  (101,0,'08:00-09:00',null,null,'legacy',array[1,2,3]),
  (102,1,'09:00-10:00',null,null,'normalized',array[4]),
  (103,0,'10:00-11:00','fixture-legacy-cancel','exception','legacy',array[5]),
  (104,1,'11:00-12:00',null,null,'legacy',array[6]),
  (105,1,'12:00-13:00',null,'active','legacy',array[7]),
  (106,0,'13:00-14:00',null,null,'legacy',array[8]),
  (107,1,'14:00-15:00',null,null,'legacy',array[9])
) fixture(n,delta,bounds,legacy_id,state,mode,student_nos);

-- A cancellation is not a whole-class veto: a separately held, dated
-- lesson that day still participates even when no weekly default is due.
update public.classes set schedule_plan=jsonb_build_object('sessions',jsonb_build_array(
  jsonb_build_object('id','fixture-mixed-cancelled','date',pg_temp.exam_day(),'scheduleState','exception'),
  jsonb_build_object('id','fixture-mixed-active','date',pg_temp.exam_day(),'scheduleState','active',
    'startTime','14:00','endTime','15:00','teacherCatalogId',pg_temp.exam_id(201),'classroomCatalogId',pg_temp.exam_id(211))
)) where id=pg_temp.exam_id(107);

insert into public.class_lesson_sessions(
  id,class_id,session_key,session_date,schedule_state,start_time,end_time,teacher_catalog_id,classroom_catalog_id,origin
) values (pg_temp.exam_id(301),pg_temp.exam_id(102),'fixture-private-native-exception',
  pg_temp.exam_day(),'exception','09:00','10:00',pg_temp.exam_id(201),pg_temp.exam_id(211),'manual');
select set_config('app.class_schedule_mutation','',true);

create policy current_exam_fixture_hidden_class on public.classes as restrictive for select to authenticated
using (id <> '86210000-0000-4000-8000-000000000106'::uuid);
create policy current_exam_fixture_hidden_student on public.students as restrictive for select to authenticated
using (id <> '86210000-0000-4000-8000-000000000001'::uuid);
select set_config('request.jwt.claim.sub',pg_temp.exam_id(901)::text,true);
select set_config('request.jwt.claim.role','authenticated',true);
set local role authenticated;

select ok(not has_function_privilege('authenticated','public.get_current_dated_conflict_rows_v1(date[],date,boolean)','EXECUTE'),
  'authenticated cannot call the service worker');
reset role;
select set_config('request.jwt.claim.role','service_role',true);
set local role service_role;
create temporary table current_exam_worker_fixture as select public.get_current_dated_conflict_rows_v1(
  array[pg_temp.exam_day(),pg_temp.exam_day()+2],pg_temp.exam_day(),true) value;
grant select on current_exam_worker_fixture to authenticated;
reset role;
select set_config('request.jwt.claim.role','authenticated',true);
set local role authenticated;
create temporary table current_exam_scope_fixture as select public.get_current_dated_conflict_dates_v1(null) value;
select ok((select value->'visibleClassIds' ? pg_temp.exam_id(101)::text
    and not value->'visibleClassIds' ? pg_temp.exam_id(106)::text and value->'needsToday'='true'::jsonb
  from current_exam_scope_fixture), 'initial discovery returns only authorized class IDs and identifies an exam today');
select ok((select value#>'{today,classIds}' ?& array[pg_temp.exam_id(101)::text,pg_temp.exam_id(102)::text,pg_temp.exam_id(106)::text]
    and not value#>'{today,classIds}' ? pg_temp.exam_id(103)::text
    and value#>'{today,unknownClassIds}' ? pg_temp.exam_id(105)::text and not value#>'{today,classIds}' ? pg_temp.exam_id(105)::text
    and not value::text like '%fixture-private-native-exception%' from current_exam_worker_fixture),
  'single service snapshot projects confirmed, cancelled and uncertain memberships without raw session data');
create temporary table current_exam_fixture_result as
select public.get_current_schedule_warnings_v1(pg_temp.exam_day(),
  array(select t::uuid from jsonb_array_elements_text(w.value#>'{today,classIds}') t where a.value->'visibleClassIds' ? t),
  array(select t::uuid from jsonb_array_elements_text(w.value#>'{today,unknownClassIds}') t where a.value->'visibleClassIds' ? t),
  (a.value->>'visibleClassOverflow')::boolean or (w.value#>>'{today,overflow}')::boolean
) value from current_exam_worker_fixture w,current_exam_scope_fixture a;
create temporary view current_exam_fixture_rows as
  select r row_value from current_exam_fixture_result,jsonb_array_elements(value->'examConflicts') r;

select ok(exists(select from current_exam_fixture_rows where row_value->'classIds' ? pg_temp.exam_id(101)::text),
  'today implicit regular lesson needs a same-subject exam warning even without a stored session');
select ok(exists(select from current_exam_fixture_rows where row_value->'classIds' ? pg_temp.exam_id(102)::text),
  'today normalized exception is an effective lesson, unlike a legacy exception');
select ok(not exists(select from current_exam_fixture_rows where row_value->'classIds' ? pg_temp.exam_id(103)::text),
  'legacy cancellation suppresses a today weekly lesson and its exam warning');
select ok(not exists(select from current_exam_fixture_rows where row_value->'classIds' ? pg_temp.exam_id(104)::text),
  'another weekday does not acquire a today exam warning');
select ok(exists(select from current_exam_fixture_rows where row_value->'classIds' ? pg_temp.exam_id(105)::text),
  'previously supported date-only legacy active session retains its warning without catalog or identity inference');
select ok(exists(select from current_exam_fixture_rows where row_value->'classIds' ? pg_temp.exam_id(107)::text),
  'an independent dated lesson keeps its warning when another legacy entry is cancelled that day');
select ok(not exists(select from current_exam_fixture_rows where row_value->'classIds' ? pg_temp.exam_id(106)::text),
  'caller-hidden class cannot enter results even when canonical occupancy contains it');
select ok(not exists(select from current_exam_fixture_result
  where value::text like '%fixture-private-native-exception%' or value ?| array['occupancies','shadowSlots','datedSessions','today']),
  'raw canonical data and private session keys are not exposed');
select ok(not (public.get_current_schedule_warnings_v1(pg_temp.exam_day(),array[pg_temp.exam_id(106)],'{}',false)
  ->'examConflicts') @> jsonb_build_array(jsonb_build_object('classIds',jsonb_build_array(pg_temp.exam_id(106)))),
  'direct invoker scope still cannot include a caller-hidden class and its roster');
select ok(not exists(select from jsonb_array_elements(public.get_current_schedule_warnings_v1(
    pg_temp.exam_day(),array[pg_temp.exam_id(101)],'{}',false)->'examConflicts') row_value
  where row_value->'affectedStudentIds' ? pg_temp.exam_id(1)::text),
  'direct invoker scope still cannot expose a caller-hidden student of a visible class');
select throws_ok($$select public.get_current_schedule_warnings_v1(pg_temp.exam_day()+1,'{}','{}',false)$$,
  '22023','current_schedule_warnings_invalid_scope','incoming scope cannot change the server day');
select is(public.get_current_schedule_warnings_v1(pg_temp.exam_day(),'{}','{}',true)->>'examCoverage','partial',
  'known scope truncation cannot be silently marked complete');
select ok(exists(select from current_exam_fixture_rows
  where row_value->'classIds' ? pg_temp.exam_id(101)::text
    and row_value->'affectedStudentIds' ? pg_temp.exam_id(3)::text
    and not row_value->'affectedStudentIds' ? pg_temp.exam_id(2)::text),
  'unchanged school and grade rule includes matched students only');
select is((select count(*) from current_exam_fixture_rows
  where row_value->'classIds' ? pg_temp.exam_id(101)::text),1::bigint,
  'multiple roster matches for one class and exam day still form one warning');

reset role;

select * from finish();
rollback;
