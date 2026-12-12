"use client";

import type { ReactNode } from "react";
import { MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

export function DataTableDetailButton({ label, children, onClick }: {
  label: string;
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <Button
      type="button"
      variant="text"
      className="h-auto min-w-0 max-w-full shrink justify-start whitespace-normal break-words p-0 text-left font-semibold"
      aria-label={label}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

export function DataTableRowActions({ label, primaryAction, disabled = false, menuLayer = "default", triggerClassName, children }: {
  label: string;
  primaryAction?: ReactNode;
  disabled?: boolean;
  menuLayer?: "default" | "dialog";
  triggerClassName?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center justify-end gap-1" data-slot="data-table-row-actions">
      {primaryAction}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="ghost" size="icon" className={triggerClassName} aria-label={label} disabled={disabled}>
            <MoreHorizontal className="size-4" aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className={menuLayer === "dialog" ? "z-[90] min-w-44" : "min-w-44"}>{children}</DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
