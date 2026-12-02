-- The preceding migration enforces this CHECK for new writes. Finish validating
-- in a separate transaction after its access-exclusive catalog lock is released.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='8s';
SET LOCAL search_path='';
-- Keep the reviewed constraint stable between identification and validation.
-- VALIDATE itself acquires this lock mode and concurrent row writes can run.
LOCK TABLE dashboard_private.class_lesson_input_scopes IN SHARE UPDATE EXCLUSIVE MODE;
DO $reviewed_check$
BEGIN
    IF NOT EXISTS (
        SELECT FROM pg_catalog.pg_constraint c
        WHERE c.conrelid='dashboard_private.class_lesson_input_scopes'::regclass
          AND c.conname='class_lesson_input_actor_binding' AND c.contype='c'
          AND c.conislocal AND c.coninhcount=0 AND c.conparentid=0
          AND encode(sha256(convert_to(pg_get_expr(c.conbin,c.conrelid),'UTF8')),'hex')=
              'f2bd4b64c6cf0e016b82b37e0cde39e960febcd075d2182effdded924e180aa4'
    ) THEN
        RAISE EXCEPTION 'makeup_approval_scope_check_changed' USING ERRCODE='55000';
    END IF;
END $reviewed_check$;
ALTER TABLE dashboard_private.class_lesson_input_scopes
    VALIDATE CONSTRAINT class_lesson_input_actor_binding;
COMMIT;
