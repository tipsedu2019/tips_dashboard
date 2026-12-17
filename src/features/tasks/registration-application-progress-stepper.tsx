"use client"

import { useEffect, useRef } from "react"

import { Check, ChevronRight, Circle, CircleDot, Minus, X } from "lucide-react"

import type {
  RegistrationApplicationProgressState,
} from "./registration-application-model"
import type { RegistrationSaveFlowStep } from "./registration-save-flow"

const PROGRESS_STATE_PRESENTATION = {
  reached: {
    label: "지남",
    Icon: Check,
    iconClassName: "text-primary",
    className: "border-border/75 bg-secondary/65 text-foreground hover:bg-secondary",
  },
  current: {
    label: "현재",
    Icon: CircleDot,
    iconClassName: "text-primary",
    className: "border-primary/50 bg-primary/10 text-primary font-semibold ring-1 ring-primary/20 shadow-2xs",
  },
  upcoming: {
    label: "예정",
    Icon: Circle,
    iconClassName: "text-muted-foreground/60",
    className: "border-transparent bg-transparent text-muted-foreground hover:border-border/70 hover:bg-muted/45 hover:text-foreground",
  },
  complete: {
    label: "완료",
    Icon: Check,
    iconClassName: "text-primary",
    className: "border-primary/35 bg-primary/10 text-primary font-semibold hover:bg-primary/15",
  },
  terminal: {
    label: "종료",
    Icon: X,
    iconClassName: "text-destructive",
    className: "border-destructive/35 bg-destructive/10 text-destructive font-semibold",
  },
  skipped: {
    label: "건너뜀",
    Icon: Minus,
    iconClassName: "text-muted-foreground",
    className: "border-transparent bg-transparent text-muted-foreground hover:bg-muted/35",
  },
} as const satisfies Record<
  RegistrationApplicationProgressState,
  { label: string; Icon: typeof Circle; iconClassName: string; className: string }
>

function revealStep(list: HTMLOListElement, step: Element) {
  // Keep the button clear of the strip's faded edges without moving the form.
  const viewport = list.getBoundingClientRect()
  const target = step.getBoundingClientRect()
  const padding = Number.parseFloat(getComputedStyle(list).scrollPaddingInlineStart) || 0
  const inset = Math.min(padding, Math.max(0, (viewport.width - target.width) / 2))
  if (target.left < viewport.left + inset) list.scrollLeft += target.left - viewport.left - inset
  else if (target.right > viewport.right - inset) list.scrollLeft += target.right - viewport.right + inset
}

export function RegistrationApplicationProgressStepper({
  steps,
  enabledKeys,
  subjectLabel,
}: {
  steps: readonly RegistrationSaveFlowStep[]
  enabledKeys?: readonly RegistrationSaveFlowStep["key"][]
  subjectLabel?: string
}) {
  const listRef = useRef<HTMLOListElement>(null)
  const currentKey = steps.find((step) => step.state === "current" || step.state === "terminal")?.key
  useEffect(() => {
    const list = listRef.current
    if (!list) return
    const revealActiveStep = () => {
      const active = list.querySelector("button:focus") ?? list.querySelector('[aria-current="step"] button')
      if (active) revealStep(list, active)
    }
    revealActiveStep()
    if (typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(revealActiveStep)
    observer.observe(list)
    return () => observer.disconnect()
  }, [currentKey])

  function moveToSection(key: RegistrationSaveFlowStep["key"]) {
    const target = listRef.current?.closest("[data-registration-application-mode]")
      ?.querySelector<HTMLElement>(`#registration-application-${key}`)
    if (target instanceof HTMLDetailsElement) target.open = true
    target?.querySelector<HTMLElement>("[data-registration-section-heading]")?.focus({ preventScroll: true })
    target?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" })
  }

  return (
    <div className="flex min-w-0 items-center gap-2">
      {subjectLabel ? (
        <span className="shrink-0 rounded-md bg-muted/75 px-2 py-1 text-[11px] font-semibold tracking-tight text-muted-foreground">
          {subjectLabel}
        </span>
      ) : null}
      <ol
        ref={listRef}
        aria-label="과목별 등록 진행 상황"
        className="tips-scroll-strip flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto overscroll-x-contain pb-0.5 sm:gap-1"
        onFocus={(event) => revealStep(event.currentTarget, event.target)}
      >
        {steps.map((step, index) => {
          const presentation = PROGRESS_STATE_PRESENTATION[step.state]
          const Icon = presentation.Icon
          const isActive = step.state === "current" || step.state === "terminal"
          const enabled = !enabledKeys || enabledKeys.includes(step.key)

          return (
            <li
              key={step.key}
              data-registration-progress-state={step.state}
              aria-current={isActive ? "step" : undefined}
              className="flex min-w-max shrink-0 items-center gap-0.5 sm:gap-1"
            >
              {index > 0 ? (
                <ChevronRight aria-hidden="true" className="size-3 shrink-0 text-border" />
              ) : null}
              <button
                type="button"
                aria-label={enabled ? `${step.label} 섹션으로 이동` : `${step.label}: 저장 후 사용 가능`}
                aria-controls={enabled ? `registration-application-${step.key}` : undefined}
                className={`flex min-h-[var(--touch-target-height)] items-center gap-1 rounded-md border px-2 py-1 text-left transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-45 sm:min-h-[30px] sm:px-2 [@media(any-pointer:coarse)]:min-h-12 [@media(any-pointer:coarse)]:min-w-12 ${presentation.className}`}
                disabled={!enabled}
                onClick={enabled ? () => moveToSection(step.key) : undefined}
              >
                <Icon aria-hidden="true" className={`size-3.5 shrink-0 ${presentation.iconClassName}`} />
                <span className="block whitespace-nowrap text-xs font-medium">{step.label}</span>
              </button>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
