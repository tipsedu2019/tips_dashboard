"use client"

import { useEffect, useState } from "react"

import { buttonVariants } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import type { LegacyTextbookDetail } from "@/lib/independent-app-links"
import { useAuth } from "@/providers/auth-provider"

import { purchaseStatusLabel, saleStatusLabels } from "./textbook-handoff-model"
import { getTextbookMasterDetail, getTextbookPurchaseDetail, getTextbookSaleDetail } from "./textbook-read-service"

type Field = readonly [string, string | number | null | undefined]
type RecordState = { status: "loading" | "empty" | "error" } | { status: "ready"; fields: Field[] }

async function readRecord({ detail, signal }: { detail: LegacyTextbookDetail; signal: AbortSignal }): Promise<Field[] | null> {
  if (detail.kind === "master") {
    const { row } = await getTextbookMasterDetail(detail.id, { signal })
    return row ? [["교재", String(row.title || row.name || "")], ["출판사", String(row.publisher || "")]] : null
  }
  if (detail.kind === "purchase") {
    const { row } = await getTextbookPurchaseDetail({ anchorLineId: detail.id, mode: detail.mode }, { signal })
    return row ? [
      ["교재", row.references.textbook?.title || row.references.textbook?.name || row.line.requested_textbook_title],
      ["수업", row.references.class?.name], ["처리 상태", purchaseStatusLabel(row.status, row.quantities.ordered, row.quantities.received)],
      ["요청", row.quantities.requested], ["주문", row.quantities.ordered], ["입고", row.quantities.received],
    ] : null
  }
  const { row } = await getTextbookSaleDetail(detail.id, { signal })
  return row ? [
    ["교재", row.textbook.title || row.textbook.name], ["수업", row.class?.name],
    ["수량", row.quantity], ["처리 상태", saleStatusLabels[row.status] ?? row.status],
  ] : null
}

export function LegacyTextbookRecord({ detail, href }: { detail: LegacyTextbookDetail; href: string }) {
  const { loading, user, canManageAll } = useAuth()
  const userId = user?.id
  return (
    <Card className="m-4 max-w-xl">
      <CardHeader><CardTitle>이전 교재 기록</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        {loading ? <p role="status">로그인 정보를 확인하는 중입니다.</p> : userId && canManageAll
          ? <Record key={`${userId}:${detail.kind}:${detail.id}:${href}`} detail={detail} />
          : <p>이전 기록을 조회할 권한이 없습니다.</p>}
        <a className={buttonVariants({ variant: "outline" })} href={href}>새 교재 앱 열기</a>
      </CardContent>
    </Card>
  )
}

function Record({ detail }: { detail: LegacyTextbookDetail }) {
  const [state, setState] = useState<RecordState>({ status: "loading" })
  useEffect(() => {
    const controller = new AbortController()
    void readRecord({ detail, signal: controller.signal }).then(
      (fields) => { if (!controller.signal.aborted) setState(fields ? { status: "ready", fields } : { status: "empty" }) },
      () => { if (!controller.signal.aborted) setState({ status: "error" }) },
    )
    return () => controller.abort()
  }, [detail])

  if (state.status === "ready") return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 break-words text-sm">
      {state.fields.map(([name, value]) => <div key={name} className="contents"><dt className="text-muted-foreground">{name}</dt><dd>{value || value === 0 ? value : "—"}</dd></div>)}
    </dl>
  )
  if (state.status === "error") return <p role="alert">이전 기록을 불러오지 못했습니다.</p>
  if (state.status === "empty") return <p role="status">이전 기록을 찾을 수 없습니다.</p>
  return <p role="status">이전 기록을 확인하는 중입니다.</p>
}
