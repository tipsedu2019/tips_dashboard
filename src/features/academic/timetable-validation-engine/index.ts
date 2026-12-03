import {requireInput as ok,type Conflict,type PresetInput,type OperatingInput,type Result} from "./contract.ts";
import {checkPreset} from "./preset.ts";
import {checkOperating} from "./operating.ts";
import {inspect} from "./validate.ts";
export * from "./contract.ts";
export {buildPresetValidationPush} from "./preset.ts";
export {inspect as parseSchedulePush} from "./validate.ts";
/** A synchronous, stateless function. Errors never become an empty conflict list. */
export function evaluateSchedulePush(input:unknown, now:()=>Date=()=>new Date()):Result{
  const p=inspect(input),keys=new Set<string>(),conflicts:Conflict[]=[];let steps=0;
  function tick(){ok(++steps<=150000,"engine_capacity");}
  function emit(c:Conflict){
    const key=JSON.stringify([c.date??"",c.kind,...[c.slotId,c.otherSlotId].sort()]);
    if(!keys.has(key)){ok(keys.size<512,"engine_capacity");keys.add(key);conflicts.push(c);}
  }
  if(p.scope.mode==="preset")checkPreset(p as PresetInput,emit,tick);
  else checkOperating(p as OperatingInput,emit,tick);
  const t=now();ok(t instanceof Date&&Number.isFinite(t.valueOf()),"engine_clock_invalid");
  return {conflicts,checkedAt:t.toISOString()};
}
