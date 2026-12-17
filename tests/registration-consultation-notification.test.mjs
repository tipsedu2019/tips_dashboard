import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

import ts from "typescript";

import { getRegistrationTransitionBlockers } from "../src/features/tasks/registration-workflow.js";
import { normalizeRegistrationLevelTestPlace } from "../src/features/tasks/registration-level-test-place.ts";

const routeUrl = new URL(
  "../src/app/api/registration/consultation-notification/route.ts",
  import.meta.url,
);
const workspaceUrl = new URL(
  "../src/features/tasks/ops-task-workspace.tsx",
  import.meta.url,
);
const notificationModelUrl = new URL(
  "../src/features/tasks/registration-consultation-notification.js",
  import.meta.url,
);
const initialPlanUrl = new URL(
  "../src/features/tasks/registration-initial-plan-control.tsx",
  import.meta.url,
);
const dashboardNotificationServiceUrl = new URL(
  "../src/features/makeup-requests/makeup-request-service.ts",
  import.meta.url,
);
const appointmentEditorUrl = new URL(
  "../src/features/tasks/registration-appointment-editor.tsx",
  import.meta.url,
);
const registrationServiceUrl = new URL(
  "../src/features/tasks/registration-track-service.ts",
  import.meta.url,
);
const notificationContentMigrationUrl = new URL(
  "../supabase/migrations/20260803143000_notification_registration_content_payload.sql",
  import.meta.url,
);
const levelTestSummaryConsultationChatMigrationUrl = new URL(
  "../supabase/migrations/20260808044202_registration_level_test_summary_consultation_chat.sql",
  import.meta.url,
);

async function readOptionalSource(url) {
  try {
    return await readFile(url, "utf8");
  } catch (error) {
    if (error?.code === "ENOENT") return "";
    throw error;
  }
}

async function importOptionalModule(url) {
  try {
    return await import(url);
  } catch (error) {
    if (error?.code === "ERR_MODULE_NOT_FOUND") return {};
    throw error;
  }
}

const routeSource = await readOptionalSource(routeUrl);
const workspaceSource = await readOptionalSource(workspaceUrl);
const initialPlanSource = await readOptionalSource(initialPlanUrl);
const dashboardNotificationServiceSource = await readOptionalSource(dashboardNotificationServiceUrl);
const notificationModel = await importOptionalModule(notificationModelUrl);

test("automatic subject delivery times out hanging fetch and body reads, aborts once, and ignores a late response", async () => {
  const previousFetch = globalThis.fetch
  try {
    for (const phase of ["fetch", "body"]) {
      let finishLate
      let requestCount = 0
      let requestSignal
      const late = new Promise(resolve => { finishLate = resolve })
      globalThis.fetch = async (_url, options) => {
        requestCount += 1
        requestSignal = options.signal
        return phase === "fetch" ? late : { ok: true, json: () => late }
      }
      let watchdog
      try {
        const outcome = await Promise.race([
          notificationModel.dispatchRegistrationSubjectNotificationSources(["saved-source"], "session", { timeoutMs: 5 }),
          new Promise((_, reject) => { watchdog = setTimeout(() => reject(new Error("ancillary notification blocked the saved status")), 150) }),
        ])
        assert.deepEqual(outcome, { failedSourceEventIds: ["saved-source"], googleChatEventIds: [] })
        assert.equal(requestSignal.aborted, true)
        assert.equal(requestCount, 1)
        const receipt = { ok: true, sent: 1, deduped: 0, failed: 0, eventIds: ["late-delivery"] }
        finishLate(phase === "fetch" ? { ok: true, json: async () => receipt } : receipt)
        await Promise.resolve()
        await Promise.resolve()
        assert.deepEqual(outcome, { failedSourceEventIds: ["saved-source"], googleChatEventIds: [] })
        assert.equal(requestCount, 1, "timeout does not retry a possibly sent notification")
      } finally { clearTimeout(watchdog) }
    }
  } finally { globalThis.fetch = previousFetch }
})

async function loadRegistrationServiceFactory() {
  const source = await readFile(registrationServiceUrl, "utf8");
  const startMarker = "// registration-track-service-factory:start";
  const endMarker = "// registration-track-service-factory:end";
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0 && end > start, "registration service factory source markers are required");
  const factorySource = source.slice(start + startMarker.length, end);
  const compiled = ts.transpileModule(
    `${factorySource}\nmodule.exports = { createRegistrationTrackService };`,
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
      },
    },
  ).outputText;
  const sandboxModule = { exports: {} };
  vm.runInNewContext(compiled, {
    module: sandboxModule,
    exports: sandboxModule.exports,
    crypto: { randomUUID: () => "generated-request-id" },
    clearTimeout,
    invalidatePublicClassesCacheAfterMutation: async (_client, reason) => ({
      status: "refreshed",
      reason,
      requestId: "test-cache-invalidation",
    }),
    normalizeRegistrationLevelTestPlace,
    setTimeout,
  });
  return sandboxModule.exports;
}

function readyRegistrationOptions() {
  return {
    probeRuntime: async () => ({ mode: "ready", version: 1 }),
    probeIntakeRuntime: async () => ({ available: true, version: 1 }),
  };
}

function registrationRpcHarness(handler) {
  const calls = [];
  return {
    calls,
    client: {
      from() {
        throw new Error("unexpected table access");
      },
      rpc(name, args) {
        calls.push([name, args]);
        return Promise.resolve(handler(name, args));
      },
    },
  };
}

test("visit notification key is scoped by appointment revision, track, and director", () => {
  assert.equal(notificationModel.getRegistrationVisitNotificationDedupeKey?.({
    appointmentId: "appointment-1",
    notificationRevision: 2,
    trackId: "english",
    directorProfileId: "director-1",
  }), "registration:visit:appointment-1:revision:2:track:english:director:director-1")
})

test("registration management dispatch deduplicates opaque sources and reports exact failures", async () => {
  const dispatch = notificationModel.dispatchRegistrationManagementNotificationSources
  assert.equal(typeof dispatch, "function")
  if (typeof dispatch !== "function") return

  const originalFetch = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, init) => {
    calls.push([url, init])
    const sourceEventId = JSON.parse(init.body).sourceEventId
    if (sourceEventId === "event-failed") {
      return { ok: false, json: async () => ({ ok: false }) }
    }
    if (sourceEventId === "event-provider-failed") {
      return {
        ok: true,
        json: async () => ({ ok: true, sent: 0, deduped: 0, failed: 1 }),
      }
    }
    return {
      ok: true,
      json: async () => ({ ok: true, sent: 1, deduped: 0, failed: 0 }),
    }
  }
  try {
    const result = await dispatch(
      ["event-ok", "event-ok", "event-failed", "event-provider-failed", ""],
      "session-token",
    )
    assert.deepEqual(result, {
      failedSourceEventIds: ["event-failed", "event-provider-failed"],
      googleChatEventIds: [],
    })
    assert.equal(calls.length, 3)
    assert.ok(calls.every(([, init]) => !Object.hasOwn(init, "signal")), "explicit management delivery keeps its existing request lifecycle")
    assert.deepEqual(calls.map(([url, init]) => ({
      url,
      method: init.method,
      authorization: init.headers.Authorization,
      body: JSON.parse(init.body),
    })), [
      {
        url: "/api/notifications/legacy/ops-task",
        method: "POST",
        authorization: "Bearer session-token",
        body: { sourceEventId: "event-ok" },
      },
      {
        url: "/api/notifications/legacy/ops-task",
        method: "POST",
        authorization: "Bearer session-token",
        body: { sourceEventId: "event-failed" },
      },
      {
        url: "/api/notifications/legacy/ops-task",
        method: "POST",
        authorization: "Bearer session-token",
        body: { sourceEventId: "event-provider-failed" },
      },
    ])
  } finally {
    globalThis.fetch = originalFetch
  }
})

test("registration management Chat is triggered by consultation request, never level-test request", () => {
  const shouldNotify = notificationModel.isRegistrationManagementNotificationWorkflowStatus
  assert.equal(typeof shouldNotify, "function")
  if (typeof shouldNotify !== "function") return

  assert.equal(shouldNotify("inquiry"), false)
  assert.equal(shouldNotify("level_test_requested"), false)
  assert.equal(shouldNotify("consultation_requested"), true)
  assert.equal(shouldNotify("consultation_completed"), true)
  assert.equal(shouldNotify("waiting_current_class"), true)
  assert.equal(shouldNotify("enrollment_requested"), true)
})

test("notification result partition preserves every failed target and every warning", () => {
  const partition = notificationModel.partitionRegistrationVisitNotificationResults
  assert.equal(typeof partition, "function")
  if (typeof partition !== "function") return
  const targets = [
    { appointmentId: "visit-a", notificationRevision: 1 },
    { appointmentId: "visit-b", notificationRevision: 2 },
    { appointmentId: "visit-c", notificationRevision: 3 },
  ]
  const result = partition(targets, [
    { status: "fulfilled", value: { ok: true, warning: "감사 로그 확인" } },
    { status: "fulfilled", value: { ok: false } },
    { status: "rejected", reason: new Error("network") },
  ])

  assert.deepEqual(result.failedTargets, targets.slice(1))
  assert.deepEqual(result.warnings, ["감사 로그 확인"])
})

test("notification-only retry retains only targets that still fail", async () => {
  const dispatch = notificationModel.dispatchRegistrationVisitNotificationTargets
  assert.equal(typeof dispatch, "function")
  if (typeof dispatch !== "function") return
  const targets = [
    { appointmentId: "visit-b", notificationRevision: 2 },
    { appointmentId: "visit-c", notificationRevision: 3 },
  ]
  const calls = []
  const result = await dispatch(targets, async (target) => {
    calls.push(target.appointmentId)
    if (target.appointmentId === "visit-c") throw new Error("still failing")
    return { ok: true }
  })

  assert.deepEqual(calls, ["visit-b", "visit-c"])
  assert.deepEqual(result.failedTargets, [targets[1]])
  assert.deepEqual(result.warnings, [])
})

test("notification-only retry reconciliation preserves failures queued while retry is in flight", () => {
  const reconcile = notificationModel.reconcileRegistrationVisitNotificationRetryTargets
  assert.equal(typeof reconcile, "function")
  if (typeof reconcile !== "function") return

  const retryA = { appointmentId: "visit-a", notificationRevision: 1 }
  const queuedB = { appointmentId: "visit-b", notificationRevision: 2 }

  assert.deepEqual(
    reconcile([retryA, queuedB], [retryA], []),
    [queuedB],
    "a newly queued failure must survive when the retried target succeeds",
  )
  assert.deepEqual(
    reconcile([retryA, queuedB], [retryA], [retryA]),
    [queuedB, retryA],
    "a newly queued failure and a still-failing retried target must both remain",
  )
})

test("real appointment edits refresh notifications while same-revision retries dedupe", () => {
  const base = { appointmentId: "appointment-1", trackId: "english", directorProfileId: "director-1" }
  const key = notificationModel.getRegistrationVisitNotificationDedupeKey
  const adminKey = notificationModel.getRegistrationVisitAdminChatKey
  assert.equal(typeof key, "function")
  assert.equal(typeof adminKey, "function")
  if (typeof key !== "function" || typeof adminKey !== "function") return
  assert.equal(key({ ...base, notificationRevision: 1 }), key({ ...base, notificationRevision: 1 }))
  assert.notEqual(key({ ...base, notificationRevision: 1 }), key({ ...base, notificationRevision: 2 }))
  assert.notEqual(adminKey("appointment-1", 1), adminKey("appointment-1", 2))
})

test("visit revision participants exclude an already deselected subject from later edits", () => {
  const getParticipants = notificationModel.getRegistrationVisitRevisionParticipantTrackIds
  assert.equal(typeof getParticipants, "function")
  if (typeof getParticipants !== "function") return

  assert.deepEqual(getParticipants([
    {
      trackId: "english",
      metadata: { activeTrackIds: ["english"], canceledTrackIds: [] },
    },
  ]), ["english"])
  assert.deepEqual(getParticipants([
    {
      trackId: "english",
      metadata: { activeTrackIds: ["english"], canceledTrackIds: ["math"] },
    },
    {
      trackId: "math",
      metadata: { activeTrackIds: ["english"], canceledTrackIds: ["math"] },
    },
  ]), ["english", "math"])
})

test("adding a second subject refreshes both directors and the management summary", () => {
  const key = notificationModel.getRegistrationVisitNotificationDedupeKey
  const adminKey = notificationModel.getRegistrationVisitAdminChatKey
  const message = notificationModel.buildRegistrationVisitCanonicalMessage
  assert.equal(typeof key, "function")
  assert.equal(typeof adminKey, "function")
  assert.equal(typeof message, "function")
  if (typeof key !== "function" || typeof adminKey !== "function" || typeof message !== "function") return

  assert.notEqual(
    key({ appointmentId: "appointment-1", notificationRevision: 1, trackId: "eng", directorProfileId: "director-eng" }),
    key({ appointmentId: "appointment-1", notificationRevision: 2, trackId: "eng", directorProfileId: "director-eng" }),
  )
  assert.match(
    key({ appointmentId: "appointment-1", notificationRevision: 2, trackId: "math", directorProfileId: "director-math" }),
    /revision:2:track:math:director:director-math$/,
  )
  assert.equal(adminKey("appointment-1", 2), "registration:visit:appointment-1:revision:2:admin-chat")
  const summary = message({
    state: "updated",
    studentName: "김다미",
    scheduledAt: "2026. 7. 13. 오후 3:00",
    place: "상담실 A",
    subjectDirectorPairs: [
      { subject: "영어", directorName: "강부희" },
      { subject: "수학", directorName: "양소윤" },
    ],
  })
  assert.match(summary, /영어: 강부희/)
  assert.match(summary, /수학: 양소윤/)
})

test("canonical visit state distinguishes cancellation and old replacement", () => {
  const state = notificationModel.getRegistrationVisitChangeState
  assert.equal(typeof state, "function")
  if (typeof state !== "function") return
  assert.equal(state({ changeKind: "created" }), "scheduled")
  assert.equal(state({ changeKind: "appointment_updated" }), "updated")
  assert.equal(state({ changeKind: "appointment_canceled" }), "canceled")
  assert.equal(state({ changeKind: "appointment_replaced", isOldAppointment: true }), "replaced")
})

test("notification route accepts only canonical identity fields and explicitly snapshots before reading the plan", () => {
  assert.match(routeSource, /body\.appointmentId/)
  assert.match(routeSource, /body\.notificationRevision/)
  assert.match(routeSource, /body\.requestKey/)
  assert.match(routeSource, /ensure_registration_visit_notification_v1/)
  assert.match(routeSource, /get_registration_visit_legacy_dispatch_plan_v1/)
  assert.match(routeSource, /p_appointment_id: appointmentId/)
  assert.match(routeSource, /p_expected_notification_revision: notificationRevision/)
  assert.match(routeSource, /p_request_key: requestKey/)
  assert.match(routeSource, /const intent = isCancellation \? "send_registration_visit_cancellation" : "send_registration_visit_notification"/)
  assert.doesNotMatch(routeSource, /p_intent: (?:body|text\(body)/)
  const post = routeSource.slice(routeSource.indexOf("export async function POST"))
  assert.ok(post.indexOf("ensure_registration_visit_notification_v1") < post.indexOf("get_registration_visit_legacy_dispatch_plan_v1"))
  assert.match(routeSource, /notificationRevision/)
  assert.match(routeSource, /recipientRevision/)
  assert.doesNotMatch(routeSource, /body\.message/)
})

test("notification route delegates cross-task, director, and revision validation to the fixed-purpose RPC", () => {
  assert.match(routeSource, /get_registration_visit_legacy_dispatch_plan_v1/)
  assert.match(routeSource, /registration_visit_legacy_dispatch_plan_invalid/)
  assert.doesNotMatch(routeSource, /\.from\("ops_registration_appointments"\)/)
  assert.doesNotMatch(routeSource, /\.from\("ops_registration_consultations"\)/)
  assert.doesNotMatch(routeSource, /\.from\("ops_registration_subject_tracks"\)/)
})

test("route response carries the server-owned revision, changed tracks, and warning", () => {
  assert.match(routeSource, /ok: failed === 0/)
  assert.match(routeSource, /appointmentId/)
  assert.match(routeSource, /notificationRevision/)
  assert.match(routeSource, /notifiedTrackIds/)
  assert.match(routeSource, /warning/)
})

test("appointment save and cancellation are provider-zero while preview remains explicit", async () => {
  const source = await readFile(new URL("../src/features/tasks/registration-appointment-editor.tsx", import.meta.url), "utf8")
  const managementSend = sourceBlock(source, "async function sendVisitManagementNotification", "async function handoffCommittedAppointment")
  const finishSave = sourceBlock(source, "async function finishAppointmentSave", "async function reloadAfterCommittedMutation")
  const performSave = sourceBlock(source, "async function performSaveAppointment", "function dismissAppointmentConfirmation")
  const cancelSave = sourceBlock(source, "async function confirmAppointmentCancellation", "async function completeAttempt")
  assert.match(source, /saveRegistrationSharedAppointment/)
  assert.match(source, /replaceRemaining: editMode === "replace_remaining"/)
  assert.match(source, /cancelRegistrationAppointment/)
  assert.match(source, /예약 취소/)
  assert.match(source, /onOpenCustomerMessage/)
  assert.match(source, /예약 안내 알림톡/)
  assert.match(managementSend, /sendRegistrationVisitNotificationTarget/)
  assert.match(managementSend, /catch \(error\) \{[\s\S]*?await onReload\?\.\(\)/)
  assert.doesNotMatch(managementSend, /saveRegistrationSharedAppointment|cancelRegistrationAppointment/)
  assert.match(source, /방문상담 관리 알림 보내기/)
  assert.match(source, /const appointmentNotificationParticipants =[\s\S]*?directorProfileId/)
  assert.match(source, /const visitManagementNotificationIdentity = JSON\.stringify\([\s\S]*?appointmentNotificationParticipants/)
  assert.match(source, /useEffect\(\(\) => \{\s*setVisitManagementNotificationSent\(false\)\s*\}, \[visitManagementNotificationIdentity\]\)/)
  for (const mutation of [finishSave, performSave, cancelSave]) {
    assert.doesNotMatch(mutation, /sendRegistrationVisitNotificationTarget|dispatchNotificationTargets/)
  }
})

test("appointment notification readiness names every required fact", () => {
  const readiness = notificationModel.getRegistrationAppointmentNotificationReadiness
  assert.equal(typeof readiness, "function")
  if (typeof readiness !== "function") return

  assert.deepEqual(readiness({}), {
    ready: false,
    requiredFields: ["학생", "일시", "장소", "과목", "담당자"],
    missingFields: ["학생", "일시", "장소", "과목", "담당자"],
  })
  assert.deepEqual(readiness({
    studentName: "김학생",
    scheduledAt: "2026-09-02T10:00:00+09:00",
    place: "본관",
    participants: [{ subject: "영어", directorProfileId: "director-1", directorName: "강원장" }],
  }), {
    ready: true,
    requiredFields: ["학생", "일시", "장소", "과목", "담당자"],
    missingFields: [],
  })
  assert.deepEqual(readiness({
    studentName: "김학생",
    scheduledAt: "2026-09-02T10:00:00+09:00",
    place: "본관",
    participants: [{ subject: "영어", directorProfileId: "director-1", directorName: "" }],
  }).missingFields, ["담당자"])
  assert.deepEqual(readiness({
    studentName: "김학생",
    scheduledAt: "2026-09-02T10:00:00+09:00",
    place: "본관",
    participants: [{ subject: "영어", directorProfileId: null, directorName: "" }],
    requireDirector: false,
  }), {
    ready: true,
    requiredFields: ["학생", "일시", "장소", "과목"],
    missingFields: [],
  })
})

test("a same-revision director correction gets a fresh explicit visit-notification UUID intent key", async () => {
  const send = notificationModel.sendRegistrationVisitNotificationTarget
  assert.equal(typeof send, "function")
  if (typeof send !== "function") return
  const previousFetch = globalThis.fetch
  const requests = []
  globalThis.fetch = async (url, init) => {
    requests.push({ url, init })
    return new Response(JSON.stringify({ ok: true, appointmentId: "appointment-1", notificationRevision: 2, notifiedTrackIds: ["eng"] }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    })
  }
  try {
    const result = await send({ appointmentId: "appointment-1", notificationRevision: 2, directorProfileId: "director-1" }, "session-token")
    await send({ appointmentId: "appointment-1", notificationRevision: 2, directorProfileId: "director-2" }, "session-token")
    assert.equal(result.appointmentId, "appointment-1")
    const firstBody = JSON.parse(requests[0].init.body)
    const secondBody = JSON.parse(requests[1].init.body)
    assert.deepEqual(Object.keys(firstBody), ["appointmentId", "notificationRevision", "requestKey"])
    assert.equal(firstBody.appointmentId, "appointment-1")
    assert.equal(firstBody.notificationRevision, 2)
    assert.match(firstBody.requestKey, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)
    assert.notEqual(firstBody.requestKey, secondBody.requestKey)
    assert.equal(requests[0].init.headers.Authorization, "Bearer session-token")
  } finally {
    globalThis.fetch = previousFetch
  }
})

test("visit notification helper exposes mocked failures for explicit retry", async () => {
  const send = notificationModel.sendRegistrationVisitNotificationTarget
  assert.equal(typeof send, "function")
  if (typeof send !== "function") return
  const previousFetch = globalThis.fetch
  globalThis.fetch = async () => new Response(JSON.stringify({ ok: false, error: "mock webhook unavailable" }), {
    status: 503,
    headers: { "Content-Type": "application/json" },
  })
  try {
    await assert.rejects(
      send({ appointmentId: "appointment-1", notificationRevision: 2 }, "session-token"),
      /mock webhook unavailable/,
    )
  } finally {
    globalThis.fetch = previousFetch
  }
})

function sourceBlock(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0, `missing start marker: ${startMarker}`);
  assert.ok(end > start, `missing end marker: ${endMarker}`);
  return source.slice(start, end);
}

test("consultation reservation requires a profile-linked responsible counselor", () => {
  const withoutLinkedCounselor = getRegistrationTransitionBlockers({
    type: "registration",
    secondaryAssigneeId: "",
    registration: {
      counselor: "정보영",
      phoneConsultationAt: "2026-07-12T10:00:00+09:00",
    },
  }, "2. 상담 예약");

  const withLinkedCounselor = getRegistrationTransitionBlockers({
    type: "registration",
    secondaryAssigneeId: "profile-principal-1",
    registration: {
      counselor: "정보영",
      phoneConsultationAt: "2026-07-12T10:00:00+09:00",
    },
  }, "2. 상담 예약");

  assert.ok(withoutLinkedCounselor.includes("상담 책임자"));
  assert.equal(withLinkedCounselor.includes("상담 책임자"), false);
});

test("consultation notification route permits only authenticated admin or staff operators", () => {
  assert.match(routeSource, /getAuthenticatedContext\(request\)/);
  assert.match(routeSource, /role === "admin"/);
  assert.match(routeSource, /role === "staff"/);
  assert.match(routeSource, /status: 401/);
  assert.match(routeSource, /status: 403/);
});

test("consultation notification route fails closed before materialization or Google Chat during migration", () => {
  assert.match(routeSource, /registration_subject_tracks_runtime_version/);
  assert.match(routeSource, /registration_notification_handoffs_runtime_version/);
  assert.match(routeSource, /REGISTRATION_MIGRATION_IN_PROGRESS/);
  assert.match(routeSource, /runtimeState\.mode !== "ready"/);
  const postSource = routeSource.slice(routeSource.indexOf("export async function POST"));
  const readinessIndex = postSource.indexOf("await probeRegistrationNotificationRuntime");
  const firstMaterialization = postSource.indexOf("get_registration_visit_legacy_dispatch_plan_v1");
  assert.ok(readinessIndex >= 0);
  assert.ok(firstMaterialization > readinessIndex);
});

test("consultation notification route reads business data only through fixed-purpose server RPCs", () => {
  assert.match(routeSource, /\.from\("profiles"\)/);
  assert.match(routeSource, /get_registration_visit_legacy_dispatch_plan_v1/);
  assert.match(routeSource, /commit_registration_visit_legacy_in_app_v1/);
  assert.match(routeSource, /materialize_registration_visit_legacy_google_chat_v1/);
  assert.doesNotMatch(routeSource, /\.from\("ops_tasks"\)/);
  assert.doesNotMatch(routeSource, /\.from\("ops_task_events"\)/);
});

test("consultation notification route atomically commits the counselor inbox through common ownership", () => {
  assert.match(routeSource, /commit_registration_visit_legacy_in_app_v1/);
  assert.doesNotMatch(routeSource, /materialize_registration_visit_legacy_in_app_v1/);
  assert.doesNotMatch(routeSource, /commit_legacy_notification_in_app_projection_v1/);
  assert.match(routeSource, /deterministicRequestId/);
  assert.doesNotMatch(routeSource, /\.from\("dashboard_notifications"\)/);
  assert.equal(
    notificationModel.getRegistrationVisitTrackHref?.("task-1", "track-1"),
    "/admin/registration?taskId=task-1&trackId=track-1",
  );
});

test("consultation notification route uses server-rendered delivery content for admin Google Chat", () => {
  assert.match(routeSource, /materialize_registration_visit_legacy_google_chat_v1/);
  assert.match(routeSource, /begin_registration_visit_legacy_google_chat_v1/);
  assert.match(routeSource, /finalize_registration_visit_legacy_google_chat_v1/);
  assert.match(routeSource, /\.from\("google_chat_webhook_settings"\)/);
  assert.match(routeSource, /\.eq\("channel", "admin"\)/);
  assert.match(routeSource, /rendered_title: item\.renderedTitle/);
  assert.match(routeSource, /rendered_body: item\.renderedBody/);
  assert.doesNotMatch(routeSource, /body\.(?:title|message|target|href|recipient)/);
});

test("consultation notification route accepts two exact schemas and derives the RPC intent itself", () => {
  assert.match(routeSource, /const appointmentId = text\(body\.appointmentId\)/);
  assert.match(routeSource, /const notificationRevision = numberValue\(body\.notificationRevision\)/);
  assert.match(routeSource, /const requestKey = text\(body\.requestKey\)/);

  const clientBodyFields = [
    ...routeSource.matchAll(/\bbody(?:\?\.)?\.([A-Za-z_][A-Za-z0-9_]*)/g),
  ].map((match) => match[1]);

  assert.deepEqual([...new Set(clientBodyFields)], ["intent", "appointmentId", "notificationRevision", "requestKey", "sourceDeliveryId", "previewChecksum"]);
  assert.match(routeSource, /body\.intent === "send_registration_visit_cancellation"/);
  assert.match(routeSource, /Object\.keys\(body\)\.sort\(\)\.join\(","\) !== expectedKeys/);
  assert.doesNotMatch(routeSource, /p_intent: (?:body|text\(body)/);
  assert.doesNotMatch(routeSource, /JSON\.stringify\(body\)/);
});

test("canonical task links come only from the server dispatch plan", () => {
  assert.match(routeSource, /href: text\(raw\.href\)/);
  assert.match(routeSource, /item\.href\.startsWith\("\/admin\/registration"\)/);
  assert.doesNotMatch(routeSource, /body\.href/);
  assert.doesNotMatch(routeSource, /new URL\([^)]*request\.url/);
});

test("canonical visit identity includes place while flat registration create stays provider-zero", () => {

  const message = notificationModel.buildRegistrationVisitCanonicalMessage?.({
    state: "updated",
    studentName: "김다미",
    scheduledAt: "2026. 7. 12. 오후 3:00",
    place: "상담실 A",
    subjectDirectorPairs: [{ subject: "영어", directorName: "강부희" }],
  });
  assert.match(message || "", /상담실 A/);
  assert.match(message || "", /영어: 강부희/);
  assert.doesNotMatch(workspaceSource, /sendRegistrationVisitNotificationTarget\(target/);
  assert.doesNotMatch(workspaceSource, /dispatchRegistrationVisitNotificationTargets/);
  assert.match(notificationModel.partitionRegistrationVisitNotificationResults?.toString() || "", /getConsultationNotificationWarning\(result\.value\)/);
  assert.match(notificationModel.partitionRegistrationVisitNotificationResults?.toString() || "", /result\.value\?\.ok === false/);
  const submitStart = workspaceSource.indexOf("const submitForm = async");
  const submitEnd = workspaceSource.indexOf("function focusRegistrationFormSection", submitStart);
  const submitSource = workspaceSource.slice(submitStart, submitEnd);
  assert.match(submitSource, /await createRegistrationCase\(\{/);
  assert.doesNotMatch(submitSource, /dispatchRegistrationVisitNotificationTargets|sendRegistrationVisitNotificationTarget/);
  assert.doesNotMatch(workspaceSource, /notifyRegistrationConsultationReservation/);
});

test("admin Google Chat acquires shared ownership before provider work", () => {
  const materializeIndex = routeSource.indexOf("materialize_registration_visit_legacy_google_chat_v1");
  const beginIndex = routeSource.indexOf("begin_registration_visit_legacy_google_chat_v1");
  const providerIndex = routeSource.indexOf("await provider.send");
  assert.ok(materializeIndex >= 0);
  assert.ok(beginIndex > materializeIndex);
  assert.ok(providerIndex > beginIndex);
  assert.match(routeSource, /if \(!begun\.acquired\) \{[\s\S]*return "deduped"/);
});

test("admin Google Chat interruption replay validates its begin request and closes delivery_unknown", () => {
  const requestIndex = routeSource.indexOf("const requestId = deterministicRequestId(");
  const replayIndex = routeSource.indexOf("isInterruptedDispatchReplay(begun, requestId)");
  const providerIndex = routeSource.indexOf("await provider.send");

  assert.ok(requestIndex >= 0 && replayIndex > requestIndex);
  assert.ok(providerIndex > replayIndex);
  assert.match(routeSource, /text\(value\.request_id\) === expectedRequestId/);
  assert.match(routeSource, /UUID\.test\(text\(value\.claim_id\)\)/);
  assert.match(routeSource, /\^\\d\+\$/);
  assert.match(routeSource, /UUID\.test\(text\(value\.dispatch_token\)\)/);
  assert.match(
    routeSource,
    /if \(isInterruptedDispatchReplay\(begun, requestId\)\)[\s\S]*finalizeGoogleChat\([\s\S]*"delivery_unknown"[\s\S]*"legacy_dispatch_recovered_after_interruption"[\s\S]*return "delivery_unknown"/,
  );
  assert.doesNotMatch(routeSource, /if \(!begun\.acquired\) return "deduped"/);
});

test("admin Google Chat finalizes sent, failed, and unknown through the shared ledger", () => {
  assert.match(routeSource, /async function finalizeGoogleChat/);
  assert.match(routeSource, /finalize_registration_visit_legacy_google_chat_v1/);
  assert.match(routeSource, /"sent" \| "failed" \| "delivery_unknown"/);
  assert.doesNotMatch(routeSource, /\.delete\(\)[\s\S]{0,180}dashboard_notifications/);
});

test("admin Google Chat reads the trusted connection and bounds provider time", () => {
  assert.match(routeSource, /readLegacyGoogleChatWebhookUrl/);
  assert.match(routeSource, /GOOGLE_CHAT_WEBHOOK_ADMIN/);
  assert.match(routeSource, /AbortSignal\.timeout\(10_000\)/);
  assert.match(routeSource, /createGoogleChatProvider/);
});

test("post-send audit state is finalized inside the fixed-purpose RPC", () => {
  assert.match(routeSource, /finalize_registration_visit_legacy_google_chat_v1/);
  assert.doesNotMatch(routeSource, /\.from\("ops_task_events"\)/);
  assert.doesNotMatch(routeSource, /\.from\("dashboard_notifications"\)/);
});

test("network and timeout ambiguity finalize delivery_unknown without blind retry", () => {
  const providerIndex = routeSource.indexOf("await provider.send");
  const catchIndex = routeSource.indexOf("} catch (error) {", providerIndex);
  const unknownIndex = routeSource.indexOf('"delivery_unknown"', catchIndex);
  assert.ok(providerIndex >= 0 && catchIndex > providerIndex && unknownIndex > catchIndex);
  assert.match(routeSource, /자동 재전송하지 않았습니다/);
});

test("definite provider failure is surfaced for explicit failed-target retry", () => {
  assert.match(routeSource, /result\.status === "delivery_unknown"/);
  assert.match(routeSource, /: "failed"/);
  assert.match(routeSource, /if \(failed > 0\)[\s\S]{0,120}status: 502/);
});

test("claim conflict state decisions are conservative at runtime", () => {
  const decide = notificationModel.getAdminChatClaimConflictDecision;
  assert.equal(typeof decide, "function");
  if (typeof decide !== "function") return;

  assert.deepEqual(decide("sent"), { ok: true, status: 200, error: "" });
  for (const status of ["sending", "delivery_unknown", "", "unexpected"]) {
    const result = decide(status);
    assert.equal(result.ok, false, status);
    assert.equal(result.status, 409, status);
    assert.ok(result.error, status);
  }
});

test("delivery failure policies distinguish definite from ambiguous outcomes at runtime", () => {
  const policy = notificationModel.getAdminChatDeliveryFailurePolicy;
  assert.equal(typeof policy, "function");
  if (typeof policy !== "function") return;

  assert.deepEqual(policy("pre_send"), { releaseClaim: true, claimStatus: "" });
  assert.deepEqual(policy("http_non_ok"), { releaseClaim: true, claimStatus: "" });
  assert.deepEqual(policy("network"), { releaseClaim: false, claimStatus: "delivery_unknown" });
  assert.deepEqual(policy("timeout"), { releaseClaim: false, claimStatus: "delivery_unknown" });
  assert.deepEqual(policy("unexpected"), { releaseClaim: false, claimStatus: "delivery_unknown" });
});

test("internal admin-chat claims are filtered by the server-owned inbox RPC boundary", () => {
  const inboxReaderSource = dashboardNotificationServiceSource.slice(
    dashboardNotificationServiceSource.indexOf("export async function loadDashboardNotifications"),
  );
  assert.match(inboxReaderSource, /get_dashboard_notification_inbox_v1/);
  assert.match(inboxReaderSource, /get_dashboard_notification_unread_count_v1/);
  assert.match(inboxReaderSource, /mark_dashboard_notification_read_v1/);
  assert.doesNotMatch(inboxReaderSource, /REGISTRATION_ADMIN_CHAT_CLAIM_TYPE/);
  assert.doesNotMatch(inboxReaderSource, /\.from\("dashboard_notifications"\)/);
});

test("successful route warnings are returned to the client at runtime", () => {
  const readWarning = notificationModel.getConsultationNotificationWarning;
  assert.equal(typeof readWarning, "function");
  if (typeof readWarning !== "function") return;

  assert.equal(readWarning({ ok: true, warning: "Google Chat 감사 이력을 확인하세요." }), "Google Chat 감사 이력을 확인하세요.");
  assert.equal(readWarning({ ok: true }), "");
  assert.equal(readWarning({ ok: false, warning: "ignored" }), "");

  assert.match(routeSource, /warning: deliveryUnknown > 0/);
  assert.match(routeSource, /자동 재전송하지 않았습니다/);
});

test("registration no longer has a generic browser Google Chat sender", () => {
  assert.doesNotMatch(workspaceSource, /async function notifyRegistrationWorkflow/);
  assert.doesNotMatch(workspaceSource, /loadRegistrationLegacyNotificationSourceIds/);
  assert.match(workspaceSource, /dispatchLegacyOpsTaskSources/);
  assert.match(workspaceSource, /if \(payload\.type !== "registration"\) \{[\s\S]*?dispatchLegacyOpsTaskSources/);
});

test("registered completion uses its receipt; management Chat keeps a separate explicit action", async () => {
  const [editor, enrollment] = await Promise.all([
    readFile(new URL("../src/features/tasks/registration-track-editor.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/features/tasks/registration-enrollment-editor.tsx", import.meta.url), "utf8"),
  ])
  const admissionConfirm = enrollment.slice(
    enrollment.indexOf("async function confirmSubjectAdmission"),
    enrollment.indexOf("async function setChecklistItem"),
  )
  assert.match(admissionConfirm, /await setRegistrationWorkflowStatus/)
  assert.doesNotMatch(admissionConfirm, /ensureRegistrationWorkflowNotificationSourceIds/)
  assert.doesNotMatch(admissionConfirm, /dispatchRegistrationManagementNotificationSources/)
  assert.match(admissionConfirm, /receipt\.sourceEventIds\.length > 0/)
  assert.match(admissionConfirm, /dispatchRegistrationSubjectNotificationSources\(receipt\.sourceEventIds, notificationToken\)/)

  assert.match(editor, /<RegistrationManagementNotificationActions/)
  const explicitNotification = await readFile(new URL(
    "../src/features/tasks/registration-management-notification-actions.tsx",
    import.meta.url,
  ), "utf8")
  const confirmAt = explicitNotification.indexOf("await previewService.confirm(preview, requestKey)")
  const dispatchAt = explicitNotification.indexOf("await dispatch(sourceEventIds, sessionToken)")
  assert.ok(confirmAt >= 0 && dispatchAt > confirmAt, "only the reviewed explicit action may create and dispatch a source")
  assert.match(explicitNotification, /dispatch = dispatchRegistrationManagementNotificationSources/)

  assert.doesNotMatch(workspaceSource, /await setRegistrationWorkflowStatus/)
  assert.doesNotMatch(workspaceSource, /ensureRegistrationWorkflowNotificationSourceIds/)
  assert.doesNotMatch(workspaceSource, /dispatchRegistrationManagementNotificationSources/)

  const atomicCreate = workspaceSource.slice(
    workspaceSource.indexOf('if (createAttempt.writer === "atomic")'),
    workspaceSource.indexOf("const inquiryOnlyPayload"),
  )
  assert.doesNotMatch(atomicCreate, /ensureRegistrationCaseCreatedNotificationSourceIds/)
  assert.doesNotMatch(atomicCreate, /dispatchRegistrationManagementNotificationSources/)
  assert.doesNotMatch(atomicCreate, /관리팀 구글챗 알림/)
})

test("registration summary exposes active level-test appointments and maps consultation request to Chat", async () => {
  const sql = await readFile(levelTestSummaryConsultationChatMigrationUrl, "utf8")

  assert.match(sql, /active_level_test\.scheduled_at as level_test_scheduled_at/)
  assert.match(sql, /active_level_test\.place as level_test_place/)
  assert.match(sql, /from public\.ops_registration_level_tests level_test[\s\S]*?join public\.ops_registration_appointments appointment/)
  assert.match(sql, /v_destination = 'consultation_requested'[\s\S]*?then 'registration\.case_created'/)
  assert.doesNotMatch(sql, /v_destination = 'level_test_requested'[\s\S]*?then 'registration\.case_created'/)
})

test("initial-plan counselor selectors preserve per-subject defaults and explicit choices", () => {
  assert.match(initialPlanSource, /resolvedDirectorIds\[subject\]/);
  assert.match(initialPlanSource, /draft\.directorOverrides\[subject\] \|\| resolvedDirectorId/);
  assert.match(initialPlanSource, /directorOptionsBySubject\[subject\]/);
});

test("direct pipeline transitions keep the saved state when canonical reload fails", () => {
  const transitionBlock = sourceBlock(
    workspaceSource,
    "const changeRegistrationPipeline = async",
    "const undoStatusChange",
  );

  assert.match(transitionBlock, /fallbackNotificationTask = buildLocalTaskFromInput/);
  assert.match(transitionBlock, /try \{[\s\S]*await loadOpsTaskById\(task\.id\)[\s\S]*\} catch/);
  assert.match(transitionBlock, /refreshWarning/);
  assert.doesNotMatch(transitionBlock, /consultation-notification/);
  assert.doesNotMatch(transitionBlock, /notifyRegistrationConsultationReservation/);
});

test("appointment mutations retain only opaque common notification job references", async () => {
  const { createRegistrationTrackService } = await loadRegistrationServiceFactory();
  const harness = registrationRpcHarness((name) => {
    assert.equal(name, "save_registration_appointment_details_v1");
    return {
      data: {
        appointment_id: "appointment-1",
        notification_revision: 7,
        notification_targets: [],
        requires_director_assignment_track_ids: [],
        notification_jobs: [
          { job_kind: "fanout", job_id: "job-fanout", private_payload: "must-not-leak" },
          { job_kind: "target_reconciliation", job_id: "job-target", cursor: "must-not-leak" },
        ],
      },
      error: null,
    };
  });
  const service = createRegistrationTrackService(harness.client, readyRegistrationOptions());

  const result = await service.saveRegistrationSharedAppointment({
    appointmentId: "appointment-1",
    taskId: "task-1",
    kind: "level_test",
    scheduledAt: "2026-07-20T06:00:00.000Z",
    place: "본관",
    trackIds: ["track-1"],
    replaceRemaining: false,
    expectedNotificationRevision: 6,
    requestKey: "save-request",
  });

  assert.deepEqual(Array.from(result.notificationJobs, (job) => ({ ...job })), [
    { jobKind: "fanout", jobId: "job-fanout" },
    { jobKind: "target_reconciliation", jobId: "job-target" },
  ]);
  assert.equal(JSON.stringify(result).includes("private_payload"), false);
  assert.equal(JSON.stringify(result).includes("cursor"), false);
});

test("reminder preview maps only the approved snake-case future-round fields", async () => {
  const { createRegistrationTrackService } = await loadRegistrationServiceFactory();
  const harness = registrationRpcHarness((name) => {
    assert.equal(name, "preview_registration_appointment_reminders_v1");
    return {
      data: [{
        rule_id: "rule-1",
        rule_revision: "9007199254740993",
        variant_key: "previous_day_at",
        scheduled_for: "2026-07-19T05:00:00.000Z",
        audience_key: "management_team",
        channel_key: "in_app",
        title_template: "must-not-leak",
        recipient_profile_id: "must-not-leak",
      }],
      error: null,
    };
  });
  const service = createRegistrationTrackService(harness.client, readyRegistrationOptions());

  const result = await service.previewRegistrationAppointmentReminders({
    kind: "level_test",
    scheduledAt: "2026-07-20T06:00:00.000Z",
    trackIds: ["track-1"],
  });

  assert.deepEqual(Array.from(result, (round) => ({ ...round })), [{
    ruleId: "rule-1",
    ruleRevision: "9007199254740993",
    variantKey: "previous_day_at",
    scheduledFor: "2026-07-19T05:00:00.000Z",
    audienceKey: "management_team",
    channelKey: "in_app",
  }]);
  assert.deepEqual({ ...harness.calls[0][1] }, {
    p_kind: "level_test",
    p_scheduled_at: "2026-07-20T06:00:00.000Z",
    p_track_ids: ["track-1"],
  });
});

test("notification job status uses the exact common getter and strips every unsafe field", async () => {
  const { createRegistrationTrackService } = await loadRegistrationServiceFactory();
  const harness = registrationRpcHarness((name) => {
    assert.equal(name, "get_notification_orchestration_job_status_v1");
    return {
      data: {
        job_kind: "fanout",
        job_id: "job-1",
        workflow_key: "registration",
        status: "failed",
        attempt_count: 3,
        next_attempt_at: null,
        last_error_code: "provider_timeout",
        created_at: "2026-07-17T01:00:00.000Z",
        completed_at: null,
        source_event_id: "must-not-leak",
        payload: { secret: true },
      },
      error: null,
    };
  });
  const service = createRegistrationTrackService(harness.client, readyRegistrationOptions());

  const result = await service.getRegistrationNotificationJobStatus({
    jobKind: "fanout",
    jobId: "job-1",
  });

  assert.deepEqual({ ...result }, {
    jobKind: "fanout",
    jobId: "job-1",
    workflowKey: "registration",
    status: "failed",
    attemptCount: 3,
    nextAttemptAt: null,
    lastErrorCode: "provider_timeout",
    createdAt: "2026-07-17T01:00:00.000Z",
    completedAt: null,
  });
  assert.deepEqual({ ...harness.calls[0][1] }, {
    p_job_kind: "fanout",
    p_job_id: "job-1",
  });
  assert.equal(JSON.stringify(result).includes("source_event_id"), false);
  assert.equal(JSON.stringify(result).includes("payload"), false);
});

test("failed notification retry keeps one request id and calls only the exact common retry RPC", async () => {
  const { createRegistrationTrackService } = await loadRegistrationServiceFactory();
  const harness = registrationRpcHarness((name) => {
    assert.equal(name, "retry_notification_orchestration_job_v1");
    return {
      data: {
        job_kind: "target_reconciliation",
        job_id: "job-target",
        workflow_key: "registration",
        status: "pending",
        attempt_count: 4,
        next_attempt_at: null,
        last_error_code: null,
        created_at: "2026-07-17T01:00:00.000Z",
        completed_at: null,
      },
      error: null,
    };
  });
  const service = createRegistrationTrackService(harness.client, readyRegistrationOptions());
  const input = {
    jobKind: "target_reconciliation",
    jobId: "job-target",
    expectedAttemptCount: 3,
    requestId: "stable-retry-request",
  };

  await service.retryRegistrationNotificationJob(input);
  await service.retryRegistrationNotificationJob(input);

  assert.deepEqual(harness.calls.map(([name]) => name), [
    "retry_notification_orchestration_job_v1",
    "retry_notification_orchestration_job_v1",
  ]);
  for (const [, args] of harness.calls) {
    assert.deepEqual({ ...args }, {
      p_job_kind: "target_reconciliation",
      p_job_id: "job-target",
      p_expected_attempt_count: 3,
      p_request_id: "stable-retry-request",
    });
  }
  assert.equal(harness.calls.some(([name]) => [
    "save_registration_appointment_details_v1",
    "cancel_registration_appointment",
  ].includes(name)), false);
});

test("notification job status rejects another workflow and unknown states", async () => {
  const { createRegistrationTrackService } = await loadRegistrationServiceFactory();
  for (const row of [
    { workflow_key: "withdrawal", status: "failed" },
    { workflow_key: "registration", status: "paused" },
  ]) {
    const harness = registrationRpcHarness(() => ({
      data: {
        job_kind: "fanout",
        job_id: "job-invalid",
        attempt_count: 0,
        next_attempt_at: null,
        last_error_code: null,
        created_at: "2026-07-17T01:00:00.000Z",
        completed_at: null,
        ...row,
      },
      error: null,
    }));
    const service = createRegistrationTrackService(harness.client, readyRegistrationOptions());
    await assert.rejects(
      service.getRegistrationNotificationJobStatus({ jobKind: "fanout", jobId: "job-invalid" }),
      /registration_notification_job_(workflow_mismatch|status_invalid)/,
    );
  }
});

test("appointment editor preserves conflict drafts and keeps cancellation explicit", async () => {
  const source = await readFile(appointmentEditorUrl, "utf8");
  const conflictBlock = sourceBlock(source, "async function handleRevisionConflict", "async function compareLatestAppointment");
  const saveBlock = sourceBlock(source, "async function saveAppointment", "async function performSaveAppointment");
  const performSaveBlock = sourceBlock(source, "async function performSaveAppointment", "function dismissAppointmentConfirmation");
  const confirmBlock = sourceBlock(source, "async function confirmPreparedAppointmentMutation", "async function completeAttempt");

  assert.match(source, /최신 예약 비교/);
  assert.match(source, /다시 적용/);
  assert.match(source, /계속 편집/);
  assert.doesNotMatch(conflictBlock, /resetAuthoritativeDraft/);
  assert.doesNotMatch(conflictBlock, /submissionKeys\.clear/);
  assert.match(source, /persistedAppointmentSubmissionKeys/);
  assert.match(source, /conflictServerSnapshotKey[\s\S]*notificationRevision:\s*appointment\.notificationRevision/);
  assert.match(source, /latestConflictServerKey[\s\S]*setConflict\(\{[\s\S]*server:\s*\{ \.\.\.appointment \}/);
  assert.match(source, /submissionKeys\.clear\("registration-appointment", normalizedDraft\)/);
  assert.doesNotMatch(source, /cancelReason/);
  assert.doesNotMatch(source, /예약 취소 사유/);
  assert.match(source, /cancelRegistrationAppointment/);
  assert.match(source, /예약을 취소할까요/);
  assert.match(source, /const confirmationPending = Boolean\(pendingConfirmation \|\| pendingCancellation\)/);
  assert.match(saveBlock, /setPendingConfirmation\(true\)/);
  assert.doesNotMatch(saveBlock, /setSaving\(true\)\s*\n\s*await prepareAppointmentConfirmation/);
  assert.doesNotMatch(source, /prepareAppointmentConfirmation|buildRegistrationAppointmentConfirmation/);
  assert.doesNotMatch(source, /previewRegistrationAppointmentReminders/);
  assert.doesNotMatch(performSaveBlock, /setSaving\(/);
  assert.match(confirmBlock, /setSaving\(true\)[\s\S]*?try \{[\s\S]*?await performSaveAppointment\(\)[\s\S]*?finally \{[\s\S]*?setSaving\(false\)/);
  assert.doesNotMatch(source, /NotificationControlPanel/);
});

test("appointment UI does not couple fact persistence to notification processing jobs", async () => {
  const source = await readFile(appointmentEditorUrl, "utf8");
  const finish = sourceBlock(source, "async function finishAppointmentSave", "async function reloadAfterCommittedMutation");

  assert.match(finish, /setCommittedAppointment\(saved\)[\s\S]*await handoffCommittedAppointment\(saved\)/);
  assert.doesNotMatch(source, /isRegistrationNotificationProcessingReady/);
  assert.doesNotMatch(source, /getRegistrationNotificationProcessingReadiness/);
  assert.doesNotMatch(source, /getRegistrationNotificationJobStatus/);
  assert.doesNotMatch(source, /retryRegistrationNotificationJob/);
  assert.doesNotMatch(source, /알림 재계산|알림 재시도/);
});

test("방문상담 legacy plan은 active template allowlist를 쓰고 관리팀 외 Chat 목적지를 만들지 않는다", async () => {
  const sql = await readFile(notificationContentMigrationUrl, "utf8");
  const start = sql.indexOf("create or replace function public.get_registration_visit_legacy_dispatch_plan_v1")
  const end = sql.indexOf("\n$$;", start)
  assert.ok(start >= 0 && end > start)
  const plan = sql.slice(start, end + 4)

  assert.match(plan, /notification_rules rule/)
  assert.match(plan, /rule\.active_template_id/)
  assert.match(plan, /template\.allowed_variables/)
  assert.match(plan, /registration_render_fixed_template_v2/)
  assert.match(plan, /'google_chat\.management'/)
  assert.doesNotMatch(plan, /google_chat\.(?:english|math|science)/)
  assert.doesNotMatch(plan, /body\.(?:title|message|target|href|recipient)/)
});

test("processing readiness is loaded from the fixed authenticated operations view", async () => {
  const source = await readFile(registrationServiceUrl, "utf8");
  assert.match(source, /\/api\/notifications\/operations\?view=registration-processing-readiness/);
  assert.match(source, /cache:\s*"no-store"/);
  assert.match(source, /Authorization:\s*`Bearer \$\{token\}`/);
  assert.match(source, /registrationRuntimeMarker:\s*"registration_appointment_reminders_runtime_version"/);
  assert.match(source, /adaptersRuntimeMarker:\s*"notification_workflow_adapters_runtime_version"/);
});

test("automatic subject sharing treats disabled or stale plans as skipped and preserves delivery failures", async () => {
  const originalFetch = globalThis.fetch
  const calls = []
  globalThis.fetch = async (_url, init) => {
    const id = JSON.parse(init.body).sourceEventId
    calls.push(id)
    return { ok: true, json: async () => ({ ok: true, sent: 0, deduped: 0, failed: id === "failed" ? 1 : 0, eventIds: [] }) }
  }
  try {
    assert.deepEqual(await notificationModel.dispatchRegistrationSubjectNotificationSources(["disabled", "disabled", "failed"], "session"), {
      failedSourceEventIds: ["failed"], googleChatEventIds: [],
    })
    assert.deepEqual(calls, ["disabled", "failed"])
    assert.deepEqual(await notificationModel.dispatchRegistrationManagementNotificationSources(["disabled"], "session"), {
      failedSourceEventIds: ["disabled"], googleChatEventIds: [],
    })
  } finally { globalThis.fetch = originalFetch }
})
