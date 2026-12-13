import {
  getAllowedRegistrationTrackActions,
  type RegistrationTrackAction,
} from "./registration-track-model.js"
import { getRegistrationWorkflowStatusFromLegacyTrack, getRegistrationWorkflowTabLabel } from "./registration-workflow-status.js"
import type { RegistrationInitialWorkflowDraft } from "./registration-intake-workflow"
import type {
  OpsRegistrationAdmissionBatch,
  OpsRegistrationAppointment,
  OpsRegistrationConsultation,
  OpsRegistrationLevelTest,
  OpsRegistrationObservationTrackSummary,
  OpsRegistrationWorkflowStatus,
  RegistrationSubject,
} from "./registration-track-service"

const REGISTRATION_WORKSPACE_WORKFLOW_STATUS_SET = new Set<string>([
  "inquiry",
  "level_test_requested",
  "level_test_completed",
  "consultation_requested",
  "consultation_completed",
  "waiting_current_class",
  "waiting_new_class",
  "waiting_next_opening",
  "observation_booking_pending",
  "observation_requested",
  "enrollment_requested",
  "payment_in_progress",
  "registered",
  "not_registered",
  "inquiry_only",
] satisfies readonly OpsRegistrationWorkflowStatus[])

export function resolveRegistrationWorkspaceWorkflowStatus(input: Pick<
  OpsRegistrationObservationTrackSummary,
  "workflowStatus" | "observationReturnWorkflowStatus"
> & Partial<Pick<
  OpsRegistrationObservationTrackSummary,
  "status" | "waitingKind"
>>): OpsRegistrationWorkflowStatus {
  if (REGISTRATION_WORKSPACE_WORKFLOW_STATUS_SET.has(input.workflowStatus)) {
    return input.workflowStatus as OpsRegistrationWorkflowStatus
  }
  const returnStatus = input.observationReturnWorkflowStatus || ""
  if (REGISTRATION_WORKSPACE_WORKFLOW_STATUS_SET.has(returnStatus)) {
    return returnStatus as OpsRegistrationWorkflowStatus
  }
  return getRegistrationWorkflowStatusFromLegacyTrack(input) as OpsRegistrationWorkflowStatus
}

export function canManageRegistrationObservationTrack(input: {
  viewerId: string | null
  viewerRole: string | null
  directorProfileId: string | null
}) {
  return input.viewerRole === "admin"
    || input.viewerRole === "staff"
}

export function resolveRegistrationApplicationFocusPanelId(input: {
  focusTrackId: string | null
  activeTrackId: string | null
  observationFocusAvailable: boolean
  genericFocusPanelId: string | null
}) {
  if (!input.focusTrackId || input.focusTrackId !== input.activeTrackId) return null
  if (input.observationFocusAvailable) return "registration-application-observation"
  return input.genericFocusPanelId
}

export function getRegistrationObservationRefreshPlan(input: {
  savedTaskId: string
  savedTrackId: string
  activeTaskId: string | null
  activeTrackId: string | null
}): { loadManagerDetail: boolean; preferredTrackId: string | undefined } {
  const ownsSelection = input.savedTaskId === input.activeTaskId
    && input.savedTrackId === input.activeTrackId
  return {
    loadManagerDetail: ownsSelection,
    preferredTrackId: ownsSelection ? input.savedTrackId : undefined,
  }
}

export const REGISTRATION_APPLICATION_SECTION_ORDER = [
  "inquiry",
  "level_test",
  "consultation",
  "placement",
  "observation",
  "admission",
  "history",
] as const

export type RegistrationApplicationSectionKey =
  (typeof REGISTRATION_APPLICATION_SECTION_ORDER)[number]

export const REGISTRATION_APPLICATION_BODY_SECTION_ORDER = [
  "inquiry",
  "level_test",
  "consultation",
  "placement",
  "observation",
  "admission",
] as const satisfies readonly RegistrationApplicationSectionKey[]

export type RegistrationApplicationBodySectionKey =
  (typeof REGISTRATION_APPLICATION_BODY_SECTION_ORDER)[number]

export type RegistrationApplicationDirtyKey =
  `${RegistrationApplicationSectionKey}:${string}`

export type RegistrationEnrollmentDirtyScope =
  | { kind: "rows" }
  | { kind: "cancellation"; enrollmentId: string }

export type RegistrationApplicationSectionState = {
  current: boolean
  editable: boolean
  lockReason: string
  upcoming: boolean
}

export type RegistrationCreateCatalogStatus = "ready" | "loading" | "partial" | "error"

export type RegistrationSaveActionPresentation = {
  disabled: boolean
  emphasis: "muted" | "primary"
  label: string
}

export type RegistrationConsultationMode = "phone" | "visit"

export function isRegistrationWaitingMessageSourceComplete(
  track: Pick<
    OpsRegistrationObservationTrackSummary,
    "workflowStatus" | "waitingDetailKind" | "waitingDetailClassId"
  >,
) {
  if (!track.waitingDetailKind) return false
  return (
    (track.workflowStatus === "waiting_current_class"
      && track.waitingDetailKind === "current_class"
      && Boolean(track.waitingDetailClassId))
    || (track.workflowStatus === "waiting_new_class"
      && track.waitingDetailKind === "current_term_opening")
    || (track.workflowStatus === "waiting_next_opening"
      && track.waitingDetailKind === "next_term_opening")
  )
}

export function getRegistrationConsultationModeDraft(input: {
  draftMode: RegistrationConsultationMode | null
  savedMode: RegistrationConsultationMode
}): {
  mode: RegistrationConsultationMode
  savedMode: RegistrationConsultationMode
  dirty: boolean
  phoneDisabled: boolean
} {
  const savedMode = input.savedMode
  const mode = input.draftMode || savedMode
  return {
    mode,
    savedMode,
    dirty: mode !== savedMode,
    phoneDisabled: false,
  }
}

export function getRegistrationSaveActionPresentation(input: {
  dirty: boolean
  saving?: boolean
  blocked?: boolean
  actionLabel: string
  cleanLabel?: string
}): RegistrationSaveActionPresentation {
  const saving = Boolean(input.saving)
  const dirty = Boolean(input.dirty)
  return {
    disabled: saving || Boolean(input.blocked) || !dirty,
    emphasis: saving || dirty ? "primary" : "muted",
    label: saving
      ? "저장 중"
      : dirty
        ? input.actionLabel
        : input.cleanLabel || "저장됨",
  }
}

export function resolveRegistrationActiveTrackId(
  tracks: readonly Pick<OpsRegistrationObservationTrackSummary, "id">[],
  requestedTrackId: string | null,
): string | null {
  return tracks.some((track) => track.id === requestedTrackId)
    ? requestedTrackId
    : tracks[0]?.id || null
}

export function resolveRegistrationCreateCatalogStatus(input: {
  loading: boolean
  error: string
  directorCatalogStatus: "authoritative" | "partial" | "error" | null | undefined
}): RegistrationCreateCatalogStatus {
  if (input.loading) return "loading"
  if (input.error || input.directorCatalogStatus === "error") return "error"
  if (input.directorCatalogStatus === "authoritative") return "ready"
  if (input.directorCatalogStatus === "partial") return "partial"
  return "loading"
}

/** Keep inquiry writable while the optional consultation catalog resolves. */
export function getRegistrationCreateCatalogState(input: {
  status: RegistrationCreateCatalogStatus
  error: string
}) {
  if (input.status === "ready") {
    return {
      status: input.status,
      inquiryEditable: true,
      catalogControlsDisabled: false,
      showLocalStatus: false,
      showLocalRetry: false,
      lockReason: "",
    }
  }
  if (input.status === "error") {
    return {
      status: input.status,
      inquiryEditable: true,
      catalogControlsDisabled: true,
      showLocalStatus: true,
      showLocalRetry: true,
      lockReason: input.error || "선택 정보를 불러오지 못했습니다.",
    }
  }
  if (input.status === "partial") {
    return {
      status: input.status,
      inquiryEditable: true,
      catalogControlsDisabled: true,
      showLocalStatus: true,
      showLocalRetry: true,
      lockReason: "상담 책임자 선택 정보를 일부만 불러왔습니다. 다시 불러오세요.",
    }
  }
  return {
    status: input.status,
    inquiryEditable: true,
    catalogControlsDisabled: true,
    showLocalStatus: true,
    showLocalRetry: false,
    lockReason: "상담 책임자 선택 정보를 불러오는 중입니다",
  }
}

export type RegistrationApplicationTrackSectionState =
  RegistrationApplicationSectionState & {
    actions: readonly RegistrationTrackAction[]
  }

export const REGISTRATION_ACTION_SECTION = {
  schedule_level_test: "level_test",
  route_consultation: "consultation",
  route_waiting: "placement",
  close_inquiry: "inquiry",
  resolve_migration_review: "inquiry",
  start_level_test: "level_test",
  record_level_test_result: "level_test",
  cancel_level_test: "level_test",
  complete_phone_consultation: "consultation",
  schedule_visit: "consultation",
  complete_visit_consultation: "consultation",
  cancel_visit: "consultation",
  change_waiting_kind: "placement",
  record_retest_required: "placement",
  move_to_enrollment: "placement",
  close_not_registered: "placement",
  start_enrollment_processing: "placement",
  complete_enrollment: "admission",
  cancel_admission_batch: "admission",
  start_add_class: "placement",
  cancel_enrollment: "placement",
  reopen_track: "inquiry",
} as const satisfies Record<
  RegistrationTrackAction,
  RegistrationApplicationSectionKey
>

const CURRENT_SECTION_BY_STATUS: Record<
  OpsRegistrationObservationTrackSummary["status"],
  RegistrationApplicationBodySectionKey
> = {
  inquiry: "inquiry",
  migration_review: "inquiry",
  level_test_scheduled: "level_test",
  level_test_in_progress: "level_test",
  consultation_waiting: "consultation",
  visit_consultation_scheduled: "consultation",
  waiting: "placement",
  enrollment_decided: "placement",
  enrollment_processing: "admission",
  registered: "placement",
  not_registered: "placement",
  inquiry_closed: "inquiry",
}

export type RegistrationApplicationProgressState =
  | "reached"
  | "current"
  | "upcoming"
  | "complete"
  | "terminal"
  | "skipped"

export type RegistrationApplicationProgressKey =
  | "inquiry"
  | "level_test"
  | "consultation"
  | "waiting"
  | "observation"
  | "registration"
  | "admission"

const REGISTRATION_APPLICATION_PROGRESS_ORDER: RegistrationApplicationProgressKey[] = [
  "inquiry",
  "level_test",
  "consultation",
  "waiting",
  "observation",
  "registration",
  "admission",
]

export type RegistrationApplicationProgressStep = {
  key: RegistrationApplicationProgressKey
  label: string
  state: RegistrationApplicationProgressState
}

// Preserve the business-state calculation order below; only the visible
// navigation follows the order of the registration list.
const REGISTRATION_APPLICATION_VISUAL_ORDER: RegistrationApplicationProgressKey[] = [
  "inquiry", "level_test", "consultation", "waiting", "observation", "registration", "admission",
]

const WORKFLOW_STATUS_PROGRESS_SECTION: Record<
  OpsRegistrationObservationTrackSummary["workflowStatus"],
  RegistrationApplicationProgressKey
> = {
  inquiry: "inquiry",
  inquiry_only: "inquiry",
  level_test_requested: "level_test",
  level_test_completed: "level_test",
  consultation_requested: "consultation",
  consultation_completed: "consultation",
  waiting_current_class: "waiting",
  waiting_new_class: "waiting",
  waiting_next_opening: "waiting",
  observation_booking_pending: "observation",
  observation_requested: "observation",
  observation_feedback_pending: "observation",
  observation_completed: "observation",
  enrollment_requested: "registration",
  payment_in_progress: "admission",
  registered: "admission",
  not_registered: "registration",
}

const WORKFLOW_STATUS_APPLICATION_SECTION: Record<
  OpsRegistrationObservationTrackSummary["workflowStatus"],
  RegistrationApplicationBodySectionKey
> = {
  inquiry: "inquiry",
  inquiry_only: "inquiry",
  level_test_requested: "level_test",
  level_test_completed: "level_test",
  consultation_requested: "consultation",
  consultation_completed: "consultation",
  waiting_current_class: "placement",
  waiting_new_class: "placement",
  waiting_next_opening: "placement",
  observation_booking_pending: "observation",
  observation_requested: "observation",
  observation_feedback_pending: "observation",
  observation_completed: "observation",
  enrollment_requested: "placement",
  payment_in_progress: "admission",
  registered: "admission",
  not_registered: "placement",
}

function isKnownWorkflowStatus(
  value: OpsRegistrationObservationTrackSummary["workflowStatus"] | undefined,
): value is OpsRegistrationObservationTrackSummary["workflowStatus"] {
  return Boolean(value && value in WORKFLOW_STATUS_PROGRESS_SECTION)
}

export function getRegistrationApplicationProgress(
  status: OpsRegistrationObservationTrackSummary["status"],
  waitingKind: OpsRegistrationObservationTrackSummary["waitingKind"] = "",
  workflowStatus?: OpsRegistrationObservationTrackSummary["workflowStatus"],
  consultationCompleted = false,
): RegistrationApplicationProgressStep[] {
  const hasWorkflowStatus = isKnownWorkflowStatus(workflowStatus)
  const isRegistered = hasWorkflowStatus ? workflowStatus === "registered" : status === "registered"
  const effective = hasWorkflowStatus ? workflowStatus : getRegistrationWorkflowStatusFromLegacyTrack({ status, waitingKind })
  const labels: Record<RegistrationApplicationProgressKey, string> = {
    inquiry: getRegistrationWorkflowTabLabel(effective === "inquiry_only" ? effective : "inquiry"),
    level_test: getRegistrationWorkflowTabLabel("level_test_requested"),
    consultation: getRegistrationWorkflowTabLabel(effective === "consultation_completed"
      || (effective !== "consultation_requested" && consultationCompleted) ? "consultation_completed" : "consultation_requested"),
    observation: getRegistrationWorkflowTabLabel("observation_requested"),
    waiting: getRegistrationWorkflowTabLabel(effective === "waiting_current_class"
      || (!["waiting_new_class", "waiting_next_opening"].includes(effective) && waitingKind === "current_class")
      ? "waiting_current_class" : "waiting_new_class"),
    registration: getRegistrationWorkflowTabLabel(effective === "not_registered" ? effective : "enrollment_requested"),
    admission: getRegistrationWorkflowTabLabel(effective === "registered" ? effective : "payment_in_progress"),
  }

  if (isRegistered) {
    return REGISTRATION_APPLICATION_VISUAL_ORDER.map((key) => ({
      key,
      label: labels[key],
      state: (key === "waiting" && !waitingKind) || key === "observation" ? "skipped" : "complete",
    }))
  }

  const currentSection: RegistrationApplicationProgressKey = workflowStatus?.startsWith("observation_")
    ? "observation"
    : hasWorkflowStatus
      ? WORKFLOW_STATUS_PROGRESS_SECTION[workflowStatus]
      : status === "waiting"
        ? "waiting"
        : ["enrollment_decided", "not_registered"].includes(status)
          ? "registration"
          : status === "enrollment_processing"
            ? "admission"
            : CURRENT_SECTION_BY_STATUS[status] as Exclude<RegistrationApplicationProgressKey, "waiting" | "registration">
  const currentIndex = REGISTRATION_APPLICATION_PROGRESS_ORDER.indexOf(currentSection)
  const terminal = hasWorkflowStatus
    ? workflowStatus === "not_registered" || workflowStatus === "inquiry_only"
    : status === "not_registered" || status === "inquiry_closed"
  const inObservation = hasWorkflowStatus && workflowStatus.startsWith("observation_")

  return REGISTRATION_APPLICATION_VISUAL_ORDER.map((key) => {
    const index = REGISTRATION_APPLICATION_PROGRESS_ORDER.indexOf(key)
    return {
      key,
      label: labels[key],
      state: (key === "waiting" && index < currentIndex && !waitingKind)
        || (key === "observation" && index < currentIndex && !inObservation)
        ? "skipped"
        : index === currentIndex
          ? terminal ? "terminal" : "current"
          : index < currentIndex ? "reached" : "upcoming",
    }
  })
}

function getActionSection(
  status: OpsRegistrationObservationTrackSummary["status"],
  action: RegistrationTrackAction,
): RegistrationApplicationSectionKey {
  if (action === "reopen_track" && status === "not_registered") return "placement"
  return REGISTRATION_ACTION_SECTION[action]
}

function getTrackLockReason(input: {
  section: RegistrationApplicationSectionKey
  currentSection: RegistrationApplicationSectionKey
  canManage: boolean
  canCompleteConsultation: boolean
  hasAllowedAction: boolean
}) {
  if (input.section === "history") return "자동으로 기록되는 읽기 전용 이력입니다"
  if (input.canManage) return ""
  if (input.section === "consultation" && input.canCompleteConsultation) return ""
  return "이 작업을 수정할 권한이 없습니다"
}

export function getRegistrationApplicationTrackState(input: {
  track: OpsRegistrationObservationTrackSummary
  canManage: boolean
  canCompleteConsultation: boolean
}): {
  trackId: string
  subject: RegistrationSubject
  currentSection: RegistrationApplicationSectionKey
  sections: Record<
    RegistrationApplicationSectionKey,
    RegistrationApplicationTrackSectionState
  >
} {
  const explicitWorkflowStatus = isKnownWorkflowStatus(input.track.workflowStatus)
    ? input.track.workflowStatus
    : null
  const currentSection = explicitWorkflowStatus
    ? WORKFLOW_STATUS_APPLICATION_SECTION[explicitWorkflowStatus]
    : CURRENT_SECTION_BY_STATUS[input.track.status]
  const actionsBySection: Record<
    RegistrationApplicationSectionKey,
    RegistrationTrackAction[]
  > = {
    inquiry: [],
    level_test: [],
    consultation: [],
    placement: [],
    observation: [],
    admission: [],
    history: [],
  }

  for (const action of getAllowedRegistrationTrackActions(input.track.status)) {
    actionsBySection[getActionSection(input.track.status, action)].push(action)
  }

  const sections = {} as Record<
    RegistrationApplicationSectionKey,
    RegistrationApplicationTrackSectionState
  >
  for (const section of REGISTRATION_APPLICATION_SECTION_ORDER) {
    const lockReason = getTrackLockReason({
      section,
      currentSection,
      canManage: input.canManage,
      canCompleteConsultation: input.canCompleteConsultation,
      hasAllowedAction: actionsBySection[section].length > 0,
    })
    sections[section] = {
      current: section === currentSection,
      editable: lockReason === "",
      lockReason,
      upcoming: section !== "history" && input.track.status !== "registered" && (
        REGISTRATION_APPLICATION_BODY_SECTION_ORDER.indexOf(section as RegistrationApplicationBodySectionKey)
        > REGISTRATION_APPLICATION_BODY_SECTION_ORDER.indexOf(currentSection)
      ),
      actions: actionsBySection[section],
    }
  }

  return {
    trackId: input.track.id,
    subject: input.track.subject,
    currentSection,
    sections,
  }
}

export type RegistrationApplicationAppointmentActionPlan = {
  appointmentId: string
  kind: OpsRegistrationAppointment["kind"]
  status: OpsRegistrationAppointment["status"]
  ownerTrackId: string
  participantTrackIds: string[]
  participantSubjects: RegistrationSubject[]
}

export function getRegistrationApplicationAppointmentActionPlans(input: {
  tracks: readonly Pick<OpsRegistrationObservationTrackSummary, "id" | "subject">[]
  appointments: readonly Pick<OpsRegistrationAppointment, "id" | "kind" | "status">[]
  levelTests: readonly Pick<OpsRegistrationLevelTest, "appointmentId" | "trackId" | "status">[]
  consultations: readonly Pick<OpsRegistrationConsultation, "appointmentId" | "trackId" | "mode" | "status">[]
  actionableTrackIds?: readonly string[]
}): RegistrationApplicationAppointmentActionPlan[] {
  const actionableTrackIds = new Set(input.actionableTrackIds || [])
  return input.appointments.flatMap((appointment) => {
    if (appointment.status === "canceled") return []
    const participantIds = new Set(appointment.kind === "level_test"
      ? input.levelTests
        .filter((activity) => activity.appointmentId === appointment.id && activity.status !== "canceled")
        .map((activity) => activity.trackId)
      : input.consultations
        .filter((activity) => (
          activity.appointmentId === appointment.id
          && activity.mode === "visit"
          && activity.status === "scheduled"
        ))
        .map((activity) => activity.trackId))
    const participants = input.tracks.filter((track) => participantIds.has(track.id))
    if (participants.length === 0) return []
    const owner = participants.find((track) => actionableTrackIds.has(track.id)) || participants[0]
    return [{
      appointmentId: appointment.id,
      kind: appointment.kind,
      status: appointment.status,
      ownerTrackId: owner.id,
      participantTrackIds: participants.map((track) => track.id),
      participantSubjects: participants.map((track) => track.subject),
    }]
  })
}

export function resolveRegistrationAppointmentEditorSeedTrackIds(
  plans: readonly Pick<RegistrationApplicationAppointmentActionPlan, "appointmentId" | "participantTrackIds">[],
  appointmentId: string | null,
  initialTrackId: string | null,
): string[] {
  if (appointmentId) {
    return [...(plans.find((plan) => plan.appointmentId === appointmentId)?.participantTrackIds || [])]
  }
  return initialTrackId ? [initialTrackId] : []
}

export function getRegistrationApplicationCaseEditableSections(input: {
  canManage: boolean
  admissionMessageEditable: boolean
  admissionBatches: readonly Pick<OpsRegistrationAdmissionBatch, "status">[]
  appointmentActionSections?: readonly RegistrationApplicationSectionKey[]
}): RegistrationApplicationSectionKey[] {
  if (!input.canManage) return []
  const hasOpenAdmissionBatchAction = input.admissionBatches.some((batch) => (
    ["draft", "invoiced", "paid"].includes(batch.status)
  ))
  const editableSections = new Set<RegistrationApplicationSectionKey>([
    "inquiry",
    ...(input.appointmentActionSections || []).filter((section) => section === "level_test" || section === "consultation"),
  ])
  if (input.admissionMessageEditable || hasOpenAdmissionBatchAction) editableSections.add("admission")
  return REGISTRATION_APPLICATION_SECTION_ORDER.filter((section) => editableSections.has(section))
}

export function isRegistrationApplicationSectionContentDisabled(input: {
  mode: "create" | "detail"
  section: RegistrationApplicationSectionKey
  editable: boolean
}) {
  if (input.mode === "detail" && input.section === "history") return false
  return !input.editable
}

export function getRegistrationCreateSectionStates(input: {
  subjects: RegistrationSubject[]
  draft: RegistrationInitialWorkflowDraft
  writable: boolean
}): Record<RegistrationApplicationSectionKey, RegistrationApplicationSectionState> {
  const hasSubjects = input.subjects.length > 0
  const hasInitialPlan = Object.keys(input.draft.subjectPlans).length > 0
  const futureLockReason = hasSubjects && hasInitialPlan
    ? "저장 후 해당 단계에서 진행할 수 있습니다"
    : "과목과 다음 업무를 정한 뒤 저장할 수 있습니다"

  return {
    inquiry: {
      current: true,
      editable: input.writable,
      lockReason: input.writable ? "" : "등록 정보를 수정할 권한이 없습니다",
      upcoming: false,
    },
    level_test: { current: false, editable: false, lockReason: futureLockReason, upcoming: true },
    consultation: { current: false, editable: false, lockReason: futureLockReason, upcoming: true },
    placement: { current: false, editable: false, lockReason: futureLockReason, upcoming: true },
    observation: { current: false, editable: false, lockReason: futureLockReason, upcoming: true },
    admission: { current: false, editable: false, lockReason: futureLockReason, upcoming: true },
    history: {
      current: false,
      editable: false,
      lockReason: "저장 시 자동 기록됩니다",
      upcoming: false,
    },
  }
}

export function getRegistrationApplicationSectionStates(input: {
  tracks: readonly ReturnType<typeof getRegistrationApplicationTrackState>[]
  caseEditableSections?: readonly RegistrationApplicationSectionKey[]
}): Record<RegistrationApplicationSectionKey, RegistrationApplicationSectionState> {
  const caseEditableSections = new Set(input.caseEditableSections || [])
  const states = {} as Record<
    RegistrationApplicationSectionKey,
    RegistrationApplicationSectionState
  >

  for (const section of REGISTRATION_APPLICATION_SECTION_ORDER) {
    const trackStates = input.tracks.map((track) => track.sections[section])
    const editable = section !== "history" && (
      caseEditableSections.has(section) || trackStates.some((state) => state.editable)
    )
    states[section] = {
      current: trackStates.some((state) => state.current),
      editable,
      upcoming: section !== "history" && input.tracks.length > 0
        && trackStates.every((state) => state.upcoming),
      lockReason: editable
        ? ""
        : trackStates.find((state) => state.lockReason)?.lockReason
          || "진행 중인 과목이 없습니다",
    }
  }

  return states
}

export function updateRegistrationApplicationDirtyKeys(
  current: ReadonlySet<RegistrationApplicationDirtyKey>,
  key: RegistrationApplicationDirtyKey,
  dirty: boolean,
): Set<RegistrationApplicationDirtyKey> {
  if (current.has(key) === dirty && current instanceof Set) return current
  const next = new Set(current)
  if (dirty) next.add(key)
  else next.delete(key)
  return next
}

export function reconcileRegistrationEditorDraft<T>(input: {
  currentDraft: T
  previousCanonicalKey: string
  nextCanonicalKey: string
  nextCanonicalDraft: T
}): { draft: T; canonicalKey: string } {
  return {
    draft: input.previousCanonicalKey === input.nextCanonicalKey
      ? input.currentDraft
      : input.nextCanonicalDraft,
    canonicalKey: input.nextCanonicalKey,
  }
}

export function reconcileRegistrationEnrollmentDraft<T>(input: {
  currentDraft: T
  currentBaseline: string
  previousCanonicalKey: string
  nextCanonicalKey: string
  nextCanonicalDraft: T
}): { draft: T; baseline: string; canonicalKey: string } {
  const dirty = JSON.stringify(input.currentDraft) !== input.currentBaseline
  if (dirty || input.previousCanonicalKey === input.nextCanonicalKey) {
    return {
      draft: input.currentDraft,
      baseline: input.currentBaseline,
      canonicalKey: input.previousCanonicalKey,
    }
  }
  return {
    draft: input.nextCanonicalDraft,
    baseline: JSON.stringify(input.nextCanonicalDraft),
    canonicalKey: input.nextCanonicalKey,
  }
}

export type RegistrationConflictComparison<T> = {
  attempted: T
  latestReady: boolean
  refreshError: string
}

export function beginRegistrationConflictComparison<T>(
  attempted: T,
): RegistrationConflictComparison<T> {
  return { attempted, latestReady: false, refreshError: "" }
}

export function settleRegistrationConflictComparison<T>(
  comparison: RegistrationConflictComparison<T>,
  result: { succeeded: boolean; error?: string },
): RegistrationConflictComparison<T> {
  return {
    attempted: comparison.attempted,
    latestReady: result.succeeded,
    refreshError: result.succeeded ? "" : result.error || "최신 정보를 불러오지 못했습니다.",
  }
}

export function getRegistrationCommonConflictRows<T extends Record<string, string>>(input: {
  attempted: T
  latest: T
  labels: Partial<Record<keyof T, string>>
}): Array<{ field: keyof T & string; label: string; attempted: string; latest: string }> {
  return (Object.keys(input.labels) as Array<keyof T & string>)
    .filter((field) => input.attempted[field] !== input.latest[field])
    .map((field) => ({
      field,
      label: input.labels[field] || field,
      attempted: input.attempted[field],
      latest: input.latest[field],
    }))
}

export function getRegistrationEnrollmentDirtyKey(
  trackId: string,
  scope: RegistrationEnrollmentDirtyScope,
): RegistrationApplicationDirtyKey {
  if (scope.kind === "rows") return `placement:enrollments-${trackId}`
  return `placement:cancellation-${trackId}-${scope.enrollmentId}`
}
