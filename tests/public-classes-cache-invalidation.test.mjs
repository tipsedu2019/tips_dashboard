import assert from "node:assert/strict";
import test from "node:test";

import * as publicClassesCacheInvalidation from "../src/server/public-classes-cache-invalidation.js";
import {
  invalidatePublicClassesCacheAfterMutation,
  requestPublicClassesCacheInvalidation,
} from "../src/lib/public-classes-cache-invalidation.js";

const {
  PUBLIC_CLASSES_SUMMARY_CACHE_TAG,
  createPublicClassesCacheInvalidationResponder,
} = publicClassesCacheInvalidation;

const REQUEST_ID = "10000000-0000-4000-8000-000000000001";

test("public classes cache invalidation accepts only authorized reason-only requests and revalidates each target once", async () => {
  const calls = [];
  const respond = createPublicClassesCacheInvalidationResponder({
    authenticate: async () => ({ role: "staff" }),
    revalidateTag(tag, profile) {
      calls.push(["tag", tag, profile]);
    },
    revalidatePath(path, type) {
      calls.push(["path", path, ...(type ? [type] : [])]);
    },
  });

  const response = await respond({ reason: "schedule", requestId: REQUEST_ID });
  assert.deepEqual(response, { status: 200, body: { ok: true, requestId: REQUEST_ID } });
  assert.deepEqual(calls, [
    ["tag", PUBLIC_CLASSES_SUMMARY_CACHE_TAG, "max"],
    ["tag", "public-classes-full-v2", "max"],
    ["path", "/api/public-classes"],
    ["path", "/api/public-classes", "layout"],
  ]);
});

test("public classes cache invalidation rejects unauthenticated, unauthorized, malformed, and PII-shaped payloads", async () => {
  let calls = 0;
  const respond = createPublicClassesCacheInvalidationResponder({
    authenticate: async () => ({ role: "teacher" }),
    revalidateTag() { calls += 1; },
    revalidatePath() { calls += 1; },
  });

  for (const request of [
    { reason: "unknown", requestId: REQUEST_ID },
    { reason: "class", requestId: "not-a-uuid" },
    { reason: "class", requestId: REQUEST_ID, record: { name: "학생" } },
  ]) {
    const response = await respond(request);
    assert.equal(response.status, 400);
  }
  assert.equal((await respond({ reason: "class", requestId: REQUEST_ID })).status, 403);
  assert.equal(calls, 0);
});

test("a cache refresh delivery failure is nonfatal and remains visible as pending", async () => {
  const result = await requestPublicClassesCacheInvalidation({
    reason: "textbook",
    requestId: REQUEST_ID,
    fetcher: async () => { throw new Error("network unavailable"); },
  });
  assert.deepEqual(result, { status: "pending", reason: "textbook", requestId: REQUEST_ID });
});

test("a hung cache refresh is aborted and returns a pending receipt", { timeout: 100 }, async () => {
  let signal;
  const result = await requestPublicClassesCacheInvalidation({
    reason: "class",
    requestId: REQUEST_ID,
    timeoutMs: 5,
    fetcher: async (_url, options) => {
      signal = options.signal;
      return new Promise(() => {});
    },
  });

  assert.deepEqual(result, { status: "pending", reason: "class", requestId: REQUEST_ID });
  assert.equal(signal?.aborted, true);
});

test("a hung cache refresh body shares the fetch deadline and returns pending", { timeout: 100 }, async () => {
  let signal;
  const result = await requestPublicClassesCacheInvalidation({
    reason: "class",
    requestId: REQUEST_ID,
    timeoutMs: 5,
    fetcher: async (_url, options) => {
      signal = options.signal;
      return { ok: true, json: () => new Promise(() => {}) };
    },
  });

  assert.deepEqual(result, { status: "pending", reason: "class", requestId: REQUEST_ID });
  assert.equal(signal?.aborted, true);
});

test("a hung session lookup in post-mutation cache invalidation resolves pending without calling fetch or leaking late rejections", { timeout: 200 }, async () => {
  const session = Promise.withResolvers();
  let fetchCalls = 0;
  let unhandled = null;
  const onUnhandled = (reason) => { unhandled = reason; };
  process.on("unhandledRejection", onUnhandled);
  try {
    const result = await invalidatePublicClassesCacheAfterMutation(
      { auth: { getSession: () => session.promise } },
      "class",
      {
        timeoutMs: 15,
        fetcher: async () => {
          fetchCalls += 1;
          return { ok: true, json: async () => ({ ok: true }) };
        },
      },
    );
    assert.equal(result.status, "pending");
    assert.equal(result.reason, "class");
    assert.ok(result.requestId);
    assert.equal(fetchCalls, 0);
    session.reject(new Error("late auth lookup failure"));
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(unhandled, null);
  } finally {
    process.off("unhandledRejection", onUnhandled);
  }
});

test("a slow session lookup and hung fetch share one bounded post-mutation cache deadline", { timeout: 200 }, async () => {
  let signal;
  let receivedAuthHeader = "";
  const startedAt = Date.now();
  const result = await invalidatePublicClassesCacheAfterMutation(
    {
      auth: {
        getSession: () => new Promise((resolve) => {
          setTimeout(() => resolve({ data: { session: { access_token: "tok-shared" } } }), 15);
        }),
      },
    },
    "schedule",
    {
      timeoutMs: 40,
      fetcher: async (_url, options) => {
        signal = options.signal;
        receivedAuthHeader = options.headers?.Authorization || "";
        return new Promise(() => {});
      },
    },
  );
  const elapsedMs = Date.now() - startedAt;
  assert.equal(result.status, "pending");
  assert.equal(result.reason, "schedule");
  assert.equal(receivedAuthHeader, "Bearer tok-shared");
  assert.equal(signal?.aborted, true);
  assert.ok(elapsedMs < 150, `expected bounded shared deadline, got ${elapsedMs}ms`);
});

test("a healthy post-mutation cache invalidation passes bearer auth and returns refreshed", async () => {
  let receivedHeaders = null;
  const result = await invalidatePublicClassesCacheAfterMutation(
    {
      auth: {
        getSession: async () => ({ data: { session: { access_token: "tok-ok" } } }),
      },
    },
    "class",
    {
      timeoutMs: 100,
      fetcher: async (_url, options) => {
        receivedHeaders = options.headers;
        return { ok: true, json: async () => ({ ok: true }) };
      },
    },
  );
  assert.equal(result.status, "refreshed");
  assert.equal(result.reason, "class");
  assert.ok(result.requestId);
  assert.equal(receivedHeaders?.Authorization, "Bearer tok-ok");
});
