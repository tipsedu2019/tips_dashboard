"use client";

import React from "react";
import { AppSidebar } from "@/components/app-sidebar";
import { SiteHeader } from "@/components/site-header";
import { SidebarProvider, SidebarInset } from "@/components/ui/sidebar";
import { useSidebarConfig } from "@/hooks/use-sidebar-config";
import { AuthGuard } from "@/components/auth/auth-guard";
import { useAuth } from "@/providers/auth-provider";
import { Button } from "@/components/ui/button";

function ViewerPermissionNotice() {
  const { authError, role, user } = useAuth();

  if (authError && user?.isFallbackRole) {
    return (
      <div
        data-testid="profile-resolution-notice"
        aria-live="polite"
        className="border-b border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200 md:px-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p>권한 정보를 불러오지 못했습니다. 일부 메뉴가 일시적으로 표시되지 않을 수 있습니다.</p>
            <p className="mt-1 font-normal">다시 확인하면 현재 화면이 새로고침됩니다. 저장하지 않은 입력은 사라질 수 있습니다.</p>
          </div>
          <Button
            type="button"
            variant="outline"
            className="min-h-12"
            onClick={() => window.location.reload()}
          >
            권한 다시 확인
          </Button>
        </div>
      </div>
    );
  }

  if (role === "viewer" && user?.isFallbackRole === false) {
    return (
      <div
        data-testid="viewer-permission-notice"
        className="border-b border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200 md:px-6"
      >
        관리팀에게 권한 조정을 요청하세요.
      </div>
    );
  }

  return null;
}

function DashboardMain({ children }: { children: React.ReactNode }) {
  return (
    <>
      <SiteHeader />
      <ViewerPermissionNotice />
      <div id="admin-workspace" tabIndex={-1} className="flex min-w-0 flex-1 flex-col outline-none">
        <div className="@container/main flex flex-1 flex-col gap-2">
          <div className="flex flex-col gap-3 py-3 md:gap-5 md:py-4">
            {children}
          </div>
        </div>
      </div>
    </>
  );
}

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { config } = useSidebarConfig();

  return (
    <AuthGuard>
      <SidebarProvider
        style={{
          "--sidebar-width": "var(--shell-sidebar-width)",
          "--sidebar-width-icon": "3rem",
        } as React.CSSProperties}
        className={config.collapsible === "none" ? "sidebar-none-mode" : ""}
      >
        <a href="#admin-workspace" className="sr-only z-[100] rounded-md bg-background px-4 py-3 text-sm font-medium shadow-md focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus-visible:ring-[3px] focus-visible:ring-ring">본문으로 이동</a>
        {config.side === "left" ? (
          <>
            <AppSidebar
              variant={config.variant}
              collapsible={config.collapsible}
              side={config.side}
            />
            <SidebarInset className="m-0! min-w-0 rounded-none! bg-[var(--workspace-background)] shadow-none!">
              <DashboardMain>{children}</DashboardMain>
            </SidebarInset>
          </>
        ) : (
          <>
            <SidebarInset className="m-0! min-w-0 rounded-none! bg-[var(--workspace-background)] shadow-none!">
              <DashboardMain>{children}</DashboardMain>
            </SidebarInset>
            <AppSidebar
              variant={config.variant}
              collapsible={config.collapsible}
              side={config.side}
            />
          </>
        )}
      </SidebarProvider>
    </AuthGuard>
  );
}
