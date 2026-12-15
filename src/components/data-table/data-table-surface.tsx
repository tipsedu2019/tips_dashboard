"use client";

import type { CSSProperties, ReactNode } from "react";
import { forwardRef, Fragment } from "react";
import { ArrowDown, ArrowUp, ChevronsUpDown, RotateCw } from "lucide-react";

import { TableCell, TableHead, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";

export const DATA_TABLE_LAYOUT_CLASS_NAME =
  "w-full overflow-hidden rounded-[var(--radius-surface)] border border-border/80 bg-background shadow-[var(--shadow-surface)]";
export const DATA_TABLE_TOOLBAR_CLASS_NAME =
  "flex flex-col gap-3 rounded-none border-x-0 border-t-0 border-b border-border/70 bg-background px-3 py-3 shadow-none sm:p-4";
export const DATA_TABLE_FILTER_FIELD_CLASS_NAME = "grid min-w-0 gap-1.5 md:w-36";
export const DATA_TABLE_VIEWPORT_CLASS_NAME =
  "overflow-auto overscroll-x-contain [scrollbar-gutter:stable] rounded-none border-0 bg-background shadow-none focus-visible:outline-[3px] focus-visible:outline-offset-[-3px] focus-visible:outline-ring";
export const DATA_TABLE_TABLE_CLASS_NAME = "min-w-[980px] table-fixed";
export const DATA_TABLE_MOBILE_LIST_CLASS_NAME = "grid gap-2.5 bg-muted/50 p-3 md:hidden";
export const DATA_TABLE_MOBILE_ITEM_CLASS_NAME =
  "min-w-0 rounded-[var(--radius-surface)] border border-border/70 bg-background p-4 transition-colors duration-[var(--motion-duration-control)] data-[state=selected]:border-primary/40 data-[state=selected]:bg-accent motion-reduce:transition-none";
export const DATA_TABLE_PAGER_CLASS_NAME =
  "flex min-h-12 flex-col gap-2 border-x-0 border-b-0 border-t border-border/75 bg-muted/25 px-3 py-2 text-sm shadow-none sm:flex-row sm:items-center sm:justify-between sm:px-4";
export const DATA_TABLE_HEADER_CELL_CLASS_NAME =
  "sticky top-0 h-[var(--table-header-height)] border-b border-border/80 bg-muted/85 px-[var(--table-cell-padding-inline)] py-1 text-xs font-semibold text-muted-foreground";
export const DATA_TABLE_BODY_CELL_CLASS_NAME = "h-[var(--table-row-height)] px-[var(--table-cell-padding-inline)] py-2 align-middle";

export type DataTablePinnedColumn = {
  left: number;
  layer?: number;
};

function getPinnedStyle(pin: DataTablePinnedColumn | undefined, style: CSSProperties | undefined) {
  return pin
    ? { ...style, left: `${pin.left}px`, zIndex: pin.layer }
    : style;
}

export function DataTableToolbar({
  className,
  children,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div data-slot="data-table-toolbar" className={cn(DATA_TABLE_TOOLBAR_CLASS_NAME, className)} {...props}>
      {children}
    </div>
  );
}

export function DataTableFilters({
  className,
  children,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      role="group"
      aria-label="검색 조건"
      data-slot="data-table-filters"
      className={cn("grid grid-cols-2 items-end gap-2 sm:flex sm:flex-wrap", className)}
      {...props}
    >
      {children}
    </div>
  );
}

// Keep the mounted sheet and action controls when crossing the breakpoint.
// DOM order determines native Tab order, including on browsers without reading-flow.
function PairedToolbarControls({ conditions, actions }: { conditions: ReactNode; actions: ReactNode }) {
  const mobile = useIsMobile();
  const filters = <Fragment key="conditions">{conditions}</Fragment>;
  const commands = <Fragment key="actions">{actions}</Fragment>;
  return mobile ? [filters, commands] : [commands, filters];
}

/** Selection and read feedback replace actions inside a fixed-size lane. Search never reflows. */
export function DataTableCommandRow({ search, actions, feedback, reserveActions = true, pairedConditions, className, ...props }: {
  pairedConditions?: ReactNode;
  search: ReactNode;
  reserveActions?: boolean;
  actions?: ReactNode;
  feedback?: ReactNode;
} & Omit<React.ComponentProps<"div">, "children">) {
  const lane = reserveActions ? (
    <div data-slot="data-table-actions" className="flex h-11 min-w-0 items-center justify-end gap-1 sm:h-9 sm:gap-2 [&_[data-slot=button]]:h-11 sm:[&_[data-slot=button]]:h-9 [&_[data-slot=button][data-size=icon]]:w-11 sm:[&_[data-slot=button][data-size=icon]]:w-9">
      {feedback ?? actions}
    </div>
  ) : null;
  return (
    <div data-slot="data-table-command-row" className={cn("grid min-w-0 gap-2", reserveActions && "lg:grid-cols-[minmax(0,1fr)_340px] lg:items-center", className)} {...props}>
      <div data-slot="data-table-search" className="min-w-0 lg:min-w-60 lg:max-w-xl [&_input[type=search]]:h-11 sm:[&_input[type=search]]:h-9">{search}</div>
      {pairedConditions ? <PairedToolbarControls conditions={pairedConditions} actions={lane} /> : lane}
    </div>
  );
}

/** Shared two-row layout: search and actions, then conditions and a compact total. */
export function DataTableWorkspaceToolbar({ search, actions, feedback, filters, summary, reserveActions, mobileFilterSummary, className, ...props }: {
  search: ReactNode;
  actions?: ReactNode;
  feedback?: ReactNode;
  filters?: ReactNode;
  summary?: ReactNode;
  /** A null summary keeps the same layout while feedback or a selection uses the action lane. */
  mobileFilterSummary?: string | null;
  reserveActions?: boolean;
} & Omit<React.ComponentProps<"div">, "children">) {
  const paired = mobileFilterSummary !== undefined && reserveActions !== false;
  const conditions = (
    <div data-slot="data-table-condition-row" className={cn("flex min-h-11 min-w-0 flex-col justify-center gap-2 sm:min-h-9 lg:flex-row lg:items-center lg:justify-between",
      paired && "col-span-full max-md:col-span-1 max-md:col-start-2 max-md:row-start-1 md:mt-1")}>
      {filters ? <div className="min-w-0 flex-1">{filters}</div> : null}
      {summary ? <span className="shrink-0 text-xs tabular-nums text-muted-foreground" aria-live="polite">{summary}</span> : null}
    </div>
  );
  return (
    <DataTableToolbar {...props} data-mobile-layout={paired ? "search-filter" : undefined}
      className={cn(paired && [
        "max-md:[&_[data-slot=data-table-actions]]:col-span-full max-md:[&_[data-slot=data-table-actions]]:row-start-2",
        "max-md:[&_[data-slot=data-table-mobile-filters]>button]:min-w-[6.5rem] max-md:[&_[data-slot=data-table-selection-actions]]:min-w-max",
        "max-md:[&_[data-slot=data-table-filter-summary]]:hidden max-md:[&_button[data-size=icon]]:min-w-11",
        "max-md:[&_button]:min-h-11 max-md:[&_input[type=search]]:min-h-11 max-md:[&_[data-slot=data-table-actions]]:min-h-11",
        "[@media(any-pointer:coarse)]:[&_[data-slot=data-table-actions]]:min-h-12 [@media(any-pointer:coarse)]:[&_input[type=search]]:min-h-12 [@media(any-pointer:coarse)]:[&_button]:min-h-12 [@media(any-pointer:coarse)]:[&_button]:min-w-12",
      ], className)}>
      <DataTableCommandRow search={search} pairedConditions={paired ? conditions : undefined}
        className={paired ? "max-md:grid-cols-[minmax(0,1fr)_auto] max-md:items-center" : undefined}
        actions={paired ? <>
          {mobileFilterSummary ? (
            <span data-slot="data-table-mobile-summary" className="mr-auto min-w-0 truncate pr-2 text-sm text-muted-foreground md:hidden"
              aria-live="polite" title={mobileFilterSummary}>{mobileFilterSummary}</span>
          ) : null}
          {actions}
        </> : actions}
        feedback={feedback} reserveActions={reserveActions} />
      {paired ? null : conditions}
    </DataTableToolbar>
  );
}

/** Read failures use the existing command row, so recovery never moves the search or table. */
export function DataTableReadFeedback({ label, message, retryLabel, onRetry, returnFocusRef, compact = false, mobileIcon = false }: {
  label: string;
  message: string;
  retryLabel: string;
  onRetry: () => unknown;
  returnFocusRef?: React.RefObject<HTMLElement | null>;
  compact?: boolean;
  mobileIcon?: boolean;
}) {
  return <div role="alert" className={cn("flex min-w-0 items-center gap-2 text-sm", mobileIcon && "max-md:@container/read-feedback max-md:mr-auto max-md:flex-1 max-md:gap-1 max-md:text-xs")}>
    <span className={cn(compact ? "sr-only" : "min-w-0 text-destructive", mobileIcon && "max-md:break-keep @max-[6.25rem]/read-feedback:sr-only")} title={message}>{label}</span>
    <span className="sr-only">{message}</span>
    <Button type="button" variant={compact ? "destructive-outline" : "outline"} size={compact ? "icon" : "sm"}
      className={cn("shrink-0", mobileIcon && "max-md:w-11 max-md:px-0 @max-[6.25rem]/read-feedback:text-destructive")} aria-label={retryLabel} title={compact || mobileIcon ? `${label} · ${retryLabel}` : undefined} onClick={() => {
      returnFocusRef?.current?.focus({ preventScroll: true });
      void onRetry();
    }}>{compact ? <RotateCw aria-hidden="true" /> : mobileIcon ? (
      <><RotateCw aria-hidden="true" className="md:hidden" /><span className="max-md:sr-only">다시 시도</span></>
    ) : "다시 시도"}</Button>
  </div>;
}

export const DataTableViewport = forwardRef<HTMLDivElement, React.ComponentProps<"div">>(
  function DataTableViewport({ className, children, ...props }, ref) {
    return (
      <div
        ref={ref}
        data-slot="data-table-viewport"
        className={cn(DATA_TABLE_VIEWPORT_CLASS_NAME, className)}
        {...props}
      >
        {children}
      </div>
    );
  },
);

export function DataTableHeaderCell({
  pin,
  className,
  style,
  children,
  ...props
}: React.ComponentProps<"th"> & { pin?: DataTablePinnedColumn }) {
  return (
    <TableHead
      className={cn(
        DATA_TABLE_HEADER_CELL_CLASS_NAME,
        pin && "bg-muted",
        className,
      )}
      style={getPinnedStyle(pin, style)}
      {...props}
    >
      {children}
    </TableHead>
  );
}

export function DataTableHeaderRow({ className, children, ...props }: React.ComponentProps<"tr">) {
  return (
    <TableRow className={cn("h-[var(--table-header-height)] border-b border-border/80 hover:bg-transparent", className)} {...props}>
      {children}
    </TableRow>
  );
}

export function DataTableBodyRow({ className, children, ...props }: React.ComponentProps<"tr">) {
  return (
    <TableRow
      className={cn(
        "group/data-table-row h-[var(--table-row-height)] border-b border-border/65 transition-colors duration-[var(--motion-duration-control)] ease-[var(--motion-easing-control)] hover:bg-muted/65 data-[state=selected]:bg-accent motion-reduce:transition-none last:border-b-0",
        className,
      )}
      {...props}
    >
      {children}
    </TableRow>
  );
}

export function DataTableBodyCell({
  pin,
  wrap = false,
  className,
  style,
  children,
  ...props
}: React.ComponentProps<"td"> & {
  pin?: DataTablePinnedColumn;
  wrap?: boolean;
}) {
  return (
    <TableCell
      className={cn(
        DATA_TABLE_BODY_CELL_CLASS_NAME,
        wrap && "whitespace-normal break-words",
        pin && [
          "sticky bg-background",
          "group-hover/data-table-row:bg-muted",
          "group-data-[state=selected]/data-table-row:bg-accent",
        ],
        className,
      )}
      style={getPinnedStyle(pin, style)}
      {...props}
    >
      {children}
    </TableCell>
  );
}

export function DataTableSortButton({
  direction,
  label,
  children,
  className,
  ...props
}: Omit<React.ComponentProps<"button">, "children"> & {
  direction: false | "asc" | "desc";
  label: string;
  children: ReactNode;
}) {
  const nextDirection = direction === "asc" ? "내림차순" : "오름차순";

  return (
    <button
      type="button"
      data-state={direction ? "sorted" : "unsorted"}
      className={cn(
        "group/sort flex h-8 w-full min-w-0 items-center gap-1.5 rounded-md px-1.5 text-left font-semibold transition-colors duration-[var(--motion-duration-control)] ease-[var(--motion-easing-control)] hover:bg-background data-[state=sorted]:bg-background data-[state=sorted]:text-primary focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 motion-reduce:transition-none",
        className,
      )}
      aria-label={`${label} ${nextDirection} 정렬`}
      {...props}
    >
      <span className="min-w-0 whitespace-normal break-words leading-4">{children}</span>
      {direction === "asc" ? (
        <ArrowUp className="size-3.5 shrink-0" aria-hidden="true" />
      ) : direction === "desc" ? (
        <ArrowDown className="size-3.5 shrink-0" aria-hidden="true" />
      ) : (
        <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground/40 group-hover/sort:text-muted-foreground group-focus-visible/sort:text-muted-foreground" aria-hidden="true" />
      )}
    </button>
  );
}
