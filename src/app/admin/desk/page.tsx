import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { deskUiCompatible } from "@/features/desk-console/ui-environment.mjs"
import { StaffDeskGate } from "@/features/desk-console/staff-desk-gate"
import { ManagementDeskInbox } from "@/features/desk-console/management-inbox"

export const dynamic = "force-dynamic"
export const metadata: Metadata = { title: "데스크 방문 접수", robots: { index: false, follow: false } }

export default function AdminDeskPage() {
  if (process.env.TIPS_DESK_MANAGEMENT_UI_ENABLED !== "true" || !deskUiCompatible(process.env)) notFound()
  return <StaffDeskGate><ManagementDeskInbox /></StaffDeskGate>
}
