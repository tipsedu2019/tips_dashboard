import { parseTimetableOperationalConflictDetails, timetableConflictSummary } from "./timetable-operational-conflict-details.ts";

type Input = { classId: string; patch: Record<string, unknown>; expectedSchedulePlan?: Record<string, unknown> | null };
type Dependencies = {
  requestKey: string;
  rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
  refresh?: () => Promise<unknown>;
};
/** Retain this action for retries of the same submitted input. */
export function createTimetableOperationalMutation({ requestKey, rpc, refresh }: Dependencies) {
  return {
    requestKey,
    async save(input: Input) {
      const { data, error } = await rpc("update_class_operational_v1", {
        p_class_id: input.classId,
        p_patch: input.patch,
        p_request_key: requestKey,
        p_expected_schedule_plan: input.expectedSchedulePlan ?? null,
      });
      if (error) throw error;
      if (input.patch.status === "종강") {
        const receipt = data as { closeResult?: { id?: string; classId?: string; status?: string }; classRow?: { id?: string; status?: string } } | null;
        const close = receipt?.closeResult;
        if (!close || close.id !== input.classId || close.classId !== input.classId || close.status !== "종강"
          || (receipt?.classRow && (receipt.classRow.id !== input.classId || receipt.classRow.status !== "종강"))) {
          throw Object.assign(new Error("class_operational_receipt_invalid"), { code: "CLASS_OPERATIONAL_RECEIPT_INVALID" });
        }
      }
      try {
        const receipt = await refresh?.();
        return { data, refreshStatus: (receipt as { status?: string } | undefined)?.status === "pending" ? "pending" as const : "complete" as const };
      } catch {
        return { data, refreshStatus: "pending" as const };
      }
    },
  };
}

export type ClassCloseBlocker = {
  enrollmentId?: string;
  classId?: string;
  taskId?: string;
  trackId?: string;
  studentName?: string;
  subject?: string;
  workflowStatus?: string;
  archivedTrack?: boolean;
  hasOpenBatch?: boolean;
  enrollmentStatus?: string;
};

export type ClassCloseBlockerLink = {
  key: string;
  enrollmentId: string;
  classId: string;
  className: string;
  taskId: string;
  trackId: string;
  studentName: string;
  subject: string;
  workflowStatus: string;
  reason: string;
  tabLabel: string;
  href: string | null;
  archivedTrack: boolean;
  hasOpenBatch: boolean;
  enrollmentStatus: string;
};

const REGISTRATION_BLOCKER_LABELS: Record<string, string> = {
  inquiry: "문의·예정등록 잔존",
  level_test_requested: "레벨테스트 요청·예정등록 잔존",
  level_test_completed: "레벨테스트 완료·예정등록 잔존",
  consultation_requested: "상담 요청·예정등록 잔존",
  consultation_completed: "상담 완료·예정등록 잔존",
  observation_requested: "청강 요청·예정등록 잔존",
  observation_completed: "청강 완료·예정등록 잔존",
  not_registered: "미등록·예정등록 잔존",
  inquiry_only: "단순문의·예정등록 잔존",
  registered: "등록완료·예정등록 잔존",
  payment_in_progress: "결제 진행중",
  enrollment_requested: "등록 요청",
  waiting_current_class: "대기",
  waiting_new_class: "대기",
  waiting_next_opening: "대기",
  waiting_opening: "대기",
};

const COMPLETED_TAB_WORKFLOW_STATUSES = new Set(["registered", "not_registered", "inquiry_only"]);

export function getRegistrationBlockerTabLabel(workflowStatus: string): string {
  const key = workflowStatus.trim();
  if (COMPLETED_TAB_WORKFLOW_STATUSES.has(key)) return "완료";
  if (key === "enrollment_requested") return "등록 요청";
  if (key === "payment_in_progress") return "결제 진행";
  if (key === "waiting_current_class" || key === "waiting_new_class" || key === "waiting_next_opening" || key === "waiting_opening") {
    return "대기";
  }
  if (key === "consultation_completed") return "상담 완료";
  if (key === "consultation_requested") return "상담 요청";
  if (key === "level_test_requested" || key === "level_test_completed") return "레벨테스트";
  if (key === "observation_requested" || key === "observation_completed") return "청강";
  if (key === "inquiry") return "문의";
  return "";
}

function buildRegistrationBlockerHref(blocker: ClassCloseBlocker): string | null {
  if (blocker.archivedTrack) return null;
  const taskId = typeof blocker.taskId === "string" ? blocker.taskId.trim() : "";
  if (!taskId) return null;
  const trackId = typeof blocker.trackId === "string" ? blocker.trackId.trim() : "";
  const params = new URLSearchParams({ taskId });
  if (trackId) params.set("trackId", trackId);
  return `/admin/registration?${params.toString()}`;
}

function resolveBlockerReason(item: ClassCloseBlocker): string {
  const statusKey = typeof item.workflowStatus === "string" ? item.workflowStatus.trim() : "";
  if (item.hasOpenBatch && !REGISTRATION_BLOCKER_LABELS[statusKey]) {
    return "입학 배치 미완료";
  }
  return REGISTRATION_BLOCKER_LABELS[statusKey] || (item.hasOpenBatch ? "입학 배치 미완료" : "예정 등록");
}

export function extractClassCloseBlockers(
  error: unknown,
  context: { classId?: string; className?: string } = {},
): ClassCloseBlockerLink[] {
  const raw = (error as { classCloseBlockers?: unknown } | null)?.classCloseBlockers;
  if (!Array.isArray(raw) || raw.length === 0) return [];
  const contextClassId = typeof context.classId === "string" ? context.classId.trim() : "";
  const contextClassName = typeof context.className === "string" ? context.className.trim() : "";
  const items: ClassCloseBlockerLink[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < raw.length; index += 1) {
    const item = raw[index];
    if (!item || typeof item !== "object") continue;
    const blocker = item as ClassCloseBlocker;
    const enrollmentId = typeof blocker.enrollmentId === "string" ? blocker.enrollmentId.trim() : "";
    const classId = (typeof blocker.classId === "string" && blocker.classId.trim()) || contextClassId;
    const taskId = typeof blocker.taskId === "string" ? blocker.taskId.trim() : "";
    const trackId = typeof blocker.trackId === "string" ? blocker.trackId.trim() : "";
    const studentName = typeof blocker.studentName === "string" && blocker.studentName.trim()
      ? blocker.studentName.trim()
      : blocker.archivedTrack
        ? "숨김 과목 예정등록"
        : "학생 미상";
    const subject = typeof blocker.subject === "string" ? blocker.subject.trim() : "";
    const workflowStatus = typeof blocker.workflowStatus === "string" ? blocker.workflowStatus.trim() : "";
    const key = [classId, enrollmentId || trackId || taskId || `${studentName}:${subject}:${index}`].join(":");
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({
      key,
      enrollmentId,
      classId,
      className: contextClassName,
      taskId,
      trackId,
      studentName,
      subject,
      workflowStatus,
      reason: resolveBlockerReason(blocker),
      tabLabel: blocker.archivedTrack ? "" : getRegistrationBlockerTabLabel(workflowStatus),
      href: buildRegistrationBlockerHref(blocker),
      archivedTrack: Boolean(blocker.archivedTrack),
      hasOpenBatch: Boolean(blocker.hasOpenBatch),
      enrollmentStatus: typeof blocker.enrollmentStatus === "string" ? blocker.enrollmentStatus.trim() : "",
    });
  }
  return items;
}

export type ClassCloseAutoReleasedPlanned = {
  enrollmentId: string;
  taskId: string;
  trackId: string;
  studentName: string;
  subject: string;
  workflowStatus: string;
  className: string;
};

const AUTO_RELEASED_STATUS_LABELS: Record<string, string> = {
  inquiry: "문의",
  level_test_requested: "레벨테스트 요청",
  level_test_completed: "레벨테스트 완료",
  consultation_requested: "상담 요청",
  consultation_completed: "상담 완료",
  observation_requested: "청강 요청",
  observation_completed: "청강 완료",
  waiting_current_class: "현재반 대기",
  waiting_new_class: "신규반 대기",
  waiting_next_opening: "다음 개강 대기",
  waiting_opening: "개강 대기",
  enrollment_requested: "등록 요청",
  payment_in_progress: "결제 진행중",
  registered: "등록완료",
  not_registered: "미등록",
  inquiry_only: "단순문의",
};

export function extractClassCloseAutoReleasedPlanned(
  result: unknown,
  context: { className?: string } = {},
): { count: number; items: ClassCloseAutoReleasedPlanned[] } {
  if (!result || typeof result !== "object") {
    return { count: 0, items: [] };
  }
  const record = result as {
    canceledPlannedCount?: unknown;
    canceledPlannedEnrollmentIds?: unknown;
    canceledPlannedEnrollments?: unknown;
  };
  const className = typeof context.className === "string" ? context.className.trim() : "";
  const rawItems = Array.isArray(record.canceledPlannedEnrollments) ? record.canceledPlannedEnrollments : [];
  const items: ClassCloseAutoReleasedPlanned[] = [];
  for (const raw of rawItems) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    items.push({
      enrollmentId: typeof item.enrollmentId === "string" ? item.enrollmentId.trim() : "",
      taskId: typeof item.taskId === "string" ? item.taskId.trim() : "",
      trackId: typeof item.trackId === "string" ? item.trackId.trim() : "",
      studentName: typeof item.studentName === "string" ? item.studentName.trim() : "",
      subject: typeof item.subject === "string" ? item.subject.trim() : "",
      workflowStatus: typeof item.workflowStatus === "string" ? item.workflowStatus.trim() : "",
      className,
    });
  }
  const rawCount = typeof record.canceledPlannedCount === "number" && Number.isFinite(record.canceledPlannedCount)
    ? record.canceledPlannedCount
    : Array.isArray(record.canceledPlannedEnrollmentIds)
      ? record.canceledPlannedEnrollmentIds.length
      : items.length;
  return { count: Math.max(rawCount, items.length), items };
}

export function formatClassCloseAutoReleasedNotice(
  entries: Array<{ result: unknown; className?: string }>,
  options: { mode?: "single" | "bulk"; closedCount?: number } = {},
): string {
  let totalCount = 0;
  const allItems: ClassCloseAutoReleasedPlanned[] = [];
  for (const entry of entries) {
    const extracted = extractClassCloseAutoReleasedPlanned(entry.result, { className: entry.className });
    totalCount += extracted.count;
    allItems.push(...extracted.items);
  }
  if (totalCount <= 0) return "";
  const parts = allItems.slice(0, 3).map((item) => {
    const statusLabel = AUTO_RELEASED_STATUS_LABELS[item.workflowStatus] || item.workflowStatus || "예정 등록";
    const student = item.studentName || "학생 미상";
    const subjectPart = item.subject ? `${item.subject}·` : "";
    const detail = `${student}(${subjectPart}${statusLabel})`;
    return options.mode === "bulk" && item.className ? `${item.className}: ${detail}` : detail;
  });
  const remaining = totalCount - parts.length;
  if (remaining > 0 && parts.length > 0) {
    parts.push(`외 ${remaining}건`);
  }
  const detailSuffix = parts.length > 0 ? ` (${parts.join(", ")})` : "";
  if (options.mode === "bulk") {
    const closedPrefix = options.closedCount && options.closedCount > 0 ? `선택 ${options.closedCount}건 종강 완료 · ` : "";
    return `${closedPrefix}예정 등록 ${totalCount}건 자동 해제됨${detailSuffix}`;
  }
  return `예정 등록 ${totalCount}건 자동 해제됨${detailSuffix}`;
}

function formatClassCloseBlockers(raw: unknown): string {
  if (!Array.isArray(raw) || raw.length === 0) {
    return "등록 진행 중(예정 등록 또는 미완료 입학 배치)인 학생이 있어 종강할 수 없습니다. 등록관리에서 먼저 완료하거나 취소해 주세요.";
  }
  const blockers = raw.filter((item): item is ClassCloseBlocker => Boolean(item && typeof item === "object"));
  if (blockers.length === 0) {
    return "등록 진행 중(예정 등록 또는 미완료 입학 배치)인 학생이 있어 종강할 수 없습니다. 등록관리에서 먼저 완료하거나 취소해 주세요.";
  }
  const archivedCount = blockers.filter((item) => item.archivedTrack).length;
  const visible = blockers.filter((item) => !item.archivedTrack);
  const parts = visible.slice(0, 3).map((item) => {
    const name = typeof item.studentName === "string" && item.studentName.trim() ? item.studentName.trim() : "학생 미상";
    const subject = typeof item.subject === "string" ? item.subject.trim() : "";
    const reason = resolveBlockerReason(item);
    return `${name}(${subject ? `${subject}·` : ""}${reason})`;
  });
  const remaining = visible.length - 3;
  if (remaining > 0) parts.push(`외 ${remaining}건`);
  if (archivedCount > 0) parts.push(`숨김 과목 예정등록 ${archivedCount}건`);
  const needsAdminCleanup = archivedCount > 0 || blockers.some((item) => (
    item.workflowStatus === "not_registered" || item.workflowStatus === "inquiry_only"
  ));
  const hasCompletedTabBlocker = blockers.some((item) => (
    typeof item.workflowStatus === "string" && COMPLETED_TAB_WORKFLOW_STATUSES.has(item.workflowStatus.trim())
  ));
  const summary = parts.join(", ");
  if (needsAdminCleanup) {
    return `등록 진행 중(예정 등록 또는 미완료 입학 배치)인 학생이 있어 종강할 수 없습니다. [차단: ${summary}] 등록관리(완료 탭 포함)에서 예정 수업을 해제하거나 숨김·미등록 잔존 건은 관리자 정리가 필요합니다.`;
  }
  if (hasCompletedTabBlocker) {
    return `등록 진행 중(예정 등록 또는 미완료 입학 배치)인 학생이 있어 종강할 수 없습니다. [차단: ${summary}] 등록관리 > 완료 탭에서 예정 수업을 수강 취소해 주세요.`;
  }
  return `등록 진행 중(예정 등록 또는 미완료 입학 배치)인 학생이 있어 종강할 수 없습니다. [차단: ${summary}] 등록관리에서 먼저 완료하거나 취소해 주세요.`;
}

export function timetableOperationalErrorMessage(error: unknown, fallback: string): string {
  const value = error as { code?: string; message?: string; name?: string; classCloseBlockers?: unknown } | null;
  if (value?.code === "23P01" && value.message === "timetable_resource_conflict") {
    return timetableConflictSummary(parseTimetableOperationalConflictDetails(error));
  }
  if (value?.message === "class_schedule_stale" || value?.message === "timetable_stale") {
    return "운영 일정이 변경되었습니다. 입력을 유지한 채 최신 일정을 다시 불러와 주세요.";
  }
  if (value?.code === "57014") {
    return "일정 확인에 시간이 오래 걸려 저장이 중단되었습니다. 잠시 후 다시 저장해 주세요.";
  }
  if (value?.message === "class_close_open_admission_batch") {
    return formatClassCloseBlockers(value.classCloseBlockers);
  }
  if (value?.message === "class_close_roster_invalid") {
    return "수업·학생 명단 정보가 일치하지 않아 종강할 수 없습니다. 수업 상세에서 학생 명단을 확인해 주세요.";
  }
  if (value?.message === "class_already_closed") {
    return "이미 종강 처리된 수업입니다. 목록을 새로고침해 주세요.";
  }
  if (value?.message === "class_close_refresh_required") {
    return "종강 처리 중 수업 상태나 학생 명단이 변경되었습니다. 목록을 새로고침한 뒤 다시 시도해 주세요.";
  }
  if (value?.message === "class_schedule_forbidden" || value?.message === "class_close_requires_rpc") {
    return "수업 상태를 변경할 권한이 없습니다.";
  }
  if (value?.message === "class_close_not_found" || value?.message === "class_schedule_not_found") {
    return "수업 정보를 찾을 수 없습니다. 목록을 새로고침해 주세요.";
  }
  if (value?.message === "class_schedule_catalog_invalid") {
    return "등록된 선생님 또는 강의실 정보를 확인할 수 없습니다. 입력값을 다시 확인해 주세요.";
  }
  if (value?.message === "class_schedule_validation") {
    return "수업 정보 형식이 올바르지 않습니다. 입력값을 다시 확인해 주세요.";
  }
  if (value?.code === "CLASS_OPERATIONAL_RECEIPT_INVALID"
    || value?.name === "TimeoutError" || value?.name === "AbortError"
    || /^(TimeoutError|AbortError):/.test(value?.message || "")) {
    return "저장 결과를 확인하지 못했습니다. 입력은 유지되었으니 다시 저장해 주세요.";
  }
  return fallback;
}
