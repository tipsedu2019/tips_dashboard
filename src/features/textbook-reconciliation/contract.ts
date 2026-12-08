export const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const monthPattern = /^20[0-9]{2}-(?:0[1-9]|1[0-2])$/;
const uidPattern = /^[a-zA-Z0-9_-]{1,64}$/;
export const maxLookupBatch = 100;
export const maxRequestStudents = 1500;

export type Identifier = { studentId: string; makeeduStudentNo: string | null; ambiguous: boolean };
export type LinkRequest = { version: 1; chargeMonth: string; studentIds: string[] };

export function parseIdentifiers(input: unknown, maximum: number): string[] | null {
  if (!Array.isArray(input) || input.length < 1 || input.length > maximum ||
      !input.every(id => typeof id === "string" && idPattern.test(id)) || new Set(input).size !== input.length) return null;
  return input as string[];
}

export function parseLinkRequest(input: unknown): LinkRequest | null {
  if (!input || typeof input !== "object") return null;
  const data = input as Record<string, unknown>;
  if (Object.keys(data).length !== 3 || data.version !== 1 ||
    typeof data.chargeMonth !== "string" || !monthPattern.test(data.chargeMonth)) return null;
  const studentIds = parseIdentifiers(data.studentIds, maxRequestStudents);
  return studentIds ? {version: 1, chargeMonth: data.chargeMonth, studentIds} : null;
}

export function normalizeStoredNumber(value: unknown): string | null {
  // Preserve leading zeros and original case. Never guess a questionable format.
  return typeof value === "string" && uidPattern.test(value) ? value : null;
}
