-- Promote English-team and Management-team director (profiles.role = 'admin')
-- accounts to retest role 'admin' (full control including cancel and delete).
-- Math/Science directors and accounts without English/Management team links remain excluded.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '5s';

create or replace view dashboard_private.retest_eligible_staff_candidate as
 with known_team as (
   select t.id, t.profile_id, team.name
   from public.teacher_catalogs t
   cross join lateral (
     select normalized.name
     from unnest(t.subjects) with ordinality as s(value, idx)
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
   select p.id, p.role::text as dashboard_role,
     membership.has_management, membership.is_management, membership.has_team, english.ids as english_ids
   from public.profiles p join auth.users u on u.id = p.id
   cross join lateral (
     select coalesce(bool_or(k.name in ('management','assistant')), false) as has_management,
       coalesce(bool_or(k.name = 'management'), false) as is_management,
       count(*) > 0 as has_team
     from known_team k where k.profile_id = p.id
   ) membership
   cross join lateral (
     select coalesce(array_agg(x.id order by x.id), '{}'::uuid[]) ids from (
       select k.id from known_team k where k.profile_id = p.id and k.name = 'english' order by k.id limit 33
     ) x
   ) english
   where p.role in ('admin','staff','assistant','teacher')
   and u.deleted_at is null and (u.banned_until is null or u.banned_until <= now())
 )
 select id,
   case
     when dashboard_role = 'admin' and (cardinality(english_ids) between 1 and 32 or is_management) then 'admin'
     when cardinality(english_ids) > 0 then 'teacher'
     else 'assistant'
   end::text as role,
   case
     when dashboard_role = 'admin' and (cardinality(english_ids) between 1 and 32 or is_management) then '{}'::uuid[]
     when cardinality(english_ids) > 0 then english_ids
     else '{}'::uuid[]
   end as catalog_ids
 from team_scope
 where (dashboard_role = 'admin' and (cardinality(english_ids) between 1 and 32 or is_management))
    or (dashboard_role <> 'admin' and cardinality(english_ids) between 1 and 32 and not has_management)
    or (dashboard_role <> 'admin' and cardinality(english_ids) = 0 and (has_management or (not has_team and dashboard_role = 'assistant')));

revoke all on dashboard_private.retest_eligible_staff_candidate from public, anon, authenticated, service_role;

commit;
