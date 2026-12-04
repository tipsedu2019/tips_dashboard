import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { createAgentApiHandler } from '../src/features/agent-api/server/http.ts';

const id = 'a1290000-0000-4000-8000-000000000001';
const student = 'a1290000-0000-4000-8000-000000000002';
const token = 'tips_agent_'+'a'.repeat(64);
const path = ['classes', id, 'students'];
const row = { studentId: student, name: 'Synthetic student', class: { id, name: 'Synthetic class' }, school: null, grade: '중3', registrationStatus: 'enrolled' };
const good = { items: [row], page: 1, pageSize: 20, nextCursor: null };
function harness(response = { data: { data: good }, error: null }) {
 const calls = [];
 return { calls, run: createAgentApiHandler({ enabled: () => true, rpc: async (...args) => { calls.push(args); return response; } }) };
}
function req(q = '', method = 'GET', auth = true) {
 return new Request('https://tips.invalid/api/v1/'+path.join('/')+q, { method, headers: auth ? { Authorization:'Bearer '+token } : {} });
}
test('authorized one-class roster sends only digest, exact class and keyset page', async () => {
 const h = harness();
 const response = await h.run(req(), path);
 assert.equal(response.status, 200); assert.equal(response.headers.get('Cache-Control'), 'no-store');
 assert.deepEqual((await response.json()).data, good);
 assert.deepEqual(h.calls,[['agent_api_v1',{p_token_hash:createHash('sha256').update(token).digest('hex'), p_action:'students',p_input:{classId:id,page:1}}]]);
});
test('roster rejects arbitrary filtering, offset and page without cursor before RPC', async () => {
 for (const q of ['?page=101','?page=2','?page=1&page=2','?limit=100','?offset=20','?search=X','?after='+student]) {
  const h=harness(); assert.equal((await h.run(req(q),path)).status,400,q); assert.equal(h.calls.length,0);
 }
 const h=harness({data:{data:{...good,page:2}},error:null});
 assert.equal((await h.run(req('?page=2&after='+student),path)).status,200);
 assert.deepEqual(h.calls[0][1].p_input,{classId:id,page:2,after:student});
});
test('no token, no write route, and no single student lookup', async () => {
 const h=harness();
 assert.equal((await h.run(req('', 'GET', false),path)).status,401);
 assert.equal((await h.run(req('', 'POST'),path)).status,404);
 assert.equal((await h.run(req(),[...path,student])).status,404);
 assert.equal(h.calls.length,0);
});
test('unexpected sensitive or out-of-class response fails closed', async () => {
 for (const item of [{...row,contact:'do-not-return'},{...row,class:{id:student,name:'Out of scope'}}]) {
  const h=harness({data:{data:{...good,items:[item]}},error:null});
  const res=await h.run(req(),path); assert.equal(res.status,503);
  assert.doesNotMatch(await res.text(),/do-not-return|Out of scope/);
 }
});

test('OpenAPI describes optional textbook active scope without a client scope switch', async () => {
 const h = harness();
 const res = await h.run(req(), ['openapi']);
 assert.equal(res.status, 200);
 const api = await res.json();
 const connection = api.components.schemas.Connection.properties.classAccess;
 assert.ok(connection.properties.mode.enum.includes('textbook_active'));
 assert.match(connection.description, /v1 compact list and roster read only/);
 assert.match(api.paths['/classes'].get.description, /compact discovers all 수강 and 개강 준비/);
 assert.match(api.paths['/classes'].get.description, /default timetable list does not expand beyond the original explicit class IDs/);
 assert.match(api.paths['/classes/{classId}/students'].get.description, /server-bound textbook_active/);
 assert.equal((await h.run(req('?textbook_active=true'), path)).status, 400);
 assert.equal(h.calls.length, 0);
});

test('classified compact directory opts in and never passes extra fields or absent metadata', async () => {
 const compactPath=['classes'];
 const reqClass=(q)=>new Request('https://tips.invalid/api/v1/classes'+q,{headers:{Authorization:'Bearer '+token}});
 const compact={items:[{id,name:'Synthetic class',subject:'수학',grade:null}],page:1,pageSize:20,nextCursor:null,pageLimitReached:false};
 const input='?view=compact&include=classification';
 const h=harness({data:{data:compact},error:null});
 const response=await h.run(reqClass(input),compactPath);
 assert.equal(response.status,200);
 assert.deepEqual((await response.json()).data,compact);
 assert.deepEqual(h.calls[0][1].p_input,{view:'compact',include:'classification',page:1});
 const legacy=harness({data:{data:{...compact,items:[{id,name:'Synthetic class'}]}},error:null});
 assert.equal((await legacy.run(reqClass(input),compactPath)).status,503);
 assert.equal((await legacy.run(reqClass('?view=compact'),compactPath)).status,200);
 const tooMuch=harness({data:{data:{...compact,items:[{...compact.items[0],teacher:'not part of the directory'}]}},error:null});
 const blocked=await tooMuch.run(reqClass(input),compactPath);
 assert.equal(blocked.status,503);
 assert.doesNotMatch(await blocked.text(),/not part of the directory/);
 for(const q of ['?include=classification','?view=compact&include=teacher','?view=compact&include=classification&offset=20']){
  const reject=harness();assert.equal((await reject.run(reqClass(q),compactPath)).status,400);assert.equal(reject.calls.length,0);
 }
});
