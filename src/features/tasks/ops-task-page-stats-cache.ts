import { isOperationalCommonColumn } from "./operational-task-access.ts"

export const WORD_RETEST_SORT_COLUMNS = new Set<unknown>([
  "status", "testAt", "expectedRetestAt", "teacher", "class", "student", "textbook",
  "unit", "note", "total", "cutoff", "score", "result",
])

// Ordering changes row presentation, not the count/facet result. Collapse only
// valid orderings shared by every role; leave malformed or role-sensitive
// pairs to the existing server checks. Keep nullable wire keys in the payload.
export function getOpsTaskPageStatsScope(filters: Readonly<{
  taskType: string
  sort?: unknown
  sortColumn?: unknown
  sortDirection?: unknown
  tableSortColumn?: unknown
  tableSortDirection?: unknown
}>): string {
  if (filters.taskType === "general" && (filters.sort === "due" || filters.sort === "priority" || filters.sort === "status")) {
    return JSON.stringify({ ...filters, sort: "due" })
  }
  if ((filters.taskType === "transfer" || filters.taskType === "withdrawal") &&
      typeof filters.sortColumn === "string" && filters.sortColumn !== "action" &&
      isOperationalCommonColumn(filters.taskType, filters.sortColumn) &&
      (filters.sortDirection === "asc" || filters.sortDirection === "desc")) {
    return JSON.stringify({ ...filters, sortColumn: null, sortDirection: null })
  }
  if (filters.taskType === "word_retest" && WORD_RETEST_SORT_COLUMNS.has(filters.tableSortColumn) &&
      (filters.tableSortDirection === "asc" || filters.tableSortDirection === "desc")) {
    return JSON.stringify({ ...filters, tableSortColumn: null, tableSortDirection: null })
  }
  return JSON.stringify(filters)
}

type StatsCacheOptions = Readonly<{
  now?: () => number
  ttlMs: number
}>

type CachedValue<T> = Readonly<{
  value: T
  expiresAt: number
}>

type PendingRequest<T> = Readonly<{
  request: Promise<T>
  signal?: AbortSignal
}>

export function createOpsTaskPageStatsCache<T>({
  now = () => Date.now(),
  ttlMs,
}: StatsCacheOptions) {
  const values = new Map<string, CachedValue<T>>()
  const inFlight = new Map<string, PendingRequest<T>>()
  let generation = 0

  async function load(key: string, loader: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    const cached = values.get(key)
    if (cached && cached.expiresAt > now()) return cached.value

    const pending = inFlight.get(key)
    if (pending && pending.signal === signal && !signal?.aborted) return pending.request

    const requestGeneration = generation
    const request = loader()
    const entry = { request, signal }
    inFlight.set(key, entry)
    try {
      const value = await request
      if (value !== undefined && !signal?.aborted && requestGeneration === generation && inFlight.get(key) === entry) {
        values.set(key, { value, expiresAt: now() + ttlMs })
      }
      return value
    } finally {
      if (inFlight.get(key) === entry) inFlight.delete(key)
    }
  }

  return {
    load,
    clear: () => {
      generation += 1
      values.clear()
      inFlight.clear()
    },
  }
}
