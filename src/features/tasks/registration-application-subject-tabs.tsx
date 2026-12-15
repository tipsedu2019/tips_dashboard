"use client"

import type { KeyboardEvent } from "react"

import { Button } from "@/components/ui/button"
import type { RegistrationWorkflowViewKey } from "./registration-workflow-status.js"

type RegistrationApplicationSubjectTabTrack = {
  id: string
  subject: string
  statusLabel: string
  viewKey: RegistrationWorkflowViewKey
}

function revealSubjectTab(tab: HTMLButtonElement) {
  const strip = tab.closest<HTMLElement>("[data-registration-subject-toolbar]")
  if (!strip) return
  const viewport = strip.getBoundingClientRect()
  const target = tab.getBoundingClientRect()
  if (target.left < viewport.left) strip.scrollLeft += target.left - viewport.left
  else if (target.right > viewport.right) strip.scrollLeft += target.right - viewport.right
}

// The selected subject now carries the only visible mobile status. Keep it
// in view on direct open, subject change and resize without moving focus.
function observeSelectedSubject(tab: HTMLButtonElement | null) {
  const strip = tab?.closest<HTMLElement>("[data-registration-subject-toolbar]")
  if (!tab || !strip) return
  revealSubjectTab(tab)
  if (typeof ResizeObserver === "undefined") return
  const observer = new ResizeObserver(() => revealSubjectTab(tab))
  observer.observe(strip)
  observer.observe(tab)
  return () => observer.disconnect()
}

export function RegistrationApplicationSubjectTabs({
  tracks,
  value,
  panelIdsByTrackId,
  onValueChange,
}: {
  tracks: readonly RegistrationApplicationSubjectTabTrack[]
  value: string | null
  panelIdsByTrackId: Readonly<Record<string, readonly string[]>>
  onValueChange: (trackId: string) => void
}) {
  function handleSubjectTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, trackId: string) {
    const currentIndex = tracks.findIndex((track) => track.id === trackId)
    if (currentIndex < 0) return

    let nextIndex = currentIndex
    if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % tracks.length
    else if (event.key === "ArrowLeft") nextIndex = (currentIndex - 1 + tracks.length) % tracks.length
    else if (event.key === "Home") nextIndex = 0
    else if (event.key === "End") nextIndex = tracks.length - 1
    else return

    event.preventDefault()
    const nextTrackId = tracks[nextIndex]?.id
    if (!nextTrackId) return
    onValueChange(nextTrackId)
    document.getElementById(`registration-subject-tab-${nextTrackId}`)?.focus()
  }

  const selectedTrack = tracks.find((track) => track.id === value)
  const tabList = (
    <div
      role="tablist"
      aria-label="과목별 등록 진행"
      className="inline-flex shrink-0 flex-nowrap items-center gap-1 rounded-lg border border-border/75 bg-muted/55 p-1"
    >
      {tracks.map((track) => {
        const selected = track.id === value
        return (
          <Button
            key={track.id}
            ref={selected ? observeSelectedSubject : undefined}
            id={`registration-subject-tab-${track.id}`}
            type="button"
            role="tab"
            variant="ghost"
            aria-label={`${track.subject} ${track.statusLabel}`}
            aria-selected={selected}
            aria-controls={panelIdsByTrackId[track.id]?.join(" ")}
            data-registration-view-key={track.viewKey}
            tabIndex={selected ? 0 : -1}
            className={`h-auto min-h-[var(--touch-target-height)] shrink-0 justify-center gap-1.5 rounded-md border px-3 py-1.5 shadow-none transition-colors sm:min-h-[30px] sm:min-w-fit sm:flex-none sm:justify-start ${selected
              ? "border-primary/35 bg-background text-foreground shadow-2xs hover:bg-background"
              : "border-transparent text-muted-foreground hover:bg-background/60 hover:text-foreground"
            }`}
            onFocus={(event) => revealSubjectTab(event.currentTarget)}
            onKeyDown={(event) => handleSubjectTabKeyDown(event, track.id)}
            onClick={() => onValueChange(track.id)}
          >
            <span className="text-sm font-semibold">{track.subject}</span>
            {selected ? (
              <span data-registration-workflow-status="" className="whitespace-nowrap text-xs font-medium text-primary">{track.statusLabel}</span>
            ) : (
              <span className="hidden whitespace-nowrap text-xs text-muted-foreground sm:inline">{track.statusLabel}</span>
            )}
          </Button>
        )
      })}
    </div>
  )

  return (
    <>
      {tabList}
      <span role="status" aria-live="polite" aria-atomic="true" className="sr-only">{selectedTrack?.statusLabel}</span>
    </>
  )
}
