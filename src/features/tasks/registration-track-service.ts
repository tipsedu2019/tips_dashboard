import { supabase } from "@/lib/supabase"
import { seoulDateTimeInputToIso, toSeoulDateTimeDraft } from "../../lib/seoul-datetime-input.ts"
import {
  createRegistrationDetailObservation,
  type RegistrationDetailKind,
  type RegistrationDetailObservationOptions,
  type RegistrationDetailObserver,
} from "./registration-detail-observation.ts"
import { invalidatePublicClassesCacheAfterMutation } from "@/lib/public-classes-cache-invalidation.js"
import {
  parseAcademicSubject,
  type AcademicSubjectValue,
} from "../../lib/academic-subject-registry.ts"

import {
  buildRegistrationAppointmentCalendarItems,
  isExactOffsetTimestamp,
  type RegistrationAppointmentCalendarItem,
  type RegistrationAppointmentCalendarLoadInput,
  type RegistrationAppointmentCalendarRow,
  type RegistrationAppointmentCalendarStatus,
} from "./registration-appointment-calendar-model"
import {
  executeRegistrationSubjectTrackFixtureAction,
  hasRegistrationSubjectTrackFixtureContext,
  loadRegistrationSubjectTrackFixtureAppointmentCalendarRows,
  loadRegistrationSubjectTrackFixtureCase,
  loadRegistrationSubjectTrackFixtureIntakeRuntimeVersion,
  loadRegistrationSubjectTrackFixtureObservationClient,
  loadRegistrationSubjectTrackFixtureOptionData,
  loadRegistrationSubjectTrackFixtureScienceConsultationClassOptions,
} from "./registration-track-fixture-runtime"

import type {
  OpsClassOption,
  OpsProfileOption,
  OpsSchoolOption,
  OpsTask,
  OpsTaskAttachment,
  OpsTaskComment,
  OpsTeacherOption,
  OpsTextbookOption,
  RegistrationSchoolCatalogStatus,
} from "./ops-task-service"
import type { RegistrationInitialWorkflowPayload } from "./registration-intake-workflow"
import { getRegistrationLevelResultWriteRevision, getRegistrationResultLinkHref } from "./registration-appointment-draft"
import { normalizeRegistrationVisitAppointment, type RegistrationVisitAppointment } from "./registration-visit-appointment.ts"
import { normalizeRegistrationLevelTestPlace } from "./registration-level-test-place.ts"
import {
  probeRegistrationIntakeWorkflowRuntime as probeRegistrationIntakeWorkflowRuntimeFromDatabase,
  resetRegistrationIntakeWorkflowRuntimeProbe,
} from "./registration-intake-runtime-probe"
import type { RegistrationIntakeRuntimeState } from "./registration-intake-runtime-probe"
import {
  EMPTY_REGISTRATION_OBSERVATION_SUMMARY,
  normalizeRegistrationObservationSummary,
  type RegistrationObservationFeedbackDetail,
  type RegistrationObservationManagerDetail,
  type RegistrationObservationRuntimeState,
  type RegistrationObservationSummary,
  type RegistrationObservationTrackWorkflowStatus,
} from "./registration-observation-model.ts"
import {
  loadRegistrationObservationFeedback,
  loadRegistrationObservationManagerDetail,
  type RegistrationObservationClient,
} from "./registration-observation-service.ts"
import {
  createRegistrationObservationRuntimeProbe,
  probeRegistrationObservationRuntime as probeRegistrationObservationRuntimeFromDatabase,
} from "./registration-observation-runtime-probe.ts"
import {
  invalidateRegistrationSubjectTrackRuntimeAfterReadyFailure,
  probeRegistrationSubjectTrackRuntime as probeRegistrationSubjectTrackRuntimeFromDatabase,
} from "./registration-runtime-probe"
import type { RegistrationRuntimeState } from "./registration-runtime-probe"
import type { RegistrationNotificationProcessingReadiness } from "./registration-appointment-draft"
import {
  createRegistrationNotificationProcessingReadinessLoader,
} from "./registration-notification-processing-readiness"
import {
  getRegistrationWorkflowStatusFromLegacyTrack,
} from "./registration-workflow-status.js"

export type { RegistrationRuntimeState }
function probeRegistrationSubjectTrackRuntime(): Promise<RegistrationRuntimeState> {
  if (loadRegistrationSubjectTrackFixtureIntakeRuntimeVersion() !== null) {
    return Promise.resolve({ mode: "ready", version: 1 })
  }
  return probeRegistrationSubjectTrackRuntimeFromDatabase()
}
export { probeRegistrationSubjectTrackRuntime }
function probeRegistrationIntakeWorkflowRuntime(): Promise<RegistrationIntakeRuntimeState> {
  const fixtureVersion = loadRegistrationSubjectTrackFixtureIntakeRuntimeVersion()
  if (fixtureVersion !== null) {
    return Promise.resolve({ available: true, version: fixtureVersion })
  }
  return probeRegistrationIntakeWorkflowRuntimeFromDatabase()
}
export {
  probeRegistrationIntakeWorkflowRuntime,
  resetRegistrationIntakeWorkflowRuntimeProbe,
}
export type { RegistrationIntakeRuntimeState }
const defaultRegistrationObservationRuntimeProbe =
  typeof createRegistrationObservationRuntimeProbe === "function"
    ? createRegistrationObservationRuntimeProbe(
        supabase as unknown as Parameters<typeof probeRegistrationObservationRuntimeFromDatabase>[0],
      )
    : null
export function resetRegistrationObservationRuntimeProbe() {
  defaultRegistrationObservationRuntimeProbe?.reset()
}
export function probeRegistrationObservationRuntime(): Promise<RegistrationObservationRuntimeState> {
  const fixtureClient = loadRegistrationSubjectTrackFixtureObservationClient()
  if (fixtureClient) return probeRegistrationObservationRuntimeFromDatabase(fixtureClient)
  if (defaultRegistrationObservationRuntimeProbe) return defaultRegistrationObservationRuntimeProbe.probe()
  return probeRegistrationObservationRuntimeFromDatabase(
    supabase as unknown as Parameters<typeof probeRegistrationObservationRuntimeFromDatabase>[0],
  )
}

// registration-track-service-factory:start
type Row = Record<string, unknown>
export type RegistrationSubject = AcademicSubjectValue
export type RegistrationWaitingKind = "" | "current_class" | "current_term_opening" | "next_term_opening"

export type RegistrationPhoneReadySource =
  | "inquiry"
  | "level_test_completion"
  | "visit_reopened"
  | "director_resolved"
  | "track_reopened"
  | "migration"
  | "legacy"

export type OpsRegistrationTrackStatus =
  | "inquiry"
  | "migration_review"
  | "level_test_scheduled"
  | "level_test_in_progress"
  | "consultation_waiting"
  | "visit_consultation_scheduled"
  | "waiting"
  | "enrollment_decided"
  | "enrollment_processing"
  | "registered"
  | "not_registered"
  | "inquiry_closed"

export type OpsRegistrationWorkflowStatus =
  | "inquiry"
  | "level_test_requested"
  | "level_test_completed"
  | "consultation_requested"
  | "consultation_completed"
  | "observation_booking_pending"
  | "observation_requested"
  | "waiting_current_class"
  | "waiting_new_class"
  | "waiting_next_opening"
  | "enrollment_requested"
  | "payment_in_progress"
  | "registered"
  | "not_registered"
  | "inquiry_only"

const OPS_REGISTRATION_WORKFLOW_STATUSES: readonly OpsRegistrationWorkflowStatus[] = [
  "inquiry",
  "level_test_requested",
  "level_test_completed",
  "consultation_requested",
  "consultation_completed",
  "observation_booking_pending",
  "observation_requested",
  "waiting_current_class",
  "waiting_new_class",
  "waiting_next_opening",
  "enrollment_requested",
  "payment_in_progress",
  "registered",
  "not_registered",
  "inquiry_only",
]

const REGISTRATION_OBSERVATION_TRACK_WORKFLOW_STATUSES:
  readonly RegistrationObservationTrackWorkflowStatus[] = [
    ...OPS_REGISTRATION_WORKFLOW_STATUSES,
    "observation_feedback_pending",
    "observation_completed",
  ]

const OPS_REGISTRATION_WORKFLOW_STATUS_SET = new Set<string>(OPS_REGISTRATION_WORKFLOW_STATUSES)
const REGISTRATION_OBSERVATION_TRACK_WORKFLOW_STATUS_SET = new Set<string>(
  REGISTRATION_OBSERVATION_TRACK_WORKFLOW_STATUSES,
)

export function isOpsRegistrationWorkflowStatus(
  input: string,
): input is OpsRegistrationWorkflowStatus {
  return OPS_REGISTRATION_WORKFLOW_STATUS_SET.has(input)
}

function isRegistrationObservationTrackWorkflowStatus(
  input: string,
): input is RegistrationObservationTrackWorkflowStatus {
  return REGISTRATION_OBSERVATION_TRACK_WORKFLOW_STATUS_SET.has(input)
}

function opsRegistrationWorkflowStatusFromLegacy(input: {
  status: string
  waitingKind?: string
}): OpsRegistrationWorkflowStatus {
  const status = getRegistrationWorkflowStatusFromLegacyTrack(input)
  if (!isOpsRegistrationWorkflowStatus(status)) {
    throw new Error("registration_workflow_status_response_invalid")
  }
  return status
}

type OpsRegistrationTrackSummaryFields<
  TWorkflowStatus extends RegistrationObservationTrackWorkflowStatus,
> = {
  id: string
  taskId: string
  subject: RegistrationSubject
  status: OpsRegistrationTrackStatus
  workflowStatus: TWorkflowStatus
  workflowRevision: number
  workflowStatusEnteredAt: string
  observationReturnWorkflowStatus?:
    | RegistrationObservationManagerDetail["track"]["observationReturnWorkflowStatus"]
    | null
  legacy: boolean
  directorProfileId: string | null
  directorName: string
  directorAssignmentSource: "" | "default" | "manual" | "migration"
  directorAssignmentRuleKey: string
  waitingKind: RegistrationWaitingKind
  waitingDetailKind: RegistrationWaitingKind
  waitingDetailClassId: string | null
  waitingDetailRetakeDecision: "" | "required" | "not_required"
  enrollmentDetailRows?: RegistrationEnrollmentRowInput[]
  levelTestRetakeDecision: "" | "required" | "not_required"
  migrationReviewRequired: boolean
  stageEnteredAt: string
  phoneReadyAt: string | null
  phoneReadySource: RegistrationPhoneReadySource | null
  levelTestScheduledAt?: string
  levelTestPlace?: string
  visitScheduledAt?: string
  visitPlace?: string
}

type RegistrationObservationSummaryAccess = RegistrationObservationSummary & {
  /** False only when the server deliberately conceals the complete scalar tuple. */
  observationSummaryVisible: boolean
}

export type OpsRegistrationTrackSummary =
  & OpsRegistrationTrackSummaryFields<OpsRegistrationWorkflowStatus>
  & Partial<RegistrationObservationSummaryAccess>

export type OpsRegistrationObservationTrackSummary =
  & OpsRegistrationTrackSummaryFields<RegistrationObservationTrackWorkflowStatus>
  & RegistrationObservationSummaryAccess

export type OpsRegistrationEnrollment = {
  id: string
  trackId: string
  studentId: string | null
  admissionBatchId: string | null
  classId: string
  textbookId: string | null
  textbookIds?: string[]
  classStartDate: string | null
  classStartSessionKey: string | null
  classStartLessonSessionId: string | null
  classStartSession: string | null
  classStartSourceObservationId?: string | null
  status: "planned" | "waitlisted" | "enrolled" | "canceled"
  makeeduRegistered: boolean
  rosterActive: boolean
  rosterReleasedAt: string | null
  rosterReleaseReason: string | null
  rosterReleaseSourceTaskId: string | null
  rosterReleaseKind: "withdrawal" | "transfer" | null
  sortOrder: number
  createdAt: string
  updatedAt: string
}

export type OpsRegistrationAppointment = {
  id: string
  taskId: string
  kind: "level_test" | "visit_consultation"
  scheduledAt: string
  place: string
  status: "scheduled" | "completed" | "canceled"
  notificationRevision: number
  createdAt: string
  updatedAt: string
  customerReminder?: RegistrationCustomerReminderSummary
}

export type RegistrationCustomerReminderState =
  | "scheduled"
  | "not_applicable_same_day_created"
  | "not_applicable_same_day_changed"
  | "processing"
  | "sent"
  | "unknown"
  | "failed_hold"
  | "canceled"

export type RegistrationCustomerReminderSummary = Readonly<{
  state: RegistrationCustomerReminderState
  scheduledFor: string | null
  sentAt: string | null
  updatedAt: string
}>

export type OpsRegistrationLevelTest = {
  id: string
  trackId: string
  appointmentId: string
  attemptNumber: number
  status: "scheduled" | "in_progress" | "completed" | "absent" | "canceled"
  startedAt: string | null
  completedAt: string | null
  materialLink: string | null
  resultWriteRevision?: string | null
}

export type OpsRegistrationConsultation = {
  id: string
  trackId: string
  appointmentId: string | null
  mode: "phone" | "visit"
  status: "waiting" | "scheduled" | "completed" | "canceled"
  directorProfileId: string
  readyAt: string | null
  readySource: RegistrationPhoneReadySource | null
  completedAt: string | null
  outcome: "undecided" | "waiting" | "observation" | "enrollment" | "not_registered" | null
  note: string | null
  createdAt: string
  updatedAt: string
}

export type OpsRegistrationAdmissionBatch = {
  id: string
  taskId: string
  revisionNumber: number
  status: "draft" | "invoiced" | "paid" | "completed" | "canceled"
  invoiceSentAt: string | null
  paymentConfirmedAt: string | null
  createdAt: string
  updatedAt: string
}

export type RegistrationAdmissionChecklistItem =
  | "applicationSent"
  | "makeeduRegistered"
  | "invoiceSent"
  | "paymentConfirmed"
  | "registrationCompleted"

export type RegistrationAdmissionChecklistState = Record<RegistrationAdmissionChecklistItem, boolean>

export type RegistrationAdmissionChecklistMutationResponse = {
  taskId: string
  checklist: RegistrationAdmissionChecklistState
}

export type OpsRegistrationTrackEvent = {
  id: string
  taskId: string
  trackId: string | null
  eventType: string
  subject: RegistrationSubject | null
  source: string | null
  destination: string | null
  reason: string | null
  metadata: Record<string, unknown>
  actorId: string | null
  actorKind: "user" | "system" | "migration" | null
  systemSource: string | null
  reasonCode: string | null
  payloadVersion: 1 | 2 | null
  occurredAt: string
  legacyText: string | null
}

export type OpsRegistrationMigrationLegacySnapshot = {
  snapshotMissing: boolean
  pipelineStatus: string
  studentId: string
  classId: string
  textbookId: string
  currentStudentId: string
  currentClassId: string
  currentTextbookId: string
  levelTestAt: string
  levelTestCompletedAt: string
  phoneConsultationAt: string
  visitConsultationAt: string
  consultationAt: string
  classStartDate: string
  classStartSession: string
  levelTestPlace: string
  levelTestMaterialLink: string
  levelTestResult: string
  visitConsultationPlace: string
  admissionNoticeSent: boolean
  makeeduRegistered: boolean
  makeeduInvoiceSent: boolean
  paymentChecked: boolean
  groups: {
    levelTest: boolean
    consultation: boolean
    placement: boolean
  }
}

export type OpsRegistrationCollectionWindow = {
  loadedCount: number
  totalCount: number | null
  overflow: boolean | null
}

type OpsRegistrationCaseDetailFields<
  TTrack extends OpsRegistrationTrackSummary | OpsRegistrationObservationTrackSummary,
> = {
  task: OpsTask
  commonRevision: number
  admissionApplicationMessageId: string | null
  admissionApplicationMessageStatus: "" | "pending" | "accepted" | "unknown" | "failed_hold"
  admissionApplicationMessageClaimActive: boolean
  admissionApplicationMessageUpdatedAt: string | null
  admissionApplicationAccepted: boolean
  admissionChecklist: RegistrationAdmissionChecklistState
  comments: OpsTaskComment[]
  attachments: OpsTaskAttachment[]
  tracks: TTrack[]
  appointments: OpsRegistrationAppointment[]
  levelTests: OpsRegistrationLevelTest[]
  consultations: OpsRegistrationConsultation[]
  admissionBatches: OpsRegistrationAdmissionBatch[]
  enrollments: OpsRegistrationEnrollment[]
  collectionWindows: {
    scheduledAppointments: OpsRegistrationCollectionWindow
    currentEnrollments: OpsRegistrationCollectionWindow
  }
  events: OpsRegistrationTrackEvent[]
  /** Empty events are not an empty history until the clock has loaded. */
  historyDeferred?: true
  migrationLegacy: OpsRegistrationMigrationLegacySnapshot | null
}

export type OpsRegistrationCaseDetail =
  OpsRegistrationCaseDetailFields<OpsRegistrationTrackSummary>

export type OpsRegistrationObservationCaseDetail =
  OpsRegistrationCaseDetailFields<OpsRegistrationObservationTrackSummary>

export type RegistrationTrackSummaryLoadResult = {
  mode: "legacy" | "maintenance" | "ready"
  tracks: Array<OpsRegistrationTrackSummaryFields<OpsRegistrationWorkflowStatus>>
}

export type RegistrationObservationTrackSummaryLoadResult = {
  mode: "legacy" | "maintenance" | "ready"
  tracks: Array<
    & OpsRegistrationTrackSummaryFields<RegistrationObservationTrackWorkflowStatus>
    & RegistrationObservationSummaryAccess
  >
}

export type OpsRegistrationWorkspaceOptionData = {
  profiles: OpsProfileOption[]
  students: []
  classes: OpsClassOption[]
  textbooks: OpsTextbookOption[]
  teachers: OpsTeacherOption[]
  schemaReady: boolean
  error: string | null
  directorCatalogStatus: "authoritative" | "partial" | "error"
  schools: OpsSchoolOption[]
  schoolCatalogStatus: RegistrationSchoolCatalogStatus
  schoolCatalogError: string | null
}

export type RegistrationCaseCreateResponse = {
  taskId: string
  commonRevision: number
  subjects: RegistrationSubject[]
  tracks: OpsRegistrationTrackSummary[]
}

export type RegistrationCaseCreateWithInitialWorkflowResponse = RegistrationCaseCreateResponse & {
  appointments: OpsRegistrationAppointment[]
  notificationTargets: Array<{ appointmentId: string; notificationRevision: number }>
}

export type RegistrationSubjectSyncResponse = {
  taskId: string
  subjects: RegistrationSubject[]
  tracks: OpsRegistrationTrackSummary[]
}

export type RegistrationCommonUpdateResponse = {
  taskId: string
  commonRevision: number
}

export type RegistrationCaseInquirySaveInput = {
  taskId: string
  studentName: string
  schoolGrade: string
  schoolName: string
  parentPhone: string
  studentPhone: string
  campus: string
  inquiryAt: string
  requestNote: string
  priority: string
  subjects: RegistrationSubject[]
  expectedCommonRevision: number
  expectedSubjects: RegistrationSubject[]
  requestKey: string
}

export type RegistrationCaseInquirySaveResponse = RegistrationCommonUpdateResponse & {
  subjects: RegistrationSubject[]
  tracks: OpsRegistrationTrackSummary[]
  notificationJobs?: RegistrationNotificationJobReference[]
}

export type RegistrationTrackTransitionResponse = {
  taskId: string
  trackId: string
  subject?: RegistrationSubject
  status: OpsRegistrationTrackStatus
  waitingKind?: RegistrationWaitingKind
  levelTestRetakeDecision?: "" | "required" | "not_required"
  stageEnteredAt?: string
  consultationId?: string | null
  enrollmentId?: string | null
  canceledEnrollmentIds?: string[]
}

export type RegistrationWaitingDetailsSaveResponse = {
  trackId: string
  waitingKind: RegistrationWaitingKind
  classId: string
  retakeDecision: "" | "required" | "not_required"
}

export type RegistrationWorkflowStatusMutationResponse = {
  sourceEventIds: string[]
  trackId: string
  workflowStatus: OpsRegistrationWorkflowStatus | "observation_completed"
  workflowRevision: number
  workflowStatusEnteredAt: string
  enrollmentFinalization: {
    trackId: string
    studentId: string
    batchId: string | null
    enrollmentIds: string[]
    changed: boolean
  } | null
}

export type RegistrationDirectorAssignmentResponse = RegistrationTrackTransitionResponse & {
  directorProfileId: string | null
  directorAssignmentSource: "" | "default" | "manual" | "migration"
  directorAssignmentRuleKey: string
  commonRevision?: number
}

export type RegistrationNotificationJobKind =
  | "fanout"
  | "rule_reconciliation"
  | "target_reconciliation"

export type RegistrationNotificationJobReference = {
  jobKind: RegistrationNotificationJobKind
  jobId: string
}

export type RegistrationNotificationJobStatus = RegistrationNotificationJobReference & {
  workflowKey: "registration"
  status: "pending" | "claimed" | "succeeded" | "failed"
  attemptCount: number
  nextAttemptAt: string | null
  lastErrorCode: string | null
  createdAt: string
  completedAt: string | null
}

export type RegistrationAppointmentReminderPreview = {
  ruleId: string
  ruleRevision: string
  variantKey: string
  scheduledFor: string
  audienceKey: string
  channelKey: string
}

export type RegistrationConsultationApplicationResult = OpsRegistrationConsultation & {
  booking?: RegistrationAppointmentMutationResponse
}

export type RegistrationAppointmentMutationResponse = {
  appointmentId: string
  notificationRevision: number
  notificationTargets: Array<{ appointmentId: string; notificationRevision: number }>
  requiresDirectorAssignmentTrackIds: string[]
  notificationJobs: RegistrationNotificationJobReference[]
}

export type RegistrationLevelTestMutationResponse = {
  taskId: string
  trackId: string
  attemptId: string
  appointmentId: string
  attemptNumber: number
  status: OpsRegistrationLevelTest["status"]
  trackStatus: OpsRegistrationTrackStatus
  appointmentStatus: OpsRegistrationAppointment["status"]
  startedAt?: string | null
  completedAt?: string | null
  materialLink?: string | null
  consultationId?: string | null
}

export type RegistrationLevelTestResultSaveResponse = {
  attemptId: string
  trackId: string
  status: "completed" | "absent" | "canceled"
  materialLink: string | null
}

export type RegistrationConsultationCompletionResponse = {
  consultation: OpsRegistrationConsultation
  track: OpsRegistrationTrackSummary
}

export type RegistrationConsultationDetailsSaveResponse = {
  consultationId: string
  trackId: string
  status: "waiting" | "scheduled" | "completed" | "canceled"
  outcome: "" | "undecided" | "waiting" | "observation" | "enrollment" | "not_registered"
  note: string | null
}

export type RegistrationEnrollmentRowsSaveResponse = {
  trackId: string
  rows: OpsRegistrationEnrollment[]
}

export type RegistrationAdmissionMessageClaimResponse =
  | {
      taskId: string
      messageId: string
      messageRequestKey: string
      claimStatus: "pending"
      claimActive: true
      shouldSend: true
      retryRequiresNewMessageKey: false
      studentName: string
      parentPhone: string
      commonRevision: number
    }
  | {
      taskId: string
      messageId: string
      messageRequestKey: string
      claimStatus: "pending" | "accepted" | "unknown" | "failed"
      claimActive: boolean
      shouldSend: false
      retryRequiresNewMessageKey: boolean
    }

export type RegistrationAdmissionProviderEvidence = {
  providerMessageId?: string
  providerGroupId?: string
  lookupRequestKey?: string
  observedState: "accepted" | "failed" | "not_found" | "closed"
  observedStatusCode?: string
  observedStatusMessage?: string
}

export type RegistrationAdmissionMessageReconciliationResponse = {
  taskId: string
  messageId: string
  messageRequestKey: string
  previousStatus: "unknown" | "failed"
  previousClaimActive: true
  nextStatus: "accepted" | "failed"
  claimActive: true
  requiresAdmissionMark: boolean
  requiresRetryRelease: boolean
}

export type RegistrationAdmissionMessageReleaseResponse = {
  taskId: string
  messageId: string
  messageRequestKey: string
  status: "failed"
  claimActive: false
  retryRequiresNewMessageKey: true
}

export type RegistrationAdmissionMarkResponse = {
  taskId: string
  messageId: string
  messageRequestKey: string
  admissionNoticeSent: true
  applied: boolean
}

export type RegistrationAdmissionBatchMutationResponse = {
  applied?: boolean
  batch: OpsRegistrationAdmissionBatch
  trackIds?: string[]
  enrollments?: OpsRegistrationEnrollment[]
}

export type RegistrationAdmissionBatchCompletionResponse = {
  batch: OpsRegistrationAdmissionBatch
  enrollments: OpsRegistrationEnrollment[]
  publicClassesCacheRefresh?: Awaited<ReturnType<typeof invalidatePublicClassesCacheAfterMutation>>
}

export type RegistrationEnrollmentMutationResponse = {
  applied?: boolean
  enrollment: OpsRegistrationEnrollment
  track?: OpsRegistrationTrackSummary
  publicClassesCacheRefresh?: Awaited<ReturnType<typeof invalidatePublicClassesCacheAfterMutation>>
}

export type RegistrationMigrationReviewResponse = {
  taskId: string
  tracks: OpsRegistrationTrackSummary[]
}

export type StudentClassRosterModeResponse = {
  studentId: string
  classId: string
  previousMode: "enrolled" | "waitlist" | "removed"
  nextMode: "enrolled" | "waitlist" | "removed"
  changed: boolean
  studentClassIds: string[]
  studentWaitlistClassIds: string[]
  classStudentIds: string[]
  classWaitlistIds: string[]
}

export type RegistrationEnrollmentRowInput = Readonly<{
  id?: string
  classId: string
  textbookId?: string | null
  textbookIds?: readonly string[]
  classStartDate?: string | null
  classStartSessionKey?: string | null
  classStartLessonSessionId?: string | null
  classStartSession?: string | null
  classStartSourceObservationId?: string | null
  sortOrder: number
}>

export type CreateRegistrationCaseInput = {
  studentName: string; schoolGrade: string; schoolName: string; parentPhone: string
  studentPhone: string; campus: string; inquiryAt: string; subjects: RegistrationSubject[]
  requestNote: string; priority: string; requestKey: string
}
export type RegistrationCaseCreateWithInitialWorkflowInput =
  CreateRegistrationCaseInput & RegistrationInitialWorkflowPayload
export type SyncRegistrationCaseSubjectsInput = {
  taskId: string; subjects: RegistrationSubject[]; expectedSubjects: RegistrationSubject[]; requestKey: string
}
export type UpdateRegistrationCaseCommonInput = {
  taskId: string; studentName: string; schoolGrade: string; schoolName: string
  parentPhone: string; studentPhone: string; campus: string; inquiryAt: string
  requestNote: string; priority: string; expectedCommonRevision: number; requestKey: string
}
export type RouteRegistrationInquiryInput = {
  trackId: string; destination: "consultation_waiting" | "waiting" | "inquiry_closed"
  waitingKind: RegistrationWaitingKind; classId: string; requestKey: string
}
export type AssignRegistrationTrackDirectorInput = {
  trackId: string; directorProfileId: string | null; assignmentSource: "default" | "manual" | "clear_default"
  ruleKey: string | null; expectedCommonRevision: number; requestKey: string
}
export type SaveRegistrationSharedAppointmentInput = {
  appointmentId: string | null; taskId: string; kind: OpsRegistrationAppointment["kind"]
  scheduledAt: string; place: string; trackIds: string[]; replaceRemaining: boolean
  expectedNotificationRevision: number | null; requestKey: string
}
export type CancelRegistrationAppointmentInput = {
  appointmentId: string; expectedNotificationRevision: number; reason: string; requestKey: string
}
export type StartRegistrationLevelTestAttemptInput = { attemptId: string; requestKey: string }
export type CompleteRegistrationLevelTestAttemptInput = {
  attemptId: string; status: "completed" | "absent" | "canceled"; materialLink: string; requestKey: string
}
export type CloseRegistrationLevelTestTrackInput = { trackId: string; reason: string; requestKey: string }
export type CompleteRegistrationConsultationInput = {
  consultationId: string; outcome: "enrollment" | "waiting" | "not_registered"
  waitingKind: RegistrationWaitingKind; classId: string; requestKey: string
}
export type TransitionRegistrationWaitingInput = {
  trackId: string
  action: "change_waiting_kind" | "record_retest_required" | "move_to_enrollment" | "close_not_registered"
  waitingKind: RegistrationWaitingKind; classId: string
  retakeDecision: "" | "required" | "not_required"; reason: string; requestKey: string
}
export type RouteRegistrationEnrollmentDecisionInput = {
  trackId: string; destination: "waiting" | "not_registered"; waitingKind: RegistrationWaitingKind
  classId: string; reason: string; requestKey: string
}
export type SaveRegistrationEnrollmentRowsInput = {
  trackId: string; rows: RegistrationEnrollmentRowInput[]; requestKey: string
}
export type SaveRegistrationEnrollmentDetailsInput = SaveRegistrationEnrollmentRowsInput & {
  expectedRows: RegistrationEnrollmentRowInput[]
  expectedWorkflowRevision: number
}
export type RegistrationEnrollmentDetailsSaveResponse = {
  trackId: string
  rows: RegistrationEnrollmentRowInput[]
  externalReconciliationRequired: boolean
  workflowStatus: RegistrationObservationTrackWorkflowStatus
  workflowRevision: number
  workflowStatusEnteredAt: string
  statusChanged: boolean
}
export type ClaimRegistrationAdmissionMessageInput = { taskId: string; messageRequestKey: string }
export type ReconcileRegistrationAdmissionMessageInput = {
  messageId: string; resolution: "accepted" | "failed"
  providerEvidence: RegistrationAdmissionProviderEvidence; reason: string; requestKey: string
}
export type ReleaseRegistrationAdmissionMessageRetryInput = {
  messageId: string; providerEvidence: RegistrationAdmissionProviderEvidence; reason: string; requestKey: string
}
export type MarkRegistrationAdmissionNoticeSentInput = {
  taskId: string; messageRequestKey: string; requestKey: string
}
export type StartRegistrationAdmissionBatchInput = {
  taskId: string; trackIds: string[]; enrollmentIds: string[]; requestKey: string
}
export type SetRegistrationEnrollmentMakeeduInput = {
  enrollmentId: string; registered: boolean; requestKey: string
}
export type AdvanceRegistrationAdmissionBatchInput = {
  batchId: string; action: "invoice_sent" | "payment_confirmed"; requestKey: string
}
export type CancelRegistrationAdmissionBatchInput = {
  batchId: string; resolutions: Array<Record<string, unknown>>; reason: string; requestKey: string
}
export type CompleteRegistrationAdmissionBatchInput = { batchId: string; requestKey: string }
export type CancelRegistrationEnrollmentInput = {
  enrollmentId: string; destination: "" | "enrollment_decided" | "waiting" | "not_registered"
  waitingKind: RegistrationWaitingKind; classId: string; reason: string; requestKey: string
}
export type ResolveRegistrationMigrationReviewInput = {
  taskId: string
  assignments: Array<Record<string, unknown>>
  trackStates: Array<Record<string, unknown>>
  requestKey: string
}
export type ReopenRegistrationTrackInput = {
  trackId: string; destination: "inquiry" | "consultation_waiting"; reason: string; requestKey: string
}
export type SetStudentClassRosterModeInput = {
  studentId: string; classId: string; nextMode: "enrolled" | "waitlist" | "removed"
  expectedMode: "enrolled" | "waitlist" | "removed"; memo: string
}

export type RegistrationPerformanceSink = {
  mark: (name: string) => void
  measure: (name: string, startMark: string, endMark: string) => void
}

export type RegistrationMeasure = {
  name: string
  cacheHit: boolean
  queryCount: number
  ok: boolean
}

type QueryMetrics = {
  queryCount: number
  deniedAdmissionRead?: object
  detailObservation?: RegistrationDetailObserver
  detailSignal?: AbortSignal
}

type QueryResult = { data: unknown; error: unknown; count?: number | null; status?: number }
type QueryBuilder = PromiseLike<QueryResult> & {
  abortSignal: (signal: AbortSignal) => QueryBuilder
  retry: (enabled: boolean) => QueryBuilder
  select: (columns: string, options?: Record<string, unknown>) => QueryBuilder
  filter: (column: string, operator: string, value: unknown) => QueryBuilder
  eq: (column: string, value: unknown) => QueryBuilder
  is: (column: string, value: unknown) => QueryBuilder
  neq: (column: string, value: unknown) => QueryBuilder
  gte: (column: string, value: unknown) => QueryBuilder
  gt: (column: string, value: unknown) => QueryBuilder
  lt: (column: string, value: unknown) => QueryBuilder
  in: (column: string, values: unknown[]) => QueryBuilder
  or: (filters: string) => QueryBuilder
  order: (column: string, options?: Record<string, unknown>) => QueryBuilder
  range: (from: number, to: number) => QueryBuilder
  limit: (count: number, options?: Record<string, unknown>) => QueryBuilder
  single: () => QueryBuilder
}

export type RegistrationTrackClient = {
  from: (table: string) => QueryBuilder
  rpc: (name: string, args: Record<string, unknown>) => PromiseLike<QueryResult> & {
    retry?: (enabled: boolean) => PromiseLike<QueryResult>
  }
}

export type RegistrationTrackServiceOptions = {
  probeRuntime: () => Promise<RegistrationRuntimeState>
  probeIntakeRuntime: () => Promise<RegistrationIntakeRuntimeState>
  probeObservationRuntime?: () => Promise<RegistrationObservationRuntimeState>
  invalidateRuntimeAfterReadyFailure?: (error: unknown) => never
  performance?: RegistrationPerformanceSink
  recordMeasure?: (measure: RegistrationMeasure) => void
  detailObservation?: RegistrationDetailObservationOptions
  now?: () => number
  randomUUID?: () => string
  onMutationSuccess?: () => void
  requestTimeoutMs?: number
  invalidatePublicClassesCacheAfterMutation?: (
    client: RegistrationTrackClient,
    reason: "class",
  ) => Promise<Awaited<ReturnType<typeof invalidatePublicClassesCacheAfterMutation>>>
}

const PRE_OBSERVATION_TRACK_SUMMARY_COLUMNS = [
  "id",
  "task_id",
  "subject",
  "pipeline_status",
  "workflow_status",
  "workflow_revision",
  "workflow_status_entered_at",
  "director_profile_id",
  "director_assignment_source",
  "director_assignment_rule_key",
  "waiting_kind",
  "waiting_detail_kind",
  "waiting_detail_class_id",
  "waiting_detail_retake_decision",
  "level_test_retake_decision",
  "migration_review_required",
  "stage_entered_at",
  "phone_ready_at",
  "phone_ready_source",
  "updated_at",
  "level_test_scheduled_at",
  "level_test_place",
  "visit_scheduled_at",
  "visit_place",
  "enrollment_detail_rows",
  "director:profiles!ops_registration_subject_tracks_director_profile_id_fkey(id,name)",
].join(",")

const TRACK_SUMMARY_COLUMNS = [
  PRE_OBSERVATION_TRACK_SUMMARY_COLUMNS,
  "observation_return_workflow_status",
  "observation_attempt_count",
  "observation_current_id",
  "observation_current_status",
  "observation_current_appointment_id",
  "observation_nearest_scheduled_at",
  "observation_nearest_place",
  "observation_notification_revision",
  "observation_revision",
  "observation_feedback_revision",
].join(",")

const PRE_INTAKE_TRACK_SUMMARY_COLUMNS = [
  "id",
  "task_id",
  "subject",
  "pipeline_status",
  "director_profile_id",
  "director_assignment_source",
  "director_assignment_rule_key",
  "waiting_kind",
  "level_test_retake_decision",
  "migration_review_required",
  "stage_entered_at",
  "updated_at",
  "visit_scheduled_at",
  "visit_place",
  "director:profiles!ops_registration_subject_tracks_director_profile_id_fkey(id,name)",
].join(",")

const PARENT_DETAIL_COLUMNS = "*,ops_registration_details(*),ops_task_comments(*),ops_task_attachments(*)"
const REGISTRATION_APPOINTMENT_CALENDAR_COLUMNS = [
  "appointment_id",
  "task_id",
  "student_name",
  "kind",
  "scheduled_at",
  "place",
  "status",
  "notification_revision",
  "track_ids",
  "subjects",
  "observation_id",
  "observation_track_id",
  "observation_class_id",
  "observation_class_name",
  "observation_ends_at",
  "observation_teacher_name",
  "observation_classroom_name",
].join(",")
const REGISTRATION_APPOINTMENT_CALENDAR_STATUSES = [
  "scheduled",
  "completed",
  "canceled",
] as const

function value(row: Row | null | undefined, snake: string, camel = "") {
  if (!row) return undefined
  if (Object.prototype.hasOwnProperty.call(row, snake)) return row[snake]
  if (camel && Object.prototype.hasOwnProperty.call(row, camel)) return row[camel]
  return undefined
}

function text(input: unknown) {
  return input === null || input === undefined ? "" : String(input).trim()
}

function nullableText(input: unknown) {
  const normalized = text(input)
  return normalized || null
}

function nullableRegistrationDateTime(input: unknown) {
  const normalized = text(input)
  if (!normalized) return null
  const wallTime = toSeoulDateTimeDraft(normalized)
  if (!wallTime.includes("T")) throw new Error("registration_inquiry_at_invalid")
  // Preserve supplied instants, including sub-minute precision on imported rows.
  if (/(?:Z|[+-]\d{2}(?::?\d{2})?)$/i.test(normalized)) return normalized
  // Existing imports can carry microseconds; Date would round them to milliseconds.
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:[0-5]\d(?:\.\d+)?$/i.test(normalized)) {
    return `${normalized.replace(" ", "T")}+09:00`
  }
  return seoulDateTimeInputToIso(wallTime)
}

function bool(input: unknown) {
  return input === true
}

export function normalizeRegistrationAdmissionChecklist(input: unknown): RegistrationAdmissionChecklistState {
  const checklist = input && typeof input === "object" && !Array.isArray(input)
    ? input as Record<string, unknown>
    : {}
  return {
    applicationSent: bool(checklist.applicationSent),
    makeeduRegistered: bool(checklist.makeeduRegistered),
    invoiceSent: bool(checklist.invoiceSent),
    paymentConfirmed: bool(checklist.paymentConfirmed),
    registrationCompleted: bool(checklist.registrationCompleted),
  }
}

function numberValue(input: unknown) {
  const parsed = Number(input)
  return Number.isFinite(parsed) ? parsed : 0
}

function normalizeRegistrationAppointmentCalendarInput(
  input: RegistrationAppointmentCalendarLoadInput,
) {
  const rangeStart = text(input?.rangeStart)
  const rangeEnd = text(input?.rangeEnd)
  const observationRuntimeVersion = input?.observationRuntimeVersion
  if (observationRuntimeVersion !== 0 && observationRuntimeVersion !== 1) {
    throw new Error("registration_calendar_observation_runtime_invalid")
  }
  const startTime = Date.parse(rangeStart)
  const endTime = Date.parse(rangeEnd)
  if (!Number.isFinite(startTime) || !Number.isFinite(endTime) || startTime >= endTime) {
    throw new Error("registration_calendar_range_invalid")
  }

  const requestedStatuses = input.statuses === undefined ? ["scheduled"] : input.statuses
  if (!Array.isArray(requestedStatuses)) throw new Error("registration_calendar_status_invalid")
  const requested = new Set<unknown>(requestedStatuses)
  if ([...requested].some((status) => !REGISTRATION_APPOINTMENT_CALENDAR_STATUSES.includes(
    status as RegistrationAppointmentCalendarStatus,
  ))) {
    throw new Error("registration_calendar_status_invalid")
  }
  const statuses = REGISTRATION_APPOINTMENT_CALENDAR_STATUSES.filter((status) => requested.has(status))
  return { rangeStart, rangeEnd, statuses, observationRuntimeVersion }
}

function rows(input: unknown): Row[] {
  if (!Array.isArray(input)) return []
  return input.filter((entry): entry is Row => Boolean(entry) && typeof entry === "object")
}

function mergeRowsById(...groups: Row[][]): Row[] {
  const seen = new Set<string>()
  const merged: Row[] = []
  for (const row of groups.flat()) {
    const id = text(value(row, "id"))
    if (id && seen.has(id)) continue
    if (id) seen.add(id)
    merged.push(row)
  }
  return merged
}

function firstRow(input: unknown): Row | null {
  if (Array.isArray(input)) return (input[0] as Row | undefined) || null
  return input && typeof input === "object" ? input as Row : null
}

function stringList(input: unknown) {
  return Array.isArray(input) ? input.map(text).filter(Boolean) : []
}

const REGISTRATION_NOTIFICATION_JOB_KINDS = new Set<RegistrationNotificationJobKind>([
  "fanout",
  "rule_reconciliation",
  "target_reconciliation",
])

const REGISTRATION_NOTIFICATION_JOB_STATUSES = new Set<RegistrationNotificationJobStatus["status"]>([
  "pending",
  "claimed",
  "succeeded",
  "failed",
])

function registrationNotificationJobKind(input: unknown): RegistrationNotificationJobKind {
  const kind = text(input) as RegistrationNotificationJobKind
  if (!REGISTRATION_NOTIFICATION_JOB_KINDS.has(kind)) {
    throw new Error("registration_notification_job_kind_invalid")
  }
  return kind
}

function mapRegistrationNotificationJobReference(row: Row): RegistrationNotificationJobReference {
  const jobId = text(value(row, "job_id", "jobId"))
  if (!jobId) throw new Error("registration_notification_job_id_invalid")
  return {
    jobKind: registrationNotificationJobKind(value(row, "job_kind", "jobKind")),
    jobId,
  }
}

function registrationNotificationJobRows(row: Row) {
  return rows(value(row, "notification_jobs", "notificationJobs"))
}

function mapRegistrationAppointmentMutationResponse(
  input: unknown,
): RegistrationAppointmentMutationResponse {
  const row = firstRow(input)
  if (!row) throw new Error("registration_appointment_response_invalid")
  return {
    appointmentId: text(value(row, "appointment_id", "appointmentId")),
    notificationRevision: numberValue(value(row, "notification_revision", "notificationRevision")),
    notificationTargets: rows(value(row, "notification_targets", "notificationTargets")).map((target) => ({
      appointmentId: text(value(target, "appointment_id", "appointmentId")),
      notificationRevision: numberValue(value(target, "notification_revision", "notificationRevision")),
    })),
    requiresDirectorAssignmentTrackIds: stringList(value(
      row,
      "requires_director_assignment_track_ids",
      "requiresDirectorAssignmentTrackIds",
    )),
    notificationJobs: registrationNotificationJobRows(row).map(mapRegistrationNotificationJobReference),
  }
}

function mapRegistrationAppointmentReminderPreview(row: Row): RegistrationAppointmentReminderPreview {
  return {
    ruleId: text(value(row, "rule_id", "ruleId")),
    ruleRevision: text(value(row, "rule_revision", "ruleRevision")),
    variantKey: text(value(row, "variant_key", "variantKey")),
    scheduledFor: text(value(row, "scheduled_for", "scheduledFor")),
    audienceKey: text(value(row, "audience_key", "audienceKey")),
    channelKey: text(value(row, "channel_key", "channelKey")),
  }
}

function mapRegistrationNotificationJobStatus(input: unknown): RegistrationNotificationJobStatus {
  const row = firstRow(input)
  if (!row) throw new Error("registration_notification_job_status_invalid")
  const attemptCount = numberValue(value(row, "attempt_count", "attemptCount"))
  if (!Number.isInteger(attemptCount) || attemptCount < 0) {
    throw new Error("registration_notification_job_attempt_count_invalid")
  }
  const workflowKey = text(value(row, "workflow_key", "workflowKey"))
  if (workflowKey !== "registration") {
    throw new Error("registration_notification_job_workflow_mismatch")
  }
  const jobStatus = text(value(row, "status")) as RegistrationNotificationJobStatus["status"]
  if (!REGISTRATION_NOTIFICATION_JOB_STATUSES.has(jobStatus)) {
    throw new Error("registration_notification_job_status_invalid")
  }
  return {
    ...mapRegistrationNotificationJobReference(row),
    workflowKey,
    status: jobStatus,
    attemptCount,
    nextAttemptAt: nullableText(value(row, "next_attempt_at", "nextAttemptAt")),
    lastErrorCode: nullableText(value(row, "last_error_code", "lastErrorCode")),
    createdAt: text(value(row, "created_at", "createdAt")),
    completedAt: nullableText(value(row, "completed_at", "completedAt")),
  }
}

function subject(input: unknown): RegistrationSubject {
  const parsed = parseAcademicSubject(input)
  if (!parsed) throw new Error("registration_subject_unsupported")
  return parsed
}

function orderedRegistrationSubjects(values: readonly RegistrationSubject[]): RegistrationSubject[] {
  const order: readonly RegistrationSubject[] = ["영어", "수학", "과학"]
  return values
    .map((value) => subject(value))
    .filter((value, index, subjects) => subjects.indexOf(value) === index)
    .sort((left, right) => order.indexOf(left) - order.indexOf(right))
}

function trackStatus(input: unknown): OpsRegistrationTrackStatus {
  return (text(input) || "inquiry") as OpsRegistrationTrackStatus
}

function workflowStatus(row: Row): OpsRegistrationWorkflowStatus {
  const direct = text(value(row, "workflow_status", "workflowStatus"))
  if (isOpsRegistrationWorkflowStatus(direct)) return direct
  if (isRegistrationObservationTrackWorkflowStatus(direct)) {
    throw new Error("registration_observation_ui_not_ready")
  }
  return opsRegistrationWorkflowStatusFromLegacy({
    status: text(value(row, "pipeline_status", "status")),
    waitingKind: text(value(row, "waiting_kind", "waitingKind")),
  })
}

function registrationObservationTrackWorkflowStatus(
  row: Row,
): RegistrationObservationTrackWorkflowStatus {
  const direct = text(value(row, "workflow_status", "workflowStatus"))
  if (isRegistrationObservationTrackWorkflowStatus(direct)) return direct
  return workflowStatus(row)
}

function waitingKind(input: unknown): RegistrationWaitingKind {
  const normalized = text(input)
  return (["current_class", "current_term_opening", "next_term_opening"].includes(normalized)
    ? normalized
    : "") as RegistrationWaitingKind
}

function directorSource(input: unknown): OpsRegistrationTrackSummary["directorAssignmentSource"] {
  const normalized = text(input)
  return (["default", "manual", "migration"].includes(normalized) ? normalized : "") as OpsRegistrationTrackSummary["directorAssignmentSource"]
}

function retakeDecision(input: unknown): OpsRegistrationTrackSummary["levelTestRetakeDecision"] {
  const normalized = text(input)
  return (["required", "not_required"].includes(normalized) ? normalized : "") as OpsRegistrationTrackSummary["levelTestRetakeDecision"]
}

function phoneReadySource(input: unknown): RegistrationPhoneReadySource | null {
  const normalized = text(input)
  return ([
    "inquiry",
    "level_test_completion",
    "visit_reopened",
    "director_resolved",
    "track_reopened",
    "migration",
    "legacy",
  ].includes(normalized) ? normalized : null) as RegistrationPhoneReadySource | null
}

function embeddedDirector(row: Row) {
  const raw = value(row, "director")
  return firstRow(raw)
}

function mapRegistrationObservationSummary(
  row: Row,
  required = false,
): RegistrationObservationSummaryAccess {
  const rawValues = [
    value(row, "observation_attempt_count", "observationAttemptCount"),
    value(row, "observation_current_id", "observationCurrentId"),
    value(row, "observation_current_status", "observationCurrentStatus"),
    value(row, "observation_current_appointment_id", "observationCurrentAppointmentId"),
    value(row, "observation_nearest_scheduled_at", "observationNearestScheduledAt"),
    value(row, "observation_nearest_place", "observationNearestPlace"),
    value(row, "observation_notification_revision", "observationNotificationRevision"),
    value(row, "observation_revision", "observationRevision"),
    value(row, "observation_feedback_revision", "observationFeedbackRevision"),
  ]
  if (!required && rawValues.every((item) => item === undefined)) {
    return {
      ...EMPTY_REGISTRATION_OBSERVATION_SUMMARY,
      observationSummaryVisible: false,
    }
  }
  if (rawValues.every((item) => item === null)) {
    return {
      ...EMPTY_REGISTRATION_OBSERVATION_SUMMARY,
      observationSummaryVisible: false,
    }
  }
  return {
    ...normalizeRegistrationObservationSummary({
      observationAttemptCount: rawValues[0],
      observationCurrentId: rawValues[1],
      observationCurrentStatus: rawValues[2],
      observationCurrentAppointmentId: rawValues[3],
      observationNearestScheduledAt: rawValues[4],
      observationNearestPlace: rawValues[5],
      observationNotificationRevision: rawValues[6],
      observationRevision: rawValues[7],
      observationFeedbackRevision: rawValues[8],
    }),
    observationSummaryVisible: true,
  }
}

function rowNeedsRegistrationObservationSummary(row: Row): boolean {
  return value(row, "observation_attempt_count", "observationAttemptCount") === undefined
    || value(row, "observation_current_id", "observationCurrentId") === undefined
    || value(row, "observation_current_status", "observationCurrentStatus") === undefined
    || value(row, "observation_current_appointment_id", "observationCurrentAppointmentId") === undefined
    || value(row, "observation_nearest_scheduled_at", "observationNearestScheduledAt") === undefined
    || value(row, "observation_nearest_place", "observationNearestPlace") === undefined
    || value(row, "observation_notification_revision", "observationNotificationRevision") === undefined
    || value(row, "observation_revision", "observationRevision") === undefined
    || value(row, "observation_feedback_revision", "observationFeedbackRevision") === undefined
}

function mapRegistrationEnrollmentRowInput(row: Row): RegistrationEnrollmentRowInput {
  const id = nullableText(value(row, "id"))
  return {
    ...(id ? { id } : {}),
    classId: text(value(row, "classId", "class_id")),
    textbookId: nullableText(value(row, "textbookId", "textbook_id")),
    textbookIds: registrationEnrollmentTextbookIds(row),
    classStartDate: nullableText(value(row, "classStartDate", "class_start_date")),
    classStartSessionKey: nullableText(value(row, "classStartSessionKey", "class_start_session_key")),
    classStartLessonSessionId: nullableText(value(row, "classStartLessonSessionId", "class_start_lesson_session_id")),
    classStartSession: nullableText(value(row, "classStartSession", "class_start_session")),
    classStartSourceObservationId: nullableText(value(
      row,
      "classStartSourceObservationId",
      "class_start_source_observation_id",
    )),
    sortOrder: numberValue(value(row, "sortOrder", "sort_order")),
  }
}

function mapTrackFields<
  TWorkflowStatus extends RegistrationObservationTrackWorkflowStatus,
>(
  row: Row,
  resolvedWorkflowStatus: TWorkflowStatus,
  directorNames = new Map<string, string>(),
  legacy = false,
): OpsRegistrationTrackSummaryFields<TWorkflowStatus> {
  const directorProfileId = nullableText(value(row, "director_profile_id", "directorProfileId"))
  const director = embeddedDirector(row)
  const levelTestScheduledAt = text(value(row, "level_test_scheduled_at", "levelTestScheduledAt"))
  const levelTestPlace = text(value(row, "level_test_place", "levelTestPlace"))
  const visitScheduledAt = text(value(row, "visit_scheduled_at", "visitScheduledAt"))
  const visitPlace = text(value(row, "visit_place", "visitPlace"))
  return {
    id: text(value(row, "id")),
    taskId: text(value(row, "task_id", "taskId")),
    subject: subject(value(row, "subject")),
    status: trackStatus(value(row, "pipeline_status", "status")),
    workflowStatus: resolvedWorkflowStatus,
    workflowRevision: numberValue(value(row, "workflow_revision", "workflowRevision")) || 1,
    workflowStatusEnteredAt: text(value(row, "workflow_status_entered_at", "workflowStatusEnteredAt")),
    ...(value(row, "observation_return_workflow_status", "observationReturnWorkflowStatus") === undefined
      ? {}
      : {
          observationReturnWorkflowStatus: nullableText(value(
            row,
            "observation_return_workflow_status",
            "observationReturnWorkflowStatus",
          )) as RegistrationObservationManagerDetail["track"]["observationReturnWorkflowStatus"],
        }),
    legacy,
    directorProfileId,
    directorName: directorProfileId
      ? text(value(director, "name")) || directorNames.get(directorProfileId) || ""
      : "",
    directorAssignmentSource: directorSource(value(row, "director_assignment_source", "directorAssignmentSource")),
    directorAssignmentRuleKey: text(value(row, "director_assignment_rule_key", "directorAssignmentRuleKey")),
    waitingKind: waitingKind(value(row, "waiting_kind", "waitingKind")),
    waitingDetailKind: waitingKind(value(row, "waiting_detail_kind", "waitingDetailKind")),
    waitingDetailClassId: nullableText(value(row, "waiting_detail_class_id", "waitingDetailClassId")),
    waitingDetailRetakeDecision: retakeDecision(value(row, "waiting_detail_retake_decision", "waitingDetailRetakeDecision")),
    ...(value(row, "enrollment_detail_rows", "enrollmentDetailRows") === undefined ? {} : {
      enrollmentDetailRows: rows(value(row, "enrollment_detail_rows", "enrollmentDetailRows"))
        .map(mapRegistrationEnrollmentRowInput),
    }),
    levelTestRetakeDecision: retakeDecision(value(row, "level_test_retake_decision", "levelTestRetakeDecision")),
    migrationReviewRequired: bool(value(row, "migration_review_required", "migrationReviewRequired")),
    stageEnteredAt: text(value(row, "stage_entered_at", "stageEnteredAt")),
    phoneReadyAt: nullableText(value(row, "phone_ready_at", "phoneReadyAt")),
    phoneReadySource: phoneReadySource(value(row, "phone_ready_source", "phoneReadySource")),
    ...(levelTestScheduledAt ? { levelTestScheduledAt, levelTestPlace } : {}),
    ...(visitScheduledAt ? { visitScheduledAt, visitPlace } : {}),
  }
}

function mapTrack(
  row: Row,
  directorNames = new Map<string, string>(),
  legacy = false,
  observationSummaryRequired = false,
): OpsRegistrationTrackSummary {
  const trackFields = mapTrackFields(row, workflowStatus(row), directorNames, legacy)
  const mappedObservationSummary = !observationSummaryRequired
    && rowNeedsRegistrationObservationSummary(row)
    ? {
        ...EMPTY_REGISTRATION_OBSERVATION_SUMMARY,
        observationSummaryVisible: false,
      }
    : mapRegistrationObservationSummary(row, observationSummaryRequired)
  const observationSummary: RegistrationObservationSummary = {
    observationAttemptCount: mappedObservationSummary.observationAttemptCount,
    observationCurrentId: mappedObservationSummary.observationCurrentId,
    observationCurrentStatus: mappedObservationSummary.observationCurrentStatus,
    observationCurrentAppointmentId: mappedObservationSummary.observationCurrentAppointmentId,
    observationNearestScheduledAt: mappedObservationSummary.observationNearestScheduledAt,
    observationNearestPlace: mappedObservationSummary.observationNearestPlace,
    observationNotificationRevision: mappedObservationSummary.observationNotificationRevision,
    observationRevision: mappedObservationSummary.observationRevision,
    observationFeedbackRevision: mappedObservationSummary.observationFeedbackRevision,
  }
  return {
    ...trackFields,
    ...observationSummary,
  }
}

function mapRegistrationObservationTrackSummary(
  row: Row,
  observationSummaryRequired: boolean,
): OpsRegistrationObservationTrackSummary {
  return {
    ...mapTrackFields(row, registrationObservationTrackWorkflowStatus(row)),
    ...mapRegistrationObservationSummary(row, observationSummaryRequired),
  }
}

function mapGenericTrackSummary(
  row: Row,
): RegistrationTrackSummaryLoadResult["tracks"][number] {
  return mapTrackFields(row, workflowStatus(row))
}

function mapEnrollment(row: Row): OpsRegistrationEnrollment {
  const releaseKind = nullableText(value(row, "roster_release_kind", "rosterReleaseKind"))
  return {
    id: text(value(row, "id")),
    trackId: text(value(row, "track_id", "trackId")),
    studentId: nullableText(value(row, "student_id", "studentId")),
    admissionBatchId: nullableText(value(row, "admission_batch_id", "admissionBatchId")),
    classId: text(value(row, "class_id", "classId")),
    textbookId: nullableText(value(row, "textbook_id", "textbookId")),
    textbookIds: registrationEnrollmentTextbookIds(row),
    classStartDate: nullableText(value(row, "class_start_date", "classStartDate")),
    classStartSessionKey: nullableText(value(row, "class_start_session_key", "classStartSessionKey")),
    classStartLessonSessionId: nullableText(value(row, "class_start_lesson_session_id", "classStartLessonSessionId")),
    classStartSession: nullableText(value(row, "class_start_session", "classStartSession")),
    classStartSourceObservationId: nullableText(value(
      row,
      "class_start_source_observation_id",
      "classStartSourceObservationId",
    )),
    status: (text(value(row, "status")) || "planned") as OpsRegistrationEnrollment["status"],
    makeeduRegistered: bool(value(row, "makeedu_registered", "makeeduRegistered")),
    rosterActive: bool(value(row, "roster_active", "rosterActive")),
    rosterReleasedAt: nullableText(value(row, "roster_released_at", "rosterReleasedAt")),
    rosterReleaseReason: nullableText(value(row, "roster_release_reason", "rosterReleaseReason")),
    rosterReleaseSourceTaskId: nullableText(value(row, "roster_release_source_task_id", "rosterReleaseSourceTaskId")),
    rosterReleaseKind: releaseKind === "withdrawal" || releaseKind === "transfer" ? releaseKind : null,
    sortOrder: numberValue(value(row, "sort_order", "sortOrder")),
    createdAt: text(value(row, "created_at", "createdAt")),
    updatedAt: text(value(row, "updated_at", "updatedAt")),
  }
}

function mapAppointment(row: Row): OpsRegistrationAppointment {
  return {
    id: text(value(row, "id")),
    taskId: text(value(row, "task_id", "taskId")),
    kind: (text(value(row, "kind")) || "level_test") as OpsRegistrationAppointment["kind"],
    scheduledAt: text(value(row, "scheduled_at", "scheduledAt")),
    place: text(value(row, "place")),
    status: (text(value(row, "status")) || "scheduled") as OpsRegistrationAppointment["status"],
    notificationRevision: numberValue(value(row, "notification_revision", "notificationRevision")),
    createdAt: text(value(row, "created_at", "createdAt")),
    updatedAt: text(value(row, "updated_at", "updatedAt")),
  }
}

const REGISTRATION_CUSTOMER_REMINDER_STATES = new Set<RegistrationCustomerReminderState>([
  "scheduled",
  "not_applicable_same_day_created",
  "not_applicable_same_day_changed",
  "processing",
  "sent",
  "unknown",
  "failed_hold",
  "canceled",
])

function reminderTimestamp(input: unknown, field: string, nullable = false): string | null {
  if (input === null && nullable) return null
  const timestamp = text(input)
  if (!timestamp || !Number.isFinite(Date.parse(timestamp))) {
    throw new Error(`registration_customer_reminder_${field}_invalid`)
  }
  return timestamp
}

function mapRegistrationCustomerReminderSummary(row: Row): {
  appointmentId: string
  summary: RegistrationCustomerReminderSummary
} {
  const expectedKeys = ["appointment_id", "scheduled_for", "sent_at", "state", "updated_at"]
  const keys = Object.keys(row).sort()
  if (keys.length !== expectedKeys.length || keys.some((key, index) => key !== expectedKeys[index])) {
    throw new Error("registration_customer_reminder_summary_shape_invalid")
  }
  const appointmentId = text(row.appointment_id)
  const state = text(row.state) as RegistrationCustomerReminderState
  if (!appointmentId || !REGISTRATION_CUSTOMER_REMINDER_STATES.has(state)) {
    throw new Error("registration_customer_reminder_summary_invalid")
  }
  return {
    appointmentId,
    summary: Object.freeze({
      state,
      scheduledFor: reminderTimestamp(row.scheduled_for, "scheduled_for", true),
      sentAt: reminderTimestamp(row.sent_at, "sent_at", true),
      updatedAt: reminderTimestamp(row.updated_at, "updated_at") as string,
    }),
  }
}

function mapLevelTest(row: Row): OpsRegistrationLevelTest {
  return {
    id: text(value(row, "id")),
    trackId: text(value(row, "track_id", "trackId")),
    appointmentId: text(value(row, "appointment_id", "appointmentId")),
    attemptNumber: numberValue(value(row, "attempt_number", "attemptNumber")),
    status: (text(value(row, "status")) || "scheduled") as OpsRegistrationLevelTest["status"],
    startedAt: nullableText(value(row, "started_at", "startedAt")),
    completedAt: nullableText(value(row, "completed_at", "completedAt")),
    materialLink: nullableText(value(row, "material_link", "materialLink")),
    resultWriteRevision: getRegistrationLevelResultWriteRevision(value(row, "result_write_revision", "resultWriteRevision")),
  }
}

function mapConsultation(row: Row): OpsRegistrationConsultation {
  const outcome = nullableText(value(row, "outcome"))
  return {
    id: text(value(row, "id")),
    trackId: text(value(row, "track_id", "trackId")),
    appointmentId: nullableText(value(row, "appointment_id", "appointmentId")),
    mode: (text(value(row, "mode")) || "phone") as OpsRegistrationConsultation["mode"],
    status: (text(value(row, "status")) || "waiting") as OpsRegistrationConsultation["status"],
    directorProfileId: text(value(row, "director_profile_id", "directorProfileId")),
    readyAt: nullableText(value(row, "ready_at", "readyAt")),
    readySource: phoneReadySource(value(row, "ready_source", "readySource")),
    completedAt: nullableText(value(row, "completed_at", "completedAt")),
    outcome: (["undecided", "waiting", "observation", "enrollment", "not_registered"].includes(outcome || "") ? outcome : null) as OpsRegistrationConsultation["outcome"],
    note: nullableText(value(row, "note")),
    createdAt: text(value(row, "created_at", "createdAt")),
    updatedAt: text(value(row, "updated_at", "updatedAt")),
  }
}

function mapBatch(row: Row): OpsRegistrationAdmissionBatch {
  return {
    id: text(value(row, "id")),
    taskId: text(value(row, "task_id", "taskId")),
    revisionNumber: numberValue(value(row, "revision_number", "revisionNumber")),
    status: (text(value(row, "status")) || "draft") as OpsRegistrationAdmissionBatch["status"],
    invoiceSentAt: nullableText(value(row, "invoice_sent_at", "invoiceSentAt")),
    paymentConfirmedAt: nullableText(value(row, "payment_confirmed_at", "paymentConfirmedAt")),
    createdAt: text(value(row, "created_at", "createdAt")),
    updatedAt: text(value(row, "updated_at", "updatedAt")),
  }
}

function parseJsonRecord(input: unknown): Record<string, unknown> | null {
  if (input && typeof input === "object" && !Array.isArray(input)) return input as Record<string, unknown>
  if (typeof input !== "string") return null
  try {
    const parsed = JSON.parse(input) as unknown
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : null
  } catch {
    return null
  }
}

function registrationTrackEventPayloadVersion(payload: Record<string, unknown> | null) {
  if (payload?.version === 1 || payload?.version === "1") return 1
  if (payload?.version === 2 || payload?.version === "2") return 2
  return null
}

function exactRegistrationTrackEventType(input: unknown) {
  return typeof input === "string" ? input : ""
}

function recordedCaseCreationTime(input: unknown) {
  if (typeof input !== "string") return ""
  // The producer writes a complete timestamptz. Date.parse alone accepts year-
  // only strings, local times and overflowing dates, none of which prove a time.
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.exec(input)
  if (!match || Number(match[2]) > 23 || Number(match[3]) > 59 || Number(match[4]) > 59) return ""
  const day = new Date(`${match[1]}T00:00:00Z`)
  if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== match[1]) return ""
  return Number.isFinite(Date.parse(input)) ? input : ""
}

const REGISTRATION_COMMON_FIELD_LABELS: ReadonlyArray<readonly [string, string]> = [
  ["studentName", "학생명"],
  ["schoolGrade", "학년"],
  ["schoolName", "학교"],
  ["parentPhone", "학부모 전화"],
  ["studentPhone", "학생 전화"],
  ["campus", "캠퍼스"],
  ["inquiryAt", "문의일시"],
  ["requestNote", "요청 사항"],
  ["priority", "우선순위"],
]

function parseJsonStringArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((item) => text(item)).filter(Boolean)
  if (typeof value !== "string" || !value.trim()) return []
  try {
    const parsed = JSON.parse(value)
    return Array.isArray(parsed) ? parsed.map((item) => text(item)).filter(Boolean) : []
  } catch {
    return []
  }
}

function extractChangedRegistrationCommonFields(
  beforeRaw: unknown,
  afterRaw: Record<string, unknown> | null,
): string[] {
  if (!afterRaw) return []
  const before = parseJsonRecord(beforeRaw) || {}
  const changed: string[] = []
  for (const [key, label] of REGISTRATION_COMMON_FIELD_LABELS) {
    if (text(before[key]) !== text(afterRaw[key])) changed.push(label)
  }
  return changed
}

function mapTrackEvent(row: Row): OpsRegistrationTrackEvent {
  const outerEventType = exactRegistrationTrackEventType(
    value(row, "event_type", "eventType"),
  )
  const rowActorId = nullableText(value(row, "actor_id", "actorId"))
  const rowCreatedAt = text(value(row, "created_at", "createdAt"))
  const isFlatAuditOuter = outerEventType === "registration_fact_saved"
    || outerEventType === "registration_common_info_updated"
    || outerEventType === "registration_subjects_synced"
    || outerEventType === "registration_subject_removed"
    || outerEventType === "registration_subject_archived"
    || outerEventType === "registration_subject_restored"
  const rawPayload = outerEventType === "registration_track_event"
    || outerEventType === "registration_case_created"
    || isFlatAuditOuter
    ? parseJsonRecord(value(row, "after_value", "afterValue"))
    : null

  if (
    outerEventType === "registration_fact_saved"
    && registrationTrackEventPayloadVersion(rawPayload) === 1
    && typeof rawPayload?.factType === "string"
    && rawPayload.factType.trim()
  ) {
    const factType = rawPayload.factType.trim()
    return {
      id: text(value(row, "id")),
      taskId: text(value(row, "task_id", "taskId")),
      trackId: nullableText(rawPayload.trackId),
      eventType: `registration_fact:${factType}`,
      subject: null,
      source: null,
      destination: null,
      reason: null,
      metadata: parseJsonRecord(rawPayload.payload) || {},
      actorId: rowActorId,
      actorKind: rowActorId ? "user" : null,
      systemSource: null,
      reasonCode: null,
      payloadVersion: 2,
      occurredAt: rowCreatedAt,
      legacyText: null,
    }
  }

  if (
    outerEventType === "registration_common_info_updated"
    && registrationTrackEventPayloadVersion(rawPayload) === 1
  ) {
    const changedFields = extractChangedRegistrationCommonFields(
      value(row, "before_value", "beforeValue"),
      rawPayload,
    )
    return {
      id: text(value(row, "id")),
      taskId: text(value(row, "task_id", "taskId")),
      trackId: null,
      eventType: outerEventType,
      subject: null,
      source: null,
      destination: null,
      reason: null,
      metadata: { changedFields },
      actorId: rowActorId,
      actorKind: rowActorId ? "user" : null,
      systemSource: null,
      reasonCode: null,
      payloadVersion: 2,
      occurredAt: rowCreatedAt,
      legacyText: null,
    }
  }

  if (
    outerEventType === "registration_subjects_synced"
    && registrationTrackEventPayloadVersion(rawPayload) === 1
  ) {
    const actorId = nullableText(rawPayload?.actorId) || rowActorId
    const occurredAt = recordedCaseCreationTime(rawPayload?.occurredAt) || rowCreatedAt
    return {
      id: text(value(row, "id")),
      taskId: text(value(row, "task_id", "taskId")),
      trackId: null,
      eventType: outerEventType,
      subject: null,
      source: null,
      destination: null,
      reason: null,
      metadata: {
        beforeSubjects: parseJsonStringArray(value(row, "before_value", "beforeValue")),
        subjects: parseJsonStringArray(rawPayload?.subjects),
      },
      actorId,
      actorKind: actorId ? "user" : null,
      systemSource: null,
      reasonCode: null,
      payloadVersion: 2,
      occurredAt,
      legacyText: null,
    }
  }

  if (
    (outerEventType === "registration_subject_removed"
      || outerEventType === "registration_subject_archived"
      || outerEventType === "registration_subject_restored")
    && registrationTrackEventPayloadVersion(rawPayload) === 1
  ) {
    const actorId = nullableText(rawPayload?.actorId) || rowActorId
    const occurredAt = recordedCaseCreationTime(rawPayload?.occurredAt) || rowCreatedAt
    return {
      id: text(value(row, "id")),
      taskId: text(value(row, "task_id", "taskId")),
      trackId: nullableText(rawPayload?.trackId),
      eventType: outerEventType,
      subject: parseAcademicSubject(nullableText(rawPayload?.subject)),
      source: null,
      destination: null,
      reason: null,
      metadata: {},
      actorId,
      actorKind: actorId ? "user" : null,
      systemSource: null,
      reasonCode: null,
      payloadVersion: 2,
      occurredAt,
      legacyText: null,
    }
  }

  // Case creation has its own v1 producer, without an inner eventType/metadata.
  // Read only its documented audit fields; never expose its student snapshot or
  // infer a missing creator/time from the current owner or insertion timestamp.
  const caseCreated = outerEventType === "registration_case_created"
    && registrationTrackEventPayloadVersion(rawPayload) === 1
  const caseActorId = caseCreated && typeof rawPayload?.actorId === "string"
    ? nullableText(rawPayload.actorId)
    : null
  const caseOccurredAt = caseCreated ? recordedCaseCreationTime(rawPayload?.occurredAt) : ""
  const payload = caseCreated
    ? { version: 1, eventType: outerEventType, actorId: caseActorId, occurredAt: caseOccurredAt }
    : outerEventType === "registration_track_event" ? rawPayload : null
  const payloadVersion = registrationTrackEventPayloadVersion(payload)
  const versionOne = payloadVersion === 1 ? payload : null
  const versionTwo = payloadVersion === 2 ? payload : null
  const canonical = versionTwo || versionOne
  const rawSubject = canonical ? nullableText(canonical.subject) : null
  const rawActorKind = versionTwo ? text(versionTwo.actor_kind) : ""
  const actorKind = rawActorKind === "user"
    || rawActorKind === "system"
    || rawActorKind === "migration"
    ? rawActorKind
    : null
  const reasonCode = versionTwo
    ? nullableText(versionTwo.reason_code)
    : versionOne
      ? nullableText(versionOne.reason)
      : null
  return {
    id: text(value(row, "id")),
    taskId: text(value(row, "task_id", "taskId")),
    trackId: versionTwo
      ? nullableText(versionTwo.track_id)
      : versionOne
        ? nullableText(versionOne.trackId)
        : null,
    eventType: versionTwo
      ? exactRegistrationTrackEventType(versionTwo.event_type) || outerEventType
      : versionOne
        ? exactRegistrationTrackEventType(versionOne.eventType) || outerEventType
        : outerEventType,
    subject: parseAcademicSubject(rawSubject),
    source: canonical ? nullableText(canonical.source) : null,
    destination: canonical ? nullableText(canonical.destination) : null,
    reason: reasonCode,
    metadata: canonical
      ? parseJsonRecord(canonical.metadata) || {}
      : {
          fieldName: text(value(row, "field_name", "fieldName")),
          beforeValue: nullableText(value(row, "before_value", "beforeValue")),
          afterValue: nullableText(value(row, "after_value", "afterValue")),
        },
    actorId: versionTwo
      ? nullableText(versionTwo.actor_profile_id)
      : versionOne
        ? nullableText(versionOne.actorId)
        : nullableText(value(row, "actor_id", "actorId")),
    actorKind: caseCreated ? (caseActorId ? "user" : null) : actorKind,
    systemSource: versionTwo ? nullableText(versionTwo.system_source) : null,
    reasonCode,
    payloadVersion,
    occurredAt: caseCreated
      ? caseOccurredAt
      : versionTwo
      ? text(versionTwo.occurred_at) || text(value(row, "created_at", "createdAt"))
      : versionOne
        ? text(versionOne.occurredAt) || text(value(row, "created_at", "createdAt"))
        : text(value(row, "created_at", "createdAt")),
    legacyText: canonical ? null : nullableText(value(row, "after_value", "afterValue")),
  }
}

const REGISTRATION_OBSERVATION_EVENT_PREFIX = "registration_observation_"

function isBookingOnlyRegistrationAppointmentRow(row: Row) {
  return text(value(row, "kind")) === "observation_class"
}

function isBookingOnlyRegistrationEventRow(row: Row) {
  const outerEventType = exactRegistrationTrackEventType(
    value(row, "event_type", "eventType"),
  )
  if (outerEventType.startsWith(REGISTRATION_OBSERVATION_EVENT_PREFIX)) return true
  if (outerEventType !== "registration_track_event") return false

  const payload = parseJsonRecord(value(row, "after_value", "afterValue"))
  const payloadVersion = registrationTrackEventPayloadVersion(payload)
  const innerEventType = payloadVersion === 2
    ? exactRegistrationTrackEventType(payload?.event_type)
    : payloadVersion === 1
      ? exactRegistrationTrackEventType(payload?.eventType)
      : ""
  return innerEventType.startsWith(REGISTRATION_OBSERVATION_EVENT_PREFIX)
}

function withoutBookingOnlyRegistrationObservationDetail<
  TTrack extends OpsRegistrationTrackSummary | OpsRegistrationObservationTrackSummary,
>(
  detail: OpsRegistrationCaseDetailFields<TTrack>,
): OpsRegistrationCaseDetailFields<TTrack> {
  return {
    ...detail,
    appointments: detail.appointments.filter(
      (appointment) => String(appointment.kind) !== "observation_class",
    ),
    events: detail.events.filter(
      (event) => !event.eventType.startsWith(REGISTRATION_OBSERVATION_EVENT_PREFIX),
    ),
  }
}

function buildRegistrationMigrationLegacySnapshot(
  parentRow: Row,
  detailRow: Row,
  eventRows: Row[],
): OpsRegistrationMigrationLegacySnapshot {
  const importRow = eventRows.find((row) => {
    if (text(value(row, "event_type", "eventType")) !== "legacy_registration_imported") return false
    const after = parseJsonRecord(value(row, "after_value", "afterValue"))
    return after && numberValue(after.version) === 1
  }) || null
  const before = parseJsonRecord(value(importRow, "before_value", "beforeValue")) || {}
  const after = parseJsonRecord(value(importRow, "after_value", "afterValue")) || {}
  const timestamps = parseJsonRecord(after.timestamps) || {}
  const legacyBooleans = parseJsonRecord(after.legacyBooleans) || {}
  const studentId = text(before.studentId)
  const classId = text(before.classId)
  const textbookId = text(before.textbookId)
  const levelTestAt = text(timestamps.levelTestAt)
  const levelTestCompletedAt = text(timestamps.levelTestCompletedAt)
  const phoneConsultationAt = text(timestamps.phoneConsultationAt)
  const visitConsultationAt = text(timestamps.visitConsultationAt)
  const consultationAt = text(timestamps.consultationAt)
  const classStartDate = text(timestamps.classStartDate)
  const classStartSession = text(timestamps.classStartSession)
  const levelTestPlace = text(value(detailRow, "level_test_place", "levelTestPlace"))
  const levelTestMaterialLink = text(value(detailRow, "level_test_material_link", "levelTestMaterialLink"))
  const levelTestResult = text(value(detailRow, "level_test_result", "levelTestResult"))
  const visitConsultationPlace = text(value(detailRow, "visit_consultation_place", "visitConsultationPlace"))
  const admissionNoticeSent = bool(legacyBooleans.admissionNoticeSent)
  const makeeduRegistered = bool(legacyBooleans.makeeduRegistered)
  const makeeduInvoiceSent = bool(legacyBooleans.makeeduInvoiceSent)
  const paymentChecked = bool(legacyBooleans.paymentChecked)

  return {
    snapshotMissing: !importRow,
    pipelineStatus: text(before.pipelineStatus),
    studentId,
    classId,
    textbookId,
    currentStudentId: text(value(parentRow, "student_id", "studentId")),
    currentClassId: text(value(parentRow, "class_id", "classId")),
    currentTextbookId: text(value(parentRow, "textbook_id", "textbookId")),
    levelTestAt,
    levelTestCompletedAt,
    phoneConsultationAt,
    visitConsultationAt,
    consultationAt,
    classStartDate,
    classStartSession,
    levelTestPlace,
    levelTestMaterialLink,
    levelTestResult,
    visitConsultationPlace,
    admissionNoticeSent,
    makeeduRegistered,
    makeeduInvoiceSent,
    paymentChecked,
    groups: {
      levelTest: Boolean(levelTestAt || levelTestCompletedAt || levelTestPlace || levelTestMaterialLink || levelTestResult),
      consultation: Boolean(visitConsultationAt || consultationAt || visitConsultationPlace || phoneConsultationAt),
      placement: Boolean(
        studentId || classId || textbookId || classStartDate || classStartSession
        || admissionNoticeSent || makeeduRegistered || makeeduInvoiceSent || paymentChecked
      ),
    },
  }
}

function mapComment(row: Row): OpsTaskComment {
  const authorId = text(value(row, "author_id", "authorId"))
  return {
    id: text(value(row, "id")),
    taskId: text(value(row, "task_id", "taskId")),
    authorId,
    authorLabel: text(value(row, "author_label", "authorLabel")) || authorId,
    body: text(value(row, "body")),
    createdAt: text(value(row, "created_at", "createdAt")),
  }
}

function mapAttachment(row: Row): OpsTaskAttachment {
  const uploadedBy = text(value(row, "uploaded_by", "uploadedBy"))
  return {
    id: text(value(row, "id")),
    taskId: text(value(row, "task_id", "taskId")),
    fileName: text(value(row, "file_name", "fileName")),
    fileKind: text(value(row, "file_kind", "fileKind")),
    driveFileId: text(value(row, "drive_file_id", "driveFileId")),
    driveLink: text(value(row, "drive_link", "driveLink")),
    uploadedBy,
    uploadedByLabel: text(value(row, "uploaded_by_label", "uploadedByLabel")) || uploadedBy,
    uploadedAt: text(value(row, "uploaded_at", "uploadedAt")),
  }
}

function mapTask(row: Row, detail: Row, comments: OpsTaskComment[], attachments: OpsTaskAttachment[]): OpsTask {
  const completedBy = text(value(row, "completed_by", "completedBy"))

  return {
    id: text(value(row, "id")),
    title: text(value(row, "title")),
    type: "registration",
    status: (text(value(row, "status")) || "requested") as OpsTask["status"],
    priority: (text(value(row, "priority")) || "normal") as OpsTask["priority"],
    requestedBy: text(value(row, "requested_by", "requestedBy")),
    requestedByLabel: text(value(row, "requested_by_label", "requestedByLabel")),
    requestedTeam: text(value(row, "requested_team", "requestedTeam")),
    assigneeId: text(value(row, "assignee_id", "assigneeId")),
    assigneeLabel: text(value(row, "assignee_label", "assigneeLabel")),
    assigneeTeam: text(value(row, "assignee_team", "assigneeTeam")),
    secondaryAssigneeId: text(value(row, "secondary_assignee_id", "secondaryAssigneeId")),
    secondaryAssigneeLabel: text(value(row, "secondary_assignee_label", "secondaryAssigneeLabel")),
    studentId: text(value(row, "student_id", "studentId")),
    studentName: text(value(row, "student_name", "studentName")),
    classId: text(value(row, "class_id", "classId")),
    className: text(value(row, "class_name", "className")),
    textbookId: text(value(row, "textbook_id", "textbookId")),
    textbookTitle: text(value(row, "textbook_title", "textbookTitle")),
    campus: text(value(row, "campus")),
    subject: text(value(row, "subject")),
    startAt: text(value(row, "start_at", "startAt")),
    dueAt: text(value(row, "due_at", "dueAt")),
    completedBy,
    completedByLabel: text(value(row, "completed_by_label", "completedByLabel")),
    completedAt: text(value(row, "completed_at", "completedAt")),
    memo: text(value(row, "memo")),
    createdAt: text(value(row, "created_at", "createdAt")),
    updatedAt: text(value(row, "updated_at", "updatedAt")),
    registration: {
      pipelineStatus: text(value(detail, "pipeline_status", "pipelineStatus")),
      inquiryAt: text(value(detail, "inquiry_at", "inquiryAt")),
      schoolGrade: text(value(detail, "school_grade", "schoolGrade")),
      schoolName: text(value(detail, "school_name", "schoolName")),
      parentPhone: text(value(detail, "parent_phone", "parentPhone")),
      studentPhone: text(value(detail, "student_phone", "studentPhone")),
      requestNote: text(value(detail, "request_note", "requestNote")),
      admissionNoticeSent: bool(value(detail, "admission_notice_sent", "admissionNoticeSent")),
    },
    comments,
    attachments,
    events: [],
  }
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function normalizeUuid(input: unknown) {
  const normalized = nullableText(input)
  return normalized && UUID_PATTERN.test(normalized) ? normalized : null
}

function registrationEnrollmentTextbookIds(row: Row) {
  const ids = value(row, "textbookIds", "textbook_ids")
  return Array.isArray(ids)
    ? [...new Set(ids.map(text).filter(Boolean))]
    : [nullableText(value(row, "textbookId", "textbook_id"))].filter((id): id is string => Boolean(id))
}

function registrationEnrollmentRowPayload(row: RegistrationEnrollmentRowInput) {
  return {
    id: normalizeUuid(row.id),
    classId: row.classId,
    textbookId: normalizeUuid(row.textbookIds ? row.textbookIds[0] : row.textbookId),
    ...(row.textbookIds ? { textbookIds: [...row.textbookIds] } : {}),
    classStartDate: nullableText(row.classStartDate),
    classStartSessionKey: nullableText(row.classStartSessionKey),
    classStartLessonSessionId: normalizeUuid(row.classStartLessonSessionId),
    classStartSession: nullableText(row.classStartSession),
    classStartSourceObservationId: normalizeUuid(row.classStartSourceObservationId),
    sortOrder: row.sortOrder,
  }
}

function guardedRegistrationEnrollmentRowsAreValid(
  returnedRows: unknown,
  requestedRows: readonly RegistrationEnrollmentRowInput[],
  externalized: boolean,
): returnedRows is Row[] {
  if (!Array.isArray(returnedRows) || returnedRows.length !== requestedRows.length) return false
  const nullableUuid = (item: unknown) => item === null
    || (typeof item === "string" && UUID_PATTERN.test(item))
  const nullableString = (item: unknown) => item === null
    || (typeof item === "string" && item.trim().length > 0)
  const requested = new Map(requestedRows.map(row => [normalizeUuid(row.classId), row]))
  if (requested.has(null) || requested.size !== requestedRows.length) return false
  const returnedClasses = new Set<string>()
  for (const row of returnedRows) {
    if (!row || typeof row !== "object" || Array.isArray(row)
      || typeof row.classId !== "string" || !UUID_PATTERN.test(row.classId)
      || !nullableUuid(row.id) || (!externalized && row.id === null)
      || !nullableUuid(row.textbookId) || !nullableUuid(row.classStartLessonSessionId)
      || !nullableUuid(row.classStartSourceObservationId)
      || !nullableString(row.classStartSessionKey) || !nullableString(row.classStartSession)
      || !Number.isInteger(row.sortOrder) || row.sortOrder < 0
      || !Array.isArray(row.textbookIds)
      || row.textbookIds.some((id: unknown) => typeof id !== "string" || !UUID_PATTERN.test(id))) return false
    const classId = row.classId.toLowerCase()
    const request = requested.get(classId)
    if (!request || returnedClasses.has(classId)) return false
    returnedClasses.add(classId)
    const books = row.textbookIds.map((id: string) => id.toLowerCase())
    const requestedBooks = [...new Set((request.textbookIds
      || [request.textbookId].filter(Boolean)).map(normalizeUuid))]
    if (books.length !== new Set(books).size
      || normalizeUuid(row.textbookId) !== (books[0] || null)
      || JSON.stringify(books) !== JSON.stringify(requestedBooks)
      || (normalizeUuid(request.id) && normalizeUuid(request.id) !== normalizeUuid(row.id))
      || row.sortOrder !== request.sortOrder
      || nullableText(request.classStartDate) !== row.classStartDate
      || nullableText(request.classStartSessionKey) !== row.classStartSessionKey
      || normalizeUuid(request.classStartSourceObservationId) !== normalizeUuid(row.classStartSourceObservationId)) return false
    if (row.classStartDate === null) {
      if (row.classStartSessionKey !== null || row.classStartSession !== null
        || row.classStartLessonSessionId !== null || row.classStartSourceObservationId !== null) return false
    } else if (typeof row.classStartDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(row.classStartDate)
      || !Number.isFinite(Date.parse(`${row.classStartDate}T00:00:00Z`))
      || row.classStartSessionKey === null
      || (row.classStartSession === null && !(externalized && row.classStartSourceObservationId !== null))) return false
  }
  return true
}

function requireRequestKey(input: unknown) {
  const requestKey = text(input)
  if (!requestKey) throw new Error("A non-empty request key is required.")
  return requestKey
}

function normalizeRegistrationInitialLevelTestAppointment(
  input: RegistrationCaseCreateWithInitialWorkflowInput,
): RegistrationCaseCreateWithInitialWorkflowInput {
  if (!input.levelTestAppointment) return input
  const place = normalizeRegistrationLevelTestPlace(input.levelTestAppointment.place)
  if (!place) throw new Error("registration_level_test_place_invalid")
  if (place === input.levelTestAppointment.place) return input
  return {
    ...input,
    levelTestAppointment: {
      ...input.levelTestAppointment,
      place,
    },
  }
}

function normalizeRegistrationSharedAppointmentInput(
  input: SaveRegistrationSharedAppointmentInput,
): SaveRegistrationSharedAppointmentInput {
  if (input.kind !== "level_test") return input
  const place = normalizeRegistrationLevelTestPlace(input.place)
  if (!place) throw new Error("registration_level_test_place_invalid")
  if (place === input.place) return input
  return { ...input, place }
}

function requireMessageRequestKey(input: unknown) {
  const requestKey = text(input)
  if (!requestKey) throw new Error("A non-empty message request key is required.")
  return requestKey
}

function requireViewerId(input: unknown) {
  const viewerId = text(input)
  if (!viewerId) throw new Error("A non-empty viewer ID is required.")
  return viewerId
}

export function createRegistrationMutationRequestKey(kind: string, entityId = "") {
  return `${text(kind)}:${text(entityId) || "new"}:${crypto.randomUUID()}`
}

export type RegistrationReadOnlyLevelTest = {
  scheduledAt: string
  completedAt: string
  place: string
  materialLink: string
}

export type RegistrationLevelTestRead = {
  taskId: string
  trackId: string
  subject: RegistrationSubject
  workflowRevision: number
  viewerId: string
  viewerRole: "admin" | "staff"
  onMessageDenied: (facts: RegistrationReadOnlyLevelTest) => void
}

function parsePositiveSafeRevision(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value >= 1 ? value : null
  }
  if (typeof value === "string" && /^[1-9][0-9]{0,15}$/.test(value.trim())) {
    const parsed = Number(value.trim())
    return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : null
  }
  return null
}

// The numbered row identifies the selected revision. Neither parent history nor
// a shared appointment identifies which subject and attempt produced a result.
// The versioned list reads the same revision-bound latest-attempt marker in SQL.
function resolveExplicitLevelTestStage(row: Row): Row {
  const workflowRevision = parsePositiveSafeRevision(row.workflow_revision)
  if (row.workflow_status !== "level_test_requested" || !Array.isArray(row.active_level_tests)
    || !Array.isArray(row.level_test_history) || workflowRevision === null) return row
  const candidates = [...rows(row.active_level_tests), ...rows(row.level_test_history)]
  if (candidates.length !== row.active_level_tests.length + row.level_test_history.length
    || candidates.some((attempt) => attempt.track_id !== row.id
      || !Number.isSafeInteger(attempt.attempt_number) || Number(attempt.attempt_number) < 1)
    || new Set(candidates.map((attempt) => attempt.attempt_number)).size !== candidates.length) return row
  const latest = candidates.sort((a, b) => Number(b.attempt_number) - Number(a.attempt_number))[0]
  if (!latest || latest.status !== "completed" || !text(latest.completed_at)
    || !getRegistrationResultLinkHref(text(latest.material_link))
    || parsePositiveSafeRevision(latest.level_stage_v2_revision) !== workflowRevision) return row
  return { ...row, workflow_status: "level_test_completed" }
}

function readCompletedLevelTest(
  target: RegistrationLevelTestRead,
  parent: Row,
  tracks: Row[],
  appointments: Row[],
): RegistrationReadOnlyLevelTest | null {
  if (parent.type !== "registration" || parent.id !== target.taskId
    || (Array.isArray(parent.ops_registration_details) && parent.ops_registration_details.length !== 1)
    || firstRow(parent.ops_registration_details)?.task_id !== target.taskId) return null
  const matches = tracks.filter(row => row.id === target.trackId)
  const track = matches[0]
  if (matches.length !== 1 || track.task_id !== target.taskId || track.subject !== target.subject
    || !parseAcademicSubject(track.subject) || track.workflow_status !== "level_test_completed"
    || !Number.isSafeInteger(target.workflowRevision) || target.workflowRevision < 1
    || track.workflow_revision !== target.workflowRevision
    || !Array.isArray(track.active_level_tests) || track.active_level_tests.length !== 0
    || !Array.isArray(track.level_test_history)) return null
  // The detail query orders history by descending attempt number. A newer
  // cancellation, active attempt or ambiguous maximum must hide older links.
  const history = rows(track.level_test_history)
  const latest = history[0]
  if (!latest || history.length !== track.level_test_history.length || latest.status !== "completed"
    || typeof latest.id !== "string" || !UUID_PATTERN.test(latest.id)
    || typeof latest.appointment_id !== "string" || !UUID_PATTERN.test(latest.appointment_id)
    || history.some((row, index) => row.track_id !== target.trackId
      || !Number.isSafeInteger(row.attempt_number) || Number(row.attempt_number) < 1
      || (index > 0 && (row.id === latest.id || Number(row.attempt_number) >= Number(latest.attempt_number))))) return null
  const bookings = appointments.filter(row => row.id === latest.appointment_id)
  const booking = bookings[0]
  if (bookings.length !== 1 || booking.task_id !== target.taskId || booking.kind !== "level_test"
    || (booking.status !== "scheduled" && booking.status !== "completed")) return null
  const place = typeof booking.place === "string" && normalizeRegistrationLevelTestPlace(booking.place)
  const scheduledAt = booking.scheduled_at
  const completedAt = latest.completed_at
  const materialLink = latest.material_link
  if (!place || !isExactOffsetTimestamp(scheduledAt) || !isExactOffsetTimestamp(completedAt)
    || typeof materialLink !== "string" || !getRegistrationResultLinkHref(materialLink)) return null
  return { scheduledAt, completedAt, place, materialLink }
}

function missingSchemaError(error: unknown) {
  if (!error || typeof error !== "object") return false
  const code = "code" in error ? text(error.code).toUpperCase() : ""
  if (["PGRST202", "PGRST205", "42P01", "42883"].includes(code)) return true
  const message = "message" in error ? text(error.message).toLowerCase() : ""
  return (
    (message.includes("ops_registration_") || message.includes("registration_subject_tracks_runtime_version"))
    && (message.includes("does not exist") || message.includes("schema cache") || message.includes("could not find"))
  )
}

function missingColumnError(error: unknown) {
  if (!error || typeof error !== "object") return false
  const code = "code" in error ? text(error.code).toUpperCase() : ""
  if (["42501", "PGRST300", "PGRST301", "PGRST302", "PGRST303"].includes(code)) return false
  if (code === "42703" || code === "PGRST204") return true
  const message = "message" in error ? text(error.message).toLowerCase() : ""
  return message.includes("column") && (message.includes("does not exist") || message.includes("schema cache"))
}

function missingTrackSummaryOptionalColumnError(error: unknown) {
  if (!missingColumnError(error)) return false
  const message = error && typeof error === "object" && "message" in error
    ? text(error.message).toLowerCase()
    : ""
  return [
    "phone_ready_at",
    "phone_ready_source",
    "waiting_detail_kind",
    "waiting_detail_class_id",
    "waiting_detail_retake_decision",
    "level_test_scheduled_at",
    "level_test_place",
  ].some((column) => message.includes(column))
}

function errorText(error: unknown) {
  if (error instanceof Error) return error.message
  if (error && typeof error === "object" && "message" in error) return text(error.message)
  return text(error) || "선택 정보를 불러오지 못했습니다."
}

function isClearlyInactiveStatus(input: unknown) {
  const normalized = text(input).toLowerCase()
  return ["inactive", "archived", "disabled", "미사용", "비활성", "폐강", "종료", "종강"].includes(normalized)
}

function mapRegistrationClassOptions(classRows: Row[]): OpsClassOption[] {
  return classRows
    .filter((row) => !isClearlyInactiveStatus(value(row, "status")))
    .map((row) => ({
      id: text(value(row, "id")),
      label: text(value(row, "name")) || text(value(row, "id")),
      meta: [text(value(row, "grade")), text(value(row, "teacher"))].filter(Boolean).join(" · "),
      subject: text(value(row, "subject")),
      grade: text(value(row, "grade")),
      status: text(value(row, "status")),
      teacher: text(value(row, "teacher")),
      room: text(value(row, "room")),
      schedule: "",
      studentIds: [],
      waitlistIds: [],
      textbookIds: stringList(value(row, "textbook_ids", "textbookIds")),
    } satisfies OpsClassOption))
}

function mapRegistrationTextbookOptions(catalog: Row[]): OpsTextbookOption[] {
  return catalog
    .filter((row) => !isClearlyInactiveStatus(value(row, "status")))
    .map((row) => ({
      id: text(value(row, "id")),
      label: text(value(row, "title")) || text(value(row, "name")) || text(value(row, "id")),
      meta: [text(value(row, "publisher")), text(value(row, "subject"))].filter(Boolean).join(" · "),
      publisher: text(value(row, "publisher")),
      subject: text(value(row, "subject")),
    } satisfies OpsTextbookOption))
}

// All five catalogs use UUID primary keys. The first page includes the nil
// UUID, while continuation uses a strict greater-than bound.
const REGISTRATION_FIRST_ID = "00000000-0000-0000-0000-000000000000"
const REGISTRATION_OPTION_PAGE_SIZE = 30
const REGISTRATION_OPTION_MAX_ROWS = 10_000
const REGISTRATION_OPTION_TOTAL_TIMEOUT_MS = 30_000
const REGISTRATION_OPTION_CACHE_TTL_MS = 5 * 60_000
const SCIENCE_CONSULTATION_CLASS_OPTION_CACHE_TTL_MS = 60_000
const REGISTRATION_CASE_DETAIL_REQUEST_TIMEOUT_MS = 15_000

function registrationRequestTimeout(message: string) {
  const error = new Error(message) as Error & { code?: string }
  error.name = "RegistrationRequestTimeoutError"
  error.code = "REGISTRATION_REQUEST_TIMEOUT"
  return error
}

function withRegistrationRequestTimeout<T>(
  request: PromiseLike<T>,
  timeoutMs: number,
  message: string,
  onTimeout?: () => void,
): Promise<T> {
  let timeoutHandle: ReturnType<typeof setTimeout> | null = null
  const timeout = new Promise<never>((_, reject) => {
    timeoutHandle = setTimeout(() => {
      onTimeout?.()
      reject(registrationRequestTimeout(message))
    }, timeoutMs)
  })

  return Promise.race([Promise.resolve(request), timeout]).finally(() => {
    if (timeoutHandle !== null) clearTimeout(timeoutHandle)
  })
}

export function createRegistrationTrackService(
  client: RegistrationTrackClient,
  options: RegistrationTrackServiceOptions,
) {
  if (!options || typeof options.probeRuntime !== "function") {
    throw new Error("probeRuntime is required.")
  }
  if (typeof options.probeIntakeRuntime !== "function") {
    throw new Error("probeIntakeRuntime is required.")
  }
  const invalidatePublicClassesAfterMutation = options.invalidatePublicClassesCacheAfterMutation
    || invalidatePublicClassesCacheAfterMutation
  type TrackSummaryMode = "generic" | "observation"
  type TrackSummarySelectionResult =
    | RegistrationTrackSummaryLoadResult
    | RegistrationObservationTrackSummaryLoadResult
  const summaryCache = new Map<string, TrackSummarySelectionResult>()
  const summaryInFlight = new Map<string, Promise<TrackSummarySelectionResult>>()
  const summaryEpochs = new Map<string, number>()
  const detailCache = new Map<
    string,
    OpsRegistrationCaseDetail | OpsRegistrationObservationCaseDetail
  >()
  const detailInFlight = new Map<string, {
    request: Promise<OpsRegistrationCaseDetail | OpsRegistrationObservationCaseDetail>
    readers: RegistrationLevelTestRead[]
  }>()
  const detailEpochs = new Map<string, number>()
  const optionCache = new Map<string, { data: OpsRegistrationWorkspaceOptionData; expiresAt: number }>()
  const optionInFlight = new Map<string, Promise<OpsRegistrationWorkspaceOptionData>>()
  const optionEpochs = new Map<string, number>()
  // A single accepted page per viewer bounds the cache across arbitrary histories.
  const completedClassCache = new Map<string, { selection: string; classes: OpsClassOption[] }>()
  const completedClassInFlight = new Map<string, {
    selection: string
    signal?: AbortSignal
    request: Promise<OpsClassOption[]>
  }>()
  const scienceConsultationClassOptionCache = new Map<string, {
    data: OpsClassOption[]
    expiresAt: number
  }>()
  const scienceConsultationClassOptionInFlight = new Map<string, Promise<OpsClassOption[]>>()
  const scienceConsultationClassOptionEpochs = new Map<string, number>()
  let cacheGeneration = 0
  let measureSequence = 0
  const requestTimeoutMs = Number.isFinite(options.requestTimeoutMs) && Number(options.requestTimeoutMs) > 0
    ? Number(options.requestTimeoutMs)
    : REGISTRATION_CASE_DETAIL_REQUEST_TIMEOUT_MS

  function clearCaches() {
    cacheGeneration += 1
    summaryCache.clear()
    summaryInFlight.clear()
    summaryEpochs.clear()
    detailCache.clear()
    detailInFlight.clear()
    detailEpochs.clear()
    optionCache.clear()
    optionInFlight.clear()
    optionEpochs.clear()
    completedClassCache.clear()
    completedClassInFlight.clear()
    scienceConsultationClassOptionCache.clear()
    scienceConsultationClassOptionInFlight.clear()
    scienceConsultationClassOptionEpochs.clear()
  }

  function advanceEpoch(epochs: Map<string, number>, cacheKey: string) {
    const nextEpoch = (epochs.get(cacheKey) || 0) + 1
    epochs.set(cacheKey, nextEpoch)
    return nextEpoch
  }

  function measure<T>(
    name: string,
    cacheHit: boolean,
    work: (metrics: QueryMetrics) => Promise<T>,
  ): Promise<T> {
    const metrics: QueryMetrics = { queryCount: 0 }
    measureSequence += 1
    const startMark = `${name}:start:${measureSequence}`
    const endMark = `${name}:end:${measureSequence}`
    options.performance?.mark(startMark)
    let ok = false
    return work(metrics)
      .then((result) => {
        ok = true
        return result
      })
      .finally(() => {
        options.performance?.mark(endMark)
        options.performance?.measure(name, startMark, endMark)
        options.recordMeasure?.({ name, cacheHit, queryCount: metrics.queryCount, ok })
        metrics.detailObservation?.finish(ok)
      })
  }

  async function queryRows(
    builder: QueryBuilder,
    metrics: QueryMetrics,
    signal?: AbortSignal,
    kind?: RegistrationDetailKind,
  ) {
    metrics.queryCount += 1
    if (kind) metrics.detailObservation?.begin(kind, metrics.detailSignal)
    let ok = false
    try {
      const request = signal && typeof builder.abortSignal === "function"
        ? builder.abortSignal(signal)
        : builder
      const { data, error, status } = await request
      if (error) {
        if (kind === "admission_message" && status === 403 && typeof error === "object"
          && "code" in error && error.code === "42501"
          && "message" in error && error.message === "permission denied for table ops_registration_messages") {
          metrics.deniedAdmissionRead = error
        }
        throw error
      }
      const result = rows(data)
      if (!Array.isArray(data) || data.length !== result.length) {
        if (kind === "events") throw new Error("registration_history_invalid")
        if (kind === "batches_current" || kind === "batches_history") throw new Error("registration_admission_batches_invalid")
      }
      ok = true
      return result
    } finally {
      if (kind) metrics.detailObservation?.end(kind, ok)
    }
  }

  async function queryCountedRows(
    builder: QueryBuilder,
    metrics: QueryMetrics,
    kind?: RegistrationDetailKind,
  ) {
    metrics.queryCount += 1
    if (kind) metrics.detailObservation?.begin(kind, metrics.detailSignal)
    let ok = false
    try {
      const { data, error, count } = await builder
      if (error) throw error
      const resultRows = rows(data)
      const normalizedCount = Number.isInteger(count) && Number(count) >= resultRows.length
        ? Number(count)
        : null
      ok = true
      return { rows: resultRows, count: normalizedCount }
    } finally {
      if (kind) metrics.detailObservation?.end(kind, ok)
    }
  }

  async function queryOne(
    builder: QueryBuilder,
    metrics: QueryMetrics,
    signal?: AbortSignal,
    kind?: RegistrationDetailKind,
  ) {
    metrics.queryCount += 1
    if (kind) metrics.detailObservation?.begin(kind, metrics.detailSignal)
    let ok = false
    try {
      const request = signal && typeof builder.abortSignal === "function"
        ? builder.abortSignal(signal)
        : builder
      // A failed parent invalidates the entire detail. Let the user retry
      // after recovery instead of multiplying requests during an outage.
      const { data, error } = await request.retry(false)
      if (error) throw error
      const row = firstRow(data)
      if (!row) throw new Error("등록 업무를 찾을 수 없습니다.")
      ok = true
      return row
    } finally {
      if (kind) metrics.detailObservation?.end(kind, ok)
    }
  }

  async function queryAdmissionBatches(taskId: string, metrics: QueryMetrics, signal?: AbortSignal) {
    const deadline = AbortSignal.timeout(8_000)
    const active = ["draft", "invoiced", "paid"]
    const terminal = ["completed", "canceled"]
    const statuses = [...active, ...terminal]
    const fail = () => new Error("registration_admission_batches_invalid")
    const seen = new Set<string>()
    function check(row: Row, allowed: string[], before = Infinity) {
      const id = text(row.id)
      if (!id || seen.has(id) || row.task_id !== taskId || !allowed.includes(text(row.status))
        || typeof row.revision_number !== "number" || !Number.isSafeInteger(row.revision_number)
        || row.revision_number < 1 || row.revision_number >= before) throw fail()
      seen.add(id)
      return row.revision_number
    }

    // Revisions are unique per task and at most one batch may still be open.
    // A short page therefore includes the entire current and historical set.
    metrics.detailObservation?.watchDeadline("batches_current", deadline)
    const recent = await queryRows(
      client.from("ops_registration_admission_batches")
        .select("id,task_id,revision_number,status,invoice_sent_at,payment_confirmed_at,created_at,updated_at")
        .eq("task_id", taskId)
        .in("status", statuses)
        .order("revision_number", { ascending: false })
        .order("id", { ascending: false })
        .limit(30)
        .abortSignal(signal ? AbortSignal.any([signal, deadline]) : deadline)
        .retry(false),
      metrics, undefined, "batches_current",
    )
    if (recent.length > 30) throw fail()
    const current: Row[] = []
    const history: Row[] = []
    let before = Infinity
    for (const row of recent) {
      before = check(row, statuses, before)
      if (active.includes(text(row.status))) current.push(row)
      else history.push(row)
    }
    if (current.length > 1) throw fail()
    if (recent.length === 30) {
      // Fill only the missing slot. An old open invoice must never be hidden
      // by 30 newer terminal revisions, or displace the 30th historical row.
      signal?.throwIfAborted()
      deadline.throwIfAborted()
      const hasCurrent = current.length > 0
      const missing = hasCurrent ? terminal : active
      metrics.detailObservation?.watchDeadline("batches_history", deadline)
      const tail = await queryRows(
        client.from("ops_registration_admission_batches")
          .select("id,task_id,revision_number,status,invoice_sent_at,payment_confirmed_at,created_at,updated_at")
          .eq("task_id", taskId)
          .in("status", missing)
          .lt("revision_number", before)
          .order("revision_number", { ascending: false })
          .order("id", { ascending: false })
          .limit(1)
          .abortSignal(signal ? AbortSignal.any([signal, deadline]) : deadline)
          .retry(false),
        metrics, undefined, "batches_history",
      )
      if (tail.length > 1) throw fail()
      if (tail.length) {
        check(tail[0], missing, before)
        if (hasCurrent) history.push(tail[0])
        else current.push(tail[0])
      }
    }
    return [...current, ...history]
  }

  async function queryCustomerReminderSummaries(
    taskId: string,
    metrics: { queryCount: number },
  ) {
    metrics.queryCount += 1
    const { data, error } = await client.rpc(
      "get_registration_customer_reminder_summaries_v1",
      { p_task_id: taskId },
    )
    if (error) throw error
    const byAppointmentId = new Map<string, RegistrationCustomerReminderSummary>()
    for (const row of rows(data)) {
      const { appointmentId, summary } = mapRegistrationCustomerReminderSummary(row)
      if (byAppointmentId.has(appointmentId)) {
        throw new Error("registration_customer_reminder_summary_duplicate")
      }
      byAppointmentId.set(appointmentId, summary)
    }
    return byAppointmentId
  }

  function invalidateReadyRuntime(error: unknown): never {
    clearCaches()
    if (options.invalidateRuntimeAfterReadyFailure) {
      return options.invalidateRuntimeAfterReadyFailure(error)
    }
    const integrity = new Error("Registration runtime readiness does not match the deployed schema.") as Error & { code?: string; cause?: unknown }
    integrity.name = "RegistrationRuntimeIntegrityError"
    integrity.code = "REGISTRATION_RUNTIME_INTEGRITY_ERROR"
    integrity.cause = error
    throw integrity
  }

  async function probeRuntime() {
    return options.probeRuntime()
  }

  async function requireReadyRuntime() {
    const runtime = await probeRuntime()
    if (runtime.mode === "maintenance") throw new Error("데이터 전환 중")
    if (runtime.mode !== "ready" || runtime.version !== 1) {
      throw new Error("레거시 등록 흐름에서는 새 등록 작업을 실행할 수 없습니다.")
    }
    return runtime
  }

  function loadRegistrationAppointmentCalendarRows(
    input: RegistrationAppointmentCalendarLoadInput,
  ): Promise<RegistrationAppointmentCalendarRow[]> {
    const {
      rangeStart,
      rangeEnd,
      statuses,
      observationRuntimeVersion,
    } = normalizeRegistrationAppointmentCalendarInput(input)
    if (statuses.length === 0) return Promise.resolve([])

    return measure("registration:appointment-calendar", false, async (metrics) => {
      await requireReadyRuntime()
      try {
        let query = client.from("ops_registration_appointment_calendar")
          .select(REGISTRATION_APPOINTMENT_CALENDAR_COLUMNS)
        if (observationRuntimeVersion === 0) {
          query = query.neq("kind", "observation_class")
        }
        const calendarRows = await queryRows(
          query
            .gte("scheduled_at", rangeStart)
            .lt("scheduled_at", rangeEnd)
            .in("status", statuses)
            .order("scheduled_at", { ascending: true })
            .order("appointment_id", { ascending: true }),
          metrics,
        )
        return calendarRows as RegistrationAppointmentCalendarRow[]
      } catch (error) {
        if (missingSchemaError(error)) return invalidateReadyRuntime(error)
        throw error
      }
    })
  }

  function createLegacyTrackSummaries(inputs: Array<{
    taskId: string
    subjects: RegistrationSubject[]
    status: OpsRegistrationTrackStatus
    directorName?: string
    stageEnteredAt?: string
  }>) {
    return inputs.flatMap((input) => input.subjects.map((entry) => ({
      id: `legacy:${input.taskId}:${entry}`,
      taskId: input.taskId,
      subject: entry,
      status: input.status,
      workflowStatus: opsRegistrationWorkflowStatusFromLegacy({ status: input.status }),
      workflowRevision: 1,
      workflowStatusEnteredAt: input.stageEnteredAt || "",
      legacy: true,
      directorProfileId: null,
      directorName: input.directorName || "",
      directorAssignmentSource: "" as const,
      directorAssignmentRuleKey: "",
      waitingKind: "" as const,
      waitingDetailKind: "" as const,
      waitingDetailClassId: null,
      waitingDetailRetakeDecision: "" as const,
      levelTestRetakeDecision: "" as const,
      migrationReviewRequired: false,
      stageEnteredAt: input.stageEnteredAt || "",
      phoneReadyAt: null,
      phoneReadySource: null,
      ...EMPTY_REGISTRATION_OBSERVATION_SUMMARY,
    } satisfies OpsRegistrationTrackSummary)))
  }

  function loadTrackSummarySelection(
    taskIds: string[] | null,
    viewerId: string,
    mode: "generic",
    loadOptions?: { force?: boolean },
  ): Promise<RegistrationTrackSummaryLoadResult>
  function loadTrackSummarySelection(
    taskIds: string[] | null,
    viewerId: string,
    mode: "observation",
    loadOptions?: { force?: boolean },
  ): Promise<RegistrationObservationTrackSummaryLoadResult>
  function loadTrackSummarySelection(
    taskIds: string[] | null,
    viewerId: string,
    mode: TrackSummaryMode,
    loadOptions: { force?: boolean } = {},
  ): Promise<TrackSummarySelectionResult> {
    const normalizedTaskIds = taskIds === null
      ? null
      : [...new Set(taskIds.map(text).filter(Boolean))].sort()
    return loadTrackSummarySelectionResolved(
      normalizedTaskIds,
      requireViewerId(viewerId),
      mode,
      loadOptions,
    )
  }

  async function loadTrackSummarySelectionResolved(
    normalizedTaskIds: string[] | null,
    viewerId: string,
    mode: TrackSummaryMode,
    loadOptions: { force?: boolean },
  ): Promise<TrackSummarySelectionResult> {
    const observationRuntime = mode === "observation"
      ? await (
          options.probeObservationRuntime
            ? options.probeObservationRuntime()
            : Promise.resolve<RegistrationObservationRuntimeState>({
                available: false,
                runtimeVersion: 0,
              })
        )
      : null
    const observationAvailable = observationRuntime !== null
      && observationRuntime.available
      && observationRuntime.runtimeVersion === 1
    const runtimeIdentity = observationRuntime === null
      ? "generic"
      : `runtime-${observationRuntime.runtimeVersion}:available-${observationRuntime.available ? 1 : 0}`
    const cacheKey = `${mode}:${runtimeIdentity}:${viewerId}:${normalizedTaskIds === null ? "workspace" : normalizedTaskIds.join(",")}`
    if (loadOptions.force) {
      advanceEpoch(summaryEpochs, cacheKey)
      summaryCache.delete(cacheKey)
      summaryInFlight.delete(cacheKey)
    }
    const cached = summaryCache.get(cacheKey)
    const measureName = normalizedTaskIds === null
      ? `registration:track-summary:workspace:${mode}`
      : `registration:track-summary:${mode}`
    if (cached) return measure(measureName, true, async () => cached)
    const pending = summaryInFlight.get(cacheKey)
    if (pending) return pending
    const generation = cacheGeneration
    const requestEpoch = summaryEpochs.get(cacheKey) || 0

    const request = measure<TrackSummarySelectionResult>(measureName, false, async (metrics) => {
      const registrationRuntimeRequest = probeRuntime()
      const loadTrackRows = async () => {
        try {
          const summaryQuery = client.from("ops_registration_subject_track_summaries")
            .select(observationAvailable
              ? TRACK_SUMMARY_COLUMNS
              : PRE_OBSERVATION_TRACK_SUMMARY_COLUMNS)
          return await queryRows(
            normalizedTaskIds === null
              ? summaryQuery
              : summaryQuery.in("task_id", normalizedTaskIds),
            metrics,
          )
        } catch (error) {
          if (observationAvailable || !missingTrackSummaryOptionalColumnError(error)) throw error
          const fallbackQuery = client.from("ops_registration_subject_track_summaries")
            .select(PRE_INTAKE_TRACK_SUMMARY_COLUMNS)
          return queryRows(
            normalizedTaskIds === null
              ? fallbackQuery
              : fallbackQuery.in("task_id", normalizedTaskIds),
            metrics,
          )
        }
      }
      const eagerWorkspaceRows = normalizedTaskIds === null
        ? loadTrackRows().then(
            (trackRows) => ({ ok: true as const, trackRows }),
            (error) => ({ ok: false as const, error }),
          )
        : null
      const runtime = await registrationRuntimeRequest
      if (runtime.mode !== "ready" || runtime.version !== 1) {
        return { mode: runtime.mode, tracks: [] }
      }
      if (normalizedTaskIds?.length === 0) return { mode: "ready", tracks: [] }

      try {
        let trackRows: Row[]
        if (eagerWorkspaceRows) {
          const result = await eagerWorkspaceRows
          if (!result.ok) throw result.error
          trackRows = result.trackRows
        } else {
          trackRows = await loadTrackRows()
        }
        if (mode === "observation") {
          return {
            mode: "ready",
            tracks: trackRows.map((row) => mapRegistrationObservationTrackSummary(
              row,
              observationAvailable,
            )),
          }
        }
        return {
          mode: "ready",
          tracks: trackRows.map(mapGenericTrackSummary),
        }
      } catch (error) {
        if (missingSchemaError(error)) return invalidateReadyRuntime(error)
        throw error
      }
      })
      .then((result) => {
        if (
          generation === cacheGeneration
          && requestEpoch === (summaryEpochs.get(cacheKey) || 0)
        ) summaryCache.set(cacheKey, result)
        return result
      })
      .finally(() => {
        if (summaryInFlight.get(cacheKey) === request) summaryInFlight.delete(cacheKey)
      })
    summaryInFlight.set(cacheKey, request)
    return request
  }

  function loadTrackSummaries(
    taskIds: string[],
    viewerId: string,
    loadOptions: { force?: boolean } = {},
  ) {
    return loadTrackSummarySelection(taskIds, viewerId, "observation", loadOptions)
  }

  function loadLegacyCompatibleTrackSummaries(
    taskIds: string[],
    viewerId: string,
    loadOptions: { force?: boolean } = {},
  ): Promise<RegistrationTrackSummaryLoadResult> {
    return loadTrackSummarySelection(taskIds, viewerId, "generic", loadOptions)
  }

  function loadWorkspaceTrackSummaries(
    viewerId: string,
    loadOptions: { force?: boolean } = {},
  ) {
    return loadTrackSummarySelection(null, viewerId, "observation", loadOptions)
  }

  function loadLegacyCompatibleWorkspaceTrackSummaries(
    viewerId: string,
    loadOptions: { force?: boolean } = {},
  ): Promise<RegistrationTrackSummaryLoadResult> {
    return loadTrackSummarySelection(null, viewerId, "generic", loadOptions)
  }

  async function readCaseEventRows(taskId: string, metrics: QueryMetrics, signal?: AbortSignal) {
    const timeout = AbortSignal.timeout(requestTimeoutMs)
    const deadline = signal ? AbortSignal.any([signal, timeout]) : timeout
    const events: Row[] = []
    const seen = new Set<string>()
    let cursor = ""
    for (;;) {
      deadline.throwIfAborted()
      const pageTimeout = AbortSignal.timeout(8_000)
      metrics.detailObservation?.watchDeadline("events", pageTimeout)
      const pageSignal = AbortSignal.any([deadline, pageTimeout])
      const page = await queryRows(
        client.from("ops_task_events")
          .select("id,task_id,actor_id,event_type,field_name,before_value,after_value,created_at")
          .eq("task_id", taskId)
          .eq("registration_task_event_shared_visible", true)
          .filter("id", cursor ? "gt" : "gte", cursor || REGISTRATION_FIRST_ID)
          .order("id", { ascending: true })
          .limit(30)
          .abortSignal(pageSignal)
          .retry(false),
        metrics,
        undefined,
        "events",
      )
      pageSignal.throwIfAborted()
      if (page.length > 30 || events.length + page.length > 10_000) throw new Error("registration_history_invalid")
      for (const row of page) {
        const id = text(row.id)
        if (row.task_id !== taskId || !id || !text(row.event_type) || id <= cursor || seen.has(id)) {
          throw new Error("registration_history_invalid")
        }
        seen.add(id)
        events.push(row)
      }
      if (page.length < 30) return events
      cursor = text(page[page.length - 1].id)
      if (!UUID_PATTERN.test(cursor) || page.some((row, index) => index > 0 && text(row.id) <= text(page[index - 1].id))) {
        throw new Error("registration_history_invalid")
      }
    }
  }

  async function loadCaseHistory({ taskId, viewerId, signal }: {
    taskId: string
    viewerId: string
    signal: AbortSignal
  }): Promise<OpsRegistrationTrackEvent[]> {
    const safeTaskId = text(taskId)
    if (!safeTaskId) throw new Error("registration_task_id_invalid")
    requireViewerId(viewerId)
    signal.throwIfAborted()
    return measure("registration:case-history", false, async (metrics) => {
      const events = await readCaseEventRows(safeTaskId, metrics, signal)
      return events.filter((row) => !isBookingOnlyRegistrationEventRow(row)).map(mapTrackEvent)
    })
  }

  function loadCaseDetail(
    taskId: string,
    viewerId: string,
    loadOptions: { force?: boolean; observationAware: true; levelTestRead?: RegistrationLevelTestRead; deferHistory?: boolean },
  ): Promise<OpsRegistrationObservationCaseDetail>
  function loadCaseDetail(
    taskId: string,
    viewerId: string,
    loadOptions?: { force?: boolean; observationAware?: false },
  ): Promise<OpsRegistrationCaseDetail>
  function loadCaseDetail(
    taskId: string,
    viewerId: string,
    loadOptions: { force?: boolean; observationAware?: boolean; levelTestRead?: RegistrationLevelTestRead; deferHistory?: boolean } = {},
  ): Promise<OpsRegistrationCaseDetail | OpsRegistrationObservationCaseDetail> {
    const safeTaskId = text(taskId)
    const safeViewerId = requireViewerId(viewerId)
    const observationAware = loadOptions.observationAware === true
    // Keep all prerequisite reads on the permission-denied projection path.
    const deferHistory = observationAware && loadOptions.deferHistory === true && !loadOptions.levelTestRead
    const fullKey = `${observationAware ? "observation" : "generic"}:${safeViewerId}:${safeTaskId}`
    const cacheKey = deferHistory ? `clock:${fullKey}` : fullKey
    if (loadOptions.force) {
      for (const key of observationAware ? [fullKey, `clock:${fullKey}`] : [fullKey]) {
        advanceEpoch(detailEpochs, key)
        detailCache.delete(key)
        detailInFlight.delete(key)
      }
    }
    const cached = detailCache.get(cacheKey)
    if (cached) return measure("registration:case-detail", true, async () => cached)
    const pending = detailInFlight.get(cacheKey)
    const readers = pending?.readers ?? []
    const target = loadOptions.levelTestRead
    if (observationAware && target && target.taskId === safeTaskId && target.viewerId === safeViewerId
      && (target.viewerRole === "staff" || target.viewerRole === "admin")
      && (!readers.length || readers[0].viewerRole === target.viewerRole)) {
      readers.push({ ...target })
    }
    if (pending) return pending.request
    // A task may have several openers, each with its own subject and revision.
    // Share the request, but never reuse one opener's projection for another.
    let readDeniedFacts: ((reader: RegistrationLevelTestRead) => RegistrationReadOnlyLevelTest | null) | undefined
    const generation = cacheGeneration
    const requestEpoch = detailEpochs.get(cacheKey) || 0

    const request = measure("registration:case-detail", false, (metrics) => {
      const controller = typeof AbortController === "function" ? new AbortController() : null
      const signal = controller?.signal
      const observation = options.detailObservation
        ? createRegistrationDetailObservation(options.detailObservation)
        : undefined
      metrics.detailObservation = observation
      metrics.detailSignal = signal
      observation?.begin("detail")
      const detailRequest = (async () => {
      const loadScheduledAppointmentPage = async () => {
        const deadline = AbortSignal.timeout(8_000)
        observation?.watchDeadline("appointments_current", deadline)
        return queryCountedRows(
          client.from("ops_registration_appointments")
            .select("id,task_id,kind,scheduled_at,place,status,notification_revision,created_at,updated_at", { count: "exact" })
            .eq("task_id", safeTaskId)
            .neq("kind", "observation_class")
            .in("status", ["scheduled"])
            .order("scheduled_at", { ascending: true })
            .order("id", { ascending: true })
            .limit(30)
            .abortSignal(signal ? AbortSignal.any([signal, deadline]) : deadline)
            .retry(false),
          metrics,
          "appointments_current",
        )
      }
      const loadAppointmentHistoryRows = async () => {
        const deadline = AbortSignal.timeout(8_000)
        observation?.watchDeadline("appointments_history", deadline)
        return queryRows(
          client.from("ops_registration_appointments")
            .select("id,task_id,kind,scheduled_at,place,status,notification_revision,created_at,updated_at")
            .eq("task_id", safeTaskId)
            .neq("kind", "observation_class")
            .in("status", ["completed", "canceled"])
            .order("updated_at", { ascending: false })
            .order("id", { ascending: false })
            .limit(30)
            .abortSignal(signal ? AbortSignal.any([signal, deadline]) : deadline)
            .retry(false),
          metrics,
          undefined,
          "appointments_history",
        )
      }
      const loadActiveTrackRows = async () => {
        const deadline = AbortSignal.timeout(8_000)
        observation?.watchDeadline("tracks", deadline)
        return queryRows(
          client.from("ops_registration_subject_tracks")
            .select("id,task_id,subject,pipeline_status,director_profile_id,director_assignment_source,director_assignment_rule_key,waiting_kind,level_test_retake_decision,migration_review_required,stage_entered_at,updated_at,workflow_status,workflow_revision,workflow_status_entered_at,waiting_detail_kind,waiting_detail_class_id,waiting_detail_retake_decision,enrollment_detail_rows,observation_return_workflow_status,observation_attempt_count,director:profiles!ops_registration_subject_tracks_director_profile_id_fkey(id,name),active_level_tests:ops_registration_level_tests(id,track_id,appointment_id,attempt_number,status,started_at,completed_at,material_link,result_write_revision:result_write_revision::text,level_stage_v2_revision),level_test_history:ops_registration_level_tests(id,track_id,appointment_id,attempt_number,status,started_at,completed_at,material_link,result_write_revision:result_write_revision::text,level_stage_v2_revision),active_consultations:ops_registration_consultations(id,track_id,appointment_id,mode,status,director_profile_id,ready_at,ready_source,completed_at,outcome,note,created_at,updated_at),consultation_history:ops_registration_consultations(id,track_id,appointment_id,mode,status,director_profile_id,ready_at,ready_source,completed_at,outcome,note,created_at,updated_at)")
            .eq("task_id", safeTaskId)
            .is("archived_at", null)
            .in("active_level_tests.status", ["scheduled", "in_progress"])
            .in("level_test_history.status", ["completed", "absent", "canceled"])
            .in("active_consultations.status", ["waiting", "scheduled"])
            .in("consultation_history.status", ["completed", "canceled"])
            .order("attempt_number", { ascending: false, referencedTable: "active_level_tests" })
            .order("id", { ascending: false, referencedTable: "active_level_tests" })
            .limit(1, { referencedTable: "active_level_tests" })
            .order("attempt_number", { ascending: false, referencedTable: "level_test_history" })
            .order("id", { ascending: false, referencedTable: "level_test_history" })
            .limit(30, { referencedTable: "level_test_history" })
            .order("created_at", { ascending: false, referencedTable: "active_consultations" })
            .order("id", { ascending: false, referencedTable: "active_consultations" })
            .limit(1, { referencedTable: "active_consultations" })
            .order("updated_at", { ascending: false, referencedTable: "consultation_history" })
            .order("id", { ascending: false, referencedTable: "consultation_history" })
            .limit(30, { referencedTable: "consultation_history" })
            .order("subject", { ascending: true })
            .order("id", { ascending: true })
            .limit(30)
            .abortSignal(signal ? AbortSignal.any([signal, deadline]) : deadline)
            .retry(false),
          metrics,
          undefined,
          "tracks",
        )
      }
      const loadCurrentEnrollmentPage = (trackIds: string[]) => {
        const deadline = AbortSignal.timeout(8_000)
        observation?.watchDeadline("enrollments_current", deadline)
        return queryCountedRows(
          client.from("ops_registration_enrollments")
            .select("id,track_id,student_id,admission_batch_id,class_id,textbook_id,textbook_ids,class_start_date,class_start_session_key,class_start_lesson_session_id,class_start_session,class_start_source_observation_id,status,makeedu_registered,roster_active,roster_released_at,roster_release_reason,roster_release_source_task_id,roster_release_kind,sort_order,created_at,updated_at", { count: "exact" })
            .in("track_id", trackIds)
            .or("status.in.(planned,waitlisted),and(status.eq.enrolled,roster_active.eq.true)")
            .order("created_at", { ascending: false })
            .order("id", { ascending: false })
            .limit(30)
            .abortSignal(signal ? AbortSignal.any([signal, deadline]) : deadline)
            .retry(false),
          metrics,
          "enrollments_current",
        )
      }
      const loadEnrollmentHistoryRows = (trackIds: string[]) => {
        const deadline = AbortSignal.timeout(8_000)
        observation?.watchDeadline("enrollments_history", deadline)
        return queryRows(
          client.from("ops_registration_enrollments")
            .select("id,track_id,student_id,admission_batch_id,class_id,textbook_id,textbook_ids,class_start_date,class_start_session_key,class_start_lesson_session_id,class_start_session,class_start_source_observation_id,status,makeedu_registered,roster_active,roster_released_at,roster_release_reason,roster_release_source_task_id,roster_release_kind,sort_order,created_at,updated_at")
            .in("track_id", trackIds)
            .or("status.eq.canceled,and(status.eq.enrolled,roster_active.eq.false)")
            .order("updated_at", { ascending: false })
            .order("id", { ascending: false })
            .limit(30)
            .abortSignal(signal ? AbortSignal.any([signal, deadline]) : deadline)
            .retry(false),
          metrics,
          undefined,
          "enrollments_history",
        )
      }
      observation?.begin("initial_rows")
      const parentRowRequest = queryOne(
        client.from("ops_tasks").select(PARENT_DETAIL_COLUMNS).eq("id", safeTaskId).single(),
        metrics,
        signal,
        "parent",
      )
      const loadAdmissionMessage = async () => {
        const messageDeadline = AbortSignal.timeout(8_000)
        observation?.watchDeadline("admission_message", messageDeadline)
        return queryRows(
          client.from("ops_registration_messages")
            .select("id,status,claim_active,template_key,request_key,updated_at")
            .eq("task_id", safeTaskId)
            .eq("template_key", "admission_application")
            .eq("claim_active", true)
            .order("id", { ascending: true })
            .limit(1)
            .abortSignal(signal ? AbortSignal.any([signal, messageDeadline]) : messageDeadline)
            .retry(false),
          metrics,
          undefined,
          "admission_message",
        )
      }
      const otherRowsRequests = [
        loadScheduledAppointmentPage(),
        loadAppointmentHistoryRows(),
        deferHistory ? Promise.resolve<Row[]>([]) : readCaseEventRows(safeTaskId, metrics, signal),
        loadAdmissionMessage(),
        queryCustomerReminderSummaries(safeTaskId, metrics),
        queryAdmissionBatches(safeTaskId, metrics, signal),
      ] as const
      const trackRowsRequest = loadActiveTrackRows().then((trackRows) => trackRows.map(resolveExplicitLevelTestStage))
      let phaseOneFailure: { error: unknown } | undefined
      const phaseOneRequest = Promise.all([parentRowRequest, ...otherRowsRequests, trackRowsRequest])
        .then(
          (phaseOne) => {
            observation?.end("initial_rows", true)
            return { ok: true as const, phaseOne }
          },
          (error) => {
            observation?.end("initial_rows", false)
            phaseOneFailure = { error }
            return { ok: false as const, error }
          },
        )
      observation?.begin("runtime")
      let runtimeOk = false
      try {
        await requireReadyRuntime()
        runtimeOk = true
      } finally {
        observation?.end("runtime", runtimeOk)
      }
      let decoding: "initial_decode" | "detail_decode" | null = null
      let decodeOk = false
      try {
        // Only parent existence, active tracks and runtime readiness gate these reads.
        // Observe failures immediately, but preserve phase-one error precedence below.
        let dependentRowsStarted = false
        const dependentRowsRequest = Promise.all([parentRowRequest, trackRowsRequest])
          .then(([, trackRows]) => {
            if (phaseOneFailure) throw phaseOneFailure.error
            signal?.throwIfAborted()
            dependentRowsStarted = true
            observation?.begin("dependent_rows")
            return loadTrackDependentRows(trackRows)
          })
          .then(
            (result) => {
              if (dependentRowsStarted) observation?.end("dependent_rows", true)
              return { ok: true as const, result }
            },
            (error) => {
              if (dependentRowsStarted) observation?.end("dependent_rows", false)
              return { ok: false as const, error }
            },
          )
        const phaseOneResult = await phaseOneRequest
        if (!phaseOneResult.ok) {
          if (readers.length && metrics.deniedAdmissionRead && metrics.deniedAdmissionRead === phaseOneResult.error) {
            // Only observe requests already issued for this authenticated detail.
            // Keep the failure, abort/epoch rules and cache separate from the four display fields.
            const [scheduled, history, events, , reminders, batches] = otherRowsRequests
            await Promise.all([
              parentRowRequest, trackRowsRequest, scheduled, history, dependentRowsRequest,
              events, reminders, batches,
            ]).then(([parent, tracks, current, previous, dependent]) => {
              if (signal?.aborted || (dependentRowsStarted && !dependent.ok)) return
              const bookings = [...current.rows, ...previous]
              readDeniedFacts = reader => readCompletedLevelTest(reader, parent, tracks, bookings)
            }, () => undefined)
          }
          throw phaseOneResult.error
        }
        const phaseOne = phaseOneResult.phaseOne
        const [
          parentRow,
          scheduledAppointmentPage,
          appointmentHistoryRows,
          eventRows,
          messageRows,
          reminderSummaries,
          batchRows,
          trackRows,
        ] = phaseOne as [
          Row,
          { rows: Row[]; count: number | null },
          Row[],
          Row[],
          Row[],
          Map<string, RegistrationCustomerReminderSummary>,
          Row[],
          Row[],
        ]
        decoding = "initial_decode"
        observation?.begin(decoding)
        const appointmentRows = mergeRowsById(
          scheduledAppointmentPage.rows,
          appointmentHistoryRows,
        )
        const sharedAppointmentRows = appointmentRows.filter(
          (row) => !isBookingOnlyRegistrationAppointmentRow(row),
        )
        let sharedEventRows = eventRows.filter(
          (row) => !isBookingOnlyRegistrationEventRow(row),
        )
        const splitChildRows = (
          row: Row,
          activeKey: string,
          historyKey: string,
          legacyKey: string,
        ) => value(row, activeKey) !== undefined || value(row, historyKey) !== undefined
          ? mergeRowsById(rows(value(row, activeKey)), rows(value(row, historyKey)))
          : rows(value(row, legacyKey))
        const levelTestRows = mergeRowsById(...trackRows.map((row) => (
          splitChildRows(row, "active_level_tests", "level_test_history", "level_tests")
        )))
        const consultationRows = mergeRowsById(...trackRows.map((row) => (
          splitChildRows(row, "active_consultations", "consultation_history", "consultations")
        )))
        async function loadTrackDependentRows(trackRows: Row[]) {
          const trackIds = trackRows.map((row) => text(value(row, "id"))).filter(Boolean)
          const enrollmentRequest = trackIds.length > 0
            ? Promise.all([
              loadCurrentEnrollmentPage(trackIds),
              loadEnrollmentHistoryRows(trackIds),
            ])
            : Promise.resolve([{ rows: [], count: 0 }, []] as [
              { rows: Row[]; count: number | null },
              Row[],
            ])
          // Both reads depend only on active tracks; neither needs the other's result.
          // Keep the summary conditional so generic and complete-summary rows add no reads.
          const rowsMissingObservationSummary = observationAware
            && trackRows.some(rowNeedsRegistrationObservationSummary)
          return Promise.all([
            enrollmentRequest,
            rowsMissingObservationSummary
              ? loadTrackSummarySelection(
                  [safeTaskId],
                  safeViewerId,
                  "observation",
                  { force: loadOptions.force },
                )
              : Promise.resolve(null),
          ])
        }
        observation?.end(decoding, true)
        decoding = null
        const dependentRowsResult = await dependentRowsRequest
        if (!dependentRowsResult.ok) throw dependentRowsResult.error
        decoding = "detail_decode"
        observation?.begin(decoding)
        const [[currentEnrollmentPage, enrollmentHistoryRows], summaryResult] = dependentRowsResult.result
        const enrollmentRows = mergeRowsById(currentEnrollmentPage.rows, enrollmentHistoryRows)
        const detailRow = firstRow(value(parentRow, "ops_registration_details")) || {}
        const comments = rows(value(parentRow, "ops_task_comments")).map(mapComment)
        const attachments = rows(value(parentRow, "ops_task_attachments")).map(mapAttachment)
        const activeMessage = messageRows[0] || null
        const activeStatus = text(value(activeMessage, "status"))
        const messageStatus = activeStatus === "failed"
          ? "failed_hold"
          : (["pending", "accepted", "unknown"].includes(activeStatus) ? activeStatus : "")

        function buildDetail<
          TTrack extends OpsRegistrationTrackSummary | OpsRegistrationObservationTrackSummary,
        >(tracks: TTrack[]): OpsRegistrationCaseDetailFields<TTrack> {
          return {
            task: mapTask(parentRow, detailRow, comments, attachments),
            commonRevision: numberValue(value(detailRow, "common_revision", "commonRevision")),
            admissionApplicationMessageId: nullableText(value(activeMessage, "id")),
            admissionApplicationMessageStatus: messageStatus as OpsRegistrationCaseDetail["admissionApplicationMessageStatus"],
            admissionApplicationMessageClaimActive: bool(value(activeMessage, "claim_active", "claimActive")),
            admissionApplicationMessageUpdatedAt: nullableText(value(activeMessage, "updated_at", "updatedAt")),
            admissionApplicationAccepted: activeStatus === "accepted",
            admissionChecklist: normalizeRegistrationAdmissionChecklist(
              value(detailRow, "admission_checklist", "admissionChecklist"),
            ),
            comments,
            attachments,
            tracks,
            appointments: sharedAppointmentRows.map((row) => {
              const appointment = mapAppointment(row)
              const customerReminder = reminderSummaries.get(appointment.id)
              if (!customerReminder) {
                throw new Error("registration_customer_reminder_summary_missing")
              }
              return { ...appointment, customerReminder }
            }),
            levelTests: levelTestRows.map(mapLevelTest),
            consultations: consultationRows.map(mapConsultation),
            admissionBatches: batchRows.map(mapBatch),
            enrollments: enrollmentRows.map(mapEnrollment),
            collectionWindows: {
              scheduledAppointments: {
                loadedCount: scheduledAppointmentPage.rows.length,
                totalCount: scheduledAppointmentPage.count,
                overflow: scheduledAppointmentPage.count === null
                  ? null
                  : scheduledAppointmentPage.count > scheduledAppointmentPage.rows.length,
              },
              currentEnrollments: {
                loadedCount: currentEnrollmentPage.rows.length,
                totalCount: currentEnrollmentPage.count,
                overflow: currentEnrollmentPage.count === null
                  ? null
                  : currentEnrollmentPage.count > currentEnrollmentPage.rows.length,
              },
            },
            events: sharedEventRows.map(mapTrackEvent),
            migrationLegacy: tracks.some((track) => track.migrationReviewRequired)
              ? buildRegistrationMigrationLegacySnapshot(parentRow, detailRow, sharedEventRows)
              : null,
          }
        }

        if (!observationAware) {
          const detail = buildDetail(trackRows.map((row) => mapTrack(row)))
          decodeOk = true
          return detail
        }

        const summaryByTrackId = new Map(
          (summaryResult?.tracks || []).map((track) => [track.id, track]),
        )
        const tracks = trackRows.map((row) => {
          const summary = summaryByTrackId.get(text(value(row, "id")))
          if (summary) return {
            ...summary,
            workflowStatus: registrationObservationTrackWorkflowStatus(row),
          }
          if (rowNeedsRegistrationObservationSummary(row)) {
            throw new Error("registration_observation_summary_invalid")
          }
          return mapRegistrationObservationTrackSummary(row, true)
        })
        // The import snapshot is an input to migration review, including
        // when only the authoritative summary reveals the review flag.
        const requiresSnapshot = tracks.some((track) => track.migrationReviewRequired)
        if (deferHistory && requiresSnapshot) {
          signal?.throwIfAborted()
          sharedEventRows = (await readCaseEventRows(safeTaskId, metrics, signal))
            .filter((row) => !isBookingOnlyRegistrationEventRow(row))
        }
        const detail = buildDetail(tracks)
        if (deferHistory && !requiresSnapshot) detail.historyDeferred = true
        decodeOk = true
        return detail
      } catch (error) {
        if (missingSchemaError(error)) return invalidateReadyRuntime(error)
        throw error
      } finally {
        if (decoding) observation?.end(decoding, decodeOk)
      }
      })()
      return withRegistrationRequestTimeout(
        detailRequest,
        requestTimeoutMs,
        "registration_query_timeout",
        () => {
          observation?.record("detail", "detail_deadline_elapsed")
          controller?.abort()
        },
      ).catch((error) => {
        controller?.abort()
        throw error
      })
    })
      .then((result) => {
        if (
          generation === cacheGeneration
          && requestEpoch === (detailEpochs.get(cacheKey) || 0)
        ) detailCache.set(cacheKey, result)
        return result
      })
      .finally(() => {
        if (detailInFlight.get(cacheKey)?.request !== request) return
        detailInFlight.delete(cacheKey)
        if (!readDeniedFacts) return
        for (const reader of readers) {
          if (generation !== cacheGeneration || requestEpoch !== (detailEpochs.get(cacheKey) || 0)) break
          try {
            const facts = readDeniedFacts(reader)
            if (facts) reader.onMessageDenied(facts)
          } catch {
            // A detached reader must not change the original rejection or block other readers.
          }
        }
      })
    detailInFlight.set(cacheKey, { request, readers })
    return request
  }

  async function readWithFallback(
    candidates: ((cursor: string, op: "gt" | "gte", signal: AbortSignal) => QueryBuilder)[],
    metrics: QueryMetrics,
    signal: AbortSignal,
    onFirstPage: () => void,
  ): Promise<{ rows: Row[]; fallback: boolean; error: unknown }> {
    for (let index = 0; index < candidates.length; index += 1) {
      const catalogRows: Row[] = []
      const seenIds = new Set<string>()
      let after = ""
      try {
        while (true) {
          signal.throwIfAborted()
          const page = await queryRows(candidates[index](
            after || REGISTRATION_FIRST_ID, after ? "gt" : "gte", signal,
          ), metrics)
          if (page.length > REGISTRATION_OPTION_PAGE_SIZE || catalogRows.length + page.length > REGISTRATION_OPTION_MAX_ROWS) {
            throw new Error("선택 정보가 조회 한도를 넘었습니다. 관리자에게 문의해 주세요.")
          }
          for (const row of page) {
            const id = text(value(row, "id"))
            if (!id || seenIds.has(id)) throw new Error("선택 정보의 식별자를 확인할 수 없습니다.")
            seenIds.add(id)
            catalogRows.push(row)
          }
          if (!after) onFirstPage()
          if (page.length < REGISTRATION_OPTION_PAGE_SIZE) return { rows: catalogRows, fallback: index > 0, error: null }
          after = text(value(page[page.length - 1], "id"))
        }
      } catch (error) {
        // A missing column is the only authorized fallback. Never return a
        // partial first projection after a later page fails.
        if (!signal.aborted && !catalogRows.length && index < candidates.length - 1 && missingColumnError(error)) continue
        return { rows: [], fallback: index > 0, error }
      }
    }
    return { rows: [], fallback: true, error: new Error("선택 정보를 불러오지 못했습니다.") }
  }

  async function readCompletedClassRows(metrics: QueryMetrics, signal: AbortSignal): Promise<Row[]> {
    let offset = 0
    const loadPages = [
      () => client.from("classes")
        .select("id,name,subject,grade,teacher,room,textbook_ids,status")
        .order("id", { ascending: true }).range(offset, offset + 29).limit(30)
        .abortSignal(AbortSignal.any([signal, AbortSignal.timeout(8_000)])).retry(false),
      () => client.from("classes")
        .select("id,name,subject,grade,teacher,room,textbook_ids")
        .order("id", { ascending: true }).range(offset, offset + 29).limit(30)
        .abortSignal(AbortSignal.any([signal, AbortSignal.timeout(8_000)])).retry(false),
      () => client.from("classes")
        .select("id,name,subject,grade,teacher,room")
        .order("id", { ascending: true }).range(offset, offset + 29).limit(30)
        .abortSignal(AbortSignal.any([signal, AbortSignal.timeout(8_000)])).retry(false),
    ]
    for (let projection = 0; projection < loadPages.length; projection += 1) {
      const classRows: Row[] = []
      offset = 0
      try {
        while (true) {
          signal.throwIfAborted()
          const page = await queryRows(loadPages[projection](), metrics)
          classRows.push(...page)
          if (page.length < 30) return classRows
          offset += 30
        }
      } catch (error) {
        if (!signal.aborted && projection < loadPages.length - 1 && missingColumnError(error)) continue
        throw error
      }
    }
    return []
  }

  // List labels never mark the detail's full option catalog as ready.
  function loadCompletedClassOptions(
    loadOptions: { viewerId: string; force?: boolean; classIds?: readonly string[]; signal?: AbortSignal },
  ): Promise<OpsClassOption[]> {
    const cacheKey = requireViewerId(loadOptions.viewerId)
    const { classIds, signal } = loadOptions
    if (signal?.aborted) return Promise.reject(signal.reason)
    // Unscoped callers still need the full historical option shape and legacy
    // projections. An empty page must not turn into an unscoped read.
    const ids = classIds && [...new Set(classIds)].sort()
    const selection = ids ? JSON.stringify(ids) : "all"
    if (loadOptions.force) {
      completedClassCache.delete(cacheKey)
      completedClassInFlight.delete(cacheKey)
    }
    if (ids?.length === 0) return Promise.resolve([])
    const cached = completedClassCache.get(cacheKey)
    if (cached?.selection === selection) return Promise.resolve(cached.classes)
    const pending = completedClassInFlight.get(cacheKey)
    if (pending?.selection === selection && pending.signal === signal) return pending.request
    const controller = new AbortController()
    const deadline = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal
    const request = measure("registration:completed-class-labels", false, async (metrics) => {
      const classes = await withRegistrationRequestTimeout(
        ids ? readLinkedClassRows(ids, deadline, metrics) : readCompletedClassRows(metrics, deadline),
        requestTimeoutMs,
        "registration_class_labels_timeout",
        () => controller.abort(),
      )
      return mapRegistrationClassOptions(classes)
    }).then((classes) => {
      deadline.throwIfAborted()
      if (completedClassInFlight.get(cacheKey)?.request === request) {
        completedClassCache.set(cacheKey, { selection, classes })
      }
      return classes
    }).finally(() => {
      if (completedClassInFlight.get(cacheKey)?.request === request) completedClassInFlight.delete(cacheKey)
    })
    completedClassInFlight.set(cacheKey, { selection, signal, request })
    return request
  }

  // Bound both the URL and the response. A failed page cannot publish partial
  // labels or mark the editor's full class catalog as ready.
  async function readLinkedRows(
    ids: readonly string[],
    signal: AbortSignal,
    kind: "class" | "book",
    read: (batch: string[], signal: AbortSignal, legacy: boolean) => QueryBuilder,
  ): Promise<Row[]> {
    const unique = [...new Set(ids.map(id => id.toLowerCase()))].sort()
    if (unique.length > REGISTRATION_OPTION_MAX_ROWS || unique.some(id => !UUID_PATTERN.test(id))) {
      throw new Error(`registration_${kind}_ids_invalid`)
    }
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(requestTimeoutMs)])
    const result: Row[] = []
    let legacy = false
    for (let i = 0; i < unique.length; i += REGISTRATION_OPTION_PAGE_SIZE) {
      deadline.throwIfAborted()
      const batch = unique.slice(i, i + REGISTRATION_OPTION_PAGE_SIZE)
      let page = await read(batch, deadline, legacy)
      deadline.throwIfAborted()
      if (i === 0 && page.error && missingColumnError(page.error)) {
        legacy = true
        page = await read(batch, deadline, true)
        deadline.throwIfAborted()
      }
      if (page.error) throw page.error
      const remaining = new Set(batch)
      if (!Array.isArray(page.data) || page.data.some(row => !remaining.delete(row?.id))) {
        throw new Error(`registration_${kind}_page_invalid`)
      }
      result.push(...page.data)
    }
    return result
  }

  async function loadLinkedTextbooks(ids: readonly string[], signal: AbortSignal): Promise<OpsTextbookOption[]> {
    const result = await readLinkedRows(ids, signal, "book", (batch, deadline, legacy) => legacy
      ? client.from("textbooks").select("id,title,name,publisher,subject")
        .in("id", batch).order("id", { ascending: true }).limit(30)
        .abortSignal(AbortSignal.any([deadline, AbortSignal.timeout(8_000)])).retry(false)
      : client.from("textbooks").select("id,title,name,publisher,subject,status")
        .in("id", batch).order("id", { ascending: true }).limit(30)
        .abortSignal(AbortSignal.any([deadline, AbortSignal.timeout(8_000)])).retry(false))
    return mapRegistrationTextbookOptions(result)
  }

  async function readLinkedClassRows(ids: readonly string[], signal: AbortSignal, metrics?: QueryMetrics) {
    const result = await readLinkedRows(ids, signal, "class", (batch, deadline, legacy) => {
      if (metrics) metrics.queryCount += 1
      return legacy
        ? client.from("classes").select("id,name")
          .in("id", batch).order("id", { ascending: true }).limit(30)
          .abortSignal(AbortSignal.any([deadline, AbortSignal.timeout(8_000)])).retry(false)
        : client.from("classes").select("id,name,status")
          .in("id", batch).order("id", { ascending: true }).limit(30)
          .abortSignal(AbortSignal.any([deadline, AbortSignal.timeout(8_000)])).retry(false)
    })
    return result.filter(row => !isClearlyInactiveStatus(row.status) && text(row.name))
  }

  async function loadLinkedClassLabels(ids: readonly string[], signal: AbortSignal) {
    const result = await readLinkedClassRows(ids, signal)
    return result.map(row => ({ id: text(row.id), label: text(row.name) }))
  }

  function loadWorkspaceOptionData(
    loadOptions: { viewerId: string; force?: boolean; omitTextbooks?: boolean },
  ): Promise<OpsRegistrationWorkspaceOptionData> {
    const viewerId = requireViewerId(loadOptions.viewerId)
    const cacheKey = JSON.stringify([viewerId, !!loadOptions.omitTextbooks])
    if (loadOptions.force) {
      for (const omit of [false, true]) {
        const key = JSON.stringify([viewerId, omit])
        advanceEpoch(optionEpochs, key)
        optionCache.delete(key)
        optionInFlight.delete(key)
      }
    }
    const cached = optionCache.get(cacheKey)
    if (cached && cached.expiresAt > (options.now?.() ?? Date.now())) {
      return measure("registration:option-summary", true, async () => cached.data)
    }
    optionCache.delete(cacheKey)
    const pending = optionInFlight.get(cacheKey)
    if (pending) return pending
    if (loadOptions.omitTextbooks) {
      const fullCacheKey = JSON.stringify([viewerId, false])
      const fullCached = optionCache.get(fullCacheKey)
      if (fullCached && fullCached.expiresAt > (options.now?.() ?? Date.now())) {
        return measure("registration:option-summary", true, async () => ({
          ...fullCached.data,
          textbooks: [],
        }))
      }
      const fullPending = optionInFlight.get(fullCacheKey)
      if (fullPending) {
        return fullPending.then((data) => ({ ...data, textbooks: [] }))
      }
    }
    // A fresh detail catalog supersedes older list-label reads for this viewer.
    completedClassCache.delete(viewerId)
    completedClassInFlight.delete(viewerId)
    const generation = cacheGeneration
    const requestEpoch = optionEpochs.get(cacheKey) || 0

    const controller = new AbortController()
    const request = measure("registration:option-summary", false, async (metrics) => {
      const initialTimeoutMs = Math.min(requestTimeoutMs, REGISTRATION_CASE_DETAIL_REQUEST_TIMEOUT_MS)
      const totalTimeoutMs = Math.min(initialTimeoutMs * 2, REGISTRATION_OPTION_TOTAL_TIMEOUT_MS)
      const timeoutMessage = "선택 정보를 불러오는 시간이 초과되었습니다."
      let initialTimer: ReturnType<typeof setTimeout> | null = null
      let remainingFirstPages = loadOptions.omitTextbooks ? 4 : 5
      const firstPagesTimeout = new Promise<never>((_, reject) => {
        initialTimer = setTimeout(() => {
          reject(registrationRequestTimeout(timeoutMessage))
          controller.abort()
        }, initialTimeoutMs)
      })
      const clearInitialTimer = () => {
        if (initialTimer !== null) clearTimeout(initialTimer)
        initialTimer = null
      }
      const readCatalog = (candidates: Parameters<typeof readWithFallback>[0]) => {
        let initialSettled = false
        const markInitialSettled = () => {
          if (initialSettled) return
          initialSettled = true
          if (--remainingFirstPages === 0) clearInitialTimer()
        }
        return readWithFallback(candidates, metrics, controller.signal, markInitialSettled)
          .finally(markInitialSettled)
      }
      // A slow first page still fails at the original deadline. Once every
      // catalog responds, bounded keyset continuation can use at most the rest
      // of the absolute budget, never resetting the clock or returning partials.
      const catalogs = Promise.all([
        readCatalog([
          (cursor, op, signal) => client.from("profiles").select("id,name,email,role,login_id")
            .filter("id", op, cursor).order("id", { ascending: true }).limit(30)
            .abortSignal(AbortSignal.any([signal, AbortSignal.timeout(8_000)])).retry(false),
          (cursor, op, signal) => client.from("profiles").select("id,name,email,role")
            .filter("id", op, cursor).order("id", { ascending: true }).limit(30)
            .abortSignal(AbortSignal.any([signal, AbortSignal.timeout(8_000)])).retry(false),
          (cursor, op, signal) => client.from("profiles").select("id,name,role,login_id")
            .filter("id", op, cursor).order("id", { ascending: true }).limit(30)
            .abortSignal(AbortSignal.any([signal, AbortSignal.timeout(8_000)])).retry(false),
          (cursor, op, signal) => client.from("profiles").select("id,name,role")
            .filter("id", op, cursor).order("id", { ascending: true }).limit(30)
            .abortSignal(AbortSignal.any([signal, AbortSignal.timeout(8_000)])).retry(false),
          (cursor, op, signal) => client.from("profiles").select("id,name")
            .filter("id", op, cursor).order("id", { ascending: true }).limit(30)
            .abortSignal(AbortSignal.any([signal, AbortSignal.timeout(8_000)])).retry(false),
        ]),
        readCatalog([
          (cursor, op, signal) => client.from("classes").select("id,name,subject,grade,teacher,room,textbook_ids,status")
            .filter("id", op, cursor).order("id", { ascending: true }).limit(30)
            .abortSignal(AbortSignal.any([signal, AbortSignal.timeout(8_000)])).retry(false),
          (cursor, op, signal) => client.from("classes").select("id,name,subject,grade,teacher,room,textbook_ids")
            .filter("id", op, cursor).order("id", { ascending: true }).limit(30)
            .abortSignal(AbortSignal.any([signal, AbortSignal.timeout(8_000)])).retry(false),
          (cursor, op, signal) => client.from("classes").select("id,name,subject,grade,teacher,room")
            .filter("id", op, cursor).order("id", { ascending: true }).limit(30)
            .abortSignal(AbortSignal.any([signal, AbortSignal.timeout(8_000)])).retry(false),
        ]),
        loadOptions.omitTextbooks ? { rows: [], error: null, fallback: false } : readCatalog([
          (cursor, op, signal) => client.from("textbooks").select("id,title,name,publisher,subject,status")
            .filter("id", op, cursor).order("id", { ascending: true }).limit(30)
            .abortSignal(AbortSignal.any([signal, AbortSignal.timeout(8_000)])).retry(false),
          (cursor, op, signal) => client.from("textbooks").select("id,title,name,publisher,subject")
            .filter("id", op, cursor).order("id", { ascending: true }).limit(30)
            .abortSignal(AbortSignal.any([signal, AbortSignal.timeout(8_000)])).retry(false),
        ]),
        readCatalog([
          (cursor, op, signal) => client.from("teacher_catalogs").select("id,name,subjects,is_visible,sort_order,profile_id,account_email")
            .filter("is_visible", "eq", true).filter("id", op, cursor).order("id", { ascending: true }).limit(30)
            .abortSignal(AbortSignal.any([signal, AbortSignal.timeout(8_000)])).retry(false),
          (cursor, op, signal) => client.from("teacher_catalogs").select("id,name,subjects,is_visible,sort_order,profile_id")
            .filter("is_visible", "eq", true).filter("id", op, cursor).order("id", { ascending: true }).limit(30)
            .abortSignal(AbortSignal.any([signal, AbortSignal.timeout(8_000)])).retry(false),
          (cursor, op, signal) => client.from("teacher_catalogs").select("id,name,subjects,is_visible,sort_order")
            .filter("is_visible", "eq", true).filter("id", op, cursor).order("id", { ascending: true }).limit(30)
            .abortSignal(AbortSignal.any([signal, AbortSignal.timeout(8_000)])).retry(false),
        ]),
        readCatalog([
          (cursor, op, signal) => client.from("academic_schools").select("id,name,category,sort_order")
            .filter("id", op, cursor).order("id", { ascending: true }).limit(30)
            .abortSignal(AbortSignal.any([signal, AbortSignal.timeout(8_000)])).retry(false),
        ]),
      ])
      const [profiles, classes, textbooks, teachers, schools] = await withRegistrationRequestTimeout(
        Promise.race([catalogs, firstPagesTimeout]),
        totalTimeoutMs,
        timeoutMessage,
        () => controller.abort(),
      ).finally(clearInitialTimer)
        .catch((error: unknown) => {
          const failed = { rows: [] as Row[], fallback: false, error }
          return [failed, failed, failed, failed, failed] as const
        })
      const requiredErrors = [profiles.error, classes.error, textbooks.error, teachers.error].filter(Boolean)
      const profileIds = new Set(profiles.rows.map((row) => text(value(row, "id"))).filter(Boolean))
      const profileIdentityComplete = profiles.rows.every((row) => (
        Boolean(text(value(row, "id")))
        && Boolean(text(value(row, "name")))
        && Boolean(text(value(row, "role")))
        && Boolean(text(value(row, "email")) || text(value(row, "login_id", "loginId")))
      ))
      const teacherIdentityComplete = teachers.rows
        .filter((row) => value(row, "is_visible", "isVisible") !== false)
        .every((row) => {
          const profileId = text(value(row, "profile_id", "profileId"))
          return Boolean(
            text(value(row, "id"))
            && text(value(row, "name"))
            && profileId
            && text(value(row, "account_email", "accountEmail"))
            && profileIds.has(profileId)
          )
        })
      const directorCatalogStatus = profiles.error || teachers.error
        ? "error"
        : profiles.fallback || teachers.fallback || !profileIdentityComplete || !teacherIdentityComplete
          ? "partial"
          : "authoritative"
      const profileOptions = profiles.rows.map((row) => ({
        id: text(value(row, "id")),
        label: text(value(row, "name")) || text(value(row, "id")),
        email: text(value(row, "email")),
        loginId: text(value(row, "login_id", "loginId")),
        role: text(value(row, "role")),
      } satisfies OpsProfileOption))
      const classOptions = mapRegistrationClassOptions(classes.rows)
      const textbookOptions = mapRegistrationTextbookOptions(textbooks.rows)
      const teacherOptions = teachers.rows
        .filter((row) => value(row, "is_visible", "isVisible") !== false)
        .map((row) => ({
          id: text(value(row, "id")),
          label: text(value(row, "name")) || text(value(row, "id")),
          meta: stringList(value(row, "subjects")).join(", "),
          subjects: stringList(value(row, "subjects")),
          profileId: text(value(row, "profile_id", "profileId")),
          accountEmail: text(value(row, "account_email", "accountEmail")),
          sortOrder: numberValue(value(row, "sort_order", "sortOrder")),
        } satisfies OpsTeacherOption))
        .sort((left, right) => left.sortOrder - right.sortOrder || left.label.localeCompare(right.label, "ko"))
      const schoolOptions = schools.rows.map((row) => ({
        id: text(value(row, "id")),
        name: text(value(row, "name")),
        category: text(value(row, "category")),
        sortOrder: numberValue(value(row, "sort_order", "sortOrder")),
      } satisfies OpsSchoolOption))

      return {
        profiles: profileOptions,
        students: [],
        classes: classOptions,
        textbooks: textbookOptions,
        teachers: teacherOptions,
        schemaReady: requiredErrors.length === 0,
        error: requiredErrors.length > 0 ? errorText(requiredErrors[0]) : null,
        directorCatalogStatus,
        schools: schoolOptions,
        schoolCatalogStatus: schools.error ? "error" : "authoritative",
        schoolCatalogError: schools.error ? errorText(schools.error) : null,
      } satisfies OpsRegistrationWorkspaceOptionData
      })
      .then((result) => {
        if (
          generation === cacheGeneration
          && requestEpoch === (optionEpochs.get(cacheKey) || 0)
          && result.schemaReady && result.schoolCatalogStatus === "authoritative"
        ) optionCache.set(cacheKey, {
          data: result,
          expiresAt: (options.now?.() ?? Date.now()) + REGISTRATION_OPTION_CACHE_TTL_MS,
        })
        return result
      })
      .finally(() => {
        if (optionInFlight.get(cacheKey) === request) optionInFlight.delete(cacheKey)
      })
    optionInFlight.set(cacheKey, request)
    return request
  }

  function loadAssignedScienceConsultationClassOptions(
    loadOptions: { viewerId: string; consultationId: string; force?: boolean },
  ): Promise<OpsClassOption[]> {
    const viewerId = requireViewerId(loadOptions.viewerId)
    const consultationId = text(loadOptions.consultationId)
    if (!consultationId) throw new Error("A non-empty consultation ID is required.")
    const cacheKey = `${viewerId}\u0000${consultationId}`
    if (loadOptions.force) {
      advanceEpoch(scienceConsultationClassOptionEpochs, cacheKey)
      scienceConsultationClassOptionCache.delete(cacheKey)
      scienceConsultationClassOptionInFlight.delete(cacheKey)
    }
    const cached = scienceConsultationClassOptionCache.get(cacheKey)
    if (cached && cached.expiresAt > (options.now?.() ?? Date.now())) {
      return measure("registration:science-consultation-class-options", true, async () => cached.data)
    }
    scienceConsultationClassOptionCache.delete(cacheKey)
    const pending = scienceConsultationClassOptionInFlight.get(cacheKey)
    if (pending) return pending
    const generation = cacheGeneration
    const requestEpoch = scienceConsultationClassOptionEpochs.get(cacheKey) || 0

    const request = measure("registration:science-consultation-class-options", false, async (metrics) => {
      metrics.queryCount += 1
      const { data, error } = await client
        .from("classes")
        .select("id,name,subject,grade,teacher,room,status")
        .eq("subject", "과학")
      if (error) throw error
      return rows(data)
        .filter((row) => (
          Boolean(text(value(row, "id")))
          && text(value(row, "subject")) === "과학"
          && !isClearlyInactiveStatus(value(row, "status"))
        ))
        .map((row) => ({
          id: text(value(row, "id")),
          label: text(value(row, "name")) || text(value(row, "id")),
          meta: [text(value(row, "grade")), text(value(row, "teacher"))].filter(Boolean).join(" · "),
          subject: "과학",
          grade: text(value(row, "grade")),
          teacher: text(value(row, "teacher")),
          room: text(value(row, "room")),
          schedule: "",
          studentIds: [],
          waitlistIds: [],
          textbookIds: [],
        } satisfies OpsClassOption))
    })
      .then((result) => {
        if (
          generation === cacheGeneration
          && requestEpoch === (scienceConsultationClassOptionEpochs.get(cacheKey) || 0)
        ) {
          scienceConsultationClassOptionCache.set(cacheKey, {
            data: result,
            expiresAt: (options.now?.() ?? Date.now()) + SCIENCE_CONSULTATION_CLASS_OPTION_CACHE_TTL_MS,
          })
        }
        return result
      })
      .finally(() => {
        if (scienceConsultationClassOptionInFlight.get(cacheKey) === request) {
          scienceConsultationClassOptionInFlight.delete(cacheKey)
        }
      })
    scienceConsultationClassOptionInFlight.set(cacheKey, request)
    return request
  }

  async function callRpc<T>(
    name: string,
    args: Record<string, unknown>,
    callOptions: { runtimeChecked?: boolean } = {},
  ): Promise<T> {
    if (!callOptions.runtimeChecked) await requireReadyRuntime()
    const request = client.rpc(name, args)
    const { data, error } = await withRegistrationRequestTimeout(
      typeof request.retry === "function" ? request.retry(false) : request,
      requestTimeoutMs,
      "registration_mutation_timeout",
    )
    if (error) throw error
    clearCaches()
    try {
      options.onMutationSuccess?.()
    } catch {
      // The database mutation already committed; cache-notification degradation
      // must not turn the response into a retryable business failure.
    }
    return data as T
  }

  async function callReadRpc(
    name: string,
    args: Record<string, unknown>,
  ): Promise<unknown> {
    await requireReadyRuntime()
    const { data, error } = await client.rpc(name, args)
    if (error) throw error
    return data
  }

  async function createRegistrationCase(input: {
    studentName: string
    schoolGrade: string
    schoolName: string
    parentPhone: string
    studentPhone: string
    campus: string
    inquiryAt: string
    subjects: RegistrationSubject[]
    requestNote: string
    priority: string
    requestKey: string
  }): Promise<RegistrationCaseCreateResponse> {
    const result = await callRpc<RegistrationCaseCreateResponse>(
      "create_registration_case",
      {
        p_student_name: input.studentName,
        p_school_grade: input.schoolGrade,
        p_school_name: input.schoolName,
        p_parent_phone: input.parentPhone,
        p_student_phone: input.studentPhone,
        p_campus: input.campus,
        p_inquiry_at: nullableRegistrationDateTime(input.inquiryAt),
        p_subjects: input.subjects,
        p_request_note: input.requestNote,
        p_priority: input.priority,
        p_request_key: requireRequestKey(input.requestKey),
      },
      { runtimeChecked: true },
    )
    return {
      ...result,
      tracks: rows(value(result as unknown as Row, "tracks")).map((row) => mapTrack(row)),
    }
  }

  async function createRegistrationCaseWithInitialWorkflow(
    input: RegistrationCaseCreateWithInitialWorkflowInput,
  ): Promise<RegistrationCaseCreateWithInitialWorkflowResponse> {
    const normalizedInput = normalizeRegistrationInitialLevelTestAppointment(input)
    await requireReadyRuntime()
    const intakeRuntime = await options.probeIntakeRuntime()
    if (intakeRuntime.available !== true || intakeRuntime.version !== 1) {
      throw new Error("registration_intake_runtime_mismatch")
    }
    const result = await callRpc<RegistrationCaseCreateWithInitialWorkflowResponse>(
      "create_registration_case_with_initial_workflow_v1",
      {
        p_student_name: normalizedInput.studentName,
        p_school_grade: normalizedInput.schoolGrade,
        p_school_name: normalizedInput.schoolName,
        p_parent_phone: normalizedInput.parentPhone,
        p_student_phone: normalizedInput.studentPhone,
        p_campus: normalizedInput.campus,
        p_inquiry_at: normalizedInput.inquiryAt,
        p_subjects: normalizedInput.subjects,
        p_request_note: normalizedInput.requestNote,
        p_priority: normalizedInput.priority,
        p_subject_plans: normalizedInput.subjectPlans,
        p_level_test_appointment: normalizedInput.levelTestAppointment,
        p_visit_appointment: normalizedInput.visitAppointment,
        p_director_overrides: normalizedInput.directorOverrides,
        p_request_key: requireRequestKey(normalizedInput.requestKey),
      },
      { runtimeChecked: true },
    )
    return {
      ...result,
      tracks: rows(value(result as unknown as Row, "tracks")).map((row) => mapTrack(row)),
      appointments: rows(value(result as unknown as Row, "appointments")).map(mapAppointment),
    }
  }

  async function syncRegistrationCaseSubjects(input: {
    taskId: string
    subjects: RegistrationSubject[]
    expectedSubjects: RegistrationSubject[]
    requestKey: string
  }): Promise<RegistrationSubjectSyncResponse> {
    const result = await callRpc<RegistrationSubjectSyncResponse>(
      "sync_registration_case_subjects_v2",
      {
        p_task_id: input.taskId,
        p_subjects: orderedRegistrationSubjects(input.subjects),
        p_expected_subjects: orderedRegistrationSubjects(input.expectedSubjects),
        p_request_key: requireRequestKey(input.requestKey),
      },
      { runtimeChecked: true },
    )
    return {
      ...result,
      tracks: rows(value(result as unknown as Row, "tracks")).map((row) => mapTrack(row)),
    }
  }

  async function saveRegistrationCaseInquiry(
    input: RegistrationCaseInquirySaveInput,
  ): Promise<RegistrationCaseInquirySaveResponse> {
    const expectedSubjects = orderedRegistrationSubjects(input.expectedSubjects)
    const subjects = orderedRegistrationSubjects(input.subjects)
    const result = await callRpc<RegistrationCaseInquirySaveResponse>("save_registration_case_inquiry_v1", {
      p_task_id: input.taskId,
      p_student_name: input.studentName,
      p_school_grade: input.schoolGrade,
      p_school_name: nullableText(input.schoolName),
      p_parent_phone: input.parentPhone,
      p_student_phone: nullableText(input.studentPhone),
      p_campus: input.campus,
      p_inquiry_at: input.inquiryAt,
      p_request_note: nullableText(input.requestNote),
      p_priority: input.priority,
      p_expected_common_revision: input.expectedCommonRevision,
      p_expected_subjects: expectedSubjects,
      p_subjects: subjects,
      p_request_key: requireRequestKey(input.requestKey),
    })
    const tracks = rows(value(result as unknown as Row, "tracks"))
      .map((row) => mapTrack(row))
      .sort((left, right) => (
        (["영어", "수학", "과학"] as RegistrationSubject[]).indexOf(left.subject)
          - (["영어", "수학", "과학"] as RegistrationSubject[]).indexOf(right.subject)
        || left.id.localeCompare(right.id)
      ))
    return {
      ...result,
      subjects,
      tracks,
    }
  }

  async function updateRegistrationCaseCommon(input: {
    taskId: string
    studentName: string
    schoolGrade: string
    schoolName: string
    parentPhone: string
    studentPhone: string
    campus: string
    inquiryAt: string
    requestNote: string
    priority: string
    expectedCommonRevision: number
    requestKey: string
  }): Promise<RegistrationCommonUpdateResponse> {
    return callRpc<RegistrationCommonUpdateResponse>(
      "update_registration_case_common",
      {
        p_task_id: input.taskId,
        p_student_name: input.studentName,
        p_school_grade: input.schoolGrade,
        p_school_name: nullableText(input.schoolName),
        p_parent_phone: input.parentPhone,
        p_student_phone: nullableText(input.studentPhone),
        p_campus: input.campus,
        p_inquiry_at: nullableRegistrationDateTime(input.inquiryAt),
        p_request_note: nullableText(input.requestNote),
        p_priority: input.priority,
        p_expected_common_revision: input.expectedCommonRevision,
        p_request_key: requireRequestKey(input.requestKey),
      },
      { runtimeChecked: true },
    )
  }

  async function routeRegistrationInquiry(input: {
    trackId: string
    destination: "consultation_waiting" | "waiting" | "inquiry_closed"
    waitingKind: RegistrationWaitingKind
    classId: string
    requestKey: string
  }): Promise<RegistrationTrackTransitionResponse> {
    return callRpc<RegistrationTrackTransitionResponse>("route_registration_inquiry", {
      p_track_id: input.trackId,
      p_destination: input.destination,
      p_waiting_kind: input.waitingKind || null,
      p_class_id: normalizeUuid(input.classId),
      p_request_key: requireRequestKey(input.requestKey),
    })
  }

  async function assignRegistrationTrackDirector(input: {
    trackId: string
    directorProfileId: string | null
    assignmentSource: "default" | "manual" | "clear_default"
    ruleKey: string | null
    expectedCommonRevision: number
    requestKey: string
  }): Promise<RegistrationDirectorAssignmentResponse> {
    return callRpc<RegistrationDirectorAssignmentResponse>("assign_registration_track_director", {
      p_track_id: input.trackId,
      p_director_profile_id: normalizeUuid(input.directorProfileId),
      p_assignment_source: input.assignmentSource,
      p_rule_key: input.ruleKey || null,
      p_expected_common_revision: input.expectedCommonRevision,
      p_request_key: requireRequestKey(input.requestKey),
    })
  }

  async function saveRegistrationSharedAppointment(input: {
    appointmentId: string | null
    taskId: string
    kind: OpsRegistrationAppointment["kind"]
    scheduledAt: string
    place: string
    trackIds: string[]
    replaceRemaining: boolean
    expectedNotificationRevision: number | null
    requestKey: string
  }): Promise<RegistrationAppointmentMutationResponse> {
    const normalizedInput = normalizeRegistrationSharedAppointmentInput(input)
    const result = await callRpc<unknown>("save_registration_appointment_details_v1", {
      p_appointment_id: normalizeUuid(normalizedInput.appointmentId),
      p_task_id: normalizedInput.taskId,
      p_kind: normalizedInput.kind,
      p_scheduled_at: normalizedInput.scheduledAt,
      p_place: normalizedInput.place,
      p_track_ids: normalizedInput.trackIds,
      p_expected_notification_revision: normalizedInput.expectedNotificationRevision,
      p_request_key: requireRequestKey(normalizedInput.requestKey),
    })
    return mapRegistrationAppointmentMutationResponse(result)
  }

  async function cancelRegistrationAppointment(input: {
    appointmentId: string
    expectedNotificationRevision: number
    reason: string
    requestKey: string
  }): Promise<RegistrationAppointmentMutationResponse> {
    const result = await callRpc<unknown>("cancel_registration_appointment", {
      p_appointment_id: input.appointmentId,
      p_expected_notification_revision: input.expectedNotificationRevision,
      p_reason: input.reason,
      p_request_key: requireRequestKey(input.requestKey),
    })
    return mapRegistrationAppointmentMutationResponse(result)
  }

  async function previewRegistrationAppointmentReminders(input: {
    kind: OpsRegistrationAppointment["kind"]
    scheduledAt: string
    trackIds: string[]
  }): Promise<RegistrationAppointmentReminderPreview[]> {
    const result = await callReadRpc("preview_registration_appointment_reminders_v1", {
      p_kind: input.kind,
      p_scheduled_at: input.scheduledAt,
      p_track_ids: input.trackIds,
    })
    return rows(result).map(mapRegistrationAppointmentReminderPreview)
  }

  async function getRegistrationNotificationJobStatus(
    input: RegistrationNotificationJobReference,
  ): Promise<RegistrationNotificationJobStatus> {
    const jobKind = registrationNotificationJobKind(input.jobKind)
    const jobId = text(input.jobId)
    if (!jobId) throw new Error("registration_notification_job_id_invalid")
    const result = await callReadRpc("get_notification_orchestration_job_status_v1", {
      p_job_kind: jobKind,
      p_job_id: jobId,
    })
    const status = mapRegistrationNotificationJobStatus(result)
    if (status.jobKind !== jobKind || status.jobId !== jobId) {
      throw new Error("registration_notification_job_identity_mismatch")
    }
    return status
  }

  async function retryRegistrationNotificationJob(input: {
    jobKind: RegistrationNotificationJobKind
    jobId: string
    expectedAttemptCount: number
    requestId: string
  }): Promise<RegistrationNotificationJobStatus> {
    const jobKind = registrationNotificationJobKind(input.jobKind)
    const jobId = text(input.jobId)
    if (!jobId) throw new Error("registration_notification_job_id_invalid")
    if (!Number.isInteger(input.expectedAttemptCount) || input.expectedAttemptCount < 0) {
      throw new Error("registration_notification_job_attempt_count_invalid")
    }
    const result = await callRpc<unknown>("retry_notification_orchestration_job_v1", {
      p_job_kind: jobKind,
      p_job_id: jobId,
      p_expected_attempt_count: input.expectedAttemptCount,
      p_request_id: requireRequestKey(input.requestId),
    })
    const status = mapRegistrationNotificationJobStatus(result)
    if (status.jobKind !== jobKind || status.jobId !== jobId) {
      throw new Error("registration_notification_job_identity_mismatch")
    }
    return status
  }

  async function startRegistrationLevelTestAttempt(input: {
    attemptId: string
    requestKey: string
  }): Promise<RegistrationLevelTestMutationResponse> {
    return callRpc<RegistrationLevelTestMutationResponse>("start_registration_level_test_attempt", {
      p_attempt_id: input.attemptId,
      p_request_key: requireRequestKey(input.requestKey),
    })
  }

  async function completeRegistrationLevelTestAttempt(input: {
    attemptId: string
    status: "completed" | "absent" | "canceled"
    materialLink: string
    requestKey: string
  }): Promise<RegistrationLevelTestMutationResponse> {
    return callRpc<RegistrationLevelTestMutationResponse>("complete_registration_level_test_attempt", {
      p_attempt_id: input.attemptId,
      p_status: input.status,
      p_material_link: input.materialLink || null,
      p_request_key: requireRequestKey(input.requestKey),
    })
  }

  async function saveRegistrationLevelTestResult(input: {
    attemptId: string
    status: "completed" | "absent" | "canceled"
    materialLink: string
    requestKey: string
    expectedResultWriteRevision?: string
  }): Promise<RegistrationLevelTestResultSaveResponse> {
    const guarded = input.expectedResultWriteRevision !== undefined
    const expected = getRegistrationLevelResultWriteRevision(input.expectedResultWriteRevision)
    const canonical = guarded ? getRegistrationResultLinkHref(input.materialLink) : null
    if (guarded && (expected === null || input.status !== "completed" || !canonical)) {
      throw new Error("registration_level_test_fact_refresh_required")
    }
    const result = guarded
      ? await callRpc<Row>("save_registration_level_test_result_v2", {
        p_attempt_id: input.attemptId,
        p_material_link: canonical,
        p_expected_result_write_revision: expected,
        p_request_key: requireRequestKey(input.requestKey),
      })
      : await callRpc<Row>("save_registration_level_test_result_v1", {
        p_attempt_id: input.attemptId,
        p_status: input.status,
        p_material_link: input.status === "completed" ? input.materialLink.trim() : null,
        p_request_key: requireRequestKey(input.requestKey),
      })
    const status = text(value(result, "status"))
    if (!( ["completed", "absent", "canceled"] as const).includes(status as "completed" | "absent" | "canceled")) {
      throw new Error("registration_level_test_result_response_invalid")
    }
    return {
      attemptId: text(value(result, "attempt_id", "attemptId")),
      trackId: text(value(result, "track_id", "trackId")),
      status: status as RegistrationLevelTestResultSaveResponse["status"],
      materialLink: nullableText(value(result, "material_link", "materialLink")),
    }
  }

  async function closeRegistrationLevelTestTrack(input: {
    trackId: string
    reason: string
    requestKey: string
  }): Promise<RegistrationTrackTransitionResponse> {
    return callRpc<RegistrationTrackTransitionResponse>("close_registration_level_test_track", {
      p_track_id: input.trackId,
      p_reason: input.reason,
      p_request_key: requireRequestKey(input.requestKey),
    })
  }

  async function completeRegistrationConsultation(input: {
    consultationId: string
    outcome: "enrollment" | "waiting" | "not_registered"
    waitingKind: RegistrationWaitingKind
    classId: string
    requestKey: string
  }): Promise<RegistrationConsultationCompletionResponse> {
    const result = await callRpc<RegistrationConsultationCompletionResponse>("complete_registration_consultation", {
      p_consultation_id: input.consultationId,
      p_outcome: input.outcome,
      p_waiting_kind: input.waitingKind || null,
      p_class_id: normalizeUuid(input.classId),
      p_request_key: requireRequestKey(input.requestKey),
    })
    return {
      consultation: mapConsultation(value(result as unknown as Row, "consultation") as Row),
      track: mapTrack(value(result as unknown as Row, "track") as Row),
    }
  }

  async function saveRegistrationConsultationApplication(input: {
    trackId: string
    mode: "phone" | "visit"
    directorProfileId: string
    expectedDirectorProfileId: string | null
    expectedWorkflowRevision: number
    expectedConsultationId: string | null
    expectedConsultationUpdatedAt: string | null
    visit?: RegistrationVisitAppointment
    requestKey: string
  }): Promise<RegistrationConsultationApplicationResult> {
    const visit = normalizeRegistrationVisitAppointment(input.visit)
    if (input.mode === "visit" && (!visit || !text(input.directorProfileId)
      || (visit.appointmentId && !input.expectedConsultationId))) {
      throw new Error("registration_visit_appointment_required")
    }
    if (input.mode !== "visit" && (input.mode !== "phone" || input.visit != null)) {
      throw new Error("registration_consultation_application_invalid")
    }
    const common = {
      p_track_id: input.trackId,
      p_director_profile_id: input.directorProfileId,
      p_expected_director_profile_id: input.expectedDirectorProfileId,
      p_expected_workflow_revision: input.expectedWorkflowRevision,
      p_expected_consultation_id: input.expectedConsultationId,
      p_expected_consultation_updated_at: input.expectedConsultationUpdatedAt,
      p_request_key: requireRequestKey(input.requestKey),
    }
    const result = visit
      ? await callRpc<Row>("save_registration_visit_application_v1", {
        ...common,
        p_visit_date: visit.scheduledAt.slice(0, 10),
        p_visit_time: visit.scheduledAt.slice(11),
        p_visit_place: visit.place,
        p_expected_appointment_id: visit.appointmentId,
        p_expected_notification_revision: visit.notificationRevision,
      })
      : await callRpc<Row>("save_registration_consultation_application_v1", { ...common, p_mode: input.mode })
    const saved = mapConsultation(result)
    if (!saved.id || !saved.updatedAt || saved.trackId !== input.trackId
      || saved.directorProfileId !== input.directorProfileId || result.mode !== input.mode
      || (result.status !== "waiting" && result.status !== "scheduled")
      || value(result, "workflow_status", "workflowStatus") !== "consultation_requested") {
      throw new Error("registration_consultation_application_response_invalid")
    }
    if (!visit) return saved
    const booking = mapRegistrationAppointmentMutationResponse(result)
    if (!saved.appointmentId || saved.status !== "scheduled"
      || (input.expectedConsultationId && input.expectedConsultationId !== saved.id)
      || (visit.appointmentId && visit.appointmentId !== saved.appointmentId)
      || result.notification_revision !== (visit.notificationRevision ?? 1)
      || result.place !== visit.place || !isExactOffsetTimestamp(result.scheduled_at)
      || Date.parse(result.scheduled_at) !== Date.parse(seoulDateTimeInputToIso(visit.scheduledAt))) {
      throw new Error("registration_consultation_application_response_invalid")
    }
    return { ...saved, booking }
  }

  async function cancelRegistrationConsultationApplication(input: {
    trackId: string
    consultationId: string
    expectedWorkflowRevision: number
    expectedConsultationUpdatedAt: string
    requestKey: string
  }): Promise<OpsRegistrationConsultation> {
    const saved = mapConsultation(await callRpc<Row>("cancel_registration_consultation_application_v1", {
      p_track_id: input.trackId,
      p_consultation_id: input.consultationId,
      p_expected_workflow_revision: input.expectedWorkflowRevision,
      p_expected_consultation_updated_at: input.expectedConsultationUpdatedAt,
      p_request_key: requireRequestKey(input.requestKey),
    }))
    if (saved.id !== input.consultationId || saved.trackId !== input.trackId || saved.status !== "canceled") {
      throw new Error("registration_consultation_cancellation_response_invalid")
    }
    return saved
  }

  async function saveRegistrationConsultationDetails(input: {
    consultationId: string
    status: "waiting" | "scheduled" | "completed" | "canceled"
    outcome: "" | "enrollment" | "waiting" | "not_registered"
    note: string
    requestKey: string
  }): Promise<RegistrationConsultationDetailsSaveResponse> {
    const result = await callRpc<Row>("save_registration_consultation_details_v1", {
      p_consultation_id: input.consultationId,
      p_status: input.status,
      p_outcome: input.status === "completed" ? input.outcome : null,
      p_note: nullableText(input.note),
      p_request_key: requireRequestKey(input.requestKey),
    })
    const status = text(value(result, "status"))
    const outcome = text(value(result, "outcome"))
    if (!( ["waiting", "scheduled", "completed", "canceled"] as const).includes(status as RegistrationConsultationDetailsSaveResponse["status"])
      || !( ["", "enrollment", "waiting", "not_registered"] as const).includes(outcome as "" | "enrollment" | "waiting" | "not_registered")) {
      throw new Error("registration_consultation_details_response_invalid")
    }
    return {
      consultationId: text(value(result, "consultation_id", "consultationId")),
      trackId: text(value(result, "track_id", "trackId")),
      status: status as RegistrationConsultationDetailsSaveResponse["status"],
      outcome: outcome as RegistrationConsultationDetailsSaveResponse["outcome"],
      note: nullableText(value(result, "note")),
    }
  }

  async function saveRegistrationConsultationResult(input: {
    consultationId: string
    outcome: "undecided" | "waiting" | "observation" | "enrollment" | "not_registered" | null
    note: string
    waitingKind: RegistrationWaitingKind
    classId: string
    expectedWorkflowRevision: number
    requestKey: string
    applyProgress?: boolean
    expectedConsultationUpdatedAt?: string
  }) {
    const result = await callRpc<Row>(input.applyProgress === undefined ? "save_registration_consultation_result_v2" : "save_registration_consultation_progress_v3", {
      p_consultation_id: input.consultationId,
      p_outcome: input.outcome,
      p_note: nullableText(input.note),
      p_waiting_kind: input.outcome === "waiting" ? input.waitingKind || null : null,
      ...(input.applyProgress === undefined
        ? { p_class_id: input.outcome === "waiting" ? normalizeUuid(input.classId) : null }
        : { p_apply_progress: input.applyProgress, p_expected_consultation_updated_at: input.expectedConsultationUpdatedAt }),
      p_expected_workflow_revision: input.expectedWorkflowRevision,
      p_request_key: requireRequestKey(input.requestKey),
    })
    const outcome = nullableText(value(result, "outcome"))
    if (!((["undecided", "waiting", "observation", "enrollment", "not_registered"] as const).includes(outcome as never)
      || (value(result, "outcome") === null && input.outcome === null && input.applyProgress === false))) {
      throw new Error("registration_consultation_result_response_invalid")
    }
    return {
      consultationId: text(value(result, "consultation_id", "consultationId")),
      trackId: text(value(result, "track_id", "trackId")),
      outcome,
      note: nullableText(value(result, "note")),
      workflowStatus: text(value(result, "workflow_status", "workflowStatus")),
      workflowRevision: numberValue(value(result, "workflow_revision", "workflowRevision")),
      waitingKind: nullableText(value(result, "waiting_kind", "waitingKind")),
      preparedEnrollmentId: nullableText(value(result, "prepared_enrollment_id", "preparedEnrollmentId")),
    }
  }

  async function saveRegistrationPhoneConsultation(input: {
    trackId: string
    requestKey: string
  }): Promise<OpsRegistrationConsultation> {
    const result = await callRpc<Row>("save_registration_phone_consultation_v1", {
      p_track_id: input.trackId,
      p_request_key: requireRequestKey(input.requestKey),
    })
    const consultation = mapConsultation(result)
    if (!consultation.id
      || consultation.trackId !== input.trackId
      || consultation.mode !== "phone"
      || consultation.status !== "waiting") {
      throw new Error("registration_phone_consultation_response_invalid")
    }
    return consultation
  }

  async function setRegistrationWorkflowStatus(input: {
    trackId: string
    workflowStatus: OpsRegistrationWorkflowStatus | "observation_completed"
    expectedWorkflowRevision: number
    requestKey: string
  }): Promise<RegistrationWorkflowStatusMutationResponse> {
    const result = await callRpc<Row>(
      "set_registration_workflow_status_v1",
      {
        p_track_id: input.trackId,
        p_workflow_status: input.workflowStatus,
        p_expected_workflow_revision: input.expectedWorkflowRevision,
        p_request_key: requireRequestKey(input.requestKey),
      },
      { runtimeChecked: true },
    )
    const status = text(value(result, "workflow_status", "workflowStatus"))
    if (!isOpsRegistrationWorkflowStatus(status) && status !== "observation_completed") {
      throw new Error("registration_workflow_status_response_invalid")
    }
    const rawFinalization = parseJsonRecord(value(result, "enrollment_finalization", "enrollmentFinalization"))
    const rawEnrollmentIds = rawFinalization?.enrollmentIds
    return {
      trackId: text(value(result, "track_id", "trackId")),
      sourceEventIds: Array.from(new Set(stringList(value(result, "source_event_ids", "sourceEventIds")))),
      workflowStatus: status,
      workflowRevision: numberValue(value(result, "workflow_revision", "workflowRevision")),
      workflowStatusEnteredAt: text(value(result, "workflow_status_entered_at", "workflowStatusEnteredAt")),
      enrollmentFinalization: rawFinalization
        ? {
            trackId: text(value(rawFinalization, "track_id", "trackId")),
            studentId: text(value(rawFinalization, "student_id", "studentId")),
            batchId: nullableText(value(rawFinalization, "batch_id", "batchId")),
            enrollmentIds: Array.isArray(rawEnrollmentIds)
              ? rawEnrollmentIds.map((item) => text(item)).filter(Boolean)
              : [],
            changed: bool(value(rawFinalization, "changed")),
          }
        : null,
    }
  }

  async function setRegistrationAdmissionChecklistItem(input: {
    taskId: string
    item: RegistrationAdmissionChecklistItem
    checked: boolean
    requestKey: string
  }): Promise<RegistrationAdmissionChecklistMutationResponse> {
    const result = await callRpc<Row>("set_registration_admission_checklist_item_v1", {
      p_task_id: input.taskId,
      p_item: input.item,
      p_checked: input.checked,
      p_request_key: requireRequestKey(input.requestKey),
    })
    const taskId = text(value(result, "task_id", "taskId"))
    if (taskId !== input.taskId) throw new Error("registration_admission_checklist_response_invalid")
    return {
      taskId,
      checklist: normalizeRegistrationAdmissionChecklist(value(result, "checklist")),
    }
  }

  async function transitionRegistrationWaiting(input: {
    trackId: string
    action: "change_waiting_kind" | "record_retest_required" | "move_to_enrollment" | "close_not_registered"
    waitingKind: RegistrationWaitingKind
    classId: string
    retakeDecision: "" | "required" | "not_required"
    reason: string
    requestKey: string
  }): Promise<RegistrationTrackTransitionResponse> {
    return callRpc<RegistrationTrackTransitionResponse>("transition_registration_waiting", {
      p_track_id: input.trackId,
      p_action: input.action,
      p_waiting_kind: input.waitingKind || null,
      p_class_id: normalizeUuid(input.classId),
      p_retake_decision: input.retakeDecision || null,
      p_reason: input.reason || null,
      p_request_key: requireRequestKey(input.requestKey),
    })
  }

  async function saveRegistrationWaitingDetails(input: {
    trackId: string
    waitingKind: RegistrationWaitingKind
    classId: string
    retakeDecision: "" | "required" | "not_required"
    expectedWorkflowRevision: number
    requestKey: string
  }): Promise<RegistrationWaitingDetailsSaveResponse> {
    const result = await callRpc<Row>("save_registration_waiting_details_v3", {
      p_track_id: input.trackId,
      p_expected_workflow_revision: input.expectedWorkflowRevision,
      p_waiting_kind: input.waitingKind || null,
      p_class_id: normalizeUuid(input.classId),
      p_retake_decision: input.retakeDecision || null,
      p_request_key: requireRequestKey(input.requestKey),
    })
    if (text(value(result, "track_id", "trackId")) !== input.trackId
      || waitingKind(value(result, "waiting_kind", "waitingKind")) !== input.waitingKind
      || nullableText(value(result, "class_id", "classId")) !== normalizeUuid(input.classId)) {
      throw new Error("registration_waiting_details_response_invalid")
    }
    return {
      trackId: text(value(result, "track_id", "trackId")),
      waitingKind: waitingKind(value(result, "waiting_kind", "waitingKind")),
      classId: nullableText(value(result, "class_id", "classId")) || "",
      retakeDecision: retakeDecision(value(result, "retake_decision", "retakeDecision")),
    }
  }

  async function routeRegistrationEnrollmentDecision(input: {
    trackId: string
    destination: "waiting" | "not_registered"
    waitingKind: RegistrationWaitingKind
    classId: string
    reason: string
    requestKey: string
  }): Promise<RegistrationTrackTransitionResponse> {
    return callRpc<RegistrationTrackTransitionResponse>("route_registration_enrollment_decision", {
      p_track_id: input.trackId,
      p_destination: input.destination,
      p_waiting_kind: input.waitingKind || null,
      p_class_id: normalizeUuid(input.classId),
      p_reason: input.reason || null,
      p_request_key: requireRequestKey(input.requestKey),
    })
  }

  async function loadRegistrationEnrollmentStartObservation(input: {
    trackId: string
    // Only the active manager response supplies this scalar. Explicit null
    // means there is no enrollment decision, even outside the attempts window.
    decisionObservationId?: string | null
  }): Promise<RegistrationObservationFeedbackDetail | null> {
    const trackId = text(input.trackId)
    if (!trackId) throw new Error("registration_track_id_invalid")
    const observationClient = client as unknown as RegistrationObservationClient
    let decisionId = input.decisionObservationId
    if (decisionId === undefined) {
      const managerDetail = await loadRegistrationObservationManagerDetail(observationClient, {
        trackId,
        attemptLimit: 1,
      })
      if (managerDetail.track.trackId !== trackId) return null
      decisionId = managerDetail.latestEnrollmentDecisionObservationId
    }
    const observationId = nullableText(decisionId)
    if (!observationId) return null
    const detail = await loadRegistrationObservationFeedback(
      observationClient,
      observationId,
      { timeoutMs: requestTimeoutMs, force: true },
    )
    if (detail.observationId !== observationId || detail.trackId !== trackId) return null
    return detail
  }

  async function saveRegistrationEnrollmentRows(input: {
    trackId: string
    rows: RegistrationEnrollmentRowInput[]
    requestKey: string
  }): Promise<RegistrationEnrollmentRowsSaveResponse> {
    const payloadRows = input.rows.map(registrationEnrollmentRowPayload)
    const result = await callRpc<RegistrationEnrollmentRowsSaveResponse>("save_registration_enrollment_rows", {
      p_track_id: input.trackId,
      p_rows: payloadRows,
      p_request_key: requireRequestKey(input.requestKey),
    })
    return {
      trackId: text(value(result as unknown as Row, "track_id", "trackId")),
      rows: rows(value(result as unknown as Row, "rows")).map(mapEnrollment),
    }
  }

  async function saveRegistrationEnrollmentDetails(
    input: SaveRegistrationEnrollmentDetailsInput,
  ): Promise<RegistrationEnrollmentDetailsSaveResponse> {
    if (!Array.isArray(input.expectedRows)
      || !Number.isInteger(input.expectedWorkflowRevision)
      || input.expectedWorkflowRevision < 1) {
      throw new Error("registration_enrollment_details_snapshot_required")
    }
    const payloadRows = input.rows.map(registrationEnrollmentRowPayload)
    const result = await callRpc<Row>("save_registration_enrollment_details_guarded_v2", {
      p_track_id: input.trackId,
      p_rows: payloadRows,
      p_expected_rows: input.expectedRows.map(registrationEnrollmentRowPayload),
      p_expected_workflow_revision: input.expectedWorkflowRevision,
      p_request_key: requireRequestKey(input.requestKey),
    })
    if (!result || typeof result !== "object" || Array.isArray(result)) {
      throw new Error("registration_enrollment_details_response_invalid")
    }
    const returnedWorkflowStatus = value(result, "workflow_status", "workflowStatus")
    const returnedWorkflowRevision = value(result, "workflow_revision", "workflowRevision")
    const returnedTrackId = value(result, "track_id", "trackId")
    const returnedRows = value(result, "rows")
    const returnedStatusChanged = value(result, "status_changed", "statusChanged")
    const returnedExternalized = value(result, "external_reconciliation_required", "externalReconciliationRequired")
    const returnedStatusEnteredAt = value(result, "workflow_status_entered_at", "workflowStatusEnteredAt")
    if (returnedTrackId !== input.trackId
      || typeof returnedWorkflowStatus !== "string"
      || !isRegistrationObservationTrackWorkflowStatus(returnedWorkflowStatus)
      || typeof returnedWorkflowRevision !== "number"
      || !Number.isInteger(returnedWorkflowRevision)
      || typeof returnedStatusChanged !== "boolean"
      || typeof returnedExternalized !== "boolean"
      || returnedWorkflowRevision !== input.expectedWorkflowRevision + (returnedStatusChanged ? 1 : 0)
      || (returnedStatusChanged && (returnedWorkflowStatus !== "enrollment_requested" || returnedExternalized))
      || typeof returnedStatusEnteredAt !== "string"
      || !Number.isFinite(Date.parse(returnedStatusEnteredAt))
      || !guardedRegistrationEnrollmentRowsAreValid(returnedRows, input.rows, returnedExternalized)) {
      throw new Error("registration_enrollment_details_response_invalid")
    }
    return {
      trackId: returnedTrackId,
      rows: returnedRows.map(mapRegistrationEnrollmentRowInput),
      externalReconciliationRequired: returnedExternalized,
      workflowStatus: returnedWorkflowStatus,
      workflowRevision: returnedWorkflowRevision,
      workflowStatusEnteredAt: returnedStatusEnteredAt,
      statusChanged: returnedStatusChanged,
    }
  }

  async function claimRegistrationAdmissionMessage(input: {
    taskId: string
    messageRequestKey: string
  }): Promise<RegistrationAdmissionMessageClaimResponse> {
    return callRpc<RegistrationAdmissionMessageClaimResponse>("claim_registration_admission_message", {
      p_task_id: input.taskId,
      p_message_request_key: requireMessageRequestKey(input.messageRequestKey),
    })
  }

  async function listRegistrationLegacySourceIds(taskId: string): Promise<string[]> {
    const normalizedTaskId = text(taskId)
    if (!normalizedTaskId) throw new Error("registration_task_id_invalid")
    const result = await callReadRpc("list_registration_legacy_source_ids_v1", {
      p_task_id: normalizedTaskId,
    })
    const row = firstRow(result)
    if (!row) throw new Error("registration_legacy_source_response_invalid")
    return stringList(value(row, "source_event_ids", "sourceEventIds"))
  }

  async function ensureRegistrationWorkflowNotificationSourceIds(input: {
    trackId: string
    workflowRevision: number
    requestKey: string
  }): Promise<string[]> {
    const normalizedTrackId = text(input.trackId)
    if (!normalizedTrackId || !Number.isInteger(input.workflowRevision) || input.workflowRevision < 1) {
      throw new Error("registration_workflow_notification_source_invalid")
    }
    const result = await callRpc<Row>("ensure_registration_workflow_notification_v2", {
      p_track_id: normalizedTrackId,
      p_workflow_revision: input.workflowRevision,
      p_request_key: requireRequestKey(input.requestKey),
      p_intent: "send_registration_management_notification",
    })
    return Array.from(new Set(stringList(value(result, "source_event_ids", "sourceEventIds"))))
  }

  async function reconcileRegistrationAdmissionMessage(input: {
    messageId: string
    resolution: "accepted" | "failed"
    providerEvidence: RegistrationAdmissionProviderEvidence
    reason: string
    requestKey: string
  }): Promise<RegistrationAdmissionMessageReconciliationResponse> {
    return callRpc<RegistrationAdmissionMessageReconciliationResponse>("reconcile_registration_admission_message", {
      p_message_id: input.messageId,
      p_resolution: input.resolution,
      p_provider_evidence: input.providerEvidence,
      p_reason: input.reason,
      p_request_key: requireRequestKey(input.requestKey),
    })
  }

  async function releaseRegistrationAdmissionMessageRetry(input: {
    messageId: string
    providerEvidence: RegistrationAdmissionProviderEvidence
    reason: string
    requestKey: string
  }): Promise<RegistrationAdmissionMessageReleaseResponse> {
    return callRpc<RegistrationAdmissionMessageReleaseResponse>("release_registration_admission_message_retry", {
      p_message_id: input.messageId,
      p_provider_evidence: input.providerEvidence,
      p_reason: input.reason,
      p_request_key: requireRequestKey(input.requestKey),
    })
  }

  async function markRegistrationAdmissionNoticeSent(input: {
    taskId: string
    messageRequestKey: string
    requestKey: string
  }): Promise<RegistrationAdmissionMarkResponse> {
    return callRpc<RegistrationAdmissionMarkResponse>("mark_registration_admission_notice_sent", {
      p_task_id: input.taskId,
      p_message_request_key: requireMessageRequestKey(input.messageRequestKey),
      p_request_key: requireRequestKey(input.requestKey),
    })
  }

  async function startRegistrationAdmissionBatch(input: {
    taskId: string
    trackIds: string[]
    enrollmentIds: string[]
    requestKey: string
  }): Promise<RegistrationAdmissionBatchMutationResponse> {
    const result = await callRpc<RegistrationAdmissionBatchMutationResponse>("start_registration_admission_batch", {
      p_task_id: input.taskId,
      p_track_ids: input.trackIds,
      p_enrollment_ids: input.enrollmentIds,
      p_request_key: requireRequestKey(input.requestKey),
    })
    return {
      ...result,
      batch: mapBatch(value(result as unknown as Row, "batch") as Row),
      enrollments: rows(value(result as unknown as Row, "enrollments")).map(mapEnrollment),
    }
  }

  async function setRegistrationEnrollmentMakeedu(input: {
    enrollmentId: string
    registered: boolean
    requestKey: string
  }): Promise<RegistrationEnrollmentMutationResponse> {
    const result = await callRpc<RegistrationEnrollmentMutationResponse>("set_registration_enrollment_makeedu", {
      p_enrollment_id: input.enrollmentId,
      p_registered: input.registered,
      p_request_key: requireRequestKey(input.requestKey),
    })
    return {
      ...result,
      enrollment: mapEnrollment(value(result as unknown as Row, "enrollment") as Row),
    }
  }

  async function advanceRegistrationAdmissionBatch(input: {
    batchId: string
    action: "invoice_sent" | "payment_confirmed"
    requestKey: string
  }): Promise<RegistrationAdmissionBatchMutationResponse> {
    const result = await callRpc<RegistrationAdmissionBatchMutationResponse>("advance_registration_admission_batch", {
      p_batch_id: input.batchId,
      p_action: input.action,
      p_request_key: requireRequestKey(input.requestKey),
    })
    return { ...result, batch: mapBatch(value(result as unknown as Row, "batch") as Row) }
  }

  async function cancelRegistrationAdmissionBatch(input: {
    batchId: string
    resolutions: Array<Record<string, unknown>>
    reason: string
    requestKey: string
  }): Promise<RegistrationAdmissionBatchMutationResponse> {
    const result = await callRpc<RegistrationAdmissionBatchMutationResponse>("cancel_registration_admission_batch", {
      p_batch_id: input.batchId,
      p_resolutions: input.resolutions,
      p_reason: input.reason,
      p_request_key: requireRequestKey(input.requestKey),
    })
    return {
      ...result,
      batch: mapBatch(value(result as unknown as Row, "batch") as Row),
      enrollments: rows(value(result as unknown as Row, "enrollments")).map(mapEnrollment),
    }
  }

  async function completeRegistrationAdmissionBatch(input: {
    batchId: string
    requestKey: string
  }): Promise<RegistrationAdmissionBatchCompletionResponse> {
    const result = await callRpc<RegistrationAdmissionBatchCompletionResponse>("complete_registration_admission_batch", {
      p_batch_id: input.batchId,
      p_request_key: requireRequestKey(input.requestKey),
    })
    const publicClassesCacheRefresh = await invalidatePublicClassesAfterMutation(client, "class")
    return {
      batch: mapBatch(value(result as unknown as Row, "batch") as Row),
      enrollments: rows(value(result as unknown as Row, "enrollments")).map(mapEnrollment),
      publicClassesCacheRefresh,
    }
  }

  async function cancelRegistrationEnrollment(input: {
    enrollmentId: string
    destination: "" | "enrollment_decided" | "waiting" | "not_registered"
    waitingKind: RegistrationWaitingKind
    classId: string
    reason: string
    requestKey: string
  }): Promise<RegistrationEnrollmentMutationResponse> {
    const result = await callRpc<RegistrationEnrollmentMutationResponse>("cancel_registration_enrollment", {
      p_enrollment_id: input.enrollmentId,
      p_destination: input.destination || null,
      p_waiting_kind: input.waitingKind || null,
      p_class_id: normalizeUuid(input.classId),
      p_reason: input.reason,
      p_request_key: requireRequestKey(input.requestKey),
    })
    const publicClassesCacheRefresh = await invalidatePublicClassesAfterMutation(client, "class")
    return {
      ...result,
      enrollment: mapEnrollment(value(result as unknown as Row, "enrollment") as Row),
      track: value(result as unknown as Row, "track")
        ? mapTrack(value(result as unknown as Row, "track") as Row)
        : undefined,
      publicClassesCacheRefresh,
    }
  }

  async function resolveRegistrationMigrationReview(input: {
    taskId: string
    assignments: Array<Record<string, unknown>>
    trackStates: Array<Record<string, unknown>>
    requestKey: string
  }): Promise<RegistrationMigrationReviewResponse> {
    const result = await callRpc<RegistrationMigrationReviewResponse>("resolve_registration_migration_review", {
      p_task_id: input.taskId,
      p_assignments: {
        assignments: input.assignments,
        trackStates: input.trackStates,
      },
      p_request_key: requireRequestKey(input.requestKey),
    })
    return {
      ...result,
      tracks: rows(value(result as unknown as Row, "tracks")).map((row) => mapTrack(row)),
    }
  }

  async function reopenRegistrationTrack(input: {
    trackId: string
    destination: "inquiry" | "consultation_waiting"
    reason: string
    requestKey: string
  }): Promise<RegistrationTrackTransitionResponse> {
    return callRpc<RegistrationTrackTransitionResponse>("reopen_registration_track", {
      p_track_id: input.trackId,
      p_destination: input.destination,
      p_reason: input.reason,
      p_request_key: requireRequestKey(input.requestKey),
    })
  }

  async function setStudentClassRosterMode(input: {
    studentId: string
    classId: string
    nextMode: "enrolled" | "waitlist" | "removed"
    expectedMode: "enrolled" | "waitlist" | "removed"
    memo: string
  }): Promise<StudentClassRosterModeResponse> {
    return callRpc<StudentClassRosterModeResponse>("set_student_class_roster_mode", {
      p_student_id: input.studentId,
      p_class_id: input.classId,
      p_next_mode: input.nextMode,
      p_expected_mode: input.expectedMode,
      p_memo: input.memo,
    })
  }

  return {
    probeRuntime,
    clearCaches,
    createLegacyTrackSummaries,
    loadRegistrationAppointmentCalendarRows,
    loadTrackSummaries,
    loadLegacyCompatibleTrackSummaries,
    loadWorkspaceTrackSummaries,
    loadLegacyCompatibleWorkspaceTrackSummaries,
    loadCaseDetail,
    loadCaseHistory,
    loadWorkspaceOptionData,
    loadLinkedClassLabels,
    loadLinkedTextbooks,
    loadCompletedClassOptions,
    loadAssignedScienceConsultationClassOptions,
    createRegistrationCase,
    createRegistrationCaseWithInitialWorkflow,
    syncRegistrationCaseSubjects,
    saveRegistrationCaseInquiry,
    updateRegistrationCaseCommon,
    routeRegistrationInquiry,
    assignRegistrationTrackDirector,
    saveRegistrationSharedAppointment,
    cancelRegistrationAppointment,
    previewRegistrationAppointmentReminders,
    getRegistrationNotificationJobStatus,
    retryRegistrationNotificationJob,
    startRegistrationLevelTestAttempt,
    completeRegistrationLevelTestAttempt,
    saveRegistrationLevelTestResult,
    closeRegistrationLevelTestTrack,
    completeRegistrationConsultation,
    saveRegistrationConsultationApplication,
    cancelRegistrationConsultationApplication,
    saveRegistrationConsultationDetails,
    saveRegistrationConsultationResult,
    saveRegistrationPhoneConsultation,
    setRegistrationWorkflowStatus,
    setRegistrationAdmissionChecklistItem,
    transitionRegistrationWaiting,
    saveRegistrationWaitingDetails,
    routeRegistrationEnrollmentDecision,
    loadRegistrationEnrollmentStartObservation,
    saveRegistrationEnrollmentRows,
    saveRegistrationEnrollmentDetails,
    listRegistrationLegacySourceIds,
    ensureRegistrationWorkflowNotificationSourceIds,
    claimRegistrationAdmissionMessage,
    reconcileRegistrationAdmissionMessage,
    releaseRegistrationAdmissionMessageRetry,
    markRegistrationAdmissionNoticeSent,
    startRegistrationAdmissionBatch,
    setRegistrationEnrollmentMakeedu,
    advanceRegistrationAdmissionBatch,
    cancelRegistrationAdmissionBatch,
    completeRegistrationAdmissionBatch,
    cancelRegistrationEnrollment,
    resolveRegistrationMigrationReview,
    reopenRegistrationTrack,
    setStudentClassRosterMode,
  }
}
// registration-track-service-factory:end

function mapRegistrationProcessingHeartbeat<Kind extends "worker" | "watchdog">(
  input: unknown,
  kind: Kind,
): { kind: Kind; phase: unknown; createdAt: unknown } | null {
  if (!input || typeof input !== "object") return null
  const row = input as Record<string, unknown>
  if (row.kind !== kind) return null
  return { kind, phase: row.phase, createdAt: row.createdAt }
}

const loadRegistrationNotificationProcessingReadiness =
  createRegistrationNotificationProcessingReadinessLoader<RegistrationNotificationProcessingReadiness>(
    async (token) => {
      const response = await fetch("/api/notifications/operations?view=registration-processing-readiness", {
        method: "GET",
        cache: "no-store",
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!response.ok) throw new Error("registration_notification_processing_readiness_unavailable")
      const payload = await response.json() as Record<string, unknown>
      return {
        registrationRuntimeMarker: "registration_appointment_reminders_runtime_version",
        registrationRuntimeVersion: payload.registrationRuntimeVersion,
        adaptersRuntimeMarker: "notification_workflow_adapters_runtime_version",
        adaptersRuntimeVersion: payload.adaptersRuntimeVersion,
        workerHeartbeat: mapRegistrationProcessingHeartbeat(payload.workerHeartbeat, "worker"),
        watchdogHeartbeat: mapRegistrationProcessingHeartbeat(payload.watchdogHeartbeat, "watchdog"),
      }
    },
  )

export function getRegistrationNotificationProcessingReadiness(
  accessToken: string,
): Promise<RegistrationNotificationProcessingReadiness> {
  return loadRegistrationNotificationProcessingReadiness(accessToken)
}

let registrationTrackMutationCacheInvalidator: (() => void) | null = null

export function setRegistrationTrackMutationCacheInvalidator(
  invalidator: (() => void) | null,
) {
  registrationTrackMutationCacheInvalidator = invalidator
}

const defaultRegistrationTrackService = createRegistrationTrackService(
  supabase as unknown as RegistrationTrackClient,
  {
    probeRuntime: probeRegistrationSubjectTrackRuntime,
    probeIntakeRuntime: probeRegistrationIntakeWorkflowRuntime,
    probeObservationRuntime: probeRegistrationObservationRuntime,
    invalidateRuntimeAfterReadyFailure: invalidateRegistrationSubjectTrackRuntimeAfterReadyFailure,
    invalidatePublicClassesCacheAfterMutation,
    onMutationSuccess: () => registrationTrackMutationCacheInvalidator?.(),
    detailObservation: typeof performance === "undefined" ? undefined : {
      now: () => performance.now(),
      emit: (observations) => console.table(observations),
    },
    performance: typeof performance === "undefined"
      ? undefined
      : {
          mark: (name) => performance.mark(name),
          measure: (name, startMark, endMark) => performance.measure(name, startMark, endMark),
        },
  },
)

export function clearRegistrationTrackServiceCaches() {
  defaultRegistrationTrackService.clearCaches()
}

export function loadRegistrationTrackSummaries(
  taskIds: string[],
  viewerId: string,
  options: { force?: boolean; observationAware: true },
): Promise<RegistrationObservationTrackSummaryLoadResult>
export function loadRegistrationTrackSummaries(
  taskIds: string[],
  viewerId: string,
  options?: { force?: boolean; observationAware?: false },
): Promise<RegistrationTrackSummaryLoadResult>
export function loadRegistrationTrackSummaries(
  taskIds: string[],
  viewerId: string,
  options: { force?: boolean; observationAware?: boolean } = {},
): Promise<RegistrationObservationTrackSummaryLoadResult | RegistrationTrackSummaryLoadResult> {
  const loadOptions = { force: options.force }
  return options.observationAware
    ? defaultRegistrationTrackService.loadTrackSummaries(taskIds, viewerId, loadOptions)
    : defaultRegistrationTrackService.loadLegacyCompatibleTrackSummaries(
        taskIds,
        viewerId,
        loadOptions,
      )
}

export function loadRegistrationWorkspaceTrackSummaries(
  viewerId: string,
  options: { force?: boolean; observationAware: true },
): Promise<RegistrationObservationTrackSummaryLoadResult>
export function loadRegistrationWorkspaceTrackSummaries(
  viewerId: string,
  options?: { force?: boolean; observationAware?: false },
): Promise<RegistrationTrackSummaryLoadResult>
export function loadRegistrationWorkspaceTrackSummaries(
  viewerId: string,
  options: { force?: boolean; observationAware?: boolean } = {},
): Promise<RegistrationObservationTrackSummaryLoadResult | RegistrationTrackSummaryLoadResult> {
  const loadOptions = { force: options.force }
  return options.observationAware
    ? defaultRegistrationTrackService.loadWorkspaceTrackSummaries(viewerId, loadOptions)
    : defaultRegistrationTrackService.loadLegacyCompatibleWorkspaceTrackSummaries(
        viewerId,
        loadOptions,
      )
}

function toObservationAwareTrackSummary(
  track: OpsRegistrationTrackSummary,
): OpsRegistrationObservationTrackSummary {
  return {
    ...track,
    observationAttemptCount: track.observationAttemptCount ?? 0,
    observationCurrentId: track.observationCurrentId ?? null,
    observationCurrentStatus: track.observationCurrentStatus ?? null,
    observationCurrentAppointmentId: track.observationCurrentAppointmentId ?? null,
    observationNearestScheduledAt: track.observationNearestScheduledAt ?? null,
    observationNearestPlace: track.observationNearestPlace ?? null,
    observationNotificationRevision: track.observationNotificationRevision ?? null,
    observationRevision: track.observationRevision ?? null,
    observationFeedbackRevision: track.observationFeedbackRevision ?? null,
    observationSummaryVisible: track.observationSummaryVisible === true,
  }
}

export function toObservationAwareCaseDetail(
  detail: OpsRegistrationCaseDetail,
): OpsRegistrationObservationCaseDetail {
  const sharedDetail = withoutBookingOnlyRegistrationObservationDetail(detail)
  return {
    ...sharedDetail,
    tracks: sharedDetail.tracks.map(toObservationAwareTrackSummary),
  }
}

export function loadRegistrationCaseHistory(
  input: Parameters<typeof defaultRegistrationTrackService.loadCaseHistory>[0],
) {
  return defaultRegistrationTrackService.loadCaseHistory(input)
}

export function loadRegistrationCaseDetail(
  taskId: string,
  viewerId: string,
  options: { force?: boolean; observationAware: true; levelTestRead?: RegistrationLevelTestRead; deferHistory?: boolean },
): Promise<OpsRegistrationObservationCaseDetail>
export function loadRegistrationCaseDetail(
  taskId: string,
  viewerId: string,
  options?: { force?: boolean; observationAware?: false },
): Promise<OpsRegistrationCaseDetail>
export function loadRegistrationCaseDetail(
  taskId: string,
  viewerId: string,
  options: { force?: boolean; observationAware?: boolean; levelTestRead?: RegistrationLevelTestRead; deferHistory?: boolean } = {},
): Promise<OpsRegistrationCaseDetail | OpsRegistrationObservationCaseDetail> {
  const fixture = loadRegistrationSubjectTrackFixtureCase(taskId)
  if (fixture) {
    return fixture.then((detail) => (
      options.observationAware
        ? toObservationAwareCaseDetail(detail)
        : withoutBookingOnlyRegistrationObservationDetail(detail)
    ))
  }
  const loadOptions = { force: options.force }
  return options.observationAware
    ? defaultRegistrationTrackService.loadCaseDetail(taskId, viewerId, {
        ...loadOptions,
        observationAware: true,
        levelTestRead: options.levelTestRead,
        deferHistory: options.deferHistory,
      })
    : defaultRegistrationTrackService.loadCaseDetail(taskId, viewerId, loadOptions)
}

export async function loadRegistrationAppointmentCalendar(
  input: RegistrationAppointmentCalendarLoadInput,
): Promise<RegistrationAppointmentCalendarItem[]> {
  const fixtureRows = loadRegistrationSubjectTrackFixtureAppointmentCalendarRows(input)
  const calendarRows = fixtureRows
    ? await fixtureRows
    : await defaultRegistrationTrackService.loadRegistrationAppointmentCalendarRows(input)
  const buildOptions = {
    observationRuntimeVersion: input.observationRuntimeVersion,
    ...(input.statuses === undefined ? {} : { statuses: input.statuses }),
  }
  return buildRegistrationAppointmentCalendarItems(calendarRows, buildOptions)
}

export function loadRegistrationCompletedClassOptions(
  options: { viewerId: string; force?: boolean; classIds?: readonly string[]; signal?: AbortSignal },
): Promise<OpsClassOption[]> {
  return defaultRegistrationTrackService.loadCompletedClassOptions(options)
}

export const loadRegistrationLinkedClassLabels = defaultRegistrationTrackService.loadLinkedClassLabels
export const loadRegistrationLinkedTextbooks = defaultRegistrationTrackService.loadLinkedTextbooks

export function loadOpsRegistrationWorkspaceOptionData(
  options: { viewerId: string; force?: boolean; omitTextbooks?: boolean },
): Promise<OpsRegistrationWorkspaceOptionData> {
  const fixture = loadRegistrationSubjectTrackFixtureOptionData()
  if (fixture) return fixture
  return defaultRegistrationTrackService.loadWorkspaceOptionData(options)
}

export function loadAssignedScienceConsultationClassOptions(
  options: { viewerId: string; consultationId: string; force?: boolean },
): Promise<OpsClassOption[]> {
  const fixture = loadRegistrationSubjectTrackFixtureScienceConsultationClassOptions()
  if (fixture) return fixture
  return defaultRegistrationTrackService.loadAssignedScienceConsultationClassOptions(options)
}

export function createRegistrationCase(
  input: Parameters<typeof defaultRegistrationTrackService.createRegistrationCase>[0],
): Promise<RegistrationCaseCreateResponse> {
  if (hasRegistrationSubjectTrackFixtureContext()) {
    const error = new Error("샘플 화면에서는 새 등록 정보를 저장할 수 없습니다.") as Error & { code: string }
    error.code = "registration_subject_track_fixture_explicit_client_required"
    return Promise.reject(error)
  }
  return defaultRegistrationTrackService.createRegistrationCase(input)
}

export function createRegistrationCaseWithInitialWorkflow(
  input: RegistrationCaseCreateWithInitialWorkflowInput,
): Promise<RegistrationCaseCreateWithInitialWorkflowResponse> {
  const normalizedInput = normalizeRegistrationInitialLevelTestAppointment(input)
  const fixture = executeRegistrationSubjectTrackFixtureAction<RegistrationCaseCreateWithInitialWorkflowResponse>(
    "createRegistrationCaseWithInitialWorkflow",
    normalizedInput as unknown as Record<string, unknown>,
  )
  if (fixture !== null) return fixture
  return defaultRegistrationTrackService.createRegistrationCaseWithInitialWorkflow(normalizedInput)
}

export function syncRegistrationCaseSubjects(
  input: Parameters<typeof defaultRegistrationTrackService.syncRegistrationCaseSubjects>[0],
): Promise<RegistrationSubjectSyncResponse> {
  const fixture = executeRegistrationSubjectTrackFixtureAction<RegistrationSubjectSyncResponse>("syncRegistrationCaseSubjects", input)
  if (fixture) return fixture
  return defaultRegistrationTrackService.syncRegistrationCaseSubjects(input)
}

export function saveRegistrationCaseInquiry(
  input: Parameters<typeof defaultRegistrationTrackService.saveRegistrationCaseInquiry>[0],
) {
  const fixture = executeRegistrationSubjectTrackFixtureAction<RegistrationCaseInquirySaveResponse>(
    "saveRegistrationCaseInquiry",
    input,
  )
  if (fixture) return fixture
  return defaultRegistrationTrackService.saveRegistrationCaseInquiry(input)
}

export function updateRegistrationCaseCommon(
  input: Parameters<typeof defaultRegistrationTrackService.updateRegistrationCaseCommon>[0],
): Promise<RegistrationCommonUpdateResponse> {
  const fixture = executeRegistrationSubjectTrackFixtureAction<RegistrationCommonUpdateResponse>("updateRegistrationCaseCommon", input)
  if (fixture) return fixture
  return defaultRegistrationTrackService.updateRegistrationCaseCommon(input)
}

export function routeRegistrationInquiry(
  input: Parameters<typeof defaultRegistrationTrackService.routeRegistrationInquiry>[0],
): Promise<RegistrationTrackTransitionResponse> {
  const fixture = executeRegistrationSubjectTrackFixtureAction<RegistrationTrackTransitionResponse>("routeRegistrationInquiry", input)
  if (fixture) return fixture
  return defaultRegistrationTrackService.routeRegistrationInquiry(input)
}

export function assignRegistrationTrackDirector(
  input: Parameters<typeof defaultRegistrationTrackService.assignRegistrationTrackDirector>[0],
): Promise<RegistrationDirectorAssignmentResponse> {
  const fixture = executeRegistrationSubjectTrackFixtureAction<RegistrationDirectorAssignmentResponse>("assignRegistrationTrackDirector", input)
  if (fixture) return fixture
  return defaultRegistrationTrackService.assignRegistrationTrackDirector(input)
}

export function saveRegistrationSharedAppointment(
  input: Parameters<typeof defaultRegistrationTrackService.saveRegistrationSharedAppointment>[0],
): Promise<RegistrationAppointmentMutationResponse> {
  const normalizedInput = normalizeRegistrationSharedAppointmentInput(input)
  const fixture = executeRegistrationSubjectTrackFixtureAction<RegistrationAppointmentMutationResponse>("saveRegistrationSharedAppointment", normalizedInput)
  if (fixture) return fixture
  return defaultRegistrationTrackService.saveRegistrationSharedAppointment(normalizedInput)
}

export function cancelRegistrationAppointment(
  input: Parameters<typeof defaultRegistrationTrackService.cancelRegistrationAppointment>[0],
): Promise<RegistrationAppointmentMutationResponse> {
  const fixture = executeRegistrationSubjectTrackFixtureAction<RegistrationAppointmentMutationResponse>("cancelRegistrationAppointment", input)
  if (fixture) return fixture
  return defaultRegistrationTrackService.cancelRegistrationAppointment(input)
}

export function previewRegistrationAppointmentReminders(
  input: Parameters<typeof defaultRegistrationTrackService.previewRegistrationAppointmentReminders>[0],
): Promise<RegistrationAppointmentReminderPreview[]> {
  if (loadRegistrationSubjectTrackFixtureIntakeRuntimeVersion() !== null) return Promise.resolve([])
  return defaultRegistrationTrackService.previewRegistrationAppointmentReminders(input)
}

export function getRegistrationNotificationJobStatus(
  input: Parameters<typeof defaultRegistrationTrackService.getRegistrationNotificationJobStatus>[0],
): Promise<RegistrationNotificationJobStatus> {
  if (loadRegistrationSubjectTrackFixtureIntakeRuntimeVersion() !== null) {
    return Promise.reject(new Error("registration_notification_processing_fixture_unavailable"))
  }
  return defaultRegistrationTrackService.getRegistrationNotificationJobStatus(input)
}

export function retryRegistrationNotificationJob(
  input: Parameters<typeof defaultRegistrationTrackService.retryRegistrationNotificationJob>[0],
): Promise<RegistrationNotificationJobStatus> {
  if (loadRegistrationSubjectTrackFixtureIntakeRuntimeVersion() !== null) {
    return Promise.reject(new Error("registration_notification_processing_fixture_unavailable"))
  }
  return defaultRegistrationTrackService.retryRegistrationNotificationJob(input)
}

export function startRegistrationLevelTestAttempt(
  input: Parameters<typeof defaultRegistrationTrackService.startRegistrationLevelTestAttempt>[0],
): Promise<RegistrationLevelTestMutationResponse> {
  const fixture = executeRegistrationSubjectTrackFixtureAction<RegistrationLevelTestMutationResponse>("startRegistrationLevelTestAttempt", input)
  if (fixture) return fixture
  return defaultRegistrationTrackService.startRegistrationLevelTestAttempt(input)
}

export function completeRegistrationLevelTestAttempt(
  input: Parameters<typeof defaultRegistrationTrackService.completeRegistrationLevelTestAttempt>[0],
): Promise<RegistrationLevelTestMutationResponse> {
  const fixture = executeRegistrationSubjectTrackFixtureAction<RegistrationLevelTestMutationResponse>("completeRegistrationLevelTestAttempt", input)
  if (fixture) return fixture
  return defaultRegistrationTrackService.completeRegistrationLevelTestAttempt(input)
}

export function saveRegistrationLevelTestResult(
  input: Parameters<typeof defaultRegistrationTrackService.saveRegistrationLevelTestResult>[0],
): Promise<RegistrationLevelTestResultSaveResponse> {
  const fixture = executeRegistrationSubjectTrackFixtureAction<RegistrationLevelTestResultSaveResponse>("saveRegistrationLevelTestResult", input)
  if (fixture) return fixture
  return defaultRegistrationTrackService.saveRegistrationLevelTestResult(input)
}

export function closeRegistrationLevelTestTrack(
  input: Parameters<typeof defaultRegistrationTrackService.closeRegistrationLevelTestTrack>[0],
): Promise<RegistrationTrackTransitionResponse> {
  const fixture = executeRegistrationSubjectTrackFixtureAction<RegistrationTrackTransitionResponse>("closeRegistrationLevelTestTrack", input)
  if (fixture) return fixture
  return defaultRegistrationTrackService.closeRegistrationLevelTestTrack(input)
}

export function completeRegistrationConsultation(
  input: Parameters<typeof defaultRegistrationTrackService.completeRegistrationConsultation>[0],
): Promise<RegistrationConsultationCompletionResponse> {
  const fixture = executeRegistrationSubjectTrackFixtureAction<RegistrationConsultationCompletionResponse>("completeRegistrationConsultation", input)
  if (fixture) return fixture
  return defaultRegistrationTrackService.completeRegistrationConsultation(input)
}

export function cancelRegistrationConsultationApplication(
  input: Parameters<typeof defaultRegistrationTrackService.cancelRegistrationConsultationApplication>[0],
) {
  const fixture = executeRegistrationSubjectTrackFixtureAction<OpsRegistrationConsultation>("cancelRegistrationConsultationApplication", input)
  if (fixture) return fixture
  return defaultRegistrationTrackService.cancelRegistrationConsultationApplication(input)
}

export function saveRegistrationConsultationApplication(
  input: Parameters<typeof defaultRegistrationTrackService.saveRegistrationConsultationApplication>[0],
) {
  const fixture = executeRegistrationSubjectTrackFixtureAction<RegistrationConsultationApplicationResult>("saveRegistrationConsultationApplication", input)
  if (fixture) return fixture
  return defaultRegistrationTrackService.saveRegistrationConsultationApplication(input)
}

export function saveRegistrationConsultationDetails(
  input: Parameters<typeof defaultRegistrationTrackService.saveRegistrationConsultationDetails>[0],
): Promise<RegistrationConsultationDetailsSaveResponse> {
  const fixture = executeRegistrationSubjectTrackFixtureAction<RegistrationConsultationDetailsSaveResponse>("saveRegistrationConsultationDetails", input)
  if (fixture) return fixture
  return defaultRegistrationTrackService.saveRegistrationConsultationDetails(input)
}

export function saveRegistrationConsultationResult(
  input: Parameters<typeof defaultRegistrationTrackService.saveRegistrationConsultationResult>[0],
) {
  const fixture = executeRegistrationSubjectTrackFixtureAction<Awaited<ReturnType<typeof defaultRegistrationTrackService.saveRegistrationConsultationResult>>>(
    "saveRegistrationConsultationResult", input,
  )
  if (fixture) return fixture
  return defaultRegistrationTrackService.saveRegistrationConsultationResult(input)
}

export function saveRegistrationPhoneConsultation(
  input: Parameters<typeof defaultRegistrationTrackService.saveRegistrationPhoneConsultation>[0],
): Promise<OpsRegistrationConsultation> {
  const fixture = executeRegistrationSubjectTrackFixtureAction<OpsRegistrationConsultation>("saveRegistrationPhoneConsultation", input)
  if (fixture) return fixture
  return defaultRegistrationTrackService.saveRegistrationPhoneConsultation(input)
}

export function setRegistrationWorkflowStatus(
  input: Parameters<typeof defaultRegistrationTrackService.setRegistrationWorkflowStatus>[0],
): Promise<RegistrationWorkflowStatusMutationResponse> {
  const fixture = executeRegistrationSubjectTrackFixtureAction<RegistrationWorkflowStatusMutationResponse>("setRegistrationWorkflowStatus", input)
  if (fixture) return fixture
  return defaultRegistrationTrackService.setRegistrationWorkflowStatus(input)
}

export function transitionRegistrationWaiting(
  input: Parameters<typeof defaultRegistrationTrackService.transitionRegistrationWaiting>[0],
): Promise<RegistrationTrackTransitionResponse> {
  const fixture = executeRegistrationSubjectTrackFixtureAction<RegistrationTrackTransitionResponse>("transitionRegistrationWaiting", input)
  if (fixture) return fixture
  return defaultRegistrationTrackService.transitionRegistrationWaiting(input)
}

export function saveRegistrationWaitingDetails(
  input: Parameters<typeof defaultRegistrationTrackService.saveRegistrationWaitingDetails>[0],
): Promise<RegistrationWaitingDetailsSaveResponse> {
  const fixture = executeRegistrationSubjectTrackFixtureAction<RegistrationWaitingDetailsSaveResponse>("saveRegistrationWaitingDetails", input)
  if (fixture) return fixture
  return defaultRegistrationTrackService.saveRegistrationWaitingDetails(input)
}

export function routeRegistrationEnrollmentDecision(
  input: Parameters<typeof defaultRegistrationTrackService.routeRegistrationEnrollmentDecision>[0],
): Promise<RegistrationTrackTransitionResponse> {
  const fixture = executeRegistrationSubjectTrackFixtureAction<RegistrationTrackTransitionResponse>("routeRegistrationEnrollmentDecision", input)
  if (fixture) return fixture
  return defaultRegistrationTrackService.routeRegistrationEnrollmentDecision(input)
}

export function loadRegistrationEnrollmentStartObservation(
  input: Parameters<typeof defaultRegistrationTrackService.loadRegistrationEnrollmentStartObservation>[0],
): Promise<RegistrationObservationFeedbackDetail | null> {
  return defaultRegistrationTrackService.loadRegistrationEnrollmentStartObservation(input)
}

export function saveRegistrationEnrollmentRows(
  input: Parameters<typeof defaultRegistrationTrackService.saveRegistrationEnrollmentRows>[0],
): Promise<RegistrationEnrollmentRowsSaveResponse> {
  const fixture = executeRegistrationSubjectTrackFixtureAction<RegistrationEnrollmentRowsSaveResponse>("saveRegistrationEnrollmentRows", input)
  if (fixture) return fixture
  return defaultRegistrationTrackService.saveRegistrationEnrollmentRows(input)
}

export function saveRegistrationEnrollmentDetails(
  input: Parameters<typeof defaultRegistrationTrackService.saveRegistrationEnrollmentDetails>[0],
) {
  const fixture = executeRegistrationSubjectTrackFixtureAction<Awaited<ReturnType<typeof defaultRegistrationTrackService.saveRegistrationEnrollmentDetails>>>("saveRegistrationEnrollmentDetails", input)
  if (fixture) return fixture
  return defaultRegistrationTrackService.saveRegistrationEnrollmentDetails(input)
}

export function claimRegistrationAdmissionMessage(
  input: Parameters<typeof defaultRegistrationTrackService.claimRegistrationAdmissionMessage>[0],
): Promise<RegistrationAdmissionMessageClaimResponse> {
  return defaultRegistrationTrackService.claimRegistrationAdmissionMessage(input)
}

export function loadRegistrationLegacyNotificationSourceIds(taskId: string): Promise<string[]> {
  return defaultRegistrationTrackService.listRegistrationLegacySourceIds(taskId)
}

export function ensureRegistrationWorkflowNotificationSourceIds(
  input: Parameters<typeof defaultRegistrationTrackService.ensureRegistrationWorkflowNotificationSourceIds>[0],
): Promise<string[]> {
  return defaultRegistrationTrackService.ensureRegistrationWorkflowNotificationSourceIds(input)
}

export function reconcileRegistrationAdmissionMessage(
  input: Parameters<typeof defaultRegistrationTrackService.reconcileRegistrationAdmissionMessage>[0],
): Promise<RegistrationAdmissionMessageReconciliationResponse> {
  return defaultRegistrationTrackService.reconcileRegistrationAdmissionMessage(input)
}

export function releaseRegistrationAdmissionMessageRetry(
  input: Parameters<typeof defaultRegistrationTrackService.releaseRegistrationAdmissionMessageRetry>[0],
): Promise<RegistrationAdmissionMessageReleaseResponse> {
  return defaultRegistrationTrackService.releaseRegistrationAdmissionMessageRetry(input)
}

export function markRegistrationAdmissionNoticeSent(
  input: Parameters<typeof defaultRegistrationTrackService.markRegistrationAdmissionNoticeSent>[0],
): Promise<RegistrationAdmissionMarkResponse> {
  return defaultRegistrationTrackService.markRegistrationAdmissionNoticeSent(input)
}

export function startRegistrationAdmissionBatch(
  input: Parameters<typeof defaultRegistrationTrackService.startRegistrationAdmissionBatch>[0],
): Promise<RegistrationAdmissionBatchMutationResponse> {
  const fixture = executeRegistrationSubjectTrackFixtureAction<RegistrationAdmissionBatchMutationResponse>("startRegistrationAdmissionBatch", input)
  if (fixture) return fixture
  return defaultRegistrationTrackService.startRegistrationAdmissionBatch(input)
}

export function setRegistrationAdmissionChecklistItem(
  input: Parameters<typeof defaultRegistrationTrackService.setRegistrationAdmissionChecklistItem>[0],
): Promise<RegistrationAdmissionChecklistMutationResponse> {
  const fixture = executeRegistrationSubjectTrackFixtureAction<RegistrationAdmissionChecklistMutationResponse>(
    "setRegistrationAdmissionChecklistItem",
    input,
  )
  if (fixture) return fixture
  return defaultRegistrationTrackService.setRegistrationAdmissionChecklistItem(input)
}

export function setRegistrationEnrollmentMakeedu(
  input: Parameters<typeof defaultRegistrationTrackService.setRegistrationEnrollmentMakeedu>[0],
): Promise<RegistrationEnrollmentMutationResponse> {
  const fixture = executeRegistrationSubjectTrackFixtureAction<RegistrationEnrollmentMutationResponse>("setRegistrationEnrollmentMakeedu", input)
  if (fixture) return fixture
  return defaultRegistrationTrackService.setRegistrationEnrollmentMakeedu(input)
}

export function advanceRegistrationAdmissionBatch(
  input: Parameters<typeof defaultRegistrationTrackService.advanceRegistrationAdmissionBatch>[0],
): Promise<RegistrationAdmissionBatchMutationResponse> {
  const fixture = executeRegistrationSubjectTrackFixtureAction<RegistrationAdmissionBatchMutationResponse>("advanceRegistrationAdmissionBatch", input)
  if (fixture) return fixture
  return defaultRegistrationTrackService.advanceRegistrationAdmissionBatch(input)
}

export function cancelRegistrationAdmissionBatch(
  input: Parameters<typeof defaultRegistrationTrackService.cancelRegistrationAdmissionBatch>[0],
): Promise<RegistrationAdmissionBatchMutationResponse> {
  const fixture = executeRegistrationSubjectTrackFixtureAction<RegistrationAdmissionBatchMutationResponse>("cancelRegistrationAdmissionBatch", input)
  if (fixture) return fixture
  return defaultRegistrationTrackService.cancelRegistrationAdmissionBatch(input)
}

export function completeRegistrationAdmissionBatch(
  input: Parameters<typeof defaultRegistrationTrackService.completeRegistrationAdmissionBatch>[0],
): Promise<RegistrationAdmissionBatchCompletionResponse> {
  const fixture = executeRegistrationSubjectTrackFixtureAction<RegistrationAdmissionBatchCompletionResponse>("completeRegistrationAdmissionBatch", input)
  if (fixture) return fixture
  return defaultRegistrationTrackService.completeRegistrationAdmissionBatch(input)
}

export function cancelRegistrationEnrollment(
  input: Parameters<typeof defaultRegistrationTrackService.cancelRegistrationEnrollment>[0],
): Promise<RegistrationEnrollmentMutationResponse> {
  const fixture = executeRegistrationSubjectTrackFixtureAction<RegistrationEnrollmentMutationResponse>("cancelRegistrationEnrollment", input)
  if (fixture) return fixture
  return defaultRegistrationTrackService.cancelRegistrationEnrollment(input)
}

export function resolveRegistrationMigrationReview(
  input: Parameters<typeof defaultRegistrationTrackService.resolveRegistrationMigrationReview>[0],
): Promise<RegistrationMigrationReviewResponse> {
  const fixture = executeRegistrationSubjectTrackFixtureAction<RegistrationMigrationReviewResponse>("resolveRegistrationMigrationReview", input)
  if (fixture) return fixture
  return defaultRegistrationTrackService.resolveRegistrationMigrationReview(input)
}

export function reopenRegistrationTrack(
  input: Parameters<typeof defaultRegistrationTrackService.reopenRegistrationTrack>[0],
): Promise<RegistrationTrackTransitionResponse> {
  const fixture = executeRegistrationSubjectTrackFixtureAction<RegistrationTrackTransitionResponse>("reopenRegistrationTrack", input)
  if (fixture) return fixture
  return defaultRegistrationTrackService.reopenRegistrationTrack(input)
}

export function setStudentClassRosterMode(
  input: Parameters<typeof defaultRegistrationTrackService.setStudentClassRosterMode>[0],
): Promise<StudentClassRosterModeResponse> {
  return defaultRegistrationTrackService.setStudentClassRosterMode(input)
}
