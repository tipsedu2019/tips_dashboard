import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = path => readFile(new URL("../" + path, import.meta.url), "utf8");

test("the legacy statistics bookmark opens the standalone conflict warning, not statistics tabs", async () => {
  const [page, nav, workspace, combined] = await Promise.all([
    source("src/app/admin/statistics/page.tsx"),
    source("src/lib/navigation.ts"),
    source("src/features/dashboard/statistics-workspace.tsx"),
    source("src/features/dashboard/current-dated-conflict-warnings.tsx"),
  ]);
  assert.match(nav, /title: "충돌 경고", url: "\/admin\/statistics"/);
  assert.match(page, /<CurrentDatedConflictWarnings \/>/);
  assert.match(combined, /<ConflictWarningWorkspace state=/);
  const standalone = workspace.slice(workspace.indexOf("export function ConflictWarningWorkspace"));
  assert.match(standalone, /<DashboardConflictWarning/);
  assert.doesNotMatch(standalone, /<Tabs|<OverviewPanel|<StudentsClassesPanel|<TextbookStatisticsPanel/);
});
