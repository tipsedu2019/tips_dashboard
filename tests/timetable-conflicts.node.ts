import assert from "node:assert/strict";
import test from "node:test";

import type { OccupancyBlocker, PlanSlot, ShadowSlot, TimetableConflict, TimetableOperatingReference } from "../src/features/academic/timetable-plan-contract.ts";
import { effectiveOperatingSlots, findConflicts, findOperatingConflicts, suggestPlacements } from "../src/features/academic/timetable-conflicts.ts";

const slot: PlanSlot = {
  id: "slot-a", itemId: "class-a", planId: "plan-a", weekday: 1,
  startMinute: 1033, endMinute: 1123,
  teacherId: "teacher-a", classroomId: "room-a", sourceSlotId: null,
};
const shadow: ShadowSlot = {
  id: "live:class-x:slot-x", classId: "class-x", sourceSlotId: "slot-x",
  weekday: 1, startMinute: 1020, endMinute: 1140,
  teacherId: "teacher-a", classroomId: "room-x", classRevision: 3,
};

test("touching intervals are free but one minute of overlap conflicts", () => {
  assert.equal(findConflicts([slot, { ...slot, id: "slot-b", itemId: "class-b",
    startMinute: 1123, endMinute: 1213 }], []).length, 0);
  assert.deepEqual(findConflicts([slot, { ...slot, id: "slot-b", itemId: "class-b",
    startMinute: 1122, endMinute: 1212 }], []).map((value) => value.kind),
  ["teacher", "classroom"]);
});

test("same item overlaps even with different resources and includes both resource reasons when shared", () => {
  assert.deepEqual(findConflicts([slot, { ...slot, id: "slot-b",
    teacherId: "teacher-b", classroomId: "room-b" }], []).map((value) => value.kind),
  ["same_class"]);
  assert.deepEqual(findConflicts([slot, { ...slot, id: "slot-b" }], []).map((value) => value.kind),
  ["teacher", "classroom", "same_class"]);
});

test("each plan is independent, while every plan checks the same active shadow", () => {
  const differentPlan = { ...slot, id: "slot-b", itemId: "class-b", planId: "plan-b" };
  assert.deepEqual(findConflicts([slot, differentPlan], []), []);
  const collisions = findConflicts([slot, differentPlan], [shadow]);
  assert.deepEqual(collisions.map((value) => [value.slotId, value.otherSlotId, value.kind]), [
    ["slot-a", shadow.id, "teacher"], ["slot-b", shadow.id, "teacher"],
  ]);
});

test("a source class is not exempt from its own live shadow", () => {
  const sourceShadow = { ...shadow, classId: "class-a", sourceSlotId: "source-slot" };
  assert.deepEqual(findConflicts([{ ...slot, sourceSlotId: "source-slot" }], [sourceShadow])
    .map((value) => value.kind), ["teacher"]);
});

test("suggestions preserve resource IDs, selected weekday order and five minute sequence", () => {
  const slots = [{ ...slot, weekday: 3, startMinute: 550, endMinute: 600 }];
  const before = structuredClone(slots);
  const suggestions = suggestPlacements({ slots, shadows: [], itemId: "new-class",
    planId: "plan-a", teacherId: "teacher-a", classroomId: "room-a",
    durationMinutes: 30, weekdays: [3, 1], fromMinute: 540, toMinute: 635 });
  assert.deepEqual(suggestions, [
    { weekday: 3, startMinute: 600, teacherId: "teacher-a", classroomId: "room-a" },
    { weekday: 3, startMinute: 605, teacherId: "teacher-a", classroomId: "room-a" },
    { weekday: 1, startMinute: 540, teacherId: "teacher-a", classroomId: "room-a" },
    { weekday: 1, startMinute: 545, teacherId: "teacher-a", classroomId: "room-a" },
    { weekday: 1, startMinute: 550, teacherId: "teacher-a", classroomId: "room-a" },
  ]);
  assert.deepEqual(slots, before);
});

test("suggestions avoid shadows even for matching source class and return empty when none fit", () => {
  const results = suggestPlacements({ slots: [], shadows: [shadow], itemId: "class-x",
    planId: "plan-a", teacherId: "teacher-a", classroomId: "room-x",
    durationMinutes: 30, weekdays: [1], fromMinute: 1020, toMinute: 1100 });
  assert.deepEqual(results, []);
});

test("an unrelated preexisting conflict does not hide a safe new suggestion", () => {
  const existing = [slot, { ...slot, id: "slot-b", itemId: "class-b" }];
  const results = suggestPlacements({ slots: existing, shadows: [], itemId: "class-c",
    planId: "plan-a", teacherId: "teacher-a", classroomId: "room-a",
    durationMinutes: 30, weekdays: [2], fromMinute: 540, toMinute: 570 });
  assert.equal(results[0]?.startMinute, 540);
});

test("indexed findConflicts, findOperatingConflicts, and suggestPlacements match naive reference exactly across edge cases", () => {
  const naiveKinds = (left: PlanSlot, right: Pick<ShadowSlot, "id" | "weekday" | "startMinute" | "endMinute" | "teacherId" | "classroomId">, sameItem: boolean): TimetableConflict[] => {
    if (left.weekday !== right.weekday || !(left.startMinute < right.endMinute && right.startMinute < left.endMinute)) return [];
    const out: TimetableConflict[] = [];
    if (left.teacherId === right.teacherId) out.push({ kind: "teacher", slotId: left.id, otherSlotId: right.id });
    if (left.classroomId !== null && right.classroomId !== null && left.classroomId === right.classroomId) {
      out.push({ kind: "classroom", slotId: left.id, otherSlotId: right.id });
    }
    if (sameItem) out.push({ kind: "same_class", slotId: left.id, otherSlotId: right.id });
    return out;
  };
  const naiveFindConflicts = (allSlots: readonly PlanSlot[], allShadows: readonly ShadowSlot[], changedIds?: ReadonlySet<string>): TimetableConflict[] => {
    const out: TimetableConflict[] = [];
    const changedIndexes = changedIds ? allSlots.flatMap((s, idx) => changedIds.has(s.id) ? [idx] : []) : [];
    const indexes = allSlots.map((_, idx) => idx);
    for (let i = 0; i < allSlots.length; i += 1) {
      const s = allSlots[i];
      const relevant = !changedIds || changedIds.has(s.id);
      for (const j of relevant ? indexes : changedIndexes) {
        if (j <= i) continue;
        const other = allSlots[j];
        if (s.planId === other.planId) out.push(...naiveKinds(s, other, s.itemId === other.itemId));
      }
      for (const sh of allShadows) {
        if (!relevant && !changedIds?.has(sh.id)) continue;
        out.push(...naiveKinds(s, sh, false));
      }
    }
    return out;
  };
  const naiveBlockerIntersects = (s: PlanSlot, b: OccupancyBlocker & { date?: string | null }) => {
    const weekday = b.weekday ?? (b.date ? new Date(`${b.date}T00:00:00Z`).getUTCDay() : null);
    if (weekday !== null && weekday !== s.weekday) return false;
    if (b.startMinute != null && b.endMinute != null && (s.startMinute >= b.endMinute || b.startMinute >= s.endMinute)) return false;
    if (b.scope === "resource") return b.resourceId === null || b.resourceId === s.teacherId || b.resourceId === s.classroomId;
    return b.teacherId == null || b.classroomId == null || b.teacherId === s.teacherId || b.classroomId === s.classroomId;
  };
  const naiveOperating = (allSlots: readonly PlanSlot[], ref: TimetableOperatingReference, period?: { startDate: string; endDate: string } | null) => {
    const out = naiveFindConflicts(allSlots, ref.shadowSlots);
    const blockers: Array<OccupancyBlocker & { date?: string | null }> = [
      ...ref.unresolvedOccupancies,
      ...(period ? ref.datedUnresolvedOccupancies.filter(b => b.date === null || (b.date >= period.startDate && b.date <= period.endDate)) : []),
    ];
    for (const s of allSlots) for (const b of blockers) {
      if (naiveBlockerIntersects(s, b)) out.push({ kind: "unresolved", slotId: s.id, otherSlotId: `unresolved:${b.classId}:${b.occupancyFingerprint ?? ""}`, label: b.label, ...(b.date ? { date: b.date } : {}) });
    }
    if (!period) return out;
    for (const session of ref.datedSessions) {
      if (session.date < period.startDate || session.date > period.endDate || session.state === "skipped" || session.state === "tbd") continue;
      if (ref.shadowSlots.some(sh => sh.id === session.inheritedWeeklySlotId)) continue;
      if (ref.shadowSlots.some(sh => session.sourceSlotId !== null && sh.classId === session.classId && sh.sourceSlotId === session.sourceSlotId
        && sh.weekday === new Date(`${session.date}T00:00:00Z`).getUTCDay() && sh.startMinute === session.startMinute
        && sh.endMinute === session.endMinute && sh.teacherId === session.teacherId && sh.classroomId === session.classroomId)) continue;
      const actual = effectiveOperatingSlots({ ...ref, shadowSlots: [], datedSessions: [session] }, session.date);
      for (const s of allSlots) for (const sh of actual) out.push(...naiveKinds(s, sh, false).map(c => ({ ...c, date: session.date })));
    }
    return out;
  };

  let seed = 42;
  const nextInt = (max: number) => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed % max; };
  const multiSlots: PlanSlot[] = Array.from({ length: 80 }, (_, i) => {
    const start = 540 + nextInt(120) * 5;
    return {
      id: `s-${i}`,
      itemId: `item-${nextInt(25)}`,
      planId: i % 5 === 0 ? "plan-b" : "plan-a",
      weekday: nextInt(7),
      startMinute: start,
      endMinute: start + 30 + nextInt(4) * 15,
      teacherId: `t-${nextInt(8)}`,
      classroomId: `r-${nextInt(6)}`,
      sourceSlotId: i % 3 === 0 ? `src-${i}` : null,
    };
  });
  const multiShadows: ShadowSlot[] = Array.from({ length: 40 }, (_, i) => {
    const start = 540 + nextInt(120) * 5;
    return {
      id: `sh-${i}`,
      classId: `cls-${i}`,
      sourceSlotId: i % 2 === 0 ? `src-${i}` : null,
      weekday: nextInt(7),
      startMinute: start,
      endMinute: start + 60,
      teacherId: `t-${nextInt(8)}`,
      classroomId: i % 7 === 0 ? null : `r-${nextInt(6)}`,
      classRevision: 1,
    };
  });
  const ref: TimetableOperatingReference = {
    asOfDate: "2026-10-01",
    shadowSlots: multiShadows,
    shadowClasses: [],
    catalogs: { teachers: [], classrooms: [] },
    unresolvedOccupancies: [
      { classId: "u1", occupancyFingerprint: "f1", label: "wildcard-day", scope: "resource", reason: "unresolved_time", resourceId: "t-1", weekday: null, startMinute: 600, endMinute: 660 },
      { classId: "u2", occupancyFingerprint: "f2", label: "all-day-room", scope: "all", reason: "unresolved_resource", resourceId: null, teacherId: "t-2", classroomId: "r-2", weekday: 2, startMinute: null, endMinute: null },
      { classId: "u3", occupancyFingerprint: "f3", label: "wildcard-res", scope: "resource", reason: "incomplete_read", resourceId: null, weekday: 4, startMinute: 700, endMinute: 760 },
    ],
    datedUnresolvedOccupancies: [
      { classId: "du1", occupancyFingerprint: "df1", label: "dated-in", date: "2026-10-07", scope: "resource", reason: "unresolved_time", resourceId: "r-1", weekday: null, startMinute: 600, endMinute: 660 },
      { classId: "du2", occupancyFingerprint: "df2", label: "dated-out", date: "2026-11-05", scope: "resource", reason: "incomplete_read", resourceId: null, weekday: null, startMinute: null, endMinute: null },
    ],
    datedSessions: Array.from({ length: 45 }, (_, i) => ({
      id: `ds-${i}`,
      classId: `cls-${i % 40}`,
      sourceSlotId: i % 3 === 0 ? `src-${i % 40}` : null,
      inheritedWeeklySlotId: i % 7 === 0 ? `sh-${i % 40}` : undefined,
      date: `2026-10-${String((i % 28) + 1).padStart(2, "0")}`,
      state: (i % 9 === 0 ? "skipped" : i % 10 === 0 ? "tbd" : "active") as "active" | "skipped" | "tbd",
      startMinute: i % 13 === 0 ? null : 540 + (i % 20) * 30,
      endMinute: i % 13 === 0 ? null : 600 + (i % 20) * 30,
      teacherId: i % 14 === 0 ? null : `t-${i % 8}`,
      classroomId: i % 5 === 0 ? null : `r-${i % 6}`,
      revision: 1,
    })),
    shadowFingerprint: "sf",
    datedFingerprint: "df",
    datedComplete: true,
    complete: true,
    occupancyValidationVersion: 2,
  };
  const period = { startDate: "2026-10-01", endDate: "2026-10-31" };

  assert.deepEqual(findConflicts(multiSlots, multiShadows), naiveFindConflicts(multiSlots, multiShadows));
  assert.deepEqual(findConflicts(multiSlots, multiShadows, new Set()), []);
  const subset = new Set(["s-3", "s-19", "s-42", "sh-5", "sh-12"]);
  assert.deepEqual(findConflicts(multiSlots, multiShadows, subset), naiveFindConflicts(multiSlots, multiShadows, subset));
  assert.deepEqual(findOperatingConflicts(multiSlots, ref, period), naiveOperating(multiSlots, ref, period));
  assert.deepEqual(findOperatingConflicts(multiSlots, ref, null), naiveOperating(multiSlots, ref, null));

  const suggestions = suggestPlacements({
    slots: multiSlots,
    shadows: multiShadows,
    itemId: "item-1",
    planId: "plan-a",
    teacherId: "t-1",
    classroomId: "r-1",
    durationMinutes: 60,
    weekdays: [1, 2, 3, 4, 5],
    fromMinute: 540,
    toMinute: 1200,
    operatingReference: ref,
    period,
  });
  for (const s of suggestions) {
    const candidate: PlanSlot = {
      id: "cand", itemId: "item-1", planId: "plan-a", weekday: s.weekday,
      startMinute: s.startMinute, endMinute: s.startMinute + 60,
      teacherId: "t-1", classroomId: "r-1", sourceSlotId: null,
    };
    assert.deepEqual(naiveFindConflicts([...multiSlots.filter(x => x.planId === "plan-a"), candidate], multiShadows, new Set(["cand"])), []);
    assert.deepEqual(naiveOperating([candidate], ref, period), []);
  }
});
