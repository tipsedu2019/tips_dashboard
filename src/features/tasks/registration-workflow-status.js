export const REGISTRATION_STAGE_LABELS = Object.freeze({
  inquiry: "문의", level_test: "레벨테스트", consultation: "상담",
  waiting: "대기", observation: "청강", registration: "등록", admission: "입학",
})

export const REGISTRATION_WAITING_LABELS = Object.freeze({
  current_class: "현재반 대기", current_term_opening: "개강반 대기",
  next_term_opening: "개강반 대기",
})

export function getRegistrationWaitingKindOptions(currentKind = "") {
  const opening = currentKind === "next_term_opening" ? currentKind : "current_term_opening"
  return [ "current_class", opening ].map((value) => ({ value, label: REGISTRATION_WAITING_LABELS[value] }))
}

export function getRegistrationConsultationProgressPlan({ outcome, waitingKind } = {}) {
  if (outcome === "undecided") return { status: "consultation_completed", section: null }
  if (outcome === "waiting") {
    const status = waitingKind === "current_class" ? "waiting_current_class"
      : waitingKind === "current_term_opening" ? "waiting_new_class"
      : waitingKind === "next_term_opening" ? "waiting_next_opening" : null
    return status ? { status, section: "waiting" } : null
  }
  if (outcome === "observation") return { status: "observation_booking_pending", section: "observation" }
  if (outcome === "enrollment") return { status: "enrollment_requested", section: "registration" }
  return null
}

export const REGISTRATION_WORKFLOW_STATUSES = Object.freeze([
  "inquiry",
  "level_test_requested",
  "consultation_requested",
  "consultation_completed",
  "waiting_current_class",
  "waiting_new_class",
  "waiting_next_opening",
  "observation_requested",
  "enrollment_requested",
  "payment_in_progress",
  "registered",
  "not_registered",
  "inquiry_only",
])

export const REGISTRATION_OBSERVATION_WORKFLOW_STATUSES = Object.freeze([
  "observation_requested",
  "observation_feedback_pending",
  "observation_completed",
])

export const REGISTRATION_OBSERVATION_TRACK_WORKFLOW_STATUSES = Object.freeze([
  ...REGISTRATION_WORKFLOW_STATUSES.slice(0, 8),
  "observation_booking_pending",
  ...REGISTRATION_OBSERVATION_WORKFLOW_STATUSES.slice(1),
  ...REGISTRATION_WORKFLOW_STATUSES.slice(8),
])

export const REGISTRATION_WORKFLOW_VIEWS = Object.freeze([
  ["inquiry", "문의"],
  ["level_test", "레벨테스트 신청"],
  ["consultation_requested", "상담 신청"],
  ["consultation_completed", "상담 완료"],
  ["waiting", REGISTRATION_STAGE_LABELS.waiting],
  ["observation", REGISTRATION_STAGE_LABELS.observation],
  ["enrollment", REGISTRATION_STAGE_LABELS.registration],
  ["payment", "입학 진행"],
  ["completed", "완료"],
])

export const REGISTRATION_WORKFLOW_STATUS_LABELS = Object.freeze({
  inquiry: "등록 문의",
  level_test_requested: "레벨테스트 신청",
  consultation_requested: "상담 신청",
  consultation_completed: "상담 완료",
  waiting_current_class: REGISTRATION_WAITING_LABELS.current_class,
  waiting_new_class: REGISTRATION_WAITING_LABELS.current_term_opening,
  waiting_next_opening: REGISTRATION_WAITING_LABELS.next_term_opening,
  observation_booking_pending: REGISTRATION_STAGE_LABELS.observation,
  observation_requested: REGISTRATION_STAGE_LABELS.observation,
  observation_feedback_pending: "원장 확인 대기",
  observation_completed: "청강 완료",
  enrollment_requested: REGISTRATION_STAGE_LABELS.registration,
  payment_in_progress: "입학 진행 중",
  registered: "등록 완료",
  not_registered: "미등록",
  inquiry_only: "문의만",
})

const VIEW_BY_STATUS = Object.freeze({
  inquiry: "inquiry",
  level_test_requested: "level_test",
  consultation_requested: "consultation_requested",
  consultation_completed: "consultation_completed",
  waiting_current_class: "waiting",
  waiting_new_class: "waiting",
  waiting_next_opening: "waiting",
  observation_booking_pending: "observation",
  observation_requested: "observation",
  observation_feedback_pending: "observation",
  observation_completed: "observation",
  enrollment_requested: "enrollment",
  payment_in_progress: "payment",
  registered: "completed",
  not_registered: "completed",
  inquiry_only: "completed",
})

const LEGACY_PIPELINE_TO_WORKFLOW = Object.freeze({
  inquiry: "inquiry",
  migration_review: "inquiry",
  level_test_scheduled: "level_test_requested",
  level_test_in_progress: "level_test_requested",
  consultation_waiting: "consultation_requested",
  visit_consultation_scheduled: "consultation_requested",
  enrollment_decided: "enrollment_requested",
  enrollment_processing: "payment_in_progress",
  registered: "registered",
  not_registered: "not_registered",
  inquiry_closed: "inquiry_only",
})

function text(value) {
  return value === null || value === undefined ? "" : String(value).trim()
}

function workflowStatusOption(value) {
  return { value, label: REGISTRATION_WORKFLOW_STATUS_LABELS[value] }
}

export function getRegistrationWorkflowViewKey(status) {
  return VIEW_BY_STATUS[text(status)] || "inquiry"
}

export function isRegistrationObservationWorkflowStatus(status) {
  return REGISTRATION_OBSERVATION_WORKFLOW_STATUSES.includes(text(status))
}

export function getRegistrationWorkflowStatusFromLegacyTrack(track = {}) {
  const status = text(track.status || track.pipelineStatus)
  if (status === "waiting") {
    const waitingKind = text(track.waitingKind || track.waiting_kind)
    if (waitingKind === "current_class") return "waiting_current_class"
    if (waitingKind === "next_term_opening") return "waiting_next_opening"
    return "waiting_new_class"
  }
  return LEGACY_PIPELINE_TO_WORKFLOW[status] || "inquiry"
}

export function getRegistrationWorkflowStatusOptions(input = {}) {
  const role = text(input.viewerRole)
  return role === "admin" || role === "staff"
    ? REGISTRATION_WORKFLOW_STATUSES.filter((status) => status !== (input.currentStatus === "waiting_next_opening" ? "waiting_new_class" : "waiting_next_opening")
      && !(input.currentStatus === "observation_booking_pending" && status === "observation_requested")).map(workflowStatusOption)
    : []
}

export function getRegistrationInlineWorkflowStatusOptions(input = {}) {
  const currentStatus = text(input.currentStatus)
  const allowed = getRegistrationWorkflowStatusOptions(input)
  const current = REGISTRATION_OBSERVATION_TRACK_WORKFLOW_STATUSES.includes(currentStatus)
    ? [workflowStatusOption(currentStatus)]
    : []
  return [
    ...current,
    ...allowed.filter((option) => option.value !== currentStatus),
  ]
}
