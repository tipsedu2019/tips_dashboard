begin;

-- Extend the existing read contract only. Aggregate keys remain valid for
-- existing clients. Match exactly the active definitions or roll back.
do $registration_read_views$
declare
  v_target regprocedure;
  v_def text;
  v_anchor text;
  v_expand text;
begin
  v_def := pg_catalog.pg_get_functiondef('dashboard_private.ops_task_page_assert_filters_v1(text,jsonb)'::regprocedure);
  v_anchor := $old$'inquiry','level_test','consultation_requested','consultation_completed','waiting',
      'observation','enrollment','payment','completed'$old$;
  if length(v_def) - length(replace(v_def, v_anchor, '')) <> length(v_anchor) then
    raise exception using errcode = '55000', message = 'registration_split_filter_definition_drift';
  end if;
  execute replace(v_def, v_anchor, v_anchor || $extra$,
      'waiting_opening','waiting_current_class','registered','not_registered','inquiry_only'$extra$);

  foreach v_target in array array[
    'dashboard_private.ops_task_numbered_keys_v1(text,jsonb)'::regprocedure,
    'dashboard_private.ops_task_page_source_v1(text,jsonb)'::regprocedure
  ] loop
    v_def := pg_catalog.pg_get_functiondef(v_target);
    foreach v_anchor in array array['summary','search_track'] loop
      v_expand := format($old$when 'completed' then %1$s.workflow_status in ('registered','not_registered','inquiry_only')$old$,v_anchor);
      if length(v_def) - length(replace(v_def, v_expand, '')) <> length(v_expand) then
        raise exception using errcode = '55000', message = 'registration_split_page_definition_drift';
      end if;
      v_def := replace(v_def, v_expand, v_expand || format($new$
          when 'waiting_opening' then %1$s.workflow_status in ('waiting_new_class','waiting_next_opening')
          when 'waiting_current_class' then %1$s.workflow_status = 'waiting_current_class'
          when 'registered' then %1$s.workflow_status = 'registered'
          when 'not_registered' then %1$s.workflow_status = 'not_registered'
          when 'inquiry_only' then %1$s.workflow_status = 'inquiry_only'$new$,v_anchor));
    end loop;
    execute v_def;
  end loop;

  v_def := pg_catalog.pg_get_functiondef('dashboard_private.ops_registration_task_stats_v1(jsonb)'::regprocedure);
  v_anchor := '), memberships as materialized (';
  if length(v_def) - length(replace(v_def, v_anchor, '')) <> length(v_anchor) then
    raise exception using errcode = '55000', message = 'registration_split_stats_membership_drift';
  end if;
  v_def := replace(v_def, v_anchor, '), exact_memberships as materialized (');

  v_anchor := $old$when summary.workflow_status in (
          'waiting_current_class', 'waiting_new_class', 'waiting_next_opening'
        ) then 'waiting'$old$;
  if length(v_def) - length(replace(v_def, v_anchor, '')) <> length(v_anchor) then
    raise exception using errcode = '55000', message = 'registration_split_stats_waiting_drift';
  end if;
  v_def := replace(v_def, v_anchor, $new$when summary.workflow_status = 'waiting_current_class' then 'waiting_current_class'
        when summary.workflow_status in ('waiting_new_class', 'waiting_next_opening') then 'waiting_opening'$new$);

  v_anchor := $old$when summary.workflow_status in ('registered', 'not_registered', 'inquiry_only') then 'completed'$old$;
  if length(v_def) - length(replace(v_def, v_anchor, '')) <> length(v_anchor) then
    raise exception using errcode = '55000', message = 'registration_split_stats_completed_drift';
  end if;
  v_def := replace(v_def, v_anchor, $new$when summary.workflow_status in ('registered', 'not_registered', 'inquiry_only') then summary.workflow_status$new$);

  v_anchor := '), selected as materialized (';
  if length(v_def) - length(replace(v_def, v_anchor, '')) <> length(v_anchor) then
    raise exception using errcode = '55000', message = 'registration_split_stats_selection_drift';
  end if;
  v_def := replace(v_def, v_anchor, $new$), memberships as materialized (
    select * from exact_memberships
    union all
    select task_id, task_status,
      case when view_key in ('waiting_current_class','waiting_opening') then 'waiting' else 'completed' end,
      director_profile_id
    from exact_memberships
    where view_key in ('waiting_current_class','waiting_opening','registered','not_registered','inquiry_only')
  ), selected as materialized ($new$);

  v_anchor := $old$('completed'::text)
  ), view_counts$old$;
  if length(v_def) - length(replace(v_def, v_anchor, '')) <> length(v_anchor) then
    raise exception using errcode = '55000', message = 'registration_split_stats_keys_drift';
  end if;
  execute replace(v_def, v_anchor, $new$('completed'::text),
      ('waiting_opening'), ('waiting_current_class'), ('registered'), ('not_registered'), ('inquiry_only')
  ), view_counts$new$);
end;
$registration_read_views$;

notify pgrst, 'reload schema';
commit;
