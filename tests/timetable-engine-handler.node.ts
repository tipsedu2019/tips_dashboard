import assert from "node:assert/strict";
import test from "node:test";
import { createTimetableEngineHandler } from "../src/features/academic/server/timetable-engine-handler.ts";

const token = "synthetic-standalone-fixture-token-only";
const valid = { version: 1, scope: { mode: "preset" } };
const result = { conflicts: [], checkedAt: "2026-12-03T10:48:00.000Z" };
const request = (body = JSON.stringify(valid), auth: string | null = token) => new Request(
  "https://validator.invalid/api/v1/timetable/validate",
  { method: "POST", body, headers: { "content-type": "application/json", ...(auth === null ? {} : { authorization: `Bearer ${auth}` }) } },
);

test("stateless engine accepts authenticated payload, returns only validation result, and does not cache it", async () => {
  let calls = 0;
  const post = createTimetableEngineHandler({ token, evaluate(input: unknown) {
    calls++;
    assert.deepEqual(input, valid);
    return result;
  } });
  for (let i = 0; i < 2; i++) {
    const response = await post(request());
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), result);
    assert.match(response.headers.get("cache-control") ?? "", /no-store/);
  }
  assert.equal(calls, 2);
});

test("missing or wrong credential, wrong content type, overflow and malformed JSON never call validation", async () => {
  const evaluate = () => { throw Error("unexpected"); };
  const post = createTimetableEngineHandler({ token, evaluate });
  assert.equal((await post(request("{}", null))).status, 401);
  assert.equal((await post(request("{}", token + "x"))).status, 401);
  assert.equal((await post(new Request("https://validator.invalid/", { method: "POST", body: "{}" }))).status, 401);
  assert.equal((await post(new Request("https://validator.invalid/", { method: "POST", body: "{}", headers: { authorization: `Bearer ${token}` } }))).status, 415);
  assert.equal((await post(request("한".repeat(400_000)))).status, 413);
  assert.equal((await post(request("{"))).status, 400);
  assert.equal((await createTimetableEngineHandler({ token: undefined, evaluate })(request())).status, 503);
});
