import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import vm from "node:vm";
import { act } from "react";
import { setup as setupWorkspace, button, tab, row, id, facets, modules, stamp } from "./helpers/makeup-numbered-harness.mjs";

import ts from "typescript";

import {
  getAllowedApproverNames,
  getMakeupRequestEffectiveYear,
  hasCancelPart,
  hasMakeupPart,
  isMakeupApproverAllowed,
  normalizeMakeupSlots,
  resolveMakeupApprovalGroup,
} from "../src/features/makeup-requests/makeup-request-model.js";

function readOptionalSource(path) {
  return existsSync(path) ? readFileSync(path, "utf8") : "";
}

// Mount the same v2 read contract used by the live makeup workspace.
const setup = (t, options = {}) => setupWorkspace(t, { ...options, numberedVersion: 2 });

const navigationSource = readFileSync("src/lib/navigation.ts", "utf8");
const authGuardSource = readFileSync("src/components/auth/auth-guard.tsx", "utf8");
const headerSource = readFileSync("src/components/site-header.tsx", "utf8");
const rootLayoutSource = readFileSync("src/app/layout.tsx", "utf8");
const packageSource = readFileSync("package.json", "utf8");
const migrationSource = readFileSync("supabase/migrations/20260706102047_makeup_requests.sql", "utf8");
const workspaceSource = readFileSync("src/features/makeup-requests/makeup-request-workspace.tsx", "utf8");
const dateTimePickerSource = readFileSync("src/components/ui/date-time-picker.tsx", "utf8");
const serviceSource = readFileSync("src/features/makeup-requests/makeup-request-service.ts", "utf8");
const modelSource = readFileSync("src/features/makeup-requests/makeup-request-model.js", "utf8");
const apiRouteSource = readFileSync("src/app/api/google-chat/route.ts", "utf8");
const slotsMigrationSource = readFileSync("supabase/migrations/20260706105512_makeup_request_slots.sql", "utf8");
const notificationMigrationSource = readFileSync("supabase/migrations/20260706123000_makeup_notification_controls.sql", "utf8");
const pushMigrationSource = readOptionalSource("supabase/migrations/20260707143000_dashboard_push_subscriptions.sql");
const flowTypesMigrationSource = readOptionalSource("supabase/migrations/20260707152220_makeup_request_flow_types.sql");
const notificationMakeupAdapterMigrationSource = readOptionalSource("supabase/migrations/20260716192000_notification_makeup_adapter.sql");
const notificationMakeupLegacyRouteSource = readOptionalSource("src/app/api/notifications/legacy/makeup/route.ts");
const makeupApprovalRouteSource = readOptionalSource("src/app/api/makeup-requests/approve/route.ts");
const refundFlowMigrationSource = readOptionalSource("supabase/migrations/20260708025405_makeup_request_refund_flow.sql");
const manifestSource = readOptionalSource("public/manifest.webmanifest");
const serviceWorkerSource = readOptionalSource("public/sw.js");
const pushClientSource = readOptionalSource("src/lib/dashboard-push-client.ts");
const pushSubscriptionsRouteSource = readOptionalSource("src/app/api/push-subscriptions/route.ts");
const webPushRouteSource = readOptionalSource("src/app/api/web-push/route.ts");
const inFlightRequestModule = await import("../src/lib/in-flight-request.js").catch(() => ({}));
const makeupRequestLoadingModule = await import("../src/features/makeup-requests/makeup-request-loading.ts").catch(() => ({}));
const allMigrationSource = readdirSync("supabase/migrations")
  .filter((name) => name.endsWith(".sql"))
  .map((name) => readFileSync(`supabase/migrations/${name}`, "utf8"))
  .join("\n");

function sourceBetween(source, start, end) {
  const startIndex = source.indexOf(start);
  assert.notEqual(startIndex, -1, `missing source marker: ${start}`);
  const endIndex = source.indexOf(end, startIndex + start.length);
  assert.notEqual(endIndex, -1, `missing source marker: ${end}`);
  return source.slice(startIndex, endIndex);
}

function transpileAndLoad(source, exports, mocks = {}) {
  const compiled = ts.transpileModule(
    `${source}\nmodule.exports = { ${exports.join(", ")} }`,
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
    ...mocks,
  });
  return sandboxModule.exports;
}

function loadWorkspaceApproverHelpers() {
  const source = sourceBetween(
    workspaceSource,
    "function getMakeupApproverEffectiveYear",
    "function getMakeupActionErrorMessage",
  );
  return transpileAndLoad(
    source,
    ["getMakeupApproverEffectiveYear", "resolveMakeupSubmissionApproverCatalogId"],
    { getAllowedApproverNames, getMakeupRequestEffectiveYear },
  );
}

function loadMakeupActionErrorMessage() {
  const source = sourceBetween(
    workspaceSource,
    "function getMakeupActionErrorMessage",
    "function RequiredFormLabel",
  );
  return transpileAndLoad(source, ["getMakeupActionErrorMessage"]);
}



function loadMakeupFilterHelpers() {
  const source = sourceBetween(
    workspaceSource,
    "function normalizeMakeupTeacherSubjects",
    "function getSlotRoomAvailability",
  );
  return transpileAndLoad(
    source,
    ["matchesMakeupTeacherSubject"],
  );
}

function loadMakeupPayloadValidation() {
  const managerRoleSource = sourceBetween(
    serviceSource,
    "function isMakeupManagerRole",
    "function getLatestMakeupRequestEvent",
  );
  const payloadSource = sourceBetween(
    serviceSource,
    "function buildCreatePayload",
    "export async function createMakeupRequest",
  );
  return transpileAndLoad(
    `${managerRoleSource}\n${payloadSource}`,
    ["buildCreatePayload", "isMakeupManagerRole"],
    {
      getMakeupRequestEffectiveYear,
      hasCancelPart,
      hasMakeupPart,
      isMakeupApproverAllowed,
      normalizeMakeupSlots,
      resolveMakeupApprovalGroup,
      resolveTeacherForClass: (classItem, teachers) => teachers.find((teacher) => teacher.id === classItem.teacherCatalogId),
      text: (value) => String(value ?? "").trim(),
    },
  );
}

function loadMakeupTableReaders(supabase) {
  const source = sourceBetween(
    serviceSource,
    "async function readTable",
    "function findTeacherByName",
  );
  return transpileAndLoad(
    source,
    [
      "readTable",
      "loadMakeupClassSchedulePlan: typeof loadMakeupClassSchedulePlan === 'function' ? loadMakeupClassSchedulePlan : undefined",
    ],
    {
      AbortSignal,
      MAKEUP_TABLE_TIMEOUT_MS: 12_000,
      isMissingRelationError: () => false,
      isPermissionError: () => false,
      parseObject: (value) => value && typeof value === "object" && !Array.isArray(value) ? value : {},
      supabase,
    },
  );
}

function loadMakeupWorkspaceDataLoader(supabase) {
  const projectionSource = sourceBetween(
    serviceSource,
    "const MAKEUP_CLASS_LIST_SELECT",
    "export const MAKEUP_NOTIFICATION_TRIGGER_LABELS",
  );
  const readerSource = sourceBetween(
    serviceSource,
    "async function readTable",
    "function findTeacherByName",
  );
  const loaderSource = sourceBetween(
    serviceSource,
    "export async function loadMakeupRequestWorkspaceData",
    "function buildCreatePayload",
  );
  return transpileAndLoad(
    `${projectionSource}\n${readerSource}\n${loaderSource}`,
    ["loadMakeupRequestWorkspaceData"],
    {
      AbortSignal,
      EMPTY_WORKSPACE_DATA: {
        schemaReady: true,
        requests: [],
        profiles: [],
        teachers: [],
        classes: [],
        classrooms: [],
        academicEvents: [],
      },
      MAKEUP_TABLE_TIMEOUT_MS: 12_000,
      getMakeupWorkspaceLoadErrorMessage: () => "load error",
      isMissingRelationError: () => false,
      isPermissionError: () => false,
      mapClass: (row) => row,
      mapEvent: (row) => row,
      mapProfile: (row) => row,
      mapRequest: (row) => row,
      mapTeacher: (row) => row,
      parseObject: (value) => value && typeof value === "object" && !Array.isArray(value) ? value : {},
      supabase,
      text: (value) => String(value ?? "").trim(),
    },
  );
}

function loadMakeupClassSchedulePlanRuntime() {
  const readinessIndex = workspaceSource.indexOf("function isMakeupClassSchedulePlanReady");
  const cacheIndex = workspaceSource.indexOf("function createMakeupClassSchedulePlanLoadCache");
  const startIndex = readinessIndex === -1 ? cacheIndex : readinessIndex;
  if (startIndex === -1) return undefined;
  const endIndex = workspaceSource.indexOf("export function MakeupRequestWorkspace", startIndex);
  assert.notEqual(endIndex, -1, "missing makeup workspace component marker");
  return transpileAndLoad(
    workspaceSource.slice(startIndex, endIndex),
    [
      "createMakeupClassSchedulePlanLoadCache",
      "consumeMakeupClassSchedulePlanLoad: typeof consumeMakeupClassSchedulePlanLoad === 'function' ? consumeMakeupClassSchedulePlanLoad : undefined",
    ],
  );
}

function loadMakeupClassSchedulePlanLoadCache() {
  return loadMakeupClassSchedulePlanRuntime()?.createMakeupClassSchedulePlanLoadCache;
}

function loadMakeupClassMapper() {
  const source = sourceBetween(
    serviceSource,
    "function parseTextbookIds",
    "function mapRequest",
  );
  return transpileAndLoad(
    source,
    ["mapClass"],
    {
      parseObject: (value) => value && typeof value === "object" && !Array.isArray(value) ? value : {},
      text: (value) => String(value ?? "").trim(),
    },
  ).mapClass;
}

function loadMakeupClassSchedulePlanReadiness() {
  const startIndex = workspaceSource.indexOf("function isMakeupClassSchedulePlanReady");
  if (startIndex === -1) return undefined;
  const endIndex = workspaceSource.indexOf("function createMakeupClassSchedulePlanLoadCache", startIndex);
  assert.notEqual(endIndex, -1, "missing makeup schedule plan cache marker");
  return transpileAndLoad(
    workspaceSource.slice(startIndex, endIndex),
    ["isMakeupClassSchedulePlanReady"],
  ).isMakeupClassSchedulePlanReady;
}

function loadMakeupClassSchedulePlanErrorClearer() {
  const source = sourceBetween(
    workspaceSource,
    "const MAKEUP_CLASS_SCHEDULE_PLAN_LOAD_ERROR",
    "function sortSubjectOptions",
  );
  return transpileAndLoad(
    source,
    ["clearMakeupClassSchedulePlanLoadError: typeof clearMakeupClassSchedulePlanLoadError === 'function' ? clearMakeupClassSchedulePlanLoadError : undefined"],
  ).clearMakeupClassSchedulePlanLoadError;
}

function createCompleteMakeupQueryBuilder(calls, response = { data: [], error: null }) {
  return {
    select(...args) {
      calls.push({ method: "select", args });
      return this;
    },
    order(...args) {
      calls.push({ method: "order", args });
      return this;
    },
    limit(...args) {
      calls.push({ method: "limit", args });
      return this;
    },
    eq(...args) {
      calls.push({ method: "eq", args });
      return this;
    },
    maybeSingle(...args) {
      calls.push({ method: "maybeSingle", args });
      return this;
    },
    abortSignal(...args) {
      calls.push({ method: "abortSignal", args });
      return this;
    },
    retry(...args) {
      calls.push({ method: "retry", args });
      return Promise.resolve(response);
    },
  };
}

test("휴보강 초기 조회의 timeout과 네트워크 오류를 재시도 가능한 안내로 정규화한다", () => {
  assert.equal(typeof makeupRequestLoadingModule.getMakeupWorkspaceLoadErrorMessage, "function");

  const abortError = new Error("The operation was aborted");
  abortError.name = "AbortError";
  const expected = "서버 응답이 지연되었습니다. 잠시 후 다시 시도해 주세요.";

  assert.equal(makeupRequestLoadingModule.getMakeupWorkspaceLoadErrorMessage(abortError), expected);
  assert.equal(makeupRequestLoadingModule.getMakeupWorkspaceLoadErrorMessage(new TypeError("Failed to fetch")), expected);
  assert.equal(
    makeupRequestLoadingModule.getMakeupWorkspaceLoadErrorMessage({ name: "AbortError", message: "signal timed out" }),
    expected,
  );
  assert.equal(makeupRequestLoadingModule.getMakeupWorkspaceLoadErrorMessage({ message: "Failed to fetch" }), expected);
  assert.equal(
    makeupRequestLoadingModule.getMakeupWorkspaceLoadErrorMessage({
      code: "57014",
      message: "canceling statement due to statement timeout",
    }),
    expected,
  );
  assert.equal(
    makeupRequestLoadingModule.getMakeupWorkspaceLoadErrorMessage({ code: "57014", message: "query canceled" }),
    expected,
  );
  assert.equal(
    makeupRequestLoadingModule.getMakeupWorkspaceLoadErrorMessage({ details: "upstream request timed out" }),
    expected,
  );
  assert.equal(
    makeupRequestLoadingModule.getMakeupWorkspaceLoadErrorMessage({ hint: "network request failed" }),
    expected,
  );
  assert.equal(
    makeupRequestLoadingModule.getMakeupWorkspaceLoadErrorMessage({
      code: "42501",
      message: "permission denied for table makeup_requests",
    }),
    "permission denied for table makeup_requests",
  );
});

test("휴보강 초기 테이블 조회는 모든 PostgREST 경로에 취소 신호를 연결하고 자동 재시도를 끈다", async () => {
  const tableCalls = [];
  const supabase = {
    from() {
      return createCompleteMakeupQueryBuilder(tableCalls);
    },
  };
  const { readTable } = loadMakeupTableReaders(supabase);

  await readTable("profiles", "id", true);

  const abortCall = tableCalls.find((call) => call.method === "abortSignal");
  assert.ok(abortCall, "the PostgREST builder must receive an abort signal");
  assert.equal(abortCall.args.length, 1);
  assert.equal(typeof abortCall.args[0]?.addEventListener, "function");
  assert.deepEqual(tableCalls.at(-1), { method: "retry", args: [false] });
});

test("휴보강 초기 목록은 일정 원본과 요청 스냅샷을 제외한 projection만 조회한다", async () => {
  const calls = [];
  const supabase = {
    from(table) {
      const tableCalls = [];
      calls.push({ table, calls: tableCalls });
      return createCompleteMakeupQueryBuilder(tableCalls);
    },
  };
  const { loadMakeupRequestWorkspaceData } = loadMakeupWorkspaceDataLoader(supabase);

  const workspaceData = await loadMakeupRequestWorkspaceData();

  const classSelect = calls.find((entry) => entry.table === "classes")?.calls.find((call) => call.method === "select");
  const requestSelect = calls.find((entry) => entry.table === "makeup_requests")?.calls.find((call) => call.method === "select");
  assert.deepEqual(classSelect?.args, [
    "id,name,subject,grade,teacher,room,schedule,schedule_storage_mode,textbook_ids,status,start_date,end_date",
  ]);
  assert.deepEqual(requestSelect?.args, [
    "id,status,subject,approval_group,requester_id,teacher_catalog_id,teacher_profile_id,class_id,class_name,request_kind,reason,cancel_date,makeup_start_at,makeup_end_at,makeup_classroom,makeup_slots,approver_teacher_catalog_id,approver_profile_id,returned_reason,rejected_reason,final_note,approved_by,approved_at,completed_by,completed_at,canceled_by,canceled_at,cancel_academic_event_id,makeup_academic_event_id,makeup_academic_event_ids,created_at,updated_at",
  ]);
  assert.equal(calls.some((entry) => entry.table === "makeup_notification_settings"), false);
  assert.equal(calls.some((entry) => entry.table === "makeup_notification_deliveries"), false);
  assert.equal(Object.hasOwn(workspaceData, "notificationSettings"), false);
  assert.equal(Object.hasOwn(workspaceData, "notificationDeliveries"), false);
});

test("legacy 휴보강 수업 일정은 한 행만 12초 경계에서 자동 재시도 없이 조회한다", async () => {
  const calls = [];
  let table = "";
  const schedulePlan = { sessions: [{ date: "2026-08-10", sessionNumber: 3 }] };
  const supabase = {
    from(value) {
      table = value;
      return createCompleteMakeupQueryBuilder(calls, {
        data: { id: "class-legacy", schedule_plan: schedulePlan },
        error: null,
      });
    },
  };
  const { loadMakeupClassSchedulePlan } = loadMakeupTableReaders(supabase);

  assert.equal(typeof loadMakeupClassSchedulePlan, "function");
  assert.deepEqual(
    JSON.parse(JSON.stringify(await loadMakeupClassSchedulePlan("class-legacy"))),
    schedulePlan,
  );
  assert.equal(table, "classes");
  assert.deepEqual(calls.find((call) => call.method === "select")?.args, ["id,schedule_plan"]);
  assert.deepEqual(calls.find((call) => call.method === "eq")?.args, ["id", "class-legacy"]);
  assert.deepEqual(calls.find((call) => call.method === "maybeSingle")?.args, []);
  const abortCall = calls.find((call) => call.method === "abortSignal");
  assert.equal(typeof abortCall?.args[0]?.addEventListener, "function");
  assert.deepEqual(calls.at(-1), { method: "retry", args: [false] });
});

test("선택 수업 일정 cache는 normalized를 건너뛰고 legacy 조회를 dedupe하며 refresh에서 초기화한다", async () => {
  const createLoadCache = loadMakeupClassSchedulePlanLoadCache();
  assert.equal(typeof createLoadCache, "function");

  const calls = [];
  const pendingResolvers = [];
  const cache = createLoadCache((classId) => {
    calls.push(classId);
    return new Promise((resolve) => pendingResolvers.push(resolve));
  });
  const normalizedClass = { id: "class-normalized", scheduleStorageMode: "normalized", schedulePlan: {} };
  const legacyClass = { id: "class-legacy", scheduleStorageMode: "legacy", schedulePlan: {} };

  assert.equal(cache.load(normalizedClass), null);
  assert.deepEqual(calls, []);

  const firstLoad = cache.load(legacyClass);
  const duplicateLoad = cache.load(legacyClass);
  assert.strictEqual(duplicateLoad, firstLoad);
  assert.deepEqual(calls, ["class-legacy"]);
  pendingResolvers.shift()({ sessions: [{ date: "2026-08-10" }] });
  assert.deepEqual(
    JSON.parse(JSON.stringify(await firstLoad)),
    { classId: "class-legacy", schedulePlan: { sessions: [{ date: "2026-08-10" }] } },
  );
  assert.equal(cache.load(legacyClass), null);

  const staleLoad = cache.load({ id: "class-shadow", scheduleStorageMode: "shadow", schedulePlan: {} });
  cache.reset();
  pendingResolvers.shift()({ session_list: [{ session_date: "2026-08-11" }] });
  assert.equal(await staleLoad, null);
  const refreshedLoad = cache.load(legacyClass);
  assert.deepEqual(calls, ["class-legacy", "class-shadow", "class-legacy"]);
  pendingResolvers.shift()({ sessions: [] });
  await refreshedLoad;
});

test("선택 수업 일정 cache는 실패도 refresh 전까지 settled로 유지한다", async () => {
  const createLoadCache = loadMakeupClassSchedulePlanLoadCache();
  assert.equal(typeof createLoadCache, "function");

  let attempts = 0;
  const cache = createLoadCache(async () => {
    attempts += 1;
    throw new Error("schedule plan unavailable");
  });
  const legacyClass = { id: "class-legacy", scheduleStorageMode: "legacy", schedulePlan: {} };

  await assert.rejects(cache.load(legacyClass), /schedule plan unavailable/);
  await Promise.resolve();
  assert.equal(attempts, 1);
  assert.equal(cache.hasFailed("class-legacy"), true);
  assert.equal(cache.load(legacyClass), null);
  assert.equal(attempts, 1);

  cache.reset();
  assert.equal(cache.hasFailed("class-legacy"), false);
  await assert.rejects(cache.load(legacyClass), /schedule plan unavailable/);
  assert.equal(attempts, 2);
});

test("선택 수업 일정 cache는 refresh 이전 요청의 늦은 실패를 무시한다", async () => {
  const createLoadCache = loadMakeupClassSchedulePlanLoadCache();
  assert.equal(typeof createLoadCache, "function");

  let rejectLoad;
  const cache = createLoadCache(() => new Promise((resolve, reject) => {
    rejectLoad = reject;
  }));
  const staleLoad = cache.load({ id: "class-legacy", scheduleStorageMode: "legacy", schedulePlan: {} });

  cache.reset();
  rejectLoad(new Error("stale schedule plan failure"));
  assert.equal(await staleLoad, null);
});

test("선택 수업 일정 consumer는 내부 성공 뒤 refresh된 이전 generation 결과를 병합하지 않는다", async () => {
  const { createMakeupClassSchedulePlanLoadCache, consumeMakeupClassSchedulePlanLoad } = loadMakeupClassSchedulePlanRuntime();
  assert.equal(typeof consumeMakeupClassSchedulePlanLoad, "function");
  const schedulePlanEffectSource = sourceBetween(
    workspaceSource,
    "useEffect(() => {\n    const schedulePlanLoadCache",
    "useEffect(() => {\n    const requestedRequestId",
  );
  assert.match(schedulePlanEffectSource, /const loadGeneration = schedulePlanLoadCache\.captureGeneration\(\)/);
  assert.match(schedulePlanEffectSource, /consumeMakeupClassSchedulePlanLoad\(schedulePlanRequest/);
  assert.match(schedulePlanEffectSource, /schedulePlanLoadCache\.isCurrentGeneration\(loadGeneration\)/);

  let resolveLoad;
  const cache = createMakeupClassSchedulePlanLoadCache(() => new Promise((resolve) => {
    resolveLoad = resolve;
  }));
  assert.equal(typeof cache.captureGeneration, "function");
  assert.equal(typeof cache.isCurrentGeneration, "function");

  const loadGeneration = cache.captureGeneration();
  const legacyClass = { id: "class-legacy", scheduleStorageMode: "legacy", schedulePlan: {} };
  const request = cache.load(legacyClass);
  const mergedPlans = [];
  const shownErrors = [];
  let settledBeforeReset = false;
  const consumption = consumeMakeupClassSchedulePlanLoad(request, {
    isCurrentGeneration: () => cache.isCurrentGeneration(loadGeneration),
    onSuccess: (result) => mergedPlans.push(result),
    onFailure: () => shownErrors.push("error"),
  });

  resolveLoad({ sessions: [{ date: "2026-08-10" }] });
  queueMicrotask(() => queueMicrotask(() => queueMicrotask(() => {
    settledBeforeReset = cache.load(legacyClass) === null;
    cache.reset();
  })));
  await consumption;

  assert.equal(settledBeforeReset, true);
  assert.equal(cache.isCurrentGeneration(loadGeneration), false);
  assert.deepEqual(mergedPlans, []);
  assert.deepEqual(shownErrors, []);
});

test("선택 수업 일정 consumer는 내부 실패 뒤 refresh된 이전 generation 오류를 표시하지 않는다", async () => {
  const { createMakeupClassSchedulePlanLoadCache, consumeMakeupClassSchedulePlanLoad } = loadMakeupClassSchedulePlanRuntime();
  assert.equal(typeof consumeMakeupClassSchedulePlanLoad, "function");

  let rejectLoad;
  const cache = createMakeupClassSchedulePlanLoadCache(() => new Promise((resolve, reject) => {
    rejectLoad = reject;
  }));
  const loadGeneration = cache.captureGeneration();
  const legacyClass = { id: "class-legacy", scheduleStorageMode: "legacy", schedulePlan: {} };
  const request = cache.load(legacyClass);
  const mergedPlans = [];
  const shownErrors = [];
  let failedBeforeReset = false;
  const consumption = consumeMakeupClassSchedulePlanLoad(request, {
    isCurrentGeneration: () => cache.isCurrentGeneration(loadGeneration),
    onSuccess: (result) => mergedPlans.push(result),
    onFailure: () => shownErrors.push("error"),
  });

  rejectLoad(new Error("stale schedule plan failure"));
  queueMicrotask(() => queueMicrotask(() => queueMicrotask(() => {
    failedBeforeReset = cache.hasFailed(legacyClass.id);
    cache.reset();
  })));
  await consumption;

  assert.equal(failedBeforeReset, true);
  assert.equal(cache.isCurrentGeneration(loadGeneration), false);
  assert.deepEqual(mergedPlans, []);
  assert.deepEqual(shownErrors, []);
});

test("휴보강 수업 일정 ready 상태는 normalized와 실제 lazy 완료를 구분한다", () => {
  const mapClass = loadMakeupClassMapper();
  const isSchedulePlanReady = loadMakeupClassSchedulePlanReadiness();
  assert.equal(typeof isSchedulePlanReady, "function");

  const legacyPending = mapClass({ id: "legacy", schedule_storage_mode: "legacy" });
  const shadowPending = mapClass({ id: "shadow", schedule_storage_mode: "shadow" });
  const normalized = mapClass({ id: "normalized", schedule_storage_mode: "normalized" });
  const legacyLoadedEmpty = mapClass({ id: "legacy-empty", schedule_storage_mode: "legacy", schedule_plan: {} });

  assert.equal(legacyPending.schedulePlanLoaded, false);
  assert.equal(shadowPending.schedulePlanLoaded, false);
  assert.equal(normalized.schedulePlanLoaded, true);
  assert.equal(legacyLoadedEmpty.schedulePlanLoaded, true);
  assert.equal(isSchedulePlanReady(legacyPending), false);
  assert.equal(isSchedulePlanReady(shadowPending), false);
  assert.equal(isSchedulePlanReady(normalized), true);
  assert.equal(isSchedulePlanReady(legacyLoadedEmpty), true);
});

test("legacy 휴강일은 lazy plan ready 전 선택과 제출을 막고 stale 실패를 다른 수업에 표시하지 않는다", () => {
  const classChangeSource = sourceBetween(
    workspaceSource,
    "const handleClassChange = useCallback",
    "const patchMakeupSlot = useCallback",
  );
  const schedulePlanEffectSource = sourceBetween(
    workspaceSource,
    "useEffect(() => {\n    const schedulePlanLoadCache",
    "useEffect(() => {\n    const requestedRequestId",
  );

  assert.match(workspaceSource, /const selectedClassSchedulePlanReady = isMakeupClassSchedulePlanReady\(selectedClass\)/);
  assert.match(workspaceSource, /\(!requestHasCancelDate \|\| selectedClassSchedulePlanReady\)/);
  assert.match(workspaceSource, /disabled=\{!selectedClass \|\| !selectedClassSchedulePlanReady\}/);
  assert.match(classChangeSource, /const schedulePlanReady = isMakeupClassSchedulePlanReady\(classItem\)/);
  assert.match(classChangeSource, /cancelDate: !schedulePlanReady \? "" :/);
  assert.match(schedulePlanEffectSource, /schedulePlanLoaded: true/);
  assert.match(schedulePlanEffectSource, /schedulePlanLoadCache\.hasFailed\(selectedClass\.id\)/);
  assert.match(schedulePlanEffectSource, /selectedClassIdRef\.current !== selectedClass\.id/);
  assert.ok(
    schedulePlanEffectSource.indexOf("selectedClassIdRef.current !== selectedClass.id")
      < schedulePlanEffectSource.lastIndexOf("setError(MAKEUP_CLASS_SCHEDULE_PLAN_LOAD_ERROR)"),
    "a stale class failure must be rejected before showing the retry alert",
  );
});

test("보완 상신과 보강 일정 입력의 직접 수업 선택은 이전 일정 조회 오류만 지운다", () => {
  const clearSchedulePlanLoadError = loadMakeupClassSchedulePlanErrorClearer();
  assert.equal(typeof clearSchedulePlanLoadError, "function");
  assert.equal(clearSchedulePlanLoadError("수업 일정을 불러오지 못했습니다. 다시 불러오기를 눌러 재시도해 주세요."), "");
  assert.equal(clearSchedulePlanLoadError("휴보강 신청서 저장에 실패했습니다."), "휴보강 신청서 저장에 실패했습니다.");

  const revisionSource = sourceBetween(
    workspaceSource,
    "const handleEditForRevision = useCallback",
    "const handleSchedulePendingMakeup = useCallback",
  );
  const schedulePendingSource = sourceBetween(
    workspaceSource,
    "const handleSchedulePendingMakeup = useCallback",
    "return (",
  );
  assert.match(revisionSource, /setError\(clearMakeupClassSchedulePlanLoadError\)/);
  assert.match(schedulePendingSource, /setError\(clearMakeupClassSchedulePlanLoadError\)/);
});

test("휴보강 오류 알림은 기존 refresh 경로를 실행하는 다시 불러오기 버튼을 제공한다", () => {
  const errorAlertSource = sourceBetween(
    workspaceSource,
    "{error ?",
    '<div className="grid min-w-0 gap-4">',
  );

  assert.match(
    errorAlertSource,
    /<Button[\s\S]*variant="outline"[\s\S]*size="sm"[\s\S]*onClick=\{\(\) => void refresh\(\)\}[\s\S]*disabled=\{loading\}[\s\S]*>[\s\S]*다시 불러오기[\s\S]*<\/Button>/,
  );
});

test("휴보강 상신 DB 검증 실패는 원시 코드 대신 운영자 안내로 표시한다", () => {
  const { getMakeupActionErrorMessage } = loadMakeupActionErrorMessage();

  assert.equal(
    getMakeupActionErrorMessage(
      { message: "makeup_request_input_invalid", code: "22023" },
      "휴보강 신청서 저장에 실패했습니다.",
    ),
    "휴보강 신청 정보를 저장할 수 없습니다. 수업·담당 선생님·결재자 연결을 확인해 주세요.",
  );
});

test("휴보강 선택 필터는 전체 범위 과목 facets를 표시하고 폼의 과목 미지정 선생님은 제외한다", async (t) => {
  const { matchesMakeupTeacherSubject } = loadMakeupFilterHelpers();
  const p = await setup(t, {search:'?view=approvalPending'});
  await act(async()=>p.finish(p.numbered()[0],1,{rows:[row(1,{subject:'수학'})],subjectOptions:facets.subjectOptions}));
  await act(async()=>document.querySelector('[aria-label="과목 필터"]').click());
  assert.match(document.body.textContent,/영어 112/);
  assert.equal(matchesMakeupTeacherSubject({subjects:'영어, 과학'},'영어'),true);
  assert.equal(matchesMakeupTeacherSubject({subjects:''},'과학'),false);
});

test("신규 휴보강 상신은 서버가 허용하지 않는 반려·보완 필드를 전송하지 않는다", () => {
  const createSource = sourceBetween(
    serviceSource,
    "export async function createMakeupRequest",
    "async function loadSingleMakeupRequest",
  );

  assert.match(createSource, /delete createInput\.returned_reason/);
  assert.match(createSource, /delete createInput\.rejected_reason/);
});

test("makeup request route remains exposed to full roles but not the assistant shell", () => {
  const assistantAllowedPathsSource = authGuardSource.slice(
    authGuardSource.indexOf("const ASSISTANT_ALLOWED_ADMIN_PATHS"),
    authGuardSource.indexOf("function normalizeAdminPath"),
  );

  assert.match(navigationSource, /title: "휴보강"/);
  assert.doesNotMatch(navigationSource, /title: "휴보강 신청서"/);
  assert.match(navigationSource, /url: "\/admin\/makeup-requests"/);
  assert.match(navigationSource, /match: "\/admin\/makeup-requests"/);
  assert.doesNotMatch(assistantAllowedPathsSource, /"\/admin\/makeup-requests"/);
});

test("approval requires current subject capability before replay or service effects", () => {
  const postSource=makeupApprovalRouteSource.slice(makeupApprovalRouteSource.indexOf("export async function POST"));
  const authIndex=postSource.indexOf("actorClient.auth.getUser(token)");
  const profileIndex=postSource.indexOf('.from("profiles")');
  const assistantIndex=postSource.indexOf('text(actorProfile.role) === "assistant"');
  const capabilityIndex=postSource.indexOf('actorClient.rpc("get_makeup_director_capability_v1"');
  const replayIndex=postSource.indexOf('attemptMakeupApprovalReplay');
  assert.ok(authIndex>=0 && profileIndex>authIndex && assistantIndex>profileIndex);
  assert.ok(capabilityIndex>assistantIndex && replayIndex>capabilityIndex);
  assert.match(postSource,/if \(canDecide !== true\)/);
  assert.doesNotMatch(postSource,/\["teacher", "assistant"\]\.includes/);
});

test("makeup request migration creates request event and notification tables", () => {
  assert.match(migrationSource, /create table if not exists public\.makeup_requests/);
  assert.match(migrationSource, /approval_group text not null/);
  assert.match(migrationSource, /makeup_slots jsonb not null default '\[\]'::jsonb/);
  assert.match(migrationSource, /status text not null default 'approval_pending'/);
  assert.match(migrationSource, /check \(status in \('approval_pending', 'revision_requested', 'rejected', 'manager_pending', 'completed', 'canceled'\)\)/);
  assert.match(migrationSource, /create table if not exists public\.makeup_request_events/);
  assert.match(migrationSource, /create table if not exists public\.dashboard_notifications/);
  assert.match(migrationSource, /current_dashboard_role\(\) in \('admin', 'staff'\)/);
  assert.match(slotsMigrationSource, /add column if not exists makeup_slots jsonb not null default '\[\]'::jsonb/);
  assert.match(slotsMigrationSource, /add column if not exists makeup_academic_event_ids jsonb not null default '\[\]'::jsonb/);
  assert.match(notificationMigrationSource, /create table if not exists public\.makeup_notification_settings/);
  assert.match(notificationMigrationSource, /create table if not exists public\.makeup_notification_deliveries/);
  assert.match(notificationMigrationSource, /dedupe_key text/);
  assert.match(notificationMigrationSource, /dashboard_notifications_dedupe_key/);
  assert.match(allMigrationSource, /create table if not exists public\.google_chat_webhook_settings/);
  assert.match(allMigrationSource, /channel text primary key/);
  assert.match(allMigrationSource, /webhook_url text not null default ''/);
  assert.match(allMigrationSource, /grant select, insert, update on public\.google_chat_webhook_settings to service_role/);
  assert.doesNotMatch(allMigrationSource, /grant select, insert, update on public\.google_chat_webhook_settings to authenticated/);
});

test("makeup request schema supports cancel-only and makeup-only flow types", () => {
  assert.match(flowTypesMigrationSource, /add column if not exists request_kind text not null default 'cancel_makeup'/);
  assert.match(flowTypesMigrationSource, /check \(request_kind in \('cancel_makeup', 'cancel_only', 'makeup_only'\)\)/);
  assert.match(flowTypesMigrationSource, /drop constraint if exists makeup_requests_status_check/);
  assert.match(flowTypesMigrationSource, /'makeup_pending'/);
  assert.match(flowTypesMigrationSource, /alter column cancel_date drop not null/);
  assert.match(flowTypesMigrationSource, /alter column makeup_start_at drop not null/);
  assert.match(flowTypesMigrationSource, /alter column makeup_end_at drop not null/);
  assert.match(flowTypesMigrationSource, /alter column makeup_classroom drop not null/);
  assert.match(flowTypesMigrationSource, /makeup_requests_kind_idx/);
  assert.match(flowTypesMigrationSource, /delete from public\.academic_events event/);
  assert.match(flowTypesMigrationSource, /\[\[TIPS_MAKEUP\]\]/);
  assert.match(flowTypesMigrationSource, /->> 'kind'\) = 'makeup'/);
  assert.match(flowTypesMigrationSource, /not exists \(\s*select 1\s*from public\.makeup_requests request/);
  assert.match(flowTypesMigrationSource, /->> 'requestId'\)/);
  assert.match(refundFlowMigrationSource, /drop constraint if exists makeup_requests_status_check/);
  assert.match(refundFlowMigrationSource, /'refund_pending'/);
});

test("makeup notification settings schema allows refund request trigger toggles", () => {
  assert.match(serviceSource, /refund_requested: "환불 신청"/);
  assert.match(allMigrationSource, /drop constraint if exists makeup_notification_settings_trigger_kind_check/);
  assert.match(
    allMigrationSource,
    /add constraint makeup_notification_settings_trigger_kind_check\s*check \(trigger_kind in \('submitted', 'approved', 'returned', 'rejected', 'completed', 'canceled', 'refund_requested'\)\)/,
  );
  assert.match(allMigrationSource, /from unnest\(array\['refund_requested'\]::text\[\]\) trigger_kind/);
});

test("makeup workspace includes approver queues form fields and room selection without availability reads", () => {
  assert.match(workspaceSource, /type MakeupRequestView = "mine" \| "approvalPending" \| "makeupPending" \| "refundPending" \| "closed"/);
  assert.match(workspaceSource, /\{ id: "mine", label: "신청" \}/);
  assert.match(workspaceSource, /\{ id: "approvalPending", label: "결재대기" \}/);
  assert.doesNotMatch(workspaceSource, /id: "manager"/);
  assert.doesNotMatch(workspaceSource, /label: "관리팀"/);
  assert.match(workspaceSource, /\{ id: "closed", label: "승인\/반려" \}/);
  assert.doesNotMatch(workspaceSource, /내 신청/);
  assert.doesNotMatch(workspaceSource, /완료\/반려/);
  for (const label of ["과목", "선생님", "수업", "사유", "휴강일", "보강일시", "보강 강의실", "결재자"]) {
    assert.match(workspaceSource, new RegExp(label));
  }
  assert.doesNotMatch(workspaceSource, /보강 시작/);
  assert.match(workspaceSource, /보강 종료시각은 시작시각보다 늦어야 합니다/);
  assert.match(workspaceSource, /selectedSubject/);
  assert.match(workspaceSource, /selectedTeacherKey/);
  assert.match(workspaceSource, /availableClasses/);
  assert.match(workspaceSource, /makeupSlots/);
  assert.match(workspaceSource, /function getInputRequestKind/);
  assert.match(workspaceSource, /requestKind: getInputRequestKind\(input, makeupSlots\)/);
  assert.doesNotMatch(workspaceSource, /MAKEUP_REQUEST_KIND_OPTIONS/);
  assert.doesNotMatch(workspaceSource, /handleRequestKindChange/);
  assert.doesNotMatch(workspaceSource, /신청 구분/);
  assert.doesNotMatch(workspaceSource, /휴강\+보강/);
  assert.doesNotMatch(workspaceSource, /휴강만/);
  assert.doesNotMatch(workspaceSource, /보강만/);
  assert.match(workspaceSource, /보강일시 추가/);
  assert.match(workspaceSource, /DatePickerControl/);
  assert.match(workspaceSource, /TimePickerControl/);
  assert.match(workspaceSource, /const canEditMakeupSlots = Boolean\(selectedClass\)/);
  assert.match(
    workspaceSource,
    /<Button type="button" variant="outline" size="sm" onClick=\{addMakeupSlot\} disabled=\{!canEditMakeupSlots\}>/,
    "makeup slot creation should wait until a class is selected",
  );
  assert.match(workspaceSource, /placeholder=\{canEditMakeupSlots \? "날짜 선택" : "수업을 먼저 선택"\}/);
  assert.match(workspaceSource, /ariaLabel=\{`보강일시 \$\{index \+ 1\} 시작시각`\}[\s\S]*disabled=\{!canEditMakeupSlots\}/);
  assert.match(dateTimePickerSource, /disabled\?: boolean/);
  assert.match(dateTimePickerSource, /onOpenChange=\{\(nextOpen\) => setOpen\(disabled \? false : nextOpen\)\}/);
  assert.match(workspaceSource, /slot\.classroom/);
  assert.match(workspaceSource, /aria-label=\{`보강일시 \$\{index \+ 1\} 강의실`\}/);
  assert.doesNotMatch(workspaceSource, /type="date"/);
  assert.doesNotMatch(workspaceSource, /type="time"/);
  const availability=modules(null)('src/features/makeup-requests/makeup-request-model.js').buildRoomAvailability({classrooms:[{name:'A'}],requests:[],slots:[{startAt:stamp,endAt:'2026-08-31T01:00:00Z',classroom:'A'}],ignoreOrphanedMakeupEvents:true,activeEventRequestIds:[id(999)],academicEvents:[{id:'tagged',start_at:stamp,end_at:'2026-08-31T01:00:00Z',note:'[[TIPS_MAKEUP]] '+JSON.stringify({requestId:id(999),kind:'makeup',classroom:'A'})}]});
  assert.equal(availability[0].available,false);
  assert.doesNotMatch(workspaceSource, /빈 강의실/);
  assert.doesNotMatch(workspaceSource, /<MakeupRequestRoomCollisionDetails\b/);
  assert.doesNotMatch(workspaceSource, /최종 확인/);
  assert.match(workspaceSource, /requestDialogOpen/);
  assert.match(workspaceSource, /휴보강 신청/);
  assert.match(workspaceSource, /<ScrollableDialogContent[\s\S]*?title=\{editingRequestId \? "휴보강 보완 재상신" : "휴보강 신청"\}/);
  assert.doesNotMatch(workspaceSource, /const shouldShowRequestForm = view === "mine"/);
  const headerActionSource = workspaceSource.slice(
    workspaceSource.indexOf('aria-label="휴보강 흐름"'),
    workspaceSource.indexOf("{message ?"),
  );
  assert.doesNotMatch(headerActionSource, /휴보강 알림 설정|<Bell/);
  const createActionSource = sourceBetween(workspaceSource, 'createAction={<><TeacherRequestActions', 'loading={loading}');
  assert.match(createActionSource, /canProcessRequest/);
  assert.doesNotMatch(headerActionSource, />\s*휴보강 신청\s*</, 'create is in the list command row, not a separate tab header');
  assert.match(createActionSource, /<Plus className="size-4"/);
  assert.match(createActionSource, />\s*휴보강 신청\s*</);
  assert.match(workspaceSource, /actions=\{<>\{readFeedback\}\{columnSettingsControl\}\{createAction\}<\/?>\}/, 'read feedback must retain the column and create owners');
  assert.doesNotMatch(headerActionSource, /<Settings className/);
  assert.doesNotMatch(workspaceSource, /새로고침/);
  assert.doesNotMatch(workspaceSource, /RefreshCw/);
  assert.ok(workspaceSource.indexOf('htmlFor="makeup-subject">과목') < workspaceSource.indexOf('htmlFor="makeup-teacher">선생님'));
  assert.ok(workspaceSource.indexOf('htmlFor="makeup-teacher">선생님') < workspaceSource.indexOf('htmlFor="makeup-class">수업'));
  assert.ok(workspaceSource.lastIndexOf("결재자") > workspaceSource.lastIndexOf("보강 강의실"));
  assert.match(workspaceSource, /SelectValue placeholder="강의실 선택"/);
  assert.match(serviceSource, /makeup_classroom: hasMakeup \? firstSlot\.classroom : null/);
  assert.match(makeupApprovalRouteSource, /normalizeMakeupSlots\(requestRow, text\(requestRow\.makeup_classroom\)\)/);
});

test("makeup requests auto-select the year-aware director by catalog ID and revalidate submissions", () => {
  assert.match(workspaceSource, /getMakeupRequestEffectiveYear/);
  assert.match(workspaceSource, /getAllowedApproverNames\(selectedClass, approverEffectiveYear\)/);
  assert.match(workspaceSource, /data\.teachers\.find\(\(teacher\) => allowedNames\.includes\(teacher\.name\)\)/);
  assert.match(workspaceSource, /approverTeacherCatalogId: firstApprover\?\.id \|\| ""/);
  assert.match(serviceSource, /getMakeupRequestEffectiveYear/);
  assert.match(serviceSource, /isMakeupApproverAllowed\(\{/);
  assert.match(serviceSource, /classRecord: classItem/);
  assert.match(serviceSource, /approverName: approver\.name/);
  assert.match(serviceSource, /isManager: allowApproverOverride/);
  assert.match(serviceSource, /effectiveYear/);
  assert.match(serviceSource, /throw new Error\("선택할 수 없는 결재자입니다\."\)/);
});

test("new makeup requests refresh the Seoul year at submission while edits keep their created year", () => {
  assert.doesNotMatch(
    workspaceSource,
    /const approverEffectiveYear = useMemo\([\s\S]{0,180}editingRequest\?\.createdAt/,
    "a new request must not cache its effective year for the lifetime of the mounted workspace",
  );
  assert.match(workspaceSource, /const approverEffectiveYear = getMakeupApproverEffectiveYear\(editingRequest\?\.createdAt\)/);

  const submitSource = sourceBetween(
    workspaceSource,
    "const handleSubmit = useCallback",
    "const runAction = useCallback",
  );
  assert.match(submitSource, /const submissionEffectiveYear = getMakeupApproverEffectiveYear\(editingRequest\?\.createdAt\)/);
  assert.match(submitSource, /resolveMakeupSubmissionApproverCatalogId\(\{/);
  assert.match(submitSource, /patchInput\(\{ approverTeacherCatalogId: submissionApproverTeacherCatalogId \}\)/);
  assert.match(submitSource, /getMakeupActionErrorMessage\(submitError, "휴보강 신청서 저장에 실패했습니다\."\)/);
  assert.match(submitSource, /approverTeacherCatalogId: submissionApproverTeacherCatalogId/);

  const {
    getMakeupApproverEffectiveYear,
    resolveMakeupSubmissionApproverCatalogId,
  } = loadWorkspaceApproverHelpers();
  const beforeRollover = "2026-12-31T14:59:59.999Z";
  const afterRollover = "2026-12-31T15:00:00.000Z";

  assert.equal(getMakeupApproverEffectiveYear("", beforeRollover), 2026);
  assert.equal(getMakeupApproverEffectiveYear("", afterRollover), 2027);
  assert.equal(getMakeupApproverEffectiveYear("2026-07-11T00:00:00.000Z", afterRollover), 2026);

  const classItem = { id: "english-high-2", subject: "영어", grade: "고2" };
  const teachers = [
    { id: "director-2026", name: "정보영" },
    { id: "director-2027", name: "강부희" },
  ];
  assert.equal(resolveMakeupSubmissionApproverCatalogId({
    classItem,
    teachers,
    selectedApproverTeacherCatalogId: "director-2026",
    effectiveYear: 2027,
    isManager: false,
  }), "director-2027");
  assert.equal(resolveMakeupSubmissionApproverCatalogId({
    classItem,
    teachers,
    selectedApproverTeacherCatalogId: "director-2026",
    effectiveYear: 2027,
    isManager: true,
  }), "director-2026");
});

test("makeup service payload validation executes non-manager rejection and manager override behavior", () => {
  const { buildCreatePayload, isMakeupManagerRole } = loadMakeupPayloadValidation();
  const classItem = {
    id: "english-high-2",
    name: "고2 영어",
    subject: "영어",
    grade: "고2",
    teacher: "담당 교사",
    teacherCatalogId: "class-teacher",
  };
  const teachers = [
    { id: "class-teacher", name: "담당 교사", profileId: "class-teacher-profile" },
    { id: "director-2026", name: "정보영", profileId: "director-2026-profile" },
    { id: "director-2027", name: "강부희", profileId: "director-2027-profile" },
  ];
  const data = { classes: [classItem], teachers, profiles: [] };
  const baseInput = {
    requestKind: "cancel_only",
    classId: classItem.id,
    reason: "연도 경계 검증",
    cancelDate: "2027-01-02",
    makeupSlots: [],
    makeupClassroom: "",
    approverTeacherCatalogId: "director-2026",
  };

  assert.equal(isMakeupManagerRole("teacher"), false);
  assert.throws(
    () => buildCreatePayload(baseInput, "teacher-actor", data, {
      effectiveYear: 2027,
      allowApproverOverride: isMakeupManagerRole("teacher"),
    }),
    /선택할 수 없는 결재자입니다/,
  );

  const resolvedPayload = buildCreatePayload({
    ...baseInput,
    approverTeacherCatalogId: "director-2027",
  }, "teacher-actor", data, {
    effectiveYear: 2027,
    allowApproverOverride: isMakeupManagerRole("teacher"),
  });
  assert.equal(resolvedPayload.approver_teacher_catalog_id, "director-2027");

  assert.equal(isMakeupManagerRole("admin"), true);
  const managerPayload = buildCreatePayload(baseInput, "manager-actor", data, {
    effectiveYear: 2027,
    allowApproverOverride: isMakeupManagerRole("admin"),
  });
  assert.equal(managerPayload.approver_teacher_catalog_id, "director-2026");

  const existingRequestPayload = buildCreatePayload(baseInput, "teacher-actor", data, {
    effectiveYear: getMakeupRequestEffectiveYear("2026-07-11T00:00:00.000Z"),
    allowApproverOverride: isMakeupManagerRole("teacher"),
  });
  assert.equal(existingRequestPayload.approver_teacher_catalog_id, "director-2026");
});

test("makeup workspace infers request kind from cancel date and makeup slots", () => {
  assert.match(workspaceSource, /function hasStartedMakeupSlot/);
  assert.match(workspaceSource, /function hasIncompleteStartedMakeupSlot/);
  assert.match(workspaceSource, /function getInputRequestKind/);
  assert.match(workspaceSource, /const makeupSlots = materializeSlots\(input\)/);
  assert.match(workspaceSource, /const requestHasCancel = Boolean\(input\.cancelDate\)/);
  assert.match(workspaceSource, /const requestHasMakeup = makeupSlots\.length > 0/);
  assert.match(workspaceSource, /if \(!requestHasCancel && !requestHasMakeup\)/);
  assert.match(workspaceSource, /hasIncompleteStartedMakeupSlot\(input\)/);
  assert.match(workspaceSource, /requestHasMakeup && makeupSlots\.some\(\(slot\) => !slot\.classroom\)/);
  assert.match(workspaceSource, /makeupSlots.some\(slot => !validMakeupInterval\(slot\)\)/);
  assert.doesNotMatch(workspaceSource, /requestHasCancel && !input\.cancelDate/);
  assert.doesNotMatch(workspaceSource, /!input\.classId \|\| !input\.reason \|\| !input\.cancelDate \|\| !input\.approverTeacherCatalogId/);
});

test("makeup datetime and room controls stay within operational candidates", () => {
  assert.match(dateTimePickerSource, /const TIME_OPTION_START_MINUTES = 9 \* 60/);
  assert.match(dateTimePickerSource, /const TIME_OPTION_END_MINUTES = 23 \* 60 \+ 30/);
  assert.match(dateTimePickerSource, /TIME_OPTION_END_MINUTES - TIME_OPTION_START_MINUTES/);
  assert.doesNotMatch(dateTimePickerSource, /6 \* 60/);
  assert.doesNotMatch(dateTimePickerSource, /오전 06:00/);
  // Makeup uses date-only and time-only controls for a same-day interval.
  const standalone = dateTimePickerSource.slice(0, dateTimePickerSource.indexOf("type DateTimePickerControlProps"));
  assert.match(standalone, /export function TimePickerControl/);
  assert.match(workspaceSource, /<DatePickerControl/);
  assert.match(workspaceSource, /<TimePickerControl/);
  assert.doesNotMatch(workspaceSource, /<DateTimePickerControl/);
  assert.doesNotMatch(standalone, /placeholder="HH:mm"|<Input|>\s*적용\s*</i);
  assert.match(dateTimePickerSource, /onWheelCapture=\{\(event\) => event\.stopPropagation\(\)\}/);
  assert.match(dateTimePickerSource, /onTouchMoveCapture=\{\(event\) => event\.stopPropagation\(\)\}/);
  assert.match(workspaceSource, /getSlotRoomCollisionState\(formSlot, data, request\.id, request\.subject, false, request\)/);
});

test("makeup approval completes makeup-bearing requests and keeps cancel-only requests tracked", () => {
  assert.doesNotMatch(workspaceSource, /finalConfirmRequest/);
  assert.doesNotMatch(workspaceSource, /completeMakeupRequest/);
  assert.match(serviceSource, /approveMakeupRequest/);
  assert.match(serviceSource, /const nextStatus = isRefundApprovalRequest\(request\) \? "refund_pending" : hasMakeupPart\(request\) \? "completed" : "makeup_pending"/);
  assert.match(makeupApprovalRouteSource, /if \(hasMakeupPart\(requestRow\)\)/);
  assert.match(serviceSource, /fetch\("\/api\/makeup-requests\/approve"/);
  assert.match(serviceSource, /expectedStatus: request\.status/);
  assert.match(serviceSource, /mutationRequestId: crypto\.randomUUID\(\)/);
  assert.match(makeupApprovalRouteSource, /p_command: "approve"/);
  assert.match(workspaceSource, /approvalRequest/);
  assert.match(workspaceSource, /approvalNote/);
  assert.match(workspaceSource, /DialogTitle>승인 메모/);
  assert.match(workspaceSource, /htmlFor="makeup-approval-note"/);
  assert.match(workspaceSource, /approveMakeupRequest\(approvalRequest\.id, currentUserId, approvalNote\)/);
  assert.match(serviceSource, /export async function approveMakeupRequest\(requestId: string, actorId: string, note = ""\)/);
  assert.match(makeupApprovalRouteSource, /final_note: note/);
  assert.match(makeupApprovalRouteSource, /cancel_academic_event_id: cancelAcademicEventId/);
  assert.match(makeupApprovalRouteSource, /makeup_academic_event_id: makeupAcademicEventIds\[0\]/);
  assert.doesNotMatch(serviceSource, /recordMakeupRequestEvent/);
  assert.doesNotMatch(serviceSource, /const finalNote = buildAutoCompletionNote\(request\)/);
  assert.doesNotMatch(serviceSource, /final_note: nullable\(finalNote\)/);
  assert.doesNotMatch(serviceSource, /recordMakeupRequestEvent\(requestId, "approved", \{ actorId, beforeValue: request\.status, afterValue: "completed", note: finalNote \}\)/);
  assert.match(workspaceSource, /getMakeupActionErrorMessage\(actionError, "요청 처리에 실패했습니다\."\)/);
  assert.doesNotMatch(workspaceSource, /window\.prompt\("승인 메모"/);
  assert.doesNotMatch(workspaceSource, /window\.prompt\("관리팀 최종 확인 메모"/);
  assert.doesNotMatch(workspaceSource, /window\.prompt/);
  assert.match(workspaceSource, /ScrollableDialogContent[\s\S]*className="sm:max-w-4xl"[\s\S]*closeButtonLabel="저장하지 않고 닫기"[\s\S]*onCloseButtonClick=\{closeRequestDialog\}/);
  assert.match(workspaceSource, />\s*저장하지 않고 닫기\s*<\/Button>/);
  assert.doesNotMatch(workspaceSource, /xl:grid-cols-\[minmax\(360px,420px\)_1fr\]/);
  assert.match(workspaceSource, /md:grid-cols-\[minmax\(150px,1fr\)_minmax\(96px,0\.55fr\)_minmax\(96px,0\.55fr\)_32px\]/);
  assert.doesNotMatch(workspaceSource, /lg:grid-cols-\[minmax\(0,1\.1fr\)_minmax\(110px,0\.65fr\)_minmax\(110px,0\.65fr\)_minmax\(140px,0\.8fr\)_32px\]/);
});

test("makeup request action controls keep approval decisions in one row", () => {
  const actionControlsSource = workspaceSource.slice(
    workspaceSource.indexOf("function MakeupRequestActionControls"),
    workspaceSource.indexOf("function MakeupRequestDetailCard"),
  );

  assert.match(actionControlsSource, /flex-nowrap/);
  assert.match(actionControlsSource, /whitespace-nowrap/);
  assert.doesNotMatch(actionControlsSource, /flex-wrap/);
  assert.match(workspaceSource, /\{ columnKey: "action", label: "액션", width: 250, minWidth: 230, align: "right" \}/);
});

test("makeup request form marks required fields and exposes clear controls", () => {
  assert.match(workspaceSource, /function RequiredFormLabel/);
  assert.match(workspaceSource, /aria-hidden="true">\*<\/span>/);
  assert.match(workspaceSource, /<RequiredFormLabel htmlFor="makeup-subject">과목<\/RequiredFormLabel>/);
  assert.match(workspaceSource, /<RequiredFormLabel htmlFor="makeup-teacher">선생님<\/RequiredFormLabel>/);
  assert.match(workspaceSource, /<RequiredFormLabel htmlFor="makeup-class">수업<\/RequiredFormLabel>/);
  assert.match(workspaceSource, /<RequiredFormLabel htmlFor="makeup-reason">사유<\/RequiredFormLabel>/);
  assert.match(workspaceSource, /<RequiredFormLabel htmlFor="makeup-approver">결재자<\/RequiredFormLabel>/);
  assert.match(workspaceSource, /enabled:border-primary\/60 enabled:bg-primary\/5/);
  assert.match(workspaceSource, /className=\{slot\.classroom \? "w-full pr-14" : "w-full"\}/);
  for (const [id, condition] of [
    ["subject", "!selectedSubject"],
    ["teacher", "Boolean(selectedSubject) && !selectedTeacherKey"],
    ["class", "Boolean(selectedTeacherKey) && !input.classId"],
    ["approver", "Boolean(selectedClass) && !input.approverTeacherCatalogId"],
  ]) assert.ok(workspaceSource.includes(`<SelectTrigger id="makeup-${id}" className={getSequencedSelectTriggerClassName(${condition})}>`));
  assert.match(workspaceSource, /const canSubmitRequest = Boolean\(/);
  assert.match(workspaceSource, /input\.classId &&[\s\S]*input\.reason\.trim\(\) &&[\s\S]*input\.approverTeacherCatalogId/);
  assert.match(workspaceSource, /\(requestHasCancelDate \|\| requestHasMakeupSlots\)/);
  assert.match(workspaceSource, /<Select value=\{input\.approverTeacherCatalogId\} onValueChange=\{\(value\) => patchInput\(\{ approverTeacherCatalogId: value \}\)\} disabled=\{Boolean\(owner\) \|\| !selectedClass\}>/);
  assert.match(workspaceSource, /disabled=\{saving \|\| loading \|\| !canSubmitRequest\}/);
  assert.match(workspaceSource, /function FieldClearButton/);
  assert.match(workspaceSource, /aria-label="휴강일 초기화"/);
  assert.match(workspaceSource, /patchInput\(\{ cancelDate: "", originalLessonSessionId: "" \}\)/);
  assert.match(workspaceSource, /function getMakeupClassScheduleDateOptions/);
  assert.match(workspaceSource, /const selectedClassScheduleDateOptions = useMemo/);
  assert.match(workspaceSource, /linkedDates=\{selectedClassScheduleDateOptions\}/);
  assert.match(workspaceSource, /linkedDatesLabel="수업일정"/);
  assert.match(workspaceSource, /restrictToLinkedDates=\{selectedClassScheduleDateOptions\.length > 0\}/);
  assert.match(dateTimePickerSource, /linkedDates\?: Array<\{ value: string; label\?: string \}>/);
  assert.match(dateTimePickerSource, /disabled=\{strictLinkedDates \|\| restrictToLinkedDates && linkedDateSet\.size > 0 \? \(date\) => !linkedDateSet\.has\(toDateKey\(date\)\) : undefined\}/);
  assert.match(workspaceSource, /aria-label=\{`보강일시 \$\{index \+ 1\} 날짜 초기화`\}/);
  assert.match(workspaceSource, /patchMakeupSlot\(slot\.id \|\| "", \{ date: "" \}\)/);
  assert.match(workspaceSource, /aria-label=\{`보강일시 \$\{index \+ 1\} 시작시각 초기화`\}/);
  assert.match(workspaceSource, /patchMakeupSlot\(slot\.id \|\| "", \{ startTime: "" \}\)/);
  assert.match(workspaceSource, /aria-label=\{`보강일시 \$\{index \+ 1\} 종료시각 초기화`\}/);
  assert.match(workspaceSource, /patchMakeupSlot\(slot\.id \|\| "", \{ endTime: "" \}\)/);
  assert.match(workspaceSource, /aria-label=\{`보강일시 \$\{index \+ 1\} 강의실 초기화`\}/);
  assert.match(workspaceSource, /patchMakeupSlot\(slot\.id \|\| "", \{ classroom: "" \}\)/);
});

test("makeup dialogs provide sr-only descriptions without adding visual helper copy", () => {
  const requestDialogSource = workspaceSource.slice(
    workspaceSource.indexOf('<Dialog open={requestDialogOpen}'),
    workspaceSource.indexOf('<Dialog open={Boolean(detailRequest)}'),
  );
  const detailDialogSource = workspaceSource.slice(
    workspaceSource.indexOf('<Dialog open={Boolean(detailRequest)}'),
    workspaceSource.indexOf('<Dialog open={Boolean(approvalRequest)}'),
  );

  assert.match(requestDialogSource, /description="휴보강 신청 정보를 입력하고 결재자에게 상신합니다\."/);
  const frame = readFileSync(new URL("../src/components/ui/form-dialog.tsx", import.meta.url), "utf8");
  const scrollable = frame.slice(frame.indexOf('function ScrollableDialogContent'), frame.indexOf('type DialogFrameProps'));
  assert.match(scrollable, /<DialogTitle>\{title\}<\/DialogTitle>/);
  assert.match(scrollable, /<DialogDescription className="sr-only">\{description\}<\/DialogDescription>/);
  assert.match(detailDialogSource, /<DialogDescription className="sr-only">[\s\S]*?선택한 휴보강 신청의 결재 상태와 처리 내용을 확인합니다\.[\s\S]*?<\/DialogDescription>/);
  assert.doesNotMatch(requestDialogSource, /<DialogDescription(?! className="sr-only")/);
  assert.doesNotMatch(detailDialogSource, /<DialogDescription(?! className="sr-only")/);
});

test("makeup pending requests can continue to makeup scheduling or refund tracking", () => {
  assert.match(serviceSource, /export async function requestMakeupRefund\(requestId: string, actorId: string, note: string\)/);
  assert.match(serviceSource, /canTransitionMakeupRequest\(request\.status, "approval_pending"/);
  assert.match(serviceSource, /p_command: "refund_requested"/);
  assert.match(serviceSource, /p_patch: \{ note: refundReason \}/);
  assert.match(serviceSource, /function isRefundApprovalRequest\(request: MakeupRequest\)/);
  assert.match(serviceSource, /const nextStatus = isRefundApprovalRequest\(request\) \? "refund_pending" : hasMakeupPart\(request\) \? "completed" : "makeup_pending"/);
  assert.match(serviceSource, /export async function completeMakeupRefund\(requestId: string, actorId: string, note = ""\)/);
  assert.match(serviceSource, /p_command: "refund_completed"/);
  assert.match(workspaceSource, /onSchedulePendingMakeup/);
  assert.match(workspaceSource, /onRequestRefund/);
  assert.match(workspaceSource, /onCompleteRefund/);
  assert.match(workspaceSource, /handleSchedulePendingMakeup/);
  assert.match(workspaceSource, /setView\("approvalPending"\)/);
  assert.match(workspaceSource, /requestKind: "cancel_makeup"/);
  assert.match(workspaceSource, /makeupSlots: \[\{ id: createSlotId\(\), date: "", startTime: "", endTime: "", classroom: "" \}\]/);
  assert.match(workspaceSource, /handleOpenActionNoteRequest\(request, "refund"\)/);
  assert.match(workspaceSource, /DialogTitle>\{actionNoteConfig\.title\}<\/DialogTitle>/);
  assert.match(workspaceSource, /requestMakeupRefund\(actionNoteRequest\.request\.id, currentUserId, actionNote\)/);
  assert.match(workspaceSource, /completeMakeupRefund\(actionNoteRequest\.request\.id, currentUserId, actionNote\)/);
  assert.match(workspaceSource, /보강 신청/);
  assert.match(workspaceSource, /환불 신청/);
  assert.match(workspaceSource, /환불완료/);
  assert.match(modelSource, /refund_pending: "환불대기"/);
});

test("makeup workspace separates request status tabs by workflow state", () => {
  assert.match(workspaceSource, /type MakeupRequestView = "mine" \| "approvalPending" \| "makeupPending" \| "refundPending" \| "closed"/);
  assert.match(workspaceSource, /const MAKEUP_REQUEST_VIEW_TABS: Array<\{ id: MakeupRequestView; label: string \}> = \[/);
  assert.match(workspaceSource, /\{ id: "mine", label: "신청" \}/);
  assert.match(workspaceSource, /\{ id: "approvalPending", label: "결재대기" \}/);
  assert.match(workspaceSource, /\{ id: "makeupPending", label: "보강대기" \}/);
  assert.match(workspaceSource, /\{ id: "refundPending", label: "환불대기" \}/);
  assert.match(workspaceSource, /\{ id: "closed", label: "승인\/반려" \}/);
  assert.match(workspaceSource, /request\.status === "approval_pending"/);
  assert.match(workspaceSource, /request\.status === "makeup_pending"/);
  assert.match(workspaceSource, /request\.status === "refund_pending"/);
  assert.doesNotMatch(workspaceSource, /const MAKEUP_REQUEST_ACTIVE_STATUSES = \["approval_pending", "revision_requested", "makeup_pending", "refund_pending"\]/);
  assert.doesNotMatch(workspaceSource, /\{ id: "approvals", label: "결재함" \}/);
});

for (const [view,status] of [['approvalPending','approval_pending'],['makeupPending','makeup_pending']]) {
  test('관리팀 numbered '+view+' 목록은 비참여 신청을 로컬에서 제거하지 않는다',async(t)=>{
    const p=await setup(t,{search:'?view='+view});
    await act(async()=>p.finish(p.numbered()[0],1,{rows:[row(1,{status,requesterId:id(801),teacherProfileId:id(802),approverProfileId:id(803)})]}));
    assert.match(document.body.textContent,/수업 1/);assert.equal(p.numbered()[0].args.p_filters.view,view);
  });
}

test("makeup workspace avoids browser prompt and fills wide screens", () => {
  assert.doesNotMatch(workspaceSource, /window\.prompt/);
  assert.match(workspaceSource, /className="flex flex-col gap-4 lg:gap-2 px-4 pb-6 sm:px-5 lg:px-6"/);
  assert.doesNotMatch(workspaceSource, /className="mx-auto flex w-full max-w-none flex-col gap-4 px-4 py-5 md:px-6"/);
  assert.doesNotMatch(workspaceSource, /max-w-7xl/);
  assert.match(workspaceSource, /className="w-full overflow-x-auto"/);
  assert.match(workspaceSource, /className="grid min-w-0 gap-2"/);
  assert.match(workspaceSource, /className="flex min-w-0 flex-col gap-2 lg:flex-row lg:items-start lg:justify-between"/);
  assert.match(workspaceSource, /<WorkspaceTabsList aria-label="휴보강 흐름"/);
  assert.doesNotMatch(workspaceSource, /<Card className="gap-0 overflow-hidden rounded-lg py-0">/);
  assert.match(workspaceSource, /className="grid min-w-full border-b bg-muted\/45 text-xs \[grid-template-columns:var\(--makeup-request-grid-template\)\]"/);
  assert.match(workspaceSource, /className="grid min-w-full border-b last:border-b-0 hover:bg-muted\/30 \[grid-template-columns:var\(--makeup-request-grid-template\)\]"/);
});

test("makeup workspace delegates notification settings to the central page", () => {
  assert.doesNotMatch(workspaceSource, /NotificationControlPanel/);
  assert.doesNotMatch(workspaceSource, /useNotificationControlPlaneAvailability/);
  assert.doesNotMatch(workspaceSource, /notificationDialogOpen|[A-Za-z]+NotificationSettingsDialog/);
  assert.doesNotMatch(workspaceSource, /fetch\(\s*["'`]\/api\/google-chat["'`]\s*,\s*\{[\s\S]{0,240}?method:\s*["']PATCH["']/);
});

test("makeup workspace keeps cancellation and fixed subject ordering without local notification controls", () => {
  assert.match(workspaceSource, /const SUBJECT_SORT_ORDER = \["영어", "수학", "과학"\]/);
  assert.match(workspaceSource, /sortSubjectOptions/);
  assert.match(serviceSource, /google_chat_math: "구글챗 · 수학팀"/);
  assert.match(serviceSource, /google_chat_english: "구글챗 · 영어팀"/);
  assert.doesNotMatch(serviceSource, /Google Chat/);
  assert.doesNotMatch(workspaceSource, /Google Chat/);
  assert.doesNotMatch(workspaceSource, /toggleMakeupNotificationSetting|updateMakeupNotificationTriggerContent/);
  assert.match(workspaceSource, /cancelCompletedMakeupRequest/);
  assert.match(workspaceSource, /finalCancelRequest/);
  assert.match(workspaceSource, /승인 취소/);
  assert.doesNotMatch(workspaceSource, /처리 완료 취소/);
  assert.match(workspaceSource, /수업일정과 캘린더 반영을 되돌립니다/);
  assert.match(workspaceSource, /MakeupRequestDataTable/);
  assert.match(workspaceSource, /type MakeupRequestTableColumnKey/);
  assert.match(workspaceSource, /const MAKEUP_REQUEST_TABLE_COLUMN_WIDTHS/);
  assert.match(workspaceSource, /const MAKEUP_REQUEST_TABLE_COLUMN_MIN_WIDTHS/);
  assert.match(workspaceSource, /type MakeupRequestTableSort/);
  assert.match(workspaceSource, /makeupTableSort/);
  assert.match(workspaceSource, /filterColumnKey/);
  assert.match(workspaceSource, /filterValue/);
  assert.match(workspaceSource, /getMakeupRequestTableValue/);
  assert.match(workspaceSource, /MakeupRequestResizableHeaderCell/);
  assert.match(workspaceSource, /aria-label=\{`\$\{label\} 정렬`\}/);
  assert.match(workspaceSource, /cursor-col-resize/);
  assert.match(workspaceSource, /onPointerDown/);
  assert.match(workspaceSource, /role="columnheader"/);
  assert.match(workspaceSource, /role="cell"/);
  assert.match(workspaceSource, /columnKey: "subject"/);
  assert.match(workspaceSource, /columnKey: "teacher"/);
  assert.match(workspaceSource, /columnKey: "className"/);
  assert.doesNotMatch(workspaceSource, /columnKey: "requestId"/);
  assert.match(workspaceSource, /columnKey: "reason"/);
  assert.match(workspaceSource, /columnKey: "cancelDate"/);
  assert.match(workspaceSource, /columnKey: "makeupAt"/);
  assert.match(workspaceSource, /columnKey: "makeupRoom"/);
  assert.match(workspaceSource, /columnKey: "approver"/);
  assert.doesNotMatch(workspaceSource, /columnKey: "approvedBy"/);
  assert.doesNotMatch(workspaceSource, /columnKey: "managerProcessor"/);
  assert.match(workspaceSource, /columnKey: "submittedAt"/);
  assert.match(workspaceSource, /columnKey: "revisionRequestedAt"/);
  assert.match(workspaceSource, /columnKey: "approvedAt"/);
  assert.match(workspaceSource, /columnKey: "rejectedAt"/);
  assert.doesNotMatch(workspaceSource, /columnKey: "completedAt"/);
  assert.match(workspaceSource, /columnKey: "canceledAt"/);
  assert.match(workspaceSource, /columnKey: "canceledNote"/);
  assert.match(workspaceSource, /columnKey: "returnedReason"/);
  assert.match(workspaceSource, /columnKey: "rejectedReason"/);
  assert.match(workspaceSource, /columnKey: "finalNote"/);
  const tableColumnsSource = workspaceSource.slice(
    workspaceSource.indexOf("const MAKEUP_REQUEST_TABLE_COLUMNS"),
    workspaceSource.indexOf("const hiddenOnCardColumnKeys"),
  );
  const syncedTableOrder = [
    'columnKey: "status"',
    'columnKey: "className"',
    'columnKey: "subject"',
    'columnKey: "teacher"',
    'columnKey: "reason"',
    'columnKey: "cancelDate"',
    'columnKey: "makeupAt"',
    'columnKey: "makeupRoom"',
    'columnKey: "requester"',
    'columnKey: "submittedAt"',
    'columnKey: "revisionRequestedAt"',
    'columnKey: "returnedReason"',
    'columnKey: "approvedAt"',
    'columnKey: "finalNote"',
    'columnKey: "rejectedAt"',
    'columnKey: "rejectedReason"',
    'columnKey: "canceledAt"',
    'columnKey: "canceledNote"',
    'columnKey: "approver"',
    'columnKey: "action"',
  ];
  for (let index = 1; index < syncedTableOrder.length; index += 1) {
    assert.ok(
      tableColumnsSource.indexOf(syncedTableOrder[index - 1]) < tableColumnsSource.indexOf(syncedTableOrder[index]),
      `${syncedTableOrder[index - 1]} should appear before ${syncedTableOrder[index]}`,
    );
  }
  assert.doesNotMatch(workspaceSource, /renderClosedRequestsTable/);
  assert.doesNotMatch(workspaceSource, /grid min-w-\[1180px\] grid-cols-\[/);
  assert.doesNotMatch(workspaceSource, /관리팀 처리자/);
  assert.doesNotMatch(workspaceSource, /신청 ID/);
  assert.doesNotMatch(workspaceSource, /승인자/);
  assert.match(workspaceSource, /취소·철회 일시/);
  assert.match(workspaceSource, /보완요청일시/);
  assert.match(serviceSource, /canceled: "승인 취소"/);
  assert.doesNotMatch(serviceSource, /completed: "처리 완료"/);
});

test("makeup notification compatibility writers stay behind the canonical service and out of the workspace", () => {
  assert.match(allMigrationSource, /title_template text not null default ''/);
  assert.match(allMigrationSource, /body_template text not null default ''/);
  assert.match(serviceSource, /createNotificationControlPlaneService/);
  assert.match(serviceSource, /getControlPlane\(\{\s*workflowKey:\s*"makeup_requests"\s*\}\)/);
  assert.match(serviceSource, /saveControlPlane\(\{[\s\S]*workflowKey:\s*"makeup_requests"/);
  assert.match(serviceSource, /expectedRuleRevisions/);
  assert.match(serviceSource, /expectedContractVersions/);
  assert.doesNotMatch(
    serviceSource,
    /\.from\("makeup_notification_settings"\)[\s\S]{0,240}\.upsert\(/,
  );
  assert.match(notificationMakeupAdapterMigrationSource, /notification_makeup_render_template_v1/);
  assert.match(notificationMakeupAdapterMigrationSource, /'\{보강 강의실\}'/);
  assert.match(notificationMakeupAdapterMigrationSource, /'\{승인 메모\}'/);
  assert.doesNotMatch(workspaceSource, /notificationDialogOpen|selectedNotificationSetting/);
  assert.doesNotMatch(workspaceSource, /toggleMakeupNotificationSetting|updateMakeupNotificationTriggerContent/);
  assert.doesNotMatch(workspaceSource, /\/api\/google-chat/);
});

test("makeup workspace keeps all terminal states and server view counts in approval result tab",async(t)=>{
 const p=await setup(t,{search:'?view=closed'});
 await act(async()=>p.finish(p.numbered()[0],3,{rows:['completed','rejected','canceled'].map((status,i)=>row(i+1,{status}))}));
 assert.equal(tab('승인/반려').getAttribute('aria-selected'),'true');
 for(const text of ['수업 1','수업 2','수업 3']) assert.ok(document.body.textContent.includes(text));
 assert.match(tab('결재대기').textContent,/112/);
});

test("makeup workspace does not expose direct delete for closed rows across authority change",async(t)=>{
 const p=await setup(t,{search:'?view=closed'});
 await act(async()=>p.finish(p.numbered()[0],1,{rows:[row(1,{status:'completed'})]}));
 assert.equal(button('삭제'),undefined);
 await p.auth({role:'assistant'}); assert.equal(button('삭제'),undefined);assert.doesNotMatch(document.body.textContent,/수업 1/);
 assert.doesNotMatch(workspaceSource,/deleteMakeupRequest|handleForceDeleteRequest|onForceDelete/);
});

test("makeup table sends combined full filters atomically and keeps accepted controls on error",async(t)=>{
 const p=await setup(t,{search:'?view=approvalPending&page=11'});
 await act(async()=>p.finish(p.numbered()[0]));
 await act(async()=>p.observed.changeFilters({subject:'수학',teacher:'name:담당',period:'custom',dateFrom:'2026-08-01',dateTo:'',filterColumn:'finalNote',search:'메모',sortColumn:'className',sortDirection:'desc'}));
 const requested=p.numbered().at(-1);
 assert.equal(requested.args.p_page,1);assert.equal(requested.args.p_filters.subject,'수학');assert.equal(requested.args.p_filters.filterColumn,'finalNote');assert.equal(requested.args.p_filters.search,'메모');
 await act(async()=>requested.reject(new Error('FILTER ERROR')));
 assert.match(document.body.textContent,/수업 101/);assert.equal(tab('결재대기').getAttribute('aria-selected'),'true');
 const retry = button('휴보강 목록 다시 불러오기');
 assert.ok(retry);
 await act(async()=>retry.click());
 assert.notEqual(p.numbered().at(-1), requested);
 assert.deepEqual(p.numbered().at(-1).args,requested.args);
});

test("makeup workspace opens row details and uses cards on narrow viewports", () => {
  const detailDialogSource = workspaceSource.slice(
    workspaceSource.indexOf("<Dialog open={Boolean(detailRequest)}"),
    workspaceSource.indexOf("<Dialog open={Boolean(approvalRequest)}"),
  );
  const detailCardSource = workspaceSource.slice(
    workspaceSource.indexOf("function MakeupRequestDetailCard"),
    workspaceSource.indexOf("function MakeupRequestCardList"),
  );

  assert.match(workspaceSource, /const MAKEUP_REQUEST_CARD_COLUMNS/);
  assert.match(workspaceSource, /function MakeupRequestDetailCard/);
  assert.match(workspaceSource, /function MakeupRequestCardList/);
  assert.match(workspaceSource, /selectedDetailRequest/);
  assert.match(workspaceSource, /setSelectedDetailRequest/);
  assert.match(workspaceSource, /DialogTitle>휴보강 상세/);
  assert.match(detailDialogSource, /variant="detail"/);
  assert.match(detailDialogSource, /className="max-h-\[calc\(100dvh-1rem\)\] overflow-y-auto sm:max-h-\[92vh\] sm:max-w-3xl"/);
  assert.match(workspaceSource, /aria-label="휴보강 신청 상세 열기"/);
  assert.match(workspaceSource, /onKeyDown=\{\(event\) => handleOpenKeyDown\(event, onOpenDetail\)\}/);
  assert.match(workspaceSource, /aria-label="휴보강 신청 카드목록"/);
  assert.match(workspaceSource, /md:hidden/);
  assert.match(workspaceSource, /hidden md:block/);
  assert.match(workspaceSource, /MakeupRequestDetailCard[\s\S]*variant="compact"/);
  assert.match(detailCardSource, /variant\?: "full" \| "compact" \| "detail"/);
  assert.match(detailCardSource, /if \(variant === "detail"\)/);
  assert.match(detailCardSource, /aria-label="휴보강 상세 신청서"/);
  assert.match(detailCardSource, /request\.className/);
  assert.match(detailCardSource, /request\.subject/);
  assert.match(detailCardSource, /request\.teacherLabel/);
  assert.match(detailCardSource, /사유/);
  assert.match(detailCardSource, /휴강일/);
  assert.match(detailCardSource, /보강일시/);
  assert.match(detailCardSource, /보강 강의실/);
  assert.match(detailCardSource, /신청 · 처리 · 결재/);
  assert.match(detailCardSource, /group rounded-md border/);
  assert.match(detailCardSource, /ChevronRight/);
  assert.match(detailCardSource, /신청자/);
  assert.match(detailCardSource, /상신일시/);
  assert.match(detailCardSource, /보완요청일시/);
  assert.match(detailCardSource, /승인일시/);
  assert.match(detailCardSource, /반려일시/);
  assert.match(detailCardSource, /취소·철회 일시/);
  assert.match(detailCardSource, /결재자/);
  assert.match(workspaceSource, /const subtitle = \[request\.subject, request\.teacherLabel\]/);
  assert.doesNotMatch(workspaceSource, /\[request\.subject, request\.teacherLabel, request\.requesterLabel\]/);
  assert.match(workspaceSource, /function getVisibleMakeupRequestCardColumns/);
  assert.match(workspaceSource, /return value !== "-"/);
  assert.match(workspaceSource, /const hiddenOnCardColumnKeys = new Set<MakeupRequestTableColumnKey>\(\["className", "subject", "teacher"\]\)/);
  for (const hiddenCardField of ['columnKey: "className"', 'columnKey: "subject"', 'columnKey: "teacher"']) {
    assert.doesNotMatch(workspaceSource.slice(workspaceSource.indexOf("const MAKEUP_REQUEST_CARD_COLUMNS"), workspaceSource.indexOf("function getMakeupRequestCardValue")), new RegExp(hiddenCardField));
  }
  const cardColumnsSource = workspaceSource.slice(
    workspaceSource.indexOf("const MAKEUP_REQUEST_CARD_COLUMNS"),
    workspaceSource.indexOf("function getMakeupRequestCardValue"),
  );
  for (const expectedSnippet of [
    'columnKey: "requester"',
    'columnKey: "submittedAt"',
    'columnKey: "revisionRequestedAt"',
    'columnKey: "returnedReason"',
    'columnKey: "approvedAt"',
    'columnKey: "finalNote"',
    'columnKey: "rejectedAt"',
    'columnKey: "rejectedReason"',
    'columnKey: "canceledAt"',
    'columnKey: "canceledNote"',
    'columnKey: "approver"',
  ]) {
    assert.match(cardColumnsSource, new RegExp(expectedSnippet));
  }
  assert.ok(cardColumnsSource.indexOf('columnKey: "requester"') < cardColumnsSource.indexOf('columnKey: "submittedAt"'));
  assert.ok(cardColumnsSource.indexOf('columnKey: "returnedReason"') > cardColumnsSource.indexOf('columnKey: "revisionRequestedAt"'));
  assert.ok(cardColumnsSource.indexOf('columnKey: "finalNote"') > cardColumnsSource.indexOf('columnKey: "approvedAt"'));
  assert.ok(cardColumnsSource.indexOf('columnKey: "rejectedReason"') > cardColumnsSource.indexOf('columnKey: "rejectedAt"'));
  assert.ok(cardColumnsSource.indexOf('columnKey: "canceledNote"') > cardColumnsSource.indexOf('columnKey: "canceledAt"'));
  assert.ok(cardColumnsSource.indexOf('columnKey: "approver"') > cardColumnsSource.indexOf('columnKey: "canceledNote"'));
  assert.match(workspaceSource, /case "canceledNote":/);
  assert.match(workspaceSource, /getRequestEvent\(request, \["approval_canceled", "completed_canceled", "withdrawn"\]\)\?\.note/);
});

test("휴보강 서비스는 업무 저장과 서버 알림 브리지를 분리하고 초기 화면에서 알림 보관 테이블을 읽지 않는다", () => {
  const pruneOverrideSource = sourceBetween(
    notificationMakeupAdapterMigrationSource,
    "create or replace function public.prune_makeup_notification_deliveries",
    "create or replace function dashboard_private.notification_makeup_event_key_v1",
  );
  const classSchedulePlanReadSource = sourceBetween(
    serviceSource,
    "export async function loadMakeupClassSchedulePlan",
    "function findTeacherByName",
  );
  const serviceWithoutClassSchedulePlanRead = serviceSource.replace(classSchedulePlanReadSource, "");

  assert.match(serviceSource, /create_makeup_request_v2/);
  assert.match(serviceSource, /transition_makeup_request_v2/);
  assert.match(serviceSource, /delete_makeup_request_v2/);
  assert.match(serviceSource, /dispatchLegacyMakeupNotification/);
  assert.match(serviceSource, /await dispatchLegacyMakeupNotification\(sourceEventId\)/);
  assert.match(serviceSource, /keepalive: true/);
  assert.match(notificationMakeupLegacyRouteSource, /createGoogleChatProvider/);
  assert.match(notificationMakeupLegacyRouteSource, /createWebPushProvider/);
  assert.match(notificationMakeupLegacyRouteSource, /prepare_makeup_legacy_web_push_v1/);
  assert.match(notificationMakeupLegacyRouteSource, /readLegacyGoogleChatWebhookUrl/);
  assert.doesNotMatch(serviceSource, /\.from\("makeup_notification_settings"\)/);
  assert.doesNotMatch(serviceSource, /\.from\("makeup_notification_deliveries"\)/);
  assert.doesNotMatch(serviceSource, /readNotificationDeliveryRows|MAKEUP_NOTIFICATION_DELIVERY_DISPLAY_LIMIT/);
  assert.match(pruneOverrideSource, /notification_refresh_makeup_retention_snapshot_v1/);
  assert.doesNotMatch(pruneOverrideSource, /delete\s+from\s+public\.makeup_notification_deliveries/i);
  assert.doesNotMatch(serviceSource, /recordNotificationDelivery|createDashboardNotification|sendGoogleChatNotification|sendDashboardWebPushNotification/);
  assert.doesNotMatch(serviceSource, /fetch\("\/api\/(?:google-chat|web-push)"/);
  assert.doesNotMatch(serviceSource, /applyMakeupRequestToSchedulePlan|buildMakeupCalendarDrafts|calendar_events/);
  assert.match(makeupApprovalRouteSource, /applyMakeupRequestToSchedulePlan/);
  assert.match(makeupApprovalRouteSource, /prepareAcademicEvent/);
  assert.match(makeupApprovalRouteSource, /calendar_events: calendarEvents/);
  assert.match(notificationMakeupAdapterMigrationSource, /notification_apply_makeup_calendar_effects_v1/);
  assert.match(notificationMakeupAdapterMigrationSource, /notification_revert_makeup_calendar_effects_v1/);
  assert.match(classSchedulePlanReadSource, /\.from\("classes"\)[\s\S]*\.select\("id,schedule_plan"\)/);
  assert.doesNotMatch(classSchedulePlanReadSource, /\.(?:insert|update|upsert|delete)\(/);
  assert.doesNotMatch(serviceWithoutClassSchedulePlanRead, /\.from\("classes"\)/);
  assert.doesNotMatch(serviceSource, /\.from\("academic_events"\)\.(?:upsert|delete)/);
  assert.match(makeupApprovalRouteSource, /buildMakeupCalendarDrafts/);
  assert.match(serviceSource, /requestKind: MakeupRequestKind/);
  assert.match(serviceSource, /request_kind: input\.requestKind/);
  assert.match(serviceSource, /const hasCancel = hasCancelPart\(input\)/);
  assert.match(serviceSource, /const hasMakeup = hasMakeupPart\(input\)/);
  assert.match(serviceSource, /if \(hasCancel && !text\(input\.cancelDate\)\)/);
  assert.match(serviceSource, /if \(hasMakeup && input\.makeupSlots\.some\(\(slot\) => !text\(slot\.classroom\)\)\)/);
  assert.match(serviceSource, /const nextStatus = isRefundApprovalRequest\(request\) \? "refund_pending" : hasMakeupPart\(request\) \? "completed" : "makeup_pending"/);
  for (const command of [
    "revision_requested",
    "reject",
    "refund_requested",
    "refund_completed",
    "resubmit",
    "approval_canceled",
  ]) {
    assert.match(serviceSource, new RegExp(`p_command: "${command}"`));
  }
  assert.match(makeupApprovalRouteSource, /const calendarDrafts = buildMakeupCalendarDrafts\(requestRow\)/);
  assert.doesNotMatch(makeupApprovalRouteSource, /buildRoomAvailability/);
  assert.match(makeupApprovalRouteSource, /actor_profile_id: actor\.user\.id/);
  assert.match(notificationMakeupAdapterMigrationSource, /makeup_approval_server_required/);
  assert.match(notificationMakeupAdapterMigrationSource, /to authenticated, service_role/);
  assert.doesNotMatch(serviceSource, /appendLocalMakeupRequestEvent|recordMakeupRequestEvent|notifyMakeupRequest/);
});
test("휴보강 알림 딥링크는 오프페이지 ID를 직접 읽고 닫을 때 다른 URL 필터를 보존한다",async(t)=>{
 const p=await setup(t,{search:'?view=approvalPending&page=11&other=keep&requestId='+id(999)});
 await act(async()=>p.finish(p.numbered()[0]));
 const detail=p.requests.find(r=>r.name==='get_makeup_detail_v1');assert.equal(detail.args.p_id,id(999));
 await act(async()=>detail.resolve({data:row(999,{className:'직접 상세'}),error:null}));assert.match(document.body.textContent,/직접 상세/);
 const close=[...document.querySelectorAll('[role="dialog"] button')].find(b=>b.getAttribute('aria-label')==='모달 닫기');
 assert.ok(close);await act(async()=>close.click());
 const params=new URLSearchParams(window.location.search);assert.equal(params.get('requestId'),null);assert.equal(params.get('other'),'keep');assert.equal(params.get('page'),'11');
});
test("휴보강 업무 저장은 고정 RPC를 사용하고 알림 후처리 실패와 분리된다", () => {
  assert.match(serviceSource, /create_makeup_request_v2/);
  assert.match(serviceSource, /transition_makeup_request_v2/);
  assert.match(serviceSource, /delete_makeup_request_v2/);
  assert.match(serviceSource, /dispatchLegacyMakeupNotification/);
  assert.match(serviceSource, /JSON\.stringify\(\{ sourceEventId \}\)/);
  assert.doesNotMatch(serviceSource, /fetch\("\/api\/google-chat"/);
  assert.doesNotMatch(serviceSource, /fetch\("\/api\/web-push"/);
  assert.match(notificationMakeupLegacyRouteSource, /Object\.keys\(body\)/);
  assert.doesNotMatch(notificationMakeupLegacyRouteSource, /begin_legacy_notification_dispatch_v1/);
  assert.match(notificationMakeupAdapterMigrationSource, /begin_legacy_notification_dispatch_v1/);
  assert.match(notificationMakeupLegacyRouteSource, /finalize_makeup_legacy_google_chat_v1/);
  assert.match(notificationMakeupAdapterMigrationSource, /notification_makeup_operator_edit_conflict/);
  assert.match(notificationMakeupAdapterMigrationSource, /on conflict \(legacy_delivery_id\) do nothing/);
});

test("dashboard header omits the retired internal notification popover", () => {
  assert.doesNotMatch(headerSource, /DashboardNotificationPopover/);
  assert.doesNotMatch(headerSource, /aria-label="알림"/);
});

test("공용 in-flight 요청 저장소는 key별 공유와 실패 후 재시도를 보존한다", async () => {
  const createStore = inFlightRequestModule.createInFlightRequestStore;
  assert.equal(typeof createStore, "function");
  if (typeof createStore !== "function") return;

  const store = createStore();
  let sameViewerCalls = 0;
  let releaseFirst;
  const first = store.run("viewer-a:20", () => {
    sameViewerCalls += 1;
    return new Promise((resolve) => { releaseFirst = resolve; });
  });
  const shared = store.run("viewer-a:20", () => {
    sameViewerCalls += 1;
    return Promise.resolve("unexpected");
  });
  const otherViewer = store.run("viewer-b:20", () => Promise.resolve("viewer-b"));

  assert.equal(first, shared);
  assert.equal(sameViewerCalls, 1);
  assert.notEqual(first, otherViewer);
  releaseFirst("viewer-a");
  assert.equal(await shared, "viewer-a");
  assert.equal(await otherViewer, "viewer-b");

  await assert.rejects(store.run("viewer-a:20", () => Promise.reject(new Error("network"))));
  assert.equal(await store.run("viewer-a:20", () => Promise.resolve("retried")), "retried");
});

test("dashboard supports installable web push subscriptions", () => {
  assert.match(packageSource, /"web-push"/);
  assert.match(rootLayoutSource, /manifest: "\/manifest\.webmanifest"/);
  assert.match(manifestSource, /"display": "standalone"/);
  assert.match(manifestSource, /"start_url": "\/admin\/makeup-requests"/);
  assert.match(serviceWorkerSource, /self\.addEventListener\("push"/);
  assert.match(serviceWorkerSource, /showNotification/);
  assert.match(serviceWorkerSource, /self\.addEventListener\("notificationclick"/);
  assert.match(pushClientSource, /navigator\.serviceWorker\.register\("\/sw\.js"\)/);
  assert.match(pushClientSource, /registration\.pushManager\.subscribe/);
  assert.match(pushClientSource, /applicationServerKey: urlBase64ToUint8Array/);
});

test("dashboard push subscriptions are stored behind authenticated RLS", () => {
  assert.match(pushMigrationSource, /create table if not exists public\.dashboard_push_subscriptions/);
  assert.match(pushMigrationSource, /profile_id uuid not null references public\.profiles\(id\) on delete cascade/);
  assert.match(pushMigrationSource, /endpoint text not null unique/);
  assert.match(pushMigrationSource, /p256dh text not null/);
  assert.match(pushMigrationSource, /auth text not null/);
  assert.match(pushMigrationSource, /alter table public\.dashboard_push_subscriptions enable row level security/);
  assert.match(pushMigrationSource, /grant select, insert, update, delete on public\.dashboard_push_subscriptions to authenticated/);
  assert.match(pushMigrationSource, /profile_id = auth\.uid\(\)/);
  assert.match(pushSubscriptionsRouteSource, /auth\.getUser/);
  assert.match(pushSubscriptionsRouteSource, /dashboard_push_subscriptions/);
  assert.match(pushSubscriptionsRouteSource, /profile_id: user\.id/);
  assert.match(pushSubscriptionsRouteSource, /onConflict: "endpoint"/);
  assert.match(pushSubscriptionsRouteSource, /export async function DELETE/);
});

test("휴보강 저장 경로는 폐쇄된 브라우저 웹푸시 provider를 직접 호출하지 않는다", () => {
  assert.match(webPushRouteSource, /notification_payload_forbidden/);
  assert.match(webPushRouteSource, /NOTIFICATION_CONTRACT_VERSION = "2"/);
  assert.match(webPushRouteSource, /contractJson\(\{[\s\S]*notification_payload_forbidden[\s\S]*\}, 422\)/);
  assert.doesNotMatch(webPushRouteSource, /web-push|WEB_PUSH_PRIVATE_KEY|setVapidDetails|sendNotification/);
  assert.doesNotMatch(serviceSource, /sendDashboardWebPushNotification/);
  assert.doesNotMatch(serviceSource, /fetch\("\/api\/web-push"/);
  assert.match(serviceSource, /\/api\/notifications\/legacy\/makeup/);
  assert.doesNotMatch(notificationMakeupLegacyRouteSource, /\/api\/web-push/);
});

test("google chat route keeps webhook URLs server-side", () => {
  assert.match(apiRouteSource, /GOOGLE_CHAT_WEBHOOK_EXECUTIVE/);
  assert.match(apiRouteSource, /GOOGLE_CHAT_WEBHOOK_ADMIN/);
  assert.match(apiRouteSource, /GOOGLE_CHAT_WEBHOOK_MATH/);
  assert.match(apiRouteSource, /GOOGLE_CHAT_WEBHOOK_ENGLISH/);
  assert.match(apiRouteSource, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.match(apiRouteSource, /function getServiceClient/);
  assert.match(apiRouteSource, /\.from\("google_chat_webhook_settings"\)/);
  assert.match(apiRouteSource, /export async function GET/);
  assert.match(apiRouteSource, /export async function PATCH/);
  assert.match(apiRouteSource, /maskGoogleChatWebhookUrl/);
  assert.match(apiRouteSource, /getGoogleChatWebhookUrl/);
  assert.match(apiRouteSource, /const resolvedWebhookUrl = await getGoogleChatWebhookUrl/);
  assert.match(apiRouteSource, /const configured = isAllowedGoogleChatWebhookUrl\(resolvedWebhookUrl\)/);
  assert.match(apiRouteSource, /maskedUrl: configured \? maskAllowedGoogleChatWebhookUrl\(resolvedWebhookUrl\) : ""/);
  assert.match(apiRouteSource, /replaceLegacyGoogleChatConnection/);
  assert.match(apiRouteSource, /serviceClient\.rpc\("replace_google_chat_connection_v1"/);
  assert.match(apiRouteSource, /p_actor: input\.actorUserId/);
  assert.doesNotMatch(apiRouteSource, /client\.rpc\("replace_google_chat_connection_v1"/);
  assert.match(apiRouteSource, /p_webhook_url_ciphertext: input\.webhookUrlCiphertext/);
  assert.doesNotMatch(apiRouteSource, /\.upsert\(/);
  assert.doesNotMatch(apiRouteSource, /NEXT_PUBLIC_GOOGLE_CHAT/);
});


test("withdrawn requests retain their reason in the existing closed view without implying approval", () => {
  const load = modules({}, { '@/providers/auth-provider': { useAuth: () => ({}) } });
  const { getMakeupRequestTableValue } = load("src/features/makeup-requests/makeup-request-workspace.tsx");
  const withdrawn = row(1, {status:"canceled", canceledAt:stamp, events:[{id:id(901),requestId:id(1),eventType:"withdrawn",note:"가상 본인 철회 사유",createdAt:stamp,actorId:id(801)}]});
  assert.equal(getMakeupRequestTableValue(withdrawn,"status"), "취소·철회");
  assert.equal(getMakeupRequestTableValue(withdrawn,"canceledNote"), "가상 본인 철회 사유");
  assert.notEqual(getMakeupRequestTableValue(withdrawn,"canceledAt"), "-");
  const approvalCanceled = {...withdrawn, events:[{...withdrawn.events[0],eventType:"approval_canceled",note:"기존 승인 취소 사유"}]};
  assert.equal(getMakeupRequestTableValue(approvalCanceled,"canceledNote"), "기존 승인 취소 사유");
});

async function pickMakeupField(field, value) {
  const trigger = document.getElementById('makeup-' + field);
  assert.ok(trigger, field);
  await act(async () => trigger.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
  const option = [...document.querySelectorAll('[role="option"]')].find(node => node.textContent.trim() === value);
  assert.ok(option, value);
  await act(async () => option.click());
}

test('management makeup new choices exclude ended classes but retain the catalog for existing requests', async t => {
  const p = await setup(t);
  await act(async () => p.finish(p.numbered()[0], 0));
  await act(async () => button('휴보강 신청').click());
  await act(async () => {
    for (const r of p.requests.filter(r => r.table)) r.resolve({ error: null, data: r.table === 'classes' ? [
      { id: id(901), name: '가상 진행 수업', status: '수강', subject: '영어', teacher: '가상 교사' },
      { id: id(902), name: '가상 종강 수업', status: '종강', subject: '영어', teacher: '가상 교사' },
    ] : [] });
  });
  await pickMakeupField('subject', '영어'); await pickMakeupField('teacher', '가상 교사');
  await act(async () => document.getElementById('makeup-class').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
  const names = [...document.querySelectorAll('[role="option"]')].map(node => node.textContent.trim());
  assert.ok(names.includes('가상 진행 수업')); assert.equal(names.includes('가상 종강 수업'), false);
  assert.ok(p.observed.catalogs.classes.some(item => item.id === id(902)), 'history catalog is not pruned');
  assert.equal(p.requests.some(r => /create_makeup|transition_makeup/.test(r.name || '')), false);
});

async function loadSubjectChoices(workspace) {
  const classes = [
    { id: id(901), name: '가상 영어반', subject: '영어', teacher: '가상 교사', status: '수강' },
    { id: id(902), name: '가상 수학반', subject: '수학', teacher: '가상 교사', status: '수강' },
  ];
  await act(async () => {
    for (const request of workspace.requests.filter(request => request.table)) {
      request.resolve({ data: request.table === 'classes' ? classes : [], error: null });
    }
  });
}

test('management makeup creation clears the reason only when switching subjects', async t => {
  const p = await setup(t);
  await act(async () => p.finish(p.numbered()[0], 0));
  await act(async () => button('휴보강 신청').click());
  const reason = document.getElementById('makeup-reason');
  await act(async () => {
    reason.focus();
    Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(reason, '가상 신청 사유');
    reason.dispatchEvent(new window.Event('input', { bubbles: true }));
    reason.dispatchEvent(new window.KeyboardEvent('keyup', { key: '유', bubbles: true }));
  });
  await loadSubjectChoices(p);
  await pickMakeupField('subject', '영어');
  await pickMakeupField('teacher', '가상 교사');
  await pickMakeupField('class', '가상 영어반');
  await pickMakeupField('subject', '영어');
  assert.equal(reason.value, '가상 신청 사유');
  assert.equal(document.getElementById('makeup-class').textContent.trim(), '가상 영어반');
  await pickMakeupField('subject', '수학');
  assert.equal(reason.value, '');
  assert.equal(document.getElementById('makeup-subject').textContent.trim(), '수학');
  assert.equal(document.querySelector('[role="alertdialog"]'), null);
});

test('management makeup revision retains the saved reason when switching subjects', async t => {
  const p = await setup(t, { search: `?view=approvalPending&requestId=${id(999)}` });
  await act(async () => p.finish(p.numbered()[0]));
  await loadSubjectChoices(p);
  const detail = await p.waitFor('get_makeup_detail_v1');
  const request = row(999, { requesterId: id(804), status: 'revision_requested', classId: id(901), reason: '기존 신청 사유' });
  await act(async () => detail.resolve({ data: request, error: null }));
  await act(async () => button('보완').click());
  await loadSubjectChoices(p);
  assert.equal(document.getElementById('makeup-subject').textContent.trim(), '영어');
  assert.equal(document.getElementById('makeup-reason').value, request.reason);
  await pickMakeupField('subject', '수학');
  assert.equal(document.getElementById('makeup-reason').value, request.reason);
});
