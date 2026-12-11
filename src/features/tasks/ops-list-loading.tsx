import type { CSSProperties } from "react"

import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"

const ROWS = [0, 1, 2] as const

// Only used before an accepted table is available. Retained rows don't get
// replaced because a background request would also reset position and focus.
export function OpsListLoadingCards({ className }: { className?: string }) {
  return (
    <div aria-hidden="true" data-ops-list-skeleton="" className={cn("grid gap-2", className)}>
      {ROWS.map((row) => (
        <div key={row} className="grid min-h-24 min-w-0 grid-cols-2 content-center gap-x-3 gap-y-2.5 rounded-[var(--radius-surface)] border border-border/80 px-3.5 py-3">
          <Skeleton className="col-span-2 h-4 w-[45%]" />
          <Skeleton className="h-3 w-[65%]" />
          <Skeleton className="h-3 w-[75%]" />
          <Skeleton className="h-3 w-[80%]" />
          <Skeleton className="h-3 w-[55%]" />
        </div>
      ))}
    </div>
  )
}

export function OpsListLoadingRows({
  columnCount,
  rowClassName,
  style,
  className,
}: {
  columnCount: number
  rowClassName: string
  style?: CSSProperties
  className?: string
}) {
  return (
    <div aria-hidden="true" data-ops-list-skeleton="" className={className}>
      {ROWS.map((row) => (
        <div key={row} style={style} className={cn("grid min-h-14 items-center border-b last:border-b-0", rowClassName)}>
          {Array.from({ length: columnCount }, (_, column) => (
            <div key={column} className="min-w-0 px-3 py-2">
              <Skeleton className={column % 3 === 1 ? "h-4 w-[80%]" : "h-3.5 w-[65%]"} />
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

export function RegistrationListLoading() {
  return (
    <>
      <OpsListLoadingCards className="p-2 lg:hidden" />
      <div aria-hidden="true" className="hidden min-w-0 lg:block">
        <div className="grid min-h-[var(--table-header-height)] grid-cols-5 items-center gap-5 border-b border-border/80 bg-muted/85 px-[var(--table-cell-padding-inline)]">
          {Array.from({ length: 5 }, (_, column) => <Skeleton key={column} className="h-3 w-[55%]" />)}
        </div>
        <OpsListLoadingRows columnCount={5} rowClassName="grid-cols-5" />
      </div>
    </>
  )
}

export function RegistrationCalendarLoading() {
  return (
    <div className="grid min-w-0 gap-3" role="status">
      <span className="sr-only">등록 예약을 확인하고 있습니다.</span>
      <div className="grid gap-2 sm:flex sm:justify-between" aria-hidden="true">
        <Skeleton className="h-9 w-48 max-w-full" />
        <Skeleton className="h-9 w-28" />
      </div>
      <Skeleton aria-hidden="true" className="h-8 w-36" />
      <OpsListLoadingCards className="md:hidden" />
      <Skeleton aria-hidden="true" className="hidden h-[min(60vh,36rem)] w-full md:block" />
    </div>
  )
}
