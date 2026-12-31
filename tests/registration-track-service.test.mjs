import { normalizeRegistrationVisitAppointment } from "../src/features/tasks/registration-visit-appointment.ts";
import { isExactOffsetTimestamp } from "../src/features/tasks/registration-appointment-calendar-model.ts";
import { REGISTRATION_SYNTHETIC_PHONES } from "../src/features/tasks/registration-track-fixtures.ts";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

import ts from "typescript";
import { createRegistrationDetailObservation } from "../src/features/tasks/registration-detail-observation.ts";
import { buildRegistrationSubjectHistory } from "../src/features/tasks/registration-track-history.js";

import { seoulDateTimeInputToIso, toSeoulDateTimeDraft } from "../src/lib/seoul-datetime-input.ts";
import { parseAcademicSubject } from "../src/lib/academic-subject-registry.ts";
import { normalizeRegistrationLevelTestPlace } from "../src/features/tasks/registration-level-test-place.ts";
import { getRegistrationLevelResultWriteRevision } from "../src/features/tasks/registration-appointment-draft.ts";
import {
  EMPTY_REGISTRATION_OBSERVATION_SUMMARY,
  normalizeRegistrationObservationSummary,
} from "../src/features/tasks/registration-observation-model.ts";
import {
  loadRegistrationObservationFeedback,
  loadRegistrationObservationManagerDetail,
} from "../src/features/tasks/registration-observation-service.ts";
import {
  REGISTRATION_WORKFLOW_STATUSES,
  getRegistrationWorkflowStatusFromLegacyTrack,
} from "../src/features/tasks/registration-workflow-status.js";

const serviceUrl = new URL(
  "../src/features/tasks/registration-track-service.ts",
  import.meta.url,
);

async function readServiceSource() {
  return readFile(serviceUrl, "utf8");
}

async function compileRegistrationTrackTypeContract(source) {
  const directory = await mkdtemp(join(tmpdir(), "registration-track-types-"));
  const fixturePath = join(directory, "contract.ts");
  const configPath = fileURLToPath(new URL("../tsconfig.json", import.meta.url));
  const projectPath = fileURLToPath(new URL("..", import.meta.url));
  try {
    await writeFile(fixturePath, source);
    const config = ts.readConfigFile(configPath, ts.sys.readFile);
    assert.equal(config.error, undefined);
    const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, projectPath);
    const program = ts.createProgram({
      rootNames: [fixturePath],
      options: { ...parsed.options, incremental: false, noEmit: true },
    });
    return ts.getPreEmitDiagnostics(program).map((diagnostic) => (
      ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n")
    ));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function loadFactory(extraGlobals = {}) {
  const source = await readServiceSource();
  const startMarker = "// registration-track-service-factory:start";
  const endMarker = "// registration-track-service-factory:end";
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start + startMarker.length);

  assert.notEqual(start, -1, `missing ${startMarker}`);
  assert.ok(end > start, `missing ${endMarker}`);

  const factorySource = source.slice(start + startMarker.length, end);
  const compiled = ts.transpileModule(
    `${factorySource}\nmodule.exports = { createRegistrationTrackService, createRegistrationMutationRequestKey, buildRegistrationMigrationLegacySnapshot, mapTrack, mapTrackEvent };`,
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
    createRegistrationDetailObservation,
    AbortController,
    AbortSignal,
    clearTimeout,
    crypto: { randomUUID: () => "uuid-from-crypto" },
    normalizeRegistrationLevelTestPlace,
    normalizeRegistrationVisitAppointment,
    isExactOffsetTimestamp,
    toSeoulDateTimeDraft,
    seoulDateTimeInputToIso,
    getRegistrationLevelResultWriteRevision,
    EMPTY_REGISTRATION_OBSERVATION_SUMMARY,
    normalizeRegistrationObservationSummary,
    loadRegistrationObservationFeedback,
    loadRegistrationObservationManagerDetail,
    parseAcademicSubject,
    REGISTRATION_WORKFLOW_STATUSES,
    getRegistrationWorkflowStatusFromLegacyTrack,
    setTimeout,
    ...extraGlobals,
  });
  return sandboxModule.exports;
}

test("subject saves send the opened snapshot and keep the same request after a lost response", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  let attempt = 0;
  const harness = createClient({ rpcHandler() {
    attempt += 1;
    if (attempt === 1) return { data: null, error: new Error("response lost") };
    return { data: { taskId: "task-1", subjects: ["영어", "수학"], tracks: [] }, error: null };
  } });
  const service = createRegistrationTrackService(harness.client, readyOptions());
  const input = {
    taskId: "task-1", expectedSubjects: ["영어"], subjects: ["수학", "영어"], requestKey: "subject-replay",
  };
  await assert.rejects(service.syncRegistrationCaseSubjects(input), /response lost/);
  assert.equal(harness.rpcCalls.length, 1, "a failed save must not retry automatically");
  const result = await service.syncRegistrationCaseSubjects(input);
  assert.equal(result.taskId, "task-1");
  assert.deepEqual(harness.rpcCalls.map(([name, args]) => [name, JSON.parse(JSON.stringify(args))]), [
    ["sync_registration_case_subjects_v2", { p_task_id: "task-1", p_subjects: ["영어", "수학"], p_expected_subjects: ["영어"], p_request_key: "subject-replay" }],
    ["sync_registration_case_subjects_v2", { p_task_id: "task-1", p_subjects: ["영어", "수학"], p_expected_subjects: ["영어"], p_request_key: "subject-replay" }],
  ]);
});

test("track rows preserve science and fail closed for unsupported subjects", async () => {
  const { mapTrack } = await loadFactory();

  assert.equal(mapTrack({ id: "science-track", subject: "과학" }).subject, "과학");
  assert.throws(
    () => mapTrack({ id: "unsupported-track", subject: "unknown" }),
    /registration_subject_unsupported/,
  );
});

test("observation summary types are broad while generic mutations stay narrow", async () => {
  const servicePath = fileURLToPath(serviceUrl);
  const modelPath = fileURLToPath(new URL(
    "../src/features/tasks/registration-observation-model.ts",
    import.meta.url,
  ));
  const diagnostics = await compileRegistrationTrackTypeContract(`
    import {
      createRegistrationTrackService,
      loadRegistrationCaseDetail,
      loadRegistrationTrackSummaries,
      type OpsRegistrationObservationCaseDetail,
      type OpsRegistrationObservationTrackSummary,
      type OpsRegistrationTrackSummary,
      type OpsRegistrationWorkflowStatus,
      type RegistrationObservationTrackSummaryLoadResult,
    } from ${JSON.stringify(servicePath)};
    import type {
      RegistrationObservationTrackWorkflowStatus,
    } from ${JSON.stringify(modelPath)};

    type Equal<Left, Right> =
      (<Value>() => Value extends Left ? 1 : 2) extends
      (<Value>() => Value extends Right ? 1 : 2) ? true : false;
    type Assert<Value extends true> = Value;
    type ObservationReadStatus =
      RegistrationObservationTrackSummaryLoadResult["tracks"][number]["workflowStatus"];
    type GenericMutationStatus = Parameters<
      ReturnType<typeof createRegistrationTrackService>["setRegistrationWorkflowStatus"]
    >[0]["workflowStatus"];
    const observationRead = loadRegistrationTrackSummaries([], "viewer", {
      observationAware: true,
    });
    const genericRead = loadRegistrationTrackSummaries([], "viewer");
    const observationDetail = loadRegistrationCaseDetail("task", "viewer", {
      observationAware: true,
    });
    const genericDetail = loadRegistrationCaseDetail("task", "viewer");
    type PublicObservationReadStatus =
      Awaited<typeof observationRead>["tracks"][number]["workflowStatus"];
    type PublicGenericReadStatus =
      Awaited<typeof genericRead>["tracks"][number]["workflowStatus"];
    type PublicObservationDetailStatus =
      Awaited<typeof observationDetail>["tracks"][number]["workflowStatus"];
    type PublicGenericDetailStatus =
      Awaited<typeof genericDetail>["tracks"][number]["workflowStatus"];
    type ObservationSummaryKey =
      | "observationAttemptCount"
      | "observationCurrentId"
      | "observationCurrentStatus"
      | "observationCurrentAppointmentId"
      | "observationNearestScheduledAt"
      | "observationNearestPlace"
      | "observationNotificationRevision"
      | "observationRevision"
      | "observationFeedbackRevision"
      | "observationSummaryVisible";
    type PublicGenericReadObservationKeys = Extract<
      ObservationSummaryKey,
      keyof Awaited<typeof genericRead>["tracks"][number]
    >;

    type ObservationReadIsExact = Assert<Equal<
      ObservationReadStatus,
      RegistrationObservationTrackWorkflowStatus
    >>;
    type ObservationTrackIsExact = Assert<Equal<
      OpsRegistrationObservationTrackSummary["workflowStatus"],
      RegistrationObservationTrackWorkflowStatus
    >>;
    type PublicObservationReadIsExact = Assert<Equal<
      PublicObservationReadStatus,
      RegistrationObservationTrackWorkflowStatus
    >>;
    type PublicGenericReadIsNarrow = Assert<Equal<
      PublicGenericReadStatus,
      OpsRegistrationWorkflowStatus
    >>;
    type PublicGenericReadHasNoObservationKeys = Assert<Equal<
      PublicGenericReadObservationKeys,
      never
    >>;
    type GenericTrackIsNarrow = Assert<Equal<
      OpsRegistrationTrackSummary["workflowStatus"],
      OpsRegistrationWorkflowStatus
    >>;
    type GenericMutationIsNarrow = Assert<Equal<
      GenericMutationStatus,
      OpsRegistrationWorkflowStatus | "observation_completed"
    >>;
    type PublicObservationDetailIsExact = Assert<Equal<
      PublicObservationDetailStatus,
      RegistrationObservationTrackWorkflowStatus
    >>;
    type ObservationDetailAliasIsExact = Assert<Equal<
      OpsRegistrationObservationCaseDetail["tracks"][number]["workflowStatus"],
      RegistrationObservationTrackWorkflowStatus
    >>;
    type PublicGenericDetailIsNarrow = Assert<Equal<
      PublicGenericDetailStatus,
      OpsRegistrationWorkflowStatus
    >>;
    type ObservationRequestCanUseGenericMutation = Assert<Equal<
      Extract<"observation_requested", GenericMutationStatus>,
      "observation_requested"
    >>;
  `);

  assert.deepEqual(diagnostics, []);
});

test("track summaries prefer the manual workflow status and preserve its revision", async () => {
  const { mapTrack } = await loadFactory();

  const explicit = mapTrack({
    id: "track-1",
    task_id: "task-1",
    subject: "영어",
    pipeline_status: "waiting",
    workflow_status: "waiting_next_opening",
    workflow_revision: 4,
    workflow_status_entered_at: "2026-08-01T01:00:00.000Z",
  });
  const legacy = mapTrack({
    id: "track-2",
    task_id: "task-1",
    subject: "수학",
    pipeline_status: "waiting",
    waiting_kind: "current_class",
  });

  assert.equal(explicit.workflowStatus, "waiting_next_opening");
  assert.equal(explicit.workflowRevision, 4);
  assert.equal(explicit.workflowStatusEnteredAt, "2026-08-01T01:00:00.000Z");
  assert.equal(legacy.workflowStatus, "waiting_current_class");
  assert.equal(legacy.workflowRevision, 1);
});

test("version-2 event parser preserves explicit user, system, and migration actors", async () => {
  const { mapTrackEvent } = await loadFactory();
  const actorFixtures = [
    {
      actorKind: "user",
      actorProfileId: "profile-user",
      systemSource: null,
    },
    {
      actorKind: "system",
      actorProfileId: null,
      systemSource: "registration_reminder_materializer",
    },
    {
      actorKind: "migration",
      actorProfileId: null,
      systemSource: "registration_history_v2_backfill",
    },
  ];

  const mapped = actorFixtures.map((fixture, index) => mapTrackEvent({
    id: `event-v2-${index + 1}`,
    task_id: "task-1",
    actor_id: fixture.actorProfileId,
    event_type: "registration_track_event",
    field_name: "registration_track:track-1",
    before_value: null,
    after_value: JSON.stringify({
      version: 2,
      event_type: "consultation_completed",
      actor_profile_id: fixture.actorProfileId,
      actor_kind: fixture.actorKind,
      system_source: fixture.systemSource,
      track_id: "track-1",
      subject: "영어",
      source: "consultation_waiting",
      destination: "enrollment_decided",
      reason_code: "consultation_approved",
      metadata: { consultationId: "consultation-1" },
      occurred_at: "2026-07-16T01:02:03Z",
    }),
    created_at: "2026-07-16T01:02:04Z",
  }));

  assert.deepEqual(
    mapped.map((event) => ({
      payloadVersion: event.payloadVersion,
      eventType: event.eventType,
      actorId: event.actorId,
      actorKind: event.actorKind,
      systemSource: event.systemSource,
      reasonCode: event.reasonCode,
      trackId: event.trackId,
      occurredAt: event.occurredAt,
    })),
    actorFixtures.map((fixture) => ({
      payloadVersion: 2,
      eventType: "consultation_completed",
      actorId: fixture.actorProfileId,
      actorKind: fixture.actorKind,
      systemSource: fixture.systemSource,
      reasonCode: "consultation_approved",
      trackId: "track-1",
      occurredAt: "2026-07-16T01:02:03Z",
    })),
  );
  assert.deepEqual({ ...mapped[0].metadata }, { consultationId: "consultation-1" });
});

test("historical version-1 null actor stays unknown without current-owner inference", async () => {
  const { mapTrackEvent } = await loadFactory();
  const event = mapTrackEvent({
    id: "event-v1-unknown",
    task_id: "task-1",
    actor_id: "current-owner-must-not-be-inferred",
    event_type: "registration_track_event",
    field_name: "registration_track:track-1",
    before_value: null,
    after_value: JSON.stringify({
      version: 1,
      eventType: "waiting_transitioned",
      actorId: null,
      trackId: "track-1",
      subject: "수학",
      source: "consultation_waiting",
      destination: "waiting",
      reason: "guardian_requested_delay",
      metadata: {},
      occurredAt: "2026-07-15T09:00:00Z",
    }),
    created_at: "2026-07-15T09:00:01Z",
  });

  assert.equal(event.payloadVersion, 1);
  assert.equal(event.actorId, null);
  assert.equal(event.actorKind, null);
  assert.equal(event.systemSource, null);
  assert.equal(event.reasonCode, "guardian_requested_delay");
});

test("case-created v1 wire payload becomes a safe history entry with recorded actor and time", async () => {
  const { mapTrackEvent } = await loadFactory();
  for (const version of [1, "1"]) {
    const payload = {
      version, actorId: "recorded-creator", occurredAt: "2026-10-09T01:02:03Z",
      campus: "PRIVATE_CAMPUS", studentName: "PRIVATE_STUDENT", commonRevision: 1,
      // Case creation is a separate producer contract, not a track envelope.
      eventType: "notification_delivery", metadata: { place: "PRIVATE_METADATA" },
    };
    for (const afterValue of [JSON.stringify(payload), payload]) {
      const row = {
        id: "case-created", task_id: "synthetic-task", event_type: "registration_case_created",
        actor_id: "current-owner", created_at: "2026-10-09T02:00:00Z", after_value: afterValue,
      };
      const before = structuredClone(row);
      const event = mapTrackEvent(row);
      const [item] = buildRegistrationSubjectHistory({ events: [event] });
      assert.equal(event.payloadVersion, 1);
      assert.equal(event.legacyText, null);
      assert.equal(item.title, "등록 문의 생성");
      assert.equal(item.actorKind, "user");
      assert.equal(item.actorId, "recorded-creator");
      assert.equal(item.occurredAt, payload.occurredAt);
      assert.equal(item.timeKind, "exact");
      assert.equal(item.origin, "canonical");
      assert.doesNotMatch(JSON.stringify(item), /PRIVATE_|current-owner|notification_delivery/);
      assert.deepEqual(row, before);
    }
  }
});

test("case-created history never borrows missing actor or occurrence time from other fields", async () => {
  const { mapTrackEvent } = await loadFactory();
  for (const missing of [null, undefined, "", {}, "invalid"]) {
    const event = mapTrackEvent({
      id: "case-created", event_type: "registration_case_created",
      actor_id: "current-owner", created_at: "2026-10-09T02:00:00Z",
      after_value: JSON.stringify({ version: 1, actorId: missing === "invalid" ? null : missing, occurredAt: missing }),
    });
    const [item] = buildRegistrationSubjectHistory({ events: [event] });
    assert.equal(item.title, "등록 문의 생성");
    assert.equal(item.actorId, null);
    assert.equal(item.actorKind, null);
    assert.equal(item.occurredAt, null);
    assert.equal(item.timeKind, "unavailable");
    assert.doesNotMatch(JSON.stringify(item), /current-owner|2026-10-09T02/);
  }
});

test("unrecognized case payloads use safe titles without promoting unverified actor or time", async () => {
  const { mapTrackEvent } = await loadFactory();
  for (const afterValue of [
    '{"version":1,"campus":"PRIVATE_BROKEN"',
    JSON.stringify({ version: 3, actorId: "PRIVATE_ACTOR", occurredAt: "2026-10-09T01:00:00Z" }),
    JSON.stringify(["PRIVATE_ARRAY"]), '"PRIVATE_STRING"', "null", null,
  ]) {
    const [item] = buildRegistrationSubjectHistory({ events: [mapTrackEvent({
      id: "case-created", event_type: "registration_case_created", after_value: afterValue,
      actor_id: "current-owner", created_at: "2026-10-09T02:00:00Z",
    })] });
    assert.equal(item.title, "등록 문의 생성");
    assert.equal(item.actorId, null);
    assert.equal(item.actorKind, null);
    assert.equal(item.occurredAt, null);
    assert.doesNotMatch(item.title + item.description, /PRIVATE_|current-owner/);
  }
});

test("case-created timestamps require a complete valid instant, preserving explicit offsets", async () => {
  const { mapTrackEvent } = await loadFactory();
  for (const occurredAt of ["2026", "2026-10-09", "2026-10-09T01:02:03", "2026-02-30T01:02:03Z", "2026-10-09T24:00:00Z", "2026-10-09T01:60:00Z"]) {
    const event = mapTrackEvent({ event_type: "registration_case_created", after_value: { version: 1, occurredAt } });
    const [item] = buildRegistrationSubjectHistory({ events: [event] });
    assert.equal(item.timeKind, "unavailable", occurredAt);
    assert.equal(item.occurredAt, null);
  }
  for (const occurredAt of ["2026-10-09T01:02:03.123456+00:00", "2024-02-29T01:02:03+09:00"]) {
    const event = mapTrackEvent({ event_type: "registration_case_created", after_value: { version: 1, occurredAt } });
    assert.equal(event.occurredAt, occurredAt);
  }
});

test("migration legacy snapshot follows H2 evidence and ignores unrelated detail text", async () => {
  const { buildRegistrationMigrationLegacySnapshot } = await loadFactory();
  const result = buildRegistrationMigrationLegacySnapshot(
    { student_id: "current-student", class_id: "current-class", textbook_id: "current-textbook" },
    {
      request_note: "방문 희망",
      textbook_preparation: "준비",
      counselor: "원장",
      level_test_place: "",
      level_test_material_link: "",
      level_test_result: "",
      visit_consultation_place: "",
    },
    [{
      event_type: "legacy_registration_imported",
      before_value: JSON.stringify({
        pipelineStatus: "5. 등록 결정",
        studentId: "legacy-student",
        classId: "legacy-class",
        textbookId: "legacy-textbook",
      }),
      after_value: JSON.stringify({
        version: 1,
        eventType: "legacy_registration_imported",
        timestamps: {},
        legacyBooleans: {},
      }),
    }],
  );

  assert.equal(result.studentId, "legacy-student");
  assert.equal(result.classId, "legacy-class");
  assert.equal(result.textbookId, "legacy-textbook");
  assert.equal(result.currentStudentId, "current-student");
  assert.equal(result.groups.levelTest, false);
  assert.equal(result.groups.consultation, false);
  assert.equal(result.groups.placement, true);
});

test("migration legacy snapshot uses immutable timestamps plus only H2 detail evidence", async () => {
  const { buildRegistrationMigrationLegacySnapshot } = await loadFactory();
  const result = buildRegistrationMigrationLegacySnapshot(
    {},
    {
      level_test_place: "본관",
      level_test_material_link: "https://drive.test/result",
      level_test_result: "통과",
      visit_consultation_place: "상담실",
    },
    [{
      event_type: "legacy_registration_imported",
      before_value: JSON.stringify({ pipelineStatus: "2. 상담" }),
      after_value: JSON.stringify({
        version: 1,
        eventType: "legacy_registration_imported",
        timestamps: {
          levelTestAt: "2026-07-12T01:00:00Z",
          phoneConsultationAt: "2026-07-13T01:00:00Z",
        },
        legacyBooleans: {},
      }),
    }],
  );

  assert.equal(result.groups.levelTest, true);
  assert.equal(result.groups.consultation, true);
  assert.equal(result.groups.placement, false);
  assert.equal(result.levelTestAt, "2026-07-12T01:00:00Z");
  assert.equal(result.phoneConsultationAt, "2026-07-13T01:00:00Z");
});

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function createClient({ queryHandler, rpcHandler } = {}) {
  const queries = [];
  const rpcCalls = [];
  let activeQueries = 0;
  let maxActiveQueries = 0;
  let abortedQueries = 0;

  function execute(query) {
    queries.push({
      ...query,
      filters: query.filters.map((filter) => [...filter]),
      limits: query.limits.map(([value, options]) => [value, options ? { ...options } : options]),
    });
    activeQueries += 1;
    maxActiveQueries = Math.max(maxActiveQueries, activeQueries);
    return Promise.resolve(queryHandler?.(query) ?? { data: [], error: null })
      .finally(() => {
        activeQueries -= 1;
      });
  }

  function builder(table) {
    const query = {
      table,
      columns: "",
      options: undefined,
      filters: [],
      order: [],
      limit: null,
      limits: [],
      range: null,
      signal: null,
      retryEnabled: null,
      single: false,
    };
    const fluent = {
      abortSignal(signal) {
        query.signal = signal;
        if (signal.aborted) {
          abortedQueries += 1;
        } else {
          signal.addEventListener("abort", () => { abortedQueries += 1; }, { once: true });
        }
        return fluent;
      },
      retry(enabled) {
        query.retryEnabled = enabled;
        return fluent;
      },
      select(columns, options) {
        query.columns = columns;
        query.options = options;
        return fluent;
      },
      eq(column, value) {
        query.filters.push(["eq", column, value]);
        return fluent;
      },
      is(column, value) {
        query.filters.push(["is", column, value]);
        return fluent;
      },
      neq(column, value) {
        query.filters.push(["neq", column, value]);
        return fluent;
      },
      not(column, operator, value) {
        query.filters.push(["not", column, operator, value]);
        return fluent;
      },
      or(filters) {
        query.filters.push(["or", filters]);
        return fluent;
      },
      gte(column, value) {
        query.filters.push(["gte", column, value]);
        return fluent;
      },
      filter(column, op, value) {
        query.filters.push([op, column, value]);
        return fluent;
      },
      gt(column, value) {
        query.filters.push(["gt", column, value]);
        return fluent;
      },
      lt(column, value) {
        query.filters.push(["lt", column, value]);
        return fluent;
      },
      in(column, values) {
        query.filters.push(["in", column, [...values]]);
        return fluent;
      },
      order(column, options) {
        query.order.push([column, options]);
        return fluent;
      },
      limit(value, options) {
        query.limits.push([value, options]);
        if (!options?.referencedTable && !options?.foreignTable) query.limit = value;
        return fluent;
      },
      range(from, to) {
        query.range = [from, to];
        return fluent;
      },
      single() {
        query.single = true;
        return fluent;
      },
      then(resolve, reject) {
        return execute(query).then(resolve, reject);
      },
    };
    return fluent;
  }

  return {
    queries,
    rpcCalls,
    getAbortedQueryCount: () => abortedQueries,
    getMaxActiveQueries: () => maxActiveQueries,
    client: {
      from: builder,
      async rpc(name, args) {
        rpcCalls.push([name, args]);
        if (rpcHandler) return rpcHandler(name, args);
        if (name === "get_registration_customer_reminder_summaries_v1") {
          return {
            data: [{
              appointment_id: "appointment-1",
              state: "scheduled",
              scheduled_for: "2026-07-13T01:00:00.000Z",
              sent_at: null,
              updated_at: "2026-07-12T02:00:00.000Z",
            }],
            error: null,
          };
        }
        return { data: { ok: true }, error: null };
      },
    },
  };
}

function readyOptions(overrides = {}) {
  return {
    detailObservation: { now: () => performance.now(), emit: () => {} },
    probeRuntime: async () => ({ mode: "ready", version: 1 }),
    probeIntakeRuntime: async () => ({ available: true, version: 1 }),
    probeObservationRuntime: async () => ({ available: true, runtimeVersion: 1 }),
    invalidateRuntimeAfterReadyFailure(error) {
      const integrityError = new Error("runtime integrity failure");
      integrityError.code = "REGISTRATION_RUNTIME_INTEGRITY_ERROR";
      integrityError.cause = error;
      throw integrityError;
    },
    now: () => 1,
    randomUUID: () => "uuid-from-options",
    invalidatePublicClassesCacheAfterMutation: async (_client, reason) => ({
      status: "refreshed",
      reason,
      requestId: "public-cache-refresh",
    }),
    ...overrides,
  };
}

const inertObservationSummaryRow = {
  observation_attempt_count: 0,
  observation_current_id: null,
  observation_current_status: null,
  observation_current_appointment_id: null,
  observation_nearest_scheduled_at: null,
  observation_nearest_place: null,
  observation_notification_revision: null,
  observation_revision: null,
  observation_feedback_revision: null,
};

const observationSummaryObjectKeys = [
  "observationAttemptCount",
  "observationCurrentId",
  "observationCurrentStatus",
  "observationCurrentAppointmentId",
  "observationNearestScheduledAt",
  "observationNearestPlace",
  "observationNotificationRevision",
  "observationRevision",
  "observationFeedbackRevision",
  "observationSummaryVisible",
];

function summaryRowForProjection(columns) {
  return {
    id: "track-1",
    task_id: "task-1",
    subject: "영어",
    pipeline_status: "consultation_waiting",
    workflow_status: "consultation_completed",
    workflow_revision: 3,
    director_profile_id: null,
    ...(columns.includes("observation_attempt_count")
      ? inertObservationSummaryRow
      : {}),
  };
}

test("generic summary never probes observation runtime and survives a rejected probe", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  let observationProbeCalls = 0;
  const harness = createClient({
    queryHandler: (query) => ({ data: [summaryRowForProjection(query.columns)], error: null }),
  });
  const service = createRegistrationTrackService(harness.client, readyOptions({
    probeObservationRuntime: async () => {
      observationProbeCalls += 1;
      throw new Error("observation probe rejected");
    },
  }));

  const result = await service.loadLegacyCompatibleTrackSummaries(
    ["task-1"],
    "shared-viewer",
  );

  assert.equal(result.mode, "ready");
  assert.equal(result.tracks[0].id, "track-1");
  assert.equal(observationProbeCalls, 0);
  assert.doesNotMatch(harness.queries[0].columns, /observation_attempt_count/);
  for (const key of observationSummaryObjectKeys) {
    assert.equal(
      Object.hasOwn(result.tracks[0], key),
      false,
      `generic summary must not own ${key}`,
    );
  }
});

test("a rejected observation probe cannot poison a later generic or observation summary read", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  let rejectObservationProbe = true;
  let observationProbeCalls = 0;
  const harness = createClient({
    queryHandler: (query) => ({ data: [summaryRowForProjection(query.columns)], error: null }),
  });
  const service = createRegistrationTrackService(harness.client, readyOptions({
    probeObservationRuntime: async () => {
      observationProbeCalls += 1;
      if (rejectObservationProbe) throw new Error("observation probe rejected");
      return { available: true, runtimeVersion: 1 };
    },
  }));

  await assert.rejects(
    service.loadTrackSummaries(["task-1"], "same-viewer"),
    /observation probe rejected/,
  );
  const generic = await service.loadLegacyCompatibleTrackSummaries(
    ["task-1"],
    "same-viewer",
  );
  rejectObservationProbe = false;
  const observation = await service.loadTrackSummaries(["task-1"], "same-viewer");

  assert.equal(observationProbeCalls, 2);
  assert.equal(harness.queries.length, 2);
  assert.doesNotMatch(harness.queries[0].columns, /observation_attempt_count/);
  assert.match(harness.queries[1].columns, /observation_attempt_count/);
  for (const key of observationSummaryObjectKeys) {
    assert.equal(Object.hasOwn(generic.tracks[0], key), false);
  }
  assert.equal(observation.tracks[0].observationSummaryVisible, true);
});

test("observation summary refreshes an unforced same-viewer cache when runtime changes from 0 to 1", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  let observationRuntimeVersion = 0;
  let observationProbeCalls = 0;
  const measures = [];
  const harness = createClient({
    queryHandler: (query) => ({ data: [summaryRowForProjection(query.columns)], error: null }),
  });
  const service = createRegistrationTrackService(harness.client, readyOptions({
    probeObservationRuntime: async () => {
      observationProbeCalls += 1;
      return {
        available: observationRuntimeVersion === 1,
        runtimeVersion: observationRuntimeVersion,
      };
    },
    recordMeasure: (measure) => measures.push({ ...measure }),
  }));

  const unavailable = await service.loadTrackSummaries(["task-1"], "same-viewer");
  observationRuntimeVersion = 1;
  const available = await service.loadTrackSummaries(["task-1"], "same-viewer");

  assert.equal(unavailable.tracks[0].observationSummaryVisible, false);
  assert.equal(available.tracks[0].observationSummaryVisible, true);
  assert.equal(observationProbeCalls, 2);
  assert.equal(harness.queries.length, 2);
  assert.doesNotMatch(harness.queries[0].columns, /observation_attempt_count/);
  assert.match(harness.queries[1].columns, /observation_attempt_count/);
  assert.deepEqual(
    measures.map(({ name, cacheHit, queryCount }) => ({ name, cacheHit, queryCount })),
    [
      { name: "registration:track-summary:observation", cacheHit: false, queryCount: 1 },
      { name: "registration:track-summary:observation", cacheHit: false, queryCount: 1 },
    ],
  );
});

test("observation runtime identity separates an unavailable in-flight read from a newly available read", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const unavailableQueryStarted = deferred();
  const unavailableQueryGate = deferred();
  let observationRuntimeVersion = 0;
  let observationProbeCalls = 0;
  const harness = createClient({
    queryHandler(query) {
      const result = { data: [summaryRowForProjection(query.columns)], error: null };
      if (!query.columns.includes("observation_attempt_count")) {
        unavailableQueryStarted.resolve();
        return unavailableQueryGate.promise.then(() => result);
      }
      return result;
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions({
    probeObservationRuntime: async () => {
      observationProbeCalls += 1;
      return {
        available: observationRuntimeVersion === 1,
        runtimeVersion: observationRuntimeVersion,
      };
    },
  }));

  const unavailable = service.loadTrackSummaries(["task-1"], "same-viewer");
  await unavailableQueryStarted.promise;
  observationRuntimeVersion = 1;
  const available = service.loadTrackSummaries(["task-1"], "same-viewer");
  const probeCallsBeforeRelease = observationProbeCalls;
  unavailableQueryGate.resolve();
  const [unavailableResult, availableResult] = await Promise.all([unavailable, available]);

  assert.equal(probeCallsBeforeRelease, 2);
  assert.equal(harness.queries.length, 2);
  assert.equal(unavailableResult.tracks[0].observationSummaryVisible, false);
  assert.equal(availableResult.tracks[0].observationSummaryVisible, true);
  assert.doesNotMatch(harness.queries[0].columns, /observation_attempt_count/);
  assert.match(harness.queries[1].columns, /observation_attempt_count/);
});

test("generic and observation summary modes isolate projection cache inflight epoch and measurement identity", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  for (const order of [["generic", "observation"], ["observation", "generic"]]) {
    let observationRuntimeVersion = 0;
    let observationProbeCalls = 0;
    const measures = [];
    const harness = createClient({
      queryHandler: (query) => ({ data: [summaryRowForProjection(query.columns)], error: null }),
    });
    const service = createRegistrationTrackService(harness.client, readyOptions({
      probeObservationRuntime: async () => {
        observationProbeCalls += 1;
        return {
          available: observationRuntimeVersion === 1,
          runtimeVersion: observationRuntimeVersion,
        };
      },
      recordMeasure: (measure) => measures.push({ ...measure }),
    }));
    const invoke = (mode, force = false) => mode === "generic"
      ? service.loadLegacyCompatibleTrackSummaries(["task-1"], "shared-viewer", { force })
      : service.loadTrackSummaries(["task-1"], "shared-viewer", { force });

    await invoke(order[0]);
    if (order[0] === "generic") observationRuntimeVersion = 1;
    await invoke(order[1]);
    if (order[0] === "observation") {
      observationRuntimeVersion = 1;
      await invoke("observation", true);
    }

    const queryCountBeforeGenericForce = order[0] === "observation" ? 3 : 2;
    assert.equal(
      harness.queries.length,
      queryCountBeforeGenericForce,
      `separate queries and runtime 0 -> 1 refresh for ${order.join(" -> ")}`,
    );
    const genericQuery = harness.queries.find(
      (query) => !query.columns.includes("observation_attempt_count"),
    );
    const observationQuery = harness.queries.find(
      (query) => query.columns.includes("observation_attempt_count"),
    );
    assert.ok(genericQuery, `generic projection for ${order.join(" -> ")}`);
    assert.ok(observationQuery, `observation projection for ${order.join(" -> ")}`);
    const observationProbeCallsBeforeGenericForce = order[0] === "observation" ? 2 : 1;
    assert.equal(observationProbeCalls, observationProbeCallsBeforeGenericForce);
    assert.deepEqual(new Set(measures.map((measure) => measure.name)), new Set([
      "registration:track-summary:generic",
      "registration:track-summary:observation",
    ]));

    await invoke("generic", true);
    assert.equal(
      observationProbeCalls,
      observationProbeCallsBeforeGenericForce,
      "generic force advances only the generic epoch",
    );
    await invoke("observation");
    assert.equal(
      harness.queries.length,
      queryCountBeforeGenericForce + 1,
      "observation cache survives a generic force refresh",
    );
  }
});

function initialWorkflowCreateInput() {
  return {
    studentName: "합성인물02",
    schoolGrade: "고1",
    schoolName: "중앙고",
    parentPhone: REGISTRATION_SYNTHETIC_PHONES.parent,
    studentPhone: "",
    campus: "본관",
    inquiryAt: "2026-07-16T01:00:00Z",
    subjects: ["영어"],
    requestNote: "",
    priority: "normal",
    subjectPlans: { 영어: "inquiry" },
    levelTestAppointment: null,
    visitAppointment: null,
    directorOverrides: {},
    requestKey: "runtime-guard-request",
  };
}

test("manual workflow status uses only its dedicated revisioned RPC", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const harness = createClient({
    rpcHandler(name, args) {
      assert.equal(name, "set_registration_workflow_status_v1");
      assert.deepEqual({ ...args }, {
        p_track_id: "track-1",
        p_workflow_status: "payment_in_progress",
        p_expected_workflow_revision: 3,
        p_request_key: "workflow-request",
      });
      return {
        data: {
          trackId: "track-1",
          workflowStatus: "payment_in_progress",
          workflowRevision: 4,
          workflowStatusEnteredAt: "2026-08-01T03:00:00.000Z",
        },
        error: null,
      };
    },
  });
  let invalidations = 0;
  const service = createRegistrationTrackService(harness.client, readyOptions({
    onMutationSuccess: () => { invalidations += 1; },
  }));

  const result = await service.setRegistrationWorkflowStatus({
    trackId: "track-1",
    workflowStatus: "payment_in_progress",
    expectedWorkflowRevision: 3,
    requestKey: "workflow-request",
  });

  assert.equal(result.trackId, "track-1");
  assert.equal(result.workflowStatus, "payment_in_progress");
  assert.equal(result.workflowRevision, 4);
  assert.equal(result.workflowStatusEnteredAt, "2026-08-01T03:00:00.000Z");
  assert.equal(result.enrollmentFinalization, null);
  assert.deepEqual(Array.from(result.sourceEventIds), []);
  assert.equal(invalidations, 1);
});

test("registered workflow preserves completion source receipts without enrollment finalization", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const harness = createClient({
    rpcHandler(name) {
      assert.equal(name, "set_registration_workflow_status_v1");
      return {
        data: {
          trackId: "track-registered",
          workflowStatus: "registered",
          workflowRevision: 2,
          workflowStatusEnteredAt: "2026-08-26T03:00:00.000Z",
          sourceEventIds: ["source-registration", "source-registration"],
          enrollmentFinalization: null,
        },
        error: null,
      };
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());

  const result = await service.setRegistrationWorkflowStatus({
    trackId: "track-registered",
    workflowStatus: "registered",
    expectedWorkflowRevision: 1,
    requestKey: "workflow-register-receipt",
  });

  assert.equal(result.enrollmentFinalization, null);
  assert.deepEqual(Array.from(result.sourceEventIds), ["source-registration"]);
});

test("admission checklist saves one independent item through its dedicated RPC", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const harness = createClient({
    rpcHandler(name, args) {
      assert.equal(name, "set_registration_admission_checklist_item_v1");
      assert.deepEqual({ ...args }, {
        p_task_id: "task-1",
        p_item: "registrationCompleted",
        p_checked: true,
        p_request_key: "checklist-request",
      });
      return {
        data: {
          taskId: "task-1",
          checklist: {
            applicationSent: false,
            makeeduRegistered: false,
            invoiceSent: false,
            paymentConfirmed: false,
            registrationCompleted: true,
          },
        },
        error: null,
      };
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());

  const result = await service.setRegistrationAdmissionChecklistItem({
    taskId: "task-1",
    item: "registrationCompleted",
    checked: true,
    requestKey: "checklist-request",
  });

  assert.deepEqual(JSON.parse(JSON.stringify(result)), {
    taskId: "task-1",
    checklist: {
      applicationSent: false,
      makeeduRegistered: false,
      invoiceSent: false,
      paymentConfirmed: false,
      registrationCompleted: true,
    },
  });
  assert.equal(harness.queries.length, 0);
});

test("registration management notification uses only the explicit v2 producer with one request key", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const harness = createClient({
    rpcHandler(name, args) {
      assert.equal(name, "ensure_registration_workflow_notification_v2");
      assert.deepEqual({ ...args }, {
        p_track_id: "track-1",
        p_workflow_revision: 4,
        p_request_key: "99710000-0000-4000-8000-000000000901",
        p_intent: "send_registration_management_notification",
      });
      return {
        data: { source_event_ids: ["workflow-event", "workflow-event", null] },
        error: null,
      };
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());

  assert.equal("ensureRegistrationCaseCreatedNotificationSourceIds" in service, false);
  assert.deepEqual(
    Array.from(await service.ensureRegistrationWorkflowNotificationSourceIds({
      trackId: "track-1",
      workflowRevision: 4,
      requestKey: "99710000-0000-4000-8000-000000000901",
    })),
    ["workflow-event"],
  );
  assert.equal(harness.queries.length, 0);
});

test("phone consultation save materializes and maps the persisted consultation", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const harness = createClient({
    rpcHandler(name, args) {
      assert.equal(name, "save_registration_phone_consultation_v1");
      assert.deepEqual({ ...args }, {
        p_track_id: "track-phone",
        p_request_key: "phone-request",
      });
      return {
        data: {
          id: "consultation-phone",
          trackId: "track-phone",
          appointmentId: null,
          mode: "phone",
          status: "waiting",
          directorProfileId: "director-1",
          readyAt: "2026-08-03T01:00:00.000Z",
          readySource: "director_resolved",
          completedAt: null,
          outcome: null,
          createdAt: "2026-08-03T01:00:00.000Z",
          updatedAt: "2026-08-03T01:00:00.000Z",
        },
        error: null,
      };
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());

  const consultation = await service.saveRegistrationPhoneConsultation({
    trackId: "track-phone",
    requestKey: "phone-request",
  });

  assert.equal(consultation.id, "consultation-phone");
  assert.equal(consultation.mode, "phone");
  assert.equal(consultation.status, "waiting");
  assert.equal(consultation.readySource, "director_resolved");
});

test("calendar raw loader uses the canonical half-open scheduled query without caching", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const row = {
    appointment_id: "appointment-calendar-1",
    task_id: "task-calendar-1",
    student_name: "합성인물02",
    kind: "level_test",
    scheduled_at: "2026-07-15T10:00:00+09:00",
    place: "본관 201호",
    status: "scheduled",
    notification_revision: 2,
    track_ids: ["track-calendar-english", "track-calendar-math"],
    subjects: ["영어", "수학"],
  };
  const harness = createClient({
    queryHandler(query) {
      assert.equal(query.table, "ops_registration_appointment_calendar");
      return { data: [row], error: null };
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());
  const input = {
    rangeStart: "2026-07-01T00:00:00+09:00",
    rangeEnd: "2026-08-01T00:00:00+09:00",
    observationRuntimeVersion: 1,
  };

  const first = await service.loadRegistrationAppointmentCalendarRows(input);
  const second = await service.loadRegistrationAppointmentCalendarRows(input);

  assert.deepEqual(JSON.parse(JSON.stringify(first)), [row]);
  assert.deepEqual(JSON.parse(JSON.stringify(second)), [row]);
  assert.equal(harness.queries.length, 2, "calendar range results must not use a cross-viewer cache");
  for (const query of harness.queries) {
    assert.equal(
      query.columns,
      "appointment_id,task_id,student_name,kind,scheduled_at,place,status,notification_revision,track_ids,subjects,observation_id,observation_track_id,observation_class_id,observation_class_name,observation_ends_at,observation_teacher_name,observation_classroom_name",
    );
    assert.deepEqual(query.filters, [
      ["gte", "scheduled_at", input.rangeStart],
      ["lt", "scheduled_at", input.rangeEnd],
      ["in", "status", ["scheduled"]],
    ]);
    assert.deepEqual(JSON.parse(JSON.stringify(query.order)), [
      ["scheduled_at", { ascending: true }],
      ["appointment_id", { ascending: true }],
    ]);
  }
});

test("calendar raw loader selects observation snapshots and excludes them at runtime zero", async () => {
  // Production break caught: the direct view DTO omits a bounded snapshot or a
  // disabled runtime sends observation rows to the browser before model gating.
  const { createRegistrationTrackService } = await loadFactory();
  const harness = createClient();
  const service = createRegistrationTrackService(harness.client, readyOptions());
  await service.loadRegistrationAppointmentCalendarRows({
    rangeStart: "2026-08-01T00:00:00+09:00",
    rangeEnd: "2026-09-01T00:00:00+09:00",
    observationRuntimeVersion: 0,
  });

  assert.equal(harness.queries.length, 1);
  assert.equal(
    harness.queries[0].columns,
    "appointment_id,task_id,student_name,kind,scheduled_at,place,status,notification_revision,track_ids,subjects,observation_id,observation_track_id,observation_class_id,observation_class_name,observation_ends_at,observation_teacher_name,observation_classroom_name",
  );
  assert.deepEqual(harness.queries[0].filters, [
    ["neq", "kind", "observation_class"],
    ["gte", "scheduled_at", "2026-08-01T00:00:00+09:00"],
    ["lt", "scheduled_at", "2026-09-01T00:00:00+09:00"],
    ["in", "status", ["scheduled"]],
  ]);
});

test("calendar raw loader normalizes explicit statuses and skips an explicit empty selection", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const harness = createClient();
  const service = createRegistrationTrackService(harness.client, readyOptions());
  const range = {
    rangeStart: "2026-07-01T00:00:00+09:00",
    rangeEnd: "2026-08-01T00:00:00+09:00",
    observationRuntimeVersion: 1,
  };

  await service.loadRegistrationAppointmentCalendarRows({
    ...range,
    statuses: ["canceled", "completed", "canceled"],
  });
  const empty = await service.loadRegistrationAppointmentCalendarRows({ ...range, statuses: [] });

  assert.deepEqual(harness.queries[0].filters.at(-1), ["in", "status", ["completed", "canceled"]]);
  assert.deepEqual(JSON.parse(JSON.stringify(empty)), []);
  assert.equal(harness.queries.length, 1, "an explicit empty status selection must not query PostgREST");
});

test("calendar raw loader rejects invalid ranges and unsupported statuses before querying", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const harness = createClient();
  const service = createRegistrationTrackService(harness.client, readyOptions());

  for (const input of [
    { rangeStart: "invalid", rangeEnd: "2026-08-01T00:00:00+09:00", observationRuntimeVersion: 1 },
    { rangeStart: "2026-08-01T00:00:00+09:00", rangeEnd: "2026-08-01T00:00:00+09:00", observationRuntimeVersion: 1 },
    { rangeStart: "2026-07-01T00:00:00+09:00", rangeEnd: "2026-08-01T00:00:00+09:00", statuses: ["waiting"], observationRuntimeVersion: 1 },
  ]) {
    await assert.rejects(
      Promise.resolve().then(() => service.loadRegistrationAppointmentCalendarRows(input)),
      /registration_calendar_(range|status)_invalid/,
    );
  }
  assert.equal(harness.queries.length, 0);
});

function detailRows(table) {
  if (table === "ops_tasks") {
    return {
      data: {
        id: "task-1",
        title: "합성인물02 등록",
        type: "registration",
        status: "in_progress",
        priority: "normal",
        student_name: "합성인물02",
        campus: "본관",
        subject: "영어, 수학",
        created_at: "2026-07-12T01:00:00Z",
        updated_at: "2026-07-12T02:00:00Z",
        ops_registration_details: {
          task_id: "task-1",
          common_revision: 3,
          pipeline_status: "2. 상담",
          school_grade: "고1",
          school_name: "중앙여고",
          inquiry_at: "2026-07-12T01:00:00Z",
          parent_phone: REGISTRATION_SYNTHETIC_PHONES.parent,
          student_phone: "",
          request_note: "방문 희망",
        },
        ops_task_comments: [{
          id: "comment-1",
          task_id: "task-1",
          author_id: "profile-1",
          body: "확인",
          created_at: "2026-07-12T01:10:00Z",
        }],
        ops_task_attachments: [{
          id: "attachment-1",
          task_id: "task-1",
          file_name: "성적표.pdf",
          file_kind: "pdf",
          drive_file_id: "drive-1",
          drive_link: "https://drive.test/1",
          uploaded_by: "profile-1",
          uploaded_at: "2026-07-12T01:20:00Z",
        }],
      },
      error: null,
    };
  }
  if (table === "ops_registration_subject_tracks") {
    return {
      data: [{
        id: "track-1",
        task_id: "task-1",
        subject: "영어",
        pipeline_status: "consultation_waiting",
        observation_attempt_count: 0,
        director_profile_id: "director-1",
        director_assignment_source: "default",
        director_assignment_rule_key: "english:2026:high1",
        waiting_kind: null,
        level_test_retake_decision: null,
        migration_review_required: false,
        stage_entered_at: "2026-07-12T01:30:00Z",
        phone_ready_at: "2026-07-12T01:00:00Z",
        phone_ready_source: "inquiry",
        director: { id: "director-1", name: "합성인물01" },
        level_tests: [{
          id: "test-1", track_id: "track-1", appointment_id: "appointment-1",
          attempt_number: 1, status: "completed", started_at: "2026-07-13T01:00:00Z",
          completed_at: "2026-07-13T02:00:00Z", material_link: "https://drive.test/test",
        }],
        consultations: [{
          id: "consultation-1", track_id: "track-1", appointment_id: null,
          mode: "phone", status: "waiting", director_profile_id: "director-1",
          ready_at: "2026-07-12T01:00:00Z", ready_source: "level_test_completion",
          completed_at: null, outcome: null,
          created_at: "2026-07-12T01:00:00Z", updated_at: "2026-07-12T02:00:00Z",
        }],
        enrollments: [{
          id: "enrollment-1", track_id: "track-1", student_id: null,
          admission_batch_id: null, class_id: "class-1", textbook_id: null,
          class_start_date: null, class_start_session_key: null,
          class_start_session: null, status: "planned", makeedu_registered: false,
          roster_active: false, roster_released_at: null, roster_release_reason: null,
          roster_release_source_task_id: null, roster_release_kind: null, sort_order: 0,
        }],
      }],
      error: null,
    };
  }
  if (table === "ops_registration_appointments") {
    return { data: [{
      id: "appointment-1",
      task_id: "task-1",
      kind: "visit_consultation",
      scheduled_at: "2026-07-13T01:00:00Z",
      place: "상담실",
      status: "scheduled",
      notification_revision: 2,
      created_at: "2026-07-12T01:00:00Z",
      updated_at: "2026-07-12T02:00:00Z",
    }], count: 1, error: null };
  }
  if (table === "ops_registration_admission_batches") {
    return { data: [{
      id: "batch-1", task_id: "task-1", revision_number: 1, status: "draft",
      invoice_sent_at: null, payment_confirmed_at: null,
      created_at: "2026-07-12T01:00:00Z", updated_at: "2026-07-12T02:00:00Z",
    }], error: null };
  }
  if (table === "ops_task_events") {
    return { data: [
      {
        id: "event-canonical", task_id: "task-1", actor_id: "profile-1",
        event_type: "registration_track_event", field_name: "registration_track:track-1",
        before_value: null,
        after_value: JSON.stringify({
          version: 1, eventType: "consultation_completed", actorId: "profile-1",
          trackId: "track-1", subject: "영어", source: "consultation_waiting",
          destination: "enrollment_decided", reason: null,
          metadata: { consultationId: "consultation-1" },
          occurredAt: "2026-07-12T01:59:00Z",
        }),
        created_at: "2026-07-12T01:59:00Z",
      },
      {
        id: "event-legacy", task_id: "task-1", actor_id: "profile-1",
        event_type: "future_event", field_name: "future", before_value: null,
        after_value: "plain future history", created_at: "2026-07-12T02:00:00Z",
      },
    ], error: null };
  }
  if (table === "ops_registration_messages") {
    return { data: [{
      id: "message-1", status: "failed", claim_active: true,
      template_key: "admission_application", request_key: "message-key",
      updated_at: "2026-07-12T02:00:00Z",
    }], error: null };
  }
  if (table === "ops_registration_level_tests") {
    return { data: [{
      id: "test-1", track_id: "track-1", appointment_id: "appointment-1",
      attempt_number: 1, status: "completed", started_at: "2026-07-13T01:00:00Z",
      completed_at: "2026-07-13T02:00:00Z", material_link: "https://drive.test/test",
    }], error: null };
  }
  if (table === "ops_registration_consultations") {
    return { data: [{
      id: "consultation-1", track_id: "track-1", appointment_id: null,
      mode: "phone", status: "waiting", director_profile_id: "director-1",
      ready_at: "2026-07-12T01:00:00Z", ready_source: "level_test_completion",
      completed_at: null, outcome: null,
      created_at: "2026-07-12T01:00:00Z", updated_at: "2026-07-12T02:00:00Z",
    }], error: null };
  }
  if (table === "ops_registration_enrollments") {
    return { data: [{
      id: "enrollment-1", track_id: "track-1", student_id: null,
      admission_batch_id: null, class_id: "class-1", textbook_id: null,
      class_start_date: null, class_start_session_key: null,
      class_start_session: null, status: "planned", makeedu_registered: false,
      roster_active: false, roster_released_at: null, roster_release_reason: null,
      roster_release_source_task_id: null, roster_release_kind: null, sort_order: 0,
    }], count: 1, error: null };
  }
  throw new Error(`unexpected detail table: ${table}`);
}

const caseDetailObservationSecrets = {
  scheduledAt: "2026-08-14T09:37:00+09:00",
  place: "비공개 청강 교실 907호",
  reason: "보호자 요청: 다른 학생에게 알리지 말 것",
  afterValue: "private-observation-audit-after-value",
};

function toPostgresJsonbText(value) {
  return JSON.stringify(value).replaceAll('\":', '\": ');
}

function detailRowsWithObservationSecrets(query) {
  const result = detailRows(query.table);
  const hasExactFilter = (expected) => query.filters.some((filter) => (
    filter.length === expected.length
    && filter.every((value, index) => value === expected[index])
  ));
  const hidesObservationAppointments = hasExactFilter([
    "neq", "kind", "observation_class",
  ]);
  const usesSharedVisibilityComputedField = hasExactFilter([
    "eq", "registration_task_event_shared_visible", true,
  ]);
  const usesLegacyTextRegex = query.filters.some((filter) => filter[0] === "or");
  if (query.table === "ops_registration_subject_tracks") {
    return {
      ...result,
      data: result.data.map((row) => ({
        ...row,
        workflow_status: "consultation_requested",
        workflow_revision: 4,
        ...inertObservationSummaryRow,
      })),
    };
  }
  if (query.table === "ops_registration_appointments") {
    return {
      ...result,
      data: [
        ...result.data,
        {
          id: "appointment-observation-private",
          task_id: "task-1",
          kind: "observation_class",
          scheduled_at: caseDetailObservationSecrets.scheduledAt,
          place: caseDetailObservationSecrets.place,
          status: "scheduled",
          notification_revision: 7,
          created_at: "2026-08-10T01:00:00Z",
          updated_at: "2026-08-10T02:00:00Z",
        },
        {
          id: "appointment-observation-canceled",
          task_id: "task-1",
          kind: "observation_class",
          scheduled_at: "2026-08-13T08:00:00+09:00",
          place: "취소된 청강 교실",
          status: "canceled",
          notification_revision: 4,
          created_at: "2026-08-09T01:00:00Z",
          updated_at: "2026-08-09T02:00:00Z",
        },
      ].filter((row) => !hidesObservationAppointments || row.kind !== "observation_class"),
    };
  }
  if (query.table === "ops_task_events") {
    return {
      ...result,
      data: [
        ...result.data,
        {
          id: "event-observation-reason-private",
          task_id: "task-1",
          actor_id: "profile-1",
          event_type: "registration_track_event",
          field_name: "registration_observation:track-1",
          before_value: null,
          after_value: toPostgresJsonbText({
            version: 2,
            event_type: "registration_observation_withdrawn",
            actor_profile_id: "profile-1",
            actor_kind: "user",
            system_source: null,
            track_id: "track-1",
            subject: "영어",
            source: "observation_feedback_pending",
            destination: "consultation_completed",
            reason_code: "director_correction",
            metadata: {
              reason: caseDetailObservationSecrets.reason,
              afterValue: caseDetailObservationSecrets.afterValue,
            },
            occurred_at: "2026-08-14T10:00:00+09:00",
          }),
          created_at: "2026-08-14T01:00:00Z",
        },
        {
          id: "event-observation-legacy-private",
          task_id: "task-1",
          actor_id: "profile-1",
          event_type: "registration_observation_audit_payload",
          field_name: "registration_observation:track-1",
          before_value: null,
          after_value: caseDetailObservationSecrets.afterValue,
          created_at: "2026-08-14T01:01:00Z",
        },
        {
          id: "event-observation-v1-private",
          task_id: "task-1",
          actor_id: "profile-1",
          event_type: "registration_track_event",
          field_name: "registration_track:track-1",
          before_value: null,
          after_value: JSON.stringify({
            version: 1,
            eventType: "registration_observation_withdrawn",
            actorId: "profile-1",
            trackId: "track-1",
            subject: "영어",
            source: "observation_feedback_pending",
            destination: "consultation_completed",
            reason: caseDetailObservationSecrets.reason,
            metadata: { afterValue: caseDetailObservationSecrets.afterValue },
            occurredAt: "2026-08-14T10:01:00+09:00",
          }),
          created_at: "2026-08-14T01:01:30Z",
        },
        {
          id: "event-public-v2",
          task_id: "task-1",
          actor_id: "profile-1",
          event_type: "registration_track_event",
          field_name: "registration_track:track-1",
          before_value: null,
          after_value: toPostgresJsonbText({
            version: 2,
            event_type: "registration_consultation_completed",
            actor_profile_id: "profile-1",
            actor_kind: "user",
            system_source: null,
            track_id: "track-1",
            subject: "영어",
            source: "consultation_requested",
            destination: "consultation_completed",
            reason_code: null,
            metadata: {
              consultationId: "consultation-public",
              nestedAudit: {
                version: 2,
                event_type: "registration_observation_reference_only",
              },
            },
            occurred_at: "2026-08-14T10:02:00+09:00",
          }),
          created_at: "2026-08-14T01:02:00Z",
        },
        {
          id: "event-legacy-null",
          task_id: "task-1",
          actor_id: null,
          event_type: "legacy_history_marker",
          field_name: "legacy",
          before_value: null,
          after_value: null,
          created_at: "2026-08-14T01:03:00Z",
        },
        {
          id: "event-non-track-observation-shaped",
          task_id: "task-1",
          actor_id: null,
          event_type: "customer_message_sent",
          field_name: "customer_message",
          before_value: null,
          after_value: toPostgresJsonbText({
            version: 2,
            event_type: "registration_observation_reference_only",
          }),
          created_at: "2026-08-14T01:03:30Z",
        },
        {
          id: "event-outer-whitespace-observation-shaped",
          task_id: "task-1",
          actor_id: null,
          event_type: " registration_observation_reference_only",
          field_name: "legacy_whitespace",
          before_value: null,
          after_value: null,
          created_at: "2026-08-14T01:03:40Z",
        },
        {
          id: "event-inner-whitespace-observation-shaped",
          task_id: "task-1",
          actor_id: null,
          event_type: "registration_track_event",
          field_name: "registration_track:track-1",
          before_value: null,
          after_value: toPostgresJsonbText({
            version: 2,
            event_type: " registration_observation_reference_only",
          }),
          created_at: "2026-08-14T01:03:50Z",
        },
        {
          id: "event-inner-array-observation-shaped",
          task_id: "task-1",
          actor_id: null,
          event_type: "registration_track_event",
          field_name: "registration_track:track-1",
          before_value: null,
          after_value: toPostgresJsonbText({
            version: 2,
            event_type: ["registration_observation_reference_only"],
          }),
          created_at: "2026-08-14T01:03:55Z",
        },
        {
          id: "event-malformed-non-v2",
          task_id: "task-1",
          actor_id: null,
          event_type: "registration_track_event",
          field_name: "registration_track:track-1",
          before_value: null,
          after_value: '{malformed "version": 2 "event_type": "registration_observation_nested"',
          created_at: "2026-08-14T01:04:00Z",
        },
        {
          id: "event-json-non-v2",
          task_id: "task-1",
          actor_id: null,
          event_type: "registration_track_event",
          field_name: "registration_track:track-1",
          before_value: null,
          after_value: toPostgresJsonbText({
            version: 20,
            event_type: "registration_observation_future_shape",
            metadata: { note: "unknown payload version stays legacy" },
          }),
          created_at: "2026-08-14T01:05:00Z",
        },
        {
          id: "event-json-string-version-near-miss",
          task_id: "task-1",
          actor_id: null,
          event_type: "registration_track_event",
          field_name: "registration_track:track-1",
          before_value: null,
          after_value: toPostgresJsonbText({
            version: "2.0",
            event_type: "registration_observation_future_shape",
          }),
          created_at: "2026-08-14T01:06:00Z",
        },
      ].filter((row) => {
        if (usesSharedVisibilityComputedField) {
          return ![
            "event-observation-reason-private",
            "event-observation-legacy-private",
            "event-observation-v1-private",
          ].includes(row.id);
        }
        if (usesLegacyTextRegex) {
          if (row.event_type.startsWith("registration_observation_")) return false;
          const legacyText = String(row.after_value || "");
          if (
            row.event_type === "registration_track_event"
            && legacyText.includes('\"version\": 2')
            && legacyText.includes('\"event_type\": \"registration_observation_')
          ) return false;
        }
        return true;
      }),
    };
  }
  return result;
}

function assertCaseDetailOmitsObservationSecrets(detail) {
  const payload = JSON.stringify(detail);
  const publicV2 = detail.events.find((event) => event.id === "event-public-v2");
  const legacyNull = detail.events.find((event) => event.id === "event-legacy-null");
  const nonTrack = detail.events.find(
    (event) => event.id === "event-non-track-observation-shaped",
  );
  const malformed = detail.events.find((event) => event.id === "event-malformed-non-v2");
  const jsonNonV2 = detail.events.find((event) => event.id === "event-json-non-v2");
  const stringVersionNearMiss = detail.events.find(
    (event) => event.id === "event-json-string-version-near-miss",
  );
  assert.deepEqual({
    appointmentIds: Array.from(detail.appointments, (appointment) => appointment.id),
    eventIds: Array.from(detail.events, (event) => event.id),
    observationAppointmentKinds: Array.from(
      detail.appointments.filter((appointment) => appointment.kind === "observation_class"),
      (appointment) => appointment.kind,
    ),
    observationEventTypes: Array.from(
      detail.events.filter((event) => event.eventType.startsWith("registration_observation_")),
      (event) => event.eventType,
    ),
    preservedEventShapes: {
      publicV2: publicV2 ? {
        eventType: publicV2.eventType,
        metadata: JSON.parse(JSON.stringify(publicV2.metadata)),
      } : null,
      legacyNull: legacyNull ? {
        eventType: legacyNull.eventType,
        legacyText: legacyNull.legacyText,
      } : null,
      nonTrack: nonTrack ? {
        eventType: nonTrack.eventType,
        legacyText: nonTrack.legacyText,
      } : null,
      malformed: malformed ? {
        eventType: malformed.eventType,
        legacyText: malformed.legacyText,
      } : null,
      jsonNonV2: jsonNonV2 ? {
        eventType: jsonNonV2.eventType,
        legacyText: jsonNonV2.legacyText,
      } : null,
      stringVersionNearMiss: stringVersionNearMiss ? {
        eventType: stringVersionNearMiss.eventType,
        legacyText: stringVersionNearMiss.legacyText,
      } : null,
    },
    exposedSecrets: {
      scheduledAt: payload.includes(caseDetailObservationSecrets.scheduledAt),
      place: payload.includes(caseDetailObservationSecrets.place),
      reason: payload.includes(caseDetailObservationSecrets.reason),
      afterValue: payload.includes(caseDetailObservationSecrets.afterValue),
    },
  }, {
    appointmentIds: ["appointment-1"],
    eventIds: [
      "event-canonical",
      "event-legacy",
      "event-public-v2",
      "event-legacy-null",
      "event-non-track-observation-shaped",
      "event-outer-whitespace-observation-shaped",
      "event-inner-whitespace-observation-shaped",
      "event-inner-array-observation-shaped",
      "event-malformed-non-v2",
      "event-json-non-v2",
      "event-json-string-version-near-miss",
    ],
    observationAppointmentKinds: [],
    observationEventTypes: [],
    preservedEventShapes: {
      publicV2: {
        eventType: "registration_consultation_completed",
        metadata: {
          consultationId: "consultation-public",
          nestedAudit: {
            version: 2,
            event_type: "registration_observation_reference_only",
          },
        },
      },
      legacyNull: {
        eventType: "legacy_history_marker",
        legacyText: null,
      },
      nonTrack: {
        eventType: "customer_message_sent",
        legacyText: toPostgresJsonbText({
          version: 2,
          event_type: "registration_observation_reference_only",
        }),
      },
      malformed: {
        eventType: "registration_track_event",
        legacyText: '{malformed "version": 2 "event_type": "registration_observation_nested"',
      },
      jsonNonV2: {
        eventType: "registration_track_event",
        legacyText: toPostgresJsonbText({
          version: 20,
          event_type: "registration_observation_future_shape",
          metadata: { note: "unknown payload version stays legacy" },
        }),
      },
      stringVersionNearMiss: {
        eventType: "registration_track_event",
        legacyText: toPostgresJsonbText({
          version: "2.0",
          event_type: "registration_observation_future_shape",
        }),
      },
    },
    exposedSecrets: {
      scheduledAt: false,
      place: false,
      reason: false,
      afterValue: false,
    },
  });
}

function assertCaseDetailUsesServerPrivacyFilters(harness) {
  const hasQueryFilter = (query, method, column, expectedValue) => query.filters.some((filter) => (
    filter[0] === method
    && filter[1] === column
    && JSON.stringify(filter[2]) === JSON.stringify(expectedValue)
  ));
  const appointmentQueries = harness.queries.filter(
    (query) => query.table === "ops_registration_appointments",
  );
  const scheduledAppointmentQuery = appointmentQueries.find((query) => (
    hasQueryFilter(query, "in", "status", ["scheduled"])
  ));
  const appointmentHistoryQuery = appointmentQueries.find((query) => (
    hasQueryFilter(query, "in", "status", ["completed", "canceled"])
  ));
  const eventQuery = harness.queries.find((query) => query.table === "ops_task_events");
  assert.deepEqual(JSON.parse(JSON.stringify({
    scheduledAppointmentFilters: scheduledAppointmentQuery?.filters,
    appointmentHistoryFilters: appointmentHistoryQuery?.filters,
    eventFilters: eventQuery.filters,
  })), {
    scheduledAppointmentFilters: [
      ["eq", "task_id", "task-1"],
      ["neq", "kind", "observation_class"],
      ["in", "status", ["scheduled"]],
    ],
    appointmentHistoryFilters: [
      ["eq", "task_id", "task-1"],
      ["neq", "kind", "observation_class"],
      ["in", "status", ["completed", "canceled"]],
    ],
    eventFilters: [
      ["eq", "task_id", "task-1"],
      ["eq", "registration_task_event_shared_visible", true],
      ["gte", "id", "00000000-0000-0000-0000-000000000000"],
    ],
  });
}

test("track summary loader uses the exact safe projection and skips profile lookup without directors", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const harness = createClient({
    queryHandler(query) {
      assert.equal(query.table, "ops_registration_subject_track_summaries");
      return { data: [{
        id: "track-1", task_id: "task-1", subject: "영어",
        pipeline_status: "visit_consultation_scheduled", director_profile_id: null,
        workflow_status: "observation_feedback_pending",
        observation_return_workflow_status: "consultation_completed",
        director_assignment_source: "", director_assignment_rule_key: "",
        waiting_kind: null, level_test_retake_decision: null,
        migration_review_required: false, stage_entered_at: "2026-07-12T01:00:00Z",
        phone_ready_at: null, phone_ready_source: null,
        level_test_scheduled_at: "2026-07-12T05:00:00Z", level_test_place: "본관",
        visit_scheduled_at: "2026-07-13T01:00:00Z", visit_place: "상담실",
        enrollment_detail_rows: [{
          classId: "class-1", textbookId: null, classStartDate: "2026-08-10",
          classStartSessionKey: null, classStartLessonSessionId: null,
          classStartSession: "청강 회차",
          classStartSourceObservationId: "75000000-0000-4000-8000-000000000001",
          sortOrder: 0,
        }],
        observation_attempt_count: 2,
        observation_current_id: "10000000-0000-4000-8000-000000000003",
        observation_current_status: "scheduled",
        observation_current_appointment_id: "10000000-0000-4000-8000-000000000004",
        observation_nearest_scheduled_at: "2026-08-12T09:00:00.000Z",
        observation_nearest_place: "본관",
        observation_notification_revision: 3,
        observation_revision: 4,
        observation_feedback_revision: 1,
        updated_at: "2026-07-12T02:00:00Z",
      }], error: null };
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());

  const result = await service.loadTrackSummaries(["task-1"], "viewer-1");

  assert.equal(result.mode, "ready");
  const { enrollmentDetailRows, ...track } = result.tracks[0];
  assert.deepEqual({ ...track }, {
    id: "track-1", taskId: "task-1", subject: "영어",
    status: "visit_consultation_scheduled", workflowStatus: "observation_feedback_pending",
    workflowRevision: 1, workflowStatusEnteredAt: "", observationReturnWorkflowStatus: "consultation_completed", legacy: false, directorProfileId: null,
    directorName: "", directorAssignmentSource: "", directorAssignmentRuleKey: "",
    waitingKind: "", waitingDetailKind: "", waitingDetailClassId: null, waitingDetailRetakeDecision: "", levelTestRetakeDecision: "", migrationReviewRequired: false,
    stageEnteredAt: "2026-07-12T01:00:00Z",
    phoneReadyAt: null, phoneReadySource: null,
    levelTestScheduledAt: "2026-07-12T05:00:00Z", levelTestPlace: "본관",
    visitScheduledAt: "2026-07-13T01:00:00Z", visitPlace: "상담실",
    observationAttemptCount: 2,
    observationCurrentId: "10000000-0000-4000-8000-000000000003",
    observationCurrentStatus: "scheduled",
    observationCurrentAppointmentId: "10000000-0000-4000-8000-000000000004",
    observationNearestScheduledAt: "2026-08-12T09:00:00.000Z",
    observationNearestPlace: "본관",
    observationNotificationRevision: 3,
    observationRevision: 4,
    observationFeedbackRevision: 1,
    observationSummaryVisible: true,
  });
  assert.deepEqual(JSON.parse(JSON.stringify(enrollmentDetailRows)), [{
      classId: "class-1", textbookId: null, textbookIds: [], classStartDate: "2026-08-10",
      classStartSessionKey: null, classStartLessonSessionId: null,
      classStartSession: "청강 회차",
      classStartSourceObservationId: "75000000-0000-4000-8000-000000000001",
      sortOrder: 0,
  }]);
  assert.equal(harness.queries.length, 1);
  assert.equal(harness.queries[0].columns,
    "id,task_id,subject,pipeline_status,workflow_status,workflow_revision,workflow_status_entered_at,director_profile_id,director_assignment_source,director_assignment_rule_key,waiting_kind,waiting_detail_kind,waiting_detail_class_id,waiting_detail_retake_decision,level_test_retake_decision,migration_review_required,stage_entered_at,phone_ready_at,phone_ready_source,updated_at,level_test_scheduled_at,level_test_place,visit_scheduled_at,visit_place,enrollment_detail_rows,director:profiles!ops_registration_subject_tracks_director_profile_id_fkey(id,name),observation_return_workflow_status,observation_attempt_count,observation_current_id,observation_current_status,observation_current_appointment_id,observation_nearest_scheduled_at,observation_nearest_place,observation_notification_revision,observation_revision,observation_feedback_revision");
  assert.deepEqual(harness.queries[0].filters, [["in", "task_id", ["task-1"]]]);
  assert.doesNotMatch(harness.queries[0].columns, /schedule_plan|textbook|student_ids|waitlist_ids/);
  assert.doesNotMatch(harness.queries[0].columns, /consultations|appointments|\*/);
});

test("an exact all-null observation summary is concealed while partial null remains fail-closed", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  let partial = false;
  const harness = createClient({
    queryHandler: () => ({ data: [{
      id: "track-1", task_id: "task-1", subject: "영어",
      pipeline_status: "consultation_waiting",
      workflow_status: "observation_requested",
      observation_attempt_count: null,
      observation_current_id: partial ? "observation-without-count" : null,
      observation_current_status: null,
      observation_current_appointment_id: null,
      observation_nearest_scheduled_at: null,
      observation_nearest_place: null,
      observation_notification_revision: null,
      observation_revision: null,
      observation_feedback_revision: null,
    }], error: null }),
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());

  const concealed = await service.loadTrackSummaries(["task-1"], "viewer-1", { force: true });
  assert.equal(concealed.tracks[0].observationSummaryVisible, false);
  assert.deepEqual(
    Object.fromEntries(Object.keys(EMPTY_REGISTRATION_OBSERVATION_SUMMARY).map((key) => [key, concealed.tracks[0][key]])),
    EMPTY_REGISTRATION_OBSERVATION_SUMMARY,
  );

  partial = true;
  await assert.rejects(
    service.loadTrackSummaries(["task-1"], "viewer-1", { force: true }),
    /registration_observation_summary_invalid/,
  );
});

test("generic summary reads fail closed for historical observation feedback states", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const harness = createClient({
    queryHandler: () => ({ data: [{
      id: "track-1",
      task_id: "task-1",
      subject: "영어",
      pipeline_status: "visit_consultation_scheduled",
      workflow_status: "observation_feedback_pending",
      ...inertObservationSummaryRow,
    }], error: null }),
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());

  await assert.rejects(
    service.loadLegacyCompatibleTrackSummaries(["task-1"], "viewer-1"),
    /registration_observation_ui_not_ready/,
  );
});

test("track summary loader falls back to the pre-intake projection when only phone readiness columns are missing", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const missingPhoneReadinessColumn = {
    code: "42703",
    message: "column ops_registration_subject_track_summaries.phone_ready_at does not exist",
  };
  let invalidations = 0;
  const harness = createClient({
    queryHandler(query) {
      assert.equal(query.table, "ops_registration_subject_track_summaries");
      if (query.columns.includes("phone_ready_at")) {
        return { data: null, error: missingPhoneReadinessColumn };
      }
      return { data: [{
        id: "track-1", task_id: "task-1", subject: "영어",
        pipeline_status: "inquiry", director_profile_id: null,
        director_assignment_source: "", director_assignment_rule_key: "",
        waiting_kind: null, level_test_retake_decision: null,
        migration_review_required: false, stage_entered_at: "2026-07-12T01:00:00Z",
        updated_at: "2026-07-12T02:00:00Z",
        visit_scheduled_at: null, visit_place: null,
      }], error: null };
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions({
    probeObservationRuntime: async () => ({ available: false, runtimeVersion: 0 }),
    invalidateRuntimeAfterReadyFailure(error) {
      invalidations += 1;
      const integrity = new Error("integrity");
      integrity.code = "REGISTRATION_RUNTIME_INTEGRITY_ERROR";
      integrity.cause = error;
      throw integrity;
    },
  }));

  const result = await service.loadTrackSummaries(["task-1"], "viewer-1");

  assert.equal(result.mode, "ready");
  assert.equal(result.tracks.length, 1);
  assert.equal(result.tracks[0].id, "track-1");
  assert.equal(result.tracks[0].phoneReadyAt, null);
  assert.equal(result.tracks[0].phoneReadySource, null);
  assert.equal(invalidations, 0);
  assert.equal(harness.queries.length, 2);
  assert.match(harness.queries[0].columns, /phone_ready_at,phone_ready_source/);
  assert.doesNotMatch(harness.queries[1].columns, /phone_ready_at|phone_ready_source/);
  assert.deepEqual(harness.queries[1].filters, [["in", "task_id", ["task-1"]]]);
});

test("runtime-ready observation columns fail visibly instead of using an old projection", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const missingObservationColumn = {
    code: "42703",
    message: "column ops_registration_subject_track_summaries.observation_attempt_count does not exist",
  };
  let invalidations = 0;
  const harness = createClient({
    queryHandler: () => ({ data: null, error: missingObservationColumn }),
  });
  const service = createRegistrationTrackService(harness.client, readyOptions({
    invalidateRuntimeAfterReadyFailure(error) {
      invalidations += 1;
      const integrity = new Error("integrity");
      integrity.code = "REGISTRATION_RUNTIME_INTEGRITY_ERROR";
      integrity.cause = error;
      throw integrity;
    },
  }));

  await assert.rejects(
    service.loadTrackSummaries(["task-1"], "viewer-1"),
    (error) => error.code === "REGISTRATION_RUNTIME_INTEGRITY_ERROR"
      && error.cause === missingObservationColumn,
  );
  assert.equal(invalidations, 1);
  assert.equal(harness.queries.length, 1);
  assert.match(harness.queries[0].columns, /observation_attempt_count/);
});

test("runtime-ready summary rows cannot omit the observation scalar payload", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const harness = createClient({
    queryHandler: () => ({ data: [{
      id: "track-1",
      task_id: "task-1",
      subject: "영어",
      pipeline_status: "inquiry",
      workflow_status: "observation_requested",
    }], error: null }),
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());

  await assert.rejects(
    service.loadTrackSummaries(["task-1"], "viewer-1"),
    /registration_observation_summary_invalid/,
  );
  assert.equal(harness.queries.length, 1);
  assert.match(harness.queries[0].columns, /observation_attempt_count/);
});

test("track summary loader does not fall back for an unrelated missing summary column", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const unrelatedMissingColumn = {
    code: "42703",
    message: "column ops_registration_subject_track_summaries.visit_place does not exist",
  };
  let invalidations = 0;
  const harness = createClient({
    queryHandler: () => ({ data: null, error: unrelatedMissingColumn }),
  });
  const service = createRegistrationTrackService(harness.client, readyOptions({
    invalidateRuntimeAfterReadyFailure(error) {
      invalidations += 1;
      const integrity = new Error("integrity");
      integrity.code = "REGISTRATION_RUNTIME_INTEGRITY_ERROR";
      integrity.cause = error;
      throw integrity;
    },
  }));

  await assert.rejects(
    service.loadTrackSummaries(["task-1"], "viewer-1"),
    (error) => error.code === "REGISTRATION_RUNTIME_INTEGRITY_ERROR" && error.cause === unrelatedMissingColumn,
  );
  assert.equal(invalidations, 1);
  assert.equal(harness.queries.length, 1);
});

test("track summary loader embeds director names without a profile lookup waterfall", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const harness = createClient({
    queryHandler(query) {
      if (query.table === "profiles") {
        return { data: [{ id: "director-1", name: "합성인물01" }], error: null };
      }
      const embedsDirector = query.columns.includes(
        "director:profiles!ops_registration_subject_tracks_director_profile_id_fkey(id,name)",
      );
      return { data: ["track-1", "track-2"].map((id) => ({
        id, task_id: "task-1", subject: id === "track-1" ? "영어" : "수학",
        pipeline_status: "inquiry", director_profile_id: "director-1",
        director: embedsDirector ? { id: "director-1", name: "합성인물01" } : null,
        director_assignment_source: "default", director_assignment_rule_key: "rule",
        waiting_kind: null, level_test_retake_decision: null,
        migration_review_required: false, stage_entered_at: "2026-07-12T01:00:00Z",
        ...inertObservationSummaryRow,
      })), error: null };
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());

  const result = await service.loadTrackSummaries(["task-1"], "viewer-1");

  assert.deepEqual(result.tracks.map((track) => track.directorName), ["합성인물01", "합성인물01"]);
  assert.equal(harness.queries.length, 1);
  assert.match(
    harness.queries[0].columns,
    /director:profiles!ops_registration_subject_tracks_director_profile_id_fkey\(id,name\)/,
  );
});

test("workspace track summary loader reads all visible tracks without waiting for parent task ids", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const harness = createClient({
    queryHandler(query) {
      assert.equal(query.table, "ops_registration_subject_track_summaries");
      return { data: [{
        id: "track-1", task_id: "task-1", subject: "영어",
        pipeline_status: "inquiry", director_profile_id: null,
        director_assignment_source: "", director_assignment_rule_key: "",
        waiting_kind: null, level_test_retake_decision: null,
        migration_review_required: false, stage_entered_at: "2026-07-12T01:00:00Z",
        phone_ready_at: null, phone_ready_source: null,
        updated_at: "2026-07-12T01:00:00Z",
        visit_scheduled_at: null, visit_place: null,
        ...inertObservationSummaryRow,
      }], error: null };
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());

  assert.equal(typeof service.loadWorkspaceTrackSummaries, "function");
  const result = await service.loadWorkspaceTrackSummaries("viewer-1", { force: true });

  assert.deepEqual(result.tracks.map((track) => track.id), ["track-1"]);
  assert.equal(harness.queries.length, 1);
  assert.deepEqual(harness.queries[0].filters, []);
});

test("workspace track summary read overlaps a delayed runtime readiness check", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const runtimeGate = deferred();
  const harness = createClient({
    queryHandler(query) {
      assert.equal(query.table, "ops_registration_subject_track_summaries");
      return { data: [{
        id: "track-1", task_id: "task-1", subject: "영어",
        pipeline_status: "inquiry", director_profile_id: null,
        director_assignment_source: "", director_assignment_rule_key: "",
        waiting_kind: null, level_test_retake_decision: null,
        migration_review_required: false, stage_entered_at: "2026-07-12T01:00:00Z",
        phone_ready_at: null, phone_ready_source: null,
        updated_at: "2026-07-12T01:00:00Z",
        visit_scheduled_at: null, visit_place: null,
        ...inertObservationSummaryRow,
      }], error: null };
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions({
    probeRuntime: () => runtimeGate.promise,
  }));

  const pending = service.loadWorkspaceTrackSummaries("viewer-1", { force: true });
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(harness.queries.length, 1);
  assert.deepEqual(harness.queries[0].filters, []);

  runtimeGate.resolve({ mode: "ready", version: 1 });
  const result = await pending;
  assert.deepEqual(result.tracks.map((track) => track.id), ["track-1"]);
});

test("legacy and maintenance are explicit and legacy summaries remain per subject", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  for (const state of [
    { mode: "legacy", version: 0 },
    { mode: "maintenance", version: 0 },
  ]) {
    const harness = createClient();
    const service = createRegistrationTrackService(harness.client, readyOptions({
      probeRuntime: async () => state,
    }));
    const result = await service.loadTrackSummaries(["task-1"], "viewer-1");
    assert.deepEqual({ mode: result.mode, tracks: [...result.tracks] }, { mode: state.mode, tracks: [] });
    assert.equal(harness.queries.length, 0);
  }

  const service = createRegistrationTrackService(createClient().client, readyOptions());
  const legacy = service.createLegacyTrackSummaries([{
    taskId: "task-1", subjects: ["영어", "수학"], status: "waiting",
    directorName: "합성인물01", stageEnteredAt: "2026-07-12T01:00:00Z",
  }]);
  assert.deepEqual(legacy.map((track) => [
    track.subject, track.legacy, track.phoneReadyAt, track.phoneReadySource,
  ]), [
    ["영어", true, null, null], ["수학", true, null, null],
  ]);
});

test("a missing child relation after ready invalidates and throws integrity instead of legacy fallback", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const missing = { code: "PGRST205", message: "relation disappeared" };
  let invalidations = 0;
  const harness = createClient({ queryHandler: () => ({ data: null, error: missing }) });
  const service = createRegistrationTrackService(harness.client, readyOptions({
    invalidateRuntimeAfterReadyFailure(error) {
      invalidations += 1;
      const integrity = new Error("integrity");
      integrity.code = "REGISTRATION_RUNTIME_INTEGRITY_ERROR";
      integrity.cause = error;
      throw integrity;
    },
  }));

  await assert.rejects(
    service.loadTrackSummaries(["task-1"], "viewer-1"),
    (error) => error.code === "REGISTRATION_RUNTIME_INTEGRITY_ERROR" && error.cause === missing,
  );
  assert.equal(invalidations, 1);
});

test("case detail reads overlap a delayed runtime readiness check", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const runtimeGate = deferred();
  const harness = createClient({
    queryHandler(query) {
      return detailRows(query.table);
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions({
    probeRuntime: () => runtimeGate.promise,
  }));

  const pending = service.loadCaseDetail("task-1", "viewer-1", { force: true });
  await Promise.resolve();

  try {
    assert.equal(harness.queries.length, 7);
    assert.deepEqual(harness.queries.map((query) => query.table).sort(), [
      "ops_registration_admission_batches",
      "ops_registration_appointments",
      "ops_registration_appointments",
      "ops_registration_messages",
      "ops_registration_subject_tracks",
      "ops_task_events",
      "ops_tasks",
    ]);
  } finally {
    runtimeGate.resolve({ mode: "ready", version: 1 });
  }

  const detail = await pending;
  assert.equal(detail.task.id, "task-1");
  assert.deepEqual(detail.tracks.map((track) => track.id), ["track-1"]);
});

test("reminder summary is merged into the matching registration appointment", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const harness = createClient({
    queryHandler(query) {
      return detailRows(query.table);
    },
    rpcHandler(name, args) {
      assert.equal(name, "get_registration_customer_reminder_summaries_v1");
      assert.deepEqual({ ...args }, { p_task_id: "task-1" });
      return {
        data: [{
          appointment_id: "appointment-1",
          state: "scheduled",
          scheduled_for: "2026-07-13T01:00:00.000Z",
          sent_at: null,
          updated_at: "2026-07-12T02:00:00.000Z",
        }],
        error: null,
      };
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());

  const detail = await service.loadCaseDetail("task-1", "viewer-1", { force: true });

  assert.equal(harness.rpcCalls.length, 1);
  assert.deepEqual({ ...detail.appointments[0].customerReminder }, {
    state: "scheduled",
    scheduledFor: "2026-07-13T01:00:00.000Z",
    sentAt: null,
    updatedAt: "2026-07-12T02:00:00.000Z",
  });
});

test("case detail excludes observation rows at the server query boundary", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const harness = createClient({
    queryHandler(query) {
      return detailRowsWithObservationSecrets(query);
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());

  await service.loadCaseDetail("task-1", "viewer-1");

  assertCaseDetailUsesServerPrivacyFilters(harness);
});

test("case detail bounds the active subject-track read and disables automatic retries", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const harness = createClient({
    queryHandler(query) {
      return detailRows(query.table);
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());

  await service.loadCaseDetail("task-1", "viewer-1");

  const tracks = harness.queries.find(
    (query) => query.table === "ops_registration_subject_tracks",
  );
  assert.ok(tracks);
  assert.deepEqual(tracks.filters, [
    ["eq", "task_id", "task-1"],
    ["is", "archived_at", null],
    ["in", "active_level_tests.status", ["scheduled", "in_progress"]],
    ["in", "level_test_history.status", ["completed", "absent", "canceled"]],
    ["in", "active_consultations.status", ["waiting", "scheduled"]],
    ["in", "consultation_history.status", ["completed", "canceled"]],
  ]);
  assert.equal(tracks.columns.includes("*"), false);
  assert.match(
    tracks.columns,
    /active_level_tests:ops_registration_level_tests\(id,track_id,appointment_id,attempt_number,status,started_at,completed_at,material_link,result_write_revision:result_write_revision::text,level_stage_v2_revision\)/,
  );
  assert.match(
    tracks.columns,
    /level_test_history:ops_registration_level_tests\(id,track_id,appointment_id,attempt_number,status,started_at,completed_at,material_link,result_write_revision:result_write_revision::text,level_stage_v2_revision\)/,
  );
  assert.match(
    tracks.columns,
    /active_consultations:ops_registration_consultations\(id,track_id,appointment_id,mode,status,director_profile_id,ready_at,ready_source,completed_at,outcome,note,created_at,updated_at\)/,
  );
  assert.match(
    tracks.columns,
    /consultation_history:ops_registration_consultations\(id,track_id,appointment_id,mode,status,director_profile_id,ready_at,ready_source,completed_at,outcome,note,created_at,updated_at\)/,
  );
  assert.doesNotMatch(tracks.columns, /enrollments:ops_registration_enrollments/);
  assert.deepEqual(JSON.parse(JSON.stringify(tracks.order.filter(
    ([, options]) => !options?.referencedTable,
  ))), [
    ["subject", { ascending: true }],
    ["id", { ascending: true }],
  ]);
  assert.equal(tracks.limit, 30);
  assert.ok(tracks.signal instanceof AbortSignal);
  assert.equal(tracks.retryEnabled, false);
});

test("case detail keeps a scheduled appointment outside the terminal history window", async () => {
  // Production break caught: a scheduled appointment must not disappear just
  // because 30 newer completed/canceled rows occupy the bounded history page.
  const { createRegistrationTrackService } = await loadFactory();
  const scheduled = {
    id: "appointment-current", task_id: "task-1", kind: "level_test",
    scheduled_at: "2026-08-10T01:00:00Z", place: "본관", status: "scheduled",
    notification_revision: 7, created_at: "2026-07-01T01:00:00Z", updated_at: "2026-07-01T01:00:00Z",
  };
  const terminal = {
    ...scheduled,
    id: "appointment-terminal",
    status: "completed",
    scheduled_at: "2026-07-10T01:00:00Z",
    updated_at: "2026-08-01T01:00:00Z",
  };
  const hasFilter = (query, method, column, value) => query.filters.some((filter) => (
    filter[0] === method && filter[1] === column && JSON.stringify(filter[2]) === JSON.stringify(value)
  ));
  const harness = createClient({
    queryHandler(query) {
      if (query.table !== "ops_registration_appointments") return detailRows(query.table);
      if (hasFilter(query, "in", "status", ["scheduled"])) {
        return { data: [scheduled], count: 1, error: null };
      }
      if (hasFilter(query, "in", "status", ["completed", "canceled"])) {
        return { data: [terminal, { ...scheduled, status: "canceled" }], error: null };
      }
      return { data: [terminal], error: null };
    },
    rpcHandler(name) {
      assert.equal(name, "get_registration_customer_reminder_summaries_v1");
      return {
        data: [scheduled, terminal].map((appointment) => ({
          appointment_id: appointment.id,
          state: appointment.status === "scheduled" ? "scheduled" : "canceled",
          scheduled_for: appointment.status === "scheduled" ? "2026-08-09T01:00:00.000Z" : null,
          sent_at: null,
          updated_at: appointment.updated_at,
        })),
        error: null,
      };
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());

  const detail = await service.loadCaseDetail("task-1", "viewer-1");

  assert.deepEqual(Array.from(detail.appointments, (appointment) => appointment.id), [
    scheduled.id,
    terminal.id,
  ]);
  const appointmentQueries = harness.queries.filter(
    (query) => query.table === "ops_registration_appointments",
  );
  assert.equal(appointmentQueries.length, 2);
  const currentQuery = appointmentQueries.find((query) => (
    hasFilter(query, "in", "status", ["scheduled"])
  ));
  const historyQuery = appointmentQueries.find((query) => (
    hasFilter(query, "in", "status", ["completed", "canceled"])
  ));
  assert.deepEqual(JSON.parse(JSON.stringify(currentQuery?.options)), { count: "exact" });
  assert.deepEqual(JSON.parse(JSON.stringify(currentQuery?.order)), [
    ["scheduled_at", { ascending: true }],
    ["id", { ascending: true }],
  ]);
  assert.equal(currentQuery?.limit, 30);
  assert.equal(currentQuery?.retryEnabled, false);
  assert.ok(currentQuery?.signal instanceof AbortSignal);
  assert.deepEqual(JSON.parse(JSON.stringify(historyQuery?.order)), [
    ["updated_at", { ascending: false }],
    ["id", { ascending: false }],
  ]);
  assert.equal(historyQuery?.limit, 30);
  assert.equal(historyQuery?.retryEnabled, false);
  assert.ok(historyQuery?.signal instanceof AbortSignal);
});

test("case detail preserves factual editing and marks more than 30 scheduled appointments as overflow", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const harness = createClient({
    queryHandler(query) {
      if (query.table !== "ops_registration_appointments") return detailRows(query.table);
      const current = query.filters.some((filter) => (
        filter[0] === "in" && filter[1] === "status" && JSON.stringify(filter[2]) === '["scheduled"]'
      ));
      if (!current) return { data: [], error: null };
      return {
        data: Array.from({ length: 30 }, (_, index) => ({
          id: `appointment-current-${index}`,
          task_id: "task-1",
          kind: "level_test",
          scheduled_at: "2026-08-10T01:00:00Z",
          place: "본관",
          status: "scheduled",
          notification_revision: 1,
          created_at: "2026-07-01T01:00:00Z",
          updated_at: "2026-07-01T01:00:00Z",
        })),
        count: 31,
        error: null,
      };
    },
    rpcHandler(name) {
      assert.equal(name, "get_registration_customer_reminder_summaries_v1");
      return {
        data: Array.from({ length: 30 }, (_, index) => ({
          appointment_id: `appointment-current-${index}`,
          state: "scheduled",
          scheduled_for: "2026-08-10T01:00:00Z",
          sent_at: null,
          updated_at: "2026-07-01T01:00:00Z",
        })),
        error: null,
      };
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());

  const detail = await service.loadCaseDetail("task-1", "viewer-1");

  assert.equal(detail.appointments.length, 30);
  assert.deepEqual(JSON.parse(JSON.stringify(detail.collectionWindows.scheduledAppointments)), {
    loadedCount: 30,
    totalCount: 31,
    overflow: true,
  });
});

test("case detail reads recent batches once and keeps the one open admission batch outside terminal history", async t => {
  const { createRegistrationTrackService } = await loadFactory();
  const batch = (revision, status) => ({
    ...detailRows("ops_registration_admission_batches").data[0],
    id: "batch-" + revision, revision_number: revision, status,
  });
  const active = ["draft", "invoiced", "paid"];
  const history = ["completed", "canceled"];
  const cases = [
    [0, 0], [1, 0], [1, 1], [5, 1], [29, 1], [30, 0], [30, 1], [31, 1],
    [31, 2], [31, 31], [41, 1], [41, 2], [41, 12], [41, 41], [41, 0],
  ];
  for (const [count, revision] of cases) {
    await t.test("rows " + count + ", open revision " + revision, async () => {
      const data = Array.from({ length: count }, (_, i) => batch(count - i,
        count - i === revision ? active[count % 3] : history[i % 2]));
      const open = data.filter(row => active.includes(row.status));
      const terminal = data.filter(row => history.includes(row.status)).slice(0, 30);
      const harness = createClient({
        queryHandler(query) {
          if (query.table !== "ops_registration_admission_batches") return detailRows(query.table);
          const [, , statuses] = query.filters.find(([op]) => op === "in");
          const [, , before] = query.filters.find(([op]) => op === "lt") || [];
          return { data: data.filter(row => statuses.includes(row.status)
            && (before == null || row.revision_number < before)).slice(0, query.limit), error: null };
        },
      });
      const service = createRegistrationTrackService(harness.client, readyOptions());
      const detail = await service.loadCaseDetail("task-1", "viewer-1");
      assert.deepEqual(Array.from(detail.admissionBatches, row => [row.id, row.status, row.revisionNumber]),
        [...open, ...terminal].map(row => [row.id, row.status, row.revision_number]));
      const reads = harness.queries.filter(query => query.table === "ops_registration_admission_batches");
      assert.equal(reads.length, count < 30 ? 1 : 2);
      const hasOpen = data.slice(0, 30).some(row => active.includes(row.status));
      for (const [index, query] of reads.entries()) {
        assert.equal(query.columns, "id,task_id,revision_number,status,invoice_sent_at,payment_confirmed_at,created_at,updated_at");
        assert.equal(query.options?.count, undefined);
        assert.equal(query.limit, index === 0 ? 30 : 1);
        assert.equal(query.retryEnabled, false);
        assert.ok(query.signal instanceof AbortSignal);
        assert.equal(query.signal.aborted, false);
        assert.deepEqual(structuredClone(query.order), [
          ["revision_number", { ascending: false }], ["id", { ascending: false }],
        ]);
        const statuses = index === 0 ? [...active, ...history] : hasOpen ? history : active;
        assert.deepEqual(structuredClone(query.filters), [
          ["eq", "task_id", "task-1"],
          ["in", "status", statuses],
          ...(index ? [["lt", "revision_number", count - 29]] : []),
        ]);
      }
    });
  }
});

test("an invalid or failed admission page never makes an invoice appear absent or enters the detail cache", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const open = detailRows("ops_registration_admission_batches").data[0];
  const history = Array.from({ length: 30 }, (_, i) => ({
    ...open, id: "old-" + i, revision_number: 31 - i, status: "completed",
  }));
  const wrong = { ...open, task_id: "task-2" };
  for (const [initial, tail] of [
    [undefined], [null], [{}], [[null]], [[wrong]], [[{ ...open, status: "future" }]],
    [[{ ...open, revision_number: 0 }]], [[{ ...open, id: "" }]], [[...history, open]],
    [[{ ...open, id: "second", revision_number: 2 }, open]], [[history[0], history[0]]],
    [[history[1], history[0]]], [history, [wrong]], [history, [history[0]]], [history, [open, open]],
    [history, null], [history, "error"], [[...history.slice(0, 29), open], [history[29]]],
  ]) {
    let retry = false, attempts = 0;
    const harness = createClient({
      queryHandler(query) {
        if (query.table !== "ops_registration_admission_batches" || retry) return detailRows(query.table);
        const rows = attempts++ === 0 ? initial : tail;
        if (rows === "error") return { data: null, error: new Error("tail failed") };
        return { data: rows, error: null };
      },
    });
    const service = createRegistrationTrackService(harness.client, readyOptions());
    await assert.rejects(service.loadCaseDetail("task-1", "viewer-1"),
      tail === "error" ? /tail failed/ : /registration_admission_batches_invalid/);
    retry = true;
    const detail = await service.loadCaseDetail("task-1", "viewer-1");
    assert.equal(detail.admissionBatches[0].id, open.id);
    assert.equal(harness.queries.filter(query => query.table === "ops_tasks").length, 2);
  }
});

test("synchronous initial query failures are observed together before retry", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const harness = createClient({ queryHandler: query => detailRows(query.table) });
  const from = harness.client.from;
  let fail = true;
  harness.client.from = (name) => {
    if (fail && (name === "ops_registration_admission_batches" || name === "ops_registration_subject_tracks")) {
      throw new Error("cannot start " + name);
    }
    return from.call(harness.client, name);
  };
  const service = createRegistrationTrackService(harness.client, readyOptions());
  await assert.rejects(service.loadCaseDetail("task-1", "viewer-1"), /cannot start ops_registration_admission_batches/);
  await new Promise(resolve => setImmediate(resolve));
  fail = false;
  const detail = await service.loadCaseDetail("task-1", "viewer-1");
  assert.equal(detail.task.id, "task-1");
  assert.equal(harness.queries.filter(q => q.table === "ops_tasks").length, 2);
});

test("case detail bounds active and historical embedded children independently", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const baseTrack = detailRows("ops_registration_subject_tracks").data[0];
  const activeLevelTest = {
    id: "test-active", track_id: "track-1", appointment_id: "appointment-1",
    attempt_number: 9, status: "in_progress", started_at: "2026-08-02T01:00:00Z",
    completed_at: null, material_link: null,
  };
  const historyLevelTest = {
    ...activeLevelTest, id: "test-history", attempt_number: 8, status: "completed",
    completed_at: "2026-08-01T02:00:00Z", material_link: "https://drive.test/history",
  };
  const activeConsultation = {
    id: "consultation-active", track_id: "track-1", appointment_id: "appointment-1",
    mode: "visit", status: "scheduled", director_profile_id: "director-1",
    ready_at: null, ready_source: null, completed_at: null, outcome: null, note: null,
    created_at: "2026-08-02T01:00:00Z", updated_at: "2026-08-02T01:00:00Z",
  };
  const historyConsultation = {
    ...activeConsultation, id: "consultation-history", appointment_id: null,
    mode: "phone", status: "completed", completed_at: "2026-08-01T01:00:00Z",
    outcome: "waiting", updated_at: "2026-08-01T01:00:00Z",
  };
  const harness = createClient({
    queryHandler(query) {
      if (query.table !== "ops_registration_subject_tracks") return detailRows(query.table);
      if (!query.columns.includes("active_level_tests:")) {
        return {
          data: [{
            ...baseTrack,
            level_tests: [historyLevelTest],
            consultations: [historyConsultation],
          }],
          error: null,
        };
      }
      return {
        data: [{
          ...baseTrack,
          level_tests: undefined,
          consultations: undefined,
          enrollments: undefined,
          active_level_tests: [activeLevelTest],
          level_test_history: [historyLevelTest],
          active_consultations: [activeConsultation],
          consultation_history: [historyConsultation],
        }],
        error: null,
      };
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());

  const detail = await service.loadCaseDetail("task-1", "viewer-1");

  assert.deepEqual(Array.from(detail.levelTests, (row) => row.id), [activeLevelTest.id, historyLevelTest.id]);
  assert.deepEqual(Array.from(detail.consultations, (row) => row.id), [activeConsultation.id, historyConsultation.id]);
  const tracks = harness.queries.find((query) => query.table === "ops_registration_subject_tracks");
  assert.deepEqual(JSON.parse(JSON.stringify(
    tracks?.limits.filter(([, options]) => options?.referencedTable),
  )), [
    [1, { referencedTable: "active_level_tests" }],
    [30, { referencedTable: "level_test_history" }],
    [1, { referencedTable: "active_consultations" }],
    [30, { referencedTable: "consultation_history" }],
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(
    tracks?.order.filter(([, options]) => options?.referencedTable),
  )), [
    ["attempt_number", { ascending: false, referencedTable: "active_level_tests" }],
    ["id", { ascending: false, referencedTable: "active_level_tests" }],
    ["attempt_number", { ascending: false, referencedTable: "level_test_history" }],
    ["id", { ascending: false, referencedTable: "level_test_history" }],
    ["created_at", { ascending: false, referencedTable: "active_consultations" }],
    ["id", { ascending: false, referencedTable: "active_consultations" }],
    ["updated_at", { ascending: false, referencedTable: "consultation_history" }],
    ["id", { ascending: false, referencedTable: "consultation_history" }],
  ]);
});

test("case detail keeps a recently corrected consultation inside the 30-row history window", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const baseTrack = detailRows("ops_registration_subject_tracks").data[0];
  const ordinaryHistory = Array.from({ length: 30 }, (_, index) => ({
    id: `consultation-history-${String(index + 1).padStart(2, "0")}`,
    track_id: "track-1",
    appointment_id: null,
    mode: "phone",
    status: "completed",
    director_profile_id: "director-1",
    ready_at: null,
    ready_source: null,
    completed_at: `2026-08-${String(index + 1).padStart(2, "0")}T01:00:00Z`,
    outcome: "waiting",
    note: null,
    created_at: `2026-08-${String(index + 1).padStart(2, "0")}T01:00:00Z`,
    updated_at: `2026-08-${String(index + 1).padStart(2, "0")}T01:00:00Z`,
  }));
  const recentlyCorrected = {
    ...ordinaryHistory[0],
    id: "consultation-history-corrected",
    created_at: "2026-07-01T01:00:00Z",
    updated_at: "2026-09-01T01:00:00Z",
    note: "최근 정정",
  };
  const allHistory = [...ordinaryHistory, recentlyCorrected];
  const harness = createClient({
    queryHandler(query) {
      if (query.table !== "ops_registration_subject_tracks") return detailRows(query.table);
      const historyOrder = query.order.filter(([, options]) => (
        options?.referencedTable === "consultation_history"
      ));
      const primaryColumn = historyOrder[0]?.[0];
      const history = [...allHistory]
        .sort((left, right) => {
          const primary = String(right[primaryColumn] || "").localeCompare(String(left[primaryColumn] || ""));
          return primary || right.id.localeCompare(left.id);
        })
        .slice(0, 30);
      return {
        data: [{
          ...baseTrack,
          level_tests: undefined,
          consultations: undefined,
          enrollments: undefined,
          active_level_tests: [],
          level_test_history: [],
          active_consultations: [],
          consultation_history: history,
        }],
        error: null,
      };
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());

  const detail = await service.loadCaseDetail("task-1", "viewer-1");

  assert.equal(detail.consultations.length, 30);
  assert.equal(detail.consultations.some((row) => row.id === recentlyCorrected.id), true);
  assert.equal(detail.consultations.some((row) => row.id === ordinaryHistory[0].id), false);
});

test("case detail keeps current enrollments separate from bounded terminal history", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const baseTrack = detailRows("ops_registration_subject_tracks").data[0];
  const current = {
    id: "enrollment-current", track_id: "track-1", student_id: null,
    admission_batch_id: null, class_id: "class-current", textbook_id: null,
    class_start_date: null, class_start_session_key: null,
    class_start_lesson_session_id: null, class_start_session: null,
    class_start_source_observation_id: null, status: "planned", makeedu_registered: false,
    roster_active: false, roster_released_at: null, roster_release_reason: null,
    roster_release_source_task_id: null, roster_release_kind: null, sort_order: 0,
    created_at: "2026-07-01T01:00:00Z", updated_at: "2026-07-01T01:00:00Z",
  };
  const terminal = {
    ...current, id: "enrollment-terminal", class_id: "class-terminal", status: "canceled",
    created_at: "2026-08-01T01:00:00Z", updated_at: "2026-08-01T01:00:00Z",
  };
  const currentFilter = "status.in.(planned,waitlisted),and(status.eq.enrolled,roster_active.eq.true)";
  const terminalFilter = "status.eq.canceled,and(status.eq.enrolled,roster_active.eq.false)";
  const harness = createClient({
    queryHandler(query) {
      if (query.table === "ops_registration_subject_tracks") {
        return { data: [{ ...baseTrack, enrollments: [terminal] }], error: null };
      }
      if (query.table !== "ops_registration_enrollments") return detailRows(query.table);
      if (query.filters.some((filter) => filter[0] === "or" && filter[1] === currentFilter)) {
        return { data: [current], count: 1, error: null };
      }
      if (query.filters.some((filter) => filter[0] === "or" && filter[1] === terminalFilter)) {
        return { data: [terminal], error: null };
      }
      throw new Error("unbounded enrollment query");
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());

  const detail = await service.loadCaseDetail("task-1", "viewer-1");

  assert.deepEqual(Array.from(detail.enrollments, (row) => row.id), [current.id, terminal.id]);
  const enrollmentQueries = harness.queries.filter(
    (query) => query.table === "ops_registration_enrollments",
  );
  assert.equal(enrollmentQueries.length, 2);
  const currentQuery = enrollmentQueries.find((query) => query.filters.some(
    (filter) => filter[0] === "or" && filter[1] === currentFilter,
  ));
  const historyQuery = enrollmentQueries.find((query) => query.filters.some(
    (filter) => filter[0] === "or" && filter[1] === terminalFilter,
  ));
  assert.deepEqual(JSON.parse(JSON.stringify(currentQuery?.options)), { count: "exact" });
  assert.deepEqual(JSON.parse(JSON.stringify(currentQuery?.order)), [
    ["created_at", { ascending: false }],
    ["id", { ascending: false }],
  ]);
  assert.equal(currentQuery?.limit, 30);
  assert.equal(currentQuery?.retryEnabled, false);
  assert.ok(currentQuery?.signal instanceof AbortSignal);
  assert.deepEqual(JSON.parse(JSON.stringify(historyQuery?.order)), [
    ["updated_at", { ascending: false }],
    ["id", { ascending: false }],
  ]);
  assert.equal(historyQuery?.limit, 30);
  assert.equal(historyQuery?.retryEnabled, false);
  assert.ok(historyQuery?.signal instanceof AbortSignal);
});

test("case detail preserves factual editing and marks more than 30 current enrollments as overflow", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const baseTrack = detailRows("ops_registration_subject_tracks").data[0];
  const currentFilter = "status.in.(planned,waitlisted),and(status.eq.enrolled,roster_active.eq.true)";
  const harness = createClient({
    queryHandler(query) {
      if (query.table === "ops_registration_subject_tracks") {
        return { data: [{ ...baseTrack, enrollments: [] }], error: null };
      }
      if (query.table !== "ops_registration_enrollments") return detailRows(query.table);
      if (query.filters.some((filter) => filter[0] === "or" && filter[1] === currentFilter)) {
        return {
          data: Array.from({ length: 30 }, (_, index) => ({
            id: `enrollment-current-${index}`, track_id: "track-1", status: "planned",
            class_id: `class-${index}`, roster_active: false,
          })),
          count: 31,
          error: null,
        };
      }
      return { data: [], error: null };
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());

  const detail = await service.loadCaseDetail("task-1", "viewer-1");

  assert.equal(detail.enrollments.length, 30);
  assert.deepEqual(JSON.parse(JSON.stringify(detail.collectionWindows.currentEnrollments)), {
    loadedCount: 30,
    totalCount: 31,
    overflow: true,
  });
});

test("case detail keeps factual editing available when exact current counts are unavailable", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const harness = createClient({
    queryHandler(query) {
      const result = detailRows(query.table);
      if (query.table === "ops_registration_appointments") {
        return { ...result, count: null };
      }
      if (query.table === "ops_registration_enrollments") {
        return { ...result, count: null };
      }
      return result;
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());

  const detail = await service.loadCaseDetail("task-1", "viewer-1");

  assert.equal(detail.task.id, "task-1");
  assert.deepEqual(JSON.parse(JSON.stringify(detail.collectionWindows)), {
    scheduledAppointments: {
      loadedCount: 1,
      totalCount: null,
      overflow: null,
    },
    currentEnrollments: {
      loadedCount: 1,
      totalCount: null,
      overflow: null,
    },
  });
});

test("generic case detail preserves nested observation-like and version20 history without booking secrets", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const harness = createClient({
    queryHandler(query) {
      return detailRowsWithObservationSecrets(query);
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());

  const detail = await service.loadCaseDetail("task-1", "viewer-1");

  assertCaseDetailOmitsObservationSecrets(detail);
  assertCaseDetailUsesServerPrivacyFilters(harness);
});

test("observation-aware case detail preserves shared nested and malformed history behind manager detail", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const harness = createClient({
    queryHandler(query) {
      return detailRowsWithObservationSecrets(query);
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());

  const detail = await service.loadCaseDetail("task-1", "viewer-1", {
    observationAware: true,
  });

  assert.equal(
    detail.tracks[0].observationSummaryVisible,
    true,
    "a visible manager summary remains available without embedding booking-only detail",
  );
  assertCaseDetailOmitsObservationSecrets(detail);
  assertCaseDetailUsesServerPrivacyFilters(harness);
});

test("dedicated manager detail preserves the observation schedule and place hidden from shared detail", async () => {
  const ids = {
    track: "71000000-0000-4000-8000-000000000001",
    task: "71000000-0000-4000-8000-000000000002",
    observation: "71000000-0000-4000-8000-000000000003",
    appointment: "71000000-0000-4000-8000-000000000004",
    class: "71000000-0000-4000-8000-000000000005",
    lesson: "71000000-0000-4000-8000-000000000006",
    teacherCatalog: "71000000-0000-4000-8000-000000000007",
    teacherProfile: "71000000-0000-4000-8000-000000000008",
    classroom: "71000000-0000-4000-8000-000000000009",
    director: "71000000-0000-4000-8000-000000000010",
  };
  const attempt = {
    observationId: ids.observation,
    taskId: ids.task,
    trackId: ids.track,
    appointmentId: ids.appointment,
    appointmentStatus: "scheduled",
    classId: ids.class,
    subject: "영어",
    className: "고1 영어 청강반",
    scheduleState: "active",
    sessionDate: "2026-08-14",
    startsAt: caseDetailObservationSecrets.scheduledAt,
    endsAt: "2026-08-14T10:37:00+09:00",
    teacherCatalogId: ids.teacherCatalog,
    teacherProfileId: ids.teacherProfile,
    teacherName: "합성인물01",
    classroomCatalogId: ids.classroom,
    classroomName: caseDetailObservationSecrets.place,
    campus: "본관",
    textbooks: [{ textbookId: null, title: "수업 자료", planLabel: "1과", memo: "" }],
    progress: "진도: 1과",
    bookingFactHash: "manager-detail-booking-fact",
    status: "scheduled",
    attendance: null,
    suitabilityResult: null,
    decisionKind: null,
    revision: 1,
    feedbackRevision: 0,
    appointmentNotificationRevision: 1,
    createdAt: "2026-08-10T02:00:00.000Z",
    updatedAt: "2026-08-10T02:00:00.000Z",
    sessionAuthority: "normalized",
    classLessonSessionId: ids.lesson,
    legacySessionKey: null,
    sessionKey: "2026-08-14:lesson-private",
    sessionSourceRevision: 3,
    legacySessionSourceHash: null,
    sourceRevision: {
      authority: "normalized",
      sessionId: ids.lesson,
      revision: 3,
    },
  };
  const payload = {
    track: {
      trackId: ids.track,
      taskId: ids.task,
      subject: "영어",
      workflowStatus: "observation_requested",
      workflowRevision: 4,
      observationReturnWorkflowStatus: "consultation_completed",
      directorProfileId: ids.director,
    },
    currentObservation: attempt,
    latestEnrollmentDecisionObservationId: null,
    latestDecisionObservation: null,
    attempts: [attempt],
    classes: [{ id: ids.class, name: "고1 영어 청강반", subject: "영어" }],
  };
  const calls = [];
  const client = {
    rpc(name, args) {
      calls.push({ name, args });
      const response = Promise.resolve({ data: payload, error: null });
      const request = {
        abortSignal() { return request; },
        retry() { return request; },
        then(resolve, reject) { return response.then(resolve, reject); },
      };
      return request;
    },
  };

  const detail = await loadRegistrationObservationManagerDetail(client, {
    trackId: ids.track,
  });

  assert.deepEqual(calls, [{
    name: "get_registration_observation_manager_detail_v1",
    args: { p_track_id: ids.track, p_attempt_limit: 20 },
  }]);
  assert.equal(detail.currentObservation.startsAt, caseDetailObservationSecrets.scheduledAt);
  assert.equal(detail.currentObservation.classroomName, caseDetailObservationSecrets.place);
  assert.equal(detail.attempts[0].startsAt, caseDetailObservationSecrets.scheduledAt);
  assert.equal(detail.attempts[0].classroomName, caseDetailObservationSecrets.place);
});

test("observation first lesson loader uses only the bounded enrollment-decision scalar and one correlated detail read", async () => {
  const trackId = "72000000-0000-4000-8000-000000000001";
  const observationId = "72000000-0000-4000-8000-000000000002";
  const decoyObservationId = "72000000-0000-4000-8000-000000000099";
  const managerCalls = [];
  const feedbackCalls = [];
  const detail = Object.freeze({ observationId, trackId, classId: "class-a" });
  const harness = createClient();
  const { createRegistrationTrackService } = await loadFactory({
    async loadRegistrationObservationManagerDetail(client, input) {
      managerCalls.push({ client, input });
      return {
        track: { trackId },
        latestEnrollmentDecisionObservationId: observationId,
        latestDecisionObservation: { observationId: decoyObservationId, decisionKind: "enrollment" },
        attempts: [{ observationId: decoyObservationId, decisionKind: "enrollment" }],
      };
    },
    async loadRegistrationObservationFeedback(client, requestedObservationId, options) {
      feedbackCalls.push({ client, requestedObservationId, options });
      return detail;
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions({ requestTimeoutMs: 4321 }));

  const result = await service.loadRegistrationEnrollmentStartObservation({ trackId });

  assert.strictEqual(result, detail);
  assert.equal(managerCalls.length, 1);
  assert.strictEqual(managerCalls[0].client, harness.client);
  assert.deepEqual({ ...managerCalls[0].input }, { trackId, attemptLimit: 1 });
  assert.equal(feedbackCalls.length, 1);
  assert.strictEqual(feedbackCalls[0].client, harness.client);
  assert.equal(feedbackCalls[0].requestedObservationId, observationId);
  assert.deepEqual({ ...feedbackCalls[0].options }, { timeoutMs: 4321, force: true });
});

test("observation first lesson loader never scans attempts and fails closed on detail identity mismatch", async () => {
  const trackId = "73000000-0000-4000-8000-000000000001";
  const observationId = "73000000-0000-4000-8000-000000000002";
  const decoyObservationId = "73000000-0000-4000-8000-000000000003";
  let feedbackCalls = 0;
  const harness = createClient();

  const noScalarFactory = await loadFactory({
    async loadRegistrationObservationManagerDetail() {
      return {
        track: { trackId },
        latestEnrollmentDecisionObservationId: null,
        latestDecisionObservation: { observationId: decoyObservationId, decisionKind: "enrollment" },
        attempts: [{ observationId: decoyObservationId, decisionKind: "enrollment" }],
      };
    },
    async loadRegistrationObservationFeedback() {
      feedbackCalls += 1;
      return { observationId: decoyObservationId, trackId };
    },
  });
  const noScalarService = noScalarFactory.createRegistrationTrackService(harness.client, readyOptions());
  assert.equal(await noScalarService.loadRegistrationEnrollmentStartObservation({ trackId }), null);
  assert.equal(feedbackCalls, 0, "attempt rows cannot become the candidate identity");

  for (const mismatchedDetail of [
    { observationId: decoyObservationId, trackId },
    { observationId, trackId: "73000000-0000-4000-8000-000000000099" },
  ]) {
    const mismatchFactory = await loadFactory({
      async loadRegistrationObservationManagerDetail() {
        return {
          track: { trackId },
          latestEnrollmentDecisionObservationId: observationId,
          latestDecisionObservation: null,
          attempts: [],
        };
      },
      async loadRegistrationObservationFeedback() {
        feedbackCalls += 1;
        return mismatchedDetail;
      },
    });
    const mismatchService = mismatchFactory.createRegistrationTrackService(harness.client, readyOptions());
    assert.equal(await mismatchService.loadRegistrationEnrollmentStartObservation({ trackId }), null);
  }
  assert.equal(feedbackCalls, 2, "each non-null scalar performs exactly one dedicated detail read");
});

test("observation-aware historical detail is broad while default detail fails closed and cannot share its cache", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const harness = createClient({
    queryHandler(query) {
      if (query.table === "ops_registration_subject_track_summaries") {
        const track = detailRows("ops_registration_subject_tracks").data[0];
        return { data: [{
          ...track,
          workflow_status: "observation_feedback_pending",
          workflow_revision: 5,
          ...inertObservationSummaryRow,
        }], error: null };
      }
      const result = detailRows(query.table);
      if (query.table === "ops_registration_subject_tracks") {
        return {
          ...result,
          data: result.data.map((row) => ({
            ...row,
            workflow_status: "observation_feedback_pending",
            workflow_revision: 5,
            observation_attempt_count: 0,
          })),
        };
      }
      return result;
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());

  const broad = await service.loadCaseDetail("task-1", "viewer-1", {
    observationAware: true,
  });
  assert.equal(broad.tracks[0].workflowStatus, "observation_feedback_pending");
  assert.equal(broad.tracks[0].workflowRevision, 5);
  assert.equal(broad.tracks[0].observationSummaryVisible, true);
  assert.equal(
    harness.queries.filter((query) => query.table === "ops_registration_subject_track_summaries").length,
    1,
    "the one persisted counter cannot stand in for the complete summary-view tuple",
  );

  await assert.rejects(
    service.loadCaseDetail("task-1", "viewer-1"),
    /registration_observation_ui_not_ready/,
  );
  assert.equal(
    harness.queries.filter((query) => query.table === "ops_registration_subject_tracks").length,
    2,
    "narrow and broad detail reads must have separate cache identities",
  );
});

test("observation-aware detail fails closed when its required summary row is missing", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const harness = createClient({
    queryHandler(query) {
      if (query.table === "ops_registration_subject_track_summaries") {
        return { data: [], error: null };
      }
      return detailRows(query.table);
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());

  await assert.rejects(
    service.loadCaseDetail("task-1", "viewer-1", { observationAware: true }),
    /registration_observation_summary_invalid/,
  );
  assert.equal(
    harness.queries.filter((query) => query.table === "ops_registration_subject_track_summaries").length,
    1,
  );
});

function schedulingDetailRows(table) {
  return table === "ops_registration_subject_track_summaries"
    ? { data: [{ ...detailRows("ops_registration_subject_tracks").data[0], ...inertObservationSummaryRow }], error: null }
    : detailRows(table);
}

function dependentDetailQueries(harness) {
  return harness.queries.filter(({ table }) => [
    "ops_registration_enrollments", "ops_registration_subject_track_summaries",
  ].includes(table));
}

test("detail starts track-dependent reads before unrelated collections finish, but never returns partial detail", async (t) => {
  const { createRegistrationTrackService } = await loadFactory();
  for (const delayed of ["ops_task_events", "ops_registration_messages", "ops_registration_appointments", "ops_registration_admission_batches", "reminders"]) {
    await t.test(delayed, async () => {
      const gate = deferred();
      const harness = createClient({
        queryHandler: (query) => query.table === delayed
          ? gate.promise.then(() => schedulingDetailRows(query.table)) : schedulingDetailRows(query.table),
        ...(delayed === "reminders" ? { rpcHandler: () => gate.promise.then(() => ({ data: [{
          appointment_id: "appointment-1", state: "scheduled", scheduled_for: "2026-07-13T01:00:00.000Z",
          sent_at: null, updated_at: "2026-07-12T02:00:00.000Z",
        }], error: null })) } : {}),
      });
      const service = createRegistrationTrackService(harness.client, readyOptions());
      const request = service.loadCaseDetail("task-1", "viewer-1", { observationAware: true });
      let settled = false;
      request.then(() => { settled = true; }, () => { settled = true; });
      try {
        await new Promise(setImmediate);
        assert.equal(dependentDetailQueries(harness).length, 3);
        assert.equal(settled, false);
        assert.strictEqual(service.loadCaseDetail("task-1", "viewer-1", { observationAware: true }), request);
      } finally {
        gate.resolve();
      }
      const detail = await request;
      assert.equal(detail.enrollments.length, 1);
      assert.equal(detail.tracks[0].observationSummaryVisible, true);
      assert.equal(detail.appointments.length, 1);
      assert.equal(harness.queries.length, 10);
      assert.equal(harness.rpcCalls.length, 1);
    });
  }
});

test("detail keeps parent existence, active tracks and ready runtime as prerequisites for dependent reads", async (t) => {
  const { createRegistrationTrackService } = await loadFactory();
  for (const prerequisite of ["ops_tasks", "ops_registration_subject_tracks", "runtime"]) {
    for (const failing of [false, true]) {
      await t.test(`${prerequisite}: ${failing ? "reject" : "ready"}`, async () => {
        const gate = deferred();
        const failure = Object.assign(new Error("read denied"), { code: "42501" });
        let observationProbes = 0;
        const harness = createClient({ queryHandler: (query) => query.table === prerequisite
          ? gate.promise.then(() => schedulingDetailRows(query.table)) : schedulingDetailRows(query.table) });
        const service = createRegistrationTrackService(harness.client, readyOptions({
          ...(prerequisite === "runtime" ? { probeRuntime: () => gate.promise.then(() => ({ mode: "ready", version: 1 })) } : {}),
          probeObservationRuntime: async () => { observationProbes += 1; return { available: true, runtimeVersion: 1 }; },
        }));
        const request = service.loadCaseDetail("task-1", "viewer-1", { observationAware: true });
        const outcome = request.then((detail) => ({ detail }), (error) => ({ error }));
        try {
          await new Promise(setImmediate);
          assert.equal(dependentDetailQueries(harness).length, 0);
          assert.equal(observationProbes, 0);
        } finally {
          if (failing) gate.reject(failure); else gate.resolve();
        }
        const result = await outcome;
        if (failing) {
          assert.strictEqual(result.error, failure);
          assert.equal(dependentDetailQueries(harness).length, 0);
          assert.equal(observationProbes, 0);
        } else {
          assert.equal(result.detail.task.id, "task-1");
          assert.equal(dependentDetailQueries(harness).length, 3);
        }
      });
    }
  }
  await t.test("missing parent", async () => {
    const harness = createClient({ queryHandler: ({ table }) => table === "ops_tasks"
      ? { data: null, error: null } : schedulingDetailRows(table) });
    const service = createRegistrationTrackService(harness.client, readyOptions());
    await assert.rejects(service.loadCaseDetail("task-1", "viewer-1", { observationAware: true }), /등록 업무를 찾을 수 없습니다/);
    assert.equal(dependentDetailQueries(harness).length, 0);
  });
});

test("an already failed initial collection blocks dependent reads after delayed prerequisites resolve", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const parent = deferred();
  const failure = new Error("initial events failed");
  const harness = createClient({ queryHandler: ({ table }) => table === "ops_tasks" ? parent.promise
    : table === "ops_task_events" ? { data: null, error: failure } : schedulingDetailRows(table) });
  const service = createRegistrationTrackService(harness.client, readyOptions());
  await assert.rejects(service.loadCaseDetail("task-1", "viewer-1", { observationAware: true }), (error) => error === failure);
  parent.resolve(schedulingDetailRows("ops_tasks"));
  await new Promise(setImmediate);
  assert.equal(dependentDetailQueries(harness).length, 0);
});

test("early dependent failures are observed while initial errors retain precedence and failures stay uncached", async (t) => {
  const { createRegistrationTrackService } = await loadFactory();
  for (const initialFails of [false, true]) {
    await t.test(initialFails ? "initial error wins" : "dependent error surfaces", async () => {
      const events = deferred();
      const initialError = new Error("events failed later");
      const dependentError = new Error("summary failed first");
      let failing = true;
      const harness = createClient({ queryHandler: ({ table }) => {
        if (failing && table === "ops_task_events") return events.promise;
        if (failing && table === "ops_registration_subject_track_summaries") return Promise.reject(dependentError);
        return schedulingDetailRows(table);
      } });
      const service = createRegistrationTrackService(harness.client, readyOptions());
      let settled = false;
      const outcome = service.loadCaseDetail("task-1", "viewer-1", { observationAware: true })
        .then((detail) => { settled = true; return { detail }; }, (error) => { settled = true; return { error }; });
      try {
        await new Promise(setImmediate);
        assert.equal(dependentDetailQueries(harness).length, 3);
        assert.equal(settled, false);
      } finally {
        if (initialFails) events.reject(initialError); else events.resolve(schedulingDetailRows("ops_task_events"));
      }
      assert.strictEqual((await outcome).error, initialFails ? initialError : dependentError);
      assert.ok(dependentDetailQueries(harness).filter(({ table }) => table === "ops_registration_enrollments")
        .every(({ signal }) => signal.aborted));
      failing = false;
      assert.equal((await service.loadCaseDetail("task-1", "viewer-1", { observationAware: true })).enrollments.length, 1);
      assert.equal(harness.queries.filter(({ table }) => table === "ops_tasks").length, 2);
    });
  }
});

test("initial schema failure still invalidates and observes late dependent rejections", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const events = deferred();
  const children = deferred();
  const missing = { code: "42P01", message: "relation does not exist" };
  let invalidations = 0;
  const harness = createClient({ queryHandler: ({ table }) => table === "ops_task_events" ? events.promise
    : ["ops_registration_enrollments", "ops_registration_subject_track_summaries"].includes(table)
      ? children.promise : schedulingDetailRows(table) });
  const service = createRegistrationTrackService(harness.client, readyOptions({
    invalidateRuntimeAfterReadyFailure(error) { invalidations += 1; throw Object.assign(new Error("integrity"), { cause: error }); },
  }));
  const rejection = assert.rejects(service.loadCaseDetail("task-1", "viewer-1", { observationAware: true }), (error) => error.cause === missing);
  await new Promise(setImmediate);
  assert.equal(dependentDetailQueries(harness).length, 3);
  events.resolve({ data: null, error: missing });
  await rejection;
  children.reject(new Error("late child rejection"));
  await new Promise(setImmediate);
  assert.equal(invalidations, 1);
});

test("detail timeout prevents late prerequisites from starting dependent work or replacing a fresh cache", async (t) => {
  for (const delayed of ["ops_tasks", "ops_registration_subject_tracks", "runtime"]) {
    await t.test(delayed, async () => {
      const timers = [];
      const { createRegistrationTrackService } = await loadFactory({
        setTimeout(callback) { timers.push(callback); return callback; }, clearTimeout() {},
      });
      const gate = deferred();
      let stale = true;
      const harness = createClient({ queryHandler: ({ table }) => stale && table === delayed
        ? gate.promise.then(() => schedulingDetailRows(table)) : schedulingDetailRows(table) });
      const service = createRegistrationTrackService(harness.client, readyOptions({
        probeRuntime: () => stale && delayed === "runtime" ? gate.promise.then(() => ({ mode: "ready", version: 1 }))
          : Promise.resolve({ mode: "ready", version: 1 }),
      }));
      const rejection = assert.rejects(service.loadCaseDetail("task-1", "viewer-1", { observationAware: true }),
        (error) => error.code === "REGISTRATION_REQUEST_TIMEOUT");
      await new Promise(setImmediate);
      assert.equal(dependentDetailQueries(harness).length, 0);
      timers[0]();
      await rejection;
      stale = false;
      const fresh = await service.loadCaseDetail("task-1", "viewer-1", { observationAware: true, force: true });
      assert.equal(dependentDetailQueries(harness).length, 3);
      gate.resolve();
      await new Promise(setImmediate);
      assert.equal(dependentDetailQueries(harness).length, 3, "timed-out prerequisite completion must not start new reads");
      assert.strictEqual(await service.loadCaseDetail("task-1", "viewer-1", { observationAware: true }), fresh);
    });
  }
});

test("overlapped child work stays aborted and cannot cache detail after its deadline", async () => {
  const timers = [];
  const { createRegistrationTrackService } = await loadFactory({
    setTimeout(callback) { timers.push(callback); return callback; }, clearTimeout() {},
  });
  const events = deferred();
  const children = deferred();
  let stale = true;
  const harness = createClient({ queryHandler: ({ table }) => {
    if (stale && table === "ops_task_events") return events.promise.then(() => schedulingDetailRows(table));
    if (stale && ["ops_registration_enrollments", "ops_registration_subject_track_summaries"].includes(table)) {
      return children.promise.then(() => schedulingDetailRows(table));
    }
    return schedulingDetailRows(table);
  } });
  const service = createRegistrationTrackService(harness.client, readyOptions());
  const rejection = assert.rejects(service.loadCaseDetail("task-1", "viewer-1", { observationAware: true }),
    (error) => error.code === "REGISTRATION_REQUEST_TIMEOUT");
  await new Promise(setImmediate);
  assert.equal(dependentDetailQueries(harness).length, 3);
  timers[0]();
  await rejection;
  assert.ok(dependentDetailQueries(harness).filter(({ table }) => table === "ops_registration_enrollments")
    .every(({ signal }) => signal.aborted));
  stale = false;
  const fresh = await service.loadCaseDetail("task-1", "viewer-1", { observationAware: true, force: true });
  events.resolve();
  children.resolve();
  await new Promise(setImmediate);
  assert.strictEqual(await service.loadCaseDetail("task-1", "viewer-1", { observationAware: true }), fresh);
  assert.equal(harness.queries.filter(({ table }) => table === "ops_tasks").length, 2);
});

test("overlapped detail preserves force and clear epochs after old children have already completed", async (t) => {
  const { createRegistrationTrackService } = await loadFactory();
  for (const refresh of ["force", "clear"]) {
    await t.test(refresh, async () => {
      const events = [deferred(), deferred()];
      const counts = new Map();
      const harness = createClient({ queryHandler: ({ table }) => {
        const index = counts.get(table) || 0;
        counts.set(table, index + 1);
        const result = schedulingDetailRows(table);
        if (table === "ops_tasks") return { ...result, data: { ...result.data, title: index === 0 ? "old" : "fresh" } };
        if (table === "ops_task_events") return events[index].promise.then(() => result);
        return result;
      } });
      const service = createRegistrationTrackService(harness.client, readyOptions());
      const old = service.loadCaseDetail("task-1", "viewer-1", { observationAware: true });
      await new Promise(setImmediate);
      assert.equal(dependentDetailQueries(harness).length, 3);
      if (refresh === "clear") service.clearCaches();
      const fresh = service.loadCaseDetail("task-1", "viewer-1", { observationAware: true, force: refresh === "force" });
      await new Promise(setImmediate);
      assert.notStrictEqual(old, fresh);
      assert.strictEqual(service.loadCaseDetail("task-1", "viewer-1", { observationAware: true }), fresh);
      events[1].resolve();
      const currentDetail = await fresh;
      assert.equal(currentDetail.task.title, "fresh");
      events[0].resolve();
      assert.equal((await old).task.title, "old");
      const queriesAfterCompletion = harness.queries.length;
      assert.strictEqual(await service.loadCaseDetail("task-1", "viewer-1", { observationAware: true }), currentDetail);
      assert.equal(harness.queries.length, queriesAfterCompletion);
    });
  }
});

test("observation detail overlaps its required summary with enrollment reads and awaits both", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const enrollments = deferred();
  const summary = deferred();
  const harness = createClient({
    queryHandler(query) {
      if (query.table === "ops_registration_enrollments") {
        return enrollments.promise.then(() => detailRows(query.table));
      }
      if (query.table === "ops_registration_subject_track_summaries") {
        return summary.promise.then(() => ({ data: [{
          ...detailRows("ops_registration_subject_tracks").data[0],
          ...inertObservationSummaryRow,
        }], error: null }));
      }
      return detailRows(query.table);
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());
  const request = service.loadCaseDetail("task-1", "viewer-1", { observationAware: true });
  let settled = false;
  request.then(() => { settled = true; }, () => { settled = true; });
  try {
    await new Promise(setImmediate);
    assert.equal(harness.queries.filter(({ table }) => table === "ops_registration_enrollments").length, 2);
    assert.equal(harness.queries.filter(({ table }) => table === "ops_registration_subject_track_summaries").length, 1,
      "required summary must start before enrollment reads finish");
    assert.equal(service.loadCaseDetail("task-1", "viewer-1", { observationAware: true }), request,
      "same-viewer callers still share the complete in-flight detail");
    summary.resolve();
    await new Promise(setImmediate);
    assert.equal(settled, false, "summary alone must not report a complete detail");
  } finally {
    summary.resolve();
    enrollments.resolve();
  }
  const detail = await request;
  assert.equal(detail.tracks[0].observationSummaryVisible, true);
  assert.equal(detail.enrollments.length, 1);
  assert.equal(harness.queries.length, 10);
  assert.equal(harness.rpcCalls.length, 1);
});

test("a parallel observation summary failure aborts detail reads without caching partial detail", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const enrollments = deferred();
  const summaryError = new Error("summary temporarily unavailable");
  let failing = true;
  const harness = createClient({
    queryHandler(query) {
      if (query.table === "ops_registration_enrollments" && failing) {
        return enrollments.promise.then(() => detailRows(query.table));
      }
      if (query.table === "ops_registration_subject_track_summaries") {
        return failing ? { data: null, error: summaryError } : { data: [{
          ...detailRows("ops_registration_subject_tracks").data[0],
          ...inertObservationSummaryRow,
        }], error: null };
      }
      return detailRows(query.table);
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());
  try {
    await assert.rejects(service.loadCaseDetail("task-1", "viewer-1", { observationAware: true }), (error) => error === summaryError);
    assert.ok(harness.queries.filter(({ table }) => table === "ops_registration_enrollments").every(({ signal }) => signal.aborted));
  } finally {
    enrollments.resolve();
  }
  failing = false;
  const detail = await service.loadCaseDetail("task-1", "viewer-1", { observationAware: true });
  assert.equal(detail.enrollments.length, 1);
  assert.equal(harness.queries.filter(({ table }) => table === "ops_tasks").length, 2);
  assert.equal(harness.queries.filter(({ table }) => table === "ops_registration_subject_track_summaries").length, 2);
});

test("an enrollment failure observes a later parallel summary rejection", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const summary = deferred();
  const enrollmentError = new Error("enrollment read failed");
  const harness = createClient({
    queryHandler(query) {
      if (query.table === "ops_registration_enrollments") return { data: null, error: enrollmentError };
      if (query.table === "ops_registration_subject_track_summaries") return summary.promise;
      return detailRows(query.table);
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());
  await assert.rejects(service.loadCaseDetail("task-1", "viewer-1", { observationAware: true }), (error) => error === enrollmentError);
  assert.equal(harness.queries.filter(({ table }) => table === "ops_registration_subject_track_summaries").length, 1);
  summary.reject(new Error("late summary read failed"));
  await new Promise(setImmediate);
});

test("parallel detail loading does not request unnecessary observation summaries", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  for (const scenario of ["generic", "no-tracks", "complete-summary"]) {
    const harness = createClient({
      queryHandler(query) {
        assert.notEqual(query.table, "ops_registration_subject_track_summaries", scenario);
        if (query.table === "ops_registration_subject_tracks" && scenario !== "generic") {
          return { data: scenario === "no-tracks" ? [] : [{
            ...detailRows(query.table).data[0],
            ...inertObservationSummaryRow,
          }], error: null };
        }
        return detailRows(query.table);
      },
    });
    const service = createRegistrationTrackService(harness.client, readyOptions({
      probeObservationRuntime: async () => { throw new Error("unnecessary observation runtime probe"); },
    }));
    const detail = await service.loadCaseDetail("task-1", "viewer-1", { observationAware: scenario !== "generic" });
    assert.equal(detail.task.id, "task-1");
    assert.equal(detail.tracks.length, scenario === "no-tracks" ? 0 : 1);
  }
});

async function caseTransport(fetch) {
  const { createClient: makeSupabase } = await import("@supabase/supabase-js")
  const supabase = makeSupabase("https://detail.invalid", "synthetic-anon", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch },
  })
  const other = createClient({ queryHandler: query => schedulingDetailRows(query.table) })
  const { createRegistrationTrackService } = await loadFactory()
  return createRegistrationTrackService({
    from: table => table === "ops_tasks" ? supabase.from(table) : other.client.from(table),
    rpc: (name, args) => supabase.rpc(name, args),
  }, readyOptions())
}

const reminderResponse = () => Response.json([{
  appointment_id: "appointment-1", state: "scheduled", scheduled_for: "2026-07-13T01:00:00.000Z",
  sent_at: null, updated_at: "2026-07-12T02:00:00.000Z",
}])

for (const status of [503, 520, 403]) {
  test(`case transport sends one parent request on ${status} and a manual retry can reload the complete case`, async () => {
    const calls = []
    let unavailable = true
    const service = await caseTransport(async (url, init) => {
      const path = new URL(url).pathname
      calls.push([init.method, path])
      if (path.endsWith("/ops_tasks")) {
        if (unavailable) return Response.json({ code: "fixture_down", message: "offline" }, {
          status, headers: { "Retry-After": "0" },
        })
        return Response.json(detailRows("ops_tasks").data)
      }
      return reminderResponse()
    })
    const load = () => service.loadCaseDetail("task-1", "viewer-1", { observationAware: true, deferHistory: true })
    const pending = load()
    assert.strictEqual(load(), pending)
    await assert.rejects(pending, error => error.code === "fixture_down")
    assert.deepEqual(calls.sort(), [
      ["GET", "/rest/v1/ops_tasks"],
      ["POST", "/rest/v1/rpc/get_registration_customer_reminder_summaries_v1"],
    ])
    unavailable = false
    const detail = await load()
    assert.equal(detail.task.id, "task-1")
    assert.equal(detail.appointments[0].customerReminder.state, "scheduled")
    assert.strictEqual(await load(), detail)
    assert.equal(calls.length, 4)
  })
}

test("a stalled case-detail read times out and a forced retry can start fresh", async () => {
  const { createRegistrationTrackService } = await loadFactory({ setTimeout, clearTimeout });
  const stalledEvents = deferred();
  let shouldStallEvents = true;
  const harness = createClient({
    queryHandler(query) {
      if (query.table === "ops_task_events" && shouldStallEvents) return stalledEvents.promise;
      return detailRows(query.table);
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions({
    requestTimeoutMs: 5,
  }));
  const firstDetail = service.loadCaseDetail("task-1", "viewer-1", { force: true });

  assert.strictEqual(service.loadCaseDetail("task-1", "viewer-1"), firstDetail);

  const outcome = await Promise.race([
    firstDetail.then(
      () => ({ kind: "resolved" }),
      (error) => ({ kind: "rejected", error }),
    ),
    new Promise((resolve) => setTimeout(() => resolve({ kind: "still_pending" }), 30)),
  ]);

  assert.equal(outcome.kind, "rejected");
  assert.equal(outcome.error?.code, "REGISTRATION_REQUEST_TIMEOUT");
  assert.match(outcome.error?.message || "", /registration_query_timeout/);

  shouldStallEvents = false;
  const detail = await service.loadCaseDetail("task-1", "viewer-1", { force: true });
  assert.equal(detail.task.id, "task-1");
  assert.equal(harness.queries.filter((query) => query.table === "ops_task_events").length, 2);
  stalledEvents.resolve(detailRows("ops_task_events"));
  await Promise.resolve();
  assert.strictEqual(await service.loadCaseDetail("task-1", "viewer-1"), detail);
  assert.equal(harness.queries.filter(q => q.table === "ops_registration_enrollments").length, 4);
  assert.equal(harness.queries.length, 18, "both attempts start the two enrollment reads before the event timeout");
});

test("a stalled appointment cancellation returns control to the editor", async () => {
  const { createRegistrationTrackService } = await loadFactory({ setTimeout, clearTimeout });
  const stalledCancellation = deferred();
  const harness = createClient({
    rpcHandler(name) {
      if (name === "cancel_registration_appointment") return stalledCancellation.promise;
      return { data: { ok: true }, error: null };
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions({ requestTimeoutMs: 5 }));

  const outcome = await Promise.race([
    service.cancelRegistrationAppointment({
      appointmentId: "appointment-1",
      expectedNotificationRevision: 1,
      reason: "예약 취소",
      requestKey: "cancel-request-key",
    }).then(
      () => ({ kind: "resolved" }),
      (error) => ({ kind: "rejected", error }),
    ),
    new Promise((resolve) => setTimeout(() => resolve({ kind: "still_pending" }), 30)),
  ]);

  assert.equal(outcome.kind, "rejected");
  assert.equal(outcome.error?.code, "REGISTRATION_REQUEST_TIMEOUT");
  assert.match(outcome.error?.message || "", /registration_mutation_timeout/);
  assert.deepEqual(harness.rpcCalls.map(([name]) => name), ["cancel_registration_appointment"]);
});

test("a runtime-probe failure aborts the parallel case-detail reads", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const stalledReads = deferred();
  const runtimeError = new Error("registration_runtime_probe_timeout");
  runtimeError.code = "REGISTRATION_REQUEST_TIMEOUT";
  const harness = createClient({
    queryHandler: () => stalledReads.promise,
  });
  const service = createRegistrationTrackService(harness.client, readyOptions({
    probeRuntime: async () => { throw runtimeError; },
    requestTimeoutMs: 50,
  }));

  await assert.rejects(
    service.loadCaseDetail("task-1", "viewer-1", { force: true }),
    (error) => error === runtimeError,
  );
  assert.equal(harness.queries.length, 7);
  assert.equal(harness.getAbortedQueryCount(), harness.queries.length);
  assert.ok(harness.queries.every(({ signal }) => signal.aborted));
});

test("detail loader bounds current and historical rows, maps them, and shares same-viewer in-flight work", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const gate = deferred();
  let first = true;
  const harness = createClient({
    queryHandler(query) {
      if (first) {
        first = false;
        return gate.promise.then(() => detailRows(query.table));
      }
      return detailRows(query.table);
    },
  });
  const measures = [];
  const performanceCalls = [];
  const service = createRegistrationTrackService(harness.client, readyOptions({
    performance: {
      mark: (name) => performanceCalls.push(["mark", name]),
      measure: (name, start, end) => performanceCalls.push(["measure", name, start, end]),
    },
    recordMeasure: (entry) => measures.push({ ...entry }),
  }));

  const left = service.loadCaseDetail("task-1", "viewer-1");
  const right = service.loadCaseDetail("task-1", "viewer-1");
  assert.strictEqual(left, right);
  gate.resolve();
  const detail = await left;

  assert.equal(harness.queries.length, 9);
  assert.equal(detail.commonRevision, 3);
  assert.equal(detail.tracks[0].directorName, "합성인물01");
  assert.equal(detail.tracks[0].phoneReadyAt, "2026-07-12T01:00:00Z");
  assert.equal(detail.tracks[0].phoneReadySource, "inquiry");
  assert.equal(detail.admissionApplicationMessageStatus, "failed_hold");
  assert.equal(detail.admissionApplicationMessageClaimActive, true);
  assert.equal(detail.admissionApplicationAccepted, false);
  assert.equal(detail.levelTests[0].materialLink, "https://drive.test/test");
  assert.equal(detail.consultations[0].appointmentId, null);
  assert.equal(detail.consultations[0].readyAt, "2026-07-12T01:00:00Z");
  assert.equal(detail.consultations[0].readySource, "level_test_completion");
  assert.equal(detail.enrollments[0].textbookId, null);
  assert.deepEqual(JSON.parse(JSON.stringify(detail.collectionWindows)), {
    scheduledAppointments: { loadedCount: 1, totalCount: 1, overflow: false },
    currentEnrollments: { loadedCount: 1, totalCount: 1, overflow: false },
  });
  assert.equal(detail.events[0].eventType, "consultation_completed");
  assert.equal(detail.events[0].trackId, "track-1");
  assert.deepEqual({ ...detail.events[0].metadata }, { consultationId: "consultation-1" });
  assert.equal(detail.events[1].eventType, "future_event");
  assert.equal(detail.events[1].legacyText, "plain future history");

  const events = harness.queries.find((query) => query.table === "ops_task_events");
  assert.deepEqual(events.filters, [
    ["eq", "task_id", "task-1"],
    ["eq", "registration_task_event_shared_visible", true],
    ["gte", "id", "00000000-0000-0000-0000-000000000000"],
  ]);
  assert.ok(!events.filters.some((filter) => filter[0] === "in" && filter[1] === "event_type"));
  const messages = harness.queries.find((query) => query.table === "ops_registration_messages");
  assert.deepEqual(messages.filters, [
    ["eq", "task_id", "task-1"],
    ["eq", "template_key", "admission_application"],
    ["eq", "claim_active", true],
  ]);
  assert.equal(messages.limit, 1);
  const tracks = harness.queries.find((query) => query.table === "ops_registration_subject_tracks");
  assert.deepEqual(tracks.filters, [
    ["eq", "task_id", "task-1"],
    ["is", "archived_at", null],
    ["in", "active_level_tests.status", ["scheduled", "in_progress"]],
    ["in", "level_test_history.status", ["completed", "absent", "canceled"]],
    ["in", "active_consultations.status", ["waiting", "scheduled"]],
    ["in", "consultation_history.status", ["completed", "canceled"]],
  ]);
  assert.match(tracks.columns, /active_level_tests:ops_registration_level_tests\(id,/);
  assert.match(tracks.columns, /level_test_history:ops_registration_level_tests\(id,/);
  assert.match(tracks.columns, /active_consultations:ops_registration_consultations\(id,/);
  assert.match(tracks.columns, /consultation_history:ops_registration_consultations\(id,/);
  assert.doesNotMatch(tracks.columns, /enrollments:ops_registration_enrollments\(id,/);
  assert.equal(harness.queries.some((query) => [
    "ops_registration_level_tests", "ops_registration_consultations",
  ].includes(query.table)), false);
  assert.equal(harness.queries.filter(
    (query) => query.table === "ops_registration_enrollments",
  ).length, 2);
  assert.deepEqual(measures, [{ name: "registration:case-detail", cacheHit: false, queryCount: 10, ok: true }]);
  assert.ok(performanceCalls.some((entry) => entry[0] === "measure" && entry[1] === "registration:case-detail"));

  const cached = await service.loadCaseDetail("task-1", "viewer-1");
  assert.strictEqual(cached, detail);
  assert.equal(harness.queries.length, 9);
  assert.deepEqual(measures.at(-1), {
    name: "registration:case-detail", cacheHit: true, queryCount: 0, ok: true,
  });
  const detailPerformanceMeasures = performanceCalls.filter((entry) => entry[0] === "measure" && entry[1] === "registration:case-detail");
  assert.equal(detailPerformanceMeasures.length, 2);
  assert.notEqual(detailPerformanceMeasures[0][2], detailPerformanceMeasures[1][2]);
  assert.notEqual(detailPerformanceMeasures[0][3], detailPerformanceMeasures[1][3]);
});

test("detail caches are viewer-scoped, rejected reads are removed, and clear ignores stale completions", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  let fail = true;
  const harness = createClient({
    queryHandler(query) {
      if (fail) return { data: null, error: new Error("temporary") };
      return detailRows(query.table);
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());

  await assert.rejects(service.loadCaseDetail("task-1", "viewer-1"), /temporary/);
  fail = false;
  await service.loadCaseDetail("task-1", "viewer-1");
  const afterViewerOne = harness.queries.length;
  await service.loadCaseDetail("task-1", "viewer-2");
  assert.equal(harness.queries.length, afterViewerOne + 9);

  service.clearCaches();
  await service.loadCaseDetail("task-1", "viewer-1");
  assert.equal(harness.queries.length, afterViewerOne + 18);
});

test("registration option loader starts five reads, includes schools, excludes students and inactive rows", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const gates = new Map(["profiles", "classes", "textbooks", "teacher_catalogs", "academic_schools"].map((table) => [table, deferred()]));
  const rows = {
    profiles: [{ id: "director-1", name: "합성인물01", email: "director@test", role: "admin", login_id: "director" }],
    classes: [
      { id: "class-1", name: "고1 영어", subject: "영어", grade: "고1", teacher: "교사", room: "1", textbook_ids: ["book-1"], status: "운영" },
      { id: "class-2", name: "폐강", subject: "영어", grade: "고1", teacher: "교사", room: "2", textbook_ids: [], status: "폐강" },
    ],
    textbooks: [
      { id: "book-1", title: "교재", publisher: "출판사", subject: "영어", status: "사용" },
      { id: "book-2", title: "미사용", publisher: "출판사", subject: "영어", status: "미사용" },
    ],
    teacher_catalogs: [{ id: "teacher-1", name: "교사", subjects: ["영어"], is_visible: true, sort_order: 1, profile_id: "director-1", account_email: "director@test" }],
    academic_schools: [
      { id: "school-high-2", name: "한빛고", category: "highschool", sort_order: 2 },
      { id: "school-high-1", name: "가람고", category: "high", sort_order: 1 },
    ],
  };
  const harness = createClient({
    queryHandler(query) {
      return gates.get(query.table).promise.then(() => ({ data: rows[query.table], error: null }));
    },
  });
  const measures = [];
  const service = createRegistrationTrackService(harness.client, readyOptions({
    recordMeasure: (entry) => measures.push({ ...entry }),
  }));

  const load = service.loadWorkspaceOptionData({ viewerId: "viewer-1" });
  await Promise.resolve();
  assert.equal(harness.getMaxActiveQueries(), 5);
  assert.deepEqual(harness.queries.map((query) => query.table).sort(), [
    "academic_schools", "classes", "profiles", "teacher_catalogs", "textbooks",
  ]);
  assert.ok(!harness.queries.some((query) => query.table === "students"));
  for (const query of harness.queries) {
    assert.doesNotMatch(query.columns, /schedule_plan|student_ids|waitlist_ids/);
  }
  for (const gate of gates.values()) gate.resolve();
  const result = await load;

  assert.equal(result.directorCatalogStatus, "authoritative");
  assert.equal(result.students.length, 0);
  assert.deepEqual(Array.from(result.classes, (row) => row.id), ["class-1"]);
  assert.deepEqual(Array.from(result.textbooks, (row) => row.id), ["book-1"]);
  assert.deepEqual(Array.from(result.schools, (school) => ({ ...school })), [
    { id: "school-high-2", name: "한빛고", category: "highschool", sortOrder: 2 },
    { id: "school-high-1", name: "가람고", category: "high", sortOrder: 1 },
  ]);
  assert.equal(result.schoolCatalogStatus, "authoritative");
  assert.equal(result.schoolCatalogError, null);
  assert.equal(harness.queries.find((query) => query.table === "academic_schools").columns, "id,name,category,sort_order");
  assert.deepEqual(measures, [{
    name: "registration:option-summary", cacheHit: false, queryCount: 5, ok: true,
  }]);
});

test("assigned science consultation class loader filters canonical inactive rows and bounds its consultation cache", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  let now = 1_000;
  const harness = createClient({
    queryHandler(query) {
      assert.equal(query.table, "classes");
      return {
        data: [
          { id: "science-active", name: "고1 과학", subject: "과학", grade: "고1", teacher: "과학교사", room: "4", status: "운영" },
          { id: "science-ended", name: "종강 과학", subject: "과학", grade: "고2", teacher: "과학교사", room: "5", status: "종료" },
          { id: "science-archived", name: "보관 과학", subject: "과학", grade: "고3", teacher: "과학교사", room: "7", status: "종강" },
          { id: "math-leak", name: "수학", subject: "수학", grade: "고1", teacher: "수학교사", room: "6", status: "운영" },
        ],
        error: null,
      };
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions({ now: () => now }));

  const first = await service.loadAssignedScienceConsultationClassOptions({ viewerId: "science-teacher", consultationId: "consultation-1" });
  const cached = await service.loadAssignedScienceConsultationClassOptions({ viewerId: "science-teacher", consultationId: "consultation-1" });

  assert.strictEqual(cached, first);
  assert.deepEqual(JSON.parse(JSON.stringify(first)), [{
    id: "science-active",
    label: "고1 과학",
    meta: "고1 · 과학교사",
    subject: "과학",
    grade: "고1",
    teacher: "과학교사",
    room: "4",
    schedule: "",
    studentIds: [],
    waitlistIds: [],
    textbookIds: [],
  }]);
  assert.equal(harness.queries.length, 1);
  assert.equal(harness.queries[0].columns, "id,name,subject,grade,teacher,room,status");
  assert.deepEqual(harness.queries[0].filters, [["eq", "subject", "과학"]]);
  assert.equal(harness.rpcCalls.length, 0);

  now += 60_001;
  await service.loadAssignedScienceConsultationClassOptions({ viewerId: "science-teacher", consultationId: "consultation-1" });
  assert.equal(harness.queries.length, 2);
  await service.loadAssignedScienceConsultationClassOptions({ viewerId: "science-teacher", consultationId: "consultation-2" });
  assert.equal(harness.queries.length, 3, "같은 viewer라도 다른 상담은 별도 cache key를 사용한다");
  await service.loadAssignedScienceConsultationClassOptions({ viewerId: "science-teacher", consultationId: "consultation-1", force: true });
  assert.equal(harness.queries.length, 4);
  await assert.rejects(
    async () => service.loadAssignedScienceConsultationClassOptions({ viewerId: "", consultationId: "consultation-1" }),
    /non-empty viewer ID/i,
  );
  await assert.rejects(
    async () => service.loadAssignedScienceConsultationClassOptions({ viewerId: "science-teacher", consultationId: "" }),
    /non-empty consultation ID/i,
  );
  assert.equal(harness.queries.length, 4, "viewer 또는 assigned 상담이 없으면 class request를 만들지 않는다");
});

test("option fallback is partial, option errors are explicit, and failed measures still close", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const measures = [];
  const missingColumn = { code: "42703", message: "column is missing" };
  const harness = createClient({
    queryHandler(query) {
      if (query.table === "teacher_catalogs" && query.columns.includes("profile_id")) {
        return { data: null, error: missingColumn };
      }
      return { data: [], error: null };
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions({
    recordMeasure: (entry) => measures.push({ ...entry }),
  }));
  const partial = await service.loadWorkspaceOptionData({ viewerId: "viewer-1" });
  assert.equal(partial.directorCatalogStatus, "partial");
  assert.equal(partial.schemaReady, true);

  const denied = new Error("permission denied");
  const deniedHarness = createClient({
    queryHandler(query) {
      if (query.table === "profiles") return { data: null, error: denied };
      return { data: [], error: null };
    },
  });
  const deniedMeasures = [];
  const deniedService = createRegistrationTrackService(deniedHarness.client, readyOptions({
    recordMeasure: (entry) => deniedMeasures.push({ ...entry }),
  }));
  const result = await deniedService.loadWorkspaceOptionData({ viewerId: "viewer-2" });
  assert.equal(result.directorCatalogStatus, "error");
  assert.equal(result.schemaReady, false);
  assert.match(result.error, /permission denied/);
  assert.deepEqual(deniedMeasures, [{
    name: "registration:option-summary", cacheHit: false, queryCount: 5, ok: true,
  }]);
});

test("school catalog failure does not fail required registration options", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const harness = createClient({ queryHandler(query) {
    if (query.table === "academic_schools") return { data: null, error: new Error("school denied") };
    return { data: [], error: null };
  } });
  const service = createRegistrationTrackService(harness.client, readyOptions());
  const result = await service.loadWorkspaceOptionData({ viewerId: "viewer-1" });
  assert.equal(result.schemaReady, true);
  assert.equal(result.error, null);
  assert.equal(result.schoolCatalogStatus, "error");
  assert.match(result.schoolCatalogError, /school denied/);
  assert.deepEqual(Array.from(result.schools), []);
});

test("all authenticated Task 3 wrappers use exact RPC names, stable keys, and nullable UUIDs", async () => {
  const { createRegistrationTrackService, createRegistrationMutationRequestKey } = await loadFactory();
  const enrollmentRow = {
    id: "enrollment-1", track_id: "track-1", student_id: null,
    admission_batch_id: "batch-1", class_id: "class-1", textbook_id: null,
    class_start_date: null, class_start_session_key: null, class_start_session: null,
    status: "enrolled", makeedu_registered: true, roster_active: true,
    roster_released_at: null, roster_release_reason: null,
    roster_release_source_task_id: null, roster_release_kind: null, sort_order: 0,
  };
  const harness = createClient({
    rpcHandler(name) {
      if (name === "save_registration_enrollment_rows") {
        return { data: { track_id: "track-1", rows: [enrollmentRow] }, error: null };
      }
      if (name === "complete_registration_admission_batch") {
        return { data: {
          batch: { id: "batch-1", task_id: "task-1", revision_number: 1, status: "completed", invoice_sent_at: "i", payment_confirmed_at: "p", created_at: "c", updated_at: "u" },
          enrollments: [enrollmentRow],
        }, error: null };
      }
      if (name === "complete_registration_consultation") {
        return { data: {
          consultation: { id: "consultation-1", status: "completed", outcome: "waiting" },
          track: { id: "track-1", task_id: "task-1", subject: "영어", pipeline_status: "waiting" },
        }, error: null };
      }
      return { data: { ok: true }, error: null };
    },
  });
  let mutationInvalidations = 0;
  const service = createRegistrationTrackService(harness.client, readyOptions({
    onMutationSuccess: () => { mutationInvalidations += 1; },
  }));
  const key = "request-key";

  await service.createRegistrationCase({ studentName: "합성인물02", schoolGrade: "고1", schoolName: "중앙여고", parentPhone: REGISTRATION_SYNTHETIC_PHONES.parent, studentPhone: "", campus: "본관", inquiryAt: "2026-07-12T01:00:00Z", subjects: ["영어", "수학"], requestNote: "", priority: "normal", requestKey: key });
  await service.syncRegistrationCaseSubjects({ taskId: "task-1", subjects: ["영어"], expectedSubjects: ["영어"], requestKey: key });
  await service.updateRegistrationCaseCommon({ taskId: "task-1", studentName: "합성인물02", schoolGrade: "고1", schoolName: "", parentPhone: REGISTRATION_SYNTHETIC_PHONES.parent, studentPhone: "", campus: "본관", inquiryAt: "   ", requestNote: "", priority: "normal", expectedCommonRevision: 3, requestKey: key });
  await service.routeRegistrationInquiry({ trackId: "track-1", destination: "waiting", waitingKind: "current_term_opening", classId: "", requestKey: key });
  await service.assignRegistrationTrackDirector({ trackId: "track-1", directorProfileId: "", assignmentSource: "manual", ruleKey: "", expectedCommonRevision: 3, requestKey: key });
  await service.saveRegistrationSharedAppointment({ appointmentId: "", taskId: "task-1", kind: "level_test", scheduledAt: "2026-07-13T01:00:00Z", place: "본관", trackIds: ["track-1"], replaceRemaining: false, expectedNotificationRevision: 0, requestKey: key });
  await service.cancelRegistrationAppointment({ appointmentId: "appointment-1", expectedNotificationRevision: 1, reason: "변경", requestKey: key });
  await service.startRegistrationLevelTestAttempt({ attemptId: "attempt-1", requestKey: key });
  await service.completeRegistrationLevelTestAttempt({ attemptId: "attempt-1", status: "completed", materialLink: "https://drive.test", requestKey: key });
  await service.closeRegistrationLevelTestTrack({ trackId: "track-1", reason: "종료", requestKey: key });
  await service.completeRegistrationConsultation({ consultationId: "consultation-1", outcome: "waiting", waitingKind: "next_term_opening", classId: "", requestKey: key });
  await service.transitionRegistrationWaiting({ trackId: "track-1", action: "change_waiting_kind", waitingKind: "current_term_opening", classId: "", retakeDecision: "", reason: "", requestKey: key });
  await service.routeRegistrationEnrollmentDecision({ trackId: "track-1", destination: "waiting", waitingKind: "current_term_opening", classId: "", reason: "", requestKey: key });
  const saved = await service.saveRegistrationEnrollmentRows({ trackId: "track-1", rows: [{ id: "", classId: "class-1", textbookId: "", classStartDate: "", classStartSessionKey: "", classStartLessonSessionId: "10000000-0000-4000-8000-000000000011", classStartSession: "", sortOrder: 0 }], requestKey: key });
  await service.claimRegistrationAdmissionMessage({ taskId: "task-1", messageRequestKey: "message-key" });
  await service.reconcileRegistrationAdmissionMessage({ messageId: "message-1", resolution: "accepted", providerEvidence: { observedState: "accepted", providerMessageId: "provider-1" }, reason: "확인", requestKey: key });
  await service.releaseRegistrationAdmissionMessageRetry({ messageId: "message-1", providerEvidence: { observedState: "closed", lookupRequestKey: "message-key" }, reason: "재발송", requestKey: key });
  await service.markRegistrationAdmissionNoticeSent({ taskId: "task-1", messageRequestKey: "message-key", requestKey: key });
  await service.startRegistrationAdmissionBatch({ taskId: "task-1", trackIds: ["track-1"], enrollmentIds: ["enrollment-1"], requestKey: key });
  await service.setRegistrationEnrollmentMakeedu({ enrollmentId: "enrollment-1", registered: true, requestKey: key });
  await service.advanceRegistrationAdmissionBatch({ batchId: "batch-1", action: "invoice_sent", requestKey: key });
  await service.cancelRegistrationAdmissionBatch({ batchId: "batch-1", resolutions: [], reason: "취소", requestKey: key });
  const completed = await service.completeRegistrationAdmissionBatch({ batchId: "batch-1", requestKey: key });
  await service.cancelRegistrationEnrollment({ enrollmentId: "enrollment-1", destination: "", waitingKind: "", classId: "", reason: "취소", requestKey: key });
  await service.resolveRegistrationMigrationReview({ taskId: "task-1", assignments: [], trackStates: [], requestKey: key });
  await service.reopenRegistrationTrack({ trackId: "track-1", destination: "inquiry", reason: "재개", requestKey: key });
  await service.setStudentClassRosterMode({ studentId: "student-1", classId: "class-1", nextMode: "enrolled", expectedMode: "removed", memo: "등록" });

  assert.deepEqual(harness.rpcCalls.map(([name]) => name), [
    "create_registration_case", "sync_registration_case_subjects_v2", "update_registration_case_common",
    "route_registration_inquiry", "assign_registration_track_director",
    "save_registration_appointment_details_v1", "cancel_registration_appointment",
    "start_registration_level_test_attempt", "complete_registration_level_test_attempt",
    "close_registration_level_test_track", "complete_registration_consultation",
    "transition_registration_waiting", "route_registration_enrollment_decision",
    "save_registration_enrollment_rows", "claim_registration_admission_message",
    "reconcile_registration_admission_message", "release_registration_admission_message_retry",
    "mark_registration_admission_notice_sent", "start_registration_admission_batch",
    "set_registration_enrollment_makeedu", "advance_registration_admission_batch",
    "cancel_registration_admission_batch", "complete_registration_admission_batch",
    "cancel_registration_enrollment", "resolve_registration_migration_review",
    "reopen_registration_track", "set_student_class_roster_mode",
  ]);
  assert.equal(harness.rpcCalls[4][1].p_director_profile_id, null);
  assert.equal(harness.rpcCalls[2][1].p_school_name, null);
  assert.equal(harness.rpcCalls[2][1].p_student_phone, null);
  assert.equal(harness.rpcCalls[2][1].p_inquiry_at, null);
  assert.equal(harness.rpcCalls[2][1].p_request_note, null);
  assert.equal(harness.rpcCalls[5][1].p_appointment_id, null);
  assert.equal(harness.rpcCalls[10][1].p_class_id, null);
  assert.equal(harness.rpcCalls[13][1].p_rows[0].id, null);
  assert.equal(harness.rpcCalls[13][1].p_rows[0].textbookId, null);
  assert.equal(harness.rpcCalls[13][1].p_rows[0].classStartLessonSessionId, "10000000-0000-4000-8000-000000000011");
  assert.equal(JSON.stringify(harness.rpcCalls[24][1].p_assignments), JSON.stringify({ assignments: [], trackStates: [] }));
  assert.equal("p_track_states" in harness.rpcCalls[24][1], false);
  assert.equal(harness.rpcCalls[23][1].p_destination, null);
  assert.equal(saved.rows[0].trackId, "track-1");
  assert.equal(saved.rows[0].textbookId, null);
  assert.equal(completed.batch.taskId, "task-1");
  assert.equal(completed.enrollments[0].makeeduRegistered, true);
  assert.equal(createRegistrationMutationRequestKey("save", "track-1"), "save:track-1:uuid-from-crypto");
  assert.equal(mutationInvalidations, 27, "every successful registration RPC must invalidate parent consumers");
});

test("enrollment save omits a legacy schedule identifier from the normalized lesson-session field", async () => {
  // Production break caught: a legacy schedule's non-UUID identifier reaches
  // the enrollment RPC and is rejected as registration_enrollment_rows_invalid.
  const { createRegistrationTrackService } = await loadFactory();
  const harness = createClient({
    rpcHandler(name) {
      assert.equal(name, "save_registration_enrollment_rows");
      return { data: { track_id: "track-1", rows: [] }, error: null };
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());

  await service.saveRegistrationEnrollmentRows({
    trackId: "track-1",
    rows: [{
      classId: "10000000-0000-4000-8000-000000000001",
      classStartDate: "2026-08-19",
      classStartSessionKey: "legacy:2026-08-19:1",
      classStartLessonSessionId: "legacy:2026-08-19:1",
      classStartSession: "1회차",
      sortOrder: 0,
    }],
    requestKey: "enrollment-legacy-session-id",
  });

  assert.equal(harness.rpcCalls[0][1].p_rows[0].classStartLessonSessionId, null);
});

test("admission completion uses the injected post-commit public cache invalidator", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const enrollment = {
    id: "enrollment-1", track_id: "track-1", student_id: null,
    admission_batch_id: "batch-1", class_id: "class-1", textbook_id: null,
    class_start_date: null, class_start_session_key: null, class_start_session: null,
    status: "enrolled", makeedu_registered: true, roster_active: true,
    roster_released_at: null, roster_release_reason: null,
    roster_release_source_task_id: null, roster_release_kind: null, sort_order: 0,
  };
  const harness = createClient({
    rpcHandler(name) {
      assert.equal(name, "complete_registration_admission_batch");
      return {
        data: {
          batch: { id: "batch-1", task_id: "task-1", revision_number: 1, status: "completed", invoice_sent_at: "i", payment_confirmed_at: "p", created_at: "c", updated_at: "u" },
          enrollments: [enrollment],
        },
        error: null,
      };
    },
  });
  const calls = [];
  const service = createRegistrationTrackService(harness.client, readyOptions({
    invalidatePublicClassesCacheAfterMutation: async (client, reason) => {
      calls.push([client, reason]);
      return { status: "pending", reason, requestId: "refresh-1" };
    },
  }));

  const result = await service.completeRegistrationAdmissionBatch({
    batchId: "batch-1",
    requestKey: "complete-batch",
  });

  assert.deepEqual(calls, [[harness.client, "class"]]);
  assert.deepEqual(result.publicClassesCacheRefresh, {
    status: "pending", reason: "class", requestId: "refresh-1",
  });
});

test("first lesson source serialization sends regular sentinel as null and maps the exact response key", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const sourceObservationId = "74000000-0000-4000-8000-000000000001";
  const persistedSourceObservationId = sourceObservationId;
  const rows = [{
    classId: "74000000-0000-4000-8000-000000000010",
    textbookId: null,
    classStartDate: "2026-08-17",
    classStartSessionKey: "legacy:2026-08-17:1",
    classStartLessonSessionId: null,
    classStartSession: "청강 회차",
    classStartSourceObservationId: sourceObservationId,
    sortOrder: 0,
  }, {
    classId: "74000000-0000-4000-8000-000000000020",
    textbookId: null,
    classStartDate: "2026-08-24",
    classStartSessionKey: "regular:2026-08-24:2",
    classStartLessonSessionId: "74000000-0000-4000-8000-000000000021",
    classStartSession: "2회차",
    classStartSourceObservationId: "",
    sortOrder: 1,
  }];
  const harness = createClient({
    rpcHandler(name, args) {
      assert.equal(name, "save_registration_enrollment_details_guarded_v2");
      return { data: {
        trackId: "74000000-0000-4000-8000-000000000030",
        workflowStatus: "enrollment_requested", workflowRevision: 2,
        workflowStatusEnteredAt: "2026-10-13T09:00:00Z", statusChanged: true,
        externalReconciliationRequired: false,
        rows: args.p_rows.map((row, index) => ({ ...row, id: row.id || row.classId,
          textbookIds: row.textbookIds || (row.textbookId ? [row.textbookId] : []),
          ...(index === 0 ? { classStartSourceObservationId: persistedSourceObservationId } : {}) })),
      }, error: null };
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());

  const result = await service.saveRegistrationEnrollmentDetails({
    trackId: "74000000-0000-4000-8000-000000000030",
    rows,
    expectedRows: [],
    expectedWorkflowRevision: 1,
    requestKey: "first-lesson-source",
  });

  assert.equal(harness.rpcCalls[0][1].p_rows[0].classStartSourceObservationId, sourceObservationId);
  assert.equal(harness.rpcCalls[0][1].p_rows[1].classStartSourceObservationId, null);
  assert.equal(result.rows[0].classStartSourceObservationId, persistedSourceObservationId, "response hydration owns the reopened source id");
  assert.equal(result.rows[1].classStartSourceObservationId, null);
  assert.equal(result.rows[0].classStartSessionKey, "legacy:2026-08-17:1");
});

test("registration core legacy bridge reads only stable source event IDs", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const harness = createClient({
    rpcHandler(name, args) {
      assert.equal(name, "list_registration_legacy_source_ids_v1");
      assert.deepEqual({ ...args }, { p_task_id: "task-1" });
      return {
        data: {
          taskId: "task-1",
          sourceEventIds: ["event-1", "event-2", "", null],
          title: "must-not-leak",
        },
        error: null,
      };
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());

  assert.deepEqual(
    Array.from(await service.listRegistrationLegacySourceIds("task-1")),
    ["event-1", "event-2"],
  );
  assert.equal(harness.queries.length, 0);
});

test("consultation completion maps canonical readiness from camel-case RPC rows", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const harness = createClient({
    rpcHandler(name) {
      assert.equal(name, "complete_registration_consultation");
      return {
        data: {
          consultation: {
            id: "consultation-1",
            trackId: "track-1",
            appointmentId: null,
            mode: "phone",
            status: "completed",
            directorProfileId: "director-1",
            readyAt: "2026-07-12T01:00:00Z",
            readySource: "track_reopened",
            completedAt: "2026-07-12T03:00:00Z",
            outcome: "enrollment",
            createdAt: "2026-07-12T01:30:00Z",
            updatedAt: "2026-07-12T03:00:00Z",
          },
          track: {
            id: "track-1",
            taskId: "task-1",
            subject: "영어",
            status: "enrollment_decided",
            directorProfileId: "director-1",
            directorAssignmentSource: "default",
            directorAssignmentRuleKey: "english:2026:high1",
            waitingKind: "",
            levelTestRetakeDecision: "",
            migrationReviewRequired: false,
            stageEnteredAt: "2026-07-12T03:00:00Z",
            phoneReadyAt: "2026-07-12T01:00:00Z",
            phoneReadySource: "director_resolved",
          },
        },
        error: null,
      };
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());

  const result = await service.completeRegistrationConsultation({
    consultationId: "consultation-1",
    outcome: "enrollment",
    waitingKind: "",
    classId: "",
    requestKey: "consultation-key",
  });

  assert.equal(result.consultation.readyAt, "2026-07-12T01:00:00Z");
  assert.equal(result.consultation.readySource, "track_reopened");
  assert.equal(result.track.phoneReadyAt, "2026-07-12T01:00:00Z");
  assert.equal(result.track.phoneReadySource, "director_resolved");
});

test("initial workflow create uses the exact atomic payload and maps the complete response", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const notificationTargets = [{ appointmentId: "appointment-visit", notificationRevision: 1 }];
  const response = {
    taskId: "task-new",
    commonRevision: 1,
    subjects: ["영어", "수학"],
    tracks: [
      {
        id: "track-english",
        task_id: "task-new",
        subject: "영어",
        pipeline_status: "consultation_waiting",
        director_profile_id: "director-1",
        director_assignment_source: "default",
        director_assignment_rule_key: "english:2026:high1",
        waiting_kind: null,
        level_test_retake_decision: null,
        migration_review_required: false,
        stage_entered_at: "2026-07-12T01:00:00Z",
        phone_ready_at: "2026-07-12T01:00:00Z",
        phone_ready_source: "inquiry",
      },
      {
        id: "track-math",
        taskId: "task-new",
        subject: "수학",
        status: "visit_consultation_scheduled",
        directorProfileId: "director-2",
        directorAssignmentSource: "manual",
        directorAssignmentRuleKey: "override",
        waitingKind: "current_term_opening",
        levelTestRetakeDecision: "required",
        migrationReviewRequired: false,
        stageEnteredAt: "2026-07-12T02:00:00Z",
        phoneReadyAt: null,
        phoneReadySource: "future_source",
      },
    ],
    appointments: [
      {
        id: "appointment-level",
        task_id: "task-new",
        kind: "level_test",
        scheduled_at: "2026-07-14T01:00:00Z",
        place: "본관",
        status: "scheduled",
        notification_revision: 0,
        created_at: "2026-07-12T01:00:00Z",
        updated_at: "2026-07-12T01:00:00Z",
      },
      {
        id: "appointment-visit",
        taskId: "task-new",
        kind: "visit_consultation",
        scheduledAt: "2026-07-15T02:00:00Z",
        place: "상담실",
        status: "scheduled",
        notificationRevision: 1,
        createdAt: "2026-07-12T01:00:00Z",
        updatedAt: "2026-07-12T01:00:00Z",
      },
    ],
    notificationTargets,
  };
  const harness = createClient({
    rpcHandler(name) {
      assert.equal(name, "create_registration_case_with_initial_workflow_v1");
      return { data: response, error: null };
    },
  });
  let mutationInvalidations = 0;
  const service = createRegistrationTrackService(harness.client, readyOptions({
    onMutationSuccess: () => { mutationInvalidations += 1; },
  }));
  const input = {
    studentName: "합성인물02",
    schoolGrade: "고1",
    schoolName: "중앙여고",
    parentPhone: REGISTRATION_SYNTHETIC_PHONES.parent,
    studentPhone: REGISTRATION_SYNTHETIC_PHONES.searchStudent,
    campus: "본관",
    inquiryAt: "2026-07-12T01:00:00Z",
    subjects: ["영어", "수학"],
    requestNote: "상담 요청",
    priority: "high",
    subjectPlans: { 영어: "level_test", 수학: "visit" },
    levelTestAppointment: {
      scheduledAt: "2026-07-14T01:00:00Z",
      place: "본관",
      subjects: ["영어"],
    },
    visitAppointment: {
      scheduledAt: "2026-07-15T02:00:00Z",
      place: "상담실",
      subjects: ["수학"],
    },
    directorOverrides: { 수학: "director-2" },
    requestKey: "  intake-request-key  ",
  };

  const result = await service.createRegistrationCaseWithInitialWorkflow(input);
  const [rpcName, rpcArgs] = harness.rpcCalls[0];

  assert.equal(rpcName, "create_registration_case_with_initial_workflow_v1");
  assert.deepEqual(Object.keys(rpcArgs), [
    "p_student_name",
    "p_school_grade",
    "p_school_name",
    "p_parent_phone",
    "p_student_phone",
    "p_campus",
    "p_inquiry_at",
    "p_subjects",
    "p_request_note",
    "p_priority",
    "p_subject_plans",
    "p_level_test_appointment",
    "p_visit_appointment",
    "p_director_overrides",
    "p_request_key",
  ]);
  assert.deepEqual({ ...rpcArgs }, {
    p_student_name: input.studentName,
    p_school_grade: input.schoolGrade,
    p_school_name: input.schoolName,
    p_parent_phone: input.parentPhone,
    p_student_phone: input.studentPhone,
    p_campus: input.campus,
    p_inquiry_at: input.inquiryAt,
    p_subjects: input.subjects,
    p_request_note: input.requestNote,
    p_priority: input.priority,
    p_subject_plans: input.subjectPlans,
    p_level_test_appointment: input.levelTestAppointment,
    p_visit_appointment: input.visitAppointment,
    p_director_overrides: input.directorOverrides,
    p_request_key: "intake-request-key",
  });
  assert.equal(result.taskId, "task-new");
  assert.equal(result.commonRevision, 1);
  assert.deepEqual(Array.from(result.subjects), ["영어", "수학"]);
  assert.deepEqual(Array.from(result.tracks, (track) => ({ ...track })), [
    {
      id: "track-english",
      taskId: "task-new",
      subject: "영어",
      status: "consultation_waiting",
      workflowStatus: "consultation_requested",
      workflowRevision: 1,
      workflowStatusEnteredAt: "",
      legacy: false,
      directorProfileId: "director-1",
      directorName: "",
      directorAssignmentSource: "default",
      directorAssignmentRuleKey: "english:2026:high1",
      waitingKind: "",
      waitingDetailKind: "",
      waitingDetailClassId: null,
      waitingDetailRetakeDecision: "",
      levelTestRetakeDecision: "",
      migrationReviewRequired: false,
      stageEnteredAt: "2026-07-12T01:00:00Z",
      phoneReadyAt: "2026-07-12T01:00:00Z",
      phoneReadySource: "inquiry",
      ...EMPTY_REGISTRATION_OBSERVATION_SUMMARY,
    },
    {
      id: "track-math",
      taskId: "task-new",
      subject: "수학",
      status: "visit_consultation_scheduled",
      workflowStatus: "consultation_requested",
      workflowRevision: 1,
      workflowStatusEnteredAt: "",
      legacy: false,
      directorProfileId: "director-2",
      directorName: "",
      directorAssignmentSource: "manual",
      directorAssignmentRuleKey: "override",
      waitingKind: "current_term_opening",
      waitingDetailKind: "",
      waitingDetailClassId: null,
      waitingDetailRetakeDecision: "",
      levelTestRetakeDecision: "required",
      migrationReviewRequired: false,
      stageEnteredAt: "2026-07-12T02:00:00Z",
      phoneReadyAt: null,
      phoneReadySource: null,
      ...EMPTY_REGISTRATION_OBSERVATION_SUMMARY,
    },
  ]);
  assert.deepEqual(Array.from(result.appointments, (appointment) => ({ ...appointment })), [
    {
      id: "appointment-level",
      taskId: "task-new",
      kind: "level_test",
      scheduledAt: "2026-07-14T01:00:00Z",
      place: "본관",
      status: "scheduled",
      notificationRevision: 0,
      createdAt: "2026-07-12T01:00:00Z",
      updatedAt: "2026-07-12T01:00:00Z",
    },
    {
      id: "appointment-visit",
      taskId: "task-new",
      kind: "visit_consultation",
      scheduledAt: "2026-07-15T02:00:00Z",
      place: "상담실",
      status: "scheduled",
      notificationRevision: 1,
      createdAt: "2026-07-12T01:00:00Z",
      updatedAt: "2026-07-12T01:00:00Z",
    },
  ]);
  assert.strictEqual(result.notificationTargets, notificationTargets);
  assert.equal(mutationInvalidations, 1);
});

test("atomic initial workflow create rechecks both exact runtime markers before the business RPC", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const cases = [
    {
      name: "subject version 2",
      options: { probeRuntime: async () => ({ mode: "ready", version: 2 }) },
    },
    {
      name: "intake version 2",
      options: { probeIntakeRuntime: async () => ({ available: true, version: 2 }) },
    },
    {
      name: "malformed intake marker",
      options: { probeIntakeRuntime: async () => ({ available: true, version: "1" }) },
    },
    {
      name: "contradictory intake marker",
      options: { probeIntakeRuntime: async () => ({ available: false, version: 1 }) },
    },
    {
      name: "rejected intake probe",
      options: { probeIntakeRuntime: async () => { throw new Error("permission denied") } },
    },
  ];

  for (const entry of cases) {
    const harness = createClient();
    const service = createRegistrationTrackService(harness.client, readyOptions(entry.options));
    await assert.rejects(
      service.createRegistrationCaseWithInitialWorkflow(initialWorkflowCreateInput()),
      undefined,
      entry.name,
    );
    assert.equal(harness.rpcCalls.length, 0, `${entry.name} must not call the business RPC`);
  }
});

test("atomic initial workflow create constrains only level-test places before RPC", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const harness = createClient();
  const service = createRegistrationTrackService(harness.client, readyOptions());
  const levelTestInput = {
    ...initialWorkflowCreateInput(),
    subjectPlans: { 영어: "level_test" },
    levelTestAppointment: {
      scheduledAt: "2026-07-18T01:00:00Z",
      place: "본관 201호",
      subjects: ["영어"],
    },
  };

  await assert.rejects(
    service.createRegistrationCaseWithInitialWorkflow(levelTestInput),
    /registration_level_test_place_invalid/,
  );
  assert.equal(harness.rpcCalls.length, 0);

  await service.createRegistrationCaseWithInitialWorkflow({
    ...levelTestInput,
    levelTestAppointment: { ...levelTestInput.levelTestAppointment, place: "  별관  " },
  });
  assert.equal(harness.rpcCalls[0][1].p_level_test_appointment.place, "별관");

  await service.createRegistrationCaseWithInitialWorkflow({
    ...initialWorkflowCreateInput(),
    subjectPlans: { 영어: "visit" },
    levelTestAppointment: null,
    visitAppointment: {
      scheduledAt: "2026-07-18T02:00:00Z",
      place: "본관 201호",
      subjects: ["영어"],
    },
    requestKey: "visit-free-text",
  });
  assert.equal(harness.rpcCalls[1][1].p_visit_appointment.place, "본관 201호");
});

test("receipt keys are required and maintenance blocks every new mutation before RPC", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const harness = createClient();
  const ready = createRegistrationTrackService(harness.client, readyOptions());

  await assert.rejects(
    ready.updateRegistrationCaseCommon({ requestKey: "   " }),
    /request key/i,
  );
  await assert.rejects(
    ready.createRegistrationCaseWithInitialWorkflow({ requestKey: "   " }),
    /request key/i,
  );
  await assert.rejects(
    ready.claimRegistrationAdmissionMessage({ taskId: "task-1", messageRequestKey: "" }),
    /message request key/i,
  );
  assert.equal(harness.rpcCalls.length, 0);

  const maintenance = createRegistrationTrackService(harness.client, readyOptions({
    probeRuntime: async () => ({ mode: "maintenance", version: 0 }),
  }));
  await assert.rejects(
    maintenance.reopenRegistrationTrack({ trackId: "track-1", destination: "inquiry", reason: "재개", requestKey: "key" }),
    /데이터 전환 중/,
  );
  assert.equal(harness.rpcCalls.length, 0);
});

test("Notion-style fact mutations bypass runtime readiness while process mutations stay guarded", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  let runtimeProbeCalls = 0;
  const harness = createClient({
    rpcHandler(name) {
      if (name === "create_registration_case") {
        return { data: { taskId: "task-1", commonRevision: 1, tracks: [] }, error: null };
      }
      if (name === "sync_registration_case_subjects") {
        return { data: { taskId: "task-1", subjects: [], tracks: [] }, error: null };
      }
      if (name === "update_registration_case_common") {
        return { data: { taskId: "task-1", commonRevision: 2 }, error: null };
      }
      if (name === "set_registration_workflow_status_v1") {
        return { data: {
          trackId: "track-1",
          workflowStatus: "inquiry",
          workflowRevision: 2,
          workflowStatusEnteredAt: "2026-09-01T10:00:00Z",
          enrollmentFinalization: null,
        }, error: null };
      }
      return { data: {}, error: null };
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions({
    probeRuntime: async () => {
      runtimeProbeCalls += 1;
      throw new Error("runtime probe unavailable");
    },
  }));

  await service.createRegistrationCase({
    studentName: "", schoolGrade: "", schoolName: "", parentPhone: "", studentPhone: "",
    campus: "", inquiryAt: "", subjects: [], requestNote: "", priority: "normal", requestKey: "fact-create",
  });
  await service.updateRegistrationCaseCommon({
    taskId: "task-1", studentName: "", schoolGrade: "", schoolName: "", parentPhone: "", studentPhone: "",
    campus: "", inquiryAt: "", requestNote: "", priority: "normal", expectedCommonRevision: 1, requestKey: "fact-common",
  });
  await service.syncRegistrationCaseSubjects({ taskId: "task-1", subjects: [], expectedSubjects: ["영어"], requestKey: "fact-subjects" });
  await service.setRegistrationWorkflowStatus({
    trackId: "track-1", workflowStatus: "inquiry", expectedWorkflowRevision: 1, requestKey: "fact-status",
  });

  assert.equal(runtimeProbeCalls, 0);
  assert.deepEqual(harness.rpcCalls.map(([name]) => name), [
    "create_registration_case",
    "update_registration_case_common",
    "sync_registration_case_subjects_v2",
    "set_registration_workflow_status_v1",
  ]);
  assert.equal(harness.rpcCalls[0][1].p_inquiry_at, null, "blank create inquiryAt must be sent as SQL null");
  assert.equal(harness.rpcCalls[1][1].p_inquiry_at, null, "blank common inquiryAt must be sent as SQL null");

  await assert.rejects(
    service.reopenRegistrationTrack({ trackId: "track-1", destination: "inquiry", reason: "재개", requestKey: "process" }),
    /runtime probe unavailable/,
  );
  assert.equal(runtimeProbeCalls, 1);
});

test("inquiry wall times are serialized as Seoul instants", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const harness = createClient({
    rpcHandler(name) {
      if (name === "create_registration_case") {
        return { data: { taskId: "task-1", commonRevision: 1, tracks: [] }, error: null };
      }
      return { data: { taskId: "task-1", commonRevision: 2 }, error: null };
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());

  await service.createRegistrationCase({
    studentName: "", schoolGrade: "", schoolName: "", parentPhone: "", studentPhone: "",
    campus: "", inquiryAt: "2026-09-01T18:49", subjects: [], requestNote: "", priority: "normal", requestKey: "create-local-time",
  });
  await service.updateRegistrationCaseCommon({
    taskId: "task-1", studentName: "", schoolGrade: "", schoolName: "", parentPhone: "", studentPhone: "",
    campus: "", inquiryAt: "2026-09-01T18:49:29.123456", requestNote: "", priority: "normal", expectedCommonRevision: 1, requestKey: "update-local-time",
  });

  assert.equal(harness.rpcCalls[0][1].p_inquiry_at, "2026-09-01T09:49:00.000Z");
  assert.equal(harness.rpcCalls[1][1].p_inquiry_at, "2026-09-01T18:49:29.123456+09:00");
});

test("all cached registration reads require an authenticated viewer id", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const harness = createClient();
  const service = createRegistrationTrackService(harness.client, readyOptions());

  assert.throws(
    () => service.loadTrackSummaries(["task-1"], ""),
    /viewer id/i,
  );
  assert.throws(
    () => service.loadCaseDetail("task-1", "   "),
    /viewer id/i,
  );
  assert.throws(
    () => service.loadWorkspaceOptionData({ viewerId: "" }),
    /viewer id/i,
  );
  assert.equal(harness.queries.length, 0);
});

test("appointment creation and director default clearing send nullable canonical values", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const harness = createClient();
  const service = createRegistrationTrackService(harness.client, readyOptions());

  await service.saveRegistrationSharedAppointment({
    appointmentId: null,
    taskId: "task-1",
    kind: "level_test",
    scheduledAt: "2026-07-13T01:00:00Z",
    place: "본관",
    trackIds: ["track-1"],
    replaceRemaining: false,
    expectedNotificationRevision: null,
    requestKey: "appointment-key",
  });
  await service.assignRegistrationTrackDirector({
    trackId: "track-1",
    directorProfileId: null,
    assignmentSource: "clear_default",
    ruleKey: null,
    expectedCommonRevision: 3,
    requestKey: "director-key",
  });

  assert.equal(harness.rpcCalls[0][1].p_appointment_id, null);
  assert.equal(harness.rpcCalls[0][1].p_expected_notification_revision, null);
  assert.deepEqual({ ...harness.rpcCalls[1][1] }, {
    p_track_id: "track-1",
    p_director_profile_id: null,
    p_assignment_source: "clear_default",
    p_rule_key: null,
    p_expected_common_revision: 3,
    p_request_key: "director-key",
  });

  const source = await readServiceSource();
  assert.match(source, /expectedNotificationRevision: number \| null/);
  assert.match(source, /appointmentId: string \| null/);
  assert.match(source, /assignmentSource: "default" \| "manual" \| "clear_default"/);
  assert.match(source, /directorProfileId: string \| null/);
  assert.match(source, /ruleKey: string \| null/);
});

test("registration mutations explicitly disable PostgREST automatic retries", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const retryArguments = [];
  const rpcCalls = [];
  const client = {
    from() {
      throw new Error("unexpected table read");
    },
    rpc(name, args) {
      rpcCalls.push([name, args]);
      const response = Promise.resolve({ data: { ok: true }, error: null });
      const builder = {
        retry(enabled) {
          retryArguments.push(enabled);
          return builder;
        },
        then(resolve, reject) {
          return response.then(resolve, reject);
        },
      };
      return builder;
    },
  };
  const service = createRegistrationTrackService(client, readyOptions());

  await service.assignRegistrationTrackDirector({
    trackId: "track-1",
    directorProfileId: "profile-1",
    assignmentSource: "default",
    ruleKey: "academic-director-v1:2026:영어:중1",
    expectedCommonRevision: 2,
    requestKey: "director-default-key",
  });

  assert.deepEqual(rpcCalls.map(([name]) => name), ["assign_registration_track_director"]);
  assert.deepEqual(retryArguments, [false]);
});

test("appointment save constrains only level-test places", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const harness = createClient();
  const service = createRegistrationTrackService(harness.client, readyOptions());
  const common = {
    appointmentId: null,
    taskId: "task-1",
    scheduledAt: "2026-07-13T01:00:00Z",
    trackIds: ["track-1"],
    replaceRemaining: false,
    expectedNotificationRevision: null,
    requestKey: "appointment-key",
  };

  await assert.rejects(
    service.saveRegistrationSharedAppointment({
      ...common,
      kind: "level_test",
      place: "본관 201호",
    }),
    /registration_level_test_place_invalid/,
  );
  assert.equal(harness.rpcCalls.length, 0);

  await service.saveRegistrationSharedAppointment({
    ...common,
    kind: "visit_consultation",
    place: "본관 201호",
  });
  assert.equal(harness.rpcCalls[0][1].p_place, "본관 201호");
});

test("incomplete profile or teacher identity makes the director catalog partial", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const harness = createClient({
    queryHandler(query) {
      if (query.table === "profiles") {
        return { data: [{ id: "profile-1", name: "합성인물01", email: "", role: "", login_id: "" }], error: null };
      }
      if (query.table === "teacher_catalogs") {
        return { data: [{
          id: "teacher-1", name: "교사", subjects: ["영어"], is_visible: true,
          sort_order: 1, profile_id: null, account_email: "",
        }], error: null };
      }
      return { data: [], error: null };
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());

  const result = await service.loadWorkspaceOptionData({ viewerId: "viewer-1" });

  assert.equal(result.directorCatalogStatus, "partial");
  assert.equal(result.schemaReady, true);
});

test("a forced detail refresh cannot be overwritten by the stale request it superseded", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const staleGate = deferred();
  const freshGate = deferred();
  let queryNumber = 0;
  const harness = createClient({
    queryHandler(query) {
      queryNumber += 1;
      const base = detailRows(query.table);
      const stalePhaseOne = queryNumber <= 6;
      const freshPhaseOne = queryNumber > 6 && queryNumber <= 12;
      const gate = stalePhaseOne ? staleGate : freshPhaseOne ? freshGate : null;
      const title = stalePhaseOne || queryNumber > 15 ? "stale title" : "fresh title";
      const result = query.table === "ops_tasks"
        ? { ...base, data: { ...base.data, title } }
        : base;
      return gate ? gate.promise.then(() => result) : result;
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());

  const stale = service.loadCaseDetail("task-1", "viewer-1");
  await Promise.resolve();
  const fresh = service.loadCaseDetail("task-1", "viewer-1", { force: true });
  await Promise.resolve();
  freshGate.resolve();
  assert.equal((await fresh).task.title, "fresh title");
  staleGate.resolve();
  assert.equal((await stale).task.title, "stale title");

  const queryCount = harness.queries.length;
  const cached = await service.loadCaseDetail("task-1", "viewer-1");
  assert.equal(cached.task.title, "fresh title");
  assert.equal(harness.queries.length, queryCount);
});

test("public service source exposes typed aliases and excludes server-only or cross-workflow RPCs", async () => {
  const source = await readServiceSource();
  for (const typeName of [
    "OpsRegistrationTrackSummary", "OpsRegistrationCaseDetail", "OpsRegistrationAppointment",
    "OpsRegistrationLevelTest", "OpsRegistrationConsultation", "OpsRegistrationAdmissionBatch",
    "OpsRegistrationEnrollment", "OpsRegistrationTrackEvent", "RegistrationCommonUpdateResponse",
    "RegistrationAdmissionMessageClaimResponse", "RegistrationAdmissionProviderEvidence",
    "RegistrationAppointmentMutationResponse", "RegistrationEnrollmentRowsSaveResponse",
    "RegistrationConsultationCompletionResponse", "RegistrationAdmissionBatchCompletionResponse",
    "RegistrationPhoneReadySource", "RegistrationCaseCreateWithInitialWorkflowInput",
    "RegistrationCaseCreateWithInitialWorkflowResponse", "StudentClassRosterModeResponse",
  ]) {
    assert.match(source, new RegExp(`export type ${typeName}`));
  }
  assert.doesNotMatch(source, /FinalizationResponse|finalize_registration_admission_message/);
  assert.doesNotMatch(source, /complete_ops_withdrawal_roster_transition|complete_ops_transfer_roster_transition/);
  assert.match(source, /export \{ probeRegistrationSubjectTrackRuntime \}/);
  assert.match(source, /export \{\s*probeRegistrationIntakeWorkflowRuntime,\s*resetRegistrationIntakeWorkflowRuntimeProbe,?\s*\}/);
  assert.match(source, /export type \{ RegistrationIntakeRuntimeState \}/);
  assert.match(source, /phoneReadyAt: string \| null/);
  assert.match(source, /phoneReadySource: RegistrationPhoneReadySource \| null/);
  assert.match(source, /readyAt: string \| null/);
  assert.match(source, /readySource: RegistrationPhoneReadySource \| null/);
  assert.match(source, /export function createRegistrationCaseWithInitialWorkflow/);
});

test("science registration database contract preserves public RPC signatures and fail-closed capability writes", async () => {
  const migration = await readFile(
    new URL("../supabase/migrations/20260722100000_registration_science_subject.sql", import.meta.url),
    "utf8",
  );
  const pgTap = await readFile(
    new URL("../supabase/tests/registration_science_subject_test.sql", import.meta.url),
    "utf8",
  );

  assert.match(
    migration,
    /create or replace function public\.create_registration_case_with_initial_workflow_v1\(\s*p_student_name text,[\s\S]*?p_request_key text[\s\S]*?returns jsonb/,
  );
  assert.match(
    migration,
    /create or replace function public\.save_registration_shared_appointment\(\s*p_appointment_id uuid,\s*p_task_id uuid,[\s\S]*?p_request_key text[\s\S]*?returns jsonb/,
  );
  assert.match(
    migration,
    /create or replace function dashboard_private\.create_registration_case_impl\([\s\S]*?registration_subject_unsupported[\s\S]*?assert_registration_subject_enabled/,
  );
  assert.match(
    migration,
    /create or replace function dashboard_private\.sync_registration_case_subjects_impl\([\s\S]*?registration_subject_unsupported[\s\S]*?assert_registration_subject_enabled/,
  );
  assert.match(
    migration,
    /update_registration_case_common_impl[\s\S]*?exists \([\s\S]*?subject = '과학'[\s\S]*?registration_science_grade_invalid/,
  );
  assert.match(migration, /target_fingerprint/);
  assert.match(migration, /dashboard_private\.ops_registration_mutations/);
  assert.match(migration, /idempotency_key_reused/);
  assert.match(migration, /v_legacy_target_fingerprint jsonb/);
  assert.equal(
    [...migration.matchAll(/v_legacy_target_fingerprint jsonb/g)].length,
    2,
  );
  assert.equal(
    [...migration.matchAll(/v_legacy_target_fingerprint is not null/g)].length,
    2,
  );
  assert.match(
    migration,
    /mutation\.target_fingerprint = v_target_fingerprint[\s\S]*?mutation\.target_fingerprint = v_legacy_target_fingerprint/,
  );
  assert.match(pgTap, /science-legacy-create-replay/);
  assert.match(pgTap, /science-legacy-sync-replay/);
  assert.match(pgTap, /'subjects', '\["\uc218\ud559", "\uc601\uc5b4"\]'::jsonb/);
  assert.match(migration, /registration_subject_removed/);
  assert.match(migration, /write_registration_track_event_v2/);
});

test("unified inquiry save performs one sorted atomic RPC request", async () => {
  const { createRegistrationTrackService } = await loadFactory()
  const harness = createClient({
    rpcHandler(name) {
      assert.equal(name, "save_registration_case_inquiry_v1")
      return {
        data: {
          taskId: "task-1",
          commonRevision: 4,
          tracks: [
            { id: "track-english", task_id: "task-1", subject: "영어", pipeline_status: "inquiry" },
            { id: "track-math", task_id: "task-1", subject: "수학", pipeline_status: "inquiry" },
          ],
        },
        error: null,
      }
    },
  })
  const service = createRegistrationTrackService(harness.client, readyOptions())
  const subjects = ["수학", "영어"]
  const expectedSubjects = ["수학", "영어"]

  const result = await service.saveRegistrationCaseInquiry({
    taskId: "task-1",
    studentName: "합성인물02",
    schoolGrade: "고1",
    schoolName: "중앙여고",
    parentPhone: REGISTRATION_SYNTHETIC_PHONES.parent,
    studentPhone: "",
    campus: "본관",
    inquiryAt: "2026-07-12T01:00:00Z",
    requestNote: "통합 저장",
    priority: "normal",
    subjects,
    expectedCommonRevision: 3,
    expectedSubjects,
    requestKey: "unified-inquiry-save",
  })

  assert.equal(harness.rpcCalls.length, 1)
  assert.deepEqual(JSON.parse(JSON.stringify(harness.rpcCalls[0])), ["save_registration_case_inquiry_v1", {
    p_task_id: "task-1",
    p_student_name: "합성인물02",
    p_school_grade: "고1",
    p_school_name: "중앙여고",
    p_parent_phone: REGISTRATION_SYNTHETIC_PHONES.parent,
    p_student_phone: null,
    p_campus: "본관",
    p_inquiry_at: "2026-07-12T01:00:00Z",
    p_request_note: "통합 저장",
    p_priority: "normal",
    p_expected_common_revision: 3,
    p_expected_subjects: ["영어", "수학"],
    p_subjects: ["영어", "수학"],
    p_request_key: "unified-inquiry-save",
  }])
  assert.deepEqual(subjects, ["수학", "영어"])
  assert.deepEqual(expectedSubjects, ["수학", "영어"])
  assert.deepEqual(result.tracks.map((track) => track.subject), ["영어", "수학"])
})

test("waiting details use their dedicated nullable data-only RPC", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const harness = createClient({
    rpcHandler(name, args) {
      assert.equal(name, "save_registration_waiting_details_v3");
      assert.deepEqual({ ...args }, {
        p_track_id: "track-1",
        p_expected_workflow_revision: 2,
        p_waiting_kind: "current_class",
        p_class_id: "10000000-0000-4000-8000-000000000010",
        p_retake_decision: "required",
        p_request_key: "waiting-details-request",
      });
      return { data: { trackId: "track-1", waitingKind: "current_class", classId: "10000000-0000-4000-8000-000000000010", retakeDecision: "required" }, error: null };
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());

  const result = await service.saveRegistrationWaitingDetails({
    trackId: "track-1",
    waitingKind: "current_class",
    classId: "10000000-0000-4000-8000-000000000010",
    retakeDecision: "required",
    expectedWorkflowRevision: 2,
    requestKey: "waiting-details-request",
  });

  assert.deepEqual({ ...result }, {
    trackId: "track-1",
    waitingKind: "current_class",
    classId: "10000000-0000-4000-8000-000000000010",
    retakeDecision: "required",
  });
});

test("waiting details persist an explicit clear as nullable RPC input", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const harness = createClient({
    rpcHandler(name, args) {
      assert.equal(name, "save_registration_waiting_details_v3");
      assert.deepEqual({ ...args }, {
        p_track_id: "track-1",
        p_expected_workflow_revision: 2,
        p_waiting_kind: null,
        p_class_id: null,
        p_retake_decision: null,
        p_request_key: "waiting-clear-request",
      });
      return { data: { trackId: "track-1", waitingKind: null, classId: null, retakeDecision: null }, error: null };
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());

  const result = await service.saveRegistrationWaitingDetails({
    trackId: "track-1",
    waitingKind: "",
    classId: "",
    retakeDecision: "",
    expectedWorkflowRevision: 2,
    requestKey: "waiting-clear-request",
  });

  assert.deepEqual({ ...result }, {
    trackId: "track-1",
    waitingKind: "",
    classId: "",
    retakeDecision: "",
  });
});

test("level-test results use their dedicated data-only RPC", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const harness = createClient({
    rpcHandler(name, args) {
      assert.equal(name, "save_registration_level_test_result_v1");
      assert.deepEqual({ ...args }, {
        p_attempt_id: "attempt-1",
        p_status: "completed",
        p_material_link: "https://drive.test/result",
        p_request_key: "result-request",
      });
      return { data: { attemptId: "attempt-1", trackId: "track-1", status: "completed", materialLink: "https://drive.test/result" }, error: null };
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());

  const result = await service.saveRegistrationLevelTestResult({
    attemptId: "attempt-1",
    status: "completed",
    materialLink: "https://drive.test/result",
    requestKey: "result-request",
  });

  assert.deepEqual({ ...result }, {
    attemptId: "attempt-1",
    trackId: "track-1",
    status: "completed",
    materialLink: "https://drive.test/result",
  });
});

test("consultation records use their dedicated data-only RPC", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const harness = createClient({
    rpcHandler(name, args) {
      assert.equal(name, "save_registration_consultation_details_v1");
      assert.deepEqual({ ...args }, {
        p_consultation_id: "consultation-1",
        p_status: "completed",
        p_outcome: "waiting",
        p_note: "보호자가 다음 학기 반을 요청함",
        p_request_key: "consultation-details-request",
      });
      return { data: { consultationId: "consultation-1", trackId: "track-1", status: "completed", outcome: "waiting", note: "보호자가 다음 학기 반을 요청함" }, error: null };
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());

  const result = await service.saveRegistrationConsultationDetails({
    consultationId: "consultation-1",
    status: "completed",
    outcome: "waiting",
    note: "보호자가 다음 학기 반을 요청함",
    requestKey: "consultation-details-request",
  });

  assert.deepEqual({ ...result }, {
    consultationId: "consultation-1",
    trackId: "track-1",
    status: "completed",
    outcome: "waiting",
    note: "보호자가 다음 학기 반을 요청함",
  });
});


test("enrollment detail save sends and hydrates every selected textbook, including explicit clearing", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const books = ["74000000-0000-4000-8000-000000000041", "74000000-0000-4000-8000-000000000042"];
  const harness = createClient({ rpcHandler(name, args) {
    assert.equal(name, "save_registration_enrollment_details_guarded_v2");
    return { data: { trackId: args.p_track_id, rows: args.p_rows.map(row => ({ ...row, id: row.id || row.classId,
      textbookIds: row.textbookIds || (row.textbookId ? [row.textbookId] : []) })),
      workflowStatus: "inquiry", workflowRevision: 1,
      workflowStatusEnteredAt: "2026-10-13T09:00:00Z", statusChanged: false,
      externalReconciliationRequired: false,
    }, error: null };
  } });
  const service = createRegistrationTrackService(harness.client, readyOptions());
  for (const selected of [books, []]) {
    const result = await service.saveRegistrationEnrollmentDetails({
      trackId: "74000000-0000-4000-8000-000000000030",
      rows: [{ classId: "74000000-0000-4000-8000-000000000010", textbookIds: selected, sortOrder: 0 }],
      expectedRows: [], expectedWorkflowRevision: 1,
      requestKey: `textbooks-${selected.length}`,
    });
    assert.deepEqual(Array.from(harness.rpcCalls.at(-1)[1].p_rows[0].textbookIds), selected);
    assert.deepEqual(Array.from(result.rows[0].textbookIds), selected);
    assert.equal(result.rows[0].textbookId, selected[0] ?? null);
  }
  const legacy = await service.saveRegistrationEnrollmentDetails({
    trackId: "74000000-0000-4000-8000-000000000030",
    rows: [{ classId: "74000000-0000-4000-8000-000000000010", textbookId: books[0], sortOrder: 0 }],
    expectedRows: [], expectedWorkflowRevision: 1,
    requestKey: "legacy-textbook",
  });
  assert.deepEqual(Array.from(legacy.rows[0].textbookIds), [books[0]]);
});

test("guarded enrollment save carries the opened snapshot in one RPC and preserves the key after a lost reply", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const calls = [];
  const expectedRows = [{ id: "74000000-0000-4000-8000-000000000099", classId: "74000000-0000-4000-8000-000000000010", sortOrder: 0 }];
  const input = { trackId: "track-1", rows: expectedRows, expectedRows, expectedWorkflowRevision: 4, requestKey: "guarded-lost-response" };
  const original = JSON.stringify(input);
  const harness = createClient({ rpcHandler(name, args) {
    calls.push([name, args]);
    if (calls.length === 1) return { data: null, error: { code: "NETWORK", message: "reply lost" } };
    return { data: { trackId: "track-1", rows: args.p_rows.map(row => ({ ...row,
      textbookIds: row.textbookIds || (row.textbookId ? [row.textbookId] : []) })), workflowStatus: "enrollment_requested", workflowRevision: 5,
      workflowStatusEnteredAt: "2026-10-13T09:00:00Z", statusChanged: true, externalReconciliationRequired: false }, error: null };
  } });
  const service = createRegistrationTrackService(harness.client, readyOptions());
  await assert.rejects(service.saveRegistrationEnrollmentDetails(input), error => error.code === "NETWORK");
  assert.equal(calls.length, 1, "lost responses are not retried automatically");
  const result = await service.saveRegistrationEnrollmentDetails(input);
  assert.equal(result.workflowStatus, "enrollment_requested");
  assert.equal(result.workflowRevision, 5);
  assert.equal(result.statusChanged, true);
  assert.deepEqual(JSON.parse(JSON.stringify(calls[0])), JSON.parse(JSON.stringify(calls[1])));
  assert.equal(calls[0][0], "save_registration_enrollment_details_guarded_v2");
  assert.equal(calls[0][1].p_expected_workflow_revision, 4);
  assert.equal(calls[0][1].p_expected_rows[0].id, expectedRows[0].id);
  assert.equal(JSON.stringify(input), original, "the opened snapshot remains immutable");
  assert.equal(harness.rpcCalls.some(([name]) => name === "set_registration_workflow_status_v1"), false,
    "a second status RPC would break atomicity");
});

test("guarded enrollment save rejects absent snapshots before RPC and propagates stale SQLSTATE without a fallback write", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const stale = { code: "23514", message: "registration_enrollment_details_refresh_required" };
  const harness = createClient({ rpcHandler() { return { data: null, error: stale }; } });
  const service = createRegistrationTrackService(harness.client, readyOptions());
  await assert.rejects(service.saveRegistrationEnrollmentDetails({ trackId: "track-1", rows: [], requestKey: "no-snapshot" }),
    /registration_enrollment_details_snapshot_required/);
  assert.equal(harness.rpcCalls.length, 0);
  await assert.rejects(service.saveRegistrationEnrollmentDetails({ trackId: "track-1", rows: [], expectedRows: [],
    expectedWorkflowRevision: 2, requestKey: "stale" }), error => error === stale);
  assert.equal(harness.rpcCalls.length, 1);
  assert.equal(harness.rpcCalls[0][0], "save_registration_enrollment_details_guarded_v2");
});

test("guarded enrollment result must match the saved track and include its persisted status revision", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  for (const result of [
    { trackId: "different-track", rows: [], workflowStatus: "enrollment_requested", workflowRevision: 2 },
    { trackId: "track-1", rows: [], workflowStatus: "inquiry", workflowRevision: 0 },
    { trackId: "track-1", rows: [], workflowStatus: "unknown", workflowRevision: 2 },
  ]) {
    const harness = createClient({ rpcHandler: () => ({ data: result, error: null }) });
    const service = createRegistrationTrackService(harness.client, readyOptions());
    await assert.rejects(service.saveRegistrationEnrollmentDetails({ trackId: "track-1", rows: [], expectedRows: [],
      expectedWorkflowRevision: 1, requestKey: "invalid-result" }), /registration_enrollment_details_response_invalid/);
    assert.equal(harness.rpcCalls.length, 1);
  }
});

test("guarded enrollment refuses malformed rows flags timestamps and incoherent revision transitions", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const valid = { trackId: "track-1", rows: [], workflowStatus: "consultation_completed", workflowRevision: 4,
    workflowStatusEnteredAt: "2026-10-13T09:00:00Z", statusChanged: false, externalReconciliationRequired: false };
  for (const response of [
    { ...valid, rows: undefined }, { ...valid, rows: {} }, { ...valid, rows: [null] },
    { ...valid, statusChanged: "false" }, { ...valid, externalReconciliationRequired: "false" },
    { ...valid, workflowRevision: true }, { ...valid, workflowRevision: "4" },
    { ...valid, workflowStatus: "enrollment_requested", statusChanged: true },
    { ...valid, workflowStatus: "enrollment_requested", statusChanged: true, workflowRevision: 19 },
    { ...valid, workflowStatus: "registered", statusChanged: true, workflowRevision: 5 },
    { ...valid, workflowStatus: "enrollment_requested", statusChanged: true, workflowRevision: 5, externalReconciliationRequired: true },
    { ...valid, workflowStatusEnteredAt: "not-a-date" },
  ]) {
    const harness = createClient({ rpcHandler: () => ({ data: response, error: null }) });
    const service = createRegistrationTrackService(harness.client, readyOptions());
    const input = { trackId: "track-1", rows: [], expectedRows: [], expectedWorkflowRevision: 4, requestKey: "malformed" };
    const snapshot = JSON.stringify(input);
    await assert.rejects(service.saveRegistrationEnrollmentDetails(input), /registration_enrollment_details_response_invalid/);
    assert.equal(JSON.stringify(input), snapshot);
    assert.equal(harness.rpcCalls.length, 1);
  }
  for (const response of [valid, { ...valid, workflowStatus: "enrollment_requested", workflowRevision: 5, statusChanged: true }]) {
    const harness = createClient({ rpcHandler: () => ({ data: response, error: null }) });
    const service = createRegistrationTrackService(harness.client, readyOptions());
    const saved = await service.saveRegistrationEnrollmentDetails({ trackId: "track-1", rows: [], expectedRows: [],
      expectedWorkflowRevision: 4, requestKey: "coherent-response" });
    assert.equal(saved.workflowRevision, response.workflowRevision);
  }
});

test("guarded enrollment result preserves submitted row cardinality class identity and canonical IDs", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const request = { classId: "74000000-0000-4000-8000-000000000010", sortOrder: 0 };
  const canonical = { ...request, id: "74000000-0000-4000-8000-000000000099", textbookId: null, textbookIds: [],
    classStartDate: null, classStartSessionKey: null, classStartLessonSessionId: null,
    classStartSession: null, classStartSourceObservationId: null };
  const valid = { trackId: "track-1", rows: [canonical], workflowStatus: "consultation_completed", workflowRevision: 4,
    workflowStatusEnteredAt: "2026-10-13T09:00:00Z", statusChanged: false, externalReconciliationRequired: false };
  for (const rows of [[], [{ ...canonical, classId: "74000000-0000-4000-8000-000000000020" }],
    [{ ...canonical, id: undefined }], [{ ...canonical, id: null }], [{ ...canonical, textbookIds: null }],
    [{ ...canonical, classStartDate: {} }], [{ ...canonical, classStartSessionKey: true }]]) {
    const harness = createClient({ rpcHandler: () => ({ data: { ...valid, rows }, error: null }) });
    const service = createRegistrationTrackService(harness.client, readyOptions());
    const input = { trackId: "track-1", rows: [request], expectedRows: [], expectedWorkflowRevision: 4, requestKey: "bad-rows" };
    const before = JSON.stringify(input);
    await assert.rejects(service.saveRegistrationEnrollmentDetails(input), /registration_enrollment_details_response_invalid/);
    assert.equal(JSON.stringify(input), before);
  }
  for (const response of [valid, { ...valid, rows: [{ ...canonical, id: null }], externalReconciliationRequired: true }]) {
    const harness = createClient({ rpcHandler: () => ({ data: response, error: null }) });
    const service = createRegistrationTrackService(harness.client, readyOptions());
    const saved = await service.saveRegistrationEnrollmentDetails({ trackId: "track-1", rows: [request], expectedRows: [],
      expectedWorkflowRevision: 4, requestKey: "valid-rows" });
    assert.equal(saved.rows.length, 1);
    assert.equal(saved.rows[0].classId, request.classId);
  }
  const source = "74000000-0000-4000-8000-000000000055";
  const correction = { ...request, classStartDate: "2026-08-24", classStartSessionKey: "legacy-source",
    classStartSourceObservationId: source };
  const producer = { ...valid, externalReconciliationRequired: true, rows: [{ ...canonical, ...correction, id: null }] };
  const harness = createClient({ rpcHandler: () => ({ data: producer, error: null }) });
  const service = createRegistrationTrackService(harness.client, readyOptions());
  const saved = await service.saveRegistrationEnrollmentDetails({ trackId: "track-1", rows: [correction], expectedRows: [],
    expectedWorkflowRevision: 4, requestKey: "source-fact-correction" });
  assert.equal(saved.rows[0].classStartSourceObservationId, source);
  assert.equal(saved.rows[0].classStartSession, null, "the final normalizer allows nullable source labels in externalized corrections");
});

test("detail observations keep raw SDK failures private and preserve error identity, sharing and retries", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const privateError = { code: "SYNTHETIC", message: "FAKE_PRIVATE_STUDENT_TOKEN_URL", details: "FAKE_PRIVATE_BODY", hint: "FAKE_PRIVATE_HINT" };
  const outputs = [];
  let fail = true;
  const harness = createClient({ queryHandler: query => query.table === "ops_task_events" && fail
    ? { data: null, error: privateError }
    : schedulingDetailRows(query.table) });
  const service = createRegistrationTrackService(harness.client, readyOptions({
    detailObservation: { now: () => 42, emit: rows => outputs.push(rows) },
  }));
  const pending = service.loadCaseDetail("task-1", "viewer-1", { observationAware: true });
  assert.strictEqual(service.loadCaseDetail("task-1", "viewer-1", { observationAware: true }), pending);
  await assert.rejects(pending, error => error === privateError);
  assert.equal(outputs.length, 1);
  assert.ok(outputs[0].some(row => row.kind === "events" && row.phase === "failure"));
  assert.equal(JSON.stringify(outputs).includes("FAKE_PRIVATE"), false);
  assert.equal(JSON.stringify(outputs).includes("task-1"), false);
  assert.equal(JSON.stringify(outputs).includes("viewer-1"), false);
  for (const row of outputs[0]) assert.deepEqual(Object.keys(row), ["kind", "phase", "elapsedMs"]);
  fail = false;
  const detail = await service.loadCaseDetail("task-1", "viewer-1", { observationAware: true });
  const count = harness.queries.length;
  assert.strictEqual(await service.loadCaseDetail("task-1", "viewer-1", { observationAware: true }), detail);
  assert.equal(harness.queries.length, count);
  assert.equal(outputs.length, 1, "successful retry and cache hit are silent");
});

test("detail observations report an initial-group failure without exposing reminder payloads", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const outputs = [];
  const harness = createClient({
    queryHandler: query => schedulingDetailRows(query.table),
    rpcHandler: () => ({ data: [{ appointment_id: "FAKE_PRIVATE_ID", unexpected: "FAKE_PRIVATE_VALUE" }], error: null }),
  });
  const service = createRegistrationTrackService(harness.client, readyOptions({
    detailObservation: { now: () => 1, emit: rows => outputs.push(rows) },
  }));
  await assert.rejects(service.loadCaseDetail("task-1", "viewer-1"), /registration_customer_reminder_summary_shape_invalid/);
  assert.equal(outputs.length, 1);
  assert.ok(outputs[0].some(row => row.kind === "initial_rows" && row.phase === "failure"));
  assert.equal(outputs[0].some(row => row.kind.startsWith("reminder")), false,
    "the unchanged legacy RPC is observed only through its initial group");
  assert.equal(JSON.stringify(outputs).includes("FAKE_PRIVATE"), false);
});

test("detail observations record final DTO validation failure without making partial detail successful", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const outputs = [];
  const harness = createClient({ queryHandler: query => {
    const result = schedulingDetailRows(query.table);
    return query.table === "ops_registration_subject_tracks"
      ? { ...result, data: result.data.map(row => ({ ...row, subject: "FAKE_PRIVATE_UNSUPPORTED" })) }
      : result;
  } });
  const service = createRegistrationTrackService(harness.client, readyOptions({
    detailObservation: { now: () => 1, emit: rows => outputs.push(rows) },
  }));
  await assert.rejects(service.loadCaseDetail("task-1", "viewer-1"), /registration_subject_unsupported/);
  assert.equal(outputs.length, 1);
  assert.ok(outputs[0].some(row => row.kind === "detail_decode" && row.phase === "failure"));
  assert.equal(JSON.stringify(outputs).includes("FAKE_PRIVATE"), false);
});

test("observation clock and output failures cannot replace a detail error or successful result", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const error = new Error("synthetic business failure");
  for (const observation of [
    { now() { throw new Error("clock unavailable"); }, emit() { assert.fail(); } },
    { now: () => 1, emit() { throw new Error("output unavailable"); } },
  ]) {
    let fail = true;
    const harness = createClient({ queryHandler: query => fail && query.table === "ops_task_events"
      ? { data: null, error } : schedulingDetailRows(query.table) });
    const service = createRegistrationTrackService(harness.client, readyOptions({ detailObservation: observation }));
    await assert.rejects(service.loadCaseDetail("task-1", "viewer-1"), value => value === error);
    fail = false;
    assert.equal((await service.loadCaseDetail("task-1", "viewer-1")).task.id, "task-1");
  }
});

test("enabling detail observations preserves query order, filters, counts, result and microtask scheduling", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const variants = [];
  for (const enabled of [false, true]) {
    const sequence = [];
    const outputs = [];
    let tick = 0;
    let done = false;
    const pulse = () => { tick += 1; if (!done && tick < 1000) queueMicrotask(pulse); };
    const harness = createClient({ queryHandler: query => {
      sequence.push([query.table, tick]);
      return schedulingDetailRows(query.table);
    } });
    const service = createRegistrationTrackService(harness.client, readyOptions({
      detailObservation: enabled ? { now: () => tick, emit: rows => outputs.push(rows) } : undefined,
    }));
    queueMicrotask(pulse);
    try {
      const detail = await service.loadCaseDetail("task-1", "viewer-1", { observationAware: true });
      assert.ok(tick < 1000, "synthetic microtask probe must stay bounded");
      variants.push({ detail: JSON.parse(JSON.stringify(detail)), sequence, ticks: tick,
        queries: harness.queries.map(({ signal, ...query }) => ({ ...query, signalPresent: Boolean(signal) })),
        rpcCalls: harness.rpcCalls });
    } finally { done = true; }
    assert.deepEqual(outputs, []);
  }
  assert.deepEqual(variants[1], variants[0]);
});


test('008 completed class loader preserves full-catalog mapping and column fallback without other tables', async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const classRows = [
    { id: 'active', name: '합성 수업', subject: '영어', grade: '중1', teacher: '합성 교사', room: '101', textbook_ids: ['book'], status: 'active' },
    { id: 'inactive', name: '폐강', status: '폐강' },
    { id: 'no-name', name: '', status: null },
  ];
  const harness = createClient({ queryHandler(query) {
    if (query.table !== 'classes') return { data: [], error: null };
    if (query.columns.includes('status')) return { data: null, error: { code: '42703', message: 'column status does not exist' } };
    return { data: classRows, error: null };
  } });
  const service = createRegistrationTrackService(harness.client, readyOptions());
  assert.throws(() => service.loadCompletedClassOptions({ viewerId: '' }), /사용자|viewer|auth/i);
  const classes = await service.loadCompletedClassOptions({ viewerId: 'actor-a' });
  assert.deepEqual(harness.queries.map(q => q.table), ['classes', 'classes']);
  assert.deepEqual(Array.from(classes, row => row.id), ['active', 'no-name']);
  assert.equal(classes[1].label, 'no-name');
  const full = await service.loadWorkspaceOptionData({ viewerId: 'actor-a' });
  assert.deepEqual(JSON.parse(JSON.stringify(classes)), JSON.parse(JSON.stringify(full.classes)));
  assert.equal(full.schemaReady, true);
  assert.deepEqual(harness.rpcCalls, []);
});

test('008 completed class cache deduplicates per viewer and force ignores older completions', async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const gates = [];
  const harness = createClient({ queryHandler() { const gate = deferred(); gates.push(gate); return gate.promise; } });
  const service = createRegistrationTrackService(harness.client, readyOptions());
  const old = service.loadCompletedClassOptions({ viewerId: 'actor-a' });
  assert.strictEqual(service.loadCompletedClassOptions({ viewerId: 'actor-a' }), old);
  await new Promise(setImmediate);
  const fresh = service.loadCompletedClassOptions({ viewerId: 'actor-a', force: true });
  const other = service.loadCompletedClassOptions({ viewerId: 'actor-b' });
  await new Promise(setImmediate);
  gates[1].resolve({ data: [{ id: 'fresh', name: '현재' }], error: null });
  gates[2].resolve({ data: [{ id: 'other', name: '다른 사용자' }], error: null });
  const current = await fresh;
  assert.equal((await other)[0].id, 'other');
  gates[0].resolve({ data: [{ id: 'old', name: '과거' }], error: null });
  await old;
  assert.strictEqual(await service.loadCompletedClassOptions({ viewerId: 'actor-a' }), current);
  assert.equal(harness.queries.length, 3);
});

test('008 classes failures are uncached and clear prevents stale completion from repopulating cache', async () => {
  const { createRegistrationTrackService } = await loadFactory();
  let fail = true;
  const gate = deferred();
  const harness = createClient({ queryHandler() { return fail ? { data: null, error: new Error('classes unavailable') } : gate.promise; } });
  const service = createRegistrationTrackService(harness.client, readyOptions());
  await assert.rejects(service.loadCompletedClassOptions({ viewerId: 'actor-a' }), /classes unavailable/);
  fail = false;
  const pending = service.loadCompletedClassOptions({ viewerId: 'actor-a' });
  await new Promise(setImmediate);
  service.clearCaches();
  gate.resolve({ data: [{ id: 'class-a' }], error: null });
  await pending;
  await service.loadCompletedClassOptions({ viewerId: 'actor-a' });
  assert.equal(harness.queries.length, 3);
});

test('008 classes deadline allows retry and cannot cache a late success', async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const old = deferred();
  let first = true;
  const harness = createClient({ queryHandler() { if (first) { first = false; return old.promise; } return { data: [{ id: 'fresh' }], error: null }; } });
  const service = createRegistrationTrackService(harness.client, readyOptions({ requestTimeoutMs: 10 }));
  await assert.rejects(service.loadCompletedClassOptions({ viewerId: 'actor-a' }), /registration_class_labels_timeout/);
  assert.equal(harness.queries[0].signal.aborted, true);
  const fresh = await service.loadCompletedClassOptions({ viewerId: 'actor-a' });
  old.resolve({ data: [{ id: 'stale' }], error: null });
  await new Promise(setImmediate);
  assert.strictEqual(await service.loadCompletedClassOptions({ viewerId: 'actor-a' }), fresh);
  assert.equal(fresh[0].id, 'fresh');
  assert.equal(harness.queries.length, 2);
});

test('008 completed class pages preserve labels beyond thirty with explicit request bounds', async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const data = Array.from({ length: 65 }, (_, index) => ({ id: `class-${index}`, name: `수업 ${index}`, status: 'active' }));
  const harness = createClient({ queryHandler(query) {
    return { data: data.slice(query.range[0], query.range[1] + 1), error: null };
  } });
  const service = createRegistrationTrackService(harness.client, readyOptions());
  const result = await service.loadCompletedClassOptions({ viewerId: 'actor-a' });
  assert.deepEqual(Array.from(result, row => row.id), data.map(row => row.id));
  assert.deepEqual(harness.queries.map(query => query.range), [[0, 29], [30, 59], [60, 89]]);
  for (const query of harness.queries) {
    assert.equal(query.table, 'classes');
    assert.equal(query.limit, 30);
    assert.deepEqual(JSON.parse(JSON.stringify(query.order)), [['id', { ascending: true }]]);
    assert.equal(query.retryEnabled, false);
    assert.ok(query.signal instanceof AbortSignal);
  }
});

test('008 later class page failure cannot cache a partial catalog and retry starts from zero', async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const data = Array.from({ length: 31 }, (_, index) => ({ id: `class-${index}`, name: `수업 ${index}` }));
  let fail = true;
  const harness = createClient({ queryHandler(query) {
    if (fail && query.range[0] === 30) return { data: null, error: new Error('second page unavailable') };
    return { data: data.slice(query.range[0], query.range[1] + 1), error: null };
  } });
  const service = createRegistrationTrackService(harness.client, readyOptions());
  await assert.rejects(service.loadCompletedClassOptions({ viewerId: 'actor-a' }), /second page unavailable/);
  fail = false;
  const result = await service.loadCompletedClassOptions({ viewerId: 'actor-a' });
  assert.equal(result.length, 31);
  assert.deepEqual(harness.queries.map(query => query.range[0]), [0, 30, 0, 30]);
  assert.strictEqual(await service.loadCompletedClassOptions({ viewerId: 'actor-a' }), result);
  assert.equal(harness.queries.length, 4);
});

test('008 column fallback restarts class pagination without retaining an earlier partial projection', async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const data = Array.from({ length: 31 }, (_, index) => ({ id: `class-${index}`, name: `현재 ${index}` }));
  const harness = createClient({ queryHandler(query) {
    if (query.columns.endsWith(',status')) return query.range[0] === 0
      ? { data: data.slice(0, 30).map(row => ({ ...row, name: '이전 projection' })), error: null }
      : { data: null, error: { code: '42703', message: 'column status does not exist' } };
    return { data: data.slice(query.range[0], query.range[1] + 1), error: null };
  } });
  const service = createRegistrationTrackService(harness.client, readyOptions());
  const result = await service.loadCompletedClassOptions({ viewerId: 'actor-a' });
  assert.deepEqual(Array.from(result, row => row.label), data.map(row => row.name));
  assert.deepEqual(harness.queries.map(query => query.range[0]), [0, 30, 0, 30]);
  assert.equal(new Set(Array.from(result, row => row.id)).size, 31);
});

test("registration option catalog follows ID keysets past the REST ceiling without fetching private or heavy fields", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const catalog = Array.from({ length: 1_201 }, (_, i) => ({
    id: `class-${String(i + 1).padStart(5, "0")}`,
    name: `합성 수업 ${i + 1}`,
    grade: "중1",
    subject: "영어",
    teacher: "합성 교사",
    room: "본관",
    textbook_ids: [],
    status: "수강",
    schedule_plan: { synthetic: "x".repeat(3_000) },
    student_ids: ["synthetic"],
  }));
  let transferBytes = 0;
  const harness = createClient({
    queryHandler(query) {
      if (query.table !== "classes") return { data: [], error: null };
      const after = query.filters.find(([op]) => op === "gt")?.[2] ?? "";
      const data = catalog.filter((row) => row.id > after).slice(0, query.limit)
        .map((row) => Object.fromEntries(query.columns.split(",").map((field) => [field, row[field]])));
      transferBytes += Buffer.byteLength(JSON.stringify(data));
      return { data, error: null };
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());
  const result = await service.loadWorkspaceOptionData({ viewerId: "viewer-1" });
  assert.equal(result.schemaReady, true);
  assert.equal(result.classes.length, 1_201);
  assert.equal(result.classes.at(-1).id, "class-01201");
  const reads = harness.queries.filter((query) => query.table === "classes");
  assert.equal(harness.queries.length, 45);
  assert.equal(reads.length, 41);
  assert.deepEqual(reads.map((query) => query.limit), Array(41).fill(30));
  assert.deepEqual(reads[0].filters, [["gte", "id", "00000000-0000-0000-0000-000000000000"]]);
  assert.deepEqual(reads[1].filters, [["gt", "id", "class-00030"]]);
  assert.deepEqual(reads.at(-1).filters, [["gt", "id", "class-01200"]]);
  for (const query of reads) {
    assert.deepEqual(Array.from(query.order, ([column, options]) => [column, { ...options }]), [["id", { ascending: true }]]);
    assert.equal(query.range, null);
    assert.doesNotMatch(query.columns, /schedule_plan|student_ids|waitlist_ids/);
  }
  assert.ok(transferBytes < Buffer.byteLength(JSON.stringify(catalog)) / 10);
});

test("registration option catalog fails closed on a later page or on bounded overflow; failed loads are not cached", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const catalog = Array.from({ length: 10_001 }, (_, i) => ({ id: `row-${String(i + 1).padStart(5, "0")}`, name: `Class ${i + 1}` }));
  let failAfterFirst = true;
  const harness = createClient({
    queryHandler(query) {
      if (query.table !== "classes") return { data: [], error: null };
      const after = query.filters.find(([operator]) => operator === "gt")?.[2] ?? "";
      if (failAfterFirst && after) return { data: null, error: { code: "42501", message: "permission denied" } };
      return { data: catalog.filter(({ id }) => id > after).slice(0, query.limit), error: null };
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());
  const failed = await service.loadWorkspaceOptionData({ viewerId: "viewer-1" });
  assert.equal(failed.schemaReady, false);
  assert.match(failed.error, /permission denied/);
  assert.equal(failed.classes.length, 0);
  failAfterFirst = false;
  const overflow = await service.loadWorkspaceOptionData({ viewerId: "viewer-1" });
  assert.equal(overflow.schemaReady, false);
  assert.match(overflow.error, /조회 한도/);
  assert.equal(overflow.classes.length, 0);
  const reads = harness.queries.filter((query) => query.table === "classes");
  assert.equal(reads.length, 336);
  assert.equal(reads.at(-1).limit, 30);
});

test("registration option catalog probes beyond an exactly full 30-row page", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const catalog = Array.from({ length: 30 }, (_, i) => ({ id: `row-${String(i + 1).padStart(2, "0")}`, name: `Class ${i + 1}` }));
  const harness = createClient({
    queryHandler(query) {
      if (query.table !== "classes") return { data: [], error: null };
      const after = query.filters.find(([op]) => op === "gt")?.[2] ?? "";
      return { data: catalog.filter(({ id }) => id > after).slice(0, query.limit), error: null };
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());
  const result = await service.loadWorkspaceOptionData({ viewerId: "viewer-1" });
  assert.equal(result.schemaReady, true);
  assert.equal(result.classes.length, 30);
  const reads = harness.queries.filter((query) => query.table === "classes");
  assert.equal(reads.length, 2);
  assert.deepEqual(reads[1].filters, [["gt", "id", "row-30"]]);
});

test("registration option cache expires after five minutes and remains viewer-scoped and refreshable", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const harness = createClient();
  let now = 42;
  const service = createRegistrationTrackService(harness.client, readyOptions({ now: () => now }));
  await service.loadWorkspaceOptionData({ viewerId: "viewer-1" });
  now += 299_999;
  await service.loadWorkspaceOptionData({ viewerId: "viewer-1" });
  assert.equal(harness.queries.length, 5);
  now += 1;
  await service.loadWorkspaceOptionData({ viewerId: "viewer-1" });
  await service.loadWorkspaceOptionData({ viewerId: "viewer-2" });
  await service.loadWorkspaceOptionData({ viewerId: "viewer-2", force: true });
  service.clearCaches();
  await service.loadWorkspaceOptionData({ viewerId: "viewer-1" });
  assert.equal(harness.queries.length, 25);
});

test("registration option timeout cancels outstanding reads and allows a fresh successful retry", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  let block = true;
  const harness = createClient({
    queryHandler(query) {
      if (!block) return { data: [], error: null };
      return new Promise((resolve) => query.signal.addEventListener("abort", () => {
        resolve({ data: null, error: { message: "aborted" } });
      }, { once: true }));
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions({ requestTimeoutMs: 15 }));
  const failure = await service.loadWorkspaceOptionData({ viewerId: "viewer-1" });
  assert.equal(failure.schemaReady, false);
  assert.match(failure.error, /시간이 초과/);
  assert.equal(harness.getAbortedQueryCount(), 5);
  block = false;
  const success = await service.loadWorkspaceOptionData({ viewerId: "viewer-1" });
  assert.equal(success.schemaReady, true);
  assert.equal(harness.queries.length, 10);
});

function registrationOptionClock() {
  const callbacks = new Map();
  let sequence = 0;
  let time = 0;
  return {
    get now() { return time; },
    setTimeout(callback, delay) {
      const id = ++sequence;
      callbacks.set(id, { at: time + delay, callback });
      return id;
    },
    clearTimeout(id) { callbacks.delete(id); },
    async run(promise) {
      let done = false;
      promise.then(() => { done = true; }, () => { done = true; });
      while (!done) {
        await new Promise(setImmediate); // drain query/Promise continuations before advancing
        if (done) break;
        const [id, job] = [...callbacks.entries()].sort(([, a], [, b]) => a.at - b.at)[0] ?? [];
        assert.ok(job, "a pending catalog run must have a virtual timer");
        callbacks.delete(id);
        time = job.at;
        job.callback();
      }
      assert.equal(callbacks.size, 0, "deadline and aborted page timers are cleaned up");
      return promise;
    },
  };
}

async function registrationOptionLatencyFixture(count, { blockedFirstTable } = {}) {
  const clock = registrationOptionClock();
  const { createRegistrationTrackService } = await loadFactory({
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
  });
  const rows = Array.from({ length: count }, (_, i) => ({ id: `row-${String(i + 1).padStart(5, "0")}`, name: `Class ${i + 1}` }));
  let fastRetry = false;
  const harness = createClient({
    queryHandler(query) {
      return new Promise((resolve) => {
        let timer;
        const onAbort = () => {
          clock.clearTimeout(timer);
          resolve({ data: null, error: { message: "aborted" } });
        };
        query.signal.addEventListener("abort", onAbort, { once: true });
        if (!fastRetry && query.table === blockedFirstTable) return;
        timer = clock.setTimeout(() => {
          query.signal.removeEventListener("abort", onAbort);
          const after = query.filters.find(([op]) => op === "gt")?.[2] ?? "";
          resolve({
            data: query.table === "classes" ? (fastRetry ? rows.slice(0, 1) : rows).filter(({ id }) => id > after).slice(0, query.limit) : [],
            error: null,
          });
        }, 400);
      });
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());
  const result = await clock.run(service.loadWorkspaceOptionData({ viewerId: "viewer-1" }));
  return { result, harness, elapsed: clock.now, retry: () => {
    fastRetry = true;
    return clock.run(service.loadWorkspaceOptionData({ viewerId: "viewer-1" }));
  } };
}

test("registration catalogs at 400ms per page complete at 2s for 130 and 16.4s for 1,201 rows", async () => {
  for (const [count, pages] of [[130, 5], [1_201, 41]]) {
    const { elapsed, result, harness } = await registrationOptionLatencyFixture(count);
    assert.equal(result.schemaReady, true);
    assert.equal(result.classes.length, count);
    assert.equal(harness.queries.filter(({ table }) => table === "classes").length, pages);
    assert.equal(elapsed, pages * 400);
  }
});

test("registration catalogs fail an unsettled first read at 15s and long continuation at 30s, with no partial cache", async () => {
  for (const [blockedFirstTable, expectedMs] of [["academic_schools", 15_000], [undefined, 30_000]]) {
    const { elapsed, result, harness, retry } = await registrationOptionLatencyFixture(3_001, { blockedFirstTable });
    assert.equal(elapsed, expectedMs);
    assert.equal(result.schemaReady, false);
    assert.equal(result.classes.length, 0);
    assert.match(result.error, /시간이 초과/);
    assert.ok(harness.getAbortedQueryCount() > 0);
    const fresh = await retry();
    assert.equal(fresh.schemaReady, true);
    assert.equal(fresh.classes.length, 1);
  }
});

test("loadCaseDetail decodes registration_fact_saved and flat common/subject audit events without leaking PII", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const harness = createClient({
    queryHandler(query) {
      const base = detailRows(query.table);
      if (query.table !== "ops_task_events") return base;
      return {
        data: [
          {
            id: "ev-fact-appt",
            task_id: "task-1",
            actor_id: "staff-1",
            event_type: "registration_fact_saved",
            field_name: "registration_fact",
            before_value: null,
            after_value: JSON.stringify({
              version: 1,
              factType: "appointment_details",
              trackId: null,
              payload: {
                appointmentId: "appt-1",
                kind: "level_test",
                scheduledAt: "2026-12-07T10:30:00Z",
                place: "본관",
                trackIds: ["track-eng", "track-math"],
                revision: 1,
                changed: true,
              },
            }),
            created_at: "2026-12-03T04:35:00Z",
          },
          {
            id: "ev-common",
            task_id: "task-1",
            actor_id: "staff-2",
            event_type: "registration_common_info_updated",
            field_name: "registration_common",
            before_value: JSON.stringify({
              schoolGrade: "초5",
              parentPhone: "010-1111-2222",
              studentName: "홍길동",
            }),
            after_value: JSON.stringify({
              version: 1,
              schoolGrade: "초6",
              parentPhone: "010-9999-8888",
              studentName: "홍길동",
            }),
            created_at: "2026-12-03T05:00:00Z",
          },
          {
            id: "ev-subjects",
            task_id: "task-1",
            actor_id: "staff-2",
            event_type: "registration_subjects_synced",
            field_name: "registration_subjects",
            before_value: JSON.stringify(["영어"]),
            after_value: JSON.stringify({
              version: 1,
              actorId: "staff-2",
              subjects: ["영어", "수학"],
              occurredAt: "2026-12-03T05:05:00Z",
            }),
            created_at: "2026-12-03T05:05:01Z",
          },
        ],
        error: null,
      };
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());
  const detail = await service.loadCaseDetail("task-1", "viewer-1");

  const factAppt = detail.events.find((item) => item.id === "ev-fact-appt");
  assert.ok(factAppt);
  assert.equal(factAppt.eventType, "registration_fact:appointment_details");
  assert.equal(factAppt.payloadVersion, 2);
  assert.equal(factAppt.actorId, "staff-1");
  assert.equal(factAppt.actorKind, "user");
  assert.equal(factAppt.occurredAt, "2026-12-03T04:35:00Z");
  assert.equal(factAppt.legacyText, null);
  assert.equal(factAppt.metadata.place, "본관");

  const common = detail.events.find((item) => item.id === "ev-common");
  assert.ok(common);
  assert.equal(common.eventType, "registration_common_info_updated");
  assert.equal(common.payloadVersion, 2);
  assert.equal(common.actorId, "staff-2");
  assert.equal(common.actorKind, "user");
  assert.deepEqual(JSON.parse(JSON.stringify(common.metadata.changedFields)), ["학년", "학부모 전화"]);
  assert.doesNotMatch(JSON.stringify(common), /010-1111-2222|010-9999-8888/);

  const synced = detail.events.find((item) => item.id === "ev-subjects");
  assert.ok(synced);
  assert.equal(synced.eventType, "registration_subjects_synced");
  assert.equal(synced.payloadVersion, 2);
  assert.deepEqual(JSON.parse(JSON.stringify(synced.metadata.subjects)), ["영어", "수학"]);
});

test("revision-bound completed level detail preserves a browser-safe copied result URL", async () => {
  const { getRegistrationLevelResultWriteRevision, getRegistrationResultLinkHref } = await import("../src/features/tasks/registration-appointment-draft.ts");
  const { createRegistrationTrackService } = await loadFactory({ getRegistrationLevelResultWriteRevision, getRegistrationResultLinkHref });
  const copiedUrl = "https://example.invalid/a\u00a0b";
  assert.equal(getRegistrationResultLinkHref(copiedUrl), "https://example.invalid/a%C2%A0b");
  for (const [materialLink, markerRevision, expectedStage] of [
    [copiedUrl, 3, "level_test_completed"],
    [copiedUrl, "3", "level_test_completed"],
    [copiedUrl, 2, "level_test_requested"],
    [copiedUrl, "2", "level_test_requested"],
    [copiedUrl, "3a", "level_test_requested"],
    ["file:///fixture/not-public", 3, "level_test_requested"],
  ]) {
    const previous = detailRows("ops_registration_subject_tracks").data[0];
    const result = { ...previous.level_tests[0], material_link: materialLink, level_stage_v2_revision: markerRevision };
    const harness = createClient({
      queryHandler(query) {
        if (query.table !== "ops_registration_subject_tracks") return detailRows(query.table);
        return { data: [{
          ...previous, pipeline_status: "waiting", waiting_kind: "current_class",
          workflow_status: "level_test_requested", workflow_revision: 3,
          active_level_tests: [], level_test_history: [result], active_consultations: [], consultation_history: [],
        }], error: null };
      },
    });
    const service = createRegistrationTrackService(harness.client, readyOptions());
    const detail = await service.loadCaseDetail("task-1", "viewer-1");
    assert.equal(detail.tracks[0].workflowStatus, expectedStage);
    assert.equal(detail.tracks[0].waitingKind, "current_class");
  }
});

test("guarded level result uses canonical href and the exact opening version without V1 fallback", async () => {
  const { getRegistrationLevelResultWriteRevision, getRegistrationResultLinkHref } = await import("../src/features/tasks/registration-appointment-draft.ts");
  const { createRegistrationTrackService } = await loadFactory({ getRegistrationLevelResultWriteRevision, getRegistrationResultLinkHref });
  const expected = "9007199254740993";
  const error = new Error("registration_level_test_fact_refresh_required");
  let rpcCount = 0;
  const harness = createClient({
    rpcHandler(name, args) {
      rpcCount += 1;
      assert.equal(name, "save_registration_level_test_result_v2");
      assert.deepEqual({ ...args }, {
        p_attempt_id: "attempt-1",
        p_material_link: "https://example.invalid/copy%20paste",
        p_expected_result_write_revision: expected,
        p_request_key: "guarded-result-request",
      });
      return rpcCount === 1
        ? { data: { attemptId: "attempt-1", trackId: "track-1", status: "completed", materialLink: args.p_material_link }, error: null }
        : { data: null, error };
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions());
  const input = {
    attemptId: "attempt-1", status: "completed", materialLink: "https://example.invalid/copy paste",
    expectedResultWriteRevision: expected, requestKey: "guarded-result-request",
  };
  assert.equal((await service.saveRegistrationLevelTestResult(input)).materialLink, "https://example.invalid/copy%20paste");
  await assert.rejects(service.saveRegistrationLevelTestResult(input), /registration_level_test_fact_refresh_required/);
  await assert.rejects(service.saveRegistrationLevelTestResult({ ...input, expectedResultWriteRevision: "-1" }), /registration_level_test_fact_refresh_required/);
  assert.equal(rpcCount, 2);
});

test("a partial or impossible inquiry minute never reaches create or update", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const harness = createClient();
  const service = createRegistrationTrackService(harness.client, readyOptions());
  for (const inquiryAt of ["00:47", "2026-12-15", "2026-02-29T16:30", "2026-12-15T24:00", "2026-12-15T10:1"]) {
    const common = {
      inquiryAt, requestKey: "invalid-date", studentName: "", schoolGrade: "", schoolName: "",
      parentPhone: "", studentPhone: "", campus: "", priority: "normal", requestNote: "",
    };
    await assert.rejects(service.createRegistrationCase({ ...common, subjects: [] }), /registration_inquiry_at_invalid/);
    await assert.rejects(service.updateRegistrationCaseCommon({ ...common, taskId: "case", expectedCommonRevision: 1 }), /registration_inquiry_at_invalid/);
  }
  assert.deepEqual(harness.rpcCalls, []);
});

test("consultation admission uses one exact Seoul visit RPC, never retries through the old writer, and retains phone shape", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const base = {
    trackId: "track-english", directorProfileId: "owner", expectedDirectorProfileId: "owner",
    expectedConsultationId: null, expectedConsultationUpdatedAt: null,
    expectedWorkflowRevision: 4, requestKey: "application-1",
  };
  const visit = { scheduledAt: "2026-12-18T00:47", place: "별관", appointmentId: null, notificationRevision: null };
  const reply = {
    id: "c", track_id: base.trackId, mode: "visit", status: "scheduled", director_profile_id: "owner",
    workflow_status: "consultation_requested", workflow_revision: 5, updated_at: "2026-12-10T09:00:00Z",
    appointment_id: "appointment", notification_revision: 1, scheduled_at: "2026-12-17T15:47:00Z", place: "별관",
  };
  let result = { data: reply, error: null };
  const harness = createClient({ rpcHandler: () => result });
  const service = createRegistrationTrackService(harness.client, readyOptions());
  const save = (appointment) => service.saveRegistrationConsultationApplication({ ...base, mode: "visit", visit: appointment });
  for (const invalid of [
    undefined, null, {}, { ...visit, scheduledAt: "2026-12-18" }, { ...visit, scheduledAt: "00:47" },
    { ...visit, scheduledAt: "2026-02-29T00:47" }, { ...visit, scheduledAt: "2026-12-18T24:00" },
    { ...visit, scheduledAt: "2026-12-18T00:4" }, { ...visit, place: "" }, { ...visit, place: "elsewhere" },
    { ...visit, appointmentId: "stale" }, { ...visit, notificationRevision: 1 },
  ]) await assert.rejects(save(invalid), /registration_visit_appointment_required/);
  assert.equal(harness.rpcCalls.length, 0, "partial inputs never write");
  const saved = await save(visit);
  assert.equal(saved.booking.appointmentId, reply.appointment_id);
  assert.equal(saved.booking.notificationRevision, 1);
  const shared = {
    p_track_id: base.trackId, p_director_profile_id: base.directorProfileId,
    p_expected_director_profile_id: base.expectedDirectorProfileId,
    p_expected_workflow_revision: 4, p_expected_consultation_id: null,
    p_expected_consultation_updated_at: null, p_request_key: base.requestKey,
  };
  assert.equal(harness.rpcCalls.length, 1);
  assert.equal(harness.rpcCalls[0][0], "save_registration_visit_application_v1");
  assert.deepEqual({ ...harness.rpcCalls[0][1] }, {
    ...shared, p_visit_date: "2026-12-18", p_visit_time: "00:47", p_visit_place: "별관",
    p_expected_appointment_id: null, p_expected_notification_revision: null,
  });
  for (const mismatch of [
    { appointment_id: null }, { status: "waiting" }, { place: "본관" }, { scheduled_at: "2026-12-17T15:48:00Z" },
    { scheduled_at: "2026-12-18T00:47" }, { notification_revision: 0 }, { director_profile_id: "other" },
    { track_id: "track-math" }, { workflow_status: "inquiry" },
  ]) {
    result = { data: { ...reply, ...mismatch }, error: null };
    await assert.rejects(save(visit), /registration_consultation_application_response_invalid/);
  }
  result = { data: null, error: { code: "PGRST202", message: "missing visit RPC" } };
  await assert.rejects(save(visit), { code: "PGRST202" });
  assert.ok(harness.rpcCalls.every(([name]) => name === "save_registration_visit_application_v1"));
  result = { data: { ...reply, mode: "phone", status: "waiting", appointment_id: null }, error: null };
  const phone = await service.saveRegistrationConsultationApplication({ ...base, mode: "phone" });
  assert.equal(phone.appointmentId, null);
  assert.equal(phone.booking, undefined);
  assert.equal(harness.rpcCalls.at(-1)[0], "save_registration_consultation_application_v1");
  assert.deepEqual({ ...harness.rpcCalls.at(-1)[1] }, { ...shared, p_mode: "phone" });
});

test("linked textbook reads skip the catalog, isolate complete callers and still refresh school and director identity", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const harness = createClient({queryHandler({table}) {
    return {data: table === "textbooks" ? [{id:"one",title:"교재"}] : [],error:null};
  }});
  const service = createRegistrationTrackService(harness.client, readyOptions());
  const options = { viewerId:"staff-1", omitTextbooks:true };
  const first = await service.loadWorkspaceOptionData(options);
  assert.deepEqual(harness.queries.map(q => q.table).sort(), ["academic_schools", "classes", "profiles", "teacher_catalogs"]);
  assert.equal(first.schemaReady, true);
  assert.equal(first.textbooks.length, 0);
  assert.equal((await service.loadWorkspaceOptionData({viewerId:"staff-1"})).textbooks[0].label, "교재");
  await service.loadWorkspaceOptionData({...options, force:true});
  assert.deepEqual(harness.queries.slice(9).map(q => q.table).sort(), ["academic_schools", "classes", "profiles", "teacher_catalogs"]);
  await service.loadWorkspaceOptionData({viewerId:"staff-1"});
  assert.equal(harness.queries.filter(q => q.table === "textbooks").length, 2);
  assert.equal(harness.rpcCalls.length, 0);
});

const linkedBookIds = Array.from({length:64},(_,i) => "10000000-0000-4000-8000-"+String(i+1).padStart(12,"0"));
test("linked textbook reads are exact, deduplicated, ordered, bounded and match the full result",async()=>{
  const {createRegistrationTrackService}=await loadFactory();
  const catalog = linkedBookIds.map((id,i)=>({id, title:"교재"+i, publisher:"출판사", subject:"수학",status:i===23?"미사용":"사용"}));
  const h=createClient({queryHandler(q){
    if(q.table!=="textbooks") return {data:[],error:null};
    const [op,,filter]=q.filters[0];
    return {data:catalog.filter(x=>op==="in"?filter.includes(x.id):x.id>filter).slice(0,q.limit),error:null};
  }});
  const service=createRegistrationTrackService(h.client,readyOptions());
  const signal=new AbortController().signal;
  assert.equal((await service.loadLinkedTextbooks([],signal)).length,0);
  assert.equal(h.queries.length,0);
  const ids=linkedBookIds.slice(0,61);
  const linked=await service.loadLinkedTextbooks([...ids.reverse(),...ids],signal);
  assert.equal(h.queries.length,3);
  assert.equal(h.getMaxActiveQueries(),1);
  for(const q of h.queries){
    assert.equal(q.table,"textbooks");
    assert.equal(q.columns,"id,title,name,publisher,subject,status");
    assert.equal(q.limit,30);
    assert.deepEqual(q.order.map(([column])=>column),["id"]);
    assert.equal(q.retryEnabled,false);
    assert.ok(q.signal);
    assert.deepEqual(q.filters[0].slice(0,2),["in","id"]);
    assert.ok(q.filters[0][2].length<=30);
  }
  assert.deepEqual(h.queries.flatMap(q=>q.filters[0][2]),linkedBookIds.slice(0,61));
  const all = await service.loadWorkspaceOptionData({viewerId:"staff"});
  assert.deepEqual(linked, all.textbooks.filter(row=>ids.includes(row.id)));
  assert.equal(linked.length,60);
});

test("linked textbook reads stop on abort, denied or malformed pages and never reuse partial results",async()=>{
  const {createRegistrationTrackService}=await loadFactory();
  for(const failure of ["abort","denied","foreign","duplicate","malformed"]){
    let fail=true; const controller=new AbortController();
    const h=createClient({queryHandler(q){
      const ids=q.filters[0][2];
      if(fail && ids[0]===linkedBookIds[30]){
        if(failure==="abort") controller.abort();
        if(failure==="denied") return {error:{code:"42501",message:"denied"},data:null};
        if(failure==="foreign") return {data:[{id:linkedBookIds[0]}],error:null};
        if(failure==="duplicate") return {data:[{id:ids[0]},{id:ids[0]}],error:null};
        if(failure==="malformed") return {data:null,error:null};
      }
      return {data:ids.map(id=>({id,title:id})),error:null};
    }});
    const service=createRegistrationTrackService(h.client,readyOptions());
    await assert.rejects(service.loadLinkedTextbooks(linkedBookIds,controller.signal),undefined,failure);
    assert.equal(h.queries.length,2);
    fail=false;
    const fresh=await service.loadLinkedTextbooks(linkedBookIds,new AbortController().signal);
    assert.equal(fresh.length,64);
    assert.equal(h.queries.length,5);
    await assert.rejects(service.loadLinkedTextbooks(["bad-id"],new AbortController().signal));
    assert.equal(h.queries.length,5);
  }
});

test("linked books use a legacy projection only for missing fields on page one", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  for (const failOn of [1, 2]) {
    let count = 0;
    const h = createClient({ queryHandler(q) {
      count++;
      if (count === failOn) return { data: null, error: { code: "42703", message: "column status does not exist" } };
      return { data: q.filters[0][2].map(id => ({ id, title: id })), error: null };
    } });
    const service = createRegistrationTrackService(h.client, readyOptions());
    const pending = service.loadLinkedTextbooks(linkedBookIds, new AbortController().signal);
    if (failOn === 2) {
      await assert.rejects(pending, { code: "42703" });
      assert.equal(count, 2);
      continue;
    }
    assert.equal((await pending).length, linkedBookIds.length);
    assert.deepEqual(h.queries.map(q => q.columns.endsWith(",status")), [true, false, false, false]);
    assert.deepEqual(h.queries[0].filters, h.queries[1].filters);
  }
});

test("first lesson reuses the active manager decision without a second manager RPC and still checks feedback identity", async () => {
  const trackId = "73000000-0000-4000-8000-000000000001";
  const observationId = "73000000-0000-4000-8000-000000000002";
  const detail = { trackId, observationId };
  const feedback = [];
  let result = detail;
  const harness = createClient();
  const { createRegistrationTrackService } = await loadFactory({
    async loadRegistrationObservationManagerDetail() { assert.fail("duplicate manager read"); },
    async loadRegistrationObservationFeedback(client, id, options) {
      assert.strictEqual(client, harness.client);
      feedback.push({ id, ...options });
      return result;
    },
  });
  const service = createRegistrationTrackService(harness.client, readyOptions({ requestTimeoutMs: 4321 }));
  const read = (id) => service.loadRegistrationEnrollmentStartObservation({ trackId, decisionObservationId: id });
  assert.equal(await read(null), null);
  assert.equal(feedback.length, 0);
  assert.strictEqual(await read(observationId), detail);
  assert.deepEqual(feedback, [{ id: observationId, timeoutMs: 4321, force: true }]);
  result = { ...detail, trackId: "other" };
  assert.equal(await read(observationId), null);
  result = { ...detail, observationId: "other" };
  assert.equal(await read(observationId), null);
  assert.equal(feedback.length, 3);
});

test("ordinary registration detail defers only the clock history and cannot poison full-detail reads", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const harness = createClient({ queryHandler: detailRowsWithObservationSecrets });
  const service = createRegistrationTrackService(harness.client, readyOptions());
  const deferredOptions = { observationAware: true, deferHistory: true };
  const first = service.loadCaseDetail("task-1", "viewer-1", deferredOptions);
  const same = service.loadCaseDetail("task-1", "viewer-1", deferredOptions);
  assert.strictEqual(first, same);
  const preview = await first;
  const events = () => harness.queries.filter(q => q.table === "ops_task_events");
  assert.equal(events().length, 0, "the clock is closed and no legacy snapshot is needed");
  assert.equal(preview.historyDeferred, true);
  assert.equal(preview.events.length, 0);
  const count = harness.queries.length;
  const full = await service.loadCaseDetail("task-1", "viewer-1", { observationAware: true });
  assert.equal(events().length, 1);
  assert.equal(full.historyDeferred, undefined);
  assert.ok(full.events.length > 0);
  assert.deepEqual({ ...preview, historyDeferred: undefined, events: full.events }, { ...full, historyDeferred: undefined });
  const beforeOpen = harness.queries.length;
  assert.equal(beforeOpen, count * 2 + 1);
  const history = await service.loadCaseHistory({ taskId: "task-1", viewerId: "viewer-1", signal: new AbortController().signal });
  assert.deepEqual(history, full.events);
  assert.equal(harness.queries.length, beforeOpen + 1);
  assert.deepEqual(events()[1].filters, [["eq","task_id","task-1"], ["eq","registration_task_event_shared_visible",true],["gte","id","00000000-0000-0000-0000-000000000000"]]);
  assert.equal(events()[1].retryEnabled, false);
  assert.equal(events()[1].columns, events()[0].columns);
  assert.equal(history.some(event => event.eventType.startsWith("registration_observation_")), false);
  assert.equal(preview.events.length, 0, "loading the clock never mutates the cached case");
  await service.loadCaseDetail("task-1", "viewer-1", { ...deferredOptions, force: true });
  await service.loadCaseDetail("task-1", "viewer-1", { observationAware: true });
  assert.equal(events().length, 3, "forced reload must displace the matching full-detail snapshot too");
});

test("automatic history remains required for migration review and protected level-test projection", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  for (const migration of [true, false]) {
    const harness = createClient({ queryHandler: (q) => {
      const result = detailRowsWithObservationSecrets(q);
      if (migration && q.table === "ops_registration_subject_tracks") {
        result.data = result.data.map(item => ({ ...item, migration_review_required: true }));
      }
      return result;
    } });
    const service = createRegistrationTrackService(harness.client, readyOptions());
    const detail = await service.loadCaseDetail("task-1", "viewer-1", {
      observationAware: true, deferHistory: true,
      levelTestRead: migration ? undefined : { taskId: "task-1", trackId: "track-1", viewerId: "viewer-1", viewerRole: "staff",
        subject: "영어", workflowRevision: 4, onMessageDenied() { assert.fail(); } },
    });
    assert.equal(detail.historyDeferred, undefined);
    assert.ok(detail.events.length > 0);
    assert.equal(harness.queries.filter(q => q.table === "ops_task_events").length, 1);
    if (migration) assert.ok(detail.migrationLegacy);
  }
});

test("deferred case history rejects wrong identity, malformed and denied reads and cancels abandoned requests", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const denied = { code: "42501", message: "forbidden" };
  const gate = deferred();
  let response = { data: null, error: denied };
  const harness = createClient({ queryHandler: () => response });
  const service = createRegistrationTrackService(harness.client, readyOptions());
  const controller = new AbortController();
  const read = (overrides = {}) => service.loadCaseHistory({ taskId:"task-1", viewerId:"viewer-1", signal:controller.signal, ...overrides });
  await assert.rejects(read({ viewerId: "" }));
  await assert.rejects(read({ taskId: " " }));
  await assert.rejects(read({ signal: AbortSignal.abort() }));
  assert.equal(harness.queries.length, 0);
  await assert.rejects(read(), value => value === denied);
  response = { data: {}, error: null };
  await assert.rejects(read(), /registration_history_invalid/);
  response = { data: [{ ...detailRows("ops_task_events").data[0], task_id: "task-2" }], error: null };
  await assert.rejects(read(), /registration_history_invalid/);
  response = gate.promise;
  const started = read();
  await new Promise(resolve => setImmediate(resolve));
  controller.abort();
  assert.equal(harness.queries.at(-1).signal.aborted, true);
  gate.resolve(detailRows("ops_task_events"));
  await assert.rejects(started, error => error.name === "AbortError");
  assert.equal(harness.queries.length, 4);
});

test("case history follows the scoped UUID cursor across exact-boundary and partial pages", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  for (const size of [0, 1, 29, 30, 31, 60, 61]) {
    const rows = Array.from({ length: size }, (_, index) => ({
      ...detailRows("ops_task_events").data[0],
      id: `12345678-1234-4234-9234-${String(index + 1).padStart(12, "0")}`,
    }));
    const harness = createClient({ queryHandler: query => {
      const cursor = query.filters.find(([op]) => op === "gt")?.[2] ?? "";
      return { data: rows.filter(item => item.id > cursor).slice(0, query.limit ?? 1000), error: null };
    } });
    const service = createRegistrationTrackService(harness.client, readyOptions());
    const events = await service.loadCaseHistory({
      taskId: "task-1", viewerId: "viewer-1", signal: new AbortController().signal,
    });
    assert.deepEqual(Array.from(events, item => item.id), rows.map(item => item.id));
    assert.equal(harness.queries.length, Math.floor(size / 30) + 1);
    for (const [page, query] of harness.queries.entries()) {
      assert.equal(query.table, "ops_task_events");
      assert.deepEqual(query.filters, [
        ["eq", "task_id", "task-1"], ["eq", "registration_task_event_shared_visible", true],
        page ? ["gt", "id", rows[page * 30 - 1].id] : ["gte", "id", "00000000-0000-0000-0000-000000000000"],
      ]);
      assert.equal(query.limit, 30);
      assert.deepEqual(structuredClone(query.order), [["id", { ascending: true }]]);
      assert.equal(query.retryEnabled, false);
      assert.equal(query.signal.aborted, false);
    }
  }
});

test("history never publishes partial data on a late error, a stuck cursor, duplicate rows or cancellation", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const rows = Array.from({ length: 30 }, (_, index) => ({
    ...detailRows("ops_task_events").data[0],
    id: `12345678-1234-4234-9234-${String(index + 1).padStart(12, "0")}`,
  }));
  for (const mode of ["error", "stuck", "duplicated", "cancel"]) {
    const controller = new AbortController();
    let calls = 0;
    const harness = createClient({ queryHandler: () => {
      assert.ok(++calls <= 2, "a bad page must stop the scan immediately");
      if (mode === "duplicated") return { data: [rows[0], rows[0]], error: null };
      if (calls === 1) return { data: rows, error: null };
      if (mode === "cancel") controller.abort();
      if (mode === "error") return { data: null, error: new Error("denied later") };
      return { data: rows, error: null };
    } });
    const service = createRegistrationTrackService(harness.client, readyOptions());
    await assert.rejects(service.loadCaseHistory({
      taskId: "task-1", viewerId: "viewer-1", signal: controller.signal,
    }), mode === "error" ? /denied later/ : mode === "cancel" ? /AbortError/ : /registration_history_invalid/);
    assert.equal(calls, mode === "duplicated" ? 1 : 2);
  }
});

test("list class labels request only linked identity and status, deduplicate and preserve missing/inactive classes", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const ids = linkedBookIds.slice(0, 61);
  const rows = ids.map((id, i) => ({ id, name: i === 4 ? "" : "수업 " + i, status: i === 8 ? "미사용" : "사용" }));
  const h = createClient({ queryHandler: q => ({
    data: rows.filter(row => row.id !== ids[0] && q.filters[0][2].includes(row.id)), error: null,
  }) });
  const service = createRegistrationTrackService(h.client, readyOptions());
  const signal = new AbortController().signal;
  assert.equal((await service.loadLinkedClassLabels([], signal)).length, 0);
  await assert.rejects(service.loadLinkedClassLabels(["not-a-class-id"], signal));
  assert.equal(h.queries.length, 0);
  const labels = await service.loadLinkedClassLabels([...ids].reverse().concat(ids), signal);
  assert.equal(h.queries.length, 3);
  assert.equal(h.getMaxActiveQueries(), 1);
  for (const [i, q] of h.queries.entries()) {
    assert.equal(q.table, "classes");
    assert.equal(q.columns, "id,name,status");
    assert.deepEqual(q.filters, [["in", "id", ids.slice(30 * i, 30 * (i + 1))]]);
    assert.deepEqual(structuredClone(q.order), [["id", { ascending: true }]]);
    assert.equal(q.retryEnabled, false);
    assert.equal(q.limit, 30);
    assert.equal(q.signal.aborted, false);
  }
  assert.deepEqual(structuredClone(labels), rows.filter((_, i) => ![0, 4, 8].includes(i)).map(row => ({ id: row.id, label: row.name })));
  assert.equal(h.rpcCalls.length, 0);
});

test("class label reads retry only an absent status column and reject a failed or foreign second page", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  for (const scenario of ["legacy", "abort", "denied", "other", "duplicate", "invalid", "late-column"]) {
    const controller = new AbortController();
    const h = createClient({ queryHandler: q => {
      const ids = q.filters[0][2];
      if ((scenario === "legacy" || (scenario === "late-column" && ids.includes(linkedBookIds[30]))) && q.columns.includes("status")) {
        return { data: null, error: { code: "42703", message: "column classes.status does not exist" } };
      }
      if (ids.includes(linkedBookIds[30])) {
        if (scenario === "abort") controller.abort();
        if (scenario === "denied") return { data: null, error: { code: "42501", message: "denied" } };
        if (scenario === "other") return { data: [{ id: linkedBookIds[0], name: "other" }], error: null };
        if (scenario === "duplicate") return { data: [{ id: ids[0] }, { id: ids[0] }], error: null };
        if (scenario === "invalid") return { data: {}, error: null };
      }
      return { data: ids.map(id => ({ id, name: "합성 수업" })), error: null };
    } });
    const service = createRegistrationTrackService(h.client, readyOptions());
    const reading = service.loadLinkedClassLabels(linkedBookIds, controller.signal);
    if (scenario === "legacy") {
      assert.equal((await reading).length, 64);
      assert.deepEqual(h.queries.map(q => q.columns), ["id,name,status", "id,name", "id,name", "id,name"]);
    } else {
      await assert.rejects(reading, undefined, scenario);
      assert.equal(h.queries.length, 2, scenario);
    }
  }
});

test("completed labels scope their cache to the current viewer and linked ids without priming the editor", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const ids = Array.from({length: 31}, (_, i) => "12000000-1111-4000-8000-" + String(i + 1).padStart(12, "0"));
  const harness = createClient({ queryHandler(q) {
    assert.equal(q.table, "classes");
    assert.equal(q.columns, "id,name,status");
    const batch = q.filters.find(([op]) => op === "in")[2];
    return {data: batch.map(id => ({id, name: id === ids[1] ? "" : "수업 " + ids.indexOf(id), status: "active"})), error: null};
  }});
  const service = createRegistrationTrackService(harness.client, readyOptions());
  const read = (classIds, viewerId = "staff", force = false) => service.loadCompletedClassOptions({viewerId, classIds, force});
  assert.deepEqual(Array.from(await read([])), []);
  assert.equal(harness.queries.length, 0);
  const current = await read([ids[1], ids[0], ids[1]]);
  assert.deepEqual(Array.from(current, row => row.label), ["수업 0"]);
  assert.strictEqual(await read([ids[0], ids[1]]), current);
  assert.equal(harness.queries.length, 1);
  assert.notEqual(await read([ids[0], ids[1]], "other"), current);
  assert.equal((await read(ids)).length, 30);
  assert.deepEqual(harness.queries.map(q => q.filters.find(([op]) => op === "in")[2].length), [2, 2, 30, 1]);
  await read(ids, "staff", true);
  assert.equal(harness.queries.length, 6);
  await assert.rejects(read(["not-a-uuid"]), /registration_class_ids_invalid/);
  assert.equal(harness.queries.length, 6);
});

test("aborted completed class scopes cannot repopulate a later visit or share its pending promise", async () => {
  const { createRegistrationTrackService } = await loadFactory();
  const gates = [];
  const harness = createClient({queryHandler() { const gate = deferred(); gates.push(gate); return gate.promise; }});
  const service = createRegistrationTrackService(harness.client, readyOptions());
  const id = "12000000-1111-4000-8000-000000000001";
  const read = signal => service.loadCompletedClassOptions({ viewerId: "staff", classIds: [id], signal });
  const controller = new AbortController();
  const first = read(controller.signal);
  const rejected = assert.rejects(first, e => e.name === "AbortError");
  await new Promise(setImmediate);
  controller.abort();
  const fresh = read(new AbortController().signal);
  await new Promise(setImmediate);
  assert.equal(harness.queries[0].signal.aborted, true);
  assert.equal(gates.length, 2);
  gates[1].resolve({ data: [{ id, name: "최신" }], error: null });
  const current = await fresh;
  gates[0].resolve({ data: [{ id, name: "오래된" }], error: null });
  await rejected;
  assert.equal(current[0].label, "최신");
  assert.strictEqual(await read(), current);
  assert.equal(harness.queries.length, 2);
});
