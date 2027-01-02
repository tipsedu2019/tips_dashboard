import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const workspaceUrl = new URL(
  "../src/features/operations/class-schedule-workspace.tsx",
  import.meta.url,
);

test("normalized session generation completion notice always includes 건 unit", async () => {
  const source = await readFile(workspaceUrl, "utf8");
  const start = source.indexOf("const confirmLessonSessionGeneration = useCallback");
  const end = source.indexOf("const openLessonDesignForRow = useCallback", start);
  assert.ok(start > 0 && end > start);
  const body = source.slice(start, end);

  assert.doesNotMatch(
    body,
    /`일정 생성 완료 · 기존 \$\{existingCount\}`/,
    "completion notice must include the 건 unit when addedCount === 0",
  );
  assert.match(body, /normalizedGenerationContext\.classId/);
  assert.doesNotMatch(
    body,
    /lessonMutationLifecycleRef\.current\?\.capture\(selectedRow\?\.id\)/,
    "confirmLessonSessionGeneration must capture normalizedGenerationContext.classId like previewLessonSessionGeneration",
  );
});

test("lessonCalendarMonths includes adjacent preview months when existing sessions are already present", async () => {
  const source = await readFile(workspaceUrl, "utf8");
  const start = source.indexOf("const lessonCalendarMonths = useMemo");
  const end = source.indexOf("const normalizedLoadedPeriod =", start);
  assert.ok(start > 0 && end > start);
  const body = source.slice(start, end);

  assert.match(
    body,
    /mergeNormalizedPreviewCalendarMonths|previewMonthKeys[\s\S]*filteredLessonSessions\.length > 0/,
    "lessonCalendarMonths must render adjacent preview months even when the loaded month already has sessions",
  );
});

test("normalized session generation helpers format notice units and merge cross-month preview grids", async () => {
  const {
    formatNormalizedGenerationNotice,
    mergeNormalizedPreviewCalendarMonths,
  } = await import("../src/features/operations/normalized-session-generation-helpers.ts");

  assert.equal(
    formatNormalizedGenerationNotice({ addedCount: 0, existingCount: 4, cachePending: false }),
    "일정 생성 완료 · 기존 4건",
  );
  assert.equal(
    formatNormalizedGenerationNotice({ addedCount: 3, existingCount: 2, cachePending: true }),
    "일정 생성 완료 · 추가 3건 · 기존 2건 · 공개 수업 캐시 갱신 대기 중",
  );

  const getGridBounds = (year, monthIndex) => {
    const start = `${year}-${String(monthIndex + 1).padStart(2, "0")}-01`;
    const endDay = new Date(year, monthIndex + 1, 0).getDate();
    const end = `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(endDay).padStart(2, "0")}`;
    return { gridStart: start, gridEnd: end };
  };
  const baseMonths = [{
    key: "2027-01",
    label: "2027년 1월",
    year: 2027,
    month: 0,
    activeCount: 2,
    pendingCount: 2,
    sessionsByDate: new Map(),
  }];
  const merged = mergeNormalizedPreviewCalendarMonths(
    baseMonths,
    [
      { sessionDate: "2027-01-29", status: "existing" },
      { sessionDate: "2027-02-02", status: "creatable" },
    ],
    {
      enabled: true,
      loadedMonth: "2027-01",
      formatMonthLabel: (key) => key,
      getGridBounds,
    },
  );
  assert.deepEqual(merged.map((month) => month.key), ["2027-01", "2027-02"]);
  assert.equal(merged[0].activeCount, 2);
  assert.equal(merged[1].activeCount, 0);
});
