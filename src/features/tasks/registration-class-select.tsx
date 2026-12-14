"use client"

import { useState } from "react"
import { Label } from "@/components/ui/label"
import { RegistrationSelect } from "./registration-select"
import { registrationClassGradeOptions, registrationClassOptions, registrationClassStatusLabel, UNASSIGNED_CLASS_GRADE, type RegistrationClassChoice } from "./registration-class-options"

function CourseLabel({ item, selected = false }: { item: RegistrationClassChoice; selected?: boolean }) {
  const status = registrationClassStatusLabel(item.status)
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className={selected ? "truncate" : "min-w-0 whitespace-normal break-words"}>{item.label}</span>
      <span data-course-opening-status={status} className={`shrink-0 rounded-full px-1.5 py-0.5 text-xs font-medium ${
        status === "개강" ? "bg-accent text-accent-foreground"
          : status === "개강 준비" ? "bg-amber-100 text-amber-900 dark:bg-amber-950/65 dark:text-amber-200"
          : "bg-muted text-muted-foreground"
      }`}>{status}</span>
    </span>
  )
}

export function RegistrationClassSelect({ classes, value, onValueChange, label, disabled, invalid, describedBy, required }: {
  classes: readonly RegistrationClassChoice[]
  value: string
  onValueChange: (value: string) => void
  label: string
  disabled?: boolean
  required?: boolean
  invalid?: boolean
  describedBy?: string
}) {
  const [grade, setGrade] = useState("")
  const gradeOptions = registrationClassGradeOptions(classes)
  const activeGrade = gradeOptions.includes(grade) ? grade : ""
  const options = registrationClassOptions(classes, activeGrade)
  const selected = classes.find((item) => item.id === value)
  const selectionOutsideFilter = Boolean(selected && activeGrade && !options.some((item) => item.id === selected.id))
  return (
    <div className="grid min-w-0 gap-1.5" data-registration-course-picker>
      <Label className="grid gap-1.5">
        <span>학년</span>
        <RegistrationSelect
          aria-label={`${label} 학년`}
          className="min-h-11"
          value={activeGrade}
          placeholder="전체 학년"
          options={[{ value: "", label: "전체 학년" }, ...gradeOptions.map((value) => ({ value, label: value === UNASSIGNED_CLASS_GRADE ? "학년 미지정" : value }))]}
          onValueChange={setGrade}
          disabled={disabled}
        />
      </Label>
      <Label className="grid gap-1.5">
        <span>{required ? <span aria-hidden="true" className="text-destructive">*</span> : null}{required ? " " : ""}수업</span>
        <RegistrationSelect
          aria-label={label}
          aria-required={required || undefined}
          className="min-h-11 [&>[data-slot=select-value]]:min-w-0"
          aria-description={selected ? registrationClassStatusLabel(selected.status) : undefined}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          value={value}
          selectedLabel={selected ? <CourseLabel item={selected} selected /> : value ? "수업 정보 확인 필요" : "수업 선택"}
          placeholder="수업 선택"
          options={[{ value: "", label: "수업 선택" }, ...options.map((item) => ({
            value: item.id, textValue: item.label, label: <CourseLabel item={item} />,
          }))]}
          onValueChange={onValueChange}
          disabled={disabled}
        />
      </Label>
      {selectionOutsideFilter ? <p role="status" className="text-xs text-muted-foreground">기존 선택은 유지했어요. 목록만 선택한 학년으로 좁혔어요.</p> : null}
      {options.length === 0 ? <p role="status" className="text-xs text-muted-foreground">선택 가능한 수업이 없어요.</p> : null}
    </div>
  )
}
