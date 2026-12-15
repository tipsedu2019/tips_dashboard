import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { loadNotificationComponent } from './helpers/notification-component-loader.mjs';
import { seoulDateTimeInputToIso, toSeoulDateTimeDraft } from '../src/lib/seoul-datetime-input.ts';

const require = createRequire(import.meta.url);
const { JSDOM } = require('jsdom');
const { act, createElement } = require('react');
const state = loadNotificationComponent('src/features/tasks/registration-track-fixtures.ts').createRegistrationSubjectTrackFixtureState();
const service = loadNotificationComponent('src/features/tasks/registration-track-service.ts');
const writes = [];
const visitCancellations = [];
const consultationWrites = [];
let saveConsultation;
// Radix chooses browser layout effects at module initialization. Load it after installing the test window.
const loadApplication = () => loadNotificationComponent(
  'src/features/tasks/registration-track-editor.tsx',
  new Map([['./registration-track-service', {
    ...service,
    saveRegistrationConsultationApplication: async (input) => {
      consultationWrites.push(input);
      assert.ok(saveConsultation, 'unexpected consultation save');
      return saveConsultation(input);
    },
    cancelRegistrationConsultationApplication: async (input) => {
      writes.push(input);
      return { id: input.consultationId, trackId: input.trackId, status: 'canceled' };
    },
    cancelRegistrationAppointment: async (input) => {
      visitCancellations.push(input);
      return { requiresDirectorAssignmentTrackIds: [] };
    },
  }]]),
);
let networkAttempts = 0;
globalThis.fetch = async () => { networkAttempts += 1; throw new Error('Network prohibited by audit reproducer'); };

function createTestRoot() {
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://test.invalid/admin/registration' });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  for (const key of ['HTMLElement', 'Element', 'DocumentFragment', 'MutationObserver', 'CustomEvent', 'Event', 'Node', 'NodeFilter', 'HTMLInputElement', 'getComputedStyle']) {
    globalThis[key] = dom.window[key];
  }
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const observers = new Map();
  globalThis.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe(node) { observers.set(node, this.callback); }
    unobserve(node) { observers.delete(node); }
    disconnect() {
      for (const [node, callback] of observers) if (callback === this.callback) this.unobserve(node);
    }
  };
  globalThis.requestAnimationFrame = window.requestAnimationFrame = (fn) => window.setTimeout(fn, 0);
  globalThis.cancelAnimationFrame = window.cancelAnimationFrame = window.clearTimeout;
  window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  window.HTMLElement.prototype.scrollIntoView = () => {};
  const { createRoot } = require('react-dom/client');
  const root = createRoot(document.getElementById('root'));
  const flush = async (fn) => {
    // Radix schedules focus restoration after React commits the popover close.
    // Finish that commit before waiting for effects and opening the next control.
    await act(async () => { fn?.(); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)); });
  };
  return { root, flush, observers, close: async () => { await flush(() => root.unmount()); dom.window.close(); } };
}

let applicationModule;
async function mount(detail) {
  const { root, flush, observers, close } = createTestRoot();
  const { RegistrationApplication } = applicationModule ??= loadApplication();
  const ids = detail.tracks.map((track) => track.id);
  let dirty = false;
  let guardCalls = 0;
  let pendingNavigation;
  const warnings = [];
  const props = {
    task: detail.task, detail, focusTrackId: ids[0],
    viewerId: state.viewers.staff.viewerId, viewerRole: 'staff',
    onFocusTrack(id) {
      props.focusTrackId = id;
      root.render(createElement(RegistrationApplication, props));
    },
    onRequestLocalNavigation(intent) { guardCalls += 1; pendingNavigation = intent; },
    onDirtyChange(value) { dirty = value; },
    onReload: async () => {},
    onWarning(message) { warnings.push(message); },
    subjectCapabilities: state.subjectCapabilities,
    ...state.optionData,
    classOptions: state.optionData.classes,
    directorOptions: state.optionData.profiles,
    teacherOptions: state.optionData.teachers,
    textbookOptions: state.optionData.textbooks,
    closeAction: null,
  };
  await flush(() => root.render(createElement(RegistrationApplication, props)));
  return {
    ids, props, flush, observers,
    confirmNavigation: () => flush(() => pendingNavigation?.()),
    dirty: () => dirty,
    guardCalls: () => guardCalls,
    selectTrack: (id) => flush(() => document.getElementById(`registration-subject-tab-${id}`).click()),
    close,
  };
}

test('the registration progress strip reveals the current step after narrowing and keeps keyboard focus in view', async () => {
  const before = networkAttempts;
  const ui = await mount(structuredClone(state.caseDetails['fixture-task-partial-registration']));
  let strip;
  try {
    await ui.selectTrack(ui.ids[1]);
    strip = document.querySelector('ol[aria-label="과목별 등록 진행 상황"]');
    const current = strip.querySelector('[aria-current="step"] button');
    const first = strip.querySelector('button');
    assert.equal(current.textContent, '등록 진행 중');
    assert.notEqual(first, current);
    // Widths from the same open two-subject dialog at 1440px and 390px.
    let width = 1241;
    strip.scrollLeft = 44;
    strip.scrollTop = 0;
    strip.getBoundingClientRect = () => ({ left: 0, right: width, width });
    const bounds = (left, right) => () => ({
      left: left - strip.scrollLeft, right: right - strip.scrollLeft, width: right - left,
    });
    first.getBoundingClientRect = bounds(0, 62);
    current.getBoundingClientRect = bounds(1185, 1285);
    const resize = next => {
      width = next;
      ui.observers.get(strip)?.([{ target: strip, contentRect: { width } }]);
    };
    const visible = node => {
      const rect = node.getBoundingClientRect();
      assert.ok(rect.left >= 0 && rect.right <= width, `${node.textContent} outside ${width}px: ${rect.left}..${rect.right}`);
    };
    visible(current);
    const priorFocus = document.activeElement;
    resize(255);
    visible(current);
    assert.equal(document.activeElement, priorFocus);
    first.focus();
    visible(first);
    resize(320);
    visible(first);
    resize(255);
    strip.scrollLeft = 993;
    assert.equal(current.getBoundingClientRect().right - width, 37);
    current.focus();
    visible(current);
    assert.equal(document.activeElement, current);
    assert.equal(strip.scrollTop, 0);
    assert.equal(ui.dirty(), false);
    assert.equal(networkAttempts, before);
  } finally { await ui.close(); }
  assert.equal(ui.observers.has(strip), false);
});

test('overflow reveals the selected subject and its sole status without another tab stop', async () => {
  const ui = await mount(structuredClone(state.caseDetails['fixture-task-dual-test']));
  const strip = document.querySelector('[data-registration-subject-toolbar]');
  const before = networkAttempts;
  try {
    let width = 297;
    const tabs = strip.querySelectorAll('[role="tab"]');
    strip.getBoundingClientRect = () => ({ left: 0, right: width });
    tabs.forEach((tab, index) => {
      tab.getBoundingClientRect = () => ({ left: index * 134 - strip.scrollLeft, right: (index + 1) * 134 - strip.scrollLeft });
    });
    const resize = next => {
      width = next;
      ui.observers.get(strip)([{ target: strip, contentRect: { width } }]);
    };
    resize(227);
    assert.equal(strip.scrollLeft, 0);
    await ui.flush(() => {
      tabs[0].focus();
      tabs[0].dispatchEvent(new window.KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    });
    assert.equal(document.activeElement, tabs[1]);
    assert.equal(strip.scrollLeft, 41);
    const statuses = strip.querySelectorAll('[data-registration-workflow-status]');
    assert.equal(statuses.length, 1);
    assert.equal(statuses[0].closest('[role="tab"]'), tabs[1]);
    assert.equal(statuses[0].tabIndex, -1);
    assert.equal(statuses[0].textContent, '레벨테스트 신청');
    assert.equal(tabs[1].getAttribute('aria-label'), '수학 레벨테스트 신청');
    assert.equal(strip.querySelectorAll('[role="tablist"] [role="status"], [role="tab"] [aria-live]').length, 0,
      'a live region inside a tab is presentational');
    const announcements = strip.querySelectorAll('[role="status"]');
    assert.equal(announcements.length, 1);
    assert.equal(announcements[0].classList.contains('sr-only'), true);
    assert.equal(announcements[0].textContent, statuses[0].textContent);
    assert.equal(announcements[0].getAttribute('aria-live'), 'polite');
    assert.equal(ui.props.focusTrackId, ui.ids[1]);
    resize(207);
    assert.equal(strip.scrollLeft, 61);
    assert.equal(document.activeElement, tabs[1]);
    await ui.flush(() => tabs[1].dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Home', bubbles: true })));
    assert.equal(document.activeElement, tabs[0]);
    assert.equal(tabs[0].getAttribute('aria-label'), '영어 레벨테스트 신청');
    assert.equal(strip.querySelector('[role="status"]'), announcements[0], 'the live region stays mounted across subject changes');
    const updated = structuredClone(ui.props.detail);
    updated.tracks[0].workflowStatus = 'registered';
    ui.props.detail = updated;
    await ui.flush(() => ui.props.onFocusTrack(ui.ids[0]));
    assert.equal(tabs[0].getAttribute('aria-label'), '영어 등록 완료');
    assert.equal(announcements[0].textContent, '등록 완료');
    assert.equal(strip.querySelectorAll('[data-registration-workflow-status]').length, 1);
    assert.equal(strip.scrollLeft, 0);
    assert.equal(ui.dirty(), false);
    assert.equal(networkAttempts, before);
  } finally { await ui.close(); }
  assert.equal(ui.observers.has(strip), false);
});

for (const [fixture, label] of [
  ['fixture-task-dual-test', '레벨테스트 예약'],
  ['fixture-task-split-consultation', '방문상담 예약'],
]) {
test(`${label} draft blocks subject navigation until explicit discard`, async () => {
  const ui = await mount(structuredClone(state.caseDetails[fixture]));
  try {
    const section = () => document.querySelector(`[aria-label="${label}"]`);
    const target = [...section().querySelectorAll('[data-appointment-field="place"] button')]
      .find(button => button.getAttribute('aria-pressed') !== 'true');
    await ui.flush(() => target.click());
    assert.equal(ui.dirty(), true);
    await ui.selectTrack(ui.ids[1]);
    assert.equal(ui.props.focusTrackId, ui.ids[0]);
    assert.equal(target.getAttribute('aria-pressed'), 'true');
    assert.equal(ui.dirty(), true);
    assert.equal(ui.guardCalls(), 1);
    await ui.confirmNavigation();
    assert.equal(ui.props.focusTrackId, ui.ids[1]);
    await ui.selectTrack(ui.ids[0]);
    assert.equal(ui.props.focusTrackId, ui.ids[0]);
  } finally { await ui.close(); }
});
}

test('dirty appointment cannot be discarded when no navigation guard is installed', async () => {
  const ui = await mount(structuredClone(state.caseDetails['fixture-task-dual-test']));
  try {
    delete ui.props.onRequestLocalNavigation;
    await ui.flush(() => ui.props.onFocusTrack(ui.ids[0]));
    const target = [...document.querySelectorAll('[data-appointment-field="place"] button')]
      .find(button => button.getAttribute('aria-pressed') !== 'true');
    await ui.flush(() => target.click());
    await ui.selectTrack(ui.ids[1]);
    assert.equal(ui.props.focusTrackId, ui.ids[0]);
    assert.equal(ui.dirty(), true);
  } finally { await ui.close(); }
});

test('visit to phone confirmation is scoped to its subject and appointment revision', async () => {
  visitCancellations.length = 0;
  const detail = structuredClone(state.caseDetails['fixture-task-split-consultation']);
  const englishTrack = detail.tracks.find(track => track.subject === '영어');
  englishTrack.directorProfileId = detail.consultations.find(row => row.trackId === englishTrack.id).directorProfileId;
  const ui = await mount(detail);
  try {
    const button = (name) => [...document.getElementById('registration-application-consultation').querySelectorAll('button')]
      .find(button => button.textContent === name);
    await ui.flush(() => button('전화상담').click());
    await ui.flush(() => document.querySelector('[aria-label="영어 상담 정보 저장"]').click());
    assert.ok(document.querySelector('[role="alertdialog"]'));
    const next = structuredClone(detail);
    next.appointments[0].notificationRevision += 1;
    ui.props.detail = next;
    await ui.flush(() => ui.props.onFocusTrack(ui.ids[0]));
    assert.equal(document.querySelector('[role="alertdialog"]'), null);
    await ui.flush(() => document.querySelector('[aria-label="영어 상담 정보 저장"]').click());
    assert.ok(document.querySelector('[role="alertdialog"]'));
    await ui.selectTrack(ui.ids[1]);
    assert.equal(document.querySelector('[role="alertdialog"]'), null);
    await ui.selectTrack(ui.ids[0]);
    assert.equal(document.querySelector('[role="alertdialog"]'), null);
    assert.equal(visitCancellations.length, 0);
    await ui.flush(() => document.querySelector('[aria-label="영어 상담 정보 저장"]').click());
    const fresh = [...document.querySelectorAll('[role="alertdialog"] button')].find(button => button.textContent === '예약 취소');
    assert.ok(fresh);
    await ui.flush(() => fresh.click());
    assert.equal(visitCancellations.length, 1);
    assert.equal(visitCancellations[0].appointmentId, next.appointments[0].id);
    assert.equal(visitCancellations[0].expectedNotificationRevision, next.appointments[0].notificationRevision);
    assert.equal(networkAttempts, 0);
  } finally { await ui.close(); }
});

function phoneDetail() {
  const detail = structuredClone(state.caseDetails['fixture-task-dual-test']);
  detail.tracks.forEach(track => { track.workflowStatus = 'consultation_requested'; track.status = 'consultation_waiting'; });
  detail.levelTests = [];
  detail.appointments = [];
  detail.consultations = detail.tracks.map((track, index) => ({
    id: `phone-${index}`, trackId: track.id, mode: 'phone', status: 'scheduled',
    note: '', appointmentId: null, updatedAt: '2026-09-20T10:00:00Z',
  }));
  return detail;
}
const cancelButton = () => [...document.getElementById('registration-application-consultation').querySelectorAll('button')]
  .find(button => button.textContent === '상담 취소');
const confirmButton = () => [...document.querySelectorAll('[role="alertdialog"] button')]
  .find(button => button.textContent === '상담 취소');

test('subject change dismisses cancellation; only a fresh confirmation can cancel the new subject', async () => {
  writes.length = 0;
  const detail = phoneDetail();
  const ui = await mount(detail);
  try {
    await ui.flush(() => cancelButton().click());
    assert.ok(confirmButton());
    await ui.selectTrack(ui.ids[1]);
    assert.equal(confirmButton(), undefined);
    assert.equal(writes.length, 0);
    await ui.selectTrack(ui.ids[0]);
    assert.equal(confirmButton(), undefined, 'a stale confirmation must not reappear on return');
    await ui.selectTrack(ui.ids[1]);
    await ui.flush(() => cancelButton().click());
    await ui.flush(() => confirmButton().click());
    assert.equal(writes.length, 1);
    assert.equal(writes[0].trackId, detail.tracks[1].id);
    assert.equal(writes[0].consultationId, detail.consultations[1].id);
    assert.equal(writes[0].expectedWorkflowRevision, detail.tracks[1].workflowRevision);
    assert.equal(writes[0].expectedConsultationUpdatedAt, detail.consultations[1].updatedAt);
    assert.equal(networkAttempts, 0);
  } finally { await ui.close(); }
});

test('replacement of the confirmed consultation invalidates the pending action', async () => {
  writes.length = 0;
  const detail = phoneDetail();
  const ui = await mount(detail);
  try {
    await ui.flush(() => cancelButton().click());
    assert.ok(confirmButton());
    const next = structuredClone(detail);
    next.consultations[0].id = 'replacement-phone';
    ui.props.detail = next;
    await ui.flush(() => ui.props.onFocusTrack(ui.ids[0]));
    assert.equal(confirmButton(), undefined);
    assert.equal(writes.length, 0);
  } finally { await ui.close(); }
});

test('visits without appointments use only the current subject application, including historical waiting visits', async () => {
  const detail = structuredClone(state.caseDetails['fixture-task-split-consultation']);
  const [english, math] = detail.tracks;
  assert.deepEqual([english.subject, math.subject], ['영어', '수학']);
  const ownVisit = {
    ...detail.consultations.find(row => row.trackId === english.id),
    mode: 'visit', status: 'waiting', appointmentId: null,
  };
  english.directorProfileId = ownVisit.directorProfileId;
  detail.appointments = [];
  detail.consultations = [{
    ...detail.consultations.find(row => row.trackId === math.id),
    mode: 'visit', status: 'waiting', appointmentId: null,
  }];
  const ui = await mount(detail);
  const visitSection = () => document.querySelector('[aria-label="방문상담 예약"]');
  const visitSave = () => document.querySelector('[aria-label="영어 방문 예약 저장"]');
  const networkBefore = networkAttempts;
  writes.length = 0;
  visitCancellations.length = 0;
  try {
    const visitChoice = [...document.getElementById('registration-application-consultation').querySelectorAll('button')]
      .find(button => button.textContent === '방문상담');
    assert.ok(visitChoice);
    await ui.flush(() => visitChoice.click());
    assert.equal(visitChoice.getAttribute('aria-pressed'), 'true');
    assert.equal(visitSection(), null, 'another subject’s persisted visit cannot unlock the English appointment');
    assert.equal(visitSave(), null);
    ui.props.detail = { ...detail, consultations: [...detail.consultations, ownVisit] };
    await ui.flush(() => ui.props.onFocusTrack(english.id));
    assert.equal(visitSection(), null, 'a historical waiting visit cannot bypass the joint save');
    assert.equal(visitSave(), null);
    const application = document.getElementById('registration-application-consultation');
    assert.equal(application.querySelectorAll('[data-appointment-field=scheduled-at]').length, 1);
    assert.ok(application.querySelector('[aria-label="영어 방문상담 예약 장소 본관"]'));
    const choices = [...document.querySelectorAll('button[aria-label^="영어 상담 결과 "]')].filter(button => button.hasAttribute('aria-pressed'));
    assert.equal(choices.length, 5);
    assert.ok(choices.every(button => button.disabled), 'a missing appointment cannot be bypassed by completing the visit');
    assert.match(document.getElementById('registration-application-consultation_result').textContent, /예약 일시와 장소/);
    assert.equal(application.querySelector('[aria-label="영어 상담 정보 저장"]').disabled, true,
      'a persisted application does not bypass required appointment facts');
    assert.equal(writes.length, 0);
    assert.equal(visitCancellations.length, 0);
    assert.equal(networkAttempts, networkBefore, 'showing the booking controls must not save or notify');
  } finally { await ui.close(); }
});

test('registration detail keeps the status inside the subject tab only, with separate step navigation', async () => {
  const ui = await mount(structuredClone(state.caseDetails['fixture-task-dual-test']));
  try {
    const strip = document.querySelector('[data-registration-subject-toolbar]');
    const selected = strip.querySelector('[role="tab"][aria-selected="true"]');
    assert.match(selected.textContent, /레벨테스트 신청/);
    assert.equal(strip.querySelectorAll('[data-registration-workflow-status]:not([role=tab] *)').length, 0,
      'there must be no second readout next to the subject tabs');
    assert.ok(document.querySelector('ol[aria-label="과목별 등록 진행 상황"] button'));
  } finally { await ui.close(); }
});

test('inquiry date is a Korean TIPS date and time picker in an appointment case', async () => {
  const ui = await mount(structuredClone(state.caseDetails['fixture-task-dual-test']));
  try {
    const inquiry = document.querySelector('[data-common-field="inquiry-at"]');
    assert.ok(inquiry);
    assert.equal(inquiry.matches('input[type="datetime-local"]'), false, 'a native datetime-local opens a browser-specific calendar');
    assert.equal(inquiry.querySelectorAll('button[aria-haspopup="dialog"]').length, 1);
    assert.match(inquiryPicker().trigger.getAttribute('aria-label'), /^문의일시: 2026\.07\.12 09:00$/);
    assert.equal(document.querySelectorAll('[data-registration-application-mode] input[type=date], [data-registration-application-mode] input[type=datetime-local]').length, 0);
  } finally { await ui.close(); }
});

async function mountCreate(inquiryAt = '') {
  const { root, flush, close } = createTestRoot();
  const { RegistrationApplicationCreate } = loadNotificationComponent('src/features/tasks/registration-application-create.tsx');
  const changes = [];
  const partials = [];
  const props = {
    onInquiryPartialChange: partial => partials.push(partial),
    form: { type: 'registration', subject: '영어', registration: { inquiryAt } },
    draft: { subjectPlans: { 영어: 'inquiry' } },
    persistence: { mode: 'canonical_inquiry' },
    disabled: false,
    onRegistrationFieldChange(field, value) {
      changes.push([field, value]);
      render(value);
    },
  };
  function render(value) {
    props.form.registration.inquiryAt = value;
    root.render(createElement('form', { onSubmit: (event) => { event.preventDefault(); assert.fail('unexpected submit'); } },
      createElement(RegistrationApplicationCreate, props)));
  }
  await flush(() => render(inquiryAt));
  return { flush, close, changes, partials, render, props };
}

function inquiryPicker() {
  const group = document.querySelector('[data-common-field="inquiry-at"]');
  return {
    group,
    trigger: group.querySelector('button[aria-haspopup="dialog"]'),
    clear: () => group.querySelector('button[aria-label="문의일시 지우기"]'),
  };
}

function pickerPanel(trigger) {
  return document.getElementById(trigger.getAttribute('aria-controls'));
}

async function openMinuteInput(ui, trigger = inquiryPicker().trigger, label = '문의일시') {
  await ui.flush(() => { trigger.focus(); trigger.click(); });
  const panel = pickerPanel(trigger);
  assert.equal(panel.getAttribute('aria-label'), label + ' 선택');
  const input = panel.querySelector(`input[type="text"][aria-label="${label} 시각 직접 입력"]`);
  assert.ok(input, 'accept a new minute outside the ten-minute list');
  assert.equal(input.inputMode, 'numeric');
  assert.equal(input.closest('[role="listbox"]'), null);
  assert.equal(panel.querySelector('input:is([type=time],[type=date],[type=datetime-local])'), null);
  const apply = panel.querySelector(`button[aria-label="${label} 적용"]`);
  assert.equal(apply.type, 'button');
  const enter = (value) => ui.flush(() => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
  return { panel, input, apply, enter };
}

test('inquiry keeps local wall times, converts explicit offsets to Seoul and round-trips every minute', () => {
  const { toRegistrationInquiryDateTimeLocal: local } = loadNotificationComponent('src/features/tasks/registration-application-inquiry-fields.tsx');
  for (let minute = 0; minute < 1440; minute++) {
    const time = [Math.floor(minute / 60), minute % 60].map(value => String(value).padStart(2, '0')).join(':');
    const wall = '2026-01-01T' + time;
    assert.equal(local(wall), wall);
    assert.equal(local(seoulDateTimeInputToIso(wall)), wall);
  }
  assert.equal(local('2025-12-31T15:47:59.789Z'), '2026-01-01T00:47');
  assert.equal(local('2026-01-01 00:47:11+09'), '2026-01-01T00:47');
  assert.equal(local('2025-12-31T11:47:00-0400'), '2026-01-01T00:47');
  assert.equal(local('2026-01-01T00:47:00+09:00'), '2026-01-01T00:47');
  assert.equal(local('2026-01-01 00:47:11'), '2026-01-01T00:47');
  assert.equal(local('2026-01-01T09:00'), '2026-01-01T09:00');
  for (const value of [null, undefined, '', '0000-01-01', '2026-02-30T09:00Z', '2026-11-03T10:10:60']) {
    assert.equal(local(value), '', String(value));
  }
});

test('new inquiry accepts exact minutes in either order, keeps incomplete drafts local and clears both halves', async () => {
  const before = networkAttempts;
  const ui = await mountCreate();
  try {
    const { trigger, clear } = inquiryPicker();
    const minute = await openMinuteInput(ui);
    assert.equal(minute.apply.disabled, true);
    await minute.enter('00:47');
    assert.equal(minute.apply.disabled, true);
    assert.equal(ui.partials.at(-1), true);
    assert.deepEqual(ui.changes, [], 'no date is inferred for a time-only draft');
    const day = minute.panel.querySelector('[role="grid"] button[data-day$="-15"]');
    assert.ok(day);
    const key = day.dataset.day;
    await ui.flush(() => day.click());
    assert.equal(minute.apply.disabled, false);
    assert.deepEqual(ui.changes, [], 'clicking a day does not submit the form');
    await ui.flush(() => minute.apply.click());
    assert.equal(document.activeElement, trigger);
    assert.equal(trigger.textContent, key.replaceAll('-', '.') + ' 00:47');
    assert.deepEqual(ui.changes, [['inquiryAt', key + 'T00:47']]);
    await ui.flush(() => clear().click());
    assert.equal(clear(), null);
    assert.equal(document.activeElement, trigger);
    assert.equal(trigger.getAttribute('aria-label'), '문의일시: 날짜와 시각 선택');
    assert.deepEqual(ui.changes.at(-1), ['inquiryAt', '']);

    const second = await openMinuteInput(ui);
    await ui.flush(() => second.panel.querySelector('[role="grid"] button[data-day$="-15"]').click());
    assert.equal(ui.changes.length, 2, 'no time is inferred for a date-only draft');
    assert.equal(ui.partials.at(-1), true);
    assert.equal(second.apply.disabled, true);
    for (const value of ['23:59:01', '24:00', '23:6', '23:60', 'aa0047']) {
      await second.enter(value);
      assert.equal(second.input.getAttribute('aria-invalid'), 'true');
      assert.equal(second.apply.disabled, true);
      assert.equal(ui.changes.length, 2);
    }
    await second.enter('2359');
    const enter = new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    await ui.flush(() => second.input.dispatchEvent(enter));
    assert.equal(enter.defaultPrevented, true, 'applying a minute cannot submit the surrounding registration form');
    assert.deepEqual(ui.changes.slice(2), [['inquiryAt', key + 'T23:59']]);
    assert.equal(networkAttempts, before);
  } finally { await ui.close(); }
});

test('inquiry editing remains limited to staff and admins, including the clear and minute controls', async () => {
  const before = networkAttempts;
  const ui = await mount(structuredClone(state.caseDetails['fixture-task-dual-test']));
  try {
    for (const [viewer, editable] of [['staff', true], ['assistant', false], ['science_teacher', false], ['english_admin', true]]) {
      const { viewerId, viewerRole } = state.viewers[viewer];
      Object.assign(ui.props, { viewerId, viewerRole });
      await ui.flush(() => ui.props.onFocusTrack(ui.ids[0]));
      const { trigger, clear } = inquiryPicker();
      for (const button of [trigger, clear()]) assert.equal(button.disabled, !editable, viewer);
      await ui.flush(() => trigger.click());
      assert.equal(Boolean(pickerPanel(trigger)?.querySelector('input[aria-label="문의일시 시각 직접 입력"]')), editable, viewer);
      if (editable) await ui.flush(() => document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    }
    assert.equal(ui.dirty(), false);
    assert.equal(networkAttempts, before);
  } finally { await ui.close(); }
});

test('date-only and time-only imports stay incomplete, and invalid inquiry values never become a timestamp', async () => {
  const ui = await mountCreate('2024-02-29');
  try {
    const { trigger, clear } = inquiryPicker();
    assert.equal(trigger.getAttribute('aria-label'), '문의일시: 2024.02.29 시각 선택');
    assert.equal(trigger.getAttribute('aria-invalid'), 'true');
    assert.equal(ui.partials.at(-1), true);
    assert.deepEqual(ui.changes, []);
    const minute = await openMinuteInput(ui);
    await minute.enter('00:47');
    await ui.flush(() => minute.apply.click());
    assert.deepEqual(ui.changes, [['inquiryAt', '2024-02-29T00:47']]);
    await ui.flush(() => ui.render('07:13'));
    assert.equal(trigger.getAttribute('aria-label'), '문의일시: 날짜 선택 07:13');
    assert.equal(trigger.getAttribute('aria-invalid'), 'true');
    await ui.flush(() => clear().click());
    assert.deepEqual(ui.changes.at(-1), ['inquiryAt', '']);
    assert.equal(clear(), null);
    for (const value of ['2025-02-29', '2026-13-01T00:47', '2026-12-03T24:00', '2026-12-01T00:47garbage', '2026-12-01T00:47+26:00', '12:60', 'bad']) {
      await ui.flush(() => ui.render(value));
      assert.equal(trigger.getAttribute('aria-label'), '문의일시: 날짜와 시각 선택', value);
      assert.equal(seoulDateTimeInputToIso(value), '', value);
    }
    assert.equal(ui.changes.length, 2);
  } finally { await ui.close(); }
});

test('editing an existing exact Seoul minute can be dismissed or applied without changing appointment options', async () => {
  const detail = structuredClone(state.caseDetails['fixture-task-dual-test']);
  detail.task.registration.inquiryAt = '2025-12-31T15:49:00Z';
  const before = networkAttempts;
  const ui = await mount(detail);
  try {
    const { trigger } = inquiryPicker();
    const first = await openMinuteInput(ui);
    assert.equal(first.input.value, '00:49');
    assert.equal(first.panel.querySelector('[role="option"][aria-selected="true"]').textContent, '오전 12:49');
    await first.enter('00:47');
    await ui.flush(() => first.input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    assert.equal(document.activeElement, trigger);
    assert.equal(trigger.getAttribute('aria-label'), '문의일시: 2026.01.01 00:49');
    assert.equal(ui.dirty(), false);
    const second = await openMinuteInput(ui);
    assert.equal(second.input.value, '00:49');
    await second.enter('00:47');
    await ui.flush(() => second.apply.click());
    assert.equal(trigger.getAttribute('aria-label'), '문의일시: 2026.01.01 00:47');
    assert.equal(ui.dirty(), true);
    const bookingTrigger = document.querySelector('[data-appointment-field="scheduled-at"] button[aria-haspopup="dialog"]');
    await ui.flush(() => bookingTrigger.click());
    const booking = pickerPanel(bookingTrigger);
    assert.ok(booking.querySelector('[role="listbox"]'));
    assert.equal(booking.querySelector('input[type="time"]'), null);
    assert.ok(booking.querySelector('input[inputmode="numeric"]'));
    // Keep all booking presets plus an existing out-of-window Seoul minute.
    const [hour, minute] = toSeoulDateTimeDraft(detail.appointments[0].scheduledAt).slice(11).split(':').map(Number);
    const minutes = new Set(Array.from({ length: 73 }, (_, index) => 9 * 60 + index * 10));
    minutes.add(hour * 60 + minute);
    const expected = [...minutes].sort((a, b) => a - b).map(value => {
      const hour = Math.floor(value / 60);
      return `${hour < 12 ? '오전' : '오후'} ${String(hour % 12 || 12).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
    });
    assert.deepEqual([...booking.querySelectorAll('[role="option"]')].map(node => node.textContent), expected);
    assert.equal(detail.task.registration.inquiryAt, '2025-12-31T15:49:00Z');
    assert.equal(networkAttempts, before);
  } finally { await ui.close(); }
});

test('inquiry picker opens at the saved Seoul month, dismisses to its trigger, and selects only a local draft', async () => {
  const detail = structuredClone(state.caseDetails['fixture-task-dual-test']);
  detail.task.registration.inquiryAt = '2025-12-31T15:49:00Z';
  const before = networkAttempts;
  const ui = await mount(detail);
  const { trigger } = inquiryPicker();
  try {
    assert.equal(trigger.getAttribute('aria-label'), '문의일시: 2026.01.01 00:49');
    const { panel } = await openMinuteInput(ui);
    const grid = panel.querySelector('[role="grid"]');
    assert.equal(document.activeElement.dataset.day, '2026-01-01', 'calendar opens with arrow keys ready on the selected day');
    assert.ok(grid, 'calendar shares a portalled dialog with the minute editor');
    assert.equal(grid.getAttribute('aria-label'), '2026년 1월 달력');
    assert.ok(panel.querySelector('button[aria-label="이전 달로 이동"]'));
    assert.ok(panel.querySelector('button[aria-label="다음 달로 이동"]'));
    await ui.flush(() => document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    assert.equal(pickerPanel(trigger), null);
    assert.equal(document.activeElement, trigger);
    assert.equal(ui.dirty(), false);
    const again = await openMinuteInput(ui);
    const day = [...again.panel.querySelectorAll('[role="grid"] button')].find(button => button.textContent === '15');
    await ui.flush(() => day.click());
    assert.equal(ui.dirty(), false);
    await ui.flush(() => again.apply.click());
    assert.equal(trigger.getAttribute('aria-label'), '문의일시: 2026.01.15 00:49');
    assert.equal(ui.dirty(), true);
    assert.equal(detail.task.registration.inquiryAt, '2025-12-31T15:49:00Z');
    assert.equal(networkAttempts, before);
  } finally { await ui.close(); }
});

test('registration appointment date picker opens on the saved booking without a mutation', async () => {
  const ui = await mount(structuredClone(state.caseDetails['fixture-task-dual-test']));
  const before = networkAttempts;
  try {
    const booking = document.querySelector('[data-appointment-field="scheduled-at"]');
    const trigger = booking.querySelector('button[aria-label*="예약 일시"]');
    assert.match(trigger.getAttribute('aria-label'), /2026\.07\.15 \d\d:\d\d/);
    assert.equal(document.getElementById(trigger.getAttribute('aria-describedby')).textContent, '필수 입력');
    await ui.flush(() => { trigger.focus(); trigger.click(); });
    const grid = pickerPanel(trigger).querySelector('[role="grid"]');
    assert.equal(grid?.getAttribute('aria-label'), '2026년 7월 달력');
    assert.equal(grid.querySelector('[aria-selected="true"]')?.textContent, '15');
    await ui.flush(() => document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    await ui.flush();
    assert.equal(document.activeElement, trigger);
    assert.equal(ui.dirty(), false);
    ui.props.initialAppointmentId = 'fixture-missing-stale-level-test';
    await ui.flush(() => ui.props.onFocusTrack(ui.ids[0]));
    assert.equal(Boolean(document.querySelector('[data-appointment-field="scheduled-at"]')), false,
      'a missing explicit calendar link must not open an unrelated level test');
    ui.props.initialAppointmentId = null;
    await ui.flush(() => ui.props.onFocusTrack(ui.ids[0]));
    assert.ok(document.querySelector('[data-appointment-field="scheduled-at"]'),
      'the ordinary detail continues to show its active level test');
    assert.equal(networkAttempts, before);
  } finally { await ui.close(); }
});

test('each inquiry and booking renders one complete date-time trigger with a non-native minute editor', async () => {
  const ui = await mount(structuredClone(state.caseDetails['fixture-task-dual-test']));
  try {
    for (const field of [document.querySelector('[data-common-field=inquiry-at]'), document.querySelector('[data-appointment-field=scheduled-at]')]) {
      const triggers = field.querySelectorAll('button[aria-haspopup=dialog]');
      assert.equal(triggers.length, 1, 'date and time must share one field, even in a narrow grid column');
      const trigger = triggers[0];
      assert.match(trigger.textContent, /2026.*07.*\d{2}.*\d\d:\d\d/);
      await ui.flush(() => { trigger.focus(); trigger.click(); });
      const panel = document.getElementById(trigger.getAttribute('aria-controls'));
      assert.ok(panel.querySelector('[role=grid]'));
      assert.ok(panel.querySelector('input[type=text][inputmode=numeric]'));
      assert.equal(panel.querySelector('input:is([type=datetime-local],[type=date],[type=time])'), null);
      await ui.flush(() => document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
      assert.equal(document.activeElement, trigger);
    }
    assert.equal(ui.dirty(), false);
  } finally { await ui.close(); }
});
test('choosing visit requires a booking for this subject before its consultation application can be saved', async () => {
  const before = networkAttempts;
  const ui = await mount(structuredClone(state.caseDetails['fixture-task-dual-test']));
  try {
    const section = document.getElementById('registration-application-consultation');
    const button = name => [...section.querySelectorAll('button')].find(item => item.textContent === name);
    const save = section.querySelector('[aria-label="영어 상담 정보 저장"]');
    assert.equal(save.disabled, false, 'phone needs only the linked director');
    await ui.flush(() => button('방문상담').click());
    assert.equal(save.disabled, true, 'no empty visit may advance the stage');
    assert.ok(section.querySelector('[data-appointment-field=scheduled-at]'));
    assert.deepEqual([...section.querySelectorAll('[data-appointment-field=place] button')].map(b => b.textContent), ['본관','별관']);
    await ui.flush(() => button('본관').click());
    assert.equal(save.disabled, true);
    await ui.flush(() => button('전화상담').click());
    assert.equal(section.querySelector('[data-appointment-field]'), null);
    assert.equal(save.disabled, false);
    assert.equal(networkAttempts, before);
  } finally { await ui.close(); }
});

test('staff visit requires an available linked director, exact minute and branch, then saves once with calendar readback', async () => {
  const before = networkAttempts;
  const fixtures = loadNotificationComponent('src/features/tasks/registration-track-fixtures.ts');
  let current = structuredClone(state);
  const taskId = 'fixture-task-dual-test';
  const ui = await mount(current.caseDetails[taskId]);
  const appointments = [];
  let reloads = 0;
  consultationWrites.length = 0;
  try {
    const section = document.getElementById('registration-application-consultation');
    const save = section.querySelector('[aria-label="영어 상담 정보 저장"]');
    const firstTrack = current.caseDetails[taskId].tracks[0];
    const otherTrack = structuredClone(current.caseDetails[taskId].tracks[1]);
    ui.props.onAppointmentSaved = (result) => appointments.push(result);
    ui.props.onReload = () => {
      reloads += 1;
      ui.props.detail = current.caseDetails[taskId];
      ui.props.onFocusTrack(firstTrack.id);
    };
    saveConsultation = input => {
      const outcome = fixtures.reduceRegistrationSubjectTrackFixture(current, {
        type: 'saveRegistrationConsultationApplication', requestKey: input.requestKey, payload: input,
      });
      current = outcome.state;
      return outcome.result;
    };
    ui.props.teacherOptions = [];
    await ui.flush(() => ui.props.onFocusTrack(firstTrack.id));
    await ui.flush(() => [...section.querySelectorAll('button')].find(item => item.textContent === '방문상담').click());
    const trigger = section.querySelector('[data-appointment-field=scheduled-at] button[aria-haspopup=dialog]');
    const minute = await openMinuteInput(ui, trigger, '영어 방문상담 예약 일시');
    const day = minute.panel.querySelector('[role="grid"] button[data-day$="-18"]');
    const date = day.getAttribute('data-day');
    await ui.flush(() => day.click());
    assert.equal(minute.apply.disabled, true);
    assert.equal(save.disabled, true);
    await minute.enter('00:47');
    await ui.flush(() => minute.apply.click());
    assert.equal(save.disabled, true);
    await ui.flush(() => section.querySelector('[aria-label="영어 방문상담 예약 장소 별관"]').click());
    assert.equal(save.disabled, true, 'unlinked owner blocks even a complete appointment');
    ui.props.teacherOptions = state.optionData.teachers;
    await ui.flush(() => ui.props.onFocusTrack(firstTrack.id));
    assert.equal(save.disabled, false);
    assert.equal(consultationWrites.length, 0);
    assert.equal(reloads, 0);
    assert.equal(ui.dirty(), true);
    await ui.flush(() => save.click());
    assert.equal(consultationWrites.length, 1);
    const [request] = consultationWrites;
    assert.equal(request.trackId, firstTrack.id);
    assert.equal(request.directorProfileId, firstTrack.directorProfileId);
    assert.equal(request.expectedWorkflowRevision, firstTrack.workflowRevision);
    assert.deepEqual(request.visit, { scheduledAt: date + 'T00:47', place: '별관', appointmentId: null, notificationRevision: null });
    assert.equal(reloads, 1);
    assert.equal(appointments.length, 1);
    const detail = current.caseDetails[taskId];
    const parent = detail.appointments.find(row => row.id === appointments[0].appointmentId);
    assert.equal(parent.scheduledAt, seoulDateTimeInputToIso(date + 'T00:47'));
    assert.equal(parent.place, '별관');
    assert.equal(detail.consultations[0].appointmentId, parent.id);
    assert.equal(detail.consultations[0].status, 'scheduled');
    assert.equal(detail.tracks[0].workflowStatus, 'consultation_requested');
    assert.equal(detail.tracks[1].workflowRevision, otherTrack.workflowRevision);
    assert.equal(detail.tracks[1].workflowStatus, otherTrack.workflowStatus);
    assert.equal(current.externalCallLedger.length, 0);
    assert.deepEqual(appointments[0].notificationJobs, []);
    assert.deepEqual(current.notificationJobs, state.notificationJobs, 'pre-existing synthetic jobs remain unchanged');
    assert.deepEqual(current.notificationTargetHistory, state.notificationTargetHistory);
    assert.equal(ui.dirty(), false);
    assert.equal(section.querySelectorAll('[data-appointment-field]').length, 0);
    assert.ok(document.querySelector('[aria-label="영어 방문 예약 저장"]').disabled);

    // A calendar URL remains bound to the selected appointment and participant
    // even when another subject has a different live visit in the same case.
    const savedVisit = detail.consultations.find(row => row.appointmentId === parent.id);
    const otherVisitId = 'fixture-other-subject-visit';
    const linked = structuredClone(detail);
    linked.appointments.push({ ...parent, id: otherVisitId, place: '본관' });
    linked.consultations.push({
      ...savedVisit, id: 'fixture-other-subject-consultation', appointmentId: otherVisitId,
      trackId: otherTrack.id, directorProfileId: otherTrack.directorProfileId,
    });
    ui.props.detail = linked;
    ui.props.initialAppointmentId = parent.id;
    await ui.flush(() => ui.props.onFocusTrack(firstTrack.id));
    assert.ok(document.querySelector('[aria-label="영어 방문 예약 저장"]'));
    ui.props.initialAppointmentId = otherVisitId;
    await ui.flush(() => ui.props.onFocusTrack(firstTrack.id));
    assert.equal(document.querySelector('[aria-label="영어 방문 예약 저장"]'), null,
      'a cross-subject link cannot fall back to a different booking for the active subject');
    await ui.flush(() => ui.props.onFocusTrack(otherTrack.id));
    assert.ok(document.querySelector('[aria-label="수학 방문 예약 저장"]'));
    assert.equal(document.querySelector('[aria-label="영어 방문 예약 저장"]'), null);
    ui.props.initialAppointmentId = 'fixture-missing-stale-visit';
    await ui.flush(() => ui.props.onFocusTrack(otherTrack.id));
    assert.equal(document.querySelector('[aria-label="수학 방문 예약 저장"]'), null,
      'a missing deep-linked booking cannot fall back to a different current visit');
    assert.equal(consultationWrites.length, 1, 'reading calendar links does not write');
    assert.equal(networkAttempts, before);
  } finally { saveConsultation = undefined; await ui.close(); }
});

test('unsaved visit is scoped to the current subject and explicit discard clears its fields', async () => {
  const ui = await mount(structuredClone(state.caseDetails['fixture-task-dual-test']));
  const before = networkAttempts;
  consultationWrites.length = 0;
  const section = () => document.getElementById('registration-application-consultation');
  const choose = name => [...section().querySelectorAll('button')].find(item => item.textContent === name);
  try {
    await ui.flush(() => choose('방문상담').click());
    await ui.flush(() => choose('별관').click());
    await ui.selectTrack(ui.ids[1]);
    assert.equal(ui.guardCalls(), 1);
    assert.equal(ui.props.focusTrackId, ui.ids[0]);
    assert.equal(choose('별관').getAttribute('aria-pressed'), 'true');
    await ui.confirmNavigation();
    assert.equal(ui.props.focusTrackId, ui.ids[1]);
    assert.equal(choose('전화상담').getAttribute('aria-pressed'), 'true');
    assert.equal(ui.dirty(), false);
    await ui.selectTrack(ui.ids[0]);
    assert.equal(choose('전화상담').getAttribute('aria-pressed'), 'true');
    await ui.flush(() => choose('방문상담').click());
    assert.equal(choose('별관').getAttribute('aria-pressed'), 'false');
    assert.equal(consultationWrites.length, 0);
    assert.equal(networkAttempts, before);
  } finally { await ui.close(); }
});
