const CACHE_INVALIDATION_TIMEOUT_MS = 3_000;

/**
 * @param {{
 *   reason: "class" | "textbook" | "progress" | "schedule",
 *   requestId: string,
 *   accessToken?: string,
 *   fetcher?: typeof fetch,
 *   timeoutMs?: number,
 * }} options
 */
export async function requestPublicClassesCacheInvalidation({
  reason,
  requestId,
  accessToken = "",
  fetcher = fetch,
  timeoutMs = CACHE_INVALIDATION_TIMEOUT_MS,
} = {}) {
  const headers = { "Content-Type": "application/json" };
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  const controller = typeof AbortController === "undefined" ? null : new AbortController();
  const boundedTimeoutMs = Number.isFinite(timeoutMs) && timeoutMs > 0
    ? timeoutMs
    : CACHE_INVALIDATION_TIMEOUT_MS;
  let timeout;
  const deadline = new Promise((_, reject) => {
    timeout = setTimeout(() => {
      controller?.abort();
      reject(new Error("public_classes_cache_invalidation_timeout"));
    }, boundedTimeoutMs);
  });
  try {
    const response = await Promise.race([
      Promise.resolve(fetcher("/api/public-classes/cache/invalidate", {
        method: "POST",
        headers,
        body: JSON.stringify({ reason, requestId }),
        signal: controller?.signal,
      })),
      deadline,
    ]);
    const body = await Promise.race([
      Promise.resolve().then(() => response.json()).catch(() => null),
      deadline,
    ]);
    if (response.ok && body?.ok) return { status: "refreshed", reason, requestId };
  } catch {
    // A successful business mutation must not be rolled back for cache delivery.
  } finally {
    clearTimeout(timeout);
  }
  return { status: "pending", reason, requestId };
}

/**
 * @param {any} client
 * @param {"class" | "textbook" | "progress" | "schedule"} reason
 * @param {{ fetcher?: typeof fetch; timeoutMs?: number }} [options]
 */
export async function invalidatePublicClassesCacheAfterMutation(
  client,
  reason,
  { fetcher = fetch, timeoutMs = CACHE_INVALIDATION_TIMEOUT_MS } = {},
) {
  const requestId = globalThis.crypto?.randomUUID?.();
  if (!requestId) return { status: "pending", reason, requestId: "" };
  const boundedTimeoutMs = Number.isFinite(timeoutMs) && timeoutMs > 0
    ? timeoutMs
    : CACHE_INVALIDATION_TIMEOUT_MS;
  const startedAt = Date.now();
  let accessToken = "";
  const getSession = client?.auth?.getSession;
  if (typeof getSession === "function") {
    let sessionTimer;
    const sessionTimedOut = Symbol("public_classes_cache_session_timeout");
    // Keep late session rejections handled if the auth lookup settles after deadline.
    const sessionLookup = Promise.resolve()
      .then(() => getSession.call(client.auth))
      .catch(() => null);
    const sessionDeadline = new Promise((resolve) => {
      sessionTimer = setTimeout(() => resolve(sessionTimedOut), boundedTimeoutMs);
    });
    try {
      const session = await Promise.race([sessionLookup, sessionDeadline]);
      if (session === sessionTimedOut) {
        return { status: "pending", reason, requestId };
      }
      accessToken = String(session?.data?.session?.access_token || "");
    } finally {
      clearTimeout(sessionTimer);
    }
  }
  const remainingMs = boundedTimeoutMs - (Date.now() - startedAt);
  if (remainingMs <= 0) return { status: "pending", reason, requestId };
  return requestPublicClassesCacheInvalidation({
    reason,
    requestId,
    accessToken,
    fetcher,
    timeoutMs: remainingMs,
  });
}
