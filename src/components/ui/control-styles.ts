/** Shared interaction states for editable fields; callers own size and layout. */
export const fieldStateClassName =
  "outline-none transition-[background-color,border-color,color,box-shadow] duration-[var(--motion-duration-control)] ease-[var(--motion-easing-control)] motion-reduce:transition-none enabled:hover:not-focus-visible:not-aria-invalid:border-ring/50 focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:border-muted-foreground/20 disabled:bg-muted dark:disabled:bg-muted disabled:text-muted-foreground disabled:opacity-100 aria-invalid:border-destructive aria-invalid:ring-destructive/40 dark:aria-invalid:ring-destructive/40"

/** Shared tinted selection-toggle styles so active choices stay distinct from solid primary submit CTAs. */
export const selectionToggleActiveClassName =
  "border border-primary/40 bg-primary/10 font-semibold text-primary shadow-none hover:bg-primary/15 dark:border-primary/50 dark:bg-primary/15 dark:text-primary"

export const selectionToggleIdleClassName =
  "border-border/80 bg-background text-muted-foreground hover:bg-muted/50 hover:text-foreground"

export function selectionToggleClassName(selected: boolean) {
  return selected ? selectionToggleActiveClassName : selectionToggleIdleClassName
}
