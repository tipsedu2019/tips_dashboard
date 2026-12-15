export type DeskSite = "본관" | "별관"
export type DeskInboxItem = {
  id: string
  site: DeskSite
  purpose: "consultation" | "class" | "payment" | "other"
  createdAt: string
}
type DeskRpc = (name: "desk_management_inbox_v1", args: { p_site: DeskSite, p_ack: string | null }) => PromiseLike<{ data: unknown, error: unknown }>
export type DeskInbox = { kind: "ready", items: DeskInboxItem[], hasMore: boolean, serverNow: string }
type DeskTimedReadRpc = (name: "desk_management_inbox_timed_v1", args: { p_site: DeskSite }) => PromiseLike<{ data: unknown, error: unknown }>
export function loadDeskInbox(rpc: DeskTimedReadRpc, site: string): Promise<DeskInbox | { kind: "unavailable" }>
export function acknowledgeDeskVisit(rpc: DeskRpc, site: string, id: string): Promise<{ kind: "acknowledged" } | { kind: "unavailable" }>
