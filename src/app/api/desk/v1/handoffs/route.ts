import { createClient } from "@supabase/supabase-js"
import { createDeskHandoff } from "../../../../../features/desk/server/handoffs.ts"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const productionHost = "slnjqlzzhewblvttiidk.supabase.co"

function projectHost(value: string | undefined) {
  return /^https:\/\/([a-z0-9]{20}\.supabase\.co)\/?$/u.exec(value ?? "")?.[1]
}

// Never let a Preview fall through to a shared production client. A separate
// isolated binding plus the same DB-side denials is required before smoke QA.
export const POST = createDeskHandoff({
  enabled: () => process.env.TIPS_DESK_HANDOFFS_ENABLED === "true",
  rpc(input) {
    const live = process.env.VERCEL_ENV === "production"
    const host = projectHost(process.env.NEXT_PUBLIC_SUPABASE_URL)
    const key = live ? process.env.SUPABASE_SERVICE_ROLE_KEY : process.env.TIPS_DESK_PREVIEW_SERVICE_ROLE_KEY
    if (!host || !key || live !== (host === productionHost)
      || (!live && (host !== projectHost(process.env.TIPS_DESK_PREVIEW_SUPABASE_URL)
        || key === process.env.SUPABASE_SERVICE_ROLE_KEY))) {
      throw new Error("desk_unavailable")
    }
    const client = createClient("https://" + host, key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    })
    return client.rpc("desk_handoff_v1", input).abortSignal(AbortSignal.timeout(3_000)).retry(false)
  },
})
