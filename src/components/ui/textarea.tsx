import * as React from "react"

import { fieldStateClassName } from "@/components/ui/control-styles"

import { cn } from "@/lib/utils"

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "border-input placeholder:text-muted-foreground dark:bg-card/50 flex field-sizing-content min-h-16 w-full rounded-md border bg-background px-3 py-2 text-base shadow-[inset_0_1px_1px_oklch(0.2_0.015_260/0.03)] md:text-sm",
        fieldStateClassName,
        className
      )}
      {...props}
    />
  )
}

export { Textarea }
