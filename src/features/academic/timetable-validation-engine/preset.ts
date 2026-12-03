import {requireInput as ok, type PresetSlot, type PresetInput, type Conflict } from "./contract.ts";
import {inspect} from "./validate.ts";
type CatalogSource={id:string;subjects:readonly string[];isVisible:boolean;isMissing?:boolean};
type PresetSource={planId:string;itemId:string;subject:string;beforeSlots:readonly PresetSlot[];afterSlots:readonly PresetSlot[];
  peerSlots:readonly PresetSlot[];catalogs:{teachers:readonly CatalogSource[];classrooms:readonly CatalogSource[]}};
const overlaps=(x:PresetSlot,y:PresetSlot)=>x.weekday===y.weekday&&x.startMinute<y.endMinute&&y.startMinute<x.endMinute;
const scrub=(s:PresetSlot):PresetSlot=>({id:s.id,planId:s.planId,itemId:s.itemId,weekday:s.weekday,startMinute:s.startMinute,endMinute:s.endMinute,teacherId:s.teacherId,classroomId:s.classroomId,sourceSlotId:s.sourceSlotId});
function same(a:PresetSlot,b:PresetSlot){return a.weekday===b.weekday&&a.startMinute===b.startMinute&&a.endMinute===b.endMinute&&a.teacherId===b.teacherId&&a.classroomId===b.classroomId;}
export function buildPresetValidationPush(p:PresetSource):PresetInput{
  ok(p.beforeSlots.length<=2000&&p.afterSlots.length<=2000&&p.peerSlots.length<=2000,"engine_capacity");
  const old=new Map(p.beforeSlots.map(s=>[s.id,s]));ok(old.size===p.beforeSlots.length&&p.beforeSlots.every(s=>s.planId===p.planId&&s.itemId===p.itemId));
  const ids=new Set(p.afterSlots.map(s=>s.id));ok(ids.size===p.afterSlots.length);
  const changed=p.afterSlots.filter(s=>{
    ok(s.planId===p.planId&&s.itemId===p.itemId);const prev=old.get(s.id);
    ok((prev?.sourceSlotId??null)===s.sourceSlotId);return !prev||!same(prev,s);
  });
  const selected=p.afterSlots.map(scrub);const days=new Map<number,PresetSlot[]>();
  for(const s of changed){const a=days.get(s.weekday)??[];a.push(s);days.set(s.weekday,a);}
  let n=0;
  for(const s of p.peerSlots){
    ok(s.planId===p.planId);if(s.itemId===p.itemId)continue;ok(!ids.has(s.id));
    if((days.get(s.weekday)??[]).some(x=>{ok(++n<=150000,"engine_capacity");return overlaps(x,s)&&(x.teacherId===s.teacherId||x.classroomId===s.classroomId);}))selected.push(scrub(s));
  }
  const teachers=new Set(changed.map(s=>s.teacherId)),rooms=new Set(changed.map(s=>s.classroomId));
  const allowed = new Set(["영어", "수학", "과학", "영어팀", "수학팀", "과학팀"]);
  const pick = (rows: readonly CatalogSource[], wanted: Set<string>) => rows.filter(r => wanted.has(r.id)).map(r => {
    const subjects = [...new Set(r.subjects.filter(subject => allowed.has(subject)))];
    // An empty source array is unrestricted in SQL. A nonempty array whose
    // memberships were all outside the wire vocabulary is never unrestricted.
    return { id: r.id, isVisible: r.isVisible && !r.isMissing && (r.subjects.length === 0 || subjects.length > 0), subjects };
  });
  const input:PresetInput={version:1,scope:{mode:"preset",planId:p.planId,itemId:p.itemId,subject:p.subject,changedSlotIds:changed.map(s=>s.id),complete:true},
    slots:selected,sessions:[],occupancies:[],makeups:[],catalogs:{teachers:pick(p.catalogs.teachers,teachers),classrooms:pick(p.catalogs.classrooms,rooms)}};
  inspect(input);return input;
}
export function checkPreset(p:PresetInput,emit:(a:Conflict)=>void,tick:()=>void){
  const targets=new Set(p.scope.changedSlotIds),byId=new Map(p.slots.map(x=>[x.id,x]));
  const teachers=new Map(p.catalogs.teachers.map(x=>[x.id,x])),rooms=new Map(p.catalogs.classrooms.map(x=>[x.id,x]));
  const canon=(s:string)=>s.replace(/팀$/,"");
  for(const i of targets){
    const a=byId.get(i);ok(a&&a.itemId===p.scope.itemId,"engine_scope_incomplete");
    const t=teachers.get(a.teacherId),r=rooms.get(a.classroomId);
    ok(t?.isVisible&&(!t.subjects.length||t.subjects.some(x=>canon(x)===canon(p.scope.subject)))&&r?.isVisible&&(!r.subjects.length||r.subjects.includes(p.scope.subject)),"engine_catalog_invalid");
    for(const b of p.slots){tick();if(i===b.id||!overlaps(a,b))continue;
      if(b.itemId===a.itemId)emit({kind:"same_class",slotId:i,otherSlotId:b.id});
      if(a.teacherId===b.teacherId)emit({kind:"teacher",slotId:i,otherSlotId:b.id});
      if(a.classroomId===b.classroomId)emit({kind:"classroom",slotId:i,otherSlotId:b.id});
    }
  }
}
