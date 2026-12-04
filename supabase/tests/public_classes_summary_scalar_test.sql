begin;
select plan(10);

select ok(not has_function_privilege('anon', 'public.read_public_classes_summary_v1()', 'EXECUTE'),
  'anon has no execute grant');
select ok(not has_function_privilege('authenticated', 'public.read_public_classes_summary_v1()', 'EXECUTE'),
  'authenticated has no execute grant');
select ok(has_function_privilege('service_role', 'public.read_public_classes_summary_v1()', 'EXECUTE'),
  'service role has execute grant');

set local role anon;
select throws_ok($$select public.read_public_classes_summary_v1()$$,'42501',
  'permission denied for function read_public_classes_summary_v1','anonymous request denied with the exact SQLSTATE');
reset role;

set local role authenticated;
select throws_ok($$select public.read_public_classes_summary_v1()$$,'42501',
  'permission denied for function read_public_classes_summary_v1','authenticated request denied with the exact SQLSTATE');
reset role;

-- Seed an already-closed row using the same transaction-local fixture context
-- as class_close_atomic_roster_transition_test.sql.
set local app.class_close_mutation = 'v1';
insert into public.classes(id,name,subject,status,student_ids,waitlist_ids,public_memo) values
 ('a7710000-0000-4000-8000-000000000001','Synthetic public summary','영어','수강',
  '["public-class-roster-canary",null,3,"public-class-roster-canary-2"]'::jsonb,
  '["public-class-waitlist-canary"]'::jsonb,'Example memo'),
 ('a7710000-0000-4000-8000-000000000002','Synthetic ended summary','영어','종강','[]','[]','Ended example');
set local app.class_close_mutation = '';

set local role service_role;
select lives_ok($$select public.read_public_classes_summary_v1()$$,'service-role query runs with the final definition');
select is(jsonb_typeof(public.read_public_classes_summary_v1()),'array','returns one JSONB array scalar');
select is((select row->>'enrolledCount' from jsonb_array_elements(public.read_public_classes_summary_v1()) row
  where row->>'id'='a7710000-0000-4000-8000-000000000001'),'2','counts only the old mapper’s string IDs');
select ok(public.read_public_classes_summary_v1()::text not like '%public-class-%-canary%','raw roster and waitlist values never return');
select ok(public.read_public_classes_summary_v1()::text not like '%a7710000-0000-4000-8000-000000000002%','ended candidate not returned');
reset role;

select * from finish();
rollback;
