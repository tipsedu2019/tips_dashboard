export function isTerminalRegistrationView(view: unknown) {
  return view === "registered" || view === "not_registered" || view === "inquiry_only" || view === "completed"
}

export function isTerminalOpsTaskPage({taskType, view}: {taskType: string; view?: unknown}) {
  return taskType === "registration" ? isTerminalRegistrationView(view)
    : (taskType === "transfer" || taskType === "withdrawal") && view === "closed"
}

export function usesOpsTaskNoTerminalCounts(taskType: string) {
  return taskType === "registration" || taskType === "transfer" || taskType === "withdrawal"
}
