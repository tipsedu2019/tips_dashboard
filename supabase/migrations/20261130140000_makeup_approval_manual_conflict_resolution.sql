-- Approval commits a request-owned, validated timetable edit. Conflict warnings
-- have a separate read path. Other timetable writers retain their original
-- validation and commit boundaries.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='120s';
SELECT dashboard_private.lock_timetable_operating_resources_v1();

-- Before adding the approval binding, check the existing private statement
-- capability. Its rows are opened and consumed under the shared timetable lock.
DO $scope_table$
DECLARE
    target regclass := 'dashboard_private.class_lesson_input_scopes'::regclass;
BEGIN
    IF NOT EXISTS (SELECT FROM pg_class t WHERE t.oid=target AND t.relowner='postgres'::regrole
                   AND t.relkind='r' AND t.relrowsecurity AND NOT t.relforcerowsecurity
                   AND NOT EXISTS (SELECT FROM aclexplode(coalesce(t.relacl,acldefault('r',t.relowner))) a
                                   WHERE a.grantee<>t.relowner))
       OR EXISTS (SELECT FROM pg_policy WHERE polrelid=target)
       OR EXISTS (SELECT FROM pg_attribute WHERE attrelid=target AND attnum>0
                    AND (attisdropped OR NOT attnotnull OR attacl IS NOT NULL))
       OR (SELECT array_agg(attname::text||':'||atttypid::regtype::text ORDER BY attnum)
           FROM pg_attribute WHERE attrelid=target AND attnum>0) IS DISTINCT FROM ARRAY[
           'transaction_id:bigint','actor_id:uuid','api_role:text','class_id:uuid',
           'request_key:uuid','operation:text','relation_id:regclass','write_operation:text',
           'expected_rows:jsonb','consumed_ids:text[]','statement_started:boolean','statement_finished:boolean']
       OR EXISTS (SELECT FROM dashboard_private.class_lesson_input_scopes) THEN
        RAISE EXCEPTION 'makeup_approval_scope_table_changed' USING ERRCODE='55000';
    END IF;
END $scope_table$;

-- actor_id remains the required business actor for every operation. For an
-- approval scope, retain the private server connection's original JWT subject
-- separately so a later change between an empty subject and that actor is rejected.
ALTER TABLE dashboard_private.class_lesson_input_scopes
    ADD COLUMN approval_jwt_subject uuid,
    ADD COLUMN approval_request_id uuid,
    ADD CONSTRAINT class_lesson_input_actor_binding CHECK (
        (operation <> 'makeup_approve' AND approval_request_id IS NULL AND approval_jwt_subject IS NULL)
        OR (operation = 'makeup_approve' AND api_role = 'service_role' AND approval_request_id IS NOT NULL
            AND (approval_jwt_subject IS NULL OR approval_jwt_subject = actor_id)
            AND ((relation_id = 'public.classes'::regclass AND write_operation = 'UPDATE')
              OR (relation_id = 'public.class_lesson_sessions'::regclass AND write_operation IN ('UPDATE','INSERT'))))
    ) NOT VALID;

CREATE FUNCTION dashboard_private.makeup_approval_scope_actor_matches_v1(
    p_scope dashboard_private.class_lesson_input_scopes
) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $f$
    SELECT (current_user='postgres'
        AND (p_scope).operation='makeup_approve' AND (p_scope).api_role='service_role'
        AND auth.role()='service_role' AND current_setting('role',true)='service_role'
        AND (p_scope).transaction_id=txid_current()
        AND (p_scope).approval_jwt_subject IS NOT DISTINCT FROM auth.uid()
        AND ((p_scope).approval_jwt_subject IS NULL OR (p_scope).approval_jwt_subject=(p_scope).actor_id)
        AND current_setting('app.class_schedule_request_operation',true)=(p_scope).operation
        AND current_setting('app.class_schedule_class_id',true)=(p_scope).class_id::text
        AND current_setting('app.class_schedule_request_key',true)=(p_scope).request_key::text
        AND EXISTS (SELECT FROM public.makeup_requests r WHERE r.id=(p_scope).approval_request_id
                    AND r.class_id=(p_scope).class_id AND r.status='approval_pending'
                    AND dashboard_private.makeup_request_director_v1((p_scope).actor_id,r.id))) IS TRUE;
$f$;
REVOKE ALL ON FUNCTION dashboard_private.makeup_approval_scope_actor_matches_v1(dashboard_private.class_lesson_input_scopes)
    FROM PUBLIC,anon,authenticated,service_role;
ALTER FUNCTION dashboard_private.makeup_approval_scope_actor_matches_v1(dashboard_private.class_lesson_input_scopes) OWNER TO postgres;

-- Preserve all four private exact-row consumers, including their OIDs, ACLs
-- and execution metadata. Only the actor comparison in an approval scope changes.
DO $scope_callbacks$
DECLARE
    target record;
    saved pg_proc;
    definition text;
    edited text;
    old_clause constant text:=$anchor$scope.actor_id is distinct from auth.uid()$anchor$;
    new_clause constant text:=$replacement$(case when scope.operation='makeup_approve'
     then dashboard_private.makeup_approval_scope_actor_matches_v1(scope) is not true
     else scope.actor_id is distinct from auth.uid() end)$replacement$;
BEGIN
    FOR target IN SELECT * FROM (VALUES
      ('dashboard_private.timetable_operating_before_statement_v1()'::regprocedure,
         '9887876892705513a7f6460767f842a2eb4c71e5a16caa26cf1f0c53dce0ba2a','07a651510815aa2e84a99de166380fb8ee69c591fc8dd24a0b1fa0381c308f87'),
      ('dashboard_private.class_lesson_input_after_row_v1()'::regprocedure,
         '9db05fa17d8de692ed54998b2bf02570337b8d2a54f5359b863388cde5a19be2','33561246f2d0772a728df403763c0f739ff2cb5aec249d817a81a4e0c92bf6c8'),
      ('dashboard_private.timetable_operating_after_statement_v1()'::regprocedure,
         'a2b84d8260a0e4dbe2ab50eb28c224ab00185a443cbbd34f94ada357a0f75c1e','f89e47092610b7261fa931800fcc36b07a5cf4aac274b137f39a1d05b7336b88'),
      ('dashboard_private.end_class_lesson_input_scope_v1()'::regprocedure,
         '5cfd58daf65734f57eece934b6b1383eb0226595e9783e0d15157890e5c64b34','258abfc830a8d0189abe1b5ea0873dfab6932e0e7708c5ceb0c80038eb4e0e88')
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

CREATE FUNCTION dashboard_private.begin_makeup_approval_input_v1(
    m public.makeup_requests, actor uuid, cmd uuid, rel regclass, action text, expected jsonb
) RETURNS void LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path='' AS $f$
BEGIN
    -- Issued only by the private canonical approval writers after stock subject
    -- authority, request-key lock, expected status and source checks.
    IF pg_trigger_depth() <> 0 OR current_user <> 'postgres'
       OR auth.role() IS DISTINCT FROM 'service_role'
       OR current_setting('role', true) IS DISTINCT FROM 'service_role'
       OR actor IS NULL OR cmd IS NULL OR m.id IS NULL
       OR (auth.uid() IS NOT NULL AND auth.uid() IS DISTINCT FROM actor)
       OR m.status IS DISTINCT FROM 'approval_pending'
       OR current_setting('app.class_schedule_request_operation',true) IS DISTINCT FROM 'makeup_approve'
       OR current_setting('app.class_schedule_class_id',true) IS DISTINCT FROM m.class_id::text
       OR current_setting('app.class_schedule_request_key',true) IS DISTINCT FROM cmd::text
       OR dashboard_private.makeup_request_director_v1(actor,m.id) IS NOT TRUE
       OR jsonb_typeof(expected) IS DISTINCT FROM 'object'
       OR NOT EXISTS (SELECT FROM jsonb_object_keys(expected))
       OR NOT EXISTS (SELECT FROM public.makeup_requests r WHERE r.id = m.id
           AND (r.class_id,r.subject,r.status) IS NOT DISTINCT FROM (m.class_id,m.subject,m.status))
       OR EXISTS (SELECT FROM dashboard_private.class_lesson_input_scopes WHERE transaction_id=txid_current()) THEN
        RAISE EXCEPTION 'makeup_request_transition_forbidden' USING ERRCODE='42501';
    END IF;
    -- A coexisting ordinary write retains its transaction baseline through
    -- both the public wrapper check and deferred validation at COMMIT.
    INSERT INTO dashboard_private.class_lesson_input_scopes(transaction_id,actor_id,api_role,class_id,
        request_key,operation,relation_id,write_operation,expected_rows,approval_jwt_subject,approval_request_id)
    VALUES(txid_current(),actor,'service_role',m.class_id,cmd,'makeup_approve',rel,action,expected,auth.uid(),m.id);
END $f$;
REVOKE ALL ON FUNCTION dashboard_private.begin_makeup_approval_input_v1(public.makeup_requests,uuid,uuid,regclass,text,jsonb)
    FROM PUBLIC,anon,authenticated,service_role;

-- A second covering billing period can generate a sibling on the same day.
-- An auto-sized period with unknown coverage cannot establish uniqueness.
CREATE FUNCTION dashboard_private.makeup_approval_period_count_v1(periods jsonb, source_day text)
RETURNS bigint LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $function$
    WITH bounds AS (
        SELECT btrim(p->>'startDate') AS lo,btrim(p->>'endDate') AS hi FROM jsonb_array_elements(periods) p
    ), parsed AS (
        SELECT *,coalesce(lo ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND pg_input_is_valid(lo,'date'),false) AS lo_valid,
                 coalesce(hi ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND pg_input_is_valid(hi,'date'),false) AS hi_valid
        FROM bounds
    )
    SELECT CASE WHEN coalesce(bool_or((NOT lo_valid OR NOT hi_valid)
                         AND NOT (lo_valid AND lo>source_day OR hi_valid AND hi<source_day)),false)
        THEN NULL ELSE count(*) FILTER (WHERE lo_valid AND hi_valid AND source_day BETWEEN lo AND hi) END
    FROM parsed
$function$;
REVOKE ALL ON FUNCTION dashboard_private.makeup_approval_period_count_v1(jsonb,text)
    FROM PUBLIC,anon,authenticated,service_role;

-- The calling transition holds the timetable, command, request and class locks.
-- Determine a legacy cancellation's identity from this class only. A NULL result
-- represents one verified weekly occurrence with no materialized lesson row.
CREATE FUNCTION dashboard_private.makeup_approval_cancel_source_v1(
    c public.classes, source_date date
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $function$
DECLARE
    plan jsonb := c.schedule_plan;
    source_day text := to_char(source_date, 'YYYY-MM-DD');
    source_weekday integer := extract(dow FROM source_date);
    sessions jsonb := coalesce(plan->'sessions','[]');
    states jsonb := coalesce(plan->'sessionStates','{}');
    state_entry jsonb := states->source_day;
    original jsonb;
    source_key text;
    dated_count bigint;
    weekly_count bigint;
    weekly_slot jsonb;
    context jsonb;
    effective jsonb;
    periods jsonb := coalesce(plan->'billingPeriods','[]');
BEGIN
    IF source_date IS NULL OR NOT isfinite(source_date)
       OR jsonb_typeof(sessions) IS DISTINCT FROM 'array'
       OR jsonb_typeof(states) IS DISTINCT FROM 'object'
       OR jsonb_typeof(periods) IS DISTINCT FROM 'array'
       OR (state_entry IS NOT NULL AND (jsonb_typeof(state_entry)<>'object'
           OR coalesce(state_entry->>'state','') NOT IN ('','active','force_active')
           OR nullif(btrim(state_entry->>'makeupDate'),'') IS NOT NULL))
       OR EXISTS (SELECT FROM jsonb_each(states) e WHERE e.key<>source_day AND e.value->>'makeupDate'=source_day) THEN
        RAISE EXCEPTION 'makeup_approval_schedule_incomplete' USING ERRCODE='22023';
    END IF;
    IF coalesce(dashboard_private.makeup_approval_period_count_v1(periods,source_day),2)>1 THEN
        RAISE EXCEPTION 'makeup_approval_schedule_incomplete' USING ERRCODE='22023';
    END IF;
    SELECT count(*),jsonb_agg(s)->0 INTO dated_count,original
    FROM jsonb_array_elements(sessions) s WHERE s->>'date'=source_day;
    IF dated_count>1 THEN
        RAISE EXCEPTION 'makeup_approval_schedule_incomplete' USING ERRCODE='22023';
    END IF;

    context := dashboard_private.legacy_effective_context_for_dates_v1(c,NULL,source_date,source_date);
    SELECT count(*),jsonb_agg(s)->0 INTO weekly_count,weekly_slot
    FROM jsonb_array_elements(context#>'{weekly,shadowSlots}') s WHERE (s->>'weekday')::int=source_weekday;
    -- The legacy cancellation representation suppresses every weekly row for
    -- this weekday on this date. Ambiguous sources must stay pending.
    IF weekly_count>1 OR EXISTS (SELECT FROM jsonb_array_elements(context#>'{weekly,unresolvedOccupancies}') s
                                  WHERE s->>'weekday' IS NULL OR (s->>'weekday')::int=source_weekday) THEN
        RAISE EXCEPTION 'makeup_approval_schedule_incomplete' USING ERRCODE='22023';
    END IF;
    IF dated_count=0 THEN
        -- A schedule string on an inactive draft class is not an operating
        -- weekly lesson. Use the same class eligibility as the weekly reader.
        IF weekly_count<>1 OR state_entry IS NOT NULL OR plan#>ARRAY['sessionSchedules',source_day] IS NOT NULL
           OR (dashboard_private.academic_class_status_v1(c.status,nullif(btrim(c.start_date),'')::date,
                                                         nullif(btrim(c.end_date),'')::date)='수강'
               OR (c.status='개강 준비' AND EXISTS (SELECT FROM dashboard_private.timetable_plan_transfers t
                   WHERE t.selected_mapping @> jsonb_build_array(jsonb_build_object('targetClassId',c.id))))) IS NOT TRUE THEN
            RAISE EXCEPTION 'makeup_approval_schedule_incomplete' USING ERRCODE='22023';
        END IF;
        RETURN NULL;
    END IF;

    source_key := coalesce(nullif(original->>'id',''),nullif(original->>'sessionKey',''));
    IF nullif(btrim(source_key),'') IS NULL
       OR coalesce(nullif(original->>'scheduleState',''),nullif(original->>'state',''),'active')<>'active'
       OR original ?| ARRAY['makeupRequestId','makeupRequestRole','makeupAdoption']
       OR coalesce(original->>'makeupDate','')<>'' OR coalesce(original->>'originalDate','')<>''
       OR (SELECT count(*) FROM jsonb_array_elements(sessions) s
           WHERE s->>'id'=source_key OR s->>'sessionKey'=source_key)<>1 THEN
        RAISE EXCEPTION 'makeup_approval_schedule_incomplete' USING ERRCODE='22023';
    END IF;
    -- Only an ordinary active row can stand in for the one weekly occurrence.
    -- A forced row, or one bound to another slot, coexists with that occurrence.
    IF weekly_count=1 AND (
         coalesce(original->'isForced','false'::jsonb)<>'false'::jsonb
         OR state_entry->>'state'='force_active'
         OR context#>'{weekly,unresolvedOccupancies}'<>'[]'::jsonb
         OR (original ? 'sourceSlotId' AND original->>'sourceSlotId' IS DISTINCT FROM
             coalesce(weekly_slot->>'sourceSlotId',weekly_slot->>'id'))) THEN
        RAISE EXCEPTION 'makeup_approval_schedule_incomplete' USING ERRCODE='22023';
    END IF;
    effective := dashboard_private.resolve_legacy_effective_schedule_v1(
                    dashboard_private.legacy_effective_input_v1(plan,original,context,1,1));
    IF effective->>'kind' IS DISTINCT FROM 'resolved' THEN
        RAISE EXCEPTION 'makeup_approval_schedule_incomplete' USING ERRCODE='22023';
    END IF;
    RETURN original;
END
$function$;

CREATE FUNCTION dashboard_private.makeup_approval_lesson_plan_v1(
    m public.makeup_requests, c public.classes, patch jsonb
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' SET timezone = 'UTC' AS $function$
DECLARE
    plan jsonb := coalesce(c.schedule_plan,'{}');
    sessions jsonb := coalesce(plan->'sessions','[]');
    expected jsonb := plan;
    source_day text := to_char(m.cancel_date,'YYYY-MM-DD');
    original jsonb;
    cancelled jsonb;
    memo text := CASE WHEN nullif(btrim(m.reason),'') IS NULL THEN '휴강' ELSE '휴강: '||btrim(m.reason) END;
    state_map jsonb;
    billing jsonb := '{}';
    teacher jsonb;
    room jsonb;
    pair jsonb;
    adopting boolean;
    context jsonb;
    effective jsonb;
    weekly_count bigint;
    weekly_slot jsonb;
    selected_days jsonb;
    makeup_weekday integer;
    slots jsonb;
    slot jsonb;
    item_key text;
    added jsonb;
    position integer := 0;
    starts timestamp;
    ends timestamp;
BEGIN
    IF c.id IS DISTINCT FROM m.class_id OR m.status IS DISTINCT FROM 'approval_pending'
       OR c.schedule_storage_mode NOT IN ('legacy','shadow') OR c.closed_at IS NOT NULL
       OR dashboard_private.academic_class_status_v1(c.status,nullif(btrim(c.start_date),'')::date,
                                                     nullif(btrim(c.end_date),'')::date)='종강'
       OR m.request_kind NOT IN ('cancel_makeup','cancel_only','makeup_only')
       OR m.original_lesson_session_id IS NOT NULL OR m.original_lesson_session_revision IS NOT NULL
       OR jsonb_typeof(plan) IS DISTINCT FROM 'object' OR jsonb_typeof(sessions) IS DISTINCT FROM 'array'
       OR EXISTS (SELECT FROM jsonb_array_elements(sessions) s WHERE jsonb_typeof(s)<>'object') THEN
        RAISE EXCEPTION 'makeup_approval_schedule_incomplete' USING ERRCODE='22023';
    END IF;
    adopting := EXISTS (SELECT FROM jsonb_array_elements(sessions) s WHERE s->>'date'=source_day
                        AND coalesce(nullif(s->>'scheduleState',''),s->>'state')='exception')
             OR EXISTS (SELECT FROM jsonb_array_elements(CASE WHEN jsonb_typeof(patch#>'{schedule_plan_after,sessions}')='array'
                          THEN patch#>'{schedule_plan_after,sessions}' ELSE '[]'::jsonb END) s
                        WHERE s ? 'makeupAdoption' AND s->>'makeupRequestId'=m.id::text);
    IF NOT adopting AND patch->'schedule_plan_before' IS DISTINCT FROM plan THEN
        RAISE EXCEPTION 'makeup_schedule_plan_stale' USING ERRCODE='P0001';
    END IF;
    IF m.request_kind<>'cancel_only' THEN
        SELECT jsonb_build_object('id',id,'name',name) INTO teacher FROM public.teacher_catalogs
        WHERE id=m.teacher_catalog_id AND nullif(btrim(name),'') IS NOT NULL;
    END IF;
    IF adopting THEN
        pair := dashboard_private.makeup_legacy_pair_v1(plan,to_jsonb(m));
        IF pair IS NULL OR dashboard_private.makeup_legacy_pair_competing_v1(m,pair)
           OR m.schedule_plan_before IS NOT NULL OR m.schedule_plan_after IS NOT NULL
           OR m.cancel_academic_event_id IS NOT NULL OR m.makeup_academic_event_id IS NOT NULL
           OR coalesce(m.makeup_academic_event_ids,'[]')<>'[]'
           OR EXISTS (SELECT FROM public.makeup_request_events e WHERE e.request_id=m.id AND e.event_type='approved') THEN
            RAISE EXCEPTION 'makeup_legacy_pair_invalid' USING ERRCODE='P0001';
        END IF;
        IF patch->'schedule_plan_before' IS DISTINCT FROM plan OR
           patch#>>ARRAY['schedule_plan_after','sessions',pair->>'makeupIndex','makeupAdoption','requestUpdatedAt']
             IS DISTINCT FROM to_jsonb(m)->>'updated_at' THEN
            RAISE EXCEPTION 'makeup_legacy_pair_stale' USING ERRCODE='P0001';
        END IF;
        SELECT jsonb_build_object('id',min(id::text),'name',min(name)) INTO room
        FROM public.classroom_catalogs WHERE name=pair->>'classroom' HAVING count(*)=1;
        expected := dashboard_private.makeup_legacy_adoption_plan_v1(plan,to_jsonb(m),teacher,room);
        IF expected IS NULL OR patch->'schedule_plan_after' IS DISTINCT FROM expected THEN
            RAISE EXCEPTION 'makeup_legacy_pair_invalid' USING ERRCODE='P0001';
        END IF;

        -- Stock pending adoption requires a definite dated destination in this
        -- class. Its OLD room and hours may differ from the requested ones.
        -- The pair helper already proved the destination ID and date unique.
        context := dashboard_private.legacy_effective_context_for_dates_v1(c,NULL,
            (pair->>'makeupDate')::date,(pair->>'makeupDate')::date);
        effective := dashboard_private.resolve_legacy_effective_schedule_v1(
            dashboard_private.legacy_effective_input_v1(plan,sessions->(pair->>'makeupIndex')::int,context,1,1));
        IF effective->>'kind' IS DISTINCT FROM 'resolved'
           OR effective->>'state' IS DISTINCT FROM 'makeup'
           OR NOT EXISTS (SELECT FROM public.classroom_catalogs
              WHERE id::text=effective#>>'{values,classroomCatalogId}'
                AND name=btrim(name) AND length(name) BETWEEN 1 AND 512) THEN
            RAISE EXCEPTION 'makeup_legacy_pair_invalid' USING ERRCODE='P0001';
        END IF;

        -- The planner interprets the newly claimed cancellation by date. Do
        -- not claim a day shared with another weekly/billing occurrence.
        original := sessions->(pair->>'originalIndex')::int;
        SELECT count(*),jsonb_agg(s)->0 INTO weekly_count,weekly_slot
          FROM jsonb_array_elements(context#>'{weekly,shadowSlots}') s
          WHERE (s->>'weekday')::int=extract(dow FROM m.cancel_date)::int;
        IF jsonb_typeof(coalesce(plan->'billingPeriods','[]')) IS DISTINCT FROM 'array' THEN
            RAISE EXCEPTION 'makeup_legacy_pair_invalid' USING ERRCODE='P0001';
        END IF;
        IF coalesce(dashboard_private.makeup_approval_period_count_v1(coalesce(plan->'billingPeriods','[]'),source_day),2)>1
           OR weekly_count>1 OR EXISTS (SELECT FROM jsonb_array_elements(context#>'{weekly,unresolvedOccupancies}') s
                            WHERE s->>'weekday' IS NULL OR (s->>'weekday')::int=extract(dow FROM m.cancel_date)::int)
           OR (weekly_count=1 AND (coalesce(original->'isForced','false'::jsonb)<>'false'::jsonb
              OR (original ? 'sourceSlotId' AND original->>'sourceSlotId' IS DISTINCT FROM
                  coalesce(weekly_slot->>'sourceSlotId',weekly_slot->>'id'))))
           OR EXISTS (SELECT FROM jsonb_each(coalesce(plan->'sessionStates','{}')) e
                      WHERE e.key<>source_day AND btrim(e.value->>'makeupDate') IN (source_day,pair->>'makeupDate')) THEN
            RAISE EXCEPTION 'makeup_legacy_pair_invalid' USING ERRCODE='P0001';
        END IF;
        -- An adopted destination is retained by ID, but its date no longer
        -- generates ordinary planner rows. Keep a possible independent lesson
        -- pending even when it has not yet been materialized in sessions[].
        IF NOT (plan ? 'billingPeriods') OR coalesce(dashboard_private.makeup_approval_period_count_v1(
            plan->'billingPeriods',pair->>'makeupDate'),1)<>0 THEN
            selected_days := coalesce(plan->'selectedDays','[]');
            makeup_weekday := extract(dow FROM (pair->>'makeupDate')::date)::int;
            IF jsonb_typeof(selected_days) IS DISTINCT FROM 'array' THEN
                RAISE EXCEPTION 'makeup_legacy_pair_invalid' USING ERRCODE='P0001';
            END IF;
            IF EXISTS (SELECT FROM jsonb_array_elements_text(selected_days) d
                       WHERE d IS NULL OR d !~ '^[0-6]$' OR d=makeup_weekday::text)
               OR (selected_days='[]'::jsonb AND strpos(coalesce(c.schedule,''),substr('일월화수목금토',makeup_weekday+1,1))>0)
               OR coalesce(plan#>>ARRAY['sessionStates',pair->>'makeupDate','state'],
                           plan#>>ARRAY['sessionStates',pair->>'makeupDate'])='makeup' THEN
                RAISE EXCEPTION 'makeup_legacy_pair_invalid' USING ERRCODE='P0001';
            END IF;
        END IF;
        RETURN expected;
    END IF;
    IF m.request_kind<>'cancel_only' THEN
        IF jsonb_typeof(m.makeup_slots)='array' AND jsonb_array_length(m.makeup_slots)>0 THEN
            -- A nonempty malformed array must never borrow top-level display times.
            slots := public.makeup_numbered_slots_v1(jsonb_build_object(
                         'makeup_slots',m.makeup_slots,'makeup_classroom',m.makeup_classroom));
        ELSE
            slots := public.makeup_numbered_slots_v1(to_jsonb(m));
        END IF;
        IF teacher IS NULL OR jsonb_array_length(slots)=0 OR (m.makeup_slots IS NOT NULL AND
           (jsonb_typeof(m.makeup_slots) IS DISTINCT FROM 'array' OR
            (jsonb_array_length(m.makeup_slots)>0 AND jsonb_array_length(m.makeup_slots)<>jsonb_array_length(slots)))) THEN
            RAISE EXCEPTION 'makeup_approval_schedule_incomplete' USING ERRCODE='22023';
        END IF;
    ELSE
        slots := '[]';
    END IF;

    IF m.request_kind<>'makeup_only' THEN
        original := dashboard_private.makeup_approval_cancel_source_v1(c,m.cancel_date);
        IF original IS NULL THEN
            item_key := 'makeup-cancel:'||m.id;
            IF EXISTS (SELECT FROM jsonb_array_elements(sessions) s
                       WHERE s->>'id'=item_key OR s->>'sessionKey'=item_key) THEN
                RAISE EXCEPTION 'makeup_approval_schedule_incomplete' USING ERRCODE='22023';
            END IF;
            cancelled := jsonb_build_object('id',item_key,'sessionKey',item_key,'date',source_day,
                         'originalDate','','isForced',false,'textbookEntries','[]'::jsonb);
        ELSE
            cancelled := original;
            SELECT coalesce(jsonb_object_agg(key,value),'{}') INTO billing
            FROM jsonb_each(original) WHERE key IN ('billingId','billingLabel','billingColor');
        END IF;
        cancelled := cancelled||jsonb_build_object('makeupRequestId',m.id,'makeupRequestRole','cancel',
                      'scheduleState','exception','state','exception','memo',memo,'makeupDate','');
        IF original IS NULL THEN
            sessions := sessions||jsonb_build_array(cancelled);
        ELSE
            SELECT jsonb_agg(CASE WHEN s=original THEN cancelled ELSE s END ORDER BY ord)
              INTO sessions FROM jsonb_array_elements(sessions) WITH ORDINALITY a(s,ord);
        END IF;
        state_map := coalesce(plan->'sessionStates','{}') || jsonb_build_object(source_day,
               coalesce(plan#>ARRAY['sessionStates',source_day],'{}')||
               jsonb_build_object('state','exception','memo',memo,'makeupDate',''));
        expected := expected||jsonb_build_object('sessionStates',state_map);
    END IF;

    FOR slot IN SELECT value FROM jsonb_array_elements(slots) LOOP
        starts := public.makeup_numbered_source_instant_v1(slot->>'startAt') AT TIME ZONE 'Asia/Seoul';
        ends := public.makeup_numbered_source_instant_v1(slot->>'endAt') AT TIME ZONE 'Asia/Seoul';
        IF starts IS NULL OR ends IS NULL OR ends<=starts OR extract(second FROM starts)<>0 OR extract(second FROM ends)<>0
           OR (ends::date<>starts::date AND (ends::time<>'00:00' OR ends::date<>starts::date+1 OR ends-starts>=interval '1 day'))
           OR (m.request_kind<>'makeup_only' AND starts::date=m.cancel_date) THEN
            RAISE EXCEPTION 'makeup_approval_schedule_incomplete' USING ERRCODE='22023';
        END IF;
        SELECT jsonb_build_object('id',min(id::text),'name',min(name)) INTO room FROM public.classroom_catalogs
        WHERE name=slot->>'classroom' AND nullif(btrim(name),'') IS NOT NULL HAVING count(*)=1;
        item_key := 'makeup-request:'||m.id||':'||position;
        IF room IS NULL OR EXISTS (SELECT FROM jsonb_array_elements(sessions) s
                                    WHERE s->>'id'=item_key OR s->>'sessionKey'=item_key) THEN
            RAISE EXCEPTION 'makeup_approval_schedule_incomplete' USING ERRCODE='22023';
        END IF;
        added := billing||jsonb_build_object('id',item_key,'sessionKey',item_key,'makeupRequestId',m.id,'date',starts::date,
             'startTime',to_char(starts,'HH24:MI'),'endTime',CASE WHEN ends::date<>starts::date THEN '24:00' ELSE to_char(ends,'HH24:MI') END,
             'teacherCatalogId',teacher->>'id','teacherName',teacher->>'name','classroomCatalogId',room->>'id','classroomName',room->>'name',
             'scheduleState','makeup','state','makeup','originalDate',CASE WHEN m.request_kind='makeup_only' THEN '' ELSE source_day END,
             'makeupDate','','isForced',false,'sessionNumber',NULL,'memo','보강','publicNote','','teacherNote','',
             'progressStatus','pending','textbookEntries','[]'::jsonb);
        sessions := sessions||jsonb_build_array(added);
        position := position+1;
    END LOOP;
    expected := expected||jsonb_build_object('sessions',sessions);
    IF expected IS DISTINCT FROM patch->'schedule_plan_after' THEN
        RAISE EXCEPTION 'makeup_approval_schedule_incomplete' USING ERRCODE='22023';
    END IF;
    RETURN expected;
END
$function$;
REVOKE ALL ON FUNCTION dashboard_private.makeup_approval_cancel_source_v1(public.classes,date),
    dashboard_private.makeup_approval_lesson_plan_v1(public.makeup_requests,public.classes,jsonb)
    FROM PUBLIC,anon,authenticated,service_role;

-- Execute in the migration transaction before either legacy context is replaced.
-- Capture only a verified stock contract, with this database's own object IDs.
CREATE TEMP TABLE makeup_adoption_prior_pins ON COMMIT DROP AS
WITH functions(object_kind,object_oid,fingerprint) as ( select 'function',p.oid,sha256(convert_to(to_jsonb(p)::text,'UTF8'))
 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
 where n.nspname||'.'||p.proname=any(array['dashboard_private.validate_timetable_operating_reference_v1','dashboard_private.past_lesson_state_correction_allows_blocker_v1','dashboard_private.timetable_blocker_intersects_v2','dashboard_private.timetable_occupancy_key_v1','dashboard_private.timetable_intersects_v1','dashboard_private.agent_require_admin_v1','auth.uid','dashboard_private.timetable_effective_workset_date_v1','dashboard_private.timetable_validation_workset_values_v1','dashboard_private.read_timetable_operating_reference_v1','dashboard_private.project_class_close_occupancy_v1','dashboard_private.academic_class_status_v1','dashboard_private.resolve_legacy_effective_schedule_v1','dashboard_private.legacy_effective_input_v1','dashboard_private.legacy_effective_binding_v1','dashboard_private.legacy_effective_context_v1','dashboard_private.makeup_legacy_adoption_current_v1','dashboard_private.makeup_legacy_adoption_plan_v1','dashboard_private.makeup_legacy_pair_v1','public.makeup_numbered_source_instant_v1','public.makeup_numbered_instant_v1','public.makeup_numbered_slots_v1','public.makeup_numbered_trim_v1','dashboard_private.makeup_approval_event_meta_v1','dashboard_private.read_timetable_class_weekly_v2','dashboard_private.read_timetable_weekly_reference_v1','dashboard_private.timetable_validation_actor_context_v1','public.current_dashboard_role','dashboard_private.timetable_validation_actor_context_v1','public.current_dashboard_role','dashboard_private.timetable_close_validation_input_v1','dashboard_private.remember_timetable_close_validation_v1'])),
owners(object_kind,object_oid,fingerprint) as ( select distinct 'owner',r.oid,sha256(convert_to(jsonb_build_array(r.rolsuper,r.rolinherit,r.rolbypassrls)::text,'UTF8'))
 from pg_catalog.pg_roles r join pg_catalog.pg_proc p on p.proowner=r.oid
 join functions c on c.object_kind='function' and c.object_oid=p.oid),
relations(object_kind,object_oid,fingerprint) as ( select 'relation',r.oid,sha256(convert_to(jsonb_build_object('relation',to_jsonb(r)-array['relfilenode','relpages','reltuples','relallvisible','relallfrozen','relfrozenxid','relminmxid'],
 'columns',(select jsonb_agg(to_jsonb(a) order by a.attnum) from pg_catalog.pg_attribute a where a.attrelid=r.oid),
 'policies',(select coalesce(jsonb_agg(to_jsonb(p) order by p.oid),'[]') from pg_catalog.pg_policy p where p.polrelid=r.oid),
 'indexes',(select coalesce(jsonb_agg(to_jsonb(i) order by i.indexrelid),'[]') from pg_catalog.pg_index i where i.indrelid=r.oid))::text,'UTF8'))
 from pg_catalog.pg_class r where r.oid=any(array['public.classes'::regclass,'public.class_schedule_slots'::regclass,'public.class_lesson_sessions'::regclass,'public.teacher_catalogs'::regclass,'public.classroom_catalogs'::regclass,'public.makeup_requests'::regclass,'public.makeup_request_events'::regclass,'public.academic_events'::regclass,'dashboard_private.timetable_plan_transfers'::regclass,'public.profiles'::regclass,'auth.users'::regclass,'dashboard_private.timetable_validation_reuse_proofs'::regclass,'dashboard_private.timetable_validation_reuse_contracts'::regclass])),
expected as (select * from functions union all select * from owners union all select * from relations),
actual as (select * from dashboard_private.timetable_validation_reuse_contracts)
SELECT coalesce(e.object_kind,a.object_kind) AS kind, coalesce(e.object_oid,a.object_oid) AS obj,
       e.fingerprint AS observed, a.fingerprint AS pinned
  FROM expected e FULL JOIN actual a USING(object_kind,object_oid);
CREATE TEMP TABLE makeup_adoption_prior_routines ON COMMIT DROP AS
SELECT p.oid AS obj, to_jsonb(p)-'prosrc' AS metadata, p.prosrc AS body
FROM pg_catalog.pg_proc p WHERE p.oid = ANY(ARRAY[
  'dashboard_private.legacy_effective_context_v1(public.classes,jsonb)'::regprocedure,
  'dashboard_private.legacy_effective_context_for_dates_v1(public.classes,jsonb,date,date)'::regprocedure,
  'dashboard_private.timetable_close_validation_input_v1(jsonb)'::regprocedure]);
DO $close_pre$
DECLARE contract_relation oid:=to_regclass('dashboard_private.timetable_validation_reuse_contracts');
BEGIN
 if contract_relation is null then
  raise exception using errcode='55000',message='makeup_adoption_contract_drift';end if;
 if not exists(select 1 from pg_catalog.pg_class c where c.oid=contract_relation
  and c.relowner='postgres'::regrole and c.relkind='r' and c.relrowsecurity and not c.relforcerowsecurity
  and not exists(select 1 from pg_catalog.aclexplode(coalesce(c.relacl,pg_catalog.acldefault('r',c.relowner))) a where a.grantee<>c.relowner))
 or exists(select 1 from pg_catalog.pg_policy where polrelid=contract_relation)
 or exists(select 1 from pg_catalog.pg_trigger where tgrelid=contract_relation and not tgisinternal)
 or exists(select 1 from pg_catalog.pg_attribute where attrelid=contract_relation and attnum>0 and not attisdropped and attacl is not null)
 or (select array_agg(attname::text||':'||atttypid::regtype::text||':'||attnotnull::text order by attnum)
     from pg_catalog.pg_attribute where attrelid=contract_relation and attnum>0 and not attisdropped)
    is distinct from array['object_kind:text:true','object_oid:oid:true','fingerprint:bytea:true']
 then raise exception using errcode='55000',message='makeup_adoption_contract_boundary_drift';end if;

 IF (SELECT count(*) FROM pg_temp.makeup_adoption_prior_pins)<>45
 OR EXISTS(SELECT FROM pg_temp.makeup_adoption_prior_pins WHERE observed IS DISTINCT FROM pinned)
 OR (SELECT count(*) FROM pg_temp.makeup_adoption_prior_routines)<>3 THEN
   RAISE EXCEPTION 'makeup_adoption_prior_contract_changed' USING ERRCODE='55000';
 END IF;
END $close_pre$;

-- Calendar-free adoption stores the four effective values on the existing
-- lesson row. Only the approved request's own command receipt can bind it.
-- Historical approvals retain the original academic-event proof.
CREATE FUNCTION dashboard_private.makeup_adoption_receipt_source_v1(
    m public.makeup_requests, c public.classes, pair jsonb
) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' SET timezone='UTC' AS $f$
DECLARE
    e public.makeup_request_events;
    receipt jsonb;
    saved jsonb;
    expected jsonb;
BEGIN
    IF m.class_id IS DISTINCT FROM c.id OR m.subject IS DISTINCT FROM c.subject
       OR m.status IS DISTINCT FROM 'completed' OR m.request_kind IS DISTINCT FROM 'cancel_makeup'
       OR m.approved_by IS NULL OR m.approved_at IS NULL OR m.cancel_academic_event_id IS NOT NULL
       OR m.makeup_academic_event_id IS NOT NULL OR m.makeup_academic_event_ids IS DISTINCT FROM '[]'::jsonb
       OR pair IS NULL OR m.teacher_catalog_id IS NULL
       OR dashboard_private.makeup_legacy_adoption_current_v1(c.schedule_plan,
              m.schedule_plan_before,m.schedule_plan_after,to_jsonb(m)) IS NOT TRUE
       OR dashboard_private.makeup_legacy_pair_competing_v1(m,pair) THEN RETURN false; END IF;

    -- Count before filtering the event payload. A malformed duplicate must
    -- not turn two approvals into a single seemingly valid one.
    IF (SELECT count(*) FROM public.makeup_request_events
          WHERE request_id=m.id AND event_type='approved')<>1 THEN RETURN false; END IF;
    SELECT * INTO e FROM public.makeup_request_events WHERE request_id=m.id AND event_type='approved';
    IF e.actor_id IS DISTINCT FROM m.approved_by OR e.before_value IS DISTINCT FROM 'approval_pending'
       OR e.after_value IS DISTINCT FROM m.status OR e.mutation_request_id IS NULL
       OR e.payload->>'makeup_request_id' IS DISTINCT FROM m.id::text
       OR public.makeup_numbered_instant_v1(e.payload->>'approved_at') IS DISTINCT FROM m.approved_at
       OR nullif(btrim(e.payload->>'teacher_name'),'') IS NULL THEN RETURN false; END IF;

    -- The event's mutation key is the receipt PK. A response copied to an
    -- unrelated key cannot establish ownership. Stock historical receipts
    -- retain their nonempty calendar IDs even if those events are later lost.
    SELECT response_payload INTO receipt FROM dashboard_private.notification_request_ledger
    WHERE request_id=e.mutation_request_id AND request_kind='transition_makeup_request_v2';
    saved:=receipt->'request';
    IF receipt->>'sourceEventId' IS DISTINCT FROM e.id::text
       OR (saved @> jsonb_build_object('id',m.id,'class_id',c.id,'subject',m.subject,
               'status',m.status,'request_kind',m.request_kind,'approved_by',m.approved_by,
               'teacher_catalog_id',m.teacher_catalog_id,'cancel_academic_event_id',NULL,
               'makeup_academic_event_id',NULL)) IS NOT TRUE
       OR saved->'makeup_academic_event_ids' IS DISTINCT FROM '[]'::jsonb
       OR public.makeup_numbered_instant_v1(saved->>'approved_at') IS DISTINCT FROM m.approved_at
       OR saved->'schedule_plan_before' IS DISTINCT FROM m.schedule_plan_before
       OR saved->'schedule_plan_after' IS DISTINCT FROM m.schedule_plan_after
       OR dashboard_private.makeup_legacy_pair_v1(saved->'schedule_plan_before',saved) IS DISTINCT FROM pair
       THEN RETURN false; END IF;

    expected:=m.schedule_plan_after#>ARRAY['sessions',pair->>'makeupIndex'];
    RETURN (expected->>'teacherCatalogId'=m.teacher_catalog_id::text
       AND EXISTS (SELECT FROM public.teacher_catalogs WHERE id=m.teacher_catalog_id)
       AND EXISTS (SELECT FROM public.classroom_catalogs WHERE name=pair->>'classroom'
                     HAVING count(*)=1 AND min(id::text)=expected->>'classroomCatalogId')) IS TRUE;
END $f$;
REVOKE ALL ON FUNCTION dashboard_private.makeup_adoption_receipt_source_v1(public.makeup_requests,public.classes,jsonb)
    FROM PUBLIC,anon,authenticated,service_role;
ALTER FUNCTION dashboard_private.makeup_adoption_receipt_source_v1(public.makeup_requests,public.classes,jsonb) OWNER TO postgres;

DO $binding$
DECLARE
    target regprocedure:='dashboard_private.makeup_legacy_bindings_v1(jsonb)'::regprocedure;
    original pg_proc;
    old_clause text:=$s$if source->'approvedOverrideVerified' is distinct from 'true'::jsonb or source->'legacyAdoptionVerified' is distinct from 'true'::jsonb then continue;end if;$s$;
    -- A certificate restores an omitted lesson value. Explicit edits still
    -- take precedence, including a teacher-only change invisible to occupancy.
    new_clause text:=old_clause||$s$
   if request_row.cancel_academic_event_id is null and request_row.makeup_academic_event_id is null
      and request_row.makeup_academic_event_ids='[]'::jsonb then
    if not exists (
      select 1 from jsonb_array_elements(c.schedule_plan->'sessions') lesson
      cross join lateral (select dashboard_private.resolve_legacy_effective_schedule_v1(
        dashboard_private.legacy_effective_input_v1(c.schedule_plan,lesson,context,1,1)) as effective) resolved
      where lesson->>'id'=pair->>'makeupId'
        and effective->>'kind'='resolved' and effective->>'state'='makeup'
        and effective->'values'=jsonb_build_object(
          'startTime',request_row.schedule_plan_after#>>array['sessions',pair->>'makeupIndex','startTime'],
          'endTime',request_row.schedule_plan_after#>>array['sessions',pair->>'makeupIndex','endTime'],
          'teacherCatalogId',request_row.teacher_catalog_id,
          'classroomCatalogId',request_row.schedule_plan_after#>>array['sessions',pair->>'makeupIndex','classroomCatalogId'])
    ) then continue;end if;
   end if;$s$;
    changed text;
BEGIN
    SELECT * INTO STRICT original FROM pg_proc WHERE oid=target;
    IF md5(original.prosrc) <> '976c727bf5adc095a218253f69bba93b' OR original.prosecdef OR original.proowner<>'postgres'::regrole
       OR cardinality(string_to_array(original.prosrc,old_clause))<>2 THEN
        RAISE EXCEPTION 'makeup_adoption_binding_definition_changed' USING ERRCODE='55000';
    END IF;
    changed:=replace(original.prosrc,old_clause,new_clause);
    EXECUTE replace(pg_get_functiondef(target),original.prosrc,changed);
    IF (SELECT to_jsonb(p)-'prosrc' FROM pg_proc p WHERE p.oid=target) IS DISTINCT FROM to_jsonb(original)-'prosrc' THEN
        RAISE EXCEPTION 'makeup_adoption_binding_metadata_changed' USING ERRCODE='55000';
    END IF;
END $binding$;

-- Both SQL readers decide provenance before the scalar resolver runs. Keep the
-- calendar witness for historical approvals. Only a request-owned, adopted
-- single slot can consult the receipt issued by the calendar-free writer.
DO $adoption_contexts$
DECLARE
    reader record;
    installed pg_proc;
    definition text;
    changed text;
    stock_calendar constant text := 'and candidate.calendar_matches';
    receipt_calendar constant text := $predicate$and case
      when candidate.calendar_matches then true
      when candidate.slot_index=0
       and candidate.lesson->>'makeupRequestRole'='makeup'
       and candidate.lesson->>'makeupRequestId'=candidate.id::text
       and candidate.lesson->>'id'=candidate.lesson#>>'{makeupAdoption,makeupId}'
       and candidate.makeup_academic_event_id is null
       and candidate.makeup_academic_event_ids='[]'::jsonb
      then exists (
        select 1 from public.makeup_requests m
        where m.id=candidate.id and m.class_id=c.id
          and dashboard_private.makeup_adoption_receipt_source_v1(m,c,
              dashboard_private.makeup_legacy_pair_v1(m.schedule_plan_before,to_jsonb(m)))
      )
      else false
    end$predicate$;
BEGIN
    FOR reader IN SELECT * FROM (VALUES
        ('dashboard_private.legacy_effective_context_v1(public.classes,jsonb)'::regprocedure,
         'b60da278fa88ce8e6b57e86cf8fca5e72a1be276d63b6e6b16f0f894ec2b10bf', '4b714c1fb74e083e4b239025e366bcda21bb757a9c74379164122e9c0c085edd'),
        ('dashboard_private.legacy_effective_context_for_dates_v1(public.classes,jsonb,date,date)'::regprocedure,
         '0059c6501c24f5f02eea2627bd37be69207be1118970bc84d76b2b905c81aea4', 'c3770c8668bea074ddf1543a0cde144ae6665c3781a9d4b836a995ce3ce56d02')
    ) AS readers(target, before_sha256, after_sha256) LOOP
        SELECT * INTO STRICT installed FROM pg_catalog.pg_proc WHERE oid=reader.target;
        IF encode(sha256(convert_to(installed.prosrc,'UTF8')),'hex') IS DISTINCT FROM reader.before_sha256
           OR length(installed.prosrc)-length(replace(installed.prosrc,stock_calendar,'')) <> length(stock_calendar) THEN
            RAISE EXCEPTION 'makeup_adoption_context_source_changed' USING ERRCODE='55000';
        END IF;
        changed := replace(installed.prosrc,stock_calendar,receipt_calendar);
        definition := pg_get_functiondef(reader.target);
        IF encode(sha256(convert_to(changed,'UTF8')),'hex') IS DISTINCT FROM reader.after_sha256
           OR length(definition)-length(replace(definition,installed.prosrc,'')) <> length(installed.prosrc) THEN
            RAISE EXCEPTION 'makeup_adoption_context_edit_incomplete' USING ERRCODE='55000';
        END IF;
        EXECUTE replace(definition,installed.prosrc,changed);
        IF (SELECT to_jsonb(p)-'prosrc' FROM pg_catalog.pg_proc p WHERE p.oid=reader.target)
             IS DISTINCT FROM to_jsonb(installed)-'prosrc'
           OR (SELECT p.prosrc FROM pg_catalog.pg_proc p WHERE p.oid=reader.target) IS DISTINCT FROM changed THEN
            RAISE EXCEPTION 'makeup_adoption_context_metadata_changed' USING ERRCODE='55000';
        END IF;
    END LOOP;
END $adoption_contexts$;

-- A newly generated legacy lesson carries an ordinal in its immutable key.
-- This proof supplies missing authored values only through the existing
-- resolver. Subsequent explicit edits retain their established precedence.
CREATE FUNCTION dashboard_private.makeup_generated_receipt_source_v1(
    m public.makeup_requests, c public.classes, slot_index bigint
) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY INVOKER
SET search_path='' SET timezone='UTC' AS $source$
DECLARE
    e public.makeup_request_events;
    receipt jsonb;
    saved jsonb;
    slots jsonb;
    slot jsonb;
    lesson_key text;
    approved_lesson jsonb;
    current_lesson jsonb;
    original jsonb;
    original_key text;
    matched bigint;
    before_lessons jsonb := coalesce(m.schedule_plan_before->'sessions','[]');
    after_lessons jsonb := m.schedule_plan_after->'sessions';
    live_lessons jsonb := c.schedule_plan->'sessions';
    starts timestamptz;
    ends timestamptz;
    local_start timestamp;
    local_end timestamp;
    room uuid;
    compact_schedule text;
BEGIN
    IF c.id IS DISTINCT FROM m.class_id OR m.subject IS DISTINCT FROM c.subject
       OR c.schedule_storage_mode NOT IN ('legacy','shadow') OR m.status IS DISTINCT FROM 'completed'
       OR m.request_kind NOT IN ('cancel_makeup','makeup_only') OR m.approved_by IS NULL
       OR m.approved_at IS NULL OR m.teacher_catalog_id IS NULL OR slot_index IS NULL OR slot_index<0
       OR m.original_lesson_session_id IS NOT NULL OR m.original_lesson_session_revision IS NOT NULL
       OR m.cancel_academic_event_id IS NOT NULL OR m.makeup_academic_event_id IS NOT NULL
       OR m.makeup_academic_event_ids IS DISTINCT FROM '[]'::jsonb
       OR jsonb_typeof(m.schedule_plan_before) IS DISTINCT FROM 'object'
       OR jsonb_typeof(before_lessons) IS DISTINCT FROM 'array'
       OR jsonb_typeof(after_lessons) IS DISTINCT FROM 'array'
       OR jsonb_typeof(live_lessons) IS DISTINCT FROM 'array'
       OR (m.request_kind='cancel_makeup' AND m.cancel_date IS NULL) THEN RETURN false; END IF;

    IF (SELECT count(*) FROM public.makeup_request_events
         WHERE request_id=m.id AND event_type='approved')<>1 THEN RETURN false; END IF;
    SELECT * INTO STRICT e FROM public.makeup_request_events WHERE request_id=m.id AND event_type='approved';
    IF e.actor_id IS DISTINCT FROM m.approved_by OR e.before_value IS DISTINCT FROM 'approval_pending'
       OR e.after_value IS DISTINCT FROM m.status OR e.mutation_request_id IS NULL
       OR e.payload->>'makeup_request_id' IS DISTINCT FROM m.id::text
       OR public.makeup_numbered_instant_v1(e.payload->>'approved_at') IS DISTINCT FROM m.approved_at
       OR nullif(btrim(e.payload->>'teacher_name'),'') IS NULL THEN RETURN false; END IF;

    SELECT response_payload INTO receipt FROM dashboard_private.notification_request_ledger
       WHERE request_id=e.mutation_request_id AND request_kind='transition_makeup_request_v2';
    saved := receipt->'request';
    IF receipt->>'sourceEventId' IS DISTINCT FROM e.id::text
       OR (saved @> jsonb_build_object('id',m.id,'class_id',c.id,'subject',m.subject,'status',m.status,
              'request_kind',m.request_kind,'approved_by',m.approved_by,'teacher_catalog_id',m.teacher_catalog_id,
              'cancel_date',m.cancel_date,'makeup_classroom',m.makeup_classroom,
              'cancel_academic_event_id',NULL,'makeup_academic_event_id',NULL)) IS NOT TRUE
       OR saved->'makeup_slots' IS DISTINCT FROM to_jsonb(m)->'makeup_slots'
       OR saved->'makeup_academic_event_ids' IS DISTINCT FROM '[]'::jsonb
       OR public.makeup_numbered_instant_v1(saved->>'approved_at') IS DISTINCT FROM m.approved_at
       OR public.makeup_numbered_instant_v1(saved->>'makeup_start_at') IS DISTINCT FROM m.makeup_start_at
       OR public.makeup_numbered_instant_v1(saved->>'makeup_end_at') IS DISTINCT FROM m.makeup_end_at
       OR saved->'schedule_plan_before' IS DISTINCT FROM m.schedule_plan_before
       OR saved->'schedule_plan_after' IS DISTINCT FROM m.schedule_plan_after THEN RETURN false; END IF;

    slots := public.makeup_numbered_slots_v1(saved);
    IF slot_index >= jsonb_array_length(slots) OR e.payload->>'workflow_status' IS DISTINCT FROM m.status
       OR e.payload->>'cancel_date' IS DISTINCT FROM to_char(m.cancel_date,'YYYY-MM-DD') THEN RETURN false; END IF;
    IF e.payload ? 'makeup_schedule' THEN
       IF jsonb_typeof(e.payload->'makeup_schedule') IS DISTINCT FROM 'array'
          OR e.payload->>'request_kind' IS DISTINCT FROM m.request_kind THEN RETURN false; END IF;
       IF jsonb_array_length(e.payload->'makeup_schedule')<>jsonb_array_length(slots)
       OR EXISTS (
          SELECT FROM jsonb_array_elements(slots) WITH ORDINALITY s(v,n)
          CROSS JOIN LATERAL (SELECT (e.payload->'makeup_schedule')->(s.n::int-1) AS payload_slot) p
          WHERE jsonb_typeof(p.payload_slot) IS DISTINCT FROM 'object'
             OR public.makeup_numbered_source_instant_v1(p.payload_slot->>'start_at') IS NULL
             OR public.makeup_numbered_source_instant_v1(p.payload_slot->>'end_at') IS NULL
             OR public.makeup_numbered_source_instant_v1(p.payload_slot->>'start_at') IS DISTINCT FROM
                public.makeup_numbered_source_instant_v1(s.v->>'startAt')
             OR public.makeup_numbered_source_instant_v1(p.payload_slot->>'end_at') IS DISTINCT FROM
                public.makeup_numbered_source_instant_v1(s.v->>'endAt')
             OR p.payload_slot->>'place' IS DISTINCT FROM s.v->>'classroom'
       ) THEN RETURN false; END IF;
    ELSE
       -- The original event producer writes the ordered ISO ranges as one
       -- string. Its room is the request's display room. Per-slot rooms are
       -- independently bound by the receipt's exact request array and plan.
       IF e.payload ?| ARRAY['request_kind','makeup_places'] OR NOT e.payload ? 'makeup_at'
          OR e.payload->>'makeup_room' IS DISTINCT FROM m.makeup_classroom
          OR e.payload->>'makeup_room_spaced' IS DISTINCT FROM m.makeup_classroom THEN RETURN false; END IF;
       IF jsonb_typeof(m.makeup_slots)='array' AND jsonb_array_length(m.makeup_slots)>0 THEN
          SELECT string_agg((s->>'startAt')||' - '||(s->>'endAt'),', ' ORDER BY n) INTO compact_schedule
          FROM jsonb_array_elements(slots) WITH ORDINALITY x(s,n);
       ELSE
          -- The original single-slot top-level encoding displays just its
          -- start. The keyed receipt must also contain the exact end and room.
          compact_schedule:=m.makeup_start_at::text;
       END IF;
       IF compact_schedule IS NULL OR e.payload->>'makeup_at' IS DISTINCT FROM compact_schedule THEN RETURN false; END IF;
    END IF;
    slot := slots->(slot_index::int);
    IF (SELECT count(*) FROM jsonb_array_elements(slots) s WHERE s->>'id'=slot->>'id')<>1 THEN RETURN false; END IF;
    starts := public.makeup_numbered_source_instant_v1(slot->>'startAt');
    ends := public.makeup_numbered_source_instant_v1(slot->>'endAt');
    local_start := starts AT TIME ZONE 'Asia/Seoul';
    local_end := ends AT TIME ZONE 'Asia/Seoul';
    IF starts IS NULL OR ends IS NULL OR starts>=ends OR local_start<>date_trunc('minute',local_start)
       OR local_end<>date_trunc('minute',local_end)
       OR (local_start::date<>local_end::date AND
           (local_end<>date_trunc('day',local_start)+interval '1 day' OR ends-starts>=interval '1 day'))
       THEN RETURN false; END IF;
    lesson_key := 'makeup-request:'||m.id::text||':'||slot_index::text;
    IF EXISTS (SELECT FROM jsonb_array_elements(before_lessons) s
               WHERE s->>'id'=lesson_key OR s->>'sessionKey'=lesson_key) THEN RETURN false; END IF;
    SELECT count(*),jsonb_agg(s)->0 INTO matched,approved_lesson FROM jsonb_array_elements(after_lessons) s
       WHERE s->>'id'=lesson_key OR s->>'sessionKey'=lesson_key;
    IF matched<>1 THEN RETURN false; END IF;
    IF m.request_kind='cancel_makeup' THEN
        SELECT count(*),jsonb_agg(s)->0 INTO matched,original FROM jsonb_array_elements(after_lessons) s
           WHERE s->>'makeupRequestId'=m.id::text AND s->>'makeupRequestRole'='cancel';
        IF matched<>1 OR original->>'date' IS DISTINCT FROM to_char(m.cancel_date,'YYYY-MM-DD')
           OR original->>'scheduleState' IS DISTINCT FROM 'exception' THEN RETURN false; END IF;
        original_key:=coalesce(nullif(original->>'id',''),nullif(original->>'sessionKey',''));
        SELECT count(*),jsonb_agg(s)->0 INTO matched,current_lesson FROM jsonb_array_elements(live_lessons) s
           WHERE s->>'id'=original_key OR s->>'sessionKey'=original_key;
        IF matched<>1 OR dashboard_private.legacy_effective_binding_v1(current_lesson)
              IS DISTINCT FROM dashboard_private.legacy_effective_binding_v1(original) THEN RETURN false; END IF;
    END IF;
    SELECT count(*),jsonb_agg(s)->0 INTO matched,current_lesson FROM jsonb_array_elements(live_lessons) s
       WHERE s->>'id'=lesson_key OR s->>'sessionKey'=lesson_key;
    IF matched<>1 OR current_lesson->>'sessionKey' IS DISTINCT FROM lesson_key
       OR current_lesson->>'id' IS DISTINCT FROM lesson_key
       OR current_lesson ?| ARRAY['sourceSlotId','makeupRequestRole','makeupAdoption','originalSessionId',
                                  'makeupOf','makeupOfLessonId','makeupOfSessionId','makeup_of_session_id']
       OR dashboard_private.legacy_effective_binding_v1(current_lesson) IS DISTINCT FROM
          dashboard_private.legacy_effective_binding_v1(approved_lesson)
       OR approved_lesson ?| ARRAY['makeupRequestRole','makeupAdoption','sourceSlotId','originalSessionId']
       THEN RETURN false; END IF;

    SELECT min(id::text)::uuid INTO room FROM public.classroom_catalogs
       WHERE name=slot->>'classroom' AND nullif(btrim(name),'') IS NOT NULL HAVING count(*)=1;
    RETURN (room IS NOT NULL AND EXISTS (SELECT FROM public.teacher_catalogs WHERE id=m.teacher_catalog_id)
       AND approved_lesson @> jsonb_build_object('id',lesson_key,'sessionKey',lesson_key,
             'makeupRequestId',m.id,'date',to_char(local_start,'YYYY-MM-DD'),
             'state','makeup','scheduleState','makeup','isForced',false,'makeupDate','',
             'originalDate',CASE WHEN m.request_kind='makeup_only' THEN '' ELSE to_char(m.cancel_date,'YYYY-MM-DD') END,
             'startTime',to_char(local_start,'HH24:MI'),
             'endTime',CASE WHEN local_end::date>local_start::date THEN '24:00' ELSE to_char(local_end,'HH24:MI') END,
             'teacherCatalogId',m.teacher_catalog_id,'classroomCatalogId',room,'classroomName',slot->>'classroom')) IS TRUE;
END $source$;
REVOKE ALL ON FUNCTION dashboard_private.makeup_generated_receipt_source_v1(public.makeup_requests,public.classes,bigint)
    FROM PUBLIC,anon,authenticated,service_role;
ALTER FUNCTION dashboard_private.makeup_generated_receipt_source_v1(public.makeup_requests,public.classes,bigint)
    OWNER TO postgres;

DO $generated_contexts$
DECLARE
    reader record;
    edit record;
    prior pg_proc;
    definition text;
    changed text;
BEGIN
    FOR reader IN SELECT * FROM (VALUES
        ('dashboard_private.legacy_effective_context_v1(public.classes,jsonb)'::regprocedure,
         '4b714c1fb74e083e4b239025e366bcda21bb757a9c74379164122e9c0c085edd', '74cc97f7b4ddd09ad0124282849f2b47524ca9045f5167cecc0d33298f92a967'),
        ('dashboard_private.legacy_effective_context_for_dates_v1(public.classes,jsonb,date,date)'::regprocedure,
         'c3770c8668bea074ddf1543a0cde144ae6665c3781a9d4b836a995ce3ce56d02', '2466f65835f6eea2ae65b0e09043215fb1e84b1f10480513c82fc478bac61301')
    ) AS readers(target, before_sha256, after_sha256) LOOP
        SELECT * INTO STRICT prior FROM pg_catalog.pg_proc WHERE oid=reader.target;
        IF encode(sha256(convert_to(prior.prosrc,'UTF8')),'hex') IS DISTINCT FROM reader.before_sha256 THEN
            RAISE EXCEPTION 'makeup_generated_context_source_changed' USING ERRCODE='55000';
        END IF;
        changed:=prior.prosrc;
        FOR edit IN SELECT * FROM (VALUES
            (0,$old$begin
 if catalogs is null then$old$,$new$ generated_receipt_verified boolean;
begin
 if catalogs is null then$new$),
            (1,$old$  source_id:=candidate.lesson->>'id';$old$,$new$  generated_receipt_verified:=false;
  if not candidate.calendar_matches and candidate.makeup_academic_event_id is null
     and candidate.makeup_academic_event_ids='[]'::jsonb
     and candidate.lesson->>'makeupRequestId'=candidate.id::text
     and candidate.lesson->>'id'='makeup-request:'||candidate.id::text||':'||candidate.slot_index::text
     and not (candidate.lesson ?| array['makeupRequestRole','makeupAdoption']) then
    select dashboard_private.makeup_generated_receipt_source_v1(m,c,candidate.slot_index)
      into generated_receipt_verified from public.makeup_requests m where m.id=candidate.id and m.class_id=c.id;
  end if;
  source_id:=candidate.lesson->>'id';$new$),
            (2,$old$      when candidate.calendar_matches then true$old$,$new$      when candidate.calendar_matches then true
      when generated_receipt_verified then true$new$),
            (3,$old$and (exists(select 1 from jsonb_array_elements(case when jsonb_typeof(candidate.approval_payload->'makeup_schedule')$old$,$new$and (generated_receipt_verified or exists(select 1 from jsonb_array_elements(case when jsonb_typeof(candidate.approval_payload->'makeup_schedule')$new$)
        ) AS edits(n,anchor,replacement) ORDER BY n LOOP
            IF length(changed)-length(replace(changed,edit.anchor,''))<>length(edit.anchor) THEN
                RAISE EXCEPTION 'makeup_generated_context_fragment_changed' USING ERRCODE='55000';
            END IF;
            changed:=replace(changed,edit.anchor,edit.replacement);
        END LOOP;
        definition:=pg_get_functiondef(reader.target);
        IF encode(sha256(convert_to(changed,'UTF8')),'hex') IS DISTINCT FROM reader.after_sha256
           OR length(definition)-length(replace(definition,prior.prosrc,''))<>length(prior.prosrc) THEN
            RAISE EXCEPTION 'makeup_generated_context_edit_incomplete' USING ERRCODE='55000';
        END IF;
        EXECUTE replace(definition,prior.prosrc,changed);
        IF NOT EXISTS (SELECT FROM pg_catalog.pg_proc p WHERE p.oid=reader.target AND p.prosrc=changed
                       AND to_jsonb(p)-'prosrc'=to_jsonb(prior)-'prosrc') THEN
            RAISE EXCEPTION 'makeup_generated_context_metadata_changed' USING ERRCODE='55000';
        END IF;
    END LOOP;
END $generated_contexts$;

-- Run after the two context edits and the new receipt function's OWNER/ACL
-- statements in the same transaction as adoption-close-pre.sql.
DO $adoption_close$
DECLARE
    item record;
    p pg_proc;
    prior record;
    ledger regclass := 'dashboard_private.notification_request_ledger'::regclass;
    full_reader regprocedure := 'dashboard_private.legacy_effective_context_v1(public.classes,jsonb)'::regprocedure;
    token regprocedure := 'dashboard_private.timetable_close_validation_input_v1(jsonb)'::regprocedure;
    ledger_fingerprint bytea;
    body text;
    definition text;
    changed integer;
BEGIN
    -- Match the exact historical input and verify execution metadata around
    -- every change. The original validator and its fallback code stay intact.
    SELECT * INTO STRICT p FROM pg_catalog.pg_proc WHERE oid=token;
    IF encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')<>'2f4eb1eff98b8b23a50a345c7a69741f8f9aeffc21c71066146a60bef58a248d' THEN
        RAISE EXCEPTION 'makeup_adoption_close_token_changed' USING ERRCODE='55000';
    END IF;
    body:=p.prosrc;
    FOR item IN SELECT * FROM (VALUES
      ($old$ -- Only the reviewed privileged validator$old$, $new$ -- These dependencies extend the fixed historical contract. Missing membership
 -- or a changed relation hierarchy cannot authorize proof reuse.
 if (select count(*) from dashboard_private.timetable_validation_reuse_contracts)<>51
 or exists(select 1 from unnest(array[
   'dashboard_private.legacy_effective_context_v1(public.classes,jsonb)'::regprocedure,
   'dashboard_private.legacy_effective_context_for_dates_v1(public.classes,jsonb,date,date)'::regprocedure,
   'dashboard_private.makeup_effective_date_key_v1(text)'::regprocedure,
   'dashboard_private.makeup_legacy_pair_competing_v1(public.makeup_requests,jsonb)'::regprocedure,
   'dashboard_private.makeup_generated_receipt_source_v1(public.makeup_requests,public.classes,bigint)'::regprocedure,
   'dashboard_private.makeup_adoption_receipt_source_v1(public.makeup_requests,public.classes,jsonb)'::regprocedure,
   'dashboard_private.timetable_close_validation_input_v1(jsonb)'::regprocedure]) fn
   where not exists(select from dashboard_private.timetable_validation_reuse_contracts c
                    where c.object_kind='function' and c.object_oid=fn))
 or not exists(select from dashboard_private.timetable_validation_reuse_contracts c where c.object_kind='relation'
               and c.object_oid='dashboard_private.notification_request_ledger'::regclass)
 or exists(select from pg_catalog.pg_inherits where inhparent='dashboard_private.notification_request_ledger'::regclass
           or inhrelid='dashboard_private.notification_request_ledger'::regclass)
 then return null;end if;
 -- Only the reviewed privileged validator$new$, 1),
      ($old$   'public.academic_events',(select$old$, $new$   -- The reader can reach a command receipt only through its approved event's
   -- mutation key. The events themselves are already covered above. Include
   -- a missing receipt, its later insertion and every changed visible tuple.
   'approved_operation_receipts',(select coalesce(jsonb_agg(jsonb_build_array(k.id,r.tableoid,r.ctid::text,
       r.xmin::text,r.cmin::text) order by k.id),'[]') from (
       select distinct mutation_request_id as id from public.makeup_request_events
       where event_type='approved' and mutation_request_id is not null) k
       left join dashboard_private.notification_request_ledger r on r.request_id=k.id),
   'public.academic_events',(select$new$, 1),
      ($old$'public.profiles'::regclass,'auth.users'::regclass]))$old$, $new$'public.profiles'::regclass,'auth.users'::regclass,'dashboard_private.notification_request_ledger'::regclass]))$new$, 2)
    ) fragments(old_text,new_text,occurrences) LOOP
        IF length(body)-length(replace(body,item.old_text,''))<>item.occurrences*length(item.old_text) THEN
            RAISE EXCEPTION 'makeup_adoption_close_token_anchor_changed' USING ERRCODE='55000';
        END IF;
        body:=replace(body,item.old_text,item.new_text);
    END LOOP;
    definition:=pg_get_functiondef(p.oid);
    IF encode(sha256(convert_to(body,'UTF8')),'hex')<>'a78f71913a401498b20e89f9233b070dee4623797079566b7832a2b9b90f1572'
       OR length(definition)-length(replace(definition,p.prosrc,''))<>length(p.prosrc) THEN
        RAISE EXCEPTION 'makeup_adoption_close_token_delta_changed' USING ERRCODE='55000';
    END IF;
    EXECUTE replace(definition,p.prosrc,body);
    FOR item IN SELECT * FROM (VALUES
      (full_reader,'74cc97f7b4ddd09ad0124282849f2b47524ca9045f5167cecc0d33298f92a967'),
      ('dashboard_private.legacy_effective_context_for_dates_v1(public.classes,jsonb,date,date)'::regprocedure,'2466f65835f6eea2ae65b0e09043215fb1e84b1f10480513c82fc478bac61301'),
      (token,'a78f71913a401498b20e89f9233b070dee4623797079566b7832a2b9b90f1572')
    ) checks(obj,expected_sha) LOOP
        SELECT * INTO STRICT p FROM pg_catalog.pg_proc WHERE oid=item.obj;
        SELECT * INTO STRICT prior FROM pg_temp.makeup_adoption_prior_routines WHERE obj=item.obj;
        IF to_jsonb(p)-'prosrc' IS DISTINCT FROM prior.metadata
           OR encode(sha256(convert_to(p.prosrc,'UTF8')),'hex') IS DISTINCT FROM item.expected_sha THEN
            RAISE EXCEPTION 'makeup_adoption_close_function_changed' USING ERRCODE='55000';
        END IF;
        IF p.oid IN (full_reader,token) THEN
            UPDATE dashboard_private.timetable_validation_reuse_contracts r
            SET fingerprint=sha256(convert_to(to_jsonb(p)::text,'UTF8'))
            WHERE r.object_kind='function' AND r.object_oid=p.oid
              AND r.fingerprint=(SELECT s.pinned FROM pg_temp.makeup_adoption_prior_pins s
                                  WHERE s.kind='function' AND s.obj=p.oid);
            GET DIAGNOSTICS changed=ROW_COUNT;
            IF changed<>1 THEN RAISE EXCEPTION 'makeup_adoption_close_contract_changed' USING ERRCODE='55000'; END IF;
        END IF;
    END LOOP;

    FOR item IN SELECT * FROM (VALUES
      ('dashboard_private.legacy_effective_context_for_dates_v1(public.classes,jsonb,date,date)'::regprocedure,
        '2466f65835f6eea2ae65b0e09043215fb1e84b1f10480513c82fc478bac61301','plpgsql','s','jsonb'::regtype,ARRAY['c','p_catalogs','p_date_from','p_date_to'],ARRAY['search_path=']),
      ('dashboard_private.makeup_effective_date_key_v1(text)'::regprocedure,
        '29dd4656f37b92e6902cd52cf1ded7268d4c30696cc5356bf8161984e251f343','plpgsql','i','date'::regtype,ARRAY['p'],ARRAY['search_path=']),
      ('dashboard_private.makeup_legacy_pair_competing_v1(public.makeup_requests,jsonb)'::regprocedure,
        '617ea3b70bda335e2950be869d73d3c4f3d8fcd1f8ed43e62ff5e6bf7dba0bbb','sql','s','boolean'::regtype,ARRAY['p_request','pair'],ARRAY['search_path=']),
      ('dashboard_private.makeup_generated_receipt_source_v1(public.makeup_requests,public.classes,bigint)'::regprocedure,
        '961f402e88998174b0a71a2525b8dc538b1cd4b1c12c5204c13e8408558e5e72','plpgsql','s','boolean'::regtype,ARRAY['m','c','slot_index'],ARRAY['search_path=','TimeZone=UTC']),
      ('dashboard_private.makeup_adoption_receipt_source_v1(public.makeup_requests,public.classes,jsonb)'::regprocedure,
        '4d2148a4b4694b52f056ae13deab3ecf8bde1dc8f7cfdb1c4b853dee3e6f5f5e','plpgsql','s','boolean'::regtype,ARRAY['m','c','pair'],ARRAY['search_path=','TimeZone=UTC'])
    ) funcs(obj,expected_sha,lang,volatility,ret,args,config) LOOP
        SELECT * INTO STRICT p FROM pg_catalog.pg_proc WHERE oid=item.obj;
        IF encode(sha256(convert_to(p.prosrc,'UTF8')),'hex') IS DISTINCT FROM item.expected_sha
           OR p.proowner<>'postgres'::regrole OR p.prolang<>(SELECT oid FROM pg_catalog.pg_language WHERE lanname=item.lang)
           OR p.prosecdef OR p.proisstrict OR p.proleakproof OR p.proretset OR p.prokind<>'f'
           OR p.provolatile::text<>item.volatility OR p.proparallel<>'u' OR p.procost<>100 OR p.prorows<>0
           OR p.prorettype<>item.ret OR p.proargnames IS DISTINCT FROM item.args OR p.pronargdefaults<>0
           OR p.provariadic<>0 OR p.prosupport<>0 OR p.proargmodes IS NOT NULL OR p.proallargtypes IS NOT NULL
           OR p.prosqlbody IS NOT NULL OR p.probin IS NOT NULL OR p.protrftypes IS NOT NULL
           OR ARRAY(SELECT replace(v,'"','') FROM unnest(p.proconfig) v) IS DISTINCT FROM item.config
           OR p.proacl IS NULL OR EXISTS (SELECT FROM pg_catalog.aclexplode(p.proacl) a
                  WHERE a.grantee<>p.proowner OR a.grantor<>p.proowner OR a.privilege_type<>'EXECUTE' OR a.is_grantable)
           OR NOT EXISTS (SELECT FROM pg_catalog.aclexplode(p.proacl) a WHERE a.grantee=p.proowner) THEN
            RAISE EXCEPTION 'makeup_adoption_close_new_boundary_changed' USING ERRCODE='55000';
        END IF;
        INSERT INTO dashboard_private.timetable_validation_reuse_contracts(object_kind,object_oid,fingerprint)
        VALUES('function',p.oid,sha256(convert_to(to_jsonb(p)::text,'UTF8')));
    END LOOP;

    -- The ledger is a plain, private heap with an immutable request-ID key.
    -- Validate names/types/privileges portably, then bind its *local* catalog.
    IF NOT EXISTS (SELECT FROM pg_catalog.pg_class r WHERE r.oid=ledger AND r.relkind='r'
                    AND r.relowner='postgres'::regrole AND r.relrowsecurity AND NOT r.relforcerowsecurity AND NOT r.relispartition)
       OR EXISTS (SELECT FROM pg_catalog.pg_inherits WHERE inhparent=ledger OR inhrelid=ledger)
       OR EXISTS (SELECT FROM pg_catalog.pg_policy WHERE polrelid=ledger)
       OR EXISTS (SELECT FROM pg_catalog.pg_rewrite WHERE ev_class=ledger)
       OR EXISTS (SELECT FROM pg_catalog.pg_trigger WHERE tgrelid=ledger AND NOT tgisinternal)
       OR EXISTS (SELECT FROM pg_catalog.pg_attribute WHERE attrelid=ledger AND attnum>0
                    AND (attisdropped OR attacl IS NOT NULL OR attidentity<>'' OR attgenerated<>''))
       OR (SELECT array_agg(attname::text||':'||atttypid::regtype::text||':'||attnotnull::text ORDER BY attnum)
           FROM pg_catalog.pg_attribute WHERE attrelid=ledger AND attnum>0) IS DISTINCT FROM
          ARRAY['request_id:uuid:true','request_kind:text:true','request_fingerprint:text:true','response_payload:jsonb:true',
                'created_at:timestamp with time zone:true']
       OR NOT EXISTS (SELECT FROM pg_catalog.pg_index i JOIN pg_catalog.pg_class idx ON idx.oid=i.indexrelid
                      JOIN pg_catalog.pg_am am ON am.oid=idx.relam
                      WHERE i.indrelid=ledger AND i.indisprimary AND i.indisunique AND i.indimmediate
                        AND i.indisvalid AND i.indisready AND i.indislive AND i.indnatts=1 AND i.indkey[0]=1
                        AND am.amname='btree' AND i.indpred IS NULL AND i.indexprs IS NULL)
       OR (SELECT count(*) FROM pg_catalog.pg_index i WHERE i.indrelid=ledger)<>1
       OR EXISTS (SELECT FROM pg_catalog.pg_class r CROSS JOIN LATERAL pg_catalog.aclexplode(r.relacl) a
                  WHERE r.oid=ledger AND (a.grantee NOT IN (r.relowner,'service_role'::regrole)
                    OR a.grantor<>r.relowner OR a.is_grantable))
       OR NOT has_table_privilege('service_role',ledger,'SELECT') THEN
        RAISE EXCEPTION 'makeup_adoption_close_ledger_changed' USING ERRCODE='55000';
    END IF;
    SELECT sha256(convert_to(jsonb_build_object('relation',to_jsonb(r)-array['relfilenode','relpages','reltuples','relallvisible','relallfrozen','relfrozenxid','relminmxid'],
 'columns',(select jsonb_agg(to_jsonb(a) order by a.attnum) from pg_catalog.pg_attribute a where a.attrelid=r.oid),
 'policies',(select coalesce(jsonb_agg(to_jsonb(policy_row) order by policy_row.oid),'[]') from pg_catalog.pg_policy policy_row where policy_row.polrelid=r.oid),
 'indexes',(select coalesce(jsonb_agg(to_jsonb(i) order by i.indexrelid),'[]') from pg_catalog.pg_index i where i.indrelid=r.oid))::text,'UTF8')) INTO STRICT ledger_fingerprint FROM pg_catalog.pg_class r WHERE r.oid=ledger;
    INSERT INTO dashboard_private.timetable_validation_reuse_contracts(object_kind,object_oid,fingerprint)
    VALUES('relation',ledger,ledger_fingerprint);
    IF (SELECT count(*) FROM dashboard_private.timetable_validation_reuse_contracts)<>51
       OR EXISTS (SELECT FROM pg_temp.makeup_adoption_prior_pins s LEFT JOIN dashboard_private.timetable_validation_reuse_contracts c
                    ON (s.kind,s.obj)=(c.object_kind,c.object_oid)
                  WHERE (s.kind<>'function' OR s.obj NOT IN(full_reader,token)) AND c.fingerprint IS DISTINCT FROM s.pinned) THEN
        RAISE EXCEPTION 'makeup_adoption_close_unrelated_contract_changed' USING ERRCODE='55000';
    END IF;
END $adoption_close$;

-- Durable inverse of a newly approved normalized change. Historical approvals
-- continue to use their existing reversal. A request can be approved again
-- after cancellation, so the active record is removed only on a successful undo.
create table dashboard_private.makeup_normalized_approval_effects_v1 (
  request_id uuid primary key references public.makeup_requests(id) on delete cascade,
  approval_key uuid not null unique,
  class_id uuid not null,
  source_id uuid,
  previous_state text,
  applied_revision bigint,
  destination_ids uuid[] not null,
  check ((source_id is null and previous_state is null and applied_revision is null)
     or (source_id is not null and previous_state is not null
         and previous_state in ('active','makeup') and applied_revision is not null))
);
alter table dashboard_private.makeup_normalized_approval_effects_v1 enable row level security;
revoke all on dashboard_private.makeup_normalized_approval_effects_v1 from public,anon,authenticated,service_role;

create function dashboard_private.apply_manual_normalized_makeup_v1(
  m public.makeup_requests, c public.classes, actor uuid, cmd uuid, patch jsonb
) returns void language plpgsql set search_path='' as $body$
declare
  original public.class_lesson_sessions;
  destination public.class_lesson_sessions;
  slots jsonb;
  slot jsonb;
  starts timestamp;
  ends timestamp;
  teacher uuid;
  teacher_name text;
  room uuid;
  expected jsonb;
  destinations uuid[] := '{}';
begin
  if jsonb_typeof(patch->'calendar_events') is distinct from 'array'
     or jsonb_typeof(patch->'schedule_plan_after') is distinct from 'object' then
    raise exception 'makeup_calendar_effects_invalid' using errcode='22023';
  end if;
  if m.class_id is distinct from c.id or c.schedule_storage_mode is distinct from 'normalized'
     or c.closed_at is not null
     or dashboard_private.academic_class_status_v1(c.status,nullif(btrim(c.start_date),'')::date,
                                                   nullif(btrim(c.end_date),'')::date)='종강'
     or m.request_kind not in ('cancel_only','makeup_only','cancel_makeup')
     or m.status is distinct from 'approval_pending'
     or c.schedule_plan is distinct from patch->'schedule_plan_before' then
    raise exception 'makeup_schedule_plan_stale' using errcode='P0001';
  end if;
  if m.makeup_slots is not null and jsonb_typeof(m.makeup_slots) is distinct from 'array' then
    raise exception 'class_schedule_validation' using errcode='22023';
  end if;
  if jsonb_array_length(m.makeup_slots)>0 then
    slots := public.makeup_numbered_slots_v1(jsonb_build_object('makeup_slots',m.makeup_slots,'makeup_classroom',m.makeup_classroom));
  else
    slots := public.makeup_numbered_slots_v1(to_jsonb(m));
  end if;
  if (m.request_kind='cancel_only') <> (slots='[]'::jsonb)
     or (jsonb_typeof(m.makeup_slots)='array' and jsonb_array_length(m.makeup_slots)>0
         and jsonb_array_length(m.makeup_slots)<>jsonb_array_length(slots)) then
    raise exception 'class_schedule_validation' using errcode='22023';
  end if;
  -- Older normalized makeup-only requests can carry a real source lesson.
  -- Keep their original versioned transition; unanchored requests add only.
  if m.request_kind <> 'makeup_only' or m.original_lesson_session_id is not null then
    select * into original from public.class_lesson_sessions
      where id=m.original_lesson_session_id and class_id=c.id for update;
    if not found
       or ((m.request_kind <> 'makeup_only' or m.cancel_date is not null)
           and original.session_date is distinct from m.cancel_date)
       or original.schedule_state not in ('active','makeup')
       or original.revision is distinct from m.original_lesson_session_revision then
      raise exception 'makeup_lesson_session_stale' using errcode='P0001';
    end if;
    expected := jsonb_build_object(original.id::text, jsonb_build_object(
      'before',to_jsonb(original)-'updated_at',
      'after',(to_jsonb(original)-'updated_at') ||
             jsonb_build_object('schedule_state','exception','revision',original.revision+1)));
    perform dashboard_private.begin_makeup_approval_input_v1(m,actor,cmd,
      'public.class_lesson_sessions'::regclass,'UPDATE',expected);
    update public.class_lesson_sessions set schedule_state='exception',revision=original.revision+1
      where id=original.id and class_id=c.id and revision=original.revision;
    perform dashboard_private.end_class_lesson_input_scope_v1();
    teacher := original.teacher_catalog_id;
    teacher_name := original.teacher_name_snapshot;
  else
    if m.original_lesson_session_revision is not null then
      raise exception 'makeup_lesson_session_stale' using errcode='P0001';
    end if;
    select id,name into teacher,teacher_name from public.teacher_catalogs where id=m.teacher_catalog_id;
  end if;
  for slot in select value from jsonb_array_elements(slots) loop
    starts := public.makeup_numbered_source_instant_v1(slot->>'startAt') at time zone 'Asia/Seoul';
    ends := public.makeup_numbered_source_instant_v1(slot->>'endAt') at time zone 'Asia/Seoul';
    if starts is null or ends is null or teacher is null or ends<=starts
       or starts<>date_trunc('minute',starts) or ends<>date_trunc('minute',ends)
       or (ends::date<>starts::date and ends<>date_trunc('day',starts)+interval '1 day') then
      raise exception 'class_schedule_validation' using errcode='22023';
    end if;
    select min(id::text)::uuid into room from public.classroom_catalogs
     where is_visible and name=slot->>'classroom' having count(*)=1;
    if room is null then raise exception 'class_schedule_catalog_invalid' using errcode='22023'; end if;

    destination.id := gen_random_uuid();
    destination.class_id := c.id;
    destination.session_key := 'makeup:'||m.id::text||':'||(cardinality(destinations)+1)::text;
    destination.session_date := starts::date;
    destination.schedule_state := 'makeup';
    destination.start_time := starts::time;
    destination.end_time := case when ends::date>starts::date then time '24:00' else ends::time end;
    destination.teacher_catalog_id := teacher;
    destination.teacher_name_snapshot := coalesce(teacher_name,'');
    destination.classroom_catalog_id := room;
    destination.classroom_name_snapshot := slot->>'classroom';
    destination.origin := 'manual';
    destination.legacy_billing_id := '';
    destination.legacy_billing_label := '';
    destination.legacy_billing_color := '';
    destination.memo := coalesce(m.reason,'');
    destination.public_note := '';
    destination.teacher_note := '';
    destination.revision := 0;
    -- Preserve the existing service writer's created_by/updated_by attribution.
    destination.created_by := auth.uid();
    destination.updated_by := auth.uid();
    destination.created_at := now();
    destination.updated_at := now();
    perform dashboard_private.begin_makeup_approval_input_v1(m,actor,cmd,
      'public.class_lesson_sessions'::regclass,'INSERT',
      jsonb_build_object(destination.id::text,jsonb_build_object(
        'before',null,'after',to_jsonb(destination)-'created_at'-'updated_at')));
    insert into public.class_lesson_sessions select destination.*;
    perform dashboard_private.end_class_lesson_input_scope_v1();
    destinations := array_append(destinations,destination.id);
  end loop;
  update public.makeup_requests set makeup_lesson_session_ids=to_jsonb(destinations),
    makeup_effect_revision=original.revision+1 where id=m.id;
  insert into dashboard_private.makeup_normalized_approval_effects_v1
    (request_id,approval_key,class_id,source_id,previous_state,applied_revision,destination_ids)
    values (m.id,cmd,c.id,original.id,original.schedule_state,original.revision+1,destinations);
end $body$;
revoke all on function dashboard_private.apply_manual_normalized_makeup_v1(
  public.makeup_requests,public.classes,uuid,uuid,jsonb) from public,anon,authenticated,service_role;

create function dashboard_private.revert_manual_normalized_makeup_v1(m public.makeup_requests)
returns void language plpgsql set search_path='' as $body$
declare
  effect dashboard_private.makeup_normalized_approval_effects_v1;
  original public.class_lesson_sessions;
  matched integer;
begin
  select * into strict effect from dashboard_private.makeup_normalized_approval_effects_v1
    where request_id=m.id for update;
  if effect.class_id is distinct from m.class_id or effect.source_id is distinct from m.original_lesson_session_id
     or effect.applied_revision is distinct from m.makeup_effect_revision
     or to_jsonb(effect.destination_ids) is distinct from m.makeup_lesson_session_ids then
    raise exception 'makeup_lesson_session_stale' using errcode='P0001';
  end if;
  if effect.source_id is not null then
    select * into original from public.class_lesson_sessions
      where id=effect.source_id and class_id=effect.class_id for update;
    if not found or original.schedule_state<>'exception' or original.revision<>effect.applied_revision then
      raise exception 'makeup_lesson_session_stale' using errcode='P0001';
    end if;
    update public.class_lesson_sessions
      set schedule_state=effect.previous_state, revision=original.revision+1 where id=original.id;
  end if;
  if cardinality(effect.destination_ids)>0 then
    delete from public.class_lesson_sessions s using unnest(effect.destination_ids) with ordinality as d(id,n)
     where s.id=d.id and s.class_id=effect.class_id and s.revision=0 and s.origin='manual'
       and s.schedule_state='makeup' and s.session_key='makeup:'||m.id::text||':'||d.n::text;
    get diagnostics matched = row_count;
    if matched<>cardinality(effect.destination_ids) then
      raise exception 'makeup_lesson_session_stale' using errcode='P0001';
    end if;
  end if;
  delete from dashboard_private.makeup_normalized_approval_effects_v1 where request_id=m.id;
end $body$;
revoke all on function dashboard_private.revert_manual_normalized_makeup_v1(public.makeup_requests)
 from public,anon,authenticated,service_role;

-- Preserve stock draft-shape validation. Individual events are never inserted.
CREATE FUNCTION dashboard_private.assert_makeup_approval_draft_v1(p_request_id uuid, p_class_id uuid, p_schedule_plan_before jsonb, p_schedule_plan_after jsonb, p_cancel_academic_event_id uuid, p_makeup_academic_event_id uuid, p_makeup_academic_event_ids jsonb, p_calendar_events jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path TO ''
AS $function$
declare
  allowed_event_ids uuid[];
begin
  if p_request_id is null
    or p_class_id is null
    or p_schedule_plan_before is null
    or pg_catalog.jsonb_typeof(p_schedule_plan_before) <> 'object'
    or p_schedule_plan_after is null
    or pg_catalog.jsonb_typeof(p_schedule_plan_after) <> 'object'
    or p_makeup_academic_event_ids is null
    or pg_catalog.jsonb_typeof(p_makeup_academic_event_ids) <> 'array'
    or p_calendar_events is null
    or pg_catalog.jsonb_typeof(p_calendar_events) <> 'array'
  then
    raise exception 'makeup_calendar_effects_invalid' using errcode = '22023';
  end if;
  if exists (
    select 1
    from pg_catalog.jsonb_array_elements_text(p_makeup_academic_event_ids) item(value)
    where item.value !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  ) then
    raise exception 'makeup_calendar_effects_invalid' using errcode = '22023';
  end if;

  select coalesce(pg_catalog.array_agg(distinct event_id), array[]::uuid[])
  into allowed_event_ids
  from (
    select p_cancel_academic_event_id as event_id
    union all
    select p_makeup_academic_event_id
    union all
    select item.value::uuid
    from pg_catalog.jsonb_array_elements_text(p_makeup_academic_event_ids) item(value)
  ) event_ids
  where event_id is not null;

  if pg_catalog.cardinality(allowed_event_ids) = 0
    or pg_catalog.jsonb_array_length(p_calendar_events)
      <> pg_catalog.cardinality(allowed_event_ids)
    or exists (
      select 1
      from pg_catalog.jsonb_array_elements(p_calendar_events) item(value)
      where pg_catalog.jsonb_typeof(item.value) <> 'object'
        or item.value - array['id', 'title', 'date', 'type', 'grade', 'note']::text[]
          <> '{}'::jsonb
        or coalesce(item.value ->> 'id', '')
          !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
        or nullif(pg_catalog.btrim(item.value ->> 'title'), '') is null
        or pg_catalog.length(item.value ->> 'title') > 200
        or coalesce(item.value ->> 'date', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
        or coalesce(item.value ->> 'type', '') <> '팁스'
        or coalesce(item.value ->> 'grade', '') <> 'all'
        or nullif(pg_catalog.btrim(item.value ->> 'note'), '') is null
        or pg_catalog.length(item.value ->> 'note') > 4000
        or pg_catalog.strpos(item.value ->> 'note', '[[TIPS_MAKEUP]]') = 0
        or pg_catalog.strpos(item.value ->> 'note', p_request_id::text) = 0
    )
  then
    raise exception 'makeup_calendar_effects_invalid' using errcode = '22023';
  end if;

  if exists (
    select 1
    from pg_catalog.jsonb_array_elements(p_calendar_events) item(value)
    where not ((item.value ->> 'id')::uuid = any(allowed_event_ids))
  ) or (
    select pg_catalog.count(distinct (item.value ->> 'id')::uuid)
    from pg_catalog.jsonb_array_elements(p_calendar_events) item(value)
  ) <> pg_catalog.cardinality(allowed_event_ids)
  then
    raise exception 'makeup_calendar_effects_mismatch' using errcode = '22023';
  end if;

end;
$function$;
REVOKE ALL ON FUNCTION dashboard_private.assert_makeup_approval_draft_v1(uuid,uuid,jsonb,jsonb,uuid,uuid,jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;

-- The locked request and the draft plan are input, never a list of arbitrary
-- updates. Each physical timetable statement has its own private row witness.
CREATE FUNCTION dashboard_private.apply_manual_makeup_approval_v1(
    m public.makeup_requests, actor uuid, cmd uuid, patch jsonb
) RETURNS void LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path='' AS $f$
DECLARE
    c public.classes;
    after_class public.classes;
BEGIN
    SELECT * INTO STRICT c FROM public.classes WHERE id=m.class_id AND subject=m.subject FOR UPDATE;
    IF c.schedule_storage_mode='normalized' THEN
        PERFORM dashboard_private.apply_manual_normalized_makeup_v1(m,c,actor,cmd,patch);
    ELSE
        PERFORM dashboard_private.assert_makeup_approval_draft_v1(m.id,c.id,
            patch->'schedule_plan_before',patch->'schedule_plan_after',
            nullif(patch->>'cancel_academic_event_id','')::uuid,
            nullif(patch->>'makeup_academic_event_id','')::uuid,
            patch->'makeup_academic_event_ids',patch->'calendar_events');
        after_class:=c;
        after_class.schedule_plan:=dashboard_private.makeup_approval_lesson_plan_v1(m,c,patch);
        IF after_class.schedule_plan IS DISTINCT FROM patch->'schedule_plan_after' THEN
            RAISE EXCEPTION 'makeup_schedule_plan_stale' USING ERRCODE='P0001';
        END IF;
        PERFORM dashboard_private.assert_legacy_lesson_input_v1(c.schedule_plan,after_class.schedule_plan);
        PERFORM dashboard_private.begin_makeup_approval_input_v1(m,actor,cmd,'public.classes'::regclass,'UPDATE',
            jsonb_build_object(c.id::text,jsonb_build_object(
                'before',to_jsonb(c)-'updated_at','after',to_jsonb(after_class)-'updated_at')));
        UPDATE public.classes SET schedule_plan=after_class.schedule_plan
            WHERE id=c.id AND schedule_plan IS NOT DISTINCT FROM c.schedule_plan;
        PERFORM dashboard_private.end_class_lesson_input_scope_v1();
    END IF;
    UPDATE public.timetable_invalidation_signals
       SET change_sequence=change_sequence+1,updated_at=clock_timestamp() WHERE id='operating';
END $f$;
REVOKE ALL ON FUNCTION dashboard_private.apply_manual_makeup_approval_v1(public.makeup_requests,uuid,uuid,jsonb)
    FROM PUBLIC,anon,authenticated,service_role;

DO $edit$
DECLARE
    target regprocedure := 'dashboard_private.transition_makeup_request_v2_unguarded(uuid,text,jsonb,text,uuid)'::regprocedure;
    original pg_proc; changed text;
BEGIN
    SELECT * INTO STRICT original FROM pg_proc WHERE oid=target;
    IF encode(sha256(convert_to(original.prosrc,'UTF8')),'hex') <> 'a56ead4818e5f55e2086551d9b3df073778da1631bc3c5b5b22f32c2ad62505c'
       OR NOT original.prosecdef OR original.proowner<>'postgres'::regrole THEN
        RAISE EXCEPTION 'makeup_approval_definition_changed' USING ERRCODE='55000';
    END IF;
    changed := original.prosrc;
    changed := replace(changed,$old$      -- Authority and receipt replay already passed; global/request/class
      -- locks are held. Recompute the complete permitted adoption delta here.
      perform dashboard_private.makeup_assert_legacy_adoption_v1(before_row,p_patch);
      perform dashboard_private.notification_assert_makeup_room_available_v1(
        before_row.id
      );
$old$,$new$      -- Keep the stock ordering for the request's own room locks. Occupancy of
      -- other requests is read by the conflict warning screen, outside approval.
      declare locked_room text;
      begin
        for locked_room in select distinct room_key
             from dashboard_private.notification_makeup_room_slots_v1(before_row.id) order by room_key loop
          perform pg_advisory_xact_lock(hashtextextended('makeup-room:' || locked_room,0));
        end loop;
      end;
$new$);
    changed := replace(changed,$old$    perform dashboard_private.notification_apply_makeup_calendar_effects_v1(
        before_row.id,
        before_row.class_id,
        p_patch -> 'schedule_plan_before',
        p_patch -> 'schedule_plan_after',
        nullif(p_patch ->> 'cancel_academic_event_id', '')::uuid,
        nullif(p_patch ->> 'makeup_academic_event_id', '')::uuid,
        p_patch -> 'makeup_academic_event_ids',
        p_patch -> 'calendar_events'
      );
$old$,$new$      perform dashboard_private.apply_manual_makeup_approval_v1(before_row,actor_id,p_request_id,p_patch);
      p_patch := p_patch || jsonb_build_object('cancel_academic_event_id',null,
          'makeup_academic_event_id',null,'makeup_academic_event_ids','[]'::jsonb);
$new$);
    changed := replace(changed,$old$    perform dashboard_private.notification_revert_makeup_calendar_effects_v1(
      before_row.id,
      before_row.class_id,
      before_row.schedule_plan_before,
      before_row.schedule_plan_after,
      before_row.cancel_academic_event_id,
      before_row.makeup_academic_event_id,
      before_row.makeup_academic_event_ids
    );
$old$,$new$      if exists (select from dashboard_private.makeup_normalized_approval_effects_v1
                 where request_id=before_row.id) then
        perform dashboard_private.revert_manual_normalized_makeup_v1(before_row);
      else
    perform dashboard_private.notification_revert_makeup_calendar_effects_v1(
      before_row.id,
      before_row.class_id,
      before_row.schedule_plan_before,
      before_row.schedule_plan_after,
      before_row.cancel_academic_event_id,
      before_row.makeup_academic_event_id,
      before_row.makeup_academic_event_ids
    );
      end if;
$new$);
    IF encode(sha256(convert_to(changed,'UTF8')),'hex') <> 'd9e4afca5a8be960ebd224488bd55afd97a7b7a61663818a4a4dc4aa5461c814' THEN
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
    IF encode(sha256(convert_to(original.prosrc,'UTF8')),'hex') <> 'fe0714793683afd5b09a22474a79aab068ca03cf07fc9c48c7675c9dfd80ff8b'
       OR NOT original.prosecdef OR original.proowner<>'postgres'::regrole THEN
        RAISE EXCEPTION 'makeup_approval_definition_changed' USING ERRCODE='55000';
    END IF;
    changed := original.prosrc;
    changed := replace(changed,$old$); perform dashboard_private.assert_timetable_operational_conflicts_v1(); return timetable_result; end;$old$,$new$);
    -- Keep unrelated strict writes in this transaction on their original path.
    if p_command is distinct from 'approve' or exists (
      select from dashboard_private.timetable_operating_write_baselines where transaction_id=txid_current()
    ) then
      perform dashboard_private.assert_timetable_operational_conflicts_v1();
    end if;
    return timetable_result; end;$new$);
    IF encode(sha256(convert_to(changed,'UTF8')),'hex') <> '0e9d41c36f9d4c8cad5d199204963cb4ebe59a02349c19912f98586a77d57a9d' THEN
        RAISE EXCEPTION 'makeup_approval_edit_incomplete' USING ERRCODE='55000';
    END IF;
    EXECUTE replace(pg_get_functiondef(target),original.prosrc,changed);
    IF (SELECT to_jsonb(p)-'prosrc' FROM pg_proc p WHERE p.oid=target) IS DISTINCT FROM to_jsonb(original)-'prosrc' THEN
        RAISE EXCEPTION 'makeup_approval_metadata_changed' USING ERRCODE='55000';
    END IF;
END $edit$;

ALTER FUNCTION dashboard_private.makeup_approval_period_count_v1(jsonb,text) OWNER TO postgres;
ALTER TABLE dashboard_private.makeup_normalized_approval_effects_v1 OWNER TO postgres;
ALTER FUNCTION dashboard_private.makeup_approval_cancel_source_v1(public.classes,date) OWNER TO postgres;
ALTER FUNCTION dashboard_private.makeup_approval_lesson_plan_v1(public.makeup_requests,public.classes,jsonb) OWNER TO postgres;
ALTER FUNCTION dashboard_private.begin_makeup_approval_input_v1(public.makeup_requests,uuid,uuid,regclass,text,jsonb) OWNER TO postgres;
ALTER FUNCTION dashboard_private.apply_manual_normalized_makeup_v1(public.makeup_requests,public.classes,uuid,uuid,jsonb) OWNER TO postgres;
ALTER FUNCTION dashboard_private.revert_manual_normalized_makeup_v1(public.makeup_requests) OWNER TO postgres;
ALTER FUNCTION dashboard_private.assert_makeup_approval_draft_v1(uuid,uuid,jsonb,jsonb,uuid,uuid,jsonb,jsonb) OWNER TO postgres;
ALTER FUNCTION dashboard_private.apply_manual_makeup_approval_v1(public.makeup_requests,uuid,uuid,jsonb) OWNER TO postgres;
-- Keep the installed warning reader aligned in this same approval transaction.
do $sync$
declare
  target regprocedure := 'dashboard_private.current_warning_legacy_context_v1(public.classes,jsonb,date[])'::regprocedure;
  prior pg_proc;
  canonical text;
  replacement text;
  definition text;
begin
  select prosrc into strict canonical from pg_catalog.pg_proc
    where oid='dashboard_private.legacy_effective_context_for_dates_v1(public.classes,jsonb,date,date)'::regprocedure;
  if encode(sha256(convert_to(canonical,'UTF8')),'hex') <> '2466f65835f6eea2ae65b0e09043215fb1e84b1f10480513c82fc478bac61301' then
    raise exception 'receipt-aware dated context required' using errcode='55000';
  end if;
  replacement := replace(canonical, $range$dashboard_private.makeup_effective_date_key_v1(v->>'date') between p_date_from and p_date_to$range$, $dates$dashboard_private.makeup_effective_date_key_v1(v->>'date') = any(p_dates)$dates$);
  if encode(sha256(convert_to(replacement,'UTF8')),'hex') <> '4837eea2fa4c77ec340560413af6098aff0c5db69d5e12f718ce95107e9a2e17' then
    raise exception 'warning dated context copy drift' using errcode='55000';
  end if;
  select * into strict prior from pg_catalog.pg_proc where oid=target;
  if prior.proowner <> 'postgres'::regrole or prior.prosecdef or prior.provolatile <> 's'
     or exists (select from aclexplode(coalesce(prior.proacl,acldefault('f',prior.proowner))) a
                where a.grantee<>prior.proowner and a.privilege_type='EXECUTE') then
    raise exception 'warning dated context authority changed' using errcode='55000';
  end if;
  if prior.prosrc=replacement then return;end if;
  if encode(sha256(convert_to(prior.prosrc,'UTF8')),'hex') <> '5af5bea6327c63568361b63c6dd2f3227a0b4677b2def1adf25f35c2991c1b5f' then
    raise exception 'unrecognized installed warning dated context' using errcode='55000';
  end if;
  definition := pg_get_functiondef(target);
  if length(definition)-length(replace(definition,prior.prosrc,'')) <> length(prior.prosrc) then
    raise exception 'warning dated context definition drift' using errcode='55000';
  end if;
  execute replace(definition,prior.prosrc,replacement);
  if not exists (select from pg_catalog.pg_proc p where p.oid=target and p.prosrc=replacement
                 and to_jsonb(p)-'prosrc'=to_jsonb(prior)-'prosrc') then
    raise exception 'warning dated context metadata changed' using errcode='55000';
  end if;
end $sync$;
COMMIT;
