import assert from "node:assert/strict";
import { existsSync } from "node:fs";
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

const { deleteTextbookMasters } = await import("../src/features/textbooks/textbook-service.ts");
const { createManagementService } = await import("../src/features/management/management-service.js");

function makeTextbookSupabaseFixture(tables = {}) {
  const deletedIds = [];
  const archivedUpdates = [];
  const queries = [];

  function makeQuery(table) {
    const state = { table, op: "select", columns: null, filters: [], payload: null };
    const query = {
      select(columns) {
        state.columns = columns;
        return query;
      },
      in(column, values) {
        state.filters.push({ kind: "in", column, values });
        return query;
      },
      overlaps(column, values) {
        state.filters.push({ kind: "overlaps", column, values });
        return query;
      },
      or(expr) {
        state.filters.push({ kind: "or", expr });
        return query;
      },
      contains(column, value) {
        state.filters.push({ kind: "contains", column, value });
        return query;
      },
      order(column, opts) {
        state.order = { column, opts };
        return query;
      },
      limit(count) {
        state.limit = count;
        return query;
      },
      abortSignal() {
        return query;
      },
      retry() {
        return query;
      },
      update(payload) {
        state.op = "update";
        state.payload = payload;
        return query;
      },
      delete() {
        state.op = "delete";
        return query;
      },
      then(resolve, reject) {
        queries.push({ ...state });
        try {
          if (state.op === "update") {
            const inFilter = state.filters.find((f) => f.kind === "in" && f.column === "id");
            archivedUpdates.push({ table, ids: inFilter?.values || [], payload: state.payload });
            return Promise.resolve({ data: [], error: null }).then(resolve, reject);
          }
          if (state.op === "delete") {
            const inFilter = state.filters.find((f) => f.kind === "in" && f.column === "id");
            const ids = inFilter?.values || [];
            deletedIds.push(...ids);
            return Promise.resolve({ data: ids.map((id) => ({ id })), error: null }).then(resolve, reject);
          }
          let rows = [...(tables[table] || [])];
          for (const filter of state.filters) {
            if (filter.kind === "in") {
              rows = rows.filter((row) => filter.values.includes(row[filter.column]));
            } else if (filter.kind === "overlaps") {
              rows = rows.filter((row) => Array.isArray(row[filter.column]) && row[filter.column].some((val) => filter.values.includes(val)));
            } else if (filter.kind === "contains") {
              rows = rows.filter((row) => Array.isArray(row[filter.column]) && filter.value.every((val) => row[filter.column].includes(val)));
            } else if (filter.kind === "or") {
              // Support PostgREST JSONB contains clauses like textbook_ids.cs.["uuid"]
              const matches = [...filter.expr.matchAll(/([a-z_]+)\.cs\.\["([^"]+)"\]/gu)];
              if (matches.length > 0) {
                rows = rows.filter((row) => matches.some(([, col, val]) => Array.isArray(row[col]) && row[col].includes(val)));
              }
            }
          }
          return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
        } catch (error) {
          return Promise.reject(error).then(resolve, reject);
        }
      },
    };
    return query;
  }

  return {
    client: {
      from(table) {
        return makeQuery(table);
      },
    },
    deletedIds,
    archivedUpdates,
    queries,
  };
}

test("deleteTextbookMasters archives textbooks referenced by classes.textbook_ids or ops_registration_enrollments instead of hard deleting", async () => {
  const tbClass = "11111111-1111-4111-8111-111111111111";
  const tbRegSingle = "22222222-2222-4222-8222-222222222222";
  const tbRegArray = "33333333-3333-4333-8333-333333333333";
  const tbUnused = "44444444-4444-4444-8444-444444444444";

  const fixture = makeTextbookSupabaseFixture({
    classes: [{ id: "cls-1", textbook_ids: [tbClass] }],
    ops_registration_enrollments: [
      { id: "enr-1", textbook_id: tbRegSingle, textbook_ids: [tbRegSingle] },
      { id: "enr-2", textbook_id: null, textbook_ids: [tbRegArray] },
    ],
  });

  const result = await deleteTextbookMasters([tbClass, tbRegSingle, tbRegArray, tbUnused], fixture.client);

  assert.deepEqual(result.archivedIds.sort(), [tbClass, tbRegSingle, tbRegArray].sort());
  assert.deepEqual(result.deletedIds, [tbUnused]);
  assert.deepEqual(fixture.deletedIds, [tbUnused]);
  assert.equal(fixture.archivedUpdates.length, 1);
  assert.equal(fixture.archivedUpdates[0].payload.status, "inactive");
});

test("management-service deleteTextbook archives referenced textbooks instead of leaving dangling class references", async () => {
  const tbReferenced = "55555555-5555-4555-8555-555555555555";
  const fixture = makeTextbookSupabaseFixture({
    classes: [{ id: "cls-2", textbook_ids: [tbReferenced] }],
  });
  let cacheRefreshed = 0;
  const service = createManagementService({
    supabase: fixture.client,
    refreshPublicClassesCache: async () => {
      cacheRefreshed += 1;
      return { status: "complete" };
    },
  });

  const result = await service.deleteTextbook(tbReferenced);

  assert.deepEqual(result.archivedIds, [tbReferenced]);
  assert.deepEqual(result.deletedIds, []);
  assert.deepEqual(fixture.deletedIds, []);
  assert.equal(cacheRefreshed, 1);
});
