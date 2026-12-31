"use client";

import { timetableOperationalErrorMessage } from "../academic/timetable-operational-service";
import { parseTimetableOperationalConflictDetails, type TimetableOperationalConflictDetails } from "../academic/timetable-operational-conflict-details";
import { LessonSaveConflictDetails } from "./lesson-save-conflict-details";
import Link from "next/link";
import { scheduleOnlyDraft } from "./schedule-only-plan";
import { authoredLegacyLessonDraft, applyAuthoredLegacyLessonEdit, createLegacyPeriodEditor, patchAuthoredLegacyLesson, lessonPeriodDisplayId, lockedLegacyPeriodIds,
  setAuthoredLegacyLessonFields, setAuthoredLegacyMakeupDate, authoredLegacyMakeupSource, authoredLegacyLessonValidationError } from "./legacy-authored-lesson-plan";
import { projectMaterializedLessonOrdinals } from "@/lib/materialized-lesson-ordinals";
import { normalizedLessonDisplayOrdinals, resolveNormalizedMonthRange } from "./normalized-lesson-display";
import { expectedLinkedMakeupSession, expectedNormalizedBillingPeriod, findLinkedMakeupSession, findLinkedMakeupSessions, isStandaloneManualSessionRow, isValidLessonDate, latestLinkedMakeupSession, nextPendingNormalizedCreateState, normalizedBillingPeriodError, normalizedManualSessionDefaults, normalizedMutationErrorMessage } from "./normalized-lesson-mutations";
import { resolveLegacyPastStateCorrectionTarget, resolveLegacyPastStateCorrectionDraft,
  type LegacyPastStateCorrectionInput, type LegacyPastStateCorrectionTarget } from "./legacy-past-state-correction";
import { LegacyPastStateCorrectionDialog } from "./legacy-past-state-correction-dialog";
import { useIsMobile } from "@/hooks/use-mobile";
import { ConfirmationDialogContent } from "@/components/ui/form-dialog";
import { LessonDatePicker, LessonMonthPicker, todayInSeoul } from "./lesson-date-fields";
import { getLessonTimeRange, LessonTimeFields } from "./lesson-time-fields";
import { LegacyLessonScheduleFields } from "./legacy-lesson-schedule-fields";
import { legacyAddedMonthBounds, legacyLessonMonthRange, newLegacyLessonMonthError, prepareLegacyLessonMonth, suggestedLegacyLessonMonth } from "./legacy-lesson-month";
import { resolveLegacyLessonDetails, snapshotNewLegacyLessonDetails } from "./legacy-lesson-defaults";
import { projectLegacyEffectivePlan, resolveEffectiveSchedule } from "./legacy-effective-schedule.js";
import { useAuth } from "@/providers/auth-provider";
import { isNumberedPagePermissionError } from "@/lib/numbered-page-controller";
import { useCommittedSearch } from "@/hooks/use-committed-search";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { CSSProperties, KeyboardEvent } from "react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { AlertTriangle, ArrowLeft, ArrowUpRight, Trash2, X } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";

import { ScrollArea } from "@/components/ui/scroll-area";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { DataTablePagination } from "@/components/data-table/data-table-pagination";
import { normalizePage } from "@/lib/numbered-pagination";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { AcademicFilterToolbar } from "@/features/academic/filter-toolbar";
import { applyCalendarDateToggle, buildSchedulePlanForSave, computeAutoEndDate, normalizeSchedulePlan, isRequestMakeupSession } from "@/lib/class-schedule-planner";
import { useDraftNavigation } from "@/hooks/use-draft-navigation";
import { supabase } from "@/lib/supabase";
import { invalidatePublicClassesCacheAfterMutation } from "@/lib/public-classes-cache-invalidation.js";
import { cn } from "@/lib/utils";

import {
  buildClassSchedulePendingSessionSummary,
  buildNormalizedLessonSessionSaveInput,
  buildClassScheduleRouteModel,
  mergeNormalizedLessonSessions,
} from "./records.js";
import { createBoundedContinuousScheduleReader } from "@/features/academic/continuous-class-schedule-service";
import type { SaveClassLessonSessionInput } from "@/features/academic/continuous-class-schedule-contract";
import { probeContinuousScheduleRuntime, resetContinuousScheduleRuntimeProbe } from "@/features/academic/continuous-class-schedule-runtime-probe";
import { useContinuousClassSchedule } from "./use-continuous-class-schedule";
import { classScheduleYearMonths, countNormalizedLessons } from "./class-schedule-month-summary";
import { useClassScheduleMonthSummary } from "./use-class-schedule-month-summary";
import { createContinuousScheduleMutationAction } from "@/features/academic/continuous-class-schedule-service";

import { formatClassScheduleProgress, getClassScheduleProgressState } from "./class-schedule-presentation.js";
import { useOperationsWorkspaceData } from "./use-operations-workspace-data";
import {
  buildClassLessonDesignRow,
  createClassMutationLifecycle,
  refreshClassMutationIfCurrent,
  resolveRequestedClassRow,
  runClassMutationWithLifecycle,
} from "./operations-read-service.js";

function text(value: unknown) {
  return String(value || "").trim();
}

// Compare authored values, excluding read/save metadata that cannot be edited here.
function lessonDraftEqual(left: unknown, right: unknown) {
  const key = (value: unknown) => JSON.stringify(value, (name, entry) => {
    if (["generatedAt", "history", "expectedRevision", "revision"].includes(name)) return undefined;
    // Session entries repeat catalog labels and read-only actual progress.
    // Their authored content is the plan range; catalog edits are compared above.
    if (name === "textbookEntries" && Array.isArray(entry)) return entry.map((item) => ({ textbookId: item.textbookId, plan: item.plan }));
    return entry;
  });
  return key(left) === key(right);
}

async function invokeContinuousScheduleRpc(
  client: NonNullable<typeof supabase>,
  name: string,
  parameters: Record<string, unknown>,
) {
  switch (name) {
    case "save_class_schedule_defaults_v1":
      return await client.rpc("save_class_schedule_defaults_v1", parameters)
        .abortSignal(AbortSignal.timeout(8_000))
        .retry(false) as { data: unknown; error: unknown };
    case "preview_class_lesson_session_generation_v1":
      return await client.rpc("preview_class_lesson_session_generation_v1", parameters)
        .abortSignal(AbortSignal.timeout(8_000))
        .retry(false) as { data: unknown; error: unknown };
    case "generate_class_lesson_sessions_v1":
      return await client.rpc("generate_class_lesson_sessions_v1", parameters)
        .abortSignal(AbortSignal.timeout(8_000))
        .retry(false) as { data: unknown; error: unknown };
    case "save_class_lesson_session_v1":
      return await client.rpc("save_class_lesson_session_v1", parameters)
        .abortSignal(AbortSignal.timeout(8_000))
        .retry(false) as { data: unknown; error: unknown };
    case "save_class_lesson_content_v1":
      return await client.rpc("save_class_lesson_content_v1", parameters)
        .abortSignal(AbortSignal.timeout(8_000))
        .retry(false) as { data: unknown; error: unknown };
    case "save_class_billing_period_v1":
      return await client.rpc("save_class_billing_period_v1", parameters)
        .abortSignal(AbortSignal.timeout(8_000))
        .retry(false) as { data: unknown; error: unknown };
    case "create_class_lesson_session_v1":
      return await client.rpc("create_class_lesson_session_v1", parameters)
        .abortSignal(AbortSignal.timeout(8_000))
        .retry(false) as { data: unknown; error: unknown };
    case "save_class_lesson_makeup_pair_v1":
      return await client.rpc("save_class_lesson_makeup_pair_v1", parameters)
        .abortSignal(AbortSignal.timeout(8_000))
        .retry(false) as { data: unknown; error: unknown };
    default:
      throw new Error("Unsupported continuous schedule RPC.");
  }
}

const hasClassScheduleListSummaryChange = (
  currentDetail: Record<string, unknown> | null,
  nextDetail: Record<string, unknown> | null,
) => {
  const currentClass = (currentDetail?.classItem || currentDetail || {}) as Record<string, unknown>;
  const nextClass = (nextDetail?.classItem || nextDetail || {}) as Record<string, unknown>;
  return ["name", "title", "subject", "grade", "teacher", "teacherName", "classroom", "classroomName", "status", "scheduleLabel", "syncGroupId"]
    .some((key) => text(currentClass[key]) !== text(nextClass[key]));
};

function getLessonMonthRange(monthKey: string) {
  if (!/^\d{4}-\d{2}$/.test(monthKey)) return null;
  const [year, month] = monthKey.split("-").map(Number);
  const end = new Date(Date.UTC(year, month, 0));
  return { dateFrom: `${monthKey}-01`, dateTo: `${monthKey}-${String(end.getUTCDate()).padStart(2, "0")}` };
}

function normalizeAdminReturnPath(value: unknown) {
  const path = text(value);
  if (!path || path.startsWith("//") || path.includes("://")) return "";
  return path.startsWith("/admin/") ? path : "";
}

function getLessonDesignReturnLabel(requestedLessonReturnPath: string) {
  if (requestedLessonReturnPath.includes("/admin/classes")) return "수업 상세";
  if (requestedLessonReturnPath.includes("/admin/class-schedule")) return "수업일정";
  return "수업계획";
}

function getLessonDesignReturnActionLabel(returnLabel: string) {
  return returnLabel === "수업 상세"
    ? `${returnLabel}로 돌아가기`
    : `${returnLabel}으로 돌아가기`;
}

function getTextbookTitle(book: Record<string, unknown> | null | undefined) {
  return text(book?.title || book?.name || book?.textbook_title || book?.textbookTitle);
}

function getTextbookPublisher(book: Record<string, unknown> | null | undefined) {
  return text(book?.publisher || book?.publisher_name || book?.publisherName);
}

function getTextbookCategory(book: Record<string, unknown> | null | undefined) {
  return text(book?.category || book?.area || book?.unit);
}

function getTextbookSubject(book: Record<string, unknown> | null | undefined) {
  return text(book?.subject);
}

function getLessonSessionSortTime(session: Record<string, unknown>) {
  const dateValue = text(session.date || session.session_date || session.dateValue);
  const time = Date.parse(`${dateValue}T00:00:00`);
  return Number.isFinite(time) ? time : Number.MAX_SAFE_INTEGER;
}

function sortLessonSessionRecords(left: Record<string, unknown>, right: Record<string, unknown>) {
  const dateGap = getLessonSessionSortTime(left) - getLessonSessionSortTime(right);
  if (dateGap !== 0) {
    return dateGap;
  }

  return (
    Number(left.sessionNumber || left.session_number || 0) -
    Number(right.sessionNumber || right.session_number || 0)
  );
}

function findMatchingLessonSessionRecord(
  sessions: Record<string, unknown>[] = [],
  {
    sessionId,
    sessionNumber,
    sessionDate,
  }: {
    sessionId: string;
    sessionNumber: number;
    sessionDate: string;
  },
) {
  if (sessionId) {
    return (
      sessions.find((session) => text(session?.id || session?.session_id) === sessionId) ||
      null
    );
  }

  const hasSessionNumber = Number.isFinite(sessionNumber) && sessionNumber > 0;
  if (!hasSessionNumber) {
    return null;
  }

  if (sessionDate) {
    const dateMatchedSession = sessions.find((session) => {
      const candidateNumber = Number(session?.sessionNumber || session?.session_number || 0);
      const candidateDate = text(session?.date || session?.session_date);
      return candidateNumber === sessionNumber && candidateDate === sessionDate;
    });
    if (dateMatchedSession) {
      return dateMatchedSession;
    }
  }

  return (
    sessions.find((session) => Number(session?.sessionNumber || session?.session_number || 0) === sessionNumber) ||
    null
  );
}

function formatUpdatedDate(value: string) {
  if (!value) {
    return "업데이트 없음";
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return `${date.getFullYear()}.${String(date.getMonth() + 1).padStart(2, "0")}.${String(date.getDate()).padStart(2, "0")}`;
}

function buildPublicClassHref(selectedRow: Record<string, unknown> | null) {
  const title = text(selectedRow?.title);
  if (!title) {
    return "https://tipsedu.co.kr/classes";
  }

  const params = new URLSearchParams();
  params.set("q", title);
  return `https://tipsedu.co.kr/classes?${params.toString()}`;
}

function buildLessonDesignPageHref(
  selectedRow: Record<string, unknown> | null,
  sessionId: string = "",
  sectionId: string = "",
  returnTo = "",
) {
  const classId = text(selectedRow?.id);
  if (!classId) {
    return "/admin/curriculum/lesson-design";
  }

  const params = buildLessonDesignSearchParams({ classId, sessionId, sectionId });
  const normalizedReturnTo = normalizeAdminReturnPath(returnTo);
  if (normalizedReturnTo) {
    params.set("returnTo", normalizedReturnTo);
  }
  return `/admin/curriculum/lesson-design?${params.toString()}`;
}

function buildCurriculumWorkspaceHref(currentParams?: URLSearchParams) {
  const params = clearLessonDesignSearchParams(currentParams || new URLSearchParams());
  const query = params.toString();
  return query ? `/admin/curriculum?${query}` : "/admin/curriculum";
}

function buildClassScheduleWorkspaceHref(currentParams?: URLSearchParams) {
  const params = clearLessonDesignSearchParams(currentParams || new URLSearchParams());
  const query = params.toString();
  return query ? `/admin/class-schedule?${query}` : "/admin/class-schedule";
}

function buildLessonDesignSearchParams({
  currentParams,
  classId,
  sessionId = "",
  sectionId = "",
  monthKeys = [],
  periodId = "all",
  scheduleState = "all",
  status = "all",
}: {
  currentParams?: URLSearchParams;
  classId: string;
  sessionId?: string;
  sectionId?: string;
  monthKeys?: string[];
  periodId?: string;
  scheduleState?: string;
  status?: string;
}) {
  const params = new URLSearchParams(currentParams?.toString() || "");
  params.set("lessonDesign", "1");
  params.set("classId", text(classId));

  const resolvedSessionId = text(sessionId);
  if (resolvedSessionId) {
    params.set("sessionId", resolvedSessionId);
  } else {
    params.delete("sessionId");
  }

  const resolvedSectionId = resolveLessonDesignSectionId(sectionId);
  if (resolvedSectionId) {
    params.set("section", resolvedSectionId);
  } else {
    params.delete("section");
  }

  const resolvedMonthKeys = [...new Set(monthKeys.map((value) => text(value)).filter(Boolean))];
  if (resolvedMonthKeys.length > 0) {
    params.set("lessonMonths", resolvedMonthKeys.join(","));
  } else {
    params.delete("lessonMonths");
  }

  const resolvedPeriodId = text(periodId);
  if (resolvedPeriodId && resolvedPeriodId !== "all") {
    params.set("lessonPeriod", resolvedPeriodId);
  } else {
    params.delete("lessonPeriod");
  }

  const resolvedScheduleState = text(scheduleState);
  if (resolvedScheduleState && resolvedScheduleState !== "all") {
    params.set("lessonScheduleState", resolvedScheduleState);
  } else {
    params.delete("lessonScheduleState");
  }

  const resolvedStatus = text(status);
  if (resolvedStatus && resolvedStatus !== "all") {
    params.set("lessonStatus", resolvedStatus);
  } else {
    params.delete("lessonStatus");
  }

  return params;
}

function clearLessonDesignSearchParams(currentParams: URLSearchParams) {
  const params = new URLSearchParams(currentParams.toString());
  params.delete("lessonDesign");
  params.delete("classId");
  params.delete("sessionId");
  params.delete("section");
  params.delete("returnTo");
  params.delete("lessonMonths");
  params.delete("lessonPeriod");
  params.delete("lessonScheduleState");
  params.delete("lessonStatus");
  return params;
}

function getProgressTone(progressStatus: string) {
  if (progressStatus === "done") {
    return "default" as const;
  }
  if (progressStatus === "partial") {
    return "secondary" as const;
  }
  return "outline" as const;
}

function getProgressLabel(progressStatus: string) {
  if (progressStatus === "done") {
    return "완료";
  }
  if (progressStatus === "partial") {
    return "진행 중";
  }
  return "대기";
}

function getActualEntryLabel(progressStatus: string) {
  if (progressStatus === "done") {
    return "실진도 완료";
  }
  if (progressStatus === "partial") {
    return "실진도 반영";
  }
  return "실진도 대기";
}

function buildTextbookEntrySummary(
  textbookEntries: Record<string, unknown>[] = [],
  textbookMap: Map<string, string>,
) {
  return textbookEntries.map((entry, index) => {
    const textbookId = text(entry.textbookId || entry.textbook_id || entry.id);
    const textbookTitle =
      text(entry.textbookTitle || entry.textbook_title) ||
      textbookMap.get(textbookId) ||
      textbookId ||
      `교재 ${index + 1}`;
    const plan = ((entry.plan || {}) as Record<string, unknown>);
    const actual = ((entry.actual || {}) as Record<string, unknown>);
    const area = text(entry.area || entry.category);
    const subSubject = text(entry.subSubject || entry.sub_subject);
    const alias = text(entry.alias);
    const actualStatus = text(actual.status);
    const planLabel = text(plan.label) || "계획 범위 미지정";
    const actualLabel = text(actual.label) || "실진도 기록 없음";
    const actualUpdatedAt = formatUpdatedDate(text(actual.updatedAt || actual.updated_at));

    return {
      id: text(entry.id) || `${textbookId || "textbook"}-${index}`,
      textbookId,
      textbookTitle,
      alias,
      area,
      subSubject,
      planStart: text(plan.start),
      planEnd: text(plan.end),
      planLabel,
      planMemo: text(plan.memo) || "계획 메모 없음",
      scopeLabel: [area, subSubject].filter(Boolean).join(" · "),
      actualLabel,
      actualStatus,
      actualStatusLabel: getActualEntryLabel(actualStatus),
      actualStatusTone: getProgressTone(actualStatus),
      actualUpdatedAt,
      publicNote: text(actual.publicNote || actual.public_note) || "공개 메모 없음",
      teacherNote: text(actual.teacherNote || actual.teacher_note) || "교사 메모 없음",
      hasPlanContent: Boolean(text(plan.start) || text(plan.end) || text(plan.label) || text(plan.memo)),
      hasActualContent: Boolean(
        text(actual.start) ||
          text(actual.end) ||
          text(actual.label) ||
          text(actual.publicNote || actual.public_note) ||
          text(actual.teacherNote || actual.teacher_note) ||
          (actualStatus && actualStatus !== "pending"),
      ),
    };
  });
}

const DAY_LABELS = ["일", "월", "화", "수", "목", "금", "토"];

function buildLessonDesignSaveReadiness({
  plannerClassName,
  plannerSubject,
  dayLabels,
  periodRange,
  billingPeriods,
  sessionCount,
}: {
  plannerClassName: string;
  plannerSubject: string;
  dayLabels: string;
  periodRange: string;
  billingPeriods: Array<{
    id: string;
    label: string;
    startDate: string;
    endDate: string;
    rangeLabel: string;
    sessionCount: number;
  }>;
  sessionCount: number;
}) {
  const blockers: string[] = [];
  const warnings: string[] = [];
  const invalidPeriods = billingPeriods.filter((period) => {
    const startDate = parseScheduleDateValue(period.startDate);
    const endDate = parseScheduleDateValue(period.endDate);
    return !startDate || !endDate || startDate.getTime() > endDate.getTime();
  });
  const overlappingPeriods = billingPeriods.filter((period, index) => {
    const startDate = parseScheduleDateValue(period.startDate);
    const endDate = parseScheduleDateValue(period.endDate);
    if (!startDate || !endDate) {
      return false;
    }

    return billingPeriods.some((candidate, candidateIndex) => {
      if (index === candidateIndex) {
        return false;
      }
      const candidateStart = parseScheduleDateValue(candidate.startDate);
      const candidateEnd = parseScheduleDateValue(candidate.endDate);
      if (!candidateStart || !candidateEnd) {
        return false;
      }
      return startDate.getTime() <= candidateEnd.getTime() && endDate.getTime() >= candidateStart.getTime();
    });
  });
  if (plannerClassName === "수업명 미정") {
    blockers.push("공식 수업명이 아직 정리되지 않았습니다.");
  }
  if (plannerSubject === "과목 미정") {
    blockers.push("과목 기준이 아직 정리되지 않았습니다.");
  }
  if (dayLabels === "운영 요일 미정") {
    blockers.push("운영 요일이 아직 정리되지 않았습니다.");
  }
  if (periodRange === "운영 기간 미정" || billingPeriods.length === 0) {
    blockers.push("생성 구간이 아직 준비되지 않았습니다.");
  }
  if (invalidPeriods.length > 0) {
    blockers.push(`시작일 또는 종료일 점검이 필요한 생성 구간 ${invalidPeriods.length}건`);
  }
  if (overlappingPeriods.length > 0) {
    blockers.push(`서로 겹치는 생성 구간 ${overlappingPeriods.length}건`);
  }
  if (sessionCount === 0) {
    blockers.push("생성된 회차가 아직 없습니다.");
  }

  const ready = blockers.length === 0;

  return {
    ready,
    blockers,
    warnings,
    blockerCount: blockers.length,
    warningCount: warnings.length,
    statusLabel: ready ? "저장 준비 완료" : "저장 전 확인 필요",
    statusTone: ready ? ("default" as const) : ("secondary" as const),
    summaryLabel: ready
      ? "생성 구간·회차 구성이 저장 가능한 상태로 집계되었습니다."
      : blockers[0] || "저장 기준 점검이 필요합니다.",
    detailLabel:
      blockers.length > 0
        ? blockers.join(" · ")
        : warnings.length > 0
          ? warnings.join(" · ")
          : "추가 경고 없이 현재 구조를 검토할 수 있습니다.",
  };
}

const LESSON_DESIGN_SECTION_IDS = {
  textbooks: "lesson-design-textbooks",
  periods: "lesson-design-periods",
  calendar: "lesson-design-calendar",
  board: "lesson-design-board",
} as const;
const LESSON_DESIGN_SELECTED_SESSION_EDITOR_ID = "lesson-design-selected-session-editor";
const LESSON_DESIGN_PERIOD_DETAIL_ID_PREFIX = "lesson-design-period-detail-";
const CLASS_SCHEDULE_SCROLL_STORAGE_PREFIX = "tips:class-schedule-database-scroll:";

const LESSON_DESIGN_SECTION_VALUES = new Set<string>(Object.values(LESSON_DESIGN_SECTION_IDS));
const LESSON_DESIGN_SCHEDULE_STATE_VALUES = new Set([
  "all",
  "active",
  "force_active",
  "exception",
  "makeup",
  "tbd",
]);

function resolveLessonDesignSectionId(sectionId: string) {
  const resolvedSectionId = text(sectionId);
  if (resolvedSectionId === LESSON_DESIGN_SECTION_IDS.textbooks || resolvedSectionId === LESSON_DESIGN_SECTION_IDS.board) return LESSON_DESIGN_SECTION_IDS.periods;
  return LESSON_DESIGN_SECTION_VALUES.has(resolvedSectionId) ? resolvedSectionId : "";
}

function resolveLessonDesignScheduleState(value: string) {
  const resolvedValue = text(value) || "all";
  return LESSON_DESIGN_SCHEDULE_STATE_VALUES.has(resolvedValue) ? resolvedValue : "all";
}

function getClassScheduleScrollStorageKey(returnPath: string) {
  return `${CLASS_SCHEDULE_SCROLL_STORAGE_PREFIX}${returnPath || "/admin/class-schedule"}`;
}

function parseStoredClassScheduleScroll(value: string | null) {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as { pageY?: unknown; listY?: unknown };
    return {
      pageY: Number(parsed.pageY || 0),
      listY: Number(parsed.listY || 0),
    };
  } catch {
    return null;
  }
}

function classScheduleNavigationKey(query: string) {
  const params = new URLSearchParams(query);
  params.delete("term");
  params.delete("period");
  params.delete("syncGroup");
  return params.toString();
}

function applyClassScheduleQueryState(
  params: URLSearchParams,
  state: {
    search: string;
    subject: string;
    grade: string;
    teacher: string;
    page: number;
  },
) {
  const values = [
    ["q", state.search.trim(), ""],
    ["subject", state.subject, ""],
    ["grade", state.grade, ""],
    ["teacher", state.teacher, ""],
    ["page", String(state.page), "1"],
  ] as const;

  for (const [key, value, defaultValue] of values) {
    if (value && value !== defaultValue) {
      params.set(key, value);
    } else {
      params.delete(key);
    }
  }

  params.delete("term");
  params.delete("period");
  params.delete("syncGroup");

  params.delete("lessonDesign");
  params.delete("classId");
  params.delete("tab");
  params.delete("section");
  params.delete("sessionId");
  params.delete("returnTo");
  params.delete("lessonMonths");
  params.delete("lessonPeriod");
  params.delete("lessonScheduleState");
  params.delete("lessonStatus");
}

function buildClassScheduleListHref(
  pathname: string,
  currentQuery: string,
  state: Parameters<typeof applyClassScheduleQueryState>[1],
) {
  const params = new URLSearchParams(currentQuery);
  applyClassScheduleQueryState(params, state);
  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}

function buildOfficialClassScheduleDetailHref(
  row: Record<string, unknown> | null,
  returnTo = "",
) {
  const classId = text(row?.id);
  if (!classId) {
    return "/admin/classes";
  }

  const params = new URLSearchParams();
  params.set("classId", classId);
  params.set("tab", "basic");

  const normalizedReturnTo = normalizeAdminReturnPath(returnTo);
  if (normalizedReturnTo) {
    params.set("returnTo", normalizedReturnTo);
  }

  return `/admin/classes?${params.toString()}`;
}

function buildLessonMonthKey(value: string) {
  const raw = text(value);
  const match = raw.match(/^(\d{4})-(\d{2})-\d{2}$/);
  return match ? `${match[1]}-${match[2]}` : "";
}

function formatLessonMonthLabel(value: string) {
  const raw = text(value);
  const match = raw.match(/^(\d{4})-(\d{2})$/);
  if (!match) {
    return raw || "생성 월 미정";
  }

  return `${match[1]}.${match[2]}`;
}

function getAllLessonMonthKeys(months: Array<{ key: string }>) {
  return months.map((month) => text(month.key)).filter(Boolean);
}

function getDefaultLessonMonthKeys(months: Array<{ key: string }>) {
  return getAllLessonMonthKeys(months);
}

function normalizeSelectedLessonMonthKeys(
  selectedMonthKeys: string[] = [],
  months: Array<{ key: string }> = [],
  options: { fallbackToDefault?: boolean } = {},
) {
  const availableValues = new Set(months.map((month) => text(month.key)).filter(Boolean));
  const nextSelected = [...new Set(selectedMonthKeys.map((value) => text(value)).filter(Boolean))].filter(
    (value) => availableValues.has(value),
  );

  if (nextSelected.length > 0) {
    return nextSelected;
  }

  if (options.fallbackToDefault === false) {
    return [] as string[];
  }

  return getDefaultLessonMonthKeys(months);
}

function areSameLessonMonthSelection(leftValues: string[] = [], rightValues: string[] = []) {
  const left = [...new Set(leftValues.map((value) => text(value)).filter(Boolean))].sort();
  const right = [...new Set(rightValues.map((value) => text(value)).filter(Boolean))].sort();

  if (left.length !== right.length) {
    return false;
  }

  return left.every((value, index) => value === right[index]);
}

function formatScheduleDateLabel(value: string) {
  const raw = text(value);
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    return raw || "날짜 미정";
  }

  return `${match[1]}.${match[2]}.${match[3]}`;
}

function formatScheduleRange(startValue: string, endValue: string) {
  const start = formatScheduleDateLabel(startValue);
  const end = formatScheduleDateLabel(endValue);

  if (!text(startValue) || !text(endValue) || start === end) {
    return start;
  }

  return `${start} ~ ${end}`;
}

function parseScheduleDateValue(value: string) {
  const raw = text(value);
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    return null;
  }

  const parsed = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function isDateWithinRange(value: string, startValue: string, endValue: string) {
  const date = parseScheduleDateValue(value);
  const start = parseScheduleDateValue(startValue);
  const end = parseScheduleDateValue(endValue || startValue);
  if (!date || !start || !end) {
    return false;
  }

  return date.getTime() >= start.getTime() && date.getTime() <= end.getTime();
}

function getScheduleStateLabel(scheduleState: string) {
  if (scheduleState === "skipped") {
    return "해제";
  }
  if (scheduleState === "makeup") {
    return "보강";
  }
  if (scheduleState === "exception") {
    return "휴강";
  }
  if (scheduleState === "tbd") {
    return "미정";
  }
  return "정상";
}

function getScheduleStateTone(scheduleState: string) {
  if (scheduleState === "exception") {
    return "destructive" as const;
  }
  if (scheduleState === "tbd") {
    return "secondary" as const;
  }
  if (scheduleState === "makeup") {
    return "default" as const;
  }
  return "outline" as const;
}

function getNextRegularScheduleState(scheduleState: string, hasSubstitution = false) {
  if (scheduleState === "exception") {
    if (hasSubstitution) {
      return "active" as const;
    }
    return "makeup" as const;
  }
  if (scheduleState === "makeup") {
    return "tbd" as const;
  }
  if (scheduleState === "tbd") {
    return "skipped" as const;
  }
  if (scheduleState === "skipped") {
    return "active" as const;
  }
  return "exception" as const;
}

function getScheduleStateSurface(scheduleState: string) {
  if (scheduleState === "exception") {
    return {
      className: "border-destructive/30 bg-destructive/10 text-foreground hover:bg-destructive/15",
      mutedClassName: "text-muted-foreground",
    };
  }
  if (scheduleState === "makeup") {
    return {
      className: "border-primary/30 bg-primary/10 text-foreground hover:bg-primary/15",
      mutedClassName: "text-muted-foreground",
    };
  }
  if (scheduleState === "tbd") {
    return {
      className: "border-amber-500/30 bg-amber-500/10 text-foreground hover:bg-amber-500/15",
      mutedClassName: "text-muted-foreground",
    };
  }
  return {
    className: "border-border bg-muted/30 text-foreground hover:bg-accent",
    mutedClassName: "text-muted-foreground",
  };
}

function getLessonCalendarSessionSurfaceStyle(scheduleState: string, accentColor: string): CSSProperties | undefined {
  const state = text(scheduleState);
  const color = text(accentColor) || "#216e4e";

  if (state && state !== "active") {
    return undefined;
  }

  return {
    backgroundColor: `color-mix(in srgb, ${color} 10%, var(--background))`,
    borderColor: `color-mix(in srgb, ${color} 30%, var(--border))`,
  };
}

function resolveLessonSessionDraftDate(
  session: {
    scheduleState?: string;
    originalDate?: string;
    original_date?: string;
    dateValue?: string;
  } | null,
) {
  if (!session) {
    return "";
  }

  if (text(session.scheduleState) === "makeup") {
    return text(session.originalDate || session.original_date || session.dateValue);
  }

  return text(session.dateValue);
}

function getLessonSessionDraftState(
  session: {
    scheduleState?: string;
  } | null,
  currentState: Record<string, unknown> | null,
) {
  if (text(session?.scheduleState) === "makeup") {
    return "makeup";
  }

  const currentValue = text(currentState?.state);
  if (currentValue) {
    return currentValue;
  }

  return text(session?.scheduleState) || "active";
}

function getLessonSessionDraftMakeupDate(
  session: {
    makeupDate?: string;
    makeup_date?: string;
  } | null,
  currentState: Record<string, unknown> | null,
) {
  return text(currentState?.makeupDate) || text(session?.makeupDate || session?.makeup_date);
}

function buildLessonScheduleConnectionLabel({
  scheduleState,
  makeupDate,
  originalDate,
  fallback,
}: {
  scheduleState?: string;
  makeupDate?: string;
  originalDate?: string;
  fallback?: string;
}) {
  const state = text(scheduleState);
  const makeup = text(makeupDate);
  const original = text(originalDate);

  if (state === "exception") {
    return makeup ? `휴강 후 ${formatScheduleDateLabel(makeup)} 보강` : "보강일 미지정";
  }

  if (state === "makeup") {
    return original ? `${formatScheduleDateLabel(original)} 휴강의 보강` : "휴강일 미지정";
  }

  if (state === "tbd") {
    return text(fallback) || "일정 조정 확인";
  }

  return text(fallback);
}

function buildLessonScheduleContext(session: Record<string, unknown> | null, fallbackSession?: Record<string, unknown> | null) {
  const resolvedSession = session || fallbackSession || null;
  const memo = String(session?.memo ?? session?.session_memo ?? fallbackSession?.memo ?? fallbackSession?.session_memo ?? "");
  const makeupDate = text(
    session?.makeupDate ||
      session?.makeup_date ||
      fallbackSession?.makeupDate ||
      fallbackSession?.makeup_date,
  );
  const originalDate = text(
    session?.originalDate ||
      session?.original_date ||
      fallbackSession?.originalDate ||
      fallbackSession?.original_date,
  );
  const scheduleState = text(
    session?.scheduleState ||
      session?.schedule_state ||
      fallbackSession?.scheduleState ||
      fallbackSession?.schedule_state ||
      "active",
  );

  const scheduleAdjustmentLabel =
    scheduleState === "exception" && makeupDate
      ? `보강 ${formatScheduleDateLabel(makeupDate)}`
      : scheduleState === "makeup" && originalDate
        ? `${formatScheduleDateLabel(originalDate)} 휴강 보강`
        : scheduleState === "tbd"
          ? memo || "일정 조정 확인"
          : "";

  const scheduleContextLines = [memo, scheduleAdjustmentLabel].filter(Boolean);
  const scheduleConnectionLabel = buildLessonScheduleConnectionLabel({
    scheduleState,
    makeupDate,
    originalDate,
    fallback: scheduleAdjustmentLabel,
  });

  return {
    memo,
    makeupDate,
    originalDate,
    scheduleAdjustmentLabel,
    scheduleContextLabel: scheduleContextLines[0] || "등록된 일정 메모가 없습니다.",
    scheduleContextMeta: scheduleConnectionLabel || scheduleContextLines[1] || "일정 변동 없음",
    scheduleConnectionLabel,
    hasScheduleContext: scheduleContextLines.length > 0,
    scheduleStateLabel: getScheduleStateLabel(scheduleState),
    scheduleState,
    sessionId: text(resolvedSession?.id || resolvedSession?.session_id),
  };
}

function buildLessonPeriodDiagnostics(
  periods: Array<{
    id: string;
    label: string;
    startDate: string;
    endDate: string;
    rangeLabel: string;
    sessionCount: number;
  }>,
) {
  const diagnostics = periods.map((period) => {
    const startDate = parseScheduleDateValue(period.startDate);
    const endDate = parseScheduleDateValue(period.endDate);
    const hasInvalidDateRange = !startDate || !endDate || startDate.getTime() > endDate.getTime();
    const overlaps = hasInvalidDateRange
      ? []
      : periods.filter((candidate) => {
          if (candidate.id === period.id) {
            return false;
          }

          const candidateStart = parseScheduleDateValue(candidate.startDate);
          const candidateEnd = parseScheduleDateValue(candidate.endDate);
          if (!candidateStart || !candidateEnd || candidateStart.getTime() > candidateEnd.getTime()) {
            return false;
          }

          return startDate.getTime() <= candidateEnd.getTime() && endDate.getTime() >= candidateStart.getTime();
        });

    const statusLabel = hasInvalidDateRange
      ? "날짜 점검 필요"
      : overlaps.length > 0
        ? "겹침 점검"
        : "정상 구간";
    const statusTone: "destructive" | "secondary" | "outline" = hasInvalidDateRange
      ? "destructive"
      : overlaps.length > 0
        ? "secondary"
        : "outline";
    const inspectionLabel = hasInvalidDateRange
      ? "시작일 또는 종료일을 다시 확인해야 합니다."
      : overlaps.length > 0
        ? `${overlaps.map((candidate) => candidate.label).join(", ")} 구간과 일정 범위가 겹칩니다.`
        : "현재 생성 구간 기준으로 바로 회차 검토를 이어갈 수 있습니다.";

    return {
      ...period,
      hasInvalidDateRange,
      overlaps,
      overlapsCount: overlaps.length,
      statusLabel,
      statusTone,
      inspectionLabel,
    };
  });

  return {
    periods: diagnostics,
    invalidCount: diagnostics.filter((period) => period.hasInvalidDateRange).length,
    overlapCount: diagnostics.filter((period) => period.overlapsCount > 0).length,
    attentionCount: diagnostics.filter(
      (period) => period.hasInvalidDateRange || period.overlapsCount > 0,
    ).length,
  };
}

function getLessonSessionIdentity(session: Record<string, unknown> | null | undefined) {
  const explicitId = text(session?.id || session?.session_id);
  if (explicitId) {
    return `id:${explicitId}`;
  }

  return [
    "session",
    text(session?.dateValue || session?.date || session?.session_date),
    text(session?.sessionNumber || session?.session_number),
    text(session?.billingId || session?.billing_id || session?.periodId || session?.period_id),
    text(session?.scheduleState || session?.schedule_state || session?.state || "active"),
  ].join(":");
}

function uniqueLessonSessionsByIdentity<T extends Record<string, unknown>>(sessions: T[] = []) {
  const seen = new Set<string>();

  return sessions.filter((session) => {
    const key = getLessonSessionIdentity(session);
    if (!key || seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

function buildLessonDesignSessionSummary<
  T extends {
    monthKey?: string;
    progressLabel?: string;
    periodId?: string;
    dateValue?: string;
  },
>(
  sessions: T[] = [],
  periodSummaries: Array<{
    id: string;
    label: string;
    color: string;
    startDate: string;
    endDate: string;
    rangeLabel: string;
    sessionCount: number;
  }> = [],
) {
  const monthSummaryMap = new Map<string, { key: string; label: string; sessionCount: number; pendingCount: number }>();
  // Only missing totals use the date fallback. Keep every range for a repeated legacy ID.
  const periodSessionCounts = new Map(periodSummaries.filter((period) => !period.sessionCount).map((period) => [period.id, 0]));
  const periodsToCount = periodSummaries.filter((period) => periodSessionCounts.has(period.id));
  const undatedSessions: T[] = [];
  let completedSessionCount = 0;
  let updatedSessionCount = 0;

  for (const session of sessions) {
    const monthKey = text(session.monthKey);
    const progressLabel = text(session.progressLabel);

    if (progressLabel === "완료") {
      completedSessionCount += 1;
    }
    if (progressLabel !== "대기") {
      updatedSessionCount += 1;
    }

    if (monthKey) {
      const monthSummary = monthSummaryMap.get(monthKey) || {
        key: monthKey,
        label: formatLessonMonthLabel(monthKey),
        sessionCount: 0,
        pendingCount: 0,
      };
      monthSummary.sessionCount += 1;
      if (progressLabel === "대기") {
        monthSummary.pendingCount += 1;
      }
      monthSummaryMap.set(monthKey, monthSummary);
    } else {
      undatedSessions.push(session);
    }

    for (const period of periodsToCount) {
      if (
        session.periodId === period.id ||
        isDateWithinRange(text(session.dateValue), period.startDate, period.endDate)
      ) {
        periodSessionCounts.set(period.id, (periodSessionCounts.get(period.id) || 0) + 1);
      }
    }
  }

  return {
    periodSummariesWithSessionCounts: periodSummaries.map((period) => ({
      ...period,
      sessionCount: period.sessionCount || periodSessionCounts.get(period.id) || 0,
    })),
    monthSummaries: [...monthSummaryMap.values()].sort((left, right) => left.key.localeCompare(right.key)),
    undatedSessions,
    completedSessionCount,
    updatedSessionCount,
    pendingSessionCount: Math.max(sessions.length - updatedSessionCount, 0),
  };
}

function buildLessonDesignSnapshot(
  selectedRow: Record<string, unknown> | null,
  textbooks: Record<string, unknown>[] = [],
  planOverride: Record<string, unknown> | null = null,
) {
  if (!selectedRow) {
    return null;
  }

  const raw = (selectedRow.raw || null) as Record<string, unknown> | null;
  const classItem = (raw?.classItem || null) as Record<string, unknown> | null;
  const plan = (planOverride || classItem?.schedulePlan || classItem?.schedule_plan || null) as Record<string, unknown> | null;
  const actualSessions = Array.isArray(raw?.sessions)
    ? [...(raw.sessions as Record<string, unknown>[])].filter(row => row !== null && typeof row === "object" && !Array.isArray(row))
        .sort(sortLessonSessionRecords)
    : [];
  const rawSessions =
    planOverride && Array.isArray(plan?.sessions)
      ? [...(plan.sessions as Record<string, unknown>[])].filter(row => row !== null && typeof row === "object" && !Array.isArray(row))
          .sort(sortLessonSessionRecords)
      : actualSessions;
  const planSessions = Array.isArray(plan?.sessions)
    ? (plan.sessions as Record<string, unknown>[]).filter(row => row !== null && typeof row === "object" && !Array.isArray(row))
    : Array.isArray(plan?.session_list)
      ? (plan.session_list as Record<string, unknown>[])
      : [];
  const billingPeriods = Array.isArray(plan?.billingPeriods)
    ? (plan.billingPeriods as Record<string, unknown>[])
    : Array.isArray(plan?.billing_periods)
      ? (plan.billing_periods as Record<string, unknown>[])
      : [];
  const selectedDays = Array.isArray(plan?.selectedDays)
    ? (plan.selectedDays as Array<string | number>)
    : Array.isArray(plan?.selected_days)
      ? (plan.selected_days as Array<string | number>)
      : [];

  const textbookById = new Map(textbooks.map((book) => [text(book?.id), book]));
  const textbookMap = new Map(
    textbooks.map((book) => [text(book?.id), getTextbookTitle(book)]),
  );
  const rawTextbookIds = classItem?.textbook_ids || classItem?.textbookIds;
  const planTextbooks = Array.isArray(plan?.textbooks)
    ? (plan.textbooks as Record<string, unknown>[])
    : [];
  const textbookCatalogSource: Record<string, unknown>[] =
    planTextbooks.length > 0
      ? planTextbooks
      : Array.isArray(rawTextbookIds)
        ? rawTextbookIds.map((value, index) => ({
            textbookId: text(value),
            order: index,
            role: index === 0 ? "main" : "supplement",
          } as Record<string, unknown>))
        : [];
  const textbookCatalog = textbookCatalogSource
    .flatMap((entry, index) => {
      const textbookId = text(entry.textbookId || entry.textbook_id || entry.id);
      if (!textbookId) {
        return [];
      }
      const book = textbookById.get(textbookId) as Record<string, unknown> | undefined;
      const title = text(entry.alias) || getTextbookTitle(book) || textbookId || "교재 정보 없음";
      const publisher = getTextbookPublisher(book);
      const area = text(entry.area || entry.category) || getTextbookCategory(book);
      const subSubject = text(entry.subSubject || entry.sub_subject);
      const startSessionId = text(entry.startSessionId || entry.start_session_id);
      const endSessionId = text(entry.endSessionId || entry.end_session_id);
      return [{
        textbookId,
        title,
        sourceTitle: getTextbookTitle(book) || title,
        publisher,
        subject: getTextbookSubject(book),
        category: getTextbookCategory(book),
        area,
        subSubject,
        role: text(entry.role) || (index === 0 ? "main" : "supplement"),
        order: Number(entry.order ?? index) || index,
        scopeLabel: [area, subSubject].filter(Boolean).join(" · "),
        startSessionId,
        endSessionId,
      }];
    })
    .sort((left, right) => Number(left?.order || 0) - Number(right?.order || 0));
  const textbookTitles = textbookCatalog.map((book) => text(book?.title)).filter(Boolean);

  const periodSummaries = billingPeriods.map((period, index) => ({
    id: lessonPeriodDisplayId(period, index),
    label: text(period.label || period.period_label) || `${index + 1}구간`,
    color: text(period.color || period.period_color) || "#216e4e",
    startDate: text(period.startDate || period.start_date),
    endDate: text(period.endDate || period.end_date),
    rangeLabel: formatScheduleRange(text(period.startDate || period.start_date), text(period.endDate || period.end_date)),
    sessionCount: Number(period.sessionCount || period.session_count || period.totalSessions || period.total_sessions || 0),
  }));
  const mappedSessions = rawSessions.map((session) => {
    const sessionNumber = Number(session.sessionNumber || session.session_number || 0);
    const sessionId = text(session.id || session.session_id);
    const sessionDate = text(session.date || session.session_date);
    const matchedActualSession = findMatchingLessonSessionRecord(actualSessions, {
      sessionId,
      sessionNumber,
      sessionDate,
    });
    const sessionSource = (matchedActualSession || session) as Record<string, unknown>;
    const monthKey = buildLessonMonthKey(sessionDate);
    const matchedPlanSession = findMatchingLessonSessionRecord(planSessions, {
      sessionId,
      sessionNumber,
      sessionDate,
    });
    const textbookEntrySources = planOverride
      ? [
          session.textbookEntries,
          session.textbook_entries,
          matchedPlanSession?.textbookEntries,
          matchedPlanSession?.textbook_entries,
          sessionSource.textbookEntries,
          sessionSource.textbook_entries,
        ]
      : [
          sessionSource.textbookEntries,
          sessionSource.textbook_entries,
          session.textbookEntries,
          session.textbook_entries,
          matchedPlanSession?.textbookEntries,
          matchedPlanSession?.textbook_entries,
        ];
    const textbookEntries = textbookEntrySources.find((entries) => Array.isArray(entries) && entries.length > 0) as
        | Record<string, unknown>[]
        | undefined;
    const scheduleContext = buildLessonScheduleContext(session, matchedPlanSession || null);
    const textbookEntrySummaries = buildTextbookEntrySummary(textbookEntries || [], textbookMap);
    const sessionBillingId = text(
      session.billingId ||
        session.billing_id ||
        matchedPlanSession?.billingId ||
        matchedPlanSession?.billing_id,
    );
    const sessionBillingLabel = text(
      session.billingLabel ||
        session.billing_label ||
        matchedPlanSession?.billingLabel ||
        matchedPlanSession?.billing_label,
    );
    const sessionBillingColor = text(
      session.billingColor ||
        session.billing_color ||
        matchedPlanSession?.billingColor ||
        matchedPlanSession?.billing_color,
    );
    const matchedPeriod =
      periodSummaries.find((period) => period.id === sessionBillingId) ||
      periodSummaries.find((period) => isDateWithinRange(sessionDate, period.startDate, period.endDate)) ||
      null;
    const primaryTextbookEntry =
      textbookEntrySummaries.find((entry) => entry.hasPlanContent || entry.hasActualContent) ||
      textbookEntrySummaries[0] ||
      null;
    const assignedTextbookEntryCount = textbookEntrySummaries.filter((entry) => entry.hasPlanContent).length;
    const textbookEntryPreview =
      textbookEntrySummaries.length === 0
        ? "교재 범위 미지정"
        : primaryTextbookEntry?.hasPlanContent
          ? primaryTextbookEntry.planLabel
          : `${textbookEntrySummaries.length}권 범위 미배정`;
    const generatedSessionLabel =
      sessionNumber > 0
        ? `${sessionNumber}회차`
        : text(scheduleContext.scheduleStateLabel) !== "정상"
          ? scheduleContext.scheduleStateLabel
          : sessionId || "회차 미정";

    return {
      id: sessionId || `${sessionNumber}-${sessionDate || "undated"}-${text(session.scheduleState || session.schedule_state || "active")}`,
      label: generatedSessionLabel,
      sessionNumber,
      dateValue: sessionDate,
      dateLabel: formatScheduleDateLabel(sessionDate),
      monthKey,
      monthLabel: formatLessonMonthLabel(monthKey),
      billingId: sessionBillingId || matchedPeriod?.id || "",
      billingLabel: sessionBillingLabel || matchedPeriod?.label || "구간 미지정",
      billingColor: sessionBillingColor || matchedPeriod?.color || "#216e4e",
      scheduleState: scheduleContext.scheduleState,
      scheduleStateLabel: scheduleContext.scheduleStateLabel,
      revision: Number(session.revision || sessionSource.revision || 0),
      startTime: text(session.startTime || session.start_time),
      endTime: text(session.endTime || session.end_time),
      teacherCatalogId: text(session.teacherCatalogId || session.teacher_catalog_id),
      teacherNameSnapshot: text(session.teacherNameSnapshot || session.teacher_name_snapshot),
      classroomCatalogId: text(session.classroomCatalogId || session.classroom_catalog_id),
      classroomNameSnapshot: text(session.classroomNameSnapshot || session.classroom_name_snapshot),
      memo: scheduleContext.memo,
      makeupDate: scheduleContext.makeupDate,
      originalDate: scheduleContext.originalDate,
      scheduleAdjustmentLabel: scheduleContext.scheduleAdjustmentLabel,
      scheduleContextLabel: scheduleContext.scheduleContextLabel,
      scheduleContextMeta: scheduleContext.scheduleContextMeta,
      scheduleConnectionLabel: scheduleContext.scheduleConnectionLabel,
      hasScheduleContext: scheduleContext.hasScheduleContext,
      progressStatus: text(sessionSource.progressStatus || sessionSource.progress_status),
      progressLabel: getProgressLabel(text(sessionSource.progressStatus || sessionSource.progress_status)),
      progressTone: getProgressTone(text(sessionSource.progressStatus || sessionSource.progress_status)),
      noteSummary: text(sessionSource.noteSummary || sessionSource.note_summary) || "기록 메모 없음",
      rangeLabel: text(sessionSource.rangeLabel || sessionSource.range_label) || "범위 기록 없음",
      publicNote: String(session.publicNote ?? session.public_note ?? sessionSource.publicNote ?? sessionSource.public_note ?? ""),
      teacherNote: String(session.teacherNote ?? session.teacher_note ?? sessionSource.teacherNote ?? sessionSource.teacher_note ?? ""),
      content: text(sessionSource.content) || "수업 기록 없음",
      homework: text(sessionSource.homework) || "과제 없음",
      updatedAt: formatUpdatedDate(text(sessionSource.updatedAt || sessionSource.updated_at)),
      textbookEntryLabel:
        textbookEntrySummaries.length > 0
          ? assignedTextbookEntryCount > 0
            ? `${assignedTextbookEntryCount}/${textbookEntrySummaries.length}권 배정`
            : `${textbookEntrySummaries.length}권 미배정`
          : "교재 범위 미지정",
      textbookEntryPreview,
      textbookEntries: textbookEntrySummaries,
      periodId: matchedPeriod?.id || "",
      periodLabel: matchedPeriod?.label || "전체 운영 구간",
    };
  });
  const sessions = uniqueLessonSessionsByIdentity(mappedSessions);
  const sessionSummary = buildLessonDesignSessionSummary(sessions, periodSummaries);
  const {
    periodSummariesWithSessionCounts,
    monthSummaries,
    undatedSessions,
    completedSessionCount,
    updatedSessionCount,
    pendingSessionCount,
  } = sessionSummary;
  const periodDiagnostics = buildLessonPeriodDiagnostics(periodSummariesWithSessionCounts);

  const firstPeriod = periodSummariesWithSessionCounts[0] || null;
  const lastPeriod = periodSummariesWithSessionCounts[periodSummariesWithSessionCounts.length - 1] || null;
  const plannerClassName =
    text(plan?.className || plan?.class_name || classItem?.className || classItem?.class_name) ||
    text(selectedRow.title) ||
    "수업명 미정";
  const plannerSubject = text(plan?.subject || classItem?.subject || selectedRow.subject) || "과목 미정";
  const plannerGrade = text(plan?.grade || classItem?.grade || selectedRow.grade);
  const plannerSchedule =
    text(plan?.schedule || classItem?.schedule || selectedRow.scheduleLabel) || "시간표 미정";
  const plannerGlobalSessionCount = selectedDays.length > 0 ? selectedDays.length * 4 : 0;
  const plannerSelectedDayCount = selectedDays.length;
  const plannerSessionTargetLabel =
    plannerGlobalSessionCount > 0
      ? `${plannerGlobalSessionCount}회 기준`
      : sessions.length > 0
        ? `${sessions.length}회 생성`
        : "회차 기준 미정";
  const plannerPeriodLabel =
    periodSummaries.length > 0 ? `${periodSummaries.length}개 생성 구간` : "생성 구간 미정";
  const saveReadiness = buildLessonDesignSaveReadiness({
    plannerClassName,
    plannerSubject,
    dayLabels:
      selectedDays
        .map((value) => DAY_LABELS[Number(value)])
        .filter(Boolean)
        .join(" · ") || "운영 요일 미정",
    periodRange:
      firstPeriod && lastPeriod
        ? formatScheduleRange(firstPeriod.startDate, lastPeriod.endDate)
        : "운영 기간 미정",
    billingPeriods: periodSummariesWithSessionCounts,
    sessionCount: sessions.length,
  });

  return {
    plannerClassName,
    plannerSubject,
    plannerGrade,
    plannerSchedule,
    plannerGlobalSessionCount,
    plannerSelectedDayCount,
    plannerSessionTargetLabel,
    plannerPeriodLabel,
    saveReadiness,
    shareStatusLabel: plan ? "공개 수업 공유 데이터" : "공유 데이터 없음",
    shareStatusTone: plan ? ("secondary" as const) : ("outline" as const),
    shareSessionCount: sessions.length,
    updatedSessionCount,
    completedSessionCount,
    pendingSessionCount,
    dayLabels:
      selectedDays
        .map((value) => DAY_LABELS[Number(value)])
        .filter(Boolean)
        .join(" · ") || "운영 요일 미정",
    periodRange:
      firstPeriod && lastPeriod
        ? formatScheduleRange(firstPeriod.startDate, lastPeriod.endDate)
        : "운영 기간 미정",
    billingPeriods: periodSummariesWithSessionCounts,
    periodDiagnostics,
    monthSummaries,
    undatedSessions,
    undatedSessionCount: undatedSessions.length,
    sessionCount: sessions.length,
    textbookTitles,
    textbookCatalog,
    sessions,
  };
}

function getSafeScrollBehavior(preferred: ScrollBehavior = "smooth"): ScrollBehavior {
  if (
    preferred === "smooth" &&
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    return "auto";
  }
  return preferred;
}

function scrollLessonDesignSection(sectionId: string) {
  if (typeof document === "undefined" || !sectionId) {
    return;
  }

  document.getElementById(sectionId)?.scrollIntoView({
    behavior: getSafeScrollBehavior("smooth"),
    block: "start",
    inline: "nearest",
  });
}

function scrollLessonDesignSectionAfterRender(sectionId: string) {
  if (typeof window === "undefined") {
    scrollLessonDesignSection(sectionId);
    return;
  }

  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => scrollLessonDesignSection(sectionId));
  });
}

function scrollLessonDesignSelectedSessionEditor() {
  if (typeof document === "undefined") {
    return;
  }

  const target =
    document.getElementById(LESSON_DESIGN_SELECTED_SESSION_EDITOR_ID) ||
    document.getElementById(LESSON_DESIGN_SECTION_IDS.periods);
  target?.scrollIntoView({
    behavior: getSafeScrollBehavior("smooth"),
    block: "start",
    inline: "nearest",
  });
}

function scrollLessonDesignSelectedSessionEditorAfterRender() {
  if (typeof window === "undefined") {
    return;
  }

  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(scrollLessonDesignSelectedSessionEditor);
  });
}

function getLessonDesignPeriodDetailId(monthKey: string) {
  return `${LESSON_DESIGN_PERIOD_DETAIL_ID_PREFIX}${text(monthKey)}`;
}

function findLessonDesignElementByDataAttribute(attributeName: string, value: string) {
  if (typeof document === "undefined" || !text(value)) {
    return null;
  }

  return (
    Array.from(document.querySelectorAll(`[${attributeName}]`)).find(
      (element) => element.getAttribute(attributeName) === value,
    ) || null
  );
}

function scrollElementInsideContainerToCenter(
  container: Element,
  target: Element,
  {
    fallbackToDocument = true,
    behavior = "smooth",
  }: { fallbackToDocument?: boolean; behavior?: ScrollBehavior } = {},
) {
  const scrollContainer = container as HTMLElement;
  const targetElement = target as HTMLElement;
  const overflowY =
    typeof window === "undefined" ? "" : window.getComputedStyle(scrollContainer).overflowY;
  const canScrollInside =
    scrollContainer.scrollHeight > scrollContainer.clientHeight + 1 &&
    /^(auto|scroll|overlay)$/.test(overflowY);

  if (!canScrollInside) {
    if (fallbackToDocument) {
      targetElement.scrollIntoView({
        behavior,
        block: "center",
        inline: "nearest",
      });
    }
    return;
  }

  const containerRect = scrollContainer.getBoundingClientRect();
  const targetRect = targetElement.getBoundingClientRect();
  const nextTop =
    scrollContainer.scrollTop +
    targetRect.top -
    containerRect.top -
    scrollContainer.clientHeight / 2 +
    targetRect.height / 2;

  scrollContainer.scrollTo({
    top: Math.max(0, nextTop),
    behavior,
  });
}

function scrollLessonDesignPeriodSession(
  sessionId: string,
  { behavior = getSafeScrollBehavior("smooth") }: { behavior?: ScrollBehavior } = {},
) {
  if (typeof document === "undefined") {
    return;
  }

  const periodTarget = findLessonDesignElementByDataAttribute("data-lesson-period-session-id", sessionId);
  const periodSidebar = document.querySelector('[data-lesson-period-sidebar="true"]');

  if (periodTarget && periodSidebar?.contains(periodTarget)) {
    scrollElementInsideContainerToCenter(periodSidebar, periodTarget, {
      fallbackToDocument: false,
      behavior,
    });
  }
}

function scrollLessonDesignPeriodSessionAfterRender(sessionId: string) {
  if (typeof window === "undefined") {
    scrollLessonDesignPeriodSession(sessionId);
    return;
  }

  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => scrollLessonDesignPeriodSession(sessionId));
  });
}

function getLessonDesignDialogScrollTop() {
  if (typeof document === "undefined") {
    return null;
  }

  const dialogScroller = document.querySelector('[data-testid="lesson-design-dialog-scroll"]') as HTMLElement | null;
  return dialogScroller?.scrollTop ?? null;
}

function scrollLessonDesignCalendarSessionToPeriod(
  dialogScroller: HTMLElement,
  periodTarget: Element,
  calendarTarget: Element,
) {
  const alignCalendar = () => {
    const periodRect = periodTarget.getBoundingClientRect();
    const calendarRect = calendarTarget.getBoundingClientRect();
    const maxScrollTop = Math.max(0, dialogScroller.scrollHeight - dialogScroller.clientHeight);
    const nextTop = Math.min(
      maxScrollTop,
      Math.max(
        0,
        dialogScroller.scrollTop +
          calendarRect.top +
          calendarRect.height / 2 -
          periodRect.top -
          periodRect.height / 2,
      ),
    );

    dialogScroller.scrollTo({ top: nextTop, behavior: "auto" });
    const periodSidebar = periodTarget.closest('[data-lesson-period-sidebar="true"]') as HTMLElement | null;
    if (periodSidebar) {
      scrollLessonDesignPeriodSessionToCalendar(periodSidebar, periodTarget, calendarTarget);
    }
  };

  alignCalendar();
  if (typeof window !== "undefined") {
    window.requestAnimationFrame(alignCalendar);
  }
}

function scrollLessonDesignPeriodSessionToCalendar(
  periodSidebar: HTMLElement,
  periodTarget: Element,
  calendarTarget: Element,
) {
  const periodRect = periodTarget.getBoundingClientRect();
  const calendarRect = calendarTarget.getBoundingClientRect();
  const centerDelta =
    calendarRect.top + calendarRect.height / 2 - periodRect.top - periodRect.height / 2;
  const maxScrollTop = Math.max(0, periodSidebar.scrollHeight - periodSidebar.clientHeight);
  // Keep the editor heading visible even when its calendar cell is near the top or bottom.
  const rowTop = periodSidebar.scrollTop + periodRect.top - periodSidebar.getBoundingClientRect().top;
  const lastVisibleTop = Math.max(0, Math.min(maxScrollTop, rowTop));
  const firstVisibleTop = Math.max(0, rowTop + periodRect.height - periodSidebar.clientHeight);
  const nextTop = Math.min(lastVisibleTop, Math.max(firstVisibleTop, periodSidebar.scrollTop - centerDelta));

  if (Math.abs(nextTop - periodSidebar.scrollTop) < 1) {
    return;
  }

  periodSidebar.scrollTo({ top: nextTop, behavior: "auto" });
}

function findLessonDesignCalendarSessionCell(sessionId: string) {
  const sessionTarget = findLessonDesignElementByDataAttribute("data-lesson-calendar-session-id", sessionId);
  const calendarCell = sessionTarget?.closest("[data-lesson-calendar-date]");

  return calendarCell && calendarCell.getClientRects().length > 0 ? calendarCell : null;
}

function scrollLessonDesignPeriodSessionToCalendarAfterRender(
  sessionId: string,
  preservedDialogScrollTop: number | null = null,
) {
  const restoreDialogScrollTop = () => {
    if (
      typeof preservedDialogScrollTop !== "number" ||
      !Number.isFinite(preservedDialogScrollTop) ||
      typeof document === "undefined"
    ) {
      return;
    }

    const dialogScroller = document.querySelector('[data-testid="lesson-design-dialog-scroll"]') as HTMLElement | null;
    dialogScroller?.scrollTo({ top: preservedDialogScrollTop, behavior: "auto" });
  };
  const align = () => {
    if (typeof document === "undefined") {
      return;
    }

    const periodTarget = findLessonDesignElementByDataAttribute("data-lesson-period-session-id", sessionId);
    const periodSidebar = document.querySelector('[data-lesson-period-sidebar="true"]') as HTMLElement | null;
    const calendarTarget = findLessonDesignCalendarSessionCell(sessionId);
    const canAlignDesktopPair =
      Boolean(periodTarget && periodSidebar?.contains(periodTarget) && calendarTarget) &&
      typeof window !== "undefined" &&
      window.getComputedStyle(periodSidebar as Element).position === "sticky";

    if (canAlignDesktopPair && periodTarget && periodSidebar && calendarTarget) {
      scrollLessonDesignPeriodSessionToCalendar(periodSidebar, periodTarget, calendarTarget);
    } else {
      scrollLessonDesignPeriodSession(sessionId, { behavior: "auto" });
    }

    restoreDialogScrollTop();
  };

  if (typeof window === "undefined") {
    align();
    return;
  }

  window.requestAnimationFrame(() => {
    align();
    window.requestAnimationFrame(() => {
      align();
      window.requestAnimationFrame(align);
    });
  });
}

function scrollLessonDesignSessionPair(sessionId: string) {
  if (typeof document === "undefined") {
    return;
  }

  const periodTarget = findLessonDesignElementByDataAttribute("data-lesson-period-session-id", sessionId);
  const periodSidebar = document.querySelector('[data-lesson-period-sidebar="true"]');
  const calendarTarget = findLessonDesignCalendarSessionCell(sessionId);
  const dialogScroller = calendarTarget?.closest('[data-testid="lesson-design-dialog-scroll"]') as HTMLElement | null;
  const isDesktopPair =
    Boolean(periodTarget && periodSidebar?.contains(periodTarget) && dialogScroller) &&
    window.getComputedStyle(periodSidebar as Element).position === "sticky";

  if (isDesktopPair && periodTarget && dialogScroller && calendarTarget) {
    scrollLessonDesignPeriodSession(sessionId, { behavior: "auto" });
    scrollLessonDesignCalendarSessionToPeriod(dialogScroller, periodTarget, calendarTarget);
    return;
  }

  scrollLessonDesignPeriodSession(sessionId);
  if (calendarTarget) {
    calendarTarget.scrollIntoView({
      behavior: getSafeScrollBehavior("smooth"),
      block: "center",
      inline: "nearest",
    });
  }
}

function resolveRequestedLessonDesignSession(
  lessonDesignSnapshot: ReturnType<typeof buildLessonDesignSnapshot> | null | undefined,
  requestedSessionId: string,
  preferredSessionId: string = "",
) {
  const sessions = lessonDesignSnapshot?.sessions || [];
  if (sessions.length === 0) {
    return null;
  }

  return (
    sessions.find((session) => session.id === requestedSessionId) ||
    sessions.find((session) => session.id === preferredSessionId) ||
    sessions[0] ||
    null
  );
}

function findLessonDesignSessionByDate(
  lessonDesignSnapshot: ReturnType<typeof buildLessonDesignSnapshot>,
  dateValue: string,
  options: {
    preferOriginalDate?: string;
    preferScheduleState?: string;
  } = {},
) {
  if (!lessonDesignSnapshot || !dateValue) {
    return null;
  }

  const matches = lessonDesignSnapshot.sessions.filter((session) => session.dateValue === dateValue);
  if (!matches.length) {
    return null;
  }

  if (options.preferOriginalDate) {
    const matchedOriginalDate = matches.find(
      (session) => session.originalDate === options.preferOriginalDate,
    );
    if (matchedOriginalDate) {
      return matchedOriginalDate;
    }
  }

  if (options.preferScheduleState) {
    const matchedScheduleState = matches.find(
      (session) => session.scheduleState === options.preferScheduleState,
    );
    if (matchedScheduleState) {
      return matchedScheduleState;
    }
  }

  return matches.find((session) => session.scheduleState !== "makeup") || matches[0] || null;
}

function buildLessonCalendarCells(year: number, month: number) {
  const firstDay = new Date(year, month, 1);
  const lastDate = new Date(year, month + 1, 0).getDate();
  const leadingCount = firstDay.getDay();
  const cells: Array<{ date: Date; isCurrentMonth: boolean }> = [];

  for (let index = leadingCount - 1; index >= 0; index -= 1) {
    cells.push({
      date: new Date(year, month, 1 - index - 1),
      isCurrentMonth: false,
    });
  }

  for (let day = 1; day <= lastDate; day += 1) {
    cells.push({
      date: new Date(year, month, day),
      isCurrentMonth: true,
    });
  }

  while (cells.length % 7 !== 0) {
    const nextIndex = cells.length - leadingCount - lastDate + 1;
    cells.push({
      date: new Date(year, month + 1, nextIndex),
      isCurrentMonth: false,
    });
  }

  return cells;
}

function getLessonCalendarPrimarySession<T extends { scheduleState: string }>(sessions: T[] = []) {
  if (!sessions.length) {
    return null;
  }

  return sessions.find((session) => session.scheduleState !== "makeup") || sessions[0] || null;
}

function buildLessonCalendarMonths<
  T extends {
    id: string;
    monthKey: string;
    monthLabel: string;
    dateValue: string;
    scheduleState: string;
    progressStatus: string;
  },
>(sessions: T[] = []) {
  const months = new Map<
    string,
    {
      key: string;
      label: string;
      year: number;
      month: number;
      activeCount: number;
      pendingCount: number;
      sessionsByDate: Map<string, T[]>;
    }
  >();

  sessions.forEach((session) => {
    const date = parseScheduleDateValue(session.dateValue);
    if (!date || !session.monthKey) {
      return;
    }

    const existingMonth = months.get(session.monthKey) || {
      key: session.monthKey,
      label: session.monthLabel,
      year: date.getFullYear(),
      month: date.getMonth(),
      activeCount: 0,
      pendingCount: 0,
      sessionsByDate: new Map<string, T[]>(),
    };
    const dateKey = text(session.dateValue);
    const sessionBucket = existingMonth.sessionsByDate.get(dateKey) || [];
    const sessionKey = getLessonSessionIdentity(session as Record<string, unknown>);
    if (sessionBucket.some((existingSession) => getLessonSessionIdentity(existingSession as Record<string, unknown>) === sessionKey)) {
      months.set(session.monthKey, existingMonth);
      return;
    }
    sessionBucket.push(session);
    existingMonth.sessionsByDate.set(dateKey, sessionBucket);
    existingMonth.activeCount += 1;
    if (session.progressStatus !== "done") {
      existingMonth.pendingCount += 1;
    }
    months.set(session.monthKey, existingMonth);
  });

  return [...months.values()].sort((left, right) => left.key.localeCompare(right.key));
}

function countLessonGroupSessions<
  T extends {
    sessionNumber: number;
    scheduleState: string;
  },
>(sessions: T[] = [], normalized = false) {
  const cancelled = normalized ? ['skipped', 'tbd'] : ['exception', 'skipped', 'tbd'];
  return sessions.filter(session => !cancelled.includes(session.scheduleState)).length;
}

function compareLessonSessionsByDate<
  T extends {
    label: string;
    sessionNumber?: number;
    dateValue: string;
  },
>(left: T, right: T) {
  const dateGap = text(left.dateValue).localeCompare(text(right.dateValue));
  if (dateGap !== 0) {
    return dateGap;
  }

  const leftNumber = Number(left.sessionNumber || 0);
  const rightNumber = Number(right.sessionNumber || 0);
  const hasLeftNumber = Number.isFinite(leftNumber) && leftNumber > 0;
  const hasRightNumber = Number.isFinite(rightNumber) && rightNumber > 0;

  if (hasLeftNumber && hasRightNumber && leftNumber !== rightNumber) {
    return leftNumber - rightNumber;
  }

  if (hasLeftNumber !== hasRightNumber) {
    return hasLeftNumber ? -1 : 1;
  }

  return text(left.label).localeCompare(text(right.label), "ko");
}

function buildSelectedRowSnapshot(
  selectedRow: Record<string, unknown> | null,
  textbooks: Record<string, unknown>[] = [],
) {
  if (!selectedRow) {
    return null;
  }

  const raw = (selectedRow.raw || null) as Record<string, unknown> | null;
  const classItem = (raw?.classItem || null) as Record<string, unknown> | null;
  const syncGroup = (raw?.syncGroup || null) as Record<string, unknown> | null;
  const warningSummary = (raw?.warningSummary || null) as Record<string, unknown> | null;
  const sessions = Array.isArray(raw?.sessions)
    ? [...(raw?.sessions as Record<string, unknown>[])]
        .sort(
          (left, right) =>
            Number(left?.sessionNumber || 0) - Number(right?.sessionNumber || 0),
        )
    : [];

  const textbookMap = new Map(
    textbooks.map((book) => [text(book?.id), text(book?.title || book?.name)]),
  );
  const rawTextbookIds = classItem?.textbook_ids || classItem?.textbookIds;
  const textbookIds = Array.isArray(rawTextbookIds)
    ? rawTextbookIds.map((value) => text(value)).filter(Boolean)
    : [];
  const textbookTitles = textbookIds.map(
    (bookId) => textbookMap.get(bookId) || bookId || "교재 정보 없음",
  );

  const actionableSessions = sessions.filter(
    (session) => text(session.progressStatus) !== "done",
  );
  const nextActionSession = actionableSessions[0] || null;
  const pendingSessionSummary =
    text(selectedRow.pendingSessionSummary) ||
    buildClassSchedulePendingSessionSummary(actionableSessions);
  const latestNoteSession = [...sessions]
    .reverse()
    .find((session) => text(session.noteSummary));
  const recentSessions = [...sessions]
    .filter(
      (session) =>
        text(session.progressStatus) !== "pending" || Boolean(text(session.noteSummary)),
    )
    .slice(-3)
    .reverse();

  const syncGap = (warningSummary?.syncGap || null) as Record<string, unknown> | null;
  const planDrift = (warningSummary?.planDrift || null) as Record<string, unknown> | null;
  const warningText = text(selectedRow.warningText);
  const nextActionNumber = Number(nextActionSession?.sessionNumber || 0);

  return {
    textbookTitles,
    nextSessionId: text(nextActionSession?.id),
    nextSessionTone: getProgressTone(text(nextActionSession?.progressStatus)),
    nextSessionLabel: nextActionSession
      ? nextActionNumber > 0
        ? `${nextActionNumber}회차가 다음 확인 대상으로 집계되었습니다.`
        : "다음 확인 대상 회차가 집계되었습니다."
      : "아직 집계된 회차가 없습니다.",
    nextSessionMeta: nextActionSession
      ? `${getProgressLabel(text(nextActionSession.progressStatus))} · ${formatUpdatedDate(text(nextActionSession.updatedAt))}`
      : "기록 없음",
    syncGroupLabel: syncGroup?.name
      ? `${text(syncGroup.name)} · ${text(raw?.latestActualSessionIndex || selectedRow.latestActualSessionIndex)}회차 기준`
      : "현재 연결된 동기 그룹이 없습니다.",
    syncGroupHint: syncGroup?.name
      ? "같은 그룹에 속한 반들의 실제 회차 기준 상태입니다."
      : "동기 그룹 연결 정보가 아직 없습니다.",
    warningLabel: warningText || "현재 감지된 운영 경고가 없습니다.",
    warningHint: text(planDrift?.message || syncGap?.message) || "계획 대비 차이나 그룹 간 간격 집계 결과입니다.",
    pendingSessionSummary,
    pendingSessions: actionableSessions.slice(0, 4).map((session) => ({
      id: text(session.id) || `${Number(session.sessionNumber || 0)}`,
      label:
        Number(session.sessionNumber || 0) > 0
          ? `${Number(session.sessionNumber || 0)}회차`
          : "확인 필요 회차",
      statusLabel: getProgressLabel(text(session.progressStatus)),
      progressTone: getProgressTone(text(session.progressStatus)),
      updatedAt: formatUpdatedDate(text(session.updatedAt)),
      noteSummary: text(session.noteSummary) || "기록 메모 없음",
    })),
    latestNoteLabel: text(latestNoteSession?.noteSummary) || text(raw?.latestNoteSummary) || "최근 기록 메모가 아직 없습니다.",
    latestNoteSessionLabel:
      (Number(latestNoteSession?.sessionNumber || 0) > 0
        ? `${Number(latestNoteSession?.sessionNumber || 0)}회차`
        : "") || text(raw?.latestNoteSessionLabel) || "기록 없음",
    recentSessions: recentSessions.map((session) => ({
      id: text(session.id) || `${Number(session.sessionNumber || 0)}`,
      label:
        Number(session.sessionNumber || 0) > 0
          ? `${Number(session.sessionNumber || 0)}회차`
          : "기록 회차",
      statusLabel: getProgressLabel(text(session.progressStatus)),
      progressTone: getProgressTone(text(session.progressStatus)),
      updatedAt: formatUpdatedDate(text(session.updatedAt)),
      noteSummary: text(session.noteSummary),
    })),
  };
}

function ClassScheduleSkeleton() {
  return (
    <div className="flex flex-col gap-6">
      <div className="border border-border/70 bg-background px-4 py-4">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 5 }).map((_, index) => (
            <Skeleton key={`filter-${index}`} className="h-10 w-full" />
          ))}
        </div>
      </div>

      <div className="px-4 sm:px-5 lg:px-6">
        <div className="border border-border/70 bg-background px-4 py-4">
          <div className="mb-3 flex items-center justify-between gap-3 border-b pb-3">
            <Skeleton className="h-6 w-32" />
            <Skeleton className="h-6 w-24" />
          </div>
          <div className="space-y-2">
            {Array.from({ length: 8 }).map((_, index) => (
              <Skeleton key={`row-${index}`} className="h-14 w-full" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function ClassScheduleWorkspace() {
  const isMobile = useIsMobile();
  const { role: actorRole, loading: authLoading } = useAuth();
  const canEditLessonPlan = !authLoading && (actorRole === "admin" || actorRole === "staff");
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const searchParamString = searchParams.toString();
  const isLessonDesignPage = pathname.endsWith("/lesson-design") || (pathname.endsWith("/curriculum") && searchParams.get("lessonDesign") === "1");
  const isLessonDesignRouteActive = isLessonDesignPage || searchParams.get("lessonDesign") === "1";
  const isLessonDesignModalRoute = searchParams.get("lessonDesign") === "1" && !isLessonDesignPage;
  const [lessonPageToolbar, setLessonPageToolbar] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (!lessonPageToolbar) return;
    const region = lessonPageToolbar.parentElement;
    const measure = () => region?.style.setProperty("--lesson-toolbar-height", `${lessonPageToolbar.getBoundingClientRect().height}px`);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(lessonPageToolbar);
    return () => { observer.disconnect(); region?.style.removeProperty("--lesson-toolbar-height"); };
  }, [lessonPageToolbar]);
  const requestedClassId = text(searchParams.get("classId"));
  const classScheduleListRef = useRef<HTMLDivElement | null>(null);
  const searchInput = useCommittedSearch(text(searchParams.get("q")));
  const { value: search, committed: serverSearch, reset: setSearch } = searchInput;
  const [subject, setSubject] = useState(() => text(searchParams.get("subject")));
  const [grade, setGrade] = useState(() => text(searchParams.get("grade")));
  const [teacher, setTeacher] = useState(() => text(searchParams.get("teacher")));
  const [selectedSyncGroupCardId, setSelectedSyncGroupCardId] = useState("");
  const [observedQuery, setObservedQuery] = useState(searchParamString);
  const [writtenQuery, setWrittenQuery] = useState<string | null>(null);
  const [navigation, setNavigation] = useState(() => ({ key: classScheduleNavigationKey(searchParamString), page: normalizePage(Number(searchParams.get("page"))) }));
  if (observedQuery !== searchParamString) {
    setObservedQuery(searchParamString);
    // A self-write is acknowledged once; any other location invalidates it too.
    setWrittenQuery(null);
    if (!isLessonDesignRouteActive && writtenQuery !== searchParamString) {
      setSearch(text(searchParams.get("q")));
      setSubject(text(searchParams.get("subject"))); setGrade(text(searchParams.get("grade")));
      setTeacher(text(searchParams.get("teacher")));
      setNavigation({ key: classScheduleNavigationKey(searchParamString), page: normalizePage(Number(searchParams.get("page"))) });
    }
  }
  const [selectedClassId, setSelectedClassId] = useState("");
  const selectedClassIdRef = useRef("");
  const lessonMutationLifecycleRef = useRef<ReturnType<typeof createClassMutationLifecycle> | null>(null);
  if (!lessonMutationLifecycleRef.current) {
    lessonMutationLifecycleRef.current = createClassMutationLifecycle();
  }
  const [lessonDesignOpen, setLessonDesignOpen] = useState(false);
  const [selectedLessonMonthKeys, setSelectedLessonMonthKeys] = useState<string[]>([]);
  const [focusedLessonMonthKey, setFocusedLessonMonthKey] = useState("");
  const [selectedLessonPeriodId, setSelectedLessonPeriodId] = useState("all");
  const [selectedLessonScheduleState, setSelectedLessonScheduleState] = useState("all");
  const [selectedLessonSessionId, setSelectedLessonSessionId] = useState("");
  const [lessonDesignPairSyncRequest, setLessonDesignPairSyncRequest] = useState(0);
  const [periodRemoval, setPeriodRemoval] = useState<{
    periodId: string;
    source: string;
    draft: Record<string, unknown> | null;
    label: string;
    range: string;
  } | null>(null);
  const lessonMonthInputRef = useRef<HTMLButtonElement>(null);
  const periodRemovalFocusRef = useRef<HTMLElement | null>(null);
  const [lessonMonthDetailsOpen, setLessonMonthDetailsOpen] = useState(false);
  const pendingInlineEditorRef = useRef("");
  const [inlineEditorRequest, setInlineEditorRequest] = useState(0);
  useLayoutEffect(() => {
    const id = pendingInlineEditorRef.current;
    pendingInlineEditorRef.current = "";
    if (!id || (!isMobile && !isLessonDesignPage)) return;
    const editor = document.getElementById(LESSON_DESIGN_SELECTED_SESSION_EDITOR_ID);
    if (editor?.dataset.lessonPeriodSessionId !== id) return;
    const sidebar = editor.closest("[data-lesson-period-sidebar]");
    if (sidebar && window.getComputedStyle(sidebar).position === "sticky") return;
    editor.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
    editor.scrollIntoView({ block: "start", inline: "nearest" });
  }, [isLessonDesignPage, isMobile, inlineEditorRequest]);
  const [lessonPlanDraft, setLessonPlanDraft] = useState<Record<string, unknown> | null>(null);
  const [lessonPlanBaseline, setLessonPlanBaseline] = useState<Record<string, unknown> | null>(null);
  const [lessonMonthToAdd, setLessonMonthToAdd] = useState<{ owner: string; value: string } | null>(null);
  const lessonAddedMonthsRef = useRef(new Map<string, string>());
  const lessonPlanBaselineRef = useRef<Record<string, unknown> | null>(null);
  // Keep the exact raw compare-and-set version with its draft. A detail
  // refresh can include another editor's changes while this draft is dirty.
  const legacyDraftOriginRef = useRef<{
    expected: Record<string, unknown>;
    editor: ReturnType<typeof createLegacyPeriodEditor>;
  } | null>(null);
  const lessonPlanOwnerRef = useRef("");
  const lessonPlanSaveRef = useRef<symbol | null>(null);
  const lessonPlanSaveButtonRef = useRef<HTMLButtonElement | null>(null);
  const lessonPlanSaveFocusRef = useRef<{ button: HTMLButtonElement; actor: string | null; classId: string } | null>(null);
  const legacyScheduleRequestRef = useRef<{ body: string; key: string } | null>(null);
  const lessonSessionSaveRef = useRef<symbol | null>(null);
  const normalizedScheduleRequestKeys = useRef(new Map<string, string>());
  const [lessonReadRetryNeeded, setLessonReadRetryNeeded] = useState(false);
  const [isLessonReadRetrying, setIsLessonReadRetrying] = useState(false);
  const [normalizedLessonSessionBaselines, setNormalizedLessonSessionBaselines] = useState<Record<string, SaveClassLessonSessionInput>>({});
  const normalizedLessonSessionDraftsRef = useRef<Record<string, Partial<SaveClassLessonSessionInput>>>({});
  type NormalizedPendingCreateDraft = {
    id: string;
    sessionDate: string;
    scheduleState: "active" | "exception" | "makeup" | "tbd";
    startTime: string | null;
    endTime: string | null;
    teacherCatalogId: string | null;
    classroomCatalogId: string | null;
    memo: string;
    publicNote: string;
    teacherNote: string;
    makeupDate?: string | null;
  };
  type NormalizedPendingMakeupPairDraft = {
    sourceSessionId: string;
    makeupDate: string | null;
    hadSavedLinkedMakeup?: boolean;
  };
  type NormalizedPendingPeriodDraft = {
    monthKey: string;
    startDate: string;
    endDate: string;
  };
  const normalizedPendingCreatesRef = useRef<Record<string, NormalizedPendingCreateDraft>>({});
  const normalizedPendingMakeupPairsRef = useRef<Record<string, NormalizedPendingMakeupPairDraft>>({});
  const normalizedPendingPeriodDraftsRef = useRef<Record<string, NormalizedPendingPeriodDraft>>({});

  const [isLessonDesignSaving, setIsLessonDesignSaving] = useState(false);
  const [lessonDesignSaveFeedback, setLessonDesignSaveFeedback] = useState<{
    message: string; conflicts: TimetableOperationalConflictDetails | null;
  }>({ message: "", conflicts: null });
  const lessonDesignSaveError = lessonDesignSaveFeedback.message;
  const setLessonDesignSaveError = useCallback((message: string) => {
    setLessonDesignSaveFeedback({ message, conflicts: null });
  }, []);
  const setLessonDesignSaveFailure = useCallback((error: unknown, fallback: string) => {
    setLessonDesignSaveFeedback({ message: timetableOperationalErrorMessage(error, fallback),
      conflicts: parseTimetableOperationalConflictDetails(error) });
  }, []);
  const [legacyLessonValidationDate, setLegacyLessonValidationDate] = useState("");
  const [pastCorrectionOpen, setPastCorrectionOpen] = useState(false);
  const [pastCorrectionDirty, setPastCorrectionDirty] = useState(false);
  const [pastCorrectionContext, setPastCorrectionContext] = useState<{
    token: { revision: number; classId: string }; scopeKey: string;
    target: LegacyPastStateCorrectionTarget; expectedPlan: Record<string, unknown>;
    state: "active" | "exception"; stateLocked: boolean; submittedDraft: Record<string, unknown> | null;
  } | null>(null);
  const pastCorrectionScopeRef = useRef("");
  const [lessonDesignSaveNotice, setLessonDesignSaveNotice] = useState("");
  const [generationPreview, setGenerationPreview] = useState<Record<string, unknown> | null>(null);
  const [generationSaving, setGenerationSaving] = useState(false);
  const lessonGenerationRequestRef = useRef<symbol | null>(null);
  // Bumped when a manual session is created so a preview response that was
  // requested before the create cannot re-enable duplicate-date confirmation.
  const generationPreviewEpochRef = useRef(0);
  const manualSessionCreateRef = useRef<symbol | null>(null);
  const [normalizedScheduleRefreshNonce, setNormalizedScheduleRefreshNonce] = useState(0);
  const [monthSummaryRetryNonce, setMonthSummaryRetryNonce] = useState(0);
  const [normalizedCustomMonthRanges, setNormalizedCustomMonthRanges] = useState<Record<string, { startDate: string; endDate: string }>>({});
  const [normalizedMakeupDateDraft, setNormalizedMakeupDateDraft] = useState<{ sessionId: string; date: string }>({ sessionId: "", date: "" });
  const [calendarLiveAnnouncement, setCalendarLiveAnnouncement] = useState("");
  const [normalizedLessonSessionDrafts, setNormalizedLessonSessionDrafts] = useState<Record<string, Partial<SaveClassLessonSessionInput>>>({});
  const [normalizedPendingCreates, setNormalizedPendingCreates] = useState<Record<string, NormalizedPendingCreateDraft>>({});
  const [normalizedPendingMakeupPairs, setNormalizedPendingMakeupPairs] = useState<Record<string, NormalizedPendingMakeupPairDraft>>({});
  const [normalizedPendingPeriodDrafts, setNormalizedPendingPeriodDrafts] = useState<Record<string, NormalizedPendingPeriodDraft>>({});
  const [normalizedLessonSessionDetailsOpenSessionId, setNormalizedLessonSessionDetailsOpenSessionId] = useState("");
  const [isNormalizedLessonSessionSaving, setIsNormalizedLessonSessionSaving] = useState(false);

  const [selectedLessonCalendarDate, setSelectedLessonCalendarDate] = useState("");
  const [lessonCalendarDragSource, setLessonCalendarDragSource] = useState("");
  const [lessonCalendarDropTarget, setLessonCalendarDropTarget] = useState("");
  const [lessonDesignDetail, setLessonDesignDetail] = useState<Record<string, unknown> | null>(null);
  const [lessonDesignDetailLoading, setLessonDesignDetailLoading] = useState(false);
  const [lessonDesignDetailError, setLessonDesignDetailError] = useState("");

  const lessonDesignDetailRevisionRef = useRef(0);

  const lessonPlanDraftRef = useRef<Record<string, unknown> | null>(null);
  const lessonPlanSourceKeyRef = useRef("");
  const pendingLessonDesignDialogScrollTopRef = useRef<number | null>(null);
  const pendingLessonDesignCalendarPointerScrollTopRef = useRef<number | null>(null);
  const pendingLessonDesignPairSessionIdRef = useRef("");

  selectedClassIdRef.current = selectedClassId;
  const operationsRequest = useMemo(
    () => ({
      mode: "class_schedule" as const,
      search: serverSearch,
      subject: subject || null,
      grade: grade || null,
      teacher: teacher || null,
      cursor: null,
      page: navigation.page,
      navigationKey: navigation.key,
    }),
    [grade, navigation, serverSearch, subject, teacher],
  );
  const {
    data: scopedData,
    loading,
    page: displayedPage, pageSize, totalCount, goToPage, setPageSizePreference,
    actorScope, dataMatchesCurrentScope, displayRequest,
    error,
    refresh,
    loadClassScheduleDetail,
    loadClassScheduleMonthSummary,
    loadClassLessonDesignDetail,
  } = useOperationsWorkspaceData(operationsRequest, { enabled: !isLessonDesignRouteActive });
  useEffect(() => {
    if (isLessonDesignSaving) return;
    const origin = lessonPlanSaveFocusRef.current;
    lessonPlanSaveFocusRef.current = null;
    if (origin && origin.actor === actorScope && origin.classId === selectedClassIdRef.current
      && origin.button.isConnected && !origin.button.disabled && document.activeElement === document.body) {
      origin.button.focus({ preventScroll: true });
    }
  }, [actorScope, isLessonDesignSaving]);
  const lessonPlanDirty = useMemo(() => Boolean(lessonPlanBaseline && lessonPlanDraft && !lessonDraftEqual(lessonPlanDraft, lessonPlanBaseline)),
    [lessonPlanBaseline, lessonPlanDraft]);
  const dirtyLessonSessions = useMemo(() => new Set(Object.keys(normalizedLessonSessionDrafts).filter(id =>
    !lessonDraftEqual(normalizedLessonSessionDrafts[id], normalizedLessonSessionBaselines[id]))),
    [normalizedLessonSessionDrafts, normalizedLessonSessionBaselines]);
  const pendingNormalizedPeriodDraftForClass = useMemo(() => {
    const classId = text(isLessonDesignRouteActive ? requestedClassId : selectedClassId);
    const prefix = classId ? `${classId}:` : "";
    const scoped: Record<string, NormalizedPendingPeriodDraft> = {};
    if (!prefix) return scoped;
    for (const [key, value] of Object.entries(normalizedPendingPeriodDrafts)) {
      if (key.startsWith(prefix)) scoped[value.monthKey] = value;
    }
    return scoped;
  }, [isLessonDesignRouteActive, normalizedPendingPeriodDrafts, requestedClassId, selectedClassId]);
  const effectiveDirtySavedSessionCount = useMemo(() => {
    let count = 0;
    for (const id of dirtyLessonSessions) {
      const pair = normalizedPendingMakeupPairs[id];
      const base = normalizedLessonSessionBaselines[id];
      const draft = normalizedLessonSessionDrafts[id];
      const onlyStateException = pair && base && draft && pair.makeupDate !== null
        && draft.scheduleState === "exception"
        && lessonDraftEqual({ ...draft, scheduleState: base.scheduleState }, base);
      if (!onlyStateException) count += 1;
    }
    return count;
  }, [dirtyLessonSessions, normalizedLessonSessionBaselines, normalizedLessonSessionDrafts, normalizedPendingMakeupPairs]);
  const totalNormalizedDirtyCount = effectiveDirtySavedSessionCount
    + Object.keys(normalizedPendingCreates).length
    + Object.keys(normalizedPendingMakeupPairs).length
    + Object.keys(pendingNormalizedPeriodDraftForClass).length;
  const lessonSessionDirty = totalNormalizedDirtyCount > 0;

  const { requestNavigation, confirmation: draftNavigationConfirmation } = useDraftNavigation({
    dirty: Boolean(actorScope && isLessonDesignRouteActive && (lessonPlanDirty || lessonSessionDirty || pastCorrectionDirty)),
  });
  const handlePageChange = (page: number) => {
    if (totalCount === null || displayRequest.mode !== "class_schedule") return;
    setSearch(displayRequest.search);
    setSubject(displayRequest.subject || ""); setGrade(displayRequest.grade || "");
    setTeacher(displayRequest.teacher || "");
    return goToPage(page);
  };
  const [editorActorScope, setEditorActorScope] = useState(actorScope);
  if (editorActorScope !== actorScope) {
    setEditorActorScope(actorScope);
    setPeriodRemoval(null);
    periodRemovalFocusRef.current = null;
    lessonMutationLifecycleRef.current?.revoke();
    lessonDesignDetailRevisionRef.current++;

    selectedClassIdRef.current = "";
    lessonPlanDraftRef.current = null;
    lessonPlanSourceKeyRef.current = "";
    lessonPlanBaselineRef.current = null; lessonPlanOwnerRef.current = "";
    legacyDraftOriginRef.current = null;
    lessonPlanSaveRef.current = null; lessonSessionSaveRef.current = null; lessonGenerationRequestRef.current = null;
    normalizedLessonSessionDraftsRef.current = {};
    normalizedPendingCreatesRef.current = {};
    normalizedPendingMakeupPairsRef.current = {};
    normalizedPendingPeriodDraftsRef.current = {};
    setLessonPlanBaseline(null); setNormalizedLessonSessionBaselines({});
    setLessonReadRetryNeeded(false); setIsLessonReadRetrying(false);
    setSelectedClassId(""); setLessonDesignOpen(false);
    setLessonDesignDetail(null); setLessonDesignDetailError(""); setLessonDesignDetailLoading(false);
    setLessonPlanDraft(null);


    setNormalizedLessonSessionDrafts({}); setNormalizedLessonSessionDetailsOpenSessionId("");
    setNormalizedPendingCreates({}); setNormalizedPendingMakeupPairs({}); setNormalizedPendingPeriodDrafts({});
    setNormalizedCustomMonthRanges({});
    setNormalizedMakeupDateDraft({ sessionId: "", date: "" }); setCalendarLiveAnnouncement("");
    setSelectedLessonSessionId(""); setSelectedLessonMonthKeys([]); setFocusedLessonMonthKey("");

    setGenerationPreview(null); setGenerationSaving(false); setIsLessonDesignSaving(false);
    setIsNormalizedLessonSessionSaving(false); setLessonDesignSaveError(""); setLessonDesignSaveNotice("");
    setPastCorrectionOpen(false); setPastCorrectionDirty(false); setPastCorrectionContext(null);
  }
  const data = useMemo(() => {
    const page = (scopedData?.page || {}) as { rows?: Record<string, unknown>[]; hasMore?: boolean };
    const filterOptions = (scopedData?.filterOptions || {}) as {
      subjects?: string[];
      grades?: string[];
      teachers?: string[];
      syncGroups?: Array<{ value: string; label: string }>;
    };
    const catalogs = (scopedData?.catalogs || {}) as {
      teachers?: Record<string, unknown>[];
      classrooms?: Record<string, unknown>[];
    };
    const classes = (Array.isArray(page.rows) ? page.rows : []).map((row): Record<string, unknown> => ({
      ...row,
      teacher: row.teacherName,
      term_id: row.termId,
    }));
    const syncGroups = (Array.isArray(filterOptions.syncGroups) ? filterOptions.syncGroups : []).map((option) => ({
      id: option.value,
      name: option.label,
    }));
    const syncGroupMembers = classes
      .filter((classItem) => text(classItem.syncGroupId))
      .map((classItem, index) => ({
        classId: text(classItem.id),
        groupId: text(classItem.syncGroupId),
        sortOrder: index,
      }));
    return {
      classes,
      textbooks: [] as Record<string, unknown>[],
      progressLogs: [] as Record<string, unknown>[],
      syncGroups,
      syncGroupMembers,
      syncGroupCounts: (scopedData?.syncGroupCounts || []) as { groupId: string; memberCount: number; representativeClassId: string }[],
      teacherCatalogs: Array.isArray(catalogs.teachers) ? catalogs.teachers : [],
      classroomCatalogs: Array.isArray(catalogs.classrooms) ? catalogs.classrooms : [],
      page,
      stats: (scopedData?.stats || { total: 0, active: 0, draft: 0 }) as {
        total?: number;
        active?: number;
        draft?: number;
      },
      filterOptions,
    };
  }, [scopedData]);

  useEffect(() => {
    const mutationLifecycle = lessonMutationLifecycleRef.current;
    const revision = lessonDesignDetailRevisionRef.current + 1;
    lessonDesignDetailRevisionRef.current = revision;
    setIsLessonDesignSaving(false);
    setIsNormalizedLessonSessionSaving(false);
    setGenerationSaving(false);
    setGenerationPreview(null);
    setLessonDesignSaveError("");
    setLessonDesignSaveNotice("");
    if (!actorScope || !isLessonDesignRouteActive || !requestedClassId) {
      mutationLifecycle?.revoke();
      setLessonDesignDetail(null);
      setLessonDesignDetailError("");
      setLessonDesignDetailLoading(false);
      return () => {
        mutationLifecycle?.revoke();
      };
    }
    mutationLifecycle?.enter(requestedClassId);

    setLessonDesignDetail((current) =>
      text((current?.classItem as Record<string, unknown> | undefined)?.id) === requestedClassId ? current : null,
    );
    setLessonDesignDetailError("");
    setLessonDesignDetailLoading(true);
    void loadClassLessonDesignDetail(requestedClassId)
      .then((detail) => {
        if (lessonDesignDetailRevisionRef.current !== revision) return;
        setLessonDesignDetail(detail as Record<string, unknown>);
      })
      .catch((detailError) => {
        if (lessonDesignDetailRevisionRef.current !== revision) return;
        setLessonDesignDetail(null);
        setLessonDesignDetailError(detailError instanceof Error ? detailError.message : "수업 상세를 불러오지 못했습니다.");
      })
      .finally(() => {
        if (lessonDesignDetailRevisionRef.current === revision) setLessonDesignDetailLoading(false);
      });
    return () => {
      mutationLifecycle?.revoke();
    };
  }, [actorScope, isLessonDesignRouteActive, loadClassLessonDesignDetail, requestedClassId, setLessonDesignSaveError]);

  useLayoutEffect(() => {
    const scrollTop = pendingLessonDesignDialogScrollTopRef.current;
    if (typeof scrollTop !== "number" || !Number.isFinite(scrollTop) || typeof document === "undefined") {
      return;
    }

    const dialogScroller = document.querySelector('[data-testid="lesson-design-dialog-scroll"]') as HTMLElement | null;
    const restoreScrollTop = () => {
      dialogScroller?.scrollTo({ top: scrollTop, behavior: "auto" });
    };
    restoreScrollTop();

    if (typeof window === "undefined") {
      pendingLessonDesignDialogScrollTopRef.current = null;
      return;
    }

    let secondAnimationFrameId: number | null = null;
    let thirdAnimationFrameId: number | null = null;
    const firstAnimationFrameId = window.requestAnimationFrame(() => {
      restoreScrollTop();
      secondAnimationFrameId = window.requestAnimationFrame(() => {
        restoreScrollTop();
        thirdAnimationFrameId = window.requestAnimationFrame(() => {
          restoreScrollTop();
          if (pendingLessonDesignDialogScrollTopRef.current === scrollTop) {
            pendingLessonDesignDialogScrollTopRef.current = null;
          }
        });
      });
    });

    return () => {
      window.cancelAnimationFrame(firstAnimationFrameId);
      if (secondAnimationFrameId !== null) {
        window.cancelAnimationFrame(secondAnimationFrameId);
      }
      if (thirdAnimationFrameId !== null) {
        window.cancelAnimationFrame(thirdAnimationFrameId);
      }
    };
  }, [lessonPlanDraft, selectedLessonSessionId]);

  useLayoutEffect(() => {
    const sessionId = pendingLessonDesignPairSessionIdRef.current;
    if (!sessionId) {
      return;
    }

    pendingLessonDesignPairSessionIdRef.current = "";
    scrollLessonDesignSessionPair(sessionId);

    if (typeof window === "undefined") {
      return;
    }

    const animationFrameId = window.requestAnimationFrame(() => {
      scrollLessonDesignSessionPair(sessionId);
    });
    return () => window.cancelAnimationFrame(animationFrameId);
  }, [lessonDesignPairSyncRequest]);

  const model = useMemo(() => {
    const routeModel = buildClassScheduleRouteModel({
        classes: data.classes,
        textbooks: data.textbooks,
        progressLogs: data.progressLogs,
        classTerms: [],
        syncGroups: data.syncGroups,
        syncGroupMembers: data.syncGroupMembers,
        numbered: true,
        syncGroupCounts: data.syncGroupCounts,
        filters: {},
      });
    return {
      ...routeModel,
      filterOptions: {
        subjects: Array.isArray(data.filterOptions.subjects) ? data.filterOptions.subjects : [],
        grades: Array.isArray(data.filterOptions.grades) ? data.filterOptions.grades : [],
        teachers: Array.isArray(data.filterOptions.teachers) ? data.filterOptions.teachers : [],
      },
    };
  }, [
      data.classes,
      data.filterOptions,
      data.progressLogs,
      data.syncGroupMembers,
      data.syncGroupCounts,
      data.syncGroups,
      data.textbooks,
    ],
  );
  const allRowsModel = model;
  const classScheduleQueryState = useMemo(
    () => ({
      search: displayRequest.mode === "class_schedule" ? displayRequest.search : search,
      subject: displayRequest.mode === "class_schedule" ? displayRequest.subject || "" : subject,
      grade: displayRequest.mode === "class_schedule" ? displayRequest.grade || "" : grade,
      teacher: displayRequest.mode === "class_schedule" ? displayRequest.teacher || "" : teacher,
      page: displayedPage,
    }),
    [displayRequest, displayedPage, grade, search, subject, teacher],
  );
  const classScheduleReturnPath = useMemo(
    () => buildClassScheduleListHref("/admin/class-schedule", searchParamString, classScheduleQueryState),
    [classScheduleQueryState, searchParamString],
  );

  useEffect(() => {
    if (isLessonDesignPage || searchParams.get("lessonDesign") === "1") return;
    if (loading || !dataMatchesCurrentScope) return;
    let current = true;
    queueMicrotask(() => {
      if (!current || window.location.pathname !== pathname) return;
      const liveQuery = window.location.search.replace(/^\?/, "");
      const nextHref = buildClassScheduleListHref(pathname, liveQuery, classScheduleQueryState);
      const currentHref = liveQuery ? `${pathname}?${liveQuery}` : pathname;
      if (nextHref === currentHref) return;
      setWrittenQuery(nextHref.split("?")[1] || "");
      router.replace(nextHref, { scroll: false });
    });
    return () => { current = false; };
  }, [classScheduleQueryState, dataMatchesCurrentScope, isLessonDesignPage, loading, pathname, router, searchParamString, searchParams]);

  const rememberClassScheduleListPosition = useCallback(() => {
    if (typeof window === "undefined") return;
    const viewport = classScheduleListRef.current?.querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]');
    window.sessionStorage.setItem(
      getClassScheduleScrollStorageKey(classScheduleReturnPath),
      JSON.stringify({
        pageY: window.scrollY,
        listY: viewport?.scrollTop || 0,
      }),
    );
  }, [classScheduleReturnPath]);

  const openClassScheduleOfficialDetail = useCallback(
    (row: Record<string, unknown>) => {
      requestNavigation(() => {
        rememberClassScheduleListPosition();
        selectedClassIdRef.current = text(row.id);
        lessonMutationLifecycleRef.current?.revoke();
        setSelectedClassId(text(row.id));
        router.push(buildOfficialClassScheduleDetailHref(row, classScheduleReturnPath));
      });
    },
    [classScheduleReturnPath, rememberClassScheduleListPosition, requestNavigation, router],
  );

  const handleClassScheduleRowKeyDown = useCallback(
    (event: KeyboardEvent<HTMLElement>, row: Record<string, unknown>) => {
      if (event.key !== "Enter" && event.key !== " ") {
        return;
      }

      event.preventDefault();
      openClassScheduleOfficialDetail(row);
    },
    [openClassScheduleOfficialDetail],
  );

  useEffect(() => {
    if (typeof window === "undefined" || loading || isLessonDesignPage) return undefined;
    const savedScroll = parseStoredClassScheduleScroll(
      window.sessionStorage.getItem(getClassScheduleScrollStorageKey(classScheduleReturnPath)),
    );
    if (!savedScroll) return undefined;

    const restoreScroll = () => {
      const viewport = classScheduleListRef.current?.querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]');
      if (savedScroll.pageY > 0) {
        window.scrollTo({ top: savedScroll.pageY });
      }
      if (viewport && savedScroll.listY > 0) {
        viewport.scrollTop = savedScroll.listY;
      }
    };

    const firstFrame = window.requestAnimationFrame(() => {
      restoreScroll();
      window.requestAnimationFrame(restoreScroll);
    });
    return () => window.cancelAnimationFrame(firstFrame);
  }, [classScheduleReturnPath, isLessonDesignPage, loading, model.rows.length]);

  useEffect(() => {
    if (isLessonDesignRouteActive) return;
    if (model.rows.length === 0) {
      setSelectedClassId((current) => {
        if (current && allRowsModel.rows.some((row) => row.id === current)) {
          selectedClassIdRef.current = current;
          return current;
        }
        const next = allRowsModel.rows[0]?.id || "";
        selectedClassIdRef.current = next;
        return next;
      });
      return;
    }

    setSelectedClassId((current) => {
      if (
        current &&
        (model.rows.some((row) => row.id === current) ||
          allRowsModel.rows.some((row) => row.id === current))
      ) {
        selectedClassIdRef.current = current;
        return current;
      }
      const next = model.rows.find((row) => row.warningText)?.id || model.rows[0]?.id || "";
      selectedClassIdRef.current = next;
      return next;
    });
  }, [allRowsModel.rows, isLessonDesignRouteActive, model.rows]);

  const rowSnapshotById = useMemo(
    () =>
      new Map(
        model.rows.map((row) => [
          row.id,
          buildSelectedRowSnapshot(row, data.textbooks),
        ]),
      ),
    [data.textbooks, model.rows],
  );

  const exactLessonDesignRow = useMemo(
    () => buildClassLessonDesignRow(lessonDesignDetail) as Record<string, unknown> | null,
    [lessonDesignDetail],
  );
  const lessonDesignTextbooks = useMemo(
    () => Array.isArray(lessonDesignDetail?.textbooks)
      ? lessonDesignDetail.textbooks as Record<string, unknown>[]
      : [],
    [lessonDesignDetail],
  );
  const lessonDesignEditorTextbooks = lessonDesignTextbooks;
  const lessonDesignTeacherCatalogs = useMemo(
    () => Array.isArray(lessonDesignDetail?.teacherCatalogs)
      ? lessonDesignDetail.teacherCatalogs as Record<string, unknown>[]
      : [],
    [lessonDesignDetail],
  );
  const lessonDesignClassroomCatalogs = useMemo(
    () => Array.isArray(lessonDesignDetail?.classroomCatalogs)
      ? lessonDesignDetail.classroomCatalogs as Record<string, unknown>[]
      : [],
    [lessonDesignDetail],
  );

  const selectedRow = useMemo(
    () => isLessonDesignRouteActive
      ? exactLessonDesignRow && resolveRequestedClassRow({
          requestedClassId,
          pageRows: [],
          exactRow: exactLessonDesignRow,
        })
      : model.rows.find((row) => row.id === selectedClassId) ||
        allRowsModel.rows.find((row) => row.id === selectedClassId) ||
        null,
    [allRowsModel.rows, exactLessonDesignRow, isLessonDesignRouteActive, model.rows, requestedClassId, selectedClassId],
  );

  const normalizedScheduleReader = useMemo(() => {
    return createBoundedContinuousScheduleReader({
      runtimeProbe: { probe: probeContinuousScheduleRuntime, reset: resetContinuousScheduleRuntimeProbe },
      async readSchedule(input) {
        return await loadClassScheduleDetail({
          classId: input.classId,
          dateFrom: input.dateFrom,
          dateTo: input.dateTo,
        }) as Record<string, unknown>;
      },
      async loadLegacy(input) {
        return { source: "legacy", classId: input.classId, sessions: [] };
      },
    });
  }, [loadClassScheduleDetail]);
  const rawSavedBillingPeriods = useMemo(() => {
    const classItem = ((selectedRow?.raw || null) as Record<string, unknown> | null)?.classItem as Record<string, unknown> | null;
    const plan = (classItem?.schedulePlan || classItem?.schedule_plan || null) as Record<string, unknown> | null;
    const periods = plan?.billingPeriods ?? plan?.billing_periods;
    return Array.isArray(periods)
      ? (periods as Record<string, unknown>[]).filter((item) => item !== null && typeof item === "object" && !Array.isArray(item))
      : [];
  }, [selectedRow]);
  const normalizedCustomRangesForClass = useMemo(() => {
    const classId = text(selectedRow?.id);
    if (!classId) return {} as Record<string, { startDate: string; endDate: string }>;
    const prefix = `${classId}:`;
    const scoped: Record<string, { startDate: string; endDate: string }> = {};
    for (const [key, value] of Object.entries(normalizedCustomMonthRanges)) {
      if (key.startsWith(prefix)) scoped[key.slice(prefix.length)] = value;
    }
    return scoped;
  }, [normalizedCustomMonthRanges, selectedRow?.id]);
  const isNormalizedStorageHint = useMemo(() => {
    const classItem = ((selectedRow?.raw || null) as Record<string, unknown> | null)?.classItem as Record<string, unknown> | null;
    return text(classItem?.scheduleStorageMode || classItem?.schedule_storage_mode) === "normalized";
  }, [selectedRow]);
  const normalizedPeriodSources = useMemo(
    () => (isNormalizedStorageHint ? rawSavedBillingPeriods : []),
    [isNormalizedStorageHint, rawSavedBillingPeriods],
  );
  const normalizedReadMonthKey = focusedLessonMonthKey || todayInSeoul().slice(0, 7);
  const activeLessonMonthRange = useMemo(
    () => (isNormalizedStorageHint || Boolean(normalizedCustomRangesForClass[normalizedReadMonthKey]))
      ? (resolveNormalizedMonthRange(normalizedReadMonthKey, normalizedPeriodSources, normalizedCustomRangesForClass)
        || (getLessonMonthRange(normalizedReadMonthKey) ? { ...getLessonMonthRange(normalizedReadMonthKey)!, isCustomRange: false } : null))
      : (getLessonMonthRange(normalizedReadMonthKey) ? { ...getLessonMonthRange(normalizedReadMonthKey)!, isCustomRange: false } : null),
    [isNormalizedStorageHint, normalizedCustomRangesForClass, normalizedPeriodSources, normalizedReadMonthKey],
  );
  const normalizedScheduleRead = useContinuousClassSchedule(
    normalizedScheduleReader,
    isLessonDesignRouteActive && selectedRow && activeLessonMonthRange
      ? { classId: selectedRow.id, dateFrom: activeLessonMonthRange.dateFrom, dateTo: activeLessonMonthRange.dateTo, refreshKey: normalizedScheduleRefreshNonce }
      : null,
  );
  const scheduleReadSnapshotRef = useRef<{ owner: string; source: "normalized" | "legacy"; data: Record<string, unknown> | null; range: { dateFrom: string; dateTo: string } | null; monthKey: string; isCustomRange: boolean } | null>(null);
  const scheduleReadOwner = `${actorScope || ""}:${requestedClassId}`;
  const scheduleReadDeniedOwnerRef = useRef("");
  if (scheduleReadSnapshotRef.current?.owner !== scheduleReadOwner && scheduleReadDeniedOwnerRef.current !== scheduleReadOwner) scheduleReadDeniedOwnerRef.current = "";
  if (actorRole === "teacher" && normalizedScheduleRead.status === "ready" && normalizedScheduleRead.value.source === "error"
    && isNumberedPagePermissionError(normalizedScheduleRead.value.error)) {
    scheduleReadSnapshotRef.current = null;
    scheduleReadDeniedOwnerRef.current = scheduleReadOwner;
  }
  if (scheduleReadSnapshotRef.current?.owner !== scheduleReadOwner) scheduleReadSnapshotRef.current = null;
  if (normalizedScheduleRead.status === "ready" && (normalizedScheduleRead.value.source === "normalized" || normalizedScheduleRead.value.source === "legacy")) {
    scheduleReadDeniedOwnerRef.current = "";
    const data = normalizedScheduleRead.value.source === "normalized" ? normalizedScheduleRead.value.data : normalizedScheduleRead.value.effectiveScheduleContext || null;
    // An input change can render once with the preceding ready value. Keep the
    // range and month attached to that response until a new read result is accepted.
    const sameData = scheduleReadSnapshotRef.current?.data === data;
    const range = sameData
      ? scheduleReadSnapshotRef.current!.range
      : (activeLessonMonthRange ? { dateFrom: activeLessonMonthRange.dateFrom, dateTo: activeLessonMonthRange.dateTo } : null);
    const monthKey = sameData ? scheduleReadSnapshotRef.current!.monthKey : normalizedReadMonthKey;
    const isCustomRange = sameData ? scheduleReadSnapshotRef.current!.isCustomRange : Boolean(activeLessonMonthRange?.isCustomRange);
    scheduleReadSnapshotRef.current = { owner: scheduleReadOwner, source: normalizedScheduleRead.value.source,
      data, range, monthKey, isCustomRange };
  }
  const teacherScheduleReadDenied = actorRole === "teacher" && scheduleReadDeniedOwnerRef.current === scheduleReadOwner;
  const normalizedScheduleData = scheduleReadSnapshotRef.current?.source === "normalized" ? scheduleReadSnapshotRef.current.data : null;
  const normalizedScheduleRange = scheduleReadSnapshotRef.current?.range || null;
  const normalizedLoadedMonth = scheduleReadSnapshotRef.current?.monthKey || null;
  const normalizedLoadedIsCustomRange = Boolean(scheduleReadSnapshotRef.current?.isCustomRange);
  const lessonMonthReadPhase = normalizedScheduleRead.status !== "ready" ? "loading"
    : normalizedScheduleRead.value.source === "error" ? "error" : "ready";
  const isNormalizedLessonSchedule = Boolean(normalizedScheduleData);
  const normalizedReadYear = Number(normalizedReadMonthKey.slice(0, 4));
  const annualLessonSummary = useClassScheduleMonthSummary(loadClassScheduleMonthSummary,
    isLessonDesignRouteActive && actorScope && !teacherScheduleReadDenied && isNormalizedLessonSchedule && selectedRow
      ? { classId: selectedRow.id, year: normalizedReadYear } : null,
    `${normalizedScheduleRefreshNonce}:${monthSummaryRetryNonce}`);
  const legacyEffectiveContext = scheduleReadSnapshotRef.current?.source === "legacy" ? scheduleReadSnapshotRef.current.data : null;
  const refreshSelectedLessonDetail = useCallback(async (mutationToken: { revision: number; classId: string } | null) => {
    if (!mutationToken) return;
    const mutationLifecycle = lessonMutationLifecycleRef.current;
    if (!mutationLifecycle?.isCurrent(mutationToken)) return;
    // The mutation already succeeded. Invalidate reads even if metadata reload fails.
    setNormalizedScheduleRefreshNonce((current) => current + 1);
    const currentDetail = lessonDesignDetail;
    await refreshClassMutationIfCurrent({
      token: mutationToken,
      getCurrentRevision: () => mutationLifecycle.revision,
      getCurrentRequestedClassId: () => mutationLifecycle.requestedClassId,
      loadDetail: async (classId: string) => await loadClassLessonDesignDetail(classId) as Record<string, unknown>,
      commitDetail: async (detail: Record<string, unknown>) => {
        setLessonDesignDetail(detail);
        if (currentDetail && hasClassScheduleListSummaryChange(currentDetail, detail)) {
          await refresh();
        }
      },
    });
  }, [lessonDesignDetail, loadClassLessonDesignDetail, refresh]);
  const lessonScheduleReadReady = normalizedScheduleRead.status === "ready"
    && (normalizedScheduleRead.value.source === "legacy" || normalizedScheduleRead.value.source === "normalized");
  const normalizedGenerationContext = useMemo(() => (
    normalizedScheduleRead.status === "ready" && normalizedScheduleRead.value.source === "normalized" && activeLessonMonthRange
      ? { classId: selectedRow?.id || "", expectedScheduleRevision: Number(normalizedScheduleRead.value.data.scheduleRevision || 0), ...activeLessonMonthRange }
      : null
  ), [activeLessonMonthRange, normalizedScheduleRead, selectedRow?.id]);
  const generationScope = JSON.stringify(normalizedGenerationContext);
  const generationScopeRef = useRef(generationScope);
  generationScopeRef.current = generationScope;
  useEffect(() => { setGenerationPreview(null); }, [generationScope]);
  const selectedRowClassItem = useMemo(
    () => {
      const classItem = ((selectedRow?.raw || null) as Record<string, unknown> | null)?.classItem as Record<string, unknown> | null;
      if (!classItem || !normalizedScheduleData) return classItem;
      return { ...classItem, schedulePlan: mergeNormalizedLessonSessions(
        (classItem.schedulePlan || classItem.schedule_plan || {}) as Record<string, unknown>,
        Array.isArray(normalizedScheduleData.sessions) ? normalizedScheduleData.sessions as Record<string, unknown>[] : [],
      ) };
    },
    [normalizedScheduleData, selectedRow],
  );
  const lessonPlanSourceKey = useMemo(() => {
    const savedPlan = (selectedRowClassItem?.schedulePlan || selectedRowClassItem?.schedule_plan || {}) as Record<string, unknown>;
    const rawTextbookIds = selectedRowClassItem?.textbook_ids || selectedRowClassItem?.textbookIds;
    return JSON.stringify({
      classId: text(selectedRow?.id),
      savedPlan,
      textbookIds: Array.isArray(rawTextbookIds)
        ? rawTextbookIds.map((value) => text(value)).filter(Boolean)
        : [],
    });
  }, [selectedRow?.id, selectedRowClassItem]);
  const lessonPlanDefaults = useMemo(() => {
    const savedPlan = (selectedRowClassItem?.schedulePlan || selectedRowClassItem?.schedule_plan || null) as Record<string, unknown> | null;
    return {
      className:
        text(savedPlan?.className || savedPlan?.class_name || selectedRowClassItem?.className || selectedRow?.title) ||
        "",
      subject: text(savedPlan?.subject || selectedRowClassItem?.subject || selectedRow?.subject) || "영어",
      schedule: text(savedPlan?.schedule || selectedRowClassItem?.schedule || selectedRow?.scheduleLabel) || "",
      startDate: text(selectedRowClassItem?.start_date || selectedRowClassItem?.startDate),
      endDate: text(selectedRowClassItem?.end_date || selectedRowClassItem?.endDate),
      textbooks: [],
      textbookIds: [],
    };
  }, [selectedRow, selectedRowClassItem]);
  const normalizeLessonDraft = useCallback((plan: Record<string, unknown>) => {
    if (!isNormalizedLessonSchedule) return authoredLegacyLessonDraft(plan, lessonPlanDefaults);
    const normalized = normalizeSchedulePlan(scheduleOnlyDraft(plan), { ...lessonPlanDefaults, textbooks: [], textbookIds: [] }) as Record<string, unknown>;
    // Authoritative rows may move off the weekly pattern or share a date.
    return { ...normalized, sessions: (scheduleOnlyDraft(plan).sessions as Record<string, unknown>[]).slice().sort(sortLessonSessionRecords) };
  }, [isNormalizedLessonSchedule, lessonPlanDefaults]);
  const normalizedLessonPlan = useMemo(
    () => (lessonPlanDraft ? normalizeLessonDraft(lessonPlanDraft) : null),
    [lessonPlanDraft, normalizeLessonDraft],
  );
  // Detail controls address a session ID. Calendar controls address a date and
  // must still avoid changing several request-owned slots through one date key.
  const requestOwnedLessonSessionIds = useMemo(() => {
    if (isNormalizedLessonSchedule) return new Set<string>();
    const rows = Array.isArray(normalizedLessonPlan?.sessions) ? normalizedLessonPlan.sessions as Record<string, unknown>[] : [];
    return new Set(rows.filter(isRequestMakeupSession).map(row => text(row.id || row.sessionKey)).filter(Boolean));
  }, [isNormalizedLessonSchedule, normalizedLessonPlan]);
  const requestOwnedLessonDates = useMemo(() => {
    if (isNormalizedLessonSchedule) return new Set<string>();
    const rows = Array.isArray(normalizedLessonPlan?.sessions) ? normalizedLessonPlan.sessions as Record<string, unknown>[] : [];
    return new Set(rows.filter(isRequestMakeupSession).flatMap(row => [text(row.date), text(row.originalDate)]).filter(Boolean));
  }, [isNormalizedLessonSchedule, normalizedLessonPlan]);
  const legacyLessonSnapshotDefaults = useMemo(() => ({
    schedule: text(selectedRowClassItem?.schedule || selectedRow?.scheduleLabel),
    teacher: text(selectedRowClassItem?.teacher || selectedRow?.teacher),
    room: text(selectedRowClassItem?.classroom || selectedRowClassItem?.classroomName || selectedRowClassItem?.room || selectedRowClassItem?.roomName),
    teacherCatalogs: lessonDesignTeacherCatalogs,
    classroomCatalogs: lessonDesignClassroomCatalogs,
  }), [lessonDesignClassroomCatalogs, lessonDesignTeacherCatalogs, selectedRow, selectedRowClassItem]);
  // Version 1 resolves defaults on read. Keep the old snapshot behavior only
  // during a rolling release against a database without the new read contract.
  const buildEditedLessonDraft = useCallback((plan: Record<string, unknown>, previous: Record<string, unknown>) => {
    const normalized = isNormalizedLessonSchedule ? normalizeLessonDraft(plan) : applyAuthoredLegacyLessonEdit(plan, previous, lessonPlanDefaults);
    if (isNormalizedLessonSchedule || legacyEffectiveContext?.version === 1) return normalized;
    // The accepted baseline, rather than the previous in-memory edit, identifies
    // new dates even if an earlier draft was generated before defaults arrived.
    const snapshot = snapshotNewLegacyLessonDetails(normalized, lessonPlanBaselineRef.current || previous, legacyLessonSnapshotDefaults);
    if (snapshot === normalized) return normalized;
    // The rolling-release snapshot helper handles object rows only. Preserve
    // opaque historical elements at their exact original array positions.
    let objectIndex = 0;
    return { ...snapshot, sessions: (normalized.sessions as Record<string, unknown>[] || []).map(row =>
      row !== null && typeof row === "object" && !Array.isArray(row)
        ? (snapshot.sessions as Record<string, unknown>[])[objectIndex++] : row) };
  }, [isNormalizedLessonSchedule, legacyEffectiveContext, legacyLessonSnapshotDefaults, lessonPlanDefaults, normalizeLessonDraft]);
  const lessonPlanForSave = useMemo(
    () => {
      if (!normalizedLessonPlan) return null;
      if (!isNormalizedLessonSchedule) return normalizedLessonPlan;
      const generated = buildSchedulePlanForSave(normalizedLessonPlan, lessonPlanDefaults) as Record<string, unknown>;
      return { ...generated, sessions: normalizedLessonPlan.sessions };
    },
    [isNormalizedLessonSchedule, lessonPlanDefaults, normalizedLessonPlan],
  );
  // Saved ordinals still identify booking/history records. Only the display
  // copy supplies labels; it never becomes a save or record-matching payload.
  const lessonDisplayOrdinals = useMemo(() => {
    const ordinals = new Map<string, number | null>();
    if (lessonPlanForSave && !isNormalizedLessonSchedule) {
      projectMaterializedLessonOrdinals(lessonPlanForSave, { onDerived: (index: number, ordinal: number | null) => {
        const session = (lessonPlanForSave.sessions as Record<string, unknown>[])[index];
        ordinals.set(`${text(session.id || session.session_id)}\u0000${text(session.date || session.session_date)}`, ordinal);
      } });
    }
    return ordinals;
  }, [isNormalizedLessonSchedule, lessonPlanForSave]);
  const lessonDesignSnapshot = useMemo(() => {
    if (teacherScheduleReadDenied) return null;
    if (!normalizedScheduleData || !lessonPlanForSave) {
      // Invalid historical elements are retained in the write; only object rows
      // can be rendered as editable lessons.
      const authoredRows = ((lessonPlanForSave?.sessions || []) as Record<string, unknown>[]).filter(row => row !== null && typeof row === "object" && !Array.isArray(row));
      const displayPlan = lessonPlanForSave && !isNormalizedLessonSchedule
        ? { ...lessonPlanForSave, sessions: (projectLegacyEffectivePlan({ ...lessonPlanForSave, sessions: authoredRows }, legacyEffectiveContext).sessions as Record<string, unknown>[]).map((projected: Record<string, unknown>, index: number) => {
            const raw = authoredRows[index];
            return { ...projected, ...Object.fromEntries(["startTime", "endTime", "teacherCatalogId", "classroomCatalogId", "memo"].filter(key => Object.prototype.hasOwnProperty.call(raw, key)).map(key => [key, raw[key]])) };
          }) } : lessonPlanForSave;
      const snapshot = buildLessonDesignSnapshot(selectedRow, lessonDesignEditorTextbooks, displayPlan);
      if (!snapshot || isNormalizedLessonSchedule) return snapshot;
      return { ...snapshot, sessions: snapshot.sessions.map(session => {
        const key = `${session.id}\u0000${session.dateValue}`;
        if (!lessonDisplayOrdinals.has(key)) return session;
        const displaySessionNumber = lessonDisplayOrdinals.get(key) ?? null;
        return { ...session, displaySessionNumber,
          label: (displaySessionNumber || 0) > 0 ? `${displaySessionNumber}회차`
            : session.scheduleStateLabel !== "정상" ? session.scheduleStateLabel : session.label };
      }) };
    }
    // The normalized calendar displays real rows overlaid with unsaved session drafts,
    // never the legacy planner's predicted dates.
    const teacherNameById = new Map(
      lessonDesignTeacherCatalogs.map((catalog) => [text(catalog.id), text(catalog.name)]),
    );
    const classroomNameById = new Map(
      lessonDesignClassroomCatalogs.map((catalog) => [text(catalog.id), text(catalog.name)]),
    );
    const normalizedSessionsRaw = Array.isArray(normalizedScheduleData.sessions)
      ? (normalizedScheduleData.sessions as Record<string, unknown>[])
      : [];
    const pairMakeupMeta = new Map<string, { makeupDate?: string; originalDate?: string }>();
    const pendingPairEntries = Object.values(normalizedPendingMakeupPairs);
    const pairedSourceIds = new Set(pendingPairEntries.map((pair) => pair.sourceSessionId));
    const syntheticRows: Record<string, unknown>[] = [];
    const normalizedSessionsWithDrafts = normalizedSessionsRaw.map((row) => {
      const id = text(row.id);
      const draft = id ? normalizedLessonSessionDrafts[id] : undefined;
      const linkedSourceId = text(row.makeup_of_session_id || row.makeupOfSessionId);
      const pairForLinked = linkedSourceId ? normalizedPendingMakeupPairs[linkedSourceId] : undefined;
      let nextRow = row;
      if (draft) {
        const teacherName = draft.teacherCatalogId !== undefined
          ? (draft.teacherCatalogId ? teacherNameById.get(draft.teacherCatalogId) || row.teacher_name_snapshot : "")
          : row.teacher_name_snapshot;
        const classroomName = draft.classroomCatalogId !== undefined
          ? (draft.classroomCatalogId ? classroomNameById.get(draft.classroomCatalogId) || row.classroom_name_snapshot : "")
          : row.classroom_name_snapshot;
        nextRow = {
          ...nextRow,
          ...(draft.sessionDate !== undefined ? { session_date: draft.sessionDate } : {}),
          ...(draft.scheduleState !== undefined ? { schedule_state: draft.scheduleState } : {}),
          ...(draft.startTime !== undefined ? { start_time: draft.startTime || "" } : {}),
          ...(draft.endTime !== undefined ? { end_time: draft.endTime || "" } : {}),
          ...(draft.teacherCatalogId !== undefined ? { teacher_catalog_id: draft.teacherCatalogId || "" } : {}),
          ...(draft.classroomCatalogId !== undefined ? { classroom_catalog_id: draft.classroomCatalogId || "" } : {}),
          ...(draft.teacherCatalogId !== undefined ? { teacher_name_snapshot: teacherName } : {}),
          ...(draft.classroomCatalogId !== undefined ? { classroom_name_snapshot: classroomName } : {}),
          ...(draft.memo !== undefined ? { memo: draft.memo } : {}),
          ...(draft.publicNote !== undefined ? { public_note: draft.publicNote } : {}),
          ...(draft.teacherNote !== undefined ? { teacher_note: draft.teacherNote } : {}),
        };
      }
      if (id && pairedSourceIds.has(id)) {
        const pair = normalizedPendingMakeupPairs[id];
        if (pair && pair.makeupDate) {
          nextRow = { ...nextRow, schedule_state: "exception" };
          pairMakeupMeta.set(id, { makeupDate: pair.makeupDate });
        } else if (pair && pair.makeupDate === null) {
          pairMakeupMeta.set(id, { makeupDate: "" });
        }
      }
      if (pairForLinked) {
        if (pairForLinked.makeupDate) {
          const sourceRow = normalizedSessionsRaw.find((candidate) => text(candidate.id) === linkedSourceId);
          nextRow = { ...nextRow, session_date: pairForLinked.makeupDate, schedule_state: "makeup" };
          pairMakeupMeta.set(id, { originalDate: text(sourceRow?.session_date) });
        } else {
          nextRow = { ...nextRow, schedule_state: "skipped" };
          pairMakeupMeta.set(id, { originalDate: "" });
        }
      }
      return nextRow;
    });
    for (const pair of pendingPairEntries) {
      if (!pair.makeupDate) continue;
      const hasLinkedRow = normalizedSessionsRaw.some((row) => text(row.makeup_of_session_id || row.makeupOfSessionId) === pair.sourceSessionId);
      if (hasLinkedRow) continue;
      const sourceRow = normalizedSessionsWithDrafts.find((row) => text(row.id) === pair.sourceSessionId);
      if (!sourceRow) continue;
      const syntheticId = `draft-makeup:${pair.sourceSessionId}`;
      syntheticRows.push({
        id: syntheticId,
        session_key: syntheticId,
        session_date: pair.makeupDate,
        schedule_state: "makeup",
        start_time: sourceRow.start_time || "",
        end_time: sourceRow.end_time || "",
        teacher_catalog_id: sourceRow.teacher_catalog_id || "",
        teacher_name_snapshot: sourceRow.teacher_name_snapshot || "",
        classroom_catalog_id: sourceRow.classroom_catalog_id || "",
        classroom_name_snapshot: sourceRow.classroom_name_snapshot || "",
        origin: "manual",
        makeup_of_session_id: pair.sourceSessionId,
        memo: sourceRow.memo || "",
        public_note: sourceRow.public_note || "",
        teacher_note: sourceRow.teacher_note || "",
        revision: 0,
      });
      pairMakeupMeta.set(syntheticId, { originalDate: text(sourceRow.session_date) });
    }
    for (const create of Object.values(normalizedPendingCreates)) {
      const teacherName = create.teacherCatalogId ? teacherNameById.get(create.teacherCatalogId) || "" : "";
      const classroomName = create.classroomCatalogId ? classroomNameById.get(create.classroomCatalogId) || "" : "";
      syntheticRows.push({
        id: create.id,
        session_key: create.id,
        session_date: create.sessionDate,
        schedule_state: create.makeupDate ? "exception" : create.scheduleState,
        start_time: create.startTime || "",
        end_time: create.endTime || "",
        teacher_catalog_id: create.teacherCatalogId || "",
        teacher_name_snapshot: teacherName,
        classroom_catalog_id: create.classroomCatalogId || "",
        classroom_name_snapshot: classroomName,
        origin: "manual",
        makeup_of_session_id: null,
        memo: create.memo,
        public_note: create.publicNote,
        teacher_note: create.teacherNote,
        revision: 0,
      });
      if (create.makeupDate) {
        pairMakeupMeta.set(create.id, { makeupDate: create.makeupDate });
        const makeupId = `draft-makeup:${create.id}`;
        syntheticRows.push({
          id: makeupId,
          session_key: makeupId,
          session_date: create.makeupDate,
          schedule_state: "makeup",
          start_time: create.startTime || "",
          end_time: create.endTime || "",
          teacher_catalog_id: create.teacherCatalogId || "",
          teacher_name_snapshot: teacherName,
          classroom_catalog_id: create.classroomCatalogId || "",
          classroom_name_snapshot: classroomName,
          origin: "manual",
          makeup_of_session_id: create.id,
          memo: create.memo,
          public_note: create.publicNote,
          teacher_note: create.teacherNote,
          revision: 0,
        });
        pairMakeupMeta.set(makeupId, { originalDate: create.sessionDate });
      }
    }
    const saved = (selectedRowClassItem?.schedulePlan || selectedRowClassItem?.schedule_plan || {}) as Record<string, unknown>;
    const sessionsByKey = new Map<string, Record<string, unknown>>();
    for (const session of [...(saved.sessions as Record<string, unknown>[] || []), ...(lessonPlanForSave.sessions as Record<string, unknown>[] || [])]) {
      const key = text(session.sessionKey || session.session_key || session.id);
      sessionsByKey.set(key, { ...session, id: key });
    }
    const mergedDisplayPlan = mergeNormalizedLessonSessions({ ...lessonPlanForSave, sessions: [...sessionsByKey.values()] },
      [...normalizedSessionsWithDrafts, ...syntheticRows]) as Record<string, unknown>;
    const displayPlan = pairMakeupMeta.size > 0
      ? {
          ...mergedDisplayPlan,
          sessions: ((mergedDisplayPlan.sessions as Record<string, unknown>[]) || []).map((session) => {
            const meta = pairMakeupMeta.get(text(session.id));
            return meta ? { ...session, ...meta } : session;
          }),
        }
      : mergedDisplayPlan;
    const periods = [...(displayPlan.billingPeriods as Record<string, unknown>[] || [])];
    const months = new Set([normalizedReadMonthKey, ...(displayPlan.sessions as Record<string, unknown>[] || []).map((session) => text(session.date).slice(0, 7))]);
    for (const month of months) {
      const range = getLessonMonthRange(month);
      if (range && !periods.some((period) => text(period.startDate).slice(0, 7) === month)) {
        periods.push({ id: `normalized-${month}`, label: formatLessonMonthLabel(month), startDate: range.dateFrom, endDate: range.dateTo });
      }
    }
    const snapshot = buildLessonDesignSnapshot(selectedRow, lessonDesignEditorTextbooks, { ...displayPlan, billingPeriods: periods.map((period) => ({ ...period,
      totalSessions: (displayPlan.sessions as Record<string, unknown>[] || []).filter((session) => isDateWithinRange(text(session.date), text(period.startDate), text(period.endDate))).length,
    })) });
    if (!snapshot) return snapshot;
    const ordinals = normalizedLessonDisplayOrdinals(
      displayPlan.sessions as Record<string, unknown>[],
      normalizedScheduleRange,
      { allowCustomPeriodRange: normalizedLoadedIsCustomRange },
    );
    return { ...snapshot, sessions: snapshot.sessions.map(session => {
      const displaySessionNumber = ordinals.get(session.id) ?? null;
      return { ...session, displaySessionNumber, label: displaySessionNumber !== null ? `${displaySessionNumber}회차`
        : session.scheduleStateLabel !== "정상" ? session.scheduleStateLabel : "회차 미정" };
    }) };
  }, [isNormalizedLessonSchedule, legacyEffectiveContext, lessonDesignClassroomCatalogs, lessonDesignEditorTextbooks, lessonDesignTeacherCatalogs, lessonDisplayOrdinals, lessonPlanForSave, normalizedLessonSessionDrafts, normalizedLoadedIsCustomRange, normalizedPendingCreates, normalizedPendingMakeupPairs, normalizedReadMonthKey, normalizedScheduleData, normalizedScheduleRange, selectedRow, selectedRowClassItem, teacherScheduleReadDenied]);
  useEffect(() => {
    const owner = isLessonDesignRouteActive ? requestedClassId : text(selectedRow?.id);
    const ownerChanged = lessonPlanOwnerRef.current !== owner;
    if (ownerChanged) lessonAddedMonthsRef.current.clear();
    if (!selectedRow) {
      // A bounded read can temporarily omit the current row. It does not own the draft.
      if (!ownerChanged && owner) return;
      lessonPlanOwnerRef.current = owner;
      lessonPlanDraftRef.current = null; lessonPlanBaselineRef.current = null;
      legacyDraftOriginRef.current = null;
      lessonPlanSourceKeyRef.current = "";
      setLessonPlanDraft(null); setLessonPlanBaseline(null);
      normalizedLessonSessionDraftsRef.current = {};
      normalizedPendingCreatesRef.current = {};
      normalizedPendingMakeupPairsRef.current = {};
      normalizedPendingPeriodDraftsRef.current = {};
      setNormalizedLessonSessionDrafts({}); setNormalizedLessonSessionBaselines({});
      setNormalizedPendingCreates({}); setNormalizedPendingMakeupPairs({}); setNormalizedPendingPeriodDrafts({});

      return;
    }
    if (!ownerChanged && lessonPlanSourceKeyRef.current === lessonPlanSourceKey) return;
    lessonPlanOwnerRef.current = owner;
    lessonPlanSourceKeyRef.current = lessonPlanSourceKey;
    const savedPlan = (selectedRowClassItem?.schedulePlan || selectedRowClassItem?.schedule_plan || {}) as Record<string, unknown>;
    if (!ownerChanged && lessonPlanBaselineRef.current
      && !lessonDraftEqual(lessonPlanDraftRef.current, lessonPlanBaselineRef.current)) {
      if (isNormalizedLessonSchedule && lessonPlanDraftRef.current) {
        const addReadContext = (plan: Record<string, unknown>) => {
          const periods = plan.billingPeriods as Record<string, unknown>[] || [];
          const sessions = plan.sessions as Record<string, unknown>[] || [];
          const newPeriods = (savedPlan.billingPeriods as Record<string, unknown>[] || []).filter((period) => !periods.some((current) => text(current.id) === text(period.id)));
          const newSessions = (savedPlan.sessions as Record<string, unknown>[] || []).filter((session) => !sessions.some((current) => text(current.id) === text(session.id)));
          if (!newPeriods.length && !newSessions.length) return plan;
          return normalizeLessonDraft({ ...plan, billingPeriods: [...periods, ...newPeriods], sessions: [...sessions, ...newSessions] });
        };
        const draft = addReadContext(lessonPlanDraftRef.current), baseline = addReadContext(lessonPlanBaselineRef.current);
        lessonPlanDraftRef.current = draft; setLessonPlanDraft(draft);
        lessonPlanBaselineRef.current = baseline; setLessonPlanBaseline(baseline);
      }
      return;
    }
    const normalizedSavedPlan = normalizeLessonDraft(savedPlan);
    legacyDraftOriginRef.current = { expected: savedPlan, editor: createLegacyPeriodEditor() };
    setLessonPlanDraft(normalizedSavedPlan); setLessonPlanBaseline(normalizedSavedPlan);
    lessonPlanDraftRef.current = normalizedSavedPlan; lessonPlanBaselineRef.current = normalizedSavedPlan;
    if (ownerChanged) {
      normalizedLessonSessionDraftsRef.current = {};
      normalizedPendingCreatesRef.current = {};
      normalizedPendingMakeupPairsRef.current = {};
      normalizedPendingPeriodDraftsRef.current = {};
      setNormalizedLessonSessionDrafts({}); setNormalizedLessonSessionBaselines({});
      setNormalizedPendingCreates({}); setNormalizedPendingMakeupPairs({}); setNormalizedPendingPeriodDrafts({});
      setNormalizedCustomMonthRanges({});

      lessonPlanSaveRef.current = null; lessonSessionSaveRef.current = null; lessonGenerationRequestRef.current = null;
      setLessonReadRetryNeeded(false); setIsLessonReadRetrying(false);
      setLegacyLessonValidationDate("");
      setLessonDesignSaveError(""); setLessonDesignSaveNotice("");
    }
  }, [isLessonDesignRouteActive, isNormalizedLessonSchedule, lessonPlanDefaults, lessonPlanSourceKey, normalizeLessonDraft, requestedClassId, selectedRow, selectedRowClassItem, setLessonDesignSaveError]);

  useEffect(() => {
    lessonPlanDraftRef.current = lessonPlanDraft;
  }, [lessonPlanDraft]);

  useEffect(() => {
    if (!lessonDesignSnapshot) {
      setSelectedLessonMonthKeys([]);
      setFocusedLessonMonthKey("");
      setSelectedLessonPeriodId("all");
      setSelectedLessonScheduleState("all");

      return;
    }

    setSelectedLessonMonthKeys((current) => {
      const normalizedCurrent = normalizeSelectedLessonMonthKeys(
        current,
        lessonDesignSnapshot.monthSummaries,
      );
      if (normalizedCurrent.length > 0 || lessonDesignSnapshot.monthSummaries.length === 0) {
        return normalizedCurrent;
      }
      return getDefaultLessonMonthKeys(lessonDesignSnapshot.monthSummaries);
    });

    setFocusedLessonMonthKey((current) => {
      // Legacy metadata can arrive before the authoritative schedule read. Do
      // not let its earliest month replace the month that is being requested.
      if (!lessonScheduleReadReady) return current;
      if (isNormalizedLessonSchedule && /^\d{4}-\d{2}$/.test(current)) return current;
      if (isNormalizedLessonSchedule) return normalizedReadMonthKey;
      const normalizedCurrent = normalizeSelectedLessonMonthKeys(
        current ? [current] : [],
        lessonDesignSnapshot.monthSummaries,
        { fallbackToDefault: false },
      );
      return normalizedCurrent[0] || getDefaultLessonMonthKeys(lessonDesignSnapshot.monthSummaries)[0] || "";
    });

    setSelectedLessonPeriodId((current) => {
      if (current === "all") {
        return current;
      }
      if (lessonDesignSnapshot.billingPeriods.some((period) => period.id === current)) {
        return current;
      }
      return lessonDesignSnapshot.billingPeriods[0]?.id || "all";
    });
  }, [isNormalizedLessonSchedule, lessonDesignSnapshot, lessonScheduleReadReady, normalizedReadMonthKey]);

  const filteredLessonSessions = useMemo(() => {
    const sessions = uniqueLessonSessionsByIdentity(lessonDesignSnapshot?.sessions || []);

    return sessions.filter((session) => {
      if (
        isNormalizedLessonSchedule &&
        session.scheduleState === "skipped" &&
        !Object.prototype.hasOwnProperty.call(normalizedLessonSessionDrafts, session.id)
      ) {
        return false;
      }
      const matchesPeriod = selectedLessonPeriodId === "all" || session.periodId === selectedLessonPeriodId;
      const matchesScheduleState =
        selectedLessonScheduleState === "all" || session.scheduleState === selectedLessonScheduleState;

      return matchesPeriod && matchesScheduleState;
    });
  }, [
    isNormalizedLessonSchedule,
    lessonDesignSnapshot,
    normalizedLessonSessionDrafts,
    selectedLessonPeriodId,
    selectedLessonScheduleState,
  ]);

  const lessonSidebarPeriods = useMemo(() => isNormalizedLessonSchedule
    ? classScheduleYearMonths(normalizedReadYear)
      .map((period) => {
        const resolved = resolveNormalizedMonthRange(period.month, normalizedPeriodSources, normalizedCustomRangesForClass);
        const startDate = resolved?.dateFrom || period.startDate;
        const endDate = resolved?.dateTo || period.endDate;
        return {
          ...period,
          monthKey: period.month,
          startDate,
          endDate,
          isCustomRange: Boolean(resolved?.isCustomRange),
          label: formatLessonMonthLabel(period.month),
          rangeLabel: formatScheduleRange(startDate, endDate),
        };
      })
    : lessonDesignSnapshot?.billingPeriods || [],
  [isNormalizedLessonSchedule, lessonDesignSnapshot, normalizedCustomRangesForClass, normalizedPeriodSources, normalizedReadYear]);
  const authoredPeriods = Array.isArray(lessonPlanDraft?.billingPeriods) ? lessonPlanDraft.billingPeriods : lessonSidebarPeriods;
  const lockedPeriodIds = useMemo(() => isNormalizedLessonSchedule ? new Set<string>() : lockedLegacyPeriodIds(authoredPeriods),
    [authoredPeriods, isNormalizedLessonSchedule]);
  const isReadOnlyLessonDate = useCallback((date: string) => requestOwnedLessonDates.has(date) || (lockedPeriodIds.size > 0 && (
    lessonSidebarPeriods.some(period => lockedPeriodIds.has(period.id) && isDateWithinRange(date, period.startDate, period.endDate))
    || Boolean(lessonDesignSnapshot?.sessions.some(session => session.dateValue === date && lockedPeriodIds.has(session.periodId)))
  )), [lessonDesignSnapshot, lessonSidebarPeriods, lockedPeriodIds, requestOwnedLessonDates]);
  const normalizedMonthPending = isNormalizedLessonSchedule && (lessonMonthReadPhase === "loading"
    || (lessonMonthReadPhase === "ready" && (
      normalizedLoadedMonth !== normalizedReadMonthKey
      || (activeLessonMonthRange !== null && normalizedScheduleRange !== null
        && (normalizedScheduleRange.dateFrom !== activeLessonMonthRange.dateFrom
          || normalizedScheduleRange.dateTo !== activeLessonMonthRange.dateTo))
    )));
  const normalizedMonthError = isNormalizedLessonSchedule && lessonMonthReadPhase === "error";
  const lessonMonthFiltersActive = selectedLessonScheduleState !== "all" || selectedLessonPeriodId !== "all";
  const annualLessonCounts = annualLessonSummary.status === "ready" && annualLessonSummary.value.authoritativeSource === "normalized"
    ? new Map(annualLessonSummary.value.months.map(row => [row.month, row.count])) : null;
  const loadedMonthTotal = countNormalizedLessons(lessonDesignSnapshot?.sessions || []);
  const annualLessonSummaryMismatch = Boolean(annualLessonCounts && lessonMonthReadPhase === "ready" && !normalizedMonthPending
    && normalizedLoadedMonth === normalizedReadMonthKey
    && !normalizedLoadedIsCustomRange
    && !lessonSessionDirty
    && annualLessonCounts.get(Number(normalizedLoadedMonth.slice(5, 7))) !== loadedMonthTotal);
  const dirtyNormalizedSessionIds = useMemo(() => {
    const ids = new Set<string>();
    for (const id of dirtyLessonSessions) ids.add(id);
    for (const create of Object.values(normalizedPendingCreates)) {
      ids.add(create.id);
      if (create.makeupDate) ids.add(`draft-makeup:${create.id}`);
    }
    for (const pair of Object.values(normalizedPendingMakeupPairs)) {
      ids.add(pair.sourceSessionId);
      if (pair.makeupDate) ids.add(`draft-makeup:${pair.sourceSessionId}`);
    }
    const rawSessions = Array.isArray(normalizedScheduleData?.sessions)
      ? (normalizedScheduleData.sessions as Record<string, unknown>[])
      : [];
    for (const row of rawSessions) {
      const linkedSourceId = text(row.makeup_of_session_id || row.makeupOfSessionId);
      const id = text(row.id);
      if (linkedSourceId && id && normalizedPendingMakeupPairs[linkedSourceId]) ids.add(id);
    }
    return ids;
  }, [dirtyLessonSessions, normalizedPendingCreates, normalizedPendingMakeupPairs, normalizedScheduleData]);
  const annualLessonSummaryUnavailable = annualLessonSummary.status === "error" || annualLessonSummaryMismatch
    || (annualLessonSummary.status === "ready" && !annualLessonCounts);

  const selectedLessonMonthSummaryMap = useMemo(
    () => new Map((lessonDesignSnapshot?.monthSummaries || []).map((month) => [month.key, month])),
    [lessonDesignSnapshot],
  );
  const defaultActiveLessonMonthKey =
    getDefaultLessonMonthKeys(lessonDesignSnapshot?.monthSummaries || [])[0] ||
    selectedLessonMonthKeys[0] ||
    lessonDesignSnapshot?.monthSummaries[0]?.key ||
    "";
  const activeLessonMonthKey =
    isNormalizedLessonSchedule ? normalizedReadMonthKey : focusedLessonMonthKey && selectedLessonMonthSummaryMap.has(focusedLessonMonthKey)
      ? focusedLessonMonthKey
      : defaultActiveLessonMonthKey;

  const selectedLessonMonthBadges = useMemo<Array<{ key: string; label: string }>>(
    () =>
      selectedLessonMonthKeys.reduce<Array<{ key: string; label: string }>>((result, monthKey) => {
        const matchedMonth = selectedLessonMonthSummaryMap.get(monthKey);
        if (matchedMonth) {
          result.push({ key: matchedMonth.key, label: matchedMonth.label });
        }
        return result;
      }, []),
    [selectedLessonMonthKeys, selectedLessonMonthSummaryMap],
  );
  const lessonScopeSummaryBadges = useMemo<Array<{ key: string; label: string }>>(() => {
    if (!lessonDesignSnapshot) {
      return [];
    }

    const badges: Array<{ key: string; label: string }> = [];
    const allMonthsSelected =
      lessonDesignSnapshot.monthSummaries.length > 0 &&
      selectedLessonMonthKeys.length === lessonDesignSnapshot.monthSummaries.length;

    badges.push({
      key: "months",
      label:
        selectedLessonMonthBadges.length === 0 || allMonthsSelected
          ? "전체 월 범위"
          : `월 ${selectedLessonMonthBadges.map((month) => month.label).join(", ")}`,
    });

    if (selectedLessonPeriodId !== "all") {
      badges.push({
        key: "period",
        label: `생성 구간 ${lessonDesignSnapshot.billingPeriods.find((period) => period.id === selectedLessonPeriodId)?.label || "선택 구간"}`,
      });
    }

    return badges;
  }, [
    lessonDesignSnapshot,
    selectedLessonMonthBadges,
    selectedLessonMonthKeys,
    selectedLessonPeriodId,
  ]);
  const generationCandidates = useMemo(() => (
    generationPreview && Array.isArray(generationPreview.candidates)
      ? (generationPreview.candidates as Record<string, unknown>[]).filter(
        (candidate) => candidate.sessionDate && ["existing", "creatable", "manual-conflict"].includes(text(candidate.status)),
      )
      : []
  ), [generationPreview]);
  const lessonCalendarMonths = useMemo(() => {
    if (isNormalizedLessonSchedule && normalizedLoadedMonth && /^\d{4}-\d{2}$/.test(normalizedLoadedMonth) && filteredLessonSessions.length > 0) {
      const [yearNum, monthNum] = normalizedLoadedMonth.split("-").map(Number);
      const gridCells = buildLessonCalendarCells(yearNum, monthNum - 1);
      const toKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
      const gridStart = toKey(gridCells[0].date);
      const gridEnd = toKey(gridCells[gridCells.length - 1].date);
      const allFitInGrid = filteredLessonSessions.every((session) => {
        const date = text(session.dateValue);
        return Boolean(date && date >= gridStart && date <= gridEnd);
      });
      if (allFitInGrid) {
        const sessionsByDate = new Map<string, typeof filteredLessonSessions>();
        let pendingCount = 0;
        for (const session of filteredLessonSessions) {
          const dateKey = text(session.dateValue);
          const bucket = sessionsByDate.get(dateKey) || [];
          const identity = getLessonSessionIdentity(session as Record<string, unknown>);
          if (bucket.some((existing) => getLessonSessionIdentity(existing as Record<string, unknown>) === identity)) continue;
          bucket.push(session);
          sessionsByDate.set(dateKey, bucket);
          if (session.progressStatus !== "done") pendingCount += 1;
        }
        return [{
          key: normalizedLoadedMonth,
          label: formatLessonMonthLabel(normalizedLoadedMonth),
          year: yearNum,
          month: monthNum - 1,
          activeCount: filteredLessonSessions.length,
          pendingCount,
          sessionsByDate,
        }];
      }
    }
    if (
      isNormalizedLessonSchedule
      && normalizedLoadedMonth
      && /^\d{4}-\d{2}$/.test(normalizedLoadedMonth)
      && filteredLessonSessions.length === 0
      && !lessonMonthFiltersActive
      && generationCandidates.length > 0
    ) {
      const [yearNum, monthNum] = normalizedLoadedMonth.split("-").map(Number);
      const gridCells = buildLessonCalendarCells(yearNum, monthNum - 1);
      const toKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
      const gridStart = toKey(gridCells[0].date);
      const gridEnd = toKey(gridCells[gridCells.length - 1].date);
      const allCandidatesFit = generationCandidates.every((candidate) => {
        const date = text(candidate.sessionDate);
        return Boolean(date && date >= gridStart && date <= gridEnd);
      });
      const previewMonthKeys = allCandidatesFit
        ? [normalizedLoadedMonth]
        : [...new Set(
          generationCandidates
            .map((candidate) => text(candidate.sessionDate).slice(0, 7))
            .filter((monthKey) => /^\d{4}-\d{2}$/.test(monthKey)),
        )].sort();
      return previewMonthKeys.map((monthKey) => {
        const [y, m] = monthKey.split("-").map(Number);
        return {
          key: monthKey,
          label: formatLessonMonthLabel(monthKey),
          year: y,
          month: m - 1,
          activeCount: 0,
          pendingCount: 0,
          sessionsByDate: new Map<string, typeof filteredLessonSessions>(),
        };
      });
    }
    return buildLessonCalendarMonths(filteredLessonSessions);
  }, [filteredLessonSessions, generationCandidates, isNormalizedLessonSchedule, lessonMonthFiltersActive, normalizedLoadedMonth]);


  const normalizedLoadedPeriod = isNormalizedLessonSchedule
    ? lessonSidebarPeriods.find((period) => ("monthKey" in period ? period.monthKey : buildLessonMonthKey(period.startDate)) === normalizedLoadedMonth)
    : undefined;
  const loadedPeriodSessions = useMemo(() => isNormalizedLessonSchedule
    ? filteredLessonSessions.slice().sort(compareLessonSessionsByDate)
    : [], [filteredLessonSessions, isNormalizedLessonSchedule]);

  const [lessonFlowReferenceDate, setLessonFlowReferenceDate] = useState(() => new Date());

  useEffect(() => {
    const nextMidnight = new Date();
    nextMidnight.setHours(24, 0, 0, 0);
    const timeoutId = window.setTimeout(
      () => setLessonFlowReferenceDate(new Date()),
      Math.max(nextMidnight.getTime() - Date.now(), 60_000),
    );

    return () => window.clearTimeout(timeoutId);
  }, [lessonFlowReferenceDate]);

  const focusLessonMonthKey = (monthKey: string) => {
    if (isNormalizedLessonSchedule && lessonSidebarPeriods.some((period) => ("monthKey" in period ? period.monthKey : buildLessonMonthKey(period.startDate)) === monthKey)) {
      if (monthKey !== normalizedReadMonthKey && totalNormalizedDirtyCount > 0) {
        setLessonDesignSaveError(`저장 전 일정 변경 ${totalNormalizedDirtyCount}건이 있습니다. 먼저 일정 저장을 눌러 주세요.`);
        return;
      }
      setFocusedLessonMonthKey(monthKey);
      setSelectedLessonPeriodId("all"); setSelectedLessonScheduleState("all");
      setGenerationPreview(null);
      return;
    }
    const monthSummaries = lessonDesignSnapshot?.monthSummaries || [];
    const focusedMonthKeys = normalizeSelectedLessonMonthKeys(
      [monthKey],
      monthSummaries,
      { fallbackToDefault: false },
    );

    setSelectedLessonMonthKeys(getAllLessonMonthKeys(monthSummaries));
    setFocusedLessonMonthKey(focusedMonthKeys[0] || "");
    setSelectedLessonPeriodId("all");
    setSelectedLessonScheduleState("all");
  };

  const resetLessonDesignFilters = useCallback(
    (mode: "default" | "all" = "default") => {
      if (!lessonDesignSnapshot) {
        return;
      }

      const nextMonthKeys =
        mode === "all"
          ? getAllLessonMonthKeys(lessonDesignSnapshot.monthSummaries)
          : getDefaultLessonMonthKeys(lessonDesignSnapshot.monthSummaries);

      setSelectedLessonMonthKeys(nextMonthKeys);
      setFocusedLessonMonthKey(nextMonthKeys[0] || "");
      setSelectedLessonPeriodId("all");
      setSelectedLessonScheduleState("all");
    },
    [lessonDesignSnapshot],
  );

  const filteredLessonSessionById = useMemo(
    () => new Map(filteredLessonSessions.map((session) => [text(session.id), session])),
    [filteredLessonSessions],
  );
  const lessonDesignSessionById = useMemo(
    () => new Map((lessonDesignSnapshot?.sessions || []).map((session) => [text(session.id), session])),
    [lessonDesignSnapshot],
  );
  const firstPendingLessonSession = useMemo(
    () => filteredLessonSessions.find((session) => session.scheduleState === "active") || filteredLessonSessions[0] || null,
    [filteredLessonSessions],
  );

  useEffect(() => {
    if (!filteredLessonSessions.length) {
      setSelectedLessonSessionId("");
      return;
    }

    setSelectedLessonSessionId((current) => {
      if (current && filteredLessonSessionById.has(current)) {
        return current;
      }
      return firstPendingLessonSession?.id || "";
    });
  }, [filteredLessonSessionById, filteredLessonSessions.length, firstPendingLessonSession]);

  const selectedLessonSession = useMemo(
    () =>
      filteredLessonSessionById.get(selectedLessonSessionId) ||
      filteredLessonSessions[0] ||
      null,
    [filteredLessonSessionById, filteredLessonSessions, selectedLessonSessionId],
  );
  const lastRequestedLessonSessionKeyRef = useRef("");
  const pendingLessonSessionNavigationKeyRef = useRef("");
  const markPendingLessonSessionSelection = useCallback(
    (sessionId: string, row: Record<string, unknown> | null = selectedRow) => {
      const resolvedSessionId = text(sessionId);
      if (!resolvedSessionId) {
        return;
      }

      const nextLessonSessionKey = `${text(row?.id || selectedRow?.id || selectedClassId)}:${resolvedSessionId}`;
      lastRequestedLessonSessionKeyRef.current = nextLessonSessionKey;
      pendingLessonSessionNavigationKeyRef.current = nextLessonSessionKey;
      setSelectedLessonSessionId(resolvedSessionId);

      const targetSession =
        lessonDesignSessionById.get(resolvedSessionId) ||
        filteredLessonSessionById.get(resolvedSessionId) ||
        null;
      const targetDate = text(targetSession?.dateValue);
      if (targetDate) {
        setSelectedLessonCalendarDate(targetDate);
      }
    },
    [filteredLessonSessionById, lessonDesignSessionById, selectedClassId, selectedRow],
  );
  useEffect(() => {
    setLessonCalendarDragSource("");
    setLessonCalendarDropTarget("");
  }, [lessonDesignSnapshot]);
  useEffect(() => {
    setSelectedLessonCalendarDate("");
  }, [selectedClassId]);


  const updateLessonPlanDraft = useCallback(
    (updater: (current: Record<string, unknown>) => Record<string, unknown>) => {
      if (!canEditLessonPlan) return;
      setLessonPlanDraft((current) => {
        const nextBase = (current || {}) as Record<string, unknown>;
        const nextDraft = buildEditedLessonDraft(updater(nextBase), nextBase);
        lessonPlanDraftRef.current = nextDraft;
        return nextDraft;
      });
      setLessonDesignSaveError("");
      setLegacyLessonValidationDate("");
      setLessonDesignSaveNotice("");
    },
    [buildEditedLessonDraft, canEditLessonPlan, setLessonDesignSaveError],
  );
  const buildNextLessonPlanDraft = useCallback(
    (updater: (current: Record<string, unknown>) => Record<string, unknown>) => {
      const nextBase = (lessonPlanDraftRef.current || {}) as Record<string, unknown>;
      return buildEditedLessonDraft(updater(nextBase), nextBase);
    },
    [buildEditedLessonDraft],
  );

  const syncLessonDesignDraftSnapshot = useCallback(
    (
      nextDraft: Record<string, unknown>,
      options: {
        targetDate?: string;
        sourceDate?: string;
        preferScheduleState?: string;
      } = {},
    ) => {
      setLessonPlanDraft(nextDraft);
      lessonPlanDraftRef.current = nextDraft;
      setLessonDesignSaveError("");
      setLessonDesignSaveNotice("");

      const nextPlanForSave = isNormalizedLessonSchedule ? buildSchedulePlanForSave(nextDraft, lessonPlanDefaults) as Record<string, unknown> : nextDraft;
      const nextLessonDesignSnapshot = buildLessonDesignSnapshot(selectedRow, lessonDesignEditorTextbooks, nextPlanForSave);
      const focusTargetDate = text(options.targetDate);
      const focusSourceDate = text(options.sourceDate);
      const nextFocusedSession =
        findLessonDesignSessionByDate(nextLessonDesignSnapshot, focusTargetDate, {
          preferOriginalDate: focusSourceDate,
          preferScheduleState: options.preferScheduleState,
        }) ||
        findLessonDesignSessionByDate(nextLessonDesignSnapshot, focusSourceDate, {
          preferScheduleState: options.preferScheduleState,
        });

      if (nextFocusedSession?.monthKey) {
        setSelectedLessonMonthKeys(getAllLessonMonthKeys(nextLessonDesignSnapshot?.monthSummaries || []));
        setFocusedLessonMonthKey(nextFocusedSession.monthKey);
      }
      setSelectedLessonPeriodId("all");
      setSelectedLessonScheduleState("all");
      if (nextFocusedSession?.id) {
        const nextFocusedDate = text(nextFocusedSession.dateValue) || focusTargetDate || focusSourceDate;
        if (nextFocusedDate) {
          setSelectedLessonCalendarDate(nextFocusedDate);
        }
        markPendingLessonSessionSelection(nextFocusedSession.id);
      }

      return text(nextFocusedSession?.id);
    },
    [isNormalizedLessonSchedule, lessonDesignEditorTextbooks, lessonPlanDefaults, markPendingLessonSessionSelection, selectedRow, setLessonDesignSaveError],
  );
  const selectedLessonSessionDraftDate = resolveLessonSessionDraftDate(selectedLessonSession);
  const selectedLessonSessionDraftStateEntry = useMemo(() => {
    if (!selectedLessonSessionDraftDate || !normalizedLessonPlan) {
      return null;
    }

    const sessionStates = ((normalizedLessonPlan.sessionStates || {}) as Record<string, unknown>) || {};
    return (sessionStates[selectedLessonSessionDraftDate] || null) as Record<string, unknown> | null;
  }, [normalizedLessonPlan, selectedLessonSessionDraftDate]);
  const selectedLessonSessionEditableState = isNormalizedLessonSchedule
    ? getLessonSessionDraftState(selectedLessonSession, selectedLessonSessionDraftStateEntry)
    : selectedLessonSession?.scheduleState || "active";
  const selectedLessonSessionEditableMemo = selectedLessonSession?.memo ?? "";
  const selectedLessonSessionEditableMakeupDate = getLessonSessionDraftMakeupDate(
    selectedLessonSession,
    selectedLessonSessionDraftStateEntry,
  );
  const normalizedLessonSessionDraft = useMemo<SaveClassLessonSessionInput | null>(() => {
    if (!normalizedGenerationContext || !selectedLessonSession) return null;
    // The presentation snapshot uses dateValue and omits concurrency metadata.
    // Build the write contract from the authoritative bounded read instead.
    const source = normalizedScheduleRead.status === "ready" && normalizedScheduleRead.value.source === "normalized"
      ? (normalizedScheduleRead.value.data.sessions as Record<string, unknown>[] || []).find((session) => text(session.id) === selectedLessonSession.id)
      : null;
    if (!source) return null;
    const base = buildNormalizedLessonSessionSaveInput(source) as SaveClassLessonSessionInput;
    if (!base.sessionId) return null;
    return {
      ...base,
      ...(normalizedLessonSessionDrafts[base.sessionId] || {}),
    };
  }, [normalizedGenerationContext, normalizedLessonSessionDrafts, normalizedScheduleRead, selectedLessonSession]);
  useEffect(() => {
    if (normalizedScheduleRead.status !== "ready" || normalizedScheduleRead.value.source !== "normalized") return;
    const sessions = normalizedScheduleRead.value.data.sessions as Record<string, unknown>[] || [];
    const current = normalizedLessonSessionDraftsRef.current;
    const cleanIds = sessions.filter((session) => {
      const id = text(session.id), baseline = normalizedLessonSessionBaselines[id];
      return baseline && current[id] && Number(session.revision) >= baseline.expectedRevision
        && lessonDraftEqual(current[id], baseline);
    }).map((session) => text(session.id));
    if (!cleanIds.length) return;
    const next = { ...current };
    cleanIds.forEach((id) => delete next[id]);
    normalizedLessonSessionDraftsRef.current = next; setNormalizedLessonSessionDrafts(next);
    setNormalizedLessonSessionBaselines((baselines) => {
      const next = { ...baselines }; cleanIds.forEach((id) => delete next[id]); return next;
    });
  }, [normalizedLessonSessionBaselines, normalizedScheduleRead]);
  const teacherCatalogOptions = useMemo(
    () => lessonDesignTeacherCatalogs
      .filter((catalog) => catalog.is_visible !== false)
      .map((catalog) => ({ id: text(catalog.id), name: text(catalog.name) }))
      .filter((catalog) => catalog.id && catalog.name)
      .sort((left, right) => left.name.localeCompare(right.name, "ko")),
    [lessonDesignTeacherCatalogs],
  );
  const classroomCatalogOptions = useMemo(
    () => lessonDesignClassroomCatalogs
      .filter((catalog) => catalog.is_visible !== false)
      .map((catalog) => ({ id: text(catalog.id), name: text(catalog.name) }))
      .filter((catalog) => catalog.id && catalog.name)
      .sort((left, right) => left.name.localeCompare(right.name, "ko")),
    [lessonDesignClassroomCatalogs],
  );
  const updateNormalizedLessonSessionDraftById = useCallback(
    (sessionId: string, patch: Partial<SaveClassLessonSessionInput>) => {
      if (!canEditLessonPlan || !sessionId || normalizedMonthPending) return;
      const source = normalizedScheduleRead.status === "ready" && normalizedScheduleRead.value.source === "normalized"
        ? (normalizedScheduleRead.value.data.sessions as Record<string, unknown>[] || []).find((session) => text(session.id) === sessionId)
        : null;
      if (!source) return;
      const base = buildNormalizedLessonSessionSaveInput(source) as SaveClassLessonSessionInput;
      if (!base.sessionId) return;
      setNormalizedLessonSessionBaselines((current) => current[sessionId] ? current : { ...current, [sessionId]: base });
      const next = {
        ...normalizedLessonSessionDraftsRef.current,
        [sessionId]: { ...base, ...normalizedLessonSessionDraftsRef.current[sessionId], ...patch },
      };
      normalizedLessonSessionDraftsRef.current = next;
      setNormalizedLessonSessionDrafts(next);
      setLessonDesignSaveError(""); setLessonDesignSaveNotice("");
    },
    [canEditLessonPlan, normalizedMonthPending, normalizedScheduleRead, setLessonDesignSaveError],
  );
  const updateNormalizedLessonSessionDraft = useCallback(
    (patch: Partial<SaveClassLessonSessionInput>) => {
      const sessionId = text(normalizedLessonSessionDraft?.sessionId);
      if (!sessionId) return;
      updateNormalizedLessonSessionDraftById(sessionId, patch);
    },
    [normalizedLessonSessionDraft, updateNormalizedLessonSessionDraftById],
  );
  const saveAllNormalizedLessonSessions = useCallback(async () => {
    const classId = text(selectedRow?.id);
    if (!canEditLessonPlan || !supabase || !classId || lessonSessionSaveRef.current || normalizedMonthPending) return;
    if (normalizedScheduleRead.status !== "ready" || normalizedScheduleRead.value.source !== "normalized") return;
    const rawSessions = (normalizedScheduleRead.value.data.sessions as Record<string, unknown>[] || []);
    const pendingPairs = Object.values(normalizedPendingMakeupPairsRef.current);
    const pendingDirtyIds = [...dirtyLessonSessions];
    const pendingCreates = Object.values(normalizedPendingCreatesRef.current);
    const periodPrefix = `${classId}:`;
    const pendingPeriods = Object.entries(normalizedPendingPeriodDraftsRef.current)
      .filter(([key]) => key.startsWith(periodPrefix))
      .map(([, value]) => value);
    if (!pendingPairs.length && !pendingDirtyIds.length && !pendingCreates.length && !pendingPeriods.length) return;
    if (pendingCreates.length > 0 && lessonGenerationRequestRef.current) {
      setLessonDesignSaveError("일정 생성 미리보기·확정이 진행 중입니다. 완료된 뒤 저장해 주세요.");
      return;
    }
    const missingIds = [
      ...pendingDirtyIds,
      ...pendingPairs.map((pair) => pair.sourceSessionId),
    ].filter((sessionId) => !rawSessions.some((session) => text(session.id) === sessionId));
    if (missingIds.length > 0) {
      setLessonDesignSaveError("변경한 일정 중 현재 조회 범위 밖의 항목이 있습니다. 범위를 다시 확인한 뒤 저장해 주세요.");
      return;
    }
    for (const pair of pendingPairs) {
      if (pair.makeupDate === null) continue;
      if (!isValidLessonDate(pair.makeupDate)) {
        setLessonDesignSaveError("보강일을 선택해 주세요.");
        return;
      }
      const sourceRow = rawSessions.find((session) => text(session.id) === pair.sourceSessionId);
      const sourceDate = text(normalizedLessonSessionDraftsRef.current[pair.sourceSessionId]?.sessionDate || sourceRow?.session_date);
      if (pair.makeupDate === sourceDate) {
        setLessonDesignSaveError("보강일은 휴강일과 다른 날짜로 선택해 주세요.");
        return;
      }
    }
    for (const period of pendingPeriods) {
      const validationError = normalizedBillingPeriodError(period.monthKey, period.startDate, period.endDate);
      if (validationError) {
        setLessonDesignSaveError(validationError);
        return;
      }
    }
    const inputs: Array<{ sessionId: string; input: SaveClassLessonSessionInput; submitted: SaveClassLessonSessionInput }> = [];
    for (const sessionId of pendingDirtyIds) {
      const source = rawSessions.find((session) => text(session.id) === sessionId)!;
      const base = buildNormalizedLessonSessionSaveInput(source) as SaveClassLessonSessionInput;
      const merged = { ...base, ...(normalizedLessonSessionDraftsRef.current[sessionId] || {}) };
      const input = buildNormalizedLessonSessionSaveInput({ ...merged, id: sessionId }) as SaveClassLessonSessionInput;
      if (!input.sessionId) continue;
      const validationError = !input.sessionDate ? "수업일을 입력한 뒤 다시 저장해 주세요."
        : Boolean(input.startTime) !== Boolean(input.endTime) ? "시작과 종료 시간을 모두 입력하거나 모두 비워 주세요."
        : getLessonTimeRange(input.startTime || "", input.endTime || "").error;
      if (validationError) {
        markPendingLessonSessionSelection(sessionId);
        setLessonMonthDetailsOpen(true);
        setNormalizedLessonSessionDetailsOpenSessionId(sessionId);
        setLessonDesignSaveError(validationError);
        return;
      }
      inputs.push({ sessionId, input, submitted: merged });
    }
    const client = supabase;
    const mutationToken = lessonMutationLifecycleRef.current?.capture(classId) || null;
    if (!mutationToken) return;
    const submission = Symbol(); lessonSessionSaveRef.current = submission;
    if (pendingCreates.length > 0) manualSessionCreateRef.current = submission;
    setIsNormalizedLessonSessionSaving(true); setLessonDesignSaveError(""); setLessonDesignSaveNotice("");
    let savedCount = 0;
    const committedPeriodKeys: string[] = [];
    let failedPeriodKey = "";
    const expectedScheduleRevision = Number(normalizedScheduleData?.scheduleRevision || 0);
    await runClassMutationWithLifecycle({
      token: mutationToken,
      isCurrent: (token: { revision: number; classId: string }) => lessonMutationLifecycleRef.current?.isCurrent(token) === true,
      mutate: async () => {
        const updatedSourceRevisions = new Map<string, number>();
        const persistedPairExceptionOnly = new Set<string>();
        const pairSourceIdSet = new Set(pendingPairs.map((pair) => pair.sourceSessionId));
        const nonSourceInputs = inputs.filter((item) => !pairSourceIdSet.has(item.sessionId));
        const sourceInputs = inputs.filter((item) => pairSourceIdSet.has(item.sessionId));
        const commitSessionItem = async (item: { sessionId: string; input: SaveClassLessonSessionInput; submitted: SaveClassLessonSessionInput }) => {
          if (!lessonMutationLifecycleRef.current?.isCurrent(mutationToken)) return;
          if (persistedPairExceptionOnly.has(item.sessionId)) return;
          const savedRow = rawSessions.find((session) => text(session.id) === item.sessionId);
          const needsAuthoritativeUnlink = !updatedSourceRevisions.has(item.sessionId)
            && text(savedRow?.schedule_state) === "exception"
            && item.input.scheduleState !== "exception";
          if (needsAuthoritativeUnlink) {
            const { data: linkedData, error: linkedError } = await client
              .from("class_lesson_sessions")
              .select("id,session_date,schedule_state,start_time,end_time,teacher_catalog_id,classroom_catalog_id,memo,public_note,teacher_note,revision,created_at,makeup_of_session_id")
              .eq("makeup_of_session_id", item.sessionId)
              .order("created_at", { ascending: false })
              .order("id", { ascending: false })
              .limit(5)
              .abortSignal(AbortSignal.timeout(8_000))
              .retry(false);
            if (linkedError || !Array.isArray(linkedData)) {
              throw new Error("연결된 보강 정보를 확인하지 못해 저장을 중단했습니다. 다시 시도해 주세요.");
            }
            const existingMakeup = latestLinkedMakeupSession(linkedData as Record<string, unknown>[], item.sessionId);
            if (existingMakeup && text(existingMakeup.schedule_state) === "makeup") {
              const pairInput = {
                sourceSessionId: item.sessionId,
                expectedSourceRevision: item.input.expectedRevision,
                makeupDate: null,
                makeupStartTime: null,
                makeupEndTime: null,
                teacherCatalogId: null,
                classroomCatalogId: null,
                memo: "",
                publicNote: "",
                teacherNote: "",
                reason: item.input.correctionReason,
                expectedMakeup: expectedLinkedMakeupSession(existingMakeup),
              };
              const pairBody = JSON.stringify({ operation: "makeup-pair", input: pairInput });
              if (!normalizedScheduleRequestKeys.current.has(pairBody)) {
                normalizedScheduleRequestKeys.current.set(pairBody, crypto.randomUUID());
              }
              const pairAction = createContinuousScheduleMutationAction({
                createRequestKey: () => normalizedScheduleRequestKeys.current.get(pairBody)!,
                rpc: async (name, parameters) => await invokeContinuousScheduleRpc(client, name, parameters),
              });
              const pairResult = await pairAction.saveMakeupPair(pairInput);
              normalizedScheduleRequestKeys.current.delete(pairBody);
              savedCount += 1;
              const sourceResult = (pairResult as Record<string, unknown>)?.sourceSession as Record<string, unknown> | undefined;
              const newRev = Number(sourceResult?.revision);
              if (Number.isFinite(newRev)) {
                updatedSourceRevisions.set(item.sessionId, newRev);
                if (lessonMutationLifecycleRef.current?.isCurrent(mutationToken)) {
                  setNormalizedLessonSessionBaselines((current) => (
                    current[item.sessionId]
                      ? { ...current, [item.sessionId]: { ...current[item.sessionId], expectedRevision: newRev } }
                      : current
                  ));
                  const currentDrafts = normalizedLessonSessionDraftsRef.current;
                  if (currentDrafts[item.sessionId]) {
                    const nextDrafts = {
                      ...currentDrafts,
                      [item.sessionId]: { ...currentDrafts[item.sessionId], expectedRevision: newRev },
                    };
                    normalizedLessonSessionDraftsRef.current = nextDrafts;
                    setNormalizedLessonSessionDrafts(nextDrafts);
                  }
                }
              }
            }
          }
          const nextInput = updatedSourceRevisions.has(item.sessionId)
            ? { ...item.input, expectedRevision: updatedSourceRevisions.get(item.sessionId)! }
            : item.input;
          const requestBody = JSON.stringify({ operation: "session", input: nextInput });
          if (!normalizedScheduleRequestKeys.current.has(requestBody)) {
            normalizedScheduleRequestKeys.current.set(requestBody, crypto.randomUUID());
          }
          const action = createContinuousScheduleMutationAction({
            createRequestKey: () => normalizedScheduleRequestKeys.current.get(requestBody)!,
            rpc: async (name, parameters) => await invokeContinuousScheduleRpc(client, name, parameters),
          });
          const result = await action.saveSession(nextInput);
          normalizedScheduleRequestKeys.current.delete(requestBody);
          savedCount += 1;
          if (lessonMutationLifecycleRef.current?.isCurrent(mutationToken)) {
            const revision = Number((result as Record<string, unknown>)?.revision);
            const accepted = { ...nextInput, ...(Number.isFinite(revision) ? { expectedRevision: revision } : {}) };
            setNormalizedLessonSessionBaselines((current) => ({ ...current, [item.sessionId]: accepted }));
            const current = normalizedLessonSessionDraftsRef.current;
            const latest = current[item.sessionId];
            const next = {
              ...current,
              [item.sessionId]: {
                ...(latest && !lessonDraftEqual(latest, item.submitted) ? latest : accepted),
                ...(Number.isFinite(revision) ? { expectedRevision: revision } : {}),
              },
            };
            normalizedLessonSessionDraftsRef.current = next;
            setNormalizedLessonSessionDrafts(next);
          }
        };
        // 1. Non-source dirty saved sessions first (including edited linked makeup rows)
        //    so step 2 reads fresh linked details and revisions.
        for (const item of nonSourceInputs) {
          await commitSessionItem(item);
        }
        // 2. Pending makeup pairs (preserving saved linked details with revision CAS).
        for (const pair of pendingPairs) {
          if (!lessonMutationLifecycleRef.current?.isCurrent(mutationToken)) break;
          const savedSourceRow = rawSessions.find((session) => text(session.id) === pair.sourceSessionId)!;
          const savedSource = buildNormalizedLessonSessionSaveInput(savedSourceRow) as SaveClassLessonSessionInput;
          const sourceDraft = { ...savedSource, ...(normalizedLessonSessionDraftsRef.current[pair.sourceSessionId] || {}) };
          const { data: linkedData, error: linkedError } = await client
            .from("class_lesson_sessions")
            .select("id,session_date,schedule_state,start_time,end_time,teacher_catalog_id,classroom_catalog_id,memo,public_note,teacher_note,revision,created_at,makeup_of_session_id")
            .eq("makeup_of_session_id", pair.sourceSessionId)
            .order("created_at", { ascending: false })
            .order("id", { ascending: false })
            .limit(5)
            .abortSignal(AbortSignal.timeout(8_000))
            .retry(false);
          if (linkedError || !Array.isArray(linkedData)) {
            throw new Error("연결된 보강 정보를 확인하지 못해 저장을 중단했습니다. 다시 시도해 주세요.");
          }
          const linkedMakeups = linkedData as Record<string, unknown>[];
          const existingMakeup = latestLinkedMakeupSession(linkedMakeups, pair.sourceSessionId);
          const existingInput = pair.makeupDate && existingMakeup
            ? buildNormalizedLessonSessionSaveInput(existingMakeup) as SaveClassLessonSessionInput
            : null;
          const pairInput = {
            sourceSessionId: pair.sourceSessionId,
            expectedSourceRevision: savedSource.expectedRevision,
            makeupDate: pair.makeupDate,
            makeupStartTime: pair.makeupDate ? (existingInput ? existingInput.startTime : sourceDraft.startTime) : null,
            makeupEndTime: pair.makeupDate ? (existingInput ? existingInput.endTime : sourceDraft.endTime) : null,
            teacherCatalogId: pair.makeupDate ? (existingInput ? existingInput.teacherCatalogId : sourceDraft.teacherCatalogId) : null,
            classroomCatalogId: pair.makeupDate ? (existingInput ? existingInput.classroomCatalogId : sourceDraft.classroomCatalogId) : null,
            memo: pair.makeupDate ? (existingInput ? existingInput.memo : sourceDraft.memo) : "",
            publicNote: pair.makeupDate ? (existingInput ? existingInput.publicNote : sourceDraft.publicNote) : "",
            teacherNote: pair.makeupDate ? (existingInput ? existingInput.teacherNote : sourceDraft.teacherNote) : "",
            reason: sourceDraft.correctionReason,
            expectedMakeup: expectedLinkedMakeupSession(existingMakeup),
          };
          const requestBody = JSON.stringify({ operation: "makeup-pair", input: pairInput });
          if (!normalizedScheduleRequestKeys.current.has(requestBody)) {
            normalizedScheduleRequestKeys.current.set(requestBody, crypto.randomUUID());
          }
          const action = createContinuousScheduleMutationAction({
            createRequestKey: () => normalizedScheduleRequestKeys.current.get(requestBody)!,
            rpc: async (name, parameters) => await invokeContinuousScheduleRpc(client, name, parameters),
          });
          const result = await action.saveMakeupPair(pairInput);
          normalizedScheduleRequestKeys.current.delete(requestBody);
          savedCount += 1;
          const sourceResult = (result as Record<string, unknown>)?.sourceSession as Record<string, unknown> | undefined;
          const newRev = Number(sourceResult?.revision);
          if (Number.isFinite(newRev)) updatedSourceRevisions.set(pair.sourceSessionId, newRev);
          if (lessonMutationLifecycleRef.current?.isCurrent(mutationToken)) {
            const nextPairs = { ...normalizedPendingMakeupPairsRef.current };
            delete nextPairs[pair.sourceSessionId];
            normalizedPendingMakeupPairsRef.current = nextPairs;
            setNormalizedPendingMakeupPairs(nextPairs);
            const currentDraft = normalizedLessonSessionDraftsRef.current[pair.sourceSessionId];
            const onlyExceptionDiff = Boolean(
              pair.makeupDate !== null && currentDraft && currentDraft.scheduleState === "exception"
              && lessonDraftEqual({ ...currentDraft, scheduleState: savedSource.scheduleState }, savedSource),
            );
            if (onlyExceptionDiff) persistedPairExceptionOnly.add(pair.sourceSessionId);
            const acceptedPatch = {
              ...(pair.makeupDate !== null ? { scheduleState: "exception" as const } : {}),
              ...(Number.isFinite(newRev) ? { expectedRevision: newRev } : {}),
            };
            setNormalizedLessonSessionBaselines((current) => {
              const priorSaved = current[pair.sourceSessionId] || savedSource;
              return { ...current, [pair.sourceSessionId]: { ...priorSaved, ...acceptedPatch } };
            });
            const currentDrafts = normalizedLessonSessionDraftsRef.current;
            if (currentDrafts[pair.sourceSessionId]) {
              const nextDrafts = {
                ...currentDrafts,
                [pair.sourceSessionId]: {
                  ...currentDrafts[pair.sourceSessionId],
                  ...(onlyExceptionDiff ? { scheduleState: "exception" as const } : {}),
                  ...(Number.isFinite(newRev) ? { expectedRevision: newRev } : {}),
                },
              };
              normalizedLessonSessionDraftsRef.current = nextDrafts;
              setNormalizedLessonSessionDrafts(nextDrafts);
            }
          }
        }
        // 3. Remaining dirty edits on pair-source sessions (using fresh source revisions from step 2).
        for (const item of sourceInputs) {
          await commitSessionItem(item);
        }
        // 4. Pending manual creates (+ optional dragged makeup pair, transitioned to
        //    pendingPairs before pair RPC runs so partial failure preserves the makeupDate).
        for (const create of pendingCreates) {
          if (!lessonMutationLifecycleRef.current?.isCurrent(mutationToken)) break;
          const createInput = {
            classId,
            expectedScheduleRevision,
            sessionDate: create.sessionDate,
            scheduleState: create.makeupDate ? ("exception" as const) : create.scheduleState,
            startTime: create.startTime,
            endTime: create.endTime,
            teacherCatalogId: create.teacherCatalogId,
            classroomCatalogId: create.classroomCatalogId,
            memo: create.memo,
            publicNote: create.publicNote,
            teacherNote: create.teacherNote,
            reason: null,
          };
          const createBody = JSON.stringify({ operation: "create-session", input: createInput });
          if (!normalizedScheduleRequestKeys.current.has(createBody)) {
            normalizedScheduleRequestKeys.current.set(createBody, crypto.randomUUID());
          }
          const createAction = createContinuousScheduleMutationAction({
            createRequestKey: () => normalizedScheduleRequestKeys.current.get(createBody)!,
            rpc: async (name, parameters) => await invokeContinuousScheduleRpc(client, name, parameters),
          });
          const created = await createAction.createSession(createInput);
          normalizedScheduleRequestKeys.current.delete(createBody);
          savedCount += 1;
          generationPreviewEpochRef.current += 1;
          const createdRow = created as Record<string, unknown> | null;
          const createdId = text(createdRow?.id);
          const createdRev = Number(createdRow?.revision ?? 0);
          if (lessonMutationLifecycleRef.current?.isCurrent(mutationToken)) {
            setGenerationPreview(null);
            const nextCreates = { ...normalizedPendingCreatesRef.current };
            delete nextCreates[create.sessionDate];
            normalizedPendingCreatesRef.current = nextCreates;
            setNormalizedPendingCreates(nextCreates);
            if (create.makeupDate && createdId) {
              const nextPairs = {
                ...normalizedPendingMakeupPairsRef.current,
                [createdId]: { sourceSessionId: createdId, makeupDate: create.makeupDate, hadSavedLinkedMakeup: false },
              };
              normalizedPendingMakeupPairsRef.current = nextPairs;
              setNormalizedPendingMakeupPairs(nextPairs);
            }
          }
          if (create.makeupDate && createdId && lessonMutationLifecycleRef.current?.isCurrent(mutationToken)) {
            const pairInput = {
              sourceSessionId: createdId,
              expectedSourceRevision: createdRev,
              makeupDate: create.makeupDate,
              makeupStartTime: create.startTime,
              makeupEndTime: create.endTime,
              teacherCatalogId: create.teacherCatalogId,
              classroomCatalogId: create.classroomCatalogId,
              memo: create.memo,
              publicNote: create.publicNote,
              teacherNote: create.teacherNote,
              reason: null,
              expectedMakeup: { exists: false as const },
            };
            const pairBody = JSON.stringify({ operation: "makeup-pair", input: pairInput });
            if (!normalizedScheduleRequestKeys.current.has(pairBody)) {
              normalizedScheduleRequestKeys.current.set(pairBody, crypto.randomUUID());
            }
            const pairAction = createContinuousScheduleMutationAction({
              createRequestKey: () => normalizedScheduleRequestKeys.current.get(pairBody)!,
              rpc: async (name, parameters) => await invokeContinuousScheduleRpc(client, name, parameters),
            });
            await pairAction.saveMakeupPair(pairInput);
            normalizedScheduleRequestKeys.current.delete(pairBody);
            if (lessonMutationLifecycleRef.current?.isCurrent(mutationToken)) {
              const nextPairs = { ...normalizedPendingMakeupPairsRef.current };
              delete nextPairs[createdId];
              normalizedPendingMakeupPairsRef.current = nextPairs;
              setNormalizedPendingMakeupPairs(nextPairs);
            }
          }
        }
        // 5. Pending billing period drafts LAST so session retagging revision bumps cannot collide with steps 1–3.
        for (const period of pendingPeriods) {
          if (!lessonMutationLifecycleRef.current?.isCurrent(mutationToken)) break;
          const periodKey = `${classId}:${period.monthKey}`;
          failedPeriodKey = periodKey;
          const savedPeriodId = resolveNormalizedMonthRange(period.monthKey, normalizedPeriodSources)?.periodId || "";
          const savedPeriod = normalizedPeriodSources.find((candidate) => text(candidate.id) === savedPeriodId) || null;
          const periodInput = {
            classId,
            expectedScheduleRevision,
            year: Number(period.monthKey.slice(0, 4)),
            month: Number(period.monthKey.slice(5, 7)),
            startDate: period.startDate,
            endDate: period.endDate,
            label: text(savedPeriod?.label) || null,
            color: text(savedPeriod?.color) || null,
            reason: null,
            expectedPeriod: expectedNormalizedBillingPeriod(period.monthKey, normalizedPeriodSources),
          };
          const periodBody = JSON.stringify({ operation: "billing-period", input: periodInput });
          if (!normalizedScheduleRequestKeys.current.has(periodBody)) {
            normalizedScheduleRequestKeys.current.set(periodBody, crypto.randomUUID());
          }
          const periodAction = createContinuousScheduleMutationAction({
            createRequestKey: () => normalizedScheduleRequestKeys.current.get(periodBody)!,
            rpc: async (name, parameters) => await invokeContinuousScheduleRpc(client, name, parameters),
          });
          await periodAction.saveBillingPeriod(periodInput);
          normalizedScheduleRequestKeys.current.delete(periodBody);
          failedPeriodKey = "";
          committedPeriodKeys.push(periodKey);
          savedCount += 1;
          if (lessonMutationLifecycleRef.current?.isCurrent(mutationToken)) {
            const nextPeriods = { ...normalizedPendingPeriodDraftsRef.current };
            delete nextPeriods[periodKey];
            normalizedPendingPeriodDraftsRef.current = nextPeriods;
            setNormalizedPendingPeriodDrafts(nextPeriods);
          }
        }
        return savedCount;
      },
      afterCommit: async () => await invalidatePublicClassesCacheAfterMutation(client, "schedule"),
      onSuccess: async (_result: unknown, refreshReceipt: { status?: string } | undefined) => {
        const message = savedCount > 1 ? `일정 변경 ${savedCount}건을 저장했습니다.` : "일정 변경을 저장했습니다.";
        setLessonDesignSaveNotice(refreshReceipt?.status === "pending" ? `${message} 공개 수업 캐시 갱신 대기 중입니다.` : message);
        try {
          await refreshSelectedLessonDetail(mutationToken);
          if (committedPeriodKeys.length > 0 && lessonMutationLifecycleRef.current?.isCurrent(mutationToken)) {
            setNormalizedCustomMonthRanges((current) => {
              const next = { ...current };
              for (const key of committedPeriodKeys) delete next[key];
              return next;
            });
          }
        }
        catch {
          if (!lessonMutationLifecycleRef.current?.isCurrent(mutationToken)) return;
          setLessonReadRetryNeeded(true); setLessonDesignSaveError("저장한 일정을 다시 불러오지 못했습니다. 다시 불러오기를 눌러 주세요.");
        }
      },
      onError: async (error: unknown) => {
        if (savedCount > 0) {
          try { await invalidatePublicClassesCacheAfterMutation(client, "schedule"); } catch {}
          setNormalizedScheduleRefreshNonce((current) => current + 1);
        }
        let refreshed = true;
        const errObj = error as { code?: string; message?: string } | null;
        const errMsg = text(errObj?.message);
        const shouldDropPeriodDraft = Boolean(
          failedPeriodKey && (
            errMsg === "class_schedule_stale"
            || errMsg === "class_schedule_not_found"
            || errMsg === "class_schedule_billing_period_overlap"
            || errObj?.code === "P0002"
          ),
        );
        if (shouldDropPeriodDraft && lessonMutationLifecycleRef.current?.isCurrent(mutationToken)) {
          const nextPeriods = { ...normalizedPendingPeriodDraftsRef.current };
          delete nextPeriods[failedPeriodKey];
          normalizedPendingPeriodDraftsRef.current = nextPeriods;
          setNormalizedPendingPeriodDrafts(nextPeriods);
          setNormalizedCustomMonthRanges((current) => {
            const next = { ...current };
            delete next[failedPeriodKey];
            return next;
          });
          try { await refreshSelectedLessonDetail(mutationToken); }
          catch { refreshed = false; }
          if (!lessonMutationLifecycleRef.current?.isCurrent(mutationToken)) return;
          if (!refreshed) setLessonReadRetryNeeded(true);
        }
        const fallback = shouldDropPeriodDraft
          ? (refreshed
            ? "회차 기간을 저장하지 못했습니다. 최신 기간을 다시 불러왔으니 확인 후 다시 시도해 주세요."
            : "회차 기간을 저장하지 못했습니다. 다시 불러오기를 눌러 최신 기간을 확인해 주세요.")
          : "일정 저장 중 오류가 발생했습니다. 남은 입력은 유지되었습니다. 다시 저장해 주세요.";
        setLessonDesignSaveFeedback({
          message: normalizedMutationErrorMessage(error, timetableOperationalErrorMessage(error, fallback)),
          conflicts: parseTimetableOperationalConflictDetails(error),
        });
      },
      onSettled: async () => {
        if (lessonSessionSaveRef.current === submission) lessonSessionSaveRef.current = null;
        if (manualSessionCreateRef.current === submission) manualSessionCreateRef.current = null;
        setIsNormalizedLessonSessionSaving(false);
      },
    });
  }, [canEditLessonPlan, dirtyLessonSessions, markPendingLessonSessionSelection, normalizedMonthPending, normalizedPeriodSources, normalizedScheduleData, normalizedScheduleRead, refreshSelectedLessonDetail, selectedRow?.id, setLessonDesignSaveError]);
  const normalizedRawSessions = useCallback(() => (
    normalizedScheduleRead.status === "ready" && normalizedScheduleRead.value.source === "normalized"
      ? (normalizedScheduleRead.value.data.sessions as Record<string, unknown>[] || [])
      : []
  ), [normalizedScheduleRead]);
  const stageNormalizedUnlinkIfLeavingException = useCallback(
    (sessionId: string, nextState: string, snapshotMakeupDate?: string) => {
      if (!sessionId || nextState === "exception") return;
      const pendingPair = normalizedPendingMakeupPairsRef.current[sessionId];
      const hasSavedLinkedMakeup = Boolean(pendingPair?.hadSavedLinkedMakeup)
        || findLinkedMakeupSessions(normalizedRawSessions(), sessionId)
          .some((row) => text(row.schedule_state) === "makeup")
        || Boolean(snapshotMakeupDate && !pendingPair);
      if (hasSavedLinkedMakeup) {
        const nextPairs = {
          ...normalizedPendingMakeupPairsRef.current,
          [sessionId]: { sourceSessionId: sessionId, makeupDate: null, hadSavedLinkedMakeup: true },
        };
        normalizedPendingMakeupPairsRef.current = nextPairs;
        setNormalizedPendingMakeupPairs(nextPairs);
      } else if (pendingPair) {
        const nextPairs = { ...normalizedPendingMakeupPairsRef.current };
        delete nextPairs[sessionId];
        normalizedPendingMakeupPairsRef.current = nextPairs;
        setNormalizedPendingMakeupPairs(nextPairs);
      }
    },
    [normalizedRawSessions],
  );
  const saveNormalizedLessonSession = useCallback(async () => {
    if (!canEditLessonPlan) return;
    if (!supabase || !normalizedLessonSessionDraft || lessonSessionSaveRef.current) return;
    const client = supabase;
    const input = buildNormalizedLessonSessionSaveInput({ ...normalizedLessonSessionDraft, id: normalizedLessonSessionDraft.sessionId }) as SaveClassLessonSessionInput;
    if (!input.sessionId) return;
    // Only normalized session writes require both times or neither. Legacy rows can inherit them.
    const validationError = !input.sessionDate ? "수업일을 입력한 뒤 다시 저장해 주세요."
      : Boolean(input.startTime) !== Boolean(input.endTime) ? "시작과 종료 시간을 모두 입력하거나 모두 비워 주세요."
      : getLessonTimeRange(input.startTime || "", input.endTime || "").error;
    if (validationError) {
      setNormalizedLessonSessionDetailsOpenSessionId(input.sessionId);
      setLessonDesignSaveError(validationError);
      return;
    }
    const mutationToken = lessonMutationLifecycleRef.current?.capture(selectedRow?.id) || null;
    if (!mutationToken) return;
    const savedSourceRow = normalizedRawSessions().find((row) => text(row.id) === input.sessionId);
    const needsMakeupUnlinkCheck = input.scheduleState !== "exception" && (
      normalizedPendingMakeupPairsRef.current[input.sessionId]?.makeupDate === null
      || text(savedSourceRow?.schedule_state) === "exception"
    );
    const submission = Symbol(); lessonSessionSaveRef.current = submission;
    setIsNormalizedLessonSessionSaving(true); setLessonDesignSaveError(""); setLessonDesignSaveNotice("");
    let sessionInput = input;
    if (needsMakeupUnlinkCheck) {
      try {
        const { data: linkedData, error: linkedError } = await client
          .from("class_lesson_sessions")
          .select("id,session_date,schedule_state,start_time,end_time,teacher_catalog_id,classroom_catalog_id,memo,public_note,teacher_note,revision,created_at,makeup_of_session_id")
          .eq("makeup_of_session_id", input.sessionId)
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .limit(5)
          .abortSignal(AbortSignal.timeout(8_000))
          .retry(false);
        if (linkedError || !Array.isArray(linkedData)) {
          throw new Error("연결된 보강 정보를 확인하지 못해 저장을 중단했습니다. 다시 시도해 주세요.");
        }
        if (!lessonMutationLifecycleRef.current?.isCurrent(mutationToken)) {
          if (lessonSessionSaveRef.current === submission) lessonSessionSaveRef.current = null;
          setIsNormalizedLessonSessionSaving(false);
          return;
        }
        const existingMakeup = latestLinkedMakeupSession(linkedData as Record<string, unknown>[], input.sessionId);
        if (existingMakeup && text(existingMakeup.schedule_state) === "makeup") {
          const pairInput = {
            sourceSessionId: input.sessionId,
            expectedSourceRevision: input.expectedRevision,
            makeupDate: null,
            makeupStartTime: null,
            makeupEndTime: null,
            teacherCatalogId: null,
            classroomCatalogId: null,
            memo: "",
            publicNote: "",
            teacherNote: "",
            reason: input.correctionReason,
            expectedMakeup: expectedLinkedMakeupSession(existingMakeup),
          };
          const pairBody = JSON.stringify({ operation: "makeup-pair", input: pairInput });
          if (!normalizedScheduleRequestKeys.current.has(pairBody)) {
            normalizedScheduleRequestKeys.current.set(pairBody, crypto.randomUUID());
          }
          const pairAction = createContinuousScheduleMutationAction({
            createRequestKey: () => normalizedScheduleRequestKeys.current.get(pairBody)!,
            rpc: async (name, parameters) => await invokeContinuousScheduleRpc(client, name, parameters),
          });
          const pairResult = await pairAction.saveMakeupPair(pairInput);
          normalizedScheduleRequestKeys.current.delete(pairBody);
          const sourceResult = (pairResult as Record<string, unknown>)?.sourceSession as Record<string, unknown> | undefined;
          const newRev = Number(sourceResult?.revision);
          if (Number.isFinite(newRev)) {
            sessionInput = { ...input, expectedRevision: newRev };
          }
          if (!lessonMutationLifecycleRef.current?.isCurrent(mutationToken)) {
            if (lessonSessionSaveRef.current === submission) lessonSessionSaveRef.current = null;
            setIsNormalizedLessonSessionSaving(false);
            return;
          }
          if (Number.isFinite(newRev)) {
            setNormalizedLessonSessionBaselines((current) => (
              current[input.sessionId]
                ? { ...current, [input.sessionId]: { ...current[input.sessionId], expectedRevision: newRev } }
                : current
            ));
            const currentDrafts = normalizedLessonSessionDraftsRef.current;
            if (currentDrafts[input.sessionId]) {
              const nextDrafts = {
                ...currentDrafts,
                [input.sessionId]: { ...currentDrafts[input.sessionId], expectedRevision: newRev },
              };
              normalizedLessonSessionDraftsRef.current = nextDrafts;
              setNormalizedLessonSessionDrafts(nextDrafts);
            }
          }
          const nextPairs = { ...normalizedPendingMakeupPairsRef.current };
          delete nextPairs[input.sessionId];
          normalizedPendingMakeupPairsRef.current = nextPairs;
          setNormalizedPendingMakeupPairs(nextPairs);
        } else if (normalizedPendingMakeupPairsRef.current[input.sessionId]?.makeupDate === null
          && lessonMutationLifecycleRef.current?.isCurrent(mutationToken)) {
          const nextPairs = { ...normalizedPendingMakeupPairsRef.current };
          delete nextPairs[input.sessionId];
          normalizedPendingMakeupPairsRef.current = nextPairs;
          setNormalizedPendingMakeupPairs(nextPairs);
        }
      } catch (error) {
        if (lessonMutationLifecycleRef.current?.isCurrent(mutationToken)) {
          setLessonDesignSaveFeedback({
            message: normalizedMutationErrorMessage(error, timetableOperationalErrorMessage(error, "연결된 보강 정보를 확인하지 못해 저장을 중단했습니다. 다시 시도해 주세요.")),
            conflicts: parseTimetableOperationalConflictDetails(error),
          });
        }
        if (lessonSessionSaveRef.current === submission) lessonSessionSaveRef.current = null;
        setIsNormalizedLessonSessionSaving(false);
        return;
      }
    }
    const requestBody = JSON.stringify({ operation: "session", input: sessionInput });
    if (!normalizedScheduleRequestKeys.current.has(requestBody)) {
      normalizedScheduleRequestKeys.current.set(requestBody, crypto.randomUUID());
    }
    const action = createContinuousScheduleMutationAction({
      createRequestKey: () => normalizedScheduleRequestKeys.current.get(requestBody)!,
      rpc: async (name, parameters) => await invokeContinuousScheduleRpc(client, name, parameters),
    });
    await runClassMutationWithLifecycle({
      token: mutationToken,
      isCurrent: (token: { revision: number; classId: string }) => lessonMutationLifecycleRef.current?.isCurrent(token) === true,
      mutate: async () => {
        const result = await action.saveSession(sessionInput);
        normalizedScheduleRequestKeys.current.delete(requestBody);
        if (lessonMutationLifecycleRef.current?.isCurrent(mutationToken)) {
          const revision = Number((result as Record<string, unknown>)?.revision);
          const accepted = { ...sessionInput, ...(Number.isFinite(revision) ? { expectedRevision: revision } : {}) };
          setNormalizedLessonSessionBaselines((current) => ({ ...current, [input.sessionId]: accepted }));
          const current = normalizedLessonSessionDraftsRef.current;
          // Keep the accepted values visible until the read catches up; preserve newer input.
          const latest = current[input.sessionId];
          const next = { ...current, [input.sessionId]: { ...(latest && !lessonDraftEqual(latest, normalizedLessonSessionDraft) ? latest : accepted),
            ...(Number.isFinite(revision) ? { expectedRevision: revision } : {}) } };
          normalizedLessonSessionDraftsRef.current = next; setNormalizedLessonSessionDrafts(next);
        }
        return result;
      },
      afterCommit: async () => await invalidatePublicClassesCacheAfterMutation(client, "schedule"),
      onSuccess: async (_result: unknown, refreshReceipt: { status?: string } | undefined) => {
        setLessonDesignSaveNotice(refreshReceipt?.status === "pending" ? "일정 변경을 저장했습니다. 공개 수업 캐시 갱신 대기 중입니다." : "일정 변경을 저장했습니다.");
        try { await refreshSelectedLessonDetail(mutationToken); }
        catch {
          if (!lessonMutationLifecycleRef.current?.isCurrent(mutationToken)) return;
          setLessonReadRetryNeeded(true); setLessonDesignSaveError("저장한 일정을 다시 불러오지 못했습니다. 다시 불러오기를 눌러 주세요.");
        }
      },
      onError: async (error: unknown) => setLessonDesignSaveFeedback({
        message: normalizedMutationErrorMessage(error, timetableOperationalErrorMessage(error, "일정 저장 중 오류가 발생했습니다. 입력은 유지되었습니다. 다시 저장해 주세요.")),
        conflicts: parseTimetableOperationalConflictDetails(error),
      }),
      onSettled: async () => {
        if (lessonSessionSaveRef.current === submission) lessonSessionSaveRef.current = null;
        setIsNormalizedLessonSessionSaving(false);
      },
    });
  }, [canEditLessonPlan, normalizedLessonSessionDraft, normalizedRawSessions, refreshSelectedLessonDetail, selectedRow?.id, setLessonDesignSaveError]);
  const handleLessonSessionStateChange = useCallback(
    (session: (typeof selectedLessonSession), nextState: "active" | "exception" | "makeup" | "tbd" | "skipped") => {
      if (!session || requestOwnedLessonSessionIds.has(session.id)) return;
      updateLessonPlanDraft(current => patchAuthoredLegacyLesson(
        nextState !== "exception" ? setAuthoredLegacyMakeupDate(current, session.id, "") : current,
        session.id, { state: nextState, scheduleState: nextState }));
    }, [requestOwnedLessonSessionIds, updateLessonPlanDraft],
  );
  const handleLessonSessionMemoChange = useCallback(
    (session: (typeof selectedLessonSession), nextMemo: string) => {
      if (!session || requestOwnedLessonSessionIds.has(session.id)) return;
      updateLessonPlanDraft(current => patchAuthoredLegacyLesson(current, session.id, { memo: nextMemo }));
    }, [requestOwnedLessonSessionIds, updateLessonPlanDraft],
  );
  const handleLessonSessionMakeupDateDirectChange = useCallback(
    (session: (typeof selectedLessonSession), nextMakeupDate: string) => {
      if (!session || requestOwnedLessonSessionIds.has(session.id)) return;
      updateLessonPlanDraft(current => {
        const source = authoredLegacyMakeupSource(current, session.id);
        return source ? legacyDraftOriginRef.current?.editor.setMakeupDate(current, text(source.id), nextMakeupDate) ?? current : current;
      });
    }, [requestOwnedLessonSessionIds, updateLessonPlanDraft],
  );
  const handleLessonSessionSubstitution = handleLessonSessionMakeupDateDirectChange;
  const handleLessonSessionClearSubstitution = useCallback(
    (session: (typeof selectedLessonSession)) => handleLessonSessionMakeupDateDirectChange(session, ""),
    [handleLessonSessionMakeupDateDirectChange],
  );
  const handleLessonSessionRelease = useCallback(
    (session: (typeof selectedLessonSession)) => {
      if (!canEditLessonPlan || !session || requestOwnedLessonSessionIds.has(session.id)) return;
      if (isNormalizedLessonSchedule) {
        if (session.id.startsWith("draft-create:")) {
          const nextCreates = { ...normalizedPendingCreatesRef.current };
          delete nextCreates[session.dateValue];
          normalizedPendingCreatesRef.current = nextCreates;
          setNormalizedPendingCreates(nextCreates);
          setSelectedLessonCalendarDate(session.dateValue);
          setCalendarLiveAnnouncement(`${session.dateValue} 임시 일정을 해제했습니다.`);
          return;
        }
        stageNormalizedUnlinkIfLeavingException(session.id, "skipped", session.makeupDate);
        updateNormalizedLessonSessionDraftById(session.id, { scheduleState: "skipped" });
        setSelectedLessonCalendarDate(session.dateValue);
        setCalendarLiveAnnouncement(`${session.dateValue} 일정을 해제했습니다. 일정 저장을 눌러 반영해 주세요.`);
        return;
      }
      handleLessonSessionStateChange(session, "skipped");
      setSelectedLessonCalendarDate(session.dateValue);
    }, [canEditLessonPlan, handleLessonSessionStateChange, isNormalizedLessonSchedule, requestOwnedLessonSessionIds, stageNormalizedUnlinkIfLeavingException, updateNormalizedLessonSessionDraftById],
  );
  // PR3 (#413): normalized month ranges, manual sessions and makeup pairs
  // persist through the dedicated RPCs instead of local-only state.
  const hasDirtyNormalizedSessionOutsideRange = useCallback((nextStart: string, nextEnd: string) => {
    const rawRows = normalizedRawSessions();
    const ids = new Set<string>([
      ...dirtyLessonSessions,
      ...Object.keys(normalizedPendingMakeupPairsRef.current),
    ]);
    for (const id of ids) {
      const row = rawRows.find((candidate) => text(candidate.id) === id);
      const savedDate = text(row?.session_date);
      const draftDate = text(normalizedLessonSessionDraftsRef.current[id]?.sessionDate);
      if ((savedDate && (savedDate < nextStart || savedDate > nextEnd))
        || (draftDate && (draftDate < nextStart || draftDate > nextEnd))) {
        return true;
      }
    }
    return false;
  }, [dirtyLessonSessions, normalizedRawSessions]);
  const handleNormalizedMonthRangeChange = useCallback(
    (field: "startDate" | "endDate", value: string) => {
      const classId = text(selectedRow?.id);
      if (!canEditLessonPlan || !isNormalizedLessonSchedule || !classId || !activeLessonMonthRange) return;
      if (lessonSessionSaveRef.current) {
        setLessonDesignSaveError("이전 변경을 저장하고 있습니다. 잠시 후 다시 선택해 주세요.");
        return;
      }
      if (!isValidLessonDate(value)) return;
      const nextStart = field === "startDate" ? value : activeLessonMonthRange.dateFrom;
      const nextEnd = field === "endDate" ? value : activeLessonMonthRange.dateTo;
      if (nextStart === activeLessonMonthRange.dateFrom && nextEnd === activeLessonMonthRange.dateTo) return;
      const validationError = normalizedBillingPeriodError(normalizedReadMonthKey, nextStart, nextEnd);
      if (validationError) {
        setLessonDesignSaveError(validationError);
        return;
      }
      if (hasDirtyNormalizedSessionOutsideRange(nextStart, nextEnd)) {
        setLessonDesignSaveError("저장 전 일정 변경이 있는 날짜가 새 범위 밖에 있습니다. 먼저 일정 저장을 눌러 주세요.");
        return;
      }
      const savedRange = resolveNormalizedMonthRange(normalizedReadMonthKey, normalizedPeriodSources)
        || getLessonMonthRange(normalizedReadMonthKey);
      const key = `${classId}:${normalizedReadMonthKey}`;
      if (savedRange && nextStart === savedRange.dateFrom && nextEnd === savedRange.dateTo) {
        const nextDrafts = { ...normalizedPendingPeriodDraftsRef.current };
        delete nextDrafts[key];
        normalizedPendingPeriodDraftsRef.current = nextDrafts;
        setNormalizedPendingPeriodDrafts(nextDrafts);
        setNormalizedCustomMonthRanges((current) => {
          const next = { ...current };
          delete next[key];
          return next;
        });
      } else {
        const nextDrafts = {
          ...normalizedPendingPeriodDraftsRef.current,
          [key]: { monthKey: normalizedReadMonthKey, startDate: nextStart, endDate: nextEnd },
        };
        normalizedPendingPeriodDraftsRef.current = nextDrafts;
        setNormalizedPendingPeriodDrafts(nextDrafts);
        setNormalizedCustomMonthRanges((current) => ({
          ...current,
          [key]: { startDate: nextStart, endDate: nextEnd },
        }));
      }
      setGenerationPreview(null);
      setLessonDesignSaveError("");
      setLessonDesignSaveNotice("");
    },
    [activeLessonMonthRange, canEditLessonPlan, hasDirtyNormalizedSessionOutsideRange, isNormalizedLessonSchedule, normalizedPeriodSources, normalizedReadMonthKey, selectedRow?.id, setLessonDesignSaveError],
  );
  const handleResetNormalizedMonthRange = useCallback(() => {
    const classId = text(selectedRow?.id);
    const calendarRange = getLessonMonthRange(normalizedReadMonthKey);
    if (!canEditLessonPlan || !isNormalizedLessonSchedule || !classId || !calendarRange || !activeLessonMonthRange || lessonSessionSaveRef.current) return;
    if (hasDirtyNormalizedSessionOutsideRange(calendarRange.dateFrom, calendarRange.dateTo)) {
      setLessonDesignSaveError("저장 전 일정 변경이 있는 날짜가 기본 월 범위 밖에 있습니다. 먼저 일정 저장을 눌러 주세요.");
      return;
    }
    const savedRange = resolveNormalizedMonthRange(normalizedReadMonthKey, normalizedPeriodSources)
      || calendarRange;
    const key = `${classId}:${normalizedReadMonthKey}`;
    if (calendarRange.dateFrom === savedRange.dateFrom && calendarRange.dateTo === savedRange.dateTo) {
      const nextDrafts = { ...normalizedPendingPeriodDraftsRef.current };
      delete nextDrafts[key];
      normalizedPendingPeriodDraftsRef.current = nextDrafts;
      setNormalizedPendingPeriodDrafts(nextDrafts);
      setNormalizedCustomMonthRanges((current) => {
        const next = { ...current };
        delete next[key];
        return next;
      });
    } else {
      const nextDrafts = {
        ...normalizedPendingPeriodDraftsRef.current,
        [key]: { monthKey: normalizedReadMonthKey, startDate: calendarRange.dateFrom, endDate: calendarRange.dateTo },
      };
      normalizedPendingPeriodDraftsRef.current = nextDrafts;
      setNormalizedPendingPeriodDrafts(nextDrafts);
      setNormalizedCustomMonthRanges((current) => ({
        ...current,
        [key]: { startDate: calendarRange.dateFrom, endDate: calendarRange.dateTo },
      }));
    }
    setGenerationPreview(null);
    setLessonDesignSaveError("");
    setLessonDesignSaveNotice("");
  }, [activeLessonMonthRange, canEditLessonPlan, hasDirtyNormalizedSessionOutsideRange, isNormalizedLessonSchedule, normalizedPeriodSources, normalizedReadMonthKey, selectedRow?.id, setLessonDesignSaveError]);
  const saveNormalizedMakeupPair = useCallback(async (makeupDate: string | null) => {
    if (!canEditLessonPlan || !supabase || !normalizedLessonSessionDraft || lessonSessionSaveRef.current) return;
    const draft = normalizedLessonSessionDraft;
    if (makeupDate !== null && !isValidLessonDate(makeupDate)) {
      setLessonDesignSaveError("보강일을 선택해 주세요.");
      return;
    }
    if (makeupDate !== null && makeupDate === draft.sessionDate) {
      setLessonDesignSaveError("보강일은 휴강일과 다른 날짜로 선택해 주세요.");
      return;
    }
    const timeError = Boolean(draft.startTime) !== Boolean(draft.endTime)
      ? "시작과 종료 시간을 모두 입력하거나 모두 비워 주세요."
      : getLessonTimeRange(draft.startTime || "", draft.endTime || "").error;
    if (makeupDate !== null && timeError) {
      setNormalizedLessonSessionDetailsOpenSessionId(draft.sessionId);
      setLessonDesignSaveError(timeError);
      return;
    }
    const client = supabase;
    const mutationToken = lessonMutationLifecycleRef.current?.capture(selectedRow?.id) || null;
    if (!mutationToken) return;
    // Prior saved source values, captured before the pair RPC runs. The
    // pair persists only the source state and revision, so the post-save
    // baseline must come from these saved values, never from a dirty draft.
    const savedSourceRow = normalizedRawSessions().find((row) => text(row.id) === draft.sessionId);
    const savedSource = savedSourceRow
      ? buildNormalizedLessonSessionSaveInput(savedSourceRow) as SaveClassLessonSessionInput
      : null;
    const submission = Symbol(); lessonSessionSaveRef.current = submission;
    setIsNormalizedLessonSessionSaving(true);
    // The linked makeup can sit outside the loaded month range. Read the
    // linked rows directly (authenticated select) so moving or re-pairing
    // preserves that row's saved details instead of resetting them to the
    // source draft. If that read fails, abort rather than risk the RPC
    // reusing an unseen linked row and overwriting its saved details.
    let linkedMakeups: Record<string, unknown>[] = [];
    let linkedMakeupLookupFailed = false;
    try {
      const { data, error } = await client
        .from("class_lesson_sessions")
        .select("id,session_date,schedule_state,start_time,end_time,teacher_catalog_id,classroom_catalog_id,memo,public_note,teacher_note,revision,created_at,makeup_of_session_id")
        .eq("makeup_of_session_id", draft.sessionId)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(5)
        .abortSignal(AbortSignal.timeout(8_000))
        .retry(false);
      if (error || !Array.isArray(data)) linkedMakeupLookupFailed = true;
      else linkedMakeups = data as Record<string, unknown>[];
    } catch { linkedMakeupLookupFailed = true; }
    if (!lessonMutationLifecycleRef.current?.isCurrent(mutationToken)) {
      if (lessonSessionSaveRef.current === submission) lessonSessionSaveRef.current = null;
      setIsNormalizedLessonSessionSaving(false);
      return;
    }
    if (linkedMakeupLookupFailed) {
      if (lessonSessionSaveRef.current === submission) lessonSessionSaveRef.current = null;
      setIsNormalizedLessonSessionSaving(false);
      setLessonDesignSaveError("연결된 보강 정보를 확인하지 못해 저장을 중단했습니다. 다시 시도해 주세요.");
      return;
    }
    if (linkedMakeups.some((row) => dirtyLessonSessions.has(text(row.id)))) {
      if (lessonSessionSaveRef.current === submission) lessonSessionSaveRef.current = null;
      setIsNormalizedLessonSessionSaving(false);
      setLessonDesignSaveError("보강 회차에 저장 전 변경이 있습니다. 먼저 일정 저장을 눌러 주세요.");
      return;
    }
    // The pair RPC reuses the latest linked row in any state (including the
    // skipped row left by unlink), so preserve that row's own saved time,
    // teacher, classroom and notes; only a brand-new pair inherits the
    // source draft.
    const existingMakeup = latestLinkedMakeupSession(linkedMakeups, draft.sessionId);
    const existingInput = makeupDate && existingMakeup
      ? buildNormalizedLessonSessionSaveInput(existingMakeup) as SaveClassLessonSessionInput
      : null;
    const input = {
      sourceSessionId: draft.sessionId,
      expectedSourceRevision: draft.expectedRevision,
      makeupDate,
      makeupStartTime: makeupDate ? (existingInput ? existingInput.startTime : draft.startTime) : null,
      makeupEndTime: makeupDate ? (existingInput ? existingInput.endTime : draft.endTime) : null,
      teacherCatalogId: makeupDate ? (existingInput ? existingInput.teacherCatalogId : draft.teacherCatalogId) : null,
      classroomCatalogId: makeupDate ? (existingInput ? existingInput.classroomCatalogId : draft.classroomCatalogId) : null,
      memo: makeupDate ? (existingInput ? existingInput.memo : draft.memo) : "",
      publicNote: makeupDate ? (existingInput ? existingInput.publicNote : draft.publicNote) : "",
      teacherNote: makeupDate ? (existingInput ? existingInput.teacherNote : draft.teacherNote) : "",
      reason: draft.correctionReason,
      expectedMakeup: expectedLinkedMakeupSession(existingMakeup),
    };
    setLessonDesignSaveError(""); setLessonDesignSaveNotice("");
    const requestBody = JSON.stringify({ operation: "makeup-pair", input });
    if (!normalizedScheduleRequestKeys.current.has(requestBody)) normalizedScheduleRequestKeys.current.set(requestBody, crypto.randomUUID());
    const action = createContinuousScheduleMutationAction({ createRequestKey: () => normalizedScheduleRequestKeys.current.get(requestBody)!, rpc: async (name, parameters) => await invokeContinuousScheduleRpc(client, name, parameters) });
    await runClassMutationWithLifecycle({
      token: mutationToken,
      isCurrent: (token: { revision: number; classId: string }) => lessonMutationLifecycleRef.current?.isCurrent(token) === true,
      mutate: async () => {
        const result = await action.saveMakeupPair(input);
        normalizedScheduleRequestKeys.current.delete(requestBody);
        if (lessonMutationLifecycleRef.current?.isCurrent(mutationToken)) {
          // The pair RPC advances only the source revision and forces the
          // exception state; other unsaved source edits stay dirty on top.
          const source = (result as Record<string, unknown>)?.sourceSession as Record<string, unknown> | undefined;
          const revision = Number(source?.revision);
          const accepted = {
            scheduleState: "exception" as const,
            ...(Number.isFinite(revision) ? { expectedRevision: revision } : {}),
          };
          setNormalizedLessonSessionBaselines((current) => {
            const priorSaved = current[draft.sessionId] || savedSource;
            if (!priorSaved) return current;
            return {
              ...current,
              [draft.sessionId]: { ...priorSaved, ...accepted },
            };
          });
          const current = normalizedLessonSessionDraftsRef.current;
          const next = {
            ...current,
            [draft.sessionId]: { ...(current[draft.sessionId] || draft), ...accepted },
          };
          normalizedLessonSessionDraftsRef.current = next;
          setNormalizedLessonSessionDrafts(next);
          // Drop the date override so the picker re-derives from refreshed
          // authoritative rows instead of pinning a stale saved date.
          setNormalizedMakeupDateDraft({ sessionId: "", date: "" });
        }
        return result;
      },
      afterCommit: async () => await invalidatePublicClassesCacheAfterMutation(client, "schedule"),
      onSuccess: async (_result: unknown, refreshReceipt: { status?: string } | undefined) => {
        const saved = makeupDate ? `휴강 후 ${makeupDate} 보강으로 저장했습니다.` : "보강을 해제했습니다.";
        setLessonDesignSaveNotice(refreshReceipt?.status === "pending" ? `${saved} 공개 수업 캐시 갱신 대기 중입니다.` : saved);
        setCalendarLiveAnnouncement(saved);
        try { await refreshSelectedLessonDetail(mutationToken); }
        catch {
          if (!lessonMutationLifecycleRef.current?.isCurrent(mutationToken)) return;
          setLessonReadRetryNeeded(true); setLessonDesignSaveError("저장한 휴보강을 다시 불러오지 못했습니다. 다시 불러오기를 눌러 주세요.");
        }
      },
      onError: async (error: unknown) => {
        setLessonDesignSaveFeedback({
          message: normalizedMutationErrorMessage(error, "휴보강을 저장하지 못했습니다. 입력은 유지되었습니다. 다시 저장해 주세요."),
          conflicts: parseTimetableOperationalConflictDetails(error),
        });
      },
      onSettled: async () => {
        if (lessonSessionSaveRef.current === submission) lessonSessionSaveRef.current = null;
        setIsNormalizedLessonSessionSaving(false);
      },
    });
  }, [canEditLessonPlan, dirtyLessonSessions, normalizedLessonSessionDraft, normalizedRawSessions, refreshSelectedLessonDetail, selectedRow?.id, setLessonDesignSaveError]);
  const handleLessonCalendarToggle = useCallback(
    (dateKey: string, meta: { hasSession: boolean; hasBaseSession: boolean; isMakeup: boolean }) => {
      if (!canEditLessonPlan || !lessonScheduleReadReady || !dateKey || isReadOnlyLessonDate(dateKey) || meta.isMakeup) {
        return;
      }

      const pointerScrollTop = pendingLessonDesignCalendarPointerScrollTopRef.current;
      pendingLessonDesignCalendarPointerScrollTopRef.current = null;
      const dialogScrollTop = Number.isFinite(pointerScrollTop)
        ? pointerScrollTop
        : getLessonDesignDialogScrollTop();
      pendingLessonDesignDialogScrollTopRef.current = dialogScrollTop;

      if (isNormalizedLessonSchedule) {
        const pendingCreate = normalizedPendingCreatesRef.current[dateKey];
        if (pendingCreate) {
          if (pendingCreate.makeupDate) {
            const nextCreates = {
              ...normalizedPendingCreatesRef.current,
              [dateKey]: { ...pendingCreate, scheduleState: "active" as const, makeupDate: null },
            };
            normalizedPendingCreatesRef.current = nextCreates;
            setNormalizedPendingCreates(nextCreates);
            setSelectedLessonCalendarDate(dateKey);
            markPendingLessonSessionSelection(pendingCreate.id);
            setLessonMonthDetailsOpen(true);
            setCalendarLiveAnnouncement(`${dateKey} 보강 연결을 해제하고 정상으로 변경했습니다. 일정 저장을 눌러 반영해 주세요.`);
            return;
          }
          const nextState = nextPendingNormalizedCreateState(pendingCreate.scheduleState);
          const nextCreates = { ...normalizedPendingCreatesRef.current };
          if (!nextState) {
            delete nextCreates[dateKey];
            setCalendarLiveAnnouncement(`${dateKey} 임시 일정을 해제했습니다.`);
          } else {
            nextCreates[dateKey] = { ...pendingCreate, scheduleState: nextState };
            setCalendarLiveAnnouncement(`${dateKey} 상태를 ${getScheduleStateLabel(nextState)}(으)로 변경했습니다. 일정 저장을 눌러 반영해 주세요.`);
          }
          normalizedPendingCreatesRef.current = nextCreates;
          setNormalizedPendingCreates(nextCreates);
          setSelectedLessonCalendarDate(dateKey);
          setLessonDesignSaveError(""); setLessonDesignSaveNotice("");
          return;
        }
        const daySessions = (lessonDesignSnapshot?.sessions || []).filter((item) => item.dateValue === dateKey);
        if (daySessions.length === 0) {
          const rawRows = normalizedRawSessions();
          const skippedStandalone = rawRows.filter((row) => {
            if (text(row.session_date) !== dateKey) return false;
            if (text(row.makeup_of_session_id || row.makeupOfSessionId)) return false;
            const id = text(row.id);
            const effectiveState = text(normalizedLessonSessionDraftsRef.current[id]?.scheduleState || row.schedule_state);
            return effectiveState === "skipped";
          });
          if (skippedStandalone.length === 1) {
            const skippedId = text(skippedStandalone[0].id);
            updateNormalizedLessonSessionDraftById(skippedId, { scheduleState: "active" });
            setSelectedLessonCalendarDate(dateKey);
            markPendingLessonSessionSelection(skippedId);
            setLessonMonthDetailsOpen(true);
            setCalendarLiveAnnouncement(`${dateKey} 상태를 정상(으)로 변경했습니다. 일정 저장을 눌러 반영해 주세요.`);
            scrollLessonDesignPeriodSessionToCalendarAfterRender(skippedId, dialogScrollTop);
            return;
          }
          if (lessonGenerationRequestRef.current) {
            setLessonDesignSaveError("일정 생성 미리보기·확정이 진행 중입니다. 완료된 뒤 추가해 주세요.");
            return;
          }
          const hasPendingGenerationCandidate = Boolean(
            generationPreview && Array.isArray(generationPreview.candidates)
            && (generationPreview.candidates as Record<string, unknown>[]).some((candidate) => (
              text(candidate.sessionDate) === dateKey && text(candidate.status) === "creatable"
            )),
          );
          if (hasPendingGenerationCandidate) {
            setLessonDesignSaveError("생성 미리보기에 포함된 날짜입니다. 생성 확정하거나 미리보기를 닫은 뒤 추가해 주세요.");
            return;
          }
          const defaults = normalizedManualSessionDefaults(rawRows, dateKey);
          const newId = `draft-create:${dateKey}`;
          const nextCreates = {
            ...normalizedPendingCreatesRef.current,
            [dateKey]: {
              id: newId,
              sessionDate: dateKey,
              scheduleState: "active" as const,
              startTime: defaults.startTime,
              endTime: defaults.endTime,
              teacherCatalogId: defaults.teacherCatalogId,
              classroomCatalogId: defaults.classroomCatalogId,
              memo: "",
              publicNote: "",
              teacherNote: "",
              makeupDate: null,
            },
          };
          normalizedPendingCreatesRef.current = nextCreates;
          setNormalizedPendingCreates(nextCreates);
          setSelectedLessonCalendarDate(dateKey);
          setLessonDesignSaveError(""); setLessonDesignSaveNotice("");
          setCalendarLiveAnnouncement(`${dateKey} 일정을 정상(으)로 추가했습니다. 일정 저장을 눌러 반영해 주세요.`);
          return;
        }
        if (daySessions.length !== 1) return;
        const session = daySessions[0];
        const pendingPair = normalizedPendingMakeupPairsRef.current[session.id];
        const hasSubstitution = Boolean(pendingPair ? pendingPair.makeupDate : session.makeupDate);
        const nextState = getNextRegularScheduleState(session.scheduleState, hasSubstitution);
        if (session.scheduleState === "exception" && hasSubstitution) {
          stageNormalizedUnlinkIfLeavingException(session.id, nextState, session.makeupDate);
        }
        updateNormalizedLessonSessionDraftById(session.id, { scheduleState: nextState });
        setSelectedLessonCalendarDate(dateKey);
        markPendingLessonSessionSelection(session.id);
        setLessonMonthDetailsOpen(true);
        setCalendarLiveAnnouncement(`${dateKey} 상태를 ${getScheduleStateLabel(nextState)}(으)로 변경했습니다. 일정 저장을 눌러 반영해 주세요.`);
        scrollLessonDesignPeriodSessionToCalendarAfterRender(session.id, dialogScrollTop);
        return;
      }

      let preferredScheduleState = meta.hasSession ? "exception" : "force_active";
      const nextDraft = buildNextLessonPlanDraft((current) => {
        const sessionStates = (((current.sessionStates || {}) as Record<string, unknown>) || {}) as Record<
          string,
          Record<string, unknown>
        >;
        const currentStateEntry = sessionStates[dateKey] || {};
        const currentScheduleState = text(currentStateEntry.state) || (meta.hasSession ? "active" : "");
        preferredScheduleState = currentScheduleState
          ? currentScheduleState === "skipped" && !meta.hasBaseSession
            ? "force_active"
            : getNextRegularScheduleState(currentScheduleState, Boolean(currentStateEntry.makeupDate))
          : meta.hasBaseSession
            ? "exception"
            : "exception";
        return applyCalendarDateToggle(current, dateKey, meta) as Record<string, unknown>;
      });
      const nextFocusedSessionId = syncLessonDesignDraftSnapshot(nextDraft, {
        targetDate: dateKey,
        preferScheduleState: preferredScheduleState,
      });
      setSelectedLessonCalendarDate(dateKey);
      setLessonMonthDetailsOpen(true);
      if (nextFocusedSessionId) {
        scrollLessonDesignPeriodSessionToCalendarAfterRender(nextFocusedSessionId, dialogScrollTop);
      }
    },
    [canEditLessonPlan, generationPreview, isReadOnlyLessonDate, buildNextLessonPlanDraft, isNormalizedLessonSchedule, lessonDesignSnapshot, lessonScheduleReadReady, markPendingLessonSessionSelection, normalizedRawSessions, setLessonDesignSaveError, stageNormalizedUnlinkIfLeavingException, syncLessonDesignDraftSnapshot, updateNormalizedLessonSessionDraftById],
  );
  const handleLessonCalendarPointerDown = useCallback(() => {
    pendingLessonDesignCalendarPointerScrollTopRef.current = getLessonDesignDialogScrollTop();
  }, []);
  const handleLessonCalendarDrop = useCallback(
    (targetDate: string) => {
      if (!canEditLessonPlan) return;
      if (
        !lessonScheduleReadReady ||
        isReadOnlyLessonDate(targetDate) || isReadOnlyLessonDate(lessonCalendarDragSource) ||
        (lessonDesignSnapshot?.sessions.filter(row => row.dateValue === lessonCalendarDragSource).length || 0) > 1 ||
        !lessonCalendarDragSource ||
        !targetDate ||
        lessonCalendarDragSource === targetDate
      ) {
        setLessonCalendarDropTarget("");
        return;
      }

      const sourceDate = lessonCalendarDragSource;
      if (isNormalizedLessonSchedule) {
        const sourceSessions = (lessonDesignSnapshot?.sessions || []).filter((row) => row.dateValue === sourceDate);
        if (sourceSessions.length !== 1 || sourceSessions[0].scheduleState === "makeup") {
          setLessonCalendarDragSource("");
          setLessonCalendarDropTarget("");
          return;
        }
        const sourceSession = sourceSessions[0];
        if (sourceSession.id.startsWith("draft-create:") && normalizedPendingCreatesRef.current[sourceDate]) {
          const nextCreates = {
            ...normalizedPendingCreatesRef.current,
            [sourceDate]: { ...normalizedPendingCreatesRef.current[sourceDate], makeupDate: targetDate },
          };
          normalizedPendingCreatesRef.current = nextCreates;
          setNormalizedPendingCreates(nextCreates);
        } else {
          const existingPair = normalizedPendingMakeupPairsRef.current[sourceSession.id];
          const hadSavedLinkedMakeup = Boolean(existingPair?.hadSavedLinkedMakeup)
            || findLinkedMakeupSessions(normalizedRawSessions(), sourceSession.id)
              .some((row) => text(row.schedule_state) === "makeup")
            || Boolean(sourceSession.makeupDate && !existingPair);
          const nextPairs = {
            ...normalizedPendingMakeupPairsRef.current,
            [sourceSession.id]: { sourceSessionId: sourceSession.id, makeupDate: targetDate, hadSavedLinkedMakeup },
          };
          normalizedPendingMakeupPairsRef.current = nextPairs;
          setNormalizedPendingMakeupPairs(nextPairs);
          updateNormalizedLessonSessionDraftById(sourceSession.id, { scheduleState: "exception" });
        }
        setLessonCalendarDragSource("");
        setLessonCalendarDropTarget("");
        setSelectedLessonCalendarDate(sourceDate);
        markPendingLessonSessionSelection(sourceSession.id);
        setLessonMonthDetailsOpen(true);
        setCalendarLiveAnnouncement(`${sourceDate} 휴강, ${targetDate} 보강으로 변경했습니다. 일정 저장을 눌러 반영해 주세요.`);
        return;
      }

      const nextDraft = buildNextLessonPlanDraft((current) =>
        legacyDraftOriginRef.current?.editor.setMakeupDate(current, text((current.sessions as Record<string, unknown>[] || []).find(row => row?.date === sourceDate)?.id), targetDate) ?? current,
      );

      setLessonCalendarDragSource("");
      setLessonCalendarDropTarget("");
      setSelectedLessonCalendarDate(sourceDate);
      syncLessonDesignDraftSnapshot(nextDraft, {
        sourceDate,
        targetDate,
        preferScheduleState: "makeup",
      });
    },
    [canEditLessonPlan, lessonDesignSnapshot, isReadOnlyLessonDate, buildNextLessonPlanDraft, isNormalizedLessonSchedule, lessonCalendarDragSource, lessonScheduleReadReady, markPendingLessonSessionSelection, syncLessonDesignDraftSnapshot, updateNormalizedLessonSessionDraftById],
  );
  const handleLessonCalendarDateClick = useCallback(
    (
      dateKey: string,
      meta: { hasSession: boolean; hasBaseSession: boolean; isMakeup: boolean },
    ) => {
      if (!dateKey) {
        return;
      }

      const dayCount = lessonDesignSnapshot?.sessions.filter(item => item.dateValue === dateKey).length || 0;
      if (!canEditLessonPlan || meta.isMakeup || isReadOnlyLessonDate(dateKey) || dayCount > 1) {
        const session = lessonDesignSnapshot?.sessions.find((item) => item.dateValue === dateKey);
        if (!session) return;
        setSelectedLessonCalendarDate(dateKey);
        markPendingLessonSessionSelection(session.id);
        setLessonMonthDetailsOpen(true);
        setNormalizedLessonSessionDetailsOpenSessionId(session.id);
        pendingInlineEditorRef.current = session.id;
        setInlineEditorRequest(value => value + 1);
        scrollLessonDesignPeriodSessionToCalendarAfterRender(session.id, getLessonDesignDialogScrollTop());
        return;
      }
      handleLessonCalendarToggle(dateKey, meta);
    },
    [canEditLessonPlan, isReadOnlyLessonDate, handleLessonCalendarToggle, lessonDesignSnapshot, markPendingLessonSessionSelection],
  );
  const handleLessonPeriodChange = useCallback(
    (periodId: string, field: "startDate" | "endDate", value: string) => {
      const current = lessonPlanDraftRef.current;
      if (!current || !canEditLessonPlan || !lessonScheduleReadReady || isNormalizedLessonSchedule || lessonPlanSaveRef.current) return;
      const periods = (current.billingPeriods || []) as Record<string, unknown>[];
      const period = periods.find(item => item.id === periodId);
      if (!period) return;
      const savedPeriods = (lessonPlanBaselineRef.current?.billingPeriods || []) as Record<string, unknown>[];
      const selectedMonth = lessonAddedMonthsRef.current.get(periodId);
      if (selectedMonth && !savedPeriods.some(item => text(item.id) === periodId)) {
        const bounds = legacyAddedMonthBounds(selectedMonth);
        const minDate = field === "startDate" ? bounds?.prevMonthStart : bounds?.monthStart;
        const maxDate = field === "startDate" ? bounds?.monthEnd : bounds?.nextMonthEnd;
        if (!bounds || !minDate || !maxDate || value < minDate || value > maxDate) {
          setLessonDesignSaveError(`신규 구간의 날짜는 선택한 ${selectedMonth.replace('-', '년 ')}월 및 전후 인접 월 안에서 입력해 주세요.`);
          return;
        }
      }
      const nextPeriod = { ...period, [field]: value };
      if (field === "startDate" && !text(nextPeriod.endDate)) {
        nextPeriod.endDate = computeAutoEndDate(value,
          Array.isArray(current.selectedDays) ? (current.selectedDays as Array<string | number>) : [],
          Number(current.globalSessionCount || 0));
      }
      const edit = legacyDraftOriginRef.current?.editor.editRange(current, nextPeriod);
      if (!edit) return;
      const nextDraft = buildEditedLessonDraft(edit.next, edit.previous);
      lessonPlanDraftRef.current = nextDraft;
      setLessonPlanDraft(nextDraft);
      setLessonDesignSaveError("");
      setLegacyLessonValidationDate("");
      setLessonDesignSaveNotice("");
    },
    [buildEditedLessonDraft, canEditLessonPlan, isNormalizedLessonSchedule, lessonScheduleReadReady, setLessonDesignSaveError],
  );
  const lessonMonthToAddValue = lessonMonthToAdd && lessonMonthToAdd.owner === selectedRow?.id ? lessonMonthToAdd.value
    : suggestedLegacyLessonMonth(normalizedLessonPlan || {}, todayInSeoul());
  const lessonMonthAddition = prepareLegacyLessonMonth(normalizedLessonPlan || {}, lessonMonthToAddValue);
  const handleAddLessonPeriod = useCallback(() => {
      if (!canEditLessonPlan) return;
    if (!lessonScheduleReadReady || isNormalizedLessonSchedule) return;
    const addition = prepareLegacyLessonMonth(lessonPlanDraftRef.current || {}, lessonMonthToAddValue, `period-${crypto.randomUUID()}`);
    if (!addition.period) { setLessonDesignSaveError(addition.error); return; }
    lessonAddedMonthsRef.current.set(addition.period.id, lessonMonthToAddValue);
    updateLessonPlanDraft(current => ({ ...current,
      billingPeriods: [...(Array.isArray(current.billingPeriods) ? current.billingPeriods : []), addition.period],
    }));
    setLessonDesignSaveError("");
  }, [canEditLessonPlan, isNormalizedLessonSchedule, lessonMonthToAddValue, lessonScheduleReadReady, setLessonDesignSaveError, updateLessonPlanDraft]);
  const handleRemoveLessonPeriod = useCallback(
    (periodId: string) => {
      if (!canEditLessonPlan) return;
      if (!lessonScheduleReadReady || isNormalizedLessonSchedule) return;
      const periods = (lessonPlanDraftRef.current?.billingPeriods || []) as Record<string, unknown>[];
      if (lockedLegacyPeriodIds(periods).has(periodId)) return;
      lessonAddedMonthsRef.current.delete(periodId);
      updateLessonPlanDraft((current) => {
        const billingPeriods = Array.isArray(current.billingPeriods)
          ? (current.billingPeriods as Record<string, unknown>[])
          : [];
        return {
          ...current,
          billingPeriods: billingPeriods.filter((period) => period.id !== periodId),
        };
      });
    },
    [canEditLessonPlan, isNormalizedLessonSchedule, lessonScheduleReadReady, updateLessonPlanDraft],
  );

  const handleSaveLessonPlan = useCallback(async () => {
    if (!canEditLessonPlan) return;
    if (lockedPeriodIds.size && !lessonPlanDirty) return;
    if (!selectedRow || !lessonPlanForSave || !supabase || isNormalizedLessonSchedule || lessonPlanSaveRef.current) {
      return;
    }
    const expectedPlan = legacyDraftOriginRef.current?.expected;
    if (!lessonScheduleReadReady || !expectedPlan || lessonPlanOwnerRef.current !== selectedRow.id) {
      setLessonReadRetryNeeded(true);
      setLessonDesignSaveError("최신 수업 일정을 다시 불러온 뒤 저장해 주세요.");
      return;
    }
    const monthError = newLegacyLessonMonthError(lessonPlanForSave, lessonPlanBaselineRef.current || {}, lessonAddedMonthsRef.current);
    if (monthError) { setLessonDesignSaveError(monthError); return; }
    const client = supabase;
    const mutationToken = lessonMutationLifecycleRef.current?.capture(selectedRow.id) || null;
    if (!mutationToken) return;

    const submittedDraft = lessonPlanDraftRef.current;
    const saveButton = lessonPlanSaveButtonRef.current;
    if (saveButton && document.activeElement === saveButton) {
      lessonPlanSaveFocusRef.current = { button: saveButton, actor: actorScope, classId: text(selectedRow.id) };
    }
    const submission = Symbol(); lessonPlanSaveRef.current = submission;
    const acceptSubmission = () => {
      if (!submittedDraft || !lessonMutationLifecycleRef.current?.isCurrent(mutationToken)) return;
      let accepted = submittedDraft;
      accepted = normalizeLessonDraft(accepted);
      legacyDraftOriginRef.current = { expected: lessonPlanForSave, editor: createLegacyPeriodEditor() };
      lessonPlanBaselineRef.current = accepted; setLessonPlanBaseline(accepted);
    };
    setIsLessonDesignSaving(true);
    setLessonDesignSaveError("");
    setLessonDesignSaveNotice("");

    await runClassMutationWithLifecycle({
      token: mutationToken,
      isCurrent: (token: { revision: number; classId: string }) => lessonMutationLifecycleRef.current?.isCurrent(token) === true,
      mutate: async () => {
        const schedulePlan = lessonPlanForSave;
        const validationError = authoredLegacyLessonValidationError(schedulePlan, expectedPlan, { teachers: lessonDesignTeacherCatalogs, rooms: lessonDesignClassroomCatalogs });
        if (validationError) throw { code: "legacy_lesson_details_required", message: validationError,
          date: validationError.match(/^(\d{4}-\d{2}-\d{2})/)?.[1] || "" };
        const body = JSON.stringify({ classId: selectedRow.id, schedulePlan, expectedPlan });
        if (legacyScheduleRequestRef.current?.body !== body) legacyScheduleRequestRef.current = { body, key: crypto.randomUUID() };
        // Leave room for the database deadline plus commit/response delivery.
        // Aborting at the same 8s boundary can report failure after a commit.
        const { error: updateError } = await client.rpc("update_class_operational_v1", {
          p_class_id: text(selectedRow.id), p_patch: { schedule_plan: schedulePlan },
          p_request_key: legacyScheduleRequestRef.current.key, p_expected_schedule_plan: expectedPlan,
        }).abortSignal(AbortSignal.timeout(20_000)).retry(false);
        if (updateError) throw updateError;
        acceptSubmission();
        return null;
      },
      afterCommit: async () => await invalidatePublicClassesCacheAfterMutation(client, "schedule"),
      onSuccess: async (_result: unknown, refreshReceipt: { status?: string } | undefined) => {
        const saved = "수업일정을 저장했습니다.";
        setLessonDesignSaveNotice(refreshReceipt?.status === "pending" ? `${saved} 공개 수업 캐시 갱신 대기 중입니다.` : saved);
        try { await refreshSelectedLessonDetail(mutationToken); }
        catch {
          if (!lessonMutationLifecycleRef.current?.isCurrent(mutationToken)) return;
          setLessonReadRetryNeeded(true); setLessonDesignSaveError("저장한 내용을 다시 불러오지 못했습니다. 다시 불러오기를 눌러 주세요.");
        }
      },
      onError: async (error: unknown) => {
        if ((error as { code?: string })?.code === "legacy_lesson_details_required") {
          const date = text((error as { date?: string }).date);
          const session = lessonDesignSnapshot?.sessions.find(row => row.dateValue === date);
          if (session) {
            setSelectedLessonPeriodId("all"); setSelectedLessonScheduleState("all");
            setSelectedLessonMonthKeys(getAllLessonMonthKeys(lessonDesignSnapshot?.monthSummaries || []));
            setFocusedLessonMonthKey(session.monthKey); markPendingLessonSessionSelection(session.id);
            setLessonMonthDetailsOpen(true); setLegacyLessonValidationDate(date);
          }
          setLessonDesignSaveError(String((error as { message: string }).message));
        } else if ((error as { message?: unknown })?.message === "class_schedule_stale") {
          setLessonDesignSaveError("다른 곳에서 일정이 변경되어 저장하지 않았습니다. 입력은 남아 있습니다. 수정 내용을 따로 보관한 뒤 새로고침해 주세요.");
        } else setLessonDesignSaveFailure(error, "수업계획 저장 중 오류가 발생했습니다. 입력은 유지되었습니다. 다시 저장해 주세요.");
      },
      onSettled: async () => {
        if (lessonPlanSaveRef.current === submission) lessonPlanSaveRef.current = null;
        setIsLessonDesignSaving(false);
      },
    });
  }, [canEditLessonPlan, lessonPlanDirty, lockedPeriodIds, lessonDesignTeacherCatalogs, lessonDesignClassroomCatalogs, actorScope, lessonDesignSnapshot, markPendingLessonSessionSelection, lessonPlanForSave, lessonScheduleReadReady, normalizeLessonDraft, isNormalizedLessonSchedule, refreshSelectedLessonDetail, selectedRow, setLessonDesignSaveError, setLessonDesignSaveFailure]);

  const retryLessonDesignRead = useCallback(async () => {
    const token = lessonMutationLifecycleRef.current?.capture(selectedRow?.id) || null;
    if (!token || isLessonReadRetrying) return;
    setIsLessonReadRetrying(true);
    try {
      await refreshSelectedLessonDetail(token);
      if (!lessonMutationLifecycleRef.current?.isCurrent(token)) return;
      setLessonReadRetryNeeded(false); setLessonDesignSaveError("");
    } catch {
      if (lessonMutationLifecycleRef.current?.isCurrent(token)) setLessonDesignSaveError("저장한 내용을 다시 불러오지 못했습니다. 다시 시도해 주세요.");
    } finally {
      if (lessonMutationLifecycleRef.current?.isCurrent(token)) setIsLessonReadRetrying(false);
    }
  }, [isLessonReadRetrying, refreshSelectedLessonDetail, selectedRow?.id, setLessonDesignSaveError]);

  const previewLessonSessionGeneration = useCallback(async () => {
    if (!canEditLessonPlan) return;
    if (!supabase || !normalizedGenerationContext || lessonGenerationRequestRef.current) return;
    if (manualSessionCreateRef.current) {
      setLessonDesignSaveError("회차 저장이 진행 중입니다. 완료된 뒤 미리보기를 다시 확인해 주세요.");
      return;
    }
    const client = supabase;
    const mutationToken = lessonMutationLifecycleRef.current?.capture(normalizedGenerationContext.classId) || null;
    if (!mutationToken) return;
    const submission = Symbol(); lessonGenerationRequestRef.current = submission;
    const submittedScope = generationScopeRef.current;
    const submittedEpoch = generationPreviewEpochRef.current;
    setGenerationSaving(true);
    setLessonDesignSaveError("");
    const action = createContinuousScheduleMutationAction({ rpc: async (name, parameters) => await invokeContinuousScheduleRpc(client, name, parameters) });
    await runClassMutationWithLifecycle({
      token: mutationToken,
      isCurrent: (token: { revision: number; classId: string }) => lessonMutationLifecycleRef.current?.isCurrent(token) === true,
      mutate: async () => await action.previewGeneration(normalizedGenerationContext),
      onSuccess: async (preview: unknown) => {
        if (generationScopeRef.current !== submittedScope) return;
        // A manual create that committed after this preview was requested
        // invalidates the response; its snapshot predates the new row.
        if (generationPreviewEpochRef.current !== submittedEpoch) return;
        // Reconcile against standalone manual-create rows only so linked
        // makeup rows and non-manual-* keyed rows never suppress default
        // weekly slot candidates. Default slot sessions must not conflict:
        // the generator deduplicates by slot and date, so another slot on
        // the same date stays creatable.
        const rawPreview = (preview || {}) as Record<string, unknown>;
        const occupiedDates = new Set([
          ...normalizedRawSessions()
            .filter((row) => isStandaloneManualSessionRow(row))
            .map((row) => text(row.session_date))
            .filter(Boolean),
          ...Object.keys(normalizedPendingCreatesRef.current),
        ]);
        let manualConflictCount = 0;
        const candidates = Array.isArray(rawPreview.candidates)
          ? (rawPreview.candidates as Record<string, unknown>[]).map((candidate) => {
            if (text(candidate.status) === "creatable" && occupiedDates.has(text(candidate.sessionDate))) {
              manualConflictCount += 1;
              return { ...candidate, status: "manual-conflict" };
            }
            return candidate;
          })
          : rawPreview.candidates;
        setGenerationPreview({
          ...rawPreview,
          candidates,
          manualConflictCount,
          creatableCount: Math.max(0, Number(rawPreview.creatableCount || 0) - manualConflictCount),
          existingCount: Number(rawPreview.existingCount || 0) + manualConflictCount,
        });
      },
      onError: async () => {
        if (generationScopeRef.current === submittedScope && generationPreviewEpochRef.current === submittedEpoch) setLessonDesignSaveError("일정 미리보기를 불러오지 못했습니다. 다시 시도해 주세요.");
      },
      onSettled: async () => {
        if (lessonGenerationRequestRef.current === submission) { lessonGenerationRequestRef.current = null; setGenerationSaving(false); }
      },
    });
  }, [canEditLessonPlan, normalizedGenerationContext, normalizedRawSessions, setLessonDesignSaveError]);

  const confirmLessonSessionGeneration = useCallback(async () => {
    if (!canEditLessonPlan) return;
    if (!supabase || !normalizedGenerationContext || !generationPreview || lessonGenerationRequestRef.current) return;
    if (Number(generationPreview.manualConflictCount || 0) > 0) {
      setLessonDesignSaveError("수동 회차가 있는 날짜가 생성 대상에 포함돼 있어 생성 확정을 막았습니다. 수동 회차를 옮기거나 해제한 뒤 미리보기를 다시 확인해 주세요.");
      return;
    }
    const client = supabase;
    const mutationToken = lessonMutationLifecycleRef.current?.capture(selectedRow?.id) || null;
    if (!mutationToken) return;
    const submission = Symbol(); lessonGenerationRequestRef.current = submission;
    const submittedScope = generationScopeRef.current;
    setGenerationSaving(true);
    setLessonDesignSaveError("");
    // The preview conflict set was reconciled against the bounded snapshot
    // loaded earlier. Re-read authoritative standalone manual rows for the
    // generation range at confirmation time so newly committed manual rows
    // surface as conflicts immediately (the generator also checks atomically
    // inside its transaction under the timetable lock). If the re-read
    // fails, abort rather than skip the client precheck.
    const creatableDates = [...new Set(
      (Array.isArray(generationPreview.candidates) ? generationPreview.candidates as Record<string, unknown>[] : [])
        .filter((candidate) => text(candidate.status) === "creatable")
        .map((candidate) => text(candidate.sessionDate))
        .filter(Boolean),
    )];
    let authoritativeManualRows: Record<string, unknown>[] = [];
    let manualRecheckFailed = false;
    if (creatableDates.length > 0) {
      try {
        // Push the standalone manual-create predicate before limit(30) so
        // non-standalone rows (linked makeups, approval rows, slot rows) can
        // never fill the window and hide a real conflict.
        const { data, error } = await client
          .from("class_lesson_sessions")
          .select("id,session_key,session_date,origin,source_schedule_slot_id,makeup_of_session_id,schedule_state")
          .eq("class_id", normalizedGenerationContext.classId)
          .eq("origin", "manual")
          .is("source_schedule_slot_id", null)
          .is("makeup_of_session_id", null)
          .like("session_key", "manual-%")
          .neq("schedule_state", "skipped")
          .in("session_date", creatableDates)
          .order("session_date", { ascending: true })
          .order("id", { ascending: true })
          .limit(30)
          .abortSignal(AbortSignal.timeout(8_000))
          .retry(false);
        if (error || !Array.isArray(data)) manualRecheckFailed = true;
        else authoritativeManualRows = data as Record<string, unknown>[];
      } catch { manualRecheckFailed = true; }
    }
    if (generationScopeRef.current !== submittedScope
      || !lessonMutationLifecycleRef.current?.isCurrent(mutationToken)) {
      if (lessonGenerationRequestRef.current === submission) {
        lessonGenerationRequestRef.current = null; setGenerationSaving(false);
      }
      return;
    }
    if (manualRecheckFailed) {
      lessonGenerationRequestRef.current = null; setGenerationSaving(false);
      setLessonDesignSaveError("수동 회차 정보를 확인하지 못해 생성 확정을 중단했습니다. 다시 시도해 주세요.");
      return;
    }
    const authoritativeManualDates = new Set([
      ...authoritativeManualRows
        .filter((row) => isStandaloneManualSessionRow(row))
        .map((row) => text(row.session_date))
        .filter(Boolean),
      ...Object.keys(normalizedPendingCreatesRef.current),
    ]);
    const previewCandidates = Array.isArray(generationPreview.candidates)
      ? generationPreview.candidates as Record<string, unknown>[] : [];
    let newManualConflictCount = 0;
    const reconciledCandidates = previewCandidates.map((candidate) => {
      if (text(candidate.status) === "creatable" && authoritativeManualDates.has(text(candidate.sessionDate))) {
        newManualConflictCount += 1;
        return { ...candidate, status: "manual-conflict" };
      }
      return candidate;
    });
    if (newManualConflictCount > 0) {
      lessonGenerationRequestRef.current = null; setGenerationSaving(false);
      setGenerationPreview({
        ...generationPreview,
        candidates: reconciledCandidates,
        manualConflictCount: Number(generationPreview.manualConflictCount || 0) + newManualConflictCount,
        creatableCount: Math.max(0, Number(generationPreview.creatableCount || 0) - newManualConflictCount),
        existingCount: Number(generationPreview.existingCount || 0) + newManualConflictCount,
      });
      setLessonDesignSaveError("수동 회차가 있는 날짜가 생성 대상에 포함돼 있어 생성 확정을 막았습니다. 수동 회차를 옮기거나 해제한 뒤 미리보기를 다시 확인해 주세요.");
      return;
    }
    const requestBody = JSON.stringify({ operation: "generate", input: normalizedGenerationContext });
    if (!normalizedScheduleRequestKeys.current.has(requestBody)) normalizedScheduleRequestKeys.current.set(requestBody, crypto.randomUUID());
    const action = createContinuousScheduleMutationAction({ createRequestKey: () => normalizedScheduleRequestKeys.current.get(requestBody)!, rpc: async (name, parameters) => await invokeContinuousScheduleRpc(client, name, parameters) });
    await runClassMutationWithLifecycle({
      token: mutationToken,
      isCurrent: (token: { revision: number; classId: string }) => lessonMutationLifecycleRef.current?.isCurrent(token) === true,
      mutate: async () => {
        const result = await action.generateSessions({ ...normalizedGenerationContext, reason: null });
        normalizedScheduleRequestKeys.current.delete(requestBody);
        return result;
      },
      afterCommit: async () => await invalidatePublicClassesCacheAfterMutation(client, "schedule"),
      onSuccess: async (_result: unknown, refreshReceipt: { status?: string } | undefined) => {
        if (generationScopeRef.current !== submittedScope) return;
        setGenerationPreview(null);
        const addedCount = Number(generationPreview.creatableCount || 0);
        const existingCount = Number(generationPreview.existingCount || 0);
        const saved = addedCount > 0
          ? `일정 생성 완료 · 추가 ${addedCount}건 · 기존 ${existingCount}건`
          : `일정 생성 완료 · 기존 ${existingCount}`;
        setLessonDesignSaveNotice(refreshReceipt?.status === "pending" ? `${saved} · 공개 수업 캐시 갱신 대기 중` : saved);
        try { await refreshSelectedLessonDetail(mutationToken); }
        catch {
          if (!lessonMutationLifecycleRef.current?.isCurrent(mutationToken)) return;
          setLessonReadRetryNeeded(true); setLessonDesignSaveError("생성한 일정을 다시 불러오지 못했습니다. 다시 불러오기를 눌러 주세요.");
        }
      },
      onError: async (error: unknown) => {
        if (generationScopeRef.current !== submittedScope) return;
        setLessonDesignSaveFailure(error, "일정을 생성하지 못했습니다. 미리보기를 다시 확인해 주세요.");
        setGenerationPreview(null);
      },
      onSettled: async () => {
        if (lessonGenerationRequestRef.current === submission) { lessonGenerationRequestRef.current = null; setGenerationSaving(false); }
      },
    });
  }, [canEditLessonPlan, generationPreview, normalizedGenerationContext, refreshSelectedLessonDetail, selectedRow?.id, setLessonDesignSaveError, setLessonDesignSaveFailure]);
  const openLessonDesignForRow = useCallback(
    (
      row: Record<string, unknown> | null,
      options: { sessionId?: string; monthKeys?: string[]; sectionId?: string } = {},
    ) => {
      if (!row) {
        return;
      }

      const nextLessonDesignSnapshot = buildLessonDesignSnapshot(row, lessonDesignEditorTextbooks);
      if (!nextLessonDesignSnapshot) {
        return;
      }

      selectedClassIdRef.current = text(row.id);
      lessonMutationLifecycleRef.current?.enter(text(row.id));
      setSelectedClassId(text(row.id));
      const targetSession =
        nextLessonDesignSnapshot.sessions.find((session) => session.id === options.sessionId) || null;
      const allMonthKeys = getAllLessonMonthKeys(nextLessonDesignSnapshot.monthSummaries);
      const requestedMonthKeys = normalizeSelectedLessonMonthKeys(
        options.monthKeys || [],
        nextLessonDesignSnapshot.monthSummaries,
        { fallbackToDefault: false },
      );
      const nextSelectedMonthKeys = allMonthKeys;
      setSelectedLessonMonthKeys(nextSelectedMonthKeys);
      setFocusedLessonMonthKey(targetSession?.monthKey || requestedMonthKeys[0] || nextSelectedMonthKeys[0] || "");
      setSelectedLessonPeriodId("all");
      setSelectedLessonScheduleState("all");
      setSelectedLessonSessionId(
        targetSession?.id ||
          nextLessonDesignSnapshot.sessions.find((session) => session.scheduleState === "active")?.id ||
          nextLessonDesignSnapshot.sessions[0]?.id ||
          "",
      );
      setLessonMonthDetailsOpen(
        resolveLessonDesignSectionId(options.sectionId || "") === LESSON_DESIGN_SECTION_IDS.periods &&
          Boolean(targetSession?.id),
      );
      setLessonDesignOpen(true);
    },
    [lessonDesignEditorTextbooks],
  );
  const requestedSessionId = text(searchParams.get("sessionId"));
  const requestedLessonDesignSectionId = resolveLessonDesignSectionId(text(searchParams.get("section")));
  const lessonDesignDefaultSectionId = isLessonDesignModalRoute ? LESSON_DESIGN_SECTION_IDS.periods : isLessonDesignPage && selectedLessonSessionId ? LESSON_DESIGN_SECTION_IDS.board : "";
  const requestedLessonReturnPath = normalizeAdminReturnPath(searchParams.get("returnTo"));
  const requestedLessonMonthKeys = useMemo(
    () =>
      text(searchParams.get("lessonMonths"))
        .split(",")
        .map((value) => text(value))
        .filter(Boolean),
    [searchParams],
  );
  const requestedLessonPeriodId = text(searchParams.get("lessonPeriod")) || "all";
  const requestedLessonScheduleState = resolveLessonDesignScheduleState(
    text(searchParams.get("lessonScheduleState")),
  );
  const lastScrolledLessonDesignSectionKeyRef = useRef("");
  const preservedLessonDesignSectionScrollKeyRef = useRef("");
  const lastSyncedLessonSessionPairKeyRef = useRef("");
  const isLessonDesignClosingRef = useRef(false);

  const finishLessonDesignClose = useCallback(() => {
    if (requestedLessonReturnPath) {
      router.replace(requestedLessonReturnPath, { scroll: false });
      return;
    }
    router.replace(
      buildCurriculumWorkspaceHref(new URLSearchParams(searchParams.toString())),
      { scroll: false },
    );
  }, [requestedLessonReturnPath, router, searchParams]);
  const requestLessonDesignClose = useCallback(() => {
    if (isLessonDesignClosingRef.current) {
      return;
    }

    requestNavigation(() => {
      isLessonDesignClosingRef.current = true;
      lessonMutationLifecycleRef.current?.revoke();
      setLessonDesignOpen(false);
      finishLessonDesignClose();
    });
  }, [finishLessonDesignClose, requestNavigation]);

  useEffect(() => {
    if (!isLessonDesignPage || !searchParams.has("lessonMonths")) {
      return;
    }

    const nextParams = new URLSearchParams(searchParams.toString());
    nextParams.delete("lessonMonths");
    router.replace(`${pathname}?${nextParams.toString()}`, { scroll: false });
  }, [isLessonDesignPage, pathname, router, searchParams]);

  const navigateToLessonDesignSection = useCallback(
    (
      sectionId: string,
      row: Record<string, unknown> | null = selectedRow,
      sessionId: string = text(selectedLessonSession?.id),
      options: { scroll?: boolean } = {},
    ) => {
      const resolvedSectionId = resolveLessonDesignSectionId(sectionId);
      if (!resolvedSectionId) {
        return;
      }

      const resolvedSessionId = text(sessionId);
      if (row) {
        const nextParams = buildLessonDesignSearchParams({
          currentParams: new URLSearchParams(searchParams.toString()),
          classId: text(row.id),
          sessionId: resolvedSessionId,
          sectionId: resolvedSectionId,
        });
        router.replace(`${pathname}?${nextParams.toString()}`, { scroll: false });
      }

      if (options.scroll !== false) {
        scrollLessonDesignSectionAfterRender(resolvedSectionId);
      }
    },
    [pathname, router, searchParams, selectedLessonSession, selectedRow],
  );

  const focusLessonDesignSession = useCallback(
    (
      sessionId: string,
      {
        row = selectedRow,
        sectionId = LESSON_DESIGN_SECTION_IDS.calendar,
        scrollMode = "editor",
      }: {
        row?: Record<string, unknown> | null;
        sectionId?: string;
        scrollMode?: "editor" | "section" | "sync" | "none";
      } = {},
    ) => {
      const resolvedSessionId = text(sessionId);
      if (!resolvedSessionId) {
        return;
      }

      const targetRow = row || selectedRow;
      const targetSectionId = resolveLessonDesignSectionId(sectionId) || LESSON_DESIGN_SECTION_IDS.calendar;
      const scopedSession =
        lessonDesignSnapshot?.sessions.find((session) => session.id === resolvedSessionId) ||
        filteredLessonSessions.find((session) => session.id === resolvedSessionId) ||
        null;

      if (scopedSession?.monthKey) {
        setSelectedLessonMonthKeys(getAllLessonMonthKeys(lessonDesignSnapshot?.monthSummaries || []));
        setFocusedLessonMonthKey(scopedSession.monthKey);
      }
      setSelectedLessonPeriodId("all");
      setLessonMonthDetailsOpen(true);

      markPendingLessonSessionSelection(resolvedSessionId, targetRow);
      if (scrollMode === "none") {
        preservedLessonDesignSectionScrollKeyRef.current = [
          text(targetRow?.id),
          resolvedSessionId,
          targetSectionId,
        ].join(":");
      }
      navigateToLessonDesignSection(targetSectionId, targetRow, resolvedSessionId, {
        scroll: scrollMode !== "none" && scrollMode !== "sync",
      });
      if (
        scrollMode === "editor" &&
        (targetSectionId === LESSON_DESIGN_SECTION_IDS.periods ||
          targetSectionId === LESSON_DESIGN_SECTION_IDS.board)
      ) {
        scrollLessonDesignSelectedSessionEditorAfterRender();
      } else if (scrollMode === "sync") {
        pendingLessonDesignPairSessionIdRef.current = resolvedSessionId;
        setLessonDesignPairSyncRequest((current) => current + 1);
      }
    },
    [filteredLessonSessions, lessonDesignSnapshot, markPendingLessonSessionSelection, navigateToLessonDesignSection, selectedRow],
  );

  useEffect(() => {
    if (!isLessonDesignPage || !lessonDesignSnapshot || lessonDesignOpen) {
      return;
    }

    const allLessonMonthKeys = getAllLessonMonthKeys(lessonDesignSnapshot.monthSummaries);
    const shouldSyncLessonMonths =
      searchParams.has("lessonMonths") &&
      !areSameLessonMonthSelection(
        allLessonMonthKeys,
        selectedLessonMonthKeys,
      );
    const shouldSyncLessonPeriod =
      searchParams.has("lessonPeriod") &&
      requestedLessonPeriodId !== selectedLessonPeriodId &&
      lessonDesignSnapshot.billingPeriods.some((period) => period.id === requestedLessonPeriodId);
    const shouldSyncLessonScheduleState =
      searchParams.has("lessonScheduleState") &&
      requestedLessonScheduleState !== selectedLessonScheduleState;

    if (!shouldSyncLessonMonths && !shouldSyncLessonPeriod && !shouldSyncLessonScheduleState) {
      return;
    }

    if (shouldSyncLessonMonths) {
      setSelectedLessonMonthKeys(allLessonMonthKeys);
    }
    if (shouldSyncLessonPeriod) {
      setSelectedLessonPeriodId(requestedLessonPeriodId);
    }
    if (shouldSyncLessonScheduleState) {
      setSelectedLessonScheduleState(requestedLessonScheduleState);
    }
  }, [
    isLessonDesignPage,
    lessonDesignOpen,
    lessonDesignSnapshot,
    requestedLessonMonthKeys,
    requestedLessonPeriodId,
    requestedLessonScheduleState,
    searchParams,
    selectedLessonMonthKeys,
    selectedLessonPeriodId,
    selectedLessonScheduleState,
  ]);

  useEffect(() => {
    if (!isLessonDesignPage || !lessonDesignSnapshot || !requestedLessonDesignSectionId) {
      if (!requestedLessonDesignSectionId) {
        lastScrolledLessonDesignSectionKeyRef.current = "";
        preservedLessonDesignSectionScrollKeyRef.current = "";
      }
      return;
    }

    const scrollKey = [text(selectedRow?.id), text(selectedLessonSession?.id), requestedLessonDesignSectionId].join(":");
    if (preservedLessonDesignSectionScrollKeyRef.current === scrollKey) {
      preservedLessonDesignSectionScrollKeyRef.current = "";
      lastScrolledLessonDesignSectionKeyRef.current = scrollKey;
      return;
    }
    if (lastScrolledLessonDesignSectionKeyRef.current === scrollKey) {
      return;
    }
    lastScrolledLessonDesignSectionKeyRef.current = scrollKey;

    if (requestedLessonDesignSectionId === LESSON_DESIGN_SECTION_IDS.periods && !requestedSessionId) return;
    const selectedSessionId = text(selectedLessonSession?.id);
    const animationFrameId = window.requestAnimationFrame(() => {
      if (requestedLessonDesignSectionId === LESSON_DESIGN_SECTION_IDS.periods && selectedSessionId) {
        scrollLessonDesignPeriodSession(selectedSessionId);
        return;
      }

      scrollLessonDesignSection(requestedLessonDesignSectionId);
    });

    return () => window.cancelAnimationFrame(animationFrameId);
  }, [
    isLessonDesignPage,
    lessonDesignSnapshot,
    requestedLessonDesignSectionId,
    requestedSessionId,
    selectedLessonSession,
    selectedRow,
  ]);

  useEffect(() => {
    if (
      !isLessonDesignPage ||
      requestedLessonDesignSectionId !== LESSON_DESIGN_SECTION_IDS.periods ||
      !requestedSessionId ||
      !selectedLessonSession?.id
    ) {
      lastSyncedLessonSessionPairKeyRef.current = "";
      return;
    }

    const syncKey = [text(selectedRow?.id), selectedLessonSession.id, requestedLessonDesignSectionId].join(":");
    if (lastSyncedLessonSessionPairKeyRef.current === syncKey) {
      return;
    }

    lastSyncedLessonSessionPairKeyRef.current = syncKey;
    scrollLessonDesignPeriodSessionAfterRender(selectedLessonSession.id);
  }, [
    isLessonDesignPage,
    requestedLessonDesignSectionId,
    requestedSessionId,
    selectedLessonSession,
    selectedRow,
  ]);

  const handleLessonDesignOpenChange = useCallback((open: boolean) => {
    if (open) {
      setLessonDesignOpen(true);
      return;
    }
    requestLessonDesignClose();
  }, [requestLessonDesignClose]);

  useEffect(() => {

  if (!actorScope || lessonDesignDetailLoading || (!exactLessonDesignRow && !lessonDesignDetailError)) {
      return;
    }

    const requestedSessionId = text(searchParams.get("sessionId"));
    const shouldOpenLessonDesign =
      searchParams.get("lessonDesign") === "1" || pathname.endsWith("/lesson-design");
    if (!shouldOpenLessonDesign) {
      isLessonDesignClosingRef.current = false;
      return;
    }

    if (isLessonDesignClosingRef.current) {
      return;
    }

    const nextParams = clearLessonDesignSearchParams(new URLSearchParams(searchParams.toString()));
    const nextQuery = nextParams.toString();

    if (!requestedClassId) {
      router.replace(
        isLessonDesignPage
          ? buildClassScheduleWorkspaceHref(nextParams)
          : nextQuery
            ? `${pathname}?${nextQuery}`
            : pathname,
        { scroll: false },
      );
      return;
    }

    const targetRow = exactLessonDesignRow && resolveRequestedClassRow({
      requestedClassId,
      pageRows: [],
      exactRow: exactLessonDesignRow,
    });
    if (!targetRow) {
      router.replace(
        isLessonDesignPage
          ? buildClassScheduleWorkspaceHref(nextParams)
          : nextQuery
            ? `${pathname}?${nextQuery}`
            : pathname,
        { scroll: false },
      );
      return;
    }

    const fallbackLessonDesignSectionId = isLessonDesignPage && requestedSessionId
      ? LESSON_DESIGN_SECTION_IDS.board
      : LESSON_DESIGN_SECTION_IDS.periods;
    const targetSectionId =
      requestedLessonDesignSectionId ||
      lessonDesignDefaultSectionId ||
      fallbackLessonDesignSectionId;

    if (lessonDesignOpen && selectedClassId === requestedClassId) {
      return;
    }

    openLessonDesignForRow(targetRow, {
      sessionId: requestedSessionId || undefined,
      monthKeys: requestedLessonMonthKeys,
      sectionId: targetSectionId,
    });
  }, [
    allRowsModel.rows,
    exactLessonDesignRow,
    lessonDesignOpen,
    lessonDesignDetailLoading,
    lessonDesignDetailError,
    actorScope,
    openLessonDesignForRow,
    isLessonDesignPage,
    pathname,
    requestedClassId,
    router,
    searchParams,
    requestedLessonDesignSectionId,
    lessonDesignDefaultSectionId,
    requestedLessonMonthKeys,
    selectedClassId,
    selectedLessonSessionId,
  ]);

  useEffect(() => {
    if (!isLessonDesignPage || !lessonDesignOpen || !requestedSessionId) {
      if (!requestedSessionId) {
        lastRequestedLessonSessionKeyRef.current = "";
        pendingLessonSessionNavigationKeyRef.current = "";
      }
      return;
    }

    const resolvedRequestedSession = resolveRequestedLessonDesignSession(
      lessonDesignSnapshot,
      requestedSessionId,
      selectedLessonSessionId,
    );
    if (!resolvedRequestedSession) {
      return;
    }

    const requestedLessonSessionKey = `${requestedClassId}:${resolvedRequestedSession.id}`;
    if (
      pendingLessonSessionNavigationKeyRef.current &&
      pendingLessonSessionNavigationKeyRef.current !== requestedLessonSessionKey
    ) {
      return;
    }
    if (pendingLessonSessionNavigationKeyRef.current === requestedLessonSessionKey) {
      pendingLessonSessionNavigationKeyRef.current = "";
    }
    if (
      lastRequestedLessonSessionKeyRef.current === requestedLessonSessionKey &&
      selectedLessonSessionId === resolvedRequestedSession.id
    ) {
      return;
    }

    lastRequestedLessonSessionKeyRef.current = requestedLessonSessionKey;
    if (resolvedRequestedSession.monthKey) {
      setFocusedLessonMonthKey((current) =>
        current === resolvedRequestedSession.monthKey ? current : resolvedRequestedSession.monthKey,
      );
    }
    if (requestedLessonDesignSectionId === LESSON_DESIGN_SECTION_IDS.periods) {
      setLessonMonthDetailsOpen((current) => (current ? current : true));
      scrollLessonDesignPeriodSessionAfterRender(resolvedRequestedSession.id);
    }
    if (selectedLessonSessionId !== resolvedRequestedSession.id) {
      setSelectedLessonSessionId(resolvedRequestedSession.id);
    }

    if (resolvedRequestedSession.id !== requestedSessionId && selectedRow) {
      const nextParams = buildLessonDesignSearchParams({
        currentParams: new URLSearchParams(searchParams.toString()),
        classId: requestedClassId,
        sessionId: resolvedRequestedSession.id,
        sectionId: requestedLessonDesignSectionId || LESSON_DESIGN_SECTION_IDS.board,
        monthKeys: [],
      });
      // A temporarily excluded session selects a fallback. Keep the current
      // entry point so the route change cannot remount and discard the draft.
      router.replace(`${pathname}?${nextParams.toString()}`, { scroll: false });
    }
  }, [
    isLessonDesignPage,
    lessonDesignOpen,
    lessonDesignSnapshot,
    pathname,
    requestedClassId,
    requestedLessonDesignSectionId,
    requestedLessonMonthKeys,
    requestedSessionId,
    router,
    searchParams,
    selectedRow,
    selectedLessonSessionId,
  ]);

  useEffect(() => {
    if (loading) {
      return;
    }

    const currentParams = new URLSearchParams(searchParams.toString());

    if (lessonDesignOpen && selectedRow) {
      const defaultLessonMonthKeys = lessonDesignSnapshot
        ? getDefaultLessonMonthKeys(lessonDesignSnapshot.monthSummaries)
        : [];
      const nextParams = buildLessonDesignSearchParams({
        currentParams,
        classId: text(selectedRow.id),
        sessionId:
          isLessonDesignPage || requestedLessonDesignSectionId || requestedSessionId
            ? selectedLessonSessionId
            : "",
        sectionId:
          isLessonDesignRouteActive
            ? requestedLessonDesignSectionId || lessonDesignDefaultSectionId
            : "",
        monthKeys:
          isLessonDesignRouteActive &&
          lessonDesignSnapshot &&
          !areSameLessonMonthSelection(selectedLessonMonthKeys, defaultLessonMonthKeys)
            ? selectedLessonMonthKeys
            : [],
        periodId: isLessonDesignRouteActive ? selectedLessonPeriodId : "all",
        scheduleState: isLessonDesignRouteActive ? selectedLessonScheduleState : "all",
        status: "all",
      });
      const nextQuery = nextParams.toString();
      if (nextQuery !== currentParams.toString()) {
        router.replace(`${pathname}?${nextQuery}`, { scroll: false });
      }
      return;
    }

    if (currentParams.get("lessonDesign") === "1") {
      return;
    }

    if (
      currentParams.has("lessonDesign") ||
      currentParams.has("classId") ||
      currentParams.has("sessionId")
    ) {
      const nextParams = clearLessonDesignSearchParams(currentParams);
      const nextQuery = nextParams.toString();
      router.replace(nextQuery ? `${pathname}?${nextQuery}` : pathname, { scroll: false });
    }
  }, [
    isLessonDesignPage,
    isLessonDesignRouteActive,
    lessonDesignOpen,
    loading,
    pathname,
    router,
    searchParams,
    selectedLessonMonthKeys,
    selectedLessonPeriodId,
    selectedLessonScheduleState,
    lessonDesignSnapshot,
    lessonDesignDefaultSectionId,
    requestedLessonDesignSectionId,
    requestedSessionId,
    selectedLessonSessionId,
    selectedRow,
  ]);

  const lessonDesignTitle = selectedRow?.title || "일정 편성";
  const lessonDesignDescription = selectedRow
    ? selectedRow.teacher || "선생님 미정"
    : "일정 편성";
  const lessonDesignTeacherName = text(
    selectedLessonSession?.teacherNameSnapshot || selectedRow?.teacher || selectedRowClassItem?.teacher,
  );
  const lessonDesignClassroomName = text(
    selectedLessonSession?.classroomNameSnapshot ||
      selectedRowClassItem?.classroom ||
      selectedRowClassItem?.classroomName ||
      selectedRowClassItem?.room ||
      selectedRowClassItem?.roomName,
  );
  const lessonDesignHeaderMeta = [
    { key: "schedule", label: text(lessonDesignSnapshot?.plannerSchedule) || "시간표 미정" },
    { key: "teacher", label: `선생님 ${lessonDesignTeacherName || "미정"}` },
    { key: "classroom", label: `강의실 ${lessonDesignClassroomName || "미정"}` },
  ];
  const legacyRegularLesson = selectedLessonSessionEditableState === "active" && !selectedLessonSession?.originalDate;
  const legacyLessonDetails = selectedLessonSession ? {
    startTime: selectedLessonSession.startTime,
    endTime: selectedLessonSession.endTime,
    teacherCatalogId: selectedLessonSession.teacherCatalogId,
    classroomCatalogId: selectedLessonSession.classroomCatalogId,
  } : null;
  const legacySelectedDefaults = legacyRegularLesson && selectedLessonSession
    ? legacyEffectiveContext?.version === 1
      ? resolveEffectiveSchedule({ ...legacyEffectiveContext, session: { id: "default-preview", date: selectedLessonSession.dateValue, state: "active" } }).values
      : resolveLegacyLessonDetails(selectedLessonSession.dateValue, legacyLessonSnapshotDefaults) : null;
  const legacySelectedRawOverride = selectedLessonSession && normalizedLessonPlan
    ? (normalizedLessonPlan.sessions as Record<string, unknown>[] || []).find(row => text(row?.id) === selectedLessonSession.id) || {} : {};
  const legacySelectedOverride = selectedLessonSession && normalizedLessonPlan
    ? (normalizedLessonPlan.sessionSchedules as Record<string, Record<string, unknown>> || {})[selectedLessonSession.dateValue] || {} : {};
  const legacyUsesSharedDateSettings = Boolean(selectedLessonSession && normalizedLessonPlan
    && (normalizedLessonPlan.sessionSchedules as Record<string, unknown> || {})[selectedLessonSession.dateValue]
    && (normalizedLessonPlan.sessions as Record<string, unknown>[] || []).filter(row => row?.date === selectedLessonSession.dateValue).length > 1);
  const legacyHasExplicitOverride = ["startTime", "endTime", "teacherCatalogId", "classroomCatalogId", "teacherName", "classroomName"]
    .some(key => Object.prototype.hasOwnProperty.call(legacySelectedOverride, key) || Object.prototype.hasOwnProperty.call(legacySelectedRawOverride, key));
  const pastCorrectionSavedPlan = (selectedRowClassItem?.schedulePlan || selectedRowClassItem?.schedule_plan || {}) as Record<string, unknown>;
  const pastCorrectionTarget = lessonScheduleReadReady && !isNormalizedLessonSchedule && actorScope?.endsWith(":admin")
    && selectedRowClassItem?.status === "수강" && selectedLessonSession && !requestOwnedLessonSessionIds.has(selectedLessonSession.id)
    ? resolveLegacyPastStateCorrectionTarget(pastCorrectionSavedPlan, selectedLessonSession.id) : null;
  const pastCorrectionDraft = pastCorrectionTarget
    ? resolveLegacyPastStateCorrectionDraft(lessonPlanBaseline, normalizedLessonPlan, pastCorrectionTarget) : null;
  const pastCorrectionScope = `${actorScope || ""}:${lessonPlanSourceKey}:${selectedLessonSession?.id || ""}`;
  pastCorrectionScopeRef.current = pastCorrectionScope;
  const pastCorrectionRpc = useCallback(async (name: string, parameters: Record<string, unknown>) => {
    if (!supabase) throw new Error("past_correction_unavailable");
    // The reviewed correction is a separate narrow operation, never a plan save.
    switch (name) {
      case "preview_past_lesson_state_correction_v1":
        return await supabase.rpc("preview_past_lesson_state_correction_v1", parameters)
          .abortSignal(AbortSignal.timeout(20_000)).retry(false);
      case "save_past_lesson_state_correction_v1":
        return await supabase.rpc("save_past_lesson_state_correction_v1", parameters)
          .abortSignal(AbortSignal.timeout(20_000)).retry(false);
      default:
        throw new Error("past_correction_unsupported_rpc");
    }
  }, []);
  useEffect(() => {
    if (!pastCorrectionOpen || !pastCorrectionContext || pastCorrectionContext.scopeKey === pastCorrectionScope) return;
    setPastCorrectionOpen(false); setPastCorrectionDirty(false);
    setLessonDesignSaveNotice("일정 정보가 바뀌었습니다. 정정 내용을 다시 확인해 주세요.");
  }, [pastCorrectionContext, pastCorrectionOpen, pastCorrectionScope]);
  const openPastCorrection = () => {
    if (!pastCorrectionTarget || !pastCorrectionDraft || !selectedRow || isLessonDesignSaving) return;
    const token = lessonMutationLifecycleRef.current?.capture(selectedRow.id);
    if (!token) return;
    setPastCorrectionContext({ token, scopeKey: pastCorrectionScope, target: pastCorrectionTarget,
      expectedPlan: structuredClone(pastCorrectionSavedPlan), state: pastCorrectionDraft.state,
      stateLocked: pastCorrectionDraft.dirty, submittedDraft: lessonPlanDraftRef.current });
    setPastCorrectionOpen(true);
  };
  const acceptPastCorrection = async (input: LegacyPastStateCorrectionInput) => {
    const context = pastCorrectionContext;
    if (!context || pastCorrectionScopeRef.current !== context.scopeKey
      || !lessonMutationLifecycleRef.current?.isCurrent(context.token)) return;
    const current = lessonPlanDraftRef.current;
    const proof = resolveLegacyPastStateCorrectionDraft(lessonPlanBaselineRef.current,
      current ? normalizeLessonDraft(current) : null, context.target);
    if (proof?.dirty && proof.state === input.state && current
      && lessonDraftEqual(current, context.submittedDraft)) {
      lessonPlanBaselineRef.current = current; setLessonPlanBaseline(current);
    }
    setPastCorrectionOpen(false); setPastCorrectionDirty(false);
    setLessonDesignSaveError(""); setLessonDesignSaveNotice("과거 상태를 정정했습니다.");
    try {
      await invalidatePublicClassesCacheAfterMutation(supabase!, "schedule");
    } catch {
      if (lessonMutationLifecycleRef.current?.isCurrent(context.token)) setLessonDesignSaveNotice("과거 상태를 정정했습니다. 공개 수업 캐시 갱신 대기 중입니다.");
    }
    if (!lessonMutationLifecycleRef.current?.isCurrent(context.token)) return;
    try { await refreshSelectedLessonDetail(context.token); }
    catch {
      if (lessonMutationLifecycleRef.current?.isCurrent(context.token)) {
        setLessonReadRetryNeeded(true);
        setLessonDesignSaveError("정정한 내용을 다시 불러오지 못했습니다. 다시 불러오기를 눌러 주세요.");
      }
    }
  };
  useEffect(() => {
    if (!legacyLessonValidationDate || !lessonMonthDetailsOpen) return;
    const frame = window.requestAnimationFrame(() => {
      const editor = document.getElementById(LESSON_DESIGN_SELECTED_SESSION_EDITOR_ID);
      const input = editor?.querySelector<HTMLInputElement>('[data-lesson-time="startTime"]');
      if (input?.getAttribute("aria-label") !== `${legacyLessonValidationDate} 시작`) return;
      input.scrollIntoView({ block: "center" }); input.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [legacyLessonValidationDate, lessonMonthDetailsOpen, selectedLessonSession?.id]);
  const lessonDesignReturnLabel = getLessonDesignReturnLabel(requestedLessonReturnPath);
  const lessonDesignReturnActionLabel = getLessonDesignReturnActionLabel(lessonDesignReturnLabel);

  if (loading && totalCount === null && !isLessonDesignRouteActive) {
    return <ClassScheduleSkeleton />;
  }

  const removalTarget = periodRemoval?.source === lessonPlanSourceKey && periodRemoval.draft === lessonPlanDraft
    && canEditLessonPlan && lessonScheduleReadReady
    && !isNormalizedLessonSchedule && !isLessonDesignSaving && lessonSidebarPeriods.length > 1
    && !lockedPeriodIds.has(periodRemoval.periodId) && lessonSidebarPeriods.some(period => period.id === periodRemoval.periodId) ? periodRemoval : null;

  const removedSessionCount = removalTarget && Array.isArray(lessonPlanDraft?.sessions)
    ? lessonPlanDraft.sessions.filter(row => row?.billingId === removalTarget.periodId && !isRequestMakeupSession(row)).length : 0;

  // Keep ID-addressed edits available exactly once without inferring which
  // repeated billing period owns a row from its date.
  const lockedPeriodSessions = lockedPeriodIds.size
    ? filteredLessonSessions.filter(session => lockedPeriodIds.has(session.periodId)).sort(compareLessonSessionsByDate) : [];
  const lockedDetailsOpen = lessonMonthDetailsOpen && lockedPeriodSessions.some(row => row.id === selectedLessonSession?.id);
  const renderLessonMonthSessionDetails = (
    sessions: typeof filteredLessonSessions,
    options: { showScheduleControls?: boolean } = {},
  ) => {
    const showScheduleControls = canEditLessonPlan && (options.showScheduleControls ?? true)
      && (!isNormalizedLessonSchedule || Boolean(normalizedLessonSessionDraft));
    const normalizedLinkedMakeup = isNormalizedLessonSchedule && normalizedLessonSessionDraft
      ? findLinkedMakeupSession(normalizedRawSessions(), normalizedLessonSessionDraft.sessionId)
      : null;
    const normalizedSourceIsMakeup = Boolean(normalizedLessonSessionDraft) && (
      normalizedLessonSessionDraft?.scheduleState === "makeup"
      || normalizedRawSessions().some((row) => text(row.id) === normalizedLessonSessionDraft?.sessionId
        && Boolean(text(row.makeup_of_session_id)))
    );
    const normalizedMakeupDateValue = normalizedLessonSessionDraft
      && normalizedMakeupDateDraft.sessionId === normalizedLessonSessionDraft.sessionId
      ? normalizedMakeupDateDraft.date
      : text(normalizedLinkedMakeup?.session_date);

    return (
    <div className="mt-3 border-t">
      <div className="space-y-2 py-3">
        {sessions.length > 0 ? (
          sessions.map((session) => {
            const isSelectedSession = selectedLessonSession?.id === session.id;
            const isNormalizedSessionDetailsOpen =
              Boolean(normalizedLessonSessionDraft) && normalizedLessonSessionDetailsOpenSessionId === session.id;
            const isSessionReleasable =
              showScheduleControls && !requestOwnedLessonSessionIds.has(session.id) && !["makeup", "skipped"].includes(session.scheduleState);
            return (
                <div
                  key={`month-session-edit-${session.id}`}
                  id={isSelectedSession ? LESSON_DESIGN_SELECTED_SESSION_EDITOR_ID : undefined}
                  data-lesson-period-session-id={session.id}
                  data-lesson-selected-editor={isSelectedSession ? "true" : "false"}
                  className={cn(
                    "relative min-w-0 overflow-hidden rounded-md border bg-background scroll-mt-[var(--lesson-sticky-top,7rem)]",
                    isSelectedSession && "border-primary/50 shadow-sm",
                )}
              >
                <button
                  type="button"
                  aria-pressed={isSelectedSession}
                  aria-current={isSelectedSession ? "true" : undefined}
                  className={cn(
                    "flex min-h-11 w-full flex-wrap items-center justify-between gap-2 border-l-4 border-l-transparent px-3 py-2 text-left transition-colors hover:bg-muted/30",
                    isSelectedSession && "border-l-primary bg-primary/5",
                    isSelectedSession && isSessionReleasable && "pr-12",
                  )}
                  onClick={() =>
                    focusLessonDesignSession(session.id, {
                      sectionId: LESSON_DESIGN_SECTION_IDS.periods,
                      scrollMode: "sync",
                    })
                  }
                >
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-baseline gap-x-2">
                      <span className="font-medium text-foreground">{session.label}</span>
                      <span className="text-xs text-muted-foreground">{session.dateLabel}</span>
                    </span>
                    {session.scheduleConnectionLabel ? (
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        {session.scheduleConnectionLabel}
                      </span>
                    ) : null}
                  </span>
                  <span className="flex flex-wrap items-center gap-1.5">
                    {dirtyNormalizedSessionIds.has(session.id) ? <span className="text-xs text-primary">저장 전</span> : null}
                    <Badge variant={getScheduleStateTone(session.scheduleState)}>
                      {session.scheduleStateLabel}
                    </Badge>
                  </span>
                </button>
                {isSelectedSession && isSessionReleasable ? (
                  <Button
                    type="button"
                    size="icon"
                    variant="destructive-ghost"
                    className="absolute right-0 top-0 size-11 md:right-1 md:top-1.5 md:size-8 [@media(any-pointer:coarse)]:min-w-11"
                    aria-label={`${session.label} 일정 해제`}
                    onClick={() => handleLessonSessionRelease(session)}
                  >
                    <X className="size-4" aria-hidden="true" />
                  </Button>
                ) : null}

                {isSelectedSession && selectedLessonSession ? (
                  <div className="border-t bg-background px-3 py-3">
                    {!canEditLessonPlan ? <dl className="grid gap-1 text-sm">
                      <div><dt className="inline text-muted-foreground">시간 </dt><dd className="inline">{selectedLessonSession.startTime || "시간 미정"}{selectedLessonSession.endTime ? `–${selectedLessonSession.endTime}` : ""}</dd></div>
                      <div><dt className="inline text-muted-foreground">강사 </dt><dd className="inline">{lessonDesignTeacherName || "미정"}</dd></div>
                      <div><dt className="inline text-muted-foreground">강의실 </dt><dd className="inline">{lessonDesignClassroomName || "미정"}</dd></div>
                    </dl> : null}
                    {showScheduleControls && requestOwnedLessonSessionIds.has(selectedLessonSession.id) ? (
                      <div className="space-y-2 text-sm text-muted-foreground">
                        <p>{selectedLessonSession.startTime || "시간 미정"}{selectedLessonSession.endTime ? `–${selectedLessonSession.endTime}` : ""}</p>
                        <p>승인된 휴보강 일정입니다. 일정 변경은 <Link className="underline underline-offset-4" href="/admin/makeup-requests">휴보강</Link>에서 확인해 주세요.</p>
                      </div>
                    ) : showScheduleControls ? (
                      normalizedLessonSessionDraft ? (
                        <div className="grid gap-3">
                          <div className="grid grid-cols-4 gap-1.5 [&_button]:px-1" role="group" aria-label="회차 상태">
                            {([
                              ["active", "정상", "default"],
                              ["exception", "휴강", "destructive"],
                              ["makeup", "보강", "default"],
                              ["tbd", "미정", "secondary"],
                            ] as const).map(([state, label, selectedVariant]) => (
                              <Button
                                key={state}
                                type="button"
                                size="sm"
                                aria-pressed={normalizedLessonSessionDraft.scheduleState === state}
                                variant={normalizedLessonSessionDraft.scheduleState === state ? selectedVariant : "outline"}
                                onClick={() => {
                                  stageNormalizedUnlinkIfLeavingException(normalizedLessonSessionDraft.sessionId, state, selectedLessonSession?.makeupDate);
                                  updateNormalizedLessonSessionDraft({ scheduleState: state });
                                }}
                              >
                                {label}
                              </Button>
                            ))}
                          </div>
                          <Textarea value={normalizedLessonSessionDraft.memo ?? ""} onChange={(event) => updateNormalizedLessonSessionDraft({ memo: event.target.value })} placeholder="메모" aria-label={`${selectedLessonSession.label} 메모`} rows={1} className="max-h-40 min-h-9 resize-y overflow-y-auto py-2" />
                          {!normalizedSourceIsMakeup ? (
                            <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
                              <div className="grid min-w-0 gap-1.5">
                                <span className="text-xs font-medium text-muted-foreground">* 보강일</span>
                                <LessonDatePicker
                                  required
                                  value={normalizedMakeupDateValue}
                                  ariaLabel={`${selectedLessonSession.label} 보강일`}
                                  fallbackDate={selectedLessonSession.dateValue}
                                  clearable={false}
                                  disabled={isNormalizedLessonSessionSaving}
                                  onChange={(date) => setNormalizedMakeupDateDraft({ sessionId: normalizedLessonSessionDraft.sessionId, date })}
                                />
                              </div>
                              <div className="flex flex-wrap gap-2">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={!normalizedMakeupDateValue || isNormalizedLessonSessionSaving}
                                  onClick={() => void saveNormalizedMakeupPair(normalizedMakeupDateValue)}
                                >
                                  휴강+보강 저장
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={isNormalizedLessonSessionSaving
                                    || (!normalizedLinkedMakeup && normalizedLessonSessionDraft.scheduleState !== "exception")}
                                  onClick={() => void saveNormalizedMakeupPair(null)}
                                >
                                  보강 해제
                                </Button>
                              </div>
                            </div>
                          ) : null}
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              data-testid="normalized-lesson-session-details-toggle"
                              aria-expanded={isNormalizedSessionDetailsOpen}
                              onClick={() =>
                                setNormalizedLessonSessionDetailsOpenSessionId((current) =>
                                  current === session.id ? "" : session.id,
                                )
                              }
                            >
                              {isNormalizedSessionDetailsOpen ? "일정 정보 수정 닫기" : "일정 정보 수정"}
                            </Button>
                            <Button type="button" size="sm" onClick={() => void saveNormalizedLessonSession()} disabled={isNormalizedLessonSessionSaving}>
                              {isNormalizedLessonSessionSaving ? "저장 중" : "일정 저장"}
                            </Button>
                          </div>
                          {isNormalizedSessionDetailsOpen ? (
                            <div data-testid="normalized-lesson-session-details" className="grid gap-3 rounded-lg border bg-muted/20 p-3">
                              <div className="grid min-w-0 grid-cols-2 gap-2">
                                <div className="col-span-full grid min-w-0 gap-1">
                                  <span className="text-xs font-medium text-muted-foreground">수업일</span>
                                  <LessonDatePicker required ariaLabel="수업일" value={text(normalizedLessonSessionDraft.sessionDate)}
                                    fallbackDate={selectedLessonSession.dateValue || normalizedScheduleRange?.dateFrom || `${normalizedReadMonthKey}-01`}
                                    onChange={(sessionDate) => updateNormalizedLessonSessionDraft({ sessionDate })} />
                                </div>
                                <LessonTimeFields date={normalizedLessonSessionDraft.sessionDate}
                                  startTime={text(normalizedLessonSessionDraft.startTime)} endTime={text(normalizedLessonSessionDraft.endTime)}
                                  onChange={(field, value) => updateNormalizedLessonSessionDraft({ [field]: value })} />
                                <label className="grid min-w-0 gap-1 text-xs font-medium text-muted-foreground">
                                  <span>선생님</span>
                                  <NativeSelect value={text(normalizedLessonSessionDraft.teacherCatalogId)} onChange={(event) => updateNormalizedLessonSessionDraft({ teacherCatalogId: event.target.value })}>
                                    <option value="">미배정</option>
                                    {normalizedLessonSessionDraft.teacherCatalogId && !teacherCatalogOptions.some((catalog) => catalog.id === normalizedLessonSessionDraft.teacherCatalogId) ? <option value={text(normalizedLessonSessionDraft.teacherCatalogId)}>{selectedLessonSession.teacherNameSnapshot || "현재 선생님"}</option> : null}
                                    {teacherCatalogOptions.map((catalog) => <option key={catalog.id} value={catalog.id}>{catalog.name}</option>)}
                                  </NativeSelect>
                                </label>
                                <label className="grid min-w-0 gap-1 text-xs font-medium text-muted-foreground">
                                  <span>강의실</span>
                                  <NativeSelect value={text(normalizedLessonSessionDraft.classroomCatalogId)} onChange={(event) => updateNormalizedLessonSessionDraft({ classroomCatalogId: event.target.value })}>
                                    <option value="">미배정</option>
                                    {normalizedLessonSessionDraft.classroomCatalogId && !classroomCatalogOptions.some((catalog) => catalog.id === normalizedLessonSessionDraft.classroomCatalogId) ? <option value={text(normalizedLessonSessionDraft.classroomCatalogId)}>{selectedLessonSession.classroomNameSnapshot || "현재 강의실"}</option> : null}
                                    {classroomCatalogOptions.map((catalog) => <option key={catalog.id} value={catalog.id}>{catalog.name}</option>)}
                                  </NativeSelect>
                                </label>
                              </div>
                              <Input value={normalizedLessonSessionDraft.correctionReason ?? ""} onChange={(event) => updateNormalizedLessonSessionDraft({ correctionReason: event.target.value || null })} placeholder="정정 사유 (마감 수업은 필수)" aria-label={`${selectedLessonSession.label} 정정 사유`} />
                            </div>
                          ) : null}
                        </div>
                      ) : (
                      <>
                        {pastCorrectionTarget ? <div className="mb-3 grid gap-2">
                          <Button type="button" size="form" variant="outline"
                            aria-label={`${pastCorrectionTarget.date} 과거 상태 정정`}
                            disabled={!pastCorrectionDraft || isLessonDesignSaving} onClick={openPastCorrection}>과거 상태 정정</Button>
                          {!pastCorrectionDraft ? <p className="text-sm text-muted-foreground">다른 일정 수정이 있습니다. 초안을 저장하거나 되돌린 뒤 정정해 주세요.</p> : null}
                        </div> : null}
                        <div className="grid grid-cols-4 gap-1.5 [&_button]:px-1" role="group" aria-label="회차 상태">
                          <Button
                            type="button"
                            size="sm"
                            aria-pressed={selectedLessonSessionEditableState === "active" || selectedLessonSessionEditableState === "force_active"}
                            variant={
                              selectedLessonSessionEditableState === "active" ||
                              selectedLessonSessionEditableState === "force_active"
                                ? "default"
                                : "outline"
                            }
                            onClick={() => handleLessonSessionStateChange(selectedLessonSession, "active")}
                          >
                            정상
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            aria-pressed={selectedLessonSessionEditableState === "exception"}
                            variant={selectedLessonSessionEditableState === "exception" ? "destructive" : "outline"}
                            onClick={() => handleLessonSessionStateChange(selectedLessonSession, "exception")}
                          >
                            휴강
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            aria-pressed={selectedLessonSessionEditableState === "makeup"}
                            variant={selectedLessonSessionEditableState === "makeup" ? "default" : "outline"}
                            onClick={() => handleLessonSessionStateChange(selectedLessonSession, "makeup")}
                          >
                            보강
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            aria-pressed={selectedLessonSessionEditableState === "tbd"}
                            variant={selectedLessonSessionEditableState === "tbd" ? "secondary" : "outline"}
                            onClick={() => handleLessonSessionStateChange(selectedLessonSession, "tbd")}
                          >
                            미정
                          </Button>
                        </div>

                        <div className="mt-3 grid gap-2">
                          {legacyLessonDetails && (legacyRegularLesson || selectedLessonSessionEditableState === "makeup" || selectedLessonSessionEditableState === "force_active" || legacyLessonDetails.startTime || legacyLessonDetails.endTime) ? (
                            <LegacyLessonScheduleFields date={selectedLessonSession.dateValue} value={legacyLessonDetails} teachers={teacherCatalogOptions} classrooms={classroomCatalogOptions}
                              onChange={value => updateLessonPlanDraft(current => setAuthoredLegacyLessonFields(current, selectedLessonSession.id, value, legacyLessonDetails))} />
                          ) : null}
                          {legacySelectedDefaults && legacyLessonDetails && (legacyEffectiveContext?.version === 1 ? legacyHasExplicitOverride : Object.values(legacyLessonDetails).some(value => !value)) ? <Button type="button" size="sm" variant="outline"
                            aria-label={`${selectedLessonSession.dateValue} ${legacyUsesSharedDateSettings ? "개별 설정 해제" : "기본 정보 적용"}`}
                            onClick={() => updateLessonPlanDraft(current => setAuthoredLegacyLessonFields(current, selectedLessonSession.id,
                              legacyEffectiveContext?.version === 1 ? {} : { ...legacySelectedDefaults, ...Object.fromEntries(Object.entries(legacyLessonDetails).filter(([, value]) => value)) },
                              legacyLessonDetails, legacyEffectiveContext?.version === 1))}>{legacyEffectiveContext?.version === 1 ? (legacyUsesSharedDateSettings ? "개별 설정 해제 · 날짜 설정 사용" : "기본 정보 사용") : "기본 정보 적용"}</Button> : null}
                          <Textarea
                            value={selectedLessonSessionEditableMemo}
                            onChange={(event) => handleLessonSessionMemoChange(selectedLessonSession, event.target.value)}
                            placeholder="메모"
                            aria-label={`${selectedLessonSession.label} 메모`}
                            rows={1}
                            className="max-h-40 min-h-9 resize-y overflow-y-auto py-2"
                          />
                          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
                            <div className="grid min-w-0 gap-1.5">
                              <span className="text-xs font-medium text-muted-foreground">보강일</span>
                              <LessonDatePicker
                                value={selectedLessonSessionEditableMakeupDate}
                                ariaLabel={`${selectedLessonSession.label} 보강일`}
                                fallbackDate={selectedLessonSession.dateValue}
                                clearable={false}
                                onChange={(date) => handleLessonSessionMakeupDateDirectChange(selectedLessonSession, date)}
                              />
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                  handleLessonSessionSubstitution(
                                    selectedLessonSession,
                                    selectedLessonSessionEditableMakeupDate,
                                  )
                                }
                                disabled={!selectedLessonSessionEditableMakeupDate}
                              >
                                보강 적용
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => handleLessonSessionClearSubstitution(selectedLessonSession)}
                              >
                                보강 해제
                              </Button>
                            </div>
                          </div>
                        </div>
                      </>
                      )
                    ) : null}

                  </div>
                ) : null}
              </div>
            );
          })
        ) : (
          <p className="px-2 py-3 text-sm text-muted-foreground">회차 없음</p>
        )}
      </div>
    </div>
    );
  };

  const generationPreviewList = generationPreview ? (
    <div aria-label="일정 생성 미리보기" className="border-t pt-2">
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="text-sm font-medium">{formatLessonMonthLabel(focusedLessonMonthKey)} 생성 미리보기</p>
        <Button type="button" variant="ghost" size="icon" className="size-11 md:size-9 [@media(any-pointer:coarse)]:size-11"
          aria-label="일정 생성 미리보기 닫기" disabled={generationSaving}
          onClick={() => setGenerationPreview(null)}>
          <X className="size-4" aria-hidden="true" />
        </Button>
      </div>
      {generationCandidates.length ? (
        <ul tabIndex={0} aria-label="생성 대상 일정" className="flex max-h-[min(12rem,24dvh)] flex-wrap gap-x-5 gap-y-2 overflow-y-auto rounded-sm text-sm tabular-nums focus-visible:outline-2 focus-visible:outline-ring">
          {generationCandidates.map(candidate => (
            <li key={text(candidate.sessionKey)}>
              <time>{text(candidate.sessionDate)}</time>{" "}
              <span className="text-muted-foreground">{candidate.status === "existing" ? "기존" : candidate.status === "manual-conflict" ? "수동 회차 있음" : "신규"}</span>
            </li>
          ))}
        </ul>
      ) : Number(generationPreview.requestedCount || 0) === 0 ? (
        <p className="text-sm text-muted-foreground">선택한 기간에 생성할 기본 시간표(요일·시간)가 없습니다. 수업관리에서 이 반의 기본 시간표를 먼저 등록해 주세요.</p>
      ) : <p className="text-sm text-muted-foreground">추가할 일정 없음</p>}
    </div>
  ) : null;
  const lessonDesignFeedback = (
    <>
      {generationPreviewList}
      {lessonDesignSaveNotice ? <p role="status" className="break-words text-sm text-muted-foreground">{lessonDesignSaveNotice}</p> : null}
      {lessonDesignSaveError ? (
        <Alert id="lesson-design-save-error" data-testid="lesson-design-save-error" variant="destructive" className="min-w-0">
          <AlertDescription tabIndex={0} aria-label="저장 오류 상세" className="max-h-[min(24rem,45dvh)] min-w-0 overflow-y-auto break-words rounded-sm focus-visible:outline-2 focus-visible:outline-ring">
            <p>{lessonDesignSaveError}</p>
            {lessonDesignSaveFeedback.conflicts ? <LessonSaveConflictDetails details={lessonDesignSaveFeedback.conflicts} /> : null}
            {lessonReadRetryNeeded ? <Button type="button" variant="outline" size="form" disabled={isLessonReadRetrying} onClick={() => void retryLessonDesignRead()}>{isLessonReadRetrying ? "불러오는 중" : "다시 불러오기"}</Button> : null}
          </AlertDescription>
        </Alert>
      ) : null}
    </>
  );
  const lessonDesignActionButtons = (
          <div
            data-testid="lesson-design-bottom-action-bar"
            className="flex flex-wrap items-center justify-end gap-2"
          >
            {requestedLessonReturnPath && !isLessonDesignPage ? (
              <Button
                type="button"
                variant="outline"
                size="form"
                className="shadow-none"
                data-testid="lesson-design-bottom-return"
                aria-label={lessonDesignReturnActionLabel}
                onClick={requestLessonDesignClose}
              >
                <ArrowLeft className="size-4" />
                {lessonDesignReturnLabel}
              </Button>
            ) : null}
            {canEditLessonPlan && (lessonPlanDirty || lessonSessionDirty) ? (
              <span data-lesson-draft-status role="status" className="whitespace-nowrap text-xs font-medium text-primary">
                {lessonSessionDirty ? `저장 전 ${totalNormalizedDirtyCount}건` : "저장 전"}
              </span>
            ) : null}
            {canEditLessonPlan && normalizedGenerationContext && generationPreview ? (
              <Button type="button" size="form" onClick={() => void confirmLessonSessionGeneration()} disabled={generationSaving || isNormalizedLessonSessionSaving || Number(generationPreview.manualConflictCount || 0) > 0 || Number(generationPreview.creatableCount || 0) === 0}>
                {generationSaving ? "생성 중" : Number(generationPreview.manualConflictCount || 0) > 0 ? "수동 회차 충돌" : Number(generationPreview.creatableCount || 0) === 0 ? "추가할 일정 없음" : `생성 확정 · 추가 ${Number(generationPreview.creatableCount || 0)}`}
              </Button>
            ) : null}
            {canEditLessonPlan && isNormalizedLessonSchedule ? (
              <Button
                type="button"
                size="form"
                className="px-5"
                data-testid="normalized-batch-save-button"
                onClick={() => void saveAllNormalizedLessonSessions()}
                aria-describedby={lessonDesignSaveError ? "lesson-design-save-error" : undefined}
                disabled={isNormalizedLessonSessionSaving || !lessonScheduleReadReady || normalizedMonthPending || totalNormalizedDirtyCount === 0}
              >
                {isNormalizedLessonSessionSaving ? "일정 저장 중" : totalNormalizedDirtyCount > 0 ? `일정 저장 (${totalNormalizedDirtyCount})` : "일정 저장"}
              </Button>
            ) : null}
            {canEditLessonPlan && !isNormalizedLessonSchedule ? (
            <Button
              ref={lessonPlanSaveButtonRef}
              type="button"
              size="form"
              className="px-5"
              onClick={handleSaveLessonPlan}
              aria-describedby={lessonDesignSaveError ? "lesson-design-save-error" : undefined}
              disabled={
                isLessonDesignSaving ||
                !lessonScheduleReadReady ||
                (lockedPeriodIds.size > 0 && !lessonPlanDirty) ||
                !lessonDesignSnapshot?.saveReadiness.ready
              }
            >
              {isLessonDesignSaving ? "일정 저장 중" : "일정 저장"}
            </Button>
            ) : null}
          </div>
  );
  const lessonDesignActions = (
    <div className="min-w-0 max-w-full space-y-3">
      {lessonDesignFeedback}
      {lessonDesignActionButtons}
    </div>
  );

  const noLessonPeriods = !isNormalizedLessonSchedule && lessonMonthReadPhase === "ready"
    && !lessonSidebarPeriods.length && !lessonDesignSnapshot?.sessions.length;
  const lessonDesignWorkspaceContent = (
    lessonDesignSnapshot ? (
      <div className="bg-background">
        <div
          className={cn(
            "grid min-w-0 gap-x-5 p-3 sm:p-4 lg:p-5",
            "[@media(any-pointer:coarse)]:[&_button]:min-h-11 [@media(any-pointer:coarse)]:[&_button[data-size=icon]]:min-w-11 [@media(any-pointer:coarse)]:[&_input]:min-h-11 [@media(any-pointer:coarse)]:[&_select]:min-h-11 [@media(any-pointer:coarse)]:[&_textarea]:min-h-11",
            "xl:grid-cols-[minmax(20rem,0.8fr)_minmax(0,1.2fr)]",
          )}
        >
          {lessonPlanDirty && !lessonDesignSnapshot.saveReadiness.ready ? (
            <p role="alert" className="col-span-full text-sm text-destructive">{lessonDesignSnapshot.saveReadiness.blockers[0]}</p>
          ) : null}
          <>
          <section
            id={LESSON_DESIGN_SECTION_IDS.periods}
            data-lesson-period-sidebar="true"
            className={cn("min-w-0 bg-background py-2 xl:col-start-1 xl:self-start xl:pr-4", isLessonDesignPage
              ? "xl:sticky xl:top-[var(--lesson-sticky-top)] xl:h-[calc(100dvh-var(--lesson-sticky-top)-1rem)] xl:overflow-y-auto xl:overscroll-contain [@media(max-height:600px)]:static [@media(max-height:600px)]:h-auto [@media(max-height:600px)]:overflow-visible"
              : "xl:sticky xl:top-0 xl:max-h-[calc(100dvh-8rem)] xl:overflow-y-auto xl:overscroll-contain")}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-lg font-semibold text-foreground">월별 회차</p>
              <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2 max-sm:w-full">
                {isNormalizedLessonSchedule ? (
                  <div className="flex min-w-0 items-center gap-2 text-sm max-sm:w-full">
                    <span className="shrink-0">조회·생성 월</span>
                    <LessonMonthPicker ariaLabel="일정 조회·생성 월" value={normalizedReadMonthKey} onChange={(month) => {
                      if (month !== normalizedReadMonthKey && totalNormalizedDirtyCount > 0) {
                        setLessonDesignSaveError(`저장 전 일정 변경 ${totalNormalizedDirtyCount}건이 있습니다. 먼저 일정 저장을 눌러 주세요.`);
                        return;
                      }
                      setFocusedLessonMonthKey(month); setGenerationPreview(null);
                    }} />
                  </div>
                ) : <>
                  <div className="flex min-w-0 flex-1 items-center gap-2 text-sm">
                    <span className="shrink-0 max-[379px]:sr-only">추가할 연월</span>
                    <LessonMonthPicker ariaLabel="추가할 연월" triggerRef={lessonMonthInputRef} value={lessonMonthToAddValue}
                      disabled={!canEditLessonPlan || !lessonScheduleReadReady} describedBy={lessonMonthAddition.error ? "lesson-month-add-error" : undefined}
                      onChange={value => setLessonMonthToAdd({ owner: text(selectedRow?.id), value })} />
                  </div>
                  <Button type="button" size="form" variant="outline" disabled={!canEditLessonPlan || !lessonScheduleReadReady || Boolean(lessonMonthAddition.error)} onClick={handleAddLessonPeriod}>
                    월 추가
                  </Button>
                </>}
              </div>
            </div>

            {!isNormalizedLessonSchedule && lessonMonthAddition.error ? <p id="lesson-month-add-error" role="status" className="mt-2 text-sm text-destructive">{lessonMonthAddition.error}</p> : null}

            {isNormalizedLessonSchedule ? <div data-lesson-annual-feedback role={annualLessonSummaryUnavailable ? "alert" : "status"} className={cn("mt-2 text-sm tabular-nums", annualLessonSummaryUnavailable ? "text-destructive" : "text-muted-foreground")}>
              {annualLessonSummaryUnavailable ? "월별 전체 회차를 확인하지 못했습니다. 선택한 월의 조회 결과는 유지됩니다."
                : annualLessonSummary.status === "loading" ? "월별 전체 회차를 조회하고 있습니다." : `${normalizedReadYear}년 전체 회차`}
              {annualLessonSummaryUnavailable ? <Button type="button" size="sm" variant="outline" className="ml-2"
                aria-label="월별 회차 집계 다시 조회" onClick={() => {
                  if (annualLessonSummaryMismatch) setNormalizedScheduleRefreshNonce(value => value + 1);
                  else setMonthSummaryRetryNonce(value => value + 1);
                }}>다시 조회</Button> : null}
            </div> : null}
            {(normalizedMonthPending || lessonMonthReadPhase === "error" || (!isNormalizedLessonSchedule && lessonMonthReadPhase === "loading")) ? (
              <div data-lesson-month-feedback role={lessonMonthReadPhase === "error" ? "alert" : "status"} className={cn("mt-2 text-sm tabular-nums", lessonMonthReadPhase === "error" ? "text-destructive" : "text-muted-foreground")}>
                {formatLessonMonthLabel(normalizedReadMonthKey)} {lessonMonthReadPhase === "error" ? "일정을 조회하지 못했습니다." : "일정을 조회하고 있습니다."}
                {isNormalizedLessonSchedule && normalizedLoadedMonth ? ` ${formatLessonMonthLabel(normalizedLoadedMonth)} 이전 조회 결과를 표시합니다.` : " 회차 수는 조회가 완료된 뒤 확인할 수 있습니다."}
                {!isNormalizedLessonSchedule && lessonMonthReadPhase === "error" ? <Button type="button" size="sm" variant="outline" className="ml-2" onClick={() => setNormalizedScheduleRefreshNonce(value => value + 1)}>다시 조회</Button> : null}
              </div>
            ) : null}
            {isNormalizedLessonSchedule ? (
              <>
                <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4" role="group" aria-label={`${normalizedReadYear}년 월별 회차`}>
                  {lessonSidebarPeriods.map((period) => {
                    const key = "monthKey" in period ? period.monthKey : buildLessonMonthKey(period.startDate);
                    const selected = key === normalizedReadMonthKey;
                    const pending = selected && normalizedMonthPending;
                    const failed = selected && normalizedMonthError;
                    const loaded = key === normalizedLoadedMonth && !pending && !failed;
                    const total = loaded ? loadedMonthTotal
                      : !annualLessonSummaryUnavailable ? annualLessonCounts?.get(Number(key.slice(5))) : undefined;
                    const count = total !== undefined ? `전체 ${total}회` : pending ? "조회 중" : failed ? "조회 오류" : "미조회";
                    const action = failed ? "다시 조회" : "조회";
                    return (
                      <div key={period.id} id={getLessonDesignPeriodDetailId(key)} data-lesson-month={key} className="min-w-0">
                        <Button
                          type="button"
                          variant={selected ? "secondary" : "outline"}
                          className={cn("h-auto min-h-14 w-full flex-col gap-0.5 whitespace-normal px-1 py-2 tabular-nums",
                            selected && "ring-1 ring-primary", failed && "text-destructive")}
                          aria-pressed={selected}
                          aria-disabled={selected && loaded || undefined}
                          aria-label={`${period.label} ${action}`}
                          aria-describedby={`lesson-month-count-${key}`}
                          disabled={pending}
                          onClick={() => {
                            if (failed) setNormalizedScheduleRefreshNonce(value => value + 1);
                            else if (!selected || !loaded) {
                              if (!selected && totalNormalizedDirtyCount > 0) {
                                setLessonDesignSaveError(`저장 전 일정 변경 ${totalNormalizedDirtyCount}건이 있습니다. 먼저 일정 저장을 눌러 주세요.`);
                                return;
                              }
                              setFocusedLessonMonthKey(key);
                              setGenerationPreview(null);
                            }
                          }}
                        >
                          <span>{Number(key.slice(5))}월</span>
                          <span id={`lesson-month-count-${key}`} className="text-xs text-muted-foreground">
                            <Badge variant="secondary" className="px-1.5 py-0 font-normal">{count}</Badge>
                            {failed ? <span className="block text-destructive">다시 조회</span> : null}
                            {pending && total !== undefined ? <span className="block">조회 중</span> : null}
                            {loaded && lessonMonthFiltersActive ? <span className="block">조건 {countNormalizedLessons(loadedPeriodSessions)}회</span> : null}
                            <span className="sr-only">{period.rangeLabel}</span>
                          </span>
                        </Button>
                      </div>
                    );
                  })}
                </div>
                {normalizedLoadedPeriod ? (
                  <div className="mt-4 @container space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span data-lesson-loaded-range className="text-sm font-medium tabular-nums">{normalizedLoadedPeriod.rangeLabel}</span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {canEditLessonPlan && normalizedGenerationContext ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            data-testid="normalized-session-generate-button"
                            disabled={generationSaving || isNormalizedLessonSessionSaving || normalizedMonthPending || normalizedMonthError}
                            onClick={() => void previewLessonSessionGeneration()}
                          >
                            {generationSaving ? "확인 중" : "회차 생성"}
                          </Button>
                        ) : null}
                        {canEditLessonPlan && activeLessonMonthRange?.isCustomRange ? (
                          <Button type="button" size="sm" variant="ghost"
                            disabled={isNormalizedLessonSessionSaving}
                            onClick={handleResetNormalizedMonthRange}>
                            기본 월 범위
                          </Button>
                        ) : null}
                        {loadedPeriodSessions.length > 0 ? (
                          <Button type="button" size="sm" variant="outline"
                            aria-expanded={lessonMonthDetailsOpen}
                            aria-label={`${normalizedLoadedPeriod.label} ${lessonMonthDetailsOpen ? "상세 닫기" : "상세 보기"}`}
                            disabled={normalizedMonthPending || normalizedMonthError}
                            onClick={() => setLessonMonthDetailsOpen(open => !open)}>
                            {lessonMonthDetailsOpen ? "상세 닫기" : "상세 보기"}
                          </Button>
                        ) : null}
                      </div>
                    </div>
                    {activeLessonMonthRange ? (
                      <div className="grid min-w-0 gap-2 @[24rem]:grid-cols-2">
                        {([
                          ["startDate", "시작일", activeLessonMonthRange.dateFrom],
                          ["endDate", "종료일", activeLessonMonthRange.dateTo],
                        ] as const).map(([field, label, fieldValue]) => (
                          <div key={field} className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-2 @[24rem]:block @[24rem]:space-y-1">
                            <p className="text-xs font-medium text-muted-foreground">{label}</p>
                            <LessonDatePicker
                              disabled={!canEditLessonPlan}
                              ariaLabel={`${Number(normalizedReadMonthKey.slice(5))}월 ${label}`}
                              clearable={false}
                              value={fieldValue}
                              fallbackDate={fieldValue}
                              onChange={(value) => handleNormalizedMonthRangeChange(field, value)}
                            />
                          </div>
                        ))}
                      </div>
                    ) : null}
                    {lessonMonthDetailsOpen && loadedPeriodSessions.length > 0
                      ? renderLessonMonthSessionDetails(loadedPeriodSessions) : null}
                  </div>
                ) : null}
              </>
            ) : (
              <div className="mt-2">
                {lockedPeriodIds.size > 0 ? (
                  <div className="space-y-2 py-2">
                    <p role="status" className="text-sm text-muted-foreground">
                      구간을 구별할 수 없어 ‘확인 필요’로 표시된 기간의 날짜 변경과 삭제를 막았습니다.
                    </p>
                    {lessonMonthReadPhase === "ready" && lockedPeriodSessions.length > 0 ? (
                      <Button type="button" variant="outline" size="sm" aria-expanded={lockedDetailsOpen}
                        onClick={() => {
                          if (!lockedDetailsOpen) markPendingLessonSessionSelection(lockedPeriodSessions[0].id);
                          setLessonMonthDetailsOpen(!lockedDetailsOpen);
                        }}>
                        확인 필요 {lockedPeriodSessions.length}회 {lockedDetailsOpen ? "상세 닫기" : "함께 보기"}
                      </Button>
                    ) : null}
                    {lockedDetailsOpen && lessonMonthReadPhase === "ready" ? renderLessonMonthSessionDetails(lockedPeriodSessions) : null}
                  </div>
                ) : null}
                {lessonSidebarPeriods.length > 0 ? (
                  lessonSidebarPeriods.map((period, index) => {
                    const locked = lockedPeriodIds.has(period.id);
                    const periodStartMonthKey = buildLessonMonthKey(period.startDate);
                    const savedPeriods = (lessonPlanBaseline?.billingPeriods || []) as Record<string, unknown>[];
                    const addedMonthBounds = savedPeriods.some(saved => text(saved.id) === period.id) ? null
                      : legacyAddedMonthBounds(lessonAddedMonthsRef.current.get(period.id) || "");
                    const periodSessions = locked ? [] : filteredLessonSessions
                      .filter(
                        (session) =>
                          session.periodId === period.id ||
                              (!text(session.periodId) && periodStartMonthKey && session.monthKey === periodStartMonthKey),
                      )
                      .sort(compareLessonSessionsByDate);
                    const periodMonthKey = periodStartMonthKey || periodSessions[0]?.monthKey || "";
                    const hasMonthAnchor = !locked || !lessonSidebarPeriods.some((other, otherIndex) =>
                      (otherIndex < index || !lockedPeriodIds.has(other.id)) && buildLessonMonthKey(other.startDate) === periodMonthKey);
                    const periodReadState = lessonMonthReadPhase;
                    const periodSessionMonthKeys = [
                      ...new Set(periodSessions.map((session) => text(session.monthKey)).filter(Boolean)),
                    ];
                    const periodHasActiveMonth = periodSessionMonthKeys.includes(activeLessonMonthKey);
                    const periodSelectedSession =
                      periodSessions.find((session) => session.id === selectedLessonSession?.id) ||
                      periodSessions[0] ||
                      null;
                    const isPeriodDetailsOpen = Boolean(
                      !locked && !lockedDetailsOpen && lessonMonthDetailsOpen &&
                        ((periodMonthKey && activeLessonMonthKey === periodMonthKey) ||
                          periodHasActiveMonth ||
                          periodSessions.some((session) => session.id === selectedLessonSession?.id)),
                    );
                    const handlePeriodDetailToggle = () => {
                      if (periodMonthKey) {
                        focusLessonMonthKey(periodMonthKey);
                      }
                      if (periodSelectedSession) {
                        markPendingLessonSessionSelection(periodSelectedSession.id);
                      }
                      setLessonMonthDetailsOpen((current) =>
                        periodMonthKey && activeLessonMonthKey === periodMonthKey ? !current : true,
                      );
                    };

                    return (
                      <div
                        key={locked ? `locked-${index}-${period.id}` : period.id}
                        id={hasMonthAnchor ? getLessonDesignPeriodDetailId(periodMonthKey || period.id) : undefined}
                        className="@container scroll-mt-[var(--lesson-sticky-top,7rem)] border-t py-3 first:border-t-0"
                      >
                        {periodSessionMonthKeys.map((monthKey) =>
                          monthKey === periodMonthKey ? null : (
                            <span
                              key={`${period.id}-${monthKey}-anchor`}
                              id={getLessonDesignPeriodDetailId(monthKey)}
                              className="block scroll-mt-24"
                              aria-hidden="true"
                            />
                          ),
                        )}
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-medium text-foreground">{period.label}</p>
                            <Badge variant="secondary">{locked ? "확인 필요" : periodReadState === "ready"
                              ? `${countLessonGroupSessions(periodSessions, isNormalizedLessonSchedule)}회`
                              : periodReadState === "loading" ? "조회 중" : periodReadState === "error" ? "조회 오류" : "미조회"}</Badge>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {periodReadState === "ready" && periodSessions.length > 0 ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                aria-label={`${period.label} ${isPeriodDetailsOpen ? "상세 닫기" : "상세 보기"}`}
                                aria-expanded={isPeriodDetailsOpen}
                                onClick={handlePeriodDetailToggle}
                              >
                                {isPeriodDetailsOpen ? "상세 닫기" : "상세 보기"}
                              </Button>
                            ) : null}
                            {canEditLessonPlan ? (
                              <Button type="button" size="icon" variant="destructive-ghost"
                                aria-label={`${period.label} 삭제`}
                                onClick={(event) => {
                                  periodRemovalFocusRef.current = event.currentTarget;
                                  setPeriodRemoval({ periodId: period.id, source: lessonPlanSourceKey, draft: lessonPlanDraft, label: period.label, range: period.rangeLabel });
                                }}
                                disabled={locked || isLessonDesignSaving || !lessonScheduleReadReady || lessonDesignSnapshot.billingPeriods.length <= 1}>
                                <Trash2 className="size-4" aria-hidden="true" />
                              </Button>
                            ) : null}
                          </div>
                        </div>
                        <div className="mt-2 grid min-w-0 gap-2 @[24rem]:grid-cols-2">
                          {([["startDate", "시작일"], ["endDate", "종료일"]] as const).map(([field, label]) => (
                            <div key={field} className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-2 @[24rem]:block @[24rem]:space-y-1">
                              <p className="text-xs font-medium text-muted-foreground">{label}</p>
                              <LessonDatePicker
                                disabled={locked || !canEditLessonPlan || !lessonScheduleReadReady || isLessonDesignSaving}
                                ariaLabel={`${period.label} ${label}`}
                                addedMonthRange={addedMonthBounds
                                  ? (field === "startDate"
                                    ? { startDate: addedMonthBounds.prevMonthStart, endDate: addedMonthBounds.monthEnd }
                                    : { startDate: addedMonthBounds.monthStart, endDate: addedMonthBounds.nextMonthEnd })
                                  : null}
                                value={period[field]}
                                fallbackDate={period.startDate || period.endDate}
                                onChange={(value) => handleLessonPeriodChange(period.id, field, value)}
                              />
                            </div>
                          ))}
                        </div>
                        {isPeriodDetailsOpen && periodReadState === "ready" ? renderLessonMonthSessionDetails(periodSessions) : null}
                      </div>
                    );
                  })
                ) : (
                  <div className="rounded-[var(--radius-surface)] border border-dashed px-4 py-6 text-sm text-muted-foreground">
                    {noLessonPeriods && canEditLessonPlan ? "수업을 시작할 월을 추가해 주세요." : "편성된 월이 없습니다."}
                  </div>
                )}
              </div>
            )}
            <Dialog open={Boolean(removalTarget)} onOpenChange={open => { if (!open) setPeriodRemoval(null); }}>
              {removalTarget ? <ConfirmationDialogContent
                title={`${removalTarget.label} 일정 삭제`}
                description={`${removalTarget.range} 구간과 수업 ${removedSessionCount}회를 삭제합니다. 일정 저장을 눌러야 반영됩니다.`}
                confirmLabel="삭제"
                returnFocusRef={periodRemovalFocusRef}
                onCancel={() => setPeriodRemoval(null)}
                onConfirm={() => {
                  periodRemovalFocusRef.current = lessonMonthInputRef.current;
                  handleRemoveLessonPeriod(removalTarget.periodId);
                  setPeriodRemoval(null);
                }}
              /> : null}
            </Dialog>
          </section>

          {!noLessonPeriods ? (
          <section
            id={LESSON_DESIGN_SECTION_IDS.calendar}
            className={cn("min-w-0 border-t bg-background py-3 xl:col-start-2 xl:border-l xl:border-t-0 xl:px-5", !isLessonDesignPage && "xl:row-span-2")}
          >
                  <p className="text-lg font-semibold text-foreground">{isMobile ? "회차 목록" : "캘린더"}</p>
                  <p className="sr-only" aria-live="polite">{calendarLiveAnnouncement}</p>
                  <div className="mt-3">
                    {lessonCalendarMonths.length > 0 ? (
                      <div className="space-y-4">
                        {(() => {
                          const renderedCalendarMonthKeys = new Set(lessonCalendarMonths.map((item) => item.key));
                          return lessonCalendarMonths.map((month) => {
                          const monthPreviewSessions = Array.from(month.sessionsByDate.values()).flat();
                          const accentColor = monthPreviewSessions[0]?.billingColor || "#216e4e";
                          const cells = isMobile ? [] : buildLessonCalendarCells(month.year, month.month);

                          return (
                            <div
                              key={month.key}
                              data-lesson-calendar-month={month.key}
                              className="rounded-[var(--radius-surface)] border bg-background p-3 sm:p-4"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-3">
                                <div className="flex items-center gap-3">
                                  <span className="size-2.5 rounded-full" style={{ backgroundColor: accentColor }} />
                                  <div className="space-y-1">
                                    <p className="text-base font-semibold text-foreground">
                                      {month.year}년 {month.month + 1}월
                                    </p>
                                  </div>
                                </div>
                              </div>

                              <div className="mt-4 space-y-3">
                                {isMobile ? (
                                <div data-testid="lesson-mobile-session-list" className="grid gap-2">
                                  {monthPreviewSessions.length === 0 && generationCandidates.length > 0 ? (
                                    <p className="py-2 text-sm text-muted-foreground">미리보기 대상 회차는 아래 생성 미리보기에서 확인한 뒤 생성 확정을 눌러 주세요.</p>
                                  ) : null}
                                  {monthPreviewSessions.map((session) => {
                                    const mobileSessionSurface = getScheduleStateSurface(session.scheduleState);
                                    const mobileSessionSurfaceStyle = getLessonCalendarSessionSurfaceStyle(
                                      session.scheduleState,
                                      session.billingColor || accentColor,
                                    );
                                    const mobileSessionDateKey = text(session.dateValue);
                                    const isSelectedMobileSession = selectedLessonSession?.id === session.id;

                                    return (
                                      <button
                                        key={`lesson-mobile-calendar-session-${session.id}`}
                                        type="button"
                                        aria-pressed={isSelectedMobileSession}
                                        style={mobileSessionSurfaceStyle}
                                        className={cn(
                                          "flex min-h-14 items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left transition-colors",
                                          mobileSessionSurface.className,
                                          isSelectedMobileSession &&
                                            "ring-2 ring-primary/70 ring-offset-2 ring-offset-background",
                                        )}
                                        onClick={() => {
                                          if (mobileSessionDateKey) {
                                            setSelectedLessonCalendarDate(mobileSessionDateKey);
                                          }
                                          markPendingLessonSessionSelection(session.id);
                                          setLessonMonthDetailsOpen(true);
                                          if (isNormalizedLessonSchedule) setNormalizedLessonSessionDetailsOpenSessionId(session.id);
                                          pendingInlineEditorRef.current = session.id;
                                          setInlineEditorRequest(value => value + 1);
                                        }}
                                      >
                                        <span className="min-w-0">
                                          <span className="block truncate text-sm font-semibold">{session.label}</span>
                                          <span className={cn("block truncate text-xs", mobileSessionSurface.mutedClassName)}>
                                            {session.dateLabel}
                                            {session.startTime && session.endTime ? ` · ${session.startTime}–${session.endTime}` : ""}
                                          </span>
                                          {dirtyNormalizedSessionIds.has(session.id) ? <span className="text-xs text-primary">저장 전</span> : null}
                                        </span>
                                        <Badge variant="secondary" className="shrink-0 rounded-md">
                                          {session.scheduleStateLabel}
                                        </Badge>
                                      </button>
                                    );
                                  })}
                                </div>
                                ) : (
                                <div
                                  data-testid="lesson-desktop-calendar"
                                  className="grid grid-cols-7 gap-1 text-[11px] font-medium text-muted-foreground"
                                >
                                  {DAY_LABELS.map((dayLabel) => (
                                    <div key={`${month.key}-${dayLabel}`} className="flex h-8 items-center justify-center rounded-md bg-background/55">
                                      {dayLabel}
                                    </div>
                                  ))}
                                  {cells.map((cell) => {
                                  const dateKey = `${cell.date.getFullYear()}-${String(cell.date.getMonth() + 1).padStart(2, "0")}-${String(cell.date.getDate()).padStart(2, "0")}`;
                                  const daySessions = month.sessionsByDate.get(dateKey) || [];
                                  const previewCandidates = generationCandidates.filter(candidate => candidate.sessionDate === dateKey);
                                  const primarySession = getLessonCalendarPrimarySession(daySessions);
                                  const calendarStateEntry =
                                    ((normalizedLessonPlan?.sessionStates || {}) as Record<
                                      string,
                                      Record<string, unknown>
                                    >)[dateKey] || null;
                                  const calendarState =
                                    text(calendarStateEntry?.state) || primarySession?.scheduleState || "";
                                  const hasBaseSession = Array.isArray(normalizedLessonPlan?.selectedDays)
                                    ? (normalizedLessonPlan.selectedDays as Array<string | number>)
                                        .map((value) => Number(value))
                                        .includes(cell.date.getDay())
                                    : false;
                                  const primaryScheduleSurface = primarySession
                                    ? getScheduleStateSurface(primarySession.scheduleState)
                                    : null;
                                  const primarySessionAccentColor = primarySession?.billingColor || accentColor;
                                  const primarySessionSurfaceStyle = primarySession
                                    ? getLessonCalendarSessionSurfaceStyle(
                                        primarySession.scheduleState,
                                        primarySessionAccentColor,
                                      )
                                    : undefined;
                                   const isSelectedCalendarSession = daySessions.some(
                                     (session) => session.id === selectedLessonSession?.id,
                                   ) || selectedLessonCalendarDate === dateKey;
                                   const dateReadOnly = isReadOnlyLessonDate(dateKey);
                                   const cellMonthKey = dateKey.slice(0, 7);
                                   const isUnownedOutsideCell = !cell.isCurrentMonth && !renderedCalendarMonthKeys.has(cellMonthKey);
                                   const cellInAnyBillingPeriod = isNormalizedLessonSchedule
                                     ? Boolean(activeLessonMonthRange && isDateWithinRange(dateKey, activeLessonMonthRange.dateFrom, activeLessonMonthRange.dateTo))
                                     : lessonSidebarPeriods.some((period) => isDateWithinRange(dateKey, period.startDate, period.endDate));
                                   const canToggleCalendarDate = lessonScheduleReadReady && (
                                     !canEditLessonPlan || dateReadOnly
                                       ? Boolean(primarySession)
                                       : cell.isCurrentMonth || Boolean(primarySession) || (isUnownedOutsideCell && cellInAnyBillingPeriod)
                                   );
                                   const isDraggableCell = canEditLessonPlan && lessonScheduleReadReady && !dateReadOnly && daySessions.length === 1 && Boolean(primarySession) && primarySession?.scheduleState !== "makeup";
                                   const isCalendarDragSource = lessonCalendarDragSource === dateKey;
                                   const isCalendarDropTarget = lessonCalendarDropTarget === dateKey;
                                   const CellTag = canToggleCalendarDate ? "button" : "div";
                                   const calendarAction = !canEditLessonPlan || dateReadOnly
                                     || daySessions.length > 1 || primarySession?.originalDate ? "회차 보기" : "상태 전환";

                                   return (
                                     <CellTag
                                       key={`${month.key}-${dateKey}`}
                                       data-lesson-calendar-date={dateKey}
                                       title={canToggleCalendarDate ? calendarAction : undefined}
                                       aria-description={canToggleCalendarDate ? calendarAction : undefined}
                                       data-lesson-calendar-state={calendarState}
                                       data-lesson-calendar-session-id={primarySession?.id || ""}
                                       data-lesson-calendar-accent={primarySessionAccentColor}
                                       {...(canToggleCalendarDate ? { type: "button" as const } : {})}
                                       aria-label={
                                         canToggleCalendarDate
                                           ? `${dateKey} ${daySessions.length > 1 ? daySessions.map((session) => session.scheduleStateLabel).join(" · ") : calendarState === "skipped" ? "해제된 일정" : primarySession ? getScheduleStateLabel(calendarState) : "일정 없음"}`
                                           : undefined
                                       }
                                       draggable={isDraggableCell}
                                       style={primarySessionSurfaceStyle}
                                       onDragStart={(event) => {
                                         if (!isDraggableCell) {
                                           return;
                                         }
                                         event.dataTransfer.effectAllowed = "move";
                                         event.dataTransfer.setData("text/plain", dateKey);
                                         setSelectedLessonCalendarDate(dateKey);
                                         setLessonCalendarDragSource(dateKey);
                                       }}
                                       onDragEnd={() => {
                                         setLessonCalendarDragSource("");
                                         setLessonCalendarDropTarget("");
                                       }}
                                       onDragOver={(event) => {
                                         if (
                                           !canEditLessonPlan ||
                                           dateReadOnly ||
                                           !lessonCalendarDragSource ||
                                           lessonCalendarDragSource === dateKey
                                         ) {
                                           return;
                                         }
                                         event.preventDefault();
                                         event.dataTransfer.dropEffect = "move";
                                         setLessonCalendarDropTarget(dateKey);
                                       }}
                                       onDragLeave={() => {
                                         if (lessonCalendarDropTarget === dateKey) {
                                           setLessonCalendarDropTarget("");
                                         }
                                       }}
                                       onDrop={(event) => {
                                         if (
                                           !canEditLessonPlan ||
                                           dateReadOnly ||
                                           !lessonCalendarDragSource ||
                                           lessonCalendarDragSource === dateKey
                                         ) {
                                           return;
                                         }
                                         event.preventDefault();
                                         handleLessonCalendarDrop(dateKey);
                                       }}
                                       className={cn(
                                         "flex min-h-[4.75rem] min-w-0 flex-col overflow-hidden rounded-md border px-1.5 py-1.5 text-left align-top transition-colors",
                                         primarySession
                                           ? primaryScheduleSurface?.className
                                           : canToggleCalendarDate
                                              ? "bg-background/75 hover:border-primary/50 hover:bg-background/95"
                                              : cell.isCurrentMonth
                                                ? "bg-background/65"
                                                : "bg-background/35 text-muted-foreground/50",
                                         isDraggableCell && "cursor-grab select-none active:cursor-grabbing [-webkit-user-select:none]",
                                         isSelectedCalendarSession && "ring-2 ring-primary/70 ring-offset-2 ring-offset-background",
                                         isCalendarDragSource && "opacity-70 ring-2 ring-primary/40",
                                         isCalendarDropTarget && "bg-primary/10 ring-2 ring-primary",
                                       )}
                                       onPointerDown={handleLessonCalendarPointerDown}
                                       onClick={() => {
                                         if (!canToggleCalendarDate) return;
                                         handleLessonCalendarDateClick(dateKey, {
                                           hasSession: Boolean(primarySession),
                                           hasBaseSession,
                                           isMakeup: Boolean(primarySession?.originalDate),
                                         });
                                       }}
                                     >
                                       <span className="flex w-full flex-wrap items-center justify-between gap-1 text-xs font-semibold tabular-nums">
                                         {!cell.isCurrentMonth && (primarySession || cellInAnyBillingPeriod) ? `${cell.date.getMonth() + 1}/${cell.date.getDate()}` : cell.date.getDate()}
                                         {daySessions.some(row => dirtyNormalizedSessionIds.has(row.id)) ? <span className="text-primary">저장 전</span> : null}
                                       </span>
                                      {previewCandidates.map(candidate => <span key={text(candidate.sessionKey)} className="text-xs text-muted-foreground">{candidate.status === "creatable" ? "생성 예정" : candidate.status === "manual-conflict" ? "수동 회차" : "기존 일정"}</span>)}
                                      {primarySession ? (
                                        <div className="flex w-full min-w-0 flex-1 flex-col items-center justify-center gap-1 text-center">
                                          <Badge
                                            variant="secondary"
                                            className="max-w-full whitespace-normal break-keep px-1.5 text-xs font-semibold"
                                          >
                                            {primarySession.label}
                                          </Badge>
                                          <p
                                            className={cn(
                                              "truncate text-xs font-semibold",
                                              primaryScheduleSurface?.mutedClassName,
                                            )}
                                          >
                                            {primarySession.scheduleStateLabel}
                                          </p>
                                          {daySessions.filter((session) => session.id !== primarySession.id).map((session) => (
                                            <p
                                              key={session.id}
                                              data-lesson-calendar-session-id={session.id}
                                              className={cn(
                                                "text-[11px]",
                                                getScheduleStateSurface(session.scheduleState)?.mutedClassName,
                                              )}
                                            >
                                              {session.label} · {session.scheduleStateLabel}
                                            </p>
                                          ))}

                                        </div>
                                      ) : null}
                                    </CellTag>
                                  );
                                })}
                                </div>
                                )}
                              </div>
                            </div>
                          );
                        });
                        })()}
                      </div>
                    ) : isNormalizedLessonSchedule || lessonMonthReadPhase !== "ready" ? (
                      <div data-lesson-calendar-empty className="rounded-[var(--radius-surface)] border border-dashed px-4 py-6 text-sm text-muted-foreground">
                        {lessonMonthReadPhase === "error" ? `${formatLessonMonthLabel(normalizedReadMonthKey)} 일정을 조회하지 못했습니다.`
                          : normalizedMonthPending || lessonMonthReadPhase === "loading" ? `${formatLessonMonthLabel(normalizedReadMonthKey)} 일정을 조회하고 있습니다.`
                            : lessonMonthFiltersActive ? "현재 조건에 맞는 일정이 없습니다."
                              : `${formatLessonMonthLabel(normalizedReadMonthKey)} 등록된 일정이 없습니다.`}
                        {isNormalizedLessonSchedule && lessonMonthReadPhase === "ready" && !normalizedMonthPending && !lessonMonthFiltersActive && canEditLessonPlan && normalizedGenerationContext ? (
                          <>
                            <p className="mt-2 text-xs text-muted-foreground">
                              시작일·종료일을 확인한 뒤 회차 생성을 누르면 기본 시간표 기준으로 달력에 생성 예정 회차가 표시됩니다.
                            </p>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="mt-3"
                              data-testid="normalized-empty-session-generate-button"
                              disabled={generationSaving || isNormalizedLessonSessionSaving}
                              onClick={() => void previewLessonSessionGeneration()}
                            >
                              {generationSaving ? "확인 중" : "회차 생성"}
                            </Button>
                          </>
                        ) : null}
                        {lessonMonthFiltersActive ? <Button type="button" size="sm" variant="outline" className="mt-3 block" onClick={() => { setSelectedLessonPeriodId("all"); setSelectedLessonScheduleState("all"); }}>조건 초기화</Button> : null}
                      </div>
                    ) : !isNormalizedLessonSchedule && lessonSidebarPeriods.length > 0 && Array.isArray(normalizedLessonPlan?.selectedDays) && normalizedLessonPlan.selectedDays.length === 0 ? (
                      <div className="rounded-[var(--radius-surface)] border border-dashed px-4 py-6 text-sm text-muted-foreground">
                        <div className="space-y-2">
                          <p className="font-medium text-foreground">수업 기본 요일이 등록되어 있지 않습니다.</p>
                          <p>수업 기본 요일이 등록되어 있지 않아 회차를 자동 생성할 수 없습니다. 수업관리에서 요일·시간표를 먼저 입력해 주세요.</p>
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-[var(--radius-surface)] border border-dashed px-4 py-6 text-sm text-muted-foreground">
                        <div className="space-y-3">
                          <p className="font-medium text-foreground">현재 필터에 맞는 생성 일정이 없습니다.</p>
                          {lessonScopeSummaryBadges.length > 0 ? (
                            <div className="flex flex-wrap gap-2">
                              {lessonScopeSummaryBadges.map((item) => (
                                <Badge key={`calendar-empty-${item.key}`} variant="outline">
                                  {item.label}
                                </Badge>
                              ))}
                            </div>
                          ) : null}
                          <p>일정 생성 범위를 다시 넓혀 캘린더 기준 회차를 확인합니다.</p>
                          <div className="flex flex-wrap gap-2">
                            <Button type="button" size="sm" variant="outline" onClick={() => resetLessonDesignFilters("default")}>
                              월 선택으로 돌아가기
                            </Button>
                            <Button type="button" size="sm" onClick={() => resetLessonDesignFilters("all")}>
                              모든 월 보기
                            </Button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
          </section>
          ) : null}
          </>

          {!isLessonDesignPage ? lessonDesignActions : null}
        </div>
      </div>
    ) : null
);

  const classScheduleWorkspaceContent = (
    <>
      <div className="flex flex-col gap-6">
      {error ? (
        <div className="px-4 sm:px-5 lg:px-6">
          <Alert variant="destructive">
            <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
              <span>{error}</span>
              <Button type="button" size="sm" variant="outline" onClick={() => void refresh()}>다시 시도</Button>
            </AlertDescription>
          </Alert>
        </div>
      ) : null}

      <div className="px-4 sm:px-5 lg:px-6">
        <AcademicFilterToolbar
          searchValue={search}
          searchPlaceholder="반명, 선생님, 시간표로 검색"
          onSearchChange={searchInput.onChange}
          onSearchCompositionStart={searchInput.onCompositionStart}
          onSearchCompositionEnd={searchInput.onCompositionEnd}
          onSearchSubmit={searchInput.onSubmit}
          filters={[
            {
              label: "과목",
              value: subject,
              options: model.filterOptions.subjects,
              placeholder: "전체 과목",
              onChange: setSubject,
            },
            {
              label: "학년",
              value: grade,
              options: model.filterOptions.grades,
              placeholder: "전체 학년",
              onChange: setGrade,
            },
            {
              label: "선생님",
              value: teacher,
              options: model.filterOptions.teachers,
              placeholder: "전체 선생님",
              onChange: setTeacher,
            },
          ]}
        />
      </div>

      <div className="px-4 sm:px-5 lg:px-6">
        <section
          data-testid="class-schedule-database-view"
          className="overflow-hidden rounded-lg border border-border/70 bg-background shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-muted/20 px-4 py-3">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <p className="text-sm font-semibold text-foreground">수업 목록</p>
              <Badge variant="outline">전체 {Number(data.stats.total || 0)}개</Badge>
              <Badge variant="outline">표시 {model.rows.length}개</Badge>
              {model.rows.some((row) => row.warningText) ? <Badge variant="outline">경고 {model.rows.filter((row) => row.warningText).length}</Badge> : null}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span>{model.syncGroupCards.length}개 동기 그룹</span>

            </div>
          </div>

          {model.syncGroupCards.length > 0 ? (
            <div
              data-testid="class-schedule-sync-group-bar"
              className="flex gap-2 overflow-x-auto border-b px-4 py-2"
            >
              {model.syncGroupCards.map((group) => {
                const isSelected = selectedSyncGroupCardId === group.id;

                return (
                  <button
                    key={group.id}
                    type="button"
                    aria-pressed={isSelected}
                    aria-label={`${group.name || group.id} 대표 수업 열기`}
                    className={cn(
                      "inline-flex h-8 max-w-72 shrink-0 items-center gap-2 rounded-md border px-3 text-xs font-medium transition-colors",
                      isSelected
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border/70 bg-background hover:bg-muted/50",
                    )}
                    onClick={() => {
                      const nextGroupId = isSelected ? "" : group.id;
                      const nextClassId = group.members[0]?.classId || "";
                      setSelectedSyncGroupCardId(nextGroupId);
                      selectedClassIdRef.current = nextClassId;
                      lessonMutationLifecycleRef.current?.enter(nextClassId);
                      setSelectedClassId(nextClassId);
                    }}
                  >
                    <span className="truncate">{group.name || group.id}</span>
                    <span className={cn("rounded px-1.5", isSelected ? "bg-primary-foreground/20" : "bg-muted")}>
                      {group.memberCount}
                    </span>
                    {group.warningText ? (
                      <Badge variant={isSelected ? "secondary" : "outline"} className="h-5 rounded px-1.5 text-[11px]">
                        점검
                      </Badge>
                    ) : null}
                  </button>
                );
              })}
            </div>
          ) : null}

          <div className="p-3 md:p-4">
            {model.rows.length === 0 ? (
              <div className="text-muted-foreground flex min-h-72 items-center justify-center border border-dashed text-sm">
                선택한 조건에 맞는 수업일정이 없습니다.
              </div>
            ) : (
              <>
                <div data-testid="class-schedule-mobile-list" className="grid gap-2 md:hidden">
                  {model.rows.map((row) => {
                    const scheduleProgressState = getClassScheduleProgressState(row.raw?.classItem, !actorScope ? "forbidden" : error ? "error" : loading || !dataMatchesCurrentScope ? "loading" : "accepted");
                    const progress = formatClassScheduleProgress({ completedSessions: row.completedSessions, sessionCount: row.sessionCount, state: scheduleProgressState });
                    const isSelected = selectedClassId === row.id;
                    const snapshot = rowSnapshotById.get(row.id);
                    const nextSessionId = snapshot?.nextSessionId || row.nextActionSessionId || "";
                    const designSectionId = nextSessionId
                      ? LESSON_DESIGN_SECTION_IDS.board
                      : LESSON_DESIGN_SECTION_IDS.periods;

                    return (
	                      <article
	                        key={`class-schedule-mobile-card-${row.id}`}
	                        data-testid={`class-schedule-mobile-card-${row.id}`}
	                        role="link"
	                        tabIndex={0}
	                        aria-label={`${row.title} 일정 상세 열기`}
	                        className={cn(
	                          "min-w-0 cursor-pointer rounded-lg border bg-background px-3 py-3 text-sm transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
	                          isSelected ? "border-primary bg-muted/60" : "border-border/70",
	                        )}
	                        onClick={() => openClassScheduleOfficialDetail(row)}
	                        onKeyDown={(event) => handleClassScheduleRowKeyDown(event, row)}
	                      >
                        <div className="flex min-w-0 items-start justify-between gap-3">
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Badge>{row.subject || "과목 미정"}</Badge>
                              {row.grade ? <Badge variant="secondary">{row.grade}</Badge> : null}
                              {row.syncGroupName ? <Badge variant="outline">{row.syncGroupName}</Badge> : null}
                            </div>
	                            <Link
	                              href={buildOfficialClassScheduleDetailHref(row, classScheduleReturnPath)}
	                              className="block text-base font-semibold leading-5 break-keep underline-offset-4 hover:underline"
	                              onClick={(event) => {
	                                event.stopPropagation();
	                                rememberClassScheduleListPosition();
	                              }}
	                            >
                              {row.title}
                            </Link>
                            <p className="text-muted-foreground leading-5 break-keep">
                              {row.teacher || "선생님 미정"}
                            </p>
                          </div>
                          <span className="shrink-0 text-sm font-semibold text-foreground">{progress.label}</span>
                        </div>

                        <div className="mt-3 grid gap-2">
                          <div className="min-w-0 rounded-md bg-muted/40 px-3 py-2">
                            <p className="font-medium leading-5 break-keep">{row.scheduleLabel || "시간표 미정"}</p>
                            <p className="text-muted-foreground leading-5">
                              {scheduleProgressState === "accepted" ? `계획 ${row.latestPlannedSessionIndex}회차 · 실제 ${row.latestActualSessionIndex}회차` : "회차는 상세에서 확인"}
                            </p>
                          </div>

                          <div className="min-w-0 rounded-md border bg-background px-3 py-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="font-medium leading-5">다음 작업</p>
                              {nextSessionId ? <Badge variant={snapshot?.nextSessionTone || "outline"}>{snapshot?.nextSessionMeta}</Badge> : null}
                            </div>
                            <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted-foreground">
                              {scheduleProgressState === "accepted" ? snapshot?.pendingSessionSummary || "업데이트 대기 회차가 없습니다." : "상세에서 다음 회차 확인"}
                            </p>
                          </div>

                          {progress.percent !== null ? <div className="flex items-center gap-2">
                            <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-muted">
                              <div
                                className="h-full rounded-full bg-primary"
                                style={{ width: `${Math.min(progress.percent ?? 0, 100)}%` }}
                              />
                            </div>
                            <span className="shrink-0 text-xs text-muted-foreground">
                              {progress.countLabel}
                            </span>
                          </div> : null}

                          {row.warningText ? (
                            <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 leading-5 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                              {row.warningText}
                            </div>
                          ) : null}

                          <div className="flex flex-wrap justify-end gap-2 pt-1">
                            <Button asChild type="button" size="sm" variant="outline" className="h-8 rounded-md px-2.5 text-xs">
                              <Link
                                href={buildPublicClassHref(row)}
                                onClick={(event) => {
                                  event.stopPropagation();
                                }}
                              >
                                홈페이지
                              </Link>
                            </Button>
	                            <Button asChild type="button" size="sm" variant="outline" className="h-8 rounded-md px-2.5 text-xs">
	                              <Link
	                                href={buildLessonDesignPageHref(row, nextSessionId, designSectionId, classScheduleReturnPath)}
	                                onClick={(event) => {
	                                  event.stopPropagation();
	                                  rememberClassScheduleListPosition();
	                                }}
	                              >
                                일정 편성
                              </Link>
                            </Button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
	                <div ref={classScheduleListRef} data-testid="class-schedule-desktop-scroll-anchor">
	                <ScrollArea className="hidden h-[44rem] md:block">
                <Table className="min-w-[1180px] table-fixed">
                  <colgroup>
                    <col className="w-[22%]" />
                    <col className="w-[18%]" />
                    <col className="w-[20%]" />
                    <col className="w-[14%]" />
                    <col className="w-[10%]" />
                    <col className="w-[8%]" />
                    <col className="w-[8%]" />
                  </colgroup>
                  <TableHeader className="sticky top-0 z-10 bg-background shadow-[0_1px_0_var(--border)]">
                    <TableRow>
                      <TableHead>반</TableHead>
                      <TableHead>일정</TableHead>
                      <TableHead>다음 작업</TableHead>
                      <TableHead>진도</TableHead>
                      <TableHead>동기</TableHead>
                      <TableHead>상태</TableHead>
                      <TableHead className="text-right">작업</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {model.rows.map((row) => {
                      const scheduleProgressState = getClassScheduleProgressState(row.raw?.classItem, !actorScope ? "forbidden" : error ? "error" : loading || !dataMatchesCurrentScope ? "loading" : "accepted");
                      const progress = formatClassScheduleProgress({ completedSessions: row.completedSessions, sessionCount: row.sessionCount, state: scheduleProgressState });
                      const snapshot = rowSnapshotById.get(row.id);
                      const isSelected = selectedClassId === row.id;
                      const nextSessionId = snapshot?.nextSessionId || row.nextActionSessionId || "";
                      const designSectionId = nextSessionId
                        ? LESSON_DESIGN_SECTION_IDS.board
                        : LESSON_DESIGN_SECTION_IDS.periods;

                      return (
	                        <TableRow
	                          key={row.id}
	                          data-testid={`class-schedule-database-row-${row.id}`}
	                          role="link"
	                          className={cn(
	                            "cursor-pointer transition-colors hover:bg-muted/40 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
	                            isSelected && "border-l-2 border-l-primary bg-primary/5",
	                          )}
	                          aria-label={`${row.title} 일정 상세 열기`}
	                          tabIndex={0}
	                          onClick={() => openClassScheduleOfficialDetail(row)}
	                          onKeyDown={(event) => handleClassScheduleRowKeyDown(event, row)}
	                        >
                          <TableCell className="align-top whitespace-normal">
                            <div className="min-w-0 space-y-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <Badge>{row.subject || "과목 미정"}</Badge>
                                {row.grade ? (
                                  <Badge variant="secondary">{row.grade}</Badge>
                                ) : null}
                              </div>
                              <div>
	                                <Link
	                                  href={buildOfficialClassScheduleDetailHref(row, classScheduleReturnPath)}
	                                  className="inline-flex max-w-full text-left font-medium leading-5 break-keep underline-offset-4 hover:underline"
	                                  onClick={(event) => {
	                                    event.stopPropagation();
	                                    rememberClassScheduleListPosition();
	                                  }}
	                                >
                                  {row.title}
                                </Link>
                                <p className="text-muted-foreground text-sm leading-5 break-keep">
                                  {row.teacher || "선생님 미정"}
                                </p>
                              </div>
                            </div>
                          </TableCell>
                          <TableCell className="align-top whitespace-normal">
                            <div className="min-w-0 space-y-2 text-sm leading-5">
                              <p className="font-medium leading-5 break-keep">{row.scheduleLabel || "시간표 미정"}</p>
                              <p className="text-muted-foreground leading-5">
                                {scheduleProgressState === "accepted" ? `계획 ${row.latestPlannedSessionIndex}회차 · 실제 ${row.latestActualSessionIndex}회차` : "회차는 상세에서 확인"}
                              </p>
                            </div>
                          </TableCell>
                          <TableCell className="align-top whitespace-normal">
                            <div className="min-w-0 space-y-2 text-sm leading-5">
                              <div className="flex flex-wrap items-center gap-2">
                                {nextSessionId ? <Badge variant={snapshot?.nextSessionTone || "outline"}>{snapshot?.nextSessionMeta}</Badge> : null}
                                {snapshot?.pendingSessions.length ? (
                                  <Badge variant="outline">{snapshot.pendingSessions.length}건</Badge>
                                ) : null}
                              </div>
                              <p className="line-clamp-2 text-xs text-muted-foreground">
                                {scheduleProgressState === "accepted" ? snapshot?.pendingSessionSummary || "업데이트 대기 회차가 없습니다." : "상세에서 다음 회차 확인"}
                              </p>
                            </div>
                          </TableCell>
                          <TableCell className="align-top whitespace-normal">
                            <div className="min-w-0 space-y-1.5 text-sm">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span>{progress.countLabel}</span>
                                <span className="font-medium text-foreground">{progress.label}</span>
                              </div>
                              {progress.percent !== null ? <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                                <div
                                  className="h-full rounded-full bg-primary"
                                  style={{ width: `${Math.min(progress.percent ?? 0, 100)}%` }}
                                />
                              </div> : null}
                              {snapshot?.textbookTitles.length ? (
                                <p className="truncate text-xs text-muted-foreground">
                                  교재 {snapshot.textbookTitles.length}권
                                </p>
                              ) : null}
                            </div>
                          </TableCell>
                          <TableCell className="align-top whitespace-normal">
                            {row.syncGroupName ? (
                              <Badge variant="outline">{row.syncGroupName}</Badge>
                            ) : (
                              <span className="text-muted-foreground text-sm">미연결</span>
                            )}
                          </TableCell>
                          <TableCell className="align-top whitespace-normal">
                            {row.warningText ? (
                              <span className="inline-flex items-center gap-1 text-sm text-destructive" title={row.warningText}><AlertTriangle className="size-4 shrink-0" aria-hidden="true" />점검</span>
                            ) : (
                              <span className="text-sm text-muted-foreground">{scheduleProgressState === "accepted" ? "정상" : "상세 확인"}</span>
                            )}
                          </TableCell>
                          <TableCell className="align-top">
                            <div className="flex justify-end gap-1.5">
                              <Button asChild type="button" size="icon" variant="ghost" className="size-8" aria-label={`${row.title} 홈페이지 확인`}>
                                <Link
                                  href={buildPublicClassHref(row)}
                                  onClick={(event) => {
                                    event.stopPropagation();
                                  }}
                                >
                                  <ArrowUpRight className="size-4" />
                                </Link>
                              </Button>
	                              <Button asChild type="button" size="sm" variant="outline" className="h-8 rounded-md px-2 text-xs">
	                                <Link
	                                  href={buildLessonDesignPageHref(row, nextSessionId, designSectionId, classScheduleReturnPath)}
	                                  onClick={(event) => {
	                                    event.stopPropagation();
	                                    rememberClassScheduleListPosition();
	                                  }}
	                                >
                                  설계
                                </Link>
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
	              </ScrollArea>
	              </div>
              </>
            )}
          </div>
          <div className="border-t px-4 py-3">
            <DataTablePagination page={displayedPage} pageSize={pageSize} totalCount={totalCount} loading={loading}
              onPageChange={handlePageChange} onPageSizeChange={setPageSizePreference} />
          </div>
        </section>

      </div>
      </div>
    </>
  );

  return (
    <>
      {draftNavigationConfirmation}
      {!isLessonDesignPage ? classScheduleWorkspaceContent : null}
      {isLessonDesignPage ? (
        <div
          data-testid="lesson-design-page-scroll"
          role="region"
          aria-label="일정 편성 작업 영역"
          tabIndex={0}
          className="min-w-0 space-y-3 outline-none [--lesson-shell-height:var(--shell-header-height-mobile)] md:[--lesson-shell-height:var(--shell-header-height)]"
          style={{ "--lesson-sticky-top": "calc(var(--lesson-shell-height) + var(--lesson-toolbar-height, 96px) + 0.5rem)" } as CSSProperties}
        >
          <div ref={setLessonPageToolbar} className="sticky top-[var(--shell-header-height-mobile)] z-30 grid gap-3 border-b border-border/70 bg-background/95 px-4 py-3 backdrop-blur-sm sm:px-5 lg:px-6 md:top-[var(--shell-header-height)]">
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 max-w-full flex-auto sm:flex-1">
                <p className="line-clamp-2 break-words text-lg font-semibold text-foreground sm:text-xl">{lessonDesignTitle}</p>
                <p className="truncate text-sm text-muted-foreground" title={lessonDesignDescription}>{lessonDesignDescription}</p>
              </div>
              <div className="flex w-full flex-wrap items-center justify-between gap-2 sm:w-auto">
                <Button type="button" variant="outline" size="form" aria-label={lessonDesignReturnActionLabel} onClick={requestLessonDesignClose}>
                  <ArrowLeft className="size-4" aria-hidden="true" />
                  <span className="hidden sm:inline">{lessonDesignReturnActionLabel}</span>
                  <span className="sm:hidden">{lessonDesignReturnLabel}</span>
                </Button>
                {lessonDesignActionButtons}
              </div>
            </div>
            {lessonDesignFeedback}
          </div>
          <div className="px-4 pb-6 sm:px-5 lg:px-6 [&_:focus-visible]:scroll-mt-[var(--lesson-toolbar-height,96px)]">
          {lessonDesignDetailError || teacherScheduleReadDenied ? (
            <Alert variant="destructive">
              <AlertDescription>{teacherScheduleReadDenied ? "수업계획 조회 권한 또는 로그인 상태를 확인해 주세요." : lessonDesignDetailError}</AlertDescription>
            </Alert>
          ) : lessonDesignDetailLoading ? (
            <div className="space-y-3 py-6">
              <Skeleton className="h-8 w-56" />
              <Skeleton className="h-64 w-full" />
            </div>
          ) : lessonDesignSnapshot ? (
            <div className="overflow-clip rounded-[var(--radius-surface)] border border-border/80 bg-background shadow-[var(--shadow-surface)]">
              {lessonDesignWorkspaceContent}
            </div>
          ) : (
            <div className="rounded-[var(--radius-surface)] border border-dashed border-border/80 bg-background px-6 py-10 text-sm text-muted-foreground">
              <div className="space-y-4">
                <p className="text-lg font-semibold text-foreground">연결된 수업계획이 없습니다.</p>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" size="form" onClick={requestLessonDesignClose}>
                    <ArrowLeft className="size-4" />
                    {lessonDesignReturnActionLabel}
                  </Button>
                  <Button asChild variant="outline" size="form">
                    <Link href="/admin/classes">반 목록 점검</Link>
                  </Button>
                </div>
              </div>
            </div>
          )}
          </div>
        </div>
      ) : (
	        <Dialog open={lessonDesignOpen} onOpenChange={handleLessonDesignOpenChange}>
	          <DialogContent
	            data-testid="lesson-design-modal-dialog"
	            restoreFocusToOpener
	            overlayClassName="z-[75]"
	            className="z-[80] flex max-h-[calc(100dvh-5rem)] w-[calc(100vw-2rem)] max-w-6xl flex-col overflow-hidden p-0 sm:max-w-6xl"
	          >
	            <DialogHeader className="border-b px-4 py-3 sm:px-5">
	              <div className="flex min-w-0 flex-wrap items-center gap-2 pr-8">
	                <DialogTitle className="shrink-0 truncate text-base font-semibold">{lessonDesignTitle}</DialogTitle>
	                <div
	                  data-testid="lesson-design-title-meta"
	                  aria-label="수업 기본 정보"
	                  className="flex min-w-0 flex-wrap items-center gap-1.5"
	                >
	                  {lessonDesignHeaderMeta.map((item) => (
	                    <span key={item.key} className="inline-flex items-center rounded-full border border-border/70 bg-muted/60 px-2.5 py-1 text-xs font-medium text-foreground">
	                      {item.label}
	                    </span>
	                  ))}
	                </div>
	              </div>
	              <DialogDescription className="sr-only">
	                수업일을 편성하고 휴강·보강 일정을 조정합니다.
	              </DialogDescription>
	            </DialogHeader>
	            <div
	              data-testid="lesson-design-dialog-scroll"
	              style={{ overflowAnchor: "none" }}
	              className="min-h-0 flex-1 overflow-y-auto overscroll-contain scroll-pb-28"
            >
              {lessonDesignWorkspaceContent}
            </div>
          </DialogContent>
        </Dialog>
      )}

      {pastCorrectionContext ? <LegacyPastStateCorrectionDialog
        key={pastCorrectionContext.scopeKey}
        open={pastCorrectionOpen && pastCorrectionContext.scopeKey === pastCorrectionScope}
        onOpenChange={setPastCorrectionOpen} classId={pastCorrectionContext.token.classId}
        expectedPlan={pastCorrectionContext.expectedPlan} target={pastCorrectionContext.target}
        initialState={pastCorrectionContext.state} stateLocked={pastCorrectionContext.stateLocked}
        scopeKey={pastCorrectionContext.scopeKey} rpc={pastCorrectionRpc}
        isCurrent={() => pastCorrectionScopeRef.current === pastCorrectionContext.scopeKey
          && lessonMutationLifecycleRef.current?.isCurrent(pastCorrectionContext.token) === true}
        onApplied={acceptPastCorrection} onDirtyChange={setPastCorrectionDirty} onReload={retryLessonDesignRead}
      /> : null}
    </>
  );
}
