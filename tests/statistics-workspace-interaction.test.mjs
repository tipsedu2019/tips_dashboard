import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { createRequire } from "node:module"
import test from "node:test"
import vm from "node:vm"

import { JSDOM } from "jsdom"
import { act, createElement, useSyncExternalStore, useState } from "react"
import { createRoot } from "react-dom/client"
import ts from "typescript"

const require = createRequire(import.meta.url)
const root = new URL("../", import.meta.url)

globalThis.IS_REACT_ACT_ENVIRONMENT = true

async function loadTypeScript(url, localModules = new Map()) {
  const source = await readFile(url, "utf8")
  const output = ts.transpileModule(source, {
    compilerOptions: {
      esModuleInterop: true,
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: url.pathname,
  }).outputText
  const runtimeModule = { exports: {} }
  const runtimeRequire = (specifier) => {
    if (specifier === "react" || specifier === "react/jsx-runtime") return require(specifier)
    if (localModules.has(specifier)) return localModules.get(specifier)
    return require(specifier)
  }
  const factory = vm.runInThisContext(`(function(require, module, exports) {${output}\n})`, {
    filename: url.pathname,
  })
  factory(runtimeRequire, runtimeModule, runtimeModule.exports)
  return runtimeModule.exports
}

function installDom() {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", {
    pretendToBeVisual: true,
    url: "https://example.test/admin/statistics",
  })
  const globals = {
    window: dom.window,
    document: dom.window.document,
    navigator: dom.window.navigator,
    HTMLElement: dom.window.HTMLElement,
    Element: dom.window.Element,
    Node: dom.window.Node,
    NodeFilter: dom.window.NodeFilter,
    Event: dom.window.Event,
    CustomEvent: dom.window.CustomEvent,
    MutationObserver: dom.window.MutationObserver,
    getComputedStyle: dom.window.getComputedStyle,
  }
  for (const [key, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, key, { configurable: true, value })
  }
  globalThis.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window)
  globalThis.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window)
  return dom
}

async function loadUiModules() {
  const utils = await loadTypeScript(new URL("src/lib/utils.ts", root))
  const common = new Map([["@/lib/utils", utils]])
  const [button, card, tabs, skeleton] = await Promise.all([
    loadTypeScript(new URL("src/components/ui/button.tsx", root), common),
    loadTypeScript(new URL("src/components/ui/card.tsx", root), common),
    loadTypeScript(new URL("src/components/ui/tabs.tsx", root), common),
    loadTypeScript(new URL("src/components/ui/skeleton.tsx", root), common),
  ])
  return { button, card, tabs, skeleton }
}

function summary(count) {
  return {
    uniqueRegisteredStudentCount: count,
    uniqueWaitlistStudentCount: 0,
    registeredEnrollmentCount: count,
    activeClassesCount: 1,
    weeklyHoursLabel: "1시간",
  }
}

function studentsData(count) {
  return {
    summary: summary(count),
    studentBreakdowns: { byGrade: [], bySchool: [] },
    classGroups: { byGrade: [], byTeacher: [], byClassroom: [] },
  }
}

function createSnapshotHook() {
  const calls = []
  const responses = new Map([
    ["overview", { data: { summary: summary(4) } }],
    ["students_classes:all:all", { loading: true, data: studentsData(99) }],
    ["students_classes:english:all", { loading: true, data: studentsData(98) }],
    ["students_classes:english:high", { error: "학생 통계를 불러오지 못했습니다.", data: studentsData(97) }],
    ["schedule_conflicts:90", { loading: true, data: { teacherConflicts: [{ id: "stale" }] } }],
    ["schedule_conflicts:180", { error: "일정 통계를 불러오지 못했습니다." }],
    ["textbooks:90", { data: { activeTitles: 9, progressSessions: {} } }],
    ["textbooks:30", { loading: true, data: { activeTitles: 96, progressSessions: {} } }],
  ])

  function useStatisticsSnapshot(input) {
    const [fallbackRange, setRange] = useState(90)
    const range = input.rangeQuery ? Number(input.rangeQuery) : fallbackRange
    const key = input.tab === "students_classes"
      ? `${input.tab}:${input.subject}:${input.division}`
      : input.tab === "schedule_conflicts" || input.tab === "textbooks"
        ? `${input.tab}:${range}`
        : input.tab
    calls.push({ ...input, range })
    const response = responses.get(key) ?? { data: {} }
    return {
      snapshot: response.accepted || (!response.loading && !response.error) ? { data: response.data } : null,
      data: response.data ?? null,
      loading: response.loading ?? false,
      error: response.error ?? null,
      generatedAt: response.accepted ? "2026-09-15T00:00:00.000Z" : null,
      expiresAt: null,
      cacheStatus: null,
      range,
      setRange,
      refresh: () => undefined,
    }
  }

  return { calls, responses, useStatisticsSnapshot }
}

async function loadWorkspace(snapshotHook, useActualDrilldown = false) {
  const { button, card, tabs } = await loadUiModules()
  const routeState = await import("../src/features/dashboard/statistics-route-state.ts")
  const navigation = await import("../src/lib/guarded-navigation.ts")
  // Model Next's native-history integration so focus and active-panel behavior stay real.
  for (const method of ["pushState", "replaceState"]) {
    const original = window.history[method].bind(window.history)
    window.history[method] = (...args) => { original(...args); window.dispatchEvent(new window.Event("routechange")) }
  }
  const next = { useSearchParams: () => new URLSearchParams(useSyncExternalStore(
    callback => { window.addEventListener("routechange", callback); window.addEventListener("popstate", callback); return () => { window.removeEventListener("routechange", callback); window.removeEventListener("popstate", callback) } },
    () => window.location.search,
  )) }
  const presentation = await import("../src/features/dashboard/statistics-presentation.ts")
  const statisticsContract = await import("../src/features/dashboard/statistics-contract.ts")
  const conflict = {
    ConflictWarning({ metrics }) {
      const source = metrics.conflictSources.schedule
      return source.status === "error"
        ? createElement("div", { role: "alert" }, `일정 충돌 ${metrics.conflictRows.length}건`, source.error)
        : createElement("div", { "data-conflict-status": source.status })
    },
  }
  const drilldown = useActualDrilldown ? await loadTypeScript(new URL("src/features/dashboard/statistics-drilldown.tsx", root), new Map([
    ["@/components/ui/button", button],
    ["@/providers/auth-provider", { useAuth: () => ({ session: { access_token: "fixture-token" } }) }],
  ])) : { StatisticsDrilldown: ({ trigger, input, label }) => createElement("button", { "data-drilldown": JSON.stringify(input), "aria-label": label }, trigger ?? label) }
  return loadTypeScript(
    new URL("src/features/dashboard/statistics-workspace.tsx", root),
    new Map([
      ["next/navigation", next],
      ["@/lib/guarded-navigation", navigation],
      ["@/features/dashboard/statistics-route-state", routeState],
      ["@/components/ui/button", button],
      ["@/components/ui/card", card],
      ["@/components/ui/tabs", tabs],
      ["@/app/admin/dashboard/components/section-cards", conflict],
      ["@/features/dashboard/statistics-contract", statisticsContract],
      ["@/features/dashboard/statistics-presentation", presentation],
      ["@/features/dashboard/statistics-drilldown", drilldown],
      ["@/features/dashboard/use-statistics-snapshot", { useStatisticsSnapshot: snapshotHook }],
    ]),
  )
}

function tab(container, name) {
  return [...container.querySelectorAll("[role=tab]")].find((item) => item.textContent === name)
}

async function press(target, key) {
  await act(async () => {
    target.dispatchEvent(new window.KeyboardEvent("keydown", { bubbles: true, key }))
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

async function click(target) {
  await act(async () => {
    target.dispatchEvent(new window.MouseEvent("mousedown", {
      bubbles: true,
      button: 0,
      ctrlKey: false,
    }))
    target.focus()
    target.dispatchEvent(new window.MouseEvent("mouseup", { bubbles: true, button: 0 }))
    target.dispatchEvent(new window.MouseEvent("click", { bubbles: true, button: 0 }))
  })
}

async function focus(target) {
  await act(async () => target.focus())
}

function assertActivePanelLinkage(container, activeTab) {
  const panelId = activeTab.getAttribute("aria-controls")
  assert.ok(panelId)
  const panel = document.getElementById(panelId)
  assert.ok(panel)
  assert.equal(panel.getAttribute("role"), "tabpanel")
  assert.equal(panel.getAttribute("aria-labelledby"), activeTab.id)
}

test("Radix tabs use manual keyboard activation, linked panels, and mount only the active request", async (t) => {
  const dom = installDom()
  t.after(() => dom.window.close())
  const snapshot = createSnapshotHook()
  const { StatisticsWorkspace } = await loadWorkspace(snapshot.useStatisticsSnapshot)
  const container = document.createElement("div")
  document.body.append(container)
  const reactRoot = createRoot(container)
  await act(async () => reactRoot.render(createElement(StatisticsWorkspace)))

  const overview = tab(container, "운영 요약")
  const students = tab(container, "학생·수업")
  const schedule = tab(container, "일정 충돌")
  const textbooks = tab(container, "교재")
  assert.equal(container.querySelectorAll("[role=tab]").length, 4)
  assert.equal(overview.getAttribute("aria-selected"), "true")
  await focus(overview)
  assert.equal(overview.tabIndex, 0)
  assert.ok([students, schedule, textbooks].every((item) => item.tabIndex === -1))
  assertActivePanelLinkage(container, overview)
  assert.deepEqual(new Set(snapshot.calls.map((call) => call.tab)), new Set(["overview"]))

  await press(overview, "ArrowRight")
  assert.equal(document.activeElement, students)
  assert.equal(students.tabIndex, 0)
  assert.equal(overview.tabIndex, -1)
  await press(students, "End")
  assert.equal(document.activeElement, textbooks)
  await press(textbooks, "Home")
  assert.equal(document.activeElement, overview)
  await press(overview, "ArrowLeft")
  assert.equal(document.activeElement, textbooks)
  assert.equal(overview.getAttribute("aria-selected"), "true")
  assert.deepEqual(new Set(snapshot.calls.map((call) => call.tab)), new Set(["overview"]))

  await press(textbooks, "Enter")
  assert.equal(textbooks.getAttribute("aria-selected"), "true")
  assertActivePanelLinkage(container, textbooks)
  assert.deepEqual(new Set(snapshot.calls.map((call) => call.tab)), new Set(["overview", "textbooks"]))

  await focus(schedule)
  await press(schedule, " ")
  assert.equal(schedule.getAttribute("aria-selected"), "true")
  assertActivePanelLinkage(container, schedule)
  assert.deepEqual(new Set(snapshot.calls.map((call) => call.tab)), new Set(["overview", "textbooks", "schedule_conflicts"]))

  await click(students)
  assert.equal(students.getAttribute("aria-selected"), "true")
  assertActivePanelLinkage(container, students)
  assert.deepEqual(
    new Set(snapshot.calls.map((call) => call.tab)),
    new Set(["overview", "textbooks", "schedule_conflicts", "students_classes"]),
  )

  await act(async () => reactRoot.unmount())
})

test("student filters remain selected and focused through initial loading, refresh, and error", async (t) => {
  const dom = installDom()
  t.after(() => dom.window.close())
  const snapshot = createSnapshotHook()
  const { StatisticsWorkspace } = await loadWorkspace(snapshot.useStatisticsSnapshot)
  const container = document.createElement("div")
  document.body.append(container)
  const reactRoot = createRoot(container)
  await act(async () => reactRoot.render(createElement(StatisticsWorkspace)))
  await click(tab(container, "학생·수업"))

  const subjectControls = container.querySelector("[role=group][aria-label='과목']")
  const divisionControls = container.querySelector("[role=group][aria-label='부서']")
  assert.ok(subjectControls)
  assert.ok(divisionControls)
  assert.equal(subjectControls.querySelector("button[aria-pressed=true]")?.textContent, "전체")
  assert.match(container.querySelector("[role=status]")?.textContent ?? "", /통계를 불러오는 중/)
  assert.equal(container.querySelector("[role=region][aria-label='통계 결과']")?.getAttribute("aria-busy"), "true")
  assert.doesNotMatch(container.textContent, /99명/)

  snapshot.responses.set("students_classes:all:all", { data: studentsData(11) })
  await act(async () => reactRoot.render(createElement(StatisticsWorkspace)))
  assert.match(container.textContent, /11명/)
  assert.equal(container.querySelector("[role=region][aria-label='통계 결과']")?.getAttribute("aria-busy"), "false")

  const english = [...subjectControls.querySelectorAll("button")].find((button) => button.textContent === "영어")
  await focus(english)
  await click(english)
  assert.equal(document.activeElement, english)
  assert.equal(english.getAttribute("aria-pressed"), "true")
  assert.match(container.querySelector("[role=status]")?.textContent ?? "", /통계를 불러오는 중/)
  assert.equal(container.querySelector("[role=region][aria-label='통계 결과']")?.getAttribute("aria-busy"), "true")
  assert.doesNotMatch(container.textContent, /(?:11|98)명/)

  snapshot.responses.set("students_classes:english:all", { data: studentsData(7) })
  await act(async () => reactRoot.render(createElement(StatisticsWorkspace)))
  assert.equal(document.activeElement, english)
  assert.match(container.textContent, /7명/)

  const high = [...divisionControls.querySelectorAll("button")].find((button) => button.textContent === "고등부")
  await focus(high)
  await click(high)
  assert.equal(document.activeElement, high)
  assert.equal(high.getAttribute("aria-pressed"), "true")
  assert.equal(english.getAttribute("aria-pressed"), "true")
  assert.match(container.querySelector("[role=alert]")?.textContent ?? "", /학생 통계를 불러오지 못했습니다/)
  assert.equal(container.querySelector("[role=region][aria-label='통계 결과']")?.getAttribute("aria-busy"), "false")
  assert.doesNotMatch(container.textContent, /(?:7|97)명/)

  await click(tab(container, "운영 요약"))
  await click(tab(container, "학생·수업"))
  assert.equal(
    container.querySelector("[role=group][aria-label='과목'] button[aria-pressed=true]")?.textContent,
    "전체",
  )

  await act(async () => reactRoot.unmount())
})

test("schedule and textbook ranges remain operable and focused while their result state changes", async (t) => {
  const dom = installDom()
  t.after(() => dom.window.close())
  const snapshot = createSnapshotHook()
  const { StatisticsWorkspace } = await loadWorkspace(snapshot.useStatisticsSnapshot)
  const container = document.createElement("div")
  document.body.append(container)
  const reactRoot = createRoot(container)
  await act(async () => reactRoot.render(createElement(StatisticsWorkspace)))

  await click(tab(container, "일정 충돌"))
  const scheduleControls = container.querySelector("[role=group][aria-label='일정 기간']")
  assert.ok(scheduleControls)
  assert.equal(scheduleControls.querySelector("button[aria-pressed=true]")?.textContent, "앞으로 90일")
  assert.equal(container.querySelector("[data-conflict-status]"), null)
  const schedule180 = [...scheduleControls.querySelectorAll("button")]
    .find((button) => button.textContent === "앞으로 180일")
  await focus(schedule180)
  await click(schedule180)
  assert.equal(document.activeElement, schedule180)
  assert.equal(schedule180.getAttribute("aria-pressed"), "true")
  assert.match(container.querySelector("[role=alert]")?.textContent ?? "", /일정 통계를 불러오지 못했습니다/)

  await click(tab(container, "교재"))
  const textbookControls = container.querySelector("[role=group][aria-label='교재 기간']")
  assert.ok(textbookControls)
  const textbook30 = [...textbookControls.querySelectorAll("button")]
    .find((button) => button.textContent === "30일")
  await focus(textbook30)
  await click(textbook30)
  assert.equal(document.activeElement, textbook30)
  assert.equal(textbook30.getAttribute("aria-pressed"), "true")
  assert.match(container.querySelector("[role=status]")?.textContent ?? "", /통계를 불러오는 중/)
  assert.doesNotMatch(container.textContent, /(?:9|96)건/)

  snapshot.responses.set("textbooks:30", {
    error: "교재 통계를 불러오지 못했습니다.",
    data: { activeTitles: 95, progressSessions: {} },
  })
  await act(async () => reactRoot.render(createElement(StatisticsWorkspace)))
  assert.equal(document.activeElement, textbook30)
  assert.equal(textbook30.getAttribute("aria-pressed"), "true")
  assert.match(container.querySelector("[role=alert]")?.textContent ?? "", /교재 통계를 불러오지 못했습니다/)
  assert.doesNotMatch(container.textContent, /95건/)

  await act(async () => reactRoot.unmount())
})

 test("same-key refresh and refresh failure retain accepted content and timestamp", async (t) => {
  const dom = installDom()
  t.after(() => dom.window.close())
  const snapshot = createSnapshotHook()
  const { StatisticsWorkspace } = await loadWorkspace(snapshot.useStatisticsSnapshot)
  const container = document.createElement("div")
  document.body.append(container)
  const reactRoot = createRoot(container)
  await act(async () => reactRoot.render(createElement(StatisticsWorkspace)))
  for (const response of [
    { loading: true, accepted: true, data: { summary: summary(42) } },
    { error: "통계를 불러오지 못했습니다.", accepted: true, data: { summary: summary(42) } },
  ]) {
    snapshot.responses.set("overview", response)
    await act(async () => reactRoot.render(createElement(StatisticsWorkspace)))
    assert.match(container.textContent, /42명/)
    assert.match(container.textContent, /26\. 9\. 15/)
    assert.equal(container.querySelector('[aria-label="통계 결과"]').getAttribute("aria-busy"), String(Boolean(response.loading)))
    if (response.error) assert.match(container.querySelector('[role="alert"]').textContent, /갱신 실패.*이전 통계/)
    else assert.match(container.querySelector('[role="status"]').textContent, /갱신하는 중/)
  }
  await act(async () => reactRoot.unmount())
})

test("distribution shows top eight of fifty schools with exact keys, readable totals and expansion", async (t) => {
  const dom = installDom()
  t.after(() => dom.window.close())
  const snapshot = createSnapshotHook()
  const data = studentsData(42)
  data.studentBreakdowns.bySchool = Array.from({ length: 50 }, (_, i) => ({ key: `server-school-${i}`, label: `아주긴학교이름서로다른학교${i}`, studentCount: 50 - i, enrollmentCount: 60 - i }))
  snapshot.responses.set("students_classes:all:all", { data })
  const { StatisticsWorkspace } = await loadWorkspace(snapshot.useStatisticsSnapshot)
  const container = document.createElement("div")
  document.body.append(container)
  const reactRoot = createRoot(container)
  await act(async () => reactRoot.render(createElement(StatisticsWorkspace)))
  await click(tab(container, "학생·수업"))
  assert.match(container.textContent, /전체 50개 학교/)
  assert.equal(container.querySelectorAll('[data-drilldown]').length, 8)
  assert.equal(JSON.parse(container.querySelector('[data-drilldown]').dataset.drilldown).key, "server-school-0")
  assert.match(container.querySelector('[aria-label="핵심 운영 지표"]').textContent, /수강 등록42건/)
  await click([...container.querySelectorAll('button')].find(button => button.textContent === "모두 보기 (50개 학교)"))
  assert.equal(container.querySelectorAll('[data-drilldown]').length, 50)
  assert.equal(container.querySelectorAll('[style="width: 100%;"]').length, 1)
  await act(async () => reactRoot.unmount())
})

test("deep links, filter replace, tab push and browser history restore only the active tab", async (t) => {
  const dom = installDom()
  t.after(() => dom.window.close())
  window.history.replaceState(null, "", "/admin/statistics?tab=students_classes&subject=english&division=high")
  const snapshot = createSnapshotHook()
  const { StatisticsWorkspace } = await loadWorkspace(snapshot.useStatisticsSnapshot)
  const container = document.createElement("div")
  document.body.append(container)
  const reactRoot = createRoot(container)
  await act(async () => reactRoot.render(createElement(StatisticsWorkspace)))
  assert.equal(tab(container, "학생·수업").getAttribute("aria-selected"), "true")
  assert.deepEqual(new Set(snapshot.calls.map(call => call.tab)), new Set(["students_classes"]))
  const length = window.history.length
  const math = [...container.querySelectorAll('[aria-label="과목"] button')].find(button => button.textContent === "수학")
  await click(math)
  assert.equal(window.history.length, length)
  assert.equal(window.location.search, "?tab=students_classes&subject=math&division=high")
  assert.equal(document.activeElement, math)
  await click(tab(container, "교재"))
  assert.equal(window.history.length, length + 1)
  assert.equal(window.location.search, "?tab=textbooks")
  await act(async () => { window.history.back(); await new Promise(resolve => setTimeout(resolve, 30)) })
  assert.equal(tab(container, "학생·수업").getAttribute("aria-selected"), "true")
  assert.equal(container.querySelector('[aria-label="과목"] [aria-pressed="true"]').textContent, "수학")
  assert.equal(container.querySelector('[aria-label="부서"] [aria-pressed="true"]').textContent, "고등부")
  await act(async () => { window.history.forward(); await new Promise(resolve => setTimeout(resolve, 30)) })
  assert.equal(tab(container, "교재").getAttribute("aria-selected"), "true")
  await act(async () => reactRoot.unmount())
})

test("real distribution buttons expose the displayed count and unit in their accessible names", async (t) => {
  const dom = installDom()
  t.after(() => dom.window.close())
  const snapshot = createSnapshotHook()
  const data = studentsData(1200)
  data.studentBreakdowns.byGrade = [{ key: "grade-id", label: "고1", studentCount: 0, enrollmentCount: 0 }]
  data.studentBreakdowns.bySchool = [{ key: "school-id", label: "합성학교", studentCount: 1200, enrollmentCount: 1300 }]
  data.classGroups.byGrade = [{ key: "class-grade-id", label: "고1", classCount: 12, studentCount: 1200, weeklyHoursLabel: "24시간" }]
  snapshot.responses.set("students_classes:all:all", { data })
  const { StatisticsWorkspace } = await loadWorkspace(snapshot.useStatisticsSnapshot, true)
  const container = document.createElement("div")
  document.body.append(container)
  const reactRoot = createRoot(container)
  await act(async () => reactRoot.render(createElement(StatisticsWorkspace)))
  await click(tab(container, "학생·수업"))
  for (const [accessibleName, visibleValue] of [
    ["고1 0명 · 학생 명단 보기", "0명"],
    ["합성학교 1,200명 · 학생 명단 보기", "1,200명"],
    ["고1 12개 · 수업 목록 보기", "12개"],
  ]) {
    const button = [...container.querySelectorAll("button")].find(item => item.getAttribute("aria-label") === accessibleName)
    assert.ok(button, `Missing accessible name: ${accessibleName}`)
    assert.ok(button.textContent.includes(visibleValue))
  }
  await act(async () => reactRoot.unmount())
})

test("drilldown collapses without losing focus or refetching and retries only the failed next page", async (t) => {
  const dom = installDom()
  t.after(() => dom.window.close())
  const { button } = await loadUiModules()
  const { StatisticsDrilldown } = await loadTypeScript(new URL("src/features/dashboard/statistics-drilldown.tsx", root), new Map([
    ["@/components/ui/button", button],
    ["@/providers/auth-provider", { useAuth: () => ({ user: { id: "synthetic-user" }, role: "admin", session: { access_token: "fixture-token" } }) }],
  ]))
  const originalFetch = globalThis.fetch
  const pending = []
  globalThis.fetch = (_url, options) => new Promise(resolve => pending.push({ resolve, options }))
  t.after(() => { globalThis.fetch = originalFetch })
  const container = document.createElement("div")
  document.body.append(container)
  const reactRoot = createRoot(container)
  t.after(() => act(async () => reactRoot.unmount()))
  const input = { kind: "student-roster", subject: "english", division: "all", axis: "school", key: "school-a", parentKey: "" }
  await act(async () => reactRoot.render(createElement(StatisticsDrilldown, { input, label: "합성 학교 31명" })))
  const trigger = container.querySelector('[aria-expanded]')
  await click(trigger)
  assert.equal(document.activeElement, trigger)
  assert.equal(trigger.getAttribute('aria-expanded'), 'true')
  assert.equal(pending.length, 1)
  assert.equal(pending[0].options.method, 'POST')
  assert.equal(pending[0].options.headers.Authorization, 'Bearer fixture-token')
  await act(async () => pending[0].resolve(new Response(JSON.stringify({ ok: true, data: { rows: [{ id: 'student-1', name: '합성 학생1' }], nextCursor: { sortValue: '합성 학생1', id: 'student-1' }, hasMore: true } }))))
  await click(trigger)
  assert.equal(trigger.getAttribute('aria-expanded'), 'false')
  assert.equal(document.activeElement, trigger)
  assert.ok(container.querySelector('[role=list]').closest('[hidden]'))
  await click(trigger)
  assert.equal(pending.length, 1, 'accepted roster reopens without another request')
  assert.match(container.querySelector('[role=list]').textContent, /합성 학생1/)
  await click([...container.querySelectorAll('button')].find(node => node.textContent === '다음 30명 더 보기'))
  assert.equal(JSON.parse(pending[1].options.body).cursorId, 'student-1')
  await act(async () => pending[1].resolve(new Response('{}', { status: 500 })))
  assert.match(container.querySelector('[role=list]').textContent, /합성 학생1/)
  assert.match(container.querySelector('[role=alert]').textContent, /불러오지 못했습니다/)
  await click([...container.querySelectorAll('button')].find(node => node.textContent === '다시 시도'))
  assert.equal(JSON.parse(pending[2].options.body).cursorId, 'student-1')
  await act(async () => pending[2].resolve(new Response(JSON.stringify({ ok: true, data: { rows: [{ id: 'student-1', name: '합성 학생1' }, { id: 'student-2', name: '합성 학생2' }], nextCursor: null, hasMore: false } }))))
  assert.equal(container.querySelectorAll('[role=listitem]').length, 2)
  assert.match(container.textContent, /총 2명 · 모두 표시했습니다/)
  await act(async () => reactRoot.render(createElement(StatisticsDrilldown, { input: { ...input, subject: 'math' }, label: "합성 학교 수학" })))
  assert.equal(container.querySelector('[role=list]'), null, 'query change does not expose previous roster')
  await click(container.querySelector('[aria-expanded]'))
  await act(async () => reactRoot.render(createElement(StatisticsDrilldown, { input: { ...input, subject: 'science' }, label: "합성 학교 과학" })))
  assert.equal(pending[3].options.signal.aborted, true, 'obsolete pending request canceled')
  await click(container.querySelector('[aria-expanded]'))
  await act(async () => pending[4].resolve(new Response(JSON.stringify({ ok: true, data: { rows: [], nextCursor: null, hasMore: false } }))))
  assert.match(container.textContent, /해당하는 학생이 없습니다/)
  assert.doesNotMatch(container.textContent, /마지막 항목/)
  await act(async () => reactRoot.render(createElement(StatisticsDrilldown, {
    input: { kind: 'class-group', subject: 'english', division: 'all', axis: 'grade', key: '중3' },
    label: '중3 수업',
    renderRow: row => createElement(StatisticsDrilldown, { input: { kind: 'class-roster', classId: row.id }, label: `${row.name} 학생` }),
  })))
  const groupTrigger = container.querySelector('[aria-expanded]')
  await click(groupTrigger)
  await act(async () => pending[5].resolve(new Response(JSON.stringify({ ok: true, data: { rows: [{ id: 'class-1', name: '합성 수업' }], nextCursor: null, hasMore: false } }))))
  const rosterTrigger = container.querySelector('[aria-label="합성 수업 학생"]')
  await click(rosterTrigger)
  await act(async () => pending[6].resolve(new Response(JSON.stringify({ ok: true, data: { rows: [{ id: 'student-1', name: '합성 수강생' }], nextCursor: null, hasMore: false } }))))
  await click(groupTrigger)
  assert.ok(rosterTrigger.closest('[hidden]'))
  await click(groupTrigger)
  assert.equal(rosterTrigger.isConnected, true, 'outer collapse preserves the real nested roster instance')
  assert.equal(rosterTrigger.getAttribute('aria-expanded'), 'true')
  assert.match(container.textContent, /합성 수강생/)
  await click(rosterTrigger)
  await click(rosterTrigger)
  assert.equal(pending.length, 7, 'neither level of the accepted group/roster tree refetches on reopen')
})

const emptySchedule = {
  asOf: "2026-11-30T12:00:00Z", examCoverage: "complete",
  teacherConflicts: [], classroomConflicts: [], examConflicts: [],
}

const warningResponse = (schedule = emptySchedule) => Response.json({
  ok: true, coverage: { dated: "complete" }, warnings: [], nextCursor: null, schedule,
})

async function loadCombinedWarning(snapshotHook, actor) {
  const { button, card } = await loadUiModules()
  const workspace = await loadWorkspace(snapshotHook)
  return (await loadTypeScript(new URL("src/features/dashboard/current-dated-conflict-warnings.tsx", root),
    new Map([
      ["@/components/ui/button", button],
      ["@/components/ui/card", card],
      ["@/features/dashboard/statistics-workspace", workspace],
      ["@/providers/auth-provider", { useAuth: actor }],
    ]))).CurrentDatedConflictWarnings
}

const authFixture = (id, token = id) => ({
  user: { id }, role: "admin", session: { access_token: token, user: { id } },
})

test("the standalone warning uses a single combined fetch, not the legacy range or a browser RPC", async (t) => {
  const dom = installDom()
  t.after(() => dom.window.close())
  const snapshot = createSnapshotHook()
  const Workspace = await loadCombinedWarning(snapshot.useStatisticsSnapshot, () => authFixture("fixture", "fixture-token"))
  const calls = [], original = globalThis.fetch
  t.after(() => { globalThis.fetch = original })
  globalThis.fetch = async (url, options) => {
    calls.push([url, options.headers.Authorization])
    return warningResponse()
  }
  const container = document.createElement("div")
  document.body.append(container)
  const reactRoot = createRoot(container)
  await act(async () => reactRoot.render(createElement(Workspace)))
  assert.deepEqual(snapshot.calls, [])
  assert.deepEqual(calls, [["/api/dashboard/current-conflicts", "Bearer fixture-token"]])
  assert.equal(container.querySelector("[role=tablist]"), null)
  assert.equal(container.querySelector('[aria-label="일정 기간"]'), null)
  assert.match(container.textContent, /정규 시간표 · 오늘/)
  await act(async () => reactRoot.unmount())
})

test("late combined responses never cross a change of signed-in actor", async (t) => {
  const dom = installDom()
  t.after(() => dom.window.close())
  const snapshot = createSnapshotHook()
  let actor = "a"
  const pending = new Map(), original = globalThis.fetch
  t.after(() => { globalThis.fetch = original })
  globalThis.fetch = (_, { headers, signal }) => new Promise(resolve => pending.set(headers.Authorization, { resolve, signal }))
  const Workspace = await loadCombinedWarning(snapshot.useStatisticsSnapshot, () => authFixture(actor))
  const container = document.createElement("div")
  document.body.append(container)
  const reactRoot = createRoot(container)
  await act(async () => reactRoot.render(createElement(Workspace)))
  actor = "b"
  await act(async () => reactRoot.render(createElement(Workspace)))
  const prior = pending.get("Bearer a"), current = pending.get("Bearer b")
  assert.equal(prior.signal.aborted, true)
  assert.equal(current.signal.aborted, false)
  await act(async () => current.resolve(warningResponse({ ...emptySchedule, examCoverage: "partial" })))
  await act(async () => prior.resolve(new Response("", { status: 503 })))
  assert.doesNotMatch(container.textContent, /불러오지 못했습니다/)
  assert.match(container.textContent, /정규 시간표 · 오늘/)
  assert.match(container.textContent, /오늘 시험 충돌 일부를 확인하지 못했습니다/)
  assert.deepEqual(snapshot.calls, [])
  await act(async () => reactRoot.unmount())
})

test("dated conflicts show partial coverage, preserve rows across pages and retry errors without saying clear", async (t) => {
  const dom = installDom()
  t.after(() => dom.window.close())
  const snapshot = createSnapshotHook()
  const CurrentDatedConflictWarnings = await loadCombinedWarning(snapshot.useStatisticsSnapshot,
    () => authFixture("fixture", "fixture-token"))
  const calls = []
  const fixture = {
    key: "fixture-key", date: "2050-01-02", type: "classroom", resourceLabel: "합성 강의실",
    classNames: ["합성 수업 A", "합성 수업 B"], startMinute: 600, endMinute: 615,
  }
  const responses = [
    Response.json({ ok: true, coverage: { dated: "partial" }, warnings: [fixture], nextCursor: "opaque.test", schedule: emptySchedule }),
    Response.json({ ok: true, coverage: { dated: "complete" }, warnings: [fixture], nextCursor: null, schedule: null }),
    new Response("", { status: 503 }),
    Response.json({ ok: true, coverage: { dated: "partial" }, warnings: [], nextCursor: null, schedule: emptySchedule }),
  ]
  const original = globalThis.fetch
  t.after(() => { globalThis.fetch = original })
  globalThis.fetch = async (url, options) => {
    calls.push([url, options.headers.Authorization])
    return responses.shift()
  }
  const container = document.createElement("div")
  document.body.append(container)
  const reactRoot = createRoot(container)
  await act(async () => reactRoot.render(createElement(CurrentDatedConflictWarnings)))
  assert.match(container.textContent, /결과가 아직 일부/)
  assert.match(container.textContent, /10:00–10:15 · 합성 강의실/)
  await click([...container.querySelectorAll("button")].find(element => element.textContent === "이후 일정 확인"))
  assert.equal(container.querySelectorAll("li").length, 1)
  assert.match(container.textContent, /정규 시간표 · 오늘/)
  assert.deepEqual(calls.slice(0, 2), [
    ["/api/dashboard/current-conflicts", "Bearer fixture-token"],
    ["/api/dashboard/current-conflicts?cursor=opaque.test", "Bearer fixture-token"],
  ])
  await click([...container.querySelectorAll("button")].find(element => element.textContent === "새로고침"))
  assert.match(container.querySelector('[aria-label="날짜별 충돌"] [role="alert"]').textContent, /확인하지 못했습니다/)
  await click([...container.querySelectorAll("button")].find(element => element.textContent === "다시 확인"))
  assert.match(container.textContent, /결과가 아직 일부/)
  assert.doesNotMatch(container.textContent, /충돌 없음|합성 수업 A/)
  await act(async () => reactRoot.unmount())
})

test("refresh retains same-scope warning snapshots, but a role change hides both immediately", async (t) => {
  const dom = installDom()
  t.after(() => dom.window.close())
  const snapshot = createSnapshotHook()
  let role = "admin"
  const Workspace = await loadCombinedWarning(snapshot.useStatisticsSnapshot,
    () => ({ ...authFixture("fixture"), role }))
  const pending = [], original = globalThis.fetch
  t.after(() => { globalThis.fetch = original })
  globalThis.fetch = (_, { signal }) => new Promise(resolve => pending.push({ resolve, signal }))
  const fixture = {
    key: "prior-warning", date: "2050-01-02", type: "classroom", resourceLabel: "이전 강의실",
    classNames: ["이전 수업 A", "이전 수업 B"], startMinute: 600, endMinute: 615,
  }
  const container = document.createElement("div")
  document.body.append(container)
  const reactRoot = createRoot(container)
  await act(async () => reactRoot.render(createElement(Workspace)))
  await act(async () => pending[0].resolve(Response.json({
    ok: true, coverage: { dated: "complete" }, warnings: [fixture], nextCursor: "old-page", schedule: emptySchedule,
  })))
  const dated = () => container.querySelector('[aria-label="날짜별 충돌"]')
  const schedule = () => container.querySelector('[aria-label="충돌 경고 결과"]')
  const timestamp = () => container.textContent.match(/마지막 갱신[^새]+/)?.[0]
  const priorTimestamp = timestamp()
  assert.ok(priorTimestamp)
  await click(dated().querySelector("button"))
  assert.equal(pending.length, 2)
  assert.match(dated().textContent, /이전 강의실/)
  assert.equal(dated().getAttribute("aria-busy"), "true")
  assert.match(schedule().textContent, /정규 시간표 · 오늘/)
  assert.equal(timestamp(), priorTimestamp)
  assert.doesNotMatch(dated().textContent, /이후 일정 확인/)
  await act(async () => pending[1].resolve(new Response("", { status: 503 })))
  assert.match(dated().querySelector('[role="alert"]').textContent, /이전 결과/)
  assert.match(dated().textContent, /이전 강의실/)
  assert.match(schedule().querySelector('[role="alert"]').textContent, /이전 충돌 경고/)
  assert.equal(timestamp(), priorTimestamp)
  role = "director"
  await act(async () => reactRoot.render(createElement(Workspace)))
  assert.doesNotMatch(dated().textContent, /이전 강의실|이전 결과/)
  assert.doesNotMatch(schedule().textContent, /정규 시간표 · 오늘/)
  assert.equal(pending.length, 3)
  await act(async () => pending[2].resolve(warningResponse()))
  assert.match(schedule().textContent, /정규 시간표 · 오늘/)
  assert.doesNotMatch(dated().textContent, /이전 강의실/)
  await act(async () => reactRoot.unmount())
})

test("401 or 403 clears both snapshots in the unchanged client scope", async (t) => {
  const dom = installDom()
  t.after(() => dom.window.close())
  const snapshot = createSnapshotHook()
  const Workspace = await loadCombinedWarning(snapshot.useStatisticsSnapshot, () => authFixture("admin"))
  const original = globalThis.fetch
  t.after(() => { globalThis.fetch = original })
  const opened = () => Response.json({
    ok: true, coverage: { dated: "complete" }, nextCursor: "fixture-page", schedule: emptySchedule,
    warnings: [{ key: "hide-warning", date: "2050-01-02", type: "classroom", resourceLabel: "이전 경고",
      classNames: ["합성 A", "합성 B"], startMinute: 600, endMinute: 615 }],
  })
  const results = [opened(), new Response("", { status: 403 }), opened(), new Response("", { status: 401 })]
  globalThis.fetch = async () => results.shift()
  const container = document.createElement("div")
  document.body.append(container)
  const reactRoot = createRoot(container)
  await act(async () => reactRoot.render(createElement(Workspace)))
  const button = (label) => [...container.querySelectorAll("button")].find(el => el.textContent === label)
  const noPrior = () => {
    assert.doesNotMatch(container.textContent, /이전 경고|정규 시간표 · 오늘|충돌 없음|일정 충돌 0건/)
    assert.match(container.textContent, /날짜별 충돌을 확인하지 못했습니다/)
  }
  assert.match(container.textContent, /이전 경고/)
  await click(button("이후 일정 확인"))
  noPrior()
  await click(button("다시 확인"))
  assert.match(container.textContent, /이전 경고/)
  await click(button("새로고침"))
  noPrior()
  await act(async () => reactRoot.unmount())
})
