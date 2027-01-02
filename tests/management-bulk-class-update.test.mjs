import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { createManagementService } from "../src/features/management/management-service.js";
import { timetableOperationalErrorMessage } from "../src/features/academic/timetable-operational-service.ts";

const CLASS_ID = "10000000-0000-4000-8000-000000000301";
const REQUEST_KEY = "20000000-0000-4000-8000-000000000301";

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

function makeBulkClient(storageMode = "legacy") {
  const calls = [];
  return {
    calls,
    rpc(name, args) {
      calls.push({ name, args });
      if (name === "get_class_schedule_defaults_v1") {
        return makeRpcQuery({ data: { storageMode }, error: null });
      }
      if (name === "update_class_operational_v1") {
        return makeRpcQuery({
          data: {
            classRow: { id: CLASS_ID, ...(args.p_patch || {}) },
            closeResult: null,
          },
          error: null,
        });
      }
      return makeRpcQuery({ data: null, error: null });
    },
  };
}

test("bulk teacher patch sends only teacher without textbook_ids, textbook_usage, fee, or capacity", async () => {
  const client = makeBulkClient("legacy");
  const service = createManagementService({
    supabase: client,
    generateId: () => REQUEST_KEY,
    probeRegistrationRuntime: async () => {
      throw new Error("probeRegistrationRuntime should be skipped for bulkPatchFields");
    },
  });

  await service.updateClass(
    { id: CLASS_ID, teacher: "김선생" },
    { bulkPatchFields: ["teacher"], resolveScheduleOwnership: true, skipCacheRefresh: true },
  );

  assert.deepEqual(client.calls.map((c) => c.name), [
    "get_class_schedule_defaults_v1",
    "update_class_operational_v1",
  ]);
  assert.deepEqual(client.calls[1].args.p_patch, { teacher: "김선생" });
});

test("bulk room patch sends only room without wiping textbooks or metadata", async () => {
  const client = makeBulkClient("shadow");
  const service = createManagementService({
    supabase: client,
    generateId: () => REQUEST_KEY,
    probeRegistrationRuntime: async () => {
      throw new Error("probeRegistrationRuntime should be skipped for bulkPatchFields");
    },
  });

  await service.updateClass(
    { id: CLASS_ID, room: "본관 3강" },
    { bulkPatchFields: ["room"], resolveScheduleOwnership: true, skipCacheRefresh: true },
  );

  assert.deepEqual(client.calls.map((c) => c.name), [
    "get_class_schedule_defaults_v1",
    "update_class_operational_v1",
  ]);
  assert.deepEqual(client.calls[1].args.p_patch, { room: "본관 3강" });
});

test("bulk teacher or room patch throws guidance error when schedule storage mode is normalized", async () => {
  for (const field of ["teacher", "room"]) {
    const client = makeBulkClient("normalized");
    const service = createManagementService({
      supabase: client,
      generateId: () => REQUEST_KEY,
      probeRegistrationRuntime: async () => null,
    });

    await assert.rejects(
      () => service.updateClass(
        { id: CLASS_ID, [field]: "변경값" },
        { bulkPatchFields: [field], resolveScheduleOwnership: true, skipCacheRefresh: true },
      ),
      /정규 시간표로 관리되는 수업은 수업 상세의 시간표에서 선생님\/강의실을 수정해 주세요\./,
    );
    assert.deepEqual(client.calls.map((c) => c.name), ["get_class_schedule_defaults_v1"]);
  }
});

test("bulk subject patch sends only subject and null subject_area_key", async () => {
  const client = makeBulkClient("legacy");
  const service = createManagementService({
    supabase: client,
    generateId: () => REQUEST_KEY,
    probeRegistrationRuntime: async () => {
      throw new Error("probeRegistrationRuntime should be skipped for bulkPatchFields");
    },
  });

  await service.updateClass(
    { id: CLASS_ID, subject: "영어", subject_area_key: null },
    { bulkPatchFields: ["subject", "subject_area_key"], skipCacheRefresh: true },
  );

  assert.deepEqual(client.calls.map((c) => c.name), ["update_class_operational_v1"]);
  assert.deepEqual(client.calls[0].args.p_patch, { subject: "영어", subject_area_key: null });
});

test("timetableOperationalErrorMessage maps class_schedule_catalog_invalid and class_schedule_validation to Korean", () => {
  assert.equal(
    timetableOperationalErrorMessage({ message: "class_schedule_catalog_invalid" }, "fallback"),
    "등록된 선생님 또는 강의실 정보를 확인할 수 없습니다. 입력값을 다시 확인해 주세요.",
  );
  assert.equal(
    timetableOperationalErrorMessage({ message: "class_schedule_validation" }, "fallback"),
    "수업 정보 형식이 올바르지 않습니다. 입력값을 다시 확인해 주세요.",
  );
});

test("compact() in management-page.tsx preserves textbook_ids and textbook_usage when absent from formState", async () => {
  const source = await readFile(new URL("../src/features/management/management-page.tsx", import.meta.url), "utf8");
  const compactStart = source.indexOf("function compact(formState: FormState");
  const compactEnd = source.indexOf("function getSavedClassId", compactStart);
  assert.ok(compactStart > 0 && compactEnd > compactStart);
  const compactBody = source.slice(compactStart, compactEnd);

  assert.match(compactBody, /if \(Object\.prototype\.hasOwnProperty\.call\(formState, "textbookIds"\)\)/);
  assert.match(compactBody, /if \(Object\.prototype\.hasOwnProperty\.call\(formState, "textbookUsage"\)\)/);
  assert.match(source, /if \(value === "과학"\)[\s\S]*?과학 과목으로 일괄 변경할 수 없습니다/);
});
