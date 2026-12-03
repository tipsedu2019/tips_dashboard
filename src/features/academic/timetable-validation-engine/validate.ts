import { requireInput as ok, type SchedulePush } from "./contract.ts";

type R=Record<string,unknown>;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// Never forward arbitrary strings from browser inputs as opaque IDs or legacy labels.
const u="[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const opaque=new RegExp("^(?:"+u+"|live:"+u+":"+u+"|session:"+u+"|legacy-session:"+u+":(?:"+u+"|[0-9a-f]{32})|(?:unresolved|occupancy|makeup|event):(?:"+u+"|[0-9a-f]{32,64}))$");
const subjects=new Set(["영어","수학","과학","영어팀","수학팀","과학팀"]);
const subj=(x:unknown)=>typeof x==="string"&&subjects.has(x);
const uid=(x:unknown)=>typeof x==="string"&&uuid.test(x);
const id=(x:unknown)=>typeof x==="string"&&opaque.test(x);
const maybe=(f:(x:unknown)=>boolean)=>(x:unknown)=>x===null||f(x);
const int=(x:unknown,l:number,h:number)=>typeof x==="number"&&Number.isSafeInteger(x)&&x>=l&&x<=h;
const date=(x:unknown)=>typeof x==="string"&&/^\d{4}-\d\d-\d\d$/.test(x)&&Number.isFinite(Date.parse(x+"T00:00:00Z"))&&new Date(x+"T00:00:00Z").toISOString().slice(0,10)===x;
function fields(x:unknown,k:string): asserts x is R {
  ok(x!==null && typeof x==="object" && !Array.isArray(x)); const names=k.split(" ");
  ok(Object.keys(x).length===names.length && names.every(s=>Object.prototype.hasOwnProperty.call(x,s)));
}
function arr(x:unknown,n:number): asserts x is unknown[] {ok(Array.isArray(x));ok(x.length<=n,"engine_capacity");}
function distinct(xs:readonly unknown[]) {ok(new Set(xs).size===xs.length);}
function ids(xs:unknown,n:number,validator:(x:unknown)=>boolean) {arr(xs,n);ok(xs.every(validator));distinct(xs);}
function interval(v:R,nullable=false) {
  if(nullable && (v.startMinute===null || v.endMinute===null)) {ok(maybe(x=>int(x,0,1439))(v.startMinute)&&maybe(x=>int(x,1,1440))(v.endMinute));return;}
  ok(int(v.startMinute,0,1439)&&int(v.endMinute,1,1440)&&Number(v.startMinute)<Number(v.endMinute));
}
export function inspect(input:unknown):SchedulePush {
  fields(input,"version scope slots sessions occupancies catalogs makeups");ok(input.version===1);
  const t=input.scope;ok(typeof t==="object"&&t!==null&&Object.prototype.hasOwnProperty.call(t,"mode"));
  const mode=(t as R).mode;
  if(mode==="preset"){
    fields(t,"mode planId itemId subject changedSlotIds complete");ok(uid(t.planId)&&uid(t.itemId));
  } else if(mode==="operating"){
    fields(t,"mode asOfDate dates subject changedSlotIds currentRequestId complete");ok(date(t.asOfDate)&&maybe(uid)(t.currentRequestId));
    ok(t.asOfDate!=="1970-01-01","engine_scope_incomplete"); // preset compatibility sentinel is never an operating reference
    ids(t.dates,14,date);const days=(t.dates as string[]).map(d=>Date.parse(d));ok(days.length>0&&Math.max(...days)-Math.min(...days)<=13*86400000,"engine_scope_incomplete");
  } else {return failedMode();}
  ok(t.complete===true,"engine_scope_incomplete");ok(subj(t.subject));ids(t.changedSlotIds,256,mode==="preset"?uid:id);
  const c=input.catalogs;fields(c,"teachers classrooms");
  for(const group of [c.teachers,c.classrooms]){
    arr(group,512);const keys=[];
    for(const v of group){fields(v,"id isVisible subjects");ok(uid(v.id)&&typeof v.isVisible==="boolean");ids(v.subjects,6,subj);keys.push(v.id);}
    distinct(keys);
  }
  for(const k of ["slots","sessions","occupancies","makeups"] as const)arr(input[k],2000);
  const slots=input.slots as unknown[], sessions=input.sessions as unknown[], oc=input.occupancies as unknown[], mk=input.makeups as unknown[];
  ok(slots.length+sessions.length+oc.length+mk.length<=2000,"engine_capacity");
  const basics=(v:R)=>ok(id(v.id)&&uid(v.classId)&&subj(v.subject));
  const weeks=(v:R)=>ok(int(v.weekday,0,6));
  if(mode==="preset"){
    ok(!sessions.length&&!oc.length&&!mk.length);const keys=[];
    for(const v of slots){
      fields(v,"id itemId planId weekday startMinute endMinute teacherId classroomId sourceSlotId");
      ok(uid(v.id)&&uid(v.itemId)&&v.planId===t.planId&&uid(v.teacherId)&&uid(v.classroomId)&&maybe(uid)(v.sourceSlotId));weeks(v);interval(v);keys.push(v.id);
    }distinct(keys);
  } else {
    const keys=[];
    for(const v of slots){fields(v,"id classId subject sourceSlotId weekday startMinute endMinute teacherId classroomId");
      basics(v);ok(maybe(id)(v.sourceSlotId)&&uid(v.teacherId)&&maybe(uid)(v.classroomId));weeks(v);interval(v);keys.push(v.id);}
    distinct(keys);
    const sk=[];for(const v of sessions){
      fields(v,"id classId subject sourceSlotId date state startMinute endMinute teacherId classroomId inheritedWeeklySlotId overriddenWeeklySlotId");basics(v);
      ok(maybe(id)(v.sourceSlotId)&&date(v.date)&&["active","exception","makeup","skipped","tbd"].includes(v.state as string)&&maybe(uid)(v.teacherId)&&maybe(uid)(v.classroomId)&&maybe(id)(v.inheritedWeeklySlotId)&&maybe(id)(v.overriddenWeeklySlotId));interval(v,true);sk.push(v.id);
    }distinct(sk);distinct([...sk,...keys]);
    const okk=[];for(const v of oc){
      ok(v!==null&&typeof v==="object"&&Object.prototype.hasOwnProperty.call(v,"kind"));
      if((v as R).kind==="effective"){
        fields(v,"kind id classId subject date startMinute endMinute teacherId classroomId");basics(v);interval(v);ok(date(v.date)&&uid(v.teacherId)&&maybe(uid)(v.classroomId));
      }else{
        fields(v,"kind id classId subject date weekday startMinute endMinute teacherId classroomId scope resourceId");basics(v);
        ok(v.kind==="unresolved"&&maybe(date)(v.date)&&maybe(x=>int(x,0,6))(v.weekday)&&maybe(uid)(v.teacherId)&&maybe(uid)(v.classroomId)&&maybe(uid)(v.resourceId)&&(v.scope==="all"||v.scope==="resource"));interval(v,true);
      }
      okk.push(JSON.stringify([v.kind,v.id,v.date]));
    }distinct(okk);
    const mm=[];
    for(const v of mk){
      fields(v,"id classId subject date startMinute endMinute classroomId source requestId status provenSlotId");basics(v);interval(v);
      ok(date(v.date)&&uid(v.classroomId)&&maybe(uid)(v.requestId)&&maybe(id)(v.provenSlotId)&&(v.source==="calendar"||v.source==="request"));
      ok(v.status===null||["approval_pending","revision_requested","rejected","manager_pending","makeup_pending","refund_pending","completed","canceled"].includes(v.status as string));
      if(v.source==="request")ok(v.requestId&&v.status);
      if(v.requestId!==null && v.status===null)ok(false,"engine_scope_incomplete");
      mm.push(v.id);
    }distinct(mm);
    const scopeDates=new Set(t.dates as string[]);for(const v of [...sessions,...oc,...mk] as R[])if(v.date!=null)ok(scopeDates.has(v.date as string),"engine_scope_incomplete");
  }return input as unknown as SchedulePush;
}
function failedMode():never {ok(false,"engine_mode_unsupported");}

export {id as isEngineSourceId, uid as isEngineUuid, date as isEngineDate, subj as isEngineSubject};
