import test from 'node:test'
import assert from 'node:assert/strict'
import { bridgeConfig, issueBridge, parseBridgeMessage, parseTopLevelBridgeFragment, redeemBridge } from '../src/features/independent-app-session/protocol.mjs'
const root = 'https://dashboard.example.test'
const vocab = 'https://vocab.example.test/auth/dashboard/callback'
const app = 'vocab'
const config = bridgeConfig({INDEPENDENT_APPS_DASHBOARD_ORIGIN:root, INDEPENDENT_APP_WORD_RETEST_CALLBACK_URL:vocab})
const id='10000000-0000-4000-8000-000000000001'
const grant='10000000-0000-4000-8000-000000000002'
const code='A'.repeat(43)
const key='K'.repeat(43)
const verifier='V'.repeat(43)
const state='B'.repeat(43)
const token='eyJ.x.y'
const teacherCatalogId='10000000-0000-4000-8000-000000000003'
const roleVersion='a'.repeat(64)
const request=(body,{server=false,auth=server?key:token,origin=server?null:root,url=root, method='POST'}={})=>new Request(url+'/api/independent-app-session',{method,headers:{'content-type':'application/json',...(origin?{origin}:{}),...(auth?{authorization:'Bearer '+auth}:{})},body})
const unavailable=()=>{throw new Error('should not be called')}
test('registration config fails closed, disallows unverified paths and mixed case traversal',()=>{
 assert.equal(bridgeConfig({}),null)
 assert.equal(bridgeConfig({INDEPENDENT_APPS_DASHBOARD_ORIGIN:root+'/v1'}),null)
 assert.deepEqual(bridgeConfig({INDEPENDENT_APPS_DASHBOARD_ORIGIN:root,INDEPENDENT_APP_WORD_RETEST_CALLBACK_URL:vocab+'?next=evil'}).callbacks,{})
 assert.deepEqual(bridgeConfig({INDEPENDENT_APPS_DASHBOARD_ORIGIN:root, INDEPENDENT_APP_ACADEMIC_CALENDAR_CALLBACK_URL:'https://calendar.example.test/auth/dashboard/callback'}).callbacks,{})
})
test('bootstrap must be issued only for the opener-validated audience and fixed host',()=>{
 const msg={type:'tips-independent-session-request-v1',app,state,challenge:verifier}
 assert.deepEqual(parseBridgeMessage(msg,'https://vocab.example.test',config.callbacks),{app,state,challenge:verifier})
 assert.equal(parseBridgeMessage(msg,'https://calendar.example.test',config.callbacks),null)
 assert.equal(parseBridgeMessage({...msg,app:'calendar'},'https://vocab.example.test',config.callbacks),null)
 assert.equal(parseBridgeMessage({...msg,next:'https://other.invalid/'},'https://vocab.example.test',config.callbacks),null)
 assert.equal(parseBridgeMessage({...msg,app:'__proto__'},'https://vocab.example.test',config.callbacks),null)
})
test('issue uses only verified identity, prevents cross-origin/header replay and disallows client actors',async()=>{
 const body=JSON.stringify({app,challenge:verifier})
 const calls=[]
 const handle=issueBridge(config,{authenticate:async value=>{calls.push(value);return id},issue:async args=>{calls.push(args);return code}})
 for (const req of [request(body,{origin:'https://other.invalid'}),request(body,{origin:null}),request(body,{url:'https://other.invalid'}),request(JSON.stringify({app,challenge:verifier,actorId:id}))]) assert.ok([400,403].includes((await handle(req)).status))
 assert.equal(calls.length,0)
 assert.equal((await handle(request(body,{auth:null}))).status,401)
 const response=await handle(request(body))
 assert.equal(response.status,200)
 assert.equal(response.headers.get('cache-control'),'no-store')
 assert.deepEqual(await response.json(),{code,callback:vocab,expiresIn:60})
 assert.deepEqual(calls,[token,{bearer:token,verifiedId:id,app,challenge:verifier}])
})
test('credential endpoints deny browser, wrong scope and malformed/malicious material without reflecting it',async()=>{
 const body=JSON.stringify({app,code,verifier})
 const calls=[]
 const handle=redeemBridge(config,{redeem:async input=>{calls.push(input);return {id,role:'teacher',sessionId:grant,contact:'must not return',teacherCatalogIds:[teacherCatalogId],roleVersion}},inspect:unavailable})
 assert.equal((await handle(request(body,{server:true,origin:root}))).status,403)
 assert.equal((await handle(request(body,{server:true,auth:token}))).status,401)
 assert.equal((await handle(request(JSON.stringify({app,code,verifier,url:vocab}),{server:true}))).status,400)
 assert.equal(calls.length,0)
 assert.deepEqual(await (await handle(request(body,{server:true}))).json(),{id,role:'teacher',sessionId:grant,teacherCatalogIds:[teacherCatalogId],roleVersion})
 const errored = await redeemBridge(config,{redeem:async()=>{throw new Error(key)}})(request(body,{server:true}))
 assert.equal(errored.status,503)
 assert.ok(!(await errored.text()).includes(key))
})
test('inspect rejects inactive/missing and returns only its narrow identity envelope',async()=>{
 const body=JSON.stringify({app,grant})
 const allowed=await redeemBridge(config,{redeem:unavailable,inspect:async input=>({id,role:input.grant===grant?'staff':'viewer',sessionId:grant,teacherCatalogIds:[],roleVersion})},true)(request(body,{server:true}))
 assert.equal(allowed.status,200)
 const revoked=await redeemBridge(config,{redeem:unavailable,inspect:async()=>null},true)(request(body,{server:true}))
 assert.equal(revoked.status,401)
})

test('identity envelope denies out-of-scope or unbounded reference metadata',async()=>{
 const body=JSON.stringify({app,grant})
 for(const claim of [
  {id,role:'teacher',sessionId:grant,teacherCatalogIds:[teacherCatalogId,teacherCatalogId],roleVersion},
  {id,role:'teacher',sessionId:grant,teacherCatalogIds:['not-a-canonical-id'],roleVersion},
  {id,role:'admin',sessionId:grant,teacherCatalogIds:[teacherCatalogId],roleVersion},
  {id,role:'teacher',sessionId:grant,teacherCatalogIds:[],roleVersion:'unknown'},
 ]) {
   const res=await redeemBridge(config,{redeem:unavailable,inspect:async()=>claim},true)(request(body,{server:true}))
   assert.equal(res.status,401)
 }
})

test('academy public router can reach the verified upstream without trusting forwarded headers', async () => {
 const canonical = 'https://tipsedu.co.kr'
 const upstream = 'https://tipsdashboard.vercel.app'
 const cfg = bridgeConfig({INDEPENDENT_APPS_DASHBOARD_ORIGIN:canonical, INDEPENDENT_APP_WORD_RETEST_CALLBACK_URL:vocab})
 const failIfCalled = () => assert.fail('no credentials should reach the verifier')
 const issue = issueBridge(cfg,{authenticate:failIfCalled,issue:failIfCalled})
 const redeem = redeemBridge(cfg,{redeem:failIfCalled})
 const forIssue = (url,browserOrigin) => new Request(url+'/api/independent-app-session/issue',
   {method:'POST',headers:{origin:browserOrigin,'x-forwarded-host':'tipsedu.co.kr'}})
 assert.equal((await issue(forIssue(upstream,canonical))).status,401)
 assert.equal((await issue(forIssue(upstream,upstream))).status,403)
 assert.equal((await issue(forIssue('https://unexpected.vercel.app',canonical))).status,403)
 assert.equal((await issueBridge(config,{authenticate:failIfCalled,issue:failIfCalled})(forIssue(upstream,root))).status,403)
 assert.equal((await redeem(new Request(upstream+'/api/independent-app-session/redeem',{method:'POST'}))).status,401)
 assert.equal((await redeem(new Request(upstream+'/api/independent-app-session/redeem',{method:'POST',headers:{origin:canonical}}))).status,403)
})

test('same-tab handoff accepts a strictly scoped one-time state and challenge only for registered Retest', () => {
 const state = 's'.repeat(43), challenge = 'h'.repeat(43)
 const good = '#retest-v1=' + state + '.' + challenge
 assert.deepEqual(parseTopLevelBridgeFragment(good, config.callbacks), { app: 'vocab', state, challenge })
 for (const bad of ['', good + '&callback=https://wrong.invalid', good + '#' + state,
   '#other-v1=' + state + '.' + challenge, '#retest-v1=' + state + '.abc', good.replace('.', '%2E')]) {
  assert.equal(parseTopLevelBridgeFragment(bad, config.callbacks), null)
 }
 assert.equal(parseTopLevelBridgeFragment(good, {}), null)
})
