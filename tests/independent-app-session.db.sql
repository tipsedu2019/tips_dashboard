-- Isolated PG17 only. Synthetic identities and keys never accepted in the real environment.
begin;
insert into auth.users(id) values ('10000000-0000-4000-8000-000000000001'),('10000000-0000-4000-8000-000000000002');
insert into public.profiles(id,role) values ('10000000-0000-4000-8000-000000000001','teacher'),('10000000-0000-4000-8000-000000000002','viewer');
insert into auth.sessions(id,user_id) values ('10000000-0000-4000-8000-000000001001','10000000-0000-4000-8000-000000000001'),('10000000-0000-4000-8000-000000001002','10000000-0000-4000-8000-000000000002');
insert into auth.refresh_tokens(session_id,revoked) values ('10000000-0000-4000-8000-000000001001',false),('10000000-0000-4000-8000-000000001002',false);
insert into public.teacher_catalogs(id,profile_id,is_visible) values ('10000000-0000-4000-8000-000000100001','10000000-0000-4000-8000-000000000001',true);
insert into dashboard_private.independent_app_callers(audience,credential_sha256,active) values ('vocab',sha256(convert_to(repeat('k',43),'UTF8')),true);

do $$
declare
 actor uuid:='10000000-0000-4000-8000-000000000001';
 session_id uuid:='10000000-0000-4000-8000-000000001001';
 other_actor uuid:='10000000-0000-4000-8000-000000000002';
 verifier text:=repeat('v',43);
 challenge text;
 code text;
 receipt jsonb;
 issued_again text;
 operation_receipt jsonb;
 old_generation uuid;
 new_generation uuid;
 grant_id uuid;
 result jsonb;
begin
 challenge:=translate(rtrim(encode(sha256(convert_to(verifier,'UTF8')),'base64'),'='),'+/','-_');
 if has_table_privilege('anon','dashboard_private.independent_app_codes','select') or
    has_table_privilege('authenticated','dashboard_private.independent_app_grants','select') or
    has_table_privilege('service_role','dashboard_private.independent_app_callers','select') or
    has_function_privilege('anon','public.issue_independent_app_code_v1(text,text,uuid)','execute') or
    has_function_privilege('authenticated','public.redeem_independent_app_code_v1(text,text,text,text)','execute') then
   raise exception 'app transport grants too broad';
 end if;
 perform set_config('test.user_id',actor::text,true);
 perform set_config('test.session_id',session_id::text,true);
 begin
   perform public.issue_independent_app_code_v1('calendar',challenge,actor);
   raise exception 'non-retake audience accepted';
 exception when insufficient_privilege then null;
 end;
 code:=public.issue_independent_app_code_v1('vocab',challenge,actor);
 if length(code)<>43 or (select 1 from dashboard_private.independent_app_codes where code_sha256=sha256(convert_to(code,'UTF8')) and expires_at between clock_timestamp()+interval '55 seconds' and clock_timestamp()+interval '60 seconds')<>1 then
   raise exception 'code entropy shape or strict TTL mismatch';
 end if;
 if public.redeem_independent_app_code_v1('disabled_app',code,verifier,repeat('k',43)) is not null or
    public.redeem_independent_app_code_v1('vocab',code,verifier,repeat('l',43)) is not null or
    public.redeem_independent_app_code_v1('vocab',code,repeat('w',43),repeat('k',43)) is not null then
    raise exception 'caller or challenge isolation failure';
 end if;
 receipt:=public.redeem_independent_app_code_v1('vocab',code,verifier,repeat('k',43));
 if receipt->>'role' is distinct from 'teacher' or receipt->>'id' is distinct from actor::text or receipt->>'sessionId'=session_id::text or receipt->'teacherCatalogIds' is distinct from '["10000000-0000-4000-8000-000000100001"]'::jsonb or coalesce(receipt->>'roleVersion','') !~ '^[0-9a-f]{64}$' then
   raise exception 'unexpected grant';
 end if;
 grant_id:=(receipt->>'sessionId')::uuid;
 if public.redeem_independent_app_code_v1('vocab',code,verifier,repeat('k',43)) is not null or
    public.inspect_independent_app_session_v1('disabled_app',grant_id,repeat('k',43)) is not null or
    public.inspect_independent_app_session_v1('vocab',grant_id,repeat('k',43)) is distinct from receipt then
   raise exception 'replay or audience validation failed';
 end if;
 update public.teacher_catalogs set is_visible=false where profile_id=actor;
 if public.inspect_independent_app_session_v1('vocab',grant_id,repeat('k',43)) is distinct from receipt then
   raise exception 'hidden differs from exact legacy profile linkage';
 end if;
 update public.teacher_catalogs set profile_id=null where profile_id=actor;
 result:=public.inspect_independent_app_session_v1('vocab',grant_id,repeat('k',43));
 if result->'teacherCatalogIds' is distinct from '[]'::jsonb or result->>'roleVersion' is not distinct from receipt->>'roleVersion' then
   raise exception 'stale scope survives unlink';
 end if;
 update public.profiles set role='staff' where id=actor;
 result:=public.inspect_independent_app_session_v1('vocab',grant_id,repeat('k',43));
 if result->>'role' is distinct from 'staff' or result->'teacherCatalogIds' is distinct from '[]'::jsonb then raise exception 'role should be fresh'; end if;
 update public.profiles set role='viewer' where id=actor;
 if public.inspect_independent_app_session_v1('vocab',grant_id,repeat('k',43)) is not null then raise exception 'departed profile role accepted'; end if;
 update public.profiles set role='staff' where id=actor;
 update auth.refresh_tokens set revoked=true where auth.refresh_tokens.session_id='10000000-0000-4000-8000-000000001001';
 if public.inspect_independent_app_session_v1('vocab',grant_id,repeat('k',43)) is not null then raise exception 'revoked refresh token accepted'; end if;
 update auth.refresh_tokens set revoked=false where auth.refresh_tokens.session_id='10000000-0000-4000-8000-000000001001';
 update auth.users set banned_until=clock_timestamp()+interval '1 hour' where id=actor;
 if public.inspect_independent_app_session_v1('vocab',grant_id,repeat('k',43)) is not null then raise exception 'staff revocation ignored'; end if;
 update auth.users set banned_until=null where id=actor;
 code:=public.issue_independent_app_code_v1('vocab',challenge,actor);
 update dashboard_private.independent_app_codes set expires_at=clock_timestamp()-interval '1 ms' where code_sha256=sha256(convert_to(code,'UTF8'));
 if public.redeem_independent_app_code_v1('vocab',code,verifier,repeat('k',43)) is not null then raise exception 'expired code accepted'; end if;
 code:=public.issue_independent_app_code_v1('vocab',challenge,actor);
 -- Rotation off and back on, even with the same credential, invalidates pending and active state.
 select generation into old_generation from dashboard_private.independent_app_callers where audience='vocab';
 update dashboard_private.independent_app_callers set active=false where audience='vocab';
 update dashboard_private.independent_app_callers set active=true where audience='vocab';
 select generation into new_generation from dashboard_private.independent_app_callers where audience='vocab';
 if old_generation=new_generation or
    public.inspect_independent_app_session_v1('vocab',grant_id,repeat('k',43)) is not null or
    public.redeem_independent_app_code_v1('vocab',code,verifier,repeat('k',43)) is not null then
   raise exception 'same-secret reactivation resurrected sessions';
 end if;
 issued_again:=public.issue_independent_app_code_v1('vocab',challenge,actor);
 operation_receipt:=public.redeem_independent_app_code_v1('vocab',issued_again,verifier,repeat('k',43));
 grant_id:=(operation_receipt->>'sessionId')::uuid;
 code:=public.issue_independent_app_code_v1('vocab',challenge,actor);
 update dashboard_private.independent_app_callers set credential_sha256=sha256(convert_to(repeat('m',43),'UTF8')) where audience='vocab';
 if grant_id is null or public.inspect_independent_app_session_v1('vocab',grant_id,repeat('m',43)) is not null or
    public.redeem_independent_app_code_v1('vocab',code,verifier,repeat('m',43)) is not null then
   raise exception 'new secret resurrected prior proof';
 end if;
 update dashboard_private.independent_app_callers set credential_sha256=sha256(convert_to(repeat('k',43),'UTF8')) where audience='vocab';
 if public.inspect_independent_app_session_v1('vocab',grant_id,repeat('k',43)) is not null or
    public.redeem_independent_app_code_v1('vocab',code,verifier,repeat('k',43)) is not null then
   raise exception 'switching old secret back resurrected prior proof';
 end if;
 -- Prove a clean current grant separately for the session deletion check.
 delete from dashboard_private.independent_app_codes where actor_id=actor;
 issued_again:=public.issue_independent_app_code_v1('vocab',challenge,actor);
 operation_receipt:=public.redeem_independent_app_code_v1('vocab',issued_again,verifier,repeat('k',43));
 grant_id:=(operation_receipt->>'sessionId')::uuid;
 code:=public.issue_independent_app_code_v1('vocab',challenge,actor);
 delete from auth.sessions where id=session_id;
 if public.inspect_independent_app_session_v1('vocab',grant_id,repeat('k',43)) is not null or
    public.redeem_independent_app_code_v1('vocab',code,verifier,repeat('k',43)) is not null then raise exception 'logout ignored'; end if;
 perform set_config('test.user_id',other_actor::text,true);
 perform set_config('test.session_id','10000000-0000-4000-8000-000000001002',true);
 begin
   perform public.issue_independent_app_code_v1('vocab',challenge,actor);
   raise exception 'unauthorized alternative staff id';
 exception when insufficient_privilege then null;
 end;
 begin
   perform public.issue_independent_app_code_v1('vocab',challenge,other_actor);
   raise exception 'viewer granted staff handoff';
 exception when insufficient_privilege then null;
 end;
end$$;

do $$
declare
 actor uuid:='10000000-0000-4000-8000-000000000001';
 session_id uuid:='10000000-0000-4000-8000-000000001001';
 verifier text:=repeat('v',43);
 challenge text;
 code text;
begin
 delete from dashboard_private.independent_app_codes where actor_id=actor;
 insert into auth.sessions(id,user_id) values (session_id,actor);
 insert into auth.refresh_tokens(session_id,revoked) values (session_id,false);
 perform set_config('test.user_id',actor::text,true);
 perform set_config('test.session_id',session_id::text,true);
 challenge:=translate(rtrim(encode(sha256(convert_to(verifier,'UTF8')),'base64'),'='),'+/','-_');
 for n in 1..6 loop
   code:=public.issue_independent_app_code_v1('vocab',challenge,actor);
   if public.redeem_independent_app_code_v1('vocab',code,verifier,repeat('k',43)) is null then raise exception 'legitimate issuance failed'; end if;
 end loop;
 begin
   perform public.issue_independent_app_code_v1('vocab',challenge,actor);
   raise exception 'rolling rate cap is reset by consumption';
 exception when program_limit_exceeded then null;
 end;
 update dashboard_private.independent_app_codes set expires_at=clock_timestamp()-interval '1 second' where actor_id=actor;
 code:=public.issue_independent_app_code_v1('vocab',challenge,actor);
 if code is null then raise exception 'rate window failed to reopen'; end if;
end$$;
rollback;
