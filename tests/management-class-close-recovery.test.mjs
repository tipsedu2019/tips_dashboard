import assert from "node:assert/strict";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";
import { createManagementService, createManagementReadService } from "../src/features/management/management-service.js";
import {
  extractClassCloseAutoReleasedPlanned,
  extractClassCloseBlockers,
  formatClassCloseAutoReleasedNotice,
  timetableOperationalErrorMessage,
} from "../src/features/academic/timetable-operational-service.ts";

const id = "10000000-0000-4000-8000-000000000201";
const record = { id, name: "합성 종강 수업", subject: "수학", status: "종강" };
const receipt = { classRow: { id, status: "종강" }, closeResult: { id, classId: id, status: "종강" } };
const uncertain = "저장 결과를 확인하지 못했습니다. 입력은 유지되었으니 다시 저장해 주세요.";
function fixture(run, refresh = async () => ({ status: "ready" }), read) {
  const calls = [];
  const reads = [];
  let generated = 0;
  const client = { rpc(name, args) {
      const isRead = name === "get_management_detail_v1";
      (isRead ? reads : calls).push({ name, args: structuredClone(args) });
      return {
        abortSignal(signal) { assert.ok(signal instanceof AbortSignal); return this; },
        retry(enabled) { assert.equal(enabled, false); return this; },
        then(resolve, reject) { return Promise.resolve().then(() => isRead ? read(args) : run(args)).then(resolve, reject); },
      };
    } };
  const service = createManagementService({
    supabase: client,
    generateId: () => `20000000-0000-4000-8000-${String(++generated).padStart(12, "0")}`,
    probeRegistrationRuntime: async () => ({ mode: "ready" }),
    refreshPublicClassesCache: refresh,
  });
  return { service, client, calls, reads, generated: () => generated };
}

test("종강 rejects missing or mismatched receipts and retains the original retry key", async () => {
  for (const bad of [null, {}, [], { classRow: { id, status: "종강" } },
    { ...receipt, closeResult: { ...receipt.closeResult, id: "other" } },
    { ...receipt, closeResult: { ...receipt.closeResult, classId: "other" } },
    { ...receipt, closeResult: { ...receipt.closeResult, status: "수강" } },
    { ...receipt, classRow: { ...receipt.classRow, id: "other" } },
    { ...receipt, classRow: { ...receipt.classRow, status: "수강" } }]) {
    let first = true;
    let refreshed = 0;
    const f = fixture(() => ({ data: first ? (first = false, bad) : receipt, error: null }),
      async () => { refreshed++; });
    await assert.rejects(f.service.updateClass(record), error => {
      assert.equal(timetableOperationalErrorMessage(error, "fallback"), uncertain);
      return error.code === "CLASS_OPERATIONAL_RECEIPT_INVALID";
    });
    assert.equal(refreshed, 0);
    await f.service.updateClass(record);
    assert.equal(f.generated(), 1);
    assert.deepEqual(f.calls[0], f.calls[1]);
  }
});

test("종강 distinguishes committed response loss from database failure using a read, with no automatic write retry", async () => {
  for (const committed of [false, true]) {
    let status = "수강";
    let first = true;
    const f = fixture(() => {
      if (first) {
        first = false;
        if (committed) status = "종강";
        return { data: null, error: { name: "TimeoutError", message: "TimeoutError: response lost" } };
      }
      status = "종강";
      return { data: receipt, error: null };
    }, undefined, async () => ({ data: { kind: "classes", record: { id, status } }, error: null }));
    const draft = structuredClone(record);
    await assert.rejects(f.service.updateClass(draft));
    assert.equal(f.calls.length, 1);
    assert.deepEqual(draft, record);
    // Re-query through the actual read service. The draft and the transport
    // failure cannot establish whether the synthetic server committed.
    const readService = createManagementReadService({ supabase: f.client });
    const current = await readService.loadDetail({ kind: "classes", id });
    assert.equal(current.record.status, committed ? "종강" : "수강");
    assert.deepEqual(f.reads, [{ name: "get_management_detail_v1", args: { p_kind: "classes", p_id: id } }]);
    assert.equal(f.calls.length, 1);
    await f.service.updateClass(draft);
    assert.deepEqual(f.calls[0], f.calls[1]);
    assert.equal(f.generated(), 1);
  }
});

test("the installed Supabase transport turns the unchanged 8-second abort into an uncertain save", async () => {
  const originalTimeout = AbortSignal.timeout;
  const controller = new AbortController();
  const deadlines = [];
  let started;
  const requestStarted = new Promise(resolve => { started = resolve; });
  let requests = 0;
  AbortSignal.timeout = milliseconds => { deadlines.push(milliseconds); return controller.signal; };
  try {
    const client = createClient("https://synthetic.invalid", "synthetic-anon-key", {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: async (_url, { signal }) => {
        requests++;
        started();
        return new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        });
      } },
    });
    const service = createManagementService({ supabase: client,
      probeRegistrationRuntime: async () => ({ mode: "ready" }),
      refreshPublicClassesCache: async () => { assert.fail("unverified close refreshed"); } });
    const saving = service.updateClass(record);
    const rejected = assert.rejects(saving, error => {
      assert.equal(timetableOperationalErrorMessage(error, "fallback"), uncertain);
      return /^TimeoutError:/.test(error.message);
    });
    await requestStarted;
    controller.abort(new DOMException("response deadline expired", "TimeoutError"));
    await rejected;
    assert.deepEqual(deadlines, [8000]);
    assert.equal(requests, 1);
  } finally {
    AbortSignal.timeout = originalTimeout;
  }
});

test("종강 SQLSTATE 57014 and transport cancellation preserve input and never refresh or retry automatically", async () => {
  for (const error of [{ code: "57014", message: "canceling statement due to statement timeout" },
    { code: "57014", message: "canceling statement due to user request" },
    { name: "AbortError", message: "AbortError: transport cancelled" }]) {
    const f = fixture(() => ({ data: null, error }), async () => { assert.fail("failed save refreshed"); });
    const draft = structuredClone(record);
    await assert.rejects(f.service.updateClass(draft), value => value === error);
    assert.equal(f.calls.length, 1);
    assert.deepEqual(draft, record);
  }
});

test("a verified close receipt survives post-commit refresh failure", async () => {
  const f = fixture(() => ({ data: receipt, error: null }), async () => { throw new Error("refresh lost"); });
  const result = await f.service.updateClass(record);
  assert.equal(result.status, "종강");
  assert.equal(result.publicClassesCacheRefresh.status, "pending");
  assert.equal(f.calls.length, 1);
});

// Mirror the actual get_management_detail_v1 producer (record, camelCase fields,
// top-level visible roster counts/pages), including non-empty metadata.
const fullRecord = { id, name: "확인 합성 수업", classType: "정규", subject: "수학", grade: "고3",
  teacher: "합성 교사", schedule: "금 17:00-19:00", classroom: "본관 2강", capacity: 12, fee: 100,
  status: "종강", textbook_ids: ["book-1"], textbook_usage: { "book-1": { startDate: "2026-10-01", endDate: "2026-10-31", title: "합성 교재" } } };
const emptyPage = () => ({ rows: [], hasMore: false, nextCursor: null });
const closedDetail = () => ({ kind: "classes", record: {
  id, name: "확인 합성 수업", classType: "정규", subject: "수학", subjectAreaKey: null, grade: "고3",
  teacher: "합성 교사", schedule: "금 17:00-19:00", classroom: "본관 2강", capacity: 12, fee: 100,
  status: "종강", textbookIds: ["book-1"], textbookUsage: { "book-1": { startDate: "2026-10-01", endDate: "2026-10-31", title: "합성 교재" } },
}, registeredCount: 0, waitlistCount: 0, registeredStudents: emptyPage(), waitlistedStudents: emptyPage() });
const confirmOptions = () => ({ confirmCloseResult: { isCurrent: () => true } });
const lostResponse = { code: "", message: "TimeoutError: response lost" };

import { matchesClosedClassDetail, isUncertainClassWrite } from "../src/features/management/class-close-confirmation.ts";

test("committed close with lost response confirms actual producer state without a second write or invented receipt", async () => {
  let checking = 0;
  let cacheRefreshes = 0;
  const f = fixture(() => ({ error: lostResponse }), async () => { cacheRefreshes++; },
    () => ({ data: closedDetail() }));
  const result = await f.service.updateClass(fullRecord, { confirmCloseResult: { isCurrent: () => true, onChecking: () => checking++ } });
  assert.deepEqual(result, { id, status: "종강", closeConfirmation: "current-state", publicClassesCacheRefresh: { status: "complete" } });
  assert.equal(cacheRefreshes, 1);
  assert.equal(f.calls.length, 1);
  assert.equal(f.reads.length, 1);
  assert.equal(checking, 1);
  assert.equal(Object.hasOwn(result, "closeResult"), false);
  assert.equal(Object.hasOwn(result, "removedStudentCount"), false);
});

test("confirmation strictly compares every transmitted patch field and the visible roster producer contract", async () => {
  const f = fixture(() => ({ error: lostResponse }), undefined, () => ({ data: closedDetail() }));
  await f.service.updateClass(fullRecord, confirmOptions());
  const patch = f.calls[0].args.p_patch;
  const mapping = { name: "name", class_type: "classType", subject: "subject", subject_area_key: "subjectAreaKey",
    grade: "grade", teacher: "teacher", schedule: "schedule", room: "classroom", capacity: "capacity", fee: "fee",
    status: "status", textbook_ids: "textbookIds", textbook_usage: "textbookUsage" };
  assert.deepEqual(Object.keys(patch).sort(), Object.keys(mapping).sort());
  for (const field of Object.values(mapping)) {
    const missing = closedDetail();
    delete missing.record[field];
    assert.equal(matchesClosedClassDetail(missing, id, patch), false, `${field} missing`);
    for (const wrong of [null, "different", 999, [], {}]) {
      if (JSON.stringify(wrong) === JSON.stringify(closedDetail().record[field])) continue;
      const detail = closedDetail(); detail.record[field] = wrong;
      assert.equal(matchesClosedClassDetail(detail, id, patch), false, `${field} mismatch`);
    }
  }
  for (const change of [d => { d.record.id = "other"; }, d => { delete d.kind; },
    d => { d.entity = d.record; delete d.record; }, d => { delete d.registeredCount; },
    d => { d.registeredCount = 1; }, d => { d.waitlistCount = 1; },
    d => { d.registeredStudents.rows = [{ id: "visible-student" }]; },
    d => { d.waitlistedStudents.hasMore = true; }, d => { delete d.waitlistedStudents.nextCursor; }]) {
    const detail = closedDetail(); change(detail);
    assert.equal(matchesClosedClassDetail(detail, id, patch), false);
  }
  assert.equal(matchesClosedClassDetail(closedDetail(), id, { ...patch, unrecognized: 1 }), false);
  const typed = closedDetail(); typed.record.capacity = "12";
  assert.equal(matchesClosedClassDetail(typed, id, patch), false);
});

test("an uncertain close can be checked repeatedly after delayed commit with zero write resubmissions", async () => {
  let current = closedDetail(); current.record.status = "수강";
  let readFails = false;
  const f = fixture(() => ({ error: lostResponse }), undefined, () => {
    if (readFails) throw new Error("read unavailable");
    return { data: current };
  });
  let pending;
  await assert.rejects(f.service.updateClass(fullRecord, confirmOptions()), error => {
    pending = error; return error.code === "CLASS_CLOSE_RESULT_UNCERTAIN";
  });
  readFails = true;
  await assert.rejects(pending.confirm(), { code: "CLASS_CLOSE_RESULT_UNCERTAIN" });
  readFails = false;
  current = closedDetail();
  assert.equal((await pending.confirm()).closeConfirmation, "current-state");
  assert.equal(f.calls.length, 1);
  assert.equal(f.reads.length, 3);
  assert.deepEqual(fullRecord.textbook_ids, ["book-1"]);
});

test("receipt uncertainty confirms current state but explicit DB and preflight failures never start confirmation", async () => {
  const f = fixture(() => ({ data: null }), undefined, () => ({ data: closedDetail() }));
  assert.equal((await f.service.updateClass(fullRecord, confirmOptions())).closeConfirmation, "current-state");
  for (const code of ["57014", "23P01", "42501", "PGRST301"]) {
    const error = { code, name: "TimeoutError", message: "rejected" };
    const failed = fixture(() => ({ error }), undefined, () => assert.fail("explicit rejection read"));
    await assert.rejects(failed.service.updateClass(fullRecord, confirmOptions()), value => value === error);
    assert.equal(failed.reads.length, 0);
  }
  const preflight = fixture(() => ({ error: lostResponse }), undefined, () => assert.fail("preflight read"));
  await assert.rejects(preflight.service.updateClass(fullRecord, { ...confirmOptions(), resolveScheduleOwnership: true }), value => value === lostResponse);
  assert.deepEqual(preflight.calls.map(call => call.name), ["get_class_schedule_defaults_v1"]);
  assert.equal(preflight.reads.length, 0);
  for (const error of [{ message: "TypeError: Failed to fetch", code: "" }, { name: "AbortError" }, { message: "TypeError: Load failed" }]) {
    assert.equal(isUncertainClassWrite(error), true);
  }
});

test("confirmation obeys the original owner before and after its bounded fresh read", async () => {
  for (const invalidateBefore of [true, false]) {
    let active = true;
    let resolveRead;
    const f = fixture(() => { if (invalidateBefore) active = false; return { error: lostResponse }; }, undefined,
      () => new Promise(resolve => { resolveRead = resolve; }));
    const saving = f.service.updateClass(fullRecord, { confirmCloseResult: { isCurrent: () => active } });
    const rejected = assert.rejects(saving, { code: "CLASS_CLOSE_RESULT_UNCERTAIN" });
    if (!invalidateBefore) {
      while (!resolveRead) await new Promise(resolve => setImmediate(resolve));
      active = false;
      resolveRead({ data: closedDetail() });
    }
    await rejected;
    assert.equal(f.reads.length, invalidateBefore ? 0 : 1);
    assert.equal(f.calls.length, 1);
  }
});

test("installed transport uses separate bounded 8-second write and confirmation reads without retry", async () => {
  const originalTimeout = AbortSignal.timeout;
  const writeController = new AbortController();
  const readController = new AbortController();
  const deadlines = [];
  const requests = [];
  const started = Promise.withResolvers();
  AbortSignal.timeout = milliseconds => {
    deadlines.push(milliseconds);
    return deadlines.length === 1 ? writeController.signal : readController.signal;
  };
  try {
    const client = createClient("https://synthetic.invalid", "synthetic-anon-key", {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: async (url, { signal }) => {
        requests.push(new URL(url).pathname);
        if (requests.length === 1) {
          started.resolve();
          return new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }));
        }
        return new Response(JSON.stringify(closedDetail()), { status: 200, headers: { "content-type": "application/json" } });
      } },
    });
    const service = createManagementService({ supabase: client,
      probeRegistrationRuntime: async () => ({ mode: "ready" }),
      refreshPublicClassesCache: async () => ({ status: "refreshed" }) });
    const saving = service.updateClass(fullRecord, confirmOptions());
    await started.promise;
    writeController.abort(new DOMException("response lost", "TimeoutError"));
    assert.equal((await saving).closeConfirmation, "current-state");
    assert.deepEqual(requests, ["/rest/v1/rpc/update_class_operational_v1", "/rest/v1/rpc/get_management_detail_v1"]);
    assert.deepEqual(deadlines, [8000, 8000, 3000]);
  } finally { AbortSignal.timeout = originalTimeout; }
});

test("normalized ownership compares exactly the transmitted metadata, without inventing legacy schedule changes", async () => {
  const detail = closedDetail();
  detail.record.teacher = "projection"; detail.record.schedule = "projection"; detail.record.classroom = "projection";
  const f = fixture(() => ({ error: lostResponse }), undefined, () => ({ data: detail }));
  assert.equal((await f.service.updateClass(fullRecord, { ...confirmOptions(), scheduleOwnership: "normalized" })).closeConfirmation, "current-state");
  for (const key of ["teacher", "schedule", "room"]) assert.equal(Object.hasOwn(f.calls[0].args.p_patch, key), false);
});

test("both automatic and manual confirmation retire only their successful intent key", async () => {
  for (const manual of [false, true]) {
    let matches = !manual;
    const f = fixture(() => ({ error: lostResponse }), undefined, () => {
      const detail = closedDetail(); if (!matches) detail.record.status = "수강";
      return { data: detail };
    });
    if (manual) {
      let pending;
      await assert.rejects(f.service.updateClass(fullRecord, confirmOptions()), error => { pending = error; return true; });
      await assert.rejects(pending.confirm(), { code: "CLASS_CLOSE_RESULT_UNCERTAIN" });
      assert.equal(f.generated(), 1);
      assert.equal(f.calls.length, 1);
      matches = true;
      await pending.confirm();
    } else await f.service.updateClass(fullRecord, confirmOptions());
    await f.service.updateClass(fullRecord, confirmOptions());
    assert.equal(f.calls.length, 2);
    assert.notEqual(f.calls[0].args.p_request_key, f.calls[1].args.p_request_key);
  }
});

test("only confirmed state invalidates the public cache, and cache failure preserves confirmation", async () => {
  for (const mode of ["complete", "pending", "throws"]) {
    let closed = false;
    let invalidations = 0;
    const f = fixture(() => ({ error: lostResponse }), async () => {
      invalidations++;
      if (mode === "throws") throw new Error("cache unavailable");
      return { status: mode };
    }, () => { const detail = closedDetail(); if (!closed) detail.record.status = "수강"; return { data: detail }; });
    let pending;
    await assert.rejects(f.service.updateClass(fullRecord, confirmOptions()), error => { pending = error; return true; });
    assert.equal(invalidations, 0);
    await assert.rejects(pending.confirm(), { code: "CLASS_CLOSE_RESULT_UNCERTAIN" });
    assert.equal(invalidations, 0);
    closed = true;
    const result = await pending.confirm();
    assert.equal(result.closeConfirmation, "current-state");
    assert.equal(result.publicClassesCacheRefresh.status, mode === "complete" ? "complete" : "pending");
    assert.equal(invalidations, 1);
    assert.equal(f.calls.length, 1);
  }
});

test("confirmed state does not wait indefinitely for cache session or transport recovery", async () => {
  const timeout = AbortSignal.timeout;
  const cacheDeadline = new AbortController();
  const started = Promise.withResolvers();
  AbortSignal.timeout = ms => ms === 3000 ? cacheDeadline.signal : timeout(ms);
  try {
    const f = fixture(() => ({ error: lostResponse }), () => { started.resolve(); return new Promise(() => {}); }, () => ({ data: closedDetail() }));
    const saving = f.service.updateClass(fullRecord, confirmOptions());
    await started.promise;
    cacheDeadline.abort(new DOMException("cache deadline", "TimeoutError"));
    const result = await saving;
    assert.equal(result.closeConfirmation, "current-state");
    assert.equal(result.publicClassesCacheRefresh.status, "pending");
    assert.equal(f.calls.length, 1);
    assert.equal(f.reads.length, 1);
  } finally { AbortSignal.timeout = timeout; }
});

test("a valid direct close receipt returns even when post-commit cache auth hangs", { timeout: 1000 }, async () => {
  const timeout = AbortSignal.timeout;
  const cacheDeadline = new AbortController();
  const started = Promise.withResolvers();
  const lateAuth = Promise.withResolvers();
  const deadlines = [];
  AbortSignal.timeout = ms => {
    deadlines.push(ms);
    return ms === 3000 ? cacheDeadline.signal : timeout(ms);
  };
  try {
    const f = fixture(() => ({ data: receipt, error: null }), () => {
      started.resolve();
      return lateAuth.promise;
    });
    const saving = f.service.updateClass(record);
    await started.promise;
    assert.equal(deadlines.includes(3000), true, "cache wait must have a separate deadline");
    cacheDeadline.abort(new DOMException("cache deadline", "TimeoutError"));
    const result = await saving;
    assert.deepEqual(result, { ...receipt.closeResult, publicClassesCacheRefresh: { status: "pending" } });
    lateAuth.reject(new Error("late cache authentication failure"));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(f.calls.length, 1);
    assert.equal(f.reads.length, 0);
  } finally {
    lateAuth.resolve({ status: "complete" });
    AbortSignal.timeout = timeout;
  }
});

test("timetableOperationalErrorMessage translates class-close SQL errors into Korean", () => {
  const cases = [
    [{ code: "23514", message: "class_close_open_admission_batch" }, /등록 진행 중/],
    [{ code: "23514", message: "class_close_roster_invalid" }, /명단 정보/],
    [{ code: "23514", message: "class_already_closed" }, /이미 종강/],
    [{ code: "23514", message: "class_close_refresh_required" }, /새로고침/],
    [{ code: "42501", message: "class_schedule_forbidden" }, /권한/],
    [{ code: "42501", message: "class_close_requires_rpc" }, /권한/],
    [{ code: "P0002", message: "class_close_not_found" }, /찾을 수 없습니다/],
    [{ code: "P0002", message: "class_schedule_not_found" }, /찾을 수 없습니다/],
  ];
  for (const [error, expected] of cases) {
    assert.match(
      timetableOperationalErrorMessage(error, "fallback"),
      expected,
      `${error.message} should map to a readable Korean message`,
    );
  }
});

function queryClientFixture(rpcRun, tables = {}) {
  const calls = [];
  const createChain = (tableName) => {
    const state = { filters: {}, neqFilters: {}, notNullCols: [], inMap: {}, orExpr: "", limitValue: null, orders: [], hasAbort: false, retryValue: undefined };
    const chain = {
      select() { return chain; },
      eq(col, val) { state.filters[col] = val; return chain; },
      neq(col, val) { state.neqFilters[col] = val; return chain; },
      not(col, op, val) { if (op === "is" && val === null) state.notNullCols.push(col); return chain; },
      or(expr) { state.orExpr = expr; return chain; },
      in(col, vals) { state.inMap[col] = vals; return chain; },
      order(col, opts) { state.orders.push({ col, ascending: opts?.ascending !== false }); return chain; },
      limit(n) { state.limitValue = n; return chain; },
      abortSignal(signal) { state.hasAbort = signal instanceof AbortSignal; return chain; },
      retry(enabled) { state.retryValue = enabled; return chain; },
      then(resolve, reject) {
        return Promise.resolve().then(() => {
          calls.push({ table: tableName, state });
          if (typeof tables === "function") return tables(tableName, state);
          const entry = tables[tableName];
          if (entry instanceof Error || entry?.error) {
            return { data: null, error: entry instanceof Error ? entry : entry.error };
          }
          let rows = Array.isArray(entry) ? [...entry] : [];
          for (const [col, val] of Object.entries(state.filters)) {
            rows = rows.filter(row => row[col] === val);
          }
          for (const [col, val] of Object.entries(state.neqFilters)) {
            rows = rows.filter(row => row[col] !== val);
          }
          for (const col of state.notNullCols) {
            rows = rows.filter(row => row[col] !== null && row[col] !== undefined);
          }
          if (state.orExpr === "status.eq.planned,admission_batch_id.not.is.null") {
            rows = rows.filter(row => row.status === "planned" || (row.admission_batch_id !== null && row.admission_batch_id !== undefined));
          }
          for (const [col, vals] of Object.entries(state.inMap)) {
            rows = rows.filter(row => vals.includes(row[col]));
          }
          if (state.orders.length > 0) {
            rows.sort((a, b) => {
              for (const { col, ascending } of state.orders) {
                const av = String(a[col] ?? "");
                const bv = String(b[col] ?? "");
                if (av !== bv) return ascending ? av.localeCompare(bv) : bv.localeCompare(av);
              }
              return 0;
            });
          }
          return { data: rows.slice(0, state.limitValue ?? rows.length), error: null };
        }).then(resolve, reject);
      },
    };
    return chain;
  };
  const client = {
    rpc(_name, args) {
      return {
        abortSignal() { return this; },
        retry() { return this; },
        then(resolve, reject) { return Promise.resolve().then(() => rpcRun(args)).then(resolve, reject); },
      };
    },
    from(tableName) { return createChain(tableName); },
  };
  const service = createManagementService({
    supabase: client,
    generateId: () => "20000000-0000-4000-8000-000000000099",
    probeRegistrationRuntime: async () => ({ mode: "ready" }),
    refreshPublicClassesCache: async () => ({ status: "ready" }),
  });
  return { service, calls };
}

test("class_close_open_admission_batch enriches active, not_registered orphan, and soft-archived track blockers", async () => {
  const f = queryClientFixture(
    () => ({ data: null, error: { code: "23514", message: "class_close_open_admission_batch" } }),
    {
      ops_registration_enrollments: [
        { id: "enr-1", track_id: "trk-1", admission_batch_id: null, status: "planned", class_id: id, created_at: "2026-12-01" },
        { id: "enr-2", track_id: "trk-2", admission_batch_id: null, status: "planned", class_id: id, created_at: "2026-12-02" },
        { id: "enr-3", track_id: "trk-archived", admission_batch_id: null, status: "planned", class_id: id, created_at: "2026-12-03" },
        { id: "enr-done", track_id: "trk-done", admission_batch_id: "batch-done", status: "enrolled", class_id: id, created_at: "2026-12-04" },
      ],
      ops_registration_admission_batches: [
        { id: "batch-done", task_id: "task-done", status: "completed" },
      ],
      ops_registration_subject_tracks: [
        { id: "trk-1", task_id: "task-1", subject: "수학", workflow_status: "enrollment_requested" },
        { id: "trk-2", task_id: "task-2", subject: "영어", workflow_status: "not_registered" },
      ],
      ops_tasks: [
        { id: "task-1", student_name: "김민수", title: "김민수 등록", status: "in_progress" },
        { id: "task-2", student_name: "박영희", title: "박영희 등록", status: "canceled" },
      ],
    },
  );
  await assert.rejects(f.service.updateClass({ id, status: "종강" }, { bulkStatusOnly: true }), error => {
    const message = timetableOperationalErrorMessage(error, "fallback");
    assert.match(message, /김민수\(수학·등록 요청\)/);
    assert.match(message, /박영희\(영어·미등록·예정등록 잔존\)/);
    assert.match(message, /숨김 과목 예정등록 1건/);
    assert.match(message, /관리자 정리가 필요합니다/);
    assert.equal(error.classCloseBlockers.length, 3);
    return error.message === "class_close_open_admission_batch";
  });
  for (const call of f.calls) {
    assert.equal(call.state.hasAbort, true);
    assert.equal(call.state.retryValue, false);
    assert.equal(call.state.limitValue, 20);
  }
  const tasksCall = f.calls.find(call => call.table === "ops_tasks");
  assert.deepEqual(tasksCall.state.inMap.id, ["task-1", "task-2"]);
});

test("class_close_open_admission_batch falls back cleanly when blocker lookup fails or is unavailable", async () => {
  const withoutFrom = fixture(() => ({ data: null, error: { code: "23514", message: "class_close_open_admission_batch" } }));
  await assert.rejects(withoutFrom.service.updateClass({ id, status: "종강" }, { bulkStatusOnly: true }), error => {
    const message = timetableOperationalErrorMessage(error, "fallback");
    assert.equal(message, "등록 진행 중(예정 등록 또는 미완료 입학 배치)인 학생이 있어 종강할 수 없습니다. 등록관리에서 먼저 완료하거나 취소해 주세요.");
    return error.message === "class_close_open_admission_batch";
  });

  const failingLookup = queryClientFixture(
    () => ({ data: null, error: { code: "23514", message: "class_close_open_admission_batch" } }),
    { ops_registration_enrollments: { error: { code: "42501", message: "denied" } } },
  );
  await assert.rejects(failingLookup.service.updateClass({ id, status: "종강" }, { bulkStatusOnly: true }), error => {
    const message = timetableOperationalErrorMessage(error, "fallback");
    assert.equal(message, "등록 진행 중(예정 등록 또는 미완료 입학 배치)인 학생이 있어 종강할 수 없습니다. 등록관리에서 먼저 완료하거나 취소해 주세요.");
    return error.message === "class_close_open_admission_batch";
  });
});

test("class_close_open_admission_batch surfaces an older planned blocker even after 25 newer completed admissions", async () => {
  const completedRows = Array.from({ length: 25 }, (_, i) => ({
    id: `enr-done-${String(i + 1).padStart(2, "0")}`,
    track_id: `trk-done-${i + 1}`,
    admission_batch_id: `batch-done-${i + 1}`,
    status: "enrolled",
    class_id: id,
    created_at: `2026-12-${String(Math.min(28, i + 2)).padStart(2, "0")}T12:${String(i).padStart(2, "0")}:00Z`,
  }));
  const olderPlanned = {
    id: "enr-planned-old",
    track_id: "trk-planned-old",
    admission_batch_id: null,
    status: "planned",
    class_id: id,
    created_at: "2026-10-01T09:00:00Z",
  };
  const f = queryClientFixture(
    () => ({ data: null, error: { code: "23514", message: "class_close_open_admission_batch" } }),
    {
      ops_registration_enrollments: [...completedRows, olderPlanned],
      ops_registration_admission_batches: completedRows.map((_, i) => ({
        id: `batch-done-${i + 1}`,
        task_id: `task-done-${i + 1}`,
        status: "completed",
      })),
      ops_registration_subject_tracks: [
        { id: "trk-planned-old", task_id: "task-planned-old", subject: "수학", workflow_status: "enrollment_requested", pipeline_status: "enrollment_decided" },
      ],
      ops_tasks: [
        { id: "task-planned-old", student_name: "오래된학생", title: "등록", status: "in_progress" },
      ],
    },
  );
  await assert.rejects(f.service.updateClass({ id, status: "종강" }, { bulkStatusOnly: true }), error => {
    const message = timetableOperationalErrorMessage(error, "fallback");
    assert.ok(Array.isArray(error.classCloseBlockers), "older planned blocker must not be truncated out by 25 completed rows");
    assert.equal(error.classCloseBlockers.length, 1);
    assert.match(message, /오래된학생/);
    assert.match(message, /수학/);
    return error.message === "class_close_open_admission_batch";
  });
});

test("class_close_open_admission_batch includes registration deep-link identifiers and completed-tab guidance for leftover planned rows", async () => {
  const f = queryClientFixture(
    () => ({ data: null, error: { code: "23514", message: "class_close_open_admission_batch" } }),
    {
      ops_registration_enrollments: [
        { id: "enr-reg", track_id: "trk-reg", admission_batch_id: null, status: "planned", class_id: id, created_at: "2026-12-20T09:00:00Z" },
        { id: "enr-consult", track_id: "trk-consult", admission_batch_id: null, status: "planned", class_id: id, created_at: "2026-12-21T09:00:00Z" },
        { id: "enr-arch", track_id: "trk-arch", admission_batch_id: null, status: "planned", class_id: id, created_at: "2026-12-22T09:00:00Z" },
      ],
      ops_registration_admission_batches: [],
      ops_registration_subject_tracks: [
        { id: "trk-reg", task_id: "task-reg", subject: "수학", workflow_status: "registered", pipeline_status: "inquiry" },
        { id: "trk-consult", task_id: "task-consult", subject: "영어", workflow_status: "consultation_completed", pipeline_status: "inquiry" },
      ],
      ops_tasks: [
        { id: "task-reg", student_name: "등록완료학생", title: "등록", status: "requested" },
        { id: "task-consult", student_name: "상담완료학생", title: "등록", status: "requested" },
      ],
    },
  );
  await assert.rejects(f.service.updateClass({ id, status: "종강" }, { bulkStatusOnly: true }), error => {
    const message = timetableOperationalErrorMessage(error, "fallback");
    assert.match(message, /등록완료학생\(수학·등록완료·예정등록 잔존\)/);
    assert.match(message, /상담완료학생\(영어·상담 완료·예정등록 잔존\)/);
    assert.match(message, /완료 탭/);

    const items = extractClassCloseBlockers(error, { classId: id, className: "고1B 공통수학2" });
    assert.equal(items.length, 3);

    const registeredItem = items.find((item) => item.enrollmentId === "enr-reg");
    assert.ok(registeredItem, "registered blocker must carry enrollmentId");
    assert.equal(registeredItem.taskId, "task-reg");
    assert.equal(registeredItem.trackId, "trk-reg");
    assert.equal(registeredItem.classId, id);
    assert.equal(registeredItem.className, "고1B 공통수학2");
    assert.equal(registeredItem.tabLabel, "완료");
    assert.equal(registeredItem.href, "/admin/registration?taskId=task-reg&trackId=trk-reg");

    const consultItem = items.find((item) => item.enrollmentId === "enr-consult");
    assert.ok(consultItem);
    assert.equal(consultItem.tabLabel, "상담 완료");
    assert.equal(consultItem.href, "/admin/registration?taskId=task-consult&trackId=trk-consult");

    const archivedItem = items.find((item) => item.enrollmentId === "enr-arch");
    assert.ok(archivedItem);
    assert.equal(archivedItem.archivedTrack, true);
    assert.equal(archivedItem.href, null);
    return error.message === "class_close_open_admission_batch";
  });
});

test("formatClassCloseAutoReleasedNotice summarizes auto-released planned enrollments for single and bulk class close", () => {
  const singleResult = {
    id,
    classId: id,
    status: "종강",
    canceledPlannedCount: 2,
    canceledPlannedEnrollmentIds: ["enr-1", "enr-2"],
    canceledPlannedEnrollments: [
      { enrollmentId: "enr-1", taskId: "task-1", trackId: "trk-1", studentName: "합성학생A", subject: "수학", workflowStatus: "registered" },
      { enrollmentId: "enr-2", taskId: "task-2", trackId: "trk-2", studentName: "합성학생B", subject: "수학", workflowStatus: "enrollment_requested" },
    ],
  };

  const extracted = extractClassCloseAutoReleasedPlanned(singleResult, { className: "고1B 공통수학2" });
  assert.equal(extracted.count, 2);
  assert.equal(extracted.items.length, 2);
  assert.equal(extracted.items[0].className, "고1B 공통수학2");

  const singleNotice = formatClassCloseAutoReleasedNotice(
    [{ result: singleResult, className: "고1B 공통수학2" }],
    { mode: "single" },
  );
  assert.equal(
    singleNotice,
    "예정 등록 2건 자동 해제됨 (합성학생A(수학·등록완료), 합성학생B(수학·등록 요청))",
  );

  const bulkNotice = formatClassCloseAutoReleasedNotice(
    [
      { result: singleResult, className: "고1B 공통수학2" },
      {
        result: {
          id: "class-2",
          status: "종강",
          canceledPlannedCount: 2,
          canceledPlannedEnrollments: [
            { enrollmentId: "enr-3", taskId: "task-3", trackId: "trk-3", studentName: "합성학생C", subject: "영어", workflowStatus: "not_registered" },
            { enrollmentId: "enr-4", taskId: "task-4", trackId: "trk-4", studentName: "합성학생D", subject: "영어", workflowStatus: "consultation_completed" },
          ],
        },
        className: "중1B",
      },
    ],
    { mode: "bulk", closedCount: 2 },
  );
  assert.equal(
    bulkNotice,
    "선택 2건 종강 완료 · 예정 등록 4건 자동 해제됨 (고1B 공통수학2: 합성학생A(수학·등록완료), 고1B 공통수학2: 합성학생B(수학·등록 요청), 중1B: 합성학생C(영어·미등록), 외 1건)",
  );

  assert.equal(
    formatClassCloseAutoReleasedNotice([{ result: { id, status: "종강", canceledPlannedCount: 0 } }], { mode: "single" }),
    "",
  );
});
