import type { Session, SupabaseClient, User } from "@supabase/supabase-js"

export const googleLoginEnabled = process.env.NEXT_PUBLIC_DASHBOARD_GOOGLE_LOGIN === "true"
export const googleLoginCallback = "/auth/google/callback"

const returnKey = "tips-dashboard-google-return"
const ttlMs = 10 * 60 * 1000
const roles = new Set(["admin", "staff", "teacher", "assistant"])

export function storeGoogleReturn(storage: Storage, path: string) {
  storage.setItem(returnKey, JSON.stringify({ path, expires: Date.now() + ttlMs }))
}

export function takeGoogleReturn(storage: Storage): string | null {
  const raw = storage.getItem(returnKey)
  storage.removeItem(returnKey)
  try {
    const value = JSON.parse(raw ?? "null")
    return typeof value?.path === "string" && typeof value.expires === "number" &&
      value.expires > Date.now() ? value.path : null
  } catch {
    return null
  }
}

export function isGoogleStaff(
  user: Pick<User, "email" | "email_confirmed_at" | "id" | "identities">,
  profile: { id: string; email: string | null; role: string | null } | null,
) {
  const email = user.email?.toLowerCase()
  return Boolean(email?.endsWith("@gmail.com") && user.email_confirmed_at && profile?.id === user.id &&
    profile.email?.toLowerCase() === email && roles.has(profile.role ?? "") &&
    user.identities?.some(identity => identity.provider === "google" &&
      identity.user_id === user.id && identity.identity_data?.email_verified === true &&
      typeof identity.identity_data.email === "string" &&
      identity.identity_data.email.toLowerCase() === email))
}

export async function completeGoogleStaffLogin(
  oauth: SupabaseClient,
  dashboard: Pick<SupabaseClient, "auth">,
  code: string,
) {
  const { data, error } = await oauth.auth.exchangeCodeForSession(code)
  if (error || !data.session || !data.user) return "oauth" as const
  const profile = await oauth.from("profiles").select("id,email,role")
    .eq("id", data.user.id).abortSignal(AbortSignal.timeout(10_000)).maybeSingle()
  if (profile.error || !isGoogleStaff(data.user, profile.data)) return "staff" as const
  const session: Session = data.session
  const adopted = await dashboard.auth.setSession({
    access_token: session.access_token, refresh_token: session.refresh_token,
  })
  return adopted.error || !adopted.data.session ? "oauth" as const : null
}
