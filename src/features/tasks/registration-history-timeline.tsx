"use client"

import { useMemo, useState } from "react"

import { Badge } from "@/components/ui/badge"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"

import type { OpsProfileOption } from "./ops-task-service"
import {
  buildRegistrationSubjectHistory,
  type RegistrationSubjectHistoryItem,
} from "./registration-track-history.js"
import type { OpsRegistrationCaseDetail } from "./registration-track-service"

export type RegistrationHistoryTimelineProps = {
  detail: OpsRegistrationCaseDetail
  profiles: OpsProfileOption[]
  embedded?: boolean
}

const HISTORY_DATE_FORMATTER = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
})

const SYSTEM_SOURCE_LABELS: Record<string, string> = {
  registration_director_defaults: "상담 책임자 자동 배정",
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
}

function historyTimeLabel(item: RegistrationSubjectHistoryItem) {
  const timestamp = historyTimeValue(item)
  return timestamp === null ? "시간 확인 불가" : HISTORY_DATE_FORMATTER.format(timestamp)
}

function historyActorLabel(item: RegistrationSubjectHistoryItem, profileById: Map<string, string>) {
  if (item.actorKind === "migration") return "이전 시스템에서 이관"
  if (item.actorKind === "system") {
    return item.systemSource
      ? `시스템 · ${SYSTEM_SOURCE_LABELS[item.systemSource] || "자동 처리"}`
      : "시스템"
  }
  if (item.actorKind === "user") {
    return item.actorId ? profileById.get(item.actorId) || "알 수 없음" : "알 수 없음"
  }
  return "알 수 없음"
}

const APPOINTMENT_CHANGE_LABELS: Record<string, string> = {
  appointment_updated: "예약 변경",
  appointment_replaced: "예약 교체",
  appointment_subject_deselected: "예약 과목 제외",
  appointment_canceled: "예약 취소",
}

function historyDetailValue(value: unknown, date = false) {
  if (typeof value !== "string" || !value) return ""
  if (!date) return value
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? value : HISTORY_DATE_FORMATTER.format(parsed)
}

// Only convert standalone timestamps with an explicit offset, not IDs or embedded URLs.
const ISO_TIMESTAMP = /\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)/u
const EXACT_TIMESTAMP = new RegExp(`^${ISO_TIMESTAMP.source}$`, "u")
const SUMMARY_TIMESTAMP = new RegExp(String.raw`(^|[\s([{,;])(${ISO_TIMESTAMP.source})(?=$|[\s,;)\]}]|[.!?](?=\s|$))`, "gu")

function parseHistoryTimestamp(value: string): number | null {
  if (!EXACT_TIMESTAMP.test(value)) return null
  const year = Number(value.slice(0, 4))
  const month = Number(value.slice(5, 7))
  const day = Number(value.slice(8, 10))
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  const monthDays = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]
  const timestamp = Date.parse(value)
  return monthDays !== undefined && day >= 1 && day <= monthDays && Number.isFinite(timestamp) ? timestamp : null
}

function historyTimeValue(item: RegistrationSubjectHistoryItem) {
  return item.timeKind === "exact" && item.occurredAt ? parseHistoryTimestamp(item.occurredAt) : null
}

function formatHistorySummary(summary: string) {
  return summary.replace(SUMMARY_TIMESTAMP, (match, prefix: string, timestamp: string) => {
    const parsed = parseHistoryTimestamp(timestamp)
    return parsed === null ? match : prefix + HISTORY_DATE_FORMATTER.format(parsed)
  })
}

function appointmentChangeLine(value: unknown) {
  const change = record(value)
  const metadata = record(change.metadata)
  const facts: string[] = []
  const oldScheduledAt = historyDetailValue(metadata.oldScheduledAt, true)
  const scheduledAt = historyDetailValue(metadata.scheduledAt, true)
  const oldPlace = historyDetailValue(metadata.oldPlace)
  const place = historyDetailValue(metadata.place)

  if (oldScheduledAt && scheduledAt) facts.push(`예약 시각: ${oldScheduledAt} → ${scheduledAt}`)
  else if (scheduledAt) facts.push(`예약 시각: ${scheduledAt}`)
  else if (oldScheduledAt) facts.push(`이전 예약 시각: ${oldScheduledAt}`)
  if (oldPlace && place) facts.push(`장소: ${oldPlace} → ${place}`)
  else if (place) facts.push(`장소: ${place}`)
  else if (oldPlace) facts.push(`이전 장소: ${oldPlace}`)
  const reason = typeof change.reasonLabel === "string" && change.reasonLabel
    ? change.reasonLabel
    : typeof change.reason === "string" && change.reason
      ? change.reason
      : ""
  if (reason) facts.push(`사유: ${reason}`)

  const eventType = typeof change.eventType === "string" ? change.eventType : ""
  const label = APPOINTMENT_CHANGE_LABELS[eventType] || "예약 변경"
  return facts.length > 0 ? `${label} · ${facts.join(" · ")}` : label
}

function historyInlineSummary(
  item: RegistrationSubjectHistoryItem,
  profileById: Map<string, string>,
) {
  const metadata = record(item.metadata)
  const parts: string[] = []
  if (typeof metadata.scheduledAt === "string" && metadata.scheduledAt) {
    const formatted = historyDetailValue(metadata.scheduledAt, true)
    if (formatted) parts.push(formatted)
  }
  if (typeof metadata.place === "string" && metadata.place) {
    parts.push(metadata.place)
  }
  if (typeof metadata.directorProfileId === "string" && metadata.directorProfileId) {
    const directorName = profileById.get(metadata.directorProfileId)
    if (directorName) parts.push(`담당: ${directorName}`)
  }
  if (parts.length > 0) return parts.join(" · ")
  if (item.description && !/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(item.description)) {
    return formatHistorySummary(item.description)
  }
  return ""
}

function historyDetailLines(
  item: RegistrationSubjectHistoryItem,
  profileById: Map<string, string>,
) {
  const metadata = record(item.metadata)
  const appointmentChanges = Array.isArray(metadata.appointmentChanges) ? metadata.appointmentChanges : []
  const subjectTransitions = Array.isArray(metadata.subjectTransitions) ? metadata.subjectTransitions : []
  const lines: string[] = []

  for (const appointmentChange of appointmentChanges) {
    lines.push(appointmentChangeLine(appointmentChange))
  }
  if (subjectTransitions.length > 1) lines.push(`과목별 단계 기록 ${subjectTransitions.length}건`)
  if (typeof metadata.scheduledAt === "string" && metadata.scheduledAt) {
    const scheduledAt = new Date(metadata.scheduledAt)
    lines.push(`예약 시각: ${Number.isNaN(scheduledAt.getTime()) ? metadata.scheduledAt : HISTORY_DATE_FORMATTER.format(scheduledAt)}`)
  }
  if (typeof metadata.place === "string" && metadata.place) lines.push(`장소: ${metadata.place}`)
  if (typeof metadata.directorProfileId === "string" && metadata.directorProfileId) {
    const directorName = profileById.get(metadata.directorProfileId)
    if (directorName) lines.push(`상담 책임자: ${directorName}`)
  }
  if (item.description) lines.push(`기록 요약: ${formatHistorySummary(item.description)}`)
  if (lines.length === 0) lines.push("표시할 세부 정보가 없습니다.")
  return lines
}

function RegistrationHistoryDetails({ lines }: { lines: string[] }) {
  const [open, setOpen] = useState(false)

  return (
    <Collapsible open={open} onOpenChange={setOpen} className="text-xs text-muted-foreground">
      <CollapsibleTrigger type="button" className="w-fit cursor-pointer font-medium text-muted-foreground transition-colors hover:text-foreground">
        {open ? "상세 닫기" : "상세 보기"}
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ul className="mt-1.5 grid gap-1 border-t border-border/50 pt-2 pl-4">
          {lines.map((line) => <li key={line} className="list-disc break-words">{line}</li>)}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  )
}

export function RegistrationHistoryTimeline({ detail, profiles, embedded = false }: RegistrationHistoryTimelineProps) {
  const history = useMemo(() => buildRegistrationSubjectHistory(detail)
    .map((item) => ({ item, time: historyTimeValue(item) }))
    .sort((a, b) => a.time === null ? (b.time === null ? 0 : 1) : b.time === null ? -1 : b.time - a.time)
    .map(({ item }) => item), [detail])
  const profileById = useMemo(
    () => new Map(profiles.map((profile) => [profile.id, profile.label])),
    [profiles],
  )
  return (
    <section
      className={embedded
        ? "grid min-w-0 gap-3 p-3.5"
        : "grid min-w-0 gap-3 rounded-[var(--radius-surface)] border border-border/75 p-3.5"}
      aria-label="등록 자동 이력"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold tracking-tight">자동 이력</h3>
      </div>
      {history.length > 0 ? (
        <p className="text-xs text-muted-foreground">한국 시각 기준으로 최신 기록부터 표시합니다. 시각을 확인할 수 없는 기록은 아래에 모았습니다.</p>
      ) : null}
      {history.length === 0 ? (
        <p className="rounded-[var(--radius-surface)] border border-dashed border-border/75 bg-muted/20 px-3 py-6 text-center text-sm text-muted-foreground">
          아직 자동 이력이 없습니다.
        </p>
      ) : (
        <ol className="grid gap-2">
          {history.map((item) => {
            const detailLines = historyDetailLines(item, profileById)
            const summary = historyInlineSummary(item, profileById)
            return (
              <li key={item.id} className="grid min-w-0 gap-1.5 rounded-[var(--radius-surface)] border border-border/70 bg-card/70 px-3.5 py-2.5">
                <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-semibold text-foreground">{formatHistorySummary(item.title)}</span>
                      {item.subjects.map((subject) => <Badge key={subject} variant="secondary" className="h-5 px-1.5 text-[11px] font-medium">{subject}</Badge>)}
                    </div>
                    <p className="mt-1 text-xs tabular-nums text-muted-foreground">
                      {historyActorLabel(item, profileById)} · {historyTimeLabel(item)}
                    </p>
                    {summary ? (
                      <div className="mt-1 text-xs text-foreground/85 break-words">{summary}</div>
                    ) : null}
                  </div>
                </div>
                <RegistrationHistoryDetails lines={detailLines} />
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}
