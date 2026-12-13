"use client"

import { useEffect, useRef, type ReactNode, type RefObject } from "react"

import {
  getRegistrationApplicationProgress,
  isRegistrationApplicationSectionContentDisabled,
  type RegistrationApplicationSectionKey,
  type RegistrationApplicationSectionState,
} from "./registration-application-model"

export type RegistrationApplicationShellProps = {
  rootRef?: RefObject<HTMLDivElement | null>
  mode: "create" | "detail"
  studentName: string
  closeAction: ReactNode
  historyAction?: ReactNode
  subjectNavigation?: ReactNode
  progress?: ReactNode
  progressLabels?: Partial<Record<RegistrationApplicationUiSectionKey, string>>
  currentStep?: RegistrationApplicationUiSectionKey
  sectionStates: Record<
    RegistrationApplicationSectionKey,
    RegistrationApplicationSectionState
  >
  sectionActions?: Partial<Record<RegistrationApplicationUiSectionKey, ReactNode>>
  sectionNotices?: Partial<Record<RegistrationApplicationSectionKey | RegistrationApplicationUiSectionKey, ReactNode>>
  inquiry: ReactNode
  levelTest?: ReactNode
  levelTestResult?: ReactNode
  consultation?: ReactNode
  consultationResult?: ReactNode
  visitBooking?: ReactNode
  waiting?: ReactNode
  waitingCurrent?: ReactNode
  observation?: ReactNode
  observationResult?: ReactNode
  registration?: ReactNode
  waitingState?: RegistrationApplicationSectionState
  registrationState?: RegistrationApplicationSectionState
  admission?: ReactNode
}

const SECTION_CONTENT_KEY = {
  inquiry: "inquiry",
  level_test: "levelTest",
  level_test_result: "levelTestResult",
  consultation: "consultation",
  consultation_result: "consultationResult",
  visit_booking: "visitBooking",
  waiting: "waiting",
  waiting_current: "waitingCurrent",
  observation: "observation",
  observation_result: "observationResult",
  registration: "registration",
  admission: "admission",
} as const

const APPLICATION_UI_SECTION_ORDER = [
  "inquiry", "level_test", "level_test_result", "consultation", "visit_booking", "consultation_result",
  "waiting", "waiting_current", "observation", "observation_result", "registration", "admission",
] as const
const CREATE_UI_SECTION_ORDER = ["inquiry"] as const
export type RegistrationApplicationUiSectionKey = typeof APPLICATION_UI_SECTION_ORDER[number]

const SECTION_TITLES: Record<RegistrationApplicationUiSectionKey, string> = {
  ...Object.fromEntries(getRegistrationApplicationProgress("inquiry").map(({ key, label }) => [key, label])) as Record<RegistrationApplicationUiSectionKey, string>,
  level_test: "레벨테스트 신청", level_test_result: "레벨테스트 완료",
  visit_booking: "방문상담 예약",
  consultation: "상담 신청", consultation_result: "상담 완료",
  observation: "청강 신청", observation_result: "청강 완료",
  waiting: "개강예정반 대기", waiting_current: "현재수강반 대기",
}

const LEGACY_SECTION = {
  inquiry: "inquiry", level_test: "level_test", level_test_result: "level_test",
  consultation: "consultation", visit_booking: "consultation", consultation_result: "consultation", waiting: "placement", waiting_current: "placement",
  observation: "observation", observation_result: "observation", registration: "placement",
  admission: "admission",
} as const

function RegistrationApplicationSection({
  mode,
  section,
  title,
  state,
  notice,
  actions,
  children,
}: {
  mode: "create" | "detail"
  section: RegistrationApplicationUiSectionKey
  title: string
  state: RegistrationApplicationSectionState
  notice?: ReactNode
  actions?: ReactNode
  children: ReactNode
}) {
  const lockReasonId = `registration-application-${section}-lock-reason`
  const contentDisabled = isRegistrationApplicationSectionContentDisabled({
    mode,
    section: LEGACY_SECTION[section],
    editable: state.editable,
  })
  const stateLabel = contentDisabled
    ? `${title}: ${state.lockReason || "입력 잠김"}`
    : state.current
      ? `${title}: 현재 진행 단계`
      : `${title}: 사용 가능`
  const visibleLockReason = state.lockReason === "현재 진행 단계가 아닙니다"
    ? ""
    : state.lockReason

  return (
    <section
      id={`registration-application-${section}`}
      data-registration-application-section={section}
      data-registration-state={contentDisabled ? "locked" : state.current ? "current" : "ready"}
      aria-label={stateLabel}
      className="scroll-mt-[var(--registration-section-scroll-margin,13rem)] py-2 lg:grid lg:grid-cols-[8.5rem_minmax(0,1fr)] lg:gap-4 lg:py-2.5"
    >
      <header className="mb-2 flex flex-wrap items-start gap-1.5 lg:mb-0 lg:pt-4">
        <h3
          data-registration-section-heading
          tabIndex={-1}
          className={`inline-flex items-center rounded-sm text-sm font-semibold leading-tight tracking-tight outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 ${
            contentDisabled ? "text-muted-foreground" : state.current ? "text-primary" : "text-muted-foreground"
          }`}
        >
          {title}
        </h3>
        {state.current ? <span className="shrink-0 rounded-sm bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">현재</span> : null}
      </header>
      <div
        className={`grid min-w-0 gap-3.5 rounded-[var(--radius-surface)] border p-3.5 transition-colors sm:p-4 ${
          contentDisabled
            ? "border-border/60 bg-muted/20 opacity-70"
            : state.current
              ? "border-primary/45 bg-card ring-1 ring-primary/10"
              : "border-border/75 bg-card/60"
        }`}
      >
        {notice}
        <div
          role="group"
          aria-disabled={contentDisabled}
          aria-describedby={visibleLockReason ? lockReasonId : undefined}
          className="grid gap-3.5"
        >
          {visibleLockReason ? (
            <p id={lockReasonId} className="text-xs text-muted-foreground">{visibleLockReason}</p>
          ) : null}
          <fieldset disabled={contentDisabled} className="m-0 min-w-0 border-0 p-0">
            {children}
          </fieldset>
        </div>
        {actions ? <div className="flex flex-wrap items-start justify-end gap-2 border-t border-border/60 pt-3">{actions}</div> : null}
      </div>
    </section>
  )
}

export function RegistrationApplicationShell(props: RegistrationApplicationShellProps) {
  const defaultShellRef = useRef<HTMLDivElement>(null)
  const shellRef = props.rootRef ?? defaultShellRef
  const headerRef = useRef<HTMLElement>(null)
  useEffect(() => {
    const header = headerRef.current
    const shell = shellRef.current
    if (!header || !shell) return
    const updateMargin = () => {
      // A mobile keyboard can leave less room than the sticky header needs.
      const compactViewport = (window.visualViewport?.height ?? window.innerHeight) < 600
      shell.dataset.registrationCompactViewport = String(compactViewport)
      shell.style.setProperty("--registration-section-scroll-margin", `${compactViewport ? 16 : header.getBoundingClientRect().height + 16}px`)
    }
    updateMargin()
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(updateMargin)
    observer?.observe(header)
    window.visualViewport?.addEventListener("resize", updateMargin)
    window.addEventListener("resize", updateMargin)
    return () => {
      observer?.disconnect()
      window.visualViewport?.removeEventListener("resize", updateMargin)
      window.removeEventListener("resize", updateMargin)
    }
  }, [shellRef])
  const sections = props.mode === "create"
    ? CREATE_UI_SECTION_ORDER
    : APPLICATION_UI_SECTION_ORDER.filter((section) => props[SECTION_CONTENT_KEY[section]] !== undefined)

  return (
    <div ref={shellRef} data-registration-application-mode={props.mode} className="group/registration-shell min-w-0 [&_select:disabled]:border-muted-foreground/20 [&_select:disabled]:bg-muted [&_select:disabled]:text-muted-foreground [&_select:disabled]:opacity-100">
      <header ref={headerRef} className="sticky -top-6 z-20 group-data-[registration-compact-viewport=true]/registration-shell:static -mx-6 -mt-6 border-b border-border/80 bg-background/95 backdrop-blur-sm dark:bg-card/95 px-6 pb-3 pt-4">
        <div className="flex min-w-0 items-center justify-between gap-3">
          <h2 className="min-w-0 break-words text-lg font-semibold tracking-tight [overflow-wrap:anywhere]">{props.studentName}</h2>
          <div className="flex items-center justify-end gap-1.5">
            {props.historyAction}
            {props.closeAction}
          </div>
        </div>
        {props.subjectNavigation ? <div className="mt-2.5">{props.subjectNavigation}</div> : null}
        {props.mode === "detail" && props.progress ? <div className="mt-2.5 border-t border-border/60 pt-2.5">{props.progress}</div> : null}
      </header>

      <div className="pb-4">
        {sections.map((section) => {
          const contentKey = SECTION_CONTENT_KEY[section]
          const sectionState = section === "waiting" || section === "waiting_current"
            ? props.waitingState || props.sectionStates.placement
            : section === "registration"
              ? props.registrationState || props.sectionStates.placement
              : props.sectionStates[LEGACY_SECTION[section]]
          return (
            <RegistrationApplicationSection
              key={section}
              mode={props.mode}
              section={section}
              title={props.progressLabels?.[section] || SECTION_TITLES[section]}
              state={props.progressLabels ? { ...sectionState, current: props.currentStep === section } : sectionState}
              actions={props.sectionActions?.[section]}
              notice={props.sectionNotices?.[section]}
            >
              {props[contentKey]}
            </RegistrationApplicationSection>
          )
        })}
      </div>
    </div>
  )
}
