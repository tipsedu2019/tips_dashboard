"use client"

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { CalendarDays, ChevronLeft, ChevronRight, List, RefreshCw } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"

import { OpsListLoadingCards } from "./ops-list-loading"

import type {
  RegistrationAppointmentCalendarItem,
  RegistrationAppointmentCalendarKindCounts,
  RegistrationAppointmentCalendarKindFilter,
  RegistrationAppointmentCalendarRange,
  RegistrationAppointmentCalendarStatus,
} from "./registration-appointment-calendar-model"
import {
  filterRegistrationAppointmentCalendarItems,
  getRegistrationAppointmentCalendarKindCounts,
  getRegistrationAppointmentCalendarRange,
  getRegistrationCalendarLocation,
  getSeoulRegistrationDateKey,
} from "./registration-appointment-calendar-model"
import { loadRegistrationAppointmentCalendar } from "./registration-track-service"

const SEOUL_TIME_ZONE = "Asia/Seoul"
const STATUS_ORDER: RegistrationAppointmentCalendarStatus[] = ["scheduled", "completed", "canceled"]
const STATUS_LABELS: Record<RegistrationAppointmentCalendarStatus, string> = {
  scheduled: "예약",
  completed: "완료",
  canceled: "취소",
}
const KIND_LABELS = {
  level_test: "레벨테스트",
  visit_consultation: "방문상담",
  observation: "청강",
} as const
const WEEKDAY_LABELS = ["월", "화", "수", "목", "금", "토", "일"]

type CalendarView = "month" | "week"

type RegistrationAppointmentCalendarProps = {
  onOpenAppointment: (item: RegistrationAppointmentCalendarItem) => void
  observationRuntimeVersion: 0 | 1
  refreshToken?: string | number
  kindFilter?: RegistrationAppointmentCalendarKindFilter
  onKindCountsChange?: (counts: RegistrationAppointmentCalendarKindCounts) => void
}

function dateKeyFromUtcDate(date: Date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`
}

function utcDateFromKey(dateKey: string) {
  const [year, month, day] = dateKey.split("-").map(Number)
  return new Date(Date.UTC(year, month - 1, day, 12))
}

function shiftDateKey(dateKey: string, days: number) {
  const date = utcDateFromKey(dateKey)
  date.setUTCDate(date.getUTCDate() + days)
  return dateKeyFromUtcDate(date)
}

function shiftMonthDateKey(dateKey: string, months: number) {
  const date = utcDateFromKey(dateKey)
  date.setUTCDate(1)
  date.setUTCMonth(date.getUTCMonth() + months)
  return dateKeyFromUtcDate(date)
}

function startOfWeekDateKey(dateKey: string) {
  const date = utcDateFromKey(dateKey)
  const mondayOffset = (date.getUTCDay() + 6) % 7
  return shiftDateKey(dateKey, -mondayOffset)
}

const SEOUL_TIME_FORMATTER = new Intl.DateTimeFormat("ko-KR", {
  timeZone: SEOUL_TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
})
const UTC_YEAR_MONTH_FORMATTER = new Intl.DateTimeFormat("ko-KR", {
  year: "numeric",
  month: "long",
  timeZone: "UTC",
})
const UTC_MONTH_SHORT_DAY_FORMATTER = new Intl.DateTimeFormat("ko-KR", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
})
const UTC_MONTH_LONG_DAY_FORMATTER = new Intl.DateTimeFormat("ko-KR", {
  month: "long",
  day: "numeric",
  timeZone: "UTC",
})
const UTC_MONTH_LONG_DAY_WEEKDAY_FORMATTER = new Intl.DateTimeFormat("ko-KR", {
  month: "long",
  day: "numeric",
  weekday: "short",
  timeZone: "UTC",
})

function formatDateKeyWith(dateKey: string, formatter: Intl.DateTimeFormat) {
  return formatter.format(utcDateFromKey(dateKey))
}

function formatSeoulTime(timestamp: string) {
  return SEOUL_TIME_FORMATTER.format(new Date(timestamp))
}

function calendarDays(range: RegistrationAppointmentCalendarRange, view: CalendarView) {
  if (view === "week") {
    return Array.from({ length: 7 }, (_, index) => shiftDateKey(range.startDateKey, index))
  }
  const gridStart = startOfWeekDateKey(range.startDateKey)
  const monthEndWeekStart = startOfWeekDateKey(shiftDateKey(range.endDateKey, -1))
  const gridEnd = shiftDateKey(monthEndWeekStart, 7)
  const days: string[] = []
  for (let dateKey = gridStart; dateKey < gridEnd; dateKey = shiftDateKey(dateKey, 1)) days.push(dateKey)
  return days
}

const KIND_BADGE_STYLE = {
  level_test: "border-sky-300/60 bg-sky-50 text-sky-900 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-100",
  visit_consultation: "border-violet-300/60 bg-violet-50 text-violet-900 dark:border-violet-800 dark:bg-violet-950/60 dark:text-violet-100",
  observation: "border-teal-300/60 bg-teal-50 text-teal-900 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-100",
} as const
const FACT_BADGE = "h-auto min-w-0 max-w-full rounded-md px-1.5 py-0.5 text-left text-[11px] leading-tight whitespace-normal [overflow-wrap:anywhere]"

function appointmentCard(
  item: RegistrationAppointmentCalendarItem,
  dateKey: string,
  onOpenAppointment: (item: RegistrationAppointmentCalendarItem) => void,
) {
  const startTime = formatSeoulTime(item.scheduledAt)
  const endAt = item.kind === "observation" ? item.observationEndsAt : null
  const endDateKey = endAt ? getSeoulRegistrationDateKey(endAt) : null
  const endTime = endAt && endDateKey ? (endDateKey !== dateKey
    ? `${formatDateKeyWith(endDateKey, UTC_MONTH_LONG_DAY_FORMATTER)} ${formatSeoulTime(endAt)}`
    : formatSeoulTime(endAt)) : null
  const locations = getRegistrationCalendarLocation(item.place, item.observationClassroomName || "")
  const observationDetails = item.kind === "observation"
    ? [item.observationClassName, item.observationTeacherName].filter(Boolean)
    : []
  const detailLabel = [
    item.studentName,
    formatDateKeyWith(dateKey, UTC_MONTH_LONG_DAY_WEEKDAY_FORMATTER),
    endTime ? `${startTime}–${endTime}` : startTime,
    ...locations,
    ...item.subjects,
    KIND_LABELS[item.kind],
    STATUS_LABELS[item.status],
    ...observationDetails,
  ].join(" · ")
  return (
    <button
      key={item.id}
      type="button"
      data-registration-calendar-item=""
      data-registration-calendar-kind={item.kind}
      data-registration-calendar-appointment-id={item.appointmentId}
      data-registration-calendar-task-id={item.taskId}
      onClick={() => onOpenAppointment(item)}
      aria-label={detailLabel + " 상세"}
      title={detailLabel}
      className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-1 rounded-md border bg-background px-1.5 py-2 text-left shadow-sm transition-colors hover:border-primary/45 hover:bg-muted/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span data-calendar-fact="student" className="min-w-0 text-xs leading-snug font-semibold [overflow-wrap:anywhere]">{item.studentName}</span>
      <span data-calendar-fact="time" className="flex min-w-0 flex-wrap gap-1">
        <Badge variant="secondary" className={FACT_BADGE + " flex-wrap justify-start gap-x-0.5 gap-y-0 tabular-nums"}>
          <time dateTime={item.scheduledAt}>{startTime}</time>
          {endTime && endAt ? <><span aria-hidden="true">–</span><time dateTime={endAt}>{endTime}</time></> : null}
        </Badge>
      </span>
      <span data-calendar-fact="place" className="flex min-w-0 flex-wrap gap-1">
        {locations.map((location) => <Badge key={location} variant="outline" className={FACT_BADGE}>{location}</Badge>)}
      </span>
      <span data-calendar-fact="subject" className="flex min-w-0 flex-wrap gap-1">
        {item.subjects.map((subject) => <Badge key={subject} variant="secondary" className={FACT_BADGE}>{subject}</Badge>)}
      </span>
      <span data-calendar-fact="kind" className="flex min-w-0 flex-wrap gap-1">
        <Badge variant="outline" className={FACT_BADGE + " " + KIND_BADGE_STYLE[item.kind]}>{KIND_LABELS[item.kind]}</Badge>
        <Badge variant="outline" className={FACT_BADGE + " text-muted-foreground"}>{STATUS_LABELS[item.status]}</Badge>
      </span>
      {observationDetails.length > 0 ? (
        <span data-appointment-observation-details="" className="min-w-0 text-[11px] leading-snug text-muted-foreground [overflow-wrap:anywhere]">
          {observationDetails.join(" · ")}
        </span>
      ) : null}
    </button>
  )
}

export function RegistrationAppointmentCalendar({
  onOpenAppointment,
  observationRuntimeVersion,
  refreshToken = "",
  kindFilter = "all",
  onKindCountsChange,
}: RegistrationAppointmentCalendarProps) {
  const [view, setView] = useState<CalendarView>("month")
  const [anchorDateKey, setAnchorDateKey] = useState(() => getSeoulRegistrationDateKey())
  const [statuses, setStatuses] = useState<RegistrationAppointmentCalendarStatus[]>(["scheduled"])
  const [acceptedCalendar, setAcceptedCalendar] = useState<{
    scope: string
    items: RegistrationAppointmentCalendarItem[]
  } | null>(null)
  const [requestPending, setRequestPending] = useState(true)
  const [failedScope, setFailedScope] = useState<string | null>(null)
  const [retryToken, setRetryToken] = useState(0)
  const loadGenerationRef = useRef(0)
  const range = useMemo(() => getRegistrationAppointmentCalendarRange(view, anchorDateKey), [anchorDateKey, view])
  // Never expose actionable cards or counts from a different filter scope, even
  // before the next effect starts. Kind is an independent client-side filter.
  const scope = JSON.stringify([range.rangeStart, range.rangeEnd, statuses])
  const hasAcceptedScope = acceptedCalendar?.scope === scope
  const error = failedScope === scope ? "등록 예약을 불러오지 못했습니다. 다시 시도하세요." : ""
  const showCalendarSkeleton = statuses.length > 0 && !hasAcceptedScope && !error
  const loading = statuses.length > 0 && (requestPending || showCalendarSkeleton)
  const days = useMemo(() => calendarDays(range, view), [range, view])
  const todayDateKey = getSeoulRegistrationDateKey()
  const runtimeSafeItems = useMemo(
    () => {
      if (acceptedCalendar?.scope !== scope || statuses.length === 0) return []
      return acceptedCalendar.items.filter((item) => {
        if (observationRuntimeVersion === 0 && item.kind === "observation") return false
        const dateKey = getSeoulRegistrationDateKey(item.scheduledAt)
        return statuses.includes(item.status) && dateKey >= range.startDateKey && dateKey < range.endDateKey
      })
    },
    [acceptedCalendar, observationRuntimeVersion, range.endDateKey, range.startDateKey, scope, statuses],
  )
  const visibleItems = useMemo(
    () => filterRegistrationAppointmentCalendarItems(runtimeSafeItems, kindFilter),
    [kindFilter, runtimeSafeItems],
  )
  const kindCounts = useMemo(
    () => getRegistrationAppointmentCalendarKindCounts(runtimeSafeItems),
    [runtimeSafeItems],
  )

  const itemsByDate = useMemo(() => {
    const grouped = new Map<string, RegistrationAppointmentCalendarItem[]>()
    for (const item of visibleItems) {
      const dateKey = getSeoulRegistrationDateKey(item.scheduledAt)
      const current = grouped.get(dateKey) || []
      current.push(item)
      grouped.set(dateKey, current)
    }
    for (const current of grouped.values()) {
      current.sort((left, right) => left.scheduledAt.localeCompare(right.scheduledAt) || left.appointmentId.localeCompare(right.appointmentId))
    }
    return grouped
  }, [visibleItems])

  const load = useCallback(async () => {
    const generation = ++loadGenerationRef.current
    if (statuses.length === 0) {
      setRequestPending(false)
      setFailedScope(null)
      return
    }
    setRequestPending(true)
    setFailedScope(null)
    try {
      const nextItems = await loadRegistrationAppointmentCalendar({
        rangeStart: range.rangeStart,
        rangeEnd: range.rangeEnd,
        statuses,
        observationRuntimeVersion,
      })
      if (loadGenerationRef.current !== generation) return
      setAcceptedCalendar({ scope, items: nextItems })
    } catch {
      if (loadGenerationRef.current !== generation) return
      // A settled read error may mean access was revoked. Do not leave private
      // cached cards actionable; transports do not always preserve HTTP status.
      setAcceptedCalendar(null)
      setFailedScope(scope)
    } finally {
      if (loadGenerationRef.current === generation) setRequestPending(false)
    }
  }, [observationRuntimeVersion, range.rangeEnd, range.rangeStart, scope, statuses])

  useEffect(() => {
    void load()
  }, [load, refreshToken, retryToken])

  useLayoutEffect(() => onKindCountsChange?.(kindCounts), [kindCounts, onKindCountsChange])

  function toggleStatus(status: RegistrationAppointmentCalendarStatus) {
    setStatuses((current) => current.includes(status)
      ? current.filter((value) => value !== status)
      : STATUS_ORDER.filter((value) => value === status || current.includes(value)))
  }

  function move(direction: -1 | 1) {
    setAnchorDateKey((current) => view === "month"
      ? shiftMonthDateKey(current, direction)
      : shiftDateKey(current, direction * 7))
  }

  const title = view === "month"
    ? formatDateKeyWith(range.startDateKey, UTC_YEAR_MONTH_FORMATTER)
    : `${formatDateKeyWith(range.startDateKey, UTC_MONTH_SHORT_DAY_FORMATTER)} – ${formatDateKeyWith(shiftDateKey(range.endDateKey, -1), UTC_MONTH_SHORT_DAY_FORMATTER)}`

  return (
    <section className="grid min-w-0 gap-3" aria-label="등록 예약 달력">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-1">
          <Button type="button" variant="outline" size="icon" className="[@media(any-pointer:coarse)]:min-h-12 [@media(any-pointer:coarse)]:min-w-12" onClick={() => move(-1)} aria-label="이전 기간">
            <ChevronLeft className="size-4" />
          </Button>
          <Button type="button" variant="outline" size="sm" className="[@media(any-pointer:coarse)]:min-h-12 [@media(any-pointer:coarse)]:min-w-12" onClick={() => setAnchorDateKey(getSeoulRegistrationDateKey())}>오늘</Button>
          <Button type="button" variant="outline" size="icon" className="[@media(any-pointer:coarse)]:min-h-12 [@media(any-pointer:coarse)]:min-w-12" onClick={() => move(1)} aria-label="다음 기간">
            <ChevronRight className="size-4" />
          </Button>
          <h2 className="ml-2 truncate text-base font-semibold">{title}</h2>
        </div>
        <div role="group" className="inline-flex w-fit rounded-md border bg-background p-1" aria-label="등록 예약 달력 보기">
          <button
            type="button"
            aria-pressed={view === "month"}
            onClick={() => setView("month")}
            className={`inline-flex items-center gap-1 rounded px-2.5 py-1.5 text-sm font-medium [@media(any-pointer:coarse)]:min-h-12 [@media(any-pointer:coarse)]:min-w-12 ${view === "month" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"}`}
          >
            <CalendarDays className="size-4" /> 월
          </button>
          <button
            type="button"
            aria-pressed={view === "week"}
            onClick={() => setView("week")}
            className={`inline-flex items-center gap-1 rounded px-2.5 py-1.5 text-sm font-medium [@media(any-pointer:coarse)]:min-h-12 [@media(any-pointer:coarse)]:min-w-12 ${view === "week" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"}`}
          >
            <List className="size-4" /> 주
          </button>
        </div>
      </div>

      <div role="group" className="flex flex-wrap items-center gap-2" aria-label="등록 예약 상태 필터">
        {STATUS_ORDER.map((status) => (
          <button
            key={status}
            type="button"
            aria-pressed={statuses.includes(status)}
            onClick={() => toggleStatus(status)}
            className={`rounded-full border px-3 py-1.5 text-xs font-medium [@media(any-pointer:coarse)]:min-h-12 [@media(any-pointer:coarse)]:min-w-12 ${statuses.includes(status) ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground"}`}
          >
            {STATUS_LABELS[status]}
          </button>
        ))}
      </div>

      {error ? (
        <div role="alert" className="flex flex-col gap-2 rounded-md border border-destructive/30 p-3 text-sm text-destructive sm:flex-row sm:items-center sm:justify-between">
          <span>{error}</span>
          <Button type="button" variant="outline" size="sm" className="[@media(any-pointer:coarse)]:min-h-12 [@media(any-pointer:coarse)]:min-w-12" onClick={() => setRetryToken((current) => current + 1)}>
            <RefreshCw className="size-4" /> 다시 시도
          </Button>
        </div>
      ) : null}

      <span role="status" className="sr-only" data-appointment-read-status="">{loading ? "등록 예약을 확인하고 있습니다." : ""}</span>
      <div className="hidden min-w-0 overflow-hidden rounded-md border md:block" aria-busy={loading}>
        {view === "month" ? (
          <div data-testid="registration-appointment-month" className="grid grid-cols-7">
            {WEEKDAY_LABELS.map((label) => (
              <div key={label} className="border-b bg-muted/35 px-2 py-2 text-center text-xs font-medium text-muted-foreground">{label}</div>
            ))}
            {days.map((dateKey, index) => {
              const dayItems = itemsByDate.get(dateKey) || []
              const inMonth = dateKey.slice(0, 7) === range.startDateKey.slice(0, 7)
              return (
                <div
                  key={dateKey}
                  role="group"
                  aria-label={`${formatDateKeyWith(dateKey, UTC_MONTH_LONG_DAY_WEEKDAY_FORMATTER)} ${dayItems.length}건`}
                  className={`min-h-28 min-w-0 border-b p-1.5 ${index % 7 === 6 ? "" : "border-r"} ${inMonth ? "bg-background" : "bg-muted/20"}`}
                >
                  <div className="mb-1 flex items-center justify-between">
                    <span className={`inline-flex size-6 items-center justify-center rounded-full text-xs ${dateKey === todayDateKey ? "bg-primary font-semibold text-primary-foreground" : inMonth ? "text-foreground" : "text-muted-foreground"}`}>
                      {Number(dateKey.slice(-2))}
                    </span>
                    {dayItems.length > 0 ? <span className="text-[10px] text-muted-foreground">{dayItems.length}건</span> : null}
                  </div>
                  <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1">{showCalendarSkeleton && index < 7 ? <Skeleton data-appointment-skeleton="" aria-hidden="true" className="h-11 min-w-0" /> : null}{dayItems.map((item) => appointmentCard(item, dateKey, onOpenAppointment))}</div>
                </div>
              )
            })}
          </div>
        ) : (
          <div data-testid="registration-appointment-week" className="grid grid-cols-7">
            {days.map((dateKey, index) => (
              <div
                key={dateKey}
                role="group"
                aria-label={`${formatDateKeyWith(dateKey, UTC_MONTH_LONG_DAY_WEEKDAY_FORMATTER)} ${(itemsByDate.get(dateKey) || []).length}건`}
                className={`min-h-80 min-w-0 p-2 ${index < 6 ? "border-r" : ""}`}
              >
                <div className="mb-2 border-b pb-2 text-center text-xs font-medium">
                  <span className="text-muted-foreground">{WEEKDAY_LABELS[index]}</span>
                  <span className={`ml-1 inline-flex size-6 items-center justify-center rounded-full ${dateKey === todayDateKey ? "bg-primary text-primary-foreground" : ""}`}>{Number(dateKey.slice(-2))}</span>
                </div>
                <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1.5">{showCalendarSkeleton ? <Skeleton data-appointment-skeleton="" aria-hidden="true" className="h-11 min-w-0" /> : null}{(itemsByDate.get(dateKey) || []).map((item) => appointmentCard(item, dateKey, onOpenAppointment))}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div data-testid="registration-appointment-mobile-agenda" className="grid gap-3 md:hidden" aria-busy={loading}>
        {showCalendarSkeleton ? <OpsListLoadingCards /> : days.map((dateKey, index) => {
          const dayItems = itemsByDate.get(dateKey) || []
          if (dayItems.length === 0) return null
          return (
            <section key={dateKey} className="grid gap-2" aria-label={`${formatDateKeyWith(dateKey, UTC_MONTH_LONG_DAY_FORMATTER)} 예약`}>
              <h3 className="text-sm font-semibold">{formatDateKeyWith(dateKey, UTC_MONTH_LONG_DAY_FORMATTER)} {WEEKDAY_LABELS[(startOfWeekDateKey(dateKey) === range.startDateKey && view === "week") ? index : (utcDateFromKey(dateKey).getUTCDay() + 6) % 7]}요일</h3>
              <div className="grid gap-2">{dayItems.map((item) => appointmentCard(item, dateKey, onOpenAppointment))}</div>
            </section>
          )
        })}
      </div>

      {!showCalendarSkeleton && !error && visibleItems.length === 0 ? (
        <div aria-hidden={loading || undefined} className={`rounded-md border border-dashed px-4 py-12 text-center text-sm text-muted-foreground${loading ? " invisible" : ""}`}>
          선택한 기간과 상태에 해당하는 등록 예약이 없습니다.
        </div>
      ) : null}
    </section>
  )
}
