import assert from "node:assert/strict"
import { after, before, test } from "node:test"
import { act, createElement } from "react"
import { JSDOM } from "jsdom"
import { loadNotificationComponent } from "./helpers/notification-component-loader.mjs"

let dom, createRoot, RegistrationApplicationHistoryAction
const previousGlobals = new Map()

before(async () => {
  dom = new JSDOM('<!doctype html><html><body></body></html>', { pretendToBeVisual: true })
  const globals = {
    ...Object.fromEntries([
      "window", "document", "navigator", "Node", "Element", "HTMLElement", "HTMLInputElement",
      "SVGElement", "NodeFilter", "Event", "CustomEvent", "MutationObserver",
    ].map((key) => [key, dom.window[key]])),
    getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
    requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
    cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
    IS_REACT_ACT_ENVIRONMENT: true,
  }
  for (const [key, value] of Object.entries(globals)) {
    previousGlobals.set(key, Object.getOwnPropertyDescriptor(globalThis, key))
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
  }
  // Load the actual Button, Popover, timeline, and Collapsible after installing
  // the DOM, so Radix uses its client effects. Only Supabase is replaced (null).
  ;({ createRoot } = await import("react-dom/client"))
  ;({ RegistrationApplicationHistoryAction } = loadNotificationComponent("src/features/tasks/registration-application-history-action.tsx"))
})

after(() => {
  dom?.window.close()
  for (const [key, descriptor] of previousGlobals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor)
    else delete globalThis[key]
  }
})

function detailFixture() {
  const event = (id, eventType, overrides) => ({
    id, eventType, trackId: "english", subject: "영어", payloadVersion: 2,
    actorId: "known-actor", actorKind: "user", metadata: {}, ...overrides,
  })
  return {
    tracks: [{ id: "english", subject: "영어" }],
    events: [
      event("created", "case_created", { occurredAt: "2026-09-09T03:00:00Z" }),
      event("assigned", "director_default_resolved", {
        actorKind: "system", systemSource: "registration_director_defaults", occurredAt: "2026-09-08T03:00:00Z",
      }),
      event("old-actor", "waiting_started", { actorKind: null, payloadVersion: 1, occurredAt: "invalid" }),
      event("migrated", "track_closed", { actorKind: "migration", occurredAt: null }),
      event("internal", "notification_delivery", { occurredAt: "2026-09-10T03:00:00Z", reason: "PRIVATE_PROVIDER_RECEIPT" }),
    ],
  }
}

async function flush(action) {
  await act(async () => { action?.() })
  await act(async () => {
    // Allow the committed Radix effects to install outside-pointer listeners
    // and complete deferred focus restoration before the next interaction.
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

async function mount(t, detail = detailFixture(), extra = {}) {
  const host = dom.window.document.createElement("div")
  dom.window.document.body.append(host)
  const root = createRoot(host)
  const original = structuredClone(detail)
  const fetch = t.mock.method(globalThis, "fetch", () => { assert.fail("history must not request or send data") })
  let submissions = 0
  await flush(() => root.render(createElement("form", {
    onSubmit(event) { event.preventDefault(); submissions++ },
  },
  createElement(RegistrationApplicationHistoryAction, { detail, ...extra, profiles: [{ id: "known-actor", label: "담당 직원" }] }),
  createElement("button", { type: "button", "data-outside": "" }, "다른 업무"))))
  t.after(async () => {
    await flush(() => root.unmount())
    host.remove()
    assert.equal(fetch.mock.callCount(), 0)
    assert.equal(submissions, 0, "opening and inspecting history must not submit the surrounding form")
    assert.deepEqual(detail, original, "history inspection must not change the case")
  })
  const document = dom.window.document
  return {
    document,
    trigger: host.querySelector('button[aria-label="자동 이력 보기"]'),
    outside: host.querySelector("[data-outside]"),
    timeline: () => document.querySelector('section[aria-label="등록 자동 이력"]'),
  }
}

test("automatic history opens one read-only timeline with honest actors and times, excluding provider events", async (t) => {
  const view = await mount(t)
  assert.ok(view.trigger)
  assert.equal(view.trigger.type, "button")
  assert.equal(view.timeline(), null)
  await flush(() => view.trigger.click())
  assert.equal(view.trigger.getAttribute("aria-expanded"), "true")
  assert.equal(view.document.querySelectorAll('section[aria-label="등록 자동 이력"]').length, 1)
  const timeline = view.timeline()
  const rows = [...timeline.querySelectorAll(":scope > ol > li")]
  assert.equal(rows.length, 4)
  const created = rows.find((row) => row.textContent.includes("등록 문의 생성"))
  assert.match(created.querySelector("p").textContent, /담당 직원 · 2026\. 09\. 09\./u)
  const assigned = rows.find((row) => row.textContent.includes("상담 책임자 자동 배정"))
  assert.match(assigned.querySelector("p").textContent, /시스템 · 상담 책임자 자동 배정/u)
  const unknown = rows.find((row) => row.textContent.includes("대기 시작"))
  assert.equal(unknown.querySelector("p").textContent, "알 수 없음 · 시간 확인 불가")
  const migrated = rows.find((row) => row.textContent.includes("등록 흐름 종료"))
  assert.equal(migrated.querySelector("p").textContent, "이전 시스템에서 이관 · 시간 확인 불가")
  assert.equal(timeline.querySelectorAll("input, textarea, select, a, [contenteditable]").length, 0)
  const details = [...timeline.querySelectorAll("button")]
  assert.deepEqual(details.map((button) => button.textContent), Array(4).fill("상세 보기"))
  const createdDetails = created.querySelector("button")
  await flush(() => createdDetails.click())
  assert.equal(createdDetails.textContent, "상세 닫기")
  assert.match(created.textContent, /표시할 세부 정보가 없습니다/u)
  assert.doesNotMatch(timeline.textContent, /PRIVATE_PROVIDER_RECEIPT|notification_delivery|known-actor/u)
})

test("Escape restores history-trigger focus while outside interaction keeps focus on the next action", async (t) => {
  const view = await mount(t)
  await flush(() => { view.trigger.focus(); view.trigger.click() })
  await flush(() => view.document.activeElement.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true })))
  assert.equal(view.timeline(), null)
  assert.equal(view.trigger.getAttribute("aria-expanded"), "false")
  assert.ok(view.document.activeElement === view.trigger, "Escape restores focus to the history trigger")
  await flush(() => view.trigger.click())
  await flush(() => {
    view.outside.dispatchEvent(new dom.window.MouseEvent("pointerdown", { bubbles: true, button: 0 }))
    view.outside.focus()
    view.outside.click()
  })
  assert.equal(view.timeline(), null)
  assert.ok(view.document.activeElement === view.outside, "outside interaction retains the chosen action's focus")
})

test("an empty case opens an explicit empty automatic history without edit or send controls", async (t) => {
  const view = await mount(t, { tracks: [], events: [] })
  await flush(() => view.trigger.click())
  assert.match(view.timeline().textContent, /아직 자동 이력이 없습니다/u)
  assert.equal(view.timeline().querySelectorAll("button, input, textarea, select, a").length, 0)
})

test("safe creation and legacy titles survive repeated details, Escape, and reopen without raw JSON", async (t) => {
  const detail = detailFixture()
  detail.events.push(
    { id: "case", eventType: "registration_case_created", payloadVersion: 1,
      actorId: "known-actor", actorKind: "user", occurredAt: "2026-10-09T01:02:03Z", metadata: {} },
    { id: "broken", eventType: "registration_case_created", payloadVersion: null,
      legacyText: '{"campus":"PRIVATE_BROKEN","actorId":', metadata: {} },
    { id: "future", eventType: "registration_case_created", payloadVersion: null,
      legacyText: '{"version":99,"campus":"PRIVATE_FUTURE"}', metadata: {} },
    { id: "prose", eventType: "track_closed", payloadVersion: null,
      legacyText: "보호자 요청으로 문의 종료", metadata: {} },
    { id: "null", eventType: "registration_case_created", payloadVersion: null,
      legacyText: null, metadata: {} },
  )
  const view = await mount(t, detail)
  for (let cycle = 0; cycle < 3; cycle++) {
    await flush(() => { view.trigger.focus(); view.trigger.click() })
    const timeline = view.timeline()
    assert.ok(timeline)
    assert.equal(view.document.querySelectorAll('section[aria-label="등록 자동 이력"]').length, 1)
    const rows = [...timeline.querySelectorAll(":scope > ol > li")]
    assert.equal(rows.length, 9)
    const created = rows.find(row => row.querySelector("p").textContent.includes("2026. 10. 09."))
    assert.equal(created.querySelector("span").textContent, "등록 문의 생성")
    assert.match(created.querySelector("p").textContent, /담당 직원 · 2026\. 10\. 09\./u)
    assert.match(timeline.textContent, /보호자 요청으로 문의 종료/u)
    assert.equal(rows.filter(row => row.querySelector("span").textContent === "등록 문의 생성").length, 5)
    for (const row of rows) await flush(() => row.querySelector("button").click())
    assert.doesNotMatch(timeline.textContent, /PRIVATE_|actorId|campus|version|\[object Object\]/u)
    await flush(() => view.document.activeElement.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true })))
    assert.equal(view.timeline(), null)
    assert.ok(view.document.activeElement === view.trigger)
  }
})

test("automatic history localizes exact timestamps in both summaries without inventing dates or changing manual text", async (t) => {
  const detail = detailFixture()
  detail.events.push({
    id: "summary-time", eventType: "track_closed", payloadVersion: null,
    legacyText: "이전 기록",
    reason: "시간 2026-10-29T16:00:00+00:00 → 2026-10-30T01:30:00+09:00. 미확인 2026-02-30T09:00:00Z / 2026-10-30T09:00:00. 코드 REF-2026-10-29T16:00:00Z",
    metadata: {},
  })
  const view = await mount(t, detail)
  await flush(() => view.trigger.click())
  const timeline = view.timeline()
  const row = [...timeline.querySelectorAll(":scope > ol > li")].find(item => item.textContent.includes("REF-"))
  assert.ok(row)
  const format = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  })
  const expected = `시간 ${format.format(new Date("2026-10-29T16:00:00Z"))} → ${format.format(new Date("2026-10-30T01:30:00+09:00"))}.`
  assert.ok(row.textContent.includes(expected), row.textContent)
  await flush(() => row.querySelector("button").click())
  assert.ok(row.textContent.includes("기록 요약: " + expected))
  assert.doesNotMatch(row.textContent, /시간 2026-10-29T16:00:00\+00:00/u)
  assert.match(row.textContent, /2026-02-30T09:00:00Z.*2026-10-30T09:00:00.*REF-2026-10-29T16:00:00Z/u)
  assert.match(timeline.textContent, /시각을 확인할 수 없는 기록은 아래/u)
  const rows = [...timeline.querySelectorAll(":scope > ol > li")]
  assert.ok(rows[0].textContent.includes("등록 문의 생성"), "dated records precede undated records")
})

test("the timeline sorts by the actual instant, keeping invalid and unknown times last", async (t) => {
  const detail = detailFixture()
  detail.events = [
    { id: "a", eventType: "case_created", actorKind: "user", actorId: "a", payloadVersion: 2,
      occurredAt: "2026-10-29T09:30:00+09:00", metadata: {} },
    { id: "b", eventType: "waiting_started", actorKind: "user", actorId: "b", payloadVersion: 2,
      occurredAt: "2026-10-29T01:00:00Z", metadata: {} },
    { id: "c", eventType: "track_closed", actorKind: "migration", payloadVersion: 2,
      occurredAt: "2026-12-40T00:00:00Z", metadata: {} },
  ]
  const view = await mount(t, detail)
  await flush(() => view.trigger.click())
  const rows = [...view.timeline().querySelectorAll(":scope > ol > li")]
  assert.equal(rows.length, 3)
  assert.match(rows[0].textContent, /대기 시작/u)
  assert.match(rows[1].textContent, /등록 문의 생성/u)
  assert.match(rows[2].textContent, /시간 확인 불가/u)
})

test("structured booking date changes do not assert a time without a valid date and offset", async (t) => {
  const detail = detailFixture()
  detail.events.push({
    id: "structured-uncertain", eventType: "track_closed", legacyText: "예약 변경 확인",
    metadata: {
      scheduledAt: "2026-02-30T09:00:00Z",
      appointmentChanges: [{eventType: "appointment_updated", metadata: {
        oldScheduledAt: "2026-10-30T09:00:00", scheduledAt: "2026-10-29T16:00:00Z",
      }}],
    },
  })
  const view = await mount(t, detail)
  await flush(() => view.trigger.click())
  const row = [...view.timeline().querySelectorAll(":scope > ol > li")].find(item => item.textContent.includes("예약 변경 확인"))
  assert.ok(row)
  await flush(() => row.querySelector("button").click())
  assert.match(row.textContent, /예약 시각: 시각 확인 불가 → 2026\. 10\. 30\./u)
  assert.match(row.textContent, /예약 시각: 시각 확인 불가/u)
  assert.doesNotMatch(row.textContent, /3\. 02\.|10\. 30\. 오전 09/u)
})

test("the clock alone loads automatic history, recovers from failure and ignores closed visits", async (t) => {
  const requests = []
  const view = await mount(t, { ...detailFixture(), task: {id: "case-a"}, historyDeferred: true, events: [] }, {
    viewerId: "viewer-a",
    loadHistory: input => new Promise((resolve, reject) => requests.push({ ...input, resolve, reject })),
  })
  assert.equal(requests.length, 0)
  const close = () => flush(() => view.document.activeElement.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true })))
  await flush(() => view.trigger.click())
  assert.equal(requests.length, 1)
  assert.equal(requests[0].taskId, "case-a")
  assert.equal(requests[0].viewerId, "viewer-a")
  assert.equal(view.timeline(), null)
  assert.match(view.document.querySelector('[role="status"]').textContent, /이력.*불러오는 중/u)
  await close()
  assert.ok(requests[0].signal.aborted)
  assert.equal(view.document.activeElement, view.trigger)
  await flush(() => view.trigger.click())
  await flush(() => requests[1].reject(new Error("PRIVATE_PROVIDER_RECEIPT")))
  const warning = view.document.querySelector('[role="alert"]')
  assert.ok(warning)
  assert.doesNotMatch(warning.textContent, /PRIVATE_PROVIDER_RECEIPT|아직 자동 이력이 없습니다/u)
  assert.equal(requests.length, 2)
  await flush(() => warning.querySelector("button").click())
  assert.equal(requests.length, 3)
  await flush(() => requests[2].resolve(detailFixture().events))
  await flush(() => requests[0].resolve([]))
  assert.equal(view.timeline().querySelectorAll(":scope > ol > li").length, 4)
  assert.doesNotMatch(view.timeline().textContent, /PRIVATE_PROVIDER_RECEIPT/u)
  await close()
  assert.equal(view.document.activeElement, view.trigger)
  await flush(() => view.trigger.click())
  assert.equal(requests.length, 4)
  await flush(() => requests[3].resolve([]))
  assert.match(view.timeline().textContent, /아직 자동 이력이 없습니다/u)
})
