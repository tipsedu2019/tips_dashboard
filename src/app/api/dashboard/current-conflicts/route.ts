import { createClient, type SupabaseClient } from "@supabase/supabase-js"
import { createCurrentConflictsRouteHandler } from "@/features/dashboard/server/current-conflicts-route.mjs"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

type Actor = { actorId: string; role: string; client: SupabaseClient }
type VisibleIds = { classes: string[]; teachers: string[]; rooms: string[] }
type TodaySelection = { day: string; classIds: string[]; unknownClassIds: string[]; partial: boolean }
type ScopeTable = "classes" | "teacher_catalogs" | "classroom_catalogs"

function environment() {
  return {
    url: process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.VITE_SUPABASE_URL,
    anon: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY,
    service: process.env.SUPABASE_SERVICE_ROLE_KEY,
  }
}

async function readRpc(client: SupabaseClient, name: string, params: Record<string, unknown>, signal: AbortSignal) {
  const result = await client.rpc(name, params).abortSignal(signal).retry(false)
  if (result.error) throw new Error("current conflict read unavailable")
  return result.data
}

// Keep URLs and results bounded while retaining the caller's real RLS.
async function readNames(client: SupabaseClient, table: ScopeTable, ids: string[], signal: AbortSignal) {
  const rows: unknown[] = []
  for (let start = 0; start < ids.length; start += 50) {
    const response = await client.from(table).select("id,name").in("id", ids.slice(start, start + 50)).abortSignal(signal).retry(false)
    if (response.error || !Array.isArray(response.data)) throw new Error("current conflict visibility unavailable")
    rows.push(...response.data)
  }
  return rows
}

export function GET(request: Request) {
  const { url, anon, service } = environment()
  if (!url || !anon || !service) {
    return Response.json({ ok: false, error: "current_conflicts_unavailable" },
      { status: 503, headers: { "Cache-Control": "private, no-store" } })
  }
  const timeout = AbortSignal.timeout(8_000)
  const auth = { persistSession: false, autoRefreshToken: false }
  const deadlineFetch: typeof fetch = (input, init) =>
    fetch(input, { ...init, signal: init?.signal ? AbortSignal.any([timeout, init.signal]) : timeout })
  const handler = createCurrentConflictsRouteHandler({
    cursorSecret: service, // HMAC is domain-separated; no new deployment credential.
    async authenticate(token: string): Promise<Actor | null> {
      const client = createClient(url, anon, { auth, global: { fetch: deadlineFetch, headers: { Authorization: `Bearer ${token}` } } })
      const result = await client.auth.getUser(token)
      if (result.error) {
        if (result.error.status === 400 || result.error.status === 401 || result.error.status === 403) return null
        throw new Error("current conflict identity unavailable")
      }
      if (!result.data.user?.id) return null
      const role = await readRpc(client, "current_dashboard_role", {}, timeout)
      return { actorId: result.data.user.id, role: typeof role === "string" ? role : "", client }
    },
    discover(context: Actor, after: string | null, signal: AbortSignal) {
      return readRpc(context.client, "get_current_dated_conflict_dates_v1", { p_after_date: after },
        AbortSignal.any([timeout, signal]))
    },
    load(dates: string[], from: string, signal: AbortSignal, includeToday: boolean) {
      const client = createClient(url, service, { auth, global: { fetch: deadlineFetch } })
      return readRpc(client, "get_current_dated_conflict_rows_v1", { p_dates: dates, p_local_day: from, p_include_today: includeToday },
        AbortSignal.any([timeout, signal]))
    },
    loadSchedule(context: Actor, selection: TodaySelection, signal: AbortSignal) {
      return readRpc(context.client, "get_current_schedule_warnings_v1", {
        p_day: selection.day, p_class_ids: selection.classIds,
        p_unknown_ids: selection.unknownClassIds, p_partial: selection.partial,
      }, AbortSignal.any([timeout, signal]))
    },
    async visibility(context: Actor, ids: VisibleIds, signal: AbortSignal) {
      const deadline = AbortSignal.any([timeout, signal])
      const [classes, teachers, rooms] = await Promise.all([
        readNames(context.client, "classes", ids.classes, deadline),
        readNames(context.client, "teacher_catalogs", ids.teachers, deadline),
        readNames(context.client, "classroom_catalogs", ids.rooms, deadline),
      ])
      return { classes, teachers, rooms }
    },
  })
  return handler(request)
}
