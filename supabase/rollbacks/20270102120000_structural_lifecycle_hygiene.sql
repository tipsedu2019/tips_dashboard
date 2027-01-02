begin;
set local lock_timeout = '5s';
set local statement_timeout = '120s';

-- Rollback for 20270102120000_structural_lifecycle_hygiene.sql
-- Reverts close_class_with_validation_mode_v1 and set_registration_workflow_status_v1_impl
-- to their pre-20270102120000 definitions and drops the two helper functions.
-- Note: one-time data backfills (closed_at, dangling textbook_ids, canceled stale children)
-- are intentionally non-destructive and not reverted.

do $rollback_close_class_observations$
declare
  v_def text := pg_catalog.pg_get_functiondef(
    'dashboard_private.close_class_with_validation_mode_v1(uuid,uuid,jsonb)'::regprocedure
  );
  v_new_decl text := $new$  v_canceled_planned_ids uuid[] := '{}'::uuid[];
  v_canceled_planned_details jsonb := '[]'::jsonb;
  v_canceled_observation_ids uuid[] := '{}'::uuid[];$new$;
  v_old_decl text := $old$  v_canceled_planned_ids uuid[] := '{}'::uuid[];
  v_canceled_planned_details jsonb := '[]'::jsonb;$old$;
  v_new_call text := $new$  v_canceled_observation_ids := dashboard_private.cancel_open_observations_for_class_close_v1(
    p_class_id,
    v_class.name,
    v_actor_id
  );

  select class_row.*
  into v_class
  from public.classes class_row
  where class_row.id = p_class_id;
  if pg_catalog.jsonb_array_length(coalesce(v_class.student_ids, '[]'::jsonb)) <> 0$new$;
  v_old_call text := $old$  select class_row.*
  into v_class
  from public.classes class_row
  where class_row.id = p_class_id;
  if pg_catalog.jsonb_array_length(coalesce(v_class.student_ids, '[]'::jsonb)) <> 0$old$;
  v_new_resp text := $new$    'canceledPlannedCount', pg_catalog.cardinality(v_canceled_planned_ids),
    'canceledPlannedEnrollmentIds', pg_catalog.to_jsonb(v_canceled_planned_ids),
    'canceledPlannedEnrollments', v_canceled_planned_details,
    'canceledObservationCount', pg_catalog.cardinality(v_canceled_observation_ids),
    'canceledObservationIds', pg_catalog.to_jsonb(v_canceled_observation_ids)
  );$new$;
  v_old_resp text := $old$    'canceledPlannedCount', pg_catalog.cardinality(v_canceled_planned_ids),
    'canceledPlannedEnrollmentIds', pg_catalog.to_jsonb(v_canceled_planned_ids),
    'canceledPlannedEnrollments', v_canceled_planned_details
  );$old$;
begin
  if pg_catalog.position(v_new_decl in v_def) > 0 then
    v_def := pg_catalog.replace(v_def, v_new_decl, v_old_decl);
    v_def := pg_catalog.replace(v_def, v_new_call, v_old_call);
    v_def := pg_catalog.replace(v_def, v_new_resp, v_old_resp);
    execute v_def;
  end if;
end;
$rollback_close_class_observations$;

alter function dashboard_private.close_class_with_validation_mode_v1(uuid, uuid, jsonb)
  owner to postgres;
revoke all on function dashboard_private.close_class_with_validation_mode_v1(uuid, uuid, jsonb)
  from public, anon, authenticated, service_role;

do $rollback_workflow_abandoned_children$
declare
  v_def text := pg_catalog.pg_get_functiondef(
    'dashboard_private.set_registration_workflow_status_v1_impl(uuid,text,integer,text)'::regprocedure
  );
  v_new_block text := $new$    if v_workflow_status in ('not_registered', 'inquiry_only')
      or (v_workflow_status = 'registered' and v_track.pipeline_status <> 'enrollment_processing')
    then
      perform dashboard_private.cancel_unmaterialized_planned_enrollments_for_track_v1(
        v_track.id,
        'manual_status_change',
        v_workflow_status
      );
    end if;
    if v_workflow_status in ('not_registered', 'inquiry_only') then
      perform dashboard_private.cancel_active_children_for_abandoned_track_v1(
        v_track.id,
        'manual_status_change',
        v_workflow_status,
        v_actor_id,
        true
      );
    end if;$new$;
  v_old_block text := $old$    if v_workflow_status in ('not_registered', 'inquiry_only')
      or (v_workflow_status = 'registered' and v_track.pipeline_status <> 'enrollment_processing')
    then
      perform dashboard_private.cancel_unmaterialized_planned_enrollments_for_track_v1(
        v_track.id,
        'manual_status_change',
        v_workflow_status
      );
    end if;$old$;
begin
  if pg_catalog.position(v_new_block in v_def) > 0 then
    v_def := pg_catalog.replace(v_def, v_new_block, v_old_block);
    execute v_def;
  end if;
end;
$rollback_workflow_abandoned_children$;

alter function dashboard_private.set_registration_workflow_status_v1_impl(
  uuid, text, integer, text
) owner to postgres;
revoke all on function dashboard_private.set_registration_workflow_status_v1_impl(
  uuid, text, integer, text
) from public, anon, authenticated, service_role;
grant execute on function dashboard_private.set_registration_workflow_status_v1_impl(
  uuid, text, integer, text
) to authenticated;

drop function if exists dashboard_private.cancel_active_children_for_abandoned_track_v1(
  uuid, text, text, uuid, boolean
);
drop function if exists dashboard_private.cancel_open_observations_for_class_close_v1(
  uuid, text, uuid
);

notify pgrst, 'reload schema';
commit;
