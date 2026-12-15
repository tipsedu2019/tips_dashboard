// Node 24 with --experimental-strip-types. The only backend is a fresh, in-memory
// PGlite fixture. Emit aggregate measurements and response digests, never DTOs.
import assert from "node:assert/strict"
import { act } from "react"
import { mountRegistrationList, mountRegistrationPageHook, scopedPageReads } from "../../tests/helpers/registration-list-harness.mjs"
import { clickTab } from "../../tests/helpers/tab-interactions.mjs"
import { forward, openFixture, rollback, sha, tests, verifyRecovery } from "./registration-owner-pglite.mjs"

const [local, dist, tapFile, checksOnly, ...extra] = process.argv.slice(2)
assert.ok(local === "--local" && dist && tapFile && (!checksOnly || checksOnly === "--checks-only") && !extra.length,
  "Expected --local <PGlite dist> <pgTAP 1.3.3 SQL> [--checks-only]")
const actors = { staff: 10, teacher: 6, admin: 1 }
const uid = i => "fee17610-0000-4000-8000-" + String(i).padStart(12, "0")
const setup = tests.slice(0, tests.indexOf("-- Entries 1..6")).replace(/select plan\(\d+\);/, "")
assert.ok(setup.includes("pg_temp.as_actor") && !setup.includes("insert into public.ops_tasks"))
const seed = n => `
insert into public.ops_tasks(id,type,title,student_name,status,priority,requested_by,created_at,updated_at)
 select pg_temp.oid_for(100000+v*10000+i),'registration','합성 업무',
  '합성'||(case when i=${n} then '희소' when i%5=0 then '기타' else '공통' end)||i||'번',
  'requested','normal',pg_temp.oid_for(10),'2026-01-01 12:00+09',timestamptz '2026-02-01 12:00+09'-i*interval '1 second'
 from generate_series(1,${n}) i cross join generate_series(0,1) v;
insert into public.ops_registration_details(task_id,school_grade,school_name)
 select id,'고1','합성학교' from public.ops_tasks where type='registration';
insert into public.ops_registration_subject_tracks(id,task_id,subject,pipeline_status,workflow_status,workflow_revision,
 stage_entered_at,workflow_status_entered_at,director_profile_id,director_assignment_source,director_assigned_at)
 select pg_temp.oid_for(200000+v*10000+i),pg_temp.oid_for(100000+v*10000+i),
  case when i=${n} or i%5<>0 then '영어' else '수학' end,
  case when v=0 then 'inquiry' else 'registered' end,case when v=0 then 'inquiry' else 'registered' end,
  1,'2026-01-01 12:00+09','2026-01-01 12:00+09',
  pg_temp.oid_for(case when i=${n} then 1 when i%5=0 then 4 else 2 end),'manual','2026-01-01 12:00+09'
 from generate_series(1,${n}) i cross join generate_series(0,1) v;
analyze public.ops_tasks;analyze public.ops_registration_details;analyze public.ops_registration_subject_tracks;
analyze public.profiles;analyze public.teacher_catalogs;
`
const scope = (view, owner, search = "", subject = "all") => ({
  taskType: "registration", search, statuses: [], view, consultationOwnerId: null,
  ...(owner === null ? {} : { registrationScope: { subject, owner } }),
})
const rpc = (filters, page, stats = false) => stats
  ? ["select public.get_ops_task_list_stats_v2('registration',$1::jsonb) as result", [filters]]
  : ["select public.list_ops_task_numbered_page_v2('registration',$1::jsonb,$2::integer,10) as result", [filters, page]]
const result = async (db, args) => (await db.query(...args)).rows[0].result
async function asActor(db, role) {
  await db.exec("reset role; set role authenticated")
  await db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({ sub: uid(actors[role]), role: "authenticated" })])
}

// Drive the real controller, request validation and response mapper. Answer only
// issued RPCs, using the exact filters of the authenticated synthetic caller.
async function sparseRead(db, n, view) {
  const cleanup = []
  try {
    await db.exec(setup + seed(n))
    await asActor(db, "admin")
    const history = view === "registered"
    const requested = scope(view, "mine", "", "영어")
    const expected = uid((history ? 110000 : 100000) + n)
    const observed = await db.query(`select count(*)::int as n,
        count(*) filter(where director_profile_id=pg_temp.oid_for(1))::int as own
      from public.ops_registration_subject_tracks where workflow_status=$1 and archived_at is null`, [view])
    assert.deepEqual(observed.rows, [{ n, own: 1 }])
    const ui = await mountRegistrationPageHook({ after: fn => cleanup.push(fn) },
      { filters: requested, viewerId: uid(1), viewerRole: "admin" })
    const [read] = scopedPageReads(ui)
    assert.deepEqual(read.args, { p_type: "registration", p_filters: requested, p_page: 1, p_page_size: 10 })
    const data = await result(db, rpc(read.args.p_filters, read.args.p_page))
    assert.equal(data.rows[0].registrationTracks[0].directorProfileId, uid(1))
    assert.equal(data.hasNextPage, history ? false : undefined)
    await act(async () => read.resolve({ data, error: null }))
    const stats = ui.requests.filter(r => r.name === "get_ops_task_list_stats_v2")
    if (!history) {
      assert.deepEqual(stats[0].args, { p_type: "registration", p_filters: requested })
      const badges = await result(db, rpc(stats[0].args.p_filters, 1, true))
      await act(async () => stats[0].resolve({ data: badges, error: null }))
      assert.equal(ui.state.registrationStats.total, 1)
      assert.equal(ui.state.registrationStats.byView.inquiry, n - Math.floor((n - 1) / 5))
    }
    assert.equal(ui.state.error, null)
    assert.equal(ui.state.loading, false)
    assert.equal(ui.state.totalCount, history ? null : 1)
    assert.deepEqual(ui.state.rows.map(r => r.id), [expected])
    assert.deepEqual(ui.tables, [])
    assert.equal(ui.requests.length, history ? 1 : 2)
    assert.equal(scopedPageReads(ui).length, 1)
    assert.equal(stats.length, history ? 0 : 1)
    return { n, view, pages: 1, stats: stats.length, total: ui.state.totalCount, received: data.rows.length }
  } finally {
    for (const release of cleanup.reverse()) await release()
    await db.exec("rollback")
  }
}

// The untimed run additionally drives the full workspace. Reuse the mixed-track
// pgTAP inputs so each rendered row is checked against an actual V2 response.
async function verifyWorkspace(db, role) {
  const fixture = (start, end) => {
    const first = tests.indexOf(start)
    const last = tests.indexOf(end, first)
    assert.ok(first > 0 && last > first)
    return tests.slice(first, last)
  }
  const cleanup = []
  try {
    await db.exec(setup + fixture("insert into public.ops_tasks(id,title", "create function pg_temp.delivery_counts")
      + fixture("create function pg_temp.add_track", "set local role authenticated;"))
    await asActor(db, role)
    const catalogs = role === "teacher" ? undefined : {
      profiles: [], classes: [], textbooks: [], teacher_catalogs: [], academic_schools: [],
    }
    const ui = await mountRegistrationList({ after: fn => cleanup.push(fn) }, {
      catalogs, search: "?flow=inquiry&subject=수학&owner=math-1", viewerRole: role, viewerId: uid(actors[role]),
    })
    const stats = () => ui.requests.filter(r => r.name === "get_ops_task_list_stats_v2")
    const views = ["inquiry", "level_test_requested", "level_test_completed", "consultation_requested",
      "consultation_completed", "waiting_opening", "waiting_current_class", "observation_requested",
      "observation_completed", "enrollment", "payment", "registered", "not_registered", "inquiry_only"]
    let rows = 0
    for (const [index, view] of views.entries()) {
      const history = index >= 11
      if (index) await act(async () => clickTab(document.querySelector('[data-registration-view-tab="' + view + '"]')))
      assert.equal(scopedPageReads(ui).length, index + 1)
      assert.equal(stats().length, Math.min(index + 1, 11))
      const read = scopedPageReads(ui).at(-1)
      const filters = scope(view, "math-1", "", "수학")
      assert.deepEqual(read.args, { p_type: "registration", p_filters: filters, p_page: 1, p_page_size: 10 })
      const data = await result(db, rpc(read.args.p_filters, 1))
      assert.ok(data.rows.some(r => r.registrationTracks.length === 2))
      assert.equal(data.totalCount, history ? null : data.rows.length)
      assert.equal(data.hasNextPage, history ? false : undefined)
      for (const row of data.rows) {
        assert.equal(row.registrationTracks[0].subject, "수학")
        assert.equal(row.registrationTracks[0].directorProfileId, uid(4))
        if (role === "teacher") assert.ok(row.memo === "" && row.registration.parentPhone === ""
          && row.registration.studentPhone === "" && row.registration.requestNote === ""
          && row.registrationTracks.every(t => !t.observationSummaryVisible && t.directorAssignmentSource === "" && t.visitPlace == null))
        else if (row.id === uid(1004)) assert.equal(row.registration.requestNote, "제한메모")
      }
      await act(async () => read.resolve({ data, error: null }))
      if (!history) {
        const stat = stats().at(-1)
        assert.deepEqual(stat.args, { p_type: "registration", p_filters: filters })
        const badges = await result(db, rpc(stat.args.p_filters, 1, true))
        assert.equal(badges.total, data.totalCount)
        await act(async () => stat.resolve({ data: badges, error: null }))
      }
      assert.ok(!document.body.textContent.includes("목록을 불러오지 못했습니다"))
      for (const mirror of ["desktop", "mobile"]) {
        const visible = document.querySelectorAll('[data-testid="registration-case-' + mirror + '-list"] [data-registration-case-row]')
        assert.equal(visible.length, data.rows.length)
        visible.forEach((row, i) => {
          assert.ok(row.textContent.includes(data.rows[i].studentName) && !row.textContent.includes("영어"))
          if (role === "teacher") assert.ok(!row.textContent.includes("제한메모"))
        })
      }
      rows += data.rows.length
    }
    assert.equal(scopedPageReads(ui).length, 14)
    assert.equal(stats().length, 11)
    assert.ok(!ui.requests.some(r => r.name === "list_ops_task_numbered_page_v1"))
    assert.deepEqual(ui.tables, role === "teacher" ? [] : [...Object.keys(catalogs), "classes"])
    return { role, rows, pages: scopedPageReads(ui).length, activeStats: stats().length, historyStats: 0, tables: ui.tables.length }
  } finally {
    for (const release of cleanup.reverse()) await release()
    await db.exec("rollback")
  }
}

const scenarios = [
  // For paired samples, search alone selects the exact same IDs on the baseline.
  ["all", "all", "", 1], ["all-deep", "all", "", 201],
  ["common", "english-2", "합성공통", 1], ["common-deep", "english-2", "합성공통", 160],
  ["rare", "english-1", "합성희소", 1], ["absent", "english-3", "합성불일치", 1],
  // The original five-key reader cannot represent these four filters.
  ["owner-common", "english-2", "", 1], ["owner-common-deep", "english-2", "", 160],
  ["owner-rare", "english-1", "", 1], ["owner-absent", "english-3", "", 1],
]
const n = 2001
function* workloads(role) {
  for (const view of ["inquiry", "registered"]) {
    for (const [label, owner, search, page] of scenarios) {
      const ids = Array.from({ length: n }, (_, i) => i + 1)
        .filter(i => owner === "all" || (owner === "english-2" && i < n && i % 5 !== 0) || (owner === "english-1" && i === n))
        .map(i => uid((view === "registered" ? 110000 : 100000) + i))
      for (const stats of view === "inquiry" && page === 1 ? [false, true] : [false]) {
        const key = [role, view, stats ? "stats" : "page", label].join("/")
        const args = legacy => rpc(scope(view, legacy ? null : owner, search), page, stats)
        yield { role, key, view, stats, page, args, paired: !label.startsWith("owner-"),
          total: ids.length, ids: ids.slice(10 * (page - 1), 10 * page), siblings: search ? ids.length : n }
      }
    }
  }
}

function verify(value, s, record) {
  if (s.stats) {
    assert.equal(value.total, s.total)
    assert.equal(value.byView.inquiry, s.siblings)
    assert.deepEqual(value.byStatus, s.total ? { requested: s.total } : {})
    assert.ok(!("registered" in value.byView))
  } else {
    const history = s.view === "registered"
    assert.equal(value.page, s.page)
    assert.equal(value.pageSize, 10)
    assert.equal(value.totalCount, history ? null : s.total)
    assert.equal(value.hasNextPage, history ? s.page * 10 < s.total : undefined)
    assert.deepEqual(value.rows.map(r => r.id), s.ids)
    for (const row of value.rows) {
      assert.equal(row.registrationTracks.length, 1)
      const track = row.registrationTracks[0]
      assert.equal(track.workflowStatus, s.view)
      if (s.role === "teacher") {
        assert.ok(row.memo === "" && row.title !== "합성 업무" && row.registration.requestNote === ""
          && row.registration.parentPhone === "" && row.registration.studentPhone === ""
          && track.directorAssignmentSource === "" && track.observationSummaryVisible === false)
      } else assert.equal(row.title, "합성 업무")
    }
  }
  const digest = sha(JSON.stringify(value))
  if (record.digest) assert.equal(digest, record.digest, s.key)
  Object.assign(record, { digest, filtered: s.total, returned: s.stats ? null : s.ids.length, paired: s.paired })
}

const samples = 20
async function measure(db, [query, params]) {
  const series = { ms: [], hit: [], read: [], temp: [] }
  for (let i = 0; i <= samples; ++i) {
    const data = await db.query("explain(analyze, buffers, format json, timing off) " + query, params)
    const plan = data.rows[0]["QUERY PLAN"][0]
    assert.equal(plan.Plan["Actual Rows"], 1)
    if (!i) continue // warm-up
    series.ms.push(plan["Execution Time"])
    series.hit.push(plan.Plan["Shared Hit Blocks"])
    series.read.push(plan.Plan["Shared Read Blocks"])
    series.temp.push(plan.Plan["Temp Written Blocks"])
  }
  return Object.fromEntries(Object.entries(series).map(([key, values]) => {
    values.sort((a, b) => a - b)
    const median = (values[samples / 2 - 1] + values[samples / 2]) / 2
    return [key, [Number(median.toFixed(3)), values[Math.ceil(samples * 0.95) - 1]]]
  }))
}

// Top-level EXPLAIN returns one JSON object. Inspect the nested key selection
// as well, so a hidden COUNT or an extra projection would fail the proof.
async function inspectPlan(db, view, owner) {
  const args = rpc(scope(view, owner), 1)
  const nested = []
  await result(db, args)
  await db.exec("reset role; set auto_explain.log_min_duration=1; set role authenticated")
  await db.query(...args, { onNotice: ({ message }) => {
    if (!message.includes("plan:") || !message.includes("with tracks as not materialized")) return
    const query = JSON.parse(message.slice(message.indexOf("{")))
    if (query["Query Text"].includes("with tracks as not materialized")) nested.push(query.Plan)
  } })
  await db.exec("reset role; set auto_explain.log_min_duration=-1; set role authenticated")
  assert.equal(nested.length, 1)
  const flatten = p => [p, ...(p.Plans || []).flatMap(flatten)]
  const executed = flatten(nested[0]).filter(p => p["Actual Loops"] > 0)
  const tracks = executed.filter(p => p["Relation Name"] === "ops_registration_subject_tracks")
  assert.ok(tracks.length > 0)
  const trackRows = Math.round(tracks.reduce((sum, p) =>
    sum + (p["Actual Rows"] + (p["Rows Removed by Filter"] || 0)) * p["Actual Loops"], 0))
  // Only two live tracks belong to this director, one in each queue. A LIMIT
  // after reading the entire table could still produce the right page.
  if (owner === "english-1") assert.ok(trackRows > 0 && trackRows <= 2, view + " sparse track scan")
  const counts = executed.filter(p => p["Node Type"] === "Aggregate" && /\bcount\s*\(/i.test(JSON.stringify(p.Output))).length
  const keys = executed.find(p => p["Subplan Name"] === "CTE eligible")["Actual Rows"]
  const project = executed.find(p => p["Function Name"] === "ops_task_numbered_project_v1")
  const projected = project["Actual Rows"] * project["Actual Loops"]
  assert.equal(counts, view === "registered" ? 0 : 1)
  assert.equal(keys, owner === "english-1" ? 1 : view === "registered" ? 11 : owner === "all" ? n : 1600)
  assert.equal(projected, Math.min(keys, 10))
  return { view, owner, counts, keys, projected, trackRows }
}

async function run(db) {
  const report = {
    source: sha(forward), rollback: sha(rollback), nPerView: n, pageSize: 10, concurrency: 1,
    warmups: checksOnly ? 0 : 1, repeats: checksOnly ? 0 : samples, metrics: ["median", "p95"], budget: [], plans: [], results: {},
  }
  report.recovery = await verifyRecovery(db)
  await db.exec(forward)
  const tap = (await db.exec(tests)).flatMap(r => r.rows.flatMap(row => Object.values(row)))
    .filter(x => typeof x === "string" && /^(1\.\.|ok |not ok |#|Bail out!)/i.test(x))
  assert.equal(tap[0], "1..194")
  assert.equal(tap.length, 195)
  tap.slice(1).forEach((line, i) => {
    assert.ok(line.startsWith("ok " + (i + 1) + " - ") && !/#\s*(?:skip|todo)/i.test(line), "pgTAP " + (i + 1))
  })
  for (const size of [21, 201, n]) for (const view of ["inquiry", "registered"]) {
    report.budget.push(await sparseRead(db, size, view))
  }
  if (checksOnly) {
    report.workspace = []
    for (const role of Object.keys(actors)) report.workspace.push(await verifyWorkspace(db, role))
  }
  await db.exec(rollback)
  await db.exec(setup + seed(n) + "commit")
  // No data changes between phases. Verify the complete old response, the same
  // old caller after installation, and the scoped caller before measuring either.
  for (const legacy of [true, false]) {
    if (!legacy) await db.exec("reset role;" + forward)
    for (const role of Object.keys(actors)) {
      await asActor(db, role)
      for (const s of workloads(role)) {
        if (legacy && !s.paired) continue
        const record = report.results[s.key] ??= {}
        verify(await result(db, s.args(legacy)), s, record)
        if (!legacy && s.paired) verify(await result(db, s.args(true)), s, record)
      }
      console.error(legacy ? "baseline" : "candidate", role, "results verified")
    }
  }
  assert.equal(Object.keys(report.results).length, 81)
  assert.equal(Object.values(report.results).filter(r => r.paired).length, 48)
  await db.exec(`reset role; load 'auto_explain'; set client_min_messages=notice;
    set auto_explain.log_format=json; set auto_explain.log_level=notice; set auto_explain.log_verbose=true;
    set auto_explain.log_analyze=true; set auto_explain.log_buffers=true; set auto_explain.log_timing=false;
    set auto_explain.log_nested_statements=true; set auto_explain.log_min_duration=-1`)
  await asActor(db, "staff")
  // Exercise plan reuse after a run of broad reads on the same connection.
  for (let i = 0; i < 12; i++) await result(db, rpc(scope("inquiry", "all"), 1))
  for (const view of ["registered", "inquiry"]) for (const owner of ["english-2", "all", "english-1"]) {
    report.plans.push(await inspectPlan(db, view, owner))
  }
  await db.exec("reset role; set client_min_messages=warning;" + rollback)
  if (checksOnly) return report
  for (const phase of ["baseline", "candidate"]) {
    if (phase === "candidate") await db.exec("reset role;" + forward)
    for (const role of Object.keys(actors)) {
      await asActor(db, role)
      for (const s of workloads(role)) {
        if (phase === "baseline" && !s.paired) continue
        const args = s.args(phase === "baseline")
        const record = report.results[s.key]
        verify(await result(db, args), s, record)
        record[phase] = await measure(db, args)
        console.error(phase, s.key, ...record[phase].ms)
      }
    }
  }
  await db.exec("reset role;" + rollback)
  // Check every matched RPC separately. Cheaper page reads must not mask a
  // regression in the active aggregate. Wall time on a shared host is descriptive.
  for (const [key, { paired, baseline, candidate }] of Object.entries(report.results)) {
    if (!paired) continue
    assert.ok(candidate.hit[0] + candidate.read[0] <= baseline.hit[0] + baseline.read[0], key + " shared blocks")
    assert.ok(candidate.temp[1] <= baseline.temp[1], key + " temp writes")
  }
  return report
}

let db
try {
  db = await openFixture(dist, tapFile)
  console.log(JSON.stringify(await run(db), null, 2))
} catch (error) {
  // Never print a failed query or row.
  console.error(error.code || error.name, error.stack?.split("\n").find(line => line.includes("registration-owner-")))
  process.exitCode = 1
} finally {
  await db?.close()
}
