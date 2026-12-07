import test from "node:test";
import assert from "node:assert/strict";
import {evaluateSchedulePush as evaluate,parseSchedulePush as parse} from "../src/features/academic/timetable-validation-engine/index.ts";
import {buildPresetValidationPush as build} from "../src/features/academic/timetable-validation-engine/preset-push.ts";
import {u,J,T,T2,R,R2,S,Y,C,C2,REQ,SRC,day,slot,catalog,data,presetCases,op,week,ses,block,makeup} from "./fixtures/schedule-engine-data.mjs";
const fixed=()=>new Date("2030-02-04T00:00:00.000Z");
for(const [name,src,expected] of presetCases)test("preset: "+name,()=>{
  const evaluateCase=()=>evaluate(build(src),fixed);if(expected==="invalid")return assert.throws(evaluateCase);
  const result=evaluateCase(); assert.equal(result.conflicts.length>0,expected==="conflict");assert.deepEqual(Object.keys(result).sort(),["checkedAt","conflicts"]);assert.equal(result.checkedAt,fixed().toISOString());
});
test("changes+overlap filter does not send other peers/names/catalogs",()=>{
  const c=catalog();c.teachers[0].name="Private";const s=data([slot({teacherName:"Private"})],
    [slot({id:Y,itemId:J,startMinute:1080,endMinute:1140}),slot({id:u(99),itemId:J,weekday:2})],[],c);
  const p=build(s);assert.equal(p.slots.length,1);assert.equal(p.catalogs.teachers.length,1);assert.ok(!JSON.stringify(p).includes("Private"));
});
test("unknown field, private strings, misspelt modes, unknown scopes and dates cannot look valid",()=>{
  for(const p of [op({notes:"no"}),op({slots:[week({teacherName:"no"})]}),op({slots:[week({id:"free-text-name"})]}),op({scope:{...op().scope,complete:false}}),
    op({scope:{...op().scope,mode:"publish"}}),op({scope:{...op().scope,dates:["2030-02-30"]}}),op({scope:{...op().scope,changedSlotIds:[u(667)]}})]){
    assert.throws(()=>evaluate(p,fixed));
  }
});
test("legacy override, skipped, inherited, no names/date dedup",()=>{
  for(const change of [{sourceSlotId:SRC},{overriddenWeeklySlotId:S}]){
    const p=op({sessions:[ses({id:u(210),classId:C,...change}),ses()]});
    const result=evaluate(p,fixed);assert.equal(result.conflicts.length,2);assert.ok(result.conflicts.every(c=>c.slotId===u(210)));
    assert.equal(evaluate(op({sessions:[ses({classId:C,state:"skipped",...change}),ses({id:u(220)})]}),fixed).conflicts.length,0);
  }
  assert.equal(evaluate(op({sessions:[ses({classId:C,state:"active",inheritedWeeklySlotId:S})]}),fixed).conflicts.length,0);
  assert.equal(evaluate(op({sessions:[ses({classId:C})]}),fixed).conflicts.length,2);
});
test("partial reads, hierarchy drift, revoked effective or capped complexity are not green",()=>{
  const ef={kind:"effective",id:S,classId:C,subject:"영어",date:day,startMinute:1020,endMinute:1080,teacherId:T,classroomId:R};
  for(const p of [op({sessions:[ses({startMinute:null})]}),op({catalogs:{teachers:[],classrooms:[]}}),
    op({sessions:[ses({classId:C,state:"skipped",sourceSlotId:SRC})],occupancies:[ef]}),op({slots:[week(),week({id:Y})]}),
    op({slots:[week(),week({id:Y,sourceSlotId:null,subject:"과학",classId:C2})]})])assert.throws(()=>evaluate(p,fixed),/incomplete/);
  assert.throws(()=>evaluate(op({occupancies:Array.from({length:2001},()=>ef)})),/capacity/);
});
test("blockers retain half-open interval and resource constraints",()=>{
  for(const [b,count] of [[block(),1],[block({weekday:3}),0],[block({startMinute:1080,endMinute:1140}),0],[block({scope:"resource",resourceId:R2}),0],[block({scope:"resource",resourceId:T}),1]]){
    const result=evaluate(op({occupancies:[b]}),fixed);assert.equal(result.conflicts.length,count);if(count)assert.equal(result.conflicts[0].kind,"unresolved");
  }
});
test("shared room is cross-subject by catalog ID; hidden room still occupies",()=>{
  const c=catalog();c.classrooms[0].isVisible=false;const p=op({catalogs:c,sessions:[ses({subject:"과학",teacherId:T2})]});assert.deepEqual(evaluate(p,fixed).conflicts.map(x=>x.kind),["classroom"]);
});
test("scoped operating reserves current active requests, not canceled/self/unrelated calendar membership",()=>{
  for(const status of ["approval_pending","manager_pending","makeup_pending","completed"])assert.equal(evaluate(op({makeups:[makeup({status})]}),fixed).conflicts.length,1);
  for(const status of ["revision_requested","rejected","refund_pending","canceled"])assert.equal(evaluate(op({makeups:[makeup({status})]}),fixed).conflicts.length,0);
  assert.equal(evaluate(op({scope:{...op().scope,currentRequestId:REQ},makeups:[makeup()]}),fixed).conflicts.length,0);
  assert.throws(()=>evaluate(op({makeups:[makeup({source:"calendar",status:null})]})),/incomplete/);
});
test("a request/linked calendar can corroborate the same slot only with exact binding",()=>{
  const exact=makeup({source:"calendar",id:u(901),provenSlotId:u(230)});
  assert.equal(evaluate(op({makeups:[makeup(),exact]}),fixed).conflicts.length,1);
  assert.throws(()=>evaluate(op({makeups:[makeup(),{...exact,startMinute:1021}]}),fixed),/incomplete/);
});
test("missing clock or ambiguity is not indicated by empty conflicts",()=>{
  assert.throws(()=>evaluate(op(),()=>new Date(NaN)),/engine_clock_invalid/);
  const p=build(data());assert.equal(parse(p).scope.mode,"preset");assert.throws(()=>evaluate({...p,sessions:[ses()]}),/input/);
});

test("preset weekday index preserves exact conflict identity, order and half-open overlaps", () => {
  const days = [0, 1, 2, 3, 4, 5, 6];
  for (const offset of [0, 1, 59, 60]) {
    const targets = days.map((weekday, i) => slot({weekday, id:u(1000+i)}));
    const peers = days.flatMap((weekday, i) => [
      slot({weekday, id:u(1010+i), itemId:J, startMinute:1020+offset, endMinute:1140}),
      slot({weekday, id:u(1020+i), itemId:J, teacherId:T2, classroomId:R2}),
    ]);
    const result = evaluate(build(data(targets, peers)), fixed);
    assert.deepEqual(result.conflicts, offset < 60 ? targets.flatMap((a, i) =>
      ["teacher","classroom"].map(kind => ({kind, slotId:a.id, otherSlotId:u(1010+i)}))) : []);
  }
});
