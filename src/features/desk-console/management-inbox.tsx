"use client"

import { useEffect, useRef, useState, type FormEvent } from "react"
import { Button } from "@/components/ui/button"
import { NativeSelect } from "@/components/ui/native-select"
import { DATA_TABLE_LAYOUT_CLASS_NAME, DataTableToolbar } from "@/components/data-table/data-table-surface"
import { supabase } from "@/lib/supabase"
import { acknowledgeDeskVisit, loadDeskInbox, type DeskInbox, type DeskSite } from "./inbox-contract.mjs"

const purposeLabels = { consultation: "상담", class: "수업", payment: "결제", other: "기타" }
const formatTime = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit",
})

const VISIT_VISIBLE_MS = 15 * 60 * 1000
type TimedInbox = DeskInbox & { startedMono: number; startedWall: number }
type InboxAction = "read" | "ack"

function remainingAtRequest(inbox: TimedInbox, item: DeskInbox["items"][number]) {
  return Date.parse(item.createdAt) + VISIT_VISIBLE_MS - Date.parse(inbox.serverNow)
}

function elapsed(inbox: TimedInbox) {
  // Relative wall time covers sleep on platforms where monotonic time pauses.
  // Its forward jumps only make this short-lived information expire earlier.
  return Math.max(0, performance.now() - inbox.startedMono, Date.now() - inbox.startedWall)
}

function withoutExpired(inbox: TimedInbox, sinceRequest: number): TimedInbox {
  const items = inbox.items.filter(item => remainingAtRequest(inbox, item) > sinceRequest)
  return items.length === inbox.items.length ? inbox : { ...inbox, items }
}

export function ManagementDeskInbox() {
  const [site, setSite] = useState<DeskSite | "">("")
  const [inbox, setInbox] = useState<TimedInbox | null>(null)
  const [busy, setBusy] = useState<InboxAction | null>(null)
  const [message, setMessage] = useState("")
  const generation = useRef(0)
  const inFlight = useRef<{ controller: AbortController; action: InboxAction } | null>(null)
  const reloadButton = useRef<HTMLButtonElement>(null)
  const focusAfterAck = useRef<number | null>(null)
  const expiredFocus = useRef<HTMLElement | null>(null)
  const inboxHeading = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    const invalidate = () => {
      generation.current++
      inFlight.current?.controller.abort()
      inFlight.current = null
    }
    const forget = () => {
      invalidate()
      setInbox(null)
      setMessage("")
      setBusy(null)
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
      invalidate()
      document.removeEventListener("visibilitychange", onVisibility)
      window.removeEventListener("pagehide", forget)
      window.removeEventListener("pageshow", onPageShow)
      state?.data.subscription.unsubscribe()
    }
  }, [])

  // A frame can run before React commits the re-enabled button. Restore only
  // for the same request, after a successful or uncertain acknowledgement.
  useEffect(() => {
    if (busy !== null || focusAfterAck.current === null) return
    if (focusAfterAck.current === generation.current) reloadButton.current?.focus()
    focusAfterAck.current = null
  }, [busy, inbox])

  useEffect(() => {
    const priorFocus = expiredFocus.current
    expiredFocus.current = null
    if (priorFocus && !priorFocus.isConnected && document.activeElement === document.body) {
      if (reloadButton.current && !reloadButton.current.disabled) reloadButton.current.focus()
      else inboxHeading.current?.focus()
    }
    if (!inbox?.items.length) return
    const deadline = Math.min(...inbox.items.map(item => remainingAtRequest(inbox, item)))
    const expire = (sinceRequest: number) => {
      const next = withoutExpired(inbox, sinceRequest)
      if (next === inbox) return
      const active = document.activeElement
      if (active instanceof HTMLElement && inbox.items.some(item =>
        item.id === active.dataset.deskReceipt && remainingAtRequest(inbox, item) <= sinceRequest)) expiredFocus.current = active
      setInbox(current => current === inbox ? next : current)
    }
    const onFocus = () => expire(elapsed(inbox))
    const timer = window.setTimeout(() => expire(Math.max(elapsed(inbox), deadline)), Math.max(0, deadline - elapsed(inbox)))
    window.addEventListener("focus", onFocus)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener("focus", onFocus)
    }
  }, [inbox])

  async function request(event?: FormEvent<HTMLFormElement>, receipt?: string) {
    event?.preventDefault()
    if (inFlight.current || !site) return
    if (receipt && (!inbox || !withoutExpired(inbox, elapsed(inbox)).items.some(item => item.id === receipt))) return
    const client = supabase
    if (!client) { setMessage("접수함에 연결할 수 없어요."); return }
    const current = ++generation.current
    const controller = new AbortController()
    const action = receipt ? "ack" : "read"
    inFlight.current = { controller, action }
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)])
    setBusy(action)
    setMessage("")
    if (!receipt) setInbox(null)

    try {
      if (receipt) {
        const result = await acknowledgeDeskVisit((name, args) => client.rpc(name, args).abortSignal(signal), site, receipt)
        if (generation.current !== current) return
        if (result.kind !== "acknowledged") {
          setInbox(null)
          setMessage("확인 상태가 불확실해요. 접수함을 다시 열어 상태를 확인해 주세요.")
        } else {
          setInbox(previous => previous && ({ ...previous, items: previous.items.filter(item => item.id !== receipt) }))
          setMessage("방문 요청을 확인했어요.")
        }
      } else {
        const startedMono = performance.now(), startedWall = Date.now()
        const result = await loadDeskInbox((name, args) => client.rpc(name, args).abortSignal(signal), site)
        if (generation.current !== current) return
        if (result.kind === "ready") {
          const timed = { ...result, startedMono, startedWall }
          // The server clock is observed after its query; charge full journey latency.
          setInbox(withoutExpired(timed, elapsed(timed)))
        }
        else setMessage("접수함을 열 수 없어요. 이 지점의 관리팀 계정인지 확인해 주세요.")
      }
    } finally {
      if (generation.current === current) {
        inFlight.current = null
        if (receipt) focusAfterAck.current = current
        setBusy(null)
      }
    }
  }

  return (
    <section aria-labelledby="desk-inbox-title" className="mx-auto w-full max-w-4xl space-y-4 px-4 py-6 md:px-6">
      <header className="space-y-1">
        <h1 ref={inboxHeading} tabIndex={-1} id="desk-inbox-title" className="text-xl font-semibold">데스크 방문 접수</h1>
        <p className="text-sm text-muted-foreground">선택한 지점의 관리팀만 방문 요청을 확인할 수 있어요.</p>
      </header>
      <div className={DATA_TABLE_LAYOUT_CLASS_NAME} aria-busy={busy !== null}>
        <DataTableToolbar>
          <form onSubmit={event => void request(event)} className="flex flex-wrap items-end gap-3">
            <label className="min-w-36 flex-1 space-y-1 sm:flex-none">
              <span className="block text-sm font-medium">지점</span>
              <NativeSelect className="min-h-12" value={site} required disabled={busy === "ack"} onChange={event => {
                // An acknowledgement may already have committed; keep its site until the result comes back.
                if (inFlight.current?.action === "ack") return
                const newSite = event.currentTarget.value
                generation.current++
                inFlight.current?.controller.abort()
                inFlight.current = null
                setSite(newSite === "본관" || newSite === "별관" ? newSite : "")
                setInbox(null)
                setBusy(null)
                setMessage("")
              }}>
                <option value="">지점 선택</option>
                <option value="본관">본관</option>
                <option value="별관">별관</option>
              </NativeSelect>
            </label>
            <Button type="submit" ref={reloadButton} size="form" className="min-h-12 min-w-12" disabled={!site || busy !== null}>접수함 열기</Button>
          </form>
        </DataTableToolbar>
        <p role="status" className="px-4 py-3 text-sm text-muted-foreground">
          {busy ? "처리 중…" : message || (inbox?.items.length === 0 ? "확인할 방문 요청이 없어요." : inbox ? "확인할 방문 요청" : "지점을 선택해 주세요.")}
        </p>
        {inbox && inbox.items.length > 0 && <ul className="divide-y border-t">
          {inbox.items.map(item => {
            const time = formatTime.format(new Date(item.createdAt))
            const label = `${item.site} · ${purposeLabels[item.purpose]}`
            return (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0 space-y-1">
                  <p className="font-medium">{label}</p>
                  <time dateTime={item.createdAt} className="block text-sm tabular-nums text-muted-foreground">{time}</time>
                </div>
                <Button type="button" size="form" variant="outline" className="min-h-12 min-w-12"
                  data-desk-receipt={item.id} aria-label={`${label} ${time} 방문 요청 확인`}
                  disabled={busy !== null} onClick={() => void request(undefined, item.id)}>확인</Button>
              </li>
            )
          })}
        </ul>}
        {inbox?.hasMore && <p className="border-t px-4 py-3 text-sm text-muted-foreground">더 오래 기다린 요청부터 표시해요. 확인 후 접수함을 다시 열어 다음 요청을 볼 수 있어요.</p>}
      </div>
    </section>
  )
}
