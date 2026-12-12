export type DeskSite = "본관" | "별관"
export type DeskInboxItem = {
  id: string
  name: string
  purpose: "consultation" | "class" | "payment" | "other"
  createdAt: string
}
type DeskRpc = (name: "desk_management_inbox_v1", args: { p_site: DeskSite, p_ack: string | null }) => PromiseLike<{ data: unknown, error: unknown }>
export type DeskInbox = { kind: "ready", items: DeskInboxItem[], hasMore: boolean }
export function loadDeskInbox(rpc: DeskRpc, site: string): Promise<DeskInbox | { kind: "unavailable" }>
export function acknowledgeDeskVisit(rpc: DeskRpc, site: string, id: string): Promise<{ kind: "acknowledged" } | { kind: "unavailable" }>
