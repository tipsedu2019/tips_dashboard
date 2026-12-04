/* Server-side only: the engine endpoint and bearer token are deployment configuration. */
const BODY_MAX = 1024 * 1024;
const RESULT_MAX = 256 * 1024;
const ERROR = "timetable_engine_unavailable";

export type EngineConflict = {
  kind: "teacher" | "classroom" | "same_class" | "unresolved";
  slotId: string;
  otherSlotId: string;
  date?: string;
};
export type EngineResult = { conflicts: EngineConflict[]; checkedAt: string };

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const isId = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= 160;
const isIsoTime = (value: unknown): value is string => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString() === value;
};
function decodeResult(value: unknown): EngineResult {
  if (!isObject(value) || Object.keys(value).length !== 2 || !isIsoTime(value.checkedAt)
    || !Array.isArray(value.conflicts) || value.conflicts.length > 2000) throw Error(ERROR);
  const conflicts = value.conflicts.map((conflict: unknown): EngineConflict => {
    if (!isObject(conflict) || Object.keys(conflict).some(key => !["kind","slotId","otherSlotId","date"].includes(key))
      || !isId(conflict.slotId) || !isId(conflict.otherSlotId)
      || (conflict.date !== undefined && !isIsoTime(`${conflict.date}T00:00:00.000Z`))) throw Error(ERROR);
    const { kind, slotId, otherSlotId, date } = conflict;
    if (kind !== "teacher" && kind !== "classroom" && kind !== "same_class" && kind !== "unresolved") throw Error(ERROR);
    return typeof date === "string" ? { kind, slotId, otherSlotId, date } : { kind, slotId, otherSlotId };
  });
  return { conflicts, checkedAt: value.checkedAt };
}

async function readBounded(response: Response): Promise<unknown> {
  if (!response.ok || !/^application\/json(?:\s*;|\s*$)/i.test(response.headers.get("content-type") ?? "")
    || Number(response.headers.get("content-length")) > RESULT_MAX || !response.body) throw Error(ERROR);
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let length = 0;
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > RESULT_MAX) {
        void reader.cancel().catch(() => {});
        throw Error(ERROR);
      }
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } finally {
    reader.releaseLock();
  }
}

/** No retries, redirects, persistence, or cache. Failure is not a "clean" check. */
export function createTimetableEngineTransport({
  endpoint, token, timeoutMs = 1500, fetcher = fetch,
}: {
  endpoint: string;
  token: string;
  timeoutMs?: number;
  fetcher?: typeof fetch;
}): (body: string, requestSignal?: AbortSignal) => Promise<EngineResult> {
  let url: URL;
  try { url = new URL(endpoint); } catch { throw Error("timetable_engine_configuration"); }
  if (url.protocol !== "https:" || url.username || url.password || url.hash || url.search
    || !token || /\s/.test(token) || !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 5000)
    throw Error("timetable_engine_configuration");

  return async (body, requestSignal) => {
    if (Buffer.byteLength(body, "utf8") > BODY_MAX) throw Error("timetable_engine_payload_limit");
    try {
      const timeout = AbortSignal.timeout(timeoutMs);
      const signal = requestSignal ? AbortSignal.any([requestSignal, timeout]) : timeout;
      signal.throwIfAborted();
      const response = await fetcher(url, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        cache: "no-store",
        redirect: "error",
        signal,
        body,
      });
      const result = decodeResult(await readBounded(response));
      signal.throwIfAborted();
      return result;
    } catch {
      throw Error(ERROR);
    }
  };
}
