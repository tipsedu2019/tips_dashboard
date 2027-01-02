import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

const featuresRoot = path.resolve("src/features");

async function walkTsxFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...await walkTsxFiles(full));
    } else if (entry.name.endsWith(".tsx")) {
      files.push(full);
    }
  }
  return files;
}

test("required field indicator * always precedes its label text across src/features", async () => {
  const files = await walkTsxFiles(featuresRoot);
  const violations = [];

  for (const file of files) {
    const rel = path.relative(process.cwd(), file);
    const lines = (await readFile(file, "utf8")).split(/\r?\n/);

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (!line.includes("text-destructive") && !line.includes("필수 입력")) continue;
      if (!line.includes(">*<") && !line.includes("> *<") && !line.includes(">* <")) continue;

      const prevLine = lines[i - 1] ?? "";
      const inlineTrailingText = />[^<>{]+<span[^>]*>\s*\*<\/span>/.test(line);
      const inlineTrailingExpr = /\{(?:label|children|field\.label|actionNoteConfig\.label)\}\s*(?:\{[^}]*\?)?<span[^>]*>\s*\*<\/span>/.test(line);
      const wrappedTrailingExpr = /^\s*\{(?:label|children|field\.label|actionNoteConfig\.label)\}\s*$/.test(prevLine)
        && /<span[^>]*>\s*\*\s*<\/span>/.test(line);

      if (inlineTrailingText || inlineTrailingExpr || wrappedTrailingExpr) {
        violations.push(`${rel}:${i + 1}: ${line.trim()}`);
      }
    }
  }

  assert.deepEqual(
    violations,
    [],
    `Found trailing required * marker(s):\n${violations.join("\n")}`,
  );
});

test("management forms render a single leading * marker for students, classes, and textbooks", async () => {
  const source = await readFile("src/features/management/management-page.tsx", "utf8");
  assert.match(
    source,
    /<Label htmlFor=\{id\}[^>]*>\{field\.required \? <><span aria-hidden="true" className="text-destructive">\*<\/span><span className="sr-only">필수 입력<\/span><\/> : null\}<span>\{field\.label\}<\/span><\/Label>/,
  );
  assert.doesNotMatch(source, /kind === "classes" && field\.required/);
});
