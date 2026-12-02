export function buildLegacyMakeupApprovalPlan(
  rawPlan: Record<string, unknown>, request: Record<string, unknown>,
  resources?: { teacher?: Record<string, unknown> | null; classrooms?: Array<Record<string, unknown>>; pendingRequestUpdatedAt?: string; legacyBinding?: import('./makeup-legacy-pair.js').MakeupLegacyBinding | null },
): Record<string, unknown>;
