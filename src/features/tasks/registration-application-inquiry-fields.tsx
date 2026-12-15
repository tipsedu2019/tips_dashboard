import { useState } from "react"

import { Button } from "@/components/ui/button"
import { DateTimePickerControl } from "@/components/ui/date-time-picker"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"

import { getRegistrationGradeOptions } from "./registration-workflow"
import { RegistrationSelect } from "./registration-select"

export type RegistrationInquiryFieldValues = {
  studentName: string
  schoolGrade: string
  schoolName: string
  parentPhone: string
  studentPhone: string
  inquiryAt: string
  requestNote: string
}

export type RegistrationInquiryFieldName = keyof RegistrationInquiryFieldValues

const INQUIRY_TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/
const SEOUL_INQUIRY_DATETIME_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
})

export function toRegistrationInquiryDateTimeLocal(value: string | null | undefined) {
  const raw = String(value || "").trim()
  if (INQUIRY_TIME.test(raw)) return raw
  // Only an explicit offset denotes an instant. In particular, parsing a bare
  // date as UTC midnight would manufacture a 09:00 inquiry in Seoul.
  const match = raw.match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2})(?::[0-5]\d(?:\.\d+)?)?(Z|[+-]\d{2}(?::?\d{2})?)?)?$/i)
  if (!match) return ""
  const [, day, time, offset] = match
  if (day.startsWith("0000-") || (time && !INQUIRY_TIME.test(time))) return ""
  const calendarDay = new Date(`${day}T00:00:00Z`)
  if (Number.isNaN(calendarDay.getTime()) || calendarDay.toISOString().slice(0, 10) !== day) return ""
  if (!time) return day
  if (!offset) return `${day}T${time}`
  const zone = offset.length === 3 ? `${offset}:00` : offset
  const date = new Date(`${day}T${time}${zone}`)
  if (Number.isNaN(date.getTime())) return ""
  const parts = SEOUL_INQUIRY_DATETIME_FORMATTER.formatToParts(date)
  const part = (type: Intl.DateTimeFormatPartTypes) => (
    parts.find((item) => item.type === type)?.value || ""
  )
  return `${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}`
}

export type RegistrationInquiryCommonFieldsProps = {
  values: RegistrationInquiryFieldValues
  disabled?: boolean
  disabledFields?: Partial<Record<RegistrationInquiryFieldName, boolean>>
  onChange: (field: RegistrationInquiryFieldName, value: string) => void
}

export function RegistrationInquiryCommonFields({
  values,
  disabled = false,
  disabledFields = {},
  onChange,
}: RegistrationInquiryCommonFieldsProps) {
  const gradeOptions = getRegistrationGradeOptions()
  const currentGradeIsLegacy = Boolean(values.schoolGrade && !gradeOptions.includes(values.schoolGrade))

  return (
    <div className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-3">
      <Label className="grid min-w-0 gap-1.5" data-registration-focus="studentName">
        <span className="text-xs font-medium text-muted-foreground">학생명</span>
        <Input
          data-common-field="student-name"
          value={values.studentName}
          disabled={disabled || disabledFields.studentName}
          onChange={(event) => onChange("studentName", event.target.value)}
        />
      </Label>

      <Label className="grid min-w-0 gap-1.5" data-registration-focus="schoolGrade">
        <span className="text-xs font-medium text-muted-foreground">학년</span>
        <RegistrationSelect
          data-common-field="school-grade"
          value={values.schoolGrade}
          placeholder="미정"
          options={[
            { value: "", label: "미정" },
            ...(currentGradeIsLegacy
              ? [{ value: values.schoolGrade, label: `${values.schoolGrade} · 기존 입력` }]
              : []),
            ...gradeOptions.map((grade) => ({ value: grade, label: grade })),
          ]}
          disabled={disabled || disabledFields.schoolGrade}
          onValueChange={(value) => onChange("schoolGrade", value)}
        />
      </Label>

      <Label className="grid min-w-0 gap-1.5">
        <span className="text-xs font-medium text-muted-foreground">학교</span>
        <Input
          data-common-field="school-name"
          value={values.schoolName}
          disabled={disabled || disabledFields.schoolName}
          onChange={(event) => onChange("schoolName", event.target.value)}
        />
      </Label>

      <Label className="grid min-w-0 gap-1.5" data-registration-focus="parentPhone">
        <span className="text-xs font-medium text-muted-foreground">학부모 전화</span>
        <Input
          data-common-field="parent-phone"
          inputMode="tel"
          value={values.parentPhone}
          disabled={disabled || disabledFields.parentPhone}
          onChange={(event) => onChange("parentPhone", event.target.value)}
        />
      </Label>

      <Label className="grid min-w-0 gap-1.5">
        <span className="text-xs font-medium text-muted-foreground">학생 전화</span>
        <Input
          data-common-field="student-phone"
          inputMode="tel"
          value={values.studentPhone}
          disabled={disabled || disabledFields.studentPhone}
          onChange={(event) => onChange("studentPhone", event.target.value)}
        />
      </Label>

      <div className="grid min-w-0 gap-1.5" role="group" aria-label="문의일시" data-common-field="inquiry-at">
        <span className="text-xs font-medium text-muted-foreground">문의일시</span>
        <RegistrationInquiryDateTimePicker
          value={values.inquiryAt}
          disabled={disabled || disabledFields.inquiryAt}
          onChange={(value) => onChange("inquiryAt", value)}
        />
      </div>

      <Label className="grid min-w-0 gap-1.5 sm:col-span-2 lg:col-span-3 xl:col-span-3">
        <span className="text-xs font-medium text-muted-foreground">요청 사항</span>
        <Textarea
          value={values.requestNote}
          rows={3}
          className="min-h-[4.5rem]"
          disabled={disabled || disabledFields.requestNote}
          onChange={(event) => onChange("requestNote", event.target.value)}
        />
      </Label>
    </div>
  )
}

function InquiryMinuteInput({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  // Dismissing the popover discards only the unapplied time.
  const [draft, setDraft] = useState(value)
  const valid = INQUIRY_TIME.test(draft)
  return (
    <div className="flex items-center gap-2 border-t p-2">
      <Input
        type="time"
        step={60}
        aria-label="문의일시 시각 직접 입력"
        className="min-w-0 flex-1 tabular-nums dark:[color-scheme:dark]"
        value={draft}
        onChange={(event) => setDraft(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return
          event.preventDefault()
          if (valid) onChange(draft)
        }}
      />
      <Button type="button" variant="outline" aria-label="문의일시 시각 적용" disabled={!valid} onClick={() => onChange(draft)}>
        적용
      </Button>
    </div>
  )
}

export function RegistrationInquiryDateTimePicker({ value, disabled, onChange }: {
  value?: string
  disabled?: boolean
  onChange: (value: string) => void
}) {
  return (
    <DateTimePickerControl
      openAtSelectedDate
      minuteInput={InquiryMinuteInput}
      allowPartialValue
      dateAriaLabel="문의일시 날짜"
      timeAriaLabel="문의일시 시각"
      clearAriaLabel="문의일시 지우기"
      disablePortal
      value={toRegistrationInquiryDateTimeLocal(value)}
      disabled={disabled}
      onChange={onChange}
    />
  )
}
