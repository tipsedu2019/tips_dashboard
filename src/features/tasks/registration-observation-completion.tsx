"use client"

import { useEffect, useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { supabase } from "@/lib/supabase"

import type { OpsClassOption } from "./ops-task-service"
import { registrationClassStatusLabel } from "./registration-class-options"
import { RegistrationClassSelect } from "./registration-class-select"
import { getRegistrationObservationUiErrorMessage } from "./registration-observation-editor"
import type { RegistrationObservationDecisionKind, RegistrationObservationManagerDetail } from "./registration-observation-model"
import { completeRegistrationObservation, type RegistrationObservationClient } from "./registration-observation-service"
import { RegistrationSaveButton } from "./registration-save-button"
import { RegistrationSelect } from "./registration-select"
import { createRegistrationMutationRequestKey } from "./registration-track-service"

const decisions = [
  { value: "enrollment", label: "등록 희망" },
  { value: "waiting_new_class", label: "개강예정반 대기" },
  { value: "waiting_current_class", label: "현재수강반 대기" },
  { value: "re_observation", label: "재청강" },
  { value: "not_registered", label: "미등록" },
]

export function RegistrationObservationCompletion({
  detail, disabled, bookingDraftDirty = false, bookingSaving = false, classOptions, onSaved, onDirtyChange, onSavingChange,
}: {
  detail: RegistrationObservationManagerDetail
  disabled: boolean
  bookingDraftDirty?: boolean
  bookingSaving?: boolean
  classOptions: readonly OpsClassOption[]
  onSaved: () => void | Promise<void>
  onDirtyChange: (dirty: boolean) => void
  onSavingChange: (saving: boolean) => void
}) {
  const { track, currentObservation: attempt } = detail
  const [attended, setAttended] = useState(false)
  const [decision, setDecision] = useState<RegistrationObservationDecisionKind | "">("")
  const [note, setNote] = useState("")
  const [classId, setClassId] = useState("")
  const [error, setError] = useState("")
  const [saving, setSaving] = useState(false)
  const [committed, setCommitted] = useState(false)
  const resultSection = useRef<HTMLElement>(null)
  const active = useRef(false)
  const lock = useRef(false)
  const request = useRef<{ fingerprint: string; key: string } | null>(null)
  const dirty = !committed && Boolean(attended || decision || note)
  const report = useRef({ onDirtyChange, onSavingChange })
  useEffect(() => { report.current = { onDirtyChange, onSavingChange } })
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
      report.current.onDirtyChange(false)
      if (lock.current) report.current.onSavingChange(false)
    }
  }, [])
  useEffect(() => { report.current.onDirtyChange(dirty) }, [dirty])

  if (!attempt || attempt.trackId !== track.trackId || attempt.taskId !== track.taskId
    || attempt.decisionKind || !["observation_requested", "observation_feedback_pending"].includes(track.workflowStatus)
    || !["scheduled", "attended_feedback_pending"].includes(attempt.status)) return null

  const scheduled = attempt.status === "scheduled"
  const needsClass = decision === "waiting_current_class"
  const classes = classOptions.filter(item => item.subject === track.subject && registrationClassStatusLabel(item.status) === "개강")
  const bookingBlocked = bookingDraftDirty || bookingSaving
  const blocked = disabled || bookingBlocked || saving || committed
  const fields = [
    { label: "참석 확인", ready: scheduled ? attended : attempt.attendance === "attended", selector: "[data-attended]" },
    { label: "청강 결과", ready: Boolean(decision), selector: "[data-decision]" },
    { label: "결과 메모", ready: Boolean(note.trim()), selector: "textarea" },
    { label: "현재수강반", ready: !needsClass || classes.some(item => item.id === classId), selector: '[aria-label="청강 후 대기 수업"]' },
  ]
  const ready = fields.every(field => field.ready)
  async function save() {
    if (lock.current || disabled || bookingBlocked || !attempt || !decision || !ready) return
    lock.current = true
    setSaving(true)
    onSavingChange(true)
    setError("")
    let saved = committed
    try {
      if (!saved) {
        const payload = {
          trackId: track.trackId, observationId: attempt.observationId,
          decisionKind: decision, note: note.trim(), confirmAttendance: scheduled && attended,
          waitingClassId: needsClass ? classId : null,
          expectedObservationRevision: attempt.revision, expectedFeedbackRevision: attempt.feedbackRevision,
          expectedTrackWorkflowRevision: track.workflowRevision,
          expectedAppointmentNotificationRevision: attempt.appointmentNotificationRevision,
        }
        const fingerprint = JSON.stringify(payload)
        if (request.current?.fingerprint !== fingerprint) {
          request.current = { fingerprint, key: createRegistrationMutationRequestKey("observation-completion", attempt.observationId) }
        }
        await completeRegistrationObservation(supabase as unknown as RegistrationObservationClient, {
          ...payload, requestKey: request.current.key,
        })
        if (!active.current) return
        saved = true
        setCommitted(true)
        onDirtyChange(false)
      }
      await onSaved()
    } catch (reason) {
      if (active.current) setError(saved ? "저장되었습니다. 최신 내용을 다시 불러와 주세요."
        : getRegistrationObservationUiErrorMessage(reason, "청강 결과를 저장하지 못했습니다."))
    } finally {
      lock.current = false
      if (active.current) {
        setSaving(false)
        onSavingChange(false)
      }
    }
  }

  function discardCompletionDraft() {
    if (!dirty || disabled || lock.current) return
    setAttended(false)
    setDecision("")
    setNote("")
    setClassId("")
    setError("")
    const section = resultSection.current
    const field = section?.querySelector<HTMLElement>('[data-attended]:not(:disabled), [data-decision]:not(:disabled)')
    const target = field || section
    target?.focus({ preventScroll: true })
  }

  return (
    <section ref={resultSection} tabIndex={-1} aria-label={track.subject + " 청강 결과"} className="grid min-w-0 gap-3">
      {bookingDraftDirty && !bookingSaving && !disabled ? (
        <p role="status" className="text-sm text-muted-foreground">청강 예약 변경을 먼저 저장하거나 취소해 주세요.</p>
      ) : null}
      {scheduled ? (
        <Label className="min-h-11">
          <Checkbox data-attended required checked={attended} disabled={blocked} onCheckedChange={value => setAttended(value === true)} />
          <span><span aria-hidden="true" className="text-destructive">*</span> {attempt.className} · {attempt.sessionDate} 참석 확인</span>
        </Label>
      ) : <p className="text-sm">{attempt.className} · {attempt.sessionDate} 참석 확인됨</p>}
      <Label className="grid min-w-0 gap-1.5"><span><span aria-hidden="true" className="text-destructive">*</span> 청강 결과</span>
        <RegistrationSelect data-decision required aria-label="청강 결과" value={decision} options={decisions}
          onCloseAutoFocus={event => {
            // Keep focus if another control in the result already received it.
            const section = resultSection.current
            if (section?.contains(section.ownerDocument.activeElement)) event.preventDefault()
          }}
          placeholder="결과 선택" disabled={blocked} onValueChange={value => {
            setDecision(value as RegistrationObservationDecisionKind)
            setClassId("")
          }} />
      </Label>
      {needsClass ? <RegistrationClassSelect label="청강 후 대기 수업" classes={classes} required
        value={classId} onValueChange={setClassId} disabled={blocked} /> : null}
      <Label className="grid min-w-0 gap-1.5"><span><span aria-hidden="true" className="text-destructive">*</span> 결과 메모</span>
        <Textarea required aria-label="청강 결과 메모" value={note} onChange={event => setNote(event.target.value)} disabled={blocked} />
      </Label>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <div className="flex flex-wrap justify-end gap-2">
        {dirty && !disabled ? <Button type="button" size="form" variant="outline" disabled={saving}
          onClick={discardCompletionDraft}>결과 입력 취소</Button> : null}
        {committed && error ? <Button type="button" size="form" variant="outline" disabled={disabled || bookingBlocked || saving}
          onClick={() => void save()}>다시 불러오기</Button>
          : <RegistrationSaveButton type="button" actionLabel="청강 완료 저장" dirty={!committed} saving={saving}
            blocked={blocked || !ready} onClick={() => void save()} />}
      </div>
    </section>
  )
}
