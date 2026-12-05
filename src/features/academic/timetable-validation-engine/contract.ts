// Standalone wire types: no framework, database, credentials or dashboard imports.
export type Conflict = { kind: "teacher" | "classroom" | "same_class" | "unresolved"; slotId: string; otherSlotId: string; date?: string };
export type Result = { conflicts: Conflict[]; checkedAt: string };
export type CatalogRow = {id:string; isVisible:boolean; subjects:string[]};
export type Catalogs = {teachers:CatalogRow[]; classrooms:CatalogRow[]};
export type PresetSlot = {id:string; itemId:string; planId:string; weekday:number; startMinute:number; endMinute:number; teacherId:string; classroomId:string; sourceSlotId:string|null};
export type Weekly = {id:string;classId:string;subject:string;sourceSlotId:string|null;weekday:number;startMinute:number;endMinute:number;teacherId:string;classroomId:string|null};
export type Session = {id:string;classId:string;subject:string;sourceSlotId:string|null;date:string;state:"active"|"exception"|"makeup"|"skipped"|"tbd";startMinute:number|null;endMinute:number|null;teacherId:string|null;classroomId:string|null;inheritedWeeklySlotId:string|null;overriddenWeeklySlotId:string|null};
export type Effective = {kind:"effective";id:string;classId:string;subject:string;date:string;startMinute:number;endMinute:number;teacherId:string;classroomId:string|null};
export type Blocker = {kind:"unresolved";id:string;classId:string;subject:string;date:string|null;weekday:number|null;startMinute:number|null;endMinute:number|null;teacherId:string|null;classroomId:string|null;scope:"all"|"resource";resourceId:string|null};
export type Makeup = {id:string;classId:string;subject:string;date:string;startMinute:number;endMinute:number;classroomId:string; requestId:string|null; source:"request"|"calendar";status:"approval_pending"|"revision_requested"|"rejected"|"manager_pending"|"makeup_pending"|"refund_pending"|"completed"|"canceled"|null; provenSlotId:string|null};
type Base = { version:1; catalogs:Catalogs };
export type PresetInput = Base & {scope:{mode:"preset";planId:string;itemId:string;subject:string;changedSlotIds:string[];complete:true};slots:PresetSlot[];sessions:[];occupancies:[];makeups:[]};
export type OperatingInput = Base & {scope:{mode:"operating";asOfDate:string;dates:string[];subject:string;changedSlotIds:string[];currentRequestId:string|null;complete:true};slots:Weekly[];sessions:Session[];occupancies:(Effective|Blocker)[];makeups:Makeup[]};
export type SchedulePush = PresetInput | OperatingInput;
export type EngineCode = "engine_input_invalid"|"engine_scope_incomplete"|"engine_capacity"|"engine_catalog_invalid"|"engine_mode_unsupported"|"engine_clock_invalid";
export class ScheduleEngineError extends Error {
  readonly code:EngineCode;
  constructor(code:EngineCode) { super(code); this.name="ScheduleEngineError"; this.code=code; }
}
export function fail(code:EngineCode): never { throw new ScheduleEngineError(code); }
export function requireInput(check:unknown, code:EngineCode="engine_input_invalid"): asserts check { if (!check) fail(code); }
