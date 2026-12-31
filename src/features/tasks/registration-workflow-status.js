export const REGISTRATION_STAGE_LABELS = Object.freeze({
  inquiry: "문의", level_test: "레벨테스트", consultation: "상담",
  waiting: "대기", observation: "청강", registration: "등록", admission: "입학",
})

export const REGISTRATION_WAITING_LABELS = Object.freeze({
  current_class: "현재수강반 대기", current_term_opening: "개강예정반 대기",
  next_term_opening: "개강예정반 대기",
})

export function getRegistrationWaitingKindOptions(currentKind = "") {
  const opening = currentKind === "next_term_opening" ? currentKind : "current_term_opening"
  return [ "current_class", opening ].map((value) => ({ value, label: REGISTRATION_WAITING_LABELS[value] }))
}

// The section is a navigation hint. Only its own save can establish its facts.
export function getRegistrationConsultationProgressPlan({ outcome } = {}) {
  if (outcome === "not_registered") return { status: "not_registered", section: null }
  if (outcome === "undecided") return { status: "consultation_completed", section: null }
  if (outcome === "waiting") return { status: "consultation_completed", section: "waiting" }
  if (outcome === "observation") return { status: "consultation_completed", section: "observation" }
  if (outcome === "enrollment") return { status: "consultation_completed", section: "registration" }
  return null
}

export const REGISTRATION_WORKFLOW_STATUSES = Object.freeze([
  "inquiry",
  "level_test_requested",
  "level_test_completed",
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
  ...REGISTRATION_WORKFLOW_STATUSES.flatMap(status => status === "observation_requested"
    ? ["observation_requested", "observation_booking_pending", "observation_feedback_pending", "observation_completed"]
    : [status]),
])

// One ordered contract for the top tabs and read-only progress labels.
const STATUS_TABS = Object.freeze([
  ["inquiry", "문의", ["inquiry"]],
  ["level_test_requested", "레벨테스트 신청", ["level_test_requested"]],
  ["level_test_completed", "레벨테스트 완료", ["level_test_completed"]],
  ["consultation_requested", "상담 신청", ["consultation_requested"]],
  ["consultation_completed", "상담 완료", ["consultation_completed"]],
  ["waiting_opening", REGISTRATION_WAITING_LABELS.current_term_opening, ["waiting_new_class", "waiting_next_opening"]],
  ["waiting_current_class", REGISTRATION_WAITING_LABELS.current_class, ["waiting_current_class"]],
  ["observation_requested", "청강 신청", ["observation_requested", "observation_booking_pending", "observation_feedback_pending"]],
  ["observation_completed", "청강 완료", ["observation_completed"]],
  ["enrollment", "등록 신청", ["enrollment_requested"]],
  ["payment", "등록 진행 중", ["payment_in_progress"]],
  ["registered", "등록 완료", ["registered"]],
  ["not_registered", "미등록", ["not_registered"]],
  ["inquiry_only", "문의만", ["inquiry_only"]],
])
export const REGISTRATION_WORKFLOW_VIEWS = Object.freeze(STATUS_TABS.map(([key, label]) => Object.freeze([key, label])))
const TAB_BY_STATUS = new Map(STATUS_TABS.flatMap(([key, , statuses]) => statuses.map((status) => [status, key])))
const LABEL_BY_TAB = new Map(REGISTRATION_WORKFLOW_VIEWS)
export const REGISTRATION_WORKFLOW_STATUS_LABELS = Object.freeze({
  ...Object.fromEntries(STATUS_TABS.flatMap(([, label, statuses]) => statuses.map((status) => [status, label]))),
  observation_feedback_pending: "청강 결과 입력 필요",
  observation_booking_pending: "청강 미예약",
  observation_completed: "청강 완료",
})

export function getRegistrationWorkflowTabKey(status) {
  return TAB_BY_STATUS.get(text(status)) || "inquiry"
}

export function getRegistrationWorkflowTabLabel(status) {
  return REGISTRATION_WORKFLOW_STATUS_LABELS[text(status)] || LABEL_BY_TAB.get(getRegistrationWorkflowTabKey(status)) || "문의"
}

export function isRegistrationWorkflowListView(value) {
  return value === "level_test" || value === "observation" || value === "waiting" || value === "completed" || REGISTRATION_WORKFLOW_VIEWS.some(([key]) => key === value)
}

export function getRegistrationListLayoutView(value) {
  if (value === "observation_requested" || value === "observation_completed") return "observation"
  if (value === "level_test_requested" || value === "level_test_completed") return "level_test"
  if (value === "waiting_opening" || value === "waiting_current_class") return "waiting"
  if (["registered", "not_registered", "inquiry_only"].includes(value)) return "completed"
  return value
}

const VIEW_BY_STATUS = Object.freeze({
  inquiry: "inquiry",
  level_test_requested: "level_test",
  level_test_completed: "level_test",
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

const SELECTABLE_REGISTRATION_WORKFLOW_STATUSES = Object.freeze([
  ...REGISTRATION_WORKFLOW_STATUSES,
  "observation_completed",
])

export function getRegistrationWorkflowStatusOptions(input = {}) {
  const role = text(input.viewerRole)
  if (role !== "admin" && role !== "staff") return []
  return STATUS_TABS.flatMap(([, , statuses]) => {
    if (!SELECTABLE_REGISTRATION_WORKFLOW_STATUSES.includes(statuses[0])) return []
    const value = statuses.includes(input.currentStatus) && SELECTABLE_REGISTRATION_WORKFLOW_STATUSES.includes(input.currentStatus)
      ? input.currentStatus : statuses[0]
    return input.currentStatus === "observation_booking_pending" && value === "observation_requested"
      ? [] : [workflowStatusOption(value)]
  })
}

export function getRegistrationInlineWorkflowStatusOptions(input = {}) {
  const current = text(input.currentStatus)
  const allowed = getRegistrationWorkflowStatusOptions(input)
  return STATUS_TABS.flatMap(([, label, statuses]) => {
    if (statuses.includes(current)) return [{ value: current, label }]
    const option = allowed.find(({ value }) => statuses.includes(value))
    return option ? [option] : []
  })
}
