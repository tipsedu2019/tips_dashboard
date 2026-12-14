import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { JSDOM } from "jsdom";
import { act, createElement, StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import ts from "typescript";

const require = createRequire(import.meta.url);
const rootPath = path.resolve(import.meta.dirname, "..");
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function loadTable() {
  const cache = new Map();
  function load(file) {
    if (cache.has(file)) return cache.get(file).exports;
    const output = ts.transpileModule(readFileSync(file, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
      fileName: file,
    }).outputText;
    const runtimeModule = { exports: {} };
    cache.set(file, runtimeModule);
    const resolve = (specifier) => {
      if (specifier === "next/navigation") return {
        useRouter: () => ({ replace() { assert.fail("class filters must keep native history"); }, push() {} }),
        usePathname: () => window.location.pathname,
        useSearchParams: () => new URLSearchParams(window.location.search),
      };
      if (specifier === "@/lib/supabase") return { supabase: null };
      if (!specifier.startsWith(".") && !specifier.startsWith("@/")) return require(specifier);
      const base = specifier.startsWith("@/")
        ? path.join(rootPath, "src", specifier.slice(2))
        : path.resolve(path.dirname(file), specifier);
      const target = [base, `${base}.ts`, `${base}.tsx`, `${base}.js`].find((candidate) => existsSync(candidate));
      return load(target);
    };
    vm.runInThisContext(`(function(require,module,exports){${output}\n})`, { filename: file })(resolve, runtimeModule, runtimeModule.exports);
    return runtimeModule.exports;
  }
  return {
    ...load(path.join(rootPath, "src/features/management/management-data-table.tsx")),
    ...load(path.join(rootPath, "src/features/management/class-filter-panel.tsx")),
  };
}

async function mountTable(t, query = "", { delayHistoryPatch = false, kind = "classes", panel = null, width = 1440, filterOptions } = {}) {
  const dom = new JSDOM("<div id='root'></div>", { url: `https://test.invalid/admin/${kind}${query}` });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  for (const key of ["Element", "HTMLElement", "DocumentFragment", "MutationObserver", "CustomEvent", "Event", "Node", "NodeFilter", "HTMLInputElement", "HTMLButtonElement"]) {
    globalThis[key] = dom.window[key];
  }
  globalThis.getComputedStyle = dom.window.getComputedStyle;
  globalThis.ResizeObserver = class { observe() {} disconnect() {} };
  window.requestAnimationFrame = (callback) => window.setTimeout(callback, 0);
  window.cancelAnimationFrame = window.clearTimeout;
  window.scrollTo = () => {};
  window.innerWidth = width;
  window.matchMedia = (media) => ({ media, matches: media === "(max-width: 767px)" && width < 768, addEventListener() {}, removeEventListener() {} });
  const replacements = [];
  const replaceState = window.history.replaceState.bind(window.history);
  window.history.replaceState = (data, unused, url) => {
    replacements.push({ data, url });
    replaceState(data, unused, url);
  };
  const { ManagementDataTable, ClassFilterPanel } = loadTable();
  const { normalizeClassManagementRecord } = await import("../src/features/management/records.js");
  const rows = [
    normalizeClassManagementRecord({ id: "class-Z", name: "Z 수업", subject: "수학", status: "종강" }),
    normalizeClassManagementRecord({ id: "class-A", name: "A 수업", subject: "수학", status: "종강" }),
  ];
  const props = {
    kind, rows: kind === "classes" ? rows : [], stats: [], loading: false, page: 11, pageSize: 10, totalCount: 102,
    sort: [{ id: "title", desc: true }], displayedScope: "same-class-list", actions: {},
    badgeLabel: kind === "classes" ? "과목" : "학년", statusLabel: kind === "classes" ? "수업 상태" : "재원 상태", emptyLabel: kind === "classes" ? "수업" : "학생",
    filterOptions: filterOptions ?? {
      subject: ["수학", "영어"], grade: ["고1"], teacher: ["이선생"], classroom: ["A실"],
      school: ["합성중학교"], schoolCategory: ["중등"],
      periods: [{ value: "period-default", label: "2026 2학기", isDefault: true }],
    },
    onPageChange() {}, onSortChange() {}, onPageSizePreferenceChange() {},
  };
  let canonicalUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  function RouterHistory({ children }) {
    useEffect(() => {
      let active = true;
      const original = window.history.replaceState;
      // Next installs this parent passive effect after the table's mount effect.
      window.history.replaceState = (data, unused, url) => {
        if (!data?.__NA) canonicalUrl = String(url);
        original(data, unused, url);
      };
      queueMicrotask(() => {
        if (active) window.history.replaceState({ __NA: true }, "", canonicalUrl);
      });
      return () => { active = false; window.history.replaceState = original; };
    }, []);
    return children;
  }
  const root = createRoot(document.getElementById("root"));
  t.after(async () => { await act(async () => root.unmount()); dom.window.close(); });
  const render = async (nextOptions) => {
    if (nextOptions) props.filterOptions = nextOptions;
    const boundary = delayHistoryPatch ? RouterHistory : StrictMode;
    await act(async () => root.render(createElement(boundary, null, panel ? createElement(ClassFilterPanel, panel) : createElement(ManagementDataTable, props))));
  };
  await render();
  return { render, replacements, replaceState };
}

test("legacy class period links remove only period and retain search, filters, page, sort and detail", async (t) => {
  const query = new URLSearchParams({
    period: "legacy-period", q: "수학 심화", status: "종강", subject: "수학", grade: "고1",
    teacher: "이선생", classroom: "A실", page: "11", sort: JSON.stringify([{ id: "title", desc: true }]),
    classId: "class-Z", source: "bookmark",
  });
  const expected = new URLSearchParams(query);
  expected.delete("period");
  const page = await mountTable(t, `?${query}#class-detail`);

  assert.equal(window.location.search, `?${expected}`);
  assert.equal(window.location.hash, "#class-detail");
  assert.equal(page.replacements.length, 1, "StrictMode cleanup must not loop or rewrite other query state");
  assert.equal(page.replacements[0].data, null, "Next must receive an external history update");
  assert.equal(document.querySelector('input[aria-label="수업 검색"]').value, "수학 심화");
  assert.equal(document.querySelector('button[aria-current="page"]').textContent, "11");
  const renderedRows = [...document.querySelectorAll('tr[data-management-row="true"]')];
  assert.equal(renderedRows.length, 2, "the server page must not be filtered or sliced again");
  assert.ok(renderedRows[0].textContent.includes("Z 수업"), "server sort order is retained");

  await page.render();
  assert.equal(page.replacements.length, 1, "cleaned URL must stay stable after hydration");
  assert.equal(document.querySelector('button[aria-label="필터"]'), null);
  assert.equal(document.querySelector('[aria-label="기간"]'), null);
  assert.equal(document.querySelector('#period-filter'), null);
  assert.doesNotMatch(document.body.textContent, /2026 2학기|기간 없음/);
  assert.equal(document.querySelector('#status-filter').textContent, "종강");
  for (const id of ["subject", "grade", "teacher"]) {
    assert.ok(document.querySelector(`#class-${id}-filter`), `${id} filter stays immediately available`);
  }
  assert.equal(document.querySelectorAll('button[aria-label^="추가 필터"]').length, 0);
  const classroom = document.querySelector("#class-classroom-filter");
  assert.equal(classroom?.textContent, "A실");
  assert.equal(classroom.closest("[hidden]"), null);
  classroom.focus();
  assert.equal(document.activeElement, classroom);
  assert.equal(window.location.search, `?${expected}`, "focusing the direct filter leaves navigation intact");
});

test("a single school is directly available and reset preserves the student detail context", async (t) => {
  const query = new URLSearchParams({ school: "합성중학교", page: "11", studentId: "student-Z", source: "bookmark" });
  await mountTable(t, `?${query}`, { kind: "students" });
  const toolbar = document.querySelector('[data-testid="student-quick-filters"]');
  const school = toolbar.querySelector("#student-school-filter");
  assert.equal(school?.textContent, "합성중학교");
  assert.equal(document.querySelectorAll("#student-school-filter").length, 1);
  assert.equal(document.querySelectorAll('button[aria-label^="추가 필터"]').length, 0);
  assert.deepEqual([...toolbar.querySelectorAll('[role="combobox"]')].map(e => e.getAttribute("aria-label")),
    ["재원 상태", "학교 구분", "학교", "학년"]);
  const reset = [...toolbar.querySelectorAll("button")].find(button => button.textContent === "조건 초기화");
  await act(async () => reset.click());
  const params = new URLSearchParams(window.location.search);
  assert.equal(params.get("school"), null);
  assert.equal(params.get("page"), null);
  assert.equal(params.get("studentId"), "student-Z");
  assert.equal(params.get("source"), "bookmark");
});

test("student bookmarks survive late and incomplete school and grade metadata", async (t) => {
  const query = new URLSearchParams({ status: "재원", school: "합성중학교", grade: "중3", page: "11", studentId: "student-Z" });
  const page = await mountTable(t, `?${query}`, { kind: "students", filterOptions: {} });
  const assertSelection = () => {
    assert.equal(document.querySelector("#student-school-filter")?.textContent, "합성중학교");
    assert.equal(document.querySelector("#student-grade-filter")?.textContent, "중3");
    assert.equal(window.location.search, `?${query}`);
    assert.equal(page.replacements.length, 0);
  };
  assertSelection();
  await page.render({ school: ["다른중학교"], grade: [] });
  assertSelection();
  await page.render({ school: ["합성중학교"], grade: ["중3"] });
  assertSelection();
});

test("genuinely grouped secondary conditions retain a keyboard disclosure and active summaries", async (t) => {
  const expected = new URLSearchParams({ classroom: "A실", page: "11" });
  const select = (id, label, value, secondary) => ({
    id, label, value, secondary, allowEmpty: true, options: [{ label: "A실", value: "A실" }], onChange() {},
  });
  await mountTable(t, `?${expected}`, { panel: {
    selects: [select("subject", "과목", "", false), select("class-classroom", "강의실", "A실", true), select("teacher", "선생님", "", true)],
    searchValue: "", searchPlaceholder: "수업 검색", onSearchChange() {},
  } });
  assert.ok(document.querySelector("#subject-filter"));
  assert.equal(document.querySelector("#teacher-filter"), null);
  const disclosure = document.querySelector('button[aria-controls][aria-label^="추가 필터"]');
  assert.ok(disclosure, "the existing classroom condition is retrievable through the extra filters control");
  assert.equal(disclosure.getAttribute("aria-label"), "추가 필터, 강의실: A실");
  assert.equal(disclosure.getAttribute("aria-expanded"), "false");
  assert.equal(document.querySelector("#class-classroom-filter"), null, "collapsed conditions must not create focusable controls");
  await act(async () => disclosure.click());
  assert.equal(disclosure.getAttribute("aria-expanded"), "true");
  assert.equal(document.querySelector("#class-classroom-filter")?.textContent, "A실");
  assert.ok(document.querySelector("#teacher-filter"));
  assert.equal(window.location.search, `?${expected}`, "disclosure does not change list filters");
  await act(async () => disclosure.click());
  assert.equal(disclosure.getAttribute("aria-expanded"), "false");
  assert.equal(document.querySelector("#class-classroom-filter"), null);
  assert.equal(disclosure.getAttribute("aria-label"), "추가 필터, 강의실: A실");
});

test("initial class period cleanup waits for the router history patch before canonical URL restoration", async (t) => {
  const page = await mountTable(t, "?period=retired-period&classId=class-Z&tab=basic&page=11#details", { delayHistoryPatch: true });
  assert.equal(window.location.search, "?classId=class-Z&tab=basic&page=11");
  assert.equal(window.location.hash, "#details");
  assert.ok(page.replacements.some(({ data }) => data?.__NA), "fixture must exercise the later framework URL restoration");
  assert.equal(document.querySelector('button[aria-current="page"]').textContent, "11");
});

test("period URL cleanup preserves selected rows and never restores a configured default period", async (t) => {
  const page = await mountTable(t, "?page=11&classId=class-Z");
  assert.equal(page.replacements.length, 0, "opening all continuous classes must not inject a default period");
  const rowCheckbox = () => document.querySelector('tr[data-management-row="true"] [role="checkbox"]');
  await act(async () => rowCheckbox().click());
  assert.equal(rowCheckbox().getAttribute("aria-checked"), "true");
  page.replaceState(null, "", "/admin/classes?page=11&classId=class-Z&period=old");
  await page.render();
  assert.equal(window.location.search, "?page=11&classId=class-Z");
  assert.equal(rowCheckbox().getAttribute("aria-checked"), "true", "retiring an ignored filter must not clear selection");
  assert.equal(page.replacements.length, 1);
  await page.render();
  assert.equal(page.replacements.length, 1);
});

test("resetting active class filters clears the page while keeping the detail link without a period", async (t) => {
  const page = await mountTable(t, "?period=old&page=11&q=math&status=종강&classroom=A실&classId=class-Z&sort=%5B%5D");
  await page.render();
  assert.equal(document.querySelector('button[aria-label="필터"]'), null);
  const reset = [...document.querySelectorAll('button')].find((button) => button.textContent.trim() === "조건 초기화");
  assert.ok(reset);
  await act(async () => reset.click());
  const params = new URLSearchParams(window.location.search);
  for (const key of ["period", "page", "q", "status", "classroom"]) assert.equal(params.get(key), null, key);
  assert.equal(params.get("classId"), "class-Z");
  assert.equal(params.get("sort"), "[]");
});

for (const [kind, label, fields] of [
  ["classes", "수업", ["수업 상태", "과목", "학년", "선생님", "강의실"]],
  ["students", "학생", ["재원 상태", "학교 구분", "학교", "학년"]],
]) {
  test(`mobile ${kind} opens a single two-column sheet with every condition and no duplicate control`, async (t) => {
    await mountTable(t, "", { kind, width: 390 });
    const opener = document.querySelector(`button[aria-label^="${label} 검색 조건 필터"]`);
    assert.ok(opener);
    await act(async () => opener.click());
    const sheet = document.querySelector('[data-slot="data-table-filter-fields"]');
    assert.ok(sheet);
    assert.deepEqual([...sheet.querySelectorAll('[role="combobox"]')].map(node => node.getAttribute("aria-label")), fields);
    assert.equal(document.querySelectorAll('[role="combobox"]').length, fields.length + 1, "only the page-size selector stays outside the sheet");
    assert.equal(document.querySelectorAll('[aria-label^="추가 필터"]').length, 0);
    assert.match(sheet.className, /grid-cols-2/);
    assert.doesNotMatch(sheet.className, /grid-cols-1/);
  });
}

test("release filter: classroom remains visible when a search or the option limit omits its active value", async t => {
  const query = new URLSearchParams({ classroom: "A실", page: "11", q: "합성 수업", classId: "class-Z" });
  const page = await mountTable(t, `?${query}`);
  const trigger = () => document.querySelector("#class-classroom-filter");
  assert.equal(trigger().textContent, "A실");
  for (const classroom of [[], Array.from({ length: 500 }, (_, index) => `합성 ${index}실`), ["A실", "B실"]]) {
    await page.render({ classroom });
    assert.equal(trigger().textContent, "A실");
    assert.equal(window.location.search, `?${query}`);
  }
  const reset = [...document.querySelectorAll("button")].find(button => button.textContent.includes("조건 초기화"));
  await act(async () => reset.click());
  assert.equal(trigger().textContent, "전체 강의실");
  assert.equal(new URLSearchParams(window.location.search).get("classroom"), null);
  assert.equal(new URLSearchParams(window.location.search).get("classId"), "class-Z");
});
