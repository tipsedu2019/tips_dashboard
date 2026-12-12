import { z } from "zod"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// This is a separate, private staff session, never a shared device credential.
// The RPC uses the caller's own JWT (not service_role) and verifies the live
// staff session + paired Muse grant inside that very same database snapshot.
const label = z.string().trim().min(1).max(100).regex(/^[^\p{Cc}\p{Cf}]+$/u)
const inputSchema = z.object({
  name: label.regex(/^[\p{L}\p{M} .·'-]+$/u),
  school: label.optional(),
  grade: label.max(20).optional(),
  className: label.optional(),
  date: z.iso.date().optional(),
}).strict()

const lesson = z.object({
  className: label,
  status: z.enum(["confirmed", "makeup", "cancelled", "check"]),
  date: z.iso.date().nullable(),
  startTime: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/).nullable(),
  site: z.enum(["본관", "별관"]).nullable(),
  room: label.nullable(),
}).strict().refine(row => row.status === "confirmed" || row.status === "makeup"
  ? row.date && row.startTime && row.site && row.room
  : row.startTime === null && row.site === null && row.room === null
    && (row.status !== "cancelled" || row.date !== null))
const resultSchema = z.discriminatedUnion("outcome", [
  z.object({ outcome: z.literal("confirm") }).strict(),
  z.object({
    outcome: z.literal("matched"),
    student: z.object({
      name: label, school: label.nullable(), grade: label.nullable(), gradeMismatch: z.boolean(),
    }).strict(),
    classes: z.array(lesson).min(1).max(10),
  }).strict(),
])

function respond(data: unknown, status = 200) {
  return Response.json(data, {
    status, headers: {
      "Cache-Control": "private, no-store, max-age=0",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  })
}

async function inputBody(request: Request) {
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get("content-type") ?? "")
    || Number(request.headers.get("content-length")) > 2048 || !request.body) return null
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let bytes = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > 2048) {
        await reader.cancel()
        return null
      }
      chunks.push(value)
    }
    return inputSchema.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks))))
  } catch {
    return null
  } finally {
    reader.releaseLock()
  }
}

function backend() {
  const primary = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.VITE_SUPABASE_URL
  const publicKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY
  if (!primary || !publicKey) return null
  const production = process.env.VERCEL_ENV === "production"
  const url = production ? primary : process.env.TIPS_DESK_PREVIEW_SUPABASE_URL
  const key = production ? publicKey : process.env.TIPS_DESK_PREVIEW_ANON_KEY
  if (!url || !key || key !== publicKey) return null
  // Require the browser and API to share the same isolated project; never
  // forward an existing dashboard session to an arbitrary URL or redirect.
  try {
    const parsed = new URL(url)
    if (parsed.username || parsed.password || parsed.href !== parsed.origin + "/"
      || new URL(primary).href !== parsed.href) return null
    const knownDashboard = parsed.hostname === "slnjqlzzhewblvttiidk.supabase.co"
    const local = !process.env.VERCEL && !process.env.VERCEL_ENV && parsed.protocol === "http:"
      && ["localhost", "127.0.0.1"].includes(parsed.hostname)
    if (!local && (!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(parsed.origin)
      || knownDashboard !== production)) return null
    return { url: parsed.origin, key }
  } catch {
    return null
  }
}

export async function POST(request: Request) {
  const denied = () => respond({ error: "desk_access_denied" }, 403)
  const unavailable = () => respond({ error: "desk_unavailable" }, 503)
  const configured = backend()
  if (process.env.TIPS_DESK_LOOKUP_ENABLED !== "true" || !configured) return unavailable()
  const { url, key } = configured
  const auth = request.headers.get("authorization") ?? ""
  const source = request.headers.get("origin")
  const target = new URL(request.url)
  if (!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(auth)
    || auth.length > 8192 || (source !== null && source !== target.origin)
    || (request.headers.has("sec-fetch-site") && request.headers.get("sec-fetch-site") !== "same-origin")) return denied()
  const input = target.search ? null : await inputBody(request)
  if (!input) return respond({ error: "desk_invalid" }, 400)

  try {
    // Single POST. No getUser(), refresh, automatic retry, prefetch, or database fallback.
    const rpc = await fetch(new URL("/rest/v1/rpc/desk_student_classroom_lookup_v1", url), {
      method: "POST", headers: { "Content-Type": "application/json", apikey: key, Authorization: auth },
      body: JSON.stringify({ p_input: input }),
      cache: "no-store", redirect: "error", credentials: "omit",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(4000)]),
    })
    if (rpc.status === 401 || rpc.status === 403) return denied()
    if (rpc.status === 400) return respond({ error: "desk_invalid" }, 400)
    if (!rpc.ok) return unavailable()
    const result = resultSchema.parse(await rpc.json())
    if (result.outcome === "matched" && (result.student.name !== input.name
      || (input.school && result.student.school !== input.school)
      || (input.className && result.classes.some(row => row.className !== input.className))
      || (input.date && result.classes.some(row => row.date !== null && row.date !== input.date))
      || result.student.gradeMismatch !== Boolean(input.grade && input.grade !== result.student.grade))) return unavailable()
    return respond(result)
  } catch {
    // Never send request data, raw DB errors, or candidate hints back to the terminal.
    return unavailable()
  }
}
