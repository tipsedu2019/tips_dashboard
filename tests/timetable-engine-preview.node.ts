import assert from "node:assert/strict";
import test from "node:test";
import type { PlanSlot, PlanSnapshot, PlanItemDraft } from "../src/features/academic/timetable-plan-contract.ts";
import { presetEditPush } from "../src/features/academic/timetable-engine-push.ts";
import { evaluateSchedulePush } from "../src/features/academic/timetable-validation-engine/index.ts";
import { createTimetableEngineHandler } from "../src/features/academic/server/timetable-engine-handler.ts";
import { createTimetableDashboardEngineRelay } from "../src/features/academic/server/timetable-dashboard-engine-relay.ts";

const id = (n: number) => `80000000-0000-4000-8000-${String(n).padStart(12,"0")}`;
const planId = id(1), itemId = id(2), source = id(3), appliedItem = id(7);
const base: PlanSlot = { id: id(4), planId, itemId, weekday: 1, startMinute: 800, endMinute: 860,
  teacherId: id(5), classroomId: id(6), sourceSlotId: source, teacherName: "fixture-teacher-label" };
const applied: PlanSlot = { ...base, id: id(8), itemId: appliedItem, startMinute: 900, endMinute: 960 };
const outside: PlanSlot = { ...applied, id: id(9), itemId: id(10), weekday: 2 };
const item: PlanItemDraft = { id: itemId, planId, name: "fixture-private-class-name", subject: "영어", subjectAreaKey: null,
  grade: "", capacity: null, tuition: null, defaultTeacherId: null, defaultClassroomId: null, durationMinutes: 60, pendingSlots: [] };
const snapshot: PlanSnapshot = {
  plan: { id: planId, name: "fixture-private-preset-name", state: "draft", metaRevision: 1, changeSequence: 2,
    targetStartDate: null, targetEndDate: null },
  slots: [base, outside], items: [], appliedSnapshots: [{ itemId: appliedItem, slots: [applied] }], members: [],
  permissions: { canEdit: true, canManage: true, canTransfer: true },
  asOfDate: "2026-12-03", complete: true, datedComplete: true, shadowSlots: [], shadowClasses: [],
  unresolvedOccupancies: [], shadowFingerprint: "fixture", datedSessions: [], datedUnresolvedOccupancies: [],
  datedFingerprint: "fixture", capacity: { itemCount: 3, slotCount: 3, maxItems: 500, maxSlots: 2000, exceeded: false },
  catalogs: {
    teachers: [{ id: id(5), name: "fixture-teacher-label", isVisible: true, subjects: ["영어"] }],
    classrooms: [{ id: id(6), name: "fixture-classroom-label", isVisible: true, subjects: [] }],
  },
};
const token = "synthetic-fixture-only-not-an-actual-token";
const endpoint = "https://validator.invalid/validate";
const relayUrl = "https://dashboard.invalid/api/admin/timetable/engine-preview";
const env = { TIMETABLE_VALIDATION_PREVIEW: "true", TIMETABLE_VALIDATION_SEND_TOKEN: token, TIMETABLE_VALIDATION_SEND_URL: endpoint };
const time = "2026-12-03T10:50:00.000Z";
const edit = { operation: "save" as const, item, slots: [{ ...base, startMinute: 885, endMinute: 945 }] };
const input = (body: string, auth = "viewer-session-token") => new Request(relayUrl, {
  method: "POST", body, headers: { authorization: `Bearer ${auth}`, "content-type": "application/json" },
});

test("dashboard preset sends a minimal push and receives checked-at plus actual conflicts from the stateless engine", async () => {
  const payload = presetEditPush(snapshot, edit);
  assert.ok(payload);
  const body = JSON.stringify(payload);
  for (const omitted of ["fixture-teacher-label", "fixture-classroom-label", "fixture-private-class-name", "fixture-private-preset-name", outside.id]) {
    assert.ok(!body.includes(omitted), `must omit ${omitted}`);
  }
  const handle = createTimetableEngineHandler({ token, evaluate: value => evaluateSchedulePush(value, () => new Date(time)) });
  let forwarded = 0;
  const relay = createTimetableDashboardEngineRelay({
    env,
    authorize: async (provided, requested) => { assert.equal(provided, "viewer-session-token"); assert.equal(requested, planId); return true; },
    fetcher: async (url, init) => {
      forwarded++;
      assert.equal(String(url), endpoint);
      assert.equal(new Headers(init?.headers).get("authorization"), `Bearer ${token}`);
      return handle(new Request(url, init));
    },
  });
  const response = await relay(input(body));
  assert.equal(response.status, 200);
  assert.equal(forwarded, 1);
  const result = await response.json() as ReturnType<typeof evaluateSchedulePush>;
  assert.deepEqual(Object.keys(result).sort(), ["checkedAt", "conflicts"]);
  assert.equal(result.checkedAt, time);
  assert.deepEqual(new Set(result.conflicts.map(row => row.kind)), new Set(["classroom", "teacher"]));
  assert.ok(result.conflicts.every(conflict => [conflict.slotId, conflict.otherSlotId].includes(applied.id)));
});

test("no-change or display-only edit never pushes; permission/PII/feature-off fail before network", async () => {
  assert.equal(presetEditPush(snapshot, { ...edit, slots: [{ ...base, teacherName: "different label" }] }), null);
  assert.equal(presetEditPush(snapshot, { operation: "delete", itemId }), null);
  const payload = presetEditPush(snapshot, edit);
  assert.ok(payload);
  const fetcher = async () => { assert.fail("must never send"); };
  const relay = createTimetableDashboardEngineRelay({ env, authorize: async () => false, fetcher });
  assert.equal((await relay(input(JSON.stringify(payload)))).status, 403);
  assert.equal((await relay(input(JSON.stringify({ ...payload, privateStudentName: "do-not-send" })))).status, 400);
  const off = createTimetableDashboardEngineRelay({ env: {}, authorize: async () => true, fetcher });
  assert.equal((await off(input(JSON.stringify(payload)))).status, 503);
});

test("default relay checks the exact visible plan ID using caller RLS, never loads a plan list", async () => {
  const payload = presetEditPush(snapshot, edit);
  assert.ok(payload);
  let reads = 0;
  let sends = 0;
  let visible = false;
  const relay = createTimetableDashboardEngineRelay({
    env: { ...env, NEXT_PUBLIC_SUPABASE_URL: "https://supabase.invalid", NEXT_PUBLIC_SUPABASE_ANON_KEY: "synthetic-public-key" },
    supabaseFetcher: async (input, init) => {
      reads++;
      const url = new URL(String(input));
      assert.equal(url.pathname, "/rest/v1/timetable_plans");
      assert.deepEqual(Object.fromEntries(url.searchParams), { select: "id", id: `eq.${planId}` });
      assert.equal(new Headers(init?.headers).get("authorization"), "Bearer viewer-session-token");
      assert.ok(init?.signal);
      return Response.json(visible ? [{ id: planId }] : []);
    },
    fetcher: async () => { sends++; return Response.json({ conflicts: [], checkedAt: time }); },
  });
  assert.equal((await relay(input(JSON.stringify(payload)))).status, 403);
  assert.equal(reads, 1);
  assert.equal(sends, 0);
  visible = true;
  assert.equal((await relay(input(JSON.stringify(payload)))).status, 200);
  assert.equal(reads, 2);
  assert.equal(sends, 1);
});
