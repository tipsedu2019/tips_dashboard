import assert from "node:assert/strict"
import test from "node:test"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { JSDOM } from "jsdom"
import { loadNotificationComponent } from "./helpers/notification-component-loader.mjs"

const { RegistrationCaseList } = loadNotificationComponent("src/features/tasks/registration-case-list.tsx")
const { buildRegistrationCaseListItems, filterRegistrationCaseListItems } = loadNotificationComponent("src/features/tasks/registration-case-list-model.ts")
function fixture(subjects = ["영어", "수학", "과학"]) {
  return filterRegistrationCaseListItems(buildRegistrationCaseListItems([{
    id: "case-3", studentName: "긴이름학생", registration: { schoolName: "긴학교이름중학교", schoolGrade: "중2" },
    registrationTracks: subjects.map((subject, index) => ({
      id: `track-${index}`, taskId: "case-3", subject, status: "consultation_waiting",
      workflowStatus: "consultation_requested",
      directorName: ["영어 담당자", "수학 담당자 이름이 긴 경우", "과학 담당자"][index],
      directorProfileId: `teacher-${index}`, phoneReadyAt: index === 0 ? "2026-09-15T03:00:00Z" : null,
      visitScheduledAt: index === 1 ? "2026-09-16T03:00:00Z" : "", visitPlace: index === 1 ? "본관의 긴 상담 장소" : "",
      stageEnteredAt: "2026-09-15T00:00:00Z", workflowStatusEnteredAt: "2026-09-15T00:00:00Z",
    })),
  }]), "consultation_requested")
}
const noop = () => {}
const props = { viewerRole: "admin", onOpen: noop, onEdit: noop, onStatusChange: noop, canDelete: () => false, onDelete: noop }

test("three subject columns share subgrid rows and retain missing time placeholders", () => {
  const items = fixture()
  assert.equal(items[0].matchingTracks.length, 3)
  const html = renderToStaticMarkup(createElement(RegistrationCaseList, { ...props, items }))
  const doc = new JSDOM(html).window.document
  const desktop = doc.querySelector('[data-testid="registration-case-desktop-list"]')
  const row = desktop.querySelector('[data-registration-case-row]')
  assert.equal(row.style.getPropertyValue("--registration-rows"), "repeat(3, minmax(2rem, auto))")
  const cells = [...row.querySelectorAll('[role="cell"]')]
  assert.equal(cells.length, 5)
  for (const cell of cells) {
    assert.equal(cell.style.getPropertyValue("--registration-track-count"), "3")
    assert.ok(cell.classList.contains("lg:grid-rows-subgrid"))
  }
  for (const cell of cells.slice(1)) {
    assert.deepEqual([...cell.querySelectorAll('[data-registration-track-line]')].map((line) => line.dataset.registrationTrackLine), ["track-0", "track-1", "track-2"])
  }
  const owners = [...cells[3].querySelectorAll('[data-registration-track-line]')]
  assert.match(owners[1].textContent, /수학 담당자 이름이 긴 경우/)
  const times = [...cells[4].querySelectorAll('[data-registration-track-line]')]
  assert.match(times[0].textContent, /전화상담/)
  assert.match(times[1].textContent, /본관의 긴 상담 장소/)
  assert.match(times[2].textContent, /미정/)
  assert.equal(row.querySelectorAll('[data-registration-subject-anchor]').length, 3)
  assert.equal(row.querySelectorAll('.lg\\:sr-only').length, 9)
  assert.equal(doc.querySelector('[data-testid="registration-case-mobile-list"]').querySelectorAll('[data-registration-track-line]').length, 12)
})

test("single subject keeps one anchor and school identity uses plain text", () => {
  const doc = new JSDOM(renderToStaticMarkup(createElement(RegistrationCaseList, { ...props, items: fixture(["영어"]) }))).window.document
  const row = doc.querySelector('[data-testid="registration-case-desktop-list"] [data-registration-case-row]')
  assert.equal(row.querySelectorAll('[data-registration-subject-anchor]').length, 1)
  assert.equal([...row.querySelectorAll('span')].filter((span) => span.textContent === "영어").length, 1)
  const school = [...row.querySelectorAll('span')].find((span) => span.textContent === "긴학교이름중학교")
  assert.ok(school)
  assert.doesNotMatch(school.className, /border|rounded/)
})

test("RegistrationCaseList resolves enrollment class and textbook labels via shared maps and triggers onPreload on hover/focus only when openable", async () => {
  const { act } = await import("react")
  const { createRoot } = await import("react-dom/client")
  const dom = new JSDOM('<div id="root"></div>', { url: "https://test.invalid/admin/registration" })
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    HTMLElement: globalThis.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: globalThis.IS_REACT_ACT_ENVIRONMENT,
  }
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  })
  try {
    const items = filterRegistrationCaseListItems(buildRegistrationCaseListItems([{
      id: "case-enroll-1",
      studentName: "김등록",
      registration: { schoolName: "대기고", schoolGrade: "고1" },
      registrationTracks: [{
        id: "track-en-1",
        taskId: "case-enroll-1",
        subject: "영어",
        status: "enrollment_processing",
        workflowStatus: "enrollment_requested",
        directorName: "강부희",
        directorProfileId: "teacher-1",
        stageEnteredAt: "2026-09-15T00:00:00Z",
        workflowStatusEnteredAt: "2026-09-15T00:00:00Z",
        enrollmentDetailRows: [{
          classId: "class-1",
          sortOrder: 0,
          textbookId: "book-1",
          classStartDate: "2026-09-20",
          classStartSession: "1회차",
        }],
      }],
    }]), "enrollment")
    let preloadCalls = 0
    const root = createRoot(dom.window.document.getElementById("root"))
    await act(async () => {
      root.render(createElement(RegistrationCaseList, {
        ...props,
        items,
        classes: [{ id: "class-1", label: "고1 영어 A반" }],
        textbooks: [{ id: "book-1", label: "능률 보카" }],
        onPreload: () => { preloadCalls += 1 },
      }))
    })
    const desktopRow = dom.window.document.querySelector('[data-testid="registration-case-desktop-list"] [data-registration-case-row]')
    assert.ok(desktopRow)
    assert.match(desktopRow.textContent, /고1 영어 A반/)
    assert.match(desktopRow.textContent, /능률 보카/)
    await act(async () => {
      desktopRow.dispatchEvent(new dom.window.MouseEvent("mouseover", { bubbles: true }))
      desktopRow.dispatchEvent(new dom.window.FocusEvent("focusin", { bubbles: true }))
    })
    assert.ok(preloadCalls >= 1, "openable row focus/hover should invoke onPreload")

    const beforeDisabled = preloadCalls
    await act(async () => {
      root.render(createElement(RegistrationCaseList, {
        ...props,
        items,
        disabled: true,
        classes: [{ id: "class-1", label: "고1 영어 A반" }],
        textbooks: [{ id: "book-1", label: "능률 보카" }],
        onPreload: () => { preloadCalls += 1 },
      }))
    })
    const disabledRow = dom.window.document.querySelector('[data-testid="registration-case-desktop-list"] [data-registration-case-row]')
    await act(async () => {
      disabledRow.dispatchEvent(new dom.window.FocusEvent("focusin", { bubbles: true }))
    })
    assert.equal(preloadCalls, beforeDisabled, "disabled row must not invoke onPreload")
    const reads = []
    const loadTextbooks = (ids, signal) => new Promise((resolve, reject) => {
      reads.push({ ids, signal, resolve, reject })
    })
    async function renderViewer(viewerId, viewerRole = "staff", page = items) {
      await act(async () => {
        root.render(createElement(RegistrationCaseList, {
          ...props, items: page, viewerId, viewerRole, loadTextbooks,
          textbooks: [{ id: "book-1", label: "이전 목록" }],
        }))
      })
    }
    const title = () => dom.window.document.querySelector('[data-registration-case-row]').textContent
    await renderViewer("teacher-1", "teacher")
    await renderViewer("assistant-1", "assistant")
    await renderViewer("", "staff")
    await renderViewer("staff-1", "staff", fixture())
    assert.equal(reads.length, 0, "no textbook reads for other roles, missing viewer, or other tabs")
    await renderViewer("staff-1")
    assert.equal(reads.length, 1)
    assert.deepEqual(reads[0].ids, ["book-1"])
    assert.match(title(), /교재 확인 중/)
    assert.doesNotMatch(title(), /이전 목록|교재 정보 확인 필요/)
    await renderViewer("staff-1")
    assert.equal(reads.length, 1)
    await renderViewer("admin-1", "admin")
    assert.equal(reads[0].signal.aborted, true)
    await act(async () => reads[0].resolve([{ id: "book-1", label: "늦은 응답" }]))
    assert.doesNotMatch(title(), /늦은 응답/)
    await act(async () => reads[1].reject(new Error("denied")))
    const retry = dom.window.document.querySelector('[role="alert"] button')
    assert.match(retry.textContent, /교재명 다시 불러오기/)
    await act(async () => { retry.focus(); retry.click() })
    assert.equal(dom.window.document.activeElement.getAttribute("aria-label"), "등록 신청 목록")
    assert.match(title(), /교재 확인 중/)
    await act(async () => reads[2].resolve([{ id: "book-1", label: "새 교재" }]))
    assert.match(title(), /새 교재/)
    assert.equal(dom.window.document.querySelector('[role="alert"]'), null)
    await renderViewer("admin-1", "admin", fixture())
    await renderViewer("admin-1", "admin")
    assert.match(title(), /교재 확인 중/)
    assert.equal(reads.length, 4)
    await renderViewer("teacher-1", "teacher")
    assert.equal(reads[3].signal.aborted, true)
    assert.doesNotMatch(title(), /새 교재|이전 목록/)

    await act(async () => root.unmount())
  } finally {
    Object.assign(globalThis, previous)
    dom.window.close()
  }
})

test("inquiry list matches the Seoul minute in the editor across a UTC day boundary", () => {
  for (const inquiryAt of ["2025-12-31T15:47:00Z", "2026-01-01T00:47", "2026-01-01 00:47:00+09"]) {
    const items = filterRegistrationCaseListItems(buildRegistrationCaseListItems([{
      id: "local-time", type: "registration", registration: { inquiryAt },
      registrationTracks: [{
        id: "legacy:local-time:영어", taskId: "local-time", subject: "영어", legacy: true,
        workflowStatus: "inquiry", status: "inquiry",
      }],
    }]), "inquiry")
    const html = renderToStaticMarkup(createElement(RegistrationCaseList, { ...props, items }))
    const doc = new JSDOM(html).window.document
    const rows = doc.querySelectorAll("[data-registration-case-row]")
    assert.ok(rows.length)
    for (const row of rows) {
      assert.match(row.textContent, /1월 1일 오전 12:47/, inquiryAt)
    }
  }
})

test("class names follow visible enrollment and waiting rows only, cancel obsolete reads, and retry without loading a catalog", async () => {
  const { act } = await import("react")
  const { createRoot } = await import("react-dom/client")
  const dom = new JSDOM('<div id="root"></div>', { url: "https://test.invalid/admin/registration" })
  const previous = { window: globalThis.window, document: globalThis.document, HTMLElement: globalThis.HTMLElement, IS_REACT_ACT_ENVIRONMENT: globalThis.IS_REACT_ACT_ENVIRONMENT }
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })
  const root = createRoot(document.querySelector("#root"))
  try {
    const reads = []
    const loadClassLabels = (ids, signal) => new Promise((resolve, reject) => {
      reads.push({ ids, signal, resolve, reject })
    })
    const base = fixture(["영어"])[0]
    const enrollmentTrack = { ...base.matchingTracks[0], enrollmentDetailRows: [
      { classId: "class-b", textbookIds: ["missing-a", "missing-b", "known"] },
      { classId: "class-b", textbookIds: [] },
      { classId: "class-a", textbookIds: [] },
    ] }
    const enrollment = { ...base, viewKey: "enrollment", matchingTracks: [enrollmentTrack] }
    const waitingTrack = { ...enrollmentTrack, workflowStatus: "waiting_current_class", waitingDetailKind: "current_class", waitingDetailClassId: "class-c" }
    const waiting = { ...base, viewKey: "waiting_current_class", matchingTracks: [waitingTrack] }
    const opening = { ...base, viewKey: "waiting_opening", matchingTracks: [{ ...waitingTrack, workflowStatus: "waiting_opening" }] }
    const show = async (item, overrides = {}) => {
      await act(async () => root.render(createElement(RegistrationCaseList, {
        ...props, items: [item], viewerId: "staff-a", viewerRole: "staff", loadClassLabels,
        classes: [{ id: "class-a", label: "이전 수업" }], textbooks: [{ id: "known", label: "알려진 책" }],
        ...overrides,
      })))
    }
    const title = () => document.querySelector("[data-registration-case-row]").textContent
    for (const overrides of [{ viewerRole: "teacher" }, { viewerRole: "assistant" }, { viewerId: "" }, { loading: true }]) {
      await show(enrollment, overrides)
    }
    for (const item of [base, opening, { ...enrollment, viewKey: "registered" },
      { ...waiting, matchingTracks: [{ ...waitingTrack, waitingDetailKind: "opening" }] }]) await show(item)
    assert.equal(reads.length, 0)
    await show(enrollment)
    await show(enrollment)
    assert.equal(reads.length, 1)
    assert.deepEqual(reads[0].ids, ["class-a", "class-b"])
    assert.match(title(), /수업 확인 중/)
    assert.doesNotMatch(title(), /이전 수업|수업 정보 확인 필요|class-a/)
    assert.match(title(), /알려진 책/)
    assert.equal((title().match(/교재 정보 확인 필요/g) ?? []).length, 1)
    assert.match(title(), /교재 정보 확인 필요 2권/)
    await show(waiting)
    assert.equal(reads[0].signal.aborted, true)
    assert.deepEqual(reads[1].ids, ["class-c"])
    await act(async () => reads[0].resolve([{ id: "class-c", label: "잘못된 응답" }]))
    assert.doesNotMatch(title(), /잘못된 응답/)
    await act(async () => reads[1].reject(new Error("denied")))
    const retry = document.querySelector('[role="alert"] button')
    assert.equal(retry.textContent, "수업명 다시 불러오기")
    await act(async () => { retry.focus(); retry.click() })
    assert.equal(document.activeElement.getAttribute("aria-label"), "등록 신청 목록")
    assert.equal(reads.length, 3)
    await act(async () => reads[2].resolve([{ id: "class-c", label: "새 대기 수업" }]))
    assert.match(title(), /새 대기 수업/)
    assert.equal(document.querySelector('[role="alert"]'), null)
    await show(waiting, { labelRevision: 1 })
    assert.equal(reads.length, 4)
    await show(waiting, { viewerId: "admin-a", viewerRole: "admin", labelRevision: 1 })
    assert.equal(reads[3].signal.aborted, true)
    assert.equal(reads.length, 5)
    await show(waiting, { viewerRole: "teacher" })
    assert.equal(reads[4].signal.aborted, true)
    assert.doesNotMatch(title(), /새 대기 수업/)
    await show(enrollment)
    await act(async () => reads[5].resolve([{ id: "class-a", label: "한 반" }]))
    assert.match(title(), /한 반/)
    assert.match(title(), /수업 정보 확인 필요/)
    assert.doesNotMatch(title(), /class-b|이전 수업/)
  } finally {
    await act(async () => root.unmount())
    Object.assign(globalThis, previous)
    dom.window.close()
  }
})

test("mobile labels and values share a line without duplicating the student or disturbing the desktop subject grid", () => {
  const dom = new JSDOM(renderToStaticMarkup(createElement(RegistrationCaseList, { ...props, items: fixture() })))
  try {
    const doc = dom.window.document
    const [student, ...fields] = doc.querySelectorAll('[data-registration-case-row] > [role="cell"]')
    assert.equal(doc.querySelectorAll('[data-registration-case-row]').length, 1)
    assert.equal(fields.length, 4)
    assert.match(student.textContent, /긴이름학생.*중2.*긴학교이름중학교/)
    assert.equal(student.querySelectorAll(".lg\\:hidden").length, 0)
    for (const field of fields) {
      assert.ok(field.classList.contains("max-lg:grid"))
      assert.match(field.className, /max-lg:grid-cols-\[[^\]]+_minmax\(0,1fr\)\]/)
      assert.ok(field.classList.contains("lg:grid-rows-subgrid"))
      assert.equal(field.children.length, 2)
      assert.ok(field.firstElementChild.classList.contains("lg:hidden"))
      assert.ok(field.lastElementChild.classList.contains("min-w-0"))
      assert.equal(field.lastElementChild.querySelectorAll("[data-registration-track-line]").length, 3)
    }
  } finally { dom.window.close() }
})
