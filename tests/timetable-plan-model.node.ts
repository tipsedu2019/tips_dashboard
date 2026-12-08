import assert from "node:assert/strict";
import test from "node:test";

import type { PlanItem, PlanSlot, PlanSnapshot } from "../src/features/academic/timetable-plan-contract.ts";
import { createTimetablePlanController, moveSlot } from "../src/features/academic/timetable-plan-model.ts";
import type { TimetablePlanService } from "../src/features/academic/timetable-plan-service.ts";

const slot: PlanSlot = {
  id: "slot-a", itemId: "class-a", planId: "plan-a", weekday: 1,
  startMinute: 1033, endMinute: 1123, teacherId: "teacher-a",
  classroomId: "room-a", sourceSlotId: null,
};

test("moveSlot changes one slot without mutating the original or its duration", () => {
  const moved = moveSlot(slot, { weekday: 3, startMinute: 1038, teacherId: "teacher-b" });
  assert.deepEqual(moved, {
    ...slot, weekday: 3, startMinute: 1038, endMinute: 1128, teacherId: "teacher-b",
  });
  assert.notStrictEqual(moved, slot);
  assert.equal(slot.startMinute, 1033);
  assert.equal(slot.teacherId, "teacher-a");
});

test("moveSlot rejects noninteger, invalid weekday, and crossing-midnight targets", () => {
  for (const target of [
    { weekday: -1, startMinute: 1038 },
    { weekday: 7, startMinute: 1038 },
    { weekday: 1.5, startMinute: 1038 },
    { weekday: 1, startMinute: Number.NaN },
    { weekday: 1, startMinute: 1038.5 },
    { weekday: 1, startMinute: 1400 },
  ]) {
    assert.throws(() => moveSlot(slot, target), RangeError);
  }
  assert.deepEqual(moveSlot({ ...slot, startMinute: 1350, endMinute: 1440 },
    { weekday: 3, startMinute: 1350 }),
  { ...slot, weekday: 3, startMinute: 1350, endMinute: 1440 });
});

function makeOverlayItem(id: string, name: string, revision = 1, sourceClassId: string | null = null): PlanItem {
  return {
    id,
    planId: "plan-1",
    name,
    subject: "수학",
    subjectAreaKey: "math",
    grade: "고1",
    capacity: 12,
    tuition: 300000,
    defaultTeacherId: "t-1",
    defaultClassroomId: "r-1",
    durationMinutes: 90,
    pendingSlots: [],
    revision,
    sourceClassId,
    state: "draft",
    appliedClassId: null,
    appliedTransferId: null,
    appliedAt: null,
  };
}

function makeOverlaySlot(id: string, itemId: string, weekday: number, startMinute: number): PlanSlot {
  return {
    id,
    itemId,
    planId: "plan-1",
    weekday,
    startMinute,
    endMinute: startMinute + 90,
    teacherId: "t-1",
    classroomId: "r-1",
    sourceSlotId: null,
  };
}

test("controller overlay preserves filter-then-append order, revision metadata, and base snapshot immutability", async () => {
  const baseSnapshot: PlanSnapshot = {
    asOfDate: "2026-12-08",
    plan: {
      id: "plan-1",
      name: "테스트 프리셋",
      state: "draft",
      metaRevision: 1,
      changeSequence: 3,
      targetStartDate: null,
      targetEndDate: null,
    },
    items: [
      makeOverlayItem("item-1", "A반", 4, "src-1"),
      makeOverlayItem("item-2", "B반", 2, "src-2"),
      makeOverlayItem("item-3", "C반", 1, null),
    ],
    slots: [
      makeOverlaySlot("slot-1", "item-1", 1, 900),
      makeOverlaySlot("slot-2", "item-2", 2, 900),
      makeOverlaySlot("slot-3", "item-3", 3, 900),
    ],
    shadowSlots: [{
      id: "shadow-1",
      classId: "cls-1",
      sourceSlotId: "op-slot-1",
      weekday: 4,
      startMinute: 900,
      endMinute: 990,
      teacherId: "t-9",
      classroomId: "r-9",
      classRevision: 1,
    }],
    shadowClasses: [],
    unresolvedOccupancies: [],
    shadowFingerprint: "fp-shadow",
    datedSessions: [],
    datedUnresolvedOccupancies: [],
    datedFingerprint: "fp-dated",
    datedComplete: true,
    complete: true,
    catalogs: {
      teachers: [{ id: "t-1", name: "김강사", isVisible: true, subjects: ["수학"] }],
      classrooms: [{ id: "r-1", name: "1강", isVisible: true, subjects: ["수학"] }],
    },
    appliedSnapshots: [],
    members: [],
    permissions: { canManage: true, canEdit: true, canTransfer: true },
    capacity: { itemCount: 3, slotCount: 3, maxItems: 500, maxSlots: 2000, exceeded: false },
  };
  const service = {
    async readPlan() { return baseSnapshot; },
  } as unknown as TimetablePlanService;
  const controller = createTimetablePlanController({
    service,
    actorScope: "actor-overlay-test",
    planId: "plan-1",
    storage: null,
    autoSave: false,
  });
  await controller.load();

  // Edit item-1, then edit item-2, then edit item-1 again, then delete item-2, then add item-4
  controller.dispatch({
    operation: "save",
    item: { ...makeOverlayItem("item-1", "A반-1차"), pendingSlots: [] },
    slots: [makeOverlaySlot("slot-1a", "item-1", 1, 960)],
  });
  controller.dispatch({
    operation: "save",
    item: { ...makeOverlayItem("item-2", "B반-수정"), pendingSlots: [] },
    slots: [makeOverlaySlot("slot-2a", "item-2", 2, 960)],
  });
  controller.dispatch({
    operation: "save",
    item: { ...makeOverlayItem("item-1", "A반-2차"), pendingSlots: [] },
    slots: [makeOverlaySlot("slot-1b", "item-1", 1, 1020)],
  });
  controller.dispatch({ operation: "delete", itemId: "item-2" });
  controller.dispatch({
    operation: "save",
    item: { ...makeOverlayItem("item-4", "D반-신규"), pendingSlots: [] },
    slots: [makeOverlaySlot("slot-4", "item-4", 5, 900)],
  });

  const draft = controller.snapshot().draft;
  assert.ok(draft);
  // Untouched base item-3 stays first, then last-touched saves in order: item-1, item-4
  assert.deepEqual(draft.items.map((item) => item.id), ["item-3", "item-1", "item-4"]);
  assert.equal(draft.items[1].name, "A반-2차");
  assert.equal(draft.items[1].revision, 4);
  assert.equal(draft.items[1].sourceClassId, "src-1");
  assert.equal(draft.items[2].revision, 0);
  assert.equal(draft.items[2].sourceClassId, null);
  assert.deepEqual(draft.slots.map((s) => s.id), ["slot-3", "slot-1b", "slot-4"]);
  // Base snapshot and read-only arrays remain intact and unmutated
  assert.deepEqual(controller.snapshot().snapshot?.items.map((item) => item.name), ["A반", "B반", "C반"]);
  assert.equal(draft.shadowSlots, baseSnapshot.shadowSlots);
  assert.equal(draft.catalogs, baseSnapshot.catalogs);
});
