import test from "node:test"
import assert from "node:assert/strict"
import { bridgeConfig, issueBridge, parseTopLevelBridgeFragment } from "../src/features/independent-app-session/protocol.mjs"
const canonical="https://tipsedu.co.kr"
const legacy="https://tips-word-retest.vercel.app/auth/dashboard/callback"
const mount=canonical+"/word-retest/auth/dashboard/callback"
const state="s".repeat(43), challenge="a".repeat(43), code="b".repeat(43)
const settings={INDEPENDENT_APPS_DASHBOARD_ORIGIN:canonical,INDEPENDENT_APP_WORD_RETEST_CALLBACK_URL:legacy}
const req=mode=>new Request(canonical+"/api/independent-app-session/issue",{
 method:"POST",headers:{origin:canonical,authorization:"Bearer aa.bb.cc","content-type":"application/json"},
 body:JSON.stringify({app:"vocab",challenge,...(mode?{callbackMode:mode}:{})})
})
test("only the exact academy mount is selected alongside the old deployed callback",async()=>{
 const cfg=bridgeConfig(settings)
 assert.equal(cfg.mountedCallback,mount)
 const handle=issueBridge(cfg,{authenticate:async()=>"id",issue:async()=>code})
 assert.equal((await (await handle(req())).json()).callback,legacy)
 assert.equal((await (await handle(req("mounted"))).json()).callback,mount)
 assert.equal((await handle(req("https://else.example.test/callback"))).status,400)
 assert.equal((await handle(req("/sign-in"))).status,400)
 assert.equal(bridgeConfig({...settings,INDEPENDENT_APP_WORD_RETEST_CALLBACK_URL:"https://else.example.test/auth/dashboard/callback"}).mountedCallback,undefined)
})
test("mounted fragment is accepted only with the explicit mounted callback",()=>{
 const cfg=bridgeConfig(settings)
 const fragment="#retest-mounted-v1="+state+"."+challenge
 assert.deepEqual(parseTopLevelBridgeFragment(fragment,cfg.callbacks,cfg.mountedCallback),{app:"vocab",state,challenge,callbackMode:"mounted"})
 assert.equal(parseTopLevelBridgeFragment(fragment,cfg.callbacks),null)
 assert.equal(parseTopLevelBridgeFragment(fragment,cfg.callbacks,canonical+"/sign-in"),null)
 assert.deepEqual(parseTopLevelBridgeFragment("#retest-v1="+state+"."+challenge,cfg.callbacks,cfg.mountedCallback),{app:"vocab",state,challenge})
})
