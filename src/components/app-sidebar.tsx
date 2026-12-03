"use client"

import * as React from "react"
import Image from "next/image"
import Link from "next/link"
import { ListTodo, Lock } from "lucide-react"

import { sidebarBrand } from "@/components/brand-assets"
import { NavMain } from "@/components/nav-main"
import { NavUser } from "@/components/nav-user"
import { buildAdminNavGroups } from "@/lib/navigation"
import { useAuth } from "@/providers/auth-provider"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar"

function pickFirstString(...values: unknown[]) {
  return (
    values.find((value): value is string => typeof value === "string" && value.trim().length > 0) ??
    ""
  )
}

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const { isMobile, setOpenMobile } = useSidebar()
  const [userMenuContainer, setUserMenuContainer] = React.useState<HTMLDivElement | null>(null)
  const { user, defaultAdminPath, isAdmin, canManageAll, canReadOperations, canUseAssistantOperations, canUseAiAgentRequests } = useAuth()
  const navGroups = React.useMemo(
    () => buildAdminNavGroups({ canManageAll, canReadOperations, canUseAssistantOperations, isAdmin, canUseAiAgentRequests }),
    [canReadOperations, canManageAll, canUseAssistantOperations, isAdmin, canUseAiAgentRequests],
  )

  const userMetadata = (user?.user_metadata ?? {}) as Record<string, unknown>
  const profileFields = (user ?? {}) as Record<string, unknown>

  const displayUser = {
    name: user?.name || "TIPS 사용자",
    email: user?.email || "viewer@tipsedu.co.kr",
    avatar: pickFirstString(
      userMetadata.avatar_url,
      userMetadata.picture,
      profileFields.avatar_url,
      profileFields.avatarUrl,
      profileFields.profile_image_url,
      profileFields.profileImageUrl,
    ),
  }

  return (
    <>
      <Sidebar {...props}>
        <SidebarHeader className="min-h-[var(--shell-header-height)] justify-center px-3 py-2 group-data-[collapsible=icon]:px-1">
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                size="lg"
                asChild
                className="group-data-[collapsible=icon]:size-9! group-data-[collapsible=icon]:justify-center"
              >
                <Link
                  href={defaultAdminPath}
                  prefetch={false}
                  onClick={(event) => { if (isMobile && !event.defaultPrevented && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && window.location.pathname === defaultAdminPath) setOpenMobile(false) }}
                  aria-label="첫 화면으로 이동"
                  title="첫 화면"
                  data-testid="admin-sidebar-brand"
                >
                  <div className="flex aspect-square size-[var(--shell-logo-size)] shrink-0 items-center justify-center overflow-hidden rounded-md bg-white">
                    <Image
                      src={sidebarBrand.src}
                      alt={sidebarBrand.alt}
                      width={36}
                      height={36}
                      priority
                      className="size-[var(--shell-logo-size)] object-contain"
                    />
                  </div>
                  <div className="grid min-w-0 flex-1 text-left text-sm leading-tight group-data-[collapsible=icon]:hidden">
                    <span className="truncate text-base font-semibold tracking-tight">TIPS</span>
                    <span className="mt-0.5 truncate text-xs text-muted-foreground">운영 포털</span>
                  </div>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarHeader>
        <SidebarContent className="gap-3 px-2 pb-4 group-data-[collapsible=icon]:px-0">
          <SidebarGroup>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton asChild tooltip="TIPS To Do">
                  <a href="https://tipsedu.co.kr/todo">
                    <ListTodo aria-hidden="true" />
                    <span>TIPS To Do</span>
                  </a>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroup>
          {navGroups.map((group) => (
            <NavMain key={group.label} label={group.label} items={group.items} />
          ))}
        </SidebarContent>
        <SidebarFooter className="border-t border-sidebar-border/60 p-3 group-data-[collapsible=icon]:p-2">
          {!user?.isFallbackRole && user?.email ? null : (
            <div className="flex items-center gap-2 rounded-md border border-dashed border-sidebar-border px-2.5 py-1.5 text-xs font-medium text-sidebar-foreground/70">
              <Lock className="size-3.5" />
              <span className="truncate">임시 권한</span>
            </div>
          )}
          <div ref={setUserMenuContainer} />
        </SidebarFooter>
        <SidebarRail />
      </Sidebar>
      <NavUser user={displayUser} menuContainer={userMenuContainer} />
    </>
  )
}
