import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { buildRoomAvailability, isEffectiveMakeupSchedule } from '../src/features/makeup-requests/makeup-request-model.js';
import { setTimeout as delay } from 'node:timers/promises';

// Only the disposable SQL runner's database; never connect to deployed data.
const url = new URL(process.env.TASK_LOCAL_DB_URL || 'https://invalid.invalid');
assert.equal(url.hostname, '127.0.0.1');
assert.match(process.env.TASK_LOCAL_DB_NONCE || '', /^[a-f0-9]{32}$/);
const config = await readFile('supabase/config.toml', 'utf8');
const project = config.match(/^project_id = "(tips_supabase_db_qa_[a-f0-9]+)"/m)?.[1];
assert.ok(project); assert.ok(config.includes(`[db]\nport = ${url.port}\n`));
const fixture = await readFile('supabase/tests/makeup_approval_collision_candidates_test.sql', 'utf8');
const end = fixture.indexOf('create temp table before_counts');
assert.ok(end > 0);
// The wire probe uses fixture setup only; pgTAP is installed in the separate
// test transaction by the Supabase runner and is unnecessary here.
const sql = fixture.slice(0, end).replace('select no_plan();', '') + `
set local role service_role;
select jsonb_build_object('slots',pg_temp.slots(),'scoped',public.get_makeup_approval_collision_context_v1(pg_temp.slots()),
 'effective',public.get_makeup_effective_occupancy_v1((select jsonb_agg(jsonb_build_object(
   'startAt',to_char((s->>'startAt')::timestamptz at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
   'endAt',to_char((s->>'endAt')::timestamptz at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')))
   from jsonb_array_elements(pg_temp.slots()) s)),
 'full',jsonb_build_object('classes',(select jsonb_agg(to_jsonb(c)) from
   (select id,name,subject,grade,teacher,room,schedule from public.classes)c),
 'requests',(select jsonb_agg(to_jsonb(r)) from
   (select id,status,class_name,makeup_start_at,makeup_end_at,makeup_classroom,makeup_slots from public.makeup_requests
    where status in('approval_pending','manager_pending','makeup_pending','completed'))r),
 'academicEvents',(select jsonb_agg(to_jsonb(e)) from
   (select id,title,note from public.academic_events where note like '%[[TIPS_MAKEUP]]%')e)));
rollback;`;
const child = spawn('docker', ['exec', '-i', `supabase_db_${project}`, 'psql', '-XqAt', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'postgres'], { stdio: ['pipe', 'pipe', 'pipe'] });
const chunks = [], errors = [];
child.stdout.on('data', c => chunks.push(c)); child.stderr.on('data', c => errors.push(c));
const completed = new Promise((resolve, reject) => { child.on('error', reject); child.on('close', resolve); });
child.stdin.end(sql);
assert.equal(await completed, 0, Buffer.concat(errors).toString());
const wire = JSON.parse(Buffer.concat(chunks).toString().split('\n').findLast(line => line.startsWith('{')));
const collisions = context => buildRoomAvailability({ ...context, slots: wire.slots }).flatMap(room =>
  room.collisions.map(collision => `${room.name}:${collision.source}:${collision.id}`)).sort();
assert.ok(isEffectiveMakeupSchedule(wire.effective), 'separate bounded RPC returns actual effective occupancy wire');
assert.equal('effectiveSchedule' in wire.scoped, false, 'request context keeps its independent original contract');
const before = collisions(wire.full), after = collisions({ ...wire.scoped, effectiveSchedule: wire.effective });
assert.ok(before.length >= 7, 'nonempty producer wire exercises classes, pending, legacy dates, and JS whitespace');
assert.deepEqual(after.filter(c => !c.includes(':regular_class:')), before.filter(c => !c.includes(':regular_class:')), 'request and calendar collision decisions are preserved');
assert.deepEqual(collisions({ ...wire.full, effectiveSchedule: wire.effective }), after, 'both consumers use shared effective DB class occupancy');
console.log(JSON.stringify({ status: 'passed', collisions: after.length,
  fullBytes: Buffer.byteLength(JSON.stringify(wire.full)), scopedBytes: Buffer.byteLength(JSON.stringify(wire.scoped)), effectiveBytes: Buffer.byteLength(JSON.stringify(wire.effective)) }));
// Imported by the already registered collision probe, exclusively on Linux CI.
// Never run against production, an arbitrary local DB, or a reused container.
async function probeEffectiveApprovalConcurrency() {
  const url = new URL(process.env.TASK_LOCAL_DB_URL || 'https://invalid.invalid');
  assert.equal(url.hostname, '127.0.0.1');
  assert.match(process.env.TASK_LOCAL_DB_NONCE || '', /^[a-f0-9]{32}$/);
  const config = await readFile('supabase/config.toml', 'utf8');
  const project = config.match(/^project_id = "(tips_supabase_db_qa_[a-f0-9]+)"/m)?.[1];
  assert.ok(project); assert.ok(config.includes(`[db]\nport = ${url.port}\n`));
  const sessions = [];
  const quote = value => `'${String(value).replaceAll("'", "''")}'`;
  function session(sql, hold = false) {
    const child = spawn('docker', ['exec', '-i', `supabase_db_${project}`, 'psql', '-XqAt', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose', '-U', 'postgres', '-d', 'postgres'], { stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.on('data', c => { stdout += c; }); child.stderr.on('data', c => { stderr += c; });
    const done = new Promise((resolve, reject) => { child.on('error', reject); child.on('close', code => resolve({ code, stdout, stderr })); });
    if (hold) child.stdin.write(sql); else child.stdin.end(sql);
    const item = { child, done, output: () => stdout }; sessions.push(item); return item;
  }
  async function query(sql) { const r = await session(sql).done; assert.equal(r.code, 0, r.stderr); return r.stdout.trim(); }
  async function until(check, label) { const end = Date.now() + 15000; while (Date.now() < end) { if (await check()) return; await delay(30); } throw new Error(label); }
  const fixtureSql = await readFile('supabase/tests/makeup_legacy_approval_occupancy_test.sql', 'utf8');
  const today = await query("select (statement_timestamp() at time zone 'Asia/Seoul')::date;");
  const dayMs = 86400000;
  const original = fixtureSql.split('$effective_approvals$')[1];
  const firstDay = original.match(/\d{4}-\d{2}-\d{2}/g).sort()[0];
  const weekShift = Math.ceil((Date.parse(today) + 7 * dayMs - Date.parse(firstDay)) / (7 * dayMs));
  // Shift the request, its snapshots, slots, and calendar-draft metadata together.
  const fixtures = JSON.parse(original.replace(/\d{4}-\d{2}-\d{2}/g, day =>
    new Date(Date.parse(day) + weekShift * 7 * dayMs).toISOString().slice(0, 10)));
  const id = n => `ae041004-0000-4000-8000-${String(n).padStart(12, '0')}`;
  function peer(base, number, schedule) {
    let serialized = JSON.stringify(base).replaceAll(base.request.class_name, `Inheritance approval ${number}`)
      .replaceAll(base.request.id, id(100 + number)).replaceAll(base.request.class_id, id(200 + number));
    base.patch.calendar_events.forEach((event, i) => {
      serialized = serialized.replaceAll(event.id, id(1000 + number * 10 + i));
    });
    return { ...JSON.parse(serialized), n: number, schedule };
  }
  const [first, left, rollingBack] = fixtures;
  const right = peer(left, 7, '월 11:00-12:00');
  const survivor = peer(rollingBack, 8, '목 11:00-12:00');
  fixtures.push(right, survivor);

  const actor = id(901);
  const auth = (name, role) => {
    assert.ok(['service_role', 'authenticated'].includes(role));
    const claims = role === 'service_role' ? { role } : { role, sub: actor };
    return `begin; set local statement_timeout='20s'; set local application_name=${quote(name)};
      set local role ${role}; set local request.method='POST';
      set local request.jwt.claims=${quote(JSON.stringify(claims))};
      do $$begin if auth.role() is distinct from '${role}'
        or auth.uid() is distinct from ${role === 'authenticated' ? quote(actor) : 'null'}::uuid
        then raise exception 'unexpected synthetic auth claims';end if;end$$;\n`;
  };
  const approve = (fixture, key) => `select public.transition_makeup_request_v2('${fixture.request.id}','approve',${quote(JSON.stringify(fixture.patch))}::jsonb,'approval_pending','${id(key)}');\n`;
  const cancel = (fixture, key) => `select public.transition_makeup_request_v2('${fixture.request.id}','approval_canceled','{"note":"Synthetic race cancellation"}','completed','${id(key)}');\n`;
  const dto = output => JSON.parse(output.split('\n').find(line => line.startsWith('{')));
  let sequence = 0;
  async function race(aSql, bSql, role, { rollback = false } = {}) {
    const name = `effective-approval-${++sequence}`;
    const a = session(auth(`${name}-a`, role) + aSql + '\\echo EFFECTIVE_LOCK_HELD\n', true);
    await until(() => a.output().includes('EFFECTIVE_LOCK_HELD'), 'first transaction failed to hold lock');
    const b = session(auth(`${name}-b`, role) + bSql + 'commit;\n');
    await until(async () => (await query(`select count(*) from pg_stat_activity a, pg_stat_activity b
      where a.application_name='${name}-a' and b.application_name='${name}-b' and b.wait_event_type='Lock'
      and a.pid=any(pg_blocking_pids(b.pid));`)) === '1', 'second transaction did not wait for the first');
    a.child.stdin.end(rollback ? 'rollback;\n' : 'commit;\n');
    const [one, two] = await Promise.all([a.done, b.done]);
    assert.equal(one.code, 0, one.stderr);
    assert.equal(two.code, 0, two.stderr);
    return [dto(one.stdout), dto(two.stdout)];
  }
  async function committedCommand(fixture, key, kind, result) {
    const r = fixture.request;
    const state = JSON.parse(await query(`select jsonb_build_object(
      'state',m.status,'plan',c.schedule_plan,
      'receipt',(select response_payload from dashboard_private.notification_request_ledger
        where request_id='${id(key)}' and request_kind='transition_makeup_request_v2'),
      'events',(select jsonb_agg(e.id) from public.makeup_request_events e
        where e.request_id=m.id and e.event_type='${kind}'),
      'bound',exists(select from public.makeup_request_events e where e.id='${result.sourceEventId}'
        and e.request_id=m.id and e.event_type='${kind}' and e.mutation_request_id='${id(key)}' and e.actor_id='${actor}'),
      'calendars',(select count(*) from public.academic_events a
        where dashboard_private.makeup_approval_event_meta_v1(a.note)->>'requestId'=m.id::text
           or a.id=any(array[${fixture.patch.calendar_events.map(e => quote(e.id)).join(',')}]::uuid[])))
      from public.makeup_requests m join public.classes c on c.id=m.class_id where m.id='${r.id}';`));
    assert.equal(state.state, kind === 'approved' ? 'completed' : 'canceled');
    assert.deepEqual(state.plan, kind === 'approved' ? fixture.after : fixture.plan);
    assert.deepEqual(state.receipt, result, 'exact committed response belongs to the command key');
    assert.deepEqual(state.events, [result.sourceEventId]); assert.equal(state.bound, true);
    assert.equal(state.calendars, 0, 'no personal calendar row, including one with a fresh ID');
  }

  async function targetWarnings() {
    const date = left.request.makeup_slots[0].startAt.slice(0, 10);
    const classes = [left.request.class_id, right.request.class_id].sort();
    let cursor = null, discovered = false, rows = [];
    do {
      const page = JSON.parse(await query(auth('conflict-discovery', 'authenticated') +
        `select public.get_current_dated_conflict_dates_v1(${cursor ? quote(cursor) : 'null'}); commit;`));
      assert.equal(page.asOfDate, today); assert.notEqual(page.status, 'restricted');
      if (page.dates.includes(date)) {
        discovered = true;
        const batch = JSON.parse(await query(auth('conflict-read', 'service_role') +
          `select public.get_current_dated_conflict_rows_v1(array[${page.dates.map(quote).join(',')}]::date[],'${today}',false); commit;`));
        assert.equal(batch.overflow, false);
        rows = batch.warnings.filter(w => w.date === date && w.classIds.length === 2
          && w.classIds[0] === classes[0] && w.classIds[1] === classes[1]);
        break;
      }
      if (!page.hasMore) break;
      assert.ok(page.nextAfter && (cursor === null || page.nextAfter > cursor), 'discovery cursor advances');
      cursor = page.nextAfter;
    } while (true);
    const visible = JSON.parse(await query(auth('conflict-visibility', 'authenticated') +
      `select jsonb_build_array((select count(*) from public.classes where id in ('${classes[0]}','${classes[1]}')),
        exists(select from public.classroom_catalogs where id='${left.room.id}'),
        exists(select from public.teacher_catalogs where id='${left.teacher.id}')); commit;`));
    assert.deepEqual(visible, [2,true,true], 'the director can read both classes and both warning resources');
    return { discovered, rows };
  }
  const owned = column => `${column}::text like 'ae041004-0000-4000-8000-%'`;
  const fixtureCountsSql = `select jsonb_build_array(
    (select count(*) from public.makeup_requests where ${owned('id')}),
    (select count(*) from public.classes where ${owned('id')}),
    (select count(*) from public.academic_events where ${owned('id')}),
    (select count(*) from public.teacher_catalogs where ${owned('id')}),
    (select count(*) from public.classroom_catalogs where ${owned('id')}),
    (select count(*) from public.profiles where id='${id(901)}'),
    (select count(*) from auth.users where id='${id(901)}'),
    (select count(*) from dashboard_private.notification_request_ledger where ${owned('request_id')}),
    (select count(*) from dashboard_private.notification_events where payload->>'makeup_request_id' like 'ae041004-0000-4000-8000-%')
  );`;
  const emptyFixtureCounts = JSON.stringify(Array(9).fill(0));
  assert.equal(JSON.stringify(JSON.parse(await query(fixtureCountsSql))), emptyFixtureCounts,
    'fixture namespace must be unused before any committed setup');
  const transientCountsSql = `select jsonb_build_array(
    (select count(*) from public.makeup_requests where ${owned('id')}),
    (select count(*) from public.academic_events where ${owned('id')}),
    (select count(*) from dashboard_private.notification_request_ledger where ${owned('request_id')}),
    (select count(*) from dashboard_private.notification_events where payload->>'makeup_request_id' like 'ae041004-0000-4000-8000-%')
  );`;
  const writerSql = "select to_json(pg_get_functiondef('dashboard_private.notification_makeup_payload_v1(uuid,uuid,text)'::regprocedure));";
  const originalWriter = JSON.parse(await query(writerSql));
  try {
    const sends = await query('select count(*) from dashboard_private.notification_deliveries;');
    const integration = await readFile('supabase/tests/makeup_legacy_approval_occupancy_test.sql', 'utf8');
    const start = integration.indexOf('-- Actual producer -> final reader');
    const end = integration.indexOf('create function pg_temp.effective_approve', start);
    assert.ok(start > 0 && end > start);
    await query(`begin; create function pg_temp.effective_approvals() returns jsonb language sql immutable as $f$ select ${quote(JSON.stringify(fixtures))}::jsonb $f$;\n${integration.slice(start, end)}\ncommit;`);
    const requests = [first, left, right, rollingBack, survivor].map(f => quote(f.request.id));
    const capable = await query(auth('director-check', 'authenticated') +
      `select bool_and(public.get_makeup_director_capability_v1(rid)) from unnest(array[${requests.join(',')}]::uuid[]) r(rid); commit;`);
    assert.equal(capable, 't', 'the synthetic actor is the current subject director');
    const [approved, replay] = await race(approve(first, 2301), approve(first, 2301), 'service_role');
    assert.deepEqual(replay, approved, 'concurrent same-key approval returns the same DTO');
    await committedCommand(first, 2301, 'approved', approved);
    const [cancelled, cancelReplay] = await race(cancel(first, 2302), cancel(first, 2302), 'authenticated');
    assert.deepEqual(cancelReplay, cancelled, 'concurrent same-key cancellation returns the same DTO');
    await committedCommand(first, 2302, 'approval_canceled', cancelled);

    assert.deepEqual((await targetWarnings()).rows, [], 'pending requests have no confirmed pair warning');
    const [leftResult, rightResult] = await race(approve(left, 2303), approve(right, 2307), 'service_role');
    await committedCommand(left, 2303, 'approved', leftResult);
    await committedCommand(right, 2307, 'approved', rightResult);
    const overlap = await targetWarnings();
    assert.equal(overlap.discovered, true, 'the director discovers the confirmed makeup date');
    assert.deepEqual(overlap.rows.map(w => [w.type, w.resourceId, w.startMinute, w.endMinute]).sort(),
      [['classroom', left.room.id, 780, 900], ['teacher', left.teacher.id, 780, 900]],
      'both confirmed 13:00–15:00 slots appear as exact room and teacher warnings');
    for (const [f, key] of [[right, 2308], [left, 2304]]) {
      const result = dto(await query(auth('cancel-overlap', 'authenticated') + cancel(f, key) + 'commit;'));
      await committedCommand(f, key, 'approval_canceled', result);
    }
    assert.deepEqual((await targetWarnings()).rows, [], 'cancelling the confirmed makeup removes its warnings');

    const [, survivorResult] = await race(approve(rollingBack, 2401), approve(survivor, 2407), 'service_role', { rollback: true });
    const rolledBack = JSON.parse(await query(`select jsonb_build_array(m.status,c.schedule_plan,
      (select count(*) from dashboard_private.notification_request_ledger where request_id='${id(2401)}'),
      (select count(*) from public.makeup_request_events where request_id=m.id),
      (select count(*) from public.academic_events a where dashboard_private.makeup_approval_event_meta_v1(a.note)->>'requestId'=m.id::text))
      from public.makeup_requests m join public.classes c on c.id=m.class_id where m.id='${rollingBack.request.id}';`));
    assert.deepEqual(rolledBack, ['approval_pending', rollingBack.plan, 0, 0, 0], 'first transaction rolls back its plan, event, receipt and calendar effects');
    await committedCommand(survivor, 2407, 'approved', survivorResult);
    const survivorCancel = dto(await query(auth('cancel-survivor', 'authenticated') + cancel(survivor, 2408) + 'commit;'));
    await committedCommand(survivor, 2408, 'approval_canceled', survivorCancel);
    assert.equal(await query('select count(*) from dashboard_private.notification_deliveries;'), sends);
    console.log(JSON.stringify({ status: 'passed', effectiveApprovalConcurrentScenarios: sequence,
      observedPairWarnings: overlap.rows.length, duplicateApprovalEvents: 0, providerCalls: 0 }));
  } finally {
    for (const s of sessions) if (!s.child.stdin.writableEnded) s.child.stdin.end('rollback;\n');
    await Promise.all(sessions.map(s => s.done));
    // Concurrent transactions must commit to exercise locks/replay. Remove only
    // this nonce-owned fixture's workflow rows before later probes share the
    // container, and restore the temporarily replaced writer. Keep class,
    // catalog, and principal prerequisites until container teardown: the
    // existing class DELETE audit trigger cannot reference an already-deleted
    // class. Do not disable that trigger or change its constraint for cleanup.
    await query(`begin;
      delete from dashboard_private.notification_event_fanout_jobs where event_id in
        (select id from dashboard_private.notification_events where payload->>'makeup_request_id' like 'ae041004-0000-4000-8000-%');
      delete from dashboard_private.notification_events where payload->>'makeup_request_id' like 'ae041004-0000-4000-8000-%';
      delete from dashboard_private.notification_request_ledger where ${owned('request_id')};
      delete from public.makeup_requests where ${owned('id')};
      delete from public.academic_events where ${owned('id')};
      ${originalWriter};
      commit;`);
    assert.deepEqual(JSON.parse(await query(transientCountsSql)), [0, 0, 0, 0],
      'committed workflow fixtures cannot leak into later workload/DTO probes');
    assert.equal(JSON.parse(await query(writerSql)), originalWriter, 'baseline payload writer is restored exactly');
    console.log(JSON.stringify({ status: 'passed', effectiveApprovalWorkflowCleanup: true, payloadWriterRestored: true, retainedPrerequisites: 'until disposable container teardown' }));
  }
}

await probeEffectiveApprovalConcurrency();
