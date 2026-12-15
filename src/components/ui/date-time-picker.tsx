"use client"

import * as React from "react"
import { CalendarIcon, Clock, X } from "lucide-react"

import { isoToSeoulDateTimeInput } from "@/lib/seoul-datetime-input"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import { Input } from "@/components/ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"

const TIME_OPTION_START_MINUTES = 9 * 60
const TIME_OPTION_END_MINUTES = 23 * 60 + 30
const TIME_OPTION_STEP_MINUTES = 10
const FULL_DAY_TIME_OPTION_END_MINUTES = 24 * 60 - TIME_OPTION_STEP_MINUTES
const TIME_OPTIONS = Array.from({
  length: Math.floor((TIME_OPTION_END_MINUTES - TIME_OPTION_START_MINUTES) / TIME_OPTION_STEP_MINUTES) + 1,
}, (_, index) => {
  const totalMinutes = TIME_OPTION_START_MINUTES + index * TIME_OPTION_STEP_MINUTES
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`
})
const FULL_DAY_TIME_OPTIONS = Array.from({
  length: Math.floor(FULL_DAY_TIME_OPTION_END_MINUTES / TIME_OPTION_STEP_MINUTES) + 1,
}, (_, index) => {
  const totalMinutes = index * TIME_OPTION_STEP_MINUTES
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`
})

function normalizeTimeInput(value: string) {
  const raw = value.trim()
  if (!raw) return ""

  const colonMatch = raw.match(/^(\d{1,2}):(\d{1,2})$/)
  if (colonMatch) {
    const hours = Number(colonMatch[1])
    const minutes = Number(colonMatch[2])
    if (hours >= 0 && hours <= 23 && minutes >= 0 && minutes <= 59) {
      return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`
    }
    return ""
  }

  const digits = raw.replace(/\D/g, "")
  if (digits.length === 3 || digits.length === 4) {
    const hourText = digits.length === 3 ? digits.slice(0, 1) : digits.slice(0, 2)
    const minuteText = digits.slice(-2)
    const hours = Number(hourText)
    const minutes = Number(minuteText)
    if (hours >= 0 && hours <= 23 && minutes >= 0 && minutes <= 59) {
      return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`
    }
  }

  return ""
}

function getTimePickerOptions(options: string[], value: string, preserveSelectedTimeOption = true) {
  const normalizedOptions = Array.from(new Set(options.map(normalizeTimeInput).filter(Boolean)))
  const normalizedValue = normalizeTimeInput(value)
  if (preserveSelectedTimeOption && normalizedValue && !normalizedOptions.includes(normalizedValue)) normalizedOptions.push(normalizedValue)
  return normalizedOptions.sort()
}

function splitLocalDateTime(value: string, allowPartialValue = false) {
  if (allowPartialValue) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return { date: calendarDate(value), time: "" }
    if (/^\d{2}:\d{2}$/.test(value)) return { date: "", time: normalizeTimeInput(value) }
  }
  const match = value.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/)
  if (!match) return { date: "", time: "" }
  const time = normalizeTimeInput(match[2])
  if (!time || !calendarDate(match[1])) return { date: "", time: "" }
  return { date: match[1], time }
}

function exactMinute(value: string) {
  const text = value.trim()
  return /^([01]\d|2[0-3]):?[0-5]\d$/.test(text) ? normalizeTimeInput(text) : ""
}

function calendarDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000-")) return ""
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : ""
}

function mergeLocalDateTime(dateValue: string, timeValue: string) {
  const date = calendarDate(dateValue)
  const time = exactMinute(timeValue)
  return date && time ? `${date}T${time}` : ""
}

export type DateTimePickerDraftState = {
  date: string
  time: string
  isComplete: boolean
  isPartial: boolean
}

export function getDateTimePickerDraftState(dateValue: string, timeValue: string): DateTimePickerDraftState {
  const date = calendarDate(dateValue)
  const time = exactMinute(timeValue)
  return {
    date,
    time,
    isComplete: Boolean(date && time),
    isPartial: Boolean(dateValue || timeValue) && !(date && time),
  }
}

function toDateKey(value: Date | string | undefined) {
  if (!value) return ""
  if (value instanceof Date) {
    const year = value.getFullYear()
    const month = String(value.getMonth() + 1).padStart(2, "0")
    const day = String(value.getDate()).padStart(2, "0")
    return `${year}-${month}-${day}`
  }
  const match = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/)
  return match ? `${match[1]}-${match[2]}-${match[3]}` : ""
}

function parseDateKey(value: string) {
  const match = toDateKey(value).match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!match) return undefined
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
}

function formatDateLabel(value: string) {
  const match = toDateKey(value).match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!match) return ""
  return `${match[1]}. ${match[2]}. ${match[3]}.`
}

function formatTimeLabel(value: string) {
  const normalized = normalizeTimeInput(value)
  if (!normalized) return ""
  const [hourText, minuteText] = normalized.split(":")
  const hour = Number(hourText)
  const meridiem = hour < 12 ? "오전" : "오후"
  const displayHour = hour % 12 || 12
  return `${meridiem} ${String(displayHour).padStart(2, "0")}:${minuteText}`
}

function getPickerAccessibleLabel(label: string, selectedLabel: string) {
  return selectedLabel ? `${label}: ${selectedLabel}` : label
}

function getNextTimeOptionIndex(key: string, currentIndex: number, optionCount: number) {
  if (optionCount <= 0) return -1
  if (key === "ArrowDown") return (currentIndex + 1) % optionCount
  if (key === "ArrowUp") return (currentIndex - 1 + optionCount) % optionCount
  if (key === "Home") return 0
  if (key === "End") return optionCount - 1
  return -1
}

type DatePickerControlProps = {
  defaultMonth?: Date
  month?: Date
  onMonthChange?: (month: Date) => void
  strictLinkedDates?: boolean
  id?: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
  ariaLabel?: string
  ariaDescribedBy?: string
  className?: string
  disabled?: boolean
  linkedDates?: Array<{ value: string; label?: string }>
  linkedDatesLabel?: string
  restrictToLinkedDates?: boolean
  showLinkedDates?: boolean
  disablePortal?: boolean
  triggerRef?: React.Ref<HTMLButtonElement>
}

export function DatePickerControl({ defaultMonth, month, onMonthChange, strictLinkedDates = false,
  id,
  value,
  onChange,
  placeholder = "날짜 선택",
  ariaLabel = "날짜 선택",
  ariaDescribedBy,
  className,
  disabled = false,
  linkedDates = [],
  linkedDatesLabel = "선택 가능 날짜",
  restrictToLinkedDates = false,
  showLinkedDates = true,
  disablePortal = false,
  triggerRef,
}: DatePickerControlProps) {
  const [open, setOpen] = React.useState(false)
  const selectedDate = parseDateKey(value)
  const selectedDateLabel = formatDateLabel(value)
  const normalizedLinkedDates = React.useMemo(() => (
    linkedDates
      .map((item) => ({ value: toDateKey(item.value), label: item.label || toDateKey(item.value) }))
      .filter((item) => item.value)
  ), [linkedDates])
  const linkedDateSet = React.useMemo(() => new Set(normalizedLinkedDates.map((item) => item.value)), [normalizedLinkedDates])

  function handleDateSelect(nextDate: string) {
    if (!nextDate) return
    if (restrictToLinkedDates && linkedDateSet.size > 0 && !linkedDateSet.has(nextDate)) return
    onChange(nextDate)
    setOpen(false)
  }

  return (
    <Popover open={open} onOpenChange={(nextOpen) => setOpen(disabled ? false : nextOpen)}>
      <PopoverTrigger asChild>
        <Button
          ref={triggerRef}
          id={id}
          type="button"
          variant="outline"
          disabled={disabled}
          aria-label={getPickerAccessibleLabel(ariaLabel, selectedDateLabel)}
          aria-describedby={ariaDescribedBy}
          className={cn(
            "h-9 w-full justify-between px-3 font-normal",
            !value && "text-muted-foreground",
            disabled && "cursor-not-allowed bg-muted/30 opacity-75",
            className,
          )}
        >
          <span className="truncate">{selectedDateLabel || placeholder}</span>
          <CalendarIcon aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" sideOffset={6} disablePortal={disablePortal} className="w-auto p-0">
        <Calendar
          defaultMonth={defaultMonth}
          month={month}
          onMonthChange={onMonthChange}
          mode="single"
          selected={selectedDate}
          disabled={strictLinkedDates || restrictToLinkedDates && linkedDateSet.size > 0 ? (date) => !linkedDateSet.has(toDateKey(date)) : undefined}
          onSelect={(date) => {
            const nextDate = toDateKey(date)
            handleDateSelect(nextDate)
          }}
        />
        {showLinkedDates && normalizedLinkedDates.length > 0 ? (
          <div className="grid gap-1.5 border-t bg-muted/30 px-2.5 py-2">
            <span className="text-xs font-semibold text-muted-foreground">{linkedDatesLabel}</span>
            <div className="flex max-w-72 flex-wrap gap-1">
              {normalizedLinkedDates.slice(0, 18).map((item) => (
                <button
                  key={`${item.value}-${item.label}`}
                  type="button"
                  onClick={() => handleDateSelect(item.value)}
                  className={cn(
                    "rounded border px-2 py-1 text-xs font-semibold transition",
                    item.value === toDateKey(value)
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-primary/25 bg-background text-primary hover:bg-primary/10",
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  )
}

type TimePickerControlProps = {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  ariaLabel?: string
  ariaDescribedBy?: string
  className?: string
  disabled?: boolean
  options?: string[]
  preserveSelectedTimeOption?: boolean
  disablePortal?: boolean
  showIcon?: boolean
}

function scrollTimeOptionWithinList(
  list: HTMLDivElement | null,
  option: HTMLButtonElement | null,
  align: "center" | "nearest",
) {
  if (!list || !option) return

  const listRect = list.getBoundingClientRect()
  const optionRect = option.getBoundingClientRect()

  if (align === "center") {
    const optionTop = optionRect.top - listRect.top + list.scrollTop
    list.scrollTop = Math.max(0, optionTop - ((list.clientHeight - optionRect.height) / 2))
    return
  }

  if (optionRect.top < listRect.top) {
    list.scrollTop -= listRect.top - optionRect.top
  } else if (optionRect.bottom > listRect.bottom) {
    list.scrollTop += optionRect.bottom - listRect.bottom
  }
}

function TimeOptionList({
  value: normalizedValue, options, ariaLabel, onChange, preserveSelectedTimeOption, autoFocus = false, className,
}: Required<Pick<TimePickerControlProps, "value" | "options" | "ariaLabel" | "onChange" | "preserveSelectedTimeOption">> & {
  autoFocus?: boolean
  className?: string
}) {
  const timeOptions = getTimePickerOptions(options, normalizedValue, preserveSelectedTimeOption)
  const resolvedActiveTime = timeOptions.includes(normalizedValue) ? normalizedValue : timeOptions[0] || ""
  const [focusedTime, setActiveTime] = React.useState(() => resolvedActiveTime)
  const activeTime = timeOptions.includes(focusedTime) ? focusedTime : resolvedActiveTime
  const selectedOptionRef = React.useRef<HTMLButtonElement>(null)
  const timeOptionRefs = React.useRef<Array<HTMLButtonElement | null>>([])
  const timeListRef = React.useRef<HTMLDivElement>(null)

  function handleTimeOptionKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    const nextIndex = getNextTimeOptionIndex(event.key, index, timeOptions.length)
    if (nextIndex < 0) return
    event.preventDefault()
    const nextTime = timeOptions[nextIndex]
    setActiveTime(nextTime)
    const nextOption = timeOptionRefs.current[nextIndex]
    nextOption?.focus({ preventScroll: true })
    scrollTimeOptionWithinList(timeListRef.current, nextOption, "nearest")
  }

  React.useEffect(() => {
    const animationFrame = window.requestAnimationFrame(() => {
      if (autoFocus) selectedOptionRef.current?.focus({ preventScroll: true })
      scrollTimeOptionWithinList(timeListRef.current, selectedOptionRef.current, "center")
    })
    return () => window.cancelAnimationFrame(animationFrame)
  }, [autoFocus])

  return (
    <div
      ref={timeListRef}
      role="listbox"
      aria-label={ariaLabel}
      className={cn("max-h-52 overscroll-contain overflow-y-auto p-1", className)}
      onWheelCapture={(event) => event.stopPropagation()}
      onTouchMoveCapture={(event) => event.stopPropagation()}
    >
      {timeOptions.map((time, index) => {
        const selected = time === normalizedValue
        return (
          <button
            key={time}
            ref={(node) => {
              timeOptionRefs.current[index] = node
              if (time === activeTime) selectedOptionRef.current = node
            }}
            type="button"
            role="option"
            aria-selected={selected}
            tabIndex={time === activeTime ? 0 : -1}
            className={cn(
              "flex w-full items-center rounded-md px-2 py-1.5 text-left text-sm outline-none transition hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/40",
              selected && "bg-primary text-primary-foreground hover:bg-primary",
            )}
            onClick={() => onChange(time)}
            onFocus={() => setActiveTime(time)}
            onKeyDown={(event) => handleTimeOptionKeyDown(event, index)}
          >
            {formatTimeLabel(time)}
          </button>
        )
      })}
    </div>
  )
}

export function TimePickerControl({
  value,
  onChange,
  placeholder = "시각 선택",
  ariaLabel = "시각 선택",
  ariaDescribedBy,
  className,
  disabled = false,
  options = TIME_OPTIONS,
  preserveSelectedTimeOption = true,
  disablePortal = false,
  showIcon = true,
}: TimePickerControlProps) {
  const normalizedValue = normalizeTimeInput(value)
  const selectedTimeLabel = formatTimeLabel(normalizedValue)
  const [open, setOpen] = React.useState(false)

  function selectTime(time: string) {
    onChange(time)
    setOpen(false)
  }

  return (
    <Popover open={open} onOpenChange={(nextOpen) => setOpen(!disabled && nextOpen)}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          disabled={disabled}
          aria-label={getPickerAccessibleLabel(ariaLabel, selectedTimeLabel)}
          aria-describedby={ariaDescribedBy}
          className={cn(
            "h-9 w-full justify-between px-3 font-normal",
            !normalizedValue && "text-muted-foreground",
            disabled && "cursor-not-allowed bg-muted/30 opacity-75",
            className,
          )}
        >
          <span className="truncate">{selectedTimeLabel || placeholder}</span>
          {showIcon ? <Clock aria-hidden="true" /> : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={6}
        disablePortal={disablePortal}
        className="w-[var(--radix-popover-trigger-width)] min-w-44 max-w-[calc(100vw-2rem)] p-0"
      >
        {open && (
          <TimeOptionList
            value={normalizedValue}
            options={options}
            preserveSelectedTimeOption={preserveSelectedTimeOption}
            ariaLabel={ariaLabel}
            onChange={selectTime}
            autoFocus
          />
        )}
      </PopoverContent>
    </Popover>
  )
}

type DateTimePickerControlProps = {
  id?: string
  ariaLabel: string
  ariaDescribedBy?: string
  clearAriaLabel?: string
  allowPartialValue?: boolean
  value: string
  onChange: (value: string) => void
  disabled?: boolean
  required?: boolean
  className?: string
  timeOptions?: string[]
  preserveSelectedTimeOption?: boolean
  restrictToTimeOptions?: boolean
  dateTriggerRef?: React.Ref<HTMLButtonElement>
  onDraftStateChange?: (state: DateTimePickerDraftState) => void
}

export function DateTimePickerControl({
  id,
  ariaLabel,
  ariaDescribedBy,
  clearAriaLabel = `${ariaLabel} 지우기`,
  allowPartialValue = false,
  value,
  onChange,
  disabled = false,
  required = false,
  className,
  timeOptions = FULL_DAY_TIME_OPTIONS,
  preserveSelectedTimeOption = true,
  restrictToTimeOptions = false,
  dateTriggerRef,
  onDraftStateChange,
}: DateTimePickerControlProps) {
  const requiredDescriptionId = React.useId()
  const errorId = React.useId()
  const triggerRef = React.useRef<HTMLButtonElement>(null)
  React.useImperativeHandle(dateTriggerRef, () => triggerRef.current!, [])
  const [open, setOpen] = React.useState(false)
  const [draft, setDraft] = React.useState(() => splitLocalDateTime(value, allowPartialValue))
  const initialDraft = React.useRef(draft)
  const onDraftStateChangeRef = React.useRef(onDraftStateChange)

  React.useEffect(() => {
    onDraftStateChangeRef.current = onDraftStateChange
  }, [onDraftStateChange])

  React.useEffect(() => {
    const next = splitLocalDateTime(value, allowPartialValue)
    setDraft(next)
    initialDraft.current = next
    setOpen(false)
  }, [value, allowPartialValue])

  React.useEffect(() => {
    onDraftStateChangeRef.current?.(getDateTimePickerDraftState(draft.date, draft.time))
  }, [draft.date, draft.time])

  React.useEffect(() => {
    if (!disabled) return
    setOpen(false)
    setDraft(initialDraft.current)
  }, [disabled])

  function cancel() {
    setDraft(initialDraft.current)
    setOpen(false)
  }

  function handleOpenChange(nextOpen: boolean) {
    if (nextOpen && !disabled) {
      initialDraft.current = draft
      setOpen(true)
    } else {
      // Preserve a lone half across interactions. Never replace a saved instant
      // with an incomplete or unapplied edit when the panel is dismissed.
      if (value || mergeLocalDateTime(draft.date, draft.time)) setDraft(initialDraft.current)
      setOpen(false)
    }
  }

  function apply(nextTime = draft.time) {
    const nextValue = mergeLocalDateTime(draft.date, nextTime)
    if (disabled || !nextValue || (restrictToTimeOptions && !timeOptions.includes(exactMinute(nextTime)))) return
    initialDraft.current = { date: draft.date, time: exactMinute(nextTime) }
    setDraft(initialDraft.current)
    setOpen(false)
    if (value !== nextValue) onChange(nextValue)
  }

  function handleClear() {
    if (disabled) return
    initialDraft.current = { date: "", time: "" }
    setDraft(initialDraft.current)
    setOpen(false)
    onChange("")
    triggerRef.current?.focus()
  }

  const today = open ? parseDateKey(isoToSeoulDateTimeInput(new Date().toISOString())) : undefined
  const minute = exactMinute(draft.time)
  const invalidTime = Boolean(draft.time && !minute)
  const unavailableTime = Boolean(minute && restrictToTimeOptions && !timeOptions.includes(minute))
  const canApply = Boolean(draft.date && minute && !unavailableTime)
  const hasDraft = Boolean(draft.date || draft.time)
  const partial = hasDraft && (!draft.date || !minute)
  const label = hasDraft
    ? `${draft.date ? draft.date.replace(/-/g, ".") : "날짜 선택"} ${minute || "시각 선택"}`
    : "날짜와 시각 선택"
  const description = [ariaDescribedBy, required && requiredDescriptionId, !open && partial && errorId].filter(Boolean).join(" ") || undefined

  return (
    <div data-slot="date-time-picker" className={cn("grid min-w-0 gap-1.5", className)}>
      {required ? <span id={requiredDescriptionId} className="sr-only">필수 입력</span> : null}
      <div className="flex min-w-0 items-center gap-1">
        <Popover modal open={open && !disabled} onOpenChange={handleOpenChange}>
          <PopoverTrigger asChild>
            <Button
              ref={triggerRef}
              id={id}
              type="button"
              variant="outline"
              size="form"
              disabled={disabled}
              aria-label={getPickerAccessibleLabel(ariaLabel, label)}
              aria-describedby={description}
              aria-invalid={(partial && !open) || undefined}
              className={cn("min-w-0 flex-1 justify-start gap-1.5 font-normal tabular-nums has-[>svg]:px-2", !hasDraft && "text-muted-foreground")}
            >
              <CalendarIcon aria-hidden="true" />
              <span>{label}</span>
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="start"
            sideOffset={6}
            collisionPadding={8}
            aria-label={`${ariaLabel} 선택`}
            className="max-h-[var(--radix-popover-content-available-height)] w-[22.5rem] max-w-[calc(100vw-1rem)] overflow-y-auto p-0"
            onOpenAutoFocus={(event) => {
              // Start at the calendar's tab stop so arrow navigation works immediately.
              if (!(event.target instanceof HTMLElement)) return
              const day = event.target.querySelector<HTMLButtonElement>('button[data-day][tabindex="0"]')
              if (!day) return
              event.preventDefault()
              day.focus({ preventScroll: true })
            }}
            onEscapeKeyDown={cancel}
          >
            <div className="grid grid-cols-[auto_minmax(0,1fr)] max-[359px]:grid-cols-1">
              <Calendar
                mode="single"
                required
                autoFocus
                selected={parseDateKey(draft.date)}
                today={today}
                defaultMonth={parseDateKey(draft.date) ?? today}
                onSelect={(day) => setDraft({ ...draft, date: toDateKey(day) })}
                className="mx-auto"
              />
              <div className="flex min-w-0 flex-col gap-1 border-l p-1.5 max-[359px]:border-t max-[359px]:border-l-0">
                {!restrictToTimeOptions && (
                  <Input
                    type="text"
                    autoComplete="off"
                    spellCheck={false}
                    inputMode="numeric"
                    aria-label={`${ariaLabel} 시각 직접 입력`}
                    aria-invalid={invalidTime || undefined}
                    aria-describedby={invalidTime ? errorId : undefined}
                    placeholder="HH:mm"
                    className="px-1 text-center tabular-nums"
                    value={draft.time}
                    onFocus={(event) => event.currentTarget.select()}
                    onChange={(event) => setDraft({ ...draft, time: event.currentTarget.value })}
                    onKeyDown={(event) => {
                      if (event.key !== "Enter" || event.nativeEvent.isComposing) return
                      event.preventDefault()
                      apply()
                    }}
                  />
                )}
                <TimeOptionList
                  value={minute}
                  ariaLabel={`${ariaLabel} 시각`}
                  options={timeOptions}
                  preserveSelectedTimeOption={preserveSelectedTimeOption}
                  className="h-40 max-h-none flex-auto tabular-nums max-[359px]:h-24"
                  onChange={(time) => {
                    if (draft.date) apply(time)
                    else setDraft({ ...draft, time })
                  }}
                />
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 border-t p-2">
              <span id={errorId} role="status" className={cn("mr-auto text-xs", invalidTime ? "text-destructive" : "text-muted-foreground")}>
                {invalidTime ? "00:00~23:59 사이로 입력하세요." : !draft.date ? "날짜를 선택하세요." : unavailableTime ? "목록에서 가능한 시각을 선택하세요." : !minute ? "시각을 입력하세요." : label}
              </span>
              <Button type="button" size="form" variant="outline" onClick={cancel}>취소</Button>
              <Button type="button" size="form" aria-label={`${ariaLabel} 적용`} disabled={!canApply} onClick={() => apply()}>적용</Button>
            </div>
          </PopoverContent>
        </Popover>
        {hasDraft ? (
          <Button type="button" variant="ghost" size="icon" disabled={disabled} aria-label={clearAriaLabel}
            className="size-[var(--touch-target-height)] sm:size-[var(--control-height)]" onClick={handleClear}>
            <X aria-hidden="true" />
          </Button>
        ) : null}
      </div>
      {!open && partial && <span id={errorId} role="status" className="text-xs text-destructive">날짜와 시각을 모두 입력하세요.</span>}
    </div>
  )
}
