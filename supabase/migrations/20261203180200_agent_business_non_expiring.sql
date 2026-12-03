-- Business connection keys only. A deliberately supplied positive infinity is
-- the non-expiring value; NULL/omission is not one. Keep the table NOT NULL so
-- all existing active-count and credential checks retain their normal ordering.
-- No existing key, secret, scope, expiry, preview TTL or ACL is updated.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- Amend the individual, unique expressions of the active definitions. Do not
-- replace the v1 roster/list/auth branches, future scope grants or whole RPCs
-- with copies from historical migrations. CREATE OR REPLACE preserves grants.
do $migration$
declare
  target regprocedure;
  old_fragment text;
  new_fragment text;
  body text;
begin
  for target, old_fragment, new_fragment in
    select * from (values
      ('public.create_agent_credential_v2(text,text[],uuid[],timestamptz,boolean)'::regprocedure,
       $old$or p_expires_at is null or p_expires_at<=clock_timestamp() or p_expires_at>clock_timestamp()+interval '30 days'$old$,
       $new$or p_expires_at is null or p_expires_at<=clock_timestamp() or (p_expires_at<>'infinity'::timestamptz and p_expires_at>clock_timestamp()+interval '30 days')$new$),
      ('public.create_agent_credential_v2(text,text[],uuid[],timestamptz,boolean)'::regprocedure,
       $old$'expiresAt',row.expires_at$old$, $new$'expiresAt',nullif(row.expires_at,'infinity'::timestamptz)$new$),
      ('public.list_agent_credentials_v1(integer,integer)'::regprocedure,
       $old$'expiresAt',expires_at$old$, $new$'expiresAt',nullif(expires_at,'infinity'::timestamptz)$new$),
      ('public.agent_api_v1(text,text,jsonb)'::regprocedure,
       $old$'expiresAt',cred.expires_at$old$, $new$'expiresAt',nullif(cred.expires_at,'infinity'::timestamptz)$new$),
      ('public.agent_api_v2(text,text,jsonb)'::regprocedure,
       $old$'expiresAt',cred.expires_at$old$, $new$'expiresAt',nullif(cred.expires_at,'infinity'::timestamptz)$new$)
    ) as edits(signature, original, replacement)
  loop
    select prosrc into strict body from pg_catalog.pg_proc where oid=target;
    if cardinality(string_to_array(body,old_fragment)) is distinct from 2 then
      raise exception 'unexpected business expiry expression in %', target;
    end if;
    execute replace(pg_get_functiondef(target),body,replace(body,old_fragment,new_fragment));
  end loop;
end
$migration$;
commit;
