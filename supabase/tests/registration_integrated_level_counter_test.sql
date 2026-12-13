begin;
select plan(1);
insert into auth.users(id,instance_id,aud,role,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
values ('99575036-0000-4000-8000-000000000081','00000000-0000-0000-0000-000000000000','authenticated','authenticated','atomic-ci-regression@example.invalid',now(),'{}','{}',now(),now());
insert into public.profiles(id,role,name,email)
values ('99575036-0000-4000-8000-000000000081','staff','합성 기준 권한','atomic-ci-regression@example.invalid')
on conflict(id) do update set role=excluded.role,name=excluded.name,email=excluded.email;
set local statement_timeout='30s';
insert into public.ops_tasks(id,title,type,status,priority,requested_by,student_name)
values ('99575032-0000-4000-8000-000000000010','합성 최종 통합 레벨테스트','registration','requested','normal','99575036-0000-4000-8000-000000000081','합성 최종 통합 레벨테스트');
insert into public.ops_registration_details(task_id) values ('99575032-0000-4000-8000-000000000010');
insert into public.ops_registration_subject_tracks(id,task_id,subject,pipeline_status,waiting_kind,workflow_status,workflow_revision,workflow_status_entered_at)
values ('99575032-0000-4000-8000-000000000020','99575032-0000-4000-8000-000000000010','영어','waiting','current_class','level_test_requested',2,now());
set local role authenticated;
select pg_catalog.set_config('request.jwt.claims','{"sub":"99575036-0000-4000-8000-000000000081","role":"authenticated"}',true) is not null as synthetic_staff;
do $proof$
declare
  t constant uuid := '99575032-0000-4000-8000-000000000020';
  b jsonb;
  opened public.ops_registration_level_tests%rowtype;
  saved public.ops_registration_level_tests%rowtype;
  current public.ops_registration_level_tests%rowtype;
  first jsonb;
  corrected jsonb;
  final_result public.ops_registration_level_tests%rowtype;
  legacy constant text := 'https://example.invalid/atomic-shared-baseline';
  normalized constant text := 'https://example.invalid/copy%20paste';
begin
  b := public.save_registration_appointment_details_v1(null,'99575032-0000-4000-8000-000000000010',
    'level_test',now()+interval '5 days','본관',array[t],null,'atomic-book-exact-guard');
  select * into strict opened from public.ops_registration_level_tests where track_id=t and appointment_id=(b->>'appointmentId')::uuid;
  first := public.save_registration_level_test_result_v1(opened.id,'completed',legacy,'atomic-v1-first');
  select * into strict saved from public.ops_registration_level_tests where id=opened.id;
  if saved.material_link is distinct from legacy or saved.level_stage_v2_revision is distinct from 3
    or saved.result_write_revision is distinct from opened.result_write_revision+1 then raise exception 'first exact result or token missing'; end if;
  if public.save_registration_level_test_result_v1(opened.id,'completed',legacy,'atomic-v1-first') is distinct from first
    or public.save_registration_level_test_result_v1(opened.id,'completed',legacy,'atomic-v1-same') is distinct from first then
    raise exception 'V1 replay or no-op changed result';
  end if;
  begin
    perform public.save_registration_level_test_result_v1(opened.id,'completed',normalized,'atomic-v1-stale');
    raise exception 'V1 stale different unexpectedly succeeded';
  exception when check_violation then
    if sqlerrm <> 'registration_level_test_fact_refresh_required' then raise; end if;
  end;
  begin
    perform public.save_registration_level_test_result_v2(opened.id,normalized,opened.result_write_revision,'atomic-v2-stale');
    raise exception 'V2 stale different unexpectedly succeeded';
  exception when check_violation then
    if sqlerrm <> 'registration_level_test_fact_refresh_required' then raise; end if;
  end;
  select * into strict current from public.ops_registration_level_tests where id=opened.id;
  if current is distinct from saved then raise exception 'denied writes or same-result replay mutated attempt'; end if;
  corrected := public.save_registration_level_test_result_v2(opened.id,normalized,saved.result_write_revision,'atomic-v2-fresh');
  select * into strict current from public.ops_registration_level_tests where id=opened.id;
  if current.material_link is distinct from normalized or current.result_write_revision is distinct from saved.result_write_revision+1
    or current.level_stage_v2_revision is distinct from saved.level_stage_v2_revision or current.completed_at is distinct from saved.completed_at
    then raise exception 'correction lacks latest version or mutated established stage'; end if;
  if public.save_registration_level_test_result_v2(opened.id,normalized,saved.result_write_revision,'atomic-v2-fresh') is distinct from corrected
    or public.save_registration_level_test_result_v1(opened.id,'completed',legacy,'atomic-v1-first') is distinct from first then
    raise exception 'saved V1/V2 receipts changed after current correction';
  end if;
  -- Two changes can happen in one transaction with the same updated_at;
  -- the counter must still distinguish an A -> B -> A result.
  perform public.save_registration_level_test_result_v2(opened.id,legacy,current.result_write_revision,'atomic-v2-return-to-original');
  select * into strict final_result from public.ops_registration_level_tests where id=opened.id;
  if final_result.material_link is distinct from legacy
    or final_result.result_write_revision is distinct from current.result_write_revision+1
    or final_result.updated_at is distinct from current.updated_at then
    raise exception 'repeat correction did not bump the token under the unchanged transaction timestamp';
  end if;
  begin
    perform public.save_registration_level_test_result_v2(opened.id,normalized,saved.result_write_revision,'atomic-v2-old-after-aba');
    raise exception 'old version after A-B-A unexpectedly accepted';
  exception when check_violation then
    if sqlerrm <> 'registration_level_test_fact_refresh_required' then raise; end if;
  end;
  if (select workflow_status from public.ops_registration_subject_tracks where id=t) is distinct from 'level_test_requested'
    or (select dashboard_private.effective_level_test_stage_v2(id,task_id,workflow_status,workflow_revision)
          from public.ops_registration_subject_tracks where id=t) is distinct from 'level_test_completed' then
    raise exception 'V1 persisted or V2 derived stage diverged';
  end if;
end
$proof$;

reset role;
select pass('exact V1/V2 receipts, no-op, monotonic attempt and stale/differing result contracts');
select * from finish();
rollback;
