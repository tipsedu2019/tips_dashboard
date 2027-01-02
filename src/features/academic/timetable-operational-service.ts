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

type ClassCloseBlocker = {
  studentName?: string;
  subject?: string;
  workflowStatus?: string;
  archivedTrack?: boolean;
  hasOpenBatch?: boolean;
  enrollmentStatus?: string;
};

const REGISTRATION_BLOCKER_LABELS: Record<string, string> = {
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
    const statusKey = typeof item.workflowStatus === "string" ? item.workflowStatus.trim() : "";
    const reason = item.hasOpenBatch && !REGISTRATION_BLOCKER_LABELS[statusKey]
      ? "입학 배치 미완료"
      : REGISTRATION_BLOCKER_LABELS[statusKey] || (item.hasOpenBatch ? "입학 배치 미완료" : "예정 등록");
    return `${name}(${subject ? `${subject}·` : ""}${reason})`;
  });
  const remaining = visible.length - 3;
  if (remaining > 0) parts.push(`외 ${remaining}건`);
  if (archivedCount > 0) parts.push(`숨김 과목 예정등록 ${archivedCount}건`);
  const needsAdminCleanup = archivedCount > 0 || blockers.some((item) => (
    item.workflowStatus === "not_registered" || item.workflowStatus === "inquiry_only"
  ));
  const summary = parts.join(", ");
  return needsAdminCleanup
    ? `등록 진행 중(예정 등록 또는 미완료 입학 배치)인 학생이 있어 종강할 수 없습니다. [차단: ${summary}] 등록관리에서 예정 수업을 해제하거나 숨김·미등록 잔존 건은 관리자 정리가 필요합니다.`
    : `등록 진행 중(예정 등록 또는 미완료 입학 배치)인 학생이 있어 종강할 수 없습니다. [차단: ${summary}] 등록관리에서 먼저 완료하거나 취소해 주세요.`;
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
