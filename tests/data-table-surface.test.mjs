import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import vm from "node:vm";

import { JSDOM } from "jsdom";
import { act, createElement, forwardRef } from "react";
import ts from "typescript";

const require = createRequire(import.meta.url);
const componentUrl = new URL("../src/components/data-table/data-table-surface.tsx", import.meta.url);

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function passthrough(tag) {
  return forwardRef(function Passthrough({ children, ...props }, ref) {
    return createElement(tag, { ...props, ref }, children);
  });
}

function classNames(...values) {
  return values.flat(Infinity).filter(Boolean).join(" ");
}

async function loadSurface() {
  const source = await readFile(componentUrl, "utf8");
  const output = ts.transpileModule(source, {
    compilerOptions: {
      esModuleInterop: true,
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: componentUrl.pathname,
  }).outputText;
  const runtimeModule = { exports: {} };
  const icons = {
    ArrowDown: (props) => createElement("svg", { ...props, "data-icon": "down" }),
    ArrowUp: (props) => createElement("svg", { ...props, "data-icon": "up" }),
    ChevronsUpDown: (props) => createElement("svg", { ...props, "data-icon": "unsorted" }),
  };
  const runtimeRequire = (specifier) => {
    if (specifier === "react" || specifier === "react/jsx-runtime") return require(specifier);
    if (specifier === "lucide-react") return icons;
    if (specifier === "@/hooks/use-mobile") return { useIsMobile: () => window.innerWidth < 768 };
    if (specifier === "@/components/ui/table") {
      return { TableCell: passthrough("td"), TableHead: passthrough("th"), TableRow: passthrough("tr") };
    }
    if (specifier === "@/components/ui/button") return { Button: passthrough("button") };
    if (specifier === "@/lib/utils") return { cn: classNames };
    return require(specifier);
  };
  const factory = vm.runInThisContext(`(function(require, module, exports) {${output}\n})`, { filename: componentUrl.pathname });
  factory(runtimeRequire, runtimeModule, runtimeModule.exports);
  return runtimeModule.exports;
}

function installDom() {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "https://example.test" });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: dom.window.navigator });
  globalThis.HTMLElement = dom.window.HTMLElement;
  return dom;
}

test("pinned wrapping cells inherit row interaction colors without changing legacy table defaults", async (t) => {
  const dom = installDom();
  t.after(() => dom.window.close());
  const { DataTableBodyCell, DataTableBodyRow } = await loadSurface();
  const container = document.createElement("table");
  document.body.append(container);
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(container);

  await act(async () => root.render(createElement("tbody", null,
    createElement(DataTableBodyRow, { "data-state": "selected" },
      createElement(DataTableBodyCell, { pin: { left: 40, layer: 10 }, wrap: true }, "긴 운영 메모"),
    ),
  )));

  const row = container.querySelector("tr");
  const cell = container.querySelector("td");
  assert.ok(row.className.includes("h-[var(--table-row-height)]"));
  assert.match(row.className, /data-\[state=selected\]:bg-accent/);
  assert.equal(cell.style.left, "40px");
  assert.equal(cell.style.zIndex, "10");
  assert.match(cell.className, /whitespace-normal/);
  assert.match(cell.className, /break-words/);
  assert.match(cell.className, /group-hover\/data-table-row:bg-muted/);
  assert.match(cell.className, /group-data-\[state=selected\]\/data-table-row:bg-accent/);

  await act(async () => root.unmount());
});

test("sort button exposes the current state and describes the next direction", async (t) => {
  const dom = installDom();
  t.after(() => dom.window.close());
  const { DataTableSortButton } = await loadSurface();
  const container = document.createElement("div");
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(container);

  await act(async () => root.render(createElement(DataTableSortButton, { direction: "asc", label: "이름" }, "이름")));
  const button = container.querySelector("button");
  assert.equal(button.dataset.state, "sorted");
  assert.equal(button.getAttribute("aria-label"), "이름 내림차순 정렬");
  assert.equal(button.querySelector("svg")?.dataset.icon, "up");

  await act(async () => root.render(createElement(DataTableSortButton, { direction: false, label: "이름" }, "이름")));
  assert.equal(container.querySelector("button")?.dataset.state, "unsorted");
  assert.equal(container.querySelector("button")?.getAttribute("aria-label"), "이름 오름차순 정렬");
  assert.equal(container.querySelector("svg")?.dataset.icon, "unsorted");

  await act(async () => root.unmount());
});

test("toolbar and viewport keep their semantic slots and forward the scrollport ref", async (t) => {
  const dom = installDom();
  t.after(() => dom.window.close());
  const { DataTableToolbar, DataTableViewport } = await loadSurface();
  const container = document.createElement("div");
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(container);
  const viewportRef = { current: null };

  await act(async () => root.render(createElement("div", null,
    createElement(DataTableToolbar, null, "도구"),
    createElement(DataTableViewport, { ref: viewportRef, role: "region", "aria-label": "학생 목록 스크롤" }, "표"),
  )));

  assert.equal(container.querySelector("[data-slot=data-table-toolbar]")?.textContent, "도구");
  assert.equal(viewportRef.current, container.querySelector("[data-slot=data-table-viewport]"));
  assert.equal(viewportRef.current.getAttribute("aria-label"), "학생 목록 스크롤");
  assert.match(viewportRef.current.className, /overflow-auto/);

  await act(async () => root.unmount());
});

test("management lists share the opt-in surface without replacing domain state ownership", async () => {
  const source = await readFile(new URL("../src/features/management/management-data-table.tsx", import.meta.url), "utf8");

  assert.match(source, /<DataTableToolbar/);
  assert.match(source, /<DataTableViewport/);
  assert.match(source, /<DataTableHeaderCell/);
  assert.match(source, /<DataTableBodyCell[\s\S]*?wrap/);
  assert.match(source, /<DataTableSortButton[\s\S]*?direction=\{sortState\}/);
  assert.match(source, /kind === "classes" \? \(\s*<ClassFilterPanel\s+selects=\{classFilterSelects\}/);
  assert.match(source, /kind === "students" \? \(\s*<DataTableWorkspaceToolbar/);
  assert.match(source, /const STORAGE_VERSION = MANAGEMENT_TABLE_STORAGE_VERSION/);
  assert.match(source, /useDebouncedValue\(globalFilter, 300\)/);
  assert.match(source, /getFilteredSelectedRowModel/);
  assert.match(source, /rememberManagementScrollPosition/);
});


test("toolbar search and filter retain DOM identity and focus through loading, feedback and recovery", async (t) => {
  const dom = installDom();
  t.after(() => dom.window.close());
  const { DataTableWorkspaceToolbar, DataTableReadFeedback } = await loadSurface();
  const container = document.createElement("div");
  document.body.append(container);
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(container);
  const searchRef = { current: null };
  let retries = 0;
  const render = (phase) => root.render(createElement(DataTableWorkspaceToolbar, {
    search: createElement("input", { ref: searchRef, "aria-label": "학생 검색", defaultValue: "긴 학생 이름" }),
    actions: createElement("button", { type: "button", disabled: phase === "loading" }, "학생 추가"),
    filters: createElement("select", { "aria-label": "학교", defaultValue: "school" }, createElement("option", { value: "school" }, "긴 학교 이름")),
    summary: phase === "loading" ? "불러오는 중" : "전체 20명",
    feedback: phase === "error" ? createElement(DataTableReadFeedback, {
      label: "조회 실패", message: "학생 목록을 불러오지 못했습니다.", retryLabel: "학생 목록 다시 시도",
      returnFocusRef: searchRef, onRetry: () => { retries += 1; },
    }) : undefined,
  }));
  await act(async () => render("ready"));
  const search = searchRef.current;
  const filter = container.querySelector("select");
  const commandRow = container.querySelector("[data-slot=data-table-command-row]");
  const conditions = container.querySelector("[data-slot=data-table-condition-row]");
  search.focus();
  for (const phase of ["loading", "error", "ready"]) {
    await act(async () => render(phase));
    assert.equal(searchRef.current, search, phase);
    assert.equal(container.querySelector("select"), filter, phase);
    assert.equal(container.querySelector("[data-slot=data-table-command-row]"), commandRow, phase);
    assert.equal(container.querySelector("[data-slot=data-table-condition-row]"), conditions, phase);
    assert.equal(document.activeElement, search, phase);
    assert.equal(search.value, "긴 학생 이름", phase);
    if (phase === "error") {
      const retry = container.querySelector('[aria-label="학생 목록 다시 시도"]');
      retry.focus();
      await act(async () => retry.click());
      assert.equal(retries, 1);
      assert.equal(document.activeElement, search);
    }
  }
  await act(async () => root.unmount());
});

test("mobile filters share the search row without remounting search, commands or the filter trigger", async (t) => {
  const dom = installDom();
  const { DataTableWorkspaceToolbar } = await loadSurface();
  const container = document.createElement("div");
  document.body.append(container);
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(container);
  t.after(async () => { await act(async () => root.unmount()); dom.window.close(); });
  const render = (value, action) => act(async () => root.render(createElement(DataTableWorkspaceToolbar, {
    mobileFilterSummary: value,
    search: createElement("input", { type: "search", "aria-label": "학생 검색", defaultValue: "합성 학생" }),
    filters: createElement("button", { "aria-label": "학생 검색 조건 필터" }, "필터"),
    actions: createElement("button", null, action),
  })));
  const slot = name => container.querySelector('[data-slot="data-table-' + name + '"]');
  window.innerWidth = 390;
  await render("재원 · 고1", "학생 등록");
  const field = container.querySelector("input"), filters = container.querySelector("[aria-label='학생 검색 조건 필터']");
  const lane = slot("actions");
  const summary = slot("mobile-summary");
  assert.equal(summary?.textContent, "재원 · 고1");
  assert.ok(lane.contains(summary));
  // A more specific min-width on the icon would cap the coarse-pointer
  // target at 44px. Use width for the normal size and let the 48px floor win.
  const toolbar = slot("toolbar");
  assert.ok(toolbar.classList.contains("[@media(any-pointer:coarse)]:[&_button]:min-w-12"));
  assert.ok(toolbar.classList.contains("[@media(any-pointer:coarse)]:[&_button]:min-h-12"));
  assert.ok(!toolbar.classList.contains("max-md:[&_button[data-size=icon]]:min-w-11"));
  const expectOrder = (...nodes) => {
    const controls = [...container.querySelectorAll("input, button")];
    assert.equal(controls.length, nodes.length);
    nodes.forEach((node, index) => assert.ok(controls[index] === node, "unexpected focus order at " + index));
  };
  expectOrder(field, filters, lane.querySelector("button"));
  assert.equal(slot("toolbar").getAttribute("data-mobile-layout"), "search-filter");
  field.focus();
  for (const [value, action] of [[null, "조회 중"], [null, "선택 해제"], [null, "다시 시도"], ["대기", "학생 등록"]]) {
    await render(value, action);
    assert.equal(container.querySelector("input"), field);
    assert.equal(container.querySelector("[aria-label='학생 검색 조건 필터']"), filters);
    assert.equal(slot("actions"), lane);
    assert.equal(slot("toolbar").getAttribute("data-mobile-layout"), "search-filter");
    assert.equal(slot("mobile-summary")?.textContent ?? null, value);
    assert.equal(lane.querySelector("button").textContent, action);
    assert.equal(field.value, "합성 학생");
    assert.equal(document.activeElement, field);
  }
  for (const width of [768, 1440, 390]) {
    window.innerWidth = width;
    await render("재원", "학생 등록");
    const action = lane.querySelector("button");
    expectOrder(field, ...(width < 768 ? [filters, action] : [action, filters]));
    assert.equal(container.querySelector("[aria-label='학생 검색 조건 필터']"), filters);
    assert.equal(slot("actions"), lane);
    assert.equal(document.activeElement, field);
  }
  await render(undefined, "다른 메뉴");
  assert.equal(slot("toolbar").hasAttribute("data-mobile-layout"), false);
  assert.equal(slot("mobile-summary"), null);
});
