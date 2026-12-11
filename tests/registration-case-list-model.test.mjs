import assert from "node:assert/strict"
import test from "node:test"

import {
  buildRegistrationCaseListItems,
  canOpenRegistrationCaseListItem,
  filterRegistrationCaseListItems,
  getRegistrationCaseMatchedTracks,
  getRegistrationInlineEditorViewKey,
  getRegistrationCaseTabCounts,
  getRegistrationCaseTrackTimeValue,
  getRegistrationObservationListSummary,
} from "../src/features/tasks/registration-case-list-model.ts"

function track({
  id,
  subject = "영어",
  status = "inquiry",
  workflowStatus,
  directorName = "",
  directorProfileId = null,
  stageEnteredAt = "2026-07-12T00:00:00Z",
  phoneReadyAt = null,
  levelTestScheduledAt = "",
  levelTestPlace = "",
  visitScheduledAt = "",
  visitPlace = "",
  observationSummaryVisible = true,
  observationCurrentStatus = null,
  observationNearestScheduledAt = null,
  observationNearestPlace = null,
} = {}) {
  return {
    id,
    taskId: "",
    subject,
    status,
    workflowStatus,
    directorName,
    directorProfileId,
    stageEnteredAt,
    phoneReadyAt,
    levelTestScheduledAt,
    levelTestPlace,
    visitScheduledAt,
    visitPlace,
    observationSummaryVisible,
    observationCurrentStatus,
    observationNearestScheduledAt,
    observationNearestPlace,
    migrationReviewRequired: false,
  }
}

function registrationCase({
  id,
  studentName = id,
  title = "",
  registration = {},
  registrationTracks = [],
} = {}) {
  return {
    id,
    title,
    studentName,
    registration: {
      parentPhone: "",
      studentPhone: "",
      schoolGrade: "",
      schoolName: "",
      requestNote: "",
      ...registration,
    },
    registrationTracks: registrationTracks.map((item) => ({ ...item, taskId: id })),
  }
}

test("only accepted numbered inquiry parents may appear without an active subject", () => {
  const parent = { ...registrationCase({ id: "empty", studentName: "합성 문의", registration: { requestNote: "상담 요청" } }), type: "registration" }
  const items = buildRegistrationCaseListItems([parent])
  const options = { includeServerSelectedInquiryParents: true }
  assert.deepEqual(filterRegistrationCaseListItems(items, "inquiry"), [], "full/fixture mode has no server membership evidence")
  const [shown] = filterRegistrationCaseListItems(items, "inquiry", "", options)
  assert.ok(shown, "the server-selected parent remains presentable")
  assert.equal(shown.task, parent)
  assert.deepEqual(shown.matchingTracks, [])
  assert.deepEqual(shown.task.registrationTracks, [])
  assert.equal(shown.representativeTrack, null)
  assert.equal(canOpenRegistrationCaseListItem(shown), true)
  assert.equal(filterRegistrationCaseListItems(items, "inquiry", "상담", options).length, 1)
  assert.equal(filterRegistrationCaseListItems(items, "inquiry", "없음", options).length, 0)
  for (const view of ["completed", "waiting", "consultation_requested", "observation", "enrollment", "payment", "level_test"]) {
    assert.deepEqual(filterRegistrationCaseListItems(items, view, "", options), [])
  }
  const wrongStage = buildRegistrationCaseListItems([{ ...parent, registrationTracks: [track({ id: "waiting", status: "waiting", workflowStatus: "waiting_current_class" })] }])
  assert.deepEqual(filterRegistrationCaseListItems(wrongStage, "inquiry", "", options), [], "another stage must not become a parent-only inquiry")
  assert.deepEqual(filterRegistrationCaseListItems(buildRegistrationCaseListItems([{ ...parent, type: "general" }]), "inquiry", "", options), [])
  for (const status of ["done", "canceled"]) {
    assert.equal(filterRegistrationCaseListItems(buildRegistrationCaseListItems([{ ...parent, status }]), "inquiry", "", options).length, 1, "retain SQL membership; do not invent a terminal-parent filter")
  }
})

test("one parent task projects to one case item while retaining every subject track", () => {
  const items = buildRegistrationCaseListItems([
    registrationCase({
      id: "case-1",
      studentName: "민지",
      registrationTracks: [
        track({ id: "eng", subject: "영어", status: "inquiry" }),
        track({ id: "math", subject: "수학", status: "level_test_scheduled" }),
      ],
    }),
  ])

  assert.equal(items.length, 1)
  assert.equal(items[0].key, "case-1")
  assert.deepEqual(items[0].tracks.map((item) => [item.trackId, item.subject, item.sourceIndex]), [
    ["eng", "영어", 0],
    ["math", "수학", 1],
  ])
})

test("one open case appears once in each of its non-completed views", () => {
  const items = buildRegistrationCaseListItems([
    registrationCase({
      id: "case-1",
      registrationTracks: [
        track({ id: "eng", status: "inquiry" }),
        track({ id: "math", subject: "수학", status: "waiting" }),
      ],
    }),
  ])

  assert.equal(filterRegistrationCaseListItems(items, "inquiry").length, 1)
  assert.equal(filterRegistrationCaseListItems(items, "waiting").length, 1)
  assert.equal(filterRegistrationCaseListItems(items, "closed").length, 0)
})

test("observation list groups all three states and derives four labels from scalar summary only", () => {
  const cases = [
    ["observation_requested", null, "예약 필요"],
    ["observation_requested", "scheduled", "청강 예약"],
    ["observation_feedback_pending", "attended_feedback_pending", "원장 확인 대기"],
    ["observation_completed", "completed", "청강 완료"],
  ]
  for (const [workflowStatus, observationCurrentStatus, label] of cases) {
    const items = buildRegistrationCaseListItems([
      registrationCase({
        id: `case-${label}`,
        registrationTracks: [track({
          id: `track-${label}`,
          workflowStatus,
          observationCurrentStatus,
          observationNearestScheduledAt: "2026-08-20T09:00:00Z",
          observationNearestPlace: "본관",
        })],
      }),
    ])
    const [item] = filterRegistrationCaseListItems(items, "observation")
    assert.equal(item.matchingTracks[0].viewKey, "observation")
    assert.deepEqual(getRegistrationObservationListSummary(item.matchingTracks[0]), {
      label,
      scheduledAt: "2026-08-20T09:00:00Z",
      place: "본관",
    })
    assert.equal(getRegistrationCaseTabCounts(items).observation, 1)
  }
  assert.equal(canOpenRegistrationCaseListItem({
    viewKey: "observation",
    matchingTracks: [{ observationSummaryVisible: false }],
  }), true, "concealed observation rows must still open the base registration case detail")
  assert.equal(canOpenRegistrationCaseListItem({
    viewKey: "observation",
    matchingTracks: [{ observationSummaryVisible: false }, { observationSummaryVisible: true }],
  }), true)
  assert.equal(canOpenRegistrationCaseListItem({
    viewKey: "waiting",
    matchingTracks: [{ observationSummaryVisible: false }],
  }), true)
})

test("level-test rows use active canonical appointments and collapse a shared reservation", async () => {
  const { getRegistrationCaseLevelTestAppointments } = await import(
    "../src/features/tasks/registration-case-list-model.ts"
  )
  assert.equal(typeof getRegistrationCaseLevelTestAppointments, "function")
  const items = buildRegistrationCaseListItems([
    registrationCase({
      id: "case-1",
      registration: {
        levelTestAt: "",
        levelTestPlace: "",
      },
      registrationTracks: [
        track({
          id: "eng",
          subject: "영어",
          workflowStatus: "level_test_requested",
          levelTestScheduledAt: "2026-08-10T06:00:00Z",
          levelTestPlace: "본관",
        }),
        track({
          id: "math",
          subject: "수학",
          workflowStatus: "level_test_requested",
          levelTestScheduledAt: "2026-08-10T06:00:00Z",
          levelTestPlace: "본관",
        }),
        track({
          id: "science",
          subject: "과학",
          workflowStatus: "level_test_requested",
          levelTestScheduledAt: "2026-08-11T09:00:00Z",
          levelTestPlace: "별관",
        }),
      ],
    }),
  ])
  const [levelTestCase] = filterRegistrationCaseListItems(items, "level_test")

  assert.deepEqual(
    getRegistrationCaseLevelTestAppointments(levelTestCase.matchingTracks),
    [
      {
        scheduledAt: "2026-08-10T06:00:00Z",
        place: "본관",
        subjects: ["영어", "수학"],
      },
      {
        scheduledAt: "2026-08-11T09:00:00Z",
        place: "별관",
        subjects: ["과학"],
      },
    ],
  )
})

test("same-view subject tracks remain in one case row and counts increment once", () => {
  const items = buildRegistrationCaseListItems([
    registrationCase({
      id: "case-1",
      registrationTracks: [
        track({ id: "eng", status: "consultation_waiting" }),
        track({ id: "math", subject: "수학", status: "visit_consultation_scheduled" }),
      ],
    }),
    registrationCase({
      id: "case-2",
      registrationTracks: [track({ id: "case-2-eng", status: "consultation_waiting" })],
    }),
  ])

  assert.deepEqual(getRegistrationCaseMatchedTracks(items[0], "consulting").map((item) => item.trackId), ["eng", "math"])
  assert.equal(filterRegistrationCaseListItems(items, "consulting").length, 2)
  assert.deepEqual(getRegistrationCaseTabCounts(items), {
    inquiry: 0,
    level_test: 0,
    consultation_requested: 2,
    consultation_completed: 0,
    waiting: 0,
    observation: 0,
    enrollment: 0,
    payment: 0,
    completed: 0,
    waiting_current_class: 0, waiting_opening: 0, registered: 0, not_registered: 0, inquiry_only: 0,
  })
})

test("mine consultation scope keeps only viewer-owned subjects in one case row", () => {
  const items = buildRegistrationCaseListItems([
    registrationCase({
      id: "case-1",
      registrationTracks: [
        track({
          id: "eng",
          subject: "영어",
          status: "visit_consultation_scheduled",
          directorProfileId: "director-me",
          directorName: "내 책임자",
          visitScheduledAt: "2026-08-03T10:00:00+09:00",
        }),
        track({
          id: "math",
          subject: "수학",
          status: "consultation_waiting",
          directorProfileId: "director-other",
          directorName: "다른 책임자",
          phoneReadyAt: "2026-08-02T09:00:00+09:00",
        }),
      ],
    }),
  ])

  const [mine] = filterRegistrationCaseListItems(items, "consultation_requested", "", {
    consultationOwnerId: "director-me",
  })

  assert.deepEqual(mine.matchingTracks.map((item) => item.trackId), ["eng"])
  assert.equal(mine.representativeTrack.trackId, "eng")
  assert.equal(mine.representativeSortValue, "2026-08-03T10:00:00+09:00")
  assert.deepEqual(
    filterRegistrationCaseListItems(items, "consultation_requested")[0].matchingTracks.map((item) => item.trackId),
    ["math", "eng"],
  )
})

test("mine consultation scope also filters completed subjects", () => {
  const items = buildRegistrationCaseListItems([
    registrationCase({
      id: "case-1",
      registrationTracks: [
        track({ id: "eng", workflowStatus: "consultation_completed", directorProfileId: "director-me" }),
        track({ id: "math", subject: "수학", workflowStatus: "consultation_completed", directorProfileId: "director-other" }),
      ],
    }),
  ])

  const [mine] = filterRegistrationCaseListItems(items, "consultation_completed", "", {
    consultationOwnerId: "director-me",
  })

  assert.deepEqual(mine.matchingTracks.map((item) => item.trackId), ["eng"])
  assert.equal(mine.representativeTrack.trackId, "eng")
})

test("mine consultation search excludes other-owner subject and consultation metadata", () => {
  const items = buildRegistrationCaseListItems([
    registrationCase({
      id: "case-1",
      registrationTracks: [
        track({ id: "eng", workflowStatus: "consultation_completed", directorProfileId: "director-me", directorName: "내 책임자" }),
        track({
          id: "math",
          subject: "수학",
          workflowStatus: "consultation_completed",
          directorProfileId: "director-other",
          directorName: "검색되면 안 됨",
          visitPlace: "다른 상담실",
        }),
      ],
    }),
  ])
  const options = { consultationOwnerId: "director-me" }

  assert.equal(filterRegistrationCaseListItems(items, "consultation_completed", "수학", options).length, 0)
  assert.equal(filterRegistrationCaseListItems(items, "consultation_completed", "검색되면 안 됨", options).length, 0)
  assert.equal(filterRegistrationCaseListItems(items, "consultation_completed", "다른 상담실", options).length, 0)
  assert.equal(filterRegistrationCaseListItems(items, "consultation_completed", "내 책임자", options).length, 1)
})

test("mine consultation scope is empty when the viewer ID is unavailable", () => {
  const items = buildRegistrationCaseListItems([
    registrationCase({
      id: "case-1",
      registrationTracks: [
        track({ id: "eng", status: "consultation_waiting", directorProfileId: "director-me" }),
      ],
    }),
  ])

  assert.equal(filterRegistrationCaseListItems(items, "consultation_requested", "", { consultationOwnerId: "" }).length, 0)
  assert.equal(filterRegistrationCaseListItems(items, "consultation_requested", "", { consultationOwnerId: null }).length, 0)
})

test("completed view projects completed subjects even when another subject remains active", () => {
  const items = buildRegistrationCaseListItems([
    registrationCase({ id: "empty" }),
    registrationCase({ id: "mixed", registrationTracks: [
      track({ id: "mixed-eng", status: "registered" }),
      track({ id: "mixed-math", subject: "수학", status: "waiting" }),
    ] }),
    registrationCase({ id: "closed", registrationTracks: [
      track({ id: "closed-eng", status: "registered" }),
      track({ id: "closed-math", subject: "수학", status: "not_registered" }),
    ] }),
  ])

  assert.deepEqual(filterRegistrationCaseListItems(items, "completed").map((item) => item.taskId), ["mixed", "closed"])
  assert.equal(getRegistrationCaseTabCounts(items).completed, 2)
})

test("consultation puts phone work before visits and sorts valid readiness times first", () => {
  const source = [
    registrationCase({ id: "visit", registrationTracks: [track({ id: "visit-track", status: "visit_consultation_scheduled", visitScheduledAt: "2026-07-30T10:00:00Z" })] }),
    registrationCase({ id: "late", registrationTracks: [track({ id: "late-track", status: "consultation_waiting", phoneReadyAt: "2026-07-12T10:00:00Z" })] }),
    registrationCase({ id: "early", registrationTracks: [track({ id: "early-track", status: "consultation_waiting", phoneReadyAt: "2026-07-12T09:00:00Z" })] }),
    registrationCase({ id: "invalid", registrationTracks: [track({ id: "invalid-track", status: "consultation_waiting", phoneReadyAt: "not-a-date" })] }),
    registrationCase({ id: "missing", registrationTracks: [track({ id: "missing-track", status: "consultation_waiting" })] }),
  ]
  const items = buildRegistrationCaseListItems(source)

  const result = filterRegistrationCaseListItems(items, "consulting")
  assert.deepEqual(result.map((item) => item.taskId), ["early", "late", "invalid", "missing", "visit"])
  assert.equal(result[0].representativeTrack.trackId, "early-track")
  assert.equal(result[0].representativeSortValue, "2026-07-12T09:00:00Z")
  assert.deepEqual(source.map((item) => item.id), ["visit", "late", "early", "invalid", "missing"])
})

test("consultation matching tracks use phone-first display order without mutating source items", () => {
  const items = buildRegistrationCaseListItems([
    registrationCase({
      id: "case-1",
      registrationTracks: [
        track({ id: "visit", status: "visit_consultation_scheduled", visitScheduledAt: "2026-07-16T10:00:00Z" }),
        track({ id: "phone", subject: "수학", status: "consultation_waiting", phoneReadyAt: "2026-07-15T10:00:00Z" }),
      ],
    }),
  ])

  const [result] = filterRegistrationCaseListItems(items, "consulting")
  assert.deepEqual(result.matchingTracks.map((item) => item.trackId), ["phone", "visit"])
  assert.equal(result.representativeTrack.trackId, "phone")
  assert.deepEqual(items[0].tracks.map((item) => item.trackId), ["visit", "phone"])
})

test("consultation sort ties use task IDs and do not mutate input", () => {
  const tasks = [
    registrationCase({ id: "case-b", registrationTracks: [track({ id: "b", status: "consultation_waiting", phoneReadyAt: "2026-07-12T09:00:00Z" })] }),
    registrationCase({ id: "case-a", registrationTracks: [
      track({ id: "a-inquiry", status: "inquiry" }),
      track({ id: "a", status: "consultation_waiting", phoneReadyAt: "2026-07-12T09:00:00Z" }),
    ] }),
  ]
  const items = buildRegistrationCaseListItems(tasks)

  assert.deepEqual(filterRegistrationCaseListItems(items, "consulting").map((item) => item.taskId), ["case-a", "case-b"])
  assert.deepEqual(items.map((item) => item.taskId), ["case-b", "case-a"])
})

test("search spans common identity and all subject labels but limits director and place to the selected view", () => {
  const items = buildRegistrationCaseListItems([
    registrationCase({
      id: "case-1",
      studentName: "김민지",
      registration: { parentPhone: "010-1234-5678", studentPhone: "010 9876 5432" },
      registrationTracks: [
        track({ id: "eng", subject: "영어", status: "inquiry", directorName: "문의 책임자", visitPlace: "문의실" }),
        track({ id: "math", subject: "수학", status: "consultation_waiting", directorName: "상담 책임자", visitPlace: "상담실" }),
      ],
    }),
  ])

  assert.equal(filterRegistrationCaseListItems(items, "inquiry", "김민지").length, 1)
  assert.equal(filterRegistrationCaseListItems(items, "inquiry", "01012345678").length, 1)
  assert.equal(filterRegistrationCaseListItems(items, "inquiry", "수학").length, 1)
  assert.equal(filterRegistrationCaseListItems(items, "consulting", "상담 책임자").length, 1)
  assert.equal(filterRegistrationCaseListItems(items, "inquiry", "상담 책임자").length, 0)
  assert.equal(filterRegistrationCaseListItems(items, "inquiry", "상담실").length, 0)
})

test("case track time values prefer active canonical consultation dates without a stage fallback", () => {
  assert.equal(getRegistrationCaseTrackTimeValue({ status: "consultation_waiting", stageEnteredAt: "stage", phoneReadyAt: "phone", visitScheduledAt: "visit" }), "phone")
  assert.equal(getRegistrationCaseTrackTimeValue({ status: "visit_consultation_scheduled", stageEnteredAt: "stage", phoneReadyAt: null, visitScheduledAt: "visit" }), "visit")
  assert.equal(getRegistrationCaseTrackTimeValue({ status: "waiting", stageEnteredAt: "stage", phoneReadyAt: null, visitScheduledAt: "visit" }), "visit")
  assert.equal(getRegistrationCaseTrackTimeValue({ status: "waiting", stageEnteredAt: "stage", phoneReadyAt: null, visitScheduledAt: "" }), "")
})

test("split views show only their own tracks and count each case once", () => {
  const cases = buildRegistrationCaseListItems([registrationCase({ id: "joint", registrationTracks: [
    track({id:"open-new",workflowStatus:"waiting_new_class"}),
    track({id:"open-next",workflowStatus:"waiting_next_opening"}),
    track({id:"current",workflowStatus:"waiting_current_class"}),
    track({id:"registered",workflowStatus:"registered"}),
    track({id:"not-registered",workflowStatus:"not_registered"}),
    track({id:"inquiry-only",workflowStatus:"inquiry_only"}),
  ]})])
  for(const [view,ids] of [
    ["waiting_opening",["open-new","open-next"]],["waiting_current_class",["current"]],
    ["registered",["registered"]],["not_registered",["not-registered"]],["inquiry_only",["inquiry-only"]],
    ["waiting",["open-new","open-next","current"]],["completed",["registered","not-registered","inquiry-only"]],
  ]){
    const [row]=filterRegistrationCaseListItems(cases,view)
    assert.deepEqual(row.matchingTracks.map(t=>t.trackId),ids)
    assert.equal(getRegistrationCaseTabCounts(cases)[view],1)
  }
})

test("legacy completion bookmarks follow the selected subject without changing list membership", () => {
  const cases = buildRegistrationCaseListItems([registrationCase({ id: "joint-closed", registrationTracks: [
    track({ id: "english", workflowStatus: "registered" }),
    track({ id: "math", subject: "수학", workflowStatus: "not_registered" }),
    track({ id: "science", subject: "과학", workflowStatus: "inquiry_only" }),
  ] })])
  const expected = [["english", "registered"], ["math", "not_registered"], ["science", "inquiry_only"]]
  for (const alias of ["completed", "closed"]) {
    const [row] = filterRegistrationCaseListItems(cases, alias)
    assert.deepEqual(row.matchingTracks.map(({ trackId }) => trackId), expected.map(([id]) => id))
    for (const [id, view] of expected) {
      assert.equal(getRegistrationInlineEditorViewKey(row, id), view)
      const [canonical] = filterRegistrationCaseListItems(cases, view)
      assert.equal(getRegistrationInlineEditorViewKey(canonical, id), view)
    }
    for (const id of [null, "no-matching-track"]) assert.equal(getRegistrationInlineEditorViewKey(row, id), "completed")
  }
  assert.equal(getRegistrationCaseTabCounts(cases).completed, 1)
  const waiting = buildRegistrationCaseListItems([registrationCase({ id: "joint-waiting", registrationTracks: [
    track({ id: "next", workflowStatus: "waiting_next_opening" }),
    track({ id: "current", subject: "수학", workflowStatus: "waiting_current_class" }),
  ] })])
  const [waitingRow] = filterRegistrationCaseListItems(waiting, "waiting")
  for (const id of ["next", "current"]) assert.equal(getRegistrationInlineEditorViewKey(waitingRow, id), "waiting")
})
