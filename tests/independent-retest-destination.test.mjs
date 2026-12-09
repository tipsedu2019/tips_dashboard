import assert from "node:assert/strict"
import test from "node:test"
import { independentRetestDestination } from "../src/app/admin/word-retests/independent-ret-test.mjs"

test("the existing menu and notification links only open the fixed independent Retest app", () => {
  const home = "https://tips-word-retest.vercel.app/"
  assert.equal(independentRetestDestination(undefined), home)
  assert.equal(independentRetestDestination("00000000-0000-4000-8000-00000000000A"),
    home + "detail?id=00000000-0000-4000-8000-00000000000a")
  for (const wrong of [[], ["00000000-0000-4000-8000-00000000000a"], "//example.test", "a%00", "en/x?next=https://example.test"]) {
    assert.equal(independentRetestDestination(wrong), home)
  }
})
