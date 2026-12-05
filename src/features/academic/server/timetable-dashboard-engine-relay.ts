import { createClient } from "@supabase/supabase-js";
import { inspect as parseSchedulePush } from "../timetable-validation-engine/validate.ts";
import { createTimetableEngineTransport } from "./timetable-engine-transport.ts";

type RelayEnvironment = Readonly<Record<string, string | undefined>>;
type RuntimeOptions = {
  env?: RelayEnvironment;
  authorize?: (userToken: string, planId: string, signal: AbortSignal) => Promise<boolean>;
  fetcher?: typeof fetch;
  supabaseFetcher?: typeof fetch;
};
const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const LIMIT = 1024 * 1024;
const UPSTREAM_BUDGET_MS = 1500;
const json = (value: unknown, status: number) => Response.json(value, {
  status,
  headers: { "Cache-Control": "no-store, private", "X-Content-Type-Options": "nosniff" },
});
const fail = (code: string, status: number) => json({ code }, status);

async function readIncome(request: Request): Promise<unknown> {
  if (Number(request.headers.get("content-length")) > LIMIT) throw new RangeError();
  const reader = request.body?.getReader();
  if (!reader) throw new SyntaxError();
  try {
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let length = 0;
    let text = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > LIMIT) {
        void reader.cancel().catch(() => {});
        throw new RangeError();
      }
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } finally {
    reader.releaseLock();
  }
}

/** Never a generic proxy: only one preset scope, membership checked by the
 * existing RPC, only parsed DTO forwarded, and service credential stays here.
 */
export function createTimetableDashboardEngineRelay({ env = process.env, authorize, fetcher, supabaseFetcher }: RuntimeOptions = {}) {
  return async (request: Request): Promise<Response> => {
    if (request.method !== "POST") return fail("method_not_allowed", 405);
    if (env.TIMETABLE_VALIDATION_PREVIEW !== "true") return fail("validation_unavailable", 503);
    if (!/^application\/json(?:\s*;|\s*$)/i.test(request.headers.get("content-type") ?? "")) return fail("unsupported_media_type", 415);
    const url = new URL(request.url);
    if (!/^\/api\/admin\/timetable\/engine-preview$/.test(url.pathname) || url.search) return fail("invalid_request", 400);
    const userToken = /^Bearer ([^\s]{1,8192})$/i.exec(request.headers.get("authorization") ?? "")?.[1];
    if (!userToken) return fail("unauthorized", 401);

    let payload: ReturnType<typeof parseSchedulePush>;
    try {
      payload = parseSchedulePush(await readIncome(request));
    } catch (error) {
      return error instanceof RangeError ? fail("payload_limit", 413) : fail("invalid_request", 400);
    }
    if (payload.scope.mode !== "preset" || !UUID.test(payload.scope.planId)) return fail("invalid_scope", 400);

    try {
      const send = createTimetableEngineTransport({
        endpoint: env.TIMETABLE_VALIDATION_SEND_URL || "",
        token: env.TIMETABLE_VALIDATION_SEND_TOKEN || "",
        fetcher,
      });
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(UPSTREAM_BUDGET_MS)]);
      const hasPermission = authorize
        ? await authorize(userToken, payload.scope.planId, signal)
        : await permitsPlan(userToken, payload.scope.planId, signal, env, supabaseFetcher);
      if (!hasPermission) return fail("forbidden", 403);
      if (signal.aborted) return fail("validation_unavailable", 503);
      return json(await send(JSON.stringify(payload), signal), 200);
    } catch {
      return fail("validation_unavailable", 503);
    }
  };
}

async function permitsPlan(token: string, planId: string, signal: AbortSignal, env: RelayEnvironment, fetcher?: typeof fetch): Promise<boolean> {
  const supabaseUrl = env.NEXT_PUBLIC_SUPABASE_URL || env.VITE_SUPABASE_URL;
  const publicKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !publicKey) throw Error("configuration");
  const db = createClient(supabaseUrl, publicKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { authorization: `Bearer ${token}` }, ...(fetcher ? { fetch: fetcher } : {}) },
  });
  // The existing timetable_plans_read RLS policy calls
  // can_read_timetable_plan_v1(id). Retrieve only this primary-key identity.
  // The caller's stricter deadline and cancellation remain in the combined signal.
  const { data, error, status } = await db.from("timetable_plans").select("id").eq("id", planId)
    .abortSignal(AbortSignal.any([signal, AbortSignal.timeout(8000)])).retry(false).maybeSingle();
  if (status === 401 || status === 403) return false;
  if (error) throw Error("authorization_unavailable");
  return data?.id === planId;
}
