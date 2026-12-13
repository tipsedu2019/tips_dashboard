"use client"

import type { ReactNode } from "react"
import { useAuth } from "@/providers/auth-provider"

// The SQL/route remains the authority for current session and site grants.
// This gate only keeps unusable controls away from other dashboard roles.
export function StaffDeskGate({ children }: { children: ReactNode }) {
  const { role, loading } = useAuth()
  if (loading) return null
  if (role !== "staff") return (
    <p role="status" className="mx-auto max-w-4xl px-4 py-6 text-sm text-muted-foreground md:px-6">
      별도로 승인된 관리팀 직원만 데스크 도구를 사용할 수 있어요.
    </p>
  )
  return children
}
