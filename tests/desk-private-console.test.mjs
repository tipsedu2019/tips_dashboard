import test from 'node:test';
import assert from 'node:assert/strict';
import { requestPrivateDeskLookup } from '../src/features/desk-console/private-lookup-contract.mjs';

const base = {outcome:'matched',student:{name:'합성학생',school:'합성학교',grade:'고2',gradeMismatch:false},classes:[{
  className:'합성수업', status:'confirmed', date:'2026-12-12', startTime:'13:00', site:'본관', room:'3강',
}]};
test('explicit one POST uses a private bearer without putting the student name in the URL', async () => {
  const calls=[];
  const result=await requestPrivateDeskLookup(async (...args)=>{
    calls.push(args);return Response.json(base);
  },'synthetic-private-token',{name:' 합성학생 ',school:'',grade:'고2'});
  assert.equal(result.outcome,'matched');
  assert.equal(calls.length,1);
  assert.equal(calls[0][0],'/api/internal/desk/student-classroom-lookup');
  assert.equal(calls[0][1].cache,'no-store');
  assert.equal(calls[0][1].redirect,'error');
  assert.deepEqual(JSON.parse(calls[0][1].body),{name:'합성학생',grade:'고2'});
});
test('missing or shared-device credential, invalid name and canceled signal make zero calls', async () => {
  const unexpected=()=>assert.fail('unexpected lookup');
  for(const token of ['', 'tips_desk_'+'a'.repeat(64)]) {
    assert.equal((await requestPrivateDeskLookup(unexpected,token,{name:'합성학생'})).outcome,'unavailable');
  }
  assert.equal((await requestPrivateDeskLookup(unexpected,'staff',{name:'%'})).outcome,'invalid');
  const controller=new AbortController();controller.abort();
  assert.equal((await requestPrivateDeskLookup(unexpected,'staff',{name:'합성학생'},controller.signal)).outcome,'unavailable');
});
test('matched output rejects extra personal fields, row excess, canceled room and malformed start', async () => {
  for(const payload of [
    {...base, student:{...base.student,phone:'example'}},
    {...base, classes:Array(11).fill(base.classes[0])},
    {...base, classes:[{...base.classes[0],status:'cancelled'}]},
    {...base, classes:[{...base.classes[0],status:'cancelled',date:null,startTime:null,site:null,room:null}]},
    {...base, classes:[{...base.classes[0],startTime:'29:88'}]},
    {...base, classes:[{...base.classes[0],date:'2026-02-30'}]},
    {outcome:'confirm',student:{name:'합성학생'}},
  ]){
    assert.equal((await requestPrivateDeskLookup(()=>Response.json(payload), 'staff',{name:'합성학생'})).outcome,'unavailable');
  }
  assert.equal((await requestPrivateDeskLookup(()=>Response.json({outcome:'confirm'}), 'staff',{name:'합성학생'})).outcome,'confirm');
});
test('student inputs are inert in prerendered HTML and previous session content is evicted', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../src/features/desk-console/private-lookup.tsx', import.meta.url), 'utf8');
  assert.match(source, /method="post"/);
  for (const field of ['name','school','grade']) assert.match(source, new RegExp(`name="${field}" disabled=\\{!interactive\\}`));
  assert.match(source, /disabled=\{!interactive \|\| pending\}/);
  assert.match(source, /pagehide/);
  assert.match(source, /pageshow/);
  assert.match(source, /form\.current\?\.reset\(\)/);
  assert.doesNotMatch(source, /setInterval|localStorage|sessionStorage|speechSynthesis|console\./);
});

test('permission denial and a transient lookup failure are distinct', async () => {
  for (const [status, outcome] of [[403,'denied'], [503,'unavailable']]) {
    const result = await requestPrivateDeskLookup(() => new Response(null,{status}), 'staff',{name:'합성학생'});
    assert.equal(result.outcome, outcome);
  }
});
