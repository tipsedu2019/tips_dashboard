import { buildPresetValidationPush } from "./timetable-validation-engine/preset-push.ts";
import { planPlacements } from "./timetable-plan-placements.ts";
import type { PlanSnapshot } from "./timetable-plan-contract.ts";
import type { TimetableItemEdit } from "./timetable-plan-model.ts";

export type PresetPush = ReturnType<typeof buildPresetValidationPush>;

/** Build only from the already authorized snapshot and a single proposed edit.
 * Do not load operating reference again or use it for preset-only checks.
 * Applied placements remain part of the preset's immutable occupancy.
 */
export function presetEditPush(snapshot: PlanSnapshot, edit: TimetableItemEdit): PresetPush | null {
  if (!snapshot.permissions.canEdit || snapshot.plan.state !== "draft" || edit.operation !== "save") return null;
  if (snapshot.capacity.exceeded || edit.item.planId !== snapshot.plan.id) throw Error("timetable_engine_scope_incomplete");
  const itemId = edit.item.id;
  if (snapshot.items.some(item => item.id === itemId && item.state === "applied")) throw Error("timetable_engine_scope_incomplete");
  const beforeSlots = snapshot.slots.filter(slot => slot.itemId === itemId);
  const differs = (left: typeof edit.slots[number], right: typeof edit.slots[number]) =>
    left.weekday !== right.weekday || left.startMinute !== right.startMinute || left.endMinute !== right.endMinute
      || left.teacherId !== right.teacherId || left.classroomId !== right.classroomId
      || left.sourceSlotId !== right.sourceSlotId || left.planId !== right.planId || left.itemId !== right.itemId;
  const baseline = new Map(beforeSlots.map(slot => [slot.id, slot]));
  // Removing an occupancy cannot introduce an overlap. Database still owns
  // edits' validity, request idempotency and the final atomic save.
  const changed = edit.slots.filter(slot => { const previous = baseline.get(slot.id); return !previous || differs(slot, previous); });
  if (changed.length === 0) return null;
  const teacherIds = new Set(changed.map(slot => slot.teacherId));
  const classroomIds = new Set(changed.map(slot => slot.classroomId));
  const weekdays = new Set(changed.map(slot => slot.weekday));
  return buildPresetValidationPush({
    planId: snapshot.plan.id,
    itemId,
    subject: edit.item.subject,
    beforeSlots,
    afterSlots: edit.slots,
    peerSlots: planPlacements(snapshot).filter(slot => slot.planId === snapshot.plan.id && slot.itemId !== itemId && weekdays.has(slot.weekday)
      && (teacherIds.has(slot.teacherId) || classroomIds.has(slot.classroomId))),
    catalogs: {
      teachers: snapshot.catalogs.teachers.filter(resource => teacherIds.has(resource.id)),
      classrooms: snapshot.catalogs.classrooms.filter(resource => classroomIds.has(resource.id)),
    },
  });
}
