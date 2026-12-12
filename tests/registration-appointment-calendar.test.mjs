import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import vm from "node:vm";
import { createElement } from "react";
import ts from "typescript";

const require = createRequire(import.meta.url);

const modelUrl = new URL(
  "../src/features/tasks/registration-appointment-calendar-model.ts",
  import.meta.url,
);
const migrationUrl = new URL(
  "../supabase/migrations/20260716120000_registration_appointment_calendar.sql",
  import.meta.url,
);
const pgTapUrl = new URL(
  "../supabase/tests/registration_subject_tracks_runtime_test.sql",
  import.meta.url,
);
const verifierUrl = new URL(
  "../scripts/verify-ops-task-browser-workflow.mjs",
  import.meta.url,
);
const caseListModelUrl = new URL(
  "../src/features/tasks/registration-case-list-model.ts",
  import.meta.url,
);

async function loadModel() {
  return import(modelUrl.href);
}

function createCalendarHookHarness() {
  const slots = [];
  let cursor = 0;
  let pendingEffects = [];
  function sameDependencies(left, right) {
    return Boolean(
      left
      && right
      && left.length === right.length
      && left.every((value, index) => Object.is(value, right[index])),
    );
  }
  function useState(initialValue) {
    const index = cursor++;
    if (!slots[index]) {
      slots[index] = { value: typeof initialValue === "function" ? initialValue() : initialValue };
    }
    const slot = slots[index];
    return [slot.value, (nextValue) => {
      slot.value = typeof nextValue === "function" ? nextValue(slot.value) : nextValue;
    }];
  }
  function useRef(initialValue) {
    const index = cursor++;
    if (!slots[index]) slots[index] = { value: { current: initialValue } };
    return slots[index].value;
  }
  function memoHook(factory, dependencies) {
    const index = cursor++;
    const slot = slots[index];
    if (!slot || !sameDependencies(slot.dependencies, dependencies)) {
      slots[index] = { value: factory(), dependencies };
    }
    return slots[index].value;
  }
  function useEffect(effect, dependencies) {
    const index = cursor++;
    const slot = slots[index];
    if (!slot || !sameDependencies(slot.dependencies, dependencies)) {
      pendingEffects.push({ effect, index });
      slots[index] = { cleanup: slot?.cleanup, dependencies };
    }
  }
  return {
    react: {
      useCallback: (callback, dependencies) => memoHook(() => callback, dependencies),
      useEffect,
      useLayoutEffect: useEffect,
      useMemo: memoHook,
      useRef,
      useState,
    },
    render(component, props) {
      assert.equal(pendingEffects.length, 0, "flush calendar effects before rendering again");
      cursor = 0;
      return component(props);
    },
    flushEffects() {
      const effects = pendingEffects;
      pendingEffects = [];
      for (const { effect, index } of effects) {
        if (typeof slots[index].cleanup === "function") slots[index].cleanup();
        slots[index].cleanup = effect();
      }
    },
    cleanup() {
      for (const slot of slots) {
        if (typeof slot?.cleanup === "function") slot.cleanup();
      }
      pendingEffects = [];
    },
  };
}

function controlledCalendarPromise() {
  let resolve;
  let reject;
  const promise = new Promise((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

function findCalendarElements(node, predicate, matches = []) {
  if (Array.isArray(node)) {
    for (const child of node) findCalendarElements(child, predicate, matches);
    return matches;
  }
  if (!node || typeof node !== "object" || !("props" in node)) return matches;
  if (predicate(node)) matches.push(node);
  findCalendarElements(node.props.children, predicate, matches);
  return matches;
}

async function flushCalendarWork() {
  await new Promise((resolve) => setImmediate(resolve));
}

async function loadMountedCalendar({ hookHarness, loadCalendar }) {
  const fileName = new URL("../src/features/tasks/registration-appointment-calendar.tsx", import.meta.url);
  const source = await readFile(fileName, "utf8");
  const output = ts.transpileModule(source, {
    compilerOptions: {
      esModuleInterop: true,
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: fileName.pathname,
  }).outputText;
  const Icon = () => createElement("span", { "aria-hidden": "true" });
  const Badge = ({ children, ...props }) => createElement("span", props, children);
  const Button = ({ children, ...props }) => createElement("button", props, children);
  const model = await loadModel();
  const localModules = new Map([
    ["lucide-react", {
      CalendarDays: Icon,
      ChevronLeft: Icon,
      ChevronRight: Icon,
      List: Icon,
      RefreshCw: Icon,
    }],
    ["@/components/ui/badge", { Badge }],
    ["@/components/ui/button", { Button }],
    ["@/components/ui/skeleton", { Skeleton: ({ ...props }) => createElement("div", props) }],
    ["./ops-list-loading", { OpsListLoadingCards: () => createElement("div", { "data-ops-list-skeleton": "" }) }],
    ["./registration-appointment-calendar-model", model],
    ["./registration-track-service", { loadRegistrationAppointmentCalendar: loadCalendar }],
  ]);
  const runtimeModule = { exports: {} };
  const runtimeRequire = (specifier) => {
    if (specifier === "react") return hookHarness.react;
    if (specifier === "react/jsx-runtime") return require(specifier);
    const local = localModules.get(specifier);
    if (local) return local;
    throw new Error(`unhandled calendar runtime import: ${specifier}`);
  };
  const factory = vm.runInThisContext(`(function(require, module, exports) {${output}\n})`, {
    filename: fileName.pathname,
  });
  factory(runtimeRequire, runtimeModule, runtimeModule.exports);
  return runtimeModule.exports.RegistrationAppointmentCalendar;
}

function calendarRow(overrides = {}) {
  return {
    appointment_id: "appointment-shared",
    task_id: "task-shared",
    student_name: "공유학생",
    kind: "level_test",
    scheduled_at: "2026-07-15T10:30:00+09:00",
    place: "본관 3층",
    status: "scheduled",
    notification_revision: 3,
    track_ids: ["track-english", "track-math"],
    subjects: ["영어", "수학"],
    observation_id: null,
    observation_track_id: null,
    observation_class_id: null,
    observation_class_name: null,
    observation_ends_at: null,
    observation_teacher_name: null,
    observation_classroom_name: null,
    ...overrides,
  };
}

test("calendar location uses explicit campus and classroom only, without inferring a campus from a room", async () => {
  const { getRegistrationCalendarLocation } = await loadModel();
  assert.deepEqual(getRegistrationCalendarLocation("별관", "별관 4강"), ["별관", "4강"]);
  assert.deepEqual(getRegistrationCalendarLocation("별관4강", "별관 4강"), ["별관", "4강"]);
  assert.deepEqual(getRegistrationCalendarLocation("별관 4강", "4강"), ["별관", "4강"]);
  assert.deepEqual(getRegistrationCalendarLocation("본관", "별관 4강"), ["본관", "별관 4강"]);
  assert.deepEqual(getRegistrationCalendarLocation("301호", "301호"), ["301호"]);
  assert.deepEqual(getRegistrationCalendarLocation("본관"), ["본관"]);
  assert.deepEqual(getRegistrationCalendarLocation(""), ["장소 미정"]);
});

test("공유 예약을 정확한 시각과 과목 순서를 보존하는 하나의 안정된 항목으로 만든다", async () => {
  const { buildRegistrationAppointmentCalendarItems } = await loadModel();
  const rows = [
    calendarRow(),
    calendarRow({
      appointment_id: "appointment-completed",
      kind: "visit_consultation",
      scheduled_at: "2026-07-15T18:00:00+09:00",
      status: "completed",
      notification_revision: 1,
      track_ids: ["track-math"],
      subjects: ["수학"],
    }),
  ];

  const items = buildRegistrationAppointmentCalendarItems(rows);

  assert.equal(items.length, 1);
  assert.deepEqual(items[0], {
    id: "registration-appointment:appointment-shared",
    appointmentId: "appointment-shared",
    taskId: "task-shared",
    studentName: "공유학생",
    kind: "level_test",
    scheduledAt: "2026-07-15T10:30:00+09:00",
    place: "본관 3층",
    status: "scheduled",
    notificationRevision: 3,
    trackIds: ["track-english", "track-math"],
    subjects: ["영어", "수학"],
    observationId: null,
    observationTrackId: null,
    observationClassId: null,
    observationClassName: null,
    observationEndsAt: null,
    observationTeacherName: null,
    observationClassroomName: null,
    href: "/admin/registration?taskId=task-shared&appointmentId=appointment-shared&view=calendar",
  });
});

test("같은 날의 서로 다른 예약 ID를 합치지 않고 명시한 상태만 포함한다", async () => {
  const { buildRegistrationAppointmentCalendarItems } = await loadModel();
  const rows = [
    calendarRow(),
    calendarRow({
      appointment_id: "appointment-completed",
      kind: "visit_consultation",
      scheduled_at: "2026-07-15T10:30:00+09:00",
      status: "completed",
      notification_revision: 2,
      track_ids: ["track-math"],
      subjects: ["수학"],
    }),
    calendarRow({
      appointment_id: "appointment-canceled",
      scheduled_at: "2026-07-15T10:30:00+09:00",
      status: "canceled",
      notification_revision: 4,
      track_ids: ["track-english"],
      subjects: ["영어"],
    }),
  ];

  const items = buildRegistrationAppointmentCalendarItems(rows, {
    statuses: ["scheduled", "completed", "canceled"],
    observationRuntimeVersion: 1,
  });

  assert.deepEqual(
    items.map((item) => item.id),
    [
      "registration-appointment:appointment-shared",
      "registration-appointment:appointment-completed",
      "registration-appointment:appointment-canceled",
    ],
  );
  assert.equal(new Set(items.map((item) => item.id)).size, 3);
  assert.deepEqual(buildRegistrationAppointmentCalendarItems(rows, {
    statuses: [],
    observationRuntimeVersion: 1,
  }), []);
});

test("일정 유형 필터와 건수는 공유 예약을 과목별로 나누지 않는다", async () => {
  const {
    buildRegistrationAppointmentCalendarItems,
    filterRegistrationAppointmentCalendarItems,
    getRegistrationAppointmentCalendarKindCounts,
  } = await loadModel();
  const items = buildRegistrationAppointmentCalendarItems([
    calendarRow(),
    calendarRow({
      appointment_id: "appointment-visit",
      kind: "visit_consultation",
      scheduled_at: "2026-07-16T14:00:00+09:00",
      track_ids: ["track-math"],
      subjects: ["수학"],
    }),
  ]);
  const originalIds = [
    "registration-appointment:appointment-shared",
    "registration-appointment:appointment-visit",
  ];

  assert.deepEqual(getRegistrationAppointmentCalendarKindCounts(items), {
    all: 2,
    level_test: 1,
    visit_consultation: 1,
    observation: 0,
  });
  const levelTests = filterRegistrationAppointmentCalendarItems(items, "level_test");
  assert.deepEqual(levelTests.map((item) => item.appointmentId), ["appointment-shared"]);
  assert.deepEqual(levelTests[0].subjects, ["영어", "수학"]);
  assert.deepEqual(
    filterRegistrationAppointmentCalendarItems(items, "visit_consultation").map((item) => item.appointmentId),
    ["appointment-visit"],
  );
  assert.deepEqual(filterRegistrationAppointmentCalendarItems(items, "all").map((item) => item.id), originalIds);
  assert.deepEqual(items.map((item) => item.id), originalIds);
});

test("mounted runtime downgrade hides stale observation cards and counts before its reload settles", async () => {
  const { getSeoulRegistrationDateKey } = await loadModel();
  const dateKey = getSeoulRegistrationDateKey();
  const levelTest = {
    id: "registration-appointment:runtime-level",
    appointmentId: "runtime-level",
    taskId: "runtime-task-level",
    studentName: "레벨학생",
    kind: "level_test",
    scheduledAt: `${dateKey}T10:00:00+09:00`,
    place: "본관",
    status: "scheduled",
    notificationRevision: 1,
    trackIds: ["runtime-track-level"],
    subjects: ["영어"],
    observationId: null,
    observationTrackId: null,
    observationClassId: null,
    observationClassName: null,
    observationEndsAt: null,
    observationTeacherName: null,
    observationClassroomName: null,
    href: "/admin/registration?taskId=runtime-task-level&appointmentId=runtime-level&view=calendar",
  };
  const observation = {
    id: "registration-observation:runtime-observation",
    appointmentId: "runtime-observation-appointment",
    taskId: "runtime-task-observation",
    studentName: "청강학생",
    kind: "observation",
    scheduledAt: `${dateKey}T13:00:00+09:00`,
    place: "301호",
    status: "scheduled",
    notificationRevision: 1,
    trackIds: ["runtime-track-observation"],
    subjects: ["수학"],
    observationId: "runtime-observation",
    observationTrackId: "runtime-track-observation",
    observationClassId: "runtime-class-observation",
    observationClassName: "수학 심화반",
    observationEndsAt: `${dateKey}T14:30:00+09:00`,
    observationTeacherName: "김선생",
    observationClassroomName: "301호",
    href: "/admin/registration?taskId=runtime-task-observation&trackId=runtime-track-observation&appointmentId=runtime-observation-appointment&observationId=runtime-observation&view=calendar",
  };
  const runtimeOneLoad = controlledCalendarPromise();
  const runtimeZeroLoad = controlledCalendarPromise();
  const followupReads = [];
  const loadCalls = [];
  const hookHarness = createCalendarHookHarness();
  const Calendar = await loadMountedCalendar({
    hookHarness,
    loadCalendar: (input) => {
      loadCalls.push(input.observationRuntimeVersion);
      if (loadCalls.length === 1) return runtimeOneLoad.promise;
      if (loadCalls.length === 2) return runtimeZeroLoad.promise;
      const pending = controlledCalendarPromise();
      followupReads.push({ input, pending });
      return pending.promise;
    },
  });
  const opened = [];
  const counts = [];
  const onOpenAppointment = (item) => opened.push(item.kind);
  const onKindCountsChange = (nextCounts) => counts.push(nextCounts);

  try {
    const runtimeOneProps = {
      onOpenAppointment,
      onKindCountsChange,
      observationRuntimeVersion: 1,
      kindFilter: "all",
    };
    const initial = hookHarness.render(Calendar, runtimeOneProps);
    assert.equal(findCalendarElements(initial, (node) => node.props["data-appointment-skeleton"] === "").length, 7);
    hookHarness.flushEffects();
    runtimeOneLoad.resolve([levelTest, observation]);
    await flushCalendarWork();
    let view = hookHarness.render(Calendar, runtimeOneProps);
    hookHarness.flushEffects();
    let cards = findCalendarElements(view, (node) => node.props["data-registration-calendar-item"] === "");
    assert.equal(cards.filter((node) => node.props["data-registration-calendar-kind"] === "observation").length, 2);
    for (const card of cards.filter((node) => node.props["data-registration-calendar-kind"] === "observation")) {
      const order = findCalendarElements(card, (node) => Boolean(node.props["data-calendar-fact"]));
      assert.deepEqual(order.map((node) => node.props["data-calendar-fact"]), ["student", "time", "place", "subject", "kind"]);
      assert.equal(order[0].props.children, "청강학생");
      assert.doesNotMatch(order[0].props.className, /truncate/);
      assert.match(card.props["aria-label"], /청강학생.+13:00.+14:30.+301호.+수학.+청강.+예약/);
      assert.match(card.props.title, /청강.+예약.+수학 심화반.+김선생/);
      assert.equal(card.props["aria-label"], card.props.title + " 상세");
      const [details] = findCalendarElements(card, (node) => node.props["data-appointment-observation-details"] === "");
      assert.equal(details.props.children, "수학 심화반 · 김선생");
    }

    const runtimeZeroProps = { ...runtimeOneProps, observationRuntimeVersion: 0 };
    view = hookHarness.render(Calendar, runtimeZeroProps);
    cards = findCalendarElements(view, (node) => node.props["data-registration-calendar-item"] === "");
    assert.equal(
      cards.some((node) => node.props["data-registration-calendar-kind"] === "observation"),
      false,
      "runtime0 render must not expose a stale observation click target",
    );
    assert.equal(cards.filter((node) => node.props["data-registration-calendar-kind"] === "level_test").length, 2);

    hookHarness.flushEffects();
    assert.deepEqual(loadCalls, [1, 0]);
    const reloading = hookHarness.render(Calendar, runtimeZeroProps);
    assert.equal(findCalendarElements(reloading, (node) => node.props["data-appointment-skeleton"] === "").length, 0);
    const [refreshStatus] = findCalendarElements(reloading, (node) => node.props["data-appointment-read-status"] === "");
    assert.equal(refreshStatus.props.className, "sr-only");
    assert.deepEqual(counts.at(-1), {
      all: 1,
      level_test: 1,
      visit_consultation: 0,
      observation: 0,
    });
    cards.find((node) => node.props["data-registration-calendar-kind"] === "level_test").props.onClick();
    assert.deepEqual(opened, ["level_test"]);
    runtimeZeroLoad.resolve([levelTest]);
    await flushCalendarWork();

    let refreshToken = "";
    const renderCards = () => {
      view = hookHarness.render(Calendar, { ...runtimeZeroProps, refreshToken });
      const currentCards = findCalendarElements(view, (node) => node.props["data-registration-calendar-item"] === "");
      hookHarness.flushEffects();
      return currentCards;
    };
    const pressStatus = (label) => {
      const [button] = findCalendarElements(view, (node) => node.props["aria-pressed"] !== undefined && node.props.children === label);
      button.props.onClick();
    };
    assert.equal(renderCards().length, 2);
    pressStatus("완료");
    assert.equal(renderCards().length, 0, "adding a status must not show partially accepted counts/cards");
    assert.equal(counts.at(-1).all, 0);
    pressStatus("예약");
    assert.equal(renderCards().length, 0, "removed status must not expose the prior actionable card");
    const completed = { ...levelTest, id: "completed-id", appointmentId: "completed-id", status: "completed" };
    followupReads[1].pending.resolve([levelTest, completed]);
    await flushCalendarWork();
    assert.equal(renderCards().length, 2);
    assert.equal(counts.at(-1).all, 1);
    followupReads[0].pending.reject({ status: 403 });
    await flushCalendarWork();
    assert.equal(renderCards().length, 2, "obsolete permission failures cannot clear newly accepted cards");
    assert.equal(counts.at(-1).all, 1);
    const [next] = findCalendarElements(view, (node) => node.props["aria-label"] === "다음 기간");
    next.props.onClick();
    assert.equal(renderCards().length, 0);
    assert.equal(counts.at(-1).all, 0, "counts cannot retain the previous month");
    const { input, pending } = followupReads[2];
    const nextCompleted = { ...completed, id: "next-id", appointmentId: "next-id", scheduledAt: input.rangeStart };
    pending.resolve([completed, nextCompleted]);
    await flushCalendarWork();
    assert.deepEqual(renderCards().map((node) => node.props["data-registration-calendar-appointment-id"]), ["next-id", "next-id"]);
    assert.equal(counts.at(-1).all, 1, "count uses the same visible status and date range as the cards");
    refreshToken += 1;
    assert.equal(renderCards().length, 2, "accepted cards remain actionable only while same-scope refresh is pending");
    followupReads[3].pending.reject({ code: "42501" });
    await flushCalendarWork();
    assert.equal(renderCards().length, 0, "confirmed access failure must remove private click targets");
    assert.equal(counts.at(-1).all, 0);
    assert.equal(findCalendarElements(view, (node) => node.props.role === "alert").length, 1);
    const [retry] = findCalendarElements(view, (node) => typeof node.props.onClick === "function" && Array.isArray(node.props.children) && node.props.children.some((child) => typeof child === "string" && child.includes("다시 시도")));
    retry.props.onClick();
    assert.equal(renderCards().length, 0, "retry cannot resurrect denied cache");
    followupReads[4].pending.resolve([nextCompleted]);
    await flushCalendarWork();
    assert.equal(renderCards().length, 2, "successful retry restores only newly accepted data");
    assert.equal(counts.at(-1).all, 1);

  } finally {
    hookHarness.cleanup();
  }
});

test("과목과 트랙을 영어, 수학, 과학 레지스트리 순서로 함께 정렬한다", async () => {
  const { buildRegistrationAppointmentCalendarItems } = await loadModel();
  const [item] = buildRegistrationAppointmentCalendarItems([
    calendarRow({
      track_ids: ["track-science", "track-math", "track-english"],
      subjects: ["과학", "수학", "영어"],
    }),
  ]);

  assert.deepEqual(item.trackIds, ["track-english", "track-math", "track-science"]);
  assert.deepEqual(item.subjects, ["영어", "수학", "과학"]);
});

test("종류·상태·알림 리비전·예약 시각이 잘못된 행은 조용히 숨기지 않고 거절한다", async () => {
  const { buildRegistrationAppointmentCalendarItems } = await loadModel();
  const invalidRows = [
    calendarRow({ kind: "phone" }),
    calendarRow({ status: "waiting" }),
    calendarRow({ notification_revision: "3" }),
    calendarRow({ notification_revision: 0 }),
    calendarRow({ notification_revision: 1.5 }),
    calendarRow({ scheduled_at: "2026-07-15" }),
    calendarRow({ scheduled_at: "2026-02-30T10:30:00+09:00" }),
    calendarRow({ scheduled_at: "2026-07-15T25:30:00+09:00" }),
    calendarRow({ scheduled_at: "2026-07-15T10:30:00+16:00" }),
  ];

  for (const row of invalidRows) {
    assert.throws(
      () => buildRegistrationAppointmentCalendarItems([row]),
      /registration_appointment_calendar_row_invalid/,
    );
  }

  const boundaryTimestamp = "2026-07-15T10:30:00+15:59";
  assert.equal(
    buildRegistrationAppointmentCalendarItems([
      calendarRow({ scheduled_at: boundaryTimestamp }),
    ])[0].scheduledAt,
    boundaryTimestamp,
  );
});

test("뷰의 appointment 단일 행 계약이 깨지면 중복을 숨기지 않고 거절한다", async () => {
  const { buildRegistrationAppointmentCalendarItems } = await loadModel();

  assert.throws(
    () => buildRegistrationAppointmentCalendarItems([
      calendarRow(),
      calendarRow({ subjects: ["영어"], track_ids: ["track-english"] }),
    ]),
    /registration_appointment_calendar_row_invalid:duplicate_appointment_id/,
  );
});

test("딥 링크는 taskId, appointmentId, view 순서를 고정하고 값을 인코딩한다", async () => {
  const { buildRegistrationAppointmentHref } = await loadModel();

  assert.equal(
    buildRegistrationAppointmentHref("task / 1", "appointment / 1"),
    "/admin/registration?taskId=task+%2F+1&appointmentId=appointment+%2F+1&view=calendar",
  );
});

test("브라우저 검증은 실제 달력 항목으로 같은 신청서를 열고 예약 섹션에 초점을 둔다", async () => {
  const [verifierSource, caseListSource] = await Promise.all([
    readFile(verifierUrl, "utf8"),
    readFile(caseListModelUrl, "utf8"),
  ]);
  const start = verifierSource.indexOf("async function verifyRegistrationSubjectTrackFixture");
  const end = verifierSource.indexOf("async function login", start);
  const verifier = verifierSource.slice(start, end);

  assert.match(verifier, /fixture-appointment-dual-test/);
  assert.match(verifier, /view:\s*"calendar"/);
  assert.match(verifier, /appointmentId:\s*"fixture-appointment-dual-test"/);
  assert.match(verifier, /data-registration-calendar-item/);
  assert.match(verifier, /calendarItem\.click\(\)/);
  assert.match(verifier, /calendar focus/);
  assert.match(verifier, /registration-application-level_test/);
  assert.match(verifier, /data-registration-appointment-focus/);
  assert.match(verifier, /data-registration-appointment-shared-controls/);
  assert.match(verifier, /data-registration-appointment-subjects="영어\|수학"/);
  assert.doesNotMatch(verifier, /예약 저장[^\n]*click\(/);
  assert.doesNotMatch(caseListSource, /appointmentId|appointment_id/);
});

test("서울 자정 경계와 연말을 기준으로 날짜 키를 계산한다", async () => {
  const { getSeoulRegistrationDateKey } = await loadModel();

  assert.equal(getSeoulRegistrationDateKey("2026-07-31T14:59:59.999Z"), "2026-07-31");
  assert.equal(getSeoulRegistrationDateKey("2026-07-31T15:00:00.000Z"), "2026-08-01");
  assert.equal(getSeoulRegistrationDateKey("2026-12-31T15:00:00.000Z"), "2027-01-01");
  assert.equal(getSeoulRegistrationDateKey(new Date("2024-02-29T14:59:59.999Z")), "2024-02-29");
  assert.equal(getSeoulRegistrationDateKey(new Date("2024-02-29T15:00:00.000Z")), "2024-03-01");
  assert.throws(
    () => getSeoulRegistrationDateKey("not-a-timestamp"),
    /registration_appointment_calendar_invalid_timestamp/,
  );
});

test("월 범위는 윤일과 연말을 넘겨도 서울 자정 반개방 구간을 만든다", async () => {
  const { getRegistrationAppointmentCalendarRange } = await loadModel();

  assert.deepEqual(getRegistrationAppointmentCalendarRange("month", "2024-02-29"), {
    startDateKey: "2024-02-01",
    endDateKey: "2024-03-01",
    rangeStart: "2024-02-01T00:00:00+09:00",
    rangeEnd: "2024-03-01T00:00:00+09:00",
  });
  assert.deepEqual(getRegistrationAppointmentCalendarRange("month", "2026-12-31"), {
    startDateKey: "2026-12-01",
    endDateKey: "2027-01-01",
    rangeStart: "2026-12-01T00:00:00+09:00",
    rangeEnd: "2027-01-01T00:00:00+09:00",
  });
});

test("주 범위는 월요일부터 다음 월요일 전까지이며 월말·연말을 안전하게 넘긴다", async () => {
  const { getRegistrationAppointmentCalendarRange } = await loadModel();

  assert.deepEqual(getRegistrationAppointmentCalendarRange("week", "2027-01-01"), {
    startDateKey: "2026-12-28",
    endDateKey: "2027-01-04",
    rangeStart: "2026-12-28T00:00:00+09:00",
    rangeEnd: "2027-01-04T00:00:00+09:00",
  });
  assert.deepEqual(getRegistrationAppointmentCalendarRange("week", "2024-02-29"), {
    startDateKey: "2024-02-26",
    endDateKey: "2024-03-04",
    rangeStart: "2024-02-26T00:00:00+09:00",
    rangeEnd: "2024-03-04T00:00:00+09:00",
  });
  assert.throws(
    () => getRegistrationAppointmentCalendarRange("month", "2026-02-30"),
    /registration_appointment_calendar_invalid_date_key/,
  );
  assert.throws(
    () => getRegistrationAppointmentCalendarRange("day", "2026-07-15"),
    /registration_appointment_calendar_invalid_view/,
  );
});

test("달력 뷰 SQL은 정규 예약·보안·권한·조회 인덱스 계약을 고정한다", async () => {
  const source = await readFile(migrationUrl, "utf8");
  const normalized = source.replace(/\s+/g, " ").trim();

  assert.match(
    normalized,
    /create or replace view public\.ops_registration_appointment_calendar with \(security_invoker = true\) as/i,
  );
  for (const column of [
    "appointment_id",
    "task_id",
    "student_name",
    "kind",
    "scheduled_at",
    "place",
    "status",
    "notification_revision",
    "track_ids",
    "subjects",
  ]) {
    assert.match(normalized, new RegExp(`\\b${column}\\b`, "i"));
  }
  assert.match(normalized, /from public\.ops_registration_level_tests level_test/i);
  assert.match(normalized, /from public\.ops_registration_consultations consultation/i);
  assert.match(normalized, /consultation\.mode = 'visit'/i);
  assert.match(normalized, /union/i);
  assert.doesNotMatch(normalized, /union all/i);
  assert.match(normalized, /array_agg\(\s*participant\.track_id\s+order by[\s\S]*participant\.subject[\s\S]*'영어'[\s\S]*'수학'/i);
  assert.match(normalized, /array_agg\(\s*participant\.subject\s+order by[\s\S]*participant\.subject[\s\S]*'영어'[\s\S]*'수학'/i);
  assert.match(
    normalized,
    /create index if not exists ops_registration_appointments_status_scheduled_id_idx on public\.ops_registration_appointments \(status, scheduled_at, id\)/i,
  );
  assert.match(normalized, /revoke all on table public\.ops_registration_appointment_calendar from public, anon, authenticated/i);
  assert.match(normalized, /grant select on table public\.ops_registration_appointment_calendar to authenticated/i);
  assert.doesNotMatch(normalized, /academic_events/i);
  assert.doesNotMatch(normalized, /ready_at|legacy|notification_revision\s*::/i);
});

test("pgTAP 달력 계약 수와 계획 수가 일치한다", async () => {
  const source = await readFile(pgTapUrl, "utf8");
  const planMatch = source.match(/select plan\((\d+)\);/);
  const assertionCount = (
    source.match(
      /^select\s+(?:ok|is|isnt|is_empty|isnt_empty|lives_ok|throws_ok|results_eq|set_eq|bag_eq|col_is_null|col_not_null)\s*\(/gim,
    ) || []
  ).length;

  assert.ok(planMatch);
  assert.ok(Number(planMatch[1]) >= 168);
  assert.equal(Number(planMatch[1]), assertionCount);
  for (let assertion = 161; assertion <= 168; assertion += 1) {
    assert.match(source, new RegExp(`registration_contract\\(${assertion}\\)`));
  }
});

test("getSeoulRegistrationDateKey matches Intl Asia/Seoul across midnight, leap day, and pre-1989 DST boundaries", async () => {
  const { getSeoulRegistrationDateKey } = await loadModel();
  const intl = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const cases = [
    "2026-12-31T14:59:59.999Z",
    "2026-12-31T15:00:00.000Z",
    "2024-02-28T15:00:00.000Z",
    "2024-02-29T14:59:59.999Z",
    "1989-01-01T00:00:00.000Z",
    "1988-05-07T14:30:00.000Z",
    "1988-05-08T14:30:00.000Z",
    "1988-10-08T14:30:00.000Z",
  ];
  for (const input of cases) {
    const expected = intl.format(new Date(input));
    assert.equal(getSeoulRegistrationDateKey(input), expected, `mismatch for ${input}`);
  }
  assert.throws(() => getSeoulRegistrationDateKey("not-a-date"), /registration_appointment_calendar_invalid_timestamp/);
});
