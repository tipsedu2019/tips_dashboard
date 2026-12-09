"use client"

import { useEffect, useState } from "react"
import { parseBridgeMessage, parseTopLevelBridgeFragment } from "@/features/independent-app-session/protocol.mjs"
import { supabase } from "@/lib/supabase"

export function BridgeClient({ callbacks, mountedCallback }: { callbacks: Record<string, string>; mountedCallback?: string }) {
  const [notice, setNotice] = useState("직원 앱의 로그인 요청을 기다리고 있습니다.")
  const [retry, setRetry] = useState(false)
  const [signIn, setSignIn] = useState(false)
  const [mode, setMode] = useState<"mounted" | "legacy">("legacy")
  const appLogin = mode === "mounted" && mountedCallback ? new URL("/word-retest/login", mountedCallback).href :
    callbacks.vocab ? new URL("/login", callbacks.vocab).href : null
  useEffect(() => {
    const opener = window.opener
    const origins = new Set(Object.values(callbacks).map(value => new URL(value).origin))
    const controller = new AbortController()
    let handled = false
    let topLevelRequest = parseTopLevelBridgeFragment(window.location.hash, callbacks, mountedCallback)
    // Avoid losing a valid one-time handoff if React immediately remounts the effect.
    const fragment = window.location.hash
    async function issue(data: { app: string; challenge: string; state: string; callbackMode?: "mounted" }) {
      if (handled || controller.signal.aborted) return
      handled = true
      const isMounted = data.callbackMode === "mounted"
      const callback = isMounted ? mountedCallback : callbacks[data.app]
      if (!callback) return
      setMode(isMounted ? "mounted" : "legacy")
      setNotice("대시보드 직원 계정을 확인하고 있습니다.")
      try {
        // This browser value is only transport to our own origin. The API verifies it with getUser.
        const { data: auth } = (await supabase?.auth.getSession()) ?? { data: { session: null } }
        if (controller.signal.aborted) return
        if (!auth.session?.access_token) {
          setSignIn(true)
          setRetry(true)
          return setNotice("먼저 대시보드에 로그인한 뒤 재시험 앱에서 다시 연결해 주세요.")
        }
        const result = await fetch("/api/independent-app-session/issue", {
          method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${auth.session.access_token}` },
          body: JSON.stringify({ app: data.app, challenge: data.challenge, ...(isMounted ? { callbackMode: "mounted" } : {}) }), signal: controller.signal, redirect: "error", cache: "no-store",
        })
        if (!result.ok) throw new Error("independent_app_session_unavailable")
        const receipt = await result.json()
        if (receipt.callback !== callback || typeof receipt.code !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(receipt.code)) throw new Error("independent_app_session_unavailable")
        const form = document.createElement("form")
        form.method = "POST"
        form.action = callback
        for (const [name, value] of Object.entries({ code: receipt.code, state: data.state })) {
          const input = document.createElement("input")
          input.type = "hidden"
          input.name = name
          input.value = value
          form.append(input)
        }
        document.body.append(form)
        form.submit()
      } catch {
        if (!controller.signal.aborted) {
          setRetry(true)
          setNotice("직원 앱에 연결하지 못했습니다. 대시보드 로그인 상태를 확인하고 다시 시도해 주세요.")
        }
      }
    }
    if (topLevelRequest) {
      const start = setTimeout(() => {
        if (window.location.hash === fragment) history.replaceState(history.state, "", window.location.pathname)
        if (topLevelRequest) void issue(topLevelRequest)
        topLevelRequest = null
      }, 0)
      return () => { clearTimeout(start); controller.abort() }
    }
    if (!opener) {
      if (mountedCallback && window.location.pathname === "/word-retest/connect") setMode("mounted")
      setRetry(true)
      setNotice("대기 중인 로그인 요청이 없습니다. 재시험 앱에서 연결을 다시 시작해 주세요.")
      return () => controller.abort()
    }
    function onMessage(event: MessageEvent) {
      if (handled || event.source !== opener || !origins.has(event.origin)) return
      const data = parseBridgeMessage(event.data, event.origin, callbacks)
      if (data) void issue(data)
    }
    window.addEventListener("message", onMessage)
    for (const origin of origins) opener.postMessage({ type: "tips-independent-session-ready-v1" }, origin)
    return () => { controller.abort(); window.removeEventListener("message", onMessage) }
  }, [callbacks, mountedCallback])
  return <main className="mx-auto max-w-lg p-8">
    <h1 className="text-xl font-semibold">TIPS 직원 앱 연결</h1>
    <p role="status" className="mt-3">{notice}</p>
    {retry && <div className="mt-4 flex flex-wrap gap-4">
      {signIn && <a className="underline" href={mode === "mounted" ? "/sign-in?next=%2Fword-retest%2Flogin" : "/sign-in"}>대시보드 로그인</a>}
      {appLogin && <a className="underline" href={appLogin}>재시험 앱에서 다시 연결</a>}
    </div>}
  </main>
}
