import assert from 'node:assert/strict';
import test from 'node:test';
import {
  expectedLinkedMakeupSession,
  expectedNormalizedBillingPeriod,
  findLinkedMakeupSession,
  findLinkedMakeupSessions,
  isStandaloneManualSessionRow,
  latestLinkedMakeupSession,
  nextPendingNormalizedCreateState,
  normalizedBillingPeriodError,
  normalizedManualSessionDefaults,
  normalizedMutationErrorMessage,
} from '../src/features/operations/normalized-lesson-mutations.ts';

test('billing period validation mirrors save_class_billing_period_v1 bounds', () => {
  // Calendar month and cross-month ranges inside the RPC window pass.
  assert.equal(normalizedBillingPeriodError('2026-12', '2026-12-01', '2026-12-31'), '');
  assert.equal(normalizedBillingPeriodError('2026-12', '2026-11-30', '2026-12-31'), '');
  assert.equal(normalizedBillingPeriodError('2026-12', '2026-11-01', '2026-12-31'), '');
  assert.equal(normalizedBillingPeriodError('2026-12', '2026-12-01', '2027-01-31'), '');
  assert.equal(normalizedBillingPeriodError('2027-01', '2026-12-15', '2027-01-14'), '');
  // Reversed, over-span, non-intersecting and out-of-window ranges fail fast.
  assert.match(normalizedBillingPeriodError('2026-12', '2026-12-31', '2026-12-01'), /종료일/);
  assert.match(normalizedBillingPeriodError('2026-12', '2026-11-01', '2027-01-15'), /62일/);
  assert.match(normalizedBillingPeriodError('2026-12', '2026-11-01', '2026-11-30'), /겹치는 기간/);
  assert.match(normalizedBillingPeriodError('2026-12', '2027-01-01', '2027-01-31'), /겹치는 기간/);
  assert.match(normalizedBillingPeriodError('2026-12', '2026-10-31', '2026-12-31'), /전월 1일/);
  assert.match(normalizedBillingPeriodError('2026-12', '2026-12-01', '2027-02-01'), /다음 달 말일/);
  assert.match(normalizedBillingPeriodError('2026-12', '', '2026-12-31'), /모두 선택/);
  assert.match(normalizedBillingPeriodError('2026-13', '2026-12-01', '2026-12-31'), /월을 다시/);
});

test('manual session defaults inherit the nearest counted lesson only', () => {
  const sessions = [
    { id: 'a', session_date: '2026-08-03', schedule_state: 'active', start_time: '17:00:00', end_time: '19:00:00', teacher_catalog_id: 't1', classroom_catalog_id: 'r1' },
    { id: 'b', session_date: '2026-08-10', schedule_state: 'exception', start_time: '09:00:00', end_time: '10:00:00', teacher_catalog_id: 't2', classroom_catalog_id: 'r2' },
    { id: 'c', session_date: '2026-08-12', schedule_state: 'makeup', start_time: '19:30:00', end_time: '21:30:00', teacher_catalog_id: 't3', classroom_catalog_id: 'r3' },
  ];
  assert.deepEqual(normalizedManualSessionDefaults(sessions, '2026-08-05'), {
    startTime: '17:00', endTime: '19:00', teacherCatalogId: 't1', classroomCatalogId: 'r1',
  });
  assert.deepEqual(normalizedManualSessionDefaults(sessions, '2026-08-11'), {
    startTime: '19:30', endTime: '21:30', teacherCatalogId: 't3', classroomCatalogId: 'r3',
  });
  assert.deepEqual(normalizedManualSessionDefaults([], '2026-08-05'), {
    startTime: null, endTime: null, teacherCatalogId: null, classroomCatalogId: null,
  });
  // An incomplete time pair is dropped, never guessed into a half pair.
  assert.deepEqual(normalizedManualSessionDefaults([
    { id: 'x', session_date: '2026-08-03', schedule_state: 'active', start_time: '17:00:00', end_time: null, teacher_catalog_id: 't1', classroom_catalog_id: null },
  ], '2026-08-04'), {
    startTime: null, endTime: null, teacherCatalogId: 't1', classroomCatalogId: null,
  });
});

test('linked makeup lookup requires the makeup state and picks the latest row', () => {
  const sessions = [
    { id: 'm1', session_date: '2026-08-06', schedule_state: 'makeup', makeup_of_session_id: 's1' },
    { id: 'm2', session_date: '2026-08-07', schedule_state: 'skipped', makeup_of_session_id: 's1' },
    { id: 'm3', session_date: '2026-08-08', schedule_state: 'makeup', makeup_of_session_id: 's2' },
  ];
  assert.equal(findLinkedMakeupSession(sessions, 's1').id, 'm1');
  assert.equal(findLinkedMakeupSession(sessions, 'missing'), null);
  assert.equal(findLinkedMakeupSession(sessions, ''), null);
  // The dirty-edit guard covers the skipped row left behind by unlink, which
  // the pair RPC reuses and overwrites on the next save.
  assert.deepEqual(findLinkedMakeupSessions(sessions, 's1').map(row => row.id), ['m1', 'm2']);
  assert.deepEqual(findLinkedMakeupSessions(sessions, ''), []);
  // RPC reuse selection: latest created_at wins, id breaks ties, any state.
  assert.equal(latestLinkedMakeupSession([
    { id: 'm1', schedule_state: 'makeup', makeup_of_session_id: 's1', created_at: '2026-08-01T00:00:00Z' },
    { id: 'm2', schedule_state: 'skipped', makeup_of_session_id: 's1', created_at: '2026-08-02T00:00:00Z' },
  ], 's1').id, 'm2');
  assert.equal(latestLinkedMakeupSession(sessions, 'missing'), null);
});

test('expectedNormalizedBillingPeriod mirrors per-month CAS lookup', () => {
  assert.deepEqual(expectedNormalizedBillingPeriod('2026-12', []), { exists: false });
  assert.deepEqual(
    expectedNormalizedBillingPeriod('2026-12', [
      { id: 'period:2026-11', month: 11, label: '11월', startDate: '2026-11-01', endDate: '2026-11-29' },
      { id: 'period:2026-12', month: 12, label: '12월', startDate: '2026-11-30', endDate: '2026-12-28' },
    ]),
    { exists: true, startDate: '2026-11-30', endDate: '2026-12-28' },
  );
  assert.deepEqual(
    expectedNormalizedBillingPeriod('2027-01', [
      { id: 'legacy-jan', label: '1월', start_date: '2026-12-30', end_date: '2027-01-29' },
    ]),
    { exists: true, startDate: '2026-12-30', endDate: '2027-01-29' },
  );
  assert.deepEqual(
    expectedNormalizedBillingPeriod('2026-12', [
      { id: 'period:2026-12', month: 12, startDate: '', endDate: '' },
    ]),
    { exists: false },
  );
});

test('isStandaloneManualSessionRow matches only standalone non-skipped manual-* rows', () => {
  assert.equal(isStandaloneManualSessionRow({
    origin: 'manual',
    session_key: 'manual-abc',
    source_schedule_slot_id: null,
    makeup_of_session_id: null,
    schedule_state: 'active',
  }), true);
  assert.equal(isStandaloneManualSessionRow({
    origin: 'manual',
    session_key: 'makeup-abc',
    source_schedule_slot_id: null,
    makeup_of_session_id: 'source-1',
    schedule_state: 'makeup',
  }), false);
  assert.equal(isStandaloneManualSessionRow({
    origin: 'manual',
    session_key: 'manual-abc',
    source_schedule_slot_id: null,
    makeup_of_session_id: null,
    schedule_state: 'skipped',
  }), false);
  assert.equal(isStandaloneManualSessionRow({
    origin: 'manual',
    session_key: 'manual-abc',
    source_schedule_slot_id: 'slot-1',
    makeup_of_session_id: null,
    schedule_state: 'active',
  }), false);
  assert.equal(isStandaloneManualSessionRow({
    origin: 'manual',
    session_key: 'normalized-edit',
    source_schedule_slot_id: null,
    makeup_of_session_id: null,
    schedule_state: 'active',
  }), false);
});

test('mutation error messages distinguish occupied date, overlap, stale, not-found and validation', () => {
  assert.match(normalizedMutationErrorMessage(
    { code: '22023', message: 'class_schedule_date_occupied' }, 'fallback'), /이미 회차가 있는 날짜/);
  assert.match(normalizedMutationErrorMessage(
    { code: '22023', message: 'class_schedule_billing_period_overlap' }, 'fallback'), /겹칩니다/);
  assert.match(normalizedMutationErrorMessage(
    { code: '22023', message: 'class_schedule_catalog_invalid' }, 'fallback'), /선생님 또는 강의실/);
  assert.match(normalizedMutationErrorMessage(
    { code: 'P0001', message: 'class_schedule_stale' }, 'fallback'), /다시 불러온 뒤/);
  assert.match(normalizedMutationErrorMessage(
    { code: 'P0002', message: 'class_schedule_not_found' }, 'fallback'), /찾지 못했습니다/);
  assert.match(normalizedMutationErrorMessage(
    { code: '22023', message: 'class_schedule_validation' }, 'fallback'), /날짜·시간/);
  assert.equal(normalizedMutationErrorMessage({ code: 'XX000', message: 'boom' }, 'fallback'), 'fallback');
  assert.equal(normalizedMutationErrorMessage(null, 'fallback'), 'fallback');
});

test('expectedLinkedMakeupSession mirrors linked makeup revision CAS', () => {
  assert.deepEqual(expectedLinkedMakeupSession(null), { exists: false });
  assert.deepEqual(expectedLinkedMakeupSession({ id: 'm1', revision: 3 }), { exists: true, id: 'm1', revision: 3 });
  assert.deepEqual(expectedLinkedMakeupSession({ id: 'm1', revision: 0 }), { exists: true, id: 'm1', revision: 0 });
  assert.deepEqual(expectedLinkedMakeupSession({ id: 'm1', revision: '2' }), { exists: true, id: 'm1', revision: 2 });
  assert.deepEqual(expectedLinkedMakeupSession({ id: 'm1', revision: -1 }), { exists: false });
  assert.deepEqual(expectedLinkedMakeupSession({ id: 'm1', revision: 'bad' }), { exists: false });
  assert.deepEqual(expectedLinkedMakeupSession({ id: '', revision: 1 }), { exists: false });
});

test('nextPendingNormalizedCreateState follows legacy 5-step calendar cycle', () => {
  assert.equal(nextPendingNormalizedCreateState(null), 'active');
  assert.equal(nextPendingNormalizedCreateState('active'), 'exception');
  assert.equal(nextPendingNormalizedCreateState('exception'), 'makeup');
  assert.equal(nextPendingNormalizedCreateState('makeup'), 'tbd');
  assert.equal(nextPendingNormalizedCreateState('tbd'), null);
});
