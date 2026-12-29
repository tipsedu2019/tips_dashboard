import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { withRpcQueryControls } from "./helpers/rpc-query-fixture.mjs";

import { createManagementService } from "../src/features/management/management-service.js";

const CLASS_ID = "10000000-0000-4000-8000-000000000201";
const REQUEST_KEY = "20000000-0000-4000-8000-000000000201";

function makeRpcQuery(result) {
  return {
    abortSignal(signal) {
      assert.equal(signal instanceof AbortSignal, true);
      return {
        retry(enabled) {
          assert.equal(enabled, false);
          return Promise.resolve(result);
        },
      };
    },
  };
}

function makeClassCloseClient() {
  const calls = [];

  return {
    calls,
    from(table) {
      assert.equal(table, "classes");
      return {
        upsert(payload) {
          calls.push(["upsert", payload]);
          return {
            async select() {
              return { data: [{ ...payload }], error: null };
            },
          };
        },
        update() {
          throw new Error("raw class close invoked");
        },
      };
    },
    rpc(name, args) {
      calls.push(["rpc", name, args]);
      if (name === "update_class_operational_v1") return makeRpcQuery({ data: { closeResult: { id: CLASS_ID, classId: CLASS_ID, status: "종강", removedStudentCount: 2 } }, error: null });
      return makeRpcQuery({
        data: {
          id: CLASS_ID,
          classId: CLASS_ID,
          status: "종강",
          removedStudentCount: 2,
        },
        error: null,
      });
    },
  };
}

test("saving a class as closed commits metadata and the existing roster close through one gateway", async () => {
  const client = makeClassCloseClient();
  const service = createManagementService({
    supabase: client,
    generateId: () => REQUEST_KEY,
    probeRegistrationRuntime: async () => ({ mode: "ready", version: 1 }),
    refreshPublicClassesCache: async () => ({ status: "ready" }),
  });

  const result = await service.updateClass({
    id: CLASS_ID,
    name: "테스트",
    subject: "수학",
    grade: "중1",
    status: "종강",
    studentIds: ["student-1"],
    waitlistIds: ["student-2"],
  });

  assert.equal(result.status, "종강");
  assert.deepEqual(client.calls, [
    ["rpc", "update_class_operational_v1", {
      p_class_id: CLASS_ID,
      p_request_key: REQUEST_KEY,
      p_expected_schedule_plan: null,
      p_patch: {
        name: "테스트", class_type: "정규", subject: "수학", subject_area_key: null,
        grade: "중1", teacher: "", schedule: "", room: "", capacity: 0, fee: 0,
        status: "종강", textbook_ids: [],
      },
    }],
  ]);
});

test("bulk close submits only status and does not resolve or rewrite schedule and textbooks", async () => {
  const client = makeClassCloseClient();
  const service = createManagementService({
    supabase: client,
    generateId: () => REQUEST_KEY,
    probeRegistrationRuntime: async () => ({ mode: "ready", version: 1 }),
    refreshPublicClassesCache: async () => ({ status: "ready" }),
  });

  await service.updateClass({
    id: CLASS_ID, status: "종강", name: "목록의 이전 이름",
    teacher: "목록의 이전 교사", schedule: "월 18:00-19:00", textbook_ids: ["textbook-1"],
  }, { bulkStatusOnly: true, resolveScheduleOwnership: true });

  assert.deepEqual(client.calls, [
    ["rpc", "update_class_operational_v1", {
      p_class_id: CLASS_ID, p_request_key: REQUEST_KEY, p_expected_schedule_plan: null,
      p_patch: { status: "종강" },
    }],
  ]);
});

test("legacy class archive entry point also uses the atomic close RPC", async () => {
  const client = makeClassCloseClient();
  const service = createManagementService({
    supabase: client,
    generateId: () => REQUEST_KEY,
    refreshPublicClassesCache: async () => ({ status: "ready" }),
  });

  const result = await service.deleteClass(CLASS_ID);

  assert.equal(result.status, "종강");
  assert.deepEqual(client.calls, [["rpc", "close_class_atomic_v1", {
    p_class_id: CLASS_ID,
    p_request_key: REQUEST_KEY,
  }]]);
});

test("an ambiguous class close retry reuses the same request key", async () => {
  const rpcCalls = [];
  let generated = 0;
  const client = {
    rpc(name, args) {
      rpcCalls.push([name, args]);
      if (rpcCalls.length === 1) {
        return makeRpcQuery({ data: null, error: new Error("network response lost") });
      }
      return makeRpcQuery({
        data: { id: CLASS_ID, classId: CLASS_ID, status: "종강" },
        error: null,
      });
    },
  };
  const service = createManagementService({
    supabase: client,
    generateId: () => {
      generated += 1;
      return generated === 1
        ? "20000000-0000-4000-8000-000000000301"
        : "20000000-0000-4000-8000-000000000302";
    },
    refreshPublicClassesCache: async () => ({ status: "ready" }),
  });

  await assert.rejects(service.deleteClass(CLASS_ID), /network response lost/);
  const result = await service.deleteClass(CLASS_ID);

  assert.equal(result.status, "종강");
  assert.equal(generated, 1);
  assert.equal(rpcCalls.length, 2);
  assert.equal(rpcCalls[0][1].p_request_key, rpcCalls[1][1].p_request_key);
});

test("a post-close cache refresh retry replays the committed request key", async () => {
  const rpcCalls = [];
  let generated = 0;
  let refreshCalls = 0;
  const client = {
    rpc(name, args) {
      rpcCalls.push([name, args]);
      return makeRpcQuery({
        data: { id: CLASS_ID, classId: CLASS_ID, status: "종강" },
        error: null,
      });
    },
  };
  const service = createManagementService({
    supabase: client,
    generateId: () => {
      generated += 1;
      return generated === 1
        ? "20000000-0000-4000-8000-000000000401"
        : "20000000-0000-4000-8000-000000000402";
    },
    refreshPublicClassesCache: async () => {
      refreshCalls += 1;
      if (refreshCalls === 1) throw new Error("cache refresh response lost");
      return { status: "ready" };
    },
  });

  await assert.rejects(service.deleteClass(CLASS_ID), /cache refresh response lost/);
  const result = await service.deleteClass(CLASS_ID);

  assert.equal(result.status, "종강");
  assert.equal(generated, 1);
  assert.equal(rpcCalls.length, 2);
  assert.equal(rpcCalls[0][1].p_request_key, rpcCalls[1][1].p_request_key);
});

test("a successful close keeps its receipt key for an outer workflow retry", async () => {
  const rpcCalls = [];
  let generated = 0;
  const client = {
    rpc(name, args) {
      rpcCalls.push([name, args]);
      return makeRpcQuery({
        data: { id: CLASS_ID, classId: CLASS_ID, status: "종강" },
        error: null,
      });
    },
  };
  const service = createManagementService({
    supabase: client,
    generateId: () => {
      generated += 1;
      return generated === 1
        ? "20000000-0000-4000-8000-000000000501"
        : "20000000-0000-4000-8000-000000000502";
    },
    refreshPublicClassesCache: async () => ({ status: "ready" }),
  });

  await service.deleteClass(CLASS_ID);
  await service.deleteClass(CLASS_ID);

  assert.equal(generated, 1);
  assert.equal(rpcCalls.length, 2);
  assert.equal(rpcCalls[0][1].p_request_key, rpcCalls[1][1].p_request_key);
});

test("the detail save flow does not rewrite removed period group memberships", async () => {
  const pageSource = await readFile(
    new URL("../src/features/management/management-page.tsx", import.meta.url),
    "utf8",
  );

  assert.doesNotMatch(pageSource, /replaceClassGroupMemberships/);
});

for (const status of ["개강 준비", "수강"]) {
  for (const listedSchedule of ["화 17:30-18:30", "", undefined]) {
    test(`bulk status ${status} does not own list schedule (${JSON.stringify(listedSchedule)}) or other class facts`, async () => {
      const calls = [];
      const service = createManagementService({
        supabase: withRpcQueryControls({ async rpc(name, args) {
          calls.push([name, args]);
          if (name === "get_class_schedule_defaults_v1") return { data: { storageMode: "legacy" } };
          return { data: { classRow: { id: CLASS_ID, status } } };
        } }),
        generateId: () => REQUEST_KEY,
        probeRegistrationRuntime: async () => ({ mode: "ready" }),
        refreshPublicClassesCache: async () => ({ status: "complete" }),
      });
      const record = {
        id: CLASS_ID, status, name: "목록 이름", teacher: "목록 교사", room: "목록 강의실",
        textbook_ids: [], textbook_usage: {},
        ...(listedSchedule === undefined ? {} : { schedule: listedSchedule }),
      };
      await service.updateClass(record, { bulkStatusOnly: true, resolveScheduleOwnership: true });

      assert.deepEqual(calls.filter(([name]) => name === "update_class_operational_v1").map(([, args]) => args.p_patch), [{ status }]);
      assert.equal(calls.length, 1);
    });
  }
}

test("bulkStatusOnly with skipCacheRefresh skips runtime probe and per-row cache refresh", async () => {
  const client = makeClassCloseClient();
  let probes = 0;
  let refreshes = 0;
  const service = createManagementService({
    supabase: client,
    generateId: () => REQUEST_KEY,
    probeRegistrationRuntime: async () => {
      probes += 1;
      return { mode: "ready", version: 1 };
    },
    refreshPublicClassesCache: async () => {
      refreshes += 1;
      return { status: "refreshed" };
    },
  });

  const result = await service.updateClass(
    { id: CLASS_ID, status: "종강" },
    { bulkStatusOnly: true, skipCacheRefresh: true },
  );

  assert.equal(result.status, "종강");
  assert.equal(probes, 0);
  assert.equal(refreshes, 0);
  assert.equal(client.calls.length, 1);

  const cacheResult = await service.refreshPublicClassesCache("class");
  assert.equal(refreshes, 1);
  assert.deepEqual(cacheResult, { status: "refreshed" });
});

test("service.refreshPublicClassesCache bounds hangs and returns pending on error or timeout", async () => {
  const originalTimeout = AbortSignal.timeout;
  const deadlines = [];
  const timeoutController = new AbortController();
  AbortSignal.timeout = (ms) => {
    deadlines.push(ms);
    return ms === 3000 ? timeoutController.signal : originalTimeout(ms);
  };
  try {
    const failing = createManagementService({
      supabase: makeClassCloseClient(),
      refreshPublicClassesCache: async () => { throw new Error("cache down"); },
    });
    assert.deepEqual(await failing.refreshPublicClassesCache("class"), { status: "pending" });

    const started = Promise.withResolvers();
    const hanging = createManagementService({
      supabase: makeClassCloseClient(),
      refreshPublicClassesCache: () => {
        started.resolve();
        return new Promise(() => {});
      },
    });
    const pendingCall = hanging.refreshPublicClassesCache("class");
    await started.promise;
    timeoutController.abort(new DOMException("cache deadline", "TimeoutError"));
    assert.deepEqual(await pendingCall, { status: "pending" });
    assert.ok(deadlines.includes(3000));
  } finally {
    AbortSignal.timeout = originalTimeout;
  }
});
