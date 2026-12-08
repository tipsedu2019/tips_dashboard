import type { DropTarget, OccupancyBlocker, PlanSlot, ShadowSlot, TimetableConflict, TimetableOperatingReference } from "./timetable-plan-contract.ts";
import { assertInterval, assertWeekday } from "./timetable-plan-model.ts";

type OccupiedSlot = Pick<ShadowSlot, "id" | "weekday" | "startMinute" | "endMinute" | "teacherId" | "classroomId">;

type SlotBucket = {
  byTeacher: Map<string, number[]>;
  byClassroom: Map<string, number[]>;
  byItem: Map<string, number[]>;
};

type ShadowBucket = {
  byTeacher: Map<string, number[]>;
  byClassroom: Map<string, number[]>;
};

function pushIndex(map: Map<string, number[]>, key: string, index: number): void {
  const list = map.get(key);
  if (list) list.push(index);
  else map.set(key, [index]);
}

function appendGreaterIndices(target: number[], list: number[] | undefined, minExclusive: number): void {
  if (!list) return;
  for (let k = 0; k < list.length; k += 1) {
    const idx = list[k];
    if (idx > minExclusive) target.push(idx);
  }
}

function appendIndices(target: number[], list: number[] | undefined): void {
  if (!list) return;
  for (let k = 0; k < list.length; k += 1) {
    target.push(list[k]);
  }
}

function pushSlotPairConflicts(
  conflicts: TimetableConflict[],
  left: PlanSlot,
  right: OccupiedSlot,
  sameItem: boolean,
  date?: string,
): void {
  if (left.weekday !== right.weekday || !(left.startMinute < right.endMinute && right.startMinute < left.endMinute)) {
    return;
  }
  if (left.teacherId === right.teacherId) {
    conflicts.push(date ? { kind: "teacher", slotId: left.id, otherSlotId: right.id, date } : { kind: "teacher", slotId: left.id, otherSlotId: right.id });
  }
  if (left.classroomId !== null && right.classroomId !== null && left.classroomId === right.classroomId) {
    conflicts.push(date ? { kind: "classroom", slotId: left.id, otherSlotId: right.id, date } : { kind: "classroom", slotId: left.id, otherSlotId: right.id });
  }
  if (sameItem) {
    conflicts.push(date ? { kind: "same_class", slotId: left.id, otherSlotId: right.id, date } : { kind: "same_class", slotId: left.id, otherSlotId: right.id });
  }
}

function getOrCreateSlotBucket(buckets: Map<string, SlotBucket>, key: string): SlotBucket {
  let bucket = buckets.get(key);
  if (!bucket) {
    bucket = { byTeacher: new Map(), byClassroom: new Map(), byItem: new Map() };
    buckets.set(key, bucket);
  }
  return bucket;
}

function shadowSignature(
  classId: string,
  sourceSlotId: string,
  weekday: number,
  startMinute: number,
  endMinute: number,
  teacherId: string,
  classroomId: string | null,
): string {
  return `${classId}\0${sourceSlotId}\0${weekday}\0${startMinute}\0${endMinute}\0${teacherId}\0${classroomId ?? ""}`;
}

function createDateWeekdayResolver(): (date: string) => number {
  const cache = new Map<string, number>();
  return (date: string): number => {
    const cached = cache.get(date);
    if (cached !== undefined) return cached;
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
    cache.set(date, weekday);
    return weekday;
  };
}

export function findConflicts(slots: readonly PlanSlot[], shadows: readonly ShadowSlot[], changedIds?: ReadonlySet<string>): TimetableConflict[] {
  const conflicts: TimetableConflict[] = [];
  for (let i = 0; i < slots.length; i += 1) {
    const slot = slots[i];
    assertWeekday(slot.weekday);
    assertInterval(slot.startMinute, slot.endMinute);
  }
  if (slots.length === 0 || (changedIds !== undefined && changedIds.size === 0)) {
    return conflicts;
  }

  const allSlotBuckets = new Map<string, SlotBucket>();
  const changedSlotBuckets = changedIds ? new Map<string, SlotBucket>() : null;
  for (let i = 0; i < slots.length; i += 1) {
    const slot = slots[i];
    const key = `${slot.planId}\0${slot.weekday}`;
    const bucket = getOrCreateSlotBucket(allSlotBuckets, key);
    pushIndex(bucket.byTeacher, slot.teacherId, i);
    if (slot.classroomId !== null) pushIndex(bucket.byClassroom, slot.classroomId, i);
    pushIndex(bucket.byItem, slot.itemId, i);
    if (changedSlotBuckets && changedIds!.has(slot.id)) {
      const changedBucket = getOrCreateSlotBucket(changedSlotBuckets, key);
      pushIndex(changedBucket.byTeacher, slot.teacherId, i);
      if (slot.classroomId !== null) pushIndex(changedBucket.byClassroom, slot.classroomId, i);
      pushIndex(changedBucket.byItem, slot.itemId, i);
    }
  }

  const allShadowsByWeekday: ShadowBucket[] = Array.from({ length: 7 }, () => ({
    byTeacher: new Map(),
    byClassroom: new Map(),
  }));
  const changedShadowsByWeekday: ShadowBucket[] | null = changedIds
    ? Array.from({ length: 7 }, () => ({ byTeacher: new Map(), byClassroom: new Map() }))
    : null;
  for (let sIdx = 0; sIdx < shadows.length; sIdx += 1) {
    const shadow = shadows[sIdx];
    const bucket = allShadowsByWeekday[shadow.weekday];
    if (!bucket) continue;
    pushIndex(bucket.byTeacher, shadow.teacherId, sIdx);
    if (shadow.classroomId !== null) pushIndex(bucket.byClassroom, shadow.classroomId, sIdx);
    if (changedShadowsByWeekday && changedIds!.has(shadow.id)) {
      const changedBucket = changedShadowsByWeekday[shadow.weekday];
      pushIndex(changedBucket.byTeacher, shadow.teacherId, sIdx);
      if (shadow.classroomId !== null) pushIndex(changedBucket.byClassroom, shadow.classroomId, sIdx);
    }
  }

  const candidates: number[] = [];
  for (let i = 0; i < slots.length; i += 1) {
    const slot = slots[i];
    const relevant = !changedIds || changedIds.has(slot.id);
    const key = `${slot.planId}\0${slot.weekday}`;
    const slotBucket = relevant ? allSlotBuckets.get(key) : changedSlotBuckets?.get(key);
    if (slotBucket) {
      candidates.length = 0;
      appendGreaterIndices(candidates, slotBucket.byTeacher.get(slot.teacherId), i);
      if (slot.classroomId !== null) {
        appendGreaterIndices(candidates, slotBucket.byClassroom.get(slot.classroomId), i);
      }
      appendGreaterIndices(candidates, slotBucket.byItem.get(slot.itemId), i);
      if (candidates.length > 1) candidates.sort((a, b) => a - b);
      let prev = -1;
      for (let k = 0; k < candidates.length; k += 1) {
        const j = candidates[k];
        if (j === prev) continue;
        prev = j;
        const other = slots[j];
        pushSlotPairConflicts(conflicts, slot, other, slot.itemId === other.itemId);
      }
    }

    if (shadows.length > 0) {
      const shadowBucket = relevant ? allShadowsByWeekday[slot.weekday] : changedShadowsByWeekday?.[slot.weekday];
      if (shadowBucket) {
        candidates.length = 0;
        appendIndices(candidates, shadowBucket.byTeacher.get(slot.teacherId));
        if (slot.classroomId !== null) {
          appendIndices(candidates, shadowBucket.byClassroom.get(slot.classroomId));
        }
        if (candidates.length > 1) candidates.sort((a, b) => a - b);
        let prev = -1;
        for (let k = 0; k < candidates.length; k += 1) {
          const sIdx = candidates[k];
          if (sIdx === prev) continue;
          prev = sIdx;
          pushSlotPairConflicts(conflicts, slot, shadows[sIdx], false);
        }
      }
    }
  }
  return conflicts;
}

export function suggestPlacements(input: {
  slots: readonly PlanSlot[];
  shadows: readonly ShadowSlot[];
  itemId: string;
  planId: string;
  teacherId: string;
  classroomId: string;
  durationMinutes: number;
  weekdays: number[];
  fromMinute: number;
  toMinute: number;
  operatingReference?: TimetableOperatingReference;
  period?: { startDate: string; endDate: string } | null;
}): DropTarget[] {
  const { slots, shadows, itemId, planId, teacherId, classroomId,
    durationMinutes, weekdays, fromMinute, toMinute } = input;
  if (!teacherId || !classroomId || !Number.isInteger(durationMinutes) || durationMinutes <= 0
    || !Number.isInteger(fromMinute) || !Number.isInteger(toMinute)
    || fromMinute < 0 || fromMinute >= toMinute || toMinute > 1440) {
    throw new RangeError("invalid placement search window or resource");
  }
  if (input.operatingReference && !operatingReferenceComplete(input.operatingReference, input.period)) return [];

  const blockedByWeekday: Array<Array<[number, number]>> = Array.from({ length: 7 }, () => []);
  const addBlocked = (weekday: number, startMinute: number, endMinute: number) => {
    const list = blockedByWeekday[weekday];
    if (list) list.push([startMinute, endMinute]);
  };

  for (let i = 0; i < slots.length; i += 1) {
    const slot = slots[i];
    if (slot.planId !== planId) continue;
    if (slot.teacherId === teacherId || slot.classroomId === classroomId || slot.itemId === itemId) {
      addBlocked(slot.weekday, slot.startMinute, slot.endMinute);
    }
  }

  for (let i = 0; i < shadows.length; i += 1) {
    const shadow = shadows[i];
    if (shadow.teacherId === teacherId || shadow.classroomId === classroomId) {
      addBlocked(shadow.weekday, shadow.startMinute, shadow.endMinute);
    }
  }

  const reference = input.operatingReference;
  if (reference) {
    const dateWeekday = createDateWeekdayResolver();
    for (let i = 0; i < reference.shadowSlots.length; i += 1) {
      const shadow = reference.shadowSlots[i];
      if (shadow.teacherId === teacherId || shadow.classroomId === classroomId) {
        addBlocked(shadow.weekday, shadow.startMinute, shadow.endMinute);
      }
    }

    const addBlocker = (blocker: OccupancyBlocker & { date?: string | null }) => {
      const resourceMatch = blocker.scope === "resource"
        ? blocker.resourceId === null || blocker.resourceId === teacherId || blocker.resourceId === classroomId
        : blocker.teacherId == null || blocker.classroomId == null
          || blocker.teacherId === teacherId || blocker.classroomId === classroomId;
      if (!resourceMatch) return;
      const start = blocker.startMinute != null && blocker.endMinute != null ? blocker.startMinute : 0;
      const end = blocker.startMinute != null && blocker.endMinute != null ? blocker.endMinute : 1440;
      const weekday = blocker.weekday ?? (blocker.date ? dateWeekday(blocker.date) : null);
      if (weekday !== null) {
        addBlocked(weekday, start, end);
      } else {
        for (let d = 0; d < 7; d += 1) blockedByWeekday[d].push([start, end]);
      }
    };

    for (let i = 0; i < reference.unresolvedOccupancies.length; i += 1) {
      addBlocker(reference.unresolvedOccupancies[i]);
    }
    const period = input.period;
    if (period) {
      for (let i = 0; i < reference.datedUnresolvedOccupancies.length; i += 1) {
        const blocker = reference.datedUnresolvedOccupancies[i];
        if (blocker.date === null || (blocker.date >= period.startDate && blocker.date <= period.endDate)) {
          addBlocker(blocker);
        }
      }

      if (reference.datedSessions.length > 0) {
        const shadowIds = new Set<string>();
        const shadowSignatures = new Set<string>();
        for (let i = 0; i < reference.shadowSlots.length; i += 1) {
          const shadow = reference.shadowSlots[i];
          shadowIds.add(shadow.id);
          if (shadow.sourceSlotId !== null) {
            shadowSignatures.add(shadowSignature(
              shadow.classId, shadow.sourceSlotId, shadow.weekday,
              shadow.startMinute, shadow.endMinute, shadow.teacherId, shadow.classroomId,
            ));
          }
        }
        for (let i = 0; i < reference.datedSessions.length; i += 1) {
          const session = reference.datedSessions[i];
          if (session.date < period.startDate || session.date > period.endDate
            || session.state === "skipped" || session.state === "tbd"
            || session.startMinute === null || session.endMinute === null || session.teacherId === null) continue;
          if (session.teacherId !== teacherId && session.classroomId !== classroomId) continue;
          if (session.inheritedWeeklySlotId && shadowIds.has(session.inheritedWeeklySlotId)) continue;
          const day = dateWeekday(session.date);
          if (session.sourceSlotId !== null && shadowSignatures.has(shadowSignature(
            session.classId, session.sourceSlotId, day,
            session.startMinute, session.endMinute, session.teacherId, session.classroomId,
          ))) continue;
          addBlocked(day, session.startMinute, session.endMinute);
        }
      }
    }
  }

  const suggestions: DropTarget[] = [];
  for (const weekday of new Set(weekdays)) {
    assertWeekday(weekday);
    const blocked = blockedByWeekday[weekday];
    for (let startMinute = Math.ceil(fromMinute / 5) * 5;
      startMinute + durationMinutes <= toMinute; startMinute += 5) {
      const endMinute = startMinute + durationMinutes;
      let occupied = false;
      for (let b = 0; b < blocked.length; b += 1) {
        const interval = blocked[b];
        if (startMinute < interval[1] && interval[0] < endMinute) {
          occupied = true;
          break;
        }
      }
      if (!occupied) {
        suggestions.push({ weekday, startMinute, teacherId, classroomId });
        if (suggestions.length === 5) return suggestions;
      }
    }
  }
  return suggestions;
}

/** Same class/source/date is authoritative even when the session is skipped/tbd.
 * A source-less session is additive; names/time similarity never deduplicate it. */
export function effectiveOperatingSlots(reference: TimetableOperatingReference, date: string): ShadowSlot[] {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  const sessions = reference.datedSessions.filter((session) => session.date === date);
  const defaults = reference.shadowSlots.filter((slot) => date >= reference.asOfDate && slot.weekday === day
    && !sessions.some((session) => session.classId === slot.classId
      && ((session.sourceSlotId !== null && session.sourceSlotId === slot.sourceSlotId)
        || ((session.state === "skipped" || session.state === "tbd") && session.inheritedWeeklySlotId === slot.id))));
  return [...defaults, ...sessions.flatMap((session) => {
    if (defaults.some(slot => slot.id === session.inheritedWeeklySlotId)) return [];
    if (session.state === "skipped" || session.state === "tbd" || session.startMinute === null
      || session.endMinute === null || session.teacherId === null) return [];
    return [{ id: session.id, classId: session.classId, sourceSlotId: session.sourceSlotId,
      weekday: day, startMinute: session.startMinute, endMinute: session.endMinute,
      teacherId: session.teacherId, classroomId: session.classroomId, classRevision: session.revision }];
  })];
}

export function findOperatingConflicts(slots: readonly PlanSlot[], reference: TimetableOperatingReference,
  period?: { startDate: string; endDate: string } | null): TimetableConflict[] {
  const conflicts = findConflicts(slots, reference.shadowSlots);
  const dateWeekday = createDateWeekdayResolver();

  const blockersByWeekday: Array<Array<{ index: number; blocker: OccupancyBlocker & { date?: string | null } }>> =
    Array.from({ length: 7 }, () => []);
  const wildcardBlockers: Array<{ index: number; blocker: OccupancyBlocker & { date?: string | null } }> = [];
  let blockerIndex = 0;
  const registerBlocker = (blocker: OccupancyBlocker & { date?: string | null }) => {
    const weekday = blocker.weekday ?? (blocker.date ? dateWeekday(blocker.date) : null);
    const entry = { index: blockerIndex++, blocker };
    if (weekday === null) wildcardBlockers.push(entry);
    else if (weekday >= 0 && weekday <= 6) blockersByWeekday[weekday].push(entry);
  };
  for (let i = 0; i < reference.unresolvedOccupancies.length; i += 1) {
    registerBlocker(reference.unresolvedOccupancies[i]);
  }
  if (period) {
    for (let i = 0; i < reference.datedUnresolvedOccupancies.length; i += 1) {
      const blocker = reference.datedUnresolvedOccupancies[i];
      if (blocker.date === null || (blocker.date >= period.startDate && blocker.date <= period.endDate)) {
        registerBlocker(blocker);
      }
    }
  }

  if (blockerIndex > 0) {
    for (let i = 0; i < slots.length; i += 1) {
      const slot = slots[i];
      const dayBlockers = blockersByWeekday[slot.weekday];
      let a = 0;
      let b = 0;
      while (a < dayBlockers.length || b < wildcardBlockers.length) {
        const entry = b >= wildcardBlockers.length || (a < dayBlockers.length && dayBlockers[a].index < wildcardBlockers[b].index)
          ? dayBlockers[a++]
          : wildcardBlockers[b++];
        const blocker = entry.blocker;
        if (blockerIntersectsOnWeekday(slot, blocker)) {
          conflicts.push({
            kind: "unresolved",
            slotId: slot.id,
            otherSlotId: `unresolved:${blocker.classId}:${blocker.occupancyFingerprint ?? ""}`,
            label: blocker.label,
            ...(blocker.date ? { date: blocker.date } : {}),
          });
        }
      }
    }
  }

  if (!period || reference.datedSessions.length === 0) return conflicts;

  const shadowIds = new Set<string>();
  const shadowSignatures = new Set<string>();
  for (let i = 0; i < reference.shadowSlots.length; i += 1) {
    const shadow = reference.shadowSlots[i];
    shadowIds.add(shadow.id);
    if (shadow.sourceSlotId !== null) {
      shadowSignatures.add(shadowSignature(
        shadow.classId, shadow.sourceSlotId, shadow.weekday,
        shadow.startMinute, shadow.endMinute, shadow.teacherId, shadow.classroomId,
      ));
    }
  }

  const slotsByWeekday: PlanSlot[][] = Array.from({ length: 7 }, () => []);
  for (let i = 0; i < slots.length; i += 1) {
    slotsByWeekday[slots[i].weekday].push(slots[i]);
  }

  for (let i = 0; i < reference.datedSessions.length; i += 1) {
    const session = reference.datedSessions[i];
    if (session.date < period.startDate || session.date > period.endDate
      || session.state === "skipped" || session.state === "tbd"
      || session.startMinute === null || session.endMinute === null || session.teacherId === null) continue;
    if (session.inheritedWeeklySlotId && shadowIds.has(session.inheritedWeeklySlotId)) continue;
    const day = dateWeekday(session.date);
    if (session.sourceSlotId !== null && shadowSignatures.has(shadowSignature(
      session.classId, session.sourceSlotId, day,
      session.startMinute, session.endMinute, session.teacherId, session.classroomId,
    ))) continue;
    const daySlots = slotsByWeekday[day];
    if (daySlots.length === 0) continue;
    const shadow: OccupiedSlot = {
      id: session.id,
      weekday: day,
      startMinute: session.startMinute,
      endMinute: session.endMinute,
      teacherId: session.teacherId,
      classroomId: session.classroomId,
    };
    for (let j = 0; j < daySlots.length; j += 1) {
      pushSlotPairConflicts(conflicts, daySlots[j], shadow, false, session.date);
    }
  }
  return conflicts;
}

export function operatingReferenceComplete(reference: TimetableOperatingReference,
  period?: { startDate: string; endDate: string } | null): boolean {
  // A successfully read v2 blocker is a local placement constraint, not a stale
  // board. Transport failures still invalidate referenceStatus in the controller.
  if (reference.occupancyValidationVersion === 2) {
    return !('capacity' in reference && (reference.capacity as { exceeded: boolean }).exceeded);
  }
  return reference.complete && (!period || !reference.datedUnresolvedOccupancies.some((blocker) =>
    blocker.date === null || (blocker.date >= period.startDate && blocker.date <= period.endDate)));
}

/** Kept equivalent to timetable_blocker_intersects_v2 on the server (weekday pre-filtered). */
function blockerIntersectsOnWeekday(slot: PlanSlot, blocker: OccupancyBlocker & { date?: string | null }): boolean {
  if (blocker.startMinute != null && blocker.endMinute != null
    && (slot.startMinute >= blocker.endMinute || blocker.startMinute >= slot.endMinute)) return false;
  if (blocker.scope === 'resource') return blocker.resourceId === null
    || blocker.resourceId === slot.teacherId || blocker.resourceId === slot.classroomId;
  return blocker.teacherId == null || blocker.classroomId == null
    || blocker.teacherId === slot.teacherId || blocker.classroomId === slot.classroomId;
}
