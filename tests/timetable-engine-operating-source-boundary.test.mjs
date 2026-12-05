import test from "node:test";
import assert from "node:assert/strict";
import {evaluateSchedulePush as run} from "../src/features/academic/timetable-validation-engine/index.ts";
import {projectPrivateEffectiveFragment as project} from "../src/features/academic/timetable-validation-engine/private-effective-fragment.ts";
import {day,week,op,C,R,S} from "./fixtures/schedule-engine-data.mjs";
const raw={...week(),date:day};
const valid=(edits={})=>({reader:"timetable_effective_date_v1",date:day,asOfDate:day,rows:[raw],classSubjects:[{classId:C,subject:"영어"}],confirmedUnassigned:[],...edits});
test("empty compatibility preset with green-looking flags is not a negative operating result",()=>{
  const preset={asOfDate:"1970-01-01",occupancyValidationVersion:2,shadowSlots:[],shadowClasses:[],unresolvedOccupancies:[],datedSessions:[],datedUnresolvedOccupancies:[],complete:true,datedComplete:true,catalogs:{teachers:[],classrooms:[]}};
  assert.throws(()=>run(preset));assert.throws(()=>run(op({scope:{...op().scope,asOfDate:preset.asOfDate}})),/incomplete/);
  assert.throws(()=>project({...valid(),asOfDate:preset.asOfDate,rows:preset.shadowSlots}),/incomplete/);
});
test("makeup name-only public read cannot supply room/teacher UUID or digest-bound slot",()=>{
  const visible={version:1,occupancies:[{id:S,classId:C,className:"garbage",date:day,startMinute:1020,endMinute:1080,classroom:"a room",uncertain:false,allRooms:false}]};
  assert.throws(()=>run(visible));assert.throws(()=>project(valid({rows:visible.occupancies})),/incomplete/);
});
test("warning projection loses both slot ids; a visible conflict/empty warning report cannot become input",()=>{
  for(const warnings of [[],[{key:"0".repeat(64),date:day,type:"classroom",resourceId:R,classIds:[C,C],startMinute:1020,endMinute:1040}]]){
    const w={asOf:day+"T00:00:00Z",warnings,unknownClassIds:[],overflow:false};
    assert.throws(()=>run(w));assert.throws(()=>project(valid({rows:warnings})),/incomplete/);
  }
});
test("map existing private effective row or existing workset tuple, with explicit subject, no wire-through",()=>{
  const source={...raw,name:"never-return",memo:"never-return",school:"never-return"};
  for(const f of [valid({rows:[source]}),valid({reader:"timetable_effective_workset_date_v1",rows:[{v:source,occupancy_key:["never-return"]}]})]){
    const r=project(f);assert.equal(r.occupancies[0].classroomId,R);assert.equal(r.occupancies[0].subject,"영어");assert.ok(!JSON.stringify(r).includes("never-return"));
    assert.equal("complete" in r,false);assert.equal("conflicts" in r,false);assert.throws(()=>run(r));
  }
});
test("null rooms require confirmed exact source row; unknown subjects, duplicate ids, empty slice reject",()=>{
  for(const fragment of [valid({classSubjects:[]}),valid({rows:[raw,raw]}),valid({rows:[]}),valid({rows:[{...raw,classroomId:null}]}),
    valid({rows:[{...raw,date:"2030-02-05"}]}),valid({rows:[{...raw,id:"raw-human-name"}]})]){
    assert.throws(()=>project(fragment),/incomplete/);
  }
  assert.equal(project(valid({rows:[{...raw,classroomId:null}],confirmedUnassigned:[{classId:C,id:S}]})).occupancies[0].classroomId,null);
});
