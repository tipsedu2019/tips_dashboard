-- Retest-only team-derived roles and private projection; grants and activation are separate.
begin;
set local lock_timeout='2s';
set local statement_timeout='5s';
create view dashboard_private.retest_eligible_staff_candidate as
 with known_team as (
   select t.id,t.profile_id,team.name
   from public.teacher_catalogs t
   cross join lateral (
     select normalized.name
     from unnest(t.subjects) with ordinality as s(value,idx)
     cross join lateral (values (case
       when lower(btrim(s.value)) in ('english','영어','영어팀') then 'english'
       when lower(btrim(s.value)) in ('math','수학','수학팀','science','과학','과학팀') then 'other'
       when lower(btrim(s.value)) in ('admin','staff','관리','운영','관리자','운영자','관리팀') then 'management'
       when lower(btrim(s.value)) in ('assistant','assist','조교','조교팀') then 'assistant'
       end)) normalized(name)
     where normalized.name is not null
     order by s.idx limit 1
   ) team
   where t.profile_id is not null
 ), team_scope as (
   select p.id,p.role::text as dashboard_role,
     membership.has_management, membership.has_team, english.ids as english_ids
   from public.profiles p join auth.users u on u.id=p.id
   cross join lateral (
     select coalesce(bool_or(k.name in ('management','assistant')),false) as has_management,
       count(*)>0 as has_team
     from known_team k where k.profile_id=p.id
   ) membership
   cross join lateral (
     select coalesce(array_agg(x.id order by x.id),'{}'::uuid[]) ids from (
       select k.id from known_team k where k.profile_id=p.id and k.name='english' order by k.id limit 33
     ) x
   ) english
   where p.role in ('admin','staff','assistant','teacher')
   and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
 )
 select id, case when cardinality(english_ids)>0 then 'teacher' else 'assistant' end::text as role,
   case when cardinality(english_ids)>0 then english_ids else '{}'::uuid[] end as catalog_ids
 from team_scope
 where (cardinality(english_ids) between 1 and 32 and not has_management)
    or (cardinality(english_ids)=0 and (has_management or (not has_team and dashboard_role='assistant')));
revoke all on dashboard_private.retest_eligible_staff_candidate from public,anon,authenticated,service_role;

-- Account eligibility is shared with the ordered snapshot, but grant issuance,
-- redemption and inspection still independently require a live Auth session.
create or replace function dashboard_private.retest_central_staff_role_v1(p_actor uuid,p_session uuid)
returns text language sql stable set search_path='' as $f$
 select c.role from dashboard_private.retest_eligible_staff_candidate c
 where c.id=p_actor and dashboard_private.independent_app_staff_role_v1(p_actor,p_session) is not null
$f$;
revoke all on function dashboard_private.retest_central_staff_role_v1(uuid,uuid) from public,anon,authenticated,service_role;

create or replace function dashboard_private.independent_app_staff_claim_v1(p_actor uuid,p_session uuid,p_grant uuid)
returns jsonb language sql stable set search_path='' as $f$
 select jsonb_build_object(
   'id',c.id,'role',c.role,'sessionId',p_grant,'teacherCatalogIds',to_jsonb(c.catalog_ids),
   'roleVersion',encode(sha256(convert_to(jsonb_build_array(c.role,to_jsonb(c.catalog_ids))::text,'UTF8')),'hex'))
 from dashboard_private.retest_eligible_staff_candidate c
 where c.id=p_actor and dashboard_private.independent_app_staff_role_v1(p_actor,p_session) is not null
$f$;
revoke all on function dashboard_private.independent_app_staff_claim_v1(uuid,uuid,uuid)
 from public,anon,authenticated,service_role;

create view dashboard_private.retest_projection_cohort as
 select id,role,catalog_ids from dashboard_private.retest_eligible_staff_candidate;
revoke all on dashboard_private.retest_projection_cohort from public,anon,authenticated,service_role;
create table dashboard_private.retest_projection_checkpoint (
 singleton boolean primary key check(singleton),
 revision bigint not null check(revision>=0),
 active jsonb not null,
 issued jsonb
);
insert into dashboard_private.retest_projection_checkpoint values(true,0,'[]',null);
-- One-time historical actor seed from the exact verified, sealed import capture.
-- Only a separate cutover operator may stage it; never grant write to the publisher.
create table dashboard_private.retest_projection_import_seed (
 singleton boolean primary key check(singleton),
 attempt uuid not null,
 digest text not null check(digest ~ '^[a-f0-9]{64}$'),
 actors jsonb not null check(jsonb_typeof(actors)='array' and jsonb_array_length(actors)<=500)
);
alter table dashboard_private.retest_projection_checkpoint enable row level security;
alter table dashboard_private.retest_projection_import_seed enable row level security;
revoke all on dashboard_private.retest_projection_checkpoint,dashboard_private.retest_projection_import_seed from public,anon,authenticated,service_role;
create function dashboard_private.stage_retest_projection_seed_candidate(p_attempt uuid,p_digest text,p_actors jsonb)
returns text language plpgsql security definer set search_path='' set lock_timeout='1000ms' as $$
declare
 old dashboard_private.retest_projection_checkpoint;
 prior dashboard_private.retest_projection_import_seed;
 canonical jsonb;
begin
 if p_attempt is null or p_digest is null or p_digest !~ '^[a-f0-9]{64}$'
    or p_actors is null or jsonb_typeof(p_actors)<>'array'
    or octet_length(p_actors::text)>100000 then
   raise exception 'invalid_import_actor_seed' using errcode='22023';
 end if;
 if jsonb_array_length(p_actors)>500 or exists(
   select 1 from jsonb_array_elements(p_actors) as e(v)
   where jsonb_typeof(v)<>'object' or not(v ?& array['id','role'])
      or v-array['id','role']<>'{}'::jsonb
      or jsonb_typeof(v->'id')<>'string' or jsonb_typeof(v->'role')<>'string'
      or (v->>'id') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      or (v->>'role') not in ('admin','staff','assistant','teacher')
 ) or exists(select 1 from jsonb_array_elements(p_actors) e(v)
   group by v->>'id' having count(*)>1) then
   raise exception 'invalid_import_actor_seed' using errcode='22023';
 end if;
 select coalesce(jsonb_agg(v order by v->>'id'),'[]'::jsonb) into canonical
 from jsonb_array_elements(p_actors) e(v);
 if current_setting('transaction_isolation')<>'read committed' then
   raise exception 'projection_requires_read_committed' using errcode='25001';
 end if;
 select * into strict old from dashboard_private.retest_projection_checkpoint where singleton for update;
 select * into prior from dashboard_private.retest_projection_import_seed where singleton;
 if found then
   if (prior.attempt,prior.digest,prior.actors) is distinct from (p_attempt,p_digest,canonical) then
     raise exception 'import_actor_seed_conflict' using errcode='22023';
   end if;
   return 'unchanged';
 end if;
 if old.revision<>0 then raise exception 'projection_already_started' using errcode='22023'; end if;
 insert into dashboard_private.retest_projection_import_seed values(true,p_attempt,p_digest,canonical);
 return 'staged';
end
$$;
revoke all on function dashboard_private.stage_retest_projection_seed_candidate(uuid,text,jsonb) from public,anon,authenticated,service_role;
create function dashboard_private.capture_retest_projection_v1()
returns jsonb language plpgsql volatile security definer set search_path=''
set lock_timeout='1000ms' set statement_timeout='4s' as $$
declare
  old dashboard_private.retest_projection_checkpoint;
  current_rows jsonb;
  changed jsonb;
  n bigint;
  reply jsonb;
begin
  -- The policy query must obtain a fresh snapshot *after* earlier publishers commit.
  -- A caller with an already-fixed transaction snapshot cannot enforce that ordering.
  if current_setting('transaction_isolation')<>'read committed' then
    raise exception 'projection_requires_read_committed' using errcode='25001';
  end if;
  select * into strict old from dashboard_private.retest_projection_checkpoint where singleton for update;
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'role',role,'catalogIds',catalog_ids)
                         order by id),'[]'::jsonb), count(*)
    into current_rows,n from (select * from dashboard_private.retest_projection_cohort order by id limit 513) c;
  if n>512 then raise exception 'projection_cohort_too_large' using errcode='54000'; end if;
  if old.revision>0 and current_rows=old.active then return old.issued; end if;
  -- Persist explicit removals even when a later good snapshot supersedes an
  -- undelivered one. Pruning has no automatic path in this rehearsal.
  select coalesce(jsonb_agg(out.entry order by out.entry->>'id'),'[]'::jsonb) into changed
  from (
    select live.value||jsonb_build_object('active',true) entry from jsonb_array_elements(current_rows) live
    union all
    select prev.value||jsonb_build_object('active',false,'catalogIds','[]'::jsonb)
    from jsonb_array_elements(case when old.revision=0 then
      coalesce((select actors from dashboard_private.retest_projection_import_seed where singleton),'[]'::jsonb)
      else old.issued->'rows' end) prev
    where not exists(select 1 from jsonb_array_elements(current_rows) live where live.value->>'id'=prev.value->>'id')
  ) out;
  if jsonb_array_length(changed)>1024 then
    raise exception 'projection_history_too_large' using errcode='54000';
  end if;
  reply:=jsonb_build_object('revision',(old.revision+1)::text,'rows',changed);
  update dashboard_private.retest_projection_checkpoint set revision=old.revision+1,active=current_rows,issued=reply where singleton;
  return reply;
end
$$;
revoke all on function dashboard_private.capture_retest_projection_v1() from public,anon,authenticated,service_role;

create function dashboard_private.capture_sealed_retest_projection_candidate(p_attempt uuid,p_digest text)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
begin
 if not exists(select 1 from dashboard_private.retest_projection_import_seed
  where singleton and attempt=p_attempt and digest=p_digest) then
  raise exception 'source_team_witness_mismatch' using errcode='55000';
 end if;
 return dashboard_private.capture_retest_projection_v1();
end
$$;
revoke all on function dashboard_private.capture_sealed_retest_projection_candidate(uuid,text) from public,anon,authenticated,service_role;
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
