import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { createAgentApiHandler } from '../../src/features/agent-api/server/http.ts'

const token = 'tips_agent_' + '1'.repeat(64)
const example = { outcome:'match', classes:[{className:'합성 반',teacher:'합성 교사',room:'합성 강의실',status:'confirmed'}] }
const endpoint = ['students','lookup']
const request=(data, {method='POST',auth=true,query=''}={}) => new Request('https://synthetic.invalid/api/v1/students/lookup'+query,
 {method,headers:{'Content-Type':'application/json',...(auth ? {Authorization:'Bearer '+token} : {})}, ...(method==='POST' ? {body:JSON.stringify(data)} : {})})
function harness(data=example){
 const calls=[]
 const run=createAgentApiHandler({enabled:()=>true,rpc:async(...args)=>{calls.push(args);return {data:{data},error:null}}})
 return {calls,run}
}
test('name lookup sends exactly one fixed RPC with digest and no URL name', async()=>{
 const h=harness()
 const res=await h.run(request({name:'합성학생',date:'2026-12-15'}),endpoint)
 assert.equal(res.status,200)
 assert.equal(res.headers.get('Cache-Control'),'no-store')
 assert.deepEqual((await res.json()).data,example)
 assert.deepEqual(h.calls,[['agent_api_v1',{p_token_hash:createHash('sha256').update(token).digest('hex'),p_action:'student_name_lookup',p_input:{name:'합성학생',date:'2026-12-15'}}]])
})
test('reject malformed, forwarded authority, URL data, GET and missing bearer before the database',async()=>{
 for(const [req,status] of [
  [request({name:'합성학생',classId:'not-allowed'}),400],
  [request({name:'합성학생',scope:'all'}),400],
  [request({name:'합성학생',date:'2026-02-30'}),400],
  [request({name:'합\n성'}),400],
  [request({name:'가'}),400],
  [request({name:'합성학생'},{query:'?name=hi'}),400],
  [request(undefined,{method:'GET'}),404],
  [request({name:'합성학생'},{auth:false}),401],
 ]) {
  const h=harness()
  assert.equal((await h.run(req,endpoint)).status,status)
  assert.deepEqual(h.calls,[])
 }
})
test('no-match/ambiguous/check reveal no extra fields and unverified room is never labelled confirmed',async()=>{
 for(const outcome of ['no_match','ambiguous','check']){
  const h=harness({outcome})
  const res=await h.run(request({name:'합성학생'}),endpoint)
  assert.equal(res.status,200)
  assert.deepEqual((await res.json()).data,{outcome})
 }
 for(const potentialLeak of [
  {...example, studentName:'PRIVATE_STUDENT'},
  {outcome:'ambiguous',candidates:['PRIVATE_STUDENT']},
  {outcome:'match',classes:[{...example.classes[0],room:null}]},
  {outcome:'match',classes:[{...example.classes[0],studentId:'PRIVATE_STUDENT'}]},
 ]) {
  const h=harness(potentialLeak)
  const res=await h.run(request({name:'합성학생'}),endpoint)
  assert.equal(res.status,503)
  assert.doesNotMatch(await res.text(),/PRIVATE_STUDENT/)
 }
})
