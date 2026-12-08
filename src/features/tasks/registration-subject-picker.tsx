import type { ReactNode } from "react"
import { Check } from "lucide-react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"

import type { RegistrationSubject } from "./registration-track-service"

export type RegistrationSubjectPickerProps = {
  value: readonly RegistrationSubject[]
  options: readonly RegistrationSubject[]
  grade: string
  disabledReasonBySubject?: Partial<Record<RegistrationSubject, string>>
  disabled?: boolean
  disabledSubjects?: ReadonlySet<RegistrationSubject>
  onToggle: (subject: RegistrationSubject, selected: boolean) => void
  action?: ReactNode
}

export function RegistrationSubjectPicker(props: RegistrationSubjectPickerProps) {
  return (
    <section className="grid gap-2" aria-label="과목" data-registration-focus="subject">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-medium text-muted-foreground">과목</h3>
        {props.action}
      </div>
      <div className="grid grid-cols-3 gap-2">
        {props.options.map((subject) => {
          const selected = props.value.includes(subject)
          const locked = Boolean(props.disabledSubjects?.has(subject))
          const disabledReason = props.disabledReasonBySubject?.[subject] || ""
          return (
            <Button
              key={subject}
              type="button"
              variant={selected && locked ? "secondary" : selected ? "default" : "outline"}
              className={cn(
                "h-9 font-medium",
                selected && !locked && "border border-primary/40 bg-primary/10 text-primary shadow-none hover:bg-primary/15 dark:border-primary/50 dark:bg-primary/15 dark:text-primary",
                !selected && "border-border/80 bg-background text-muted-foreground hover:bg-muted/50 hover:text-foreground",
              )}
              aria-pressed={selected}
              aria-label={`${subject} 문의 과목 ${selected ? "선택됨" : "선택 안 됨"}`}
              disabled={props.disabled || locked || Boolean(disabledReason)}
              title={disabledReason || undefined}
              data-registration-grade={props.grade}
              onClick={() => props.onToggle(subject, !selected)}
            >
              {selected ? <Check aria-hidden="true" className="size-3.5" /> : null}
              {subject}
            </Button>
          )
        })}
      </div>
      {[...new Set(props.options.map((subject) => props.disabledReasonBySubject?.[subject]).filter(Boolean))].map((reason) => (
        <p key={reason} className="text-xs text-muted-foreground" data-registration-subject-reason>{reason}</p>
      ))}
    </section>
  )
}
