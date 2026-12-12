"use client"

import { useEffect, useRef, useState, type FormEvent } from "react"
import { Button } from "@/components/ui/button"
import { NativeSelect } from "@/components/ui/native-select"
import { DATA_TABLE_LAYOUT_CLASS_NAME, DataTableToolbar } from "@/components/data-table/data-table-surface"
import { supabase } from "@/lib/supabase"
import { acknowledgeDeskVisit, loadDeskInbox, type DeskInbox, type DeskSite } from "./inbox-contract.mjs"

const purposeLabels = { consultation: "상담", class: "수업", payment: "결제", other: "기타" }
const formatTime = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
})

export function ManagementDeskInbox() {
  const [site, setSite] = useState<DeskSite | "">("")
  const [inbox, setInbox] = useState<DeskInbox | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState("")
  const generation = useRef(0)
  const inFlight = useRef<AbortController | null>(null)
  const reloadButton = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const invalidate = () => {
      generation.current++
      inFlight.current?.abort()
      inFlight.current = null
    }
    const forget = () => {
      invalidate()
      setInbox(null)
      setMessage("")
      setBusy(false)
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

  async function request(event?: FormEvent<HTMLFormElement>, receipt?: string) {
    event?.preventDefault()
    if (inFlight.current || !site) return
    const client = supabase
    if (!client) { setMessage("접수함에 연결할 수 없어요."); return }
    const current = ++generation.current
    const controller = new AbortController()
    inFlight.current = controller
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)])
    setBusy(true)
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
        const result = await loadDeskInbox((name, args) => client.rpc(name, args).abortSignal(signal), site)
        if (generation.current !== current) return
        if (result.kind === "ready") setInbox(result)
        else setMessage("접수함을 열 수 없어요. 이 지점의 관리팀 계정인지 확인해 주세요.")
      }
    } finally {
      if (generation.current === current) {
        inFlight.current = null
        setBusy(false)
        if (receipt) requestAnimationFrame(() => {
          if (generation.current === current) reloadButton.current?.focus()
        })
      }
    }
  }

  return (
    <section aria-labelledby="desk-inbox-title" className="mx-auto w-full max-w-4xl space-y-4 px-4 py-6 md:px-6">
      <header className="space-y-1">
        <h1 id="desk-inbox-title" className="text-xl font-semibold">데스크 방문 접수</h1>
        <p className="text-sm text-muted-foreground">선택한 지점의 관리팀만 방문 요청을 확인할 수 있어요.</p>
      </header>
      <div className={DATA_TABLE_LAYOUT_CLASS_NAME} aria-busy={busy}>
        <DataTableToolbar>
          <form onSubmit={event => void request(event)} className="flex flex-wrap items-end gap-3">
            <label className="min-w-36 flex-1 space-y-1 sm:flex-none">
              <span className="block text-sm font-medium">지점</span>
              <NativeSelect className="min-h-12" value={site} required onChange={event => {
                const newSite = event.currentTarget.value
                generation.current++
                inFlight.current?.abort()
                inFlight.current = null
                setSite(newSite === "본관" || newSite === "별관" ? newSite : "")
                setInbox(null)
                setBusy(false)
                setMessage("")
              }}>
                <option value="">지점 선택</option>
                <option value="본관">본관</option>
                <option value="별관">별관</option>
              </NativeSelect>
            </label>
            <Button type="submit" ref={reloadButton} size="form" className="min-h-12 min-w-12" disabled={!site || busy}>접수함 열기</Button>
          </form>
        </DataTableToolbar>
        <p role="status" className="px-4 py-3 text-sm text-muted-foreground">
          {busy ? "처리 중…" : message || (inbox?.items.length === 0 ? "확인할 방문 요청이 없어요." : inbox ? "확인할 방문 요청" : "지점을 선택해 주세요.")}
        </p>
        {inbox && inbox.items.length > 0 && <ul className="divide-y border-t">
          {inbox.items.map(item => <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0 space-y-1">
              <p className="break-words font-medium">{item.name}</p>
              <p className="text-sm text-muted-foreground">
                {purposeLabels[item.purpose]} · <time dateTime={item.createdAt} className="tabular-nums">{formatTime.format(new Date(item.createdAt))}</time>
              </p>
            </div>
            <Button type="button" size="form" variant="outline" className="min-h-12 min-w-12" aria-label={`${item.name} 방문 요청 확인`} disabled={busy} onClick={() => void request(undefined, item.id)}>확인</Button>
          </li>)}
        </ul>}
        {inbox?.hasMore && <p className="border-t px-4 py-3 text-sm text-muted-foreground">더 오래 기다린 요청부터 표시해요. 확인 후 접수함을 다시 열어 다음 요청을 볼 수 있어요.</p>}
      </div>
    </section>
  )
}
