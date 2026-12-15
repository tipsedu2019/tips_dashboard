import assert from "node:assert/strict"
import test from "node:test"
import { JSDOM } from "jsdom"
import { act, createElement } from "react"
import { loadNotificationComponent } from "./helpers/notification-component-loader.mjs"

const { createRegistrationSubjectTrackFixtureState } = loadNotificationComponent("src/features/tasks/registration-track-fixtures.ts")

async function mount(t, { initialRegistration = false, reduceMotion = false } = {}) {
  const dom = new JSDOM('<div id="root"></div>', { url: "https://fixture.invalid/admin/registration" })
  const globals = ["window", "document", "HTMLElement", "Element", "DocumentFragment", "MutationObserver", "CustomEvent",
    "Event", "Node", "NodeFilter", "HTMLInputElement", "getComputedStyle", "ResizeObserver", "requestAnimationFrame",
    "cancelAnimationFrame", "fetch", "IS_REACT_ACT_ENVIRONMENT"]
  const originals = new Map(globals.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]))
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  for (const name of globals.slice(2, 12)) globalThis[name] = dom.window[name]
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
  globalThis.requestAnimationFrame = window.requestAnimationFrame = fn => window.setTimeout(fn, 0)
  globalThis.cancelAnimationFrame = window.cancelAnimationFrame = window.clearTimeout
  window.matchMedia = () => ({ matches: reduceMotion, addEventListener() {}, removeEventListener() {} })
  const scrolls = []
  window.HTMLElement.prototype.scrollIntoView = function (options) {
    if (this.hasAttribute("data-registration-application-section")) scrolls.push({ id: this.id, ...options })
  }
  let networkCalls = 0
  globalThis.fetch = async () => { networkCalls++; throw new Error("network unavailable in this synthetic test") }

  const state = createRegistrationSubjectTrackFixtureState()
  const original = state.caseDetails[initialRegistration ? "fixture-task-enrollment-decided" : "fixture-task-dual-test"]
  const detail = structuredClone(original)
  const track = detail.tracks[0]
  const manager = structuredClone(Object.values(state.observation.managerDetails)[0])
  const originalSession = Object.values(state.observation.sessions)[0][0]
  const secondSession = { ...originalSession, classLessonSessionId: "fixture-other-session", sessionKey: "fixture-other-session" }
  const attempt = {
    ...originalSession, taskId: detail.task.id, trackId: track.id, subject: track.subject,
    observationId: "fixture-observation", appointmentId: "fixture-observation-appointment",
    appointmentStatus: "scheduled", status: "scheduled", attendance: null, decisionKind: null,
    revision: 2, feedbackRevision: 0, appointmentNotificationRevision: 1, createdAt: originalSession.startsAt,
  }
  if (!initialRegistration) Object.assign(track, { workflowStatus: "observation_requested", workflowRevision: 7, observationSummaryVisible: true,
    observationCurrentId: attempt.observationId, observationCurrentAppointmentId: attempt.appointmentId,
    observationCurrentStatus: "scheduled", observationRevision: 2, observationFeedbackRevision: 0, observationNotificationRevision: 1 })
  Object.assign(manager.track, { taskId: detail.task.id, trackId: track.id, subject: track.subject,
    workflowStatus: track.workflowStatus, workflowRevision: track.workflowRevision })
  manager.currentObservation = initialRegistration ? null : attempt
  manager.attempts = initialRegistration ? [] : [attempt]
  const delayed = initialRegistration ? Promise.withResolvers() : null

  const writes = []
  let dirty = false
  let failCompletion = false
  let cancellationGate = null
  const observationService = loadNotificationComponent("src/features/tasks/registration-observation-service.ts")
  const { RegistrationApplication } = loadNotificationComponent("src/features/tasks/registration-track-editor.tsx", new Map([
    ["./registration-observation-service", {
      ...observationService,
      loadRegistrationObservationManagerDetail: async () => {
        if (delayed) await delayed.promise
        return structuredClone(manager)
      },
      loadRegistrationObservationSessions: async () => [originalSession, secondSession],
      loadRegistrationObservationFeedback: async () => null,
      cancelRegistrationObservation: async (_client, input) => {
        writes.push({ kind: "cancel", input })
        if (cancellationGate) await cancellationGate.promise
        manager.currentObservation = null
        manager.attempts = [{ ...attempt, status: "canceled" }]
        return { operation: "cancel", changed: true }
      },
      saveRegistrationObservationBooking: async () => { throw new Error("unexpected booking write") },
      completeRegistrationObservation: async (_client, input) => {
        writes.push({ kind: "complete", input })
        if (failCompletion) throw new Error("synthetic save failure")
        return { operation: "decide", changed: true }
      },
    }],
  ]))
  const { createRoot } = await import("react-dom/client")
  const container = document.getElementById("root")
  const root = createRoot(container)
  const props = {
    task: detail.task, detail, focusTrackId: track.id,
    viewerId: state.viewers.staff.viewerId, viewerRole: "staff",
    onFocusTrack() {}, onReload: async () => {}, onWarning() {},
    onDirtyChange(value) { dirty = value },
    subjectCapabilities: state.subjectCapabilities,
    ...state.optionData, classOptions: state.optionData.classes,
    teacherOptions: state.optionData.teachers, textbookOptions: state.optionData.textbooks,
    observationRuntime: { available: true, runtimeVersion: 1 }, closeAction: null,
  }
  const flush = async fn => act(async () => {
    fn?.()
    await new Promise(resolve => setTimeout(resolve, 25))
  })
  t.after(async () => {
    await flush(() => root.unmount())
    dom.window.close()
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor)
      else delete globalThis[name]
    }
    assert.equal(networkCalls, 0)
  })
  await flush(() => root.render(createElement(RegistrationApplication, props)))

  const get = selector => {
    const result = document.querySelector(selector)
    assert.ok(result, selector)
    return result
  }
  const button = label => {
    const scope = label === "예약 취소" ? get("#registration-application-observation") : document
    const target = [...scope.querySelectorAll("button")].find(node => node.textContent === label)
    assert.ok(target, label)
    return target
  }
  function getSelectProps(label) {
    const fiber = container[Object.keys(container).find(name => name.startsWith("__reactContainer"))].stateNode.current
    function find(node) {
      if (!node) return null
      if (node.type?.name === "RegistrationSelect" && node.memoizedProps["aria-label"] === label) return node.memoizedProps
      return find(node.child) || find(node.sibling)
    }
    const result = find(fiber)
    assert.ok(result, label)
    return result
  }
  const note = () => get('textarea[aria-label="청강 결과 메모"]')
  const fillNote = text => flush(() => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value").set
    setter.call(note(), text)
    note().dispatchEvent(new window.Event("input", { bubbles: true }))
  })
  return {
    note, fillNote, button, writes, get, flush, attempt, secondSession, getSelectProps, scrolls,
    completeManager: (fail = false) => flush(() => fail ? delayed.reject(new Error("fixture offline")) : delayed.resolve()),
    changeContext: (change) => flush(() => root.render(createElement(RegistrationApplication, { ...props, ...change }))),
    dirty: () => dirty,
    setFailCompletion: value => { failCompletion = value },
    holdCancellation() {
      const gate = Promise.withResolvers()
      cancellationGate = gate
      return () => flush(() => gate.resolve())
    },
    select: (label, value) => flush(() => getSelectProps(label).onValueChange(value)),
    click: node => flush(() => node.click()),
  }
}

test("a result draft blocks booking cancellation until explicit discard without losing the memo", async t => {
  const ui = await mount(t)
  const cancel = ui.button("예약 취소")
  assert.equal(cancel.disabled, false, "saved booking cancellation is available when clean")
  await ui.fillNote("합성 결과 초안")
  assert.equal(ui.dirty(), true, "the real dialog detected the draft")
  await ui.click(cancel)
  assert.equal(ui.writes.length, 0, "booking mutation must not discard the competing result draft")
  assert.equal(ui.note().value, "합성 결과 초안")
  assert.match(document.body.textContent, /결과 입력을 먼저 저장하거나 취소/)
  await ui.click(ui.button("결과 입력 취소"))
  assert.equal(ui.note().value, "")
  assert.equal(document.activeElement, ui.get('button[data-attended]'), "discard keeps focus in the result form")
  assert.equal(ui.button("예약 취소").disabled, false)
  await ui.click(ui.button("예약 취소"))
  assert.deepEqual(ui.writes.map(write => write.kind), ["cancel"])
})

test("a booking draft blocks result inputs until reset, then a failed result save still protects the memo", async t => {
  const ui = await mount(t)
  assert.equal(ui.note().disabled, false)
  await ui.select("청강 회차", "normalized:" + ui.secondSession.classLessonSessionId)
  assert.equal(ui.dirty(), true, "the real dialog detected the changed session")
  assert.equal(ui.note().disabled, true, "do not accept a result for the old session while the visible booking is being changed")
  assert.match(document.body.textContent, /예약 변경을 먼저 저장하거나 취소/)
  assert.equal(ui.writes.length, 0)
  await ui.click(ui.button("예약 변경 취소"))
  assert.equal(ui.getSelectProps("청강 회차").value, "normalized:" + ui.attempt.classLessonSessionId)
  assert.equal(document.activeElement, ui.get('button[aria-label="청강 수업"]'), "discard keeps focus in the booking form")
  assert.equal(ui.note().disabled, false)

  await ui.click(ui.get('button[data-attended]'))
  await ui.select("청강 결과", "enrollment")
  await ui.fillNote("저장 실패에도 보존")
  ui.setFailCompletion(true)
  await ui.click(ui.button("청강 완료 저장"))
  assert.equal(ui.note().value, "저장 실패에도 보존")
  assert.equal(ui.button("예약 취소").disabled, true)
  ui.setFailCompletion(false)
  await ui.click(ui.button("청강 완료 저장"))
  assert.deepEqual(ui.writes.map(write => write.kind), ["complete", "complete"])
  assert.equal(ui.writes[0].input.requestKey, ui.writes[1].input.requestKey, "retry keeps the same receipt owner")
  assert.equal(ui.button("예약 취소").disabled, false)
})

test("a clean booking mutation temporarily blocks completion before its updated snapshot arrives", async t => {
  const ui = await mount(t)
  const release = ui.holdCancellation()
  try {
    assert.equal(ui.note().disabled, false)
    await ui.click(ui.button("예약 취소"))
    assert.equal(ui.note().disabled, true)
    await ui.click(ui.button("예약 취소"))
    assert.deepEqual(ui.writes.map(write => write.kind), ["cancel"])
  } finally {
    await release()
  }
  assert.equal(document.querySelector('textarea[aria-label="청강 결과 메모"]'), null)
})

for (const scenario of ["ready", "failure", "wheel", "touchstart", "pointerdown", "keydown", "focusin", "beforeinput", "change"]) {
  test(`late observation data keeps the initial registration position unless the user has moved (${scenario})`, async t => {
    const ui = await mount(t, { initialRegistration: true, reduceMotion: scenario === "failure" })
    await ui.flush()
    const section = ui.get("#registration-application-registration")
    assert.match(ui.get("#registration-application-observation").textContent, /불러오는 중/)
    const initial = { id: section.id, block: "start", behavior: scenario === "failure" ? "instant" : "smooth" }
    assert.deepEqual(ui.scrolls, [initial])
    if (scenario === "change") await ui.changeContext({ focusTrackId: null })
    else if (!["ready", "failure"].includes(scenario)) {
      section.dispatchEvent(new window.Event(scenario, { bubbles: true }))
    }
    const focus = document.activeElement
    await ui.completeManager(scenario === "failure")
    assert.doesNotMatch(ui.get("#registration-application-observation").textContent, /불러오는 중/)
    if (scenario === "failure") assert.match(ui.get("#registration-application-observation").textContent, /다시 불러오기/)
    if (scenario === "ready") assert.match(ui.get("#registration-application-observation").textContent, /청강 예약 저장/)
    const expected = ["ready", "failure"].includes(scenario) ? [initial, { ...initial, behavior: "instant" }] : [initial]
    assert.deepEqual(ui.scrolls, expected)
    assert.equal(document.activeElement, focus)
    assert.deepEqual(ui.writes, [])
  })
}
