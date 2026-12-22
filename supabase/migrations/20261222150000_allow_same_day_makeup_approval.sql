-- Allow same-day cancel_makeup approvals (e.g., rescheduling a class to another
-- time on the same date) on legacy/shadow schedule plans, matching normalized
-- makeup approvals while preserving all authority, catalog, CAS, and rollback guards.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '120s';

CREATE OR REPLACE FUNCTION dashboard_private.makeup_approval_lesson_plan_v1(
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
           OR (ends::date<>starts::date AND (ends::time<>'00:00' OR ends::date<>starts::date+1 OR ends-starts>=interval '1 day')) THEN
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

ALTER FUNCTION dashboard_private.makeup_approval_lesson_plan_v1(public.makeup_requests,public.classes,jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION dashboard_private.makeup_approval_lesson_plan_v1(public.makeup_requests,public.classes,jsonb)
    FROM PUBLIC,anon,authenticated,service_role;

-- Allow the live makeup occupancy and post-save dated conflict warning readers
-- to emit weekly tombstones for an approved same-day cancel_makeup cancellation
-- row when every sibling row on that date is a generated makeup row owned by
-- the same approved cancel_makeup request. Ambiguous multi-lesson dates and
-- unverified/forged rows continue to fail closed.
DO $patch_same_day_readers$
DECLARE
    target record;
    p pg_catalog.pg_proc;
    before_metadata jsonb;
    body text;
    definition text;
    old_anchor text := $old$    and coalesce((date_counts->>(v->>'date'))::bigint,0)=1 then$old$;
    new_branch text := $new$    and (
      coalesce((date_counts->>(v->>'date'))::bigint,0)=1
      or (
        state='exception'
        and v->>'makeupRequestRole'='cancel'
        and coalesce(v->>'makeupRequestId','')~*'^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
        and exists (
          select 1 from public.makeup_requests m
          where m.id=case when coalesce(v->>'makeupRequestId','')~*'^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
                          then (v->>'makeupRequestId')::uuid end
            and m.class_id=c.id
            and m.request_kind='cancel_makeup'
            and m.status in('completed','makeup_pending')
            and m.cancel_date=dt
        )
        and not exists (
          select 1 from jsonb_array_elements(coalesce(c.schedule_plan->'sessions','[]')) other
          where other->>'date'=v->>'date'
            and coalesce(nullif(other->>'id',''),nullif(other->>'sessionKey',''))
                is distinct from coalesce(nullif(v->>'id',''),nullif(v->>'sessionKey',''))
            and not (
              jsonb_typeof(other)='object'
              and coalesce(nullif(other->>'scheduleState',''),nullif(other->>'state',''))='makeup'
              and other->>'makeupRequestId'=v->>'makeupRequestId'
              and other->>'originalDate'=v->>'date'
              and nullif(other->>'id','') is not null
              and other->>'id'=other->>'sessionKey'
              and left(other->>'id',length('makeup-request:'||(v->>'makeupRequestId')||':'))='makeup-request:'||(v->>'makeupRequestId')||':'
              and substr(other->>'id',length('makeup-request:'||(v->>'makeupRequestId')||':')+1)~'^[0-9]+$'
            )
        )
      )
    ) then$new$;
BEGIN
    FOR target IN SELECT * FROM (VALUES
        ('dashboard_private.read_makeup_operating_reference_v1(date,date)'::regprocedure,
         '4f7117d81c6ef857087f8eb44fa68e63'),
        ('dashboard_private.current_warning_reference_v1(date[])'::regprocedure,
         '598cb5a3a570964f001dbad692136f43')
    ) AS targets(fn_oid, expected_md5) LOOP
        SELECT * INTO p FROM pg_catalog.pg_proc WHERE oid = target.fn_oid;
        IF NOT FOUND OR md5(p.prosrc) IS DISTINCT FROM target.expected_md5 OR p.prosqlbody IS NOT NULL THEN
            RAISE EXCEPTION 'same_day_makeup_reader_source_drift' USING ERRCODE = '55000';
        END IF;
        before_metadata := to_jsonb(p) - 'prosrc';
        body := p.prosrc;
        IF length(body) - length(replace(body, old_anchor, '')) <> length(old_anchor) THEN
            RAISE EXCEPTION 'same_day_makeup_reader_anchor_drift' USING ERRCODE = '55000';
        END IF;
        body := replace(body, old_anchor, new_branch);
        definition := pg_get_functiondef(p.oid);
        IF length(definition) - length(replace(definition, p.prosrc, '')) <> length(p.prosrc) THEN
            RAISE EXCEPTION 'same_day_makeup_reader_definition_drift' USING ERRCODE = '55000';
        END IF;
        EXECUTE replace(definition, p.prosrc, body);
        SELECT q.* INTO p FROM pg_catalog.pg_proc q WHERE q.oid = p.oid;
        IF (to_jsonb(p) - 'prosrc') IS DISTINCT FROM before_metadata THEN
            RAISE EXCEPTION 'same_day_makeup_reader_metadata_changed' USING ERRCODE = '55000';
        END IF;
    END LOOP;
END $patch_same_day_readers$;

ALTER FUNCTION dashboard_private.read_makeup_operating_reference_v1(date,date) OWNER TO postgres;
REVOKE ALL ON FUNCTION dashboard_private.read_makeup_operating_reference_v1(date,date)
    FROM PUBLIC,anon,authenticated,service_role;
ALTER FUNCTION dashboard_private.current_warning_reference_v1(date[]) OWNER TO postgres;
REVOKE ALL ON FUNCTION dashboard_private.current_warning_reference_v1(date[])
    FROM PUBLIC,anon,authenticated,service_role;

commit;
