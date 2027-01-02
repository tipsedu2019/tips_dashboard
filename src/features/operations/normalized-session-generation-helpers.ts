export type NormalizedPreviewCandidate = {
  sessionDate?: unknown;
  status?: unknown;
};

export type NormalizedCalendarMonthSummary = {
  key: string;
  label: string;
  year: number;
  month: number;
  activeCount: number;
  pendingCount: number;
  sessionsByDate: Map<string, unknown[]>;
};

export function formatNormalizedGenerationNotice({
  addedCount,
  existingCount,
  cachePending,
}: {
  addedCount: number;
  existingCount: number;
  cachePending: boolean;
}) {
  const saved = addedCount > 0
    ? `일정 생성 완료 · 추가 ${addedCount}건 · 기존 ${existingCount}건`
    : `일정 생성 완료 · 기존 ${existingCount}건`;
  return cachePending ? `${saved} · 공개 수업 캐시 갱신 대기 중` : saved;
}

export function mergeNormalizedPreviewCalendarMonths<TMonth extends NormalizedCalendarMonthSummary>(
  existingMonths: TMonth[],
  candidates: readonly NormalizedPreviewCandidate[],
  {
    enabled,
    loadedMonth,
    formatMonthLabel,
    getGridBounds,
  }: {
    enabled: boolean;
    loadedMonth: string | null;
    formatMonthLabel: (monthKey: string) => string;
    getGridBounds: (year: number, monthIndex: number) => { gridStart: string; gridEnd: string };
  },
): TMonth[] {
  if (!enabled || candidates.length === 0) return existingMonths;
  const candidateMonthKeys = [...new Set(
    candidates
      .map((candidate) => String(candidate.sessionDate ?? "").trim().slice(0, 7))
      .filter((monthKey) => /^\d{4}-\d{2}$/.test(monthKey)),
  )].sort();
  if (candidateMonthKeys.length === 0) return existingMonths;

  const existingByKey = new Map(existingMonths.map((month) => [month.key, month]));
  const coversDate = (dateKey: string) => existingMonths.some((month) => {
    const { gridStart, gridEnd } = getGridBounds(month.year, month.month);
    return dateKey >= gridStart && dateKey <= gridEnd;
  });

  if (existingMonths.length === 0 && loadedMonth && /^\d{4}-\d{2}$/.test(loadedMonth)) {
    const [loadedYear, loadedMonthNum] = loadedMonth.split("-").map(Number);
    const { gridStart, gridEnd } = getGridBounds(loadedYear, loadedMonthNum - 1);
    const allFitInLoaded = candidates.every((candidate) => {
      const dateKey = String(candidate.sessionDate ?? "").trim();
      return Boolean(dateKey && dateKey >= gridStart && dateKey <= gridEnd);
    });
    if (allFitInLoaded) {
      return [{
        key: loadedMonth,
        label: formatMonthLabel(loadedMonth),
        year: loadedYear,
        month: loadedMonthNum - 1,
        activeCount: 0,
        pendingCount: 0,
        sessionsByDate: new Map(),
      } as TMonth];
    }
  }

  let changed = false;
  for (const monthKey of candidateMonthKeys) {
    if (existingByKey.has(monthKey)) continue;
    const hasUncoveredDate = candidates.some((candidate) => {
      const dateKey = String(candidate.sessionDate ?? "").trim();
      return dateKey.startsWith(`${monthKey}-`) && !coversDate(dateKey);
    });
    if (!hasUncoveredDate) continue;
    const [year, monthNum] = monthKey.split("-").map(Number);
    existingByKey.set(monthKey, {
      key: monthKey,
      label: formatMonthLabel(monthKey),
      year,
      month: monthNum - 1,
      activeCount: 0,
      pendingCount: 0,
      sessionsByDate: new Map(),
    } as TMonth);
    changed = true;
  }
  if (!changed) return existingMonths;
  return [...existingByKey.values()].sort((left, right) => left.key.localeCompare(right.key));
}
