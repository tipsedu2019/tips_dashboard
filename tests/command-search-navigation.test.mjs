import assert from "node:assert/strict"
import test from "node:test"
import { JSDOM } from "jsdom"
import * as React from "react"
import { loadNotificationComponent } from "./helpers/notification-component-loader.mjs"

async function setup(t, { dirty = true, detail = true, skipAutoFocusNotification = false,
  auth = { canManageAll: true, canEditCurriculumPlanning: true, canUseAssistantOperations: false },
} = {}) {
  const dom = new JSDOM('<div id="root"></div>', { url: "https://test.invalid/admin/students?selected=student-1" })
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  for (const key of ["HTMLElement", "Element", "MutationObserver", "CustomEvent", "Event", "Node", "NodeFilter", "HTMLInputElement", "KeyboardEvent"])
    globalThis[key] = dom.window[key]
  globalThis.getComputedStyle = window.getComputedStyle
  globalThis.requestAnimationFrame = window.requestAnimationFrame = callback => window.setTimeout(callback, 0)
  globalThis.cancelAnimationFrame = window.cancelAnimationFrame = window.clearTimeout
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
  window.HTMLElement.prototype.scrollIntoView = () => {}
  window.HTMLElement.prototype.getClientRects = function () { return this.hidden || this.style.display === "none" ? [] : [{ width: 32, height: 32 }] }
  window.navigation = Object.assign(new window.EventTarget(), { traverseTo: () => ({ committed: Promise.resolve(), finished: Promise.resolve() }) })
  if (skipAutoFocusNotification) {
    // Radix can skip this notification when an auto-focused child is already active.
    const dispatch = window.HTMLElement.prototype.dispatchEvent
    window.HTMLElement.prototype.dispatchEvent = function (event) {
      return event.type === "focusScope.autoFocusOnMount" ? true : dispatch.call(this, event)
    }
  }
  const { createRoot } = await import("react-dom/client")
  const calls = [], prefetches = [], confirmationOrigins = []
  const router = { push: path => calls.push(path), prefetch: path => prefetches.push(path) }
  const boundaries = new Map([
    ["next/navigation", { usePathname: () => "/admin/students", useRouter: () => router }],
    ["next/link", ({ children, ...props }) => React.createElement("a", props, children)],
    ["@/providers/auth-provider", { useAuth: () => auth }],
    ["@/components/mode-toggle", { ModeToggle: () => null }],
    ["@/hooks/use-mobile", { useIsMobile: () => false }],
  ])
  // Isolate the unrelated sidebar toggle; keep the real header/search/dialog/guard.
  boundaries.set("@/components/ui/sidebar", { SidebarTrigger: props => React.createElement("button", { ...props, type: "button" }, "메뉴") })
  const { SiteHeader: Header } = loadNotificationComponent("src/components/site-header.tsx", boundaries)
  const { Dialog, DialogContent, DialogTitle, DialogDescription } = loadNotificationComponent("src/components/ui/dialog.tsx", boundaries)
  const { useUnsavedNavigationGuard } = loadNotificationComponent("src/hooks/use-unsaved-navigation-guard.ts", boundaries)
  const h = React.createElement
  // The inline editor remains reachable from the clickable header search.
  function Harness() {
    const [confirmOpen, setConfirmOpen] = React.useState(false)
    const guard = useUnsavedNavigationGuard({ enabled: dirty, navigate: router.push, onConfirmRequest: () => {
      confirmationOrigins.push({ quickSearchExists: Boolean(document.querySelector('[data-testid="admin-quick-search-dialog"]')), active: document.activeElement?.getAttribute("aria-label") })
      setConfirmOpen(true)
    } })
    return h(React.Fragment, null,
      h(Header),
      detail ? h("section", { "data-testid": "editor" },
        h("input", { "aria-label": "학생 초안", defaultValue: "미저장 초안" })) : null,
      h(Dialog, { open: confirmOpen, onOpenChange: setConfirmOpen }, h(DialogContent, { layer: "nested", "data-testid": "confirm", onCloseAutoFocus: event => { event.preventDefault(); document.querySelector('[aria-label="학생 초안"]')?.focus() } },
        h(DialogTitle, null, "변경사항을 버릴까요?"), h(DialogDescription, null, "저장되지 않았습니다."),
        h("button", { onClick: () => { guard.cancelNavigation(); setConfirmOpen(false) } }, "계속 편집"),
        h("button", { onClick: () => { setConfirmOpen(false); guard.confirmNavigation() } }, "변경사항 버리기"))))
  }
  const root = createRoot(document.getElementById("root"))
  const settle = () => React.act(async () => { await new Promise(resolve => setTimeout(resolve, 25)) })
  await React.act(async () => root.render(h(Harness)))
  await settle()
  t.after(async () => { await React.act(async () => root.unmount()); await settle(); dom.window.close() })
  const key = async (value, extra = {}) => { await React.act(async () => document.activeElement.dispatchEvent(new window.KeyboardEvent("keydown", { key: value, bubbles: true, cancelable: true, ...extra }))); await settle() }
  const open = async () => {
    const trigger = document.querySelector('[data-testid="admin-quick-search-trigger"]')
    await React.act(async () => { trigger.focus(); trigger.click() })
    await settle()
    assert.ok(document.querySelector('[data-testid="admin-quick-search-dialog"]'))
    assert.ok(document.activeElement.matches('[cmdk-input]'))
  }
  const select = async (path, keyboard = false) => {
    const item = document.querySelector(`[data-testid="admin-quick-search-item-${path}"]`)
    assert.ok(item)
    if (keyboard) { await React.act(async () => item.dispatchEvent(new window.MouseEvent("pointermove", { bubbles: true }))); await key("Enter") }
    else { await React.act(async () => item.click()); await settle() }
  }
  const button = async name => { const el = [...document.querySelectorAll('[data-testid="confirm"] button')].find(b => b.textContent === name); assert.ok(el); await React.act(async () => el.click()); await settle() }
  const search = async value => {
    const input = document.querySelector('[cmdk-input]')
    assert.ok(input)
    await React.act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(input, value)
      input.dispatchEvent(new window.Event("input", { bubbles: true }))
    })
    await settle()
  }
  const visibleItems = () => [...document.querySelectorAll('[cmdk-item]')].filter(item => !item.closest('[hidden]'))
  const visibleHeadings = () => [...document.querySelectorAll('[cmdk-group-heading]')].filter(item => !item.closest('[hidden]')).map(item => item.textContent)
  return { open, key, select, button, search, visibleItems, visibleHeadings, calls, prefetches, confirmationOrigins, settle }
}

test("header search opens by click while global hotkeys preserve normal input", async t => {
  const p = await setup(t)
  const input = document.querySelector('[aria-label="학생 초안"]')
  for (const modifier of ["ctrlKey", "metaKey"]) {
    const event = new window.KeyboardEvent("keydown", { key: "k", [modifier]: true, bubbles: true, cancelable: true })
    await React.act(async () => { input.focus(); input.dispatchEvent(event) })
    await p.settle()
    assert.equal(event.defaultPrevented, false)
    assert.equal(document.querySelector('[data-testid="admin-quick-search-dialog"]'), null)
    assert.ok(document.activeElement === input)
  }
  assert.equal(document.querySelector("header kbd"), null)
  await p.open()
})

for (const keyboard of [false, true]) test(`quick search ${keyboard ? "keyboard" : "pointer"} intent closes its scope before dirty confirmation`, async t => {
  const p = await setup(t); await p.open(); await p.select("admin-classes", keyboard)
  assert.deepEqual(p.calls, [])
  assert.deepEqual(p.confirmationOrigins, [{ quickSearchExists: false, active: "빠른 이동 열기" }])
  assert.ok(document.querySelector('[data-testid="confirm"]').contains(document.activeElement))
  await p.button("계속 편집")
  assert.equal(document.querySelector('[aria-label="학생 초안"]').value, "미저장 초안")
  assert.ok(document.activeElement.matches('[aria-label="학생 초안"]'))
  await p.open(); await p.select("admin-classes", keyboard); await p.button("변경사항 버리기")
  assert.deepEqual(p.calls, ["/admin/classes"])
})

test("current quick search path only closes and restores its button", async t => {
  const p = await setup(t); await p.open(); await p.select("admin-students")
  assert.deepEqual(p.calls, []); assert.deepEqual(p.confirmationOrigins, [])
  assert.ok(document.activeElement.matches('[data-testid="admin-quick-search-trigger"]'))
  assert.equal(window.location.search, "?selected=student-1")
})

test("clean quick search navigates once after closing and preserves selective prefetch", async t => {
  const p = await setup(t, { dirty: false }); await p.open()
  const item = document.querySelector('[data-testid="admin-quick-search-item-admin-classes"]')
  await React.act(async () => item.dispatchEvent(new window.MouseEvent("pointerover", { bubbles: true })))
  await React.act(async () => item.dispatchEvent(new window.MouseEvent("pointerover", { bubbles: true })))
  await p.select("admin-classes")
  assert.deepEqual(p.calls, ["/admin/classes"]); assert.deepEqual(p.confirmationOrigins, [])
  assert.deepEqual(p.prefetches, ["/admin/classes"])
  assert.equal(document.querySelector('[data-testid="admin-quick-search-dialog"]'), null)
})

test("quick search Escape restores the real opening button", async t => {
  const p = await setup(t, { dirty: false, detail: false })
  const trigger = document.querySelector('[data-testid="admin-quick-search-trigger"]')
  await React.act(async () => { trigger.focus(); trigger.click() }); await p.settle()
  await p.key("Escape"); assert.ok(document.activeElement === trigger)
  await p.open(); await p.key("Escape"); assert.ok(document.activeElement === trigger)
  assert.deepEqual(p.calls, [])
})

test("reopening quick search resets selection even without the optional auto-focus notification", async t => {
  const p = await setup(t, { dirty: false, skipAutoFocusNotification: true })
  for (let index = 0; index < 3; index += 1) { await p.open(); await p.select("admin-classes") }
  assert.deepEqual(p.calls, ["/admin/classes", "/admin/classes", "/admin/classes"])
})

test("filtered quick search uses group names without unrelated total counts", async t => {
  const p = await setup(t, { dirty: false })
  await p.open()
  const initialIds = p.visibleItems().map(item => item.id).sort()
  assert.ok(initialIds.length > 1)

  await p.search("충돌 경고")
  assert.deepEqual(p.visibleItems().map(item => item.getAttribute("data-testid")), ["admin-quick-search-item-admin-statistics"])
  assert.deepEqual(p.visibleHeadings(), ["관리"])

  await p.search("zzzz-not-a-menu")
  assert.equal(p.visibleItems().length, 0)
  assert.deepEqual(p.visibleHeadings(), [])
  assert.equal(document.querySelector('[cmdk-empty]')?.textContent, "일치하는 메뉴가 없습니다.")

  await p.search("수업")
  assert.ok(p.visibleItems().length > 1)
  assert.ok(p.visibleItems().some(item => item.getAttribute("data-testid") === "admin-quick-search-item-admin-classes"))
  assert.ok(p.visibleHeadings().every(heading => !/\d+개/.test(heading)))

  await p.search("")
  assert.deepEqual(p.visibleItems().map(item => item.id).sort(), initialIds)
  assert.equal(document.querySelector('[cmdk-empty]'), null)
  await p.search("충돌 경고")
  await p.key("Enter")
  assert.deepEqual(p.calls, ["/admin/statistics"])
  assert.equal(document.querySelector('[data-testid="admin-quick-search-dialog"]'), null)
})

test("filtered quick search Escape restores its opener and dirty navigation keeps the draft", async t => {
  const p = await setup(t)
  await p.open()
  await p.search("충돌 경고")
  await p.key("Escape")
  assert.ok(document.activeElement.matches('[data-testid="admin-quick-search-trigger"]'))
  assert.deepEqual(p.calls, [])
  await p.open()
  await p.search("충돌 경고")
  await p.key("Enter")
  assert.deepEqual(p.calls, [])
  assert.deepEqual(p.confirmationOrigins, [{ quickSearchExists: false, active: "빠른 이동 열기" }])
  await p.button("계속 편집")
  assert.equal(document.querySelector('[aria-label="학생 초안"]').value, "미저장 초안")
  assert.ok(document.activeElement.matches('[aria-label="학생 초안"]'))
})

for (const assistant of [false, true]) test(`filtered quick search preserves ${assistant ? "assistant" : "teacher"} menu boundaries`, async t => {
  const p = await setup(t, { dirty: false, auth: {
    canManageAll: false, canReadOperations: !assistant, canUseAssistantOperations: assistant, isAdmin: false,
  } })
  await p.open()
  const itemIds = p.visibleItems().map(item => item.getAttribute("data-testid"))
  assert.ok(itemIds.includes("admin-quick-search-item-admin-word-retests"))
  assert.ok(!itemIds.some(id => /admin-settings|admin-statistics|admin-public-content/.test(id)))
  if (assistant) assert.deepEqual(itemIds, ["admin-quick-search-item-admin-word-retests"])
  else assert.ok(itemIds.includes("admin-quick-search-item-admin-curriculum"))
  await p.search("충돌 경고")
  assert.equal(p.visibleItems().length, 0)
  assert.equal(document.querySelector('[cmdk-empty]')?.textContent, "일치하는 메뉴가 없습니다.")
  await p.search("재시험")
  assert.deepEqual(p.visibleItems().map(item => item.getAttribute("data-testid")), ["admin-quick-search-item-admin-word-retests"])
  assert.deepEqual(p.visibleHeadings(), ["영어"])
})
