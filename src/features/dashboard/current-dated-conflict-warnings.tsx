"use client"

import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { useAuth } from "@/providers/auth-provider"
import { ConflictWarningWorkspace } from "@/features/dashboard/statistics-workspace"

type Warning = {
  key: string; date: string; type: "teacher" | "classroom"; resourceLabel: string
  classNames: [string, string]; startMinute: number; endMinute: number
}
type PageResult = {
  dated: "complete" | "partial" | "restricted"; warnings: Warning[]; nextCursor: string | null
  schedule: Record<string, unknown> | null
}

function readPage(value: unknown, initial: boolean): PageResult {
  if (!value || typeof value !== "object") throw new Error("invalid response")
  const data = value as { ok?: unknown; coverage?: { dated?: unknown }; warnings?: unknown; nextCursor?: unknown; schedule?: unknown }
  const dated = data.coverage?.dated
  if (data.ok !== true || (dated !== "complete" && dated !== "partial" && dated !== "restricted") ||
      !Array.isArray(data.warnings) || (data.nextCursor !== null && (typeof data.nextCursor !== "string" || !data.nextCursor))) {
    throw new Error("invalid response")
  }
  const warnings = data.warnings.map((row: Warning) => {
    if (!row || typeof row.key !== "string" || !row.key || typeof row.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(row.date) ||
        (row.type !== "teacher" && row.type !== "classroom") || typeof row.resourceLabel !== "string" ||
        !Array.isArray(row.classNames) || row.classNames.length !== 2 || row.classNames.some(name => typeof name !== "string") ||
        !Number.isInteger(row.startMinute) || !Number.isInteger(row.endMinute) ||
        row.startMinute < 0 || row.startMinute >= row.endMinute || row.endMinute > 1440) throw new Error("invalid warning")
    return row
  })
  if (!initial && data.schedule !== null) throw new Error("unexpected paged schedule")
  let schedule = null
  if (initial && data.schedule !== null) {
    if (!data.schedule || typeof data.schedule !== "object") throw new Error("invalid schedule")
    const snapshot = data.schedule as Record<string, unknown>
    if (!Array.isArray(snapshot.teacherConflicts) || !Array.isArray(snapshot.classroomConflicts)
        || !Array.isArray(snapshot.examConflicts) || typeof snapshot.asOf !== "string"
        || !Number.isFinite(Date.parse(snapshot.asOf))
        || (snapshot.examCoverage !== "complete" && snapshot.examCoverage !== "partial")) throw new Error("invalid schedule")
    schedule = snapshot
  }
  return { dated, warnings, nextCursor: data.nextCursor, schedule }
}

function time(minutes: number) {
  return [Math.floor(minutes / 60), minutes % 60].map(part => String(part).padStart(2, "0")).join(":")
}

export function CurrentDatedConflictWarnings() {
  const { session, user, role } = useAuth()
  const token = session?.access_token ?? ""
  const scope = token && user?.id && session?.user?.id === user.id && role ? JSON.stringify([user.id, role, token]) : ""
  const [revision, setRevision] = useState(0)
  const [request, setRequest] = useState<{ scope: string; revision: number; cursor: string } | null>(null)
  const cursor = request?.scope === scope && request.revision === revision ? request.cursor : ""
  const [result, setResult] = useState<(PageResult & { scope: string; revision: number; cursor: string }) | null>(null)
  const [failed, setFailed] = useState<{ scope: string; revision: number; cursor: string; accessDenied: boolean } | null>(null)
  const accepted = result?.scope === scope ? result : null
  const fresh = accepted?.revision === revision ? accepted : null
  const failure = failed?.scope === scope && failed.revision === revision && failed.cursor === cursor ? failed : null
  const error = failure !== null
  const pending = Boolean(scope && !error && fresh?.cursor !== cursor)

  useEffect(() => {
    if (!scope) return
    const controller = new AbortController()
    const query = cursor ? `?${new URLSearchParams({ cursor })}` : ""
    void fetch(`/api/dashboard/current-conflicts${query}`, {
      headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: controller.signal,
    }).then(async response => {
      if (!response.ok) {
        if (controller.signal.aborted) return
        const accessDenied = response.status === 401 || response.status === 403
        if (accessDenied) setResult(previous => previous?.scope === scope ? null : previous)
        setFailed({ scope, revision, cursor, accessDenied })
        return
      }
      const page = readPage(await response.json(), !cursor)
      if (controller.signal.aborted) return
      setResult(previous => {
        const keep = cursor && previous?.scope === scope && previous.revision === revision
        const rows = new Map((keep ? previous.warnings : []).map(row => [row.key, row]))
        for (const warning of page.warnings) rows.set(warning.key, warning)
        const dated = keep && previous.dated !== "complete" ? previous.dated : page.dated
        return { ...page, dated, schedule: keep ? previous.schedule : page.schedule, warnings: [...rows.values()], scope, revision, cursor }
      })
    }).catch(() => {
      if (!controller.signal.aborted) setFailed({ scope, revision, cursor, accessDenied: false })
    })
    return () => controller.abort()
  }, [cursor, revision, scope, token])

  const refresh = () => setRevision(value => value + 1)
  const scheduleError = failure?.accessDenied || (error && !cursor) || Boolean(accepted && !accepted.schedule)
  const datedCard = <Card aria-label="날짜별 충돌" aria-busy={pending}>
    <CardHeader className="flex flex-wrap items-center justify-between gap-2">
      <CardTitle className="text-base">날짜별 충돌</CardTitle>
      <Button type="button" size="sm" variant="outline" disabled={!scope || pending} onClick={refresh}>
        {error ? "다시 확인" : "새로고침"}
      </Button>
    </CardHeader>
    <CardContent className="grid gap-3 text-sm">
      {pending ? <p role="status">날짜별 충돌을 확인하는 중입니다.</p> : null}
      {error ? <p role="alert">날짜별 충돌을 확인하지 못했습니다.{accepted ? " 이전 결과를 표시합니다." : null}</p> : null}
      {accepted && (accepted.dated !== "complete" || accepted.nextCursor) ? <p role="status">결과가 아직 일부만 확인됐습니다.</p> : null}
      {accepted?.warnings.length ? <ul className="divide-y">
        {accepted.warnings.map(row => <li key={row.key} className="grid gap-1 py-2">
          <span>{row.date} {time(row.startMinute)}–{time(row.endMinute)} · {row.resourceLabel}</span>
          <span className="text-muted-foreground">{row.classNames.join(" · ")}</span>
        </li>)}
      </ul> : null}
      {fresh?.nextCursor && !error ? <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => {
        if (fresh.nextCursor) setRequest({ scope, revision, cursor: fresh.nextCursor })
      }}>이후 일정 확인</Button> : null}
    </CardContent>
  </Card>
  return <>
    <section className="min-w-0 px-3 pb-4 sm:px-4 lg:px-6">{datedCard}</section>
    <ConflictWarningWorkspace state={{
      snapshot: accepted?.schedule ?? null, loading: !scope || (pending && !cursor),
      error: scheduleError ? "충돌 경고를 불러오지 못했습니다." : null, refresh,
    }} />
  </>
}
