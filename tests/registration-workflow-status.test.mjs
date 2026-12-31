import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

const workflowStatusUrl = new URL(
  "../src/features/tasks/registration-workflow-status.js",
  import.meta.url,
)

async function loadWorkflowStatus() {
  return import(workflowStatusUrl)
}

test("fact-first v1 defines the fourteen-view order and keeps technical observation states", async () => {
  const {
    REGISTRATION_WORKFLOW_STATUSES,
    REGISTRATION_OBSERVATION_TRACK_WORKFLOW_STATUSES,
    REGISTRATION_WORKFLOW_STATUS_LABELS,
    REGISTRATION_WORKFLOW_VIEWS,
    getRegistrationWorkflowViewKey,
  } = await loadWorkflowStatus()

  assert.deepEqual(REGISTRATION_WORKFLOW_STATUSES, [
    "inquiry",
    "level_test_requested",
    "level_test_completed",
    "consultation_requested",
    "consultation_completed",
    "waiting_current_class",
    "waiting_new_class",
    "waiting_next_opening",
    "observation_requested",
    "enrollment_requested",
    "payment_in_progress",
    "registered",
    "not_registered",
    "inquiry_only",
  ])
  assert.deepEqual(REGISTRATION_OBSERVATION_TRACK_WORKFLOW_STATUSES, [
    ...REGISTRATION_WORKFLOW_STATUSES.slice(0, 9),
    "observation_booking_pending",
    "observation_feedback_pending",
    "observation_completed",
    ...REGISTRATION_WORKFLOW_STATUSES.slice(9),
  ])
  assert.equal(REGISTRATION_WORKFLOW_STATUS_LABELS.inquiry, "문의")
  assert.equal(REGISTRATION_WORKFLOW_STATUS_LABELS.observation_requested, "청강 신청")
  assert.equal(new Set(REGISTRATION_OBSERVATION_TRACK_WORKFLOW_STATUSES).size, REGISTRATION_OBSERVATION_TRACK_WORKFLOW_STATUSES.length)
  assert.equal(REGISTRATION_WORKFLOW_STATUS_LABELS.payment_in_progress, "등록 진행 중")
  assert.equal(REGISTRATION_WORKFLOW_STATUS_LABELS.waiting_next_opening, "개강예정반 대기")
  assert.deepEqual(REGISTRATION_WORKFLOW_VIEWS, [
    ["inquiry", "문의"], ["level_test_requested", "레벨테스트 신청"], ["level_test_completed", "레벨테스트 완료"], ["consultation_requested", "상담 신청"],
    ["consultation_completed", "상담 완료"], ["waiting_opening", "개강예정반 대기"],
    ["waiting_current_class", "현재수강반 대기"], ["observation_requested", "청강 신청"], ["observation_completed", "청강 완료"], ["enrollment", "등록 신청"],
    ["payment", "등록 진행 중"], ["registered", "등록 완료"], ["not_registered", "미등록"], ["inquiry_only", "문의만"],
  ])
  assert.equal(getRegistrationWorkflowViewKey("waiting_next_opening"), "waiting")
  assert.equal(getRegistrationWorkflowViewKey("observation_requested"), "observation")
  assert.equal(getRegistrationWorkflowViewKey("observation_feedback_pending"), "observation")
  assert.equal(getRegistrationWorkflowViewKey("observation_completed"), "observation")
  assert.equal(getRegistrationWorkflowViewKey("not_registered"), "completed")
  assert.equal(getRegistrationWorkflowViewKey("unexpected"), "inquiry")
})

test("legacy technical tracks map deterministically without inventing consultation completion", async () => {
  const { getRegistrationWorkflowStatusFromLegacyTrack } = await loadWorkflowStatus()

  assert.equal(getRegistrationWorkflowStatusFromLegacyTrack({ status: "migration_review" }), "inquiry")
  assert.equal(getRegistrationWorkflowStatusFromLegacyTrack({ status: "level_test_in_progress" }), "level_test_requested")
  assert.equal(getRegistrationWorkflowStatusFromLegacyTrack({ status: "consultation_waiting" }), "consultation_requested")
  assert.equal(getRegistrationWorkflowStatusFromLegacyTrack({ status: "waiting", waitingKind: "current_class" }), "waiting_current_class")
  assert.equal(getRegistrationWorkflowStatusFromLegacyTrack({ status: "waiting", waitingKind: "current_term_opening" }), "waiting_new_class")
  assert.equal(getRegistrationWorkflowStatusFromLegacyTrack({ status: "waiting", waitingKind: "next_term_opening" }), "waiting_next_opening")
  assert.equal(getRegistrationWorkflowStatusFromLegacyTrack({ status: "waiting", waitingKind: "" }), "waiting_new_class")
  assert.notEqual(getRegistrationWorkflowStatusFromLegacyTrack({ status: "consultation_waiting" }), "consultation_completed")
})

test("legacy status-option compatibility still distinguishes authorized staff from teachers", async () => {
  const { getRegistrationWorkflowStatusOptions } = await loadWorkflowStatus()

  const allStatuses = [
    "inquiry","level_test_requested","level_test_completed","consultation_requested","consultation_completed",
    "waiting_new_class","waiting_current_class","observation_requested","observation_completed","enrollment_requested",
    "payment_in_progress","registered","not_registered","inquiry_only",
  ]

  assert.deepEqual(
    getRegistrationWorkflowStatusOptions({
      viewerRole: "staff",
      viewerId: "staff-1",
      directorProfileId: "director-1",
    }).map(({ value }) => value),
    allStatuses,
  )
  assert.deepEqual(
    getRegistrationWorkflowStatusOptions({
      viewerRole: "teacher",
      viewerId: "director-1",
      directorProfileId: "director-1",
    }),
    [],
  )
  assert.deepEqual(
    getRegistrationWorkflowStatusOptions({
      viewerRole: "teacher",
      viewerId: "teacher-2",
      directorProfileId: "director-1",
    }),
    [],
  )
  assert.deepEqual(
    getRegistrationWorkflowStatusOptions({ viewerRole: "admin" }).map(({ value }) => value),
    allStatuses,
  )
})

test("generic workflow choices expose requested and completed observation while retaining retired states only as the current value", async () => {
  const {
    getRegistrationInlineWorkflowStatusOptions,
    getRegistrationWorkflowStatusOptions,
    isRegistrationObservationWorkflowStatus,
  } = await loadWorkflowStatus()

  for (const viewerRole of ["admin", "staff"]) {
    assert.deepEqual(
      getRegistrationWorkflowStatusOptions({ viewerRole })
        .filter(({ value }) => value.startsWith("observation_")).map(({ value }) => value),
      ["observation_requested", "observation_completed"],
    )
  }
  assert.deepEqual(getRegistrationInlineWorkflowStatusOptions({
    currentStatus: "observation_requested",
    viewerRole: "admin",
  }).map(({ value }) => value), getRegistrationWorkflowStatusOptions({ viewerRole: "admin" }).map(({ value }) => value))
  assert.deepEqual(getRegistrationInlineWorkflowStatusOptions({ currentStatus: "observation_completed", viewerRole: "teacher" }).map(({ value }) => value), ["observation_completed"])
  assert.equal(isRegistrationObservationWorkflowStatus("observation_completed"), true)
  assert.equal(isRegistrationObservationWorkflowStatus("enrollment_requested"), false)
})

test("the legacy inline-options helper still preserves current values and role restrictions", async () => {
  const { getRegistrationInlineWorkflowStatusOptions } = await loadWorkflowStatus()

  assert.deepEqual(
    getRegistrationInlineWorkflowStatusOptions({
      currentStatus: "enrollment_requested",
      viewerRole: "staff",
      viewerId: "staff-1",
      directorProfileId: "director-1",
    }).map(({ value }) => value),
    [
      "inquiry","level_test_requested","level_test_completed","consultation_requested","consultation_completed",
      "waiting_new_class","waiting_current_class","observation_requested","observation_completed","enrollment_requested",
      "payment_in_progress","registered","not_registered","inquiry_only",
    ],
  )

  assert.deepEqual(
    getRegistrationInlineWorkflowStatusOptions({
      currentStatus: "consultation_requested",
      viewerRole: "teacher",
      viewerId: "teacher-2",
      directorProfileId: "director-1",
    }).map(({ value }) => value),
    ["consultation_requested"],
  )
})

test("split tabs map historical facts while detail view exposes the unrestricted workflow status selector", async () => {
  const { REGISTRATION_WORKFLOW_VIEWS, getRegistrationInlineWorkflowStatusOptions, getRegistrationListLayoutView, getRegistrationWorkflowTabKey } = await loadWorkflowStatus()
  const labels = ["문의","레벨테스트 신청","레벨테스트 완료","상담 신청","상담 완료","개강예정반 대기","현재수강반 대기","청강 신청","청강 완료","등록 신청","등록 진행 중","등록 완료","미등록","문의만"]
  assert.deepEqual(REGISTRATION_WORKFLOW_VIEWS.map(([,label]) => label), labels)
  for (const currentStatus of ["inquiry_only","waiting_next_opening","observation_booking_pending","observation_feedback_pending"]) {
    const options = getRegistrationInlineWorkflowStatusOptions({viewerRole:"admin",currentStatus})
    assert.deepEqual(options.map(({label}) => label), labels)
    assert.ok(options.some(({value})=>value===currentStatus))
  }
  assert.equal(getRegistrationWorkflowTabKey("waiting_new_class"),"waiting_opening")
  assert.equal(getRegistrationWorkflowTabKey("waiting_next_opening"),"waiting_opening")
  assert.equal(getRegistrationWorkflowTabKey("waiting_current_class"),"waiting_current_class")
  assert.equal(getRegistrationWorkflowTabKey("inquiry_only"),"inquiry_only")
  for (const [status, tab, layout] of [
    ["level_test_requested", "level_test_requested", "level_test"],
    ["level_test_completed", "level_test_completed", "level_test"],
    ["observation_requested", "observation_requested", "observation"],
    ["observation_booking_pending", "observation_requested", "observation"],
    ["observation_feedback_pending", "observation_requested", "observation"],
    ["observation_completed", "observation_completed", "observation"],
  ]) {
    assert.equal(getRegistrationWorkflowTabKey(status), tab)
    assert.equal(getRegistrationListLayoutView(tab), layout)
  }
  const source = name => readFileSync(new URL("../src/features/tasks/" + name, import.meta.url), "utf8")
  const detail = source("registration-track-editor.tsx")
  const list = source("registration-case-list.tsx")
  assert.match(detail, /statusLabel: track\.id === activeTrackId \? statusLabel/u)
  assert.doesNotMatch(detail, /data-registration-workflow-status=/u)
  assert.match(detail, /data-registration-workflow-status-control=""/u)
  assert.match(detail, /async function changeWorkflowStatus/u)
  assert.match(detail, /getRegistrationInlineWorkflowStatusOptions/u)
  assert.match(detail, /setRegistrationWorkflowStatus/u)
  const tabs = source("registration-application-subject-tabs.tsx")
  assert.match(tabs, /data-registration-workflow-status[^>]*>\{track\.statusLabel\}/u)
  assert.match(tabs, /const selectedTrack = tracks\.find\(\(track\) => track\.id === value\)/u)
  assert.match(tabs, /\{tabList\}\s*<span role="status"[^>]*className="sr-only">\{selectedTrack\?\.statusLabel\}/u)
  assert.match(list, /<RegistrationTrackStatusBadge status=\{track\.workflowStatus\}/u)
  // List rows and workspace stay read-only without inline workflow status shortcuts.
  for (const section of [list, source("ops-task-workspace.tsx")]) {
    assert.doesNotMatch(section, /\b(?:changeWorkflowStatus|getRegistrationInlineWorkflowStatusOptions|setRegistrationWorkflowStatus|handleRegistrationWorkflowStatusChange)\b/u)
  }
})
