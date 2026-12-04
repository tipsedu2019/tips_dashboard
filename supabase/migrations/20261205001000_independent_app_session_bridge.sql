-- Additive, default-closed until staff authentication and the vocabulary machine credential are configured.
-- This is not a user access change or a service-role credential.
begin;
set local lock_timeout='2s';
set local statement_timeout='5s';

create table dashboard_private.independent_app_callers (
  audience text primary key check (audience = 'vocab'),
  credential_sha256 bytea not null unique check (octet_length(credential_sha256)=32),
  active boolean not null default false,
  generation uuid not null default gen_random_uuid()
);
create function dashboard_private.new_independent_app_caller_generation_v1()
returns trigger language plpgsql set search_path='' as $f$
begin
  if new.credential_sha256 is distinct from old.credential_sha256 or new.active is distinct from old.active then
    new.generation:=gen_random_uuid();
  else
    new.generation:=old.generation;
  end if;
  return new;
end
$f$;
revoke all on function dashboard_private.new_independent_app_caller_generation_v1()
  from public, anon, authenticated, service_role;
create trigger independent_app_rotate_caller_generation before update on dashboard_private.independent_app_callers
  for each row execute function dashboard_private.new_independent_app_caller_generation_v1();
create table dashboard_private.independent_app_codes (
  code_sha256 bytea primary key check (octet_length(code_sha256)=32),
  audience text not null references dashboard_private.independent_app_callers(audience),
  caller_generation uuid not null,
  actor_id uuid not null,
  auth_session_id uuid not null,
  pkce_challenge text not null check (pkce_challenge ~ '^[A-Za-z0-9_-]{43}$'),
  expires_at timestamptz not null,
  consumed_at timestamptz
);
create index independent_app_codes_expiry on dashboard_private.independent_app_codes(expires_at);
create index independent_app_codes_actor_expiry on dashboard_private.independent_app_codes(actor_id, expires_at);
create table dashboard_private.independent_app_grants (
  grant_id uuid primary key default gen_random_uuid(),
  audience text not null references dashboard_private.independent_app_callers(audience),
  caller_generation uuid not null,
  actor_id uuid not null,
  auth_session_id uuid not null,
  expires_at timestamptz not null
);
create index independent_app_grants_expiry on dashboard_private.independent_app_grants(expires_at);

alter table dashboard_private.independent_app_callers enable row level security;
alter table dashboard_private.independent_app_codes enable row level security;
alter table dashboard_private.independent_app_grants enable row level security;
revoke all on dashboard_private.independent_app_callers, dashboard_private.independent_app_codes,
  dashboard_private.independent_app_grants from public, anon, authenticated, service_role;

-- Do not use current_dashboard_role's fallback or any user-editable metadata.
create function dashboard_private.independent_app_staff_role_v1(p_actor uuid, p_session uuid)
returns text language sql stable set search_path='' as $f$
  select p.role from public.profiles p
  join auth.users u on u.id=p.id
  join auth.sessions s on s.id=p_session and s.user_id=u.id
  where p.id=p_actor and p.role in ('admin','staff','assistant','teacher')
    and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
    and (s.not_after is null or s.not_after>now())
    -- Treat a lingering access JWT/session row with no live refresh token as signed out.
    and exists(select 1 from auth.refresh_tokens r where r.session_id=s.id and r.revoked=false)
$f$;
revoke all on function dashboard_private.independent_app_staff_role_v1(uuid,uuid)
  from public, anon, authenticated, service_role;

-- Minimal current permission metadata for the retest backend. No emails, names, classes or students.
-- Hiding a teacher catalog affects new selection, not the legacy profile-link authorization test.
create function dashboard_private.independent_app_staff_claim_v1(p_actor uuid, p_session uuid, p_grant uuid)
returns jsonb language sql stable set search_path='' as $f$
  select jsonb_build_object(
    'id',p_actor,'role',a.role,'sessionId',p_grant,'teacherCatalogIds',links.ids,
    'roleVersion',encode(sha256(convert_to(jsonb_build_array(a.role,links.ids)::text,'UTF8')),'hex')
  )
  from (select dashboard_private.independent_app_staff_role_v1(p_actor,p_session) role) a
  cross join lateral (
    select coalesce(jsonb_agg(t.id order by t.id),'[]'::jsonb) ids,count(*) as total
    from (
      select id from public.teacher_catalogs where profile_id=p_actor and a.role='teacher' order by id limit 33
    ) t
  ) links
  where a.role is not null and links.total<=32
$f$;
revoke all on function dashboard_private.independent_app_staff_claim_v1(uuid,uuid,uuid)
  from public, anon, authenticated, service_role;


-- This public RPC is callable only under a real authenticated Dashboard session.
-- p_verified_subject is an equality check against auth.uid(), never a delegated identity.
create function public.issue_independent_app_code_v1(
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
  if dashboard_private.independent_app_staff_role_v1(v_actor,v_session) is null then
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

-- Public transport for separate app servers, gated by an audience-specific machine credential.
-- A matching PKCE S256 verifier, unexpired code, live auth session and exact staff role are required.
create function public.redeem_independent_app_code_v1(
  p_audience text,p_code text,p_verifier text,p_caller_credential text
) returns jsonb language plpgsql security definer set search_path='' set lock_timeout='1250ms'
as $f$
declare v_actor uuid; v_session uuid; v_grant uuid := gen_random_uuid(); v_generation uuid; v_claim jsonb; v_challenge text;
begin
  if p_audience is null or p_audience <> 'vocab' or p_code is null or p_code !~ '^[A-Za-z0-9_-]{43}$'
    or p_verifier is null or p_verifier !~ '^[A-Za-z0-9_-]{43}$'
    or p_caller_credential is null or p_caller_credential !~ '^[A-Za-z0-9_-]{43,86}$' then return null; end if;
  select generation into v_generation from dashboard_private.independent_app_callers where audience=p_audience and active
    and credential_sha256=sha256(convert_to(p_caller_credential,'UTF8')) for share;
  if not found then return null; end if;
  v_challenge:=translate(rtrim(encode(sha256(convert_to(p_verifier,'UTF8')),'base64'),'='),'+/','-_');
  update dashboard_private.independent_app_codes set consumed_at=clock_timestamp()
    where code_sha256=sha256(convert_to(p_code,'UTF8')) and audience=p_audience
      and caller_generation=v_generation and consumed_at is null
      and pkce_challenge=v_challenge and expires_at>clock_timestamp()
    returning actor_id,auth_session_id into v_actor,v_session;
  if not found then return null; end if;
  v_claim:=dashboard_private.independent_app_staff_claim_v1(v_actor,v_session,v_grant);
  if v_claim is null then return null; end if;
  insert into dashboard_private.independent_app_grants(grant_id,audience,caller_generation,actor_id,auth_session_id,expires_at)
    values(v_grant,p_audience,v_generation,v_actor,v_session,clock_timestamp()+interval '1 hour');
  return v_claim;
end
$f$;
revoke all on function public.redeem_independent_app_code_v1(text,text,text,text) from public, anon, authenticated, service_role;
grant execute on function public.redeem_independent_app_code_v1(text,text,text,text) to anon;

-- The opaque grant never carries an Auth JWT or a Dashboard session ID to the app.
-- Re-check live role/session on authorized independent operations rather than trusting old grants.
create function public.inspect_independent_app_session_v1(
  p_audience text,p_grant uuid,p_caller_credential text
) returns jsonb language sql stable security definer set search_path=''
as $f$
  select dashboard_private.independent_app_staff_claim_v1(g.actor_id,g.auth_session_id,g.grant_id)
  from dashboard_private.independent_app_callers c
  join dashboard_private.independent_app_grants g on g.audience=c.audience and g.caller_generation=c.generation
  where c.audience=p_audience and c.active
    and p_caller_credential ~ '^[A-Za-z0-9_-]{43,86}$'
    and c.credential_sha256=sha256(convert_to(p_caller_credential,'UTF8'))
    and g.grant_id=p_grant and g.expires_at>now()
$f$;
revoke all on function public.inspect_independent_app_session_v1(text,uuid,text) from public, anon, authenticated, service_role;
grant execute on function public.inspect_independent_app_session_v1(text,uuid,text) to anon;

commit;
