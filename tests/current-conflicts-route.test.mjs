import assert from "node:assert/strict"
import test from "node:test"
import { createCurrentConflictsRouteHandler } from "../src/features/dashboard/server/current-conflicts-route.mjs"

const a = "11111111-1111-4111-8111-111111111111"
const b = "22222222-2222-4222-8222-222222222222"
const room = "33333333-3333-4333-8333-333333333333"
const rawPrivate = "44444444-4444-4444-8444-444444444444"
const asOf = "2026-11-30T13:00:00.000Z"
const dates = ["2026-11-30","2026-12-01","2027-02-10","2027-12-01","2090-01-01","2099-01-01","2105-01-01"]
const warning = { key:"a".repeat(64), date:dates[0], type:"classroom", resourceId:room,
  classIds:[a,b], startMinute:540, endMinute:600, rawPrivateRequest:rawPrivate }
const url = "https://fixture.invalid/api/dashboard/current-conflicts"
function harness(overrides={}) {
  const calls=[]
  const dependencies={
    now:()=>Date.parse(asOf),cursorSecret:"for-local-test-not-a-real-secret-0123",
    async authenticate(token){calls.push(["auth",token]);return {actorId:token==="second"?b:a,role:token==="second"?"admin":token}},
    async discover(ctx,after){calls.push(["discover",ctx.role,after]);return after
      ? {status:"checked",dates:["2190-01-01"],hasMore:false,nextAfter:null,asOfDate:dates[0]}
      : {status:"checked",dates,hasMore:true,nextAfter:dates.at(-1),asOfDate:dates[0],visibleClassIds:[a,b],visibleClassOverflow:false,needsToday:false}},
    async load(selected,day){calls.push(["worker",selected,day]);return {warnings:selected.includes(warning.date)?[warning]:[],unknownClassIds:[],overflow:false,asOf,rawPrivate,today:null}},
    async visibility(ctx, scope){calls.push(["visibility",ctx.role,scope]);return {
      classes: scope.classes.map(id=>({id,name:id===a?"A 반":"B 반",private:rawPrivate})),
      teachers:[],rooms:scope.rooms.map(id=>({id,name:"4강"})) }},
    ...overrides,
  }
  const get=createCurrentConflictsRouteHandler(dependencies)
  async function read(token, query="") {
    const response=await get(new Request(url+query,{headers:token?{Authorization:"Bearer "+token}:{}}))
    assert.equal(response.headers.get("cache-control"),"private, no-store")
    return [response.status,await response.json()]
  }
  return {read,calls}
}
for (const role of ["admin","staff","teacher"]) test(role+" uses the explicit actor scope and only projected labels", async()=>{
  const {read,calls}=harness()
  const [status,data]=await read(role)
  assert.equal(status,200)
  assert.equal(data.status,"partial")
  assert.deepEqual(data.coverage,{dated:"partial",weekly:"not_checked",exam:"not_checked"})
  assert.deepEqual(data.warnings,[{key:warning.key,date:warning.date,type:"classroom",resourceId:room,
    classIds:[a,b],startMinute:540,endMinute:600,resourceLabel:"4강",classNames:["A 반","B 반"]}])
  assert.ok(!JSON.stringify(data).includes(rawPrivate))
  assert.equal(calls[3][1],role)
})
test("authentication and assistant denial happen before database report calls",async()=>{
  const h=harness()
  assert.deepEqual(await h.read(null),[401,{ok:false,error:"current_conflicts_unauthorized"}])
  assert.deepEqual(await h.read("assistant"),[403,{ok:false,error:"current_conflicts_forbidden"}])
  assert.deepEqual(h.calls,[["auth","assistant"]])
})
test("signed same-actor cursor continues past 2105 with no private state or date preset",async()=>{
  const h=harness()
  const [status,first]=await h.read("admin")
  assert.equal(status,200)
  assert.ok(first.nextCursor && !first.nextCursor.includes("2105"))
  const [later,second]=await h.read("admin","?cursor="+first.nextCursor)
  assert.equal(later,200)
  assert.deepEqual(second.warnings,[])
  assert.equal(second.nextCursor,null)
  assert.equal(second.coverage.dated,"partial") // live pages have no shared revision
  assert.deepEqual(h.calls.filter(c=>c[0]==="worker").at(-1)[1],["2190-01-01"])
  assert.equal((await h.read("second","?cursor="+first.nextCursor))[0],400)
  assert.equal((await h.read("staff","?cursor="+first.nextCursor))[0],400)
})
test("forged, expired, changed KST day and query date cursors are rejected",async()=>{
  let ms=Date.parse(asOf)
  const h=harness({now:()=>ms})
  const [,first]=await h.read("admin")
  const [data,tag]=first.nextCursor.split(".")
  assert.equal((await h.read("admin",`?cursor=${data}.${tag[0]==="a"?"b":"a"}${tag.slice(1)}`))[0],400)
  assert.equal((await h.read("admin","?dateFrom=2027-01-01"))[0],400)
  assert.equal((await h.read("admin","?cursor=a&cursor=b"))[0],400)
  assert.equal((await h.read("admin","?cursor="))[0],400)
  ms+=16*60_000
  assert.equal((await h.read("admin","?cursor="+first.nextCursor))[0],400)
  ms=Date.parse("2026-11-30T15:01:00.000Z")
  assert.equal((await h.read("admin","?cursor="+first.nextCursor))[0],400)
  assert.equal(h.calls.filter(c=>c[0]==="worker").length,1)
})
test("one hidden class or resource drops the entire warning without private labels",async()=>{
  for (const hiddenScope of [{classes:[{id:a,name:"A"}],teachers:[],rooms:[{id:room,name:"room"}]},
                             {classes:[{id:a,name:"A"},{id:b,name:"B"}],teachers:[],rooms:[]}]) {
    const h=harness({visibility:async()=>hiddenScope})
    const [,p]=await h.read("admin")
    assert.deepEqual(p.warnings,[])
    assert.ok(!JSON.stringify(p).includes(b))
  }
})
test("restricted, incomplete, overflow and real dated zero are distinct; none implies overall clear",async()=>{
  for(const s of ["restricted","incomplete","checked"]) {
    const h=harness({discover:async()=>({status:s,dates:[],hasMore:false,nextAfter:null,asOfDate:dates[0],visibleClassIds:s==="restricted"?[]:[a],visibleClassOverflow:false,needsToday:false})})
    const [,p]=await h.read("teacher")
    assert.equal(p.status,"partial")
    assert.equal(p.coverage.dated,s==="checked"?"complete":s==="incomplete"?"partial":"restricted")
    assert.deepEqual(p.warnings,[])
    assert.ok(!h.calls.some(c=>c[0]==="worker"))
  }
  const h=harness({load:async()=>({warnings:[],unknownClassIds:[null],overflow:true,asOf,today:null})})
  const [,p]=await h.read("admin")
  assert.equal(p.coverage.dated,"partial")
})
test("worker errors and malformed rows yield honest 503, never a successful empty",async()=>{
  const faulty=[
    harness({load:async()=>{throw new Error("service failed")}}),
    harness({load:async()=>({warnings:[{...warning,endMinute:warning.startMinute}],unknownClassIds:[],overflow:false,asOf})}),
    harness({discover:async()=>({status:"checked",dates:dates.slice().reverse(),nextAfter:null,hasMore:false,asOfDate:dates[0]})}),
    harness({visibility:async()=>({classes:[{id:rawPrivate,name:"outside scope"}],teachers:[],rooms:[]})}),
  ]
  for(const h of faulty) assert.deepEqual(await h.read("admin"),[503,{ok:false,error:"current_conflicts_unavailable"}])
})

test("first response shares one dated worker reference with the actor-scoped exam; later pages do not", async () => {
  const work = [], schedule = []
  const h = harness({
    discover: async (ctx, after) => after
      ? { status:"checked", dates:["2190-01-01"], hasMore:false, nextAfter:null, asOfDate:dates[0] }
      : { status:"checked", dates, hasMore:true, nextAfter:dates.at(-1), asOfDate:dates[0],
          visibleClassIds:[a], visibleClassOverflow:false, needsToday:true },
    load: async (selected, day, _, includeToday) => {
      work.push([selected, day, includeToday])
      return { warnings:[], unknownClassIds:[], overflow:false, asOf,
        today: includeToday ? { classIds:[a,b], unknownClassIds:[b], overflow:false } : null }
    },
    loadSchedule: async (ctx, selection) => {
      schedule.push([ctx.actorId, selection])
      return { asOf, teacherConflicts:[], classroomConflicts:[], examConflicts:[], examCoverage:"complete" }
    },
  })
  const [status, first] = await h.read("admin")
  assert.equal(status, 200)
  assert.deepEqual(work, [[dates,dates[0],true]])
  assert.deepEqual(schedule, [[a, { day:dates[0], classIds:[a], unknownClassIds:[], partial:false }]])
  assert.equal(first.coverage.exam,"complete")
  assert.deepEqual(first.schedule.examConflicts,[])
  assert.ok(!JSON.stringify(first).includes(b))
  const [, later] = await h.read("admin", "?cursor="+first.nextCursor)
  assert.equal(later.schedule,null)
  assert.equal(later.coverage.exam,"not_checked")
  assert.equal(work[1][2],false)
  assert.equal(schedule.length,1)
})

test("no explicit date still checks today; a capped class scope cannot look fully checked", async () => {
  let examined = false
  const h = harness({
    discover: async () => ({ status:"checked", dates:[], hasMore:false, nextAfter:null, asOfDate:dates[0],
      visibleClassIds:[a], visibleClassOverflow:true, needsToday:true }),
    load: async (selected, day, _, today) => {
      assert.deepEqual(selected,[])
      assert.equal(today,true)
      return { warnings:[], unknownClassIds:[], overflow:false, asOf,
        today:{classIds:[], unknownClassIds:[], overflow:false} }
    },
    loadSchedule: async (ctx, query) => {
      examined = true
      assert.deepEqual(query,{day:dates[0],classIds:[],unknownClassIds:[],partial:true})
      return {asOf,teacherConflicts:[],classroomConflicts:[],examConflicts:[],examCoverage:"partial"}
    },
  })
  const [status, p] = await h.read("admin")
  assert.equal(status,200)
  assert.equal(examined,true)
  assert.deepEqual(p.coverage,{dated:"complete",weekly:"complete",exam:"partial"})
})

test("a schedule read failure does not discard already checked dated warnings", async () => {
  const h = harness({
    discover: async () => ({status:"checked",dates,hasMore:false,nextAfter:null,asOfDate:dates[0],
      visibleClassIds:[a,b],visibleClassOverflow:false,needsToday:true}),
    load: async () => ({warnings:[warning],unknownClassIds:[],overflow:false,asOf,
      today:{classIds:[a,b],unknownClassIds:[],overflow:false}}),
    loadSchedule: async () => { throw new Error("actor schedule read unavailable") },
  })
  const [status,p] = await h.read("admin")
  assert.equal(status,200)
  assert.equal(p.warnings.length,1)
  assert.equal(p.schedule,null)
  assert.equal(p.coverage.exam,"not_checked")
})

test("schedule response only contains display fields, not student or event identifiers", async () => {
  const row = { key:"weekly:fixture", type:"teacher", nextOccurrenceAt:"", recurrenceDay:"월",
    problem:"A 반 · B 반", ownerLabel:"담당", resolution:"시간 변경", affectedStudentIds:[rawPrivate],
    source:{overlapStart:"10:00", examDate:"", studentIds:[rawPrivate], examEventIds:[rawPrivate]} }
  const h = harness({
    loadSchedule: async () => ({asOf, teacherConflicts:[row], classroomConflicts:[], examConflicts:[], examCoverage:"complete"}),
  })
  const [status, data] = await h.read("admin")
  assert.equal(status,200)
  assert.deepEqual(data.schedule.teacherConflicts, [{
    key:row.key, type:"teacher", nextOccurrenceAt:"", recurrenceDay:"월",
    problem:row.problem, ownerLabel:row.ownerLabel, resolution:row.resolution,
    source:{overlapStart:"10:00", examDate:""},
  }])
  assert.ok(!JSON.stringify(data).includes(rawPrivate))
})
