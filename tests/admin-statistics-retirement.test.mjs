import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = path => readFile(new URL("../" + path, import.meta.url), "utf8");

test("retired statistics and conflict warnings are absent from navigation and the bookmark makes no reads", async () => {
  const [nav, bookmark] = await Promise.all([
    read("src/lib/navigation.ts"), read("src/app/admin/statistics/page.tsx"),
  ]);
  assert.doesNotMatch(nav, /\/admin\/statistics|충돌 경고/);
  assert.match(bookmark, /import \{ redirect \} from "next\/navigation"/);
  assert.match(bookmark, /redirect\("\/admin"\)/);
  assert.doesNotMatch(bookmark, /StatisticsWorkspace|[fF]etch\(|\.rpc\(|setInterval/);
});
