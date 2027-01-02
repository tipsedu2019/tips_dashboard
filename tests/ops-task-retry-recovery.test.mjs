import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("retrying the ops task list also clears stats cache and retries failed operation stats", async () => {
  const source = await readFile(
    new URL("../src/features/tasks/ops-task-workspace.tsx", import.meta.url),
    "utf8",
  );

  const helperStart = source.indexOf("const retryOperationStats = () => {");
  const helperEnd = source.indexOf("const operationStatsFeedback =", helperStart);
  assert.ok(helperStart > 0 && helperEnd > helperStart, "retryOperationStats and retryNumberedListAndStats helpers must exist");
  const helperBody = source.slice(helperStart, helperEnd);

  assert.match(helperBody, /clearOpsTaskPageStatsCache\(\)/);
  assert.match(helperBody, /setOperationStatsState\(\{ scope: taskStatsRequestScope, status: "loading" \}\)/);
  assert.match(helperBody, /setOperationStatsRetryRevision\(\(revision\) => revision \+ 1\)/);
  assert.match(helperBody, /if \(recoverOperationStats && operationStatsStatus === "error"\) retryOperationStats\(\)/);
  assert.match(helperBody, /return numberedPage\.retry\(\)/);

  assert.match(source, /retryLabel="집계 다시 불러오기"[\s\S]*?onRetry=\{retryOperationStats\}/);
  assert.match(source, /retryLabel="목록 다시 불러오기"[\s\S]*?onRetry=\{retryNumberedListAndStats\}/);
  assert.match(source, /void retryNumberedListAndStats\(\)/);
});
