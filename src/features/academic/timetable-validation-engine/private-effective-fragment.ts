import {requireInput as ok,type Effective} from "./contract.ts";
import {isEngineDate,isEngineSourceId,isEngineSubject,isEngineUuid} from "./validate.ts";

const object=(x:unknown):x is Record<string,unknown>=>typeof x==="object"&&x!==null&&!Array.isArray(x);
const own=(o:object,k:string)=>Object.prototype.hasOwnProperty.call(o,k);
const identity=(classId:string,rowId:string)=>JSON.stringify([classId,rowId]);
type Binding={classId:string,subject:string};
type Unassigned={classId:string,id:string};
export type EffectiveFragmentSource={
  // Only from an already scoped, authorized server-side invocation and the same DB snapshot.
  reader:"timetable_effective_date_v1"|"timetable_effective_workset_date_v1";
  date:string;asOfDate:string;rows:readonly unknown[];
  classSubjects:readonly Binding[];
  // A nullable room in a raw row alone does NOT prove intentional unassignment.
  confirmedUnassigned:readonly Unassigned[];
};
/** Only maps existing facts; NEVER returns a SchedulePush, a validation result or completeness assertion.
 * Not wired into the dashboard: its current public reads cannot supply all these inputs. */
export function projectPrivateEffectiveFragment(input:EffectiveFragmentSource):{date:string;occupancies:Effective[]}{
  ok(object(input)&&["timetable_effective_date_v1","timetable_effective_workset_date_v1"].includes(input.reader),"engine_scope_incomplete");
  ok(isEngineDate(input.date)&&isEngineDate(input.asOfDate)&&input.asOfDate!=="1970-01-01","engine_scope_incomplete");
  ok(Array.isArray(input.rows)&&Array.isArray(input.classSubjects)&&Array.isArray(input.confirmedUnassigned),"engine_scope_incomplete");
  ok(input.rows.length>0,"engine_scope_incomplete"); // an empty fragment is not a proof of no occupancy
  ok(input.rows.length<=256&&input.classSubjects.length<=256&&input.confirmedUnassigned.length<=256,"engine_capacity");
  const m=new Map<string,string>(),ru=new Set<string>(),out:Effective[]=[];
  for(const b of input.classSubjects){
    ok(object(b)&&typeof b.classId==="string"&&typeof b.subject==="string"&&isEngineUuid(b.classId)&&isEngineSubject(b.subject)&&!m.has(b.classId),"engine_scope_incomplete");
    m.set(b.classId,b.subject);
  }
  for(const b of input.confirmedUnassigned){
    ok(object(b)&&typeof b.classId==="string"&&typeof b.id==="string"&&m.has(b.classId)&&isEngineSourceId(b.id),"engine_scope_incomplete");
    ru.add(identity(b.classId,b.id));
  }
  const seen=new Set<string>();
  for(const row of input.rows){
    const x=input.reader==="timetable_effective_workset_date_v1"&&object(row)&&own(row,"v")?row.v:input.reader==="timetable_effective_date_v1"?row:null;
    ok(object(x)&&x.date===input.date&&typeof x.classId==="string"&&m.has(x.classId)&&typeof x.id==="string"&&isEngineSourceId(x.id),"engine_scope_incomplete");
    const key=identity(x.classId,x.id);
    ok(!seen.has(key),"engine_scope_incomplete");seen.add(key);
    ok(typeof x.teacherId==="string"&&isEngineUuid(x.teacherId)&&(typeof x.classroomId==="string"&&isEngineUuid(x.classroomId)||x.classroomId===null&&ru.has(key)),"engine_scope_incomplete");
    ok(typeof x.startMinute==="number"&&typeof x.endMinute==="number"&&Number.isInteger(x.startMinute)&&Number.isInteger(x.endMinute)&&x.startMinute>=0&&x.startMinute<x.endMinute&&x.endMinute<=1440,"engine_scope_incomplete");
    out.push({kind:"effective",id:x.id,classId:x.classId,subject:m.get(x.classId)!,date:input.date,startMinute:x.startMinute,endMinute:x.endMinute,teacherId:x.teacherId,classroomId:x.classroomId});
  }
  return {date:input.date,occupancies:out};
}
