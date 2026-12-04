// Opt-in isolated comparison. Starts ONLY a fresh networkless temporary container; never accepts a DB URL.
import {spawnSync} from "node:child_process";
import {randomUUID} from "node:crypto";
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import {evaluateSchedulePush as run} from "../src/features/academic/timetable-validation-engine/index.ts";
import { buildPresetValidationPush as build } from "../src/features/academic/timetable-validation-engine/preset-push.ts";
import {u,I,J,P,day,S,R,T,T2,R2,C,C2,C3,SRC,op,week,ses,block,presetCases,dateCases,blockerCases} from "./fixtures/schedule-engine-data.mjs";
if(process.argv[2]!=="--isolated-docker")throw new Error("Pass --isolated-docker; existing or remote DBs are never used.");
const name="tips-schedule-synth-"+randomUUID();
function docker(args,options={}){const r=spawnSync("docker",args,{encoding:"utf8",timeout:20000,maxBuffer:4*1024*1024,...options});if(r.error||r.status!==0)throw Error(r.error?.message||r.stderr||"docker command failed");return r.stdout;}
const read=p=>readFileSync(new URL("../supabase/migrations/"+p,import.meta.url),"utf8");
function fn(file,func){const sql=read(file);const start=new RegExp("create (?:or replace )?function "+func.replaceAll(".","\\.")+"\\s*\\(","i").exec(sql);
  assert.ok(start,func);const chunk=sql.slice(start.index);const a=/\bAS\s+(\$[A-Za-z_0-9]*\$)/i.exec(chunk);assert.ok(a);const end=chunk.indexOf(a[1],a.index+a[0].length);
  assert.ok(end>=0);return chunk.slice(0,end+a[1].length)+";\n";}
const q=s=>"'"+String(s).replaceAll("'","''")+"'";
const j=x=>q(JSON.stringify(x))+"::jsonb";
const lines=[];const expected=[];
const schema=`create schema dashboard_private;create table public.timetable_plan_items(id uuid primary key,state text);create table public.timetable_plan_slots(id uuid primary key,plan_id uuid,item_id uuid,weekday int,start_minute int,end_minute int,teacher_catalog_id uuid,classroom_catalog_id uuid,source_slot_id uuid);
create table public.teacher_catalogs(id uuid primary key,subjects text[],is_visible boolean);create table public.classroom_catalogs(id uuid primary key,subjects text[],is_visible boolean);`;
lines.push(schema,fn("20260813014859_registration_observation_teacher_subject_aliases.sql","dashboard_private.registration_observation_teacher_subject_matches_v1"),
 fn("20261022041000_timetable_preset_owned_placements.sql","dashboard_private.validate_timetable_item_slots_v1"),
 fn("20260929132914_agent_legacy_dated_override.sql","dashboard_private.timetable_effective_date_v1"),fn("20260927071716_timetable_scoped_occupancy.sql","dashboard_private.timetable_blocker_intersects_v2"));
lines.push(`create function public.test_result(p jsonb) returns text language plpgsql as $$begin
perform dashboard_private.validate_timetable_item_slots_v1(${q(P)},${q(I)},'영어',p,'{}'::jsonb);
return 'ok'; exception when exclusion_violation then return 'conflict'; when invalid_parameter_value or invalid_text_representation then return 'invalid';end$$;`);
for(const [n,p,want] of presetCases){
  lines.push("begin;",`insert into timetable_plan_items values (${q(I)},'draft'),(${q(J)},${q(n==="applied-peer-included"?"applied":"draft")});`);
  for(const [table,rs] of [["teacher_catalogs",p.catalogs.teachers],["classroom_catalogs",p.catalogs.classrooms]])for(const r of rs){
    lines.push(`insert into ${table} values (${q(r.id)},array[${r.subjects.map(q)}]::text[],${r.isVisible});`);
  }
  for(const r of [...p.beforeSlots,...p.peerSlots])lines.push(`insert into timetable_plan_slots values (${[r.id,r.planId,r.itemId].map(q)},${r.weekday},${r.startMinute},${r.endMinute},${q(r.teacherId)},${q(r.classroomId)},${r.sourceSlotId===null?"NULL":q(r.sourceSlotId)});`);
  lines.push(`select test_result(${j(p.afterSlots)});`,"rollback;");
  let actual;try{actual=run(build(p)).conflicts.length?"conflict":"ok";}catch{actual="invalid";}
  assert.equal(actual,want,n);expected.push([n,actual]);
}
for(const [n,p] of dateCases){
  const ref={asOfDate:p.scope.asOfDate,shadowSlots:p.slots,datedSessions:p.sessions};
  // The migration returns effective identities. Compare actual conflicting unordered resource pairs for the scoped target
  // or its bound replacement (same class only); do not compare pair-detail strings to SQLSTATE.
  const targetIds=new Set([S]);for(const s of p.sessions){
    if(s.classId===p.slots[0].classId&&((s.sourceSlotId!==null&&s.sourceSlotId===p.slots[0].sourceSlotId)||s.overriddenWeeklySlotId===S))targetIds.add(s.id);
  }
  lines.push(`with e as (select obj x from dashboard_private.timetable_effective_date_v1(${j(ref)},${q(day)}::date) obj),z as (
select distinct l.x->>'id' a,r.x->>'id' b,k
from e l cross join e r cross join (values('teacher','teacherId'),('classroom','classroomId'))s(k,col)
where (l.x->>'id')=any(array[${[...targetIds].map(q)}]) and l.x->>'id'<>r.x->>'id' and (l.x->>col)=(r.x->>col)
and (l.x->>'startMinute')::int <(r.x->>'endMinute')::int and (r.x->>'startMinute')::int <(l.x->>'endMinute')::int)
select coalesce(string_agg(a||':'||k||':'||b,',' order by a collate "C",k collate "C",b collate "C"),'empty') from z;`);
  expected.push([n,run(p).conflicts.map(c=>c.slotId+":"+c.kind+":"+c.otherSlotId).sort().join(",")||"empty"]);
}
for(const [i,b] of blockerCases.entries()){
 const p=op({occupancies:[b]});lines.push(`select dashboard_private.timetable_blocker_intersects_v2(${j(week())},${j(b)});`);expected.push(["blocker"+i,run(p).conflicts.length?"t":"f"]);
}
// This public-report oracle is intentionally separate from target-relative operating mode.
lines.push(fn("20261130123000_current_dated_conflict_reads.sql","dashboard_private.current_warning_effective_day_v1"));
const rr=(weekly=[week()],sessions=[ses()],extra={})=>({asOfDate:day,shadowSlots:weekly,datedSessions:sessions,unresolvedOccupancies:[],datedUnresolvedOccupancies:[],...extra});
const peer=week({id:u(901),classId:C2,sourceSlotId:u(902)});
const cases=[
 ["empty-safe",rr([],[]),"08:00",true,"checked",[],[],0],
 ["weekly-only-not-a-dated-warning",rr([week(),peer],[]),"08:00",true,"checked",[],[],2],
 ["both-resources",rr(),"08:00",true,"checked",["classroom","teacher"],[],2],
 ["boundary-one-minute-remains",rr(),"17:59",true,"checked",["classroom","teacher"],[],2],
 ["at-overlap-end",rr(),"18:00",true,"checked",[],[],2],
 ["after-overlap-end",rr(),"18:01",true,"checked",[],[],2],
 ["weekly-inherited",rr([week(),peer],[ses({classId:C,state:"active",inheritedWeeklySlotId:S})]),"08:00",true,"checked",[],[],2],
 ["override",rr([week(),peer],[ses({classId:C,overriddenWeeklySlotId:S})]),"08:00",true,"checked",["classroom","teacher"],[],2],
 ["weekly-suppressed",rr([week()],[ses({classId:C,state:"skipped",sourceSlotId:SRC})]),"08:00",true,"checked",[],[],0],
 ["wildcard-blocker-is-not-empty",rr([week()],[],{unresolvedOccupancies:[block()]}),"08:00",true,"incomplete",[],[C2],1],
 ["shared-room-only",rr([week()],[ses({subject:"과학",teacherId:T2})]),"08:00",false,"checked",["classroom"],[],null],
 ["missing-snapshot",rr([week()],[ses()],{asOfDate:"1970-01-01"}),"08:00",true,"incomplete",[],null,null],
 ["all-pairs-not-only-anchor",rr([week(),week({id:u(910),classId:C3,sourceSlotId:u(911),teacherId:T2,classroomId:R2})],
   [ses(),ses({id:u(912),classId:u(913),teacherId:T2,classroomId:R2})]),"08:00",true,"checked",["classroom","classroom","teacher","teacher"],[],4]
];
for(const [,ref,time,collect] of cases){
  lines.push(`select dashboard_private.current_warning_effective_day_v1(${j(ref)},${q(day)}::date,${q(day+"T"+time+":00+09:00")}::timestamptz,${collect})::text;`);
}
let started=false;
try{
  docker(["run","--pull=never","--network","none","--label","tips.fixture=schedule-engine","--rm","-d","--cpus","1","--memory","256m","--tmpfs","/var/lib/postgresql/data:rw,size=128m",
    "--name",name,"-e","POSTGRES_HOST_AUTH_METHOD=trust","postgres:15-alpine"]);started=true;
  let ready=false;
  for(let n=0;n<60;n++){const x=spawnSync("docker",["exec",name,"pg_isready","-h","127.0.0.1","-U","postgres"],{timeout:2000});if(x.status===0){ready=true;break;}await new Promise(r=>setTimeout(r,300));}
  assert.ok(ready,"synthetic DB init");
  const rows=docker(["exec","-i",name,"psql","-h","127.0.0.1","-X","-v","ON_ERROR_STOP=1","-qAt","-U","postgres","-d","postgres"],{input:lines.join("\n")}).trim().split("\n");
  assert.equal(rows.length,expected.length+cases.length);
  for(let i=0;i<expected.length;i++)assert.equal(rows[i],expected[i][1],expected[i][0]);
  for(const [i,[name,,time,collect,status,kinds,unknowns,confirmed]] of cases.entries()){
    const r=JSON.parse(rows[expected.length+i]);assert.equal(r.status,status,name);assert.equal(r.date,day,name);assert.deepEqual(r.warnings.map(w=>w.type).sort(),kinds,name);
    if(name==="missing-snapshot")assert.equal(r.error,"missing_reference");else{
      assert.deepEqual(r.unknownClassIds,unknowns,name);if(collect)assert.equal(r.confirmedClassIds.length,confirmed,name);else assert.equal(r.confirmedClassIds,null,name);
    }
    for(const w of r.warnings){assert.deepEqual(Object.keys(w).sort(),["classIds","date","endMinute","key","resourceId","startMinute","type"]);assert.match(w.key,/^[a-f0-9]{64}$/);assert.equal(w.classIds.length,2);assert.ok(w.startMinute<w.endMinute);}
  }
  console.log("Matched migrated PostgreSQL:",presetCases.length,"preset outcomes,",dateCases.length,"dated pair sets,",blockerCases.length,"blocker predicates;",rows.length,"total incl.",cases.length,"full dated-report goldens.");
}finally{if(started)docker(["stop","--time","2",name]);}
