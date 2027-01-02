"use client"

import { requestClassOptions } from "@/lib/request-class-options"

import dynamic from "next/dynamic"

import { DataTableCommandRow, DataTableWorkspaceToolbar, DataTableReadFeedback, DataTableFilters, DATA_TABLE_FILTER_FIELD_CLASS_NAME, DATA_TABLE_LAYOUT_CLASS_NAME, DATA_TABLE_PAGER_CLASS_NAME, DATA_TABLE_MOBILE_ITEM_CLASS_NAME } from "@/components/data-table/data-table-surface"
import { DataTableSearchField } from "@/components/data-table/data-table-search-field"
import { useDataTableColumns } from "@/components/data-table/data-table-columns"
import { cn } from "@/lib/utils"
import { DataTableFilterPanel } from "@/components/data-table/data-table-filter-panel"
import { useIsMobile } from "@/hooks/use-mobile"
import { useCommittedSearch } from "@/hooks/use-committed-search"
import { DataTableSelectionActions, DataTableSelectionCheckbox } from "@/components/data-table/data-table-selection"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { memo, useCallback, useDeferredValue, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type Ref, type TouchEvent, type WheelEvent } from "react"
import { useTeacherFormClass, TeacherFormClassPager } from "@/features/teacher-requests/teacher-form-context"
import type { TeacherRequestFieldProps } from "@/features/teacher-requests/teacher-request-fields"
const TeacherRequestActions = dynamic(
  () => import("@/features/teacher-requests/teacher-request-actions").then((module) => module.TeacherRequestActions),
  { ssr: false },
)
import { ArrowDown, ArrowUp, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronsUpDown, CircleHelp, FileText, Inbox, List, Plus, RefreshCw, Search, Trash2, UserRound, X } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { DataTablePagination } from "@/components/data-table/data-table-pagination"
import { getCompleteOpsTaskFixturePage, useOpsTaskNumberedPage } from "./use-ops-task-numbered-page"
import { OpsListLoadingCards, OpsListLoadingRows, RegistrationCalendarLoading, RegistrationListLoading } from "./ops-list-loading"
import { getOpsTaskPeriodDraftError, useOpsTaskPeriodFilters } from "./use-ops-task-period-filters"
import { useDataTablePageSize } from "@/hooks/use-data-table-page-size"
import { readOpsTaskListNavigation, writeOpsTaskListNavigation } from "./ops-task-list-navigation"
import type { DataTablePageSize } from "@/lib/numbered-pagination"
import { isNumberedPagePermissionError } from "@/lib/numbered-page-controller"
import { Button } from "@/components/ui/button"
import { ScrollableDialogBody, ScrollableDialogContent, ScrollableDialogFooter } from "@/components/ui/form-dialog"
import { WorkspaceTabs, WorkspaceTabsList, WorkspaceTabsTrigger, WorkspaceTabsPanel } from "@/components/ui/workspace-tabs"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { toSeoulDateTimeDraft } from "@/lib/seoul-datetime-input"
import type { DateTimePickerDraftState } from "@/components/ui/date-time-picker"
import { Skeleton } from "@/components/ui/skeleton"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
const GoogleChatDeliveryControl = dynamic(
  () => import("@/features/notifications/notification-delivery-control").then((module) => module.GoogleChatDeliveryControl),
  { ssr: false },
)
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Textarea } from "@/components/ui/textarea"
import {
  ACADEMIC_SUBJECT_VALUES,
  parseAcademicSubject,
  subjectSupports,
} from "@/lib/academic-subject-registry"
import { supabase } from "@/lib/supabase"
import { useUnsavedNavigationGuard } from "@/hooks/use-unsaved-navigation-guard"
import { pushLocalHistoryState } from "@/lib/unsaved-history-fallback"
import { isOperationalCommonColumn, isTeacherReadOnlyTask, sanitizeOperationalCommonControls } from "./operational-task-access"
import { useAuth } from "@/providers/auth-provider"

function DateControlLoading() {
  return <Skeleton role="status" aria-label="날짜 입력 불러오는 중" className="h-9 w-full" />
}

function DateTimeControlLoading() {
  return <Skeleton role="status" aria-label="날짜와 시각 입력 불러오는 중" className="h-9 w-full" />
}

const DatePickerControl = dynamic(() => import("@/components/ui/date-time-picker").then((module) => module.DatePickerControl), {
  loading: DateControlLoading,
})
const DateTimePickerControl = dynamic(() => import("@/components/ui/date-time-picker").then((module) => module.DateTimePickerControl), {
  loading: DateTimeControlLoading,
})
const RegistrationInquiryDateTimePicker = dynamic(() => import("./registration-application-inquiry-fields").then((module) => module.RegistrationInquiryDateTimePicker), {
  loading: DateTimeControlLoading,
})

import {
  OPS_TASK_STATUSES,
  OPS_TASK_PRIORITIES,
  REGISTRATION_PIPELINE_STATUSES,
  WORD_RETEST_STATUSES,
  groupOpsTasksByAssignee,
  groupOpsTasksByStatus,
  getOpsTaskCalendarItems,
  getOpsTaskCompletionActorLabel,
  getOpsTaskHistoryMutation,
  getRegistrationDirtyBackPlan,
  getRegistrationDirtyCloseDecision,
  getTaskPriorityLabel,
  getTaskStatusLabel,
  getTaskTypeLabel,
  getWordRetestRoleContext,
  getWordRetestWorkspaceRole,
  hasOpsTaskCalendarDate,
  hasOpsTaskOverdueCalendarDate,
  isWordRetestExactlyLinkedToTeacher,
  isClosedOpsTask,
  isOpsTaskInUserInbox,
  isOpsTaskInUserSent,
  isOpsTaskAssignedToUser,
  isWordRetestInAssistantQueue,
  isWordRetestInTeacherQueue,
  needsWordRetestTeacherAccountLink,
  sortOpsTasksByPriority,
  sortOpsTasksByWorkflowStatus,
  sortOpsTasksByWorkDate,
  shouldAutoMarkWordRetestAbsent,
  toDateKey,
} from "./ops-task-model"
import {
  addOpsTaskAttachment,
  addOpsTaskComment,
  createOpsTask,
  createOpsTransitionTask,
  deleteOpsTask,
  emptyOpsTaskWorkspaceData,
  clearOpsTaskWorkspaceDataCache,
  clearOpsTaskPageStatsCache,
  loadOpsRegistrationCaseDetail,
  loadOpsTaskById,
  loadOperationalCommonTaskById,
  loadOpsRegistrationClassDetail,
  loadOpsTaskWorkspaceOptionData,
  startOpsTaskPageStatsSupplementLoad,
  reportWordRetestAbsent,
  reportWordRetestResult,
  retryWordRetest,
  isoToSeoulDateTimeInput,
  seoulDateTimeInputToIso,
  summarizeOpsTasks,
  updateOpsTask,
  updateOpsTaskStatus,
  updateWithdrawalSettlementCheck,
  updateWordRetestExpectedAt,
  type OpsTaskAttachment,
  type OpsTaskEvent,
  type OpsClassOption,
  type OpsRegistrationClassDetail,
  type OpsLinkedOption,
  type OpsTaskComment,
  type OpsProfileOption,
  type OpsSchoolOption,
  type OpsStudentOption,
  type OpsTeacherOption,
  type OpsTextbookOption,
  type OpsTaskPriority,
  type OpsTaskPageFilters,
  type OpsTask,
  type OpsTaskInput,
  type OpsTaskStatus,
  type OpsTaskType,
  type OpsTaskWorkspaceData,
  type OpsTaskWorkspaceOptionData,
  type RegistrationSchoolCatalogStatus,
} from "./ops-task-service"
import { probeRegistrationSubjectTrackRuntime } from "./registration-runtime-probe"
import { mergeOpsTaskPageSupplement } from "./ops-task-page-supplement"
import { getOpsTaskPageStatsScope } from "./ops-task-page-stats-cache"
import { isTerminalOpsTaskPage, isTerminalRegistrationView } from "./ops-terminal-views"
import { RegistrationTabCountSlot } from "./registration-tab-count-slot"
import type { ClassScheduleCalendarDay } from "./class-schedule-calendar-surface"
const ClassScheduleCalendarSurface = dynamic(
  () => import("./class-schedule-calendar-surface").then((module) => module.ClassScheduleCalendarSurface),
  { loading: () => <Skeleton className="h-56 w-full" /> },
)
import {
  getWordRetestBrowserFixtureData,
  resolveWordRetestBrowserFixtureViewer,
  shouldEnableWordRetestBrowserFixture,
  type WordRetestBrowserFixtureRole,
} from "./word-retest-browser-fixture"
import {
  canEditRegistrationTask,
  getRegistrationBlockerFocusKey,
  getRegistrationBlockerSection,
  getRegistrationBranchActions,
  getRegistrationCreateDefaults,
  getRegistrationGradeOptions,
  getSelectableRegistrationScheduleSessions,
  getRegistrationMobileSections,
  getRegistrationPersistenceErrorMessage,
  getRegistrationPipelinePrefix,
  getRegistrationPrefillPipelineStatus,
  getRegistrationReopenStatus,
  getRegistrationTaskStatusForPipeline,
  getRegistrationTransitionBlockers,
  isRegistrationCompletionImmutable,
  normalizeRegistrationPhone,
  normalizeRegistrationCampus,
  parseRegistrationSubjects,
  prepareRegistrationLevelTestRetry,
  prepareRegistrationPipelineTransition,
  resolveRegistrationLinkedTextbookDefault,
  serializeRegistrationSubjects,
  shouldShowRegistrationCompletionBlockers,
} from "./registration-workflow"
import {
  getWithdrawalBillingCycleItems,
  getWithdrawalDateSelectionItem,
  getWithdrawalSessionNumber,
  isCountedWithdrawalScheduleState,
  normalizeWithdrawalScheduleSessions,
} from "./withdrawal-schedule-metrics.js"
import {
  resolveRegistrationDirectorDefault,
} from "./registration-director-default.js"
import {
  getRegistrationSubjectCompatibilityCapabilities,
  probeRegistrationSubjectCapabilities,
  type RegistrationSubjectCapability,
} from "./registration-subject-capability-probe"
import { createRegistrationRowFocus } from "./registration-row-focus"

const RegistrationCaseList = dynamic(
  () => import("./registration-case-list").then((module) => module.RegistrationCaseList),
  { loading: RegistrationListLoading },
)
const RegistrationAgentGuide = dynamic(
  () => import("./registration-list-toolbar").then((module) => module.RegistrationAgentGuide),
)
const RegistrationListToolbar = dynamic(
  () => import("./registration-list-toolbar").then((module) => module.RegistrationListToolbar),
  { loading: () => <Skeleton className="h-10 w-full" /> },
)
import {
  buildRegistrationCaseListItems,
  canDeleteRegistrationCase,
  filterRegistrationCaseListItems,
  getRegistrationCaseTabCounts,
} from "./registration-case-list-model"
const RegistrationAppointmentCalendar = dynamic(() => import("./registration-appointment-calendar").then((module) => module.RegistrationAppointmentCalendar), {
  loading: RegistrationCalendarLoading,
})
import type {
  RegistrationAppointmentCalendarItem,
  RegistrationAppointmentCalendarKindCounts,
  RegistrationAppointmentCalendarKindFilter,
} from "./registration-appointment-calendar-model"
import {
  buildRegistrationWorkspaceSearchParams,
  createRegistrationObservationAsyncOwnership,
  getRegistrationDirectDeepLinkTarget,
  isRegistrationConsultationViewKey,
  loadRegistrationObservationDeepLinkedAttempt,
  registrationListRoute,
  normalizeRegistrationConsultationOwnerScope,
  normalizeRegistrationWorkspaceCalendarKind,
  shouldDeferRegistrationWorkspaceLoad,
  useRegistrationObservationAsyncOwnershipLifecycle,
  useRegistrationObservationRouteAdjudication,
  type RegistrationConsultationOwnerScope,
  type RegistrationDirectDeepLinkTarget,
  type RegistrationWorkspaceRouteTarget,
} from "./registration-workspace-route"
import {
  REGISTRATION_LIST_OWNERS,
  isSelectableRegistrationDirectorName,
  registrationNamedOwner,
  registrationOwnerForSubject,
  type RegistrationOwnerScope,
  type RegistrationSubjectScope,
} from "./registration-list-owners"
import {
  preloadRegistrationApplication,
  RegistrationApplication,
} from "./registration-application-lazy"
import { formatRegistrationMessageTimestamp } from "./registration-customer-message-labels"
import { createRegistrationCustomerMessageClient } from "./registration-customer-message-service"
import type { RegistrationCustomerMessageClient } from "./registration-customer-message-contract"
import {
  createRegistrationCase,
  createRegistrationMutationRequestKey,
  loadRegistrationCompletedClassOptions,
  loadRegistrationLinkedClassLabels,
  loadRegistrationLinkedTextbooks,
  probeRegistrationObservationRuntime,
  toObservationAwareCaseDetail,
  updateRegistrationCaseCommon,
  type OpsRegistrationCaseDetail,
  type OpsRegistrationObservationCaseDetail,
  type RegistrationLevelTestRead,
  type RegistrationReadOnlyLevelTest,
  type RegistrationSubject,
} from "./registration-track-service"
import type {
  RegistrationObservationAttempt,
  RegistrationObservationRuntimeState,
} from "./registration-observation-model"
import {
  loadRegistrationObservationManagerAttempt,
  type RegistrationObservationClient,
} from "./registration-observation-service"
import { getRegistrationListLayoutView, REGISTRATION_WORKFLOW_VIEWS, type RegistrationWorkflowViewKey } from "./registration-workflow-status.js"
const RegistrationApplicationCreate = dynamic(() => import("./registration-application-create").then((module) => module.RegistrationApplicationCreate), {
  loading: () => <div role="status" className="p-4 text-sm text-muted-foreground">불러오는 중…</div>,
})
import { resolveRegistrationCreateCatalogStatus } from "./registration-application-model"
import {
  createRegistrationCreateAttempt,
  createRegistrationInitialWorkflowDraft,
  normalizeRegistrationInitialWorkflow,
  reconcileRegistrationInitialWorkflowDraft,
  type RegistrationCreateAttempt,
  type RegistrationInitialPersistenceProbeResult,
  type RegistrationInitialWorkflowDraft,
} from "./registration-intake-workflow"
import {
  isRegistrationSubmissionOwnershipCurrent,
} from "./registration-consultation-notification.js"
import {
  installRegistrationSubjectTrackFixtureRuntime,
  loadRegistrationSubjectTrackFixtureCapabilities,
  loadRegistrationSubjectTrackFixtureOptionData,
  shouldEnableRegistrationSubjectTrackFixture,
} from "./registration-track-fixture-runtime"
import type { RegistrationSubjectTrackFixtureState } from "./registration-track-fixtures"
const WordRetestManualDialog = dynamic(() => import("./word-retest-manual-dialog").then((module) => module.WordRetestManualDialog), {
  loading: () => <div role="status" className="p-4 text-sm text-muted-foreground">불러오는 중…</div>,
})

type RegistrationSubjectTrackFixtureModule = typeof import("./registration-track-fixtures")

const FACT_ONLY_REGISTRATION_PERSISTENCE: RegistrationInitialPersistenceProbeResult = {
  mode: "canonical_inquiry",
  subjectRuntime: { mode: "ready", version: 1 },
  intakeRuntime: { available: false, version: 0 },
}
type FailedLevelTestRead = Omit<RegistrationLevelTestRead, "onMessageDenied"> & RegistrationReadOnlyLevelTest

type RegistrationApplicationHostState =
  | { kind: "closed" }
  | { kind: "create" }
  | {
      kind: "loading_detail"
      taskId: string
      focusTrackId: string | null
      appointmentId: string | null
    }
  | {
      kind: "detail"
      taskId: string
      focusTrackId: string | null
      appointmentId: string | null
    }
  | {
      kind: "refresh_failed"
      taskId: string
      focusTrackId: string | null
      appointmentId: string | null
      message: string
      fromCompletedList?: boolean
      levelTest?: FailedLevelTestRead
    }
type RegistrationCommittedReceipt = {
  taskId: string
  tracks: OpsRegistrationCaseDetail["tracks"]
}

type WorkspaceKey = "todo" | "registration" | "transfer" | "withdrawal" | "word_retest"
type ViewKey = "all" | "status" | "assignee" | "calendar"
type TodoViewKey = "inbox" | "sent" | "completed"
type TodoSortKey = "status" | "priority" | "due"
type TodoDueFilterKey = "all" | "overdue" | "today" | "upcoming" | "unscheduled"
type TodoSelectFilterKey = "all" | string
type WithdrawalViewKey = "applicant" | "operations" | "closed"
type RegistrationWorkspaceViewKey = RegistrationWorkflowViewKey
type RegistrationWorkspaceMode = "list" | "calendar"
type WithdrawalPeriodFilter = "all" | "today" | "week" | "month" | "custom"
type WordRetestMode = "assistant" | "teacher"
type WordRetestEditMode = "full" | "expected_only"
type WordRetestEditIntent = "standard_edit" | "expected_quick"
type WordRetestPendingFocus = "expected_retest_date" | ""
type WordRetestBranchFilter = "all" | "본관" | "별관"
type WordRetestPeriodFilter = "all" | "today" | "week" | "month" | "custom"
type WordRetestSelectFilterKey = "all" | string
type WordRetestScoreDraft = {
  firstScore: string
  secondScore: string
  thirdScore: string
}
type WordRetestClassScheduleItem = {
  dateKey: string
  label: string
  state: string
}
const EMPTY_DATE_TIME_PICKER_DRAFT: DateTimePickerDraftState = {
  date: "",
  time: "",
  isComplete: false,
  isPartial: false,
}
type WithdrawalClassScheduleItem = WordRetestClassScheduleItem & {
  sessionId: string
  sourceIndex: number
  sessionNumber: number
  lessonHours: number
  stateLabel: string
  billingId: string
  billingLabel: string
  billingColor: string
}
type TransferTuitionSettlementType = "not_ready" | "balanced" | "refund_or_carry" | "additional_payment" | "month_mismatch"
type TransferTuitionAdjustment = {
  settlementType: TransferTuitionSettlementType
  settlementLabel: string
  message: string
  detail: string
  fromSessionLabel: string
  fromProgressLabel: string
  fromTuitionLabel: string
  toSessionLabel: string
  toProgressLabel: string
  toTuitionLabel: string
  amountLabel: string
}
type WithdrawalTableColumnKey =
  | "status"
  | "subject"
  | "teacher"
  | "className"
  | "student"
  | "withdrawalDate"
  | "withdrawalSession"
  | "completedLessonHours"
  | "fourWeekLessonHours"
  | "progress"
  | "customerReason"
  | "teacherOpinion"
  | "undistributedTextbooks"
  | "operationsChecklist"
  | "action"
type WithdrawalTableSort = {
  columnKey: WithdrawalTableColumnKey
  direction: "asc" | "desc"
} | null
type TransferTableColumnKey =
  | "status"
  | "subject"
  | "fromTeacher"
  | "fromClassName"
  | "student"
  | "transferReason"
  | "fromUndistributedTextbooks"
  | "fromClassEndDate"
  | "fromClassEndSession"
  | "toTeacher"
  | "toClassName"
  | "toClassStartDate"
  | "toClassStartSession"
  | "toUndistributedTextbooks"
  | "operationsChecklist"
  | "action"
type TransferTableSort = {
  columnKey: TransferTableColumnKey
  direction: "asc" | "desc"
} | null
type WordRetestTableColumnKey = "select" | "status" | "testAt" | "expectedRetestAt" | "teacher" | "class" | "student" | "textbook" | "unit" | "note" | "total" | "cutoff" | "score" | "result" | "action"
type WordRetestTableSort = {
  columnKey: WordRetestTableColumnKey
  direction: "asc" | "desc"
} | null
type TaskFocus = "none" | "today" | "overdue" | "mine" | "unassigned" | "confirmation"
type WordRetestRetryReason = "failed" | "absent"
type GeneralTaskDetailReadState =
  | Readonly<{ kind: "closed" }>
  | Readonly<{ kind: "loading" | "failed" | "ready"; taskId: string; requestId: number }>

type FormCompletionIntent = {
  kind?: "word_retest_retry"
  label?: "재재시험 추가"
  retryReason?: WordRetestRetryReason
  status?: OpsTaskStatus
  registrationPipelineStatus?: string
  wordRetestStatus?: string
}
type StatusUndoState = {
  taskId: string
  title: string
  previousStatus: OpsTaskStatus
  nextStatus: OpsTaskStatus
}
type TaskScheduleItem = {
  label: string
  value: string
  date: string
}
type QuickAddPreviewItem = { key: string; label: string }
type WordRetestPrimaryAction =
  | { kind: "status"; status: OpsTaskStatus; label: string }
  | { kind: "word_retest_complete"; label: string }
  | { kind: "word_retest_retry"; label: "재재시험 추가"; retryReason: WordRetestRetryReason }
  | { kind: "edit"; label: string; blockers?: string[] }
type OpsTaskOptionIndexes = {
  studentsById: Map<string, OpsStudentOption>
  classesById: Map<string, OpsClassOption>
  textbooksById: Map<string, OpsTextbookOption>
  teachersById: Map<string, OpsTeacherOption>
}
type OperationCompletionBlockerMap = Map<string, string[]>
type OperationConfirmationMap = Map<string, boolean>
type WithdrawalChecklistField = "makeeduWithdrawalDone" | "feeProcessed" | "textbookFeeProcessed"
type TransferChecklistField = "makeeduTransferDone" | "feeProcessed" | "textbookFeeProcessed"
type FormDetailStepKey =
  | "registration_contact"
  | "registration_test"
  | "registration_start"
  | "registration_checks"
  | "withdrawal_basic"
  | "withdrawal_reason"
  | "withdrawal_checks"
  | "transfer_basic"
  | "transfer_schedule"
  | "transfer_checks"
  | "word_retest_basic"
  | "word_retest_scope"
  | "word_retest_scores"
type RegistrationFormSectionKey = "inquiry" | "level_test" | "consultation" | "placement" | "admission"
type OperationTablePageControls = {
  search: string
  subject: string | null
  teacher: string | null
  period: WithdrawalPeriodFilter
  dateFrom: string | null
  dateTo: string | null
  filterColumn: string | null
  sortColumn: string | null
  sortDirection: "asc" | "desc" | null
}

const EMPTY_TASKS: OpsTask[] = []
const EMPTY_PROFILE_OPTIONS: OpsProfileOption[] = []
const EMPTY_STUDENT_OPTIONS: OpsStudentOption[] = []
const EMPTY_CLASS_OPTIONS: OpsClassOption[] = []
const EMPTY_TEACHER_OPTIONS: OpsTeacherOption[] = []
const EMPTY_TEXTBOOK_OPTIONS: OpsTextbookOption[] = []
const EMPTY_OPS_TASK_OPTION_INDEXES: OpsTaskOptionIndexes = {
  studentsById: new Map(),
  classesById: new Map(),
  textbooksById: new Map(),
  teachersById: new Map(),
}
const EMPTY_COMPLETION_BLOCKERS: string[] = []
const EMPTY_COMPLETION_BLOCKERS_BY_TASK_ID: OperationCompletionBlockerMap = new Map()
const EMPTY_OPERATION_TABLE_PAGE_CONTROLS: OperationTablePageControls = {
  search: "",
  subject: null,
  teacher: null,
  period: "week",
  dateFrom: null,
  dateTo: null,
  filterColumn: null,
  sortColumn: null,
  sortDirection: null,
}
const WITHDRAWAL_PERIOD_FILTERS: Array<{ key: WithdrawalPeriodFilter; label: string }> = [
  { key: "week", label: "이번주" },
  { key: "month", label: "이번달" },
  { key: "all", label: "전체 기간" },
  { key: "custom", label: "직접 입력" },
]
const WITHDRAWAL_TABLE_COLUMNS: Array<{
  columnKey: WithdrawalTableColumnKey
  label: string
  width: number
  minWidth: number
  align?: "left" | "right"
}> = [
  { columnKey: "status", label: "상태", width: 104, minWidth: 88 },
  { columnKey: "subject", label: "과목", width: 88, minWidth: 72 },
  { columnKey: "teacher", label: "선생님", width: 116, minWidth: 96 },
  { columnKey: "className", label: "수업", width: 150, minWidth: 130 },
  { columnKey: "student", label: "학생", width: 118, minWidth: 96 },
  { columnKey: "customerReason", label: "고객 퇴원사유", width: 210, minWidth: 150 },
  { columnKey: "teacherOpinion", label: "선생님 의견", width: 190, minWidth: 140 },
  { columnKey: "undistributedTextbooks", label: "미배부 교재", width: 170, minWidth: 130 },
  { columnKey: "withdrawalDate", label: "퇴원일", width: 118, minWidth: 104 },
  { columnKey: "withdrawalSession", label: "퇴원회차", width: 110, minWidth: 96 },
  { columnKey: "completedLessonHours", label: "진행 수업시수", width: 120, minWidth: 104, align: "right" },
  { columnKey: "fourWeekLessonHours", label: "4주 기준 수업시수", width: 138, minWidth: 120, align: "right" },
  { columnKey: "progress", label: "수업진행률", width: 108, minWidth: 96, align: "right" },
  { columnKey: "operationsChecklist", label: "처리 확인", width: 170, minWidth: 180 },
  { columnKey: "action", label: "액션", width: 200, minWidth: 210, align: "right" },
]
const WITHDRAWAL_DEFAULT_COLUMNS = ["student", "status", "className", "teacher", "withdrawalDate", "operationsChecklist", "action"]
const WITHDRAWAL_COLUMN_SETTINGS = WITHDRAWAL_TABLE_COLUMNS.map((column) => ({
  id: column.columnKey, label: column.label, required: column.columnKey === "student" || column.columnKey === "action",
  defaultVisible: WITHDRAWAL_DEFAULT_COLUMNS.includes(column.columnKey),
}))
const WITHDRAWAL_TABLE_COLUMN_WIDTHS = WITHDRAWAL_TABLE_COLUMNS.reduce((widths, column) => {
  widths[column.columnKey] = column.width
  return widths
}, {} as Record<WithdrawalTableColumnKey, number>)
const WITHDRAWAL_TABLE_COLUMN_MIN_WIDTHS = WITHDRAWAL_TABLE_COLUMNS.reduce((widths, column) => {
  widths[column.columnKey] = column.minWidth
  return widths
}, {} as Record<WithdrawalTableColumnKey, number>)
const TRANSFER_TABLE_COLUMNS: Array<{
  columnKey: TransferTableColumnKey
  label: string
  width: number
  minWidth: number
  align?: "left" | "right"
}> = [
  { columnKey: "status", label: "상태", width: 104, minWidth: 88 },
  { columnKey: "subject", label: "과목", width: 88, minWidth: 72 },
  { columnKey: "fromTeacher", label: "전 선생님", width: 116, minWidth: 96 },
  { columnKey: "fromClassName", label: "전 수업", width: 170, minWidth: 130 },
  { columnKey: "student", label: "학생", width: 118, minWidth: 96 },
  { columnKey: "transferReason", label: "전반사유", width: 190, minWidth: 140 },
  { columnKey: "fromUndistributedTextbooks", label: "전 미배부 교재", width: 160, minWidth: 128 },
  { columnKey: "fromClassEndDate", label: "전 수업 종료일", width: 122, minWidth: 108 },
  { columnKey: "fromClassEndSession", label: "전 종료회차", width: 112, minWidth: 96 },
  { columnKey: "toTeacher", label: "후 선생님", width: 116, minWidth: 96 },
  { columnKey: "toClassName", label: "후 수업", width: 170, minWidth: 130 },
  { columnKey: "toClassStartDate", label: "후 수업 시작일", width: 122, minWidth: 108 },
  { columnKey: "toClassStartSession", label: "후 시작회차", width: 112, minWidth: 96 },
  { columnKey: "toUndistributedTextbooks", label: "후 미배부 교재", width: 160, minWidth: 128 },
  { columnKey: "operationsChecklist", label: "처리 확인", width: 170, minWidth: 180 },
  { columnKey: "action", label: "액션", width: 188, minWidth: 160, align: "right" },
]
const TRANSFER_DEFAULT_COLUMNS = ["student", "status", "fromClassName", "toClassName", "toClassStartDate", "operationsChecklist", "action"]
const TRANSFER_COLUMN_SETTINGS = TRANSFER_TABLE_COLUMNS.map((column) => ({
  id: column.columnKey, label: column.label, required: column.columnKey === "student" || column.columnKey === "action",
  defaultVisible: TRANSFER_DEFAULT_COLUMNS.includes(column.columnKey),
}))
const TRANSFER_TABLE_COLUMN_WIDTHS = TRANSFER_TABLE_COLUMNS.reduce((widths, column) => {
  widths[column.columnKey] = column.width
  return widths
}, {} as Record<TransferTableColumnKey, number>)
const TRANSFER_TABLE_COLUMN_MIN_WIDTHS = TRANSFER_TABLE_COLUMNS.reduce((widths, column) => {
  widths[column.columnKey] = column.minWidth
  return widths
}, {} as Record<TransferTableColumnKey, number>)
const WORD_RETEST_TABLE_COLUMN_WIDTHS: Record<WordRetestTableColumnKey, number> = {
  select: 40,
  status: 102,
  testAt: 132,
  expectedRetestAt: 168,
  teacher: 112,
  class: 128,
  student: 108,
  textbook: 220,
  unit: 108,
  note: 220,
  total: 96,
  cutoff: 86,
  score: 248,
  result: 132,
  action: 108,
}
const WORD_RETEST_TABLE_COLUMN_MIN_WIDTHS: Record<WordRetestTableColumnKey, number> = {
  select: 40,
  status: 88,
  testAt: 112,
  expectedRetestAt: 148,
  teacher: 96,
  class: 108,
  student: 88,
  textbook: 150,
  unit: 88,
  note: 160,
  total: 88,
  cutoff: 78,
  score: 210,
  result: 116,
  action: 92,
}
const WORD_RETEST_EXPECTED_RETEST_TIME_OPTIONS = Array.from({ length: 52 }, (_, index) => {
  const totalMinutes = 13 * 60 + index * 10
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`
})
function useStableEvent<T extends (...args: never[]) => unknown>(handler: T): T {
  const handlerRef = useRef(handler)

  useEffect(() => {
    handlerRef.current = handler
  }, [handler])

  const stableHandler = useCallback((...args: Parameters<T>) => handlerRef.current(...args), [])

  return stableHandler as T
}
const LINKED_SELECT_SEARCH_THRESHOLD = 12
const LINKED_SELECT_QUERY_OPTION_LIMIT = 50
const LINKED_SELECT_MANUAL_VALUE = "__manual__"
const HORIZONTAL_CHIP_BAR_CLASS = "flex gap-1.5 overflow-x-auto rounded-md border bg-background p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
const HORIZONTAL_MUTED_CHIP_BAR_CLASS = "tips-scroll-strip flex gap-1 overflow-x-auto rounded-[10px] bg-muted/75 p-1 ring-1 ring-inset ring-border/50"
const TOUCH_SCROLL_AREA_STYLE = {
  WebkitOverflowScrolling: "touch",
  overscrollBehavior: "contain",
  touchAction: "pan-y",
} as CSSProperties
const TODO_TEAM_FILTER_UNASSIGNED = "__unassigned__"
const TODO_TEAM_OPTIONS = ["영어팀", "수학팀", "관리팀", "조교팀"] as const
const TODO_FORM_PRIORITY_ORDER: OpsTaskPriority[] = ["urgent", "high", "normal", "low"]
const TODO_FORM_PRIORITY_OPTIONS = TODO_FORM_PRIORITY_ORDER
  .map((value) => OPS_TASK_PRIORITIES.find((priority) => priority.value === value))
  .filter((priority): priority is (typeof OPS_TASK_PRIORITIES)[number] => Boolean(priority))

function stopTouchScrollPropagation(event: TouchEvent<HTMLElement>) {
  event.stopPropagation()
}

const TODO_QUICK_ADD_PRIORITY_ALIASES: Partial<Record<string, OpsTaskPriority>> = {
  p1: "urgent",
  "!!": "urgent",
  "!1": "urgent",
  긴급: "urgent",
  급함: "urgent",
  최우선: "urgent",
  p2: "high",
  "!2": "high",
  높음: "high",
  중요: "high",
  p3: "normal",
  "!3": "normal",
  보통: "normal",
  p4: "low",
  "!4": "low",
  낮음: "low",
}
const TODO_TEAM_ALIASES: Record<string, (typeof TODO_TEAM_OPTIONS)[number]> = {
  english: "영어팀",
  영어: "영어팀",
  영어팀: "영어팀",
  math: "수학팀",
  mathematics: "수학팀",
  수학: "수학팀",
  수학팀: "수학팀",
  admin: "관리팀",
  operation: "관리팀",
  operations: "관리팀",
  관리: "관리팀",
  관리팀: "관리팀",
  assistant: "조교팀",
  assistants: "조교팀",
  조교: "조교팀",
  조교팀: "조교팀",
}

const TODO_VIEW_TABS: Array<{ key: TodoViewKey; label: string }> = [
  { key: "inbox", label: "받은함" },
  { key: "sent", label: "보낸함" },
  { key: "completed", label: "완료" },
]

const WORD_RETEST_ROLE_TABS: Array<{ key: WordRetestMode; label: string }> = [
  { key: "assistant", label: "조교선생님" },
  { key: "teacher", label: "담당선생님" },
]

const WORD_RETEST_BRANCH_FILTERS: Array<{ key: WordRetestBranchFilter; label: string }> = [
  { key: "all", label: "전체" },
  { key: "본관", label: "본관" },
  { key: "별관", label: "별관" },
]

const WORD_RETEST_PERIOD_FILTERS: Array<{ key: WordRetestPeriodFilter; label: string }> = [
  { key: "all", label: "전체 기간" },
  { key: "today", label: "오늘" },
  { key: "week", label: "이번주" },
  { key: "month", label: "이번달" },
  { key: "custom", label: "직접입력" },
]

const TODO_TABLE_SORT_COLUMNS: Array<{ key: TodoSortKey; label: string }> = [
  { key: "status", label: "상태" },
  { key: "priority", label: "우선순위" },
  { key: "due", label: "시작/마감" },
]

const TODO_DUE_FILTER_KEYS = new Set<TodoDueFilterKey>(["all", "overdue", "today", "upcoming", "unscheduled"])

const LEGACY_TODO_VIEW_ROUTES: Record<string, { list: TodoViewKey; sort?: TodoSortKey; due?: TodoDueFilterKey; status?: OpsTaskStatus }> = {
  all: { list: "inbox" },
  inbox: { list: "inbox" },
  today: { list: "inbox", sort: "due" },
  upcoming: { list: "inbox", sort: "due" },
  mine: { list: "inbox" },
  board: { list: "inbox", sort: "status" },
  calendar: { list: "inbox", sort: "due" },
  completed: { list: "completed" },
  sent: { list: "sent" },
  overdue: { list: "inbox", due: "overdue" },
  priority: { list: "inbox" },
  unassigned: { list: "inbox" },
  confirmation: { list: "inbox", status: "review_requested" },
}

const OPERATION_VIEW_TABS: Array<{ key: ViewKey; label: string }> = [
  { key: "all", label: "전체" },
  { key: "status", label: "상태별" },
  { key: "assignee", label: "담당자별" },
  { key: "calendar", label: "일정" },
]

const WITHDRAWAL_VIEW_TABS: Array<{ key: WithdrawalViewKey; label: string }> = [
  { key: "applicant", label: "신청" },
  { key: "operations", label: "처리 중" },
  { key: "closed", label: "완료" },
]

const REGISTRATION_VIEW_TABS = REGISTRATION_WORKFLOW_VIEWS.map(([key, label]) => ({ key, label }))

const REGISTRATION_VIEWS_REQUIRING_LINKED_LABELS = new Set<RegistrationWorkspaceViewKey>([
  "waiting",
  "enrollment",
  "completed",
])

const REGISTRATION_CALENDAR_KIND_TABS = [
  { key: "all", label: "전체 일정" },
  { key: "level_test", label: "레벨테스트" },
  { key: "visit_consultation", label: "방문상담" },
  { key: "observation", label: "청강" },
] as const

type RegistrationObservationDirectTarget = Extract<
  RegistrationDirectDeepLinkTarget,
  { kind: "observation" }
>

const registrationObservationClient = supabase as unknown as RegistrationObservationClient

const REGISTRATION_GRADE_OPTIONS = getRegistrationGradeOptions()

function getRegistrationAppointmentParticipantTrackIds(
  detail: OpsRegistrationObservationCaseDetail,
  appointmentId: string,
) {
  const appointment = detail.appointments.find((item) => item.id === appointmentId) || null
  if (!appointment) return []
  const participantIds = new Set(appointment.kind === "level_test"
    ? detail.levelTests.filter((item) => item.appointmentId === appointmentId).map((item) => item.trackId)
    : detail.consultations.filter((item) => item.appointmentId === appointmentId && item.mode === "visit").map((item) => item.trackId))
  return detail.tracks
    .filter((track) => participantIds.has(track.id))
    .sort((left, right) => (
      ACADEMIC_SUBJECT_VALUES.indexOf(left.subject) - ACADEMIC_SUBJECT_VALUES.indexOf(right.subject)
      || left.id.localeCompare(right.id)
    ))
    .map((track) => track.id)
}

function resolveRegistrationAppointmentFocus(
  detail: OpsRegistrationObservationCaseDetail,
  appointmentId: string,
  preferredTrackId: string | null,
) {
  const appointment = detail.appointments.find((item) => item.id === appointmentId) || null
  const participantTrackIds = getRegistrationAppointmentParticipantTrackIds(detail, appointmentId)
  if (!appointment || participantTrackIds.length === 0) return null
  const focusTrackId = preferredTrackId && participantTrackIds.includes(preferredTrackId)
    ? preferredTrackId
    : participantTrackIds[0]
  return { appointment, focusTrackId }
}

const WORKSPACE_TASK_TYPE: Record<WorkspaceKey, Exclude<OpsTaskType, "textbook">> = {
  todo: "general",
  registration: "registration",
  transfer: "transfer",
  withdrawal: "withdrawal",
  word_retest: "word_retest",
}

const WORKSPACE_LABELS: Record<WorkspaceKey, string> = {
  todo: "할 일",
  registration: "등록",
  transfer: "전반",
  withdrawal: "퇴원",
  word_retest: "영어 단어 재시험",
}

const WORKSPACE_SEARCH_PLACEHOLDERS: Record<WorkspaceKey, string> = {
  todo: "할 일 검색",
  registration: "등록 검색",
  transfer: "전반 검색",
  withdrawal: "퇴원 검색",
  word_retest: "단어 재시험 검색",
}

function getWorkspaceCreateActionLabel(workspace: WorkspaceKey, workspaceLabel: string) {
  if (workspace === "withdrawal") return "퇴원 신청"
  if (workspace === "transfer") return "전반 신청"
  if (workspace === "word_retest") return "추가"
  if (workspace === "todo") return "할 일 추가"
  return `${workspaceLabel} 추가`
}

const REGISTRATION_PIPELINE_NEXT_PREFIXES: Record<string, string> = {
  "1.": "1-1.",
  "1-1.": "2.",
  "2.": "3.",
  "5-1.": "6.",
  "6.": "7.",
}

const REGISTRATION_PIPELINE_NEXT_LABELS: Record<string, string> = {
  "1.": "진행 후 결과 입력",
  "1-1.": "상담 예약",
  "2.": "진행 후 상담 결과 입력",
  "5-1.": "수납·운영 확인",
  "6.": "등록 완료",
}

const TASK_FOCUS_LABELS: Record<Exclude<TaskFocus, "none">, string> = {
  today: "오늘 예정",
  overdue: "지연",
  mine: "내 담당",
  unassigned: "미정리",
  confirmation: "확인 필요",
}

const VALID_TASK_FOCUSES = new Set<TaskFocus>(["none", "today", "overdue", "mine", "unassigned", "confirmation"])

function RegistrationFocusTarget({ focusKey, children }: { focusKey: string; children: ReactNode }) {
  return <div className="min-w-0" data-registration-focus={focusKey}>{children}</div>
}

function RegistrationFieldLabel({
  label,
  requirement,
}: {
  label: string
  requirement: "required" | "optional"
}) {
  return requirement === "required"
    ? <RequiredFieldLabel label={label} />
    : <span>{label}</span>
}

function RegistrationSubjectField({
  label,
  values,
  onChange,
}: {
  label: ReactNode
  values: string[]
  onChange: (values: string[]) => void
}) {
  const fieldId = useId()
  const valueSet = new Set(values)
  const options = ACADEMIC_SUBJECT_VALUES.map((subject) => ({ value: subject, label: subject }))

  return (
    <div className="grid min-w-0 gap-1.5 text-sm font-medium">
      <span id={fieldId}>{label}</span>
      <div
        className="grid grid-cols-1 gap-1.5 sm:grid-cols-3"
        role="group"
        aria-labelledby={fieldId}
      >
        {options.map((option) => {
          const selected = valueSet.has(option.value)
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={selected}
              onClick={() => onChange(selected
                ? values.filter((value) => value !== option.value)
                : [...values, option.value])}
              className={[
                "inline-flex h-9 items-center justify-center gap-1.5 rounded-md border px-3 text-sm font-medium shadow-xs outline-none transition focus-visible:ring-2 focus-visible:ring-ring/40",
                selected
                  ? "border-primary/40 bg-primary/10 text-primary"
                  : "bg-background text-muted-foreground hover:border-foreground/30 hover:text-foreground",
              ].join(" ")}
            >
              {selected && <Check className="size-3.5" aria-hidden="true" />}
              {option.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function RegistrationFormSection({
  sectionKey,
  title,
  active,
  enabled,
  children,
}: {
  sectionKey: RegistrationFormSectionKey
  title: string
  active: boolean
  enabled: boolean
  children: ReactNode
}) {
  const headingId = useId()

  return (
    <section
      id={`registration-form-${sectionKey}`}
      aria-labelledby={headingId}
      data-registration-current={active ? "true" : "false"}
      className={[
        "grid min-w-0 gap-3 border-t py-4 first:border-t-0 first:pt-0",
        active ? "-mx-3 bg-primary/5 px-3" : "",
      ].join(" ")}
    >
      <div className="flex min-w-0 items-center gap-2">
        <h3
          id={headingId}
          className={[
            "min-w-0 text-sm font-semibold transition-colors",
            active ? "text-primary" : !enabled ? "text-muted-foreground" : "",
          ].join(" ")}
        >
          {title}
        </h3>
      </div>
      <fieldset disabled={!enabled} className={[
        "grid min-w-0 gap-3",
        !enabled ? "cursor-not-allowed opacity-45" : "",
      ].join(" ")}>
        <legend className="sr-only">{title}</legend>
        {children}
      </fieldset>
    </section>
  )
}

function getFormDetailTabs(type: OpsTaskType): Array<{ key: FormDetailStepKey; label: string }> {
  if (type === "registration") {
    return [
      { key: "registration_contact", label: "문의" },
      { key: "registration_test", label: "평가/상담" },
      { key: "registration_start", label: "등록 결정" },
      { key: "registration_checks", label: "입학 처리" },
    ]
  }

  if (type === "withdrawal") {
    return [
      { key: "withdrawal_basic", label: "신청" },
      { key: "withdrawal_reason", label: "처리" },
      { key: "withdrawal_checks", label: "완료" },
    ]
  }

  if (type === "transfer") {
    return [
      { key: "transfer_basic", label: "전반" },
      { key: "transfer_schedule", label: "일정" },
      { key: "transfer_checks", label: "체크" },
    ]
  }

  if (type === "word_retest") {
    return [
      { key: "word_retest_basic", label: "응시" },
      { key: "word_retest_scope", label: "범위" },
      { key: "word_retest_scores", label: "점수" },
    ]
  }

  return []
}

function getDefaultFormDetailStep(type: OpsTaskType): FormDetailStepKey {
  return getFormDetailTabs(type)[0]?.key || "registration_contact"
}

function isViewKey(value: string): value is ViewKey {
  return OPERATION_VIEW_TABS.some((tab) => tab.key === value)
}

function isWithdrawalViewKey(value: string): value is WithdrawalViewKey {
  return WITHDRAWAL_VIEW_TABS.some((tab) => tab.key === value)
}

function isTodoViewKey(value: string): value is TodoViewKey {
  return TODO_VIEW_TABS.some((tab) => tab.key === value)
}

function isTodoSortKey(value: string): value is TodoSortKey {
  return TODO_TABLE_SORT_COLUMNS.some((column) => column.key === value)
}

function isTodoDueFilterKey(value: string): value is TodoDueFilterKey {
  return TODO_DUE_FILTER_KEYS.has(value as TodoDueFilterKey)
}

function isWordRetestModeKey(value: string): value is WordRetestMode {
  return WORD_RETEST_ROLE_TABS.some((tab) => tab.key === value)
}

function isWordRetestBranchFilterKey(value: string): value is WordRetestBranchFilter {
  return WORD_RETEST_BRANCH_FILTERS.some((filter) => filter.key === value)
}

function isWordRetestPeriodFilterKey(value: string): value is WordRetestPeriodFilter {
  return WORD_RETEST_PERIOD_FILTERS.some((filter) => filter.key === value)
}

function getTodoRouteState(searchParams: URLSearchParams): { list: TodoViewKey; sort?: TodoSortKey; due?: TodoDueFilterKey; status?: OpsTaskStatus } | null {
  const nextList = searchParams.get("list") || ""
  const nextFilter = searchParams.get("filter") || ""
  const nextSort = searchParams.get("sort") || ""
  const nextDue = searchParams.get("due") || ""
  const nextStatus = searchParams.get("status") || ""
  const routeStatus = OPS_TASK_STATUSES.some((status) => status.value === nextStatus) ? nextStatus as OpsTaskStatus : undefined
  if (isTodoViewKey(nextList)) {
    return {
      list: nextList,
      sort: isTodoSortKey(nextSort) ? nextSort : undefined,
      due: isTodoDueFilterKey(nextDue) ? nextDue : undefined,
      status: routeStatus,
    }
  }
  if (nextFilter === "overdue") return { list: "inbox", due: "overdue" }
  if (nextFilter === "priority") return { list: "inbox" }
  if (nextFilter === "unassigned") return { list: "inbox", due: "unscheduled" }
  if (nextFilter === "mine") return { list: "inbox" }
  if (nextFilter === "confirmation") return { list: "inbox", status: "review_requested" }
  if (LEGACY_TODO_VIEW_ROUTES[nextList]) return LEGACY_TODO_VIEW_ROUTES[nextList]

  const legacyView = searchParams.get("view") || ""
  return LEGACY_TODO_VIEW_ROUTES[legacyView] || null
}

function getTodoEmptyLabel(view: TodoViewKey, isFilteredEmpty: boolean) {
  if (isFilteredEmpty) return "조건에 맞는 할 일 없음"
  if (view === "inbox") return "받은함 비어 있음"
  if (view === "sent") return "보낸함 비어 있음"
  if (view === "completed") return "완료한 할 일 없음"
  return "할 일 없음"
}

function isTaskFocus(value: string): value is TaskFocus {
  return VALID_TASK_FOCUSES.has(value as TaskFocus)
}

function isEnglishOperationOption(value: string) {
  const normalized = value.replace(/\s+/g, "").toLowerCase()
  return normalized.includes("영어") || normalized.includes("english")
}

function normalizeTaskTeamValue(value?: string | string[]) {
  const values = Array.isArray(value)
    ? value
    : String(value || "").split(/[,\s/|]+/)

  for (const rawValue of values) {
    const normalized = String(rawValue || "").replace(/\s+/g, "").toLowerCase()
    if (!normalized) continue
    const aliasedTeam = TODO_TEAM_ALIASES[normalized]
    if (aliasedTeam) return aliasedTeam
    const matchingTeam = TODO_TEAM_OPTIONS.find((team) => team.replace(/\s+/g, "").toLowerCase() === normalized)
    if (matchingTeam) return matchingTeam
  }

  return ""
}

function buildTaskProfileTeamLookup(profiles: OpsProfileOption[], teachers: OpsTeacherOption[]) {
  const profilesByContact = new Map<string, OpsProfileOption>()
  profiles.forEach((profile) => {
    [profile.email, profile.loginId].forEach((value) => {
      const key = String(value || "").trim().toLowerCase()
      if (key) profilesByContact.set(key, profile)
    })
  })

  const profileTeamById = new Map<string, string>()
  teachers.forEach((teacher) => {
    const team = normalizeTaskTeamValue(teacher.subjects)
    if (!team) return
    const contactKey = String(teacher.accountEmail || "").trim().toLowerCase()
    const profileId = teacher.profileId || profilesByContact.get(contactKey)?.id || ""
    if (profileId) profileTeamById.set(profileId, team)
  })

  return profileTeamById
}

function getProfilesForTeam(
  profiles: OpsProfileOption[],
  team: string,
  profileTeamById: Map<string, string>,
  selectedProfileId = "",
) {
  const normalizedTeam = normalizeTaskTeamValue(team)
  if (!normalizedTeam) return profiles

  return profiles.filter((profile) => (
    profileTeamById.get(profile.id) === normalizedTeam || profile.id === selectedProfileId
  ))
}

function shouldClearProfileForTeam(profileId: string | undefined, team: string, profileTeamById: Map<string, string>) {
  const normalizedTeam = normalizeTaskTeamValue(team)
  if (!profileId || !normalizedTeam) return false
  return profileTeamById.get(profileId) !== normalizedTeam
}

function isWordRetestClassOption(classItem?: OpsClassOption) {
  if (!classItem) return false
  const canonicalSubject = parseAcademicSubject(classItem.subject)
  if (canonicalSubject) return subjectSupports(canonicalSubject, "word_retest")
  return isEnglishOperationOption([classItem.subject, classItem.meta, classItem.label].filter(Boolean).join(" "))
}

function getStudentRosterClassIds(student: OpsStudentOption | undefined, classes: OpsClassOption[]) {
  if (!student) return []
  const linkedIds = new Set(student.classIds)
  classes.forEach((classItem) => {
    if (classItem.studentIds.includes(student.id)) linkedIds.add(classItem.id)
  })
  return [...linkedIds]
}

function buildWithdrawalCreatePrefill(
  studentId: string,
  students: OpsStudentOption[],
  classes: OpsClassOption[],
): Partial<OpsTaskInput> {
  const student = students.find((item) => item.id === studentId)
  if (!student) return {}

  const classIds = getStudentRosterClassIds(student, classes)
  const classItem = classIds.length === 1
    ? classes.find((item) => item.id === classIds[0])
    : undefined

  return {
    title: `${student.label} 퇴원`,
    studentId: student.id,
    studentName: student.label,
    classId: classItem?.id || "",
    className: classItem?.label || "",
    subject: classItem?.subject || "",
    withdrawal: {
      schoolGrade: student.grade,
      teacherName: classItem?.teacher || "",
    },
  }
}

function uniqueClassOptions(classes: OpsClassOption[]) {
  const seenIds = new Set<string>()
  return classes.filter((classItem) => {
    if (seenIds.has(classItem.id)) return false
    seenIds.add(classItem.id)
    return true
  })
}

function uniqueStudentOptions(students: OpsStudentOption[]) {
  const seenIds = new Set<string>()
  return students.filter((student) => {
    if (seenIds.has(student.id)) return false
    seenIds.add(student.id)
    return true
  })
}

function getWordRetestStudentOptions(students: OpsStudentOption[], classItem?: OpsClassOption, selectedStudentId = "") {
  const selectedStudent = students.find((student) => student.id === selectedStudentId)
  if (!classItem) return uniqueStudentOptions([selectedStudent, ...students].filter(Boolean) as OpsStudentOption[])

  const classStudentIds = new Set([...classItem.studentIds, ...classItem.waitlistIds])
  const rosterStudents = students.filter((student) => (
    classStudentIds.has(student.id) ||
    student.classIds.includes(classItem.id) ||
    student.waitlistClassIds.includes(classItem.id)
  ))

  return uniqueStudentOptions([selectedStudent, ...(rosterStudents.length > 0 ? rosterStudents : students)].filter(Boolean) as OpsStudentOption[])
}

function getWordRetestClassOptions(classes: OpsClassOption[], student?: OpsStudentOption, selectedClassId = "", teacher?: OpsTeacherOption) {
  const baseClasses = classes.filter(isWordRetestClassOption)
  const teacherName = normalizeLookupValue(teacher?.label)
  const teacherClasses = teacherName ? baseClasses.filter((classItem) => normalizeLookupValue(classItem.teacher) === teacherName) : []
  const teacherScopedClasses = teacherClasses.length > 0 ? teacherClasses : baseClasses
  const studentClassIds = getStudentRosterClassIds(student, classes)
  const studentClasses = teacherScopedClasses.filter((classItem) => studentClassIds.includes(classItem.id))
  const selectedClass = baseClasses.find((classItem) => classItem.id === selectedClassId)
  return uniqueClassOptions([selectedClass, ...(studentClasses.length > 0 ? studentClasses : teacherScopedClasses)].filter(Boolean) as OpsClassOption[])
}

function isWordRetestTeacherOption(teacher?: OpsTeacherOption) {
  if (!teacher) return false
  const canonicalSubjects = teacher.subjects
    .map(parseAcademicSubject)
    .filter((subject) => subject !== null)
  if (canonicalSubjects.length > 0) {
    return canonicalSubjects.some((canonicalSubject) => subjectSupports(canonicalSubject, "word_retest"))
  }
  const meta = teacher.meta || teacher.label || ""
  return teacher.subjects.some((subject) => isEnglishOperationOption(subject)) || isEnglishOperationOption(meta)
}

function uniqueTeacherOptions(teachers: OpsTeacherOption[]) {
  const seenIds = new Set<string>()
  return teachers.filter((teacher) => {
    if (seenIds.has(teacher.id)) return false
    seenIds.add(teacher.id)
    return true
  })
}

function getWordRetestTeacherOptions(teachers: OpsTeacherOption[], selectedTeacherId = "") {
  const baseTeachers = teachers.filter(isWordRetestTeacherOption)
  const selectedTeacher = baseTeachers.find((teacher) => teacher.id === selectedTeacherId)
  return uniqueTeacherOptions([selectedTeacher, ...baseTeachers].filter(Boolean) as OpsTeacherOption[])
}

function matchesWithdrawalSubject(value: string | undefined, selectedSubject: string) {
  const normalizedValue = normalizeLookupValue(value)
  const normalizedSubject = normalizeLookupValue(selectedSubject)
  if (!normalizedSubject) return true
  if (!normalizedValue) return false
  return normalizedValue === normalizedSubject ||
    normalizedValue.includes(normalizedSubject) ||
    normalizedSubject.includes(normalizedValue)
}

function getWithdrawalSubjectOptions(classes: OpsClassOption[], selectedSubject = ""): TaskListboxOption[] {
  const subjects = classes
    .map((classItem) => classItem.subject.trim())
    .filter(Boolean)
  const selected = selectedSubject.trim()
  return [
    { value: "", label: "과목 선택" },
    ...Array.from(new Set([selected, ...subjects].filter(Boolean))).map((subject) => ({
      value: subject,
      label: subject,
    })),
  ]
}

function getWithdrawalTeacherOptions(
  teachers: OpsTeacherOption[],
  classes: OpsClassOption[],
  selectedSubject = "",
  selectedTeacherName = "",
): LinkedSelectOption[] {
  const subjectClasses = classes.filter((classItem) => matchesWithdrawalSubject(classItem.subject, selectedSubject))
  const subjectClassTeacherNames = new Map<string, string>()
  subjectClasses.forEach((classItem) => {
    const teacherName = classItem.teacher.trim()
    const normalizedTeacherName = normalizeLookupValue(teacherName)
    if (teacherName && normalizedTeacherName) subjectClassTeacherNames.set(normalizedTeacherName, teacherName)
  })

  const selectedTeacher = selectedTeacherName.trim()
  const matchingTeachers = teachers.filter((teacher) => (
    matchesWithdrawalSubject(teacher.subjects.join(" "), selectedSubject) ||
    subjectClassTeacherNames.has(normalizeLookupValue(teacher.label)) ||
    normalizeLookupValue(teacher.label) === normalizeLookupValue(selectedTeacher)
  ))
  const realTeacherOptions = matchingTeachers.map((teacher) => ({
    id: teacher.id,
    label: teacher.label,
    meta: teacher.subjects.join(" · "),
    searchText: [teacher.accountEmail, teacher.meta].filter(Boolean).join(" "),
  }))
  const realTeacherNames = new Set(realTeacherOptions.map((teacher) => normalizeLookupValue(teacher.label)))
  const syntheticTeacherOptions = [...subjectClassTeacherNames.entries()]
    .filter(([normalizedTeacherName]) => !realTeacherNames.has(normalizedTeacherName))
    .map(([normalizedTeacherName, teacherName]) => ({
      id: `withdrawal-teacher:${normalizedTeacherName}`,
      label: teacherName,
      meta: selectedSubject,
    }))
  const selectedTeacherOption = selectedTeacher && ![...realTeacherNames, ...syntheticTeacherOptions.map((teacher) => normalizeLookupValue(teacher.label))].includes(normalizeLookupValue(selectedTeacher))
    ? [{ id: `withdrawal-teacher:${normalizeLookupValue(selectedTeacher)}`, label: selectedTeacher, meta: selectedSubject }]
    : []
  const seenLabels = new Set<string>()
  return [...selectedTeacherOption, ...realTeacherOptions, ...syntheticTeacherOptions].filter((teacher) => {
    const key = normalizeLookupValue(teacher.label)
    if (!key || seenLabels.has(key)) return false
    seenLabels.add(key)
    return true
  })
}

function getWithdrawalClassOptions(
  classes: OpsClassOption[],
  selectedSubject = "",
  selectedTeacherName = "",
  selectedClassId = "",
) {
  const normalizedTeacherName = normalizeLookupValue(selectedTeacherName)
  const selectedClass = classes.find((classItem) => classItem.id === selectedClassId)
  const filteredClasses = requestClassOptions(classes).filter((classItem) => (
    matchesWithdrawalSubject(classItem.subject, selectedSubject) &&
    (!normalizedTeacherName || normalizeLookupValue(classItem.teacher) === normalizedTeacherName)
  ))
  return uniqueClassOptions([selectedClass, ...filteredClasses].filter(Boolean) as OpsClassOption[])
}

function getWithdrawalStudentOptions(
  students: OpsStudentOption[],
  classes: OpsClassOption[],
  classOptions: OpsClassOption[],
  selectedClassId = "",
  selectedStudentId = "",
) {
  const selectedStudent = students.find((student) => student.id === selectedStudentId)
  const candidateClassIds = selectedClassId
    ? new Set([selectedClassId])
    : new Set(classOptions.map((classItem) => classItem.id))
  const filteredStudents = candidateClassIds.size > 0
    ? students.filter((student) => getStudentRosterClassIds(student, classes).some((classId) => candidateClassIds.has(classId)))
    : students
  return uniqueStudentOptions([selectedStudent, ...(filteredStudents.length > 0 ? filteredStudents : students)].filter(Boolean) as OpsStudentOption[])
}

function findCurrentUserTeacherOption(
  teachers: OpsTeacherOption[],
  userId: string,
  ...references: unknown[]
) {
  const safeUserId = String(userId || "").trim()
  const normalizedReferences = new Set(references.map(normalizeLookupValue).filter(Boolean))
  return teachers.find((teacher) => {
    if (safeUserId && teacher.profileId === safeUserId) return true
    return [
      teacher.accountEmail,
      teacher.label,
    ].some((value) => normalizedReferences.has(normalizeLookupValue(value)))
  })
}

function normalizeWordRetestTextbookSubjectLabel(subject: string) {
  const value = subject.trim()
  const normalized = value.toLowerCase()
  if (!value || normalized === "other") return "기타"
  if (normalized === "english") return "영어"
  if (normalized === "math") return "수학"
  return value
}

function isWordRetestTextbookOption(textbook: OpsTextbookOption) {
  const canonicalSubject = parseAcademicSubject(textbook.subject)
  if (canonicalSubject && !subjectSupports(canonicalSubject, "word_retest")) return false
  return inferWordRetestTextbookSubject(textbook) === "어휘"
}

function inferWordRetestTextbookSubject(textbook: OpsTextbookOption) {
  const text = normalizeLookupValue([textbook.subject, textbook.label, textbook.publisher, textbook.meta].filter(Boolean).join(" "))
  if (/(단어|어휘|보카|voca|vocab|vocabulary)/i.test(text)) return "어휘"
  if (/(문법|grammar)/i.test(text)) return "문법"
  if (/(독해|reading|read)/i.test(text)) return "독해"
  if (/(듣기|리스닝|listening)/i.test(text)) return "듣기"
  if (/(내신|학교별|school)/i.test(text)) return "내신"
  if (/(수능|모의|mock|exam)/i.test(text)) return "수능"
  if (/(영어|english)/i.test(text)) return "영어"
  return normalizeWordRetestTextbookSubjectLabel(textbook.subject || "")
}

function inferWordRetestTextbookGrade(textbook: OpsTextbookOption) {
  const text = normalizeLookupValue([textbook.label, textbook.subject, textbook.meta].filter(Boolean).join(" "))
  if (/(초[1-6]|초등|elementary)/i.test(text)) return "초등"
  if (/(중[1-3]|중등|middle)/i.test(text)) return "중등"
  if (/(고[1-3]|고등|high)/i.test(text)) return "고등"
  return ""
}

function inferWordRetestTextbookGradePill(textbook: OpsTextbookOption) {
  const text = normalizeLookupValue([textbook.label, textbook.subject, textbook.meta].filter(Boolean).join(" "))
  const exactGrade = text.match(/(초[1-6]|중[1-3]|고[1-3])/)
  if (exactGrade) return exactGrade[1]
  if (/(초등|elementary)/i.test(text)) return "초등"
  if (/(중등|middle)/i.test(text)) return "중등"
  if (/(고등|high)/i.test(text)) return "고등"
  return ""
}

function uniqueTextFilters(values: string[]) {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))]
}

function getWordRetestTextbookGradeFilters(textbooks: OpsTextbookOption[]) {
  const availableFilters = new Set(uniqueTextFilters(textbooks.filter(isWordRetestTextbookOption).map(inferWordRetestTextbookGrade)))
  return ["초등", "중등", "고등"].filter((filterValue) => availableFilters.has(filterValue))
}

function getWordRetestTextbookOptions(
  textbooks: OpsTextbookOption[],
  selectedTextbookId = "",
  gradeFilter = "all",
) {
  const eligibleTextbooks = textbooks.filter(isWordRetestTextbookOption)
  const filteredTextbooks = eligibleTextbooks.filter((textbook) => (
    gradeFilter === "all" || inferWordRetestTextbookGrade(textbook) === gradeFilter
  ))
  const selectedTextbook = eligibleTextbooks.find((textbook) => textbook.id === selectedTextbookId)
  const candidates = [selectedTextbook, ...filteredTextbooks].filter((textbook): textbook is OpsTextbookOption => Boolean(textbook))
  return candidates.filter((textbook, index, list) => list.findIndex((item) => item.id === textbook.id) === index)
}

function getUnknownErrorMessage(error: unknown) {
  if (error instanceof Error && error.message) return error.message
  if (typeof error === "object" && error) return String((error as { message?: unknown }).message || "")
  return typeof error === "string" ? error : ""
}

function getOpsTaskActionErrorMessage(error: unknown, fallback: string) {
  const rawMessage = getUnknownErrorMessage(error)
  const message = rawMessage.includes("withdrawal_last_lesson_date_in_future")
    ? "마지막 수업일까지 수업을 마친 뒤 퇴원 완료를 처리해 주세요. 퇴원일을 확인해 주세요."
    : rawMessage.includes("withdrawal_settlement_check_conflict")
    ? "다른 관리자가 비용 확인을 변경했습니다. 새로고침 후 다시 확인해 주세요."
    : rawMessage.includes("ops_withdrawal_registration_changed")
      ? "신청 이후 학생의 수업 등록이 바뀌었습니다. 명단을 확인하고 퇴원 신청을 다시 검토해 주세요."
      : rawMessage.includes("dashboard_conflict_task_delete_forbidden")
        ? "일정 충돌에서 만든 할 일은 삭제 대신 완료 또는 취소해 주세요."
        : rawMessage.includes("ops_task_delete_forbidden")
          ? "이 업무를 삭제할 권한이 없습니다."
          : rawMessage.includes("registration_case_delete_not_allowed")
            ? "대기 또는 등록이 시작된 신청은 삭제할 수 없습니다."
            : rawMessage.toLowerCase().includes("upstream request timeout")
              ? "서버 응답이 지연되었습니다. 잠시 후 다시 시도해 주세요."
              : rawMessage || fallback
  const cleanupError = typeof error === "object" && error ? (error as { cleanupError?: unknown }).cleanupError : null
  const cleanupText = getUnknownErrorMessage(cleanupError)
  const cleanupMessage = cleanupText ? `생성 정리 확인 필요: ${cleanupText}` : ""
  return cleanupMessage ? `${message}\n${cleanupMessage}` : message
}

const EMPTY_FORM: OpsTaskInput = {
  title: "",
  type: "general",
  status: "requested",
  priority: "normal",
  requestedBy: "",
  requestedTeam: "",
  assigneeId: "",
  assigneeTeam: "",
  secondaryAssigneeId: "",
  studentId: "",
  classId: "",
  textbookId: "",
  studentName: "",
  className: "",
  textbookTitle: "",
  campus: "",
  subject: "",
  startAt: "",
  dueAt: "",
  memo: "",
  registration: {},
  withdrawal: {},
  transfer: {},
  wordRetest: { branch: "본관", retestStatus: "not_started", expectedRetestAt: "" },
}

function cloneForm(input: OpsTaskInput = EMPTY_FORM): OpsTaskInput {
  return {
    ...EMPTY_FORM,
    ...input,
    registration: { pipelineStatus: REGISTRATION_PIPELINE_STATUSES[0]?.value || "0. 등록 문의", ...(input.registration || {}) },
    withdrawal: { ...(input.withdrawal || {}) },
    transfer: { ...(input.transfer || {}) },
    wordRetest: { branch: "본관", retestStatus: "not_started", expectedRetestAt: "", ...(input.wordRetest || {}) },
  }
}

function serializeOpsTaskInput(input: OpsTaskInput) {
  return JSON.stringify(input)
}

function getWordRetestExpectedAtInputValue(value?: string) {
  const normalized = String(value || "").trim()
  if (!normalized) return ""
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(normalized)) return normalized
  return isoToSeoulDateTimeInput(normalized)
}

function formFromTask(task: OpsTask): OpsTaskInput {
  const taskWordRetest = task.wordRetest
  const wordRetest = taskWordRetest
    ? {
        ...taskWordRetest,
        requestNote: taskWordRetest.requestNote || task.memo || "",
        expectedRetestAt: getWordRetestExpectedAtInputValue(taskWordRetest.expectedRetestAt),
      }
    : undefined
  return cloneForm({
    title: task.title,
    type: task.type,
    status: task.status,
    priority: task.priority,
    requestedBy: task.requestedBy,
    requestedTeam: task.requestedTeam,
    assigneeId: task.assigneeId,
    assigneeTeam: task.assigneeTeam,
    secondaryAssigneeId: task.secondaryAssigneeId,
    studentId: task.studentId,
    classId: task.classId,
    textbookId: task.textbookId,
    studentName: task.studentName,
    className: task.className,
    textbookTitle: task.textbookTitle,
    campus: task.campus,
    subject: task.subject,
    startAt: task.startAt,
    dueAt: task.dueAt,
    completedAt: task.completedAt,
    memo: task.memo,
    registration: task.registration,
    withdrawal: task.withdrawal,
    transfer: task.transfer,
    wordRetest,
  })
}

function inputFromTaskForPreview(task: OpsTask): OpsTaskInput {
  return formFromTask(task)
}

function inputFromTaskForCompletionCheck(task: OpsTask): OpsTaskInput {
  return { ...inputFromTaskForPreview(task), status: "done" }
}

function getCompletionIntentForBlockedEdit(task: OpsTask, blockers: string[]): FormCompletionIntent | null {
  if (blockers.length === 0 || task.type === "general") return null
  if (task.type === "registration") {
    return { registrationPipelineStatus: findRegistrationPipelineStatus("7.") || "7. 등록 완료" }
  }
  return { status: "done" }
}

function applyFormCompletionIntent(input: OpsTaskInput, intent: FormCompletionIntent | null): OpsTaskInput {
  if (!intent) return input

  if (input.type === "registration" && intent.registrationPipelineStatus) {
    return {
      ...input,
      registration: {
        ...(input.registration || {}),
        pipelineStatus: intent.registrationPipelineStatus,
      },
    }
  }

  if (input.type === "word_retest" && intent.wordRetestStatus) {
    return {
      ...input,
      status: intent.status || input.status,
      completedAt: intent.status === "requested" ? "" : input.completedAt,
      wordRetest: {
        ...(input.wordRetest || {}),
        retestStatus: intent.wordRetestStatus,
      },
    }
  }

  if (intent.status) return { ...input, status: intent.status }

  return input
}

function getFormCompletionIntentSubmitLabel(intent: FormCompletionIntent | null, taskType: OpsTaskInput["type"], isEditing: boolean) {
  if (!intent && taskType === "withdrawal" && !isEditing) return "퇴원 신청"
  if (!intent && taskType === "transfer" && !isEditing) return "전반 신청"
  if (!intent) return "저장"
  if (intent.kind === "word_retest_retry") {
    return intent.retryReason === "absent"
      ? "재재시험 추가 및 미응시 확인"
      : "재재시험 추가 및 불합격 확인"
  }
  if (intent.registrationPipelineStatus) return `저장 후 ${getCompactRegistrationPipelineLabel(intent.registrationPipelineStatus)}`
  if (intent.status === "done") return "저장 후 완료"
  return "저장"
}

function getTransferRequiredInputBlockers(input: OpsTaskInput) {
  if (input.type !== "transfer") return []

  const transfer = input.transfer || {}
  const blockers: string[] = []

  if (!String(input.subject || "").trim()) blockers.push("과목")
  if (!String(transfer.fromTeacherName || "").trim()) blockers.push("전 선생님")
  if (!String(transfer.fromClassId || "").trim()) blockers.push("전 수업")
  if (!String(input.studentId || "").trim()) blockers.push("학생")
  if (!String(transfer.fromClassEndDate || "").trim()) blockers.push("전 수업 종료일")
  if (!String(transfer.toTeacherName || "").trim()) blockers.push("후 선생님")
  if (!String(transfer.toClassId || "").trim()) blockers.push("후 수업")
  if (!String(transfer.toClassStartDate || "").trim()) blockers.push("후 수업 시작일")

  return blockers
}

function canSubmitOpsTaskForm(input: OpsTaskInput, isEditing: boolean) {
  if (input.type === "registration" && !isEditing) {
    return true
  }
  if (input.type === "transfer") {
    return getTransferRequiredInputBlockers(input).length === 0
  }
  if (input.type !== "withdrawal" || isEditing) return true
  const withdrawal = input.withdrawal || {}
  return Boolean(
    input.subject &&
    withdrawal.teacherName &&
    input.classId &&
    input.studentId,
  )
}

function isRegistrationPipelineComplete(input: OpsTaskInput) {
  return input.status === "done" || String(input.registration?.pipelineStatus || "").startsWith("7.")
}

function getMissingWithdrawalCheckLabels(withdrawal?: OpsTaskInput["withdrawal"]) {
  return [
    { checked: Boolean(withdrawal?.makeeduWithdrawalDone), label: "메이크에듀 퇴원처리" },
  ].filter((item) => !item.checked).map((item) => item.label)
}

function getMissingTransferCheckLabels(transfer?: OpsTaskInput["transfer"]) {
  return [
    { checked: Boolean(transfer?.makeeduTransferDone), label: "메이크에듀 전반처리" },
    { checked: Boolean(transfer?.feeProcessed), label: "수업료 처리" },
    { checked: Boolean(transfer?.textbookFeeProcessed), label: "교재비 처리" },
  ].filter((item) => !item.checked).map((item) => item.label)
}

function hasLinkedRecord(value: unknown) {
  return Boolean(String(value || "").trim())
}

function hasWordRetestScore(wordRetest?: OpsTaskInput["wordRetest"]) {
  return [wordRetest?.firstScore, wordRetest?.secondScore, wordRetest?.thirdScore].some((score) =>
    Boolean(String(score || "").trim()),
  )
}

function isWordRetestAbsent(wordRetest?: OpsTaskInput["wordRetest"]) {
  return String(wordRetest?.retestStatus || "").trim() === "absent"
}

function shouldRequireWordRetestScore(wordRetest?: OpsTaskInput["wordRetest"]) {
  return !isWordRetestAbsent(wordRetest) && !hasWordRetestScore(wordRetest)
}

function parseWordRetestScoreValue(value?: string) {
  const normalized = String(value || "").trim()
  if (!normalized) return null
  const parsed = Number(normalized)
  return Number.isFinite(parsed) ? parsed : null
}

function getWordRetestAttemptScoreFeedback(score?: string, totalQuestionCount?: string, cutoffQuestionCount?: string) {
  const correctCount = parseWordRetestScoreValue(score)
  const totalCount = parseWordRetestScoreValue(totalQuestionCount)
  const cutoffCount = parseWordRetestScoreValue(cutoffQuestionCount)
  const feedback: { label: string; tone: "muted" | "pass" | "retry" }[] = []

  if (correctCount === null) return feedback

  if (totalCount !== null && totalCount > 0) {
    const percent = Math.max(0, Math.min(100, Math.round((correctCount / totalCount) * 100)))
    feedback.push({ label: `${percent}점`, tone: "muted" })
  }

  if (cutoffCount !== null) {
    feedback.push({ label: correctCount >= cutoffCount ? "통과" : "재시험", tone: correctCount >= cutoffCount ? "pass" : "retry" })
  }

  return feedback
}

function getWordRetestScoreValues(wordRetest?: OpsTaskInput["wordRetest"]) {
  return [wordRetest?.firstScore, wordRetest?.secondScore, wordRetest?.thirdScore]
    .map(parseWordRetestScoreValue)
    .filter((score): score is number => score !== null)
}

function getWordRetestScoreResult(wordRetest?: OpsTaskInput["wordRetest"]) {
  const cutoff = parseWordRetestScoreValue(wordRetest?.cutoffQuestionCount)
  const scores = getWordRetestScoreValues(wordRetest)

  if (cutoff === null || scores.length === 0) return null
  return scores.some((score) => score >= cutoff) ? "passed" : "failed"
}

function getWordRetestBestScore(wordRetest?: OpsTaskInput["wordRetest"]) {
  const scores = getWordRetestScoreValues(wordRetest)
  return scores.length > 0 ? Math.max(...scores) : null
}

function getWordRetestScorePercent(wordRetest?: OpsTaskInput["wordRetest"]) {
  const bestScore = getWordRetestBestScore(wordRetest)
  const totalCount = parseWordRetestScoreValue(wordRetest?.totalQuestionCount)
  if (bestScore === null || totalCount === null || totalCount <= 0) return null
  return Math.max(0, Math.min(100, Math.round((bestScore / totalCount) * 100)))
}

function getWordRetestBranch(task: OpsTask) {
  return String(task.wordRetest?.branch || task.campus || "본관").trim() || "본관"
}

function getWordRetestTeacherLabel(task: OpsTask) {
  return task.wordRetest?.teacherName || task.assigneeLabel || task.requestedByLabel || "미지정"
}

function getWordRetestStudentLabel(task: OpsTask) {
  return task.studentName || task.wordRetest?.studentName || "미지정"
}

function getWordRetestClassLabel(task: OpsTask) {
  return task.className || task.wordRetest?.className || "미지정"
}

function getWordRetestTextbookLabel(task: OpsTask) {
  return task.textbookTitle || task.wordRetest?.textbookName || "미지정"
}

function getWordRetestUnitLabel(task: OpsTask) {
  return task.wordRetest?.unit || "미지정"
}

function getWordRetestNote(task: Pick<OpsTask, "memo" | "wordRetest">) {
  return String(task.wordRetest?.requestNote || task.memo || "").trim()
}

function formatWordRetestExpectedAt(value?: string) {
  const localValue = getWordRetestExpectedAtInputValue(value)
  return localValue ? localValue.replace("T", " ") : "미정"
}

function getExpectedRetestDraftFromValue(value?: string): DateTimePickerDraftState {
  const match = String(value || "").match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/)
  if (!match) return { ...EMPTY_DATE_TIME_PICKER_DRAFT }
  return {
    date: match[1],
    time: match[2],
    isComplete: true,
    isPartial: false,
  }
}

function getWordRetestResultLabel(wordRetest?: OpsTaskInput["wordRetest"]) {
  if (isWordRetestAbsent(wordRetest)) return "미응시"
  const result = getWordRetestScoreResult(wordRetest)
  if (result === "passed") return "통과"
  if (result === "failed") return "재시험"
  return "미정"
}

function getWordRetestStatusLabel(value?: string, taskStatus?: OpsTaskStatus, wordRetest?: OpsTaskInput["wordRetest"]) {
  const statusValue = String(value || "not_started").trim() || "not_started"
  if (taskStatus === "review_requested" || taskStatus === "done") {
    if (statusValue === "absent") return "미응시"
    const scoreResult = getWordRetestScoreResult(wordRetest)
    if (scoreResult === "passed") return "완료: 합격"
    if (scoreResult === "failed") return "미완료: 불합격"
    if (statusValue === "done" || statusValue === "in_progress") return "완료"
  }
  return WORD_RETEST_STATUSES.find((status) => status.value === statusValue)?.label || "시작 전"
}

function getWordRetestScoreSummary(task: OpsTask) {
  const wordRetest = task.wordRetest || {}
  if (isWordRetestAbsent(wordRetest)) return "미응시"
  const scores = [wordRetest.firstScore, wordRetest.secondScore, wordRetest.thirdScore]
    .map((score) => String(score || "").trim())
    .filter(Boolean)
  return scores.length > 0 ? scores.join(" / ") : "점수 미입력"
}

function getWordRetestScoreDraft(task: OpsTask): WordRetestScoreDraft {
  const wordRetest = task.wordRetest || {}
  return {
    firstScore: String(wordRetest.firstScore || ""),
    secondScore: String(wordRetest.secondScore || ""),
    thirdScore: String(wordRetest.thirdScore || ""),
  }
}

function isWordRetestScoreDraftDirty(task: OpsTask, draft: WordRetestScoreDraft) {
  const current = getWordRetestScoreDraft(task)
  return current.firstScore !== draft.firstScore ||
    current.secondScore !== draft.secondScore ||
    current.thirdScore !== draft.thirdScore
}

function getWordRetestDateSortValue(task: OpsTask) {
  const rawValue = task.wordRetest?.testAt || task.dueAt || task.startAt || ""
  const timestamp = Date.parse(rawValue)
  return Number.isFinite(timestamp) ? timestamp : Number.MAX_SAFE_INTEGER
}

function getDateFromKey(dateKey: string) {
  const [year, month, day] = dateKey.split("-").map(Number)
  if (!year || !month || !day) return null
  return new Date(year, month - 1, day)
}

function getWordRetestTestDateKey(task: OpsTask) {
  return toDateKey(task.wordRetest?.testAt || task.dueAt || task.startAt || "")
}

function getWordRetestWeekRange(todayKey: string) {
  const today = getDateFromKey(todayKey) || new Date()
  const day = today.getDay()
  const monday = new Date(today)
  monday.setDate(today.getDate() - (day === 0 ? 6 : day - 1))
  const sunday = new Date(monday)
  sunday.setDate(monday.getDate() + 6)
  return {
    start: toDateKey(monday),
    end: toDateKey(sunday),
  }
}

function getWordRetestMonthRange(todayKey: string) {
  const today = getDateFromKey(todayKey) || new Date()
  const start = new Date(today.getFullYear(), today.getMonth(), 1)
  const end = new Date(today.getFullYear(), today.getMonth() + 1, 0)
  return {
    start: toDateKey(start),
    end: toDateKey(end),
  }
}

function isDateKeyInRange(dateKey: string, startDateKey: string, endDateKey: string) {
  if (!dateKey) return false
  if (startDateKey && dateKey < startDateKey) return false
  if (endDateKey && dateKey > endDateKey) return false
  return true
}

function matchesWordRetestPeriodFilter(
  task: OpsTask,
  periodFilter: WordRetestPeriodFilter,
  todayKey: string,
  customStartDate: string,
  customEndDate: string,
) {
  if (periodFilter === "all") return true
  const dateKey = getWordRetestTestDateKey(task)
  if (!dateKey) return false

  if (periodFilter === "today") return dateKey === todayKey
  if (periodFilter === "week") {
    const range = getWordRetestWeekRange(todayKey)
    return isDateKeyInRange(dateKey, range.start, range.end)
  }
  if (periodFilter === "month") {
    const range = getWordRetestMonthRange(todayKey)
    return isDateKeyInRange(dateKey, range.start, range.end)
  }

  const startDateKey = toDateKey(customStartDate)
  const endDateKey = toDateKey(customEndDate)
  if (!startDateKey && !endDateKey) return true
  return isDateKeyInRange(dateKey, startDateKey, endDateKey)
}

function getWordRetestTableValue(task: OpsTask, columnKey: WordRetestTableColumnKey) {
  if (columnKey !== "select" && columnKey !== "action" && task.displayValues?.[columnKey] !== undefined) {
    return task.displayValues[columnKey]
  }
  const wordRetest = task.wordRetest || {}
  switch (columnKey) {
    case "status":
      return getWordRetestStatusLabel(wordRetest.retestStatus, task.status, wordRetest)
    case "testAt":
      return getWordRetestTestDateKey(task)
    case "expectedRetestAt":
      return getWordRetestExpectedAtInputValue(wordRetest.expectedRetestAt)
    case "teacher":
      return getWordRetestTeacherLabel(task)
    case "class":
      return getWordRetestClassLabel(task)
    case "student":
      return getWordRetestStudentLabel(task)
    case "textbook":
      return getWordRetestTextbookLabel(task)
    case "unit":
      return getWordRetestUnitLabel(task)
    case "note":
      return getWordRetestNote(task)
    case "total":
      return wordRetest.totalQuestionCount || ""
    case "cutoff":
      return wordRetest.cutoffQuestionCount || ""
    case "score":
      return String(getWordRetestBestScore(wordRetest) ?? "")
    case "result":
      return getWordRetestResultLabel(wordRetest)
    case "select":
    case "action":
      return ""
    default:
      return ""
  }
}

function sortWordRetestTasksByTestAt(tasks: OpsTask[]) {
  return [...tasks].sort((left, right) => {
    const dateDiff = getWordRetestDateSortValue(left) - getWordRetestDateSortValue(right)
    if (dateDiff !== 0) return dateDiff
    return String(left.createdAt || left.updatedAt).localeCompare(String(right.createdAt || right.updatedAt))
  })
}

function getWithdrawalTableGridTemplate(widths: Record<WithdrawalTableColumnKey, number>, columns = WITHDRAWAL_TABLE_COLUMNS) {
  return columns.map((column) => `minmax(${widths[column.columnKey]}px, ${column.columnKey === "className" ? "1fr" : `${widths[column.columnKey]}px`})`).join(" ")
}

function getTransferTableGridTemplate(widths: Record<TransferTableColumnKey, number>, columns = TRANSFER_TABLE_COLUMNS) {
  return columns.map((column) => `minmax(${widths[column.columnKey]}px, ${column.columnKey === "toClassName" ? "1fr" : `${widths[column.columnKey]}px`})`).join(" ")
}

function getWithdrawalOperationsChecklist(withdrawal?: OpsTask["withdrawal"]) {
  return [
    { key: "makeedu", field: "makeeduWithdrawalDone" as const, label: "메이크에듀", detail: "메이크에듀 퇴원처리", checked: Boolean(withdrawal?.makeeduWithdrawalDone) },
    { key: "fee", field: "feeProcessed" as const, label: "수업료", detail: "수업료 처리", checked: Boolean(withdrawal?.feeProcessed) },
    { key: "textbookFee", field: "textbookFeeProcessed" as const, label: "교재비", detail: "교재비 처리", checked: Boolean(withdrawal?.textbookFeeProcessed) },
  ]
}

function getWithdrawalOperationsChecklistValue(withdrawal?: OpsTask["withdrawal"]) {
  const items = getWithdrawalOperationsChecklist(withdrawal)
  const completedCount = items.filter((item) => item.checked).length
  const pendingItems = items.filter((item) => !item.checked).map((item) => item.detail)
  return pendingItems.length > 0 ? `${completedCount}/3 · ${pendingItems.join(", ")}` : "3/3 · 처리 확인 완료"
}

function getTransferOperationsChecklist(transfer?: OpsTask["transfer"]) {
  return [
    { key: "makeedu", field: "makeeduTransferDone" as const, label: "메이크에듀", detail: "메이크에듀 전반처리", checked: Boolean(transfer?.makeeduTransferDone) },
    { key: "fee", field: "feeProcessed" as const, label: "수업료", detail: "수업료 처리", checked: Boolean(transfer?.feeProcessed) },
    { key: "textbookFee", field: "textbookFeeProcessed" as const, label: "교재비", detail: "교재비 처리", checked: Boolean(transfer?.textbookFeeProcessed) },
  ]
}

function getTransferOperationsChecklistValue(transfer?: OpsTask["transfer"]) {
  const items = getTransferOperationsChecklist(transfer)
  const completedCount = items.filter((item) => item.checked).length
  const pendingItems = items.filter((item) => !item.checked).map((item) => item.detail)
  return pendingItems.length > 0 ? `${completedCount}/3 · ${pendingItems.join(", ")}` : "3/3 · 처리 확인 완료"
}

function WithdrawalOperationsChecklistChips({
  withdrawal,
  editable = false,
  editableFields,
  disabled = false,
  onChange,
}: {
  withdrawal?: OpsTask["withdrawal"]
  editable?: boolean
  editableFields?: readonly WithdrawalChecklistField[]
  disabled?: boolean
  onChange?: (field: WithdrawalChecklistField, checked: boolean) => void
}) {
  return (
    <div className="flex min-w-0 flex-wrap gap-1">
      {getWithdrawalOperationsChecklist(withdrawal).map((item) => {
        const canEditItem = editable && (!editableFields || editableFields.includes(item.field))
        const className = [
          "inline-flex h-6 max-w-full items-center gap-1 rounded-md border px-2 text-xs font-medium",
          item.checked
            ? "border-primary/20 bg-primary/10 text-primary"
            : "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200",
          canEditItem ? "transition hover:border-primary/40 hover:bg-primary/10 disabled:cursor-not-allowed disabled:opacity-70" : "",
        ].join(" ")

        if (!canEditItem || !onChange) {
          return (
            <span key={item.key} className={className} title={item.detail}>
              {item.checked ? <Check className="size-3 shrink-0" aria-hidden="true" /> : null}
              <span className="truncate">{item.label}</span>
            </span>
          )
        }

        return (
          <button
            key={item.key}
            type="button"
            aria-pressed={item.checked}
            aria-label={`${item.detail} ${item.checked ? "완료 취소" : "완료 체크"}`}
            className={className}
            title={item.detail}
            disabled={disabled}
            onClick={() => {
              if (item.field && onChange) onChange(item.field, !item.checked)
            }}
          >
            {item.checked ? <Check className="size-3 shrink-0" aria-hidden="true" /> : null}
            <span className="truncate">{item.label}</span>
          </button>
        )
      })}
    </div>
  )
}

function TransferOperationsChecklistChips({
  transfer,
  editable = false,
  disabled = false,
  onChange,
}: {
  transfer?: OpsTask["transfer"]
  editable?: boolean
  disabled?: boolean
  onChange?: (field: TransferChecklistField, checked: boolean) => void
}) {
  return (
    <div className="flex min-w-0 flex-wrap gap-1">
      {getTransferOperationsChecklist(transfer).map((item) => {
        const className = [
          "inline-flex h-6 max-w-full items-center gap-1 rounded-md border px-2 text-xs font-medium",
          item.checked
            ? "border-primary/20 bg-primary/10 text-primary"
            : "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200",
          editable ? "transition hover:border-primary/40 hover:bg-primary/10 disabled:cursor-not-allowed disabled:opacity-70" : "",
        ].join(" ")

        if (!editable || !onChange) {
          return (
            <span key={item.key} className={className} title={item.detail}>
              {item.checked ? <Check className="size-3 shrink-0" aria-hidden="true" /> : null}
              <span className="truncate">{item.label}</span>
            </span>
          )
        }

        return (
          <button
            key={item.key}
            type="button"
            aria-pressed={item.checked}
            aria-label={`${item.detail} ${item.checked ? "완료 취소" : "완료 체크"}`}
            className={className}
            title={item.detail}
            disabled={disabled}
            onClick={() => {
              if (item.field && onChange) onChange(item.field, !item.checked)
            }}
          >
            {item.checked ? <Check className="size-3 shrink-0" aria-hidden="true" /> : null}
            <span className="truncate">{item.label}</span>
          </button>
        )
      })}
    </div>
  )
}

const WORD_RETEST_COLUMNS: Array<{id: WordRetestTableColumnKey; label: string; required?: boolean; defaultVisible?: boolean}> = [
  {id: "select", label: "선택", required: true}, {id: "student", label: "학생", required: true},
  {id: "status", label: "상태"}, {id: "expectedRetestAt", label: "응시예정일시"},
  {id: "score", label: "맞은 개수", required: true}, {id: "result", label: "결과"}, {id: "action", label: "다음 행동", required: true},
  {id: "teacher", label: "담당선생님", defaultVisible: false}, {id: "class", label: "수업", defaultVisible: false},
  {id: "testAt", label: "본시험일", defaultVisible: false}, {id: "textbook", label: "교재", defaultVisible: false},
  {id: "unit", label: "시험범위", defaultVisible: false}, {id: "note", label: "메모", defaultVisible: false},
  {id: "total", label: "출제 개수", defaultVisible: false}, {id: "cutoff", label: "커트라인", defaultVisible: false},
]
function getWordRetestTableGridTemplate(widths: Record<WordRetestTableColumnKey, number>, columns = WORD_RETEST_COLUMNS) {
  return columns.map(column => `${widths[column.id]}px`).join(" ")
}

function getWordRetestRequestDefaults(type: OpsTaskType, currentUserId: string, currentUserTaskTeam: string, teacher?: OpsTeacherOption): Partial<OpsTaskInput> {
  if (type !== "word_retest") return {}
  return {
    requestedBy: currentUserId,
    requestedTeam: currentUserTaskTeam,
    assigneeId: "",
    assigneeTeam: "조교팀",
    wordRetest: {
      branch: "본관",
      retestStatus: "not_started",
      teacherId: teacher?.id || "",
      teacherName: teacher?.label || "",
    },
  }
}

function isSameLinkedRecord(first: unknown, second: unknown) {
  const firstValue = String(first || "").trim()
  const secondValue = String(second || "").trim()
  return firstValue !== "" && firstValue === secondValue
}

function hasNewRegistrationStudent(input: OpsTaskInput) {
  return hasLinkedRecord(input.studentId) || Boolean(String(input.studentName || "").trim())
}

function normalizeLookupValue(value: unknown) {
  return String(value || "").trim().toLowerCase().replace(/\s+/g, "")
}

function buildOpsTaskOptionIndexes(
  students: OpsStudentOption[] = EMPTY_STUDENT_OPTIONS,
  classes: OpsClassOption[] = EMPTY_CLASS_OPTIONS,
  textbooks: OpsTextbookOption[] = EMPTY_TEXTBOOK_OPTIONS,
  teachers: OpsTeacherOption[] = EMPTY_TEACHER_OPTIONS,
): OpsTaskOptionIndexes {
  return {
    studentsById: new Map(students.map((student) => [student.id, student])),
    classesById: new Map(classes.map((classItem) => [classItem.id, classItem])),
    textbooksById: new Map(textbooks.map((textbook) => [textbook.id, textbook])),
    teachersById: new Map(teachers.map((teacher) => [teacher.id, teacher])),
  }
}

function findStudentOption(students: OpsStudentOption[], studentId: unknown, indexes: OpsTaskOptionIndexes = EMPTY_OPS_TASK_OPTION_INDEXES) {
  const safeStudentId = String(studentId || "").trim()
  return safeStudentId ? indexes.studentsById.get(safeStudentId) || students.find((student) => student.id === safeStudentId) : undefined
}

function findClassOption(classes: OpsClassOption[], classId: unknown, indexes: OpsTaskOptionIndexes = EMPTY_OPS_TASK_OPTION_INDEXES) {
  const safeClassId = String(classId || "").trim()
  return safeClassId ? indexes.classesById.get(safeClassId) || classes.find((classItem) => classItem.id === safeClassId) : undefined
}

function findTextbookOption(textbooks: OpsTextbookOption[], textbookId: unknown, indexes: OpsTaskOptionIndexes = EMPTY_OPS_TASK_OPTION_INDEXES) {
  const safeTextbookId = String(textbookId || "").trim()
  return safeTextbookId ? indexes.textbooksById.get(safeTextbookId) || textbooks.find((textbook) => textbook.id === safeTextbookId) : undefined
}

function findTeacherOption(teachers: OpsTeacherOption[], teacherId: unknown, indexes: OpsTaskOptionIndexes = EMPTY_OPS_TASK_OPTION_INDEXES) {
  const safeTeacherId = String(teacherId || "").trim()
  return safeTeacherId ? indexes.teachersById.get(safeTeacherId) || teachers.find((teacher) => teacher.id === safeTeacherId) : undefined
}

function findLinkedOptionByReference<Option extends OpsLinkedOption>(
  options: Option[],
  idFinder: (id: unknown) => Option | undefined,
  ...references: unknown[]
) {
  for (const reference of references) {
    const safeReference = String(reference || "").trim()
    if (!safeReference) continue

    const byId = idFinder(safeReference)
    if (byId) return byId

    const lookup = normalizeLookupValue(safeReference)
    const byLabel = options.find((option) => (
      normalizeLookupValue(option.label) === lookup ||
      normalizeLookupValue(option.meta).includes(lookup)
    ))
    if (byLabel) return byLabel
  }

  return undefined
}

function findStudentOptionByReference(students: OpsStudentOption[], indexes: OpsTaskOptionIndexes, ...references: unknown[]) {
  return findLinkedOptionByReference(students, (id) => findStudentOption(students, id, indexes), ...references)
}

function findClassOptionByReference(classes: OpsClassOption[], indexes: OpsTaskOptionIndexes, ...references: unknown[]) {
  return findLinkedOptionByReference(classes, (id) => findClassOption(classes, id, indexes), ...references)
}

function hasRosterLink(student: OpsStudentOption | undefined, classItem: OpsClassOption | undefined) {
  if (!student || !classItem) return false
  return (
    student.classIds.includes(classItem.id) ||
    student.waitlistClassIds.includes(classItem.id) ||
    classItem.studentIds.includes(student.id) ||
    classItem.waitlistIds.includes(student.id)
  )
}

function getRosterCompletionBlockers(
  input: OpsTaskInput,
  students: OpsStudentOption[],
  classes: OpsClassOption[],
  indexes: OpsTaskOptionIndexes = EMPTY_OPS_TASK_OPTION_INDEXES,
) {
  const blockers: string[] = []

  // Transfer completion reconciles prior roster edits in the atomic RPC.

  if (input.type === "word_retest" && input.status === "done" && hasLinkedRecord(input.studentId || input.studentName || input.wordRetest?.studentName) && hasLinkedRecord(input.classId || input.className || input.wordRetest?.className)) {
    const student = findStudentOptionByReference(students, indexes, input.studentId, input.studentName, input.wordRetest?.studentName)
    const classItem = findClassOptionByReference(classes, indexes, input.classId, input.className, input.wordRetest?.className)
    if (student && classItem && !hasRosterLink(student, classItem)) blockers.push("수업 명단")
  }

  return blockers
}

function getOperationCompletionBlockers(
  input: OpsTaskInput,
  students: OpsStudentOption[] = EMPTY_STUDENT_OPTIONS,
  classes: OpsClassOption[] = EMPTY_CLASS_OPTIONS,
  textbooks: OpsTextbookOption[] = EMPTY_TEXTBOOK_OPTIONS,
  teachers: OpsTeacherOption[] = EMPTY_TEACHER_OPTIONS,
  indexes: OpsTaskOptionIndexes = EMPTY_OPS_TASK_OPTION_INDEXES,
) {
  const blockers: string[] = []

  if (input.type === "registration" && isRegistrationPipelineComplete(input)) {
    if (!String(input.registration?.classStartDate || "").trim()) blockers.push("수업시작일")
    if (!String(input.registration?.classStartSession || "").trim()) blockers.push("수업시작일")
    if (!hasNewRegistrationStudent(input)) blockers.push("학생")
    if (hasLinkedRecord(input.studentId) && !findStudentOption(students, input.studentId, indexes)) blockers.push("학생")
    if (!hasLinkedRecord(input.classId)) blockers.push("수업")
    if (hasLinkedRecord(input.classId) && !findClassOption(classes, input.classId, indexes)) blockers.push("수업")
    if (hasLinkedRecord(input.textbookId) && !findTextbookOption(textbooks, input.textbookId, indexes)) blockers.push("교재")
  }

  if (input.type === "withdrawal" && input.status === "done") {
    if (!String(input.withdrawal?.withdrawalDate || "").trim()) blockers.push("퇴원일")
    if (!hasLinkedRecord(input.studentId)) blockers.push("학생")
    if (hasLinkedRecord(input.studentId) && !findStudentOption(students, input.studentId, indexes)) blockers.push("학생")
    if (!hasLinkedRecord(input.classId)) blockers.push("수업")
    if (hasLinkedRecord(input.classId) && !findClassOption(classes, input.classId, indexes)) blockers.push("수업")
    getMissingWithdrawalCheckLabels(input.withdrawal).forEach((label) => blockers.push(label))
  }

  if (input.type === "transfer" && input.status === "done") {
    const transfer = input.transfer || {}
    const student = findStudentOption(students, input.studentId, indexes)
    const fromClass = findClassOption(classes, transfer.fromClassId, indexes)
    const toClass = findClassOption(classes, transfer.toClassId || input.classId, indexes)

    if (!String(transfer.fromClassEndDate || "").trim()) blockers.push("전 수업 종료일")
    if (!String(transfer.toClassStartDate || "").trim()) blockers.push("후 수업 시작일")
    if (!hasLinkedRecord(input.studentId)) blockers.push("학생")
    if (hasLinkedRecord(input.studentId) && !student) blockers.push("학생")
    if (!hasLinkedRecord(transfer.fromClassId)) blockers.push("전 수업")
    if (hasLinkedRecord(transfer.fromClassId) && !fromClass) blockers.push("전 수업")
    if (!hasLinkedRecord(transfer.toClassId || input.classId)) blockers.push("후 수업")
    if (hasLinkedRecord(transfer.toClassId || input.classId) && !toClass) blockers.push("후 수업")
    if ((fromClass && toClass && fromClass.id === toClass.id) || isSameLinkedRecord(transfer.fromClassId, transfer.toClassId || input.classId)) blockers.push("다른 수업")
    getMissingTransferCheckLabels(input.transfer).forEach((label) => blockers.push(label))
  }

  if (input.type === "word_retest" && input.status === "done") {
    const wordRetest = input.wordRetest || {}
    const textbookName = String(wordRetest.textbookName || input.textbookTitle || "").trim()
    const hasTextbook = hasLinkedRecord(input.textbookId)
      ? Boolean(findTextbookOption(textbooks, input.textbookId, indexes))
      : Boolean(textbookName)
    if (!hasLinkedRecord(input.studentId)) blockers.push("학생")
    if (hasLinkedRecord(input.studentId) && !findStudentOption(students, input.studentId, indexes)) blockers.push("학생")
    if (!hasLinkedRecord(input.classId)) blockers.push("수업")
    if (hasLinkedRecord(input.classId) && !findClassOption(classes, input.classId, indexes)) blockers.push("수업")
    if (!hasLinkedRecord(wordRetest.teacherId)) blockers.push("선생님")
    if (hasLinkedRecord(wordRetest.teacherId) && !findTeacherOption(teachers, wordRetest.teacherId, indexes)) blockers.push("선생님")
    if (!String(wordRetest.branch || "").trim()) blockers.push("지점")
    if (!hasTextbook) blockers.push("교재")
    if (!String(wordRetest.testAt || "").trim()) blockers.push("본시험일")
    if (!String(wordRetest.unit || "").trim()) blockers.push("시험범위")
    if (shouldRequireWordRetestScore(wordRetest)) blockers.push("점수")
  }

  const rosterBlockers = getRosterCompletionBlockers(input, students, classes, indexes)
  return prioritizeCompletionBlockers([...blockers, ...rosterBlockers])
}

function getWordRetestRequiredInputBlockers(
  input: OpsTaskInput,
  textbooks: OpsTextbookOption[] = EMPTY_TEXTBOOK_OPTIONS,
  indexes: OpsTaskOptionIndexes = EMPTY_OPS_TASK_OPTION_INDEXES,
) {
  if (input.type !== "word_retest") return []

  const blockers: string[] = []
  const wordRetest = input.wordRetest || {}
  const textbookName = String(wordRetest.textbookName || input.textbookTitle || "").trim()
  const hasTextbook = hasLinkedRecord(input.textbookId)
    ? Boolean(findTextbookOption(textbooks, input.textbookId, indexes))
    : Boolean(textbookName)

  if (!hasTextbook) blockers.push("교재")
  if (!String(wordRetest.unit || "").trim()) blockers.push("시험범위")
  if (!String(wordRetest.testAt || "").trim()) blockers.push("본시험일")
  if (!String(wordRetest.cutoffQuestionCount || "").trim()) blockers.push("커트라인")
  if (!String(wordRetest.totalQuestionCount || "").trim()) blockers.push("출제 개수")

  return blockers
}

function buildOperationCompletionBlockerMap(
  tasks: OpsTask[],
  students: OpsStudentOption[] = EMPTY_STUDENT_OPTIONS,
  classes: OpsClassOption[] = EMPTY_CLASS_OPTIONS,
  textbooks: OpsTextbookOption[] = EMPTY_TEXTBOOK_OPTIONS,
  teachers: OpsTeacherOption[] = EMPTY_TEACHER_OPTIONS,
  indexes: OpsTaskOptionIndexes = EMPTY_OPS_TASK_OPTION_INDEXES,
): OperationCompletionBlockerMap {
  const blockersByTaskId: OperationCompletionBlockerMap = new Map()

  for (const task of tasks) {
    if (task.type === "general") continue
    blockersByTaskId.set(
      task.id,
      getOperationCompletionBlockers(inputFromTaskForCompletionCheck(task), students, classes, textbooks, teachers, indexes),
    )
  }

  return blockersByTaskId
}

const BLOCKER_ACTION_LABELS: Record<string, string> = {
  "학생": "학생 연결",
  "학생명": "학생명 입력",
  "학부모 전화": "학부모 전화 입력",
  "과목": "과목 선택",
  "수업": "수업 연결",
  "교재": "교재 연결",
  "전 수업": "전 수업 연결",
  "후 수업": "후 수업 연결",
  "다른 수업": "다른 수업 선택",
  "수업 명단": "수업 명단 확인",
  "전 수업 명단": "전 수업 명단 확인",
  "선생님": "선생님 연결",
  "레벨테스트 예약일시": "레벨테스트 일정 입력",
  "레벨테스트 장소": "레벨테스트 장소 선택",
  "레벨테스트 완료일시": "레벨테스트 완료 입력",
  "레벨테스트 결과": "레벨테스트 결과 입력",
  "상담 예약일시": "상담 일정 입력",
  "방문상담실": "방문상담실 선택",
  "상담 완료일시": "상담 완료 입력",
  "상담 책임자": "상담 책임자 입력",
  "수업시작일": "수업시작일 지정",
  "퇴원일": "퇴원일 지정",
  "전 수업 종료일": "전 수업 종료일 지정",
  "후 수업 시작일": "후 수업 시작일 지정",
  "입학신청서 발송": "입학신청서 발송",
  "메이크에듀 등록(수업, 교재)": "메이크에듀 등록(수업, 교재)",
  "청구서 발송": "청구서 발송",
  "수납 완료 확인": "수납 완료 확인",
  "메이크에듀 퇴원처리": "메이크에듀 퇴원처리",
  "메이크에듀 전반처리": "메이크에듀 전반처리",
  "수업료 처리": "수업료 처리",
  "교재비 처리": "교재비 처리",
  "본시험일": "본시험일 지정",
  "시험범위": "시험범위 입력",
  "커트라인": "커트라인 입력",
  "출제 개수": "출제 개수 입력",
  "점수": "점수 입력",
}

const COMPLETION_BLOCKER_PRIORITY = [
  ...Object.keys(BLOCKER_ACTION_LABELS),
]

function prioritizeCompletionBlockers(blockers: string[]) {
  const uniqueBlockers = [...new Set(blockers)]
  return uniqueBlockers.sort((first, second) => getCompletionBlockerPriority(first) - getCompletionBlockerPriority(second))
}

function getCompletionBlockerPriority(blocker: string) {
  const priority = COMPLETION_BLOCKER_PRIORITY.indexOf(blocker)
  return priority === -1 ? COMPLETION_BLOCKER_PRIORITY.length : priority
}

const CHECK_COMPLETION_BLOCKERS = new Set([
  "수업 명단",
  "전 수업 명단",
  "입학신청서 발송",
  "메이크에듀 등록(수업, 교재)",
  "청구서 발송",
  "수납 완료 확인",
  "메이크에듀 퇴원처리",
  "메이크에듀 전반처리",
  "수업료 처리",
  "교재비 처리",
])

const INPUT_COMPLETION_BLOCKERS = new Set([
  "학생명",
  "학부모 전화",
  "레벨테스트 예약일시",
  "레벨테스트 완료일시",
  "레벨테스트 결과",
  "상담 예약일시",
  "상담 완료일시",
  "상담 책임자",
  "수업시작일",
  "퇴원일",
  "전 수업 종료일",
  "후 수업 시작일",
  "본시험일",
  "시험범위",
  "커트라인",
  "출제 개수",
  "점수",
])

const CHOICE_COMPLETION_BLOCKERS = new Set(["다른 수업", "과목", "레벨테스트 장소", "방문상담실"])

function getCompletionBlockerNeedLabel(blocker: string) {
  if (INPUT_COMPLETION_BLOCKERS.has(blocker)) return "입력 필요"
  if (CHOICE_COMPLETION_BLOCKERS.has(blocker)) return "선택 필요"
  return CHECK_COMPLETION_BLOCKERS.has(blocker) ? "확인 필요" : "연결 필요"
}

function getCompletionBlockerActionLabel(blockers: string[]) {
  const firstBlocker = blockers[0] || ""
  const firstLabel = BLOCKER_ACTION_LABELS[firstBlocker] || `${firstBlocker} 확인`
  if (blockers.length <= 1) return firstLabel
  return `${firstLabel} 외 ${blockers.length - 1}개`
}

function getCompletionBlockerFormStep(type: OpsTaskType, blockers: string[]): FormDetailStepKey | null {
  if (type === "registration") {
    const blockerSections = blockers.map((blocker) => getRegistrationBlockerSection(blocker))
    if (blockerSections.includes("inquiry")) return "registration_contact"
    if (blockerSections.includes("level_test") || blockerSections.includes("consultation")) return "registration_test"
    if (blockerSections.includes("placement")) return "registration_start"
    if (blockerSections.includes("admission")) return "registration_checks"
  }

  if (type === "withdrawal") {
    if (blockers.some((blocker) => ["학생", "수업", "수업 명단", "퇴원일"].includes(blocker))) return "withdrawal_basic"
    if (blockers.some((blocker) => ["메이크에듀 퇴원처리", "수업료 처리", "교재비 처리"].includes(blocker))) return "withdrawal_checks"
  }

  if (type === "transfer") {
    if (blockers.some((blocker) => ["과목", "학생"].includes(blocker))) return "transfer_basic"
    if (blockers.some((blocker) => ["전 선생님", "전 수업", "후 선생님", "후 수업", "다른 수업", "전 수업 명단", "전 수업 종료일", "후 수업 시작일"].includes(blocker))) return "transfer_schedule"
    if (blockers.some((blocker) => ["메이크에듀 전반처리", "수업료 처리", "교재비 처리"].includes(blocker))) return "transfer_checks"
  }

  if (type === "word_retest") {
    if (blockers.some((blocker) => ["학생", "수업", "선생님", "본시험일", "수업 명단"].includes(blocker))) return "word_retest_basic"
    if (blockers.some((blocker) => ["교재", "시험범위", "커트라인", "출제 개수"].includes(blocker))) return "word_retest_scope"
    if (blockers.some((blocker) => ["점수"].includes(blocker))) return "word_retest_scores"
  }

  return null
}

function dateLabel(value: string) {
  const date = toDateKey(value)
  if (!date) return "-"

  const time = timeLabel(value)
  return time ? `${date} ${time}` : date
}

function getDueAtDisplayLabel(type: OpsTaskType) {
  return type === "general" ? "마감일" : "다음 처리일"
}

function getQuickAddDuePreviewLabel(value: string, todayKey: string, tomorrowKey: string) {
  const date = toDateKey(value)
  if (!date) return ""

  const dateText = date === todayKey ? "오늘" : date === tomorrowKey ? "내일" : date
  const time = timeLabel(value)
  return time ? `${dateText} ${time}` : dateText
}

function addTaskScheduleItem(items: TaskScheduleItem[], label: string, value?: string) {
  const date = toDateKey(value)
  if (!date || !value) return
  items.push({ label, value, date })
}

function getTaskScheduleItems(task: OpsTask) {
  const items: TaskScheduleItem[] = []

  if (task.type === "general") {
    addTaskScheduleItem(items, "시작", task.startAt)
    addTaskScheduleItem(items, "마감", task.dueAt)
  } else {
    addTaskScheduleItem(items, getDueAtDisplayLabel(task.type), task.dueAt)
  }

  if (task.type === "registration") {
    addTaskScheduleItem(items, "문의", task.registration?.inquiryAt)
    addTaskScheduleItem(items, "상담", task.registration?.consultationAt)
    addTaskScheduleItem(items, "레벨테스트", task.registration?.levelTestAt)
    addTaskScheduleItem(items, "수업 시작", task.registration?.classStartDate)
  }

  if (task.type === "withdrawal") {
    addTaskScheduleItem(items, "퇴원", task.withdrawal?.withdrawalDate)
  }

  if (task.type === "transfer") {
    addTaskScheduleItem(items, "전 수업 종료", task.transfer?.fromClassEndDate)
    addTaskScheduleItem(items, "새 수업 시작", task.transfer?.toClassStartDate)
  }

  if (task.type === "word_retest") {
    addTaskScheduleItem(items, "본시험", task.wordRetest?.testAt)
  }

  return items.sort((left, right) => (
    left.date.localeCompare(right.date) ||
    left.label.localeCompare(right.label, "ko")
  ))
}

function hasTaskSchedule(task: OpsTask) {
  return getTaskScheduleItems(task).length > 0
}

function getPrimaryTaskScheduleItem(task: OpsTask, todayKey: string) {
  const items = getTaskScheduleItems(task)
  if (items.length === 0) return null

  const todayItem = items.find((item) => item.date === todayKey)
  if (todayItem) return todayItem

  const futureItem = items.find((item) => item.date > todayKey)
  if (futureItem) return futureItem

  return [...items].reverse()[0] || null
}

function getOpsTaskEventTypeLabel(eventType: string) {
  switch (eventType) {
    case "auto_synced":
      return "자동 반영"
    case "auto_checked":
      return "자동 확인"
    case "manual_checked":
      return "수동 확인"
    case "manual_unchecked":
      return "확인 해제"
    case "status_changed":
      return "진행상태 변경"
    case "created":
      return "생성"
    case "updated":
      return "수정"
    case "revision_requested":
      return "수정 요청"
    default:
      return eventType || "이력"
  }
}

function getOpsTaskEventLabel(event: OpsTaskEvent) {
  const parts = [getOpsTaskEventTypeLabel(event.eventType), event.fieldName].filter(Boolean)
  const changedTo = event.afterValue ? `: ${event.afterValue}` : ""
  return `${parts.join(" · ")}${changedTo}`
}

function getAutoSyncedEvents(task: OpsTask) {
  return task.events.filter((event) => event.eventType === "auto_synced")
}

function getTaskOrganizationFixes(task: OpsTask) {
  if (isClosedOpsTask(task)) return []

  return [
    !task.assigneeId ? "담당 지정" : "",
    !hasTaskSchedule(task) ? "예정 지정" : "",
  ].filter(Boolean)
}

function timeLabel(value: string) {
  const raw = String(value || "").trim()
  if (!raw || !raw.includes("T")) return ""

  const localTimeMatch = raw.match(/^\d{4}-\d{2}-\d{2}T(\d{2}):(\d{2})(?!.*(?:Z|[+-]\d{2}:?\d{2}$))/)
  const localTime = localTimeMatch ? `${localTimeMatch[1]}:${localTimeMatch[2]}` : ""
  if (localTime) return localTime === "09:00" ? "" : localTime

  const parsed = new Date(raw)
  if (Number.isNaN(parsed.getTime())) return ""

  const parsedTime = `${String(parsed.getHours()).padStart(2, "0")}:${String(parsed.getMinutes()).padStart(2, "0")}`
  return parsedTime === "09:00" ? "" : parsedTime
}

function quickDateTimeInputValue(dayOffset: number) {
  const date = new Date()
  date.setDate(date.getDate() + dayOffset)
  date.setHours(9, 0, 0, 0)
  return quickDateTimeFromDate(date)
}

function quickDateTimeFromDate(date: Date) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")

  return `${year}-${month}-${day}T09:00`
}

function dateOnlyLabel(value?: string) {
  return dateInputValue(value) || "-"
}

function quickDateTimeForNextWeekday(targetDay: number, forceNextWeek = false) {
  const date = new Date()
  const currentDay = date.getDay()
  let offset = (targetDay - currentDay + 7) % 7
  if (offset === 0 || forceNextWeek) offset += 7
  date.setDate(date.getDate() + offset)
  date.setHours(9, 0, 0, 0)
  return quickDateTimeFromDate(date)
}

function quickDateTimeForWeekdayInCalendarWeek(targetDay: number, weekOffset: number) {
  const date = new Date()
  const currentDay = date.getDay()
  const mondayOffset = currentDay === 0 ? -6 : 1 - currentDay
  const targetOffset = targetDay === 0 ? 6 : targetDay - 1
  date.setDate(date.getDate() + mondayOffset + (weekOffset * 7) + targetOffset)
  date.setHours(9, 0, 0, 0)
  return quickDateTimeFromDate(date)
}

function quickDateTimeForThisWeekday(targetDay: number) {
  return quickDateTimeForWeekdayInCalendarWeek(targetDay, 0)
}

function quickDateTimeForNextCalendarWeekday(targetDay: number) {
  return quickDateTimeForWeekdayInCalendarWeek(targetDay, 1)
}

function quickDateTimeForNextWeekStart() {
  return quickDateTimeForNextCalendarWeekday(1)
}

function quickDateTimeForMonthDay(month: number, day: number) {
  const now = new Date()
  const date = new Date(now.getFullYear(), month - 1, day)
  if (date.getMonth() !== month - 1 || date.getDate() !== day) return ""
  if (toDateKey(date) < toDateKey(now)) date.setFullYear(date.getFullYear() + 1)
  date.setHours(9, 0, 0, 0)
  return quickDateTimeFromDate(date)
}

type QuickAddMeridiem = "am" | "pm"
type QuickAddWeekdayModifier = "" | "this" | "next"

function applyQuickAddMeridiem(hour: number, meridiem?: QuickAddMeridiem) {
  if (meridiem === "pm" && hour < 12) return hour + 12
  if (meridiem === "am" && hour === 12) return 0
  return hour
}

function normalizeQuickAddTimeToken(token: string, meridiem?: QuickAddMeridiem) {
  const normalized = token.trim().toLowerCase().replace(/까지$/, "")
  let hourText = ""
  let minuteText = "00"
  let matchedMeridiem = meridiem

  const compactMeridiemTime = normalized.match(/^(\d{1,2})(?::([0-5]\d))?(am|pm)$/)
  if (compactMeridiemTime) {
    hourText = compactMeridiemTime[1]
    minuteText = compactMeridiemTime[2] || "00"
    matchedMeridiem = compactMeridiemTime[3] as QuickAddMeridiem
  }

  const exactTime = normalized.match(/^([01]?\d|2[0-3]):([0-5]\d)$/)
  if (!hourText && exactTime) {
    hourText = exactTime[1]
    minuteText = exactTime[2]
  }

  const koreanMeridiemTime = normalized.match(/^(오전|오후)(\d{1,2})(?::([0-5]\d))?$/)
  if (!hourText && koreanMeridiemTime) {
    matchedMeridiem = koreanMeridiemTime[1] === "오전" ? "am" : "pm"
    hourText = koreanMeridiemTime[2]
    minuteText = koreanMeridiemTime[3] || "00"
  }

  const koreanHourTime = normalized.match(/^(\d{1,2})시(?:(\d{1,2})분?)?$/)
  if (!hourText && koreanHourTime) {
    hourText = koreanHourTime[1]
    minuteText = koreanHourTime[2] || "00"
  }

  const meridiemSeparatedTime = matchedMeridiem ? normalized.match(/^(\d{1,2})(?::([0-5]\d))?$/) : null
  if (!hourText && meridiemSeparatedTime) {
    hourText = meridiemSeparatedTime[1]
    minuteText = meridiemSeparatedTime[2] || "00"
  }

  if (!hourText) return ""

  const hour = applyQuickAddMeridiem(Number(hourText), matchedMeridiem)
  const minute = Number(minuteText)
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return ""
  }

  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`
}

function withTime(dueAt: string, token: string) {
  const time = normalizeQuickAddTimeToken(token)
  if (!time) return dueAt
  const datePart = toDateKey(dueAt) || toDateKey(new Date())
  return `${datePart}T${time}`
}

function getCompactQuickAddTimeToken(meridiem: string | undefined, timeText: string | undefined) {
  const time = String(timeText || "").trim()
  if (!time) return ""
  if (meridiem === "오전" || meridiem === "오후") return `${meridiem}${time}`
  if (meridiem === "am" || meridiem === "pm") return `${time}${meridiem}`
  return time
}

function parseCompactQuickAddDateToken(
  token: string,
  {
    dueTodayValue,
    dueTomorrowValue,
  }: {
    dueTodayValue: string
    dueTomorrowValue: string
  },
) {
  const normalized = token.trim().toLowerCase()
  const relative = normalized.match(/^(오늘|내일|모레)(오전|오후|am|pm)?(\d{1,2}(?::[0-5]\d)?(?:시(?:\d{1,2}분?)?)?)?$/)
  if (relative) {
    const date = relative[1] === "오늘"
      ? dueTodayValue
      : relative[1] === "내일"
        ? dueTomorrowValue
        : quickDateTimeInputValue(2)
    const time = normalizeQuickAddTimeToken(getCompactQuickAddTimeToken(relative[2], relative[3]))
    return { date, time }
  }

  const monthDay = normalized.match(/^(\d{1,2})(?:\/|\.|월)(\d{1,2})(?:일)?(?:(오전|오후|am|pm)?(\d{1,2}(?::[0-5]\d)?(?:시(?:\d{1,2}분?)?)?))?$/)
  if (monthDay) {
    const date = quickDateTimeForMonthDay(Number(monthDay[1]), Number(monthDay[2]))
    if (!date) return null
    const time = normalizeQuickAddTimeToken(getCompactQuickAddTimeToken(monthDay[3], monthDay[4]))
    return { date, time }
  }

  return null
}

function dateInputValue(value?: string) {
  return toDateKey(value) || ""
}

function compareDateToToday(value?: string) {
  const date = toDateKey(value)
  if (!date) return "none"
  const today = toDateKey(new Date())
  if (date < today) return "overdue"
  if (date === today) return "today"
  return "upcoming"
}

function DueDateLabel({ value, status }: { value: string; status: OpsTaskStatus }) {
  const date = dateLabel(value)

  if (date === "-") {
    return <span className="text-muted-foreground">미정</span>
  }

  if (isClosedOpsTask({ status })) {
    return <span className="text-muted-foreground">{date}</span>
  }

  const dateState = compareDateToToday(value)

  if (dateState === "overdue") {
    return (
      <span className="inline-flex w-fit rounded-md bg-destructive/10 px-2 py-1 text-xs font-medium text-destructive">
        지연 · {date}
      </span>
    )
  }

  if (dateState === "today") {
    return (
      <span className="inline-flex w-fit rounded-md bg-primary/10 px-2 py-1 text-xs font-medium text-primary">
        오늘 · {date}
      </span>
    )
  }

  return <span>{date}</span>
}

function TaskScheduleLabel({ task, todayKey }: { task: OpsTask; todayKey: string }) {
  const schedule = getPrimaryTaskScheduleItem(task, todayKey)

  if (!schedule) {
    return <span className="text-muted-foreground">미정</span>
  }

  if (task.type === "general" && schedule.label === "마감") {
    return <DueDateLabel value={schedule.value} status={task.status} />
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
        {schedule.label}
      </span>
      <DueDateLabel value={schedule.value} status={task.status} />
    </span>
  )
}

function TodoDateSummary({ task }: { task: OpsTask }) {
  const startLabel = dateLabel(task.startAt)

  return (
    <span className="inline-grid min-w-0 gap-1 text-xs leading-5 md:text-sm">
      <span className="min-w-0 truncate">
        <span className="mr-1 text-muted-foreground">시작</span>
        <span>{startLabel === "-" ? "미정" : startLabel}</span>
      </span>
      <span className="min-w-0">
        <span className="mr-1 text-muted-foreground">마감</span>
        <DueDateLabel value={task.dueAt} status={task.status} />
      </span>
    </span>
  )
}

function isOpenTask(task: OpsTask) {
  return task.status !== "done" && task.status !== "canceled"
}

function getWithdrawalViewTasks(tasks: OpsTask[], view: WithdrawalViewKey) {
  if (view === "applicant") {
    return tasks.filter((task) => task.status === "requested")
  }
  if (view === "operations") {
    return tasks.filter((task) => ["confirmed", "in_progress", "on_hold", "review_requested"].includes(task.status))
  }
  return tasks.filter((task) => isClosedOpsTask(task))
}

function isRegistrationViewKey(value: string): value is RegistrationWorkspaceViewKey {
  return REGISTRATION_VIEW_TABS.some((tab) => tab.key === value)
}

function normalizeRegistrationViewKey(value: string): RegistrationWorkspaceViewKey | null {
  if (isRegistrationViewKey(value)) return value
  if (value === "consulting") return "consultation_requested"
  if (value === "waiting") return "waiting"
  if (value === "closed" || value === "completed") return "completed"
  return null
}

function isLegacyRegistrationTrackId(trackId: string) {
  return trackId.startsWith("legacy:")
}

function matchesSearch(task: OpsTask, query: string) {
  const normalized = query.trim().toLowerCase()
  if (!normalized) return true
  return [
    task.title,
    task.studentName,
    task.className,
    task.textbookTitle,
    task.subject,
    task.campus,
    task.assigneeLabel,
    task.assigneeTeam,
    task.secondaryAssigneeLabel,
    task.requestedByLabel,
    task.requestedTeam,
    task.memo,
    task.registration?.pipelineStatus,
    task.registration?.parentPhone,
    task.registration?.studentPhone,
    task.registration?.counselor,
    task.withdrawal?.customerReason,
    task.withdrawal?.teacherOpinion,
    task.transfer?.transferReason,
    task.wordRetest?.teacherName,
    task.wordRetest?.unit,
    task.wordRetest?.requestNote,
  ].some((value) => String(value || "").toLowerCase().includes(normalized))
}

function sortCompletedTodoTasks(tasks: OpsTask[]) {
  return [...tasks].sort((left, right) => (
    String(right.completedAt || right.updatedAt || right.createdAt)
      .localeCompare(String(left.completedAt || left.updatedAt || left.createdAt))
  ))
}

type TodoFilterOption = {
  value: string
  label: string
  count: number | null
}

type TodoFilterOptions = {
  requestedBy: TodoFilterOption[]
  requestedTeam: TodoFilterOption[]
  assignee: TodoFilterOption[]
  assigneeTeam: TodoFilterOption[]
}

type WordRetestFilterOptions = {
  teacher: TodoFilterOption[]
  class: TodoFilterOption[]
}

function selectFilterValue(value: unknown) {
  const textValue = String(value || "").trim()
  return textValue || TODO_TEAM_FILTER_UNASSIGNED
}

function selectFilterLabel(value: string) {
  return value === TODO_TEAM_FILTER_UNASSIGNED ? "미지정" : value
}

function addTodoFilterOptionCount(options: Map<string, TodoFilterOption>, value: unknown, label?: string) {
  const optionValue = selectFilterValue(value)
  const optionLabel = String(label || "").trim() || selectFilterLabel(optionValue)
  const current = options.get(optionValue)
  options.set(optionValue, {
    value: optionValue,
    label: current?.label || optionLabel,
    count: (current?.count || 0) + 1,
  })
}

function sortedTodoFilterOptions(options: Map<string, TodoFilterOption>) {
  return Array.from(options.values()).sort((left, right) => (
    left.value === TODO_TEAM_FILTER_UNASSIGNED ? 1 :
      right.value === TODO_TEAM_FILTER_UNASSIGNED ? -1 :
        left.label.localeCompare(right.label, "ko")
  ))
}

function buildTodoFilterOptions(tasks: OpsTask[]): TodoFilterOptions {
  const requestedBy = new Map<string, TodoFilterOption>()
  const requestedTeam = new Map<string, TodoFilterOption>()
  const assignee = new Map<string, TodoFilterOption>()
  const assigneeTeam = new Map<string, TodoFilterOption>()

  tasks.forEach((task) => {
    addTodoFilterOptionCount(requestedBy, task.requestedBy || task.requestedByLabel, task.requestedByLabel || task.requestedBy)
    addTodoFilterOptionCount(requestedTeam, task.requestedTeam)
    addTodoFilterOptionCount(assignee, task.assigneeId || task.assigneeLabel, task.assigneeLabel || task.assigneeId)
    addTodoFilterOptionCount(assigneeTeam, task.assigneeTeam)
  })

  return {
    requestedBy: sortedTodoFilterOptions(requestedBy),
    requestedTeam: sortedTodoFilterOptions(requestedTeam),
    assignee: sortedTodoFilterOptions(assignee),
    assigneeTeam: sortedTodoFilterOptions(assigneeTeam),
  }
}

function addWordRetestFilterOptionCount(options: Map<string, TodoFilterOption>, value: unknown, label?: string) {
  const optionValue = selectFilterValue(value)
  const optionLabel = String(label || "").trim() || selectFilterLabel(optionValue)
  const current = options.get(optionValue)
  options.set(optionValue, {
    value: optionValue,
    label: current?.label || optionLabel,
    count: (current?.count || 0) + 1,
  })
}

function getWordRetestTeacherFilterValue(task: OpsTask) {
  return task.wordRetest?.teacherId || task.wordRetest?.teacherName || getWordRetestTeacherLabel(task)
}

function getWordRetestClassFilterValue(task: OpsTask) {
  return task.classId || task.wordRetest?.className || task.className
}

function buildWordRetestFilterOptions(tasks: OpsTask[]): WordRetestFilterOptions {
  const teacher = new Map<string, TodoFilterOption>()
  const classOptions = new Map<string, TodoFilterOption>()

  tasks.forEach((task) => {
    addWordRetestFilterOptionCount(teacher, getWordRetestTeacherFilterValue(task), getWordRetestTeacherLabel(task))
    addWordRetestFilterOptionCount(classOptions, getWordRetestClassFilterValue(task), getWordRetestClassLabel(task))
  })

  return {
    teacher: sortedTodoFilterOptions(teacher),
    class: sortedTodoFilterOptions(classOptions),
  }
}

function matchesWordRetestFilter(value: unknown, filter: WordRetestSelectFilterKey) {
  return matchesSelectFilter([value], filter)
}

function matchesSelectFilter(values: unknown[], filter: TodoSelectFilterKey) {
  if (filter === "all") return true
  const normalizedValues = values.map((value) => String(value || "").trim()).filter(Boolean)
  if (filter === TODO_TEAM_FILTER_UNASSIGNED) return normalizedValues.length === 0
  return normalizedValues.some((value) => selectFilterValue(value) === filter)
}

function matchesTodoTeamFilters(
  task: OpsTask,
  filters: {
    requestedByFilter: TodoSelectFilterKey
    requestedTeamFilter: TodoSelectFilterKey
    assigneeFilter: TodoSelectFilterKey
    assigneeTeamFilter: TodoSelectFilterKey
  },
) {
  if (!matchesSelectFilter([task.requestedBy, task.requestedByLabel], filters.requestedByFilter)) return false
  if (!matchesSelectFilter([task.requestedTeam], filters.requestedTeamFilter)) return false
  if (!matchesSelectFilter([task.assigneeId, task.assigneeLabel, task.secondaryAssigneeId, task.secondaryAssigneeLabel], filters.assigneeFilter)) return false
  if (!matchesSelectFilter([task.assigneeTeam], filters.assigneeTeamFilter)) return false
  return true
}

function getTodoActionLabel(task: OpsTask) {
  if (task.status === "done") return "완료됨"
  if (task.status === "canceled") return "취소됨"
  return getNextTaskStatusAction(task)?.label || "확인"
}

function normalizeQuickAddLookup(value: string) {
  return value.trim().replace(/\s+/g, "").toLowerCase()
}

function normalizeQuickAddMemoToken(value: string) {
  if ((value.startsWith("@") || value.startsWith("#")) && value.length > 1) return value.slice(1)
  return value
}

function normalizeQuickAddToken(value: string) {
  return value.trim().toLowerCase().replace(/^[.,。]+/, "").replace(/[.,。]+$/, "")
}

function cleanQuickAddToken(value: string) {
  return value.trim().replace(/^[.,。]+/, "").replace(/[.,。]+$/, "")
}

function getQuickAddMemoDirective(token: string) {
  const match = token.match(/^(메모|memo|note)[:：](.*)$/i)
  if (!match) return null
  return { value: match[2].trim() }
}

function getQuickAddAssigneeDirective(token: string) {
  const match = token.match(/^(담당|담당자|assignee|assign)[:：](.*)$/i)
  if (!match) return null
  return { value: match[2].trim() }
}

function getQuickAddDueDirective(token: string) {
  const match = token.match(/^(마감|마감일|예정|예정일|기한|일정|due)[:：](.*)$/i)
  if (!match) return null
  return { value: match[2].trim() }
}

function resolveQuickAddAssigneeId(
  value: string,
  profiles: OpsProfileOption[],
  currentUserId: string,
  currentUserLabel: string,
) {
  const assigneeName = value.trim()
  if (!assigneeName) return ""
  if ((assigneeName === "나" || assigneeName === "나에게" || assigneeName.toLowerCase() === "me") && currentUserId) {
    return currentUserId
  }
  const assigneeQuery = normalizeQuickAddLookup(assigneeName)
  if (currentUserId && normalizeQuickAddLookup(currentUserLabel).includes(assigneeQuery)) {
    return currentUserId
  }
  return profiles.find((profile) => (
    normalizeQuickAddLookup(profile.label).includes(assigneeQuery) ||
    normalizeQuickAddLookup(profile.email).includes(assigneeQuery) ||
    normalizeQuickAddLookup(profile.loginId).includes(assigneeQuery)
  ))?.id || ""
}

function isOperationConfirmationTask(
  task: OpsTask,
  indexes: OpsTaskOptionIndexes = EMPTY_OPS_TASK_OPTION_INDEXES,
  students: OpsStudentOption[] = EMPTY_STUDENT_OPTIONS,
  classes: OpsClassOption[] = EMPTY_CLASS_OPTIONS,
  textbooks: OpsTextbookOption[] = EMPTY_TEXTBOOK_OPTIONS,
  teachers: OpsTeacherOption[] = EMPTY_TEACHER_OPTIONS,
) {
  if (task.status === "requested") return true

  const nextRegistrationAction = getNextRegistrationPipelineAction(task)
  if (nextRegistrationAction) {
    return nextRegistrationAction.pipelineStatus.startsWith("7.") && getOperationCompletionBlockers({
      ...inputFromTaskForCompletionCheck(task),
      registration: {
        ...(task.registration || {}),
        pipelineStatus: nextRegistrationAction.pipelineStatus,
      },
    }, students, classes, textbooks, teachers, indexes).length > 0
  }

  const nextAction = getNextTaskStatusAction(task)
  return nextAction?.status === "done" && getOperationCompletionBlockers(inputFromTaskForCompletionCheck(task), students, classes, textbooks, teachers, indexes).length > 0
}

function buildOperationConfirmationMap(
  tasks: OpsTask[],
  indexes: OpsTaskOptionIndexes = EMPTY_OPS_TASK_OPTION_INDEXES,
  students: OpsStudentOption[] = EMPTY_STUDENT_OPTIONS,
  classes: OpsClassOption[] = EMPTY_CLASS_OPTIONS,
  textbooks: OpsTextbookOption[] = EMPTY_TEXTBOOK_OPTIONS,
  teachers: OpsTeacherOption[] = EMPTY_TEACHER_OPTIONS,
): OperationConfirmationMap {
  const confirmationByTaskId: OperationConfirmationMap = new Map()

  for (const task of tasks) {
    if (task.type === "general") continue
    confirmationByTaskId.set(
      task.id,
      isOperationConfirmationTask(task, indexes, students, classes, textbooks, teachers),
    )
  }

  return confirmationByTaskId
}

type TaskListboxOption = {
  value: string
  label: string
}

const WORD_RETEST_BRANCH_OPTIONS: readonly TaskListboxOption[] = [
  { value: "본관", label: "본관" },
  { value: "별관", label: "별관" },
]

const WITHDRAWAL_UNDISTRIBUTED_TEXTBOOK_HELP = [
  "관리팀으로부터 수령한 교재 중 위 학생에게 아직 배부되지 않은 교재가 있다면 입력하고, 퇴원신청서를 제출하는 즉시 해당 교재를 관리팀에게 반납해 주세요.",
  "",
  "교재비는 담당선생님들의 교재 수령 전에 학생들에게 미리 청구됩니다.",
  "[ 교재비 청구 ⇒ 담당선생님이 관리팀으로부터 교재 수령 ⇒ 담당선생님이 학생에게 교재 배부 ]",
  "",
  "배부되지 않은 교재에 대한 교재비 청구취소나 환불 처리는 교재 반납 이후에 진행됩니다.",
  "[ 교재비 청구 ⇒ 담당선생님이 관리팀으로부터 교재 수령 ⇒ 담당선생님이 관리팀에게 교재 반납 ⇒ 교재비 청구취소나 환불 ]",
].join("\n")

const TRANSFER_FROM_UNDISTRIBUTED_TEXTBOOK_HELP = [
  "관리팀으로부터 수령한 교재 중 위 학생에게 아직 배부되지 않은 교재가 있다면 입력하고, 전반신청서를 제출하는 즉시 해당 교재를 관리팀에게 반납해 주세요.",
  "",
  "교재비는 담당선생님들의 교재 수령 전에 학생들에게 미리 청구됩니다.",
  "[ 교재비 청구 ⇒ 담당선생님이 관리팀으로부터 교재 수령 ⇒ 담당선생님이 학생에게 교재 배부 ]",
  "",
  "배부되지 않은 교재에 대한 교재비 청구취소나 환불 처리는 교재 반납 이후에 진행됩니다.",
  "[ 교재비 청구 ⇒ 담당선생님이 관리팀으로부터 교재 수령 ⇒ 담당선생님이 관리팀에게 교재 반납 ⇒ 교재비 청구취소나 환불 ]",
].join("\n")

const TRANSFER_TO_UNDISTRIBUTED_TEXTBOOK_HELP = [
  "청구 예정 교재 중(전반 후 수업의 현재 진행 교재) 위 학생에게 배부하지 않을 교재가 있다면 입력해 주세요.",
  "[ 미배부 교재 내용 입력 및 제출 ⇒ 해당 교재는 교재비 청구하지 않음 ]",
].join("\n")

const WITHDRAWAL_DATE_HELP = "당월 출석부를 보고 학생이 마지막으로 수업 받은 날짜를 선택해 주세요. 퇴원요청이 있는 날로부터 거슬러 올라가서 최종 출석한 날이 퇴원일입니다. 퇴원일 이후의 결석에는 수강료가 청구되지 않습니다.\n\n수업 일정에서 마지막으로 출석한 날짜를 선택하면 퇴원회차와 수업진행률이 자동 계산됩니다."

function RequiredFieldLabel({ label }: { label: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-0.5">
      <span>{label}</span>
      <span aria-hidden="true" className="text-destructive">*</span>
      <span className="sr-only">필수 입력</span>
    </span>
  )
}

function TaskListboxField({
  label,
  value,
  options,
  onChange,
  emptyClassName = "text-muted-foreground",
  placeholder,
  attention = false,
  required = false,
  disabled = false,
}: {
  label: ReactNode
  value: string
  options: readonly TaskListboxOption[]
  onChange: (value: string) => void
  emptyClassName?: string
  placeholder?: string
  attention?: boolean
  required?: boolean
  disabled?: boolean
}) {
  const fieldId = useId()
  const listId = useId()
  const requiredDescriptionId = useId()
  const [listboxOpen, setListboxOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const listboxRef = useRef<HTMLDivElement>(null)
  const selectedOption = options.find((option) => option.value === value)
  const selectedOptionIndex = options.findIndex((option) => option.value === value)
  const selectedLabel = selectedOption?.label || placeholder || options[0]?.label || "선택"

  function handleListboxSelect(nextValue: string) {
    onChange(nextValue)
    setListboxOpen(false)
    window.requestAnimationFrame(() => triggerRef.current?.focus())
  }

  function focusListboxOption(index: number) {
    const optionElements = listboxRef.current?.querySelectorAll<HTMLButtonElement>('[role="option"]')
    if (!optionElements?.length) return
    const normalizedIndex = (index + optionElements.length) % optionElements.length
    optionElements[normalizedIndex]?.focus()
  }

  function openListboxAndFocus(index: number) {
    setListboxOpen(true)
    window.requestAnimationFrame(() => focusListboxOption(index))
  }

  function handleListboxTriggerKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return
    event.preventDefault()
    if (event.key === "ArrowUp" || event.key === "End") {
      openListboxAndFocus(options.length - 1)
      return
    }
    openListboxAndFocus(selectedOptionIndex >= 0 && event.key === "ArrowDown" ? selectedOptionIndex : 0)
  }

  function handleListboxOptionKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key === "Escape") {
      event.preventDefault()
      setListboxOpen(false)
      window.requestAnimationFrame(() => triggerRef.current?.focus())
      return
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return
    event.preventDefault()
    if (event.key === "Home") focusListboxOption(0)
    else if (event.key === "End") focusListboxOption(options.length - 1)
    else focusListboxOption(index + (event.key === "ArrowDown" ? 1 : -1))
  }

  return (
    <div
      className="relative grid min-w-0 gap-1.5 text-sm font-medium"
      onBlur={(event) => {
        const nextTarget = event.relatedTarget
        if (nextTarget instanceof Node && event.currentTarget.contains(nextTarget)) return
        setListboxOpen(false)
      }}
    >
      <span id={fieldId}>{label}</span>
      {required ? <span id={requiredDescriptionId} className="sr-only">필수 입력</span> : null}
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-labelledby={fieldId}
        aria-describedby={required ? requiredDescriptionId : undefined}
        aria-required={required || undefined}
        aria-haspopup="listbox"
        aria-expanded={listboxOpen}
        aria-controls={listId}
        disabled={disabled}
        onClick={() => {
          if (disabled) return
          if (listboxOpen) {
            setListboxOpen(false)
            return
          }
          openListboxAndFocus(selectedOptionIndex >= 0 ? selectedOptionIndex : 0)
        }}
        onKeyDown={handleListboxTriggerKeyDown}
        className={[
          "flex h-9 w-full min-w-0 items-center justify-between gap-2 rounded-md border bg-background px-3 text-left text-sm shadow-xs outline-none transition focus-visible:ring-2 focus-visible:ring-ring/40",
          attention ? "border-primary/60 bg-primary/5 ring-2 ring-primary/15 hover:border-primary/70" : "",
          listboxOpen ? "border-ring ring-2 ring-ring/40" : "hover:border-foreground/30",
          disabled ? "cursor-not-allowed bg-muted/30 text-muted-foreground opacity-75 hover:border-border" : "",
        ].join(" ")}
      >
        <span className={value ? "truncate text-foreground" : `truncate ${emptyClassName}`}>{selectedLabel}</span>
        <ChevronDown className={["size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none", listboxOpen ? "rotate-180" : ""].join(" ")} />
      </button>
      {listboxOpen && (
        <div
          ref={listboxRef}
          id={listId}
          role="listbox"
          aria-labelledby={fieldId}
          className="absolute left-0 right-0 top-full z-30 mt-1 max-h-56 overflow-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-lg"
          style={TOUCH_SCROLL_AREA_STYLE}
          onTouchMove={stopTouchScrollPropagation}
        >
          {options.map((option, index) => {
            const selected = option.value === value
            return (
              <button
                key={option.value || "__empty_listbox_value__"}
                type="button"
                role="option"
                aria-selected={selected}
                tabIndex={selected || (!selectedOption && index === 0) ? 0 : -1}
                onClick={() => handleListboxSelect(option.value)}
                onKeyDown={(event) => handleListboxOptionKeyDown(event, index)}
                className={[
                  "flex w-full items-center justify-between gap-2 rounded px-2.5 py-2 text-left text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/40",
                  selected ? "bg-primary/10 text-primary" : "hover:bg-muted",
                ].join(" ")}
              >
                <span className="truncate">{option.label}</span>
                {selected && <Check className="size-4 shrink-0" />}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

function PrioritySelectField({
  value,
  onChange,
}: {
  value: OpsTaskPriority
  onChange: (value: OpsTaskPriority) => void
}) {
  return (
    <TaskListboxField
      label="우선순위"
      value={value}
      options={TODO_FORM_PRIORITY_OPTIONS.map((priority) => ({ value: priority.value, label: priority.label }))}
      onChange={(nextValue) => onChange(nextValue as OpsTaskPriority)}
      emptyClassName="text-foreground"
    />
  )
}

function TeamSelectField({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: string
  options: readonly string[]
  onChange: (value: string) => void
}) {
  return (
    <TaskListboxField
      label={label}
      value={value}
      options={[{ value: "", label: "미지정" }, ...options.map((team) => ({ value: team, label: team }))]}
      onChange={onChange}
    />
  )
}

type LinkedSelectOption = {
  id: string
  label: string
  meta?: string
  searchText?: string
}

function optionSearchText(option: LinkedSelectOption) {
  return `${option.label} ${option.meta || ""} ${option.searchText || ""}`.toLowerCase()
}

function optionExactSearchParts(option: LinkedSelectOption) {
  return [option.label, option.meta || "", ...(option.searchText || "").split(/\s+/)]
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean)
}

function SelectedValuePill({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex max-w-[9rem] shrink-0 items-center rounded-full border bg-muted/45 px-2 py-0.5 text-[11px] font-medium leading-4 text-muted-foreground">
      <span className="truncate">{children}</span>
    </span>
  )
}

function LinkedSelectedValue({ label, pills = [] }: { label: string; pills?: Array<string | undefined> }) {
  const visiblePills = pills.map((pill) => String(pill || "").trim()).filter(Boolean)
  return (
    <span className="flex min-w-0 items-center gap-1.5 overflow-hidden">
      <span className="min-w-0 truncate">{label}</span>
      {visiblePills.map((pill) => (
        <SelectedValuePill key={pill}>{pill}</SelectedValuePill>
      ))}
    </span>
  )
}

function LinkedSelect({
  label,
  value,
  options,
  onChange,
  disabled = false,
  disabledPlaceholder,
  placeholder = "선택",
  attention = false,
  required = false,
  manualLabel,
  onManualSelect,
  renderSelected,
  renderOption,
  listHeader,
  allowDeselect = false,
  onDeselect,
}: {
  label: string
  value: string
  options: LinkedSelectOption[]
  onChange: (value: string) => void
  disabled?: boolean
  disabledPlaceholder?: string
  placeholder?: string
  attention?: boolean
  required?: boolean
  manualLabel?: string
  onManualSelect?: () => void
  renderSelected?: (option: LinkedSelectOption) => ReactNode
  renderOption?: (option: LinkedSelectOption) => ReactNode
  listHeader?: ReactNode
  allowDeselect?: boolean
  onDeselect?: () => void
}) {
  const fieldId = useId()
  const requiredDescriptionId = useId()
  const queryId = useId()
  const listId = useId()
  const [linkedQuery, setLinkedQuery] = useState("")
  const [isLinkedSearchOpen, setIsLinkedSearchOpen] = useState(false)
  const shouldShowLinkedSearch = !disabled && options.length > LINKED_SELECT_SEARCH_THRESHOLD
  const normalizedLinkedQuery = linkedQuery.trim().toLowerCase()
  const selectedOption = options.find((option) => option.id === value)
  const matchedOptions = useMemo(() => {
    if (!shouldShowLinkedSearch || !normalizedLinkedQuery) return []
    return options.filter((option) => optionSearchText(option).includes(normalizedLinkedQuery))
  }, [normalizedLinkedQuery, options, shouldShowLinkedSearch])
  const quickSelectOption = useMemo(() => {
    if (!shouldShowLinkedSearch || !normalizedLinkedQuery) return undefined
    const exactOption = matchedOptions.find((option) => optionExactSearchParts(option).includes(normalizedLinkedQuery))
    return exactOption || (matchedOptions.length === 1 ? matchedOptions[0] : undefined)
  }, [matchedOptions, normalizedLinkedQuery, shouldShowLinkedSearch])
  const searchOptions = useMemo(() => {
    const nextOptions = normalizedLinkedQuery ? matchedOptions : options
    const limitedOptions = nextOptions.slice(0, LINKED_SELECT_QUERY_OPTION_LIMIT)
    if (!selectedOption || limitedOptions.some((option) => option.id === selectedOption.id)) return limitedOptions
    return [selectedOption, ...limitedOptions]
  }, [matchedOptions, normalizedLinkedQuery, options, selectedOption])
  const selectedLabel = selectedOption
    ? selectedOption.meta ? `${selectedOption.label} · ${selectedOption.meta}` : selectedOption.label
    : `${label} 검색 후 선택`
  const emptySelectedLabel = disabled && disabledPlaceholder ? disabledPlaceholder : placeholder
  const emptySearchResultLabel = "검색 결과 없음"
  const isLinkedSelectOpen = !disabled && isLinkedSearchOpen

  function openLinkedSearch() {
    if (disabled) return
    setIsLinkedSearchOpen(true)
  }

  function toggleLinkedSearch() {
    if (disabled) return
    setIsLinkedSearchOpen((open) => !open)
  }

  function handleLinkedChange(nextValue: string) {
    if (nextValue === LINKED_SELECT_MANUAL_VALUE) {
      onManualSelect?.()
      onChange("")
      setLinkedQuery("")
      setIsLinkedSearchOpen(false)
      return
    }
    onChange(nextValue)
    setLinkedQuery("")
    setIsLinkedSearchOpen(false)
  }

  function handleLinkedQueryKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      event.preventDefault()
      setLinkedQuery("")
      setIsLinkedSearchOpen(false)
      return
    }
    if (event.key !== "Enter" || !quickSelectOption) return
    event.preventDefault()
    handleLinkedChange(quickSelectOption.id)
  }

  function handleLinkedListWheel(event: WheelEvent<HTMLDivElement>) {
    const target = event.currentTarget
    if (target.scrollHeight <= target.clientHeight) return
    const previousScrollTop = target.scrollTop
    target.scrollTop += event.deltaY
    if (target.scrollTop === previousScrollTop) return
    event.preventDefault()
    event.stopPropagation()
  }

  const linkedSelectControl = shouldShowLinkedSearch && isLinkedSearchOpen ? (
    <span className="relative block min-w-0">
      <Input
        id={queryId}
        type="search"
        value={linkedQuery}
        placeholder={`${label} 검색`}
        aria-labelledby={fieldId}
        aria-describedby={required ? requiredDescriptionId : undefined}
        aria-required={required || undefined}
        aria-controls={listId}
        autoComplete="off"
        autoFocus
        className="h-9 min-w-0 pr-9"
        onFocus={openLinkedSearch}
        onClick={openLinkedSearch}
        onChange={(event) => setLinkedQuery(event.target.value)}
        onKeyDown={handleLinkedQueryKeyDown}
      />
      <Search className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
    </span>
  ) : (
    <button
      type="button"
      aria-labelledby={fieldId}
      aria-describedby={required ? requiredDescriptionId : undefined}
      aria-haspopup="listbox"
      aria-expanded={isLinkedSelectOpen}
      aria-controls={listId}
      disabled={disabled}
      onClick={shouldShowLinkedSearch ? openLinkedSearch : toggleLinkedSearch}
      className={[
        "flex min-h-9 w-full min-w-0 items-center justify-between gap-2 rounded-md border bg-background px-3 py-1.5 text-left text-sm shadow-xs outline-none transition hover:border-foreground/30 focus:border-ring focus:ring-ring/40 focus:ring-2",
        attention && !disabled ? "border-primary/60 bg-primary/5 ring-2 ring-primary/15 hover:border-primary/70" : "",
        isLinkedSelectOpen ? "border-ring ring-2 ring-ring/40" : "",
        disabled ? "cursor-not-allowed bg-muted/30 text-muted-foreground opacity-75 hover:border-border" : "",
      ].join(" ")}
    >
      {selectedOption ? (
        <span className="min-w-0 flex-1 overflow-hidden text-foreground">
          {renderSelected ? renderSelected(selectedOption) : <span className="block truncate">{selectedLabel}</span>}
        </span>
      ) : (
        <span className="min-w-0 flex-1 truncate text-muted-foreground">{emptySelectedLabel}</span>
      )}
      {shouldShowLinkedSearch ? (
        <Search className="size-4 shrink-0 text-muted-foreground" />
      ) : (
        <ChevronDown className={["size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none", isLinkedSelectOpen ? "rotate-180" : ""].join(" ")} />
      )}
    </button>
  )

  return (
    <Popover open={isLinkedSelectOpen} onOpenChange={(open) => setIsLinkedSearchOpen(disabled ? false : open)}>
      <div className="relative grid min-w-0 gap-1.5 text-sm font-medium">
        <label id={fieldId} className="inline-flex items-center gap-0.5">
          <span>{label}</span>
          {required ? <span aria-hidden="true" className="text-destructive">*</span> : null}
        </label>
        {required ? <span id={requiredDescriptionId} className="sr-only">필수 입력</span> : null}
        <PopoverAnchor asChild>{linkedSelectControl}</PopoverAnchor>
      </div>
      {isLinkedSelectOpen && (
        <PopoverContent
          id={listId}
          role="listbox"
          aria-labelledby={fieldId}
          align="start"
          side="bottom"
          sideOffset={4}
          collisionPadding={12}
          disablePortal
          onOpenAutoFocus={(event) => event.preventDefault()}
          className="z-[120] w-[var(--radix-popper-anchor-width)] min-w-72 max-w-[calc(100vw-1rem)] overflow-hidden p-0"
        >
          {listHeader && (
            <div className="grid gap-2 border-b bg-background p-2">
              {listHeader}
            </div>
          )}
          <div
            className="max-h-72 overflow-y-auto overscroll-contain p-1"
            style={TOUCH_SCROLL_AREA_STYLE}
            onWheel={handleLinkedListWheel}
            onTouchMove={stopTouchScrollPropagation}
          >
            {allowDeselect && (
              <button
                type="button"
                role="option"
                aria-selected={!value}
                onClick={() => {
                  onDeselect?.()
                  if (!onDeselect) onChange("")
                  setLinkedQuery("")
                  setIsLinkedSearchOpen(false)
                }}
                className="flex w-full items-center rounded px-2.5 py-2 text-left text-sm hover:bg-muted"
              >
                선택 안 함 · 이미 보유
              </button>
            )}
            {onManualSelect && (
              <button
                type="button"
                role="option"
                aria-selected={false}
                onClick={() => handleLinkedChange(LINKED_SELECT_MANUAL_VALUE)}
                className="flex w-full items-center rounded px-2.5 py-2 text-left text-sm hover:bg-muted"
              >
                {manualLabel || "직접 입력"}
              </button>
            )}
            {searchOptions.map((option) => {
              const selected = option.id === value
              return (
                <button
                  key={option.id}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => handleLinkedChange(option.id)}
                  className={[
                    "flex w-full items-center justify-between gap-2 rounded px-2.5 py-2 text-left text-sm outline-none transition-colors",
                    selected ? "bg-primary/10 text-primary" : "hover:bg-muted",
                  ].join(" ")}
                >
                  <span className="min-w-0 overflow-hidden">
                    {renderOption ? renderOption(option) : <span className="block truncate">{option.meta ? `${option.label} · ${option.meta}` : option.label}</span>}
                  </span>
                  {selected && <Check className="size-4 shrink-0" />}
                </button>
              )
            })}
            {searchOptions.length === 0 && (
              <div className="px-2.5 py-3 text-sm text-muted-foreground" role="status">
                {emptySearchResultLabel}
              </div>
            )}
          </div>
        </PopoverContent>
      )}
    </Popover>
  )
}

function LinkedMultiSelect({
  label,
  values,
  options,
  onChange,
  onManualSelect,
  manualLabel,
  renderSelected,
  renderOption,
}: {
  label: string
  values: string[]
  options: LinkedSelectOption[]
  onChange: (values: string[]) => void
  onManualSelect?: () => void
  manualLabel?: string
  renderSelected?: (option: LinkedSelectOption) => ReactNode
  renderOption?: (option: LinkedSelectOption) => ReactNode
}) {
  const fieldId = useId()
  const queryId = useId()
  const listId = useId()
  const [query, setQuery] = useState("")
  const [open, setOpen] = useState(false)
  const valueSet = useMemo(() => new Set(values), [values])
  const selectedOptions = values.map((value) => options.find((option) => option.id === value)).filter((option): option is LinkedSelectOption => Boolean(option))
  const normalizedQuery = query.trim().toLowerCase()
  const searchOptions = useMemo(() => {
    const nextOptions = normalizedQuery ? options.filter((option) => optionSearchText(option).includes(normalizedQuery)) : options
    return nextOptions.slice(0, LINKED_SELECT_QUERY_OPTION_LIMIT)
  }, [normalizedQuery, options])
  const selectedLabel = selectedOptions.length === 0
    ? "선택"
    : selectedOptions.length === 1
      ? selectedOptions[0]?.label || "1명 선택"
      : selectedOptions.map((option) => option.label).join(", ")

  function toggleValue(value: string) {
    const nextValues = valueSet.has(value)
      ? values.filter((currentValue) => currentValue !== value)
      : [...values, value]
    onChange(nextValues)
  }

  function handleManualSelect() {
    onManualSelect?.()
    onChange([])
    setQuery("")
    setOpen(false)
  }

  function handleWheel(event: WheelEvent<HTMLDivElement>) {
    const target = event.currentTarget
    if (target.scrollHeight <= target.clientHeight) return
    const previousScrollTop = target.scrollTop
    target.scrollTop += event.deltaY
    if (target.scrollTop === previousScrollTop) return
    event.preventDefault()
    event.stopPropagation()
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <div className="relative grid min-w-0 gap-1.5 text-sm font-medium">
        <label id={fieldId}>{label}</label>
        <PopoverAnchor asChild>
          <button
            type="button"
            aria-labelledby={fieldId}
            aria-haspopup="listbox"
            aria-expanded={open}
            aria-controls={listId}
            onClick={() => setOpen((current) => !current)}
            className={[
              "flex min-h-9 w-full min-w-0 items-center justify-between gap-2 rounded-md border bg-background px-3 py-1.5 text-left text-sm shadow-xs outline-none transition hover:border-foreground/30 focus:border-ring focus:ring-2 focus:ring-ring/40",
              open ? "border-ring ring-2 ring-ring/40" : "",
            ].join(" ")}
          >
            <span className={selectedOptions.length > 0 ? "min-w-0 flex-1 overflow-hidden text-foreground" : "min-w-0 flex-1 truncate text-muted-foreground"}>
              {selectedOptions.length === 1 && renderSelected ? renderSelected(selectedOptions[0]!) : <span className="block truncate">{selectedLabel}</span>}
            </span>
            <Search className="size-4 shrink-0 text-muted-foreground" />
          </button>
        </PopoverAnchor>
      </div>
      {open && (
        <PopoverContent
          id={listId}
          role="listbox"
          aria-labelledby={fieldId}
          align="start"
          side="bottom"
          sideOffset={4}
          collisionPadding={12}
          disablePortal
          onOpenAutoFocus={(event) => event.preventDefault()}
          className="z-[120] w-[var(--radix-popper-anchor-width)] min-w-72 max-w-[calc(100vw-1rem)] overflow-hidden p-0"
        >
          <div className="border-b bg-background p-2">
            <span className="relative block min-w-0">
              <Input
                id={queryId}
                type="search"
                value={query}
                placeholder={`${label} 검색`}
                aria-labelledby={fieldId}
                aria-controls={listId}
                autoComplete="off"
                autoFocus
                className="h-9 min-w-0 pr-9"
                onChange={(event) => setQuery(event.target.value)}
              />
              <Search className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            </span>
          </div>
          <div
            className="max-h-72 overflow-y-auto overscroll-contain p-1"
            style={TOUCH_SCROLL_AREA_STYLE}
            onWheel={handleWheel}
            onTouchMove={stopTouchScrollPropagation}
          >
            {onManualSelect && (
              <button
                type="button"
                role="option"
                aria-selected={false}
                onClick={handleManualSelect}
                className="flex w-full items-center rounded px-2.5 py-2 text-left text-sm hover:bg-muted"
              >
                {manualLabel || "직접 입력"}
              </button>
            )}
            {searchOptions.map((option) => {
              const selected = valueSet.has(option.id)
              return (
                <button
                  key={option.id}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => toggleValue(option.id)}
                  className={[
                    "flex w-full items-center justify-between gap-2 rounded px-2.5 py-2 text-left text-sm outline-none transition-colors",
                    selected ? "bg-primary/10 text-primary" : "hover:bg-muted",
                  ].join(" ")}
                >
                  <span className="min-w-0 overflow-hidden">
                    {renderOption ? renderOption(option) : <span className="block truncate">{option.meta ? `${option.label} · ${option.meta}` : option.label}</span>}
                  </span>
                  {selected && <Check className="size-4 shrink-0" />}
                </button>
              )
            })}
            {searchOptions.length === 0 && (
              <div className="px-2.5 py-3 text-sm text-muted-foreground" role="status">
                검색 결과 없음
              </div>
            )}
          </div>
        </PopoverContent>
      )}
    </Popover>
  )
}

function ProfileSelect({
  label = "담당자",
  value,
  profiles,
  onChange,
}: {
  label?: string
  value: string
  profiles: OpsProfileOption[]
  onChange: (value: string) => void
}) {
  const options = useMemo<LinkedSelectOption[]>(() => (
    profiles.map((profile) => ({
      id: profile.id,
      label: profile.label,
      searchText: [profile.email, profile.loginId, profile.role].filter(Boolean).join(" "),
    }))
  ), [profiles])

  return (
    <LinkedSelect
      label={label}
      value={value}
      options={options}
      onChange={onChange}
    />
  )
}

function TextField({
  label,
  value,
  onChange,
  type = "text",
  placeholder,
  inputMode,
  autoFocus,
  required = false,
  error,
}: {
  label: ReactNode
  value: string
  onChange: (value: string) => void
  type?: string
  placeholder?: string
  inputMode?: "none" | "text" | "tel" | "url" | "email" | "numeric" | "decimal" | "search"
  autoFocus?: boolean
  required?: boolean
  error?: string
}) {
  const fieldId = useId()
  const errorId = useId()
  const handleInputChange = (value: string) => onChange(value)

  return (
    <label htmlFor={fieldId} className="grid min-w-0 gap-1.5 text-sm font-medium">
      <span>{label}</span>
      <Input
        id={fieldId}
        type={type}
        value={value}
        className="min-w-0"
        placeholder={placeholder}
        inputMode={inputMode}
        autoFocus={autoFocus}
        aria-required={required || undefined}
        aria-invalid={Boolean(error) || undefined}
        aria-describedby={error ? errorId : undefined}
        onChange={(event) => handleInputChange(event.target.value)}
      />
      {error && (
        <span id={errorId} className="text-xs font-normal text-destructive" aria-live="polite">
          {error}
        </span>
      )}
    </label>
  )
}

function TextareaField({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
}) {
  const fieldId = useId()
  const handleInputChange = (value: string) => onChange(value)

  return (
    <label htmlFor={fieldId} className="grid min-w-0 gap-1.5 text-sm font-medium">
      <span>{label}</span>
      <Textarea
        id={fieldId}
        value={value}
        className="min-h-20 min-w-0 resize-y"
        placeholder={placeholder}
        onChange={(event) => handleInputChange(event.target.value)}
        onInput={(event) => handleInputChange(event.currentTarget.value)}
      />
    </label>
  )
}

function FieldHelpLabel({ label, help }: { label: string; help: ReactNode }) {
  const [helpOpen, setHelpOpen] = useState(false)

  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <span>{label}</span>
      <Popover open={helpOpen} onOpenChange={setHelpOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={`${label} 도움말`}
            aria-expanded={helpOpen}
            className="inline-flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40"
            onClick={(event) => {
              event.stopPropagation()
            }}
          >
            <CircleHelp className="size-3.5" />
          </button>
        </PopoverTrigger>
        <PopoverContent
          role="dialog"
          aria-label={`${label} 도움말`}
          side="top"
          align="start"
          className="z-[160] w-[min(34rem,calc(100vw-2rem))] whitespace-pre-line p-3 text-left text-xs leading-relaxed"
        >
          {help}
        </PopoverContent>
      </Popover>
    </span>
  )
}

function UndistributedTextbookListField({
  label,
  help,
  value,
  onChange,
}: {
  label: string
  help: ReactNode
  value: string
  onChange: (value: string) => void
}) {
  const labelId = useId()
  const rawItems = useMemo(() => value.split("\n").filter((item) => item.trim()), [value])
  const [extraRowCount, setExtraRowCount] = useState(0)
  const visibleRowCount = Math.max(1, rawItems.length) + extraRowCount
  const items = Array.from({ length: visibleRowCount }, (_, index) => rawItems[index] || "")

  function emitItems(nextItems: string[]) {
    onChange(nextItems.map((item) => item.trim()).filter(Boolean).join("\n"))
  }

  function updateItem(index: number, nextValue: string) {
    const nextItems = [...items]
    nextItems[index] = nextValue
    if (index >= rawItems.length && nextValue.trim()) {
      setExtraRowCount((count) => Math.max(0, count - 1))
    }
    emitItems(nextItems)
  }

  function addItem() {
    setExtraRowCount((count) => count + 1)
  }

  function removeItem(index: number) {
    const nextItems = items.filter((_, itemIndex) => itemIndex !== index)
    if (index >= rawItems.length) {
      setExtraRowCount((count) => Math.max(0, count - 1))
    }
    emitItems(nextItems)
  }

  return (
    <div className="grid min-w-0 gap-1.5 text-sm font-medium">
      <div className="flex min-w-0 items-center justify-between gap-2">
        <span id={labelId}>
          <FieldHelpLabel label={label} help={help} />
        </span>
        <button
          type="button"
          aria-label={`${label} 항목 추가`}
          onClick={addItem}
          className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border px-2 text-xs font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
        >
          <Plus className="size-3.5" />
          <span>교재 추가</span>
        </button>
      </div>
      <div className="grid gap-2">
        {items.map((item, index) => (
          <div key={index} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
            <Input
              type="text"
              aria-labelledby={labelId}
              aria-label={`${label} ${index + 1}`}
              value={item}
              className="min-w-0"
              placeholder={`${index + 1}번 교재`}
              onChange={(event) => updateItem(index, event.target.value)}
              onInput={(event) => updateItem(index, event.currentTarget.value)}
            />
            <button
              type="button"
              aria-label={`${index + 1}번 미배부 교재 삭제`}
              disabled={visibleRowCount <= 1}
              onClick={() => removeItem(index)}
              className="inline-flex size-9 shrink-0 items-center justify-center rounded-md border text-muted-foreground transition hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <X className="size-4" />
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}

function WordRetestAttemptScoreField({
  label,
  value,
  totalQuestionCount,
  cutoffQuestionCount,
  onChange,
}: {
  label: string
  value: string
  totalQuestionCount?: string
  cutoffQuestionCount?: string
  onChange: (value: string) => void
}) {
  const fieldId = useId()
  const feedback = getWordRetestAttemptScoreFeedback(value, totalQuestionCount, cutoffQuestionCount)
  const handleInputChange = (nextValue: string) => onChange(nextValue)

  return (
    <label htmlFor={fieldId} className="grid min-w-0 gap-1.5 text-sm font-medium">
      <span>{label}</span>
      <span className="grid min-h-9 min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
        <Input
          id={fieldId}
          type="text"
          value={value}
          className="min-w-0"
          inputMode="numeric"
          onChange={(event) => handleInputChange(event.target.value)}
          onInput={(event) => handleInputChange(event.currentTarget.value)}
        />
        <span className="flex h-9 min-w-[8.5rem] items-center justify-start gap-1">
          {feedback.map((item) => {
            const toneClass = item.tone === "pass"
              ? "border-primary/25 bg-primary/10 text-primary"
              : item.tone === "retry"
                ? "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200"
                : "border-muted-foreground/20 bg-muted/40 text-muted-foreground"

            return (
              <span key={item.label} className={["inline-flex h-5 items-center rounded-full border px-2 text-xs font-semibold", toneClass].join(" ")}>
                {item.label}
              </span>
            )
          })}
        </span>
      </span>
    </label>
  )
}

const CALENDAR_WEEKDAY_LABELS = ["일", "월", "화", "수", "목", "금", "토"]

function getCalendarMonthDate(value: string) {
  const dateKey = toDateKey(value) || toDateKey(new Date())
  const [year, month] = dateKey.split("-").map(Number)
  return new Date(year, month - 1, 1)
}

function addCalendarMonths(value: Date, amount: number) {
  return new Date(value.getFullYear(), value.getMonth() + amount, 1)
}

function getCalendarMonthLabel(value: Date) {
  return `${value.getFullYear()}년 ${value.getMonth() + 1}월`
}

function buildCalendarDateCells(calendarMonth: Date) {
  const todayKey = toDateKey(new Date())
  const monthStart = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth(), 1)
  const gridStart = new Date(monthStart)
  gridStart.setDate(monthStart.getDate() - monthStart.getDay())

  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(gridStart)
    date.setDate(gridStart.getDate() + index)
    const dateKey = toDateKey(date)
    return {
      dateKey,
      dayLabel: String(date.getDate()),
      isCurrentMonth: date.getMonth() === calendarMonth.getMonth(),
      isToday: dateKey === todayKey,
    }
  })
}

function stringValue(value: unknown) {
  return String(value || "").trim()
}

function getSchedulePlanSessions(classItem?: OpsClassOption) {
  const plan = classItem?.schedulePlan || null
  if (!plan) return []
  if (Array.isArray(plan.sessions)) return plan.sessions
  if (Array.isArray(plan.session_list)) return plan.session_list
  return []
}

function getWordRetestClassScheduleItems(classItem?: OpsClassOption): WordRetestClassScheduleItem[] {
  return getSelectableRegistrationScheduleSessions(classItem?.schedulePlan, { normalized: false }).map((session) => ({
    dateKey: session.dateKey,
    label: session.sessionLabel,
    state: session.state,
  }))
}

const WITHDRAWAL_WEEKDAY_ENTRIES: Array<[string, number]> = [
  ["일", 0],
  ["월", 1],
  ["화", 2],
  ["수", 3],
  ["목", 4],
  ["금", 5],
  ["토", 6],
]

function getWithdrawalScheduleWeekdayIndexes(schedule: string) {
  const normalized = schedule.replace(/\s+/g, "")
  return WITHDRAWAL_WEEKDAY_ENTRIES
    .filter(([label]) => normalized.includes(label))
    .map(([, weekday]) => weekday)
}

function getWithdrawalScheduleStateLabel(scheduleState: string) {
  const state = stringValue(scheduleState)
  if (state === "makeup") return "보강"
  if (["exception", "canceled", "cancelled"].includes(state)) return "휴강"
  if (state === "skipped") return "제외"
  if (state === "tbd") return "미정"
  return "정상"
}

function isWithdrawalScheduleSelectable(item?: { state?: string }) {
  return isCountedWithdrawalScheduleState(item?.state)
}

function getWithdrawalNumberValue(value: unknown) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

function getWithdrawalTimeMinutes(value: unknown) {
  const match = stringValue(value).match(/^(\d{1,2})(?::(\d{2}))?$/)
  if (!match) return 0
  const hour = Number(match[1])
  const minute = Number(match[2] || 0)
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return 0
  return hour * 60 + minute
}

function getWithdrawalDateWeekday(dateKey: string) {
  const [year, month, day] = dateKey.split("-").map(Number)
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return null
  return new Date(year, month - 1, day).getDay()
}

function formatWithdrawalLessonHours(value: number) {
  const rounded = Math.round(Math.max(0, value) * 10) / 10
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)
}

function getWithdrawalCalendarCellDateLabel(dateKey: string) {
  const [, month, day] = dateKey.split("-").map(Number)
  return Number.isFinite(month) && Number.isFinite(day) ? `${month}/${day}` : dateKey
}

function getWithdrawalCalendarSessionLabel(dateKey: string, label: string) {
  const [, month] = dateKey.split("-").map(Number)
  return Number.isFinite(month) ? `${month}월 ${label}` : label
}

function getWithdrawalCalendarMonthLabel(dateKey: string) {
  const [, month] = dateKey.split("-").map(Number)
  return Number.isFinite(month) ? `${month}월` : ""
}

function getWithdrawalScheduleMonthKey(dateKey: string) {
  return dateKey.slice(0, 7)
}

function getWithdrawalScheduleDisplayMonthLabel(item?: WithdrawalClassScheduleItem) {
  const billingLabel = stringValue(item?.billingLabel)
  return billingLabel || (item ? getWithdrawalCalendarMonthLabel(item.dateKey) : "")
}

function getWithdrawalScheduleBillingMonthKey(item?: WithdrawalClassScheduleItem) {
  if (!item) return ""
  const billingLabel = getWithdrawalScheduleDisplayMonthLabel(item)
  return billingLabel ? `billing:${billingLabel}` : getWithdrawalScheduleMonthKey(item.dateKey)
}

function getWithdrawalScheduleBillingMonthNumber(item?: WithdrawalClassScheduleItem) {
  const billingLabel = getWithdrawalScheduleDisplayMonthLabel(item)
  const labelMonth = billingLabel.match(/(\d{1,2})\s*월/)
  if (labelMonth) {
    const month = Number(labelMonth[1])
    if (Number.isFinite(month) && month >= 1 && month <= 12) return month
  }

  const [, month] = String(item?.dateKey || "").split("-").map(Number)
  return Number.isFinite(month) ? month : 1
}

function getWithdrawalScheduleSessionLabel(item?: WithdrawalClassScheduleItem) {
  if (!item || !isWithdrawalScheduleSelectable(item)) return ""
  const displayMonthLabel = getWithdrawalScheduleDisplayMonthLabel(item)
  return displayMonthLabel ? `${displayMonthLabel} ${item.label}` : getWithdrawalCalendarSessionLabel(item.dateKey, item.label)
}

function getWithdrawalCalendarDisplaySessionLabel(
  item: WithdrawalClassScheduleItem | undefined,
  options: { includeMonth?: boolean } = {},
) {
  if (!item || !isWithdrawalScheduleSelectable(item)) return ""
  return options.includeMonth ? getWithdrawalScheduleSessionLabel(item) : item.label
}

function getWithdrawalCalendarCellTitle(dateKey: string, item: WithdrawalClassScheduleItem | undefined) {
  if (!item) return `${dateKey} 수업 없음`
  const sessionLabel = getWithdrawalCalendarDisplaySessionLabel(item, { includeMonth: true })
  return [dateKey, sessionLabel, item.stateLabel].filter(Boolean).join(" ")
}

const WITHDRAWAL_CALENDAR_MONTH_TONE_CLASSES = [
  {
    selected: "bg-sky-600 text-white shadow-xs dark:bg-sky-500 dark:text-sky-950",
    idle: "border border-sky-200 bg-sky-50 text-sky-950 hover:bg-sky-100 dark:border-sky-900/60 dark:bg-sky-950/30 dark:text-sky-100",
  },
  {
    selected: "bg-emerald-600 text-white shadow-xs dark:bg-emerald-500 dark:text-emerald-950",
    idle: "border border-emerald-200 bg-emerald-50 text-emerald-950 hover:bg-emerald-100 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-100",
  },
  {
    selected: "bg-amber-500 text-white shadow-xs dark:bg-amber-400 dark:text-amber-950",
    idle: "border border-amber-200 bg-amber-50 text-amber-950 hover:bg-amber-100 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-100",
  },
  {
    selected: "bg-rose-600 text-white shadow-xs dark:bg-rose-500 dark:text-rose-950",
    idle: "border border-rose-200 bg-rose-50 text-rose-950 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-100",
  },
] as const

function getWithdrawalCalendarCellToneClass(dateKey: string, selected: boolean, selectable: boolean, item?: WithdrawalClassScheduleItem) {
  if (!selectable && !selected) return ""
  const month = getWithdrawalScheduleBillingMonthNumber(item || ({ dateKey } as WithdrawalClassScheduleItem))
  const toneIndex = Number.isFinite(month) ? (month - 1) % 4 : 0
  const tone = WITHDRAWAL_CALENDAR_MONTH_TONE_CLASSES[toneIndex] || WITHDRAWAL_CALENDAR_MONTH_TONE_CLASSES[0]
  return selected ? tone.selected : tone.idle
}

function parseWithdrawalScheduleHoursByWeekday(schedule: string) {
  const hoursByWeekday = new Map<number, number>()
  const pattern = /([월화수목금토일]+)\s*(\d{1,2})(?::(\d{2}))?\s*[~\-–—]\s*(\d{1,2})(?::(\d{2}))?/g
  let match = pattern.exec(schedule)

  while (match) {
    const [, days, startHour, startMinute, endHour, endMinute] = match
    const startMinutes = getWithdrawalTimeMinutes(`${startHour}:${startMinute || "00"}`)
    const endMinutes = getWithdrawalTimeMinutes(`${endHour}:${endMinute || "00"}`)
    const durationHours = endMinutes > startMinutes ? (endMinutes - startMinutes) / 60 : 0

    if (durationHours > 0) {
      for (const dayLabel of days) {
        const weekday = WITHDRAWAL_WEEKDAY_ENTRIES.find(([label]) => label === dayLabel)?.[1]
        if (weekday == null) continue
        hoursByWeekday.set(weekday, (hoursByWeekday.get(weekday) || 0) + durationHours)
      }
    }

    match = pattern.exec(schedule)
  }

  return hoursByWeekday
}

function getWithdrawalSessionDateKey(session: Record<string, unknown>, fallbackDateKey = "") {
  return toDateKey(
    stringValue(session.date || session.session_date || session.dateValue || session.date_value || fallbackDateKey),
  )
}

function getWithdrawalSessionHours(
  session: Record<string, unknown> | null,
  classItem?: OpsClassOption,
  fallbackDateKey = "",
) {
  const explicitHours = getWithdrawalNumberValue(
    session?.lessonHours ||
      session?.lesson_hours ||
      session?.durationHours ||
      session?.duration_hours ||
      session?.sessionHours ||
      session?.session_hours ||
      session?.hours,
  )
  if (explicitHours > 0) return explicitHours

  const explicitMinutes = getWithdrawalNumberValue(
    session?.lessonMinutes ||
      session?.lesson_minutes ||
      session?.durationMinutes ||
      session?.duration_minutes ||
      session?.minutes,
  )
  if (explicitMinutes > 0) return explicitMinutes / 60

  const startMinutes = getWithdrawalTimeMinutes(session?.startTime || session?.start_time)
  const endMinutes = getWithdrawalTimeMinutes(session?.endTime || session?.end_time)
  if (endMinutes > startMinutes) return (endMinutes - startMinutes) / 60

  const hoursByWeekday = parseWithdrawalScheduleHoursByWeekday(classItem?.schedule || "")
  const dateKey = session ? getWithdrawalSessionDateKey(session, fallbackDateKey) : toDateKey(fallbackDateKey)
  const weekday = dateKey ? getWithdrawalDateWeekday(dateKey) : null
  if (weekday != null && (hoursByWeekday.get(weekday) || 0) > 0) {
    return hoursByWeekday.get(weekday) || 0
  }

  return [...hoursByWeekday.values()].find((value) => value > 0) || 1
}

function getWithdrawalSelectedWeekdays(classItem?: OpsClassOption) {
  const plan = classItem?.schedulePlan || null
  const planDays = Array.isArray(plan?.selectedDays)
    ? plan.selectedDays
    : Array.isArray(plan?.selected_days)
      ? plan.selected_days
      : []

  const normalizedPlanDays = planDays
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value) && value >= 0 && value <= 6)

  return normalizedPlanDays.length > 0
    ? normalizedPlanDays
    : getWithdrawalScheduleWeekdayIndexes(classItem?.schedule || "")
}

function getWithdrawalWeeklyLessonHours(items: WithdrawalClassScheduleItem[], classItem?: OpsClassOption) {
  const hoursByWeekday = parseWithdrawalScheduleHoursByWeekday(classItem?.schedule || "")
  const weekdays = new Set<number>(getWithdrawalSelectedWeekdays(classItem))
  if (weekdays.size === 0) {
    items.forEach((item) => {
      if (!isWithdrawalScheduleSelectable(item)) return
      const weekday = getWithdrawalDateWeekday(item.dateKey)
      if (weekday != null) weekdays.add(weekday)
    })
  }

  let weeklyLessonHours = 0
  weekdays.forEach((weekday) => {
    const scheduleHours = hoursByWeekday.get(weekday) || 0
    if (scheduleHours > 0) {
      weeklyLessonHours += scheduleHours
      return
    }

    const matchingItem = items.find((item) => (
      isWithdrawalScheduleSelectable(item) &&
      getWithdrawalDateWeekday(item.dateKey) === weekday &&
      item.lessonHours > 0
    ))
    weeklyLessonHours += matchingItem?.lessonHours || 0
  })

  return weeklyLessonHours
}

function getFallbackWithdrawalClassScheduleItems(classItem?: OpsClassOption): WithdrawalClassScheduleItem[] {
  const weekdays = getWithdrawalScheduleWeekdayIndexes(classItem?.schedule || "")
  if (weekdays.length === 0) return []

  const uniqueWeekdays = [...new Set(weekdays)]
  const hoursByWeekday = parseWithdrawalScheduleHoursByWeekday(classItem?.schedule || "")
  const todayKey = toDateKey(new Date())
  const [year, month] = todayKey.split("-").map(Number)
  const cursor = new Date(year, month - 1, 1)
  const items: WithdrawalClassScheduleItem[] = []

  while (items.length < 12) {
    if (uniqueWeekdays.includes(cursor.getDay())) {
      const sessionNumber = items.length + 1
      items.push({
        sessionId: `fallback:${toDateKey(cursor)}`,
        sourceIndex: items.length,
        dateKey: toDateKey(cursor),
        label: `${sessionNumber}회차`,
        state: "active",
        stateLabel: getWithdrawalScheduleStateLabel("active"),
        sessionNumber,
        lessonHours: hoursByWeekday.get(cursor.getDay()) || 1,
        billingId: "",
        billingLabel: getWithdrawalCalendarMonthLabel(toDateKey(cursor)),
        billingColor: "",
      })
    }
    cursor.setDate(cursor.getDate() + 1)
  }

  return items
}

function getWithdrawalClassScheduleItems(classItem?: OpsClassOption, authoritativeOnly = false): WithdrawalClassScheduleItem[] {
  const schedulePlan = classItem?.schedulePlan || {}
  const plannedItems = normalizeWithdrawalScheduleSessions({
    ...schedulePlan,
    sessions: getSchedulePlanSessions(classItem),
  }).map((session) => ({
    sessionId: session.sessionId,
    sourceIndex: session.sourceIndex,
    dateKey: session.dateKey,
    label: session.label,
    state: session.state,
    stateLabel: getWithdrawalScheduleStateLabel(session.state),
    sessionNumber: getWithdrawalSessionNumber(session.source),
    lessonHours: getWithdrawalSessionHours(session.source, classItem, session.dateKey),
    billingId: session.billingId,
    billingLabel: session.billingLabel,
    billingColor: session.billingColor,
  }))

  return plannedItems.length > 0 || authoritativeOnly ? plannedItems : getFallbackWithdrawalClassScheduleItems(classItem)
}

function getWithdrawalScheduleItemsByDate(items: WithdrawalClassScheduleItem[]) {
  const groupedItems = new Map<string, WithdrawalClassScheduleItem[]>()
  items.forEach((item) => {
    groupedItems.set(item.dateKey, [...(groupedItems.get(item.dateKey) || []), item])
  })

  return new Map(
    [...groupedItems.entries()].flatMap(([dateKey, dateItems]) => {
      const selectedItem = getWithdrawalDateSelectionItem(dateItems, dateKey)
      return selectedItem ? [[dateKey, selectedItem] as const] : []
    }),
  )
}

function getWithdrawalScheduleMetrics(items: WithdrawalClassScheduleItem[], selectedDate: string, classItem?: OpsClassOption) {
  const selectedDateKey = toDateKey(selectedDate)
  const selectedItem = selectedDateKey ? getWithdrawalDateSelectionItem(items, selectedDateKey) : undefined
  const completedCycleItems = getWithdrawalBillingCycleItems(items, selectedItem)
  const completedMinutes = selectedItem && selectedDateKey
    ? completedCycleItems
        .reduce((sum, item) => sum + item.lessonHours * 60, 0)
    : 0
  const completedLessonHours = completedMinutes / 60
  const weeklyLessonHours = getWithdrawalWeeklyLessonHours(items, classItem)
  const fourWeekLessonHours = weeklyLessonHours * 4
  const progressPercent = fourWeekLessonHours > 0
    ? Math.min(100, Math.round((completedLessonHours / fourWeekLessonHours) * 100))
    : 0

  return {
    selectedItem,
    withdrawalDate: selectedItem?.dateKey || "",
    withdrawalSession: getWithdrawalScheduleSessionLabel(selectedItem),
    completedLessonHours: completedLessonHours ? formatWithdrawalLessonHours(completedLessonHours) : "",
    fourWeekLessonHours: fourWeekLessonHours ? formatWithdrawalLessonHours(fourWeekLessonHours) : "",
    progressPercent,
  }
}

function getTransferClassScheduleMetrics(items: WithdrawalClassScheduleItem[], selectedDate: string, classItem?: OpsClassOption) {
  const metrics = getWithdrawalScheduleMetrics(items, selectedDate, classItem)
  return {
    selectedItem: metrics.selectedItem,
    transferDate: metrics.withdrawalDate,
    transferSession: metrics.withdrawalSession,
  }
}

function getTransferClassTuition(classItem?: OpsClassOption) {
  return getWithdrawalNumberValue(classItem?.fee)
}

function getTransferBillingCycleItems(items: WithdrawalClassScheduleItem[], selectedItem?: WithdrawalClassScheduleItem) {
  if (!selectedItem || !isWithdrawalScheduleSelectable(selectedItem)) return []
  // Billing identity owns a cycle, including its out-of-month makeup lessons.
  // A display label can repeat in another year or another period.
  if (selectedItem.billingId) {
    return items.filter((item) => isWithdrawalScheduleSelectable(item) && item.billingId === selectedItem.billingId)
  }
  const selectedMonthKey = getWithdrawalScheduleBillingMonthKey(selectedItem)
  if (!selectedMonthKey) return []

  return items.filter((item) => (
    isWithdrawalScheduleSelectable(item) &&
    getWithdrawalScheduleBillingMonthKey(item) === selectedMonthKey
  ))
}

function getTransferBillingSessionCount(
  items: WithdrawalClassScheduleItem[],
  classItem?: OpsClassOption,
  selectedItem?: WithdrawalClassScheduleItem,
) {
  const selectedWeekdayCount = new Set(getWithdrawalSelectedWeekdays(classItem)).size
  if (selectedWeekdayCount > 0) return selectedWeekdayCount * 4

  const selectableItems = items.filter((item) => isWithdrawalScheduleSelectable(item))
  const maxSessionNumber = Math.max(
    0,
    selectedItem?.sessionNumber || 0,
    ...selectableItems.map((item) => item.sessionNumber).filter((value) => Number.isFinite(value) && value > 0),
  )
  return maxSessionNumber
}

function formatTransferTuitionCurrency(value: number) {
  const rounded = Math.round(Math.abs(value))
  return `${new Intl.NumberFormat("ko-KR").format(rounded)}원`
}

function formatTransferProgressLabel(sessionCount: number, cycleSessionCount: number) {
  if (!sessionCount || !cycleSessionCount) return "자동 계산"
  const percent = Math.round((sessionCount / cycleSessionCount) * 100)
  return `${sessionCount}/${cycleSessionCount}회 (${percent}%)`
}

function getTransferMonthlyCycleContext(
  items: WithdrawalClassScheduleItem[],
  classItem: OpsClassOption | undefined,
  selectedItem: WithdrawalClassScheduleItem | undefined,
) {
  if (!selectedItem || !isWithdrawalScheduleSelectable(selectedItem)) {
    return {
      monthKey: "",
      monthLabel: "",
      sessionNumber: 0,
      cycleSessionCount: 0,
      remainingSessionCount: 0,
      servedSessionCount: 0,
      usesAuthoredCount: false,
      isResolved: false,
    }
  }

  const sessionNumber = selectedItem.sessionNumber
  const sameMonthItems = getTransferBillingCycleItems(items, selectedItem)
  const fallbackCycleSessionCount = getTransferBillingSessionCount(sameMonthItems, classItem, selectedItem)
  const usesAuthoredCount = sameMonthItems.some((item) => !item.sessionNumber)
  const cycleSessionCount = usesAuthoredCount ? sameMonthItems.length
    : Math.max(sameMonthItems.length, fallbackCycleSessionCount, sessionNumber)
  const rawSessions = getSchedulePlanSessions(classItem)
  const rawId = (row: Record<string, unknown> | undefined) => stringValue(row?.id || row?.sessionId || row?.session_id || row?.sessionKey || row?.session_key)
  const rawIdCounts = new Map<string, number>()
  rawSessions.forEach((row) => {
    const id = rawId(row)
    if (id) rawIdCounts.set(id, (rawIdCounts.get(id) || 0) + 1)
  })
  // Check source rows before trusting normalized/deduplicated identities. A
  // synthetic source-index ID cannot stand in for a saved lesson identity.
  const hasUniqueSourceIds = sameMonthItems.every((item) => {
    const id = rawId(rawSessions[item.sourceIndex])
    return usesAuthoredCount ? id === item.sessionId && rawIdCounts.get(id) === 1
      : !id || rawIdCounts.get(id) === 1
  })
  const isResolved = hasUniqueSourceIds && (!usesAuthoredCount || Boolean(selectedItem.billingId))
  // Stored ordinals still identify old learning records. Never fill or reorder
  // them for accounting: mixed/authored cycles count actual eligible IDs.
  const selectedPosition = sameMonthItems.findIndex((item) => item.sessionId === selectedItem.sessionId) + 1
  const servedSessionCount = isResolved ? (usesAuthoredCount ? selectedPosition : sessionNumber) : 0
  const remainingSessionCount = servedSessionCount && cycleSessionCount
    ? Math.max(0, cycleSessionCount - servedSessionCount + 1)
    : 0

  return {
    monthKey: getWithdrawalScheduleBillingMonthKey(selectedItem),
    monthLabel: getWithdrawalScheduleDisplayMonthLabel(selectedItem),
    sessionNumber,
    cycleSessionCount,
    remainingSessionCount,
    servedSessionCount,
    usesAuthoredCount,
    isResolved,
  }
}

function getTransferTuitionAdjustment({
  fromClass,
  toClass,
  fromDate,
  toDate,
}: {
  fromClass?: OpsClassOption
  toClass?: OpsClassOption
  fromDate: string
  toDate: string
}): TransferTuitionAdjustment {
  const fromItems = getWithdrawalClassScheduleItems(fromClass)
  const toItems = getWithdrawalClassScheduleItems(toClass)
  const fromMetrics = getTransferClassScheduleMetrics(fromItems, fromDate, fromClass)
  const toMetrics = getTransferClassScheduleMetrics(toItems, toDate, toClass)
  const fromCycle = getTransferMonthlyCycleContext(fromItems, fromClass, fromMetrics.selectedItem)
  const toCycle = getTransferMonthlyCycleContext(toItems, toClass, toMetrics.selectedItem)
  const fromTuition = getTransferClassTuition(fromClass)
  const toTuition = getTransferClassTuition(toClass)
  const fromTuitionLabel = fromTuition ? formatTransferTuitionCurrency(fromTuition) : "수업료 미등록"
  const toTuitionLabel = toTuition ? formatTransferTuitionCurrency(toTuition) : "수업료 미등록"
  const fromSessionLabel = fromMetrics.transferSession || "종료일 선택"
  const toSessionLabel = toMetrics.transferSession || "시작일 선택"
  const fromProgressLabel = formatTransferProgressLabel(fromCycle.servedSessionCount, fromCycle.cycleSessionCount)
  const toProgressLabel = formatTransferProgressLabel(toCycle.remainingSessionCount, toCycle.cycleSessionCount)
  const baseAdjustment: TransferTuitionAdjustment = {
    settlementType: "not_ready",
    settlementLabel: "자동 계산",
    message: "전/후 수업과 날짜를 선택하면 정산액이 자동 계산됩니다.",
    detail: "수업료가 등록된 수업만 추가 납부 또는 환불/이월 금액을 계산할 수 있습니다.",
    fromSessionLabel,
    fromProgressLabel,
    fromTuitionLabel,
    toSessionLabel,
    toProgressLabel,
    toTuitionLabel,
    amountLabel: "자동 계산",
  }

  if (!fromMetrics.selectedItem || !toMetrics.selectedItem || !fromCycle.cycleSessionCount || !toCycle.cycleSessionCount || !fromTuition || !toTuition) {
    return baseAdjustment
  }

  const ambiguousAuthoredDate = (items: WithdrawalClassScheduleItem[], date: string, usesAuthoredCount: boolean) => (
    usesAuthoredCount && items.filter((item) => item.dateKey === toDateKey(date) && isWithdrawalScheduleSelectable(item)).length !== 1
  )
  if (!fromCycle.isResolved || !toCycle.isResolved
    || ambiguousAuthoredDate(fromItems, fromDate, fromCycle.usesAuthoredCount)
    || ambiguousAuthoredDate(toItems, toDate, toCycle.usesAuthoredCount)) {
    return {
      ...baseAdjustment,
      settlementLabel: "회차 확인",
      message: "정산할 회차와 귀속 기간을 확인해 주세요.",
      detail: "일정의 귀속 기간이나 선택일의 회차가 불명확하여 정산액을 확정하지 않습니다.",
      amountLabel: "확인 필요",
    }
  }

  const fromUnitTuition = fromTuition / fromCycle.cycleSessionCount
  const toUnitTuition = toTuition / toCycle.cycleSessionCount
  const fromServedValue = fromCycle.servedSessionCount * fromUnitTuition
  const toRemainingValue = toCycle.remainingSessionCount * toUnitTuition
  const fromRemainingSessionCount = Math.max(0, fromCycle.cycleSessionCount - fromCycle.servedSessionCount)
  const fromRemainingValue = fromRemainingSessionCount * fromUnitTuition
  const toSkippedSessionCount = Math.max(0, toCycle.servedSessionCount - 1)
  const toSkippedValue = toSkippedSessionCount * toUnitTuition

  if (fromCycle.monthKey && toCycle.monthKey && fromCycle.monthKey !== toCycle.monthKey) {
    return {
      ...baseAdjustment,
      settlementType: "month_mismatch",
      settlementLabel: "월별 확인",
      message: "전/후 수업월이 달라 연속 회차로 계산하지 않습니다.",
      detail: `전 수업 ${fromSessionLabel} 이후 잔여 ${fromRemainingSessionCount}회(${formatTransferTuitionCurrency(fromRemainingValue)})와 후 수업 ${toSessionLabel} 이전 미수강 ${toSkippedSessionCount}회(${formatTransferTuitionCurrency(toSkippedValue)})를 월별로 확인하세요.`,
      amountLabel: "월별 확인",
    }
  }

  const paidValue = fromTuition
  const servedValue = fromServedValue + toRemainingValue
  const difference = servedValue - paidValue
  const amountLabel = formatTransferTuitionCurrency(difference)

  if (Math.abs(Math.round(difference)) < 1) {
    return {
      ...baseAdjustment,
      settlementType: "balanced",
      settlementLabel: "정산 없음",
      message: "추가 납부나 환불/이월 없이 맞습니다.",
      detail: `전 수업 ${fromSessionLabel}까지 + 후 수업 ${toSessionLabel}부터 잔여 ${toCycle.remainingSessionCount}회 기준으로 납부 수업료와 일치합니다.`,
      amountLabel: "0원",
    }
  }

  if (difference < 0) {
    return {
      ...baseAdjustment,
      settlementType: "refund_or_carry",
      settlementLabel: "환불/이월",
      message: `${amountLabel} 환불/이월 필요`,
      detail: `전 수업 ${fromSessionLabel}까지 + 후 수업 ${toSessionLabel}부터 잔여 ${toCycle.remainingSessionCount}회 기준으로 납부 수업료보다 적게 수강합니다.`,
      amountLabel,
    }
  }

  return {
    ...baseAdjustment,
    settlementType: "additional_payment",
    settlementLabel: "추가 납부",
    message: `${amountLabel} 추가 납부 필요`,
    detail: `전 수업 ${fromSessionLabel}까지 + 후 수업 ${toSessionLabel}부터 잔여 ${toCycle.remainingSessionCount}회 기준으로 납부 수업료보다 많이 수강합니다.`,
    amountLabel,
  }
}

function DateField({
  label,
  value,
  onChange,
  onClear,
  clearLabel,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  onClear: () => void
  clearLabel: string
}) {
  const fieldId = useId()
  const calendarId = useId()
  const manualInputId = useId()
  const [calendarDateOpen, setCalendarDateOpen] = useState(false)
  const [calendarMonth, setCalendarMonth] = useState(() => getCalendarMonthDate(value))
  const [manualDate, setManualDate] = useState(value)
  const selectedDateLabel = value ? dateLabel(value) : "연도. 월. 일."
  const calendarCells = useMemo(() => buildCalendarDateCells(calendarMonth), [calendarMonth])

  function handleDateSelect(nextValue: string) {
    onChange(nextValue)
    setManualDate(nextValue)
    setCalendarMonth(getCalendarMonthDate(nextValue))
    setCalendarDateOpen(false)
  }

  function applyManualDate() {
    const nextValue = manualDate.trim()
    if (!nextValue) {
      onClear()
      setCalendarDateOpen(false)
      return
    }
    onChange(nextValue)
    setCalendarMonth(getCalendarMonthDate(nextValue))
    setCalendarDateOpen(false)
  }

  function handleManualDateKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      event.preventDefault()
      setCalendarDateOpen(false)
      setManualDate(value)
      return
    }
    if (event.key !== "Enter") return
    event.preventDefault()
    applyManualDate()
  }

  return (
    <Popover open={calendarDateOpen} onOpenChange={setCalendarDateOpen}>
      <div className="relative grid min-w-0 gap-1.5 text-sm font-medium">
        <label id={fieldId}>{label}</label>
        <span className="relative block min-w-0">
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-labelledby={fieldId}
              aria-haspopup="dialog"
              aria-expanded={calendarDateOpen}
              aria-controls={calendarId}
              onClick={() => {
                setCalendarMonth(getCalendarMonthDate(value))
                setManualDate(value)
              }}
              className={[
                "flex h-9 w-full min-w-0 items-center justify-between gap-2 rounded-md border bg-background px-3 text-left text-sm shadow-xs outline-none transition hover:border-foreground/30 focus:border-ring focus:ring-ring/40 focus:ring-2",
                value ? "pr-10" : "",
                calendarDateOpen ? "border-ring ring-2 ring-ring/40" : "",
              ].filter(Boolean).join(" ")}
            >
              <span className={value ? "truncate text-foreground" : "truncate text-muted-foreground"}>{selectedDateLabel}</span>
              <CalendarDays className="size-4 shrink-0 text-muted-foreground" />
            </button>
          </PopoverTrigger>
          {value && (
            <button
              type="button"
              aria-label={clearLabel}
              onClick={(event) => {
                event.stopPropagation()
                onClear()
                setManualDate("")
              }}
              className="absolute right-2 top-1/2 inline-flex size-6 -translate-y-1/2 items-center justify-center rounded text-muted-foreground transition hover:bg-muted hover:text-foreground"
            >
              <X className="size-4" />
            </button>
          )}
        </span>
      </div>
      {calendarDateOpen && (
        <PopoverContent
          id={calendarId}
          role="dialog"
          aria-labelledby={fieldId}
          align="start"
          sideOffset={6}
          collisionPadding={12}
          className="w-[min(21rem,calc(100vw-1.5rem))] overflow-hidden p-0"
        >
          <div className="flex items-center justify-between border-b px-2 py-1.5">
            <button
              type="button"
              aria-label="이전 달"
              onClick={() => setCalendarMonth((month) => addCalendarMonths(month, -1))}
              className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition hover:bg-muted hover:text-foreground"
            >
              <ChevronLeft className="size-4" />
            </button>
            <span className="text-sm font-semibold">{getCalendarMonthLabel(calendarMonth)}</span>
            <button
              type="button"
              aria-label="다음 달"
              onClick={() => setCalendarMonth((month) => addCalendarMonths(month, 1))}
              className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition hover:bg-muted hover:text-foreground"
            >
              <ChevronRight className="size-4" />
            </button>
          </div>
          <div role="grid" aria-label={`${label} 달력`} className="grid grid-cols-7 gap-1 p-2">
            {CALENDAR_WEEKDAY_LABELS.map((weekday) => (
              <div key={weekday} role="columnheader" className="grid h-6 place-items-center text-[11px] font-medium text-muted-foreground">
                {weekday}
              </div>
            ))}
            {calendarCells.map((cell) => {
              const selected = cell.dateKey === value
              return (
                <button
                  key={cell.dateKey}
                  type="button"
                  role="gridcell"
                  aria-selected={selected}
                  aria-label={`${cell.dateKey} 선택`}
                  onClick={() => handleDateSelect(cell.dateKey)}
                  className={[
                    "grid h-8 min-w-0 place-items-center rounded-md text-sm outline-none transition focus-visible:ring-2 focus-visible:ring-ring/40",
                    selected ? "bg-primary text-primary-foreground shadow-xs" : "",
                    !selected && cell.isToday ? "border border-primary/50 text-primary" : "",
                    !selected && !cell.isToday && cell.isCurrentMonth ? "text-foreground hover:bg-muted" : "",
                    !selected && !cell.isToday && !cell.isCurrentMonth ? "text-muted-foreground/45 hover:bg-muted/60" : "",
                  ].join(" ")}
                >
                  {cell.dayLabel}
                </button>
              )
            })}
          </div>
          <div className="grid gap-2 border-t bg-muted/30 px-2.5 py-2">
            <label htmlFor={manualInputId} className="text-xs font-medium text-muted-foreground">직접 날짜 입력</label>
            <div className="flex gap-2">
              <Input
                id={manualInputId}
                type="text"
                inputMode="numeric"
                value={manualDate}
                placeholder="YYYY-MM-DD"
                className="h-8 min-w-0"
                onChange={(event) => setManualDate(event.target.value)}
                onKeyDown={handleManualDateKeyDown}
              />
              <Button type="button" variant="outline" size="sm" onClick={applyManualDate} className="h-8 shrink-0 px-2.5">
                적용
              </Button>
            </div>
          </div>
        </PopoverContent>
      )}
    </Popover>
  )
}

function ScheduleSelectionDependencyState({ fieldId, neutral = false }: { fieldId: string; neutral?: boolean }) {
  return (
    <div
      role="note"
      aria-labelledby={fieldId}
      className={cn("rounded-md border px-3 py-3 text-sm font-medium", neutral
        ? "border-border bg-muted/30 text-muted-foreground"
        : "border-amber-200 bg-amber-50 text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/30 dark:text-amber-100")}
    >
      수업을 먼저 선택하면 등록된 수업일정이 표시됩니다.
    </div>
  )
}

function WithdrawalScheduleCalendarField({
  classItem,
  withdrawal,
  onScheduleSelect,
  ownerSchedule,
}: {
  ownerSchedule?: { month: string; onMonthChange: (month: string) => void; loading?: boolean }
  classItem?: OpsClassOption
  withdrawal: NonNullable<OpsTaskInput["withdrawal"]>
  onScheduleSelect: (metrics: ReturnType<typeof getWithdrawalScheduleMetrics>) => void
}) {
  const fieldId = useId()
  const selectedDateKey = dateInputValue(withdrawal.withdrawalDate)
  const scheduleItems = useMemo(() => getWithdrawalClassScheduleItems(classItem, Boolean(ownerSchedule)), [classItem, ownerSchedule])
  const [localCalendarMonth, setLocalCalendarMonth] = useState(() => getCalendarMonthDate(selectedDateKey))
  const calendarMonth = ownerSchedule ? getCalendarMonthDate(`${ownerSchedule.month}-01`) : localCalendarMonth
  const setCalendarMonth = (next: Date | ((current: Date) => Date)) => {
    const value = typeof next === "function" ? next(calendarMonth) : next
    if (ownerSchedule) ownerSchedule.onMonthChange(`${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}`)
    else setLocalCalendarMonth(value)
  }
  const calendarCells = useMemo(() => buildCalendarDateCells(calendarMonth), [calendarMonth])
  const freeDateSelection = Boolean(ownerSchedule && !ownerSchedule.loading && classItem && classItem.scheduleStorageMode !== "normalized" && scheduleItems.length === 0)
  const itemsByDate = useMemo(() => getWithdrawalScheduleItemsByDate(scheduleItems), [scheduleItems])
  const metrics = getWithdrawalScheduleMetrics(scheduleItems, selectedDateKey, classItem)
  const progressLabel = metrics.fourWeekLessonHours
    ? `${metrics.progressPercent}%`
    : "자동 계산"
  const calendarDays = useMemo<ClassScheduleCalendarDay[]>(() => (
    calendarCells.map((cell) => {
      const scheduleItem = itemsByDate.get(cell.dateKey)
      const selectable = freeDateSelection || Boolean(scheduleItem && isWithdrawalScheduleSelectable(scheduleItem))
      const selected = cell.dateKey === selectedDateKey
      const dateLabel = getWithdrawalCalendarCellDateLabel(cell.dateKey)
      const sessionLabel = getWithdrawalCalendarDisplaySessionLabel(scheduleItem, { includeMonth: true })
      const state = stringValue(scheduleItem?.state)
      const calendarMonthNumber = calendarMonth.getMonth() + 1
      const billingMonthNumber = getWithdrawalScheduleBillingMonthNumber(scheduleItem)
      const tone: ClassScheduleCalendarDay["tone"] = !scheduleItem
        ? cell.isToday
          ? "today"
          : cell.isCurrentMonth
            ? "default"
            : "muted"
        : billingMonthNumber < calendarMonthNumber
          ? "billing-previous"
          : billingMonthNumber > calendarMonthNumber
            ? "billing-next"
            : "billing-current"
      const badgeTone: ClassScheduleCalendarDay["badges"][number]["tone"] = state === "makeup"
        ? "makeup"
        : ["exception", "canceled", "cancelled", "skipped"].includes(state)
          ? "holiday"
          : state === "completed"
            ? "completed"
            : "default"

      return {
        key: cell.dateKey,
        displayLabel: scheduleItem ? dateLabel : cell.dayLabel,
        inCurrentMonth: cell.isCurrentMonth,
        isToday: cell.isToday,
        selected,
        disabled: !selectable,
        tone,
        badges: scheduleItem ? [{
          primary: sessionLabel,
          secondary: scheduleItem.stateLabel,
          tone: badgeTone,
        }] : [],
        ariaLabel: getWithdrawalCalendarCellTitle(cell.dateKey, scheduleItem),
      }
    })
  ), [calendarCells, calendarMonth, itemsByDate, selectedDateKey, freeDateSelection])

  if (!classItem) {
    return (
      <section className="grid gap-3 md:col-span-2">
        <div className="flex items-center gap-2">
          <span id={fieldId} className="text-sm font-medium">
            <FieldHelpLabel label="퇴원일" help={WITHDRAWAL_DATE_HELP} />
          </span>
        </div>
        <ScheduleSelectionDependencyState fieldId={fieldId} neutral />
        <div className="grid gap-2 md:grid-cols-4">
          <ReadonlyInfoField label="퇴원회차" value={withdrawal.withdrawalSession || "자동 계산"} />
          {!ownerSchedule && <ReadonlyInfoField label="진행 수업시수" value={withdrawal.completedLessonHours || "자동 계산"} />}
          {!ownerSchedule && <ReadonlyInfoField label="4주 기준 수업시수" value={withdrawal.fourWeekLessonHours || "자동 계산"} />}
          {!ownerSchedule && <ReadonlyInfoField label="수업진행률" value={progressLabel} />}
        </div>
      </section>
    )
  }

  function handleScheduleSelect(item: WithdrawalClassScheduleItem) {
    if (!isWithdrawalScheduleSelectable(item)) return
    setCalendarMonth(getCalendarMonthDate(item.dateKey))
    onScheduleSelect(getWithdrawalScheduleMetrics(scheduleItems, item.dateKey, classItem))
  }

  return (
    <section className="grid gap-3 md:col-span-2">
      <div className="flex items-center gap-2">
        <span id={fieldId} className="text-sm font-medium">
          <FieldHelpLabel label="퇴원일" help={WITHDRAWAL_DATE_HELP} />
        </span>
      </div>
      <div>
        <ClassScheduleCalendarSurface
          monthLabel={getCalendarMonthLabel(calendarMonth)}
          weekdayLabels={CALENDAR_WEEKDAY_LABELS}
          days={calendarDays}
          labelledBy={fieldId}
          onPreviousMonth={() => setCalendarMonth((month) => addCalendarMonths(month, -1))}
          onNextMonth={() => setCalendarMonth((month) => addCalendarMonths(month, 1))}
          onSelectDay={(dateKey) => {
            const scheduleItem = itemsByDate.get(dateKey)
            if (scheduleItem) handleScheduleSelect(scheduleItem)
            else if (freeDateSelection) onScheduleSelect({ ...getWithdrawalScheduleMetrics([], dateKey, classItem), withdrawalDate: dateKey })
          }}
        />
        {scheduleItems.length === 0 && (
          <p className="-mt-px rounded-b-lg border border-t-0 px-3 py-2 text-sm text-muted-foreground">
            {freeDateSelection ? "등록된 회차가 없습니다. 날짜를 선택해 주세요." : "수업을 선택하면 등록된 수업일정이 표시됩니다."}
          </p>
        )}
      </div>
      <div className="grid gap-2 md:grid-cols-4">
        <ReadonlyInfoField label="퇴원회차" value={metrics.withdrawalSession || withdrawal.withdrawalSession || "자동 계산"} />
        {!ownerSchedule && <ReadonlyInfoField label="진행 수업시수" value={metrics.completedLessonHours || withdrawal.completedLessonHours || "자동 계산"} />}
        {!ownerSchedule && <ReadonlyInfoField label="4주 기준 수업시수" value={metrics.fourWeekLessonHours || withdrawal.fourWeekLessonHours || "자동 계산"} />}
        {!ownerSchedule && <ReadonlyInfoField label="수업진행률" value={progressLabel} />}
      </div>
    </section>
  )
}

function TransferScheduleCalendarField({
  label,
  classItem,
  dateValue,
  sessionValue,
  onScheduleSelect,
  ownerSchedule,
  required = false,
}: {
  label: string
  ownerSchedule?: { month: string; onMonthChange: (month: string) => void; loading?: boolean }
  classItem?: OpsClassOption
  dateValue: string
  sessionValue: string
  onScheduleSelect: (metrics: ReturnType<typeof getTransferClassScheduleMetrics>) => void
  required?: boolean
}) {
  const fieldId = useId()
  const requiredDescriptionId = useId()
  const selectedDateKey = dateInputValue(dateValue)
  const scheduleItems = useMemo(() => getWithdrawalClassScheduleItems(classItem, Boolean(ownerSchedule)), [classItem, ownerSchedule])
  const [localCalendarMonth, setLocalCalendarMonth] = useState(() => getCalendarMonthDate(selectedDateKey))
  const calendarMonth = ownerSchedule ? getCalendarMonthDate(`${ownerSchedule.month}-01`) : localCalendarMonth
  const setCalendarMonth = (next: Date | ((current: Date) => Date)) => {
    const value = typeof next === "function" ? next(calendarMonth) : next
    if (ownerSchedule) ownerSchedule.onMonthChange(`${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}`)
    else setLocalCalendarMonth(value)
  }
  const calendarCells = useMemo(() => buildCalendarDateCells(calendarMonth), [calendarMonth])
  const freeDateSelection = Boolean(ownerSchedule && !ownerSchedule.loading && classItem && classItem.scheduleStorageMode !== "normalized" && scheduleItems.length === 0)
  const itemsByDate = useMemo(() => getWithdrawalScheduleItemsByDate(scheduleItems), [scheduleItems])

  if (!classItem) {
    return (
      <section className="grid gap-3">
        <div className="flex items-center gap-2">
          <span id={fieldId} className="text-sm font-medium">
            {label}
            {required ? <span aria-hidden="true" className="ml-0.5 text-destructive">*</span> : null}
          </span>
          {required ? <span id={requiredDescriptionId} className="sr-only">필수 입력</span> : null}
        </div>
        <ScheduleSelectionDependencyState fieldId={fieldId} neutral />
        <ReadonlyInfoField label={`${label} 회차`} value={sessionValue || "자동 계산"} />
      </section>
    )
  }

  function handleScheduleSelect(item: WithdrawalClassScheduleItem) {
    if (!isWithdrawalScheduleSelectable(item)) return
    setCalendarMonth(getCalendarMonthDate(item.dateKey))
    onScheduleSelect(getTransferClassScheduleMetrics(scheduleItems, item.dateKey, classItem))
  }

  return (
    <section className="grid gap-3">
      <div className="flex items-center gap-2">
        <span id={fieldId} className="text-sm font-medium">
          {label}
          {required ? <span aria-hidden="true" className="ml-0.5 text-destructive">*</span> : null}
        </span>
        {required ? <span id={requiredDescriptionId} className="sr-only">필수 입력</span> : null}
      </div>
      <div className="rounded-lg border bg-background">
        <div className="flex items-center justify-between border-b px-2 py-1.5">
          <button
            type="button"
            aria-label="이전 달"
            onClick={() => setCalendarMonth((month) => addCalendarMonths(month, -1))}
            className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition hover:bg-muted hover:text-foreground"
          >
            <ChevronLeft className="size-4" />
          </button>
          <span className="text-sm font-semibold">{getCalendarMonthLabel(calendarMonth)}</span>
          <button
            type="button"
            aria-label="다음 달"
            onClick={() => setCalendarMonth((month) => addCalendarMonths(month, 1))}
            className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition hover:bg-muted hover:text-foreground"
          >
            <ChevronRight className="size-4" />
          </button>
        </div>
        <div role="grid" aria-labelledby={fieldId} aria-describedby={required ? requiredDescriptionId : undefined} className="grid grid-cols-7 gap-1 p-2">
          {CALENDAR_WEEKDAY_LABELS.map((weekday) => (
            <div key={weekday} role="columnheader" className="grid h-6 place-items-center text-[11px] font-medium text-muted-foreground">
              {weekday}
            </div>
          ))}
          {calendarCells.map((cell) => {
            const scheduleItem = itemsByDate.get(cell.dateKey)
            const selectable = freeDateSelection || Boolean(scheduleItem && isWithdrawalScheduleSelectable(scheduleItem))
            const selected = cell.dateKey === selectedDateKey
            const dateLabel = getWithdrawalCalendarCellDateLabel(cell.dateKey)
            const sessionLabel = getWithdrawalCalendarDisplaySessionLabel(scheduleItem, { includeMonth: true })
            const calendarCellTitle = getWithdrawalCalendarCellTitle(cell.dateKey, scheduleItem)
            const toneClass = getWithdrawalCalendarCellToneClass(cell.dateKey, selected, selectable, scheduleItem)
            return (
              <button
                key={cell.dateKey}
                type="button"
                role="gridcell"
                aria-selected={selected}
                aria-label={calendarCellTitle}
                title={calendarCellTitle}
                onClick={() => { if (scheduleItem) handleScheduleSelect(scheduleItem); else if (freeDateSelection) onScheduleSelect({ ...getTransferClassScheduleMetrics([], cell.dateKey, classItem), transferDate: cell.dateKey }) }}
                disabled={!selectable}
                className={[
                  "grid min-h-16 min-w-0 place-items-center content-center gap-0.5 rounded-md px-1.5 py-1 text-center text-xs outline-none transition focus-visible:ring-2 focus-visible:ring-ring/40",
                  toneClass,
                  !selected && scheduleItem && !selectable ? "border border-dashed border-muted bg-muted/30 text-muted-foreground" : "",
                  !selected && !selectable && cell.isCurrentMonth ? "text-muted-foreground/55" : "",
                  !selected && !selectable && !cell.isCurrentMonth ? "text-muted-foreground/25" : "",
                ].join(" ")}
              >
                <span className="text-[11px] font-medium">{scheduleItem ? dateLabel : cell.dayLabel}</span>
                {scheduleItem && (
                  <>
                    {sessionLabel && <span className="w-full whitespace-normal break-keep font-semibold leading-tight">{sessionLabel}</span>}
                    <span className="w-full whitespace-normal break-keep text-[10px] font-medium leading-tight opacity-80">{scheduleItem.stateLabel}</span>
                  </>
                )}
              </button>
            )
          })}
        </div>
        {scheduleItems.length === 0 && (
          <p className="border-t px-3 py-2 text-sm text-muted-foreground">
            {freeDateSelection ? "등록된 회차가 없습니다. 날짜를 선택해 주세요." : "수업을 선택하면 등록된 수업일정이 표시됩니다."}
          </p>
        )}
      </div>
      <ReadonlyInfoField label={`${label} 회차`} value={sessionValue || "자동 계산"} />
    </section>
  )
}

function TransferAdjustmentMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid min-w-0 gap-1 rounded-md border bg-background px-3 py-2">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-sm font-semibold text-foreground">{value || "-"}</dd>
    </div>
  )
}

function TransferTuitionAdjustmentPanel({ adjustment }: { adjustment: TransferTuitionAdjustment }) {
  const toneClass = adjustment.settlementType === "additional_payment"
    ? "border-amber-300/60 bg-amber-50 text-amber-950 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-100"
    : adjustment.settlementType === "refund_or_carry"
      ? "border-blue-300/60 bg-blue-50 text-blue-950 dark:border-blue-900/50 dark:bg-blue-950/30 dark:text-blue-100"
      : adjustment.settlementType === "balanced"
        ? "border-emerald-300/60 bg-emerald-50 text-emerald-950 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-100"
        : adjustment.settlementType === "month_mismatch"
          ? "border-orange-300/60 bg-orange-50 text-orange-950 dark:border-orange-900/50 dark:bg-orange-950/30 dark:text-orange-100"
          : "border-muted bg-muted/35 text-muted-foreground"

  return (
    <section aria-label="수업료 정산" className="grid gap-3 rounded-md border bg-muted/20 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">수업료 정산</h3>
        <Badge variant="outline">{adjustment.settlementLabel}</Badge>
      </div>
      <dl className="grid gap-2 md:grid-cols-3">
        <TransferAdjustmentMetric label="전 종료회차" value={adjustment.fromSessionLabel} />
        <TransferAdjustmentMetric label="전 진행률" value={adjustment.fromProgressLabel} />
        <TransferAdjustmentMetric label="전 수업료" value={adjustment.fromTuitionLabel} />
        <TransferAdjustmentMetric label="후 시작회차" value={adjustment.toSessionLabel} />
        <TransferAdjustmentMetric label="후 잔여진행률" value={adjustment.toProgressLabel} />
        <TransferAdjustmentMetric label="후 수업료" value={adjustment.toTuitionLabel} />
      </dl>
      <div role="status" aria-live="polite" className={["rounded-md border px-3 py-2 text-sm", toneClass].join(" ")}>
        <p className="font-semibold">{adjustment.message}</p>
        <p className="mt-1 text-xs opacity-85">{adjustment.detail}</p>
      </div>
    </section>
  )
}

const TRANSFER_WORKFLOW_LANES = [
  {
    title: "담당선생님 요청",
    steps: [
      "전/후 선생님 타당성 논의",
      "타당하면 입학상담 책임자와 논의",
      "입학상담 책임자 승인",
      "전/후 선생님 공동 제출",
      "관리팀 전반 처리",
    ],
  },
  {
    title: "고객 요청",
    steps: [
      "입학상담 책임자와 전/후 선생님 타당성 논의",
      "전/후 선생님 공동 제출",
      "관리팀 전반 처리",
    ],
  },
] as const

const TRANSFER_VALIDATION_ITEMS = [
  "현재 실력: 객관적인 시험 점수",
  "학습태도 및 성장가능성: 선생님 의견",
  "승급 수업: 난이도 적합성",
  "동급 수업: 수업계획표 상의 진도",
  "시간표 변동 이슈",
] as const

const TRANSFER_COUNSELOR_GROUPS = [
  { label: "영어", value: "강부희, 김민경, 정보영" },
  { label: "수학 고등부", value: "양소윤" },
  { label: "수학 초중등부", value: "강정은" },
] as const

function TransferWorkflowChart() {
  const [open, setOpen] = useState(false)
  const contentId = useId()

  return (
    <section data-testid="transfer-workflow-chart" data-state={open ? "open" : "closed"} className="overflow-hidden rounded-[var(--radius-surface)] border border-border/75 bg-muted/25">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={contentId}
        onClick={() => setOpen((current) => !current)}
        className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition hover:bg-muted/45 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 motion-reduce:transition-none"
      >
        <span className="min-w-0">
          <span className="block text-sm font-semibold">전반 업무 흐름</span>
          <span className="mt-0.5 block text-xs text-muted-foreground">타당성 검토, 공동 제출, 관리팀 처리</span>
        </span>
        <ChevronDown className={["size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none", open ? "rotate-180" : ""].join(" ")} aria-hidden="true" />
      </button>
      {open && (
        <div id={contentId} className="grid gap-3 border-t border-border/70 bg-background/80 px-4 py-3.5 dark:bg-card/60">
          <div className="grid gap-3 lg:grid-cols-2">
            {TRANSFER_WORKFLOW_LANES.map((lane) => (
              <section key={lane.title} className="grid gap-2 rounded-md border border-border/60 bg-muted/20 p-3">
                <h4 className="text-sm font-semibold">{lane.title}</h4>
                <ol className="grid gap-1.5">
                  {lane.steps.map((step, index) => (
                    <li key={step} className="flex min-w-0 items-center gap-2 text-sm">
                      <span className="grid size-6 shrink-0 place-items-center rounded-full border bg-background text-xs font-semibold text-muted-foreground">{index + 1}</span>
                      <span className="min-w-0 flex-1 break-keep">{step}</span>
                    </li>
                  ))}
                </ol>
              </section>
            ))}
          </div>
          <div className="grid gap-3 lg:grid-cols-[1.35fr_1fr]">
            <section className="grid gap-2 rounded-md border bg-muted/15 p-3">
              <h4 className="text-sm font-semibold">전반 타당성 검토 사항</h4>
              <div className="flex flex-wrap gap-1.5">
                {TRANSFER_VALIDATION_ITEMS.map((item) => (
                  <Badge key={item} variant="outline" className="rounded-md bg-background">
                    {item}
                  </Badge>
                ))}
              </div>
            </section>
            <section className="grid gap-2 rounded-md border bg-muted/15 p-3">
              <h4 className="text-sm font-semibold">입학상담 책임자</h4>
              <dl className="grid gap-1.5 text-sm">
                {TRANSFER_COUNSELOR_GROUPS.map((group) => (
                  <div key={group.label} className="grid grid-cols-[5rem_1fr] gap-2">
                    <dt className="text-muted-foreground">{group.label}</dt>
                    <dd className="font-medium">{group.value}</dd>
                  </div>
                ))}
              </dl>
            </section>
          </div>
        </div>
      )}
    </section>
  )
}

function WordRetestMainExamDateField({
  label,
  value,
  onChange,
  onClear,
  classSelected,
  classScheduleItems,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  onClear: () => void
  classSelected: boolean
  classScheduleItems: WordRetestClassScheduleItem[]
}) {
  const fieldId = useId()
  const dateValue = dateInputValue(value)

  return (
    <section className="grid min-w-0 gap-1.5">
      <span id={fieldId} className="text-sm font-medium">{label}</span>
      {!classSelected ? (
        <ScheduleSelectionDependencyState fieldId={fieldId} />
      ) : (
        <div className="flex min-w-0 items-start gap-2">
          <DatePickerControl
            value={dateValue}
            onChange={onChange}
            ariaLabel={`${label} 날짜`}
            linkedDates={classScheduleItems.map((item) => ({ value: item.dateKey, label: item.label }))}
            linkedDatesLabel="수업 회차"
            restrictToLinkedDates={classScheduleItems.length > 0}
            showLinkedDates={false}
          />
          {value ? (
            <button
              type="button"
              aria-label={`${label} 지우기`}
              onClick={onClear}
              className="inline-flex size-9 shrink-0 items-center justify-center rounded-md text-muted-foreground transition hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      )}
      {classSelected && classScheduleItems.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          등록된 일정이 없어 일반 날짜를 선택할 수 있습니다.
        </p>
      ) : null}
    </section>
  )
}

function WordRetestExpectedAtField({
  value,
  onChange,
  disabled = false,
  multiStudent = false,
  error = "",
  dateTriggerRef,
  onDraftStateChange,
}: {
  value: string
  onChange: (value: string) => void
  disabled?: boolean
  multiStudent?: boolean
  error?: string
  dateTriggerRef?: Ref<HTMLButtonElement>
  onDraftStateChange?: (state: DateTimePickerDraftState) => void
}) {
  const errorId = useId()
  return (
    <div className="grid min-w-0 gap-1.5 text-sm font-medium">
      <span>응시예정일시</span>
      <DateTimePickerControl
        value={value}
        onChange={onChange}
        ariaLabel="응시예정일시"
        ariaDescribedBy={error ? errorId : undefined}
        restrictToTimeOptions
        clearAriaLabel="응시예정일시 지우기"
        dateTriggerRef={dateTriggerRef}
        onDraftStateChange={onDraftStateChange}
        disabled={disabled}
        timeOptions={WORD_RETEST_EXPECTED_RETEST_TIME_OPTIONS}
        preserveSelectedTimeOption={false}
      />
      {multiStudent ? (
        <p className="text-xs font-normal text-muted-foreground">
          저장 후 학생별로 입력해 주세요.
        </p>
      ) : null}
      {error ? (
        <p id={errorId} role="alert" className="text-xs font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  )
}

function ReadonlyInfoField({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid min-w-0 gap-1.5 text-sm font-medium">
      <span>{label}</span>
      <div className="flex h-9 min-w-0 items-center rounded-md border bg-muted/35 px-3 text-sm text-muted-foreground">
        <span className="truncate">{value || "-"}</span>
      </div>
    </div>
  )
}

function CheckField({
  label,
  checked,
  onChange,
  disabled = false,
  title,
}: {
  label: string
  checked: boolean
  onChange: (value: boolean) => void
  disabled?: boolean
  title?: string
}) {
  return (
    <label
      title={title}
      className={[
        "flex min-w-0 items-start gap-2 rounded-md border border-border/80 px-3 py-2 text-sm font-medium transition-colors motion-reduce:transition-none",
        disabled
          ? "cursor-not-allowed bg-muted/30 text-muted-foreground"
          : "cursor-pointer hover:bg-muted/40 has-[:checked]:border-primary/35 has-[:checked]:bg-primary/5",
      ].join(" ")}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-0.5 size-4 shrink-0 accent-primary"
      />
      <span className="min-w-0 whitespace-normal leading-5">{label}</span>
    </label>
  )
}

type ChecklistStatusItem = {
  label: string
  checked: boolean
}

function ChecklistStatusPill({ item, mode }: { item: ChecklistStatusItem; mode: "auto" | "manual" }) {
  return (
    <span
      className={[
        "inline-flex min-w-0 items-center gap-1.5 rounded-md border px-2 py-1",
        item.checked
          ? "border-primary/30 bg-primary/5 text-primary"
          : mode === "auto"
            ? "border-muted bg-muted/40 text-muted-foreground"
            : "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200",
      ].join(" ")}
    >
      <span className="grid size-4 shrink-0 place-items-center rounded-full border bg-background">
        {item.checked ? <Check className="size-3" /> : null}
      </span>
      <span className="min-w-0 truncate">{item.label}</span>
      <span className="shrink-0 text-xs">{item.checked ? "완료" : mode === "auto" ? "대기" : "필요"}</span>
    </span>
  )
}

function OperationChecklistSummary({
  autoItems = [],
  manualItems,
}: {
  autoItems?: ChecklistStatusItem[]
  manualItems: ChecklistStatusItem[]
}) {
  const items = [
    ...autoItems.map((item) => ({ item, mode: "auto" as const })),
    ...manualItems.map((item) => ({ item, mode: "manual" as const })),
  ]

  return (
    <section className="rounded-md border bg-background p-2.5 text-sm">
      <div className="flex flex-wrap gap-1.5">
        {items.map(({ item, mode }) => <ChecklistStatusPill key={`${mode}-${item.label}`} item={item} mode={mode} />)}
      </div>
    </section>
  )
}

function getWithdrawalWeekRange(todayKey: string) {
  return getWordRetestWeekRange(todayKey)
}

function getWithdrawalMonthRange(todayKey: string) {
  return getWordRetestMonthRange(todayKey)
}

function getWithdrawalTeacherLabel(task: OpsTask) {
  return task.withdrawal?.teacherName || "미지정"
}

function getTransferFromTeacherLabel(task: OpsTask) {
  return task.transfer?.fromTeacherName || "미지정"
}

function getTransferToTeacherLabel(task: OpsTask) {
  return task.transfer?.toTeacherName || "미지정"
}

function getWithdrawalSavedLessonHours(value: unknown) {
  // Detail reads use decimal strings; numbered-page inline state keeps numbers.
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 ? value : null
  // Missing or malformed input is not a measured zero.
  if (typeof value !== "string" || !/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(value.trim())) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function getWithdrawalSavedLessonHoursLabel(value: unknown) {
  return getWithdrawalSavedLessonHours(value) === null ? "계산된 값 없음" : String(value).trim()
}

function getWithdrawalProgressLabel(task: OpsTask) {
  const completed = getWithdrawalSavedLessonHours(task.withdrawal?.completedLessonHours)
  const total = getWithdrawalSavedLessonHours(task.withdrawal?.fourWeekLessonHours)
  if (completed === null || total === null || total <= 0) return "-"
  return `${Math.min(100, Math.round((completed / total) * 100))}%`
}

function getWithdrawalPeriodDateKeys(task: OpsTask) {
  return [
    toDateKey(task.withdrawal?.withdrawalDate),
    toDateKey(task.dueAt),
    toDateKey(task.startAt),
    toDateKey(task.createdAt),
  ].filter(Boolean)
}

function matchesWithdrawalPeriodFilter(
  task: OpsTask,
  periodFilter: WithdrawalPeriodFilter,
  todayKey: string,
  customStartDate: string,
  customEndDate: string,
) {
  if (periodFilter === "all") return true
  const dateKeys = getWithdrawalPeriodDateKeys(task)
  if (dateKeys.length === 0) return false

  if (periodFilter === "today") return dateKeys.some((dateKey) => dateKey === todayKey)
  if (periodFilter === "week") {
    const range = getWithdrawalWeekRange(todayKey)
    return dateKeys.some((dateKey) => isDateKeyInRange(dateKey, range.start, range.end))
  }
  if (periodFilter === "month") {
    const range = getWithdrawalMonthRange(todayKey)
    return dateKeys.some((dateKey) => isDateKeyInRange(dateKey, range.start, range.end))
  }

  const startDateKey = toDateKey(customStartDate)
  const endDateKey = toDateKey(customEndDate)
  if (!startDateKey && !endDateKey) return true
  return dateKeys.some((dateKey) => isDateKeyInRange(dateKey, startDateKey, endDateKey))
}

function getTransferPeriodDateKeys(task: OpsTask) {
  return [
    toDateKey(task.transfer?.fromClassEndDate),
    toDateKey(task.transfer?.toClassStartDate),
    toDateKey(task.dueAt),
    toDateKey(task.startAt),
    toDateKey(task.createdAt),
  ].filter(Boolean)
}

function matchesTransferPeriodFilter(
  task: OpsTask,
  periodFilter: WithdrawalPeriodFilter,
  todayKey: string,
  customStartDate: string,
  customEndDate: string,
) {
  if (periodFilter === "all") return true
  const dateKeys = getTransferPeriodDateKeys(task)
  if (dateKeys.length === 0) return false

  if (periodFilter === "today") return dateKeys.some((dateKey) => dateKey === todayKey)
  if (periodFilter === "week") {
    const range = getWithdrawalWeekRange(todayKey)
    return dateKeys.some((dateKey) => isDateKeyInRange(dateKey, range.start, range.end))
  }
  if (periodFilter === "month") {
    const range = getWithdrawalMonthRange(todayKey)
    return dateKeys.some((dateKey) => isDateKeyInRange(dateKey, range.start, range.end))
  }

  const startDateKey = toDateKey(customStartDate)
  const endDateKey = toDateKey(customEndDate)
  if (!startDateKey && !endDateKey) return true
  return dateKeys.some((dateKey) => isDateKeyInRange(dateKey, startDateKey, endDateKey))
}


function getWithdrawalTableValue(task: OpsTask, columnKey: WithdrawalTableColumnKey) {
  if (columnKey !== "action" && task.displayValues?.[columnKey] !== undefined) {
    return task.displayValues[columnKey]
  }
  const withdrawal = task.withdrawal || {}
  switch (columnKey) {
    case "status":
      return getWithdrawalWorkflowStatusLabel(task.status)
    case "subject":
      return task.subject || "-"
    case "teacher":
      return getWithdrawalTeacherLabel(task)
    case "className":
      return task.className || "-"
    case "student":
      return task.studentName || "-"
    case "withdrawalDate":
      return dateOnlyLabel(withdrawal.withdrawalDate)
    case "withdrawalSession":
      return withdrawal.withdrawalSession || "-"
    case "completedLessonHours":
      return withdrawal.completedLessonHours || "-"
    case "fourWeekLessonHours":
      return withdrawal.fourWeekLessonHours || "-"
    case "progress":
      return getWithdrawalProgressLabel(task)
    case "customerReason":
      return withdrawal.customerReason || "-"
    case "teacherOpinion":
      return withdrawal.teacherOpinion || "-"
    case "undistributedTextbooks":
      return withdrawal.undistributedTextbooks || "-"
    case "operationsChecklist":
      return getWithdrawalOperationsChecklistValue(withdrawal)
    case "action":
      return ""
    default:
      return "-"
  }
}

function getRegistrationVisitConsultationLabel(task: OpsTask) {
  const registration = task.registration || {}
  return [
    dateLabel(registration.visitConsultationAt || ""),
    registration.visitConsultationPlace,
  ].filter((value) => value && value !== "-").join(" · ") || "-"
}


function getTransferTableValue(task: OpsTask, columnKey: TransferTableColumnKey) {
  if (columnKey !== "action" && task.displayValues?.[columnKey] !== undefined) {
    return task.displayValues[columnKey]
  }
  const transfer = task.transfer || {}
  switch (columnKey) {
    case "status":
      return getWithdrawalWorkflowStatusLabel(task.status)
    case "subject":
      return task.subject || "-"
    case "fromTeacher":
      return getTransferFromTeacherLabel(task)
    case "fromClassName":
      return transfer.fromClassName || "-"
    case "student":
      return task.studentName || "-"
    case "transferReason":
      return transfer.transferReason || "-"
    case "fromUndistributedTextbooks":
      return transfer.fromUndistributedTextbooks || "-"
    case "fromClassEndDate":
      return dateOnlyLabel(transfer.fromClassEndDate)
    case "fromClassEndSession":
      return transfer.fromClassEndSession || "-"
    case "toTeacher":
      return getTransferToTeacherLabel(task)
    case "toClassName":
      return transfer.toClassName || task.className || "-"
    case "toClassStartDate":
      return dateOnlyLabel(transfer.toClassStartDate)
    case "toClassStartSession":
      return transfer.toClassStartSession || "-"
    case "toUndistributedTextbooks":
      return transfer.toUndistributedTextbooks || "-"
    case "operationsChecklist":
      return getTransferOperationsChecklistValue(transfer)
    case "action":
      return ""
    default:
      return "-"
  }
}

function getWithdrawalFilterValue(task: OpsTask, columnKey: "subject" | "teacher" | "className" | "student") {
  return getWithdrawalTableValue(task, columnKey)
}

function getTransferFilterValue(task: OpsTask, columnKey: "subject" | "fromTeacher" | "fromClassName" | "student") {
  return getTransferTableValue(task, columnKey)
}

function buildWithdrawalSelectFilterOptions(
  tasks: OpsTask[],
  resolveOption: (task: OpsTask) => { value: string; label: string },
): TaskListboxOption[] {
  const optionsByValue = new Map<string, { value: string; label: string; count: number }>()
  tasks.forEach((task) => {
    const option = resolveOption(task)
    if (!option.value || !option.label || option.label === "-") return
    const current = optionsByValue.get(option.value)
    if (current) {
      current.count = (current.count ?? 0) + 1
      return
    }
    optionsByValue.set(option.value, { ...option, count: 1 })
  })

  return [...optionsByValue.values()]
    .sort((left, right) => left.label.localeCompare(right.label, "ko", { numeric: true }))
    .map((option) => ({ value: option.value, label: `${option.label}${option.count ? ` ${option.count}` : ""}` }))
}


function matchesWithdrawalSelectionFilters(
  task: OpsTask,
  selectedSubjectFilter: string,
  selectedTeacherFilter: string,
) {
  if (selectedSubjectFilter !== "all" && getWithdrawalFilterValue(task, "subject") !== selectedSubjectFilter) return false
  if (selectedTeacherFilter !== "all" && getWithdrawalFilterValue(task, "teacher") !== selectedTeacherFilter) return false
  return true
}


function WithdrawalFilterSelect({
  label,
  value,
  allLabel,
  includeAll = true,
  options,
  onChange,
  onOpen,
}: {
  label: string
  value: string
  allLabel: string
  includeAll?: boolean
  options: TaskListboxOption[]
  onChange: (value: string) => void
  onOpen?: () => void
}) {
  // These operation facets use their display names as values. A missing
  // aggregate must not relabel an active condition as "전체".
  const id = useId()
  const displayedOptions = includeAll && value !== "all" && !options.some((option) => option.value === value)
    ? [{ value, label: value }, ...options]
    : options
  const selectedLabel = value === "all" ? allLabel : displayedOptions.find((option) => option.value === value)?.label || allLabel
  return (
    <div className={includeAll ? DATA_TABLE_FILTER_FIELD_CLASS_NAME : "min-w-0"}>
      {includeAll ? <Label htmlFor={id} className="text-xs font-medium text-muted-foreground">{label.replace(/ 필터$/, "")}</Label> : null}
      <Select value={value} onValueChange={onChange} onOpenChange={(open) => { if (open) onOpen?.() }}>
        <SelectTrigger id={id} aria-label={label} className={includeAll ? "w-full" : "w-full min-w-0 data-[size=default]:h-11 sm:data-[size=default]:h-9"}>
          <SelectValue>{selectedLabel}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {includeAll ? <SelectItem value="all">{allLabel}</SelectItem> : null}
          {displayedOptions.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  )
}

function WithdrawalPeriodFilterBar({
  enabled,
  value,
  startDate,
  endDate,
  onChange,
  onStartDateChange,
  onEndDateChange,
  labelPrefix = "퇴원",
  facets,
  reset,
}: {
  enabled: boolean
  value: WithdrawalPeriodFilter
  startDate: string
  endDate: string
  onChange: (value: WithdrawalPeriodFilter) => void
  onStartDateChange: (value: string) => void
  onEndDateChange: (value: string) => void
  labelPrefix?: string
  facets: ReactNode
  reset: ReactNode
}) {
  const dateError = getOpsTaskPeriodDraftError(startDate, endDate)
  return (
    <div className="grid min-w-0 gap-2" aria-label={enabled ? `${labelPrefix} 기간 필터` : undefined}>
      <DataTableFilters aria-label={`${labelPrefix} 선택 필터`} data-ops-condition-facets="">
        {facets}
        {enabled ? <fieldset className="col-span-full grid min-w-0 gap-1.5" aria-label="기간">
          <legend className="mb-1.5 text-xs font-medium text-muted-foreground">기간</legend>
          <div data-ops-period-buttons="" className="flex min-w-0 flex-wrap items-center gap-1">
          {WITHDRAWAL_PERIOD_FILTERS.map((filter) => (
            <Button key={filter.key} type="button" size="form" variant={value === filter.key ? "secondary" : "ghost"}
              aria-pressed={value === filter.key} aria-label={`${filter.label} ${labelPrefix} 보기`}
              onClick={() => onChange(filter.key)}>
              {filter.label}
            </Button>
          ))}
          </div>
        </fieldset> : null}
        {reset}
      </DataTableFilters>
      {enabled && value === "custom" ? (
        <div data-ops-custom-dates="" className="grid min-w-0 gap-2 sm:max-w-sm sm:grid-cols-2">
          <DatePickerControl
            value={startDate}
            onChange={onStartDateChange}
            placeholder="시작일"
            ariaLabel={`${labelPrefix} 기간 시작일`}
          />
          <DatePickerControl
            value={endDate}
            onChange={onEndDateChange}
            placeholder="종료일"
            ariaLabel={`${labelPrefix} 기간 종료일`}
          />
          {dateError ? <p role="alert" className="col-span-full text-sm text-destructive">{dateError}</p> : !startDate || !endDate ? (
            <p className="col-span-full text-xs text-muted-foreground">시작일과 종료일을 모두 선택하면 적용돼요.</p>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

function WithdrawalResizableHeaderCell({
  column,
  sort,
  onHeaderSelect,
  onResizeStart,
}: {
  column: (typeof WITHDRAWAL_TABLE_COLUMNS)[number]
  sort: WithdrawalTableSort
  onHeaderSelect: (columnKey: WithdrawalTableColumnKey) => void
  onResizeStart: (key: WithdrawalTableColumnKey, event: ReactPointerEvent<HTMLButtonElement>) => void
}) {
  const { columnKey, label, align } = column
  const isActiveSort = sort?.columnKey === columnKey
  const SortIcon = isActiveSort ? (sort.direction === "asc" ? ArrowUp : ArrowDown) : ChevronsUpDown
  const sortable = columnKey !== "action"
  const ariaSort = !isActiveSort ? "none" : sort.direction === "asc" ? "ascending" : "descending"

  return (
    <div
      role="columnheader"
      aria-sort={ariaSort}
      className={["relative min-w-0 border-r px-2 py-2 last:border-r-0", align === "right" ? "text-right" : ""].join(" ")}
    >
      <button
        type="button"
        disabled={!sortable}
        aria-label={`${label} 정렬`}
        onClick={() => onHeaderSelect(columnKey)}
        className={[
          "flex w-full min-w-0 items-center gap-1 text-left text-xs font-medium text-muted-foreground hover:text-foreground disabled:pointer-events-none disabled:opacity-60",
          align === "right" ? "justify-end text-right" : "",
        ].join(" ")}
      >
        <span className="truncate">{label}</span>
        {sortable ? <SortIcon className="size-3.5 shrink-0" aria-hidden="true" /> : null}
      </button>
      <button
        type="button"
        aria-label={`${label} 열 너비 조절`}
        onPointerDown={(event) => onResizeStart(columnKey, event)}
        className="absolute -right-1 top-1/2 h-5 w-2 -translate-y-1/2 cursor-col-resize rounded-full hover:bg-primary/25 focus-visible:bg-primary/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
    </div>
  )
}

function TransferResizableHeaderCell({
  column,
  sort,
  onHeaderSelect,
  onResizeStart,
}: {
  column: (typeof TRANSFER_TABLE_COLUMNS)[number]
  sort: TransferTableSort
  onHeaderSelect: (columnKey: TransferTableColumnKey) => void
  onResizeStart: (key: TransferTableColumnKey, event: ReactPointerEvent<HTMLButtonElement>) => void
}) {
  const { columnKey, label, align } = column
  const isActiveSort = sort?.columnKey === columnKey
  const SortIcon = isActiveSort ? (sort.direction === "asc" ? ArrowUp : ArrowDown) : ChevronsUpDown
  const sortable = columnKey !== "action"
  const ariaSort = !isActiveSort ? "none" : sort.direction === "asc" ? "ascending" : "descending"

  return (
    <div
      role="columnheader"
      aria-sort={ariaSort}
      className={["relative min-w-0 border-r px-2 py-2 last:border-r-0", align === "right" ? "text-right" : ""].join(" ")}
    >
      <button
        type="button"
        disabled={!sortable}
        aria-label={`${label} 정렬`}
        onClick={() => onHeaderSelect(columnKey)}
        className={[
          "flex w-full min-w-0 items-center gap-1 text-left text-xs font-medium text-muted-foreground hover:text-foreground disabled:pointer-events-none disabled:opacity-60",
          align === "right" ? "justify-end text-right" : "",
        ].join(" ")}
      >
        <span className="truncate">{label}</span>
        {sortable ? <SortIcon className="size-3.5 shrink-0" aria-hidden="true" /> : null}
      </button>
      <button
        type="button"
        aria-label={`${label} 열 너비 조절`}
        onPointerDown={(event) => onResizeStart(columnKey, event)}
        className="absolute -right-1 top-1/2 h-5 w-2 -translate-y-1/2 cursor-col-resize rounded-full hover:bg-primary/25 focus-visible:bg-primary/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
    </div>
  )
}


function WithdrawalDataCell({
  value,
  children,
  align = "left",
  onOpenDetail,
  detailAriaLabel,
  className = "",
}: {
  value: string
  children?: ReactNode
  align?: "left" | "right"
  onOpenDetail?: () => void
  detailAriaLabel?: string
  className?: string
}) {
  const content = children || <span className="block whitespace-normal break-words" title={value}>{value}</span>
  return (
    <div role="cell" className={["min-w-0 border-r px-2 py-2 text-sm last:border-r-0", align === "right" ? "text-right" : "", className].join(" ")}>
      {onOpenDetail ? (
        <button
          type="button"
          aria-label={detailAriaLabel || `${value || "항목"} 상세 열기`}
          title={value}
          onClick={onOpenDetail}
          className={["block w-full min-w-0 text-left outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring", align === "right" ? "text-right" : ""].join(" ")}
        >
          {content}
        </button>
      ) : (
        content
      )}
    </div>
  )
}

function getWithdrawalTaskDetailAriaLabel(task: OpsTask) {
  const withdrawal = task.withdrawal || {}
  const detailContext = [
    task.title,
    task.studentName,
    task.className,
    dateOnlyLabel(withdrawal.withdrawalDate),
  ].filter((item) => item && item !== "-")
  return `${detailContext.join(" · ") || "퇴원"} 퇴원 상세 열기`
}

function getTransferTaskDetailAriaLabel(task: OpsTask) {
  const transfer = task.transfer || {}
  const classFlow = [transfer.fromClassName, transfer.toClassName || task.className].filter(Boolean).join(" → ")
  const dateFlow = [dateOnlyLabel(transfer.fromClassEndDate), dateOnlyLabel(transfer.toClassStartDate)]
    .filter((item) => item && item !== "-")
    .join(" → ")
  const detailContext = [
    task.title,
    task.studentName,
    classFlow,
    dateFlow,
  ].filter(Boolean)
  return `${detailContext.join(" · ") || "전반"} 전반 상세 열기`
}

function getWithdrawalMobileNextActionLabel(task: OpsTask, completionBlockers: string[]) {
  const nextAction = getNextTaskStatusAction(task)
  if (!nextAction) return ""
  if (nextAction.status === "done" && completionBlockers.length > 0) {
    return getCompletionBlockerActionLabel(completionBlockers)
  }
  return nextAction.label
}

function getRegistrationMobileSectionData(task: OpsTask, registration: OpsTask["registration"] = {}) {
  return {
    ...(registration || {}),
    classId: task.classId,
    className: task.className,
    textbookId: task.textbookId,
    textbookTitle: task.textbookTitle,
  }
}


function WithdrawalDataTable({
  tasks,
  commonReadOnly = false,
  todayKey,
  loading,
  readError = false,
  onOpen,
  onEdit,
  onStatusChange,
  onChecklistChange,
  canManageWorkflow = true,
  statusActionDisabled = false,
  onCreate,
  emptyLabel = "퇴원 신청 없음",
  emptyActionLabel = "퇴원 신청",
  showEmptyAction = true,
  completionBlockersByTaskId = EMPTY_COMPLETION_BLOCKERS_BY_TASK_ID,
  serverPaged = false,
  serverFilterOptions,
  onFilterOpen,
  statsFeedback,
  toolbarActions,
  searchRef,
  onPageControlsChange,
  initialControls = EMPTY_OPERATION_TABLE_PAGE_CONTROLS,
  showHistoryPeriod = false,
}: {
  commonReadOnly?: boolean
  tasks: OpsTask[]
  todayKey: string
  loading: boolean
  readError?: boolean
  onOpen: (task: OpsTask) => void
  onEdit: (task: OpsTask, blockers?: string[]) => void
  onStatusChange: (task: OpsTask, status: OpsTaskStatus) => void
  onChecklistChange: (task: OpsTask, field: WithdrawalChecklistField, checked: boolean) => void
  canManageWorkflow?: boolean
  statusActionDisabled?: boolean
  onCreate: () => void
  emptyLabel?: string
  emptyActionLabel?: string
  showEmptyAction?: boolean
  completionBlockersByTaskId?: OperationCompletionBlockerMap
  serverPaged?: boolean
  serverFilterOptions?: { subject: TodoFilterOption[]; teacher: TodoFilterOption[] }
  onFilterOpen?: () => void
  statsFeedback?: ReactNode
  toolbarActions?: ReactNode
  searchRef?: Ref<HTMLInputElement>
  onPageControlsChange?: (controls: OperationTablePageControls) => void
  showHistoryPeriod?: boolean
  initialControls?: OperationTablePageControls
}) {
  const safeInitialControls = sanitizeOperationalCommonControls("withdrawal", initialControls, commonReadOnly)
  const [columnWidths, setColumnWidths] = useState<Record<WithdrawalTableColumnKey, number>>(WITHDRAWAL_TABLE_COLUMN_WIDTHS)
  const [withdrawalTableSort, setWithdrawalTableSort] = useState<WithdrawalTableSort>(() => safeInitialControls.sortColumn && safeInitialControls.sortDirection ? { columnKey: safeInitialControls.sortColumn as WithdrawalTableColumnKey, direction: safeInitialControls.sortDirection } : null)
  const [filterColumnKey, setFilterColumnKey] = useState<WithdrawalTableColumnKey>((safeInitialControls.filterColumn || "student") as WithdrawalTableColumnKey)
  const [filterValue, setFilterValue] = useState(safeInitialControls.search)
  const [selectedSubjectFilter, setSelectedSubjectFilter] = useState(safeInitialControls.subject || "all")
  const [selectedTeacherFilter, setSelectedTeacherFilter] = useState(safeInitialControls.teacher || "all")
  const [withdrawalPeriodFilter, setWithdrawalPeriodFilter] = useState<WithdrawalPeriodFilter>(safeInitialControls.period)
  const [withdrawalPeriodStartDate, setWithdrawalPeriodStartDate] = useState(safeInitialControls.dateFrom || "")
  const [withdrawalPeriodEndDate, setWithdrawalPeriodEndDate] = useState(safeInitialControls.dateTo || "")
  const { isColumnVisible, columnSettingsControl } = useDataTableColumns("tips:withdrawal:columns", WITHDRAWAL_COLUMN_SETTINGS.filter(column => !commonReadOnly || isOperationalCommonColumn("withdrawal", column.id)))
  const visibleColumns = [...WITHDRAWAL_TABLE_COLUMNS].sort((a, b) => (a.columnKey === "student" ? -1 : b.columnKey === "student" ? 1 : 0)).filter((column) => isColumnVisible(column.columnKey) && (!commonReadOnly || isOperationalCommonColumn("withdrawal", column.columnKey)))
  const gridTemplateColumns = getWithdrawalTableGridTemplate(columnWidths, visibleColumns)
  const gridTemplateStyle = { "--withdrawal-grid-template": gridTemplateColumns } as CSSProperties
  const filterColumn = WITHDRAWAL_TABLE_COLUMNS.find((column) => column.columnKey === filterColumnKey) || WITHDRAWAL_TABLE_COLUMNS[3]

  const subjectFilterOptions = useMemo(() => (
    serverPaged && serverFilterOptions
      ? serverFilterOptions.subject.map((option) => ({ value: option.value, label: `${option.label}${option.count ? ` ${option.count}` : ""}` }))
      : buildWithdrawalSelectFilterOptions(tasks, (task) => ({
      value: getWithdrawalFilterValue(task, "subject"),
      label: getWithdrawalFilterValue(task, "subject"),
    }))
  ), [serverFilterOptions, serverPaged, tasks])
  const teacherFilterSourceTasks = useMemo(() => (
    selectedSubjectFilter === "all" ? tasks : tasks.filter((task) => getWithdrawalFilterValue(task, "subject") === selectedSubjectFilter)
  ), [selectedSubjectFilter, tasks])
  const teacherFilterOptions = useMemo(() => (
    serverPaged && serverFilterOptions
      ? serverFilterOptions.teacher.map((option) => ({ value: option.value, label: `${option.label}${option.count ? ` ${option.count}` : ""}` }))
      : buildWithdrawalSelectFilterOptions(teacherFilterSourceTasks, (task) => ({
      value: getWithdrawalFilterValue(task, "teacher"),
      label: getWithdrawalFilterValue(task, "teacher"),
    }))
  ), [serverFilterOptions, serverPaged, teacherFilterSourceTasks])

  const visibleWithdrawalTasks = useMemo(() => {
    if (serverPaged) return tasks
    const selectionFilteredTasks = tasks
      .filter((task) => matchesWithdrawalSelectionFilters(task, selectedSubjectFilter, selectedTeacherFilter))
      .filter((task) => !showHistoryPeriod || matchesWithdrawalPeriodFilter(task, withdrawalPeriodFilter, todayKey, withdrawalPeriodStartDate, withdrawalPeriodEndDate))
    const normalizedFilter = filterValue.trim().toLocaleLowerCase("ko")
    const nextTasks = normalizedFilter
      ? selectionFilteredTasks.filter((task) => getWithdrawalTableValue(task, filterColumnKey).toLocaleLowerCase("ko").includes(normalizedFilter))
      : [...selectionFilteredTasks]

    if (withdrawalTableSort) {
      nextTasks.sort((left, right) => {
        const leftValue = getWithdrawalTableValue(left, withdrawalTableSort.columnKey)
        const rightValue = getWithdrawalTableValue(right, withdrawalTableSort.columnKey)
        const result = leftValue.localeCompare(rightValue, "ko", { numeric: true })
        return withdrawalTableSort.direction === "asc" ? result : -result
      })
    }

    return nextTasks
  }, [
    filterColumnKey,
    filterValue,
    selectedSubjectFilter,
    selectedTeacherFilter,
    showHistoryPeriod,
    tasks,
    todayKey,
    withdrawalPeriodEndDate,
    withdrawalPeriodFilter,
    withdrawalPeriodStartDate,
    withdrawalTableSort,
    serverPaged,
  ])

  useEffect(() => {
    onPageControlsChange?.({
      search: filterValue,
      subject: selectedSubjectFilter === "all" ? null : selectedSubjectFilter,
      teacher: selectedTeacherFilter === "all" ? null : selectedTeacherFilter,
      period: withdrawalPeriodFilter,
      dateFrom: withdrawalPeriodStartDate || null,
      dateTo: withdrawalPeriodEndDate || null,
      filterColumn: filterValue.trim() ? filterColumnKey : null,
      sortColumn: withdrawalTableSort?.columnKey || null,
      sortDirection: withdrawalTableSort?.direction || null,
    })
  }, [filterColumnKey, filterValue, onPageControlsChange, selectedSubjectFilter, selectedTeacherFilter, withdrawalPeriodEndDate, withdrawalPeriodFilter, withdrawalPeriodStartDate, withdrawalTableSort])

  function handleHeaderSelect(columnKey: WithdrawalTableColumnKey) {
    if (columnKey === "action") return
    setWithdrawalTableSort((current) => {
      if (!current || current.columnKey !== columnKey) return { columnKey, direction: "asc" }
      if (current.direction === "asc") return { columnKey, direction: "desc" }
      return null
    })
  }

  function startColumnResize(key: WithdrawalTableColumnKey, event: ReactPointerEvent<HTMLButtonElement>) {
    event.preventDefault()
    const startX = event.clientX
    const startWidth = columnWidths[key]

    function handlePointerMove(moveEvent: PointerEvent) {
      const nextWidth = Math.max(WITHDRAWAL_TABLE_COLUMN_MIN_WIDTHS[key], startWidth + moveEvent.clientX - startX)
      setColumnWidths((current) => ({ ...current, [key]: nextWidth }))
    }

    function handlePointerUp() {
      window.removeEventListener("pointermove", handlePointerMove)
      window.removeEventListener("pointerup", handlePointerUp)
    }

    window.addEventListener("pointermove", handlePointerMove)
    window.addEventListener("pointerup", handlePointerUp)
  }

  const canReset = Boolean(filterValue || filterColumnKey !== "student" || selectedSubjectFilter !== "all" ||
    selectedTeacherFilter !== "all" || (showHistoryPeriod && withdrawalPeriodFilter !== "week"))
  const resetFilters = () => {
    setFilterValue("")
    setFilterColumnKey("student")
    setSelectedSubjectFilter("all")
    setSelectedTeacherFilter("all")
    if (showHistoryPeriod) setWithdrawalPeriodFilter("week")
  }

  return (
    <div className={DATA_TABLE_LAYOUT_CLASS_NAME}>
      <DataTableWorkspaceToolbar aria-label="퇴원 전체 필터"
        actions={<>{statsFeedback}{columnSettingsControl}{toolbarActions}</>}
        search={
        <div className="grid min-w-0 grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)] items-center gap-2 sm:grid-cols-[minmax(0,9rem)_minmax(0,1fr)]">
          <WithdrawalFilterSelect label="퇴원 검색 범위" includeAll={false} value={filterColumnKey} allLabel="학생" options={WITHDRAWAL_TABLE_COLUMNS.filter(column => column.columnKey !== "action" && (!commonReadOnly || isOperationalCommonColumn("withdrawal", column.columnKey))).map(column => ({ value: column.columnKey, label: column.label }))} onChange={value => setFilterColumnKey(value as WithdrawalTableColumnKey)} />
          <DataTableSearchField ref={searchRef} value={filterValue} onValueChange={setFilterValue} label="퇴원 검색" placeholder={`${filterColumn.label} 검색`} />
        </div>
        }
        filters={
        <DataTableFilterPanel stableHeight label="퇴원 검색 조건" onReset={resetFilters} canReset={canReset} activeFilters={[
          ...(filterValue ? [{label: "검색", value: filterValue}] : []),
          ...(filterColumnKey !== "student" ? [{label: "검색 범위", value: filterColumn.label}] : []),
          ...(selectedSubjectFilter !== "all" ? [{label: "과목", value: selectedSubjectFilter}] : []),
          ...(selectedTeacherFilter !== "all" ? [{label: "선생님", value: selectedTeacherFilter}] : []),
          ...(showHistoryPeriod && withdrawalPeriodFilter !== "all" ? [{label: "기간", value: WITHDRAWAL_PERIOD_FILTERS.find(item => item.key === withdrawalPeriodFilter)?.label || "기간"}] : []),
        ]}>
          <WithdrawalPeriodFilterBar
            enabled={showHistoryPeriod}
            labelPrefix="퇴원"
            value={withdrawalPeriodFilter}
            startDate={withdrawalPeriodStartDate}
            endDate={withdrawalPeriodEndDate}
            onChange={setWithdrawalPeriodFilter}
            onStartDateChange={setWithdrawalPeriodStartDate}
            onEndDateChange={setWithdrawalPeriodEndDate}
            facets={<>
            <WithdrawalFilterSelect label="과목 필터" value={selectedSubjectFilter} allLabel="과목 전체"
              options={subjectFilterOptions} onOpen={onFilterOpen} onChange={(value) => {
                setSelectedSubjectFilter(value)
                setSelectedTeacherFilter("all")
              }} />
            <WithdrawalFilterSelect label="선생님 필터" value={selectedTeacherFilter} allLabel="선생님 전체"
              options={teacherFilterOptions} onOpen={onFilterOpen} onChange={setSelectedTeacherFilter} />
            </>}
            reset={<Button type="button" variant="ghost" size="form" className="hidden md:inline-flex" onClick={resetFilters} disabled={!canReset}>조건 초기화</Button>}
          />
        </DataTableFilterPanel>
        }
      />
      <div data-testid="withdrawal-mobile-task-list" className="grid gap-2 p-3 md:hidden" aria-label="퇴원 모바일 목록">
        {loading ? (
          <OpsListLoadingCards />
        ) : readError && tasks.length === 0 ? null : visibleWithdrawalTasks.length === 0 ? (
          <div className="grid gap-3 px-3 py-10 text-center text-sm text-muted-foreground">
            <span>{showHistoryPeriod && withdrawalPeriodFilter !== "all" ? "조회 조건에 맞는 신청이 없어요. 이전 신청은 전체 기간에서 확인할 수 있어요." : tasks.length === 0 ? emptyLabel : "표시할 퇴원 신청이 없습니다."}</span>
            {showHistoryPeriod && withdrawalPeriodFilter !== "all" ? <div><Button type="button" variant="outline" size="form" onClick={() => setWithdrawalPeriodFilter("all")}>전체 기간 보기</Button></div> : null}
            {tasks.length === 0 && showEmptyAction ? (
              <span>
                <Button type="button" size="sm" onClick={onCreate}>
                  <Plus className="size-4" />
                  {emptyActionLabel}
                </Button>
              </span>
            ) : null}
          </div>
        ) : visibleWithdrawalTasks.map((task) => {
          const withdrawal = task.withdrawal || {}
          const completionBlockers = completionBlockersByTaskId.get(task.id) || EMPTY_COMPLETION_BLOCKERS
          const nextAction = getNextTaskStatusAction(task)
          const canRunStatusAction = canManageWorkflow && Boolean(nextAction)
          const nextActionBlocked = nextAction?.status === "done" && completionBlockers.length > 0
          const mobileNextActionLabel = getWithdrawalMobileNextActionLabel(task, completionBlockers)
          const canEditChecklist = canManageWorkflow && (canEditTaskDetails(task) || task.status === "done")
          const progress = getWithdrawalProgressLabel(task)
          const detailAriaLabel = getWithdrawalTaskDetailAriaLabel(task)

          return (
            <article key={task.id} className={cn(DATA_TABLE_MOBILE_ITEM_CLASS_NAME, "grid gap-3")} aria-label={`${task.title} 퇴원 신청`}>
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                <WithdrawalWorkflowStatusBadge status={task.status} />
                <Badge variant="outline">{task.subject || "과목 미정"}</Badge>
                <Badge variant="secondary">{withdrawal.teacherName || task.assigneeLabel || "선생님 미정"}</Badge>
              </div>
              <div className="min-w-0">
                <div className="break-words text-sm font-semibold text-foreground">{task.studentName || "학생 미정"}</div>
                <div className="break-words text-sm text-muted-foreground">{task.className || task.title}</div>
              </div>
              <dl className="grid gap-2 text-xs">
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-md bg-muted/35 px-2 py-1.5">
                    <dt className="text-muted-foreground">퇴원일</dt>
                    <dd className="mt-0.5 truncate font-medium">{dateOnlyLabel(withdrawal.withdrawalDate)}</dd>
                  </div>
                  <div className="rounded-md bg-muted/35 px-2 py-1.5">
                    <dt className="text-muted-foreground">퇴원회차</dt>
                    <dd className="mt-0.5 truncate font-medium">{withdrawal.withdrawalSession || "미정"}</dd>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-md bg-muted/35 px-2 py-1.5">
                    <dt className="text-muted-foreground">진행 수업시수</dt>
                    <dd className="mt-0.5 truncate font-medium">{getWithdrawalSavedLessonHoursLabel(withdrawal.completedLessonHours)}</dd>
                  </div>
                  <div className="rounded-md bg-muted/35 px-2 py-1.5">
                    <dt className="text-muted-foreground">수업진행률</dt>
                    <dd className="mt-0.5 truncate font-medium">{progress === "-" ? "계산된 값 없음" : progress}</dd>
                  </div>
                </div>
                <div className="rounded-md bg-muted/35 px-2 py-1.5">
                  <dt className="text-muted-foreground">처리 확인</dt>
                  <dd className="mt-1">
                    <WithdrawalOperationsChecklistChips
                      withdrawal={withdrawal}
                      editable={canEditChecklist}
                      editableFields={task.status === "done" ? ["feeProcessed", "textbookFeeProcessed"] : undefined}
                      disabled={statusActionDisabled}
                      onChange={(field, checked) => onChecklistChange(task, field, checked)}
                    />
                  </dd>
                </div>
                {withdrawal.customerReason || withdrawal.teacherOpinion ? (
                  <div className="rounded-md bg-muted/35 px-2 py-1.5">
                    <dt className="text-muted-foreground">퇴원 메모</dt>
                    <dd className="mt-0.5 line-clamp-2 font-medium">
                      {[withdrawal.customerReason, withdrawal.teacherOpinion].filter(Boolean).join(" · ")}
                    </dd>
                  </div>
                ) : null}
              </dl>
              <div className="flex flex-wrap justify-end gap-1.5 border-t pt-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label={detailAriaLabel}
                  onClick={() => onOpen(task)}
                >
                  상세
                </Button>
                {canRunStatusAction && nextAction ? (
                  <Button
                    type="button"
                    variant={nextActionBlocked ? "outline" : "default"}
                    size="sm"
                    aria-label={`${task.title}: ${mobileNextActionLabel}`}
                    title={nextActionBlocked ? `${completionBlockers.join(", ")} 연결 필요` : undefined}
                    onClick={() => {
                      if (nextActionBlocked) {
                        onEdit(task, completionBlockers)
                        return
                      }
                      onStatusChange(task, nextAction.status)
                    }}
                    disabled={statusActionDisabled}
                  >
                    {mobileNextActionLabel}
                  </Button>
                ) : null}
                {canManageWorkflow && canEditTaskDetails(task) ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label={`${task.title} 수정`}
                    onClick={() => onEdit(task)}
                    disabled={statusActionDisabled}
                  >
                    수정
                  </Button>
                ) : null}
              </div>
            </article>
          )
        })}
      </div>
      <div className="hidden w-full overflow-x-auto md:block" role="table" aria-label="퇴원 신청 데이터테이블">
        <div
          role="row"
          className="grid min-w-full border-b bg-muted/45 text-xs [grid-template-columns:var(--withdrawal-grid-template)]"
          style={gridTemplateStyle}
        >
          {visibleColumns.map((column) => (
            <WithdrawalResizableHeaderCell
              key={column.columnKey}
              column={column}
              sort={withdrawalTableSort}
              onHeaderSelect={handleHeaderSelect}
              onResizeStart={startColumnResize}
            />
          ))}
        </div>
        {loading ? (
          <OpsListLoadingRows columnCount={visibleColumns.length} style={gridTemplateStyle} rowClassName="min-w-full [grid-template-columns:var(--withdrawal-grid-template)]" />
        ) : readError && tasks.length === 0 ? null : visibleWithdrawalTasks.length === 0 ? (
          <div className="grid gap-3 px-4 py-12 text-center text-sm text-muted-foreground">
            <span>{showHistoryPeriod && withdrawalPeriodFilter !== "all" ? "조회 조건에 맞는 신청이 없어요. 이전 신청은 전체 기간에서 확인할 수 있어요." : tasks.length === 0 ? emptyLabel : "표시할 퇴원 신청이 없습니다."}</span>
            {showHistoryPeriod && withdrawalPeriodFilter !== "all" ? <div><Button type="button" variant="outline" size="form" onClick={() => setWithdrawalPeriodFilter("all")}>전체 기간 보기</Button></div> : null}
            {tasks.length === 0 && showEmptyAction ? (
              <span>
                <Button type="button" size="sm" onClick={onCreate}>
                  <Plus className="size-4" />
                  {emptyActionLabel}
                </Button>
              </span>
            ) : null}
          </div>
        ) : visibleWithdrawalTasks.map((task) => {
          const nextAction = getNextTaskStatusAction(task)
          const canRunStatusAction = canManageWorkflow && Boolean(nextAction)
          const completionBlockers = completionBlockersByTaskId.get(task.id) || EMPTY_COMPLETION_BLOCKERS
          const nextActionBlocked = nextAction?.status === "done" && completionBlockers.length > 0
          const blockedActionLabel = getCompletionBlockerActionLabel(completionBlockers)
          const canEditChecklist = canManageWorkflow && (canEditTaskDetails(task) || task.status === "done")
          const detailAriaLabel = getWithdrawalTaskDetailAriaLabel(task)

          return (
            <div
              key={task.id}
              role="row"
              className="grid min-w-full border-b last:border-b-0 hover:bg-muted/30 [grid-template-columns:var(--withdrawal-grid-template)]"
              style={gridTemplateStyle}
            >
              {visibleColumns.map((column) => {
                const value = getWithdrawalTableValue(task, column.columnKey)
                if (column.columnKey === "status") {
                  return (
                    <WithdrawalDataCell key={column.columnKey} value={value} onOpenDetail={() => onOpen(task)} detailAriaLabel={detailAriaLabel}>
                      <WithdrawalWorkflowStatusBadge status={task.status} />
                    </WithdrawalDataCell>
                  )
                }
                if (column.columnKey === "action") {
                  return (
                    <WithdrawalDataCell key={column.columnKey} value="" align="right">
                      <span className="flex flex-wrap justify-end gap-1.5">
                        {canRunStatusAction && nextAction && (
                          <Button
                            type="button"
                            variant={nextActionBlocked ? "outline" : "default"}
                            size="sm"
                            aria-label={`${task.title}: ${nextActionBlocked ? blockedActionLabel : nextAction.label}`}
                            title={nextActionBlocked ? `${completionBlockers.join(", ")} 연결 필요` : undefined}
                            onClick={() => {
                              if (nextActionBlocked) {
                                onEdit(task, completionBlockers)
                                return
                              }
                              onStatusChange(task, nextAction.status)
                            }}
                            disabled={statusActionDisabled}
                          >
                            {nextActionBlocked ? blockedActionLabel : nextAction.label}
                          </Button>
                        )}
                        {canManageWorkflow && canEditTaskDetails(task) && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            aria-label={`${task.title} 수정`}
                            onClick={() => onEdit(task)}
                            disabled={statusActionDisabled}
                          >
                            수정
                          </Button>
                        )}
                      </span>
                    </WithdrawalDataCell>
                  )
                }
                if (column.columnKey === "operationsChecklist") {
                  return (
                    <WithdrawalDataCell key={column.columnKey} value={value}>
                      <WithdrawalOperationsChecklistChips
                        withdrawal={task.withdrawal}
                        editable={canEditChecklist}
                        editableFields={task.status === "done" ? ["feeProcessed", "textbookFeeProcessed"] : undefined}
                        disabled={statusActionDisabled}
                        onChange={(field, checked) => onChecklistChange(task, field, checked)}
                      />
                    </WithdrawalDataCell>
                  )
                }
                return (
                  <WithdrawalDataCell
                    key={column.columnKey}
                    value={value}
                    align={column.align}
                    onOpenDetail={() => onOpen(task)}
                    detailAriaLabel={detailAriaLabel}
                  />
                )
              })}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function TransferDataTable({
  tasks,
  commonReadOnly = false,
  todayKey,
  loading,
  readError = false,
  onOpen,
  onEdit,
  onStatusChange,
  onChecklistChange,
  canManageWorkflow = true,
  statusActionDisabled = false,
  onCreate,
  emptyLabel = "전반 신청 없음",
  emptyActionLabel = "전반 신청",
  showEmptyAction = true,
  completionBlockersByTaskId = EMPTY_COMPLETION_BLOCKERS_BY_TASK_ID,
  serverPaged = false,
  serverFilterOptions,
  onFilterOpen,
  statsFeedback,
  toolbarActions,
  searchRef,
  onPageControlsChange,
  initialControls = EMPTY_OPERATION_TABLE_PAGE_CONTROLS,
  showHistoryPeriod = false,
}: {
  commonReadOnly?: boolean
  tasks: OpsTask[]
  todayKey: string
  loading: boolean
  readError?: boolean
  onOpen: (task: OpsTask) => void
  onEdit: (task: OpsTask, blockers?: string[]) => void
  onStatusChange: (task: OpsTask, status: OpsTaskStatus) => void
  onChecklistChange: (task: OpsTask, field: TransferChecklistField, checked: boolean) => void
  canManageWorkflow?: boolean
  statusActionDisabled?: boolean
  onCreate: () => void
  emptyLabel?: string
  emptyActionLabel?: string
  showEmptyAction?: boolean
  completionBlockersByTaskId?: OperationCompletionBlockerMap
  serverPaged?: boolean
  serverFilterOptions?: { subject: TodoFilterOption[]; teacher: TodoFilterOption[] }
  onFilterOpen?: () => void
  statsFeedback?: ReactNode
  toolbarActions?: ReactNode
  searchRef?: Ref<HTMLInputElement>
  onPageControlsChange?: (controls: OperationTablePageControls) => void
  showHistoryPeriod?: boolean
  initialControls?: OperationTablePageControls
}) {
  const safeInitialControls = sanitizeOperationalCommonControls("transfer", initialControls, commonReadOnly)
  const [columnWidths, setColumnWidths] = useState<Record<TransferTableColumnKey, number>>(TRANSFER_TABLE_COLUMN_WIDTHS)
  const [transferTableSort, setTransferTableSort] = useState<TransferTableSort>(() => safeInitialControls.sortColumn && safeInitialControls.sortDirection ? { columnKey: safeInitialControls.sortColumn as TransferTableColumnKey, direction: safeInitialControls.sortDirection } : null)
  const [filterColumnKey, setFilterColumnKey] = useState<TransferTableColumnKey>((safeInitialControls.filterColumn || "student") as TransferTableColumnKey)
  const [filterValue, setFilterValue] = useState(safeInitialControls.search)
  const [selectedSubjectFilter, setSelectedSubjectFilter] = useState(safeInitialControls.subject || "all")
  const [selectedTeacherFilter, setSelectedTeacherFilter] = useState(safeInitialControls.teacher || "all")
  const [transferPeriodFilter, setTransferPeriodFilter] = useState<WithdrawalPeriodFilter>(safeInitialControls.period)
  const [transferPeriodStartDate, setTransferPeriodStartDate] = useState(safeInitialControls.dateFrom || "")
  const [transferPeriodEndDate, setTransferPeriodEndDate] = useState(safeInitialControls.dateTo || "")
  const { isColumnVisible, columnSettingsControl } = useDataTableColumns("tips:transfer:columns", TRANSFER_COLUMN_SETTINGS.filter(column => !commonReadOnly || isOperationalCommonColumn("transfer", column.id)))
  const visibleColumns = [...TRANSFER_TABLE_COLUMNS].sort((a, b) => (a.columnKey === "student" ? -1 : b.columnKey === "student" ? 1 : 0)).filter((column) => isColumnVisible(column.columnKey) && (!commonReadOnly || isOperationalCommonColumn("transfer", column.columnKey)))
  const gridTemplateColumns = getTransferTableGridTemplate(columnWidths, visibleColumns)
  const gridTemplateStyle = { "--transfer-grid-template": gridTemplateColumns } as CSSProperties
  const filterColumn = TRANSFER_TABLE_COLUMNS.find((column) => column.columnKey === filterColumnKey) || TRANSFER_TABLE_COLUMNS[3]

  const subjectFilterOptions = useMemo(() => (
    serverPaged && serverFilterOptions
      ? serverFilterOptions.subject.map((option) => ({ value: option.value, label: `${option.label}${option.count ? ` ${option.count}` : ""}` }))
      : buildWithdrawalSelectFilterOptions(tasks, (task) => ({
      value: getTransferFilterValue(task, "subject"),
      label: getTransferFilterValue(task, "subject"),
    }))
  ), [serverFilterOptions, serverPaged, tasks])
  const teacherFilterSourceTasks = useMemo(() => (
    selectedSubjectFilter === "all" ? tasks : tasks.filter((task) => getTransferFilterValue(task, "subject") === selectedSubjectFilter)
  ), [selectedSubjectFilter, tasks])
  const teacherFilterOptions = useMemo(() => (
    serverPaged && serverFilterOptions
      ? serverFilterOptions.teacher.map((option) => ({ value: option.value, label: `${option.label}${option.count ? ` ${option.count}` : ""}` }))
      : buildWithdrawalSelectFilterOptions(teacherFilterSourceTasks, (task) => ({
      value: getTransferFilterValue(task, "fromTeacher"),
      label: getTransferFilterValue(task, "fromTeacher"),
    }))
  ), [serverFilterOptions, serverPaged, teacherFilterSourceTasks])

  const visibleTransferTasks = useMemo(() => {
    if (serverPaged) return tasks
    const selectionFilteredTasks = tasks
      .filter((task) => {
        if (selectedSubjectFilter !== "all" && getTransferFilterValue(task, "subject") !== selectedSubjectFilter) return false
        if (selectedTeacherFilter !== "all" && getTransferFilterValue(task, "fromTeacher") !== selectedTeacherFilter) return false
        return true
      })
      .filter((task) => !showHistoryPeriod || matchesTransferPeriodFilter(task, transferPeriodFilter, todayKey, transferPeriodStartDate, transferPeriodEndDate))
    const normalizedFilter = filterValue.trim().toLocaleLowerCase("ko")
    const nextTasks = normalizedFilter
      ? selectionFilteredTasks.filter((task) => getTransferTableValue(task, filterColumnKey).toLocaleLowerCase("ko").includes(normalizedFilter))
      : [...selectionFilteredTasks]

    if (transferTableSort) {
      nextTasks.sort((left, right) => {
        const leftValue = getTransferTableValue(left, transferTableSort.columnKey)
        const rightValue = getTransferTableValue(right, transferTableSort.columnKey)
        const result = leftValue.localeCompare(rightValue, "ko", { numeric: true })
        return transferTableSort.direction === "asc" ? result : -result
      })
    }

    return nextTasks
  }, [
    filterColumnKey,
    filterValue,
    selectedSubjectFilter,
    selectedTeacherFilter,
    showHistoryPeriod,
    tasks,
    todayKey,
    transferPeriodEndDate,
    transferPeriodFilter,
    transferPeriodStartDate,
    transferTableSort,
    serverPaged,
  ])

  useEffect(() => {
    onPageControlsChange?.({
      search: filterValue,
      subject: selectedSubjectFilter === "all" ? null : selectedSubjectFilter,
      teacher: selectedTeacherFilter === "all" ? null : selectedTeacherFilter,
      period: transferPeriodFilter,
      dateFrom: transferPeriodStartDate || null,
      dateTo: transferPeriodEndDate || null,
      filterColumn: filterValue.trim() ? filterColumnKey : null,
      sortColumn: transferTableSort?.columnKey || null,
      sortDirection: transferTableSort?.direction || null,
    })
  }, [filterColumnKey, filterValue, onPageControlsChange, selectedSubjectFilter, selectedTeacherFilter, transferPeriodEndDate, transferPeriodFilter, transferPeriodStartDate, transferTableSort])

  function handleHeaderSelect(columnKey: TransferTableColumnKey) {
    if (columnKey === "action") return
    setTransferTableSort((current) => {
      if (!current || current.columnKey !== columnKey) return { columnKey, direction: "asc" }
      if (current.direction === "asc") return { columnKey, direction: "desc" }
      return null
    })
  }

  function startColumnResize(key: TransferTableColumnKey, event: ReactPointerEvent<HTMLButtonElement>) {
    event.preventDefault()
    const startX = event.clientX
    const startWidth = columnWidths[key]

    function handlePointerMove(moveEvent: PointerEvent) {
      const nextWidth = Math.max(TRANSFER_TABLE_COLUMN_MIN_WIDTHS[key], startWidth + moveEvent.clientX - startX)
      setColumnWidths((current) => ({ ...current, [key]: nextWidth }))
    }

    function handlePointerUp() {
      window.removeEventListener("pointermove", handlePointerMove)
      window.removeEventListener("pointerup", handlePointerUp)
    }

    window.addEventListener("pointermove", handlePointerMove)
    window.addEventListener("pointerup", handlePointerUp)
  }

  const canReset = Boolean(filterValue || filterColumnKey !== "student" || selectedSubjectFilter !== "all" ||
    selectedTeacherFilter !== "all" || (showHistoryPeriod && transferPeriodFilter !== "week"))
  const resetFilters = () => {
    setFilterValue("")
    setFilterColumnKey("student")
    setSelectedSubjectFilter("all")
    setSelectedTeacherFilter("all")
    if (showHistoryPeriod) setTransferPeriodFilter("week")
  }

  return (
    <div className={DATA_TABLE_LAYOUT_CLASS_NAME}>
      <DataTableWorkspaceToolbar aria-label="전반 전체 필터"
        actions={<>{statsFeedback}{columnSettingsControl}{toolbarActions}</>}
        search={
        <div className="grid min-w-0 grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)] items-center gap-2 sm:grid-cols-[minmax(0,9rem)_minmax(0,1fr)]">
          <WithdrawalFilterSelect label="전반 검색 범위" includeAll={false} value={filterColumnKey} allLabel="학생" options={TRANSFER_TABLE_COLUMNS.filter(column => column.columnKey !== "action" && (!commonReadOnly || isOperationalCommonColumn("transfer", column.columnKey))).map(column => ({ value: column.columnKey, label: column.label }))} onChange={value => setFilterColumnKey(value as TransferTableColumnKey)} />
          <DataTableSearchField ref={searchRef} value={filterValue} onValueChange={setFilterValue} label="전반 검색" placeholder={`${filterColumn.label} 검색`} />
        </div>
        }
        filters={
        <DataTableFilterPanel stableHeight label="전반 검색 조건" onReset={resetFilters} canReset={canReset} activeFilters={[
          ...(filterValue ? [{label: "검색", value: filterValue}] : []),
          ...(filterColumnKey !== "student" ? [{label: "검색 범위", value: filterColumn.label}] : []),
          ...(selectedSubjectFilter !== "all" ? [{label: "과목", value: selectedSubjectFilter}] : []),
          ...(selectedTeacherFilter !== "all" ? [{label: "선생님", value: selectedTeacherFilter}] : []),
          ...(showHistoryPeriod && transferPeriodFilter !== "all" ? [{label: "기간", value: WITHDRAWAL_PERIOD_FILTERS.find(item => item.key === transferPeriodFilter)?.label || "기간"}] : []),
        ]}>
          <WithdrawalPeriodFilterBar
            enabled={showHistoryPeriod}
            labelPrefix="전반"
            value={transferPeriodFilter}
            startDate={transferPeriodStartDate}
            endDate={transferPeriodEndDate}
            onChange={setTransferPeriodFilter}
            onStartDateChange={setTransferPeriodStartDate}
            onEndDateChange={setTransferPeriodEndDate}
            facets={<>
            <WithdrawalFilterSelect label="과목 필터" value={selectedSubjectFilter} allLabel="과목 전체"
              options={subjectFilterOptions} onOpen={onFilterOpen} onChange={(value) => {
                setSelectedSubjectFilter(value)
                setSelectedTeacherFilter("all")
              }} />
            <WithdrawalFilterSelect label="선생님 필터" value={selectedTeacherFilter} allLabel="선생님 전체"
              options={teacherFilterOptions} onOpen={onFilterOpen} onChange={setSelectedTeacherFilter} />
            </>}
            reset={<Button type="button" variant="ghost" size="form" className="hidden md:inline-flex" onClick={resetFilters} disabled={!canReset}>조건 초기화</Button>}
          />
        </DataTableFilterPanel>
        }
      />
      <div data-testid="transfer-mobile-task-list" className="grid gap-2 p-3 md:hidden" aria-label="전반 모바일 목록">
        {loading ? (
          <OpsListLoadingCards />
        ) : readError && tasks.length === 0 ? null : visibleTransferTasks.length === 0 ? (
          <div className="grid gap-3 px-3 py-10 text-center text-sm text-muted-foreground">
            <span>{showHistoryPeriod && transferPeriodFilter !== "all" ? "조회 조건에 맞는 신청이 없어요. 이전 신청은 전체 기간에서 확인할 수 있어요." : tasks.length === 0 ? emptyLabel : "표시할 전반 신청이 없습니다."}</span>
            {showHistoryPeriod && transferPeriodFilter !== "all" ? <div><Button type="button" variant="outline" size="form" onClick={() => setTransferPeriodFilter("all")}>전체 기간 보기</Button></div> : null}
            {tasks.length === 0 && showEmptyAction ? (
              <span>
                <Button type="button" size="sm" onClick={onCreate}>
                  <Plus className="size-4" />
                  {emptyActionLabel}
                </Button>
              </span>
            ) : null}
          </div>
        ) : visibleTransferTasks.map((task) => {
          const transfer = task.transfer || {}
          const completionBlockers = completionBlockersByTaskId.get(task.id) || EMPTY_COMPLETION_BLOCKERS
          const nextAction = getNextTaskStatusAction(task)
          const canRunStatusAction = canManageWorkflow && Boolean(nextAction)
          const nextActionBlocked = nextAction?.status === "done" && completionBlockers.length > 0
          const mobileNextActionLabel = getWithdrawalMobileNextActionLabel(task, completionBlockers)
          const canEditChecklist = canManageWorkflow && canEditTaskDetails(task)
          const detailAriaLabel = getTransferTaskDetailAriaLabel(task)

          return (
            <article key={task.id} className={cn(DATA_TABLE_MOBILE_ITEM_CLASS_NAME, "grid gap-3")} aria-label={`${task.title} 전반 신청`}>
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                <WithdrawalWorkflowStatusBadge status={task.status} />
                <Badge variant="outline">{task.subject || "과목 미정"}</Badge>
                <Badge variant="secondary">{transfer.fromTeacherName || "전 선생님 미정"}</Badge>
                <Badge variant="secondary">{transfer.toTeacherName || "후 선생님 미정"}</Badge>
              </div>
              <div className="min-w-0">
                <div className="break-words text-sm font-semibold">{task.studentName || "학생 미정"}</div>
                <div className="break-words text-sm text-muted-foreground">
                  {[transfer.fromClassName, transfer.toClassName || task.className].filter(Boolean).join(" → ") || task.title}
                </div>

              </div>
              <dl className="grid gap-2 text-xs">
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-md bg-muted/35 px-2 py-1.5">
                    <dt className="text-muted-foreground">전 수업 종료일</dt>
                    <dd className="mt-0.5 truncate font-medium">{dateOnlyLabel(transfer.fromClassEndDate)}</dd>
                  </div>
                  <div className="rounded-md bg-muted/35 px-2 py-1.5">
                    <dt className="text-muted-foreground">후 수업 시작일</dt>
                    <dd className="mt-0.5 truncate font-medium">{dateOnlyLabel(transfer.toClassStartDate)}</dd>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-md bg-muted/35 px-2 py-1.5">
                    <dt className="text-muted-foreground">전 종료회차</dt>
                    <dd className="mt-0.5 truncate font-medium">{transfer.fromClassEndSession || "미정"}</dd>
                  </div>
                  <div className="rounded-md bg-muted/35 px-2 py-1.5">
                    <dt className="text-muted-foreground">후 시작회차</dt>
                    <dd className="mt-0.5 truncate font-medium">{transfer.toClassStartSession || "미정"}</dd>
                  </div>
                </div>
                <div className="rounded-md bg-muted/35 px-2 py-1.5">
                  <dt className="text-muted-foreground">처리 확인</dt>
                  <dd className="mt-1">
                    <TransferOperationsChecklistChips
                      transfer={transfer}
                      editable={canEditChecklist}
                      disabled={statusActionDisabled}
                      onChange={(field, checked) => onChecklistChange(task, field, checked)}
                    />
                  </dd>
                </div>
                {transfer.transferReason ? (
                  <div className="rounded-md bg-muted/35 px-2 py-1.5">
                    <dt className="text-muted-foreground">전반사유</dt>
                    <dd className="mt-0.5 line-clamp-2 font-medium">{transfer.transferReason}</dd>
                  </div>
                ) : null}
              </dl>
              <div className="flex flex-wrap justify-end gap-1.5 border-t pt-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label={detailAriaLabel}
                  onClick={() => onOpen(task)}
                >
                  상세
                </Button>
                {canRunStatusAction && nextAction ? (
                  <Button
                    type="button"
                    variant={nextActionBlocked ? "outline" : "default"}
                    size="sm"
                    aria-label={`${task.title}: ${mobileNextActionLabel}`}
                    title={nextActionBlocked ? `${completionBlockers.join(", ")} 연결 필요` : undefined}
                    onClick={() => {
                      if (nextActionBlocked) {
                        onEdit(task, completionBlockers)
                        return
                      }
                      onStatusChange(task, nextAction.status)
                    }}
                    disabled={statusActionDisabled}
                  >
                    {mobileNextActionLabel}
                  </Button>
                ) : null}
                {canManageWorkflow && canEditTaskDetails(task) ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label={`${task.title} 수정`}
                    onClick={() => onEdit(task)}
                    disabled={statusActionDisabled}
                  >
                    수정
                  </Button>
                ) : null}
              </div>
            </article>
          )
        })}
      </div>
      <div className="hidden w-full overflow-x-auto md:block" role="table" aria-label="전반 신청 데이터테이블">
        <div
          role="row"
          className="grid min-w-full border-b bg-muted/45 text-xs [grid-template-columns:var(--transfer-grid-template)]"
          style={gridTemplateStyle}
        >
          {visibleColumns.map((column) => (
            <TransferResizableHeaderCell
              key={column.columnKey}
              column={column}
              sort={transferTableSort}
              onHeaderSelect={handleHeaderSelect}
              onResizeStart={startColumnResize}
            />
          ))}
        </div>
        {loading ? (
          <OpsListLoadingRows columnCount={visibleColumns.length} style={gridTemplateStyle} rowClassName="min-w-full [grid-template-columns:var(--transfer-grid-template)]" />
        ) : readError && tasks.length === 0 ? null : visibleTransferTasks.length === 0 ? (
          <div className="grid gap-3 px-4 py-12 text-center text-sm text-muted-foreground">
            <span>{showHistoryPeriod && transferPeriodFilter !== "all" ? "조회 조건에 맞는 신청이 없어요. 이전 신청은 전체 기간에서 확인할 수 있어요." : tasks.length === 0 ? emptyLabel : "표시할 전반 신청이 없습니다."}</span>
            {showHistoryPeriod && transferPeriodFilter !== "all" ? <div><Button type="button" variant="outline" size="form" onClick={() => setTransferPeriodFilter("all")}>전체 기간 보기</Button></div> : null}
            {tasks.length === 0 && showEmptyAction ? (
              <span>
                <Button type="button" size="sm" onClick={onCreate}>
                  <Plus className="size-4" />
                  {emptyActionLabel}
                </Button>
              </span>
            ) : null}
          </div>
        ) : visibleTransferTasks.map((task) => {
          const nextAction = getNextTaskStatusAction(task)
          const canRunStatusAction = canManageWorkflow && Boolean(nextAction)
          const completionBlockers = completionBlockersByTaskId.get(task.id) || EMPTY_COMPLETION_BLOCKERS
          const nextActionBlocked = nextAction?.status === "done" && completionBlockers.length > 0
          const blockedActionLabel = getCompletionBlockerActionLabel(completionBlockers)
          const canEditChecklist = canManageWorkflow && canEditTaskDetails(task)
          const detailAriaLabel = getTransferTaskDetailAriaLabel(task)

          return (
            <div
              key={task.id}
              role="row"
              className="grid min-w-full border-b last:border-b-0 hover:bg-muted/30 [grid-template-columns:var(--transfer-grid-template)]"
              style={gridTemplateStyle}
            >
              {visibleColumns.map((column) => {
                const value = getTransferTableValue(task, column.columnKey)
                if (column.columnKey === "status") {
                  return (
                    <WithdrawalDataCell key={column.columnKey} value={value} onOpenDetail={() => onOpen(task)} detailAriaLabel={detailAriaLabel}>
                      <WithdrawalWorkflowStatusBadge status={task.status} />
                    </WithdrawalDataCell>
                  )
                }
                if (column.columnKey === "action") {
                  return (
                    <WithdrawalDataCell key={column.columnKey} value="" align="right">
                      <span className="flex flex-wrap justify-end gap-1.5">
                        {canRunStatusAction && nextAction && (
                          <Button
                            type="button"
                            variant={nextActionBlocked ? "outline" : "default"}
                            size="sm"
                            aria-label={`${task.title}: ${nextActionBlocked ? blockedActionLabel : nextAction.label}`}
                            title={nextActionBlocked ? `${completionBlockers.join(", ")} 연결 필요` : undefined}
                            onClick={() => {
                              if (nextActionBlocked) {
                                onEdit(task, completionBlockers)
                                return
                              }
                              onStatusChange(task, nextAction.status)
                            }}
                            disabled={statusActionDisabled}
                          >
                            {nextActionBlocked ? blockedActionLabel : nextAction.label}
                          </Button>
                        )}
                        {canManageWorkflow && canEditTaskDetails(task) && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            aria-label={`${task.title} 수정`}
                            onClick={() => onEdit(task)}
                            disabled={statusActionDisabled}
                          >
                            수정
                          </Button>
                        )}
                      </span>
                    </WithdrawalDataCell>
                  )
                }
                if (column.columnKey === "operationsChecklist") {
                  return (
                    <WithdrawalDataCell key={column.columnKey} value={value}>
                      <TransferOperationsChecklistChips
                        transfer={task.transfer}
                        editable={canEditChecklist}
                        disabled={statusActionDisabled}
                        onChange={(field, checked) => onChecklistChange(task, field, checked)}
                      />
                    </WithdrawalDataCell>
                  )
                }
                return (
                  <WithdrawalDataCell
                    key={column.columnKey}
                    value={value}
                    align={column.align}
                    onOpenDetail={() => onOpen(task)}
                    detailAriaLabel={detailAriaLabel}
                  />
                )
              })}
            </div>
          )
        })}
      </div>
    </div>
  )
}

async function dispatchLegacyOpsTaskSource(sourceEventId: string, sessionToken: string) {
  if (!sourceEventId || !sessionToken) return []
  const response = await fetch("/api/notifications/legacy/ops-task", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${sessionToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ sourceEventId }),
  })
  const payload = await response.json().catch(() => null)
  if (!response.ok || payload?.ok !== true) throw new Error("업무 알림 후처리에 실패했습니다.")
  return Array.isArray(payload.eventIds)
    ? payload.eventIds.filter((eventId: unknown): eventId is string => typeof eventId === "string" && Boolean(eventId))
    : []
}

async function dispatchLegacyOpsTaskSourcesRequest(sourceEventIds: string[], sessionToken: string) {
  const results = await Promise.allSettled(
    Array.from(new Set(sourceEventIds)).map((sourceEventId) => (
      dispatchLegacyOpsTaskSource(sourceEventId, sessionToken)
    )),
  )
  return Array.from(new Set(results.flatMap((result) => result.status === "fulfilled" ? result.value : [])))
}

function DashboardMetric({
  label,
  value,
  active,
  onClick,
}: {
  label: string
  value: number
  active?: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={[
        "inline-flex shrink-0 items-center gap-2 rounded-md border px-3 py-1.5 text-left text-sm transition-colors active:translate-y-px",
        active
          ? "border-primary/50 bg-primary/5 text-primary"
          : "bg-background hover:border-primary/40 hover:bg-primary/5",
      ].join(" ")}
    >
      <span className={["truncate", active ? "text-primary" : "text-muted-foreground"].join(" ")}>{label}</span>
      <span className="rounded bg-muted px-1.5 py-0.5 text-xs font-semibold text-foreground">{value}</span>
    </button>
  )
}

function TaskStatusBadge({ status }: { status: OpsTaskStatus }) {
  const variant = status === "done" ? "secondary" : status === "canceled" ? "outline" : "default"
  return <Badge variant={variant}>{getTaskStatusLabel(status)}</Badge>
}

function getWithdrawalWorkflowStatusLabel(status: OpsTaskStatus) {
  if (status === "done") return "완료"
  if (status === "requested") return "신청"
  if (status === "canceled") return "취소"
  return "처리 중"
}

function WithdrawalWorkflowStatusBadge({ status }: { status: OpsTaskStatus }) {
  const variant = status === "done" ? "secondary" : status === "requested" ? "outline" : "default"
  return <Badge variant={variant}>{getWithdrawalWorkflowStatusLabel(status)}</Badge>
}

function RegistrationWorkflowStatusBadge({ task }: { task: OpsTask }) {
  const status = task.registration?.pipelineStatus || REGISTRATION_PIPELINE_STATUSES[0]?.value || "0. 등록 문의"
  const prefix = getRegistrationPipelinePrefix(status)
  const variant = prefix.startsWith("7.") ? "secondary" : prefix.startsWith("8.") || prefix.startsWith("9.") ? "outline" : prefix.startsWith("0.") ? "outline" : "default"
  const pipelineLabel = getCompactRegistrationPipelineLabel(status)
  const label = task.status === "on_hold" ? `보류 · ${pipelineLabel}` : pipelineLabel
  return <Badge variant={task.status === "on_hold" ? "outline" : variant}>{label}</Badge>
}

function TaskTypeBadge({ type }: { type: OpsTaskType }) {
  return <Badge variant="outline">{getTaskTypeLabel(type)}</Badge>
}

function AutoSyncInlineBadge({ task }: { task: OpsTask }) {
  const autoSyncedEvents = getAutoSyncedEvents(task)
  if (task.type === "general" || autoSyncedEvents.length === 0) return null
  const autoSyncSummary = autoSyncedEvents.map(getOpsTaskEventLabel).join(" / ")

  return (
    <span
      aria-label={`자동 반영 ${autoSyncedEvents.length}건 완료`}
      title={autoSyncSummary}
      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-primary/20 bg-primary/5 px-1.5 py-0.5 text-[11px] font-medium text-primary"
    >
      <Check className="size-3" />
      반영 완료
    </span>
  )
}

function TodoPriorityBadge({ priority, showNormal = false }: { priority: OpsTaskPriority; showNormal?: boolean }) {
  if (priority === "normal" && !showNormal) return null

  const className =
    priority === "urgent"
      ? "border-red-200 bg-red-50 text-red-700 dark:border-red-800/70 dark:bg-red-950/40 dark:text-red-200"
      : priority === "high"
        ? "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-800/70 dark:bg-orange-950/40 dark:text-orange-200"
        : priority === "low"
          ? "border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300"
          : "border-primary/25 bg-primary/5 text-primary"

  return (
    <Badge variant="outline" className={className}>
      {getTaskPriorityLabel(priority)}
    </Badge>
  )
}

function getNextTaskStatusAction(
  task: Pick<OpsTask, "status" | "type">,
): { status: OpsTaskStatus; label: string } | null {
  if (task.type === "registration") return null
  if (task.type === "withdrawal" && task.status === "done") return null
  if (task.type === "transfer" && task.status === "done") return null
  if (task.type === "withdrawal" && task.status === "canceled") return null
  if (task.type === "transfer" && task.status === "canceled") return null
  if (task.type === "withdrawal" && task.status === "requested") return { status: "in_progress", label: "처리 시작" }
  if (task.type === "transfer" && task.status === "requested") return { status: "in_progress", label: "처리 시작" }
  if (task.type === "withdrawal" && task.status === "confirmed") return { status: "in_progress", label: "처리 시작" }
  if (task.type === "transfer" && task.status === "confirmed") return { status: "in_progress", label: "처리 시작" }
  if (task.status === "canceled") return { status: "requested", label: "다시 열기" }
  if (task.status === "done") return { status: "requested", label: "다시 열기" }
  if (task.status === "on_hold") return { status: "in_progress", label: "재개" }
  if (task.status === "requested") return { status: "confirmed", label: "확인" }
  if (task.status === "confirmed") return { status: "in_progress", label: "진행" }
  if (task.type === "withdrawal" && task.status === "in_progress") return { status: "done", label: "완료" }
  if (task.type === "transfer" && task.status === "in_progress") return { status: "done", label: "완료" }
  if (task.status === "in_progress") return { status: "review_requested", label: "검토 요청" }
  if (task.status === "review_requested") return { status: "done", label: "완료" }
  return null
}

function canEditTaskDetails(task: Pick<OpsTask, "type" | "status">) {
  if (task.type === "registration") return canEditRegistrationTask(task as Pick<OpsTask, "type" | "status" | "registration">)
  if (task.type === "word_retest") return !["done", "canceled"].includes(task.status)
  return task.type === "general" || task.status !== "done"
}

function findRegistrationPipelineStatus(prefix: string) {
  return REGISTRATION_PIPELINE_STATUSES.find((status) => String(status.value || "").startsWith(prefix))?.value || ""
}

function getCompactRegistrationPipelineLabel(value: string) {
  return REGISTRATION_PIPELINE_STATUSES
    .find((status) => status.value === value)
    ?.label
    .replace(/^\d(?:-\d)?\.\s*/, "") || "다음 단계"
}

function getRegistrationPipelineActionBlockers(task: Pick<OpsTask, "studentId" | "studentName" | "classId" | "className" | "registration">, pipelineStatus: string) {
  return getRegistrationTransitionBlockers(task, pipelineStatus)
}

function getRegistrationDecisionActionsForTask(task: Pick<OpsTask, "type" | "status" | "registration">) {
  if (task.type !== "registration" || task.status === "done" || task.status === "canceled" || task.status === "on_hold") return []
  return getRegistrationBranchActions(task.registration?.pipelineStatus)
}

function isRegistrationDecisionPending(task: Pick<OpsTask, "type" | "status" | "registration">) {
  return getRegistrationDecisionActionsForTask(task).length > 0
}

type RegistrationBranchAction = {
  prefix: string
  label: string
  tone: "primary" | "outline"
}

function RegistrationDecisionActions({
  task,
  onSelect,
  disabled = false,
}: {
  task: OpsTask
  onSelect: (task: OpsTask, pipelineStatus: string) => void
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [pendingTerminalAction, setPendingTerminalAction] = useState<RegistrationBranchAction | null>(null)
  const availableActions = getRegistrationDecisionActionsForTask(task) as RegistrationBranchAction[]
  const currentPrefix = getRegistrationPipelinePrefix(task.registration?.pipelineStatus)
  const triggerLabel = currentPrefix === "0."
    ? "다음 방향"
    : currentPrefix === "3."
      ? "상담 결과"
      : "등록 전환"
  if (!isRegistrationDecisionPending(task)) return null

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            size="sm"
            variant="default"
            aria-label={`${task.title} ${triggerLabel}`}
            disabled={disabled}
          >
            {triggerLabel}
            <ChevronsUpDown className="size-3.5" aria-hidden="true" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-56 p-1">
          <div className="grid gap-1" role="menu" aria-label={`${task.title} ${triggerLabel} 선택`}>
            {availableActions.map((action) => {
              const pipelineStatus = findRegistrationPipelineStatus(action.prefix)
              if (!pipelineStatus) return null
              return (
                <Button
                  key={action.prefix}
                  type="button"
                  variant={action.tone === "primary" ? "default" : "ghost"}
                  size="sm"
                  role="menuitem"
                  className="justify-start"
                  onClick={() => {
                    setOpen(false)
                    if (["8.", "9."].includes(action.prefix)) {
                      setPendingTerminalAction(action)
                      return
                    }
                    onSelect(task, pipelineStatus)
                  }}
                >
                  {action.label}
                </Button>
              )
            })}
          </div>
        </PopoverContent>
      </Popover>
      <Dialog open={Boolean(pendingTerminalAction)} onOpenChange={(nextOpen) => !nextOpen && setPendingTerminalAction(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{pendingTerminalAction?.label}으로 종료할까요?</DialogTitle>
            <DialogDescription>
              등록 흐름이 완료 탭으로 이동합니다. 잘못 종료한 경우 상세 화면에서 다시 열 수 있습니다.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setPendingTerminalAction(null)}>취소</Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                const pipelineStatus = findRegistrationPipelineStatus(pendingTerminalAction?.prefix || "")
                setPendingTerminalAction(null)
                if (pipelineStatus) onSelect(task, pipelineStatus)
              }}
            >
              종료
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

function getNextRegistrationPipelineAction(task: Pick<OpsTask, "type" | "status" | "registration">): { pipelineStatus: string; label: string } | null {
  if (task.type !== "registration" || task.status === "done" || task.status === "canceled" || task.status === "on_hold") return null

  const currentPipelineStatus = task.registration?.pipelineStatus || REGISTRATION_PIPELINE_STATUSES[0]?.value || ""
  const currentPrefix = getRegistrationPipelinePrefix(currentPipelineStatus) || "0."
  const nextPrefix = REGISTRATION_PIPELINE_NEXT_PREFIXES[currentPrefix]
  if (!nextPrefix) return null

  const pipelineStatus = findRegistrationPipelineStatus(nextPrefix)
  if (!pipelineStatus) return null

  return {
    pipelineStatus,
    label: REGISTRATION_PIPELINE_NEXT_LABELS[currentPrefix] || `다음: ${getCompactRegistrationPipelineLabel(pipelineStatus)}`,
  }
}

function getSecondaryTaskStatusOptions(task: Pick<OpsTask, "status" | "type">) {
  if (task.status === "done" || task.status === "canceled") return []
  if (task.type === "word_retest") return []
  if (task.type === "registration") return []
  if (task.type !== "general") {
    return OPS_TASK_STATUSES.filter((status) => (
      ["on_hold", "canceled"].includes(status.value) &&
      status.value !== task.status &&
      status.value !== getNextTaskStatusAction(task)?.status
    ))
  }
  if (task.status === "review_requested") return [{ value: "in_progress", label: "수정 요청" }]
  return []
}

function getWordRetestPrimaryActions(task: OpsTask, mode: WordRetestMode, completionBlockers: string[] = EMPTY_COMPLETION_BLOCKERS): WordRetestPrimaryAction[] {
  const wordRetest = task.wordRetest || {}
  const scoreResult = getWordRetestScoreResult(wordRetest)
  const canRetryCompletedAbsent = mode === "teacher"
    && task.status === "done"
    && wordRetest.retestStatus === "absent"
    && !wordRetest.retryTaskId
  if (canRetryCompletedAbsent) return [{ kind: "word_retest_retry", label: "재재시험 추가", retryReason: "absent" }]
  const canRetryCompletedFailed = mode === "teacher"
    && task.status === "done"
    && scoreResult === "failed"
    && !wordRetest.retryTaskId
  if (canRetryCompletedFailed) return [{ kind: "word_retest_retry", label: "재재시험 추가", retryReason: "failed" }]
  if (getWordRetestWorkspaceRole(task) === "completed") return []

  const absent = isWordRetestAbsent(wordRetest)

  if (mode === "assistant") {
    if (task.status === "requested" || task.status === "confirmed" || task.status === "on_hold") {
      return [{ kind: "status", status: "in_progress", label: "시험 시작" }]
    }
    if (task.status === "in_progress") {
      if (absent) return []
      if (completionBlockers.length > 0) {
        return [{ kind: "edit", label: getCompletionBlockerActionLabel(completionBlockers), blockers: completionBlockers }]
      }
      return [{ kind: "word_retest_complete", label: scoreResult === "failed" ? "불합격 보고" : "합격 보고" }]
    }
  }

  if (mode === "teacher" && task.status === "review_requested") {
    if (absent) {
      if (wordRetest.retryTaskId) return [{ kind: "status", status: "done", label: "미응시 확인" }]
      return [
        { kind: "word_retest_retry", label: "재재시험 추가", retryReason: "absent" },
        { kind: "status", status: "done", label: "미응시 확인" },
      ]
    }
    if (scoreResult === "failed") {
      if (wordRetest.retryTaskId) return [{ kind: "status", status: "done", label: "불합격 확인" }]
      return [
        { kind: "word_retest_retry", label: "재재시험 추가", retryReason: "failed" },
        { kind: "status", status: "done", label: "불합격 확인" },
      ]
    }
    if (completionBlockers.length > 0) {
      return [{ kind: "edit", label: getCompletionBlockerActionLabel(completionBlockers), blockers: completionBlockers }]
    }
    return [{ kind: "status", status: "done", label: "합격 확인" }]
  }

  return []
}

function shouldShowDetailStatusBadge(task: Pick<OpsTask, "type" | "status">) {
  return task.type !== "general" || task.status === "review_requested" || isClosedOpsTask(task)
}

function getTaskPrimaryName(input: OpsTaskInput) {
  const candidates = input.type === "word_retest"
    ? [
        input.wordRetest?.studentName,
        input.studentName,
        input.wordRetest?.className,
        input.className,
        input.wordRetest?.textbookName,
      ]
    : input.type === "transfer"
      ? [
          input.studentName,
          input.transfer?.toClassName,
          input.transfer?.fromClassName,
          input.className,
        ]
      : input.type === "withdrawal"
        ? [
            input.studentName,
            input.className,
            input.withdrawal?.teacherName,
          ]
        : input.type === "registration"
          ? [
              input.studentName,
              input.className,
              input.registration?.schoolName,
              input.registration?.schoolGrade,
            ]
          : []

  return candidates.map((value) => String(value || "").trim()).find(Boolean) || ""
}

function buildFallbackTaskTitle(input: OpsTaskInput) {
  if (input.type === "general") return input.title.trim()

  const primaryName = getTaskPrimaryName(input)
  const typeLabel = getTaskTypeLabel(input.type)

  return primaryName ? `${typeLabel}: ${primaryName}` : ""
}

function withoutWordRetestLineage(wordRetest: NonNullable<OpsTaskInput["wordRetest"]>) {
  const { retryOfTaskId, retryTaskId, ...editableWordRetest } = wordRetest
  void retryOfTaskId
  void retryTaskId
  return editableWordRetest
}

function normalizeFormForSubmit(input: OpsTaskInput): OpsTaskInput {
  if (input.type === "word_retest") {
    return {
      ...input,
      assigneeId: "",
      assigneeTeam: "조교팀",
      wordRetest: {
        ...(input.wordRetest || {}),
        expectedRetestAt: getWordRetestExpectedAtInputValue(input.wordRetest?.expectedRetestAt),
      },
    }
  }

  if (input.type !== "registration") return input

  const pipelineStatus = input.registration?.pipelineStatus || REGISTRATION_PIPELINE_STATUSES[0]?.value || "0. 등록 문의"
  const nextStatus = getRegistrationTaskStatusForPipeline(pipelineStatus, input.status) as OpsTaskStatus
  const transitionAt = new Date().toISOString()
  const nextCompletedAt = nextStatus === "done"
    ? input.completedAt || transitionAt
    : ""

  return {
    ...input,
    status: nextStatus,
    completedAt: nextCompletedAt,
    registration: prepareRegistrationPipelineTransition(input.registration || {}, pipelineStatus, transitionAt),
  }
}

function getWordRetestStudentPayload(
  input: OpsTaskInput,
  studentId: string,
  students: OpsStudentOption[],
  indexes: OpsTaskOptionIndexes,
  useGeneratedTitle: boolean,
): OpsTaskInput {
  const student = findStudentOption(students, studentId, indexes)
  const studentName = student?.label || input.studentName || input.wordRetest?.studentName || ""
  const nextInput: OpsTaskInput = {
    ...input,
    studentId,
    studentName,
    wordRetest: {
      ...(input.wordRetest || {}),
      studentName,
    },
  }

  return {
    ...nextInput,
    title: useGeneratedTitle ? buildFallbackTaskTitle(nextInput) || input.title : input.title,
  }
}

function pickInputCompletedAt(input: OpsTaskInput, existing?: OpsTask) {
  if (Object.prototype.hasOwnProperty.call(input, "completedAt")) {
    return input.completedAt || ""
  }

  return existing?.completedAt || ""
}

function parseTodoistQuickAdd(
  rawText: string,
  profiles: OpsProfileOption[],
  {
    currentUserId,
    currentUserLabel,
    dueTodayValue,
    dueTomorrowValue,
  }: {
    currentUserId: string
    currentUserLabel: string
    dueTodayValue: string
    dueTomorrowValue: string
  },
): Pick<OpsTaskInput, "title" | "assigneeId" | "dueAt" | "priority" | "memo"> {
  const tokens = rawText
    .trim()
    .replace(/(\d{1,2})월\s+(\d{1,2})일/g, "$1월$2일")
    .replace(/(\d{1,2})\s*([/.])\s*(\d{1,2})/g, "$1$2$3")
    .replace(/\bthis week\b/gi, "thisweek")
    .replace(/\bnext week\b/gi, "nextweek")
    .replace(/\b(next|this)\s+(sun|sunday|mon|monday|tue|tuesday|wed|wednesday|thu|thursday|fri|friday|sat|saturday)\b/gi, "$1$2")
    .replace(/다음\s+(일요일|월요일|화요일|수요일|목요일|금요일|토요일)/g, "다음$1")
    .replace(/이번\s+(일요일|월요일|화요일|수요일|목요일|금요일|토요일)/g, "이번$1")
    .replace(/이번\s+주/g, "이번주")
    .replace(/다음\s+주/g, "다음주")
    .split(/\s+/)
    .filter(Boolean)
  let dueAt = ""
  let assigneeId = ""
  let priority: OpsTaskPriority = "normal"
  let explicitTime = ""
  let pendingMeridiem: QuickAddMeridiem | "" = ""
  let pendingWeekdayModifier: QuickAddWeekdayModifier = ""
  let pendingAssigneeLookup = false
  let pendingDueLookup = false
  let collectingQuickAddMemo = false
  const labels: string[] = []
  const titleTokens: string[] = []
  const weekdayTokens = new Map<string, number>([
    ["일요일", 0],
    ["sun", 0],
    ["sunday", 0],
    ["월요일", 1],
    ["mon", 1],
    ["monday", 1],
    ["화요일", 2],
    ["tue", 2],
    ["tuesday", 2],
    ["수요일", 3],
    ["wed", 3],
    ["wednesday", 3],
    ["목요일", 4],
    ["thu", 4],
    ["thursday", 4],
    ["금요일", 5],
    ["fri", 5],
    ["friday", 5],
    ["토요일", 6],
    ["sat", 6],
    ["saturday", 6],
  ])

  tokens.forEach((token) => {
    const cleanToken = cleanQuickAddToken(token)
    const normalized = normalizeQuickAddToken(token)
    if (!cleanToken) return
    const setDueAt = (nextDueAt: string) => {
      dueAt = explicitTime ? withTime(nextDueAt, explicitTime) : nextDueAt
    }
    const applyCompactDate = (dateToken: string) => {
      const compactDate = parseCompactQuickAddDateToken(dateToken.toLowerCase(), { dueTodayValue, dueTomorrowValue })
      if (!compactDate) return false
      setDueAt(compactDate.date)
      if (compactDate.time) {
        explicitTime = compactDate.time
        dueAt = withTime(dueAt, compactDate.time)
      }
      pendingMeridiem = ""
      pendingWeekdayModifier = ""
      return true
    }
    const applyDateToken = (dateToken: string) => {
      const normalizedDateToken = dateToken.trim().toLowerCase()
      if (!normalizedDateToken) return false
      if (normalizedDateToken.endsWith("까지")) return applyDateToken(normalizedDateToken.replace(/까지$/, ""))
      if (applyCompactDate(normalizedDateToken)) return true
      if (["오늘", "today"].includes(normalizedDateToken)) {
        setDueAt(dueTodayValue)
        pendingWeekdayModifier = ""
        return true
      }
      if (["내일", "tomorrow"].includes(normalizedDateToken)) {
        setDueAt(dueTomorrowValue)
        pendingWeekdayModifier = ""
        return true
      }
      if (["모레"].includes(normalizedDateToken)) {
        setDueAt(quickDateTimeInputValue(2))
        pendingWeekdayModifier = ""
        return true
      }
      if (["다음주", "nextweek"].includes(normalizedDateToken)) {
        setDueAt(quickDateTimeForNextWeekStart())
        pendingWeekdayModifier = "next"
        return true
      }
      if (["이번주", "thisweek"].includes(normalizedDateToken)) {
        setDueAt(quickDateTimeForThisWeekday(5))
        pendingWeekdayModifier = "this"
        return true
      }
      if (/^\d{4}-\d{2}-\d{2}$/.test(normalizedDateToken)) {
        setDueAt(`${normalizedDateToken}T09:00`)
        pendingWeekdayModifier = ""
        return true
      }
      const forceThisWeekday = pendingWeekdayModifier === "this" || normalizedDateToken.startsWith("이번") || normalizedDateToken.startsWith("this")
      const forceNextWeekday = pendingWeekdayModifier === "next" || normalizedDateToken.startsWith("다음") || normalizedDateToken.startsWith("next")
      const weekdayText = normalizedDateToken.replace(/^다음/, "").replace(/^이번/, "").replace(/^next/, "").replace(/^this/, "")
      const weekday = weekdayTokens.get(weekdayText)
      if (weekday !== undefined) {
        setDueAt(forceThisWeekday
          ? quickDateTimeForThisWeekday(weekday)
          : forceNextWeekday
            ? quickDateTimeForNextCalendarWeekday(weekday)
            : quickDateTimeForNextWeekday(weekday))
        pendingWeekdayModifier = ""
        return true
      }
      return false
    }
    const applyAssignee = (assigneeName: string) => {
      const nextAssigneeId = resolveQuickAddAssigneeId(assigneeName, profiles, currentUserId, currentUserLabel)
      if (nextAssigneeId) {
        assigneeId = nextAssigneeId
        return true
      }
      if (assigneeName.trim()) labels.push(`담당 후보: ${assigneeName.trim()}`)
      return false
    }

    if (collectingQuickAddMemo) {
      labels.push(normalizeQuickAddMemoToken(cleanToken))
      return
    }
    if (pendingDueLookup) {
      pendingDueLookup = false
      if (applyDateToken(cleanToken)) return
    }
    if (pendingAssigneeLookup) {
      pendingAssigneeLookup = false
      applyAssignee(cleanToken)
      return
    }
    const memoDirective = getQuickAddMemoDirective(cleanToken)
    if (memoDirective) {
      collectingQuickAddMemo = true
      if (memoDirective.value) labels.push(normalizeQuickAddMemoToken(memoDirective.value))
      return
    }
    const dueDirective = getQuickAddDueDirective(cleanToken)
    if (dueDirective) {
      if (dueDirective.value) applyDateToken(dueDirective.value)
      else pendingDueLookup = true
      return
    }
    const assigneeDirective = getQuickAddAssigneeDirective(cleanToken)
    if (assigneeDirective) {
      if (assigneeDirective.value) applyAssignee(assigneeDirective.value)
      else pendingAssigneeLookup = true
      return
    }
    if (["담당", "담당자", "assignee", "assign"].includes(normalized)) {
      pendingAssigneeLookup = true
      return
    }
    if (["마감", "마감일", "예정", "예정일", "기한", "일정", "due"].includes(normalized)) {
      pendingDueLookup = true
      return
    }
    if (applyDateToken(normalized)) return
    if (normalized === "오전" || normalized === "am") {
      pendingMeridiem = "am"
      return
    }
    if (normalized === "오후" || normalized === "pm") {
      pendingMeridiem = "pm"
      return
    }
    if (normalized === "다음" || normalized === "next") {
      pendingWeekdayModifier = "next"
      return
    }
    if (normalized === "이번" || normalized === "this") {
      pendingWeekdayModifier = "this"
      return
    }
    const normalizedTime = normalizeQuickAddTimeToken(normalized, pendingMeridiem || undefined)
    if (normalizedTime) {
      explicitTime = normalizedTime
      dueAt = withTime(dueAt, normalizedTime)
      pendingMeridiem = ""
      return
    }
    if (normalized === "나에게" || normalized === "+me") {
      assigneeId = currentUserId
      return
    }
    const priorityAlias = TODO_QUICK_ADD_PRIORITY_ALIASES[normalized]
    if (priorityAlias) {
      priority = priorityAlias
      return
    }
    if ((cleanToken.startsWith("@") || cleanToken.startsWith("#")) && cleanToken.length > 1) {
      labels.push(normalizeQuickAddMemoToken(cleanToken))
      return
    }
    if (cleanToken.startsWith("+") && cleanToken.length > 1) {
      const assigneeName = cleanToken.slice(1)
      applyAssignee(assigneeName)
      return
    }
    pendingMeridiem = ""
    pendingWeekdayModifier = ""
    titleTokens.push(cleanToken)
  })

  return {
    title: titleTokens.join(" ").trim(),
    assigneeId,
    dueAt,
    priority,
    memo: labels.length > 0 ? labels.join(" ") : "",
  }
}

function mergeOpsTaskWorkspaceOptionData(
  current: OpsTaskWorkspaceData,
  enrichment: OpsTaskWorkspaceOptionData,
): OpsTaskWorkspaceData {
  const profileLabels = new Map(enrichment.profiles.map((profile) => [profile.id, profile.label]))
  const enrichedTasks = current.tasks.map((task) => ({
    ...task,
    requestedByLabel: profileLabels.get(task.requestedBy) || task.requestedByLabel,
    assigneeLabel: profileLabels.get(task.assigneeId) || task.assigneeLabel,
    secondaryAssigneeLabel: profileLabels.get(task.secondaryAssigneeId) || task.secondaryAssigneeLabel,
    // completedByLabel is a stored historical snapshot, including unrecorded values.
    comments: task.comments.map((comment) => ({
      ...comment,
      authorLabel: profileLabels.get(comment.authorId) || comment.authorLabel,
    })),
    attachments: task.attachments.map((attachment) => ({
      ...attachment,
      uploadedByLabel: profileLabels.get(attachment.uploadedBy) || attachment.uploadedByLabel,
    })),
    events: task.events.map((event) => ({
      ...event,
      actorLabel: profileLabels.get(event.actorId) || event.actorLabel,
    })),
  }))

  return {
    ...current,
    tasks: enrichedTasks,
    profiles: enrichment.profiles,
    students: enrichment.students,
    classes: enrichment.classes,
    textbooks: enrichment.textbooks,
    teachers: enrichment.teachers,
  }
}

export function OpsTaskWorkspace({ workspace = "todo" }: { workspace?: WorkspaceKey }) {
  const { user, role, loading } = useAuth()
  const pathname = usePathname()
  const params = useSearchParams()
  const fixture = workspace === "registration"
    ? shouldEnableRegistrationSubjectTrackFixture(process.env.NODE_ENV, params.get("fixture"))
    : workspace === "word_retest" && shouldEnableWordRetestBrowserFixture(params.get("fixture"), params.get("fixtureRole"))
  const actorScope = !loading && user?.id && user.role ? JSON.stringify([user.id, role]) : ""
  const previousActorScope = useRef(actorScope)
  // Invalidate before the new session's passive reads. All caches reject writes
  // from detached promises; capability/schema probes intentionally remain global.
  useLayoutEffect(() => {
    clearOpsTaskWorkspaceDataCache()
    if (previousActorScope.current && previousActorScope.current !== actorScope) {
      const params = new URLSearchParams(window.location.search)
      if (params.has("observationId")) params.delete("view")
      for (const key of ["taskId", "trackId", "appointmentId", "observationId", "taskPage", "taskPageType"]) params.delete(key)
      const search = params.toString()
      window.history.replaceState(window.history.state, "", `${window.location.pathname}${search ? `?${search}` : ""}`)
    }
    previousActorScope.current = actorScope
    return () => clearOpsTaskWorkspaceDataCache()
  }, [actorScope])
  if (!actorScope && !fixture) return <div role="status">사용자 정보를 확인하는 중입니다.</div>
  return <OpsTaskWorkspaceSession key={`${actorScope}:${pathname}:${workspace}:${fixture ? params.get("fixtureRole") : ""}`} workspace={workspace} />
}

function OpsTaskWorkspaceSession({ workspace }: { workspace: WorkspaceKey }) {
  const workspaceRef = useRef<HTMLDivElement>(null)
  const router = useRouter()
  const pathname = usePathname()
  const scopedTaskType = WORKSPACE_TASK_TYPE[workspace]
  const isTodoWorkspace = workspace === "todo"
  const isRegistrationWorkspace = workspace === "registration"
  const isWithdrawalWorkspace = workspace === "withdrawal"
  const isTransferWorkspace = workspace === "transfer"
  const isWordRetestWorkspace = workspace === "word_retest"
  const searchParams = useSearchParams()
  const requestedWithdrawalStudentId = isWithdrawalWorkspace && searchParams.get("create") === "withdrawal"
    ? searchParams.get("studentId") || ""
    : ""
  const { user, role: resolvedViewerRole, loading: authLoading, session, canManageAll, isAdmin, isStaff, isTeacher, isAssistant } = useAuth()
  const notificationSessionToken = session?.access_token || ""
  const currentUserId = user?.id || ""
  const navigationActorScope = JSON.stringify([currentUserId, resolvedViewerRole])
  const [navigationRestore, setNavigationRestore] = useState({ key: 0, page: 1, filtersKey: "", ready: false })
  const navigationBlockedRef = useRef(false)
  const pendingNavigationRestoreRef = useRef(false)
  const restoreScrollRef = useRef<number | null>(null)
  const registrationFixtureValue = searchParams.get("fixture")
  const registrationFixtureActionType = searchParams.get("fixtureActionType")
  const registrationFixtureActionDelayMs = searchParams.get("fixtureActionDelayMs")
  const registrationFixtureActionError = searchParams.get("fixtureActionError")
  const registrationFixtureFaultType = searchParams.get("fixtureFaultType")
  const registrationFixtureFaultTaskId = searchParams.get("fixtureFaultTaskId")
  const registrationFixtureFaultCanonicalRequestNote = searchParams.get("fixtureFaultCanonicalRequestNote")
  const registrationFixtureFaultError = searchParams.get("fixtureFaultError")
  const wordRetestFixtureValue = searchParams.get("fixture")
  const wordRetestFixtureRoleValue = searchParams.get("fixtureRole")
  const wordRetestFixtureRequested = isWordRetestWorkspace
    && shouldEnableWordRetestBrowserFixture(wordRetestFixtureValue, wordRetestFixtureRoleValue)
  const wordRetestFixtureViewer = useMemo(
    () => wordRetestFixtureRequested
      ? resolveWordRetestBrowserFixtureViewer(wordRetestFixtureRoleValue)
      : null,
    [wordRetestFixtureRequested, wordRetestFixtureRoleValue],
  )
  const registrationFixtureRequested = isRegistrationWorkspace
    && shouldEnableRegistrationSubjectTrackFixture(process.env.NODE_ENV, registrationFixtureValue)
  const registrationNotificationSessionToken = registrationFixtureRequested ? "" : notificationSessionToken
  const registrationCustomerMessageClient = useMemo(
    () => createRegistrationCustomerMessageClient({
      getAccessToken: async () => registrationNotificationSessionToken || null,
    }),
    [registrationNotificationSessionToken],
  )
  const [registrationFixtureModule, setRegistrationFixtureModule] = useState<RegistrationSubjectTrackFixtureModule | null>(null)
  const registrationFixtureStateRef = useRef<RegistrationSubjectTrackFixtureState | null>(null)
  const registrationFixtureCustomerMessageClientRef = useRef<RegistrationCustomerMessageClient | null>(null)
  const [registrationFixtureRevision, setRegistrationFixtureRevision] = useState(0)
  const [registrationFixtureRuntimeReady, setRegistrationFixtureRuntimeReady] = useState(false)
  useEffect(() => {
    if (!registrationFixtureRequested) {
      registrationFixtureStateRef.current = null
      registrationFixtureCustomerMessageClientRef.current = null
      setRegistrationFixtureModule(null)
      setRegistrationFixtureRuntimeReady(false)
      return
    }
    let disposed = false
    if (process.env.NODE_ENV !== "production") {
      void import("./registration-track-fixtures").then((fixtureModule) => {
        if (disposed) return
        registrationFixtureStateRef.current = fixtureModule.createRegistrationSubjectTrackFixtureState()
        setRegistrationFixtureModule(fixtureModule)
        setRegistrationFixtureRevision((current) => current + 1)
      })
    }
    return () => {
      disposed = true
      registrationFixtureStateRef.current = null
      setRegistrationFixtureRuntimeReady(false)
    }
  }, [registrationFixtureRequested])
  const registrationFixturePrepared = Boolean(
    registrationFixtureRequested
    && registrationFixtureModule
    && registrationFixtureStateRef.current,
  )
  const registrationFixtureEnabled = registrationFixturePrepared && registrationFixtureRuntimeReady
  const registrationFixtureViewer = registrationFixtureEnabled
    ? registrationFixtureModule?.resolveRegistrationSubjectTrackFixtureViewer(
        registrationFixtureStateRef.current!,
        searchParams.get("fixtureRole"),
      ) || null
    : null
  const initialWorkspaceData = wordRetestFixtureRequested && wordRetestFixtureViewer
    ? getWordRetestBrowserFixtureData(wordRetestFixtureViewer.viewerRole)
    : null
  const [workspaceData, setData] = useState<OpsTaskWorkspaceData | null>(() => initialWorkspaceData)
  const [workspaceLoading, setLoading] = useState(() => !initialWorkspaceData)
  const registrationFixtureTransitioning = registrationFixtureRequested !== registrationFixtureRuntimeReady
  const [registrationOptionsLoading, setRegistrationOptionsLoading] = useState(false)
  const [registrationOptionsError, setRegistrationOptionsError] = useState("")
  const [registrationSubjectCapabilities, setRegistrationSubjectCapabilities] = useState<readonly RegistrationSubjectCapability[]>(
    () => getRegistrationSubjectCompatibilityCapabilities(),
  )
  const [registrationSubjectCapabilityError, setRegistrationSubjectCapabilityError] = useState("")
  const [view, setView] = useState<ViewKey>("all")
  const [todoView, setTodoView] = useState<TodoViewKey>("inbox")
  const [withdrawalView, setWithdrawalView] = useState<WithdrawalViewKey>(() => {
    const initialFlow = searchParams.get("flow") || ""
    return isWithdrawalViewKey(initialFlow) ? initialFlow : "applicant"
  })
  const [registrationView, setRegistrationView] = useState<RegistrationWorkspaceViewKey>("inquiry")
  const [registrationObservationRuntime, setRegistrationObservationRuntime] = useState<RegistrationObservationRuntimeState>({
    runtimeVersion: 0,
    available: false,
  })
  const [registrationObservationRuntimeProbed, setRegistrationObservationRuntimeProbed] = useState(false)
  const [registrationObservationRuntimeError, setRegistrationObservationRuntimeError] = useState("")
  const registrationViewTabs = useMemo(() => REGISTRATION_VIEW_TABS, [])
  const registrationCalendarKindTabs = useMemo(() => REGISTRATION_CALENDAR_KIND_TABS, [])
  const [registrationMode, setRegistrationMode] = useState<RegistrationWorkspaceMode>("list")
  const [registrationConsultationOwnerScope, setRegistrationConsultationOwnerScope] = useState<RegistrationConsultationOwnerScope>("all")
  const [registrationSubjectScope, setRegistrationSubjectScope] = useState<RegistrationSubjectScope>("all")
  const [registrationCalendarKind, setRegistrationCalendarKind] = useState<RegistrationAppointmentCalendarKindFilter>("all")
  const [registrationCalendarKindCounts, setRegistrationCalendarKindCounts] = useState<RegistrationAppointmentCalendarKindCounts>({
    all: 0,
    level_test: 0,
    visit_consultation: 0,
    observation: 0,
  })
  const [registrationCalendarRefreshToken, setRegistrationCalendarRefreshToken] = useState(0)
  const [taskHistoryRevision, setTaskHistoryRevision] = useState(0)
  const [todoSort, setTodoSort] = useState<TodoSortKey>("due")
  const [requestedByFilter, setRequestedByFilter] = useState<TodoSelectFilterKey>("all")
  const [requestedTeamFilter, setRequestedTeamFilter] = useState<TodoSelectFilterKey>("all")
  const [assigneeFilter, setAssigneeFilter] = useState<TodoSelectFilterKey>("all")
  const [assigneeTeamFilter, setAssigneeTeamFilter] = useState<TodoSelectFilterKey>("all")
  const [taskFocus, setTaskFocus] = useState<TaskFocus>("none")
  const searchInput = useCommittedSearch("")
  const { value: query, reset: setQuery } = searchInput
  const [quickAddText, setQuickAddText] = useState("")
  const [showClosed, setShowClosed] = useState(false)
  const [wordRetestMode, setWordRetestMode] = useState<WordRetestMode>("assistant")
  const [wordRetestBranchFilter, setWordRetestBranchFilter] = useState<WordRetestBranchFilter>("all")
  const [wordRetestPeriodFilter, setWordRetestPeriodFilter] = useState<WordRetestPeriodFilter>("all")
  const [wordRetestCustomStartDate, setWordRetestCustomStartDate] = useState("")
  const [wordRetestCustomEndDate, setWordRetestCustomEndDate] = useState("")
  const [wordRetestTeacherFilter, setWordRetestTeacherFilter] = useState<WordRetestSelectFilterKey>("all")
  const [wordRetestClassFilter, setWordRetestClassFilter] = useState<WordRetestSelectFilterKey>("all")
  const [operationTablePageControls, setOperationTablePageControls] = useState<OperationTablePageControls>(EMPTY_OPERATION_TABLE_PAGE_CONTROLS)
  const { isColumnVisible: isWordRetestColumnVisible, columnSettingsControl: wordRetestColumnSettingsControl } = useDataTableColumns(
    "tips:word-retest:columns", WORD_RETEST_COLUMNS, { ready: isWordRetestWorkspace, title: "열 설정" },
  )
  const [wordRetestTablePageSort, setWordRetestTablePageSort] = useState<{ column: string | null; direction: "asc" | "desc" | null }>({ column: null, direction: null })
  const [wordRetestScoreDrafts, setWordRetestScoreDrafts] = useState<Record<string, WordRetestScoreDraft>>({})
  const wordRetestScoreBaselinesRef = useRef<Record<string, WordRetestScoreDraft>>({})
  const wordRetestScoreSavingRef = useRef(new Set<string>())
  const [wordRetestStudentIds, setWordRetestStudentIds] = useState<string[]>([])
  const [wordRetestSelectedTaskIds, setWordRetestSelectedTaskIds] = useState<Set<string>>(() => new Set())
  const [wordRetestManualOpen, setWordRetestManualOpen] = useState(false)
  const [formOpen, setFormOpen] = useState(false)
  const [formDetailStep, setFormDetailStep] = useState<FormDetailStepKey>("registration_contact")
  const [wordRetestEditMode, setWordRetestEditMode] = useState<WordRetestEditMode>("full")
  const [wordRetestEditIntent, setWordRetestEditIntent] = useState<WordRetestEditIntent>("standard_edit")
  const [wordRetestPendingFocus, setWordRetestPendingFocus] = useState<WordRetestPendingFocus>("")
  const [formDateTimePartial, setFormDateTimePartial] = useState(false)
  const [expectedRetestDraft, setExpectedRetestDraft] = useState<DateTimePickerDraftState>(EMPTY_DATE_TIME_PICKER_DRAFT)
  const expectedRetestDateTriggerRef = useRef<HTMLButtonElement>(null)
  const [detailOpen, setDetailOpen] = useState(false)
  const [registrationApplicationHost, setRegistrationApplicationHost] = useState<RegistrationApplicationHostState>({ kind: "closed" })
  const [editingTask, setEditingTask] = useState<OpsTask | null>(null)
  const [selectedTask, setSelectedTask] = useState<OpsTask | null>(null)
  const [generalTaskDetailRead, setGeneralTaskDetailRead] = useState<GeneralTaskDetailReadState>({ kind: "closed" })
  const generalTaskDetailReadRef = useRef<GeneralTaskDetailReadState>({ kind: "closed" })
  const [selectedRegistrationTrackId, setSelectedRegistrationTrackId] = useState<string | null>(null)
  const [selectedRegistrationAppointmentId, setSelectedRegistrationAppointmentId] = useState<string | null>(null)
  const [registrationDeepLinkedAttempt, setRegistrationDeepLinkedAttempt] = useState<RegistrationObservationAttempt | null>(null)
  const [registrationApplicationDirty, setRegistrationApplicationDirty] = useState(false)
  const selectedRegistrationTrackIdRef = useRef<string | null>(selectedRegistrationTrackId)
  selectedRegistrationTrackIdRef.current = selectedRegistrationTrackId
  const [registrationCaseDetail, setRegistrationCaseDetail] = useState<OpsRegistrationObservationCaseDetail | null>(null)
  const [registrationDetailLoadError, setRegistrationDetailLoadError] = useState("")
  const [form, setForm] = useState<OpsTaskInput>(() => cloneForm())
  const [registrationInitialWorkflowDraft, setRegistrationInitialWorkflowDraft] = useState<RegistrationInitialWorkflowDraft>(() => (
    createRegistrationInitialWorkflowDraft([])
  ))
  const registrationPersistence = FACT_ONLY_REGISTRATION_PERSISTENCE
  const formBaselineRef = useRef(serializeOpsTaskInput(form))
  const taskFormId = useId()
  const formOpenerRef = useRef<{ element: HTMLElement; pathname: string } | null>(null)
  const taskSearchInputRef = useRef<HTMLInputElement>(null)
  const [registrationRowFocus] = useState(createRegistrationRowFocus)
  const [saving, setSaving] = useState(false)
  const mutationLockRef = useRef<Set<string>>(new Set())
  const runWithMutationLock = async <T,>(key: string, action: () => Promise<T>): Promise<T | undefined> => {
    if (mutationLockRef.current.has(key)) return undefined
    mutationLockRef.current.add(key)
    try {
      return await action()
    } finally {
      mutationLockRef.current.delete(key)
    }
  }
  const [message, setMessage] = useState("")
  const [formCompletionBlockers, setFormCompletionBlockers] = useState<string[]>([])
  const [formCompletionIntent, setFormCompletionIntent] = useState<FormCompletionIntent | null>(null)
  const [confirmingFormClose, setConfirmingFormClose] = useState(false)
  const confirmingFormCloseRef = useRef(confirmingFormClose)
  confirmingFormCloseRef.current = confirmingFormClose
  const pendingRouteNavigationRef = useRef(false)
  const pendingLocalNavigationRef = useRef(false)
  const confirmRouteAfterCloseRef = useRef(false)
  const acceptedRouteNavigationRef = useRef(false)
  const formCloseReturnFocusRef = useRef<HTMLElement | null>(null)
  const workspaceMountedRef = useRef(false)
  const latestWorkspaceViewerIdRef = useRef(currentUserId)
  latestWorkspaceViewerIdRef.current = currentUserId
  const workspaceLoadGenerationRef = useRef(0)
  const workspaceLoadAbortControllerRef = useRef<AbortController | null>(null)
  const workspaceViewerGenerationRef = useRef(0)
  const workspaceDataViewerIdRef = useRef(currentUserId)
  const registrationTrackSelectionRef = useRef("")
  const selectedDetailLoadRef = useRef(0)
  const deepLinkTaskLoadRef = useRef("")
  const registrationObservationDeepLinkTargetRef = useRef<RegistrationObservationDirectTarget | null>(null)
  const registrationObservationLoadOwnershipRef = useRef(createRegistrationObservationAsyncOwnership())
  const registrationObservationRuntimeVersionRef = useRef(registrationObservationRuntime.runtimeVersion)
  registrationObservationRuntimeVersionRef.current = registrationObservationRuntime.runtimeVersion
  useRegistrationObservationAsyncOwnershipLifecycle({
    ownership: registrationObservationLoadOwnershipRef.current,
    viewerId: currentUserId,
    runtimeVersion: registrationObservationRuntime.runtimeVersion,
  })
  const registrationCreateAttemptRef = useRef<RegistrationCreateAttempt | null>(null)
  const registrationCommittedReceiptRef = useRef<RegistrationCommittedReceipt | null>(null)
  const registrationCloseDeepLinkRestoreRef = useRef<{
    taskId: string
    focusTrackId: string | null
    appointmentId: string | null
  } | null>(null)
  const pushedTaskDetailHistoryUrlRef = useRef("")
  const registrationCloseHistoryRestoreRef = useRef<"forward" | "replace">("replace")
  const withdrawalCreateHandledRef = useRef("")
  const openCreateRef = useRef<((type: OpsTaskType, initialValues?: Partial<OpsTaskInput>) => Promise<void>) | null>(null)
  const registrationOptionsLoadedRef = useRef(false)
  const registrationOptionsLoadGenerationRef = useRef(0)
  const registrationOptionsDataRef = useRef<OpsTaskWorkspaceOptionData | null>(null)
  const taskOptionsLoadedKeyRef = useRef("")
  const taskOptionsLoadGenerationRef = useRef(0)
  const taskOptionsDataRef = useRef<OpsTaskWorkspaceOptionData | null>(null)
  const [notice, setNotice] = useState("")
  const [latestGoogleChatEventId, setLatestGoogleChatEventId] = useState<string | null>(null)
  const [commentBody, setCommentBody] = useState("")
  const [attachmentName, setAttachmentName] = useState("")
  const [attachmentLink, setAttachmentLink] = useState("")

  const dispatchLegacyOpsTaskSources = useCallback(async function dispatchLegacyOpsTaskSources(sourceEventIds: string[], sessionToken: string) {
    if (isTodoWorkspace || isWordRetestWorkspace) return []
    const eventIds = await dispatchLegacyOpsTaskSourcesRequest(sourceEventIds, sessionToken)
    setLatestGoogleChatEventId(eventIds[eventIds.length - 1] || null)
    return eventIds
  }, [isTodoWorkspace, isWordRetestWorkspace])
  const [deleteTarget, setDeleteTarget] = useState<OpsTask | null>(null)
  const [bulkDeleteTargets, setBulkDeleteTargets] = useState<OpsTask[]>([])
  const [statusUndo, setStatusUndo] = useState<StatusUndoState | null>(null)
  const formMemoId = useId()
  const attachmentNameId = useId()
  const attachmentLinkId = useId()
  const quickAddInputRef = useRef<HTMLInputElement | null>(null)
  const autoAbsentWordRetestIdsRef = useRef<Set<string>>(new Set())
  const wordRetestTeacherFilterTouchedRef = useRef(false)
  const deferredOpsQuery = useDeferredValue(isRegistrationWorkspace ? "" : query)
  const deferredQuery = isRegistrationWorkspace ? searchInput.committed : deferredOpsQuery
  const registrationSearchPending = isRegistrationWorkspace && query !== searchInput.committed

  const currentUserLabel = useMemo(
    () => [user?.name, user?.email, user?.loginId].map((value) => String(value || "").trim()).find(Boolean) || "",
    [user?.email, user?.loginId, user?.name],
  )
  const currentUserTeam = useMemo(
    () => [
      (user as { teacherTeam?: string; teacher_team?: string; team?: string } | null)?.teacherTeam,
      (user as { teacherTeam?: string; teacher_team?: string; team?: string } | null)?.teacher_team,
      (user as { teacherTeam?: string; teacher_team?: string; team?: string } | null)?.team,
    ].map((value) => String(value || "").trim()).find(Boolean) || "",
    [user],
  )
  const currentUserContext = useMemo(() => ({
    currentUserId,
    currentUserLabel,
    currentUserTeam,
  }), [currentUserId, currentUserLabel, currentUserTeam])
  const wordRetestViewerId = wordRetestFixtureViewer?.viewerId || currentUserId
  const wordRetestViewerRole: WordRetestBrowserFixtureRole | "staff" = wordRetestFixtureViewer?.viewerRole
    || (isAdmin ? "admin" : isStaff ? "staff" : isTeacher ? "teacher" : "assistant")
  const canDelete = canManageAll || isStaff
  const registrationViewerId = registrationFixtureEnabled
    ? registrationFixtureViewer?.viewerId || ""
    : currentUserId
  const registrationViewerRole = registrationFixtureEnabled
    ? registrationFixtureViewer?.viewerRole || "assistant"
    : isAdmin
      ? "admin"
      : isStaff
        ? "staff"
        : isTeacher
          ? "teacher"
          : "assistant"
  const canManageRegistrationWorkflow = registrationFixtureEnabled
    ? ["admin", "staff"].includes(registrationFixtureViewer?.viewerRole || "")
    : canManageAll || isStaff
  const canManageWithdrawalWorkflow = canManageAll || isStaff
  const canManageTransferWorkflow = canManageAll || isStaff
  const operationalReadOnly = isTeacherReadOnlyTask(resolvedViewerRole, scopedTaskType)
  const canDeleteTask = useCallback(
    (task: OpsTask) => {
      if (task.type === "registration" && isRegistrationCompletionImmutable(task.registration?.pipelineStatus)) return false
      if (task.type === "registration" && (task.registrationTracks?.length || 0) > 0) {
        return canDeleteRegistrationCase(task, registrationViewerRole)
      }
      const isOwnGeneralTask = (
        task.type === "general" &&
        Boolean(currentUserId) &&
        [task.requestedBy, task.assigneeId, task.secondaryAssigneeId].includes(currentUserId)
      )

      if (isAdmin || isOwnGeneralTask) return true
      return canDelete && (task.type === "general" || !isClosedOpsTask(task))
    },
    [canDelete, currentUserId, isAdmin, registrationViewerRole],
  )
  const workspaceLabel = WORKSPACE_LABELS[workspace]
  const taskPageFilterDraft = useMemo<OpsTaskPageFilters>(() => {
    if (scopedTaskType === "registration") {
      return {
        taskType: "registration",
        search: deferredQuery,
        statuses: [],
        view: registrationView,
        consultationOwnerId: null,
        registrationScope: { subject: registrationSubjectScope, owner: registrationConsultationOwnerScope },
      }
    }
    if (scopedTaskType === "withdrawal" || scopedTaskType === "transfer") {
      const controls = sanitizeOperationalCommonControls(scopedTaskType, operationTablePageControls, operationalReadOnly)
      return {
        taskType: scopedTaskType,
        search: controls.search,
        statuses: [],
        view: withdrawalView,
        subject: controls.subject,
        teacher: controls.teacher,
        period: withdrawalView === "closed" ? controls.period : "all",
        dateFrom: withdrawalView === "closed" && controls.period === "custom" ? controls.dateFrom : null,
        dateTo: withdrawalView === "closed" && controls.period === "custom" ? controls.dateTo : null,
        filterColumn: controls.filterColumn as never,
        sortColumn: controls.sortColumn as never,
        sortDirection: controls.sortDirection,
      } as OpsTaskPageFilters
    }
    if (scopedTaskType === "word_retest") {
      return {
        taskType: "word_retest",
        search: deferredQuery,
        statuses: [],
        queue: wordRetestMode,
        branch: wordRetestBranchFilter === "all" ? null : wordRetestBranchFilter,
        period: wordRetestPeriodFilter,
        dateFrom: wordRetestPeriodFilter === "custom" ? wordRetestCustomStartDate || null : null,
        dateTo: wordRetestPeriodFilter === "custom" ? wordRetestCustomEndDate || null : null,
        teacherId: wordRetestTeacherFilter === "all" ? null : wordRetestTeacherFilter,
        classId: wordRetestClassFilter === "all" ? null : wordRetestClassFilter,
        includeClosed: showClosed,
        tableSortColumn: wordRetestTablePageSort.column as never,
        tableSortDirection: wordRetestTablePageSort.direction,
      }
    }
    return {
      taskType: "general",
      search: deferredQuery,
      statuses: [],
      queue: todoView,
      requestedById: requestedByFilter === "all" ? null : requestedByFilter,
      requestedTeam: requestedTeamFilter === "all" ? null : requestedTeamFilter,
      assigneeId: assigneeFilter === "all" ? null : assigneeFilter,
      assigneeTeam: assigneeTeamFilter === "all" ? null : assigneeTeamFilter,
      focus: taskFocus,
      sort: todoSort,
    }
  }, [
    assigneeFilter,
    assigneeTeamFilter,
    deferredQuery,
    operationTablePageControls,
    operationalReadOnly,
    registrationConsultationOwnerScope,
    registrationSubjectScope,
    registrationView,
    requestedByFilter,
    requestedTeamFilter,
    scopedTaskType,
    showClosed,
    taskFocus,
    todoSort,
    todoView,
    withdrawalView,
    wordRetestBranchFilter,
    wordRetestClassFilter,
    wordRetestCustomEndDate,
    wordRetestCustomStartDate,
    wordRetestMode,
    wordRetestPeriodFilter,
    wordRetestTablePageSort,
    wordRetestTeacherFilter,
  ])

  const taskPageFilters = useOpsTaskPeriodFilters(taskPageFilterDraft, JSON.stringify([navigationActorScope, pathname, scopedTaskType]))
  const taskStatsRequestScope = getOpsTaskPageStatsScope(taskPageFilters)
  const taskStatsRequestFilters = useMemo<OpsTaskPageFilters>(
    () => JSON.parse(taskStatsRequestScope), [taskStatsRequestScope],
  )
  const numberedServerPage = !registrationFixtureRequested && !wordRetestFixtureRequested
  const fixturePageSize = useDataTablePageSize(`ops-task:${scopedTaskType}`)
  const [fixturePage, setFixturePage] = useState(1)
  useEffect(() => { setFixturePage(1) }, [taskPageFilters, fixturePageSize.pageSize])
  const restoreListNavigation = useCallback(() => {
    const saved = readOpsTaskListNavigation(window.history.state, navigationActorScope, pathname, scopedTaskType)
    const params = new URLSearchParams(window.location.search)
    let filters = saved?.filters
    // A copied history entry can accompany an incoming URL with new route-owned
    // controls. Keep local controls, but never wait for a stale URL value to win.
    if (filters?.taskType === "general") {
      const route = getTodoRouteState(params)
      const focus = params.get("focus") || ""
      filters = { ...filters, ...(route ? { queue: route.list, sort: route.sort || (route.status ? "status" : "due") } : {}),
        ...(isTaskFocus(focus) ? { focus } : {}) }
    } else if (filters?.taskType === "registration") {
      const view = normalizeRegistrationViewKey(params.get("flow") || "") || filters.view
      const { ownerScope, subject } = registrationListRoute(params, view)
      filters = { ...filters, view, consultationOwnerId: null, registrationScope: { subject, owner: ownerScope } }
    } else if (filters?.taskType === "word_retest") {
      const role = params.get("role") || ""
      const branch = params.get("branch") || ""
      const period = params.get("period") || ""
      const resolvedPeriod = isWordRetestPeriodFilterKey(period) ? period : "all"
      filters = { ...filters, queue: isAssistant ? "assistant" : isWordRetestModeKey(role) ? role : wordRetestViewerRole === "teacher" ? "teacher" : "assistant",
        branch: isWordRetestBranchFilterKey(branch) ? branch === "all" ? null : branch : filters.branch,
        period: resolvedPeriod, dateFrom: resolvedPeriod === "custom" ? toDateKey(params.get("from") || "") || null : null,
        dateTo: resolvedPeriod === "custom" ? toDateKey(params.get("to") || "") || null : null }
    } else if (filters) {
      const view = params.get("flow") || ""
      if (isWithdrawalViewKey(view)) filters = { ...filters, view }
    }
    if (filters && (filters.taskType === "transfer" || filters.taskType === "withdrawal")) {
      const legacyDay = filters.period === "today" ? isoToSeoulDateTimeInput(new Date().toISOString()).slice(0, 10) : ""
      if (legacyDay) filters = { ...filters, period: "custom", dateFrom: legacyDay, dateTo: legacyDay }
      filters = sanitizeOperationalCommonControls(filters.taskType, filters, operationalReadOnly)
      if (filters.view !== "closed") filters = { ...filters, period: "all", dateFrom: null, dateTo: null }
    }
    const routeChanged = Boolean(saved && JSON.stringify(filters) !== JSON.stringify(saved.filters))
    if (filters) {
      setQuery(filters.search)
      if (filters.taskType === "general") {
        setTodoView(filters.queue)
        setTodoSort(filters.sort)
        setRequestedByFilter(filters.requestedById || "all")
        setRequestedTeamFilter(filters.requestedTeam || "all")
        setAssigneeFilter(filters.assigneeId || "all")
        setAssigneeTeamFilter(filters.assigneeTeam || "all")
        setTaskFocus(filters.focus)
      } else if (filters.taskType === "registration") {
        setRegistrationView(filters.view)
        const route = registrationListRoute(params, filters.view)
        setRegistrationConsultationOwnerScope(route.ownerScope)
        setRegistrationSubjectScope(route.subject)
      } else if (filters.taskType === "word_retest") {
        setWordRetestMode(filters.queue)
        setWordRetestBranchFilter(isWordRetestBranchFilterKey(filters.branch || "") ? filters.branch as WordRetestBranchFilter : "all")
        setWordRetestPeriodFilter(filters.period)
        setWordRetestCustomStartDate(filters.dateFrom || "")
        setWordRetestCustomEndDate(filters.dateTo || "")
        setWordRetestTeacherFilter(filters.teacherId || "all")
        setWordRetestClassFilter(filters.classId || "all")
        setShowClosed(filters.includeClosed)
        setWordRetestTablePageSort({ column: filters.tableSortColumn, direction: filters.tableSortDirection })
      } else {
        setWithdrawalView(filters.view)
        setOperationTablePageControls({ search: filters.search, subject: filters.subject, teacher: filters.teacher,
          period: filters.view === "closed" ? filters.period : "week", dateFrom: filters.dateFrom || "", dateTo: filters.dateTo || "",
          filterColumn: filters.filterColumn, sortColumn: filters.sortColumn, sortDirection: filters.sortDirection })
      }
    }
    const urlPage = Number(params.get("taskPage"))
    const page = routeChanged ? 1 : saved?.page ?? (!window.history.state?.tipsOpsTaskList && params.get("taskPageType") === scopedTaskType && Number.isInteger(urlPage) && urlPage >= 1 && urlPage <= 2147483647 ? urlPage : 1)
    restoreScrollRef.current = saved?.scrollY ?? null
    pendingNavigationRestoreRef.current = false
    setNavigationRestore((current) => ({ key: current.key + 1, page, filtersKey: filters ? JSON.stringify(filters) : "", ready: true }))
  }, [isAssistant, navigationActorScope, operationalReadOnly, pathname, scopedTaskType, setQuery, wordRetestViewerRole])
  useEffect(() => { restoreListNavigation() }, [restoreListNavigation])
  const filtersReady = !navigationRestore.filtersKey || navigationRestore.filtersKey === JSON.stringify(taskPageFilters)
  useEffect(() => {
    if (filtersReady && navigationRestore.filtersKey) setNavigationRestore((current) => ({ ...current, filtersKey: "" }))
  }, [filtersReady, navigationRestore.filtersKey])
  const commitListPage = useCallback(({ scope, page, pageSize }: { scope: string; page: number; pageSize: DataTablePageSize }) => {
    if (pendingNavigationRestoreRef.current) return
    const { filters } = JSON.parse(scope) as { filters: OpsTaskPageFilters }
    writeOpsTaskListNavigation(window, { version: 1, actorScope: navigationActorScope, pathname, filters, page, pageSize, scrollY: restoreScrollRef.current ?? window.scrollY })
    if (restoreScrollRef.current !== null) {
      window.scrollTo({ top: restoreScrollRef.current })
      restoreScrollRef.current = null
    }
  }, [navigationActorScope, pathname])
  const numberedScopeReady = numberedServerPage && !authLoading && Boolean(currentUserId && user?.role) && navigationRestore.ready && filtersReady
  const numberedPage = useOpsTaskNumberedPage({
    viewerId: currentUserId,
    viewerRole: resolvedViewerRole,
    filters: taskPageFilters,
    enabled: numberedScopeReady,
    restoredPage: navigationRestore.page,
    restorationKey: String(navigationRestore.key),
    onPageCommit: commitListPage,
  })
  // The read controller retains its last accepted page for same-scope refresh.
  // New committed filter scopes must never expose that page's row actions.
  const registrationScopeUnaccepted = isRegistrationWorkspace && numberedServerPage
    && (registrationSearchPending || !numberedScopeReady || numberedPage.scope !== numberedPage.requestedScope)
  const registrationListReadError = numberedScopeReady && !registrationSearchPending ? numberedPage.currentScopeError : null
  const commonReadDenied = operationalReadOnly && isNumberedPagePermissionError(numberedPage.error)
  useEffect(() => {
    if (!commonReadDenied) return
    // Revoke both accepted detail and any read already in flight with this page.
    selectedDetailLoadRef.current += 1
    workspaceLoadGenerationRef.current += 1
    workspaceLoadAbortControllerRef.current?.abort()
    setSelectedTask(null)
    setDetailOpen(false)
    setRegistrationApplicationHost({ kind: "closed" })
    setData(null)
  }, [commonReadDenied])
  const acceptedOperationView = (isWithdrawalWorkspace || isTransferWorkspace) && numberedPage.scope
    ? (JSON.parse(numberedPage.scope) as { filters: Extract<OpsTaskPageFilters, { taskType: "transfer" | "withdrawal" }> }).filters.view
    : null
  // A retained history page must never become rows in an active queue (or vice
  // versa). Keep normal stale-while-refresh behavior within a single queue.
  const staleOperationQueue = acceptedOperationView !== null && (acceptedOperationView === "closed") !== (withdrawalView === "closed")
  const loading = (numberedServerPage
    ? (numberedPage.scope === null || staleOperationQueue) && numberedPage.loading
    : workspaceLoading) || registrationFixtureTransitioning
  const data = useMemo(() => {
    if (!numberedServerPage) return workspaceData
    if (numberedPage.scope === null && !workspaceData) return null
    const next = { ...(workspaceData || emptyOpsTaskWorkspaceData), tasks: numberedPage.rows }
    if (numberedPage.pairsRegistrationStats) next.stats = numberedPage.registrationStats ?? undefined
    const options = isRegistrationWorkspace ? registrationOptionsDataRef.current : taskOptionsDataRef.current
    return options ? mergeOpsTaskWorkspaceOptionData(next, options) : next
  }, [isRegistrationWorkspace, numberedPage.pairsRegistrationStats, numberedPage.registrationStats, numberedPage.rows, numberedPage.scope, numberedServerPage, workspaceData])

  const replaceRegistrationFixtureState = useCallback((nextState: RegistrationSubjectTrackFixtureState) => {
    registrationFixtureStateRef.current = nextState
    setRegistrationFixtureRevision((current) => current + 1)
  }, [])

  useLayoutEffect(() => {
    setRegistrationFixtureRuntimeReady(false)
    if (!registrationFixturePrepared || !registrationFixtureModule || !registrationFixtureStateRef.current) return
    const adapter = registrationFixtureModule.createRegistrationSubjectTrackFixtureAdapter({
      getState: () => {
        if (!registrationFixtureStateRef.current) throw new Error("registration_subject_track_fixture_not_ready")
        return registrationFixtureStateRef.current
      },
      replaceState: replaceRegistrationFixtureState,
    })
    const registrationFixtureActionBehavior = registrationFixtureModule
      .parseRegistrationSubjectTrackFixtureQueryActionBehavior({
        enabled: registrationFixturePrepared,
        type: registrationFixtureActionType,
        delayMs: registrationFixtureActionDelayMs,
        error: registrationFixtureActionError,
      })
    if (registrationFixtureActionBehavior) adapter.debugSetNextActionBehavior?.(registrationFixtureActionBehavior)
    const registrationFixtureFault = registrationFixtureModule
      .parseRegistrationSubjectTrackFixtureQueryFault({
        enabled: registrationFixturePrepared,
        type: registrationFixtureFaultType,
        taskId: registrationFixtureFaultTaskId,
        canonicalRequestNote: registrationFixtureFaultCanonicalRequestNote,
        error: registrationFixtureFaultError,
      })
    if (registrationFixtureFault) adapter.debugSetNextFault?.(registrationFixtureFault)
    registrationFixtureCustomerMessageClientRef.current = adapter.customerMessageClient
    const uninstallFixtureRuntime = installRegistrationSubjectTrackFixtureRuntime(
      process.env.NODE_ENV,
      registrationFixtureValue,
      adapter,
    )
    setRegistrationFixtureRuntimeReady(true)
    setRegistrationFixtureRevision((current) => current + 1)
    return () => {
      setRegistrationFixtureRuntimeReady(false)
      registrationFixtureCustomerMessageClientRef.current = null
      setData(null)
      setLoading(true)
      uninstallFixtureRuntime()
    }
  }, [
    registrationFixtureActionDelayMs,
    registrationFixtureActionError,
    registrationFixtureActionType,
    registrationFixtureFaultCanonicalRequestNote,
    registrationFixtureFaultError,
    registrationFixtureFaultTaskId,
    registrationFixtureFaultType,
    registrationFixturePrepared,
    registrationFixtureModule,
    registrationFixtureValue,
    replaceRegistrationFixtureState,
  ])

  const [supplementRevision, setSupplementRevision] = useState(0)
  const [supplementScope, setTaskStatsFilterScope] = useState<string | null>(null)
  // An empty page already has a dedicated conflict state. A positive page
  // can race a save too. Keep its rows, withhold conflicting counts and
  // offer the same explicit retry, including the original search focus.
  const registrationTotalsDisagree = numberedServerPage && numberedPage.pairsRegistrationStats
    && numberedPage.totalCount !== null && numberedPage.totalCount > 0
    && numberedPage.registrationStats != null && numberedPage.totalCount !== numberedPage.registrationStats.total
  const taskStatsFilterScope = numberedServerPage && numberedPage.pairsRegistrationStats
    ? (numberedPage.registrationStats && !registrationTotalsDisagree && numberedPage.scope
      ? JSON.stringify((JSON.parse(numberedPage.scope) as { filters: OpsTaskPageFilters }).filters) : null)
    : supplementScope
  const recoverOperationStats = isTransferWorkspace || isWithdrawalWorkspace
  const [operationStatsRetryRevision, setOperationStatsRetryRevision] = useState(0)
  const [operationStatsState, setOperationStatsState] = useState<{ scope: string; status: "loading" | "ready" | "error" }>({ scope: "", status: "loading" })
  const acceptedOperationStatsRef = useRef<{ scope: string; stats: NonNullable<OpsTaskWorkspaceData["stats"]> } | null>(null)
  const operationStatsRetryLockRef = useRef(false)
  const operationSearchRef = useRef<HTMLInputElement>(null)
  const refreshNumberedPage = numberedPage.refresh
  const reload = useCallback(async (_force = false, _showPending = true) => {
    void _force
    void _showPending
    if (!workspaceMountedRef.current) return
    if (wordRetestFixtureRequested && wordRetestFixtureViewer) {
      setData(getWordRetestBrowserFixtureData(wordRetestFixtureViewer.viewerRole))
      setLoading(false)
      return
    }
    if (registrationFixtureRequested) {
      if (registrationFixtureEnabled) {
        const fixtureData = registrationFixtureStateRef.current!.workspaceData
        setData(registrationOptionsDataRef.current
          ? mergeOpsTaskWorkspaceOptionData(fixtureData, registrationOptionsDataRef.current)
          : fixtureData)
        setLoading(false)
      }
      return
    }
    setSupplementRevision((current) => current + 1)
    await refreshNumberedPage()
  }, [refreshNumberedPage, registrationFixtureEnabled, registrationFixtureRequested, wordRetestFixtureRequested, wordRetestFixtureViewer])

  useEffect(() => {
    if (!numberedScopeReady || commonReadDenied) {
      if (commonReadDenied) acceptedOperationStatsRef.current = null
      operationStatsRetryLockRef.current = false
      return
    }
    const controller = new AbortController()
    workspaceLoadAbortControllerRef.current = controller
    const generation = ++workspaceLoadGenerationRef.current
    const current = () => workspaceMountedRef.current && !controller.signal.aborted && workspaceLoadGenerationRef.current === generation
    const retained = recoverOperationStats && acceptedOperationStatsRef.current?.scope === taskStatsRequestScope
      ? acceptedOperationStatsRef.current.stats : undefined
    setTaskStatsFilterScope(retained ? taskStatsRequestScope : null)
    setData((current) => current ? { ...current, stats: retained } : current)
    if (recoverOperationStats) setOperationStatsState({ scope: taskStatsRequestScope, status: "loading" })
    const cancel = () => { controller.abort(); workspaceLoadGenerationRef.current += 1; operationStatsRetryLockRef.current = false }
    // The numbered hook already pairs active pages with stats. History is lookahead-only.
    if (taskStatsRequestFilters.taskType === "registration") {
      void probeRegistrationSubjectTrackRuntime().then((registrationRuntime) => {
        if (registrationRuntime && current()) setData((data) => mergeOpsTaskPageSupplement(data || emptyOpsTaskWorkspaceData, { registrationRuntime }))
      }).catch(() => undefined)
      return cancel
    }
    const stats = startOpsTaskPageStatsSupplementLoad({
      filters: taskStatsRequestFilters, viewerId: currentUserId, signal: controller.signal,
      onError: () => {
        if (recoverOperationStats && current()) {
          operationStatsRetryLockRef.current = false
          setOperationStatsState({ scope: taskStatsRequestScope, status: "error" })
        }
      },
    })
    void stats.then((stats) => {
      if (stats && current()) {
        setTaskStatsFilterScope(JSON.stringify(taskStatsRequestFilters))
        setData((data) => mergeOpsTaskPageSupplement(data || emptyOpsTaskWorkspaceData, { stats }))
        if (recoverOperationStats) {
          acceptedOperationStatsRef.current = { scope: taskStatsRequestScope, stats }
          operationStatsRetryLockRef.current = false
          setOperationStatsState({ scope: taskStatsRequestScope, status: "ready" })
        }
      }
    })
    return cancel
  }, [commonReadDenied, currentUserId, numberedScopeReady, supplementRevision, taskStatsRequestFilters, taskStatsRequestScope, recoverOperationStats, operationStatsRetryRevision])

  const refreshFirstTaskPageAfterMutation = useCallback(async () => {
    await reload(true, false)
  }, [reload])

  useEffect(() => {
    workspaceMountedRef.current = true
    return () => {
      workspaceMountedRef.current = false
      latestWorkspaceViewerIdRef.current = ""
      selectedDetailLoadRef.current += 1
      taskOptionsLoadGenerationRef.current += 1
      registrationOptionsLoadGenerationRef.current += 1
      workspaceViewerGenerationRef.current += 1
    }
  }, [])

  const deferRegistrationWorkspaceLoad = isRegistrationWorkspace && shouldDeferRegistrationWorkspaceLoad({
    viewerId: registrationViewerId,
    taskId: searchParams.get("taskId") || "",
    trackId: searchParams.get("trackId") || "",
    appointmentId: searchParams.get("appointmentId") || "",
    workspaceReady: Boolean(data && workspaceDataViewerIdRef.current === currentUserId),
    applicationHostKind: registrationApplicationHost.kind,
  })

  useEffect(() => {
    if (numberedServerPage || deferRegistrationWorkspaceLoad) return
    void reload()
    return () => {
      workspaceLoadGenerationRef.current += 1
      workspaceLoadAbortControllerRef.current?.abort()
      workspaceLoadAbortControllerRef.current = null
      registrationOptionsLoadGenerationRef.current += 1
      setRegistrationOptionsLoading(false)
    }
  }, [deferRegistrationWorkspaceLoad, numberedServerPage, reload])

  const ensureRegistrationOptions = useCallback(async (force = false) => {
    if (registrationFixtureRequested && !registrationFixtureEnabled) return false
    if (registrationFixtureEnabled) {
      setRegistrationOptionsLoading(true)
      setRegistrationOptionsError("")
      try {
        const fixtureOptions = loadRegistrationSubjectTrackFixtureOptionData()
        if (!fixtureOptions) throw new Error("registration_subject_track_fixture_runtime_not_ready")
        const enrichmentData = await fixtureOptions
        registrationOptionsLoadedRef.current = true
        registrationOptionsDataRef.current = enrichmentData
        setRegistrationOptionsLoading(false)
        setData((current) => mergeOpsTaskWorkspaceOptionData(
          current || registrationFixtureStateRef.current!.workspaceData,
          enrichmentData,
        ))
        return true
      } catch (error) {
        registrationOptionsLoadedRef.current = false
        registrationOptionsDataRef.current = null
        setRegistrationOptionsError(error instanceof Error ? error.message : "선택 정보를 불러오지 못했습니다.")
        setRegistrationOptionsLoading(false)
        return false
      }
    }
    // Teacher rows already carry the permitted labels. The edit catalogs
    // include raw profile and class data and must never back a common read.
    if (!canManageRegistrationWorkflow || operationalReadOnly) return false
    if (
      !isRegistrationWorkspace
      || latestWorkspaceViewerIdRef.current !== currentUserId
      || (!force && registrationOptionsLoadedRef.current)
    ) return registrationOptionsLoadedRef.current
    const loadGeneration = ++registrationOptionsLoadGenerationRef.current
    const hasAuthoritativeCatalog = registrationOptionsLoadedRef.current
      && registrationOptionsDataRef.current?.directorCatalogStatus === "authoritative"
    if (!hasAuthoritativeCatalog) setRegistrationOptionsLoading(true)
    setRegistrationOptionsError("")

    try {
      const enrichmentData = await loadOpsTaskWorkspaceOptionData({
        taskType: scopedTaskType,
        viewerId: currentUserId,
        viewerRole: resolvedViewerRole,
        omitTextbooks: true,
        force,
      })
      if (
        latestWorkspaceViewerIdRef.current !== currentUserId
        || registrationOptionsLoadGenerationRef.current !== loadGeneration
      ) return false

      if (!enrichmentData.schemaReady) {
        setRegistrationOptionsError(enrichmentData.error || "선택 정보를 불러오지 못했습니다.")
        return false
      }

      registrationOptionsLoadedRef.current = true
      registrationOptionsDataRef.current = enrichmentData
      setData((current) => mergeOpsTaskWorkspaceOptionData(current || emptyOpsTaskWorkspaceData, enrichmentData))
      return enrichmentData.directorCatalogStatus === "authoritative"
    } finally {
      if (registrationOptionsLoadGenerationRef.current === loadGeneration) {
        setRegistrationOptionsLoading(false)
      }
    }
  }, [canManageRegistrationWorkflow, currentUserId, isRegistrationWorkspace, operationalReadOnly, registrationFixtureEnabled, registrationFixtureRequested, scopedTaskType, resolvedViewerRole])

  const retryRegistrationOptions = useCallback(async () => {
    registrationOptionsLoadedRef.current = false
    registrationOptionsDataRef.current = null
    return ensureRegistrationOptions(true)
  }, [ensureRegistrationOptions])

  const handlePreloadRegistrationApplication = useCallback(() => {
    void preloadRegistrationApplication()
  }, [])

  const ensureTaskOptions = useCallback(async (force = false) => {
    if (isRegistrationWorkspace || !currentUserId) return null
    const optionsKey = `${scopedTaskType}:${currentUserId}:${resolvedViewerRole}`
    if (!force && taskOptionsLoadedKeyRef.current === optionsKey) return taskOptionsDataRef.current
    const loadGeneration = ++taskOptionsLoadGenerationRef.current
    const enrichmentData = await loadOpsTaskWorkspaceOptionData({
      taskType: scopedTaskType,
      viewerId: currentUserId,
      viewerRole: resolvedViewerRole,
      force,
    })
    if (
      latestWorkspaceViewerIdRef.current !== currentUserId
      || taskOptionsLoadGenerationRef.current !== loadGeneration
    ) return null
    if (!enrichmentData.schemaReady) {
      setMessage(enrichmentData.error || "선택 정보를 불러오지 못했습니다.")
      return null
    }
    taskOptionsLoadedKeyRef.current = optionsKey
    taskOptionsDataRef.current = enrichmentData
    setData((current) => mergeOpsTaskWorkspaceOptionData(current || emptyOpsTaskWorkspaceData, enrichmentData))
    return enrichmentData
  }, [currentUserId, isRegistrationWorkspace, scopedTaskType, resolvedViewerRole])

  useEffect(() => {
    if (
      !isRegistrationWorkspace
      || registrationMode !== "list"
      || !REGISTRATION_VIEWS_REQUIRING_LINKED_LABELS.has(getRegistrationListLayoutView(registrationView))
      || !registrationFixtureRequested
    ) return
    void ensureRegistrationOptions()
  }, [ensureRegistrationOptions, isRegistrationWorkspace, registrationFixtureRequested, registrationMode, registrationView])

  useEffect(() => {
    // Registration controls update native history immediately. During startup
    // the observation probe may re-run this effect before Next has caught up.
    const routeParams = isRegistrationWorkspace ? new URLSearchParams(window.location.search) : searchParams
    const nextView = routeParams.get("view")
    const nextFocus = routeParams.get("focus")
    const nextWordRetestRole = routeParams.get("role") || ""
    const nextWordRetestBranch = routeParams.get("branch") || ""
    const nextWordRetestPeriod = routeParams.get("period") || ""
    const nextWordRetestFrom = routeParams.get("from") || ""
    const nextWordRetestTo = routeParams.get("to") || ""
    const nextWorkflowFlow = routeParams.get("flow") || ""
    const nextTodoRouteState = isTodoWorkspace ? getTodoRouteState(searchParams) : null
    if (nextTodoRouteState) {
      setTodoView(nextTodoRouteState.list)
      setTodoSort(nextTodoRouteState.sort || (nextTodoRouteState.status ? "status" : "due"))
    } else if (isRegistrationWorkspace) {
      setRegistrationMode(nextView === "calendar" ? "calendar" : "list")
      const normalizedRegistrationView = normalizeRegistrationViewKey(nextWorkflowFlow)
      if (normalizedRegistrationView) setRegistrationView(normalizedRegistrationView)
      setRegistrationCalendarKind(normalizeRegistrationWorkspaceCalendarKind(
        routeParams.get("kind"),
        registrationObservationRuntime.runtimeVersion,
      ))
      if (nextView !== "calendar") {
        const route = registrationListRoute(routeParams, normalizedRegistrationView || "inquiry")
        setRegistrationConsultationOwnerScope(route.ownerScope)
        setRegistrationSubjectScope(route.subject)
      }
    } else if (isWithdrawalWorkspace || isTransferWorkspace) {
      if (isWithdrawalViewKey(nextWorkflowFlow)) setWithdrawalView(nextWorkflowFlow)
    } else if (isWordRetestWorkspace) {
      if (isAssistant) setWordRetestMode("assistant")
      else if (isWordRetestModeKey(nextWordRetestRole)) setWordRetestMode(nextWordRetestRole)
      if (isWordRetestBranchFilterKey(nextWordRetestBranch)) setWordRetestBranchFilter(nextWordRetestBranch)
      setWordRetestPeriodFilter(isWordRetestPeriodFilterKey(nextWordRetestPeriod) ? nextWordRetestPeriod : "all")
      setWordRetestCustomStartDate(toDateKey(nextWordRetestFrom))
      setWordRetestCustomEndDate(toDateKey(nextWordRetestTo))
    } else if (!isTodoWorkspace && nextView && isViewKey(nextView)) {
      setView(nextView)
    }
    if (nextFocus && isTaskFocus(nextFocus)) {
      setTaskFocus(nextFocus)
    }
  }, [isAssistant, isRegistrationWorkspace, isTodoWorkspace, isTransferWorkspace, isWithdrawalWorkspace, isWordRetestWorkspace, registrationObservationRuntime.runtimeVersion, searchParams])

  useEffect(() => {
    if (!isWordRetestWorkspace) return
    const requestedMode = searchParams.get("role") || ""
    if (isAssistant) {
      setWordRetestMode("assistant")
      if (requestedMode !== "assistant") {
        const routeParams = new URLSearchParams(window.location.search)
        routeParams.set("role", "assistant")
        const queryString = routeParams.toString()
        window.history.replaceState(window.history.state, "", `${window.location.pathname}${queryString ? `?${queryString}` : ""}`)
      }
      return
    }
    if (isWordRetestModeKey(requestedMode)) return
    setWordRetestMode(wordRetestViewerRole === "teacher" ? "teacher" : "assistant")
  }, [isAssistant, isWordRetestWorkspace, searchParams, wordRetestViewerRole])

  const syncView = (nextView: ViewKey, nextFocus: TaskFocus = "none") => {
    setView(nextView)
    setTaskFocus(nextFocus)

    const searchParams = new URLSearchParams(window.location.search)
    searchParams.set("view", nextView)
    searchParams.delete("list")
    searchParams.delete("flow")
    if (nextFocus === "none") {
      searchParams.delete("focus")
    } else {
      searchParams.set("focus", nextFocus)
    }
    const queryString = searchParams.toString()
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${queryString ? `?${queryString}` : ""}`)
  }

  const syncTodoView = (nextView: TodoViewKey) => {
    setTodoView(nextView)
    setTaskFocus("none")
    const searchParams = new URLSearchParams(window.location.search)
    searchParams.set("list", nextView)
    searchParams.delete("view")
    searchParams.delete("flow")
    searchParams.delete("focus")
    searchParams.delete("filter")
    const queryString = searchParams.toString()
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${queryString ? `?${queryString}` : ""}`)
  }

  const syncWithdrawalView = (nextView: WithdrawalViewKey) => {
    setWithdrawalView(nextView)
    setTaskFocus("none")
    const searchParams = new URLSearchParams(window.location.search)
    searchParams.set("flow", nextView)
    searchParams.delete("view")
    searchParams.delete("list")
    searchParams.delete("focus")
    const queryString = searchParams.toString()
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${queryString ? `?${queryString}` : ""}`)
  }

  const clearRegistrationWorkspaceSelection = () => {
    registrationObservationLoadOwnershipRef.current.invalidate()
    setDetailOpen(false)
    setRegistrationApplicationHost({ kind: "closed" })
    setRegistrationApplicationDirty(false)
    setSelectedRegistrationTrackId(null)
    setSelectedRegistrationAppointmentId(null)
    setRegistrationDeepLinkedAttempt(null)
    setRegistrationCaseDetail(null)
    registrationTrackSelectionRef.current = ""
    registrationObservationDeepLinkTargetRef.current = null
    setNotice("")
  }

  const replaceRegistrationWorkspaceSearch = (target: RegistrationWorkspaceRouteTarget) => {
    const searchParams = buildRegistrationWorkspaceSearchParams(
      new URLSearchParams(window.location.search),
      target,
    )
    const queryString = searchParams.toString()
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${queryString ? `?${queryString}` : ""}`)
  }

  const syncRegistrationView = (nextView: RegistrationWorkspaceViewKey) => {
    searchInput.onSubmit()
    const preserveOwner = registrationNamedOwner(registrationConsultationOwnerScope)
      || isRegistrationConsultationViewKey(nextView) === isRegistrationConsultationViewKey(registrationView)
    const nextOwnerScope = preserveOwner
      ? registrationConsultationOwnerScope
      : normalizeRegistrationConsultationOwnerScope(null, nextView)
    setRegistrationMode("list")
    setRegistrationView(nextView)
    setRegistrationConsultationOwnerScope(nextOwnerScope)
    setTaskFocus("none")
    clearRegistrationWorkspaceSelection()
    replaceRegistrationWorkspaceSearch({ mode: "list", view: nextView, ownerScope: nextOwnerScope, subject: registrationSubjectScope })
  }

  useEffect(() => {
    if (
      !isRegistrationWorkspace
      || !registrationObservationRuntimeProbed
      || registrationObservationRuntime.available
    ) return

    const currentSearchParams = new URLSearchParams(window.location.search)
    const hasObservationDetail = currentSearchParams.has("observationId")
    if (
      registrationView !== "observation"
      && registrationCalendarKind !== "observation"
      && !registrationDeepLinkedAttempt
      && !hasObservationDetail
    ) return

    const nextView = registrationView === "observation" ? "waiting" : registrationView
    const nextMode = registrationView === "observation" || hasObservationDetail ? "list" : registrationMode
    setRegistrationMode(nextMode)
    setRegistrationView(nextView)
    setRegistrationCalendarKind("all")
    setTaskFocus("none")
    setDetailOpen(false)
    setRegistrationApplicationHost({ kind: "closed" })
    setSelectedRegistrationTrackId(null)
    setSelectedRegistrationAppointmentId(null)
    setRegistrationDeepLinkedAttempt(null)
    setRegistrationCaseDetail(null)
    registrationTrackSelectionRef.current = ""
    registrationObservationDeepLinkTargetRef.current = null
    const nextSearchParams = buildRegistrationWorkspaceSearchParams(
      currentSearchParams,
      nextMode === "calendar"
        ? { mode: "calendar", calendarKind: "all" }
        : {
            mode: "list",
            view: nextView,
            ownerScope: registrationConsultationOwnerScope,
            subject: registrationSubjectScope,
          },
    )
    const queryString = nextSearchParams.toString()
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${queryString ? `?${queryString}` : ""}`)
  }, [
    isRegistrationWorkspace,
    registrationCalendarKind,
    registrationConsultationOwnerScope,
    registrationSubjectScope,
    registrationDeepLinkedAttempt,
    registrationMode,
    registrationObservationRuntime.available,
    registrationObservationRuntimeProbed,
    registrationView,
    searchParams,
  ])

  const syncRegistrationConsultationOwnerScope = (value: RegistrationConsultationOwnerScope, subject = registrationSubjectScope) => {
    searchInput.onSubmit()
    const ownerScope = registrationOwnerForSubject(value, subject)
    setRegistrationConsultationOwnerScope(ownerScope)
    setRegistrationSubjectScope(subject)
    clearRegistrationWorkspaceSelection()
    replaceRegistrationWorkspaceSearch({ mode: "list", view: registrationView, ownerScope, subject })
  }

  const syncRegistrationCalendarKind = (calendarKind: RegistrationAppointmentCalendarKindFilter) => {
    setRegistrationCalendarKind(calendarKind)
    clearRegistrationWorkspaceSelection()
    replaceRegistrationWorkspaceSearch({ mode: "calendar", calendarKind })
  }

  const syncRegistrationMode = (nextMode: RegistrationWorkspaceMode) => {
    setRegistrationMode(nextMode)
    clearRegistrationWorkspaceSelection()
    if (nextMode === "calendar") {
      replaceRegistrationWorkspaceSearch({ mode: "calendar", calendarKind: registrationCalendarKind })
      return
    }
    replaceRegistrationWorkspaceSearch({ mode: "list", view: registrationView, ownerScope: registrationConsultationOwnerScope, subject: registrationSubjectScope })
  }

  const syncWordRetestMode = (nextMode: WordRetestMode) => {
    if (isAssistant && nextMode !== "assistant") return
    setWordRetestMode(nextMode)
    setTaskFocus("none")
    const searchParams = new URLSearchParams(window.location.search)
    searchParams.set("role", nextMode)
    searchParams.delete("view")
    searchParams.delete("list")
    searchParams.delete("flow")
    searchParams.delete("focus")
    const queryString = searchParams.toString()
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${queryString ? `?${queryString}` : ""}`)
  }

  const syncWordRetestBranchFilter = (nextBranch: WordRetestBranchFilter) => {
    setWordRetestBranchFilter(nextBranch)
    const searchParams = new URLSearchParams(window.location.search)
    if (nextBranch === "all") searchParams.delete("branch")
    else searchParams.set("branch", nextBranch)
    searchParams.delete("view")
    searchParams.delete("list")
    searchParams.delete("flow")
    const queryString = searchParams.toString()
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${queryString ? `?${queryString}` : ""}`)
  }

  const syncWordRetestPeriodFilter = (nextPeriod: WordRetestPeriodFilter) => {
    setWordRetestPeriodFilter(nextPeriod)
    const searchParams = new URLSearchParams(window.location.search)
    if (nextPeriod === "all") {
      searchParams.delete("period")
      searchParams.delete("from")
      searchParams.delete("to")
    } else {
      searchParams.set("period", nextPeriod)
      if (nextPeriod !== "custom") {
        searchParams.delete("from")
        searchParams.delete("to")
      }
    }
    searchParams.delete("view")
    searchParams.delete("list")
    searchParams.delete("flow")
    const queryString = searchParams.toString()
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${queryString ? `?${queryString}` : ""}`)
  }

  const syncWordRetestCustomDate = (key: "from" | "to", value: string) => {
    const nextDate = toDateKey(value)
    if (key === "from") setWordRetestCustomStartDate(nextDate)
    else setWordRetestCustomEndDate(nextDate)
    setWordRetestPeriodFilter("custom")

    const searchParams = new URLSearchParams(window.location.search)
    searchParams.set("period", "custom")
    if (nextDate) searchParams.set(key, nextDate)
    else searchParams.delete(key)
    searchParams.delete("view")
    searchParams.delete("list")
    searchParams.delete("flow")
    const queryString = searchParams.toString()
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${queryString ? `?${queryString}` : ""}`)
  }

  const syncTodoSort = (nextSort: TodoSortKey) => {
    setTodoSort(nextSort)
    const searchParams = new URLSearchParams(window.location.search)
    searchParams.set("list", todoView)
    searchParams.set("sort", nextSort)
    searchParams.delete("view")
    searchParams.delete("focus")
    searchParams.delete("flow")
    const queryString = searchParams.toString()
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${queryString ? `?${queryString}` : ""}`)
  }

  const writeTaskHistoryUrl = useCallback((
    nextUrl: string,
    historyIntent: "push" | "replace" = "replace",
  ) => {
    const currentUrl = `${window.location.pathname}${window.location.search}`
    const currentWasPushedDetail = pushedTaskDetailHistoryUrlRef.current === currentUrl
    const mutation = getOpsTaskHistoryMutation({ currentUrl, nextUrl, intent: historyIntent })
    if (mutation === "none") return
    if (mutation === "push") {
      pushLocalHistoryState(window, window.history.state, "", nextUrl)
      pushedTaskDetailHistoryUrlRef.current = nextUrl
      return
    }
    window.history.replaceState(window.history.state, "", nextUrl)
    if (currentWasPushedDetail) {
      const nextSearchParams = new URL(nextUrl, window.location.origin).searchParams
      pushedTaskDetailHistoryUrlRef.current = nextSearchParams.get("taskId") ? nextUrl : ""
    }
  }, [])

  const syncTaskDeepLink = useCallback((
    nextTaskId: string | null,
    nextTrackId: string | null = null,
    nextAppointmentId: string | null = null,
    historyIntent: "push" | "replace" = "replace",
  ) => {
    const searchParams = new URLSearchParams(window.location.search)
    const hadObservationDetail = searchParams.has("observationId")
    searchParams.delete("observationId")
    if (hadObservationDetail) searchParams.delete("view")
    if (nextTaskId) {
      searchParams.set("taskId", nextTaskId)
    } else {
      searchParams.delete("taskId")
    }
    if (nextTaskId && nextTrackId && !isLegacyRegistrationTrackId(nextTrackId)) {
      searchParams.set("trackId", nextTrackId)
    } else {
      searchParams.delete("trackId")
    }
    if (nextTaskId && nextAppointmentId) {
      searchParams.set("appointmentId", nextAppointmentId)
    } else {
      searchParams.delete("appointmentId")
    }
    const queryString = searchParams.toString()
    writeTaskHistoryUrl(
      `${window.location.pathname}${queryString ? `?${queryString}` : ""}`,
      historyIntent,
    )
  }, [writeTaskHistoryUrl])

  useEffect(() => {
    const handlePopState = () => {
      pendingNavigationRestoreRef.current = navigationBlockedRef.current
      if (!navigationBlockedRef.current) restoreListNavigation()
      setTaskHistoryRevision((current) => current + 1)
    }
    const saveScroll = () => {
      const saved = readOpsTaskListNavigation(window.history.state, navigationActorScope, pathname, scopedTaskType)
      if (saved && !pendingNavigationRestoreRef.current) window.history.replaceState({ ...window.history.state, tipsOpsTaskList: { ...saved, scrollY: window.scrollY } }, "")
    }
    window.addEventListener("popstate", handlePopState)
    window.addEventListener("scroll", saveScroll, { passive: true })
    return () => { window.removeEventListener("popstate", handlePopState); window.removeEventListener("scroll", saveScroll) }
  }, [navigationActorScope, pathname, restoreListNavigation, scopedTaskType])

  const workspaceDataBelongsToCurrentViewer = workspaceDataViewerIdRef.current === currentUserId
  const tasks = workspaceDataBelongsToCurrentViewer ? data?.tasks || EMPTY_TASKS : EMPTY_TASKS
  const profiles = data?.profiles || EMPTY_PROFILE_OPTIONS
  const students = data?.students || EMPTY_STUDENT_OPTIONS
  const classes = data?.classes || EMPTY_CLASS_OPTIONS
  const textbooks = data?.textbooks || EMPTY_TEXTBOOK_OPTIONS
  const teachers = data?.teachers || EMPTY_TEACHER_OPTIONS
  const registrationInitialSubjects = useMemo(
    () => parseRegistrationSubjects(form.subject) as RegistrationSubject[],
    [form.subject],
  )
  const registrationResolvedDirectorIds = useMemo(() => Object.fromEntries(
    registrationInitialSubjects.flatMap((subject) => {
      const resolution = resolveRegistrationDirectorDefault({
        subjects: [subject],
        grade: form.registration?.schoolGrade,
        inquiryAt: form.registration?.inquiryAt,
        teachers,
        profiles,
        ...{ capabilities: registrationSubjectCapabilities },
      })
      return resolution.status === "resolved" && resolution.profileId
        ? [[subject, resolution.profileId]]
        : []
    }),
  ) as Partial<Record<RegistrationSubject, string>>, [
    form.registration?.inquiryAt,
    form.registration?.schoolGrade,
    profiles,
    registrationSubjectCapabilities,
    registrationInitialSubjects,
    teachers,
  ])
  const registrationDirectorOptionsBySubject = useMemo(() => {
    const profileOptions = profiles
      .filter((profile) => (
        String(profile.role || "").trim().toLowerCase() === "admin"
        && isSelectableRegistrationDirectorName(profile.label)
      ))
      .map((profile) => ({ value: profile.id, label: profile.label }))
    const optionsFor = (subject: RegistrationSubject) => {
      const seen = new Set<string>()
      const teacherOptions = teachers.flatMap((teacher) => {
        const profileId = String(teacher.profileId || "").trim()
        if (!profileId || seen.has(profileId) || !isSelectableRegistrationDirectorName(teacher.label)) return []
        if (teacher.subjects?.length && !teacher.subjects.includes(subject)) return []
        seen.add(profileId)
        return [{ value: profileId, label: teacher.label }]
      })
      return [...teacherOptions, ...profileOptions.filter((option) => {
        if (seen.has(option.value)) return false
        seen.add(option.value)
        return true
      })]
    }
    const scienceCapability = registrationSubjectCapabilities.find((item) => item.subject === "과학" && item.isActive)
    const configuredScienceProfileId = scienceCapability?.defaultDirectorProfileId || ""
    const configuredScienceTeacher = teachers.find((teacher) => (
      teacher.profileId === configuredScienceProfileId
      && teacher.subjects?.includes("과학팀")
    ))
    const configuredScienceProfile = profiles.find((profile) => profile.id === configuredScienceProfileId)
    return {
      영어: optionsFor("영어"),
      수학: optionsFor("수학"),
      과학: configuredScienceProfileId && configuredScienceTeacher && configuredScienceProfile && isSelectableRegistrationDirectorName(configuredScienceTeacher.label || configuredScienceProfile.label) && (!configuredScienceProfile.label || isSelectableRegistrationDirectorName(configuredScienceProfile.label))
        ? [{ value: configuredScienceProfileId, label: configuredScienceTeacher.label || configuredScienceProfile.label }]
        : [],
    }
  }, [profiles, registrationSubjectCapabilities, teachers])
  const registrationCreateCatalogStatus = resolveRegistrationCreateCatalogStatus({
    loading: registrationOptionsLoading,
    error: registrationOptionsError,
    directorCatalogStatus: registrationOptionsDataRef.current?.directorCatalogStatus,
  })
  const optionIndexes = useMemo(() => buildOpsTaskOptionIndexes(students, classes, textbooks, teachers), [students, classes, textbooks, teachers])

  useEffect(() => {
    if (!isRegistrationWorkspace) return
    if (registrationFixtureRequested && !registrationFixtureEnabled) return
    let active = true
    const fixtureCapabilities = registrationFixtureEnabled
      ? loadRegistrationSubjectTrackFixtureCapabilities()
      : null
    const request = fixtureCapabilities || probeRegistrationSubjectCapabilities()
    void request.then((capabilities) => {
      if (!active) return
      setRegistrationSubjectCapabilities(capabilities)
      setRegistrationSubjectCapabilityError("")
    }).catch(() => {
      if (!active) return
      setRegistrationSubjectCapabilities(getRegistrationSubjectCompatibilityCapabilities())
      setRegistrationSubjectCapabilityError("과목 사용 범위를 확인하지 못해 영어·수학만 신규 선택할 수 있습니다.")
    })
    return () => {
      active = false
    }
  }, [currentUserId, isRegistrationWorkspace, registrationFixtureEnabled, registrationFixtureRequested, registrationFixtureRevision])

  useEffect(() => {
    if (
      !isRegistrationWorkspace
      || !registrationViewerId
      || (registrationFixtureRequested && !registrationFixtureEnabled)
    ) {
      setRegistrationObservationRuntime({ runtimeVersion: 0, available: false })
      setRegistrationObservationRuntimeProbed(false)
      setRegistrationObservationRuntimeError("")
      return
    }

    let active = true
    setRegistrationObservationRuntime({ runtimeVersion: 0, available: false })
    setRegistrationObservationRuntimeProbed(false)
    setRegistrationObservationRuntimeError("")
    void probeRegistrationObservationRuntime().then((runtime) => {
      if (!active) return
      setRegistrationObservationRuntime(runtime)
      setRegistrationObservationRuntimeProbed(true)
    }).catch(() => {
      if (!active) return
      setRegistrationObservationRuntime({ runtimeVersion: 0, available: false })
      setRegistrationObservationRuntimeProbed(true)
      setRegistrationObservationRuntimeError("청강 신청 기능 상태를 확인하지 못했습니다. 등록 정보를 다시 불러와 주세요.")
    })

    return () => {
      active = false
    }
  }, [isRegistrationWorkspace, registrationFixtureEnabled, registrationFixtureRequested, registrationViewerId])

  useEffect(() => {
    if (form.type !== "registration") return
    setRegistrationInitialWorkflowDraft((current) => (
      reconcileRegistrationInitialWorkflowDraft(current, registrationInitialSubjects)
    ))
  }, [form.type, registrationInitialSubjects])

  const confirmationByTaskId = useMemo(() => buildOperationConfirmationMap(
    tasks,
    optionIndexes,
    students,
    classes,
    textbooks,
    teachers,
  ), [classes, optionIndexes, students, tasks, teachers, textbooks])
  const taskById = useMemo(
    () => new Map(tasks.map((task) => [task.id, task])),
    [tasks],
  )
  const profileLabelById = useMemo(
    () => new Map(profiles.map((profile) => [profile.id, profile.label])),
    [profiles],
  )
  const profileTeamById = useMemo(
    () => buildTaskProfileTeamLookup(profiles, teachers),
    [profiles, teachers],
  )
  const currentUserTaskTeam = useMemo(
    () => profileTeamById.get(currentUserId) || normalizeTaskTeamValue(currentUserTeam),
    [currentUserId, currentUserTeam, profileTeamById],
  )
  const currentUserTeacherOption = useMemo(
    () => findCurrentUserTeacherOption(teachers, currentUserId, user?.email, user?.loginId, currentUserLabel),
    [currentUserId, currentUserLabel, teachers, user?.email, user?.loginId],
  )
  const exactWordRetestTeacherOption = useMemo(
    () => teachers.find((teacher) => (
      Boolean(wordRetestViewerId) && teacher.profileId === wordRetestViewerId
    )),
    [teachers, wordRetestViewerId],
  )
  const shouldDefaultWordRetestTeacherFilter = useMemo(() => {
    if (!isWordRetestTeacherOption(currentUserTeacherOption)) return false
    if (normalizeTaskTeamValue(currentUserTaskTeam) === "영어팀") return true
    return normalizeTaskTeamValue(currentUserTeacherOption?.subjects || []) === "영어팀"
  }, [currentUserTaskTeam, currentUserTeacherOption])
  const assigneeProfileOptions = useMemo(
    () => getProfilesForTeam(profiles, form.assigneeTeam || "", profileTeamById, form.assigneeId || ""),
    [form.assigneeId, form.assigneeTeam, profileTeamById, profiles],
  )
  const scopedTasks = useMemo(
    () => numberedServerPage ? tasks : tasks.filter((task) => task.type === scopedTaskType),
    [numberedServerPage, scopedTaskType, tasks],
  )
  const authoritativeTaskStats = (recoverOperationStats || isRegistrationWorkspace) && taskStatsFilterScope !== taskStatsRequestScope ? undefined : data?.stats
  const operationStatsStatus = operationStatsState.scope === taskStatsRequestScope ? operationStatsState.status : "loading"
  const operationStatsUnknown = recoverOperationStats && numberedServerPage && !authoritativeTaskStats
  // Production never treats a selected page as a complete catalog/count source.
  const hasAuthoritativeTaskStats = numberedServerPage
  const summary = useMemo(
    () => summarizeOpsTasks(scopedTasks, { currentUserId, currentUserLabel }),
    [currentUserId, currentUserLabel, scopedTasks],
  )
  const operationNeedsConfirmation = useMemo(() => {
    return scopedTasks.filter((task) => isOpenTask(task) && confirmationByTaskId.get(task.id) === true)
  }, [confirmationByTaskId, scopedTasks])
  const operationNeedsOrganization = useMemo(() => {
    return scopedTasks.filter((task) => isOpenTask(task) && (!task.assigneeId || !hasTaskSchedule(task)))
  }, [scopedTasks])
  const operationMetrics = useMemo(() => [
    { key: "today" as const, label: "오늘 예정", value: hasAuthoritativeTaskStats ? authoritativeTaskStats?.metrics.today || 0 : summary.todayDue, view: "calendar" as ViewKey },
    { key: "overdue" as const, label: "지연", value: hasAuthoritativeTaskStats ? authoritativeTaskStats?.metrics.overdue || 0 : summary.overdue, view: "all" as ViewKey },
    { key: "mine" as const, label: "내 담당", value: hasAuthoritativeTaskStats ? authoritativeTaskStats?.metrics.mine || 0 : summary.assignedToMe, view: "all" as ViewKey },
    { key: "unassigned" as const, label: "미정리", value: hasAuthoritativeTaskStats ? authoritativeTaskStats?.metrics.unassigned || 0 : operationNeedsOrganization.length, view: "all" as ViewKey },
    { key: "confirmation" as const, label: "확인 필요", value: hasAuthoritativeTaskStats ? authoritativeTaskStats?.metrics.confirmation || 0 : operationNeedsConfirmation.length, view: "all" as ViewKey },
  ], [authoritativeTaskStats?.metrics, hasAuthoritativeTaskStats, operationNeedsConfirmation.length, operationNeedsOrganization.length, summary.assignedToMe, summary.overdue, summary.todayDue])
  const visibleOperationMetrics = useMemo(
    () => operationMetrics.filter((metric) => metric.value > 0 || taskFocus === metric.key),
    [operationMetrics, taskFocus],
  )
  const todayKey = useMemo(() => toDateKey(new Date()), [])
  const todoFilterOptions = useMemo(() => hasAuthoritativeTaskStats ? {
    requestedBy: authoritativeTaskStats?.facets.requestedBy || [],
    requestedTeam: authoritativeTaskStats?.facets.requestedTeam || [],
    assignee: authoritativeTaskStats?.facets.assignee || [],
    assigneeTeam: authoritativeTaskStats?.facets.assigneeTeam || [],
  } : buildTodoFilterOptions(scopedTasks), [authoritativeTaskStats?.facets, hasAuthoritativeTaskStats, scopedTasks])
  const todoCounts = useMemo(() => {
    if (hasAuthoritativeTaskStats) return {
      inbox: authoritativeTaskStats?.byView.inbox || 0,
      sent: authoritativeTaskStats?.byView.sent || 0,
      completed: authoritativeTaskStats?.byView.completed || 0,
    }
    const openGeneralTasks = scopedTasks.filter((task) => !isClosedOpsTask(task))
    return {
      inbox: openGeneralTasks.filter((task) => isOpsTaskInUserInbox(task, currentUserContext)).length,
      sent: openGeneralTasks.filter((task) => isOpsTaskInUserSent(task, currentUserContext)).length,
      completed: scopedTasks.filter((task) => isClosedOpsTask(task)).length,
    }
  }, [authoritativeTaskStats?.byView, currentUserContext, hasAuthoritativeTaskStats, scopedTasks])
  const operationViewCounts = useMemo(() => hasAuthoritativeTaskStats ? {
    applicant: authoritativeTaskStats?.byView.applicant || 0,
    operations: authoritativeTaskStats?.byView.operations || 0,
    closed: authoritativeTaskStats?.byView.closed || 0,
  } : {
    applicant: getWithdrawalViewTasks(scopedTasks, "applicant").length,
    operations: getWithdrawalViewTasks(scopedTasks, "operations").length,
    closed: getWithdrawalViewTasks(scopedTasks, "closed").length,
  }, [authoritativeTaskStats?.byView, hasAuthoritativeTaskStats, scopedTasks])
  // The existing stats RPC applies a history date to every sibling bucket.
  // Do not present its narrowed active count as the all-date queue count.
  const operationHistoryCountsScoped = (taskPageFilters.taskType === "transfer" || taskPageFilters.taskType === "withdrawal")
    && taskPageFilters.view === "closed" && taskPageFilters.period !== "all"
  const operationFilterOptions = useMemo(() => ({
    subject: hasAuthoritativeTaskStats ? authoritativeTaskStats?.facets.subject || [] : [],
    teacher: hasAuthoritativeTaskStats ? authoritativeTaskStats?.facets.teacher || [] : [],
  }), [authoritativeTaskStats?.facets, hasAuthoritativeTaskStats])
  const registrationCaseItems = useMemo(
    () => buildRegistrationCaseListItems(scopedTasks),
    [scopedTasks],
  )
  const registrationCounts = useMemo(() => hasAuthoritativeTaskStats
    ? Object.fromEntries(REGISTRATION_VIEW_TABS.map((tab) => [tab.key, authoritativeTaskStats?.byView[tab.key] || 0])) as Record<RegistrationWorkspaceViewKey, number>
    : getRegistrationCaseTabCounts(registrationCaseItems),
  [authoritativeTaskStats?.byView, hasAuthoritativeTaskStats, registrationCaseItems])
  const namedOwner = registrationNamedOwner(registrationConsultationOwnerScope)
  const registrationSubject = namedOwner?.subject ?? (registrationSubjectScope === "all" ? undefined : registrationSubjectScope)
  // Named profiles are resolved inside the authorized RPC. Only the local fixture has an in-memory roster.
  const registrationOwnerId = registrationConsultationOwnerScope === "mine"
    ? registrationViewerId
    : namedOwner && registrationFixtureRequested
      ? registrationFixtureStateRef.current?.optionData.teachers.find(teacher => teacher.label === namedOwner.label)?.profileId ?? null
      : undefined
  const acceptedCriteriaLabel = useMemo(() => {
    if (!numberedPage.scope) return ""
    const { filters } = JSON.parse(numberedPage.scope) as { filters: OpsTaskPageFilters }
    if (filters.taskType === "transfer" || filters.taskType === "withdrawal") {
      const columns = filters.taskType === "transfer" ? TRANSFER_TABLE_COLUMNS : WITHDRAWAL_TABLE_COLUMNS
      return [
        WITHDRAWAL_VIEW_TABS.find(tab => tab.key === filters.view)?.label,
        filters.search ? `${columns.find(column => column.columnKey === filters.filterColumn)?.label || "검색"} “${filters.search}”` : "검색어 없음",
        filters.subject, filters.teacher,
        filters.view !== "closed" ? null : filters.period === "custom"
          ? `${filters.dateFrom} ~ ${filters.dateTo}`
          : filters.period === "today" ? "오늘" : WITHDRAWAL_PERIOD_FILTERS.find(item => item.key === filters.period)?.label,
        `${numberedPage.page}페이지`,
      ].filter(Boolean).join(" · ")
    }
    return [filters.search ? `검색 “${filters.search}”` : "검색어 없음", `${numberedPage.page}페이지`].join(" · ")
  }, [numberedPage.scope, numberedPage.page])
  const displayCompletedClassLabels = isRegistrationWorkspace && !registrationFixtureRequested
    && getRegistrationListLayoutView(registrationView) === "completed"
  const visibleRegistrationCaseItems = useMemo(
    () => registrationScopeUnaccepted ? [] : filterRegistrationCaseListItems(
      registrationCaseItems, registrationView, numberedServerPage ? "" : deferredQuery, {
        subject: registrationSubject,
        ownerId: registrationOwnerId,
        serverOrdered: numberedServerPage,
        includeServerSelectedInquiryParents: numberedServerPage && numberedPage.scope !== null,
      },
    ),
    [registrationOwnerId, registrationSubject, numberedPage.scope, numberedServerPage, deferredQuery, registrationCaseItems, registrationScopeUnaccepted, registrationView],
  )
  const registrationConsultationScopeCounts = useMemo(() => {
    if (isTerminalRegistrationView(registrationView)) return null
    const subject = registrationSubjectScope === "all" ? undefined : registrationSubjectScope
    const isConsultation = isRegistrationConsultationViewKey(registrationView)
    if (!hasAuthoritativeTaskStats) {
      const subjects: Partial<Record<RegistrationSubjectScope, number>> = {
        all: filterRegistrationCaseListItems(registrationCaseItems, registrationView, deferredQuery, {}).length,
        영어: filterRegistrationCaseListItems(registrationCaseItems, registrationView, deferredQuery, { subject: "영어" }).length,
        수학: filterRegistrationCaseListItems(registrationCaseItems, registrationView, deferredQuery, { subject: "수학" }).length,
        과학: filterRegistrationCaseListItems(registrationCaseItems, registrationView, deferredQuery, { subject: "과학" }).length,
      }
      const mine = filterRegistrationCaseListItems(registrationCaseItems, registrationView, deferredQuery, { subject, ownerId: registrationViewerId }).length
      const all = filterRegistrationCaseListItems(registrationCaseItems, registrationView, deferredQuery, { subject }).length
      const owners: Partial<Record<RegistrationOwnerScope, number>> = { mine, all }
      const fixtureTeachers = registrationFixtureStateRef.current?.optionData.teachers || teachers
      for (const owner of REGISTRATION_LIST_OWNERS) {
        const profileId = fixtureTeachers.find((teacher) => teacher.label === owner.label)?.profileId
        owners[owner.key] = profileId
          ? filterRegistrationCaseListItems(registrationCaseItems, registrationView, deferredQuery, { subject: owner.subject, ownerId: profileId }).length
          : 0
      }
      return { mine, all, subjects, owners }
    }
    if (numberedPage.loading || numberedPage.error || !authoritativeTaskStats || numberedPage.totalCount !== authoritativeTaskStats.total) return null
    const subjectFacet = authoritativeTaskStats.facets.registrationSubject || []
    const ownerFacet = authoritativeTaskStats.facets.registrationOwner || []
    const subjects = subjectFacet.length > 0
      ? Object.fromEntries(
        subjectFacet
          .filter((option) => option.count !== null && ["all", "영어", "수학", "과학"].includes(option.value))
          .map((option) => [option.value, Number(option.count)]),
      ) as Partial<Record<RegistrationSubjectScope, number>>
      : undefined
    const owners = ownerFacet.length > 0
      ? Object.fromEntries(
        ownerFacet
          .filter((option) => option.count !== null)
          .map((option) => [option.value, Number(option.count)]),
      ) as Partial<Record<RegistrationOwnerScope, number>>
      : undefined
    const mine = owners?.mine ?? (isConsultation ? authoritativeTaskStats.metrics.consultationMine : undefined)
    const all = owners?.all ?? (isConsultation ? authoritativeTaskStats.metrics.consultationAll : undefined)
    if (!subjects && !owners && mine === undefined && all === undefined) return null
    return { mine, all, subjects, owners }
  }, [authoritativeTaskStats, hasAuthoritativeTaskStats, numberedPage.error, numberedPage.loading, numberedPage.totalCount, registrationCaseItems, registrationView, registrationViewerId, registrationSubjectScope, deferredQuery, teachers])
  const wordRetestRoleTabs = isAssistant || wordRetestViewerRole === "assistant"
    ? WORD_RETEST_ROLE_TABS.filter((tab) => tab.key === "assistant")
    : WORD_RETEST_ROLE_TABS
  const wordRetestRoleContext = useMemo(() => {
    if (wordRetestViewerRole === "admin" || wordRetestViewerRole === "staff") return {}
    if (wordRetestViewerRole === "teacher") {
      return {
        role: wordRetestViewerRole,
        currentUserId: wordRetestViewerId,
        currentTeacherCatalogId: exactWordRetestTeacherOption?.id || "",
      }
    }
    return getWordRetestRoleContext({
      canManageAll,
      currentUserContext: {
        ...currentUserContext,
        currentUserId: wordRetestViewerId,
      },
      currentUserTaskTeam: wordRetestFixtureRequested ? "조교팀" : currentUserTaskTeam,
      isAssistant: true,
      isStaff,
      wordRetestMode: "assistant",
    })
  }, [
    canManageAll,
    currentUserContext,
    currentUserTaskTeam,
    exactWordRetestTeacherOption?.id,
    isStaff,
    wordRetestFixtureRequested,
    wordRetestViewerId,
    wordRetestViewerRole,
  ])
  const branchScopedWordRetestTasks = useMemo(() => (
    scopedTasks.filter((task) => wordRetestBranchFilter === "all" || getWordRetestBranch(task) === wordRetestBranchFilter)
  ), [scopedTasks, wordRetestBranchFilter])
  const periodScopedWordRetestTasks = useMemo(() => (
    branchScopedWordRetestTasks.filter((task) => matchesWordRetestPeriodFilter(
      task,
      wordRetestPeriodFilter,
      todayKey,
      wordRetestCustomStartDate,
      wordRetestCustomEndDate,
    ))
  ), [branchScopedWordRetestTasks, todayKey, wordRetestCustomEndDate, wordRetestCustomStartDate, wordRetestPeriodFilter])
  const wordRetestRoleCounts = useMemo(() => {
    if (hasAuthoritativeTaskStats) return {
      assistant: authoritativeTaskStats?.byView.assistant || 0,
      teacher: authoritativeTaskStats?.byView.teacher || 0,
    }
    const openWordRetests = periodScopedWordRetestTasks.filter((task) => !isClosedOpsTask(task))
    return {
      assistant: openWordRetests.filter((task) => isWordRetestInAssistantQueue(task, wordRetestRoleContext)).length,
      teacher: openWordRetests.filter((task) => isWordRetestInTeacherQueue(task, wordRetestRoleContext)).length,
    }
  }, [authoritativeTaskStats?.byView, hasAuthoritativeTaskStats, periodScopedWordRetestTasks, wordRetestRoleContext])
  const wordRetestFilterSourceTasks = useMemo(() => (
    periodScopedWordRetestTasks.filter((task) => {
      if (!showClosed && !isOpenTask(task)) return false
      if (showClosed && isClosedOpsTask(task)) return true
      if (wordRetestMode === "assistant") return isWordRetestInAssistantQueue(task, wordRetestRoleContext)
      return isWordRetestInTeacherQueue(task, wordRetestRoleContext)
    })
  ), [periodScopedWordRetestTasks, showClosed, wordRetestMode, wordRetestRoleContext])
  const wordRetestFilterOptions = useMemo(
    () => hasAuthoritativeTaskStats ? {
      teacher: authoritativeTaskStats?.facets.teacher || [],
      class: authoritativeTaskStats?.facets.class || [],
    } : buildWordRetestFilterOptions(wordRetestFilterSourceTasks),
    [authoritativeTaskStats?.facets, hasAuthoritativeTaskStats, wordRetestFilterSourceTasks],
  )
  useEffect(() => {
    if (!isWordRetestWorkspace) return
    if (numberedServerPage) return
    if (wordRetestTeacherFilter !== "all" && !wordRetestFilterOptions.teacher.some((option) => option.value === wordRetestTeacherFilter)) {
      setWordRetestTeacherFilter("all")
    }
    if (wordRetestClassFilter !== "all" && !wordRetestFilterOptions.class.some((option) => option.value === wordRetestClassFilter)) {
      setWordRetestClassFilter("all")
    }
  }, [isWordRetestWorkspace, numberedServerPage, wordRetestClassFilter, wordRetestFilterOptions, wordRetestTeacherFilter])
  useEffect(() => {
    if (
      !isWordRetestWorkspace ||
      wordRetestTeacherFilterTouchedRef.current ||
      wordRetestTeacherFilter !== "all" ||
      !shouldDefaultWordRetestTeacherFilter ||
      !currentUserTeacherOption
    ) return

    const normalizedTeacherLabel = normalizeLookupValue(currentUserTeacherOption.label)
    const option = wordRetestFilterOptions.teacher.find((item) => item.value === currentUserTeacherOption.id) ||
      wordRetestFilterOptions.teacher.find((item) => normalizeLookupValue(item.label) === normalizedTeacherLabel)

    if (option) setWordRetestTeacherFilter(option.value)
  }, [
    currentUserTeacherOption,
    isWordRetestWorkspace,
    shouldDefaultWordRetestTeacherFilter,
    wordRetestFilterOptions.teacher,
    wordRetestTeacherFilter,
  ])
  const hasQuery = !isWithdrawalWorkspace && !isTransferWorkspace && query.trim().length > 0

  const filteredTasks = useMemo(() => {
    if (numberedServerPage) return scopedTasks
    const todoTaskSource = scopedTasks
    const nextTasks = todoTaskSource
      .filter((task) => {
        if (isTodoWorkspace) {
          if (todoView === "inbox") return isOpsTaskInUserInbox(task, currentUserContext) && isOpenTask(task)
          if (todoView === "sent") return isOpsTaskInUserSent(task, currentUserContext) && isOpenTask(task)
          return isClosedOpsTask(task)
        }

        if (!isRegistrationWorkspace && !isWithdrawalWorkspace && !isTransferWorkspace && !showClosed && !isOpenTask(task)) return false
        if (taskFocus === "today" && !hasOpsTaskCalendarDate(task, todayKey)) return false
        if (taskFocus === "overdue") {
          if (!hasOpsTaskOverdueCalendarDate(task, todayKey)) return false
        }
	        if (taskFocus === "confirmation" && confirmationByTaskId.get(task.id) !== true) return false
	        if (taskFocus === "mine" && !isOpsTaskAssignedToUser(task, currentUserId, currentUserLabel)) return false
	        if (taskFocus === "unassigned" && task.assigneeId && hasTaskSchedule(task)) return false
	        if (isWordRetestWorkspace) {
	          if (wordRetestBranchFilter !== "all" && getWordRetestBranch(task) !== wordRetestBranchFilter) return false
	          if (!matchesWordRetestPeriodFilter(task, wordRetestPeriodFilter, todayKey, wordRetestCustomStartDate, wordRetestCustomEndDate)) return false
	          if (!matchesWordRetestFilter(getWordRetestTeacherFilterValue(task), wordRetestTeacherFilter)) return false
	          if (!matchesWordRetestFilter(getWordRetestClassFilterValue(task), wordRetestClassFilter)) return false
	          if (showClosed && isClosedOpsTask(task)) return true
	          if (wordRetestMode === "assistant") return isWordRetestInAssistantQueue(task, wordRetestRoleContext)
	          return isWordRetestInTeacherQueue(task, wordRetestRoleContext)
	        }
		        if (isRegistrationWorkspace || isWithdrawalWorkspace || isTransferWorkspace) return true
		        if (view === "calendar" || view === "all" || view === "status" || view === "assignee") return true
		        return true
	      })
      .filter((task) => isRegistrationWorkspace || isWithdrawalWorkspace || isTransferWorkspace || matchesSearch(task, deferredQuery))
      .filter((task) => !isTodoWorkspace || matchesTodoTeamFilters(task, {
        requestedByFilter,
        requestedTeamFilter,
        assigneeFilter,
        assigneeTeamFilter,
      }))
	    if (isRegistrationWorkspace) return nextTasks
	    if (isWithdrawalWorkspace || isTransferWorkspace) return getWithdrawalViewTasks(nextTasks, withdrawalView)
	    if (isWordRetestWorkspace) return sortWordRetestTasksByTestAt(nextTasks)
    if (!isTodoWorkspace) return nextTasks
    if (todoView === "completed") return sortCompletedTodoTasks(nextTasks)
    if (todoSort === "status") return sortOpsTasksByWorkflowStatus(nextTasks, todayKey)
    if (todoSort === "priority") return sortOpsTasksByPriority(nextTasks, todayKey)
    return sortOpsTasksByWorkDate(nextTasks, todayKey)
  }, [assigneeFilter, assigneeTeamFilter, confirmationByTaskId, currentUserContext, currentUserId, currentUserLabel, numberedServerPage, deferredQuery, isRegistrationWorkspace, isTodoWorkspace, isTransferWorkspace, isWithdrawalWorkspace, isWordRetestWorkspace, requestedByFilter, requestedTeamFilter, scopedTasks, showClosed, taskFocus, todayKey, todoSort, todoView, view, withdrawalView, wordRetestBranchFilter, wordRetestClassFilter, wordRetestCustomEndDate, wordRetestCustomStartDate, wordRetestMode, wordRetestPeriodFilter, wordRetestRoleContext, wordRetestTeacherFilter])
  const completeFixtureTaskPage = useMemo(() => {
    if (numberedServerPage) return null
    const { column, direction } = wordRetestTablePageSort
    const rows = isWordRetestWorkspace && column && direction
      ? [...filteredTasks].sort((left, right) => {
          const result = getWordRetestTableValue(left, column as WordRetestTableColumnKey)
            .localeCompare(getWordRetestTableValue(right, column as WordRetestTableColumnKey), "ko", { numeric: true })
          return direction === "asc" ? result : -result
        })
      : filteredTasks
    return getCompleteOpsTaskFixturePage(rows, fixturePage, fixturePageSize.pageSize)
  }, [filteredTasks, fixturePage, fixturePageSize.pageSize, isWordRetestWorkspace, numberedServerPage, wordRetestTablePageSort])
  const completeFixtureRegistrationPage = useMemo(() => numberedServerPage ? null : getCompleteOpsTaskFixturePage(visibleRegistrationCaseItems, fixturePage, fixturePageSize.pageSize), [fixturePage, fixturePageSize.pageSize, numberedServerPage, visibleRegistrationCaseItems])
  const visibleTasks = staleOperationQueue ? [] : completeFixtureTaskPage?.rows || filteredTasks
  const displayedRegistrationCaseItems = completeFixtureRegistrationPage?.rows || visibleRegistrationCaseItems
  const canReadRegistrationOptions = isRegistrationWorkspace && canManageRegistrationWorkflow
    && !operationalReadOnly && !registrationFixtureRequested
  const canReadLinkedLabels = canReadRegistrationOptions && registrationMode === "list"
  const completedClassSelection = useMemo(() => {
    if (!displayCompletedClassLabels || !canReadLinkedLabels) return ""
    const ids = new Set<string>()
    for (const item of displayedRegistrationCaseItems) {
      for (const track of item.matchingTracks) {
        for (const row of track.enrollmentDetailRows ?? []) if (row.classId) ids.add(row.classId)
      }
    }
    return ids.size ? JSON.stringify([...ids].sort()) : ""
  }, [displayCompletedClassLabels, canReadLinkedLabels, displayedRegistrationCaseItems])
  const completedClassScope = JSON.stringify([currentUserId, registrationViewerRole, completedClassSelection])
  const [classRetry, setClassRetry] = useState(0)
  const showCompletedLabels = Boolean(completedClassSelection)
    && !formOpen && !detailOpen && registrationApplicationHost.kind === "closed"
  const completedClassRequest = useMemo(() => showCompletedLabels
    ? { scope: completedClassScope, revision: supplementRevision, retry: classRetry }
    : null, [showCompletedLabels, completedClassScope, supplementRevision, classRetry])
  const [completedLabels, setCompletedLabels] = useState<{
    request: NonNullable<typeof completedClassRequest>
    items: OpsClassOption[]
    failed: boolean
  } | null>(null)
  const acceptedCompletedLabels = completedLabels?.request.scope === completedClassScope ? completedLabels.items : []
  const completedClassesPending = !!completedClassRequest && !acceptedCompletedLabels.length
    && completedLabels?.request !== completedClassRequest
  const completedRevision = useRef(supplementRevision)
  useEffect(() => {
    const request = completedClassRequest
    if (!request) return
    const force = completedRevision.current !== request.revision
    completedRevision.current = request.revision
    const controller = new AbortController()
    void loadRegistrationCompletedClassOptions({
      viewerId: currentUserId, classIds: JSON.parse(completedClassSelection), force, signal: controller.signal,
    }).then(items => {
      if (!controller.signal.aborted) setCompletedLabels({ request, items, failed: false })
    }, () => {
      if (!controller.signal.aborted) setCompletedLabels(previous => ({
        request,
        items: previous?.request.scope === request.scope ? previous.items : [],
        failed: true,
      }))
    })
    return () => controller.abort()
  }, [completedClassRequest, currentUserId, completedClassSelection])
  const loadRegistrationBooks = canReadRegistrationOptions ? loadRegistrationLinkedTextbooks : undefined
  // Counts and rows are separate reads. Only compare accepted matching scopes;
  // a legitimate empty owner/search scope must not inherit another tab's count.
  const registrationListCountMismatch = isRegistrationWorkspace && numberedServerPage && !registrationScopeUnaccepted
    && !numberedPage.loading && !numberedPage.error && numberedPage.scope !== null
    && (registrationTotalsDisagree || (displayedRegistrationCaseItems.length === 0
      && (numberedPage.rows.length > 0 || Number(numberedPage.totalCount) > 0 || Number(authoritativeTaskStats?.total) > 0)))
  const consultationStatsFailed = isRegistrationWorkspace && numberedServerPage && !registrationScopeUnaccepted
    && isRegistrationConsultationViewKey(registrationView) && !numberedPage.loading && !numberedPage.error
    && numberedPage.registrationStats === null
  const hideUnconfirmedRegistrationEmpty = isRegistrationWorkspace && registrationMode === "list"
    && numberedServerPage && displayedRegistrationCaseItems.length === 0
    && (registrationScopeUnaccepted || numberedPage.loading || Boolean(registrationListReadError) || registrationListCountMismatch)
  const fixtureNumberedPage = isRegistrationWorkspace ? completeFixtureRegistrationPage : completeFixtureTaskPage
  const listNumberedPage = staleOperationQueue ? { ...numberedPage, totalCount: null, hasNextPage: undefined } : fixtureNumberedPage ? { ...fixtureNumberedPage, hasNextPage: undefined } : numberedPage

  useEffect(() => {
    if (!isWordRetestWorkspace) return
    const visibleTaskIds = new Set(visibleTasks.map((task) => task.id))
    setWordRetestSelectedTaskIds((current) => {
      let changed = false
      const next = new Set<string>()
      current.forEach((taskId) => {
        if (visibleTaskIds.has(taskId)) {
          next.add(taskId)
        } else {
          changed = true
        }
      })
      return changed ? next : current
    })
  }, [isWordRetestWorkspace, visibleTasks])

  useEffect(() => {
    setWordRetestSelectedTaskIds(new Set())
  }, [numberedPage.page, numberedPage.pageSize, numberedPage.scope])

  const calendarItems = useMemo(
    () => {
      return loadCalendarRows(visibleTasks)
    },
    [visibleTasks],
  )
  const visibleCompletionBlockersByTaskId = useMemo(() => buildOperationCompletionBlockerMap(
    visibleTasks,
    students,
    classes,
    textbooks,
    teachers,
    optionIndexes,
  ), [classes, optionIndexes, students, teachers, textbooks, visibleTasks])
  const dueTodayValue = useMemo(() => quickDateTimeInputValue(0), [])
  const dueTomorrowValue = useMemo(() => quickDateTimeInputValue(1), [])
  const quickAddPreviewItems = useMemo<QuickAddPreviewItem[]>(() => {
    if (!isTodoWorkspace || !quickAddText.trim()) return []

    const parsed = parseTodoistQuickAdd(quickAddText, profiles, {
      currentUserId,
      currentUserLabel,
      dueTodayValue,
      dueTomorrowValue,
    })
    const items: QuickAddPreviewItem[] = []
    if (parsed.dueAt) items.push({ key: "due", label: getQuickAddDuePreviewLabel(parsed.dueAt, todayKey, toDateKey(dueTomorrowValue)) })
    if (parsed.assigneeId) items.push({ key: "assignee", label: profileLabelById.get(parsed.assigneeId) || "담당" })
    if (parsed.priority && parsed.priority !== "normal") items.push({ key: "priority", label: getTaskPriorityLabel(parsed.priority) })
    if (parsed.memo) items.push({ key: "memo", label: parsed.memo })
    return items
  }, [currentUserId, currentUserLabel, dueTodayValue, dueTomorrowValue, isTodoWorkspace, profileLabelById, profiles, quickAddText, todayKey])
  const isTodoFilteredEmpty = isTodoWorkspace && (
    requestedByFilter !== "all" ||
    requestedTeamFilter !== "all" ||
    assigneeFilter !== "all" ||
    assigneeTeamFilter !== "all"
  )
  const isWordRetestFilteredEmpty = isWordRetestWorkspace && (
    wordRetestBranchFilter !== "all" ||
    wordRetestPeriodFilter !== "all" ||
    wordRetestTeacherFilter !== "all" ||
    wordRetestClassFilter !== "all"
  )
  const isWithdrawalFilteredEmpty = (isWithdrawalWorkspace || isTransferWorkspace) && withdrawalView !== "applicant"
  const isRegistrationFilteredEmpty = isRegistrationWorkspace && registrationView !== "inquiry"
  const isFilteredEmpty = hasQuery || isTodoFilteredEmpty || isWordRetestFilteredEmpty || isWithdrawalFilteredEmpty || isRegistrationFilteredEmpty || (!isTodoWorkspace && taskFocus !== "none")
  const visibleWorkspaceItemCount = isRegistrationWorkspace
    ? visibleRegistrationCaseItems.length
    : visibleTasks.length
  const showEmptyCreate = !operationalReadOnly && !numberedPage.error && (!isRegistrationWorkspace || canManageRegistrationWorkflow) && !isTodoWorkspace && !loading && !isFilteredEmpty && visibleWorkspaceItemCount === 0
  const showToolbarCreate = !operationalReadOnly && (!isRegistrationWorkspace || canManageRegistrationWorkflow) && !isTodoWorkspace && (isRegistrationWorkspace || isWithdrawalWorkspace || isTransferWorkspace || !showEmptyCreate)
  const hasLoadBlocker = Boolean(data && !data.schemaReady)
  const canOpenCreate = isTodoWorkspace || (!loading && !hasLoadBlocker)
  const createActionDisabled = saving || !canOpenCreate
  const closedScopedTaskCount = scopedTasks.filter((task) => isClosedOpsTask(task)).length
  const showClosedToggle = !isTodoWorkspace && !isRegistrationWorkspace && !isWithdrawalWorkspace && !isTransferWorkspace && (closedScopedTaskCount > 0 || showClosed)
  const hasSearchableScopedTasks = isTodoWorkspace
    ? scopedTasks.length > 0
    : isRegistrationWorkspace || isWithdrawalWorkspace || isTransferWorkspace
      ? scopedTasks.length > 0
      : scopedTasks.some((task) => showClosed || isOpenTask(task))
  const showSearch = isRegistrationWorkspace
    ? registrationMode === "list"
    : !isWithdrawalWorkspace && !isTransferWorkspace && (isWordRetestWorkspace || isTodoWorkspace || hasQuery || visibleTasks.length > 0 || hasSearchableScopedTasks)
  const emptyActionLabel = getWorkspaceCreateActionLabel(workspace, workspaceLabel)
  const emptyTaskLabel = isTodoWorkspace
    ? getTodoEmptyLabel(todoView, isFilteredEmpty)
    : isFilteredEmpty
      ? "조건에 맞는 항목 없음"
      : `${workspaceLabel} 없음`
  const registrationLegacyViewLabel = registrationView === "waiting" ? "기존 대기 전체"
    : registrationView === "completed" ? "기존 완료 전체" : null
  const registrationEmptyLabel = hasQuery
    ? "현재 단계에서 검색 결과가 없습니다."
    : isRegistrationConsultationViewKey(registrationView) && registrationConsultationOwnerScope === "mine"
      ? registrationView === "consultation_requested"
        ? "내 담당 상담 신청이 없습니다."
        : "내 담당 상담 완료가 없습니다."
      : registrationSubject || registrationConsultationOwnerScope === "mine"
        ? "이 단계에 선택한 조건과 일치하는 등록 업무가 없습니다."
        : `${registrationLegacyViewLabel || REGISTRATION_VIEW_TABS.find((tab) => tab.key === registrationView)?.label || "현재"} 단계에 등록 업무가 없습니다.`
  const emptyCalendarLabel = isFilteredEmpty ? "조건에 맞는 일정 없음" : "일정 없음"
  const shouldHideEmptySurface = !loading && visibleWorkspaceItemCount === 0 && (hasLoadBlocker || Boolean(message && !formOpen && !detailOpen))
	  const formDetailTabs = useMemo(() => getFormDetailTabs(form.type), [form.type])
	  const isTemplateForm = form.type !== "general"
	  const isWordRetestForm = form.type === "word_retest"
  const registrationCreateApplicationRendered = isTemplateForm
    && !isWordRetestForm
    && form.type === "registration"
    && !editingTask
    && Boolean(
      registrationPersistence
      && registrationInitialWorkflowDraft
      && registrationResolvedDirectorIds
      && registrationDirectorOptionsBySubject,
    )
	  const activeFormDetailStep = formDetailTabs.some((tab) => tab.key === formDetailStep)
	    ? formDetailStep
	    : getDefaultFormDetailStep(form.type)
	  const activeFormStepIndex = Math.max(0, formDetailTabs.findIndex((tab) => tab.key === activeFormDetailStep))
	  const previousFormDetailStep = formDetailTabs[activeFormStepIndex - 1]
	  const nextFormDetailStep = formDetailTabs[activeFormStepIndex + 1]
	  const shouldShowFormDetailTabs = isTemplateForm && !isWordRetestForm && form.type !== "withdrawal" && form.type !== "transfer" && form.type !== "registration" && formDetailTabs.length > 1
	  const formStepProgressLabel = shouldShowFormDetailTabs ? `${activeFormStepIndex + 1}/${formDetailTabs.length}` : ""
  const previousFormStepLabel = previousFormDetailStep ? `이전: ${previousFormDetailStep.label}` : ""
  const nextFormStepLabel = nextFormDetailStep ? `다음: ${nextFormDetailStep.label}` : ""
  const showTemplateDueAt = isTemplateForm && form.type !== "word_retest"
  const formRequestedAtLabel = dateLabel(editingTask?.createdAt || new Date().toISOString())
  const formRequestedByLabel = profileLabelById.get(form.requestedBy || "") || editingTask?.requestedByLabel || (form.requestedBy === currentUserId ? currentUserLabel : "") || "미지정"
  const formRequestedTeamLabel = form.requestedTeam || editingTask?.requestedTeam || currentUserTaskTeam || "미지정"
  const isFormDirty = (formOpen || registrationApplicationHost.kind === "create")
    && (
      serializeOpsTaskInput(form) !== formBaselineRef.current
      || formDateTimePartial
      || (form.type === "word_retest" && expectedRetestDraft.isPartial)
    )
  const hasUnsavedDialogInput = isFormDirty
    || (registrationApplicationHost.kind === "detail" && registrationApplicationDirty)
  const hasUnsavedWorkspaceInput = hasUnsavedDialogInput || Object.keys(wordRetestScoreDrafts).length > 0
  navigationBlockedRef.current = hasUnsavedWorkspaceInput || saving

  const requestWorkspaceNavigationConfirmation = useCallback(() => {
    if (confirmingFormCloseRef.current && !pendingRouteNavigationRef.current) return
    pendingRouteNavigationRef.current = true
    formCloseReturnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setConfirmingFormClose(true)
  }, [])
  const navigateWorkspace = useCallback((href: string) => router.push(href), [router])
  const workspaceNavigationGuard = useUnsavedNavigationGuard({
    enabled: workspaceDataBelongsToCurrentViewer && (hasUnsavedWorkspaceInput || saving),
    onConfirmRequest: requestWorkspaceNavigationConfirmation,
    navigate: navigateWorkspace,
  })
  const { requestNavigation: requestGuardedWorkspaceNavigation } = workspaceNavigationGuard
  const requestRegistrationLocalNavigation = useCallback((intent: () => void) => {
    if (confirmingFormCloseRef.current) return
    pendingLocalNavigationRef.current = true
    requestGuardedWorkspaceNavigation(() => {
      pendingLocalNavigationRef.current = false
      intent()
    }, { preserveHistory: true })
  }, [requestGuardedWorkspaceNavigation])
  useEffect(() => {
    if (hasUnsavedWorkspaceInput || saving || !pendingRouteNavigationRef.current) return
    pendingRouteNavigationRef.current = false
    setConfirmingFormClose(false)
  }, [hasUnsavedWorkspaceInput, saving])
  const isEditingLockedCompletedTask = Boolean(editingTask && isClosedOpsTask(editingTask) && !formCompletionIntent)
  const canSubmitCurrentForm = canSubmitOpsTaskForm(form, Boolean(editingTask))
  const formDialogTitle = formCompletionIntent?.kind === "word_retest_retry"
    ? formCompletionIntent.retryReason === "absent"
      ? "미응시 재재시험 추가"
      : "불합격 재재시험 추가"
    : editingTask
      ? form.type === "word_retest" && wordRetestEditMode === "expected_only"
        ? "응시예정일시 수정"
        : form.type === "general"
          ? "할 일 수정"
          : `${getTaskTypeLabel(form.type)} 수정`
      : isTemplateForm
        ? form.type === "word_retest"
          ? `${getTaskTypeLabel(form.type)} 추가`
          : getWorkspaceCreateActionLabel(workspace, getTaskTypeLabel(form.type))
        : isTodoWorkspace
          ? "할 일 추가"
          : `${workspaceLabel} 추가`
  const formCloseLabel = "닫기"

  async function openCreate(type: OpsTaskType = scopedTaskType, initialValues: Partial<OpsTaskInput> = {}) {
    if (!canOpenCreate || isTeacherReadOnlyTask(resolvedViewerRole, type)) return
    if (type === "registration" && !canManageRegistrationWorkflow) return
    // Capture before option loading and input autofocus can move focus.
    formOpenerRef.current = document.activeElement instanceof HTMLElement
      ? { element: document.activeElement, pathname: window.location.pathname }
      : null
    const taskOptions = type === "registration" ? null : await ensureTaskOptions()
    if (type === "registration") void ensureRegistrationOptions(true)
    else if (!taskOptions) return
    const createProfiles = taskOptions?.profiles || profiles
    const createTeachers = taskOptions?.teachers || teachers
    const createProfileTeamById = buildTaskProfileTeamLookup(createProfiles, createTeachers)
    const defaultAssigneeId = currentUserId || ""
    const defaultAssigneeTeam = createProfileTeamById.get(defaultAssigneeId) || ""
    const defaultDueAt = taskFocus === "today" ? dueTodayValue : ""
    const defaultWordRetestTeacher = findCurrentUserTeacherOption(
      createTeachers,
      currentUserId,
      user?.email,
      user?.loginId,
      currentUserLabel,
    )
    const wordRetestDefaults = getWordRetestRequestDefaults(type, currentUserId, currentUserTaskTeam, defaultWordRetestTeacher)
    const registrationDefaults = type === "registration" ? getRegistrationCreateDefaults(new Date().toISOString()) : {}
    const nextForm = cloneForm({
      ...EMPTY_FORM,
      requestedBy: currentUserId,
      requestedTeam: currentUserTaskTeam,
      assigneeId: defaultAssigneeId,
      assigneeTeam: defaultAssigneeTeam,
      dueAt: defaultDueAt,
      ...registrationDefaults,
      ...wordRetestDefaults,
      ...initialValues,
      type,
    })
    registrationCreateAttemptRef.current = null
    registrationCommittedReceiptRef.current = null
    setRegistrationInitialWorkflowDraft(createRegistrationInitialWorkflowDraft(
      parseRegistrationSubjects(nextForm.subject) as RegistrationSubject[],
    ))
    setEditingTask(null)
    setSelectedTask(null)
    setSelectedRegistrationTrackId(null)
    setSelectedRegistrationAppointmentId(null)
    setRegistrationCaseDetail(null)
    setRegistrationApplicationDirty(false)
    setForm(nextForm)
    setWordRetestStudentIds([])
    setWordRetestEditMode("full")
    setWordRetestEditIntent("standard_edit")
    setWordRetestPendingFocus("")
    setFormDateTimePartial(false)
    setExpectedRetestDraft(getExpectedRetestDraftFromValue(nextForm.wordRetest?.expectedRetestAt))
    formBaselineRef.current = serializeOpsTaskInput(nextForm)
    setFormDetailStep(getDefaultFormDetailStep(type))
    setMessage("")
    setFormCompletionBlockers([])
    setFormCompletionIntent(null)
    setConfirmingFormClose(false)
    setNotice("")
    setStatusUndo(null)
    if (type === "registration") {
      setFormOpen(false)
      setDetailOpen(false)
      setRegistrationApplicationHost({ kind: "create" })
    } else {
      setRegistrationApplicationHost({ kind: "closed" })
      setFormOpen(true)
    }
  }

  openCreateRef.current = openCreate

  useEffect(() => {
    if (!requestedWithdrawalStudentId || loading || !data || !canOpenCreate || formOpen) return
    const signature = `${currentUserId}:${requestedWithdrawalStudentId}`
    if (withdrawalCreateHandledRef.current === signature) return

    void (async () => {
      const taskOptions = await ensureTaskOptions()
      if (!taskOptions || withdrawalCreateHandledRef.current === signature) return
      withdrawalCreateHandledRef.current = signature
      await openCreateRef.current?.(
        "withdrawal",
        buildWithdrawalCreatePrefill(requestedWithdrawalStudentId, taskOptions.students, taskOptions.classes),
      )

      const params = new URLSearchParams(searchParams.toString())
      params.delete("create")
      params.delete("studentId")
      const nextQuery = params.toString()
      router.replace(nextQuery ? `${pathname}?${nextQuery}` : pathname, { scroll: false })
    })()
  }, [
    canOpenCreate,
    currentUserId,
    data,
    ensureTaskOptions,
    formOpen,
    loading,
    pathname,
    requestedWithdrawalStudentId,
    router,
    searchParams,
  ])

  const openEdit = useCallback((task: OpsTask, blockers: string[] = [], completionIntent: FormCompletionIntent | null = null) => {
    if (isTeacherReadOnlyTask(resolvedViewerRole, task.type)) return
    if (task.type === "registration" && !canManageRegistrationWorkflow) return
    formOpenerRef.current = document.activeElement instanceof HTMLElement
      ? { element: document.activeElement, pathname: window.location.pathname }
      : null
    if (task.type === "registration") void ensureRegistrationOptions(true)
    else void ensureTaskOptions()
    const inferredCompletionIntent = completionIntent || getCompletionIntentForBlockedEdit(task, blockers)
    const shouldDeferWordRetestRetryBlockers = inferredCompletionIntent?.kind === "word_retest_retry"
    const nextForm = applyFormCompletionIntent(formFromTask(task), inferredCompletionIntent)
    setDetailOpen(false)
    setRegistrationApplicationHost({ kind: "closed" })
    registrationCreateAttemptRef.current = null
    setRegistrationInitialWorkflowDraft(createRegistrationInitialWorkflowDraft([]))
    syncTaskDeepLink(null)
    setEditingTask(task)
    setForm(nextForm)
    setWordRetestStudentIds(task.type === "word_retest" && task.studentId ? [task.studentId] : [])
    setWordRetestEditMode("full")
    setWordRetestEditIntent("standard_edit")
    setWordRetestPendingFocus("")
    setFormDateTimePartial(false)
    setExpectedRetestDraft(getExpectedRetestDraftFromValue(nextForm.wordRetest?.expectedRetestAt))
    formBaselineRef.current = serializeOpsTaskInput(nextForm)
    setFormDetailStep(getCompletionBlockerFormStep(task.type, blockers) || getDefaultFormDetailStep(task.type))
    setMessage(blockers.length > 0 && !shouldDeferWordRetestRetryBlockers ? getCompletionBlockerActionLabel(blockers) : "")
    setFormCompletionBlockers(shouldDeferWordRetestRetryBlockers ? [] : blockers)
    setFormCompletionIntent(inferredCompletionIntent)
    setConfirmingFormClose(false)
    setNotice("")
    setStatusUndo(null)
    setFormOpen(true)
  }, [resolvedViewerRole, canManageRegistrationWorkflow, ensureRegistrationOptions, ensureTaskOptions, syncTaskDeepLink])

  const openWordRetestRetryForm = useCallback((task: OpsTask, retryReason: WordRetestRetryReason) => {
    formOpenerRef.current = document.activeElement instanceof HTMLElement
      ? { element: document.activeElement, pathname: window.location.pathname }
      : null
    const baseForm = formFromTask(task)
    const wordRetest = baseForm.wordRetest || {}
    const nextForm = cloneForm({
      ...baseForm,
      status: "requested",
      completedAt: "",
      requestedBy: currentUserId || baseForm.requestedBy,
      requestedTeam: currentUserTaskTeam || baseForm.requestedTeam,
      assigneeId: "",
      assigneeTeam: "조교팀",
      startAt: "",
      dueAt: "",
      wordRetest: {
        ...wordRetest,
        retestStatus: "not_started",
        testAt: dateInputValue(wordRetest.testAt || task.dueAt || task.startAt || ""),
        expectedRetestAt: "",
        firstScore: "",
        secondScore: "",
        thirdScore: "",
        scoreOutOf100: "",
      },
    })

    setDetailOpen(false)
    setRegistrationApplicationHost({ kind: "closed" })
    syncTaskDeepLink(null)
    setEditingTask(task)
    setForm(nextForm)
    setWordRetestStudentIds(nextForm.studentId ? [nextForm.studentId] : [])
    setWordRetestEditMode("full")
    setWordRetestEditIntent("standard_edit")
    setWordRetestPendingFocus("")
    setFormDateTimePartial(false)
    setExpectedRetestDraft(EMPTY_DATE_TIME_PICKER_DRAFT)
    formBaselineRef.current = serializeOpsTaskInput(nextForm)
    setFormDetailStep("word_retest_basic")
    setMessage("")
    setFormCompletionBlockers([])
    setFormCompletionIntent({
      kind: "word_retest_retry",
      label: "재재시험 추가",
      retryReason,
      status: "requested",
      wordRetestStatus: "not_started",
    })
    setConfirmingFormClose(false)
    setNotice("")
    setStatusUndo(null)
    setFormOpen(true)
  }, [currentUserId, currentUserTaskTeam, syncTaskDeepLink])

  const completedLevelTestScope = useCallback((taskId: string, trackId: string | null) => {
    if (!workspaceDataBelongsToCurrentViewer || authLoading || !currentUserId || registrationFixtureEnabled
      || !canManageRegistrationWorkflow || operationalReadOnly
      || (resolvedViewerRole !== "admin" && resolvedViewerRole !== "staff")
      || registrationViewerRole !== resolvedViewerRole
      || registrationMode !== "list" || registrationView !== "level_test_completed" || !trackId) return
    const task = taskById.get(taskId)
    const track = task?.registrationTracks?.find(entry => entry.id === trackId)
    if (task?.type !== "registration" || !track || track.taskId !== task.id || track.legacy !== false
      || track.workflowStatus !== "level_test_completed") return
    return {
      taskId, trackId, subject: track.subject, workflowRevision: track.workflowRevision,
      viewerId: currentUserId, viewerRole: resolvedViewerRole,
    } satisfies Omit<RegistrationLevelTestRead, "onMessageDenied">
  }, [authLoading, canManageRegistrationWorkflow, currentUserId, operationalReadOnly, registrationFixtureEnabled,
    registrationMode, registrationView, registrationViewerRole, resolvedViewerRole, taskById, workspaceDataBelongsToCurrentViewer])

  const loadRegistrationCaseForWorkspace = useCallback((taskId: string, force = false, levelTestRead?: RegistrationLevelTestRead) => {
    if (operationalReadOnly) return Promise.reject(new Error("operational_common_read_required"))
    if (registrationFixtureEnabled && registrationFixtureModule && registrationFixtureStateRef.current) {
      const detail = registrationFixtureModule.getRegistrationSubjectTrackFixtureCase(registrationFixtureStateRef.current, taskId)
      if (!detail) return Promise.reject(new Error("registration_subject_track_fixture_case_not_found"))
      return Promise.resolve(toObservationAwareCaseDetail(detail))
    }
    return loadOpsRegistrationCaseDetail(taskId, registrationViewerId, {
      force,
      levelTestRead,
      deferHistory: canManageRegistrationWorkflow && !levelTestRead,
    })
  }, [canManageRegistrationWorkflow, operationalReadOnly, registrationFixtureEnabled, registrationFixtureModule, registrationViewerId])

  const rehydrateCommittedRegistrationCase = useCallback(async (committed: RegistrationCommittedReceipt) => {
    const selectionKey = `committed:${committed.taskId}`
    registrationCommittedReceiptRef.current = committed
    registrationTrackSelectionRef.current = selectionKey
    formBaselineRef.current = serializeOpsTaskInput(form)
    setDetailOpen(false)
    setRegistrationApplicationDirty(false)
    setRegistrationCaseDetail(null)
    setSelectedRegistrationTrackId(null)
    setSelectedRegistrationAppointmentId(null)
    setRegistrationApplicationHost({
      kind: "loading_detail",
      taskId: committed.taskId,
      focusTrackId: null,
      appointmentId: null,
    })
    syncTaskDeepLink(committed.taskId)

    try {
      const detail = await loadRegistrationCaseForWorkspace(committed.taskId, true)
      if (registrationTrackSelectionRef.current !== selectionKey) return
      const focusTrackId = detail.tracks.find(
        (track) => committed.tracks.some((created) => created.id === track.id),
      )?.id ?? detail.tracks[0]?.id ?? null
      const exactTask = { ...detail.task, registrationTracks: detail.tracks }
      setData((current) => {
        if (!current) return current
        const replaced = current.tasks.some((task) => task.id === exactTask.id)
        return {
          ...current,
          tasks: (replaced
            ? current.tasks.map((task) => task.id === exactTask.id ? exactTask : task)
            : [exactTask, ...current.tasks]),
        }
      })
      await refreshFirstTaskPageAfterMutation()
      setRegistrationCaseDetail(detail)
      setSelectedTask(exactTask)
      setSelectedRegistrationTrackId(focusTrackId)
      setSelectedRegistrationAppointmentId(null)
      registrationTrackSelectionRef.current = focusTrackId
        ? `${detail.task.id}:${focusTrackId}`
        : `case:${detail.task.id}`
      registrationCommittedReceiptRef.current = null
      setRegistrationApplicationHost({
        kind: "detail",
        taskId: detail.task.id,
        focusTrackId,
        appointmentId: null,
      })
      syncTaskDeepLink(detail.task.id, focusTrackId)
    } catch {
      if (registrationTrackSelectionRef.current !== selectionKey) return
      setRegistrationApplicationHost({
        kind: "refresh_failed",
        taskId: committed.taskId,
        focusTrackId: null,
        appointmentId: null,
        message: "저장은 완료됐지만 최신 내용을 불러오지 못했습니다",
      })
      syncTaskDeepLink(committed.taskId)
    }
  }, [form, loadRegistrationCaseForWorkspace, refreshFirstTaskPageAfterMutation, syncTaskDeepLink])

  const invalidateGeneralTaskDetailRead = useCallback(() => {
    const current = generalTaskDetailReadRef.current
    if (current.kind === "closed") return
    if (current.requestId === selectedDetailLoadRef.current) selectedDetailLoadRef.current += 1
    generalTaskDetailReadRef.current = { kind: "closed" }
    setGeneralTaskDetailRead(generalTaskDetailReadRef.current)
  }, [])

  const readGeneralTaskDetail = useCallback(async (taskId: string) => {
    const previous = generalTaskDetailReadRef.current
    if (previous.kind === "loading" && previous.taskId === taskId && previous.requestId === selectedDetailLoadRef.current) return
    const request = { kind: "loading", taskId, requestId: ++selectedDetailLoadRef.current } as const
    generalTaskDetailReadRef.current = request
    setGeneralTaskDetailRead(request)
    const isCurrent = () => workspaceMountedRef.current
      && generalTaskDetailReadRef.current === request
      && selectedDetailLoadRef.current === request.requestId
      && new URLSearchParams(window.location.search).get("taskId") === taskId
    try {
      const exactTask = await loadOpsTaskById(taskId)
      if (!isCurrent()) return
      if (!exactTask || exactTask.id !== taskId || exactTask.type !== "general") throw new Error("general_detail_unavailable")
      setSelectedTask(exactTask)
      setData((current) => current ? {
        ...current,
        tasks: current.tasks.map((task) => task.id === taskId ? exactTask : task),
      } : current)
      const ready = { ...request, kind: "ready" } as const
      generalTaskDetailReadRef.current = ready
      setGeneralTaskDetailRead(ready)
    } catch {
      if (!isCurrent()) return
      const failed = { ...request, kind: "failed" } as const
      generalTaskDetailReadRef.current = failed
      setGeneralTaskDetailRead(failed)
    }
  }, [])

  const openDetail = useCallback((task: OpsTask, trackId: string | null = null, options: { skipCommonRefresh?: boolean } = {}) => {
    const nextTrackId = task.type === "registration" ? trackId : null
    registrationTrackSelectionRef.current = nextTrackId ? `${task.id}:${nextTrackId}` : ""
    setRegistrationCaseDetail(null)
    setSelectedTask(task)
    setSelectedRegistrationTrackId(nextTrackId)
    setSelectedRegistrationAppointmentId(null)
    setRegistrationDetailLoadError("")
    setRegistrationApplicationHost({ kind: "closed" })
    setDetailOpen(true)
    syncTaskDeepLink(task.id, nextTrackId, null, "push")
    setMessage("")
    setFormCompletionBlockers([])
    setFormCompletionIntent(null)
    setNotice("")
    setStatusUndo(null)
    setCommentBody("")
    setAttachmentName("")
    setAttachmentLink("")
    if (task.type === "general") {
      void readGeneralTaskDetail(task.id)
      return
    }
    if (options.skipCommonRefresh && isTeacherReadOnlyTask(resolvedViewerRole, task.type)) return
    const detailLoad = ++selectedDetailLoadRef.current
    void (isTeacherReadOnlyTask(resolvedViewerRole, task.type) ? loadOperationalCommonTaskById : loadOpsTaskById)(task.id).then((exactTask) => {
      if (!exactTask || selectedDetailLoadRef.current !== detailLoad) return
      setSelectedTask(exactTask)
      setData((current) => {
        if (!current) return current
        return {
          ...current,
          tasks: current.tasks.map((currentTask) => currentTask.id === exactTask.id ? exactTask : currentTask),
        }
      })
    }).catch(() => undefined)
  }, [readGeneralTaskDetail, resolvedViewerRole, syncTaskDeepLink])

  const invalidateCommonPagePermission = numberedPage.invalidatePermission
  const openCommonRegistrationDetail = useCallback(async (taskId: string) => {
    if (commonReadDenied) return null
    const requestId = ++selectedDetailLoadRef.current
    const viewerId = currentUserId
    registrationTrackSelectionRef.current = `case:${taskId}`
    syncTaskDeepLink(taskId, null, null, "push")
    setRegistrationApplicationHost({ kind: "loading_detail", taskId, focusTrackId: null, appointmentId: null })
    const ownsRead = () => workspaceMountedRef.current && selectedDetailLoadRef.current === requestId
      && latestWorkspaceViewerIdRef.current === viewerId
      && new URLSearchParams(window.location.search).get("taskId") === taskId
    try {
      const task = await loadOperationalCommonTaskById(taskId)
      if (!ownsRead() || !task) return null
      registrationRowFocus.handoff(taskId)
      openDetail(task, null, { skipCommonRefresh: true })
      return { task, track: task.registrationTracks?.[0] || null, detail: null }
    } catch (error) {
      if (ownsRead()) {
        if (isNumberedPagePermissionError(error)) invalidateCommonPagePermission(error)
        else setRegistrationApplicationHost({ kind: "refresh_failed", taskId, focusTrackId: null, appointmentId: null, message: "운영 공통정보를 불러오지 못했습니다." })
      }
      return null
    }
  }, [commonReadDenied, currentUserId, invalidateCommonPagePermission, openDetail, registrationRowFocus, syncTaskDeepLink])

  const openWordRetestEditor = useCallback((
    task: OpsTask,
    intent: WordRetestEditIntent = "standard_edit",
    blockers: string[] = [],
  ) => {
    if (isClosedOpsTask(task)) {
      openDetail(task)
      return
    }

    const exactlyLinkedTeacher = wordRetestViewerRole === "teacher"
      && isWordRetestExactlyLinkedToTeacher(task, wordRetestRoleContext)
    if (wordRetestViewerRole === "teacher" && !exactlyLinkedTeacher) {
      openDetail(task)
      return
    }

    const nextEditMode: WordRetestEditMode = intent === "expected_quick"
      || (exactlyLinkedTeacher && getWordRetestWorkspaceRole(task) === "assistant")
      ? "expected_only"
      : "full"
    openEdit(task, blockers)
    setWordRetestEditMode(nextEditMode)
    setWordRetestEditIntent(intent)
    setFormDetailStep("word_retest_basic")
    setWordRetestPendingFocus(intent === "expected_quick" ? "expected_retest_date" : "")
  }, [openDetail, openEdit, wordRetestRoleContext, wordRetestViewerRole])

  useEffect(() => {
    if (!formOpen || wordRetestPendingFocus !== "expected_retest_date") return
    let animationFrame = 0
    let attempts = 0
    const focusExpectedRetestDate = () => {
      const trigger = expectedRetestDateTriggerRef.current
      if (trigger) {
        trigger.focus({ preventScroll: true })
        setWordRetestPendingFocus("")
        return
      }
      attempts += 1
      if (attempts < 8) animationFrame = window.requestAnimationFrame(focusExpectedRetestDate)
    }
    animationFrame = window.requestAnimationFrame(focusExpectedRetestDate)
    return () => window.cancelAnimationFrame(animationFrame)
  }, [formOpen, wordRetestEditMode, wordRetestPendingFocus])

  const openRegistrationTrack = useCallback(async (
    taskId: string,
    trackId: string,
    options: { allowDirectLoad?: boolean } = {},
  ) => {
    registrationObservationLoadOwnershipRef.current.invalidate()
    const task = taskById.get(taskId)
    if ((!task && !options.allowDirectLoad) || (task && task.type !== "registration")) {
      setMessage("선택한 등록 업무를 찾을 수 없습니다. 목록을 다시 불러오세요.")
      return null
    }

    if (isLegacyRegistrationTrackId(trackId)) {
      if (!task) {
        setMessage("선택한 등록 업무를 찾을 수 없습니다. 목록을 다시 불러오세요.")
        return null
      }
      openDetail(task, trackId)
      syncTaskDeepLink(taskId, null)
      return { task, track: task.registrationTracks?.find((item) => item.id === trackId) || null, detail: null }
    }

    if (operationalReadOnly) return openCommonRegistrationDetail(taskId)

    const selectionKey = `${taskId}:${trackId}`
    registrationTrackSelectionRef.current = selectionKey
    registrationObservationDeepLinkTargetRef.current = null
    registrationCommittedReceiptRef.current = null
    setRegistrationDeepLinkedAttempt(null)
    setFormOpen(false)
    setDetailOpen(false)
    setRegistrationApplicationDirty(false)
    setRegistrationCaseDetail(null)
    setSelectedTask(task || null)
    setSelectedRegistrationTrackId(trackId)
    setSelectedRegistrationAppointmentId(null)
    setRegistrationDetailLoadError("")
    setRegistrationApplicationHost({
      kind: "loading_detail",
      taskId,
      focusTrackId: trackId,
      appointmentId: null,
    })
    syncTaskDeepLink(taskId, trackId, null, "push")
    setMessage("")
    setNotice("")
    const editorReady = preloadRegistrationApplication()
    const scope = options.allowDirectLoad ? undefined : completedLevelTestScope(taskId, trackId)
    let levelTest: FailedLevelTestRead | undefined
    const levelTestRead: RegistrationLevelTestRead | undefined = scope && {
      ...scope,
      onMessageDenied: facts => { levelTest = { ...scope, ...facts } },
    }
    try {
      const [detail] = await Promise.all([
        loadRegistrationCaseForWorkspace(taskId, false, levelTestRead),
        editorReady,
      ])
      if (
        registrationTrackSelectionRef.current !== selectionKey
        || (!task && latestWorkspaceViewerIdRef.current !== currentUserId)
      ) return null
      const track = detail.tracks.find((item) => item.id === trackId)
      if (!track) {
        setSelectedRegistrationTrackId(null)
        setRegistrationCaseDetail(null)
        registrationTrackSelectionRef.current = ""
        syncTaskDeepLink(taskId, null)
        setMessage("선택한 과목 흐름이 변경되었습니다. 목록을 다시 불러오세요.")
        setRegistrationApplicationHost({
          kind: "refresh_failed",
          taskId,
          focusTrackId: null,
          appointmentId: null,
          message: "선택한 과목 흐름이 변경되었습니다. 목록을 다시 불러오세요.",
        })
        return null
      }
      const exactTask = { ...detail.task, registrationTracks: detail.tracks }
      if (!task) workspaceDataViewerIdRef.current = currentUserId
      setRegistrationDetailLoadError("")
      setRegistrationCaseDetail(detail)
      setSelectedTask(exactTask)
      setRegistrationApplicationHost({
        kind: "detail",
        taskId,
        focusTrackId: track.id,
        appointmentId: null,
      })
      if (canManageRegistrationWorkflow) void ensureRegistrationOptions(true)
      return { task: exactTask, track, detail }
    } catch {
      if (registrationTrackSelectionRef.current === selectionKey) {
        setRegistrationDetailLoadError("선택한 과목 상세를 불러오지 못했습니다.")
        setRegistrationApplicationHost({
          kind: "refresh_failed",
          taskId,
          focusTrackId: trackId,
          appointmentId: null,
          message: "선택한 과목 상세를 불러오지 못했습니다.",
          fromCompletedList: Boolean(scope),
          levelTest,
        })
      }
      return null
    }
  }, [completedLevelTestScope, operationalReadOnly, openCommonRegistrationDetail, canManageRegistrationWorkflow, currentUserId, ensureRegistrationOptions, loadRegistrationCaseForWorkspace, openDetail, syncTaskDeepLink, taskById])

  const openRegistrationCase = useCallback(async (
    taskId: string,
    options: { allowDirectLoad?: boolean } = {},
  ) => {
    registrationObservationLoadOwnershipRef.current.invalidate()
    const task = taskById.get(taskId)
    if ((!task && !options.allowDirectLoad) || (task && task.type !== "registration")) {
      setMessage("선택한 등록 업무를 찾을 수 없습니다. 목록을 다시 불러오세요.")
      return null
    }

    if (operationalReadOnly) return openCommonRegistrationDetail(taskId)

    const selectionKey = `case:${taskId}`
    registrationTrackSelectionRef.current = selectionKey
    registrationObservationDeepLinkTargetRef.current = null
    registrationCommittedReceiptRef.current = null
    setRegistrationDeepLinkedAttempt(null)
    setFormOpen(false)
    setDetailOpen(false)
    setRegistrationApplicationDirty(false)
    setRegistrationCaseDetail(null)
    setSelectedTask(task || null)
    setSelectedRegistrationTrackId(null)
    setSelectedRegistrationAppointmentId(null)
    setRegistrationDetailLoadError("")
    setRegistrationApplicationHost({
      kind: "loading_detail",
      taskId,
      focusTrackId: null,
      appointmentId: null,
    })
    syncTaskDeepLink(taskId, null, null, "push")
    setMessage("")
    setNotice("")

    const editorReady = preloadRegistrationApplication()
    try {
      const [detail] = await Promise.all([
        loadRegistrationCaseForWorkspace(taskId),
        editorReady,
      ])
      if (
        registrationTrackSelectionRef.current !== selectionKey
        || (!task && latestWorkspaceViewerIdRef.current !== currentUserId)
      ) return null

      const canonicalTrack = detail.tracks.find((track) => !track.legacy) || null
      const exactTask = { ...detail.task, registrationTracks: detail.tracks }
      const focusTrackId = canonicalTrack?.id || null
      if (!task) workspaceDataViewerIdRef.current = currentUserId
      registrationTrackSelectionRef.current = focusTrackId ? `${taskId}:${focusTrackId}` : selectionKey
      setRegistrationDetailLoadError("")
      setRegistrationCaseDetail(detail)
      setSelectedTask(exactTask)
      setSelectedRegistrationTrackId(focusTrackId)
      setRegistrationApplicationHost({
        kind: "detail",
        taskId,
        focusTrackId,
        appointmentId: null,
      })
      if (canManageRegistrationWorkflow) void ensureRegistrationOptions(true)
      syncTaskDeepLink(taskId, focusTrackId)
      return { task: exactTask, track: canonicalTrack, detail }
    } catch {
      if (registrationTrackSelectionRef.current === selectionKey) {
        setRegistrationDetailLoadError("등록 상세를 불러오지 못했습니다.")
        setRegistrationApplicationHost({
          kind: "refresh_failed",
          taskId,
          focusTrackId: null,
          appointmentId: null,
          message: "등록 상세를 불러오지 못했습니다.",
        })
      }
      return null
    }
  }, [operationalReadOnly, openCommonRegistrationDetail, canManageRegistrationWorkflow, currentUserId, ensureRegistrationOptions, loadRegistrationCaseForWorkspace, syncTaskDeepLink, taskById])

  const editRegistrationTrack = useCallback(async (taskId: string, trackId: string) => {
    if (!canManageRegistrationWorkflow || operationalReadOnly) return
    if (!isLegacyRegistrationTrackId(trackId)) {
      await openRegistrationTrack(taskId, trackId)
      return
    }
    // Opening detail first pushes a task-only deep link. Its canonical read can
    // then dismiss the legacy form while the user is editing the inquiry.
    const task = taskById.get(taskId)
    const tracks = task?.registrationTracks
    if (task?.type !== "registration" || !tracks?.some((track) => track.id === trackId)
      || !tracks.every((track) => track.legacy && track.taskId === taskId && track.id === `legacy:${taskId}:${track.subject}`)) {
      await openRegistrationCase(taskId)
      return
    }
    registrationObservationLoadOwnershipRef.current.invalidate()
    openEdit(task)
  }, [canManageRegistrationWorkflow, operationalReadOnly, openEdit, openRegistrationCase, openRegistrationTrack, taskById])

  const openRegistrationAppointment = useCallback(async (
    taskId: string,
    appointmentId: string,
    preferredTrackId: string | null = null,
    options: { allowDirectLoad?: boolean } = {},
  ) => {
    registrationObservationLoadOwnershipRef.current.invalidate()
    const task = taskById.get(taskId)
    if ((!task && !options.allowDirectLoad) || (task && task.type !== "registration")) {
      setMessage("선택한 등록 예약을 찾을 수 없습니다. 달력을 다시 불러오세요.")
      return null
    }

    if (operationalReadOnly) return openCommonRegistrationDetail(taskId)

    const selectionKey = `appointment:${taskId}:${appointmentId}`
    registrationTrackSelectionRef.current = selectionKey
    registrationObservationDeepLinkTargetRef.current = null
    registrationCommittedReceiptRef.current = null
    setRegistrationDeepLinkedAttempt(null)
    setRegistrationMode("calendar")
    setFormOpen(false)
    setDetailOpen(false)
    setRegistrationApplicationDirty(false)
    setSelectedTask(task || null)
    setSelectedRegistrationTrackId(null)
    setSelectedRegistrationAppointmentId(appointmentId)
    setRegistrationCaseDetail(null)
    setRegistrationDetailLoadError("")
    setRegistrationApplicationHost({
      kind: "loading_detail",
      taskId,
      focusTrackId: preferredTrackId,
      appointmentId,
    })
    syncTaskDeepLink(taskId, null, appointmentId, "push")
    setMessage("")
    setNotice("")
    const editorReady = preloadRegistrationApplication()

    try {
      const [detail] = await Promise.all([
        loadRegistrationCaseForWorkspace(taskId),
        editorReady,
      ])
      if (
        registrationTrackSelectionRef.current !== selectionKey
        || (!task && latestWorkspaceViewerIdRef.current !== currentUserId)
      ) return null
      const appointmentFocus = resolveRegistrationAppointmentFocus(detail, appointmentId, preferredTrackId)
      if (!appointmentFocus) {
        setSelectedRegistrationAppointmentId(null)
        setRegistrationCaseDetail(null)
        setRegistrationApplicationHost({ kind: "closed" })
        registrationTrackSelectionRef.current = ""
        syncTaskDeepLink(null)
        setMessage("예약 정보가 변경되었습니다. 등록 달력을 다시 확인하세요.")
        return null
      }
      const { appointment, focusTrackId: nextTrackId } = appointmentFocus
      const exactTask = { ...detail.task, registrationTracks: detail.tracks }
      if (!task) workspaceDataViewerIdRef.current = currentUserId
      setRegistrationDetailLoadError("")
      registrationTrackSelectionRef.current = `${taskId}:${nextTrackId}`
      setRegistrationCaseDetail(detail)
      setSelectedTask(exactTask)
      setSelectedRegistrationTrackId(nextTrackId)
      setSelectedRegistrationAppointmentId(appointmentId)
      setRegistrationApplicationHost({
        kind: "detail",
        taskId,
        focusTrackId: nextTrackId,
        appointmentId,
      })
      if (canManageRegistrationWorkflow) void ensureRegistrationOptions(true)
      syncTaskDeepLink(taskId, nextTrackId, appointmentId)
      return { task: exactTask, detail, appointment, trackId: nextTrackId }
    } catch {
      if (registrationTrackSelectionRef.current === selectionKey) {
        setRegistrationDetailLoadError("등록 예약 상세를 불러오지 못했습니다.")
        setRegistrationApplicationHost({
          kind: "refresh_failed",
          taskId,
          focusTrackId: preferredTrackId,
          appointmentId,
          message: "등록 예약 상세를 불러오지 못했습니다.",
        })
      }
      return null
    }
  }, [operationalReadOnly, openCommonRegistrationDetail, canManageRegistrationWorkflow, currentUserId, ensureRegistrationOptions, loadRegistrationCaseForWorkspace, syncTaskDeepLink, taskById])

  const openRegistrationObservation = useCallback(async (
    target: RegistrationObservationDirectTarget,
  ) => {
    if (operationalReadOnly) { await openCommonRegistrationDetail(target.taskId); return null }
    if (registrationObservationRuntime.runtimeVersion !== 1) return null
    const task = taskById.get(target.taskId)
    if (task && task.type !== "registration") return null

    const selectionKey = `observation:${target.taskId}:${target.trackId}:${target.appointmentId}:${target.observationId}`
    const requestContext = {
      targetKey: selectionKey,
      viewerId: currentUserId,
      runtimeVersion: registrationObservationRuntime.runtimeVersion,
    } as const
    const requestToken = registrationObservationLoadOwnershipRef.current.begin(requestContext)
    registrationTrackSelectionRef.current = selectionKey
    registrationObservationDeepLinkTargetRef.current = target
    registrationCommittedReceiptRef.current = null
    setRegistrationMode("calendar")
    setFormOpen(false)
    setDetailOpen(false)
    setRegistrationApplicationDirty(false)
    setRegistrationDeepLinkedAttempt(null)
    setSelectedTask(task || null)
    setSelectedRegistrationTrackId(target.trackId)
    setSelectedRegistrationAppointmentId(target.appointmentId)
    setRegistrationCaseDetail(null)
    setRegistrationDetailLoadError("")
    setRegistrationApplicationHost({
      kind: "loading_detail",
      taskId: target.taskId,
      focusTrackId: target.trackId,
      appointmentId: target.appointmentId,
    })
    setMessage("")
    setNotice("")

    void preloadRegistrationApplication()
    try {
      const [detail, attempt] = await Promise.all([
        loadRegistrationCaseForWorkspace(target.taskId),
        loadRegistrationObservationDeepLinkedAttempt(
          target,
          (input) => loadRegistrationObservationManagerAttempt(registrationObservationClient, input),
        ),
      ])
      const currentRequestContext = {
        targetKey: registrationTrackSelectionRef.current,
        viewerId: latestWorkspaceViewerIdRef.current,
        runtimeVersion: registrationObservationRuntimeVersionRef.current,
      } as const
      if (
        !registrationObservationLoadOwnershipRef.current.owns(requestToken, currentRequestContext)
        || (!task && latestWorkspaceViewerIdRef.current !== currentUserId)
      ) return null
      if (!attempt) {
        registrationObservationLoadOwnershipRef.current.invalidate(requestToken)
        registrationTrackSelectionRef.current = ""
        setRegistrationDeepLinkedAttempt(null)
        setRegistrationCaseDetail(null)
        setSelectedTask(null)
        setSelectedRegistrationTrackId(null)
        setSelectedRegistrationAppointmentId(null)
        setRegistrationApplicationHost({ kind: "closed" })
        registrationObservationDeepLinkTargetRef.current = null
        syncTaskDeepLink(null)
        return null
      }
      const track = detail.task.id === target.taskId
        ? detail.tracks.find((item) => item.id === target.trackId) || null
        : null
      if (!track) {
        registrationObservationLoadOwnershipRef.current.invalidate(requestToken)
        registrationTrackSelectionRef.current = ""
        setRegistrationDeepLinkedAttempt(null)
        setRegistrationCaseDetail(null)
        setSelectedTask(null)
        setSelectedRegistrationTrackId(null)
        setSelectedRegistrationAppointmentId(null)
        setRegistrationApplicationHost({ kind: "closed" })
        registrationObservationDeepLinkTargetRef.current = null
        syncTaskDeepLink(null)
        return null
      }

      const exactTask = { ...detail.task, registrationTracks: detail.tracks }
      if (!task) workspaceDataViewerIdRef.current = currentUserId
      setRegistrationDetailLoadError("")
      setRegistrationDeepLinkedAttempt(attempt)
      setRegistrationCaseDetail(detail)
      setSelectedTask(exactTask)
      setSelectedRegistrationTrackId(track.id)
      setSelectedRegistrationAppointmentId(target.appointmentId)
      setRegistrationApplicationHost({
        kind: "detail",
        taskId: target.taskId,
        focusTrackId: track.id,
        appointmentId: target.appointmentId,
      })
      if (canManageRegistrationWorkflow) void ensureRegistrationOptions(true)
      return { task: exactTask, detail, attempt, trackId: track.id }
    } catch {
      const currentRequestContext = {
        targetKey: registrationTrackSelectionRef.current,
        viewerId: latestWorkspaceViewerIdRef.current,
        runtimeVersion: registrationObservationRuntimeVersionRef.current,
      } as const
      if (registrationObservationLoadOwnershipRef.current.owns(requestToken, currentRequestContext)) {
        registrationObservationLoadOwnershipRef.current.invalidate(requestToken)
        registrationTrackSelectionRef.current = ""
        setRegistrationDeepLinkedAttempt(null)
        setRegistrationCaseDetail(null)
        setSelectedTask(null)
        setSelectedRegistrationTrackId(null)
        setSelectedRegistrationAppointmentId(null)
        setRegistrationApplicationHost({ kind: "closed" })
        registrationObservationDeepLinkTargetRef.current = null
        syncTaskDeepLink(null)
      }
      return null
    }
  }, [operationalReadOnly, openCommonRegistrationDetail, canManageRegistrationWorkflow, currentUserId, ensureRegistrationOptions, loadRegistrationCaseForWorkspace, registrationObservationRuntime.runtimeVersion, syncTaskDeepLink, taskById])

  const rejectRegistrationObservationRoute = useCallback((currentSearchParams: URLSearchParams) => {
    registrationObservationLoadOwnershipRef.current.invalidate()
    registrationTrackSelectionRef.current = ""
    registrationObservationDeepLinkTargetRef.current = null
    setFormOpen((current) => current ? false : current)
    setDetailOpen((current) => current ? false : current)
    setRegistrationApplicationDirty((current) => current ? false : current)
    setRegistrationDeepLinkedAttempt((current) => current === null ? current : null)
    setRegistrationCaseDetail((current) => current === null ? current : null)
    setSelectedTask((current) => current === null ? current : null)
    setSelectedRegistrationTrackId((current) => current === null ? current : null)
    setSelectedRegistrationAppointmentId((current) => current === null ? current : null)
    setRegistrationDetailLoadError((current) => current ? "" : current)
    setRegistrationApplicationHost((current) => current.kind === "closed"
      ? current
      : { kind: "closed" })

    const safeMode = registrationObservationRuntime.runtimeVersion === 0
      ? "list"
      : registrationMode
    const safeView = registrationObservationRuntime.runtimeVersion === 0
      && registrationView === "observation"
      ? "waiting"
      : registrationView
    const target: RegistrationWorkspaceRouteTarget = safeMode === "calendar"
      ? {
          mode: "calendar",
          calendarKind: normalizeRegistrationWorkspaceCalendarKind(
            registrationCalendarKind,
            registrationObservationRuntime.runtimeVersion,
          ),
        }
      : {
          mode: "list",
          view: safeView,
          ownerScope: registrationConsultationOwnerScope,
          subject: registrationSubjectScope,
        }
    const nextSearchParams = buildRegistrationWorkspaceSearchParams(currentSearchParams, target)
    const currentQuery = currentSearchParams.toString()
    const nextQuery = nextSearchParams.toString()
    if (currentQuery === nextQuery) return
    window.history.replaceState(
      window.history.state,
      "",
      `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ""}`,
    )
  }, [
    registrationCalendarKind,
    registrationConsultationOwnerScope,
    registrationSubjectScope,
    registrationMode,
    registrationObservationRuntime.runtimeVersion,
    registrationView,
  ])

  useRegistrationObservationRouteAdjudication({
    enabled: isRegistrationWorkspace,
    viewerId: registrationViewerId,
    searchParams: new URLSearchParams(searchParams.toString()),
    observationRuntimeVersion: registrationObservationRuntime.runtimeVersion,
    runtimeProbed: registrationObservationRuntimeProbed,
    workspaceReady: Boolean(data && workspaceDataBelongsToCurrentViewer),
    currentSelectionKey: registrationTrackSelectionRef.current,
    onOpen: openRegistrationObservation,
    onReject: rejectRegistrationObservationRoute,
  })

  const openRegistrationCalendarItem = useCallback((item: RegistrationAppointmentCalendarItem) => {
    const canonicalUrl = new URL(item.href, window.location.origin)
    if (item.kind === "observation") {
      const queryString = canonicalUrl.searchParams.toString()
      writeTaskHistoryUrl(`${canonicalUrl.pathname}?${queryString}`, "push")
      void openRegistrationObservation({
        kind: "observation",
        taskId: item.taskId,
        trackId: item.observationTrackId,
        appointmentId: item.appointmentId,
        observationId: item.observationId,
        view: "calendar",
      })
      return
    }
    const currentSearchParams = new URLSearchParams(window.location.search)
    for (const key of ["fixture", "fixtureRole", "kind"] as const) {
      const value = currentSearchParams.get(key)
      if (value) canonicalUrl.searchParams.set(key, value)
    }
    const queryString = canonicalUrl.searchParams.toString()
    writeTaskHistoryUrl(`${canonicalUrl.pathname}${queryString ? `?${queryString}` : ""}`, "push")
    void openRegistrationAppointment(item.taskId, item.appointmentId, item.trackIds[0] || null, { allowDirectLoad: true })
  }, [openRegistrationAppointment, openRegistrationObservation, writeTaskHistoryUrl])

  const handleSelectRegistrationTrack = useCallback((trackId: string) => {
    const taskId = registrationCaseDetail?.task.id || selectedTask?.id || ""
    if (!taskId || !trackId) return
    const leavingObservationDeepLink = registrationObservationDeepLinkTargetRef.current !== null
    const nextAppointmentId = leavingObservationDeepLink ? null : selectedRegistrationAppointmentId
    registrationObservationLoadOwnershipRef.current.invalidate()
    setRegistrationDeepLinkedAttempt(null)
    registrationObservationDeepLinkTargetRef.current = null
    registrationTrackSelectionRef.current = `${taskId}:${trackId}`
    setSelectedRegistrationTrackId(trackId)
    if (leavingObservationDeepLink) setSelectedRegistrationAppointmentId(null)
    setRegistrationApplicationHost((current) => current.kind === "detail"
      ? {
          ...current,
          focusTrackId: trackId,
          appointmentId: nextAppointmentId,
        }
      : current)
    if (leavingObservationDeepLink) {
      syncTaskDeepLink(taskId, trackId, null)
    } else {
      syncTaskDeepLink(taskId, trackId, selectedRegistrationAppointmentId)
    }
    setMessage("")
  }, [registrationCaseDetail?.task.id, selectedRegistrationAppointmentId, selectedTask?.id, syncTaskDeepLink])

  const handleRegistrationAppointmentOpenChange = useCallback((appointmentId: string | null) => {
    const taskId = registrationCaseDetail?.task.id || selectedTask?.id || ""
    const trackId = selectedRegistrationTrackIdRef.current
    registrationObservationLoadOwnershipRef.current.invalidate()
    setRegistrationDeepLinkedAttempt(null)
    registrationObservationDeepLinkTargetRef.current = null
    setSelectedRegistrationAppointmentId(appointmentId)
    setRegistrationApplicationHost((current) => current.kind === "detail"
      ? { ...current, appointmentId }
      : current)
    if (taskId) syncTaskDeepLink(taskId, trackId, appointmentId)
  }, [registrationCaseDetail?.task.id, selectedTask?.id, syncTaskDeepLink])

  const reloadRegistrationCaseDetail = useCallback(async (preferredTrackId?: string) => {
    const taskId = registrationCaseDetail?.task.id || selectedTask?.id || ""
    const currentTrackId = preferredTrackId || selectedRegistrationTrackIdRef.current || ""
    if (!taskId || !registrationViewerId || !currentTrackId || isLegacyRegistrationTrackId(currentTrackId)) return
    const deepLinkTarget = registrationObservationDeepLinkTargetRef.current
    if (deepLinkTarget) {
      const currentTarget = getRegistrationDirectDeepLinkTarget({
        viewerId: registrationViewerId,
        searchParams: new URLSearchParams(window.location.search),
        observationRuntimeVersion: registrationObservationRuntime.runtimeVersion,
        workspaceReady: true,
        currentSelectionKey: "",
      })
      const exactTarget = currentTarget?.kind === "observation"
        && currentTarget.taskId === deepLinkTarget.taskId
        && currentTarget.trackId === deepLinkTarget.trackId
        && currentTarget.appointmentId === deepLinkTarget.appointmentId
        && currentTarget.observationId === deepLinkTarget.observationId
        ? currentTarget
        : null
      if (!exactTarget) {
        registrationObservationLoadOwnershipRef.current.invalidate()
        setFormOpen(false)
        setDetailOpen(false)
        setRegistrationApplicationDirty(false)
        setRegistrationDeepLinkedAttempt(null)
        setRegistrationCaseDetail(null)
        setSelectedTask(null)
        setSelectedRegistrationTrackId(null)
        setSelectedRegistrationAppointmentId(null)
        setRegistrationApplicationHost({ kind: "closed" })
        registrationTrackSelectionRef.current = ""
        registrationObservationDeepLinkTargetRef.current = null
        syncTaskDeepLink(null)
        return
      }
      const observationSelectionKey = `observation:${exactTarget.taskId}:${exactTarget.trackId}:${exactTarget.appointmentId}:${exactTarget.observationId}`
      const observationRequestContext = {
        targetKey: observationSelectionKey,
        viewerId: currentUserId,
        runtimeVersion: registrationObservationRuntime.runtimeVersion,
      } as const
      const observationRequestToken = registrationObservationLoadOwnershipRef.current.begin(observationRequestContext)
      registrationTrackSelectionRef.current = observationSelectionKey
      try {
        const [detail, , attempt] = await Promise.all([
          loadRegistrationCaseForWorkspace(exactTarget.taskId, true),
          reload(true, false),
          loadRegistrationObservationDeepLinkedAttempt(
            exactTarget,
            (input) => loadRegistrationObservationManagerAttempt(registrationObservationClient, input),
          ),
        ])
        const currentObservationRequestContext = {
          targetKey: registrationTrackSelectionRef.current,
          viewerId: latestWorkspaceViewerIdRef.current,
          runtimeVersion: registrationObservationRuntimeVersionRef.current,
        } as const
        if (!registrationObservationLoadOwnershipRef.current.owns(
          observationRequestToken,
          currentObservationRequestContext,
        )) return
        const nextTrack = detail.task.id === exactTarget.taskId
          ? detail.tracks.find((track) => track.id === exactTarget.trackId) || null
          : null
        if (!attempt || !nextTrack) {
          registrationObservationLoadOwnershipRef.current.invalidate(observationRequestToken)
          registrationTrackSelectionRef.current = ""
          setRegistrationDeepLinkedAttempt(null)
          setRegistrationCaseDetail(null)
          setSelectedTask(null)
          setSelectedRegistrationTrackId(null)
          setSelectedRegistrationAppointmentId(null)
          setRegistrationApplicationHost({ kind: "closed" })
          registrationObservationDeepLinkTargetRef.current = null
          syncTaskDeepLink(null)
          return
        }
        setRegistrationDeepLinkedAttempt(attempt)
        setRegistrationCaseDetail(detail)
        setSelectedTask({ ...detail.task, registrationTracks: detail.tracks })
        setSelectedRegistrationTrackId(nextTrack.id)
        setSelectedRegistrationAppointmentId(exactTarget.appointmentId)
        setRegistrationApplicationHost({
          kind: "detail",
          taskId: exactTarget.taskId,
          focusTrackId: nextTrack.id,
          appointmentId: exactTarget.appointmentId,
        })
        return
      } catch (error) {
        const currentObservationRequestContext = {
          targetKey: registrationTrackSelectionRef.current,
          viewerId: latestWorkspaceViewerIdRef.current,
          runtimeVersion: registrationObservationRuntimeVersionRef.current,
        } as const
        if (registrationObservationLoadOwnershipRef.current.owns(
          observationRequestToken,
          currentObservationRequestContext,
        )) {
          registrationObservationLoadOwnershipRef.current.invalidate(observationRequestToken)
          registrationTrackSelectionRef.current = ""
          setRegistrationDeepLinkedAttempt(null)
          setRegistrationCaseDetail(null)
          setSelectedTask(null)
          setSelectedRegistrationTrackId(null)
          setSelectedRegistrationAppointmentId(null)
          setRegistrationApplicationHost({ kind: "closed" })
          registrationObservationDeepLinkTargetRef.current = null
          syncTaskDeepLink(null)
        }
        throw error
      }
    }
    const selectionKey = `${taskId}:${currentTrackId}`
    registrationObservationLoadOwnershipRef.current.invalidate()
    registrationTrackSelectionRef.current = selectionKey
    try {
      const [detail] = await Promise.all([
        loadRegistrationCaseForWorkspace(taskId, true),
        reload(true, false),
      ])
      if (registrationTrackSelectionRef.current !== selectionKey) return
      const nextTrack = detail.tracks.find((track) => track.id === currentTrackId) || detail.tracks[0] || null
      setRegistrationCaseDetail(detail)
      setSelectedTask({ ...detail.task, registrationTracks: detail.tracks })
      setSelectedRegistrationTrackId(nextTrack?.id || null)
      setRegistrationApplicationHost({
        kind: "detail",
        taskId,
        focusTrackId: nextTrack?.id || null,
        appointmentId: selectedRegistrationAppointmentId,
      })
      syncTaskDeepLink(taskId, nextTrack?.id || null, selectedRegistrationAppointmentId)
    } catch (error) {
      if (registrationTrackSelectionRef.current === selectionKey) {
        setMessage(getOpsTaskActionErrorMessage(error, "등록 상세를 다시 불러오지 못했습니다."))
      }
      throw error
    }
  }, [currentUserId, loadRegistrationCaseForWorkspace, registrationCaseDetail?.task.id, registrationObservationRuntime.runtimeVersion, registrationViewerId, reload, selectedRegistrationAppointmentId, selectedTask?.id, syncTaskDeepLink])

  async function retryCommittedRegistrationCaseRefresh() {
    const committed = registrationCommittedReceiptRef.current
    if (committed) {
      await rehydrateCommittedRegistrationCase(committed)
      return
    }
    if (registrationApplicationHost.kind !== "refresh_failed") return
    const { taskId, focusTrackId, appointmentId } = registrationApplicationHost
    const scope = registrationApplicationHost.fromCompletedList && !appointmentId
      ? completedLevelTestScope(taskId, focusTrackId)
      : undefined
    let levelTest: FailedLevelTestRead | undefined
    const levelTestRead: RegistrationLevelTestRead | undefined = scope && {
      ...scope,
      onMessageDenied: facts => { levelTest = { ...scope, ...facts } },
    }
    // Keep the current row selected. A new route key would reopen it as a direct
    // link and discard the retry's scoped failure when both share one request.
    const selectionKey = scope
      ? `${taskId}:${scope.trackId}`
      : `retry:${taskId}:${focusTrackId || ""}:${appointmentId || ""}`
    registrationTrackSelectionRef.current = selectionKey
    setRegistrationApplicationHost({ kind: "loading_detail", taskId, focusTrackId, appointmentId })
    try {
      const detail = await loadRegistrationCaseForWorkspace(taskId, true, levelTestRead)
      if (registrationTrackSelectionRef.current !== selectionKey) return
      const appointmentFocus = appointmentId
        ? resolveRegistrationAppointmentFocus(detail, appointmentId, focusTrackId)
        : null
      if (appointmentId && !appointmentFocus) {
        closeRegistrationApplicationHost()
        setMessage("예약 정보가 변경되었습니다. 등록 달력을 다시 확인하세요.")
        return
      }
      const nextTrackId = appointmentFocus?.focusTrackId
        || (detail.tracks.some((track) => track.id === focusTrackId) ? focusTrackId : detail.tracks[0]?.id || null)
      const exactTask = { ...detail.task, registrationTracks: detail.tracks }
      setRegistrationCaseDetail(detail)
      setSelectedTask(exactTask)
      setSelectedRegistrationTrackId(nextTrackId)
      setSelectedRegistrationAppointmentId(appointmentId)
      registrationTrackSelectionRef.current = nextTrackId ? `${taskId}:${nextTrackId}` : `case:${taskId}`
      setRegistrationApplicationHost({ kind: "detail", taskId, focusTrackId: nextTrackId, appointmentId })
      syncTaskDeepLink(taskId, nextTrackId, appointmentId)
    } catch {
      if (registrationTrackSelectionRef.current !== selectionKey) return
      setRegistrationApplicationHost({
        kind: "refresh_failed",
        taskId,
        focusTrackId,
        appointmentId,
        message: "등록 신청서를 불러오지 못했습니다.",
        fromCompletedList: Boolean(scope),
        levelTest,
      })
    }
  }

  const closeRegistrationApplicationHost = useCallback((syncLocation = true) => {
    registrationObservationLoadOwnershipRef.current.invalidate()
    setRegistrationApplicationHost({ kind: "closed" })
    setFormOpen(false)
    setDetailOpen(false)
    setSelectedTask(null)
    setSelectedRegistrationTrackId(null)
    setSelectedRegistrationAppointmentId(null)
    setRegistrationDeepLinkedAttempt(null)
    setRegistrationCaseDetail(null)
    setRegistrationDetailLoadError("")
    setRegistrationApplicationDirty(false)
    setFormCompletionIntent(null)
    registrationTrackSelectionRef.current = ""
    registrationObservationDeepLinkTargetRef.current = null
    registrationCreateAttemptRef.current = null
    registrationCommittedReceiptRef.current = null
    registrationCloseDeepLinkRestoreRef.current = null
    if (syncLocation) syncTaskDeepLink(null)
  }, [syncTaskDeepLink])

  const requestRegistrationApplicationClose = useCallback(() => {
    if (saving && registrationApplicationHost.kind === "create") return
    const hasUnsavedInput = (registrationApplicationHost.kind === "create" && isFormDirty)
      || (registrationApplicationHost.kind === "detail" && registrationApplicationDirty)
    if (hasUnsavedInput) {
      formCloseReturnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      setConfirmingFormClose(true)
      return
    }
    setMessage("")
    setFormCompletionBlockers([])
    closeRegistrationApplicationHost()
  }, [closeRegistrationApplicationHost, isFormDirty, registrationApplicationDirty, registrationApplicationHost.kind, saving])

  useEffect(() => {
    if (deleteTarget) return
    const acceptedRouteNavigation = acceptedRouteNavigationRef.current
    acceptedRouteNavigationRef.current = false
    const currentSearchParams = new URLSearchParams(window.location.search)
    if (currentSearchParams.has("observationId")) return
    const deepLinkedTaskId = currentSearchParams.get("taskId") || ""
    const deepLinkedTrackId = currentSearchParams.get("trackId") || ""
    const deepLinkedAppointmentId = currentSearchParams.get("appointmentId") || ""
    const generalRead = generalTaskDetailReadRef.current
    if (generalRead.kind !== "closed" && generalRead.taskId !== deepLinkedTaskId) invalidateGeneralTaskDetailRead()
    if (operationalReadOnly && detailOpen && selectedTask?.id === deepLinkedTaskId) return
    const directRegistrationTarget = isRegistrationWorkspace ? getRegistrationDirectDeepLinkTarget({
      viewerId: registrationViewerId,
      searchParams: currentSearchParams,
      observationRuntimeVersion: registrationObservationRuntime.runtimeVersion,
      workspaceReady: Boolean(data && workspaceDataBelongsToCurrentViewer),
      currentSelectionKey: registrationTrackSelectionRef.current,
      currentAppointmentId: selectedRegistrationAppointmentId || "",
    }) : null
    if (!deepLinkedTaskId) {
      if (!isRegistrationWorkspace) {
        setDetailOpen(false)
        setSelectedTask(null)
      }
      if (!["loading_detail", "detail", "refresh_failed"].includes(registrationApplicationHost.kind)) return
      if (!("taskId" in registrationApplicationHost)) return
      const dirtyBackPlan = getRegistrationDirtyBackPlan({
        urlHasTask: false,
        hostKind: registrationApplicationHost.kind,
        dirty: !acceptedRouteNavigation && registrationApplicationDirty,
        taskId: registrationApplicationHost.taskId,
        focusTrackId: registrationApplicationHost.focusTrackId,
        appointmentId: registrationApplicationHost.appointmentId,
      })
      if (!dirtyBackPlan.requestClose) return
      if (dirtyBackPlan.restoreDeepLink) {
        registrationCloseDeepLinkRestoreRef.current = {
          taskId: registrationApplicationHost.taskId,
          focusTrackId: registrationApplicationHost.focusTrackId,
          appointmentId: registrationApplicationHost.appointmentId,
        }
        const pushedDetailUrl = pushedTaskDetailHistoryUrlRef.current
          ? new URL(pushedTaskDetailHistoryUrlRef.current, window.location.origin)
          : null
        registrationCloseHistoryRestoreRef.current = pushedDetailUrl
          && pushedDetailUrl.pathname === window.location.pathname
          && pushedDetailUrl.searchParams.get("taskId") === registrationApplicationHost.taskId
          && (pushedDetailUrl.searchParams.get("trackId") || null) === registrationApplicationHost.focusTrackId
          && (pushedDetailUrl.searchParams.get("appointmentId") || null) === registrationApplicationHost.appointmentId
          ? "forward"
          : "replace"
      }
      if (acceptedRouteNavigation) closeRegistrationApplicationHost()
      else requestRegistrationApplicationClose()
      return
    }
    if (directRegistrationTarget) {
      if (directRegistrationTarget.kind === "appointment") {
        void openRegistrationAppointment(
          directRegistrationTarget.taskId,
          directRegistrationTarget.appointmentId,
          directRegistrationTarget.trackId,
          { allowDirectLoad: true },
        )
        return
      }
      if (directRegistrationTarget.kind === "case") {
        void openRegistrationCase(
          directRegistrationTarget.taskId,
          { allowDirectLoad: true },
        )
        return
      }
      setSelectedRegistrationAppointmentId(null)
      setSelectedRegistrationTrackId(directRegistrationTarget.trackId)
      void openRegistrationTrack(
        directRegistrationTarget.taskId,
        directRegistrationTarget.trackId,
        { allowDirectLoad: true },
      )
      return
    }
    if (
      ["loading_detail", "detail", "refresh_failed"].includes(registrationApplicationHost.kind)
      && "taskId" in registrationApplicationHost
      && registrationApplicationHost.taskId === deepLinkedTaskId
    ) return
    if (!data || !workspaceDataBelongsToCurrentViewer) return
    const deepLinkedTask = (selectedTask?.id === deepLinkedTaskId ? selectedTask : null) || taskById.get(deepLinkedTaskId)
    if (!deepLinkedTask) {
      if (deepLinkTaskLoadRef.current === deepLinkedTaskId) return
      deepLinkTaskLoadRef.current = deepLinkedTaskId
      void (operationalReadOnly ? loadOperationalCommonTaskById : loadOpsTaskById)(deepLinkedTaskId).then((exactTask) => {
        if (!workspaceMountedRef.current || deepLinkTaskLoadRef.current !== deepLinkedTaskId) return
        if (!exactTask) {
          syncTaskDeepLink(null)
          return
        }
        if (exactTask.type === "word_retest" && new URLSearchParams(window.location.search).get("taskId") !== deepLinkedTaskId) return
        if (exactTask.type === "registration" && !deepLinkedTrackId && !deepLinkedAppointmentId) {
          void openRegistrationCase(exactTask.id, { allowDirectLoad: true })
          return
        }
        if (exactTask.type === "general") {
          if (new URLSearchParams(window.location.search).get("taskId") !== deepLinkedTaskId) return
          const ready = { kind: "ready", taskId: exactTask.id, requestId: ++selectedDetailLoadRef.current } as const
          generalTaskDetailReadRef.current = ready
          setGeneralTaskDetailRead(ready)
        }
        setSelectedTask(exactTask)
        if (exactTask.type === "word_retest") openWordRetestEditor(exactTask)
        else setDetailOpen(true)
      }).catch(() => {
        if (workspaceMountedRef.current && deepLinkTaskLoadRef.current === deepLinkedTaskId) syncTaskDeepLink(null)
      }).finally(() => {
        if (workspaceMountedRef.current && deepLinkTaskLoadRef.current === deepLinkedTaskId) deepLinkTaskLoadRef.current = ""
      })
      return
    }
    if (deepLinkedTask.type !== "registration" && (deepLinkedTrackId || deepLinkedAppointmentId)) {
      syncTaskDeepLink(deepLinkedTaskId, null)
    }
    if (deepLinkedTask.type === "word_retest") {
      if (selectedTask?.id === deepLinkedTaskId && detailOpen) return
      openWordRetestEditor(deepLinkedTask)
      return
    }
    if (deepLinkedTask.type === "registration" && deepLinkedAppointmentId) {
      if (registrationTrackSelectionRef.current === `appointment:${deepLinkedTaskId}:${deepLinkedAppointmentId}`) return
      if (
        selectedRegistrationAppointmentId === deepLinkedAppointmentId
        && selectedTask?.id === deepLinkedTaskId
        && registrationCaseDetail?.task.id === deepLinkedTaskId
        && registrationApplicationHost.kind === "detail"
      ) return
      void openRegistrationAppointment(deepLinkedTaskId, deepLinkedAppointmentId, deepLinkedTrackId || null)
      return
    }
    if (deepLinkedTask.type === "registration" && deepLinkedTrackId) {
      if (registrationTrackSelectionRef.current === `${deepLinkedTaskId}:${deepLinkedTrackId}`) return
      if (
        selectedRegistrationTrackId === deepLinkedTrackId
        && selectedTask?.id === deepLinkedTaskId
        && ["loading_detail", "detail", "refresh_failed"].includes(registrationApplicationHost.kind)
      ) return
      setSelectedRegistrationAppointmentId(null)
      setSelectedRegistrationTrackId(deepLinkedTrackId)
      void openRegistrationTrack(deepLinkedTaskId, deepLinkedTrackId)
      return
    }
    if (deepLinkedTask.type === "registration") {
      const canonicalTrack = deepLinkedTask.registrationTracks?.find((track) => !track.legacy) || null
      if (canonicalTrack) {
        if (
          selectedTask?.id === deepLinkedTaskId
          && ["loading_detail", "detail", "refresh_failed"].includes(registrationApplicationHost.kind)
        ) return
        void openRegistrationTrack(deepLinkedTaskId, canonicalTrack.id)
        return
      }
    }
    if (deepLinkedTask.type === "general" && selectedTask?.id === deepLinkedTaskId && detailOpen) return
    setSelectedRegistrationTrackId(null)
    setSelectedRegistrationAppointmentId(null)
    setRegistrationCaseDetail(null)
    setSelectedTask(null)
    registrationTrackSelectionRef.current = ""
    setSelectedTask(deepLinkedTask)
    setDetailOpen(true)
    if (deepLinkedTask.type === "general") void readGeneralTaskDetail(deepLinkedTask.id)
  }, [data, deleteTarget, isRegistrationWorkspace, operationalReadOnly, detailOpen, closeRegistrationApplicationHost, invalidateGeneralTaskDetailRead, openRegistrationAppointment, openRegistrationCase, openRegistrationObservation, openRegistrationTrack, openWordRetestEditor, readGeneralTaskDetail, registrationApplicationDirty, registrationApplicationHost, registrationCaseDetail?.task.id, registrationDeepLinkedAttempt?.observationId, registrationObservationRuntime.runtimeVersion, registrationViewerId, requestRegistrationApplicationClose, searchParams, selectedRegistrationAppointmentId, selectedRegistrationTrackId, selectedTask, syncTaskDeepLink, taskById, taskHistoryRevision, workspaceDataBelongsToCurrentViewer])

  function restoreRegistrationRowFocus(event: Event, source: "application" | "detail") {
    if (!isRegistrationWorkspace || !operationalReadOnly) return
    registrationRowFocus.restore({
      event, source,
      scope: { pathname: window.location.pathname, viewerId: latestWorkspaceViewerIdRef.current },
      taskId: source === "detail" ? selectedTask?.id : undefined,
      fallback: taskSearchInputRef.current,
    })
  }

  function handleDetailOpenChange(nextOpen: boolean) {
    setDetailOpen(nextOpen)
    if (!nextOpen) {
      if (selectedTask?.type === "general") {
        invalidateGeneralTaskDetailRead()
      }
      setSelectedRegistrationTrackId(null)
      setSelectedRegistrationAppointmentId(null)
      setRegistrationDeepLinkedAttempt(null)
      setRegistrationCaseDetail(null)
      setRegistrationDetailLoadError("")
      registrationTrackSelectionRef.current = ""
      registrationObservationDeepLinkTargetRef.current = null
      syncTaskDeepLink(null)
    }
  }

  function closeForm() {
    if (registrationApplicationHost.kind === "create") {
      requestRegistrationApplicationClose()
      return
    }
    if (saving) return
    if (isFormDirty) {
      formCloseReturnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      setConfirmingFormClose(true)
      return
    }
    setMessage("")
    setFormCompletionBlockers([])
    setFormOpen(false)
    setFormCompletionIntent(null)
    registrationCreateAttemptRef.current = null
  }

  function discardFormAndClose() {
    if (pendingRouteNavigationRef.current) {
      confirmRouteAfterCloseRef.current = true
      setConfirmingFormClose(false)
      return
    }
    workspaceNavigationGuard.cancelNavigation()
    const closeDecision = getRegistrationDirtyCloseDecision(
      "discard",
      registrationCloseDeepLinkRestoreRef.current,
    )
    registrationCloseDeepLinkRestoreRef.current = closeDecision.restoreDeepLink
    registrationCloseHistoryRestoreRef.current = "replace"
    formCloseReturnFocusRef.current = null
    setConfirmingFormClose(false)
    setMessage("")
    setFormCompletionBlockers([])
    if (closeDecision.close && registrationApplicationHost.kind !== "closed") {
      closeRegistrationApplicationHost()
    } else {
      setFormOpen(false)
      setFormCompletionIntent(null)
      registrationCreateAttemptRef.current = null
    }
    if (pendingNavigationRestoreRef.current) restoreListNavigation()
  }

  function cancelFormCloseConfirmation() {
    pendingRouteNavigationRef.current = false
    pendingLocalNavigationRef.current = false
    confirmRouteAfterCloseRef.current = false
    workspaceNavigationGuard.cancelNavigation()
    pendingNavigationRestoreRef.current = false
    const restoreDeepLink = registrationCloseDeepLinkRestoreRef.current
    const closeDecision = getRegistrationDirtyCloseDecision("cancel", restoreDeepLink, {
      canRestoreForward: registrationCloseHistoryRestoreRef.current === "forward",
    })
    const historyRestore = closeDecision.historyRestore
    registrationCloseDeepLinkRestoreRef.current = null
    registrationCloseHistoryRestoreRef.current = "replace"
    setConfirmingFormClose(false)
    if (historyRestore === "forward") {
      window.history.forward()
    } else if (historyRestore === "replace" && closeDecision.restoreDeepLink && restoreDeepLink) {
      syncTaskDeepLink(restoreDeepLink.taskId, restoreDeepLink.focusTrackId, restoreDeepLink.appointmentId)
    }
    window.requestAnimationFrame(() => formCloseReturnFocusRef.current?.focus())
  }

  function handleFormOpenChange(nextOpen: boolean) {
    if (nextOpen) {
      setFormOpen(true)
      return
    }
    closeForm()
  }

  const updateForm = <Key extends keyof OpsTaskInput>(key: Key, value: OpsTaskInput[Key]) => {
    setMessage("")
    setFormCompletionBlockers([])
    setConfirmingFormClose(false)
    setForm((current) => ({ ...current, [key]: value }))
  }

  const updateFormPatch = (patch: Partial<OpsTaskInput>) => {
    setMessage("")
    setFormCompletionBlockers([])
    setConfirmingFormClose(false)
    setForm((current) => ({
      ...current,
      ...patch,
      ...(patch.registration
        ? { registration: { ...(current.registration || {}), ...patch.registration } }
        : {}),
    }))
  }

  function resetFormFeedback() {
    setMessage("")
    setFormCompletionBlockers([])
    setConfirmingFormClose(false)
  }

  function handleAssigneeChange(value: string) {
    resetFormFeedback()
    const nextTeam = profileTeamById.get(value) || ""
    setForm((current) => ({
      ...current,
      assigneeId: value,
      assigneeTeam: nextTeam || current.assigneeTeam || "",
    }))
  }

  function handleAssigneeTeamChange(value: string) {
    resetFormFeedback()
    const nextTeam = normalizeTaskTeamValue(value)
    setForm((current) => ({
      ...current,
      assigneeTeam: nextTeam,
      assigneeId: shouldClearProfileForTeam(current.assigneeId, nextTeam, profileTeamById) ? "" : current.assigneeId,
    }))
  }

  const updateRegistration = (key: keyof NonNullable<OpsTaskInput["registration"]>, value: string | boolean) => {
    setMessage("")
    setFormCompletionBlockers([])
    setConfirmingFormClose(false)
    setForm((current) => ({
      ...current,
      registration: { ...(current.registration || {}), [key]: value },
    }))
  }

  const updateWithdrawal = (key: keyof NonNullable<OpsTaskInput["withdrawal"]>, value: string | boolean) => {
    setMessage("")
    setFormCompletionBlockers([])
    setConfirmingFormClose(false)
    setForm((current) => ({
      ...current,
      withdrawal: { ...(current.withdrawal || {}), [key]: value },
    }))
  }

  const updateTransfer = (key: keyof NonNullable<OpsTaskInput["transfer"]>, value: string | boolean) => {
    setMessage("")
    setFormCompletionBlockers([])
    setConfirmingFormClose(false)
    setForm((current) => ({
      ...current,
      transfer: { ...(current.transfer || {}), [key]: value },
    }))
  }

  const updateWordRetest = (key: keyof NonNullable<OpsTaskInput["wordRetest"]>, value: string) => {
    setMessage("")
    setFormCompletionBlockers([])
    setConfirmingFormClose(false)
    setForm((current) => ({
      ...current,
      wordRetest: { ...(current.wordRetest || {}), [key]: value },
    }))
  }

  const invalidatePendingWorkspaceReloads = useCallback(() => {
    if (latestWorkspaceViewerIdRef.current !== currentUserId) return false
    workspaceLoadGenerationRef.current += 1
    setLoading(false)
    if (isRegistrationWorkspace) {
      registrationOptionsLoadGenerationRef.current += 1
      registrationOptionsLoadedRef.current = false
      setRegistrationOptionsLoading(false)
    }
    return true
  }, [currentUserId, isRegistrationWorkspace])

  const applyTaskPatch = (taskId: string, patch: Partial<OpsTask>) => {
    if (!invalidatePendingWorkspaceReloads()) return false
    setData((current) => current ? {
      ...current,
      tasks: current.tasks.map((task) => task.id === taskId ? { ...task, ...patch } : task),
    } : current)
    setSelectedTask((current) => current?.id === taskId ? { ...current, ...patch } : current)
    return true
  }

  const prependTask = (task: OpsTask) => {
    if (!invalidatePendingWorkspaceReloads()) return false
    setData((current) => {
      const workspaceData = current || emptyOpsTaskWorkspaceData

      return {
        ...workspaceData,
        tasks: [task, ...workspaceData.tasks],
      }
    })
    return true
  }

  const replaceTaskInState = (nextTask: OpsTask) => {
    if (!invalidatePendingWorkspaceReloads()) return false
    setData((current) => {
      const workspaceData = current || emptyOpsTaskWorkspaceData
      const replaced = workspaceData.tasks.some((task) => task.id === nextTask.id)

      return {
        ...workspaceData,
        tasks: (replaced
          ? workspaceData.tasks.map((task) => task.id === nextTask.id ? nextTask : task)
          : [nextTask, ...workspaceData.tasks]),
      }
    })
    setSelectedTask((current) => current?.id === nextTask.id ? nextTask : current)
    return true
  }

  const updateTaskInState = (taskId: string, updater: (task: OpsTask) => OpsTask) => {
    if (!invalidatePendingWorkspaceReloads()) return false
    setData((current) => current ? {
      ...current,
      tasks: current.tasks.map((task) => task.id === taskId ? updater(task) : task),
    } : current)
    setSelectedTask((current) => current?.id === taskId ? updater(current) : current)
    return true
  }

  const appendTaskComment = (taskId: string, comment: OpsTaskComment) => {
    updateTaskInState(taskId, (task) => ({
      ...task,
      comments: [...task.comments, comment],
      updatedAt: comment.createdAt || task.updatedAt,
    }))
  }

  const appendTaskAttachment = (taskId: string, attachment: OpsTaskAttachment) => {
    updateTaskInState(taskId, (task) => ({
      ...task,
      attachments: [...task.attachments, attachment],
      updatedAt: attachment.uploadedAt || task.updatedAt,
    }))
  }

  const removeTaskFromState = (taskId: string) => {
    if (!invalidatePendingWorkspaceReloads()) return false
    setData((current) => current ? {
      ...current,
      tasks: current.tasks.filter((task) => task.id !== taskId),
    } : current)
    setSelectedTask((current) => current?.id === taskId ? null : current)
    return true
  }

  const buildLocalTaskFromInput = (taskId: string, input: OpsTaskInput, existing?: OpsTask): OpsTask => {
    const timestamp = new Date().toISOString()
    const requestedBy = input.requestedBy || existing?.requestedBy || currentUserId
    const assigneeId = input.assigneeId || ""
    const secondaryAssigneeId = input.secondaryAssigneeId || ""
    const status = input.status || existing?.status || "requested"

    return {
      id: taskId,
      title: input.title,
      type: input.type,
      status,
      priority: input.priority || existing?.priority || "normal",
      requestedBy,
      requestedByLabel: profileLabelById.get(requestedBy) || existing?.requestedByLabel || (requestedBy === currentUserId ? currentUserLabel : ""),
      requestedTeam: input.requestedTeam || existing?.requestedTeam || "",
      assigneeId,
      assigneeLabel: profileLabelById.get(assigneeId) || "",
      assigneeTeam: input.assigneeTeam || existing?.assigneeTeam || "",
      secondaryAssigneeId,
      secondaryAssigneeLabel: profileLabelById.get(secondaryAssigneeId) || "",
      studentId: input.studentId || "",
      studentName: input.studentName || "",
      classId: input.classId || "",
      className: input.className || "",
      textbookId: input.textbookId || "",
      textbookTitle: input.textbookTitle || "",
      campus: input.campus || "",
      subject: input.subject || "",
      startAt: input.startAt || "",
      dueAt: input.dueAt || "",
      completedBy: status === "done" ? existing?.completedBy || "" : "",
      completedByLabel: status === "done" ? existing?.completedByLabel || "" : "",
      completedAt: pickInputCompletedAt(input, existing),
      memo: input.memo || "",
      createdAt: existing?.createdAt || timestamp,
      updatedAt: timestamp,
      registration: input.type === "registration" ? input.registration : undefined,
      withdrawal: input.type === "withdrawal" ? input.withdrawal : undefined,
      transfer: input.type === "transfer" ? input.transfer : undefined,
      wordRetest: input.type === "word_retest" ? input.wordRetest : undefined,
      comments: existing?.comments || [],
      attachments: existing?.attachments || [],
      events: existing?.events || [],
    }
  }

  const submitQuickAdd = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    await runWithMutationLock("quick-add", async () => {
    const parsed = parseTodoistQuickAdd(quickAddText, profiles, {
      currentUserId,
      currentUserLabel,
      dueTodayValue,
      dueTomorrowValue,
    })
    if (!parsed.title.trim()) {
      setMessage("할 일 내용을 입력하세요.")
      setNotice("")
      setStatusUndo(null)
      return
    }
    const quickDueAt = parsed.dueAt || ""
    const quickPriority = parsed.priority || "normal"
    const quickAssigneeId = parsed.assigneeId || ""
    const quickAssigneeTeam = profileTeamById.get(quickAssigneeId) || ""
    const quickMemo = parsed.memo || ""

    setSaving(true)
    setMessage("")
    setFormCompletionBlockers([])
    setNotice("")
    setStatusUndo(null)
    try {
      const receipt = await createOpsTask({
        ...EMPTY_FORM,
        type: "general",
        title: parsed.title,
        requestedBy: currentUserId,
        requestedTeam: currentUserTaskTeam,
        assigneeId: quickAssigneeId,
        assigneeTeam: quickAssigneeTeam,
        dueAt: quickDueAt,
        priority: quickPriority,
        memo: quickMemo,
      })
      const taskId = receipt.taskId
      const createdAt = new Date().toISOString()
      prependTask({
        id: taskId,
        title: parsed.title,
        type: "general",
        status: "requested",
        priority: quickPriority,
        requestedBy: currentUserId,
        requestedByLabel: currentUserLabel,
        requestedTeam: currentUserTaskTeam,
        assigneeId: quickAssigneeId,
        assigneeLabel: profileLabelById.get(quickAssigneeId) || "",
        assigneeTeam: quickAssigneeTeam,
        secondaryAssigneeId: "",
        secondaryAssigneeLabel: "",
        studentId: "",
        studentName: "",
        classId: "",
        className: "",
        textbookId: "",
        textbookTitle: "",
        campus: "",
        subject: "",
        startAt: "",
        dueAt: quickDueAt,
        completedBy: "",
        completedByLabel: "",
        completedAt: "",
        memo: quickMemo,
        createdAt,
        updatedAt: createdAt,
        comments: [],
        attachments: [],
        events: [],
      })
      const createdTask = buildLocalTaskFromInput(taskId, {
        ...EMPTY_FORM,
        type: "general",
        title: parsed.title,
        requestedBy: currentUserId,
        requestedTeam: currentUserTaskTeam,
        assigneeId: quickAssigneeId,
        assigneeTeam: quickAssigneeTeam,
        dueAt: quickDueAt,
        priority: quickPriority,
        memo: quickMemo,
      })
      const nextTodoView: TodoViewKey = isOpsTaskInUserInbox(createdTask, currentUserContext) ? "inbox" : "sent"
      if (todoView !== nextTodoView) {
        syncTodoView(nextTodoView)
      } else {
        await refreshFirstTaskPageAfterMutation()
      }
      await dispatchLegacyOpsTaskSources(receipt.sourceEventIds, notificationSessionToken)
      setQuery("")
      setQuickAddText("")
      const nextTodoLabel = TODO_VIEW_TABS.find((tab) => tab.key === nextTodoView)?.label || "목록"
      setNotice(`${nextTodoLabel}에 추가했습니다.`)
    } catch (error) {
      setMessage(getOpsTaskActionErrorMessage(error, "저장하지 못했습니다."))
    } finally {
      setSaving(false)
    }
    })
  }

  const submitForm = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isTeacherReadOnlyTask(resolvedViewerRole, editingTask?.type || form.type)) return
    if (formDateTimePartial) {
      setMessage("날짜와 시간을 모두 선택해 주세요.")
      event.currentTarget.querySelector<HTMLButtonElement>('[data-slot="date-time-picker"] button[aria-invalid="true"]')?.focus()
      return
    }
    await runWithMutationLock("form", async () => {
    const submissionViewerId = currentUserId
    const submissionViewerGeneration = workspaceViewerGenerationRef.current
    const registrationSubmissionStillOwnsWorkspace = () => isRegistrationSubmissionOwnershipCurrent({
      mounted: workspaceMountedRef.current,
      submissionViewerId,
      submissionViewerGeneration,
      currentViewerId: latestWorkspaceViewerIdRef.current,
      currentViewerGeneration: workspaceViewerGenerationRef.current,
    })
    if (form.type === "registration" && !editingTask && registrationFixtureRequested) {
      setMessage("샘플 화면에서는 새 등록 정보를 저장할 수 없습니다.")
      setNotice("")
      return
    }
    const submissionForm = form
    if (submissionForm.type === "word_retest" && expectedRetestDraft.isPartial) {
      setFormDetailStep("word_retest_basic")
      setMessage("날짜와 시간을 모두 선택해 주세요.")
      setNotice("")
      window.requestAnimationFrame(() => expectedRetestDateTriggerRef.current?.focus({ preventScroll: true }))
      return
    }
    if (
      submissionForm.type === "word_retest"
      && editingTask
      && wordRetestEditMode === "expected_only"
    ) {
      setSaving(true)
      setMessage("")
      setNotice("")
      setStatusUndo(null)
      try {
        const receipt = await updateWordRetestExpectedAt({
          taskId: editingTask.id,
          expectedRetestAt: getWordRetestExpectedAtInputValue(submissionForm.wordRetest?.expectedRetestAt),
          expectedUpdatedAt: editingTask.updatedAt,
        })
        const updatedTask: OpsTask = {
          ...editingTask,
          updatedAt: receipt.updatedAt,
          wordRetest: {
            ...(editingTask.wordRetest || {}),
            expectedRetestAt: receipt.expectedRetestAt,
          },
        }
        replaceTaskInState(updatedTask)
        setSelectedTask((current) => current?.id === updatedTask.id ? updatedTask : current)
        await refreshFirstTaskPageAfterMutation()
        setFormOpen(false)
        setWordRetestPendingFocus("")
        setExpectedRetestDraft(EMPTY_DATE_TIME_PICKER_DRAFT)
        setNotice("응시예정일시를 저장했습니다.")
      } catch (error) {
        setMessage(getOpsTaskActionErrorMessage(error, "응시예정일시를 저장하지 못했습니다. 최신 내용을 다시 확인하세요."))
      } finally {
        setSaving(false)
      }
      return
    }
    const transferRequiredBlockers = getTransferRequiredInputBlockers(submissionForm)
    if (transferRequiredBlockers.length > 0) {
      setMessage(`전반 신청 전에 필수 항목을 모두 입력하세요: ${transferRequiredBlockers.map((blocker) => BLOCKER_ACTION_LABELS[blocker] || blocker).join(", ")}`)
      setFormCompletionBlockers(transferRequiredBlockers)
      const transferRequiredStep = getCompletionBlockerFormStep("transfer", transferRequiredBlockers)
      if (transferRequiredStep) setFormDetailStep(transferRequiredStep)
      return
    }
    const nextTitle = submissionForm.title.trim()
      || (submissionForm.type === "registration" ? "등록 신청" : buildFallbackTaskTitle(submissionForm))
    if (!nextTitle) {
      setMessage(submissionForm.type === "general" ? "할 일을 입력하세요." : "학생명이나 수업명 중 하나를 입력하세요.")
      setNotice("")
      setStatusUndo(null)
      return
    }

    setSaving(true)
    setMessage("")
    setNotice("")
    setStatusUndo(null)
    let savedWithRefreshWarning = false
    let withdrawalCompletionDispatch: Promise<PromiseSettledResult<string[]>[]> | undefined
    const legacyOpsTaskSourceEventIds: string[] = []
    const loadSavedTaskOrFallback = async (taskId: string, input: OpsTaskInput, existing?: OpsTask) => {
      try {
        return (await loadOpsTaskById(taskId)) || buildLocalTaskFromInput(taskId, input, existing)
      } catch {
        savedWithRefreshWarning = true
        return buildLocalTaskFromInput(taskId, input, existing)
      }
    }
    try {
      const wasEditing = Boolean(editingTask)
      const formWithRequesterDefaults: OpsTaskInput = submissionForm.type === "general"
        ? {
          ...submissionForm,
          title: nextTitle,
          requestedBy: submissionForm.requestedBy || editingTask?.requestedBy || currentUserId,
          requestedTeam: submissionForm.requestedTeam || editingTask?.requestedTeam || currentUserTaskTeam,
        }
        : { ...submissionForm, title: nextTitle }
      const inputWithCompletionIntent = applyFormCompletionIntent(formWithRequesterDefaults, formCompletionIntent)
      const prefilledRegistrationPipelineStatus = getRegistrationPrefillPipelineStatus(inputWithCompletionIntent)
      const inputWithRegistrationPrefillStatus = inputWithCompletionIntent.type === "registration"
        ? {
          ...inputWithCompletionIntent,
          registration: {
            ...(inputWithCompletionIntent.registration || {}),
            pipelineStatus: prefilledRegistrationPipelineStatus,
          },
        }
        : inputWithCompletionIntent
      const hasMultipleWordRetestStudents = !editingTask
        && inputWithRegistrationPrefillStatus.type === "word_retest"
        && new Set(wordRetestStudentIds.map((studentId) => studentId.trim()).filter(Boolean)).size > 1
      const inputWithExpectedRetestSafety = hasMultipleWordRetestStudents
        ? {
            ...inputWithRegistrationPrefillStatus,
            wordRetest: {
              ...(inputWithRegistrationPrefillStatus.wordRetest || {}),
              expectedRetestAt: "",
            },
          }
        : inputWithRegistrationPrefillStatus
      const payload = normalizeFormForSubmit(inputWithExpectedRetestSafety)
      const isWordRetestRetry = formCompletionIntent?.kind === "word_retest_retry"
        && Boolean(editingTask)
        && payload.type === "word_retest"
      const intentBlockers = formCompletionIntent?.kind === "word_retest_retry" && payload.type === "word_retest" && !String(payload.wordRetest?.testAt || "").trim()
        ? ["본시험일"]
        : []
      const wordRetestRequiredBlockers = getWordRetestRequiredInputBlockers(
        payload,
        data?.textbooks || EMPTY_TEXTBOOK_OPTIONS,
        optionIndexes,
      )
      const operationCompletionBlockers = isWordRetestRetry
        ? []
        : getOperationCompletionBlockers(
          payload,
          data?.students || EMPTY_STUDENT_OPTIONS,
          data?.classes || EMPTY_CLASS_OPTIONS,
          data?.textbooks || EMPTY_TEXTBOOK_OPTIONS,
          data?.teachers || EMPTY_TEACHER_OPTIONS,
          optionIndexes,
        )
      const completionBlockers = prioritizeCompletionBlockers([...intentBlockers, ...wordRetestRequiredBlockers, ...operationCompletionBlockers])
      if (completionBlockers.length > 0) {
        setFormDetailStep(getCompletionBlockerFormStep(payload.type, completionBlockers) || getDefaultFormDetailStep(payload.type))
        setMessage(getCompletionBlockerActionLabel(completionBlockers))
        setFormCompletionBlockers(completionBlockers)
        setSaving(false)
        return
      }
      if (isWordRetestRetry && editingTask && payload.type === "word_retest") {
        const retryReason = formCompletionIntent.retryReason || "failed"
        const originalWordRetestStatus = retryReason === "absent"
          ? editingTask.wordRetest?.retestStatus || "absent"
          : editingTask.wordRetest?.retestStatus || "done"
        const retryPayload = normalizeFormForSubmit({
          ...payload,
          status: "requested",
          completedAt: "",
          assigneeId: "",
          assigneeTeam: "조교팀",
          startAt: "",
          dueAt: "",
          wordRetest: {
            ...withoutWordRetestLineage(payload.wordRetest || {}),
            retestStatus: "not_started",
            expectedRetestAt: "",
            firstScore: "",
            secondScore: "",
            thirdScore: "",
            scoreOutOf100: "",
          },
        })

        const retryReceipt = await retryWordRetest(editingTask.id, retryPayload)
        const taskId = retryReceipt.taskId
        const sourceFallbackInput: OpsTaskInput = {
          ...formFromTask(editingTask),
          status: "done",
          completedAt: editingTask.completedAt || new Date().toISOString(),
          wordRetest: {
            ...(editingTask.wordRetest || {}),
            testAt: editingTask.wordRetest?.testAt || "",
            retestStatus: originalWordRetestStatus,
            retryTaskId: taskId,
          },
        }
        const childFallbackInput: OpsTaskInput = {
          ...retryPayload,
          wordRetest: {
            ...(retryPayload.wordRetest || {}),
            testAt: retryPayload.wordRetest?.testAt || editingTask.wordRetest?.testAt || "",
            retestStatus: "not_started",
            retryOfTaskId: editingTask.id,
          },
        }
        const [syncedOriginal, syncedRetry] = await Promise.all([
          loadSavedTaskOrFallback(editingTask.id, sourceFallbackInput, editingTask),
          loadSavedTaskOrFallback(taskId, childFallbackInput),
        ])
        replaceTaskInState(syncedOriginal)
        prependTask(syncedRetry)
        await refreshFirstTaskPageAfterMutation()
        setFormOpen(false)
        setFormCompletionBlockers([])
        setFormCompletionIntent(null)
        setConfirmingFormClose(false)
        setWordRetestStudentIds([])
        setQuery("")
        await dispatchLegacyOpsTaskSources(retryReceipt.sourceEventIds, notificationSessionToken)
        setNotice(savedWithRefreshWarning
          ? retryReason === "absent"
            ? "미응시 재재시험 저장은 완료했습니다. 최신 상세는 새로고침해 확인하세요."
            : "불합격 재재시험 저장은 완료했습니다. 최신 상세는 새로고침해 확인하세요."
          : retryReason === "absent"
            ? "재재시험을 추가하고 미응시를 확인했습니다."
            : "재재시험을 추가하고 불합격을 확인했습니다.")
        return
      }
      const createWordRetestStudentIds = wasEditing || payload.type !== "word_retest"
        ? []
        : Array.from(new Set(wordRetestStudentIds.map((studentId) => studentId.trim()).filter(Boolean)))
      const createPayloads = createWordRetestStudentIds.length > 0
        ? createWordRetestStudentIds.map((studentId) => getWordRetestStudentPayload(
          payload,
          studentId,
          data?.students || EMPTY_STUDENT_OPTIONS,
          optionIndexes,
          !form.title.trim(),
        ))
        : [payload]
      const savedTasks: OpsTask[] = []
      let publicClassesCacheRefreshPending = false
      if (editingTask) {
        const positivelyIdentifiedLegacyRegistrationEdit = payload.type === "registration"
          && Boolean(editingTask.registrationTracks?.length)
          && editingTask.registrationTracks!.every((track) => track.legacy)
        const canonicalRegistrationEdit = payload.type === "registration"
          && !positivelyIdentifiedLegacyRegistrationEdit
        if (payload.type === "registration" && canonicalRegistrationEdit) {
          const registration = payload.registration || {}
          const detail = await loadOpsRegistrationCaseDetail(editingTask.id, currentUserId, { force: true })
          await updateRegistrationCaseCommon({
            taskId: editingTask.id,
            studentName: payload.studentName || "",
            schoolGrade: registration.schoolGrade || "",
            schoolName: registration.schoolName || "",
            parentPhone: registration.parentPhone || "",
            studentPhone: registration.studentPhone || "",
            campus: normalizeRegistrationCampus(payload.campus),
            inquiryAt: registration.inquiryAt || "",
            requestNote: registration.requestNote || "",
            priority: payload.priority || "normal",
            expectedCommonRevision: detail.commonRevision,
            requestKey: createRegistrationMutationRequestKey("registration-common-update"),
          })
          try {
            const updatedDetail = await loadOpsRegistrationCaseDetail(editingTask.id, currentUserId, { force: true })
            savedTasks.push({ ...updatedDetail.task, registrationTracks: updatedDetail.tracks })
          } catch {
            savedWithRefreshWarning = true
            savedTasks.push({
              ...buildLocalTaskFromInput(editingTask.id, payload, editingTask),
              registrationTracks: editingTask.registrationTracks,
            })
          }
        } else {
          const receipt = await updateOpsTask(editingTask.id, payload)
          publicClassesCacheRefreshPending ||= receipt.publicClassesCacheRefresh?.status === "pending"
          legacyOpsTaskSourceEventIds.push(...receipt.sourceEventIds)
          if (payload.type === "withdrawal" && payload.status === "done") {
            // The committed receipt is sufficient for dispatch; full UI reads do not need to precede it.
            withdrawalCompletionDispatch = Promise.allSettled([
              dispatchLegacyOpsTaskSources(receipt.sourceEventIds, registrationNotificationSessionToken),
            ])
          }
          savedTasks.push(await loadSavedTaskOrFallback(editingTask.id, payload, editingTask))
        }
      } else {
        for (const createPayload of createPayloads) {
          if (createPayload.type === "registration") {
            const registration = createPayload.registration || {}
            const subjects = parseRegistrationSubjects(createPayload.subject) as RegistrationSubject[]
            const normalizedFactOnlyWorkflow = normalizeRegistrationInitialWorkflow(
              createRegistrationInitialWorkflowDraft(subjects),
              subjects,
            )
            registrationCreateAttemptRef.current = createRegistrationCreateAttempt(
              registrationCreateAttemptRef.current,
              {
                studentName: createPayload.studentName || "",
                schoolGrade: registration.schoolGrade || "",
                schoolName: registration.schoolName || "",
                parentPhone: registration.parentPhone || "",
                studentPhone: registration.studentPhone || "",
                campus: normalizeRegistrationCampus(createPayload.campus),
                inquiryAt: registration.inquiryAt || "",
                subjects,
                requestNote: registration.requestNote || "",
                priority: createPayload.priority || "normal",
              },
              normalizedFactOnlyWorkflow,
              {
                persistenceMode: "canonical_inquiry",
                createRequestKey: () => createRegistrationMutationRequestKey("registration-create"),
                createInquiryAt: () => "",
              },
            )
            const createAttempt = registrationCreateAttemptRef.current
            const response = await createRegistrationCase({
              ...createAttempt.common,
              inquiryAt: createAttempt.inquiryAt,
              requestKey: createAttempt.requestKey,
            })
            if (registrationCreateAttemptRef.current === createAttempt) {
              registrationCreateAttemptRef.current = null
            }
            const committed: RegistrationCommittedReceipt = {
              taskId: response.taskId,
              tracks: response.tracks,
            }
            if (!registrationSubmissionStillOwnsWorkspace()) return
            setFormCompletionBlockers([])
            setFormCompletionIntent(null)
            setConfirmingFormClose(false)
            setQuery("")
            setNotice("등록을 추가했습니다.")
            await rehydrateCommittedRegistrationCase(committed)
            if (!registrationSubmissionStillOwnsWorkspace()) return
            return
          }
          const receipt = createPayload.type === "transfer" || createPayload.type === "withdrawal"
            ? await createOpsTransitionTask(createPayload)
            : await createOpsTask(createPayload)
          const taskId = receipt.taskId
          publicClassesCacheRefreshPending ||= receipt.publicClassesCacheRefresh?.status === "pending"
          legacyOpsTaskSourceEventIds.push(...receipt.sourceEventIds)
          savedTasks.push(await loadSavedTaskOrFallback(taskId, createPayload))
        }
      }
      registrationCreateAttemptRef.current = null
      setFormOpen(false)
      setFormCompletionBlockers([])
      setFormCompletionIntent(null)
      setConfirmingFormClose(false)
      setWordRetestStudentIds([])
      if (wasEditing) {
        if (savedTasks[0]) replaceTaskInState(savedTasks[0])
      } else {
        savedTasks.forEach((task) => prependTask(task))
        setQuery("")
      }
      await refreshFirstTaskPageAfterMutation()
      if (withdrawalCompletionDispatch) {
        const [result] = await withdrawalCompletionDispatch
        if (result.status === "rejected") throw result.reason
      } else if (payload.type !== "registration") {
        await dispatchLegacyOpsTaskSources(legacyOpsTaskSourceEventIds, registrationNotificationSessionToken)
      }
      const itemLabel = payload.type === "general" ? "할 일" : getTaskTypeLabel(payload.type)
      const savedNotice = wasEditing
        ? `${itemLabel}을 수정했습니다.`
        : savedTasks.length > 1
          ? `${itemLabel} ${savedTasks.length}건을 추가했습니다.`
          : `${itemLabel}을 추가했습니다.`
      setNotice(publicClassesCacheRefreshPending
          ? `${savedNotice} 공개 수업 캐시 갱신 대기 중`
        : savedWithRefreshWarning
          ? `${savedNotice} 최신 상세는 새로고침해 확인하세요.`
          : savedNotice)
    } catch (error) {
      if (!registrationSubmissionStillOwnsWorkspace()) return
      setMessage(
        submissionForm.type === "registration" && !editingTask
          ? getRegistrationPersistenceErrorMessage(error, getOpsTaskActionErrorMessage(error, "저장하지 못했습니다."))
          : getOpsTaskActionErrorMessage(error, "저장하지 못했습니다."),
      )
    } finally {
      // A failed refresh must neither abandon dispatch nor release the submit lock early.
      await withdrawalCompletionDispatch
      if (registrationSubmissionStillOwnsWorkspace()) setSaving(false)
    }
    })
  }

  function focusRegistrationFormSection(blocker: string) {
    const nextStep = getCompletionBlockerFormStep(form.type, [blocker]) || activeFormDetailStep
    setFormDetailStep(nextStep)
    if (form.type !== "registration") return

    const sectionKey = getRegistrationBlockerSection(blocker) as RegistrationFormSectionKey
    const focusKey = getRegistrationBlockerFocusKey(blocker)
    window.requestAnimationFrame(() => {
      const section = document.getElementById(`registration-application-${sectionKey}`)
      if (!section) return
      const reduceMotion =
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches
      section.scrollIntoView({ block: "start", behavior: reduceMotion ? "auto" : "smooth" })
      const focusTarget = focusKey
        ? section.querySelector<HTMLElement>(`[data-registration-focus="${focusKey}"]`)
        : null
      const firstEnabledControl = (focusTarget || section).querySelector<HTMLElement>(
        'input:not(:disabled), select:not(:disabled), textarea:not(:disabled), button:not(:disabled)',
      )
      firstEnabledControl?.focus({ preventScroll: true })
    })
  }

  const changeStatus = async (task: OpsTask, status: OpsTaskStatus) => {
    if (isTeacherReadOnlyTask(resolvedViewerRole, task.type)) return
    if (task.type === "registration") return
    await runWithMutationLock(`status:${task.id}`, async () => {
    setSaving(true)
    setMessage("")
    setNotice("")
    setStatusUndo(null)
    let withdrawalCompletionDispatch: Promise<PromiseSettledResult<string[]>[]> | undefined
    try {
      const receipt = await updateOpsTaskStatus(task, status)
      if (task.type === "withdrawal" && status === "done") {
        withdrawalCompletionDispatch = Promise.allSettled([
          dispatchLegacyOpsTaskSources(receipt.sourceEventIds, registrationNotificationSessionToken),
        ])
      }
      const shouldRefreshSyncedTask = status === "done" || task.type === "word_retest"
      const syncedTask = shouldRefreshSyncedTask ? await loadOpsTaskById(task.id) : null
      const changedAt = new Date().toISOString()
      if (syncedTask) {
        replaceTaskInState(syncedTask)
      } else {
        applyTaskPatch(task.id, {
          status,
          completedAt: status === "done" ? changedAt : "",
        })
      }
      await refreshFirstTaskPageAfterMutation()
      if (withdrawalCompletionDispatch) {
        const [result] = await withdrawalCompletionDispatch
        if (result.status === "rejected") throw result.reason
      } else {
        await dispatchLegacyOpsTaskSources(receipt.sourceEventIds, registrationNotificationSessionToken)
      }
      const canUndoStatusChange = task.type === "general" || status !== "done"
      if (canUndoStatusChange) {
        setStatusUndo({
          taskId: task.id,
          title: task.title,
          previousStatus: task.status,
          nextStatus: status,
        })
      }
      setNotice(receipt.publicClassesCacheRefresh?.status === "pending"
        ? "진행상태를 변경했습니다. 공개 수업 캐시 갱신 대기 중"
        : "진행상태를 변경했습니다.")
    } catch (error) {
      setMessage(getOpsTaskActionErrorMessage(error, "진행상태를 바꾸지 못했습니다."))
    } finally {
      await withdrawalCompletionDispatch
      setSaving(false)
    }
    })
  }


  const updateWithdrawalChecklist = async (task: OpsTask, field: WithdrawalChecklistField, checked: boolean) => {
    const isCompletedSettlementCheck = task.status === "done" && field !== "makeeduWithdrawalDone"
    if (!canManageWithdrawalWorkflow || (!canEditTaskDetails(task) && !isCompletedSettlementCheck)) return

    await runWithMutationLock(`withdrawal-check:${task.id}:${field}`, async () => {
    setSaving(true)
    setMessage("")
    setNotice("")
    setStatusUndo(null)
    try {
      if (isCompletedSettlementCheck) {
        await updateWithdrawalSettlementCheck(task.id, field, checked, Boolean(task.withdrawal?.[field]))
        const syncedTask = await loadOpsTaskById(task.id)
        replaceTaskInState(syncedTask || { ...task, withdrawal: { ...task.withdrawal, [field]: checked } })
        await refreshFirstTaskPageAfterMutation()
        setNotice("비용 처리 확인을 저장했습니다.")
        return
      }
      const payload = normalizeFormForSubmit({
        ...formFromTask(task),
        withdrawal: {
          ...(task.withdrawal || {}),
          [field]: checked,
        },
      })
      const receipt = await updateOpsTask(task.id, payload)
      const syncedTask = await loadOpsTaskById(task.id)
      replaceTaskInState(syncedTask || buildLocalTaskFromInput(task.id, payload, task))
      await refreshFirstTaskPageAfterMutation()
      await dispatchLegacyOpsTaskSources(receipt.sourceEventIds, notificationSessionToken)
      setNotice("처리 확인을 저장했습니다.")
    } catch (error) {
      setMessage(getOpsTaskActionErrorMessage(error, "처리 확인을 저장하지 못했습니다."))
    } finally {
      setSaving(false)
    }
    })
  }

  const updateTransferChecklist = async (task: OpsTask, field: TransferChecklistField, checked: boolean) => {
    if (!canManageTransferWorkflow || !canEditTaskDetails(task)) return

    await runWithMutationLock(`transfer-check:${task.id}:${field}`, async () => {
    setSaving(true)
    setMessage("")
    setNotice("")
    setStatusUndo(null)
    try {
      const payload = normalizeFormForSubmit({
        ...formFromTask(task),
        transfer: {
          ...(task.transfer || {}),
          [field]: checked,
        },
      })
      const receipt = await updateOpsTask(task.id, payload)
      const syncedTask = await loadOpsTaskById(task.id)
      replaceTaskInState(syncedTask || buildLocalTaskFromInput(task.id, payload, task))
      await refreshFirstTaskPageAfterMutation()
      await dispatchLegacyOpsTaskSources(receipt.sourceEventIds, notificationSessionToken)
      setNotice("처리 확인을 저장했습니다.")
    } catch (error) {
      setMessage(getOpsTaskActionErrorMessage(error, "처리 확인을 저장하지 못했습니다."))
    } finally {
      setSaving(false)
    }
    })
  }

  const updateWordRetestFlow = async (task: OpsTask, input: OpsTaskInput, successMessage: string) => {
    const result = await runWithMutationLock(`word-retest:${task.id}`, async () => {
    setSaving(true)
    setMessage("")
    setNotice("")
    setStatusUndo(null)
    try {
      const payload = normalizeFormForSubmit(input)
      const receipt = payload.type === "word_retest"
        && payload.status === "review_requested"
        && payload.wordRetest?.retestStatus === "done"
        ? await reportWordRetestResult(task.id, payload.wordRetest)
        : await updateOpsTask(task.id, payload)
      const syncedTask = await loadOpsTaskById(task.id)
      replaceTaskInState(syncedTask || buildLocalTaskFromInput(task.id, payload, task))
      await refreshFirstTaskPageAfterMutation()
      await dispatchLegacyOpsTaskSources(receipt.sourceEventIds, notificationSessionToken)
      setNotice(successMessage)
      return true
    } catch (error) {
      setMessage(getOpsTaskActionErrorMessage(error, "단어 재시험 진행상태를 바꾸지 못했습니다."))
      return false
    } finally {
      setSaving(false)
    }
    })
    return result ?? false
  }

  useEffect(() => {
    if (!isWordRetestWorkspace || wordRetestFixtureRequested || loading || !data) return
    if (!["admin", "staff", "assistant"].includes(wordRetestViewerRole)) return

    const nextTasks = wordRetestFilterSourceTasks.filter((task) => (
      shouldAutoMarkWordRetestAbsent(task) && !autoAbsentWordRetestIdsRef.current.has(task.id)
    ))

    if (nextTasks.length === 0) return

    async function autoMarkPastWordRetestsAbsent() {
      const mutationViewerId = currentUserId
      const mutationLoadGeneration = workspaceLoadGenerationRef.current
      nextTasks.forEach((task) => autoAbsentWordRetestIdsRef.current.add(task.id))
      const syncedTasks: OpsTask[] = []
      let autoAbsentError: unknown = null

      for (const task of nextTasks) {
        if (!workspaceMountedRef.current || latestWorkspaceViewerIdRef.current !== mutationViewerId) break
        if (workspaceLoadGenerationRef.current !== mutationLoadGeneration) break

        try {
          const wordRetest = task.wordRetest || {}
          const payload = normalizeFormForSubmit({
            ...formFromTask(task),
            status: "review_requested",
            wordRetest: {
              ...wordRetest,
              retestStatus: "absent",
              firstScore: "",
              secondScore: "",
              thirdScore: "",
              scoreOutOf100: "",
            },
          })
          const receipt = await reportWordRetestAbsent(task.id, "deadline")
          await dispatchLegacyOpsTaskSources(receipt.sourceEventIds, notificationSessionToken)
          const syncedTask = await loadOpsTaskById(task.id)
          syncedTasks.push(syncedTask || {
            ...task,
            ...payload,
            updatedAt: new Date().toISOString(),
          })
        } catch (error) {
          autoAbsentError ||= error
        }
      }

      if (!workspaceMountedRef.current || latestWorkspaceViewerIdRef.current !== mutationViewerId) return
      if (workspaceLoadGenerationRef.current !== mutationLoadGeneration) {
        void reload(true, false)
        return
      }
      if (!invalidatePendingWorkspaceReloads()) return

      if (syncedTasks.length > 0) {
        setData((current) => {
          const workspaceData = current || emptyOpsTaskWorkspaceData
          return {
            ...workspaceData,
            tasks: workspaceData.tasks.map((task) => (
              syncedTasks.find((syncedTask) => syncedTask.id === task.id) || task
            )),
          }
        })
        setSelectedTask((current) => {
          if (!current) return current
          return syncedTasks.find((task) => task.id === current.id) || current
        })
        await refreshFirstTaskPageAfterMutation()
      }

      if (autoAbsentError) {
        setMessage(getOpsTaskActionErrorMessage(
          autoAbsentError,
          "본시험일 기준 미응시 보고를 자동 반영하지 못했습니다.",
        ))
      } else {
        setMessage("")
      }

      if (syncedTasks.length > 0) {
        setNotice(syncedTasks.length > 1
          ? `본시험일 기준 일주일 경과 ${syncedTasks.length}건을 미응시 보고했습니다.`
          : "본시험일 기준 일주일 경과 항목을 미응시 보고했습니다.")
      }
    }

    void autoMarkPastWordRetestsAbsent()
  }, [
    currentUserId,
    dispatchLegacyOpsTaskSources,
    data,
    invalidatePendingWorkspaceReloads,
    isWordRetestWorkspace,
    loading,
    notificationSessionToken,
    reload,
    refreshFirstTaskPageAfterMutation,
    wordRetestFilterSourceTasks,
    wordRetestFixtureRequested,
    wordRetestViewerRole,
  ])

  const submitWordRetestCompletion = async (task: OpsTask) => {
    const wordRetest = task.wordRetest || {}
    const scoreResult = getWordRetestScoreResult(wordRetest)
    await updateWordRetestFlow(task, {
      ...formFromTask(task),
      status: "review_requested",
      wordRetest: {
        ...wordRetest,
        retestStatus: "done",
      },
    }, scoreResult === "failed"
      ? "불합격 결과를 담당선생님에게 보냈습니다."
      : "합격 결과를 담당선생님에게 보냈습니다.")
  }

  const updateWordRetestScoreDraft = (task: OpsTask, key: keyof WordRetestScoreDraft, value: string) => {
    setWordRetestScoreDrafts((current) => {
      const baseline = current[task.id]
        ? wordRetestScoreBaselinesRef.current[task.id] || getWordRetestScoreDraft(task)
        : getWordRetestScoreDraft(task)
      wordRetestScoreBaselinesRef.current[task.id] = baseline
      const next = { ...(current[task.id] || baseline), [key]: value }
      const drafts = { ...current }
      if (JSON.stringify(next) === JSON.stringify(baseline)) delete drafts[task.id]
      else drafts[task.id] = next
      return drafts
    })
  }

  const saveWordRetestInlineScores = async (task: OpsTask) => {
    const wordRetest = task.wordRetest || {}
    if (wordRetestScoreSavingRef.current.has(task.id)) return
    if (isWordRetestAbsent(wordRetest)
      || task.status !== "in_progress"
      || wordRetest.retestStatus !== "in_progress") {
      setMessage("진행 중인 단어 재시험에서만 점수를 저장할 수 있습니다.")
      return
    }
    const draft = wordRetestScoreDrafts[task.id] || getWordRetestScoreDraft(task)
    wordRetestScoreSavingRef.current.add(task.id)
    try {
      const saved = await updateWordRetestFlow(task, {
        ...formFromTask(task),
        status: task.status,
        wordRetest: {
          ...wordRetest,
          ...draft,
          retestStatus: wordRetest.retestStatus || "not_started",
        },
      }, "점수를 저장했습니다.")
      if (!saved) return
      wordRetestScoreBaselinesRef.current[task.id] = draft
      setWordRetestScoreDrafts((current) => {
        if (JSON.stringify(current[task.id]) !== JSON.stringify(draft)) return current
        const nextDrafts = { ...current }
        delete nextDrafts[task.id]
        return nextDrafts
      })
    } finally {
      wordRetestScoreSavingRef.current.delete(task.id)
    }
  }

  const changeRegistrationPipeline = async (task: OpsTask, pipelineStatus: string) => {
    if (!canManageRegistrationWorkflow) return
    await runWithMutationLock(`pipeline:${task.id}`, async () => {
    const currentPipelinePrefix = getRegistrationPipelinePrefix(task.registration?.pipelineStatus)
    const nextPipelinePrefix = getRegistrationPipelinePrefix(pipelineStatus)
    if (currentPipelinePrefix.startsWith("4-") && nextPipelinePrefix === "1.") {
      const retryTask = {
        ...task,
        registration: prepareRegistrationLevelTestRetry(task.registration || {}),
      }
      const retryBlockers = getRegistrationPipelineActionBlockers(retryTask, pipelineStatus)
      openEdit(retryTask, retryBlockers, { registrationPipelineStatus: pipelineStatus })
      return
    }

    const transitionTask: OpsTask = {
      ...task,
      registration: prepareRegistrationPipelineTransition(task.registration || {}, pipelineStatus),
    }
    const pipelineActionBlockers = getRegistrationPipelineActionBlockers(transitionTask, pipelineStatus)
    if (pipelineActionBlockers.length > 0) {
      openEdit(transitionTask, pipelineActionBlockers, { registrationPipelineStatus: pipelineStatus })
      return
    }

    const payload = normalizeFormForSubmit({
      ...formFromTask(transitionTask),
      registration: transitionTask.registration,
    })
    const completionBlockers = getOperationCompletionBlockers(
      payload,
      data?.students || EMPTY_STUDENT_OPTIONS,
      data?.classes || EMPTY_CLASS_OPTIONS,
      data?.textbooks || EMPTY_TEXTBOOK_OPTIONS,
      data?.teachers || EMPTY_TEACHER_OPTIONS,
      optionIndexes,
    )
    if (completionBlockers.length > 0) {
      openEdit(transitionTask, completionBlockers, { registrationPipelineStatus: pipelineStatus })
      return
    }

    setSaving(true)
    setMessage("")
    setNotice("")
    setStatusUndo(null)
    try {
      const receipt = await updateOpsTask(task.id, payload)
      const fallbackNotificationTask = buildLocalTaskFromInput(task.id, payload, task)
      let notificationTask = fallbackNotificationTask
      let refreshWarning = ""
      try {
        const syncedTask = await loadOpsTaskById(task.id)
        if (syncedTask) {
          notificationTask = syncedTask
        } else {
          refreshWarning = "최신 상세는 새로고침해 확인하세요."
        }
      } catch {
        refreshWarning = "최신 상세는 새로고침해 확인하세요."
      }
      replaceTaskInState(notificationTask)
      await refreshFirstTaskPageAfterMutation()
      setNotice(receipt.publicClassesCacheRefresh?.status === "pending"
        ? `등록 단계를 변경했습니다. 공개 수업 캐시 갱신 대기 중${refreshWarning ? ` ${refreshWarning}` : ""}`
        : refreshWarning ? `등록 단계를 변경했습니다. ${refreshWarning}` : "등록 단계를 변경했습니다.")
    } catch (error) {
      setMessage(getOpsTaskActionErrorMessage(error, "등록 단계를 변경하지 못했습니다."))
    } finally {
      setSaving(false)
    }
    })
  }

  const undoStatusChange = async () => {
    if (!statusUndo) return
    const currentTask = tasks.find((task) => task.id === statusUndo.taskId)
    if (!currentTask) {
      setStatusUndo(null)
      return
    }
    if (isTeacherReadOnlyTask(resolvedViewerRole, currentTask.type) || currentTask.type === "registration") {
      setStatusUndo(null)
      return
    }

    setSaving(true)
    setMessage("")
    try {
      const receipt = await updateOpsTaskStatus(currentTask, statusUndo.previousStatus)
      const shouldRefreshSyncedTask = currentTask.type === "word_retest"
      const syncedTask = shouldRefreshSyncedTask ? await loadOpsTaskById(statusUndo.taskId) : null
      if (syncedTask) {
        replaceTaskInState(syncedTask)
      } else {
        applyTaskPatch(statusUndo.taskId, {
          status: statusUndo.previousStatus,
          completedAt: statusUndo.previousStatus === "done" ? new Date().toISOString() : "",
        })
      }
      await refreshFirstTaskPageAfterMutation()
      await dispatchLegacyOpsTaskSources(receipt.sourceEventIds, registrationNotificationSessionToken)
      setStatusUndo(null)
      setNotice("진행상태 변경을 되돌렸습니다.")
    } catch (error) {
      setMessage(getOpsTaskActionErrorMessage(error, "진행상태를 되돌리지 못했습니다."))
    } finally {
      setSaving(false)
    }
  }

  const submitComment = async () => {
    if (!selectedTask || isTeacherReadOnlyTask(resolvedViewerRole, selectedTask.type) || !commentBody.trim()) return
    await runWithMutationLock(`comment:${selectedTask.id}`, async () => {
    setSaving(true)
    setMessage("")
    setNotice("")
    setStatusUndo(null)
    try {
      const receipt = await addOpsTaskComment(selectedTask.id, commentBody.trim())
      const comment = receipt.comment
      appendTaskComment(selectedTask.id, {
        ...comment,
        authorLabel: comment.authorLabel || currentUserLabel,
      })
      await refreshFirstTaskPageAfterMutation()
      await dispatchLegacyOpsTaskSources(receipt.sourceEventIds, notificationSessionToken)
      setCommentBody("")
      setNotice("댓글을 추가했습니다.")
    } catch (error) {
      setMessage(getOpsTaskActionErrorMessage(error, "댓글을 추가하지 못했습니다."))
    } finally {
      setSaving(false)
    }
    })
  }

  const submitAttachment = async () => {
    if (!selectedTask || isTeacherReadOnlyTask(resolvedViewerRole, selectedTask.type) || !attachmentName.trim() || !attachmentLink.trim()) return
    await runWithMutationLock(`attachment:${selectedTask.id}`, async () => {
    setSaving(true)
    setMessage("")
    setNotice("")
    setStatusUndo(null)
    try {
      const attachment = await addOpsTaskAttachment(selectedTask.id, attachmentName.trim(), attachmentLink.trim())
      appendTaskAttachment(selectedTask.id, {
        ...attachment,
        uploadedByLabel: attachment.uploadedByLabel || currentUserLabel,
      })
      await refreshFirstTaskPageAfterMutation()
      setAttachmentName("")
      setAttachmentLink("")
      setNotice("첨부 링크를 저장했습니다.")
    } catch (error) {
      setMessage(getOpsTaskActionErrorMessage(error, "첨부 링크를 저장하지 못했습니다."))
    } finally {
      setSaving(false)
    }
    })
  }

  const requestRemoveTask = (task: OpsTask) => {
    if (!canDeleteTask(task)) return
    setDetailOpen(false)
    syncTaskDeepLink(null)
    setFormOpen(false)
    setMessage("")
    setFormCompletionBlockers([])
    setNotice("")
    setStatusUndo(null)
    setDeleteTarget(task)
  }

  const requestRemoveWordRetests = (selectedTasks: OpsTask[]) => {
    const deletableTasks = selectedTasks.filter((task) => task.type === "word_retest" && canDeleteTask(task))
    if (deletableTasks.length === 0) {
      setMessage("삭제할 수 있는 단어 재시험이 없습니다.")
      return
    }

    setDetailOpen(false)
    setFormOpen(false)
    setMessage("")
    setFormCompletionBlockers([])
    setNotice("")
    setStatusUndo(null)
    setDeleteTarget(null)
    setBulkDeleteTargets(deletableTasks)
  }

  const confirmRemoveTask = async () => {
    if (!deleteTarget || !canDeleteTask(deleteTarget)) return
    setSaving(true)
    setMessage("")
    setNotice("")
    setStatusUndo(null)
    try {
      const taskId = deleteTarget.id
      const receipt = await deleteOpsTask(deleteTarget)
      setDeleteTarget(null)
      setDetailOpen(false)
      syncTaskDeepLink(null)
      removeTaskFromState(taskId)
      await refreshFirstTaskPageAfterMutation()
      const itemLabel = deleteTarget.type === "general" ? "할 일" : getTaskTypeLabel(deleteTarget.type)
      setNotice(receipt?.publicClassesCacheRefresh?.status === "pending"
        ? `${itemLabel} 삭제 완료 · 공개 수업 캐시 갱신 대기 중`
        : `${itemLabel} 삭제 완료`)
    } catch (error) {
      setMessage(getOpsTaskActionErrorMessage(error, "등록 신청을 삭제하지 못했습니다."))
    } finally {
      setSaving(false)
    }
  }

  const confirmRemoveWordRetests = async () => {
    const deletableTasks = bulkDeleteTargets.filter((task) => task.type === "word_retest" && canDeleteTask(task))
    if (deletableTasks.length === 0) return
    setSaving(true)
    setMessage("")
    setNotice("")
    setStatusUndo(null)
    try {
      const deletedTaskIds = new Set(deletableTasks.map((task) => task.id))
      const receipts = await Promise.all(deletableTasks.map((task) => deleteOpsTask(task)))
      setBulkDeleteTargets([])
      setWordRetestSelectedTaskIds((current) => {
        const next = new Set(current)
        deletedTaskIds.forEach((taskId) => next.delete(taskId))
        return next
      })
      if (!invalidatePendingWorkspaceReloads()) return
      setData((current) => current
        ? { ...current, tasks: current.tasks.filter((task) => !deletedTaskIds.has(task.id)) }
        : current)
      setSelectedTask((current) => current && deletedTaskIds.has(current.id) ? null : current)
      await refreshFirstTaskPageAfterMutation()
      setDetailOpen(false)
      syncTaskDeepLink(null)
      setNotice(receipts.some((receipt) => receipt?.publicClassesCacheRefresh?.status === "pending")
        ? `단어 재시험 ${deletableTasks.length}건 삭제 완료 · 공개 수업 캐시 갱신 대기 중`
        : `단어 재시험 ${deletableTasks.length}건 삭제 완료`)
    } catch (error) {
      setMessage(getOpsTaskActionErrorMessage(error, "선택한 단어 재시험을 삭제하지 못했습니다."))
    } finally {
      setSaving(false)
    }
  }

  const selectedTaskFresh = !commonReadDenied && workspaceDataBelongsToCurrentViewer && selectedTask
    ? numberedServerPage || (selectedTask.type === "registration" && selectedRegistrationTrackId)
      ? selectedTask
      : taskById.get(selectedTask.id) || selectedTask
    : null
  const selectedGeneralTaskRead = generalTaskDetailRead.kind !== "closed"
    && generalTaskDetailRead.taskId === selectedTaskFresh?.id
    && generalTaskDetailRead.requestId === selectedDetailLoadRef.current
    ? generalTaskDetailRead : null
  const generalTaskDetailReady = selectedGeneralTaskRead?.kind === "ready"
  const isRegistrationDetail = selectedTaskFresh?.type === "registration"
  const isCanonicalRegistrationTrackDetail = Boolean(
    isRegistrationDetail
    && !operationalReadOnly
    && (
      selectedRegistrationAppointmentId
      || (selectedRegistrationTrackId && !isLegacyRegistrationTrackId(selectedRegistrationTrackId))
    ),
  )
  const canonicalRegistrationApplicationRendered = Boolean(
    registrationCaseDetail && isCanonicalRegistrationTrackDetail,
  )
  const failedLevelTest = registrationApplicationHost.kind === "refresh_failed"
    ? registrationApplicationHost.levelTest
    : undefined
  const currentLevelTest = failedLevelTest && completedLevelTestScope(failedLevelTest.taskId, failedLevelTest.trackId)
  const visibleLevelTest = currentLevelTest && failedLevelTest
    && currentLevelTest.viewerId === failedLevelTest.viewerId
    && currentLevelTest.viewerRole === failedLevelTest.viewerRole
    && currentLevelTest.subject === failedLevelTest.subject
    && currentLevelTest.workflowRevision === failedLevelTest.workflowRevision
    ? failedLevelTest
    : undefined
  const registrationDetailCloseAction = (
    <Button type="button" variant="ghost" size="icon" onClick={requestRegistrationApplicationClose} aria-label="닫기">
      <X className="size-4" />
    </Button>
  )
  const registrationApplicationEditor = registrationApplicationHost.kind === "detail"
    && registrationCaseDetail && selectedTaskFresh?.type === "registration" ? (
      <RegistrationApplication
        task={selectedTaskFresh}
        detail={registrationCaseDetail}
        focusTrackId={registrationApplicationHost.focusTrackId}
        initialAppointmentId={registrationApplicationHost.appointmentId}
        viewerId={registrationViewerId}
        viewerRole={registrationViewerRole}
        observationRuntime={registrationObservationRuntime}
        observationUnavailableMessage={registrationFixtureEnabled ? "이 미리보기에서는 청강 예약을 지원하지 않습니다." : undefined}
        deepLinkedAttempt={registrationDeepLinkedAttempt}
        onFocusTrack={handleSelectRegistrationTrack}
        onRequestLocalNavigation={requestRegistrationLocalNavigation}
        onAppointmentOpenChange={handleRegistrationAppointmentOpenChange}
        onAppointmentSaved={() => setRegistrationCalendarRefreshToken((current) => current + 1)}
        onReload={reloadRegistrationCaseDetail}
        onWarning={setMessage}
        onDirtyChange={setRegistrationApplicationDirty}
        notificationToken={registrationNotificationSessionToken}
        profiles={data?.profiles || EMPTY_PROFILE_OPTIONS}
        directorOptions={data?.profiles || EMPTY_PROFILE_OPTIONS}
        teacherOptions={data?.teachers || EMPTY_TEACHER_OPTIONS}
        directorCatalogStatus={registrationOptionsLoading ? "loading" : registrationOptionsDataRef.current?.directorCatalogStatus || (registrationOptionsError ? "error" : "loading")}
        subjectCapabilities={registrationSubjectCapabilities}
        onRetryDirectorCatalog={retryRegistrationOptions}
        schools={registrationOptionsDataRef.current?.schools || []}
        schoolCatalogStatus={registrationOptionsLoading
          ? "loading"
          : registrationOptionsDataRef.current?.schoolCatalogStatus
            || (registrationOptionsError ? "error" : "loading")}
        schoolCatalogError={registrationOptionsDataRef.current?.schoolCatalogError || registrationOptionsError}
        onRetrySchools={() => void retryRegistrationOptions()}
        classOptions={data?.classes || EMPTY_CLASS_OPTIONS}
        textbookOptions={data?.textbooks || EMPTY_TEXTBOOK_OPTIONS}
        loadTextbooks={loadRegistrationBooks}
        closeAction={registrationDetailCloseAction}
        customerMessageClient={registrationFixtureEnabled
          ? registrationFixtureCustomerMessageClientRef.current || registrationCustomerMessageClient
          : registrationCustomerMessageClient}
      />
    ) : null
  const deleteTargetRemovesCompletedOperation = deleteTarget ? deleteTarget.type !== "general" && isClosedOpsTask(deleteTarget) : false
  const nextAction = selectedTaskFresh && !isCanonicalRegistrationTrackDetail ? getNextTaskStatusAction(selectedTaskFresh) : null
  const selectedRegistrationAction = selectedTaskFresh && !isCanonicalRegistrationTrackDetail ? getNextRegistrationPipelineAction(selectedTaskFresh) : null
  const selectedRegistrationReopenStatus = selectedTaskFresh?.type === "registration" && !isCanonicalRegistrationTrackDetail
    ? getRegistrationReopenStatus(selectedTaskFresh.registration?.pipelineStatus)
    : ""
	  const completionBlockers = selectedTaskFresh
	    ? getOperationCompletionBlockers(
        inputFromTaskForCompletionCheck(selectedTaskFresh),
        data?.students || EMPTY_STUDENT_OPTIONS,
        data?.classes || EMPTY_CLASS_OPTIONS,
        data?.textbooks || EMPTY_TEXTBOOK_OPTIONS,
        data?.teachers || EMPTY_TEACHER_OPTIONS,
        optionIndexes,
      )
	    : []
	  const detailWordRetestPrimaryActions = selectedTaskFresh?.type === "word_retest"
	    ? getWordRetestPrimaryActions(selectedTaskFresh, wordRetestMode, completionBlockers)
	    : []
	  const nextActionBlocked = nextAction?.status === "done" && completionBlockers.length > 0
	  const detailPrimaryAction = operationalReadOnly || selectedTaskFresh?.type === "word_retest" ? null : selectedRegistrationAction || nextAction
  const detailPrimaryActionBlocked = selectedRegistrationAction
    ? selectedRegistrationAction.pipelineStatus.startsWith("7.") && completionBlockers.length > 0
    : nextActionBlocked
  const detailBlockedActionLabel = getCompletionBlockerActionLabel(completionBlockers)
  const selectedTaskCanEdit = selectedTaskFresh ? !isTeacherReadOnlyTask(resolvedViewerRole, selectedTaskFresh.type) && (!isRegistrationDetail || canManageRegistrationWorkflow)
    && canEditTaskDetails(selectedTaskFresh) : false
  const showRegistrationDetailCompletionBlockers = Boolean(
    isRegistrationDetail && shouldShowRegistrationCompletionBlockers(selectedTaskFresh?.registration?.pipelineStatus),
  )
  const detailCompletionBlockers = isRegistrationDetail && !showRegistrationDetailCompletionBlockers
    ? EMPTY_COMPLETION_BLOCKERS
    : completionBlockers
  const isWithdrawalDetail = selectedTaskFresh?.type === "withdrawal"
  const isTransferDetail = selectedTaskFresh?.type === "transfer"
  const isProcessDetail = isWithdrawalDetail || isTransferDetail
  const isCompletedProcessDetail = Boolean(selectedTaskFresh && isProcessDetail && isClosedOpsTask(selectedTaskFresh))
  const canManageWithdrawalStatusAction = (!isRegistrationDetail || canManageRegistrationWorkflow) && (!isWithdrawalDetail || canManageWithdrawalWorkflow) && (!isTransferDetail || canManageTransferWorkflow)
  const toggleWordRetestSelection = useCallback((task: OpsTask, selected: boolean) => {
    if (task.type !== "word_retest" || !canDeleteTask(task)) return
    setWordRetestSelectedTaskIds((current) => {
      const next = new Set(current)
      if (selected) next.add(task.id)
      else next.delete(task.id)
      return next
    })
  }, [canDeleteTask])
  const toggleAllVisibleWordRetests = useCallback((selected: boolean, taskList: OpsTask[]) => {
    const selectableTasks = taskList.filter((task) => task.type === "word_retest" && canDeleteTask(task))
    setWordRetestSelectedTaskIds((current) => {
      const next = new Set(current)
      selectableTasks.forEach((task) => {
        if (selected) next.add(task.id)
        else next.delete(task.id)
      })
      return next
    })
  }, [canDeleteTask])
  const selectedWordRetests = isWordRetestWorkspace ? visibleTasks.filter((task) => wordRetestSelectedTaskIds.has(task.id) && canDeleteTask(task)) : []
  const clearWordRetestSelection = useCallback(() => {
    setWordRetestSelectedTaskIds(new Set())
  }, [])
  const handleWordRetestStatusChange = useStableEvent((task: OpsTask, status: OpsTaskStatus) => {
    void changeStatus(task, status)
  })
  const handleWordRetestOpen = useStableEvent((task: OpsTask) => {
    openWordRetestEditor(task, "standard_edit")
  })
  const handleWordRetestEdit = useStableEvent((task: OpsTask, blockers: string[] = []) => {
    openWordRetestEditor(task, "standard_edit", blockers)
  })
  const handleWordRetestExpectedQuickEdit = useStableEvent((task: OpsTask) => {
    openWordRetestEditor(task, "expected_quick")
  })
  const handleWordRetestCompletion = useStableEvent((task: OpsTask) => {
    void submitWordRetestCompletion(task)
  })
  const handleWordRetestRetry = useStableEvent((task: OpsTask, retryReason: WordRetestRetryReason) => {
    openWordRetestRetryForm(task, retryReason)
  })
  const handleWordRetestScoreSave = useStableEvent((task: OpsTask) => {
    void saveWordRetestInlineScores(task)
  })
  const focusQuickAdd = useCallback(() => {
    quickAddInputRef.current?.focus()
  }, [])
  const workspaceTab = isWordRetestWorkspace ? wordRetestMode
    : isRegistrationWorkspace ? registrationMode === "calendar" ? registrationCalendarKind : registrationView
    : isWithdrawalWorkspace || isTransferWorkspace ? withdrawalView
    : isTodoWorkspace ? todoView : view

  const changeWorkspaceTab = (nextView: string) => {
    if (isWordRetestWorkspace) syncWordRetestMode(nextView as WordRetestMode)
    else if (isRegistrationWorkspace) {
      if (registrationMode === "calendar") syncRegistrationCalendarKind(nextView as RegistrationAppointmentCalendarKindFilter)
      else syncRegistrationView(nextView as RegistrationWorkspaceViewKey)
    } else if (isWithdrawalWorkspace || isTransferWorkspace) syncWithdrawalView(nextView as WithdrawalViewKey)
    else if (isTodoWorkspace) syncTodoView(nextView as TodoViewKey)
    else syncView(nextView as ViewKey)
  }

  const isRegistrationList = isRegistrationWorkspace && registrationMode === "list"
  const usesStableListLoading = isRegistrationList || isWithdrawalWorkspace || isTransferWorkspace
  const listReadPending = usesStableListLoading && (loading || numberedPage.loading)
  const registrationListReadPending = isRegistrationList
    && (registrationScopeUnaccepted ? !registrationListReadError : listReadPending)
  const showRegistrationListSkeleton = registrationListReadPending && displayedRegistrationCaseItems.length === 0
  const workspaceSearchControl = isWordRetestWorkspace || isRegistrationList ? (
    <DataTableSearchField ref={taskSearchInputRef} value={query}
      onValueChange={isRegistrationList ? (value, detail) => {
        if (!value && !detail?.isComposing) setQuery("")
        else searchInput.onChange(value, { syncUrl: !detail?.isComposing })
      } : setQuery}
      onCompositionStart={isRegistrationList ? searchInput.onCompositionStart : undefined}
      onCompositionEnd={isRegistrationList ? searchInput.onCompositionEnd : undefined}
      onSubmit={isRegistrationList ? searchInput.onSubmit : undefined}
      label={`${workspaceLabel} 검색`}
      clearLabel="검색 지우기"
      placeholder={WORKSPACE_SEARCH_PLACEHOLDERS[workspace]}
    />
  ) : showSearch ? (
    <div className="relative min-w-0 flex-1">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        type="search"
        value={query}
        aria-label={`${workspaceLabel} 검색`}
        autoComplete="off"
        enterKeyHint="search"
        data-testid="task-search-input"
        ref={taskSearchInputRef}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") setQuery("")
        }}
        placeholder={WORKSPACE_SEARCH_PLACEHOLDERS[workspace]}
        className="pl-9 pr-9"
      />
      {query && (
        <button
          type="button"
          aria-label="검색 지우기"
          onClick={() => {
            setQuery("")
            taskSearchInputRef.current?.focus()
          }}
          className="absolute right-2 top-1/2 inline-flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X className="size-4" />
        </button>
      )}
    </div>
  ) : (
    <div className="min-w-0 flex-1" />
  )

  const retryOperationStats = () => {
    if (commonReadDenied || authLoading || !currentUserId || operationStatsStatus !== "error" || operationStatsRetryLockRef.current) return
    operationStatsRetryLockRef.current = true
    clearOpsTaskPageStatsCache()
    setOperationStatsState({ scope: taskStatsRequestScope, status: "loading" })
    setOperationStatsRetryRevision((revision) => revision + 1)
  }

  const retryNumberedListAndStats = () => {
    if (recoverOperationStats && operationStatsStatus === "error") retryOperationStats()
    return numberedPage.retry()
  }

  const operationStatsFeedback = recoverOperationStats && numberedServerPage && !commonReadDenied && !authLoading && currentUserId && operationStatsStatus !== "ready" ? (
    operationStatsStatus === "error" ? (
      <DataTableReadFeedback
        label={authoritativeTaskStats ? "이전 집계 · 갱신 실패" : "집계 확인 불가"}
        message={`건수와 필터 선택 정보를 불러오지 못했습니다.${authoritativeTaskStats ? " 이전 집계를 표시합니다." : ""}`}
        retryLabel="집계 다시 불러오기"
        returnFocusRef={operationSearchRef}
        onRetry={retryOperationStats}
      />
    ) : (
      <span role="status" className="sr-only">건수와 필터 선택 정보를 불러오는 중입니다.{authoritativeTaskStats ? " 이전 집계를 표시합니다." : ""}</span>
    )
  ) : undefined

  // Reset only temporary query conditions. Keep the role, custom-date drafts,
  // table preferences and inline score drafts owned by their existing state.
  const defaultWordRetestTeacherFilter = shouldDefaultWordRetestTeacherFilter && currentUserTeacherOption
    ? (wordRetestFilterOptions.teacher.find((option) => option.value === currentUserTeacherOption.id)
      || wordRetestFilterOptions.teacher.find((option) => normalizeLookupValue(option.label) === normalizeLookupValue(currentUserTeacherOption.label)))?.value || "all"
    : "all"
  const canResetWordRetestFilters = Boolean(query) || wordRetestBranchFilter !== "all"
    || wordRetestPeriodFilter !== "all" || wordRetestTeacherFilter !== defaultWordRetestTeacherFilter
    || wordRetestClassFilter !== "all" || showClosed
  const resetWordRetestFilters = () => {
    setQuery("")
    setWordRetestBranchFilter("all")
    setWordRetestPeriodFilter("all")
    // Keep inactive custom bounds as drafts, just as the date inputs do. They
    // are excluded from the RPC unless custom is explicitly selected again.
    const params = new URLSearchParams(window.location.search)
    params.delete("branch")
    params.delete("period")
    const search = params.toString()
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${search ? `?${search}` : ""}`)
    wordRetestTeacherFilterTouchedRef.current = false
    setWordRetestTeacherFilter(defaultWordRetestTeacherFilter)
    setWordRetestClassFilter("all")
    setShowClosed(false)
  }
  const wordRetestFilters = isWordRetestWorkspace ? (
    <DataTableFilterPanel label="단어 재시험 검색 조건" onReset={resetWordRetestFilters} canReset={canResetWordRetestFilters} activeFilters={[
      { label: "검색", value: query },
      { label: "지점", value: wordRetestBranchFilter === "all" ? "" : wordRetestBranchFilter },
      { label: "본시험일", value: wordRetestPeriodFilter === "all" ? "" : wordRetestPeriodFilter === "custom" ? `${wordRetestCustomStartDate || "시작일 미지정"} ~ ${wordRetestCustomEndDate || "종료일 미지정"}` : WORD_RETEST_PERIOD_FILTERS.find((filter) => filter.key === wordRetestPeriodFilter)?.label || "" },
      { label: "담당선생님", value: wordRetestTeacherFilter === "all" ? "" : wordRetestFilterOptions.teacher.find((option) => option.value === wordRetestTeacherFilter)?.label || "선택한 선생님" },
      { label: "수업", value: wordRetestClassFilter === "all" ? "" : wordRetestFilterOptions.class.find((option) => option.value === wordRetestClassFilter)?.label || "선택한 수업" },
      { label: "완료", value: showClosed ? "완료 포함" : "" },
    ].filter((filter) => Boolean(filter.value))}>
      <DataTableFilters aria-label="단어 재시험 검색 조건">
        <div className="grid min-w-0 gap-1.5">
          <Label className="text-xs font-medium text-muted-foreground">지점</Label>
          <div role="group" aria-label="단어 재시험 지점" className="flex w-fit gap-1">
            {WORD_RETEST_BRANCH_FILTERS.map((filter) => (
              <Button key={filter.key} type="button" variant={wordRetestBranchFilter === filter.key ? "secondary" : "ghost"} size="form"
                aria-pressed={wordRetestBranchFilter === filter.key} aria-label={`${filter.label} 단어 재시험 보기`}
                onClick={() => syncWordRetestBranchFilter(filter.key)}>{filter.label}</Button>
            ))}
          </div>
        </div>
        <div className="grid min-w-0 gap-1.5">
          <Label className="text-xs font-medium text-muted-foreground">본시험일</Label>
          <WordRetestPeriodFilterBar value={wordRetestPeriodFilter} startDate={wordRetestCustomStartDate} endDate={wordRetestCustomEndDate}
            onChange={syncWordRetestPeriodFilter} onStartDateChange={(value) => syncWordRetestCustomDate("from", value)}
            onEndDateChange={(value) => syncWordRetestCustomDate("to", value)} />
        </div>
        <WordRetestFilterBar options={wordRetestFilterOptions} teacherFilter={wordRetestTeacherFilter} classFilter={wordRetestClassFilter}
          onTeacherChange={(value) => { wordRetestTeacherFilterTouchedRef.current = true; setWordRetestTeacherFilter(value) }}
          onClassChange={setWordRetestClassFilter} onFilterOpen={() => void ensureTaskOptions()} />
        <Button type="button" variant="ghost" size="form" className="hidden md:inline-flex" disabled={!canResetWordRetestFilters} onClick={resetWordRetestFilters}>조건 초기화</Button>
      </DataTableFilters>
    </DataTableFilterPanel>
  ) : null
  const listReadFeedback = (isRegistrationList ? registrationListReadError : numberedPage.error) ? (
    <DataTableReadFeedback label="목록 조회 실패"
      message={isRegistrationList && getUnknownErrorMessage(registrationListReadError) === "registration_owner_unavailable"
        ? "담당자 연결을 확인할 수 없습니다. 다른 담당자를 선택하거나 다시 시도해 주세요."
        : `목록을 불러오지 못했습니다.${numberedPage.scope !== null && !(isRegistrationList && registrationScopeUnaccepted) ? ` 이전 조회 결과: ${acceptedCriteriaLabel}` : ""}`}
      retryLabel="목록 다시 불러오기" returnFocusRef={taskSearchInputRef} onRetry={retryNumberedListAndStats} />
  ) : isRegistrationList ? (
    <span role="status" className="sr-only" data-ops-list-read-status="">
      {registrationListReadPending ? numberedPage.scope !== null && !registrationScopeUnaccepted ? `목록 갱신 중 · 이전 조회 결과: ${acceptedCriteriaLabel}` : "목록을 불러오고 있습니다." : ""}
    </span>
  ) : !usesStableListLoading && numberedPage.loading && numberedPage.scope !== null ? (
    <span role="status" className="min-w-0 truncate text-xs text-muted-foreground" title={`이전 조회 결과: ${acceptedCriteriaLabel}`}>
      목록 갱신 중<span className="sr-only"> · 이전 조회 결과: {acceptedCriteriaLabel}</span>
    </span>
  ) : undefined

  const operationalToolbarActions = isWithdrawalWorkspace || isTransferWorkspace ? (<>
    <TeacherRequestActions Fields={TeacherTransitionRequestFields} domain={isTransferWorkspace ? "transfer" : "withdrawal"} onChanged={() => { void reload(true) }} />
    {showToolbarCreate ? <Button type="button" size="sm" onClick={() => openCreate(scopedTaskType)} disabled={createActionDisabled}>
      <Plus className="size-4" aria-hidden="true" />
      {getWorkspaceCreateActionLabel(workspace, workspaceLabel)}
    </Button> : null}
  </>) : null

  const workspaceSurfaceClassName = isWithdrawalWorkspace || isTransferWorkspace || isRegistrationWorkspace || isWordRetestWorkspace
    ? "flex flex-col gap-2"
    : "flex flex-col gap-2 rounded-lg border bg-card p-3 shadow-xs"

  return (
    <WorkspaceTabs ref={workspaceRef} value={workspaceTab} onValueChange={changeWorkspaceTab} className="flex flex-col gap-4 px-4 pb-6 sm:px-5 lg:px-6">
      {!isTodoWorkspace && !isRegistrationWorkspace && !isWithdrawalWorkspace && !isTransferWorkspace && !isWordRetestWorkspace && visibleOperationMetrics.length > 0 && (
        <div className={HORIZONTAL_CHIP_BAR_CLASS}>
          {visibleOperationMetrics.map((metric) => (
            <DashboardMetric
              key={metric.key}
              label={metric.label}
              value={metric.value}
              active={taskFocus === metric.key}
              onClick={() => syncView(metric.view, metric.key)}
            />
          ))}
        </div>
      )}

      <div className={workspaceSurfaceClassName}>
        <div className={isTodoWorkspace ? "flex min-w-0 flex-col gap-2 sm:flex-row sm:items-start" : isWordRetestWorkspace ? "flex min-w-0 items-center justify-between gap-2" : isRegistrationWorkspace ? `flex min-w-0 flex-col gap-2${isRegistrationList ? "" : " xl:flex-row xl:items-center xl:gap-2.5"}` : "flex flex-col gap-2 lg:flex-row lg:items-start lg:justify-between"}>
        {isRegistrationWorkspace ? (
          <div className={isRegistrationList ? "flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1" : "contents"}>
            <div role="group" aria-label="등록 화면 보기" className="inline-flex w-fit shrink-0 rounded-[10px] bg-secondary/85 p-1 ring-1 ring-inset ring-border/50 dark:bg-muted/85 dark:ring-white/[0.06]">
              <button
                type="button"
                aria-pressed={registrationMode === "list"}
                onClick={() => syncRegistrationMode("list")}
                className={[
                  "inline-flex h-11 items-center gap-1.5 rounded-md px-3 text-sm font-medium outline-none transition-[background-color,color,box-shadow] duration-[var(--motion-duration-control)] motion-reduce:transition-none focus-visible:ring-[3px] focus-visible:ring-ring/50 md:h-9 [@media(any-pointer:coarse)]:min-h-12 [@media(any-pointer:coarse)]:min-w-12",
                  registrationMode === "list" ? "bg-background text-foreground shadow-[0_1px_2px_oklch(0.2_0.015_260/0.08),0_0_0_1px_oklch(0.2_0.015_260/0.05)] dark:bg-card dark:ring-1 dark:ring-white/[0.09]" : "text-muted-foreground hover:bg-background/60 hover:text-foreground",
                ].join(" ")}
              >
                <List className="size-4" />
                목록
              </button>
              <button
                type="button"
                aria-pressed={registrationMode === "calendar"}
                onClick={() => syncRegistrationMode("calendar")}
                className={[
                  "inline-flex h-11 items-center gap-1.5 rounded-md px-3 text-sm font-medium outline-none transition-[background-color,color,box-shadow] duration-[var(--motion-duration-control)] motion-reduce:transition-none focus-visible:ring-[3px] focus-visible:ring-ring/50 md:h-9 [@media(any-pointer:coarse)]:min-h-12 [@media(any-pointer:coarse)]:min-w-12",
                  registrationMode === "calendar" ? "bg-background text-foreground shadow-[0_1px_2px_oklch(0.2_0.015_260/0.08),0_0_0_1px_oklch(0.2_0.015_260/0.05)] dark:bg-card dark:ring-1 dark:ring-white/[0.09]" : "text-muted-foreground hover:bg-background/60 hover:text-foreground",
                ].join(" ")}
              >
                <CalendarDays className="size-4" />
                달력
              </button>
            </div>
            {isRegistrationList ? <RegistrationAgentGuide /> : null}
          </div>
        ) : null}
          <WorkspaceTabsList className="w-fit max-w-full" wrapOnDesktop={isRegistrationList} aria-label={isTodoWorkspace ? "할 일 목록" : isWordRetestWorkspace ? "단어 재시험 역할" : isRegistrationWorkspace ? registrationMode === "calendar" ? "등록 예약 종류" : "등록 흐름" : isWithdrawalWorkspace ? "퇴원 흐름" : isTransferWorkspace ? "전반 흐름" : `${workspaceLabel} 보기`}>
	            {isWordRetestWorkspace
	              ? wordRetestRoleTabs.map((tab) => {
	                const roleCount = wordRetestRoleCounts[tab.key]

	                return (
	                  <WorkspaceTabsTrigger
	                    key={tab.key}
	                    value={tab.key}
	                    aria-label={roleCount > 0 ? `${tab.label} ${roleCount}건` : tab.label}
	                  >
	                    <span>{tab.label}</span>
	                    {roleCount > 0 && (
	                      <span aria-hidden="true" className="text-xs tabular-nums opacity-80">
	                        {roleCount}
	                      </span>
	                    )}
	                  </WorkspaceTabsTrigger>
	                )
	              })
	              : isRegistrationWorkspace
	                ? registrationMode === "calendar"
	                  ? registrationCalendarKindTabs.map((tab) => {
	                    const registrationCount = registrationCalendarKindCounts[tab.key]

	                    return (
	                      <WorkspaceTabsTrigger
	                        key={tab.key}
	                        value={tab.key}
	                        className="[@media(any-pointer:coarse)]:min-h-12 [@media(any-pointer:coarse)]:min-w-12"
	                        data-registration-calendar-kind-tab={tab.key}
	                        aria-label={registrationCount > 0 ? `${tab.label} ${registrationCount}건` : tab.label}
	                      >
	                        <span>{tab.label}</span>
	                        <RegistrationTabCountSlot count={registrationCount} />
	                      </WorkspaceTabsTrigger>
	                    )
	                  })
	                  : registrationViewTabs.map((tab) => {
	                    const registrationCount = registrationSearchPending || isTerminalRegistrationView(tab.key) ? 0 : registrationCounts[tab.key]

	                    return (
	                      <WorkspaceTabsTrigger
	                        key={tab.key}
	                        value={tab.key}
	                        className="lg:px-2 [@media(any-pointer:coarse)]:min-h-12 [@media(any-pointer:coarse)]:min-w-12"
	                        data-registration-view-tab={tab.key}
	                        aria-label={registrationCount > 0 ? `${tab.label} ${registrationCount}건` : tab.label}
	                      >
	                        <span>{tab.label}</span>
	                        {!isTerminalRegistrationView(tab.key) ? <RegistrationTabCountSlot count={registrationCount} /> : null}
	                      </WorkspaceTabsTrigger>
	                    )
	                  })
	              : isWithdrawalWorkspace || isTransferWorkspace
	                ? WITHDRAWAL_VIEW_TABS.map((tab) => {
	                  const suppressCount = tab.key === "closed" || operationHistoryCountsScoped
                    const withdrawalCount = suppressCount ? 0 : operationViewCounts[tab.key]

	                  return (
	                    <WorkspaceTabsTrigger
	                      key={tab.key}
	                      value={tab.key}
	                      aria-label={operationStatsUnknown && !suppressCount ? `${tab.label} 건수 ${operationStatsStatus === "error" ? "확인 불가" : "확인 중"}` : withdrawalCount > 0 ? `${tab.label} ${withdrawalCount}건` : tab.label}
	                    >
	                      <span>{tab.label}</span>
	                      {operationStatsUnknown && !suppressCount ? <span aria-hidden="true" className="text-xs text-muted-foreground">—</span> : withdrawalCount > 0 && (
	                        <span aria-hidden="true" className="text-xs tabular-nums opacity-80">
	                          {withdrawalCount}
	                        </span>
	                      )}
	                    </WorkspaceTabsTrigger>
	                  )
	                })
	              : isTodoWorkspace
	              ? TODO_VIEW_TABS.map((tab) => {
	                const todoCount = todoCounts[tab.key]

                return (
                  <WorkspaceTabsTrigger
                    key={tab.key}
                    value={tab.key}
                    aria-label={todoCount > 0 ? `${tab.label} ${todoCount}건` : tab.label}
                  >
                    <span>{tab.label}</span>
                    {todoCount > 0 && (
                      <span aria-hidden="true" className="text-xs tabular-nums opacity-80">
                        {todoCount}
                      </span>
                    )}
                  </WorkspaceTabsTrigger>
                )
              })
              : OPERATION_VIEW_TABS.map((tab) => (
                <WorkspaceTabsTrigger
                  key={tab.key}
                  value={tab.key}
                >
                  {tab.label}
                </WorkspaceTabsTrigger>
              ))}
          </WorkspaceTabsList>
          <div className={isTodoWorkspace ? "flex shrink-0 flex-wrap items-center justify-end gap-2" : isWordRetestWorkspace ? "flex shrink-0 items-center justify-end gap-2" : "flex flex-wrap items-center gap-2 lg:shrink-0 lg:justify-end"}>
	            {!isTodoWorkspace && !isRegistrationWorkspace && !isWithdrawalWorkspace && !isTransferWorkspace && !isWordRetestWorkspace && taskFocus !== "none" && (
              <Button type="button" variant="secondary" size="sm" onClick={() => syncView(view)}>
                <X className="size-4" />
                {TASK_FOCUS_LABELS[taskFocus]} 해제
              </Button>
            )}
            {showClosedToggle && !isWordRetestWorkspace && (
              <Button type="button" variant="outline" size="sm" aria-pressed={showClosed} onClick={() => setShowClosed((value) => !value)}>
                <Check className="size-4" />
                {showClosed ? "완료 숨김" : "완료 보기"}
              </Button>
            )}
            {!isWordRetestWorkspace && !isRegistrationWorkspace && !isWithdrawalWorkspace && !isTransferWorkspace && (
              <Button type="button" variant="outline" size="sm" onClick={() => void reload(true)} disabled={loading} aria-label="새로고침" className="size-8 px-0">
                <RefreshCw className="size-4" />
                <span className="sr-only">새로고침</span>
              </Button>
            )}
	            {showToolbarCreate && !isRegistrationList && !isWordRetestWorkspace && !isTransferWorkspace && !isWithdrawalWorkspace && (
	              <Button type="button" size="sm" onClick={() => openCreate(scopedTaskType)} disabled={createActionDisabled}>
	                <Plus className="size-4" />
	                {getWorkspaceCreateActionLabel(workspace, workspaceLabel)}
	              </Button>
	            )}
          </div>
        </div>
        <WorkspaceTabsPanel className={isRegistrationList || isWordRetestWorkspace ? DATA_TABLE_LAYOUT_CLASS_NAME : "flex flex-col gap-2"}>
        {isRegistrationList && registrationLegacyViewLabel ? (
          <p role="status" data-registration-legacy-view={registrationView} className="px-4 pt-2 text-sm text-muted-foreground">
            <strong className="font-medium text-foreground">{registrationLegacyViewLabel}</strong> · 이전 링크의 전체 기록입니다. 위 상태 탭에서 나눠 볼 수 있어요.
          </p>
        ) : null}
        {isRegistrationList ? (
          <RegistrationListToolbar
            search={workspaceSearchControl}
            feedback={listReadFeedback}
            actions={showToolbarCreate ? (
              <Button type="button" size="sm" onClick={() => openCreate(scopedTaskType)} disabled={createActionDisabled}>
                <Plus className="size-4" />
                {getWorkspaceCreateActionLabel(workspace, workspaceLabel)}
              </Button>
            ) : null}
            consultationScope={{
              label: isRegistrationConsultationViewKey(registrationView) ? "상담 목록 범위" : "등록 담당자",
              value: registrationConsultationOwnerScope,
              subject: registrationSubjectScope,
              counts: registrationSearchPending ? null : registrationConsultationScopeCounts,
              onChange: (scope) => syncRegistrationConsultationOwnerScope(scope),
              onSubjectChange: (subject) => syncRegistrationConsultationOwnerScope(registrationConsultationOwnerScope, subject),
            }}
          />
        ) : null}
        {isTodoWorkspace && (
          <div className="grid gap-2">
            <form onSubmit={submitQuickAdd} className="grid gap-2 rounded-md border bg-background p-2 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center">
              <Input
                ref={quickAddInputRef}
                value={quickAddText}
                aria-label="할 일 빠른 추가"
                autoComplete="off"
                enterKeyHint="done"
                onChange={(event) => setQuickAddText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") setQuickAddText("")
                }}
                placeholder="예: 긴급. 담당 홍길동. 내일까지 할 일 하기"
                data-testid="todo-quick-add-input"
                className="h-10 border-0 shadow-none focus-visible:ring-0"
              />
              <Button
                type="submit"
                size="sm"
                aria-label="자연어로 할 일 빠른 추가"
                disabled={saving || !quickAddText.trim()}
                className="h-10 shrink-0 px-3"
                data-testid="todo-quick-add-submit"
              >
                <Plus className="size-4" />
                <span>빠른 추가</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label="입력창으로 할 일 요청"
                onClick={() => openCreate("general")}
                disabled={createActionDisabled}
                className="h-10 shrink-0 px-3"
              >
                추가
              </Button>
            </form>
            {quickAddPreviewItems.length > 0 && (
              <div
                aria-label="빠른 입력 해석"
                aria-live="polite"
                className="flex min-h-7 flex-wrap gap-1 px-1"
                data-testid="todo-quick-add-preview"
              >
                {quickAddPreviewItems.map((item) => (
                  <span
                    key={item.key}
                    className="max-w-full truncate rounded-full border bg-muted/35 px-2 py-1 text-xs font-medium text-muted-foreground"
                  >
                    {item.label}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {isWordRetestWorkspace ? (
          <DataTableWorkspaceToolbar search={workspaceSearchControl} filters={wordRetestFilters}
            actions={<>
              <div className="flex min-w-0 items-center justify-end gap-1 sm:gap-2">
                {listReadFeedback ?? (selectedWordRetests.length > 0 ? (
                  <DataTableSelectionActions count={selectedWordRetests.length} label="선택한 단어 재시험 작업" disabled={saving}
                    onClear={() => { clearWordRetestSelection(); taskSearchInputRef.current?.focus({ preventScroll: true }) }}>
                    <Button type="button" variant="destructive-ghost" size="sm" disabled={saving} onClick={() => requestRemoveWordRetests(selectedWordRetests)}>
                      <Trash2 aria-hidden="true" className="size-4" />선택 삭제
                    </Button>
                  </DataTableSelectionActions>
                ) : showClosedToggle && <Button type="button" variant="outline" size="sm" aria-pressed={showClosed} onClick={() => setShowClosed((value) => !value)}>
                  <Check aria-hidden="true" className="size-4" />{showClosed ? "완료 숨김" : "완료 보기"}
                </Button>)}
              </div>
              {/* Keep overlay owners/triggers mounted through selection and reads. */}
              {wordRetestColumnSettingsControl}
              <WordRetestManualDialog open={wordRetestManualOpen} onOpenChange={setWordRetestManualOpen} />
              {!listReadFeedback && selectedWordRetests.length === 0 && showToolbarCreate && <Button type="button" size="sm" onClick={() => openCreate(scopedTaskType)} disabled={createActionDisabled}>
                <Plus aria-hidden="true" className="size-4" />{getWorkspaceCreateActionLabel(workspace, workspaceLabel)}
              </Button>}
            </>} />
        ) : !isRegistrationList && showSearch ? <DataTableCommandRow reserveActions={false} search={workspaceSearchControl} /> : null}


        {isTodoWorkspace && (
          <div className="grid gap-2">
            <TodoTeamFilterBar
              options={todoFilterOptions}
              requestedByFilter={requestedByFilter}
              requestedTeamFilter={requestedTeamFilter}
              assigneeFilter={assigneeFilter}
              assigneeTeamFilter={assigneeTeamFilter}
              onRequestedByChange={setRequestedByFilter}
              onRequestedTeamChange={setRequestedTeamFilter}
              onAssigneeChange={setAssigneeFilter}
              onAssigneeTeamChange={setAssigneeTeamFilter}
              onFilterOpen={() => void ensureTaskOptions()}
            />
          </div>
        )}

        {data && !data.schemaReady && (
          <div role="alert" className="flex flex-col gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200 sm:flex-row sm:items-center sm:justify-between">
            <span>{data?.error || "할 일 DB 마이그레이션을 적용하세요."}</span>
            <Button type="button" variant="outline" size="sm" onClick={() => void reload(true)} disabled={loading}>
              <RefreshCw className={loading ? "size-4 animate-spin" : "size-4"} aria-hidden="true" />
              다시 시도
            </Button>
          </div>
        )}
        {notice && !detailOpen && registrationApplicationHost.kind === "closed" && (
          <div role="status" aria-live="polite" className="flex flex-col gap-2 rounded-md border border-primary/25 bg-primary/5 px-3 py-2 text-sm font-medium text-primary sm:flex-row sm:items-center sm:justify-between">
            <span>{notice}</span>
            {statusUndo && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => void undoStatusChange()}
                disabled={saving}
                aria-label={`${statusUndo.title} 진행상태 변경 되돌리기`}
                className="h-7 w-full px-2 sm:w-auto"
              >
                되돌리기
              </Button>
            )}
          </div>
        )}
        {message && !formOpen && !detailOpen && registrationApplicationHost.kind === "closed" && <div role="alert" className="rounded-md border border-destructive/30 px-3 py-2 text-sm whitespace-pre-line text-destructive">{message}</div>}
        {isRegistrationWorkspace && registrationObservationRuntimeError ? (
          <div role="alert" className="rounded-md border border-destructive/30 px-3 py-2 text-sm whitespace-pre-line text-destructive">
            {registrationObservationRuntimeError}
          </div>
        ) : null}

        {completedLabels?.failed && completedLabels.request === completedClassRequest ? (
          <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
            수업명을 불러오지 못했습니다.
            <Button variant="outline" size="form" onClick={() => {
              workspaceRef.current?.querySelector<HTMLInputElement>('input[type="search"]')?.focus()
              setClassRetry(attempt => attempt + 1)
            }}>수업명 다시 불러오기</Button>
          </div>
        ) : null}


        {!isWordRetestWorkspace && !isRegistrationList && numberedPage.error ? <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
          목록을 불러오지 못했습니다.{numberedPage.scope !== null && !staleOperationQueue ? ` 이전 조회 결과: ${acceptedCriteriaLabel}` : ""}
          <Button variant="outline" size="sm" disabled={numberedPage.loading} onClick={() => { workspaceRef.current?.querySelector<HTMLInputElement>('input[type="search"]')?.focus(); void retryNumberedListAndStats() }}>다시 시도</Button>
        </div> : !isWordRetestWorkspace && !usesStableListLoading && numberedPage.loading && numberedPage.scope !== null && !staleOperationQueue ? <div role="status" className="text-sm text-muted-foreground">목록을 갱신하는 중입니다. 이전 조회 결과: {acceptedCriteriaLabel}</div> : (registrationListCountMismatch || consultationStatsFailed) && registrationMode === "list" ? <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
          {consultationStatsFailed ? "상담 건수를 불러오지 못했습니다." : "목록과 집계 건수가 일치하지 않습니다. 다시 조회해 주세요."}
          <Button variant="outline" size="form" onClick={() => {
            workspaceRef.current?.querySelector<HTMLInputElement>('input[type="search"]')?.focus()
            clearOpsTaskPageStatsCache()
            void reload()
          }}>다시 조회</Button>
        </div> : null}

        {(isWithdrawalWorkspace || isTransferWorkspace) && <span role="status" className="sr-only" data-ops-list-read-status="">
          {listReadPending ? numberedPage.scope !== null && !staleOperationQueue
            ? `목록을 불러오고 있습니다. 이전 조회 결과: ${acceptedCriteriaLabel}`
            : "목록을 불러오고 있습니다." : ""}
        </span>}
	        {showRegistrationListSkeleton ? <RegistrationListLoading /> : loading && !isRegistrationWorkspace && !isWithdrawalWorkspace && !isTransferWorkspace ? (
            <TaskListSkeleton showType={!isTodoWorkspace} />
	        ) : (shouldHideEmptySurface || hideUnconfirmedRegistrationEmpty) && !isTransferWorkspace && !isWithdrawalWorkspace ? null : isRegistrationWorkspace ? (
            registrationMode === "calendar" ? (
              <RegistrationAppointmentCalendar
                refreshToken={`${registrationFixtureRevision}:${registrationCalendarRefreshToken}`}
                kindFilter={registrationCalendarKind}
                observationRuntimeVersion={registrationObservationRuntime.runtimeVersion}
                onKindCountsChange={setRegistrationCalendarKindCounts}
                onOpenAppointment={openRegistrationCalendarItem}
              />
            ) : (
	            <RegistrationCaseList
                embedded
	              key={registrationView}
	              items={displayedRegistrationCaseItems}
                activeView={displayedRegistrationCaseItems[0]?.viewKey ?? registrationView}
	              viewerId={registrationViewerId}
	              viewerRole={registrationViewerRole}
	              classes={displayCompletedClassLabels ? acceptedCompletedLabels : classes}
                completedClassesPending={completedClassesPending}
	              textbooks={textbooks}
                loadClassLabels={canReadLinkedLabels ? loadRegistrationLinkedClassLabels : undefined}
                loadTextbooks={canReadLinkedLabels ? loadRegistrationLinkedTextbooks : undefined}
                labelRevision={supplementRevision}
	              loading={loading && displayedRegistrationCaseItems.length === 0}
	              disabled={saving}
	              onOpen={(taskId, trackId) => void openRegistrationTrack(taskId, trackId)}
                onOpenCase={(taskId) => void openRegistrationCase(taskId)}
                onRememberRow={operationalReadOnly ? (taskId, row) => {
                  registrationRowFocus.remember(taskId, row, {
                    pathname: window.location.pathname, viewerId: currentUserId,
                  })
                } : undefined}
	              onEdit={(taskId, trackId) => void editRegistrationTrack(taskId, trackId)}
	              canDelete={(item) => canDeleteTask(item.task)}
	              onDelete={(item) => requestRemoveTask(item.task)}
                onPreload={handlePreloadRegistrationApplication}
	              emptyLabel={registrationEmptyLabel}
                emptyAction={isRegistrationConsultationViewKey(registrationView)
                  && registrationConsultationOwnerScope === "mine"
                  && (registrationConsultationScopeCounts?.all ?? 0) > 0 ? (
                    <Button type="button" variant="outline" size="sm" onClick={() => syncRegistrationConsultationOwnerScope("all")}>전체 상담 보기</Button>
                  ) : undefined}
	            />
            )
	        ) : isWithdrawalWorkspace ? (
	          <WithdrawalDataTable
              commonReadOnly={operationalReadOnly}
	            key={`withdrawal:${navigationRestore.key}`}
	            initialControls={operationTablePageControls}
              showHistoryPeriod={withdrawalView === "closed"}
	            tasks={visibleTasks}
	            todayKey={todayKey}
	            loading={loading}
                readError={Boolean(numberedPage.error)}
	            onOpen={openDetail}
	            onEdit={openEdit}
	            onStatusChange={(task, status) => void changeStatus(task, status)}
	            onChecklistChange={(task, field, checked) => void updateWithdrawalChecklist(task, field, checked)}
	            canManageWorkflow={canManageWithdrawalWorkflow}
	            statusActionDisabled={saving}
	            onCreate={() => openCreate(scopedTaskType)}
	            emptyLabel={emptyTaskLabel}
	            emptyActionLabel={emptyActionLabel}
	            showEmptyAction={false}
	            completionBlockersByTaskId={visibleCompletionBlockersByTaskId}
	            serverPaged={Boolean(numberedServerPage)}
	            serverFilterOptions={operationFilterOptions}
              statsFeedback={operationStatsFeedback}
              toolbarActions={operationalToolbarActions}
              searchRef={operationSearchRef}
	            onFilterOpen={() => void ensureTaskOptions()}
	            onPageControlsChange={setOperationTablePageControls}
	          />
	        ) : isTransferWorkspace ? (
	          <TransferDataTable
              commonReadOnly={operationalReadOnly}
	            key={`transfer:${navigationRestore.key}`}
	            initialControls={operationTablePageControls}
              showHistoryPeriod={withdrawalView === "closed"}
	            tasks={visibleTasks}
	            todayKey={todayKey}
	            loading={loading}
                readError={Boolean(numberedPage.error)}
	            onOpen={openDetail}
	            onEdit={openEdit}
	            onStatusChange={(task, status) => void changeStatus(task, status)}
	            onChecklistChange={(task, field, checked) => void updateTransferChecklist(task, field, checked)}
	            canManageWorkflow={canManageTransferWorkflow}
	            statusActionDisabled={saving}
	            onCreate={() => openCreate(scopedTaskType)}
	            emptyLabel={emptyTaskLabel}
	            emptyActionLabel={emptyActionLabel}
	            showEmptyAction={false}
	            completionBlockersByTaskId={visibleCompletionBlockersByTaskId}
	            serverPaged={Boolean(numberedServerPage)}
	            serverFilterOptions={operationFilterOptions}
              statsFeedback={operationStatsFeedback}
              toolbarActions={operationalToolbarActions}
              searchRef={operationSearchRef}
	            onFilterOpen={() => void ensureTaskOptions()}
	            onPageControlsChange={setOperationTablePageControls}
	          />
	        ) : isWordRetestWorkspace && numberedPage.error && visibleTasks.length === 0 ? null : isWordRetestWorkspace ? (
		          <WordRetestTaskList
                isColumnVisible={isWordRetestColumnVisible}
	            key={`word_retest:${navigationRestore.key}`}
	            initialSort={wordRetestTablePageSort}
	            tasks={visibleTasks}
	            mode={wordRetestMode}
		            onOpen={handleWordRetestOpen}
		            onEdit={handleWordRetestEdit}
                onExpectedQuickEdit={handleWordRetestExpectedQuickEdit}
                teachers={data?.teachers || EMPTY_TEACHER_OPTIONS}
                showTeacherAccountWarning={wordRetestViewerRole === "admin" || wordRetestViewerRole === "staff"}
	            onStatusChange={handleWordRetestStatusChange}
	            onComplete={handleWordRetestCompletion}
	            onRetry={handleWordRetestRetry}
	            scoreDrafts={wordRetestScoreDrafts}
	            onScoreDraftChange={updateWordRetestScoreDraft}
	            onScoreSave={handleWordRetestScoreSave}
	            statusActionDisabled={saving}
	            selectedTaskIds={wordRetestSelectedTaskIds}
	            canSelectTask={canDeleteTask}
	            onSelectTask={toggleWordRetestSelection}
	            onSelectAll={toggleAllVisibleWordRetests}
	            onCreate={() => openCreate(scopedTaskType)}
	            emptyLabel={emptyTaskLabel}
	            emptyActionLabel={emptyActionLabel}
	            showEmptyAction={showEmptyCreate}
	            completionBlockersByTaskId={visibleCompletionBlockersByTaskId}
	            serverPaged={Boolean(numberedServerPage)}
	            onPageSortChange={setWordRetestTablePageSort}
	          />
	        ) : !isTodoWorkspace && view === "calendar" ? (
	          <CalendarList
            items={calendarItems}
            tasks={visibleTasks}
            todayKey={todayKey}
            onOpen={openDetail}
            onEdit={openEdit}
            onStatusChange={(task, status) => void changeStatus(task, status)}
            onRegistrationPipelineAdvance={(task, pipelineStatus) => void changeRegistrationPipeline(task, pipelineStatus)}
            statusActionDisabled={saving}
            onCreate={isTodoWorkspace ? focusQuickAdd : () => openCreate(scopedTaskType)}
            emptyLabel={emptyCalendarLabel}
            emptyActionLabel={emptyActionLabel}
            showEmptyAction={isTodoWorkspace ? false : showEmptyCreate}
            completionBlockersByTaskId={visibleCompletionBlockersByTaskId}
          />
        ) : !isTodoWorkspace && view === "status" ? (
          <GroupedTaskList
            groups={groupOpsTasksByStatus(visibleTasks).filter((group) => group.tasks.length > 0)}
            todayKey={todayKey}
            onOpen={openDetail}
            onEdit={openEdit}
            onStatusChange={(task, status) => void changeStatus(task, status)}
            onRegistrationPipelineAdvance={(task, pipelineStatus) => void changeRegistrationPipeline(task, pipelineStatus)}
            statusActionDisabled={saving}
            onCreate={() => openCreate(scopedTaskType)}
            emptyLabel={emptyTaskLabel}
            emptyActionLabel={emptyActionLabel}
            showEmptyAction={showEmptyCreate}
            showType={false}
            completionBlockersByTaskId={visibleCompletionBlockersByTaskId}
          />
        ) : !isTodoWorkspace && view === "assignee" ? (
          <GroupedTaskList
            groups={groupOpsTasksByAssignee(visibleTasks)}
            todayKey={todayKey}
            onOpen={openDetail}
            onEdit={openEdit}
            onStatusChange={(task, status) => void changeStatus(task, status)}
            onRegistrationPipelineAdvance={(task, pipelineStatus) => void changeRegistrationPipeline(task, pipelineStatus)}
            statusActionDisabled={saving}
            onCreate={() => openCreate(scopedTaskType)}
            emptyLabel={emptyTaskLabel}
            emptyActionLabel={emptyActionLabel}
            showEmptyAction={showEmptyCreate}
            showType={false}
            completionBlockersByTaskId={visibleCompletionBlockersByTaskId}
          />
        ) : (
          <TaskList
            tasks={visibleTasks}
            todayKey={todayKey}
            onOpen={openDetail}
            onEdit={openEdit}
            onStatusChange={(task, status) => void changeStatus(task, status)}
            onRegistrationPipelineAdvance={(task, pipelineStatus) => void changeRegistrationPipeline(task, pipelineStatus)}
            statusActionDisabled={saving}
            onCreate={isTodoWorkspace ? focusQuickAdd : () => openCreate(scopedTaskType)}
            emptyLabel={emptyTaskLabel}
            emptyActionLabel={emptyActionLabel}
            showEmptyAction={showEmptyCreate}
            showType={false}
            sortKey={todoSort}
            onSortChange={syncTodoSort}
            completionBlockersByTaskId={visibleCompletionBlockersByTaskId}
          />
        )}
        {!(isRegistrationWorkspace && registrationMode === "calendar") && !(isRegistrationList && registrationScopeUnaccepted) ? (
          <div className={isRegistrationList ? cn(DATA_TABLE_PAGER_CLASS_NAME, "sm:flex-col sm:items-stretch") : "grid gap-2 border-t pt-3"}>

            <DataTablePagination
              page={listNumberedPage.page}
              pageSize={listNumberedPage.pageSize}
              totalCount={isTerminalOpsTaskPage(taskPageFilters) ? null : listNumberedPage.totalCount}
              hasNextPage={isTerminalOpsTaskPage(taskPageFilters)
                ? fixtureNumberedPage ? fixtureNumberedPage.page * fixtureNumberedPage.pageSize < fixtureNumberedPage.totalCount
                  : numberedPage.scope === numberedPage.requestedScope ? listNumberedPage.hasNextPage ?? null : null
                : undefined}
              loading={numberedPage.loading}
              onPageChange={(page) => {
                if (hasUnsavedDialogInput) {
                  if (registrationApplicationHost.kind !== "closed") requestRegistrationApplicationClose()
                  else closeForm()
                  return
                }
                if (numberedServerPage) void numberedPage.goToPage(page)
                else setFixturePage(page)
              }}
              onPageSizeChange={(size) => {
                if (hasUnsavedDialogInput) {
                  if (registrationApplicationHost.kind !== "closed") requestRegistrationApplicationClose()
                  else closeForm()
                  return
                }
                if (numberedServerPage) numberedPage.setPageSizePreference(size)
                else fixturePageSize.setPreference(size)
              }}
            />
          </div>
        ) : null}
        </WorkspaceTabsPanel>
      </div>
      {registrationApplicationHost.kind === "closed" ? (
      <Dialog open={workspaceDataBelongsToCurrentViewer && formOpen} onOpenChange={handleFormOpenChange}>
        <ScrollableDialogContent
          title={formDialogTitle}
          description="운영 업무를 입력하고 저장합니다."
          footer={(
            <div className="flex flex-wrap items-center justify-end gap-2">
              {!isEditingLockedCompletedTask && formCompletionBlockers.length > 0 && formCompletionIntent?.kind !== "word_retest_retry" && (
                (() => {
                  const firstBlocker = formCompletionBlockers[0]
                  return (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => focusRegistrationFormSection(firstBlocker)}
                      aria-label={`${getCompletionBlockerActionLabel(formCompletionBlockers)} 바로 입력`}
                      className="min-h-11 flex-1 sm:min-h-9 sm:flex-none"
                    >
                      {getCompletionBlockerActionLabel(formCompletionBlockers)}
                    </Button>
                  )
                })()
              )}
	              {shouldShowFormDetailTabs && (
                <div className="flex w-full items-center gap-2 sm:mr-auto sm:w-auto">
                  {previousFormDetailStep && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setFormDetailStep(previousFormDetailStep.key)}
                      aria-label="이전 단계"
                      className={`min-w-0 flex-1 sm:flex-none ${form.type === "registration" ? "h-auto min-h-9 whitespace-normal" : ""}`}
                    >
                      <ChevronLeft className="size-4" />
                      <span className={form.type === "registration" ? "break-words text-center leading-tight" : "truncate"}>{previousFormStepLabel}</span>
                    </Button>
                  )}
                  {nextFormDetailStep && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setFormDetailStep(nextFormDetailStep.key)}
                      aria-label="다음 단계"
                      className={`min-w-0 flex-1 sm:flex-none ${form.type === "registration" ? "h-auto min-h-9 whitespace-normal" : ""}`}
                    >
                      <span className={form.type === "registration" ? "break-words text-center leading-tight" : "truncate"}>{nextFormStepLabel}</span>
                      <ChevronRight className="size-4" />
                    </Button>
                  )}
                </div>
              )}
              {!registrationCreateApplicationRendered && (
                <Button type="button" variant="outline" onClick={closeForm} className="min-h-11 flex-1 sm:min-h-9 sm:flex-none">
                  {formCloseLabel}
                </Button>
              )}
	              {!isEditingLockedCompletedTask && (
	                <Button type="submit" form={taskFormId} disabled={saving || formDateTimePartial || (!canSubmitCurrentForm && form.type !== "registration")} className="min-h-11 flex-1 sm:min-h-9 sm:flex-none">
	                  {saving
                      ? "저장 중"
                      : wordRetestEditMode === "expected_only"
                        ? "응시예정일시 저장"
                        : getFormCompletionIntentSubmitLabel(formCompletionIntent, form.type, Boolean(editingTask))}
	                </Button>
	              )}
            </div>
          )}
          className={cn("z-[80]", form.type === "transfer" ? "sm:max-w-5xl xl:max-w-6xl" : form.type === "registration" ? "sm:max-w-4xl" : isTemplateForm ? "sm:max-w-3xl" : "sm:max-w-2xl")}
          closeButtonLabel={formCloseLabel}
          onCloseAutoFocus={(event) => {
            const opener = formOpenerRef.current
            formOpenerRef.current = null
            if (!opener || opener.pathname !== window.location.pathname) return
            const element = opener.element
            if (element.isConnected && !element.matches(':disabled, [aria-disabled="true"]') && !element.closest('[hidden], [inert]') && element.getClientRects().length > 0) {
              event.preventDefault()
              element.focus({ preventScroll: true })
            }
          }}
          onCloseButtonClick={closeForm}
          showCloseButton={!registrationCreateApplicationRendered}
        >
          <form id={taskFormId} onSubmit={submitForm} className="grid min-w-0 gap-3">
            {form.type === "registration" && registrationOptionsLoading && (
              <div role="status" aria-live="polite" className="rounded-md border bg-muted/35 px-3 py-2 text-sm text-muted-foreground">
                상담 책임자·수업·교재 선택 정보를 불러오는 중입니다.
              </div>
            )}
            {form.type === "registration" && registrationOptionsError && (
              <div role="alert" className="flex flex-col gap-2 rounded-md border border-destructive/30 px-3 py-2 text-sm text-destructive sm:flex-row sm:items-center sm:justify-between">
                <span>{registrationOptionsError}</span>
                <Button type="button" variant="outline" size="sm" onClick={() => void ensureRegistrationOptions()}>
                  다시 불러오기
                </Button>
              </div>
            )}
            {message && !isTemplateForm && (
              <div role="alert" className="rounded-md border border-destructive/30 px-3 py-2 text-sm whitespace-pre-line text-destructive">
                {message}
              </div>
            )}
            {!isTemplateForm && (
              <>
                <div className="grid gap-3 pt-1 md:grid-cols-[160px_minmax(0,1fr)]">
                  <PrioritySelectField value={form.priority || "normal"} onChange={(value) => updateForm("priority", value)} />
                  <TextField
                    label="제목"
                    value={form.title}
                    placeholder="무엇을 해야 하나요?"
                    autoFocus={!editingTask}
                    onChange={(value) => updateForm("title", value)}
                  />
                </div>

                <div className="grid gap-3 md:grid-cols-2">
                  <TeamSelectField label="담당팀" value={form.assigneeTeam || ""} options={TODO_TEAM_OPTIONS} onChange={handleAssigneeTeamChange} />
                  <ProfileSelect
                    value={form.assigneeId || ""}
                    profiles={assigneeProfileOptions}
                    onChange={handleAssigneeChange}
                  />
                </div>

                <div className="grid gap-3 md:grid-cols-2">
                  <DateField
                    label="시작일"
                    value={dateInputValue(form.startAt)}
                    onChange={(value) => updateForm("startAt", value)}
                    onClear={() => updateForm("startAt", "")}
                    clearLabel="시작일 지우기"
                  />
                  <DateField
                    label="마감일"
                    value={dateInputValue(form.dueAt)}
                    onChange={(value) => updateForm("dueAt", value)}
                    onClear={() => updateForm("dueAt", "")}
                    clearLabel="마감일 지우기"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2 rounded-md bg-muted/45 px-3 py-2">
                  {currentUserId && (
                    <Button
                      type="button"
                      variant={form.assigneeId === currentUserId ? "default" : "outline"}
                      size="sm"
                      onClick={() => handleAssigneeChange(currentUserId)}
                    >
                      <UserRound className="size-4" />
                      나에게
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant={dateInputValue(form.startAt) === dateInputValue(dueTodayValue) ? "default" : "outline"}
                    size="sm"
                    onClick={() => updateForm("startAt", toDateKey(dueTodayValue))}
                  >
                    <CalendarDays className="size-4" />
                    오늘 시작
                  </Button>
                  <Button
                    type="button"
                    variant={dateInputValue(form.dueAt) === dateInputValue(dueTodayValue) ? "default" : "outline"}
                    size="sm"
                    onClick={() => updateForm("dueAt", toDateKey(dueTodayValue))}
                  >
                    <CalendarDays className="size-4" />
                    오늘 마감
                  </Button>
                  <Button
                    type="button"
                    variant={dateInputValue(form.dueAt) === dateInputValue(dueTomorrowValue) ? "default" : "outline"}
                    size="sm"
                    onClick={() => updateForm("dueAt", toDateKey(dueTomorrowValue))}
                  >
                    <CalendarDays className="size-4" />
                    내일 마감
                  </Button>
                </div>

                <label htmlFor={formMemoId} className="grid gap-1.5 text-sm font-medium">
                  <span>메모</span>
                  <Textarea
                    id={formMemoId}
                    value={form.memo || ""}
                    onChange={(event) => updateForm("memo", event.target.value)}
                    placeholder="메모"
                    className="min-h-20 resize-y"
                  />
                </label>

                <div className="grid gap-3 border-t pt-3 md:grid-cols-3">
                  <ReadonlyInfoField label="요청팀" value={formRequestedTeamLabel} />
                  <ReadonlyInfoField label="요청자" value={formRequestedByLabel} />
                  <ReadonlyInfoField label="요청일시" value={formRequestedAtLabel} />
                </div>
              </>
            )}

	            {isWordRetestForm && (
	              <section className="grid gap-4 rounded-lg border p-3">
	                {message && (
	                  <div role="alert" className="rounded-md border border-destructive/30 whitespace-pre-line bg-background px-3 py-2 text-sm text-destructive">
	                    <span>{message}</span>
	                    {!isEditingLockedCompletedTask && formCompletionBlockers.length > 0 && (
	                      <span className="mt-2 flex flex-wrap gap-1">
	                        {formCompletionBlockers.map((blocker) => (
	                          <button
	                            key={blocker}
	                            type="button"
	                            onClick={() => setFormDetailStep(getCompletionBlockerFormStep(form.type, [blocker]) || activeFormDetailStep)}
	                            aria-label={`${blocker} ${getCompletionBlockerNeedLabel(blocker)} 입력 위치로 이동`}
	                            className="inline-flex min-h-7 items-center rounded-full border border-destructive/25 bg-background px-2 py-0.5 text-[11px] font-medium text-destructive hover:bg-destructive/10"
	                          >
	                            {blocker} {getCompletionBlockerNeedLabel(blocker)}
	                          </button>
	                        ))}
	                      </span>
	                    )}
	                  </div>
                )}
                {wordRetestEditMode === "expected_only" && editingTask ? (
                  <div data-word-retest-edit-mode="expected_only" data-word-retest-edit-intent={wordRetestEditIntent} className="grid gap-4">
                    <div className="grid gap-2 rounded-md bg-muted/35 p-3 text-sm md:grid-cols-2">
                      <ReadonlyInfoField label="담당선생님" value={getWordRetestTeacherLabel(editingTask)} />
                      <ReadonlyInfoField label="학생" value={getWordRetestStudentLabel(editingTask)} />
                      <ReadonlyInfoField label="수업" value={getWordRetestClassLabel(editingTask)} />
                      <ReadonlyInfoField label="본시험일" value={dateOnlyLabel(editingTask.wordRetest?.testAt || "")} />
                    </div>
                    <WordRetestExpectedAtField
                      value={form.wordRetest?.expectedRetestAt || ""}
                      onChange={(value) => updateWordRetest("expectedRetestAt", value)}
                      error={expectedRetestDraft.isPartial ? "날짜와 시간을 모두 선택해 주세요." : ""}
                      dateTriggerRef={expectedRetestDateTriggerRef}
                      onDraftStateChange={setExpectedRetestDraft}
                    />
                  </div>
                ) : (
                  <>
	                <TypeSpecificFields
	                  step="word_retest_basic"
	                  form={form}
	                  formCompletionIntent={formCompletionIntent}
		                  wordRetestStudentIds={wordRetestStudentIds}
		                  onWordRetestStudentIdsChange={setWordRetestStudentIds}
                      expectedRetestDateTriggerRef={expectedRetestDateTriggerRef}
                      onExpectedRetestDraftStateChange={setExpectedRetestDraft}
                      expectedRetestDraftError={expectedRetestDraft.isPartial ? "날짜와 시간을 모두 선택해 주세요." : ""}
	                  students={data?.students || EMPTY_STUDENT_OPTIONS}
	                  classes={data?.classes || EMPTY_CLASS_OPTIONS}
	                  teachers={data?.teachers || EMPTY_TEACHER_OPTIONS}
	                  textbooks={data?.textbooks || EMPTY_TEXTBOOK_OPTIONS}
	                  updateForm={updateForm}
	                  updateFormPatch={updateFormPatch}
	                  updateRegistration={updateRegistration}
	                  updateWithdrawal={updateWithdrawal}
	                  updateTransfer={updateTransfer}
	                  updateWordRetest={updateWordRetest}
	                />
	                <TypeSpecificFields
	                  step="word_retest_scope"
	                  form={form}
	                  formCompletionIntent={formCompletionIntent}
		                  wordRetestStudentIds={wordRetestStudentIds}
		                  onWordRetestStudentIdsChange={setWordRetestStudentIds}
                      expectedRetestDateTriggerRef={expectedRetestDateTriggerRef}
                      onExpectedRetestDraftStateChange={setExpectedRetestDraft}
                      expectedRetestDraftError={expectedRetestDraft.isPartial ? "날짜와 시간을 모두 선택해 주세요." : ""}
	                  students={data?.students || EMPTY_STUDENT_OPTIONS}
	                  classes={data?.classes || EMPTY_CLASS_OPTIONS}
	                  teachers={data?.teachers || EMPTY_TEACHER_OPTIONS}
	                  textbooks={data?.textbooks || EMPTY_TEXTBOOK_OPTIONS}
	                  updateForm={updateForm}
	                  updateFormPatch={updateFormPatch}
	                  updateRegistration={updateRegistration}
	                  updateWithdrawal={updateWithdrawal}
	                  updateTransfer={updateTransfer}
	                  updateWordRetest={updateWordRetest}
	                />
			                {editingTask && formCompletionIntent?.kind !== "word_retest_retry" && (
		                  <section className="grid gap-3 rounded-lg border bg-muted/20 p-3">
	                    <div className="flex items-center justify-between gap-2">
	                      <h3 className="text-sm font-semibold">점수</h3>
	                    </div>
	                    <TypeSpecificFields
	                      step="word_retest_scores"
	                      form={form}
	                      formCompletionIntent={formCompletionIntent}
		                      wordRetestStudentIds={wordRetestStudentIds}
		                      onWordRetestStudentIdsChange={setWordRetestStudentIds}
                          expectedRetestDateTriggerRef={expectedRetestDateTriggerRef}
                          onExpectedRetestDraftStateChange={setExpectedRetestDraft}
                          expectedRetestDraftError={expectedRetestDraft.isPartial ? "날짜와 시간을 모두 선택해 주세요." : ""}
	                      students={data?.students || EMPTY_STUDENT_OPTIONS}
	                      classes={data?.classes || EMPTY_CLASS_OPTIONS}
	                      teachers={data?.teachers || EMPTY_TEACHER_OPTIONS}
	                      textbooks={data?.textbooks || EMPTY_TEXTBOOK_OPTIONS}
	                      updateForm={updateForm}
	                      updateFormPatch={updateFormPatch}
	                      updateRegistration={updateRegistration}
	                      updateWithdrawal={updateWithdrawal}
	                      updateTransfer={updateTransfer}
	                      updateWordRetest={updateWordRetest}
	                    />
			                  </section>
			                )}
                  </>
                )}
		              </section>
	            )}

            {isTemplateForm && !isWordRetestForm && formDetailTabs.length > 0 && (
              <section className={form.type === "withdrawal" || form.type === "transfer" || form.type === "registration" ? "grid gap-3" : "grid gap-3 rounded-lg border p-3"}>
	                {shouldShowFormDetailTabs && formStepProgressLabel && (
	                  <div className="flex items-center justify-between gap-2 px-1 text-xs font-medium text-muted-foreground">
                    <span>{getTaskTypeLabel(form.type)}</span>
                    <span>{formStepProgressLabel}</span>
                  </div>
                )}
                {shouldShowFormDetailTabs && (
                  <div
                    className={`${HORIZONTAL_MUTED_CHIP_BAR_CLASS} items-center`}
                    role="group"
                    aria-label={`${getTaskTypeLabel(form.type)} 입력 단계 ${formStepProgressLabel}`}
                  >
	                    {formDetailTabs.map((tab) => (
	                      <button
                        key={tab.key}
                        type="button"
                        aria-pressed={activeFormDetailStep === tab.key}
                        onClick={() => setFormDetailStep(tab.key)}
                        className={[
                          "shrink-0 rounded-[7px] px-3 py-1.5 text-sm font-medium transition-colors motion-reduce:transition-none",
                          activeFormDetailStep === tab.key
                            ? "bg-background text-foreground shadow-2xs ring-1 ring-border/60 dark:bg-card"
                            : "text-muted-foreground hover:text-foreground",
                        ].join(" ")}
                      >
                          {tab.label}
                        </button>
                      ))}
                  </div>
                )}
                {message && (
                  <div role="alert" className="rounded-md border border-destructive/30 whitespace-pre-line bg-background px-3 py-2 text-sm text-destructive">
                    <span>{message}</span>
                    {!isEditingLockedCompletedTask && formCompletionBlockers.length > 0 && (
                      <span className="mt-2 flex flex-wrap gap-1">
                        {formCompletionBlockers.map((blocker) => (
                          <button
                            key={blocker}
                            type="button"
                            onClick={() => focusRegistrationFormSection(blocker)}
                            aria-label={`${blocker} ${getCompletionBlockerNeedLabel(blocker)} 입력 단계로 이동`}
                            className="inline-flex min-h-7 items-center rounded-full border border-destructive/25 bg-background px-2 py-0.5 text-[11px] font-medium text-destructive hover:bg-destructive/10"
                          >
                            {blocker} {getCompletionBlockerNeedLabel(blocker)}
                          </button>
                        ))}
                      </span>
                    )}
                  </div>
                )}
	                <TypeSpecificFields
	                  step={activeFormDetailStep}
	                  form={form}
	                  formCompletionIntent={formCompletionIntent}
	                  students={data?.students || EMPTY_STUDENT_OPTIONS}
                  classes={data?.classes || EMPTY_CLASS_OPTIONS}
                  teachers={data?.teachers || EMPTY_TEACHER_OPTIONS}
                  textbooks={data?.textbooks || EMPTY_TEXTBOOK_OPTIONS}
                  updateForm={updateForm}
                  updateFormPatch={updateFormPatch}
                  updateRegistration={updateRegistration}
                  registrationPersistence={registrationPersistence}
                  registrationInitialWorkflowDraft={registrationInitialWorkflowDraft}
                  registrationResolvedDirectorIds={registrationResolvedDirectorIds}
                  registrationDirectorOptionsBySubject={registrationDirectorOptionsBySubject}
                  registrationSubjectCapabilities={registrationSubjectCapabilities}
                  registrationSubjectCapabilityError={registrationSubjectCapabilityError}
                  onRegistrationInitialWorkflowChange={setRegistrationInitialWorkflowDraft}
                  registrationCloseAction={(
                    <Button type="button" variant="ghost" size="icon" onClick={closeForm} aria-label={formCloseLabel}>
                      <X className="size-4" />
                    </Button>
                  )}
                  registrationDisabled={saving}
                  onInquiryPartialChange={setFormDateTimePartial}
                  registrationCreateApplicationRendered={registrationCreateApplicationRendered}
                  schools={registrationOptionsDataRef.current?.schools || []}
                  schoolCatalogStatus={registrationOptionsLoading
                    ? "loading"
                    : registrationOptionsDataRef.current?.schoolCatalogStatus
                      || (registrationOptionsError ? "error" : "loading")}
                  schoolCatalogError={registrationOptionsDataRef.current?.schoolCatalogError || registrationOptionsError}
                  onRetrySchools={() => void retryRegistrationOptions()}
                  editingRegistration={Boolean(editingTask)}
                  updateWithdrawal={updateWithdrawal}
                  updateTransfer={updateTransfer}
                  updateWordRetest={updateWordRetest}
                />
              </section>
            )}

            {isTemplateForm && !isWordRetestForm && form.type !== "withdrawal" && form.type !== "transfer" && form.type !== "registration" && (
              <section className="grid gap-3 rounded-lg border bg-muted/20 p-3">
                <div className={showTemplateDueAt ? "grid gap-3 md:grid-cols-2" : "grid gap-3"}>
                  <ProfileSelect
                    label="담당자"
                    value={form.assigneeId || ""}
                    profiles={profiles}
                    onChange={(value) => updateForm("assigneeId", value)}
                  />
                  {showTemplateDueAt && (
                    <div className="grid min-w-0 gap-1.5 text-sm font-medium">
                      <span>{getDueAtDisplayLabel(form.type)}</span>
                      <DateTimePickerControl
                        ariaLabel={getDueAtDisplayLabel(form.type)}
                        value={toSeoulDateTimeDraft(form.dueAt)}
                        allowPartialValue
                        disabled={saving}
                        onDraftStateChange={({ isPartial }) => setFormDateTimePartial(isPartial)}
                        onChange={(value) => updateForm("dueAt", seoulDateTimeInputToIso(value))}
                      />
                    </div>
                  )}
                </div>
                {editingTask && (
                  <TextField
                    label="제목 직접 지정"
                    value={form.title}
                    placeholder="제목"
                    onChange={(value) => updateForm("title", value)}
                  />
                )}
              </section>
            )}
          </form>
        </ScrollableDialogContent>
      </Dialog>
      ) : null}

      <Dialog
        open={workspaceDataBelongsToCurrentViewer && confirmingFormClose}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) cancelFormCloseConfirmation()
        }}
      >
        <DialogContent layer="nested" className="sm:max-w-md" data-testid="ops-draft-navigation-confirm-dialog"
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            const opener = formCloseReturnFocusRef.current
            if (opener?.isConnected && !opener.matches(":disabled") && !opener.closest("[hidden], [inert]") && opener.getClientRects().length > 0) opener.focus({ preventScroll: true })
            if (!confirmRouteAfterCloseRef.current) return
            confirmRouteAfterCloseRef.current = false
            pendingRouteNavigationRef.current = false
            // Let this focus scope retire before the accepted route resumes.
            queueMicrotask(() => {
              if (pendingLocalNavigationRef.current) {
                pendingLocalNavigationRef.current = false
                workspaceNavigationGuard.confirmNavigation()
                return
              }
              acceptedRouteNavigationRef.current = true
              navigationBlockedRef.current = false
              wordRetestScoreBaselinesRef.current = {}
              setWordRetestScoreDrafts({})
              workspaceNavigationGuard.confirmNavigation()
              // Clear the accepted editor without rewriting the destination URL.
              if (registrationApplicationHost.kind !== "closed") closeRegistrationApplicationHost(false)
              else {
                setFormOpen(false)
                setFormCompletionIntent(null)
                registrationCreateAttemptRef.current = null
              }
            })
          }}>
          <DialogHeader>
            <DialogTitle>입력한 내용을 버릴까요?</DialogTitle>
            <DialogDescription className="sr-only">
              저장하지 않은 입력 내용 폐기를 확인합니다.
            </DialogDescription>
            <p className="text-sm text-muted-foreground">
              저장하지 않은 내용은 복구할 수 없습니다.
            </p>
          </DialogHeader>
          <DialogFooter className="flex-col-reverse gap-2 sm:flex-row">
            <Button type="button" variant="outline" onClick={cancelFormCloseConfirmation} disabled={saving}>
              계속 편집
            </Button>
            <Button type="button" variant="destructive" onClick={discardFormAndClose} disabled={saving}>
              변경사항 버리기
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {registrationApplicationHost.kind === "closed" ? (
      <Dialog open={workspaceDataBelongsToCurrentViewer && detailOpen} onOpenChange={handleDetailOpenChange}>
        <DialogContent
          restoreFocusToOpener={isTodoWorkspace || isWordRetestWorkspace}
          onCloseAutoFocus={(event) => restoreRegistrationRowFocus(event, "detail")}
          restoreFocusFallbackRef={taskSearchInputRef}
          showCloseButton={!canonicalRegistrationApplicationRendered}
          closeButtonLabel="닫기"
          className={[
            "max-h-[calc(100dvh-1rem)] scroll-pb-24 overflow-x-hidden overflow-y-auto overscroll-contain sm:max-h-[92vh]",
            selectedTaskFresh?.type === "general" ? "sm:max-w-2xl" : selectedTaskFresh?.type === "word_retest" ? "sm:max-w-3xl" : selectedTaskFresh?.type === "registration" || selectedTaskFresh?.type === "withdrawal" || selectedTaskFresh?.type === "transfer" ? "sm:max-w-3xl" : "sm:max-w-5xl",
          ].join(" ")}
        >
          {!canonicalRegistrationApplicationRendered ? (
            <DialogHeader className="border-b border-border/70 pb-3">
              <DialogTitle>{selectedTaskFresh?.title || "상세"}</DialogTitle>
              <DialogDescription className="sr-only">
                선택한 운영 업무의 처리 상태를 확인합니다.
              </DialogDescription>
            </DialogHeader>
          ) : null}
          {notice && (
            <div role="status" aria-live="polite" className="flex flex-col gap-2 rounded-md border border-primary/25 bg-primary/5 px-3 py-2 text-sm font-medium text-primary sm:flex-row sm:items-center sm:justify-between">
              <span>{notice}</span>
              {statusUndo && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => void undoStatusChange()}
                  disabled={saving}
                  aria-label={`${statusUndo.title} 진행상태 변경 되돌리기`}
                  className="h-7 w-full px-2 sm:w-auto"
                >
                  되돌리기
                </Button>
              )}
            </div>
          )}
          {message && (
            <div role="alert" className="rounded-md border border-destructive/30 px-3 py-2 text-sm whitespace-pre-line text-destructive">
              {message}
            </div>
          )}
          {selectedTaskFresh?.type === "general" && !generalTaskDetailReady && (
            selectedGeneralTaskRead?.kind === "failed" ? (
              <div role="alert" className="grid gap-2 rounded-md border border-destructive/30 px-3 py-2 text-sm text-destructive">
                <p>업무 상세를 불러오지 못했습니다.</p>
                <Button type="button" variant="outline" size="sm" className="w-full sm:w-auto sm:justify-self-start" onClick={() => void readGeneralTaskDetail(selectedTaskFresh.id)}>
                  다시 불러오기
                </Button>
              </div>
            ) : <p role="status" className="text-sm text-muted-foreground">업무 상세를 불러오는 중…</p>
          )}
          {selectedTaskFresh && (selectedTaskFresh.type !== "general" || generalTaskDetailReady) && (
            <div
              data-registration-application-dirty={registrationApplicationDirty ? "true" : "false"}
              className={selectedTaskFresh.type === "registration" || selectedTaskFresh.type === "withdrawal" || selectedTaskFresh.type === "transfer" ? "grid gap-4" : selectedTaskFresh.type === "general" || selectedTaskFresh.type === "word_retest" ? "grid gap-4" : "grid gap-4 lg:grid-cols-[1.15fr_0.85fr]"}
            >
              <div className={isProcessDetail || isRegistrationDetail ? "flex flex-col gap-3" : "flex flex-col gap-3 rounded-lg border p-4"}>
                {isTeacherReadOnlyTask(resolvedViewerRole, selectedTaskFresh.type) ? (
                  <OperationalCommonDetailPanel task={selectedTaskFresh} />
                ) : selectedTaskFresh.type === "general" ? (
                  <GeneralTaskDetailPanel task={selectedTaskFresh} />
                ) : selectedTaskFresh.type === "word_retest" ? (
                  <WordRetestDetailPanel
                    task={selectedTaskFresh}
                    teachers={data?.teachers || EMPTY_TEACHER_OPTIONS}
                    showTeacherAccountWarning={wordRetestViewerRole === "admin" || wordRetestViewerRole === "staff"}
                  />
                ) : selectedTaskFresh.type === "registration" ? (
                  registrationCaseDetail && isCanonicalRegistrationTrackDetail ? (
                    <RegistrationApplication
                      task={selectedTaskFresh}
                      detail={registrationCaseDetail}
                      focusTrackId={selectedRegistrationTrackId}
                      initialAppointmentId={selectedRegistrationAppointmentId}
                      viewerId={registrationViewerId}
                      viewerRole={registrationViewerRole}
                      observationRuntime={registrationObservationRuntime}
                      observationUnavailableMessage={registrationFixtureEnabled ? "이 미리보기에서는 청강 예약을 지원하지 않습니다." : undefined}
                      deepLinkedAttempt={registrationDeepLinkedAttempt}
                      onFocusTrack={handleSelectRegistrationTrack}
                      onRequestLocalNavigation={requestRegistrationLocalNavigation}
                      onAppointmentOpenChange={handleRegistrationAppointmentOpenChange}
                      onAppointmentSaved={() => setRegistrationCalendarRefreshToken((current) => current + 1)}
                      onReload={reloadRegistrationCaseDetail}
                      onWarning={setMessage}
                      onDirtyChange={setRegistrationApplicationDirty}
                      notificationToken={registrationNotificationSessionToken}
                      profiles={data?.profiles || EMPTY_PROFILE_OPTIONS}
                      directorOptions={data?.profiles || EMPTY_PROFILE_OPTIONS}
                      teacherOptions={data?.teachers || EMPTY_TEACHER_OPTIONS}
                      directorCatalogStatus={registrationOptionsLoading ? "loading" : registrationOptionsDataRef.current?.directorCatalogStatus || (registrationOptionsError ? "error" : "loading")}
                      subjectCapabilities={registrationSubjectCapabilities}
                      onRetryDirectorCatalog={retryRegistrationOptions}
                      schools={registrationOptionsDataRef.current?.schools || []}
                      schoolCatalogStatus={registrationOptionsLoading
                        ? "loading"
                        : registrationOptionsDataRef.current?.schoolCatalogStatus
                          || (registrationOptionsError ? "error" : "loading")}
                      schoolCatalogError={registrationOptionsDataRef.current?.schoolCatalogError || registrationOptionsError}
                      onRetrySchools={() => void retryRegistrationOptions()}
                      classOptions={data?.classes || EMPTY_CLASS_OPTIONS}
                      textbookOptions={data?.textbooks || EMPTY_TEXTBOOK_OPTIONS}
                      loadTextbooks={loadRegistrationBooks}
                      closeAction={registrationDetailCloseAction}
                      customerMessageClient={registrationFixtureEnabled
                        ? registrationFixtureCustomerMessageClientRef.current || registrationCustomerMessageClient
                        : registrationCustomerMessageClient}
                    />
                  ) : isCanonicalRegistrationTrackDetail ? (
                    registrationDetailLoadError ? (
                      <div role="alert" className="grid justify-items-center gap-3 rounded-md border border-destructive/30 px-3 py-10 text-center text-sm text-destructive">
                        <p>{registrationDetailLoadError}</p>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          aria-label="등록 상세 다시 시도"
                          onClick={() => {
                            if (selectedTaskFresh && selectedRegistrationTrackId) {
                              void openRegistrationTrack(selectedTaskFresh.id, selectedRegistrationTrackId)
                            } else if (selectedTaskFresh && selectedRegistrationAppointmentId) {
                              void openRegistrationAppointment(selectedTaskFresh.id, selectedRegistrationAppointmentId)
                            }
                          }}
                          disabled={saving}
                        >
                          다시 시도
                        </Button>
                      </div>
                    ) : (
                      <div role="status" aria-live="polite" className="rounded-md border px-3 py-10 text-center text-sm text-muted-foreground">
                        과목별 등록 상세를 불러오는 중입니다.
                      </div>
                    )
                  ) : (
                    <RegistrationDetailPanel task={selectedTaskFresh} selectedTrackId={selectedRegistrationTrackId} />
                  )
                ) : selectedTaskFresh.type === "withdrawal" ? (
                  <WithdrawalDetailPanel task={selectedTaskFresh} />
                ) : selectedTaskFresh.type === "transfer" ? (
                  <TransferDetailPanel task={selectedTaskFresh} />
                ) : (
                  <>
                    <div className="flex flex-wrap items-center gap-2">
                      <TaskTypeBadge type={selectedTaskFresh.type} />
                      {shouldShowDetailStatusBadge(selectedTaskFresh) && <TaskStatusBadge status={selectedTaskFresh.status} />}
                      <Badge variant="outline">{getTaskPriorityLabel(selectedTaskFresh.priority)}</Badge>
                      {selectedTaskFresh.campus && <Badge variant="secondary">{selectedTaskFresh.campus}</Badge>}
                      {selectedTaskFresh.subject && <Badge variant="secondary">{selectedTaskFresh.subject}</Badge>}
                    </div>
                    <dl className="grid gap-3 text-sm md:grid-cols-2">
                      {selectedTaskFresh.studentName && <Info label="학생" value={selectedTaskFresh.studentName} />}
                      {selectedTaskFresh.className && <Info label="수업" value={selectedTaskFresh.className} />}
                      {selectedTaskFresh.textbookTitle && <Info label="교재" value={selectedTaskFresh.textbookTitle} />}
                      {selectedTaskFresh.assigneeLabel && <Info label="담당" value={selectedTaskFresh.assigneeLabel || "미지정"} />}
                      {selectedTaskFresh.dueAt && <Info label={getDueAtDisplayLabel(selectedTaskFresh.type)} value={dateLabel(selectedTaskFresh.dueAt)} />}
                      {selectedTaskFresh.completedAt && <Info label="완료" value={dateLabel(selectedTaskFresh.completedAt)} />}
                    </dl>
                  </>
                )}
                {!isProcessDetail && (!isRegistrationDetail || canManageRegistrationWorkflow) && (
                  <CompletionBlockerActionPanel
                    task={selectedTaskFresh}
                    blockers={detailCompletionBlockers}
                    onSelect={(blocker) => openEdit(selectedTaskFresh, [blocker])}
                  />
                )}
                {selectedTaskFresh.type !== "general" && selectedTaskFresh.type !== "word_retest" && selectedTaskFresh.type !== "registration" && !isProcessDetail && <TypeDetail task={selectedTaskFresh} />}
                {selectedTaskFresh.type !== "general" && !isProcessDetail && <AutoSyncResultSummary task={selectedTaskFresh} />}
	                {selectedTaskFresh.type !== "general" && selectedTaskFresh.type !== "word_retest" && !isProcessDetail && selectedTaskFresh.memo && <p className="rounded-md bg-muted p-3 text-sm">{selectedTaskFresh.memo}</p>}
	                {!isCompletedProcessDetail && !isCanonicalRegistrationTrackDetail && <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
	                  {selectedTaskFresh.type === "word_retest" && (
	                    <>
	                      {detailWordRetestPrimaryActions.map((action) => (
	                        <WordRetestRoleActionButton
		                          key={`${action.kind}-${action.label}`}
		                          task={selectedTaskFresh}
		                          action={action}
		                          onEdit={handleWordRetestEdit}
	                          onStatusChange={(task, status) => void changeStatus(task, status)}
	                          onComplete={(task) => void submitWordRetestCompletion(task)}
	                          onRetry={openWordRetestRetryForm}
	                          disabled={saving}
	                        />
	                      ))}
	                    </>
	                  )}
                  {selectedTaskFresh.type === "registration" && !isCanonicalRegistrationTrackDetail && canManageRegistrationWorkflow ? (
                    <RegistrationDecisionActions
                      task={selectedTaskFresh}
                      onSelect={(task, pipelineStatus) => void changeRegistrationPipeline(task, pipelineStatus)}
                      disabled={saving || !canManageRegistrationWorkflow}
                    />
                  ) : null}
                  {selectedTaskFresh.type === "registration" && selectedRegistrationReopenStatus && canManageRegistrationWorkflow ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="w-full sm:w-auto"
                      onClick={() => void changeRegistrationPipeline(selectedTaskFresh, selectedRegistrationReopenStatus)}
                      disabled={saving || !canManageRegistrationWorkflow}
                    >
                      {getRegistrationPipelinePrefix(selectedTaskFresh.registration?.pipelineStatus) === "9."
                        ? "문의로 다시 열기"
                        : "상담 결과로 다시 열기"}
                    </Button>
                  ) : null}
                  {canManageWithdrawalStatusAction && ((!isProcessDetail || !detailPrimaryActionBlocked) && detailPrimaryAction) && (
	                    <Button
                      type="button"
                      size="sm"
                      variant={detailPrimaryActionBlocked ? "outline" : "default"}
                      className="w-full sm:w-auto"
                      onClick={() => {
                        if (detailPrimaryActionBlocked) {
                          openEdit(selectedTaskFresh, completionBlockers)
                          return
                        }
                        if (selectedRegistrationAction) {
                          void changeRegistrationPipeline(selectedTaskFresh, selectedRegistrationAction.pipelineStatus)
                          return
                        }
                        if (nextAction) void changeStatus(selectedTaskFresh, nextAction.status)
                      }}
                      title={detailPrimaryActionBlocked ? `${completionBlockers.join(", ")} 연결 필요` : undefined}
                      disabled={saving}
                    >
                      {detailPrimaryActionBlocked ? detailBlockedActionLabel : detailPrimaryAction.label}
                    </Button>
                  )}
                  {(!isRegistrationDetail || canManageRegistrationWorkflow) && !isProcessDetail && getSecondaryTaskStatusOptions(selectedTaskFresh)
                    .map((status) => (
                      <Button
                        key={status.value}
                        type="button"
                        variant="outline"
                        size="sm"
                        className="w-full sm:w-auto"
                        onClick={() => void changeStatus(selectedTaskFresh, status.value as OpsTaskStatus)}
                        disabled={saving}
                      >
                        {status.label}
                      </Button>
                    ))}
                  {selectedTaskCanEdit && !isCanonicalRegistrationTrackDetail && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => selectedTaskFresh.type === "word_retest"
                        ? handleWordRetestEdit(selectedTaskFresh)
                        : openEdit(selectedTaskFresh)}
                      className="w-full sm:w-auto"
                    >
                      수정
                    </Button>
                  )}
                  {canDeleteTask(selectedTaskFresh) && !isCanonicalRegistrationTrackDetail && (
                    <Button type="button" variant="destructive" size="sm" onClick={() => requestRemoveTask(selectedTaskFresh)} className="w-full sm:w-auto">
                      <Trash2 className="size-4" />
                      삭제
                    </Button>
                  )}
                </div>}
                {!isCanonicalRegistrationTrackDetail && (
                  <GoogleChatDeliveryControl eventId={latestGoogleChatEventId} onWarning={setMessage} allowRetry={!isTeacherReadOnlyTask(resolvedViewerRole, selectedTaskFresh.type)} />
                )}
              </div>

              {selectedTaskFresh.type !== "registration" && selectedTaskFresh.type !== "word_retest" && !isProcessDetail && (
			      <div className="flex flex-col gap-3">
                <details className="rounded-lg border p-4" open={selectedTaskFresh.comments.length > 0}>
                  <summary className="cursor-pointer text-sm font-semibold">
                    {selectedTaskFresh.comments.length > 0 ? `댓글 ${selectedTaskFresh.comments.length}` : "댓글 추가"}
                  </summary>
                  <CommentPanelContent
                    task={selectedTaskFresh}
                    commentBody={commentBody}
                    onCommentBodyChange={setCommentBody}
                    onSubmit={() => void submitComment()}
                    saving={saving}
                  />
                </details>

                {selectedTaskFresh.type !== "general" && <details className="rounded-lg border p-4" open={selectedTaskFresh.attachments.length > 0}>
                  <summary className="cursor-pointer text-sm font-semibold">
                    {selectedTaskFresh.attachments.length > 0 ? `첨부 ${selectedTaskFresh.attachments.length}` : "첨부 추가"}
                  </summary>
                  <div className="mt-3 flex flex-col gap-2">
                    {selectedTaskFresh.attachments.map((attachment) => (
                      <a
                        key={attachment.id}
                        href={attachment.driveLink}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm hover:bg-muted"
                      >
                        <FileText className="size-4" />
                        <span className="truncate">{attachment.fileName}</span>
                      </a>
                    ))}
                  </div>
                  <div className="mt-3 grid gap-2">
                    <div className="grid gap-2 sm:grid-cols-2">
                      <label htmlFor={attachmentNameId} className="grid gap-1.5 text-sm font-medium">
                        <span>파일명</span>
                        <Input id={attachmentNameId} value={attachmentName} onChange={(event) => setAttachmentName(event.target.value)} placeholder="파일명" />
                      </label>
                      <label htmlFor={attachmentLinkId} className="grid gap-1.5 text-sm font-medium">
                        <span>Drive 링크</span>
                        <Input type="url" inputMode="url" value={attachmentLink} id={attachmentLinkId} onChange={(event) => setAttachmentLink(event.target.value)} placeholder="Drive 링크" />
                      </label>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => void submitAttachment()}
                      disabled={saving || !attachmentName.trim() || !attachmentLink.trim()}
                    >
                      링크 저장
                    </Button>
                  </div>
                </details>}

                {selectedTaskFresh.type !== "general" && selectedTaskFresh.events.length > 1 && <details className="rounded-lg border p-4">
                  <summary className="cursor-pointer text-sm font-semibold">이력 {selectedTaskFresh.events.length}</summary>
                  <div className="mt-3 flex flex-col gap-2 text-sm">
                    {selectedTaskFresh.events.length === 0 && <p className="text-muted-foreground">이력 없음</p>}
                    {selectedTaskFresh.events.map((event) => (
                      <div key={event.id} className="rounded-md bg-muted px-3 py-2">
                        <div className="text-xs text-muted-foreground">{dateLabel(event.createdAt)} · {event.actorLabel || "시스템"}</div>
                        <div>{getOpsTaskEventLabel(event)}</div>
                      </div>
                    ))}
                  </div>
                </details>}
              </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
      ) : null}

      <Dialog
        open={workspaceDataBelongsToCurrentViewer && registrationApplicationHost.kind !== "closed"}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) requestRegistrationApplicationClose()
        }}
      >
        <DialogContent
          data-registration-application-host=""
          onCloseAutoFocus={(event) => restoreRegistrationRowFocus(event, "application")}
          restoreFocusToOpener
          restoreFocusFallbackRef={taskSearchInputRef}
          data-registration-application-mode={registrationApplicationHost.kind}
          data-registration-state={registrationApplicationHost.kind === "detail"
            ? "saved"
            : registrationApplicationHost.kind === "refresh_failed"
              ? "failed"
              : registrationApplicationHost.kind === "loading_detail"
                ? "loading"
                : "ready"}
          showCloseButton={false}
          className={registrationApplicationHost.kind === "create"
            ? "z-[80] flex max-h-[calc(100dvh-1rem)] flex-col gap-0 overflow-hidden p-0 sm:max-h-[92vh] sm:max-w-4xl"
            : `z-[80] max-h-[calc(100dvh-1rem)] scroll-pb-24 overflow-x-hidden overflow-y-auto overscroll-contain sm:max-h-[92vh] ${registrationApplicationHost.kind === "detail"
              ? "sm:max-w-[min(96vw,84rem)]"
              : "sm:max-w-4xl"
            }`}
        >
          {registrationApplicationHost.kind === "detail" ? (
            <span data-registration-state="saved" className="sr-only">저장된 신청서</span>
          ) : null}
          {registrationApplicationHost.kind === "create" ? (
            <form onSubmit={submitForm} className="flex min-h-0 min-w-0 flex-1 flex-col">
              <DialogTitle className="sr-only">등록 신청서</DialogTitle>
              <DialogDescription className="sr-only">새 등록 신청서 내용을 입력합니다.</DialogDescription>
              <ScrollableDialogBody className="min-w-0 px-6 py-6">
                {message ? (
                  <div role="alert" className="mb-9 rounded-md border border-destructive/30 whitespace-pre-line break-words bg-background px-3 py-2 text-sm text-destructive [overflow-wrap:anywhere]">
                    <span>{message}</span>
                    {formCompletionBlockers.length > 0 ? (
                      <span className="mt-2 flex flex-wrap gap-1">
                        {formCompletionBlockers.map((blocker) => (
                          <button
                            key={blocker}
                            type="button"
                            onClick={() => focusRegistrationFormSection(blocker)}
                            aria-label={`${blocker} ${getCompletionBlockerNeedLabel(blocker)} 입력 단계로 이동`}
                            className="inline-flex min-h-7 items-center rounded-full border border-destructive/25 bg-background px-2 py-0.5 text-[11px] font-medium text-destructive hover:bg-destructive/10"
                          >
                            {blocker} {getCompletionBlockerNeedLabel(blocker)}
                          </button>
                        ))}
                      </span>
                    ) : null}
                  </div>
                ) : null}
                <RegistrationApplicationCreate
                  onInquiryPartialChange={setFormDateTimePartial}
                  form={form}
                  draft={registrationInitialWorkflowDraft}
                  persistence={registrationPersistence}
                  resolvedDirectorIds={registrationResolvedDirectorIds}
                  directorOptionsBySubject={registrationDirectorOptionsBySubject}
                  subjectCapabilities={registrationSubjectCapabilities}
                  subjectCapabilityError={registrationSubjectCapabilityError}
                  disabled={saving}
                  catalogStatus={registrationCreateCatalogStatus}
                  catalogError={registrationOptionsError}
                  onRetryCatalog={() => void retryRegistrationOptions()}
                  schools={registrationOptionsDataRef.current?.schools || []}
                  schoolCatalogStatus={registrationOptionsLoading
                    ? "loading"
                    : registrationOptionsDataRef.current?.schoolCatalogStatus
                      || (registrationOptionsError ? "error" : "loading")}
                  schoolCatalogError={registrationOptionsDataRef.current?.schoolCatalogError || registrationOptionsError}
                  onRetrySchools={() => void retryRegistrationOptions()}
                  closeAction={(
                    <Button type="button" variant="ghost" size="icon" className="size-11 sm:size-9" onClick={requestRegistrationApplicationClose} aria-label={formCloseLabel}>
                      <X className="size-4" />
                    </Button>
                  )}
                  onFormPatch={updateFormPatch}
                  onRegistrationFieldChange={updateRegistration}
                  onDraftChange={setRegistrationInitialWorkflowDraft}
                />
              </ScrollableDialogBody>
              <ScrollableDialogFooter className="flex flex-col gap-2 space-y-0 px-6 sm:flex-row sm:items-center sm:justify-end">
                {formCompletionBlockers.length > 0 ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => focusRegistrationFormSection(formCompletionBlockers[0])}
                    aria-label={`${getCompletionBlockerActionLabel(formCompletionBlockers)} 바로 입력`}
                    className="min-h-11 w-full sm:min-h-9 sm:w-auto"
                  >
                    {getCompletionBlockerActionLabel(formCompletionBlockers)}
                  </Button>
                ) : null}
                <Button type="submit" disabled={saving || formDateTimePartial} className="min-h-11 w-full sm:min-h-9 sm:w-auto">
                  {saving ? "저장 중" : getFormCompletionIntentSubmitLabel(formCompletionIntent, form.type, false)}
                </Button>
              </ScrollableDialogFooter>
            </form>
          ) : registrationApplicationHost.kind === "loading_detail" ? (
            <div className="grid gap-6">
              <DialogHeader className="flex-row items-center justify-between space-y-0">
                <div>
                  <DialogTitle>등록 신청서</DialogTitle>
                  <DialogDescription className="sr-only">저장된 등록 신청서를 불러옵니다.</DialogDescription>
                </div>
                <Button type="button" variant="ghost" size="icon" onClick={requestRegistrationApplicationClose} aria-label="닫기">
                  <X className="size-4" />
                </Button>
              </DialogHeader>
              <div role="status" aria-live="polite" className="rounded-md border px-3 py-10 text-center text-sm text-muted-foreground">
                등록 신청서를 불러오는 중입니다.
              </div>
            </div>
          ) : registrationApplicationHost.kind === "refresh_failed" ? (
            <div className="grid gap-6">
              <DialogHeader className="flex-row items-center justify-between space-y-0">
                <div>
                  <DialogTitle>등록 신청서</DialogTitle>
                  <DialogDescription className="sr-only">저장된 등록 신청서 새로고침에 실패했습니다.</DialogDescription>
                </div>
                <Button type="button" variant="ghost" size="icon" onClick={requestRegistrationApplicationClose} aria-label="닫기">
                  <X className="size-4" />
                </Button>
              </DialogHeader>
              {visibleLevelTest ? (
                <section className="grid gap-3 text-sm" aria-label={`${visibleLevelTest.subject} 레벨테스트 완료 기록`}>
                  <h3 className="font-semibold">{visibleLevelTest.subject} 레벨테스트 완료 · 읽기 전용</h3>
                  <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2">
                    <dt className="text-muted-foreground">예약 일시</dt>
                    <dd><time dateTime={visibleLevelTest.scheduledAt}>{formatRegistrationMessageTimestamp(visibleLevelTest.scheduledAt)}</time></dd>
                    <dt className="text-muted-foreground">장소</dt>
                    <dd>{visibleLevelTest.place}</dd>
                    <dt className="text-muted-foreground">완료 일시</dt>
                    <dd><time dateTime={visibleLevelTest.completedAt}>{formatRegistrationMessageTimestamp(visibleLevelTest.completedAt)}</time></dd>
                    <dt className="text-muted-foreground">결과 링크</dt>
                    <dd className="break-all">{visibleLevelTest.materialLink}</dd>
                  </dl>
                </section>
              ) : null}
              <div role="alert" className="grid justify-items-center gap-3 rounded-md border border-destructive/30 px-3 py-10 text-center text-sm text-destructive">
                <p>{registrationApplicationHost.message}</p>
                {visibleLevelTest ? <p>메시지 상태 미확인</p> : null}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={retryCommittedRegistrationCaseRefresh}
                  disabled={saving}
                >
                  최신 내용 다시 불러오기
                </Button>
              </div>
            </div>
          ) : registrationApplicationHost.kind === "detail" && registrationCaseDetail && selectedTaskFresh?.type === "registration" ? (
            <div data-registration-application-dirty={registrationApplicationDirty ? "true" : "false"} className="grid gap-4">
              <DialogTitle className="sr-only">등록 신청서</DialogTitle>
              <DialogDescription className="sr-only">저장된 등록 신청서 내용을 확인하고 수정합니다.</DialogDescription>
              {notice ? (
                <div role="status" aria-live="polite" className="flex flex-col gap-2 rounded-md border border-primary/25 bg-primary/5 px-3 py-2 text-sm font-medium text-primary sm:flex-row sm:items-center sm:justify-between">
                  <span>{notice}</span>
                </div>
              ) : null}
              {message ? (
                <div role="alert" className="rounded-md border border-destructive/30 px-3 py-2 text-sm whitespace-pre-line text-destructive">
                  {message}
                </div>
              ) : null}
              {registrationApplicationEditor}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={workspaceDataBelongsToCurrentViewer && bulkDeleteTargets.length > 0} onOpenChange={(open) => !open && setBulkDeleteTargets([])}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>단어 재시험 {bulkDeleteTargets.length}건 삭제할까요?</DialogTitle>
            <DialogDescription className="sr-only">
              선택한 단어 재시험 여러 건의 삭제를 확인합니다.
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-md border bg-muted/30 px-3 py-2 text-sm font-medium">
            {bulkDeleteTargets.slice(0, 3).map((task) => getWordRetestStudentLabel(task)).join(", ")}
            {bulkDeleteTargets.length > 3 ? ` 외 ${bulkDeleteTargets.length - 3}건` : ""}
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={() => setBulkDeleteTargets([])} disabled={saving} className="w-full sm:w-auto">
              취소
            </Button>
            <Button type="button" variant="destructive" onClick={() => void confirmRemoveWordRetests()} disabled={saving} className="w-full sm:w-auto">
              선택 삭제
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={workspaceDataBelongsToCurrentViewer && Boolean(deleteTarget)} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {deleteTargetRemovesCompletedOperation
                ? `${deleteTarget?.title || "완료된 운영 업무"} 이력 삭제할까요?`
                : deleteTarget?.title ? `${deleteTarget.title} 삭제할까요?` : "삭제할까요?"}
            </DialogTitle>
            <DialogDescription className="sr-only">
              선택한 운영 업무의 삭제 또는 닫기 처리를 확인합니다.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={() => setDeleteTarget(null)} disabled={saving} className="w-full sm:w-auto">
              취소
            </Button>
            <Button type="button" variant="destructive" onClick={() => void confirmRemoveTask()} disabled={saving} className="w-full sm:w-auto">
              {deleteTargetRemovesCompletedOperation ? "이력 삭제" : "삭제"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

    </WorkspaceTabs>
  )
}

// One form body for management and owner requests; data and write authority remain with each caller.
export function TeacherTransitionRequestFields(props: TeacherRequestFieldProps) {
  const { domain, input, onChange, editing, labels, references, disabled, month, onPermissionDenied } = props
  const value = (key: string) => typeof input[key] === "string" ? input[key] as string : ""
  const patch = (next: Record<string, unknown>) => { if (!disabled) onChange({ ...input, ...next }) }
  const [subjectFilter, setSubject] = useState<string | null>(null)
  const [fromTeacher, setFromTeacher] = useState<string | null>(null), [toTeacher, setToTeacher] = useState<string | null>(null)
  const [sourceMonth, setSourceMonth] = useState(value(domain === "withdrawal" ? "withdrawal_date" : "from_class_end_date").slice(0, 7) || month)
  const [targetMonth, setTargetMonth] = useState(value("to_class_start_date").slice(0, 7) || month)
  const sourceId = value(domain === "withdrawal" ? "class_id" : "from_class_id")
  const source = useTeacherFormClass({ id: sourceId, month: sourceMonth, subject: subjectFilter || "", teacher: fromTeacher || "", onPermissionDenied })
  const subject = subjectFilter ?? source.selected?.subject ?? ""
  const sourceTeacher = fromTeacher ?? source.selected?.teacher.split(/\s*[,/&·]\s*/)[0] ?? ""
  const target = useTeacherFormClass({ id: domain === "transfer" ? value("to_class_id") : "", month: targetMonth, subject, teacher: toTeacher || "", onPermissionDenied, enabled: domain === "transfer" })
  const targetTeacher = toTeacher ?? target.selected?.teacher.split(/\s*[,/&·]\s*/)[0] ?? ""
  const teacherOptions = (names: string[], selected: string): LinkedSelectOption[] => [...new Set([...names, selected].filter(Boolean))].map(name => ({ id: name, label: name }))
  const subjectOptions = [...new Set([...source.subjects, subject].filter(Boolean))].map(value => ({ value, label: value }))
  const students: OpsStudentOption[] = (references?.students || []).map(student => ({ id: student.id, label: student.name, grade: "", school: "", contact: "", parentContact: "", status: student.status, classIds: [sourceId], waitlistClassIds: [] }))
  if (editing && value("student_id") && !students.some(student => student.id === value("student_id"))) students.push({ id: value("student_id"), label: labels.student || "기존 학생", grade: "", school: "", contact: "", parentContact: "", status: "", classIds: [sourceId], waitlistClassIds: [] })
  const withdrawal: NonNullable<OpsTaskInput["withdrawal"]> = { teacherName: sourceTeacher, withdrawalDate: value("withdrawal_date"), withdrawalSession: value("withdrawal_session"), customerReason: value("customer_reason"), teacherOpinion: value("teacher_opinion"), undistributedTextbooks: value("undistributed_textbooks") }
  const transfer: NonNullable<OpsTaskInput["transfer"]> = { fromTeacherName: sourceTeacher, toTeacherName: targetTeacher, fromClassId: value("from_class_id"), toClassId: value("to_class_id"), transferReason: value("transfer_reason"), fromClassEndDate: value("from_class_end_date"), fromClassEndSession: value("from_class_end_session"), toClassStartDate: value("to_class_start_date"), toClassStartSession: value("to_class_start_session"), fromUndistributedTextbooks: value("from_undistributed_textbooks"), toUndistributedTextbooks: value("to_undistributed_textbooks") }
  const form: OpsTaskInput = { type: domain === "transfer" ? "transfer" : "withdrawal", title: "", subject, classId: domain === "transfer" ? value("to_class_id") : sourceId, studentId: value("student_id"), withdrawal, transfer }
  const ready = canSubmitOpsTaskForm(form, editing) && !source.detailLoading && !source.error && !target.detailLoading && !target.error
  const onReadyChange = props.onReadyChange
  useEffect(() => { onReadyChange?.(ready) }, [ready, onReadyChange])
  const sourceReset = domain === "withdrawal" ? { class_id: "", student_id: "", withdrawal_date: null, withdrawal_session: "" } : { from_class_id: "", student_id: "", from_class_end_date: null, from_class_end_session: "" }
  const withdrawalKeys: Partial<Record<keyof typeof withdrawal, string>> = { withdrawalDate: "withdrawal_date", withdrawalSession: "withdrawal_session", customerReason: "customer_reason", teacherOpinion: "teacher_opinion", undistributedTextbooks: "undistributed_textbooks" }
  const transferKeys: Partial<Record<keyof typeof transfer, string>> = { transferReason: "transfer_reason", fromUndistributedTextbooks: "from_undistributed_textbooks", toUndistributedTextbooks: "to_undistributed_textbooks" }
  return <fieldset disabled={disabled} className="grid min-w-0 gap-4">
    {(source.detailLoading || target.detailLoading) && <p role="status">수업일정을 불러오는 중…</p>}
    {(source.error || target.error) && <p role="alert" className="text-sm text-destructive">수업일정 조회에 실패했습니다. <Button type="button" variant="outline" onClick={() => { source.retry(); if (domain === "transfer") target.retry() }}>일정 다시 조회</Button></p>}
    <TransitionRequestFormFields owner={{ editing, sourcePager: <TeacherFormClassPager context={source} label="수업" />, targetPager: <TeacherFormClassPager context={target} label="후 수업" />, sourceSchedule: { month: sourceMonth, onMonthChange: setSourceMonth, loading: source.detailLoading || source.error }, targetSchedule: { month: targetMonth, onMonthChange: setTargetMonth, loading: target.detailLoading || target.error } }} bindings={{
      form, withdrawal, transfer, selectedWithdrawalTeacherId: sourceTeacher, selectedTransferFromTeacherId: sourceTeacher, selectedTransferToTeacherId: targetTeacher,
      withdrawalSubjectOptions: subjectOptions, transferSubjectOptions: subjectOptions,
      withdrawalTeacherOptions: teacherOptions(source.teachers, sourceTeacher), transferFromTeacherOptions: teacherOptions(source.teachers, sourceTeacher), transferToTeacherOptions: teacherOptions(target.teachers, targetTeacher),
      withdrawalClassOptions: source.options, transferFromClassOptions: source.options, transferToClassOptions: target.options.filter(item => item.id !== sourceId),
      withdrawalStudentOptions: students, transferStudentOptions: students, findStudent: id => students.find(item => item.id === id),
      selectedWithdrawalClass: source.selected, selectedTransferFromClass: source.selected, selectedTransferToClass: target.selected,
      shouldShowManualField: () => false, openManualField: () => {}, updateForm: () => {},
      updateWithdrawal: (key, value) => { const inputKey = withdrawalKeys[key]; if (inputKey) patch({ [inputKey]: value }) },
      updateTransfer: (key, value) => { const inputKey = transferKeys[key]; if (inputKey) patch({ [inputKey]: value }) },
      selectClass: (id, options) => { if (options?.fillTransferTo) patch({ to_class_id: id, to_class_start_date: null, to_class_start_session: "" }); else if (!editing) patch({ ...sourceReset, [domain === "withdrawal" ? "class_id" : "from_class_id"]: id, ...(input.to_class_id === id ? { to_class_id: "" } : {}) }) },
      selectStudent: id => { if (!editing) patch({ student_id: id }) },
      selectWithdrawalSubject: value => { if (!editing) { setSubject(value); setFromTeacher(""); source.setPage(1); patch(sourceReset) } },
      selectTransferSubject: value => { if (!editing) { setSubject(value); setFromTeacher(""); setToTeacher(""); source.setPage(1); target.setPage(1); patch({ ...sourceReset, to_class_id: "", to_class_start_date: null, to_class_start_session: "" }) } },
      selectWithdrawalTeacher: value => { if (!editing) { setFromTeacher(value); source.setPage(1); patch(sourceReset) } },
      selectTransferFromTeacher: value => { if (!editing) { setFromTeacher(value); source.setPage(1); patch(sourceReset) } },
      selectTransferToTeacher: value => { setToTeacher(value); target.setPage(1); patch({ to_class_id: "", to_class_start_date: null, to_class_start_session: "" }) },
      syncWithdrawalScheduleSelection: metrics => patch({ withdrawal_date: metrics.withdrawalDate || null, withdrawal_session: metrics.withdrawalSession }),
      syncTransferFromScheduleSelection: metrics => patch({ from_class_end_date: metrics.transferDate || null, from_class_end_session: metrics.transferSession }),
      syncTransferToScheduleSelection: metrics => patch({ to_class_start_date: metrics.transferDate || null, to_class_start_session: metrics.transferSession }),
    }} />
    <TextareaField label="신청 메모" value={value("memo")} onChange={memo => patch({ memo })} />
  </fieldset>
}

type TransitionRequestFormBindings = {
  form: OpsTaskInput
  withdrawal: NonNullable<OpsTaskInput["withdrawal"]>
  transfer: NonNullable<OpsTaskInput["transfer"]>
  selectedWithdrawalTeacherId: string
  selectedTransferFromTeacherId: string
  selectedTransferToTeacherId: string
  withdrawalSubjectOptions: TaskListboxOption[]
  transferSubjectOptions: TaskListboxOption[]
  withdrawalTeacherOptions: LinkedSelectOption[]
  transferFromTeacherOptions: LinkedSelectOption[]
  transferToTeacherOptions: LinkedSelectOption[]
  withdrawalClassOptions: OpsClassOption[]
  transferFromClassOptions: OpsClassOption[]
  transferToClassOptions: OpsClassOption[]
  withdrawalStudentOptions: OpsStudentOption[]
  transferStudentOptions: OpsStudentOption[]
  selectedWithdrawalClass: OpsClassOption | undefined
  selectedTransferFromClass: OpsClassOption | undefined
  selectedTransferToClass: OpsClassOption | undefined
  findStudent: (id: string) => OpsStudentOption | undefined
  updateWithdrawal: (key: keyof NonNullable<OpsTaskInput["withdrawal"]>, value: string | boolean) => void
  updateTransfer: (key: keyof NonNullable<OpsTaskInput["transfer"]>, value: string | boolean) => void
  updateForm: <Key extends keyof OpsTaskInput>(key: Key, value: OpsTaskInput[Key]) => void
  selectClass: (id: string, options?: { fillWithdrawal?: boolean; fillTransferFrom?: boolean; fillTransferTo?: boolean }) => void
  selectStudent: (id: string, options?: { fillWithdrawalClass?: boolean; fillTransferFromClass?: boolean }) => void
  shouldShowManualField: (field: string, linkedId: string | undefined, textValue: string | undefined) => boolean
  syncWithdrawalScheduleSelection: (metrics: ReturnType<typeof getWithdrawalScheduleMetrics>) => void
  syncTransferFromScheduleSelection: (metrics: ReturnType<typeof getTransferClassScheduleMetrics>) => void
  syncTransferToScheduleSelection: (metrics: ReturnType<typeof getTransferClassScheduleMetrics>) => void
  selectWithdrawalSubject: (value: string) => void
  selectWithdrawalTeacher: (value: string) => void
  selectTransferSubject: (value: string) => void
  selectTransferFromTeacher: (value: string) => void
  selectTransferToTeacher: (value: string) => void
  openManualField: (value: string) => void
}
function TransitionRequestFormFields({ bindings, owner }: { bindings: TransitionRequestFormBindings; owner?: { editing: boolean; sourcePager: ReactNode; targetPager: ReactNode; sourceSchedule: { month: string; onMonthChange: (month: string) => void; loading?: boolean }; targetSchedule: { month: string; onMonthChange: (month: string) => void; loading?: boolean } } }) {
  const { form, withdrawal, transfer, selectedWithdrawalTeacherId, selectedTransferFromTeacherId, selectedTransferToTeacherId, withdrawalSubjectOptions, transferSubjectOptions, withdrawalTeacherOptions, transferFromTeacherOptions, transferToTeacherOptions, withdrawalClassOptions, transferFromClassOptions, transferToClassOptions, withdrawalStudentOptions, transferStudentOptions, selectedWithdrawalClass, selectedTransferFromClass, selectedTransferToClass, findStudent, updateWithdrawal, updateTransfer, updateForm, selectClass, selectStudent, shouldShowManualField, syncWithdrawalScheduleSelection, syncTransferFromScheduleSelection, syncTransferToScheduleSelection, selectWithdrawalSubject, selectWithdrawalTeacher, selectTransferSubject, selectTransferFromTeacher, selectTransferToTeacher, openManualField } = bindings
	  if (form.type === "withdrawal") {
      const canSelectWithdrawalTeacher = Boolean(form.subject)
      const canSelectWithdrawalClass = Boolean(form.subject && selectedWithdrawalTeacherId)
      const canSelectWithdrawalStudent = Boolean(form.subject && selectedWithdrawalTeacherId && form.classId)

	    return (
	      <section className="grid gap-4">
	        <div className="grid gap-3">
	          <div className="grid gap-3 md:grid-cols-2">
	            <TaskListboxField
	              label="과목"
	              value={form.subject || ""}
	              options={withdrawalSubjectOptions}
	              onChange={selectWithdrawalSubject}
                  disabled={owner?.editing}
	            />
	            <LinkedSelect
	              label="선생님"
	              value={selectedWithdrawalTeacherId}
	              options={withdrawalTeacherOptions}
	              onChange={selectWithdrawalTeacher}
                disabled={Boolean(owner?.editing) || !canSelectWithdrawalTeacher}
                disabledPlaceholder="과목 먼저"
	              onManualSelect={owner ? undefined : () => openManualField("withdrawalTeacher")}
	              renderOption={(option) => <LinkedSelectedValue label={option.label} />}
	              renderSelected={(option) => <LinkedSelectedValue label={option.label} />}
	            />
	            <LinkedSelect
	              label="수업"
	              value={form.classId || ""}
	              options={withdrawalClassOptions}
              listHeader={owner?.sourcePager}
	              onChange={(value) => selectClass(value, { fillWithdrawal: true })}
                disabled={Boolean(owner?.editing) || !canSelectWithdrawalClass}
                disabledPlaceholder="선생님 먼저"
	              onManualSelect={owner ? undefined : () => openManualField("withdrawalClass")}
	              renderOption={(option) => <LinkedSelectedValue label={option.label} />}
	              renderSelected={(option) => <LinkedSelectedValue label={option.label} />}
	            />
	            <LinkedSelect
	              label="학생"
	              value={form.studentId || ""}
	              options={withdrawalStudentOptions}
	              onChange={(value) => selectStudent(value, { fillWithdrawalClass: true })}
                disabled={Boolean(owner?.editing) || !canSelectWithdrawalStudent}
                disabledPlaceholder="수업 먼저"
	              onManualSelect={owner ? undefined : () => openManualField("withdrawalStudent")}
	              renderOption={(option) => {
	                const student = findStudent(option.id)
	                return <LinkedSelectedValue label={option.label} pills={[student?.grade, student?.school]} />
	              }}
	              renderSelected={(option) => <LinkedSelectedValue label={option.label} />}
	            />
	            {shouldShowManualField("withdrawalTeacher", selectedWithdrawalTeacherId, withdrawal.teacherName) && <TextField label="선생님명" value={withdrawal.teacherName || ""} onChange={(value) => updateWithdrawal("teacherName", value)} />}
	            {shouldShowManualField("withdrawalClass", form.classId, form.className) && <TextField label="수업명" value={form.className || ""} onChange={(value) => updateForm("className", value)} />}
	            {shouldShowManualField("withdrawalStudent", form.studentId, form.studentName) && <TextField label="학생명" value={form.studentName || ""} autoFocus onChange={(value) => updateForm("studentName", value)} />}
	          </div>
	        </div>
	        <div className="grid gap-3 rounded-[var(--radius-surface)] border border-border/75 bg-muted/20 p-4 md:grid-cols-2">
	          <TextareaField label="고객 퇴원사유" value={withdrawal.customerReason || ""} onChange={(value) => updateWithdrawal("customerReason", value)} />
	          <TextareaField label="선생님 의견" value={withdrawal.teacherOpinion || ""} onChange={(value) => updateWithdrawal("teacherOpinion", value)} />
		          <UndistributedTextbookListField label="미배부 교재" help={WITHDRAWAL_UNDISTRIBUTED_TEXTBOOK_HELP} value={withdrawal.undistributedTextbooks || ""} onChange={(value) => updateWithdrawal("undistributedTextbooks", value)} />
		          <WithdrawalScheduleCalendarField
		            key={form.classId || "withdrawal-schedule-calendar"}
		            classItem={selectedWithdrawalClass}
                ownerSchedule={owner?.sourceSchedule}
		            withdrawal={withdrawal}
		            onScheduleSelect={syncWithdrawalScheduleSelection}
		          />
		        </div>
		        {!owner && <div className="grid gap-2 md:grid-cols-3">
		          <CheckField label="메이크에듀 퇴원처리" checked={Boolean(withdrawal.makeeduWithdrawalDone)} onChange={(value) => updateWithdrawal("makeeduWithdrawalDone", value)} />
		          <CheckField label="수업료 처리 (퇴원 완료와 별도)" checked={Boolean(withdrawal.feeProcessed)} onChange={(value) => updateWithdrawal("feeProcessed", value)} />
		          <CheckField label="교재비 처리 (퇴원 완료와 별도)" checked={Boolean(withdrawal.textbookFeeProcessed)} onChange={(value) => updateWithdrawal("textbookFeeProcessed", value)} />
		        </div>}
		      </section>
		    )

  }

  if (form.type === "transfer") {
    const canSelectTransferFromTeacher = Boolean(form.subject)
    const canSelectTransferFromClass = Boolean(form.subject && selectedTransferFromTeacherId)
    const canSelectTransferStudent = Boolean(form.subject && selectedTransferFromTeacherId && transfer.fromClassId)
    const canSelectTransferToTeacher = Boolean(form.subject)
    const canSelectTransferToClass = Boolean(form.subject && selectedTransferToTeacherId)
    const transferTuitionAdjustment = getTransferTuitionAdjustment({
      fromClass: selectedTransferFromClass,
      toClass: selectedTransferToClass,
      fromDate: transfer.fromClassEndDate || "",
      toDate: transfer.toClassStartDate || "",
    })

    return (
      <section className="grid gap-4">
        <TransferWorkflowChart />
        <section aria-label="전반 공통 정보" className="grid gap-3">
          <div className="grid gap-3 md:grid-cols-2">
            <TaskListboxField
              label={<RequiredFieldLabel label="과목" />}
              value={form.subject || ""}
              options={transferSubjectOptions}
              onChange={selectTransferSubject}
              disabled={owner?.editing}
              attention={!form.subject}
              required
            />
            <LinkedSelect
              label="학생"
              value={form.studentId || ""}
              options={transferStudentOptions}
              onChange={(value) => selectStudent(value, { fillTransferFromClass: true })}
              disabled={Boolean(owner?.editing) || !canSelectTransferStudent}
              disabledPlaceholder="전 수업 먼저"
              attention={canSelectTransferStudent && !form.studentId}
              required
              renderOption={(option) => {
                const student = findStudent(option.id)
                return <LinkedSelectedValue label={option.label} pills={[student?.grade, student?.school]} />
              }}
              renderSelected={(option) => <LinkedSelectedValue label={option.label} />}
            />
          </div>
          <TextareaField label="전반사유" value={transfer.transferReason || ""} onChange={(value) => updateTransfer("transferReason", value)} />
        </section>
        <div className="grid gap-4 lg:grid-cols-2">
          <section aria-label="전 수업 정보" className="grid content-start gap-3 rounded-[var(--radius-surface)] border border-border/75 bg-muted/25 p-4">
            <h3 className="text-sm font-semibold">전 수업 정보</h3>
            <LinkedSelect
              label="전 선생님"
              value={selectedTransferFromTeacherId}
              options={transferFromTeacherOptions}
              onChange={selectTransferFromTeacher}
              disabled={Boolean(owner?.editing) || !canSelectTransferFromTeacher}
              disabledPlaceholder="과목 먼저"
              attention={canSelectTransferFromTeacher && !selectedTransferFromTeacherId}
              required
              renderOption={(option) => <LinkedSelectedValue label={option.label} />}
              renderSelected={(option) => <LinkedSelectedValue label={option.label} />}
            />
            <LinkedSelect
              label="전 수업"
              value={transfer.fromClassId || ""}
              options={transferFromClassOptions}
              listHeader={owner?.sourcePager}
              onChange={(value) => selectClass(value, { fillTransferFrom: true })}
              disabled={Boolean(owner?.editing) || !canSelectTransferFromClass}
              disabledPlaceholder="전 선생님 먼저"
              attention={canSelectTransferFromClass && !transfer.fromClassId}
              required
              renderOption={(option) => <LinkedSelectedValue label={option.label} />}
              renderSelected={(option) => <LinkedSelectedValue label={option.label} />}
            />
            <UndistributedTextbookListField label="전 미배부 교재" help={TRANSFER_FROM_UNDISTRIBUTED_TEXTBOOK_HELP} value={transfer.fromUndistributedTextbooks || ""} onChange={(value) => updateTransfer("fromUndistributedTextbooks", value)} />
            <TransferScheduleCalendarField
              key={transfer.fromClassId || "transfer-from-schedule-calendar"}
              label="전 수업 종료일"
              classItem={selectedTransferFromClass}
              ownerSchedule={owner?.sourceSchedule}
              dateValue={transfer.fromClassEndDate || ""}
              sessionValue={transfer.fromClassEndSession || ""}
              onScheduleSelect={syncTransferFromScheduleSelection}
              required
            />
          </section>
          <section aria-label="후 수업 정보" className="grid content-start gap-3 rounded-[var(--radius-surface)] border border-border/75 bg-muted/25 p-4">
            <h3 className="text-sm font-semibold">후 수업 정보</h3>
            <LinkedSelect
              label="후 선생님"
              value={selectedTransferToTeacherId}
              options={transferToTeacherOptions}
              onChange={selectTransferToTeacher}
              disabled={!canSelectTransferToTeacher}
              disabledPlaceholder="과목 먼저"
              attention={canSelectTransferToTeacher && !selectedTransferToTeacherId}
              required
              renderOption={(option) => <LinkedSelectedValue label={option.label} />}
              renderSelected={(option) => <LinkedSelectedValue label={option.label} />}
            />
            <LinkedSelect
              label="후 수업"
              value={transfer.toClassId || form.classId || ""}
              options={transferToClassOptions}
              listHeader={owner?.targetPager}
              onChange={(value) => selectClass(value, { fillTransferTo: true })}
              disabled={!canSelectTransferToClass}
              disabledPlaceholder="후 선생님 먼저"
              attention={canSelectTransferToClass && !(transfer.toClassId || form.classId)}
              required
              renderOption={(option) => <LinkedSelectedValue label={option.label} />}
              renderSelected={(option) => <LinkedSelectedValue label={option.label} />}
            />
            <UndistributedTextbookListField label="후 미배부 교재" help={TRANSFER_TO_UNDISTRIBUTED_TEXTBOOK_HELP} value={transfer.toUndistributedTextbooks || ""} onChange={(value) => updateTransfer("toUndistributedTextbooks", value)} />
            <TransferScheduleCalendarField
              key={transfer.toClassId || form.classId || "transfer-to-schedule-calendar"}
              label="후 수업 시작일"
              classItem={selectedTransferToClass}
              ownerSchedule={owner?.targetSchedule}
              dateValue={transfer.toClassStartDate || ""}
              sessionValue={transfer.toClassStartSession || ""}
              onScheduleSelect={syncTransferToScheduleSelection}
              required
            />
          </section>
        </div>
        {!owner && <TransferTuitionAdjustmentPanel adjustment={transferTuitionAdjustment} />}
        {!owner && <div className="grid gap-2 md:grid-cols-3">
          <CheckField label="메이크에듀 전반처리" checked={Boolean(transfer.makeeduTransferDone)} onChange={(value) => updateTransfer("makeeduTransferDone", value)} />
          <CheckField label="수업료 처리" checked={Boolean(transfer.feeProcessed)} onChange={(value) => updateTransfer("feeProcessed", value)} />
          <CheckField label="교재비 처리" checked={Boolean(transfer.textbookFeeProcessed)} onChange={(value) => updateTransfer("textbookFeeProcessed", value)} />
        </div>}
      </section>
    )
  }

  return null
}

function TypeSpecificFields({
  step,
  form,
  formCompletionIntent,
	  wordRetestStudentIds,
	  onWordRetestStudentIdsChange,
    expectedRetestDateTriggerRef,
    onExpectedRetestDraftStateChange,
    expectedRetestDraftError,
  students,
  classes,
  teachers,
  textbooks,
  updateForm,
  updateFormPatch,
  updateRegistration,
  registrationPersistence,
  registrationInitialWorkflowDraft,
  registrationResolvedDirectorIds,
  registrationDirectorOptionsBySubject,
  registrationSubjectCapabilities,
  registrationSubjectCapabilityError,
  onRegistrationInitialWorkflowChange,
  registrationCloseAction,
  registrationDisabled,
  onInquiryPartialChange,
  registrationCreateApplicationRendered,
  schools,
  schoolCatalogStatus,
  schoolCatalogError,
  onRetrySchools,
  editingRegistration,
  updateWithdrawal,
  updateTransfer,
  updateWordRetest,
}: {
  step: FormDetailStepKey
  form: OpsTaskInput
  formCompletionIntent?: FormCompletionIntent | null
	  wordRetestStudentIds?: string[]
	  onWordRetestStudentIdsChange?: (values: string[]) => void
  expectedRetestDateTriggerRef?: Ref<HTMLButtonElement>
  onExpectedRetestDraftStateChange?: (state: DateTimePickerDraftState) => void
  expectedRetestDraftError?: string
  students: OpsStudentOption[]
  classes: OpsClassOption[]
  teachers: OpsTeacherOption[]
  textbooks: OpsTextbookOption[]
  updateForm: <Key extends keyof OpsTaskInput>(key: Key, value: OpsTaskInput[Key]) => void
  updateFormPatch: (patch: Partial<OpsTaskInput>) => void
  updateRegistration: (key: keyof NonNullable<OpsTaskInput["registration"]>, value: string | boolean) => void
  registrationPersistence?: RegistrationInitialPersistenceProbeResult
  registrationInitialWorkflowDraft?: RegistrationInitialWorkflowDraft
  registrationResolvedDirectorIds?: Partial<Record<RegistrationSubject, string>>
  registrationDirectorOptionsBySubject?: Record<RegistrationSubject, Array<{ value: string; label: string }>>
  registrationSubjectCapabilities?: readonly RegistrationSubjectCapability[]
  registrationSubjectCapabilityError?: string
  onRegistrationInitialWorkflowChange?: (draft: RegistrationInitialWorkflowDraft) => void
  registrationCloseAction?: ReactNode
  registrationDisabled?: boolean
  onInquiryPartialChange?: (partial: boolean) => void
  registrationCreateApplicationRendered?: boolean
  schools?: OpsSchoolOption[]
  schoolCatalogStatus?: "loading" | RegistrationSchoolCatalogStatus
  schoolCatalogError?: string
  onRetrySchools?: () => void
  editingRegistration?: boolean
  updateWithdrawal: (key: keyof NonNullable<OpsTaskInput["withdrawal"]>, value: string | boolean) => void
  updateTransfer: (key: keyof NonNullable<OpsTaskInput["transfer"]>, value: string | boolean) => void
  updateWordRetest: (key: keyof NonNullable<OpsTaskInput["wordRetest"]>, value: string) => void
}) {
  const { user: typeSpecificUser } = useAuth()
  const registration = form.registration || {}
  const withdrawal = form.withdrawal || {}
  const transfer = form.transfer || {}
  const wordRetest = form.wordRetest || {}
  const formSubject = form.subject || ""
  const formClassId = form.classId || ""
  const formStudentId = form.studentId || ""
  const withdrawalTeacherName = withdrawal.teacherName || ""
  const transferFromTeacherName = transfer.fromTeacherName || ""
  const transferFromClassId = transfer.fromClassId || ""
  const transferToTeacherName = transfer.toTeacherName || ""
  const transferToClassId = transfer.toClassId || ""
  const wordRetestAbsent = isWordRetestAbsent(wordRetest)
  const findStudent = (id: string) => students.find((student) => student.id === id)
  const findClass = (id: string) => classes.find((classItem) => classItem.id === id)
  const findTeacher = (id: string) => teachers.find((teacher) => teacher.id === id)
  const findTextbook = (id: string) => textbooks.find((textbook) => textbook.id === id)
  const selectedWordRetestStudentIds = form.type === "word_retest"
    ? (wordRetestStudentIds && wordRetestStudentIds.length > 0 ? wordRetestStudentIds : form.studentId ? [form.studentId] : [])
    : []
  const selectedWordRetestStudents = selectedWordRetestStudentIds.map((studentId) => findStudent(studentId)).filter((student): student is OpsStudentOption => Boolean(student))
  const selectedWordRetestStudent = form.type === "word_retest" ? selectedWordRetestStudents[0] || findStudent(form.studentId || "") : undefined
  const selectedWordRetestClassId = form.type === "word_retest" ? form.classId || "" : ""
  const selectedWordRetestClass = form.type === "word_retest" ? findClass(selectedWordRetestClassId) : undefined
  const selectedWordRetestTeacherId = form.type === "word_retest" ? wordRetest.teacherId || "" : ""
  const selectedWordRetestTeacher = form.type === "word_retest" ? findTeacher(selectedWordRetestTeacherId) : undefined
  const wordRetestClassScheduleItems = useMemo(
    () => getWordRetestClassScheduleItems(selectedWordRetestClass),
    [selectedWordRetestClass],
  )
  const wordRetestStudentOptions = uniqueStudentOptions([
    ...selectedWordRetestStudents,
    ...getWordRetestStudentOptions(students, selectedWordRetestClass, form.studentId || ""),
  ])
  const wordRetestClassOptions = getWordRetestClassOptions(classes, selectedWordRetestStudent, selectedWordRetestClassId, selectedWordRetestTeacher)
  const wordRetestTeacherOptions = getWordRetestTeacherOptions(teachers, selectedWordRetestTeacherId)
  const selectedWithdrawalTeacher = form.type === "withdrawal"
    ? findTeacherByName(withdrawalTeacherName)
    : undefined
  const selectedWithdrawalTeacherId = selectedWithdrawalTeacher?.id ||
    (withdrawalTeacherName ? `withdrawal-teacher:${normalizeLookupValue(withdrawalTeacherName)}` : "")
  const withdrawalSubjectOptions = getWithdrawalSubjectOptions(classes, formSubject)
  const withdrawalTeacherOptions = getWithdrawalTeacherOptions(teachers, classes, formSubject, withdrawalTeacherName)
  const withdrawalClassOptions = getWithdrawalClassOptions(classes, formSubject, withdrawalTeacherName, formClassId)
  const selectedWithdrawalClass = form.type === "withdrawal" ? findClass(formClassId) : undefined
  const withdrawalStudentOptions = getWithdrawalStudentOptions(students, classes, withdrawalClassOptions, formClassId, formStudentId)
  const selectedTransferFromTeacher = form.type === "transfer"
    ? findTeacherByName(transferFromTeacherName)
    : undefined
  const selectedTransferFromTeacherId = selectedTransferFromTeacher?.id ||
    (transferFromTeacherName ? `withdrawal-teacher:${normalizeLookupValue(transferFromTeacherName)}` : "")
  const selectedTransferToTeacher = form.type === "transfer"
    ? findTeacherByName(transferToTeacherName)
    : undefined
  const selectedTransferToTeacherId = selectedTransferToTeacher?.id ||
    (transferToTeacherName ? `withdrawal-teacher:${normalizeLookupValue(transferToTeacherName)}` : "")
  const transferSubjectOptions = getWithdrawalSubjectOptions(classes, formSubject)
  const transferFromTeacherOptions = getWithdrawalTeacherOptions(teachers, classes, formSubject, transferFromTeacherName)
  const transferFromClassOptions = getWithdrawalClassOptions(classes, formSubject, transferFromTeacherName, transferFromClassId)
  const selectedTransferFromClass = form.type === "transfer" ? findClass(transferFromClassId) : undefined
  const transferStudentOptions = getWithdrawalStudentOptions(students, classes, transferFromClassOptions, transferFromClassId, formStudentId)
  const transferToTeacherOptions = getWithdrawalTeacherOptions(teachers, classes, formSubject, transferToTeacherName)
  const rawTransferToClassOptions = getWithdrawalClassOptions(classes, formSubject, transferToTeacherName, transferToClassId || formClassId)
  const transferToClassOptions = rawTransferToClassOptions.filter((classItem) => (
    !transferFromClassId || classItem.id !== transferFromClassId || classItem.id === transferToClassId
  ))
  const selectedTransferToClass = form.type === "transfer" ? findClass(transferToClassId || formClassId) : undefined
  const [manualLinkedFields, setManualLinkedFields] = useState<Record<string, boolean>>({})
  const [wordRetestTextbookGradeFilter, setWordRetestTextbookGradeFilter] = useState("all")
  const wordRetestTextbookGradeFilters = useMemo(() => getWordRetestTextbookGradeFilters(textbooks), [textbooks])
  const wordRetestTextbookOptions = useMemo(() => getWordRetestTextbookOptions(
    textbooks,
    form.textbookId || "",
    wordRetestTextbookGradeFilter,
  ), [form.textbookId, textbooks, wordRetestTextbookGradeFilter])
  const selectedRegistrationClassId = form.type === "registration" ? formClassId : ""
  const selectedRegistrationViewerId = typeSpecificUser?.id || ""
  const [registrationClassDetailResult, setRegistrationClassDetailResult] = useState<{
    classId: string
    viewerId: string
    detail: OpsRegistrationClassDetail | null
  }>({ classId: "", viewerId: "", detail: null })
  const registrationClassDetailRequestRef = useRef(0)
  const registrationTextbookDefaultPendingClassRef = useRef("")
  const registrationTextbookClearedClassRef = useRef("")
  const selectedRegistrationClass = selectedRegistrationClassId ? findClass(selectedRegistrationClassId) : undefined
  const currentRegistrationClassDetail = registrationClassDetailResult.viewerId === selectedRegistrationViewerId
    && registrationClassDetailResult.classId === selectedRegistrationClassId
    ? registrationClassDetailResult.detail
    : null
  const registrationLinkedTextbookIds = useMemo(
    () => currentRegistrationClassDetail
      ? currentRegistrationClassDetail.textbookIds
      : selectedRegistrationClass?.textbookIds || [],
    [currentRegistrationClassDetail, selectedRegistrationClass],
  )

  useEffect(() => {
    const selectedClassId = selectedRegistrationClassId
    registrationClassDetailRequestRef.current += 1
    const requestToken = registrationClassDetailRequestRef.current
    if (!selectedClassId) return
    let disposed = false

    void loadOpsRegistrationClassDetail(selectedClassId, { viewerId: selectedRegistrationViewerId })
      .then((detail) => {
        if (disposed || requestToken !== registrationClassDetailRequestRef.current) return
        if (!detail || detail.id !== selectedClassId) {
          setRegistrationClassDetailResult({ classId: selectedClassId, viewerId: selectedRegistrationViewerId, detail: null })
          return
        }
        setRegistrationClassDetailResult({ classId: selectedClassId, viewerId: selectedRegistrationViewerId, detail })
      })
      .catch(() => {
        if (disposed || requestToken !== registrationClassDetailRequestRef.current) return
        setRegistrationClassDetailResult({ classId: selectedClassId, viewerId: selectedRegistrationViewerId, detail: null })
      })

    return () => {
      disposed = true
    }
  }, [selectedRegistrationClassId, selectedRegistrationViewerId])

  useEffect(() => {
    const pendingRegistrationTextbookId = resolveRegistrationLinkedTextbookDefault({
      classId: formClassId,
      pendingClassId: registrationTextbookDefaultPendingClassRef.current,
      clearedClassId: registrationTextbookClearedClassRef.current,
      textbookId: form.textbookId,
      linkedTextbookIds: registrationLinkedTextbookIds,
      availableTextbookIds: textbooks.map((textbook) => textbook.id),
    })
    if (!pendingRegistrationTextbookId) return
    const textbook = textbooks.find((item) => item.id === pendingRegistrationTextbookId)
    if (!textbook) return
    registrationTextbookDefaultPendingClassRef.current = ""
    updateFormPatch({ textbookId: textbook.id, textbookTitle: textbook.label })
  }, [form.textbookId, formClassId, registrationLinkedTextbookIds, textbooks, updateFormPatch])

  function openManualField(field: string) {
    setManualLinkedFields((current) => ({ ...current, [field]: true }))
  }

  function shouldShowManualField(field: string, linkedId: string | undefined, textValue: string | undefined) {
    return !linkedId && (manualLinkedFields[field] || Boolean(String(textValue || "").trim()))
  }

  function normalizeLinkedLabel(value: string) {
    return value.replace(/\s+/g, "").toLowerCase()
  }

  function findTeacherByName(name: string) {
    const normalizedName = normalizeLinkedLabel(name)
    if (!normalizedName) return undefined
    return teachers.find((teacher) => normalizeLinkedLabel(teacher.label) === normalizedName)
  }

  function findClassPrimaryTextbook(classItem: OpsClassOption) {
    const textbookId = classItem.textbookIds.find((id) => findTextbook(id))
    return textbookId || ""
  }

  function findClassWordRetestTextbook(classItem: OpsClassOption) {
    const textbookId = classItem.textbookIds.find((id) => {
      const textbook = findTextbook(id)
      return textbook ? isWordRetestTextbookOption(textbook) : false
    })
    return textbookId || ""
  }

  function findClassBranch(classItem: OpsClassOption) {
    const roomText = `${classItem.room || ""} ${classItem.meta || ""}`
    if (roomText.includes("별관")) return "별관"
    if (roomText.includes("본관")) return "본관"
    return ""
  }

  function clearWithdrawalScheduleSelection() {
    updateWithdrawal("withdrawalDate", "")
    updateWithdrawal("withdrawalSession", "")
    updateWithdrawal("completedLessonHours", "")
    updateWithdrawal("fourWeekLessonHours", "")
  }

  function clearTransferFromScheduleSelection() {
    updateTransfer("fromClassEndDate", "")
    updateTransfer("fromClassEndSession", "")
  }

  function clearTransferToScheduleSelection() {
    updateTransfer("toClassStartDate", "")
    updateTransfer("toClassStartSession", "")
  }

  function renderWordRetestTextbookFilters() {
    if (textbooks.length === 0) return null
    return (
      <div className="grid gap-2">
        <div className="flex flex-wrap gap-1">
          {["all", ...wordRetestTextbookGradeFilters].map((filterValue) => (
            <button
              key={`grade-${filterValue}`}
              type="button"
              aria-pressed={wordRetestTextbookGradeFilter === filterValue}
              onClick={() => setWordRetestTextbookGradeFilter(filterValue)}
              className={[
                "rounded-full border px-2 py-0.5 text-[11px] font-medium transition",
                wordRetestTextbookGradeFilter === filterValue ? "border-primary/45 bg-primary/10 text-primary" : "bg-background text-muted-foreground hover:bg-muted",
              ].join(" ")}
            >
              {filterValue === "all" ? "학년구분 전체" : filterValue}
            </button>
          ))}
        </div>
      </div>
    )
  }

  function findStudentPrimaryClass(student: OpsStudentOption, options: { wordRetestOnly?: boolean } = {}) {
    const classIds = getStudentRosterClassIds(student, classes).filter((id) => {
      const classItem = findClass(id)
      if (!classItem) return false
      if (options.wordRetestOnly && !isWordRetestClassOption(classItem)) return false
      return true
    })
    if (classIds.length !== 1) return ""
    return classIds[0] || ""
  }

  const selectStudent = (
    studentId: string,
    options: {
      fillRegistration?: boolean
      fillWithdrawalClass?: boolean
      fillTransferFromClass?: boolean
      fillWordRetest?: boolean
      fillWordRetestClass?: boolean
    } = {},
  ) => {
    const student = findStudent(studentId)
    updateForm("studentId", studentId)
    if (!studentId) {
      updateForm("studentName", "")
      if (options.fillWordRetest) updateWordRetest("studentName", "")
      return
    }
    if (!student) return

    updateForm("studentName", student.label)
    const classId = findStudentPrimaryClass(student)
    const wordRetestClassId = findStudentPrimaryClass(student, { wordRetestOnly: true })
    if (options.fillRegistration) {
      updateRegistration("schoolGrade", registration.schoolGrade || student.grade)
      updateRegistration("schoolName", registration.schoolName || student.school)
      updateRegistration("studentPhone", registration.studentPhone || student.contact)
      updateRegistration("parentPhone", registration.parentPhone || student.parentContact)
    }
    if (options.fillWithdrawalClass) {
      updateWithdrawal("schoolGrade", withdrawal.schoolGrade || student.grade)
    }
    if (options.fillWithdrawalClass && classId && !form.classId) selectClass(classId, { fillWithdrawal: true })
    if (options.fillTransferFromClass && classId && !transfer.fromClassId) selectClass(classId, { fillTransferFrom: true })
    if (options.fillWordRetest) {
      updateWordRetest("studentName", student.label)
    }
    if (options.fillWordRetestClass && wordRetestClassId && !form.classId) selectClass(wordRetestClassId, { fillWordRetest: true })
  }

  function selectWordRetestStudents(studentIds: string[]) {
    const nextStudentIds = Array.from(new Set(studentIds.map((studentId) => studentId.trim()).filter(Boolean)))
    onWordRetestStudentIdsChange?.(nextStudentIds)
    if (nextStudentIds.length > 1) {
      updateWordRetest("expectedRetestAt", "")
      onExpectedRetestDraftStateChange?.(EMPTY_DATE_TIME_PICKER_DRAFT)
    }
    selectStudent(nextStudentIds[0] || "", { fillWordRetest: true, fillWordRetestClass: true })
  }

  function selectWithdrawalSubject(subject: string) {
    const preserveUnscopedWithdrawalStudent = Boolean(form.studentId && !form.classId)
    updateForm("subject", subject)
    if (subject !== form.subject) {
      updateWithdrawal("teacherName", "")
      updateForm("classId", "")
      updateForm("className", "")
      if (!preserveUnscopedWithdrawalStudent) {
        updateForm("studentId", "")
        updateForm("studentName", "")
      }
      clearWithdrawalScheduleSelection()
    }
  }

  function selectWithdrawalTeacher(teacherId: string) {
    const teacher = findTeacher(teacherId)
    const option = withdrawalTeacherOptions.find((item) => item.id === teacherId)
    const teacherName = teacher?.label || option?.label || ""
    const preserveUnscopedWithdrawalStudent = Boolean(form.studentId && !form.classId)
    if (teacherId !== selectedWithdrawalTeacherId) {
      updateForm("classId", "")
      updateForm("className", "")
      if (!preserveUnscopedWithdrawalStudent) {
        updateForm("studentId", "")
        updateForm("studentName", "")
      }
      clearWithdrawalScheduleSelection()
    }
    updateWithdrawal("teacherName", teacherName)
    if (!teacherId) return

    if (!form.subject && teacher?.subjects.length === 1) updateForm("subject", teacher.subjects[0] || "")
  }

  function selectTransferSubject(subject: string) {
    updateForm("subject", subject)
    if (subject !== form.subject) {
      updateTransfer("fromTeacherName", "")
      updateTransfer("fromClassId", "")
      updateTransfer("fromClassName", "")
      updateForm("studentId", "")
      updateForm("studentName", "")
      updateTransfer("toTeacherName", "")
      updateTransfer("toClassId", "")
      updateTransfer("toClassName", "")
      updateForm("classId", "")
      updateForm("className", "")
      clearTransferFromScheduleSelection()
      clearTransferToScheduleSelection()
    }
  }

  function selectTransferFromTeacher(teacherId: string) {
    const teacher = findTeacher(teacherId)
    const option = transferFromTeacherOptions.find((item) => item.id === teacherId)
    const teacherName = teacher?.label || option?.label || ""
    if (teacherId !== selectedTransferFromTeacherId) {
      updateTransfer("fromClassId", "")
      updateTransfer("fromClassName", "")
      updateForm("studentId", "")
      updateForm("studentName", "")
      clearTransferFromScheduleSelection()
    }
    updateTransfer("fromTeacherName", teacherName)
    if (!teacherId) return

    if (!form.subject && teacher?.subjects.length === 1) updateForm("subject", teacher.subjects[0] || "")
  }

  function selectTransferToTeacher(teacherId: string) {
    const teacher = findTeacher(teacherId)
    const option = transferToTeacherOptions.find((item) => item.id === teacherId)
    const teacherName = teacher?.label || option?.label || ""
    if (teacherId !== selectedTransferToTeacherId) {
      updateTransfer("toClassId", "")
      updateTransfer("toClassName", "")
      updateForm("classId", "")
      updateForm("className", "")
      clearTransferToScheduleSelection()
    }
    updateTransfer("toTeacherName", teacherName)
    if (!teacherId) return

    if (!form.subject && teacher?.subjects.length === 1) updateForm("subject", teacher.subjects[0] || "")
  }

  function syncWithdrawalScheduleSelection(metrics: ReturnType<typeof getWithdrawalScheduleMetrics>) {
    updateWithdrawal("withdrawalDate", metrics.withdrawalDate)
    updateWithdrawal("withdrawalSession", metrics.withdrawalSession)
    updateWithdrawal("completedLessonHours", metrics.completedLessonHours)
    updateWithdrawal("fourWeekLessonHours", metrics.fourWeekLessonHours)
  }

  function syncTransferFromScheduleSelection(metrics: ReturnType<typeof getTransferClassScheduleMetrics>) {
    updateTransfer("fromClassEndDate", metrics.transferDate)
    updateTransfer("fromClassEndSession", metrics.transferSession)
  }

  function syncTransferToScheduleSelection(metrics: ReturnType<typeof getTransferClassScheduleMetrics>) {
    updateTransfer("toClassStartDate", metrics.transferDate)
    updateTransfer("toClassStartSession", metrics.transferSession)
  }

  const selectClass = (classId: string, options: { fillRegistration?: boolean; fillTransferFrom?: boolean; fillTransferTo?: boolean; fillWordRetest?: boolean; fillWithdrawal?: boolean } = {}) => {
    const classItem = findClass(classId)
    if (options.fillRegistration) {
      if (classId === formClassId) return
      registrationClassDetailRequestRef.current += 1
      registrationTextbookDefaultPendingClassRef.current = classId
      registrationTextbookClearedClassRef.current = ""
      const defaultTextbookId = resolveRegistrationLinkedTextbookDefault({
        classId,
        pendingClassId: classId,
        clearedClassId: "",
        textbookId: "",
        linkedTextbookIds: classItem?.textbookIds || [],
        availableTextbookIds: textbooks.map((textbook) => textbook.id),
      })
      const defaultTextbook = defaultTextbookId ? findTextbook(defaultTextbookId) : undefined
      if (defaultTextbook) registrationTextbookDefaultPendingClassRef.current = ""
      updateFormPatch({
        classId,
        className: classItem?.label || "",
        subject: form.subject || classItem?.subject || "",
        textbookId: defaultTextbook?.id || "",
        textbookTitle: defaultTextbook?.label || "",
        registration: {
          schoolGrade: registration.schoolGrade || classItem?.grade || "",
          classStartDate: "",
          classStartSession: "",
          textbookBillingIssued: false,
        },
      })
      return
    }
    const isWithdrawalClassChange = Boolean(options.fillWithdrawal && classId !== form.classId)
    const isTransferToClassChange = Boolean(options.fillTransferTo && classId !== (transfer.toClassId || form.classId || ""))
    if (options.fillTransferFrom) {
      const isTransferFromClassChange = classId !== (transfer.fromClassId || "")
      updateTransfer("fromClassId", classId)
      if (!classId) {
        updateTransfer("fromClassName", "")
        updateForm("studentId", "")
        updateForm("studentName", "")
        clearTransferFromScheduleSelection()
        return
      }
      if (!classItem) return

      updateTransfer("fromClassName", classItem.label)
      updateTransfer("fromTeacherName", transfer.fromTeacherName || classItem.teacher)
      if (!form.subject) updateForm("subject", classItem.subject)
      if (isTransferFromClassChange) {
        updateForm("studentId", "")
        updateForm("studentName", "")
        clearTransferFromScheduleSelection()
      }
      const textbookId = findClassPrimaryTextbook(classItem)
      const primaryTextbook = textbookId ? findTextbook(textbookId) : undefined
      if (textbookId && primaryTextbook && !form.textbookId) selectTextbook(textbookId)
      return
    }
    updateForm("classId", classId)
    if (!classId) {
      updateForm("className", "")
      if (options.fillWithdrawal) {
        updateForm("studentId", "")
        updateForm("studentName", "")
        clearWithdrawalScheduleSelection()
      }
      if (options.fillWordRetest) updateWordRetest("className", "")
      if (options.fillTransferTo) {
        updateTransfer("toClassId", "")
        updateTransfer("toClassName", "")
        clearTransferToScheduleSelection()
      }
      return
    }
    if (!classItem) return

    updateForm("className", classItem.label)
    if (form.type !== "registration" || !form.subject) updateForm("subject", classItem.subject)
    const shouldPreferWordRetestTextbook = form.type === "word_retest" || options.fillWordRetest
    const textbookId = shouldPreferWordRetestTextbook ? findClassWordRetestTextbook(classItem) : findClassPrimaryTextbook(classItem)
    const primaryTextbook = textbookId ? findTextbook(textbookId) : undefined
    const shouldUsePrimaryTextbook = Boolean(primaryTextbook && (!shouldPreferWordRetestTextbook || isWordRetestTextbookOption(primaryTextbook)))
    if (textbookId && shouldUsePrimaryTextbook && !form.textbookId) selectTextbook(textbookId)
    if (options.fillRegistration) {
      updateRegistration("schoolGrade", registration.schoolGrade || classItem.grade)
    }
    if (options.fillTransferFrom) {
      updateTransfer("fromClassId", classItem.id)
      updateTransfer("fromClassName", classItem.label)
      updateTransfer("fromTeacherName", transfer.fromTeacherName || classItem.teacher)
    }
    if (options.fillTransferTo) {
      updateTransfer("toClassId", classItem.id)
      updateTransfer("toClassName", classItem.label)
      updateTransfer("toTeacherName", transfer.toTeacherName || classItem.teacher)
      if (isTransferToClassChange) clearTransferToScheduleSelection()
    }
    if (options.fillWordRetest) {
      updateWordRetest("className", classItem.label)
      const branch = findClassBranch(classItem)
      if (branch) updateWordRetest("branch", branch)
      if (classItem.teacher) {
        const teacher = findTeacherByName(classItem.teacher)
        if (teacher && !wordRetest.teacherId) selectTeacher(teacher.id)
        else updateWordRetest("teacherName", wordRetest.teacherName || classItem.teacher)
      }
      if (textbookId && shouldUsePrimaryTextbook && !wordRetest.textbookName) selectTextbook(textbookId, { fillWordRetest: true })
    }
    if (options.fillWithdrawal) {
      const withdrawalStudent = findStudent(form.studentId || "")
      const nextWithdrawalClassContainsStudent = Boolean(
        withdrawalStudent && getStudentRosterClassIds(withdrawalStudent, classes).includes(classItem.id),
      )
      updateWithdrawal("schoolGrade", withdrawal.schoolGrade || classItem.grade)
      if (classItem.teacher) updateWithdrawal("teacherName", withdrawal.teacherName || classItem.teacher)
      if (isWithdrawalClassChange) {
        if (!nextWithdrawalClassContainsStudent) {
          updateForm("studentId", "")
          updateForm("studentName", "")
        }
        clearWithdrawalScheduleSelection()
      }
    }
  }

  const selectTeacher = (teacherId: string) => {
    const teacher = findTeacher(teacherId)
    updateWordRetest("teacherId", teacherId)
    if (!teacherId) {
      updateWordRetest("teacherName", "")
      return
    }
    if (!teacher) return
    updateWordRetest("teacherName", teacher.label)
  }

  const selectTextbook = (textbookId: string, options: { fillWordRetest?: boolean } = {}) => {
    const textbook = findTextbook(textbookId)
    updateForm("textbookId", textbookId)
    if (!textbookId) {
      updateForm("textbookTitle", "")
      if (options.fillWordRetest) updateWordRetest("textbookName", "")
      return
    }
    if (!textbook) return
    updateForm("textbookTitle", textbook.label)
    if (options.fillWordRetest) updateWordRetest("textbookName", textbook.label)
  }

  if (form.type === "registration") {
    const registrationSubjects = parseRegistrationSubjects(form.subject) as RegistrationSubject[]

    if (
      registrationCreateApplicationRendered
      && !editingRegistration
      && registrationPersistence
      && registrationInitialWorkflowDraft
      && registrationResolvedDirectorIds
      && registrationDirectorOptionsBySubject
      && onRegistrationInitialWorkflowChange
      && registrationCloseAction
    ) {
      return (
        <RegistrationApplicationCreate
          onInquiryPartialChange={onInquiryPartialChange}
          form={form}
          draft={registrationInitialWorkflowDraft}
          persistence={registrationPersistence}
          resolvedDirectorIds={registrationResolvedDirectorIds}
          directorOptionsBySubject={registrationDirectorOptionsBySubject}
          subjectCapabilities={registrationSubjectCapabilities || getRegistrationSubjectCompatibilityCapabilities()}
          subjectCapabilityError={registrationSubjectCapabilityError}
          disabled={Boolean(registrationDisabled)}
          schools={schools}
          schoolCatalogStatus={schoolCatalogStatus}
          schoolCatalogError={schoolCatalogError}
          onRetrySchools={onRetrySchools}
          closeAction={registrationCloseAction}
          onFormPatch={updateFormPatch}
          onRegistrationFieldChange={updateRegistration}
          onDraftChange={onRegistrationInitialWorkflowChange}
        />
      )
    }

    return (
      <div className="grid min-w-0">
        <RegistrationFormSection
          sectionKey="inquiry"
          title="문의 정보"
          active
          enabled
        >
          <div className="grid gap-3 md:grid-cols-2">
            {editingRegistration ? (
              <ReadonlyInfoField label="과목" value={registrationSubjects.join(", ") || "-"} />
            ) : (
              <RegistrationFocusTarget focusKey="subject">
                <RegistrationSubjectField
                  label={<RegistrationFieldLabel label="과목" requirement="optional" />}
                  values={registrationSubjects}
                  onChange={(values) => updateForm("subject", serializeRegistrationSubjects(values))}
                />
              </RegistrationFocusTarget>
            )}
            <RegistrationFocusTarget focusKey="studentName">
              <TextField
                label={<RegistrationFieldLabel label="학생명" requirement="optional" />}
                value={form.studentName || ""}
                onChange={(value) => updateForm("studentName", value)}
              />
            </RegistrationFocusTarget>
            <RegistrationFocusTarget focusKey="schoolGrade">
              <TaskListboxField
                label={<RegistrationFieldLabel label="학년" requirement="optional" />}
                value={registration.schoolGrade || ""}
                options={[
                  { value: "", label: "미정" },
                  ...(registration.schoolGrade && !REGISTRATION_GRADE_OPTIONS.includes(registration.schoolGrade)
                    ? [{ value: registration.schoolGrade, label: registration.schoolGrade }]
                    : []),
                  ...REGISTRATION_GRADE_OPTIONS.map((grade) => ({ value: grade, label: grade })),
                ]}
                onChange={(value) => updateRegistration("schoolGrade", value)}
              />
            </RegistrationFocusTarget>
            <TextField
              label={<RegistrationFieldLabel label="학교" requirement="optional" />}
              value={registration.schoolName || ""}
              onChange={(value) => updateRegistration("schoolName", value)}
            />
            <RegistrationFocusTarget focusKey="parentPhone">
              <TextField
                label={<RegistrationFieldLabel label="학부모 전화" requirement="optional" />}
                value={registration.parentPhone || ""}
                inputMode="tel"
                onChange={(value) => updateRegistration("parentPhone", normalizeRegistrationPhone(value))}
              />
            </RegistrationFocusTarget>
            <TextField
              label={<RegistrationFieldLabel label="학생 전화" requirement="optional" />}
              value={registration.studentPhone || ""}
              inputMode="tel"
              onChange={(value) => updateRegistration("studentPhone", normalizeRegistrationPhone(value))}
            />
            <div className="grid min-w-0 gap-1.5" role="group" aria-label="문의일시">
              <RegistrationFieldLabel label="문의일시" requirement="optional" />
              <RegistrationInquiryDateTimePicker
                onPartialChange={onInquiryPartialChange}
                value={registration.inquiryAt}
                disabled={registrationDisabled}
                onChange={(value) => updateRegistration("inquiryAt", seoulDateTimeInputToIso(value))}
              />
            </div>
          </div>
          <TextField
            label="요청 사항"
            value={registration.requestNote || ""}
            onChange={(value) => updateRegistration("requestNote", value)}
          />
        </RegistrationFormSection>

      </div>
    )
  }

  if (form.type === "withdrawal" || form.type === "transfer") return <TransitionRequestFormFields bindings={{
    form,
    withdrawal,
    transfer,
    selectedWithdrawalTeacherId,
    selectedTransferFromTeacherId,
    selectedTransferToTeacherId,
    withdrawalSubjectOptions,
    transferSubjectOptions,
    withdrawalTeacherOptions,
    transferFromTeacherOptions,
    transferToTeacherOptions,
    withdrawalClassOptions,
    transferFromClassOptions,
    transferToClassOptions,
    withdrawalStudentOptions,
    transferStudentOptions,
    selectedWithdrawalClass,
    selectedTransferFromClass,
    selectedTransferToClass,
    findStudent,
    updateWithdrawal,
    updateTransfer,
    updateForm,
    selectClass,
    selectStudent,
    shouldShowManualField,
    syncWithdrawalScheduleSelection,
    syncTransferFromScheduleSelection,
    syncTransferToScheduleSelection,
    selectWithdrawalSubject,
    selectWithdrawalTeacher,
    selectTransferSubject,
    selectTransferFromTeacher,
    selectTransferToTeacher,
    openManualField
  }} />

  if (form.type === "word_retest") {
    const isWordRetestRetryForm = formCompletionIntent?.kind === "word_retest_retry"

    if (step === "word_retest_basic") {
      return (
        <div className="grid gap-3">
          <LinkedSelect
            label="담당선생님"
            value={wordRetest.teacherId || ""}
            options={wordRetestTeacherOptions}
            onChange={(value) => selectTeacher(value)}
            onManualSelect={() => openManualField("wordRetestTeacher")}
            renderOption={(option) => <LinkedSelectedValue label={option.label} />}
            renderSelected={(option) => <LinkedSelectedValue label={option.label} />}
          />
          {shouldShowManualField("wordRetestTeacher", wordRetest.teacherId, wordRetest.teacherName) && <TextField label="담당선생님명" value={wordRetest.teacherName || ""} onChange={(value) => updateWordRetest("teacherName", value)} />}
          <div className="grid gap-3">
            <LinkedSelect
              label="수업"
              value={form.classId || ""}
              options={wordRetestClassOptions}
              onChange={(value) => selectClass(value, { fillWordRetest: true })}
              onManualSelect={() => openManualField("wordRetestClass")}
              renderOption={(option) => {
                const classItem = findClass(option.id)
                return <LinkedSelectedValue label={option.label} pills={[classItem?.teacher, classItem?.room]} />
              }}
              renderSelected={(option) => {
                const classItem = findClass(option.id)
                return <LinkedSelectedValue label={option.label} pills={[classItem?.teacher, classItem?.room]} />
              }}
            />
            <LinkedMultiSelect
              label="학생"
              values={selectedWordRetestStudentIds}
              options={wordRetestStudentOptions}
              onChange={selectWordRetestStudents}
              onManualSelect={() => openManualField("wordRetestStudent")}
              renderOption={(option) => {
                const student = findStudent(option.id)
                return <LinkedSelectedValue label={option.label} pills={[student?.grade, student?.school]} />
              }}
              renderSelected={(option) => {
                const student = findStudent(option.id)
                return <LinkedSelectedValue label={option.label} pills={[student?.grade, student?.school]} />
              }}
            />
          </div>
          {(shouldShowManualField("wordRetestClass", form.classId, wordRetest.className) || shouldShowManualField("wordRetestStudent", form.studentId, wordRetest.studentName)) && (
            <div className="grid gap-3">
              {shouldShowManualField("wordRetestClass", form.classId, wordRetest.className) && <TextField label="수업명" value={wordRetest.className || ""} onChange={(value) => {
                updateWordRetest("className", value)
                updateForm("className", value)
              }} />}
              {shouldShowManualField("wordRetestStudent", form.studentId, wordRetest.studentName) && <TextField label="학생명" value={wordRetest.studentName || ""} onChange={(value) => {
                updateWordRetest("studentName", value)
                updateForm("studentName", value)
              }} />}
            </div>
          )}
          <WordRetestMainExamDateField
            key={selectedWordRetestClassId || "word-retest-main-exam-calendar"}
            label="본시험일"
            value={dateInputValue(wordRetest.testAt || "")}
            onChange={(value) => updateWordRetest("testAt", value)}
            onClear={() => updateWordRetest("testAt", "")}
            classSelected={Boolean(selectedWordRetestClass || (wordRetest.className || "").trim())}
            classScheduleItems={wordRetestClassScheduleItems}
          />
          <div className="grid gap-3">
            <WordRetestExpectedAtField
              key={selectedWordRetestStudentIds.length > 1 ? "word-retest-expected-multiple" : "word-retest-expected-single"}
              value={wordRetest.expectedRetestAt || ""}
              onChange={(value) => updateWordRetest("expectedRetestAt", value)}
              disabled={selectedWordRetestStudentIds.length > 1}
              multiStudent={selectedWordRetestStudentIds.length > 1}
              error={expectedRetestDraftError}
              dateTriggerRef={expectedRetestDateTriggerRef}
              onDraftStateChange={onExpectedRetestDraftStateChange}
            />
            <TaskListboxField label="장소" value={wordRetest.branch || "본관"} options={WORD_RETEST_BRANCH_OPTIONS} onChange={(value) => updateWordRetest("branch", value)} emptyClassName="text-foreground" />
          </div>
        </div>
      )
    }

    if (step === "word_retest_scope") {
      return (
        <div className="grid gap-3">
          <div className="grid gap-3 md:grid-cols-2">
            <LinkedSelect
              label="교재"
              value={form.textbookId || ""}
              options={wordRetestTextbookOptions}
              onChange={(value) => selectTextbook(value, { fillWordRetest: true })}
              onManualSelect={() => openManualField("wordRetestTextbook")}
              listHeader={renderWordRetestTextbookFilters()}
              renderOption={(option) => {
                const textbook = findTextbook(option.id)
                return <LinkedSelectedValue label={option.label} pills={[textbook ? inferWordRetestTextbookSubject(textbook) : "", textbook ? inferWordRetestTextbookGradePill(textbook) : ""]} />
              }}
              renderSelected={(option) => {
                const textbook = findTextbook(option.id)
                return <LinkedSelectedValue label={option.label} pills={[textbook ? inferWordRetestTextbookSubject(textbook) : "", textbook ? inferWordRetestTextbookGradePill(textbook) : ""]} />
              }}
            />
            <TextField label="시험범위" value={wordRetest.unit || ""} onChange={(value) => updateWordRetest("unit", value)} />
          </div>
          {shouldShowManualField("wordRetestTextbook", form.textbookId, wordRetest.textbookName) && <TextField label="교재명" value={wordRetest.textbookName || ""} onChange={(value) => updateWordRetest("textbookName", value)} />}
          <TextField label="메모" value={wordRetest.requestNote || ""} onChange={(value) => updateWordRetest("requestNote", value)} />
          <div className="grid gap-3 md:grid-cols-2">
            <TextField label="출제 개수" value={wordRetest.totalQuestionCount || ""} inputMode="numeric" onChange={(value) => updateWordRetest("totalQuestionCount", value)} />
            <TextField label="커트라인(합격 개수)" value={wordRetest.cutoffQuestionCount || ""} inputMode="numeric" onChange={(value) => updateWordRetest("cutoffQuestionCount", value)} />
          </div>
        </div>
      )
    }

    if (step === "word_retest_scores" && isWordRetestRetryForm) return null

    if (step === "word_retest_scores") {
      return (
        <div className="grid gap-3">
          {wordRetestAbsent ? (
            <div className="flex min-h-10 items-center rounded-md border bg-background px-3 text-sm font-medium text-muted-foreground">
              점수 없음
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-3">
              <WordRetestAttemptScoreField
                label="1차 맞은 개수"
                value={wordRetest.firstScore || ""}
                totalQuestionCount={wordRetest.totalQuestionCount}
                cutoffQuestionCount={wordRetest.cutoffQuestionCount}
                onChange={(value) => updateWordRetest("firstScore", value)}
              />
              <WordRetestAttemptScoreField
                label="2차 맞은 개수"
                value={wordRetest.secondScore || ""}
                totalQuestionCount={wordRetest.totalQuestionCount}
                cutoffQuestionCount={wordRetest.cutoffQuestionCount}
                onChange={(value) => updateWordRetest("secondScore", value)}
              />
              <WordRetestAttemptScoreField
                label="3차 맞은 개수"
                value={wordRetest.thirdScore || ""}
                totalQuestionCount={wordRetest.totalQuestionCount}
                cutoffQuestionCount={wordRetest.cutoffQuestionCount}
                onChange={(value) => updateWordRetest("thirdScore", value)}
              />
            </div>
          )}
        </div>
      )
    }

    return null
  }

  return null
}


function TodoTeamFilterBar({
  options,
  requestedByFilter,
  requestedTeamFilter,
  assigneeFilter,
  assigneeTeamFilter,
  onRequestedByChange,
  onRequestedTeamChange,
  onAssigneeChange,
  onAssigneeTeamChange,
  onFilterOpen,
}: {
  options: TodoFilterOptions
  requestedByFilter: TodoSelectFilterKey
  requestedTeamFilter: TodoSelectFilterKey
  assigneeFilter: TodoSelectFilterKey
  assigneeTeamFilter: TodoSelectFilterKey
  onRequestedByChange: (value: TodoSelectFilterKey) => void
  onRequestedTeamChange: (value: TodoSelectFilterKey) => void
  onAssigneeChange: (value: TodoSelectFilterKey) => void
  onAssigneeTeamChange: (value: TodoSelectFilterKey) => void
  onFilterOpen?: () => void
}) {
  return (
    <div aria-label="할 일 필터" className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
      <TodoFilterListbox label="요청자" allLabel="요청자 전체" value={requestedByFilter} options={options.requestedBy} onChange={onRequestedByChange} onOpen={onFilterOpen} />
      <TodoFilterListbox label="요청팀" allLabel="요청팀 전체" value={requestedTeamFilter} options={options.requestedTeam} onChange={onRequestedTeamChange} onOpen={onFilterOpen} />
      <TodoFilterListbox label="담당자" allLabel="담당자 전체" value={assigneeFilter} options={options.assignee} onChange={onAssigneeChange} onOpen={onFilterOpen} />
      <TodoFilterListbox label="담당팀" allLabel="담당팀 전체" value={assigneeTeamFilter} options={options.assigneeTeam} onChange={onAssigneeTeamChange} onOpen={onFilterOpen} />
    </div>
  )
}

function WordRetestPeriodFilterBar({
  value,
  startDate,
  endDate,
  onChange,
  onStartDateChange,
  onEndDateChange,
}: {
  value: WordRetestPeriodFilter
  startDate: string
  endDate: string
  onChange: (value: WordRetestPeriodFilter) => void
  onStartDateChange: (value: string) => void
  onEndDateChange: (value: string) => void
}) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <div role="group" className="inline-flex max-w-full flex-wrap gap-1" aria-label="단어 재시험 본시험일 기간">
        {WORD_RETEST_PERIOD_FILTERS.map((filter) => (
          <Button
            key={filter.key}
            type="button"
            aria-pressed={value === filter.key}
            aria-label={`${filter.label} 단어 재시험 보기`}
            onClick={() => onChange(filter.key)}
            variant={value === filter.key ? "secondary" : "ghost"}
            size="form"
          >
            {filter.label}
          </Button>
        ))}
      </div>
      {value === "custom" && (
        <div className="grid min-w-0 flex-1 gap-2 sm:max-w-sm sm:grid-cols-2">
          <DatePickerControl
            value={startDate}
            onChange={onStartDateChange}
            placeholder="시작일"
            ariaLabel="단어 재시험 기간 시작일"
          />
          <DatePickerControl
            value={endDate}
            onChange={onEndDateChange}
            placeholder="종료일"
            ariaLabel="단어 재시험 기간 종료일"
          />
          {getOpsTaskPeriodDraftError(startDate, endDate) ? (
            <p role="alert" className="col-span-full text-sm text-destructive">{getOpsTaskPeriodDraftError(startDate, endDate)}</p>
          ) : null}
        </div>
      )}
    </div>
  )
}

function WordRetestFilterBar({
  options,
  teacherFilter,
  classFilter,
  onTeacherChange,
  onClassChange,
  onFilterOpen,
}: {
  options: WordRetestFilterOptions
  teacherFilter: WordRetestSelectFilterKey
  classFilter: WordRetestSelectFilterKey
  onTeacherChange: (value: WordRetestSelectFilterKey) => void
  onClassChange: (value: WordRetestSelectFilterKey) => void
  onFilterOpen?: () => void
}) {
  return (
    <>
      <div className={DATA_TABLE_FILTER_FIELD_CLASS_NAME}><TodoFilterListbox label="담당선생님" allLabel="담당선생님 전체" unavailableSelectionLabel="선택한 선생님" value={teacherFilter} options={options.teacher} onChange={onTeacherChange} onOpen={onFilterOpen} /></div>
      <div className={DATA_TABLE_FILTER_FIELD_CLASS_NAME}><TodoFilterListbox label="수업" allLabel="수업 전체" unavailableSelectionLabel="선택한 수업" value={classFilter} options={options.class} onChange={onClassChange} onOpen={onFilterOpen} /></div>
    </>
  )
}

function TodoFilterListbox({
  label,
  allLabel,
  unavailableSelectionLabel,
  value,
  options,
  onChange,
  onOpen,
}: {
  label: string
  allLabel: string
  unavailableSelectionLabel?: string
  value: string
  options: TodoFilterOption[]
  onChange: (value: string) => void
  onOpen?: () => void
}) {
  const fieldId = useId()
  const listId = useId()
  const [open, setOpen] = useState(false)
  const allOption = { value: "all", label: allLabel, count: 0 }
  const listboxOptions = [allOption, ...options]
  // A missing facet does not clear the filter. Never cache its old name or add
  // an unavailable option; show only a non-identifying selection label.
  const selectedOption = listboxOptions.find((option) => option.value === value) ||
    { value, label: unavailableSelectionLabel || allLabel, count: 0 }

  function selectOption(nextValue: string) {
    onChange(nextValue)
    setOpen(false)
  }

  return (
    <div
      className="relative grid min-w-0 gap-1 text-xs font-medium text-muted-foreground"
      onBlur={(event) => {
        const nextTarget = event.relatedTarget
        if (nextTarget instanceof Node && event.currentTarget.contains(nextTarget)) return
        setOpen(false)
      }}
    >
      <span id={fieldId}>{label}</span>
      <button
        type="button"
        aria-labelledby={fieldId}
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((current) => {
          if (!current) onOpen?.()
          return !current
        })}
        className={[
          "flex h-9 min-w-0 items-center justify-between gap-2 rounded-md border border-input bg-background px-2.5 text-left text-sm text-foreground shadow-[inset_0_1px_1px_oklch(0.2_0.015_260/0.03)] outline-none transition dark:bg-card/55",
          open ? "border-ring ring-2 ring-ring/40" : "hover:border-ring/50",
        ].join(" ")}
      >
        <span className="min-w-0 truncate">{selectedOption.label}{selectedOption.count ? ` ${selectedOption.count}` : ""}</span>
        <ChevronDown className={["size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none", open ? "rotate-180" : ""].join(" ")} />
      </button>
      {open && (
        <div
          id={listId}
          role="listbox"
          aria-labelledby={fieldId}
          className="absolute left-0 right-0 top-full z-40 mt-1 max-h-64 overflow-auto overscroll-contain rounded-[var(--radius-surface)] border border-border/80 bg-popover p-1 text-popover-foreground shadow-[var(--shadow-popover)]"
        >
          {listboxOptions.map((option) => {
            const selected = option.value === value
            return (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={selected}
                onClick={() => selectOption(option.value)}
                className={[
                  "flex w-full items-center justify-between gap-2 rounded px-2.5 py-2 text-left text-sm outline-none transition-colors",
                  selected ? "bg-primary/10 text-primary" : "hover:bg-muted",
                ].join(" ")}
              >
                <span className="min-w-0 truncate">{option.label}{option.count ? ` ${option.count}` : ""}</span>
                {selected && <Check className="size-4 shrink-0" />}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

function EmptyTaskState({
  icon,
  label,
  actionLabel = "추가",
  showAction = true,
  onCreate,
}: {
  icon: ReactNode
  label: string
  actionLabel?: string
  showAction?: boolean
  onCreate: () => void
}) {
  return (
    <Empty className="min-h-48 border-0 p-6">
      <EmptyHeader className="gap-2">
        <EmptyMedia variant="icon" className="text-muted-foreground">
          {icon}
        </EmptyMedia>
        <EmptyTitle className="text-sm text-muted-foreground">{label}</EmptyTitle>
      </EmptyHeader>
      {showAction && (
        <EmptyContent className="gap-2">
          <Button type="button" size="sm" onClick={onCreate}>
            <Plus className="size-4" />
            {actionLabel}
          </Button>
        </EmptyContent>
      )}
    </Empty>
  )
}

function WordRetestStatusBadge({ value, taskStatus, wordRetest }: { value?: string; taskStatus?: OpsTaskStatus; wordRetest?: OpsTaskInput["wordRetest"] }) {
  const statusValue = String(value || "not_started").trim() || "not_started"
  const scoreResult = taskStatus === "review_requested" || taskStatus === "done" ? getWordRetestScoreResult(wordRetest) : null
  const toneClass = scoreResult === "failed"
    ? "border-destructive/25 bg-destructive/10 text-destructive"
    : statusValue === "done" || scoreResult === "passed"
      ? "border-primary/25 bg-primary/10 text-primary"
      : statusValue === "absent"
      ? "border-destructive/25 bg-destructive/10 text-destructive"
      : statusValue === "in_progress"
        ? "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200"
        : "border-muted-foreground/20 bg-muted/50 text-muted-foreground"

  return (
    <span className={["inline-flex h-7 items-center rounded-full border px-2.5 text-xs font-semibold", toneClass].join(" ")}>
      {getWordRetestStatusLabel(statusValue, taskStatus, wordRetest)}
    </span>
  )
}

function WordRetestLineageBadges({ wordRetest }: { wordRetest?: OpsTaskInput["wordRetest"] }) {
  return (
    <>
      {wordRetest?.retryOfTaskId && <Badge variant="outline">재재시험</Badge>}
      {wordRetest?.retryTaskId && <Badge variant="secondary">재재시험 추가됨</Badge>}
    </>
  )
}

function WordRetestScoreResultCell({ wordRetest }: { wordRetest?: OpsTaskInput["wordRetest"] }) {
  if (isWordRetestAbsent(wordRetest)) {
    return <span className="text-sm text-muted-foreground">미응시</span>
  }

  const scorePercent = getWordRetestScorePercent(wordRetest)
  const scoreResult = getWordRetestScoreResult(wordRetest)
  if (scorePercent === null && scoreResult === null) {
    return <span className="text-sm text-muted-foreground">-</span>
  }

  const resultToneClass = scoreResult === "passed"
    ? "border-primary/25 bg-primary/10 text-primary"
    : scoreResult === "failed"
      ? "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200"
      : "border-muted-foreground/20 bg-muted/40 text-muted-foreground"

  return (
    <span className="flex min-w-0 flex-wrap items-center gap-1">
      {scorePercent !== null && (
        <span className="inline-flex h-7 items-center rounded-full border border-muted-foreground/20 bg-muted/40 px-2.5 text-xs font-semibold text-muted-foreground">
          {scorePercent}점
        </span>
      )}
      {scoreResult && (
        <span className={["inline-flex h-7 items-center rounded-full border px-2.5 text-xs font-semibold", resultToneClass].join(" ")}>
          {scoreResult === "passed" ? "통과" : "재시험"}
        </span>
      )}
    </span>
  )
}

function WordRetestInlineScoreEditor({
  task,
  draft,
  disabled,
  mobile = false,
  onDraftChange,
  onSave,
}: {
  task: OpsTask
  draft: WordRetestScoreDraft
  disabled: boolean
  mobile?: boolean
  onDraftChange: (task: OpsTask, key: keyof WordRetestScoreDraft, value: string) => void
  onSave: (task: OpsTask) => void
}) {
  const dirty = isWordRetestScoreDraftDirty(task, draft)
  const absent = isWordRetestAbsent(task.wordRetest)

  if (absent) {
    return <span className="text-sm font-medium text-muted-foreground">미응시</span>
  }

  return (
    <span className="grid min-w-0 md:min-w-[13.5rem] grid-cols-[repeat(3,minmax(2.5rem,1fr))_auto] items-center gap-1">
      {([
        ["firstScore", "1차"],
        ["secondScore", "2차"],
        ["thirdScore", "3차"],
      ] as const).map(([key, label]) => (
        <label key={key} className="grid min-w-0 gap-1">
          <span className="text-xs text-muted-foreground md:sr-only">{label}</span>
        <Input
          value={draft[key]}
          inputMode="numeric"
          aria-label={`${getWordRetestStudentLabel(task)} ${label} 점수`}
          placeholder={mobile ? "—" : label}
          disabled={disabled}
          onChange={(event) => onDraftChange(task, key, event.target.value)}
          className="h-11 min-w-0 px-2 text-base md:h-8 md:text-xs"
        />
        </label>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled || !dirty}
        onClick={() => onSave(task)}
        className="h-11 self-end px-3 md:h-8 md:px-2 md:text-xs"
      >
        저장
      </Button>
    </span>
  )
}

function TodoTaskCard({
  task,
  onOpen,
  onStatusChange,
  statusActionDisabled,
}: {
  task: OpsTask
  onOpen: (task: OpsTask) => void
  onStatusChange: (task: OpsTask, status: OpsTaskStatus) => void
  statusActionDisabled: boolean
}) {
  const nextAction = getNextTaskStatusAction(task)
  const requesterLabel = [task.requestedByLabel || "미지정", task.requestedTeam || "미지정"].join(" / ")
  const assigneeLabel = [task.assigneeLabel || "미지정", task.assigneeTeam || "미지정"].join(" / ")

  return (
    <article className="grid gap-3 rounded-md border bg-background p-3 text-sm shadow-xs">
      <div className="flex min-w-0 items-center justify-between gap-2">
        <span className="flex min-w-0 flex-wrap items-center gap-1.5">
          <TaskStatusBadge status={task.status} />
          <TodoPriorityBadge priority={task.priority} showNormal />
          <AutoSyncInlineBadge task={task} />
        </span>
        <span className="shrink-0 text-xs font-medium text-muted-foreground">{getTodoActionLabel(task)}</span>
      </div>

      <button
        type="button"
        aria-label={`${task.title} 상세 보기`}
        onClick={() => onOpen(task)}
        className="min-w-0 text-left hover:text-primary"
      >
        <span className={[
          "block truncate text-base font-semibold",
          isClosedOpsTask(task) ? "text-muted-foreground line-through" : "",
        ].filter(Boolean).join(" ")}
        >
          {task.title}
        </span>
      </button>

      <div className="grid gap-2 text-xs text-muted-foreground sm:grid-cols-2">
        <span className="min-w-0">
          <span className="mb-0.5 block font-medium text-foreground">요청</span>
          <span className="block truncate">{requesterLabel}</span>
        </span>
        <span className="min-w-0">
          <span className="mb-0.5 block font-medium text-foreground">담당</span>
          <span className="block truncate">{assigneeLabel}</span>
        </span>
        <span className="min-w-0 sm:col-span-2">
          <span className="mb-0.5 block font-medium text-foreground">시작/마감</span>
          <TodoDateSummary task={task} />
        </span>
      </div>

      {nextAction && (
        <Button
          type="button"
          variant={nextAction.status === "done" ? "default" : "outline"}
          size="sm"
          className="w-full"
          onClick={() => onStatusChange(task, nextAction.status)}
          disabled={statusActionDisabled}
        >
          {nextAction.label}
        </Button>
      )}
    </article>
  )
}

function TaskListSkeleton({ showType }: { showType: boolean }) {
  const gridClass = showType
    ? "md:grid-cols-[88px_88px_minmax(220px,1fr)_120px_120px_120px_150px]"
    : "md:grid-cols-[88px_140px_minmax(220px,1fr)_150px_150px_96px_120px]"

  return (
    <div className="overflow-hidden rounded-md border" aria-label="불러오는 중">
      <div className={`hidden border-b bg-muted/40 px-3 py-2 md:grid ${gridClass}`}>
        {Array.from({ length: 7 }).map((_, index) => (
          <span key={index} className="h-3 w-16 rounded bg-muted" />
        ))}
      </div>
      {Array.from({ length: 4 }).map((_, index) => (
        <div key={index} className={`grid gap-2 border-b px-3 py-3 last:border-b-0 md:items-center md:gap-0 ${gridClass}`}>
          {showType && <span className="size-6 rounded-full bg-muted" />}
          {!showType && <span className="h-5 w-12 rounded bg-muted" />}
          {showType && <span className="h-5 w-14 rounded bg-muted" />}
          {!showType && <span className="h-4 w-24 rounded bg-muted" />}
          <span className="grid gap-1.5">
            <span className="h-4 w-3/4 rounded bg-muted" />
            <span className="h-3 w-1/2 rounded bg-muted md:hidden" />
          </span>
          <span className="h-4 w-20 rounded bg-muted" />
          {showType && <span className="h-4 w-20 rounded bg-muted" />}
          <span className="h-4 w-24 rounded bg-muted" />
          {!showType && <span className="h-4 w-24 rounded bg-muted" />}
          {!showType && <span className="h-8 w-20 rounded bg-muted md:justify-self-end" />}
          {showType && <span className="h-8 w-24 rounded bg-muted md:justify-self-end" />}
        </div>
      ))}
    </div>
  )
}

function TaskList({
  tasks,
  todayKey,
  onOpen,
  onEdit,
  onStatusChange,
  onRegistrationPipelineAdvance,
  statusActionDisabled = false,
  onCreate,
  emptyLabel = "항목 없음",
  emptyActionLabel,
  showEmptyAction = true,
  showType = true,
  sortKey = "due",
  onSortChange = noopTodoSortChange,
  completionBlockersByTaskId = EMPTY_COMPLETION_BLOCKERS_BY_TASK_ID,
}: {
  tasks: OpsTask[]
  todayKey: string
  onOpen: (task: OpsTask) => void
  onEdit: (task: OpsTask, blockers?: string[]) => void
  onStatusChange: (task: OpsTask, status: OpsTaskStatus) => void
  onRegistrationPipelineAdvance: (task: OpsTask, pipelineStatus: string) => void
  statusActionDisabled?: boolean
  onCreate: () => void
  emptyLabel?: string
  emptyActionLabel?: string
  showEmptyAction?: boolean
  showType?: boolean
  sortKey?: TodoSortKey
  onSortChange?: (key: TodoSortKey) => void
  completionBlockersByTaskId?: OperationCompletionBlockerMap
}) {
  if (tasks.length === 0) {
    return (
      <EmptyTaskState
        icon={<Inbox className="size-5" />}
        label={emptyLabel}
        actionLabel={emptyActionLabel || (showType ? "추가" : "빠른 추가")}
        showAction={showEmptyAction}
        onCreate={onCreate}
      />
    )
  }

  const hasOperationRows = tasks.some((task) => task.type !== "general")
  const showTypeColumn = showType
  const isTodoList = !hasOperationRows
  const [statusColumn, priorityColumn, dueColumn] = TODO_TABLE_SORT_COLUMNS
  const gridClass = hasOperationRows
    ? showTypeColumn
      ? "md:grid-cols-[88px_88px_minmax(220px,1fr)_120px_120px_120px_150px]"
      : "md:grid-cols-[88px_minmax(220px,1fr)_120px_120px_120px_150px]"
    : "md:grid-cols-[88px_140px_minmax(220px,1fr)_150px_150px_96px_120px]"
  const header = (
    <div className={`hidden border-b bg-muted/50 px-3 py-2 text-xs font-medium text-muted-foreground md:grid xl:grid ${gridClass}`}>
      {isTodoList ? (
        <>
          <TodoSortableHeaderButton column={priorityColumn} sortKey={sortKey} onSortChange={() => onSortChange("priority")} />
          <TodoSortableHeaderButton column={dueColumn} sortKey={sortKey} onSortChange={() => onSortChange("due")} />
          <span>제목</span>
          <span>요청자/요청팀</span>
          <span>담당자/담당팀</span>
          <TodoSortableHeaderButton column={statusColumn} sortKey={sortKey} onSortChange={() => onSortChange("status")} />
          <span className="text-right">다음 액션</span>
        </>
      ) : (
        <>
          <span>상태</span>
          {showTypeColumn && <span>유형</span>}
          <span>업무</span>
          <span>담당</span>
          {hasOperationRows && <span>학생</span>}
          <span>기한</span>
          {hasOperationRows && <span className="text-right">다음 액션</span>}
        </>
      )}
    </div>
  )
  const rows = tasks.map((task) => (
    <TaskListRow
      key={task.id}
      task={task}
      todayKey={todayKey}
      onOpen={onOpen}
      onEdit={onEdit}
      onStatusChange={onStatusChange}
      onRegistrationPipelineAdvance={onRegistrationPipelineAdvance}
      statusActionDisabled={statusActionDisabled}
      showType={showTypeColumn}
      todoControls={!showType}
      showOperationColumns={hasOperationRows}
      completionBlockers={completionBlockersByTaskId.get(task.id) || EMPTY_COMPLETION_BLOCKERS}
    />
  ))

  if (isTodoList) {
    return (
      <div className="grid gap-2">
        <div data-testid="todo-mobile-task-list" className="grid gap-2 xl:hidden">
          {tasks.map((task) => (
            <TodoTaskCard
              key={task.id}
              task={task}
              onOpen={onOpen}
              onStatusChange={onStatusChange}
              statusActionDisabled={statusActionDisabled}
            />
          ))}
        </div>
        <div data-testid="todo-table-task-list" className="hidden overflow-hidden rounded-md border xl:block">
          {header}
          {rows}
        </div>
      </div>
    )
  }

  return (
    <div className="overflow-hidden rounded-md border">
      {hasOperationRows && header}
      {rows}
    </div>
  )
}

function WordRetestTaskList({
  isColumnVisible,
  tasks,
  initialSort,
  mode,
  onOpen,
  onEdit,
  onExpectedQuickEdit,
  teachers,
  showTeacherAccountWarning,
  onStatusChange,
  onComplete,
  onRetry,
  scoreDrafts,
  onScoreDraftChange,
  onScoreSave,
  statusActionDisabled = false,
  selectedTaskIds,
  canSelectTask,
  onSelectTask,
  onSelectAll,
  onCreate,
  emptyLabel = "단어 재시험 없음",
  emptyActionLabel = "추가",
  showEmptyAction = true,
  completionBlockersByTaskId = EMPTY_COMPLETION_BLOCKERS_BY_TASK_ID,
  serverPaged = false,
  onPageSortChange,
}: {
  isColumnVisible: (columnId: string) => boolean
  tasks: OpsTask[]
  initialSort?: { column: string | null; direction: "asc" | "desc" | null }
  mode: WordRetestMode
  onOpen: (task: OpsTask) => void
  onEdit: (task: OpsTask, blockers?: string[]) => void
  onExpectedQuickEdit: (task: OpsTask) => void
  teachers: OpsTeacherOption[]
  showTeacherAccountWarning: boolean
  onStatusChange: (task: OpsTask, status: OpsTaskStatus) => void
  onComplete: (task: OpsTask) => void
  onRetry: (task: OpsTask, retryReason: WordRetestRetryReason) => void
  scoreDrafts: Record<string, WordRetestScoreDraft>
  onScoreDraftChange: (task: OpsTask, key: keyof WordRetestScoreDraft, value: string) => void
  onScoreSave: (task: OpsTask) => void
  statusActionDisabled?: boolean
  selectedTaskIds: Set<string>
  canSelectTask: (task: OpsTask) => boolean
  onSelectTask: (task: OpsTask, selected: boolean) => void
  onSelectAll: (selected: boolean, tasks: OpsTask[]) => void
  onCreate: () => void
  emptyLabel?: string
  emptyActionLabel?: string
  showEmptyAction?: boolean
  completionBlockersByTaskId?: OperationCompletionBlockerMap
  serverPaged?: boolean
  onPageSortChange?: (sort: { column: string | null; direction: "asc" | "desc" | null }) => void
}) {
  const mobile = useIsMobile()
  const [columnWidths, setColumnWidths] = useState<Record<WordRetestTableColumnKey, number>>(WORD_RETEST_TABLE_COLUMN_WIDTHS)
  const [wordRetestTableSort, setWordRetestTableSort] = useState<WordRetestTableSort>(() => initialSort?.column && initialSort.direction
    ? { columnKey: initialSort.column as WordRetestTableColumnKey, direction: initialSort.direction } : null)
  const visibleColumns = WORD_RETEST_COLUMNS.filter(column => isColumnVisible(column.id))
  const gridTemplateColumns = getWordRetestTableGridTemplate(columnWidths, visibleColumns)
  const gridTemplateStyle = { "--word-retest-grid-template": gridTemplateColumns } as CSSProperties
  const visibleWordRetestTasks = useMemo(() => {
    if (serverPaged) return tasks
    if (!wordRetestTableSort) return tasks

    return [...tasks].sort((left, right) => {
      const leftValue = getWordRetestTableValue(left, wordRetestTableSort.columnKey)
      const rightValue = getWordRetestTableValue(right, wordRetestTableSort.columnKey)
      const result = leftValue.localeCompare(rightValue, "ko", { numeric: true })
      return wordRetestTableSort.direction === "asc" ? result : -result
    })
  }, [serverPaged, tasks, wordRetestTableSort])

  useEffect(() => {
    onPageSortChange?.({
      column: wordRetestTableSort?.columnKey || null,
      direction: wordRetestTableSort?.direction || null,
    })
  }, [onPageSortChange, wordRetestTableSort])
  const selectableTasks = useMemo(() => visibleWordRetestTasks.filter(canSelectTask), [canSelectTask, visibleWordRetestTasks])
  const selectedTasks = useMemo(() => visibleWordRetestTasks.filter((task) => selectedTaskIds.has(task.id) && canSelectTask(task)), [canSelectTask, selectedTaskIds, visibleWordRetestTasks])
  const allVisibleSelected = selectableTasks.length > 0 && selectableTasks.every((task) => selectedTaskIds.has(task.id))
  const partiallySelected = selectedTasks.length > 0 && !allVisibleSelected

  function handleHeaderSelect(columnKey: WordRetestTableColumnKey) {
    if (columnKey === "select" || columnKey === "action") return
    setWordRetestTableSort((current) => {
      if (!current || current.columnKey !== columnKey) return { columnKey, direction: "asc" }
      if (current.direction === "asc") return { columnKey, direction: "desc" }
      return null
    })
  }

  function startColumnResize(key: WordRetestTableColumnKey, event: ReactPointerEvent<HTMLButtonElement>) {
    event.preventDefault()
    const startX = event.clientX
    const startWidth = columnWidths[key]

    function handlePointerMove(moveEvent: PointerEvent) {
      const nextWidth = Math.max(WORD_RETEST_TABLE_COLUMN_MIN_WIDTHS[key], startWidth + moveEvent.clientX - startX)
      setColumnWidths((current) => ({ ...current, [key]: nextWidth }))
    }

    function handlePointerUp() {
      window.removeEventListener("pointermove", handlePointerMove)
      window.removeEventListener("pointerup", handlePointerUp)
    }

    window.addEventListener("pointermove", handlePointerMove)
    window.addEventListener("pointerup", handlePointerUp)
  }

  if (tasks.length === 0) {
    return (
      <EmptyTaskState
        icon={<FileText className="size-5" />}
        label={emptyLabel}
        actionLabel={emptyActionLabel}
        showAction={showEmptyAction}
        onCreate={onCreate}
      />
    )
  }

  return (
    <div className="min-w-0">
      <div role={mobile ? undefined : "table"} aria-label="단어 재시험 목록" className="grid gap-2.5 bg-muted/50 p-3 md:block md:overflow-x-auto md:bg-background md:p-0">
      {!mobile && <div role="row" className="grid min-h-[var(--table-header-height)] min-w-max items-center gap-3 border-b bg-muted px-3 py-2 text-xs text-muted-foreground [grid-template-columns:var(--word-retest-grid-template)]" style={gridTemplateStyle}>
        {visibleColumns.map(column => column.id === "select" ? <span key={column.id} role="columnheader">
          <DataTableSelectionCheckbox aria-label="보이는 단어 재시험 전체 선택" checked={allVisibleSelected || (partiallySelected && "indeterminate")} disabled={selectableTasks.length === 0 || statusActionDisabled} onCheckedChange={checked => onSelectAll(checked === true, visibleWordRetestTasks)} />
        </span> : <WordRetestResizableHeaderCell key={column.id} label={column.label} columnKey={column.id} sort={wordRetestTableSort} onHeaderSelect={handleHeaderSelect} onResizeStart={startColumnResize}
          onResizeByKeyboard={(key, delta) => setColumnWidths(current => ({...current, [key]: Math.max(WORD_RETEST_TABLE_COLUMN_MIN_WIDTHS[key], current[key] + delta)}))} />)}
      </div>}
      {visibleWordRetestTasks.map((task) => (
        <WordRetestTaskRow
          key={task.id}
          task={task}
          mobile={mobile}
          mode={mode}
          completionBlockers={completionBlockersByTaskId.get(task.id) || EMPTY_COMPLETION_BLOCKERS}
	          onOpen={onOpen}
	          onEdit={onEdit}
            onExpectedQuickEdit={onExpectedQuickEdit}
            teachers={teachers}
            showTeacherAccountWarning={showTeacherAccountWarning}
          onStatusChange={onStatusChange}
          onComplete={onComplete}
          onRetry={onRetry}
          scoreDraft={scoreDrafts[task.id]}
          onScoreDraftChange={onScoreDraftChange}
          onScoreSave={onScoreSave}
          statusActionDisabled={statusActionDisabled}
          selected={selectedTaskIds.has(task.id)}
          selectable={canSelectTask(task)}
          onSelectTask={onSelectTask}
          visibleColumns={visibleColumns}
          gridTemplateColumns={gridTemplateColumns}
        />
      ))}
      </div>
    </div>
  )
}

function WordRetestResizableHeaderCell({
  label,
  columnKey,
  align = "left",
  sort,
  onHeaderSelect,
  onResizeStart,
  onResizeByKeyboard,
}: {
  label: string
  columnKey: WordRetestTableColumnKey
  align?: "left" | "right"
  sort: WordRetestTableSort
  onHeaderSelect: (columnKey: WordRetestTableColumnKey) => void
  onResizeByKeyboard: (key: WordRetestTableColumnKey, delta: number) => void
  onResizeStart: (key: WordRetestTableColumnKey, event: ReactPointerEvent<HTMLButtonElement>) => void
}) {
  const isActiveSort = sort?.columnKey === columnKey
  const SortIcon = isActiveSort ? (sort.direction === "asc" ? ArrowUp : ArrowDown) : ChevronsUpDown
  const sortable = columnKey !== "select" && columnKey !== "action"
  const ariaSort = !isActiveSort ? "none" : sort.direction === "asc" ? "ascending" : "descending"

  return (
    <span role="columnheader" aria-sort={ariaSort} className={["relative min-w-0 pr-2", align === "right" ? "text-right" : ""].join(" ")}>
      <button
        type="button"
        disabled={!sortable}
        aria-label={`${label} 정렬`}
        onClick={() => onHeaderSelect(columnKey)}
        className={[
          "flex w-full min-w-0 items-center gap-1 text-left hover:text-foreground disabled:pointer-events-none disabled:opacity-60",
          align === "right" ? "justify-end text-right" : "",
        ].join(" ")}
      >
        <span className="block truncate">{label}</span>
        {sortable ? <SortIcon className="size-3.5 shrink-0" aria-hidden="true" /> : null}
      </button>
      <button
        type="button"
        aria-label={`${label} 열 너비 조절`}
        onPointerDown={(event) => onResizeStart(columnKey, event)}
        onKeyDown={event => {
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return
          event.preventDefault()
          onResizeByKeyboard(columnKey, event.key === "ArrowLeft" ? -16 : 16)
        }}
        className="absolute -right-1 top-1/2 h-5 w-2 -translate-y-1/2 cursor-col-resize rounded-full hover:bg-primary/25 focus-visible:bg-primary/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
    </span>
  )
}

function shouldIgnoreWordRetestRowOpen(target: EventTarget | null) {
  if (!(target instanceof Element)) return false
  return Boolean(target.closest("button, input, label, textarea, select, a, [data-word-retest-interactive='true']"))
}

const WordRetestTaskRow = memo(function WordRetestTaskRow({
  task,
  mobile,
  mode,
  completionBlockers,
  onOpen,
  onEdit,
  onExpectedQuickEdit,
  teachers,
  showTeacherAccountWarning,
  onStatusChange,
  onComplete,
  onRetry,
  scoreDraft,
  onScoreDraftChange,
  onScoreSave,
  statusActionDisabled,
  selected,
  selectable,
  onSelectTask,
  gridTemplateColumns,
  visibleColumns,
}: {
  task: OpsTask
  mobile: boolean
  mode: WordRetestMode
  completionBlockers: string[]
  onOpen: (task: OpsTask) => void
  onEdit: (task: OpsTask, blockers?: string[]) => void
  onExpectedQuickEdit: (task: OpsTask) => void
  teachers: OpsTeacherOption[]
  showTeacherAccountWarning: boolean
  onStatusChange: (task: OpsTask, status: OpsTaskStatus) => void
  onComplete: (task: OpsTask) => void
  onRetry: (task: OpsTask, retryReason: WordRetestRetryReason) => void
  scoreDraft?: WordRetestScoreDraft
  onScoreDraftChange: (task: OpsTask, key: keyof WordRetestScoreDraft, value: string) => void
  onScoreSave: (task: OpsTask) => void
  statusActionDisabled: boolean
  selected: boolean
  selectable: boolean
  onSelectTask: (task: OpsTask, selected: boolean) => void
  gridTemplateColumns: string
  visibleColumns: typeof WORD_RETEST_COLUMNS
}) {
  const wordRetest = task.wordRetest || {}
  const primaryActions = getWordRetestPrimaryActions(task, mode, completionBlockers)
  const branch = getWordRetestBranch(task)
  const teacherLabel = getWordRetestTeacherLabel(task)
  const classLabel = getWordRetestClassLabel(task)
  const studentLabel = getWordRetestStudentLabel(task)
  const textbookLabel = getWordRetestTextbookLabel(task)
  const unitLabel = getWordRetestUnitLabel(task)
  const note = getWordRetestNote(task)
  const expectedRetestLabel = formatWordRetestExpectedAt(wordRetest.expectedRetestAt)
  const teacherAccountLinkRequired = showTeacherAccountWarning
    && needsWordRetestTeacherAccountLink(task, teachers)
  const absent = isWordRetestAbsent(wordRetest)
  const scoreEditingAllowed = task.status === "in_progress"
    && wordRetest.retestStatus === "in_progress"
  const resolvedScoreDraft = scoreDraft || getWordRetestScoreDraft(task)
  const scorePreviewWordRetest = { ...wordRetest, ...resolvedScoreDraft }

  if (mobile) {
    return (
      <article data-word-retest-mobile-row={task.id} data-state={selected ? "selected" : undefined} className={DATA_TABLE_MOBILE_ITEM_CLASS_NAME}>
        <div className="flex items-start justify-between gap-3">
          <div className="grid min-w-0 gap-1.5">
            <button type="button" aria-label={`${studentLabel} 단어 재시험 수정`} onClick={() => onOpen(task)}
              className="min-w-0 rounded-md text-left text-base font-semibold leading-6 [overflow-wrap:anywhere] hover:text-primary focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">{studentLabel}</button>
            <div className="flex flex-wrap items-center gap-1.5">
              <WordRetestStatusBadge value={wordRetest.retestStatus} taskStatus={task.status} wordRetest={wordRetest} />
              <WordRetestLineageBadges wordRetest={wordRetest} />
            </div>
          </div>
          <DataTableSelectionCheckbox aria-label={`${studentLabel} 단어 재시험 선택`} checked={selected}
            disabled={!selectable || statusActionDisabled} onCheckedChange={(checked) => onSelectTask(task, checked === true)} className="-mr-2 -mt-1" />
        </div>
        <p className="mt-2 text-sm leading-5 text-muted-foreground [overflow-wrap:anywhere]">{classLabel} · {teacherLabel}</p>
        {teacherAccountLinkRequired ? <p className="mt-1 text-xs text-destructive">담당선생님 계정 연결 필요</p> : null}
        <button type="button" aria-label={`${studentLabel} 응시예정일시 ${expectedRetestLabel} 수정`} onClick={() => onExpectedQuickEdit(task)}
          className="mt-2 flex min-h-11 w-full items-center justify-between gap-2 rounded-md text-left text-sm focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 hover:text-primary">
          <span className="min-w-0"><span className="mr-2 text-xs text-muted-foreground">응시예정</span><span className="font-medium">{expectedRetestLabel}</span></span>
          <span className="shrink-0 text-xs text-muted-foreground">{branch}</span>
        </button>
        <div className="mt-2 grid gap-2 border-t border-border/70 pt-3" data-word-retest-score-section="true">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">출제 {wordRetest.totalQuestionCount || "—"}개 · 커트라인 {wordRetest.cutoffQuestionCount || "—"}개</span>
            {absent || getWordRetestScorePercent(scorePreviewWordRetest) !== null ? <WordRetestScoreResultCell wordRetest={scorePreviewWordRetest} /> : null}
          </div>
          {scoreEditingAllowed && !absent && !isClosedOpsTask(task) ? <WordRetestInlineScoreEditor task={task} draft={resolvedScoreDraft} mobile
            disabled={statusActionDisabled || absent || isClosedOpsTask(task) || !scoreEditingAllowed}
            onDraftChange={onScoreDraftChange} onSave={onScoreSave} /> : [resolvedScoreDraft.firstScore, resolvedScoreDraft.secondScore, resolvedScoreDraft.thirdScore].some((score) => score !== "") ? (
              <dl className="grid grid-cols-3 gap-2 text-sm">
                {[["1차", resolvedScoreDraft.firstScore], ["2차", resolvedScoreDraft.secondScore], ["3차", resolvedScoreDraft.thirdScore]].map(([label, score]) => (
                  <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 tabular-nums">{score || "—"}</dd></div>
                ))}
              </dl>
            ) : null}
          {primaryActions.length ? <div className="flex flex-wrap gap-2 [&_[data-slot=button]]:h-11 [&_[data-slot=button]]:flex-1">
            {primaryActions.map((action) => <WordRetestRoleActionButton key={`${action.kind}-${action.label}`} task={task} action={action}
              onEdit={onEdit} onStatusChange={onStatusChange} onComplete={onComplete} onRetry={onRetry} disabled={statusActionDisabled} />)}
          </div> : null}
        </div>
        <details className="group/details mt-3 border-t border-border/70 pt-1">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-md text-xs font-medium text-muted-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
            <span className="min-w-0 truncate">시험 정보 · {unitLabel}</span>
            <ChevronRight aria-hidden="true" className="size-4 shrink-0 group-open/details:rotate-90" />
          </summary>
          <dl className="grid gap-3 pb-2 text-sm">
            {[["본시험일", dateOnlyLabel(wordRetest.testAt || task.dueAt || "")], ["교재", textbookLabel], ["시험범위", unitLabel], ["메모", note || "—"]].map(([label, value]) => (
              <div key={label} className="grid grid-cols-[4rem_minmax(0,1fr)] gap-3"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{value}</dd></div>
            ))}
          </dl>
        </details>
      </article>
    )
  }

  const cells: Record<WordRetestTableColumnKey, ReactNode> = {
    select: <DataTableSelectionCheckbox aria-label={`${studentLabel} 단어 재시험 선택`} checked={selected} disabled={!selectable || statusActionDisabled} onCheckedChange={checked => onSelectTask(task, checked === true)} />,
    student: <button type="button" aria-label={`${studentLabel} 단어 재시험 수정`} onClick={() => onOpen(task)} className="w-full break-words text-left font-semibold hover:text-primary focus-visible:ring-2 focus-visible:ring-ring">{studentLabel}{teacherAccountLinkRequired && !visibleColumns.some(column => column.id === "teacher") ? <span className="block text-xs font-normal text-destructive">담당선생님 계정 연결 필요</span> : null}</button>,
    status: <div className="flex flex-wrap gap-1"><WordRetestStatusBadge value={wordRetest.retestStatus} taskStatus={task.status} wordRetest={wordRetest} /><WordRetestLineageBadges wordRetest={wordRetest} /></div>,
    expectedRetestAt: <button type="button" aria-label={`${studentLabel} 응시예정일시 ${expectedRetestLabel} 수정`} onClick={() => onExpectedQuickEdit(task)} className="w-full text-left font-medium hover:text-primary focus-visible:ring-2 focus-visible:ring-ring">{expectedRetestLabel}</button>,
    teacher: <span>{teacherLabel}{teacherAccountLinkRequired ? <span className="block text-xs text-destructive">담당선생님 계정 연결 필요</span> : null}</span>,
    class: classLabel, testAt: dateOnlyLabel(wordRetest.testAt || task.dueAt || ""), textbook: textbookLabel, unit: unitLabel, note: note || "—",
    total: wordRetest.totalQuestionCount || "—", cutoff: wordRetest.cutoffQuestionCount || "—",
    score: <WordRetestInlineScoreEditor task={task} draft={resolvedScoreDraft} disabled={statusActionDisabled || absent || isClosedOpsTask(task) || !scoreEditingAllowed} onDraftChange={onScoreDraftChange} onSave={onScoreSave} />,
    result: <WordRetestScoreResultCell wordRetest={scorePreviewWordRetest} />,
    action: <span className="flex flex-wrap justify-end gap-1.5">{primaryActions.map(action => <WordRetestRoleActionButton key={`${action.kind}-${action.label}`} task={task} action={action} onEdit={onEdit} onStatusChange={onStatusChange} onComplete={onComplete} onRetry={onRetry} disabled={statusActionDisabled} />)}</span>,
  }
  return (
    <div role="row" data-state={selected ? "selected" : undefined} onClick={event => { if (!shouldIgnoreWordRetestRowOpen(event.target)) onOpen(task) }}
      className="grid min-w-max items-center gap-3 border-b px-3 py-3 text-sm last:border-b-0 hover:bg-muted/35 data-[state=selected]:bg-accent [grid-template-columns:var(--word-retest-grid-template)]"
      style={{"--word-retest-grid-template": gridTemplateColumns} as CSSProperties}>
      {visibleColumns.map(column => <div key={column.id} role="cell" className="min-w-0 break-words">{cells[column.id]}</div>)}
    </div>
  )
})

function WordRetestRoleActionButton({
  task,
  action,
  onEdit,
  onStatusChange,
  onComplete,
  onRetry,
  disabled,
}: {
  task: OpsTask
  action: WordRetestPrimaryAction | null
  onEdit: (task: OpsTask, blockers?: string[]) => void
  onStatusChange: (task: OpsTask, status: OpsTaskStatus) => void
  onComplete: (task: OpsTask) => void
  onRetry: (task: OpsTask, retryReason: WordRetestRetryReason) => void
  disabled: boolean
}) {
  if (!action) return null

  return (
    <Button
      type="button"
      variant={(action.kind === "status" && action.status === "done") || action.kind === "word_retest_complete" ? "default" : "outline"}
      size="sm"
      onClick={() => {
        if (action.kind === "edit") {
          onEdit(task, action.blockers || [])
          return
        }
        if (action.kind === "word_retest_complete") {
          onComplete(task)
          return
        }
        if (action.kind === "word_retest_retry") {
          onRetry(task, action.retryReason)
          return
        }
        onStatusChange(task, action.status)
      }}
      disabled={disabled}
    >
      {action.label}
    </Button>
  )
}

function noopTodoSortChange() {}

function TodoSortableHeaderButton({
  column,
  sortKey,
  onSortChange,
}: {
  column: { key: TodoSortKey; label: string }
  sortKey: TodoSortKey
  onSortChange: () => void
}) {
  const selected = sortKey === column.key
  const ariaSort = selected ? "ascending" : "none"

  return (
    <span role="columnheader" aria-sort={ariaSort} className="min-w-0">
      <button
        type="button"
        aria-pressed={selected}
        aria-label={`${column.label} 정렬`}
        onClick={onSortChange}
        className={[
          "inline-flex min-w-0 items-center gap-1 rounded px-1 py-0.5 text-left font-medium transition",
          selected ? "text-foreground" : "text-muted-foreground hover:bg-background hover:text-foreground",
        ].join(" ")}
      >
        <span className="truncate">{column.label}</span>
        <ChevronRight className={["size-3.5 shrink-0 transition-transform", selected ? "rotate-90" : ""].join(" ")} />
      </button>
    </span>
  )
}

function TaskListRow({
  task,
  todayKey,
  onOpen,
  onEdit,
  onStatusChange,
  onRegistrationPipelineAdvance,
  statusActionDisabled,
  showType,
  todoControls,
  showOperationColumns,
  completionBlockers,
}: {
  task: OpsTask
  todayKey: string
  onOpen: (task: OpsTask) => void
  onEdit: (task: OpsTask, blockers?: string[]) => void
  onStatusChange: (task: OpsTask, status: OpsTaskStatus) => void
  onRegistrationPipelineAdvance: (task: OpsTask, pipelineStatus: string) => void
  statusActionDisabled: boolean
  showType: boolean
  todoControls: boolean
  showOperationColumns: boolean
  completionBlockers: string[]
}) {
  const nextAction = getNextTaskStatusAction(task)
  const nextRegistrationAction = getNextRegistrationPipelineAction(task)
  const primaryOperationAction = nextRegistrationAction || nextAction
  const nextActionBlocked = nextAction?.status === "done" && completionBlockers.length > 0
  const primaryOperationActionBlocked = nextRegistrationAction
    ? nextRegistrationAction.pipelineStatus.startsWith("7.") && completionBlockers.length > 0
    : nextActionBlocked
  const isTodoRow = todoControls && task.type === "general"
  const isOperationRow = task.type !== "general"
  const blockedActionLabel = getCompletionBlockerActionLabel(completionBlockers)
  const organizationFixes = getTaskOrganizationFixes(task)
  const needsAssigneeFix = organizationFixes.includes("담당 지정")
  const needsScheduleFix = organizationFixes.includes("예정 지정")
  const gridClass = showType
    ? "md:grid-cols-[88px_88px_minmax(220px,1fr)_120px_120px_120px_150px]"
    : isOperationRow
      ? "md:grid-cols-[88px_minmax(220px,1fr)_120px_120px_120px_150px]"
      : "md:grid-cols-[88px_140px_minmax(220px,1fr)_150px_150px_96px_120px]"
  const taskMeta = [task.subject, task.campus, task.className, task.textbookTitle].filter(Boolean).join(" · ")
  const todoRequesterLabel = [task.requestedByLabel || "미지정", task.requestedTeam || "미지정"].join(" / ")
  const todoAssigneeLabel = [task.assigneeLabel || "미지정", task.assigneeTeam || "미지정"].join(" / ")

  if (isTodoRow) {
    return (
      <div
        className={`grid grid-cols-[auto_minmax(0,1fr)] gap-2 border-b px-3 py-3 text-sm transition-colors [contain-intrinsic-size:72px] [content-visibility:auto] last:border-b-0 hover:bg-muted/40 md:items-center md:gap-0 ${gridClass}`}
      >
        <span className="hidden md:block">
          <TodoPriorityBadge priority={task.priority} showNormal />
        </span>
        <span className="hidden text-muted-foreground md:block">
          <TodoDateSummary task={task} />
        </span>
        <button
          type="button"
          aria-label={`${task.title} 상세 보기`}
          onClick={() => onOpen(task)}
          className="min-w-0 text-left hover:text-primary md:col-auto"
        >
          <span className="flex min-w-0 items-center gap-2">
            <span
              className={[
                "truncate font-semibold",
                isClosedOpsTask(task) ? "text-muted-foreground line-through" : "",
              ].filter(Boolean).join(" ")}
            >
              {task.title}
            </span>
            <AutoSyncInlineBadge task={task} />
          </span>
          {taskMeta && <span className="block truncate text-xs text-muted-foreground">{taskMeta}</span>}
          <span className="mt-1 flex flex-wrap gap-1.5 text-xs text-muted-foreground md:hidden">
            <span>요청 {todoRequesterLabel}</span>
            <span>담당 {todoAssigneeLabel}</span>
            <span className="inline-flex min-w-0 items-start gap-1">
              <span>시작/마감</span>
              <TodoDateSummary task={task} />
            </span>
            <span>상태 {getTaskStatusLabel(task.status)}</span>
            <span>다음 액션 {getTodoActionLabel(task)}</span>
          </span>
        </button>
        <span className="hidden min-w-0 text-muted-foreground md:block">
          <span className="truncate">{todoRequesterLabel}</span>
        </span>
        <span className="hidden min-w-0 text-muted-foreground md:block">
          <span className="truncate">{todoAssigneeLabel}</span>
        </span>
        <span className="hidden md:block">
          <TaskStatusBadge status={task.status} />
        </span>
        <span className="col-span-full flex justify-start md:col-auto md:justify-end">
          {nextAction && (
            <Button
              type="button"
              variant={nextAction.status === "done" ? "default" : "outline"}
              size="sm"
              className="w-full sm:w-auto"
              onClick={() => onStatusChange(task, nextAction.status)}
              disabled={statusActionDisabled}
            >
              {nextAction.label}
            </Button>
          )}
        </span>
      </div>
    )
  }

  return (
    <div
      className={`grid grid-cols-[auto_minmax(0,1fr)] gap-2 border-b px-3 py-3 text-sm transition-colors [contain-intrinsic-size:72px] [content-visibility:auto] last:border-b-0 hover:bg-muted/40 md:items-center md:gap-0 ${gridClass}`}
    >
      <span className="row-start-1">
        <TaskStatusBadge status={task.status} />
      </span>
      {showType && <span><TaskTypeBadge type={task.type} /></span>}
      {isTodoRow && (
        <span className="hidden md:block">
          <TodoPriorityBadge priority={task.priority} showNormal />
        </span>
      )}
      <button
        type="button"
        aria-label={`${task.title} 상세 보기`}
        onClick={() => onOpen(task)}
        className="min-w-0 text-left hover:text-primary md:col-auto"
      >
        <span className="flex min-w-0 items-center gap-2">
          <span
            className={[
              "truncate font-semibold",
              isTodoRow && isClosedOpsTask(task) ? "text-muted-foreground line-through" : "",
            ].filter(Boolean).join(" ")}
          >
            {task.title}
          </span>
          <AutoSyncInlineBadge task={task} />
        </span>
        {taskMeta && <span className="block truncate text-xs text-muted-foreground">{taskMeta}</span>}
        {isTodoRow && (
          <span className="mt-1 flex flex-wrap gap-1.5 text-xs text-muted-foreground md:hidden">
            <span>요청 {todoRequesterLabel}</span>
            <span>담당 {todoAssigneeLabel}</span>
            <span className="inline-flex min-w-0 items-start gap-1">
              <span>시작/마감</span>
              <TodoDateSummary task={task} />
            </span>
            <span>다음 액션 {getTodoActionLabel(task)}</span>
          </span>
        )}
      </button>
      {isTodoRow && (
        <span className="hidden min-w-0 text-muted-foreground md:block">
          <span className="truncate">{todoRequesterLabel}</span>
        </span>
      )}
      <span className={[isTodoRow ? "hidden md:block" : "", isOperationRow ? "col-span-full md:col-auto" : "", "min-w-0 text-muted-foreground md:text-foreground"].filter(Boolean).join(" ")}>
        {isOperationRow && <span className="mr-2 text-xs text-muted-foreground md:hidden">담당:</span>}
        {isOperationRow && needsAssigneeFix ? (
          <button
            type="button"
            onClick={() => onEdit(task)}
            aria-label={`${task.title}: 담당 지정`}
            className="inline-flex min-h-7 items-center rounded-full border bg-background px-2 py-0.5 text-[11px] font-medium text-muted-foreground hover:border-primary/40 hover:bg-primary/5 hover:text-primary"
          >
            담당 지정
          </button>
        ) : (
          <span className="truncate">{isTodoRow ? todoAssigneeLabel : task.assigneeLabel || "미지정"}</span>
        )}
      </span>
      {showOperationColumns && !isOperationRow && <span className="hidden md:block" />}
      {isOperationRow && (
        <span className="col-span-full truncate text-muted-foreground md:col-auto md:text-foreground">
          <span className="mr-2 text-xs text-muted-foreground md:hidden">학생:</span>
          {task.studentName || "미지정"}
        </span>
      )}
      <span className={[isTodoRow ? "hidden md:block" : "", isOperationRow ? "col-span-full md:col-auto" : "", "text-muted-foreground md:text-foreground"].filter(Boolean).join(" ")}>
        {isOperationRow && <span className="mr-2 text-xs text-muted-foreground md:hidden">예정:</span>}
        {isOperationRow && needsScheduleFix ? (
          <button
            type="button"
            onClick={() => onEdit(task)}
            aria-label={`${task.title}: 예정 지정`}
            className="inline-flex min-h-7 items-center rounded-full border bg-background px-2 py-0.5 text-[11px] font-medium text-muted-foreground hover:border-primary/40 hover:bg-primary/5 hover:text-primary"
          >
            예정 지정
          </button>
        ) : (
          isTodoRow ? <TodoDateSummary task={task} /> : <TaskScheduleLabel task={task} todayKey={todayKey} />
        )}
      </span>
      {isTodoRow && (
        <span className="col-span-full flex justify-start md:col-auto md:justify-end">
          {nextAction && (
            <Button
              type="button"
              variant={nextAction.status === "done" ? "default" : "outline"}
              size="sm"
              className="w-full sm:w-auto"
              onClick={() => onStatusChange(task, nextAction.status)}
              disabled={statusActionDisabled}
            >
              {nextAction.label}
            </Button>
          )}
        </span>
      )}
      {isOperationRow && (
        <span className="col-span-full flex flex-wrap justify-start gap-1.5 md:col-auto md:justify-end">
          {primaryOperationAction && (
            <Button
              type="button"
              variant={primaryOperationActionBlocked ? "outline" : "default"}
              size="sm"
              aria-label={`${task.title}: ${primaryOperationActionBlocked ? blockedActionLabel : primaryOperationAction.label}`}
              title={primaryOperationActionBlocked ? `${completionBlockers.join(", ")} 연결 필요` : undefined}
              onClick={() => {
                if (nextRegistrationAction) {
                  if (primaryOperationActionBlocked) {
                    onEdit(task, completionBlockers)
                    return
                  }
                  onRegistrationPipelineAdvance(task, nextRegistrationAction.pipelineStatus)
                  return
                }
                if (completionBlockers.length > 0 && nextAction?.status === "done") {
                  onEdit(task, completionBlockers)
                  return
                }
                if (nextAction) onStatusChange(task, nextAction.status)
              }}
              disabled={statusActionDisabled}
            >
              {primaryOperationActionBlocked ? <span>{blockedActionLabel}</span> : null}
              <span className={primaryOperationActionBlocked ? "hidden" : "contents"}>
                {primaryOperationActionBlocked ? "연결 필요" : primaryOperationAction.label}
              </span>
            </Button>
          )}
          {canEditTaskDetails(task) && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label={`${task.title} 수정`}
              onClick={() => onEdit(task)}
            >
              수정
            </Button>
          )}
        </span>
      )}
      {showOperationColumns && !isOperationRow && <span className="hidden md:block md:justify-self-end" />}
      {isOperationRow && primaryOperationActionBlocked && (
        <CompletionBlockerInlineChips
          task={task}
          blockers={completionBlockers}
          onSelect={(blocker) => onEdit(task, [blocker])}
          className="md:col-span-full md:pl-0"
          tone="destructive"
          showNeed
        />
      )}
    </div>
  )
}

function GroupedTaskList({
  groups,
  todayKey,
  onOpen,
  onEdit,
  onStatusChange,
  onRegistrationPipelineAdvance,
  statusActionDisabled = false,
  onCreate,
  emptyLabel = "업무 없음",
  emptyActionLabel,
  showEmptyAction = true,
  showType = true,
  completionBlockersByTaskId = EMPTY_COMPLETION_BLOCKERS_BY_TASK_ID,
}: {
  groups: Array<{ key: string; label: string; tasks: OpsTask[] }>
  todayKey: string
  onOpen: (task: OpsTask) => void
  onEdit: (task: OpsTask, blockers?: string[]) => void
  onStatusChange: (task: OpsTask, status: OpsTaskStatus) => void
  onRegistrationPipelineAdvance: (task: OpsTask, pipelineStatus: string) => void
  statusActionDisabled?: boolean
  onCreate: () => void
  emptyLabel?: string
  emptyActionLabel?: string
  showEmptyAction?: boolean
  showType?: boolean
  completionBlockersByTaskId?: OperationCompletionBlockerMap
}) {
  if (groups.length === 0) {
    return (
      <EmptyTaskState
        icon={<Inbox className="size-5" />}
        label={emptyLabel}
        actionLabel={emptyActionLabel}
        showAction={showEmptyAction}
        onCreate={onCreate}
      />
    )
  }

  return (
    <div className="grid gap-3">
      {groups.map((group) => (
        <section key={group.key} className="overflow-hidden rounded-md border">
          <div className="flex items-center justify-between border-b bg-muted/50 px-3 py-2">
            <h3 className="text-sm font-semibold">{group.label}</h3>
            <Badge variant="outline">{group.tasks.length}건</Badge>
          </div>
          <TaskList
            tasks={group.tasks}
            todayKey={todayKey}
            onOpen={onOpen}
            onEdit={onEdit}
            onStatusChange={onStatusChange}
            onRegistrationPipelineAdvance={onRegistrationPipelineAdvance}
            statusActionDisabled={statusActionDisabled}
            onCreate={onCreate}
            showType={showType}
            completionBlockersByTaskId={completionBlockersByTaskId}
          />
        </section>
      ))}
    </div>
  )
}

function loadCalendarRows(tasks: OpsTask[]) {
  return getOpsTaskCalendarItems(tasks)
}

function getCalendarDateState(date: string, todayKey: string) {
  if (date < todayKey) return "overdue"
  if (date === todayKey) return "today"
  return "upcoming"
}

function sortCalendarDatesForWork(dates: string[], todayKey: string) {
  return [...dates].sort((a, b) => {
    if (a === todayKey) return -1
    if (b === todayKey) return 1
    if (a < todayKey && b < todayKey) return b.localeCompare(a)
    if (a < todayKey) return -1
    if (b < todayKey) return 1
    return a.localeCompare(b)
  })
}

function getCalendarTaskContext(task?: OpsTask) {
  if (!task) return []

  return ([
    ["학생", task.studentName],
    ["수업", task.className],
    ["담당", task.assigneeLabel],
  ] as Array<[string, string | undefined]>)
    .map(([label, value]) => [label, String(value || "").trim()] as [string, string])
    .filter(([, value]) => value.length > 0)
}

function CalendarList({
  items,
  tasks,
  todayKey,
  onOpen,
  onEdit,
  onStatusChange,
  onRegistrationPipelineAdvance,
  statusActionDisabled,
  onCreate,
  emptyLabel = "일정 없음",
  emptyActionLabel,
  showEmptyAction = true,
  completionBlockersByTaskId = EMPTY_COMPLETION_BLOCKERS_BY_TASK_ID,
}: {
  items: Array<{ id: string; taskId: string; title: string; kind: string; date: string; status: string; taskType: string }>
  tasks: OpsTask[]
  todayKey: string
  onOpen: (task: OpsTask) => void
  onEdit: (task: OpsTask, blockers?: string[]) => void
  onStatusChange: (task: OpsTask, status: OpsTaskStatus) => void
  onRegistrationPipelineAdvance: (task: OpsTask, pipelineStatus: string) => void
  statusActionDisabled: boolean
  onCreate: () => void
  emptyLabel?: string
  emptyActionLabel?: string
  showEmptyAction?: boolean
  completionBlockersByTaskId?: OperationCompletionBlockerMap
}) {
  const taskById = useMemo(() => new Map(tasks.map((task) => [task.id, task])), [tasks])
  const grouped = items.reduce<Record<string, typeof items>>((accumulator, item) => {
    accumulator[item.date] = [...(accumulator[item.date] || []), item]
    return accumulator
  }, {})
  const dates = sortCalendarDatesForWork(Object.keys(grouped), todayKey)

  if (dates.length === 0) {
    return (
      <EmptyTaskState
        icon={<CalendarDays className="size-5" />}
        label={emptyLabel}
        actionLabel={emptyActionLabel}
        showAction={showEmptyAction}
        onCreate={onCreate}
      />
    )
  }

  return (
    <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
      {dates.map((date) => {
        const dateState = getCalendarDateState(date, todayKey)

        return (
        <section
          key={date}
          className={[
            "rounded-md border p-3",
            dateState === "overdue"
              ? "border-destructive/30 bg-destructive/5"
              : dateState === "today"
                ? "border-primary/30 bg-primary/5"
                : "",
          ].filter(Boolean).join(" ")}
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">{date}</h3>
            <Badge variant={dateState === "overdue" ? "destructive" : dateState === "today" ? "default" : "outline"}>
              {dateState === "today" ? "오늘" : dateState === "overdue" ? "지연" : "예정"}
            </Badge>
          </div>
          <div className="flex flex-col gap-2">
            {grouped[date].map((item) => {
              const task = taskById.get(item.taskId)
              const closed = isClosedOpsTask(task || { status: item.status as OpsTaskStatus })
              const calendarTaskContext = getCalendarTaskContext(task)
              const nextAction = task ? getNextTaskStatusAction(task) : null
              const nextRegistrationAction = task ? getNextRegistrationPipelineAction(task) : null
              const primaryCalendarAction = nextRegistrationAction || nextAction
              const completionBlockers = task ? completionBlockersByTaskId.get(task.id) || EMPTY_COMPLETION_BLOCKERS : EMPTY_COMPLETION_BLOCKERS
              const nextActionBlocked = nextAction?.status === "done" && completionBlockers.length > 0
              const primaryCalendarActionBlocked = nextRegistrationAction
                ? nextRegistrationAction.pipelineStatus.startsWith("7.") && completionBlockers.length > 0
                : nextActionBlocked
              const blockedActionLabel = getCompletionBlockerActionLabel(completionBlockers)

              return (
                <div
                  key={item.id}
                  className={[
                    "grid w-full gap-2 rounded-md bg-muted px-3 py-2 text-sm hover:bg-primary/10 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center",
                    closed ? "opacity-50" : "",
                  ].join(" ")}
                >
                  <button
                    type="button"
                    onClick={() => task && onOpen(task)}
                    className="min-w-0 text-left"
                  >
                    <span className="block truncate font-medium">{item.title}</span>
                    <span className="text-xs text-muted-foreground">{item.kind} · {getTaskTypeLabel(item.taskType)}</span>
                    {calendarTaskContext.length > 0 && (
                      <span className="mt-1 flex flex-wrap gap-1">
                        {calendarTaskContext.map(([label, value]) => (
                          <span key={`${item.id}-${label}`} className="inline-flex max-w-full items-center gap-1 rounded bg-background/75 px-1.5 py-0.5 text-[11px] text-muted-foreground">
                            <span className="shrink-0">{label}</span>
                            <span className="truncate font-medium text-foreground">{value}</span>
                          </span>
                        ))}
                      </span>
                    )}
                  </button>
                  <span className="flex items-center gap-2 sm:justify-end">
                    <TaskStatusBadge status={item.status as OpsTaskStatus} />
                    {primaryCalendarAction && (
                      <Button
                        type="button"
                        variant={primaryCalendarActionBlocked ? "outline" : "secondary"}
                        size="sm"
                        disabled={statusActionDisabled}
                        className="h-8 flex-1 px-2 sm:flex-none"
                        onClick={() => {
                          if (!task || !primaryCalendarAction) return
                          if (primaryCalendarActionBlocked) {
                            onEdit(task, completionBlockers)
                            return
                          }
                          if (nextRegistrationAction) {
                            onRegistrationPipelineAdvance(task, nextRegistrationAction.pipelineStatus)
                            return
                          }
                          if (nextAction) onStatusChange(task, nextAction.status)
                        }}
                      >
                        {primaryCalendarActionBlocked ? blockedActionLabel : primaryCalendarAction.label}
                      </Button>
                    )}
                  </span>
                  {primaryCalendarActionBlocked && (
                    <CompletionBlockerInlineChips
                      task={{ id: item.id, title: item.title }}
                      blockers={completionBlockers}
                      onSelect={(blocker) => task && onEdit(task, [blocker])}
                      className="sm:col-span-2"
                      tone="destructive"
                      showNeed
                    />
                  )}
                </div>
              )
            })}
          </div>
        </section>
        )
      })}
    </div>
  )
}

function CompletionBlockerActionPanel({
  task,
  blockers,
  onSelect,
}: {
  task: Pick<OpsTask, "title">
  blockers: string[]
  onSelect: (blocker: string) => void
}) {
  if (blockers.length === 0) return null

  return (
    <div className="flex flex-wrap items-center gap-1.5 text-sm" role="group" aria-label="완료 전 필요한 입력">
      {blockers.map((blocker) => (
        <button
          key={blocker}
          type="button"
          onClick={() => onSelect(blocker)}
          aria-label={`${task.title}: ${blocker} ${getCompletionBlockerNeedLabel(blocker)} 해결하러 가기`}
          className="inline-flex min-h-8 items-center rounded-md border bg-background px-2.5 py-1 text-xs font-medium text-foreground shadow-xs transition-colors hover:border-primary/40 hover:bg-primary/5 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {getCompletionBlockerActionLabel([blocker])}
        </button>
      ))}
    </div>
  )
}

function CompletionBlockerInlineChips({
  task,
  blockers,
  onSelect,
  className = "",
  tone = "default",
  showNeed = false,
}: {
  task: Pick<OpsTask, "id" | "title">
  blockers: string[]
  onSelect: (blocker: string) => void
  className?: string
  tone?: "default" | "destructive"
  showNeed?: boolean
}) {
  if (blockers.length === 0) return null

  const toneClass = tone === "destructive"
    ? "border-destructive/25 text-destructive hover:bg-destructive/10"
    : "text-muted-foreground hover:border-primary/40 hover:bg-primary/5 hover:text-primary"

  return (
    <span className={["flex flex-wrap gap-1", className].filter(Boolean).join(" ")}>
      {blockers.map((blocker) => {
        const needLabel = getCompletionBlockerNeedLabel(blocker)
        return (
          <button
            key={`${task.id}-${blocker}`}
            type="button"
            onClick={() => onSelect(blocker)}
            aria-label={`${task.title}: ${blocker} ${needLabel} 해결하러 가기`}
            className={[
              "inline-flex min-h-7 items-center rounded-full border bg-background px-2 py-0.5 text-[11px] font-medium transition-colors",
              toneClass,
            ].join(" ")}
          >
            {getCompletionBlockerActionLabel([blocker])}
            {showNeed && <span className="ml-1 text-current/70">{needLabel}</span>}
          </button>
        )
      })}
    </span>
  )
}

function AutoSyncResultSummary({ task }: { task: OpsTask }) {
  const autoSyncedEvents = getAutoSyncedEvents(task)
  if (autoSyncedEvents.length === 0) return null

  return (
    <section className="grid gap-2 rounded-md border border-primary/20 bg-primary/5 px-3 py-2 text-sm">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-primary">반영 완료</span>
        <Badge variant="secondary">자동 {autoSyncedEvents.length}</Badge>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {autoSyncedEvents.map((event) => (
          <span
            key={event.id}
            className="inline-flex min-w-0 items-center gap-1.5 rounded-md border bg-background px-2 py-1"
          >
            <Check className="size-3.5 shrink-0 text-primary" />
            <span className="shrink-0 text-muted-foreground">{event.fieldName}</span>
            <span className="min-w-0 truncate font-medium">{event.afterValue}</span>
          </span>
        ))}
      </div>
    </section>
  )
}

function DetailInfoTile({ label, value, children }: { label: string; value?: string; children?: ReactNode }) {
  return (
    <div className="grid min-w-0 gap-1.5 rounded-md border bg-muted/20 px-3 py-2 text-sm">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="min-w-0 font-medium text-foreground">
        {children || <span className="block truncate">{value || "미지정"}</span>}
      </dd>
    </div>
  )
}

function OperationalCommonDetailPanel({ task }: { task: OpsTask }) {
  const registration = task.registration
  return <div className="grid gap-3 sm:grid-cols-2">
    <DetailInfoTile label="학생" value={task.studentName} />
    <DetailInfoTile label="수업" value={task.className} />
    <DetailInfoTile label="과목" value={task.subject} />
    <DetailInfoTile label="상태" value={getTaskStatusLabel(task.status)} />
    <DetailInfoTile label="담당자" value={task.assigneeLabel || task.requestedByLabel} />
    {registration && <><DetailInfoTile label="학교" value={registration.schoolName} /><DetailInfoTile label="학년" value={registration.schoolGrade} /></>}
    {task.withdrawal && <DetailInfoTile label="퇴원 예정일" value={task.withdrawal.withdrawalDate || "-"} />}
    {task.transfer && <><DetailInfoTile label="전 수업" value={task.transfer.fromClassName} /><DetailInfoTile label="후 수업" value={task.transfer.toClassName} /><DetailInfoTile label="수강 시작일" value={task.transfer.toClassStartDate || "-"} /></>}
  </div>
}

function GeneralTaskDetailPanel({ task }: { task: OpsTask }) {
  const visibleMemo = task.memo.replace(
    /\s*\b[a-z][a-z0-9_]*:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b\s*/gi,
    " ",
  ).trim()
  return (
    <dl className="grid gap-3">
      <div className="grid gap-3 md:grid-cols-[160px_minmax(0,1fr)]">
        <DetailInfoTile label="우선순위">
          <TodoPriorityBadge priority={task.priority} showNormal />
        </DetailInfoTile>
        <DetailInfoTile label="제목" value={task.title} />
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <DetailInfoTile label="담당팀" value={task.assigneeTeam || "미지정"} />
        <DetailInfoTile label="담당자" value={task.assigneeLabel || "미지정"} />
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <DetailInfoTile label="시작일" value={dateLabel(task.startAt) === "-" ? "미지정" : dateLabel(task.startAt)} />
        <DetailInfoTile label="마감일" value={dateLabel(task.dueAt) === "-" ? "미지정" : dateLabel(task.dueAt)} />
      </div>
      <DetailInfoTile label="메모" value={visibleMemo || "미입력"} />
      <div className="grid gap-3 border-t pt-3 md:grid-cols-3">
        <DetailInfoTile label="요청팀" value={task.requestedTeam || "미지정"} />
        <DetailInfoTile label="요청자" value={task.requestedByLabel || "미지정"} />
        <DetailInfoTile label="요청일시" value={dateLabel(task.createdAt)} />
      </div>
      {shouldShowDetailStatusBadge(task) && (
        <div className="flex flex-wrap gap-2">
          <TaskStatusBadge status={task.status} />
        </div>
      )}
    </dl>
  )
}

function WordRetestDetailPanel({
  task,
  teachers,
  showTeacherAccountWarning,
}: {
  task: OpsTask
  teachers: OpsTeacherOption[]
  showTeacherAccountWarning: boolean
}) {
  const wordRetest = task.wordRetest || {}
  const note = getWordRetestNote(task)
  const teacherAccountLinkRequired = showTeacherAccountWarning
    && needsWordRetestTeacherAccountLink(task, teachers)

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <TaskTypeBadge type={task.type} />
        <WordRetestStatusBadge value={wordRetest.retestStatus} taskStatus={task.status} wordRetest={wordRetest} />
        <WordRetestLineageBadges wordRetest={wordRetest} />
        <Badge variant="outline">{getWordRetestBranch(task)}</Badge>
        <Badge variant="secondary">{getWordRetestTeacherLabel(task)}</Badge>
        <Badge variant="secondary">{getWordRetestClassLabel(task)}</Badge>
      </div>
      {teacherAccountLinkRequired ? (
        <div role="status" className="rounded-md border border-amber-300/70 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
          담당선생님 계정 연결 필요
        </div>
      ) : null}
      <dl className="grid gap-3 md:grid-cols-2">
        <DetailInfoTile label="본시험일" value={dateOnlyLabel(wordRetest.testAt || task.dueAt || "") === "-" ? "미지정" : dateOnlyLabel(wordRetest.testAt || task.dueAt || "")} />
        <DetailInfoTile label="응시예정일시" value={formatWordRetestExpectedAt(wordRetest.expectedRetestAt)} />
        <DetailInfoTile label="학생" value={getWordRetestStudentLabel(task)} />
        <DetailInfoTile label="교재" value={getWordRetestTextbookLabel(task)} />
        <DetailInfoTile label="시험범위" value={getWordRetestUnitLabel(task)} />
        <DetailInfoTile label="메모" value={note || "미입력"} />
        <DetailInfoTile label="점수" value={getWordRetestScoreSummary(task)} />
        <DetailInfoTile label="결과" value={getWordRetestResultLabel(wordRetest)} />
        <DetailInfoTile label="점수 기준" value={[
          wordRetest.totalQuestionCount ? `출제 ${wordRetest.totalQuestionCount}개` : "",
          wordRetest.cutoffQuestionCount ? `커트라인 ${wordRetest.cutoffQuestionCount}개` : "",
        ].filter(Boolean).join(" · ") || "미지정"} />
        <DetailInfoTile label="운영상태">
          <TaskStatusBadge status={task.status} />
        </DetailInfoTile>
      </dl>
    </div>
  )
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 font-medium">{value || "-"}</dd>
    </div>
  )
}

function OptionalInfo({ label, value }: { label: string; value?: string | boolean }) {
  if (value === undefined || value === null || value === "" || value === false) return null
  return <Info label={label} value={value === true ? "완료" : String(value)} />
}

function RegistrationExternalLinkInfo({ label, href }: { label: string; href?: string }) {
  if (!href) return null
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 min-w-0 font-medium">
        <a href={href} target="_blank" rel="noreferrer" className="block truncate text-primary underline-offset-4 hover:underline">
          {href}
        </a>
      </dd>
    </div>
  )
}

function RegistrationDetailPanel({ task, selectedTrackId }: { task: OpsTask; selectedTrackId?: string | null }) {
  const registration = task.registration || {}
  const selectedTrack = task.registrationTracks?.find((track) => track.id === selectedTrackId) || null
  const completedAt = dateLabel(task.completedAt)
  const pipelineStatus = registration.pipelineStatus || REGISTRATION_PIPELINE_STATUSES[0]?.value || "0. 등록 문의"
  const reachedSections = getRegistrationMobileSections(pipelineStatus, getRegistrationMobileSectionData(task, registration))
  const hasLevelTestDetail = Boolean(
    registration.levelTestAt || registration.levelTestPlace || registration.levelTestCompletedAt || registration.levelTestResult || registration.levelTestMaterialLink,
  )
  const hasConsultationDetail = Boolean(
    registration.phoneConsultationAt || registration.visitConsultationAt || registration.visitConsultationPlace || registration.consultationAt || registration.counselor,
  )
  const hasPlacementDetail = Boolean(
    task.classId || task.className || task.textbookId || task.textbookTitle || registration.classStartDate || registration.classStartSession || registration.requestNote,
  )
  const showLevelTestDetail = reachedSections.includes("level_test") && hasLevelTestDetail
  const showConsultationDetail = reachedSections.includes("consultation") && hasConsultationDetail
  const showPlacementDetail = reachedSections.includes("placement") || hasPlacementDetail

  return (
    <section className="grid gap-4" aria-label="등록 상세 신청서">
      <div className="flex flex-wrap items-center gap-2">
        <RegistrationWorkflowStatusBadge task={task} />
        <Badge variant="outline">{selectedTrack ? `${selectedTrack.subject} 과목별 흐름` : task.subject || "과목 미정"}</Badge>
        {selectedTrack?.directorName ? <Badge variant="secondary">상담 {selectedTrack.directorName}</Badge> : null}
        <span className="text-sm font-semibold">{task.studentName || "학생 미정"}</span>
      </div>

      <section className="grid gap-3 rounded-md border p-3" aria-label="문의 정보">
        <h3 className="text-sm font-semibold">문의 정보</h3>
        <dl className="grid gap-3 text-sm md:grid-cols-2">
          <Info label="학생" value={task.studentName || "미지정"} />
          <Info label="학년" value={registration.schoolGrade || "미정"} />
          <Info label="학교" value={registration.schoolName || "미정"} />
          <Info label="학부모 전화" value={registration.parentPhone || "미정"} />
          <OptionalInfo label="학생 전화" value={registration.studentPhone} />
          <Info label="문의일시" value={dateLabel(registration.inquiryAt || "")} />
        </dl>
      </section>

      {showLevelTestDetail ? (
        <section className="grid gap-3 rounded-md border p-3" aria-label="레벨테스트 정보">
          <h3 className="text-sm font-semibold">레벨테스트</h3>
          <dl className="grid gap-3 text-sm md:grid-cols-2">
          <Info label="레벨테스트" value={dateLabel(registration.levelTestAt || "")} />
          <OptionalInfo label="레벨테스트 장소" value={registration.levelTestPlace} />
          <Info label="레벨테스트 완료일시" value={dateLabel(registration.levelTestCompletedAt || "")} />
          <OptionalInfo label="레벨테스트 결과" value={registration.levelTestResult} />
          <RegistrationExternalLinkInfo label="시험지·결과지 URL" href={registration.levelTestMaterialLink} />
          </dl>
        </section>
      ) : null}

      {showConsultationDetail ? (
        <section className="grid gap-3 rounded-md border p-3" aria-label="상담 정보">
          <h3 className="text-sm font-semibold">상담</h3>
          <dl className="grid gap-3 text-sm md:grid-cols-2">
          <Info label="상담 책임자" value={registration.counselor || task.assigneeLabel || "미정"} />
          <Info label="전화상담" value={dateLabel(registration.phoneConsultationAt || "")} />
          <Info label="방문상담" value={getRegistrationVisitConsultationLabel(task)} />
          <Info label="상담 완료일시" value={dateLabel(registration.consultationAt || "")} />
          </dl>
        </section>
      ) : null}

      {showPlacementDetail ? (
        <section className="grid gap-3 rounded-md border p-3" aria-label="등록·대기 정보">
          <h3 className="text-sm font-semibold">등록·대기 정보</h3>
          <dl className="grid gap-3 text-sm md:grid-cols-2">
          <Info label="수업" value={task.className || "미정"} />
          <Info label="교재" value={task.textbookTitle || "미정"} />
          <Info label="수업시작일" value={dateInputValue(registration.classStartDate) || "미정"} />
          <Info label="수업시작회차" value={registration.classStartSession || "미정"} />
          <OptionalInfo label="요청 사항" value={registration.requestNote} />
          </dl>
        </section>
      ) : null}

      <details className="group rounded-md border">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-3 py-3 text-sm font-semibold [&::-webkit-details-marker]:hidden">
          <span>신청 · 처리</span>
          <ChevronRight className="size-4 text-muted-foreground transition-transform group-open:rotate-90" aria-hidden="true" />
        </summary>
        <dl className="grid gap-3 border-t px-3 py-3 text-sm md:grid-cols-2">
          <Info label="신청자" value={task.requestedByLabel || "관리팀"} />
          <Info label="신청일시" value={dateLabel(task.createdAt)} />
          <Info label="처리자" value={getOpsTaskCompletionActorLabel(task)} />
          <Info label="완료일시" value={completedAt === "-" ? "미정" : completedAt} />
          <Info label="진행상태 원문" value={pipelineStatus} />
        </dl>
      </details>
    </section>
  )
}

function WithdrawalDetailPanel({ task }: { task: OpsTask }) {
  const withdrawal = task.withdrawal || {}
  const progress = getWithdrawalProgressLabel(task)
  const completedAt = dateLabel(task.completedAt)

  return (
    <section className="grid gap-4" aria-label="퇴원 상세 신청서">
      <div className="grid gap-4 rounded-[var(--radius-surface)] border border-border/75 bg-muted/15 p-4">
        <dl className="grid gap-3 border-b border-border/60 pb-3.5 text-sm md:grid-cols-2">
          <Info label="과목" value={task.subject || "미지정"} />
          <Info label="선생님" value={withdrawal.teacherName || task.assigneeLabel || "미지정"} />
          <Info label="수업" value={task.className || "미지정"} />
          <Info label="학생" value={task.studentName || "미지정"} />
          <OptionalInfo label="고객 퇴원사유" value={withdrawal.customerReason} />
          <OptionalInfo label="선생님 의견" value={withdrawal.teacherOpinion} />
        </dl>
        <dl className="grid gap-3 border-b border-border/60 pb-3.5 text-sm tabular-nums md:grid-cols-2">
          <Info label="미배부 교재" value={withdrawal.undistributedTextbooks || "-"} />
          <Info label="퇴원일" value={dateInputValue(withdrawal.withdrawalDate) || "미정"} />
          <Info label="퇴원회차" value={withdrawal.withdrawalSession || "미정"} />
          <Info label="진행 수업시수" value={getWithdrawalSavedLessonHoursLabel(withdrawal.completedLessonHours)} />
          <Info label="4주 기준 수업시수" value={getWithdrawalSavedLessonHoursLabel(withdrawal.fourWeekLessonHours)} />
          <Info label="수업진행률" value={progress === "-" ? "계산된 값 없음" : progress} />
        </dl>
        <dl className="grid gap-2 text-sm">
          <div>
            <dt className="text-xs font-medium text-muted-foreground">처리 확인</dt>
            <dd className="mt-1.5">
              <WithdrawalOperationsChecklistChips withdrawal={withdrawal} />
            </dd>
          </div>
        </dl>
      </div>

      <details className="group rounded-md border">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-semibold [&::-webkit-details-marker]:hidden">
          <span>신청 · 처리</span>
          <ChevronRight className="size-4 text-muted-foreground transition-transform group-open:rotate-90 motion-reduce:transition-none" aria-hidden="true" />
        </summary>
        <dl className="grid gap-3 border-t border-border/70 px-4 py-3 text-sm tabular-nums md:grid-cols-2">
          <Info label="신청자" value={task.requestedByLabel || "담당선생님"} />
          <Info label="신청일시" value={dateLabel(task.createdAt)} />
          <Info label="처리자" value={getOpsTaskCompletionActorLabel(task)} />
          <Info label="완료일시" value={completedAt === "-" ? "미정" : completedAt} />
        </dl>
      </details>
    </section>
  )
}

function TransferDetailPanel({ task }: { task: OpsTask }) {
  const transfer = task.transfer || {}
  const completedAt = dateLabel(task.completedAt)

  return (
    <section className="grid gap-4" aria-label="전반 상세 신청서">
      <div className="grid gap-4 rounded-[var(--radius-surface)] border border-border/75 bg-muted/15 p-4">
        <dl className="grid gap-3 border-b border-border/60 pb-3.5 text-sm md:grid-cols-2">
          <Info label="과목" value={task.subject || "미지정"} />
          <Info label="학생" value={task.studentName || "미지정"} />
          <Info label="전 선생님" value={transfer.fromTeacherName || "미지정"} />
          <Info label="후 선생님" value={transfer.toTeacherName || "미지정"} />
          <Info label="전 수업" value={transfer.fromClassName || "미지정"} />
          <Info label="후 수업" value={transfer.toClassName || task.className || "미지정"} />
          <OptionalInfo label="전반사유" value={transfer.transferReason} />
        </dl>
        <dl className="grid gap-3 border-b border-border/60 pb-3.5 text-sm tabular-nums md:grid-cols-2">
          <Info label="전 미배부 교재" value={transfer.fromUndistributedTextbooks || "-"} />
          <Info label="후 미배부 교재" value={transfer.toUndistributedTextbooks || "-"} />
          <Info label="전 수업 종료일" value={dateInputValue(transfer.fromClassEndDate) || "미정"} />
          <Info label="전 수업 종료회차" value={transfer.fromClassEndSession || "미정"} />
          <Info label="후 수업 시작일" value={dateInputValue(transfer.toClassStartDate) || "미정"} />
          <Info label="후 수업 시작회차" value={transfer.toClassStartSession || "미정"} />
        </dl>
        <dl className="grid gap-2 text-sm">
          <div>
            <dt className="text-xs font-medium text-muted-foreground">처리 확인</dt>
            <dd className="mt-1.5">
              <TransferOperationsChecklistChips transfer={transfer} />
            </dd>
          </div>
        </dl>
      </div>

      <details className="group rounded-md border">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-semibold [&::-webkit-details-marker]:hidden">
          <span>신청 · 처리</span>
          <ChevronRight className="size-4 text-muted-foreground transition-transform group-open:rotate-90 motion-reduce:transition-none" aria-hidden="true" />
        </summary>
        <dl className="grid gap-3 border-t border-border/70 px-4 py-3 text-sm tabular-nums md:grid-cols-2">
          <Info label="신청자" value={task.requestedByLabel || "담당선생님"} />
          <Info label="신청일시" value={dateLabel(task.createdAt)} />
          <Info label="처리자" value={getOpsTaskCompletionActorLabel(task)} />
          <Info label="완료일시" value={completedAt === "-" ? "미정" : completedAt} />
        </dl>
      </details>
    </section>
  )
}

function CommentPanelContent({
  task,
  commentBody,
  onCommentBodyChange,
  onSubmit,
  saving,
}: {
  task: OpsTask
  commentBody: string
  onCommentBodyChange: (value: string) => void
  onSubmit: () => void
  saving: boolean
}) {
  const commentBodyId = useId()

  return (
    <div className="mt-3 flex flex-col gap-3">
      <div className="flex flex-col gap-2">
        {task.comments.map((comment) => (
          <div key={comment.id} className="rounded-md bg-muted p-2 text-sm">
            <div className="mb-1 flex justify-between gap-2 text-xs text-muted-foreground">
              <span>{comment.authorLabel || "작성자"}</span>
              <span>{dateLabel(comment.createdAt)}</span>
            </div>
            {comment.body}
          </div>
        ))}
      </div>
      <div className="grid gap-2">
        <label htmlFor={commentBodyId} className="sr-only">댓글</label>
        <Textarea id={commentBodyId} value={commentBody} onChange={(event) => onCommentBodyChange(event.target.value)} placeholder="댓글" />
        <Button type="button" size="sm" onClick={onSubmit} disabled={saving || !commentBody.trim()}>
          댓글 추가
        </Button>
      </div>
    </div>
  )
}

function TypeDetail({ task }: { task: OpsTask }) {
	  if (task.type === "withdrawal" && task.withdrawal) {
	    return <WithdrawalDetailPanel task={task} />
	  }
  if (task.type === "transfer" && task.transfer) {
    const transfer = task.transfer
    return (
      <div className="flex flex-col gap-3">
        <dl className="grid gap-3 rounded-md bg-muted/50 p-3 text-sm md:grid-cols-2">
          <OptionalInfo label="전반사유" value={transfer.transferReason} />
          <OptionalInfo label="전 수업 종료" value={dateInputValue(transfer.fromClassEndDate)} />
          <OptionalInfo label="후 수업 시작" value={dateInputValue(transfer.toClassStartDate)} />
        </dl>
        <OperationChecklistSummary
          autoItems={[
            { label: "시간표 명단 변경", checked: Boolean(transfer.timetableRosterUpdated) },
          ]}
          manualItems={[
            { label: "메이크에듀 전반처리", checked: Boolean(transfer.makeeduTransferDone) },
            { label: "수업료 처리", checked: Boolean(transfer.feeProcessed) },
            { label: "교재비 처리", checked: Boolean(transfer.textbookFeeProcessed) },
          ]}
        />
      </div>
    )
  }
	  if (task.type === "word_retest" && task.wordRetest) {
	    const wordRetest = task.wordRetest
	    return (
	      <dl className="grid gap-3 rounded-md bg-muted/50 p-3 text-sm md:grid-cols-2">
	        <OptionalInfo label="지점" value={wordRetest.branch} />
	        <OptionalInfo label="담당선생님" value={getWordRetestTeacherLabel(task)} />
	        <OptionalInfo label="본시험일" value={dateOnlyLabel(wordRetest.testAt || "")} />
	        <OptionalInfo label="교재/시험범위" value={[wordRetest.textbookName, wordRetest.unit].filter(Boolean).join(" · ")} />
	        <OptionalInfo label="결과" value={getWordRetestScoreSummary(task)} />
	        <OptionalInfo label="출제 개수" value={wordRetest.totalQuestionCount} />
	        <OptionalInfo label="커트라인" value={wordRetest.cutoffQuestionCount} />
	        <OptionalInfo label="1차 맞은 개수" value={wordRetest.firstScore} />
	        <OptionalInfo label="2차 맞은 개수" value={wordRetest.secondScore} />
	        <OptionalInfo label="3차 맞은 개수" value={wordRetest.thirdScore} />
	        <OptionalInfo label="요청사항" value={wordRetest.requestNote} />
	      </dl>
	    )
	  }
  return null
}
