"use client"

import { useEffect, useRef } from "react"

import { ArrowRight, Check, Circle, CircleDot, Minus, X } from "lucide-react"

import type {
  RegistrationApplicationProgressState,
  RegistrationApplicationProgressStep,
} from "./registration-application-model"

const PROGRESS_STATE_PRESENTATION = {
  reached: {
    label: "지남",
    Icon: ArrowRight,
    className: "border-transparent bg-muted/55 text-muted-foreground hover:bg-muted",
  },
  current: {
    label: "현재",
    Icon: CircleDot,
    className: "border-primary/45 bg-primary/10 text-primary shadow-2xs",
  },
  upcoming: {
    label: "예정",
    Icon: Circle,
    className: "border-transparent bg-muted/45 text-muted-foreground hover:bg-muted",
  },
  complete: {
    label: "완료",
    Icon: Check,
    className: "border-primary/25 bg-primary/5 text-primary hover:bg-primary/10",
  },
  terminal: {
    label: "종료",
    Icon: X,
    className: "border-destructive/35 bg-destructive/10 text-destructive",
  },
  skipped: {
    label: "건너뜀",
    Icon: Minus,
    className: "border-transparent bg-muted/35 text-muted-foreground",
  },
} as const satisfies Record<
  RegistrationApplicationProgressState,
  { label: string; Icon: typeof Circle; className: string }
>

export function RegistrationApplicationProgressStepper({
  steps,
  enabledKeys,
}: {
  steps: readonly RegistrationApplicationProgressStep[]
  enabledKeys?: readonly RegistrationApplicationProgressStep["key"][]
}) {
  const listRef = useRef<HTMLOListElement>(null)
  const currentKey = steps.find((step) => step.state === "current" || step.state === "terminal")?.key
  useEffect(() => {
    const list = listRef.current
    const current = list?.querySelector<HTMLElement>('[aria-current="step"]')
    if (!list || !current) return
    // Only reveal the current item horizontally; never move the form vertically.
    const listBounds = list.getBoundingClientRect()
    const currentBounds = current.getBoundingClientRect()
    if (currentBounds.left < listBounds.left) list.scrollLeft += currentBounds.left - listBounds.left
    else if (currentBounds.right > listBounds.right) list.scrollLeft += currentBounds.right - listBounds.right
  }, [currentKey])

  function moveToSection(key: RegistrationApplicationProgressStep["key"]) {
    const target = document.getElementById(`registration-application-${key}`)
    if (target instanceof HTMLDetailsElement) target.open = true
    target?.querySelector<HTMLElement>("[data-registration-section-heading]")?.focus({ preventScroll: true })
    target?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" })
  }

  return (
    <ol ref={listRef} aria-label="과목별 등록 진행 상황" className="tips-scroll-strip flex min-w-0 gap-1.5 overflow-x-auto pb-0.5">
      {steps.map((step) => {
        const presentation = PROGRESS_STATE_PRESENTATION[step.state]
        const Icon = presentation.Icon
        const isActive = step.state === "current" || step.state === "terminal"
        const enabled = !enabledKeys || enabledKeys.includes(step.key)

        return (
          <li
            key={step.key}
            data-registration-progress-state={step.state}
            aria-current={isActive ? "step" : undefined}
            className={`min-w-fit shrink-0 rounded-md border ${presentation.className}`}
          >
            <button
              type="button"
              aria-label={enabled ? `${step.label} 섹션으로 이동` : `${step.label}: 저장 후 사용 가능`}
              aria-controls={`registration-application-${step.key}`}
              className="flex min-h-[var(--touch-target-height)] w-full items-center gap-1.5 rounded-md px-2.5 py-2 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-45 sm:min-h-[var(--control-height)]"
              disabled={!enabled}
              onClick={enabled ? () => moveToSection(step.key) : undefined}
            >
              <Icon aria-hidden="true" className="size-4 shrink-0" />
              <span className="block min-w-0 truncate text-sm font-medium">{step.label}</span>
            </button>
          </li>
        )
      })}
    </ol>
  )
}
