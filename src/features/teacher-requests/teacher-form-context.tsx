"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { computeClassStatus, normalizeClassStatus } from "@/lib/class-status.js"
import { requestClassOptions } from "@/lib/request-class-options"
import { useAuth } from "@/providers/auth-provider"
import { supabase } from "@/lib/supabase"
import { teacherSubjectNames } from "./teacher-subject-options"
import { createAcademicReadService } from "@/features/academic/academic-read-service"
import { createOperationsReadService, invalidateOperationsCatalogCache } from "@/features/operations/operations-read-service"
import { normalizedLessonDisplayOrdinals } from "@/features/operations/normalized-lesson-display"
import { DataTablePagination } from "@/components/data-table/data-table-pagination"
import { DataTableSearchField } from "@/components/data-table/data-table-search-field"
import { useCommittedSearch } from "@/hooks/use-committed-search"
import { Button } from "@/components/ui/button"
import type { OpsClassOption } from "@/features/tasks/ops-task-service"

type Row = Record<string, unknown>
const text = (value: unknown) => typeof value === "string" ? value : ""
export function teacherFormMonthRange(month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error("invalid_month")
  const end = new Date(`${month}-01T00:00:00Z`)
  end.setUTCMonth(end.getUTCMonth() + 1); end.setUTCDate(0)
  return { dateFrom: `${month}-01`, dateTo: end.toISOString().slice(0, 10) }
}

// This adapter is display-only. Session UUIDs remain separate from derived labels.
export function teacherFormClass(row: Row, schedule?: Row, month?: string): OpsClassOption {
  const legacy = row.schedulePlan && typeof row.schedulePlan === "object" ? row.schedulePlan as Row : {}
  let schedulePlan = legacy
  if (row.scheduleStorageMode === "normalized") {
    if (!schedule || !Array.isArray(schedule.sessions) || !month) throw new Error("schedule_missing")
    const sessions = (schedule.sessions as Row[]).map(session => ({
      id: text(session.id), sessionKey: text(session.session_key) || text(session.id),
      date: text(session.session_date), scheduleState: text(session.schedule_state),
      startTime: text(session.start_time).slice(0, 5), endTime: text(session.end_time).slice(0, 5),
      billingId: text(session.legacy_billing_id), billingLabel: text(session.legacy_billing_label), billingColor: text(session.legacy_billing_color),
    }))
    const ordinals = normalizedLessonDisplayOrdinals(sessions, teacherFormMonthRange(month))
    schedulePlan = { ...legacy, sessions: sessions.map(session => ({ ...session, sessionNumber: ordinals.get(session.id) ?? undefined })) }
  }
  return { id: text(row.id), startDate: text(row.startDate), endDate: text(row.endDate), status: text(row.status), label: text(row.name), subject: text(row.subject), grade: text(row.grade),
    teacher: text(row.teacher) || text(row.teacherName), room: text(row.room), schedule: text(row.schedule),
    scheduleStorageMode: text(row.scheduleStorageMode), schedulePlan, studentIds: [], waitlistIds: [], textbookIds: [] }
}

export function useTeacherFormClass({ id, month, subject, teacher, onPermissionDenied, enabled = true }: {
  id: string; month: string; subject: string; teacher: string; onPermissionDenied: () => void; enabled?: boolean
}) {
  const { user, role } = useAuth()
  const actor = `${user?.id || ""}:${role}`
  const service = useMemo(() => createOperationsReadService({ supabase, actorScope: actor }), [actor])
  const academic = useMemo(() => createAcademicReadService({ supabase, actorScope: actor }), [actor])
  const [teacherState, setTeacherState] = useState<{ key: object; names?: string[]; error?: boolean }>()
  const [page, setPage] = useState(1), [retry, setRetry] = useState(0)
  const searchInput = useCommittedSearch("")
  const search = searchInput.committed
  const [pageState, setPageState] = useState<{ key: object; data?: Awaited<ReturnType<typeof service.readClassScheduleNumberedPage>>; error?: boolean }>()
  const [detailState, setDetailState] = useState<{ key: string; scope: string; data?: OpsClassOption; error?: boolean }>()
  const classDetailCacheRef = useRef<{ key: string; row: Row } | null>(null)
  const pageKey = JSON.stringify([actor, subject, teacher, search, page, retry])
  const teacherKey = JSON.stringify([actor, subject, retry])
  // A -> B -> A must wait for the new A read, even if the last completed result was A.
  // Losing a memo only starts a fresh read; it cannot make an older result current.
  const pageRequest = useMemo(() => ({ pageKey, enabled, service, onPermissionDenied }), [pageKey, enabled, service, onPermissionDenied])
  const teacherRequest = useMemo(() => ({ teacherKey, enabled, service, academic, onPermissionDenied }), [teacherKey, enabled, service, academic, onPermissionDenied])
  useEffect(() => {
    if (!enabled || !subject) return
    const controller = new AbortController()
    void Promise.all([
      service.loadCatalogs(),
      academic.readCurriculumNumberedPage({ filters: { periodId: null, search: "", status: null, subject, grade: null, teacher: null, classroom: null, viewMode: "all" }, page: 1, pageSize: 15, signal: controller.signal }),
    ]).then(([catalog, scope]) => {
      const names = teacherSubjectNames(catalog, subject, scope.filterOptions?.teachers || [])
      if (!controller.signal.aborted) setTeacherState({ key: teacherRequest, names })
    }).catch(error => {
      if (!controller.signal.aborted) {
        if (error?.code === "42501") onPermissionDenied()
        else setTeacherState({ key: teacherRequest, error: true })
      }
    })
    return () => controller.abort()
  }, [service, academic, enabled, teacherRequest, subject, onPermissionDenied])
  const detailScope = JSON.stringify([actor, id])
  const classDetailKey = JSON.stringify([actor, id, retry])
  const detailKey = JSON.stringify([actor, id, month, retry])
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    void service.readClassScheduleNumberedPage({ filters: { termId: null, search, subject: subject || null, teacher: teacher || null, grade: null, syncGroupId: null }, page, pageSize: 15, signal: controller.signal })
      .then(async data => {
        // The numbered DTO carries raw status but no dates. Resolve only unknown
        // statuses through the existing authorized detail reader (at most 15).
        const rows = await Promise.all(data.rows.map(async row => {
          if (normalizeClassStatus(row.status)) return row
          controller.signal.throwIfAborted()
          const detail = await service.loadClassLessonDesignDetail(row.id)
          controller.signal.throwIfAborted()
          return { ...row, status: computeClassStatus(detail.classItem) }
        }))
        if (!controller.signal.aborted) setPageState({ key: pageRequest, data: { ...data, rows } })
      })
      .catch(error => { if (!controller.signal.aborted) { if (error?.code === "42501") onPermissionDenied(); else setPageState({ key: pageRequest, error: true }) } })
    return () => controller.abort()
  }, [service, enabled, pageRequest, subject, teacher, search, page, onPermissionDenied])
  useEffect(() => {
    if (!id || !enabled) {
      classDetailCacheRef.current = null
      return
    }
    if (classDetailCacheRef.current?.key !== classDetailKey) {
      classDetailCacheRef.current = null
    }
    let current = true
    const loadRow = classDetailCacheRef.current?.key === classDetailKey
      ? Promise.resolve(classDetailCacheRef.current.row)
      : service.loadClassLessonDesignDetail(id).then(detail => {
          const row = detail.classItem as Row
          if (current) classDetailCacheRef.current = { key: classDetailKey, row }
          return row
        })
    void loadRow.then(async row => {
      const schedule = row.scheduleStorageMode === "normalized"
        ? await service.loadClassScheduleDetail({ classId: id, ...teacherFormMonthRange(month) }) : undefined
      const data = teacherFormClass(row, schedule, month)
      if (current) setDetailState({ key: detailKey, scope: detailScope, data })
    }).catch(error => {
      if (current) {
        classDetailCacheRef.current = null
        if (error?.code === "42501") onPermissionDenied()
        else setDetailState({ key: detailKey, scope: detailScope, error: true })
      }
    })
    return () => { current = false }
  }, [service, enabled, classDetailKey, detailKey, detailScope, id, month, onPermissionDenied])
  const result = pageState?.key === pageRequest ? pageState : undefined
  const detail = detailState?.key === detailKey ? detailState : undefined
  const selected = detail?.data || (detailState?.scope === detailScope && detailState.data ? { ...detailState.data, schedulePlan: { ...detailState.data.schedulePlan, sessions: [] } } : undefined)
  const teacherResult = teacherState?.key === teacherRequest ? teacherState : undefined
  // A current page is never presented as the entire catalog.
  const options = requestClassOptions((result?.data?.rows || []).map(row => teacherFormClass(row)), id)
  if (selected && !options.some(row => row.id === selected.id)) options.unshift(selected)
  return { options, selected, subjects: result?.data?.filterOptions.subjects || [], teachers: subject ? teacherResult?.names || [] : [],
    page, search: searchInput.value, searchInput, totalCount: result?.data?.totalCount ?? null, loading: enabled && (!result || Boolean(subject && !teacherResult)), detailLoading: Boolean(id && !detail), error: Boolean(result?.error || detail?.error || teacherResult?.error),
    setPage, setSearch: (value: string) => { searchInput.onChange(value); setPage(1) }, retry: () => { invalidateOperationsCatalogCache(actor); setRetry(value => value + 1) } }
}

export function TeacherFormClassPager({ context, label }: { context: ReturnType<typeof useTeacherFormClass>; label: string }) {
  return <div className="grid gap-2"><DataTableSearchField value={context.search} onValueChange={context.setSearch} onCompositionStart={context.searchInput.onCompositionStart} onCompositionEnd={context.searchInput.onCompositionEnd} onSubmit={context.searchInput.onSubmit} placeholder={`${label} 검색`} label={`${label} 전체 검색`} />
    <DataTablePagination page={context.page} pageSize={15} totalCount={context.totalCount} loading={context.loading} onPageChange={context.setPage} ariaLabel={`${label} 페이지`} />
    {context.error && <div role="alert" className="text-sm text-destructive">수업·일정을 불러오지 못했습니다. 입력은 유지됩니다. <Button type="button" variant="outline" onClick={context.retry}>다시 조회</Button></div>}
  </div>
}
