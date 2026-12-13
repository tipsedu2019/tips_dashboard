import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { deskUiCompatible } from "@/features/desk-console/ui-environment.mjs"
import { StaffDeskGate } from "@/features/desk-console/staff-desk-gate"
import { PrivateDeskLookup } from "@/features/desk-console/private-lookup"

export const dynamic = "force-dynamic"
export const metadata: Metadata = { title: "학생 수업·강의실 확인", robots: { index: false, follow: false } }

export default function DeskLookupPage() {
  if (process.env.TIPS_DESK_LOOKUP_ENABLED !== "true" || !deskUiCompatible(process.env)) notFound()
  return <StaffDeskGate><PrivateDeskLookup /></StaffDeskGate>
}
