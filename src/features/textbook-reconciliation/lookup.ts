import { maxLookupBatch, normalizeStoredNumber, parseIdentifiers, type Identifier } from "./contract.ts";

type Row = { id: string; uid: unknown };
type Adapter = {
  authorize: (bearer: string) => Promise<"admin" | "unauthorized" | "forbidden">;
  load: (ids: string[]) => Promise<Row[]>;
  findNumberOwners: (numbers: string[]) => Promise<Row[]>;
};
const maxBody = 4600;
function json(body: object, status = 200) {
  return Response.json(body, {status, headers: {"cache-control": "private, no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer"}});
}
async function readBody(request: Request) {
  if (!request.body || Number(request.headers.get("content-length")) > maxBody) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", {fatal: true});
  let bytes = 0;
  let result = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBody) {
        await reader.cancel();
        return null;
      }
      result += decoder.decode(value, {stream: true});
    }
    return JSON.parse(result + decoder.decode()) as unknown;
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}
export function createIdentifierLookup(adapter: Adapter) {
  return async (request: Request) => {
    if (request.headers.get("sec-fetch-site") === "cross-site" || new URL(request.url).search) return json({code:"invalid"}, 400);
    const bearer = /^Bearer ([^\s]{1,4096})$/i.exec(request.headers.get("authorization") ?? "")?.[1];
    if (!bearer) return json({code:"unauthorized"}, 401);
    if (request.headers.get("content-type")?.split(";")[0] !== "application/json") return json({code:"invalid"}, 415);
    const data = await readBody(request);
    if (!data || typeof data !== "object" || Object.keys(data).length !== 1 || !Object.prototype.hasOwnProperty.call(data,"studentIds")) return json({code:"invalid"}, 400);
    const ids = parseIdentifiers((data as {studentIds: unknown}).studentIds, maxLookupBatch);
    if (!ids) return json({code:"invalid"}, 400);
    try {
      const role = await adapter.authorize(bearer);
      if (role !== "admin") return json({code:role}, role === "forbidden" ? 403 : 401);
      const map = new Map((await adapter.load(ids)).map(r => [r.id, normalizeStoredNumber(r.uid)]));
      const numbers = [...new Set([...map.values()].filter((value): value is string => value !== null))];
      const owners = new Map<string, string[]>();
      for (const row of numbers.length ? await adapter.findNumberOwners(numbers) : []) {
        const number = normalizeStoredNumber(row.uid);
        if (!number) continue;
        const matches = owners.get(number) ?? [];
        matches.push(row.id);
        owners.set(number,matches);
      }
      const items: Identifier[] = ids.map(studentId => {
        const code = map.get(studentId) ?? null;
        if (code === null) return {studentId, makeeduStudentNo:null, ambiguous:false};
        const matches = owners.get(code) ?? [];
        const ambiguous = matches.length !== 1 || matches[0] !== studentId;
        return {studentId, makeeduStudentNo:ambiguous ? null : code, ambiguous};
      });
      return json({items});
    } catch {
      return json({code:"unavailable"}, 503);
    }
  };
}
