-- Isolated PG17 only. Synthetic identities and keys never accepted in the real environment.
begin;
insert into auth.users(id) values ('10000000-0000-4000-8000-000000000001'),('10000000-0000-4000-8000-000000000002');
insert into public.profiles(id,role) values ('10000000-0000-4000-8000-000000000001','teacher'),('10000000-0000-4000-8000-000000000002','viewer');
insert into auth.sessions(id,user_id) values ('10000000-0000-4000-8000-000000001001','10000000-0000-4000-8000-000000000001'),('10000000-0000-4000-8000-000000001002','10000000-0000-4000-8000-000000000002');
insert into dashboard_private.independent_app_callers values ('vocab',sha256(convert_to(repeat('k',43),'UTF8')),true);

do $$
declare
 actor uuid:='10000000-0000-4000-8000-000000000001';
 session_id uuid:='10000000-0000-4000-8000-000000001001';
 other_actor uuid:='10000000-0000-4000-8000-000000000002';
 verifier text:=repeat('v',43);
 challenge text;
 code text;
 receipt jsonb;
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
 if receipt->>'role' is distinct from 'teacher' or receipt->>'id' is distinct from actor::text or receipt->>'sessionId'=session_id::text then
   raise exception 'unexpected grant';
 end if;
 grant_id:=(receipt->>'sessionId')::uuid;
 if public.redeem_independent_app_code_v1('vocab',code,verifier,repeat('k',43)) is not null or
    public.inspect_independent_app_session_v1('disabled_app',grant_id,repeat('k',43)) is not null or
    public.inspect_independent_app_session_v1('vocab',grant_id,repeat('k',43)) is distinct from receipt then
   raise exception 'replay or audience validation failed';
 end if;
 update public.profiles set role='staff' where id=actor;
 result:=public.inspect_independent_app_session_v1('vocab',grant_id,repeat('k',43));
 if result->>'role' is distinct from 'staff' then raise exception 'role should be fresh'; end if;
 update auth.users set banned_until=clock_timestamp()+interval '1 hour' where id=actor;
 if public.inspect_independent_app_session_v1('vocab',grant_id,repeat('k',43)) is not null then raise exception 'staff revocation ignored'; end if;
 update auth.users set banned_until=null where id=actor;
 code:=public.issue_independent_app_code_v1('vocab',challenge,actor);
 update dashboard_private.independent_app_codes set expires_at=clock_timestamp()-interval '1 ms' where code_sha256=sha256(convert_to(code,'UTF8'));
 if public.redeem_independent_app_code_v1('vocab',code,verifier,repeat('k',43)) is not null then raise exception 'expired code accepted'; end if;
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
rollback;
