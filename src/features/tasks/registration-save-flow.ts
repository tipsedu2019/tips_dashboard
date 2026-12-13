import type {
  RegistrationApplicationProgressStep,
  RegistrationApplicationProgressState,
} from "./registration-application-model"
import type { RegistrationObservationAttempt, RegistrationObservationManagerDetail } from "./registration-observation-model"

function attendedByTrack(detail: RegistrationObservationManagerDetail, attempt: RegistrationObservationAttempt) {
  return attempt.taskId === detail.track.taskId && attempt.trackId === detail.track.trackId
    && attempt.subject === detail.track.subject && attempt.appointmentStatus === "completed" && attempt.attendance === "attended"
}

// The legacy manager read reserves currentObservation for scheduled bookings.
// Attendance can already be saved while the newest attempt still needs a result.
export function withRegistrationObservationAttendance(detail: RegistrationObservationManagerDetail) {
  if (detail.currentObservation || !["observation_requested", "observation_feedback_pending"].includes(detail.track.workflowStatus)) return detail
  const newest = [...detail.attempts].sort((left, right) =>
    Date.parse(right.createdAt) - Date.parse(left.createdAt) || right.observationId.localeCompare(left.observationId))[0]
  return newest && attendedByTrack(detail, newest) && newest.status === "attended_feedback_pending" && !newest.decisionKind
    ? { ...detail, currentObservation: newest } : detail
}

export function getRegistrationObservationDecision(detail: RegistrationObservationManagerDetail) {
  const decision = detail.latestDecisionObservation
  if (!decision?.decisionNote?.trim()) return null
  return detail.attempts.find((attempt) => attendedByTrack(detail, attempt)
    && ["attended_feedback_pending", "completed"].includes(attempt.status)
    && attempt.observationId === decision.observationId && attempt.decisionKind === decision.decisionKind
    && attempt.revision === decision.observationRevision && attempt.feedbackRevision === decision.feedbackRevision) ?? null
}

const SPLIT = {
  level_test: ["level_test_result", "레벨테스트 신청", "레벨테스트 완료", "levelTestRequested", "levelTestCompleted"],
  consultation: ["consultation_result", "상담 신청", "상담 완료", "consultationRequested", "consultationCompleted"],
  observation: ["observation_result", "청강 신청", "청강 완료", "observationRequested", "observationCompleted"],
} as const

type GroupedKey = keyof typeof SPLIT
type ExpandedKey = RegistrationApplicationProgressStep["key"] | (typeof SPLIT)[GroupedKey][0] | "waiting_current"
export type RegistrationSaveFlowStep = Omit<RegistrationApplicationProgressStep, "key"> & { key: ExpandedKey }
type Evidence = Partial<Record<(typeof SPLIT)[GroupedKey][3 | 4], boolean>> & { waitingKind?: string; waitingClassId?: string | null; enrollmentRequested?: boolean }

export function expandRegistrationSaveFlow(
  steps: readonly RegistrationApplicationProgressStep[], evidence: Evidence,
): RegistrationSaveFlowStep[] {
  return steps.flatMap((step): RegistrationSaveFlowStep[] => {
    if (step.key === "registration" && step.state === "current" && !evidence.enrollmentRequested) {
      return [{ ...step, state: "upcoming" }]
    }
    if (step.key === "waiting") {
      const hasCurrentClass = evidence.waitingKind === "current_class" && Boolean(evidence.waitingClassId)
      const hasOpening = evidence.waitingKind === "current_term_opening" || evidence.waitingKind === "next_term_opening"
      return [
        {...step, label: "개강예정반 대기", state: hasOpening || step.state === "upcoming" ? step.state : "skipped"},
        {key: "waiting_current", label: "현재수강반 대기", state: hasCurrentClass || step.state === "upcoming" ? step.state : "skipped"},
      ]
    }
    if (!Object.prototype.hasOwnProperty.call(SPLIT, step.key)) return [step]
    const [completionKey, applicationLabel, completionLabel, requested, completed] = SPLIT[step.key as GroupedKey]
    const isCurrent = step.state === "current"
    const isPast = step.state === "reached" || step.state === "complete" || step.state === "skipped"
    const hasCompleted = Boolean(evidence[completed])
    const hasApplied = Boolean(evidence[requested]) || hasCompleted
    const applicationState: RegistrationApplicationProgressState = isCurrent
      ? hasCompleted ? "reached" : hasApplied ? "current" : "upcoming"
      : isPast ? hasApplied ? "reached" : "skipped" : step.state
    const completionState: RegistrationApplicationProgressState = isCurrent
      ? hasCompleted ? "current" : "upcoming"
      : isPast ? hasCompleted ? "complete" : "skipped" : step.state
    return [
      {key: step.key, label: applicationLabel, state: applicationState},
      {key: completionKey, label: completionLabel, state: completionState},
    ]
  })
}
