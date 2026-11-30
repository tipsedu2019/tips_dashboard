import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const page = new URL("../src/app/admin/statistics/page.tsx", import.meta.url);
const panel = new URL("../src/features/dashboard/current-dated-conflict-warnings.tsx", import.meta.url);

test("conflict warning route mounts current dated read without enabling removed statistics", async () => {
  const [pageSource, panelSource] = await Promise.all([readFile(page, "utf8"), readFile(panel, "utf8").catch(() => "")]);
  assert.match(pageSource, /<CurrentDatedConflictWarnings\s*\/>/);
  assert.match(panelSource, /\/api\/dashboard\/current-conflicts/);
  assert.match(panelSource, /nextCursor/);
  assert.match(panelSource, /결과가 아직 일부/);
});

test("conflict-only mount reads the current contract, never the 90-day statistics snapshot", async () => {
  const workspace = await readFile(new URL("../src/features/dashboard/statistics-workspace.tsx", import.meta.url), "utf8");
  const standalone = workspace.slice(workspace.indexOf("export function ConflictWarningWorkspace"));
  assert.match(standalone, /snapshot: Data \| null/);
  assert.doesNotMatch(workspace, /get_current_schedule_warnings_v1/);
  assert.doesNotMatch(standalone, /<ScheduleConflictsPanel|useStatisticsSnapshot|parseStatisticsRouteState/);
});
