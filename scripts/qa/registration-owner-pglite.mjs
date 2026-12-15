// Disposable PGlite only. No connection URL, persisted data directory or Supabase client.
// The empty provider objects stand in for platform prerequisites, not JWT verification.
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"

export const read = path => readFileSync(path, "utf8")
export const sha = text => createHash("sha256").update(text).digest("hex")
export const migration = "20261215020759_registration_list_owner_scope.sql"
export const forward = read("supabase/migrations/" + migration)
export const rollback = read("supabase/rollbacks/" + migration)
export const tests = read("supabase/tests/registration_list_owner_scope_test.sql")
const bootstrap = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create role supabase_auth_admin nologin;
create role supabase_admin nologin;
create role supabase_storage_admin nologin;
create role authenticator nologin;
set client_min_messages = warning;
create schema auth;
create schema storage;
create schema extensions;
create schema cron;
create schema vault;
create schema net;
create schema realtime;
create publication supabase_realtime;
create extension pgcrypto with schema extensions;
create extension pg_stat_statements with schema extensions;
create extension "uuid-ossp" with schema extensions;
create table cron.job(jobid bigint primary key,jobname text,schedule text,active boolean,command text,database text,username text);
create table vault.secrets(id uuid,name text);
create table vault.decrypted_secrets(id uuid,name text,decrypted_secret text);
create table auth.sessions(id uuid primary key,user_id uuid,not_after timestamptz);
create table auth.refresh_tokens(session_id uuid, revoked boolean);
create table auth.users (id uuid primary key,instance_id uuid,aud text,role text,email text,email_confirmed_at timestamptz,raw_app_meta_data jsonb,raw_user_meta_data jsonb,created_at timestamptz, updated_at timestamptz, deleted_at timestamptz,banned_until timestamptz, last_sign_in_at timestamptz, phone text, encrypted_password text, is_anonymous boolean default false);
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key,bucket_id text,name text,metadata jsonb,owner_id text);
create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claim',true),''),nullif(current_setting('request.jwt.claims',true),''))::jsonb$$;
create function auth.uid() returns uuid language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claim.sub',true),''),nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid$$;
create function auth.role() returns text language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claim.role',true),''),nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'role')::text$$;
alter function auth.uid() owner to supabase_auth_admin;
alter function auth.jwt() owner to supabase_auth_admin;
alter function auth.role() owner to supabase_auth_admin;
grant usage on schema auth,public,extensions to authenticated,service_role,anon;
alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
alter default privileges in schema public grant all on sequences to anon,authenticated,service_role;
alter default privileges in schema public grant execute on functions to anon,authenticated,service_role;
set search_path = extensions,public;
`

export async function openFixture(dist, tapFile) {
  const pkg = JSON.parse(read(resolve(dist, "../package.json")))
  assert.equal(pkg.name, "@electric-sql/pglite")
  assert.equal(pkg.version, "0.6.3")
  const load = name => import(pathToFileURL(resolve(dist, name + ".js")).href)
  const { PGlite } = await load("index")
  const extensions = {}
  for (const name of ["pgcrypto", "pg_stat_statements", "pg_trgm", "btree_gist", "auto_explain", "uuid_ossp"]) {
    extensions[name] = (await load("contrib/" + name))[name]
  }
  const tap = read(tapFile)
  assert.equal(sha(tap), "f565c106a1948da2048004034f0718579960e2a69f4a13828036f4b5115d4069")
  const manifest = JSON.parse(read("supabase/test-baselines/dashboard-free-tier-v1.manifest.json"))
  const baseline = read("supabase/test-baselines/dashboard-free-tier-v1.sql")
  assert.equal(sha(baseline), manifest.baselineSha256)
  const reviewed = manifest.orderedNewMigrations
  const end = reviewed.findIndex(f => f.fileName === migration)
  assert.ok(end > 0)
  assert.equal(sha(forward), reviewed[end].sha256)
  // Neither pg_cron nor pg_net runs in WASM. Skip only the exact read-only
  // extension preflight. Replay all DDL in order, including adjacent desk work.
  const preflight = "20261214041800_desk_handoff_retention_schedule.sql"
  assert.equal(reviewed.slice(0, end).find(f => f.fileName === preflight)?.sha256,
    "9003cadcc3077075cf5763e2b32743208cf9d66bac5fb8f091d8897dcaefb91f")
  const stripped = baseline.replace(/^create extension if not exists (pg_cron with schema pg_catalog|pg_net);\n/gm, "")
  assert.equal(baseline.length - stripped.length, 165)
  const db = await PGlite.create({ extensions })
  try {
    await db.exec(bootstrap)
    await db.exec(tap)
    await db.exec("set search_path=public,extensions; set check_function_bodies=off")
    await db.exec(stripped)
    for (const path of [
      "scripts/fixtures/dashboard-free-tier-isolated-schema-repair.sql",
      "scripts/fixtures/dashboard-free-tier-migration-prerequisites.sql",
      "scripts/fixtures/dashboard-free-tier-notification-settings-prerequisites.sql",
      "supabase/migrations/20260803142000_notification_word_retest_content_payload.sql",
      "supabase/migrations/20260803144000_notification_transfer_content_payload.sql",
      "supabase/migrations/20260803145000_notification_withdrawal_content_payload.sql",
    ]) await db.exec(read(path))
    await db.exec("set check_function_bodies=on; set search_path=public,extensions")
    for (const file of reviewed.slice(0, end)) {
      const sql = read("supabase/migrations/" + file.fileName)
      assert.equal(sha(sql), file.sha256)
      if (file.fileName === preflight) continue
      await db.exec(sql)
    }
    await db.exec("set search_path=public,extensions; set check_function_bodies=on; set client_min_messages=warning")
    const empty = await db.query(`select not exists(select from public.ops_tasks)
      and not exists(select from public.ops_registration_subject_tracks)
      and not exists(select from auth.users) and not exists(select from public.profiles)
      and not exists(select from public.students) as empty`)
    assert.equal(empty.rows[0].empty, true)
    return db
  } catch (error) {
    await db.close()
    throw error
  }
}

// Exercise the exact files on the disposable DB. Hash catalog metadata without
// exporting function bodies, ACL entries or row data.
export async function verifyRecovery(db) {
  const targets = [
    "public.list_ops_task_numbered_page_v2(text,jsonb,integer,integer)",
    "dashboard_private.list_ops_task_numbered_page_v2_common_impl_v1(text,jsonb,integer,integer)",
    "dashboard_private.teacher_operational_numbered_v2(text,text,jsonb,integer,integer)",
    "dashboard_private.ops_registration_task_stats_v2(jsonb)",
  ]
  const helper = "dashboard_private.registration_list_scope_v2(jsonb,integer,integer,boolean)"
  async function fingerprint() {
    const rows = await db.query(`select p.oid::regprocedure::text as signature, p.proowner, p.proacl::text,
      p.prosecdef, p.proconfig, encode(sha256(convert_to(pg_get_functiondef(p.oid),'UTF8')),'hex') as definition
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where p.prokind='f' and n.nspname in ('public','dashboard_private') order by 1`)
    const policies = await db.query(`select * from pg_policies where schemaname in ('public','dashboard_private')
      order by schemaname,tablename,policyname`)
    const relations = await db.query(`select c.oid::regclass::text,c.relowner,c.relacl::text,c.relrowsecurity,c.relforcerowsecurity
      from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname in ('public','dashboard_private') order by 1`)
    return { definitions: sha(JSON.stringify(rows.rows)), permissions: sha(JSON.stringify([policies.rows, relations.rows])) }
  }
  let refused = 0
  async function rejectDrift(sql, signature, acl = false) {
    const original = (await db.query("select pg_get_functiondef($1::regprocedure) as body", [signature])).rows[0].body
    if (acl) await db.exec("revoke execute on function " + signature + " from authenticated")
    else await db.exec(original.replace("AS $function$", "AS $function$\n-- synthetic drift"))
    const changed = await fingerprint()
    await assert.rejects(() => db.exec(sql), {
      code: "55000", message: signature === helper ? "registration_list_scope_helper_drift" : "registration_list_scope_source_drift",
    })
    await db.exec("rollback")
    assert.deepEqual(await fingerprint(), changed)
    if (acl) await db.exec("grant execute on function " + signature + " to authenticated")
    else await db.exec(original)
    refused++
  }
  const before = await fingerprint()
  for (const target of targets) await rejectDrift(forward, target)
  await rejectDrift(forward, targets[0], true)
  assert.deepEqual(await fingerprint(), before)
  await db.exec(forward)
  const installed = await fingerprint()
  assert.notEqual(installed.definitions, before.definitions)
  assert.equal(installed.permissions, before.permissions)
  for (const target of [...targets, helper]) await rejectDrift(rollback, target)
  await rejectDrift(rollback, helper, true)
  assert.deepEqual(await fingerprint(), installed)
  await db.exec(rollback)
  assert.deepEqual(await fingerprint(), before)
  return { refused, sqlstate: "55000", reversed: true }
}
