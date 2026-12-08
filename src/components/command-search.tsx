"use client"

import * as React from "react"
import { flushSync } from "react-dom"
import { usePathname, useRouter } from "next/navigation"
import { Command as CommandPrimitive } from "cmdk"
import { ArrowRight, Search, type LucideIcon } from "lucide-react"

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { buildAdminNavGroups } from "@/lib/navigation"
import { requestAppNavigation } from "@/lib/guarded-navigation"
import { cn } from "@/lib/utils"
import { useAuth } from "@/providers/auth-provider"

const Command = React.forwardRef<
  React.ElementRef<typeof CommandPrimitive>,
  React.ComponentPropsWithoutRef<typeof CommandPrimitive>
>(({ className, ...props }, ref) => (
  <CommandPrimitive
    ref={ref}
    className={cn(
      "flex h-full w-full flex-col overflow-hidden rounded-xl bg-popover text-popover-foreground",
      className,
    )}
    {...props}
  />
))
Command.displayName = CommandPrimitive.displayName

const CommandInput = React.forwardRef<
  React.ElementRef<typeof CommandPrimitive.Input>,
  React.ComponentPropsWithoutRef<typeof CommandPrimitive.Input>
>(({ className, ...props }, ref) => (
  <CommandPrimitive.Input
    ref={ref}
    className={cn(
      "mb-3 flex h-12 w-full border-none border-b border-border/70 bg-transparent px-4 py-3 text-[17px] outline-none placeholder:text-muted-foreground",
      className,
    )}
    {...props}
  />
))
CommandInput.displayName = CommandPrimitive.Input.displayName

const CommandList = React.forwardRef<
  React.ElementRef<typeof CommandPrimitive.List>,
  React.ComponentPropsWithoutRef<typeof CommandPrimitive.List>
>(({ className, ...props }, ref) => (
  <CommandPrimitive.List
    ref={ref}
    className={cn("max-h-[70vh] overflow-y-auto overflow-x-hidden overscroll-contain pb-2 sm:max-h-[440px]", className)}
    {...props}
  />
))
CommandList.displayName = CommandPrimitive.List.displayName

const CommandEmpty = React.forwardRef<
  React.ElementRef<typeof CommandPrimitive.Empty>,
  React.ComponentPropsWithoutRef<typeof CommandPrimitive.Empty>
>((props, ref) => (
  <CommandPrimitive.Empty
    ref={ref}
    className="flex min-h-20 items-center justify-center px-6 text-center text-sm text-muted-foreground"
    {...props}
  />
))
CommandEmpty.displayName = CommandPrimitive.Empty.displayName

const CommandGroup = React.forwardRef<
  React.ElementRef<typeof CommandPrimitive.Group>,
  React.ComponentPropsWithoutRef<typeof CommandPrimitive.Group>
>(({ className, ...props }, ref) => (
  <CommandPrimitive.Group
    ref={ref}
    className={cn(
      "overflow-hidden px-2 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-2 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-muted-foreground [&:not(:first-child)]:mt-2",
      className,
    )}
    {...props}
  />
))
CommandGroup.displayName = CommandPrimitive.Group.displayName

const CommandItem = React.forwardRef<
  React.ElementRef<typeof CommandPrimitive.Item>,
  React.ComponentPropsWithoutRef<typeof CommandPrimitive.Item>
>(({ className, ...props }, ref) => (
  <CommandPrimitive.Item
    ref={ref}
    className={cn(
      "group relative flex min-h-12 cursor-pointer select-none items-center gap-3 rounded-lg px-3 py-2 text-sm text-foreground/85 outline-none transition-[background-color,color,transform] motion-reduce:transition-none data-[disabled=true]:pointer-events-none data-[selected=true]:translate-x-0.5 motion-reduce:data-[selected=true]:translate-x-0 data-[selected=true]:bg-secondary data-[selected=true]:text-foreground data-[disabled=true]:opacity-50 [&+[cmdk-item]]:mt-1",
      className,
    )}
    {...props}
  />
))
CommandItem.displayName = CommandPrimitive.Item.displayName

interface SearchItem {
  title: string
  url: string
  target?: string
  group: string
  icon?: LucideIcon
}

const EMPTY_GROUPED_SEARCH_ITEMS = {} as Record<string, SearchItem[]>
const EMPTY_GROUPED_SEARCH_ENTRIES: Array<[string, SearchItem[]]> = []

function resolveCommandGroupLabel(label: string) {
  if (label === "운영") {
    return "운영"
  }

  return label
}

function normalizeCommandPath(pathname: string) {
  if (!pathname || pathname === "/") {
    return "/"
  }

  return pathname.replace(/\/+$/, "")
}

function commandTargetId(url: string) {
  return normalizeCommandPath(url)
    .replace(/^\/+/, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "root"
}

function createSearchItems({
  canManageAll,
  canReadOperations,
  canUseAssistantOperations,
  isAdmin,
  canUseAiAgentRequests = false,
}: {
  canManageAll: boolean
  canReadOperations: boolean
  canUseAssistantOperations: boolean
  isAdmin: boolean
  canUseAiAgentRequests?: boolean
}): SearchItem[] {
  const navGroups = buildAdminNavGroups({ canManageAll, canReadOperations, canUseAssistantOperations, isAdmin, canUseAiAgentRequests })
  const seen = new Set<string>()
  const navigationItems: SearchItem[] = []

  for (const group of navGroups) {
    const groupLabel = resolveCommandGroupLabel(group.label)

    for (const item of group.items) {
      const sameUrlChild = item.items?.find((subItem) => subItem.url === item.url)

      if (!sameUrlChild && !seen.has(item.url)) {
        seen.add(item.url)
        navigationItems.push({
          title: item.title,
          url: item.url,
          target: item.target,
          group: groupLabel,
          icon: item.icon,
        })
      }

      for (const subItem of item.items || []) {
        if (seen.has(subItem.url)) {
          continue
        }

        seen.add(subItem.url)
        navigationItems.push({
          title: subItem.title,
          url: subItem.url,
          group: groupLabel,
          icon: item.icon,
        })
      }
    }
  }

  return navigationItems
}

function groupSearchItems(items: SearchItem[]) {
  return items.reduce(
    (accumulator, item) => {
      if (!accumulator[item.group]) {
        accumulator[item.group] = []
      }
      accumulator[item.group].push(item)
      return accumulator
    },
    {} as Record<string, SearchItem[]>,
  )
}

interface CommandSearchProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  returnFocusRef?: React.RefObject<HTMLElement | null>
}

export function CommandSearch({ open, onOpenChange, returnFocusRef }: CommandSearchProps) {
  const router = useRouter()
  const pathname = usePathname()
  const { canManageAll, canReadOperations, canUseAssistantOperations, isAdmin, canUseAiAgentRequests } = useAuth()
  const currentPath = React.useMemo(() => normalizeCommandPath(pathname), [pathname])
  const prefetchedCommandRoutesRef = React.useRef(new Set<string>())
  const pendingTargetRef = React.useRef<string | null>(null)
  const selectedRef = React.useRef(false)
  React.useLayoutEffect(() => {
    if (open) selectedRef.current = false
  }, [open])

  const prefetchCommandRoute = React.useCallback((url: string) => {
    if (!url.startsWith("/")) return
    const targetPath = normalizeCommandPath(url)
    if (targetPath === currentPath || prefetchedCommandRoutesRef.current.has(targetPath)) return

    prefetchedCommandRoutesRef.current.add(targetPath)
    router.prefetch(targetPath)
  }, [currentPath, router])

  const groupedItems = React.useMemo(() => {
    if (!open) return EMPTY_GROUPED_SEARCH_ITEMS
    return groupSearchItems(createSearchItems({ canManageAll, canReadOperations, canUseAssistantOperations, isAdmin, canUseAiAgentRequests }))
  }, [canReadOperations, canManageAll, canUseAssistantOperations, isAdmin, canUseAiAgentRequests, open])

  const groupedEntries = React.useMemo(
    () => (open ? Object.entries(groupedItems) : EMPTY_GROUPED_SEARCH_ENTRIES),
    [groupedItems, open],
  )

  const handleSelect = React.useCallback((url: string, target?: string) => {
    if (selectedRef.current) return
    selectedRef.current = true
    if (target === "_blank") {
      pendingTargetRef.current = null
      window.open(url, "_blank", "noopener,noreferrer")
      onOpenChange(false)
      return
    }
    const targetPath = normalizeCommandPath(url)
    pendingTargetRef.current = targetPath === currentPath ? null : targetPath

    flushSync(() => {
      onOpenChange(false)
    })
  }, [currentPath, onOpenChange])

  if (!open) {
    return null
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        layer="nested"
        aria-label="빠른 이동"
        data-testid="admin-quick-search-dialog"
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          const opener = returnFocusRef?.current
          if (opener?.isConnected && !opener.matches(":disabled")
            && !opener.closest("[hidden], [inert]") && opener.getClientRects().length > 0) {
            opener.focus({ preventScroll: true })
          }
          const target = pendingTargetRef.current
          pendingTargetRef.current = null
          // Let Radix remove this focus scope before the editor opens its confirmation.
          if (target) queueMicrotask(() => requestAppNavigation(() => {
            React.startTransition(() => router.push(target))
          }))
        }}
        className="w-[calc(100vw-2rem)] max-w-[640px] overflow-hidden border border-border/70 p-0"
      >
        <DialogTitle className="sr-only">빠른 이동</DialogTitle>
        <DialogDescription className="sr-only">
          메뉴와 관리 화면을 검색해서 바로 이동합니다.
        </DialogDescription>
        <Command data-testid="admin-quick-search-command">
          <CommandInput
            aria-label="빠른 이동 검색"
            data-testid="admin-quick-search-input"
            placeholder="이동할 메뉴 검색"
            autoFocus
          />
          <CommandList data-testid="admin-quick-search-list">
            <CommandEmpty>일치하는 메뉴가 없습니다.</CommandEmpty>
            {groupedEntries.map(([group, items]) => (
              <CommandGroup key={group} heading={group}>
                {items.map((item) => {
                  const Icon = item.icon
                  const isCurrent = normalizeCommandPath(item.url) === currentPath
                  const itemTargetId = commandTargetId(item.url)

                  return (
                    <CommandItem
                      key={item.url}
                      value={`${item.title} ${item.group} ${item.url}`}
                      keywords={[item.group, item.url]}
                      aria-current={isCurrent ? "page" : undefined}
                      aria-label={`빠른 이동: ${item.title}${item.target === "_blank" ? " (새 창)" : ""}`}
                      data-testid={`admin-quick-search-item-${itemTargetId}`}
                      onPointerEnter={() => prefetchCommandRoute(item.url)}
                      onFocus={() => prefetchCommandRoute(item.url)}
                      onSelect={() => handleSelect(item.url, item.target)}
                      className={isCurrent ? "bg-primary/5 text-primary data-[selected=true]:bg-primary/10 data-[selected=true]:text-primary" : undefined}
                    >
                      {Icon ? (
                        <Icon className={cn("size-4 shrink-0 text-muted-foreground", isCurrent && "text-primary")} />
                      ) : null}
                      <span className="min-w-0 flex-1 truncate font-medium">{item.title}</span>
                      {isCurrent ? (
                        <span className="shrink-0 rounded-md bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary">
                          현재
                        </span>
                      ) : (
                        <ArrowRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground opacity-0 transition-opacity motion-reduce:transition-none group-data-[selected=true]:opacity-100" />
                      )}
                    </CommandItem>
                  )
                })}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  )
}

export function SearchTrigger({ onClick }: { onClick: React.MouseEventHandler<HTMLButtonElement> }) {
  return (
    <button
      type="button"
      aria-label="빠른 이동 열기"
      title="빠른 이동"
      data-testid="admin-quick-search-trigger"
      onClick={onClick}
      className="inline-flex size-[var(--touch-target-height)] items-center justify-center gap-2 whitespace-nowrap rounded-md border border-transparent bg-transparent text-sm font-medium text-muted-foreground transition-[background-color,border-color,color,box-shadow] duration-[var(--motion-duration-control)] ease-[var(--motion-easing-control)] hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 motion-reduce:transition-none md:h-[var(--control-height)] md:w-auto md:min-w-[168px] md:justify-start md:border-border/80 md:bg-background/90 md:px-3 md:shadow-2xs md:hover:border-border md:hover:bg-background dark:md:bg-card/70"
    >
      <Search className="size-4 shrink-0" aria-hidden="true" />
      <span className="hidden md:inline">빠른 이동</span>
    </button>
  )
}
