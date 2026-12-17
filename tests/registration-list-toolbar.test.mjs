import assert from "node:assert/strict"
import test from "node:test"
import { act, createElement } from "react"
import { JSDOM } from "jsdom"
import { renderToStaticMarkup } from "react-dom/server"
import { loadNotificationComponent } from "./helpers/notification-component-loader.mjs"

const { RegistrationAgentGuide, RegistrationListToolbar } = loadNotificationComponent("src/features/tasks/registration-list-toolbar.tsx")

test("zero-count owner scope stays usable without remounting the active search field", async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: "http://localhost" })
  const saved = new Map()
  for (const [key, value] of Object.entries({ window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })) {
    saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key))
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true })
  }
  const { createRoot } = await import("react-dom/client")
  const root = createRoot(document.getElementById("root"))
  let selected = "mine"
  let feedback
  const render = (withScope = true) => root.render(createElement(RegistrationListToolbar, {
    search: createElement("input", { type: "search", "aria-label": "등록 검색", defaultValue: "김학생" }),
    actions: createElement("button", null, "등록 추가"),
    feedback,
    consultationScope: withScope ? { label: "상담 목록 범위", subject: "all", onSubjectChange() {}, value: selected, counts: { mine: 0, all: 3 }, onChange: (value) => { selected = value; render() } } : undefined,
  }))
  try {
    await act(async () => render())
    const input = document.querySelector('input[type="search"]')
    const create = [...document.querySelectorAll('button')].find(button => button.textContent === "등록 추가")
    const all = document.querySelector('[aria-label="전체 담당 3건"]')
    assert.equal(document.querySelector('[aria-label="내 담당 0건"]').disabled, false)
    assert.equal(document.querySelector('[aria-label="내 담당 0건"]').getAttribute("aria-pressed"), "true")
    await act(async () => all.click())
    assert.equal(selected, "all")
    assert.equal(all.getAttribute("aria-pressed"), "true")
    assert.equal(document.querySelector('input[type="search"]'), input)
    assert.equal(input.value, "김학생")
    for (const role of ["alert", "status"]) {
      feedback = createElement("span", { role }, role === "alert" ? "조회 실패" : "조회 중")
      await act(async () => render())
      assert.ok(document.querySelector('input[type="search"]') === input)
      assert.ok([...document.querySelectorAll('button')].find(button => button.textContent === "등록 추가") === create, "feedback retains the live create/return trigger")
      assert.ok(document.querySelector(`[role="${role}"]`).closest('[data-slot="data-table-actions"]'))
      assert.equal(document.querySelector('[aria-label="내 담당 0건"]').disabled, false)
    }
    feedback = undefined
    await act(async () => render(false))
    assert.equal(document.querySelector('input[type="search"]'), input)
    assert.equal(input.value, "김학생")
    assert.equal(document.querySelectorAll('[aria-label="상담 목록 범위"]').length, 0)
  } finally {
    await act(async () => root.unmount())
    dom.window.close()
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else delete globalThis[key]
    }
  }
})

test("registration handoff guide is available without owner filters and cannot mutate a record", () => {
  const html = renderToStaticMarkup(createElement(RegistrationAgentGuide))
  const dom = new JSDOM(html)
  try {
    const guide = dom.window.document.querySelector('details')
    assert.ok(guide, 'staff can discover agent instructions without a separate settings role')
    assert.equal(guide.open, false, 'keep the ordinary registration workflow compact')
    assert.equal(guide.querySelector('summary').textContent.trim(), '에이전트와 등록 업무하기')
    const steps = [...guide.querySelectorAll('ol > li')].map(item => item.textContent.trim())
    assert.equal(steps.length, 3)
    assert.match(steps[0], /진행상태 탭.*내 담당.*과목.*중단/)
    assert.match(steps[1], /다음 행동.*승인.*한 번만/)
    assert.match(steps[1], /조회만 요청받았다면 수정하지 마세요/)
    assert.match(guide.textContent, /저장 응답이 없으면.*다시 저장하지 마세요.*같은 학생·과목의 기록을 다시 열어.*반영 여부 미확정/)
    assert.match(guide.textContent, /지금 열어 둔 영어 등록 건.*기록 변경이나 알림은 하지 마/)
    assert.match(steps[2], /편집을 닫고.*이동한 탭.*같은 학생.*같은 과목/)
    assert.match(steps[2], /재조회 미확인.*다시 저장하지 말고.*조회만/)
    assert.match(guide.textContent, /편집 창에 남아 있는 값.*저장 증거가 아니에요/)
    assert.match(guide.textContent, /다른 과목.*이전 탭.*건수를 더하지 마세요/)
    assert.match(guide.textContent, /등록은 업무 API로 처리할 수 없어요/)
    assert.match(guide.textContent, /개인정보.*붙여 넣지/)
    assert.equal(guide.querySelectorAll('form, input, button, [role="button"]').length, 0)
  } finally {
    dom.window.close()
  }
})

test("all owners are in subject order and subject choices limit the named filters without changing search", () => {
  const groups = { 영어: ["강부희", "김민경", "정보영"], 수학: ["강정은", "양소윤"], 과학: ["김법균"] }
  for (const [subject, names] of Object.entries({ all: Object.values(groups).flat(), ...groups })) {
    const html = renderToStaticMarkup(createElement(RegistrationListToolbar, {
      search: createElement("input", { type: "search", defaultValue: "합성" }),
      consultationScope: { label: "상담 목록 범위", subject, value: "all", counts: null, onChange() {}, onSubjectChange() {} },
    }))
    const dom = new JSDOM(html)
    try {
      const doc = dom.window.document
      const buttons = group => [...doc.querySelectorAll('[aria-label="' + group + '"] button')]
      assert.deepEqual(buttons("상담 목록 범위").map(button => button.textContent), ["내 담당", "전체 담당", ...names])
      assert.deepEqual(buttons("등록 과목").map(button => button.textContent), ["전체 과목", "영어", "수학", "과학"])
      assert.equal(buttons("등록 과목").find(b => b.getAttribute("aria-pressed") === "true").textContent, subject === "all" ? "전체 과목" : subject)
      assert.equal(buttons("상담 목록 범위").filter(b => b.getAttribute("aria-pressed") === "true").length, 1)
      assert.equal(doc.querySelector('input').value, "합성")
      assert.ok(buttons("상담 목록 범위").every(button => button.type === "button"))
      assert.doesNotMatch(html, /임현준/)
    } finally { dom.window.close() }
  }
})

test("subject and owner tabs render right-aligned numeric counts and accessible labels when provided", () => {
  const html = renderToStaticMarkup(createElement(RegistrationListToolbar, {
    search: createElement("input", { type: "search" }),
    consultationScope: {
      label: "등록 담당자",
      subject: "all",
      value: "all",
      counts: {
        subjects: { all: 12, 영어: 5, 수학: 6, 과학: 1 },
        owners: {
          mine: 2,
          all: 12,
          "english-1": 2,
          "english-2": 2,
          "english-3": 1,
          "math-1": 4,
          "math-2": 2,
          "science-1": 1,
        },
      },
      onChange() {},
      onSubjectChange() {},
    },
  }))
  const dom = new JSDOM(html)
  try {
    const doc = dom.window.document
    assert.ok(doc.querySelector('[aria-label="전체 과목 12건"]'))
    assert.ok(doc.querySelector('[aria-label="영어 5건"]'))
    assert.ok(doc.querySelector('[aria-label="수학 6건"]'))
    assert.ok(doc.querySelector('[aria-label="과학 1건"]'))
    assert.ok(doc.querySelector('[aria-label="내 담당 2건"]'))
    assert.ok(doc.querySelector('[aria-label="전체 담당 12건"]'))
    assert.ok(doc.querySelector('[aria-label="강부희 2건"]'))
    assert.ok(doc.querySelector('[aria-label="강정은 4건"]'))
    assert.ok(doc.querySelector('[aria-label="김법균 1건"]'))
  } finally {
    dom.window.close()
  }
})

test("selectable registration director helper excludes 임현준 and preserves active directors", async () => {
  const { isSelectableRegistrationDirectorName, REGISTRATION_LIST_OWNERS } = await import("../src/features/tasks/registration-list-owners.ts")
  assert.equal(isSelectableRegistrationDirectorName("임현준"), false)
  assert.equal(isSelectableRegistrationDirectorName(" 임현준 "), false)
  assert.equal(isSelectableRegistrationDirectorName(""), false)
  for (const owner of REGISTRATION_LIST_OWNERS) {
    assert.equal(isSelectableRegistrationDirectorName(owner.label), true, owner.label)
  }
})
