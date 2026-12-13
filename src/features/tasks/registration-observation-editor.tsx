"use client"

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"

import { RegistrationSelect } from "./registration-select"
import { RegistrationRequiredGuide } from "./registration-required-guide"
import { RegistrationClassSelect } from "./registration-class-select"
import type { OpsClassOption } from "./ops-task-service"
import type {
  RegistrationObservationAttempt,
  RegistrationObservationManagerDetail,
  RegistrationObservationMutationResult,
  RegistrationObservationSessionOption,
} from "./registration-observation-model"
import type {
  RegistrationCustomerMessageTarget,
} from "./registration-customer-message-contract"
import type {
  CancelRegistrationObservationInput,
  LoadRegistrationObservationSessionsInput,
  SaveRegistrationObservationBookingInput,
} from "./registration-observation-service"

// registration-observation-editor-model:start
export function getRegistrationObservationManagerLoadKey(input: {
  taskId: string
  trackId: string
  workflowStatus: string
  workflowRevision: number
}) {
  return JSON.stringify([input.taskId, input.trackId, input.workflowStatus, input.workflowRevision])
}

export function getRegistrationObservationBookingRoute(input: {
  trackId: string
  workflowStatus: string
  workflowRevision: number
  detailTrackId: string
  detailWorkflowStatus: string
  detailWorkflowRevision: number
  hasCurrentBooking: boolean
}): "strict" | "legacy" | "stale" {
  if (input.trackId !== input.detailTrackId
    || input.workflowStatus !== input.detailWorkflowStatus
    || input.workflowRevision !== input.detailWorkflowRevision) return "stale"
  if (input.hasCurrentBooking) return "legacy"
  if (!["inquiry", "level_test_requested", "level_test_completed", "consultation_requested",
    "observation_booking_pending", "consultation_completed", "observation_completed",
    "waiting_current_class", "waiting_new_class", "waiting_next_opening"].includes(input.workflowStatus)) return "legacy"
  return Number.isInteger(input.workflowRevision) && input.workflowRevision > 0 ? "strict" : "stale"
}

export function canLoadRegistrationObservationWorkspace(input: {
  runtimeAvailable: boolean
  observationSummaryVisible: boolean
}) {
  return input.runtimeAvailable && input.observationSummaryVisible
}

export function canUseRegistrationObservationDetail(input: {
  activeTrackId: string | null
  detailTrackId: string | null
}) {
  return Boolean(input.activeTrackId && input.activeTrackId === input.detailTrackId)
}

function hasExactRegistrationObservationPayload(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left)
      && Array.isArray(right)
      && left.length === right.length
      && left.every((value, index) => hasExactRegistrationObservationPayload(value, right[index]))
  }
  if (!left || !right || typeof left !== "object" || typeof right !== "object") return false
  const leftRecord = left as Record<string, unknown>
  const rightRecord = right as Record<string, unknown>
  const leftKeys = Object.keys(leftRecord).sort()
  const rightKeys = Object.keys(rightRecord).sort()
  return leftKeys.length === rightKeys.length
    && leftKeys.every((key, index) => (
      key === rightKeys[index]
      && hasExactRegistrationObservationPayload(leftRecord[key], rightRecord[key])
    ))
}

export function getRegistrationObservationEditorAttemptPlan(input: {
  attempts: readonly RegistrationObservationAttempt[]
  deepLinkedAttempt: RegistrationObservationAttempt | null
  selectedObservationId: string | null
}): Readonly<{
  attempts: readonly RegistrationObservationAttempt[]
  selectedAttempt: RegistrationObservationAttempt
}> | null {
  const selectedObservationId = input.selectedObservationId?.trim() || ""
  if (!selectedObservationId) return null

  let attempts = [...input.attempts]
  if (input.deepLinkedAttempt) {
    if (selectedObservationId !== input.deepLinkedAttempt.observationId) return null
    const sameIdAttempts = attempts.filter(
      (attempt) => attempt.observationId === input.deepLinkedAttempt?.observationId,
    )
    if (
      sameIdAttempts.length > 1
      || (sameIdAttempts.length === 1
        && !hasExactRegistrationObservationPayload(sameIdAttempts[0], input.deepLinkedAttempt))
    ) return null
    attempts = [
      input.deepLinkedAttempt,
      ...attempts.filter((attempt) => attempt.observationId !== input.deepLinkedAttempt?.observationId),
    ]
  }

  const selectedAttempt = attempts.find(
    (attempt) => attempt.observationId === selectedObservationId,
  )
  return selectedAttempt ? { attempts, selectedAttempt } : null
}

export function getRegistrationObservationAttemptStatusLabel(
  attempt: Pick<RegistrationObservationAttempt, "appointmentStatus" | "status">,
) {
  if (attempt.appointmentStatus === "canceled" || attempt.status === "canceled") return "취소"
  if (attempt.status === "no_show") return "불참"
  if (attempt.status === "completed") return "청강 완료"
  if (attempt.status === "attended_feedback_pending") return "원장 확인 대기"
  return "청강 예정"
}

export function getRegistrationObservationDisplayStatusLabel(input: {
  receipt: string
  current: Pick<RegistrationObservationAttempt, "appointmentStatus" | "status"> | null
  deepLinkedAttempt: RegistrationObservationAttempt | null
}) {
  if (input.deepLinkedAttempt && input.current) {
    return getRegistrationObservationAttemptStatusLabel(input.current)
  }
  if (input.receipt === "예약 필요") return "예약 필요"
  return input.current ? getRegistrationObservationAttemptStatusLabel(input.current) : "예약 필요"
}

function registrationObservationErrorRecord(error: unknown) {
  if (typeof error === "string") {
    return { name: "", code: "", message: error.trim(), details: "", hint: "" }
  }
  if (!error || typeof error !== "object") {
    return { name: "", code: "", message: "", details: "", hint: "" }
  }
  return {
    name: "name" in error ? String(error.name || "").trim() : "",
    code: "code" in error ? String(error.code || "").trim() : "",
    message: "message" in error ? String(error.message || "").trim() : "",
    details: "details" in error ? String(error.details || "").trim() : "",
    hint: "hint" in error ? String(error.hint || "").trim() : "",
  }
}

export function getRegistrationObservationUiErrorMessage(
  error: unknown,
  fallback: string,
) {
  const { name, code, message, details, hint } = registrationObservationErrorRecord(error)
  const diagnostic = [message, details, hint].filter(Boolean).join(" ")

  if (
    name === "AbortError"
    || name === "TimeoutError"
    || name === "RegistrationRequestTimeoutError"
    || code === "REGISTRATION_REQUEST_TIMEOUT"
    || code === "57014"
    || /\b(?:timed out|timeout|statement timeout|aborted)\b/i.test(diagnostic)
  ) {
    return "요청 시간이 초과되었습니다. 잠시 후 다시 시도해 주세요."
  }
  if (/failed to fetch|network(?: request)? (?:failed|error)|networkerror|load failed/i.test(diagnostic)) {
    return "네트워크 연결을 확인한 뒤 다시 시도해 주세요."
  }
  if (diagnostic.includes("registration_observation_session_time_ambiguous")) {
    return "같은 시간의 청강 회차가 둘 이상입니다. 다른 회차를 선택해 주세요."
  }
  if (
    diagnostic.includes("registration_observation_session_invalid")
    || diagnostic.includes("registration_observation_legacy_session_invalid")
    || diagnostic.includes("registration_observation_session_identity_required")
    || diagnostic.includes("registration_observation_booking_revision_required")
    || diagnostic.includes("registration_observation_revision_combination_invalid")
  ) {
    return "청강 예약에 필요한 정보를 확인할 수 없습니다. 수업과 회차를 다시 선택해 주세요."
  }
  if (code === "P0002" || diagnostic.includes("registration_observation_not_found")) {
    return "청강 정보를 찾을 수 없습니다. 화면을 새로고침해 주세요."
  }
  if (
    code === "40001"
    || diagnostic.includes("registration_observation_stale_revision")
    || diagnostic.includes("registration_observation_request_key_conflict")
    || diagnostic.includes("registration_observation_request_conflict")
    || diagnostic.includes("registration_observation_transition_rejected")
  ) {
    return "최신 청강 정보가 변경되었습니다. 화면을 새로고침한 뒤 다시 시도해 주세요."
  }
  return fallback
}

type RegistrationObservationDialogCloseSource =
  | "on_open_change"
  | "close_button"
  | "escape"
  | "dialog_close"

export function getRegistrationObservationDialogClosePlan(input: {
  saving: boolean
  source: RegistrationObservationDialogCloseSource
}) {
  const shouldClose = !input.saving
  return {
    shouldClose,
    shouldPreventDefault: input.saving && input.source !== "on_open_change",
    shouldRestoreTriggerFocus: shouldClose,
  }
}

export function restoreRegistrationObservationDialogTriggerFocus(
  trigger: {
    focus: (options?: FocusOptions) => void
    isConnected: boolean
    disabled?: boolean
  } | null,
  schedule: (callback: () => void) => void,
  fallback: {
    focus: (options?: FocusOptions) => void
    isConnected: boolean
    disabled?: boolean
  } | null = null,
) {
  const focusTarget = () => trigger?.isConnected && !trigger.disabled
    ? trigger
    : fallback?.isConnected && !fallback.disabled
      ? fallback
      : null
  if (!focusTarget()) return false
  schedule(() => focusTarget()?.focus({ preventScroll: true }))
  return true
}

type RegistrationObservationBookingDraftInput = Readonly<{
  pendingConsultationBooking?: true
  trackId: string
  workflowRevision: number
  observationId: string | null
  observationRevision: number | null
  appointmentNotificationRevision: number | null
  classId: string
  sessionAuthority: "normalized" | "legacy"
  classLessonSessionId: string | null
  legacySessionKey: string | null
  requestKey: string
}>

export function buildRegistrationObservationBookingInput(
  input: RegistrationObservationBookingDraftInput,
): SaveRegistrationObservationBookingInput {
  let session:
    | { sessionAuthority: "normalized"; classLessonSessionId: string; legacySessionKey: null }
    | { sessionAuthority: "legacy"; classLessonSessionId: null; legacySessionKey: string }
  if (input.sessionAuthority === "normalized") {
    if (!input.classLessonSessionId) {
      throw new Error("registration_observation_session_identity_required")
    }
    session = {
      sessionAuthority: "normalized",
      classLessonSessionId: input.classLessonSessionId,
      legacySessionKey: null,
    }
  } else {
    if (!input.legacySessionKey) {
      throw new Error("registration_observation_session_identity_required")
    }
    session = {
      sessionAuthority: "legacy",
      classLessonSessionId: null,
      legacySessionKey: input.legacySessionKey,
    }
  }
  if (input.observationId) {
    if (
      input.observationRevision === null
      || input.appointmentNotificationRevision === null
    ) {
      throw new Error("registration_observation_booking_revision_required")
    }
    return {
      trackId: input.trackId,
      observationId: input.observationId,
      classId: input.classId,
      ...session,
      expectedWorkflowRevision: null,
      expectedAppointmentNotificationRevision: input.appointmentNotificationRevision,
      expectedObservationRevision: input.observationRevision,
      requestKey: input.requestKey,
    }
  }
  return {
    trackId: input.trackId,
    observationId: null,
    ...(input.pendingConsultationBooking ? { pendingConsultationBooking: true } : {}),
    classId: input.classId,
    ...session,
    expectedWorkflowRevision: input.workflowRevision,
    expectedAppointmentNotificationRevision: null,
    expectedObservationRevision: null,
    requestKey: input.requestKey,
  }
}

export function executeRegistrationObservationBooking(
  actions: Pick<RegistrationObservationActions, "saveRegistrationObservationBooking">,
  input: SaveRegistrationObservationBookingInput,
) {
  return actions.saveRegistrationObservationBooking(input)
}

export function buildRegistrationObservationCancelInput(input: {
  observationId: string
  observationRevision: number
  appointmentNotificationRevision: number
  requestKey: string
}): CancelRegistrationObservationInput {
  return {
    observationId: input.observationId,
    expectedAppointmentNotificationRevision: input.appointmentNotificationRevision,
    expectedObservationRevision: input.observationRevision,
    requestKey: input.requestKey,
  }
}

export function getRegistrationObservationRequestKey(
  cache: Map<string, string>,
  scope: string,
  fingerprint: string,
  createKey: () => string,
) {
  const owner = `${scope}:${fingerprint}`
  const existing = cache.get(owner)
  if (existing) return existing
  const next = createKey()
  cache.set(owner, next)
  return next
}

export function completeRegistrationObservationRequestKey(input: {
  cache: Map<string, string>
  scope: string
  fingerprint: string
  requestKey: string
  refreshError: unknown | null
}) {
  if (input.refreshError !== null) return
  const owner = `${input.scope}:${input.fingerprint}`
  if (input.cache.get(owner) === input.requestKey) input.cache.delete(owner)
}

export function shouldLockRegistrationObservationMutation(
  result: Pick<RegistrationObservationMutationResult, "changed">,
) {
  return result.changed
}

export async function executeRegistrationObservationCommit<T>(
  operation: () => Promise<T>,
  onSaved: (result: T) => void | Promise<void>,
): Promise<{ result: T; refreshError: unknown | null }> {
  const result = await operation()
  try {
    await onSaved(result)
    return { result, refreshError: null }
  } catch (refreshError) {
    return { result, refreshError }
  }
}

export function isRegistrationObservationBookingDirty(input: {
  current: Pick<RegistrationObservationAttempt, "classId"> | null
  currentSessionValue: string
  classId: string
  sessionId: string
}) {
  return !input.current
    || input.current.classId !== input.classId
    || input.currentSessionValue !== input.sessionId
}
// registration-observation-editor-model:end

export type RegistrationObservationActions = Readonly<{
  loadRegistrationObservationSessions: (
    input: LoadRegistrationObservationSessionsInput,
  ) => Promise<readonly RegistrationObservationSessionOption[]>
  saveRegistrationObservationBooking: (
    input: SaveRegistrationObservationBookingInput,
  ) => Promise<RegistrationObservationMutationResult>
  cancelRegistrationObservation: (
    input: CancelRegistrationObservationInput,
  ) => Promise<RegistrationObservationMutationResult>
}>

export type RegistrationObservationEditorProps = {
  trackId: string
  workflowStatus: string
  workflowRevision: number
  observationRevision: number | null
  appointmentNotificationRevision: number | null
  detail: RegistrationObservationManagerDetail
  completionSaving?: boolean
  completionDraftDirty?: boolean
  onSavingChange?: (saving: boolean) => void
  classCatalog?: readonly OpsClassOption[]
  deepLinkedAttempt?: RegistrationObservationAttempt | null
  actions: RegistrationObservationActions
  onSaved: (result: RegistrationObservationMutationResult) => void | Promise<void>
  onOpenCustomerMessage?: (target: RegistrationCustomerMessageTarget) => void
  feedbackPanel?: ReactNode
  onDirtyChange?: (dirty: boolean) => void
}

function dateKey(date: Date) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  return `${year}-${month}-${day}`
}

function sessionValue(session: RegistrationObservationSessionOption) {
  return session.sessionAuthority === "normalized"
    ? `normalized:${session.classLessonSessionId}`
    : `legacy:${session.legacySessionKey}`
}

const OBSERVATION_SESSION_FORMATTER = new Intl.DateTimeFormat("ko-KR", {
  month: "short",
  day: "numeric",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
})

function sessionLabel(session: RegistrationObservationSessionOption) {
  const start = new Date(session.startsAt)
  const formatted = Number.isNaN(start.getTime())
    ? session.startsAt
    : OBSERVATION_SESSION_FORMATTER.format(start)
  return `${formatted} · ${session.teacherName} · ${session.classroomName}`
}

export function RegistrationObservationEditor({
  trackId,
  workflowStatus,
  workflowRevision,
  observationRevision,
  appointmentNotificationRevision,
  detail,
  completionSaving = false,
  completionDraftDirty = false,
  onSavingChange,
  classCatalog = [],
  deepLinkedAttempt = null,
  actions,
  onSaved,
  onOpenCustomerMessage,
  feedbackPanel,
  onDirtyChange,
}: RegistrationObservationEditorProps) {
  const selectedObservationId = deepLinkedAttempt?.observationId
    || detail.currentObservation?.observationId
    || null
  const attemptPlan = selectedObservationId
    ? getRegistrationObservationEditorAttemptPlan({
        attempts: detail.attempts,
        deepLinkedAttempt,
        selectedObservationId,
      })
    : null
  const current = deepLinkedAttempt
    ? attemptPlan?.selectedAttempt || null
    : detail.currentObservation
  const deepLinkedAttemptInvalid = Boolean(deepLinkedAttempt && !attemptPlan)
  const bookingRoute = getRegistrationObservationBookingRoute({
    trackId, workflowStatus, workflowRevision,
    detailTrackId: detail.track.trackId,
    detailWorkflowStatus: detail.track.workflowStatus,
    detailWorkflowRevision: detail.track.workflowRevision,
    hasCurrentBooking: current !== null,
  })
  const canBook = bookingRoute !== "stale" && !deepLinkedAttempt && (
    current === null
    || current.status === "scheduled"
  )
  const bookingBlocked = completionSaving || completionDraftDirty
  const readOnly = Boolean(deepLinkedAttempt || (current && current.status !== "scheduled"))
  const [classId, setClassId] = useState(current?.classId || "")
  const [sessions, setSessions] = useState<readonly RegistrationObservationSessionOption[]>([])
  const [sessionId, setSessionId] = useState(current ? sessionValue(current) : "")
  const [sessionsLoading, setSessionsLoading] = useState(false)
  const [sessionError, setSessionError] = useState("")
  const [sessionLoadVersion, setSessionLoadVersion] = useState(0)
  const [validationAttempted, setValidationAttempted] = useState(false)
  const [mutationError, setMutationError] = useState("")
  const [refreshError, setRefreshError] = useState("")
  const [saving, setSaving] = useState(false)
  const [committedCanonicalKey, setCommittedCanonicalKey] = useState("")
  const committedCanonicalKeyRef = useRef("")
  const mutationInFlightRef = useRef(false)
  const savingCallbackRef = useRef(onSavingChange)
  useEffect(() => { savingCallbackRef.current = onSavingChange }, [onSavingChange])
  useEffect(() => () => {
    if (!mutationInFlightRef.current) return
    mutationInFlightRef.current = false
    savingCallbackRef.current?.(false)
  }, [])
  const requestKeysRef = useRef(new Map<string, string>())
  const saveDialogTriggerRef = useRef<HTMLButtonElement>(null)
  const bookingEditorRef = useRef<HTMLDivElement>(null)
  const [saveConfirmOpen, setSaveConfirmOpen] = useState(false)
  const [receipt, setReceipt] = useState("")
  const [savedCustomerMessageTarget, setSavedCustomerMessageTarget] = useState<RegistrationCustomerMessageTarget | null>(null)

  const canonicalMutationKey = JSON.stringify([
    trackId,
    workflowRevision,
    current?.observationId || null,
    current?.status || null,
    observationRevision,
    appointmentNotificationRevision,
  ])
  const mutationCommitted = committedCanonicalKey === canonicalMutationKey
  const currentCustomerMessageTarget: RegistrationCustomerMessageTarget | null = current
    && current.status === "scheduled"
    && current.appointmentStatus === "scheduled"
    && observationRevision !== null
    && appointmentNotificationRevision !== null
    ? { messageKind: "observation_booking", sourceId: current.observationId }
    : null
  const customerMessageTarget = receipt === "예약 필요"
    ? null
    : savedCustomerMessageTarget ?? currentCustomerMessageTarget

  function stableRequestKey(scope: string, fingerprint: string) {
    return getRegistrationObservationRequestKey(
      requestKeysRef.current,
      scope,
      fingerprint,
      () => `${scope}:${crypto.randomUUID()}`,
    )
  }

  function handleSaveConfirmOpenChange(open: boolean) {
    if (open) {
      setSaveConfirmOpen(true)
      return
    }
    const plan = getRegistrationObservationDialogClosePlan({
      saving,
      source: "on_open_change",
    })
    if (plan.shouldClose) setSaveConfirmOpen(false)
  }

  function handleDialogEscape(event: Event) {
    const plan = getRegistrationObservationDialogClosePlan({
      saving,
      source: "escape",
    })
    if (plan.shouldPreventDefault) event.preventDefault()
  }

  function handleSaveDialogCloseAutoFocus(event: Event) {
    const focusRestored = restoreRegistrationObservationDialogTriggerFocus(
      saveDialogTriggerRef.current,
      (callback) => window.requestAnimationFrame(callback),
      document.getElementById(`registration-subject-tab-${trackId}`),
    )
    if (focusRestored) event.preventDefault()
  }

  const selectedSession = sessions.find((session) => sessionValue(session) === sessionId) || null
  const bookingDirty = isRegistrationObservationBookingDirty({
    current,
    currentSessionValue: current ? sessionValue(current) : "",
    classId,
    sessionId,
  })
  // A new untouched booking is empty even though the save eligibility helper
  // treats the missing canonical booking as changed. Accepted writes are clean.
  const navigationDirty = !mutationCommitted && canBook && (
    current ? bookingDirty : Boolean(classId || sessionId)
  )
  const dirtyCallbackRef = useRef(onDirtyChange)
  useEffect(() => { dirtyCallbackRef.current = onDirtyChange }, [onDirtyChange])
  useEffect(() => { onDirtyChange?.(navigationDirty) }, [navigationDirty, onDirtyChange])
  useEffect(() => () => { dirtyCallbackRef.current?.(false) }, [])
  // The manager response remains the authority for eligible observation classes.
  const catalogById = new Map(classCatalog.map((item) => [item.id, item]))
  const classOptions = detail.classes.map((classItem) => {
    const catalogClass = catalogById.get(classItem.id)
    return { id: classItem.id, label: classItem.name, grade: catalogClass?.grade, status: catalogClass?.status }
  })
  const sessionOptions = sessions.map((session) => ({ value: sessionValue(session), label: sessionLabel(session) }))

  useEffect(() => {
    if (!canBook || !classId) {
      setSessions([])
      setSessionsLoading(false)
      return
    }
    let active = true
    const from = new Date()
    const to = new Date(from)
    to.setDate(to.getDate() + 120)
    setSessionsLoading(true)
    setSessionError("")
    void actions.loadRegistrationObservationSessions({
      trackId,
      classId,
      dateFrom: dateKey(from),
      dateTo: dateKey(to),
    }).then((nextSessions) => {
      if (!active) return
      setSessions(nextSessions)
      setMutationError("")
    }).catch((error) => {
      if (!active) return
      setSessions([])
      setSessionError(getRegistrationObservationUiErrorMessage(error, "청강 회차를 불러오지 못했습니다."))
    }).finally(() => {
      if (active) setSessionsLoading(false)
    })
    return () => {
      active = false
    }
  }, [actions, canBook, classId, sessionLoadVersion, trackId])

  const prerequisiteError = useMemo(() => {
    if (current && (observationRevision === null || appointmentNotificationRevision === null)) {
      return "최신 예약 버전을 확인할 수 없습니다."
    }
    if (!classId) return "청강할 수업을 선택하세요."
    if (sessionsLoading) return "청강 회차를 불러오는 중입니다."
    if (sessionError) return sessionError
    if (!selectedSession) return sessionId
      ? "선택한 청강 회차를 확인할 수 없습니다. 회차를 다시 선택하세요."
      : "청강 회차를 선택하세요."
    if (!selectedSession.teacherProfileId || !selectedSession.teacherName) return "담당 선생님 정보를 확인할 수 없습니다."
    if (!selectedSession.classroomCatalogId || !selectedSession.classroomName) return "강의실 정보를 확인할 수 없습니다."
    if (!selectedSession.campus) return "캠퍼스 정보를 확인할 수 없습니다."
    return ""
  }, [appointmentNotificationRevision, classId, current, observationRevision, selectedSession, sessionError, sessionId, sessionsLoading])

  async function commit(
    operation: () => Promise<RegistrationObservationMutationResult>,
    request: Readonly<{ scope: string; fingerprint: string; requestKey: string }>,
  ) {
    if (bookingBlocked || mutationInFlightRef.current || committedCanonicalKeyRef.current === canonicalMutationKey) return
    mutationInFlightRef.current = true
    savingCallbackRef.current?.(true)
    setSaving(true)
    setMutationError("")
    setRefreshError("")
    try {
      const committed = await executeRegistrationObservationCommit(async () => {
        const result = await operation()
        if (shouldLockRegistrationObservationMutation(result)) {
          committedCanonicalKeyRef.current = canonicalMutationKey
          setCommittedCanonicalKey(canonicalMutationKey)
        }
        setSaving(false)
        return result
      }, onSaved)
      completeRegistrationObservationRequestKey({
        cache: requestKeysRef.current,
        scope: request.scope,
        fingerprint: request.fingerprint,
        requestKey: request.requestKey,
        refreshError: committed.refreshError,
      })
      if (committed.refreshError) {
        setRefreshError("저장됐지만 최신 청강 정보를 불러오지 못했습니다. 화면을 닫았다가 다시 열어 확인해 주세요.")
      }
      return committed.result
    } catch (error) {
      setMutationError(getRegistrationObservationUiErrorMessage(error, "청강 정보를 저장하지 못했습니다."))
      return null
    } finally {
      if (mutationInFlightRef.current) {
        mutationInFlightRef.current = false
        savingCallbackRef.current?.(false)
        setSaving(false)
      }
    }
  }

  function discardBookingDraft() {
    if (!navigationDirty || saving || mutationInFlightRef.current) return
    if (classId !== (current?.classId || "")) {
      setSessions([])
      setSessionError("")
    }
    setClassId(current?.classId || "")
    setSessionId(current ? sessionValue(current) : "")
    setValidationAttempted(false)
    setMutationError("")
    setSaveConfirmOpen(false)
    const editor = bookingEditorRef.current
    const field = editor?.querySelector<HTMLElement>('button[aria-label="청강 수업"]:not(:disabled)')
    const target = field || editor
    target?.focus({ preventScroll: true })
  }

  function validateBooking() {
    if (!prerequisiteError) return true
    setValidationAttempted(true)
    setMutationError(prerequisiteError)
    const invalidControl = !classId
      ? '[aria-label="청강 수업"]'
      : `#registration-observation-session-${trackId}`
    window.requestAnimationFrame(() => {
      document.querySelector<HTMLElement>(invalidControl)?.focus()
    })
    return false
  }

  function openSaveConfirmation() {
    if (bookingBlocked || !validateBooking()) return
    setMutationError("")
    setSaveConfirmOpen(true)
  }

  async function saveBooking() {
    if (!canBook || bookingBlocked || !bookingDirty || !validateBooking() || !selectedSession) return
    const pendingConsultationBooking = bookingRoute === "strict"
    const expectedBookingWorkflowRevision = workflowRevision
    const fingerprint = JSON.stringify({
      trackId,
      pendingConsultationBooking,
      workflowRevision: expectedBookingWorkflowRevision,
      observationId: current?.observationId || null,
      observationRevision,
      appointmentNotificationRevision,
      classId,
      sessionAuthority: selectedSession.sessionAuthority,
      classLessonSessionId: selectedSession.classLessonSessionId,
      legacySessionKey: selectedSession.legacySessionKey,
    })
    const scope = "registration-observation-booking"
    const requestKey = stableRequestKey(scope, fingerprint)
    const result = await commit(() => executeRegistrationObservationBooking(actions,
      buildRegistrationObservationBookingInput({
        trackId,
        workflowRevision: expectedBookingWorkflowRevision,
        ...(pendingConsultationBooking ? { pendingConsultationBooking: true } : {}),
        observationId: current?.observationId || null,
        observationRevision,
        appointmentNotificationRevision,
        classId,
        sessionAuthority: selectedSession.sessionAuthority,
        classLessonSessionId: selectedSession.classLessonSessionId,
        legacySessionKey: selectedSession.legacySessionKey,
        requestKey,
      }),
    ), { scope, fingerprint, requestKey })
    if (!result) return
    const savedObservation = result.observation
    const savedAppointment = result.appointment
    if (
      savedObservation
      && savedAppointment
      && savedObservation.status === "scheduled"
      && savedObservation.appointmentStatus === "scheduled"
      && savedObservation.appointmentId === savedAppointment.appointmentId
      && savedObservation.appointmentNotificationRevision === savedAppointment.notificationRevision
    ) {
      setSavedCustomerMessageTarget({
        messageKind: "observation_booking",
        sourceId: savedObservation.observationId,
      })
    } else {
      setSavedCustomerMessageTarget(null)
    }
    setReceipt("예약 저장됨")
    setSaveConfirmOpen(false)
  }

  async function cancelBooking() {
    if (!current || observationRevision === null || appointmentNotificationRevision === null) return
    const fingerprint = JSON.stringify({
      observationId: current.observationId,
      observationRevision,
      appointmentNotificationRevision,
    })
    const scope = "registration-observation-cancel"
    const requestKey = stableRequestKey(scope, fingerprint)
    const result = await commit(() => actions.cancelRegistrationObservation(
      buildRegistrationObservationCancelInput({
        observationId: current.observationId,
        observationRevision,
        appointmentNotificationRevision,
        requestKey,
      }),
    ), { scope, fingerprint, requestKey })
    if (!result) return
    setSavedCustomerMessageTarget(null)
    setReceipt("예약 필요")
  }

  if (deepLinkedAttemptInvalid) {
    return <p role="alert" className="text-sm text-destructive">청강 정보를 확인할 수 없습니다.</p>
  }

  const statusLabel = getRegistrationObservationDisplayStatusLabel({
    receipt,
    current,
    deepLinkedAttempt,
  })

  return (
    <div className="grid gap-4">
      <p role="status" className="text-sm font-medium">{statusLabel}</p>

      {bookingRoute === "stale" && !deepLinkedAttempt ? <p role="status" className="text-sm text-muted-foreground">최신 청강 정보를 확인한 뒤 예약할 수 있어요.</p> : null}
      {canBook ? (
        <div ref={bookingEditorRef} tabIndex={-1} className="grid gap-3">
          {completionDraftDirty && !completionSaving ? (
            <p role="status" className="text-sm text-muted-foreground">청강 결과 입력을 먼저 저장하거나 취소해 주세요.</p>
          ) : null}
          <div className="grid gap-1.5">
            <RegistrationClassSelect
              label="청강 수업"
              value={classId}
              classes={classOptions}
              disabled={bookingBlocked || saving || mutationCommitted}
              invalid={validationAttempted && !classId}
              describedBy={validationAttempted && !classId ? `registration-observation-class-error-${trackId}` : undefined}
              onValueChange={(value) => {
                if (bookingBlocked) return
                setClassId(value)
                setSessionId("")
                setSessions([])
                setMutationError("")
              }}
            />
            {validationAttempted && !classId ? <p id={`registration-observation-class-error-${trackId}`} className="text-xs text-destructive">청강할 수업을 선택하세요.</p> : null}
          </div>

          {classId ? (
            <div className="grid gap-1.5">
              <Label htmlFor={`registration-observation-session-${trackId}`}>회차</Label>
              <RegistrationSelect
                id={`registration-observation-session-${trackId}`}
                aria-label="청강 회차"
                aria-required="true"
                aria-invalid={Boolean(prerequisiteError && !sessionsLoading) || undefined}
                aria-describedby={prerequisiteError ? `registration-observation-session-error-${trackId}` : undefined}
                value={sessionId}
                selectedLabel={selectedSession ? sessionLabel(selectedSession) : sessionId ? "선택한 회차 확인 필요" : undefined}
                placeholder={sessionsLoading ? "불러오는 중" : "회차 선택"}
                options={sessionOptions}
                disabled={bookingBlocked || saving || mutationCommitted || sessionsLoading}
                onValueChange={(value) => {
                  if (bookingBlocked) return
                  setSessionId(value)
                  setMutationError("")
                }}
              />
              {prerequisiteError ? <p id={`registration-observation-session-error-${trackId}`} className="text-xs text-destructive">{prerequisiteError}</p> : null}
              {sessionError ? (
                <Button type="button" size="form" variant="outline" disabled={saving || sessionsLoading} onClick={() => setSessionLoadVersion((value) => value + 1)}>회차 다시 불러오기</Button>
              ) : null}
            </div>
          ) : null}

          {selectedSession ? (
            <dl className="grid gap-2 rounded-md bg-muted/45 p-3 text-sm sm:grid-cols-2">
              <div><dt className="text-xs text-muted-foreground">선생님</dt><dd>{selectedSession.teacherName}</dd></div>
              <div><dt className="text-xs text-muted-foreground">강의실</dt><dd>{selectedSession.classroomName}</dd></div>
              <div><dt className="text-xs text-muted-foreground">캠퍼스</dt><dd>{selectedSession.campus}</dd></div>
              <div><dt className="text-xs text-muted-foreground">교재</dt><dd>{selectedSession.textbooks.map((textbook) => textbook.title).filter(Boolean).join(", ") || "없음"}</dd></div>
              <div className="sm:col-span-2"><dt className="text-xs text-muted-foreground">진도</dt><dd>{selectedSession.progress || "미정"}</dd></div>
            </dl>
          ) : null}

          {!bookingBlocked ? <RegistrationRequiredGuide panelId="registration-application-observation" fields={[
            { label: "청강 수업", ready: Boolean(classId), selector: 'button[aria-label="청강 수업"], button[aria-label="수업 선택"]' },
            ...(classId && !sessionsLoading ? [{ label: "청강 회차", ready: Boolean(selectedSession), selector: 'button[aria-label="청강 회차"]:not(:disabled)' }] : []),
          ]} /> : null}
          <div className="flex flex-wrap justify-end gap-2 border-t border-border/60 pt-3">
            {navigationDirty ? <Button type="button" size="form" variant="outline" disabled={saving}
              onClick={discardBookingDraft}>예약 변경 취소</Button> : null}
            <Button size="form" ref={saveDialogTriggerRef} type="button" onClick={openSaveConfirmation} disabled={bookingBlocked || saving || mutationCommitted || !bookingDirty || sessionsLoading || !selectedSession}>{bookingDirty ? "청강 예약 저장" : current ? "저장됨" : "청강 예약 저장"}</Button>
            {onOpenCustomerMessage && !completionSaving ? (
              <Button
                type="button"
                size="form"
                variant="outline"
                disabled={saving || !customerMessageTarget}
                title={!customerMessageTarget ? "청강 예약을 저장한 뒤 알림톡을 보낼 수 있습니다." : undefined}
                onClick={() => {
                  if (customerMessageTarget) onOpenCustomerMessage(customerMessageTarget)
                }}
              >
                청강 예약 안내 알림톡
              </Button>
            ) : null}
            {current?.appointmentStatus === "scheduled" ? <Button type="button" size="form" variant="outline" onClick={() => void cancelBooking()} disabled={bookingBlocked || saving || mutationCommitted}>예약 취소</Button> : null}
          </div>
        </div>
      ) : null}

      {readOnly ? <p className="text-sm text-muted-foreground">현재 상태는 이 화면에서 변경할 수 없습니다.</p> : null}
      {feedbackPanel}
      {receipt === "예약 저장됨" ? (
        <div role="status" className="grid gap-1 text-sm">
          <p className="font-medium text-primary">예약 저장됨</p>
        </div>
      ) : receipt ? <p role="status" className="text-sm font-medium text-primary">{receipt}</p> : null}
      {mutationError && !saveConfirmOpen ? <p role="alert" className="text-sm text-destructive">{mutationError}</p> : null}
      {refreshError ? <p role="alert" className="text-sm text-destructive">{refreshError}</p> : null}

      <Dialog open={saveConfirmOpen} onOpenChange={handleSaveConfirmOpenChange}>
        <DialogContent
          className="z-[90]"
          overlayClassName="z-[90]"
          showCloseButton={!saving}
          onEscapeKeyDown={handleDialogEscape}
          onCloseAutoFocus={handleSaveDialogCloseAutoFocus}
        >
          <DialogHeader>
            <DialogTitle>청강 예약을 저장할까요?</DialogTitle>
            <DialogDescription>선택한 수업과 회차로 청강 예약을 저장합니다.</DialogDescription>
          </DialogHeader>
          {mutationError ? <p role="alert" className="text-sm text-destructive">{mutationError}</p> : null}
          <DialogFooter>
            <DialogClose asChild><Button type="button" variant="outline" disabled={saving || mutationCommitted}>돌아가기</Button></DialogClose>
            <Button type="button" onClick={() => void saveBooking()} disabled={!canBook || bookingBlocked || saving || mutationCommitted || !bookingDirty}>{saving ? "저장 중" : "청강 예약 저장"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

    </div>
  )
}
