import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import { extname } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const repoRoot = new URL("../", import.meta.url);
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/") || specifier.startsWith("./") || specifier.startsWith("../")) {
      const base = specifier.startsWith("@/")
        ? new URL(`src/${specifier.slice(2)}`, repoRoot)
        : new URL(specifier, context.parentURL || repoRoot);
      const candidates = extname(base.pathname)
        ? [base]
        : [
          new URL(`${base.href}.ts`),
          new URL(`${base.href}.tsx`),
          new URL(`${base.href}.js`),
          new URL(`${base.href}.mjs`),
          new URL(`${base.href}/index.ts`),
          new URL(`${base.href}/index.js`),
        ];
      for (const candidate of candidates) {
        if (existsSync(fileURLToPath(candidate))) {
          return { shortCircuit: true, url: pathToFileURL(fileURLToPath(candidate)).href };
        }
      }
    }
    return nextResolve(specifier, context);
  },
});

const { listClosedClassIdsForSaleLines } = await import("../src/features/textbooks/textbook-service.ts");

test("listClosedClassIdsForSaleLines identifies closed classes by status or closed_at with bounded query guards", async () => {
  const calls = [];
  const rows = [
    { id: "cls-closed-status", status: "종강", closed_at: null },
    { id: "cls-closed-at", status: "수강", closed_at: "2026-12-31T00:00:00Z" },
    { id: "cls-active", status: "수강", closed_at: null },
  ];
  const client = {
    from(table) {
      const state = { table, select: null, inValues: null, limit: null, abortSignal: false, retry: null };
      const query = {
        select(cols) { state.select = cols; return query; },
        in(_col, vals) { state.inValues = vals; return query; },
        limit(n) { state.limit = n; return query; },
        abortSignal(sig) { state.abortSignal = Boolean(sig); return query; },
        retry(val) { state.retry = val; return query; },
        then(resolve, reject) {
          calls.push(state);
          const filtered = rows.filter((r) => state.inValues.includes(r.id));
          return Promise.resolve({ data: filtered, error: null }).then(resolve, reject);
        },
      };
      return query;
    },
  };

  const empty = await listClosedClassIdsForSaleLines([], client);
  assert.equal(empty.size, 0);
  assert.equal(calls.length, 0);

  const closed = await listClosedClassIdsForSaleLines(
    ["cls-closed-status", "cls-closed-at", "cls-active", "cls-closed-status"],
    client,
  );
  assert.deepEqual([...closed].sort(), ["cls-closed-at", "cls-closed-status"]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].table, "classes");
  assert.equal(calls[0].select, "id,status,closed_at");
  assert.equal(calls[0].limit, 3);
  assert.equal(calls[0].abortSignal, true);
  assert.equal(calls[0].retry, false);
});

test("SalesProcessTable surfaces closed-class unsettled filter and badge without auto-canceling sales", async () => {
  const source = await readFile(
    new URL("../src/features/textbooks/textbook-operations-workspace.tsx", import.meta.url),
    "utf8",
  );
  assert.match(source, /textbookService\.listClosedClassIdsForSaleLines\(ids\)/);
  assert.match(source, /종강반 미정산/);
  assert.match(source, /status === "charged" && view\.isClosedClass/);
  assert.match(source, />종강반<\/Badge>/);
});
