export type RegistrationWorkflowStatus =
  | "inquiry"
  | "level_test_requested"
  | "level_test_completed"
  | "consultation_requested"
  | "consultation_completed"
  | "waiting_current_class"
  | "waiting_new_class"
  | "waiting_next_opening"
  | "observation_requested"
  | "enrollment_requested"
  | "payment_in_progress"
  | "registered"
  | "not_registered"
  | "inquiry_only"

export type RegistrationObservationWorkflowStatus =
  | "observation_requested"
  | "observation_feedback_pending"
  | "observation_completed"

export type RegistrationObservationTrackWorkflowStatus =
  | RegistrationWorkflowStatus
  | RegistrationObservationWorkflowStatus
  | "observation_booking_pending"

export type RegistrationWorkflowStageViewKey =
  | "inquiry"
  | "level_test"
  | "consultation_requested"
  | "consultation_completed"
  | "waiting"
  | "observation"
  | "enrollment"
  | "payment"
  | "completed"

export type RegistrationWorkflowViewKey = RegistrationWorkflowStageViewKey
  | "level_test_requested" | "level_test_completed" | "observation_requested" | "observation_completed"
  | "waiting_opening" | "waiting_current_class" | "registered" | "not_registered" | "inquiry_only"

export type RegistrationWorkflowStatusOption = {
  value: RegistrationWorkflowStatus | "observation_completed"
  label: string
}

export type RegistrationInlineWorkflowStatusOption = {
  value: RegistrationObservationTrackWorkflowStatus
  label: string
}

export const REGISTRATION_WORKFLOW_STATUSES: readonly RegistrationWorkflowStatus[]
export const REGISTRATION_WORKFLOW_VIEWS: readonly (readonly [RegistrationWorkflowViewKey, string])[]
export const REGISTRATION_OBSERVATION_WORKFLOW_STATUSES: readonly RegistrationObservationWorkflowStatus[]
export const REGISTRATION_OBSERVATION_TRACK_WORKFLOW_STATUSES: readonly RegistrationObservationTrackWorkflowStatus[]
export const REGISTRATION_WORKFLOW_STATUS_LABELS: Readonly<Record<RegistrationObservationTrackWorkflowStatus, string>>

export function getRegistrationWorkflowViewKey(status?: string | null): RegistrationWorkflowStageViewKey
export function getRegistrationWorkflowTabKey(status?: string | null): RegistrationWorkflowViewKey
export function getRegistrationWorkflowTabLabel(status?: string | null): string
export function isRegistrationWorkflowListView(value: unknown): value is RegistrationWorkflowViewKey
export function getRegistrationListLayoutView(value: RegistrationWorkflowViewKey): RegistrationWorkflowStageViewKey
export function isRegistrationObservationWorkflowStatus(
  status?: string | null,
): status is RegistrationObservationWorkflowStatus

export function getRegistrationWorkflowStatusFromLegacyTrack(track?: {
  status?: string | null
  pipelineStatus?: string | null
  waitingKind?: string | null
  waiting_kind?: string | null
}): RegistrationWorkflowStatus

export function getRegistrationWorkflowStatusOptions(input?: {
  currentStatus?: string | null
  viewerRole?: string | null
  viewerId?: string | null
  directorProfileId?: string | null
}): RegistrationWorkflowStatusOption[]

export function getRegistrationInlineWorkflowStatusOptions(input?: {
  currentStatus?: string | null
  viewerRole?: string | null
  viewerId?: string | null
  directorProfileId?: string | null
}): RegistrationInlineWorkflowStatusOption[]


export const REGISTRATION_STAGE_LABELS: Readonly<Record<"inquiry" | "level_test" | "consultation" | "waiting" | "observation" | "registration" | "admission", string>>
export type RegistrationConsultationWaitingKind = "current_class" | "current_term_opening" | "next_term_opening"
export const REGISTRATION_WAITING_LABELS: Readonly<Record<RegistrationConsultationWaitingKind, string>>
export function getRegistrationWaitingKindOptions(currentKind?: string): Array<{value: RegistrationConsultationWaitingKind; label: string}>
export function getRegistrationConsultationProgressPlan(input?: {outcome?: string; waitingKind?: string}): {
  status: RegistrationObservationTrackWorkflowStatus
  section: "waiting" | "observation" | "registration" | null
} | null
