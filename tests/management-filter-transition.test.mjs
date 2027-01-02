import test from "node:test";
import assert from "node:assert/strict";

const moduleUrl = new URL(
  "../src/features/management/management-filter-transition.js",
  import.meta.url,
);

async function loadTransitionModel() {
  try {
    return await import(moduleUrl);
  } catch {
    return null;
  }
}

test("student filter selection stays optimistic until the URL catches up", async () => {
  const model = await loadTransitionModel();
  assert.ok(model, "management filter transition model should exist");

  const current = {
    q: "",
    status: "",
    schoolCategory: "middle",
    school: "",
    grade: "",
  };
  const pending = { ...current };
  const staleUrl = { ...current, schoolCategory: "" };

  assert.deepEqual(
    model.reconcilePendingManagementFilters({ current, requested: staleUrl, pending }),
    { filters: current, pending },
  );

  assert.deepEqual(
    model.reconcilePendingManagementFilters({ current, requested: pending, pending }),
    { filters: pending, pending: null },
  );

  const externalNavigation = { ...current, schoolCategory: "high" };
  assert.deepEqual(
    model.reconcilePendingManagementFilters({
      current,
      requested: externalNavigation,
      pending: null,
    }),
    { filters: externalNavigation, pending: null },
  );
});

test("management refresh keeps existing rows instead of replacing them with short skeletons", async () => {
  const model = await loadTransitionModel();
  assert.ok(model, "management filter transition model should exist");

  assert.equal(model.shouldRenderManagementInitialLoading(true, 0), true);
  assert.equal(model.shouldRenderManagementInitialLoading(true, 30), false);
  assert.equal(model.shouldRenderManagementInitialLoading(false, 0), false);
});

test("student filter URL updates use native history without an RSC navigation", async () => {
  const model = await loadTransitionModel();
  assert.ok(model, "management filter transition model should exist");

  const calls = [];
  const history = {
    replaceState: (...args) => calls.push(args),
  };

  model.replaceManagementListUrl(history, "/admin/students?schoolCategory=middle");
  assert.deepEqual(calls, [[null, "", "/admin/students?schoolCategory=middle"]]);
});

test("student school category keeps server values and shows Korean labels", async () => {
  const model = await loadTransitionModel();
  assert.ok(model, "management filter transition model should exist");

  assert.equal(model.formatStudentSchoolCategoryLabel("elementary"), "초등");
  assert.equal(model.formatStudentSchoolCategoryLabel("middle"), "중등");
  assert.equal(model.formatStudentSchoolCategoryLabel("high"), "고등");
  assert.equal(model.formatStudentSchoolCategoryLabel("중등"), "중등");
  assert.deepEqual(
    model.sortStudentSchoolCategoryValues(["middle", "elementary", "high"]),
    ["elementary", "middle", "high"],
  );
});

test("class deep-link search never rewrites URL-owned status or period filters", async () => {
  const model = await loadTransitionModel();
  assert.ok(model, "management filter transition model should exist");

  const directStatusLink = model.reconcilePendingManagementSearch({
    pendingSearch: null,
    currentInput: "없는검색어",
    debouncedInput: "없는검색어",
    requestedSearch: "없는검색어",
    composing: false,
  });
  assert.deepEqual(directStatusLink, {
    shouldSyncUrl: false,
    pendingSearch: null,
  });

  const directPeriodLink = model.reconcilePendingManagementSearch({
    pendingSearch: null,
    currentInput: "테스트",
    debouncedInput: "테스트",
    requestedSearch: "테스트",
    composing: false,
  });
  assert.deepEqual(directPeriodLink, {
    shouldSyncUrl: false,
    pendingSearch: null,
  });
});

test("user-owned search writes once after debounce and stops after the URL catches up", async () => {
  const model = await loadTransitionModel();
  assert.ok(model, "management filter transition model should exist");

  assert.deepEqual(
    model.reconcilePendingManagementSearch({
      pendingSearch: "새 검색",
      currentInput: "새 검색",
      debouncedInput: "이전 검색",
      requestedSearch: "이전 검색",
      composing: false,
    }),
    { shouldSyncUrl: false, pendingSearch: "새 검색" },
  );

  assert.deepEqual(
    model.reconcilePendingManagementSearch({
      pendingSearch: "새 검색",
      currentInput: "새 검색",
      debouncedInput: "새 검색",
      requestedSearch: "이전 검색",
      composing: false,
    }),
    { shouldSyncUrl: true, pendingSearch: "새 검색" },
  );

  assert.deepEqual(
    model.reconcilePendingManagementSearch({
      pendingSearch: "새 검색",
      currentInput: "새 검색",
      debouncedInput: "새 검색",
      requestedSearch: "새 검색",
      composing: false,
    }),
    { shouldSyncUrl: false, pendingSearch: null },
  );

  assert.deepEqual(
    model.reconcilePendingManagementSearch({
      pendingSearch: null,
      currentInput: "새 검색",
      debouncedInput: "새 검색",
      requestedSearch: "뒤로가기 검색",
      composing: false,
    }),
    { shouldSyncUrl: false, pendingSearch: null },
  );
});

test("default period canonicalization preserves URL-owned class search and status", async () => {
  const model = await loadTransitionModel();
  assert.ok(model, "management filter transition model should exist");

  assert.deepEqual(
    model.withRequestedDefaultClassPeriod({
      q: "테스트",
      period: "",
      status: "종강",
      subject: "영어",
      grade: "중1",
      teacher: "김교사",
      classroom: "1강의실",
    }, "period-default"),
    {
      q: "테스트",
      period: "period-default",
      status: "종강",
      subject: "영어",
      grade: "중1",
      teacher: "김교사",
      classroom: "1강의실",
    },
  );
});

test("class period hydration preserves URL-owned values and only defaults an empty period", async () => {
  const model = await loadTransitionModel();
  assert.ok(model, "management filter transition model should exist");

  const options = [
    {
      value: "period-default",
      label: "2026년 1학기",
      aliases: ["2026-1"],
      isDefault: true,
    },
  ];

  assert.equal(
    model.resolveManagementPeriodFilterValue([], "period-deep-link", ""),
    "period-deep-link",
  );
  assert.equal(
    model.resolveManagementPeriodFilterValue(options, "period-deep-link", "period-default"),
    "period-deep-link",
  );
  assert.equal(
    model.resolveManagementPeriodFilterValue(options, "2026-1", "period-default"),
    "2026-1",
  );
  assert.equal(
    model.resolveManagementPeriodFilterValue(options, "", "period-default"),
    "period-default",
  );
});

test("class detail route parameters do not change the list filter request scope", async () => {
  const model = await loadTransitionModel();
  assert.ok(model, "management filter transition model should exist");
  assert.equal(
    typeof model.serializeManagementListFilters,
    "function",
    "management list filters should have a stable URL scope serializer",
  );

  const listUrl = "period=period-1&teacher=%EA%B3%A0%EB%8D%95%EC%9D%80";
  const detailUrl = `${listUrl}&classId=class-1&tab=basic&section=schedule`;
  const otherDetailTabUrl = `${listUrl}&classId=class-1&tab=students&studentId=student-1`;
  const expected = {
    kind: "classes",
    search: "",
    periodId: null,
    status: "수강",
    subject: null,
    grade: null,
    teacher: "고덕은",
    classroom: null,
  };

  assert.equal(
    model.serializeManagementListFilters("classes", listUrl),
    model.serializeManagementListFilters("classes", detailUrl),
  );
  assert.equal(
    model.serializeManagementListFilters("classes", detailUrl),
    model.serializeManagementListFilters("classes", otherDetailTabUrl),
  );
  assert.deepEqual(JSON.parse(model.serializeManagementListFilters("classes", detailUrl)), expected);
});

test("class URL reconciliation retains typed separator without treating it as a new search", async () => {
  const model = await loadTransitionModel();
  const currentInput = "고1 ";
  const requestedSearch = "고1";
  const state = model.reconcilePendingManagementSearch({
    pendingSearch: "고1", currentInput, debouncedInput: "고1", requestedSearch, composing: false,
  });
  assert.deepEqual(state, { shouldSyncUrl: false, pendingSearch: null });
  assert.equal(model.shouldApplyRequestedManagementSearch({ kind: "classes", currentInput, requestedSearch, composing: false, ...state }), false);
  const completed = currentInput + "통합과학2";
  assert.equal(completed, "고1 통합과학2");
  assert.equal(model.reconcilePendingManagementSearch({
    pendingSearch: completed, currentInput: completed, debouncedInput: completed, requestedSearch, composing: false,
  }).shouldSyncUrl, true);
});

test("management search preserves trailing separator across all kinds and still applies different URLs", async () => {
  const { shouldApplyRequestedManagementSearch: apply } = await loadTransitionModel();
  const args = { kind: "classes", pendingSearch: null, composing: false, currentInput: "고1 ", requestedSearch: "다른 검색" };
  assert.equal(apply(args), true);
  assert.equal(apply({ ...args, requestedSearch: "" }), true);
  assert.equal(apply({ ...args, currentInput: "고1통합과학2", requestedSearch: "고1 통합과학2" }), true);
  assert.equal(apply({ ...args, composing: true }), false);
  assert.equal(apply({ ...args, pendingSearch: "통합과학2" }), false);
  assert.equal(apply({ ...args, kind: "students", requestedSearch: "고1" }), false);
  assert.equal(apply({ ...args, kind: "textbooks", requestedSearch: "고1" }), false);
  assert.equal(apply({ ...args, kind: "students", requestedSearch: "중3" }), true);
  assert.equal(apply({ ...args, kind: "textbooks", requestedSearch: "중3" }), true);
});
