import { periodOwnedMonthKey } from "./normalized-lesson-display.ts";

// Pure client-side mirrors of the normalized lesson RPC contracts added in
// supabase/migrations/20261219140000_normalized_lesson_schedule_domain_parity.sql.
// The server stays authoritative; these helpers only fail fast with a specific
// message and shape the exact inputs the RPCs accept.

type Row = Record<string, unknown>;

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

export function isValidLessonDate(value: string) {
  if (!/^[1-9]\d{3}-(0[1-9]|1[0-2])-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function addMonths(monthKey: string, delta: number) {
  const [year, month] = monthKey.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1 + delta, 1));
  return date.toISOString().slice(0, 10);
}

function monthEnd(monthKey: string) {
  const [year, month] = monthKey.split("-").map(Number);
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
}

// Mirrors save_class_billing_period_v1 validation (22023): the period must
// intersect the selected month, start no earlier than the previous month's
// first day, end no later than the day before the month after next, and span
// at most 62 days.
export function normalizedBillingPeriodError(monthKey: string, startDate: string, endDate: string): string {
  if (!/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(monthKey)) return "월을 다시 선택해 주세요.";
  if (!isValidLessonDate(startDate) || !isValidLessonDate(endDate)) {
    return "시작일과 종료일을 모두 선택해 주세요.";
  }
  if (endDate < startDate) return "종료일은 시작일 이후로 선택해 주세요.";
  const spanDays = (new Date(`${endDate}T00:00:00Z`).getTime()
    - new Date(`${startDate}T00:00:00Z`).getTime()) / 86_400_000;
  if (spanDays > 62) return "월별 회차 기간은 62일 이내로 설정해 주세요.";
  const calStart = `${monthKey}-01`;
  const calEnd = monthEnd(monthKey);
  if (endDate < calStart || startDate > calEnd) {
    return "선택한 월과 겹치는 기간으로 설정해 주세요.";
  }
  if (startDate < addMonths(monthKey, -1)) {
    return "시작일은 전월 1일 이후로 선택해 주세요.";
  }
  const nextBound = new Date(`${addMonths(monthKey, 2)}T00:00:00Z`);
  nextBound.setUTCDate(nextBound.getUTCDate() - 1);
  if (endDate > nextBound.toISOString().slice(0, 10)) {
    return "종료일은 다음 달 말일까지만 선택할 수 있습니다.";
  }
  return "";
}

export type NormalizedManualSessionDefaults = {
  startTime: string | null;
  endTime: string | null;
  teacherCatalogId: string | null;
  classroomCatalogId: string | null;
};

// A manually added lesson inherits time/teacher/classroom from the nearest
// counted lesson in the loaded range so the common case needs no re-entry.
// An incomplete or reversed time pair is dropped instead of guessed.
export function normalizedManualSessionDefaults(
  sessions: Row[],
  dateKey: string,
): NormalizedManualSessionDefaults {
  const empty: NormalizedManualSessionDefaults = {
    startTime: null, endTime: null, teacherCatalogId: null, classroomCatalogId: null,
  };
  if (!isValidLessonDate(dateKey)) return empty;
  const target = new Date(`${dateKey}T00:00:00Z`).getTime();
  let best: Row | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const row of sessions) {
    const state = text(row.schedule_state || row.scheduleState);
    if (state !== "active" && state !== "makeup") continue;
    const date = text(row.session_date || row.sessionDate || row.date);
    if (!isValidLessonDate(date)) continue;
    const distance = Math.abs(new Date(`${date}T00:00:00Z`).getTime() - target);
    if (distance < bestDistance || (distance === bestDistance && best
      && date < text(best.session_date || best.sessionDate || best.date))) {
      best = row;
      bestDistance = distance;
    }
  }
  if (!best) return empty;
  const startTime = text(best.start_time || best.startTime).slice(0, 5);
  const endTime = text(best.end_time || best.endTime).slice(0, 5);
  const validPair = /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(startTime)
    && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(endTime) && startTime < endTime;
  return {
    startTime: validPair ? startTime : null,
    endTime: validPair ? endTime : null,
    teacherCatalogId: text(best.teacher_catalog_id || best.teacherCatalogId) || null,
    classroomCatalogId: text(best.classroom_catalog_id || best.classroomCatalogId) || null,
  };
}

// Every row linked to a source session, in any state. After unlink the pair
// RPC leaves the makeup row skipped with its link intact and reuses that same
// row on the next pair save, so dirty-edit guards must cover skipped rows too.
export function findLinkedMakeupSessions(sessions: Row[], sourceSessionId: string): Row[] {
  if (!sourceSessionId) return [];
  return sessions.filter((row) => text(row.makeup_of_session_id || row.makeupOfSessionId) === sourceSessionId);
}

// The row the pair RPC reuses: latest linked row by created_at, then id,
// matching its `order by created_at desc, id desc limit 1` selection.
export function latestLinkedMakeupSession(sessions: Row[], sourceSessionId: string): Row | null {
  const linked = findLinkedMakeupSessions(sessions, sourceSessionId);
  linked.sort((left, right) => text(right.created_at).localeCompare(text(left.created_at))
    || text(right.id).localeCompare(text(left.id)));
  return linked[0] || null;
}

// The active linked makeup row for a source session, when it is inside the
// loaded range. Absence here does not prove none exists server-side; the pair
// RPC resolves create/move/unlink atomically either way.
export function findLinkedMakeupSession(sessions: Row[], sourceSessionId: string): Row | null {
  const linked = findLinkedMakeupSessions(sessions, sourceSessionId)
    .filter((row) => text(row.schedule_state || row.scheduleState) === "makeup");
  linked.sort((left, right) => {
    const byDate = text(right.session_date || right.sessionDate)
      .localeCompare(text(left.session_date || left.sessionDate));
    return byDate || text(right.id).localeCompare(text(left.id));
  });
  return linked[0] || null;
}

export type ExpectedNormalizedBillingPeriod =
  | { exists: false }
  | { exists: true; startDate: string; endDate: string };

// Mirrors the per-month compare-and-set lookup inside
// save_class_billing_period_v1 (first object entry owned by monthKey).
export function expectedNormalizedBillingPeriod(
  monthKey: string,
  savedPeriods: Row[],
): ExpectedNormalizedBillingPeriod {
  if (!/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(monthKey) || !Array.isArray(savedPeriods)) {
    return { exists: false };
  }
  const match = savedPeriods.find((period) => (
    Boolean(period) && typeof period === "object" && !Array.isArray(period)
    && periodOwnedMonthKey(period) === monthKey
  ));
  if (!match) return { exists: false };
  const startDate = text(match.startDate) || text(match.start_date);
  const endDate = text(match.endDate) || text(match.end_date);
  if (!startDate || !endDate) return { exists: false };
  return { exists: true, startDate, endDate };
}

export type ExpectedLinkedMakeupSession =
  | { exists: false }
  | { exists: true; id: string; revision: number };

// Mirrors the linked makeup row revision CAS in save_class_lesson_makeup_pair_v1.
export function expectedLinkedMakeupSession(linkedRow: Row | null): ExpectedLinkedMakeupSession {
  if (!linkedRow || typeof linkedRow !== "object") return { exists: false };
  const id = text(linkedRow.id);
  const rawRevision = linkedRow.revision;
  const revision = typeof rawRevision === "number" ? rawRevision : Number(rawRevision);
  if (!id || !Number.isInteger(revision) || revision < 0) return { exists: false };
  return { exists: true, id, revision };
}

// Legacy-parity 5-step calendar cycle for a drafted new normalized session:
// null -> active (정상) -> exception (휴강) -> makeup (보강) -> tbd (미정) -> null (해제).
export function nextPendingNormalizedCreateState(
  currentState: string | null,
): "active" | "exception" | "makeup" | "tbd" | null {
  if (!currentState) return "active";
  if (currentState === "active") return "exception";
  if (currentState === "exception") return "makeup";
  if (currentState === "makeup") return "tbd";
  return null;
}

// Matches the standalone manual-create predicate in
// dashboard_private.continuous_class_schedule_generation_candidates_v1 so
// linked makeup rows and non-manual-* keyed rows never suppress default slots.
export function isStandaloneManualSessionRow(row: Row): boolean {
  return text(row.origin) === "manual"
    && !text(row.source_schedule_slot_id || row.sourceScheduleSlotId)
    && !text(row.makeup_of_session_id || row.makeupOfSessionId)
    && text(row.session_key || row.sessionKey).startsWith("manual-")
    && text(row.schedule_state || row.scheduleState) !== "skipped";
}

// Specific Korean messages for the SQLSTATE/message pairs the three new RPCs
// raise: P0001 class_schedule_stale, P0002 class_schedule_not_found,
// 22023 class_schedule_validation / class_schedule_billing_period_overlap /
// class_schedule_catalog_invalid / class_schedule_date_occupied.
export function normalizedMutationErrorMessage(error: unknown, fallback: string): string {
  const value = error as { code?: string; message?: string } | null;
  const message = text(value?.message);
  if (message === "class_schedule_date_occupied") {
    return "이미 회차가 있는 날짜입니다. 최신 일정을 확인하거나 다른 빈 날짜를 선택해 주세요.";
  }
  if (message === "class_schedule_billing_period_overlap") {
    return "다른 월의 회차 기간과 겹칩니다. 겹치는 월의 기간을 먼저 조정해 주세요.";
  }
  if (message === "class_schedule_catalog_invalid") {
    return "선택한 선생님 또는 강의실을 사용할 수 없습니다. 다시 선택해 주세요.";
  }
  if (message === "class_schedule_stale") {
    return "다른 곳에서 일정이 변경되어 저장하지 않았습니다. 최신 일정을 다시 불러온 뒤 시도해 주세요.";
  }
  if (message === "class_schedule_not_found" || value?.code === "P0002") {
    return "일정을 찾지 못했습니다. 최신 일정을 다시 불러온 뒤 시도해 주세요.";
  }
  if (message === "class_schedule_validation" || value?.code === "22023") {
    return "입력한 날짜·시간을 확인한 뒤 다시 저장해 주세요.";
  }
  return fallback;
}
