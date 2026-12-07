-- Synthetic assertions for the real issuer claim. No employee or student data.
do $test$
declare a uuid[]:=array[
 '10000000-0000-4000-8000-000000000001',
 '10000000-0000-4000-8000-000000000002',
 '10000000-0000-4000-8000-000000000003',
 '10000000-0000-4000-8000-000000000004',
 '10000000-0000-4000-8000-000000000005',
 '10000000-0000-4000-8000-000000000006',
 '10000000-0000-4000-8000-000000000007',
 '10000000-0000-4000-8000-000000000008']::uuid[];
 s uuid[]:=array(select gen_random_uuid() from generate_series(1,8));
 teach uuid:=gen_random_uuid();
 gid uuid:=gen_random_uuid();
 roles text[]:=array['admin','staff','teacher','teacher','teacher','assistant','assistant','viewer'];
 expected text[]:=array['admin','staff','teacher',null,null,null,null,null];
 c jsonb;
begin
 for i in 1..8 loop
  insert into public.profiles(id,role) values(a[i],roles[i]);
  insert into auth.users(id) values(a[i]);
  insert into auth.sessions(id,user_id) values(s[i],a[i]);
  insert into auth.refresh_tokens(session_id,revoked) values(s[i],false);
 end loop;
 insert into public.teacher_catalogs(id,profile_id,is_visible,dashboard_role,subjects)
 values(teach,a[3],true,'teacher',array['영어']),
       (gen_random_uuid(),a[4],true,'teacher',array['수학']),
       (gen_random_uuid(),a[5],false,'teacher',array['영어']),
       (gen_random_uuid(),a[6],true,'assistant',array['영어']);
 for i in 1..8 loop
  c:=dashboard_private.independent_app_staff_claim_v1(a[i],s[i],gid);
  if c->>'role' is distinct from expected[i] then
   raise exception 'cohort mismatch fixture %',i;
  end if;
  if i=3 and c->'teacherCatalogIds' is distinct from jsonb_build_array(teach) then
   raise exception 'teacher ID mismatch';
  end if;
 end loop;
 insert into dashboard_private.retest_enabled_assistants values(a[6]);
 c:=dashboard_private.independent_app_staff_claim_v1(a[6],s[6],gid);
 if c->>'role' is distinct from 'assistant' or c->'teacherCatalogIds' is distinct from '[]'::jsonb then
  raise exception 'approved assistant not admitted with exact scope';
 end if;
 delete from dashboard_private.retest_enabled_assistants where profile_id=a[6];
 if dashboard_private.independent_app_staff_claim_v1(a[6],s[6],gid) is not null then
  raise exception 'assistant revocation ignored';
 end if;
 update public.teacher_catalogs set subjects=array['수학'] where id=teach;
 if dashboard_private.independent_app_staff_claim_v1(a[3],s[3],gid) is not null then
  raise exception 'teacher transfer ignored';
 end if;
 update auth.refresh_tokens set revoked=true where session_id=s[2];
 if dashboard_private.independent_app_staff_claim_v1(a[2],s[2],gid) is not null then
  raise exception 'management logout ignored';
 end if;
 if has_table_privilege('authenticated','dashboard_private.retest_enabled_assistants','INSERT')
    or has_table_privilege('anon','dashboard_private.retest_enabled_assistants','SELECT')
    or has_table_privilege('service_role','dashboard_private.retest_enabled_assistants','INSERT') then
  raise exception 'assistant cohort is writable from an application role';
 end if;
end
$test$;
