import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const route = 'src/app/api/internal/desk/student-classroom-lookup/route.ts';
const endpoint = 'https://preview.invalid/api/internal/desk/student-classroom-lookup';
const jwt = 'synthetic.staff.token';
const ask = { name: '연습학생', school: '가상고', grade: '고1' };
const data = {
  outcome: 'matched',
  student: { name: ask.name, school: ask.school, grade: '고2', gradeMismatch: true },
  classes: [{ className: '가상수업', status: 'confirmed', date: '2026-12-12', startTime: '17:00', site: '별관', room: '별관 연습강의실' }],
};
const request = (input = ask, headers = {}, path = endpoint) => new Request(path, {
  method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer '+jwt, ...headers },
  body: JSON.stringify(input),
});
test('a private desk entrypoint exists apart from classroom-roster or shared tablet APIs', () => {
  assert.ok(existsSync(join(process.cwd(), route)), 'missing private scoped name lookup');
});
test('the real route makes one uncached JWT-bound PostgREST request per finalized question; no retry or warmup', async t => {
  const saved = {...process.env};
  t.after(() => { process.env = saved; });
  const calls = [];
  let rpcBody = data, rpcStatus = 200;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({ url: String(url), init });
    return Response.json(rpcBody, { status: rpcStatus });
  });
  const {POST} = await import('../'+route);
  delete process.env.TIPS_DESK_LOOKUP_ENABLED;
  process.env.VERCEL_ENV = 'preview';
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://syntheticdeskfixture.supabase.co';
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'synthetic-publishable';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'never-loaded';
  assert.equal((await POST(request())).status, 503);
  process.env.TIPS_DESK_LOOKUP_ENABLED = 'true';
  delete process.env.TIPS_DESK_PREVIEW_SUPABASE_URL;
  delete process.env.TIPS_DESK_PREVIEW_ANON_KEY;
  assert.equal((await POST(request())).status,503, 'unconfigured Preview does not contact production');
  process.env.TIPS_DESK_PREVIEW_ANON_KEY = 'synthetic-publishable';
  for (const bad of ['https://slnjqlzzhewblvttiidk.supabase.co/', 'https://SLNJQLZZHEWBLVTTIIDK.supabase.co', 'https://not-supabase.invalid']) {
    process.env.NEXT_PUBLIC_SUPABASE_URL = bad;
    process.env.TIPS_DESK_PREVIEW_SUPABASE_URL = bad;
    assert.equal((await POST(request())).status,503);
  }
  process.env.TIPS_DESK_PREVIEW_SUPABASE_URL = 'https://syntheticdeskfixture.supabase.co';
  assert.equal((await POST(request())).status,503, 'private login must use the isolated backend too');
  process.env.NEXT_PUBLIC_SUPABASE_URL = process.env.TIPS_DESK_PREVIEW_SUPABASE_URL;
  for (const authorization of ['', 'Bearer tips_desk_'+ 'a'.repeat(64), 'Bearer tips_dashboard_personal_' + 'b'.repeat(64)]) {
    const r = await POST(request(ask, { authorization, cookie: 'login=dummy' }));
    assert.equal(r.status, 403);
    assert.deepEqual(await r.json(), {error:'desk_access_denied'});
  }
  for (const body of [{role:'staff',...ask}, {deviceId:'x',...ask}, {name:' '}, {name:'%김%'}, {name:'가'.repeat(101)}, {name:'a',date:'2026-02-30'}, {...ask, name:['b']}, {...ask,scope:'all'}]) {
    assert.equal((await POST(request(body))).status, 400);
  }
  assert.equal((await POST(request(ask, {}, endpoint+'?name=x'))).status,400);
  assert.equal((await POST(request(ask, {'content-type':'text/plain'}))).status,400);
  assert.equal((await POST(request(ask, {origin:'https://outside.invalid'}))).status,403);
  assert.equal(calls.length, 0);
  const accepted = await POST(request(ask));
  assert.equal(accepted.status,200);
  assert.match(accepted.headers.get('Cache-Control'), /no-store/);
  assert.deepEqual(await accepted.json(), data);
  assert.equal(calls.length,1);
  const {url,init} = calls[0];
  assert.equal(url,'https://syntheticdeskfixture.supabase.co/rest/v1/rpc/desk_student_classroom_lookup_v1');
  assert.equal(init.redirect,'error');
  assert.equal(init.cache,'no-store');
  assert.equal(init.method,'POST');
  assert.equal(new Headers(init.headers).get('Authorization'),'Bearer '+jwt);
  assert.equal(new Headers(init.headers).get('apikey'),'synthetic-publishable');
  assert.deepEqual(JSON.parse(init.body),{p_input:ask});
  rpcBody = {outcome:'confirm'};
  assert.deepEqual(await (await POST(request())).json(),rpcBody);
  assert.equal(calls.length,2);
  for (rpcBody of [
    {...data, student:{...data.student, contact:'sensitive'}},
    {...data, student:{...data.student, name:'다른학생'}},
    {...data, student:{...data.student, school:'다른학교'}},
    {...data, classes:[{...data.classes[0], status:'cancelled'}]},
    {...data, classes:[{...data.classes[0], endTime:'22:00'}]},
    {outcome:'confirm', count:2}, {outcome:'matched',classes:[]}, null,
  ]) {
    const r = await POST(request());
    assert.equal(r.status,503);
    assert.deepEqual(await r.json(),{error:'desk_unavailable'});
  }
  rpcStatus=403; rpcBody={code:'42501',message:'sensitive'};
  assert.deepEqual(await (await POST(request())).json(),{error:'desk_access_denied'});
  rpcStatus=503;
  const before=calls.length;
  const r=await POST(request());
  assert.equal(calls.length,before+1);
  assert.equal(r.status,503);
  assert.deepEqual(await r.json(),{error:'desk_unavailable'});
});
