"use client"

import { useEffect, useRef } from "react"
import { getAuthReturnPath } from "@/lib/auth-return-path"
import { completeGoogleStaffLogin, googleLoginEnabled, takeGoogleReturn } from "@/lib/google-staff-login"
import { createGoogleLoginClient, supabase } from "@/lib/supabase"

export default function GoogleLoginCallback() {
  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    const params = new URLSearchParams(window.location.search)
    // Remove the authorization code before any further page navigation.
    window.history.replaceState(null, "", window.location.pathname)
    let next = getAuthReturnPath(null)
    const reject = (reason: "cancelled" | "staff" | "oauth") => {
      window.location.replace("/sign-in?" + new URLSearchParams({ google: reason, next }))
    }
    void (async () => {
      if (!googleLoginEnabled) return window.location.replace("/sign-in")
      const pending = takeGoogleReturn(window.sessionStorage)
      if (!pending) return reject("oauth")
      next = getAuthReturnPath(pending)
      if (params.get("error") === "access_denied") return reject("cancelled")
      const code = params.get("code")
      if (!code || params.has("error") || params.has("error_code")) return reject("oauth")
      const oauth = createGoogleLoginClient()
      if (!oauth || !supabase) return reject("oauth")
      const error = await completeGoogleStaffLogin(oauth, supabase, code)
      if (error) return reject(error)
      window.location.replace(next)
    })().catch(() => reject("oauth"))
  }, [])

  return <main className="mx-auto max-w-sm px-6 py-20">
    <p role="status">Google 로그인과 직원 권한을 확인하고 있어요.</p>
  </main>
}
