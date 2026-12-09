"use client"

import { ArrowUpRight, BookImage, BookOpen, CalendarDays, ChevronRight, Languages, ListTodo, SpellCheck, Star } from "lucide-react"

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { SidebarGroup, SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar"
import { independentAppUrls } from "@/lib/independent-app-links"

const favorites = [
  { title: "TIPS To Do", href: independentAppUrls.todo, Icon: ListTodo },
  { title: "TIPS 학사일정", href: independentAppUrls.academicCalendar, Icon: CalendarDays },
  { title: "TIPS 교재", href: independentAppUrls.textbooks, Icon: BookOpen },
  { title: "TIPS 북커버메이커", href: independentAppUrls.bookcover, Icon: BookImage },
  { title: "TIPS 영단어 재시험", href: independentAppUrls.wordRetest, Icon: SpellCheck },
  { title: "영어지문 OX/변형문제메이커", href: independentAppUrls.englishStudio, Icon: Languages },
] as const

export function SidebarFavorites({ showEnglishStudio }: { showEnglishStudio: boolean }) {
  const visibleFavorites = showEnglishStudio ? favorites : favorites.filter(({ href }) => href !== independentAppUrls.englishStudio)
  return (
    <Collapsible asChild defaultOpen>
      <SidebarGroup role="group" aria-label="즐겨찾기" className="border-b border-sidebar-border/60 pb-2">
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
            {visibleFavorites.map(({ title, href, Icon }) => (
              <SidebarMenuItem key={href}>
                <SidebarMenuButton asChild tooltip={`${title} (새 탭)`} className="group/fav h-auto min-h-[var(--shell-menu-height)]">
                  <a href={href} target="_blank" rel="noopener noreferrer" aria-label={`${title} (새 탭)`}>
                    <Icon aria-hidden="true" />
                    <span className="min-w-0 flex-1 break-words whitespace-normal leading-snug group-data-[collapsible=icon]:hidden">{title}</span>
                    <ArrowUpRight aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground/45 transition-colors group-hover/fav:text-muted-foreground group-data-[collapsible=icon]:hidden" />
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
