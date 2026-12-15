import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);

async function readAllMigrationSource() {
  const migrationDir = new URL("supabase/migrations/", root);
  const migrationNames = await readdir(migrationDir);
  return (
    await Promise.all(
      migrationNames
        .filter((name) => name.endsWith(".sql"))
        .sort()
        .map((name) => readFile(new URL(name, migrationDir), "utf8")),
    )
  ).join("\n");
}

test("official class and student databases separate read access from staff-only writes", async () => {
  const migrationSource = await readAllMigrationSource();

  for (const table of ["classes", "students"]) {
    assert.match(
      migrationSource,
      new RegExp(`alter table public\\.${table} enable row level security`),
      `${table} must enforce row level security`,
    );
    assert.match(
      migrationSource,
      new RegExp(`create policy ${table}_authenticated_select[^;]*on public\\.${table}[^;]*for select[^;]*to authenticated[^;]*using \\(true\\)`),
      `${table} must stay readable to authenticated dashboard users`,
    );
    assert.match(
      migrationSource,
      new RegExp(`create policy ${table}_staff_write[^;]*on public\\.${table}[^;]*for all[^;]*to authenticated[^;]*using \\(public\\.current_dashboard_role\\(\\) in \\('admin', 'staff'\\)\\)[^;]*with check \\(public\\.current_dashboard_role\\(\\) in \\('admin', 'staff'\\)\\)`),
      `${table} writes must match the admin/staff-only management UI`,
    );
  }

  assert.doesNotMatch(
    migrationSource,
    /create policy (classes|students)_teacher_write\b/,
    "teachers can edit planning surfaces, but not the official class/student database",
  );
});

test("both management tables keep effective restrictive teacher and assistant policies after later grants", async () => {
  const migrations = await readAllMigrationSource();
  // Check a single statement at a time. A later policy cannot supply a missing USING or WITH CHECK.
  const policies = new Map();
  for (const [statement, verb, name, table] of migrations.matchAll(
    /\b(create|alter|drop)\s+policy\s+(?:if\s+exists\s+)?(\w+)\s+on\s+public\.(classes|students)\b[^;]*;/gi,
  )) {
    const key = table + "." + name;
    if (verb.toLowerCase() === "drop") policies.delete(key);
    else policies.set(key, statement.replace(/\s+/g, " ").trim());
  }
  for (const table of ["classes", "students"]) {
    for (const [role, suffix] of [["teacher", "teacher_common_only_v1"], ["assistant", "assistant_word_retest_scope_v1"]]) {
      const policy = table + "_" + suffix;
      const restricted = "((select public.current_dashboard_role()) is distinct from '" + role + "')";
      assert.equal(policies.get(table + "." + policy),
        `create policy ${policy} on public.${table} as restrictive for all to authenticated using ${restricted} with check ${restricted};`);
    }
  }
});
