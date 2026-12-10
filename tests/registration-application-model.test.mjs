import assert from "node:assert/strict"
import test from "node:test"

const application = await import("../src/features/tasks/registration-application-model.ts")
const trackModel = await import("../src/features/tasks/registration-track-model.js")

const {
  REGISTRATION_ACTION_SECTION,
  REGISTRATION_APPLICATION_BODY_SECTION_ORDER,
  REGISTRATION_APPLICATION_SECTION_ORDER,
  getRegistrationApplicationAppointmentActionPlans,
  getRegistrationApplicationCaseEditableSections,
  getRegistrationApplicationProgress,
  getRegistrationApplicationSectionStates,
  getRegistrationApplicationTrackState,
  getRegistrationCreateCatalogState,
  resolveRegistrationCreateCatalogStatus,
  getRegistrationCreateSectionStates,
  getRegistrationCommonConflictRows,
  getRegistrationConsultationModeDraft,
  getRegistrationEnrollmentDirtyKey,
  getRegistrationSaveActionPresentation,
  beginRegistrationConflictComparison,
  canManageRegistrationObservationTrack,
  getRegistrationObservationRefreshPlan,
  resolveRegistrationWorkspaceWorkflowStatus,
  isRegistrationApplicationSectionContentDisabled,
  reconcileRegistrationEnrollmentDraft,
  reconcileRegistrationEditorDraft,
  resolveRegistrationApplicationFocusPanelId,
  settleRegistrationConflictComparison,
  updateRegistrationApplicationDirtyKeys,
} = application

test("requested observation stays visible while legacy confirmation statuses retain their saved fact workflow", () => {
  assert.equal(resolveRegistrationWorkspaceWorkflowStatus({
    workflowStatus: "observation_requested",
    observationReturnWorkflowStatus: "consultation_completed",
  }), "observation_requested")
  assert.equal(resolveRegistrationWorkspaceWorkflowStatus({
    workflowStatus: "observation_feedback_pending",
    observationReturnWorkflowStatus: "waiting_current_class",
  }), "waiting_current_class")
  assert.equal(resolveRegistrationWorkspaceWorkflowStatus({
    workflowStatus: "level_test_requested",
    observationReturnWorkflowStatus: null,
  }), "level_test_requested")
  assert.equal(resolveRegistrationWorkspaceWorkflowStatus({
    workflowStatus: "observation_feedback_pending",
    observationReturnWorkflowStatus: null,
    status: "waiting",
    waitingKind: "current_class",
  }), "waiting_current_class", "a missing observation return value must not remove the fact editors")
})

test("observation focus and refresh ownership fail closed across runtime, track switches, and close", () => {
  assert.equal(resolveRegistrationApplicationFocusPanelId({
    focusTrackId: "track-a",
    activeTrackId: "track-a",
    observationFocusAvailable: true,
    genericFocusPanelId: null,
  }), "registration-application-observation")
  assert.equal(resolveRegistrationApplicationFocusPanelId({
    focusTrackId: "track-a",
    activeTrackId: "track-a",
    observationFocusAvailable: false,
    genericFocusPanelId: null,
  }), null, "runtime0 observation deep links must not focus a hidden section")
  assert.equal(resolveRegistrationApplicationFocusPanelId({
    focusTrackId: "track-a",
    activeTrackId: "track-b",
    observationFocusAvailable: true,
    genericFocusPanelId: null,
  }), null, "a stale deep link must not focus the newly selected track")

  assert.deepEqual(getRegistrationObservationRefreshPlan({
    savedTaskId: "task-1",
    savedTrackId: "track-a",
    activeTaskId: "task-1",
    activeTrackId: "track-a",
  }), { loadManagerDetail: true, preferredTrackId: "track-a" })
  assert.deepEqual(getRegistrationObservationRefreshPlan({
    savedTaskId: "task-1",
    savedTrackId: "track-a",
    activeTaskId: "task-1",
    activeTrackId: "track-b",
  }), { loadManagerDetail: false, preferredTrackId: undefined })
  assert.deepEqual(getRegistrationObservationRefreshPlan({
    savedTaskId: "task-1",
    savedTrackId: "track-a",
    activeTaskId: null,
    activeTrackId: null,
  }), { loadManagerDetail: false, preferredTrackId: undefined })
})

test("observation booking authority includes only management staff and director admin accounts", () => {
  assert.equal(canManageRegistrationObservationTrack({
    viewerId: "staff-1",
    viewerRole: "staff",
    directorProfileId: null,
  }), true)
  assert.equal(canManageRegistrationObservationTrack({
    viewerId: "director-1",
    viewerRole: "teacher",
    directorProfileId: "director-1",
  }), false)
  assert.equal(canManageRegistrationObservationTrack({
    viewerId: "director-2",
    viewerRole: "teacher",
    directorProfileId: "director-1",
  }), false)
  assert.equal(canManageRegistrationObservationTrack({
    viewerId: null,
    viewerRole: "admin",
    directorProfileId: null,
  }), true)
})

test("consultation mode can switch a saved visit back to phone consultation", () => {
  assert.deepEqual(getRegistrationConsultationModeDraft({
    draftMode: null,
    savedMode: "phone",
  }), {
    mode: "phone",
    savedMode: "phone",
    dirty: false,
    phoneDisabled: false,
  })
  assert.deepEqual(getRegistrationConsultationModeDraft({
    draftMode: "visit",
    savedMode: "phone",
  }), {
    mode: "visit",
    savedMode: "phone",
    dirty: true,
    phoneDisabled: false,
  })
  assert.deepEqual(getRegistrationConsultationModeDraft({
    draftMode: "phone",
    savedMode: "visit",
  }), {
    mode: "phone",
    savedMode: "visit",
    dirty: true,
    phoneDisabled: false,
  })

  assert.deepEqual(getRegistrationConsultationModeDraft({
    draftMode: null,
    savedMode: "visit",
  }), {
    mode: "visit",
    savedMode: "visit",
    dirty: false,
    phoneDisabled: false,
  })
})

test("save action presentation keeps unchanged forms quiet and dirty forms actionable", () => {
  assert.deepEqual(getRegistrationSaveActionPresentation({
    dirty: false,
    actionLabel: "변경사항 저장",
  }), {
    disabled: true,
    emphasis: "muted",
    label: "저장됨",
  })
  assert.deepEqual(getRegistrationSaveActionPresentation({
    dirty: true,
    actionLabel: "변경사항 저장",
  }), {
    disabled: false,
    emphasis: "primary",
    label: "변경사항 저장",
  })
  assert.deepEqual(getRegistrationSaveActionPresentation({
    dirty: true,
    saving: true,
    actionLabel: "변경사항 저장",
  }), {
    disabled: true,
    emphasis: "primary",
    label: "저장 중",
  })
  assert.deepEqual(getRegistrationSaveActionPresentation({
    dirty: false,
    actionLabel: "등록 정보 저장",
    cleanLabel: "수업을 선택하세요",
  }), {
    disabled: true,
    emphasis: "muted",
    label: "수업을 선택하세요",
  })
})

test("visible application body excludes history while internal state retains it", () => {
  assert.deepEqual(REGISTRATION_APPLICATION_BODY_SECTION_ORDER, [
    "inquiry",
    "level_test",
    "consultation",
    "placement",
    "observation",
    "admission",
  ])
  assert.ok(REGISTRATION_APPLICATION_SECTION_ORDER.includes("history"))
})

test("observation is an independent application and progress section", () => {
  assert.deepEqual(REGISTRATION_APPLICATION_SECTION_ORDER, [
    "inquiry",
    "level_test",
    "consultation",
    "placement",
    "observation",
    "admission",
    "history",
  ])
  assert.deepEqual(
    getRegistrationApplicationProgress(
      "waiting",
      "",
      "observation_requested",
    ).map(({ key, state }) => [key, state]),
    [
      ["inquiry", "reached"],
      ["level_test", "reached"],
      ["consultation", "reached"],
      ["observation", "current"],
      ["waiting", "skipped"],
      ["registration", "upcoming"],
      ["admission", "upcoming"],
    ],
  )
})

function makeTrack(status, subject = "영어") {
  return {
    id: `track-${subject}-${status}`,
    taskId: "case-1",
    subject,
    status,
    legacy: false,
    directorProfileId: "director-1",
    directorName: "영어 원장",
    directorAssignmentSource: "default",
    directorAssignmentRuleKey: "fixture",
    waitingKind: "",
    levelTestRetakeDecision: "",
    migrationReviewRequired: status === "migration_review",
    stageEnteredAt: "2026-07-12T00:00:00Z",
    phoneReadyAt: null,
    phoneReadySource: null,
  }
}

const cases = [
  ["inquiry", "inquiry"],
  ["migration_review", "inquiry"],
  ["level_test_scheduled", "level_test"],
  ["level_test_in_progress", "level_test"],
  ["consultation_waiting", "consultation"],
  ["visit_consultation_scheduled", "consultation"],
  ["waiting", "placement"],
  ["enrollment_decided", "placement"],
  ["enrollment_processing", "admission"],
  ["registered", "placement"],
  ["not_registered", "placement"],
  ["inquiry_closed", "inquiry"],
]

const progressKeys = ["inquiry", "level_test", "consultation", "observation", "waiting", "registration", "admission"]

test("registration progress derives seven ordered steps from the active track status", () => {
  const expectedStatesByStatus = {
    inquiry: ["current", "upcoming", "upcoming", "upcoming", "upcoming", "upcoming", "upcoming"],
    level_test_scheduled: ["reached", "current", "upcoming", "upcoming", "upcoming", "upcoming", "upcoming"],
    consultation_waiting: ["reached", "reached", "current", "upcoming", "upcoming", "upcoming", "upcoming"],
    waiting: ["reached", "reached", "reached", "upcoming", "current", "upcoming", "upcoming"],
    enrollment_processing: ["reached", "reached", "reached", "skipped", "skipped", "reached", "current"],
  }

  for (const [status, expectedStates] of Object.entries(expectedStatesByStatus)) {
    const progress = getRegistrationApplicationProgress(status)
    assert.deepEqual(progress.map((step) => step.key), progressKeys, status)
    assert.deepEqual(progress.map((step) => step.state), expectedStates, status)
  }
})

test("registered completes all progress while closed outcomes terminate only their outcome step", () => {
  assert.deepEqual(
    getRegistrationApplicationProgress("registered").map((step) => step.state),
    ["complete", "complete", "complete", "skipped", "skipped", "complete", "complete"],
  )
  assert.deepEqual(
    getRegistrationApplicationProgress("not_registered").map((step) => step.state),
    ["reached", "reached", "reached", "skipped", "skipped", "terminal", "upcoming"],
  )
  assert.deepEqual(
    getRegistrationApplicationProgress("inquiry_closed").map((step) => step.state),
    ["terminal", "upcoming", "upcoming", "upcoming", "upcoming", "upcoming", "upcoming"],
  )
})

test("active registration track keeps a valid request and falls back after subject removal", () => {
  const tracks = [{ id: "english" }, { id: "math" }]
  assert.equal(application.resolveRegistrationActiveTrackId(tracks, "math"), "math")
  assert.equal(application.resolveRegistrationActiveTrackId(tracks, "removed"), "english")
  assert.equal(application.resolveRegistrationActiveTrackId([], "removed"), null)
})

test("every saved track status has one explicit current application section", () => {
  for (const [status, currentSection] of cases) {
    const state = getRegistrationApplicationTrackState({
      track: makeTrack(status),
      canManage: true,
      canCompleteConsultation: false,
    })
    assert.equal(state.currentSection, currentSection)
    assert.deepEqual(
      REGISTRATION_APPLICATION_SECTION_ORDER.filter((section) => state.sections[section].current),
      [currentSection],
    )
  }
})

test("management can edit saved information across every section without stage locks", () => {
  for (const status of ["inquiry", "consultation_waiting", "enrollment_decided", "registered"]) {
    const state = getRegistrationApplicationTrackState({
      track: makeTrack(status),
      canManage: true,
      canCompleteConsultation: false,
    })

    for (const section of REGISTRATION_APPLICATION_BODY_SECTION_ORDER) {
      assert.equal(state.sections[section].editable, true, `${status}:${section}`)
      assert.equal(state.sections[section].lockReason, "", `${status}:${section}`)
    }
    assert.equal(state.sections.history.editable, false, status)
  }
})

test("a viewer keeps every section value visible but cannot mutate a track", () => {
  const state = getRegistrationApplicationTrackState({
    track: makeTrack("consultation_waiting"),
    canManage: false,
    canCompleteConsultation: false,
  })

  assert.equal(state.currentSection, "consultation")
  for (const section of REGISTRATION_APPLICATION_SECTION_ORDER) {
    assert.equal(state.sections[section].editable, false, section)
    assert.ok(state.sections[section].lockReason, section)
  }
  assert.deepEqual(
    state.sections.consultation.actions,
    trackModel.getAllowedRegistrationTrackActions("consultation_waiting"),
  )
})

test("migration review exposes only its resolution action in inquiry", () => {
  const state = getRegistrationApplicationTrackState({
    track: makeTrack("migration_review"),
    canManage: true,
    canCompleteConsultation: false,
  })

  assert.deepEqual(state.sections.inquiry.actions, ["resolve_migration_review"])
  for (const section of REGISTRATION_APPLICATION_SECTION_ORDER.filter((section) => section !== "inquiry")) {
    assert.deepEqual(state.sections[section].actions, [], section)
  }
})

test("terminal reopen, add, and cancel actions stay in their approved sections", () => {
  const notRegistered = getRegistrationApplicationTrackState({ track: makeTrack("not_registered"), canManage: true, canCompleteConsultation: false })
  const inquiryClosed = getRegistrationApplicationTrackState({ track: makeTrack("inquiry_closed"), canManage: true, canCompleteConsultation: false })
  const registered = getRegistrationApplicationTrackState({ track: makeTrack("registered"), canManage: true, canCompleteConsultation: false })
  const admission = getRegistrationApplicationTrackState({ track: makeTrack("enrollment_processing"), canManage: true, canCompleteConsultation: false })

  assert.deepEqual(notRegistered.sections.placement.actions, ["reopen_track"])
  assert.deepEqual(inquiryClosed.sections.inquiry.actions, ["reopen_track"])
  assert.deepEqual(registered.sections.placement.actions, ["start_add_class", "cancel_enrollment"])
  assert.deepEqual(admission.sections.admission.actions, ["complete_enrollment", "cancel_admission_batch"])
})

test("history remains visible and read-only for every saved status", () => {
  for (const [status] of cases) {
    const history = getRegistrationApplicationTrackState({
      track: makeTrack(status),
      canManage: true,
      canCompleteConsultation: true,
    }).sections.history
    assert.equal(history.current, false, status)
    assert.equal(history.editable, false, status)
    assert.ok(history.lockReason, status)
    assert.deepEqual(history.actions, [], status)
  }
})

test("application actions are placed from the authoritative track action set", () => {
  for (const [status] of cases) {
    const state = getRegistrationApplicationTrackState({ track: makeTrack(status), canManage: true, canCompleteConsultation: false })
    const actual = REGISTRATION_APPLICATION_SECTION_ORDER.flatMap((section) => state.sections[section].actions)
    const allowed = trackModel.getAllowedRegistrationTrackActions(status)
    assert.deepEqual([...actual].sort(), [...allowed].sort())
    assert.notEqual(actual, allowed, "the model does not return the authority array itself")
    for (const action of actual) {
      const expectedSection = action === "reopen_track" && status === "not_registered"
        ? "placement"
        : REGISTRATION_ACTION_SECTION[action]
      assert.ok(state.sections[expectedSection].actions.includes(action), `${status}:${action}`)
    }
  }
})

test("create mode exposes every future section in a locked state", () => {
  const states = getRegistrationCreateSectionStates({
    subjects: ["영어", "수학"],
    draft: {
      subjectPlans: { 영어: "level_test", 수학: "direct_phone" },
      levelTestScheduledAt: "",
      levelTestPlace: "",
      visitScheduledAt: "",
      visitPlace: "",
      directorOverrides: {},
    },
    writable: true,
  })

  assert.equal(states.inquiry.editable, true)
  for (const section of REGISTRATION_APPLICATION_SECTION_ORDER.filter((section) => section !== "inquiry")) {
    assert.equal(states[section].editable, false, section)
    assert.ok(states[section].lockReason, section)
  }
})

test("create catalog state keeps inquiry writable while locking only catalog-owned consultation controls", () => {
  assert.deepEqual(getRegistrationCreateCatalogState({ status: "ready", error: "" }), {
    status: "ready",
    inquiryEditable: true,
    catalogControlsDisabled: false,
    showLocalStatus: false,
    showLocalRetry: false,
    lockReason: "",
  })
  assert.deepEqual(getRegistrationCreateCatalogState({ status: "loading", error: "" }), {
    status: "loading",
    inquiryEditable: true,
    catalogControlsDisabled: true,
    showLocalStatus: true,
    showLocalRetry: false,
    lockReason: "상담 책임자 선택 정보를 불러오는 중입니다",
  })
  assert.deepEqual(getRegistrationCreateCatalogState({ status: "partial", error: "" }), {
    status: "partial",
    inquiryEditable: true,
    catalogControlsDisabled: true,
    showLocalStatus: true,
    showLocalRetry: true,
    lockReason: "상담 책임자 선택 정보를 일부만 불러왔습니다. 다시 불러오세요.",
  })
  assert.deepEqual(getRegistrationCreateCatalogState({ status: "error", error: "선택 정보 일시 실패" }), {
    status: "error",
    inquiryEditable: true,
    catalogControlsDisabled: true,
    showLocalStatus: true,
    showLocalRetry: true,
    lockReason: "선택 정보 일시 실패",
  })
})

test("workspace option results distinguish authoritative loading partial and failure catalog states", () => {
  assert.equal(resolveRegistrationCreateCatalogStatus({ loading: true, error: "", directorCatalogStatus: "authoritative" }), "loading")
  assert.equal(resolveRegistrationCreateCatalogStatus({ loading: false, error: "", directorCatalogStatus: "authoritative" }), "ready")
  assert.equal(resolveRegistrationCreateCatalogStatus({ loading: false, error: "", directorCatalogStatus: "partial" }), "partial")
  assert.equal(resolveRegistrationCreateCatalogStatus({ loading: false, error: "permission denied", directorCatalogStatus: "error" }), "error")
  assert.equal(resolveRegistrationCreateCatalogStatus({ loading: false, error: "", directorCatalogStatus: null }), "loading")
})

test("mixed tracks keep an unauthorized sibling read-only while management edits remain available", () => {
  const english = getRegistrationApplicationTrackState({ track: makeTrack("consultation_waiting", "영어"), canManage: true, canCompleteConsultation: false })
  const mathematics = getRegistrationApplicationTrackState({ track: makeTrack("level_test_scheduled", "수학"), canManage: false, canCompleteConsultation: false })
  const aggregate = getRegistrationApplicationSectionStates({ tracks: [english, mathematics] })

  assert.equal(aggregate.consultation.current, true)
  assert.equal(aggregate.consultation.editable, true)
  assert.equal(aggregate.level_test.current, true)
  assert.equal(aggregate.level_test.editable, true)
  assert.equal(mathematics.sections.level_test.editable, false)
})

test("authorized destination actions unlock their owning sections without moving authority", () => {
  assert.equal(typeof getRegistrationApplicationTrackState, "function")
  const inquiry = getRegistrationApplicationTrackState({
    track: makeTrack("inquiry"),
    canManage: true,
    canCompleteConsultation: false,
  })
  const waiting = getRegistrationApplicationTrackState({
    track: makeTrack("waiting"),
    canManage: true,
    canCompleteConsultation: false,
  })

  assert.equal(inquiry.currentSection, "inquiry")
  assert.equal(inquiry.sections.level_test.editable, true)
  assert.equal(inquiry.sections.consultation.editable, true)
  assert.equal(inquiry.sections.placement.editable, true)
  assert.deepEqual(inquiry.sections.level_test.actions, ["schedule_level_test"])
  assert.deepEqual(inquiry.sections.consultation.actions, ["route_consultation"])
  assert.deepEqual(inquiry.sections.placement.actions, ["route_waiting"])
  assert.equal(waiting.sections.level_test.editable, true)
  assert.deepEqual(waiting.sections.level_test.actions, ["schedule_level_test"])
  assert.equal(inquiry.sections.history.editable, false)
  assert.deepEqual(inquiry.sections.history.actions, [])
})

test("destination action editability never unlocks a non-authorized sibling", () => {
  const authorized = getRegistrationApplicationTrackState({
    track: makeTrack("inquiry", "영어"),
    canManage: true,
    canCompleteConsultation: false,
  })
  const sibling = getRegistrationApplicationTrackState({
    track: makeTrack("inquiry", "수학"),
    canManage: false,
    canCompleteConsultation: false,
  })
  const aggregate = getRegistrationApplicationSectionStates({ tracks: [authorized, sibling] })

  assert.equal(aggregate.level_test.editable, true)
  assert.equal(authorized.sections.level_test.editable, true)
  assert.equal(sibling.sections.level_test.editable, false)
  assert.ok(sibling.sections.level_test.lockReason)
})

test("shared appointment actions group participants once per appointment id", () => {
  assert.equal(typeof getRegistrationApplicationAppointmentActionPlans, "function")
  const tracks = [makeTrack("level_test_scheduled", "영어"), makeTrack("level_test_scheduled", "수학")]
  const [english, mathematics] = tracks
  const plans = getRegistrationApplicationAppointmentActionPlans({
    tracks,
    appointments: [
      { id: "level-shared", kind: "level_test", status: "scheduled" },
      { id: "level-other", kind: "level_test", status: "completed" },
      { id: "visit-shared", kind: "visit_consultation", status: "scheduled" },
      { id: "visit-filtered", kind: "visit_consultation", status: "scheduled" },
    ],
    levelTests: [
      { appointmentId: "level-shared", trackId: english.id, status: "scheduled" },
      { appointmentId: "level-shared", trackId: mathematics.id, status: "scheduled" },
      { appointmentId: "level-other", trackId: english.id, status: "completed" },
      { appointmentId: "level-other", trackId: mathematics.id, status: "canceled" },
    ],
    consultations: [
      { appointmentId: "visit-shared", trackId: english.id, mode: "visit", status: "scheduled" },
      { appointmentId: "visit-shared", trackId: mathematics.id, mode: "visit", status: "scheduled" },
      { appointmentId: "visit-filtered", trackId: english.id, mode: "visit", status: "scheduled" },
      { appointmentId: "visit-filtered", trackId: mathematics.id, mode: "visit", status: "completed" },
      { appointmentId: "visit-filtered", trackId: mathematics.id, mode: "visit", status: "canceled" },
    ],
    actionableTrackIds: [mathematics.id],
  })

  assert.equal(plans.length, 4)
  assert.deepEqual(plans.map((plan) => plan.appointmentId), ["level-shared", "level-other", "visit-shared", "visit-filtered"])
  assert.deepEqual(plans[0].participantTrackIds, [english.id, mathematics.id])
  assert.deepEqual(plans[0].participantSubjects, ["영어", "수학"])
  assert.equal(plans[0].ownerTrackId, mathematics.id)
  assert.deepEqual(plans[1].participantTrackIds, [english.id])
  assert.deepEqual(plans[2].participantSubjects, ["영어", "수학"])
  assert.deepEqual(plans[3].participantTrackIds, [english.id])
})

test("existing appointment editor seed stays empty when status filtering produces no plan", () => {
  const tracks = [makeTrack("level_test_scheduled", "영어"), makeTrack("level_test_scheduled", "수학")]
  const plans = getRegistrationApplicationAppointmentActionPlans({
    tracks,
    appointments: [
      { id: "level-canceled", kind: "level_test", status: "canceled" },
      { id: "visit-no-scheduled", kind: "visit_consultation", status: "completed" },
    ],
    levelTests: [
      { appointmentId: "level-canceled", trackId: tracks[0].id, status: "canceled" },
    ],
    consultations: [
      { appointmentId: "visit-no-scheduled", trackId: tracks[1].id, mode: "visit", status: "completed" },
      { appointmentId: "visit-no-scheduled", trackId: tracks[0].id, mode: "visit", status: "canceled" },
    ],
  })

  assert.deepEqual(plans, [])
  assert.deepEqual(application.resolveRegistrationAppointmentEditorSeedTrackIds(plans, "level-canceled", tracks[0].id), [])
  assert.deepEqual(application.resolveRegistrationAppointmentEditorSeedTrackIds(plans, "visit-no-scheduled", tracks[1].id), [])
  assert.deepEqual(application.resolveRegistrationAppointmentEditorSeedTrackIds(plans, null, tracks[0].id), [tracks[0].id])
})

test("an open admission batch enables the case section for registered add-class work", () => {
  assert.equal(typeof getRegistrationApplicationCaseEditableSections, "function")
  const registered = getRegistrationApplicationTrackState({
    track: makeTrack("registered"),
    canManage: true,
    canCompleteConsultation: false,
  })
  const caseEditableSections = getRegistrationApplicationCaseEditableSections({
    canManage: true,
    admissionMessageEditable: false,
    admissionBatches: [{ status: "draft" }],
  })
  const aggregate = getRegistrationApplicationSectionStates({
    tracks: [registered],
    caseEditableSections,
  })

  assert.equal(registered.currentSection, "placement")
  assert.equal(registered.sections.admission.editable, true)
  assert.ok(caseEditableSections.includes("admission"))
  assert.equal(aggregate.admission.editable, true)
  assert.deepEqual(
    getRegistrationApplicationCaseEditableSections({
      canManage: true,
      admissionMessageEditable: false,
      admissionBatches: [{ status: "completed" }, { status: "canceled" }],
    }),
    ["inquiry"],
  )
})

test("an authorized shared appointment plan keeps its owning section operable", () => {
  const sections = getRegistrationApplicationCaseEditableSections({
    canManage: true,
    admissionMessageEditable: false,
    admissionBatches: [],
    appointmentActionSections: ["level_test", "consultation"],
  })

  assert.deepEqual(sections, ["inquiry", "level_test", "consultation"])
})

test("detail history keeps filters interactive while mutation and create-history controls stay locked", () => {
  assert.equal(typeof isRegistrationApplicationSectionContentDisabled, "function")
  assert.equal(isRegistrationApplicationSectionContentDisabled({ mode: "detail", section: "history", editable: false }), false)
  assert.equal(isRegistrationApplicationSectionContentDisabled({ mode: "create", section: "history", editable: false }), true)
  assert.equal(isRegistrationApplicationSectionContentDisabled({ mode: "detail", section: "admission", editable: false }), true)
})

test("dirty state adds and removes one key without clearing another subject or section", () => {
  const first = updateRegistrationApplicationDirtyKeys(new Set(), "inquiry:common", true)
  const second = updateRegistrationApplicationDirtyKeys(first, "level_test:track-track123", true)
  const third = updateRegistrationApplicationDirtyKeys(second, "inquiry:common", false)

  assert.deepEqual([...first], ["inquiry:common"])
  assert.deepEqual([...second], ["inquiry:common", "level_test:track-track123"])
  assert.deepEqual([...third], ["level_test:track-track123"])
})

test("dirty membership no-ops retain the same set identity", () => {
  const dirty = new Set(["inquiry:common"])

  assert.equal(updateRegistrationApplicationDirtyKeys(dirty, "inquiry:common", true), dirty)
  assert.equal(updateRegistrationApplicationDirtyKeys(dirty, "consultation:track-track123", false), dirty)
})

test("an inquiry draft survives a consultation reload until its own canonical revision changes", () => {
  const editedInquiry = { requestNote: "저장하지 않은 문의 메모" }
  let dirtyKeys = updateRegistrationApplicationDirtyKeys(new Set(), "inquiry:common", true)
  dirtyKeys = updateRegistrationApplicationDirtyKeys(dirtyKeys, "consultation:track-track123", true)

  const afterConsultationReload = reconcileRegistrationEditorDraft({
    currentDraft: editedInquiry,
    previousCanonicalKey: "case-1:common-3",
    nextCanonicalKey: "case-1:common-3",
    nextCanonicalDraft: { requestNote: "서버 문의 메모" },
  })
  dirtyKeys = updateRegistrationApplicationDirtyKeys(dirtyKeys, "consultation:track-track123", false)

  assert.equal(afterConsultationReload.draft, editedInquiry)
  assert.deepEqual([...dirtyKeys], ["inquiry:common"])

  const afterInquirySave = reconcileRegistrationEditorDraft({
    currentDraft: afterConsultationReload.draft,
    previousCanonicalKey: afterConsultationReload.canonicalKey,
    nextCanonicalKey: "case-1:common-4",
    nextCanonicalDraft: { requestNote: "저장된 문의 메모" },
  })
  dirtyKeys = updateRegistrationApplicationDirtyKeys(dirtyKeys, "inquiry:common", false)

  assert.deepEqual(afterInquirySave.draft, { requestNote: "저장된 문의 메모" })
  assert.equal(dirtyKeys.size, 0)
})

test("common revision conflicts retain attempted values beside canonical latest values", () => {
  const rows = getRegistrationCommonConflictRows({
    attempted: { studentName: "합성인물06", schoolGrade: "중2", requestNote: "내가 입력한 요청" },
    latest: { studentName: "합성인물06", schoolGrade: "중3", requestNote: "다른 담당자의 최신 요청" },
    labels: { studentName: "학생명", schoolGrade: "학년", requestNote: "요청 사항" },
  })

  assert.deepEqual(rows, [
    { field: "schoolGrade", label: "학년", attempted: "중2", latest: "중3" },
    { field: "requestNote", label: "요청 사항", attempted: "내가 입력한 요청", latest: "다른 담당자의 최신 요청" },
  ])
})

test("enrollment row and cancellation drafts keep independent stable owners", () => {
  const rowsKey = getRegistrationEnrollmentDirtyKey("track123", { kind: "rows" })
  const cancellationKey = getRegistrationEnrollmentDirtyKey("track123", { kind: "cancellation", enrollmentId: "enrollment456" })
  let dirty = updateRegistrationApplicationDirtyKeys(new Set(), rowsKey, true)
  dirty = updateRegistrationApplicationDirtyKeys(dirty, cancellationKey, true)

  assert.equal(rowsKey, "placement:enrollments-track123")
  assert.equal(cancellationKey, "placement:cancellation-track123-enrollment456")
  assert.deepEqual([...dirty], [rowsKey, cancellationKey])
})

test("clean enrollment rows adopt a newer canonical revision while dirty rows survive it", () => {
  const cleanRows = [{ clientKey: "enrollment-1", status: "planned", classId: "class-old" }]
  const latestRows = []
  const cleanResult = reconcileRegistrationEnrollmentDraft({
    currentDraft: cleanRows,
    currentBaseline: JSON.stringify(cleanRows),
    previousCanonicalKey: "enrollments-v1",
    nextCanonicalKey: "enrollments-v2",
    nextCanonicalDraft: latestRows,
  })

  assert.deepEqual(cleanResult, {
    draft: latestRows,
    baseline: JSON.stringify(latestRows),
    canonicalKey: "enrollments-v2",
  })

  const dirtyRows = [{ clientKey: "enrollment-1", status: "planned", classId: "class-local" }]
  const dirtyResult = reconcileRegistrationEnrollmentDraft({
    currentDraft: dirtyRows,
    currentBaseline: JSON.stringify(cleanRows),
    previousCanonicalKey: "enrollments-v1",
    nextCanonicalKey: "enrollments-v2",
    nextCanonicalDraft: latestRows,
  })

  assert.equal(dirtyResult.draft, dirtyRows)
  assert.equal(dirtyResult.baseline, JSON.stringify(cleanRows))
  assert.equal(dirtyResult.canonicalKey, "enrollments-v1")

  const afterLocalRevert = reconcileRegistrationEnrollmentDraft({
    currentDraft: cleanRows,
    currentBaseline: JSON.stringify(cleanRows),
    previousCanonicalKey: dirtyResult.canonicalKey,
    nextCanonicalKey: "enrollments-v2",
    nextCanonicalDraft: latestRows,
  })
  assert.deepEqual(afterLocalRevert.draft, latestRows)
  assert.equal(afterLocalRevert.canonicalKey, "enrollments-v2")
})

test("a conflict attempt remains available until a refresh actually succeeds", () => {
  const attempted = { profileId: "director-local", label: "내 선택" }
  const begun = beginRegistrationConflictComparison(attempted)

  assert.deepEqual(begun, {
    attempted,
    latestReady: false,
    refreshError: "",
  })

  const failed = settleRegistrationConflictComparison(begun, {
    succeeded: false,
    error: "최신 정보를 불러오지 못했습니다.",
  })
  assert.equal(failed.attempted, attempted)
  assert.equal(failed.latestReady, false)
  assert.equal(failed.refreshError, "최신 정보를 불러오지 못했습니다.")

  const retried = settleRegistrationConflictComparison(failed, { succeeded: true })
  assert.equal(retried.attempted, attempted)
  assert.equal(retried.latestReady, true)
  assert.equal(retried.refreshError, "")
})

test("progress stepper and active section honor decoupled workflowStatus even when legacy status remains inquiry", () => {
  const cases = [
    ["inquiry", { inquiry: "current", level_test: "upcoming", consultation: "upcoming", waiting: "upcoming", observation: "upcoming", registration: "upcoming", admission: "upcoming" }, "inquiry"],
    ["inquiry_only", { inquiry: "terminal", level_test: "upcoming", consultation: "upcoming", waiting: "upcoming", observation: "upcoming", registration: "upcoming", admission: "upcoming" }, "inquiry"],
    ["level_test_requested", { inquiry: "reached", level_test: "current", consultation: "upcoming", waiting: "upcoming", observation: "upcoming", registration: "upcoming", admission: "upcoming" }, "level_test"],
    ["consultation_requested", { inquiry: "reached", level_test: "reached", consultation: "current", waiting: "upcoming", observation: "upcoming", registration: "upcoming", admission: "upcoming" }, "consultation"],
    ["consultation_completed", { inquiry: "reached", level_test: "reached", consultation: "current", waiting: "upcoming", observation: "upcoming", registration: "upcoming", admission: "upcoming" }, "consultation"],
    ["waiting_current_class", { inquiry: "reached", level_test: "reached", consultation: "reached", waiting: "current", observation: "upcoming", registration: "upcoming", admission: "upcoming" }, "placement"],
    ["waiting_new_class", { inquiry: "reached", level_test: "reached", consultation: "reached", waiting: "current", observation: "upcoming", registration: "upcoming", admission: "upcoming" }, "placement"],
    ["waiting_next_opening", { inquiry: "reached", level_test: "reached", consultation: "reached", waiting: "current", observation: "upcoming", registration: "upcoming", admission: "upcoming" }, "placement"],
    ["observation_requested", { inquiry: "reached", level_test: "reached", consultation: "reached", waiting: "skipped", observation: "current", registration: "upcoming", admission: "upcoming" }, "observation"],
    ["observation_feedback_pending", { inquiry: "reached", level_test: "reached", consultation: "reached", waiting: "skipped", observation: "current", registration: "upcoming", admission: "upcoming" }, "observation"],
    ["observation_completed", { inquiry: "reached", level_test: "reached", consultation: "reached", waiting: "skipped", observation: "current", registration: "upcoming", admission: "upcoming" }, "observation"],
    ["enrollment_requested", { inquiry: "reached", level_test: "reached", consultation: "reached", waiting: "skipped", observation: "skipped", registration: "current", admission: "upcoming" }, "placement"],
    ["payment_in_progress", { inquiry: "reached", level_test: "reached", consultation: "reached", waiting: "skipped", observation: "skipped", registration: "reached", admission: "current" }, "admission"],
    ["registered", { inquiry: "complete", level_test: "complete", consultation: "complete", waiting: "skipped", observation: "skipped", registration: "complete", admission: "complete" }, "admission"],
    ["not_registered", { inquiry: "reached", level_test: "reached", consultation: "reached", waiting: "skipped", observation: "skipped", registration: "terminal", admission: "upcoming" }, "placement"],
  ]

  for (const [workflowStatus, expectedStates, expectedSection] of cases) {
    const progress = getRegistrationApplicationProgress("inquiry", null, workflowStatus)
    const actualStates = Object.fromEntries(progress.map((step) => [step.key, step.state]))
    assert.deepEqual(actualStates, expectedStates, `progress mismatch for workflowStatus=${workflowStatus}`)

    const trackState = getRegistrationApplicationTrackState({
      track: {
        ...makeTrack("inquiry"),
        workflowStatus,
      },
      canManage: true,
      canCompleteConsultation: true,
    })
    assert.equal(trackState.currentSection, expectedSection, `currentSection mismatch for workflowStatus=${workflowStatus}`)
    assert.equal(trackState.sections[expectedSection].current, true, `active section flag missing for workflowStatus=${workflowStatus}`)
  }
})

test("modal navigation and section title vocabulary follow the displayed progress without changing actions", () => {
  for (const [workflowStatus,key,label] of [
    ["consultation_requested","consultation","상담 신청"], ["consultation_completed","consultation","상담 완료"],
    ["waiting_current_class","waiting","현재반 대기"], ["waiting_next_opening","waiting","개강반 대기"],
    ["observation_booking_pending","observation","청강"], ["enrollment_requested","registration","등록 신청"],
    ["payment_in_progress","admission","등록 진행 중"], ["registered","admission","등록 완료"],
    ["not_registered","registration","미등록"], ["inquiry_only","inquiry","문의만"],
  ]) {
    const steps=getRegistrationApplicationProgress("inquiry", "", workflowStatus)
    const matched=steps.find(step=>step.key===key)
    assert.equal(matched.label,label)
    assert.ok(steps.findIndex(step=>step.key==="observation") < steps.findIndex(step=>step.key==="waiting"))
  }
})
