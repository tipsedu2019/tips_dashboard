"use client"

import type { ReactNode } from "react"

import { DataTableCommandRow, DataTableToolbar } from "@/components/data-table/data-table-surface"
import { Button } from "@/components/ui/button"
import { REGISTRATION_LIST_OWNERS, type RegistrationOwnerScope, type RegistrationSubjectScope } from "./registration-list-owners"

export function RegistrationAgentGuide() {
  return (
    <details className="ml-auto min-w-0 text-sm text-muted-foreground open:basis-full">
      <summary className="ml-auto min-h-11 w-fit cursor-pointer rounded-md py-1 pr-2 font-medium leading-9 text-primary underline-offset-4 hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 md:min-h-0 md:py-0 md:leading-7">
        에이전트와 등록 업무하기
      </summary>
      <div className="mt-1 ml-auto max-w-3xl space-y-2 border-t border-border/60 pt-3 leading-6">
        <p>등록은 업무 API로 처리할 수 없어요. 에이전트는 로그인된 대시보드에서 내 계정으로 할 수 있는 일만 맡을 수 있어요. 학생 개인정보나 로그인 정보는 채팅에 붙여 넣지 마세요.</p>
        <ol className="list-decimal space-y-1.5 break-keep pl-5">
          <li>진행상태 탭을 열고 ‘내 담당’ 필터가 있으면 선택하세요. 없으면 기록에 표시된 책임자를 직접 확인하세요. 학생과 과목이 정확히 일치하는 한 건을 찾지 못하면 중단하세요.</li>
          <li>현재 상태와 화면에 표시된 다음 행동을 확인하세요. 조회만 요청받았다면 수정하지 마세요. 승인된 변경은 한 번만 저장하고, 따로 요청받지 않았다면 알림을 발송하지 마세요.</li>
          <li>저장 응답이 오면 편집을 닫고, 상태가 이동한 탭(그대로라면 현재 탭)에서 같은 학생의 같은 과목을 다시 열어 변경 내용을 확인하세요. 응답은 받았지만 기록을 다시 열 수 없다면 ‘저장 응답 받음 · 재조회 미확인’으로 남기고, 다시 저장하지 말고 조회만 재시도하세요.</li>
        </ol>
        <p>연결이 끊겨 저장 응답이 없으면 반영 여부를 추측하거나 다시 저장하지 마세요. 먼저 같은 학생·과목의 기록을 다시 열어 확인하고, 열 수 없다면 ‘반영 여부 미확정’으로 남기세요.</p>
        <p>예시: “지금 열어 둔 영어 등록 건의 진행상태와 다음에 할 일을 확인해 줘. 기록 변경이나 알림은 하지 마.”</p>
        <p>편집 창에 남아 있는 값은 저장 증거가 아니에요. 같은 학생도 다른 과목은 이전 탭에 남을 수 있어요. 전체 학생 수를 구할 때 탭별 건수를 더하지 마세요.</p>
      </div>
    </details>
  )
}

export type RegistrationListScopeCounts = {
  mine?: number
  all?: number
  subjects?: Partial<Record<RegistrationSubjectScope, number>>
  owners?: Partial<Record<RegistrationOwnerScope, number>>
}

export function RegistrationListToolbar({ search, actions, feedback, consultationScope }: {
  search: ReactNode
  actions?: ReactNode
  feedback?: ReactNode
  consultationScope?: {
    label: string
    subject: RegistrationSubjectScope
    value: RegistrationOwnerScope
    counts: RegistrationListScopeCounts | null
    onChange: (scope: RegistrationOwnerScope) => void
    onSubjectChange: (subject: RegistrationSubjectScope) => void
  }
}) {
  return (
    <DataTableToolbar>
      <DataTableCommandRow search={search} actions={<>{feedback}{actions}</>} />
      {consultationScope ? (
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <div role="group" aria-label="등록 과목" className="flex flex-wrap items-center gap-1">
            {(["all", "영어", "수학", "과학"] as const).map(subject => {
              const label = subject === "all" ? "전체 과목" : subject
              const count = consultationScope.counts?.subjects?.[subject]
              return (
                <Button key={subject} type="button" size="sm" className="whitespace-nowrap max-sm:min-h-[var(--touch-target-height)]"
                  variant={consultationScope.subject === subject ? "secondary" : "ghost"}
                  aria-pressed={consultationScope.subject === subject}
                  aria-label={count === undefined ? label : `${label} ${count}건`}
                  onClick={() => consultationScope.onSubjectChange(subject)}
                >
                  {label}
                  {count !== undefined ? <span aria-hidden="true" className="text-xs tabular-nums text-muted-foreground">{count}</span> : null}
                </Button>
              )
            })}
          </div>
          <span aria-hidden="true" className="hidden h-4 w-px bg-border/70 sm:inline-block" />
          <div role="group" aria-label={consultationScope.label} className="flex flex-wrap items-center gap-x-0.5 gap-y-1 sm:gap-x-1">
            {[
              { key: "mine" as const, label: "내 담당" },
              { key: "all" as const, label: "전체 담당" },
              ...REGISTRATION_LIST_OWNERS.filter(owner =>
                consultationScope.subject === "all" || owner.subject === consultationScope.subject),
            ].map(({ key, label }) => {
              const count = consultationScope.counts?.owners?.[key]
                ?? (key === "mine" || key === "all" ? consultationScope.counts?.[key] : undefined)
              return (
                <Button key={key} type="button" size="sm" className="whitespace-nowrap max-sm:min-h-[var(--touch-target-height)]"
                  variant={consultationScope.value === key ? "secondary" : "ghost"}
                  aria-pressed={consultationScope.value === key}
                  aria-label={count === undefined ? label : `${label} ${count}건`}
                  onClick={() => consultationScope.onChange(key)}
                >
                  {label}
                  {count !== undefined ? <span aria-hidden="true" className="text-xs tabular-nums text-muted-foreground">{count}</span> : null}
                </Button>
              )
            })}
          </div>
        </div>
      ) : null}
    </DataTableToolbar>
  )
}
