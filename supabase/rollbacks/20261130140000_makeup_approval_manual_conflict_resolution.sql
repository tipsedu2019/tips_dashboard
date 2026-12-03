-- Policy rollback, including after a real commit. Preserve the normalized
-- effect journal and reversal function for already approved requests.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='120s';
SELECT dashboard_private.lock_timetable_operating_resources_v1();
DO $edit$
DECLARE
    target regprocedure := 'dashboard_private.transition_makeup_request_v2_unguarded(uuid,text,jsonb,text,uuid)'::regprocedure;
    original pg_proc; changed text;
BEGIN
    SELECT * INTO STRICT original FROM pg_proc WHERE oid=target;
    IF encode(sha256(convert_to(original.prosrc,'UTF8')),'hex') <> 'd9e4afca5a8be960ebd224488bd55afd97a7b7a61663818a4a4dc4aa5461c814'
       OR NOT original.prosecdef OR original.proowner<>'postgres'::regrole THEN
        RAISE EXCEPTION 'makeup_approval_definition_changed' USING ERRCODE='55000';
    END IF;
    changed := original.prosrc;
    changed := replace(changed,$old$      -- Keep the stock ordering for the request's own room locks. Occupancy of
      -- other requests is read by the conflict warning screen, outside approval.
      declare locked_room text;
      begin
        for locked_room in select distinct room_key
             from dashboard_private.notification_makeup_room_slots_v1(before_row.id) order by room_key loop
          perform pg_advisory_xact_lock(hashtextextended('makeup-room:' || locked_room,0));
        end loop;
      end;
$old$,$new$      -- Authority and receipt replay already passed; global/request/class
      -- locks are held. Recompute the complete permitted adoption delta here.
      perform dashboard_private.makeup_assert_legacy_adoption_v1(before_row,p_patch);
      perform dashboard_private.notification_assert_makeup_room_available_v1(
        before_row.id
      );
$new$);
    changed := replace(changed,$old$      perform dashboard_private.apply_manual_makeup_approval_v1(before_row,actor_id,p_request_id,p_patch);
      p_patch := p_patch || jsonb_build_object('cancel_academic_event_id',null,
          'makeup_academic_event_id',null,'makeup_academic_event_ids','[]'::jsonb);
$old$,$new$    perform dashboard_private.notification_apply_makeup_calendar_effects_v1(
        before_row.id,
        before_row.class_id,
        p_patch -> 'schedule_plan_before',
        p_patch -> 'schedule_plan_after',
        nullif(p_patch ->> 'cancel_academic_event_id', '')::uuid,
        nullif(p_patch ->> 'makeup_academic_event_id', '')::uuid,
        p_patch -> 'makeup_academic_event_ids',
        p_patch -> 'calendar_events'
      );
$new$);
    IF encode(sha256(convert_to(changed,'UTF8')),'hex') <> '569787afc3c462980728b1d57d967e844e04474765eedea36f3fa75898b6301e' THEN
        RAISE EXCEPTION 'makeup_approval_edit_incomplete' USING ERRCODE='55000';
    END IF;
    EXECUTE replace(pg_get_functiondef(target),original.prosrc,changed);
    IF (SELECT to_jsonb(p)-'prosrc' FROM pg_proc p WHERE p.oid=target) IS DISTINCT FROM to_jsonb(original)-'prosrc' THEN
        RAISE EXCEPTION 'makeup_approval_metadata_changed' USING ERRCODE='55000';
    END IF;
END $edit$;

DO $edit$
DECLARE
    target regprocedure := 'public.transition_makeup_request_v2(uuid,text,jsonb,text,uuid)'::regprocedure;
    original pg_proc; changed text;
BEGIN
    SELECT * INTO STRICT original FROM pg_proc WHERE oid=target;
    IF encode(sha256(convert_to(original.prosrc,'UTF8')),'hex') <> '0e9d41c36f9d4c8cad5d199204963cb4ebe59a02349c19912f98586a77d57a9d'
       OR NOT original.prosecdef OR original.proowner<>'postgres'::regrole THEN
        RAISE EXCEPTION 'makeup_approval_definition_changed' USING ERRCODE='55000';
    END IF;
    changed := original.prosrc;
    changed := replace(changed,$old$);
    -- Keep unrelated strict writes in this transaction on their original path.
    if p_command is distinct from 'approve' or exists (
      select from dashboard_private.timetable_operating_write_baselines where transaction_id=txid_current()
    ) then
      perform dashboard_private.assert_timetable_operational_conflicts_v1();
    end if;
    return timetable_result; end;$old$,$new$); perform dashboard_private.assert_timetable_operational_conflicts_v1(); return timetable_result; end;$new$);
    IF encode(sha256(convert_to(changed,'UTF8')),'hex') <> 'fe0714793683afd5b09a22474a79aab068ca03cf07fc9c48c7675c9dfd80ff8b' THEN
        RAISE EXCEPTION 'makeup_approval_edit_incomplete' USING ERRCODE='55000';
    END IF;
    EXECUTE replace(pg_get_functiondef(target),original.prosrc,changed);
    IF (SELECT to_jsonb(p)-'prosrc' FROM pg_proc p WHERE p.oid=target) IS DISTINCT FROM to_jsonb(original)-'prosrc' THEN
        RAISE EXCEPTION 'makeup_approval_metadata_changed' USING ERRCODE='55000';
    END IF;
END $edit$;
-- Preserve all four private exact-row consumers, including their OIDs, ACLs
-- and execution metadata. Only the actor comparison in an approval scope changes.
DO $scope_callbacks$
DECLARE
    target record;
    saved pg_proc;
    definition text;
    edited text;
    old_clause constant text:=$anchor$(case when scope.operation='makeup_approve'
     then dashboard_private.makeup_approval_scope_actor_matches_v1(scope) is not true
     else scope.actor_id is distinct from auth.uid() end)$anchor$;
    new_clause constant text:=$replacement$scope.actor_id is distinct from auth.uid()$replacement$;
BEGIN
    FOR target IN SELECT * FROM (VALUES
      ('dashboard_private.timetable_operating_before_statement_v1()'::regprocedure,
         '07a651510815aa2e84a99de166380fb8ee69c591fc8dd24a0b1fa0381c308f87','9887876892705513a7f6460767f842a2eb4c71e5a16caa26cf1f0c53dce0ba2a'),
      ('dashboard_private.class_lesson_input_after_row_v1()'::regprocedure,
         '33561246f2d0772a728df403763c0f739ff2cb5aec249d817a81a4e0c92bf6c8','9db05fa17d8de692ed54998b2bf02570337b8d2a54f5359b863388cde5a19be2'),
      ('dashboard_private.timetable_operating_after_statement_v1()'::regprocedure,
         'f89e47092610b7261fa931800fcc36b07a5cf4aac274b137f39a1d05b7336b88','a2b84d8260a0e4dbe2ab50eb28c224ab00185a443cbbd34f94ada357a0f75c1e'),
      ('dashboard_private.end_class_lesson_input_scope_v1()'::regprocedure,
         '258abfc830a8d0189abe1b5ea0873dfab6932e0e7708c5ceb0c80038eb4e0e88','5cfd58daf65734f57eece934b6b1383eb0226595e9783e0d15157890e5c64b34')
    ) funcs(obj, before_sha, after_sha) LOOP
        SELECT * INTO STRICT saved FROM pg_proc WHERE oid=target.obj;
        IF encode(sha256(convert_to(saved.prosrc,'UTF8')),'hex') IS DISTINCT FROM target.before_sha
           OR saved.proowner<>'postgres'::regrole OR NOT saved.prosecdef
           OR saved.proconfig IS DISTINCT FROM ARRAY['search_path=""']
           OR saved.proacl IS DISTINCT FROM ARRAY['postgres=X/postgres']::aclitem[]
           OR length(saved.prosrc)-length(replace(saved.prosrc,old_clause,''))<>length(old_clause) THEN
            RAISE EXCEPTION 'makeup_approval_scope_callback_changed' USING ERRCODE='55000';
        END IF;
        definition:=pg_get_functiondef(target.obj);
        edited:=replace(saved.prosrc,old_clause,new_clause);
        IF encode(sha256(convert_to(edited,'UTF8')),'hex') IS DISTINCT FROM target.after_sha
           OR length(definition)-length(replace(definition,saved.prosrc,''))<>length(saved.prosrc) THEN
            RAISE EXCEPTION 'makeup_approval_scope_callback_delta_changed' USING ERRCODE='55000';
        END IF;
        EXECUTE replace(definition,saved.prosrc,edited);
        IF (SELECT to_jsonb(p)-'prosrc' FROM pg_proc p WHERE p.oid=target.obj) IS DISTINCT FROM to_jsonb(saved)-'prosrc'
           OR (SELECT p.prosrc FROM pg_proc p WHERE p.oid=target.obj) IS DISTINCT FROM edited THEN
            RAISE EXCEPTION 'makeup_approval_scope_callback_metadata_changed' USING ERRCODE='55000';
        END IF;
    END LOOP;
END $scope_callbacks$;

COMMIT;
