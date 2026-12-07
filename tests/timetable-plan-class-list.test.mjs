import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import vm from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import * as interaction from "../src/features/academic/timetable-plan-interaction.ts";

const require = createRequire(import.meta.url);
const h = React.createElement;

async function loadTimetablePlanClassList() {
  const source = await readFile(
    new URL("../src/features/academic/timetable-plan-class-list.tsx", import.meta.url),
    "utf8",
  );
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
    fileName: "timetable-plan-class-list.tsx",
  }).outputText;

  let lastSelectAllHandler = null;
  const mocks = {
    react: React,
    "react/jsx-runtime": require("react/jsx-runtime"),
    "lucide-react": { GripVertical: () => h("span", null, "grip") },
    "@/components/ui/button": { Button: ({ children, ...p }) => h("button", p, children) },
    "@/components/ui/input": { Input: (p) => h("input", p) },
    "@/components/ui/checkbox": {
      Checkbox: ({ checked, onCheckedChange, ...p }) => {
        if (!p["aria-label"]) lastSelectAllHandler = onCheckedChange;
        return h("input", { type: "checkbox", checked: !!checked, readOnly: true, ...p });
      },
    },
    "@/components/ui/select": {
      Select: ({ children }) => h("div", null, children),
      SelectTrigger: ({ children, ...p }) => h("button", p, children),
      SelectValue: () => h("span", null, ""),
      SelectContent: ({ children }) => h("div", null, children),
      SelectItem: ({ children, value }) => h("div", { "data-value": value }, children),
    },
    "./timetable-plan-interaction": interaction,
  };

  const mod = { exports: {} };
  vm.runInNewContext(compiled, {
    module: mod,
    exports: mod.exports,
    require: (id) => (id in mocks ? mocks[id] : require(id)),
  });
  return {
    TimetablePlanClassList: mod.exports.TimetablePlanClassList,
    getSelectAllHandler: () => lastSelectAllHandler,
  };
}

function makeSnapshot() {
  return {
    plan: { id: "p1", name: "프리셋", ownerId: "u1", access: "owner", archivedAt: null, updatedAt: "", revision: 1, appliedCount: 1, draftCount: 2 },
    items: [
      { id: "i-placed", planId: "p1", name: "수학 심화반", subject: "수학", subjectAreaKey: "math", grade: "고1", capacity: 10, tuition: 300000, defaultTeacherId: "t1", defaultClassroomId: "r1", durationMinutes: 90, pendingSlots: [], revision: 1, sourceClassId: null, state: "draft", appliedClassId: null, appliedTransferId: null, appliedAt: null },
      { id: "i-unplaced", planId: "p1", name: "영어 미배치반", subject: "영어", subjectAreaKey: "english", grade: "중3", capacity: 8, tuition: 250000, defaultTeacherId: "t2", defaultClassroomId: "r2", durationMinutes: 60, pendingSlots: [], revision: 1, sourceClassId: null, state: "draft", appliedClassId: null, appliedTransferId: null, appliedAt: null },
      { id: "i-applied", planId: "p1", name: "과학 반영반", subject: "과학", subjectAreaKey: "science", grade: "고2", capacity: 12, tuition: 320000, defaultTeacherId: "t3", defaultClassroomId: "r3", durationMinutes: 90, pendingSlots: [], revision: 1, sourceClassId: null, state: "applied", appliedClassId: "c-9", appliedTransferId: "tr-9", appliedAt: "2026-12-01T00:00:00Z" },
    ],
    slots: [
      { id: "s1", itemId: "i-placed", planId: "p1", weekday: 1, startMinute: 960, endMinute: 1050, teacherId: "t1", classroomId: "r1", sourceSlotId: null },
    ],
    operatingShadows: [],
    datedSessions: [],
    catalogs: { teachers: [], classrooms: [] },
    appliedSnapshots: [
      { itemId: "i-applied", slots: [{ id: "sa1", itemId: "i-applied", planId: "p1", weekday: 3, startMinute: 1020, endMinute: 1110, teacherId: "t3", classroomId: "r3", sourceSlotId: null }] },
      { itemId: "i-applied", slots: [{ id: "sa2", itemId: "i-applied", planId: "p1", weekday: 5, startMinute: 1080, endMinute: 1170, teacherId: "t3", classroomId: "r3", sourceSlotId: null }] },
    ],
  };
}

test("TimetablePlanClassList renders all/unplaced/applied filters, first applied snapshot, and select-all toggle", async () => {
  const { TimetablePlanClassList, getSelectAllHandler } = await loadTimetablePlanClassList();
  const snapshot = makeSnapshot();
  let selected = ["i-placed"];
  const setSelectedItemIds = (updater) => {
    selected = typeof updater === "function" ? updater(selected) : updater;
  };
  const baseProps = {
    snapshot,
    search: "",
    setSearch: () => {},
    listFilter: "all",
    setListFilter: () => {},
    selectedItemIds: selected,
    setSelectedItemIds,
    activeItemId: "i-placed",
    canEdit: true,
    onActivate: () => {},
    onEdit: () => {},
    onDelete: () => {},
    onDrag: () => {},
    suppressClick: () => false,
  };

  const allHtml = renderToStaticMarkup(h(TimetablePlanClassList, baseProps));
  assert.match(allHtml, /수학 심화반/);
  assert.match(allHtml, /영어 미배치반/);
  assert.doesNotMatch(allHtml, /과학 반영반/);
  assert.match(allHtml, /이 프리셋 전체 2개/);

  // Toggle select-all on then off
  const toggleAll = getSelectAllHandler();
  assert.equal(typeof toggleAll, "function");
  toggleAll(true);
  assert.deepEqual(Array.from(selected), ["i-placed", "i-unplaced"]);
  toggleAll(false);
  assert.deepEqual(Array.from(selected), []);

  // Unplaced filter
  const unplacedHtml = renderToStaticMarkup(h(TimetablePlanClassList, { ...baseProps, listFilter: "unplaced" }));
  assert.doesNotMatch(unplacedHtml, /수학 심화반/);
  assert.match(unplacedHtml, /영어 미배치반/);
  assert.match(unplacedHtml, /검색 결과 1개/);

  // Applied filter preserves first matching appliedSnapshot (weekday 3 -> 수, not weekday 5 -> 금)
  const appliedHtml = renderToStaticMarkup(h(TimetablePlanClassList, { ...baseProps, listFilter: "applied" }));
  assert.match(appliedHtml, /과학 반영반/);
  assert.match(appliedHtml, /운영 반영됨/);
  assert.match(appliedHtml, /수 17:00/);
  assert.doesNotMatch(appliedHtml, /금 18:00/);
});
