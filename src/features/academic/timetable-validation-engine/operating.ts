import {requireInput as ok, type OperatingInput, type Conflict, type Blocker} from "./contract.ts";
type Row={id:string;classId:string;subject:string;startMinute:number;endMinute:number;teacherId:string|null;classroomId:string|null;aliases:string[]};
const active=new Set(["approval_pending","manager_pending","makeup_pending","completed"]);
const canon=(x:string)=>x.replace(/팀$/,"");
function matched(b:Blocker,r:Row,d:string,day:number){
  if((b.date!==null&&b.date!==d)||(b.weekday!==null&&b.weekday!==day))return false;
  if(b.startMinute!==null&&b.endMinute!==null&&(r.startMinute>=b.endMinute||b.startMinute>=r.endMinute))return false;
  if(b.scope==="resource")return b.resourceId===null||b.resourceId===r.teacherId||b.resourceId===r.classroomId;
  return b.teacherId===null||b.classroomId===null||b.teacherId===r.teacherId||b.classroomId===r.classroomId;
}
function identical(a:Row,b:Row){return a.subject===b.subject&&a.classId===b.classId&&a.startMinute===b.startMinute&&a.endMinute===b.endMinute&&a.teacherId===b.teacherId&&a.classroomId===b.classroomId;}
export function checkOperating(p:OperatingInput,emit:(a:Conflict)=>void,tick:()=>void){
  const ids=new Set(p.scope.changedSlotIds);ok(ids.size>0,"engine_scope_incomplete");
  const rooms=new Map(p.catalogs.classrooms.map(r=>[r.id,r.subjects.map(canon)]));
  const groups=p.catalogs.classrooms.filter(c=>c.subjects.map(canon).includes(canon(p.scope.subject))).map(c=>c.subjects.map(canon));
  const physical=(a:string,b:string,r:string|null)=>{
    if(canon(a)===canon(b))return true;
    if(!r)return false;
    const members=rooms.get(r);ok(members&&members.includes(canon(a))&&members.includes(canon(b)),"engine_scope_incomplete");
    return true;
  };
  const known=new Map<string,string>();
  for(const s of [...p.slots,...p.sessions,...p.occupancies,...p.makeups]){
    const subject=known.get(s.id);ok(!subject||subject===s.subject,"engine_scope_incomplete");known.set(s.id,s.subject);
  }
  for(const id of ids)ok(known.has(id)&&canon(known.get(id)!)===canon(p.scope.subject),"engine_scope_incomplete");
  for(const d of [...p.scope.dates].sort()){
    const day=new Date(d+"T00:00:00Z").getUTCDay(),rows=new Map<string,Row>();
    const add=(v:Row)=>{const prev=rows.get(v.id);if(prev){ok(identical(prev,v),"engine_scope_incomplete");prev.aliases=[...new Set([...prev.aliases,...v.aliases])];}else rows.set(v.id,v);};
    const weekly=p.slots.filter(v=>d>=p.scope.asOfDate&&v.weekday===day),dated=p.sessions.filter(v=>v.date===d);
    const blockers=p.occupancies.filter((o):o is Blocker=>o.kind==="unresolved"&&(!o.date||o.date===d));
    const suppressed=new Set<string>(),overrides=new Map<string,string[]>(),defs=new Map<string,string>();
    for(const w of weekly){if(w.sourceSlotId){const key=JSON.stringify([w.classId,w.sourceSlotId]);ok(!defs.has(key),"engine_scope_incomplete");defs.set(key,w.id);}}
    const eligible=new Set(weekly.map(w=>w.id));
    const classFor=new Map(weekly.map(w=>[w.id,w.classId]));
    for(const s of dated){
      const ref=s.sourceSlotId?defs.get(JSON.stringify([s.classId,s.sourceSlotId])):undefined;
      const linked=[ref,s.overriddenWeeklySlotId,(s.state==="skipped"||s.state==="tbd")?s.inheritedWeeklySlotId:null].filter((v):v is string=>!!v&&classFor.get(v)===s.classId);
      for(const k of linked)suppressed.add(k);overrides.set(s.id,linked);
    }
    for(const w of weekly)if(!suppressed.has(w.id))add({...w,aliases:[w.id]});
    for(const s of dated){
      if(["tbd","skipped"].includes(s.state))continue;
      if(s.inheritedWeeklySlotId&&eligible.has(s.inheritedWeeklySlotId)){
        const inherited=rows.get(s.inheritedWeeklySlotId);if(inherited)inherited.aliases.push(s.id);
        continue; // SQL's anti-join uses eligible WEEKLY, not just surviving defaults
      }
      if(s.teacherId===null||s.startMinute===null||s.endMinute===null){
        // Skipping an unresolvable anchor could silently turn a failed read into a green check.
        ok(false,"engine_scope_incomplete");
      }
      add({...s,teacherId:s.teacherId,startMinute:s.startMinute,endMinute:s.endMinute,aliases:[s.id,...overrides.get(s.id)??[]]});
    }
    const localIds=new Set([...p.slots,...p.sessions].map(v=>v.id));
    for(const o of p.occupancies)if(o.kind==="effective"&&o.date===d){
      if(localIds.has(o.id))ok(rows.has(o.id),"engine_scope_incomplete"); // no resurrection by stale effective projection
      add({...o,aliases:[o.id]});
    }
    const verified=(row:Row|undefined,m:(typeof p.makeups)[number])=>row&&row.classId===m.classId&&row.classroomId===m.classroomId&&row.startMinute===m.startMinute&&row.endMinute===m.endMinute;
    const load=p.makeups.filter(m=>m.date===d).sort((a,b)=>Number(a.source==="calendar")-Number(b.source==="calendar"));
    const omit=new Set<string>();
    for(const m of load){
      if(m.status!==null&&!active.has(m.status))continue;
      if(p.scope.currentRequestId&&m.requestId===p.scope.currentRequestId) {
        if(m.provenSlotId){ok(verified(rows.get(m.provenSlotId),m),"engine_scope_incomplete");omit.add(m.provenSlotId);}
        continue;
      }
      if(m.provenSlotId){const bound=rows.get(m.provenSlotId);ok(verified(bound,m),"engine_scope_incomplete");bound!.aliases.push(m.id);continue;}
      add({id:m.id,classId:m.classId,subject:m.subject,startMinute:m.startMinute,endMinute:m.endMinute,teacherId:null,classroomId:m.classroomId,aliases:[m.id]});
    }
    for(const x of omit)rows.delete(x);
    for(const b of blockers)if(ids.has(b.id))ok(false,"engine_scope_incomplete"); // no established target interval
    const result=[...rows.values()];
    for(const a of result.filter(x=>x.aliases.some(i=>ids.has(i)))){
      if(a.classroomId!==null)ok(rooms.has(a.classroomId),"engine_scope_incomplete");
      for(const b of result){tick();if(a.id===b.id||a.startMinute>=b.endMinute||b.startMinute>=a.endMinute)continue;
        if(a.teacherId!==null&&a.teacherId===b.teacherId){
          ok(canon(a.subject)===canon(b.subject),"engine_scope_incomplete");emit({kind:"teacher",slotId:a.id,otherSlotId:b.id,date:d});
        }
        if(a.classroomId!==null&&a.classroomId===b.classroomId&&physical(a.subject,b.subject,a.classroomId))emit({kind:"classroom",slotId:a.id,otherSlotId:b.id,date:d});
      }
      for(const b of blockers){tick();if(!matched(b,a,d,day))continue;
        if(canon(b.subject)!==canon(a.subject)){
          const shared=a.classroomId?rooms.get(a.classroomId):null;
          if(b.classroomId&&a.classroomId===b.classroomId){physical(a.subject,b.subject,a.classroomId);}
          else if(!shared?.includes(canon(b.subject))||!groups.some(g=>g.includes(canon(a.subject))&&g.includes(canon(b.subject))))continue;
        }
        emit({kind:"unresolved",slotId:a.id,otherSlotId:b.id,date:d});
      }
    }
  }
}
