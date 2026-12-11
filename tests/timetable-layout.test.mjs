import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { setup, button } from "./helpers/textbook-numbered-harness.mjs";

import {
  buildTimetableGridPanels,
  buildTimetableWorkspaceModel,
} from "../src/features/academic/records.js";
import { getTimetablePanelLayout } from "../src/features/academic/timetable-layout.ts";

function createWorkspace() {
  return {
    teacherOptions: ["강부희", "강택중", "권승재", "김동엽"],
    classroomOptions: ["101호", "102호", "103호"],
    rows: [],
  };
}

test("selected teacher panels remain visible beyond the grid column count", () => {
  const grid = buildTimetableGridPanels({
    workspace: createWorkspace(),
    view: "teacher-weekly",
    gridCount: 2,
    selectedTargets: ["강부희", "강택중", "권승재"],
  });

  assert.deepEqual(grid.activeTargets, ["강부희", "강택중", "권승재"]);
  assert.equal(grid.panels.length, 3);
});

test("default panels include every available target when nothing is selected", () => {
  const grid = buildTimetableGridPanels({
    workspace: createWorkspace(),
    view: "teacher-weekly",
    gridCount: 2,
    selectedTargets: [],
  });

  assert.deepEqual(grid.activeTargets, ["강부희", "강택중", "권승재", "김동엽"]);
  assert.equal(grid.panels.length, 4);
});

test("teacher timetable filters only academic teams for the selected subject", () => {
  const classes = [
    {
      id: "english-class",
      name: "고3 영어",
      subject: "영어",
      teacher: "강부희",
      classroom: "별관 4강",
      schedule: "월 19:00-20:00",
      status: "수강",
    },
    {
      id: "admin-class",
      name: "운영 확인",
      subject: "영어",
      teacher: "정보영",
      classroom: "본관 1강",
      schedule: "화 19:00-20:00",
      status: "수강",
    },
    {
      id: "assistant-class",
      name: "보조 확인",
      subject: "영어",
      teacher: "허승주",
      classroom: "본관 2강",
      schedule: "수 19:00-20:00",
      status: "수강",
    },
    {
      id: "math-class",
      name: "고3 수학",
      subject: "수학",
      teacher: "김민경",
      classroom: "본관 3강",
      schedule: "목 19:00-20:00",
      status: "수강",
    },
    {
      id: "science-class",
      name: "고3 과학",
      subject: "과학",
      teacher: "이과학",
      classroom: "별관 4강",
      schedule: "금 19:00-20:00",
      status: "수강",
    },
  ];
  const teacherCatalogs = [
    { name: "강부희", subjects: "영어팀", sort_order: 1 },
    { name: "김민경", subjects: "수학팀", sort_order: 2 },
    { name: "이과학", subjects: "science", sort_order: 3 },
    { name: "정보영", subjects: "관리팀", sort_order: 4 },
    { name: "허승주", subjects: "조교팀", sort_order: 5 },
  ];

  const allSubjects = buildTimetableWorkspaceModel({ classes, teacherCatalogs });
  const englishOnly = buildTimetableWorkspaceModel({
    classes,
    teacherCatalogs,
    filters: { subject: "영어" },
  });
  const mathOnly = buildTimetableWorkspaceModel({
    classes,
    teacherCatalogs,
    filters: { subject: "수학" },
  });
  const scienceOnly = buildTimetableWorkspaceModel({
    classes,
    teacherCatalogs,
    filters: { subject: "과학" },
  });

  assert.deepEqual(allSubjects.teacherOptions, ["강부희", "김민경"]);
  assert.deepEqual(englishOnly.teacherOptions, ["강부희"]);
  assert.deepEqual(mathOnly.teacherOptions, ["김민경"]);
  assert.deepEqual(scienceOnly.teacherOptions, []);
});

test("precomputed timetable rows preserve the legacy workspace and grid model", () => {
  const classes = [{
    id: "class-1",
    name: "[수학] 고1 심화",
    academic_year: "2026",
    subject: "수학",
    subject_area_key: "math",
    grade: "고1",
    teacher: "김교사",
    classroom: "본3",
    schedule: "월수 18:00-19:30",
    status: "수강",
  }];
  const legacy = buildTimetableWorkspaceModel({ classes });
  const precomputed = buildTimetableWorkspaceModel({
    classes: [],
    precomputedRows: legacy.rows,
  });

  assert.deepEqual(precomputed.rows, legacy.rows);
  assert.deepEqual(precomputed.summary, legacy.summary);
  assert.deepEqual(precomputed.teacherLoad, legacy.teacherLoad);
  assert.deepEqual(precomputed.classroomLoad, legacy.classroomLoad);
  assert.deepEqual(
    buildTimetableGridPanels({ workspace: precomputed, view: "teacher-weekly", gridCount: 1 }),
    buildTimetableGridPanels({ workspace: legacy, view: "teacher-weekly", gridCount: 1 }),
  );
});

test("timetable workspace requests only its active mode and keeps dense recovery explicit", async () => {
  const source = await readFile(
    new URL("../src/features/academic/timetable-workspace.tsx", import.meta.url),
    "utf8",
  );
  assert.match(source, /useAcademicWorkspaceData\(\{\s*mode: "timetable"/);
  assert.match(source, /precomputedRows: data\.rows/);
  assert.match(source, /densityError \?/);
  assert.match(source, /successfulRequest/);
  assert.match(source, /filters: displayTimetableRequest\.filters/);
  assert.match(source, /다시 시도/);
  assert.doesNotMatch(source, /period-filter|readDefaultPeriod|setClassGroupId|setRangeDays/);
  assert.doesNotMatch(source, /data\.textbooks|data\.progressLogs/);
});

test("weekly timetable panels fit all weekdays without horizontal scrolling", () => {
  const layout = getTimetablePanelLayout({
    view: "teacher-weekly",
    gridCount: 2,
  });

  assert.equal(layout.allowHorizontalScroll, false);
  assert.equal(layout.timeColumnWidth, 76);
  assert.equal(layout.minColumnWidth, 0);
});

test("daily timetable panels keep horizontal scrolling for wider axis sets", () => {
  const layout = getTimetablePanelLayout({
    view: "daily-teacher",
    gridCount: 2,
  });

  assert.equal(layout.allowHorizontalScroll, true);
  assert.equal(layout.timeColumnWidth, 84);
  assert.equal(layout.minColumnWidth, 120);
});

// Memberships and a saved legacy group must not hide continuous classes.
test("timetable ignores retired period scopes and keeps exactly two status choices", () => {
  const classes = ["수강", "개강 준비", "종강"].map((status, i) => ({id:`class-${i}`,name:status,subject:"수학",teacher:"김선생",schedule:"월 18:00-19:00",status}));
  const all = buildTimetableWorkspaceModel({classes,filters:{classGroupId:"retired-period"}});
  assert.equal(all.rows.length, 3);
  assert.deepEqual(all.statusOptions,["수강","개강 준비"]);
  for (const status of all.statusOptions) {
    const filtered = buildTimetableWorkspaceModel({classes,filters:{classGroupId:"retired-period",status}});
    assert.deepEqual(filtered.rows.map(row=>row.statusFilter),[status]);
  }
});

test("comparison panels share a cropped axis without losing morning or late lessons", () => {
  const classes = [{id:"a",teacher:"A",name:"오전",schedule:"월 09:00-10:00",status:"수강"},{id:"b",teacher:"B",name:"야간",schedule:"월 23:00-24:00",status:"수강"}];
  const grid = buildTimetableGridPanels({workspace:buildTimetableWorkspaceModel({classes})});
  assert.equal(grid.timeSlots[0],"08:30-09:00");
  assert.equal(grid.timeSlots.at(-1),"23:30-24:00");
  assert.deepEqual(grid.panels.map(panel=>panel.blocks[0].endSlot-panel.blocks[0].startSlot),[2,2]);
  for (const panel of grid.panels) for (const block of panel.blocks) {
    assert.ok(block.startSlot >= 0 && block.endSlot <= grid.timeSlots.length);
  }
});

const timetableClass = (id, teacher, schedule) => ({
  id, name: `합성 수업 ${id}`, teacher, schedule, subject: "영어", status: "수강",
});

test("the cropped operational axis preserves 00:00, 24:00, and fractional block positions", () => {
  const classes = [
    timetableClass("a", "가상 A", "월 09:20-10:10"),
    timetableClass("b", "가상 B", "화 16:05-17:00"),
  ];
  function verifyBounds(grid, startLabel, endLabel, startMinute) {
    assert.equal(grid.timeSlots[0], startLabel);
    assert.equal(grid.timeSlots.at(-1), endLabel);
    for (const { blocks } of grid.panels) {
      for (const block of blocks) {
        const [start, end] = block.tooltipDetails.schedule.split(" ")[1].split("-");
        const toMinute = value => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
        assert.equal(Math.round(startMinute + block.startSlot * 30), toMinute(start));
        assert.equal(Math.round(startMinute + block.endSlot * 30), toMinute(end));
      }
    }
  }
  verifyBounds(buildTimetableGridPanels({ workspace: buildTimetableWorkspaceModel({ classes }) }), "08:30-09:00", "17:00-17:30", 510);
  const edges = [timetableClass("c", "가상 C", "수 00:00-00:15"), timetableClass("d", "가상 D", "목 23:50-24:00")];
  verifyBounds(buildTimetableGridPanels({ workspace: buildTimetableWorkspaceModel({ classes: edges }) }), "00:00-00:30", "23:30-24:00", 0);
});

test("operational panels share one reversible empty row without hiding another panel's lessons", async t => {
  const classes = [
    timetableClass("a", "가상 A", "월 09:20-10:10"),
    timetableClass("b", "가상 B", "화 16:05-17:00"),
    timetableClass("c", "가상 C", "토 12:00-12:30"),
  ];
  const h = await setup(t, {
    auth: { isAdmin: false },
    component: { file: "src/features/academic/timetable-workspace.tsx", name: "AcademicTimetableWorkspace" },
    overrides: {
      "./timetable-grid-skin.module.css": { __esModule: true, default: { scope: "scope" } },
      // Responsive sheet geometry is checked in the browser; jsdom has no matchMedia.
      "@/components/data-table/data-table-filter-panel": { DataTableFilterPanel: ({ children }) => children },
    },
  });
  assert.deepEqual(h.requests.map(request => request.name), ["get_academic_timetable_range_v1"]);
  const request = h.requests[0];
  await h.resolve(request, {
    ok: true, complete: true, range: { dateFrom: request.args.p_date_from, dateTo: request.args.p_date_to },
    rows: buildTimetableWorkspaceModel({ classes }).rows,
    classSummaries: classes, classTerms: [], classGroups: [], classGroupMembers: [],
    teacherCatalogs: [], classroomCatalogs: [], statusOptions: ["수강", "개강 준비"], subjectOptions: ["영어"],
  });
  const axes = () => [...document.querySelectorAll(".timetable-grid")].map(grid =>
    [...grid.querySelectorAll(".timetable-time-cell,[data-timetable-collapsed-gap]")].map(row => row.textContent.trim()));
  const geometry = () => [...document.querySelectorAll(".timetable-block")].map(block =>
    [block.getAttribute("aria-label"), block.parentElement.style.top, block.style.height]);
  const foldedAxes = axes();
  assert.equal(foldedAxes.length, 3);
  assert.deepEqual(foldedAxes[0], foldedAxes[1]);
  assert.deepEqual(foldedAxes[0], foldedAxes[2]);
  assert.ok(foldedAxes[0].includes("12:30–16:00 · 수업 없음"));
  assert.ok(foldedAxes[0].includes("12:00-12:30"));
  assert.ok(foldedAxes[0].includes("11:00-11:30"), "a 90-minute gap must not fold");
  assert.ok(!foldedAxes[0].includes("13:00-13:30"));
  const savedGeometry = geometry();
  assert.equal(savedGeometry.length, classes.length);
  const expand = button("전체 시간 보기");
  assert.ok(expand);
  assert.equal(expand.getAttribute("aria-pressed"), "false");
  expand.focus();
  await h.act(() => expand.click());
  assert.equal(expand.getAttribute("aria-pressed"), "true");
  assert.equal(document.activeElement, expand);
  const fullAxes = axes();
  assert.equal(fullAxes[0].length - foldedAxes[0].length, 6);
  assert.ok(fullAxes.every(axis => axis.includes("13:00-13:30") && !axis.some(label => label.includes("수업 없음"))));
  assert.deepEqual(geometry(), savedGeometry);
  await h.act(() => expand.click());
  assert.deepEqual(axes(), foldedAxes);
  assert.deepEqual(geometry(), savedGeometry);
  assert.equal(h.requests.length, 1, "view toggle must not fetch or mutate data");
});

test("timetable blocks keep their border and focus ring without an inset stripe", async () => {
  const skin = await readFile(new URL("../src/features/academic/timetable-grid-skin.module.css", import.meta.url), "utf8");
  assert.doesNotMatch(skin, /\.timetable-block[^\n]*::before/);
  assert.match(skin, /\.timetable-block\)\s*\{[^}]*border: 1px solid color-mix\([^}]*padding: 10px;/s);
  assert.match(skin, /\.timetable-block\.is-compact\)\s*\{[^}]*padding: 8px 7px;/s);
  assert.match(skin, /\.timetable-block:focus-visible\)\s*\{[^}]*outline: 2px solid var\(--ring\);/s);
});
