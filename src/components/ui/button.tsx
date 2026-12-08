import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-[background-color,border-color,color,box-shadow,opacity,filter,transform] duration-[var(--motion-duration-control)] ease-[var(--motion-easing-control)] disabled:pointer-events-none disabled:brightness-100 disabled:opacity-50 active:scale-[0.985] active:brightness-95 motion-reduce:transition-none motion-reduce:active:scale-100 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 shrink-0 [&_svg]:shrink-0 outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground shadow-[0_1px_2px_oklch(0.2_0.02_260/0.14),inset_0_1px_0_oklch(1_0_0/0.16)] hover:bg-primary/90 dark:shadow-[0_1px_2px_oklch(0_0_0/0.35),inset_0_1px_0_oklch(1_0_0/0.12)]",
        destructive:
          "bg-destructive text-destructive-foreground shadow-[0_1px_2px_oklch(0.2_0.02_25/0.16),inset_0_1px_0_oklch(1_0_0/0.14)] hover:bg-destructive/90 focus-visible:ring-destructive/20 dark:focus-visible:ring-destructive/40",
        "destructive-outline":
          "border border-destructive/40 bg-background text-destructive hover:bg-destructive/10 hover:text-destructive focus-visible:ring-destructive/20 dark:focus-visible:ring-destructive/40",
        "destructive-ghost":
          "text-destructive hover:bg-destructive/10 hover:text-destructive focus-visible:ring-destructive/20 dark:focus-visible:ring-destructive/40",
        outline:
          "border border-border/85 bg-background shadow-2xs hover:border-border hover:bg-secondary/80 hover:text-foreground dark:bg-card/55 dark:border-border dark:hover:bg-secondary/75",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-secondary/80",
        ghost:
          "hover:bg-secondary hover:text-foreground dark:hover:bg-secondary",
        link: "text-primary underline-offset-4 hover:underline",
        text: "text-foreground underline-offset-4 hover:underline",
      },
      size: {
        default: "h-9 px-4 py-2 has-[>svg]:px-3",
        form: "h-[var(--touch-target-height)] px-4 py-2 has-[>svg]:px-3 sm:h-[var(--control-height)]",
        sm: "h-8 rounded-md gap-1.5 px-3 has-[>svg]:px-2.5",
        lg: "h-10 rounded-md px-6 has-[>svg]:px-4",
        icon: "size-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot : "button"

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
