import { toSeoulDateTimeDraft } from "@/lib/seoul-datetime-input"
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

export const toRegistrationInquiryDateTimeLocal = toSeoulDateTimeDraft

export type RegistrationInquiryCommonFieldsProps = {
  values: RegistrationInquiryFieldValues
  disabled?: boolean
  onPartialChange?: (partial: boolean) => void
  disabledFields?: Partial<Record<RegistrationInquiryFieldName, boolean>>
  onChange: (field: RegistrationInquiryFieldName, value: string) => void
}

export function RegistrationInquiryCommonFields({
  values,
  disabled = false,
  disabledFields = {},
  onPartialChange,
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
          onPartialChange={onPartialChange}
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

export function RegistrationInquiryDateTimePicker({ value, disabled, onChange, onPartialChange }: {
  value?: string
  disabled?: boolean
  onChange: (value: string) => void
  onPartialChange?: (partial: boolean) => void
}) {
  return (
    <DateTimePickerControl
      ariaLabel="문의일시"
      allowPartialValue
      value={toRegistrationInquiryDateTimeLocal(value)}
      disabled={disabled}
      onDraftStateChange={({ isPartial }) => onPartialChange?.(isPartial)}
      onChange={onChange}
    />
  )
}
