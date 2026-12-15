import {AI_PRODUCERS,AI_CONSUMERS,AI_CREDENTIAL_PREFIX,CURRENT_AI_MIGRATIONS,extractAiCapture,suppressAiCaptures,snapshotAiSource,validateAiReceipt,beginAiCapturePhase,isApprovedAiSqlInventory,approvedAiProbesForSqlInventory} from './lib/ai-producer-receipt.mjs';
import { spawn } from "node:child_process";
import { createHash, randomBytes as secureRandomBytes } from "node:crypto";
import { lstat, mkdir, readFile, readdir, realpath, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer, isIP } from "node:net";
import { buildTransactionalPreflightSql } from "./build-supabase-transactional-preflight.mjs";
import { createOwnedLoopbackRelay } from "./isolated-db-loopback-relay.mjs";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const SHA40 = /^[a-f0-9]{40}$/u;
const SHA256 = /^[a-f0-9]{64}$/u;
const EXTERNALLY_APPLIED_REMOTE_HISTORY_MIGRATIONS = Object.freeze([
  ["20260827135933_add_worksheet_v2_snapshots.sql", "0a7a93800ba8ab49485a27f15af95b891aa5eafcd4b027885c58b99c9a0a7785"],
  ["20260827135956_add_worksheet_paper_kind_export.sql", "c22f35ecb6ae606f5ade508c7c73cfe445d3d8695f42f248684a650a0019fdb5"],
  ["20260827135958_redact_legacy_gemini_error_text.sql", "00985e9d463c6c2feae6511ef71fe9c2b2b6adb2c4e9abf839e00017214de65e"],
  ["20260827140002_record_worksheet_output_projection.sql", "49b805b839e1a5fb567d704a6527bc1de1384d24b0ecabe6968b96ed5a637fd9"],
  ["20260828160941_secure_worksheet_history_ownership.sql", "1251d6e51e32e0085f212d2f874b6b5eadb65c9c34f2c30fb5cba5a44e269723"],
  ["20260831151654_record_worksheet_ox_output_projection.sql", "951576acef6b2533f81b8d0241ac4a48ba57639400451589cd39e608465ad188"],
  ["20260909091156_worksheet_history_summaries.sql", "92106ceb036738069cc999da847fc022b5c8dc42bbcc2791ca9d390eadb1d196"],
]);
// The reviewed baseline retained these ledger entries but omitted their final
// payload writers. Replay their exact existing SQL after baseline parity and
// before newer migrations; never add a production migration to repair a fixture.
const NOTIFICATION_CONTENT_PREREQUISITE_MIGRATIONS = Object.freeze([
  ["20260803142000_notification_word_retest_content_payload.sql", "cf4342833bf32a86c6e8bff6f04428d68871f02a4c1819d713ff72bb5fdcfeb8"],
  ["20260803144000_notification_transfer_content_payload.sql", "80ed588ae512fa0ffbd318c49b6f1f928cb09a3181fc1199b2ec86e80ba5ed2f"],
  ["20260803145000_notification_withdrawal_content_payload.sql", "6bc943b720a564847baff2240d4a90756ce46c6e776968a39a799683de083bd7"],
]);
const REQUEST_ID = /^[a-z0-9][a-z0-9-]{7,127}$/u;
const SQL_TEST = /^supabase\/tests\/[a-z0-9_]+\.sql$/u;
const PROBE = /^(?:tests\/[a-z0-9_./-]+\.mjs|scripts\/probe-dashboard-audit-chain-concurrency\.mjs)$/u;
const MIGRATION = /^(\d{14})_([a-z0-9_]+)\.sql$/u;
// Explicit TASK_SUPABASE_CLI takes precedence; otherwise use standard PATH lookup.
const SUPABASE = "supabase";
const ISOLATED_SCHEMA_REPAIR_PATH = "scripts/fixtures/dashboard-free-tier-isolated-schema-repair.sql";
const ISOLATED_SCHEMA_REPAIR_SHA256 = "00c1a584269816060933bb6d728494aef085592d6c6b08dbc8a715cf6ee2794b";
const ISOLATED_MIGRATION_PREREQUISITE_PATH = "scripts/fixtures/dashboard-free-tier-migration-prerequisites.sql";
const ISOLATED_MIGRATION_PREREQUISITE_SHA256 = "5e5d00e1b9beca572df99ed15fe1b52901ca49e77fb5085d5f430b7953c20547";
const NOTIFICATION_SETTINGS_PREREQUISITE_PATH = "scripts/fixtures/dashboard-free-tier-notification-settings-prerequisites.sql";
const NOTIFICATION_SETTINGS_PREREQUISITE_SHA256 = "41277cc9025e33e8ade8b134ee5f7b4836fb2fb828ecca9f28eb910d8a5edf48";
const POSTDEPLOY_CONTRACT_PATH = "supabase/tests/active_registration_workflow_postdeploy_readonly.sql";
const TRANSACTIONAL_PREFLIGHT_TESTS = Object.freeze([
  "supabase/tests/registration_level_test_result_parent_reconciliation_test.sql",
  "supabase/tests/agent_management_calendar_test.sql",
]);
const FIXTURE_VERSIONS = Object.freeze(Array.from({ length: 7 }, (_, index) => String(index).padStart(14, "0")));
// Compare transactional schema state, excluding statistics and nontransactional
// sequence values. The tests may advance sequences, exactly as before.
const SCHEMA_FINGERPRINT_SQL = `select md5(coalesce(jsonb_agg(to_jsonb(objects) order by kind, identity)::text, '[]')) from (
  select 'function' kind, p.oid::regprocedure::text identity,
    jsonb_build_array(pg_get_functiondef(p.oid), p.proacl, p.proowner) definition
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname in ('public','dashboard_private') and p.prokind in ('f','p')
  union all select 'relation', c.oid::regclass::text,
    jsonb_build_array(c.relkind,c.relowner,c.relacl,c.relrowsecurity,c.relforcerowsecurity,c.reloptions)
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname in ('public','dashboard_private')
  union all select 'column', a.attrelid::regclass::text||'.'||a.attname,
    jsonb_build_array(a.attnum,format_type(a.atttypid,a.atttypmod),a.attnotnull,a.attidentity,a.attgenerated,
      (select pg_get_expr(d.adbin,d.adrelid) from pg_attrdef d where d.adrelid=a.attrelid and d.adnum=a.attnum))
  from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace
  where n.nspname in ('public','dashboard_private') and a.attnum>0 and not a.attisdropped
  union all select 'constraint', conrelid::regclass::text||'.'||conname, to_jsonb(pg_get_constraintdef(c.oid))
  from pg_constraint c join pg_namespace n on n.oid=c.connamespace
  where n.nspname in ('public','dashboard_private')
  union all select 'policy', polrelid::regclass::text||'.'||polname,
    jsonb_build_array(polcmd,polpermissive,polroles,pg_get_expr(polqual,polrelid),pg_get_expr(polwithcheck,polrelid))
  from pg_policy p join pg_class c on c.oid=p.polrelid join pg_namespace n on n.oid=c.relnamespace
  where n.nspname in ('public','dashboard_private')
  union all select 'trigger', tgrelid::regclass::text||'.'||tgname, to_jsonb(pg_get_triggerdef(t.oid))
  from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
  where n.nspname in ('public','dashboard_private') and not t.tgisinternal
) objects;`;
// Only this audited consumer and its timeout helper are needed by the DTO probe.
// Do not copy the app, dependency tree, or environment into the isolated DB.
const PROBE_DEPENDENCIES = Object.freeze({
  "tests/probe-timetable-close-proof-phases.mjs": ["scripts/fixtures/timetable-close-gateway-phases.sql", "tests/helpers/ai-personal-probe-runtime.mjs", "scripts/lib/ai-agent-probe-runtime.mjs"],
  "tests/probe-makeup-legacy-adoption-concurrency.mjs": ["supabase/tests/makeup_legacy_pair_adoption_test.sql"],
  "tests/probe-makeup-subject-director-concurrency.mjs": ["supabase/tests/makeup_subject_director_authority_test.sql"],
  "tests/probe-teacher-own-request-concurrency.mjs": ["supabase/tests/teacher_own_request_workflow_test.sql", "supabase/migrations/20261027005334_teacher_own_request_workflow.sql"],
  "tests/probe-ai-agent-http-producer.mjs": ["supabase/tests/ai_agent_personal_owner_test.sql","supabase/tests/agent_personal_dashboard_read_test.sql"],
  "tests/probe-ai-agent-personal-integration.mjs": ["tests/probe-ai-agent-deadline-concurrency.mjs","tests/helpers/ai-personal-probe-runtime.mjs","scripts/lib/ai-agent-probe-runtime.mjs","tests/probe-ai-agent-personal-owner-concurrency.mjs","tests/probe-agent-personal-dashboard-read-concurrency.mjs","supabase/tests/agent_personal_dashboard_read_test.sql"],
  "tests/probe-agent-calendar-dto.mjs": ["src/features/agent-api/server/calendar-compiler.mjs", "src/features/operations/academic-event-utils.js", "src/app/admin/calendar/utils/calendar-grid.js", "tests/probe-muse-calendar-consumer.py", "integrations/muse/calendar-client/bin/tips-cal", "integrations/muse/calendar-client/bin/dynamic_credentials.py"],
  "tests/probe-agent-class-edit-dto.mjs": ["tests/helpers/agent-class-edit-dto.mjs", "src/features/agent-api/server/class-edit-compiler.mjs", "src/lib/class-schedule-planner.js", "src/features/operations/legacy-effective-schedule.js"],
  "tests/probe-curriculum-scheduling-dto.mjs": ["src/features/academic/academic-read-service.js", "src/lib/numbered-pagination.ts"],
  "tests/probe-public-class-memo-dto.mjs": ["supabase/tests/class_public_memo_test.sql", "src/features/management/management-service.js", "src/server/public-classes-payload.js", "src/features/academic/timetable-operational-conflict-details.ts", "src/features/academic/timetable-operational-service.ts", "src/features/management/class-close-confirmation.ts", "src/features/management/class-close-write-deadline.ts", "src/features/management/class-textbook-usage.ts", "src/features/tasks/registration-runtime-probe.ts", "src/lib/academic-subject-registry.ts", "src/lib/class-status.js", "src/lib/materialized-lesson-ordinals.js", "src/lib/promise-timeout.ts", "src/lib/public-class-schedule.js", "src/lib/public-classes-cache-invalidation.js", "src/lib/read-deadline.ts", "src/lib/student-status.js", "src/lib/supabase.ts", "src/server/public-classes-diagnostics.js"],
  "tests/probe-dashboard-workload-dto.mjs": ["src/features/dashboard/workload-contract.ts"],
  "tests/probe-timetable-batch-save-dto.mjs": ["supabase/tests/timetable_plan_batch_save_test.sql", "src/features/academic/timetable-plan-contract.ts", "src/features/academic/timetable-plan-service.ts"],
  "tests/probe-timetable-preset-owned-dto.mjs": ["src/features/academic/timetable-conflicts.ts", "src/features/academic/timetable-placement-adapter.ts", "src/features/academic/timetable-plan-contract.ts", "src/features/academic/timetable-plan-interaction.ts", "src/features/academic/timetable-plan-model.ts", "src/features/academic/timetable-plan-placements.ts", "src/features/academic/timetable-plan-recovery.ts", "src/features/academic/timetable-plan-service.ts", "src/features/academic/timetable-subjects.ts", "tests/helpers/rpc-query-fixture.mjs", "tests/helpers/timetable-preset-owned-consumer.mjs", "supabase/tests/timetable_preset_owned_placements_test.sql"],
  "tests/probe-timetable-preset-owned-concurrency.mjs": ["tests/helpers/timetable-preset-lock-scope.mjs", "tests/helpers/ai-personal-probe-runtime.mjs", "scripts/lib/ai-agent-probe-runtime.mjs"],
  "tests/probe-timetable-batch-save-concurrency.mjs": ["tests/helpers/ai-personal-probe-runtime.mjs", "scripts/lib/ai-agent-probe-runtime.mjs"],
  "tests/probe-timetable-nullable-room-concurrency.mjs": ["tests/helpers/ai-personal-probe-runtime.mjs", "scripts/lib/ai-agent-probe-runtime.mjs"],
  "tests/probe-makeup-approval-collision-dto.mjs": [
    "src/features/makeup-requests/makeup-request-model.js", "src/features/academic/records.js",
    "src/features/makeup-requests/makeup-legacy-pair.js",
    "src/lib/class-status.js", "src/lib/class-schedule-planner.js", "src/lib/academic-director-assignment.js",
  ],
  "tests/probe-registration-visit-cancellation-dto.mjs": [
    "src/features/tasks/registration-visit-cancellation-service.ts", "src/lib/promise-timeout.ts",
  ],
});
const REVIEWED_MANIFEST_BOOTSTRAP = Object.freeze({
  baseSha: "c7ea76b3dcd94101503305feadc95ce591f68050",
  baseManifestSha256: "0b55a4b7629dc8105fb9df45828db7fa1122651601096e529c8c79c5e801eef1",
  headSha: "dd7a61557efab0f623e99385630e3f66282e3f18",
  headManifestSha256: "1863b8d3762e3aaa464ef1ec52e0e6883527a44e54412efbc7966975d8de5c30",
  baselineSha256: "5ff38fdc315d28ba998489d896b8083a1a2ccd223fc8a378d7f92ec74e315269",
  promotedFileName: "20260820150057_ops_task_completion_actor.sql",
  promotedSha256: "2bd12279b8f79757dfbf6e5d84423bf34019d5f172c80e36377166002e89ceba",
  functionAclBaselineRepair: Object.freeze({
    headSha: "7865388b134af488bb7be3944e49eceb25e1d649",
    headManifestSha256: "d103e6a1aa6a3be4835783ee122937a54108064e37f3836e4097b9ed7733749b",
    baselineSha256: "75fdc621929dbacf4ba049667feef65977f5996ac8f1cd39675585ecb1136fb7",
    activePointerSha256: "c25411d4a1a1910a7a8b072bdf892ea02499fbdb62341f4ced34c33b111b56d3",
    captureId: "47838c718a358344",
    captureManifestSha256: "be5871f1cbc6b4b304d9aa00b4388bbe9891d574b7d6444064c820ce56efcc14",
    catalogSha256: "4d925b43c13bcf4b24cdf69db16d6d648b68fe8661999416118f49357d99ed6d",
    paritySha256: "be49575aff62c800078cf73a21957e0f1ea4a392aee838619de05b409eeaf1ab",
  }),
});

function fail(code) { throw new Error(code); }
export function sha256(value) { return createHash("sha256").update(value).digest("hex"); }
export function validateIsolatedPostdeployContractOutput(value) {
  if (typeof value !== "string" || value.trim() !== "t") fail("isolated_supabase_db_postdeploy_contract_invalid");
  return true;
}
// Diagnostic projection of this repository's reviewed SQL layout, not a SQL
// parser or an alternate gate. Preserve every predicate and the read-only
// transaction; reject layout drift instead of guessing. Never output definitions
// or rows. A failed original contract always fails, even if this query succeeds.
export function buildIsolatedPostdeployDiagnostics(source) {
  const marker = "\nselect (\n";
  const ending = "\n) as contract_ok;\nrollback;\n";
  if (typeof source !== "string" || !source.startsWith("begin transaction read only;\n")
    || source.split(marker).length !== 2 || !source.endsWith(ending)) {
    fail("isolated_supabase_db_postdeploy_diagnostic_layout_invalid");
  }
  const [prefix, tail] = source.split(marker);
  const predicates = tail.slice(0, -ending.length).split("\n  and ");
  const invalidPrefix = "not exists (\n    select 1\n    from functions\n    where ";
  const invalidSuffix = "\n  )";
  const functionKeys = [...prefix.matchAll(/\(\s*'([a-z0-9_]+)',\s*'[^']+'::text,/gu)].map((match) => match[1]);
  // The visit-generation fences precede the per-function check. The next
  // ACL check also uses "from functions", so never infer the slot from that alone.
  const functionSlot = 3;
  const isFunctionCheck = (predicate) => predicate.startsWith(invalidPrefix + "oid is null\n");
  if (predicates.length !== 52 || functionKeys.length !== 77 || new Set(functionKeys).size !== 77
    || predicates[0] !== "  (select count(*) from functions where oid is not null) = 77"
    || predicates[1] !== "(select phase from registration_visit_phase) in ('before_visit','visit')"
    || predicates[2] !== "((select phase from registration_visit_phase) <> 'visit'\n    or (select phase from registration_bridge_phase) = 'integrated')"
    || predicates.filter(isFunctionCheck).length !== 1 || !isFunctionCheck(predicates[functionSlot])
    || !predicates[functionSlot].endsWith(invalidSuffix)) {
    fail("isolated_supabase_db_postdeploy_diagnostic_layout_invalid");
  }
  let offset = prefix.length + marker.length;
  const checkKeys = predicates.map((predicate, index) => {
    const start = source.indexOf(predicate, offset);
    const line = source.slice(0, start).split("\n").length;
    offset = start + predicate.length;
    return `condition_${String(index + 1).padStart(2, "0")}_line_${line}`;
  });
  const invalidFunction = predicates[functionSlot].slice(invalidPrefix.length, -invalidSuffix.length);
  predicates[functionSlot] = "not exists (select 1 from function_diagnostics where not passed)";
  const sql = `${prefix},
function_diagnostics as (
  select function_key, (${invalidFunction}) is not true as passed from functions
),
contract_diagnostics(check_name, passed) as (
  values ${predicates.map((predicate, index) => `('${checkKeys[index]}', (${predicate}) is true)`).join(",\n  ")}
)
select pg_catalog.jsonb_build_object(
  'checks', (select pg_catalog.jsonb_object_agg(check_name, passed) from contract_diagnostics),
  'functions', (select pg_catalog.jsonb_object_agg(function_key, passed) from function_diagnostics)
);
rollback;
`;
  return { sql, checkKeys, functionKeys };
}
export function validateIsolatedPostdeployDiagnosticsOutput(value, { checkKeys, functionKeys }) {
  // Only the exact source-derived key set and booleans can reach the log.
  if (typeof value !== "string" || Buffer.byteLength(value) > 32768) {
    fail("isolated_supabase_db_postdeploy_diagnostic_output_invalid");
  }
  let parsed;
  try { parsed = JSON.parse(value); } catch { fail("isolated_supabase_db_postdeploy_diagnostic_output_invalid"); }
  const exactObject = (object, keys, predicate) => object !== null && typeof object === "object"
    && !Array.isArray(object) && Object.keys(object).length === keys.length
    && keys.every((key) => Object.hasOwn(object, key) && predicate(object[key]));
  if (!exactObject(parsed, ["checks", "functions"], (object) => object !== null)
    || !exactObject(parsed.checks, checkKeys, (passed) => typeof passed === "boolean")
    || !exactObject(parsed.functions, functionKeys, (passed) => typeof passed === "boolean")) {
    fail("isolated_supabase_db_postdeploy_diagnostic_output_invalid");
  }
  return parsed;
}
function requireCloseProofReceipt(stdout) {
  const invalid = () => fail("isolated_supabase_db_close_proof_receipt_invalid");
  let result;
  try { result = JSON.parse(stdout); } catch { invalid(); }
  const phases = ["stable", "committed-drift", "pure-close"];
  if (result?.status !== "passed" || result.gatewayInvocations !== phases.length
    || !Array.isArray(result.cases) || result.cases.length !== phases.length
    || phases.some((mode, i) => result.cases[i]?.mode !== mode || result.cases[i].rolledBack !== true)
    || result.schedulerRestored !== true || result.sessionsReaped !== true
    || result.fixtureDropped !== true || result.productFunctionsUnchanged !== true) invalid();
}
export function sanitizeChildDiagnostic(value) {
  if (typeof value !== "string") return "";
  return value
    .replace(/([a-z][a-z0-9+.-]*:\/\/)[^@\s;]+@/giu, "$1[redacted]@")
    .replace(/(["']?authorization["']?\s*[:=]\s*)(?:(["'])(?:bearer|basic)\s+[^"'\r\n]*\2|(?:bearer|basic)\s+[^\s;,&}]+)/giu, (_match, prefix, quote) => `${prefix}${quote || ""}[redacted]${quote || ""}`)
    .replace(/(["']?[a-z0-9_-]*(?:token|password|secret|key)["']?\s*[:=]\s*)(?:(["'])[^"'\r\n]*\2|[^\s;,&}]+)/giu, (_match, prefix, quote) => `${prefix}${quote || ""}[redacted]${quote || ""}`)
    .replace(/\beyJ[a-z0-9_-]{10,}\.[a-z0-9_-]{10,}\.[a-z0-9_-]{10,}\b/giu, "[redacted]")
    .replace(/\b(?:sbp|sb_secret|sb_publishable)_[a-z0-9._-]+\b/giu, "[redacted]")
    .slice(-8000);
}
export function summarizeLintErrors(value) {
  try {
    const rows = JSON.parse(value);
    if (!Array.isArray(rows)) return value;
    const errors = rows.flatMap((row) => (row.issues ?? []).filter((issue) => issue.level === "error").map((issue) => ({ function: row.function, ...issue })));
    return errors.length ? JSON.stringify(errors) : value;
  } catch { return value; }
}
export function parsePgTapSummary(value) {
  if (typeof value !== "string") return null;
  const counts = [...value.matchAll(/^Files=(\d{1,6}), Tests=(\d{1,6}),[^\r\n]*$/gmu)];
  const outcomes = [...value.matchAll(/^Result: (PASS|FAIL)\s*$/gmu)];
  if (counts.length !== 1 || outcomes.length !== 1 || outcomes[0][1] !== "PASS") return null;
  const files = Number(counts[0][1]); const tests = Number(counts[0][2]);
  if (files < 1 || files > 1000 || tests < 1 || tests > 250_000) return null;
  return { files, tests, result: "PASS" };
}
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
  return JSON.stringify(value === undefined ? null : value);
}
export function decodeUtf8ProcessChunks(chunks) {
  if (!Array.isArray(chunks) || !chunks.every((chunk) => Buffer.isBuffer(chunk))) fail("isolated_supabase_db_child_output_invalid");
  return Buffer.concat(chunks).toString("utf8");
}
function safeRepoPath(root, path) {
  if (typeof path !== "string" || path.includes("..") || relative(root, resolve(root, path)).startsWith("..")) fail("isolated_supabase_db_target_invalid");
  return resolve(root, path);
}
export function buildIsolatedSupabaseConfig(projectId, ports, databaseMajorVersion) {
  if (![15, 17].includes(databaseMajorVersion)) fail("isolated_supabase_db_major_version_invalid");
  return `project_id = "${projectId}"\n[api]\nenabled = true\nport = ${ports.api}\n[db]\nport = ${ports.db}\nmajor_version = ${databaseMajorVersion}\n[studio]\nenabled = false\n[inbucket]\nenabled = false\n[analytics]\nenabled = false\n`;
}
export function processResult(command, args, options = {}) {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(command, args, { cwd: options.cwd, env: options.env, signal: options.signal, stdio: ["ignore", "pipe", "pipe"] });
    const stdoutChunks = []; const stderrChunks = [];
    let processError;
    let killTimer;
    let reapTimer;
    child.stdout.on("data", (chunk) => { stdoutChunks.push(chunk); });
    child.stderr.on("data", (chunk) => { stderrChunks.push(chunk); });
    // AbortError can arrive before the process exits. Reap this owned child
    // before returning to resource cleanup; escalate only that child if needed.
    child.on("error", (error) => {
      processError = error;
      killTimer ||= setTimeout(() => {
        child.kill("SIGKILL");
        reapTimer = setTimeout(() => rejectPromise(new Error("isolated_supabase_db_owned_child_reaping_failed")), 2000);
      }, 2000);
    });
    child.on("close", (code) => {
      clearTimeout(killTimer);
      clearTimeout(reapTimer);
      if (processError) rejectPromise(processError);
      else resolvePromise({ code, stdout: decodeUtf8ProcessChunks(stdoutChunks), stderr: decodeUtf8ProcessChunks(stderrChunks) });
    });
  });
}

// Host limits include pre-test imports; Node's per-test timeout cannot bound those.
export const HOST_PROCESS_DEADLINES = Object.freeze({ aiConsumers: 75_000, stop: 30_000, networkRemove: 10_000 });
export async function executeProcessWithDeadline(invocation, { timeoutMs = invocation.timeoutMs,
  executeProcess = (value) => processResult(value.command, value.args, value) } = {}) {
  if (!Number.isInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > 300_000) fail("isolated_supabase_db_host_deadline_invalid");
  const controller = new AbortController();
  const signal = invocation.signal ? AbortSignal.any([invocation.signal, controller.signal]) : controller.signal;
  let expired = false;
  const timer = setTimeout(() => { expired = true; controller.abort(); }, timeoutMs);
  // processResult waits for close after TERM, then KILL, and fails on unconfirmed reaping.
  // The outer fallback also prevents a broken injected executor from blocking finally.
  let fallback;
  try {
    const result = await Promise.race([
      executeProcess({ ...invocation, timeoutMs, signal }),
      new Promise((_resolve, reject) => { fallback = setTimeout(() => reject(new Error("isolated_supabase_db_owned_child_reaping_failed")), timeoutMs + 5000); }),
    ]);
    if (expired) fail("isolated_supabase_db_host_deadline_exceeded");
    return result;
  } catch (error) {
    if (expired && error.message !== "isolated_supabase_db_owned_child_reaping_failed") fail("isolated_supabase_db_host_deadline_exceeded");
    throw error;
  } finally { clearTimeout(timer); clearTimeout(fallback); }
}

export function parseIsolatedDbArguments(argv) {
  const result = { execute: false, authorized: false, requireFinal: false, reviewHead: false, reviewBaseSha: null, reviewHeadSha: null, lint: false, postdeployContract: false, transactionalPreflight: false, verifyLocalLedger: false, aiProducerParity: false, requestId: null, tests: [], probes: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === "--execute") result.execute = true;
    else if (value === "--authorized") result.authorized = true;
    else if (value === "--require-final") result.requireFinal = true;
    else if (value === "--review-head") result.reviewHead = true;
    else if (value === "--review-base-sha") result.reviewBaseSha = argv[++index] || null;
    else if (value === "--review-head-sha") result.reviewHeadSha = argv[++index] || null;
    else if (value === "--lint") result.lint = true;
    else if (value === "--postdeploy-contract") result.postdeployContract = true;
    else if (value === "--transactional-preflight") result.transactionalPreflight = true;
    else if (value === "--verify-local-ledger") result.verifyLocalLedger = true;
    else if (value === "--ai-producer-parity") result.aiProducerParity = true;
    else if (value === "--request-id") result.requestId = argv[++index] || null;
    else if (value === "--test") result.tests.push(argv[++index] || "");
    else if (value === "--probe") result.probes.push(argv[++index] || "");
    else fail("isolated_supabase_db_arguments_invalid");
  }
  const hasReviewBase = result.reviewBaseSha !== null;
  const hasReviewHead = result.reviewHeadSha !== null;
  if (hasReviewBase || hasReviewHead) {
    if (!result.reviewHead || !hasReviewBase || !hasReviewHead || !SHA40.test(result.reviewBaseSha) || !SHA40.test(result.reviewHeadSha)) fail("isolated_supabase_db_review_revision_invalid");
  }
  if (!result.tests.every((path) => SQL_TEST.test(path)) || !result.probes.every((path) => PROBE.test(path))) fail("isolated_supabase_db_target_invalid");
  if (result.execute && (!result.authorized || !REQUEST_ID.test(result.requestId || ""))) fail("isolated_supabase_db_approval_required");
  return result;
}

export function validateBaselineManifest(manifest) {
  if (!manifest || manifest.baselineVersion !== "dashboard-free-tier-v1" || !SHA40.test(manifest.originMainSha || "") || !SHA256.test(manifest.baselineSha256 || "") || !SHA256.test(manifest.catalogSha256 || "") || !Array.isArray(manifest.requiredObjectSignatures) || !Array.isArray(manifest.orderedNewMigrations)) fail("isolated_supabase_db_manifest_invalid");
  const fileNames = [];
  const versions = [];
  for (const migration of manifest.orderedNewMigrations) {
    const match = migration?.fileName?.match(MIGRATION);
    if (!match || !["candidate", "final"].includes(migration.status) || !SHA256.test(migration.sha256 || "")) fail("isolated_supabase_db_manifest_invalid");
    fileNames.push(migration.fileName);
    versions.push(match[1]);
  }
  if (new Set(fileNames).size !== fileNames.length
    || new Set(versions).size !== versions.length
    || JSON.stringify(fileNames) !== JSON.stringify([...fileNames].sort())) {
    fail("isolated_supabase_db_manifest_invalid");
  }
  return manifest;
}

export async function validateBaselineArtifactHashes({ root = ROOT, manifest }) {
  const [baseline, catalog] = await Promise.all([readFile(join(root, "supabase/test-baselines/dashboard-free-tier-v1.sql")), readFile(join(root, "supabase/test-baselines/dashboard-free-tier-origin-main-catalog.json"))]);
  if (sha256(baseline) !== manifest.baselineSha256) fail("isolated_supabase_db_baseline_hash_drift");
  if (sha256(catalog) !== manifest.catalogSha256) fail("isolated_supabase_db_catalog_hash_drift");
  return true;
}

async function loadBaselineState(root, { reviewHead = false } = {}) {
  const base = join(root, "supabase/test-baselines");
  const expectedArtifactPaths = { catalog: "supabase/test-baselines/dashboard-free-tier-origin-main-catalog.json", baseline: "supabase/test-baselines/dashboard-free-tier-v1.sql", parityTest: "supabase/tests/dashboard_free_tier_catalog_parity_test.sql" };
  try {
    const pointer = JSON.parse(await readFile(join(base, "dashboard-free-tier-v1.active.json"), "utf8"));
    if (!exactActivePointer(pointer, expectedArtifactPaths)) fail("isolated_supabase_db_baseline_review_required");
    const capture = join(base, "dashboard-free-tier-v1-captures", pointer.captureId);
    const captureManifestPath = join(capture, "manifest.json");
    return {
      captureId: pointer.captureId,
      captureManifestPath,
      manifestPath: reviewHead ? join(base, "dashboard-free-tier-v1.manifest.json") : captureManifestPath,
      baselinePath: join(capture, "baseline.sql"),
      catalogPath: join(capture, "catalog.json"),
      parityPath: join(capture, "parity.sql"),
    };
  } catch (error) {
    if (error?.code === "ENOENT" || error instanceof SyntaxError) fail("isolated_supabase_db_baseline_review_required");
    throw error;
  }
}

function exactActivePointer(pointer, expectedArtifactPaths) {
  return pointer && typeof pointer === "object" && !Array.isArray(pointer)
    && Object.keys(pointer).sort().join("|") === "artifactPaths|captureId|captureSetVersion"
    && pointer.captureSetVersion === 1 && /^[a-f0-9]{16}$/u.test(pointer.captureId || "")
    && JSON.stringify(pointer.artifactPaths) === JSON.stringify(expectedArtifactPaths);
}

async function validateReviewedFunctionAclBaselineRepair({ headSha, headManifest, repairManifest, repairManifestSource, readRevisionFile }) {
  const repair = REVIEWED_MANIFEST_BOOTSTRAP.functionAclBaselineRepair;
  const withoutMigrations = (manifest) => {
    const metadata = { ...manifest };
    delete metadata.orderedNewMigrations;
    return metadata;
  };
  const repairEntries = repairManifest.orderedNewMigrations;
  const headEntries = headManifest.orderedNewMigrations;
  if (sha256(repairManifestSource) !== repair.headManifestSha256
    || repairManifest.baselineSha256 !== repair.baselineSha256
    || canonical(withoutMigrations(headManifest)) !== canonical(withoutMigrations(repairManifest))
    || headEntries.length < repairEntries.length) {
    fail("isolated_supabase_db_final_migration_history_drift");
  }
  for (let index = 0; index < repairEntries.length; index += 1) {
    if (canonical(headEntries[index]) !== canonical(repairEntries[index])) fail("isolated_supabase_db_final_migration_history_drift");
  }
  const appendedEntries = headEntries.slice(repairEntries.length);
  const fileNames = headEntries.map((entry) => entry.fileName);
  if (appendedEntries.some((entry) => entry.status !== "final")
    || new Set(fileNames).size !== fileNames.length
    || JSON.stringify(fileNames) !== JSON.stringify([...fileNames].sort())) {
    fail("isolated_supabase_db_final_migration_history_drift");
  }

  const pointerPath = "supabase/test-baselines/dashboard-free-tier-v1.active.json";
  const artifactPaths = {
    catalog: "supabase/test-baselines/dashboard-free-tier-origin-main-catalog.json",
    baseline: "supabase/test-baselines/dashboard-free-tier-v1.sql",
    parityTest: "supabase/tests/dashboard_free_tier_catalog_parity_test.sql",
  };
  const captureBase = `supabase/test-baselines/dashboard-free-tier-v1-captures/${repair.captureId}`;
  const [
    pointerSource,
    captureManifestSource,
    captureBaselineSource,
    captureCatalogSource,
    captureParitySource,
    canonicalBaselineSource,
    canonicalCatalogSource,
    canonicalParitySource,
  ] = await Promise.all([
    readRevisionFile(headSha, pointerPath),
    readRevisionFile(headSha, `${captureBase}/manifest.json`),
    readRevisionFile(headSha, `${captureBase}/baseline.sql`),
    readRevisionFile(headSha, `${captureBase}/catalog.json`),
    readRevisionFile(headSha, `${captureBase}/parity.sql`),
    readRevisionFile(headSha, artifactPaths.baseline),
    readRevisionFile(headSha, artifactPaths.catalog),
    readRevisionFile(headSha, artifactPaths.parityTest),
  ]);
  const pointer = JSON.parse(pointerSource);
  const captureManifest = validateBaselineManifest(JSON.parse(captureManifestSource));
  if (sha256(pointerSource) !== repair.activePointerSha256
    || !exactActivePointer(pointer, artifactPaths)
    || pointer.captureId !== repair.captureId
    || sha256(captureManifestSource) !== repair.captureManifestSha256
    || captureManifest.baselineSha256 !== repair.baselineSha256
    || captureManifest.catalogSha256 !== repair.catalogSha256
    || sha256(captureBaselineSource) !== repair.baselineSha256
    || sha256(captureCatalogSource) !== repair.catalogSha256
    || sha256(captureParitySource) !== repair.paritySha256
    || canonicalBaselineSource !== captureBaselineSource
    || canonicalCatalogSource !== captureCatalogSource
    || canonicalParitySource !== captureParitySource) {
    fail("isolated_supabase_db_final_migration_history_drift");
  }
  const captureId = sha256(canonical({
    baseline: captureBaselineSource,
    catalog: captureCatalogSource,
    manifest: captureManifest,
    parity: captureParitySource,
  })).slice(0, 16);
  if (captureId !== repair.captureId) fail("isolated_supabase_db_final_migration_history_drift");
}

async function validateArtifactPaths({ paths, manifest }) {
  const [baseline, catalog, parity] = await Promise.all([readFile(paths.baselinePath), readFile(paths.catalogPath), readFile(paths.parityPath)]);
  if (sha256(baseline) !== manifest.baselineSha256) fail("isolated_supabase_db_baseline_hash_drift");
  if (sha256(catalog) !== manifest.catalogSha256) fail("isolated_supabase_db_catalog_hash_drift");
  const captureId = sha256(canonical({ baseline: baseline.toString("utf8"), catalog: catalog.toString("utf8"), manifest, parity: parity.toString("utf8") })).slice(0, 16);
  if (captureId !== paths.captureId) fail("isolated_supabase_db_capture_identity_drift");
  return { baseline, catalog, parity };
}

export async function validateManifestMigrations({ root = ROOT, manifest, baselineVersions }) {
  if (!Array.isArray(baselineVersions) || !baselineVersions.every((version) => /^\d{14}$/u.test(version)) || new Set(baselineVersions).size !== baselineVersions.length) fail("isolated_supabase_db_manifest_invalid");
  const appliedVersions = new Set(baselineVersions);
  if (manifest?.baselineVersion === "dashboard-free-tier-v1") {
    for (const [fileName, expectedHash] of [...EXTERNALLY_APPLIED_REMOTE_HISTORY_MIGRATIONS, ...NOTIFICATION_CONTENT_PREREQUISITE_MIGRATIONS]) {
      let contents;
      try {
        contents = await readFile(join(root, "supabase/migrations", fileName));
      } catch (error) {
        if (error?.code === "ENOENT") continue;
        throw error;
      }
      if (sha256(contents) !== expectedHash) fail("isolated_supabase_db_remote_history_hash_drift");
      appliedVersions.add(fileName.slice(0, 14));
    }
  }
  const pendingFiles = (await readdir(join(root, "supabase/migrations")))
    .filter((fileName) => {
      const match = fileName.match(MIGRATION);
      return match && !appliedVersions.has(match[1]);
    })
    .sort();
  const manifestFiles = manifest.orderedNewMigrations.map((migration) => migration.fileName);
  if (JSON.stringify(manifestFiles) !== JSON.stringify(pendingFiles)) fail("isolated_supabase_db_migration_manifest_incomplete");
  const verified = [];
  for (const migration of manifest.orderedNewMigrations) {
    const path = join(root, "supabase/migrations", migration.fileName);
    let contents;
    try { contents = await readFile(path); } catch { fail("isolated_supabase_db_migration_hash_drift"); }
    if (sha256(contents) !== migration.sha256) fail("isolated_supabase_db_migration_hash_drift");
    verified.push({ ...migration, contents });
  }
  return verified;
}

async function invokeGit({ root, args, executeGit }) {
  let result;
  try {
    result = await executeGit({ command: "git", args, cwd: root, env: process.env });
  } catch {
    fail("isolated_supabase_db_review_history_unavailable");
  }
  if (result?.code !== 0 || typeof result.stdout !== "string") fail("isolated_supabase_db_review_history_unavailable");
  return result.stdout;
}

export async function validateImmutableFinalMigrationHistory({
  root = ROOT,
  baseSha,
  headSha,
  executeGit = (invocation) => processResult(invocation.command, invocation.args, invocation),
} = {}) {
  if (!SHA40.test(baseSha || "") || !SHA40.test(headSha || "")) fail("isolated_supabase_db_review_revision_invalid");
  const mergeBaseSha = (await invokeGit({ root, args: ["merge-base", baseSha, headSha], executeGit })).trim();
  if (!SHA40.test(mergeBaseSha)) fail("isolated_supabase_db_review_history_unavailable");
  const manifestRelativePath = "supabase/test-baselines/dashboard-free-tier-v1.manifest.json";
  const readRevisionFile = async (revision, path) => invokeGit({
    root,
    args: ["show", `${revision}:${path}`],
    executeGit,
  });
  let baseManifestSource;
  let headManifestSource;
  let baseManifest;
  let headManifest;
  try {
    [baseManifestSource, headManifestSource] = await Promise.all([
      readRevisionFile(mergeBaseSha, manifestRelativePath),
      readRevisionFile(headSha, manifestRelativePath),
    ]);
    baseManifest = validateBaselineManifest(JSON.parse(baseManifestSource));
    headManifest = validateBaselineManifest(JSON.parse(headManifestSource));
  } catch (error) {
    if (error?.message === "isolated_supabase_db_review_history_unavailable") throw error;
    fail("isolated_supabase_db_final_migration_history_drift");
  }
  const baseEntries = baseManifest.orderedNewMigrations;
  const headEntries = headManifest.orderedNewMigrations;
  const baseFinalEntries = baseEntries.filter((entry) => entry.status === "final");
  const isReviewedManifestBootstrap = baseSha === REVIEWED_MANIFEST_BOOTSTRAP.baseSha
    && mergeBaseSha === REVIEWED_MANIFEST_BOOTSTRAP.baseSha;
  if (isReviewedManifestBootstrap) {
    const headManifestSha256 = sha256(headManifestSource);
    const isOriginalReviewedHead = headSha === REVIEWED_MANIFEST_BOOTSTRAP.headSha
      && headManifestSha256 === REVIEWED_MANIFEST_BOOTSTRAP.headManifestSha256;
    if (sha256(baseManifestSource) !== REVIEWED_MANIFEST_BOOTSTRAP.baseManifestSha256) fail("isolated_supabase_db_final_migration_history_drift");
    if (!isOriginalReviewedHead) {
      try {
        const repair = REVIEWED_MANIFEST_BOOTSTRAP.functionAclBaselineRepair;
        const repairManifestSource = await readRevisionFile(repair.headSha, manifestRelativePath);
        const repairManifest = validateBaselineManifest(JSON.parse(repairManifestSource));
        await validateReviewedFunctionAclBaselineRepair({ headSha, headManifest, repairManifest, repairManifestSource, readRevisionFile });
      } catch {
        fail("isolated_supabase_db_final_migration_history_drift");
      }
    }
    let nextHeadIndex = 0;
    for (const entry of baseFinalEntries) {
      const matchingHeadIndex = headEntries.findIndex((headEntry, index) => index >= nextHeadIndex && headEntry.fileName === entry.fileName);
      if (matchingHeadIndex < 0 || canonical(headEntries[matchingHeadIndex]) !== canonical(entry)) fail("isolated_supabase_db_final_migration_history_drift");
      nextHeadIndex = matchingHeadIndex + 1;
    }
    const baseCandidates = baseEntries.filter((entry) => entry.status === "candidate");
    const promotedHeadEntry = headEntries.find((entry) => entry.fileName === REVIEWED_MANIFEST_BOOTSTRAP.promotedFileName);
    if (baseCandidates.length !== 1
      || baseCandidates[0].fileName !== REVIEWED_MANIFEST_BOOTSTRAP.promotedFileName
      || baseCandidates[0].sha256 !== REVIEWED_MANIFEST_BOOTSTRAP.promotedSha256
      || canonical(promotedHeadEntry) !== canonical({ ...baseCandidates[0], status: "final" })) {
      fail("isolated_supabase_db_final_migration_history_drift");
    }
    try {
      for (const entry of baseEntries) {
        const migrationPath = `supabase/migrations/${entry.fileName}`;
        const [baseSql, headSql] = await Promise.all([
          readRevisionFile(mergeBaseSha, migrationPath),
          readRevisionFile(headSha, migrationPath),
        ]);
        if (baseSql !== headSql || sha256(baseSql) !== entry.sha256 || sha256(headSql) !== entry.sha256) fail("isolated_supabase_db_final_migration_history_drift");
      }
      for (const entry of headEntries) {
        const headSql = await readRevisionFile(headSha, `supabase/migrations/${entry.fileName}`);
        if (entry.status !== "final" || sha256(headSql) !== entry.sha256) fail("isolated_supabase_db_final_migration_history_drift");
      }
    } catch {
      fail("isolated_supabase_db_final_migration_history_drift");
    }
    return {
      mergeBaseSha,
      baseFinalCount: baseFinalEntries.length,
      appendedCount: headEntries.length - baseEntries.length,
    };
  }
  if (headEntries.length < baseEntries.length) fail("isolated_supabase_db_final_migration_history_drift");
  let nextHeadIndex = 0;
  for (const entry of baseEntries) {
    const matchingHeadIndex = headEntries.findIndex((headEntry, index) => (
      index >= nextHeadIndex && headEntry.fileName === entry.fileName
    ));
    if (matchingHeadIndex < 0 || canonical(headEntries[matchingHeadIndex]) !== canonical(entry)) {
      fail("isolated_supabase_db_final_migration_history_drift");
    }
    nextHeadIndex = matchingHeadIndex + 1;
  }
  const baseFileNames = new Set(baseEntries.map((entry) => entry.fileName));
  for (const entry of baseFinalEntries) {
    const migrationPath = `supabase/migrations/${entry.fileName}`;
    let baseSql;
    let headSql;
    try {
      [baseSql, headSql] = await Promise.all([
        readRevisionFile(mergeBaseSha, migrationPath),
        readRevisionFile(headSha, migrationPath),
      ]);
    } catch {
      fail("isolated_supabase_db_final_migration_history_drift");
    }
    if (baseSql !== headSql || sha256(baseSql) !== entry.sha256 || sha256(headSql) !== entry.sha256) fail("isolated_supabase_db_final_migration_history_drift");
  }
  for (const entry of headEntries) {
    if (baseFileNames.has(entry.fileName)) continue;
    let headSql;
    try {
      headSql = await readRevisionFile(headSha, `supabase/migrations/${entry.fileName}`);
    } catch {
      fail("isolated_supabase_db_final_migration_history_drift");
    }
    if (entry.status !== "final" || sha256(headSql) !== entry.sha256) {
      fail("isolated_supabase_db_final_migration_history_drift");
    }
  }
  return {
    mergeBaseSha,
    baseFinalCount: baseFinalEntries.length,
    appendedCount: headEntries.length - baseEntries.length,
  };
}

function parseLocalDbUrl(stdout, port) {
  let value;
  try { value = JSON.parse(stdout); } catch { fail("isolated_supabase_db_status_invalid"); }
  if (!value || typeof value !== "object" || Object.keys(value).filter((key) => key === "DB_URL").length !== 1 || typeof value.DB_URL !== "string") fail("isolated_supabase_db_status_invalid");
  let url;
  try { url = new URL(value.DB_URL); } catch { fail("isolated_supabase_db_status_invalid"); }
  if (!["127.0.0.1", "localhost"].includes(url.hostname) || Number(url.port) !== port || url.pathname !== "/postgres") fail("isolated_supabase_db_status_invalid");
  return value.DB_URL;
}

export async function allocateLoopbackPorts(count) {
  if (!Number.isInteger(count) || count < 1 || count > 16) fail("isolated_supabase_db_port_invalid");
  const servers = [];
  try {
    for (let index = 0; index < count; index += 1) {
      const server = createServer();
      await new Promise((resolvePromise, rejectPromise) => {
        const onError = (error) => rejectPromise(error);
        server.once("error", onError);
        server.listen({ host: "127.0.0.1", port: 0, exclusive: true }, () => {
          server.off("error", onError);
          resolvePromise();
        });
      });
      servers.push(server);
    }
    return servers.map((server) => server.address().port);
  } finally {
    await Promise.all(servers.map((server) => new Promise((resolvePromise) => server.close(resolvePromise))));
  }
}

export function validateInternalNetwork(value, runtime, networkId) {
  let rows;
  try { rows = JSON.parse(value); } catch { fail("isolated_supabase_db_network_invalid"); }
  const network = Array.isArray(rows) && rows.length === 1 ? rows[0] : null;
  if (!network || network.Id !== networkId || network.Name !== runtime.networkName
    || network.Internal !== true || network.Driver !== "bridge" || network.EnableIPv6 !== false
    || network.Options?.["com.docker.network.bridge.host_binding_ipv4"] !== "127.0.0.1"
    || network.Labels?.["tips.isolated-db-qa"] !== runtime.projectId) {
    fail("isolated_supabase_db_network_invalid");
  }
  return true;
}

function isConcreteEmptyPublicationMap(value) {
  return Boolean(value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype && Object.keys(value).length === 0);
}

function isConcreteNullDbPublicationMap(value) {
  return Boolean(value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype
    && Object.keys(value).join("|") === "5432/tcp" && value["5432/tcp"] === null);
}

export function validateInternalContainer(value, runtime, networkId, { relay = null, allowUnpublished = false, allowPendingPublication = false, allowEmptyPublicationMap = false, allowNullPublication = false } = {}) {
  let rows;
  try { rows = JSON.parse(value); } catch { fail("isolated_supabase_db_container_network_invalid"); }
  const container = Array.isArray(rows) && rows.length === 1 ? rows[0] : null;
  const networks = container?.NetworkSettings?.Networks;
  if (container?.Name !== `/supabase_db_${runtime.projectId}` || container.State?.Running !== true
    || !networks || Object.keys(networks).join("|") !== runtime.networkName
    || networks[runtime.networkName]?.NetworkID !== networkId
    || ![networkId, runtime.networkName].includes(container.HostConfig?.NetworkMode)) {
    fail("isolated_supabase_db_container_network_invalid");
  }
  const bindings = container.NetworkSettings.Ports?.["5432/tcp"];
  const requestedBindings = container.HostConfig.PortBindings?.["5432/tcp"];
  if (!Array.isArray(requestedBindings) || !requestedBindings.length
    || requestedBindings.some((binding) => !["", "127.0.0.1", "::1"].includes(binding.HostIp)
      || Number(binding.HostPort) !== runtime.ports.db)) fail("isolated_supabase_db_port_binding_invalid");
  // Internal bridges can report {} or the sole exposed-but-unmapped DB port
  // as { "5432/tcp": null }. Neither is a published binding. Each shape needs
  // explicit opt-in and the owned relay at ready; unknown maps stay rejected.
  const nullDbPublication = allowNullPublication && isConcreteNullDbPublicationMap(container.NetworkSettings.Ports);
  // The opt-in path also stays single-port if a later inspect reports native
  // publication instead. Unexpected requested/published ports cannot piggyback.
  if (allowNullPublication && bindings !== undefined
    && (Object.keys(container.NetworkSettings.Ports).join("|") !== "5432/tcp"
      || Object.keys(container.HostConfig.PortBindings).join("|") !== "5432/tcp")) {
    fail("isolated_supabase_db_port_binding_invalid");
  }
  if (nullDbPublication || (bindings === undefined && allowEmptyPublicationMap && isConcreteEmptyPublicationMap(container.NetworkSettings.Ports))) {
    if (!allowUnpublished) {
      if (!relay) fail("isolated_supabase_db_port_binding_invalid");
      relay.assertBoundary();
    }
    return true;
  }
  // A running container can precede Docker's publication metadata. Wait only
  // during startup, after the owned network and requested bindings pass. This
  // does not authorize a relay or SQL; every concrete/ready binding stays strict.
  if (bindings === undefined && allowPendingPublication) return false;
  if (!Array.isArray(bindings) || bindings.some((binding) => !["127.0.0.1", "::1"].includes(binding.HostIp)
    || Number(binding.HostPort) !== runtime.ports.db)) fail("isolated_supabase_db_port_binding_invalid");
  if (!bindings.length && !allowUnpublished) {
    if (!relay) fail("isolated_supabase_db_port_binding_invalid");
    relay.assertBoundary();
  }
  return true;
}

export function validateInternalRoutes(value) {
  const lines = String(value).trim().split(/\r?\n/u);
  if (!/^Iface\s+Destination\s+Gateway\s+Flags\b/u.test(lines[0] || "") || lines.length < 2) fail("isolated_supabase_db_route_invalid");
  for (const line of lines.slice(1)) {
    const [iface, destination, gateway, flags] = line.trim().split(/\s+/u);
    if (!iface || !/^[a-f0-9]{8}$/iu.test(destination || "") || !/^[a-f0-9]{8}$/iu.test(gateway || "")
      || !/^[a-f0-9]{4}$/iu.test(flags || "")) fail("isolated_supabase_db_route_invalid");
    if (destination === "00000000" && (parseInt(flags, 16) & 1)) fail("isolated_supabase_db_default_route_forbidden");
  }
  return true;
}

function describeOwnedPortBindingFailure(value, runtime, phase) {
  const container = JSON.parse(value)?.[0];
  if (container?.Name !== `/supabase_db_${runtime.projectId}`) return null;
  const shape = (entry) => Array.isArray(entry) ? "array" : entry === null ? "null" : typeof entry;
  const bindings = (entries) => {
    if (!Array.isArray(entries)) return { shape: shape(entries) };
    return { shape: "array", count: entries.length, values: entries.slice(0, 8).map((entry) => ({
      shape: shape(entry),
      HostIp: typeof entry?.HostIp === "string" && (entry.HostIp === ""
        || (/^[a-f0-9:.]+$/iu.test(entry.HostIp) && isIP(entry.HostIp))) ? entry.HostIp : "[invalid]",
      HostPort: (typeof entry?.HostPort === "string" && (entry.HostPort === ""
        || (/^\d{1,5}$/u.test(entry.HostPort) && Number(entry.HostPort) <= 65535)))
        || (Number.isInteger(entry?.HostPort) && entry.HostPort >= 0 && entry.HostPort <= 65535) ? entry.HostPort : "[invalid]",
    })) };
  };
  const publicationMap = container.NetworkSettings?.Ports;
  const mapKeys = publicationMap && typeof publicationMap === "object" && !Array.isArray(publicationMap) ? Object.keys(publicationMap) : null;
  return { event: "isolated_supabase_db_port_binding_rejected", phase,
    container: `supabase_db_${runtime.projectId}`, running: container.State?.Running === true,
    publicationMap: { shape: shape(publicationMap), entryCount: mapKeys ? Math.min(mapKeys.length, 32) : null,
      entryCountCapped: Boolean(mapKeys && mapKeys.length > 32), has5432: Boolean(mapKeys && Object.hasOwn(publicationMap, "5432/tcp")) },
    requested5432: bindings(container.HostConfig?.PortBindings?.["5432/tcp"]),
    published5432: bindings(container.NetworkSettings?.Ports?.["5432/tcp"]) };
}

export function parseIsolatedMigrationLedger(value) {
  const source = String(value).trim();
  let rows;
  if (source.startsWith("{")) {
    let receipt;
    try { receipt = JSON.parse(source); } catch { fail("isolated_supabase_db_ledger_invalid"); }
    if (!receipt || receipt.message !== "Migrations listed" || !Array.isArray(receipt.migrations)) fail("isolated_supabase_db_ledger_invalid");
    rows = receipt.migrations.map((row) => ({ local: row.local || null, remote: row.remote || null }));
  } else {
    rows = [];
    for (const line of source.split(/\r?\n/u)) {
      if (!line.trim()) continue;
      const columns = line.split("|").map((column) => column.trim());
      if (columns[0] === "Local" || /^-+$/u.test(columns[0]) || /^[-\s|]+$/u.test(line)) continue;
      if (columns.length < 2) fail("isolated_supabase_db_ledger_invalid");
      rows.push({ local: columns[0] || null, remote: columns[1] || null });
    }
  }
  if (!rows.length || rows.some(({ local, remote }) => (!local && !remote)
    || (local && !/^\d{14}$/u.test(local)) || (remote && !/^\d{14}$/u.test(remote)))
    || new Set(rows.filter((row) => row.local).map((row) => row.local)).size !== rows.filter((row) => row.local).length
    || new Set(rows.filter((row) => row.remote).map((row) => row.remote)).size !== rows.filter((row) => row.remote).length) {
    fail("isolated_supabase_db_ledger_invalid");
  }
  return rows.sort((left, right) => (left.local || left.remote).localeCompare(right.local || right.remote));
}

export function validateIsolatedMigrationLedger(value, { forwardVersions = [], applied = true } = {}) {
  const rows = parseIsolatedMigrationLedger(value);
  const expected = [...FIXTURE_VERSIONS.map((version) => ({ local: version, remote: version })),
    ...forwardVersions.map((version) => ({ local: version, remote: applied ? version : null }))]
    .sort((left, right) => left.local.localeCompare(right.local));
  if (canonical(rows) !== canonical(expected)) fail("isolated_supabase_db_ledger_drift");
  return { fixtureMigrations: FIXTURE_VERSIONS.length, forwardMigrations: forwardVersions.length, applied };
}

async function prepareRuntime({ requestId, randomBytes = secureRandomBytes, allocatePort, log, tempDirectory }) {
  const suffix = randomBytes(6).toString("hex");
  const projectId = `tips_supabase_db_qa_${suffix}`;
  if (typeof tempDirectory !== "string" || !tempDirectory) fail("isolated_supabase_db_temp_root_invalid");
  const tempRoot = join(tempDirectory, `tips-supabase-db-qa-${requestId}`);
  try { await mkdir(tempRoot, { recursive: false, mode: 0o700 }); } catch { fail("isolated_supabase_db_temp_root_invalid"); }
  try {
    const values = allocatePort
      ? [await allocatePort(), await allocatePort(), await allocatePort(), await allocatePort()]
      : await allocateLoopbackPorts(4);
    const ports = { api: values[0], db: values[1], studio: values[2], inbucket: values[3] };
    if (new Set(Object.values(ports)).size !== 4 || !Object.values(ports).every((port) => Number.isInteger(port) && port >= 1024 && port <= 65535)) fail("isolated_supabase_db_port_invalid");
    const configPath = join(tempRoot, "supabase/config.toml");
    return { tempRoot, projectId, networkName: `${projectId}_internal`, ports, configPath };
  } catch (error) {
    let tempRootState = "removed";
    try { await rm(tempRoot, { recursive: true, force: true }); } catch { tempRootState = "failed"; }
    log(JSON.stringify({ cleanup: tempRootState === "removed" ? "succeeded" : "failed", stop: "not_required", network: "not_required", tempRoot: tempRootState }));
    throw error;
  }
}

async function stageContents(contents, target) { await mkdir(dirname(target), { recursive: true, mode: 0o700 }); await writeFile(target, contents, { mode: 0o600 }); }
async function snapshotRequestedFiles(root, paths) {
  const snapshots = [];
  for (const path of paths) {
    try { snapshots.push({ path, contents: await readFile(safeRepoPath(root, path)) }); } catch { fail("isolated_supabase_db_target_missing"); }
  }
  return snapshots;
}

export async function runIsolatedSupabaseDbTests({ argv = process.argv.slice(2), root = ROOT, log = () => {}, randomBytes, allocatePort, retainTempRoot = false, tempDirectory = process.env.RUNNER_TEMP || tmpdir(), supabasePath: injectedSupabasePath, executeGit = (invocation) => processResult(invocation.command, invocation.args, invocation), executeProcess = (invocation) => processResult(invocation.command, invocation.args, invocation), executeNetwork = executeProcess, createRelay = createOwnedLoopbackRelay } = {}) {
  const args = parseIsolatedDbArguments(argv);
  const artifactPaths = await loadBaselineState(root, { reviewHead: args.reviewHead });
  const captureManifest = validateBaselineManifest(JSON.parse(await readFile(artifactPaths.captureManifestPath, "utf8")));
  const manifest = validateBaselineManifest(JSON.parse(await readFile(artifactPaths.manifestPath, "utf8")));
  const artifacts = await validateArtifactPaths({ paths: artifactPaths, manifest: captureManifest });
  if (args.requireFinal && (!manifest.orderedNewMigrations.length || manifest.orderedNewMigrations.some((migration) => migration.status !== "final"))) fail("isolated_supabase_db_final_manifest_required");
  const reviewBoundary = args.reviewBaseSha ? await validateImmutableFinalMigrationHistory({ root, baseSha: args.reviewBaseSha, headSha: args.reviewHeadSha, executeGit }) : null;
  let migrations;
  let catalog;
  if (args.execute || reviewBoundary) {
    catalog = JSON.parse(artifacts.catalog.toString("utf8"));
    if (catalog.captureStatus !== "reviewed" || catalog.originMainSha !== manifest.originMainSha || !Array.isArray(catalog.migrationLedger) || ![15, 17].includes(catalog.serverMajor)) fail("isolated_supabase_db_baseline_review_required");
    migrations = await validateManifestMigrations({ root, manifest, baselineVersions: catalog.migrationLedger.map((row) => row.version) });
  }
  if (!args.execute) return { status: "plan", tests: args.tests, probes: args.probes, manifest, artifactPaths, reviewBoundary };
  const smokeTest = await readFile(join(root, "supabase/tests/dashboard_free_tier_baseline_smoke_test.sql"));
  let schemaRepair;
  try { schemaRepair = await readFile(safeRepoPath(root, ISOLATED_SCHEMA_REPAIR_PATH)); } catch { fail("isolated_supabase_db_schema_repair_drift"); }
  if (sha256(schemaRepair) !== ISOLATED_SCHEMA_REPAIR_SHA256) fail("isolated_supabase_db_schema_repair_drift");
  let migrationPrerequisite;
  try { migrationPrerequisite = await readFile(safeRepoPath(root, ISOLATED_MIGRATION_PREREQUISITE_PATH)); } catch { fail("isolated_supabase_db_prerequisite_drift"); }
  if (sha256(migrationPrerequisite) !== ISOLATED_MIGRATION_PREREQUISITE_SHA256) fail("isolated_supabase_db_prerequisite_drift");
  let notificationSettingsPrerequisite;
  try { notificationSettingsPrerequisite = await readFile(safeRepoPath(root, NOTIFICATION_SETTINGS_PREREQUISITE_PATH)); } catch { fail("isolated_supabase_db_notification_settings_prerequisite_drift"); }
  if (sha256(notificationSettingsPrerequisite) !== NOTIFICATION_SETTINGS_PREREQUISITE_SHA256) fail("isolated_supabase_db_notification_settings_prerequisite_drift");
  const notificationContentPrerequisites = [];
  for (const [fileName, expectedHash] of NOTIFICATION_CONTENT_PREREQUISITE_MIGRATIONS) {
    let contents;
    try { contents = await readFile(safeRepoPath(root, `supabase/migrations/${fileName}`)); }
    catch { fail("isolated_supabase_db_notification_content_prerequisite_drift"); }
    if (sha256(contents) !== expectedHash) fail("isolated_supabase_db_notification_content_prerequisite_drift");
    notificationContentPrerequisites.push({ fileName, contents });
  }
  let aiPhase = null;
  if (args.aiProducerParity) {
    if (retainTempRoot || !args.reviewHead || !args.lint || !args.postdeployContract || !args.requireFinal || !args.transactionalPreflight || !args.verifyLocalLedger
      || !isApprovedAiSqlInventory(args.tests) || canonical(args.probes) !== canonical(approvedAiProbesForSqlInventory(args.tests))) fail("isolated_ai_parity_full_run_required");
    aiPhase = { runId: secureRandomBytes(16).toString("hex"), nonce: secureRandomBytes(32).toString("hex"), startedAt: Date.now(), captureStartedAt: null, before: await snapshotAiSource(root), sqlTests: [...args.tests], captures: {} };
  }
  const requestedTests = await snapshotRequestedFiles(root, args.tests);
  const credentialPrefixIndex = migrations.findIndex((migration) => migration.fileName === AI_CREDENTIAL_PREFIX.migration);
  const credentialPrefixTest = credentialPrefixIndex >= 0
    ? (await snapshotRequestedFiles(root, [AI_CREDENTIAL_PREFIX.test]))[0] : null;
  const preflightTests = args.transactionalPreflight ? await snapshotRequestedFiles(root, TRANSACTIONAL_PREFLIGHT_TESTS) : [];
  const postdeployContract = args.postdeployContract
    ? (await snapshotRequestedFiles(root, [POSTDEPLOY_CONTRACT_PATH]))[0]
    : null;
  const probes = await snapshotRequestedFiles(root, args.probes);
  const probeDependencies = await snapshotRequestedFiles(root,
    [...new Set(args.probes.flatMap((path) => PROBE_DEPENDENCIES[path] ?? []))]);
  const runtime = await prepareRuntime({ requestId: args.requestId, randomBytes, allocatePort, log, tempDirectory });
  const aiDirectory = join(runtime.tempRoot, "ai-private-captures");
  const cleanEnvironment = { PATH: process.env.PATH, LANG: "C", LC_ALL: "C", SUPABASE_TELEMETRY_DISABLED: "1" };
  const supabasePath = injectedSupabasePath || process.env.TASK_SUPABASE_CLI || SUPABASE;
  let networkId;
  const invoke = async (argsForCli, { env = cleanEnvironment, signal } = {}) => {
    let scopedArgs = argsForCli;
    const isDbTest = argsForCli[0] === "test" && argsForCli[1] === "db";
    if (isDbTest) {
      if (!/^[a-f0-9]{64}$/u.test(networkId ?? "")) fail("isolated_supabase_db_network_invalid");
      // pg_prove runs in its own container and must share the verified DB network.
      scopedArgs = [...argsForCli.slice(0, 2), "--network-id", networkId, ...argsForCli.slice(2)];
    }
    const result = await executeProcess({ command: supabasePath, args: scopedArgs, cwd: runtime.tempRoot, env, signal });
    if (result.code !== 0) {
      const step = ["db", "migration", "test"].includes(argsForCli[0]) ? argsForCli.slice(0, 2).join(" ") : argsForCli[0];
      log(JSON.stringify({
        event: "isolated_supabase_db_child_failed",
        step,
        exitCode: Number.isInteger(result.code) ? result.code : null,
        stdout: sanitizeChildDiagnostic(step === "db lint" ? summarizeLintErrors(result.stdout) : result.stdout),
        stderr: sanitizeChildDiagnostic(result.stderr),
      }));
      fail("isolated_supabase_db_child_failed");
    }
    if (isDbTest) log(JSON.stringify({ event: "isolated_supabase_db_test_completed",
      testFiles: argsForCli.filter((path) => SQL_TEST.test(path)),
      summary: parsePgTapSummary(result.stdout) }));
    return result;
  };
  const invokeNetwork = async (networkArgs, { signal } = {}) => {
    const result = await executeNetwork({ command: "docker", args: networkArgs, cwd: runtime.tempRoot, env: cleanEnvironment, signal });
    if (result.code !== 0) {
      log(JSON.stringify({ event: "isolated_supabase_db_network_failed", step: networkArgs.slice(0, 2).join(" "),
        stdout: sanitizeChildDiagnostic(result.stdout), stderr: sanitizeChildDiagnostic(result.stderr) }));
      fail("isolated_supabase_db_network_failed");
    }
    return result;
  };
  const localLedger = async () => (await invoke(["migration", "list", "--local", "--workdir", runtime.tempRoot, "--output-format", "json"])).stdout;
  const schemaFingerprint = async () => {
    const result = await executeProcess({ command: "docker", args: ["exec", `supabase_db_${runtime.projectId}`,
      "psql", "-XqAt", "--set", "ON_ERROR_STOP=1", "--username", "postgres", "--dbname", "postgres", "--command", SCHEMA_FINGERPRINT_SQL],
    cwd: runtime.tempRoot, env: cleanEnvironment });
    if (result.code !== 0 || !/^[a-f0-9]{32}$/u.test(result.stdout.trim())) fail("isolated_supabase_db_schema_fingerprint_invalid");
    return result.stdout.trim();
  };
  let startAttempted = false;
  let networkCreated = false;
  let relay = null;
  let ledgerVerification = null;
  const preflightVerification = [];
  let credentialPrefixVerification = null;
  let primaryError = null;
  let lastPendingPublication = null;
  const validateContainerBoundary = (value, phase, options) => {
    try { return validateInternalContainer(value, runtime, networkId, options); }
    catch (error) {
      if (error.message === "isolated_supabase_db_port_binding_invalid") {
        // Only allowlisted address/port scalars from the expected owned DB.
        // Never print the inspect payload, environment, mounts, or other ports.
        const diagnostic = describeOwnedPortBindingFailure(value, runtime, phase);
        if (diagnostic) log(JSON.stringify(diagnostic));
      }
      throw error;
    }
  };
  try {
    if (aiPhase) await mkdir(aiDirectory, { mode: 0o700 });
    await invoke(["init", "--workdir", runtime.tempRoot, "--yes"]);
    await mkdir(dirname(runtime.configPath), { recursive: true, mode: 0o700 });
    const temporaryConfig = `${runtime.configPath}.tmp-${process.pid}`;
    await writeFile(temporaryConfig, buildIsolatedSupabaseConfig(runtime.projectId, runtime.ports, catalog.serverMajor), { mode: 0o600 });
    await rename(temporaryConfig, runtime.configPath);
    // Scoped bridge option documented by Docker; do not change daemon policy:
    // https://docs.docker.com/engine/network/drivers/bridge/#default-host-binding-address
    const createdNetwork = await invokeNetwork(["network", "create", "--internal", "--driver", "bridge",
      "--opt", "com.docker.network.bridge.host_binding_ipv4=127.0.0.1", "--label", `tips.isolated-db-qa=${runtime.projectId}`, runtime.networkName]);
    networkCreated = true;
    networkId = createdNetwork.stdout.trim();
    if (!/^[a-f0-9]{64}$/u.test(networkId)) fail("isolated_supabase_db_network_invalid");
    validateInternalNetwork((await invokeNetwork(["network", "inspect", runtime.networkName])).stdout, runtime, networkId);
    // Start with no repository SQL. Verify the actual container boundary before
    // applying the baseline, fixture repairs, or any test/migration payload.
    await mkdir(join(runtime.tempRoot, "supabase/migrations"), { recursive: true, mode: 0o700 });
    startAttempted = true;
    const startController = new AbortController();
    const startTimeout = setTimeout(() => startController.abort(), 120_000);
    let startFinished = false;
    let startError;
    const starting = invoke(["db", "start", "--workdir", runtime.tempRoot, "--network-id", networkId, "--yes"], { signal: startController.signal })
      .then(() => { startFinished = true; }, (error) => { startFinished = true; startError = error; });
    try {
      const deadline = Date.now() + 120_000;
      while (true) {
        const inspected = await executeNetwork({ command: "docker", args: ["inspect", `supabase_db_${runtime.projectId}`],
          cwd: runtime.tempRoot, env: cleanEnvironment, signal: startController.signal });
        if (inspected.code === 0) {
          let container;
          try { container = JSON.parse(inspected.stdout)?.[0]; } catch { fail("isolated_supabase_db_container_network_invalid"); }
          if (container?.State?.Running) {
            const publicationReady = validateContainerBoundary(inspected.stdout, "startup", { allowUnpublished: true, allowPendingPublication: true, allowEmptyPublicationMap: true, allowNullPublication: true });
            if (publicationReady) {
              const unpublished = isConcreteEmptyPublicationMap(container.NetworkSettings.Ports)
                || isConcreteNullDbPublicationMap(container.NetworkSettings.Ports)
                || container.NetworkSettings.Ports["5432/tcp"].length === 0;
              if (!unpublished) break;
              if (startFinished && startError) break;
              // Prove the current network/routes before exposing even the
              // owned loopback IPC relay. Every new startup probe is bounded
              // by the same AbortSignal and reaped by processResult.
              validateInternalNetwork((await invokeNetwork(["network", "inspect", runtime.networkName], { signal: startController.signal })).stdout, runtime, networkId);
              validateInternalRoutes((await invokeNetwork(["exec", `supabase_db_${runtime.projectId}`, "cat", "/proc/net/route"], { signal: startController.signal })).stdout);
              if (startFinished && startError) break;
              const health = await executeNetwork({ command: "docker", args: ["exec", `supabase_db_${runtime.projectId}`, "pg_isready", "-h", "127.0.0.1", "-p", "5432", "-U", "postgres", "-d", "postgres"],
                cwd: runtime.tempRoot, env: cleanEnvironment, signal: startController.signal });
              // Flush an already-settled CLI failure before opening the relay.
              await new Promise((resolve) => setImmediate(resolve));
              if (startFinished && startError) break;
              if (health.code === 0) {
                if (startController.signal.aborted || Date.now() >= deadline) fail("isolated_supabase_db_start_timeout");
                relay = await createRelay({ containerName: `supabase_db_${runtime.projectId}`, port: runtime.ports.db, env: cleanEnvironment });
                relay.assertBoundary();
                break;
              }
            }
            const pending = describeOwnedPortBindingFailure(inspected.stdout, runtime, "startup");
            if (pending && !lastPendingPublication) log(JSON.stringify({ ...pending, event: "isolated_supabase_db_port_publication_pending", snapshot: "first_pending" }));
            lastPendingPublication = pending;
          }
        }
        if (startFinished) break;
        if (Date.now() >= deadline) fail("isolated_supabase_db_start_timeout");
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      await starting;
      if (startError) throw startError;
    } catch (error) {
      startController.abort();
      await starting;
      if (lastPendingPublication && error === startError) log(JSON.stringify({ ...lastPendingPublication,
        event: "isolated_supabase_db_port_publication_pending", snapshot: "last_pending", reason: "start_error" }));
      throw error;
    } finally { clearTimeout(startTimeout); }
    validateInternalNetwork((await invokeNetwork(["network", "inspect", runtime.networkName])).stdout, runtime, networkId);
    validateContainerBoundary((await invokeNetwork(["inspect", `supabase_db_${runtime.projectId}`])).stdout, "ready", { relay, allowEmptyPublicationMap: true, allowNullPublication: true });
    // A relay opened during startup remains our connection even if Docker now
    // reports a native binding. Recheck it before any repository SQL either way.
    if (relay) relay.assertBoundary();
    validateInternalRoutes((await invokeNetwork(["exec", `supabase_db_${runtime.projectId}`, "cat", "/proc/net/route"])).stdout);
    log(JSON.stringify({ event: "isolated_supabase_db_network_verified", internal: true, exclusive: true,
      connection: relay ? "owned_docker_exec_loopback" : "native_loopback", loopbackPublication: true,
      noDefaultRoute: true, ipv6Disabled: true, beforeRepositorySql: true }));
    await stageContents(artifacts.baseline, join(runtime.tempRoot, "supabase/migrations/00000000000000_dashboard_free_tier_test_baseline.sql"));
    await stageContents(schemaRepair, join(runtime.tempRoot, "supabase/migrations/00000000000001_dashboard_free_tier_test_schema_repair.sql"));
    await stageContents(migrationPrerequisite, join(runtime.tempRoot, "supabase/migrations/00000000000002_dashboard_free_tier_test_prerequisites.sql"));
    await stageContents(artifacts.parity, join(runtime.tempRoot, "supabase/tests/dashboard_free_tier_catalog_parity_test.sql"));
    await stageContents(smokeTest, join(runtime.tempRoot, "supabase/tests/dashboard_free_tier_baseline_smoke_test.sql"));
    if (postdeployContract) {
      await stageContents(postdeployContract.contents, join(runtime.tempRoot, postdeployContract.path));
    }
    await invoke(["migration", "up", "--local", "--workdir", runtime.tempRoot, "--include-all"]);
    await invoke(["test", "db", "--local", "--workdir", runtime.tempRoot, "supabase/tests/dashboard_free_tier_catalog_parity_test.sql", "supabase/tests/dashboard_free_tier_baseline_smoke_test.sql"]);
    await stageContents(notificationSettingsPrerequisite, join(runtime.tempRoot, "supabase/migrations/00000000000003_dashboard_free_tier_notification_settings_prerequisites.sql"));
    for (const [index, prerequisite] of notificationContentPrerequisites.entries()) {
      const stagedVersion = String(index + 4).padStart(14, "0");
      await stageContents(prerequisite.contents, join(runtime.tempRoot, "supabase/migrations", `${stagedVersion}_${prerequisite.fileName.slice(15)}`));
    }
    if (args.transactionalPreflight || args.verifyLocalLedger) {
      await invoke(["migration", "up", "--local", "--workdir", runtime.tempRoot, "--include-all"]);
    }
    for (const migration of migrations) await stageContents(migration.contents, join(runtime.tempRoot, "supabase/migrations", migration.fileName));
    const forwardVersions = migrations.map((migration) => migration.fileName.slice(0, 14));
    if (args.transactionalPreflight) {
      const beforeLedger = await localLedger();
      validateIsolatedMigrationLedger(beforeLedger, { forwardVersions, applied: false });
      // The builder sees only the verified forward SQL; native local ledger
      // retains the seven real fixture entries. No production ledger is copied
      // or fabricated, and the seven history-only mirrors remain excluded.
      const forwardPath = "supabase/preflight-forward-migrations";
      await mkdir(join(runtime.tempRoot, forwardPath), { recursive: true, mode: 0o700 });
      for (const migration of migrations) await stageContents(migration.contents, join(runtime.tempRoot, forwardPath, migration.fileName));
      for (const [index, test] of preflightTests.entries()) {
        await stageContents(test.contents, join(runtime.tempRoot, test.path));
        const preflight = await buildTransactionalPreflightSql({ repoRoot: runtime.tempRoot,
          migrationLedger: beforeLedger, forwardMigrationsPath: forwardPath, focusedTestPath: test.path });
        const stagedPath = `supabase/tests/isolated_transactional_preflight_${index}.sql`;
        await stageContents(preflight.sql, join(runtime.tempRoot, stagedPath));
        const beforeSchema = await schemaFingerprint();
        await invoke(["test", "db", "--local", "--workdir", runtime.tempRoot, stagedPath]);
        const afterLedger = await localLedger();
        validateIsolatedMigrationLedger(afterLedger, { forwardVersions, applied: false });
        if (canonical(parseIsolatedMigrationLedger(beforeLedger)) !== canonical(parseIsolatedMigrationLedger(afterLedger))
          || beforeSchema !== await schemaFingerprint()) fail("isolated_supabase_db_preflight_rollback_drift");
        preflightVerification.push({ test: test.path, forwardMigrations: preflight.pendingFiles.length, rollbackVerified: true });
        log(JSON.stringify({ event: "isolated_supabase_db_transactional_preflight_passed", ...preflightVerification.at(-1) }));
      }
    }
    if (credentialPrefixTest) {
      // The rollback preflights above need every forward file. Apply a real,
      // committed prefix now by withholding only the exact snapshotted suffix.
      // Preserve each SQL file's own BEGIN/COMMIT and NOT VALID FK boundary.
      const suffix = migrations.slice(credentialPrefixIndex + 1);
      for (const migration of suffix) await rm(join(runtime.tempRoot, "supabase/migrations", migration.fileName));
      await invoke(["migration", "up", "--local", "--workdir", runtime.tempRoot, "--include-all"]);
      validateIsolatedMigrationLedger(await localLedger(), { forwardVersions: forwardVersions.slice(0, credentialPrefixIndex + 1) });
      await stageContents(credentialPrefixTest.contents, join(runtime.tempRoot, credentialPrefixTest.path));
      await invoke(["test", "db", "--local", "--workdir", runtime.tempRoot, credentialPrefixTest.path]);
      credentialPrefixVerification = { ...AI_CREDENTIAL_PREFIX, committed: true };
      log(JSON.stringify({ event: "isolated_ai_credential_committed_prefix_passed", ...credentialPrefixVerification }));
      for (const migration of suffix) await stageContents(migration.contents, join(runtime.tempRoot, "supabase/migrations", migration.fileName));
    }
    await invoke(["migration", "up", "--local", "--workdir", runtime.tempRoot, "--include-all"]);
    if (args.verifyLocalLedger) {
      ledgerVerification = validateIsolatedMigrationLedger(await localLedger(), { forwardVersions });
      log(JSON.stringify({ event: "isolated_supabase_db_local_ledger_verified", ...ledgerVerification,
        representedBaselineHistory: catalog.migrationLedger.length, historyOnlyMirrors: EXTERNALLY_APPLIED_REMOTE_HISTORY_MIGRATIONS.length }));
    }
    if (args.lint) await invoke(["db", "lint", "--local", "--workdir", runtime.tempRoot, "--fail-on", "error"]);
    for (const test of requestedTests) await stageContents(test.contents, join(runtime.tempRoot, test.path));
    if (args.tests.length) await invoke(["test", "db", "--local", "--workdir", runtime.tempRoot, ...args.tests]);
    if (postdeployContract) {
      const result = await executeProcess({
        command: "docker",
        args: [
          "exec", `supabase_db_${runtime.projectId}`,
          "psql", "--quiet", "--tuples-only", "--no-align", "--set", "ON_ERROR_STOP=1",
          "--username", "postgres", "--dbname", "postgres", "--command",
          postdeployContract.contents.toString("utf8"),
        ],
        cwd: runtime.tempRoot,
        env: cleanEnvironment,
      });
      if (result.code !== 0) {
        log(JSON.stringify({
          event: "isolated_supabase_db_child_failed",
          step: "postdeploy contract",
          exitCode: Number.isInteger(result.code) ? result.code : null,
          stdout: sanitizeChildDiagnostic(result.stdout),
          stderr: sanitizeChildDiagnostic(result.stderr),
        }));
        fail("isolated_supabase_db_child_failed");
      }
      try {
        validateIsolatedPostdeployContractOutput(result.stdout);
      } catch (contractError) {
        const stdout = typeof result.stdout === "string" ? result.stdout : "";
        log(JSON.stringify({ event: "isolated_supabase_db_postdeploy_contract_failed",
          exitCode: result.code, stdoutBytes: Buffer.byteLength(stdout),
          stderrBytes: typeof result.stderr === "string" ? Buffer.byteLength(result.stderr) : 0,
          outputKind: stdout.trim() === "f" ? "false" : stdout.trim() === "" ? "empty" : "unexpected" }));
        try {
          const diagnostic = buildIsolatedPostdeployDiagnostics(postdeployContract.contents.toString("utf8"));
          const diagnosticResult = await executeProcess({ command: "docker",
            args: ["exec", `supabase_db_${runtime.projectId}`, "psql", "--quiet", "--tuples-only", "--no-align",
              "--set", "ON_ERROR_STOP=1", "--username", "postgres", "--dbname", "postgres", "--command", diagnostic.sql],
            cwd: runtime.tempRoot, env: cleanEnvironment });
          if (diagnosticResult.code !== 0) fail("isolated_supabase_db_postdeploy_diagnostic_child_failed");
          const checks = validateIsolatedPostdeployDiagnosticsOutput(diagnosticResult.stdout, diagnostic);
          log(JSON.stringify({ event: "isolated_supabase_db_postdeploy_diagnostics",
            contractSha256: sha256(postdeployContract.contents), ...checks }));
        } catch {
          // Do not print arbitrary child output, exceptions, or function bodies.
          log(JSON.stringify({ event: "isolated_supabase_db_postdeploy_diagnostics_unavailable" }));
        }
        throw contractError;
      }
    }
    const status = await invoke(["status", "--workdir", runtime.tempRoot, "--output", "json"]);
    const localDbUrl = parseLocalDbUrl(status.stdout, runtime.ports.db);
    for (const dependency of probeDependencies) await stageContents(dependency.contents, join(runtime.tempRoot, dependency.path));
    for (const probe of probes) {
      const nonce = secureRandomBytes(16).toString("hex");
      // Node resolves the ESM entry point but may leave a symlinked temp
      // path in argv[1]. Keep both paths identical for guarded entry points.
      const stagedProbe = join(await realpath(runtime.tempRoot), probe.path);
      await stageContents(probe.contents, stagedProbe);
      const identity = Object.keys(AI_PRODUCERS).find((name) => AI_PRODUCERS[name].path === probe.path);
      if (aiPhase && identity) await beginAiCapturePhase(aiPhase, () => snapshotAiSource(root));
      const probeResult = await executeProcess({ command: process.execPath, args: [stagedProbe], cwd: runtime.tempRoot, env: { ...cleanEnvironment, TASK_LOCAL_DB_URL: localDbUrl, TASK_LOCAL_DB_NONCE: nonce } });
      // Capture BEFORE sanitization/clipping, including failure diagnostics.
      const diagnosticStdout = suppressAiCaptures(probeResult.stdout);
      const diagnosticStderr = suppressAiCaptures(probeResult.stderr);
      if (aiPhase && identity && /AI_[A-Z_]*CAPTURE:/u.test(probeResult.stderr)) fail("isolated_ai_capture_unexpected");
      if (aiPhase && identity && probeResult.code === 0) {
        if (aiPhase.captures[identity]) fail("isolated_ai_capture_duplicate");
        if (sha256(probe.contents) !== aiPhase.before.closure.find((row) => row.path === probe.path).sha256) fail("isolated_ai_staged_producer_drift");
        let raw;
        try { raw = extractAiCapture(probeResult.stdout, identity); } catch { fail("isolated_ai_capture_invalid"); }
        const producer = AI_PRODUCERS[identity];
        aiPhase.captures[identity] = { producer: producer.path, sourceSha256: aiPhase.before.closure.find((row) => row.path === producer.path).sha256, file: producer.file, sha256: sha256(raw), bytes: raw.length };
        await writeFile(join(aiDirectory, producer.file), raw, { mode: 0o600, flag: "wx" });
      } else if (aiPhase && !identity && /AI_[A-Z_]*CAPTURE:/u.test(probeResult.stdout + probeResult.stderr)) fail("isolated_ai_capture_unexpected");
      if (probeResult.code !== 0) {
        log(JSON.stringify({ event: "isolated_supabase_db_probe_failed", probe: probe.path,
          stdout: sanitizeChildDiagnostic(diagnosticStdout), stderr: sanitizeChildDiagnostic(diagnosticStderr) }));
        fail("isolated_supabase_db_probe_failed");
      }
      if (probe.path === "tests/probe-timetable-close-proof-phases.mjs") requireCloseProofReceipt(probeResult.stdout);
      log(JSON.stringify({ event: "isolated_supabase_db_probe_passed", probe: probe.path, stdout: sanitizeChildDiagnostic(diagnosticStdout) }));
    }
    let producerParity = null;
    if (aiPhase) {
      const after = await snapshotAiSource(root);
      if (canonical(after) !== canonical(aiPhase.before)) fail("isolated_ai_source_closure_drift");
      const receipt = { version: 1, ...aiPhase, after, finishedAt: Date.now(), migrations: CURRENT_AI_MIGRATIONS, credentialPrefix: credentialPrefixVerification, sqlTests: args.tests, probes: args.probes };
      for (const identity of Object.keys(AI_PRODUCERS)) {
        const raw = await readFile(join(aiDirectory, AI_PRODUCERS[identity].file));
        try { validateAiReceipt(receipt, { expected: aiPhase, source: after, raw, identity }); } catch { fail("isolated_ai_receipt_invalid"); }
      }
      const receiptPath = join(aiDirectory, "receipt.json");
      await writeFile(receiptPath, JSON.stringify(receipt), { mode: 0o600, flag: "wx" });
      const consumers = await executeProcessWithDeadline({ command: process.execPath, timeoutMs: HOST_PROCESS_DEADLINES.aiConsumers,
        args: ["--test", "--test-timeout=60000", "--experimental-strip-types", ...AI_CONSUMERS], cwd: root,
        env: { ...cleanEnvironment, TASK_AI_RECEIPT: receiptPath, TASK_AI_CAPTURE_DIRECTORY: aiDirectory,
          TASK_AI_RUN_ID: aiPhase.runId, TASK_AI_RUN_NONCE: aiPhase.nonce, TASK_AI_STARTED_AT: String(aiPhase.startedAt), TASK_AI_CAPTURE_STARTED_AT: String(aiPhase.captureStartedAt), TASK_AI_SQL_TESTS: JSON.stringify(aiPhase.sqlTests) } }, { executeProcess });
      // Raw producer credentials and private attestation values never enter logs.
      if (consumers.code !== 0 || !/(?:#|ℹ) tests 3(?:\r?\n)/u.test(consumers.stdout)
        || !/(?:#|ℹ) pass 3(?:\r?\n)/u.test(consumers.stdout)
        || !/(?:#|ℹ) skipped 0(?:\r?\n)/u.test(consumers.stdout)) fail("isolated_ai_consumers_failed");
      if (canonical(await snapshotAiSource(root)) !== canonical(after)) fail("isolated_ai_consumer_source_drift");
      producerParity = { tests: 3, pass: 3, skipped: 0, sourceHead: after.sourceHead, closure: after.closure, captures: receipt.captures, migrations: receipt.migrations, credentialPrefix: receipt.credentialPrefix };
      log(JSON.stringify({ event: "isolated_ai_producer_parity_passed", ...producerParity }));
    }
    return { status: "passed", runtime: { ...runtime, configPath: runtime.configPath },
      verification: { internalNetwork: true, sqlTests: args.tests.length, probes: args.probes.length,
        transactionalPreflights: preflightVerification, credentialPrefix: credentialPrefixVerification, localLedger: ledgerVerification, producerParity } };
  } catch (error) {
    primaryError = error;
    if (relay?.getDiagnostics) log(JSON.stringify({ event: "isolated_supabase_db_relay_diagnostics", ...relay.getDiagnostics() }));
    throw error;
  } finally {
    let stopState = "not_required";
    let networkState = "not_required";
    let relayState = "not_required";
    let tempRootState = retainTempRoot ? "retained" : "removed";
    let cleanupFailed = false;
    let stopAttempted = false;
    let tempRootCleanupAttempted = false;
    if (relay) {
      try { await relay.close(); relayState = "succeeded"; } catch { relayState = "failed"; }
      cleanupFailed = relayState === "failed";
      log(JSON.stringify({ event: "isolated_supabase_db_relay_cleanup", status: relayState }));
    }
    if (startAttempted) {
      stopAttempted = true;
      try {
        const stopResult = await executeProcessWithDeadline({ command: supabasePath, timeoutMs: HOST_PROCESS_DEADLINES.stop, args: ["stop", "--workdir", runtime.tempRoot, "--project-id", runtime.projectId, "--no-backup", "--yes"], cwd: runtime.tempRoot, env: cleanEnvironment }, { executeProcess });
        stopState = stopResult?.code === 0 ? "succeeded" : "failed";
      } catch {
        stopState = "failed";
      }
      cleanupFailed ||= stopState === "failed";
    }
    if (networkCreated) {
      try {
        const result = await executeProcessWithDeadline({ command: "docker", timeoutMs: HOST_PROCESS_DEADLINES.networkRemove, args: ["network", "rm", runtime.networkName], cwd: runtime.tempRoot, env: cleanEnvironment }, { executeProcess: executeNetwork });
        networkState = result?.code === 0 ? "succeeded" : "failed";
      } catch { networkState = "failed"; }
      cleanupFailed ||= networkState === "failed";
    }
    if (!retainTempRoot) {
      tempRootCleanupAttempted = true;
      try {
        await rm(runtime.tempRoot, { recursive: true, force: true });
        if (aiPhase) {
          try { await lstat(runtime.tempRoot); fail("isolated_ai_private_cleanup_failed"); }
          catch (error) { if (error.code !== "ENOENT") throw error; }
        }
      } catch {
        tempRootState = "failed";
        cleanupFailed = true;
      }
    }
    const cleanupAttempted = stopAttempted || networkCreated || tempRootCleanupAttempted;
    log(JSON.stringify({ cleanup: cleanupFailed ? "failed" : cleanupAttempted ? "succeeded" : "not_required", stop: stopState, network: networkState, tempRoot: tempRootState }));
    if (cleanupFailed && !primaryError) fail("isolated_supabase_db_cleanup_failed");
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) runIsolatedSupabaseDbTests({ log: (entry) => process.stderr.write(`${entry}\n`) }).then((result) => process.stdout.write(`${JSON.stringify(result)}\n`)).catch((error) => { process.stderr.write(`${error.message}\n`); process.exitCode = 1; });
