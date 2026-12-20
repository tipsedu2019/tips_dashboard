type Row = Record<string, unknown>;
type Range = { dateFrom: string; dateTo: string };

const knownStates = new Set(["active", "makeup", "exception", "skipped", "tbd"]);
const countedStates = new Set(["active", "makeup"]);
const text = (value: unknown) => typeof value === "string" ? value : "";
const compare = (left: string, right: string) => left < right ? -1 : left > right ? 1 : 0;

function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

// These are navigation hints, not totals or stored billing ownership. A legacy
// period can cross calendar months; a normalized read always covers one month.
export function normalizedLessonMonths(periods: Row[], requestedMonth: string, loadedMonth: string | null) {
  const months = new Set<string>();
  const add = (month: string) => { if (validDate(`${month}-01`)) months.add(month); };
  add(requestedMonth);
  if (loadedMonth) add(loadedMonth);
  for (const period of periods) {
    const start = text(period.startDate), end = text(period.endDate);
    if (!validDate(start) || !validDate(end) || start > end) continue;
    const cursor = new Date(`${start.slice(0, 7)}-01T00:00:00Z`);
    const last = new Date(`${end}T00:00:00Z`).getTime();
    while (cursor.getTime() <= last) {
      add(cursor.toISOString().slice(0, 7));
      cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    }
  }
  return [...months].sort().map(month => {
    const end = new Date(`${month}-01T00:00:00Z`);
    end.setUTCMonth(end.getUTCMonth() + 1);
    end.setUTCDate(0);
    return { id: `read-month-${month}`, month, startDate: `${month}-01`, endDate: end.toISOString().slice(0, 10) };
  });
}

// Normalized lessons have stable UUIDs, not stored ordinals. By default only
// complete calendar months receive ordinals; callers displaying an explicit
// cross-month billing cycle may opt in via allowCustomPeriodRange.
// Never feed these numbers back into a schedule, booking, or content payload.
export function normalizedLessonDisplayOrdinals(
  sessions: Row[],
  range: Range | null,
  options?: { allowCustomPeriodRange?: boolean },
) {
  const ordinals = new Map<string, number | null>();
  for (const row of sessions) if (text(row.id)) ordinals.set(text(row.id), null);
  if (!range || !validDate(range.dateFrom) || !validDate(range.dateTo) || range.dateFrom > range.dateTo) return ordinals;
  if (options?.allowCustomPeriodRange) {
    const startMs = new Date(`${range.dateFrom}T00:00:00Z`).getTime();
    const endMs = new Date(`${range.dateTo}T00:00:00Z`).getTime();
    if ((endMs - startMs) / 86_400_000 > 366) return ordinals;
  } else {
    if (range.dateFrom.slice(0, 7) !== range.dateTo.slice(0, 7) || !range.dateFrom.endsWith("-01")) return ordinals;
    const end = new Date(`${range.dateTo}T00:00:00Z`);
    end.setUTCDate(end.getUTCDate() + 1);
    if (!end.toISOString().slice(0, 10).endsWith("-01")) return ordinals;
  }

  const ids = new Set<string>(), keys = new Set<string>();
  const rows = [];
  for (const row of sessions) {
    const id = text(row.id), key = text(row.sessionKey) || id;
    const date = text(row.date), state = text(row.scheduleState), time = text(row.startTime);
    if (!id || !key || ids.has(id) || keys.has(key) || !validDate(date)
      || date < range.dateFrom || date > range.dateTo || !knownStates.has(state)
      || (time && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time))) return ordinals;
    ids.add(id); keys.add(key);
    rows.push({ id, key, date, state, time: time || "99:99" });
  }
  rows.sort((a, b) => compare(a.date, b.date) || compare(a.time, b.time) || compare(a.key, b.key));
  let number = 0;
  for (const row of rows) ordinals.set(row.id, countedStates.has(row.state) ? ++number : null);
  return ordinals;
}

export function periodOwnedMonthKey(period: Row): string {
  const explicitId = text(period.id);
  const idMatch = explicitId.match(/^period:([1-9]\d{3}-(0[1-9]|1[0-2]))$/);
  if (idMatch) return idMatch[1];
  const start = text(period.startDate || period.start_date), end = text(period.endDate || period.end_date);
  if (!validDate(start) || !validDate(end) || start > end) return "";
  const labelMatch = text(period.label).match(/^([1-9]|1[0-2])\s*월$/);
  const monthNum = Number(period.month || (labelMatch ? labelMatch[1] : 0));
  if (!Number.isInteger(monthNum) || monthNum < 1 || monthNum > 12) return "";
  let billingYear = end.slice(0, 4);
  if (start.slice(0, 4) !== end.slice(0, 4)) {
    const year = Number(start.slice(0, 4)) + (monthNum < Number(start.slice(5, 7)) ? 1 : 0);
    const occurrence = `${year}-${String(monthNum).padStart(2, "0")}`;
    if (occurrence >= start.slice(0, 7) && occurrence <= end.slice(0, 7)) billingYear = String(year);
  }
  return `${billingYear}-${String(monthNum).padStart(2, "0")}`;
}

export function resolveNormalizedMonthRange(
  monthKey: string,
  savedPeriods: Row[],
  customRanges?: Record<string, { startDate: string; endDate: string }>,
): { dateFrom: string; dateTo: string; isCustomRange: boolean; periodId?: string } | null {
  if (!/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(monthKey) || !validDate(`${monthKey}-01`)) return null;
  const end = new Date(`${monthKey}-01T00:00:00Z`);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  const calStart = `${monthKey}-01`;
  const calEnd = end.toISOString().slice(0, 10);

  const isWithinDayBudget = (dateFrom: string, dateTo: string) => {
    if (!validDate(dateFrom) || !validDate(dateTo) || dateFrom > dateTo) return false;
    return (new Date(`${dateTo}T00:00:00Z`).getTime() - new Date(`${dateFrom}T00:00:00Z`).getTime()) / 86_400_000 <= 366;
  };

  const custom = customRanges?.[monthKey];
  if (custom && isWithinDayBudget(custom.startDate, custom.endDate)) {
    return {
      dateFrom: custom.startDate,
      dateTo: custom.endDate,
      isCustomRange: custom.startDate !== calStart || custom.endDate !== calEnd,
    };
  }

  const matched = savedPeriods.find((period) => {
    const id = text(period.id);
    if (id === `period:${monthKey}`) return true;
    return periodOwnedMonthKey(period) === monthKey;
  });
  if (matched) {
    const startDate = text(matched.startDate || matched.start_date), endDate = text(matched.endDate || matched.end_date);
    if (isWithinDayBudget(startDate, endDate)) {
      const periodId = text(matched.id);
      return {
        dateFrom: startDate,
        dateTo: endDate,
        isCustomRange: startDate !== calStart || endDate !== calEnd,
        ...(periodId ? { periodId } : {}),
      };
    }
  }

  return { dateFrom: calStart, dateTo: calEnd, isCustomRange: false };
}
