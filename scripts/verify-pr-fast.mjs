#!/usr/bin/env node
/** Local preflight, not a substitute for hosted checks. Use --full to reproduce
 * the local Node/TypeScript/query portion of free-tier guardrails. */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const workflowPath = path.join(root, ".github/workflows/free-tier-guardrails.yml");

export function extractNodeTestCommands(yamlText) {
  const commands = [];
  const lines = yamlText.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const inlineMatch = lines[i].match(/^\s*(?:-\s+)?run:\s*(node --test --experimental-strip-types .+)$/);
    if (inlineMatch) {
      commands.push(inlineMatch[1].trim());
      continue;
    }
    if (/^\s*(?:-\s+)?run:\s*\|\s*$/.test(lines[i])) {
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

function runCommand(label, argv) {
  const started = Date.now();
  process.stdout.write(`==> ${label}\n`);
  const res = spawnSync(argv[0], argv.slice(1), {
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

export function planLocalChecks(files, full = false) {
  const docsOnly = files.length > 0 && files.every((file) => file.endsWith(".md"));
  return {
    full, docsOnly: !full && docsOnly,
    tests: full ? [] : files.filter((file) => /^tests\/[^\0]+(?:\.test\.mjs|\.node\.ts)$/.test(file))
  };
}

export function needsWorkflowVerification(files) {
  return files.some(file => file.startsWith(".github/workflows/")
    || file === "scripts/verify-supabase-migration-layout.mjs");
}

function main(args) {
  if (args.some((arg) => arg !== "--full")) throw new Error("Usage: verify:pr [--full]");
  const started = Date.now();
  const get = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
  const base = get(["merge-base", "origin/main", "HEAD"]).trim();
  const head = get(["rev-parse", "HEAD"]).trim();
  // Local diagnostics cover the branch, index, and worktree; hosted CI independently
  // validates the pushed SHA. NUL delimiters preserve filenames verbatim.
  const changed = (args) => get(args).split("\0").filter(Boolean);
  const untracked = changed(["ls-files", "--others", "--exclude-standard", "-z"]);
  const files = [...new Set([
    ...changed(["diff", "--no-renames", "--name-only", "-z", base, "HEAD", "--"]),
    ...changed(["diff", "--cached", "--no-renames", "--name-only", "-z", "HEAD", "--"]),
    ...changed(["diff", "--no-renames", "--name-only", "-z", "--"]),
    ...untracked,
  ])];
  const plan = planLocalChecks(files, args.includes("--full"));
  runCommand("Git diff whitespace", ["git", "diff", "--check", base, "--"]);
  if (needsWorkflowVerification(files)) {
    runCommand("Pinned workflow and migration layout", [process.execPath, "scripts/verify-supabase-migration-layout.mjs"]);
  }
  if (plan.full) {
    const commands = extractNodeTestCommands(readFileSync(workflowPath, "utf8"));
    if (commands.length === 0) throw new Error("No Node test commands found in free-tier workflow");
    for (const [index, command] of commands.entries()) {
      runCommand(`free-tier-guardrails test group ${index + 1}/${commands.length}`, ["bash", "-euo", "pipefail", "-c", command]);
    }
  } else {
    const existingTests = new Set([
      ...changed(["ls-files", "-z", "--", "tests/"]),
      ...untracked,
    ]);
    const tests = plan.tests.filter((file) => existingTests.has(file) && existsSync(path.join(root, file)));
    if (tests.length) runCommand("Changed Node tests", [process.execPath, "--test", "--experimental-strip-types", "--", ...tests]);
  }
  if (!plan.docsOnly) {
    runCommand("TypeScript typecheck", [process.execPath, "node_modules/typescript/bin/tsc", "--noEmit"]);
    runCommand("Free-tier query contracts (committed base/head)", [process.execPath, "scripts/verify-free-tier-query-contracts.mjs", "--base", base, "--head", head, "--surface", "all"]);
  }
  process.stdout.write(`\nLocal ${plan.full ? "full Node" : "quick"} preflight passed in ${((Date.now() - started) / 1000).toFixed(1)}s. Hosted CI and task-specific verification remain required.\n`);
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
