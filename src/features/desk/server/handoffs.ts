import { createHash } from "node:crypto"
import { z } from "zod"
import { HttpError, jsonBody } from "../../agent-api/server/http.ts"

// An opaque ID is generated once per visit before a visitor explicitly agrees.
// Lost replies are checked using this same ID, never a second create operation.
const receipt = z.object({ status: z.enum(["received", "acknowledged", "failed", "unknown"]) }).strict()
const visitId = z.uuidv4()
const handoff = z.discriminatedUnion("action", [
  z.object({ action: z.literal("status"), visitId }).strict(),
  z.object({
    action: z.literal("submit"), visitId, consent: z.literal(true),
    name: z.string().normalize().min(2).max(40).regex(/^[A-Za-z가-힣一-龥ぁ-ヿ](?:[ ·'-]?[A-Za-z가-힣一-龥ぁ-ヿ])+$/u),
    purpose: z.enum(["consultation", "class", "payment", "other"]),
  }).strict(),
])
type Status = z.infer<typeof receipt>["status"]
type HandoffRpc = (input: {
  p_token_hash: string
  p_action: "submit" | "status"
  p_visit_id: string
  p_consent: true | null
  p_name: string | null
  p_purpose: string | null
}) => PromiseLike<{ data: unknown; error: { code?: string } | null }>

function reply(status: Status, http = 200) {
  return Response.json({ status }, { status: http, headers: {
    "Cache-Control": "private, no-store",
    "Vary": "Authorization",
    "X-Content-Type-Options": "nosniff",
    "X-Agent-Retryable": "false",
  } })
}

export function createDeskHandoff(dependencies: { enabled: () => boolean; rpc: HandoffRpc }) {
  return async function post(request: Request) {
    if (!dependencies.enabled()) return reply("failed", 503)
    if (request.method !== "POST" || new URL(request.url).search) return reply("failed", 400)
    // Server-to-server only: a browser must never hold the Muse login secret.
    if (request.headers.has("origin") || request.headers.has("sec-fetch-site")) return reply("failed", 403)
    const token = /^Bearer (tips_desk_[0-9a-f]{64})$/u.exec(request.headers.get("authorization") ?? "")?.[1]
    if (!token) return reply("failed", 401)

    let input: z.infer<typeof handoff>
    try {
      input = handoff.parse(await jsonBody(request, 1024))
    } catch (error) {
      return reply("failed", error instanceof HttpError ? error.status : 400)
    }
    try {
      const { data, error } = await dependencies.rpc({
        p_token_hash: createHash("sha256").update(token).digest("hex"),
        p_action: input.action, p_visit_id: input.visitId,
        p_consent: input.action === "submit" ? input.consent : null,
        p_name: input.action === "submit" ? input.name : null,
        p_purpose: input.action === "submit" ? input.purpose : null,
      })
      if (error) {
        switch (error.code) {
          case "42501": return reply("failed", 403)
          case "22023": return reply("failed", 400)
          case "54000": return reply("failed", 429)
          case "23514": return reply("unknown", 409)
          default: return reply("unknown", 503)
        }
      }
      // A queue receipt is not a Chat send, delivery or staff response.
      return reply(receipt.parse(data).status)
    } catch {
      // Never log input, bearer, provider details or RPC errors.
      return reply("unknown", 503)
    }
  }
}
