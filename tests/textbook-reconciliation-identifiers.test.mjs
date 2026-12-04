import assert from 'node:assert/strict';
import test from 'node:test';
import {parseLinkRequest,normalizeStoredNumber} from '../src/features/textbook-reconciliation/contract.ts';
import {createIdentifierLookup} from '../src/features/textbook-reconciliation/lookup.ts';

const A='00000000-0000-4000-8000-000000000001';
const B='00000000-0000-4000-8000-000000000002';
const C='00000000-0000-4000-8000-000000000003';
const D='00000000-0000-4000-8000-000000000004';
const json=(body)=>JSON.stringify(body);
const req=(body,headers={authorization:'Bearer fake'})=>new Request('https://fixture.invalid/api/admin/textbook-reconciliation/identifiers',{
  method:'POST', headers:{'content-type':'application/json',...headers},body
});
function fixture(role='admin') {
  const calls=[];
  return {calls,handler:createIdentifierLookup({
    authorize:async()=>role,
    load:async ids=>{calls.push(ids); return [{id:A,uid:'0007'},{id:B,uid:'S-002'}];},
    findNumberOwners:async ids=>{calls.push(ids); return [{id:A,uid:'0007'},{id:B,uid:'S-002'},{id:D,uid:'S-002'}];},
  })};
}
test('operator file is bounded and strictly validated',()=>{
  const good={version:1,chargeMonth:'2026-12',studentIds:[A,B]};
  assert.deepEqual(parseLinkRequest(good), good);
  for(const bad of [{...good,version:2},{...good,chargeMonth:'2026-13'},{...good,studentIds:[A,A]},{...good,names:['not needed']}]) assert.equal(parseLinkRequest(bad),null);
  assert.equal(normalizeStoredNumber('0007'),'0007');
  assert.equal(normalizeStoredNumber(' A '),null);
});
test('administrator uses two bounded lookups; blanks and duplicates never auto-match; no raw extra fields',async()=>{
  const {calls,handler}=fixture();
  const res=await handler(req(json({studentIds:[A,B,C]})));
  assert.equal(res.status,200);
  assert.match(res.headers.get('cache-control'),/no-store/);
  assert.deepEqual(await res.json(),{items:[{studentId:A,makeeduStudentNo:'0007',ambiguous:false},{studentId:B,makeeduStudentNo:null,ambiguous:true},{studentId:C,makeeduStudentNo:null,ambiguous:false}]});
  assert.deepEqual(calls,[[A,B,C],['0007','S-002']]);
});
test('no session, non-admin, oversized, invalid shape and cross-site never read students',async()=>{
  const normal=fixture();
  const denied=fixture('forbidden');
  assert.equal((await normal.handler(req(json({studentIds:[A]}),{}))).status,401);
  assert.equal((await denied.handler(req(json({studentIds:[A]})))).status,403);
  assert.equal((await normal.handler(req(json({studentIds:[A]}),{authorization:'Bearer fake','sec-fetch-site':'cross-site'}))).status,400);
  assert.equal((await normal.handler(req(json({studentIds:[A],amounts:[25000]})))).status,400);
  assert.equal((await normal.handler(req(json({studentIds:Array(500).fill(A)})))).status,400);
  assert.deepEqual(normal.calls,[]);
  assert.deepEqual(denied.calls,[]);
});
