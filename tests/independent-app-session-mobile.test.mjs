import assert from "node:assert/strict"
import test from "node:test"
import { JSDOM } from "jsdom"
import { act, createElement, StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { loadNotificationComponent as load } from "./helpers/notification-component-loader.mjs"
import * as protocol from "../src/features/independent-app-session/protocol.mjs"

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const state = "s".repeat(43), challenge = "a".repeat(43), code = "c".repeat(43)
const callback = "https://retest.example.test/auth/dashboard/callback"
const mountedCallback = "https://tipsedu.co.kr/word-retest/auth/dashboard/callback"
async function fixture(t, { fragment, signedIn = true, mounted = false }) {
  const dom = new JSDOM('<div id="root"></div>', { url: (mounted ? "https://tipsedu.co.kr/word-retest/connect" : "https://dashboard.example.test/independent-app-session") + fragment })
  const calls = [], posts = []
  const saved = new Map()
  for (const [name, value] of Object.entries({ window: dom.window, document: dom.window.document, history: dom.window.history,
    fetch: async (url, args) => {
      calls.push({ url, body: JSON.parse(args.body), mode: args.redirect })
      return Response.json({ callback: mounted ? mountedCallback : callback, code })
    } })) {
    saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name))
    Object.defineProperty(globalThis, name, { configurable: true, value })
  }
  dom.window.HTMLFormElement.prototype.submit = function () {
    posts.push({ url: this.action, method: this.method, fields: Object.fromEntries(new dom.window.FormData(this)) })
  }
  const { BridgeClient } = load("src/app/independent-app-session/bridge-client.tsx", new Map([
    ["@/features/independent-app-session/protocol.mjs", protocol],
    ["@/lib/supabase", { supabase: { auth: { getSession: async () => ({ data: { session: signedIn ? { access_token: "synthetic" } : null } }) } } }],
  ]))
  const root = createRoot(dom.window.document.getElementById("root"))
  t.after(async () => {
    await act(async () => root.unmount())
    dom.window.close()
    for (const [name, descriptor] of saved) descriptor ? Object.defineProperty(globalThis, name, descriptor) : delete globalThis[name]
  })
  await act(async () => root.render(createElement(StrictMode, null, createElement(BridgeClient, { callbacks: { vocab: callback }, ...(mounted ? { mountedCallback } : {}) }))))
  await act(async () => new Promise(resolve => setTimeout(resolve, 12)))
  return { dom, calls, posts }
}
test("same-tab mobile flow works without an opener, consumes the fragment and submits once even in StrictMode", async t => {
  const f = await fixture(t, { fragment: "#retest-v1=" + state + "." + challenge })
  assert.equal(f.dom.window.opener, undefined)
  assert.equal(f.dom.window.location.hash, "")
  assert.deepEqual(f.calls, [{ url: "/api/independent-app-session/issue", body: { app: "vocab", challenge }, mode: "error" }])
  assert.deepEqual(f.posts, [{ url: callback, method: "post", fields: { code, state } }])
})
test("lost popup never waits forever; signed-out mobile offers an explicit sign-in and safe restart", async t => {
  const f = await fixture(t, { fragment: "#retest-v1=" + state + "." + challenge, signedIn: false })
  assert.equal(f.calls.length, 0); assert.equal(f.posts.length, 0)
  const a = [...f.dom.window.document.querySelectorAll("a")].map(x => x.href)
  assert.deepEqual(a, ["https://dashboard.example.test/sign-in", "https://retest.example.test/login"])
})
test("opening the old popup without an opener or state displays a safe restart rather than waiting", async t => {
  const f = await fixture(t, { fragment: "" })
  assert.equal(f.calls.length, 0); assert.equal(f.posts.length, 0)
  assert.match(f.dom.window.document.querySelector('[role="status"]').textContent, /대기 중인 로그인 요청이 없습니다/)
  assert.equal(f.dom.window.document.querySelector("a").href, "https://retest.example.test/login")
})

test("mounted bridge POSTs exactly to the academy mount and preserves the visible path before submission", async t => {
  const f = await fixture(t, { mounted: true, fragment: "#retest-mounted-v1=" + state + "." + challenge })
  assert.equal(f.dom.window.location.pathname, "/word-retest/connect")
  assert.equal(f.dom.window.location.hash, "")
  assert.deepEqual(f.calls, [{ url: "/api/independent-app-session/issue", body: { app: "vocab", challenge, callbackMode: "mounted" }, mode: "error" }])
  assert.deepEqual(f.posts, [{ url: mountedCallback, method: "post", fields: { code, state } }])
})
test("mounted bridge offers only a fixed, safe return when the shared account needs sign-in", async t => {
  const f = await fixture(t, { mounted: true, signedIn: false, fragment: "#retest-mounted-v1=" + state + "." + challenge })
  assert.equal(f.calls.length, 0); assert.equal(f.posts.length, 0)
  assert.deepEqual([...f.dom.window.document.querySelectorAll("a")].map(x => x.href),
    ["https://tipsedu.co.kr/sign-in?next=%2Fword-retest%2Flogin", "https://tipsedu.co.kr/word-retest/login"])
})
