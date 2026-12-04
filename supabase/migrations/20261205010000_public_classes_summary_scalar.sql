-- One bounded public class projection for the Dashboard server. Never returns roster IDs.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';
CREATE OR REPLACE FUNCTION public.read_public_classes_summary_v1()
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = ''
SET statement_timeout = '6s'
AS $function$
WITH candidates AS MATERIALIZED (
  SELECT id, name, subject, grade, teacher, room, schedule, status, public_memo, fee, capacity,
    start_date, end_date, student_ids, waitlist_ids
  FROM public.classes
  WHERE status IS NULL OR status::text NOT IN ('종강', '개강 준비', '개강 준비 중', '개강 예정')
  ORDER BY id LIMIT 2001
), measured AS (
  SELECT CASE WHEN (SELECT pg_catalog.count(*) FROM candidates) > 2000 THEN NULL
    ELSE COALESCE((
      SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', c.id::text,
        'name', c.name, 'subject', c.subject, 'grade', c.grade, 'teacher', c.teacher, 'room', c.room,
        'schedule', c.schedule, 'status', c.status, 'public_memo', c.public_memo, 'fee', c.fee,
        'capacity', c.capacity, 'start_date', c.start_date, 'end_date', c.end_date,
        'enrolledCount', CASE WHEN pg_catalog.jsonb_typeof(c.student_ids) = 'array' THEN
          pg_catalog.jsonb_array_length(pg_catalog.jsonb_path_query_array(c.student_ids, 'strict $[*] ? (@.type() == "string")')) ELSE 0 END,
        'waitlistCount', CASE WHEN pg_catalog.jsonb_typeof(c.waitlist_ids) = 'array' THEN
          pg_catalog.jsonb_array_length(pg_catalog.jsonb_path_query_array(c.waitlist_ids, 'strict $[*] ? (@.type() == "string")')) ELSE 0 END
      ) ORDER BY c.id) FROM candidates AS c
    ), '[]'::jsonb)
  END AS payload
)
SELECT CASE WHEN payload IS NULL OR pg_catalog.octet_length(payload::text) > 1000000
  THEN NULL ELSE payload END FROM measured;
$function$;
REVOKE ALL ON FUNCTION public.read_public_classes_summary_v1() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.read_public_classes_summary_v1() TO service_role;
commit;
