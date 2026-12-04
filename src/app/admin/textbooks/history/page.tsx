import { notFound } from "next/navigation"

import { LegacyTextbookRecord } from "@/features/textbooks/legacy-textbook-record"
import { resolveLegacyTextbookPage } from "@/lib/independent-app-links"

export default async function TextbookHistoryPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { detail, href } = resolveLegacyTextbookPage(await searchParams)
  if (!detail) notFound()
  return <LegacyTextbookRecord detail={detail} href={href} />
}
