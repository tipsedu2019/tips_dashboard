import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"
import { createNotificationComponentLoader } from "./helpers/notification-component-loader.mjs"
import { clickTab } from "./helpers/tab-interactions.mjs"
import {
  id, mountRegistrationList, mountRegistrationPageHook, scopedPageReads, scopedRegistrationRow,
} from "./helpers/registration-list-harness.mjs"

const load = createNotificationComponentLoader()
const { assertOpsTaskPageFilters } = load("src/features/tasks/ops-task-service.ts")
const stages = {
  inquiry: "inquiry", level_test_requested: "level_test_requested", level_test_completed: "level_test_completed",
  consultation_requested: "consultation_requested", consultation_completed: "consultation_completed",
  waiting_opening: "waiting_new_class", waiting_current_class: "waiting_current_class",
  observation_requested: "observation_requested", observation_completed: "observation_completed",
  enrollment: "enrollment_requested", payment: "payment_in_progress",
  registered: "registered", not_registered: "not_registered", inquiry_only: "inquiry_only",
}
const history = view => ["registered", "not_registered", "inquiry_only", "completed"].includes(view)
const owners = [
  ["english-1", "강부희"], ["english-2", "김민경"], ["english-3", "정보영"],
  ["math-1", "강정은"], ["math-2", "양소윤"], ["science-1", "김법균"],
]
const base = view => ({ taskType: "registration", search: "", statuses: [], view, consultationOwnerId: null })
const filters = (view, owner = "mine", subject = "영어") => ({ ...base(view), registrationScope: { subject, owner } })
const stats = page => page.requests.filter(r => r.name === "get_ops_task_list_stats_v2")
const button = text => [...document.querySelectorAll("button")].find(b => b.textContent.trim() === text)
const finish = (read, rows, total = rows.length) => act(async () => read.resolve({ data: {
  page: read.args.p_page, pageSize: read.args.p_page_size, rows,
  ...(history(read.args.p_filters.view) ? { totalCount: null, hasNextPage: false } : { totalCount: total }),
} }))

test("only the strict optional registration scope extends the five-key numbered contract", () => {
  for (const view of [...Object.keys(stages), "level_test", "waiting", "observation", "completed"]) {
    assert.doesNotThrow(() => assertOpsTaskPageFilters(base(view)))
    assert.doesNotThrow(() => assertOpsTaskPageFilters({ ...base(view), consultationOwnerId: id(800) }))
    for (const owner of ["all", "mine", ...owners.map(([key]) => key)]) {
      assert.doesNotThrow(() => assertOpsTaskPageFilters(filters(view, owner, "all")))
    }
  }
  const valid = filters("inquiry", "english-1")
  const invalid = patch => assert.throws(() => assertOpsTaskPageFilters({ ...valid, ...patch }), /ops_task_filters_invalid/)
  for (const registrationScope of [
    null, undefined, false, "all", [], {}, { subject: "영어" }, { owner: "mine" }, { subject: null, owner: "mine" },
    { subject: "영어", owner: null }, { subject: "수학", owner: "science-1" }, { subject: "all", owner: id(800) },
    { subject: "영어", owner: "english-4" }, { subject: "영어", owner: "mine", extra: 1 }, { subject: ["영어"], owner: "mine" },
    { subject: "all", owner: ["all"] }, { subject: "국어", owner: "all" },
  ]) invalid({ registrationScope })
  for (const patch of [{ subject: "영어" }, { consultationOwnerId: id(800) }, { statuses: [null] }, { view: null }]) invalid(patch)
})

test("the cursor reader rejects a numbered scope before any transport or legacy fallback", async () => {
  const calls = []
  const { loadOpsTaskPage } = load("src/features/tasks/ops-task-service.ts", new Map([
    ["@/lib/supabase", { supabase: { rpc: name => calls.push(name) } }],
  ]))
  await assert.rejects(() => loadOpsTaskPage({
    filters: filters("inquiry"), viewerId: id(800), limit: 30,
  }), /ops_task_filters_invalid/)
  assert.deepEqual(calls, [])
})

test("the real list keeps one page per owner and stage, reuses existing labels and never counts history", async t => {
  const catalogs = { profiles: [], classes: [], textbooks: [], teacher_catalogs: [], academic_schools: [] }
  const page = await mountRegistrationList(t, { catalogs })
  assert.deepEqual([...document.querySelectorAll("[data-registration-view-tab]")].map(tab => tab.dataset.registrationViewTab), Object.keys(stages))
  assert.equal(scopedPageReads(page).length, 1)
  for (const [owner, label] of owners) {
    const before = scopedPageReads(page).length
    const control = button(label)
    assert.ok(control, label)
    await act(async () => { control.focus(); control.click() })
    assert.equal(control.getAttribute("aria-pressed"), "true")
    assert.ok(document.activeElement === control)
    assert.equal(scopedPageReads(page).length, before + 1)
    assert.deepEqual(scopedPageReads(page).at(-1).args.p_filters, filters("inquiry", owner, "all"))
    assert.deepEqual(stats(page).at(-1).args.p_filters, filters("inquiry", owner, "all"))
    assert.equal(stats(page).length, before + 1)
    assert.equal(window.location.href.includes(id(800)), false)
  }
  assert.deepEqual(page.tables, [])
  assert.ok(!page.requests.some(r => r.name === "read_operational_common_v1" && r.args.p_operation === "options"))
  await act(async () => button("과학").click())
  for (const [view, status] of Object.entries(stages)) {
    const readsBefore = scopedPageReads(page).length
    const statsBefore = stats(page).length
    if (view !== "inquiry") await act(async () => clickTab(document.querySelector('[data-registration-view-tab="' + view + '"]')))
    assert.equal(scopedPageReads(page).length - readsBefore, Number(view !== "inquiry"), view)
    assert.equal(stats(page).length - statsBefore, Number(view !== "inquiry" && !history(view)), view)
    const read = scopedPageReads(page).at(-1)
    assert.deepEqual(read.args.p_filters, filters(view, "science-1", "과학"))
    assert.equal(read.args.p_page, 1)
    assert.equal(button("김법균").getAttribute("aria-pressed"), "true")
    assert.equal(button("임현준"), undefined)
    const row = scopedRegistrationRow(1, status, true)
    row.registrationTracks[0].subject = "과학"
    await finish(read, [row])
    for (const mirror of ["desktop", "mobile"]) {
      const visible = document.querySelectorAll('[data-testid="registration-case-' + mirror + '-list"] [data-registration-case-row]')
      assert.equal(visible.length, 1, view)
      assert.match(visible[0].textContent, /합성 담당 1/)
      assert.doesNotMatch(visible[0].textContent, /수학/)
    }
    assert.doesNotMatch(document.body.textContent, /목록을 불러오지 못했습니다/)
    if (history(view)) assert.doesNotMatch(document.body.textContent, /1건 ·/)
  }
  // No active page references a class or book. Only the independent completed tab reads classes.
  const expectedReads = ["classes"]
  assert.deepEqual(page.classReads, [])
  assert.deepEqual(page.bookReads, [])
  assert.deepEqual(page.tables, expectedReads)
  const beforeChange = scopedPageReads(page).length
  await act(async () => button("전체 담당").click())
  await act(async () => button("김법균").click())
  assert.equal(scopedPageReads(page).length, beforeChange + 2)
  assert.deepEqual(page.tables, expectedReads)
  await act(async () => button("달력").click())
  assert.equal(document.querySelector('[aria-label="등록 과목"]'), null)
  assert.equal(document.querySelector('[aria-label="상담 목록 범위"], [aria-label="등록 담당자"]'), null)
  const params = new URLSearchParams(window.location.search)
  assert.equal(params.has("owner") || params.has("subject"), false)
  await act(async () => button("목록").click())
  assert.equal(button("김법균").getAttribute("aria-pressed"), "true")
  await act(async () => button("수학").click())
  assert.equal(button("김법균"), undefined)
  assert.equal(button("전체 담당").getAttribute("aria-pressed"), "true")
  assert.deepEqual(scopedPageReads(page).at(-1).args.p_filters, filters("inquiry_only", "all", "수학"))
})

for (const view of ["registered", "not_registered", "inquiry_only", "completed"]) {
  test(view + " initial load and changes never request totals, including from the workspace", async t => {
    const page = await mountRegistrationList(t, { search: "?flow=" + view + "&owner=english-1" })
    assert.equal(stats(page).length, 0)
    assert.equal(scopedPageReads(page).length, 1)
    assert.deepEqual(scopedPageReads(page)[0].args.p_filters, filters(view, "english-1", "all"))
    await act(async () => button("내 담당").click())
    await finish(scopedPageReads(page)[1], [])
    assert.equal(stats(page).length, 0)
    assert.equal(scopedPageReads(page).length, 2)
  })
}

for (const view of ["inquiry", "registered"]) for (const count of [21, 201, 2001]) {
  test(view + " requests one filtered window with the only match at " + count, async t => {
    const page = await mountRegistrationPageHook(t, { filters: filters(view) })
    const reads = scopedPageReads(page)
    assert.equal(reads.length, 1)
    assert.equal(stats(page).length, Number(!history(view)))
    const read = reads[0]
    assert.equal(read.args.p_page, 1)
    assert.equal(read.args.p_page_size, 10)
    assert.deepEqual(read.args.p_filters, filters(view))
    if (!history(view)) assert.deepEqual(stats(page)[0].args.p_filters, read.args.p_filters)
    // Simulate only the transport boundary. The SQL suite also creates the
    // 2,001 physical rows and exercises both installed V2 entry points.
    const scope = read.args.p_filters.registrationScope
    const rows = Array.from({ length: count }, (_, i) => scopedRegistrationRow(i + 1, view, i + 1 === count))
      .filter(row => row.registrationTracks.some(track =>
        track.workflowStatus === read.args.p_filters.view && track.subject === scope.subject
        && scope.owner === "mine" && track.directorProfileId === id(800)))
    assert.equal(rows.length, 1)
    await finish(read, rows.slice(0, read.args.p_page_size), rows.length)
    if (!history(view)) {
      await act(async () => stats(page)[0].resolve({ data: { total: 1, byView: { inquiry: count } } }))
      assert.equal(page.state.registrationStats.total, 1)
      assert.equal(page.state.registrationStats.byView.inquiry, count)
    }
    assert.equal(page.state.loading, false)
    assert.deepEqual(page.state.rows.map(row => row.id), [id(count)])
    assert.equal(page.state.totalCount, history(view) ? null : 1)
    assert.equal(scopedPageReads(page).length, 1)
    assert.equal(page.requests.length, history(view) ? 1 : 2)
    assert.deepEqual(page.tables, [])
  })
}

test("teacher list stages use only restricted DTOs, including waiting, enrollment and history labels", async t => {
  const page = await mountRegistrationList(t, { viewerRole: "teacher", search: "?flow=inquiry&owner=math-1" })
  for (const [view, status] of Object.entries(stages)) {
    if (view !== "inquiry") await act(async () => clickTab(document.querySelector('[data-registration-view-tab="' + view + '"]')))
    const row = scopedRegistrationRow(5, status, true)
    row.registrationTracks.reverse()
    for (const track of row.registrationTracks) track.observationSummaryVisible = false
    row.className = "공통 수업명"
    const read = scopedPageReads(page).at(-1)
    assert.deepEqual(read.args.p_filters, filters(view, "math-1", "all"))
    await finish(read, [row])
    assert.deepEqual(page.tables, [], view)
    assert.equal(page.requests.some(r => r.args?.p_operation === "options"), false)
    assert.equal(document.querySelectorAll('[data-testid="registration-case-desktop-list"] [data-registration-case-row]').length, 1)
    if (view === "registered" || view === "enrollment") assert.match(document.body.textContent, /공통 수업명/)
  }
  assert.equal(scopedPageReads(page).length, 14)
  assert.equal(stats(page).length, 11)
})

test("the teacher route preserves the selected sibling and requests no raw owner directory", async t => {
  const page = await mountRegistrationList(t, { viewerRole: "teacher", search: "?flow=inquiry&owner=math-1" })
  const [read] = scopedPageReads(page)
  assert.deepEqual(read.args.p_filters, filters("inquiry", "math-1", "all"))
  const row = scopedRegistrationRow(5, "inquiry", true)
  row.registrationTracks.reverse()
  for (const track of row.registrationTracks) track.observationSummaryVisible = false
  await finish(read, [row])
  assert.deepEqual(page.tables, [])
  assert.equal(page.requests.some(r => r.args?.p_operation === "options"), false)
  const item = document.querySelector('[data-testid="registration-case-desktop-list"] [data-registration-case-row]')
  assert.match(item.textContent, /수학/)
  assert.doesNotMatch(item.textContent, /영어/)
  await act(async () => item.click())
  const params = new URLSearchParams(window.location.search)
  assert.equal(params.get("taskId"), row.id)
  assert.equal(params.has("trackId"), false)
  const common = page.requests.filter(r => r.name === "get_operational_common_detail_v1")
  assert.deepEqual(common.map(r => r.args), [{ p_id: row.id }])
  assert.equal(page.requests.some(r => r.args?.p_operation === "options"), false)
  assert.equal(scopedPageReads(page).length, 1)
  assert.deepEqual(page.tables, [])
})

test("staff open the server-selected owner track even if a sibling was ready earlier", async t => {
  const page = await mountRegistrationList(t, { search: "?flow=consultation_requested&owner=math-2" })
  const row = scopedRegistrationRow(4, "consultation_requested", true)
  row.registrationTracks[0].status = "consultation_waiting"
  row.registrationTracks[0].phoneReadyAt = "2026-01-01T00:00:00Z"
  row.registrationTracks.reverse()
  await finish(scopedPageReads(page)[0], [row])
  const item = document.querySelector('[data-testid="registration-case-desktop-list"] [data-registration-case-row]')
  assert.doesNotMatch(item.textContent, /영어/)
  await act(async () => item.click())
  assert.equal(new URLSearchParams(window.location.search).get("trackId"), row.registrationTracks[0].id)
  assert.equal(scopedPageReads(page).length, 1)
})

test("a missing named link hides old actions and retries exactly the failed scope", async t => {
  const page = await mountRegistrationList(t)
  await finish(scopedPageReads(page)[0], [scopedRegistrationRow(1, "inquiry", true)])
  assert.ok(document.querySelector("[data-registration-case-row]"))
  await act(async () => button("정보영").click())
  assert.equal(document.querySelector("[data-registration-case-row]"), null)
  const named = scopedPageReads(page)[1]
  await act(async () => named.resolve({ error: { code: "22023", message: "registration_owner_unavailable" } }))
  assert.equal(scopedPageReads(page).length, 2)
  assert.equal(document.querySelector("[data-registration-case-row]"), null)
  assert.match(document.body.textContent, /담당자 연결을 확인할 수 없습니다/)
  assert.equal(button("정보영").getAttribute("aria-pressed"), "true")
  await act(async () => document.querySelector('button[aria-label="목록 다시 불러오기"]').click())
  assert.equal(scopedPageReads(page).length, 3)
  assert.deepEqual(scopedPageReads(page)[2].args, named.args)
  assert.equal(stats(page).length, 3)
})

test("a stale page and stale badges cannot cross an owner, role or search change", async t => {
  const page = await mountRegistrationPageHook(t, { filters: filters("inquiry", "english-1") })
  const first = scopedPageReads(page)[0]
  const firstStats = stats(page)[0]
  const change = filters("inquiry", "english-2")
  await page.render({ filters: change })
  assert.equal(first.signal.aborted, true)
  assert.equal(firstStats.signal.aborted, true)
  await finish(scopedPageReads(page)[1], [scopedRegistrationRow(2, "inquiry", true)])
  await act(async () => stats(page)[1].resolve({ data: { total: 1, byView: { inquiry: 8 } } }))
  await finish(first, [scopedRegistrationRow(1, "inquiry", true)])
  await act(async () => firstStats.resolve({ data: { total: 22, byView: { inquiry: 22 } } }))
  assert.deepEqual(page.state.rows.map(r => r.id), [id(2)])
  assert.deepEqual(page.state.registrationStats.byView, { inquiry: 8 })
  await page.render({ filters: { ...change, search: "재검색" } })
  const search = scopedPageReads(page)[2]
  assert.equal(search.args.p_page, 1)
  assert.equal(search.args.p_filters.search, "재검색")
  await page.render({ viewerRole: "teacher" })
  assert.equal(search.signal.aborted, true)
  assert.deepEqual(page.state.rows, [])
  assert.equal(page.state.registrationStats, undefined)
  await finish(search, [scopedRegistrationRow(3, "inquiry", true)])
  assert.deepEqual(page.state.rows, [])
  assert.equal(scopedPageReads(page).length, 4)
  assert.equal(scopedPageReads(page).at(-1).args.p_page, 1)
  assert.deepEqual(scopedPageReads(page).at(-1).args.p_filters, stats(page).at(-1).args.p_filters)
})

for (const view of ["inquiry", "registered"]) {
  test(view + " restores a stale page with one correction and no duplicate count", async t => {
    const request = filters(view, "english-2")
    const page = await mountRegistrationPageHook(t, { filters: request, restoredPage: 99, restorationKey: "back" })
    await finish(scopedPageReads(page)[0], [], 11)
    assert.deepEqual(scopedPageReads(page).map(r => r.args.p_page), [99, history(view) ? 1 : 2])
    await finish(scopedPageReads(page)[1], [scopedRegistrationRow(11, view, true)], 11)
    assert.equal(page.state.page, history(view) ? 1 : 2)
    assert.equal(page.state.error, null)
    assert.equal(scopedPageReads(page).length, 2)
    assert.equal(stats(page).length, Number(!history(view)))
    assert.ok(scopedPageReads(page).every(r => r.args.p_filters.registrationScope.owner === "english-2"))
    await page.render({ filters: filters(view, "all", "수학") })
    assert.equal(scopedPageReads(page).at(-1).args.p_page, 1)
    assert.equal(scopedPageReads(page).length, 3)
  })
}

for (const savedKind of ["same", "legacy", "different"]) {
  test("the registration URL reconciles a " + savedKind + " history entry before requesting a page", async t => {
    const requested = filters("inquiry", "english-1")
    const saved = savedKind === "same" ? requested : savedKind === "legacy"
      ? { ...base("consultation_requested"), consultationOwnerId: id(998) }
      : filters("inquiry", "english-3")
    const page = await mountRegistrationList(t, {
      search: "?flow=inquiry&subject=영어&owner=english-1&taskPage=11&taskPageType=registration",
      historyState: { tipsOpsTaskList: {
        version: 1, actorScope: JSON.stringify([id(998), "staff"]), pathname: "/admin/registration",
        page: 11, pageSize: 10, filters: saved, scrollY: 0,
      } },
    })
    const [first] = scopedPageReads(page)
    const restored = savedKind === "same" ? 11 : 1
    assert.deepEqual(scopedPageReads(page).map(read => read.args.p_page), [restored])
    assert.deepEqual(first.args.p_filters, requested)
    assert.deepEqual(stats(page).map(r => r.args.p_filters), [requested])
    const total = restored === 11 ? 101 : 1
    await finish(first, [scopedRegistrationRow(total, "inquiry", true)], total)
    await act(async () => stats(page)[0].resolve({ data: { total, byView: { inquiry: 528, payment: 26 } } }))
    assert.match(document.querySelector('[data-registration-view-tab="inquiry"]').ariaLabel, /528건/)
    assert.match(document.querySelector('[data-registration-view-tab="payment"]').ariaLabel, /26건/)
    assert.equal(window.history.state.tipsOpsTaskList.page, restored)
    assert.deepEqual(window.history.state.tipsOpsTaskList.filters, requested)
    await act(async () => button("김민경").click())
    assert.deepEqual(scopedPageReads(page).map(read => read.args.p_page), [restored, 1])
    assert.deepEqual(scopedPageReads(page)[1].args.p_filters, filters("inquiry", "english-2"))
    assert.equal(stats(page).length, 2)
    assert.equal(document.querySelector("[data-registration-case-row]"), null)
    assert.equal(new URLSearchParams(window.location.search).get("owner"), "english-2")
  })
}

for (const code of ["PGRST202", "42883", "42501", "22023"]) {
  test("a scoped read failure never falls back to V1 or an unfiltered read " + code, async t => {
    const page = await mountRegistrationPageHook(t, { filters: filters("registered", "english-1") })
    await act(async () => scopedPageReads(page)[0].resolve({ error: { code } }))
    assert.ok(page.state.error)
    assert.deepEqual(page.state.rows, [])
    assert.deepEqual(page.requests.map(r => r.name), ["list_ops_task_numbered_page_v2"])
    assert.deepEqual(page.tables, [])
  })
}

test("the real registration route resolves only displayed books and preserves the saved order", async t => {
  const catalogs = {
    profiles: [], teacher_catalogs: [], academic_schools: [],
    classes: [
      { id: id(920), name: "첫 수업" }, { id: id(925), name: "둘째 수업" },
      { id: id(926), name: "표시하지 않을 반" },
    ],
    textbooks: [
      { id: id(921), title: "첫 교재" }, { id: id(922), title: "둘째 교재" },
      { id: id(923), title: "다른 과목" },
    ],
  }
  const page = await mountRegistrationList(t, { catalogs })
  await act(async () => clickTab(document.querySelector('[data-registration-view-tab="enrollment"]')))
  const read = scopedPageReads(page).at(-1)
  assert.equal(read.args.p_filters.view, "enrollment")
  assert.deepEqual(page.tables, [])
  const row = scopedRegistrationRow(1, "enrollment_requested", true)
  row.registrationTracks = [{
    ...row.registrationTracks[0], status: "enrollment_decided",
    enrollmentDetailRows: [
      { classId: id(920), sortOrder: 0, textbookId: id(922), textbookIds: [id(922), id(921)] },
      { classId: id(925), sortOrder: 1, textbookId: id(921) },
    ],
  }]
  await finish(read, [row])
  assert.deepEqual(page.classReads, [[id(920), id(925)]])
  assert.deepEqual(page.tables.slice().sort(), ["classes", "textbooks"])
  assert.deepEqual(page.bookReads, [[id(921), id(922)]])
  assert.deepEqual(page.tables.filter(name => name === "textbooks"), ["textbooks"])
  const text = document.querySelector("[data-registration-case-row]").textContent
  assert.match(text, /첫 수업, 둘째 수업/)
  assert.doesNotMatch(text, /표시하지 않을 반|수업 확인 중|수업 정보 확인 필요/)
  assert.match(text, /둘째 교재, 첫 교재, 첫 교재/)
  assert.doesNotMatch(text, /다른 과목|교재 확인 중|교재 정보 확인 필요/)
})

test("waiting list fetches just the matched current class and never requests editor options", async t => {
  const catalogs = { classes: [{ id: id(912), name: "대기 영어반" }, { id: id(913), name: "다른 반" }] }
  const page = await mountRegistrationList(t, { catalogs })
  await act(async () => button("영어").click())
  await act(async () => clickTab(document.querySelector('[data-registration-view-tab="waiting_current_class"]')))
  const read = scopedPageReads(page).at(-1)
  assert.equal(read.args.p_filters.view, "waiting_current_class")
  assert.deepEqual(page.tables, [])
  const row = scopedRegistrationRow(1, "waiting_current_class", true)
  row.registrationTracks.forEach((track, i) => Object.assign(track, {
    status: "waiting", waitingKind: "current_class", waitingDetailKind: "current_class", waitingDetailClassId: id(912 + i),
  }))
  await finish(read, [row])
  assert.deepEqual(page.classReads, [[id(912)]])
  assert.deepEqual(page.tables, ["classes"])
  assert.deepEqual(page.bookReads, [])
  for (const mirror of ["desktop", "mobile"]) {
    const list = document.querySelector('[data-testid="registration-case-' + mirror + '-list"]')
    assert.match(list.textContent, /대기 영어반/)
    assert.doesNotMatch(list.textContent, /다른 반|수업 정보 확인 필요/)
  }
})

const searchHandlers = input => input[Object.keys(input).find(key => key.startsWith("__reactProps"))]
const searchChange = (input, value, isComposing = false) =>
  act(async () => searchHandlers(input).onChange({ target: { value }, nativeEvent: { isComposing } }))
const searchKey = (input, key, modifiers = {}) =>
  act(async () => input.dispatchEvent(new window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...modifiers })))

test("Korean registration search sends one final page and count, never intermediate syllables", async t => {
  const page = await mountRegistrationList(t, { search: "?taskPage=2&taskPageType=registration" })
  const original = scopedPageReads(page)[0]
  assert.equal(original.args.p_page, 2)
  await finish(original, [scopedRegistrationRow(11, "inquiry", true)], 11)
  const input = document.querySelector('input[aria-label="등록 검색"]')
  assert.ok(document.querySelector("[data-registration-case-row]"))
  input.focus()
  t.mock.timers.enable({ apis: ["setTimeout"] })
  try {
    const before = [scopedPageReads(page).length, stats(page).length]
    assert.deepEqual(before, [1, 1])
    await act(async () => searchHandlers(input).onCompositionStart?.())
    for (const draft of ["ㄱ", "기", "김"]) {
      await searchChange(input, draft, true)
      await act(async () => t.mock.timers.tick(300))
      assert.equal(input.value, draft)
      assert.deepEqual([scopedPageReads(page).length, stats(page).length], before)
      assert.equal(document.querySelector("[data-registration-case-row]"), null, "old student cannot be opened under another search")
    }
    await searchKey(input, "Enter", { isComposing: true })
    await searchKey(input, "Escape", { keyCode: 229 })
    assert.equal(input.value, "김")
    assert.equal(scopedPageReads(page).length, 1)
    await act(async () => searchHandlers(input).onCompositionEnd({ currentTarget: { value: "김" } }))
    await searchChange(input, "김민")
    await act(async () => t.mock.timers.tick(200))
    await searchChange(input, "김민수")
    await act(async () => t.mock.timers.tick(249))
    assert.deepEqual([scopedPageReads(page).length, stats(page).length], before)
    await act(async () => t.mock.timers.tick(1))
    assert.deepEqual(scopedPageReads(page).map(r => [r.args.p_page, r.args.p_filters.search]), [[2, ""], [1, "김민수"]])
    assert.deepEqual(stats(page).map(r => r.args.p_filters.search), ["", "김민수"])
    await finish(scopedPageReads(page).at(-1), [scopedRegistrationRow(1, "inquiry", true)])
    assert.equal(document.activeElement, input)
    assert.ok(document.querySelector("[data-registration-case-row]"))
    await searchKey(input, "Enter")
    await act(async () => t.mock.timers.tick(1000))
    assert.equal(scopedPageReads(page).length, 2)
  } finally {
    t.mock.timers.reset()
  }
})

test("registration Enter, clear, owner and stage commit the visible search once and cancel older timers", async t => {
  const page = await mountRegistrationList(t)
  const input = document.querySelector('input[aria-label="등록 검색"]')
  const criteria = () => scopedPageReads(page).map(r => [r.args.p_filters.search, r.args.p_filters.view, r.args.p_filters.registrationScope.owner])
  input.focus()
  t.mock.timers.enable({ apis: ["setTimeout"] })
  try {
    await searchChange(input, "최")
    await searchChange(input, "최지")
    assert.equal(scopedPageReads(page).length, 1)
    await searchKey(input, "Enter")
    assert.equal(scopedPageReads(page).length, 2)
    await searchChange(input, "지워질 값")
    await searchKey(input, "Escape")
    assert.equal(input.value, "")
    assert.equal(document.activeElement, input)
    await searchChange(input, "담당 전환")
    await act(async () => button("내 담당").click())
    await searchChange(input, "단계 전환")
    await act(async () => clickTab(document.querySelector('[data-registration-view-tab="payment"]')))
    await act(async () => t.mock.timers.tick(1000))
    assert.deepEqual(criteria(), [
      ["", "inquiry", "all"], ["최지", "inquiry", "all"], ["", "inquiry", "all"],
      ["담당 전환", "inquiry", "mine"], ["단계 전환", "payment", "mine"],
    ])
    assert.deepEqual(stats(page).map(r => r.args.p_filters.search), criteria().map(r => r[0]))
    assert.equal(document.querySelector('input[aria-label="등록 검색"]'), input)
  } finally {
    t.mock.timers.reset()
  }
})

test("typing hides old badges, failures and student actions without replaying the stale search", async t => {
  const page = await mountRegistrationList(t)
  const field = document.querySelector('input[aria-label="등록 검색"]')
  const inquiry = () => document.querySelector('[data-registration-view-tab="inquiry"]')
  await act(async () => stats(page)[0].resolve({ data: { total: 1, byView: { inquiry: 1 }, metrics: {}, facets: {} } }))
  await finish(scopedPageReads(page)[0], [scopedRegistrationRow(1, "inquiry", true)])
  assert.match(inquiry().getAttribute("aria-label"), /1건/)
  t.mock.timers.enable({ apis: ["setTimeout"] })
  try {
    await searchChange(field, "연결 실패")
    assert.doesNotMatch(inquiry().getAttribute("aria-label"), /1건/)
    await searchKey(field, "Enter")
    const request = scopedPageReads(page).at(-1)
    await act(async () => request.reject(new Error("synthetic timeout")))
    const retry = () => document.querySelector('button[aria-label="목록 다시 불러오기"]')
    assert.ok(retry())
    await searchChange(field, "가")
    assert.equal(retry(), null)
    await act(async () => t.mock.timers.tick(250))
    assert.deepEqual(scopedPageReads(page).map(r => r.args.p_filters.search), ["", "연결 실패", "가"])
    await searchChange(field, "갑")
    await finish(scopedPageReads(page).at(-1), [scopedRegistrationRow(2, "inquiry", true)])
    assert.equal(document.querySelector("[data-registration-case-row]"), null)
    await act(async () => document.querySelector('button[aria-label="검색 지우기"]').click())
    assert.equal(document.activeElement, field)
    await act(async () => t.mock.timers.tick(1000))
    assert.deepEqual(scopedPageReads(page).map(r => r.args.p_filters.search), ["", "연결 실패", "가", ""])
    assert.equal(scopedPageReads(page).at(-1).args.p_page, 1)
  } finally {
    t.mock.timers.reset()
  }
})

test("the list guide shares the view controls, stays usable through filter changes and frees the work area", async t => {
  const page = await mountRegistrationList(t)
  const mode = document.querySelector('[role="group"][aria-label="등록 화면 보기"]')
  assert.ok(mode)
  const guide = mode.parentElement.querySelector(":scope > details")
  assert.ok(guide, "the agent guide belongs beside the view selector")
  assert.equal(guide.open, false)
  assert.equal(document.querySelectorAll("details").length, 1)
  const trigger = guide.querySelector("summary")
  const input = document.querySelector('input[aria-label="등록 검색"]')
  assert.ok(input)
  assert.ok(!guide.contains(input))
  assert.equal(trigger.textContent.trim(), "에이전트와 등록 업무하기")
  assert.equal(guide.querySelectorAll("button,input,form").length, 0)
  const before = page.requests.length
  await act(async () => trigger.click())
  assert.equal(guide.open, true)
  assert.equal(page.requests.length, before)
  await act(async () => button("내 담당").click())
  assert.equal(mode.parentElement.querySelector(":scope > details"), guide)
  assert.equal(guide.open, true)
  await act(async () => trigger.click())
  assert.equal(guide.open, false)
  assert.equal(document.querySelector('input[aria-label="등록 검색"]'), input)
})
