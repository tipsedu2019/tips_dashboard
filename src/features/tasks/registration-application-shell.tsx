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
  inlineSection?: RegistrationApplicationUiSectionKey
  studentName: string
  closeAction: ReactNode
  historyAction?: ReactNode
  subjectNavigation?: ReactNode
  progress?: ReactNode
  progressLabels?: Partial<Record<RegistrationApplicationUiSectionKey, string>>
  sectionStates: Record<
    RegistrationApplicationSectionKey,
    RegistrationApplicationSectionState
  >
  sectionActions?: Partial<Record<RegistrationApplicationUiSectionKey, ReactNode>>
  sectionNotices?: Partial<Record<RegistrationApplicationSectionKey | RegistrationApplicationUiSectionKey, ReactNode>>
  inquiry: ReactNode
  levelTest?: ReactNode
  consultation?: ReactNode
  waiting?: ReactNode
  observation?: ReactNode
  registration?: ReactNode
  waitingState?: RegistrationApplicationSectionState
  registrationState?: RegistrationApplicationSectionState
  admission?: ReactNode
}

const SECTION_CONTENT_KEY = {
  inquiry: "inquiry",
  level_test: "levelTest",
  consultation: "consultation",
  waiting: "waiting",
  observation: "observation",
  registration: "registration",
  admission: "admission",
} as const

const SECTION_ORDER = [
  "inquiry", "levelTest", "consultation", "observation", "waiting", "registration", "admission",
] as const
const APPLICATION_UI_SECTION_ORDER = SECTION_ORDER.map((section) => (
  section === "levelTest" ? "level_test" : section
)) as readonly (keyof typeof SECTION_CONTENT_KEY)[]
const CREATE_UI_SECTION_ORDER = ["inquiry"] as const
export type RegistrationApplicationUiSectionKey = typeof APPLICATION_UI_SECTION_ORDER[number]

const SECTION_TITLES = Object.fromEntries(getRegistrationApplicationProgress("inquiry").map(({ key, label }) => [key, label]))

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
    section: section === "waiting" || section === "registration" ? "placement" : section,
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
      className="scroll-mt-[var(--registration-section-scroll-margin,13rem)] py-2.5 lg:grid lg:grid-cols-[7rem_minmax(0,1fr)] lg:gap-5 lg:py-3"
    >
      <header className="mb-2 lg:mb-0 lg:pt-3.5">
        <h3
          data-registration-section-heading
          tabIndex={-1}
          className={`inline-flex items-center rounded-sm text-xs font-semibold tracking-tight outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 ${
            contentDisabled ? "text-muted-foreground/75" : state.current ? "text-primary" : "text-muted-foreground"
          }`}
        >
          {title}
        </h3>
      </header>
      <div
        className={`grid min-w-0 gap-3.5 rounded-[var(--radius-surface)] border p-4 transition-colors sm:p-5 ${
          contentDisabled
            ? "border-border/60 bg-muted/20 opacity-70"
            : state.current
              ? "border-primary/35 bg-primary/5"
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
  const inlineSection = props.inlineSection
  useEffect(() => {
    if (!inlineSection || !shellRef.current) return
    const frame = window.requestAnimationFrame(() => {
      const shell = shellRef.current
      const heading = shell?.querySelector<HTMLElement>(`[data-registration-application-section="${inlineSection}"] [data-registration-section-heading]`)
      const active = document.activeElement
      if (active !== document.body && !active?.matches('[aria-controls^="registration-inline-"]')) return
      heading?.focus()
    })
    return () => window.cancelAnimationFrame(frame)
  }, [inlineSection, shellRef])
  useEffect(() => {
    const header = headerRef.current
    const shell = shellRef.current
    if (!header || !shell || inlineSection) return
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
  }, [inlineSection, shellRef])
  const sections = props.mode === "create"
    ? CREATE_UI_SECTION_ORDER
    : APPLICATION_UI_SECTION_ORDER.filter((section) => section !== "observation" || props.observation !== undefined)

  const shownSections = inlineSection && sections.some((section) => section === inlineSection)
    ? [inlineSection, ...sections.filter((section) => section !== inlineSection)] : sections

  return (
    <div ref={shellRef} data-registration-application-mode={props.mode} data-registration-inline-stage={inlineSection} className="group/registration-shell min-w-0 [&_select:disabled]:border-muted-foreground/20 [&_select:disabled]:bg-muted [&_select:disabled]:text-muted-foreground [&_select:disabled]:opacity-100">
      <header ref={headerRef} className={inlineSection
        ? "border-b border-border/80 pb-3"
        : "sticky -top-6 z-20 group-data-[registration-compact-viewport=true]/registration-shell:static -mx-6 -mt-6 border-b border-border/80 bg-background/95 backdrop-blur-sm dark:bg-card/95 px-6 pb-3 pt-4"}>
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
        {shownSections.map((section) => {
          const contentKey = SECTION_CONTENT_KEY[section]
          const sectionState = section === "waiting"
            ? props.waitingState || props.sectionStates.placement
            : section === "registration"
              ? props.registrationState || props.sectionStates.placement
              : props.sectionStates[section]
          return (
            <RegistrationApplicationSection
              key={section}
              mode={props.mode}
              section={section}
              title={props.progressLabels?.[section] || SECTION_TITLES[section]}
              state={sectionState}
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
