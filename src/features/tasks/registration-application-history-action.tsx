"use client"

import { useEffect, useRef, useState } from "react"
import { Clock3 } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"

import {
  RegistrationHistoryTimeline,
  type RegistrationHistoryTimelineProps,
} from "./registration-history-timeline"

type HistoryProps = RegistrationHistoryTimelineProps & {
  viewerId?: string | null
  loadHistory?: typeof import("./registration-track-service").loadRegistrationCaseHistory
}

function DeferredHistory({ detail, profiles, viewerId, loadHistory }: HistoryProps) {
  const [attempt, setAttempt] = useState(0)
  const [response, setResponse] = useState<{
    detail: HistoryProps["detail"]
    viewerId: string
    attempt: number
    events: HistoryProps["detail"]["events"] | null
  } | null>(null)
  const container = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!loadHistory || !viewerId) return
    const controller = new AbortController()
    const { signal } = controller
    void loadHistory({ taskId: detail.task.id, viewerId, signal }).then((events) => {
      if (!signal.aborted) setResponse({ detail, viewerId, attempt, events })
    }, () => {
      if (!signal.aborted) setResponse({ detail, viewerId, attempt, events: null })
    })
    return () => controller.abort()
  }, [attempt, detail, loadHistory, viewerId])

  const events = response?.detail === detail && response.viewerId === viewerId && response.attempt === attempt
    ? response.events
    : undefined
  return (
    <div ref={container} tabIndex={-1} className="outline-none">
      {!loadHistory || !viewerId ? (
        <p role="alert" className="p-4 text-sm text-destructive">자동 이력을 확인할 권한이 없습니다.</p>
      ) : events === undefined ? (
        <p role="status" className="p-4 text-sm text-muted-foreground">자동 이력을 불러오는 중입니다.</p>
      ) : events === null ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 p-4 text-sm">
          <span className="text-destructive">자동 이력을 불러오지 못했습니다.</span>
          <Button type="button" variant="outline" size="form" aria-label="자동 이력 다시 불러오기" onClick={() => {
            container.current?.focus({ preventScroll: true })
            setAttempt((value) => value + 1)
          }}>
            다시 불러오기
          </Button>
        </div>
      ) : (
        <RegistrationHistoryTimeline detail={{ ...detail, events }} profiles={profiles} embedded />
      )}
    </div>
  )
}

export function RegistrationApplicationHistoryAction({
  detail,
  profiles,
  viewerId,
  loadHistory,
}: HistoryProps) {
  const [open, setOpen] = useState(false)
  const historyTriggerRef = useRef<HTMLButtonElement>(null)
  const restoreHistoryTriggerFocusRef = useRef(false)

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button ref={historyTriggerRef} type="button" variant="ghost" size="icon" aria-label="자동 이력 보기">
          <Clock3 aria-hidden="true" className="size-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="max-h-[calc(100dvh-6rem)] w-[min(32rem,calc(100vw-2rem))] overflow-y-auto overscroll-contain p-0"
        onEscapeKeyDown={() => {
          restoreHistoryTriggerFocusRef.current = true
        }}
        onInteractOutside={() => {
          restoreHistoryTriggerFocusRef.current = false
        }}
        onCloseAutoFocus={(event) => {
          if (!restoreHistoryTriggerFocusRef.current) return
          restoreHistoryTriggerFocusRef.current = false
          event.preventDefault()
          historyTriggerRef.current?.focus({ preventScroll: true })
        }}
      >
        {detail.historyDeferred ? (
          open ? <DeferredHistory detail={detail} profiles={profiles} viewerId={viewerId} loadHistory={loadHistory} /> : null
        ) : (
          <RegistrationHistoryTimeline detail={detail} profiles={profiles} embedded />
        )}
      </PopoverContent>
    </Popover>
  )
}
