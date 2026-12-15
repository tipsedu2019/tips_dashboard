-- Optional registrationScope on the two existing V2 reads only. No table,
-- policy, public signature, projection, legacy filter or write path changes.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';
set local search_path='';

-- This invoker runs with the same RLS as the numbered page. Teachers enter
-- only under the active-account check and sanitizer of the existing gateway.
create function dashboard_private.registration_list_scope_v2(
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

  -- Keep the explicit subject on sibling badges. Only the selected total and
  -- page also use the named subject and director. All predicates refer to t.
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
    -- broad reads. Badges still need all owners, including unassigned tracks.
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
      and (subject_key='all' or t.subject=subject_key)
      and (p_stats or ((selected_subject is null or t.subject=selected_subject)
                      and (owner_id is null or t.director_profile_id=owner_id)))
      and ((p_stats and (t.workflow_status not in ('registered','not_registered','inquiry_only') or (subject_key='all' and t.id is null)))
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
    with memberships as materialized (
      select t.id,t.status,t.director_profile_id,v.view_key,
        (selected_subject is null or t.subject=selected_subject)
        and (owner_id is null or t.director_profile_id=owner_id) as selected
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
      from memberships group by view_key
    ), badges as materialized (
      select k.view_key,coalesce(c.n,0) as n,coalesce(c.mine,0) as mine
      from unnest(array['inquiry','level_test','level_test_requested','level_test_completed',
        'consultation_requested','consultation_completed','waiting','waiting_current_class','waiting_opening',
        'observation','observation_requested','observation_completed','enrollment','payment']) k(view_key)
      left join counts c using(view_key)
    ), statuses as materialized (
      select status,count(distinct id) as n from memberships
      where view_key=requested_view and selected group by status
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
      'facets','{}'::jsonb)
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

-- Reject unexpected default grants or a creating role that would prevent exact rollback.
do $helper$
begin
  if not exists (
    select from pg_proc where oid='dashboard_private.registration_list_scope_v2(jsonb,integer,integer,boolean)'::regprocedure
      and proowner='postgres'::regrole
      and proacl::text='{postgres=X/postgres,authenticated=X/postgres}'
      and encode(sha256(convert_to(pg_get_functiondef(oid),'UTF8')),'hex')='a181bf0107d4b4dea1bc939e760e56e9a66271aa4a9bd89c22ab6dbf2c55fb3d'
  ) then raise exception 'registration_list_scope_helper_drift' using errcode='55000'; end if;
end
$helper$;

-- Install only exact, reviewed source replacements. No request text is executed.
do $guard$
declare
  kind integer;
  target regprocedure;
  before_sha text;
  after_sha text;
  acl text;
  definition text;
begin
  for kind,target,before_sha,after_sha,acl in values
    (1,'public.list_ops_task_numbered_page_v2(text,jsonb,integer,integer)'::regprocedure,
      'd4e17f74e207de773bb7a2d15886cee3c9badb6881048d5f7b1ab5e1c32626e1','00f656f400b39fee1bcb4e0e63734d5259d864de7cfe591d4b278ff523477536',
      '{postgres=X/postgres,authenticated=X/postgres}'),
    (1,'dashboard_private.list_ops_task_numbered_page_v2_common_impl_v1(text,jsonb,integer,integer)'::regprocedure,
      '938eed29cde5f098868c10a2aabfb4b1087a3bc86f8edfc0b43835f34355c729','d964674cff703f9e68292e22a12095440a1e5bfa743cf5a98d91cc71bc80b16a',
      '{postgres=X/postgres}'),
    (2,'dashboard_private.teacher_operational_numbered_v2(text,text,jsonb,integer,integer)'::regprocedure,
      'a3c9342a3a93f42e6a0e844224ccbbe39ba8063e93b62ff4662689f0f9855804','7018067803231e1ceedace0bb2bba08b58a1d92060ea993cbe24045956f36bfa',
      '{postgres=X/postgres,authenticated=X/postgres}'),
    (3,'dashboard_private.ops_registration_task_stats_v2(jsonb)'::regprocedure,
      'a47f8645b0b1f2ed1eb406a49346f4fbae3dd789bf37ba0dc7b2a91ecb89b80d','558364944aac60a08a7be352b3d7ac70138243019ec05a9cb800b9409247bc65',
      '{postgres=X/postgres,authenticated=X/postgres}')
  loop
    definition := pg_get_functiondef(target);
    if encode(sha256(convert_to(definition,'UTF8')),'hex') is distinct from before_sha
      or not exists (select from pg_proc where oid=target and proowner='postgres'::regrole and proacl::text=acl) then
      raise exception 'registration_list_scope_source_drift' using errcode='55000';
    end if;
    if kind=1 then
      definition := replace(definition,$old$  perform dashboard_private.ops_task_page_assert_filters_v1(p_type,p_filters);$old$,$new$  if p_type='registration' and p_filters ? 'registrationScope' then
    return dashboard_private.registration_list_scope_v2(p_filters,p_page,p_page_size,false);
  end if;
  perform dashboard_private.ops_task_page_assert_filters_v1(p_type,p_filters);$new$);
    elsif kind=2 then
      definition := replace(definition,$old$    perform dashboard_private.assert_teacher_operational_filters_v1(p_type,p_filters);$old$,$new$    -- Scoped reads run this same teacher assertion on the five keys after validating the scope.
    if not coalesce(p_type='registration' and p_filters ? 'registrationScope',false) then
      perform dashboard_private.assert_teacher_operational_filters_v1(p_type,p_filters);
    end if;$new$);
    elsif kind=3 then
      definition := replace(definition,$old$  with asserted as materialized ($old$,$new$  select case when p_filters ? 'registrationScope' then
    dashboard_private.registration_list_scope_v2(p_filters,null,null,true)
  else (
  with asserted as materialized ($new$);
    end if;
    if kind=3 then
      definition := replace(definition,$old$    'facets', '{}'::jsonb
  )$old$,$new$    'facets', '{}'::jsonb
  )
  ) end$new$);
    end if;
    if encode(sha256(convert_to(definition,'UTF8')),'hex') is distinct from after_sha then
      raise exception 'registration_list_scope_anchor_drift' using errcode='55000';
    end if;
    execute definition;
    if encode(sha256(convert_to(pg_get_functiondef(target),'UTF8')),'hex') is distinct from after_sha then
      raise exception 'registration_list_scope_result_drift' using errcode='55000';
    end if;
  end loop;
end
$guard$;
commit;
