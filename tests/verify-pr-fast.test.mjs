import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { extractNodeTestCommands, planLocalChecks } from "../scripts/verify-pr-fast.mjs";

test("opt-in full mode includes standalone, mapped and multiline CI Node steps", async () => {
  const workflow = await readFile(new URL("../.github/workflows/free-tier-guardrails.yml", import.meta.url), "utf8");
  const commands = extractNodeTestCommands(workflow);
  const actual = workflow.match(/node --test --experimental-strip-types(?=\s)/g) ?? [];
  assert.equal(commands.length, actual.length);
  assert.ok(commands.some((line) => line.includes("tests/query-surface-budget.test.mjs") && line.includes("tests/free-tier-operational-guardrails.test.mjs")));
});

test("quick mode distinguishes docs, changed tests and runtime, full overrides docs", () => {
  assert.deepEqual(planLocalChecks(["AGENTS.md"]), { full: false, docsOnly: true, tests: [] });
  assert.deepEqual(planLocalChecks(["AGENTS.md"], true), { full: true, docsOnly: false, tests: [] });
  assert.deepEqual(planLocalChecks(["src/foo.ts", "tests/foo.test.mjs", "tests/nested/bar.node.ts", "tests/setup.mjs"]), {
    full: false, docsOnly: false, tests: ["tests/foo.test.mjs", "tests/nested/bar.node.ts"]
  });
});

test("direct invocation via a symlink still runs argument validation", async () => {
  const { mkdtemp, symlink, rm } = await import("node:fs/promises");
  const { spawnSync } = await import("node:child_process");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const root = await mkdtemp(join(tmpdir(), "local-preflight-entry-"));
  try {
    const alias = join(root, "verify.mjs");
    await symlink(fileURLToPath(new URL("../scripts/verify-pr-fast.mjs", import.meta.url)), alias);
    const child = spawnSync(process.execPath, [alias, "--invalid"], { encoding: "utf8" });
    assert.equal(child.status, 1);
    assert.match(child.stderr, /Usage: verify:pr/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("workflow changes trigger the existing pinned layout gate before push", async () => {
  const { needsWorkflowVerification } = await import("../scripts/verify-pr-fast.mjs");
  assert.equal(needsWorkflowVerification(["src/foo.ts", ".github/workflows/free-tier-guardrails.yml"]), true);
  assert.equal(needsWorkflowVerification([".github/workflows/retired.yaml"]), true);
  assert.equal(needsWorkflowVerification(["scripts/verify-supabase-migration-layout.mjs"]), true);
  assert.equal(needsWorkflowVerification(["src/foo.ts", "README.md"]), false);
});
