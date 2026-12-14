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

  return (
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
            onFocus={(event) => {
              const tab = event.currentTarget
              const strip = tab.closest<HTMLElement>("[data-registration-subject-toolbar]")
              if (!strip) return
              const viewport = strip.getBoundingClientRect()
              const target = tab.getBoundingClientRect()
              if (target.left < viewport.left) strip.scrollLeft += target.left - viewport.left
              else if (target.right > viewport.right) strip.scrollLeft += target.right - viewport.right
            }}
            onKeyDown={(event) => handleSubjectTabKeyDown(event, track.id)}
            onClick={() => onValueChange(track.id)}
          >
            <span className="text-sm font-semibold">{track.subject}</span>
            <span className={`hidden sm:inline max-w-36 truncate text-xs ${selected ? "font-medium text-primary" : "font-normal text-muted-foreground"}`}>
              {track.statusLabel}
            </span>
          </Button>
        )
      })}
    </div>
  )
}
