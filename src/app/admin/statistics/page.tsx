import { CurrentDatedConflictWarnings } from "@/features/dashboard/current-dated-conflict-warnings"
import { ConflictWarningWorkspace } from "@/features/dashboard/statistics-workspace"

export default function Page() {
  return <>
    <section className="min-w-0 px-3 pb-4 sm:px-4 lg:px-6">
      <CurrentDatedConflictWarnings />
    </section>
    <ConflictWarningWorkspace />
  </>
}
