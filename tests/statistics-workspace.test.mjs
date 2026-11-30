import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);

async function source(pathname) {
  return readFile(new URL(pathname, root), "utf8");
}

test("statistics has its own dashboard-authorized route and is discoverable outside assistant navigation", async () => {
  const [page, navigation, currentWarnings] = await Promise.all([
    source("src/app/admin/statistics/page.tsx"),
    source("src/lib/navigation.ts"),
    source("src/features/dashboard/current-dated-conflict-warnings.tsx"),
  ]);

  assert.match(page, /<CurrentDatedConflictWarnings\s*\/>/);
  assert.match(currentWarnings, /<ConflictWarningWorkspace\s+state=/);
  assert.doesNotMatch(page, /StatisticsWorkspace|useStatisticsSnapshot/);
  assert.match(navigation, /match: "\/admin\/statistics"/);
  assert.match(navigation, /title: "충돌 경고"[\s\S]*url: "\/admin\/statistics"/);
  const assistantItems = navigation.slice(
    navigation.indexOf("const assistantOverviewItems"),
    navigation.indexOf("const fullOverviewItems"),
  );
  assert.doesNotMatch(assistantItems, /\/admin\/statistics/);
});

test("dashboard home remains independent from the statistics workspace", async () => {
  const dashboard = await source("src/app/admin/dashboard/page.tsx");

  assert.doesNotMatch(dashboard, /StatisticsWorkspace|useStatisticsSnapshot|SectionCards/);
});

test("only the schedule-conflict panel mounts conflict monitoring and the textbook panel keeps its bounded presets", async () => {
  const workspace = await source("src/features/dashboard/statistics-workspace.tsx");
  const conflicts = workspace.slice(
    workspace.indexOf("function ScheduleConflictsPanel"),
    workspace.indexOf("function TextbookStatisticsPanel"),
  );
  const textbooks = workspace.slice(workspace.indexOf("function TextbookStatisticsPanel"), workspace.indexOf("export function StatisticsWorkspace"));

  assert.match(conflicts, /ConflictWarning/);
  assert.match(conflicts, /DASHBOARD_STATISTICS_RANGE_PRESETS\.schedule_conflicts/);
  assert.doesNotMatch(textbooks, /ConflictWarning/);
  assert.match(textbooks, /DASHBOARD_STATISTICS_RANGE_PRESETS\.textbooks/);
  assert.match(textbooks, /activeTitles/);
  assert.match(textbooks, /activeClassesWithTextbook/);
  assert.match(textbooks, /activeClassesWithoutTextbook/);
  assert.match(textbooks, /updatedProgressSessions/);
});

test("statistics keeps the legacy class-average KPI and conflict monitoring", async () => {
  const [workspace, sectionCards] = await Promise.all([
    source("src/features/dashboard/statistics-workspace.tsx"),
    source("src/app/admin/dashboard/components/section-cards.tsx"),
  ]);
  const summary = workspace.slice(workspace.indexOf("function SummaryCards"), workspace.indexOf("function OverviewPanel"));
  const conflicts = workspace.slice(
    workspace.indexOf("function ScheduleConflictsPanel"),
    workspace.indexOf("function TextbookStatisticsPanel"),
  );

  assert.match(summary, /"수업당 평균"/);
  assert.match(summary, /registeredEnrollmentCount/);
  assert.match(summary, /activeClassesCount/);
  assert.match(conflicts, /DashboardConflictWarning/);
  assert.match(sectionCards, /export function ConflictWarning/);
  assert.doesNotMatch(sectionCards, /createDashboardConflictTask|listDashboardConflictTaskLinks|할 일 등록/);
});

test("only schedule conflicts renders its contextual error and retry workflow", async () => {
  const workspace = await source("src/features/dashboard/statistics-workspace.tsx");
  const students = workspace.slice(
    workspace.indexOf("function StudentsClassesPanel"),
    workspace.indexOf("function ScheduleConflictsPanel"),
  );
  const conflicts = workspace.slice(
    workspace.indexOf("function ScheduleConflictsPanel"),
    workspace.indexOf("function TextbookStatisticsPanel"),
  );

  assert.doesNotMatch(students, /renderOnError/);
  assert.match(conflicts, /renderOnError/);
  assert.match(conflicts, /DashboardConflictWarning metrics=\{conflictMetrics\}/);
});
