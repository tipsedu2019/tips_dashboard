import * as fixtureFlag from "../src/features/tasks/registration-track-fixture-flag.ts"
import * as appointmentDraft from "../src/features/tasks/registration-appointment-draft.ts"
import * as visitAppointment from "../src/features/tasks/registration-visit-appointment.ts"
import * as seoulDateTime from "../src/lib/seoul-datetime-input.ts"
import { REGISTRATION_SYNTHETIC_PHONES } from "../src/features/tasks/registration-track-fixtures.ts"
import { isValidRegistrationMobilePhone, normalizeRegistrationPhone } from "../src/features/tasks/registration-workflow.js"
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import test from "node:test"
import vm from "node:vm"

import ts from "typescript"
import {
  ACADEMIC_SUBJECT_VALUES,
  parseAcademicSubject,
  sortAcademicSubjects,
} from "../src/lib/academic-subject-registry.ts"
import {
  REGISTRATION_WORKFLOW_STATUSES,
  getRegistrationWorkflowStatusFromLegacyTrack,
} from "../src/features/tasks/registration-workflow-status.js"
import {
  createRegistrationNotificationProcessingReadinessLoader,
} from "../src/features/tasks/registration-notification-processing-readiness.ts"
import {
  EMPTY_REGISTRATION_OBSERVATION_SUMMARY,
  normalizeRegistrationObservationSummary,
} from "../src/features/tasks/registration-observation-model.ts"
import {
  activateRegistrationObservationRuntime,
  correctRegistrationObservationFeedback,
  decideRegistrationObservation,
  loadRegistrationObservationFeedback,
  submitRegistrationObservationFeedback,
} from "../src/features/tasks/registration-observation-service.ts"
import {
  probeRegistrationObservationRuntime as probeRegistrationObservationRuntimeClient,
} from "../src/features/tasks/registration-observation-runtime-probe.ts"
import {
  isRegistrationCustomerMessageSingleSourceKind,
} from "../src/features/tasks/registration-customer-message-contract.ts"
import { createRegistrationDetailObservation } from "../src/features/tasks/registration-detail-observation.ts"

const academicSubjectRegistry = {
  ACADEMIC_SUBJECT_VALUES,
  parseAcademicSubject,
  sortAcademicSubjects,
}

const fixtureUrl = new URL("../src/features/tasks/registration-track-fixtures.ts", import.meta.url)
const fixtureRuntimeUrl = new URL("../src/features/tasks/registration-track-fixture-runtime.ts", import.meta.url)
const caseListModelUrl = new URL("../src/features/tasks/registration-case-list-model.ts", import.meta.url)
const workspaceUrl = new URL("../src/features/tasks/ops-task-workspace.tsx", import.meta.url)
const serviceUrl = new URL("../src/features/tasks/registration-track-service.ts", import.meta.url)
const opsServiceUrl = new URL("../src/features/tasks/ops-task-service.ts", import.meta.url)
const notificationUrl = new URL("../src/features/tasks/registration-consultation-notification.js", import.meta.url)
const historyModelUrl = new URL("../src/features/tasks/registration-track-history.js", import.meta.url)

async function loadTsModule(url) {
  const source = await readFile(url, "utf8")
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText
  const sandboxModule = { exports: {} }
  vm.runInNewContext(compiled, {
    module: sandboxModule,
    exports: sandboxModule.exports,
    structuredClone,
    setTimeout,
    clearTimeout,
    require(specifier) {
      if (specifier === "./registration-track-fixture-flag.ts") return fixtureFlag
      if (specifier === "./registration-visit-appointment.ts") return visitAppointment
      if (specifier === "../../lib/seoul-datetime-input.ts") return seoulDateTime
      if (specifier === "./registration-level-test-place.ts") {
        return {
          normalizeRegistrationLevelTestPlace(value) {
            const normalized = String(value ?? "").trim()
            return ["본관", "별관"].includes(normalized) ? normalized : null
          },
        }
      }
      if (specifier === "./registration-workflow-status.js") {
        return {
          REGISTRATION_WORKFLOW_STATUSES,
          getRegistrationWorkflowStatusFromLegacyTrack,
        }
      }
      if (specifier === "./registration-customer-message-contract.ts") {
        return { isRegistrationCustomerMessageSingleSourceKind }
      }
      if (specifier === "../../lib/academic-subject-registry.ts") return academicSubjectRegistry
      throw new Error(`unexpected require: ${specifier}`)
    },
  })
  return sandboxModule.exports
}

async function loadTsModuleWithContext(url) {
  const source = await readFile(url, "utf8")
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText
  const sandboxModule = { exports: {} }
  const context = {
    module: sandboxModule,
    exports: sandboxModule.exports,
    structuredClone,
    setTimeout,
    clearTimeout,
    require(specifier) {
      if (specifier === "./registration-track-fixture-flag.ts") return fixtureFlag
      throw new Error(`unexpected require: ${specifier}`)
    },
  }
  vm.runInNewContext(compiled, context)
  return { exports: sandboxModule.exports, context }
}

async function loadFixtureModule() {
  return loadTsModule(fixtureUrl)
}

async function loadFixtureRuntimeModule() {
  return loadTsModule(fixtureRuntimeUrl)
}

async function loadCaseListModel() {
  return import(caseListModelUrl.href)
}

async function loadRegistrationHistoryModel() {
  return import(historyModelUrl.href)
}

async function loadServiceBoundary({
  fixtureVersion = null,
  fixtureObservationClient = null,
  fixtureCalendarRows = null,
  executeFixtureAction = () => null,
  databaseIntakeState = { available: false, version: 0 },
  rpcResult = { data: {}, error: null },
} = {}) {
  const source = await readFile(serviceUrl, "utf8")
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText
  const calls = { calendarBuilds: [], databaseProbe: 0, fixtureActions: [], rpc: [] }
  const sandboxModule = { exports: {} }
  const fixtureRuntime = {
    executeRegistrationSubjectTrackFixtureAction(type, payload) {
      calls.fixtureActions.push([type, payload])
      return executeFixtureAction(type, payload)
    },
    loadRegistrationSubjectTrackFixtureCase: () => null,
    loadRegistrationSubjectTrackFixtureAppointmentCalendarRows: () => fixtureCalendarRows,
    loadRegistrationSubjectTrackFixtureOptionData: () => null,
    loadRegistrationSubjectTrackFixtureIntakeRuntimeVersion: () => fixtureVersion,
    loadRegistrationSubjectTrackFixtureObservationClient: () => fixtureObservationClient,
  }
  const supabase = {
    from() {
      throw new Error("unexpected fixture-first query")
    },
    rpc(name, args) {
      calls.rpc.push([name, args])
      return Promise.resolve(rpcResult)
    },
  }

  vm.runInNewContext(compiled, {
    module: sandboxModule,
    exports: sandboxModule.exports,
    structuredClone,
    setTimeout,
    clearTimeout,
    require(specifier) {
      if (specifier === "./registration-appointment-draft") return appointmentDraft
      if (specifier === "@/lib/supabase") return { supabase }
      if (specifier === "./registration-detail-observation.ts") return { createRegistrationDetailObservation }
      if (specifier === "@/lib/public-classes-cache-invalidation.js") {
        return { invalidatePublicClassesCacheAfterMutation: async () => undefined }
      }
      if (specifier === "./registration-appointment-calendar-model") {
        return {
          buildRegistrationAppointmentCalendarItems(rows, options) {
            calls.calendarBuilds.push([rows, options])
            return rows.map((row) => ({
              id: `registration-appointment:${row.appointment_id}`,
              appointmentId: row.appointment_id,
            }))
          },
        }
      }
      if (specifier === "./registration-track-fixture-runtime") return fixtureRuntime
      if (specifier === "./registration-intake-runtime-probe") {
        return {
          probeRegistrationIntakeWorkflowRuntime() {
            calls.databaseProbe += 1
            return Promise.resolve(databaseIntakeState)
          },
          resetRegistrationIntakeWorkflowRuntimeProbe() {},
        }
      }
      if (specifier === "./registration-runtime-probe") {
        return {
          probeRegistrationSubjectTrackRuntime: async () => ({ mode: "ready", version: 1 }),
          invalidateRegistrationSubjectTrackRuntimeAfterReadyFailure(error) { throw error },
        }
      }
      if (specifier === "./registration-observation-model.ts") {
        return {
          EMPTY_REGISTRATION_OBSERVATION_SUMMARY,
          normalizeRegistrationObservationSummary,
        }
      }
      if (specifier === "./registration-observation-service.ts") {
        return {
          loadRegistrationObservationFeedback() {
            throw new Error("unexpected observation feedback load")
          },
          loadRegistrationObservationManagerDetail() {
            throw new Error("unexpected observation manager detail load")
          },
        }
      }
      if (specifier === "./registration-observation-runtime-probe.ts") {
        return {
          probeRegistrationObservationRuntime: probeRegistrationObservationRuntimeClient,
        }
      }
      if (specifier === "./registration-notification-processing-readiness") {
        return { createRegistrationNotificationProcessingReadinessLoader }
      }
      if (specifier === "./registration-visit-appointment.ts") return visitAppointment
      if (specifier === "../../lib/seoul-datetime-input.ts") return seoulDateTime
      if (specifier === "./registration-level-test-place.ts") {
        return {
          normalizeRegistrationLevelTestPlace(value) {
            const normalized = String(value ?? "").trim()
            return ["본관", "별관"].includes(normalized) ? normalized : null
          },
        }
      }
      if (specifier === "./registration-workflow-status.js") {
        return {
          REGISTRATION_WORKFLOW_STATUSES,
          getRegistrationWorkflowStatusFromLegacyTrack,
        }
      }
      if (specifier === "../../lib/academic-subject-registry.ts") return academicSubjectRegistry
      throw new Error(`unexpected require: ${specifier}`)
    },
  })
  return { service: sandboxModule.exports, calls }
}

function initialWorkflowInput(overrides = {}) {
  return {
    studentName: "신규학생",
    schoolGrade: "고1",
    schoolName: "중앙고",
    parentPhone: REGISTRATION_SYNTHETIC_PHONES.parent,
    studentPhone: REGISTRATION_SYNTHETIC_PHONES.searchStudent,
    campus: "본관",
    inquiryAt: "2026-07-13T08:30:00+09:00",
    subjects: ["수학", "영어"],
    requestNote: "첫 문의",
    priority: "high",
    subjectPlans: { 수학: "direct_phone", 영어: "level_test" },
    levelTestAppointment: {
      scheduledAt: "2026-07-14T10:00:00+09:00",
      place: "본관",
      subjects: ["영어"],
    },
    visitAppointment: null,
    directorOverrides: {},
    requestKey: "fixture-intake-create",
    ...overrides,
  }
}

function plain(value) {
  return JSON.parse(JSON.stringify(value))
}

function fixtureObservationRpc(client, name, args) {
  return client.rpc(name, args).abortSignal({ fixture: true }).retry(false)
}

function activateFixtureObservation(client, requestKey) {
  return activateRegistrationObservationRuntime(client, {
    expectedCurrentVersion: 0,
    requestKey,
  })
}

function ensureFixtureObservationReady(client, getState, requestKey) {
  if (getState().observation.runtimeVersion === 1) return Promise.resolve(null)
  return activateFixtureObservation(client, requestKey)
}

test("synthetic contacts preserve mobile validation, distinct lookup identities, and formatting aliases", async () => {
  const phones = Object.values(REGISTRATION_SYNTHETIC_PHONES)
  const normalized = phones.map((phone) => phone.replace(/\D/g, ""))
  assert.equal(new Set(phones).size, 7, "raw fixture spellings remain distinct")
  assert.equal(new Set(normalized).size, 5, "formatted contacts retain their numeric identity")
  for (const phone of normalized) {
    assert.equal(isValidRegistrationMobilePhone(phone), true, "fixture contact must pass the existing format contract")
    assert.equal(phone.length, 11)
  }
  assert.equal(REGISTRATION_SYNTHETIC_PHONES.parentFormatted.replace(/\D/g, ""), REGISTRATION_SYNTHETIC_PHONES.parent)
  assert.equal(REGISTRATION_SYNTHETIC_PHONES.searchStudentFormatted.replace(/\D/g, ""), REGISTRATION_SYNTHETIC_PHONES.searchStudent)
  assert.notEqual(REGISTRATION_SYNTHETIC_PHONES.parent, REGISTRATION_SYNTHETIC_PHONES.student)
  for (const formatted of [REGISTRATION_SYNTHETIC_PHONES.parentFormatted, REGISTRATION_SYNTHETIC_PHONES.searchStudentFormatted, REGISTRATION_SYNTHETIC_PHONES.searchOtherParentFormatted]) {
    const spaced = formatted.replaceAll("-", " ")
    assert.equal(isValidRegistrationMobilePhone(formatted), true)
    assert.equal(isValidRegistrationMobilePhone(spaced), true)
    assert.equal(normalizeRegistrationPhone(spaced), normalizeRegistrationPhone(formatted))
    assert.equal(normalizeRegistrationPhone(formatted.replace(/\D/g, "")), formatted)
  }
  assert.equal(normalizeRegistrationPhone(""), "")
  assert.equal(isValidRegistrationMobilePhone(""), false)
  const fixture = await loadFixtureModule()
  const state = fixture.createRegistrationSubjectTrackFixtureState()
  const detail = Object.values(state.caseDetails)[0]
  assert.equal(detail.task.registration.parentPhone, REGISTRATION_SYNTHETIC_PHONES.parent)
  assert.equal(detail.task.registration.studentPhone, REGISTRATION_SYNTHETIC_PHONES.student)
})

test("fixture gate is exact and production always ignores the query", async () => {
  const {
    REGISTRATION_SUBJECT_TRACK_FIXTURE_QUERY_VALUE,
    shouldEnableRegistrationSubjectTrackFixture,
  } = await loadFixtureRuntimeModule()

  assert.equal(REGISTRATION_SUBJECT_TRACK_FIXTURE_QUERY_VALUE, "registration-subject-tracks")
  assert.equal(shouldEnableRegistrationSubjectTrackFixture("development", "registration-subject-tracks"), true)
  assert.equal(shouldEnableRegistrationSubjectTrackFixture("test", "registration-subject-tracks"), true)
  assert.equal(shouldEnableRegistrationSubjectTrackFixture("production", "registration-subject-tracks"), false)
  assert.equal(shouldEnableRegistrationSubjectTrackFixture(undefined, "registration-subject-tracks"), false)
  assert.equal(shouldEnableRegistrationSubjectTrackFixture("staging", "registration-subject-tracks"), false)
  assert.equal(shouldEnableRegistrationSubjectTrackFixture("development", "registration-subject-tracks-extra"), false)
  assert.equal(shouldEnableRegistrationSubjectTrackFixture("development", ""), false)
})

test("fixture track summaries expose the inert observation summary scalars", async () => {
  const fixture = await loadFixtureModule()
  const state = fixture.createRegistrationSubjectTrackFixtureState()
  const firstTrack = Object.values(state.caseDetails)[0].tracks[0]

  assert.deepEqual(plain({
    observationAttemptCount: firstTrack.observationAttemptCount,
    observationCurrentId: firstTrack.observationCurrentId,
    observationCurrentStatus: firstTrack.observationCurrentStatus,
    observationCurrentAppointmentId: firstTrack.observationCurrentAppointmentId,
    observationNearestScheduledAt: firstTrack.observationNearestScheduledAt,
    observationNearestPlace: firstTrack.observationNearestPlace,
    observationNotificationRevision: firstTrack.observationNotificationRevision,
    observationRevision: firstTrack.observationRevision,
    observationFeedbackRevision: firstTrack.observationFeedbackRevision,
  }), {
    observationAttemptCount: 0,
    observationCurrentId: null,
    observationCurrentStatus: null,
    observationCurrentAppointmentId: null,
    observationNearestScheduledAt: null,
    observationNearestPlace: null,
    observationNotificationRevision: null,
    observationRevision: null,
    observationFeedbackRevision: null,
  })
})

test("fixture observation runtime and readiness start at zero", async () => {
  const fixture = await loadFixtureModule()
  const state = fixture.createRegistrationSubjectTrackFixtureState()

  assert.equal(state.observation.runtimeVersion, 0)
  assert.equal(state.observation.schemaReadiness.runtimeVersion, 0)
})

test("fixture service probe reads the actual observation runtime through activation", async () => {
  const fixture = await loadFixtureModule()
  let state = fixture.createRegistrationSubjectTrackFixtureState()
  state = {
    ...state,
    observation: {
      ...state.observation,
      runtimeVersion: 0,
      schemaReadiness: { ...state.observation.schemaReadiness, runtimeVersion: 0 },
    },
  }
  const adapter = fixture.createRegistrationSubjectTrackFixtureAdapter({
    getState: () => state,
    replaceState: (next) => { state = next },
  })
  const boundary = await loadServiceBoundary({
    fixtureVersion: 1,
    fixtureObservationClient: adapter.observationClient,
  })

  assert.deepEqual(
    plain(await boundary.service.probeRegistrationObservationRuntime()),
    { runtimeVersion: 0, available: false },
  )
  assert.deepEqual(boundary.calls.rpc, [])

  const activated = await activateFixtureObservation(
    adapter.observationClient,
    "fixture-observation-activate-runtime",
  )
  assert.equal(activated.runtimeVersion, 1)
  assert.equal(activated.readiness.runtimeVersion, 0)
  assert.equal(state.observation.runtimeVersion, 1)
  assert.equal(state.observation.schemaReadiness.runtimeVersion, 1)
  assert.deepEqual(
    plain(await boundary.service.probeRegistrationObservationRuntime()),
    { runtimeVersion: 1, available: true },
  )
  assert.deepEqual(boundary.calls.rpc, [])
})

test("fixture observation client replays an exact request key without a second revision", async () => {
  const fixture = await loadFixtureModule()
  let state = fixture.createRegistrationSubjectTrackFixtureState()
  const runtime = {
    getState: () => state,
    replaceState: (next) => { state = next },
  }
  const adapter = fixture.createRegistrationSubjectTrackFixtureAdapter(runtime)
  const client = adapter.observationClient
  await ensureFixtureObservationReady(
    client,
    () => state,
    "fixture-observation-activate-replay",
  )
  const input = {
    p_track_id: "20000000-0000-4000-8000-000000000001",
    p_expected_workflow_revision: 7,
    p_request_key: "fixture-observation-enter-1",
  }

  const first = await client
    .rpc("enter_registration_observation_v1", input)
    .abortSignal({ fixture: true })
    .retry(false)
  const afterFirst = plain(first)
  const revisionAfterFirst = state.observation.managerDetails[input.p_track_id].track.workflowRevision
  const replay = await client
    .rpc("enter_registration_observation_v1", input)
    .abortSignal({ fixture: true })
    .retry(false)

  assert.deepEqual(plain(replay), afterFirst)
  assert.equal(revisionAfterFirst, 8)
  assert.equal(state.observation.managerDetails[input.p_track_id].track.workflowRevision, 8)
  assert.equal(state.observation.receipts[input.p_request_key].requestKey, input.p_request_key)

  await assert.rejects(
    Promise.resolve(client
      .rpc("enter_registration_observation_v1", {
        ...input,
        p_expected_workflow_revision: 8,
      })
      .abortSignal({ fixture: true })
      .retry(false)),
    /registration_observation_request_key_conflict/,
  )
})

test("fixture observation withdrawal rejects stale decision revisions before correction", async () => {
  const fixture = await loadFixtureModule()
  let state = fixture.createRegistrationSubjectTrackFixtureState()
  const runtime = {
    getState: () => state,
    replaceState: (next) => { state = next },
  }
  const client = fixture.createRegistrationSubjectTrackFixtureAdapter(runtime).observationClient
  await ensureFixtureObservationReady(
    client,
    () => state,
    "fixture-observation-activate-withdrawal",
  )
  const trackId = "20000000-0000-4000-8000-000000000001"

  await client.rpc("enter_registration_observation_v1", {
    p_track_id: trackId,
    p_expected_workflow_revision: 7,
    p_request_key: "fixture-observation-enter-correction",
  }).abortSignal({ fixture: true }).retry(false)
  const booking = await client.rpc("save_registration_observation_booking_v1", {
    p_track_id: trackId,
    p_observation_id: null,
    p_class_id: "20000000-0000-4000-8000-000000000003",
    p_session_authority: "normalized",
    p_class_lesson_session_id: "20000000-0000-4000-8000-000000000004",
    p_legacy_session_key: null,
    p_expected_workflow_revision: 8,
    p_expected_appointment_notification_revision: null,
    p_expected_observation_revision: null,
    p_request_key: "fixture-observation-book-correction",
  }).abortSignal({ fixture: true }).retry(false)
  const attempt = {
    ...plain(booking.data.observation),
    appointmentStatus: "completed",
    status: "completed",
    decisionKind: "re_observation",
    revision: 2,
    feedbackRevision: 1,
  }
  const detail = state.observation.managerDetails[trackId]
  state = {
    ...state,
    observation: {
      ...state.observation,
      managerDetails: {
        ...state.observation.managerDetails,
        [trackId]: {
          ...detail,
          currentObservation: null,
          latestDecisionObservation: {
            observationId: attempt.observationId,
            decisionKind: "re_observation",
            observationRevision: 2,
            feedbackRevision: 1,
          },
          attempts: [attempt],
        },
      },
    },
  }

  const correction = {
    p_track_id: trackId,
    p_exit_kind: "director_decision",
    p_target_workflow_status: "enrollment_requested",
    p_decision_observation_id: attempt.observationId,
    p_expected_workflow_revision: 8,
    p_expected_decision_observation_revision: 1,
    p_expected_decision_feedback_revision: 1,
    p_reason: "director correction",
    p_request_key: "fixture-observation-withdraw-stale",
  }
  await assert.rejects(
    Promise.resolve(client.rpc("withdraw_registration_observation_v1", correction)
      .abortSignal({ fixture: true }).retry(false)),
    /registration_observation_stale_revision/,
  )
  assert.equal(state.observation.managerDetails[trackId].track.workflowRevision, 8)

  const corrected = await client.rpc("withdraw_registration_observation_v1", {
    ...correction,
    p_expected_decision_observation_revision: 2,
    p_request_key: "fixture-observation-withdraw-corrected",
  }).abortSignal({ fixture: true }).retry(false)
  assert.equal(corrected.data.workflowRevision, 9)
  assert.equal(corrected.data.observation.revision, 3)
  assert.equal(corrected.data.observation.decisionKind, "enrollment")
})

async function createFixtureObservationBookingScenario(requestKeySuffix) {
  const fixture = await loadFixtureModule()
  let state = fixture.createRegistrationSubjectTrackFixtureState()
  const trackId = "20000000-0000-4000-8000-000000000001"
  const classId = "20000000-0000-4000-8000-000000000003"
  const sessionsKey = `${trackId}:${classId}`
  const originalSession = plain(state.observation.sessions[sessionsKey][0])
  const changedSession = {
    ...originalSession,
    startsAt: "2026-08-15T03:00:00.000Z",
    endsAt: "2026-08-15T04:00:00.000Z",
    bookingFactHash: "fixture-observation-booking-fact-hash-changed",
    classLessonSessionId: "20000000-0000-4000-8000-000000000009",
    sessionKey: "2026-08-15:fixture-observation-2",
    sourceRevision: {
      authority: "normalized",
      sessionId: "20000000-0000-4000-8000-000000000009",
      revision: 1,
    },
  }
  state = {
    ...state,
    observation: {
      ...state.observation,
      sessions: {
        ...state.observation.sessions,
        [sessionsKey]: [originalSession, changedSession],
      },
    },
  }
  const getState = () => state
  const replaceState = (next) => { state = next }
  const adapter = fixture.createRegistrationSubjectTrackFixtureAdapter({
    getState,
    replaceState,
  })
  const client = adapter.observationClient
  await ensureFixtureObservationReady(
    client,
    getState,
    `fixture-observation-activate-${requestKeySuffix}`,
  )
  await fixtureObservationRpc(client, "enter_registration_observation_v1", {
    p_track_id: trackId,
    p_expected_workflow_revision: 7,
    p_request_key: `fixture-observation-enter-${requestKeySuffix}`,
  })
  const booked = await fixtureObservationRpc(client, "save_registration_observation_booking_v1", {
    p_track_id: trackId,
    p_observation_id: null,
    p_class_id: classId,
    p_session_authority: "normalized",
    p_class_lesson_session_id: originalSession.classLessonSessionId,
    p_legacy_session_key: null,
    p_expected_workflow_revision: 8,
    p_expected_appointment_notification_revision: null,
    p_expected_observation_revision: null,
    p_request_key: `fixture-observation-book-${requestKeySuffix}`,
  })
  return {
    booked,
    changedSession,
    classId,
    client,
    customerMessageClient: adapter.customerMessageClient,
    getState,
    originalSession,
    replaceState,
    trackId,
  }
}

test("fixture observation customer messages resolve only a generated observation ID", async () => {
  const {
    booked,
    customerMessageClient,
    getState,
  } = await createFixtureObservationBookingScenario("customer-message-source")
  const observationId = booked.data.observation.observationId

  for (const messageKind of ["observation_booking", "observation_reminder"]) {
    const preview = await customerMessageClient.preview({ messageKind, sourceId: observationId })
    assert.equal(preview.previewId, null)
    assert.equal(preview.readiness.activationMode, "off")
    assert.equal(preview.readiness.sendAllowed, false)
    assert.deepEqual(Array.from(preview.readiness.blockers), ["activation_off"])
    assert.deepEqual(plain(await customerMessageClient.list({ messageKind, sourceId: observationId })), [])
  }

  await assert.rejects(
    customerMessageClient.preview({
      messageKind: "observation_booking",
      sourceId: "29999999-0000-4000-8000-000000000999",
    }),
    /registration_customer_message_source_not_found/,
  )
  assert.equal(getState().externalCallLedger.length, 0)
})

test("fixture reschedule preserves same-hash snapshots and increments a changed hash once", async () => {
  const {
    booked,
    changedSession,
    classId,
    client,
    getState,
    originalSession,
    trackId,
  } = await createFixtureObservationBookingScenario("reschedule")
  const noOpArgs = {
    p_track_id: trackId,
    p_observation_id: booked.data.observation.observationId,
    p_class_id: classId,
    p_session_authority: "normalized",
    p_class_lesson_session_id: originalSession.classLessonSessionId,
    p_legacy_session_key: null,
    p_expected_workflow_revision: null,
    p_expected_appointment_notification_revision: 1,
    p_expected_observation_revision: 1,
    p_request_key: "fixture-observation-reschedule-no-op",
  }
  const noOp = await fixtureObservationRpc(
    client,
    "save_registration_observation_booking_v1",
    noOpArgs,
  )

  assert.equal(noOp.data.changed, false)
  assert.deepEqual(plain(noOp.data.observation), plain(booked.data.observation))
  assert.deepEqual(plain(noOp.data.appointment), plain(booked.data.appointment))
  assert.equal(getState().observation.managerDetails[trackId].attempts[0].revision, 1)
  assert.equal(
    getState().observation.managerDetails[trackId].attempts[0].appointmentNotificationRevision,
    1,
  )
  const noOpReplay = await fixtureObservationRpc(
    client,
    "save_registration_observation_booking_v1",
    noOpArgs,
  )
  assert.deepEqual(plain(noOpReplay), plain(noOp))

  const changedArgs = {
    ...noOpArgs,
    p_class_lesson_session_id: changedSession.classLessonSessionId,
    p_request_key: "fixture-observation-reschedule-changed",
  }
  const changed = await fixtureObservationRpc(
    client,
    "save_registration_observation_booking_v1",
    changedArgs,
  )
  assert.equal(changed.data.changed, true)
  assert.equal(changed.data.observation.revision, 2)
  assert.equal(changed.data.observation.appointmentNotificationRevision, 2)
  assert.equal(changed.data.observation.bookingFactHash, changedSession.bookingFactHash)
  assert.equal(getState().observation.managerDetails[trackId].attempts[0].revision, 2)
  const changedReplay = await fixtureObservationRpc(
    client,
    "save_registration_observation_booking_v1",
    changedArgs,
  )
  assert.deepEqual(plain(changedReplay), plain(changed))
  assert.equal(getState().observation.managerDetails[trackId].attempts[0].revision, 2)
})

test("fixture reschedule rejects non-scheduled decided and canceled-appointment attempts", async () => {
  const invalidAttemptCases = [
    ["non-scheduled", { status: "completed" }],
    ["decided", { decisionKind: "enrollment" }],
    ["canceled-appointment", { appointmentStatus: "canceled" }],
  ]

  for (const [label, overrides] of invalidAttemptCases) {
    const {
      booked,
      classId,
      client,
      getState,
      originalSession,
      replaceState,
      trackId,
    } = await createFixtureObservationBookingScenario(`reschedule-${label}`)
    const current = getState()
    const detail = current.observation.managerDetails[trackId]
    const invalidAttempt = { ...detail.attempts[0], ...overrides }
    replaceState({
      ...current,
      observation: {
        ...current.observation,
        managerDetails: {
          ...current.observation.managerDetails,
          [trackId]: {
            ...detail,
            currentObservation: invalidAttempt,
            attempts: [invalidAttempt],
          },
        },
      },
    })

    await assert.rejects(
      Promise.resolve(fixtureObservationRpc(
        client,
        "save_registration_observation_booking_v1",
        {
          p_track_id: trackId,
          p_observation_id: booked.data.observation.observationId,
          p_class_id: classId,
          p_session_authority: "normalized",
          p_class_lesson_session_id: originalSession.classLessonSessionId,
          p_legacy_session_key: null,
          p_expected_workflow_revision: null,
          p_expected_appointment_notification_revision: 1,
          p_expected_observation_revision: 1,
          p_request_key: `fixture-observation-reschedule-reject-${label}`,
        },
      )),
      /registration_observation_transition_rejected/,
    )
    assert.equal(getState().observation.managerDetails[trackId].attempts[0].revision, 1)
  }
})

test("fixture request keys preserve raw identity and replay before the runtime guard", async () => {
  const fixture = await loadFixtureModule()
  let state = fixture.createRegistrationSubjectTrackFixtureState()
  const trackId = "20000000-0000-4000-8000-000000000001"
  const client = fixture.createRegistrationSubjectTrackFixtureAdapter({
    getState: () => state,
    replaceState: (next) => { state = next },
  }).observationClient
  await ensureFixtureObservationReady(
    client,
    () => state,
    "fixture-observation-activate-request-key",
  )
  const rawRequestKey = " fixture-observation-raw-key "
  const input = {
    p_track_id: trackId,
    p_expected_workflow_revision: 7,
    p_request_key: rawRequestKey,
  }
  const first = await fixtureObservationRpc(
    client,
    "enter_registration_observation_v1",
    input,
  )
  assert.equal(first.data.requestKey, rawRequestKey)
  assert.equal(state.observation.receipts[rawRequestKey].requestKey, rawRequestKey)

  state = {
    ...state,
    observation: { ...state.observation, runtimeVersion: 0 },
  }
  const replay = await fixtureObservationRpc(
    client,
    "enter_registration_observation_v1",
    input,
  )
  assert.deepEqual(plain(replay), plain(first))
  await assert.rejects(
    Promise.resolve(fixtureObservationRpc(client, "enter_registration_observation_v1", {
      ...input,
      p_expected_workflow_revision: 8,
    })),
    /registration_observation_request_key_conflict/,
  )
  await assert.rejects(
    Promise.resolve(fixtureObservationRpc(client, "enter_registration_observation_v1", {
      ...input,
      p_request_key: rawRequestKey.trim(),
    })),
    /registration_observation_runtime_inactive/,
  )
  await assert.rejects(
    Promise.resolve(fixtureObservationRpc(client, "enter_registration_observation_v1", {
      ...input,
      p_request_key: "   ",
    })),
    /registration_observation_fixture_request_key_required/,
  )
})

test("fixture runtime publishes only the installed observation client", async () => {
  const fixture = await loadFixtureModule()
  const runtimeModule = await loadFixtureRuntimeModule()
  let state = fixture.createRegistrationSubjectTrackFixtureState()
  const adapter = fixture.createRegistrationSubjectTrackFixtureAdapter({
    getState: () => state,
    replaceState: (next) => { state = next },
  })

  assert.equal(runtimeModule.loadRegistrationSubjectTrackFixtureObservationClient(), null)
  const uninstall = runtimeModule.installRegistrationSubjectTrackFixtureRuntime(
    "test",
    "registration-subject-tracks",
    adapter,
  )
  assert.strictEqual(runtimeModule.loadRegistrationSubjectTrackFixtureObservationClient(), adapter.observationClient)
  uninstall()
  assert.equal(runtimeModule.loadRegistrationSubjectTrackFixtureObservationClient(), null)
})

test("fixture feedback read submit and non-registration decision preserve exact DTO revisions without enrollment effects", async () => {
  const {
    booked,
    client,
    getState,
  } = await createFixtureObservationBookingScenario("feedback-decision")
  const observationId = booked.data.observation.observationId
  const beforeExternalCalls = getState().externalCallLedger.length

  const initial = await loadRegistrationObservationFeedback(client, observationId, { force: true })
  assert.equal(initial.status, "scheduled")
  assert.equal(initial.feedbackSubmittedByName, null)
  assert.equal(initial.feedbackSubmittedAt, null)
  assert.equal(initial.proxySubmitted, false)

  const submitted = await submitRegistrationObservationFeedback(client, {
    observationId,
    attendance: "attended",
    suitabilityResult: "fit",
    feedbackReason: "fixture 청강 적합",
    expectedObservationRevision: initial.revision,
    expectedFeedbackRevision: initial.feedbackRevision,
    expectedAppointmentNotificationRevision: initial.appointmentNotificationRevision,
    requestKey: "fixture-observation-feedback-submit",
  })
  assert.equal(submitted.status, "completed")
  assert.equal(submitted.revision, initial.revision + 1)
  assert.equal(submitted.feedbackRevision, initial.feedbackRevision + 1)
  assert.equal(submitted.proxySubmitted, true)
  assert.equal(submitted.feedbackSubmittedByName, "운영 담당자")
  assert.equal(submitted.feedbackSubmittedAt, "2026-08-10T06:00:00.000Z")

  const decisionInput = {
    observationId,
    decisionKind: "not_registered",
    waitingClassId: null,
    expectedObservationRevision: submitted.revision,
    expectedFeedbackRevision: submitted.feedbackRevision,
    expectedTrackWorkflowRevision: submitted.trackWorkflowRevision,
    requestKey: "fixture-observation-feedback-decision",
  }
  const decided = await decideRegistrationObservation(client, decisionInput)
  const replay = await decideRegistrationObservation(client, decisionInput)
  assert.deepEqual(plain(replay), plain(decided))
  assert.equal(decided.decisionKind, "not_registered")
  assert.equal(decided.revision, submitted.revision + 1)
  assert.equal(decided.feedbackRevision, submitted.feedbackRevision)
  assert.equal(decided.trackWorkflowRevision, submitted.trackWorkflowRevision + 1)
  await assert.rejects(
    correctRegistrationObservationFeedback(client, {
      observationId,
      suitabilityResult: "unfit",
      feedbackReason: "결정 뒤 사유만 정정해야 합니다.",
      correctionReason: "fixture 결정 후 계약 검증",
      expectedObservationRevision: decided.revision,
      expectedFeedbackRevision: decided.feedbackRevision,
      expectedDecisionKind: decided.decisionKind,
      requestKey: "fixture-observation-post-decision-invalid-correction",
    }),
    /registration_observation_transition_rejected/,
  )
  const corrected = await correctRegistrationObservationFeedback(client, {
    observationId,
    suitabilityResult: "fit",
    feedbackReason: "결정 뒤에는 적합 여부를 유지하고 사유만 정정합니다.",
    correctionReason: "fixture 결정 후 사유 정정",
    expectedObservationRevision: decided.revision,
    expectedFeedbackRevision: decided.feedbackRevision,
    expectedDecisionKind: decided.decisionKind,
    requestKey: "fixture-observation-post-decision-correction",
  })
  assert.equal(corrected.suitabilityResult, decided.suitabilityResult)
  assert.equal(corrected.feedbackRevision, decided.feedbackRevision + 1)
  assert.equal(corrected.revision, decided.revision)
  assert.equal(corrected.decisionKind, decided.decisionKind)
  assert.equal(getState().observation.receipts[decisionInput.requestKey].requestKey, decisionInput.requestKey)
  assert.equal(getState().externalCallLedger.length, beforeExternalCalls)
  assert.equal(getState().caseDetails[decided.taskId], undefined)
})

test("fixture customer message client keeps legacy preview/send states in memory without provider ledger entries", async () => {
  const fixture = await loadFixtureModule()
  let state = fixture.createRegistrationSubjectTrackFixtureState()
  const client = fixture.createRegistrationSubjectTrackFixtureCustomerMessageClient()
  const targets = [
    ["level_test_booking", "fixture-appointment-dual-test"],
    ["visit_consultation_booking", "fixture-appointment-split-visit"],
    ["appointment_reminder", "fixture-appointment-dual-test"],
    ["waiting_notice", "fixture-track-waiting-notice-english"],
    ["admission_application", "fixture-task-multiple-classes"],
  ]

  assert.deepEqual(
    Object.keys(fixture.FIXTURE_CUSTOMER_MESSAGE_SOURCES),
    [
      "level_test_booking",
      "visit_consultation_booking",
      "appointment_reminder",
      "waiting_notice",
      "admission_application",
      "observation_booking",
      "observation_reminder",
    ],
  )

  for (const [messageKind, sourceId] of targets) {
    const preview = await client.preview({ messageKind, sourceId })
    assert.equal(preview.previewId !== null, true)
    assert.equal(preview.readiness.activationMode, "verification")
    assert.equal(preview.readiness.sendAllowed, true)
    assert.equal(preview.body.includes("010"), false)
  }

  const acceptedPreview = await client.preview({
    messageKind: "level_test_booking",
    sourceId: "fixture-appointment-dual-test",
  })
  const accepted = await client.send({ previewId: acceptedPreview.previewId, requestKey: "fixture-customer-message-accepted" })
  assert.equal(accepted.currentStatus, "accepted")
  const replay = await client.send({ previewId: acceptedPreview.previewId, requestKey: "fixture-customer-message-accepted" })
  assert.equal(replay.messageId, accepted.messageId)
  assert.equal(replay.currentStatus, accepted.currentStatus)
  assert.equal(replay.idempotent, true)
  const locked = await client.preview({ messageKind: "level_test_booking", sourceId: "fixture-appointment-dual-test" })
  assert.deepEqual(Array.from(locked.readiness.blockers), ["duplicate_locked"])
  const unrelatedPreview = await client.preview({ messageKind: "level_test_booking", sourceId: "fixture-appointment-calendar-neighbor" })
  assert.equal(unrelatedPreview.latestMessage, null)
  assert.deepEqual(
    plain(await client.list({ messageKind: "level_test_booking", sourceId: "fixture-appointment-calendar-neighbor" })),
    [],
  )

  client.debugSetNextStatus("unknown")
  const unknownPreview = await client.preview({ messageKind: "visit_consultation_booking", sourceId: "fixture-appointment-split-visit" })
  const unknown = await client.send({ previewId: unknownPreview.previewId, requestKey: "fixture-customer-message-unknown" })
  assert.equal(unknown.currentStatus, "unknown")
  assert.equal(unknown.canCheck, true)

  client.debugSetNextStatus("failed_hold")
  const failedPreview = await client.preview({ messageKind: "appointment_reminder", sourceId: "fixture-appointment-dual-test" })
  const failed = await client.send({ previewId: failedPreview.previewId, requestKey: "fixture-customer-message-failed" })
  assert.equal(failed.currentStatus, "failed_hold")
  assert.equal((await client.preview({ messageKind: "appointment_reminder", sourceId: "fixture-appointment-dual-test" })).previewId, null)

  const replayFirst = await client.preview({ messageKind: "waiting_notice", sourceId: "fixture-track-waiting-notice-english" })
  const replaySecond = await client.preview({ messageKind: "waiting_notice", sourceId: "fixture-track-waiting-notice-english" })
  await client.send({ previewId: replayFirst.previewId, requestKey: "fixture-customer-message-bound-key" })
  await assert.rejects(
    client.send({ previewId: replaySecond.previewId, requestKey: "fixture-customer-message-bound-key" }),
    /registration_customer_message_confirmation_conflict/,
  )

  client.debugSetSourceDirty("fixture-track-waiting-notice-english", true)
  const dirty = await client.preview({ messageKind: "waiting_notice", sourceId: "fixture-track-waiting-notice-english" })
  assert.equal(dirty.previewId, null)
  assert.deepEqual(Array.from(dirty.readiness.blockers), ["source_dirty"])
  assert.equal(state.externalCallLedger.length, 0)
})

test("fixture query action behavior only accepts an exact safe one-shot control", async () => {
  const fixture = await loadFixtureModule()
  const parse = fixture.parseRegistrationSubjectTrackFixtureQueryActionBehavior

  assert.equal(typeof parse, "function")
  assert.deepEqual(plain(parse({
    enabled: true,
    type: "createRegistrationCaseWithInitialWorkflow",
    delayMs: "800",
    error: null,
  })), {
    type: "createRegistrationCaseWithInitialWorkflow",
    delayMs: 800,
    error: "",
  })
  assert.deepEqual(plain(parse({
    enabled: true,
    type: "createRegistrationCaseWithInitialWorkflow",
    delayMs: "999999",
    error: "forced_failure",
  })), {
    type: "createRegistrationCaseWithInitialWorkflow",
    delayMs: 5000,
    error: "registration_fixture_forced_failure",
  })

  for (const input of [
    { enabled: false, type: "createRegistrationCaseWithInitialWorkflow", delayMs: "800", error: null },
    { enabled: true, type: "sendGoogleChatWebhook", delayMs: "800", error: null },
    { enabled: true, type: "createRegistrationCaseWithInitialWorkflow-extra", delayMs: "800", error: null },
    { enabled: true, type: "createRegistrationCaseWithInitialWorkflow", delayMs: "8e2", error: null },
    { enabled: true, type: "createRegistrationCaseWithInitialWorkflow", delayMs: "-1", error: null },
    { enabled: true, type: "createRegistrationCaseWithInitialWorkflow", delayMs: "0", error: null },
    { enabled: true, type: "createRegistrationCaseWithInitialWorkflow", delayMs: "800", error: "arbitrary_error" },
    { enabled: true, type: "createRegistrationCaseWithInitialWorkflow", delayMs: null, error: null },
  ]) {
    assert.equal(parse(input), null)
  }
})

test("fixture query faults accept only the two exact one-shot contracts", async () => {
  const fixture = await loadFixtureModule()
  const parse = fixture.parseRegistrationSubjectTrackFixtureQueryFault

  assert.equal(typeof parse, "function")
  assert.deepEqual(plain(parse({
    enabled: true,
    type: "option_data_once",
    taskId: null,
    canonicalRequestNote: null,
    error: "선택 정보를 불러오지 못했습니다.",
  })), {
    kind: "option_data_once",
    error: "선택 정보를 불러오지 못했습니다.",
  })
  assert.deepEqual(plain(parse({
    enabled: true,
    type: "common_revision_conflict_once",
    taskId: "fixture-task-dual-test",
    canonicalRequestNote: "다른 담당자가 먼저 저장한 요청 사항",
    error: null,
  })), {
    kind: "common_revision_conflict_once",
    taskId: "fixture-task-dual-test",
    canonicalRequestNote: "다른 담당자가 먼저 저장한 요청 사항",
  })

  assert.deepEqual(plain(parse({
    enabled: true,
    type: "common_revision_conflict_once",
    taskId: "fixture-task-dual-test",
    canonicalRequestNote: "",
    error: null,
  })), {
    kind: "common_revision_conflict_once",
    taskId: "fixture-task-dual-test",
    canonicalRequestNote: "",
  })

  for (const input of [
    { enabled: false, type: "option_data_once", error: "실패" },
    { enabled: true, type: "option_data", error: "실패" },
    { enabled: true, type: "option_data_once", error: "" },
    { enabled: true, type: "common_revision_conflict_once", taskId: "", canonicalRequestNote: "최신" },
    { enabled: true, type: "common_revision_conflict_once", taskId: "fixture-task-dual-test" },
    { enabled: true, type: "common_revision_conflict_once", taskId: "fixture-task-dual-test", canonicalRequestNote: null },
    { enabled: true, type: "common_revision_conflict_once", taskId: "fixture-task-dual-test", canonicalRequestNote: "x".repeat(2_001) },
  ]) {
    assert.equal(parse(input), null)
  }
})

test("fixture option loading keeps core data catalog-free, consumes one fault, and merges the retry result", async () => {
  const fixture = await loadFixtureModule()
  let state = fixture.createRegistrationSubjectTrackFixtureState()
  const adapter = fixture.createRegistrationSubjectTrackFixtureAdapter({
    getState: () => state,
    replaceState: (next) => { state = next },
  })

  const core = await adapter.loadWorkspaceData()
  assert.deepEqual(plain({
    profiles: core.profiles,
    classes: core.classes,
    textbooks: core.textbooks,
    teachers: core.teachers,
  }), {
    profiles: [],
    classes: [],
    textbooks: [],
    teachers: [],
  })

  adapter.debugSetNextFault({ kind: "option_data_once", error: "fixture_option_data_unavailable" })
  await assert.rejects(adapter.loadOptionData(), /fixture_option_data_unavailable/)
  const enrichment = await adapter.loadOptionData()
  assert.equal(enrichment.profiles.length > 0, true)
  assert.equal(enrichment.classes.length > 0, true)
  assert.equal(enrichment.textbooks.length > 0, true)
  assert.equal(enrichment.teachers.length > 0, true)
  assert.deepEqual(Array.from(enrichment.schools, (school) => school.category).sort(), ["elementary", "high", "middle"])
  assert.equal(enrichment.schoolCatalogStatus, "authoritative")
  assert.equal(enrichment.schoolCatalogError, null)
  assert.equal(typeof adapter.loadSubjectCapabilities, "function")
  assert.deepEqual(plain(await adapter.loadSubjectCapabilities()), [
    {
      subject: "영어",
      isActive: true,
      registrationCreateEnabled: true,
      gradeLevels: ["초1", "초2", "초3", "초4", "초5", "초6", "중1", "중2", "중3", "고1", "고2", "고3"],
      sortOrder: 10,
      defaultDirectorProfileId: null,
    },
    {
      subject: "수학",
      isActive: true,
      registrationCreateEnabled: true,
      gradeLevels: ["초1", "초2", "초3", "초4", "초5", "초6", "중1", "중2", "중3", "고1", "고2", "고3"],
      sortOrder: 20,
      defaultDirectorProfileId: null,
    },
    {
      subject: "과학",
      isActive: true,
      registrationCreateEnabled: true,
      gradeLevels: ["고1", "고2", "고3"],
      sortOrder: 30,
      defaultDirectorProfileId: "fixture-profile-science-director",
    },
  ])
  assert.equal(enrichment.profiles.some((profile) => profile.id === "fixture-profile-science-director"), true)
  assert.equal(enrichment.teachers.some((teacher) => (
    teacher.profileId === "fixture-profile-science-director" && teacher.subjects.includes("과학팀")
  )), true)
  assert.equal(enrichment.classes.some((item) => item.id === "fixture-class-science-a" && item.subject === "과학"), true)
  assert.equal(enrichment.textbooks.some((item) => item.id === "fixture-textbook-science-a" && item.subject === "과학"), true)
  assert.equal(typeof adapter.loadScienceConsultationClassOptions, "function")
  assert.deepEqual(
    Array.from(await adapter.loadScienceConsultationClassOptions(), (item) => item.id),
    ["fixture-class-science-a"],
  )

  assert.equal(typeof fixture.mergeRegistrationSubjectTrackFixtureWorkspaceOptions, "function")
  const merged = fixture.mergeRegistrationSubjectTrackFixtureWorkspaceOptions(core, enrichment)
  assert.deepEqual(plain({
    taskIds: merged.tasks.map((task) => task.id),
    profileIds: merged.profiles.map((profile) => profile.id),
    classIds: merged.classes.map((item) => item.id),
  }), {
    taskIds: core.tasks.map((task) => task.id),
    profileIds: enrichment.profiles.map((profile) => profile.id),
    classIds: enrichment.classes.map((item) => item.id),
  })
})

test("fixture reset is deterministic and contains the approved workflow samples", async () => {
  const { createRegistrationSubjectTrackFixtureState } = await loadFixtureModule()
  const first = createRegistrationSubjectTrackFixtureState()
  const second = createRegistrationSubjectTrackFixtureState()

  assert.deepEqual(plain(first), plain(second))
  assert.deepEqual(plain(first.samples.map((sample) => sample.name)), [
    "same-day dual level test",
    "same-day single level test neighbor",
    "split visit and phone consultation",
    "independent consultation and level-test stages",
    "partial registration with later batch",
    "all subject tracks terminal",
    "multiple English classes",
    "saved waiting notice",
    "enrollment decided add-button",
    "admission panel with non-enrollment sibling",
    "migration review",
  ])
  assert.deepEqual(plain(first.externalCallLedger), [])
  assert.deepEqual(Object.keys(first.receipts), [])

  assert.deepEqual(
    plain(first.notificationTargetHistory.map((snapshot) => snapshot.targetGeneration)),
    ["1", "2", "3"],
  )
  const [targetA, targetB, targetAAgain] = first.notificationTargetHistory
  assert.deepEqual(plain(targetA.targetProfileIds), ["fixture-profile-english-director"])
  assert.deepEqual(plain(targetB.targetProfileIds), ["fixture-profile-math-director"])
  assert.deepEqual(plain(targetAAgain.targetProfileIds), plain(targetA.targetProfileIds))
  assert.equal(targetAAgain.targetSetHash, targetA.targetSetHash)
  assert.notEqual(targetB.targetSetHash, targetA.targetSetHash)
  assert.match(targetA.targetSetHash, /^[a-f0-9]{64}$/)

  const superseded = first.notificationJobs.find((job) => job.outcome === "superseded")
  const applied = first.notificationJobs.find((job) => job.outcome === "applied")
  assert.equal(superseded.jobKind, "target_reconciliation")
  assert.equal(applied.jobKind, "target_reconciliation")
  assert.equal(superseded.targetGeneration, "2")
  assert.equal(applied.targetGeneration, "3")
  assert.ok(superseded.createdOrder < applied.createdOrder)
  assert.ok(superseded.resolvedOrder > applied.resolvedOrder, "the older job must resolve after the newer job")

  const dual = first.caseDetails["fixture-task-dual-test"]
  assert.equal(dual.tracks.length, 2)
  assert.equal(dual.appointments.length, 1)
  assert.deepEqual(plain(dual.levelTests.map((attempt) => attempt.trackId).sort()), [
    "fixture-track-dual-english",
    "fixture-track-dual-math",
  ])
  assert.equal(new Set(dual.levelTests.map((attempt) => attempt.appointmentId)).size, 1)

  const split = first.caseDetails["fixture-task-split-consultation"]
  assert.deepEqual(plain(split.consultations.map((item) => [item.trackId, item.mode, item.status])), [
    ["fixture-track-split-english", "visit", "scheduled"],
    ["fixture-track-split-math", "phone", "waiting"],
  ])

  const crossStage = first.caseDetails["fixture-task-cross-stage"]
  assert.deepEqual(plain(crossStage.tracks.map((track) => [track.subject, track.status])), [
    ["영어", "consultation_waiting"],
    ["수학", "level_test_scheduled"],
  ])
  assert.equal(crossStage.consultations.some((consultation) => consultation.trackId === "fixture-track-cross-english" && consultation.mode === "phone" && consultation.status === "waiting"), true)
  assert.equal(crossStage.levelTests.some((attempt) => attempt.trackId === "fixture-track-cross-math" && attempt.status === "scheduled"), true)

  const partial = first.caseDetails["fixture-task-partial-registration"]
  assert.deepEqual(plain(partial.admissionBatches.map((batch) => [batch.revisionNumber, batch.status])), [
    [1, "completed"],
    [2, "draft"],
  ])

  const allTerminal = first.caseDetails["fixture-task-all-terminal"]
  assert.deepEqual(plain(allTerminal.tracks.map((track) => [track.subject, track.status])), [
    ["영어", "registered"],
    ["수학", "not_registered"],
  ])
  assert.deepEqual(plain(allTerminal.events.map((event) => [
    event.trackId,
    event.subject,
    event.eventType,
    event.destination,
    event.actorId,
    event.actorKind,
    event.occurredAt,
  ])), [
    ["fixture-track-all-terminal-english", "영어", "registration_completed", "registered", "fixture-profile-staff", "user", "2026-07-13T09:00:00+09:00"],
    ["fixture-track-all-terminal-math", "수학", "track_closed", "not_registered", "fixture-profile-staff", "user", "2026-07-13T09:00:00+09:00"],
  ])
  const { buildRegistrationSubjectHistory } = await loadRegistrationHistoryModel()
  assert.deepEqual(
    buildRegistrationSubjectHistory(allTerminal).map((item) => [
      item.title,
      item.stage,
      item.subjects,
      item.actorId,
      item.actorKind,
      item.occurredAt,
    ]),
    [
      ["등록 완료", "registration", ["영어"], "fixture-profile-staff", "user", "2026-07-13T09:00:00+09:00"],
      ["등록 흐름 종료", "closure", ["수학"], "fixture-profile-staff", "user", "2026-07-13T09:00:00+09:00"],
    ],
  )

  const multiple = first.caseDetails["fixture-task-multiple-classes"]
  assert.deepEqual(plain(multiple.enrollments.map((row) => row.classId)), [
    "fixture-class-eng-a",
    "fixture-class-eng-special",
  ])
  assert.equal(multiple.tracks[0].status, "enrollment_decided")
  assert.equal(multiple.enrollments.every((row) => row.status === "planned" && row.admissionBatchId === null && row.studentId === null && row.rosterActive === false), true)
  assert.equal(first.caseDetails["fixture-task-enrollment-decided"].tracks[0].status, "enrollment_decided")
  const sibling = first.caseDetails["fixture-task-admission-sibling"]
  assert.equal(sibling.tracks.some((track) => track.status === "level_test_scheduled"), true)
  assert.equal(sibling.tracks.some((track) => track.status === "enrollment_processing"), true)
  assert.equal(sibling.admissionBatches.some((batch) => batch.status === "draft"), true)
  assert.equal(first.caseDetails["fixture-task-migration-review"].tracks.every((track) => track.migrationReviewRequired), true)
})

test("fixture registered workflow finalizes enrollment without cascading the checklist", async () => {
  const {
    createRegistrationSubjectTrackFixtureState,
    reduceRegistrationSubjectTrackFixture,
  } = await loadFixtureModule()
  let state = createRegistrationSubjectTrackFixtureState()

  let outcome = reduceRegistrationSubjectTrackFixture(state, {
    type: "setRegistrationAdmissionChecklistItem",
    requestKey: "fixture-check-registration-completed-first",
    payload: {
      taskId: "fixture-task-partial-registration",
      item: "registrationCompleted",
      checked: true,
    },
  })
  state = outcome.state
  outcome = reduceRegistrationSubjectTrackFixture(state, {
    type: "setRegistrationWorkflowStatus",
    requestKey: "fixture-register-partial-math",
    payload: {
      trackId: "fixture-track-partial-math",
      workflowStatus: "registered",
      expectedWorkflowRevision: 1,
    },
  })

  const detail = outcome.state.caseDetails["fixture-task-partial-registration"]
  const enrollment = detail.enrollments.find((item) => item.id === "fixture-enrollment-partial-math")
  const track = detail.tracks.find((item) => item.id === "fixture-track-partial-math")
  assert.deepEqual(plain(detail.admissionChecklist), {
    applicationSent: false,
    makeeduRegistered: false,
    invoiceSent: false,
    paymentConfirmed: false,
    registrationCompleted: true,
  })
  assert.deepEqual(plain({
    workflowStatus: track.workflowStatus,
    pipelineStatus: track.status,
    enrollmentStatus: enrollment.status,
    rosterActive: enrollment.rosterActive,
    studentId: enrollment.studentId,
    batchStatus: detail.admissionBatches.find((item) => item.id === enrollment.admissionBatchId)?.status,
  }), {
    workflowStatus: "registered",
    pipelineStatus: "registered",
    enrollmentStatus: "enrolled",
    rosterActive: true,
    studentId: detail.task.studentId,
    batchStatus: "completed",
  })
  assert.equal(outcome.result.enrollmentFinalization.changed, true)
  assert.equal(outcome.state.externalCallLedger.length, 0)
})

test("saved waiting-notice fixture is complete and immediately message-eligible", async () => {
  const fixture = await loadFixtureModule()
  const state = fixture.createRegistrationSubjectTrackFixtureState()
  const detail = state.caseDetails["fixture-task-waiting-notice"]
  const track = detail.tracks.find((item) => item.id === "fixture-track-waiting-notice-english")

  assert.equal(track.status, "waiting")
  assert.equal(track.workflowStatus, "waiting_new_class")
  assert.equal(track.waitingDetailKind, "current_term_opening")
})

test("fixture cases project once per workflow tab with stable cross-view identity", async () => {
  const { createRegistrationSubjectTrackFixtureState } = await loadFixtureModule()
  const {
    buildRegistrationCaseListItems,
    filterRegistrationCaseListItems,
    getRegistrationCaseTabCounts,
  } = await loadCaseListModel()
  const state = createRegistrationSubjectTrackFixtureState()
  const items = buildRegistrationCaseListItems(state.workspaceData.tasks)
  const views = Object.fromEntries(
    ["inquiry", "level_test", "consultation_requested", "consultation_completed", "waiting", "enrollment", "payment", "completed"]
      .map((view) => [view, filterRegistrationCaseListItems(items, view)]),
  )

  for (const rows of Object.values(views)) {
    assert.equal(rows.length, new Set(rows.map((row) => row.taskId)).size)
  }
  const dualRows = views.level_test.filter((row) => row.taskId === "fixture-task-dual-test")
  assert.equal(dualRows.length, 1)
  assert.deepEqual(plain(dualRows[0].matchingTracks.map((track) => track.subject)), ["영어", "수학"])

  const crossConsulting = views.consultation_requested.find((row) => row.taskId === "fixture-task-cross-stage")
  const crossLevelTest = views.level_test.find((row) => row.taskId === "fixture-task-cross-stage")
  assert.equal(crossConsulting?.task, crossLevelTest?.task)
  assert.deepEqual(plain(crossConsulting?.matchingTracks.map((track) => track.subject)), ["영어"])
  assert.deepEqual(plain(crossLevelTest?.matchingTracks.map((track) => track.subject)), ["수학"])

  assert.equal(views.completed.some((row) => row.taskId === "fixture-task-partial-registration"), true)
  assert.deepEqual(plain(
    views.completed.filter((row) => row.taskId === "fixture-task-all-terminal").map((row) => row.taskId),
  ), ["fixture-task-all-terminal"])
  assert.equal(getRegistrationCaseTabCounts(items).completed >= 1, true)
})

test("fixture calendar adapter derives one live row per canonical appointment", async () => {
  const {
    createRegistrationSubjectTrackFixtureAdapter,
    createRegistrationSubjectTrackFixtureState,
  } = await loadFixtureModule()
  let state = createRegistrationSubjectTrackFixtureState()
  const dualDetail = state.caseDetails["fixture-task-dual-test"]
  dualDetail.appointments.push({
    ...dualDetail.appointments[0],
    id: "fixture-appointment-orphan",
  })
  const adapter = createRegistrationSubjectTrackFixtureAdapter({
    getState: () => state,
    replaceState: (nextState) => { state = nextState },
  })

  assert.equal(typeof adapter.loadAppointmentCalendarRows, "function")
  const rows = await adapter.loadAppointmentCalendarRows({
    rangeStart: "2026-07-01T00:00:00+09:00",
    rangeEnd: "2026-08-01T00:00:00+09:00",
  })
  const plainRows = plain(rows)
  const sameDayRows = plainRows.filter((row) => row.scheduled_at.startsWith("2026-07-15T"))

  assert.equal(sameDayRows.length, 2)
  assert.equal(new Set(sameDayRows.map((row) => row.appointment_id)).size, 2)
  assert.deepEqual(
    plainRows.find((row) => row.appointment_id === "fixture-appointment-dual-test"),
    {
      appointment_id: "fixture-appointment-dual-test",
      task_id: "fixture-task-dual-test",
      student_name: "합성인물02",
      kind: "level_test",
      scheduled_at: "2026-07-15T10:00:00+09:00",
      place: "본관 201호",
      status: "scheduled",
      notification_revision: 1,
      track_ids: ["fixture-track-dual-english", "fixture-track-dual-math"],
      subjects: ["영어", "수학"],
      observation_id: null,
      observation_track_id: null,
      observation_class_id: null,
      observation_class_name: null,
      observation_ends_at: null,
      observation_teacher_name: null,
      observation_classroom_name: null,
    },
  )
  assert.deepEqual(
    sameDayRows.find((row) => row.appointment_id === "fixture-appointment-calendar-neighbor")?.subjects,
    ["영어"],
  )
  const splitRows = plainRows.filter((row) => row.task_id === "fixture-task-split-consultation")
  assert.equal(splitRows.length, 1, "the phone child must not become a calendar row")
  assert.deepEqual(splitRows[0].subjects, ["영어"])
  assert.equal(plainRows.some((row) => row.task_id === "fixture-task-migration-review"), false)
  assert.equal(plainRows.some((row) => row.appointment_id === "fixture-appointment-orphan"), false)
})

test("fixture calendar adapter applies half-open ranges, explicit statuses, and current state on every call", async () => {
  const {
    createRegistrationSubjectTrackFixtureAdapter,
    createRegistrationSubjectTrackFixtureState,
  } = await loadFixtureModule()
  let state = createRegistrationSubjectTrackFixtureState()
  const adapter = createRegistrationSubjectTrackFixtureAdapter({
    getState: () => state,
    replaceState: (nextState) => { state = nextState },
  })
  const exactRange = {
    rangeStart: "2026-07-15T10:00:00+09:00",
    rangeEnd: "2026-07-15T11:00:00+09:00",
  }

  assert.deepEqual(
    plain((await adapter.loadAppointmentCalendarRows(exactRange)).map((row) => row.appointment_id)),
    ["fixture-appointment-dual-test"],
  )
  assert.deepEqual(plain(await adapter.loadAppointmentCalendarRows({ ...exactRange, statuses: [] })), [])

  await adapter.executeAction("cancelRegistrationAppointment", {
    appointmentId: "fixture-appointment-dual-test",
    expectedNotificationRevision: 1,
    reason: "fixture calendar live refresh",
    requestKey: "fixture-calendar-cancel",
  })

  assert.deepEqual(plain(await adapter.loadAppointmentCalendarRows(exactRange)), [])
  const canceled = await adapter.loadAppointmentCalendarRows({ ...exactRange, statuses: ["canceled"] })
  assert.deepEqual(plain(canceled.map((row) => [row.appointment_id, row.status, row.notification_revision])), [
    ["fixture-appointment-dual-test", "canceled", 2],
  ])
})

test("public calendar service maps active fixture rows before any database query", async () => {
  const fixtureRows = Promise.resolve([{
    appointment_id: "fixture-calendar-public",
    task_id: "fixture-task-public",
    student_name: "테스트 학생",
    kind: "level_test",
    scheduled_at: "2026-07-15T09:00:00+09:00",
    place: "본관",
    status: "completed",
    notification_revision: 3,
    track_ids: ["fixture-track-public"],
    subjects: ["영어"],
    observation_id: null,
    observation_track_id: null,
    observation_class_id: null,
    observation_class_name: null,
    observation_ends_at: null,
    observation_teacher_name: null,
    observation_classroom_name: null,
  }])
  const { service, calls } = await loadServiceBoundary({ fixtureCalendarRows: fixtureRows })
  const input = {
    rangeStart: "2026-07-01T00:00:00+09:00",
    rangeEnd: "2026-08-01T00:00:00+09:00",
    statuses: ["completed"],
    observationRuntimeVersion: 1,
  }

  const items = await service.loadRegistrationAppointmentCalendar(input)

  assert.deepEqual(plain(items), [{
    id: "registration-appointment:fixture-calendar-public",
    appointmentId: "fixture-calendar-public",
  }])
  assert.equal(calls.calendarBuilds.length, 1)
  assert.strictEqual(calls.calendarBuilds[0][0], await fixtureRows)
  assert.deepEqual(plain(calls.calendarBuilds[0][1]), {
    observationRuntimeVersion: 1,
    statuses: ["completed"],
  })
  assert.equal(calls.databaseProbe, 0)
  assert.deepEqual(calls.rpc, [])
})

test("public reopen service uses the active fixture before any Supabase RPC", async () => {
  const fixtureResult = Promise.resolve({
    taskId: "fixture-task-enrollment-decided",
    trackId: "fixture-track-enrollment-decided-english",
    subject: "영어",
    status: "inquiry",
    directorProfileId: "fixture-profile-english-director",
    consultationId: null,
    stageEnteredAt: "2026-07-13T09:00:00+09:00",
  })
  const { service, calls } = await loadServiceBoundary({
    fixtureVersion: 1,
    executeFixtureAction(type) {
      assert.equal(type, "reopenRegistrationTrack")
      return fixtureResult
    },
  })
  const input = {
    trackId: "fixture-track-enrollment-decided-english",
    destination: "inquiry",
    reason: "추가 상담 필요",
    requestKey: "fixture-reopen-service",
  }

  assert.deepEqual(plain(await service.reopenRegistrationTrack(input)), plain(await fixtureResult))
  assert.deepEqual(calls.fixtureActions.map(([type]) => type), ["reopenRegistrationTrack"])
  assert.deepEqual(calls.rpc, [])
})

test("fixture samples expose canonical phone readiness and clear it for visit rows", async () => {
  const { createRegistrationSubjectTrackFixtureState } = await loadFixtureModule()
  const state = createRegistrationSubjectTrackFixtureState()

  for (const detail of Object.values(state.caseDetails)) {
    for (const consultation of detail.consultations) {
      assert.equal(Object.hasOwn(consultation, "readyAt"), true)
      assert.equal(Object.hasOwn(consultation, "readySource"), true)
      if (consultation.mode === "visit") {
        assert.equal(consultation.readyAt, null)
        assert.equal(consultation.readySource, null)
      }
    }
  }

  const split = state.caseDetails["fixture-task-split-consultation"]
  const splitPhone = split.consultations.find((item) => item.mode === "phone")
  const splitTrack = split.tracks.find((item) => item.id === splitPhone.trackId)
  assert.deepEqual([splitPhone.readyAt, splitPhone.readySource], ["2026-07-10T09:00:00+09:00", "inquiry"])
  assert.deepEqual([splitTrack.phoneReadyAt, splitTrack.phoneReadySource], [splitPhone.readyAt, splitPhone.readySource])

  const cross = state.caseDetails["fixture-task-cross-stage"]
  const crossPhone = cross.consultations.find((item) => item.mode === "phone")
  const crossTrack = cross.tracks.find((item) => item.id === crossPhone.trackId)
  assert.deepEqual([crossPhone.readyAt, crossPhone.readySource], ["2026-07-09T09:00:00+09:00", "inquiry"])
  assert.deepEqual([crossTrack.phoneReadyAt, crossTrack.phoneReadySource], [crossPhone.readyAt, crossPhone.readySource])
})

test("fixture phone writers project their canonical source and visit scheduling clears the summary", async () => {
  const { createRegistrationSubjectTrackFixtureState, reduceRegistrationSubjectTrackFixture } = await loadFixtureModule()

  let routed = reduceRegistrationSubjectTrackFixture(createRegistrationSubjectTrackFixtureState(), {
    type: "routeRegistrationInquiry",
    requestKey: "fixture-readiness-inquiry",
    payload: {
      trackId: "fixture-track-enrollment-decided-english",
      destination: "consultation_waiting",
      waitingKind: "",
    },
  })
  let detail = routed.state.caseDetails["fixture-task-enrollment-decided"]
  let phone = detail.consultations.find((item) => item.mode === "phone" && item.status === "waiting")
  assert.deepEqual([phone.readyAt, phone.readySource], [detail.task.registration.inquiryAt, "inquiry"])
  assert.deepEqual([detail.tracks[0].phoneReadyAt, detail.tracks[0].phoneReadySource], [phone.readyAt, phone.readySource])

  const completed = reduceRegistrationSubjectTrackFixture(createRegistrationSubjectTrackFixtureState(), {
    type: "completeRegistrationLevelTestAttempt",
    requestKey: "fixture-readiness-level-test",
    payload: { attemptId: "fixture-attempt-dual-english", status: "completed", materialLink: "" },
  })
  detail = completed.state.caseDetails["fixture-task-dual-test"]
  phone = detail.consultations.find((item) => item.trackId === "fixture-track-dual-english" && item.status === "waiting")
  assert.deepEqual([phone.readyAt, phone.readySource], ["2026-07-13T09:00:00+09:00", "level_test_completion"])
  assert.deepEqual([detail.tracks[0].phoneReadyAt, detail.tracks[0].phoneReadySource], [phone.readyAt, phone.readySource])

  const scheduled = reduceRegistrationSubjectTrackFixture(createRegistrationSubjectTrackFixtureState(), {
    type: "saveRegistrationSharedAppointment",
    requestKey: "fixture-readiness-visit",
    payload: {
      taskId: "fixture-task-cross-stage",
      appointmentId: null,
      expectedNotificationRevision: null,
      kind: "visit_consultation",
      scheduledAt: "2026-07-20T10:00:00+09:00",
      place: "상담실 2",
      trackIds: ["fixture-track-cross-english"],
      replaceRemaining: false,
    },
  })
  detail = scheduled.state.caseDetails["fixture-task-cross-stage"]
  const scheduledTrack = detail.tracks.find((item) => item.id === "fixture-track-cross-english")
  assert.deepEqual([scheduledTrack.phoneReadyAt, scheduledTrack.phoneReadySource], [null, null])

  const reopened = reduceRegistrationSubjectTrackFixture(scheduled.state, {
    type: "cancelRegistrationAppointment",
    requestKey: "fixture-readiness-visit-reopened",
    payload: {
      appointmentId: scheduled.result.appointmentId,
      expectedNotificationRevision: scheduled.result.notificationRevision,
      reason: "일정 취소",
    },
  })
  detail = reopened.state.caseDetails["fixture-task-cross-stage"]
  phone = detail.consultations.find((item) => item.trackId === "fixture-track-cross-english" && item.mode === "phone" && item.status === "waiting")
  assert.deepEqual([phone.readyAt, phone.readySource], ["2026-07-13T09:00:00+09:00", "visit_reopened"])
  assert.deepEqual([
    detail.tracks.find((item) => item.id === "fixture-track-cross-english").phoneReadyAt,
    detail.tracks.find((item) => item.id === "fixture-track-cross-english").phoneReadySource,
  ], [phone.readyAt, phone.readySource])

  let migration = reduceRegistrationSubjectTrackFixture(createRegistrationSubjectTrackFixtureState(), {
    type: "assignRegistrationTrackDirector",
    requestKey: "fixture-readiness-migration-director",
    payload: {
      trackId: "fixture-track-review-english",
      directorProfileId: "fixture-profile-english-director",
      assignmentSource: "manual",
    },
  })
  migration = reduceRegistrationSubjectTrackFixture(migration.state, {
    type: "resolveRegistrationMigrationReview",
    requestKey: "fixture-readiness-migration",
    payload: {
      taskId: "fixture-task-migration-review",
      trackStates: [
        { trackId: "fixture-track-review-english", targetStatus: "consultation_waiting" },
        { trackId: "fixture-track-review-math", targetStatus: "not_registered" },
      ],
    },
  })
  detail = migration.state.caseDetails["fixture-task-migration-review"]
  phone = detail.consultations.find((item) => item.trackId === "fixture-track-review-english" && item.status === "waiting")
  assert.deepEqual([phone.readyAt, phone.readySource], ["2026-07-13T09:00:00+09:00", "migration"])
})

test("fixture visit appointment projection follows create, update, and cancellation", async () => {
  const { createRegistrationSubjectTrackFixtureState, reduceRegistrationSubjectTrackFixture } = await loadFixtureModule()
  const created = reduceRegistrationSubjectTrackFixture(createRegistrationSubjectTrackFixtureState(), {
    type: "createRegistrationCaseWithInitialWorkflow",
    requestKey: "fixture-visit-projection-create",
    payload: initialWorkflowInput({
      subjectPlans: { 영어: "direct_phone", 수학: "visit" },
      levelTestAppointment: null,
      visitAppointment: {
        scheduledAt: "2026-07-22T15:30:00+09:00",
        place: "3상담실",
        subjects: ["수학"],
      },
    }),
  })
  const taskId = created.result.taskId
  const appointment = created.state.caseDetails[taskId].appointments.find((item) => item.kind === "visit_consultation")
  const mathTrack = created.state.caseDetails[taskId].tracks.find((item) => item.subject === "수학")
  const workspaceMathTrack = created.state.workspaceData.tasks
    .find((item) => item.id === taskId)
    .registrationTracks.find((item) => item.subject === "수학")
  assert.deepEqual(
    [mathTrack.visitScheduledAt, mathTrack.visitPlace],
    ["2026-07-22T15:30:00+09:00", "3상담실"],
  )
  assert.deepEqual(
    [workspaceMathTrack.visitScheduledAt, workspaceMathTrack.visitPlace],
    ["2026-07-22T15:30:00+09:00", "3상담실"],
  )

  const updated = reduceRegistrationSubjectTrackFixture(created.state, {
    type: "saveRegistrationSharedAppointment",
    requestKey: "fixture-visit-projection-update",
    payload: {
      taskId,
      appointmentId: appointment.id,
      expectedNotificationRevision: appointment.notificationRevision,
      kind: "visit_consultation",
      scheduledAt: "2026-07-23T16:40:00+09:00",
      place: "4상담실",
      trackIds: [mathTrack.id],
      replaceRemaining: false,
    },
  })
  const updatedMathTrack = updated.state.caseDetails[taskId].tracks.find((item) => item.id === mathTrack.id)
  assert.deepEqual(
    [updatedMathTrack.visitScheduledAt, updatedMathTrack.visitPlace],
    ["2026-07-23T16:40:00+09:00", "4상담실"],
  )

  const canceled = reduceRegistrationSubjectTrackFixture(updated.state, {
    type: "cancelRegistrationAppointment",
    requestKey: "fixture-visit-projection-cancel",
    payload: {
      appointmentId: appointment.id,
      expectedNotificationRevision: updated.result.notificationRevision,
      reason: "예약 취소",
    },
  })
  const canceledMathTrack = canceled.state.caseDetails[taskId].tracks.find((item) => item.id === mathTrack.id)
  assert.deepEqual([canceledMathTrack.visitScheduledAt, canceledMathTrack.visitPlace], [undefined, undefined])
})

test("fixture visit appointment projection removes completed stale values", async () => {
  const { createRegistrationSubjectTrackFixtureState, reduceRegistrationSubjectTrackFixture } = await loadFixtureModule()
  const state = createRegistrationSubjectTrackFixtureState()
  const split = state.caseDetails["fixture-task-split-consultation"]
  const visitTrack = split.tracks.find((item) => item.id === "fixture-track-split-english")
  const visitConsultation = split.consultations.find((item) => item.id === "fixture-consultation-split-english")
  assert.deepEqual(
    [visitTrack.visitScheduledAt, visitTrack.visitPlace],
    ["2026-07-16T14:00:00+09:00", "본관 상담실"],
  )

  const completed = reduceRegistrationSubjectTrackFixture(state, {
    type: "completeRegistrationConsultation",
    requestKey: "fixture-visit-projection-complete",
    payload: {
      consultationId: visitConsultation.id,
      outcome: "waiting",
      waitingKind: "next_term_opening",
      classId: "",
    },
  })
  const completedTrack = completed.state.caseDetails[split.task.id].tracks.find((item) => item.id === visitTrack.id)
  assert.deepEqual([completedTrack.visitScheduledAt, completedTrack.visitPlace], [undefined, undefined])
})

test("fixture 상담 결과는 현재반 대기 claim만 enrollment로 materialize한다", async () => {
  const { createRegistrationSubjectTrackFixtureState, reduceRegistrationSubjectTrackFixture } = await loadFixtureModule()
  const initial = createRegistrationSubjectTrackFixtureState()
  const split = initial.caseDetails["fixture-task-split-consultation"]
  const visitConsultation = split.consultations.find((item) => item.id === "fixture-consultation-split-english")

  const currentClass = reduceRegistrationSubjectTrackFixture(initial, {
    type: "completeRegistrationConsultation",
    requestKey: "fixture-current-class-wait",
    payload: {
      consultationId: visitConsultation.id,
      outcome: "waiting",
      waitingKind: "current_class",
      classId: "fixture-class-eng-a",
    },
  })
  const currentDetail = currentClass.state.caseDetails[split.task.id]
  const claim = currentDetail.enrollments.find((item) => item.trackId === visitConsultation.trackId && item.rosterActive)
  assert.deepEqual(plain({
    classId: claim?.classId,
    status: claim?.status,
    rosterActive: claim?.rosterActive,
    studentId: claim?.studentId,
  }), {
    classId: "fixture-class-eng-a",
    status: "waitlisted",
    rosterActive: true,
    studentId: split.task.studentId,
  })

  const kept = reduceRegistrationSubjectTrackFixture(currentClass.state, {
    type: "transitionRegistrationWaiting",
    requestKey: "fixture-current-class-wait-kept",
    payload: {
      trackId: visitConsultation.trackId,
      action: "change_waiting_kind",
      waitingKind: "current_class",
      classId: "fixture-class-eng-a",
      retakeDecision: "",
      reason: "",
    },
  })
  assert.equal(kept.state.caseDetails[split.task.id].enrollments.filter((item) => item.rosterActive).length, 1)

  const changed = reduceRegistrationSubjectTrackFixture(kept.state, {
    type: "transitionRegistrationWaiting",
    requestKey: "fixture-current-class-wait-cleared",
    payload: {
      trackId: visitConsultation.trackId,
      action: "change_waiting_kind",
      waitingKind: "current_term_opening",
      classId: "fixture-class-eng-a",
      retakeDecision: "",
      reason: "",
    },
  })
  const changedDetail = changed.state.caseDetails[split.task.id]
  assert.equal(changedDetail.enrollments.some((item) => item.rosterActive), false)
  assert.equal(changedDetail.enrollments.find((item) => item.id === claim.id)?.status, "canceled")

  const enrollmentInitial = createRegistrationSubjectTrackFixtureState()
  const enrollmentSplit = enrollmentInitial.caseDetails["fixture-task-split-consultation"]
  const enrollmentConsultation = enrollmentSplit.consultations.find((item) => item.id === "fixture-consultation-split-english")
  const waitingBeforeEnrollment = reduceRegistrationSubjectTrackFixture(enrollmentInitial, {
    type: "completeRegistrationConsultation",
    requestKey: "fixture-current-class-before-enrollment",
    payload: {
      consultationId: enrollmentConsultation.id,
      outcome: "waiting",
      waitingKind: "current_class",
      classId: "fixture-class-eng-a",
    },
  })
  const movedToEnrollment = reduceRegistrationSubjectTrackFixture(waitingBeforeEnrollment.state, {
    type: "transitionRegistrationWaiting",
    requestKey: "fixture-current-class-to-enrollment",
    payload: {
      trackId: enrollmentConsultation.trackId,
      action: "move_to_enrollment",
      waitingKind: "",
      classId: "",
      retakeDecision: "not_required",
      reason: "",
    },
  })
  const enrollmentTrack = movedToEnrollment.state.caseDetails[enrollmentSplit.task.id].tracks.find((item) => item.id === enrollmentConsultation.trackId)
  assert.deepEqual(plain({
    status: enrollmentTrack.status,
    waitingKind: enrollmentTrack.waitingKind,
    activeClaims: movedToEnrollment.state.caseDetails[enrollmentSplit.task.id].enrollments.filter((item) => item.rosterActive).length,
  }), { status: "enrollment_decided", waitingKind: "", activeClaims: 0 })

  const otherInitial = createRegistrationSubjectTrackFixtureState()
  const otherSplit = otherInitial.caseDetails["fixture-task-split-consultation"]
  const otherConsultation = otherSplit.consultations.find((item) => item.id === "fixture-consultation-split-english")
  const nextTerm = reduceRegistrationSubjectTrackFixture(otherInitial, {
    type: "completeRegistrationConsultation",
    requestKey: "fixture-next-term-wait",
    payload: {
      consultationId: otherConsultation.id,
      outcome: "waiting",
      waitingKind: "next_term_opening",
      classId: "fixture-class-eng-a",
    },
  })
  assert.equal(nextTerm.state.caseDetails[otherSplit.task.id].enrollments.some((item) => item.rosterActive), false)
})

test("fixture 상담 상세 저장은 장문 내용을 trim하고 결과와 같은 상담 행에 보존한다", async () => {
  const {
    createRegistrationSubjectTrackFixtureState,
    reduceRegistrationSubjectTrackFixture,
  } = await loadFixtureModule()
  const initial = createRegistrationSubjectTrackFixtureState()
  const consultationId = "fixture-consultation-split-english"

  const saved = reduceRegistrationSubjectTrackFixture(initial, {
    type: "saveRegistrationConsultationDetails",
    requestKey: "fixture-consultation-details-note",
    payload: {
      consultationId,
      status: "completed",
      outcome: "waiting",
      note: "  첫 문단\n\n다음 학기 반을 다시 안내하기로 함  ",
    },
  })

  assert.deepEqual(plain(saved.result), {
    consultationId,
    trackId: "fixture-track-split-english",
    status: "completed",
    outcome: "waiting",
    note: "첫 문단\n\n다음 학기 반을 다시 안내하기로 함",
  })
  assert.equal(
    saved.state.caseDetails["fixture-task-split-consultation"].consultations
      .find((item) => item.id === consultationId)?.note,
    "첫 문단\n\n다음 학기 반을 다시 안내하기로 함",
  )
})

test("fixture 등록 결정 이탈은 계획 수업을 취소하고 현재반 대기 claim만 남긴다", async () => {
  const { createRegistrationSubjectTrackFixtureState, reduceRegistrationSubjectTrackFixture } = await loadFixtureModule()
  const outcome = reduceRegistrationSubjectTrackFixture(createRegistrationSubjectTrackFixtureState(), {
    type: "routeRegistrationEnrollmentDecision",
    requestKey: "fixture-enrollment-decision-to-current-class",
    payload: {
      trackId: "fixture-track-multiple-english",
      destination: "waiting",
      waitingKind: "current_class",
      classId: "fixture-class-eng-special",
    },
  })
  const detail = outcome.state.caseDetails["fixture-task-multiple-classes"]
  const originalRows = detail.enrollments.filter((item) => [
    "fixture-enrollment-multiple-a",
    "fixture-enrollment-multiple-special",
  ].includes(item.id))
  const activeClaims = detail.enrollments.filter((item) => item.trackId === "fixture-track-multiple-english" && item.rosterActive)

  assert.deepEqual(plain(originalRows.map((item) => ({ id: item.id, status: item.status, rosterActive: item.rosterActive }))), [
    { id: "fixture-enrollment-multiple-a", status: "canceled", rosterActive: false },
    { id: "fixture-enrollment-multiple-special", status: "canceled", rosterActive: false },
  ])
  assert.deepEqual(plain(activeClaims.map((item) => ({ classId: item.classId, status: item.status }))), [
    { classId: "fixture-class-eng-special", status: "waitlisted" },
  ])
})

test("fixture 수강 취소의 현재반 대기는 취소 수업과 별도 waitlisted claim을 만든다", async () => {
  const { createRegistrationSubjectTrackFixtureState, reduceRegistrationSubjectTrackFixture } = await loadFixtureModule()
  const outcome = reduceRegistrationSubjectTrackFixture(createRegistrationSubjectTrackFixtureState(), {
    type: "cancelRegistrationEnrollment",
    requestKey: "fixture-cancel-enrollment-to-current-class",
    payload: {
      enrollmentId: "fixture-enrollment-partial-english",
      destination: "waiting",
      waitingKind: "current_class",
      classId: "fixture-class-eng-special",
      reason: "현재 반 대기로 전환",
    },
  })
  const detail = outcome.state.caseDetails["fixture-task-partial-registration"]
  const canceled = detail.enrollments.find((item) => item.id === "fixture-enrollment-partial-english")
  const activeClaims = detail.enrollments.filter((item) => item.trackId === "fixture-track-partial-english" && item.rosterActive)

  assert.deepEqual(plain({ status: canceled.status, rosterActive: canceled.rosterActive }), {
    status: "canceled",
    rosterActive: false,
  })
  assert.deepEqual(plain(activeClaims.map((item) => ({ classId: item.classId, status: item.status }))), [
    { classId: "fixture-class-eng-special", status: "waitlisted" },
  ])
})

test("fixture 입학 처리 취소는 배치 수업을 이력으로 취소하고 현재반 대기 claim을 만든다", async () => {
  const { createRegistrationSubjectTrackFixtureState, reduceRegistrationSubjectTrackFixture } = await loadFixtureModule()
  const outcome = reduceRegistrationSubjectTrackFixture(createRegistrationSubjectTrackFixtureState(), {
    type: "cancelRegistrationAdmissionBatch",
    requestKey: "fixture-cancel-admission-to-current-class",
    payload: {
      batchId: "fixture-batch-partial-2",
      reason: "입학 처리 취소 후 현재 반 대기",
      resolutions: [{
        trackId: "fixture-track-partial-math",
        destination: "waiting",
        waitingKind: "current_class",
        classId: "fixture-class-math-a",
      }],
    },
  })
  const detail = outcome.state.caseDetails["fixture-task-partial-registration"]
  const canceled = detail.enrollments.find((item) => item.id === "fixture-enrollment-partial-math")
  const activeClaims = detail.enrollments.filter((item) => item.trackId === "fixture-track-partial-math" && item.rosterActive)

  assert.deepEqual(plain({
    batchStatus: detail.admissionBatches.find((item) => item.id === "fixture-batch-partial-2").status,
    enrollmentStatus: canceled.status,
    rosterActive: canceled.rosterActive,
    admissionBatchId: canceled.admissionBatchId,
  }), {
    batchStatus: "canceled",
    enrollmentStatus: "canceled",
    rosterActive: false,
    admissionBatchId: "fixture-batch-partial-2",
  })
  assert.deepEqual(plain(activeClaims.map((item) => ({ classId: item.classId, status: item.status }))), [
    { classId: "fixture-class-math-a", status: "waitlisted" },
  ])
})

test("fixture 마이그레이션 현재반 대기는 과목별 classId를 waitlisted claim으로 복원한다", async () => {
  const { createRegistrationSubjectTrackFixtureState, reduceRegistrationSubjectTrackFixture } = await loadFixtureModule()
  const outcome = reduceRegistrationSubjectTrackFixture(createRegistrationSubjectTrackFixtureState(), {
    type: "resolveRegistrationMigrationReview",
    requestKey: "fixture-migration-to-current-class",
    payload: {
      taskId: "fixture-task-migration-review",
      trackStates: [
        {
          trackId: "fixture-track-review-english",
          targetStatus: "waiting",
          waitingKind: "current_class",
          classId: "fixture-class-eng-a",
        },
        {
          trackId: "fixture-track-review-math",
          targetStatus: "waiting",
          waitingKind: "next_term_opening",
          classId: "fixture-class-math-a",
        },
      ],
    },
  })
  const detail = outcome.state.caseDetails["fixture-task-migration-review"]
  const activeClaims = detail.enrollments.filter((item) => item.rosterActive)

  assert.deepEqual(plain(activeClaims.map((item) => ({ trackId: item.trackId, classId: item.classId, status: item.status }))), [
    {
      trackId: "fixture-track-review-english",
      classId: "fixture-class-eng-a",
      status: "waitlisted",
    },
  ])
})

test("fixture reopens terminal tracks without database or provider work and records an exact receipt", async () => {
  const { createRegistrationSubjectTrackFixtureState, reduceRegistrationSubjectTrackFixture } = await loadFixtureModule()
  const initial = createRegistrationSubjectTrackFixtureState()
  const terminal = reduceRegistrationSubjectTrackFixture(initial, {
    type: "routeRegistrationEnrollmentDecision",
    requestKey: "fixture-reopen-terminal",
    payload: {
      trackId: "fixture-track-enrollment-decided-english",
      destination: "not_registered",
      waitingKind: "",
    },
  })
  const reopened = reduceRegistrationSubjectTrackFixture(terminal.state, {
    type: "reopenRegistrationTrack",
    requestKey: "fixture-reopen-consultation",
    payload: {
      trackId: "fixture-track-enrollment-decided-english",
      destination: "consultation_waiting",
      reason: "학부모 재상담 요청",
    },
  })
  const detail = reopened.state.caseDetails["fixture-task-enrollment-decided"]
  const selected = detail.tracks.find((item) => item.id === "fixture-track-enrollment-decided-english")
  const consultation = detail.consultations.find((item) => item.id === reopened.result.consultationId)
  const event = detail.events.find((item) => item.eventType === "track_reopened")

  assert.deepEqual(plain({
    status: selected.status,
    waitingKind: selected.waitingKind,
    retake: selected.levelTestRetakeDecision,
    migrationReviewRequired: selected.migrationReviewRequired,
    stageEnteredAt: selected.stageEnteredAt,
  }), {
    status: "consultation_waiting",
    waitingKind: "",
    retake: "",
    migrationReviewRequired: false,
    stageEnteredAt: "2026-07-13T09:00:00+09:00",
  })
  assert.deepEqual(plain({
    mode: consultation.mode,
    status: consultation.status,
    directorProfileId: consultation.directorProfileId,
    readyAt: consultation.readyAt,
    readySource: consultation.readySource,
  }), {
    mode: "phone",
    status: "waiting",
    directorProfileId: "fixture-profile-english-director",
    readyAt: "2026-07-13T09:00:00+09:00",
    readySource: "track_reopened",
  })
  assert.deepEqual(plain({
    source: event.source,
    destination: event.destination,
    reason: event.reason,
    metadata: event.metadata,
    actorId: event.actorId,
    occurredAt: event.occurredAt,
  }), {
    source: "not_registered",
    destination: "consultation_waiting",
    reason: "학부모 재상담 요청",
    metadata: { consultationId: consultation.id },
    actorId: "fixture-profile-staff",
    occurredAt: "2026-07-13T09:00:00+09:00",
  })
  assert.deepEqual(plain(reopened.state.externalCallLedger), [])

  const replay = reduceRegistrationSubjectTrackFixture(reopened.state, {
    type: "reopenRegistrationTrack",
    requestKey: "fixture-reopen-consultation",
    payload: {
      trackId: "fixture-track-enrollment-decided-english",
      destination: "consultation_waiting",
      reason: "학부모 재상담 요청",
    },
  })
  assert.deepEqual(plain(replay.result), plain(reopened.result))
  assert.equal(replay.state.caseDetails["fixture-task-enrollment-decided"].consultations.length, detail.consultations.length)
  assert.equal(replay.state.caseDetails["fixture-task-enrollment-decided"].events.length, detail.events.length)
  assert.equal(replay.state.externalCallLedger.length, 0)
})

test("fixture roles cover assigned sibling directors, staff, and read-only assistant", async () => {
  const {
    createRegistrationSubjectTrackFixtureState,
    resolveRegistrationSubjectTrackFixtureViewer,
  } = await loadFixtureModule()
  const state = createRegistrationSubjectTrackFixtureState()

  assert.deepEqual(plain(resolveRegistrationSubjectTrackFixtureViewer(state, "english_admin")), {
    key: "english_admin",
    viewerId: "fixture-profile-english-director",
    viewerRole: "admin",
  })
  assert.deepEqual(plain(resolveRegistrationSubjectTrackFixtureViewer(state, "math_admin")), {
    key: "math_admin",
    viewerId: "fixture-profile-math-director",
    viewerRole: "admin",
  })
  assert.equal(resolveRegistrationSubjectTrackFixtureViewer(state, "staff").viewerRole, "staff")
  assert.equal(resolveRegistrationSubjectTrackFixtureViewer(state, "assistant").viewerRole, "assistant")
  assert.deepEqual(plain(resolveRegistrationSubjectTrackFixtureViewer(state, "science_teacher")), {
    key: "science_teacher",
    viewerId: "fixture-profile-science-director",
    viewerRole: "teacher",
  })
  assert.equal(resolveRegistrationSubjectTrackFixtureViewer(state, "unknown").key, "english_admin")
})

test("fixture reducer applies independent subject mutations once per request receipt", async () => {
  const {
    createRegistrationSubjectTrackFixtureState,
    reduceRegistrationSubjectTrackFixture,
  } = await loadFixtureModule()
  const initial = createRegistrationSubjectTrackFixtureState()
  const command = {
    type: "completeRegistrationLevelTestAttempt",
    requestKey: "fixture-request-complete-english",
    payload: {
      attemptId: "fixture-attempt-dual-english",
      status: "completed",
      materialLink: "https://drive.google.com/fixture/english-result",
    },
  }
  const first = reduceRegistrationSubjectTrackFixture(initial, command)
  const replay = reduceRegistrationSubjectTrackFixture(first.state, command)

  assert.equal(first.state.caseDetails["fixture-task-dual-test"].tracks.find((track) => track.subject === "영어").status, "consultation_waiting")
  assert.equal(first.state.caseDetails["fixture-task-dual-test"].tracks.find((track) => track.subject === "수학").status, "level_test_scheduled")
  assert.equal(first.state.caseDetails["fixture-task-dual-test"].levelTests.find((attempt) => attempt.trackId === "fixture-track-dual-english").materialLink, "https://drive.google.com/fixture/english-result")
  assert.deepEqual(plain(replay.result), plain(first.result))
  assert.deepEqual(plain(replay.state), plain(first.state))
  assert.equal(Object.keys(first.state.receipts).length, 1)
  assert.deepEqual(first.state.externalCallLedger, [])

  assert.throws(() => reduceRegistrationSubjectTrackFixture(first.state, {
    ...command,
    payload: { ...command.payload, attemptId: "fixture-attempt-dual-math" },
  }), /registration_subject_track_fixture_request_key_conflict/)
})

test("fixture saves a level-test result without moving the workflow stage", async () => {
  const {
    createRegistrationSubjectTrackFixtureState,
    reduceRegistrationSubjectTrackFixture,
  } = await loadFixtureModule()
  const initial = createRegistrationSubjectTrackFixtureState()
  const command = {
    type: "saveRegistrationLevelTestResult",
    requestKey: "fixture-request-save-english-result",
    payload: {
      attemptId: "fixture-attempt-dual-english",
      status: "completed",
      materialLink: "https://chat.google.com/room/fixture-result",
    },
  }

  const saved = reduceRegistrationSubjectTrackFixture(initial, command)
  const detail = saved.state.caseDetails["fixture-task-dual-test"]
  const track = detail.tracks.find((item) => item.id === "fixture-track-dual-english")
  const attempt = detail.levelTests.find((item) => item.id === "fixture-attempt-dual-english")

  assert.deepEqual(plain(saved.result), {
    attemptId: "fixture-attempt-dual-english",
    trackId: "fixture-track-dual-english",
    status: "completed",
    materialLink: "https://chat.google.com/room/fixture-result",
  })
  assert.equal(track.status, "level_test_scheduled")
  assert.equal(attempt.status, "completed")
  assert.equal(attempt.materialLink, "https://chat.google.com/room/fixture-result")
  assert.equal(Object.keys(saved.state.receipts).length, 1)
  assert.deepEqual(saved.state.externalCallLedger, [])
})

test("fixture runtime restores the previous mounted adapter and never enables unknown environments", async () => {
  const {
    executeRegistrationSubjectTrackFixtureAction,
    installRegistrationSubjectTrackFixtureRuntime,
  } = await loadFixtureRuntimeModule()
  const adapter = (label) => ({
    executeAction: async () => label,
    loadCase: async () => ({}),
    loadWorkspaceData: async () => ({}),
    loadOptionData: async () => ({}),
    loadClassDetails: async () => ({}),
  })
  const cleanupA = installRegistrationSubjectTrackFixtureRuntime("test", "registration-subject-tracks", adapter("A"))
  const cleanupB = installRegistrationSubjectTrackFixtureRuntime("test", "registration-subject-tracks", adapter("B"))
  assert.equal(await executeRegistrationSubjectTrackFixtureAction("noop", {}), "B")
  cleanupB()
  assert.equal(await executeRegistrationSubjectTrackFixtureAction("noop", {}), "A")
  cleanupA()
  assert.equal(executeRegistrationSubjectTrackFixtureAction("noop", {}), null)
})

test("fixture runtime preserves the active adapter's exact numeric intake version", async () => {
  const {
    installRegistrationSubjectTrackFixtureRuntime,
    loadRegistrationSubjectTrackFixtureIntakeRuntimeVersion,
  } = await loadFixtureRuntimeModule()
  const adapter = {
    intakeWorkflowRuntimeVersion: 1,
    executeAction: async () => ({}),
    loadCase: async () => ({}),
    loadWorkspaceData: async () => ({}),
    loadOptionData: async () => ({}),
    loadClassDetails: async () => ({}),
  }

  assert.equal(loadRegistrationSubjectTrackFixtureIntakeRuntimeVersion(), null)
  const ignored = installRegistrationSubjectTrackFixtureRuntime("production", "registration-subject-tracks", adapter)
  assert.equal(loadRegistrationSubjectTrackFixtureIntakeRuntimeVersion(), null)
  ignored()

  const cleanupA = installRegistrationSubjectTrackFixtureRuntime("test", "registration-subject-tracks", adapter)
  const cleanupB = installRegistrationSubjectTrackFixtureRuntime("test", "registration-subject-tracks", { ...adapter })
  assert.equal(loadRegistrationSubjectTrackFixtureIntakeRuntimeVersion(), 1)
  cleanupA()
  assert.equal(loadRegistrationSubjectTrackFixtureIntakeRuntimeVersion(), 1)
  cleanupB()
  assert.equal(loadRegistrationSubjectTrackFixtureIntakeRuntimeVersion(), null)

  const cleanupWrongVersion = installRegistrationSubjectTrackFixtureRuntime(
    "test",
    "registration-subject-tracks",
    { ...adapter, intakeWorkflowRuntimeVersion: 0 },
  )
  assert.equal(loadRegistrationSubjectTrackFixtureIntakeRuntimeVersion(), 0)
  cleanupWrongVersion()
  assert.equal(loadRegistrationSubjectTrackFixtureIntakeRuntimeVersion(), null)
})

test("fixture runtime fails closed while the exact fixture URL is waiting for its adapter", async () => {
  const { exports: runtime, context } = await loadTsModuleWithContext(fixtureRuntimeUrl)
  context.process = { env: { NODE_ENV: "test" } }
  context.URLSearchParams = URLSearchParams
  context.window = { location: { search: "?fixture=registration-subject-tracks" } }

  const pendingAction = runtime.executeRegistrationSubjectTrackFixtureAction("noop", {})
  assert.equal(typeof pendingAction?.then, "function")
  await assert.rejects(
    pendingAction,
    /registration_subject_track_fixture_runtime_not_ready/,
  )
})

test("browser fixture runtime ignores a stale adapter after the exact fixture URL is removed", async () => {
  const { exports: runtime, context } = await loadTsModuleWithContext(fixtureRuntimeUrl)
  context.process = { env: { NODE_ENV: "test" } }
  context.URLSearchParams = URLSearchParams
  context.window = { location: { search: "?fixture=registration-subject-tracks" } }
  const adapter = {
    intakeWorkflowRuntimeVersion: 1,
    executeAction: async () => "fixture",
    loadCase: async () => ({}),
    loadWorkspaceData: async () => ({}),
    loadOptionData: async () => ({}),
    loadClassDetails: async () => ({}),
  }
  const cleanup = runtime.installRegistrationSubjectTrackFixtureRuntime(
    "test",
    "registration-subject-tracks",
    adapter,
  )

  assert.equal(await runtime.executeRegistrationSubjectTrackFixtureAction("noop", {}), "fixture")
  context.window.location.search = ""
  assert.equal(runtime.executeRegistrationSubjectTrackFixtureAction("noop", {}), null)
  cleanup()
})

test("fixture runtime exposes a dev-only replay bridge and removes it on cleanup", async () => {
  const fixture = await loadFixtureModule()
  const { exports: runtime, context } = await loadTsModuleWithContext(fixtureRuntimeUrl)
  let state = fixture.createRegistrationSubjectTrackFixtureState()
  const adapter = fixture.createRegistrationSubjectTrackFixtureAdapter({
    getState: () => state,
    replaceState: (next) => { state = next },
  })
  const input = initialWorkflowInput({
    subjects: ["영어", "수학"],
    subjectPlans: { 영어: "direct_phone", 수학: "visit" },
    levelTestAppointment: null,
    visitAppointment: {
      scheduledAt: "2026-07-20T10:00:00+09:00",
      place: "상담실 2",
      subjects: ["수학"],
    },
    directorOverrides: {
      영어: "fixture-profile-english-director",
      수학: "fixture-profile-math-director",
    },
    requestKey: "fixture-browser-replay",
  })

  assert.equal(runtime.REGISTRATION_SUBJECT_TRACK_FIXTURE_DEBUG_GLOBAL, "__TIPS_REGISTRATION_SUBJECT_TRACK_FIXTURE_DEBUG__")
  const ignored = runtime.installRegistrationSubjectTrackFixtureRuntime(
    "production",
    "registration-subject-tracks",
    adapter,
  )
  assert.equal(context[runtime.REGISTRATION_SUBJECT_TRACK_FIXTURE_DEBUG_GLOBAL], undefined)
  ignored()

  const cleanup = runtime.installRegistrationSubjectTrackFixtureRuntime(
    "test",
    "registration-subject-tracks",
    adapter,
  )
  const bridge = context[runtime.REGISTRATION_SUBJECT_TRACK_FIXTURE_DEBUG_GLOBAL]
  assert.equal(typeof bridge?.snapshot, "function")
  assert.equal(typeof bridge?.replayLastCreate, "function")
  assert.equal(typeof bridge?.setNextActionBehavior, "function")
  assert.equal(typeof bridge?.setNextFault, "function")
  assert.equal(typeof bridge?.setNextCustomerMessageStatus, "function")
  bridge.setNextCustomerMessageStatus("unknown")
  assert.throws(
    () => bridge.setNextCustomerMessageStatus("pending"),
    /registration_subject_track_fixture_customer_message_status_invalid/,
  )
  const customerPreview = await adapter.customerMessageClient.preview({
    messageKind: "admission_application",
    sourceId: "fixture-task-multiple-classes",
  })
  const customerResult = await adapter.customerMessageClient.send({
    previewId: customerPreview.previewId,
    requestKey: "40000000-0000-4000-8000-000000000001",
  })
  assert.equal(customerResult.currentStatus, "unknown")
  assert.equal(customerResult.canCheck, true)
  const initialSnapshot = plain(bridge.snapshot())
  assert.equal(initialSnapshot.lastCreate, null)
  assert.deepEqual(initialSnapshot.notificationTargetHistory, plain(state.notificationTargetHistory))
  assert.deepEqual(initialSnapshot.notificationJobs, plain(state.notificationJobs))

  const originalResult = await adapter.executeAction("createRegistrationCaseWithInitialWorkflow", input)
  await adapter.executeAction("sendRegistrationVisitNotificationTarget", originalResult.notificationTargets[0])
  const before = plain(bridge.snapshot())
  assert.equal(before.lastCreate.command.requestKey, input.requestKey)
  assert.deepEqual(before.lastCreate.command.payload, plain(input))
  assert.deepEqual(before.lastCreate.result, plain(originalResult))
  assert.deepEqual(before.lastCreate.result.notificationJobs, [])
  assert.equal(before.counts.cases, 12)
  assert.equal(before.counts.tracks, 20)
  assert.equal(before.counts.appointments, 6)
  assert.equal(before.counts.externalCalls, 1)
  assert.equal(before.counts.notificationReceipts, 1)

  const replay = plain(await bridge.replayLastCreate())
  const after = plain(bridge.snapshot())
  assert.equal(replay.requestKey, input.requestKey)
  assert.deepEqual(replay.originalResult, replay.replayResult)
  assert.deepEqual(replay.beforeCounts, replay.afterCounts)
  assert.deepEqual(after.counts, before.counts)
  assert.deepEqual(after.lastCreate.command, before.lastCreate.command)

  bridge.setNextCustomerMessageStatus("unknown")
  cleanup()
  assert.equal(context[runtime.REGISTRATION_SUBJECT_TRACK_FIXTURE_DEBUG_GLOBAL], undefined)

  const cleanupAgain = runtime.installRegistrationSubjectTrackFixtureRuntime(
    "test",
    "registration-subject-tracks",
    adapter,
  )
  const resetPreview = await adapter.customerMessageClient.preview({
    messageKind: "waiting_notice",
    sourceId: "fixture-track-waiting-notice-english",
  })
  const resetResult = await adapter.customerMessageClient.send({
    previewId: resetPreview.previewId,
    requestKey: "40000000-0000-4000-8000-000000000002",
  })
  assert.equal(resetResult.currentStatus, "accepted")
  cleanupAgain()
})

test("fixture option fault is scoped to one option load and never records an external call", async () => {
  const fixture = await loadFixtureModule()
  let state = fixture.createRegistrationSubjectTrackFixtureState()
  const adapter = fixture.createRegistrationSubjectTrackFixtureAdapter({
    getState: () => state,
    replaceState: (next) => { state = next },
  })

  adapter.debugSetNextFault({
    kind: "option_data_once",
    error: "fixture_option_data_unavailable",
  })
  await adapter.loadWorkspaceData()
  await adapter.executeAction("updateRegistrationCaseCommon", {
    taskId: "fixture-task-enrollment-decided",
    expectedCommonRevision: 1,
    studentName: "합성인물17",
    campus: "본관",
    priority: "normal",
    schoolGrade: "고1",
    schoolName: "중앙고",
    parentPhone: REGISTRATION_SYNTHETIC_PHONES.parent,
    studentPhone: REGISTRATION_SYNTHETIC_PHONES.student,
    inquiryAt: "2026-07-12T09:00:00+09:00",
    requestNote: "다른 동작은 fault를 소비하지 않음",
    requestKey: "fixture-option-fault-unrelated-action",
  })
  await assert.rejects(adapter.loadOptionData(), /fixture_option_data_unavailable/)
  const options = await adapter.loadOptionData()

  assert.equal(options.schemaReady, true)
  assert.equal(state.externalCallLedger.length, 0)
})

test("fixture state digest detects a same-count canonical mutation before navigation", async () => {
  const fixture = await loadFixtureModule()
  let state = fixture.createRegistrationSubjectTrackFixtureState()
  const adapter = fixture.createRegistrationSubjectTrackFixtureAdapter({
    getState: () => state,
    replaceState: (next) => { state = next },
  })
  const taskId = "fixture-task-dual-test"
  const before = plain(adapter.debugSnapshot())

  adapter.debugSetNextFault({
    kind: "common_revision_conflict_once",
    taskId,
    canonicalRequestNote: "navigation ledger must detect this same-count mutation",
  })
  await assert.rejects(adapter.executeAction("updateRegistrationCaseCommon", {
    taskId,
    expectedCommonRevision: 1,
    studentName: state.caseDetails[taskId].task.studentName,
    campus: "본관",
    priority: "normal",
    schoolGrade: "고1",
    schoolName: "중앙고",
    parentPhone: REGISTRATION_SYNTHETIC_PHONES.parent,
    studentPhone: REGISTRATION_SYNTHETIC_PHONES.student,
    inquiryAt: "2026-07-12T09:00:00+09:00",
    requestNote: "local attempted value",
    requestKey: "fixture-state-digest-conflict",
  }), /registration_common_revision_conflict/)
  const after = plain(adapter.debugSnapshot())

  assert.deepEqual(after.counts, before.counts, "the mutation must not rely on count changes")
  assert.notEqual(after.stateDigest, before.stateDigest)
})

test("fixture common conflict updates canonical state once and remains scoped to its task", async () => {
  const fixture = await loadFixtureModule()
  let state = fixture.createRegistrationSubjectTrackFixtureState()
  const adapter = fixture.createRegistrationSubjectTrackFixtureAdapter({
    getState: () => state,
    replaceState: (next) => { state = next },
  })
  const commonPayload = (taskId, expectedCommonRevision, requestNote, requestKey) => ({
    taskId,
    expectedCommonRevision,
    studentName: state.caseDetails[taskId].task.studentName,
    campus: "본관",
    priority: "normal",
    schoolGrade: "고1",
    schoolName: "중앙고",
    parentPhone: REGISTRATION_SYNTHETIC_PHONES.parent,
    studentPhone: REGISTRATION_SYNTHETIC_PHONES.student,
    inquiryAt: "2026-07-12T09:00:00+09:00",
    requestNote,
    requestKey,
  })

  adapter.debugSetNextFault({
    kind: "common_revision_conflict_once",
    taskId: "fixture-task-dual-test",
    canonicalRequestNote: "다른 담당자가 먼저 저장한 요청 사항",
  })
  await adapter.executeAction(
    "updateRegistrationCaseCommon",
    commonPayload("fixture-task-enrollment-decided", 1, "무관한 신청서 저장", "fixture-conflict-other-task"),
  )
  await assert.rejects(
    adapter.executeAction(
      "updateRegistrationCaseCommon",
      commonPayload("fixture-task-dual-test", 1, "내가 저장하려던 요청 사항", "fixture-conflict-attempt"),
    ),
    /registration_common_revision_conflict/,
  )

  const conflicted = state.caseDetails["fixture-task-dual-test"]
  assert.equal(conflicted.commonRevision, 2)
  assert.equal(conflicted.task.registration.requestNote, "다른 담당자가 먼저 저장한 요청 사항")
  assert.equal(
    state.workspaceData.tasks.find((task) => task.id === conflicted.task.id)?.registration?.requestNote,
    "다른 담당자가 먼저 저장한 요청 사항",
  )
  assert.equal(state.receipts["fixture-conflict-attempt"], undefined)

  await adapter.executeAction(
    "updateRegistrationCaseCommon",
    commonPayload("fixture-task-dual-test", 2, "내가 저장하려던 요청 사항", "fixture-conflict-resubmit"),
  )
  assert.equal(state.caseDetails["fixture-task-dual-test"].commonRevision, 3)
  assert.equal(state.caseDetails["fixture-task-dual-test"].task.registration.requestNote, "내가 저장하려던 요청 사항")
  assert.equal(state.externalCallLedger.length, 0)
})

test("fixture common conflict preserves an explicit empty canonical request note", async () => {
  const fixture = await loadFixtureModule()
  let state = fixture.createRegistrationSubjectTrackFixtureState()
  const adapter = fixture.createRegistrationSubjectTrackFixtureAdapter({
    getState: () => state,
    replaceState: (next) => { state = next },
  })
  const taskId = "fixture-task-dual-test"
  adapter.debugSetNextFault({
    kind: "common_revision_conflict_once",
    taskId,
    canonicalRequestNote: "",
  })
  await assert.rejects(adapter.executeAction("updateRegistrationCaseCommon", {
    taskId,
    expectedCommonRevision: 1,
    studentName: state.caseDetails[taskId].task.studentName,
    campus: "본관",
    priority: "normal",
    schoolGrade: "고1",
    schoolName: "중앙고",
    parentPhone: REGISTRATION_SYNTHETIC_PHONES.parent,
    studentPhone: REGISTRATION_SYNTHETIC_PHONES.student,
    inquiryAt: "2026-07-12T09:00:00+09:00",
    requestNote: "내 요청 사항",
    requestKey: "fixture-empty-canonical-conflict",
  }), /registration_common_revision_conflict/)
  assert.equal(state.caseDetails[taskId].task.registration.requestNote, "")
  assert.equal(state.caseDetails[taskId].commonRevision, 2)
})

test("fixture debug behavior injects one slow or failed action before mutation", async () => {
  const fixture = await loadFixtureModule()
  let state = fixture.createRegistrationSubjectTrackFixtureState()
  const adapter = fixture.createRegistrationSubjectTrackFixtureAdapter({
    getState: () => state,
    replaceState: (next) => { state = next },
  })
  const failedInput = {
    trackId: "fixture-track-enrollment-decided-english",
    destination: "not_registered",
    waitingKind: "",
    requestKey: "fixture-debug-failed-action",
  }
  const beforeFailure = plain(state)

  adapter.debugSetNextActionBehavior({
    type: "routeRegistrationEnrollmentDecision",
    error: "registration_fixture_forced_failure",
  })
  await assert.rejects(
    adapter.executeAction("routeRegistrationEnrollmentDecision", failedInput),
    /registration_fixture_forced_failure/,
  )
  assert.deepEqual(plain(state), beforeFailure)

  await adapter.executeAction("routeRegistrationEnrollmentDecision", failedInput)
  assert.equal(state.caseDetails["fixture-task-enrollment-decided"].tracks[0].status, "not_registered")

  let settled = false
  adapter.debugSetNextActionBehavior({
    type: "reopenRegistrationTrack",
    delayMs: 30,
  })
  const delayed = adapter.executeAction("reopenRegistrationTrack", {
    trackId: "fixture-track-enrollment-decided-english",
    destination: "inquiry",
    reason: "지연 응답 검증",
    requestKey: "fixture-debug-delayed-action",
  }).then((result) => {
    settled = true
    return result
  })
  await new Promise((resolve) => setTimeout(resolve, 5))
  assert.equal(settled, false)
  await delayed
  assert.equal(settled, true)
  assert.equal(state.caseDetails["fixture-task-enrollment-decided"].tracks[0].status, "inquiry")
  assert.equal(state.externalCallLedger.length, 0)
})

test("public intake probe and create use the fixture before any database path", async () => {
  const fixtureResponse = {
    taskId: "fixture-task-created",
    commonRevision: 1,
    subjects: ["영어"],
    tracks: [],
    appointments: [],
    notificationTargets: [],
  }
  const { service, calls } = await loadServiceBoundary({
    fixtureVersion: 1,
    executeFixtureAction: (type) => type === "createRegistrationCaseWithInitialWorkflow"
      ? Promise.resolve(fixtureResponse)
      : null,
  })

  assert.deepEqual(plain(await service.probeRegistrationIntakeWorkflowRuntime()), {
    available: true,
    version: 1,
  })
  assert.equal(calls.databaseProbe, 0)

  const input = initialWorkflowInput({ subjects: ["영어"], subjectPlans: { 영어: "inquiry" }, levelTestAppointment: null })
  assert.strictEqual(await service.createRegistrationCaseWithInitialWorkflow(input), fixtureResponse)
  assert.deepEqual(calls.fixtureActions.map(([type]) => type), ["createRegistrationCaseWithInitialWorkflow"])
  assert.equal(calls.rpc.length, 0)

  const fallback = await loadServiceBoundary({
    databaseIntakeState: { available: true, version: 1 },
    rpcResult: { data: fixtureResponse, error: null },
  })
  assert.deepEqual(plain(await fallback.service.probeRegistrationIntakeWorkflowRuntime()), {
    available: true,
    version: 1,
  })
  assert.equal(fallback.calls.databaseProbe, 1)
  assert.deepEqual(
    plain(await fallback.service.createRegistrationCaseWithInitialWorkflow(input)),
    fixtureResponse,
  )
  assert.deepEqual(fallback.calls.fixtureActions.map(([type]) => type), ["createRegistrationCaseWithInitialWorkflow"])
  assert.equal(fallback.calls.rpc[0][0], "create_registration_case_with_initial_workflow_v1")
})

test("a wrong fixture intake version remains observable while subject runtime stays ready", async () => {
  const { service, calls } = await loadServiceBoundary({ fixtureVersion: 2 })

  assert.deepEqual(plain(await service.probeRegistrationSubjectTrackRuntime()), {
    mode: "ready",
    version: 1,
  })
  assert.deepEqual(plain(await service.probeRegistrationIntakeWorkflowRuntime()), {
    available: true,
    version: 2,
  })
  assert.equal(calls.databaseProbe, 0)
  await assert.rejects(
    service.createRegistrationCaseWithInitialWorkflow(initialWorkflowInput()),
    /registration_intake_runtime_mismatch/,
  )
  assert.equal(calls.rpc.length, 0)
})

test("a thrown fixture create error propagates and never falls through to Supabase", async () => {
  const fixtureError = new Error("registration_initial_subject_plan_invalid")
  const { service, calls } = await loadServiceBoundary({
    fixtureVersion: 1,
    executeFixtureAction() { throw fixtureError },
  })

  assert.throws(
    () => service.createRegistrationCaseWithInitialWorkflow(initialWorkflowInput()),
    (error) => error === fixtureError,
  )
  assert.equal(calls.rpc.length, 0)
})

test("public fixture-first persistence wrappers reject noncanonical level-test places before mutation", async () => {
  const fixtureResponse = {
    taskId: "fixture-task-created",
    commonRevision: 1,
    subjects: ["영어"],
    tracks: [],
    appointments: [],
    notificationTargets: [],
  }
  const { service, calls } = await loadServiceBoundary({
    fixtureVersion: 1,
    executeFixtureAction: (type) => type === "createRegistrationCaseWithInitialWorkflow"
      ? Promise.resolve(fixtureResponse)
      : Promise.resolve({ appointmentId: "fixture-appointment-created", notificationRevision: 1 }),
  })

  assert.throws(
    () => service.createRegistrationCaseWithInitialWorkflow(initialWorkflowInput({
      levelTestAppointment: {
        scheduledAt: "2026-07-14T10:00:00+09:00",
        place: "본관 201호",
        subjects: ["영어"],
      },
    })),
    /registration_level_test_place_invalid/,
  )
  assert.equal(calls.fixtureActions.length, 0)

  const saveInput = {
    appointmentId: null,
    taskId: "fixture-task-dual-test",
    kind: "level_test",
    scheduledAt: "2026-07-20T10:00:00+09:00",
    place: "별관 301호",
    trackIds: ["fixture-track-dual-english"],
    replaceRemaining: false,
    expectedNotificationRevision: null,
    requestKey: "fixture-invalid-place-save",
  }
  assert.throws(
    () => service.saveRegistrationSharedAppointment(saveInput),
    /registration_level_test_place_invalid/,
  )
  assert.equal(calls.fixtureActions.length, 0)

  await service.saveRegistrationSharedAppointment({
    ...saveInput,
    kind: "visit_consultation",
    place: "별관 301호",
    requestKey: "fixture-visit-place-save",
  })
  assert.equal(calls.fixtureActions.length, 1)
  assert.equal(calls.fixtureActions[0][1].place, "별관 301호")
})

test("fixture reducer rejects noncanonical level-test places without changing state", async () => {
  const { createRegistrationSubjectTrackFixtureState, reduceRegistrationSubjectTrackFixture } = await loadFixtureModule()
  const initial = createRegistrationSubjectTrackFixtureState()
  const snapshot = plain(initial)
  const invalidCreate = initialWorkflowInput({
    levelTestAppointment: {
      scheduledAt: "2026-07-14T10:00:00+09:00",
      place: "본관 201호",
      subjects: ["영어"],
    },
    requestKey: "fixture-reducer-invalid-create-place",
  })

  assert.throws(
    () => reduceRegistrationSubjectTrackFixture(initial, {
      type: "createRegistrationCaseWithInitialWorkflow",
      requestKey: invalidCreate.requestKey,
      payload: invalidCreate,
    }),
    /registration_level_test_place_invalid/,
  )
  assert.deepEqual(plain(initial), snapshot)

  assert.throws(
    () => reduceRegistrationSubjectTrackFixture(initial, {
      type: "saveRegistrationSharedAppointment",
      requestKey: "fixture-reducer-invalid-save-place",
      payload: {
        taskId: "fixture-task-dual-test",
        appointmentId: "fixture-appointment-dual-test",
        expectedNotificationRevision: 1,
        kind: "level_test",
        scheduledAt: "2026-07-20T10:00:00+09:00",
        place: "별관 301호",
        trackIds: ["fixture-track-dual-english"],
        replaceRemaining: false,
      },
    }),
    /registration_level_test_place_invalid/,
  )
  assert.deepEqual(plain(initial), snapshot)
})

test("fixture atomic create materializes mixed subject paths and exact canonical events once", async () => {
  const {
    createRegistrationSubjectTrackFixtureState,
    reduceRegistrationSubjectTrackFixture,
  } = await loadFixtureModule()
  const initial = createRegistrationSubjectTrackFixtureState()
  const input = initialWorkflowInput({ campus: "별관" })
  const outcome = reduceRegistrationSubjectTrackFixture(initial, {
    type: "createRegistrationCaseWithInitialWorkflow",
    requestKey: input.requestKey,
    payload: input,
  })
  const result = outcome.result
  const detail = outcome.state.caseDetails[result.taskId]
  const [english, math] = detail.tracks
  const levelTest = detail.levelTests[0]
  const phone = detail.consultations[0]

  assert.deepEqual(plain(result.subjects), ["영어", "수학"])
  assert.deepEqual(plain(detail.tracks.map((item) => [item.subject, item.status])), [
    ["영어", "level_test_scheduled"],
    ["수학", "consultation_waiting"],
  ])
  assert.equal(detail.appointments.length, 1)
  assert.equal(detail.appointments[0].kind, "level_test")
  assert.equal(detail.levelTests.length, 1)
  assert.equal(levelTest.trackId, english.id)
  assert.equal(levelTest.appointmentId, detail.appointments[0].id)
  assert.equal(detail.consultations.length, 1)
  assert.equal(phone.trackId, math.id)
  assert.deepEqual([phone.mode, phone.status, phone.readyAt, phone.readySource], [
    "phone", "waiting", input.inquiryAt, "inquiry",
  ])
  assert.deepEqual([math.phoneReadyAt, math.phoneReadySource], [input.inquiryAt, "inquiry"])
  assert.deepEqual([english.phoneReadyAt, english.phoneReadySource], [null, null])
  assert.equal(outcome.state.workspaceData.tasks.filter((task) => task.id === result.taskId).length, 1)
  assert.equal(outcome.state.caseDetails[result.taskId].task.id, result.taskId)
  assert.equal(detail.task.campus, input.campus)
  assert.equal(detail.task.status, "in_progress")
  assert.equal(detail.task.registration.pipelineStatus, "1. 레벨테스트 예약")
  assert.deepEqual(
    [detail.task.assigneeId, detail.task.assigneeLabel, detail.task.assigneeTeam],
    ["", "", ""],
  )
  assert.equal(detail.task.secondaryAssigneeId, english.directorProfileId)
  assert.equal(detail.task.registration.counselor, english.directorName)
  assert.equal(result.commonRevision, 1)
  assert.equal(result.appointments.length, 1)
  assert.deepEqual(plain(result.notificationTargets), [])

  const parentEvent = detail.events.find((event) => event.eventType === "registration_case_created")
  assert.deepEqual(plain(parentEvent.metadata), {
    version: 1,
    actorId: "fixture-profile-staff",
    subjects: ["영어", "수학"],
    occurredAt: "2026-07-13T09:00:00+09:00",
  })
  const levelEvent = detail.events.find((event) => event.trackId === english.id)
  assert.deepEqual(plain({
    eventType: levelEvent.eventType,
    source: levelEvent.source,
    destination: levelEvent.destination,
    metadata: levelEvent.metadata,
  }), {
    eventType: "level_test_scheduled",
    source: "inquiry",
    destination: "level_test_scheduled",
    metadata: {
      appointmentId: detail.appointments[0].id,
      notificationRevision: 1,
      kind: "level_test",
      scheduledAt: input.levelTestAppointment.scheduledAt,
      place: input.levelTestAppointment.place,
      activityId: levelTest.id,
      attemptNumber: 1,
      activeTrackIds: [english.id],
      canceledTrackIds: [],
      changeKind: "created",
    },
  })
  const phoneEvent = detail.events.find((event) => event.trackId === math.id)
  assert.deepEqual(plain({ eventType: phoneEvent.eventType, source: phoneEvent.source, destination: phoneEvent.destination, metadata: phoneEvent.metadata }), {
    eventType: "inquiry_routed",
    source: "inquiry",
    destination: "consultation_waiting",
    metadata: { consultationId: phone.id, initialAction: "direct_phone" },
  })
  assert.equal(Object.keys(outcome.state.receipts).length, 1)
  assert.deepEqual(plain(outcome.state.externalCallLedger), [])
})

test("fixture atomic create recomputes the inquiry-only parent projection", async () => {
  const { createRegistrationSubjectTrackFixtureState, reduceRegistrationSubjectTrackFixture } = await loadFixtureModule()
  const input = initialWorkflowInput({
    subjectPlans: { 수학: "inquiry", 영어: "inquiry" },
    levelTestAppointment: null,
  })
  const { state, result } = reduceRegistrationSubjectTrackFixture(createRegistrationSubjectTrackFixtureState(), {
    type: "createRegistrationCaseWithInitialWorkflow",
    requestKey: input.requestKey,
    payload: input,
  })
  const detail = state.caseDetails[result.taskId]
  const english = detail.tracks[0]

  assert.equal(detail.task.status, "requested")
  assert.equal(detail.task.registration.pipelineStatus, "0. 등록 문의")
  assert.equal(detail.task.secondaryAssigneeId, english.directorProfileId)
  assert.equal(detail.task.secondaryAssigneeLabel, english.directorName)
  assert.equal(detail.task.registration.counselor, english.directorName)
})

test("fixture atomic create shares one level-test appointment across two attempts", async () => {
  const { createRegistrationSubjectTrackFixtureState, reduceRegistrationSubjectTrackFixture } = await loadFixtureModule()
  const input = initialWorkflowInput({
    subjectPlans: { 영어: "level_test", 수학: "level_test" },
    levelTestAppointment: {
      scheduledAt: "2026-07-14T10:00:00+09:00",
      place: "본관",
      subjects: ["수학", "영어"],
    },
  })
  const { state, result } = reduceRegistrationSubjectTrackFixture(createRegistrationSubjectTrackFixtureState(), {
    type: "createRegistrationCaseWithInitialWorkflow",
    requestKey: input.requestKey,
    payload: input,
  })
  const detail = state.caseDetails[result.taskId]

  assert.equal(detail.appointments.length, 1)
  assert.equal(detail.levelTests.length, 2)
  assert.equal(new Set(detail.levelTests.map((attempt) => attempt.appointmentId)).size, 1)
  assert.deepEqual(plain(detail.levelTests.map((attempt) => attempt.trackId).sort()), plain(detail.tracks.map((track) => track.id).sort()))
  assert.deepEqual(plain(result.notificationTargets), [])
  assert.deepEqual(plain(state.externalCallLedger), [])
})

test("fixture atomic create shares one visit appointment and one notification target", async () => {
  const { createRegistrationSubjectTrackFixtureState, reduceRegistrationSubjectTrackFixture } = await loadFixtureModule()
  const input = initialWorkflowInput({
    subjectPlans: { 영어: "visit", 수학: "visit" },
    levelTestAppointment: null,
    visitAppointment: {
      scheduledAt: "2026-07-15T15:00:00+09:00",
      place: "상담실 1",
      subjects: ["영어", "수학"],
    },
  })
  const { state, result } = reduceRegistrationSubjectTrackFixture(createRegistrationSubjectTrackFixtureState(), {
    type: "createRegistrationCaseWithInitialWorkflow",
    requestKey: input.requestKey,
    payload: input,
  })
  const detail = state.caseDetails[result.taskId]

  assert.equal(detail.appointments.length, 1)
  assert.equal(detail.appointments[0].kind, "visit_consultation")
  assert.equal(detail.consultations.length, 2)
  assert.equal(new Set(detail.consultations.map((item) => item.appointmentId)).size, 1)
  assert.equal(detail.consultations.every((item) => item.mode === "visit" && item.readyAt === null && item.readySource === null), true)
  assert.deepEqual(plain(result.notificationTargets), [{ appointmentId: detail.appointments[0].id, notificationRevision: 1 }])
  assert.equal(detail.events.filter((event) => event.eventType === "visit_scheduled").length, 2)
  assert.deepEqual(plain(state.externalCallLedger), [])
})

test("fixture receipt records English direct phone plus Mathematics visit exactly", async () => {
  const { createRegistrationSubjectTrackFixtureState, reduceRegistrationSubjectTrackFixture } = await loadFixtureModule()
  const input = initialWorkflowInput({
    subjects: ["영어", "수학"],
    subjectPlans: { 영어: "direct_phone", 수학: "visit" },
    levelTestAppointment: null,
    visitAppointment: {
      scheduledAt: "2026-07-20T10:00:00+09:00",
      place: "상담실 2",
      subjects: ["수학"],
    },
    directorOverrides: {
      영어: "fixture-profile-english-director",
      수학: "fixture-profile-math-director",
    },
    requestKey: "fixture-direct-phone-visit",
  })
  const outcome = reduceRegistrationSubjectTrackFixture(createRegistrationSubjectTrackFixtureState(), {
    type: "createRegistrationCaseWithInitialWorkflow",
    requestKey: input.requestKey,
    payload: input,
  })
  const detail = outcome.state.caseDetails[outcome.result.taskId]
  const english = detail.tracks.find((track) => track.subject === "영어")
  const math = detail.tracks.find((track) => track.subject === "수학")

  assert.deepEqual(plain([english.directorProfileId, math.directorProfileId]), [
    "fixture-profile-english-director",
    "fixture-profile-math-director",
  ])
  assert.equal(detail.appointments.length, 1)
  assert.equal(detail.appointments[0].kind, "visit_consultation")
  assert.deepEqual(plain(detail.consultations.map((item) => [item.trackId, item.mode, item.appointmentId])), [
    [english.id, "phone", null],
    [math.id, "visit", detail.appointments[0].id],
  ])
  assert.equal(detail.levelTests.length, 0)
  assert.equal(detail.consultations.some((item) => "materialLink" in item), false)
  assert.deepEqual(plain(outcome.receipt.result), plain(outcome.result))
  assert.equal(outcome.receipt.requestKey, input.requestKey)
})

test("fixture atomic create replays unchanged, conflicts on changed fingerprints, and rolls back failures", async () => {
  const {
    createRegistrationSubjectTrackFixtureAdapter,
    createRegistrationSubjectTrackFixtureState,
    reduceRegistrationSubjectTrackFixture,
  } = await loadFixtureModule()
  const input = initialWorkflowInput()
  const command = { type: "createRegistrationCaseWithInitialWorkflow", requestKey: input.requestKey, payload: input }
  const first = reduceRegistrationSubjectTrackFixture(createRegistrationSubjectTrackFixtureState(), command)
  const replay = reduceRegistrationSubjectTrackFixture(first.state, command)

  assert.strictEqual(replay.state, first.state)
  assert.deepEqual(plain(replay.result), plain(first.result))
  assert.equal(Object.keys(replay.state.receipts).length, 1)
  first.result.tracks[0].status = "not_registered"
  assert.notEqual(reduceRegistrationSubjectTrackFixture(first.state, command).result.tracks[0].status, "not_registered")
  assert.throws(
    () => reduceRegistrationSubjectTrackFixture(first.state, {
      ...command,
      payload: { ...input, requestNote: "changed" },
    }),
    /registration_subject_track_fixture_request_key_conflict/,
  )

  const invalidInitial = createRegistrationSubjectTrackFixtureState()
  const invalidSnapshot = plain(invalidInitial)
  const invalidInput = initialWorkflowInput({
    levelTestAppointment: {
      scheduledAt: "2026-07-14T10:00:00+09:00",
      place: "본관 201호",
      subjects: ["수학"],
    },
  })
  assert.throws(
    () => reduceRegistrationSubjectTrackFixture(invalidInitial, {
      type: "createRegistrationCaseWithInitialWorkflow",
      requestKey: invalidInput.requestKey,
      payload: invalidInput,
    }),
    /registration_initial_appointment_membership_invalid/,
  )
  assert.deepEqual(plain(invalidInitial), invalidSnapshot)

  const invalidOverride = createRegistrationSubjectTrackFixtureState()
  const invalidOverrideSnapshot = plain(invalidOverride)
  const invalidOverrideInput = initialWorkflowInput({
    directorOverrides: { 영어: "fixture-profile-missing-director" },
  })
  assert.throws(
    () => reduceRegistrationSubjectTrackFixture(invalidOverride, {
      type: "createRegistrationCaseWithInitialWorkflow",
      requestKey: invalidOverrideInput.requestKey,
      payload: invalidOverrideInput,
    }),
    /registration_director_override_invalid/,
  )
  assert.deepEqual(plain(invalidOverride), invalidOverrideSnapshot)

  const noDirector = createRegistrationSubjectTrackFixtureState()
  noDirector.optionData.teachers = noDirector.optionData.teachers.filter((teacher) => !teacher.subjects.includes("수학"))
  const noDirectorSnapshot = plain(noDirector)
  assert.throws(
    () => reduceRegistrationSubjectTrackFixture(noDirector, command),
    /registration_director_required/,
  )
  assert.deepEqual(plain(noDirector), noDirectorSnapshot)

  let runtimeState = createRegistrationSubjectTrackFixtureState()
  const runtimeSnapshot = plain(runtimeState)
  const adapter = createRegistrationSubjectTrackFixtureAdapter({
    getState: () => runtimeState,
    replaceState: (next) => { runtimeState = next },
  })
  assert.throws(
    () => adapter.executeAction("createRegistrationCaseWithInitialWorkflow", invalidInput),
    /registration_initial_appointment_membership_invalid/,
  )
  assert.deepEqual(plain(runtimeState), runtimeSnapshot)
  assert.deepEqual(plain(runtimeState.externalCallLedger), [])
})

test("fixture appointment edits and cancellations restore deselected subject stages", async () => {
  const { createRegistrationSubjectTrackFixtureState, reduceRegistrationSubjectTrackFixture } = await loadFixtureModule()
  let state = createRegistrationSubjectTrackFixtureState()
  let outcome = reduceRegistrationSubjectTrackFixture(state, {
    type: "saveRegistrationSharedAppointment",
    requestKey: "fixture-edit-dual-to-english",
    payload: {
      taskId: "fixture-task-dual-test",
      appointmentId: "fixture-appointment-dual-test",
      expectedNotificationRevision: 1,
      kind: "level_test",
      scheduledAt: "2026-07-15T11:00:00+09:00",
      place: "본관",
      trackIds: ["fixture-track-dual-english"],
    },
  })
  state = outcome.state
  const dual = state.caseDetails["fixture-task-dual-test"]
  assert.equal(dual.tracks.find((track) => track.subject === "영어").status, "level_test_scheduled")
  assert.equal(dual.tracks.find((track) => track.subject === "수학").status, "inquiry")
  assert.equal(dual.levelTests.find((attempt) => attempt.trackId === "fixture-track-dual-math").status, "canceled")

  outcome = reduceRegistrationSubjectTrackFixture(state, {
    type: "cancelRegistrationAppointment",
    requestKey: "fixture-cancel-remaining-test",
    payload: {
      appointmentId: "fixture-appointment-dual-test",
      expectedNotificationRevision: 2,
      reason: "fixture cancel",
    },
  })
  assert.equal(outcome.state.caseDetails["fixture-task-dual-test"].tracks.find((track) => track.subject === "영어").status, "inquiry")

  state = createRegistrationSubjectTrackFixtureState()
  outcome = reduceRegistrationSubjectTrackFixture(state, {
    type: "cancelRegistrationAppointment",
    requestKey: "fixture-cancel-visit",
    payload: {
      appointmentId: "fixture-appointment-split-visit",
      expectedNotificationRevision: 1,
      reason: "fixture cancel",
    },
  })
  const split = outcome.state.caseDetails["fixture-task-split-consultation"]
  assert.equal(split.tracks.find((track) => track.subject === "영어").status, "consultation_waiting")
  assert.equal(split.consultations.some((consultation) => consultation.trackId === "fixture-track-split-english" && consultation.mode === "phone" && consultation.status === "waiting"), true)
})

test("fixture replacement creates a new appointment and partial cancellation preserves completed history", async () => {
  const { createRegistrationSubjectTrackFixtureState, reduceRegistrationSubjectTrackFixture } = await loadFixtureModule()
  let state = createRegistrationSubjectTrackFixtureState()
  let outcome = reduceRegistrationSubjectTrackFixture(state, {
    type: "completeRegistrationLevelTestAttempt",
    requestKey: "fixture-complete-english-before-replacement",
    payload: {
      attemptId: "fixture-attempt-dual-english",
      status: "completed",
      materialLink: "https://drive.google.com/fixture/english-result",
    },
  })
  state = outcome.state
  outcome = reduceRegistrationSubjectTrackFixture(state, {
    type: "saveRegistrationSharedAppointment",
    requestKey: "fixture-replace-remaining-math",
    payload: {
      taskId: "fixture-task-dual-test",
      appointmentId: "fixture-appointment-dual-test",
      expectedNotificationRevision: 1,
      kind: "level_test",
      scheduledAt: "2026-07-22T10:00:00+09:00",
      place: "본관",
      trackIds: ["fixture-track-dual-math"],
      replaceRemaining: true,
    },
  })
  const replaced = outcome.state.caseDetails["fixture-task-dual-test"]
  assert.equal(replaced.appointments.length, 2)
  assert.notEqual(outcome.result.appointmentId, "fixture-appointment-dual-test")
  assert.equal(outcome.result.notificationRevision, 1)
  assert.equal(replaced.appointments.find((appointment) => appointment.id === "fixture-appointment-dual-test").status, "completed")
  const mathAttempts = replaced.levelTests.filter((attempt) => attempt.trackId === "fixture-track-dual-math")
  assert.deepEqual(plain(mathAttempts.map((attempt) => [attempt.attemptNumber, attempt.status])), [[1, "canceled"], [2, "scheduled"]])
  assert.equal(mathAttempts[1].appointmentId, outcome.result.appointmentId)

  state = createRegistrationSubjectTrackFixtureState()
  state = reduceRegistrationSubjectTrackFixture(state, {
    type: "completeRegistrationLevelTestAttempt",
    requestKey: "fixture-complete-english-before-cancel",
    payload: {
      attemptId: "fixture-attempt-dual-english",
      status: "completed",
      materialLink: "https://drive.google.com/fixture/english-result",
    },
  }).state
  outcome = reduceRegistrationSubjectTrackFixture(state, {
    type: "cancelRegistrationAppointment",
    requestKey: "fixture-cancel-partial-appointment",
    payload: {
      appointmentId: "fixture-appointment-dual-test",
      expectedNotificationRevision: 1,
      reason: "remaining subject canceled",
    },
  })
  assert.equal(outcome.state.caseDetails["fixture-task-dual-test"].appointments[0].status, "completed")
  assert.equal(outcome.state.caseDetails["fixture-task-dual-test"].tracks.find((track) => track.subject === "수학").status, "inquiry")

  state = createRegistrationSubjectTrackFixtureState()
  state = reduceRegistrationSubjectTrackFixture(state, {
    type: "completeRegistrationLevelTestAttempt",
    requestKey: "fixture-cancel-english-before-replacement",
    payload: { attemptId: "fixture-attempt-dual-english", status: "canceled", materialLink: "" },
  }).state
  outcome = reduceRegistrationSubjectTrackFixture(state, {
    type: "saveRegistrationSharedAppointment",
    requestKey: "fixture-replace-after-canceled-child",
    payload: {
      taskId: "fixture-task-dual-test",
      appointmentId: "fixture-appointment-dual-test",
      expectedNotificationRevision: 1,
      kind: "level_test",
      scheduledAt: "2026-07-22T10:00:00+09:00",
      place: "본관",
      trackIds: ["fixture-track-dual-math"],
      replaceRemaining: true,
    },
  })
  assert.equal(outcome.state.caseDetails["fixture-task-dual-test"].appointments.find((appointment) => appointment.id === "fixture-appointment-dual-test").status, "canceled")

  state = createRegistrationSubjectTrackFixtureState()
  state = reduceRegistrationSubjectTrackFixture(state, {
    type: "startRegistrationLevelTestAttempt",
    requestKey: "fixture-start-english-before-replacement",
    payload: { attemptId: "fixture-attempt-dual-english" },
  }).state
  outcome = reduceRegistrationSubjectTrackFixture(state, {
    type: "saveRegistrationSharedAppointment",
    requestKey: "fixture-replace-with-in-progress-child",
    payload: {
      taskId: "fixture-task-dual-test",
      appointmentId: "fixture-appointment-dual-test",
      expectedNotificationRevision: 1,
      kind: "level_test",
      scheduledAt: "2026-07-22T10:00:00+09:00",
      place: "본관",
      trackIds: ["fixture-track-dual-math"],
      replaceRemaining: true,
    },
  })
  assert.equal(outcome.state.caseDetails["fixture-task-dual-test"].appointments.find((appointment) => appointment.id === "fixture-appointment-dual-test").status, "scheduled")
})

test("migration review reducer consumes the UI targetStatus contract per subject", async () => {
  const { createRegistrationSubjectTrackFixtureState, reduceRegistrationSubjectTrackFixture } = await loadFixtureModule()
  const outcome = reduceRegistrationSubjectTrackFixture(createRegistrationSubjectTrackFixtureState(), {
    type: "resolveRegistrationMigrationReview",
    requestKey: "fixture-migration-targets",
    payload: {
      taskId: "fixture-task-migration-review",
      trackStates: [
        { trackId: "fixture-track-review-english", targetStatus: "waiting", waitingKind: "next_term_opening" },
        { trackId: "fixture-track-review-math", targetStatus: "not_registered" },
      ],
    },
  })
  const tracks = outcome.state.caseDetails["fixture-task-migration-review"].tracks
  assert.equal(tracks.find((track) => track.subject === "영어").status, "waiting")
  assert.equal(tracks.find((track) => track.subject === "영어").waitingKind, "next_term_opening")
  assert.equal(tracks.find((track) => track.subject === "수학").status, "not_registered")

  let attributed = reduceRegistrationSubjectTrackFixture(createRegistrationSubjectTrackFixtureState(), {
    type: "assignRegistrationTrackDirector",
    requestKey: "fixture-migration-director",
    payload: {
      trackId: "fixture-track-review-english",
      directorProfileId: "fixture-profile-english-director",
      assignmentSource: "manual",
    },
  })
  attributed = reduceRegistrationSubjectTrackFixture(attributed.state, {
    type: "resolveRegistrationMigrationReview",
    requestKey: "fixture-migration-phone-target",
    payload: {
      taskId: "fixture-task-migration-review",
      trackStates: [
        { trackId: "fixture-track-review-english", targetStatus: "consultation_waiting" },
        { trackId: "fixture-track-review-math", targetStatus: "not_registered" },
      ],
    },
  })
  assert.equal(attributed.state.caseDetails["fixture-task-migration-review"].consultations.some((consultation) => (
    consultation.trackId === "fixture-track-review-english"
    && consultation.mode === "phone"
    && consultation.status === "waiting"
    && consultation.directorProfileId === "fixture-profile-english-director"
  )), true)
})

test("fixture reducer supports multi-row enrollment and fresh admission revisions", async () => {
  const {
    createRegistrationSubjectTrackFixtureState,
    reduceRegistrationSubjectTrackFixture,
  } = await loadFixtureModule()
  let state = createRegistrationSubjectTrackFixtureState()
  let outcome = reduceRegistrationSubjectTrackFixture(state, {
    type: "saveRegistrationEnrollmentRows",
    requestKey: "fixture-request-save-two-rows",
    payload: {
      trackId: "fixture-track-enrollment-decided-english",
      rows: [
        { classId: "fixture-class-eng-a", textbookId: "fixture-textbook-eng-a", classStartDate: "2026-07-20", classStartSessionKey: "session-1", classStartSession: "1회차", sortOrder: 0 },
        { classId: "fixture-class-eng-special", textbookId: null, classStartDate: "2026-07-21", classStartSessionKey: "session-2", classStartSession: "2회차", sortOrder: 1 },
      ],
    },
  })
  state = outcome.state
  assert.equal(outcome.result.rows.length, 2)
  assert.deepEqual(plain(outcome.result.rows.map((row) => row.classId)), ["fixture-class-eng-a", "fixture-class-eng-special"])

  outcome = reduceRegistrationSubjectTrackFixture(state, {
    type: "startRegistrationAdmissionBatch",
    requestKey: "fixture-request-batch-1",
    payload: {
      taskId: "fixture-task-enrollment-decided",
      trackIds: ["fixture-track-enrollment-decided-english"],
      enrollmentIds: outcome.result.rows.map((row) => row.id),
    },
  })
  assert.equal(outcome.result.batch.revisionNumber, 1)
  assert.equal(outcome.result.batch.status, "draft")
  assert.equal(outcome.state.externalCallLedger.length, 0)
})

test("guarded enrollment fixture advances a complete plan once and refuses stale or canceled opened rows", async () => {
  const { createRegistrationSubjectTrackFixtureState, reduceRegistrationSubjectTrackFixture } = await loadFixtureModule()
  const state = createRegistrationSubjectTrackFixtureState()
  const detail = state.caseDetails["fixture-task-enrollment-decided"]
  const track = detail.tracks[0]
  track.workflowStatus = "consultation_completed"
  track.enrollmentDetailRows = []
  detail.enrollments = []
  const command = { type: "saveRegistrationEnrollmentDetails", requestKey: "guarded-complete",
    payload: { trackId: track.id, expectedRows: [], expectedWorkflowRevision: track.workflowRevision,
      rows: [{ classId: "fixture-class-eng-a", textbookIds: [], classStartDate: "2026-07-20",
        classStartSessionKey: "fixture-session", classStartSession: "1회차", sortOrder: 0 }] } }
  const saved = reduceRegistrationSubjectTrackFixture(state, command)
  assert.equal(saved.result.workflowStatus, "enrollment_requested")
  assert.equal(saved.result.workflowRevision, 2)
  assert.equal(saved.result.statusChanged, true)
  const replay = reduceRegistrationSubjectTrackFixture(saved.state, command)
  assert.deepEqual(plain(replay.result), plain(saved.result))
  assert.equal(Object.keys(replay.state.receipts).length, 1)
  assert.throws(() => reduceRegistrationSubjectTrackFixture(saved.state, { ...command, requestKey: "different-key" }),
    /registration_enrollment_details_refresh_required/)
  const canceled = structuredClone(saved.state)
  canceled.caseDetails[detail.task.id].enrollments[0].status = "canceled"
  assert.throws(() => reduceRegistrationSubjectTrackFixture(canceled, { ...command, requestKey: "canceled-stale",
    payload: { ...command.payload, expectedRows: saved.result.rows, expectedWorkflowRevision: 2 } }),
    /registration_enrollment_details_refresh_required/)
  assert.deepEqual(plain(saved.state.externalCallLedger), [], "fixture behavior makes no provider calls")
})

test("guarded enrollment fixture preserves missing schedule source metadata and immutable enrollment history", async () => {
  const { createRegistrationSubjectTrackFixtureState, reduceRegistrationSubjectTrackFixture } = await loadFixtureModule()
  const seed = () => {
    const state = createRegistrationSubjectTrackFixtureState()
    const detail = state.caseDetails["fixture-task-enrollment-decided"]
    detail.enrollments = []
    detail.tracks[0].workflowStatus = "consultation_completed"
    detail.tracks[0].enrollmentDetailRows = []
    return { state, detail, track: detail.tracks[0] }
  }
  const row = { classId: "fixture-class-eng-a", sortOrder: 0 }
  const initial = seed()
  const partial = reduceRegistrationSubjectTrackFixture(initial.state, { type: "saveRegistrationEnrollmentDetails",
    requestKey: "guard-partial", payload: { trackId: initial.track.id, rows: [row], expectedRows: [], expectedWorkflowRevision: 1 } })
  assert.equal(partial.result.workflowStatus, "consultation_completed")
  assert.equal(partial.result.statusChanged, false)
  assert.equal(partial.result.rows[0].classStartDate, null)
  assert.equal(partial.result.rows[0].classStartSessionKey, null)
  assert.equal(partial.result.rows[0].classStartSession, null)
  assert.throws(() => reduceRegistrationSubjectTrackFixture(initial.state, { type: "saveRegistrationEnrollmentDetails",
    requestKey: "guard-partial-invalid", payload: { trackId: initial.track.id, expectedRows: [], expectedWorkflowRevision: 1,
      rows: [{ ...row, classStartDate: "2026-07-20" }] } }),
    error => error.code === "22023" && error.message === "registration_enrollment_schedule_incomplete")
  const linked = seed()
  const observationId = "76000000-0000-4000-8000-000000000055"
  const sourced = reduceRegistrationSubjectTrackFixture(linked.state, { type: "saveRegistrationEnrollmentDetails",
    requestKey: "guard-observation-source", payload: { trackId: linked.track.id, expectedRows: [], expectedWorkflowRevision: 1,
      rows: [{ ...row, classStartDate: "2026-07-20", classStartSessionKey: "fixture-session", classStartSession: "1회차",
        classStartSourceObservationId: observationId }] } })
  assert.equal(sourced.result.rows[0].classStartSourceObservationId, observationId)
  const history = seed()
  history.detail.enrollments = [{ ...plain(partial.result.rows[0]), trackId: history.track.id,
    id: "76000000-0000-4000-8000-000000000077", studentId: "synthetic-owner" },
  { ...plain(partial.result.rows[0]), trackId: history.track.id,
    id: "76000000-0000-4000-8000-000000000078", rosterReleasedAt: "2026-10-13T09:00:00Z",
    rosterReleaseReason: "synthetic release", rosterReleaseKind: "withdrawal" }]
  const before = JSON.stringify(history.detail.enrollments)
  const kept = reduceRegistrationSubjectTrackFixture(history.state, { type: "saveRegistrationEnrollmentDetails",
    requestKey: "guard-history", payload: { trackId: history.track.id, expectedRows: [], expectedWorkflowRevision: 1, rows: [] } })
  assert.equal(JSON.stringify(kept.state.caseDetails[history.detail.task.id].enrollments), before,
    "student ownership and released history cannot be replaced by an editable draft save")
  const canceled = seed()
  const canceledId = "76000000-0000-4000-8000-000000000099"
  canceled.detail.enrollments = [{ ...plain(partial.result.rows[0]), id: canceledId, trackId: canceled.track.id, status: "canceled" }]
  const canceledBefore = JSON.stringify(canceled.state)
  assert.throws(() => reduceRegistrationSubjectTrackFixture(canceled.state, { type: "saveRegistrationEnrollmentDetails",
    requestKey: "guard-canceled-id", payload: { trackId: canceled.track.id, expectedRows: [], expectedWorkflowRevision: 1,
      rows: [{ ...row, id: canceledId }] } }), error => error.code === "23514" && error.message === "registration_enrollment_draft_not_editable")
  assert.equal(JSON.stringify(canceled.state), canceledBefore, "a rejected draft cannot create a duplicate historical identity")
})

test("class detail adapter returns only exact requested IDs and unsupported actions fail closed", async () => {
  const {
    createRegistrationSubjectTrackFixtureState,
    getRegistrationSubjectTrackFixtureClassDetails,
    reduceRegistrationSubjectTrackFixture,
  } = await loadFixtureModule()
  const state = createRegistrationSubjectTrackFixtureState()
  const details = getRegistrationSubjectTrackFixtureClassDetails(state, [
    "fixture-class-eng-special",
    "fixture-class-eng-special",
    "missing-class",
    "fixture-class-math-a",
  ])

  assert.deepEqual(Object.keys(details), ["fixture-class-eng-special", "fixture-class-math-a"])
  assert.equal(details["fixture-class-eng-special"].textbookIds[0], "fixture-textbook-eng-special")
  assert.throws(
    () => reduceRegistrationSubjectTrackFixture(state, {
      type: "sendGoogleChatWebhook",
      requestKey: "fixture-request-unsupported",
      payload: {},
    }),
    /registration_subject_track_fixture_unsupported_action/,
  )
  assert.deepEqual(plain(state.externalCallLedger), [])
  assert.deepEqual(Object.keys(state.receipts), [])
})

test("every fixture UI mutation is declared and produces an idempotency receipt", async () => {
  const { REGISTRATION_SUBJECT_TRACK_FIXTURE_ACTIONS } = await loadFixtureModule()
  assert.deepEqual(plain(REGISTRATION_SUBJECT_TRACK_FIXTURE_ACTIONS), [
    "createRegistrationCaseWithInitialWorkflow",
    "syncRegistrationCaseSubjects",
    "saveRegistrationCaseInquiry",
    "updateRegistrationCaseCommon",
    "setRegistrationWorkflowStatus",
    "setRegistrationAdmissionChecklistItem",
    "routeRegistrationInquiry",
    "assignRegistrationTrackDirector",
    "saveRegistrationSharedAppointment",
    "cancelRegistrationAppointment",
    "startRegistrationLevelTestAttempt",
    "completeRegistrationLevelTestAttempt",
    "saveRegistrationLevelTestResult",
    "closeRegistrationLevelTestTrack",
    "saveRegistrationConsultationApplication",
    "cancelRegistrationConsultationApplication",
    "saveRegistrationConsultationResult",
    "saveRegistrationWaitingDetails",
    "saveRegistrationConsultationDetails",
    "completeRegistrationConsultation",
    "saveRegistrationPhoneConsultation",
    "transitionRegistrationWaiting",
    "routeRegistrationEnrollmentDecision",
    "saveRegistrationEnrollmentRows",
    "saveRegistrationEnrollmentDetails",
    "cancelRegistrationEnrollment",
    "startRegistrationAdmissionBatch",
    "setRegistrationEnrollmentMakeedu",
    "advanceRegistrationAdmissionBatch",
    "cancelRegistrationAdmissionBatch",
    "completeRegistrationAdmissionBatch",
    "resolveRegistrationMigrationReview",
    "reopenRegistrationTrack",
    "sendRegistrationVisitNotificationTarget",
    "sendRegistrationAdmissionMessage",
    "checkRegistrationAdmissionMessage",
    "reconcileRegistrationAdmissionMessage",
    "releaseRegistrationAdmissionMessageRetry",
  ])
})

test("provider dispatch attempt ledger enumerates every provider-producing fixture action independently from receipts", async () => {
  const {
    REGISTRATION_SUBJECT_TRACK_FIXTURE_PROVIDER_DISPATCH_ACTIONS,
    createRegistrationSubjectTrackFixtureAdapter,
    createRegistrationSubjectTrackFixtureState,
    reduceRegistrationSubjectTrackFixture,
  } = await loadFixtureModule()
  const providerDispatchActions = [
    "sendRegistrationVisitNotificationTarget",
    "sendRegistrationAdmissionMessage",
  ]
  assert.deepEqual(
    plain(REGISTRATION_SUBJECT_TRACK_FIXTURE_PROVIDER_DISPATCH_ACTIONS || []),
    providerDispatchActions,
  )

  const providerCommands = [
    {
      type: "sendRegistrationVisitNotificationTarget",
      requestKey: "fixture-provider-attempt-visit",
      payload: { appointmentId: "fixture-appointment-provider-attempt" },
    },
    {
      type: "sendRegistrationAdmissionMessage",
      requestKey: "fixture-provider-attempt-admission",
      payload: { taskId: "fixture-task-multiple-classes" },
    },
  ]
  const receiptOnlyCommand = {
    type: "checkRegistrationAdmissionMessage",
    requestKey: "fixture-provider-status-check",
    payload: { taskId: "fixture-task-multiple-classes" },
  }
  let state = createRegistrationSubjectTrackFixtureState()
  for (const command of [...providerCommands, receiptOnlyCommand]) {
    state = reduceRegistrationSubjectTrackFixture(state, command).state
  }

  assert.deepEqual(
    plain(state.externalCallLedger.map(({ action, requestKey }) => ({ action, requestKey }))),
    providerCommands.map(({ type: action, requestKey }) => ({ action, requestKey })),
  )
  assert.equal(Object.keys(state.receipts).length, 3)
  assert.equal(state.externalCallLedger.length, providerDispatchActions.length)
  assert.ok(state.externalCallLedger.every(({ payloadFingerprint }) => payloadFingerprint.length > 0))

  const replay = reduceRegistrationSubjectTrackFixture(state, providerCommands[1])
  assert.equal(replay.state, state)
  assert.equal(replay.state.externalCallLedger.length, providerDispatchActions.length)

  const adapter = createRegistrationSubjectTrackFixtureAdapter({
    getState: () => state,
    replaceState: (next) => { state = next },
  })
  assert.equal(adapter.debugSnapshot().counts.externalCalls, providerDispatchActions.length)
})

function assertWorkspaceCreateVisibilityGuards(source) {
  const emptyCreate = source.match(/^\s*const showEmptyCreate = (.+)$/m)?.[1]
  const toolbarCreate = source.match(/^\s*const showToolbarCreate = (.+)$/m)?.[1]
  assert.equal(typeof emptyCreate, "string", "empty-create declaration must exist")
  assert.equal(typeof toolbarCreate, "string", "toolbar-create declaration must exist")
  assert.match(emptyCreate, /^!operationalReadOnly && !numberedPage\.error && \(!isRegistrationWorkspace \|\| canManageRegistrationWorkflow\) && !isTodoWorkspace && !loading && !isFilteredEmpty && visibleWorkspaceItemCount === 0$/)
  assert.match(toolbarCreate, /^!operationalReadOnly && \(!isRegistrationWorkspace \|\| canManageRegistrationWorkflow\) && !isTodoWorkspace && \(isRegistrationWorkspace \|\| isWithdrawalWorkspace \|\| isTransferWorkspace \|\| !showEmptyCreate\)$/)
}

test("workspace mounts the real list/editor and exposes create only to fixture management roles", async () => {
  const source = await readFile(workspaceUrl, "utf8")

  assert.match(source, /shouldEnableRegistrationSubjectTrackFixture\(process\.env\.NODE_ENV, registrationFixtureValue\)/)
  assert.match(source, /import\("\.\/registration-track-fixtures"\)/)
  assert.match(source, /fixtureModule\.createRegistrationSubjectTrackFixtureState\(\)/)
  assert.match(source, /installRegistrationSubjectTrackFixtureRuntime/)
  assert.match(source, /registrationFixtureModule\.createRegistrationSubjectTrackFixtureAdapter/)
  assert.match(source, /searchParams\.get\("fixtureActionType"\)/)
  assert.match(source, /searchParams\.get\("fixtureActionDelayMs"\)/)
  assert.match(source, /searchParams\.get\("fixtureActionError"\)/)
  assert.match(source, /searchParams\.get\("fixtureFaultType"\)/)
  assert.match(source, /searchParams\.get\("fixtureFaultTaskId"\)/)
  assert.match(source, /searchParams\.get\("fixtureFaultCanonicalRequestNote"\)/)
  assert.match(source, /searchParams\.get\("fixtureFaultError"\)/)
  assert.match(source, /parseRegistrationSubjectTrackFixtureQueryActionBehavior\(\{[\s\S]*?enabled: registrationFixturePrepared/)
  assert.match(source, /if \(registrationFixtureActionBehavior\) adapter\.debugSetNextActionBehavior\?\.\(registrationFixtureActionBehavior\)/)
  assert.match(source, /parseRegistrationSubjectTrackFixtureQueryFault/)
  assert.match(source, /if \(registrationFixtureFault\) adapter\.debugSetNextFault\?\.\(registrationFixtureFault\)/)
  assert.match(source, /registrationFixtureEnabled[\s\S]*?<RegistrationCaseList/)
  assert.match(source, /registrationFixtureEnabled[\s\S]*?<RegistrationApplication/)
  assert.doesNotMatch(source, /legacyNotificationEnabled/)
  assert.doesNotMatch(source, /RegistrationNotificationSettingsDialog/)
  assertWorkspaceCreateVisibilityGuards(source)
  assert.match(source, /canManageRegistrationWorkflow = registrationFixtureEnabled[\s\S]*?\["admin", "staff"\]\.includes/)
  assert.match(source, /resolveRegistrationSubjectTrackFixtureViewer/)
  assert.doesNotMatch(source, /NODE_ENV === "production"[\s\S]*registration-subject-tracks/)
})

test("workspace create visibility contract rejects missing or bypassed refusal guards", async (t) => {
  const source = await readFile(workspaceUrl, "utf8")
  for (const declaration of ["showEmptyCreate", "showToolbarCreate"]) {
    const line = source.match(new RegExp("^\\s*const " + declaration + " = .+$", "m"))?.[0]
    assert.ok(line, declaration + " fixture must exist")
    for (const [name, replacement] of [
      ["readonly guard removed", line.replace("!operationalReadOnly && ", "")],
      ["management guard removed", line.replace("(!isRegistrationWorkspace || canManageRegistrationWorkflow) && ", "")],
      ["guards bypassed", line + " || true"],
      ["declaration missing", ""],
    ]) {
      await t.test(declaration + ": " + name, () => {
        const mutated = source.replace(line, replacement)
        assert.notEqual(mutated, source, "negative fixture must change the actual declaration")
        assert.throws(() => assertWorkspaceCreateVisibilityGuards(mutated), { code: "ERR_ASSERTION" })
      })
    }
  }
})

test("all registration service, exact class detail, notification, and customer-message paths consult the in-memory adapter first", async () => {
  const [service, opsService, notification, workspace] = await Promise.all([
    readFile(serviceUrl, "utf8"),
    readFile(opsServiceUrl, "utf8"),
    readFile(notificationUrl, "utf8"),
    readFile(workspaceUrl, "utf8"),
  ])

  assert.match(service, /registration-track-fixture-runtime/)
  assert.match(service, /executeRegistrationSubjectTrackFixtureAction/)
  assert.match(service, /loadRegistrationSubjectTrackFixtureIntakeRuntimeVersion/)
  assert.match(service, /executeRegistrationSubjectTrackFixtureAction<RegistrationCaseCreateWithInitialWorkflowResponse>\(\s*"createRegistrationCaseWithInitialWorkflow"/)
  assert.match(service, /loadRegistrationSubjectTrackFixtureCase/)
  assert.match(opsService, /loadRegistrationSubjectTrackFixtureClassDetails/)
  assert.match(notification, /registration-track-fixture-runtime/)
  assert.match(notification, /executeRegistrationSubjectTrackFixtureAction/)
  assert.match(workspace, /createRegistrationCustomerMessageClient/)
  assert.match(workspace, /registrationFixtureCustomerMessageClientRef\.current = adapter\.customerMessageClient/)
  assert.match(workspace, /customerMessageClient=\{registrationFixtureEnabled[\s\S]*registrationFixtureCustomerMessageClientRef\.current[\s\S]*registrationCustomerMessageClient/)
  assert.doesNotMatch(workspace, /executeRegistrationSubjectTrackFixtureAction\("(?:send|check|reconcile|release)RegistrationAdmissionMessage"/)
})

test("fixture unified inquiry save rejects stale common and subject expectations without mutation", async () => {
  const fixture = await loadFixtureModule()
  let state = fixture.createRegistrationSubjectTrackFixtureState()
  const adapter = fixture.createRegistrationSubjectTrackFixtureAdapter({
    getState: () => state,
    replaceState: (next) => { state = next },
  })
  const taskId = "fixture-task-dual-test"
  const detail = state.caseDetails[taskId]
  const payload = {
    taskId,
    studentName: detail.task.studentName,
    schoolGrade: detail.task.registration.schoolGrade,
    schoolName: detail.task.registration.schoolName,
    parentPhone: detail.task.registration.parentPhone,
    studentPhone: detail.task.registration.studentPhone,
    campus: detail.task.campus,
    inquiryAt: detail.task.registration.inquiryAt,
    requestNote: "should not persist",
    priority: detail.task.priority,
    subjects: ["수학", "영어"],
    expectedSubjects: ["수학", "영어"],
  }
  const before = plain(adapter.debugSnapshot())

  assert.throws(() => adapter.executeAction("saveRegistrationCaseInquiry", {
    ...payload,
    expectedCommonRevision: detail.commonRevision + 1,
    requestKey: "fixture-unified-stale-common",
  }), /registration_common_revision_conflict/)
  assert.deepEqual(plain(adapter.debugSnapshot()), before)

  assert.throws(() => adapter.executeAction("saveRegistrationCaseInquiry", {
    ...payload,
    expectedCommonRevision: detail.commonRevision,
    expectedSubjects: ["영어"],
    requestKey: "fixture-unified-stale-subjects",
  }), /registration_subjects_conflict/)
  assert.deepEqual(plain(adapter.debugSnapshot()), before)
})

test("fixture unified inquiry save updates common fields subjects and revision without provider work", async () => {
  const fixture = await loadFixtureModule()
  let state = fixture.createRegistrationSubjectTrackFixtureState()
  const adapter = fixture.createRegistrationSubjectTrackFixtureAdapter({
    getState: () => state,
    replaceState: (next) => { state = next },
  })
  const taskId = "fixture-task-dual-test"
  const detail = state.caseDetails[taskId]
  const priorRevision = detail.commonRevision
  const priorExternalCalls = state.externalCallLedger.length

  const result = await adapter.executeAction("saveRegistrationCaseInquiry", {
    taskId,
    studentName: detail.task.studentName,
    schoolGrade: detail.task.registration.schoolGrade,
    schoolName: "통합고",
    parentPhone: detail.task.registration.parentPhone,
    studentPhone: detail.task.registration.studentPhone,
    campus: "별관",
    inquiryAt: detail.task.registration.inquiryAt,
    requestNote: "통합 저장 fixture",
    priority: "high",
    subjects: ["과학", "수학", "영어"],
    expectedCommonRevision: priorRevision,
    expectedSubjects: ["수학", "영어"],
    requestKey: "fixture-unified-success",
  })

  const updated = state.caseDetails[taskId]
  assert.equal(result.commonRevision, priorRevision + 1)
  assert.equal(updated.commonRevision, priorRevision + 1)
  assert.equal(updated.task.registration.schoolName, "통합고")
  assert.equal(updated.task.registration.requestNote, "통합 저장 fixture")
  assert.equal(updated.task.campus, "별관")
  assert.equal(updated.task.priority, "high")
  assert.deepEqual(updated.tracks.map((track) => track.subject), ["영어", "수학", "과학"])
  assert.deepEqual(result.tracks.map((track) => track.subject), ["영어", "수학", "과학"])
  assert.equal(state.externalCallLedger.length, priorExternalCalls)
})
