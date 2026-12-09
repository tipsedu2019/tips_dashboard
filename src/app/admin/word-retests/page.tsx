import { redirect } from "next/navigation"
import { independentRetestDestination } from "./independent-ret-test.mjs"

export default async function AdminWordRetestsPage({
  searchParams,
}: {
  searchParams: Promise<{ taskId?: string | string[] }>
}) {
  const { taskId } = await searchParams
  redirect(independentRetestDestination(taskId))
}
