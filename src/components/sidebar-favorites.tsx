"use client"

import { BookImage, BookOpen, ChevronRight, ListTodo, Star } from "lucide-react"

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { SidebarGroup, SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar"
import { independentAppUrls } from "@/lib/independent-app-links"

const favorites = [
  { title: "TIPS To Do", href: independentAppUrls.todo, Icon: ListTodo },
  { title: "TIPS 교재", href: independentAppUrls.textbooks, Icon: BookOpen },
  { title: "TIPS 북커버메이커", href: independentAppUrls.bookcover, Icon: BookImage },
] as const

export function SidebarFavorites() {
  return (
    <Collapsible asChild defaultOpen>
      <SidebarGroup role="group" aria-label="즐겨찾기">
        <CollapsibleTrigger asChild>
          <SidebarMenuButton
            type="button"
            tooltip="즐겨찾기"
            aria-label="즐겨찾기"
            className="group/favorites text-xs font-medium text-sidebar-foreground/80"
          >
            <Star aria-hidden="true" />
            <span className="group-data-[collapsible=icon]:hidden">즐겨찾기</span>
            <ChevronRight aria-hidden="true" className="ml-auto transition-transform group-data-[state=open]/favorites:rotate-90 group-data-[collapsible=icon]:hidden motion-reduce:transition-none" />
          </SidebarMenuButton>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <SidebarMenu className="mt-1">
            {favorites.map(({ title, href, Icon }) => (
              <SidebarMenuItem key={href}>
                <SidebarMenuButton asChild tooltip={title}>
                  <a href={href} aria-label={title}>
                    <Icon aria-hidden="true" />
                    <span>{title}</span>
                  </a>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </CollapsibleContent>
      </SidebarGroup>
    </Collapsible>
  )
}
