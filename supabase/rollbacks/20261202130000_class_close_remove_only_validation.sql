begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

-- Restore only the exact installed code. Existing closed classes, roster
-- changes and receipts are intentionally not reversed by a code rollback.
do $rollback$
declare target regprocedure; installed pg_proc; body text;
begin
  target:='dashboard_private.begin_class_lesson_input_scope_v1(uuid,uuid,text,regclass,text,jsonb)'::regprocedure;
  select * into strict installed from pg_proc where oid=target;
  if encode(sha256(convert_to(installed.prosrc,'UTF8')),'hex') <> 'cbba5491d3001ae653bc2155798cc28efd6c93ed2db8859eb0ce48c9077cdf58' then
    raise exception using errcode='55000',message='class_close_rollback_definition_changed';
  end if;
  body:=installed.prosrc;
  body:=replace(body,$changed$or p_operation not in('update_class_operational_v1','generate_class_lesson_sessions_v1','save_class_lesson_session_v1','close_class_atomic_v1')
 or (p_operation='close_class_atomic_v1' and (p_relation<>'public.classes'::regclass or p_write_operation<>'UPDATE'))$changed$,$original$or p_operation not in('update_class_operational_v1','generate_class_lesson_sessions_v1','save_class_lesson_session_v1')$original$);
  if encode(sha256(convert_to(body,'UTF8')),'hex') <> '6f1a8d5c0b876ffe465bb426a7ce1e66b2456eb23ffe9c93af837d883ed31561' then
    raise exception using errcode='55000',message='class_close_rollback_incomplete';
  end if;
  execute replace(pg_get_functiondef(target),installed.prosrc,body);

  target:='public.close_class_atomic_v1(uuid,uuid)'::regprocedure;
  select * into strict installed from pg_proc where oid=target;
  if encode(sha256(convert_to(installed.prosrc,'UTF8')),'hex') <> '9d4b91dda2dc99017291c5d79590b705b31b87168ae25017c6617bd824261b0c' then
    raise exception using errcode='55000',message='class_close_rollback_definition_changed';
  end if;
  body:=installed.prosrc;
  select prosrc into strict body from pg_proc where oid='dashboard_private.close_class_with_validation_mode_v1(uuid,uuid,jsonb)'::regprocedure;
  if encode(sha256(convert_to(body,'UTF8')),'hex') <> '43e84595ce5e7ff979112bddbf0d06133a89a354763f628ad023e42bb2fb1d6f' then
    raise exception using errcode='55000',message='class_close_rollback_worker_changed';
  end if;
  body:=replace(body,$changed$  );
  if not v_remove_only then perform dashboard_private.assert_timetable_operational_conflicts_v1(); end if;
  return timetable_result; end;$changed$,$original$  ); perform dashboard_private.assert_timetable_operational_conflicts_v1(); return timetable_result; end;$original$);
  body:=replace(body,$changed$  returning * into v_class;
  if not found then
    raise exception 'class_already_closed' using errcode = '23514';
  end if;
  if v_remove_only then
    perform dashboard_private.end_class_lesson_input_scope_v1();
    update public.timetable_invalidation_signals
      set change_sequence=change_sequence+1,updated_at=clock_timestamp() where id='operating';
  end if;
  perform pg_catalog.set_config($changed$,$original$  returning * into v_class;
  if not found then
    raise exception 'class_already_closed' using errcode = '23514';
  end if;
  perform pg_catalog.set_config($original$);
  body:=replace(body,$changed$  v_closed_at := pg_catalog.now();
  select * into strict v_before_close from public.classes where id=p_class_id;
  v_remove_only := dashboard_private.class_close_patch_is_remove_only_v1(v_before_close,p_patch) and not exists (
    select 1 from dashboard_private.timetable_operating_write_baselines where transaction_id=txid_current()
  );
  if v_remove_only then
    v_after_close:=v_before_close;
    v_after_close.status:='종강';
    v_after_close.closed_at:=v_closed_at;
    v_after_close.closed_by:=v_actor_id;
    perform dashboard_private.begin_class_lesson_input_scope_v1(
      p_class_id,p_request_key,v_operation,'public.classes'::regclass,'UPDATE',
      jsonb_build_object(p_class_id::text,jsonb_build_object(
        'before',to_jsonb(v_before_close)-'updated_at','after',to_jsonb(v_after_close)-'updated_at')));
  end if;
  update public.classes$changed$,$original$  v_closed_at := pg_catalog.now();
  update public.classes$original$);
  body:=replace(body,$changed$  if v_replay is not null then
    if p_patch is not null and p_patch <> jsonb_build_object('status','종강') or exists(select 1 from dashboard_private.timetable_operating_write_baselines where transaction_id=txid_current()) then
      perform dashboard_private.assert_timetable_operational_conflicts_v1();
    end if;
    return v_replay;
  end if;$changed$,$original$  if v_replay is not null then
    declare timetable_result jsonb; begin timetable_result := v_replay; perform dashboard_private.assert_timetable_operational_conflicts_v1(); return timetable_result; end;
  end if;$original$);
  body:=replace(body,$changed$  v_closed_at timestamptz;
  v_remove_only boolean:=false;
  v_before_close public.classes;
  v_after_close public.classes;$changed$,$original$  v_closed_at timestamptz;$original$);
  if encode(sha256(convert_to(body,'UTF8')),'hex') <> '102f0f5d1c057fa298591a3dee74f21f773828d3f1ce4c4686de16b7f41ed239' then
    raise exception using errcode='55000',message='class_close_rollback_incomplete';
  end if;
  execute replace(pg_get_functiondef(target),installed.prosrc,body);

  target:='public.update_class_operational_v1(uuid,jsonb,uuid,jsonb)'::regprocedure;
  select * into strict installed from pg_proc where oid=target;
  if encode(sha256(convert_to(installed.prosrc,'UTF8')),'hex') <> '0da3f51c7cd61558be9fe4cc004be1fab8a5f16bcfc92878ea2b3e75cd2f9961' then
    raise exception using errcode='55000',message='class_close_rollback_definition_changed';
  end if;
  body:=installed.prosrc;
  body:=replace(body,$changed$  closure:=dashboard_private.close_class_with_validation_mode_v1(p_class_id,p_request_key,p_patch);
  select * into strict oldrow from public.classes where id=p_class_id for update;
  if dashboard_private.class_close_patch_is_remove_only_v1(oldrow,p_patch)
    and not exists(select 1 from dashboard_private.timetable_operating_write_baselines where transaction_id=txid_current()) then
    result:=to_jsonb(oldrow);
    return dashboard_private.record_continuous_class_schedule_receipt_v1(
      'update_class_operational_v1',p_request_key,h,jsonb_build_object('classRow',result,'closeResult',closure));
  end if;$changed$,$original$  closure:=public.close_class_atomic_v1(p_class_id,p_request_key);$original$);
  if encode(sha256(convert_to(body,'UTF8')),'hex') <> 'a1be42523dcefb4f0f918d3c12415dbcf9297ad1a67c3650ee9f0a49ab3f009f' then
    raise exception using errcode='55000',message='class_close_rollback_incomplete';
  end if;
  execute replace(pg_get_functiondef(target),installed.prosrc,body);
end $rollback$;
drop function dashboard_private.close_class_with_validation_mode_v1(uuid,uuid,jsonb);
drop function dashboard_private.class_close_patch_is_remove_only_v1(public.classes,jsonb);
commit;
