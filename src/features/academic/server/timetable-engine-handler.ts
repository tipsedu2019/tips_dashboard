import { timingSafeEqual } from "node:crypto";
import type { Result as EngineResult } from "../timetable-validation-engine/contract.ts";

const MAX_INPUT = 1024 * 1024;
const MAX_OUTPUT = 256 * 1024;
function reply(body: unknown, status: number) {
  return Response.json(body, {
    status,
    headers: { "cache-control": "no-store, private", "x-content-type-options": "nosniff" },
  });
}
function fail(code: string, status: number) {
  return reply({ code }, status);
}

export function createTimetableEngineHandler({
  token,
  evaluate,
}: {
  token?: string;
  evaluate: (input: unknown) => EngineResult;
}) {
  return async function validate(request: Request): Promise<Response> {
    if (request.method !== "POST") return fail("method_not_allowed", 405);
    if (!token || token.length < 32 || /\s/.test(token)) return fail("validation_unavailable", 503);
    const encoder = new TextEncoder();
    const actual = encoder.encode(request.headers.get("authorization") ?? "");
    const expected = encoder.encode(`Bearer ${token}`);
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return fail("unauthorized", 401);
    if (new URL(request.url).search) return fail("invalid_request", 400);
    if (!/^application\/json(?:\s*;|\s*$)/i.test(request.headers.get("content-type") ?? "")) return fail("unsupported_media_type", 415);
    if (Number(request.headers.get("content-length")) > MAX_INPUT) return fail("payload_limit", 413);
    const reader = request.body?.getReader();
    if (!reader) return fail("invalid_request", 400);
    let input: unknown;
    try {
      const decoder = new TextDecoder("utf-8", { fatal: true });
      let length = 0;
      let text = "";
      for (;;) {
        if (request.signal.aborted) return fail("invalid_request", 400);
        const { done, value } = await reader.read();
        if (done) break;
        length += value.byteLength;
        if (length > MAX_INPUT) {
          void reader.cancel().catch(() => {});
          return fail("payload_limit", 413);
        }
        text += decoder.decode(value, { stream: true });
      }
      input = JSON.parse(text + decoder.decode());
    } catch {
      return fail("invalid_request", 400);
    } finally {
      reader.releaseLock();
    }
    try {
      const { conflicts, checkedAt } = evaluate(input);
      const body = { conflicts, checkedAt };
      if (conflicts.length > 2000 || Buffer.byteLength(JSON.stringify(body), "utf8") > MAX_OUTPUT)
        return fail("validation_result_limit", 422);
      return reply(body, 200);
    } catch {
      // Payload contents including validation errors are never echoed or logged.
      return fail("validation_rejected", 422);
    }
  };
}
