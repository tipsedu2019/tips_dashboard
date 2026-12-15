"use client"

import { REGISTRATION_WAITING_LABELS } from "./registration-workflow-status.js"

import { createContext, memo, useContext, useMemo, useRef, type CSSProperties, type KeyboardEvent, type ReactNode } from "react"

import { DATA_TABLE_LAYOUT_CLASS_NAME } from "@/components/data-table/data-table-surface"

import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { toSeoulDateTimeDraft } from "@/lib/seoul-datetime-input"

import {
  canOpenRegistrationCaseListItem,
  getRegistrationCaseLevelTestAppointments,
  getRegistrationObservationListSummary,
  type RegistrationCaseListViewItem,
} from "./registration-case-list-model"
import { getRegistrationEnrollmentTextbookIds, getRegistrationSummaryActionPermissions } from "./registration-track-model.js"
import {
  useRegistrationLinkedOptions,
  useRegistrationTextbooks,
  type RegistrationClassLabelLoader,
  type RegistrationTextbookLoader,
} from "./use-registration-textbooks"
import type { OpsClassOption, OpsTextbookOption } from "./ops-task-service"
import type { RegistrationObservationTrackWorkflowStatus } from "./registration-observation-model"
import {
  REGISTRATION_WORKFLOW_STATUS_LABELS,
  getRegistrationListLayoutView,
} from "./registration-workflow-status.js"

export type RegistrationCaseListProps = {
  embedded?: boolean
  activeView?: RegistrationCaseListViewItem["viewKey"]
  emptyAction?: ReactNode
  items: RegistrationCaseListViewItem[]
  viewerId?: string | null
  viewerRole?: "admin" | "staff" | "assistant" | "teacher" | null
  loading?: boolean
  emptyLabel?: string
  disabled?: boolean
  classes?: OpsClassOption[]
  textbooks?: OpsTextbookOption[]
  loadClassLabels?: RegistrationClassLabelLoader
  completedClassesPending?: boolean
  labelRevision?: number
  loadTextbooks?: RegistrationTextbookLoader
  onOpen: (taskId: string, preferredTrackId: string) => void
  onRememberRow?: (taskId: string, row: HTMLElement) => void
  onOpenCase?: (taskId: string) => void
  onEdit: (taskId: string, preferredTrackId: string) => void
  canDelete: (item: RegistrationCaseListViewItem) => boolean
  onDelete: (item: RegistrationCaseListViewItem) => void
  onPreload?: () => void
}

const REGISTRATION_CASE_VIEW_COLUMNS = {
  inquiry: ["학생", "과목 · 진행상태", "연락처", "문의 일시", "요청 사항"],
  level_test: ["학생", "과목 · 진행상태", "예약 · 완료 일시", "장소", "레벨테스트 결과"],
  consultation_requested: ["학생", "과목 · 진행상태", "상담 방식", "책임자", "예약 일시 · 장소"],
  consultation_completed: ["학생", "과목 · 진행상태", "책임자", "완료 일시"],
  waiting: ["학생", "과목 · 진행상태", "책임자", "대기 유형 · 수업", "진입 일시"],
  observation: ["학생", "과목 · 진행상태", "예약 일시", "장소"],
  enrollment: ["학생", "과목 · 진행상태", "수강 수업", "교재", "수업 시작"],
  payment: ["학생", "과목 · 진행상태", "입학신청서", "메이크에듀", "청구서", "수납"],
  completed: ["학생", "과목 · 진행상태", "책임자", "등록 수업", "완료 일시"],
  inquiry_only: ["학생", "과목 · 진행상태", "연락처", "문의 일시", "요청 사항"],
} as const

const REGISTRATION_CASE_VIEW_COLUMN_TEMPLATES: Record<keyof typeof REGISTRATION_CASE_VIEW_COLUMNS, string> = {
  inquiry: "minmax(0, 0.95fr) minmax(0, 1.3fr) minmax(0, 1.35fr) minmax(0, 0.85fr) minmax(0, 1.35fr)",
  level_test: "minmax(0, 0.95fr) minmax(0, 1.3fr) minmax(0, 1.05fr) minmax(0, 0.85fr) minmax(0, 1.15fr)",
  consultation_requested: "minmax(0, 0.95fr) minmax(0, 1.3fr) minmax(0, 0.75fr) minmax(0, 0.8fr) minmax(0, 1.5fr)",
  consultation_completed: "minmax(0, 1fr) minmax(0, 1.35fr) minmax(0, 0.9fr) minmax(0, 1.05fr)",
  waiting: "minmax(0, 0.95fr) minmax(0, 1.3fr) minmax(0, 0.8fr) minmax(0, 1.55fr) minmax(0, 0.9fr)",
  observation: "minmax(0, 1fr) minmax(0, 1.25fr) minmax(0, 1.05fr) minmax(0, 0.95fr)",
  enrollment: "minmax(0, 0.95fr) minmax(0, 1.3fr) minmax(0, 1.35fr) minmax(0, 1.1fr) minmax(0, 0.95fr)",
  payment: "minmax(0, 1.15fr) minmax(0, 1.45fr) repeat(4, minmax(0, 0.65fr))",
  completed: "minmax(0, 0.95fr) minmax(0, 1.3fr) minmax(0, 0.8fr) minmax(0, 1.45fr) minmax(0, 0.9fr)",
  inquiry_only: "minmax(0, 0.95fr) minmax(0, 1.3fr) minmax(0, 1.35fr) minmax(0, 0.85fr) minmax(0, 1.35fr)",
}

// Appointment groups and case-wide facts are not one-to-one with subject tracks.
const TRACK_ALIGNED_VIEWS = new Set(["consultation_requested", "consultation_completed", "waiting", "observation", "enrollment", "completed"])
const RegistrationCaseTrackLayout = createContext({ count: 1, aligned: false })

const WAITING_KIND_LABELS = { ...REGISTRATION_WAITING_LABELS, "": "미정" } as const

const REGISTRATION_CASE_DATE_FORMATTER = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
})

const REGISTRATION_CASE_PILL_TONE_CLASS_NAMES = {
  neutral: "border-border/80 bg-muted/55 text-muted-foreground",
  primary: "border-primary/20 bg-primary/5 text-primary",
  success: "border-emerald-200/80 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300",
  warning: "border-amber-200/80 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300",
} as const

type RegistrationCasePillTone = keyof typeof REGISTRATION_CASE_PILL_TONE_CLASS_NAMES

function RegistrationCasePill({
  children,
  tone = "neutral",
  className = "",
}: {
  children: ReactNode
  tone?: RegistrationCasePillTone
  className?: string
}) {
  return (
    <span className={[
      "inline-flex max-w-full items-center rounded-full border px-2 py-0.5 text-[11px] font-medium leading-4 [overflow-wrap:anywhere]",
      REGISTRATION_CASE_PILL_TONE_CLASS_NAMES[tone],
      className,
    ].filter(Boolean).join(" ")}>
      {children}
    </span>
  )
}

function RegistrationCaseStudentIdentity({
  studentName,
  schoolGrade,
  schoolName,
}: {
  studentName: string
  schoolGrade?: string | null
  schoolName?: string | null
}) {
  return (
    <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 lg:grid lg:content-start lg:items-stretch">
      <span className="min-w-0 font-semibold [overflow-wrap:anywhere]">{studentName}</span>
      <div className="flex flex-wrap gap-x-1.5 gap-y-0.5">
        {schoolGrade ? <span className="text-xs text-muted-foreground">{schoolGrade}</span> : null}
        {schoolName ? <span className="text-xs text-muted-foreground">{schoolName}</span> : null}
      </div>
    </div>
  )
}

function RegistrationCaseTrackValue({
  track,
  children,
  anchor = false,
}: {
  anchor?: boolean
  track: RegistrationCaseListViewItem["matchingTracks"][number]
  children: ReactNode
}) {
  const { count, aligned } = useContext(RegistrationCaseTrackLayout)
  return (
    <div data-registration-track-value={track.trackId} className="flex min-h-6 min-w-0 flex-wrap items-center gap-1.5 lg:min-h-8">
      {anchor || count > 1 ? <span data-registration-subject-anchor={anchor || undefined} className={`shrink-0 rounded-md bg-primary/10 px-1.5 py-0.5 text-[11px] font-semibold text-primary ${!anchor && aligned ? "lg:sr-only" : ""}`}>{track.subject}</span> : null}
      <div className="min-w-0">{children}</div>
    </div>
  )
}

function RegistrationCaseCompletionPill({
  complete,
  completeLabel,
  pendingLabel,
}: {
  complete: boolean
  completeLabel: string
  pendingLabel: string
}) {
  return <RegistrationCasePill tone={complete ? "success" : "neutral"}>{complete ? completeLabel : pendingLabel}</RegistrationCasePill>
}

function RegistrationTrackStatusBadge({ status }: { status: RegistrationObservationTrackWorkflowStatus }) {
  const completed = status === "registered" || status === "not_registered" || status === "inquiry_only"
  const attention = status === "waiting_current_class" || status === "waiting_new_class" || status === "waiting_next_opening"

  return (
    <RegistrationCasePill tone={completed ? "neutral" : attention ? "warning" : "primary"}>
      {REGISTRATION_WORKFLOW_STATUS_LABELS[status]}
    </RegistrationCasePill>
  )
}

function formatRegistrationCaseTime(value: string) {
  if (!value) return "미정"
  const local = toSeoulDateTimeDraft(value)
  if (!local.includes("T")) return local || "미정"
  return REGISTRATION_CASE_DATE_FORMATTER.format(new Date(`${local}:00+09:00`))
}

function getRegistrationCaseConsultationMode(track: RegistrationCaseListViewItem["matchingTracks"][number]) {
  if (track.phoneReadyAt) return "phone"
  if (track.visitScheduledAt) return "visit"
  return ""
}

function getRegistrationCaseTrackTimeLabel(track: RegistrationCaseListViewItem["matchingTracks"][number]) {
  const mode = getRegistrationCaseConsultationMode(track)
  if (mode === "phone") return formatRegistrationCaseTime(track.phoneReadyAt || "")
  if (mode === "visit") return formatRegistrationCaseTime(track.visitScheduledAt || "")
  return "미정"
}

function RegistrationCaseCell({ label, children, cellRole }: { label: string; children: ReactNode; cellRole?: "cell" }) {
  const { count, aligned } = useContext(RegistrationCaseTrackLayout)
  const trackRows = aligned && cellRole === "cell"
  const hasLabel = label !== "학생"
  const mobileFields = hasLabel ? "max-lg:grid max-lg:grid-cols-[5rem_minmax(0,1fr)] max-lg:items-start max-lg:gap-x-2" : ""
  return (
    <div role={cellRole} className={`min-w-0 break-words [overflow-wrap:anywhere] ${mobileFields} ${trackRows ? "lg:grid lg:grid-rows-subgrid lg:row-span-[var(--registration-track-count)]" : ""}`} style={trackRows ? { "--registration-track-count": count } as CSSProperties : undefined}>
      {hasLabel ? <div className="text-xs leading-6 text-muted-foreground lg:hidden">{label}</div> : null}
      <div className={trackRows ? "min-w-0 lg:grid lg:grid-rows-subgrid lg:row-span-[var(--registration-track-count)]" : "min-w-0"} style={trackRows ? { "--registration-track-count": count } as CSSProperties : undefined}>{children || <span className="text-xs text-muted-foreground">미정</span>}</div>
    </div>
  )
}

function waitingClassId(track: RegistrationCaseListViewItem["matchingTracks"][number]) {
  return track.workflowStatus === "waiting_current_class" && track.waitingDetailKind === "current_class"
    ? track.waitingDetailClassId : null
}

const RegistrationCaseProcessCells = memo(function RegistrationCaseProcessCells({
  item,
  classes = [],
  textbooks = [],
  classLabelById: providedClassLabelById,
  textbookLabelById: providedTextbookLabelById,
  classesPending,
  textbooksPending,
  cellRole,
}: Pick<RegistrationCaseRowProps, "item" | "classes" | "textbooks" | "classLabelById" | "textbookLabelById" | "classesPending" | "textbooksPending" | "cellRole">) {
  const registration = item.task.registration
  const student = <RegistrationCaseStudentIdentity
    studentName={item.studentName}
    schoolGrade={registration?.schoolGrade}
    schoolName={registration?.schoolName}
  />
  const classLabelById = providedClassLabelById ?? new Map(classes.map((classItem) => [classItem.id, classItem.label]))
  const textbookLabelById = providedTextbookLabelById ?? new Map(textbooks.map((textbook) => [textbook.id, textbook.label]))
  const aligned = cellRole === "cell" && TRACK_ALIGNED_VIEWS.has(getRegistrationListLayoutView(item.viewKey))
  const trackLines = (render: (track: RegistrationCaseListViewItem["matchingTracks"][number]) => ReactNode) => (
    <div className={aligned ? "grid gap-1 lg:contents" : "grid gap-1"}>{item.matchingTracks.map((track) => <div key={track.trackId} data-registration-track-line={track.trackId} className="flex min-h-6 min-w-0 items-center lg:min-h-8">{render(track)}</div>)}</div>
  )
  const enrollmentRows = (track: RegistrationCaseListViewItem["matchingTracks"][number]) => track.enrollmentDetailRows || []
  const enrollmentClassLabel = (track: RegistrationCaseListViewItem["matchingTracks"][number]) => {
    if (classesPending && enrollmentRows(track).some(row => row.classId)) return "수업 확인 중…"
    const labels = enrollmentRows(track).map((row) => classLabelById.get(row.classId) || "수업 정보 확인 필요").filter(Boolean)
    return labels.length > 0 ? labels.join(", ") : item.task.className || "미정"
  }
  const enrollmentTextbookLabel = (track: RegistrationCaseListViewItem["matchingTracks"][number]) => {
    const selections = enrollmentRows(track).map(row => getRegistrationEnrollmentTextbookIds(row))
    if (textbooksPending && selections.some(ids => ids.length)) return "교재 확인 중…"
    const labels = selections.map(ids => {
      if (!ids.length) return "보유"
      const missing = ids.filter(id => !textbookLabelById.get(id)).length
      if (missing < 2) return ids.map((id) => textbookLabelById.get(id) || "교재 정보 확인 필요").join(", ")
      const names = ids.map(id => textbookLabelById.get(id)).filter(Boolean)
      return [...names, `교재 정보 확인 필요 ${missing}권`].join(", ")
    })
    return labels.length > 0 ? labels.join(", ") : registration?.textbookPreparation || "미정"
  }
  const enrollmentStartLabel = (track: RegistrationCaseListViewItem["matchingTracks"][number]) => {
    const labels = enrollmentRows(track).map((row) => [row.classStartDate, row.classStartSession].filter(Boolean).join(" · ")).filter(Boolean)
    return labels.length > 0 ? labels.join(", ") : [registration?.classStartDate, registration?.classStartSession].filter(Boolean).join(" · ") || "미정"
  }
  const waitingClassLabel = (track: RegistrationCaseListViewItem["matchingTracks"][number]) => {
    const id = waitingClassId(track)
    if (!id) return "수업 미지정"
    return classesPending ? "수업 확인 중…" : classLabelById.get(id) || "수업 정보 확인 필요"
  }
  const status = (
    <RegistrationCaseCell label="과목 · 진행상태" cellRole={cellRole}>
      <div className={aligned ? "grid gap-1 lg:contents" : "grid gap-1"}>
        {item.parentOnlyInquiry ? <span className="text-muted-foreground">과목 미지정</span> : null}
        {item.matchingTracks.map((track) => (
          <div key={track.trackId} data-registration-track-line={track.trackId} className="flex min-h-6 min-w-0 items-center gap-1.5 lg:min-h-8">
            <span data-registration-subject-anchor className="shrink-0 rounded-md bg-primary/10 px-1.5 py-0.5 text-[11px] font-semibold text-primary">{track.subject}</span>
            <RegistrationTrackStatusBadge status={track.workflowStatus} />
          </div>
        ))}
      </div>
    </RegistrationCaseCell>
  )

  if (item.viewKey === "inquiry" || item.viewKey === "inquiry_only") return <>
    <RegistrationCaseCell label="학생" cellRole={cellRole}>{student}</RegistrationCaseCell>
    {status}
    <RegistrationCaseCell label="연락처" cellRole={cellRole}>
      <dl className="grid min-w-0 gap-y-1.5 tabular-nums">
        <div className="grid min-w-0 grid-cols-[2.125rem_minmax(0,1fr)] items-baseline gap-x-1">
          <dt className="text-xs text-muted-foreground">학부모</dt>
          <dd className="min-w-0 [overflow-wrap:anywhere]">{registration?.parentPhone || "미정"}</dd>
        </div>
        {registration?.studentPhone ? (
          <div className="grid min-w-0 grid-cols-[2.125rem_minmax(0,1fr)] items-baseline gap-x-1">
            <dt className="text-xs text-muted-foreground">학생</dt>
            <dd className="min-w-0 [overflow-wrap:anywhere]">{registration.studentPhone}</dd>
          </div>
        ) : null}
      </dl>
    </RegistrationCaseCell>
    <RegistrationCaseCell label="문의 일시" cellRole={cellRole}><span className="tabular-nums">{formatRegistrationCaseTime(registration?.inquiryAt || item.representativeTrack?.stageEnteredAt || "")}</span></RegistrationCaseCell>
    <RegistrationCaseCell label="요청 사항" cellRole={cellRole}>{registration?.requestNote || "없음"}</RegistrationCaseCell>
  </>

  if (getRegistrationListLayoutView(item.viewKey) === "level_test") {
    const levelTestAppointments = getRegistrationCaseLevelTestAppointments(item.matchingTracks)
    const completedInView = item.matchingTracks.some((track) => track.workflowStatus === "level_test_completed")
    // Numbered rows may omit archived siblings and carry no parent attempt ID.
    // Only the old, single-subject aggregate stores its facts on the parent.
    const onlyTrack = item.tracks.length === 1 ? item.matchingTracks[0] : undefined
    const levelDetail = onlyTrack?.track.legacy === true
      && onlyTrack.track.taskId === item.taskId
      && onlyTrack.trackId === `legacy:${item.taskId}:${onlyTrack.subject}`
      && item.task.subject.trim() === onlyTrack.subject
      && onlyTrack.workflowStatus === "level_test_requested"
      && !onlyTrack.levelTestScheduledAt
      && !onlyTrack.levelTestPlace
      ? registration
      : undefined
    const missingPlace = completedInView ? "미확인" : "미정"
    const showSubjects = levelTestAppointments.length > 1 || (completedInView && item.matchingTracks.length > 1)
    return <>
      <RegistrationCaseCell label="학생" cellRole={cellRole}>{student}</RegistrationCaseCell>
      {status}
      <RegistrationCaseCell label="예약 · 완료 일시" cellRole={cellRole}>
        <div className="grid gap-1 tabular-nums">
          {levelTestAppointments.length > 0 ? levelTestAppointments.map((appointment) => (
            <div key={`${appointment.scheduledAt}:${appointment.place}`} className="flex min-w-0 flex-wrap items-center gap-1.5">
              {showSubjects ? <RegistrationCasePill tone="primary">{appointment.subjects.join(" · ")}</RegistrationCasePill> : null}
              <span>예약 {formatRegistrationCaseTime(appointment.scheduledAt)}</span>
            </div>
          )) : <span>{completedInView ? "미확인" : "예약 미정"}</span>}
          {levelDetail?.levelTestCompletedAt ? <span>완료 {formatRegistrationCaseTime(levelDetail.levelTestCompletedAt)}</span> : null}
        </div>
      </RegistrationCaseCell>
      <RegistrationCaseCell label="장소" cellRole={cellRole}>{levelTestAppointments.length > 0 ? <div className="grid gap-1">{levelTestAppointments.map((appointment) => <div key={`${appointment.scheduledAt}:${appointment.place}`} className="flex min-w-0 flex-wrap items-center gap-1.5">{showSubjects ? <RegistrationCasePill tone="primary">{appointment.subjects.join(" · ")}</RegistrationCasePill> : null}<RegistrationCasePill>{appointment.place || missingPlace}</RegistrationCasePill></div>)}</div> : <RegistrationCasePill>{missingPlace}</RegistrationCasePill>}</RegistrationCaseCell>
      <RegistrationCaseCell label="레벨테스트 결과" cellRole={cellRole}>
        <div className="grid min-w-0 justify-items-start gap-1">
          {levelDetail?.levelTestResult || !levelDetail?.levelTestMaterialLink
            ? <RegistrationCasePill tone={levelDetail?.levelTestResult ? "primary" : "neutral"}>{levelDetail?.levelTestResult || (levelDetail ? "미등록" : "미확인")}</RegistrationCasePill>
            : null}
          {levelDetail?.levelTestMaterialLink ? <a href={levelDetail.levelTestMaterialLink} target="_blank" rel="noreferrer" className="font-medium text-primary underline-offset-4 hover:underline" onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>결과 링크 열기</a> : null}
        </div>
      </RegistrationCaseCell>
    </>
  }

  if (item.viewKey === "consultation_requested") return <>
    <RegistrationCaseCell label="학생" cellRole={cellRole}>{student}</RegistrationCaseCell>
    {status}
    <RegistrationCaseCell label="상담 방식" cellRole={cellRole}>{trackLines((track) => {
      const mode = getRegistrationCaseConsultationMode(track)
      return <RegistrationCaseTrackValue track={track}><RegistrationCasePill tone={mode ? "primary" : "neutral"}>{mode === "phone" ? "전화상담" : mode === "visit" ? "방문상담" : "미정"}</RegistrationCasePill></RegistrationCaseTrackValue>
    })}</RegistrationCaseCell>
    <RegistrationCaseCell label="책임자" cellRole={cellRole}>{trackLines((track) => <RegistrationCaseTrackValue track={track}>{track.directorName || "미지정"}</RegistrationCaseTrackValue>)}</RegistrationCaseCell>
    <RegistrationCaseCell label="예약 일시 · 장소" cellRole={cellRole}>{trackLines((track) => {
      const mode = getRegistrationCaseConsultationMode(track)
      if (mode === "phone") return <RegistrationCaseTrackValue track={track}>{getRegistrationCaseTrackTimeLabel(track)} · 전화상담</RegistrationCaseTrackValue>
      if (mode === "visit") return <RegistrationCaseTrackValue track={track}>{getRegistrationCaseTrackTimeLabel(track)} · <RegistrationCasePill>{track.visitPlace || "장소 미정"}</RegistrationCasePill></RegistrationCaseTrackValue>
      return <RegistrationCaseTrackValue track={track}>미정</RegistrationCaseTrackValue>
    })}</RegistrationCaseCell>
  </>

  if (item.viewKey === "consultation_completed") return <>
    <RegistrationCaseCell label="학생" cellRole={cellRole}>{student}</RegistrationCaseCell>
    {status}
    <RegistrationCaseCell label="책임자" cellRole={cellRole}>{trackLines((track) => <RegistrationCaseTrackValue track={track}>{track.directorName || "미지정"}</RegistrationCaseTrackValue>)}</RegistrationCaseCell>
    <RegistrationCaseCell label="완료 일시" cellRole={cellRole}>{trackLines((track) => <RegistrationCaseTrackValue track={track}><div className="grid gap-0.5 tabular-nums">
      <span>{formatRegistrationCaseTime(track.workflowStatusEnteredAt)}</span>
      {track.phoneReadyAt ? <span className="text-xs text-muted-foreground">전화상담 · {formatRegistrationCaseTime(track.phoneReadyAt)}</span> : null}
      {track.visitScheduledAt ? <span className="text-xs text-muted-foreground">방문상담 · {formatRegistrationCaseTime(track.visitScheduledAt)}{track.visitPlace ? ` · ${track.visitPlace}` : ""}</span> : null}
    </div></RegistrationCaseTrackValue>)}</RegistrationCaseCell>
  </>

  if (getRegistrationListLayoutView(item.viewKey) === "waiting") return <>
    <RegistrationCaseCell label="학생" cellRole={cellRole}>{student}</RegistrationCaseCell>
    {status}
    <RegistrationCaseCell label="책임자" cellRole={cellRole}>{trackLines((track) => <RegistrationCaseTrackValue track={track}>{track.directorName || "미지정"}</RegistrationCaseTrackValue>)}</RegistrationCaseCell>
    <RegistrationCaseCell label="대기 유형 · 수업" cellRole={cellRole}>{trackLines((track) => <RegistrationCaseTrackValue track={track}><RegistrationCasePill tone="warning">{(track.workflowStatus === "waiting_current_class" ? REGISTRATION_WAITING_LABELS.current_class
      : track.workflowStatus === "waiting_new_class" || track.workflowStatus === "waiting_next_opening" ? REGISTRATION_WAITING_LABELS.current_term_opening
      : WAITING_KIND_LABELS[track.waitingDetailKind || track.waitingKind])}</RegistrationCasePill> <RegistrationCasePill>{waitingClassLabel(track)}</RegistrationCasePill>{track.track.waitingDetailRetakeDecision ? <p className="mt-0.5 text-xs text-muted-foreground">레벨테스트 재응시 {track.track.waitingDetailRetakeDecision === "required" ? "필요" : "불필요"}</p> : null}</RegistrationCaseTrackValue>)}</RegistrationCaseCell>
    <RegistrationCaseCell label="진입 일시" cellRole={cellRole}>{trackLines((track) => <RegistrationCaseTrackValue track={track}>{formatRegistrationCaseTime(track.workflowStatusEnteredAt)}</RegistrationCaseTrackValue>)}</RegistrationCaseCell>
  </>

  if (getRegistrationListLayoutView(item.viewKey) === "observation") return <>
    <RegistrationCaseCell label="학생" cellRole={cellRole}>{student}</RegistrationCaseCell>
    <RegistrationCaseCell label="상태" cellRole={cellRole}>{trackLines((track) => {
      const summary = getRegistrationObservationListSummary(track)
      return <RegistrationCaseTrackValue track={track} anchor><RegistrationCasePill tone={summary.label === "청강 결과 입력 필요" ? "warning" : "primary"}>{summary.label}</RegistrationCasePill></RegistrationCaseTrackValue>
    })}</RegistrationCaseCell>
    <RegistrationCaseCell label="예약 일시" cellRole={cellRole}>{trackLines((track) => {
      const summary = getRegistrationObservationListSummary(track)
      return <RegistrationCaseTrackValue track={track}>{summary.scheduledAt ? formatRegistrationCaseTime(summary.scheduledAt) : "미정"}</RegistrationCaseTrackValue>
    })}</RegistrationCaseCell>
    <RegistrationCaseCell label="장소" cellRole={cellRole}>{trackLines((track) => {
      const summary = getRegistrationObservationListSummary(track)
      return <RegistrationCaseTrackValue track={track}><RegistrationCasePill>{summary.place || "미정"}</RegistrationCasePill></RegistrationCaseTrackValue>
    })}</RegistrationCaseCell>
  </>

  if (item.viewKey === "enrollment") return <>
    <RegistrationCaseCell label="학생" cellRole={cellRole}>{student}</RegistrationCaseCell>
    {status}
    <RegistrationCaseCell label="수강 수업" cellRole={cellRole}>{trackLines((track) => <RegistrationCaseTrackValue track={track}><RegistrationCasePill tone="primary">{enrollmentClassLabel(track)}</RegistrationCasePill></RegistrationCaseTrackValue>)}</RegistrationCaseCell>
    <RegistrationCaseCell label="교재" cellRole={cellRole}>{trackLines((track) => <RegistrationCaseTrackValue track={track}><RegistrationCasePill>{enrollmentTextbookLabel(track)}</RegistrationCasePill></RegistrationCaseTrackValue>)}</RegistrationCaseCell>
    <RegistrationCaseCell label="수업 시작" cellRole={cellRole}>{trackLines((track) => <RegistrationCaseTrackValue track={track}>{enrollmentStartLabel(track)}</RegistrationCaseTrackValue>)}</RegistrationCaseCell>
  </>

  if (item.viewKey === "payment") return <>
    <RegistrationCaseCell label="학생" cellRole={cellRole}>{student}</RegistrationCaseCell>
    {status}
    <RegistrationCaseCell label="입학신청서" cellRole={cellRole}><RegistrationCaseCompletionPill complete={Boolean(registration?.admissionNoticeSent)} completeLabel="발송 완료" pendingLabel="발송 전" /></RegistrationCaseCell>
    <RegistrationCaseCell label="메이크에듀" cellRole={cellRole}><RegistrationCaseCompletionPill complete={Boolean(registration?.makeeduRegistered)} completeLabel="등록 완료" pendingLabel="미등록" /></RegistrationCaseCell>
    <RegistrationCaseCell label="청구서" cellRole={cellRole}><RegistrationCaseCompletionPill complete={Boolean(registration?.makeeduInvoiceSent)} completeLabel="발송 완료" pendingLabel="발송 전" /></RegistrationCaseCell>
    <RegistrationCaseCell label="수납" cellRole={cellRole}><RegistrationCaseCompletionPill complete={Boolean(registration?.paymentChecked)} completeLabel="확인 완료" pendingLabel="확인 전" /></RegistrationCaseCell>
  </>

  return <>
    <RegistrationCaseCell label="학생" cellRole={cellRole}>{student}</RegistrationCaseCell>
    {status}
    <RegistrationCaseCell label="책임자" cellRole={cellRole}>{trackLines((track) => <RegistrationCaseTrackValue track={track}>{track.directorName || "미지정"}</RegistrationCaseTrackValue>)}</RegistrationCaseCell>
    <RegistrationCaseCell label="등록 수업" cellRole={cellRole}>{trackLines((track) => <RegistrationCaseTrackValue track={track}><RegistrationCasePill tone="primary">{enrollmentClassLabel(track)}</RegistrationCasePill></RegistrationCaseTrackValue>)}</RegistrationCaseCell>
    <RegistrationCaseCell label="완료 일시" cellRole={cellRole}>{trackLines((track) => <RegistrationCaseTrackValue track={track}>{formatRegistrationCaseTime(track.workflowStatusEnteredAt)}</RegistrationCaseTrackValue>)}</RegistrationCaseCell>
  </>
})

type RegistrationCaseRowProps = Omit<RegistrationCaseListProps, "items" | "loading" | "emptyLabel" | "onPreload"> & {
  item: RegistrationCaseListViewItem
  cellRole?: "cell"
  showActionColumn?: boolean
  classLabelById?: ReadonlyMap<string, string>
  textbookLabelById?: ReadonlyMap<string, string>
  classesPending?: boolean
  textbooksPending?: boolean
}

function RegistrationCaseActions({
  item,
  disabled,
  canDelete,
  onDelete,
  cellRole,
}: Pick<RegistrationCaseRowProps, "item" | "disabled" | "canDelete" | "onDelete" | "cellRole">) {
  return (
    <div
      role={cellRole}
      style={cellRole === "cell" && TRACK_ALIGNED_VIEWS.has(getRegistrationListLayoutView(item.viewKey)) ? { gridRow: `span ${Math.max(1, item.matchingTracks.length)}` } : undefined}
      className={`flex min-w-0 flex-wrap items-start justify-end gap-1.5 ${cellRole !== "cell" ? "border-t border-border/60 pt-2.5 lg:border-0 lg:pt-0" : ""}`}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      {item.matchingTracks.length > 0 && canDelete(item) ? (
        <Button type="button" variant="destructive-ghost" size="sm" className="" aria-label={`${item.studentName} 등록 신청 삭제`} onClick={() => onDelete(item)} disabled={disabled}>삭제</Button>
      ) : null}
    </div>
  )
}

export function RegistrationCaseListRow({
  item,
  disabled,
  classes,
  textbooks,
  classLabelById,
  textbookLabelById,
  classesPending,
  textbooksPending,
  canDelete,
  onDelete,
  cellRole,
  showActionColumn = false,
}: RegistrationCaseRowProps) {
  const trackCount = Math.max(1, item.matchingTracks.length)
  const trackAligned = TRACK_ALIGNED_VIEWS.has(getRegistrationListLayoutView(item.viewKey))
  const trackLayoutValue = useMemo(
    () => ({ count: trackCount, aligned: trackAligned }),
    [trackCount, trackAligned],
  )
  return (
    <RegistrationCaseTrackLayout.Provider value={trackLayoutValue}>
      <RegistrationCaseProcessCells
        item={item}
        classes={classes}
        textbooks={textbooks}
        classLabelById={classLabelById}
        textbookLabelById={textbookLabelById}
        classesPending={classesPending}
        textbooksPending={textbooksPending}
        cellRole={cellRole}
      />
      {showActionColumn ? <RegistrationCaseActions item={item} disabled={disabled} canDelete={canDelete} onDelete={onDelete} cellRole={cellRole} /> : null}
    </RegistrationCaseTrackLayout.Provider>
  )
}

export function RegistrationCaseList({
  embedded = false,
  activeView,
  emptyAction,
  items,
  viewerId = null,
  viewerRole = null,
  loading = false,
  emptyLabel = "표시할 등록 신청이 없습니다.",
  disabled = false,
  classes = [],
  textbooks: catalogTextbooks = [],
  loadClassLabels,
  completedClassesPending = false,
  labelRevision,
  loadTextbooks,
  onOpen,
  onOpenCase,
  onRememberRow,
  onEdit,
  canDelete: canDeleteTrackedCase,
  onDelete,
  onPreload,
}: RegistrationCaseListProps) {
  const listRef = useRef<HTMLElement>(null)
  const viewKey = activeView ?? items[0]?.viewKey ?? "inquiry"
  const listLayout = viewKey === "inquiry_only" ? viewKey : getRegistrationListLayoutView(viewKey)
  const canReadLabels = !loading && (viewerRole === "admin" || viewerRole === "staff")
  const scopedClasses = loadClassLabels && (listLayout === "waiting" || listLayout === "enrollment")
  const classIds = useMemo(() => scopedClasses && canReadLabels
    ? items.flatMap(item => item.matchingTracks.flatMap(track => {
      if (listLayout === "waiting") {
        const id = waitingClassId(track)
        return id ? [id] : []
      }
      return (track.enrollmentDetailRows || []).flatMap(row => row.classId ? [row.classId] : [])
    })) : [], [canReadLabels, items, listLayout, scopedClasses])
  const listClasses = useRegistrationLinkedOptions(viewerId || "", classIds, loadClassLabels, labelRevision)
  const classesPending = listClasses.loading || completedClassesPending
  const classOptions = scopedClasses ? listClasses.items : classes
  const classLabelById = useMemo(
    () => new Map(classOptions.map((classItem) => [classItem.id, classItem.label])),
    [classOptions],
  )
  const linkedIds = useMemo(() => loadTextbooks && canReadLabels && viewKey === "enrollment"
    ? items.flatMap(item => item.matchingTracks.flatMap(track =>
      (track.enrollmentDetailRows || []).flatMap(row => getRegistrationEnrollmentTextbookIds(row))))
    : [], [canReadLabels, items, loadTextbooks, viewKey])
  const listBooks = useRegistrationTextbooks(viewerId || "", linkedIds, loadTextbooks, labelRevision)
  const textbooks = loadTextbooks ? listBooks.books : catalogTextbooks
  const textbookLabelById = useMemo(
    () => new Map(textbooks.map((textbook) => [textbook.id, textbook.label])),
    [textbooks],
  )
  const isEmpty = !loading && items.length === 0
  const columns = REGISTRATION_CASE_VIEW_COLUMNS[listLayout]
  const canDelete = (item: RegistrationCaseListViewItem) => item.matchingTracks.length > 0 && canDeleteTrackedCase(item)
  const showActionColumn = items.some(canDelete)
  const gridTemplateColumns = `${REGISTRATION_CASE_VIEW_COLUMN_TEMPLATES[listLayout]}${showActionColumn ? " minmax(4.75rem, auto)" : ""}`
  const canOpenItem = (item: RegistrationCaseListViewItem) => !disabled
    && canOpenRegistrationCaseListItem(item)
    && (!item.parentOnlyInquiry || Boolean(onOpenCase))
  const openRegistrationCase = (item: RegistrationCaseListViewItem, row: HTMLElement) => {
    if (!canOpenItem(item)) return
    onRememberRow?.(item.taskId, row)
    if (item.parentOnlyInquiry) {
      onOpenCase?.(item.taskId)
      return
    }
    const targetTrack = getRegistrationListLayoutView(item.viewKey) === "observation"
      ? item.matchingTracks.find((track) => track.observationSummaryVisible) || item.representativeTrack
      : item.representativeTrack
    if (!targetTrack) return
    const permissions = getRegistrationSummaryActionPermissions({
      viewerId,
      viewerRole,
      track: targetTrack.track,
    })
    if (permissions.canManage) onEdit(item.taskId, targetTrack.trackId)
    else onOpen(item.taskId, targetTrack.trackId)
  }
  const handleRegistrationCaseKeyDown = (
    event: KeyboardEvent<HTMLElement>,
    item: RegistrationCaseListViewItem,
  ) => {
    if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return
    event.preventDefault()
    openRegistrationCase(item, event.currentTarget)
  }

  return (
    <section ref={listRef} tabIndex={-1} className={embedded ? "min-w-0" : DATA_TABLE_LAYOUT_CLASS_NAME} aria-label="등록 신청 목록">
      {classesPending ? <span role="status" className="sr-only">수업명 확인 중…</span> : null}
      {listBooks.loading ? <span role="status" className="sr-only">교재명 확인 중…</span> : null}
      {listClasses.failed || listBooks.failed ? (
        <Alert variant="destructive">
          <AlertDescription className="flex flex-wrap items-center gap-2">
            {listClasses.failed && listBooks.failed ? "수업명과 교재명을 불러오지 못했습니다."
              : listClasses.failed ? "수업명을 불러오지 못했습니다." : "교재명을 불러오지 못했습니다."}
            <Button type="button" variant="outline" size="form" onClick={() => {
              listRef.current?.focus({ preventScroll: true })
              if (listClasses.failed) listClasses.retry()
              if (listBooks.failed) listBooks.retry()
            }}>
              {listClasses.failed && listBooks.failed ? "수업명·교재명 다시 불러오기"
                : listClasses.failed ? "수업명 다시 불러오기" : "교재명 다시 불러오기"}
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}
      {loading ? (
        <div className="grid gap-2.5 p-4" role="status" aria-live="polite">
          <span className="sr-only">불러오는 중입니다.</span>
          {[0, 1, 2].map((index) => (
            <div key={index} className="grid grid-cols-4 items-center gap-3 rounded-lg border border-border/50 bg-background/60 px-3 py-3">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-4 w-full" />
            </div>
          ))}
        </div>
      ) : isEmpty ? (
        <div className={embedded ? "px-4 py-6 text-center text-sm text-muted-foreground" : "px-4 py-12 text-center text-sm text-muted-foreground"} role="status" aria-live="polite">
          {emptyLabel}
          {emptyAction ? <div className="mt-3">{emptyAction}</div> : null}
        </div>
      ) : (
        <div data-testid="registration-case-mobile-list" className="min-w-0">
          <div data-testid="registration-case-desktop-list" className="grid w-full min-w-0 gap-2 overflow-hidden p-2 lg:block lg:p-0" role="table" aria-label="등록 신청 데이터테이블">
            <div className="hidden min-h-[var(--table-header-height)] min-w-0 items-center gap-x-3 border-b border-border/80 bg-muted/85 px-[var(--table-cell-padding-inline)] text-xs font-semibold tracking-[0.005em] text-muted-foreground lg:grid" style={{ gridTemplateColumns }} role="row">
              {columns.map((column) => <div key={column} className="py-2" role="columnheader">{column}</div>)}
              {showActionColumn ? <div className="py-2 text-right" role="columnheader">관리</div> : null}
            </div>
            {items.map((item) => {
              const entryAvailable = canOpenItem(item)
              const trackRows = TRACK_ALIGNED_VIEWS.has(getRegistrationListLayoutView(item.viewKey))
              const layout = {
                "--registration-columns": gridTemplateColumns,
                "--registration-rows": trackRows ? `repeat(${Math.max(1, item.matchingTracks.length)}, minmax(2rem, auto))` : "auto",
              } as CSSProperties
              return (
                <div
                  key={item.taskId}
                  data-registration-case-row=""
                  tabIndex={entryAvailable ? 0 : undefined}
                  className={`grid min-w-0 grid-cols-1 gap-2 rounded-[var(--radius-surface)] border border-border/80 bg-background p-3 text-sm outline-none transition-colors lg:min-h-[var(--table-row-height)] lg:grid-cols-[var(--registration-columns)] lg:grid-rows-[var(--registration-rows)] lg:items-stretch lg:gap-x-3 lg:gap-y-1 lg:rounded-none lg:border-x-0 lg:border-t-0 lg:border-b-border/65 lg:px-[var(--table-cell-padding-inline)] lg:py-2.5 lg:last:border-b-0 ${entryAvailable ? "cursor-pointer hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/50" : ""}`}
                  style={layout}
                  role="row"
                  aria-label={`${item.studentName} 등록 신청${entryAvailable ? " 열기" : ""}`}
                  onClick={entryAvailable ? (event) => openRegistrationCase(item, event.currentTarget) : undefined}
                  onKeyDown={entryAvailable ? (event) => handleRegistrationCaseKeyDown(event, item) : undefined}
                  onPointerEnter={entryAvailable && onPreload ? onPreload : undefined}
                  onFocus={entryAvailable && onPreload ? onPreload : undefined}
                >
                  <RegistrationCaseListRow item={item} viewerId={viewerId} viewerRole={viewerRole} disabled={disabled} classes={classes} textbooks={textbooks} classLabelById={classLabelById} textbookLabelById={textbookLabelById} classesPending={classesPending} textbooksPending={listBooks.loading} onOpen={onOpen} onEdit={onEdit} canDelete={canDelete} onDelete={onDelete} cellRole="cell" showActionColumn={showActionColumn} />
                </div>
              )
            })}
          </div>
        </div>
      )}
    </section>
  )
}
