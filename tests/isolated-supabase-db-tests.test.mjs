import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { watch } from "node:fs";
import { lstat, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const captureUrl = new URL("../scripts/capture-dashboard-free-tier-catalog.mjs", import.meta.url);
const runnerUrl = new URL("../scripts/run-isolated-supabase-db-tests.mjs", import.meta.url);
const docker = "docker";
const postgres17Image = "public.ecr.aws/supabase/postgres:17.6.1.159";
const postgresFixtureOwnerLabel = "tips.isolated-db-test-fixture-owner";

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
  return JSON.stringify(value === undefined ? null : value);
}

function captureScopeFixture(functions = ["public.get_dashboard_summary_sources_v1()"]) {
  return {
    version: 1, schemas: ["public"], relations: ["public.classes"], types: ["public.class_status"], sequences: ["public.classes_id_seq"],
    collations: [], functions, roles: ["anon"], triggerTables: ["public.classes"],
    requiredKinds: ["role", "schema", "type", "sequence", "table", "default", "constraint", "index", "function", "rls", "policy", "grant", "trigger"], forbiddenTerms: ["vault", "cron", "webhook", "secret", "token"],
  };
}

function cleanupOwnedPostgres17Fixture(invoke, name, ownerNonce) {
  const inspected = invoke([
    "container", "inspect", "--format", `{{ index .Config.Labels "${postgresFixtureOwnerLabel}" }}`, name,
  ]);
  if (inspected.status === 1 && [
    `Error: No such container: ${name}`,
    `Error: No such object: ${name}`,
  ].includes(inspected.stderr.trim())) return;
  assert.equal(inspected.status, 0, inspected.stderr || inspected.error?.message);
  assert.equal(inspected.stdout.trim(), ownerNonce, "refusing to remove a container without the exact fixture owner label");
  const removed = invoke(["rm", "--force", name]);
  assert.equal(removed.status, 0, removed.stderr);
}

async function withPostgres17(t, run) {
  const ownerNonce = randomBytes(12).toString("hex");
  const name = `tips-task1-postgres17-${process.pid}-${ownerNonce}`;
  const invoke = (args, options = {}) => spawnSync(docker, args, {
    encoding: "utf8", timeout: 60_000, ...options,
    env: { PATH: process.env.PATH, LANG: "C", LC_ALL: "C" },
  });
  t.after(() => cleanupOwnedPostgres17Fixture(invoke, name, ownerNonce));
  const started = invoke(["run", "--pull=never", "--rm", "--detach", "--network", "none", "--name", name,
    "--label", `${postgresFixtureOwnerLabel}=${ownerNonce}`, "--env", "POSTGRES_PASSWORD=task-local-only", postgres17Image]);
  assert.equal(started.status, 0, started.stderr);
  let consecutiveReadyChecks = 0;
  for (let attempt = 0; attempt < 80; attempt += 1) {
    const pid1 = invoke(["exec", name, "sh", "-c", "tr '\\000' ' ' < /proc/1/cmdline"]);
    const pid1Executable = pid1.stdout.trim().split(/\s+/u, 1)[0] ?? "";
    const isFinalPostgresProcess = pid1Executable.split("/").at(-1) === "postgres";
    const result = isFinalPostgresProcess
      ? invoke(["exec", name, "psql", "--quiet", "--tuples-only", "--no-align", "--username", "supabase_admin", "--dbname", "postgres", "--command", "select 1"])
      : null;
    consecutiveReadyChecks = result?.status === 0 ? consecutiveReadyChecks + 1 : 0;
    if (consecutiveReadyChecks === 3) break;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert.equal(consecutiveReadyChecks, 3, "isolated PostgreSQL 17 did not become stably ready");
  const psql = (sql) => invoke(["exec", "--interactive", name, "psql", "--quiet", "--tuples-only", "--no-align", "--set", "ON_ERROR_STOP=1", "--username", "supabase_admin", "--dbname", "postgres"], { input: sql });
  const setup = psql(`
    create schema if not exists supabase_migrations;
    create table if not exists supabase_migrations.schema_migrations(version text primary key, statements text[], name text);
    create schema if not exists extensions;
    create extension if not exists pgcrypto with schema extensions;
    create schema if not exists dashboard_private;
    create or replace function dashboard_private.continuous_class_schedule_hash_v1(value jsonb)
    returns text language sql immutable as $$ select repeat('0', 64) $$;
    create or replace function public.get_dashboard_conflict_sources_v1(p_date_from date, p_date_to date)
    returns void language plpgsql as $$ begin end $$;
    do $$ begin create role anon; exception when duplicate_object then null; end $$;
    create extension if not exists pgtap;
    do $$ begin create role catalog_reader nologin; exception when duplicate_object then null; end $$;
    grant usage on schema supabase_migrations to catalog_reader;
    grant select on supabase_migrations.schema_migrations to catalog_reader;
    revoke all on function dashboard_private.continuous_class_schedule_hash_v1(jsonb) from public, catalog_reader;
  `);
  assert.equal(setup.status, 0, setup.stderr);
  return run({ psql });
}

test("owned isolated PostgreSQL fixture cleanup rejects uncertain ownership and removal failures", () => {
  const name = "tips-task1-postgres17-owned-fixture";
  const owner = "synthetic-owner-nonce";
  const calls = [];
  cleanupOwnedPostgres17Fixture((args) => {
    calls.push(args);
    return args[0] === "container"
      ? { status: 0, stdout: `${owner}\n`, stderr: "" }
      : { status: 0, stdout: name, stderr: "" };
  }, name, owner);
  assert.deepEqual(calls, [
    ["container", "inspect", "--format", `{{ index .Config.Labels "${postgresFixtureOwnerLabel}" }}`, name],
    ["rm", "--force", name],
  ]);
  for (const stderr of [`Error: No such container: ${name}`, `Error: No such object: ${name}`]) {
    let count = 0;
    cleanupOwnedPostgres17Fixture(() => {
      count += 1;
      return { status: 1, stdout: "", stderr };
    }, name, owner);
    assert.equal(count, 1);
  }
  for (const inspection of [
    { status: 0, stdout: "different-owner", stderr: "" },
    { status: 0, stdout: "<no value>", stderr: "" },
    { status: 1, stdout: "", stderr: "daemon unavailable" },
    { status: 1, stdout: "", stderr: `Error: No such container: ${name}-other` },
    { status: null, stdout: "", stderr: "", error: new Error("client timeout") },
  ]) {
    const attempted = [];
    assert.throws(() => cleanupOwnedPostgres17Fixture((args) => {
      attempted.push(args);
      return inspection;
    }, name, owner), assert.AssertionError);
    assert.equal(attempted.length, 1);
    assert.equal(attempted[0][0], "container");
  }
  const failedRemoval = [];
  assert.throws(() => cleanupOwnedPostgres17Fixture((args) => {
    failedRemoval.push(args);
    return args[0] === "container"
      ? { status: 0, stdout: `${owner}\n`, stderr: "" }
      : { status: 1, stdout: "", stderr: "owned container removal failed" };
  }, name, owner), assert.AssertionError);
  assert.equal(failedRemoval.length, 2);
  assert.deepEqual(failedRemoval[1], ["rm", "--force", name]);
});

async function makeRepo(t) {
  const root = await mkdtemp(join(tmpdir(), "tips-dashboard-baseline-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const path of [
    "scripts/fixtures/dashboard-free-tier-baseline-scope.json",
    "scripts/fixtures/dashboard-free-tier-isolated-schema-repair.sql",
    "scripts/fixtures/dashboard-free-tier-migration-prerequisites.sql",
    "scripts/fixtures/dashboard-free-tier-notification-settings-prerequisites.sql",
    "supabase/migrations/20260803142000_notification_word_retest_content_payload.sql",
    "supabase/migrations/20260803144000_notification_transfer_content_payload.sql",
    "supabase/migrations/20260803145000_notification_withdrawal_content_payload.sql",
    "scripts/fixtures/supabase-management-read-only-query-contract.json",
    "supabase/test-baselines/dashboard-free-tier-v1.manifest.json",
    "supabase/test-baselines/dashboard-free-tier-v1.sql",
    "supabase/test-baselines/dashboard-free-tier-origin-main-catalog.json",
    "supabase/tests/dashboard_free_tier_catalog_parity_test.sql",
    "supabase/tests/dashboard_free_tier_baseline_smoke_test.sql",
    "supabase/tests/active_registration_workflow_postdeploy_readonly.sql",
  ]) {
    const source = await readFile(new URL(`../${path}`, import.meta.url));
    const target = join(root, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, source);
  }
  return root;
}

async function makeRunnerTempDirectory(t) {
  const directory = await mkdtemp(join(tmpdir(), "tips-isolated-runner-temp-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

// Existing process fixtures model Supabase/probe commands. Docker networking is
// independently modelled here; dedicated cases below reject unsafe boundaries.
async function isolatedNetworkFixture(invocation) {
  const config = await readFile(join(invocation.cwd, "supabase/config.toml"), "utf8");
  const projectId = config.match(/^project_id = "([a-z0-9_]+)"/mu)[1];
  const dbPort = config.match(/\[db\]\nport = (\d+)/u)[1];
  const networkName = `${projectId}_internal`;
  const networkId = "a".repeat(64);
  let stdout = "";
  if (invocation.args[0] === "network" && invocation.args[1] === "create") stdout = `${networkId}\n`;
  if (invocation.args[0] === "network" && invocation.args[1] === "inspect") stdout = JSON.stringify([{
    Id: networkId, Name: networkName, Internal: true, Driver: "bridge", EnableIPv6: false,
    Options: { "com.docker.network.bridge.host_binding_ipv4": "127.0.0.1" }, Labels: { "tips.isolated-db-qa": projectId },
  }]);
  if (invocation.args[0] === "inspect") stdout = JSON.stringify([{
    Name: `/supabase_db_${projectId}`, State: { Running: true }, HostConfig: { NetworkMode: networkId,
      PortBindings: { "5432/tcp": [{ HostIp: "", HostPort: dbPort }] } },
    NetworkSettings: { Networks: { [networkName]: { NetworkID: networkId } },
      Ports: { "5432/tcp": [{ HostIp: "127.0.0.1", HostPort: dbPort }] } },
  }]);
  if (invocation.args[0] === "exec") stdout = "Iface\tDestination\tGateway\tFlags\tRefCnt\tUse\tMetric\tMask\tMTU\tWindow\tIRTT\neth0\t000011AC\t00000000\t0001\t0\t0\t0\t0000FFFF\t0\t0\t0\n";
  return { code: 0, stdout, stderr: "" };
}

async function writeCaptureScope(root) {
  await writeFile(join(root, "scripts/fixtures/dashboard-free-tier-baseline-scope.json"), JSON.stringify(captureScopeFixture()));
}

async function activateCanonicalBaseline(root) {
  const base = join(root, "supabase/test-baselines");
  const [manifestSource, baseline, catalog, parity] = await Promise.all([
    readFile(join(base, "dashboard-free-tier-v1.manifest.json"), "utf8"),
    readFile(join(base, "dashboard-free-tier-v1.sql"), "utf8"),
    readFile(join(base, "dashboard-free-tier-origin-main-catalog.json"), "utf8"),
    readFile(join(root, "supabase/tests/dashboard_free_tier_catalog_parity_test.sql"), "utf8"),
  ]);
  const captureId = createHash("sha256").update(canonical({ baseline, catalog, manifest: JSON.parse(manifestSource), parity })).digest("hex").slice(0, 16);
  const capture = join(base, "dashboard-free-tier-v1-captures", captureId);
  await mkdir(capture, { recursive: true });
  for (const [contents, target] of [
    [manifestSource, join(capture, "manifest.json")],
    [baseline, join(capture, "baseline.sql")],
    [catalog, join(capture, "catalog.json")],
    [parity, join(capture, "parity.sql")],
  ]) await writeFile(target, contents);
  await writeFile(join(base, "dashboard-free-tier-v1.active.json"), JSON.stringify({ captureSetVersion: 1, captureId, artifactPaths: { catalog: "supabase/test-baselines/dashboard-free-tier-origin-main-catalog.json", baseline: "supabase/test-baselines/dashboard-free-tier-v1.sql", parityTest: "supabase/tests/dashboard_free_tier_catalog_parity_test.sql" } }));
}

function runGit(root, args) {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

async function createFinalManifestHistory(t) {
  const root = await mkdtemp(join(tmpdir(), "tips-final-manifest-history-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const manifestPath = join(root, "supabase/test-baselines/dashboard-free-tier-v1.manifest.json");
  const migrationsPath = join(root, "supabase/migrations");
  await mkdir(dirname(manifestPath), { recursive: true });
  await mkdir(migrationsPath, { recursive: true });
  const migrationSources = new Map([
    ["20260814000000_alpha.sql", "select 1;\n"],
    ["20260814000200_beta.sql", "select 2;\n"],
  ]);
  const manifest = {
    baselineVersion: "dashboard-free-tier-v1",
    originMainSha: "a".repeat(40),
    baselineSha256: "b".repeat(64),
    catalogSha256: "c".repeat(64),
    requiredObjectSignatures: [],
    orderedNewMigrations: [...migrationSources].map(([fileName, source]) => ({
      fileName,
      status: "final",
      sha256: createHash("sha256").update(source).digest("hex"),
    })),
  };
  const writeManifest = () => writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  for (const [fileName, source] of migrationSources) {
    await writeFile(join(migrationsPath, fileName), source);
  }
  await writeManifest();
  runGit(root, ["init", "--quiet"]);
  runGit(root, ["add", "."]);
  runGit(root, ["-c", "user.name=Codex Test", "-c", "user.email=codex@example.invalid", "commit", "--quiet", "-m", "base"]);
  const baseSha = runGit(root, ["rev-parse", "HEAD"]);
  const commitHead = () => {
    runGit(root, ["add", "--all"]);
    runGit(root, ["-c", "user.name=Codex Test", "-c", "user.email=codex@example.invalid", "commit", "--quiet", "-m", "head"]);
    return runGit(root, ["rev-parse", "HEAD"]);
  };
  return { root, manifest, manifestPath, migrationsPath, writeManifest, baseSha, commitHead };
}

const reviewedManifestBootstrapBaseSha = "c7ea76b3dcd94101503305feadc95ce591f68050";
const reviewedManifestBootstrapHeadSha = "dd7a61557efab0f623e99385630e3f66282e3f18";
const reviewedManifestRepairHeadSha = "7865388b134af488bb7be3944e49eceb25e1d649";
const reviewedManifestPath = "supabase/test-baselines/dashboard-free-tier-v1.manifest.json";

function readGitFile(root, revision, path) {
  const result = spawnSync("git", ["show", `${revision}:${path}`], { cwd: root, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

async function createReviewedManifestBootstrapFixture({
  root = fileURLToPath(new URL("..", runnerUrl)),
} = {}) {
  const baseManifestSource = readGitFile(root, reviewedManifestBootstrapBaseSha, reviewedManifestPath);
  const headManifestSource = readGitFile(root, reviewedManifestBootstrapHeadSha, reviewedManifestPath);
  const baseManifest = JSON.parse(baseManifestSource);
  const headManifest = JSON.parse(headManifestSource);
  const revisionFiles = new Map([
    [`${reviewedManifestBootstrapBaseSha}:${reviewedManifestPath}`, baseManifestSource],
    [`${reviewedManifestBootstrapHeadSha}:${reviewedManifestPath}`, headManifestSource],
  ]);
  for (const entry of baseManifest.orderedNewMigrations) {
    const path = `supabase/migrations/${entry.fileName}`;
    revisionFiles.set(`${reviewedManifestBootstrapBaseSha}:${path}`, readGitFile(root, reviewedManifestBootstrapBaseSha, path));
  }
  for (const entry of headManifest.orderedNewMigrations) {
    const path = `supabase/migrations/${entry.fileName}`;
    revisionFiles.set(`${reviewedManifestBootstrapHeadSha}:${path}`, readGitFile(root, reviewedManifestBootstrapHeadSha, path));
  }
  const executeGit = async ({ args }) => {
    if (args[0] === "merge-base") {
      return { code: 0, stdout: `${reviewedManifestBootstrapBaseSha}\n`, stderr: "" };
    }
    const source = revisionFiles.get(args[1]);
    return source === undefined
      ? { code: 128, stdout: "", stderr: "fixture revision path missing" }
      : { code: 0, stdout: source, stderr: "" };
  };
  return { root, baseManifest, headManifest, revisionFiles, executeGit };
}

async function createReviewedManifestRepairFixture({
  root = fileURLToPath(new URL("..", runnerUrl)),
} = {}) {
  const bootstrap = await createReviewedManifestBootstrapFixture({ root });
  const headManifestSource = readGitFile(root, reviewedManifestRepairHeadSha, reviewedManifestPath);
  const headManifest = JSON.parse(headManifestSource);
  const pointerPath = "supabase/test-baselines/dashboard-free-tier-v1.active.json";
  const pointerSource = readGitFile(root, reviewedManifestRepairHeadSha, pointerPath);
  const pointer = JSON.parse(pointerSource);
  const revisionFiles = new Map([...bootstrap.revisionFiles].filter(([key]) => key.startsWith(`${reviewedManifestBootstrapBaseSha}:`)));
  revisionFiles.set(`${reviewedManifestRepairHeadSha}:${reviewedManifestPath}`, headManifestSource);
  revisionFiles.set(`${reviewedManifestRepairHeadSha}:${pointerPath}`, pointerSource);
  for (const entry of headManifest.orderedNewMigrations) {
    const path = `supabase/migrations/${entry.fileName}`;
    revisionFiles.set(`${reviewedManifestRepairHeadSha}:${path}`, readGitFile(root, reviewedManifestRepairHeadSha, path));
  }
  for (const fileName of ["manifest.json", "baseline.sql", "catalog.json", "parity.sql"]) {
    const path = `supabase/test-baselines/dashboard-free-tier-v1-captures/${pointer.captureId}/${fileName}`;
    revisionFiles.set(`${reviewedManifestRepairHeadSha}:${path}`, readGitFile(root, reviewedManifestRepairHeadSha, path));
  }
  for (const path of [
    "supabase/test-baselines/dashboard-free-tier-v1.sql",
    "supabase/test-baselines/dashboard-free-tier-origin-main-catalog.json",
    "supabase/tests/dashboard_free_tier_catalog_parity_test.sql",
  ]) revisionFiles.set(`${reviewedManifestRepairHeadSha}:${path}`, readGitFile(root, reviewedManifestRepairHeadSha, path));
  const executeGit = async ({ args }) => {
    if (args[0] === "merge-base") return { code: 0, stdout: `${reviewedManifestBootstrapBaseSha}\n`, stderr: "" };
    const source = revisionFiles.get(args[1]);
    return source === undefined
      ? { code: 128, stdout: "", stderr: "fixture revision path missing" }
      : { code: 0, stdout: source, stderr: "" };
  };
  return { root, headManifest, pointer, revisionFiles, executeGit };
}

async function createReviewedManifestRepairExtensionFixture({
  root = fileURLToPath(new URL("..", runnerUrl)),
} = {}) {
  const repair = await createReviewedManifestRepairFixture({ root });
  const headSha = "9".repeat(40);
  const headManifest = JSON.parse(JSON.stringify(repair.headManifest));
  const fileName = "20260824000000_future_append.sql";
  const source = "select 1;\n";
  headManifest.orderedNewMigrations.push({
    fileName,
    status: "final",
    sha256: createHash("sha256").update(source).digest("hex"),
  });
  const revisionFiles = new Map(repair.revisionFiles);
  for (const [key, value] of repair.revisionFiles) {
    const prefix = `${reviewedManifestRepairHeadSha}:`;
    if (key.startsWith(prefix)) revisionFiles.set(`${headSha}:${key.slice(prefix.length)}`, value);
  }
  revisionFiles.set(`${headSha}:${reviewedManifestPath}`, `${JSON.stringify(headManifest, null, 2)}\n`);
  revisionFiles.set(`${headSha}:supabase/migrations/${fileName}`, source);
  const executeGit = async ({ args }) => {
    if (args[0] === "merge-base") return { code: 0, stdout: `${reviewedManifestBootstrapBaseSha}\n`, stderr: "" };
    const value = revisionFiles.get(args[1]);
    return value === undefined
      ? { code: 128, stdout: "", stderr: "fixture revision path missing" }
      : { code: 0, stdout: value, stderr: "" };
  };
  return { root, headSha, headManifest, fileName, source, revisionFiles, executeGit };
}

async function configureEmptyReviewedRunnerRepo(root) {
  const baselinePath = join(root, "supabase/test-baselines/dashboard-free-tier-v1.sql");
  const catalogPath = join(root, "supabase/test-baselines/dashboard-free-tier-origin-main-catalog.json");
  const manifestPath = join(root, "supabase/test-baselines/dashboard-free-tier-v1.manifest.json");
  const baseline = await readFile(baselinePath);
  const originMainSha = "fad56ae59f6b5ec6999e3232bbe68e4c1d26b101";
  const catalog = JSON.stringify({ captureStatus: "reviewed", originMainSha, serverMajor: 17, migrationLedger: [], catalog: [] });
  await writeFile(catalogPath, catalog);
  await mkdir(join(root, "supabase/migrations"), { recursive: true });
  await writeFile(manifestPath, JSON.stringify({
    baselineVersion: "dashboard-free-tier-v1",
    originMainSha,
    baselineSha256: createHash("sha256").update(baseline).digest("hex"),
    catalogSha256: createHash("sha256").update(catalog).digest("hex"),
    requiredObjectSignatures: [],
    orderedNewMigrations: [],
  }));
  await activateCanonicalBaseline(root);
}

test("catalog capture refuses unapproved or incomplete production reads before HTTP", async () => {
  const { captureDashboardFreeTierCatalog } = await import(captureUrl.href);
  let calls = 0;
  await assert.rejects(
    captureDashboardFreeTierCatalog({
      argv: ["--mode", "execute"],
      fetch: async () => { calls += 1; },
      env: {},
    }),
    /dashboard_free_tier_catalog_approval_required/,
  );
  assert.equal(calls, 0);
});

test("catalog capture refuses a token or project ref passed through argv", async () => {
  const { captureDashboardFreeTierCatalog } = await import(captureUrl.href);
  const originMainSha = "a".repeat(40);
  const env = {
    SUPABASE_DATABASE_READ_TOKEN: "sbp_only-read-secret",
    SUPABASE_PROJECT_REF: "abcdefghijklmnopqrst",
    TASK_ORIGIN_MAIN_SHA: originMainSha,
  };
  await assert.rejects(
    captureDashboardFreeTierCatalog({
      argv: ["--mode", "execute", "--authorized", "--request-id", "4f77e691-9f40-49aa-9bc4-0be2321e2c8f", "--origin-main-sha", originMainSha, "sbp_only-read-secret"],
      env,
      gitOriginMainSha: async () => originMainSha,
      fetch: async () => { throw new Error("HTTP must not run"); },
    }),
    /dashboard_free_tier_catalog_argv_secret_refused/,
  );
});

test("catalog capture pins the Management API read-only request and redacts credentials", async () => {
  const { captureDashboardFreeTierCatalog } = await import(captureUrl.href);
  const root = await makeRepo({ after() {} });
  const originMainSha = "a".repeat(40);
  let request;
  await assert.rejects(
    captureDashboardFreeTierCatalog({
      argv: [
        "--mode", "execute", "--authorized", "--request-id", "4f77e691-9f40-49aa-9bc4-0be2321e2c8f",
        "--origin-main-sha", originMainSha,
        "--scope", "scripts/fixtures/dashboard-free-tier-baseline-scope.json",
        "--catalog", "supabase/test-baselines/dashboard-free-tier-origin-main-catalog.json",
        "--baseline", "supabase/test-baselines/dashboard-free-tier-v1.sql",
        "--parity-test", "supabase/tests/dashboard_free_tier_catalog_parity_test.sql",
      ],
      root,
      gitOriginMainSha: async () => originMainSha,
      env: {
        SUPABASE_DATABASE_READ_TOKEN: "sbp_only-read-secret",
        SUPABASE_PROJECT_REF: "abcdefghijklmnopqrst",
        TASK_ORIGIN_MAIN_SHA: originMainSha,
      },
      fetch: async (url, init) => {
        request = { url, init };
        return new Response(JSON.stringify({ unexpected: true }), { status: 201 });
      },
    }),
    /management_api_contract_drift/,
  );
  assert.equal(request.url, "https://api.supabase.com/v1/projects/abcdefghijklmnopqrst/database/query/read-only");
  assert.equal(request.init.method, "POST");
  assert.equal(request.init.headers.Authorization, "Bearer sbp_only-read-secret");
  const body = JSON.parse(request.init.body);
  assert.deepEqual(body, { query: body.query, parameters: [] });
  assert.doesNotMatch(body.query, /\b(?:vault|cron|webhook)\b/i);
  await rm(root, { recursive: true, force: true });
});

test("catalog capture maps read-only endpoint failures without producing baseline artifacts", async () => {
  const { classifyManagementApiFailure } = await import(captureUrl.href);
  assert.equal(classifyManagementApiFailure(401), "credential_invalid");
  assert.equal(classifyManagementApiFailure(403), "database_read_permission_missing");
  assert.equal(classifyManagementApiFailure(429), "rate_limited_no_output");
  assert.equal(classifyManagementApiFailure(404), "endpoint_contract_drift");
  assert.equal(classifyManagementApiFailure(500), "provider_unavailable_no_output");
  assert.equal(classifyManagementApiFailure(200), "management_api_contract_drift");
});

test("isolated DB runner only plans without the explicit local authorization contract", async () => {
  const { parseIsolatedDbArguments } = await import(runnerUrl.href);
  const plan = parseIsolatedDbArguments(["--test", "supabase/tests/dashboard_daily_brief_test.sql"]);
  assert.deepEqual(plan.tests, ["supabase/tests/dashboard_daily_brief_test.sql"]);
  assert.equal(plan.execute, false);
  const probePlan = parseIsolatedDbArguments(["--probe", "scripts/probe-dashboard-audit-chain-concurrency.mjs"]);
  assert.deepEqual(probePlan.probes, ["scripts/probe-dashboard-audit-chain-concurrency.mjs"]);
  assert.throws(
    () => parseIsolatedDbArguments(["--execute", "--authorized", "--request-id", "x", "--test", "../bad.sql"]),
    /isolated_supabase_db_target_invalid/,
  );
});

test("isolated DB runner exposes an explicit final-only lifecycle gate", async () => {
  const { parseIsolatedDbArguments, validateIsolatedPostdeployContractOutput } = await import(runnerUrl.href);
  const plan = parseIsolatedDbArguments(["--require-final"]);
  assert.equal(plan.requireFinal, true);
  const postdeployPlan = parseIsolatedDbArguments(["--postdeploy-contract"]);
  assert.equal(postdeployPlan.postdeployContract, true);
  assert.equal(validateIsolatedPostdeployContractOutput("t\n"), true);
  for (const invalid of ["", "f\n", "t\nt\n", '[{"contract_ok":true}]\n']) {
    assert.throws(
      () => validateIsolatedPostdeployContractOutput(invalid),
      /isolated_supabase_db_postdeploy_contract_invalid/,
    );
  }
});

test("postdeploy diagnostics retain every predicate and accept only source-keyed booleans", async () => {
  const { buildIsolatedPostdeployDiagnostics, validateIsolatedPostdeployDiagnosticsOutput } = await import(runnerUrl.href);
  const source = await readFile(new URL("../supabase/tests/active_registration_workflow_postdeploy_readonly.sql", import.meta.url), "utf8");
  const diagnostic = buildIsolatedPostdeployDiagnostics(source);
  assert.equal(diagnostic.checkKeys.length, 52);
  assert.equal(diagnostic.functionKeys.length, 77);
  assert.ok(Buffer.byteLength(diagnostic.sql) < 128 * 1024, "Docker exec must fit the Linux single-argument limit");
  assert.ok(diagnostic.sql.startsWith("begin transaction read only;\nset local statement_timeout = '5s';\nset local lock_timeout = '1s';"));
  assert.ok(diagnostic.sql.endsWith("rollback;\n"));
  const predicates = source.split("\nselect (\n")[1].split("\n) as contract_ok;")[0].split("\n  and ");
  for (const [index, predicate] of predicates.entries()) {
    assert.ok(diagnostic.sql.includes(index === 3
      ? predicate.slice("not exists (\n    select 1\n    from functions\n    where ".length, -"\n  )".length)
      : predicate), `predicate ${index + 1} must remain byte-identical`);
  }
  assert.equal(predicates.length, diagnostic.checkKeys.length);
  assert.equal(new Set(diagnostic.checkKeys).size, 52);
  assert.ok(predicates[3].includes("where oid is null"));
  for (const changed of [
    source.replace("\nselect (\n", "\nselect(\n"),
    source.replace("\n  and ", "\n and "),
    source.replace("begin transaction read only;", "begin;"),
    source.replace(predicates[1], "true"),
    source.replace(predicates[2], "true"),
    source.replace(predicates[3], predicates[4]),
    source.replace(predicates[4], predicates[3]),
  ]) {
    assert.throws(() => buildIsolatedPostdeployDiagnostics(changed), /diagnostic_layout_invalid/);
  }
  const expected = {
    checks: Object.fromEntries(diagnostic.checkKeys.map((key) => [key, true])),
    functions: Object.fromEntries(diagnostic.functionKeys.map((key) => [key, key !== "workflow_private"])),
  };
  assert.deepEqual(validateIsolatedPostdeployDiagnosticsOutput(JSON.stringify(expected), diagnostic), expected);
  for (const invalid of ["", "t", "f", JSON.stringify(expected) + "\n{}", "x".repeat(32769),
    JSON.stringify({ ...expected, extra: "synthetic-private-output" }),
    JSON.stringify({ ...expected, functions: { ...expected.functions, workflow_private: "synthetic-private-output" } }),
    JSON.stringify({ ...expected, functions: { ...expected.functions, workflow_private: null } }),
    JSON.stringify({ ...expected, checks: {} })]) {
    assert.throws(() => validateIsolatedPostdeployDiagnosticsOutput(invalid, diagnostic), /diagnostic_output_invalid/);
  }
});

test("postdeploy failure diagnostics cannot admit a failed gate or leak child output and always clean up", async (t) => {
  const { runIsolatedSupabaseDbTests, buildIsolatedPostdeployDiagnostics } = await import(runnerUrl.href);
  const root = await makeRepo(t);
  await configureEmptyReviewedRunnerRepo(root);
  const source = await readFile(join(root, "supabase/tests/active_registration_workflow_postdeploy_readonly.sql"), "utf8");
  const diagnostic = buildIsolatedPostdeployDiagnostics(source);
  const booleans = { checks: Object.fromEntries(diagnostic.checkKeys.map((key) => [key, true])),
    functions: Object.fromEntries(diagnostic.functionKeys.map((key) => [key, true])) };
  for (const [stdout, diagnosticResult, kind, diagnosticEvent] of [
    ["f\n", { code: 0, stdout: JSON.stringify(booleans) }, "false", "isolated_supabase_db_postdeploy_diagnostics"],
    ["", { code: 0, stdout: "synthetic-private-output" }, "empty", "isolated_supabase_db_postdeploy_diagnostics_unavailable"],
    ["t\nt\nsynthetic-private-output", { code: 1, stdout: "synthetic-private-output" }, "unexpected", "isolated_supabase_db_postdeploy_diagnostics_unavailable"],
  ]) {
    const calls = [], logs = [];
    await assert.rejects(runIsolatedSupabaseDbTests({ root, executeNetwork: isolatedNetworkFixture,
      argv: ["--execute", "--authorized", "--request-id", "postdeploy-diagnostic-failure", "--postdeploy-contract"],
      allocatePort: (() => { let port = 55740; return () => ++port; })(), log: (line) => logs.push(line),
      executeProcess: async (invocation) => {
        calls.push(invocation);
        if (invocation.command === "docker") {
          assert.equal(invocation.args[0], "exec");
          const original = invocation.args.at(-1) === source;
          if (!original) assert.equal(invocation.args.at(-1), diagnostic.sql);
          return { ...(original ? { code: 0, stdout } : diagnosticResult), stderr: "synthetic-private-stderr" };
        }
        return { code: 0, stdout: "", stderr: "" };
      },
    }), /isolated_supabase_db_postdeploy_contract_invalid/);
    const summaries = logs.map((line) => JSON.parse(line));
    assert.equal(summaries.find((row) => row.event === "isolated_supabase_db_postdeploy_contract_failed").outputKind, kind);
    assert.ok(summaries.some((row) => row.event === diagnosticEvent));
    assert.doesNotMatch(logs.join("\n"), /synthetic-private/);
    assert.equal(calls.filter((call) => call.command === "docker").length, 2);
    assert.equal(calls.filter((call) => call.args[0] === "stop").length, 1);
    assert.equal(calls.filter((call) => call.args[0] === "status" || call.command === process.execPath).length, 0);
    assert.equal(calls.filter((call) => call.command === "docker")[0].args[1],
      calls.filter((call) => call.command === "docker")[1].args[1]);
  }
});

test("isolated DB runner parses explicit review-head and lint gates", async () => {
  const { parseIsolatedDbArguments } = await import(runnerUrl.href);
  const baseSha = "a".repeat(40);
  const headSha = "b".repeat(40);
  const plan = parseIsolatedDbArguments([
    "--review-head",
    "--lint",
    "--review-base-sha",
    baseSha,
    "--review-head-sha",
    headSha,
  ]);
  assert.equal(plan.reviewHead, true);
  assert.equal(plan.lint, true);
  assert.equal(plan.reviewBaseSha, baseSha);
  assert.equal(plan.reviewHeadSha, headSha);
  for (const invalidSha of ["HEAD", "A".repeat(40), `${"a".repeat(40)};echo injected`]) {
    assert.throws(
      () => parseIsolatedDbArguments([
        "--review-head",
        "--review-base-sha",
        invalidSha,
        "--review-head-sha",
        headSha,
      ]),
      /isolated_supabase_db_review_revision_invalid/,
    );
  }
});

test("isolated DB runner redacts every supported child diagnostic secret and bounds output", async () => {
  const { sanitizeChildDiagnostic } = await import(runnerUrl.href);
  const jwt = "eyJabcdefghijk.abcdefghijk.abcdefghijk";
  const secrets = ["basic-secret", jwt, "sbp_standalone-secret", "sb_secret_standalone-secret", "sb_publishable_standalone-secret", "anon-secret", "secret-key"];
  const sanitized = sanitizeChildDiagnostic(`Authorization: Basic ${secrets[0]}; ${secrets[1]}; ${secrets[2]}; ${secrets[3]}; ${secrets[4]}; ANON_KEY=${secrets[5]}; SECRET_KEY=${secrets[6]}`);
  for (const secret of secrets) assert.equal(sanitized.includes(secret), false);
  assert.match(sanitized, /Authorization: \[redacted\]/u);
  assert.equal((sanitized.match(/\[redacted\]/gu) || []).length, 7);
  const oversized = "x".repeat(8100);
  assert.equal(sanitizeChildDiagnostic(oversized), oversized.slice(-8000));
});

test("child process output decodes UTF-8 only after split byte chunks are reassembled", async () => {
  const { decodeUtf8ProcessChunks } = await import(runnerUrl.href);
  const source = Buffer.from("큰 한글 SQL 파일");
  const splitInsideFirstKoreanCharacter = [source.subarray(0, 1), source.subarray(1, 2), source.subarray(2, 5), source.subarray(5)];
  assert.equal(decodeUtf8ProcessChunks(splitInsideFirstKoreanCharacter), "큰 한글 SQL 파일");
  assert.throws(() => decodeUtf8ProcessChunks(["not-a-buffer"]), /isolated_supabase_db_child_output_invalid/u);
});

test("pgTAP completion metrics retain only bounded counts from one successful summary", async () => {
  const { parsePgTapSummary } = await import(runnerUrl.href);
  const output = "private row payload must not be retained\nFiles=2, Tests=1937, 1 wallclock secs\nResult: PASS\n";
  assert.deepEqual(parsePgTapSummary(output), { files: 2, tests: 1937, result: "PASS" });
  assert.deepEqual(parsePgTapSummary(output.replaceAll("\n", "\r\n")), { files: 2, tests: 1937, result: "PASS" });
  for (const invalid of [null, "", output.replace("PASS", "FAIL"), output + output,
    output.replace("Files=2", "Files=0"), output.replace("Tests=1937", "Tests=0"),
    output.replace("Files=2", "Files=1001"), output.replace("Tests=1937", "Tests=250001"),
    output.replace("1937", "9999999"), output.replace("Result:", "untrusted Result:")]) {
    assert.equal(parsePgTapSummary(invalid), null);
  }
});

test("review boundary rejects edits, deletions, renames, and reordering of base-final migrations", async (t) => {
  const { validateImmutableFinalMigrationHistory, sha256 } = await import(runnerUrl.href);
  const cases = [
    {
      name: "SQL and manifest hash mutation",
      mutate: async ({ manifest, migrationsPath, writeManifest }) => {
        const source = "select 99;\n";
        await writeFile(join(migrationsPath, manifest.orderedNewMigrations[0].fileName), source);
        manifest.orderedNewMigrations[0].sha256 = sha256(source);
        await writeManifest();
      },
    },
    {
      name: "SQL deletion",
      mutate: async ({ manifest, migrationsPath }) => {
        await rm(join(migrationsPath, manifest.orderedNewMigrations[0].fileName));
      },
    },
    {
      name: "manifest entry deletion",
      mutate: async ({ manifest, writeManifest }) => {
        manifest.orderedNewMigrations.shift();
        await writeManifest();
      },
    },
    {
      name: "migration rename",
      mutate: async ({ manifest, migrationsPath, writeManifest }) => {
        const priorName = manifest.orderedNewMigrations[0].fileName;
        const nextName = "20260814000000_alpha_renamed.sql";
        await rename(join(migrationsPath, priorName), join(migrationsPath, nextName));
        manifest.orderedNewMigrations[0].fileName = nextName;
        await writeManifest();
      },
    },
    {
      name: "manifest reorder",
      mutate: async ({ manifest, writeManifest }) => {
        manifest.orderedNewMigrations.reverse();
        await writeManifest();
      },
    },
  ];

  for (const fixture of cases) {
    await t.test(fixture.name, async (subtest) => {
      const history = await createFinalManifestHistory(subtest);
      await fixture.mutate(history);
      const headSha = history.commitHead();
      await assert.rejects(
        validateImmutableFinalMigrationHistory({
          root: history.root,
          baseSha: history.baseSha,
          headSha,
        }),
        /isolated_supabase_db_final_migration_history_drift/,
      );
    });
  }
});

test("review boundary accepts an exact final prefix with only a valid appended migration", async (t) => {
  const { validateImmutableFinalMigrationHistory, sha256 } = await import(runnerUrl.href);
  const history = await createFinalManifestHistory(t);
  const fileName = "20260814000300_gamma.sql";
  const source = "select 3;\n";
  await writeFile(join(history.migrationsPath, fileName), source);
  history.manifest.orderedNewMigrations.push({ fileName, status: "final", sha256: sha256(source) });
  await history.writeManifest();
  const headSha = history.commitHead();

  const result = await validateImmutableFinalMigrationHistory({
    root: history.root,
    baseSha: history.baseSha,
    headSha,
  });
  assert.deepEqual(result, {
    mergeBaseSha: history.baseSha,
    baseFinalCount: 2,
    appendedCount: 1,
  });
});

test("review boundary accepts a valid final migration inserted between immutable final entries", async (t) => {
  const { validateImmutableFinalMigrationHistory, sha256 } = await import(runnerUrl.href);
  const history = await createFinalManifestHistory(t);
  const fileName = "20260814000100_compatibility.sql";
  const source = "select 3;\n";
  await writeFile(join(history.migrationsPath, fileName), source);
  history.manifest.orderedNewMigrations.splice(1, 0, {
    fileName,
    status: "final",
    sha256: sha256(source),
  });
  await history.writeManifest();
  const headSha = history.commitHead();

  const result = await validateImmutableFinalMigrationHistory({
    root: history.root,
    baseSha: history.baseSha,
    headSha,
  });
  assert.deepEqual(result, {
    mergeBaseSha: history.baseSha,
    baseFinalCount: 2,
    appendedCount: 1,
  });
});

test("review boundary rejects an inserted migration unless its lifecycle and SQL hash are final", async (t) => {
  const { validateImmutableFinalMigrationHistory, sha256 } = await import(runnerUrl.href);
  for (const fixture of [
    { name: "candidate lifecycle", status: "candidate", sha256: null },
    { name: "SQL hash drift", status: "final", sha256: "0".repeat(64) },
  ]) {
    await t.test(fixture.name, async (subtest) => {
      const history = await createFinalManifestHistory(subtest);
      const fileName = "20260814000100_compatibility.sql";
      const source = "select 3;\n";
      await writeFile(join(history.migrationsPath, fileName), source);
      history.manifest.orderedNewMigrations.splice(1, 0, {
        fileName,
        status: fixture.status,
        sha256: fixture.sha256 ?? sha256(source),
      });
      await history.writeManifest();
      const headSha = history.commitHead();

      await assert.rejects(
        validateImmutableFinalMigrationHistory({
          root: history.root,
          baseSha: history.baseSha,
          headSha,
        }),
        /isolated_supabase_db_final_migration_history_drift/u,
      );
    });
  }
});

test("review boundary accepts only the pinned one-time reviewed manifest completion", async () => {
  const { validateImmutableFinalMigrationHistory } = await import(runnerUrl.href);
  const fixture = await createReviewedManifestBootstrapFixture();

  const result = await validateImmutableFinalMigrationHistory({
    root: fixture.root,
    baseSha: reviewedManifestBootstrapBaseSha,
    headSha: reviewedManifestBootstrapHeadSha,
    executeGit: fixture.executeGit,
  });

  assert.deepEqual(result, {
    mergeBaseSha: reviewedManifestBootstrapBaseSha,
    baseFinalCount: 6,
    appendedCount: 12,
  });
});

test("review boundary accepts only the exact reviewed function ACL baseline repair", async () => {
  const { validateImmutableFinalMigrationHistory } = await import(runnerUrl.href);
  const fixture = await createReviewedManifestRepairFixture();

  const result = await validateImmutableFinalMigrationHistory({
    root: fixture.root,
    baseSha: reviewedManifestBootstrapBaseSha,
    headSha: reviewedManifestRepairHeadSha,
    executeGit: fixture.executeGit,
  });

  assert.deepEqual(result, {
    mergeBaseSha: reviewedManifestBootstrapBaseSha,
    baseFinalCount: 6,
    appendedCount: 12,
  });
});

test("review boundary accepts an append-only final migration after the reviewed baseline repair", async () => {
  const { validateImmutableFinalMigrationHistory } = await import(runnerUrl.href);
  const fixture = await createReviewedManifestRepairExtensionFixture();

  const result = await validateImmutableFinalMigrationHistory({
    root: fixture.root,
    baseSha: reviewedManifestBootstrapBaseSha,
    headSha: fixture.headSha,
    executeGit: fixture.executeGit,
  });

  assert.deepEqual(result, {
    mergeBaseSha: reviewedManifestBootstrapBaseSha,
    baseFinalCount: 6,
    appendedCount: 13,
  });
});

test("reviewed baseline repair extension rejects prefix, metadata, lifecycle, order, and duplicate drift", async (t) => {
  const { validateImmutableFinalMigrationHistory } = await import(runnerUrl.href);
  const cases = [
    {
      name: "approved prefix",
      mutate: (manifest) => { manifest.orderedNewMigrations[0].sha256 = "0".repeat(64); },
    },
    {
      name: "baseline metadata",
      mutate: (manifest) => { manifest.originMainSha = "f".repeat(40); },
    },
    {
      name: "appended lifecycle",
      mutate: (manifest) => { manifest.orderedNewMigrations.at(-1).status = "candidate"; },
    },
    {
      name: "appended order",
      mutate: (manifest) => { manifest.orderedNewMigrations.at(-1).fileName = "20260822000000_out_of_order.sql"; },
    },
    {
      name: "duplicate file",
      mutate: (manifest) => { manifest.orderedNewMigrations.at(-1).fileName = manifest.orderedNewMigrations.at(-2).fileName; },
    },
    {
      name: "duplicate Supabase version with a different suffix",
      mutate: (manifest) => { manifest.orderedNewMigrations.at(-1).fileName = "20260823074406_zz_duplicate_version.sql"; },
    },
  ];
  for (const fixtureCase of cases) {
    await t.test(fixtureCase.name, async () => {
      const fixture = await createReviewedManifestRepairExtensionFixture();
      fixtureCase.mutate(fixture.headManifest);
      fixture.revisionFiles.set(
        `${fixture.headSha}:${reviewedManifestPath}`,
        `${JSON.stringify(fixture.headManifest, null, 2)}\n`,
      );
      await assert.rejects(
        validateImmutableFinalMigrationHistory({
          root: fixture.root,
          baseSha: reviewedManifestBootstrapBaseSha,
          headSha: fixture.headSha,
          executeGit: fixture.executeGit,
        }),
        /isolated_supabase_db_final_migration_history_drift/u,
      );
    });
  }
});

test("reviewed function ACL baseline repair rejects every unpinned artifact mutation", async (t) => {
  const { validateImmutableFinalMigrationHistory } = await import(runnerUrl.href);
  const pointerPath = "supabase/test-baselines/dashboard-free-tier-v1.active.json";
  const canonicalBaselinePath = "supabase/test-baselines/dashboard-free-tier-v1.sql";
  const cases = [
    {
      name: "top-level manifest metadata",
      mutate: (fixture) => {
        const key = `${reviewedManifestRepairHeadSha}:${reviewedManifestPath}`;
        const manifest = JSON.parse(fixture.revisionFiles.get(key));
        manifest.originMainSha = "f".repeat(40);
        fixture.revisionFiles.set(key, `${JSON.stringify(manifest, null, 2)}\n`);
      },
    },
    {
      name: "active capture pointer",
      mutate: (fixture) => {
        const key = `${reviewedManifestRepairHeadSha}:${pointerPath}`;
        const pointer = JSON.parse(fixture.revisionFiles.get(key));
        pointer.captureId = "0".repeat(16);
        fixture.revisionFiles.set(key, JSON.stringify(pointer));
      },
    },
    {
      name: "historical manifest fallback with a changed active capture",
      mutate: (fixture) => {
        const manifestKey = `${reviewedManifestRepairHeadSha}:${reviewedManifestPath}`;
        fixture.revisionFiles.set(manifestKey, readGitFile(fixture.root, reviewedManifestBootstrapHeadSha, reviewedManifestPath));
        const pointerKey = `${reviewedManifestRepairHeadSha}:${pointerPath}`;
        const pointer = JSON.parse(fixture.revisionFiles.get(pointerKey));
        pointer.captureId = "0".repeat(16);
        fixture.revisionFiles.set(pointerKey, JSON.stringify(pointer));
      },
    },
    {
      name: "canonical baseline bytes",
      mutate: (fixture) => {
        const key = `${reviewedManifestRepairHeadSha}:${canonicalBaselinePath}`;
        fixture.revisionFiles.set(key, `${fixture.revisionFiles.get(key)}-- mutation\n`);
      },
    },
    {
      name: "capture baseline bytes",
      mutate: (fixture) => {
        const path = `supabase/test-baselines/dashboard-free-tier-v1-captures/${fixture.pointer.captureId}/baseline.sql`;
        const key = `${reviewedManifestRepairHeadSha}:${path}`;
        fixture.revisionFiles.set(key, `${fixture.revisionFiles.get(key)}-- mutation\n`);
      },
    },
    {
      name: "capture manifest bytes",
      mutate: (fixture) => {
        const path = `supabase/test-baselines/dashboard-free-tier-v1-captures/${fixture.pointer.captureId}/manifest.json`;
        const key = `${reviewedManifestRepairHeadSha}:${path}`;
        const manifest = JSON.parse(fixture.revisionFiles.get(key));
        manifest.requiredObjectSignatures = ["unexpected"];
        fixture.revisionFiles.set(key, `${JSON.stringify(manifest, null, 2)}\n`);
      },
    },
  ];

  for (const fixtureCase of cases) {
    await t.test(fixtureCase.name, async () => {
      const fixture = await createReviewedManifestRepairFixture();
      fixtureCase.mutate(fixture);
      await assert.rejects(
        validateImmutableFinalMigrationHistory({
          root: fixture.root,
          baseSha: reviewedManifestBootstrapBaseSha,
          headSha: reviewedManifestRepairHeadSha,
          executeGit: fixture.executeGit,
        }),
        /isolated_supabase_db_final_migration_history_drift/u,
      );
    });
  }
});

test("frozen reviewed manifest fixture ignores a simulated future worktree append", async (t) => {
  const { validateImmutableFinalMigrationHistory } = await import(runnerUrl.href);
  const root = fileURLToPath(new URL("..", runnerUrl));
  const worktreeRoot = await mkdtemp(join(tmpdir(), "tips-reviewed-bootstrap-future-worktree-"));
  t.after(() => rm(worktreeRoot, { recursive: true, force: true }));
  const gitDirResult = spawnSync("git", ["rev-parse", "--absolute-git-dir"], { cwd: root, encoding: "utf8" });
  assert.equal(gitDirResult.status, 0, gitDirResult.stderr);
  await writeFile(join(worktreeRoot, ".git"), `gitdir: ${gitDirResult.stdout.trim()}\n`);
  const frozenHeadSha = "dd7a61557efab0f623e99385630e3f66282e3f18";
  const manifest = JSON.parse(readGitFile(root, frozenHeadSha, reviewedManifestPath));
  const futureFileName = "20260824000000_future_append.sql";
  const futureSql = "select 1;\n";
  manifest.orderedNewMigrations.push({
    fileName: futureFileName,
    status: "final",
    sha256: createHash("sha256").update(futureSql).digest("hex"),
  });
  await mkdir(dirname(join(worktreeRoot, reviewedManifestPath)), { recursive: true });
  await writeFile(join(worktreeRoot, reviewedManifestPath), `${JSON.stringify(manifest, null, 2)}\n`);
  for (const entry of manifest.orderedNewMigrations) {
    const path = `supabase/migrations/${entry.fileName}`;
    const source = entry.fileName === futureFileName ? futureSql : readGitFile(root, frozenHeadSha, path);
    await mkdir(dirname(join(worktreeRoot, path)), { recursive: true });
    await writeFile(join(worktreeRoot, path), source);
  }

  const fixture = await createReviewedManifestBootstrapFixture({ root: worktreeRoot });
  const result = await validateImmutableFinalMigrationHistory({
    root: worktreeRoot,
    baseSha: reviewedManifestBootstrapBaseSha,
    headSha: reviewedManifestBootstrapHeadSha,
    executeGit: fixture.executeGit,
  });

  assert.deepEqual(result, {
    mergeBaseSha: reviewedManifestBootstrapBaseSha,
    baseFinalCount: 6,
    appendedCount: 12,
  });
});

test("reviewed manifest completion rejects every mutation outside the pinned transition", async (t) => {
  const { validateImmutableFinalMigrationHistory } = await import(runnerUrl.href);
  const headManifestKey = `${reviewedManifestBootstrapHeadSha}:${reviewedManifestPath}`;
  const baseManifestKey = `${reviewedManifestBootstrapBaseSha}:${reviewedManifestPath}`;
  const writeMutatedHeadManifest = (fixture, mutate) => {
    const manifest = JSON.parse(JSON.stringify(fixture.headManifest));
    mutate(manifest);
    fixture.revisionFiles.set(headManifestKey, `${JSON.stringify(manifest, null, 2)}\n`);
  };
  const cases = [
    {
      name: "base manifest byte hash",
      mutate: (fixture) => fixture.revisionFiles.set(baseManifestKey, `${fixture.revisionFiles.get(baseManifestKey)} `),
    },
    {
      name: "head manifest byte hash",
      mutate: (fixture) => fixture.revisionFiles.set(headManifestKey, `${fixture.revisionFiles.get(headManifestKey)} `),
    },
    {
      name: "newly completed SQL bytes",
      mutate: (fixture) => {
        const entry = fixture.headManifest.orderedNewMigrations.find(({ fileName }) => fileName === "20260819012301_registration_customer_message_bundles.sql");
        const key = `${reviewedManifestBootstrapHeadSha}:supabase/migrations/${entry.fileName}`;
        fixture.revisionFiles.set(key, `${fixture.revisionFiles.get(key)}-- mutation\n`);
      },
    },
    {
      name: "newly completed SQL deletion",
      mutate: (fixture) => {
        const entry = fixture.headManifest.orderedNewMigrations.find(({ fileName }) => fileName === "20260819012301_registration_customer_message_bundles.sql");
        fixture.revisionFiles.delete(`${reviewedManifestBootstrapHeadSha}:supabase/migrations/${entry.fileName}`);
      },
    },
    {
      name: "migration rename",
      mutate: (fixture) => writeMutatedHeadManifest(fixture, (manifest) => {
        manifest.orderedNewMigrations[6].fileName = "20260819012301_registration_customer_message_bundles_renamed.sql";
      }),
    },
    {
      name: "manifest reorder",
      mutate: (fixture) => writeMutatedHeadManifest(fixture, (manifest) => {
        [manifest.orderedNewMigrations[6], manifest.orderedNewMigrations[7]] = [manifest.orderedNewMigrations[7], manifest.orderedNewMigrations[6]];
      }),
    },
    {
      name: "unexpected status transition",
      mutate: (fixture) => writeMutatedHeadManifest(fixture, (manifest) => {
        manifest.orderedNewMigrations[0].status = "candidate";
      }),
    },
    {
      name: "unexpected pinned hash",
      mutate: (fixture) => writeMutatedHeadManifest(fixture, (manifest) => {
        manifest.orderedNewMigrations[6].sha256 = "0".repeat(64);
      }),
    },
    {
      name: "unexpected manifest entry",
      mutate: (fixture) => writeMutatedHeadManifest(fixture, (manifest) => {
        manifest.orderedNewMigrations.push({
          fileName: "20260823080000_unexpected.sql",
          status: "final",
          sha256: createHash("sha256").update("select 1;\n").digest("hex"),
        });
      }),
    },
  ];

  for (const fixtureCase of cases) {
    await t.test(fixtureCase.name, async () => {
      const fixture = await createReviewedManifestBootstrapFixture();
      fixtureCase.mutate(fixture);
      await assert.rejects(
        validateImmutableFinalMigrationHistory({
          root: fixture.root,
          baseSha: reviewedManifestBootstrapBaseSha,
          headSha: reviewedManifestBootstrapHeadSha,
          executeGit: fixture.executeGit,
        }),
        /isolated_supabase_db_final_migration_history_drift/,
      );
    });
  }
});

test("isolated DB runner allocates four distinct loopback ports by default", async () => {
  const { allocateLoopbackPorts } = await import(runnerUrl.href);
  const ports = await allocateLoopbackPorts(4);
  assert.equal(ports.length, 4);
  assert.equal(new Set(ports).size, 4);
  assert.ok(ports.every((port) => Number.isInteger(port) && port >= 1024 && port <= 65535));
});

test("isolated DB config keeps project_id at the top level", async () => {
  const { buildIsolatedSupabaseConfig } = await import(runnerUrl.href);
  const config = buildIsolatedSupabaseConfig("tips_isolated_fixture", { api: 54321, db: 54322, studio: 54323, inbucket: 54324 }, 17);
  assert.match(config, /^project_id = "tips_isolated_fixture"\n/u);
  assert.ok(config.indexOf("project_id") < config.indexOf("[api]"));
  assert.match(config, /\[db\]\nport = 54322\nmajor_version = 17\n/u);
  assert.doesNotMatch(config, /\[analytics\][\s\S]*project_id/u);
});

test("isolated DB runner refuses canonical files when no active capture-set pointer exists", async (t) => {
  const { runIsolatedSupabaseDbTests } = await import(runnerUrl.href);
  const root = await makeRepo(t);
  await assert.rejects(runIsolatedSupabaseDbTests({ executeNetwork: isolatedNetworkFixture, root, argv: [] }), /isolated_supabase_db_baseline_review_required/);
});

test("isolated DB runner rejects parity drift inside the active immutable capture", async (t) => {
  const { runIsolatedSupabaseDbTests } = await import(runnerUrl.href);
  const root = await makeRepo(t);
  await activateCanonicalBaseline(root);
  const pointer = JSON.parse(await readFile(join(root, "supabase/test-baselines/dashboard-free-tier-v1.active.json"), "utf8"));
  const parity = join(root, "supabase/test-baselines/dashboard-free-tier-v1-captures", pointer.captureId, "parity.sql");
  await writeFile(parity, "-- drift\n");
  await assert.rejects(
    runIsolatedSupabaseDbTests({ executeNetwork: isolatedNetworkFixture, root, argv: [] }),
    /isolated_supabase_db_capture_identity_drift/,
  );
});

test("isolated DB runner refuses draft or hash-drift migrations before a local process", async () => {
  const { validateBaselineManifest } = await import(runnerUrl.href);
  assert.throws(
    () => validateBaselineManifest({
      baselineVersion: "dashboard-free-tier-v1",
      originMainSha: "a".repeat(40),
      baselineSha256: "b".repeat(64),
      catalogSha256: "c".repeat(64),
      requiredObjectSignatures: [],
      orderedNewMigrations: [{ fileName: "20260814000000_test.sql", status: "draft", sha256: null }],
    }),
    /isolated_supabase_db_manifest_invalid/,
  );
});

test("isolated DB final gate rejects candidate lifecycle and accepts the same exact final bytes", async (t) => {
  const { runIsolatedSupabaseDbTests, sha256 } = await import(runnerUrl.href);
  const root = await makeRepo(t);
  const manifestPath = join(root, "supabase/test-baselines/dashboard-free-tier-v1.manifest.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  manifest.orderedNewMigrations = [{ fileName: "20260814000000_fixture.sql", status: "candidate", sha256: sha256("select 1;\n") }];
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  await activateCanonicalBaseline(root);
  await assert.rejects(runIsolatedSupabaseDbTests({ executeNetwork: isolatedNetworkFixture, root, argv: ["--require-final"] }), /isolated_supabase_db_final_manifest_required/);

  manifest.orderedNewMigrations[0].status = "final";
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  await activateCanonicalBaseline(root);
  const plan = await runIsolatedSupabaseDbTests({ executeNetwork: isolatedNetworkFixture, root, argv: ["--require-final"] });
  assert.equal(plan.status, "plan");
  assert.equal(plan.manifest.orderedNewMigrations[0].status, "final");
});

test("review-head reads the top-level manifest while retaining immutable active-capture artifacts", async (t) => {
  const { runIsolatedSupabaseDbTests, sha256 } = await import(runnerUrl.href);
  const root = await makeRepo(t);
  const manifestPath = join(root, "supabase/test-baselines/dashboard-free-tier-v1.manifest.json");
  const activeManifest = JSON.parse(await readFile(manifestPath, "utf8"));
  await activateCanonicalBaseline(root);

  const reviewHeadManifest = {
    ...activeManifest,
    orderedNewMigrations: [{
      fileName: "20260814000000_review_head.sql",
      status: "final",
      sha256: sha256("select 1;\n"),
    }],
  };
  await writeFile(manifestPath, `${JSON.stringify(reviewHeadManifest, null, 2)}\n`);

  const plan = await runIsolatedSupabaseDbTests({ executeNetwork: isolatedNetworkFixture, root, argv: ["--review-head", "--require-final"] });
  assert.deepEqual(plan.manifest.orderedNewMigrations, reviewHeadManifest.orderedNewMigrations);
  assert.equal(plan.artifactPaths.manifestPath.endsWith("dashboard-free-tier-v1.manifest.json"), true);
  assert.match(plan.artifactPaths.baselinePath, /dashboard-free-tier-v1-captures\/[a-f0-9]{16}\/baseline\.sql$/u);
  assert.match(plan.artifactPaths.catalogPath, /dashboard-free-tier-v1-captures\/[a-f0-9]{16}\/catalog\.json$/u);
  assert.match(plan.artifactPaths.parityPath, /dashboard-free-tier-v1-captures\/[a-f0-9]{16}\/parity\.sql$/u);
});

test("isolated DB runner binds the source-controlled baseline and catalog to manifest hashes", async (t) => {
  const { validateBaselineArtifactHashes } = await import(runnerUrl.href);
  const root = await makeRepo(t);
  await writeCaptureScope(root);
  const manifest = JSON.parse(await readFile(join(root, "supabase/test-baselines/dashboard-free-tier-v1.manifest.json"), "utf8"));
  await assert.doesNotReject(validateBaselineArtifactHashes({ root, manifest }));
  await writeFile(join(root, "supabase/test-baselines/dashboard-free-tier-v1.sql"), "-- drift\n");
  await assert.rejects(
    validateBaselineArtifactHashes({ root, manifest }),
    /isolated_supabase_db_baseline_hash_drift/,
  );
});

test("isolated DB runner rejects an unlisted migration absent from the reviewed production ledger", async (t) => {
  const { validateManifestMigrations } = await import(runnerUrl.href);
  const root = await mkdtemp(join(tmpdir(), "tips-dashboard-manifest-completeness-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, "supabase/migrations"), { recursive: true });
  const listedFile = "20260814000001_listed.sql";
  const omittedFile = "20260814000002_omitted.sql";
  const appliedLaterFile = "20260814000003_already_applied.sql";
  const listedSql = "select 1;\n";
  const omittedSql = "select 2;\n";
  const appliedLaterSql = "select 3;\n";
  await writeFile(join(root, "supabase/migrations", listedFile), listedSql);
  await writeFile(join(root, "supabase/migrations", omittedFile), omittedSql);
  await writeFile(join(root, "supabase/migrations", appliedLaterFile), appliedLaterSql);
  const manifest = {
    orderedNewMigrations: [{
      fileName: listedFile,
      status: "candidate",
      sha256: createHash("sha256").update(listedSql).digest("hex"),
    }],
  };

  await assert.rejects(
    validateManifestMigrations({ root, manifest, baselineVersions: ["20260814000003"] }),
    /isolated_supabase_db_migration_manifest_incomplete/,
  );

  manifest.orderedNewMigrations.push({
    fileName: omittedFile,
    status: "candidate",
    sha256: createHash("sha256").update(omittedSql).digest("hex"),
  });
  await assert.doesNotReject(validateManifestMigrations({ root, manifest, baselineVersions: ["20260814000003"] }));
});

test("isolated DB runner excludes only the exact-byte externally applied migration from pending", async (t) => {
  const { validateManifestMigrations } = await import(runnerUrl.href);
  const root = await mkdtemp(join(tmpdir(), "tips-dashboard-external-migration-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const migrationDirectory = join(root, "supabase/migrations");
  await mkdir(migrationDirectory, { recursive: true });
  const fileName = "20260827135958_redact_legacy_gemini_error_text.sql";
  const exactRemoteSource = [
    "-- Raw provider and application error text may contain upstream diagnostics.",
    "-- Keep only structured status/error-code columns; future writers persist fixed codes.",
    "update public.gemini_api_keys",
    "set last_error = null",
    "where last_error is not null;",
    "",
    "update public.gemini_api_usage_logs",
    "set error_message = null",
    "where error_message is not null;",
    "",
  ].join("\n");
  const migrationPath = join(migrationDirectory, fileName);
  await writeFile(migrationPath, exactRemoteSource);
  const manifest = { baselineVersion: "dashboard-free-tier-v1", orderedNewMigrations: [] };

  await assert.doesNotReject(validateManifestMigrations({
    root,
    manifest,
    baselineVersions: ["20260816000000"],
  }));

  await writeFile(migrationPath, `${exactRemoteSource}\n`);
  await assert.rejects(
    validateManifestMigrations({
      root,
      manifest,
      baselineVersions: ["20260816000000"],
    }),
    /isolated_supabase_db_remote_history_hash_drift/,
  );
});

test("worksheet summary history is excluded only at its applied version and exact hash", async (t) => {
  const { validateManifestMigrations } = await import(runnerUrl.href);
  const root = await mkdtemp(join(tmpdir(), "tips-worksheet-summary-history-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const directory = join(root, "supabase/migrations");
  await mkdir(directory, { recursive: true });
  const file = "20260909091156_worksheet_history_summaries.sql";
  const source = await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url));
  assert.equal(createHash("sha256").update(source).digest("hex"),
    "92106ceb036738069cc999da847fc022b5c8dc42bbcc2791ca9d390eadb1d196");
  const options = {
    root,
    manifest: { baselineVersion: "dashboard-free-tier-v1", orderedNewMigrations: [] },
    baselineVersions: ["20260816000000"],
  };
  await writeFile(join(directory, file), source);
  await assert.doesNotReject(validateManifestMigrations(options));
  await writeFile(join(directory, file), `${source}\n`);
  await assert.rejects(validateManifestMigrations(options), /remote_history_hash_drift/);
  await rm(join(directory, file));
  await writeFile(join(directory, "20260909071003_worksheet_history_summaries.sql"), source);
  await assert.rejects(validateManifestMigrations(options), /pending|manifest/);
});

test("reviewed catalog capture activates an immutable set and publishes canonical copies", async (t) => {
  const { captureDashboardFreeTierCatalog } = await import(captureUrl.href);
  const root = await makeRepo(t);
  await writeCaptureScope(root);
  const originMainSha = "a".repeat(40);
  const output = [
    "supabase/test-baselines/dashboard-free-tier-origin-main-catalog.json",
    "supabase/test-baselines/dashboard-free-tier-v1.sql",
    "supabase/tests/dashboard_free_tier_catalog_parity_test.sql",
  ];
  const result = await captureDashboardFreeTierCatalog({
    root,
    argv: ["--mode", "execute", "--authorized", "--request-id", "4f77e691-9f40-49aa-9bc4-0be2321e2c8f", "--origin-main-sha", originMainSha, "--scope", "scripts/fixtures/dashboard-free-tier-baseline-scope.json", "--catalog", output[0], "--baseline", output[1], "--parity-test", output[2]],
    env: { SUPABASE_DATABASE_READ_TOKEN: "sbp_only-read-secret", SUPABASE_PROJECT_REF: "abcdefghijklmnopqrst", TASK_ORIGIN_MAIN_SHA: originMainSha },
    gitOriginMainSha: async () => originMainSha,
    fetch: async () => new Response(JSON.stringify({
      serverMajor: 17,
      migrationLedger: [{ version: "20260813093446", statements: ["select 1;"], name: "registration_observation_legacy_schedule_slot_catalogs" }],
      catalog: completeCatalogFixture().map((entry) => entry.objectKind === "table" ? {
        ...entry,
        fingerprint: JSON.stringify({ columns: [{ name: "id", type: "text", notNull: true }], acl: null }),
      } : entry),
    }), { status: 201 }),
  });
  const pointer = JSON.parse(await readFile(join(root, "supabase/test-baselines/dashboard-free-tier-v1.active.json"), "utf8"));
  const active = join(root, "supabase/test-baselines/dashboard-free-tier-v1-captures", pointer.captureId);
  const catalog = JSON.parse(await readFile(join(active, "catalog.json"), "utf8"));
  const baseline = await readFile(join(active, "baseline.sql"), "utf8");
  const parity = await readFile(join(active, "parity.sql"), "utf8");
  const canonicalCatalog = await readFile(join(root, output[0]), "utf8");
  const canonicalBaseline = await readFile(join(root, output[1]), "utf8");
  const canonicalParity = await readFile(join(root, output[2]), "utf8");
  assert.equal(result.captureStatus, "reviewed");
  assert.equal(catalog.catalog[0].definition, undefined);
  assert.equal(catalog.catalog.find((entry) => entry.objectKind === "table" && entry.identity === "classes").definitionSha256, createHash("sha256").update('{"acl": null, "columns": [{"name": "id", "type": "text", "notNull": true}]}').digest("hex"));
  assert.equal(catalog.migrationLedgerSha256, createHash("sha256").update(JSON.stringify([{ name: "registration_observation_legacy_schedule_slot_catalogs", statementsSha256: createHash("sha256").update('["select 1;"]').digest("hex"), version: "20260813093446" }])).digest("hex"));
  assert.equal(JSON.stringify(catalog).includes("select 1;"), false);
  assert.match(baseline, /create table if not exists public\."classes"/u);
  assert.match(parity, /pg_get_functiondef/u);
  assert.match(parity, /catalog trigger public\.classes\.before\.insert\.01\.normalize fingerprint/u);
  assert.equal(canonicalCatalog, JSON.stringify(catalog, null, 2) + "\n");
  assert.equal(canonicalBaseline, baseline);
  assert.equal(canonicalParity, parity);
  assert.deepEqual(pointer.artifactPaths, { catalog: output[0], baseline: output[1], parityTest: output[2] });
  assert.equal(pointer.captureSetVersion, 1);
});

test("reviewed capture identity changes when the approved migration manifest changes", async (t) => {
  const { captureDashboardFreeTierCatalog } = await import(captureUrl.href);
  const root = await makeRepo(t);
  await writeCaptureScope(root);
  const originMainSha = "e".repeat(40);
  const argv = ["--mode", "execute", "--authorized", "--request-id", "manifest-capture-identity", "--origin-main-sha", originMainSha, "--scope", "scripts/fixtures/dashboard-free-tier-baseline-scope.json", "--catalog", "supabase/test-baselines/dashboard-free-tier-origin-main-catalog.json", "--baseline", "supabase/test-baselines/dashboard-free-tier-v1.sql", "--parity-test", "supabase/tests/dashboard_free_tier_catalog_parity_test.sql"];
  const options = {
    root,
    argv,
    env: { SUPABASE_DATABASE_READ_TOKEN: "sbp_only-read-secret", SUPABASE_PROJECT_REF: "abcdefghijklmnopqrst", TASK_ORIGIN_MAIN_SHA: originMainSha },
    gitOriginMainSha: async () => originMainSha,
    fetch: async () => new Response(JSON.stringify({
      serverMajor: 17,
      migrationLedger: [{ version: "20260813000000", statements: ["select 1;"], name: "baseline" }],
      catalog: completeCatalogFixture(),
    }), { status: 201 }),
  };

  await captureDashboardFreeTierCatalog(options);
  const pointerPath = join(root, "supabase/test-baselines/dashboard-free-tier-v1.active.json");
  const first = JSON.parse(await readFile(pointerPath, "utf8"));
  const manifestPath = join(root, "supabase/test-baselines/dashboard-free-tier-v1.manifest.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  manifest.orderedNewMigrations.push({ fileName: "20260814000000_added.sql", status: "candidate", sha256: "a".repeat(64) });
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

  await captureDashboardFreeTierCatalog(options);
  const second = JSON.parse(await readFile(pointerPath, "utf8"));
  assert.notEqual(second.captureId, first.captureId);
});

test("capture leaves all target artifacts unchanged for redirect, 405, and malformed JSON", async (t) => {
  const { captureDashboardFreeTierCatalog } = await import(captureUrl.href);
  const root = await makeRepo(t);
  await writeCaptureScope(root);
  const originMainSha = "a".repeat(40);
  const argv = ["--mode", "execute", "--authorized", "--request-id", "4f77e691-9f40-49aa-9bc4-0be2321e2c8f", "--origin-main-sha", originMainSha, "--scope", "scripts/fixtures/dashboard-free-tier-baseline-scope.json", "--catalog", "supabase/test-baselines/dashboard-free-tier-origin-main-catalog.json", "--baseline", "supabase/test-baselines/dashboard-free-tier-v1.sql", "--parity-test", "supabase/tests/dashboard_free_tier_catalog_parity_test.sql"];
  const before = await Promise.all(argv.filter((value) => value.startsWith("supabase/")).map((path) => readFile(join(root, path), "utf8")));
  for (const response of [
    new Response("", { status: 405 }),
    { status: 201, redirected: true, json: async () => ({}) },
    new Response("not json", { status: 201 }),
  ]) {
    await assert.rejects(captureDashboardFreeTierCatalog({ root, argv, env: { SUPABASE_DATABASE_READ_TOKEN: "sbp_only-read-secret", SUPABASE_PROJECT_REF: "abcdefghijklmnopqrst", TASK_ORIGIN_MAIN_SHA: originMainSha }, gitOriginMainSha: async () => originMainSha, fetch: async () => response }));
  }
  const after = await Promise.all(argv.filter((value) => value.startsWith("supabase/")).map((path) => readFile(join(root, path), "utf8")));
  assert.deepEqual(after, before);
});

test("isolated DB execute uses sanitized temp config, verifies candidate bytes, gates probes, and stops once", async (t) => {
  const { runIsolatedSupabaseDbTests, sha256 } = await import(runnerUrl.href);
  const root = await makeRepo(t);
  const tempDirectory = await makeRunnerTempDirectory(t);
  const baseline = await readFile(join(root, "supabase/test-baselines/dashboard-free-tier-v1.sql"));
  const reviewedCatalog = JSON.stringify({ captureStatus: "reviewed", originMainSha: "fad56ae59f6b5ec6999e3232bbe68e4c1d26b101", serverMajor: 17, migrationLedger: [], catalog: [] });
  await writeFile(join(root, "supabase/test-baselines/dashboard-free-tier-origin-main-catalog.json"), reviewedCatalog);
  await mkdir(join(root, "supabase/migrations"), { recursive: true });
  await mkdir(join(root, "tests"), { recursive: true });
  await writeFile(join(root, "supabase/migrations/20260814000000_candidate.sql"), "select 1;\n");
  await writeFile(join(root, "tests/probe.mjs"), "if (!process.env.TASK_LOCAL_DB_URL || !process.env.TASK_LOCAL_DB_NONCE) process.exit(1);\n");
  const consumerPath = "src/features/tasks/registration-visit-cancellation-service.ts";
  const consumerProbePath = "tests/probe-registration-visit-cancellation-dto.mjs";
  await mkdir(join(root, dirname(consumerPath)), { recursive: true });
  await mkdir(join(root, "src/lib"), { recursive: true });
  await writeFile(join(root, "src/lib/promise-timeout.ts"), "export const timeout = 'fixture only';\n");
  const originalConsumer = Buffer.from("export const parser = 'reviewed consumer';\n");
  await writeFile(join(root, consumerPath), originalConsumer);
  await writeFile(join(root, consumerProbePath), "// reviewed consumer probe\n");
  await writeFile(join(root, "supabase/test-baselines/dashboard-free-tier-v1.manifest.json"), JSON.stringify({
    baselineVersion: "dashboard-free-tier-v1", originMainSha: "fad56ae59f6b5ec6999e3232bbe68e4c1d26b101",
    baselineSha256: sha256(baseline), catalogSha256: sha256(reviewedCatalog), requiredObjectSignatures: [],
    orderedNewMigrations: [{ fileName: "20260814000000_candidate.sql", status: "candidate", sha256: sha256("select 1;\n") }],
  }));
  await activateCanonicalBaseline(root);
  const pointer = JSON.parse(await readFile(join(root, "supabase/test-baselines/dashboard-free-tier-v1.active.json"), "utf8"));
  const capture = join(root, "supabase/test-baselines/dashboard-free-tier-v1-captures", pointer.captureId);
  const originalParity = await readFile(join(capture, "parity.sql"));
  const originalSmoke = await readFile(join(root, "supabase/tests/dashboard_free_tier_baseline_smoke_test.sql"));
  const originalPostdeploy = await readFile(join(root, "supabase/tests/active_registration_workflow_postdeploy_readonly.sql"));
  const originalProbe = await readFile(join(root, "tests/probe.mjs"));
  const schemaRepairPath = join(root, "scripts/fixtures/dashboard-free-tier-isolated-schema-repair.sql");
  const originalSchemaRepair = await readFile(schemaRepairPath);
  const prerequisitePath = join(root, "scripts/fixtures/dashboard-free-tier-migration-prerequisites.sql");
  const originalPrerequisite = await readFile(prerequisitePath);
  const notificationSettingsPath = join(root, "scripts/fixtures/dashboard-free-tier-notification-settings-prerequisites.sql");
  const originalNotificationSettings = await readFile(notificationSettingsPath);
  const originalContentPrerequisites = await Promise.all([
    "20260803142000_notification_word_retest_content_payload.sql",
    "20260803144000_notification_transfer_content_payload.sql",
    "20260803145000_notification_withdrawal_content_payload.sql",
  ].map(async fileName => ({ fileName, contents: await readFile(join(root, "supabase/migrations", fileName)) })));

  const calls = [];
  const staged = { baseline: false, schemaRepair: false, prerequisite: false, parity: false, smoke: false, migration: false, postdeploy: false, probe: false };
  const result = await runIsolatedSupabaseDbTests({ executeNetwork: isolatedNetworkFixture,
    root,
    tempDirectory,
    argv: ["--execute", "--authorized", "--request-id", "4f77e691-9f40-49aa-9bc4-0be2321e2c8f", "--postdeploy-contract", "--test", "supabase/tests/dashboard_free_tier_baseline_smoke_test.sql", "--probe", "tests/probe.mjs", "--probe", consumerProbePath],
    randomBytes: () => Buffer.from("a1b2c3d4e5f6", "hex"),
    retainTempRoot: true,
    allocatePort: (() => {
      let port = 55431;
      return () => ++port;
    })(),
    executeProcess: async (invocation) => {
      calls.push(invocation);
      if (invocation.args[0] === "init") {
        await writeFile(join(capture, "baseline.sql"), "-- mutated after verification\n");
        await writeFile(join(capture, "parity.sql"), "-- mutated after verification\n");
        await writeFile(join(root, "supabase/migrations/20260814000000_candidate.sql"), "select 2;\n");
        await writeFile(join(root, "supabase/tests/dashboard_free_tier_baseline_smoke_test.sql"), "-- mutated after verification\n");
        await writeFile(join(root, "tests/probe.mjs"), "process.exit(9);\n");
        await writeFile(join(root, consumerPath), "export const parser = 'changed after snapshot';\n");
        await writeFile(schemaRepairPath, "-- mutated after verification\n");
        await writeFile(prerequisitePath, "-- mutated after verification\n");
        await writeFile(notificationSettingsPath, "-- mutated after verification\n");
        for (const prerequisite of originalContentPrerequisites) await writeFile(join(root, "supabase/migrations", prerequisite.fileName), "-- mutated after verification\n");
      }
      if (invocation.args[0] === "migration") {
        staged.baseline = (await readFile(join(invocation.cwd, "supabase/migrations/00000000000000_dashboard_free_tier_test_baseline.sql"))).equals(baseline);
        staged.schemaRepair = (await readFile(join(invocation.cwd, "supabase/migrations/00000000000001_dashboard_free_tier_test_schema_repair.sql"))).equals(originalSchemaRepair);
        staged.prerequisite = (await readFile(join(invocation.cwd, "supabase/migrations/00000000000002_dashboard_free_tier_test_prerequisites.sql"))).equals(originalPrerequisite);
      }
      if (invocation.args[0] === "test" && invocation.args.includes("supabase/tests/dashboard_free_tier_catalog_parity_test.sql")) {
        staged.parity = (await readFile(join(invocation.cwd, "supabase/tests/dashboard_free_tier_catalog_parity_test.sql"))).equals(originalParity);
        staged.smoke = (await readFile(join(invocation.cwd, "supabase/tests/dashboard_free_tier_baseline_smoke_test.sql"))).equals(originalSmoke);
      }
      if (invocation.args[0] === "migration" && staged.parity) {
        staged.migration = (await readFile(join(invocation.cwd, "supabase/migrations/20260814000000_candidate.sql"), "utf8")) === "select 1;\n";
        assert.equal((await readFile(join(invocation.cwd, "supabase/migrations/00000000000003_dashboard_free_tier_notification_settings_prerequisites.sql"))).equals(originalNotificationSettings), true);
        for (const [index, prerequisite] of originalContentPrerequisites.entries()) {
          const stagedVersion = String(index + 4).padStart(14, "0");
          assert.equal((await readFile(join(invocation.cwd, "supabase/migrations", `${stagedVersion}_${prerequisite.fileName.slice(15)}`))).equals(prerequisite.contents), true);
        }
        assert.equal(staged.parity, true, "historical prerequisites are staged only after baseline parity");
      }
      if (invocation.command === "docker") {
        staged.postdeploy = (await readFile(join(invocation.cwd, "supabase/tests/active_registration_workflow_postdeploy_readonly.sql"))).equals(originalPostdeploy);
        assert.equal(invocation.args[0], "exec");
        assert.equal(invocation.args[1], "supabase_db_tips_supabase_db_qa_a1b2c3d4e5f6");
        assert.equal(invocation.args.at(-1), originalPostdeploy.toString("utf8"));
        return { code: 0, stdout: "t\n", stderr: "" };
      }
      if (invocation.command === process.execPath) {
        if (invocation.args[0].endsWith(consumerProbePath)) {
          assert.equal((await readFile(join(invocation.cwd, consumerPath))).equals(originalConsumer), true,
            "the real consumer uses its pre-execution snapshot, not later app edits");
          assert.equal((await readFile(invocation.args[0], "utf8")), "// reviewed consumer probe\n");
        } else staged.probe = (await readFile(invocation.args[0])).equals(originalProbe);
      }
      if (invocation.args[0] === "status") return { code: 0, stdout: JSON.stringify({ DB_URL: "postgresql://postgres:postgres@127.0.0.1:55433/postgres" }), stderr: "" };
      return { code: 0, stdout: "", stderr: "" };
    },
  });
  assert.equal(result.status, "passed");
  assert.deepEqual(calls.filter((call) => call.command === "supabase" || call.command.endsWith("/supabase")).map((call) => call.args[0]), ["init", "db", "migration", "test", "migration", "test", "status", "stop"]);
  assert.equal(calls.filter((call) => call.args[0] === "stop").length, 1);
  assert.equal(calls.find((call) => call.command === process.execPath).env.TASK_LOCAL_DB_URL.includes("127.0.0.1"), true);
  assert.equal(calls.find((call) => call.command === process.execPath).env.SUPABASE_DATABASE_READ_TOKEN, undefined);
  assert.equal(
    Object.keys(calls.find((call) => call.command === "docker").env).some((key) => key.startsWith("SUPABASE_") && key !== "SUPABASE_TELEMETRY_DISABLED"),
    false,
  );
  assert.equal(calls.find((call) => call.command === "docker").env.SUPABASE_TELEMETRY_DISABLED, "1");
  assert.deepEqual(staged, { baseline: true, schemaRepair: true, prerequisite: true, parity: true, smoke: true, migration: true, postdeploy: true, probe: true });
  assert.equal(dirname(result.runtime.tempRoot), tempDirectory);
  const runtimeConfig = await readFile(result.runtime.configPath, "utf8");
  assert.match(runtimeConfig, /project_id = "tips_supabase_db_qa_a1b2c3d4e5f6"/u);
  assert.match(runtimeConfig, /\[db\]\nport = 55433\nmajor_version = 17\n/u);
  t.after(() => rm(result.runtime.tempRoot, { recursive: true, force: true }));
  await writeFile(join(capture, "baseline.sql"), baseline);
  await writeFile(join(capture, "parity.sql"), originalParity);
  await writeFile(join(root, "supabase/tests/dashboard_free_tier_baseline_smoke_test.sql"), originalSmoke);
  await writeFile(join(root, "tests/probe.mjs"), originalProbe);
  await writeFile(schemaRepairPath, originalSchemaRepair);
  await writeFile(prerequisitePath, originalPrerequisite);
  await writeFile(notificationSettingsPath, originalNotificationSettings);
  for (const prerequisite of originalContentPrerequisites) await writeFile(join(root, "supabase/migrations", prerequisite.fileName), prerequisite.contents);
  await writeFile(join(root, "supabase/migrations/20260814000000_candidate.sql"), "select 1;\n");
  const falseContractCalls = [];
  await assert.rejects(
    runIsolatedSupabaseDbTests({ executeNetwork: isolatedNetworkFixture,
      root,
      argv: ["--execute", "--authorized", "--request-id", "false-postdeploy-contract", "--postdeploy-contract"],
      allocatePort: (() => { let port = 55700; return () => ++port; })(),
      executeProcess: async (invocation) => {
        falseContractCalls.push(invocation);
        if (invocation.command === "docker") return { code: 0, stdout: "f\n", stderr: "" };
        return { code: 0, stdout: "", stderr: "" };
      },
    }),
    /isolated_supabase_db_postdeploy_contract_invalid/,
  );
  assert.equal(falseContractCalls.filter((call) => call.args[0] === "stop").length, 1);
  await writeFile(join(root, "supabase/migrations/20260814000000_candidate.sql"), "select 2;\n");
  await assert.rejects(runIsolatedSupabaseDbTests({ executeNetwork: isolatedNetworkFixture, root, argv: ["--execute", "--authorized", "--request-id", "4f77e691-9f40-49aa-9bc4-0be2321e2c8f"], executeProcess: async () => { throw new Error("must not start"); } }), /isolated_supabase_db_migration_hash_drift/);
  await writeFile(join(root, "supabase/migrations/20260814000000_candidate.sql"), "select 1;\n");
  await writeFile(schemaRepairPath, "-- drift\n");
  await assert.rejects(runIsolatedSupabaseDbTests({ executeNetwork: isolatedNetworkFixture, root, argv: ["--execute", "--authorized", "--request-id", "4f77e691-9f40-49aa-9bc4-0be2321e2c8f"], executeProcess: async () => { throw new Error("must not start"); } }), /isolated_supabase_db_schema_repair_drift/);
  await writeFile(schemaRepairPath, originalSchemaRepair);
  await writeFile(prerequisitePath, "-- drift\n");
  await assert.rejects(runIsolatedSupabaseDbTests({ executeNetwork: isolatedNetworkFixture, root, argv: ["--execute", "--authorized", "--request-id", "4f77e691-9f40-49aa-9bc4-0be2321e2c8f"], executeProcess: async () => { throw new Error("must not start"); } }), /isolated_supabase_db_prerequisite_drift/);
  await writeFile(prerequisitePath, originalPrerequisite);
  const contentPath = join(root, "supabase/migrations", originalContentPrerequisites[0].fileName);
  await writeFile(contentPath, "-- drift\n");
  await assert.rejects(runIsolatedSupabaseDbTests({ executeNetwork: isolatedNetworkFixture, root, argv: ["--execute", "--authorized", "--request-id", "content-prerequisite-drift-20260909"], executeProcess: async () => { throw new Error("must not start"); } }), /isolated_supabase_db_remote_history_hash_drift/);
  await writeFile(contentPath, originalContentPrerequisites[0].contents);
  await writeFile(notificationSettingsPath, "-- drift\n");
  await assert.rejects(runIsolatedSupabaseDbTests({ executeNetwork: isolatedNetworkFixture, root, argv: ["--execute", "--authorized", "--request-id", "registration-prerequisite-drift-20260908"], executeProcess: async () => { throw new Error("must not start"); } }), /isolated_supabase_db_notification_settings_prerequisite_drift/);
});

test("preset-owned probes stage their real entrypoints and full import closure byte-identically", async (t) => {
  const { runIsolatedSupabaseDbTests } = await import(runnerUrl.href);
  const root = await makeRepo(t);
  await configureEmptyReviewedRunnerRepo(root);
  const probes = ["tests/probe-timetable-preset-owned-dto.mjs", "tests/probe-timetable-preset-owned-concurrency.mjs"];
  const paths = [...probes,
    "tests/helpers/timetable-preset-owned-consumer.mjs", "tests/helpers/timetable-preset-lock-scope.mjs",
    "tests/helpers/ai-personal-probe-runtime.mjs", "scripts/lib/ai-agent-probe-runtime.mjs",
    "tests/helpers/rpc-query-fixture.mjs", "supabase/tests/timetable_preset_owned_placements_test.sql",
    ...["timetable-conflicts.ts", "timetable-placement-adapter.ts", "timetable-plan-contract.ts",
      "timetable-plan-interaction.ts", "timetable-plan-model.ts", "timetable-plan-placements.ts",
      "timetable-plan-recovery.ts", "timetable-plan-service.ts", "timetable-subjects.ts"].map(file => "src/features/academic/" + file),
  ];
  const original = new Map();
  for (const path of paths) {
    const bytes = await readFile(new URL("../" + path, import.meta.url));
    original.set(path, bytes); await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), bytes);
  }
  const launched = [];
  const result = await runIsolatedSupabaseDbTests({ executeNetwork: isolatedNetworkFixture,
    root, argv: ["--execute", "--authorized", "--request-id", "preset-owned-staging", ...probes.flatMap(p => ["--probe", p])],
    allocatePort: (() => { let port = 55500; return () => ++port; })(),
    executeProcess: async (invocation) => {
      if (invocation.args[0] === "init") {
        for (const path of paths) await writeFile(join(root, path), "// mutation after snapshot\n");
      }
      if (invocation.command === process.execPath) {
        const path = probes.find(p => invocation.args[0].endsWith("/" + p));
        assert.ok(path); launched.push(path);
        for (const [file, bytes] of original) {
          if (!probes.includes(file) || file === path) assert.deepEqual(await readFile(join(invocation.cwd, file)), bytes, file);
        }
      }
      if (invocation.args[0] === "status") return { code: 0, stdout: JSON.stringify({ DB_URL: "postgresql://postgres:postgres@127.0.0.1:55502/postgres" }), stderr: "" };
      return { code: 0, stdout: "", stderr: "" };
    },
  });
  assert.equal(result.status, "passed"); assert.deepEqual(launched, probes);
});

test("close proof phase probe stages its exact SQL fixture and runtime closure", async (t) => {
  const { runIsolatedSupabaseDbTests } = await import(runnerUrl.href);
  const root = await makeRepo(t);
  await configureEmptyReviewedRunnerRepo(root);
  const probe = "tests/probe-timetable-close-proof-phases.mjs";
  const paths = [probe, "scripts/fixtures/timetable-close-gateway-phases.sql",
    "tests/helpers/ai-personal-probe-runtime.mjs", "scripts/lib/ai-agent-probe-runtime.mjs"];
  const original = new Map();
  for (const path of paths) {
    const bytes = await readFile(new URL("../" + path, import.meta.url));
    original.set(path, bytes);
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), bytes);
  }
  const temp = await makeRunnerTempDirectory(t);
  const alias = join(temp, "alias");
  await mkdir(join(temp, "physical"));
  await symlink(join(temp, "physical"), alias, "dir");
  const receipt = {
    status: "passed", gatewayInvocations: 3, productFunctionsUnchanged: true,
    cases: ["stable", "committed-drift", "pure-close"].map(mode => ({ mode, rolledBack: true })),
    schedulerRestored: true, fixtureDropped: true, sessionsReaped: true,
  };
  let launched = 0;
  async function probeWith(stdout) {
    for (const [path, bytes] of original) await writeFile(join(root, path), bytes);
    return runIsolatedSupabaseDbTests({ executeNetwork: isolatedNetworkFixture,
      root, tempDirectory: alias, argv: ["--execute", "--authorized", "--request-id", "close-proof-phase-staging", "--probe", probe],
      allocatePort: (() => { let port = 55700; return () => ++port; })(),
      executeProcess: async (invocation) => {
        if (invocation.args[0] === "init") {
          for (const path of paths) await writeFile(join(root, path), "-- changed after captured input\n");
        }
        if (invocation.command === process.execPath) {
          launched++;
          assert.ok(invocation.args[0].endsWith("/" + probe));
          assert.equal(invocation.args[0], await realpath(join(invocation.cwd, probe)));
          for (const [path, bytes] of original) assert.deepEqual(await readFile(join(invocation.cwd, path)), bytes, path);
          return { code: 0, stdout, stderr: "" };
        }
        if (invocation.args[0] === "status") return { code: 0, stdout: JSON.stringify({ DB_URL: "postgresql://postgres:postgres@127.0.0.1:55702/postgres" }), stderr: "" };
        return { code: 0, stdout: "", stderr: "" };
      },
    });
  }
  const result = await probeWith(JSON.stringify(receipt));
  assert.equal(result.status, "passed");
  assert.equal(launched, 1);
  for (const stdout of ["", "not-json", "null", JSON.stringify({ ...receipt, gatewayInvocations: 0 }),
    JSON.stringify({ ...receipt, cases: [] }), JSON.stringify({ ...receipt, cases: receipt.cases.toReversed() }),
    JSON.stringify({ ...receipt, schedulerRestored: false }), JSON.stringify({ ...receipt, sessionsReaped: false })]) {
    const start = launched;
    await assert.rejects(probeWith(stdout), /isolated_supabase_db_close_proof_receipt_invalid/);
    assert.equal(launched - start, 1, "each invocation runs once");
    assert.deepEqual(await readdir(alias), []);
  }
});

test("close proof prepares the disposable database once and never launches a measurement on failed preparation", async () => {
  const { verifyCloseProofPhases } = await import("./probe-timetable-close-proof-phases.mjs");
  for (const failure of ["maintenance", "worker"]) {
    const commands = [];
    const runtime = {
      async query(sql) {
        commands.push(sql);
        if (sql.includes("'paused'")) return JSON.stringify({ paused: 1, allInactive: true });
        if (sql.startsWith("vacuum (")) {
          if (failure === "maintenance") throw new Error("maintenance failed");
          return "";
        }
        if (sql.includes("autovacuum worker")) throw new Error("worker still active");
        if (sql.startsWith("select not exists(") || sql.startsWith("select to_regnamespace(")) return "t";
        return "";
      },
      session() { assert.fail("no gateway transaction before the idle boundary"); },
    };
    await assert.rejects(verifyCloseProofPhases(runtime),
      failure === "maintenance" ? /maintenance failed/u : /worker still active/u);
    const maintenance = commands.filter(sql => sql.startsWith("vacuum ("));
    assert.deepEqual(maintenance, ["vacuum (analyze, truncate false, parallel 0);"]);
    assert.ok(commands.findIndex(sql => sql.includes("'paused'")) < commands.indexOf(maintenance[0]));
    assert.equal(commands.filter(sql => sql.includes("autovacuum worker")).length, failure === "worker" ? 1 : 0);
    assert.ok(commands.some(sql => sql.includes("active:=j.active")), "restore every job after failed setup");
    assert.ok(commands.some(sql => sql.startsWith("drop schema ")), "drop the fixture after failed setup");
    assert.ok(commands.every(sql => !/alter\s+system|pg_terminate_backend|pg_cancel_backend|autovacuum\s*=/iu.test(sql)));
  }
});

test("close proof phase guard fails on snapshot drift or an uncontrolled backend without skipping", async () => {
  const { verifyCloseProofPhases } = await import("./probe-timetable-close-proof-phases.mjs");
  const before = { readCommitted: true, otherClientOrWriterAbsent: true, status: "종강", receiptStatus: "종강",
    savedStatus: "종강", closedInTransaction: true, rosterAndWaitlistEmpty: true, receipts: 2,
    proofExists: true, baselineExists: true, baselineHashMatches: true, storedProofUnchanged: true,
    snapshotStable: true, snapshotMatchesProof: true, reads: 2, validations: 2, assertions: 2 };
  for (const [field, message] of [["snapshotMatchesProof", /gateway token snapshot already drifted/u],
    ["otherClientOrWriterAbsent", /uncontrolled backend observed.*autovacuum worker/u]]) {
    const commands = [], writes = [];
    let sessions = 0, closed = 0;
    const runtime = {
      async query(sql) {
        commands.push(sql);
        if (sql.includes("'paused'")) return JSON.stringify({ paused: 1, allInactive: true });
        if (sql.startsWith("select not exists(") || sql.startsWith("select to_regnamespace(")) return "t";
        return "";
      },
      session() {
        sessions++;
        return { write(sql) { writes.push(sql); }, end(sql) { writes.push(sql); },
          async line(pattern) { return pattern.exec("BEFORE:" + JSON.stringify({ ...before, [field]: false,
            otherBackendCounts: [{ backend_type: "autovacuum worker", client_kind: "other", count: 1 }] })); },
          complete: Promise.resolve({ code: 0, signal: null }) };
      },
      async closeSessions() { closed++; },
      requireComplete() { assert.fail("failed guard must not reach successful completion"); },
    };
    await assert.rejects(verifyCloseProofPhases(runtime), message);
    assert.equal(commands.filter(sql => sql.startsWith("vacuum (")).length, 1);
    const [idle] = commands.filter(sql => sql.includes("autovacuum worker"));
    assert.match(idle, /pg_stat_clear_snapshot\(\)/u);
    assert.match(idle, /clock_timestamp\(\) >=/u);
    assert.match(idle, /raise exception/u);
    assert.equal(sessions, 1); assert.equal(closed, 1);
    assert.ok(writes.includes("rollback;\n"));
    assert.ok(!writes.some(sql => sql.includes("set constraints all immediate")));
    assert.ok(commands.some(sql => sql.includes("active:=j.active")), "restore jobs after guard failure");
    assert.ok(commands.some(sql => sql.startsWith("drop schema ")), "discard fixture after guard failure");
  }
});

test("public memo probe imports its staged real consumers before the owned SQL boundary", async (t) => {
  const { runIsolatedSupabaseDbTests } = await import(runnerUrl.href);
  const { AI_SOURCE_CLOSURE } = await import("../scripts/lib/ai-producer-receipt.mjs");
  const root = await makeRepo(t);
  await configureEmptyReviewedRunnerRepo(root);
  const probe = "tests/probe-public-class-memo-dto.mjs";
  for (const path of [probe, "supabase/tests/class_public_memo_test.sql", ...AI_SOURCE_CLOSURE.filter(path => path.startsWith("src/"))]) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), await readFile(new URL("../" + path, import.meta.url)));
  }
  let reachedSqlBoundary = 0;
  const result = await runIsolatedSupabaseDbTests({ executeNetwork: isolatedNetworkFixture,
    root, argv: ["--execute", "--authorized", "--request-id", "public-memo-staging", "--probe", probe],
    allocatePort: (() => { let port = 55600; return () => ++port; })(),
    executeProcess: async (invocation) => {
      if (invocation.command === process.execPath) {
        // Execute the real probe's imports, but never start Docker, SQL or fetch.
        const child = spawnSync(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e", `
          import assert from "node:assert/strict";
          import { registerHooks } from "node:module";
          import { pathToFileURL } from "node:url";
          globalThis.fetch = () => { throw new Error("unexpected_network"); };
          const stop = "data:text/javascript," + encodeURIComponent('export function spawn() { throw new Error("public_memo_owned_db_boundary"); }');
          registerHooks({ resolve(specifier, context, next) {
            return specifier === "node:child_process" ? { url: stop, shortCircuit: true } : next(specifier, context);
          } });
          await assert.rejects(import(pathToFileURL(process.argv[1]).href), /^Error: public_memo_owned_db_boundary$/);
        `, invocation.args[0]], { cwd: invocation.cwd, env: invocation.env, encoding: "utf8", timeout: 10_000 });
        assert.equal(child.status, 0, child.stderr || child.error?.message);
        const helper = "src/features/management/class-close-write-deadline.ts";
        assert.deepEqual(await readFile(join(invocation.cwd, helper)), await readFile(join(root, helper)));
        reachedSqlBoundary += 1;
      }
      if (invocation.args[0] === "status") return { code: 0, stdout: JSON.stringify({ DB_URL: "postgresql://postgres:postgres@127.0.0.1:55602/postgres" }), stderr: "" };
      return { code: 0, stdout: "", stderr: "" };
    },
  });
  assert.equal(result.status, "passed");
  assert.equal(reachedSqlBoundary, 1);
});

test("runner stages each requested SQL file after init and before target pgtap", async (t) => {
  const { runIsolatedSupabaseDbTests, sha256 } = await import(runnerUrl.href);
  const root = await makeRepo(t);
  const baseline = await readFile(join(root, "supabase/test-baselines/dashboard-free-tier-v1.sql"));
  const catalog = JSON.stringify({ captureStatus: "reviewed", originMainSha: "fad56ae59f6b5ec6999e3232bbe68e4c1d26b101", serverMajor: 17, migrationLedger: [], catalog: [] });
  await writeFile(join(root, "supabase/test-baselines/dashboard-free-tier-origin-main-catalog.json"), catalog);
  await mkdir(join(root, "supabase/migrations"), { recursive: true });
  await mkdir(join(root, "supabase/tests"), { recursive: true });
  await writeFile(join(root, "supabase/tests/target_test.sql"), "select 1;\n");
  await writeFile(join(root, "supabase/test-baselines/dashboard-free-tier-v1.manifest.json"), JSON.stringify({ baselineVersion: "dashboard-free-tier-v1", originMainSha: "fad56ae59f6b5ec6999e3232bbe68e4c1d26b101", baselineSha256: sha256(baseline), catalogSha256: sha256(catalog), requiredObjectSignatures: [], orderedNewMigrations: [] }));
  await activateCanonicalBaseline(root);
  let sawTarget = false;
  await runIsolatedSupabaseDbTests({ executeNetwork: isolatedNetworkFixture,
    root,
    argv: ["--execute", "--authorized", "--request-id", "97f77e69-9f40-49aa-9bc4-0be2321e2c8f", "--test", "supabase/tests/target_test.sql"],
    allocatePort: (() => { let port = 55500; return () => ++port; })(),
    executeProcess: async (invocation) => {
      if (invocation.args[0] === "test" && invocation.args.includes("supabase/tests/target_test.sql")) {
        sawTarget = (await readFile(join(invocation.cwd, "supabase/tests/target_test.sql"), "utf8")) === "select 1;\n";
      }
      if (invocation.args[0] === "status") return { code: 0, stdout: JSON.stringify({ DB_URL: "postgresql://postgres:postgres@127.0.0.1:55502/postgres" }), stderr: "" };
      return { code: 0, stdout: "", stderr: "" };
    },
  });
  assert.equal(sawTarget, true);
  await assert.rejects(runIsolatedSupabaseDbTests({ executeNetwork: isolatedNetworkFixture, root, argv: ["--execute", "--authorized", "--request-id", "98f77e69-9f40-49aa-9bc4-0be2321e2c8f", "--test", "supabase/tests/missing_test.sql"], allocatePort: (() => { let port = 55600; return () => ++port; })(), executeProcess: async () => ({ code: 0, stdout: "", stderr: "" }) }), /isolated_supabase_db_target_missing/);
});

test("runner lints the reviewed head after migration application with one injected Supabase executable", async (t) => {
  const { runIsolatedSupabaseDbTests, sha256 } = await import(runnerUrl.href);
  const root = await makeRepo(t);
  const baseline = await readFile(join(root, "supabase/test-baselines/dashboard-free-tier-v1.sql"));
  const catalog = JSON.stringify({ captureStatus: "reviewed", originMainSha: "fad56ae59f6b5ec6999e3232bbe68e4c1d26b101", serverMajor: 17, migrationLedger: [], catalog: [] });
  await writeFile(join(root, "supabase/test-baselines/dashboard-free-tier-origin-main-catalog.json"), catalog);
  await mkdir(join(root, "supabase/migrations"), { recursive: true });
  await mkdir(join(root, "supabase/tests"), { recursive: true });
  await writeFile(join(root, "supabase/migrations/20260814000000_review_head.sql"), "select 1;\n");
  await writeFile(join(root, "supabase/tests/target_test.sql"), "select 1;\n");
  await writeFile(join(root, "supabase/test-baselines/dashboard-free-tier-v1.manifest.json"), JSON.stringify({ baselineVersion: "dashboard-free-tier-v1", originMainSha: "fad56ae59f6b5ec6999e3232bbe68e4c1d26b101", baselineSha256: sha256(baseline), catalogSha256: sha256(catalog), requiredObjectSignatures: [], orderedNewMigrations: [{ fileName: "20260814000000_review_head.sql", status: "final", sha256: sha256("select 1;\n") }] }));
  await activateCanonicalBaseline(root);

  const calls = [];
  await runIsolatedSupabaseDbTests({ executeNetwork: isolatedNetworkFixture,
    root,
    argv: ["--execute", "--authorized", "--request-id", "97f77e69-9f40-49aa-9bc4-0be2321e2c8f", "--review-head", "--lint", "--test", "supabase/tests/target_test.sql"],
    supabasePath: "/fixture/bin/supabase",
    allocatePort: (() => { let port = 55700; return () => ++port; })(),
    executeProcess: async (invocation) => {
      calls.push(invocation);
      if (invocation.args[0] === "status") return { code: 0, stdout: JSON.stringify({ DB_URL: "postgresql://postgres:postgres@127.0.0.1:55702/postgres" }), stderr: "" };
      return { code: 0, stdout: "", stderr: "" };
    },
  });

  const supabaseCalls = calls.filter((call) => call.command !== process.execPath);
  assert.ok(supabaseCalls.every((call) => call.command === "/fixture/bin/supabase"));
  const migrationIndex = calls.findIndex((call) => call.args[0] === "migration");
  const lintIndex = calls.findIndex((call) => call.args[0] === "db" && call.args[1] === "lint");
  const focusedPgTapIndex = calls.findIndex((call) => call.args[0] === "test" && call.args.includes("supabase/tests/target_test.sql"));
  assert.ok(migrationIndex < lintIndex && lintIndex < focusedPgTapIndex);
  assert.deepEqual(calls[lintIndex].args.slice(0, 7), ["db", "lint", "--local", "--workdir", calls[lintIndex].cwd, "--fail-on", "error"]);
});

test("runner removes its temp root when port allocation fails before runtime return", async (t) => {
  const { runIsolatedSupabaseDbTests } = await import(runnerUrl.href);
  const root = await makeRepo(t);
  await configureEmptyReviewedRunnerRepo(root);
  const requestId = "allocation-failure-cleanup-fixture";
  const tempDirectory = await makeRunnerTempDirectory(t);
  const tempRoot = join(tempDirectory, `tips-supabase-db-qa-${requestId}`);
  const logs = [];
  let allocationCount = 0;
  await assert.rejects(
    runIsolatedSupabaseDbTests({ executeNetwork: isolatedNetworkFixture,
      root,
      argv: ["--execute", "--authorized", "--request-id", requestId],
      tempDirectory,
      retainTempRoot: true,
      allocatePort: async () => {
        allocationCount += 1;
        if (allocationCount === 2) throw new Error("fixture_port_allocation_failed");
        return 55801;
      },
      executeProcess: async () => { throw new Error("process_must_not_run"); },
      log: (entry) => logs.push(JSON.parse(entry)),
    }),
    /fixture_port_allocation_failed/,
  );
  await assert.rejects(lstat(tempRoot), (error) => error?.code === "ENOENT");
  assert.deepEqual(logs.at(-1), {
    cleanup: "succeeded",
    stop: "not_required",
    network: "not_required",
    tempRoot: "removed",
  });
});

test("runner reports successful temp-root cleanup when Supabase init fails", async (t) => {
  const { runIsolatedSupabaseDbTests } = await import(runnerUrl.href);
  const root = await makeRepo(t);
  await configureEmptyReviewedRunnerRepo(root);
  const requestId = "init-failure-cleanup-fixture";
  const tempDirectory = await makeRunnerTempDirectory(t);
  const tempRoot = join(tempDirectory, `tips-supabase-db-qa-${requestId}`);
  const logs = [];
  await assert.rejects(
    runIsolatedSupabaseDbTests({ executeNetwork: isolatedNetworkFixture,
      root,
      argv: ["--execute", "--authorized", "--request-id", requestId],
      tempDirectory,
      allocatePort: (() => { let port = 55820; return () => ++port; })(),
      executeProcess: async (invocation) => {
        assert.equal(invocation.args[0], "init");
        return { code: 61, stdout: "", stderr: "fixture init failed; postgresql://postgres:local-secret@127.0.0.1/postgres; token=sbp_local-secret; SUPABASE_ACCESS_TOKEN=plain-secret; SUPABASE_SERVICE_ROLE_KEY=role-secret; DB_PASSWORD=db-secret; Authorization: Bearer bearer-secret; {\"SUPABASE_API_KEY\":\"json-secret\",\"authorization\":\"Bearer json-bearer\"}; https://example.invalid/?api_key=query-secret" };
      },
      log: (entry) => logs.push(JSON.parse(entry)),
    }),
    /isolated_supabase_db_child_failed/,
  );
  await assert.rejects(lstat(tempRoot), (error) => error?.code === "ENOENT");
  assert.deepEqual(logs.at(-2), {
    event: "isolated_supabase_db_child_failed",
    step: "init",
    exitCode: 61,
    stdout: "",
    stderr: "fixture init failed; postgresql://[redacted]@127.0.0.1/postgres; token=[redacted]; SUPABASE_ACCESS_TOKEN=[redacted]; SUPABASE_SERVICE_ROLE_KEY=[redacted]; DB_PASSWORD=[redacted]; Authorization: [redacted]; {\"SUPABASE_API_KEY\":\"[redacted]\",\"authorization\":\"[redacted]\"}; https://example.invalid/?api_key=[redacted]",
  });
  assert.deepEqual(logs.at(-1), {
    cleanup: "succeeded",
    stop: "not_required",
    network: "not_required",
    tempRoot: "removed",
  });
});

test("runner retains its temp root after Supabase init failure only when requested", async (t) => {
  const { runIsolatedSupabaseDbTests } = await import(runnerUrl.href);
  const root = await makeRepo(t);
  await configureEmptyReviewedRunnerRepo(root);
  const requestId = "init-failure-retained-fixture";
  const tempDirectory = await makeRunnerTempDirectory(t);
  const tempRoot = join(tempDirectory, `tips-supabase-db-qa-${requestId}`);
  const logs = [];
  await assert.rejects(
    runIsolatedSupabaseDbTests({ executeNetwork: isolatedNetworkFixture,
      root,
      argv: ["--execute", "--authorized", "--request-id", requestId],
      tempDirectory,
      retainTempRoot: true,
      allocatePort: (() => { let port = 55840; return () => ++port; })(),
      executeProcess: async (invocation) => {
        assert.equal(invocation.args[0], "init");
        return { code: 61, stdout: "", stderr: "fixture init failed" };
      },
      log: (entry) => logs.push(JSON.parse(entry)),
    }),
    /isolated_supabase_db_child_failed/,
  );
  assert.equal((await lstat(tempRoot)).isDirectory(), true);
  assert.deepEqual(logs.at(-1), {
    cleanup: "not_required",
    stop: "not_required",
    network: "not_required",
    tempRoot: "retained",
  });
});

test("runner reports a nonzero Supabase stop as cleanup failure and cannot return passed", async (t) => {
  const { runIsolatedSupabaseDbTests } = await import(runnerUrl.href);
  const root = await makeRepo(t);
  await configureEmptyReviewedRunnerRepo(root);
  const logs = [];
  await assert.rejects(
    runIsolatedSupabaseDbTests({ executeNetwork: isolatedNetworkFixture,
      root,
      argv: ["--execute", "--authorized", "--request-id", "nonzero-stop-cleanup-fixture"],
      allocatePort: (() => { let port = 55900; return () => ++port; })(),
      executeProcess: async (invocation) => {
        if (invocation.args[0] === "status") {
          return { code: 0, stdout: JSON.stringify({ DB_URL: "postgresql://postgres:postgres@127.0.0.1:55902/postgres" }), stderr: "" };
        }
        if (invocation.args[0] === "stop") return { code: 73, stdout: "", stderr: "fixture stop failed" };
        return { code: 0, stdout: "", stderr: "" };
      },
      log: (entry) => logs.push(JSON.parse(entry)),
    }),
    /isolated_supabase_db_cleanup_failed/,
  );
  assert.deepEqual(logs.at(-1), {
    cleanup: "failed",
    stop: "failed",
    network: "succeeded",
    tempRoot: "removed",
  });
});

test("cleanup failure is logged without masking an earlier execution failure", async (t) => {
  const { runIsolatedSupabaseDbTests } = await import(runnerUrl.href);
  const root = await makeRepo(t);
  await configureEmptyReviewedRunnerRepo(root);
  const logs = [];
  await assert.rejects(
    runIsolatedSupabaseDbTests({ executeNetwork: isolatedNetworkFixture,
      root,
      argv: ["--execute", "--authorized", "--request-id", "primary-and-cleanup-failure-fixture"],
      allocatePort: (() => { let port = 56000; return () => ++port; })(),
      executeProcess: async (invocation) => {
        if (invocation.args[0] === "db" && invocation.args[1] === "start") {
          return { code: 66, stdout: "", stderr: "fixture primary failure" };
        }
        if (invocation.args[0] === "stop") return { code: 73, stdout: "", stderr: "fixture stop failed" };
        return { code: 0, stdout: "", stderr: "" };
      },
      log: (entry) => logs.push(JSON.parse(entry)),
    }),
    (error) => error?.message === "isolated_supabase_db_child_failed",
  );
  assert.deepEqual(logs.at(-2), {
    event: "isolated_supabase_db_child_failed",
    step: "db start",
    exitCode: 66,
    stdout: "",
    stderr: "fixture primary failure",
  });
  assert.deepEqual(logs.at(-1), {
    cleanup: "failed",
    stop: "failed",
    network: "succeeded",
    tempRoot: "removed",
  });
});

test("incomplete required catalog kinds and a post-rename publication failure leave active pointer unchanged", async (t) => {
  const { captureDashboardFreeTierCatalog } = await import(captureUrl.href);
  const root = await makeRepo(t);
  await writeCaptureScope(root);
  const originMainSha = "a".repeat(40);
  const argv = ["--mode", "execute", "--authorized", "--request-id", "4f77e691-9f40-49aa-9bc4-0be2321e2c8f", "--origin-main-sha", originMainSha, "--scope", "scripts/fixtures/dashboard-free-tier-baseline-scope.json", "--catalog", "supabase/test-baselines/dashboard-free-tier-origin-main-catalog.json", "--baseline", "supabase/test-baselines/dashboard-free-tier-v1.sql", "--parity-test", "supabase/tests/dashboard_free_tier_catalog_parity_test.sql"];
  const env = { SUPABASE_DATABASE_READ_TOKEN: "sbp_only-read-secret", SUPABASE_PROJECT_REF: "abcdefghijklmnopqrst", TASK_ORIGIN_MAIN_SHA: originMainSha };
  const payload = { serverMajor: 17, migrationLedger: [{ version: "20260813093446", statements: ["select 1;"], name: "registration_observation_legacy_schedule_slot_catalogs" }], catalog: [{ objectKind: "table", schema: "public", identity: "classes", definition: "create table public.classes (id text primary key)" }] };
  await assert.rejects(captureDashboardFreeTierCatalog({ root, argv, env, gitOriginMainSha: async () => originMainSha, fetch: async () => new Response(JSON.stringify(payload), { status: 201 }) }), /dashboard_free_tier_catalog_incomplete/);
  const pointer = join(root, "supabase/test-baselines/dashboard-free-tier-v1.active.json");
  await writeFile(pointer, JSON.stringify({ captureId: "prior" }));
  await assert.rejects(captureDashboardFreeTierCatalog({ root, argv, env, gitOriginMainSha: async () => originMainSha, afterStageRename: async ({ final }) => { assert.match(final, /dashboard-free-tier-v1-captures\/[a-f0-9]{16}$/u); throw new Error("publish_failure"); }, fetch: async () => new Response(JSON.stringify({ ...payload, catalog: completeCatalogFixture() }), { status: 201 }) }), /publish_failure/);
  assert.deepEqual(JSON.parse(await readFile(pointer, "utf8")), { captureId: "prior" });
});

test("canonical artifact publication rolls back earlier files when a later rename fails", async (t) => {
  const { captureDashboardFreeTierCatalog } = await import(captureUrl.href);
  const root = await makeRepo(t);
  await writeCaptureScope(root);
  const originMainSha = "c".repeat(40);
  const catalogPath = join(root, "supabase/test-baselines/dashboard-free-tier-origin-main-catalog.json");
  const baselinePath = join(root, "supabase/test-baselines/dashboard-free-tier-v1.sql");
  const pointerPath = join(root, "supabase/test-baselines/dashboard-free-tier-v1.active.json");
  const priorCatalog = await readFile(catalogPath, "utf8");
  await rm(baselinePath);
  await mkdir(baselinePath);
  await writeFile(join(baselinePath, "sentinel"), "keep\n");
  await writeFile(pointerPath, JSON.stringify({ captureId: "prior" }));
  await assert.rejects(captureDashboardFreeTierCatalog({
    root,
    argv: ["--mode", "execute", "--authorized", "--request-id", "5f77e691-9f40-49aa-9bc4-0be2321e2c8f", "--origin-main-sha", originMainSha, "--scope", "scripts/fixtures/dashboard-free-tier-baseline-scope.json", "--catalog", "supabase/test-baselines/dashboard-free-tier-origin-main-catalog.json", "--baseline", "supabase/test-baselines/dashboard-free-tier-v1.sql", "--parity-test", "supabase/tests/dashboard_free_tier_catalog_parity_test.sql"],
    env: { SUPABASE_DATABASE_READ_TOKEN: "sbp_only-read-secret", SUPABASE_PROJECT_REF: "abcdefghijklmnopqrst", TASK_ORIGIN_MAIN_SHA: originMainSha },
    gitOriginMainSha: async () => originMainSha,
    fetch: async () => new Response(JSON.stringify({ serverMajor: 17, migrationLedger: [{ version: "20260813093446", statements: ["select 1;"], name: "registration_observation_legacy_schedule_slot_catalogs" }], catalog: completeCatalogFixture() }), { status: 201 }),
  }));
  assert.equal(await readFile(catalogPath, "utf8"), priorCatalog);
  assert.equal(await readFile(join(baselinePath, "sentinel"), "utf8"), "keep\n");
  assert.deepEqual(JSON.parse(await readFile(pointerPath, "utf8")), { captureId: "prior" });
});

test("canonical publication reports rollback failure and never advances the active capture", async (t) => {
  const { publishDashboardFreeTierCapture } = await import(captureUrl.href);
  const root = await mkdtemp(join(tmpdir(), "tips-dashboard-publish-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const stage = join(root, "stage"); const final = join(root, "captures", "a".repeat(16));
  const active = join(root, "active.json");
  const artifactTargets = { catalog: join(root, "catalog.json"), baseline: join(root, "baseline.sql"), parityTest: join(root, "parity.sql") };
  await mkdir(stage, { recursive: true });
  await writeFile(active, JSON.stringify({ captureSetVersion: 1, captureId: "b".repeat(16), artifactPaths: {} }));
  for (const target of Object.values(artifactTargets)) await writeFile(target, "prior\n");
  const injectedRename = async (source, target) => {
    if (source.includes(".tmp-") && target === artifactTargets.baseline) throw new Error("replacement_failed");
    if (source.includes(".restore-") && target === artifactTargets.catalog) throw new Error("rollback_failed");
    await rename(source, target);
  };
  await assert.rejects(
    publishDashboardFreeTierCapture({ stage, final, active, captureId: "a".repeat(16), artifactPaths: {}, artifactTargets, artifacts: { catalog: "new catalog\n", baseline: "new baseline\n", parity: "new parity\n" }, renameFile: injectedRename }),
    (error) => error instanceof AggregateError && error.message === "dashboard_free_tier_catalog_publication_and_rollback_failed" && error.errors.some((entry) => entry.message === "rollback_failed"),
  );
  assert.equal(JSON.parse(await readFile(active, "utf8")).captureId, "b".repeat(16));
});

test("fixed read-only capture statement enumerates every scoped catalog kind without raw definition output", async () => {
  const { dashboardFreeTierCatalogStatement } = await import(captureUrl.href);
  const statement = dashboardFreeTierCatalogStatement();
  for (const catalog of ["pg_roles", "pg_namespace", "pg_type", "pg_class", "pg_attrdef", "pg_constraint", "pg_index", "pg_proc", "pg_policy", "pg_trigger", "pg_default_acl", "aclexplode"]) {
    assert.match(statement, new RegExp(catalog));
  }
  for (const kind of ["role", "schema", "type", "sequence", "table", "default", "constraint", "index", "function", "rls", "policy", "grant", "trigger"]) assert.match(statement, new RegExp(`'${kind}'`));
  assert.match(statement, /'fingerprint',\s*scoped_catalog\.fingerprint::text/u);
  assert.match(statement, /allowed_relations/u);
  assert.doesNotMatch(statement, /'definition',\s*scoped_catalog/u);
  assert.match(statement, /begin read only/u);
  assert.match(statement, /migration_row\.statements/u);
  assert.doesNotMatch(statement, /statements_sha256/u);
  assert.doesNotMatch(statement, /dashboard_private\.continuous_class_schedule_hash_v1/u);
});

test("PostgreSQL trigger capture and parity follow name order across the full BEFORE UPDATE group", async (t) => {
  const { buildDashboardFreeTierParitySql, dashboardFreeTierCatalogStatement } = await import(captureUrl.href);
  await withPostgres17(t, ({ psql }) => {
    const setup = psql(`
      create table public.classes(id bigint);
      create function public.trigger_fixture() returns trigger language plpgsql as $$ begin return new; end $$;
      create trigger z_last before update on public.classes for each row execute function public.trigger_fixture();
      create trigger a_first before update on public.classes for each row execute function public.trigger_fixture();
    `);
    assert.equal(setup.status, 0, setup.stderr);
    const result = psql(dashboardFreeTierCatalogStatement());
    assert.equal(result.status, 0, result.stderr);
    const payload = JSON.parse(result.stdout.trim());
    const triggers = payload.catalog.filter((entry) => entry.objectKind === "trigger");
    assert.deepEqual(triggers.map((entry) => entry.identity), [
      "classes.before.update.01.a_first",
      "classes.before.update.02.z_last",
    ]);
    assert.deepEqual(triggers.map((entry) => JSON.parse(entry.fingerprint).order), [1, 2]);
    const parityCatalog = triggers.map((entry) => ({ ...entry, definitionSha256: createHash("sha256").update(entry.fingerprint).digest("hex") }));
    const parity = psql(`set search_path to public, extensions, pg_catalog;\n${buildDashboardFreeTierParitySql(parityCatalog)}`);
    assert.equal(parity.status, 0, parity.stderr);
    assert.equal((parity.stdout.match(/^ok /gmu) || []).length, 2, parity.stdout);
  });
});

test("PostgreSQL 17 restricted catalog reader executes the fixed statement against the real migration shape", async (t) => {
  const { dashboardFreeTierCatalogStatement, normalizeDashboardFunctionIdentity } = await import(captureUrl.href);
  await withPostgres17(t, ({ psql }) => {
    const seeded = psql("insert into supabase_migrations.schema_migrations(version, statements, name) values ('20260813093446', array['select 1;', 'select 2;'], 'fixture');");
    assert.equal(seeded.status, 0, seeded.stderr);
    const result = psql(`set role catalog_reader;\n${dashboardFreeTierCatalogStatement()}`);
    assert.equal(result.status, 0, result.stderr);
    const rows = result.stdout.trim().split("\n").filter(Boolean);
    assert.equal(rows.length, 1);
    const payload = JSON.parse(rows[0]);
    assert.equal(payload.serverMajor, 17);
    assert.deepEqual(payload.migrationLedger, [{ version: "20260813093446", statements: ["select 1;", "select 2;"], name: "fixture" }]);
    assert.ok(Array.isArray(payload.catalog));
    assert.ok(payload.catalog.some((entry) => entry.objectKind === "function" && entry.identity === "get_dashboard_conflict_sources_v1(date,date)"));
    const identity = psql("select proname || '(' || pg_catalog.pg_get_function_identity_arguments(oid) || ')' from pg_catalog.pg_proc where oid = 'public.get_dashboard_conflict_sources_v1(date,date)'::regprocedure;");
    assert.equal(identity.status, 0, identity.stderr);
    assert.equal(identity.stdout.trim(), "get_dashboard_conflict_sources_v1(p_date_from date, p_date_to date)");
    assert.equal(normalizeDashboardFunctionIdentity(identity.stdout.trim()), "get_dashboard_conflict_sources_v1(date,date)");
  });
});

test("function identities canonicalize named and unnamed arguments but reject different types", async () => {
  const { normalizeDashboardFreeTierCatalog, normalizeDashboardFunctionIdentity } = await import(captureUrl.href);
  assert.equal(normalizeDashboardFunctionIdentity("get_dashboard_conflict_sources_v1(date, date)"), "get_dashboard_conflict_sources_v1(date,date)");
  assert.equal(normalizeDashboardFunctionIdentity("get_dashboard_conflict_sources_v1(date,date)"), "get_dashboard_conflict_sources_v1(date,date)");
  assert.equal(normalizeDashboardFunctionIdentity("get_dashboard_conflict_sources_v1(p_date_from date, p_date_to date)"), "get_dashboard_conflict_sources_v1(date,date)");
  assert.equal(normalizeDashboardFunctionIdentity("example(IN p_value double precision, VARIADIC p_tags text[] )"), "example(double precision,text[])");
  const scope = captureScopeFixture(["public.get_dashboard_conflict_sources_v1(date,date)"]);
  const spaced = completeCatalogFixture("get_dashboard_conflict_sources_v1(date, date)");
  const normalized = normalizeDashboardFreeTierCatalog(spaced, scope);
  assert.equal(normalized.find((entry) => entry.objectKind === "function").identity, "get_dashboard_conflict_sources_v1(date,date)");
  assert.throws(
    () => normalizeDashboardFreeTierCatalog(completeCatalogFixture("get_dashboard_conflict_sources_v1(timestamp,date)"), scope),
    /dashboard_free_tier_catalog_scope_drift/,
  );
});

test("catalog normalization hashes schema fingerprints without treating ordinary type and column names as leaked values", async () => {
  const { normalizeDashboardFreeTierCatalog } = await import(captureUrl.href);
  const scope = captureScopeFixture();
  const fingerprint = JSON.stringify({
    columns: [
      { name: "phone", type: "text", notNull: false },
      { name: "token_hash", type: "uuid", notNull: true },
    ],
    acl: null,
  });
  const fixture = completeCatalogFixture().map((entry) => (
    entry.objectKind === "table"
      ? { objectKind: entry.objectKind, schema: entry.schema, identity: entry.identity, fingerprint }
      : entry
  ));

  const normalized = normalizeDashboardFreeTierCatalog(fixture, scope);
  const table = normalized.find((entry) => entry.objectKind === "table" && entry.identity === "classes");
  assert.equal(table.definition, null);
  assert.equal(table.definitionSha256, createHash("sha256").update(fingerprint).digest("hex"));

  assert.throws(
    () => normalizeDashboardFreeTierCatalog(
      completeCatalogFixture().map((entry) => (
        entry.objectKind === "table" ? { ...entry, definition: "create table public.classes(secret_token text)" } : entry
      )),
      scope,
    ),
    /dashboard_free_tier_catalog_scope_drift/,
  );
});

test("catalog normalization scopes view fingerprints separately from tables", async () => {
  const { normalizeDashboardFreeTierCatalog } = await import(captureUrl.href);
  const scope = {
    version: 1,
    schemas: [],
    relations: [],
    views: ["public.ops_registration_appointment_calendar"],
    types: [],
    sequences: [],
    collations: [],
    functions: [],
    roles: [],
    triggerTables: [],
    requiredKinds: ["view"],
    forbiddenTerms: ["secret"],
  };
  const fingerprint = JSON.stringify({ definition: " SELECT 1 AS id;", options: ["security_invoker=true"], acl: null });

  const normalized = normalizeDashboardFreeTierCatalog([{
    objectKind: "view",
    schema: "public",
    identity: "ops_registration_appointment_calendar",
    fingerprint,
  }], scope);
  assert.equal(normalized[0].definition, null);
  assert.equal(normalized[0].definitionSha256, createHash("sha256").update(fingerprint).digest("hex"));

  assert.throws(
    () => normalizeDashboardFreeTierCatalog([{
      objectKind: "view",
      schema: "public",
      identity: "unreviewed_view",
      fingerprint,
    }], scope),
    /dashboard_free_tier_catalog_scope_drift/,
  );
});

test("reviewed capture builds the replay baseline from exact production migration ledger statements", async (t) => {
  const { captureDashboardFreeTierCatalog } = await import(captureUrl.href);
  const root = await makeRepo(t);
  await writeCaptureScope(root);
  const originMainSha = "d".repeat(40);
  await captureDashboardFreeTierCatalog({
    root,
    argv: ["--mode", "execute", "--authorized", "--request-id", "ledger-baseline-capture", "--origin-main-sha", originMainSha, "--scope", "scripts/fixtures/dashboard-free-tier-baseline-scope.json", "--catalog", "supabase/test-baselines/dashboard-free-tier-origin-main-catalog.json", "--baseline", "supabase/test-baselines/dashboard-free-tier-v1.sql", "--parity-test", "supabase/tests/dashboard_free_tier_catalog_parity_test.sql"],
    env: { SUPABASE_DATABASE_READ_TOKEN: "sbp_only-read-secret", SUPABASE_PROJECT_REF: "abcdefghijklmnopqrst", TASK_ORIGIN_MAIN_SHA: originMainSha },
    gitOriginMainSha: async () => originMainSha,
    fetch: async () => new Response(JSON.stringify({
      serverMajor: 17,
      migrationLedger: [
        { version: "20260813000000", statements: ["create table public.from_ledger(id bigint)"], name: "from_ledger" },
        { version: "20260813000001", statements: ["alter table public.from_ledger add column note text"], name: "from_ledger_note" },
      ],
      catalog: completeCatalogFixture(),
    }), { status: 201 }),
  });

  const baseline = await readFile(join(root, "supabase/test-baselines/dashboard-free-tier-v1.sql"), "utf8");
  assert.equal(baseline, "create table public.from_ledger(id bigint);\nalter table public.from_ledger add column note text;\ndrop policy if exists \"authenticated_select\" on public.\"classes\";\ncreate policy \"authenticated_select\" on public.\"classes\" as permissive for select to \"authenticated\" using (true);\n");
  assert.doesNotMatch(baseline, /create table public\.classes/u);
});

test("reviewed capture retains schema-qualified dynamic DDL that prepares a later migration", async (t) => {
  const { captureDashboardFreeTierCatalog } = await import(captureUrl.href);
  const root = await makeRepo(t);
  await writeCaptureScope(root);
  const originMainSha = "8".repeat(40);
  const dynamicPreparation = "do $$ begin execute pg_catalog.format('alter table public.classes drop constraint %I', 'classes_outcome_check'); end $$";
  const temporaryGate = "do $$ begin execute pg_catalog.format('alter table pg_temp.capture_gate add constraint gate_check %s', 'check (value is not null)'); end $$";
  await captureDashboardFreeTierCatalog({
    root,
    argv: ["--mode", "execute", "--authorized", "--request-id", "dynamic-ddl-replay", "--origin-main-sha", originMainSha, "--scope", "scripts/fixtures/dashboard-free-tier-baseline-scope.json", "--catalog", "supabase/test-baselines/dashboard-free-tier-origin-main-catalog.json", "--baseline", "supabase/test-baselines/dashboard-free-tier-v1.sql", "--parity-test", "supabase/tests/dashboard_free_tier_catalog_parity_test.sql"],
    env: { SUPABASE_DATABASE_READ_TOKEN: "sbp_only-read-secret", SUPABASE_PROJECT_REF: "abcdefghijklmnopqrst", TASK_ORIGIN_MAIN_SHA: originMainSha },
    gitOriginMainSha: async () => originMainSha,
    fetch: async () => new Response(JSON.stringify({ serverMajor: 17, migrationLedger: [{ version: "20260816000000", statements: [dynamicPreparation, temporaryGate], name: "dynamic_ddl_preparation" }], catalog: completeCatalogFixture() }), { status: 201 }),
  });
  const baseline = await readFile(join(root, "supabase/test-baselines/dashboard-free-tier-v1.sql"), "utf8");
  assert.match(baseline, /execute pg_catalog\.format\('alter table public\.classes drop constraint %I'/u);
  assert.doesNotMatch(baseline, /alter table pg_temp\.capture_gate/u);
});

test("reviewed capture rejects a DO block that mixes replayable DDL with data mutation", async (t) => {
  const { captureDashboardFreeTierCatalog } = await import(captureUrl.href);
  const cases = [
    "do $$ begin execute 'alter table public.classes drop constraint if exists classes_guard'; update public.classes set status = status; end $$",
    "do $$ declare v_sql text := 'update public.classes set status = status'; begin execute 'alter table public.classes drop constraint if exists classes_guard'; execute v_sql; end $$",
    "do $$ begin execute 'alter table public.classes drop constraint if exists classes_guard'; execute $data$update public.classes set status = status$data$; end $$",
    "do $$ begin execute 'alter table public.classes drop constraint if exists classes_guard'; with changed as (select id from public.classes) update public.classes set status = status from changed where classes.id = changed.id; end $$",
    "do $$ declare changed record; begin execute 'alter table public.classes drop constraint if exists classes_guard'; for changed in execute 'update public.classes set status = status returning id' loop null; end loop; end $$",
    "do $$ begin execute pg_catalog.format('alter table public.classes %s', public.mutating_fragment()); end $$",
    "do $$ begin execute 'alter table public.classes drop constraint if exists classes_guard' using public.mutating_fragment(); end $$",
    "do $$ begin execute 'alter table public.classes drop constraint if exists classes_guard'; execute '-- alter table public.classes add column ignored text\nupdate public.classes set status = status'; end $$",
  ];
  for (const [index, mixedDdlAndData] of cases.entries()) {
    await t.test(`mixed form ${index + 1}`, async () => {
      const root = await makeRepo(t);
      await writeCaptureScope(root);
      const originMainSha = "9".repeat(40);
      const artifactPaths = [
        "supabase/test-baselines/dashboard-free-tier-origin-main-catalog.json",
        "supabase/test-baselines/dashboard-free-tier-v1.sql",
        "supabase/tests/dashboard_free_tier_catalog_parity_test.sql",
      ];
      const manifestPath = "supabase/test-baselines/dashboard-free-tier-v1.manifest.json";
      const before = await Promise.all([...artifactPaths, manifestPath].map((path) => readFile(join(root, path))));
      let publicationAttempts = 0;
      await assert.rejects(
        captureDashboardFreeTierCatalog({
          root,
          argv: ["--mode", "execute", "--authorized", "--request-id", `mixed-ddl-data-${index + 1}`, "--origin-main-sha", originMainSha, "--scope", "scripts/fixtures/dashboard-free-tier-baseline-scope.json", "--catalog", artifactPaths[0], "--baseline", artifactPaths[1], "--parity-test", artifactPaths[2]],
          env: { SUPABASE_DATABASE_READ_TOKEN: "sbp_only-read-secret", SUPABASE_PROJECT_REF: "abcdefghijklmnopqrst", TASK_ORIGIN_MAIN_SHA: originMainSha },
          gitOriginMainSha: async () => originMainSha,
          publish: async () => { publicationAttempts += 1; },
          fetch: async () => new Response(JSON.stringify({ serverMajor: 17, migrationLedger: [{ version: "20260816000000", statements: [mixedDdlAndData], name: "mixed_ddl_data" }], catalog: completeCatalogFixture() }), { status: 201 }),
        }),
        /management_api_contract_drift/u,
      );
      assert.equal(publicationAttempts, 0);
      const after = await Promise.all([...artifactPaths, manifestPath].map((path) => readFile(join(root, path))));
      assert.deepEqual(after, before);
      await assert.rejects(lstat(join(root, "supabase/test-baselines/dashboard-free-tier-v1.active.json")), { code: "ENOENT" });
      await assert.rejects(lstat(join(root, "supabase/test-baselines/dashboard-free-tier-v1-captures")), { code: "ENOENT" });
    });
  }
});

test("reviewed capture ignores DDL words in comments beside a data-only DO block", async (t) => {
  const { captureDashboardFreeTierCatalog } = await import(captureUrl.href);
  const root = await makeRepo(t);
  await writeCaptureScope(root);
  const originMainSha = "b".repeat(40);
  const dataWithDdlComment = "do $$ begin update public.classes set status = status; -- alter table public.classes add column leaked text\nnull; end $$";
  const dynamicDataWithDdlComment = "do $$ begin execute '-- alter table public.classes add column ignored text\nupdate public.classes set status = status'; end $$";
  await captureDashboardFreeTierCatalog({
    root,
    argv: ["--mode", "execute", "--authorized", "--request-id", "commented-ddl-data-only", "--origin-main-sha", originMainSha, "--scope", "scripts/fixtures/dashboard-free-tier-baseline-scope.json", "--catalog", "supabase/test-baselines/dashboard-free-tier-origin-main-catalog.json", "--baseline", "supabase/test-baselines/dashboard-free-tier-v1.sql", "--parity-test", "supabase/tests/dashboard_free_tier_catalog_parity_test.sql"],
    env: { SUPABASE_DATABASE_READ_TOKEN: "sbp_only-read-secret", SUPABASE_PROJECT_REF: "abcdefghijklmnopqrst", TASK_ORIGIN_MAIN_SHA: originMainSha },
    gitOriginMainSha: async () => originMainSha,
    fetch: async () => new Response(JSON.stringify({ serverMajor: 17, migrationLedger: [{ version: "20260816000000", statements: [dataWithDdlComment, dynamicDataWithDdlComment], name: "commented_data_only" }], catalog: completeCatalogFixture() }), { status: 201 }),
  });
  const baseline = await readFile(join(root, "supabase/test-baselines/dashboard-free-tier-v1.sql"), "utf8");
  assert.doesNotMatch(baseline, /ignored text|leaked text|update public\.classes/u);
});

test("reviewed capture compares policy roles semantically and omits redundant OID-keyed grant rows", async (t) => {
  const { captureDashboardFreeTierCatalog } = await import(captureUrl.href);
  const root = await makeRepo(t);
  await writeCaptureScope(root);
  const originMainSha = "7".repeat(40);
  const catalog = completeCatalogFixture().map((entry) => {
    if (entry.objectKind === "policy") return { ...entry, definition: undefined, fingerprint: JSON.stringify({ command: "r", roles: ["16485"], using: "true", check: null, permissive: true }) };
    if (entry.objectKind === "grant") return { ...entry, identity: "classes.16485", definition: undefined, fingerprint: JSON.stringify({ acl: ["authenticated=r/postgres"], expanded: [{ grantee: "16485", privilege: "SELECT" }] }) };
    return entry;
  });
  await captureDashboardFreeTierCatalog({
    root,
    argv: ["--mode", "execute", "--authorized", "--request-id", "stable-policy-role-capture", "--origin-main-sha", originMainSha, "--scope", "scripts/fixtures/dashboard-free-tier-baseline-scope.json", "--catalog", "supabase/test-baselines/dashboard-free-tier-origin-main-catalog.json", "--baseline", "supabase/test-baselines/dashboard-free-tier-v1.sql", "--parity-test", "supabase/tests/dashboard_free_tier_catalog_parity_test.sql"],
    env: { SUPABASE_DATABASE_READ_TOKEN: "sbp_only-read-secret", SUPABASE_PROJECT_REF: "abcdefghijklmnopqrst", TASK_ORIGIN_MAIN_SHA: originMainSha },
    gitOriginMainSha: async () => originMainSha,
    fetch: async () => new Response(JSON.stringify({ serverMajor: 17, migrationLedger: [], catalog }), { status: 201 }),
  });
  const published = JSON.parse(await readFile(join(root, "supabase/test-baselines/dashboard-free-tier-origin-main-catalog.json"), "utf8"));
  assert.equal(published.catalog.some((entry) => entry.objectKind === "grant"), false);
  const policy = published.catalog.find((entry) => entry.objectKind === "policy");
  assert.equal(policy.definitionSha256, createHash("sha256").update('{"check": null, "roles": ["authenticated"], "using": "true", "command": "r", "permissive": true}').digest("hex"));
  assert.equal(policy.policyFingerprintVersion, 2);
});

test("final schema reconciliation restores current columns, policies, RLS, triggers, and function ACLs", async () => {
  const { buildFinalSchemaReconciliation } = await import(captureUrl.href);
  const definitions = [
    { objectKind: "table", schema: "public", identity: "classes", replayFingerprint: JSON.stringify({ columns: [{ name: "current_note", type: "text", notNull: true }], acl: ["authenticated=r/postgres"] }) },
    { objectKind: "default", schema: "public", identity: "classes.current_note", replayFingerprint: JSON.stringify({ expression: "''::text", generated: "" }) },
    { objectKind: "constraint", schema: "public", identity: "classes.classes_note_check", replayFingerprint: JSON.stringify({ definition: "CHECK ((current_note <> ''::text))" }) },
    { objectKind: "rls", schema: "public", identity: "classes", replayFingerprint: JSON.stringify({ enabled: true, forced: false }) },
    { objectKind: "policy", schema: "public", identity: "classes.classes_read", replayFingerprint: JSON.stringify({ check: null, roles: ["authenticated"], using: "is_admin_or_staff()", command: "r", permissive: true }) },
    { objectKind: "trigger", schema: "public", identity: "classes.before.update.01.classes_touch", replayFingerprint: JSON.stringify({ definition: "CREATE TRIGGER classes_touch BEFORE UPDATE ON public.classes FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at()" }) },
    { objectKind: "function", schema: "public", identity: "get_dashboard_summary_sources_v1()", replayFingerprint: JSON.stringify({ signature: "", owner: "postgres", acl: ["postgres=X/postgres", "authenticated=X/postgres", "service_role=X/postgres"] }) },
  ];
  const sql = buildFinalSchemaReconciliation(definitions);
  assert.match(sql, /add column if not exists "current_note" text/u);
  assert.match(sql, /alter column "current_note" set not null/u);
  assert.match(sql, /add constraint "classes_note_check" CHECK/u);
  assert.match(sql, /enable row level security/u);
  assert.match(sql, /create or replace function public\.is_admin_or_staff\(\)/u);
  assert.match(sql, /create policy "classes_read".*to "authenticated" using \(is_admin_or_staff\(\)\)/u);
  assert.match(sql, /CREATE TRIGGER classes_touch BEFORE UPDATE/u);
  assert.match(sql, /grant select on table "public"\."classes" to "authenticated"/u);
  assert.match(sql, /revoke all privileges on function "public"\."get_dashboard_summary_sources_v1"\(\) from public, anon, authenticated, service_role, postgres;/u);
  assert.match(sql, /grant execute on function "public"\."get_dashboard_summary_sources_v1"\(\) to "postgres";/u);
  assert.match(sql, /grant execute on function "public"\."get_dashboard_summary_sources_v1"\(\) to "authenticated";/u);
  assert.match(sql, /grant execute on function "public"\."get_dashboard_summary_sources_v1"\(\) to "service_role";/u);
});

test("function ACL reconciliation rejects unscoped roles and non-execute privileges", async () => {
  const { buildFinalSchemaReconciliation } = await import(captureUrl.href);
  const definition = (acl) => [{
    objectKind: "function",
    schema: "public",
    identity: "get_dashboard_summary_sources_v1()",
    replayFingerprint: JSON.stringify({ signature: "", owner: "postgres", acl }),
  }];
  assert.throws(() => buildFinalSchemaReconciliation(definition(["external_role=X/postgres"])), /management_api_contract_drift/u);
  assert.throws(() => buildFinalSchemaReconciliation(definition(["authenticated=r/postgres"])), /management_api_contract_drift/u);
  assert.throws(() => buildFinalSchemaReconciliation(definition(["authenticated=X*/postgres"])), /management_api_contract_drift/u);
});

test("PostgreSQL 17 isolated migration prerequisite creates one exact row and rejects preexisting state", async (t) => {
  const prerequisite = await readFile(new URL("../scripts/fixtures/dashboard-free-tier-migration-prerequisites.sql", import.meta.url), "utf8");
  const historical = await readFile(new URL("../supabase/migrations/20260801091000_registration_status_independent_appointments.sql", import.meta.url), "utf8");
  const start = "create function public.save_registration_level_test_result_v1(\n";
  const end = "grant execute on function public.save_registration_level_test_result_v1(uuid, text, text, text) to authenticated;";
  assert.equal(historical.split(start).length, 2);
  assert.equal(historical.split(end).length, 2);
  const wrapper = start + historical.split(start)[1].split(end)[0] + end;
  await withPostgres17(t, ({ psql }) => {
    const table = psql(`
      create function dashboard_private.save_registration_level_test_result_impl(uuid,text,text,text)
        returns jsonb language sql as $$ select '{}'::jsonb $$;
      grant usage on schema dashboard_private to postgres;
      alter default privileges for role postgres in schema public revoke execute on functions from anon, authenticated, service_role;
      set role postgres;
      create table public.class_schedule_sync_groups (
        id uuid primary key,
        name text not null,
        sort_order integer not null,
        is_default boolean not null
      );
      ${wrapper}
      reset role;
    `);
    assert.equal(table.status, 0, table.stderr);

    const applied = psql("set role postgres;\n" + prerequisite);
    assert.equal(applied.status, 0, applied.stderr);
    const exact = psql("select id::text, name, sort_order, is_default from public.class_schedule_sync_groups;");
    assert.equal(exact.status, 0, exact.stderr);
    assert.equal(exact.stdout.trim(), "00000000-0000-4000-8000-000000000001|Isolated schema contract default period|0|t");
    const wrapperAcl = () => psql(`
      select proacl::text,prosecdef,encode(sha256(convert_to(pg_get_functiondef(oid),'UTF8')),'hex')
      from pg_proc where oid='public.save_registration_level_test_result_v1(uuid,text,text,text)'::regprocedure;
    `);
    const approvedCatalog = "{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}|f|737feac6ed9a9e5986cf0036453151588a7bd5f0344a607e9915c54cd22d119d";
    const appliedCatalog = wrapperAcl();
    assert.equal(appliedCatalog.status, 0, appliedCatalog.stderr);
    assert.equal(appliedCatalog.stdout.trim(), approvedCatalog);


    const existing = psql(`
      truncate public.class_schedule_sync_groups;
      insert into public.class_schedule_sync_groups (id, name, sort_order, is_default)
      values ('00000000-0000-4000-8000-000000000002', 'Existing row', 7, false);
    `);
    assert.equal(existing.status, 0, existing.stderr);
    const rejected = psql("set role postgres;\n" + prerequisite);
    assert.notEqual(rejected.status, 0);
    assert.match(rejected.stderr, /isolated_supabase_db_prerequisite_state_not_empty/u);
    const preserved = psql("select id::text, name, sort_order, is_default from public.class_schedule_sync_groups;");
    assert.equal(preserved.status, 0, preserved.stderr);
    assert.equal(preserved.stdout.trim(), "00000000-0000-4000-8000-000000000002|Existing row|7|f");
    const unexpectedGrant = psql(`
      begin;
      set local role postgres;
      truncate public.class_schedule_sync_groups;
      grant execute on function public.save_registration_level_test_result_v1(uuid,text,text,text) to anon;
      ${prerequisite}
      rollback;
    `);
    assert.notEqual(unexpectedGrant.status, 0);
    assert.match(unexpectedGrant.stderr, /isolated_registration_legacy_acl_predecessor_drift/u);
    assert.equal(wrapperAcl().stdout.trim(), approvedCatalog);
    assert.equal(psql("select id::text, name, sort_order, is_default from public.class_schedule_sync_groups;").stdout.trim(),
      "00000000-0000-4000-8000-000000000002|Existing row|7|f");

  });
});

test("PostgreSQL 17 function ACL reconciliation restores exact parity and detects drift", async (t) => {
  const {
    buildDashboardFreeTierParitySql,
    buildFinalSchemaReconciliation,
    dashboardFreeTierCatalogFingerprintSql,
  } = await import(captureUrl.href);
  await withPostgres17(t, ({ psql }) => {
    const identity = "function_acl_reconciliation_fixture()";
    const entry = { objectKind: "function", schema: "public", identity };
    const definition = {
      ...entry,
      replayFingerprint: JSON.stringify({
        signature: "",
        owner: "postgres",
        acl: ["postgres=X/postgres", "authenticated=X/postgres", "service_role=X/postgres"],
      }),
    };
    const prepared = psql(`
      do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
      do $$ begin create role service_role; exception when duplicate_object then null; end $$;
      create or replace function public.function_acl_reconciliation_fixture()
      returns integer language sql stable security invoker set search_path = '' as $$ select 1 $$;
      alter function public.function_acl_reconciliation_fixture() owner to postgres;
      revoke all privileges on function public.function_acl_reconciliation_fixture()
        from public, anon, authenticated, service_role, postgres;
      grant execute on function public.function_acl_reconciliation_fixture() to postgres with grant option;
      grant execute on function public.function_acl_reconciliation_fixture() to authenticated;
    `);
    assert.equal(prepared.status, 0, prepared.stderr);

    const reconciled = psql(buildFinalSchemaReconciliation([definition]));
    assert.equal(reconciled.status, 0, reconciled.stderr);
    const acl = psql("select proacl::text from pg_catalog.pg_proc where oid = 'public.function_acl_reconciliation_fixture()'::regprocedure;");
    assert.equal(acl.status, 0, acl.stderr);
    assert.equal(acl.stdout.trim(), "{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}");

    const fingerprint = psql(`select (${dashboardFreeTierCatalogFingerprintSql(entry)})::text;`);
    assert.equal(fingerprint.status, 0, fingerprint.stderr);
    const definitionSha256 = createHash("sha256").update(fingerprint.stdout.trim()).digest("hex");
    const parity = buildDashboardFreeTierParitySql([{ ...entry, definitionSha256 }]);
    const matching = psql(`set search_path to public, extensions, pg_catalog;\n${parity}`);
    assert.equal(matching.status, 0, matching.stderr);
    assert.match(matching.stdout, /(?:^|\n)ok 1 - catalog function public\.function_acl_reconciliation_fixture\(\) fingerprint/u);

    const drifted = psql(`revoke execute on function public.function_acl_reconciliation_fixture() from service_role;\nset search_path to public, extensions, pg_catalog;\n${parity}`);
    assert.equal(drifted.status, 0, drifted.stderr);
    assert.match(drifted.stdout, /not ok 1 - catalog function public\.function_acl_reconciliation_fixture\(\) fingerprint/u);
  });
});

test("baseline capture preserves the non-login audit writer role used by public policies", async () => {
  const { dashboardFreeTierCatalogStatement, buildFinalSchemaReconciliation } = await import(captureUrl.href);
  assert.match(dashboardFreeTierCatalogStatement(), /dashboard_audit_writer_v2/u);
  const sql = buildFinalSchemaReconciliation([
    { objectKind: "role", schema: "", identity: "dashboard_audit_writer_v2", replayFingerprint: JSON.stringify({ login: false, inherit: false, superuser: false }) },
    { objectKind: "table", schema: "public", identity: "dashboard_audit_logs", replayFingerprint: JSON.stringify({ columns: [{ name: "id", type: "uuid", notNull: true }], acl: ["dashboard_audit_writer_v2=ar/postgres"] }) },
    { objectKind: "policy", schema: "public", identity: "dashboard_audit_logs.dashboard_audit_logs_writer_insert", replayFingerprint: JSON.stringify({ check: "true", roles: ["dashboard_audit_writer_v2"], using: null, command: "a", permissive: true }) },
  ]);
  assert.match(sql, /create role "dashboard_audit_writer_v2" noinherit nologin nosuperuser/u);
  assert.match(sql, /to "dashboard_audit_writer_v2"/u);
  assert.match(sql, /grant insert, select on table "public"\."dashboard_audit_logs" to "dashboard_audit_writer_v2"/u);
});

test("isolated schema repair pins every copied historical source and only restores empty private tables", async () => {
  const repair = await readFile(new URL("../scripts/fixtures/dashboard-free-tier-isolated-schema-repair.sql", import.meta.url), "utf8");
  const sources = [
    ["20260803140000_notification_content_contracts.sql", "c501226c91e88ac92b4464847f026f4950195d5f8333e66b682e3395fae06280"],
    ["20260803143000_notification_registration_content_payload.sql", "61373ad01e3d47d1eeb1fadb5d98e6f9b802665148650391b8ca3bc28b3331c8"],
    ["20260815182919_registration_customer_solapi_activation_evidence.sql", "d8ce2248466c2eb5c755c2de2aed50e08b33950e459278a2e3ce9c77dd767a06"],
  ];
  for (const [fileName, expectedSha256] of sources) {
    const source = await readFile(new URL(`../supabase/migrations/${fileName}`, import.meta.url));
    assert.equal(createHash("sha256").update(source).digest("hex"), expectedSha256);
    assert.match(repair, new RegExp(`-- ${fileName}\\n(?:-- source-commit=[a-f0-9]{40}\\n)?-- source-sha256=${expectedSha256}`, "u"));
  }
  assert.match(repair, /create table dashboard_private\.notification_rule_content_contracts/u);
  assert.match(repair, /create table dashboard_private\.notification_template_compliance_audits/u);
  assert.match(repair, /registration_customer_solapi_live_evidence_valid_v1/u);
  assert.doesNotMatch(repair, /\b(?:insert|update|delete|merge|copy|truncate)\b/iu);
});

test("isolated prerequisite reconciles only the unchanged registration V1 result wrapper ACL", async () => {
  const fixture = await readFile(new URL("../scripts/fixtures/dashboard-free-tier-migration-prerequisites.sql", import.meta.url), "utf8");
  const body = fixture.split("do $isolated_legacy_level_result_acl$\n")[1]?.split("\n$isolated_legacy_level_result_acl$;")[0];
  assert.ok(body, "expected exactly scoped isolated fixture DO block");
  assert.match(body, /name='Isolated schema contract default period'/u);
  assert.match(body, /pg_get_userbyid\(proowner\)='postgres'[\s\S]*?not prosecdef and proconfig=array\['search_path=""'\]/u);
  assert.match(body, /737feac6ed9a9e5986cf0036453151588a7bd5f0344a607e9915c54cd22d119d/u);
  assert.match(body, /\{postgres=X\/postgres,authenticated=X\/postgres,service_role=X\/postgres\}/u);
  assert.match(body, /v_acl not in \('\{postgres=X\/postgres,authenticated=X\/postgres\}', v_deployed_acl\)/u);
  assert.match(body, /has_function_privilege\('anon',v_oid,'EXECUTE'\)/u);
  assert.match(body, /isolated_registration_legacy_acl_predecessor_drift/u);
  assert.match(body, /isolated_registration_legacy_acl_parity_failed/u);
  assert.deepEqual(
    body.match(/^\s*grant [^;]+;/gmu)?.map((line) => line.trim()),
    ["grant execute on function public.save_registration_level_test_result_v1(uuid,text,text,text) to service_role;"],
  );
  assert.doesNotMatch(body, /alter default privileges|grant option|create or replace function|security definer|grant .* all functions/iu);
});

test("notification drain repair removes only the invalid qualification and dead helper", async () => {
  const migration = await readFile(
    new URL("../supabase/migrations/20260823212430_fix_notification_contract_drain_evidence.sql", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(migration, /\bpg_catalog\.coalesce\s*\(/iu);
  assert.equal(migration.match(/\bcoalesce\s*\(/giu)?.length, 5);
  assert.match(migration, /set local lock_timeout = '5s';\s+set local statement_timeout = '30s';/u);
  assert.match(
    migration,
    /create or replace function public\.get_notification_contract_drain_evidence_v1\(\s*p_window_start timestamp with time zone,\s*p_window_end timestamp with time zone\s*\) returns jsonb[\s\S]*?security definer\s+set search_path = ''/u,
  );
  assert.match(
    migration,
    /revoke all on function public\.get_notification_contract_drain_evidence_v1\(\s*timestamp with time zone, timestamp with time zone\s*\) from public, anon, authenticated, service_role;/u,
  );
  assert.match(
    migration,
    /grant execute on function public\.get_notification_contract_drain_evidence_v1\(\s*timestamp with time zone, timestamp with time zone\s*\) to service_role;/u,
  );
  assert.match(
    migration,
    /drop function dashboard_private\.set_registration_customer_solapi_activation_pre_observation_v1\(\s*uuid, text, text, jsonb\s*\);/u,
  );
  assert.doesNotMatch(migration, /drop function if exists/iu);
});

test("candidate migrations do not schema-qualify PostgreSQL special SQL forms", async () => {
  const root = new URL("..", import.meta.url);
  const manifest = JSON.parse(await readFile(new URL("../supabase/test-baselines/dashboard-free-tier-v1.manifest.json", import.meta.url), "utf8"));
  for (const migration of manifest.orderedNewMigrations) {
    const sql = await readFile(new URL(`../supabase/migrations/${migration.fileName}`, import.meta.url), "utf8");
    assert.doesNotMatch(sql, /\bpg_catalog\.(?:(?:coalesce|nullif|greatest|least|position|extract)\s*\(|(?:current_date|current_time|current_timestamp|localtime|localtimestamp|current_user|session_user|current_role)\b)/iu, migration.fileName);
  }
  assert.ok(root);
});

test("reviewed capture omits production data mutations while retaining schema statements", async (t) => {
  const { captureDashboardFreeTierCatalog } = await import(captureUrl.href);
  const root = await makeRepo(t);
  await writeCaptureScope(root);
  const originMainSha = "6".repeat(40);
  await captureDashboardFreeTierCatalog({
    root,
    argv: ["--mode", "execute", "--authorized", "--request-id", "schema-only-ledger", "--origin-main-sha", originMainSha, "--scope", "scripts/fixtures/dashboard-free-tier-baseline-scope.json", "--catalog", "supabase/test-baselines/dashboard-free-tier-origin-main-catalog.json", "--baseline", "supabase/test-baselines/dashboard-free-tier-v1.sql", "--parity-test", "supabase/tests/dashboard_free_tier_catalog_parity_test.sql"],
    env: { SUPABASE_DATABASE_READ_TOKEN: "sbp_only-read-secret", SUPABASE_PROJECT_REF: "abcdefghijklmnopqrst", TASK_ORIGIN_MAIN_SHA: originMainSha },
    gitOriginMainSha: async () => originMainSha,
    fetch: async () => new Response(JSON.stringify({
      serverMajor: 17,
      migrationLedger: [{
        version: "20260813000000",
        name: "mixed_schema_and_data",
        statements: [
          "create table public.fixture(id uuid primary key)",
          "insert into public.fixture(id) values (gen_random_uuid())",
          "update public.fixture set id = id",
          "do $$ begin update public.fixture set id = id; if not found then raise exception 'fixture_missing'; end if; end $$",
          "do $$ begin execute 'alter table public.fixture drop constraint if exists fixture_guard'; end $$",
          "-- readiness check\ndo $$ begin create temporary table fixture_gate(id uuid) on commit drop; if not exists (select 1 from public.fixture) then raise exception 'fixture_missing_commented'; end if; end $$",
          "select public.seed_fixture()",
          "call public.seed_fixture()",
          "create table public.fixture_ctas as select * from public.fixture",
          "create table public.fixture_ctas_execute as execute prepared_select",
          "create table public.fixture_ctas_nested as ((select * from public.fixture))",
          "create table public.fixture_ctas_commented as ( /* query */ ( table public.fixture ) )",
          "create materialized view public.fixture_materialized as select * from public.fixture",
          "explain analyze update public.fixture set id = id",
          "drop index if exists public.fixture_old_idx",
          "alter index public.fixture_idx rename to fixture_idx_v2",
          "create constraint trigger fixture_constraint after insert on public.fixture deferrable initially deferred for each row execute function public.fixture_guard()",
          "begin; set local lock_timeout = '5s'; do $data$ begin update public.fixture set id = id; if not found then raise exception 'fixture_missing_compound'; end if; end $data$; create table public.fixture_companion(id uuid); commit",
          "create function public.fixture_write() returns void language sql as $$ update public.fixture set id = id $$",
        ],
      }],
      catalog: completeCatalogFixture(),
    }), { status: 201 }),
  });

  const baseline = await readFile(join(root, "supabase/test-baselines/dashboard-free-tier-v1.sql"), "utf8");
  assert.match(baseline, /create table public\.fixture/u);
  assert.match(baseline, /create table public\.fixture_companion/u);
  assert.match(baseline, /create function public\.fixture_write/u);
  assert.match(baseline, /execute 'alter table public\.fixture drop constraint if exists fixture_guard'/u);
  assert.doesNotMatch(baseline, /^insert into|^update public\.fixture/gmu);
  assert.doesNotMatch(baseline, /fixture_missing_compound/u);
  assert.doesNotMatch(baseline, /fixture_missing_commented/u);
  assert.doesNotMatch(baseline, /select public\.seed_fixture/u);
  assert.doesNotMatch(baseline, /call public\.seed_fixture|fixture_ctas|fixture_materialized|explain analyze/u);
  assert.match(baseline, /drop index if exists public\.fixture_old_idx/u);
  assert.match(baseline, /alter index public\.fixture_idx rename to fixture_idx_v2/u);
  assert.match(baseline, /create constraint trigger fixture_constraint/u);
  assert.doesNotMatch(baseline, /repository migration|sha256=deadbeef/u);
});

test("reviewed capture resolves an exact repository migration marker into schema-only replay", async (t) => {
  const { captureDashboardFreeTierCatalog } = await import(captureUrl.href);
  const root = await makeRepo(t);
  await writeCaptureScope(root);
  const originMainSha = "3".repeat(40);
  const version = "20260813000000";
  const name = "marker_fixture";
  const migrationPath = `supabase/migrations/${version}_${name}.sql`;
  const migration = [
    "create table public.marker_fixture(id uuid primary key);",
    "insert into public.marker_fixture(id) values (gen_random_uuid());",
    "call public.seed_fixture();",
    "create table public.marker_fixture_ctas as select * from public.marker_fixture;",
    "create table public.marker_fixture_ctas_execute as execute prepared_select;",
    "create table public.marker_fixture_ctas_nested as ((select * from public.marker_fixture));",
    "create table public.marker_fixture_ctas_commented as ( /* query */ ( table public.marker_fixture ) );",
    "create materialized view public.marker_fixture_materialized as select * from public.marker_fixture;",
    "explain analyze update public.marker_fixture set id = id;",
    "drop index if exists public.marker_fixture_old_idx;",
    "alter index public.marker_fixture_idx rename to marker_fixture_idx_v2;",
    "create constraint trigger marker_fixture_constraint after insert on public.marker_fixture deferrable initially deferred for each row execute function public.marker_fixture_guard();",
    "create function public.marker_fixture_write() returns void language sql as $$ update public.marker_fixture set id = id $$;",
  ].join("\n");
  await mkdir(dirname(join(root, migrationPath)), { recursive: true });
  await writeFile(join(root, migrationPath), migration);
  const marker = `repository migration ${migrationPath}; sha256=${createHash("sha256").update(migration).digest("hex")}`;
  await captureDashboardFreeTierCatalog({
    root,
    argv: ["--mode", "execute", "--authorized", "--request-id", "repository-marker-schema", "--origin-main-sha", originMainSha, "--scope", "scripts/fixtures/dashboard-free-tier-baseline-scope.json", "--catalog", "supabase/test-baselines/dashboard-free-tier-origin-main-catalog.json", "--baseline", "supabase/test-baselines/dashboard-free-tier-v1.sql", "--parity-test", "supabase/tests/dashboard_free_tier_catalog_parity_test.sql"],
    env: { SUPABASE_DATABASE_READ_TOKEN: "sbp_only-read-secret", SUPABASE_PROJECT_REF: "abcdefghijklmnopqrst", TASK_ORIGIN_MAIN_SHA: originMainSha },
    gitOriginMainSha: async () => originMainSha,
    fetch: async () => new Response(JSON.stringify({ serverMajor: 17, migrationLedger: [{ version, name, statements: [marker] }], catalog: completeCatalogFixture() }), { status: 201 }),
  });
  const baseline = await readFile(join(root, "supabase/test-baselines/dashboard-free-tier-v1.sql"), "utf8");
  const catalog = JSON.parse(await readFile(join(root, "supabase/test-baselines/dashboard-free-tier-origin-main-catalog.json"), "utf8"));
  assert.match(baseline, /create table public\.marker_fixture/u);
  assert.match(baseline, /create function public\.marker_fixture_write/u);
  assert.doesNotMatch(baseline, /insert into public\.marker_fixture|repository migration/u);
  assert.doesNotMatch(baseline, /call public\.seed_fixture|marker_fixture_ctas|marker_fixture_materialized|explain analyze/u);
  assert.match(baseline, /drop index if exists public\.marker_fixture_old_idx/u);
  assert.match(baseline, /alter index public\.marker_fixture_idx rename to marker_fixture_idx_v2/u);
  assert.match(baseline, /create constraint trigger marker_fixture_constraint/u);
  assert.equal(catalog.migrationLedger[0].statementsSha256, createHash("sha256").update(JSON.stringify([marker])).digest("hex"));
});

test("reviewed capture rejects repository marker path, identity, and byte drift before publication", async (t) => {
  const { captureDashboardFreeTierCatalog } = await import(captureUrl.href);
  const cases = [
    { label: "hash", version: "20260813000000", name: "marker_fixture", marker: "repository migration supabase/migrations/20260813000000_marker_fixture.sql; sha256=" + "0".repeat(64) },
    { label: "version", version: "20260813000000", name: "marker_fixture", marker: "repository migration supabase/migrations/20260813000001_marker_fixture.sql; sha256=" + "1".repeat(64) },
    { label: "name", version: "20260813000000", name: "marker_fixture", marker: "repository migration supabase/migrations/20260813000000_other.sql; sha256=" + "1".repeat(64) },
    { label: "path", version: "20260813000000", name: "marker_fixture", marker: "repository migration supabase/test-baselines/dashboard-free-tier-v1.sql; sha256=" + "1".repeat(64) },
    { label: "leading-whitespace", version: "20260813000000", name: "marker_fixture", marker: " repository migration supabase/migrations/20260813000000_marker_fixture.sql; sha256=" + "1".repeat(64) },
    { label: "leading-comment", version: "20260813000000", name: "marker_fixture", marker: "-- receipt\nrepository migration supabase/migrations/20260813000000_marker_fixture.sql; sha256=" + "1".repeat(64) },
    { label: "case", version: "20260813000000", name: "marker_fixture", marker: "Repository migration supabase/migrations/20260813000000_marker_fixture.sql; sha256=" + "1".repeat(64) },
    { label: "trailing", version: "20260813000000", name: "marker_fixture", marker: "repository migration supabase/migrations/20260813000000_marker_fixture.sql; sha256=" + "1".repeat(64) + " trailing" },
    { label: "standalone-sha", version: "20260813000000", name: "marker_fixture", marker: "sha256=" + "1".repeat(64) },
  ];
  for (const entry of cases) {
    await t.test(entry.label, async () => {
      const root = await makeRepo(t);
      await writeCaptureScope(root);
      const migrationPath = "supabase/migrations/20260813000000_marker_fixture.sql";
      await mkdir(dirname(join(root, migrationPath)), { recursive: true });
      await writeFile(join(root, migrationPath), "create table public.marker_fixture(id uuid primary key);\n");
      const originMainSha = "4".repeat(40);
      let publicationAttempts = 0;
      await assert.rejects(captureDashboardFreeTierCatalog({
        root,
        argv: ["--mode", "execute", "--authorized", "--request-id", `repository-marker-${entry.label}`, "--origin-main-sha", originMainSha, "--scope", "scripts/fixtures/dashboard-free-tier-baseline-scope.json", "--catalog", "supabase/test-baselines/dashboard-free-tier-origin-main-catalog.json", "--baseline", "supabase/test-baselines/dashboard-free-tier-v1.sql", "--parity-test", "supabase/tests/dashboard_free_tier_catalog_parity_test.sql"],
        env: { SUPABASE_DATABASE_READ_TOKEN: "sbp_only-read-secret", SUPABASE_PROJECT_REF: "abcdefghijklmnopqrst", TASK_ORIGIN_MAIN_SHA: originMainSha },
        gitOriginMainSha: async () => originMainSha,
        publish: async () => { publicationAttempts += 1; },
        fetch: async () => new Response(JSON.stringify({ serverMajor: 17, migrationLedger: [{ version: entry.version, name: entry.name, statements: [entry.marker] }], catalog: completeCatalogFixture() }), { status: 201 }),
      }), /management_api_contract_drift/u);
      assert.equal(publicationAttempts, 0);
    });
  }
});

test("reviewed capture rejects invalid UTF-8, non-NFC source bytes, and non-NFC ledger SQL", async (t) => {
  const { captureDashboardFreeTierCatalog } = await import(captureUrl.href);
  const version = "20260813000000";
  const name = "marker_fixture";
  const originMainSha = "8".repeat(40);
  const cases = [
    { label: "invalid-utf8", source: Buffer.from([0x63, 0x72, 0x65, 0x61, 0x74, 0x65, 0x20, 0xff]) },
    { label: "non-nfc-source", source: Buffer.from("create table public.cafe\u0301(id uuid);", "utf8") },
  ];
  for (const entry of cases) {
    await t.test(entry.label, async () => {
      const root = await makeRepo(t);
      await writeCaptureScope(root);
      const migrationPath = `supabase/migrations/${version}_${name}.sql`;
      await mkdir(dirname(join(root, migrationPath)), { recursive: true });
      await writeFile(join(root, migrationPath), entry.source);
      const marker = `repository migration ${migrationPath}; sha256=${createHash("sha256").update(entry.source).digest("hex")}`;
      let publicationAttempts = 0;
      await assert.rejects(captureDashboardFreeTierCatalog({
        root,
        argv: ["--mode", "execute", "--authorized", "--request-id", `repository-source-${entry.label}`, "--origin-main-sha", originMainSha, "--scope", "scripts/fixtures/dashboard-free-tier-baseline-scope.json", "--catalog", "supabase/test-baselines/dashboard-free-tier-origin-main-catalog.json", "--baseline", "supabase/test-baselines/dashboard-free-tier-v1.sql", "--parity-test", "supabase/tests/dashboard_free_tier_catalog_parity_test.sql"],
        env: { SUPABASE_DATABASE_READ_TOKEN: "sbp_only-read-secret", SUPABASE_PROJECT_REF: "abcdefghijklmnopqrst", TASK_ORIGIN_MAIN_SHA: originMainSha },
        gitOriginMainSha: async () => originMainSha,
        publish: async () => { publicationAttempts += 1; },
        fetch: async () => new Response(JSON.stringify({ serverMajor: 17, migrationLedger: [{ version, name, statements: [marker] }], catalog: completeCatalogFixture() }), { status: 201 }),
      }), /management_api_contract_drift/u);
      assert.equal(publicationAttempts, 0);
    });
  }

  const root = await makeRepo(t);
  await writeCaptureScope(root);
  let publicationAttempts = 0;
  await assert.rejects(captureDashboardFreeTierCatalog({
    root,
    argv: ["--mode", "execute", "--authorized", "--request-id", "repository-source-non-nfc-ledger", "--origin-main-sha", originMainSha, "--scope", "scripts/fixtures/dashboard-free-tier-baseline-scope.json", "--catalog", "supabase/test-baselines/dashboard-free-tier-origin-main-catalog.json", "--baseline", "supabase/test-baselines/dashboard-free-tier-v1.sql", "--parity-test", "supabase/tests/dashboard_free_tier_catalog_parity_test.sql"],
    env: { SUPABASE_DATABASE_READ_TOKEN: "sbp_only-read-secret", SUPABASE_PROJECT_REF: "abcdefghijklmnopqrst", TASK_ORIGIN_MAIN_SHA: originMainSha },
    gitOriginMainSha: async () => originMainSha,
    publish: async () => { publicationAttempts += 1; },
    fetch: async () => new Response(JSON.stringify({ serverMajor: 17, migrationLedger: [{ version, name, statements: ["create table public.cafe\u0301(id uuid)"] }], catalog: completeCatalogFixture() }), { status: 201 }),
  }), /management_api_contract_drift/u);
  assert.equal(publicationAttempts, 0);
});

test("reviewed capture bootstraps a legacy public table that is absent from the production migration ledger", async (t) => {
  const { captureDashboardFreeTierCatalog } = await import(captureUrl.href);
  const root = await makeRepo(t);
  await writeCaptureScope(root);
  const originMainSha = "f".repeat(40);
  const tableFingerprint = JSON.stringify({
    columns: [
      { name: "id", type: "uuid", notNull: true },
      { name: "name", type: "text", notNull: false },
    ],
    acl: null,
  });
  const catalog = completeCatalogFixture().map((entry) => (
    entry.objectKind === "table"
      ? { objectKind: entry.objectKind, schema: entry.schema, identity: entry.identity, fingerprint: tableFingerprint }
      : entry.objectKind === "constraint" && entry.identity === "classes.classes_pkey"
        ? { objectKind: entry.objectKind, schema: entry.schema, identity: entry.identity, fingerprint: JSON.stringify({ definition: "PRIMARY KEY (id)" }) }
      : entry
  ));
  await captureDashboardFreeTierCatalog({
    root,
    argv: ["--mode", "execute", "--authorized", "--request-id", "legacy-table-bootstrap", "--origin-main-sha", originMainSha, "--scope", "scripts/fixtures/dashboard-free-tier-baseline-scope.json", "--catalog", "supabase/test-baselines/dashboard-free-tier-origin-main-catalog.json", "--baseline", "supabase/test-baselines/dashboard-free-tier-v1.sql", "--parity-test", "supabase/tests/dashboard_free_tier_catalog_parity_test.sql"],
    env: { SUPABASE_DATABASE_READ_TOKEN: "sbp_only-read-secret", SUPABASE_PROJECT_REF: "abcdefghijklmnopqrst", TASK_ORIGIN_MAIN_SHA: originMainSha },
    gitOriginMainSha: async () => originMainSha,
    fetch: async () => new Response(JSON.stringify({
      serverMajor: 17,
      migrationLedger: [{ version: "20260813000000", statements: ["alter table public.classes add column if not exists status text"], name: "legacy_classes" }],
      catalog,
    }), { status: 201 }),
  });

  const baseline = await readFile(join(root, "supabase/test-baselines/dashboard-free-tier-v1.sql"), "utf8");
  assert.match(baseline, /^create table if not exists public\."classes"/u);
  assert.ok(baseline.indexOf('alter table public."classes" add constraint "classes_pkey" PRIMARY KEY (id);') < baseline.indexOf("alter table public.classes add column if not exists status text;"));
  assert.match(baseline, /alter table public\."classes" add column if not exists "id" uuid;/u);
});

test("reviewed capture bootstraps public enum dependencies before legacy tables", async (t) => {
  const { captureDashboardFreeTierCatalog } = await import(captureUrl.href);
  const root = await makeRepo(t);
  const scope = captureScopeFixture();
  scope.relations.push("public.generation_runs");
  scope.types.push("public.subject_type");
  await writeFile(join(root, "scripts/fixtures/dashboard-free-tier-baseline-scope.json"), JSON.stringify(scope));
  const originMainSha = "e".repeat(40);
  const catalog = [
    ...completeCatalogFixture(),
    {
      objectKind: "type",
      schema: "public",
      identity: "subject_type",
      fingerprint: JSON.stringify({ type: "subject_type", labels: ["english", "math"] }),
    },
    {
      objectKind: "table",
      schema: "public",
      identity: "generation_runs",
      fingerprint: JSON.stringify({
        columns: [
          { name: "id", type: "uuid", notNull: true },
          { name: "subject", type: "subject_type", notNull: true },
        ],
        acl: null,
      }),
    },
  ];
  await captureDashboardFreeTierCatalog({
    root,
    argv: ["--mode", "execute", "--authorized", "--request-id", "legacy-enum-bootstrap", "--origin-main-sha", originMainSha, "--scope", "scripts/fixtures/dashboard-free-tier-baseline-scope.json", "--catalog", "supabase/test-baselines/dashboard-free-tier-origin-main-catalog.json", "--baseline", "supabase/test-baselines/dashboard-free-tier-v1.sql", "--parity-test", "supabase/tests/dashboard_free_tier_catalog_parity_test.sql"],
    env: { SUPABASE_DATABASE_READ_TOKEN: "sbp_only-read-secret", SUPABASE_PROJECT_REF: "abcdefghijklmnopqrst", TASK_ORIGIN_MAIN_SHA: originMainSha },
    gitOriginMainSha: async () => originMainSha,
    fetch: async () => new Response(JSON.stringify({
      serverMajor: 17,
      migrationLedger: [{ version: "20260813000000", statements: ["alter table public.generation_runs add column if not exists note text"], name: "legacy_generation_runs" }],
      catalog,
    }), { status: 201 }),
  });

  const baseline = await readFile(join(root, "supabase/test-baselines/dashboard-free-tier-v1.sql"), "utf8");
  assert.match(baseline, /^create type public\."subject_type" as enum \('english', 'math'\);\n/u);
  assert.ok(baseline.indexOf('create type public."subject_type"') < baseline.indexOf('create table if not exists public."generation_runs"'));
});

test("reviewed capture bootstraps a legacy table referenced before its later ledger create", async (t) => {
  const { captureDashboardFreeTierCatalog } = await import(captureUrl.href);
  const root = await makeRepo(t);
  const scope = captureScopeFixture();
  scope.relations.push("public.academic_curriculum_profiles");
  await writeFile(join(root, "scripts/fixtures/dashboard-free-tier-baseline-scope.json"), JSON.stringify(scope));
  const originMainSha = "9".repeat(40);
  const catalog = [
    ...completeCatalogFixture(),
    {
      objectKind: "table",
      schema: "public",
      identity: "academic_curriculum_profiles",
      fingerprint: JSON.stringify({ columns: [{ name: "id", type: "uuid", notNull: true }], acl: null }),
    },
  ];
  await captureDashboardFreeTierCatalog({
    root,
    argv: ["--mode", "execute", "--authorized", "--request-id", "legacy-forward-reference", "--origin-main-sha", originMainSha, "--scope", "scripts/fixtures/dashboard-free-tier-baseline-scope.json", "--catalog", "supabase/test-baselines/dashboard-free-tier-origin-main-catalog.json", "--baseline", "supabase/test-baselines/dashboard-free-tier-v1.sql", "--parity-test", "supabase/tests/dashboard_free_tier_catalog_parity_test.sql"],
    env: { SUPABASE_DATABASE_READ_TOKEN: "sbp_only-read-secret", SUPABASE_PROJECT_REF: "abcdefghijklmnopqrst", TASK_ORIGIN_MAIN_SHA: originMainSha },
    gitOriginMainSha: async () => originMainSha,
    fetch: async () => new Response(JSON.stringify({
      serverMajor: 17,
      migrationLedger: [
        { version: "20260813000000", statements: ["create table public.child(profile_id uuid references public.academic_curriculum_profiles(id))"], name: "child_first" },
        { version: "20260813000001", statements: ["create table if not exists public.academic_curriculum_profiles(id uuid primary key)"], name: "profile_later" },
      ],
      catalog,
    }), { status: 201 }),
  });

  const baseline = await readFile(join(root, "supabase/test-baselines/dashboard-free-tier-v1.sql"), "utf8");
  assert.match(baseline, /^create table if not exists public\."academic_curriculum_profiles"/u);
});

test("reviewed capture restores legacy column defaults before ledger seed inserts", async (t) => {
  const { captureDashboardFreeTierCatalog } = await import(captureUrl.href);
  const root = await makeRepo(t);
  const scope = captureScopeFixture();
  scope.relations.push("public.textbooks");
  await writeFile(join(root, "scripts/fixtures/dashboard-free-tier-baseline-scope.json"), JSON.stringify(scope));
  const originMainSha = "8".repeat(40);
  const catalog = [
    ...completeCatalogFixture(),
    {
      objectKind: "table",
      schema: "public",
      identity: "textbooks",
      fingerprint: JSON.stringify({
        columns: [
          { name: "id", type: "uuid", notNull: true },
          { name: "lessons", type: "jsonb", notNull: true },
        ],
        acl: null,
      }),
    },
    {
      objectKind: "default",
      schema: "public",
      identity: "textbooks.lessons",
      fingerprint: JSON.stringify({ expression: "'[]'::jsonb" }),
    },
  ];
  await captureDashboardFreeTierCatalog({
    root,
    argv: ["--mode", "execute", "--authorized", "--request-id", "legacy-default-bootstrap", "--origin-main-sha", originMainSha, "--scope", "scripts/fixtures/dashboard-free-tier-baseline-scope.json", "--catalog", "supabase/test-baselines/dashboard-free-tier-origin-main-catalog.json", "--baseline", "supabase/test-baselines/dashboard-free-tier-v1.sql", "--parity-test", "supabase/tests/dashboard_free_tier_catalog_parity_test.sql"],
    env: { SUPABASE_DATABASE_READ_TOKEN: "sbp_only-read-secret", SUPABASE_PROJECT_REF: "abcdefghijklmnopqrst", TASK_ORIGIN_MAIN_SHA: originMainSha },
    gitOriginMainSha: async () => originMainSha,
    fetch: async () => new Response(JSON.stringify({
      serverMajor: 17,
      migrationLedger: [{ version: "20260813000000", statements: ["insert into public.textbooks(id) values (gen_random_uuid())"], name: "legacy_seed" }],
      catalog,
    }), { status: 201 }),
  });

  const baseline = await readFile(join(root, "supabase/test-baselines/dashboard-free-tier-v1.sql"), "utf8");
  assert.match(baseline, /alter table public\."textbooks" alter column "lessons" set default '\[\]'::jsonb;/u);
  assert.doesNotMatch(baseline, /insert into public\.textbooks/u);
});

test("reviewed capture restores legacy stored generated columns without treating them as defaults", async (t) => {
  const { captureDashboardFreeTierCatalog } = await import(captureUrl.href);
  const root = await makeRepo(t);
  const scope = captureScopeFixture();
  scope.relations.push("public.textbooks");
  await writeFile(join(root, "scripts/fixtures/dashboard-free-tier-baseline-scope.json"), JSON.stringify(scope));
  const originMainSha = "7".repeat(40);
  const catalog = [
    ...completeCatalogFixture(),
    {
      objectKind: "table", schema: "public", identity: "textbooks",
      fingerprint: JSON.stringify({ columns: [
        { name: "subject", type: "text", notNull: false },
        { name: "subject_area_subject", type: "text", notNull: false },
      ], acl: null }),
    },
    {
      objectKind: "default", schema: "public", identity: "textbooks.subject_area_subject",
      fingerprint: JSON.stringify({ expression: "CASE WHEN subject = 'science'::text THEN '과학'::text ELSE NULL::text END", generated: "s" }),
    },
  ];
  await captureDashboardFreeTierCatalog({
    root,
    argv: ["--mode", "execute", "--authorized", "--request-id", "legacy-generated-bootstrap", "--origin-main-sha", originMainSha, "--scope", "scripts/fixtures/dashboard-free-tier-baseline-scope.json", "--catalog", "supabase/test-baselines/dashboard-free-tier-origin-main-catalog.json", "--baseline", "supabase/test-baselines/dashboard-free-tier-v1.sql", "--parity-test", "supabase/tests/dashboard_free_tier_catalog_parity_test.sql"],
    env: { SUPABASE_DATABASE_READ_TOKEN: "sbp_only-read-secret", SUPABASE_PROJECT_REF: "abcdefghijklmnopqrst", TASK_ORIGIN_MAIN_SHA: originMainSha },
    gitOriginMainSha: async () => originMainSha,
    fetch: async () => new Response(JSON.stringify({ serverMajor: 17, migrationLedger: [], catalog }), { status: 201 }),
  });

  const baseline = await readFile(join(root, "supabase/test-baselines/dashboard-free-tier-v1.sql"), "utf8");
  assert.match(baseline, /"subject_area_subject" text generated always as \(CASE WHEN subject = 'science'::text THEN '과학'::text ELSE NULL::text END\) stored/u);
  assert.doesNotMatch(baseline, /alter column "subject_area_subject" set default/u);
});

test("fixed catalog statement distinguishes stored generated expressions from defaults", async (t) => {
  const { dashboardFreeTierCatalogStatement } = await import(captureUrl.href);
  await withPostgres17(t, ({ psql }) => {
    const created = psql("create table public.textbooks(subject text, subject_area_subject text generated always as (case when subject = 'science' then '과학' else null end) stored);");
    assert.equal(created.status, 0, created.stderr);
    const result = psql(dashboardFreeTierCatalogStatement());
    assert.equal(result.status, 0, result.stderr);
    const payload = JSON.parse(result.stdout.trim());
    const generated = payload.catalog.find((entry) => entry.objectKind === "default" && entry.identity === "textbooks.subject_area_subject");
    assert.equal(JSON.parse(generated.fingerprint).generated, "s");
  });
});

test("fixed catalog statement captures every public enum dependency", async (t) => {
  const { dashboardFreeTierCatalogStatement } = await import(captureUrl.href);
  await withPostgres17(t, ({ psql }) => {
    const created = psql("create type public.subject_type as enum ('english', 'math');");
    assert.equal(created.status, 0, created.stderr);
    const result = psql(dashboardFreeTierCatalogStatement());
    assert.equal(result.status, 0, result.stderr);
    const payload = JSON.parse(result.stdout.trim());
    const type = payload.catalog.find((entry) => entry.objectKind === "type" && entry.identity === "subject_type");
    assert.ok(type);
    assert.deepEqual(JSON.parse(type.fingerprint).labels, ["english", "math"]);
  });
});

test("fixed catalog statement captures the appointment calendar view fingerprint", async (t) => {
  const { dashboardFreeTierCatalogStatement } = await import(captureUrl.href);
  await withPostgres17(t, ({ psql }) => {
    const created = psql("create view public.ops_registration_appointment_calendar with (security_invoker = true) as select 1::bigint as id;");
    assert.equal(created.status, 0, created.stderr);
    const result = psql(dashboardFreeTierCatalogStatement());
    assert.equal(result.status, 0, result.stderr);
    const payload = JSON.parse(result.stdout.trim());
    const view = payload.catalog.find((entry) => entry.objectKind === "view" && entry.identity === "ops_registration_appointment_calendar");
    assert.ok(view);
    const fingerprint = JSON.parse(view.fingerprint);
    assert.match(fingerprint.definition, /select 1::bigint as id/iu);
    assert.deepEqual(fingerprint.options, ["security_invoker=true"]);
  });
});

test("fixed catalog statement gives duplicate constraint names stable distinct identities", async (t) => {
  const { dashboardFreeTierCatalogStatement } = await import(captureUrl.href);
  await withPostgres17(t, ({ psql }) => {
    const created = psql("create table public.duplicate_constraint_identity_fixture_long(id bigint, left_value text, right_value text, constraint duplicate_constraint_name_for_left_value check (left_value is not null), constraint duplicate_constraint_name_for_right_value check (right_value is not null));");
    assert.equal(created.status, 0, created.stderr);
    const result = psql(dashboardFreeTierCatalogStatement());
    assert.equal(result.status, 0, result.stderr);
    const payload = JSON.parse(result.stdout.trim());
    const constraints = payload.catalog.filter((entry) => entry.objectKind === "constraint" && entry.identity.startsWith("duplicate_constraint_identity_fixture_long.duplicate_constraint_name_for_"));
    assert.equal(constraints.length, 2);
    assert.equal(new Set(constraints.map((entry) => entry.identity)).size, 2);
  });
});

test("capture rejects non-canonical documented artifact paths before HTTP", async () => {
  const { captureDashboardFreeTierCatalog } = await import(captureUrl.href);
  const originMainSha = "a".repeat(40);
  const canonical = ["supabase/test-baselines/dashboard-free-tier-origin-main-catalog.json", "supabase/test-baselines/dashboard-free-tier-v1.sql", "supabase/tests/dashboard_free_tier_catalog_parity_test.sql"];
  for (const index of [0, 1, 2]) {
    const output = canonical.with(index, `supabase/test-baselines/noncanonical-${index}.json`);
    await assert.rejects(captureDashboardFreeTierCatalog({
      argv: ["--mode", "execute", "--authorized", "--request-id", "4f77e691-9f40-49aa-9bc4-0be2321e2c8f", "--origin-main-sha", originMainSha, "--scope", "scripts/fixtures/dashboard-free-tier-baseline-scope.json", "--catalog", output[0], "--baseline", output[1], "--parity-test", output[2]],
      env: { SUPABASE_DATABASE_READ_TOKEN: "sbp_only-read-secret", SUPABASE_PROJECT_REF: "abcdefghijklmnopqrst", TASK_ORIGIN_MAIN_SHA: originMainSha },
      gitOriginMainSha: async () => originMainSha,
      fetch: async () => { throw new Error("HTTP must not run"); },
    }), /dashboard_free_tier_catalog_output_path_invalid/);
  }
});

test("generated parity uses pg catalog definitions and detects representative object drift", async (t) => {
  const { buildDashboardFreeTierParitySql, captureDashboardFreeTierCatalog } = await import(captureUrl.href);
  const root = await makeRepo(t);
  await writeCaptureScope(root);
  const originMainSha = "b".repeat(40);
  await captureDashboardFreeTierCatalog({
    root,
    argv: ["--mode", "execute", "--authorized", "--request-id", "4f77e691-9f40-49aa-9bc4-0be2321e2c8f", "--origin-main-sha", originMainSha, "--scope", "scripts/fixtures/dashboard-free-tier-baseline-scope.json", "--catalog", "supabase/test-baselines/dashboard-free-tier-origin-main-catalog.json", "--baseline", "supabase/test-baselines/dashboard-free-tier-v1.sql", "--parity-test", "supabase/tests/dashboard_free_tier_catalog_parity_test.sql"],
    env: { SUPABASE_DATABASE_READ_TOKEN: "sbp_only-read-secret", SUPABASE_PROJECT_REF: "abcdefghijklmnopqrst", TASK_ORIGIN_MAIN_SHA: originMainSha }, gitOriginMainSha: async () => originMainSha,
    fetch: async () => new Response(JSON.stringify({ serverMajor: 17, migrationLedger: [{ version: "20260813093446", statements: ["select 1;"], name: "registration_observation_legacy_schedule_slot_catalogs" }], catalog: completeCatalogFixture() }), { status: 201 }),
  });
  const pointer = JSON.parse(await readFile(join(root, "supabase/test-baselines/dashboard-free-tier-v1.active.json"), "utf8"));
  const parity = await readFile(join(root, "supabase/test-baselines/dashboard-free-tier-v1-captures", pointer.captureId, "parity.sql"), "utf8");
  for (const expression of ["pg_get_functiondef", "pg_get_constraintdef", "pg_get_indexdef", "pg_get_triggerdef", "pg_policy", "pg_roles", "relacl"]) assert.match(parity, new RegExp(expression));
  assert.doesNotMatch(parity, /is\(encode\(digest\(\$\$[a-f0-9]{64}:/u);
  await withPostgres17(t, ({ psql }) => {
    const roleFingerprint = '{"login": false, "inherit": true, "superuser": false}';
    const catalog = [{ objectKind: "role", schema: "", identity: "anon", definitionSha256: createHash("sha256").update(roleFingerprint).digest("hex") }];
    const matching = psql(`set search_path to public, extensions, pg_catalog;\n${buildDashboardFreeTierParitySql(catalog)}`);
    assert.equal(matching.status, 0, matching.stdout + matching.stderr);
    assert.match(matching.stdout, /ok 1 - catalog role \.anon fingerprint/u);
    const drifted = psql(`set search_path to public, extensions, pg_catalog;\n${buildDashboardFreeTierParitySql([{ ...catalog[0], definitionSha256: "a".repeat(64) }])}`);
    assert.equal(drifted.status, 0, drifted.stderr);
    assert.match(drifted.stdout, /not ok 1 - catalog role \.anon fingerprint/u);
  });
});

function completeCatalogFixture(functionIdentity = "get_dashboard_summary_sources_v1()") {
  return [
    { objectKind: "role", schema: "", identity: "anon", definition: "create role anon" },
    { objectKind: "schema", schema: "", identity: "public", definition: "create schema public" },
    { objectKind: "type", schema: "public", identity: "class_status", definition: "create type public.class_status as enum ('x')" },
    { objectKind: "sequence", schema: "public", identity: "classes_id_seq", definition: "create sequence public.classes_id_seq" },
    { objectKind: "table", schema: "public", identity: "classes", definition: "create table public.classes (id text primary key)" },
    { objectKind: "default", schema: "public", identity: "classes.id", definition: "alter table public.classes alter column id set default 'x'" },
    { objectKind: "constraint", schema: "public", identity: "classes.classes_pkey", definition: "alter table public.classes add constraint classes_pkey primary key (id)" },
    { objectKind: "index", schema: "public", identity: "classes_id_idx", definition: "create index classes_id_idx on public.classes (id)" },
    { objectKind: "function", schema: "public", identity: functionIdentity, definition: `create function public.${functionIdentity} returns jsonb language sql as 'select ''{}''::jsonb'` },
    { objectKind: "rls", schema: "public", identity: "classes", definition: "alter table public.classes enable row level security" },
    { objectKind: "policy", schema: "public", identity: "classes.authenticated_select", fingerprint: JSON.stringify({ command: "r", roles: ["authenticated"], using: "true", check: null, permissive: true }) },
    { objectKind: "grant", schema: "public", identity: "classes.authenticated", definition: "grant select on public.classes to authenticated" },
    { objectKind: "trigger", schema: "public", identity: "classes.before.insert.01.normalize", definition: "create trigger normalize before insert on public.classes execute function public.normalize()" },
  ];
}

test("notification settings prerequisite restores exact historical function bodies and contract seed", async () => {
  const fixture = await readFile(new URL("../scripts/fixtures/dashboard-free-tier-notification-settings-prerequisites.sql", import.meta.url), "utf8");
  for (const [path, names] of [
    ["20260803140000_notification_content_contracts.sql", ["dashboard_private.notification_content_event_spec_v1", "dashboard_private.notification_content_variable_v1", "dashboard_private.notification_content_contract_for_identity_v1", "dashboard_private.notification_content_contract_for_rule_v1", "dashboard_private.notification_template_compliance_v1", "dashboard_private.notification_control_plane_snapshot_v1", "public.save_notification_control_plane_v2", "public.save_notification_control_plane_with_override_v2"]],
    ["20260803150000_notification_makeup_content_single_writer.sql", ["dashboard_private.mirror_makeup_notification_template_v1", "public.save_notification_control_plane_v2"]],
    ["20260805101000_notification_control_plane_template_variable_wire_contract.sql", ["dashboard_private.notification_control_plane_snapshot_v1"]],
    ["20260806123000_notification_korean_template_tokens.sql", ["dashboard_private.notification_template_contract_violations_v1"]],
  ]) {
    const source = await readFile(new URL(`../supabase/migrations/${path}`, import.meta.url), "utf8");
    assert.ok(fixture.includes(`-- source-sha256: ${createHash("sha256").update(source).digest("hex")}`));
    for (const name of names) {
      const start = source.indexOf(`create or replace function ${name}(`);
      assert.ok(start >= 0);
      const end = source.indexOf("\n$$;", start) + 4;
      assert.ok(fixture.includes(source.slice(start, end)), name);
    }
    if (path.includes("content_contracts")) {
      const ddlStart = source.indexOf("alter table dashboard_private.notification_settings_ui_registry");
      const ddlEnd = source.indexOf("with fixed_event_catalog", ddlStart);
      assert.ok(fixture.includes(source.slice(ddlStart, ddlEnd).trim()));
      const start = source.indexOf("insert into dashboard_private.notification_rule_content_contracts(");
      const end = source.indexOf("\non conflict do nothing;", start) + 24;
      assert.ok(fixture.includes(source.slice(start, end).trim()));
    }
  }
  assert.match(fixture, /isolated_notification_settings_fixture_state_invalid/u);
  const topLevel = fixture.replace(/create or replace function[\s\S]*?\n\$\$;/gu, "");
  assert.doesNotMatch(topLevel, /update dashboard_private\.notification_runtime_flags|update dashboard_private\.notification_rules/u);
});

test("lint failure diagnostics retain errors before truncating unrelated warnings", async () => {
  const { summarizeLintErrors, sanitizeChildDiagnostic } = await import(runnerUrl);
  const output = JSON.stringify([{ function: "public.settings_v1", issues: [{ level: "error", message: "missing dependency", sqlState: "42883" }] }, { function: "public.legacy_warning", issues: [{ level: "warning", message: "x".repeat(16000) }] }]);
  const result = sanitizeChildDiagnostic(summarizeLintErrors(output));
  assert.match(result, /public\.settings_v1/u);
  assert.match(result, /42883/u);
  assert.doesNotMatch(result, /legacy_warning/u);
  assert.equal(summarizeLintErrors("not json"), "not json");
});

test("isolated CI parses both migration-equivalence gates", async () => {
  const { parseIsolatedDbArguments } = await import(runnerUrl.href);
  const parsed = parseIsolatedDbArguments(["--transactional-preflight", "--verify-local-ledger"]);
  assert.equal(parsed.transactionalPreflight, true);
  assert.equal(parsed.verifyLocalLedger, true);
});

test("isolated CI rejects external networks, wrong ownership, IPv6 and broad port publication", async () => {
  const { validateInternalNetwork, validateInternalContainer, validateInternalRoutes } = await import(runnerUrl.href);
  const runtime = { projectId: "tips_supabase_db_qa_fixture", networkName: "tips_supabase_db_qa_fixture_internal", ports: { db: 55500 } };
  const networkId = "a".repeat(64);
  const network = { Id: networkId, Name: runtime.networkName, Internal: true, Driver: "bridge", EnableIPv6: false,
    Options: { "com.docker.network.bridge.host_binding_ipv4": "127.0.0.1" }, Labels: { "tips.isolated-db-qa": runtime.projectId } };
  assert.equal(validateInternalNetwork(JSON.stringify([network]), runtime, networkId), true);
  for (const changed of [{ Internal: false }, { EnableIPv6: true }, { Labels: {} }, { Options: {} }, { Name: "bridge" }]) {
    assert.throws(() => validateInternalNetwork(JSON.stringify([{ ...network, ...changed }]), runtime, networkId), /network_invalid/u);
  }
  const container = { Name: `/supabase_db_${runtime.projectId}`, State: { Running: true },
    HostConfig: { NetworkMode: networkId, PortBindings: { "5432/tcp": [{ HostIp: "", HostPort: "55500" }] } },
    NetworkSettings: { Networks: { [runtime.networkName]: { NetworkID: networkId } }, Ports: { "5432/tcp": [{ HostIp: "127.0.0.1", HostPort: "55500" }] } } };
  assert.equal(validateInternalContainer(JSON.stringify([container]), runtime, networkId), true);
  const dual = structuredClone(container); dual.NetworkSettings.Networks.bridge = { NetworkID: "b".repeat(64) };
  assert.throws(() => validateInternalContainer(JSON.stringify([dual]), runtime, networkId), /container_network_invalid/u);
  const exposed = structuredClone(container); exposed.NetworkSettings.Ports["5432/tcp"][0].HostIp = "0.0.0.0";
  assert.throws(() => validateInternalContainer(JSON.stringify([exposed]), runtime, networkId), /port_binding_invalid/u);
  const pending = structuredClone(container); delete pending.NetworkSettings.Ports["5432/tcp"];
  assert.equal(validateInternalContainer(JSON.stringify([pending]), runtime, networkId, { allowPendingPublication: true }), false);
  assert.throws(() => validateInternalContainer(JSON.stringify([pending]), runtime, networkId), /port_binding_invalid/u);
  for (const published of [null, {}, "malformed", [{ HostIp: "0.0.0.0", HostPort: "55500" }]]) {
    const invalid = structuredClone(pending); invalid.NetworkSettings.Ports["5432/tcp"] = published;
    assert.throws(() => validateInternalContainer(JSON.stringify([invalid]), runtime, networkId, { allowPendingPublication: true }), /port_binding_invalid/u);
  }
  for (const requested of [null, [], [{}], [{ HostIp: "0.0.0.0", HostPort: "55500" }], [{ HostIp: "", HostPort: "55501" }]]) {
    const invalid = structuredClone(pending); invalid.HostConfig.PortBindings["5432/tcp"] = requested;
    assert.throws(() => validateInternalContainer(JSON.stringify([invalid]), runtime, networkId, { allowPendingPublication: true }), /port_binding_invalid/u);
  }
  for (const changed of [{ Name: "/supabase_db_other" }, { State: { Running: false } }, { HostConfig: { NetworkMode: "bridge" } }]) {
    assert.throws(() => validateInternalContainer(JSON.stringify([{ ...pending, ...changed }]), runtime, networkId, { allowPendingPublication: true }), /container_network_invalid/u);
  }
  const pendingDual = structuredClone(pending); pendingDual.NetworkSettings.Networks.bridge = { NetworkID: "b".repeat(64) };
  assert.throws(() => validateInternalContainer(JSON.stringify([pendingDual]), runtime, networkId, { allowPendingPublication: true }), /container_network_invalid/u);
  assert.equal(validateInternalContainer(JSON.stringify([pending]), runtime, networkId, { allowEmptyPublicationMap: true, allowUnpublished: true }), true);
  assert.throws(() => validateInternalContainer(JSON.stringify([pending]), runtime, networkId, { allowEmptyPublicationMap: true }), /port_binding_invalid/u);
  let relayChecks = 0; const ownedRelay = { assertBoundary: () => { relayChecks += 1; return true; } };
  assert.equal(validateInternalContainer(JSON.stringify([pending]), runtime, networkId, { allowEmptyPublicationMap: true, relay: ownedRelay }), true);
  assert.equal(relayChecks, 1);
  for (const ports of [undefined, null, [], "malformed", { "other/tcp": [] }, { "5432/tcp": null }]) {
    const invalid = structuredClone(pending); invalid.NetworkSettings.Ports = ports;
    assert.throws(() => validateInternalContainer(JSON.stringify([invalid]), runtime, networkId, { allowEmptyPublicationMap: true, relay: ownedRelay }), /port_binding_invalid/u);
  }
  assert.equal(relayChecks, 1, "unknown publication shapes cannot reach the relay assertion");
  const route = "Iface Destination Gateway Flags RefCnt Use Metric Mask MTU Window IRTT\neth0 000011AC 00000000 0001 0 0 0 0000FFFF 0 0 0\n";
  assert.equal(validateInternalRoutes(route), true);
  assert.throws(() => validateInternalRoutes(`${route}eth0 00000000 010011AC 0003 0 0 0 00000000 0 0 0\n`), /default_route_forbidden/u);
  assert.throws(() => validateInternalRoutes("missing route table"), /route_invalid/u);
});

test("isolated CI accepts only the exact owned null port with explicit relay proof", async () => {
  const { validateInternalContainer } = await import(runnerUrl.href);
  const runtime = { projectId: "tips_supabase_db_qa_fixture", networkName: "tips_supabase_db_qa_fixture_internal", ports: { db: 55500 } };
  const networkId = "a".repeat(64);
  const container = { Name: `/supabase_db_${runtime.projectId}`, State: { Running: true },
    HostConfig: { NetworkMode: networkId, PortBindings: { "5432/tcp": [{ HostIp: "", HostPort: "55500" }] } },
    NetworkSettings: { Networks: { [runtime.networkName]: { NetworkID: networkId } }, Ports: { "5432/tcp": null } } };
  const validate = (value, options = {}) => validateInternalContainer(JSON.stringify([value]), runtime, networkId, options);
  let assertions = 0;
  const relay = { assertBoundary: () => { assertions += 1; return true; } };
  assert.throws(() => validate(container, { relay }), /port_binding_invalid/u, "default remains strict");
  assert.throws(() => validate(container, { allowNullPublication: true }), /port_binding_invalid/u, "ready needs an owned relay");
  assert.equal(validate(container, { allowNullPublication: true, allowUnpublished: true }), true, "startup eligibility only");
  assert.equal(assertions, 0);
  assert.equal(validate(container, { allowNullPublication: true, relay }), true);
  assert.equal(assertions, 1);
  assert.throws(() => validate(container, { allowNullPublication: true, relay: { assertBoundary: () => { throw Error("relay_invalid"); } } }), /relay_invalid/u);
  const invalidMaps = [undefined, null, [], "malformed", {}, { "other/tcp": null }, { "5432/udp": null },
    { "5432/tcp": null, "other/tcp": [] }, { "5432/tcp": {} }, { "5432/tcp": "null" },
    { "5432/tcp": [{ HostIp: "0.0.0.0", HostPort: "55500" }] }, { "5432/tcp": [{ HostIp: "::", HostPort: "55500" }] },
    { "5432/tcp": [{ HostIp: "127.0.0.1", HostPort: "55501" }] }];
  for (const ports of invalidMaps) {
    const value = structuredClone(container); value.NetworkSettings.Ports = ports;
    assert.throws(() => validate(value, { allowNullPublication: true, relay }), /port_binding_invalid/u);
  }
  for (const requested of [undefined, null, {}, { "5432/tcp": [] }, { "5432/tcp": [{ HostIp: "", HostPort: "55501" }] },
    { "5432/tcp": [{ HostIp: "0.0.0.0", HostPort: "55500" }] }, { ...container.HostConfig.PortBindings, "other/tcp": [] }]) {
    const value = structuredClone(container); value.HostConfig.PortBindings = requested;
    assert.throws(() => validate(value, { allowNullPublication: true, relay }), /port_binding_invalid/u);
  }
  for (const changed of [{ Name: "/supabase_db_other" }, { State: { Running: false } }, { HostConfig: { NetworkMode: "bridge" } }]) {
    assert.throws(() => validate({ ...container, ...changed }, { allowNullPublication: true, relay }), /container_network_invalid/u);
  }
  const dual = structuredClone(container); dual.NetworkSettings.Networks.bridge = { NetworkID: "b".repeat(64) };
  assert.throws(() => validate(dual, { allowNullPublication: true, relay }), /container_network_invalid/u);
  assert.equal(assertions, 1, "unknown or unsafe shapes never reach relay proof");
});

test("isolated CI checks native fixture and forward ledger without inventing production history", async () => {
  const { validateIsolatedMigrationLedger } = await import(runnerUrl.href);
  const versions = ["20261002114145", "20261002130443"];
  const fixture = Array.from({ length: 7 }, (_, index) => ({ local: String(index).padStart(14, "0"), remote: String(index).padStart(14, "0"), time: "fixture" }));
  const receipt = (rows) => JSON.stringify({ message: "Migrations listed", migrations: rows });
  const pending = [...fixture, ...versions.map((local) => ({ local, remote: "", time: "forward" }))];
  assert.deepEqual(validateIsolatedMigrationLedger(receipt(pending), { forwardVersions: versions, applied: false }), { fixtureMigrations: 7, forwardMigrations: 2, applied: false });
  const applied = pending.map((row) => ({ ...row, remote: row.local }));
  assert.equal(validateIsolatedMigrationLedger(receipt(applied), { forwardVersions: versions }).applied, true);
  const table = ["Local | Remote | Time", "------|--------|-----", ...applied.map((row) => `${row.local} | ${row.remote} | ${row.time}`)].join("\n");
  assert.equal(validateIsolatedMigrationLedger(table, { forwardVersions: versions }).forwardMigrations, 2);
  for (const rows of [pending, applied.slice(1), [...applied, { local: "20261003123456", remote: "20261003123456", time: "unknown" }], [...applied, applied[0]]]) {
    assert.throws(() => validateIsolatedMigrationLedger(receipt(rows), { forwardVersions: versions }), /ledger_(drift|invalid)/u);
  }
});

test("isolated CI stops unsafe containers before staging repository SQL", async (t) => {
  const { runIsolatedSupabaseDbTests } = await import(runnerUrl.href);
  const root = await makeRepo(t); await configureEmptyReviewedRunnerRepo(root);
  const commands = []; const logs = [];
  await assert.rejects(runIsolatedSupabaseDbTests({ root, argv: ["--execute", "--authorized", "--request-id", "unsafe-network-runtime-fixture"],
    tempDirectory: await makeRunnerTempDirectory(t), allocatePort: (() => { let port = 56100; return () => ++port; })(),
    executeNetwork: async (invocation) => {
      commands.push(invocation);
      const result = await isolatedNetworkFixture(invocation);
      if (invocation.args[0] === "inspect") {
        const containers = JSON.parse(result.stdout); containers[0].NetworkSettings.Networks.bridge = { NetworkID: "b".repeat(64) };
        result.stdout = JSON.stringify(containers);
      }
      return result;
    },
    executeProcess: async (invocation) => {
      commands.push(invocation);
      if (invocation.args[0] === "db" && invocation.args[1] === "start") {
        await assert.rejects(readFile(join(invocation.cwd, "supabase/migrations/00000000000000_dashboard_free_tier_test_baseline.sql")), { code: "ENOENT" });
      }
      return { code: 0, stdout: "", stderr: "" };
    }, log: (entry) => logs.push(JSON.parse(entry)),
  }), /container_network_invalid/u);
  assert.equal(commands.some((call) => call.args[0] === "migration"), false);
  assert.equal(commands.filter((call) => call.args[0] === "stop").length, 1);
  assert.equal(commands.filter((call) => call.args[0] === "network" && call.args[1] === "rm").length, 1);
  assert.deepEqual(logs.at(-1), { cleanup: "succeeded", stop: "succeeded", network: "succeeded", tempRoot: "removed" });
});

test("isolated CI port rejection diagnoses startup and ready bindings without exposing inspect secrets or staging SQL", async (t) => {
  const { runIsolatedSupabaseDbTests } = await import(runnerUrl.href);
  const root = await makeRepo(t); await configureEmptyReviewedRunnerRepo(root);
  const secret = "synthetic-inspect-private-value-DO-NOT-LOG";
  for (const [phase, publishedShape] of [["startup", "null"], ["startup", "broad"], ["ready", "broad"], ["ready", "undefined"], ["startup", "invalid-scalars"]]) {
    const commands = []; const logs = []; let inspectCount = 0;
    await assert.rejects(runIsolatedSupabaseDbTests({ root,
      argv: ["--execute", "--authorized", "--request-id", `port-diagnostic-${phase}-${publishedShape}`],
      tempDirectory: await makeRunnerTempDirectory(t), allocatePort: (() => { let port = 56120; return () => ++port; })(),
      executeNetwork: async (invocation) => {
        commands.push(invocation);
        const result = await isolatedNetworkFixture(invocation);
        if (invocation.args[0] === "inspect" && (++inspectCount === 1 ? phase === "startup" : true)) {
          const containers = JSON.parse(result.stdout); const container = containers[0];
          container.Config = { Env: [`SUPABASE_ACCESS_TOKEN=${secret}`, `PRIVATE_KEY=${secret}`], Other: secret };
          container.HostConfig.Binds = [`${secret}:/private`];
          container.NetworkSettings.Ports["other/tcp"] = [{ HostIp: secret, HostPort: secret }];
          container.NetworkSettings.Ports["5432/tcp"] = publishedShape === "undefined" ? undefined : publishedShape === "null" ? null
            : [{ HostIp: publishedShape === "invalid-scalars" ? secret : "0.0.0.0", HostPort: "56122", privateField: secret }];
          if (publishedShape === "invalid-scalars") container.HostConfig.PortBindings["5432/tcp"][0].HostPort = secret;
          result.stdout = JSON.stringify(containers);
        }
        return result;
      },
      executeProcess: async (invocation) => {
        commands.push(invocation);
        if (invocation.args[0] === "stop") assert.deepEqual(await readdir(join(invocation.cwd, "supabase/migrations")), [], "rejected boundary cannot stage repository SQL");
        return { code: 0, stdout: "", stderr: "" };
      }, log: (entry) => logs.push(JSON.parse(entry)),
    }), /isolated_supabase_db_port_binding_invalid/u);
    const diagnostic = logs.find((entry) => entry.event === "isolated_supabase_db_port_binding_rejected");
    assert.equal(diagnostic.phase, phase); assert.equal(diagnostic.running, true);
    assert.match(diagnostic.container, /^supabase_db_tips_supabase_db_qa_[a-f0-9]{12}$/u);
    assert.equal(diagnostic.requested5432.shape, "array");
    if (["null", "undefined"].includes(publishedShape)) assert.deepEqual(diagnostic.published5432, { shape: publishedShape });
    else {
      assert.equal(diagnostic.published5432.values[0].HostIp, publishedShape === "invalid-scalars" ? "[invalid]" : "0.0.0.0");
      assert.equal(diagnostic.published5432.values[0].HostPort, "56122");
    }
    if (publishedShape === "invalid-scalars") assert.equal(diagnostic.requested5432.values[0].HostPort, "[invalid]");
    assert.doesNotMatch(JSON.stringify(logs), new RegExp(secret, "u"));
    assert.doesNotMatch(JSON.stringify(diagnostic), /Config|Env|PRIVATE_KEY|SUPABASE_ACCESS_TOKEN|Binds|other\/tcp|privateField/u);
    assert.equal(commands.some((call) => ["migration", "test", "status"].includes(call.args[0]) || call.args[1] === "lint"), false);
    assert.equal(commands.filter((call) => call.args[0] === "stop").length, 1);
    assert.equal(commands.filter((call) => call.args[0] === "network" && call.args[1] === "rm").length, 1);
    assert.equal(logs.some((entry) => entry.event === "isolated_supabase_db_network_verified"), false);
    assert.deepEqual(logs.at(-1), { cleanup: "succeeded", stop: "succeeded", network: "succeeded", tempRoot: "removed" });
  }
});

test("isolated CI waits only for startup publication metadata and preserves terminal failure and cleanup", async (t) => {
  const { runIsolatedSupabaseDbTests } = await import(runnerUrl.href);
  const root = await makeRepo(t); await configureEmptyReviewedRunnerRepo(root);
  for (const scenario of ["becomes-ready", "becomes-unpublished", "becomes-broad", "invalid-requested", "invalid-network", "start-finished", "start-failed"]) {
    const commands = []; const logs = []; let inspectCount = 0; let finishStart; let relayOpened = false; let relayClosed = false;
    const success = scenario === "becomes-ready" || scenario === "becomes-unpublished";
    const run = runIsolatedSupabaseDbTests({ root,
      argv: ["--execute", "--authorized", "--request-id", `pending-publication-${scenario}`],
      tempDirectory: await makeRunnerTempDirectory(t), allocatePort: (() => { let port = 56140; return () => ++port; })(),
      executeNetwork: async (invocation) => {
        commands.push(invocation);
        const result = await isolatedNetworkFixture(invocation);
        if (invocation.args[0] === "inspect") {
          inspectCount += 1;
          const containers = JSON.parse(result.stdout); const container = containers[0];
          if (inspectCount === 1 || !["becomes-ready", "becomes-unpublished", "becomes-broad"].includes(scenario)) delete container.NetworkSettings.Ports;
          else if (scenario === "becomes-unpublished") container.NetworkSettings.Ports["5432/tcp"] = [];
          else if (scenario === "becomes-broad") container.NetworkSettings.Ports["5432/tcp"][0].HostIp = "0.0.0.0";
          if (scenario === "invalid-requested") container.HostConfig.PortBindings["5432/tcp"][0].HostIp = "0.0.0.0";
          if (scenario === "invalid-network") container.NetworkSettings.Networks.bridge = { NetworkID: "b".repeat(64) };
          if (success && inspectCount === 2) finishStart();
          result.stdout = JSON.stringify(containers);
        }
        return result;
      },
      executeProcess: async (invocation) => {
        commands.push(invocation);
        if (invocation.args[0] === "db" && invocation.args[1] === "start") {
          if (scenario === "start-finished") return { code: 0, stdout: "", stderr: "" };
          if (scenario === "start-failed") return { code: 1, stdout: "", stderr: "synthetic_start_failed" };
          return new Promise((resolveStart) => {
            finishStart = () => resolveStart({ code: 0, stdout: "", stderr: "" });
            invocation.signal.addEventListener("abort", finishStart, { once: true });
          });
        }
        if (invocation.args[0] === "migration") assert.ok(inspectCount >= 3, "SQL waits for publication and strict ready recheck");
        if (invocation.args[0] === "status") return { code: 0, stdout: JSON.stringify({ DB_URL: "postgresql://postgres:postgres@127.0.0.1:56142/postgres" }), stderr: "" };
        if (invocation.args[0] === "stop" && !success) assert.deepEqual(await readdir(join(invocation.cwd, "supabase/migrations")), []);
        return { code: 0, stdout: "", stderr: "" };
      },
      createRelay: async () => {
        assert.equal(scenario, "becomes-unpublished"); assert.ok(inspectCount >= 2, "missing metadata never creates a relay");
        relayOpened = true;
        return { assertBoundary: () => { assert.equal(relayClosed, false); return true; }, close: async () => { relayClosed = true; } };
      }, log: (entry) => logs.push(JSON.parse(entry)),
    });
    if (success) {
      assert.equal((await run).status, "passed");
      assert.equal(logs.some((entry) => entry.event === "isolated_supabase_db_network_verified"), true);
      assert.equal(relayOpened, scenario === "becomes-unpublished"); assert.equal(relayClosed, relayOpened);
    } else {
      const error = scenario === "invalid-network" ? /container_network_invalid/u : scenario === "start-failed" ? /child_failed/u : /port_binding_invalid/u;
      await assert.rejects(run, error);
      assert.equal(commands.some((call) => ["migration", "test", "status"].includes(call.args[0])), false);
      assert.equal(relayOpened, false);
      assert.equal(logs.some((entry) => entry.event === "isolated_supabase_db_network_verified"), false);
      if (scenario === "start-finished") assert.equal(logs.find((entry) => entry.event === "isolated_supabase_db_port_binding_rejected").phase, "ready");
      if (["invalid-requested", "invalid-network", "start-failed"].includes(scenario)) assert.equal(inspectCount, 1, "invalid boundary or failed CLI cannot keep polling");
    }
    assert.equal(commands.filter((call) => call.args[0] === "stop").length, 1);
    assert.equal(commands.filter((call) => call.args[0] === "network" && call.args[1] === "rm").length, 1);
    assert.deepEqual(logs.at(-1), { cleanup: "succeeded", stop: "succeeded", network: "succeeded", tempRoot: "removed" });
  }
});

test("isolated CI pending publication still reaches the existing startup deadline without SQL", async (t) => {
  const { runIsolatedSupabaseDbTests } = await import(runnerUrl.href);
  const root = await makeRepo(t); await configureEmptyReviewedRunnerRepo(root);
  const commands = []; const logs = []; let startInvoked = false; let startAborted = false; let clockCalls = 0;
  const originalNow = Date.now;
  const clock = t.mock.method(Date, "now", () => startInvoked ? ++clockCalls * 120001 : originalNow());
  try {
    await assert.rejects(runIsolatedSupabaseDbTests({ root,
      argv: ["--execute", "--authorized", "--request-id", "pending-publication-deadline"],
      tempDirectory: await makeRunnerTempDirectory(t), allocatePort: (() => { let port = 56160; return () => ++port; })(),
      executeNetwork: async (invocation) => {
        commands.push(invocation); const result = await isolatedNetworkFixture(invocation);
        if (invocation.args[0] === "inspect") {
          const containers = JSON.parse(result.stdout); delete containers[0].NetworkSettings.Ports;
          result.stdout = JSON.stringify(containers);
        }
        return result;
      },
      executeProcess: async (invocation) => {
        commands.push(invocation);
        if (invocation.args[0] === "db" && invocation.args[1] === "start") {
          startInvoked = true;
          return new Promise((resolveStart) => invocation.signal.addEventListener("abort", () => { startAborted = true; resolveStart({ code: 0, stdout: "", stderr: "" }); }, { once: true }));
        }
        if (invocation.args[0] === "stop") assert.deepEqual(await readdir(join(invocation.cwd, "supabase/migrations")), []);
        return { code: 0, stdout: "", stderr: "" };
      }, createRelay: async () => { throw new Error("missing_publication_cannot_create_relay"); }, log: (entry) => logs.push(JSON.parse(entry)),
    }), /isolated_supabase_db_start_timeout/u);
  } finally { clock.mock.restore(); }
  assert.equal(startAborted, true); assert.ok(clockCalls >= 2);
  assert.equal(commands.some((call) => ["migration", "test", "status"].includes(call.args[0])), false);
  assert.deepEqual(logs.at(-1), { cleanup: "succeeded", stop: "succeeded", network: "succeeded", tempRoot: "removed" });
});

test("isolated CI retains only bounded safe first and last pending maps on the original CLI error", async (t) => {
  const { runIsolatedSupabaseDbTests } = await import(runnerUrl.href);
  const root = await makeRepo(t); await configureEmptyReviewedRunnerRepo(root);
  const secret = "synthetic-pending-map-private-value-DO-NOT-LOG";
  const commands = []; const logs = []; let inspectCount = 0; let finishStart;
  await assert.rejects(runIsolatedSupabaseDbTests({ root,
    argv: ["--execute", "--authorized", "--request-id", "pending-map-diagnostic-error"],
    tempDirectory: await makeRunnerTempDirectory(t), allocatePort: (() => { let port = 56180; return () => ++port; })(),
    executeNetwork: async (invocation) => {
      commands.push(invocation); const result = await isolatedNetworkFixture(invocation);
      if (invocation.args[0] === "exec" && invocation.args[2] === "pg_isready") return { code: 1, stdout: "", stderr: "" };
      if (invocation.args[0] === "inspect") {
        inspectCount += 1;
        const containers = JSON.parse(result.stdout); const container = containers[0];
        container.Config = { Env: [`PRIVATE_KEY=${secret}`] };
        container.HostConfig.PortBindings["5432/tcp"][0].privateField = secret;
        container.NetworkSettings.Ports = inspectCount === 1 ? {} : Object.fromEntries(Array.from({ length: 40 }, (_, index) => [
          `${secret}_${index}/tcp`, [{ HostIp: secret, HostPort: secret }],
        ]));
        if (inspectCount >= 3) finishStart();
        result.stdout = JSON.stringify(containers);
      }
      return result;
    },
    executeProcess: async (invocation) => {
      commands.push(invocation);
      if (invocation.args[0] === "db" && invocation.args[1] === "start") return new Promise((resolveStart) => {
        finishStart = () => resolveStart({ code: 1, stdout: "", stderr: "synthetic_start_failed" });
        invocation.signal.addEventListener("abort", finishStart, { once: true });
      });
      if (invocation.args[0] === "stop") assert.deepEqual(await readdir(join(invocation.cwd, "supabase/migrations")), []);
      return { code: 0, stdout: "", stderr: "" };
    }, createRelay: async () => { throw new Error("pending_map_must_not_create_relay"); }, log: (entry) => logs.push(JSON.parse(entry)),
  }), /isolated_supabase_db_child_failed/u);
  const pending = logs.filter((entry) => entry.event === "isolated_supabase_db_port_publication_pending");
  assert.equal(pending.length, 2, "first pending logs once; only the final pending snapshot repeats on CLI failure");
  assert.equal(pending[0].snapshot, "first_pending"); assert.equal(pending[1].snapshot, "last_pending");
  assert.equal(pending[1].reason, "start_error");
  assert.deepEqual(pending[0].publicationMap, { shape: "object", entryCount: 0, entryCountCapped: false, has5432: false });
  assert.deepEqual(pending[1].publicationMap, { shape: "object", entryCount: 32, entryCountCapped: true, has5432: false });
  for (const entry of pending) {
    assert.deepEqual(entry.published5432, { shape: "undefined" });
    assert.equal(entry.requested5432.values[0].HostIp, ""); assert.equal(entry.requested5432.values[0].HostPort, "56182");
  }
  assert.doesNotMatch(JSON.stringify(logs), new RegExp(secret, "u"));
  assert.doesNotMatch(JSON.stringify(pending), /PRIVATE_KEY|Env|Config|privateField/u);
  assert.equal(commands.some((call) => ["migration", "test", "status"].includes(call.args[0])), false);
  assert.equal(logs.some((entry) => entry.event === "isolated_supabase_db_network_verified"), false);
  assert.equal(commands.filter((call) => call.args[0] === "stop").length, 1);
  assert.equal(commands.filter((call) => call.args[0] === "network" && call.args[1] === "rm").length, 1);
  assert.deepEqual(logs.at(-1), { cleanup: "succeeded", stop: "succeeded", network: "succeeded", tempRoot: "removed" });
});

test("isolated CI unpublished relay requires fresh internal routes and healthy owned loopback before SQL", async (t) => {
  const { runIsolatedSupabaseDbTests } = await import(runnerUrl.href);
  const root = await makeRepo(t); await configureEmptyReviewedRunnerRepo(root);
  const scenarios = ["empty-ready", "health-waits", "array-unpublished", "default-route", "unsafe-internal", "unsafe-requested", "unsafe-exclusive",
    "undefined-map", "null-map", "partial-map", "malformed-map", "null-extra", "requested-extra", "ready-extra", "ready-wrong-port", "ready-wrong-owner", "ready-native", "ready-native-broken-relay", "ready-native-extra", "native-to-null", "ready-broad", "ready-unknown", "relay-failed", "health-cli-error", "health-ready-cli-error", "health-cli-finished"];
  for (const [publication, scenario] of ["empty-map", "null-port"].flatMap((publication) => scenarios.map((scenario) => [publication, scenario]))) {
    const commands = []; const logs = []; const order = [];
    let startSignal; let finishStart; let inspectCount = 0; let networkInspectCount = 0; let routeCount = 0; let healthCount = 0; let relayOpened = false; let relayClosed = false;
    const success = ["empty-ready", "health-waits", "array-unpublished", "ready-native"].includes(scenario);
    const terminalUnknown = ["undefined-map", "null-map", "partial-map", "malformed-map", "native-to-null"].includes(scenario);
    const run = runIsolatedSupabaseDbTests({ root,
      argv: ["--execute", "--authorized", "--request-id", `unpublished-relay-${publication}-${scenario}`],
      tempDirectory: await makeRunnerTempDirectory(t), allocatePort: (() => { let port = 56400; return () => ++port; })(),
      executeNetwork: async (invocation) => {
        commands.push(invocation); const result = await isolatedNetworkFixture(invocation);
        if (invocation.args[0] === "network" && invocation.args[1] === "inspect") {
          networkInspectCount += 1;
          if (networkInspectCount > 1 && !relayOpened) {
            if (invocation.signal === undefined) assert.ok(terminalUnknown || scenario === "health-cli-finished", "only terminal final-ready checks omit the startup signal");
            else { assert.equal(invocation.signal, startSignal); order.push("network-proof"); }
          }
          if (scenario === "unsafe-internal" && networkInspectCount > 1) {
            const rows = JSON.parse(result.stdout); rows[0].Internal = false; result.stdout = JSON.stringify(rows);
          }
        }
        if (invocation.args[0] === "inspect") {
          inspectCount += 1;
          const rows = JSON.parse(result.stdout); const container = rows[0]; container.NetworkSettings.Ports = publication === "null-port" ? { "5432/tcp": null } : {};
          if (scenario === "array-unpublished") container.NetworkSettings.Ports["5432/tcp"] = [];
          if (scenario === "undefined-map") delete container.NetworkSettings.Ports;
          if (scenario === "null-map") container.NetworkSettings.Ports = null;
          if (scenario === "partial-map") container.NetworkSettings.Ports = { "other/tcp": [] };
          if (scenario === "malformed-map") container.NetworkSettings.Ports = [];
          if (scenario === "null-extra") container.NetworkSettings.Ports = { "5432/tcp": null, "other/tcp": [] };
          if (scenario === "requested-extra") {
            container.NetworkSettings.Ports = { "5432/tcp": null };
            container.HostConfig.PortBindings["other/tcp"] = [];
          }
          if (relayOpened && scenario === "ready-extra") container.NetworkSettings.Ports = { "5432/tcp": null, "other/tcp": [] };
          if (relayOpened && scenario === "ready-wrong-owner") container.Name = "/supabase_db_other";
          if (relayOpened && scenario === "ready-wrong-port") container.NetworkSettings.Ports = { "5432/tcp": [{ HostIp: "127.0.0.1", HostPort: "56403" }] };
          if (relayOpened && scenario.startsWith("ready-native")) container.NetworkSettings.Ports = { "5432/tcp": [{ HostIp: "127.0.0.1", HostPort: "56402" }] };
          if (relayOpened && scenario === "ready-native-extra") container.NetworkSettings.Ports["other/tcp"] = [{ HostIp: "0.0.0.0", HostPort: "56403" }];
          if (scenario === "native-to-null") container.NetworkSettings.Ports = { "5432/tcp": inspectCount === 1 ? [{ HostIp: "127.0.0.1", HostPort: "56402" }] : null };
          if (scenario === "unsafe-requested") container.HostConfig.PortBindings["5432/tcp"][0].HostIp = "0.0.0.0";
          if (scenario === "unsafe-exclusive") container.NetworkSettings.Networks.bridge = { NetworkID: "b".repeat(64) };
          if (relayOpened && scenario === "ready-broad") container.NetworkSettings.Ports = { "5432/tcp": [{ HostIp: "0.0.0.0", HostPort: "56402" }] };
          if (relayOpened && scenario === "ready-unknown") delete container.NetworkSettings.Ports;
          result.stdout = JSON.stringify(rows);
        }
        if (invocation.args[0] === "exec" && invocation.args[2] === "cat") {
          routeCount += 1; order.push("routes");
          if (!relayOpened) assert.equal(invocation.signal, startSignal);
          if (scenario === "default-route") result.stdout += "eth0 00000000 010011AC 0003 0 0 0 00000000 0 0 0\n";
        }
        if (invocation.args[0] === "exec" && invocation.args[2] === "pg_isready") {
          healthCount += 1; assert.equal(invocation.signal, startSignal);
          assert.deepEqual(invocation.args.slice(2), ["pg_isready", "-h", "127.0.0.1", "-p", "5432", "-U", "postgres", "-d", "postgres"]);
          assert.match(invocation.args[1], /^supabase_db_tips_supabase_db_qa_[a-f0-9]{12}$/u);
          assert.deepEqual(Object.keys(invocation.env).sort(), ["PATH", "LANG", "LC_ALL", "SUPABASE_TELEMETRY_DISABLED"].sort());
          await assert.rejects(readFile(join(invocation.cwd, "supabase/migrations/00000000000000_dashboard_free_tier_test_baseline.sql")), { code: "ENOENT" });
          const notReady = (scenario === "health-waits" && healthCount === 1) || ["health-cli-error", "health-cli-finished"].includes(scenario);
          order.push(notReady ? "health-not-ready" : "health-ready");
          if (["health-cli-error", "health-ready-cli-error"].includes(scenario)) finishStart(1);
          if (scenario === "health-cli-finished") finishStart(0);
          return { code: notReady ? 1 : 0, stdout: "", stderr: "" };
        }
        return result;
      },
      executeProcess: async (invocation) => {
        commands.push(invocation);
        if (invocation.args[0] === "db" && invocation.args[1] === "start") {
          startSignal = invocation.signal;
          if (terminalUnknown) return { code: 0, stdout: "", stderr: "" };
          return new Promise((resolveStart) => {
            finishStart = (code = 0) => resolveStart({ code, stdout: "", stderr: code ? "synthetic_start_failed" : "" });
            invocation.signal.addEventListener("abort", () => finishStart(), { once: true });
          });
        }
        if (invocation.args[0] === "migration") {
          assert.equal(relayOpened, true); assert.ok(inspectCount >= 2); assert.ok(routeCount >= 2, "ready route recheck precedes repository SQL");
          assert.ok(logs.some((entry) => entry.event === "isolated_supabase_db_network_verified")); order.push("SQL");
        }
        if (invocation.args[0] === "status") return { code: 0, stdout: JSON.stringify({ DB_URL: "postgresql://postgres:postgres@127.0.0.1:56402/postgres" }), stderr: "" };
        if (invocation.args[0] === "stop") {
          if (!success) assert.deepEqual(await readdir(join(invocation.cwd, "supabase/migrations")), []);
          if (relayOpened) assert.equal(relayClosed, true);
        }
        return { code: 0, stdout: "", stderr: "" };
      },
      createRelay: async () => {
        assert.deepEqual(order.slice(-3), ["network-proof", "routes", "health-ready"], "owned relay follows current network/routes and successful health proof");
        if (scenario === "relay-failed") throw new Error("synthetic_relay_bind_failed");
        relayOpened = true; order.push("open-relay"); finishStart();
        return { assertBoundary: () => { assert.equal(relayOpened && !relayClosed, true); if (scenario === "ready-native-broken-relay" && inspectCount > 1) throw Error("synthetic_relay_invalid"); return true; }, close: async () => { relayClosed = true; } };
      }, log: (entry) => logs.push(JSON.parse(entry)),
    });
    if (success) {
      assert.equal((await run).status, "passed"); assert.equal(relayClosed, true);
      if (scenario === "health-waits") assert.equal(healthCount, 2);
    } else {
      const expected = scenario === "default-route" ? /default_route_forbidden/u : scenario === "unsafe-internal" ? /network_invalid/u
        : ["unsafe-exclusive", "ready-wrong-owner"].includes(scenario) ? /container_network_invalid/u : scenario === "relay-failed" ? /synthetic_relay_bind_failed/u
          : scenario === "ready-native-broken-relay" ? /synthetic_relay_invalid/u : ["health-cli-error", "health-ready-cli-error"].includes(scenario) ? /child_failed/u : /port_binding_invalid/u;
      await assert.rejects(run, expected);
      assert.equal(commands.some((call) => ["migration", "test", "status"].includes(call.args[0])), false);
      assert.equal(logs.some((entry) => entry.event === "isolated_supabase_db_network_verified"), false);
      if (!scenario.startsWith("ready-")) assert.equal(relayOpened, false);
      if (relayOpened) assert.equal(relayClosed, true);
    }
    assert.equal(commands.filter((call) => call.args[0] === "stop").length, 1);
    assert.equal(commands.filter((call) => call.args[0] === "network" && call.args[1] === "rm").length, 1);
    assert.deepEqual(logs.at(-1), { cleanup: "succeeded", stop: "succeeded", network: "succeeded", tempRoot: "removed" });
  }
});

test("isolated CI unhealthy or late-ready unpublished DB reaches the same startup deadline without relay or SQL", async (t) => {
  const { runIsolatedSupabaseDbTests } = await import(runnerUrl.href);
  const root = await makeRepo(t); await configureEmptyReviewedRunnerRepo(root);
  for (const [publication, readiness] of ["empty-map", "null-port"].flatMap((publication) => ["unhealthy", "late-ready", "aborted-ready"].map((readiness) => [publication, readiness]))) {
    const commands = []; const logs = []; let startInvoked = false; let startAborted = false; let clockCalls = 0; let startSignal; let abortStartup;
    const originalNow = Date.now; const originalSetTimeout = globalThis.setTimeout;
    const clock = t.mock.method(Date, "now", () => startInvoked && readiness !== "aborted-ready" ? ++clockCalls * 120001 : originalNow());
    const timer = t.mock.method(globalThis, "setTimeout", (callback, delay, ...args) => {
      if (delay === 120000) abortStartup = callback;
      return originalSetTimeout(callback, delay, ...args);
    });
    try {
      await assert.rejects(runIsolatedSupabaseDbTests({ root,
        argv: ["--execute", "--authorized", "--request-id", `${readiness}-${publication}-deadline`],
        tempDirectory: await makeRunnerTempDirectory(t), allocatePort: (() => { let port = 56420; return () => ++port; })(),
        executeNetwork: async (invocation) => {
          commands.push(invocation); const result = await isolatedNetworkFixture(invocation);
          if (invocation.args[0] === "inspect") { const rows = JSON.parse(result.stdout); rows[0].NetworkSettings.Ports = publication === "null-port" ? { "5432/tcp": null } : {}; result.stdout = JSON.stringify(rows); }
          if (invocation.args[0] === "exec" && invocation.args[2] === "pg_isready") {
            assert.equal(invocation.signal, startSignal);
            if (readiness === "aborted-ready") setImmediate(abortStartup);
            return { code: readiness === "unhealthy" ? 2 : 0, stdout: "", stderr: "" };
          }
          return result;
        },
        executeProcess: async (invocation) => {
          commands.push(invocation);
          if (invocation.args[0] === "db" && invocation.args[1] === "start") {
            startInvoked = true; startSignal = invocation.signal;
            return new Promise((resolveStart) => invocation.signal.addEventListener("abort", () => {
              startAborted = true;
              // Keep the owned CLI awaiting close through the health checkpoint.
              setImmediate(() => resolveStart({ code: 0, stdout: "", stderr: "" }));
            }, { once: true }));
          }
          if (invocation.args[0] === "stop") assert.deepEqual(await readdir(join(invocation.cwd, "supabase/migrations")), []);
          return { code: 0, stdout: "", stderr: "" };
        }, createRelay: async () => { throw new Error("expired_startup_cannot_create_relay"); }, log: (entry) => logs.push(JSON.parse(entry)),
      }), /isolated_supabase_db_start_timeout/u);
    } finally { clock.mock.restore(); timer.mock.restore(); }
    assert.equal(startAborted, true);
    if (readiness !== "aborted-ready") assert.ok(clockCalls >= 2);
    assert.equal(commands.some((call) => ["migration", "test", "status"].includes(call.args[0])), false);
    assert.deepEqual(logs.at(-1), { cleanup: "succeeded", stop: "succeeded", network: "succeeded", tempRoot: "removed" });
  }
});

test("isolated CI runs baseline, both builder preflights and full suite on the owned network with failure cleanup", async (t) => {
  const { runIsolatedSupabaseDbTests, sha256 } = await import(runnerUrl.href);
  const root = await makeRepo(t); await configureEmptyReviewedRunnerRepo(root);
  const fileName = "20261002114145_fixture_forward.sql";
  const contents = "begin;\ncreate table public.isolated_forward_fixture(id integer);\ncommit;\n";
  await writeFile(join(root, "supabase/migrations", fileName), contents);
  const manifestPath = join(root, "supabase/test-baselines/dashboard-free-tier-v1.manifest.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  manifest.orderedNewMigrations = [{ fileName, status: "final", sha256: sha256(contents) }];
  await writeFile(manifestPath, JSON.stringify(manifest)); await activateCanonicalBaseline(root);
  const focused = ["registration_level_test_result_parent_reconciliation_test.sql", "agent_management_calendar_test.sql"];
  for (const file of focused) await writeFile(join(root, "supabase/tests", file), await readFile(new URL(`../supabase/tests/${file}`, import.meta.url)));
  for (const scenario of ["passed", "rollback-drift", "baseline-failure", "preflight-0-failure", "preflight-1-failure", "suite-failure"]) {
    const drift = scenario === "rollback-drift";
    const expectedNetworkId = createHash("sha256").update(scenario).digest("hex");
    const failureTestIndex = ["baseline-failure", "preflight-0-failure", "preflight-1-failure", "suite-failure"].indexOf(scenario);
    let upCount = 0; let schemaCount = 0; let startedNetworkId; const preflights = []; const calls = []; const logs = []; const testCalls = [];
    const run = runIsolatedSupabaseDbTests({ root,
      argv: ["--execute", "--authorized", "--request-id", `preflight-builder-fixture-${scenario}`, "--transactional-preflight", "--verify-local-ledger", ...focused.flatMap((file) => ["--test", `supabase/tests/${file}`])],
      tempDirectory: await makeRunnerTempDirectory(t), executeNetwork: async (invocation) => {
        calls.push(invocation); const result = await isolatedNetworkFixture(invocation);
        result.stdout = result.stdout.replaceAll("a".repeat(64), expectedNetworkId);
        return result;
      },
      allocatePort: (() => { let port = 56200; return () => ++port; })(),
      executeProcess: async (invocation) => {
        calls.push(invocation);
        assert.deepEqual(Object.keys(invocation.env).sort(), ["LANG", "LC_ALL", "PATH", "SUPABASE_TELEMETRY_DISABLED"].sort());
        if (invocation.args[0] === "db" && invocation.args[1] === "start") {
          startedNetworkId = invocation.args[invocation.args.indexOf("--network-id") + 1];
          assert.equal(startedNetworkId, expectedNetworkId);
        }
        if (invocation.args[0] === "migration" && invocation.args[1] === "up") upCount += 1;
        if (invocation.args[0] === "migration" && invocation.args[1] === "list") {
          const rows = Array.from({ length: 7 }, (_, index) => ({ local: String(index).padStart(14, "0"), remote: String(index).padStart(14, "0"), time: "fixture" }));
          rows.push({ local: fileName.slice(0, 14), remote: upCount >= 3 ? fileName.slice(0, 14) : "", time: "forward" });
          return { code: 0, stdout: JSON.stringify({ message: "Migrations listed", migrations: rows }), stderr: "" };
        }
        if (invocation.command === "docker") {
          schemaCount += 1;
          return { code: 0, stdout: `${drift && schemaCount > 1 ? "b" : "a"}`.repeat(32), stderr: "" };
        }
        if (invocation.args[0] === "test" && invocation.args.at(-1).includes("isolated_transactional_preflight_")) {
          assert.equal(upCount, 2);
          const sql = await readFile(join(invocation.cwd, invocation.args.at(-1)), "utf8");
          assert.match(sql, /create table public\.isolated_forward_fixture/u); assert.match(sql, /set constraints all immediate/u);
          assert.match(sql.trim(), /rollback;$/u); preflights.push(invocation.args.at(-1));
        }
        if (invocation.args[0] === "test" && invocation.args[1] === "db") {
          assert.equal(invocation.args.filter((arg) => arg === "--network-id").length, 1);
          assert.equal(invocation.args[invocation.args.indexOf("--network-id") + 1], startedNetworkId, "every pg_prove invocation shares the actual DB-start network ID");
          assert.equal(invocation.args.includes("--local"), true);
          testCalls.push(invocation);
          if (testCalls.length - 1 === failureTestIndex) return { code: 1, stdout: "", stderr: "synthetic_pgtap_container_failed" };
          const files = invocation.args.filter((arg) => arg.startsWith("supabase/tests/")).length;
          return { code: 0, stdout: `Files=${files}, Tests=${100 + testCalls.length}, 1 wallclock secs\nResult: PASS\n`, stderr: "" };
        }
        if (invocation.args[0] === "status") return { code: 0, stdout: JSON.stringify({ DB_URL: "postgresql://postgres:postgres@127.0.0.1:56202/postgres" }), stderr: "" };
        return { code: 0, stdout: "", stderr: "" };
      }, log: (entry) => logs.push(JSON.parse(entry)),
    });
    if (drift) {
      await assert.rejects(run, /preflight_rollback_drift/u); assert.equal(upCount, 2);
      assert.equal(testCalls.length, 2);
    } else if (failureTestIndex >= 0) {
      await assert.rejects(run, /isolated_supabase_db_child_failed/u);
      assert.equal(testCalls.length, failureTestIndex + 1, "a failed pg_prove stage cannot continue to the next test stage");
      assert.equal(upCount, failureTestIndex === 0 ? 1 : failureTestIndex === 3 ? 3 : 2);
      assert.equal(calls.some((call) => call.args[0] === "status"), false);
      assert.equal(logs.find((entry) => entry.event === "isolated_supabase_db_child_failed").step, "test db");
    } else {
      const result = await run; assert.equal(upCount, 3); assert.equal(preflights.length, 2);
      assert.equal(result.verification.transactionalPreflights.length, 2);
      assert.deepEqual(result.verification.localLedger, { fixtureMigrations: 7, forwardMigrations: 1, applied: true });
      assert.equal(result.verification.sqlTests, focused.length);
    }
    const expectedStages = [
      ["supabase/tests/dashboard_free_tier_catalog_parity_test.sql", "supabase/tests/dashboard_free_tier_baseline_smoke_test.sql"],
      ["supabase/tests/isolated_transactional_preflight_0.sql"],
      ["supabase/tests/isolated_transactional_preflight_1.sql"],
      focused.map((file) => `supabase/tests/${file}`),
    ];
    assert.deepEqual(testCalls.map((call) => call.args.filter((arg) => arg.startsWith("supabase/tests/"))), expectedStages.slice(0, testCalls.length));
    const completed = logs.filter((entry) => entry.event === "isolated_supabase_db_test_completed");
    const successfulCalls = failureTestIndex >= 0 ? testCalls.slice(0, -1) : testCalls;
    assert.deepEqual(completed, successfulCalls.map((call, index) => ({
      event: "isolated_supabase_db_test_completed",
      testFiles: call.args.filter((arg) => arg.startsWith("supabase/tests/")),
      summary: { files: expectedStages[index].length, tests: 101 + index, result: "PASS" },
    })));
    assert.equal(calls.filter((call) => call.args[0] === "stop").length, 1);
    assert.equal(calls.filter((call) => call.args[0] === "network" && call.args[1] === "rm").length, 1);
    assert.deepEqual(logs.at(-1), { cleanup: "succeeded", stop: "succeeded", network: "succeeded", tempRoot: "removed" });
  }
});

test("isolated CI commits the credential prefix, tests it before restoring the suffix, and stops on ACL-test or ledger failure", async (t) => {
  const { runIsolatedSupabaseDbTests, sha256 } = await import(runnerUrl.href);
  const { AI_CREDENTIAL_PREFIX } = await import('../scripts/lib/ai-producer-receipt.mjs');
  const root = await makeRepo(t); await configureEmptyReviewedRunnerRepo(root);
  const files = ['20261003084028_prefix_fixture.sql', AI_CREDENTIAL_PREFIX.migration, '20261003091944_suffix_fixture.sql'];
  const contents = files.map((file) => `begin;\nselect '${file}';\ncommit;\n`);
  for (const [index, file] of files.entries()) await writeFile(join(root, 'supabase/migrations', file), contents[index]);
  const manifestPath = join(root, 'supabase/test-baselines/dashboard-free-tier-v1.manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  manifest.orderedNewMigrations = files.map((fileName, index) => ({ fileName, status: 'final', sha256: sha256(contents[index]) }));
  await writeFile(manifestPath, JSON.stringify(manifest)); await activateCanonicalBaseline(root);
  const prefixSql = await readFile(new URL(`../${AI_CREDENTIAL_PREFIX.test}`, import.meta.url));
  await writeFile(join(root, AI_CREDENTIAL_PREFIX.test), prefixSql);
  for (const scenario of ['passed', 'prefix-test-failure', 'prefix-ledger-drift']) {
    let upCount = 0; let prefixCalled = false; const logs = []; const calls = [];
    const run = runIsolatedSupabaseDbTests({ root,
      argv: ['--execute', '--authorized', '--request-id', `credential-prefix-${scenario}`, '--verify-local-ledger'],
      tempDirectory: await makeRunnerTempDirectory(t), executeNetwork: isolatedNetworkFixture,
      allocatePort: (() => { let port = 56600; return () => ++port; })(),
      executeProcess: async (invocation) => {
        calls.push(invocation);
        if (invocation.args[0] === 'migration' && invocation.args[1] === 'up') {
          upCount += 1;
          const staged = await readdir(join(invocation.cwd, 'supabase/migrations'));
          if (upCount === 3) {
            assert.equal(staged.includes(files[0]) && staged.includes(files[1]), true);
            assert.equal(staged.includes(files[2]), false, 'suffix is withheld from the real prefix apply');
          }
          if (upCount === 4) {
            assert.equal(prefixCalled, true, 'final apply cannot precede the committed-prefix pgTAP call');
            assert.equal((await readFile(join(invocation.cwd, 'supabase/migrations', files[2]), 'utf8')), contents[2], 'exact suffix snapshot is restored only after prefix success');
          }
        }
        if (invocation.args[0] === 'migration' && invocation.args[1] === 'list') {
          const rows = Array.from({ length: 7 }, (_, index) => ({ local: String(index).padStart(14, '0'), remote: String(index).padStart(14, '0') }));
          const applied = upCount >= 4 || scenario === 'prefix-ledger-drift' ? files : files.slice(0, 2);
          rows.push(...applied.map((file) => ({ local: file.slice(0, 14), remote: file.slice(0, 14) })));
          return { code: 0, stdout: JSON.stringify({ message: 'Migrations listed', migrations: rows }), stderr: '' };
        }
        if (invocation.args[0] === 'test' && invocation.args.includes(AI_CREDENTIAL_PREFIX.test)) {
          assert.equal(upCount, 3, 'a separate command observes the already committed prefix');
          assert.equal(invocation.args.includes('--network-id'), true);
          assert.equal((await readFile(join(invocation.cwd, AI_CREDENTIAL_PREFIX.test))).equals(prefixSql), true);
          assert.equal((await readdir(join(invocation.cwd, 'supabase/migrations'))).includes(files[2]), false);
          prefixCalled = true;
          if (scenario === 'prefix-test-failure') return { code: 1, stdout: 'Result: FAIL\n', stderr: 'synthetic_prefix_acl_regression' };
          return { code: 0, stdout: 'Files=1, Tests=13, 1 wallclock secs\nResult: PASS\n', stderr: '' };
        }
        if (invocation.args[0] === 'status') return { code: 0, stdout: JSON.stringify({ DB_URL: 'postgresql://postgres:postgres@127.0.0.1:56602/postgres' }), stderr: '' };
        return { code: 0, stdout: '', stderr: '' };
      }, log: (entry) => logs.push(JSON.parse(entry)),
    });
    if (scenario === 'passed') {
      const result = await run;
      assert.deepEqual(result.verification.credentialPrefix, { ...AI_CREDENTIAL_PREFIX, committed: true });
      assert.equal(upCount, 4);
      assert.deepEqual(logs.find((entry) => entry.event === 'isolated_supabase_db_test_completed' && entry.testFiles.includes(AI_CREDENTIAL_PREFIX.test)).summary, { files: 1, tests: 13, result: 'PASS' });
    } else {
      await assert.rejects(run, scenario === 'prefix-test-failure' ? /isolated_supabase_db_child_failed/u : /isolated_supabase_db_ledger_drift/u);
      assert.equal(upCount, 3, 'neither failed prefix verification can apply the suffix');
      assert.equal(calls.some((call) => call.args[0] === 'status'), false);
      assert.equal(logs.some((entry) => entry.event === 'isolated_ai_credential_committed_prefix_passed'), false);
    }
    assert.equal(calls.filter((call) => call.args[0] === 'stop').length, 1);
    assert.deepEqual(logs.at(-1), { cleanup: 'succeeded', stop: 'succeeded', network: 'succeeded', tempRoot: 'removed' });
  }
});

test("isolated CI uses an owned loopback relay only when internal Docker ports are unpublished", async (t) => {
  const { runIsolatedSupabaseDbTests } = await import(runnerUrl.href);
  const root = await makeRepo(t); await configureEmptyReviewedRunnerRepo(root);
  for (const failRelay of [false, true]) {
    let opened = false; let closed = false; let migrationCount = 0; const logs = [];
    const run = runIsolatedSupabaseDbTests({ root,
      argv: ["--execute", "--authorized", "--request-id", `unpublished-port-relay-${failRelay}`],
      tempDirectory: await makeRunnerTempDirectory(t), allocatePort: (() => { let port = 56300; return () => ++port; })(),
      executeNetwork: async (invocation) => {
        const result = await isolatedNetworkFixture(invocation);
        if (invocation.args[0] === "inspect") {
          const rows = JSON.parse(result.stdout); rows[0].NetworkSettings.Ports["5432/tcp"] = [];
          result.stdout = JSON.stringify(rows);
        }
        return result;
      },
      createRelay: async ({ containerName, port, env }) => {
        assert.match(containerName, /^supabase_db_tips_supabase_db_qa_[a-f0-9]{12}$/u);
        assert.equal(port, 56302); assert.equal(env.SUPABASE_ACCESS_TOKEN, undefined);
        if (failRelay) throw new Error("fixture_relay_bind_failed");
        opened = true;
        return { assertBoundary: () => { assert.equal(opened && !closed, true); return true; }, close: async () => { closed = true; } };
      },
      executeProcess: async (invocation) => {
        if (invocation.args[0] === "migration") { assert.equal(opened, true); migrationCount += 1; }
        if (invocation.args[0] === "stop" && !failRelay) assert.equal(closed, true, "relay closes before owned DB stops");
        if (invocation.args[0] === "status") return { code: 0, stdout: JSON.stringify({ DB_URL: "postgresql://postgres:postgres@127.0.0.1:56302/postgres" }), stderr: "" };
        return { code: 0, stdout: "", stderr: "" };
      }, log: (entry) => logs.push(JSON.parse(entry)),
    });
    if (failRelay) { await assert.rejects(run, /fixture_relay_bind_failed/u); assert.equal(migrationCount, 0); }
    else {
      assert.equal((await run).status, "passed"); assert.equal(closed, true);
      assert.equal(logs.find((entry) => entry.event === "isolated_supabase_db_network_verified").connection, "owned_docker_exec_loopback");
      assert.equal(logs.find((entry) => entry.event === "isolated_supabase_db_relay_cleanup").status, "succeeded");
    }
    assert.deepEqual(logs.at(-1), { cleanup: "succeeded", stop: "succeeded", network: "succeeded", tempRoot: "removed" });
  }
});

test("isolated CI relay refuses other containers and inherited production environment before listening", async () => {
  const { createOwnedLoopbackRelay } = await import("../scripts/isolated-db-loopback-relay.mjs");
  const allowed = { containerName: "supabase_db_tips_supabase_db_qa_a1b2c3d4e5f6", port: 56302, env: { PATH: process.env.PATH } };
  for (const changed of [{ containerName: "supabase_db_slnjqlzzhewblvttiidk" }, { port: 0 }, { env: { SUPABASE_ACCESS_TOKEN: "synthetic-forbidden" } }]) {
    await assert.rejects(createOwnedLoopbackRelay({ ...allowed, ...changed }), /relay_target_invalid/u);
  }
});

test("isolated CI abort waits for the owned child to exit before returning to cleanup", { timeout: 6000 }, async (t) => {
  const fixtureStarted = Date.now();
  const { processResult } = await import(runnerUrl.href);
  const root = await makeRunnerTempDirectory(t);
  const preAborted = new AbortController();
  preAborted.abort();
  await assert.rejects(processResult(process.execPath, ["--input-type=module", "-e", "import {writeFileSync} from 'node:fs';process.on('SIGTERM',()=>process.exit(0));writeFileSync('pre-aborted-started','unexpected');setInterval(()=>{},1000);"], {
    cwd: root, env: { PATH: process.env.PATH }, signal: preAborted.signal,
  }), (error) => error.name === "AbortError");
  assert.deepEqual(await readdir(root), [], "an already-aborted actual child must fail closed before readiness");
  const controller = new AbortController();
  let timer, watcher, rejectReady;
  const ready = new Promise((resolveReady, reject) => {
    rejectReady = reject;
    watcher = watch(root, (_event, file) => {
      if (file === "pid") readFile(join(root, "pid"), "utf8").then(value => resolveReady(Number(value)), reject);
    });
    watcher.on("error", reject);
  });
  const abortStartup = () => { controller.abort(); rejectReady(t.signal.reason); };
  t.signal.addEventListener("abort", abortStartup, { once: true });
  if (t.signal.aborted) abortStartup();
  const command = "import {writeFileSync,renameSync} from 'node:fs'; process.on('SIGTERM',()=>setTimeout(()=>{writeFileSync('owned-child-reaped','yes');process.exit(0)},75)); setInterval(()=>{},1000);writeFileSync('pid.pending',String(process.pid));renameSync('pid.pending','pid');";
  const child = processResult(process.execPath, ["--input-type=module", "-e", command], {
    cwd: root, env: { PATH: process.env.PATH }, signal: controller.signal,
  });
  try {
    const pid = await Promise.race([ready, child.then(() => { throw Error("owned fixture exited before readiness"); })]);
    assert.ok(Number.isInteger(pid) && pid > 0, "readiness requires the actual child PID");
    process.kill(pid, 0);
    watcher.close();
    // The same owned child is ready to handle TERM before its 400ms abort.
    timer = setTimeout(() => controller.abort(), 400);
    await assert.rejects(child, (error) => error.name === "AbortError");
    assert.equal(controller.signal.aborted, true);
    assert.equal(await readFile(join(root, "owned-child-reaped"), "utf8"), "yes");
    assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
    assert.ok(Date.now() - fixtureStarted < 5500, "startup readiness and graceful reaping must remain bounded");
  } finally {
    clearTimeout(timer);
    t.signal.removeEventListener("abort", abortStartup);
    try { watcher?.close(); } finally { controller.abort(); await child.catch(() => {}); }
  }
});

test('AI producer parity is a fixed sole-execute phase and rejects a thin/retained run before process launch',async(t)=>{
 const {parseIsolatedDbArguments,runIsolatedSupabaseDbTests,sha256}=await import(runnerUrl.href);
 const {AI_SQL_TESTS,AI_PROBES,REGISTRATION_ENROLLMENT_MIGRATION}=await import('../scripts/lib/ai-producer-receipt.mjs');
 assert.equal(parseIsolatedDbArguments(['--ai-producer-parity']).aiProducerParity,true);
 const protectedPaths=[
  'supabase/test-baselines/dashboard-free-tier-v1.manifest.json',
  'scripts/run-isolated-supabase-db-tests.mjs',
  'scripts/lib/ai-producer-receipt.mjs',
  'tests/helpers/ai-producer-receipt.test.mjs',
  'supabase/migrations/'+REGISTRATION_ENROLLMENT_MIGRATION.fileName,
 ];
 const realHashes=new Map(await Promise.all(protectedPaths.map(async(path)=>[path,sha256(await readFile(new URL('../'+path,import.meta.url)))])));
 const realManifest=JSON.parse(await readFile(new URL('../'+protectedPaths[0],import.meta.url),'utf8'));
 assert.equal(REGISTRATION_ENROLLMENT_MIGRATION.status,'final');
 assert.deepEqual(realManifest.orderedNewMigrations.find(row=>row.fileName===REGISTRATION_ENROLLMENT_MIGRATION.fileName),REGISTRATION_ENROLLMENT_MIGRATION);
 assert.equal(realHashes.get(protectedPaths.at(-1)),REGISTRATION_ENROLLMENT_MIGRATION.sha256);
 const forbiddenCalls=[];
 const forbid=(boundary)=>async()=>{forbiddenCalls.push(boundary);throw Error(boundary+' must not run');};
 const boundaries={
  executeProcess:forbid('process'),executeNetwork:forbid('network'),executeGit:forbid('git'),
  allocatePort:forbid('port'),createRelay:forbid('relay'),
 };
 const thinArgv=['--review-head','--execute','--authorized','--request-id','ai-parity-negative-only','--require-final','--ai-producer-parity'];
 try{
  // Final metadata does not authorize a thin parity run. Candidate refusal and
  // selector assertions below use only copied synthetic source/capture files.
  await assert.rejects(runIsolatedSupabaseDbTests({...boundaries,argv:thinArgv}),/^Error: isolated_ai_parity_full_run_required$/u);
  assert.deepEqual(forbiddenCalls,[]);
  const root=await makeRepo(t);await configureEmptyReviewedRunnerRepo(root);
  const manifestPath=join(root,'supabase/test-baselines/dashboard-free-tier-v1.manifest.json');
  const manifest=JSON.parse(await readFile(manifestPath,'utf8'));
  const fixtureSource='select 1;\n';
  manifest.orderedNewMigrations=[{fileName:'20260814000000_ai_parity_selector_fixture.sql',status:'final',sha256:sha256(fixtureSource)}];
  await writeFile(join(root,'supabase/migrations',manifest.orderedNewMigrations[0].fileName),fixtureSource);
  await writeFile(manifestPath,JSON.stringify(manifest));await activateCanonicalBaseline(root);
  await assert.rejects(lstat(join(root,'.git')),{code:'ENOENT'});
  const tempDirectory=await makeRunnerTempDirectory(t);
  const finalManifestBytes=await readFile(manifestPath);
  const candidateManifest=structuredClone(manifest);candidateManifest.orderedNewMigrations[0].status='candidate';
  await writeFile(manifestPath,JSON.stringify(candidateManifest));
  for(const argv of [['--review-head','--require-final'],thinArgv]){
   await assert.rejects(runIsolatedSupabaseDbTests({...boundaries,root,tempDirectory,argv}),/^Error: isolated_supabase_db_final_manifest_required$/u);
  }
  assert.deepEqual(forbiddenCalls,[]);
  await writeFile(manifestPath,finalManifestBytes);
  const plan=await runIsolatedSupabaseDbTests({...boundaries,root,argv:['--review-head','--require-final']});
  assert.equal(plan.status,'plan');assert.deepEqual(plan.manifest.orderedNewMigrations,manifest.orderedNewMigrations);
  await assert.rejects(runIsolatedSupabaseDbTests({...boundaries,root,tempDirectory,argv:thinArgv}),/^Error: isolated_ai_parity_full_run_required$/u);
  assert.deepEqual(forbiddenCalls,[]);
  const fullArgv=[...thinArgv,'--lint','--postdeploy-contract','--transactional-preflight','--verify-local-ledger',...AI_SQL_TESTS.flatMap(p=>['--test',p]),...AI_PROBES.flatMap(p=>['--probe',p])];
  await assert.rejects(runIsolatedSupabaseDbTests({...boundaries,root,tempDirectory,argv:fullArgv,retainTempRoot:true}),/^Error: isolated_ai_parity_full_run_required$/u);
  assert.deepEqual(forbiddenCalls,[]);
  assert.deepEqual(await readdir(tempDirectory),[],'selector refusal must not create a runtime or receipt');
 }finally{
  for(const [path,expected] of realHashes)assert.equal(sha256(await readFile(new URL('../'+path,import.meta.url))),expected,path+' remains byte-identical');
 }
});

test('host deadline bounds a real pre-test hang and confirms TERM/KILL reaping', {timeout:6000},async(t)=>{
 const fixtureStarted=Date.now();
 const runner=await import(runnerUrl.href);
 assert.equal(typeof runner.executeProcessWithDeadline,'function');
 // The default executor still bounds an actual child that never reaches ready.
 const unreadyRoot=await makeRunnerTempDirectory(t);
 await assert.rejects(runner.executeProcessWithDeadline({command:process.execPath,args:['--input-type=module','-e',"setInterval(()=>{},1000);await new Promise(()=>{});"],cwd:unreadyRoot,env:{PATH:process.env.PATH},signal:t.signal}, {timeoutMs:250}),/^Error: isolated_supabase_db_host_deadline_exceeded$/u);
 assert.deepEqual(await readdir(unreadyRoot),[]);
 const root=await makeRunnerTempDirectory(t);
 const command="import {writeFileSync,renameSync} from 'node:fs'; process.on('SIGTERM',()=>writeFileSync('term','seen')); setInterval(()=>{},1000); writeFileSync('pid.pending',String(process.pid));renameSync('pid.pending','pid');";
 const invocation={command:process.execPath,args:['--input-type=module','-e',command],cwd:root,env:{PATH:process.env.PATH}};
 const owned=new AbortController();
 let watcher,rejectReady;
 const ready=new Promise((resolveReady,reject)=>{
  rejectReady=reject;
  watcher=watch(root,(_event,file)=>{
   if(file==='pid')readFile(join(root,'pid'),'utf8').then(value=>resolveReady(Number(value)),reject);
  });
  watcher.on('error',reject);
 });
 // Watch before launching; the atomic marker follows handler and hang setup.
 const abortStartup=()=>{owned.abort();rejectReady(t.signal.reason);};
 t.signal.addEventListener('abort',abortStartup,{once:true});
 if(t.signal.aborted)abortStartup();
 const child=runner.processResult(invocation.command,invocation.args,{...invocation,signal:owned.signal});
 try{
  const pid=await Promise.race([ready,child.then(()=>{throw Error('owned fixture exited before readiness');})]);
  assert.ok(Number.isInteger(pid)&&pid>0,'readiness requires the actual child PID');
  process.kill(pid,0);
  watcher.close();
  let deadlineAborted=false;
  const started=Date.now();
  await assert.rejects(runner.executeProcessWithDeadline(invocation,{timeoutMs:250,executeProcess:async({signal})=>{
   const abortOwned=()=>{deadlineAborted=true;owned.abort();};
   signal.addEventListener('abort',abortOwned,{once:true});
   if(signal.aborted)abortOwned();
   try{return await child;}finally{signal.removeEventListener('abort',abortOwned);}
  }}),/^Error: isolated_supabase_db_host_deadline_exceeded$/u);
  assert.equal(deadlineAborted,true,'the scoped host deadline must cancel the same ready child');
  const elapsed=Date.now()-started;
  assert.ok(elapsed>=2000,'the TERM handler keeps the child alive until the actual KILL grace expires');
  assert.ok(elapsed<5500,'host hang must have a finite deadline and reaping grace');
  assert.equal(await readFile(join(root,'term'),'utf8'),'seen');
  assert.throws(()=>process.kill(pid,0),{code:'ESRCH'});
  assert.ok(Date.now()-fixtureStarted<5500,'startup readiness and reaping must fit the existing fixture bound');
 }finally{
  t.signal.removeEventListener('abort',abortStartup);
  try{watcher?.close();}finally{owned.abort();await child.catch(()=>{});}
 }
});

test('host deadline rejects a late successful executor after cancellation',async()=>{
 const runner=await import(runnerUrl.href);assert.equal(typeof runner.executeProcessWithDeadline,'function');
 await assert.rejects(runner.executeProcessWithDeadline({command:'synthetic-no-child',args:[]},{timeoutMs:10,executeProcess:async({signal})=>{await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));return {code:0,stdout:'',stderr:''};}}),/isolated_supabase_db_host_deadline_exceeded/);
});

test('final stop and network removal get host deadlines while cleanup failure preserves primary error',async(t)=>{
 const {runIsolatedSupabaseDbTests}=await import(runnerUrl.href);
 const root=await makeRepo(t);await configureEmptyReviewedRunnerRepo(root);const cleanup=[];const logs=[];
 await assert.rejects(runIsolatedSupabaseDbTests({root,argv:['--execute','--authorized','--request-id','fix-round1-cleanup-negative'],tempDirectory:await makeRunnerTempDirectory(t),allocatePort:(()=>{let port=56400;return ()=>++port;})(),
  executeNetwork:async(invocation)=>{if(invocation.args[0]==='network'&&invocation.args[1]==='rm'){cleanup.push(invocation);return {code:1,stdout:'',stderr:''};}const result=await isolatedNetworkFixture(invocation);if(invocation.args[0]==='inspect'){const containers=JSON.parse(result.stdout);containers[0].NetworkSettings.Networks.bridge={NetworkID:'b'.repeat(64)};result.stdout=JSON.stringify(containers);}return result;},
  executeProcess:async(invocation)=>{if(invocation.args[0]==='stop'){cleanup.push(invocation);return {code:1,stdout:'',stderr:''};}return {code:0,stdout:'',stderr:''};},log:line=>logs.push(JSON.parse(line))}),/container_network_invalid/u);
 assert.equal(cleanup.length,2);
 for(const call of cleanup){assert.ok(call.signal instanceof AbortSignal,'cleanup subprocess must have host cancellation');assert.equal(call.timeoutMs,call.args[0]==='stop'?30000:10000);}
 assert.deepEqual(logs.at(-1),{cleanup:'failed',stop:'failed',network:'failed',tempRoot:'removed'});
});

test('host deadline fails closed when an injected executor never settles after cancellation',{timeout:7000},async()=>{
 const {executeProcessWithDeadline}=await import(runnerUrl.href);
 await assert.rejects(executeProcessWithDeadline({command:'synthetic-no-child',args:[]},{timeoutMs:10,executeProcess:()=>new Promise(()=>{})}),/isolated_supabase_db_owned_child_reaping_failed/);
});
