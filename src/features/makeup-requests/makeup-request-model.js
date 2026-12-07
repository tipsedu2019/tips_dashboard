import {
  normalizeTimetableClassroomName,
  parseAcademicSchedule,
  splitClassroomList,
} from "../academic/records.js";
import {
  buildSchedulePlanForSave,
  deriveSelectedDaysFromSchedule,
  isDateWithinScheduleBillingPeriods,
  parseDateValue,
} from "../../lib/class-schedule-planner.js";
import { resolveAcademicDirector } from "../../lib/academic-director-assignment.js";
import { matchingLegacyMakeupBinding, excludesLegacyMakeupOccupancy } from './makeup-legacy-pair.js';

export const MAKEUP_REQUEST_STATUSES = [
  "approval_pending",
  "revision_requested",
  "rejected",
  "manager_pending",
  "makeup_pending",
  "refund_pending",
  "completed",
  "canceled",
];

export const MAKEUP_REQUEST_STATUS_LABELS = {
  approval_pending: "결재자 승인 대기",
  revision_requested: "보완 요청",
  rejected: "반려",
  manager_pending: "이전 관리팀 전달",
  makeup_pending: "보강대기",
  refund_pending: "환불대기",
  completed: "완료",
  canceled: "취소·철회",
};

export const MAKEUP_REQUEST_KINDS = [
  "cancel_makeup",
  "cancel_only",
  "makeup_only",
];

export const ACTIVE_ROOM_RESERVATION_STATUSES = new Set([
  "approval_pending",
  "manager_pending",
  "makeup_pending",
  "completed",
]);

export const APPROVER_NAMES_BY_GROUP = {
  math_middle: ["강정은"],
  math_high: ["양소윤"],
  english: ["강부희", "김민경", "정보영"],
  unknown: [],
};

export const MAKEUP_CALENDAR_NOTE_MARKER = "[[TIPS_MAKEUP]]";

const DAY_LABELS = ["일", "월", "화", "수", "목", "금", "토"];
const SEOUL_TIME_ZONE = "Asia/Seoul";
const SEOUL_OFFSET_MS = 9 * 60 * 60 * 1000;
// Korea observed DST intermittently up through 1988; since 1989-01-01 Asia/Seoul is fixed UTC+9.
const SEOUL_FIXED_UTC9_EPOCH_MS = Date.UTC(1989, 0, 1, 0, 0, 0, 0);
const SEOUL_DATE_TIME_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: SEOUL_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const SEOUL_YEAR_FORMATTER = new Intl.DateTimeFormat("en", {
  timeZone: SEOUL_TIME_ZONE,
  year: "numeric",
});

function text(value) {
  return String(value || "").trim();
}

function firstValue(...values) {
  return values.map(text).find(Boolean) || "";
}

function toDate(value) {
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    return value;
  }

  const raw = text(value);
  if (!raw) {
    return null;
  }

  const zoneless = raw.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?)$/);
  const date = new Date(zoneless
    ? `${zoneless[1]}T${zoneless[2]}+09:00`
    : raw);
  return Number.isFinite(date.getTime()) ? date : null;
}

function seoulDateTimeParts(value) {
  const date = toDate(value);
  if (!date) {
    return null;
  }
  const time = date.getTime();
  if (time >= SEOUL_FIXED_UTC9_EPOCH_MS) {
    const kst = new Date(time + SEOUL_OFFSET_MS);
    return {
      year: String(kst.getUTCFullYear()).padStart(4, "0"),
      month: String(kst.getUTCMonth() + 1).padStart(2, "0"),
      day: String(kst.getUTCDate()).padStart(2, "0"),
      hour: String(kst.getUTCHours()).padStart(2, "0"),
      minute: String(kst.getUTCMinutes()).padStart(2, "0"),
    };
  }
  const parts = SEOUL_DATE_TIME_FORMATTER.formatToParts(date);
  return Object.fromEntries(parts.map((part) => [part.type, part.value]));
}

// Editing uses Seoul wall time; stored/transported timestamps keep their instant.
export function toMakeupDateTimeInput(value) {
  const raw = text(value);
  // A date without a clock is incomplete, and Date would normalize Feb 30.
  if (!/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(raw)) return "";
  const day = new Date(`${raw.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== raw.slice(0, 10)) return "";
  const parts = seoulDateTimeParts(raw);
  return parts ? `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}` : "";
}

export function toMakeupSlotTimestamp(value) {
  const raw = text(value);
  // Legacy wall times have always meant Seoul, including in a UTC browser.
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{1,2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(raw)) {
    return `${raw.replace(" ", "T")}+09:00`;
  }
  return raw;
}

export function formatMakeupDateTime(value) {
  if (!value) return "-";
  // Match the numbered SQL label contract. Do not reinterpret legacy free text.
  if (/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d+)?)?(Z|[+-](0\d|1[0-4]):[0-5]\d)$/.test(value)) {
    const local = toMakeupDateTimeInput(value);
    if (local) return local.replace("T", " ");
  }
  const match = value.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/);
  return match ? `${match[1]} ${match[2]}` : value;
}

export function toDateKey(value) {
  const raw = text(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return raw;
  }

  const parts = seoulDateTimeParts(value);
  if (!parts) {
    return "";
  }
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function toTimeLabel(value) {
  const parts = seoulDateTimeParts(value);
  if (!parts) {
    const match = text(value).match(/\b(\d{1,2}:\d{2})\b/);
    return match ? match[1].padStart(5, "0") : "";
  }
  return `${parts.hour}:${parts.minute}`;
}

function toDateTimeLabel(value) {
  const dateKey = toDateKey(value);
  const time = toTimeLabel(value);
  return [dateKey, time].filter(Boolean).join(" ");
}

function minutesFromTimeLabel(value) {
  const [hour, minute] = text(value).split(":").map(Number);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) {
    return 0;
  }

  return hour * 60 + minute;
}

function minutesFromDateTime(value) {
  return minutesFromTimeLabel(toTimeLabel(value));
}

function dayLabelFromDate(value) {
  const dateKey = toDateKey(value);
  if (!dateKey) return "";
  return DAY_LABELS[new Date(`${dateKey}T00:00:00Z`).getUTCDay()];
}

function normalizeSubject(value) {
  const raw = text(value);
  if (raw.includes("영")) {
    return "영어";
  }
  if (raw.includes("수")) {
    return "수학";
  }
  return raw;
}

function normalizeApprovalGroup(value) {
  const group = text(value);
  return Object.prototype.hasOwnProperty.call(APPROVER_NAMES_BY_GROUP, group)
    ? group
    : "unknown";
}

export function resolveMakeupApprovalGroup(classRecord = {}) {
  const subject = normalizeSubject(
    firstValue(classRecord.subject, classRecord.subjectName, classRecord.subject_name),
  );
  const gradeHint = firstValue(
    classRecord.grade,
    classRecord.gradeName,
    classRecord.grade_name,
    classRecord.name,
    classRecord.className,
    classRecord.class_name,
  );

  if (subject === "영어") {
    return "english";
  }

  if (subject === "수학") {
    if (/고|high/i.test(gradeHint)) {
      return "math_high";
    }

    if (/초|elementary|중|middle/i.test(gradeHint)) {
      return "math_middle";
    }
  }

  return "unknown";
}

export function getAllowedApproverNames(classRecordOrGroup = {}, effectiveYear = getMakeupRequestEffectiveYear()) {
  if (typeof classRecordOrGroup !== "string") {
    const subject = normalizeSubject(
      firstValue(classRecordOrGroup.subject, classRecordOrGroup.subjectName, classRecordOrGroup.subject_name),
    );
    const grade = firstValue(classRecordOrGroup.grade, classRecordOrGroup.gradeName, classRecordOrGroup.grade_name);
    const assignment = resolveAcademicDirector({ subjects: subject ? [subject] : [], grade, effectiveYear });
    return assignment.status === "resolved" ? [assignment.directorName] : [];
  }

  const group =
    normalizeApprovalGroup(classRecordOrGroup);
  return [...(APPROVER_NAMES_BY_GROUP[group] || [])];
}

export function getMakeupRequestEffectiveYear(value) {
  const candidate = value instanceof Date
    ? value
    : value
      ? new Date(value)
      : new Date();
  const date = Number.isFinite(candidate.getTime()) ? candidate : new Date();
  const time = date.getTime();
  if (time >= SEOUL_FIXED_UTC9_EPOCH_MS) {
    return new Date(time + SEOUL_OFFSET_MS).getUTCFullYear();
  }
  return Number(SEOUL_YEAR_FORMATTER.format(date));
}

export function isMakeupApproverAllowed({
  classRecord = {},
  approverName = "",
  effectiveYear = getMakeupRequestEffectiveYear(),
  isManager = false,
} = {}) {
  const normalizedApproverName = text(approverName);
  if (!normalizedApproverName) return false;
  if (isManager) return true;
  return getAllowedApproverNames(classRecord, effectiveYear).includes(normalizedApproverName);
}

export function canTransitionMakeupRequest(status, nextStatus, context = {}) {
  const current = text(status);
  const next = text(nextStatus);
  const isRequester = context.isRequester === true;
  const isApprover = context.isApprover === true;
  const isManager = context.isManager === true;

  if (!MAKEUP_REQUEST_STATUSES.includes(current) || !MAKEUP_REQUEST_STATUSES.includes(next)) {
    return false;
  }

  if (current === "approval_pending") {
    return (
      (next === "completed" && isApprover) ||
      (next === "makeup_pending" && isApprover) ||
      (next === "refund_pending" && isApprover) ||
      (next === "revision_requested" && isApprover) ||
      (next === "rejected" && isApprover) ||
      (next === "canceled" && (isRequester || isManager))
    );
  }

  if (current === "revision_requested") {
    return (
      (next === "approval_pending" && isRequester) ||
      (next === "canceled" && (isRequester || isManager))
    );
  }

  if (current === "manager_pending") {
    return false;
  }

  if (current === "makeup_pending") {
    return (
      (next === "approval_pending" && (isRequester || isManager)) ||
      (next === "completed" && isApprover) ||
      (next === "canceled" && (isApprover || isManager))
    );
  }

  if (current === "refund_pending") {
    return next === "completed" && isManager;
  }

  if (current === "completed") {
    return next === "canceled" && isApprover;
  }

  return false;
}

// State preflight for management processing. The authenticated server/SQL
// boundary authorizes the actual actor; this helper never grants a role.
export function canManagerTransitionMakeupRequest(status, nextStatus) {
  return canTransitionMakeupRequest(status, nextStatus, {
    isRequester: true, isApprover: true, isManager: true,
  });
}

export function timeRangesOverlap(startA, endA, startB, endB) {
  const leftStart = toDate(startA)?.getTime();
  const leftEnd = toDate(endA)?.getTime();
  const rightStart = toDate(startB)?.getTime();
  const rightEnd = toDate(endB)?.getTime();

  if (![leftStart, leftEnd, rightStart, rightEnd].every(Number.isFinite)) {
    return false;
  }

  return leftStart < rightEnd && rightStart < leftEnd;
}

function timeMinuteRangesOverlap(startA, endA, startB, endB) {
  return startA < endB && startB < endA;
}

function normalizeRoomName(value) {
  return normalizeTimetableClassroomName(text(value));
}

function getClassDisplayName(classItem = {}) {
  return firstValue(classItem.name, classItem.className, classItem.class_name, classItem.title, classItem.id);
}

function getRequestDisplayName(request = {}) {
  return firstValue(request.className, request.class_name, request.title, request.id);
}

function getRequestStatus(request = {}) {
  return firstValue(request.status);
}

function getRequestStartAt(request = {}) {
  return firstValue(request.makeupStartAt, request.makeup_start_at);
}

function getRequestEndAt(request = {}) {
  return firstValue(request.makeupEndAt, request.makeup_end_at);
}

function getRequestClassroom(request = {}) {
  return firstValue(request.makeupClassroom, request.makeup_classroom);
}

export function getMakeupRequestKind(request = {}) {
  const kind = firstValue(request.requestKind, request.request_kind);
  if (MAKEUP_REQUEST_KINDS.includes(kind)) {
    return kind;
  }

  const cancelDate = firstValue(request.cancelDate, request.cancel_date);
  const makeupSlots = normalizeMakeupSlots(request, getRequestClassroom(request));
  if (cancelDate && makeupSlots.length === 0) {
    return "cancel_only";
  }
  if (!cancelDate && makeupSlots.length > 0) {
    return "makeup_only";
  }
  return "cancel_makeup";
}

function readMakeupSlots(value) {
  if (Array.isArray(value)) {
    return value;
  }
  if (typeof value === "string" && value.trim()) {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function buildZonedDateTime(date, time) {
  const dateKey = toDateKey(date);
  const timeValue = text(time);
  if (!dateKey || !/^\d{1,2}:\d{2}$/.test(timeValue)) {
    return "";
  }
  return `${dateKey}T${timeValue.padStart(5, "0")}:00+09:00`;
}

export function normalizeMakeupSlots(source = {}, fallbackClassroom = "") {
  const rawSlots = readMakeupSlots(
    source.makeupSlots || source.makeup_slots || source.slots,
  );
  const slots = rawSlots
    .map((slot, index) => {
      const startAt = firstValue(
        slot?.startAt,
        slot?.start_at,
        buildZonedDateTime(slot?.date, slot?.startTime || slot?.start_time),
      );
      const endAt = firstValue(
        slot?.endAt,
        slot?.end_at,
        buildZonedDateTime(slot?.date, slot?.endTime || slot?.end_time),
      );
      const classroom = firstValue(slot?.classroom, fallbackClassroom);
      if (!startAt || !endAt) {
        return null;
      }
      return {
        id: firstValue(slot?.id, `slot-${index + 1}`),
        startAt,
        endAt,
        classroom,
      };
    })
    .filter(Boolean);

  if (slots.length > 0) {
    return slots;
  }

  const startAt = getRequestStartAt(source);
  const endAt = getRequestEndAt(source);
  if (!startAt || !endAt) {
    return [];
  }

  return [{
    id: "slot-1",
    startAt,
    endAt,
    classroom: firstValue(fallbackClassroom, getRequestClassroom(source)),
  }];
}

export function hasCancelPart(request = {}) {
  return getMakeupRequestKind(request) !== "makeup_only";
}

export function hasMakeupPart(request = {}) {
  return getMakeupRequestKind(request) !== "cancel_only";
}

function addRoom(rooms, value) {
  const room = normalizeRoomName(value);
  if (room) {
    rooms.set(room, room);
  }
}

function addRoomName(roomNames, value) {
  const room = normalizeRoomName(value);
  if (room && !roomNames.includes(room)) {
    roomNames.push(room);
  }
}

function subjectMatches(value, subject) {
  const target = text(subject);
  if (!target) {
    return true;
  }
  const values = Array.isArray(value)
    ? value
    : text(value)
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
  if (values.length === 0) {
    return true;
  }
  return values.some((item) => text(item) === target);
}

export function buildRoomOptions(classrooms = [], classes = [], options = {}) {
  const subject = text(options.subject);
  const rooms = new Map();

  for (const room of classrooms || []) {
    if (typeof room === "string") {
      addRoom(rooms, room);
    } else {
      if (!subjectMatches(room?.subjects || room?.subject, subject)) {
        continue;
      }
      addRoom(rooms, room?.name || room?.label || room?.room);
    }
  }

  for (const classItem of classes || []) {
    if (subject && text(classItem?.subject) !== subject) {
      continue;
    }
    for (const room of splitClassroomList(classItem?.classroom || classItem?.room || "")) {
      addRoom(rooms, room);
    }
    for (const slot of parseAcademicSchedule(classItem?.schedule, classItem)) {
      addRoom(rooms, slot.classroom);
    }
  }

  return [...rooms.values()];
}

function buildRegularClassCollisions(classes, targetSlots) {
  const collisions = [];
  if (!targetSlots.length || !(classes || []).length) {
    return collisions;
  }

  const parsedClasses = [];
  for (const classItem of classes || []) {
    const slots = [];
    for (const slot of parseAcademicSchedule(classItem?.schedule, classItem)) {
      const classroom = normalizeRoomName(slot.classroom);
      if (!classroom) continue;
      slots.push({
        day: slot.day,
        start: slot.start,
        end: slot.end,
        startMin: minutesFromTimeLabel(slot.start),
        endMin: minutesFromTimeLabel(slot.end),
        classroom,
      });
    }
    if (slots.length) {
      parsedClasses.push({
        id: text(classItem?.id),
        title: getClassDisplayName(classItem),
        slots,
      });
    }
  }

  for (const targetSlot of targetSlots) {
    const targetDay = dayLabelFromDate(targetSlot.startAt);
    const targetStart = minutesFromDateTime(targetSlot.startAt);
    const targetEnd = minutesFromDateTime(targetSlot.endAt);

    for (const classEntry of parsedClasses) {
      for (const slot of classEntry.slots) {
        if (slot.day !== targetDay) {
          continue;
        }

        if (!timeMinuteRangesOverlap(targetStart, targetEnd, slot.startMin, slot.endMin)) {
          continue;
        }

        collisions.push({
          id: classEntry.id,
          source: "regular_class",
          title: classEntry.title,
          classroom: slot.classroom,
          startLabel: slot.start,
          endLabel: slot.end,
          detail: `${slot.day} ${slot.start}-${slot.end}`,
        });
      }
    }
  }

  return collisions;
}

export function isEffectiveMakeupSchedule(value) {
  const minute = v => v === null || Number.isInteger(v) && v >= 0 && v <= 1440;
  const date = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
    && Number.isFinite(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
  return value?.version === 1 && Array.isArray(value.occupancies) && value.occupancies.every(row => row && typeof row === 'object'
    && typeof row.classId === 'string' && typeof row.className === 'string' && date(row.date)
    && (row.classroom === null || typeof row.classroom === 'string')
    && typeof row.uncertain === 'boolean' && typeof row.allRooms === 'boolean'
    && minute(row.startMinute) && minute(row.endMinute)
    && (row.startMinute === null || row.endMinute === null || row.startMinute < row.endMinute));
}

function buildEffectiveClassCollisions(context, targetSlots, roomNames) {
  const result = [];
  const label = minutes => minutes === null ? '미정' : `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  const validRoomNames = roomNames.filter(Boolean);
  const dayMsByDate = new Map();
  const getDayMs = (dateKey) => {
    let day = dayMsByDate.get(dateKey);
    if (day === undefined) {
      day = Date.parse(`${dateKey}T00:00:00+09:00`);
      dayMsByDate.set(dateKey, day);
    }
    return day;
  };
  for (const target of targetSlots) {
    const start = Date.parse(target.startAt), end = Date.parse(target.endAt);
    for (const row of context.occupancies) {
      const day = getDayMs(row.date);
      const knownBounds = row.startMinute !== null && row.endMinute !== null;
      const rowStart = day + (knownBounds ? row.startMinute : 0) * 60_000;
      const rowEnd = day + (knownBounds ? row.endMinute : 1440) * 60_000;
      if (!(start < rowEnd && rowStart < end)) continue;
      if (row.allRooms) {
        const id = row.id || `${row.classId}:${row.date}`;
        const startLabel = label(row.startMinute);
        const endLabel = label(row.endMinute);
        const detail = `${row.date} ${startLabel}-${endLabel}${row.uncertain ? ' · 정보 미정' : ''}`;
        for (const classroom of validRoomNames) {
          result.push({
            id, source: 'regular_class', title: row.className, classroom,
            startLabel, endLabel, detail,
          });
        }
      } else {
        const classroom = normalizeRoomName(row.classroom);
        if (!classroom) continue;
        const startLabel = label(row.startMinute);
        const endLabel = label(row.endMinute);
        result.push({
          id: row.id || `${row.classId}:${row.date}`, source: 'regular_class', title: row.className, classroom,
          startLabel, endLabel,
          detail: `${row.date} ${startLabel}-${endLabel}${row.uncertain ? ' · 정보 미정' : ''}`,
        });
      }
    }
  }
  return result;
}

function buildParsedTargetBounds(targetSlots) {
  const bounds = [];
  for (const targetSlot of targetSlots) {
    const startMs = toDate(targetSlot.startAt)?.getTime();
    const endMs = toDate(targetSlot.endAt)?.getTime();
    if (Number.isFinite(startMs) && Number.isFinite(endMs)) {
      bounds.push([startMs, endMs]);
    }
  }
  return bounds;
}

function overlapsParsedTargetBounds(targetBounds, startAt, endAt) {
  if (!targetBounds.length) return false;
  const rightStart = toDate(startAt)?.getTime();
  const rightEnd = toDate(endAt)?.getTime();
  if (!Number.isFinite(rightStart) || !Number.isFinite(rightEnd)) return false;
  for (let i = 0; i < targetBounds.length; i += 1) {
    if (targetBounds[i][0] < rightEnd && rightStart < targetBounds[i][1]) return true;
  }
  return false;
}

function buildMakeupRequestCollisions(requests, targetSlots, currentRequestId) {
  const collisions = [];
  const normalizedCurrentId = text(currentRequestId);
  const targetBounds = buildParsedTargetBounds(targetSlots);

  for (const request of requests || []) {
    const id = text(request?.id);
    if (id && id === normalizedCurrentId) {
      continue;
    }
    if (!ACTIVE_ROOM_RESERVATION_STATUSES.has(getRequestStatus(request))) {
      continue;
    }

    for (const requestSlot of normalizeMakeupSlots(request, getRequestClassroom(request))) {
      const classroom = normalizeRoomName(requestSlot.classroom);
      if (!classroom) {
        continue;
      }

      if (!overlapsParsedTargetBounds(targetBounds, requestSlot.startAt, requestSlot.endAt)) {
        continue;
      }

      collisions.push({
        id,
        source: "makeup_request",
        title: getRequestDisplayName(request),
        classroom,
        startAt: requestSlot.startAt,
        endAt: requestSlot.endAt,
        detail: `${toDateTimeLabel(requestSlot.startAt)}-${toTimeLabel(requestSlot.endAt)}`,
      });
    }
  }

  return collisions;
}

export function extractMakeupCalendarMeta(note) {
  const raw = text(note);
  const markerIndex = raw.indexOf(MAKEUP_CALENDAR_NOTE_MARKER);
  if (markerIndex < 0) {
    return null;
  }

  const jsonText = raw.slice(markerIndex + MAKEUP_CALENDAR_NOTE_MARKER.length).trim();
  if (!jsonText) {
    return null;
  }

  try {
    const parsed = JSON.parse(jsonText);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function buildAcademicEventCollisions(academicEvents, targetSlots, currentRequestId, activeRequestIds = null) {
  const collisions = [];
  const normalizedCurrentId = text(currentRequestId);
  const targetBounds = buildParsedTargetBounds(targetSlots);

  for (const event of academicEvents || []) {
    const meta = extractMakeupCalendarMeta(event?.note);
    if (!meta || meta.kind !== "makeup") {
      continue;
    }
    const metaRequestId = text(meta.requestId);
    if (metaRequestId && metaRequestId === normalizedCurrentId) {
      continue;
    }
    if (activeRequestIds && metaRequestId && !activeRequestIds.has(metaRequestId)) {
      continue;
    }

    const classroom = normalizeRoomName(meta.classroom);
    const eventStartAt = firstValue(meta.startAt, event?.start_at);
    const eventEndAt = firstValue(meta.endAt, event?.end_at);
    if (!classroom || !overlapsParsedTargetBounds(targetBounds, eventStartAt, eventEndAt)) {
      continue;
    }

    collisions.push({
      id: text(event?.id),
      source: "academic_event",
      title: firstValue(event?.title, "캘린더 일정"),
      classroom,
      startAt: eventStartAt,
      endAt: eventEndAt,
      detail: `${toDateTimeLabel(eventStartAt)}-${toTimeLabel(eventEndAt)}`,
    });
  }

  return collisions;
}

export function buildRoomAvailability({
  classrooms = [],
  classes = [],
  requests = [],
  academicEvents = [],
  startAt = "",
  endAt = "",
  slots = [],
  currentRequestId = "",
  subject = "",
  ignoreOrphanedMakeupEvents = false,
  activeEventRequestIds,
  effectiveSchedule,
  legacyBindings,
  currentRequest,
} = {}) {
  const selectedSubject = text(subject);
  const roomNames = buildRoomOptions(classrooms, classes, { subject: selectedSubject });
  const targetSlots = normalizeMakeupSlots({ makeupSlots: slots, makeupStartAt: startAt, makeupEndAt: endAt });
  const activeRequestIds = ignoreOrphanedMakeupEvents
    ? new Set(activeEventRequestIds === undefined ? (requests || [])
      .filter((request) => ACTIVE_ROOM_RESERVATION_STATUSES.has(getRequestStatus(request)))
      .map((request) => text(request?.id))
      .filter(Boolean) : activeEventRequestIds)
    : null;
  for (const slot of targetSlots) {
    addRoomName(roomNames, slot.classroom);
  }
  const legacyBinding = text(currentRequest?.id) === text(currentRequestId)
    ? matchingLegacyMakeupBinding(currentRequest, targetSlots, legacyBindings) : null;
  const collisions = [
    ...(effectiveSchedule?.version === 1
      ? buildEffectiveClassCollisions({ ...effectiveSchedule, occupancies: effectiveSchedule.occupancies.filter(row => !excludesLegacyMakeupOccupancy(legacyBinding, row)) }, targetSlots, roomNames)
      : buildRegularClassCollisions(classes, targetSlots)),
    ...buildMakeupRequestCollisions(requests, targetSlots, currentRequestId),
    ...buildAcademicEventCollisions(academicEvents, targetSlots, currentRequestId, activeRequestIds),
  ];
  const collisionsByRoom = new Map();

  for (const collision of collisions) {
    const room = normalizeRoomName(collision.classroom);
    if (!room) {
      continue;
    }
    if (!collisionsByRoom.has(room)) {
      collisionsByRoom.set(room, []);
    }
    collisionsByRoom.get(room).push(collision);
    if (!selectedSubject && !roomNames.includes(room)) {
      roomNames.push(room);
    }
  }

  return roomNames
    .map((name) => {
      const roomCollisions = collisionsByRoom.get(name) || [];
      return {
        name,
        available: roomCollisions.length === 0,
        collisions: roomCollisions,
      };
    });
}

export function getDefaultMakeupEndAt(startAt, classItem = {}) {
  const start = toDate(startAt);
  if (!start) {
    return "";
  }

  const firstSlot = parseAcademicSchedule(classItem?.schedule, classItem)[0];
  const durationMinutes = firstSlot
    ? Math.max(minutesFromTimeLabel(firstSlot.end) - minutesFromTimeLabel(firstSlot.start), 30)
    : 120;
  const end = new Date(start.getTime() + durationMinutes * 60 * 1000);
  const dateKey = toDateKey(end);
  const time = toTimeLabel(end);

  return `${dateKey}T${time}:00+09:00`;
}

function buildSchedulePlanDefaults(rawPlan = {}, classRecord = {}) {
  return {
    subject: firstValue(classRecord.subject, rawPlan.subject),
    className: firstValue(classRecord.name, classRecord.className, classRecord.class_name, rawPlan.className),
    schedule: firstValue(classRecord.schedule, rawPlan.schedule),
    selectedDays: Array.isArray(rawPlan.selectedDays)
      ? rawPlan.selectedDays
      : deriveSelectedDaysFromSchedule(firstValue(classRecord.schedule, rawPlan.schedule)),
    textbookIds: Array.isArray(classRecord.textbookIds)
      ? classRecord.textbookIds
      : Array.isArray(classRecord.textbook_ids)
        ? classRecord.textbook_ids
        : [],
    textbooks: Array.isArray(classRecord.textbooks) ? classRecord.textbooks : [],
  };
}

export function applyMakeupRequestToSchedulePlan(rawPlan = {}, classRecord = {}, request = {}) {
  const cancelDate = firstValue(request.cancelDate, request.cancel_date);
  const reason = firstValue(request.reason);
  const classroom = firstValue(request.makeupClassroom, request.makeup_classroom);
  const hasCancel = hasCancelPart(request);
  const hasMakeup = hasMakeupPart(request);
  const makeupSlots = hasMakeup ? normalizeMakeupSlots(request, classroom) : [];
  const makeupDate = toDateKey(makeupSlots[0]?.startAt);
  const defaults = buildSchedulePlanDefaults(rawPlan, classRecord);
  const previousState = rawPlan?.sessionStates?.[cancelDate] || {};
  const cancelDateIsMaterialized =
    hasCancel &&
    isDateWithinScheduleBillingPeriods(rawPlan, defaults, cancelDate);
  const linkedMakeupDate = cancelDateIsMaterialized ? makeupDate : "";
  const makeupMemo = makeupSlots
    .map((slot) => {
      const slotClassroom = firstValue(slot.classroom, classroom);
      return `보강 ${toDateTimeLabel(slot.startAt)}-${toTimeLabel(slot.endAt)}${slotClassroom ? ` · ${slotClassroom}` : ""}`;
    })
    .join(" · ");
  const makeupStateEntries = Object.fromEntries(
    [...new Set(makeupSlots.map((slot) => toDateKey(slot.startAt)).filter(Boolean))]
      .filter((slotDate) => slotDate !== linkedMakeupDate)
      .map((slotDate) => {
        const slotRooms = [...new Set(
          makeupSlots
            .filter((slot) => toDateKey(slot.startAt) === slotDate)
            .map((slot) => firstValue(slot.classroom, classroom))
            .filter(Boolean),
        )];
        return [
          slotDate,
          {
            ...(rawPlan?.sessionStates?.[slotDate] || {}),
            state: "makeup",
            memo: [
              `보강: ${firstValue(request.className, request.class_name, defaults.className)}`,
              slotRooms.join(", "),
            ].filter(Boolean).join(" · "),
          },
        ];
      }),
  );
  const nextPlan = {
    ...rawPlan,
    subject: firstValue(rawPlan.subject, defaults.subject),
    className: firstValue(rawPlan.className, defaults.className),
    selectedDays: Array.isArray(rawPlan.selectedDays) && rawPlan.selectedDays.length > 0
      ? rawPlan.selectedDays
      : defaults.selectedDays,
    sessionStates: {
      ...(rawPlan?.sessionStates || {}),
      ...(hasCancel ? {
        [cancelDate]: {
          ...previousState,
          state: "exception",
          memo: reason ? `휴강: ${reason}` : firstValue(previousState.memo, "휴강"),
          makeupMemo,
          makeupDate,
        },
      } : {}),
      ...makeupStateEntries,
    },
  };

  if (
    (hasCancel && !parseDateValue(cancelDate)) ||
    (hasMakeup && !parseDateValue(makeupDate)) ||
    (!hasCancel && !hasMakeup)
  ) {
    return buildSchedulePlanForSave(rawPlan || {}, defaults);
  }

  return buildSchedulePlanForSave(nextPlan, defaults);
}

function buildMakeupCalendarNote(meta, reason) {
  const body = [
    reason ? `사유: ${reason}` : "",
    `${MAKEUP_CALENDAR_NOTE_MARKER} ${JSON.stringify(meta)}`,
  ].filter(Boolean);
  return body.join("\n");
}

export function buildMakeupCalendarDrafts(request = {}) {
  const requestId = text(request.id);
  const className = firstValue(request.className, request.class_name, request.title);
  const subject = firstValue(request.subject);
  const reason = firstValue(request.reason);
  const classroom = firstValue(request.makeupClassroom, request.makeup_classroom);
  const cancelDate = firstValue(request.cancelDate, request.cancel_date);
  const makeupStartAt = firstValue(request.makeupStartAt, request.makeup_start_at);
  const makeupEndAt = firstValue(request.makeupEndAt, request.makeup_end_at);
  const hasCancel = hasCancelPart(request);
  const hasMakeup = hasMakeupPart(request);
  const makeupSlots = hasMakeup ? normalizeMakeupSlots(request, classroom) : [];
  const cancelEventId = firstValue(request.cancelAcademicEventId, request.cancel_academic_event_id);
  const makeupEventId = firstValue(request.makeupAcademicEventId, request.makeup_academic_event_id);
  const makeupEventIds = readMakeupSlots(request.makeupAcademicEventIds || request.makeup_academic_event_ids);

  return [
    ...(hasCancel ? [{
      id: cancelEventId,
      title: `[휴강] ${className}`,
      type: "팁스",
      start: cancelDate,
      end: cancelDate,
      grade: "all",
      category: "all",
      note: buildMakeupCalendarNote({
        kind: "cancel",
        requestId,
        className,
        subject,
        cancelDate,
        reason,
      }, reason),
    }] : []),
    ...(hasMakeup ? makeupSlots.map((slot, index) => {
      const slotClassroom = firstValue(slot.classroom, classroom);
      return {
        id: firstValue(makeupEventIds[index], index === 0 ? makeupEventId : ""),
        title: `[보강] ${className}${slotClassroom ? ` · ${slotClassroom}` : ""}`,
        type: "팁스",
        start: toDateKey(slot.startAt),
        end: toDateKey(slot.startAt),
        grade: "all",
        category: "all",
        note: buildMakeupCalendarNote({
          kind: "makeup",
          requestId,
          className,
          subject,
          classroom: slotClassroom,
          startAt: firstValue(slot.startAt, makeupStartAt),
          endAt: firstValue(slot.endAt, makeupEndAt),
          slotIndex: index,
          reason,
        }, reason),
      };
    }) : []),
  ];
}
