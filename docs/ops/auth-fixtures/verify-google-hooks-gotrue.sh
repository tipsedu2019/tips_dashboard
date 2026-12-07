#!/usr/bin/env bash
# Local synthetic only. No environment credentials, live endpoints or host ports.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
db="tips-google-db-$$"; auth="tips-google-gotrue-$$"; net="tips-google-internal-$$"
trap 'code=$?; if [ "$code" -ne 0 ]; then docker logs --tail 8 "$auth" 2>&1 | grep -E "error|fatal" >&2 || true; fi; docker rm -f "$auth" "$db" >/dev/null 2>&1 || true; docker network rm "$net" >/dev/null 2>&1 || true' EXIT
docker network create --internal "$net" >/dev/null
pw="local-fixture-pass-only"
docker run --pull=never -d --name "$db" --network "$net" -e POSTGRES_PASSWORD="$pw" postgres:17-alpine >/dev/null
for _ in {1..20}; do docker exec "$db" pg_isready -U postgres >/dev/null 2>&1 && break; sleep 1; done
docker exec -i "$db" psql -q -U postgres -v ON_ERROR_STOP=1 <<'SQL'
create role anon;
create role authenticated;
create role service_role;
create role supabase_auth_admin;
create schema auth;
alter role postgres set search_path to auth,public;
create table public.profiles(id uuid primary key,email text,role text);
SQL
docker run --pull=never -d --name "$auth" --network "$net" \
 -e GOTRUE_DB_DRIVER=postgres -e "GOTRUE_DB_DATABASE_URL=postgres://postgres:$pw@$db:5432/postgres?sslmode=disable" \
 -e GOTRUE_DB_NAMESPACE=auth -e GOTRUE_API_HOST=0.0.0.0 -e GOTRUE_API_PORT=9999 \
 -e API_EXTERNAL_URL=http://fixture.invalid:9999 -e GOTRUE_SITE_URL=http://fixture.invalid:9999 \
 -e GOTRUE_JWT_SECRET=only-for-local-fixture-not-a-real-secret-0987654321 \
 -e GOTRUE_EXTERNAL_EMAIL_ENABLED=true -e GOTRUE_MAILER_AUTOCONFIRM=true \
 -e GOTRUE_HOOK_BEFORE_USER_CREATED_ENABLED=true \
 -e GOTRUE_HOOK_BEFORE_USER_CREATED_URI=pg-functions://postgres/public/dashboard_reject_new_google_user_v1 \
 -e GOTRUE_HOOK_CUSTOM_ACCESS_TOKEN_ENABLED=true \
 -e GOTRUE_HOOK_CUSTOM_ACCESS_TOKEN_URI=pg-functions://postgres/public/dashboard_google_staff_token_v1 \
 public.ecr.aws/supabase/gotrue:v2.195.0 >/dev/null
for _ in {1..30}; do docker exec "$db" wget -q -O /dev/null "http://$auth:9999/health" >/dev/null 2>&1 && break; sleep 1; done
# GoTrue's startup owns the auth schema migrations; install candidate only after
# startup so its trigger is applied to the actual GoTrue auth.identities table.
docker exec -i "$db" psql -q -U postgres -v ON_ERROR_STOP=1 < supabase/pending-migrations/dashboard-google-staff-auth-hooks.sql
base="http://$auth:9999"
post(){ docker exec "$db" wget -qO- --header='Content-Type: application/json' --post-data="$1" "$base/$2"; }
pair='{"email":"isolated-fixture@gmail.com","password":"SyntheticPass-Only-01234"}'
signup="$(post "$pair" signup)"
[[ "$signup" == *'"access_token":'* ]] || exit 2
signed="$(post "$pair" 'token?grant_type=password')"
[[ "$signed" == *'"access_token":'* ]] || exit 3
refresh="$(printf '%s' "$signed" | python3 -c 'import sys,json; print(json.dumps({"refresh_token":json.load(sys.stdin)["refresh_token"]}))')"
renewed="$(post "$refresh" 'token?grant_type=refresh_token')"
[[ "$renewed" == *'"access_token":'* ]] || exit 4
echo ISOLATED_GOTRUE_PASSWORD_AND_REFRESH_PASSED

docker exec -i "$db" psql -q -U postgres -v ON_ERROR_STOP=1 <<'SQL'
begin;
do $$
declare fixture_id uuid; prior_password text;
begin
 select id, encrypted_password into strict fixture_id, prior_password
 from auth.users where email='isolated-fixture@gmail.com';
 if coalesce(prior_password,'')='' then raise exception 'fixture password missing'; end if;
 insert into public.profiles values(fixture_id,'isolated-fixture@gmail.com','teacher');
 update auth.users set email_confirmed_at=null where id=fixture_id;
 begin
   insert into auth.identities(user_id,provider,provider_id,identity_data)
      values(fixture_id,'google','isolated-subject','{"email":"isolated-fixture@gmail.com","email_verified":true}');
   raise exception 'unconfirmed Google link accepted';
 exception when insufficient_privilege then
   if sqlerrm <> 'dashboard_google_link_not_eligible' then raise; end if;
 end;
 if not exists(select 1 from auth.users where id=fixture_id and encrypted_password=prior_password and email_confirmed_at is null)
    or not exists(select 1 from auth.identities where user_id=fixture_id and provider='email')
    or exists(select 1 from auth.identities where user_id=fixture_id and provider='google')
 then raise exception 'failed link did not preserve original account'; end if;
 update auth.users set email_confirmed_at=now() where id=fixture_id;
 insert into auth.identities(user_id,provider,provider_id,identity_data)
    values(fixture_id,'google','isolated-subject','{"email":"isolated-fixture@gmail.com","email_verified":true}');
 if not exists(select 1 from auth.identities where user_id=fixture_id and provider='google')
 then raise exception 'confirmed fixture did not link'; end if;
end $$;
rollback;
SQL
echo ISOLATED_GOTRUE_SCHEMA_PRELINK_GUARD_PASSED
