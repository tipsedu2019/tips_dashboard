type Period = Record<string, unknown>;
type Plan = Record<string, unknown>;
const periodsOf = (plan: Plan): Period[] => Array.isArray(plan.billingPeriods) ? plan.billingPeriods : [];
const dateKey = (value: unknown) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return '';
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value ? value : '';
};

export function legacyLessonMonthRange(monthKey: string) {
  if (!/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(monthKey)) return null;
  const [year, month] = monthKey.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { startDate: `${monthKey}-01`, endDate: `${monthKey}-${lastDay}`, month, label: `${month}월` };
}

export function legacyAddedMonthBounds(monthKey: string) {
  const range = legacyLessonMonthRange(monthKey);
  if (!range) return null;
  const [year, month] = monthKey.split('-').map(Number);
  const prevYear = month === 1 ? year - 1 : year;
  const prevMonth = month === 1 ? 12 : month - 1;
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextLastDay = new Date(Date.UTC(nextYear, nextMonth, 0)).getUTCDate();
  return {
    monthStart: range.startDate,
    monthEnd: range.endDate,
    prevMonthStart: `${String(prevYear).padStart(4, '0')}-${String(prevMonth).padStart(2, '0')}-01`,
    nextMonthEnd: `${String(nextYear).padStart(4, '0')}-${String(nextMonth).padStart(2, '0')}-${String(nextLastDay).padStart(2, '0')}`,
    month: range.month,
    label: range.label,
  };
}

export function suggestedLegacyLessonMonth(plan: Plan, today: string) {
  const anchors = periodsOf(plan).flatMap(period => [dateKey(period.startDate), dateKey(period.endDate)])
    .filter(Boolean).sort();
  if (!anchors.length) return today.slice(0, 7);
  const last = anchors[anchors.length - 1];
  const [year, month] = last.slice(0, 7).split('-').map(Number);
  return `${year + (month === 12 ? 1 : 0)}-${String(month === 12 ? 1 : month + 1).padStart(2, '0')}`;
}

function periodBillingYear(period: Period) {
  const start = dateKey(period.startDate), end = dateKey(period.endDate);
  // A billing cycle can begin in the preceding month. Keep its authored
  // billing month as well as its occurrence year across year boundaries.
  let billingYear = (end || start).slice(0, 4);
  if (start && end && start.slice(0, 4) !== end.slice(0, 4)) {
    const year = Number(start.slice(0, 4)) + (Number(period.month) < Number(start.slice(5, 7)) ? 1 : 0);
    const occurrence = `${year}-${String(period.month).padStart(2, '0')}`;
    if (occurrence >= start.slice(0, 7) && occurrence <= end.slice(0, 7)) billingYear = String(year);
  }
  return billingYear;
}

function authoredMonthExists(periods: Period[], monthKey: string) {
  const range = legacyLessonMonthRange(monthKey);
  if (!range) return false;
  return periods.some(period => periodBillingYear(period) === monthKey.slice(0, 4) && Number(period.month) === range.month);
}

function rangesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string) {
  return Boolean(aStart && aEnd && bStart && bEnd && aStart <= bEnd && aEnd >= bStart);
}

function dateInsideAnyPeriod(date: string, periods: Period[]) {
  return periods.some(period => {
    const start = dateKey(period.startDate), end = dateKey(period.endDate);
    return Boolean(start && end && date >= start && date <= end);
  });
}

export function prepareLegacyLessonMonth(plan: Plan, monthKey: string, id = '') {
  const range = legacyLessonMonthRange(monthKey);
  if (!range) return { error: '추가할 연월을 선택해 주세요.', period: null };
  const periods = periodsOf(plan);
  if (authoredMonthExists(periods, monthKey)) {
    return { error: `${monthKey.replace('-', '년 ')}월 일정이 이미 있습니다. 기존 구간을 확인해 주세요.`, period: null };
  }
  const days = new Set((Array.isArray(plan.selectedDays) ? plan.selectedDays : []).map(Number).filter(day => Number.isInteger(day) && day >= 0 && day <= 6));
  const dates: string[] = [];
  for (let day = 1; day <= Number(range.endDate.slice(-2)); day++) {
    const date = `${monthKey}-${String(day).padStart(2, '0')}`;
    if (days.has(new Date(`${date}T00:00:00Z`).getUTCDay())) dates.push(date);
  }
  if (!dates.length) return { error: '수업 요일을 먼저 설정해 주세요.', period: null };
  const uncovered = dates.filter(date => !dateInsideAnyPeriod(date, periods));
  if (!uncovered.length) {
    return { error: `${monthKey.replace('-', '년 ')}월 일정이 이미 있습니다. 기존 구간을 확인해 주세요.`, period: null };
  }
  // Pick the longest contiguous uncovered run so a mid-month existing period
  // never produces a draft range that overlaps it.
  let bestRun: string[] = [];
  let currentRun: string[] = [];
  for (const date of uncovered) {
    const prev = currentRun[currentRun.length - 1];
    const overlapsExisting = prev
      ? periods.some(period => rangesOverlap(prev, date, dateKey(period.startDate), dateKey(period.endDate)))
      : false;
    if (prev && overlapsExisting) currentRun = [date];
    else currentRun.push(date);
    if (currentRun.length > bestRun.length) bestRun = currentRun;
  }
  const startDate = bestRun[0], endDate = bestRun[bestRun.length - 1];
  if (!startDate || !endDate || periods.some(period => rangesOverlap(startDate, endDate, dateKey(period.startDate), dateKey(period.endDate)))) {
    return { error: `${monthKey.replace('-', '년 ')}월 일정이 이미 있습니다. 기존 구간을 확인해 주세요.`, period: null };
  }
  return { error: '', period: { id, month: range.month, label: range.label, startDate, endDate } };
}

// Apply only to newly added periods. Allow cross-month start/end inside
// adjacent months (previous month start / next month end) while blocking
// wrong-year values and overlapping periods.
export function newLegacyLessonMonthError(plan: Plan, baseline: Plan, selectedMonths?: ReadonlyMap<string, string>) {
  const savedIds = new Set(periodsOf(baseline).map(period => period.id));
  const periods = periodsOf(plan);
  for (const period of periods) {
    if (savedIds.has(period.id) || (selectedMonths && !selectedMonths.has(String(period.id)))) continue;
    const start = dateKey(period.startDate), end = dateKey(period.endDate);
    const derivedYear = periodBillingYear(period);
    const periodMonthNum = Number(period.month);
    const derivedMonthKey = derivedYear && Number.isInteger(periodMonthNum) && periodMonthNum >= 1 && periodMonthNum <= 12
      ? `${derivedYear}-${String(periodMonthNum).padStart(2, '0')}`
      : (end.slice(0, 7) || start.slice(0, 7));
    const monthKey = selectedMonths?.get(String(period.id)) || derivedMonthKey;
    const bounds = legacyAddedMonthBounds(monthKey);
    if (
      !bounds || !start || !end || end < start
      || start < bounds.prevMonthStart || start > bounds.monthEnd
      || end < bounds.monthStart || end > bounds.nextMonthEnd
      || periodMonthNum !== bounds.month || period.label !== bounds.label
    ) {
      return '신규 구간의 시작·종료일과 선택한 연월이 일치해야 합니다.';
    }
    const others = periods.filter(other => other !== period);
    if (authoredMonthExists(others, monthKey) || others.some(other => rangesOverlap(start, end, dateKey(other.startDate), dateKey(other.endDate)))) {
      return `${monthKey.replace('-', '년 ')}월 일정이 이미 있습니다. 기존 구간을 확인해 주세요.`;
    }
  }
  return '';
}
