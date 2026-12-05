#!/usr/bin/env bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
c=tips-google-pgtap-$$
trap 'docker rm -f "$c" >/dev/null 2>&1 || true' EXIT
docker run --pull=never -d --network none --name "$c" -e POSTGRES_PASSWORD=local-fixture-only public.ecr.aws/supabase/postgres:17.6.1.159 >/dev/null
for _ in {1..25}; do docker exec "$c" pg_isready -q -h 127.0.0.1 -U postgres && break; sleep 1; done
docker run --pull=never --rm --network "container:$c" \
 -e API_EXTERNAL_URL=http://127.0.0.1:9999 -e GOTRUE_SITE_URL=http://127.0.0.1 \
 -e GOTRUE_JWT_SECRET=only-for-local-fixture-not-a-real-secret-0987654321 \
 -e GOTRUE_DB_DRIVER=postgres \
 -e GOTRUE_DB_DATABASE_URL=postgres://supabase_auth_admin:local-fixture-only@127.0.0.1:5432/postgres?sslmode=disable \
 public.ecr.aws/supabase/gotrue:v2.195.0 auth migrate >/dev/null 2>&1
docker exec -i "$c" psql -Xq -U supabase_admin -d postgres -v ON_ERROR_STOP=1 <<'SQL'
create extension if not exists pgtap with schema extensions;
create table public.profiles(id uuid primary key,email text,role text);
SQL
docker exec -i "$c" psql -Xq -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < supabase/pending-migrations/dashboard-google-staff-auth-hooks.sql
output="$({ echo 'set search_path=public,extensions;'; cat supabase/tests/dashboard_google_staff_auth_hooks_candidate_test.sql; } | docker exec -i "$c" psql -XqAt -U supabase_admin -d postgres -v ON_ERROR_STOP=1)"
printf '%s\n' "$output"
printf '%s\n' "$output" | awk '/^1\.\.20$/{p++} /^ok /{n++} /^not ok|^Bail out|# (SKIP|TODO)/{bad++} END{exit !(p==1 && n==20 && bad==0)}'
