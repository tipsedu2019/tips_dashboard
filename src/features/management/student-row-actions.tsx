"use client";

import { DataTableRowActions } from "@/components/data-table/data-table-row-actions";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";

export function StudentRowActions({ studentName, onWithdraw, touchTarget }: { studentName: string; onWithdraw?: () => void; touchTarget?: boolean }) {
  return (
    <DataTableRowActions triggerClassName={touchTarget ? "[@media(any-pointer:coarse)]:min-h-12 [@media(any-pointer:coarse)]:min-w-12" : undefined} label={`${studentName} 더보기`} disabled={!onWithdraw}>
      <DropdownMenuItem variant="destructive" className={touchTarget ? "[@media(any-pointer:coarse)]:min-h-12" : undefined} onSelect={onWithdraw}>퇴원 처리</DropdownMenuItem>
    </DataTableRowActions>
  );
}
