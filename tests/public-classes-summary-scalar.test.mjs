import test from "node:test";
import assert from "node:assert/strict";
import {buildPublicClassesPayload} from "../src/server/public-classes-payload.js";

const env={PUBLIC_CLASSES_SUMMARY_RPC_ENABLED:"1",SUPABASE_SERVICE_ROLE_KEY:"fixture-service-role"};
const sample={
 id:"example",name:"중등 수학",subject:"수학",grade:"중1",teacher:"예제",room:"별관",
 schedule:"월수금",status:"수강",public_memo:"일반 공개",fee:100000,capacity:30,
 start_date:"2026-11-01",end_date:"2027-03-01",enrolledCount:22,waitlistCount:1,
};
function sdk(data,error=null){
 const calls=[];
 function query(){return {abortSignal(v){assert.ok(v instanceof AbortSignal);return this},retry(v){assert.equal(v,false);return Promise.resolve({data,error})},select(){return this}}}
 return {calls,client:{rpc(name){calls.push(name);return query()},from(name){calls.push(name);return query()}}};
}
test("opt-in scalar returns the same public DTO, does not expose roster arrays, and makes one RPC", async()=>{
 const a=sdk([sample,{...sample,id:"ended",status:"종강"}]);
 const b=sdk([{...sample,enrolledCount:undefined,waitlistCount:undefined,student_ids:Array(22).fill("fixture-private"),waitlist_ids:["private",false]}]);
 const scalar=await buildPublicClassesPayload({env,supabaseClient:a.client,mode:"summary"});
 const legacy=await buildPublicClassesPayload({env:{},supabaseClient:b.client,mode:"summary"});
 assert.deepEqual(scalar.classes,legacy.classes);
 assert.equal(scalar.classes[0].enrolledCount,22);
 assert.deepEqual(a.calls,["read_public_classes_summary_v1"]);
 assert.deepEqual(b.calls,["classes"]);
 assert.doesNotMatch(JSON.stringify(scalar),/private|student_ids/);
});
test("empty data is valid, but null/oversize/wrong shape and missing server credentials fail with no alternate query",async()=>{
 const good=sdk([]);
 assert.equal((await buildPublicClassesPayload({env,supabaseClient:good.client,mode:"summary"})).source,"supabase");
 for(const [rows,error] of [[null],[Array(2001).fill(sample)],[[{...sample,public_memo:"가".repeat(334000)}]],[[{...sample,student_ids:["private"]}]],[[{...sample,waitlistCount:-1}]],[[{...sample,schedule:["private"]}]],[[sample],new Error("internal")]]){
  const a=sdk(rows,error);
  const answer=await buildPublicClassesPayload({env,supabaseClient:a.client,mode:"summary"});
  assert.equal(answer.source,"fallback-empty");
  assert.deepEqual(a.calls,["read_public_classes_summary_v1"]);
  assert.doesNotMatch(JSON.stringify(answer),/private|internal/);
 }
 const a=sdk([sample]);
 const answer=await buildPublicClassesPayload({env:{PUBLIC_CLASSES_SUMMARY_RPC_ENABLED:"1"},supabaseClient:a.client,mode:"summary"});
 assert.equal(answer.source,"fallback-empty");
 assert.deepEqual(a.calls,[]);
});
