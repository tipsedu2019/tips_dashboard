-- Reduce authenticated transfer/withdrawal stats from six source reads to
-- three for an unfiltered tab or four for one facet. Two selected facets retain
-- the original path because the synthetic tail was not consistently better. Staff (100 labels)
-- and teacher (raw common fields, no label cap) continue to use separate sources.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';
do $reuse$
declare
  def text := pg_get_functiondef('dashboard_private.ops_task_list_stats_legacy_v1(text,jsonb)'::regprocedure);
  teacher_start text := '    with k as materialized(select * from dashboard_private.ops_task_numbered_keys_v1(p_type,p_filters)),sc as(';
  teacher_end text := E'  end if;\n  perform dashboard_private.ops_task_page_assert_filters_v1';
  staff_start text := '  elsif p_type in (''withdrawal'',''transfer'') then';
  staff_end text := E'  else\n    with sibling(view_key) as (';
  validation text := E'  perform dashboard_private.ops_task_page_assert_filters_v1(p_type, p_filters);\n';
  teacher_old text; staff_old text;
  teacher_new text := $teacher$    -- ops-stats reuse teacher begin
    if (nullif(p_filters->>'subject','') is null or nullif(p_filters->>'teacher','') is null) then
    with views(view_key) as (values ('applicant'),('operations'),('closed')),
    requests(slice,filters) as (
      select view_key,jsonb_set(p_filters,'{view}',to_jsonb(view_key)) from views
      -- A direct legacy caller can pass a JSON-null view. Keep its original source.
      union all select 'selected',p_filters where p_filters->>'view' is null
      union all select 'without_subject',jsonb_set(p_filters,'{subject}','null')
        where nullif(p_filters->>'subject','') is not null
      union all select 'without_teacher',jsonb_set(p_filters,'{teacher}','null')
        where nullif(p_filters->>'teacher','') is not null
    ), source as materialized (
      select q.slice,s.id,s.task_status from requests q
      cross join lateral dashboard_private.ops_task_numbered_keys_v1(p_type,q.filters) s
    ), selected as (
      select task_status from source where slice=coalesce(p_filters->>'view','selected')
    ), status_counts as (
      select task_status,count(*) n from selected group by task_status
    ), view_counts as (
      select v.view_key,count(r.id) n from views v left join source r on r.slice=v.view_key group by v.view_key
    ), subjects as (
      select coalesce(nullif(t.subject,''),'-') label,count(*) n
      from source r join public.ops_tasks t on t.id=r.id
      where r.slice=case when nullif(p_filters->>'subject','') is null then coalesce(p_filters->>'view','selected') else 'without_subject' end
      group by 1
    ), teachers as (
      select coalesce(nullif(case p_type when 'withdrawal' then w.teacher_name else x.from_teacher_name end,''),'미지정') label,count(*) n
      from source r
      left join public.ops_withdrawal_details w on w.task_id=r.id
      left join public.ops_transfer_details x on x.task_id=r.id
      where r.slice=case when nullif(p_filters->>'teacher','') is null then coalesce(p_filters->>'view','selected') else 'without_teacher' end
      group by 1
    )
    select jsonb_build_object(
      'total',(select coalesce(sum(n),0) from status_counts),
      'byStatus',coalesce((select jsonb_object_agg(task_status,n) from status_counts),'{}'),
      'byView',(select jsonb_object_agg(view_key,n) from view_counts),
      'metrics','{}'::jsonb,
      'facets',jsonb_build_object(
        'subject',coalesce((select jsonb_agg(jsonb_build_object('value',label,'label',label,'count',n) order by label collate dashboard_private.ko_numeric) from subjects),'[]'),
        'teacher',coalesce((select jsonb_agg(jsonb_build_object('value',label,'label',label,'count',n) order by label collate dashboard_private.ko_numeric) from teachers),'[]')
      )
    ) into result;
    return result;
    end if;
    -- ops-stats reuse teacher end
$teacher$;
  staff_new text := $staff$    -- ops-stats reuse staff begin
  if p_type in ('transfer','withdrawal') and (nullif(p_filters->>'subject','') is null or nullif(p_filters->>'teacher','') is null) then
    with views(view_key) as (values ('applicant'),('operations'),('closed')),
    requests(slice,filters) as (
      select view_key,jsonb_set(p_filters,'{view}',to_jsonb(view_key)) from views
      -- A direct legacy caller can pass a JSON-null view. Keep its original source.
      union all select 'selected',p_filters where p_filters->>'view' is null
      union all select 'without_subject',jsonb_set(p_filters,'{subject}','null')
        where nullif(p_filters->>'subject','') is not null
      union all select 'without_teacher',jsonb_set(p_filters,'{teacher}','null')
        where nullif(p_filters->>'teacher','') is not null
    ), source as materialized (
      select q.slice,s.id,s.task_status,
        coalesce(nullif(s.row_data->>'subject',''),'-') subject_label,
        coalesce(nullif(s.row_data#>>'{displayValues,teacher}',''),nullif(s.row_data#>>'{displayValues,fromTeacher}',''),'미지정') teacher_label
      from requests q
      cross join lateral dashboard_private.ops_task_page_source_v1(p_type,q.filters) s
    ), selected as (
      select task_status from source where slice=coalesce(p_filters->>'view','selected')
    ), status_counts as (
      select task_status,count(*) n from selected group by task_status
    ), view_counts as (
      select v.view_key,count(r.id) n from views v left join source r on r.slice=v.view_key group by v.view_key
    ), subjects as (
      select label,n from (
        select r.subject_label label,count(*) n from source r
      where r.slice=case when nullif(p_filters->>'subject','') is null then coalesce(p_filters->>'view','selected') else 'without_subject' end
      group by 1
      ) counts order by label collate dashboard_private.ko_numeric limit 100
    ), teachers as (
      select label,n from (
        select r.teacher_label label,count(*) n from source r
      where r.slice=case when nullif(p_filters->>'teacher','') is null then coalesce(p_filters->>'view','selected') else 'without_teacher' end
      group by 1
      ) counts order by label collate dashboard_private.ko_numeric limit 100
    )
    select jsonb_build_object(
      'total',(select coalesce(sum(n),0) from status_counts),
      'byStatus',coalesce((select jsonb_object_agg(task_status,n) from status_counts),'{}'),
      'byView',(select jsonb_object_agg(view_key,n) from view_counts),
      'metrics','{}'::jsonb,
      'facets',jsonb_build_object(
        'subject',coalesce((select jsonb_agg(jsonb_build_object('value',label,'label',label,'count',n) order by label collate dashboard_private.ko_numeric) from subjects),'[]'),
        'teacher',coalesce((select jsonb_agg(jsonb_build_object('value',label,'label',label,'count',n) order by label collate dashboard_private.ko_numeric) from teachers),'[]')
      )
    ) into result;
    return result;
  end if;
    -- ops-stats reuse staff end
$staff$;
begin
  -- Do not add grants or rewrite any other task type. Fail closed on drift.
  if strpos(def,'-- ops-stats reuse teacher begin')>0 or strpos(def,'-- ops-stats reuse staff begin')>0
    or cardinality(string_to_array(def,teacher_start))<>2 or cardinality(string_to_array(def,teacher_end))<>2
    or cardinality(string_to_array(def,staff_start))<>2 or cardinality(string_to_array(def,staff_end))<>2
    or cardinality(string_to_array(def,validation))<>2 then
    raise exception 'ops_stats_source_anchor_drift' using errcode='55000';
  end if;
  teacher_old:=substr(def,strpos(def,teacher_start),strpos(def,teacher_end)-strpos(def,teacher_start));
  staff_old:=substr(def,strpos(def,staff_start),strpos(def,staff_end)-strpos(def,staff_start));
  if md5(teacher_old)<>'b211f8332a04db66b7927bb1916748ff' or md5(staff_old)<>'23f3df05e6ecc50d4a8e15a4ebb783e7'
    or cardinality(string_to_array(def,E'  if public.current_dashboard_role()=''teacher'' and p_type in (''transfer'',''withdrawal'') then\n    perform dashboard_private.assert_teacher_operational_filters_v1(p_type,p_filters);'))<>2 then
    raise exception 'ops_stats_source_definition_drift' using errcode='55000';
  end if;
  def:=replace(def,teacher_old,teacher_new||teacher_old);
  execute replace(def,validation,validation||staff_new);
end
$reuse$;
commit;
