import type { OpsTask } from "./ops-task-service"
import {
  getRegistrationWorkflowStatusFromLegacyTrack,
  getRegistrationWorkflowTabKey,
  getRegistrationListLayoutView,
  REGISTRATION_WORKFLOW_VIEWS,
  type RegistrationWorkflowViewKey,
} from "./registration-workflow-status.js"
import type {
  OpsRegistrationTrackStatus,
  OpsRegistrationObservationTrackSummary,
  OpsRegistrationTrackSummary,
  RegistrationSubject,
} from "./registration-track-service"

export type { RegistrationWorkflowViewKey } from "./registration-workflow-status.js"

export type RegistrationCaseListTrackItem = {
  key: string
  trackId: string
  subject: RegistrationSubject
  status: OpsRegistrationTrackStatus
  workflowStatus: OpsRegistrationObservationTrackSummary["workflowStatus"]
  workflowRevision: number
  workflowStatusEnteredAt: string
  viewKey: RegistrationWorkflowViewKey
  directorProfileId: string | null
  directorName: string
  waitingKind: OpsRegistrationObservationTrackSummary["waitingKind"]
  waitingDetailKind: OpsRegistrationObservationTrackSummary["waitingDetailKind"]
  waitingDetailClassId: string | null
  enrollmentDetailRows?: OpsRegistrationObservationTrackSummary["enrollmentDetailRows"]
  stageEnteredAt: string
  phoneReadyAt: string | null
  levelTestScheduledAt: string
  levelTestPlace: string
  migrationReviewRequired: boolean
  visitScheduledAt: string
  visitPlace: string
  observationSummaryVisible: boolean
  observationCurrentStatus: OpsRegistrationObservationTrackSummary["observationCurrentStatus"]
  observationNearestScheduledAt: string | null
  observationNearestPlace: OpsRegistrationObservationTrackSummary["observationNearestPlace"]
  sourceIndex: number
  track: OpsRegistrationTrackSummary | OpsRegistrationObservationTrackSummary
}

export type RegistrationCaseListItem = {
  key: string
  taskId: string
  studentName: string
  sourceIndex: number
  task: OpsTask
  tracks: RegistrationCaseListTrackItem[]
}

export type RegistrationCaseListViewItem = RegistrationCaseListItem & {
  viewKey: RegistrationWorkflowViewKey
  matchingTracks: RegistrationCaseListTrackItem[]
  representativeTrack: RegistrationCaseListTrackItem | null
  parentOnlyInquiry?: boolean
  representativeSortValue: string
}

export type RegistrationCaseListFilterOptions = {
  consultationOwnerId?: string | null
  // Only the accepted numbered response establishes membership for parents
  // with no active subjects (including parents whose subjects were archived).
  includeServerSelectedInquiryParents?: boolean
}

const REGISTRATION_TRACK_VIEW_KEYS: RegistrationWorkflowViewKey[] = [
  ...REGISTRATION_WORKFLOW_VIEWS.map(([key]) => key), "waiting", "completed",
]

const DELETABLE_WORKFLOW_STATUSES = new Set<string>(["inquiry"])
const DELETABLE_PIPELINE_STATUSES = new Set<OpsRegistrationTrackStatus>([
  "inquiry",
  "migration_review",
  "level_test_scheduled",
  "level_test_in_progress",
  "consultation_waiting",
  "visit_consultation_scheduled",
])

export function canDeleteRegistrationCase(
  task: Pick<OpsTask, "type" | "status" | "registrationTracks">,
  viewerRole: string | null | undefined,
): boolean {
  if (viewerRole !== "admin" || task.type !== "registration") return false
  if (task.status === "done" || task.status === "canceled") return false
  const tracks = task.registrationTracks || []
  return tracks.length > 0 && tracks.every((track) => (
    DELETABLE_WORKFLOW_STATUSES.has(track.workflowStatus)
    && DELETABLE_PIPELINE_STATUSES.has(track.status)
    && (track.enrollmentDetailRows?.length || 0) === 0
  ))
}

export function buildRegistrationCaseListItems(
  tasks: readonly OpsTask[],
): RegistrationCaseListItem[] {
  return tasks.map((task, sourceIndex) => ({
    key: task.id,
    taskId: task.id,
    studentName: task.studentName || task.title,
    sourceIndex,
    task,
    tracks: (task.registrationTracks || []).map((track, trackSourceIndex) => ({
      key: `${task.id}:${track.id}`,
      trackId: track.id,
      subject: track.subject,
      status: track.status,
      workflowStatus: track.workflowStatus || getRegistrationWorkflowStatusFromLegacyTrack(track),
      workflowRevision: track.workflowRevision || 1,
      workflowStatusEnteredAt: track.workflowStatusEnteredAt || track.stageEnteredAt,
      viewKey: getRegistrationWorkflowTabKey(track.workflowStatus || getRegistrationWorkflowStatusFromLegacyTrack(track)) as RegistrationWorkflowViewKey,
      directorProfileId: track.directorProfileId,
      directorName: track.directorName,
      waitingKind: track.waitingKind,
      waitingDetailKind: track.waitingDetailKind,
      waitingDetailClassId: track.waitingDetailClassId,
      enrollmentDetailRows: track.enrollmentDetailRows,
      stageEnteredAt: track.stageEnteredAt,
      phoneReadyAt: track.phoneReadyAt,
      levelTestScheduledAt: track.levelTestScheduledAt || "",
      levelTestPlace: track.levelTestPlace || "",
      migrationReviewRequired: track.migrationReviewRequired,
      visitScheduledAt: track.visitScheduledAt || "",
      visitPlace: track.visitPlace || "",
      observationSummaryVisible: track.observationSummaryVisible === true,
      observationCurrentStatus: track.observationCurrentStatus ?? null,
      observationNearestScheduledAt: track.observationNearestScheduledAt ?? null,
      observationNearestPlace: track.observationNearestPlace ?? null,
      sourceIndex: trackSourceIndex,
      track,
    })),
  }))
}

export function getRegistrationObservationListSummary(
  track: Pick<
    RegistrationCaseListTrackItem,
    | "workflowStatus"
    | "observationCurrentStatus"
    | "observationNearestScheduledAt"
    | "observationNearestPlace"
  >,
): { label: string; scheduledAt: string | null; place: string | null } {
  if (track.workflowStatus === "observation_booking_pending") {
    return { label: "청강 · 예약 필요", scheduledAt: null, place: null }
  }
  const label = track.workflowStatus === "observation_completed"
    || track.observationCurrentStatus === "completed"
    ? "청강 완료"
    : track.workflowStatus === "observation_feedback_pending"
      || track.observationCurrentStatus === "attended_feedback_pending"
      ? "원장 확인 대기"
      : track.observationCurrentStatus === "scheduled"
        ? "청강 예약"
        : "예약 필요"
  return {
    label,
    scheduledAt: track.observationNearestScheduledAt,
    place: track.observationNearestPlace,
  }
}

export function canOpenRegistrationCaseListItem(input: Pick<
  RegistrationCaseListViewItem,
  "viewKey" | "matchingTracks" | "parentOnlyInquiry"
>) {
  return input.matchingTracks.length > 0 || (input.viewKey === "inquiry" && input.parentOnlyInquiry === true)
}

export function getRegistrationCaseLevelTestAppointments(
  tracks: readonly RegistrationCaseListTrackItem[],
): Array<{ scheduledAt: string; place: string; subjects: RegistrationSubject[] }> {
  const appointments = new Map<string, { scheduledAt: string; place: string; subjects: RegistrationSubject[] }>()
  for (const track of tracks) {
    const scheduledAt = track.levelTestScheduledAt.trim()
    if (!scheduledAt) continue
    const place = track.levelTestPlace.trim()
    const key = `${scheduledAt}\u0000${place}`
    const current = appointments.get(key)
    if (current) {
      if (!current.subjects.includes(track.subject)) current.subjects.push(track.subject)
      continue
    }
    appointments.set(key, { scheduledAt, place, subjects: [track.subject] })
  }
  return Array.from(appointments.values())
}

export function getRegistrationCaseMatchedTracks(
  item: RegistrationCaseListItem,
  viewKey: RegistrationWorkflowViewKey,
): RegistrationCaseListTrackItem[] {
  const view = normalizeRegistrationWorkflowViewKey(viewKey)
  return item.tracks.filter((track) => view === "waiting" || view === "completed"
    ? getRegistrationListLayoutView(track.viewKey) === view
    : track.viewKey === view)
}

export function getRegistrationInlineEditorViewKey(
  item: RegistrationCaseListViewItem,
  trackId: string | null,
): RegistrationWorkflowViewKey {
  if (item.viewKey !== "completed" || !trackId) return item.viewKey
  const selectedView = item.matchingTracks.find((track) => track.trackId === trackId)?.viewKey
  return selectedView === "registered" || selectedView === "not_registered" || selectedView === "inquiry_only"
    ? selectedView
    : item.viewKey
}

export function getRegistrationCaseTabCounts(
  items: readonly RegistrationCaseListItem[],
): Record<RegistrationWorkflowViewKey, number> {
  const counts = Object.fromEntries(REGISTRATION_TRACK_VIEW_KEYS.map((viewKey) => [viewKey, 0])) as Record<RegistrationWorkflowViewKey, number>
  for (const item of items) {
    for (const viewKey of REGISTRATION_TRACK_VIEW_KEYS) {
      if (getRegistrationCaseMatchedTracks(item, viewKey).length > 0) counts[viewKey] += 1
    }
  }
  return counts
}

export function filterRegistrationCaseListItems(
  items: readonly RegistrationCaseListItem[],
  viewKey: RegistrationWorkflowViewKey,
  query = "",
  options: RegistrationCaseListFilterOptions = {},
): RegistrationCaseListViewItem[] {
  const normalizedViewKey = normalizeRegistrationWorkflowViewKey(viewKey)
  const normalizedQuery = normalizeRegistrationCaseSearchText(query)
  const ownerScoped = normalizedViewKey === "consultation_requested" || normalizedViewKey === "consultation_completed"
  const matched = items.flatMap((item) => {
    const viewTracks = getRegistrationCaseMatchedTracks(item, normalizedViewKey)
    const sourceMatchedTracks = options.consultationOwnerId === undefined || !ownerScoped
      ? viewTracks
      : viewTracks.filter((track) => (
          Boolean(options.consultationOwnerId)
          && track.directorProfileId === options.consultationOwnerId
        ))
    const matchingTracks = normalizedViewKey === "consultation_requested"
      ? [...sourceMatchedTracks].sort(compareConsultationTracks)
      : sourceMatchedTracks
    const searchSubjectTracks = options.consultationOwnerId === undefined || !ownerScoped
      ? item.tracks
      : matchingTracks
    const parentOnlyInquiry = options.includeServerSelectedInquiryParents === true
      && normalizedViewKey === "inquiry"
      && item.task.type === "registration"
      && item.tracks.length === 0
    if (
      (matchingTracks.length === 0 && !parentOnlyInquiry)
      || !matchesRegistrationCaseSearch(item, matchingTracks, normalizedQuery, searchSubjectTracks)
    ) return []
    const representativeTrack = matchingTracks[0] || null
    return [{
      ...item,
      viewKey: normalizedViewKey,
      matchingTracks,
      representativeTrack,
      parentOnlyInquiry,
      representativeSortValue: representativeTrack ? getRegistrationCaseTrackTimeValue(representativeTrack) : "",
    }]
  })

  if (normalizedViewKey !== "consultation_requested") return matched
  return [...matched].sort(compareConsultationCaseItems)
}

function normalizeRegistrationWorkflowViewKey(value: string): RegistrationWorkflowViewKey {
  if (value === "consulting") return "consultation_requested"
  if (value === "closed") return "completed"
  return value as RegistrationWorkflowViewKey
}

export function getRegistrationCaseTrackTimeValue(
  track: Pick<
    RegistrationCaseListTrackItem,
    "status" | "stageEnteredAt" | "phoneReadyAt" | "visitScheduledAt"
  >,
): string {
  if (track.phoneReadyAt) return track.phoneReadyAt
  if (track.visitScheduledAt) return track.visitScheduledAt
  return ""
}

function compareConsultationCaseItems(
  left: RegistrationCaseListViewItem,
  right: RegistrationCaseListViewItem,
): number {
  const trackComparison = left.representativeTrack && right.representativeTrack
    ? compareConsultationTrackPriorityAndTime(left.representativeTrack, right.representativeTrack)
    : 0
  if (trackComparison !== 0) return trackComparison
  return left.taskId.localeCompare(right.taskId)
}

function compareConsultationTracks(
  left: RegistrationCaseListTrackItem,
  right: RegistrationCaseListTrackItem,
): number {
  const priorityAndTimeComparison = compareConsultationTrackPriorityAndTime(left, right)
  if (priorityAndTimeComparison !== 0) return priorityAndTimeComparison
  return left.sourceIndex - right.sourceIndex
}

function compareConsultationTrackPriorityAndTime(
  left: RegistrationCaseListTrackItem,
  right: RegistrationCaseListTrackItem,
): number {
  const leftIsPhone = left.status === "consultation_waiting"
  const rightIsPhone = right.status === "consultation_waiting"
  if (leftIsPhone !== rightIsPhone) return leftIsPhone ? -1 : 1
  if (leftIsPhone && rightIsPhone) {
    const timeComparison = compareOptionalDateAscending(left.phoneReadyAt, right.phoneReadyAt)
    if (timeComparison !== 0) return timeComparison
  }
  return 0
}

function compareOptionalDateAscending(left: string | null, right: string | null): number {
  const leftTime = Date.parse(left || "")
  const rightTime = Date.parse(right || "")
  const normalizedLeft = Number.isFinite(leftTime) ? leftTime : Number.POSITIVE_INFINITY
  const normalizedRight = Number.isFinite(rightTime) ? rightTime : Number.POSITIVE_INFINITY
  if (normalizedLeft === normalizedRight) return 0
  return normalizedLeft < normalizedRight ? -1 : 1
}

function matchesRegistrationCaseSearch(
  item: RegistrationCaseListItem,
  matchingTracks: RegistrationCaseListTrackItem[],
  normalizedQuery: string,
  subjectTracks: readonly RegistrationCaseListTrackItem[] = item.tracks,
): boolean {
  if (!normalizedQuery) return true
  const registration = item.task.registration
  return [
    item.studentName,
    item.task.title,
    registration?.parentPhone,
    registration?.studentPhone,
    registration?.schoolGrade,
    registration?.schoolName,
    registration?.requestNote,
    ...subjectTracks.map((track) => track.subject),
    ...matchingTracks.flatMap((track) => [track.directorName, track.visitPlace]),
  ].some((value) => normalizeRegistrationCaseSearchText(value).includes(normalizedQuery))
}

function normalizeRegistrationCaseSearchText(value: unknown): string {
  return String(value || "").trim().toLowerCase().replace(/[\s-]+/g, "")
}
