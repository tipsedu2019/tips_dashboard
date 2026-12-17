-- Populate registrationSubject and registrationOwner facet counts in the
-- existing registration_list_scope_v2 stats path only. No table, policy,
-- public signature, paged query, legacy filter or write path changes.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';
set local search_path='';

-- Require the exact reviewed predecessor definition and ACL before replacing.
do $predecessor$
begin
  if not exists (
    select from pg_proc where oid='dashboard_private.registration_list_scope_v2(jsonb,integer,integer,boolean)'::regprocedure
      and proowner='postgres'::regrole
      and proacl::text='{postgres=X/postgres,authenticated=X/postgres}'
      and encode(sha256(convert_to(pg_get_functiondef(oid),'UTF8')),'hex')='a181bf0107d4b4dea1bc939e760e56e9a66271aa4a9bd89c22ab6dbf2c55fb3d'
  ) then raise exception 'registration_list_scope_helper_drift' using errcode='55000'; end if;
end
$predecessor$;

create or replace function dashboard_private.registration_list_scope_v2(
  p_filters jsonb, p_page integer, p_page_size integer, p_stats boolean
) returns jsonb
language plpgsql stable security invoker
set search_path=''
set timezone='Asia/Seoul'
-- Allow the repeated per-track RLS checks to reuse their plans.
set plan_cache_mode=auto
as $read$
declare
  actor uuid := auth.uid();
  teacher boolean := public.current_dashboard_role()='teacher';
  scope jsonb := p_filters->'registrationScope';
  owner_key text := scope->>'owner';
  subject_key text := scope->>'subject';
  owner_label text;
  owner_subject text;
  owner_id uuid;
  selected_subject text;
  requested_view text := p_filters->>'view';
  terminal boolean := requested_view in ('registered','not_registered','inquiry_only','completed');
  needle text := nullif(regexp_replace(lower(btrim(p_filters->>'search')),'[[:space:]-]+','','g'),'');
  task_statuses text[];
  raw_stages text[];
  page_offset bigint;
  result jsonb;
begin
  if actor is null then
    raise exception 'ops_task_auth_required' using errcode='42501';
  end if;
  if teacher then
    if current_user <> 'postgres' then
      raise exception 'operational_common_read_forbidden' using errcode='42501';
    end if;
  elsif not dashboard_private.registration_observation_current_actor_is_active_manager_v1() then
    raise exception 'operational_common_read_forbidden' using errcode='42501';
  end if;

  if p_stats is null or (p_stats and (p_page is not null or p_page_size is not null))
    or (not p_stats and (p_page is null or p_page<1 or p_page_size is null or p_page_size not in (10,15,20))) then
    raise exception 'ops_task_numbered_request_invalid' using errcode='22023';
  end if;
  if jsonb_typeof(scope) is distinct from 'object'
    or jsonb_typeof(scope->'owner') is distinct from 'string'
    or jsonb_typeof(scope->'subject') is distinct from 'string'
    or subject_key not in ('all','영어','수학','과학')
    or p_filters->'consultationOwnerId' is distinct from 'null'::jsonb
    or jsonb_typeof(p_filters->'view') is distinct from 'string'
    or jsonb_typeof(p_filters->'statuses') is distinct from 'array' then
    raise exception 'ops_task_filters_invalid' using errcode='22023';
  end if;
  if scope - array['subject','owner'] <> '{}'::jsonb then
    raise exception 'ops_task_filters_invalid' using errcode='22023';
  end if;
  if owner_key='mine' then
    owner_id := actor;
  elsif owner_key<>'all' then
    select s,label into owner_subject,owner_label from (values
      ('english-1','영어','강부희'),('english-2','영어','김민경'),('english-3','영어','정보영'),
      ('math-1','수학','강정은'),('math-2','수학','양소윤'),('science-1','과학','김법균')
    ) names(k,s,label) where k=owner_key;
    if not found or subject_key not in ('all',owner_subject) then
      raise exception 'ops_task_filters_invalid' using errcode='22023';
    end if;
  end if;

  -- Keep both legacy validators strict. Neither V1 nor the cursor accepts the new key.
  if teacher then
    perform dashboard_private.assert_teacher_operational_filters_v1('registration',p_filters-'registrationScope');
  else
    perform dashboard_private.ops_task_page_assert_filters_v1('registration',p_filters-'registrationScope');
  end if;
  if owner_label is not null then
    -- Resolve the one visible catalog link, never the task label or a grade rule.
    -- The established principal contract is a visible admin. Science requires
    -- the active subject capability, including its verified account and team.
    with links as materialized (
      select c.id,c.profile_id,c.subjects from public.teacher_catalogs c
      where c.is_visible and btrim(c.name)=owner_label limit 2
    )
    select p.id into owner_id from links c join public.profiles p on p.id=c.profile_id
    where not exists (select from links offset 1)
      and (p.teacher_catalog_id is null or p.teacher_catalog_id=c.id)
      and case when owner_subject='과학' then '과학팀'=any(c.subjects) and exists (
        select from public.list_registration_subject_capabilities_v1() a
        where a.subject='과학' and a.is_active and a.default_director_profile_id=p.id
      ) else p.role='admin' end;
    if owner_id is null then
      raise exception 'registration_owner_unavailable' using errcode='22023';
    end if;
  end if;
  selected_subject := coalesce(owner_subject,nullif(subject_key,'all'));
  task_statuses := array(select jsonb_array_elements_text(p_filters->'statuses'));
  -- Cheap raw-stage predicates can use the existing queue indexes before any
  -- revision-aware level decision. Completion can originate on a requested row.
  raw_stages := case requested_view
    when 'level_test' then array['level_test_requested','level_test_completed']
    when 'level_test_completed' then array['level_test_requested','level_test_completed']
    when 'waiting' then array['waiting_new_class','waiting_next_opening','waiting_current_class']
    when 'waiting_opening' then array['waiting_new_class','waiting_next_opening']
    when 'observation' then array['observation_booking_pending','observation_requested','observation_feedback_pending','observation_completed']
    when 'observation_requested' then array['observation_booking_pending','observation_requested','observation_feedback_pending']
    when 'enrollment' then array['enrollment_requested']
    when 'payment' then array['payment_in_progress']
    when 'completed' then array['registered','not_registered','inquiry_only']
    else array[requested_view] end;
  page_offset := (p_page::bigint-1)*p_page_size;

  -- Keep the explicit subject on sibling badges and owner facets, while stats
  -- retains sibling subjects so subject facet counts stay complete.
  with tracks as not materialized (
    select task.id,task.status,task.updated_at,t.id as track_id,t.subject,t.director_profile_id,
      case t.workflow_status
        when 'level_test_requested' then dashboard_private.effective_level_test_stage_v2(
          t.id,t.task_id,t.workflow_status,t.workflow_revision)
        when 'waiting_new_class' then 'waiting_opening'
        when 'waiting_next_opening' then 'waiting_opening'
        when 'observation_booking_pending' then 'observation_requested'
        when 'observation_feedback_pending' then 'observation_requested'
        when 'enrollment_requested' then 'enrollment'
        when 'payment_in_progress' then 'payment'
        else coalesce(t.workflow_status,'inquiry') end as view_key,
      case when t.pipeline_status='consultation_waiting' then 0 else 1 end as priority,
      case when t.pipeline_status='consultation_waiting' then (
        select phone.ready_at from public.ops_registration_consultations phone
        where phone.track_id=t.id and phone.mode='phone' and phone.status='waiting'
        order by phone.created_at desc,phone.id desc limit 1
      ) end as ready_at
    from public.ops_tasks task
    -- Mutually exclusive paths keep the director index usable after repeated
    -- broad reads. Badges and facets still need all owners, including unassigned tracks.
    left join (
      select task_id,id,subject,director_profile_id,workflow_status,workflow_revision,pipeline_status
      from public.ops_registration_subject_tracks
      where archived_at is null and (p_stats or owner_id is null)
      union all
      select task_id,id,subject,director_profile_id,workflow_status,workflow_revision,pipeline_status
      from public.ops_registration_subject_tracks
      where archived_at is null and not p_stats and owner_id is not null and director_profile_id=owner_id
    ) t on t.task_id=task.id
    where task.type='registration'
      and (cardinality(task_statuses)=0 or task.status=any(task_statuses))
      and (p_stats or subject_key='all' or t.subject=subject_key)
      and (p_stats or ((selected_subject is null or t.subject=selected_subject)
                      and (owner_id is null or t.director_profile_id=owner_id)))
      and ((p_stats and (t.workflow_status not in ('registered','not_registered','inquiry_only') or t.id is null))
        or (not p_stats and (t.workflow_status=any(raw_stages)
          or (t.id is null and owner_key='all' and subject_key='all' and requested_view='inquiry'))))
      -- Check optional fields only for surviving tracks. A missing detail row
      -- must still allow a match on the task, subject or linked director.
      and (needle is null or exists (
        select from (values (task.id)) parent(id)
        left join public.ops_registration_details detail on detail.task_id=parent.id
        left join public.profiles director on director.id=t.director_profile_id
        where regexp_replace(lower(concat_ws(' ',
          task.student_name,case when not teacher then task.title end,
          case when not teacher then detail.parent_phone end,case when not teacher then detail.student_phone end,
          detail.school_grade,detail.school_name,case when not teacher then detail.request_note end,
          t.subject,director.name,
          case when not teacher then (
            select a.place from public.ops_registration_consultations c
            join public.ops_registration_appointments a on a.id=c.appointment_id
            where c.track_id=t.id and c.mode='visit' and c.status='scheduled'
              and a.kind='visit_consultation' and a.status='scheduled'
            order by c.created_at desc,c.id desc limit 1
          ) end
        )),'[[:space:]-]+','','g') like '%'||needle||'%'))
  )
  select case when p_stats then (
    with all_memberships as materialized (
      select t.id,t.status,t.track_id,t.subject,t.director_profile_id,v.view_key,
        (subject_key='all' or t.subject=subject_key) as in_subject,
        coalesce((selected_subject is null or t.subject=selected_subject)
          and (owner_id is null or t.director_profile_id=owner_id), false) as selected
      from tracks t
      cross join lateral (values (t.view_key),(case
        when t.view_key in ('level_test_requested','level_test_completed') then 'level_test'
        when t.view_key in ('waiting_current_class','waiting_opening') then 'waiting'
        when t.view_key in ('observation_requested','observation_completed') then 'observation'
      end)) v(view_key)
      where v.view_key is not null
    ), counts as (
      select view_key,count(distinct id) as n,
        count(distinct id) filter (where director_profile_id=actor) as mine
      from all_memberships where in_subject group by view_key
    ), badges as materialized (
      select k.view_key,coalesce(c.n,0) as n,coalesce(c.mine,0) as mine
      from unnest(array['inquiry','level_test','level_test_requested','level_test_completed',
        'consultation_requested','consultation_completed','waiting','waiting_current_class','waiting_opening',
        'observation','observation_requested','observation_completed','enrollment','payment']) k(view_key)
      left join counts c using(view_key)
    ), statuses as materialized (
      select status,count(distinct id) as n from all_memberships
      where view_key=requested_view and in_subject and selected group by status
    ), view_memberships as materialized (
      select id,subject,director_profile_id,in_subject from all_memberships
      where not terminal and view_key=requested_view
    ), subject_facets as (
      select jsonb_agg(jsonb_build_object('value',s.k,'label',s.label,'count',coalesce(c.n,0)) order by s.ord) as items
      from (values
        ('all','전체 과목',1),('영어','영어',2),('수학','수학',3),('과학','과학',4)
      ) s(k,label,ord)
      left join lateral (
        select count(distinct m.id) as n from view_memberships m
        where s.k='all' or m.subject=s.k
      ) c on true
    ), resolved_owners as materialized (
      select ns.k,ns.s,ns.label,ns.ord,
        (
          with links as materialized (
            select c.id,c.profile_id,c.subjects from public.teacher_catalogs c
            where c.is_visible and btrim(c.name)=ns.label limit 2
          )
          select p.id from links c join public.profiles p on p.id=c.profile_id
          where not exists (select from links offset 1)
            and (p.teacher_catalog_id is null or p.teacher_catalog_id=c.id)
            and case when ns.s='과학' then '과학팀'=any(c.subjects) and exists (
              select from public.list_registration_subject_capabilities_v1() a
              where a.subject='과학' and a.is_active and a.default_director_profile_id=p.id
            ) else p.role='admin' end
        ) as profile_id
      from (values
        ('english-1','영어','강부희',1),('english-2','영어','김민경',2),('english-3','영어','정보영',3),
        ('math-1','수학','강정은',4),('math-2','수학','양소윤',5),('science-1','과학','김법균',6)
      ) ns(k,s,label,ord)
      where not terminal and (subject_key='all' or ns.s=subject_key)
    ), owner_facets as (
      select jsonb_agg(jsonb_build_object('value',o.k,'label',o.label,'count',o.n) order by o.ord) as items
      from (
        select 'mine'::text as k,'내 담당'::text as label,0 as ord,
          (select count(distinct m.id) from view_memberships m where m.in_subject and m.director_profile_id=actor) as n
        union all
        select 'all'::text,'전체'::text,1,
          (select count(distinct m.id) from view_memberships m where m.in_subject)
        union all
        select ro.k,ro.label,ro.ord+1,
          (select count(distinct m.id) from view_memberships m
           where m.in_subject and m.subject=ro.s and m.director_profile_id=ro.profile_id)
        from resolved_owners ro
      ) o
    )
    select jsonb_build_object(
      'total',case when not terminal then coalesce((select sum(n) from statuses),0) end,
      'byStatus',coalesce((select jsonb_object_agg(status,n) from statuses),'{}'::jsonb),
      'byView',(select jsonb_object_agg(view_key,n) from badges),
      'metrics',jsonb_build_object(
        'consultationMine',coalesce((select mine from badges where view_key=requested_view
          and view_key in ('consultation_requested','consultation_completed')),0),
        'consultationAll',coalesce((select n from badges where view_key=requested_view
          and view_key in ('consultation_requested','consultation_completed')),0)),
      'facets',case when terminal then '{}'::jsonb else jsonb_build_object(
        'registrationSubject',coalesce((select items from subject_facets),'[]'::jsonb),
        'registrationOwner',coalesce((select items from owner_facets),'[]'::jsonb)
      ) end)
  ) else (
    -- One representative per task. History limits the key set itself, before
    -- projection. Its extra key is never projected or counted as a result.
    with eligible as materialized (
      select distinct on (updated_at,id) id,track_id,updated_at,priority,ready_at
      from tracks
      where requested_view not in ('level_test_requested','level_test_completed') or view_key=requested_view
      order by updated_at desc,id,priority,ready_at nulls last,track_id
      offset case when terminal then page_offset else 0 end
      limit case when terminal then p_page_size+1 end
    ), selected as materialized (
      select id,track_id,row_number() over (order by
        case when requested_view='consultation_requested' then priority end,
        case when requested_view='consultation_requested' then ready_at end nulls last,
        case when requested_view<>'consultation_requested' then updated_at end desc,id) as ord
      from eligible order by ord
      offset case when terminal then 0 else page_offset end limit p_page_size
    ), keys as (
      select array_agg(id order by ord) as ids,array_agg(track_id order by ord) as track_ids from selected
    )
    select jsonb_build_object(
      'rows',coalesce((select jsonb_agg(dto.row_data order by s.ord)
        from keys cross join lateral dashboard_private.ops_task_numbered_project_v1('registration',keys.ids,keys.track_ids) dto
        join selected s on s.id=dto.id),'[]'::jsonb),
      'page',p_page,'pageSize',p_page_size,'totalCount',case when not terminal then (select count(*) from eligible) end
    ) || case when terminal then jsonb_build_object('hasNextPage',exists(select from eligible offset p_page_size))
      else '{}'::jsonb end
  ) end into result;
  return result;
end
$read$;

revoke all on function dashboard_private.registration_list_scope_v2(jsonb,integer,integer,boolean)
  from public,anon,authenticated,service_role;
grant execute on function dashboard_private.registration_list_scope_v2(jsonb,integer,integer,boolean) to authenticated;

do $post$
begin
  if not exists (
    select from pg_proc where oid='dashboard_private.registration_list_scope_v2(jsonb,integer,integer,boolean)'::regprocedure
      and proowner='postgres'::regrole
      and proacl::text='{postgres=X/postgres,authenticated=X/postgres}'
      and not prosecdef
      and provolatile='s'
      and proconfig @> array['search_path=""','TimeZone=Asia/Seoul','plan_cache_mode=auto']
  ) then raise exception 'registration_list_scope_helper_drift' using errcode='55000'; end if;
end
$post$;

commit;
