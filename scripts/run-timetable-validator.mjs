/** Standalone stateless engine. Requires Node 22. No dashboard or DB runtime. */
import { once } from "node:events";
import { createServer } from "node:http";
import { isIP } from "node:net";
import { Readable } from "node:stream";
import { evaluateSchedulePush } from "../src/features/academic/timetable-validation-engine/index.ts";
import { createTimetableEngineHandler } from "../src/features/academic/server/timetable-engine-handler.ts";

const path = "/api/v1/timetable/validate";
const token = process.env.TIMETABLE_VALIDATION_RECEIVER_TOKEN;
const host = process.env.HOST || "127.0.0.1";
const port = Number(process.env.PORT || 8787);
if (!token || token.length < 32 || /\s/.test(token) || isIP(host) === 0 || !Number.isInteger(port) || port < 0 || port > 65535)
  throw Error("validation_service_configuration_invalid");

const validate = createTimetableEngineHandler({ token, evaluate: evaluateSchedulePush });
const server = createServer({ requestTimeout: 5000, headersTimeout: 3000, keepAliveTimeout: 2000, maxHeaderSize: 16 * 1024 }, async (req, res) => {
  if (req.url !== path || req.method !== "POST") {
    res.writeHead(req.url === path ? 405 : 404, { "cache-control": "no-store", "connection": "close" }).end();
    return;
  }
  const abort = new AbortController();
  res.once("close", () => abort.abort());
  try {
    const headers = new Headers();
    for (const [name, values] of Object.entries(req.headers)) {
      if (typeof values === "string") headers.set(name, values);
      else for (const value of values || []) headers.append(name, value);
    }
    const request = new Request(`http://localhost${path}`, {
      method: "POST", headers, body: Readable.toWeb(req), duplex: "half", signal: abort.signal,
    });
    const response = await validate(request);
    res.writeHead(response.status, {
      ...Object.fromEntries(response.headers),
      ...(!response.ok ? { connection: "close" } : {}),
    }).end(Buffer.from(await response.arrayBuffer()));
  } catch {
    if (!res.headersSent) res.writeHead(400, { "cache-control": "no-store", "connection": "close" });
    res.end();
  }
});
server.listen(port, host);
await once(server, "listening");
console.log(`timetable-validator-listening ${server.address().port}`);
