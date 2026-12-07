import type {
  DeletePlanItemCommand, PlanCommand, PlanItem, PlanMutationResult, PlanRevision, PlanSnapshot,
  SavePlanItemCommand, BatchPlanItemsCommand, BatchSaveResult, TimetableOperatingReference, TimetablePlanRpcContract, TransferCommitCommand, TransferPreview,
  TransferRequest, TransferResult, PlanList, ShareCandidate, ScienceSubjectArea, TimetableImportSource, TimetableImportSources, TimetableImportPreview, TimetableImportCommand,
} from './timetable-plan-contract.ts';

type RpcName = keyof TimetablePlanRpcContract | 'preview_timetable_plan_transfer_v1' | 'commit_timetable_plan_transfer_v1';
type RpcQuery = PromiseLike<{ data: unknown; error: unknown }> & { abortSignal: (signal: AbortSignal) => RpcQuery; retry: (enabled: false) => RpcQuery };
export type TimetableRpcClient = { rpc: (name: RpcName, args: Record<string, unknown>) => RpcQuery };
export type RequestOptions = { signal?: AbortSignal };
const invalid = () => new Error('timetable_plan_response_invalid');
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const string = (value: unknown): value is string => typeof value === 'string';
const integer = (value: unknown): value is number => Number.isSafeInteger(value);
const nullableString = (value: unknown) => value === null || string(value);
const nullableNumber = (value: unknown) => value === null || (typeof value === 'number' && Number.isFinite(value));
const nullableInteger = (value: unknown) => value === null || integer(value);
const sameJson = (left: unknown, right: unknown): boolean => {
  if (left === right) return true;
  if (Array.isArray(left) || Array.isArray(right)) return Array.isArray(left) && Array.isArray(right)
    && left.length === right.length && left.every((entry, index) => sameJson(entry, right[index]));
  if (!record(left) || !record(right)) return false;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every(key => Object.prototype.hasOwnProperty.call(right, key) && sameJson(left[key], right[key]));
};
// UUID table columns serialize canonically. Reject alternate spellings before
// submitting so a successful commit cannot become an unmatchable receipt/queue.
function requireCanonicalBatchIdentities(command: BatchPlanItemsCommand): void {
  const canonical = (value: unknown) => {
    if (value === null) return;
    if (typeof value !== 'string') throw { code: '22023', message: 'timetable_invalid' };
    const compact = value.replace(/^\{(.*)\}$/, '$1').replace(/-/g, '');
    if (!/^[a-f0-9]{32}$/i.test(compact)) return; // Existing server validation owns invalid identifiers.
    const uuid = compact.toLowerCase().replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
    if (value !== uuid) throw { code: '22023', message: 'timetable_invalid' };
  };
  canonical(command.planId);
  for (const edit of command.edits) {
    if (edit.operation === 'delete') { canonical(edit.itemId); continue; }
    for (const value of [edit.item.id, edit.item.planId, edit.item.defaultTeacherId, edit.item.defaultClassroomId]) canonical(value);
    for (const slot of edit.slots) for (const value of [slot.id, slot.itemId, slot.planId, slot.teacherId, slot.classroomId, slot.sourceSlotId]) canonical(value);
  }
}
const pendingSlot = (value: unknown) => record(value) && string(value.id) && string(value.sourceText)
  && ['missing_resource', 'conflict', 'invalid_time'].includes(String(value.reason))
  && nullableInteger(value.weekday) && nullableInteger(value.startMinute) && nullableInteger(value.endMinute)
  && nullableString(value.teacherId) && nullableString(value.classroomId);
const planItem = (value: unknown): value is PlanItem => record(value) && string(value.id) && string(value.planId)
  && integer(value.revision) && string(value.name) && string(value.subject)
  && nullableString(value.subjectAreaKey) && string(value.grade) && nullableNumber(value.capacity)
  && nullableNumber(value.tuition) && nullableString(value.defaultTeacherId)
  && nullableString(value.defaultClassroomId) && nullableInteger(value.durationMinutes)
  && nullableString(value.sourceClassId) && (value.state === 'draft' || value.state === 'applied')
  && nullableString(value.appliedClassId) && nullableString(value.appliedTransferId)
  && nullableString(value.appliedAt) && Array.isArray(value.pendingSlots)
  && value.pendingSlots.every(pendingSlot);
const planSlot = (value: unknown) => record(value) && string(value.id) && string(value.itemId)
  && string(value.planId) && integer(value.weekday) && integer(value.startMinute)
  && integer(value.endMinute) && string(value.teacherId) && string(value.classroomId);
const dateKey = (value: unknown) => string(value) && /^\d{4}-\d{2}-\d{2}$/.test(value);
const planMetadata = (value: unknown) => record(value) && string(value.id) && string(value.name)
  && (value.state === 'draft' || value.state === 'archived') && integer(value.metaRevision)
  && integer(value.changeSequence) && nullableString(value.targetStartDate)
  && nullableString(value.targetEndDate) && (value.targetStartDate === null) === (value.targetEndDate === null);
const shadowSlot = (value: unknown) => record(value) && string(value.id) && string(value.classId)
  && nullableString(value.sourceSlotId) && integer(value.weekday) && integer(value.startMinute)
  && integer(value.endMinute) && string(value.teacherId) && nullableString(value.classroomId)
  && integer(value.classRevision);
const shadowClass = (value: unknown) => record(value) && string(value.id) && string(value.name)
  && nullableString(value.subject) && nullableString(value.grade) && (value.status === '수강' || value.status === '개강 준비')
  && integer(value.revision);
const resourceOption = (value: unknown) => record(value) && string(value.id) && string(value.name)
  && typeof value.isVisible === 'boolean' && Array.isArray(value.subjects)
  && value.subjects.every(string) && (value.isMissing === undefined || typeof value.isMissing === 'boolean');
const occupancyBlocker = (value: unknown) => record(value) && string(value.classId)
  && string(value.label) && (value.scope === 'all' || value.scope === 'resource')
  && nullableString(value.resourceId) && ['unresolved_time', 'unresolved_resource', 'incomplete_read'].includes(String(value.reason))
  && (value.weekday == null || (integer(value.weekday) && Number(value.weekday) >= 0 && Number(value.weekday) <= 6))
  && (value.startMinute == null || (integer(value.startMinute) && value.startMinute >= 0 && value.startMinute < 1440))
  && (value.endMinute == null || (integer(value.endMinute) && value.endMinute >= 0 && value.endMinute <= 1440))
  // A missing bound reserves the whole known day in the server and client conflict checks.
  && (value.startMinute == null || value.endMinute == null || Number(value.startMinute) < Number(value.endMinute))
  && (value.teacherId === undefined || nullableString(value.teacherId))
  && (value.classroomId === undefined || nullableString(value.classroomId));
const datedSession = (value: unknown) => record(value) && string(value.id) && string(value.classId)
  && (value.inheritedWeeklySlotId === undefined || string(value.inheritedWeeklySlotId))
  && nullableString(value.sourceSlotId) && dateKey(value.date)
  && ['active', 'exception', 'makeup', 'skipped', 'tbd'].includes(String(value.state))
  && (value.startMinute === null || integer(value.startMinute))
  && (value.endMinute === null || integer(value.endMinute))
  && nullableString(value.teacherId) && nullableString(value.classroomId) && integer(value.revision);
export function requireTimetableOperatingReference(value: unknown): TimetableOperatingReference {
  if (!record(value) || (value.occupancyValidationVersion !== undefined && value.occupancyValidationVersion !== 2)
    || !dateKey(value.asOfDate) || !Array.isArray(value.shadowSlots)
    || !value.shadowSlots.every(shadowSlot) || !Array.isArray(value.shadowClasses)
    || !value.shadowClasses.every(shadowClass) || !record(value.catalogs)
    || !Array.isArray(value.catalogs.teachers) || !value.catalogs.teachers.every(resourceOption)
    || !Array.isArray(value.catalogs.classrooms) || !value.catalogs.classrooms.every(resourceOption)
    || !Array.isArray(value.unresolvedOccupancies) || !value.unresolvedOccupancies.every(occupancyBlocker)
    || !string(value.shadowFingerprint) || !Array.isArray(value.datedSessions)
    || !value.datedSessions.every(datedSession) || !Array.isArray(value.datedUnresolvedOccupancies)
    || !value.datedUnresolvedOccupancies.every((entry: unknown) => record(entry)
      && occupancyBlocker(entry) && (entry.date === null || dateKey(entry.date)))
    || !string(value.datedFingerprint) || typeof value.datedComplete !== 'boolean'
    || typeof value.complete !== 'boolean') throw invalid();
  return value as TimetableOperatingReference;
}

function requireSnapshot(value: unknown): PlanSnapshot {
  requireTimetableOperatingReference(value);
  if (!record(value) || !planMetadata(value.plan) || !Array.isArray(value.items)
    || !value.items.every(planItem) || !Array.isArray(value.slots) || !value.slots.every(planSlot)
    || !Array.isArray(value.appliedSnapshots) || !value.appliedSnapshots.every((entry: unknown) => record(entry)
      && string(entry.itemId) && Array.isArray(entry.slots) && entry.slots.every(planSlot))
    || value.items.some((item: unknown) => record(item) && item.planId !== (value.plan as Record<string, unknown>).id)
    || value.slots.some((slot: unknown) => record(slot) && slot.planId !== (value.plan as Record<string, unknown>).id)
    || !Array.isArray(value.members) || !record(value.permissions)
    || typeof value.permissions.canEdit !== 'boolean' || typeof value.permissions.canManage !== 'boolean'
    || typeof value.permissions.canTransfer !== 'boolean' || !record(value.capacity)
    || !integer(value.capacity.itemCount) || !integer(value.capacity.slotCount)
    || value.capacity.maxItems !== 500 || value.capacity.maxSlots !== 2000
    || typeof value.capacity.exceeded !== 'boolean') throw invalid();
  return value as PlanSnapshot;
}
function requireRevision(value: unknown): PlanRevision {
  if (!record(value) || !string(value.planId) || !integer(value.metaRevision)
    || !integer(value.changeSequence) || !string(value.shadowFingerprint)
    || typeof value.complete !== 'boolean') throw invalid();
  return value as PlanRevision;
}
function requireMutation(value: unknown): PlanMutationResult {
  if (!record(value) || !string(value.planId) || !integer(value.metaRevision)
    || !integer(value.changeSequence) || !string(value.shadowFingerprint)
    || !Array.isArray(value.slots) || !value.slots.every(planSlot)
    || !Array.isArray(value.removedItemIds) || !value.removedItemIds.every(string)
    || !(value.item === null || (planItem(value.item) && value.item.planId === value.planId))) throw invalid();
  return value as PlanMutationResult;
}
/** Partial or mismatched receipts cannot authorize abandoning an immutable batch. */
export function requireTimetableBatchResult(value: unknown, command: BatchPlanItemsCommand): BatchSaveResult {
  if (!record(value) || value.planId !== command.planId || value.requestKey !== command.requestKey
    || !command.requestKey.trim() || command.requestKey.length > 200
    || value.committedMetaRevision !== command.expectedMetaRevision
    || value.committedChangeSequence !== command.expectedChangeSequence + 1
    || !integer(value.committedMetaRevision) || !integer(value.committedChangeSequence)
    || value.committedMetaRevision < 0 || command.expectedChangeSequence < 0
    || !Array.isArray(value.acknowledgements) || value.acknowledgements.length !== command.edits.length
    || !command.edits.length || command.edits.length > 500) throw invalid();
  const snapshot = requireSnapshot(value.snapshot);
  if (snapshot.plan.id !== command.planId || snapshot.plan.state !== 'draft'
    || snapshot.plan.metaRevision !== value.committedMetaRevision
    || snapshot.plan.changeSequence !== value.committedChangeSequence
    || snapshot.shadowFingerprint !== command.expectedShadowFingerprint) throw invalid();
  const items = new Map(snapshot.items.map(item => [item.id, item]));
  const allSlots = [...snapshot.slots, ...snapshot.appliedSnapshots.flatMap(entry => entry.slots)];
  if (items.size !== snapshot.items.length || new Set(allSlots.map(slot => slot.id)).size !== allSlots.length
    || snapshot.slots.some(slot => items.get(slot.itemId)?.state !== 'draft')
    || new Set(snapshot.appliedSnapshots.map(entry => entry.itemId)).size !== snapshot.appliedSnapshots.length
    || snapshot.appliedSnapshots.some(entry => items.get(entry.itemId)?.state !== 'applied'
      || entry.slots.some(slot => slot.itemId !== entry.itemId || slot.planId !== command.planId))
    || snapshot.items.some(item => item.state === 'applied' && !snapshot.appliedSnapshots.some(entry => entry.itemId === item.id))
    || snapshot.capacity.itemCount !== items.size || snapshot.capacity.slotCount !== allSlots.length
    || items.size > 500 || allSlots.length > 2000 || snapshot.capacity.exceeded) throw invalid();
  const acknowledgements = new Map<string, Record<string, unknown>>();
  for (const ack of value.acknowledgements) {
    if (!record(ack) || !string(ack.itemId) || acknowledgements.has(ack.itemId)) throw invalid();
    acknowledgements.set(ack.itemId, ack);
  }
  const targets = new Set<string>();
  const occupancyKeys = ['id', 'itemId', 'planId', 'weekday', 'startMinute', 'endMinute', 'teacherId', 'classroomId', 'sourceSlotId'] as const;
  for (const edit of command.edits) {
    const id = edit.operation === 'save' ? edit.item.id : edit.itemId;
    const ack = acknowledgements.get(id);
    if (targets.has(id) || !ack || ack.operation !== edit.operation) throw invalid();
    targets.add(id);
    if (edit.operation === 'delete') {
      if (ack.itemRevision !== null || items.has(id) || allSlots.some(slot => slot.itemId === id)) throw invalid();
      continue;
    }
    const item = items.get(id), slots = snapshot.slots.filter(slot => slot.itemId === id);
    const nextRevision = edit.expectedItemRevision === null ? 1 : edit.expectedItemRevision + 1;
    if (!integer(nextRevision) || nextRevision < 1 || !item || item.state !== 'draft' || ack.itemRevision !== nextRevision || item.revision !== nextRevision
      || slots.length !== edit.slots.length || new Set(edit.slots.map(slot => slot.id)).size !== edit.slots.length
      || Object.entries(edit.item).some(([key, expected]) => !sameJson(item[key as keyof PlanItem], expected))
      || edit.slots.some(expected => !slots.some(slot => occupancyKeys.every(key => slot[key] === expected[key])))) throw invalid();
  }
  return value as BatchSaveResult;
}
function requirePreview(value: unknown, request: TransferRequest): TransferPreview {
  const issue = (entry: unknown) => record(entry) && string(entry.sourceId) && request.itemIds.includes(entry.sourceId)
    && string(entry.code) && string(entry.label) && Array.isArray(entry.relatedIds) && entry.relatedIds.every(string);
  if (!record(value) || !string(value.fingerprint) || !string(value.shadowFingerprint)
    || !record(value.request)
    || !Array.isArray(value.mappings) || !value.mappings.every(entry => record(entry)
      && string(entry.sourceId) && request.itemIds.includes(entry.sourceId)
      && entry.action === (request.target.kind === 'operational' ? request.target.status === '개강 준비' ? 'create_preparing_class' : 'create_active_class' : 'create_plan_item'))
    || value.mappings.length !== request.itemIds.length
    || new Set(value.mappings.map(entry => (entry as { sourceId: string }).sourceId)).size !== request.itemIds.length
    || !Array.isArray(value.blockers) || !value.blockers.every(issue)
    || (value.warnings !== undefined && (!Array.isArray(value.warnings) || !value.warnings.every(issue)))) throw invalid();
  const echoed = value.request as TransferRequest;
  if (echoed.source?.kind !== 'plan' || echoed.source.planId !== request.source.planId
    || echoed.target?.kind !== request.target.kind
    || (request.target.kind === 'plan' && (echoed.target.kind !== 'plan' || echoed.target.planId !== request.target.planId))
    || echoed.mode !== request.mode || echoed.onConflict !== request.onConflict
    || !Array.isArray(echoed.itemIds) || echoed.itemIds.length !== request.itemIds.length
    || echoed.itemIds.some((id, index) => id !== request.itemIds[index])) throw invalid();
  return value as TransferPreview;
}
/** Validate a full source snapshot or a complete delta before either service or controller accepts it. */
export function requireTimetableTransferResult(value: unknown, sourcePlanId: string): TransferResult {
  if (!record(value) || !string(value.transferId) || !string(value.shadowFingerprint)
    || !Array.isArray(value.mappings) || !value.mappings.every((mapping: unknown) => record(mapping)
      && string(mapping.sourceId) && string(mapping.targetId) && nullableString(mapping.targetClassId))
    || !Array.isArray(value.appliedItems)
    || !value.appliedItems.every((item: unknown) => planItem(item) && item.planId === sourcePlanId
      && item.state === 'applied' && item.appliedTransferId === value.transferId
      && string(item.appliedAt) && !Number.isNaN(Date.parse(item.appliedAt)))
    || new Set(value.appliedItems.map((item: PlanItem) => item.id)).size !== value.appliedItems.length
    || !Array.isArray(value.removedItemIds)
    || !value.removedItemIds.every(string)
    || value.removedItemIds.some((id: string) => (value.appliedItems as PlanItem[]).some((item) => item.id === id))
    || !Array.isArray(value.addedShadowSlots)
    || !value.addedShadowSlots.every(shadowSlot) || !Array.isArray(value.createdItems)
    || !value.createdItems.every(planItem) || !Array.isArray(value.createdSlots)
    || !value.createdSlots.every(planSlot)) throw invalid();
  let authoritative: TimetableOperatingReference;
  if (value.snapshot !== undefined) {
    const snapshot = requireSnapshot(value.snapshot);
    if (snapshot.plan.id !== sourcePlanId || snapshot.shadowFingerprint !== value.shadowFingerprint) throw invalid();
    authoritative = snapshot;
  } else {
    if (!planMetadata(value.sourcePlan) || !record(value.sourcePlan)
      || value.sourcePlan.id !== sourcePlanId || !Array.isArray(value.addedShadowClasses)
      || !value.addedShadowClasses.every(shadowClass)) throw invalid();
    authoritative = requireTimetableOperatingReference(value.operatingReference);
    if (authoritative.shadowFingerprint !== value.shadowFingerprint) throw invalid();
    for (const label of value.addedShadowClasses) {
      if (!record(label) || !authoritative.shadowClasses.some((actual) => actual.id === label.id
        && actual.name === label.name && actual.revision === label.revision)) throw invalid();
    }
  }
  for (const slot of value.addedShadowSlots) {
    if (!record(slot) || !authoritative.shadowSlots.some((actual) => actual.id === slot.id
      && actual.classId === slot.classId && actual.classRevision === slot.classRevision)
      || !authoritative.shadowClasses.some((label) => label.id === slot.classId)) throw invalid();
  }
  return value as TransferResult;
}

/** RPC arguments and responses are the canonical timetable contract; actorScope partitions client state only. */
export function createTimetablePlanService({ client, actorScope }: { client: TimetableRpcClient; actorScope: string }) {
  if (!client || typeof client.rpc !== 'function' || !actorScope.trim()) throw new Error('timetable_plan_scope_missing');
  async function invoke(name: RpcName, args: Record<string, unknown>, options: RequestOptions = {}): Promise<unknown> {
    const signal = options.signal
      ? AbortSignal.any([options.signal, AbortSignal.timeout(8_000)])
      : AbortSignal.timeout(8_000);
    const execute = () => {
      switch (name) {
        case 'list_timetable_import_sources_v1':
          return client.rpc('list_timetable_import_sources_v1', args).abortSignal(signal).retry(false);
        case 'preview_timetable_plan_import_v1':
          return client.rpc('preview_timetable_plan_import_v1', args).abortSignal(signal).retry(false);
        case 'commit_timetable_plan_import_v1':
          return client.rpc('commit_timetable_plan_import_v1', args).abortSignal(signal).retry(false);
        case 'list_timetable_plans_v1':
          return client.rpc('list_timetable_plans_v1', { p_archived: args.p_archived, p_page: args.p_page, p_page_size: 30 }).abortSignal(signal).retry(false);
        case 'list_active_science_subject_areas_v1':
          return client.rpc('list_active_science_subject_areas_v1', args).abortSignal(signal).retry(false);
        case 'list_timetable_share_candidates_v1':
          return client.rpc('list_timetable_share_candidates_v1', args).abortSignal(signal).retry(false);
        case 'get_timetable_plan_v1':
          return client.rpc('get_timetable_plan_v1', args).abortSignal(signal).retry(false);
        case 'get_timetable_plan_revision_v1':
          return client.rpc('get_timetable_plan_revision_v1', args).abortSignal(signal).retry(false);
        case 'mutate_timetable_plan_item_v1':
          return client.rpc('mutate_timetable_plan_item_v1', args).abortSignal(signal).retry(false);
        case 'mutate_timetable_plan_v1':
          return client.rpc('mutate_timetable_plan_v1', args).abortSignal(signal).retry(false);
        case 'preview_timetable_plan_transfer_v1':
          return client.rpc('preview_timetable_plan_transfer_v1', args).abortSignal(signal).retry(false);
        case 'commit_timetable_plan_transfer_v1':
          return client.rpc('commit_timetable_plan_transfer_v1', args).abortSignal(signal).retry(false);
        default: throw new Error('timetable_plan_rpc_unknown');
      }
    };
    const { data, error } = await execute();
    if (error) throw error;
    if (options.signal?.aborted) throw options.signal.reason ?? new DOMException('Aborted', 'AbortError');
    return data;
  }
  return {
    actorScope,
    importSources: async (options?: RequestOptions) => {
      const result = await invoke('list_timetable_import_sources_v1', {}, options);
      if (!record(result) || !Array.isArray(result.preparationClasses) || !Array.isArray(result.legacyCandidates)
        || !result.preparationClasses.every(x => record(x) && string(x.id) && string(x.name))
        || !result.legacyCandidates.every(x => record(x) && string(x.key) && integer(x.entryCount) && ['ready', 'invalid'].includes(String(x.parseStatus)))) throw invalid();
      return result as TimetableImportSources;
    },
    previewImport: async (source: TimetableImportSource, options?: RequestOptions) => {
      const result = await invoke('preview_timetable_plan_import_v1', { p_source: source }, options);
      if (!record(result) || !record(result.source) || result.source.kind !== source.kind
        || (source.kind === 'legacy' ? result.source.key !== source.key : JSON.stringify(result.source.classIds) !== JSON.stringify(source.classIds))
        || !string(result.sourceFingerprint) || !result.sourceFingerprint || !Array.isArray(result.entries)
        || !result.entries.every(x => record(x) && string(x.name) && string(x.subject) && Array.isArray(x.scheduleLines))) throw invalid();
      return result as TimetableImportPreview;
    },
    commitImport: async (command: TimetableImportCommand, options?: RequestOptions) => {
      const result = await invoke('commit_timetable_plan_import_v1', { p_command: command }, options);
      if (!record(result) || !planMetadata(result.plan)) throw invalid();
      return result as { plan: PlanSnapshot['plan'] };
    },
    listPlans: async (archived = false, page = 1, options?: RequestOptions) => {
      const result = await invoke('list_timetable_plans_v1', { p_archived: archived, p_page: page, p_page_size: 30 }, options);
      if (!record(result) || !Array.isArray(result.plans) || !result.plans.every(planMetadata)
        || !integer(result.total) || typeof result.canManage !== 'boolean') throw invalid();
      return result as PlanList;
    },
    listScienceSubjectAreas: async (options?: RequestOptions): Promise<ScienceSubjectArea[]> => {
      const result = await invoke('list_active_science_subject_areas_v1', {}, options);
      if (!Array.isArray(result) || !result.every(row => record(row) && row.subject === '과학'
        && string(row.area_key) && !!row.area_key && string(row.label) && integer(row.sort_order) && row.is_active === true)) throw invalid();
      return result.map(row => ({ key: row.area_key, label: row.label }));
    },
    shareCandidates: async (options?: RequestOptions) => {
      const result = await invoke('list_timetable_share_candidates_v1', {}, options);
      if (!Array.isArray(result) || !result.every(row => record(row) && string(row.userId) && string(row.name) && row.role === 'teacher')) throw invalid();
      return result as ShareCandidate[];
    },
    readPlan: async (planId: string, options?: RequestOptions) => requireSnapshot(await invoke('get_timetable_plan_v1', { p_plan_id: planId }, options)),
    readRevision: async (planId: string, options?: RequestOptions) => requireRevision(await invoke('get_timetable_plan_revision_v1', { p_plan_id: planId }, options)),
    saveItem: async (command: SavePlanItemCommand | DeletePlanItemCommand, options?: RequestOptions) =>
      requireMutation(await invoke('mutate_timetable_plan_item_v1', { p_command: command }, options)),
    saveBatch: async (command: BatchPlanItemsCommand, options?: RequestOptions) => {
      requireCanonicalBatchIdentities(command);
      return requireTimetableBatchResult(await invoke('mutate_timetable_plan_item_v1', { p_command: command }, options), command);
    },
    mutatePlan: async (command: PlanCommand, options?: RequestOptions) => {
      const result = await invoke('mutate_timetable_plan_v1', { p_command: command }, options);
      if (!record(result) || !planMetadata(result.plan)) throw invalid();
      return result as { plan: PlanSnapshot['plan'] };
    },
    previewTransfer: async (request: TransferRequest, options?: RequestOptions) =>
      requirePreview(await invoke('preview_timetable_plan_transfer_v1', { p_request: request }, options), request),
    commitTransfer: async (command: TransferCommitCommand, options?: RequestOptions) =>
      requireTimetableTransferResult(await invoke('commit_timetable_plan_transfer_v1', { p_command: command }, options), command.request.source.planId),
  };
}
export type TimetablePlanService = ReturnType<typeof createTimetablePlanService>;

type SignalPayload = { new?: unknown };
type SignalChannel = {
  on: (type: 'postgres_changes', filter: { event: 'INSERT' | 'UPDATE'; schema: 'public'; table: 'timetable_invalidation_signals'; filter: string },
    callback: (payload: SignalPayload) => void) => SignalChannel;
  subscribe: () => unknown;
};
export type TimetableSignalClient = {
  channel: (name: string) => SignalChannel;
  removeChannel: (channel: SignalChannel) => unknown;
};
export type TimetableWatchEnvironment = {
  document: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>;
  window: Pick<Window, 'addEventListener' | 'removeEventListener' | 'setInterval' | 'clearInterval'>;
};
/** Signal rows carry only an ID/sequence; all timetable contents come from authorized RPC reads. */
export function watchTimetablePlan({ client, actorScope, planId, onInvalidate, onPoll, onResume, environment }: {
  client: TimetableSignalClient; actorScope: string; planId: string;
  onInvalidate: () => void; onPoll: () => void; onResume?: () => void; environment: TimetableWatchEnvironment;
}): () => void {
  const channel = client.channel(`timetable-signals:${actorScope}:${planId}`);
  const onSignal = (payload: SignalPayload) => {
    const row = payload.new;
    if (!record(row) || !integer(row.change_sequence)) return;
    if (row.id === planId) onInvalidate();
    // Catalog changes share the operating signal. Check the catalog/revision
    // token before loading the full preset; unrelated classes do not refresh it.
    else if (row.id === 'operating') onPoll();
  };
  for (const event of ['INSERT', 'UPDATE'] as const) {
    channel.on('postgres_changes', { event, schema: 'public', table: 'timetable_invalidation_signals', filter: `id=eq.${planId}` }, onSignal);
    channel.on('postgres_changes', { event, schema: 'public', table: 'timetable_invalidation_signals', filter: 'id=eq.operating' }, onSignal);
  }
  channel.subscribe();
  const visible = () => environment.document.visibilityState === 'visible';
  const poll = () => { if (visible()) onPoll(); };
  const resume = () => { if (visible()) (onResume ?? onInvalidate)(); };
  const timer = environment.window.setInterval(poll, 20_000);
  environment.document.addEventListener('visibilitychange', resume);
  environment.window.addEventListener('focus', resume);
  return () => {
    environment.window.clearInterval(timer);
    environment.document.removeEventListener('visibilitychange', resume);
    environment.window.removeEventListener('focus', resume);
    void client.removeChannel(channel);
  };
}
