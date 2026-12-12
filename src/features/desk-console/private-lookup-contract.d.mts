type Resolution = { className: string, status: "confirmed" | "makeup" | "cancelled" | "check", date: string | null, startTime: string | null, site: "본관" | "별관" | null, room: string | null }
type Found = { outcome: "matched", student: { name: string, school: string | null, grade: string | null, gradeMismatch: boolean }, classes: Resolution[] }
export type LookupOutcome = Found | { outcome: "confirm" } | { outcome: "invalid" } | { outcome: "unavailable" } | { outcome: "denied" }
export function requestPrivateDeskLookup(network: typeof fetch, staffToken: string, values: { name: string, school?: string, grade?: string }, signal?: AbortSignal): Promise<LookupOutcome>
