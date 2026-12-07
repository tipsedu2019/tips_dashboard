import { createClient } from "@supabase/supabase-js"

function db(signal: AbortSignal, bearer?: string) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.VITE_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY
  if (!url || !key) throw new Error("independent_app_session_unavailable")
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      headers: bearer ? { Authorization: `Bearer ${bearer}` } : {},
      fetch: (input, init) => fetch(input, {
        ...init, cache: "no-store",
        signal: AbortSignal.any([signal, AbortSignal.timeout(4000), ...(init?.signal ? [init.signal] : [])]),
      }),
    },
  })
}

export const dependencies = {
  async authenticate(bearer: string, signal: AbortSignal) {
    const { data, error } = await db(signal, bearer).auth.getUser(bearer)
    return error ? null : data.user?.id ?? null
  },
  async issue(args: { bearer: string; verifiedId: string; app: string; challenge: string }, signal: AbortSignal) {
    const { data, error } = await db(signal, args.bearer).rpc("issue_independent_app_code_v1", {
      p_audience: args.app, p_challenge: args.challenge, p_verified_subject: args.verifiedId,
    }).retry(false)
    if (error && error.code !== "42501" && error.code !== "54000") throw new Error("independent_app_session_unavailable")
    return typeof data === "string" ? data : null
  },
  async redeem(args: { key: string; app: string; code: string; verifier: string }, signal: AbortSignal) {
    const { data, error } = await db(signal).rpc("redeem_independent_app_code_v1", {
      p_audience: args.app, p_code: args.code, p_verifier: args.verifier, p_caller_credential: args.key,
    }).retry(false)
    if (error) throw new Error("independent_app_session_unavailable")
    return data
  },
  async inspect(args: { key: string; app: string; grant: string }, signal: AbortSignal) {
    const { data, error } = await db(signal).rpc("inspect_independent_app_session_v1", {
      p_audience: args.app, p_grant: args.grant, p_caller_credential: args.key,
    }).retry(false)
    if (error) throw new Error("independent_app_session_unavailable")
    return data
  },
}
