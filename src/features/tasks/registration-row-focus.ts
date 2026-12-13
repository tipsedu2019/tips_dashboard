type Scope = Readonly<{ pathname: string; viewerId: string }>
type Surface = "application" | "detail"
type Receipt = Readonly<{ taskId: string; row: HTMLElement; scope: Scope; handedOff: boolean }>

export function createRegistrationRowFocus() {
  let receipt: Receipt | null = null
  return {
    remember(taskId: string, row: HTMLElement, scope: Scope) {
      receipt = { taskId, row, scope, handedOff: false }
    },
    handoff(taskId: string) {
      if (receipt?.taskId === taskId) receipt = { ...receipt, handedOff: true }
    },
    restore({ event, source, scope, taskId, fallback }: {
      event: Event
      source: Surface
      scope: Scope
      taskId?: string
      fallback: HTMLElement | null
    }) {
      if (event.defaultPrevented || !receipt) return
      if (receipt.scope.pathname !== scope.pathname || receipt.scope.viewerId !== scope.viewerId
        || (taskId !== undefined && taskId !== receipt.taskId)) {
        receipt = null
        return
      }
      if (source === "application" && receipt.handedOff) {
        // The read-only detail has its own focus scope; keep ownership for its close.
        event.preventDefault()
        return
      }
      const { row } = receipt
      receipt = null
      const target = [row, fallback].find((candidate) =>
        candidate?.isConnected && !candidate.matches(':disabled, [aria-disabled="true"]')
        && !candidate.closest('[hidden], [inert]') && candidate.getClientRects().length > 0)
      if (target) {
        event.preventDefault()
        target.focus({ preventScroll: true })
      }
    },
  }
}
