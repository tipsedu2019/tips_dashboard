import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import vm from "node:vm";

import { parseAcademicSubject } from "../src/lib/academic-subject-registry.ts";
import { createRegistrationDetailObservation } from "../src/features/tasks/registration-detail-observation.ts";
import { buildRegistrationSubjectHistory } from "../src/features/tasks/registration-track-history.js";
import { seoulDateTimeInputToIso, toSeoulDateTimeDraft } from "../src/lib/seoul-datetime-input.ts";
import { normalizeRegistrationLevelTestPlace } from "../src/features/tasks/registration-level-test-place.ts";
import { getRegistrationLevelResultWriteRevision } from "../src/features/tasks/registration-appointment-draft.ts";
import { normalizeRegistrationVisitAppointment } from "../src/features/tasks/registration-visit-appointment.ts";
import { isExactOffsetTimestamp } from "../src/features/tasks/registration-appointment-calendar-model.ts";
import {
  EMPTY_REGISTRATION_OBSERVATION_SUMMARY,
  normalizeRegistrationObservationSummary,
} from "../src/features/tasks/registration-observation-model.ts";
import {
  loadRegistrationObservationFeedback,
  loadRegistrationObservationManagerDetail,
} from "../src/features/tasks/registration-observation-service.ts";
import {
  REGISTRATION_WORKFLOW_STATUSES,
  getRegistrationWorkflowStatusFromLegacyTrack,
} from "../src/features/tasks/registration-workflow-status.js";

const require = createRequire(import.meta.url);
const ts = require("typescript");

async function loadFactory() {
  const source = await readFile(
    new URL("../src/features/tasks/registration-track-service.ts", import.meta.url),
    "utf8",
  );
  const startMarker = "// registration-track-service-factory:start";
  const endMarker = "// registration-track-service-factory:end";
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start + startMarker.length);
  const factorySource = source.slice(start + startMarker.length, end);
  const compiled = ts.transpileModule(
    `${factorySource}\nmodule.exports = { createRegistrationTrackService };`,
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
      },
    },
  ).outputText;
  const sandboxModule = { exports: {} };
  vm.runInNewContext(compiled, {
    module: sandboxModule,
    exports: sandboxModule.exports,
    createRegistrationDetailObservation,
    buildRegistrationSubjectHistory,
    AbortController,
    AbortSignal,
    clearTimeout,
    setTimeout,
    crypto: { randomUUID: () => "uuid-perf-test" },
    normalizeRegistrationLevelTestPlace,
    normalizeRegistrationVisitAppointment,
    isExactOffsetTimestamp,
    toSeoulDateTimeDraft,
    seoulDateTimeInputToIso,
    getRegistrationLevelResultWriteRevision,
    parseAcademicSubject,
    EMPTY_REGISTRATION_OBSERVATION_SUMMARY,
    normalizeRegistrationObservationSummary,
    loadRegistrationObservationFeedback,
    loadRegistrationObservationManagerDetail,
    REGISTRATION_WORKFLOW_STATUSES,
    getRegistrationWorkflowStatusFromLegacyTrack,
    invalidatePublicClassesCacheAfterMutation: async () => ({ status: "refreshed" }),
    Date,
    Error,
    JSON,
    Map,
    Math,
    Number,
    Object,
    Promise,
    Set,
    String,
    Array,
    Boolean,
  });
  return sandboxModule.exports.createRegistrationTrackService;
}

function createHarness(rowsByTable, { deferTable } = {}) {
  const queries = [];
  let releaseDeferred = null;
  const deferredPromise = deferTable
    ? new Promise((resolve) => { releaseDeferred = resolve; })
    : Promise.resolve();

  function from(table) {
    const filters = [];
    let limit = 30;
    const fluent = {
      select() { return fluent; },
      filter(column, op, value) { filters.push([op, column, value]); return fluent; },
      order() { return fluent; },
      limit(n) { limit = n; return fluent; },
      abortSignal() { return fluent; },
      retry() { return fluent; },
      then(resolve, reject) {
        return (async () => {
          queries.push({ table, filters: filters.map((f) => [...f]) });
          if (table === deferTable) await deferredPromise;
          let rows = (rowsByTable[table] || []).slice();
          for (const [op, col, val] of filters) {
            if (op === "eq") rows = rows.filter((r) => r[col] === val);
            if (op === "gt") rows = rows.filter((r) => String(r[col]) > String(val));
            if (op === "gte") rows = rows.filter((r) => String(r[col]) >= String(val));
          }
          return { data: rows.slice(0, limit), error: null };
        })().then(resolve, reject);
      },
    };
    return fluent;
  }

  return {
    client: { from, rpc: async () => ({ data: [], error: null }) },
    queries,
    releaseDeferred: () => releaseDeferred?.(),
  };
}

const readyOptions = (nowRef = { value: 1_000 }) => ({
  probeRuntime: async () => ({ mode: "ready", version: 1 }),
  probeIntakeRuntime: async () => ({ available: true, version: 1 }),
  probeObservationRuntime: async () => ({ mode: "ready", version: 1 }),
  now: () => nowRef.value,
});

test("omitTextbooks:true reuses fresh full option cache with zero queries and respects viewerId/force/expiry", async () => {
  const createRegistrationTrackService = await loadFactory();
  const nowRef = { value: 1_000 };
  const harness = createHarness({
    profiles: [{ id: "p-1", name: "직원1", email: "s1@t.test", role: "staff", login_id: "s1" }],
    classes: [{ id: "c-1", name: "수학A", subject: "수학", grade: "중1", teacher: "김교사", room: "101", textbook_ids: [], status: "수강" }],
    textbooks: [{ id: "t-1", title: "교재1", name: "교재1", publisher: "출판사", subject: "수학", status: "사용" }],
    teacher_catalogs: [{ id: "tc-1", name: "김교사", subjects: ["수학팀"], is_visible: true, sort_order: 1, profile_id: "p-1", account_email: "s1@t.test" }],
    academic_schools: [{ id: "s-1", name: "제주중", category: "중학교", sort_order: 1 }],
  });
  const service = createRegistrationTrackService(harness.client, readyOptions(nowRef));

  const full = await service.loadWorkspaceOptionData({ viewerId: "staff-1" });
  assert.equal(full.textbooks.length, 1);
  assert.equal(harness.queries.length, 5);

  const reused = await service.loadWorkspaceOptionData({ viewerId: "staff-1", omitTextbooks: true });
  assert.equal(reused.textbooks.length, 0);
  assert.equal(reused.classes.length, 1);
  assert.equal(harness.queries.length, 5, "warm full cache must serve omitTextbooks:true without extra queries");

  await service.loadWorkspaceOptionData({ viewerId: "staff-2", omitTextbooks: true });
  assert.equal(harness.queries.length, 9, "different viewerId must stay isolated");

  await service.loadWorkspaceOptionData({ viewerId: "staff-1", omitTextbooks: true, force: true });
  assert.equal(harness.queries.length, 13, "force:true must bypass full cache");

  // Full cache was cleared by force:true, so a new full load re-queries.
  const reloadedFull = await service.loadWorkspaceOptionData({ viewerId: "staff-1" });
  assert.equal(reloadedFull.textbooks.length, 1);
  assert.equal(harness.queries.length, 18);

  // After TTL expires, omitTextbooks:true must not reuse stale full cache.
  nowRef.value += 5 * 60_000;
  await service.loadWorkspaceOptionData({ viewerId: "staff-1", omitTextbooks: true });
  assert.equal(harness.queries.length, 22);
});

test("omitTextbooks:true joins an in-flight full option load for the same viewer", async () => {
  const createRegistrationTrackService = await loadFactory();
  const harness = createHarness({
    profiles: [{ id: "p-1", name: "직원1", email: "s1@t.test", role: "staff", login_id: "s1" }],
    classes: [{ id: "c-1", name: "수학A", subject: "수학", grade: "중1", teacher: "김교사", room: "101", textbook_ids: [], status: "수강" }],
    textbooks: [{ id: "t-1", title: "교재1", name: "교재1", publisher: "출판사", subject: "수학", status: "사용" }],
    teacher_catalogs: [{ id: "tc-1", name: "김교사", subjects: ["수학팀"], is_visible: true, sort_order: 1, profile_id: "p-1", account_email: "s1@t.test" }],
    academic_schools: [],
  }, { deferTable: "classes" });
  const service = createRegistrationTrackService(harness.client, readyOptions());

  const fullPromise = service.loadWorkspaceOptionData({ viewerId: "staff-1" });
  const omitPromise = service.loadWorkspaceOptionData({ viewerId: "staff-1", omitTextbooks: true });
  harness.releaseDeferred();
  const [full, omit] = await Promise.all([fullPromise, omitPromise]);

  assert.equal(harness.queries.length, 5, "in-flight full catalog should be shared with omitTextbooks:true");
  assert.equal(full.textbooks.length, 1);
  assert.equal(omit.textbooks.length, 0);
  assert.equal(omit.classes.length, 1);
});

test("teacher_catalogs option query pushes is_visible=eq true filter server-side", async () => {
  const createRegistrationTrackService = await loadFactory();
  const harness = createHarness({
    profiles: [],
    classes: [],
    textbooks: [],
    teacher_catalogs: [
      { id: "tc-1", name: "숨김교사", subjects: ["수학팀"], is_visible: false, sort_order: 1, profile_id: "p-1", account_email: "h@t.test" },
      { id: "tc-2", name: "노출교사", subjects: ["수학팀"], is_visible: true, sort_order: 2, profile_id: "p-2", account_email: "v@t.test" },
    ],
    academic_schools: [],
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());
  const result = await service.loadWorkspaceOptionData({ viewerId: "staff-1" });
  const teacherQuery = harness.queries.find((q) => q.table === "teacher_catalogs");
  assert.ok(teacherQuery);
  assert.deepEqual(Array.from(teacherQuery.filters[0]), ["eq", "is_visible", true]);
  assert.deepEqual(Array.from(result.teachers, (t) => t.label), ["노출교사"]);
});
