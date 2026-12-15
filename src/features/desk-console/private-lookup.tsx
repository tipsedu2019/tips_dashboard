"use client"

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { DATA_TABLE_LAYOUT_CLASS_NAME, DataTableToolbar } from "@/components/data-table/data-table-surface"
import { supabase } from "@/lib/supabase"
import { requestPrivateDeskLookup, type LookupOutcome } from "./private-lookup-contract.mjs"

export function PrivateDeskLookup() {
  const form = useRef<HTMLFormElement>(null)
  const active = useRef<AbortController | null>(null)
  const [interactive, setInteractive] = useState(false)
  const [pending, setPending] = useState(false)
  const [result, setResult] = useState<LookupOutcome | null>(null)

  const clearLookup = useCallback(() => {
    active.current?.abort()
    active.current = null
    setResult(null)
    setPending(false)
  }, [])

  useEffect(() => {
    setInteractive(true)
    const forget = () => {
      clearLookup()
      form.current?.reset()
    }
    const onVisibility = () => { if (document.hidden) forget() }
    document.addEventListener("visibilitychange", onVisibility)
    const onPageShow = (event: PageTransitionEvent) => { if (event.persisted) forget() }
    window.addEventListener("pagehide", forget)
    window.addEventListener("pageshow", onPageShow)
    const state = supabase?.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT" || event === "SIGNED_IN" || event === "USER_UPDATED") forget()
    })
    return () => {
      active.current?.abort()
      active.current = null
      document.removeEventListener("visibilitychange", onVisibility)
      window.removeEventListener("pagehide", forget)
      window.removeEventListener("pageshow", onPageShow)
      state?.data.subscription.unsubscribe()
    }
  }, [clearLookup])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!interactive || active.current) return
    const values = new FormData(event.currentTarget)
    const text = (key: string) => String(values.get(key) ?? "")
    const query = { name: text("name"), school: text("school"), grade: text("grade") }
    const current = new AbortController()
    active.current = current
    setPending(true)
    setResult(null)
    try {
      const auth = await supabase?.auth.getSession()
      const staffToken = auth?.data.session?.access_token ?? ""
      const response = await requestPrivateDeskLookup(
        fetch, staffToken, query, AbortSignal.any([current.signal, AbortSignal.timeout(10_000)])
      )
      if (active.current === current) setResult(response)
    } catch {
      if (active.current === current) setResult({ outcome: "unavailable" })
    } finally {
      if (active.current === current) {
        active.current = null
        setPending(false)
      }
    }
  }

  const message = pending ? "확인 중…" : result?.outcome === "confirm" ? "확정할 수 없어요. 학교를 확인하고 다시 조회해 주세요."
    : result?.outcome === "invalid" ? "이름과 학교·학년 입력을 확인해 주세요."
    : result?.outcome === "denied" ? "조회할 수 없어요. 별도로 승인된 직원 세션이 필요해요."
    : result?.outcome === "unavailable" ? "조회 결과를 확인할 수 없어요. 잠시 후 다시 조회해 주세요." : ""

  return (
    <section aria-labelledby="desk-private-title" className="mx-auto w-full max-w-4xl space-y-4 px-4 py-6 md:px-6">
      <header className="space-y-1">
        <h1 id="desk-private-title" className="text-xl font-semibold">학생 수업·강의실 확인</h1>
        <p className="text-sm text-muted-foreground">승인된 직원용 화면이에요. 데스크 태블릿에서는 개인 결과를 열 수 없어요.</p>
      </header>
      <div className={DATA_TABLE_LAYOUT_CLASS_NAME} aria-busy={pending}>
        <DataTableToolbar>
          <form ref={form} method="post" onInput={clearLookup} onSubmit={event => void submit(event)} autoComplete="off"
            className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.55fr)_auto]">
            <label className="min-w-0 space-y-1"><span className="block text-sm font-medium">학생 이름</span>
              <Input className="min-h-12" name="name" disabled={!interactive} required minLength={2} maxLength={80} />
            </label>
            <label className="min-w-0 space-y-1"><span className="block text-sm font-medium">학교</span>
              <Input className="min-h-12" name="school" disabled={!interactive} maxLength={120} />
            </label>
            <label className="min-w-0 space-y-1"><span className="block text-sm font-medium">학년</span>
              <Input className="min-h-12" name="grade" disabled={!interactive} maxLength={16} />
            </label>
            <Button type="submit" size="form" className="min-h-12 min-w-12" disabled={!interactive || pending}>수업 확인</Button>
          </form>
        </DataTableToolbar>
        {/* Keep the live region mounted and omit student details from announcements. */}
        <p role="status" className={message ? "px-4 py-3 text-sm text-muted-foreground" : "sr-only"}>
          {message || (result?.outcome === "matched" ? "조회 결과를 표시했어요." : "")}
        </p>
        {result?.outcome === "matched" && <div className="space-y-3 px-4 py-3 [overflow-wrap:anywhere]">
          <h2 tabIndex={-1} className="font-medium">{result.student.name} {[result.student.school, result.student.grade].filter(Boolean).join(" · ")}</h2>
          {result.student.gradeMismatch && <p className="text-sm text-muted-foreground">입력한 학년과 기록의 학년이 달라요.</p>}
          <ul className="divide-y border-t">
            {result.classes.map((lesson, index) => <li key={index} className="space-y-1 py-2">
              <p className="font-medium">{lesson.className}</p>
              <p className="text-sm text-muted-foreground tabular-nums">
                {lesson.status === "cancelled" ? [lesson.date, "휴강"].filter(Boolean).join(" · ")
                  : lesson.status === "check" ? "강의실·시간 확인 필요"
                  : [lesson.date, lesson.startTime, lesson.site, lesson.room, lesson.status === "makeup" ? "보강" : null].filter(Boolean).join(" · ")}
              </p>
            </li>)}
          </ul>
        </div>}
      </div>
    </section>
  )
}
