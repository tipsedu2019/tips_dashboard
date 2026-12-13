"use client"

import { useId, useRef } from "react"
import { Button } from "@/components/ui/button"

export type RegistrationRequiredField = { label: string; ready: boolean; selector: string }

export function RegistrationRequiredGuide({ fields, panelId }: {
  fields: readonly RegistrationRequiredField[]
  panelId?: string
}) {
  const id = useId()
  const root = useRef<HTMLDivElement>(null)
  const missing = fields.filter((field) => !field.ready)
  if (!missing.length) return null
  function focusField(selector: string) {
    const panel = root.current?.closest(panelId ? `#${panelId}` : "section")
    const input = Array.from(panel?.querySelectorAll<HTMLElement>(selector) || [])
      .find((candidate) => !candidate.matches(":disabled") && !candidate.closest("[hidden]"))
    input?.focus({ preventScroll: true })
    input?.scrollIntoView({ block: "center" })
  }
  return (
    <div ref={root} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground" role="group" aria-labelledby={id}>
      <span id={id}>필수 입력</span>
      {missing.map(({ label, selector }) => (
        <Button
          variant="link"
          size="form"
          key={label}
          type="button"
          className="px-1.5 text-xs underline"
          onClick={() => focusField(selector)}
        >{label}</Button>
      ))}
    </div>
  )
}
