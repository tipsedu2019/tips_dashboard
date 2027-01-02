"use client"

import { DateTimePickerControl } from "@/components/ui/date-time-picker"
import { seoulDateTimeInputToIso } from "@/lib/seoul-datetime-input"
import { useEffect, useRef, useState, type RefObject } from "react"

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

import type {
  RegistrationCustomerMessageClient,
  RegistrationCustomerMessageDeliveryResult,
  RegistrationCustomerMessageHistoryItem,
  RegistrationCustomerMessagePreviewResponse,
  RegistrationCustomerMessageSendResult,
  RegistrationCustomerMessageTarget,
} from "./registration-customer-message-contract"
import { getRegistrationCustomerMessageErrorMessage, getRegistrationCustomerMessageReadinessMessage } from "./registration-customer-message-errors"
import { formatRegistrationMessageTimestamp } from "./registration-customer-message-labels"

type RegistrationAlimtalkPreviewDialogProps = Readonly<{
  open: boolean
  onOpenChange: (open: boolean) => void
  target: RegistrationCustomerMessageTarget | null
  client: RegistrationCustomerMessageClient
  viewerRole: "admin" | "staff" | "teacher" | "assistant"
  triggerRef?: RefObject<HTMLElement | null>
  canReleasePreSend?: boolean
  caseSubjects?: readonly string[]
  onSendSuccess?: (input: Readonly<{
    target: RegistrationCustomerMessageTarget
    result: RegistrationCustomerMessageSendResult
  }>) => void | Promise<void>
}>

export function getExcludedRegistrationMessageSubjects(
  preview: RegistrationCustomerMessagePreviewResponse | null,
  caseSubjects?: readonly string[],
): string[] {
  if (!preview || !caseSubjects?.length) return []
  if (preview.messageKind !== "level_test_booking" && preview.messageKind !== "visit_consultation_booking") return []
  const uniqueCaseSubjects = [...new Set(caseSubjects.map((subject) => subject.trim()).filter(Boolean))]
  if (uniqueCaseSubjects.length <= 1) return []
  const covered = new Set<string>()
  const reservations = preview.facts.reservations
  if (Array.isArray(reservations)) {
    for (const reservation of reservations) {
      for (const token of String(reservation.subjectLabel || "").split(/[·,/]+/)) {
        const normalized = token.trim()
        if (normalized) covered.add(normalized)
      }
    }
  }
  for (const token of String(preview.facts.subjectLabel || "").split(/[·,/]+/)) {
    const normalized = token.trim()
    if (normalized) covered.add(normalized)
  }
  return uniqueCaseSubjects.filter((subject) => !covered.has(subject))
}

function createRequestKey() {
  return globalThis.crypto?.randomUUID?.() || `00000000-0000-4000-8000-${Date.now().toString(16).padStart(12, "0").slice(-12)}`
}

function toHistory(result: RegistrationCustomerMessageSendResult): RegistrationCustomerMessageHistoryItem {
  return {
    messageId: result.messageId,
    messageKind: result.messageKind,
    currentStatus: result.currentStatus,
    confirmedByName: result.confirmedByName,
    confirmedAt: result.confirmedAt,
    updatedAt: result.updatedAt,
    recipientLast4: result.recipientLast4,
    canCheck: result.canCheck,
  }
}

function statusLabel(status: RegistrationCustomerMessageHistoryItem["currentStatus"]) {
  if (status === "accepted") return "SOLAPI 접수 완료"
  if (status === "unknown") return "발송 결과 확인 필요"
  if (status === "failed_hold") return "발송 실패 · 같은 내용 재발송 불가"
  return "발송 처리 중"
}

function previewExpiryTime(preview: RegistrationCustomerMessagePreviewResponse | null) {
  if (!preview?.expiresAt) return null
  const value = Date.parse(preview.expiresAt)
  return Number.isFinite(value) ? value : null
}

function normalizedTimestamp(value: string) {
  return seoulDateTimeInputToIso(value) || null
}

function formatAuditTimestamp(value: string) {
  return formatRegistrationMessageTimestamp(value)
}

function auditActorLabel(confirmedByName: string) {
  return confirmedByName === "자동 발송"
    ? "자동 발송"
    : `발송 요청 · ${confirmedByName}`
}

export function RegistrationAlimtalkPreviewDialog({
  open,
  onOpenChange,
  target,
  client,
  viewerRole,
  triggerRef,
  canReleasePreSend,
  caseSubjects,
  onSendSuccess,
}: RegistrationAlimtalkPreviewDialogProps) {
  const generationRef = useRef(0)
  const requestKeyRef = useRef<string | null>(null)
  const confirmationLockedRef = useRef(false)
  const [preview, setPreview] = useState<RegistrationCustomerMessagePreviewResponse | null>(null)
  const [latestMessage, setLatestMessage] = useState<RegistrationCustomerMessageHistoryItem | null>(null)
  const [loading, setLoading] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState("")
  const [result, setResult] = useState<RegistrationCustomerMessageSendResult | null>(null)
  const [refreshWarning, setRefreshWarning] = useState("")
  const [deliveryResult, setDeliveryResult] = useState<RegistrationCustomerMessageDeliveryResult | null>(null)
  const deliveryAbortRef = useRef<AbortController | null>(null)
  const [clockTick, setClockTick] = useState(0)
  const [reason, setReason] = useState("")
  const [recoveryResolution, setRecoveryResolution] = useState<"accepted" | "failed_hold">("accepted")
  const [recoveryStatus, setRecoveryStatus] = useState("")
  const [recoveryMessage, setRecoveryMessage] = useState("")
  const [recoveryObservedAt, setRecoveryObservedAt] = useState("")
  const [recoveryRequestKeyMatched, setRecoveryRequestKeyMatched] = useState<"" | "true">("")
  const [recoveryProviderMessageId, setRecoveryProviderMessageId] = useState("")
  const [recoveryProviderGroupId, setRecoveryProviderGroupId] = useState("")
  const targetMessageKind = target?.messageKind
  const targetSourceId = target?.sourceId

  useEffect(() => {
    const generation = ++generationRef.current
    const controller = new AbortController()
    setLoading(Boolean(open && targetMessageKind && targetSourceId))
    setSending(false)
    setError("")
    setResult(null)
    setRefreshWarning("")
    setDeliveryResult(null)
    deliveryAbortRef.current?.abort()
    deliveryAbortRef.current = null
    setPreview(null)
    setLatestMessage(null)
    setReason("")
    setRecoveryResolution("accepted")
    setRecoveryStatus("")
    setRecoveryMessage("")
    setRecoveryObservedAt("")
    setRecoveryRequestKeyMatched("")
    setRecoveryProviderMessageId("")
    setRecoveryProviderGroupId("")
    requestKeyRef.current = null
    confirmationLockedRef.current = false
    if (!open || !targetMessageKind || !targetSourceId) return () => controller.abort()

    void client.preview({ messageKind: targetMessageKind, sourceId: targetSourceId }, controller.signal)
      .then((next) => {
        if (generation !== generationRef.current) return
        setPreview(next)
        setLatestMessage(next.latestMessage)
      })
      .catch((cause: unknown) => {
        if (generation !== generationRef.current) return
        setError(getRegistrationCustomerMessageErrorMessage(cause, "미리보기를 불러오지 못했습니다."))
      })
      .finally(() => {
        if (generation === generationRef.current) setLoading(false)
      })
    return () => { controller.abort(); deliveryAbortRef.current?.abort() }
  }, [client, open, targetMessageKind, targetSourceId])

  const expiryTime = previewExpiryTime(preview)
  useEffect(() => {
    if (!expiryTime) return
    const timer = window.setTimeout(() => setClockTick((value) => value + 1), Math.max(0, expiryTime - Date.now() + 1))
    return () => window.clearTimeout(timer)
  }, [expiryTime])

  const now = Date.now() + clockTick * 0
  const currentStatus = result?.currentStatus || latestMessage?.currentStatus || null
  const canCheck = (currentStatus === "unknown" || currentStatus === "pending")
    && Boolean(result?.canCheck ?? latestMessage?.canCheck)
  const canCheckPending = currentStatus === "pending" && canCheck
  const duplicateLocked = preview?.readiness.blockers.includes("duplicate_locked") || false
  const expired = !expiryTime || expiryTime <= now
  // Booking readiness is scoped to the current reservation revision, while
  // latestMessage may describe an earlier request. A result from this dialog
  // remains authoritative and must never reopen its own send action.
  const hasReadyBookingPreview = !result && currentStatus === "accepted"
    && (viewerRole === "admin" || viewerRole === "staff")
    && (targetMessageKind === "level_test_booking" || targetMessageKind === "visit_consultation_booking")
    && preview?.messageKind === targetMessageKind && Boolean(preview.previewId)
    && preview.readiness.sendAllowed && !duplicateLocked
  const confirmDisabled = loading || sending || confirmationLockedRef.current || !preview?.previewId || expired
    || !preview.readiness.sendAllowed || duplicateLocked || currentStatus === "pending" || (currentStatus === "accepted" && !hasReadyBookingPreview) || currentStatus === "unknown" || currentStatus === "failed_hold"
  const canReconcile = viewerRole === "admin" && currentStatus === "unknown"
  const releasePreSendEligible = canReleasePreSend ?? false
  const activeMessageId = result?.messageId || latestMessage?.messageId || ""
  const canReleasePending = viewerRole === "admin" && currentStatus === "pending" && releasePreSendEligible && Boolean(activeMessageId)
  const recoveryEvidenceComplete = Boolean(
    recoveryStatus.trim()
      && recoveryMessage.trim()
      && normalizedTimestamp(recoveryObservedAt)
      && recoveryRequestKeyMatched === "true",
  )

  function returnFocus() {
    window.setTimeout(() => triggerRef?.current?.focus(), 0)
  }

  function handleOpenChange(nextOpen: boolean) {
    onOpenChange(nextOpen)
    if (!nextOpen) returnFocus()
  }

  function applyResult(next: RegistrationCustomerMessageSendResult) {
    setResult(next)
    setLatestMessage(toHistory(next))
    setDeliveryResult(null)
  }

  async function confirm() {
    if (confirmationLockedRef.current || deliveryAbortRef.current || confirmDisabled || !preview?.previewId || !target) return
    const generation = generationRef.current
    const confirmedTarget = target
    requestKeyRef.current ??= createRequestKey()
    confirmationLockedRef.current = true
    setSending(true)
    setError("")
    try {
      const next = await client.send({ previewId: preview.previewId, requestKey: requestKeyRef.current })
      if (generation !== generationRef.current) return
      applyResult(next)
      if (next.ok && onSendSuccess) {
        try {
          await onSendSuccess({ target: confirmedTarget, result: next })
        } catch {
          if (generation === generationRef.current) {
            setRefreshWarning("알림톡은 접수됐지만 최신 내용을 불러오지 못했습니다. 잠시 후 다시 확인하세요.")
          }
        }
      }
    } catch (cause) {
      if (generation !== generationRef.current) return
      confirmationLockedRef.current = false
      setError(getRegistrationCustomerMessageErrorMessage(cause, "발송 요청을 처리하지 못했습니다."))
    } finally {
      if (generation === generationRef.current) setSending(false)
    }
  }

  async function check() {
    const messageId = result?.messageId || latestMessage?.messageId
    if (!messageId || !canCheck) return
    const generation = generationRef.current
    setSending(true)
    setError("")
    try {
      const next = await client.check({ messageId })
      if (generation === generationRef.current) applyResult(next)
    } catch (cause) {
      if (generation === generationRef.current) setError(getRegistrationCustomerMessageErrorMessage(cause, "상태를 확인하지 못했습니다."))
    } finally {
      if (generation === generationRef.current) setSending(false)
    }
  }

  async function reconcile() {
    const messageId = result?.messageId || latestMessage?.messageId
    if (!messageId || !canReconcile || !reason.trim() || !recoveryEvidenceComplete) return
    const generation = generationRef.current
    setSending(true)
    setError("")
    try {
      const next = await client.reconcile({
        messageId,
        resolution: recoveryResolution,
        reason: reason.trim(),
        requestKey: createRequestKey(),
        evidence: {
          ...(recoveryProviderMessageId.trim() ? { providerMessageId: recoveryProviderMessageId.trim() } : {}),
          ...(recoveryProviderGroupId.trim() ? { providerGroupId: recoveryProviderGroupId.trim() } : {}),
          statusCode: recoveryStatus.trim(),
          statusMessage: recoveryMessage.trim(),
          observedAt: normalizedTimestamp(recoveryObservedAt) as string,
          requestKeyMatched: recoveryRequestKeyMatched === "true",
        },
      })
      if (generation === generationRef.current) applyResult(next)
    } catch (cause) {
      if (generation === generationRef.current) setError(getRegistrationCustomerMessageErrorMessage(cause, "관리자 복구를 처리하지 못했습니다."))
    } finally {
      if (generation === generationRef.current) setSending(false)
    }
  }

  async function releasePreSend() {
    const messageId = activeMessageId
    if (!messageId || !canReleasePending || !reason.trim()) return
    const generation = generationRef.current
    setSending(true)
    setError("")
    try {
      const next = await client.releasePreSend({ messageId, reason: reason.trim(), requestKey: createRequestKey() })
      if (generation === generationRef.current) applyResult(next)
    } catch (cause) {
      if (generation === generationRef.current) setError(getRegistrationCustomerMessageErrorMessage(cause, "사전 발송 해제를 처리하지 못했습니다."))
    } finally {
      if (generation === generationRef.current) setSending(false)
    }
  }

  const last4 = result?.recipientLast4 || preview?.recipientLast4 || latestMessage?.recipientLast4 || ""
  const auditMessage = result || latestMessage
  const observationFacts = preview?.messageKind === "observation_booking"
    || preview?.messageKind === "observation_reminder"
    ? preview.facts as RegistrationCustomerMessagePreviewResponse["facts"] & Readonly<{
        className: string
        teacherLabel: string
      }>
    : null
  async function checkDelivery() {
    const messageId = result?.messageId || latestMessage?.messageId
    if (!messageId || currentStatus !== "accepted" || !client.checkDelivery || deliveryAbortRef.current
      || (confirmationLockedRef.current && !result)) return
    const generation = generationRef.current
    const controller = new AbortController()
    deliveryAbortRef.current = controller
    setSending(true)
    setError("")
    try {
      const next = await client.checkDelivery({ messageId }, controller.signal)
      if (generation === generationRef.current && !controller.signal.aborted) setDeliveryResult(next)
    } catch (cause) {
      if (generation === generationRef.current && !controller.signal.aborted) {
        setError(getRegistrationCustomerMessageErrorMessage(cause, "전달 결과를 확인하지 못했습니다. 다시 확인해 주세요."))
      }
    } finally {
      if (deliveryAbortRef.current === controller) deliveryAbortRef.current = null
      if (generation === generationRef.current) setSending(false)
    }
  }

  const confirmLabel = sending
    ? "처리 중"
    : duplicateLocked || (Boolean(currentStatus) && !hasReadyBookingPreview)
      ? "이미 발송 요청됨"
      : "확인 후 발송"

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        overlayClassName="z-[90]"
        className="z-[90] max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl"
        showCloseButton={false}
        onEscapeKeyDown={(event) => { event.preventDefault(); handleOpenChange(false) }}
      >
        <DialogHeader className="border-b border-border/70 pb-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <DialogTitle>알림톡 미리보기</DialogTitle>
            <DialogDescription>{currentStatus === "accepted" && !hasReadyBookingPreview
              ? "접수한 알림톡의 전달 결과를 확인할 수 있습니다."
              : "내용과 수신자 끝자리를 확인한 뒤 발송합니다."}</DialogDescription>
            </div>
            <DialogClose asChild>
              <Button type="button" className="min-h-11 min-w-11 sm:min-h-9 sm:min-w-9" variant="outline" aria-label="알림톡 미리보기 닫기">닫기</Button>
            </DialogClose>
          </div>
        </DialogHeader>

        {error ? <p role="alert" className="rounded-md border border-destructive/40 px-3 py-2 text-sm">{error}</p> : null}
        {refreshWarning ? <p role="status" className="rounded-md border border-amber-300 px-3 py-2 text-sm">{refreshWarning}</p> : null}
        {currentStatus === "accepted" ? <p role="status" className="text-sm">
          {hasReadyBookingPreview ? "최근 발송 요청 · " : null}
          {deliveryResult?.deliveryStatus === "delivered" ? "알림톡 전달 완료"
            : deliveryResult?.deliveryStatus === "failed" ? "알림톡 전달 실패 · 재발송 전 수신 정보를 확인해 주세요"
            : deliveryResult?.deliveryStatus === "pending" ? "SOLAPI 접수 완료 · 전달 처리 중"
            : deliveryResult?.deliveryStatus === "unavailable" ? "SOLAPI 접수 완료 · 전달 결과 확인 불가"
            : "SOLAPI 접수 완료"}{hasReadyBookingPreview
              ? latestMessage?.recipientLast4 ? ` · 학부모 전화 끝 ${latestMessage.recipientLast4}` : " · 수신자 끝자리 확인 불가"
              : ` · 학부모 전화 끝 ${last4}`}
          {deliveryResult ? <span className="block text-xs text-muted-foreground">조회 시각 · {formatAuditTimestamp(deliveryResult.checkedAt)}</span> : null}
        </p> : null}
        {currentStatus === "unknown" ? <p role="alert" className="text-sm">발송 결과 확인 필요</p> : null}
        {currentStatus === "failed_hold" ? <p role="alert" className="text-sm">발송 실패 · 같은 내용 재발송 불가</p> : null}

        {loading ? <p className="text-sm text-muted-foreground">미리보기를 불러오는 중입니다.</p> : null}
        {preview ? (() => {
          const excludedSubjects = getExcludedRegistrationMessageSubjects(preview, caseSubjects)
          return (
          <div className="grid gap-4 text-sm">
            {excludedSubjects.length > 0 ? (
              <div
                role="status"
                data-excluded-subjects-warning=""
                className="rounded-md border border-amber-300 bg-amber-50/80 px-3.5 py-2.5 text-sm text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-100"
              >
                <p className="font-medium">미포함 과목 안내</p>
                <p className="mt-0.5 leading-5">
                  이 등록 건의 {excludedSubjects.join(" · ")} 과목은 이번 예약 안내에 포함되지 않습니다. 다른 과목도 함께 안내하려면 예약을 먼저 등록해 주세요.
                </p>
              </div>
            ) : null}
            <dl className="grid gap-1.5 rounded-[var(--radius-surface)] border border-border/70 bg-muted/25 p-3.5 tabular-nums">
              <div><dt className="inline text-muted-foreground">학생 · </dt><dd className="inline">{preview.studentName}</dd></div>
              <div><dt className="inline text-muted-foreground">학부모 전화 · </dt><dd className="inline">끝 {preview.recipientLast4}</dd></div>
              <div><dt className="inline text-muted-foreground">대상 · </dt><dd className="inline">{preview.facts.subjectLabel}</dd></div>
              {observationFacts?.className ? <div><dt className="inline text-muted-foreground">수업 · </dt><dd className="inline">{observationFacts.className}</dd></div> : null}
              {preview.facts.scheduleLabel ? <div><dt className="inline text-muted-foreground">일정 · </dt><dd className="inline">{preview.facts.scheduleLabel}</dd></div> : null}
              {preview.facts.placeLabel ? <div><dt className="inline text-muted-foreground">장소 · </dt><dd className="inline">{preview.facts.placeLabel}</dd></div> : null}
              {observationFacts?.teacherLabel ? <div><dt className="inline text-muted-foreground">선생님 · </dt><dd className="inline">{observationFacts.teacherLabel}</dd></div> : null}
              {preview.facts.waitingKindLabel ? <div><dt className="inline text-muted-foreground">대기 · </dt><dd className="inline">{preview.facts.waitingKindLabel} {preview.facts.waitingDetailLabel || ""}</dd></div> : null}
            </dl>
            {preview.facts.reservations?.length ? (
              <section aria-label="예약 목록" className="rounded-[var(--radius-surface)] border border-border/70 p-3.5 tabular-nums">
                <h3 className="mb-2 font-medium">예약 목록</h3>
                <ol className="grid gap-3">
                  {preview.facts.reservations.map((reservation, index) => (
                    <li key={`${reservation.subjectLabel}:${reservation.scheduleLabel}:${index}`}>
                      <p>{index + 1}. {reservation.subjectLabel} · {reservation.scheduleLabel} · {reservation.placeLabel}</p>
                      {reservation.className && reservation.teacherLabel ? <p className="text-muted-foreground">수업: {reservation.className} · 담당: {reservation.teacherLabel}</p> : null}
                    </li>
                  ))}
                </ol>
              </section>
            ) : null}
            {preview.facts.admissionPlans?.map((plan, index) => (
              <section key={`${plan.subjectLabel}:${plan.className}:${index}`}>
                <dl className="grid gap-1.5 rounded-[var(--radius-surface)] border border-border/70 bg-muted/25 p-3.5 tabular-nums">
                  <div><dt className="inline text-muted-foreground">과목/수업 · </dt><dd className="inline">[{plan.subjectLabel}] {plan.className}</dd></div>
                  <div><dt className="inline text-muted-foreground">교재 · </dt><dd className="inline">{plan.textbookLabel}</dd></div>
                  <div><dt className="inline text-muted-foreground">요일/시간 · </dt><dd className="inline">{plan.scheduleLabel}</dd></div>
                  <div><dt className="inline text-muted-foreground">선생님 · </dt><dd className="inline">{plan.teacherLabel}</dd></div>
                  <div><dt className="inline text-muted-foreground">강의실 · </dt><dd className="inline">{plan.classroomLabel}</dd></div>
                  <div className="mt-2 border-t pt-2 font-semibold"><dt className="inline">첫 수업일 · </dt><dd className="inline">{plan.firstLessonLabel}</dd></div>
                </dl>
              </section>
            ))}
            <p className="whitespace-pre-wrap break-words rounded-md border bg-muted/30 p-3">{preview.body}</p>
            {preview.buttons.map((button) => <p key={`${button.name}:${button.host}`} className="break-words text-muted-foreground">카카오 버튼 · {button.name} ({button.host})</p>)}
            <p className="text-muted-foreground">준비 상태 · {preview.readiness.sendAllowed ? "발송 가능" : getRegistrationCustomerMessageReadinessMessage(preview.readiness.blockers)}</p>
            {latestMessage ? <p className="text-muted-foreground">최근 상태 · {statusLabel(latestMessage.currentStatus)}</p> : null}
            {auditMessage ? <p className="text-muted-foreground">{auditActorLabel(auditMessage.confirmedByName)} · {formatAuditTimestamp(auditMessage.confirmedAt)}</p> : null}
          </div>
          )
        })() : null}

        {viewerRole === "admin" && (canReconcile || canReleasePending) ? (
          <details className="rounded-md border p-3">
            <summary>관리자 복구</summary>
            <div className="mt-3 grid gap-2">
              <input className="min-h-11 rounded-md border px-3" value={reason} onChange={(event) => setReason(event.target.value)} placeholder="복구 사유" required />
              {canReconcile ? <>
                <select className="min-h-11 rounded-md border px-3" value={recoveryResolution} onChange={(event) => setRecoveryResolution(event.target.value as "accepted" | "failed_hold")}> <option value="accepted">접수 완료로 확정</option><option value="failed_hold">실패로 확정</option></select>
                <input className="min-h-11 rounded-md border px-3" value={recoveryStatus} onChange={(event) => setRecoveryStatus(event.target.value)} placeholder="provider 상태 코드" required />
                <input className="min-h-11 rounded-md border px-3" value={recoveryMessage} onChange={(event) => setRecoveryMessage(event.target.value)} placeholder="provider 상태 메시지" required />
                <div className="grid min-w-0 gap-1.5">
                  <span className="text-sm font-medium">상태 확인 일시</span>
                  <DateTimePickerControl
                    ariaLabel="상태 확인 일시"
                    value={recoveryObservedAt}
                    onChange={setRecoveryObservedAt}
                    disabled={sending}
                    required
                  />
                </div>
                <select className="min-h-11 rounded-md border px-3" value={recoveryRequestKeyMatched} onChange={(event) => setRecoveryRequestKeyMatched(event.target.value as "" | "true")} required><option value="">원 요청 키가 provider 증거와 일치함을 확인</option><option value="true">요청 키 일치 확인</option></select>
                <input className="min-h-11 rounded-md border px-3" value={recoveryProviderMessageId} onChange={(event) => setRecoveryProviderMessageId(event.target.value)} placeholder="provider 메시지 ID (선택)" />
                <input className="min-h-11 rounded-md border px-3" value={recoveryProviderGroupId} onChange={(event) => setRecoveryProviderGroupId(event.target.value)} placeholder="provider 그룹 ID (선택)" />
                <Button type="button" className="min-h-11" disabled={sending || !reason.trim() || !recoveryEvidenceComplete} onClick={() => void reconcile()}>상태 확정</Button>
              </> : null}
              {canReleasePending ? <Button type="button" className="min-h-11" variant="outline" disabled={sending || !reason.trim()} onClick={() => void releasePreSend()}>사전 발송 해제</Button> : null}
            </div>
          </details>
        ) : null}

        <DialogFooter className="border-t border-border/70 pt-3">
          <Button type="button" className="min-h-11" variant="outline" onClick={() => handleOpenChange(false)}>돌아가기</Button>
          {currentStatus === "accepted" && client.checkDelivery && (viewerRole === "admin" || viewerRole === "staff") ? <>
            <Button type="button" className="min-h-11" variant={hasReadyBookingPreview ? "outline" : "default"} disabled={sending} onClick={() => void checkDelivery()}>{sending ? "확인 중" : "전달 결과 확인"}</Button>
            {hasReadyBookingPreview ? <Button type="button" className="min-h-11" disabled={confirmDisabled} onClick={() => void confirm()}>{confirmLabel}</Button> : null}
          </> : (currentStatus === "unknown" && canCheck) || canCheckPending ? <Button type="button" className="min-h-11" disabled={sending} onClick={() => void check()}>상태 확인</Button> : (
            <Button type="button" className="min-h-11" disabled={confirmDisabled} onClick={() => void confirm()}>{confirmLabel}</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
