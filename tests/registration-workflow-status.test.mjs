import assert from "node:assert/strict"
import test from "node:test"

const workflowStatusUrl = new URL(
  "../src/features/tasks/registration-workflow-status.js",
  import.meta.url,
)

async function loadWorkflowStatus() {
  return import(workflowStatusUrl)
}

test("registration workflow exposes observation statuses and the twelve-view order", async () => {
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
    ...REGISTRATION_WORKFLOW_STATUSES.slice(0, 8),
    "observation_booking_pending",
    "observation_feedback_pending",
    "observation_completed",
    ...REGISTRATION_WORKFLOW_STATUSES.slice(8),
  ])
  assert.equal(REGISTRATION_WORKFLOW_STATUS_LABELS.inquiry, "문의")
  assert.equal(REGISTRATION_WORKFLOW_STATUS_LABELS.observation_requested, "청강")
  assert.equal(new Set(REGISTRATION_OBSERVATION_TRACK_WORKFLOW_STATUSES).size, REGISTRATION_OBSERVATION_TRACK_WORKFLOW_STATUSES.length)
  assert.equal(REGISTRATION_WORKFLOW_STATUS_LABELS.payment_in_progress, "등록 진행 중")
  assert.equal(REGISTRATION_WORKFLOW_STATUS_LABELS.waiting_next_opening, "개강반 대기")
  assert.deepEqual(REGISTRATION_WORKFLOW_VIEWS, [
    ["inquiry", "문의"], ["level_test", "레벨테스트"], ["consultation_requested", "상담 신청"],
    ["consultation_completed", "상담 완료"], ["waiting_opening", "개강반 대기"],
    ["waiting_current_class", "현재반 대기"], ["observation", "청강"], ["enrollment", "등록 신청"],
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

test("workflow status is one property with the same choices for every authorized writer", async () => {
  const { getRegistrationWorkflowStatusOptions } = await loadWorkflowStatus()

  const allStatuses = [
    "inquiry","level_test_requested","consultation_requested","consultation_completed",
    "waiting_new_class","waiting_current_class","observation_requested","enrollment_requested",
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

test("generic workflow choices expose requested observation and retain historic states only as the current value", async () => {
  const {
    getRegistrationInlineWorkflowStatusOptions,
    getRegistrationWorkflowStatusOptions,
    isRegistrationObservationWorkflowStatus,
  } = await loadWorkflowStatus()

  for (const viewerRole of ["admin", "staff"]) {
    assert.deepEqual(
      getRegistrationWorkflowStatusOptions({ viewerRole })
        .filter(({ value }) => value.startsWith("observation_")).map(({ value }) => value),
      ["observation_requested"],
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

test("inline status choices retain the current value and expose the full property to authorized writers", async () => {
  const { getRegistrationInlineWorkflowStatusOptions } = await loadWorkflowStatus()

  assert.deepEqual(
    getRegistrationInlineWorkflowStatusOptions({
      currentStatus: "enrollment_requested",
      viewerRole: "staff",
      viewerId: "staff-1",
      directorProfileId: "director-1",
    }).map(({ value }) => value),
    [
      "inquiry","level_test_requested","consultation_requested","consultation_completed",
      "waiting_new_class","waiting_current_class","observation_requested","enrollment_requested",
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

test("row status choices and top tabs share the requested order, even when the last status is selected", async () => {
  const { REGISTRATION_WORKFLOW_VIEWS, getRegistrationInlineWorkflowStatusOptions, getRegistrationWorkflowTabKey } = await loadWorkflowStatus()
  const labels = ["문의","레벨테스트","상담 신청","상담 완료","개강반 대기","현재반 대기","청강","등록 신청","등록 진행 중","등록 완료","미등록","문의만"]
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
})
