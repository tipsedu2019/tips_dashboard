-- Retest-specific authorization, managed in the Dashboard, before activating vocab.
-- Separate from account creation and from every other application's permissions.
-- No production identities are seeded. Assistant grants require the verified UUIDs.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '5s';

create table dashboard_private.retest_enabled_assistants (
  profile_id uuid primary key references public.profiles(id) on delete cascade
);
alter table dashboard_private.retest_enabled_assistants enable row level security;
revoke all on dashboard_private.retest_enabled_assistants from public, anon, authenticated, service_role;

create function dashboard_private.retest_catalog_has_english_v1(p_subjects text[])
returns boolean language sql immutable set search_path='' as $f$
  select exists(
    select 1 from unnest(p_subjects) as s(subject)
    where lower(btrim(s.subject)) in ('영어','영어팀','english')
  )
$f$;
revoke all on function dashboard_private.retest_catalog_has_english_v1(text[]) from public, anon, authenticated, service_role;

create function dashboard_private.retest_central_staff_role_v1(p_actor uuid, p_session uuid)
returns text language sql stable set search_path='' as $f$
  select a.role
  from (select dashboard_private.independent_app_staff_role_v1(p_actor,p_session) as role) a
  where a.role in ('admin','staff')
     or (a.role='assistant' and exists (
       select 1 from dashboard_private.retest_enabled_assistants r where r.profile_id=p_actor
     ))
     or (a.role='teacher' and exists (
       select 1 from public.teacher_catalogs t where t.profile_id=p_actor and t.is_visible
       and t.dashboard_role='teacher' and dashboard_private.retest_catalog_has_english_v1(t.subjects)
     ))
$f$;
revoke all on function dashboard_private.retest_central_staff_role_v1(uuid,uuid) from public, anon, authenticated, service_role;

create or replace function dashboard_private.independent_app_staff_claim_v1(p_actor uuid, p_session uuid, p_grant uuid)
returns jsonb language sql stable set search_path='' as $f$
  select jsonb_build_object(
    'id',p_actor,'role',a.role,'sessionId',p_grant,'teacherCatalogIds',links.ids,
    'roleVersion',encode(sha256(convert_to(jsonb_build_array(a.role,links.ids)::text,'UTF8')),'hex')
  )
  from (select dashboard_private.retest_central_staff_role_v1(p_actor,p_session) role) a
  cross join lateral (
    select coalesce(jsonb_agg(t.id order by t.id),'[]'::jsonb) ids,count(*) as total
    from (
      select id from public.teacher_catalogs where profile_id=p_actor and a.role='teacher'
        and is_visible and dashboard_role='teacher'
        and dashboard_private.retest_catalog_has_english_v1(subjects)
      order by id limit 33
    ) t
  ) links
  where a.role is not null and links.total<=32
$f$;
revoke all on function dashboard_private.independent_app_staff_claim_v1(uuid,uuid,uuid)
  from public, anon, authenticated, service_role;


create or replace function public.issue_independent_app_code_v1(
  p_audience text,p_challenge text,p_verified_subject uuid
) returns text language plpgsql security definer set search_path='' set lock_timeout='1250ms'
as $f$
declare
  v_actor uuid := (select auth.uid());
  v_session uuid;
  v_code text;
  v_generation uuid;
  v_now timestamptz := clock_timestamp();
begin
  if v_actor is null or p_verified_subject is distinct from v_actor
    or p_challenge is null or p_challenge !~ '^[A-Za-z0-9_-]{43}$'
    or p_audience is null or p_audience <> 'vocab'
    or coalesce(auth.jwt()->>'session_id','') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    then raise exception 'independent_app_access_denied' using errcode='42501';
  end if;
  v_session:=(auth.jwt()->>'session_id')::uuid;
  if dashboard_private.retest_central_staff_role_v1(v_actor,v_session) is null then
    raise exception 'independent_app_access_denied' using errcode='42501';
  end if;
  select generation into v_generation from dashboard_private.independent_app_callers
    where audience=p_audience and active for share;
  if not found then raise exception 'independent_app_access_denied' using errcode='42501'; end if;

  -- All contention is per actor, independent of class, app or other Dashboard workflows.
  if not pg_try_advisory_xact_lock(hashtextextended('independent-app-code-issue:'||v_actor::text,0))
    then raise exception 'independent_app_issuance_busy' using errcode='54000';
  end if;
  -- Retain hashed consumed codes until their existing 60s expiry so successful redemptions
  -- do not reset the per-actor cap; no separate rate tracking or cron.
  if (select count(*) from (select 1 from dashboard_private.independent_app_codes
      where actor_id=v_actor and expires_at>v_now limit 6) active_codes)>=6
    then raise exception 'independent_app_issuance_busy' using errcode='54000';
  end if;
  delete from dashboard_private.independent_app_codes where code_sha256 in (
    select code_sha256 from dashboard_private.independent_app_codes where expires_at<=v_now
    order by expires_at limit 16 for update skip locked
  );
  delete from dashboard_private.independent_app_grants where grant_id in (
    select grant_id from dashboard_private.independent_app_grants where expires_at<=v_now
    order by expires_at limit 16 for update skip locked
  );

  -- Two independent UUIDv4 values give 244 random bits; output is unpadded URL-safe base64.
  v_code:=translate(rtrim(encode(decode(replace(gen_random_uuid()::text||gen_random_uuid()::text,'-',''),'hex'),'base64'),'='),'+/','-_');
  insert into dashboard_private.independent_app_codes(code_sha256,audience,caller_generation,actor_id,auth_session_id,pkce_challenge,expires_at)
    values(sha256(convert_to(v_code,'UTF8')),p_audience,v_generation,v_actor,v_session,p_challenge,clock_timestamp()+interval '60 seconds');
  return v_code;
end
$f$;
revoke all on function public.issue_independent_app_code_v1(text,text,uuid) from public, anon, authenticated, service_role;
grant execute on function public.issue_independent_app_code_v1(text,text,uuid) to authenticated;

commit;
