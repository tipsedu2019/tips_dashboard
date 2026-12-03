import {requireInput as ok, type PresetSlot, type PresetInput, type Conflict } from "./contract.ts";
const overlaps=(x:PresetSlot,y:PresetSlot)=>x.weekday===y.weekday&&x.startMinute<y.endMinute&&y.startMinute<x.endMinute;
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
