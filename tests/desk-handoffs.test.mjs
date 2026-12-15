import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import { createHash } from "node:crypto"
import test from "node:test"

test("a handoff has a separate POST endpoint, not outbound Chat or a student read", () => {
  assert.ok(existsSync(new URL("../src/app/api/desk/v1/handoffs/route.ts", import.meta.url)))
})

test("the reviewed intake SQL leaves scheduling, delivery, student reads and retained rows alone", () => {
  const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8")
  const guide = read("docs/runbooks/desk-handoff-retention.md")
  const seal = "20261215012838_desk_nameless_handoffs.sql"
  const validate = "20261215013245_desk_nameless_handoffs_validate.sql"
  for (const file of ["migrations/" + seal, "migrations/" + validate, "rollbacks/" + validate]) {
    const source = read("supabase/" + file)
    assert.ok(guide.includes("supabase/" + file))
    assert.ok(guide.includes(createHash("sha256").update(source).digest("hex")))
    assert.match(source, /desk_retained_names' using errcode = '55000'/)
    assert.match(source, /has_any_column_privilege/)
    assert.match(source, /desk_device_binding_guard/)
    assert.doesNotMatch(source, /\b(?:drop (?:table|column)|truncate table|cron\.(?!job\b)|pg_notify|notify |net\.|http_|desk_student|desk_lookup|outbox|audit_|raise log|40001)/i)
    // Expired-receipt maintenance is defined inside routines, never run by
    // the forward or rollback transaction itself.
    const migration = source.replace(/\bas \$\$[\s\S]*?\$\$;/gi, "")
    assert.doesNotMatch(migration, /\b(?:delete from|insert into|update dashboard_private\.|(?:perform|select) dashboard_private\.prune_)/i)
  }
})

const token = "tips_desk_" + "e".repeat(64)
const visitId = "b5840000-0000-4000-8000-000000000111"
const submit = { action: "submit", visitId, purpose: "consultation", consent: true }
const status = { action: "status", visitId }
function request(body, headers = {}, suffix = "") {
  return new Request("https://synthetic.invalid/api/desk/v1/handoffs" + suffix, {
    method: "POST",
    headers: { "Content-Type": "application/json", authorization: "Bearer " + token, ...headers },
    body: JSON.stringify(body),
  })
}

async function endpoint(result = { data: { status: "received" }, error: null }) {
  const { createDeskHandoff } = await import("../src/features/desk/server/handoffs.ts")
  const calls = []
  return {
    calls,
    post: createDeskHandoff({
      enabled: () => true,
      async rpc(args) {
        calls.push(args)
        if (result instanceof Error) throw result
        return result
      },
    }),
  }
}

test("one consented submission, bearer digest only, no routing hints; minimal private receipt", async () => {
  const { post, calls } = await endpoint()
  const result = await post(request(submit))
  assert.equal(result.status, 200)
  assert.deepEqual(await result.json(), { status: "received" })
  assert.match(result.headers.get("cache-control"), /no-store/)
  assert.equal(result.headers.get("vary"), "Authorization")
  assert.deepEqual(calls, [{
    p_token_hash: createHash("sha256").update(token).digest("hex"),
    p_action: "submit", p_visit_id: visitId, p_consent: true,
    p_purpose: "consultation",
  }])
})

test("status is explicit, never a second submission or automatic verification", async () => {
  for (const statusValue of ["received", "acknowledged", "failed", "unknown"]) {
    const { post, calls } = await endpoint({ data: { status: statusValue }, error: null })
    const result = await post(request(status))
    assert.deepEqual(await result.json(), { status: statusValue })
    assert.equal(calls.length, 1)
    assert.deepEqual(calls[0], {
      p_token_hash: createHash("sha256").update(token).digest("hex"),
      p_action: "status", p_visit_id: visitId, p_purpose: null, p_consent: null,
    })
  }
})

test("legacy names and unexpected identity fields are rejected before any RPC or logging", async t => {
  const { post, calls } = await endpoint()
  const logged = []
  for (const method of ["log", "info", "debug", "warn", "error"]) {
    t.mock.method(console, method, (...args) => logged.push(args))
  }
  for (const body of [submit, status]) {
    for (const fields of [{ name: "합성방문" }, { name: null }, { name: "" }, { visitorName: "합성방문" },
      { visitor_name: "합성방문" }, { p_name: "합성방문" }, { visitor: { name: "합성방문" } },
      { studentId: visitId }, { student: "합성방문" }, { purpose: "합성방문" }]) {
      const response = await post(request({ ...body, ...fields }))
      assert.equal(response.status, 400)
      assert.deepEqual(await response.json(), { status: "failed" })
      assert.equal(response.headers.get("x-agent-retryable"), "false")
    }
  }
  assert.equal(logged.length, 0)
  assert.equal(calls.length, 0)
})

test("no caller may choose site/team/staff or add name/teacher/phone info to a status read", async () => {
  const { post, calls } = await endpoint()
  for (const fields of [{ site: "별관" }, { team: "management" }, { recipientId: visitId },
    { staffId: visitId }, { teacher: "담당" }, { phone: "00000000" }, { note: "free text" },
    { consent: false }, { consent: undefined }, { consent: "true" }, { purpose: "teacher" },
    { visitId: "" }, { visitId: visitId.replace("-4000-", "-1000-") },
    { name: "12345" }, { name: "   " }, { name: "합성\n방문" }, { name: "<users/all>" }]) {
    assert.equal((await post(request({ ...submit, ...fields }))).status, 400)
  }
  assert.equal((await post(request({ ...status, name: "합성방문" }))).status, 400)
  assert.equal((await post(request(submit, {}, "?teacher=1"))).status, 400)
  assert.equal((await post(request({ ...submit, name: "a".repeat(3000) }))).status, 413)
  assert.equal((await post(request(submit, { "content-type": "text/plain" }))).status, 415)
  assert.equal(calls.length, 0)
})

test("rejects browser callers, other auth audiences, and unset feature gates before the DB", async () => {
  const { post, calls } = await endpoint()
  for (const authorization of ["", "Bearer user", "Bearer tips_agent_" + "e".repeat(64),
    "Bearer tips_dashboard_personal_" + "e".repeat(64), "Bearer " + token + "1"]) {
    assert.equal((await post(request(submit, { authorization }))).status, 401)
  }
  for (const headers of [{ origin: "https://synthetic.invalid" }, { "sec-fetch-site": "cross-site" }]) {
    assert.equal((await post(request(submit, headers))).status, 403)
  }
  assert.equal(calls.length, 0)
  const { createDeskHandoff } = await import("../src/features/desk/server/handoffs.ts")
  const held = createDeskHandoff({ enabled: () => false, rpc: () => { calls.push("unexpected") } })
  assert.equal((await held(request(submit))).status, 503)
  assert.equal(calls.length, 0)
})

test("unconfirmed result stays unknown; malformed data or a lost DB reply never leaks PII or retries", async () => {
  for (const fixture of [new Error("합성방문"), { data: null, error: { code: "XX000", message: "합성방문" } },
    { data: { status: "sent" }, error: null },
    { data: { status: "received", name: "합성방문" }, error: null }]) {
    const { post, calls } = await endpoint(fixture)
    const result = await post(request(submit))
    assert.equal(result.status, 503)
    assert.deepEqual(await result.json(), { status: "unknown" })
    assert.equal(calls.length, 1)
  }
})

test("scope, invalid input and quota errors do not expose staff, credentials or SQL details", async () => {
  for (const [code, expected] of [["42501", 403], ["22023", 400], ["54000", 429], ["23514", 409]]) {
    const { post, calls } = await endpoint({ data: null, error: { code, message: "합성방문" } })
    const result = await post(request(submit))
    assert.equal(result.status, expected)
    assert.deepEqual(await result.json(), { status: code === "23514" ? "unknown" : "failed" })
    assert.equal(calls.length, 1)
  }
})

test("the actual Next handler targets one fixed RPC without preview fallback or retry", async t => {
  const { POST } = await import("../src/app/api/desk/v1/handoffs/route.ts")
  const previous = process.env
  process.env = {
    VERCEL_ENV: "preview",
    TIPS_DESK_HANDOFFS_ENABLED: "true",
    NEXT_PUBLIC_SUPABASE_URL: "https://live.invalid",
    SUPABASE_SERVICE_ROLE_KEY: "synthetic-not-live",
  }
  const calls = []
  const fake = t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push({ url: String(url), body: JSON.parse(init.body), method: init.method })
    if (calls.length > 1) throw new Error("lost receipt")
    return Response.json({ status: "received" })
  })
  try {
    assert.equal((await POST(request(submit))).status, 503)
    assert.equal(calls.length, 0)
    const preview = "https://aaaaaaaaaaaaaaaaaaaa.supabase.co"
    process.env.TIPS_DESK_PREVIEW_SERVICE_ROLE_KEY = "synthetic-local"
    for (const invalidUrl of ["https://slnjqlzzhewblvttiidk.supabase.co", "https://slnjqlzzhewblvttiidk.supabase.co/",
      "https://fixture.invalid", preview + "/rpc", preview + "?test=1", "http://aaaaaaaaaaaaaaaaaaaa.supabase.co"]) {
      process.env.NEXT_PUBLIC_SUPABASE_URL = invalidUrl
      process.env.TIPS_DESK_PREVIEW_SUPABASE_URL = invalidUrl
      assert.equal((await POST(request(submit))).status, 503)
    }
    process.env.TIPS_DESK_PREVIEW_SUPABASE_URL = preview
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://bbbbbbbbbbbbbbbbbbbb.supabase.co"
    assert.equal((await POST(request(submit))).status, 503)
    process.env.NEXT_PUBLIC_SUPABASE_URL = preview
    process.env.TIPS_DESK_PREVIEW_SERVICE_ROLE_KEY = "synthetic-not-live"
    assert.equal((await POST(request(submit))).status, 503)
    assert.equal(calls.length, 0)
    process.env.TIPS_DESK_PREVIEW_SERVICE_ROLE_KEY = "synthetic-local"
    const stale = await POST(request({ ...submit, name: "합성방문" }))
    assert.equal(stale.status, 400)
    assert.deepEqual(await stale.json(), { status: "failed" })
    assert.equal(calls.length, 0)
    const response = await POST(request(submit))
    assert.deepEqual(await response.json(), { status: "received" })
    assert.equal(calls.length, 1)
    assert.equal(calls[0].url, preview + "/rest/v1/rpc/desk_handoff_v2")
    assert.equal(calls[0].method, "POST")
    assert.equal(calls[0].body.p_visit_id, visitId)
    assert.deepEqual(Object.keys(calls[0].body).sort(), ["p_action", "p_consent", "p_purpose", "p_token_hash", "p_visit_id"])
    const lost = await POST(request(status))
    assert.deepEqual(await lost.json(), { status: "unknown" })
    assert.equal(calls.length, 2)
    assert.deepEqual(calls[1].body, { ...calls[0].body, p_action: "status", p_purpose: null, p_consent: null })
  } finally {
    fake.mock.restore()
    process.env = previous
  }
})
