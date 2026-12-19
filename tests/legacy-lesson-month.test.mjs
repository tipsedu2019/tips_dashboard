import test from 'node:test';
import assert from 'node:assert/strict';
import { legacyLessonMonthRange, newLegacyLessonMonthError, prepareLegacyLessonMonth, suggestedLegacyLessonMonth } from '../src/features/operations/legacy-lesson-month.ts';
import { buildSchedulePlanForSave } from '../src/lib/class-schedule-planner.js';

const period = (id, month, startDate, endDate) => ({ id, month, label: `${month}월`, startDate, endDate });
const stored = { selectedDays: [2, 4], billingPeriods: [
  period('old-october', 10, '2025-10-01', '2025-10-31'),
  period('november', 11, '2026-11-03', '2026-11-26'),
  period('december', 12, '2026-12-01', '2026-12-24'),
] };

test('explicit year-month backfills a missing October without changing historical billing months', () => {
  const original = structuredClone(stored);
  const result = prepareLegacyLessonMonth(stored, '2026-10', 'new-october');
  assert.equal(result.error, '');
  assert.deepEqual(result.period, period('new-october', 10, '2026-10-01', '2026-10-29'));
  const next = { ...stored, billingPeriods: [...stored.billingPeriods, result.period] };
  assert.equal(newLegacyLessonMonthError(next, stored), '');
  const generated = buildSchedulePlanForSave(next);
  const rows = generated.sessions.filter(row => row.billingId === 'new-october');
  assert.equal(rows.length, 9);
  assert.ok(rows.every(row => row.date.startsWith('2026-10-') && row.billingLabel === '10월'));
  assert.deepEqual(stored, original);
});

test('year boundary and leap February use the chosen calendar year', () => {
  assert.equal(suggestedLegacyLessonMonth(stored, '2026-10-21'), '2027-01');
  assert.equal(suggestedLegacyLessonMonth({ billingPeriods: [...stored.billingPeriods].reverse() }, '2026-10-21'), '2027-01');
  assert.equal(suggestedLegacyLessonMonth({}, '2026-10-21'), '2026-10');
  assert.deepEqual(prepareLegacyLessonMonth(stored, '2027-01', 'jan').period, period('jan', 1, '2027-01-05', '2027-01-28'));
  assert.deepEqual(legacyLessonMonthRange('2028-02'), { startDate: '2028-02-01', endDate: '2028-02-29', month: 2, label: '2월' });
  assert.equal(legacyLessonMonthRange('2027-02').endDate, '2027-02-28');
});

test('existing month, overlapping cycle and repeated addition are blocked, other years remain available', () => {
  for (const month of ['2025-10', '2026-11', '2026-12']) assert.match(prepareLegacyLessonMonth(stored, month).error, /이미 있습니다/);
  const first = prepareLegacyLessonMonth(stored, '2026-10', 'oct').period;
  assert.match(prepareLegacyLessonMonth({ ...stored, billingPeriods: [...stored.billingPeriods, first] }, '2026-10').error, /이미 있습니다/);
  const crossMonth = { selectedDays: [2], billingPeriods: [period('cycle', 6, '2026-05-05', '2026-06-02')] };
  assert.match(prepareLegacyLessonMonth(crossMonth, '2026-05').error, /이미 있습니다/);
  assert.match(prepareLegacyLessonMonth(crossMonth, '2026-06').error, /이미 있습니다/);
  assert.equal(newLegacyLessonMonthError(crossMonth, crossMonth), '', 'historical cross-month definitions remain allowed');
});

test('cross-year billing months belong to their occurrence in the existing date range', () => {
  for (const [month, startDate] of [[12, '2026-12-08'], [12, '2026-11-24'], [1, '2026-12-08']]) {
    const baseline = { selectedDays: [2, 4], billingPeriods: [period('year-crossing', month, startDate, '2027-01-05')] };
    const original = structuredClone(baseline);
    const nextKey = month === 12 ? '2027-12' : '2028-01';
    const addition = prepareLegacyLessonMonth(baseline, nextKey, 'new-year');
    assert.equal(addition.error, '', `the ${month}월 cycle must not own ${nextKey}`);
    assert.ok(addition.period);
    assert.equal(newLegacyLessonMonthError({ ...baseline, billingPeriods: [...baseline.billingPeriods, addition.period] }, baseline, new Map([['new-year', nextKey]])), '');
    const authoredKey = month === 12 ? '2026-12' : '2027-01';
    const otherKey = month === 12 ? '2027-01' : '2026-12';
    assert.match(prepareLegacyLessonMonth(baseline, authoredKey).error, /이미 있습니다/);
    const nonOverlapping = prepareLegacyLessonMonth(baseline, otherKey, 'non-overlap');
    assert.equal(nonOverlapping.error, '', `${otherKey} should start on the remaining uncovered dates`);
    const overlapping = prepareLegacyLessonMonth({ selectedDays: [2, 4] }, otherKey, 'overlap').period;
    assert.match(newLegacyLessonMonthError({ billingPeriods: [...baseline.billingPeriods, overlapping] }, baseline), /이미 있습니다/);
    assert.deepEqual(baseline, original);
  }
  const sameYear = { selectedDays: [2, 4], billingPeriods: [period('authored-october', 10, '2026-09-01', '2026-09-29')] };
  assert.match(prepareLegacyLessonMonth(sameYear, '2026-10').error, /이미 있습니다/, 'same-year authored billing ownership is retained');
  assert.equal(prepareLegacyLessonMonth(sameYear, '2027-10').error, '');
});

test('new period validation rejects mismatched month, dates and duplicate billing ownership', () => {
  const valid = prepareLegacyLessonMonth(stored, '2026-10', 'oct').period;
  for (const patch of [
    { month: 1, label: '1월' }, { label: '2026년 10월' }, { endDate: '2027-10-29' },
    { startDate: '2026-08-31' }, { endDate: '2026-12-01' }, { startDate: '' }, { endDate: '2026-10-00' },
    { startDate: '2026-10-20', endDate: '2026-10-01' },
  ]) assert.match(newLegacyLessonMonthError({ billingPeriods: [...stored.billingPeriods, { ...valid, ...patch }] }, stored), /일치해야/);
  assert.match(newLegacyLessonMonthError({ billingPeriods: [...stored.billingPeriods, valid, { ...valid, id: 'second' }] }, stored), /이미 있습니다/);
  const invalidFebruary = { billingPeriods: [period('invalid', 2, '2026-02-01', '2026-02-31')] };
  assert.match(newLegacyLessonMonthError(invalidFebruary, {}), /일치해야/);
  assert.match(newLegacyLessonMonthError({ billingPeriods: [{ ...valid, startDate: '2027-10-01', endDate: '2027-10-29' }] }, stored, new Map([['oct', '2026-10']])), /일치해야/);
  const unrelatedDraft = { billingPeriods: [period('legacy-cycle', 10, '2026-09-29', '2026-10-27')] };
  assert.equal(newLegacyLessonMonthError(unrelatedDraft, {}, new Map()), '', 'only the explicit month-add flow introduces this guard');
});

test('empty or malformed month and missing weekly days cannot create a draft period', () => {
  for (const month of ['', '2026-00', '2026-13', '2026-1', '0000-10', '2026-10-01']) {
    const result = prepareLegacyLessonMonth(stored, month);
    assert.equal(result.period, null);
    assert.match(result.error, /연월/);
  }
  assert.match(prepareLegacyLessonMonth({ selectedDays: [], billingPeriods: [] }, '2026-10').error, /요일/);
});

test('newly added legacy period allows cross-month start and end dates within adjacent months', () => {
  const baseline = { selectedDays: [1, 3, 5], billingPeriods: [period('nov', 11, '2026-11-02', '2026-11-27')] };
  const added = prepareLegacyLessonMonth(baseline, '2026-12', 'dec');
  assert.equal(added.error, '');
  const crossMonth = { ...added.period, startDate: '2026-11-30', endDate: '2027-01-04' };
  const next = { ...baseline, billingPeriods: [...baseline.billingPeriods, crossMonth] };
  assert.equal(newLegacyLessonMonthError(next, baseline, new Map([['dec', '2026-12']])), '');

  // Overlap with existing November period is still rejected.
  const overlapping = { ...added.period, startDate: '2026-11-27', endDate: '2026-12-28' };
  assert.match(newLegacyLessonMonthError({ ...baseline, billingPeriods: [...baseline.billingPeriods, overlapping] }, baseline, new Map([['dec', '2026-12']])), /이미 있습니다/);

  // Wrong year outside adjacent month bounds is still rejected.
  const wrongYear = { ...added.period, startDate: '2027-12-01', endDate: '2027-12-28' };
  assert.match(newLegacyLessonMonthError({ ...baseline, billingPeriods: [...baseline.billingPeriods, wrongYear] }, baseline, new Map([['dec', '2026-12']])), /일치해야/);
});

test('year-crossing December cycle ending in early January allows adding January starting after it', () => {
  const baseline = { selectedDays: [2, 4], billingPeriods: [period('dec', 12, '2026-12-08', '2027-01-05')] };
  const jan = prepareLegacyLessonMonth(baseline, '2027-01', 'jan');
  assert.equal(jan.error, '');
  assert.deepEqual(jan.period, period('jan', 1, '2027-01-07', '2027-01-28'));
  assert.equal(newLegacyLessonMonthError({ ...baseline, billingPeriods: [...baseline.billingPeriods, jan.period] }, baseline, new Map([['jan', '2027-01']])), '');

  // Duplicate authored month remains blocked.
  assert.match(prepareLegacyLessonMonth(baseline, '2026-12').error, /이미 있습니다/);

  // Completely covered month (all class weekdays occupied) remains blocked.
  const tuesdayOnly = { selectedDays: [2], billingPeriods: [period('cycle', 6, '2026-05-05', '2026-06-02')] };
  assert.match(prepareLegacyLessonMonth(tuesdayOnly, '2026-05').error, /이미 있습니다/);
});

test('mid-month existing period selects longest contiguous uncovered run without overlap', () => {
  const baseline = { selectedDays: [2, 4], billingPeriods: [period('mid', 9, '2026-10-08', '2026-10-15')] };
  const result = prepareLegacyLessonMonth(baseline, '2026-10', 'oct');
  assert.equal(result.error, '');
  assert.deepEqual(result.period, period('oct', 10, '2026-10-20', '2026-10-29'));
  assert.equal(
    newLegacyLessonMonthError({ billingPeriods: [...baseline.billingPeriods, result.period] }, baseline, new Map([['oct', '2026-10']])),
    '',
  );
});
