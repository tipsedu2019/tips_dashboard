"use client";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/providers/auth-provider";
import { PublicContentWorkspace } from "@/features/public-content/public-content-workspace";

export default function PublicContentPage() {
  const { isAdmin, session, loading } = useAuth();
  if (loading)
    return (
      <div role="status" aria-busy="true" className="space-y-4 px-4 py-4 sm:px-5 lg:px-6">
        <span className="sr-only">권한을 확인하고 있습니다.</span>
        <div className="flex items-center justify-between gap-3">
          <Skeleton className="h-10 w-52 rounded-[var(--radius-surface)]" />
          <div className="flex gap-2">
            <Skeleton className="h-9 w-9 rounded-md" />
            <Skeleton className="h-9 w-28 rounded-md" />
          </div>
        </div>
        <Skeleton className="h-72 w-full rounded-[var(--radius-surface)]" />
      </div>
    );
  if (!isAdmin || !session?.access_token)
    return (
      <div className="px-4 py-4 sm:px-5 lg:px-6">
        <Alert variant="destructive">
          <AlertTitle>접근 권한이 필요합니다</AlertTitle>
          <AlertDescription>
            관리자만 홈페이지 내용을 변경할 수 있습니다.
          </AlertDescription>
        </Alert>
      </div>
    );
  return (
    <PublicContentWorkspace
      // Renewed credentials keep this owner's draft; account changes reset it.
      key={session.user.id}
      accessToken={session.access_token}
    />
  );
}
