import { createClient } from "@supabase/supabase-js"

function trimEnvValue(value: string | undefined) {
  return typeof value === "string" ? value.trim() : ""
}

function parseFallbackEmails(rawValue: string | undefined, defaults: string[] = []) {
  if (typeof rawValue === "string") {
    return rawValue
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean)
  }

  return defaults
}

const supabaseUrl = trimEnvValue(
  process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.VITE_SUPABASE_URL,
)
const supabaseAnonKey = trimEnvValue(
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY,
)

export const fallbackAdminEmails = parseFallbackEmails(
  process.env.NEXT_PUBLIC_FALLBACK_ADMIN_EMAILS,
  ["admin@tipsedu.co.kr", "admin@tips.com", "yeoyuasset@naver.com"],
)

export const fallbackStaffEmails = parseFallbackEmails(
  process.env.NEXT_PUBLIC_FALLBACK_STAFF_EMAILS,
  ["staff@tipsedu.co.kr", "tipsacademy@naver.com"],
)

export const fallbackTeacherEmails = parseFallbackEmails(
  process.env.NEXT_PUBLIC_FALLBACK_TEACHER_EMAILS,
  ["teacher@tipsedu.co.kr", "teacher@tips.com", "tipsedu@naver.com"],
)

export const supabaseConfigError =
  !supabaseUrl || !supabaseAnonKey
    ? "Missing Supabase environment variables. Set NEXT_PUBLIC_SUPABASE_URL/NEXT_PUBLIC_SUPABASE_ANON_KEY or reuse the root VITE_SUPABASE_URL/VITE_SUPABASE_ANON_KEY."
    : null

export const supabase = supabaseConfigError
  ? null
  : createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        // Recovery credentials belong to the isolated recovery client. Never
        // replace a dashboard login with credentials from a reset link.
        detectSessionInUrl: typeof window === "undefined" ||
          !["/reset-password", "/auth/google/callback"].includes(window.location.pathname.replace(/\/$/, "")),
      },
    })

export const PASSWORD_RECOVERY_STORAGE_KEY = "tips-password-recovery-v1"

export function createPasswordRecoveryClient() {
  if (supabaseConfigError || typeof window === "undefined") return null
  return createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      detectSessionInUrl: false,
      autoRefreshToken: false,
      storageKey: PASSWORD_RECOVERY_STORAGE_KEY,
      storage: window.sessionStorage,
    },
    global: {
      fetch: (input, init) => fetch(input, {
        ...init,
        signal: init?.signal
          ? AbortSignal.any([init.signal, AbortSignal.timeout(10_000)])
          : AbortSignal.timeout(10_000),
      }),
    },
  })
}

// Retain only the PKCE verifier across the same-tab redirect. Exchanged
// credentials stay in memory until the existing employee ID has been verified.
export function createGoogleLoginClient() {
  if (supabaseConfigError || typeof window === "undefined") return null
  const memory = new Map<string, string>()
  const storageKey = "tips-dashboard-google-oauth"
  const verifierKey = `${storageKey}-code-verifier`
  return createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      flowType: "pkce", storageKey, autoRefreshToken: false, detectSessionInUrl: false,
      storage: {
        getItem: (key) => key === verifierKey ? sessionStorage.getItem(key) : memory.get(key) ?? null,
        setItem: (key, value) => {
          if (key === verifierKey) sessionStorage.setItem(key, value)
          else memory.set(key, value)
        },
        removeItem: (key) => {
          if (key === verifierKey) sessionStorage.removeItem(key)
          else memory.delete(key)
        },
      },
    },
  })
}
