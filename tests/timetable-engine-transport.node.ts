import assert from "node:assert/strict";
import test from "node:test";
import { createTimetableEngineTransport } from "../src/features/academic/server/timetable-engine-transport.ts";

const endpoint = "https://validator.invalid/api/v1/timetable/validate";
const options = { endpoint, token: "synthetic-test-token", timeoutMs: 25 };
const body = '{"scope":{"mode":"preset"},"slots":[]}';
const result = { conflicts: [{ kind: "classroom", slotId: "left", otherSlotId: "right" }], checkedAt: "2026-12-03T10:48:00.000Z" };

test("pushes the bounded snapshot once without following redirects or caching", async () => {
  let calls = 0;
  const run = createTimetableEngineTransport({ ...options, fetcher: async (url, init) => {
    calls++;
    assert.equal(String(url), endpoint);
    assert.equal(init?.method, "POST");
    assert.equal(init?.body, body);
    assert.equal(init?.redirect, "error");
    assert.equal(init?.cache, "no-store");
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer synthetic-test-token");
    return Response.json(result);
  } });
  assert.deepEqual(await run(body), result);
  assert.equal(calls, 1);
});

test("overflow, bad status and bad result are never treated as a clean check", async () => {
  let calls = 0;
  const run = createTimetableEngineTransport({ ...options, fetcher: async () => { calls++; return Response.json(result); } });
  await assert.rejects(run("한".repeat(400_000)), /timetable_engine_payload_limit/);
  assert.equal(calls, 0);
  for (const response of [
    Response.json(result, { status: 503 }),
    Response.json({ ...result, checkedAt: "bad" }),
    Response.json({ ...result, extra: 1 }),
    Response.json({ ...result, conflicts: [{ kind: "classroom", slotId: "id" }] }),
    new Response("x".repeat(300_000)),
  ]) {
    const check = createTimetableEngineTransport({ ...options, fetcher: async () => response });
    await assert.rejects(check(body), /timetable_engine_unavailable/);
  }
});

test("HTTPS only, redirection prohibited and cancellation distinguished from no conflict", async () => {
  for (const bad of ["http://validator.invalid/", "https://admin@validator.invalid/", "https://validator.invalid/#segment"]) {
    assert.throws(() => createTimetableEngineTransport({ ...options, endpoint: bad }), /timetable_engine_configuration/);
  }
  const check = createTimetableEngineTransport({ ...options, fetcher: async (_url, init) => new Promise((_resolve, reject) =>
    init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true })) });
  const hold = setTimeout(() => {}, 100);
  try {
    await assert.rejects(check(body), /timetable_engine_unavailable/);
  } finally {
    clearTimeout(hold);
  }
});

test("shares the caller's upstream deadline and stops when the dashboard call is canceled", async () => {
  const abort = new AbortController();
  let calls = 0;
  const run = createTimetableEngineTransport({ ...options, timeoutMs: 5000, fetcher: async (_url, init) => {
    calls++;
    assert.ok(init?.signal);
    if (init.signal.aborted) throw init.signal.reason;
    return new Promise((_resolve, reject) => {
      init.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
    });
  } });
  const pending = run(body, abort.signal);
  abort.abort();
  await assert.rejects(pending, /timetable_engine_unavailable/);
  await assert.rejects(run(body, abort.signal), /timetable_engine_unavailable/);
  assert.equal(calls, 1);
});
