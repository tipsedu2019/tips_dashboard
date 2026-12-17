"use client"

import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState, type JSX } from "react"

import { cn } from "@/lib/utils"
import { Badge } from "@/components/ui/badge"
import type { RegistrationTextbookLoader } from "./use-registration-textbooks"
import { Button } from "@/components/ui/button"
import { selectionToggleClassName } from "@/components/ui/control-styles"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"

import type { RegistrationVisitAppointment } from "./registration-visit-appointment"
import type { RegistrationSubjectCapability } from "./registration-subject-capability-probe"
import type {
  OpsClassOption,
  OpsProfileOption,
  OpsTask,
  OpsTeacherOption,
  OpsTextbookOption,
} from "./ops-task-service"
import {
  beginRegistrationConflictComparison,
  isRegistrationWaitingMessageSourceComplete,
  settleRegistrationConflictComparison,
  type RegistrationConflictComparison,
} from "./registration-application-model"
import {
  type RegistrationDirectorCatalogStatus,
} from "./registration-director-default.js"
import { RegistrationEnrollmentEditor, type RegistrationEnrollmentEditorProps, type RegistrationEnrollmentDirtyScope } from "./registration-enrollment-editor"
import {
  assignRegistrationTrackDirector,
  createRegistrationMutationRequestKey,
  reopenRegistrationTrack,
  resolveRegistrationMigrationReview,
  routeRegistrationInquiry,
  saveRegistrationConsultationApplication,
  saveRegistrationConsultationResult,
  saveRegistrationWaitingDetails,
  type OpsRegistrationCaseDetail,
  type OpsRegistrationAppointment,
  type RegistrationAppointmentMutationResponse,
  type RegistrationConsultationApplicationResult,
  type OpsRegistrationConsultation,
  type OpsRegistrationMigrationLegacySnapshot,
  type OpsRegistrationTrackStatus,
  type OpsRegistrationTrackSummary,
  type OpsRegistrationObservationTrackSummary,
  type RegistrationSubject,
  type RegistrationWaitingKind,
} from "./registration-track-service"
import {
  getRegistrationConsultationProgressSaveState,
  getRegistrationWaitingDetailsDraft,
} from "./registration-track-model.js"
export { getRegistrationIdentityEditLock } from "./registration-track-model.js"
import { getRegistrationPersistenceErrorMessage } from "./registration-workflow.js"
import { RegistrationSelect } from "./registration-select"
import { registrationClassStatusLabel } from "./registration-class-options"
import { RegistrationClassSelect } from "./registration-class-select"
import { RegistrationSaveButton } from "./registration-save-button"
import { isSelectableRegistrationDirectorName } from "./registration-list-owners"
import type { RegistrationCustomerMessageTarget } from "./registration-customer-message-contract"

import {
  REGISTRATION_WAITING_LABELS,
} from "./registration-workflow-status.js"

export function isRegistrationDirectorCatalogRefreshError(message: string) {
  return message.includes("registration_director_refresh_required")
    || message.includes("registration_director_default_stale")
}

const COMMITTED_REFRESH_ERROR = "저장은 완료됐지만 최신 내용을 불러오지 못했습니다"

function useOwnedDirtyState(dirty: boolean, onDirtyChange?: (dirty: boolean) => void) {
  const reportedRef = useRef(false)
  const callbackRef = useRef(onDirtyChange)
  useEffect(() => {
    callbackRef.current = onDirtyChange
  }, [onDirtyChange])
  useEffect(() => {
    if (reportedRef.current === dirty) return
    reportedRef.current = dirty
    onDirtyChange?.(dirty)
  }, [dirty, onDirtyChange])
  useEffect(() => () => {
    if (reportedRef.current) callbackRef.current?.(false)
  }, [])
}

function focusFirstInvalid(container: HTMLElement | null, selector: string) {
  window.requestAnimationFrame(() => {
    container?.querySelector<HTMLElement>(selector)?.focus()
  })
}

function RegistrationRefreshRecovery({
  pending,
  retrying,
  onRetry,
  ownerLabel = "",
}: {
  pending: boolean
  retrying: boolean
  onRetry: () => void
  ownerLabel?: string
}) {
  if (!pending) return null
  return (
    <Alert className="border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
      <AlertDescription className="flex flex-wrap items-center justify-between gap-2 text-amber-950 dark:text-amber-200">
        <span>{COMMITTED_REFRESH_ERROR}</span>
        <Button type="button" size="sm" variant="outline" aria-label={`${ownerLabel ? `${ownerLabel} ` : ""}최신 내용 다시 불러오기`} onClick={onRetry} disabled={retrying}>최신 내용 다시 불러오기</Button>
      </AlertDescription>
    </Alert>
  )
}

function RegistrationTransitionConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  onOpenChange,
  onConfirm,
}: {
  open: boolean
  title: string
  description: string
  confirmLabel: string
  onOpenChange: (open: boolean) => void
  onConfirm: () => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline">취소</Button>
          </DialogClose>
          <Button type="button" onClick={onConfirm}>{confirmLabel}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export type RegistrationTrackDirectorSectionHandle = {
  saveApplication: (mode: "phone" | "visit", consultation: OpsRegistrationConsultation | null, visit?: RegistrationVisitAppointment) => Promise<boolean>
}

export const RegistrationTrackDirectorSection = forwardRef<RegistrationTrackDirectorSectionHandle, {
  track: OpsRegistrationTrackSummary
  commonRevision?: number
  activeConsultation?: OpsRegistrationConsultation | null
  savedVisit?: RegistrationVisitAppointment | null
  permissions: ActionPermissions
  directorOptions: OpsProfileOption[]
  teacherOptions: OpsTeacherOption[]
  directorCatalogStatus: RegistrationDirectorCatalogStatus
  subjectCapabilities: readonly RegistrationSubjectCapability[]
  onRetryDirectorCatalog?: () => boolean | Promise<boolean>
  onOpenVisit: (trackId: string) => void
  onAppointmentSaved?: (saved: RegistrationAppointmentMutationResponse) => void | Promise<void>
  onReload: (preferredTrackId?: string) => void | Promise<void>
  onWarning: (message: string) => void
  onDirtyChange?: (dirty: boolean) => void
  applicationLocked: boolean
  onReadyChange: (ready: boolean) => void
}>(function RegistrationTrackDirectorSection({
  track,
  commonRevision = 0,
  activeConsultation = null,
  savedVisit = null,
  permissions,
  directorOptions,
  teacherOptions,
  directorCatalogStatus,
  subjectCapabilities,
  onRetryDirectorCatalog,
  onOpenVisit,
  onAppointmentSaved,
  onReload,
  onWarning,
  onDirtyChange,
  applicationLocked,
  onReadyChange,
}, ref) {
  const activeDirectorProfileIds = useMemo(
    () => new Set(
      teacherOptions
        .filter((teacher) => isSelectableRegistrationDirectorName(teacher.label))
        .map((teacher) => teacher.profileId)
        .filter(Boolean),
    ),
    [teacherOptions],
  )
  const availableDirectors = useMemo(() => {
    if (track.subject !== "과학") {
      return directorOptions.filter((profile) => (
        profile.role === "admin"
        && activeDirectorProfileIds.has(profile.id)
        && isSelectableRegistrationDirectorName(profile.label)
      ))
    }
    const configuredProfileId = subjectCapabilities.find((item) => item.subject === "과학" && item.isActive)?.defaultDirectorProfileId || ""
    const linkedScienceProfileIds = new Set(teacherOptions.filter((teacher) => (
      teacher.subjects?.includes("과학팀")
    )).map((teacher) => teacher.profileId).filter(Boolean))
    return directorOptions.filter((profile) => (
      profile.id === configuredProfileId
      && linkedScienceProfileIds.has(profile.id)
      && isSelectableRegistrationDirectorName(profile.label)
    ))
  }, [activeDirectorProfileIds, directorOptions, subjectCapabilities, teacherOptions, track.subject])
  const [directorDraft, setDirectorDraft] = useState({
    trackId: track.id,
    baselineProfileId: track.directorProfileId || "",
    value: track.directorProfileId || "",
  })
  const serverDirectorProfileId = track.directorProfileId || ""
  const directorProfileId = directorDraft.trackId === track.id
    && directorDraft.baselineProfileId === serverDirectorProfileId
    ? directorDraft.value
    : serverDirectorProfileId
  const [savingManual, setSavingManual] = useState(false)
  const [manualDirectorConflictAttempt, setManualDirectorConflictAttempt] = useState<RegistrationConflictComparison<{ profileId: string; label: string }> | null>(null)
  const [refreshPending, setRefreshPending] = useState(false)
  const [refreshRetrying, setRefreshRetrying] = useState(false)
  const [catalogRefreshRequired, setCatalogRefreshRequired] = useState(false)
  const [catalogRefreshing, setCatalogRefreshing] = useState(false)
  const requestKeysRef = useRef(new Map<string, string>())

  const bookedVisitConsultationIncomplete = Boolean(
    track.workflowStatus === "consultation_requested"
    && activeConsultation
    && activeConsultation.trackId === track.id
    && activeConsultation.mode === "visit"
    && (activeConsultation.status === "scheduled" || Boolean(activeConsultation.appointmentId))
    && !savedVisit,
  )
  const unbookedVisitConsultationOpen = Boolean(
    track.workflowStatus === "consultation_requested"
    && activeConsultation
    && activeConsultation.trackId === track.id
    && activeConsultation.mode === "visit"
    && activeConsultation.status === "waiting"
    && !activeConsultation.appointmentId
    && !savedVisit,
  )
  const canEdit = permissions.canManage && !applicationLocked && !bookedVisitConsultationIncomplete
  const currentOptionMissing = Boolean(
    track.directorProfileId && !availableDirectors.some((profile) => profile.id === track.directorProfileId),
  )
  const selectedDirectorIsAvailable = Boolean(directorProfileId)
    && availableDirectors.some((profile) => profile.id === directorProfileId)
  const directorSelectorLocked = refreshPending
  const directorDirty = !directorSelectorLocked && directorProfileId !== serverDirectorProfileId
  const ready = canEdit && selectedDirectorIsAvailable && !manualDirectorConflictAttempt && !refreshPending
  useEffect(() => { onReadyChange(ready) }, [onReadyChange, ready])
  useOwnedDirtyState(
    Boolean(manualDirectorConflictAttempt) || directorDirty,
    onDirtyChange,
  )

  async function saveDirector() {
    if (!ready || !directorDirty || savingManual || unbookedVisitConsultationOpen) return
    if (
      track.workflowStatus === "consultation_requested"
      && activeConsultation
      && activeConsultation.trackId === track.id
      && (activeConsultation.status === "waiting" || activeConsultation.status === "scheduled")
    ) {
      if (activeConsultation.mode === "visit") {
        if (!savedVisit) {
          onWarning("방문상담 예약 정보를 확인한 뒤 다시 저장해 주세요.")
          return
        }
        await saveApplication("visit", activeConsultation, savedVisit)
        return
      }
      await saveApplication("phone", activeConsultation)
      return
    }
    const request = {
      trackId: track.id,
      directorProfileId,
      assignmentSource: "manual" as const,
      ruleKey: null,
      expectedCommonRevision: commonRevision,
    }
    const logicalKey = JSON.stringify(request)
    const attemptedDirector = {
      profileId: directorProfileId,
      label: availableDirectors.find((profile) => profile.id === directorProfileId)?.label || "미지정",
    }
    let requestKey = requestKeysRef.current.get(logicalKey)
    if (!requestKey) {
      requestKey = createRegistrationMutationRequestKey("registration-track-director", track.id)
      requestKeysRef.current.set(logicalKey, requestKey)
    }
    setSavingManual(true)
    try {
      await assignRegistrationTrackDirector({ ...request, requestKey })
      onDirtyChange?.(false)
      requestKeysRef.current.delete(logicalKey)
      setManualDirectorConflictAttempt(null)
    } catch (error) {
      const message = errorMessage(error, "상담 책임자를 저장하지 못했습니다.")
      if (message.includes("registration_common_revision_conflict") || message.includes("refresh_required")) {
        requestKeysRef.current.delete(logicalKey)
        const comparison = beginRegistrationConflictComparison(attemptedDirector)
        setManualDirectorConflictAttempt(comparison)
        try {
          await onReload()
          setManualDirectorConflictAttempt(settleRegistrationConflictComparison(comparison, { succeeded: true }))
          onWarning("상담 책임자 정보가 변경되었습니다. 최신 저장 내용을 확인해 주세요.")
        } catch {
          const refreshMessage = "다른 사용자의 변경을 감지했지만 최신 정보를 다시 불러오지 못했습니다."
          setManualDirectorConflictAttempt(settleRegistrationConflictComparison(comparison, { succeeded: false, error: refreshMessage }))
          setRefreshPending(true)
          onWarning("최신 정보 다시 불러오기를 눌러 주세요.")
        }
      } else if (isRegistrationDirectorCatalogRefreshError(message)) {
        setCatalogRefreshRequired(true)
        onWarning("담당자 기준이 변경되었습니다. 담당자 정보를 다시 불러오세요.")
      } else {
        onWarning(message)
      }
      setSavingManual(false)
      return
    }
    try {
      await onReload()
      setRefreshPending(false)
    } catch {
      setRefreshPending(true)
      onWarning(COMMITTED_REFRESH_ERROR)
    } finally {
      setSavingManual(false)
    }
  }

  async function saveApplication(mode: "phone" | "visit", consultation: OpsRegistrationConsultation | null, visit?: RegistrationVisitAppointment) {
    if (!ready || savingManual || (consultation && consultation.trackId !== track.id)) return false
    if ((mode === "visit") !== Boolean(visit)) return false
    const request = {
      trackId: track.id, mode, directorProfileId,
      ...(visit ? { visit } : {}),
      expectedWorkflowRevision: track.workflowRevision,
      expectedDirectorProfileId: track.directorProfileId,
      expectedConsultationId: consultation?.id ?? null,
      expectedConsultationUpdatedAt: consultation?.updatedAt ?? null,
    }
    const logicalKey = JSON.stringify(request)
    const attemptedDirector = {
      profileId: directorProfileId,
      label: availableDirectors.find((profile) => profile.id === directorProfileId)?.label || "미지정",
    }
    let requestKey = requestKeysRef.current.get(logicalKey)
    if (!requestKey) {
      requestKey = createRegistrationMutationRequestKey("registration-consultation-application", track.id)
      requestKeysRef.current.set(logicalKey, requestKey)
    }
    setSavingManual(true)
    let saved: RegistrationConsultationApplicationResult
    try {
      saved = await saveRegistrationConsultationApplication({ ...request, requestKey })
      onDirtyChange?.(false)
      requestKeysRef.current.delete(logicalKey)
      setManualDirectorConflictAttempt(null)
    } catch (error) {
      const message = errorMessage(error, "상담 신청을 저장하지 못했습니다.")
      if (message.includes("registration_common_revision_conflict") || message.includes("refresh_required")
        || message.includes("registration_appointment_revision_conflict")) {
        requestKeysRef.current.delete(logicalKey)
        const comparison = beginRegistrationConflictComparison(attemptedDirector)
        setManualDirectorConflictAttempt(comparison)
        try {
          await onReload()
          setManualDirectorConflictAttempt(settleRegistrationConflictComparison(comparison, { succeeded: true }))
          onWarning("상담 정보가 변경되었습니다. 최신 저장 내용을 확인해 주세요.")
        } catch {
          const refreshMessage = "다른 사용자의 변경을 감지했지만 최신 정보를 다시 불러오지 못했습니다."
          setManualDirectorConflictAttempt(settleRegistrationConflictComparison(comparison, { succeeded: false, error: refreshMessage }))
          setRefreshPending(true)
          onWarning("최신 정보 다시 불러오기를 눌러 주세요.")
        }
      } else if (message.includes("registration_visit_reassign_requires_reschedule")) {
        onOpenVisit(track.id)
        onWarning("방문상담 예약에서 담당 원장을 다시 확인하세요.")
      } else if (isRegistrationDirectorCatalogRefreshError(message)) {
        setCatalogRefreshRequired(true)
        onWarning("담당자 기준이 변경되었습니다. 담당자 정보를 다시 불러오세요.")
      } else {
        onWarning(message)
      }
      setSavingManual(false)
      return false
    }
    if (saved.booking) {
      try {
        await onAppointmentSaved?.(saved.booking)
      } catch {
        onWarning("방문 예약은 저장됐지만 일정표를 새로고침하지 못했습니다.")
      }
    }
    try {
      await onReload()
      setRefreshPending(false)
    } catch {
      setRefreshPending(true)
      onWarning(COMMITTED_REFRESH_ERROR)
    } finally {
      setSavingManual(false)
    }
    return true
  }

  useImperativeHandle(ref, () => ({ saveApplication }))

  async function retryDirectorRefresh() {
    if (!refreshPending || refreshRetrying) return
    setRefreshRetrying(true)
    try {
      await onReload()
      setRefreshPending(false)
      setManualDirectorConflictAttempt((current) => current
        ? settleRegistrationConflictComparison(current, { succeeded: true })
        : current)
    } catch {
      onWarning(COMMITTED_REFRESH_ERROR)
    } finally {
      setRefreshRetrying(false)
    }
  }

  async function retryDirectorCatalog() {
    if (!onRetryDirectorCatalog || catalogRefreshing) return
    setCatalogRefreshing(true)
    try {
      const refreshed = await onRetryDirectorCatalog()
      if (refreshed === false) {
        onWarning("최신 담당자 정보를 불러오지 못했습니다. 다시 시도하세요.")
        return
      }
      setCatalogRefreshRequired(false)
    } catch (error) {
      const message = errorMessage(error, "최신 담당자 정보를 불러오지 못했습니다. 다시 시도하세요.")
      onWarning(message)
    } finally {
      setCatalogRefreshing(false)
    }
  }

  const catalogNeedsRetry = directorCatalogStatus !== "loading"
    && (catalogRefreshRequired || directorCatalogStatus === "error" || directorCatalogStatus === "partial")

  return (
    <section
      data-registration-consultation-director-field=""
      className="grid min-w-0 gap-2"
      aria-label={`${track.subject} 상담 책임자`}
    >
      <RegistrationRefreshRecovery pending={refreshPending} retrying={refreshRetrying} onRetry={() => void retryDirectorRefresh()} ownerLabel={track.subject} />
      {manualDirectorConflictAttempt ? (
        <Alert className="w-full border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertTitle>상담 책임자 변경 충돌</AlertTitle>
          <AlertDescription className="grid justify-items-stretch gap-3 text-amber-950 dark:text-amber-200">
            <div className="grid gap-2 sm:grid-cols-2">
              <div><div className="text-xs font-medium">내가 선택한 담당자</div><div>{manualDirectorConflictAttempt.attempted.label}</div></div>
              <div><div className="text-xs font-medium">최신 저장 담당자</div><div>{manualDirectorConflictAttempt.latestReady ? track.directorName || "미지정" : "최신 정보 다시 불러오기 필요"}</div></div>
            </div>
            {manualDirectorConflictAttempt.refreshError ? <p className="text-xs">{manualDirectorConflictAttempt.refreshError}</p> : null}
            {manualDirectorConflictAttempt.latestReady ? <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
              <Button type="button" size="sm" variant="outline" aria-label={`${track.subject} 최신 담당자 사용`} onClick={() => {
                setDirectorDraft({ trackId: track.id, baselineProfileId: serverDirectorProfileId, value: serverDirectorProfileId })
                setManualDirectorConflictAttempt(null)
              }}>최신 담당자 사용</Button>
              <Button type="button" size="sm" aria-label={`${track.subject} 내 담당자 선택 다시 적용`} onClick={() => {
                setDirectorDraft({ trackId: track.id, baselineProfileId: serverDirectorProfileId, value: manualDirectorConflictAttempt.attempted.profileId })
                setManualDirectorConflictAttempt(null)
              }}>내 선택 다시 적용</Button>
            </div> : null}
          </AlertDescription>
        </Alert>
      ) : null}
      <div className="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
        <Label className="grid min-w-0 gap-1.5">
          <span><span aria-hidden="true" className="text-destructive">*</span> 상담 책임자 <span className="text-xs font-normal text-muted-foreground">({track.subject})</span><span className="sr-only">필수 입력</span></span>
          {canEdit ? (
            <RegistrationSelect
              aria-label={`${track.subject} 상담 책임자 선택`}
              required
              aria-required="true"
              value={directorProfileId}
              placeholder="미지정"
              options={[
                { value: "", label: "미지정" },
                ...(currentOptionMissing
                  ? [{ value: track.directorProfileId || "", label: track.directorName || "현재 담당 원장" }]
                  : []),
                ...availableDirectors.map((profile) => ({ value: profile.id, label: profile.label })),
              ]}
              onValueChange={(value) => {
                setManualDirectorConflictAttempt(null)
                setDirectorDraft({
                  trackId: track.id,
                  baselineProfileId: serverDirectorProfileId,
                  value,
                })
              }}
              disabled={Boolean(manualDirectorConflictAttempt) || directorSelectorLocked || savingManual}
            />
          ) : (
            <span className="flex h-9 items-center text-sm font-medium text-foreground">{track.directorName || "담당자 지정 필요"}</span>
          )}
        </Label>
        {canEdit ? (
          <RegistrationSaveButton
            type="button"
            size="form"
            dirty={directorDirty}
            saving={savingManual}
            blocked={!ready || !directorDirty || unbookedVisitConsultationOpen}
            actionLabel="담당자 저장"
            cleanLabel={track.directorProfileId ? "저장됨" : "담당자를 선택하세요"}
            aria-label={`${track.subject} 상담 책임자 저장`}
            onClick={() => void saveDirector()}
          />
        ) : null}
      </div>
      {directorCatalogStatus === "loading" ? (
        <span role="status" className="text-xs text-muted-foreground">담당자 정보 확인 중</span>
      ) : null}
      {catalogNeedsRetry ? (
        <Button type="button" variant="ghost" size="sm" aria-label={`${track.subject} 담당자 정보 다시 불러오기`} onClick={() => void retryDirectorCatalog()} disabled={!onRetryDirectorCatalog || catalogRefreshing || refreshPending}>
          담당자 정보 다시 불러오기
        </Button>
      ) : null}
    </section>
  )
})

const REGISTRATION_HISTORY_DATE_FORMATTER = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
})

function formatRegistrationDateTime(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? "미정" : REGISTRATION_HISTORY_DATE_FORMATTER.format(date)
}

export type RegistrationMigrationAssignment = {
  group: "level_test" | "consultation" | "placement"
  trackId: string | null
  preserveAsCommonHistory: boolean
}

export type RegistrationMigrationTrackState = {
  trackId: string
  targetStatus:
    | "inquiry"
    | "level_test_scheduled"
    | "consultation_waiting"
    | "visit_consultation_scheduled"
    | "waiting"
    | "enrollment_decided"
    | "enrollment_processing"
    | "registered"
    | "not_registered"
    | "inquiry_closed"
  waitingKind?: Exclude<RegistrationWaitingKind, "">
  classId?: string
}

export type RegistrationTrackActionPermissions = {
  canManage: boolean
  canCompleteConsultation: boolean
  canEditConsultationResult?: boolean
  readOnly: boolean
}

type ActionPermissions = RegistrationTrackActionPermissions

type SubmissionKeys = {
  getOrCreate: (kind: string, entityId: string) => string
  clear: (kind: string, entityId: string) => void
}

export const REGISTRATION_TRACK_STATUS_LABELS: Record<OpsRegistrationTrackStatus, string> = {
  inquiry: "문의",
  migration_review: "과목 확인 필요",
  level_test_scheduled: "레벨테스트 예약",
  level_test_in_progress: "레벨테스트 진행",
  consultation_waiting: "전화상담 대기",
  visit_consultation_scheduled: "방문상담 예약",
  waiting: "대기",
  enrollment_decided: "등록 결정",
  enrollment_processing: "등록 처리",
  registered: "등록 완료",
  not_registered: "미등록 완료",
  inquiry_closed: "문의 완료",
}
const STATUS_LABELS = REGISTRATION_TRACK_STATUS_LABELS

// These specialized intake and history-resolution flows retain their explicit
// term-specific routing data. The consultation progress selector itself offers one opening option.
const LEGACY_WAITING_ROUTING_OPTIONS: Array<{ value: Exclude<RegistrationWaitingKind, "">; label: string }> = [
  { value: "current_class", label: "현재 학기 수강반 대기" },
  { value: "current_term_opening", label: "현재 학기 개강반 대기" },
  { value: "next_term_opening", label: "다음 학기 개강반 대기" },
]

const CONSULTATION_OUTCOME_OPTIONS = [
  { value: "undecided", label: "미정" },
  { value: "waiting", label: "대기" },
  { value: "observation", label: "청강" },
  { value: "enrollment", label: "등록" },
  { value: "not_registered", label: "미등록" },
] as const

const MIGRATION_GROUPS = [
  {
    key: "level_test" as const,
    label: "레벨테스트 이력",
    presence: "levelTest" as const,
    fields: ["levelTestAt", "levelTestCompletedAt", "levelTestPlace", "levelTestMaterialLink", "levelTestResult"] as const,
  },
  {
    key: "consultation" as const,
    label: "상담 이력",
    presence: "consultation" as const,
    fields: ["visitConsultationAt", "consultationAt", "visitConsultationPlace"] as const,
  },
  {
    key: "placement" as const,
    label: "등록·배치 이력",
    presence: "placement" as const,
    fields: ["studentId", "classId", "textbookId", "classStartDate", "classStartSession", "admissionNoticeSent", "makeeduRegistered", "makeeduInvoiceSent", "paymentChecked"] as const,
  },
]

function errorMessage(error: unknown, fallback: string) {
  const rawMessage = error instanceof Error && error.message
    ? error.message
    : error && typeof error === "object" && "message" in error
      ? String((error as { message?: unknown }).message || "")
      : ""
  return getRegistrationPersistenceErrorMessage({ message: rawMessage }, rawMessage || fallback)
}

function useSubmissionKeys(): SubmissionKeys {
  const keysRef = useRef(new Map<string, string>())
  return {
    getOrCreate(kind, entityId) {
      const logicalKey = `${kind}:${entityId}`
      const current = keysRef.current.get(logicalKey)
      if (current) return current
      const next = createRegistrationMutationRequestKey(kind)
      keysRef.current.set(logicalKey, next)
      return next
    },
    clear(kind, entityId) {
      keysRef.current.delete(`${kind}:${entityId}`)
    },
  }
}

function legacyText(
  legacy: OpsRegistrationMigrationLegacySnapshot | null,
  fields: ReadonlyArray<keyof OpsRegistrationMigrationLegacySnapshot>,
) {
  if (!legacy) return ""
  return fields
    .map((field) => legacy[field])
    .filter((value) => value === true || (typeof value === "string" && value.trim() !== ""))
    .map((value) => String(value))
    .join(" · ")
}

function hasLegacyLevelTestReservation(legacy: OpsRegistrationMigrationLegacySnapshot | null) {
  return Boolean(legacy?.levelTestAt && legacy.levelTestPlace)
}

function hasLegacyVisitReservation(legacy: OpsRegistrationMigrationLegacySnapshot | null) {
  return Boolean(legacy?.visitConsultationAt && legacy.visitConsultationPlace)
}

function SubjectClassSelect({
  subject,
  value,
  onChange,
  classOptions,
  disabled,
  required,
}: {
  subject: RegistrationSubject
  value: string
  onChange: (value: string) => void
  classOptions: OpsClassOption[]
  disabled?: boolean
  required?: boolean
}) {
  const matchingClasses = classOptions.filter((option) => option.subject === subject)
  return (
    <RegistrationClassSelect
      label={`${subject} 수업 선택`}
      value={value}
      classes={matchingClasses}
      required={required}
      onValueChange={onChange}
      disabled={disabled}
    />
  )
}

function InquiryStageEditor({
  track,
  permissions,
  classOptions,
  onReload,
  onWarning,
  onOpenLevelTest,
  onDirtyChange,
}: {
  track: OpsRegistrationTrackSummary
  permissions: ActionPermissions
  classOptions: OpsClassOption[]
  onReload: () => void | Promise<void>
  onWarning: (message: string) => void
  onOpenLevelTest: () => void
  onDirtyChange?: (dirty: boolean) => void
}) {
  const [waitingKind, setWaitingKind] = useState<RegistrationWaitingKind>("current_term_opening")
  const [classId, setClassId] = useState("")
  const [saving, setSaving] = useState(false)
  const [refreshPending, setRefreshPending] = useState(false)
  const [validationError, setValidationError] = useState("")
  const [confirmingInquiryClose, setConfirmingInquiryClose] = useState(false)
  const sectionRef = useRef<HTMLElement | null>(null)
  const submissionKeys = useSubmissionKeys()
  useOwnedDirtyState(
    !refreshPending && (waitingKind !== "current_term_opening" || Boolean(classId)),
    onDirtyChange,
  )

  async function route(destination: "consultation_waiting" | "waiting" | "inquiry_closed") {
    if (saving || refreshPending || !permissions.canManage) return
    if (destination === "consultation_waiting" && !track.directorProfileId) {
      onWarning(`[${track.subject}] 상담 책임자를 먼저 지정하세요.`)
      return
    }
    if (destination === "waiting" && (!waitingKind || (waitingKind === "current_class" && !classId))) {
      setValidationError("대기 종류와 필요한 수업을 선택하세요.")
      focusFirstInvalid(sectionRef.current, waitingKind ? `[aria-label="${track.subject} 수업 선택"]` : `[aria-label="${track.subject} 대기 종류"]`)
      return
    }
    const kind = `registration-inquiry-${destination}`
    const requestKey = submissionKeys.getOrCreate(kind, track.id)
    setSaving(true)
    try {
      await routeRegistrationInquiry({
        trackId: track.id,
        destination,
        waitingKind: destination === "waiting" ? waitingKind : "",
        classId: destination === "waiting" && waitingKind === "current_class" ? classId : "",
        requestKey,
      })
      submissionKeys.clear(kind, track.id)
      onDirtyChange?.(false)
      setRefreshPending(true)
      try {
        await onReload()
        setRefreshPending(false)
      } catch {
        onWarning(COMMITTED_REFRESH_ERROR)
      }
    } catch (error) {
      onWarning(errorMessage(error, "문의 다음 단계를 저장하지 못했습니다."))
    } finally {
      setSaving(false)
    }
  }

  async function retryRefresh() {
    setSaving(true)
    try {
      await onReload()
      setRefreshPending(false)
    } catch {
      onWarning("최신 내용을 불러오지 못했습니다. 잠시 후 다시 시도하세요.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <section ref={sectionRef} className="grid min-w-0 gap-3 rounded-md border p-3" aria-label={`${track.subject} 문의 처리`}>
      <div>
        <h3 className="text-sm font-semibold">[{track.subject}] 문의 다음 단계</h3>
        <p className="text-xs text-muted-foreground">과목별로 다음 업무를 선택합니다.</p>
      </div>
      <RegistrationRefreshRecovery pending={refreshPending} retrying={saving} onRetry={() => void retryRefresh()} ownerLabel={track.subject} />
      {permissions.canManage && !refreshPending ? (
        <>
          <div className="grid gap-2 sm:grid-cols-2">
            <RegistrationSelect
              aria-label={`${track.subject} 대기 종류`}
              className="h-9"
              value={waitingKind}
              placeholder="대기 종류 선택"
              options={LEGACY_WAITING_ROUTING_OPTIONS}
              onValueChange={(value) => setWaitingKind(value as RegistrationWaitingKind)}
              disabled={saving}
            />
            {waitingKind === "current_class" ? (
              <SubjectClassSelect subject={track.subject} value={classId} onChange={setClassId} classOptions={classOptions} disabled={saving} />
            ) : null}
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <Button type="button" variant="outline" aria-label={`${track.subject} 레벨테스트 예약`} onClick={onOpenLevelTest} disabled={saving}>
              레벨테스트 예약
            </Button>
            <Button type="button" variant="outline" aria-label={`${track.subject} 바로 상담`} onClick={() => void route("consultation_waiting")} disabled={saving || !track.directorProfileId} title={!track.directorProfileId ? "상담 책임자 지정 필요" : undefined}>
              바로 상담
            </Button>
            <Button type="button" variant="outline" aria-label={`${track.subject} 대기`} onClick={() => void route("waiting")} disabled={saving}>
              대기
            </Button>
            <Button type="button" variant="ghost" aria-label={`${track.subject} 문의만 완료`} onClick={() => setConfirmingInquiryClose(true)} disabled={saving}>
              문의만 완료
            </Button>
          </div>
        </>
      ) : !refreshPending ? <p className="text-sm text-muted-foreground">관리 권한이 있는 사용자만 다음 단계를 결정할 수 있습니다.</p> : null}
      {validationError ? <p role="alert" className="text-xs text-destructive">{validationError}</p> : null}
      <RegistrationTransitionConfirmDialog
        open={confirmingInquiryClose}
        title={`${track.subject} 문의 완료`}
        description="이 과목의 문의를 완료 처리합니다."
        confirmLabel="문의 완료"
        onOpenChange={setConfirmingInquiryClose}
        onConfirm={() => {
          setConfirmingInquiryClose(false)
          void route("inquiry_closed")
        }}
      />
    </section>
  )
}

export function RegistrationWaitingDetailsEditor({
  track, target, permissions, classOptions, onReload, onWarning, onDirtyChange, onOpenCustomerMessage,
}: {
  track: OpsRegistrationTrackSummary | OpsRegistrationObservationTrackSummary
  target?: "waiting" | "waiting_current"
  permissions: ActionPermissions
  classOptions: OpsClassOption[]
  onReload: () => void | Promise<void>
  onWarning: (message: string) => void
  onDirtyChange?: (dirty: boolean) => void
  onOpenCustomerMessage?: (target: RegistrationCustomerMessageTarget) => void
}) {
  const saved = getRegistrationWaitingDetailsDraft(track)
  const currentClass = target ? target === "waiting_current" : track.workflowStatus === "waiting_current_class"
  const waitingKind = currentClass ? "current_class"
    : track.workflowStatus === "waiting_next_opening" || saved.waitingKind === "next_term_opening"
      ? "next_term_opening" : "current_term_opening"
  const label = REGISTRATION_WAITING_LABELS[waitingKind]
  const matchesSaved = saved.waitingKind === waitingKind
  const initialClassId = currentClass && matchesSaved ? saved.classId : ""
  const [draft, setDraft] = useState<{ classId: string; revision: number } | null>(null)
  const [saving, setSaving] = useState(false)
  const [refreshPending, setRefreshPending] = useState(false)
  const submissionKeys = useSubmissionKeys()
  const classId = draft?.classId ?? initialClassId
  const waitingDirty = !refreshPending && classId !== initialClassId
  const staleDraft = waitingDirty && draft?.revision !== track.workflowRevision
  const savedWaitingComplete = matchesSaved && isRegistrationWaitingMessageSourceComplete(track)
  const bookingActive = track.observationCurrentStatus === "scheduled"
    || (track.observationCurrentStatus === "attended_feedback_pending" && track.workflowStatus !== "observation_completed")
  const allowed = permissions.canManage && !track.migrationReviewRequired && !bookingActive && [
    "inquiry", "level_test_requested", "level_test_completed", "consultation_requested", "consultation_completed",
    "waiting_current_class", "waiting_new_class", "waiting_next_opening", "observation_completed",
  ].includes(track.workflowStatus)
  const activeClasses = classOptions.filter((item) => item.subject === track.subject && registrationClassStatusLabel(item.status) === "개강")
  const ready = !currentClass || activeClasses.some((item) => item.id === classId)
  useOwnedDirtyState(waitingDirty, onDirtyChange)

  async function saveWaitingDetails(clear = false) {
    if (saving || refreshPending || staleDraft || !allowed) return
    if (clear ? !savedWaitingComplete : !ready || (savedWaitingComplete && !waitingDirty)) return
    const request: Omit<Parameters<typeof saveRegistrationWaitingDetails>[0], "requestKey"> = {
      trackId: track.id,
      waitingKind: clear ? "" as const : waitingKind,
      classId: clear ? "" : classId,
      retakeDecision: clear ? "" as const : saved.retakeDecision,
      expectedWorkflowRevision: draft?.revision ?? track.workflowRevision,
    }
    const kind = "registration-waiting-details"
    const key = JSON.stringify(request)
    const requestKey = submissionKeys.getOrCreate(kind, key)
    setSaving(true)
    try {
      await saveRegistrationWaitingDetails({ ...request, requestKey })
      submissionKeys.clear(kind, key)
      setDraft(null)
      onDirtyChange?.(false)
      setRefreshPending(true)
      await retryRefresh()
    } catch (error) {
      onWarning(errorMessage(error, "대기 정보를 저장하지 못했습니다."))
    } finally {
      setSaving(false)
    }
  }

  async function retryRefresh() {
    setSaving(true)
    try {
      await onReload()
      setRefreshPending(false)
    } catch {
      onWarning(COMMITTED_REFRESH_ERROR)
    } finally {
      setSaving(false)
    }
  }

  return (
    <section data-registration-action-owner={`${track.subject}:${waitingKind}`} className="grid min-w-0 gap-3" aria-label={`${track.subject} ${label}`}>
      <RegistrationRefreshRecovery pending={refreshPending} retrying={saving} onRetry={() => void retryRefresh()} ownerLabel={track.subject} />
      {!refreshPending && currentClass ? (
        <div className="grid gap-2">
          <SubjectClassSelect subject={track.subject} value={classId} classOptions={activeClasses} required
            disabled={!allowed || saving || staleDraft}
            onChange={(value) => setDraft(value === initialClassId ? null : {classId: value, revision: track.workflowRevision})}
          />
        </div>
      ) : null}
      {staleDraft ? (
        <div role="status" className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          저장된 대기 정보가 변경되었습니다.
          <Button type="button" size="form" variant="outline" onClick={() => setDraft(null)}>최신 정보 사용</Button>
        </div>
      ) : null}
      {!refreshPending && allowed ? (
        <div className="flex flex-wrap justify-end gap-2">
          <RegistrationSaveButton
            type="button"
            dirty={waitingDirty || !savedWaitingComplete}
            saving={saving}
            blocked={!ready || staleDraft}
            actionLabel={`${label} 저장`}
            aria-label={`${track.subject} ${label} 저장`}
            onClick={() => void saveWaitingDetails()}
          />
          {waitingDirty || savedWaitingComplete ? (
            <Button type="button" size="form" variant="outline" disabled={saving || staleDraft}
              onClick={() => waitingDirty ? setDraft(null) : void saveWaitingDetails(true)}>
              {waitingDirty ? "변경 취소" : "대기 취소"}
            </Button>
          ) : null}
          {savedWaitingComplete && onOpenCustomerMessage ? (
            <Button type="button" size="form" variant="outline" disabled={waitingDirty || saving || refreshPending}
              onClick={() => onOpenCustomerMessage({ messageKind: "waiting_notice", sourceId: track.id })}>
              대기 안내 알림톡
            </Button>
          ) : null}
        </div>
      ) : !refreshPending ? <p className="text-sm text-muted-foreground">{savedWaitingComplete ? "저장됨" : "현재 대기 신청을 변경할 수 없습니다."}</p> : null}
    </section>
  )
}

function TerminalStageEditor({
  track,
  permissions,
  onReload,
  onWarning,
  onDirtyChange,
}: {
  track: OpsRegistrationTrackSummary
  permissions: ActionPermissions
  onReload: () => void | Promise<void>
  onWarning: (message: string) => void
  onDirtyChange?: (dirty: boolean) => void
}) {
  const [reason, setReason] = useState("")
  const [saving, setSaving] = useState(false)
  const [refreshPending, setRefreshPending] = useState(false)
  const [validationError, setValidationError] = useState("")
  const reasonRef = useRef<HTMLInputElement | null>(null)
  const submissionKeys = useSubmissionKeys()
  useOwnedDirtyState(!refreshPending && Boolean(reason), onDirtyChange)

  async function reopen(destination: "inquiry" | "consultation_waiting") {
    if (!permissions.canManage || saving || refreshPending) return
    if (!reason.trim()) {
      setValidationError("재개 사유를 입력하세요.")
      window.requestAnimationFrame(() => reasonRef.current?.focus())
      return
    }
    if (destination === "consultation_waiting" && !track.directorProfileId) {
      onWarning(`[${track.subject}] 상담 책임자를 먼저 지정하세요.`)
      return
    }
    const kind = `registration-reopen-${destination}`
    const logicalDraft = JSON.stringify({ trackId: track.id, destination, reason: reason.trim() })
    const requestKey = submissionKeys.getOrCreate(kind, logicalDraft)
    setSaving(true)
    try {
      await reopenRegistrationTrack({
        trackId: track.id,
        destination,
        reason: reason.trim(),
        requestKey,
      })
      submissionKeys.clear(kind, logicalDraft)
      onDirtyChange?.(false)
      setRefreshPending(true)
      try {
        await onReload()
        setRefreshPending(false)
      } catch {
        onWarning(COMMITTED_REFRESH_ERROR)
      }
    } catch (error) {
      onWarning(errorMessage(error, "완료된 과목을 다시 열지 못했습니다."))
    } finally {
      setSaving(false)
    }
  }

  async function retryRefresh() {
    setSaving(true)
    try {
      await onReload()
      setRefreshPending(false)
    } catch {
      onWarning("최신 내용을 불러오지 못했습니다. 잠시 후 다시 시도하세요.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="grid min-w-0 gap-3 rounded-md bg-muted/25 p-3" aria-label={`${track.subject} 완료 결과`}>
      <div>
        <h3 className="text-sm font-semibold">[{track.subject}] {STATUS_LABELS[track.status]}</h3>
        <p className="text-xs text-muted-foreground">추가 진행이 필요한 경우 사유를 남기고 다시 엽니다.</p>
      </div>
      <RegistrationRefreshRecovery pending={refreshPending} retrying={saving} onRetry={() => void retryRefresh()} ownerLabel={track.subject} />
      {permissions.canManage && !refreshPending ? (
        <>
          <Input ref={reasonRef} aria-label={`${track.subject} 재개 사유`} value={reason} onChange={(event) => { setReason(event.target.value); setValidationError("") }} placeholder="재개 사유" disabled={saving} />
          <div className="grid gap-2 sm:grid-cols-2">
            <Button type="button" variant="outline" aria-label={`${track.subject} 문의로 다시 열기`} onClick={() => void reopen("inquiry")} disabled={saving}>
              문의로 다시 열기
            </Button>
            <Button type="button" aria-label={`${track.subject} 전화상담으로 다시 열기`} onClick={() => void reopen("consultation_waiting")} disabled={saving || !track.directorProfileId} title={!track.directorProfileId ? "상담 책임자 지정 필요" : undefined}>
              전화상담으로 다시 열기
            </Button>
          </div>
        </>
      ) : null}
      {validationError ? <p role="alert" className="text-xs text-destructive">{validationError}</p> : null}
    </section>
  )
}

export function RegistrationTrackStageEditor({
  track,
  permissions,
  classOptions,
  onReload,
  onWarning,
  onOpenLevelTest,
  onOpenVisit,
  activeConsultation,
  visitAppointment,
  onDirtyChange,
}: {
  track: OpsRegistrationTrackSummary
  permissions: ActionPermissions
  classOptions: OpsClassOption[]
  onReload: () => void | Promise<void>
  onWarning: (message: string) => void
  onOpenLevelTest: () => void
  onOpenVisit: () => void
  activeConsultation: OpsRegistrationConsultation | null
  visitAppointment: OpsRegistrationAppointment | null
  onDirtyChange?: (dirty: boolean) => void
}) {
  if (track.status === "inquiry") {
    return <InquiryStageEditor track={track} permissions={permissions} classOptions={classOptions} onReload={onReload} onWarning={onWarning} onOpenLevelTest={onOpenLevelTest} onDirtyChange={onDirtyChange} />
  }
  if (track.status === "waiting") {
    return <RegistrationWaitingDetailsEditor track={track} permissions={permissions} classOptions={classOptions} onReload={onReload} onWarning={onWarning} onDirtyChange={onDirtyChange} />
  }
  if (track.status === "consultation_waiting") {
    return (
      <section className="grid min-w-0 gap-3" aria-label={`${track.subject} 상담 대기`}>
        <h3 className="text-sm font-semibold">전화상담 대기</h3>
        <dl className="grid gap-2 text-sm">
          <div><dt className="text-xs text-muted-foreground">전화상담 대기 기준일시</dt><dd className="mt-1 font-medium">{formatRegistrationDateTime(activeConsultation?.readyAt || "")}</dd></div>
        </dl>
        {permissions.canManage ? (
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" aria-label={`${track.subject} 방문상담 예약`} variant="outline" onClick={onOpenVisit}>방문상담 예약</Button>
          </div>
        ) : null}
      </section>
    )
  }
  if (["level_test_scheduled", "level_test_in_progress"].includes(track.status)) {
    return (
      <section className="grid min-w-0 gap-3" aria-label={`${track.subject} 레벨테스트 관리`}>
        <h3 className="text-sm font-semibold">{STATUS_LABELS[track.status]}</h3>
      </section>
    )
  }
  if (track.status === "visit_consultation_scheduled") {
    return (
      <section className="grid min-w-0 gap-3" aria-label={`${track.subject} 방문상담 관리`}>
        <h3 className="text-sm font-semibold">방문상담 예약</h3>
        {visitAppointment ? (
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            <div><dt className="text-xs text-muted-foreground">방문상담 일시</dt><dd className="mt-1 font-medium">{formatRegistrationDateTime(visitAppointment.scheduledAt)}</dd></div>
            <div><dt className="text-xs text-muted-foreground">방문상담 장소</dt><dd className="mt-1 font-medium">{visitAppointment.place || "미정"}</dd></div>
          </dl>
        ) : null}
      </section>
    )
  }
  if (["not_registered", "inquiry_closed"].includes(track.status)) {
    return <TerminalStageEditor track={track} permissions={permissions} onReload={onReload} onWarning={onWarning} onDirtyChange={onDirtyChange} />
  }
  if (["enrollment_decided", "enrollment_processing", "registered"].includes(track.status)) {
    return null
  }
  return null
}

export function RegistrationEnrollmentTrackEditor({
  detail,
  track,
  viewerId,
  active,
  observationDecision,
  permissions,
  classOptions,
  textbookOptions,
  loadTextbooks,
  onReload,
  onWarning,
  onDirtyChange,
}: {
  detail: OpsRegistrationCaseDetail
  track: OpsRegistrationTrackSummary
  viewerId: string
  active: boolean
  observationDecision?: RegistrationEnrollmentEditorProps["observationDecision"]
  permissions: RegistrationTrackActionPermissions
  classOptions: OpsClassOption[]
  textbookOptions: OpsTextbookOption[]
  loadTextbooks?: RegistrationTextbookLoader
  onReload: () => void | Promise<void>
  onWarning: (message: string) => void
  onDirtyChange?: (scope: RegistrationEnrollmentDirtyScope, dirty: boolean) => void
}) {
  return (
    <RegistrationEnrollmentEditor
      key={`enrollment:${detail.task.id}:${track.id}:${viewerId}`}
      taskId={detail.task.id}
      viewerId={viewerId}
      active={active}
      observationDecision={observationDecision}
      track={track}
      enrollments={detail.enrollments}
      admissionBatches={detail.admissionBatches}
      classes={classOptions}
      textbooks={textbookOptions}
      loadTextbooks={loadTextbooks}
      permissions={permissions}
      onReload={onReload}
      onWarning={onWarning}
      onDirtyChange={onDirtyChange}
    />
  )
}

type ConsultationProgressSection = "waiting" | "observation" | "registration"
type ConsultationResultSaved = {trackId: string; section: ConsultationProgressSection}
const PROTECTED_CONSULTATION_WORKFLOW_STAGES = new Set([
  "waiting_current_class", "waiting_new_class", "waiting_next_opening", "enrollment_requested",
  "observation_requested", "observation_booking_pending", "observation_feedback_pending", "observation_completed",
  "payment_in_progress", "registered", "not_registered", "inquiry_only",
])

export type RegistrationConsultationOutcomeEditorProps = {
  subject: RegistrationSubject
  consultation: OpsRegistrationConsultation
  track: OpsRegistrationCaseDetail["tracks"][number] | OpsRegistrationObservationTrackSummary
  editable: boolean
  onReload: () => void | Promise<void>
  onWarning: (message: string) => void
  onDirtyChange?: (dirty: boolean) => void
  onProgressSaved?: (input: ConsultationResultSaved) => void
}

export function RegistrationConsultationOutcomeEditor({
  subject,
  consultation,
  track,
  editable,
  onReload,
  onWarning,
  onDirtyChange,
  onProgressSaved,
}: RegistrationConsultationOutcomeEditorProps): JSX.Element {
  type Outcome = OpsRegistrationConsultation["outcome"] | ""
  type Draft = { outcome: Outcome; note: string; outcomeChoiceTouched: boolean; revision: number | null; updatedAt: string }
  const visitBookingMissing = consultation.mode === "visit" && consultation.status !== "completed" && !consultation.appointmentId
  const protectedStage = PROTECTED_CONSULTATION_WORKFLOW_STAGES.has(track.workflowStatus)
  const observationFactHidden = track.observationSummaryVisible === false
  const bookingBlocksOtherOutcomes = Boolean(track.observationCurrentStatus && track.observationCurrentStatus !== "canceled")
  function canChooseOutcome(outcome: Outcome) {
    return !visitBookingMissing && !protectedStage && !observationFactHidden && (!bookingBlocksOtherOutcomes
      || (outcome === "observation" && (track.observationCurrentStatus === "scheduled" || track.workflowStatus === "observation_requested")))
  }
  const [storedDraft, setDraft] = useState<Draft | null>(null)
  const [resultError, setResultError] = useState("")
  const resultErrorRef = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (resultError) resultErrorRef.current?.scrollIntoView({ block: "nearest" })
  }, [resultError])
  const draft = storedDraft?.revision != null ? storedDraft : {
    outcome: consultation.outcome || "",
    note: storedDraft?.note ?? consultation.note ?? "",
    outcomeChoiceTouched: false,
    revision: null,
    updatedAt: consultation.updatedAt,
  } satisfies Draft
  const { outcome, note } = draft
  const [saving, setSaving] = useState(false)
  const [refreshPending, setRefreshPending] = useState(false)
  const submissionKeys = useSubmissionKeys()
  function evaluateDraft(candidate: Draft) {
    return getRegistrationConsultationProgressSaveState({
      savedOutcome: consultation.outcome,
      draftOutcome: candidate.outcome,
      savedNote: consultation.note,
      draftNote: candidate.note,
      canEdit: editable,
      outcomeChoiceTouched: candidate.outcomeChoiceTouched,
      workflowStatus: track.workflowStatus,
      allowProgressSelection: canChooseOutcome(candidate.outcome),
    })
  }
  const saveState = evaluateDraft(draft)
  const staleDraft = draft.revision !== null && (draft.revision !== track.workflowRevision || draft.updatedAt !== consultation.updatedAt)
  const blockedOutcome = outcome !== (consultation.outcome || "") && !canChooseOutcome(outcome)
  function updateDraft(patch: Partial<Draft>) {
    setResultError("")
    const candidate = { ...draft, ...patch }
    const revision = evaluateDraft(candidate).dirty ? draft.revision ?? track.workflowRevision : null
    setDraft({ ...candidate, revision, outcomeChoiceTouched: revision !== null && candidate.outcomeChoiceTouched })
  }
  useOwnedDirtyState(!refreshPending && saveState.editable && saveState.dirty, onDirtyChange)

  const progressFocusRef = useRef<ConsultationResultSaved | null>(null)

  function finishRefresh() {
    const focus = progressFocusRef.current
    progressFocusRef.current = null
    setDraft(null)
    if (focus) onProgressSaved?.(focus)
  }

  async function submit() {
    if (consultation.trackId !== track.id || !saveState.canSave || staleDraft || blockedOutcome || saving || refreshPending) return
    const expectedWorkflowRevision = draft.revision ?? track.workflowRevision
    const normalizedDraft = JSON.stringify({ consultationId: consultation.id, outcome, note, applyProgress: saveState.applyProgress, revision: expectedWorkflowRevision, consultationUpdatedAt: consultation.updatedAt })
    const kind = "consultation-progress-v3"
    const requestKey = submissionKeys.getOrCreate(kind, normalizedDraft)
    setResultError("")
    setSaving(true)
    try {
      const receipt = await saveRegistrationConsultationResult({
        consultationId: consultation.id,
        outcome: outcome || null,
        note,
        waitingKind: "",
        applyProgress: saveState.applyProgress,
        classId: "",
        expectedWorkflowRevision,
        expectedConsultationUpdatedAt: consultation.updatedAt,
        requestKey,
      })
      if (receipt.trackId !== track.id || receipt.consultationId !== consultation.id) {
        throw new Error("상담 저장 결과가 일치하지 않습니다. 최신 내용을 확인해 주세요.")
      }
      const plan = saveState.plan
      if (plan?.section && receipt.workflowStatus === plan.status) {
        progressFocusRef.current = {trackId: receipt.trackId, section: plan.section}
      }
    } catch (error) {
      const message = errorMessage(error, "상담 결과를 저장하지 못했습니다.")
      setResultError(message.includes("registration_access_denied")
        ? "상담 결과를 저장할 권한이 없습니다."
        : message.includes("registration_observation_transition_requires_action")
          ? "청강을 취소 또는 미진행으로 마감한 뒤 상담 결과를 변경해 주세요."
          : (message.includes("registration_consultation_result_refresh_required") || message.includes("registration_workflow_status_refresh_required") || message.includes("registration_consultation_fact_refresh_required"))
            ? "상담 결과가 변경되었습니다. 최신 내용을 불러온 뒤 다시 저장해 주세요."
            : message.includes("55P03") || message.includes("lock timeout")
              ? "다른 저장이 진행 중이에요. 잠시 후 다시 저장해 주세요."
              : message.includes("registration_consultation_progress_locked")
                ? "이미 다음 단계가 시작됐어요. 최신 상태를 확인해 주세요."
                : message)
      setSaving(false)
      return
    }

    submissionKeys.clear(kind, normalizedDraft)
    onDirtyChange?.(false)
    setRefreshPending(true)
    try {
      await onReload()
      setRefreshPending(false)
      finishRefresh()
    } catch {
      onWarning(COMMITTED_REFRESH_ERROR)
    } finally {
      setSaving(false)
    }
  }

  async function retryRefresh() {
    if (saving) return
    setSaving(true)
    try {
      await onReload()
      setRefreshPending(false)
      finishRefresh()
    } catch {
      onWarning("최신 상담 내용을 불러오지 못했습니다. 잠시 후 다시 시도하세요.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <section data-registration-action-owner={`${subject}:consultation-outcome-save`} className="grid gap-4" aria-label={subject + " 상담 결과"}>

      {refreshPending ? (
        <Alert className="border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2 text-amber-950 dark:text-amber-200">
            <span>{COMMITTED_REFRESH_ERROR}</span>
            <Button type="button" size="sm" variant="outline" aria-label={`${subject} 최신 내용 다시 불러오기`} onClick={() => void retryRefresh()} disabled={saving}>최신 내용 다시 불러오기</Button>
          </AlertDescription>
        </Alert>
      ) : (
        <>
          <fieldset className="grid gap-1.5">
            <legend className="mb-1.5 text-xs font-medium text-muted-foreground">{canChooseOutcome("") ? <><span aria-hidden="true" className="text-destructive">*</span>{" "}</> : null}상담 결과{canChooseOutcome("") ? <span className="sr-only">필수 입력</span> : null}</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {CONSULTATION_OUTCOME_OPTIONS.map((option) => (
                <Button
                  key={option.value}
                  type="button"
                  aria-label={`${subject} 상담 결과 ${option.label}`}
                  variant={outcome === option.value ? "default" : "outline"}
                  className={cn("min-h-11", selectionToggleClassName(outcome === option.value))}
                  aria-pressed={outcome === option.value}
                  disabled={saving || !saveState.editable || !canChooseOutcome(option.value)}
                  onClick={() => updateDraft({outcome: option.value, outcomeChoiceTouched: true})}
                >
                  {option.label}
                </Button>
              ))}
            </div>
          </fieldset>
          {visitBookingMissing ? (
            <p role="status" className="text-xs leading-relaxed text-muted-foreground">상담 신청에서 방문 예약 일시와 장소를 먼저 저장해 주세요.</p>
          ) : protectedStage || bookingBlocksOtherOutcomes || observationFactHidden ? (
            <p role="status" className="text-xs leading-relaxed text-muted-foreground">이미 다음 단계가 시작되어 상담 내용만 수정할 수 있어요.</p>
          ) : saveState.plan?.section ? (
            <p role="status" className="text-xs text-muted-foreground">
              상담 완료 후 {saveState.plan.section === "observation" ? "청강 수업과 회차를" : saveState.plan.section === "registration" ? "등록 수업과 시작 일정을" : "대기 정보를"} 따로 저장해 주세요.
            </p>
          ) : saveState.plan?.status === "not_registered" ? (
            <p role="status" className="text-xs text-muted-foreground">저장하면 이 과목은 미등록으로 종료됩니다.</p>
          ) : null}
          <div className="grid gap-1.5">
            <Label htmlFor={`${subject}-consultation-note`}><span aria-hidden="true" className="text-destructive">*</span> 상담 내용<span className="sr-only">필수 입력</span></Label>
            <Textarea
              id={`${subject}-consultation-note`}
              value={note}
              onChange={(event) => updateDraft({note: event.target.value})}
              required
              placeholder="상담 내용"
              rows={6}
              disabled={saving || !saveState.editable}
            />
          </div>
          {!saveState.editable && consultation.status !== "completed" ? (
            <p className="text-xs text-muted-foreground">상담 책임자만 결과와 내용을 수정할 수 있습니다.</p>
          ) : null}
          {staleDraft || blockedOutcome ? (
            <div role="status" className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              진행상태가 바뀌었어요. 최신 상태에서 다시 입력해 주세요.
              <Button type="button" size="sm" variant="outline" onClick={() => setDraft(null)}>새 상태로 다시 입력</Button>
            </div>
          ) : null}
          {resultError ? <p ref={resultErrorRef} role="alert" className="break-words text-sm text-destructive">{resultError}</p> : null}
          <div className="flex justify-end gap-2">
            {saveState.dirty && !staleDraft && !blockedOutcome ? (
              <Button type="button" size="form" variant="outline" disabled={saving}
                onClick={() => { setDraft(null); setResultError("") }}>결과 입력 취소</Button>
            ) : null}
            <RegistrationSaveButton
              type="button"
              data-registration-primary-action={`${subject}:consultation-outcome-save`}
              dirty={saveState.canSave}
              saving={saving}
              blocked={refreshPending || staleDraft || blockedOutcome}
              actionLabel="상담 결과 저장"
              cleanLabel={saveState.label}
              aria-label={`${subject} 상담 결과 저장`}
              onClick={() => void submit()}
            />
          </div>
        </>
      )}
    </section>
  )
}

type ReviewTargetState = RegistrationMigrationTrackState["targetStatus"] | ""

export type RegistrationMigrationConflictAttempt = {
  assignments: Record<string, string>
  targetStates: Record<string, ReviewTargetState>
  waitingKinds: Record<string, RegistrationWaitingKind>
  classIds: Record<string, string>
  summaryLines: string[]
}

type RegistrationMigrationDirectorConflictAttempt = {
  trackId: string
  profileId: string
  label: string
}

export type RegistrationMigrationConflictState =
  | {
    kind: "director"
    taskId: string
    comparison: RegistrationConflictComparison<RegistrationMigrationDirectorConflictAttempt>
  }
  | {
    kind: "review"
    taskId: string
    comparison: RegistrationConflictComparison<RegistrationMigrationConflictAttempt>
  }

export type RegistrationMigrationDirtyScope = "director" | "review"

export function RegistrationMigrationConflictNotice({
  conflict,
  detail,
  retrying,
  canReapply,
  onRetry,
  onUseLatest,
  onReapply,
}: {
  conflict: RegistrationMigrationConflictState
  detail: OpsRegistrationCaseDetail
  retrying: boolean
  canReapply: boolean
  onRetry: () => void
  onUseLatest: () => void
  onReapply: () => void
}) {
  const { comparison } = conflict
  const directorAttempt = conflict.kind === "director" ? conflict.comparison.attempted : null
  const reviewAttempt = conflict.kind === "review" ? conflict.comparison.attempted : null
  const directorTrack = conflict.kind === "director"
    ? detail.tracks.find((item) => item.id === directorAttempt?.trackId) || null
    : null
  const subjectLabel = directorTrack?.subject || detail.tracks.map((item) => item.subject).join("·") || "과목"
  return (
    <Alert className="border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
      <AlertTitle>다른 사용자가 등록 정보를 먼저 저장했습니다.</AlertTitle>
      <AlertDescription className="grid justify-items-stretch gap-3 text-amber-950 dark:text-amber-200">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <div className="text-xs font-medium">{conflict.kind === "director" ? "내가 선택한 담당자" : "내가 선택한 분리안"}</div>
            {conflict.kind === "director" ? (
              <div>{directorAttempt?.label}</div>
            ) : (
              <ul className="mt-1 grid gap-1 text-xs">
                {reviewAttempt?.summaryLines.map((line, index) => <li key={`attempt-${index}`}>{line}</li>)}
              </ul>
            )}
          </div>
          <div>
            <div className="text-xs font-medium">{conflict.kind === "director" ? "최신 저장 담당자" : "최신 저장 상태"}</div>
            {comparison.latestReady ? conflict.kind === "director" ? (
              <div>{directorTrack?.directorName || "미지정"}</div>
            ) : (
              <ul className="mt-1 grid gap-1 text-xs">
                <li>공통 정보 버전: {detail.commonRevision}</li>
                {detail.tracks.map((item) => <li key={`latest-track-${item.id}`}>{item.subject}: {STATUS_LABELS[item.status]} · {item.directorName || "담당자 미지정"}</li>)}
              </ul>
            ) : (
              <div>최신 정보 다시 불러오기 필요</div>
            )}
          </div>
        </div>
        {comparison.refreshError ? <p className="text-xs">{comparison.refreshError}</p> : null}
        {!comparison.latestReady ? (
          <div className="flex justify-end">
            <Button type="button" size="sm" variant="outline" aria-label={`${subjectLabel} 충돌 최신 정보 다시 불러오기`} onClick={onRetry} disabled={retrying}>
              최신 정보 다시 불러오기
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
            <Button type="button" size="sm" variant="outline" aria-label={`${subjectLabel} ${conflict.kind === "director" ? "최신 담당자" : "최신 과목 분리 상태"} 사용`} onClick={onUseLatest}>
              {conflict.kind === "director" ? "최신 담당자 사용" : "최신 상태 사용"}
            </Button>
            {canReapply ? (
              <Button type="button" size="sm" aria-label={`${subjectLabel} ${conflict.kind === "director" ? "내 담당자 선택" : "내 과목 분리안"} 다시 적용`} onClick={onReapply}>
                {conflict.kind === "director" ? "내 선택 다시 적용" : "내 분리안 다시 적용"}
              </Button>
            ) : null}
          </div>
        )}
      </AlertDescription>
    </Alert>
  )
}

export function RegistrationMigrationReviewEditor({
  detail,
  track,
  permissions,
  directorOptions,
  teacherOptions,
  classOptions,
  onRetryDirectorCatalog,
  onResolved,
  onWarning,
  onDirtyChange,
  conflictState,
  onConflictStateChange,
  directorConflictResetVersion,
  reviewConflictResetVersion,
}: {
  task: OpsTask
  detail: OpsRegistrationCaseDetail
  track: OpsRegistrationTrackSummary
  permissions: ActionPermissions
  directorOptions: OpsProfileOption[]
  teacherOptions: OpsTeacherOption[]
  classOptions: OpsClassOption[]
  onRetryDirectorCatalog?: () => boolean | Promise<boolean>
  onResolved: () => void | Promise<void>
  onWarning: (message: string) => void
  onDirtyChange?: (scope: RegistrationMigrationDirtyScope, dirty: boolean) => void
  conflictState: RegistrationMigrationConflictState | null
  onConflictStateChange: (conflict: RegistrationMigrationConflictState | null) => void
  directorConflictResetVersion: number
  reviewConflictResetVersion: number
}) {
  const reviewTracks = [
    track,
    ...detail.tracks.filter((item) => item.migrationReviewRequired && item.id !== track.id),
  ]
  const groups = MIGRATION_GROUPS.filter((group) => detail.migrationLegacy?.groups[group.presence])
  const requiresExplicitAssignments = reviewTracks.length > 1
  const reviewSubjectLabel = reviewTracks.map((item) => item.subject).join("·") || "과목"
  const [assignments, setAssignments] = useState<Record<string, string>>({})
  const [targetStates, setTargetStates] = useState<Record<string, ReviewTargetState>>({})
  const [waitingKinds, setWaitingKinds] = useState<Record<string, RegistrationWaitingKind>>({})
  const [classIds, setClassIds] = useState<Record<string, string>>({})
  const [directorIds, setDirectorIds] = useState<Record<string, string>>(() => Object.fromEntries(reviewTracks.map((track) => [track.id, track.directorProfileId || ""])))
  const [savingDirectorId, setSavingDirectorId] = useState("")
  const [catalogRefreshRequired, setCatalogRefreshRequired] = useState(false)
  const [catalogRefreshing, setCatalogRefreshing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [directorRefreshPending, setDirectorRefreshPending] = useState(false)
  const [reviewRefreshPending, setReviewRefreshPending] = useState(false)
  const directorConflictResetVersionRef = useRef(directorConflictResetVersion)
  const reviewConflictResetVersionRef = useRef(reviewConflictResetVersion)
  const submissionKeys = useSubmissionKeys()
  const activeDirectorProfileIds = new Set(
    teacherOptions
      .filter((teacher) => isSelectableRegistrationDirectorName(teacher.label))
      .map((teacher) => teacher.profileId)
      .filter(Boolean),
  )
  const availableDirectors = directorOptions.filter((profile) => (
    profile.role === "admin"
    && activeDirectorProfileIds.has(profile.id)
    && isSelectableRegistrationDirectorName(profile.label)
  ))
  const hasLevelTestReservation = hasLegacyLevelTestReservation(detail.migrationLegacy)
  const hasVisitReservation = hasLegacyVisitReservation(detail.migrationLegacy)
  const directorBaseline = Object.fromEntries(reviewTracks.map((item) => [item.id, item.directorProfileId || ""]))
  const reviewFormDirty = Object.keys(assignments).length > 0
    || Object.keys(targetStates).length > 0
    || Object.keys(waitingKinds).length > 0
    || Object.keys(classIds).length > 0
  const directorDirty = JSON.stringify(directorIds) !== JSON.stringify(directorBaseline)
  useOwnedDirtyState(
    !directorRefreshPending && directorDirty,
    (dirty) => onDirtyChange?.("director", dirty),
  )
  useOwnedDirtyState(
    !reviewRefreshPending && reviewFormDirty,
    (dirty) => onDirtyChange?.("review", dirty),
  )
  useEffect(() => {
    if (directorConflictResetVersionRef.current === directorConflictResetVersion) return
    directorConflictResetVersionRef.current = directorConflictResetVersion
    setDirectorIds(directorBaseline)
  }, [directorConflictResetVersion, directorBaseline])
  useEffect(() => {
    if (reviewConflictResetVersionRef.current === reviewConflictResetVersion) return
    reviewConflictResetVersionRef.current = reviewConflictResetVersion
    setAssignments({})
    setTargetStates({})
    setWaitingKinds({})
    setClassIds({})
  }, [reviewConflictResetVersion])

  function groupIsAssignedTo(group: string, trackId: string) {
    if (!requiresExplicitAssignments) {
      return reviewTracks[0]?.id === trackId && groups.some((item) => item.key === group)
    }
    return assignments[group] === trackId
  }

  function targetIsValid(track: OpsRegistrationTrackSummary) {
    const target = targetStates[track.id]
    const legacyClassMatchesSubject = classOptions.some((option) => option.id === detail.migrationLegacy?.classId && option.subject === track.subject)
    if (!target) return false
    if (
      ["consultation_waiting", "visit_consultation_scheduled"].includes(target)
      && (!track.directorProfileId || !activeDirectorProfileIds.has(track.directorProfileId))
    ) return false
    if (target === "waiting") {
      const waitingKind = waitingKinds[track.id]
      if (!waitingKind) return false
      if (waitingKind === "current_class" && !classIds[track.id]) return false
    }
    if (target === "level_test_scheduled" && (!groupIsAssignedTo("level_test", track.id) || !hasLevelTestReservation)) return false
    if (target === "visit_consultation_scheduled" && (!groupIsAssignedTo("consultation", track.id) || !hasVisitReservation)) return false
    if (target === "enrollment_decided" && (!groupIsAssignedTo("placement", track.id) || !legacyClassMatchesSubject)) return false
    if (["enrollment_processing", "registered"].includes(target)) return false
    return true
  }

  const canResolve = permissions.canManage
    && !conflictState
    && !directorRefreshPending
    && !reviewRefreshPending
    && !detail.migrationLegacy?.snapshotMissing
    && (!requiresExplicitAssignments || groups.every((group) => Boolean(assignments[group.key])))
    && reviewTracks.every(targetIsValid)

  async function saveDirector(track: OpsRegistrationTrackSummary) {
    const directorProfileId = directorIds[track.id] || ""
    if (
      !permissions.canManage
      || directorRefreshPending
      || !directorProfileId
      || !availableDirectors.some((profile) => profile.id === directorProfileId)
      || savingDirectorId
      || conflictState
    ) return
    const attemptedDirector = {
      trackId: track.id,
      profileId: directorProfileId,
      label: availableDirectors.find((profile) => profile.id === directorProfileId)?.label || directorProfileId,
    }
    const kind = "migration-director"
    const migrationDirectorEntityKey = JSON.stringify({
      trackId: track.id,
      directorProfileId,
      commonRevision: detail.commonRevision,
    })
    const requestKey = submissionKeys.getOrCreate(kind, migrationDirectorEntityKey)
    setSavingDirectorId(track.id)
    try {
      await assignRegistrationTrackDirector({
        trackId: track.id,
        directorProfileId,
        assignmentSource: "manual",
        ruleKey: null,
        expectedCommonRevision: detail.commonRevision,
        requestKey,
      })
      submissionKeys.clear(kind, migrationDirectorEntityKey)
      onConflictStateChange(null)
      onDirtyChange?.("director", false)
      setDirectorRefreshPending(true)
      try {
        await onResolved()
        setDirectorRefreshPending(false)
      } catch {
        onWarning(COMMITTED_REFRESH_ERROR)
      }
    } catch (error) {
      const message = errorMessage(error, "상담 책임자를 저장하지 못했습니다.")
      if (message.includes("registration_common_revision_conflict")) {
        submissionKeys.clear(kind, migrationDirectorEntityKey)
        const nextConflict: RegistrationMigrationConflictState = {
          kind: "director",
          taskId: detail.task.id,
          comparison: beginRegistrationConflictComparison(attemptedDirector),
        }
        onConflictStateChange(nextConflict)
        try {
          await onResolved()
          onConflictStateChange({
            ...nextConflict,
            comparison: settleRegistrationConflictComparison(nextConflict.comparison, { succeeded: true }),
          })
          onWarning("상담 정보가 변경되었습니다. 최신 저장 내용을 확인해 주세요.")
        } catch {
          const refreshMessage = "다른 사용자의 변경을 감지했지만 최신 정보를 다시 불러오지 못했습니다."
          onConflictStateChange({
            ...nextConflict,
            comparison: settleRegistrationConflictComparison(nextConflict.comparison, { succeeded: false, error: refreshMessage }),
          })
          onWarning("다른 사용자의 변경을 감지했지만 최신 정보를 다시 불러오지 못했습니다.")
        }
      } else if (isRegistrationDirectorCatalogRefreshError(message)) {
        setCatalogRefreshRequired(true)
        onWarning("담당자 기준이 변경되었습니다. 담당자 정보를 다시 불러오세요.")
      } else {
        onWarning(message)
      }
    } finally {
      setSavingDirectorId("")
    }
  }

  async function retryDirectorCatalog() {
    if (!onRetryDirectorCatalog || catalogRefreshing || directorRefreshPending) return
    setCatalogRefreshing(true)
    try {
      const refreshed = await onRetryDirectorCatalog()
      if (refreshed === false) {
        onWarning("최신 담당자 정보를 불러오지 못했습니다. 다시 시도하세요.")
        return
      }
      setCatalogRefreshRequired(false)
    } catch (error) {
      onWarning(errorMessage(error, "최신 담당자 정보를 불러오지 못했습니다. 다시 시도하세요."))
    } finally {
      setCatalogRefreshing(false)
    }
  }

  async function retryDirectorRefresh() {
    if (savingDirectorId) return
    setSavingDirectorId("refresh")
    try {
      await onResolved()
      setDirectorRefreshPending(false)
    } catch {
      onWarning("최신 내용을 불러오지 못했습니다. 잠시 후 다시 시도하세요.")
    } finally {
      setSavingDirectorId("")
    }
  }

  async function retryResolutionRefresh() {
    if (saving || savingDirectorId) return
    setSaving(true)
    try {
      await onResolved()
      setReviewRefreshPending(false)
    } catch {
      onWarning("최신 내용을 불러오지 못했습니다. 잠시 후 다시 시도하세요.")
    } finally {
      setSaving(false)
    }
  }

  async function resolveReview() {
    if (!canResolve || saving || reviewRefreshPending) return
    const payloadAssignments: RegistrationMigrationAssignment[] = requiresExplicitAssignments
      ? groups.map((group) => ({
        group: group.key,
        trackId: assignments[group.key] === "common" ? null : assignments[group.key],
        preserveAsCommonHistory: assignments[group.key] === "common",
      }))
      : []
    const trackStates: RegistrationMigrationTrackState[] = reviewTracks.map((track) => ({
      trackId: track.id,
      targetStatus: targetStates[track.id] as RegistrationMigrationTrackState["targetStatus"],
      ...(targetStates[track.id] === "waiting" ? { waitingKind: waitingKinds[track.id] as Exclude<RegistrationWaitingKind, ""> } : {}),
      ...(targetStates[track.id] === "waiting" && waitingKinds[track.id] === "current_class" ? { classId: classIds[track.id] } : {}),
      ...(["enrollment_decided", "enrollment_processing", "registered"].includes(targetStates[track.id] || "")
        ? { classId: detail.migrationLegacy?.classId || "" }
        : {}),
    }))
    const kind = "migration-review"
    const migrationReviewEntityKey = JSON.stringify({
      taskId: detail.task.id,
      commonRevision: detail.commonRevision,
      assignments: payloadAssignments,
      trackStates,
    })
    const requestKey = submissionKeys.getOrCreate(kind, migrationReviewEntityKey)
    const attemptedReview: RegistrationMigrationConflictAttempt = {
      assignments: { ...assignments },
      targetStates: { ...targetStates },
      waitingKinds: { ...waitingKinds },
      classIds: { ...classIds },
      summaryLines: [
        ...groups.map((group) => {
          const targetId = requiresExplicitAssignments ? assignments[group.key] : reviewTracks[0]?.id
          const targetLabel = targetId === "common"
            ? "공통 이력"
            : reviewTracks.find((item) => item.id === targetId)?.subject || "선택 안 함"
          return `${group.label}: ${targetLabel}`
        }),
        ...reviewTracks.map((item) => {
          const target = targetStates[item.id]
          if (!target) return `${item.subject}: 단계 선택 안 함`
          if (target !== "waiting") return `${item.subject}: ${STATUS_LABELS[target]}`
          const waitingKind = LEGACY_WAITING_ROUTING_OPTIONS.find((option) => option.value === waitingKinds[item.id])?.label || "대기 종류 선택 안 함"
          const classLabel = classOptions.find((option) => option.id === classIds[item.id])?.label
          return `${item.subject}: ${STATUS_LABELS[target]} · ${waitingKind}${classLabel ? ` · ${classLabel}` : ""}`
        }),
      ],
    }

    setSaving(true)
    try {
      await resolveRegistrationMigrationReview({
        taskId: detail.task.id,
        assignments: payloadAssignments,
        trackStates,
        requestKey,
      })
      submissionKeys.clear(kind, migrationReviewEntityKey)
      onConflictStateChange(null)
      onDirtyChange?.("review", false)
      setReviewRefreshPending(true)
      try {
        await onResolved()
        setReviewRefreshPending(false)
      } catch {
        onWarning(COMMITTED_REFRESH_ERROR)
      }
    } catch (error) {
      const message = errorMessage(error, "과목 분리 확인을 저장하지 못했습니다.")
      if (message.includes("registration_common_revision_conflict")) {
        submissionKeys.clear(kind, migrationReviewEntityKey)
        const nextConflict: RegistrationMigrationConflictState = {
          kind: "review",
          taskId: detail.task.id,
          comparison: beginRegistrationConflictComparison(attemptedReview),
        }
        onConflictStateChange(nextConflict)
        try {
          await onResolved()
          onConflictStateChange({
            ...nextConflict,
            comparison: settleRegistrationConflictComparison(nextConflict.comparison, { succeeded: true }),
          })
          onWarning("다른 사용자가 등록 정보를 변경했습니다. 내 분리안과 최신 저장 상태를 비교하세요.")
        } catch {
          const refreshMessage = "다른 사용자의 변경을 감지했지만 최신 정보를 다시 불러오지 못했습니다."
          onConflictStateChange({
            ...nextConflict,
            comparison: settleRegistrationConflictComparison(nextConflict.comparison, { succeeded: false, error: refreshMessage }),
          })
          onWarning("다른 사용자의 변경을 감지했지만 최신 정보를 다시 불러오지 못했습니다.")
        }
      } else {
        onWarning(message)
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <Alert role="region" className="border-amber-300 bg-amber-50/50 text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200" aria-label="과목 분리 확인 필요">
      <AlertTitle className="text-amber-950 dark:text-amber-200">과목 분리 확인 필요</AlertTitle>
      <AlertDescription className="grid min-w-0 justify-items-stretch gap-4 text-amber-950 dark:text-amber-200">
        <p className="text-xs text-amber-900/75">기존 공통 기록의 귀속만 확인합니다. 등록 정보와 진행상태는 계속 입력할 수 있습니다.</p>
      <RegistrationRefreshRecovery pending={directorRefreshPending} retrying={Boolean(savingDirectorId)} onRetry={() => void retryDirectorRefresh()} ownerLabel={reviewSubjectLabel} />
      <RegistrationRefreshRecovery pending={reviewRefreshPending} retrying={saving} onRetry={() => void retryResolutionRefresh()} ownerLabel={reviewSubjectLabel} />

      {detail.migrationLegacy?.snapshotMissing ? (
        <p role="alert" className="rounded-md border border-destructive/30 bg-background px-3 py-2 text-sm text-destructive">
          기존 등록 이력 원본을 찾을 수 없습니다. 데이터 전환 상태를 확인하세요.
        </p>
      ) : null}

      {!requiresExplicitAssignments && groups.length > 0 ? (
        <p className="rounded-md border bg-background px-3 py-2 text-xs text-muted-foreground">
          단일 과목 이력은 해당 과목에 자동으로 연결됩니다.
        </p>
      ) : null}

      {requiresExplicitAssignments ? groups.map((group) => (
        <div key={group.key} className="grid min-w-0 gap-1.5 rounded-md border bg-background p-3">
          <Label htmlFor={`migration-${group.key}`} className="text-sm font-medium">{group.label}</Label>
          <p className="truncate text-xs text-muted-foreground">{legacyText(detail.migrationLegacy, group.fields)}</p>
          <RegistrationSelect
            id={`migration-${group.key}`}
            aria-label={`${group.label} 귀속 대상 선택`}
            className="h-9"
            value={assignments[group.key] || ""}
            placeholder="귀속 대상 선택"
            options={[
              { value: "", label: "귀속 대상 선택" },
              ...reviewTracks.map((track) => ({ value: track.id, label: track.subject })),
              { value: "common", label: "공통 이력만 유지" },
            ]}
            onValueChange={(value) => setAssignments((current) => ({ ...current, [group.key]: value }))}
            disabled={Boolean(conflictState) || reviewRefreshPending || !permissions.canManage || saving}
          />
        </div>
      )) : null}

      {reviewTracks.map((track) => {
        const target = targetStates[track.id] || ""
        const waitingKind = waitingKinds[track.id] || ""
        return (
          <div key={track.id} className="grid min-w-0 gap-3 rounded-md border bg-background p-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-semibold">{track.subject}</h4>
              <Badge variant="outline">검토 필요</Badge>
            </div>
            <div className="grid gap-1.5 sm:grid-cols-[1fr_auto]">
              <Label className="grid gap-1.5">
                상담 책임자
                <RegistrationSelect
                  aria-label={`${track.subject} 상담 책임자 선택`}
                  className="h-9"
                  value={directorIds[track.id] || ""}
                  placeholder="원장 선택"
                  options={[
                    { value: "", label: "원장 선택" },
                    ...(directorIds[track.id] && !availableDirectors.some((profile) => profile.id === directorIds[track.id])
                      ? [{ value: directorIds[track.id], label: "활성 담당자 다시 선택", disabled: true }]
                      : []),
                    ...availableDirectors.map((profile) => ({ value: profile.id, label: profile.label })),
                  ]}
                  onValueChange={(value) => setDirectorIds((current) => ({ ...current, [track.id]: value }))}
                  disabled={Boolean(conflictState) || directorRefreshPending || !permissions.canManage || savingDirectorId === track.id}
                />
              </Label>
              <Button type="button" aria-label={`${track.subject} 상담 책임자 저장`} variant="outline" size="sm" className="self-end" onClick={() => void saveDirector(track)} disabled={Boolean(conflictState) || directorRefreshPending || !permissions.canManage || !availableDirectors.some((profile) => profile.id === directorIds[track.id]) || Boolean(savingDirectorId)}>
                책임자 저장
              </Button>
            </div>
            <Label className="grid gap-1.5">
              확인 후 단계
              <RegistrationSelect
                aria-label={`${track.subject} 확인 후 단계`}
                className="h-9"
                value={target}
                placeholder="단계 선택"
                options={[
                  { value: "", label: "단계 선택" },
                  { value: "inquiry", label: "문의" },
                  { value: "level_test_scheduled", label: "레벨테스트 예약", disabled: !groupIsAssignedTo("level_test", track.id) || !hasLevelTestReservation },
                  { value: "consultation_waiting", label: "전화상담 대기", disabled: !track.directorProfileId },
                  { value: "visit_consultation_scheduled", label: "방문상담 예약", disabled: !track.directorProfileId || !groupIsAssignedTo("consultation", track.id) || !hasVisitReservation },
                  { value: "waiting", label: "대기" },
                  { value: "enrollment_decided", label: "등록 결정" },
                  { value: "enrollment_processing", label: "등록 처리 (증빙 확인 필요)", disabled: true },
                  { value: "registered", label: "등록 완료 (증빙 확인 필요)", disabled: true },
                  { value: "not_registered", label: "미등록 완료" },
                  { value: "inquiry_closed", label: "문의 완료" },
                ]}
                onValueChange={(value) => setTargetStates((current) => ({ ...current, [track.id]: value as ReviewTargetState }))}
                disabled={Boolean(conflictState) || reviewRefreshPending || !permissions.canManage || saving}
              />
            </Label>
            {target === "level_test_scheduled" && !hasLevelTestReservation ? <p className="text-xs text-amber-900">예약 정보가 불완전해 새 예약이 필요합니다.</p> : null}
            {target === "visit_consultation_scheduled" && !hasVisitReservation ? <p className="text-xs text-amber-900">방문상담 예약 정보가 불완전해 새 예약이 필요합니다.</p> : null}
            {target === "waiting" ? (
              <div className="grid gap-2 sm:grid-cols-2">
                <RegistrationSelect
                  aria-label={`${track.subject} 대기 종류`}
                  className="h-9"
                  value={waitingKind}
                  placeholder="대기 종류 선택"
                  options={[
                    { value: "", label: "대기 종류 선택" },
                    ...LEGACY_WAITING_ROUTING_OPTIONS,
                  ]}
                  onValueChange={(value) => {
                    if (!permissions.canManage) return
                    setWaitingKinds((current) => ({ ...current, [track.id]: value as RegistrationWaitingKind }))
                  }}
                  disabled={Boolean(conflictState) || reviewRefreshPending || !permissions.canManage || saving}
                />
                {waitingKind === "current_class" ? <SubjectClassSelect subject={track.subject} value={classIds[track.id] || ""} onChange={(value) => {
                  if (!permissions.canManage) return
                  setClassIds((current) => ({ ...current, [track.id]: value }))
                }} classOptions={classOptions} disabled={Boolean(conflictState) || reviewRefreshPending || !permissions.canManage || saving} /> : null}
              </div>
            ) : null}
          </div>
        )
      })}

      {permissions.canManage ? (
        <div className="flex flex-wrap justify-end gap-2">
          {catalogRefreshRequired ? (
            <Button type="button" variant="outline" aria-label={`${reviewSubjectLabel} 담당자 정보 다시 불러오기`} onClick={() => void retryDirectorCatalog()} disabled={directorRefreshPending || !onRetryDirectorCatalog || catalogRefreshing}>
              담당자 정보 다시 불러오기
            </Button>
          ) : null}
          <Button type="button" aria-label={`${reviewSubjectLabel} 과목 분리 확인 저장`} onClick={() => void resolveReview()} disabled={Boolean(conflictState) || reviewRefreshPending || !canResolve || saving || Boolean(savingDirectorId)}>
            과목 분리 확인 저장
          </Button>
        </div>
      ) : null}
      </AlertDescription>
    </Alert>
  )
}
