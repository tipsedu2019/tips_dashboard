#!/usr/bin/env node
/**
 * Fast local pre-push verifier for TIPS Dashboard PRs.
 * Dynamically parses `.github/workflows/free-tier-guardrails.yml` so the local
 * test list never drifts from CI, then runs TypeScript check and free-tier
 * query contract verification before pushing.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const workflowPath = path.join(root, ".github/workflows/free-tier-guardrails.yml");
const workflow = readFileSync(workflowPath, "utf8");

function extractNodeTestCommands(yamlText) {
  const commands = [];
  const lines = yamlText.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const inlineMatch = lines[i].match(/^\s*run:\s*(node --test --experimental-strip-types .+)$/);
    if (inlineMatch) {
      commands.push(inlineMatch[1].trim());
      continue;
    }
    if (/^\s*run:\s*\|\s*$/.test(lines[i])) {
      const block = [];
      let j = i + 1;
      const baseIndent = lines[j]?.match(/^(\s*)/)?.[1].length ?? 0;
      while (j < lines.length) {
        const line = lines[j];
        if (line.trim() === "") {
          j += 1;
          continue;
        }
        const indent = line.match(/^(\s*)/)?.[1].length ?? 0;
        if (indent < baseIndent) break;
        block.push(line.trim());
        j += 1;
      }
      const joined = block.join(" ").replace(/\\\s+/g, " ").trim();
      if (joined.startsWith("node --test --experimental-strip-types")) {
        commands.push(joined);
      }
      i = j - 1;
    }
  }
  return commands;
}

function runShell(label, command) {
  const started = Date.now();
  process.stdout.write(`==> ${label}\n`);
  const res = spawnSync("bash", ["-euo", "pipefail", "-c", command], {
    cwd: root,
    stdio: "inherit",
    env: process.env,
  });
  if (res.status !== 0) {
    process.stderr.write(`FAIL (${label}) after ${((Date.now() - started) / 1000).toFixed(1)}s\n`);
    process.exit(res.status ?? 1);
  }
  process.stdout.write(`PASS (${label}) in ${((Date.now() - started) / 1000).toFixed(1)}s\n`);
}

const startedAll = Date.now();
const testCommands = extractNodeTestCommands(workflow);
if (testCommands.length === 0) {
  throw new Error("No node --test commands found in .github/workflows/free-tier-guardrails.yml");
}

for (let idx = 0; idx < testCommands.length; idx += 1) {
  runShell(`free-tier-guardrails test group ${idx + 1}/${testCommands.length}`, testCommands[idx]);
}

runShell("TypeScript typecheck", "npx tsc --noEmit");

const baseSha = execFileSync("git", ["merge-base", "origin/main", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
const headSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
runShell(
  "Free-tier query contracts",
  `node scripts/verify-free-tier-query-contracts.mjs --base "${baseSha}" --head "${headSha}" --surface all`,
);

process.stdout.write(`\nAll PR verification checks passed in ${((Date.now() - startedAll) / 1000).toFixed(1)}s.\n`);
