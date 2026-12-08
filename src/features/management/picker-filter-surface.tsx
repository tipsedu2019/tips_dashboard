import type { PropsWithChildren } from "react";

import { cn } from "@/lib/utils";

export const PICKER_FILTER_TRIGGER_CLASS_NAME = "h-8 border border-input px-2.5 shadow-none focus-visible:ring-[3px] focus-visible:ring-ring/50";

export function PickerFilterSurface({
  children,
  className,
}: PropsWithChildren<{ className?: string }>) {
  return (
    <div className={cn("grid grid-cols-2 gap-2 rounded-[var(--radius-surface)] border border-border/75 bg-muted/30 p-2.5", className)}>
      {children}
    </div>
  );
}

export function PickerFilterField({
  label,
  children,
}: PropsWithChildren<{ label: string }>) {
  return (
    <div className="grid min-w-0 gap-1">
      <span className="px-0.5 text-[11px] font-medium leading-none text-muted-foreground">
        {label}
      </span>
      {children}
    </div>
  );
}
