import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { createTestModuleCompiler } from './helpers/notification-component-loader.mjs';
import { JSDOM } from 'jsdom';
import { act, createElement, useEffect, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { buildLegacyMakeupApprovalPlan } from '../src/features/makeup-requests/makeup-approval-plan.js';
import { buildSchedulePlanForSave } from '../src/lib/class-schedule-planner.js';

const require = createRequire(import.meta.url), rootPath = path.resolve(import.meta.dirname, '..');
const compile = createTestModuleCompiler();
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
function modules(supabase, overrides, sourceOverrides = {}) {
  const cache = new Map();
  function load(file) {
    if (cache.has(file)) return cache.get(file).exports;
    const runtime = { exports: {} }; cache.set(file, runtime);
    let inputSource = sourceOverrides[path.relative(rootPath, file)] ?? undefined;
    if (file.endsWith('/class-schedule-workspace.tsx')) inputSource = (inputSource ?? readFileSync(file, 'utf8')).replace('  const classScheduleWorkspaceContent = (',
      '  require("@test/observer").observe({ normalizedReadMonthKey, setSelectedLessonScheduleState, selectedLessonScheduleState, normalizedScheduleRefreshNonce, generationPreview, previewLessonSessionGeneration, confirmLessonSessionGeneration, focusedLessonMonthKey, selectedLessonMonthKeys, selectedLessonSessionId, setFocusedLessonMonthKey, lessonPlanBaseline, lessonPlanDraft, lessonPlanForSave, lessonDesignSnapshot, normalizedLessonSessionDraft, normalizedLessonSessionDrafts, lessonDesignSaveError, lessonDesignSaveNotice, updateLessonPlanDraft, setLessonDesignDetail, updateNormalizedLessonSessionDraft, saveNormalizedLessonSession, handleLessonPeriodChange, handleSaveLessonPlan, requestLessonDesignClose, refreshSelectedLessonDetail, setSelectedLessonSessionId, mutationToken: lessonMutationLifecycleRef.current?.capture(selectedRow?.id) });\n  const classScheduleWorkspaceContent = (');
    if (file.endsWith('/class-schedule-workspace.tsx')) inputSource += '\nexport { buildLessonDesignSnapshot as __testBuildLessonDesignSnapshot, buildLessonDesignSessionSummary as __testSummarizePeriods };\n';
    const resolve = (specifier) => {
      if (specifier in overrides) return overrides[specifier];
      if (specifier === '@/lib/supabase' || specifier === '../../lib/supabase.ts') return { supabase };
      if (!specifier.startsWith('.') && !specifier.startsWith('@/')) return require(specifier);
      const base = specifier.startsWith('@/') ? path.join(rootPath, 'src', specifier.slice(2)) : path.resolve(path.dirname(file), specifier);
      const target = [base, `${base}.ts`, `${base}.tsx`, `${base}.js`].find(existsSync);
      assert.ok(target, specifier); return load(target);
    };
    compile(pathToFileURL(file), inputSource)(resolve, runtime, runtime.exports);
    return runtime.exports;
  }
  return (entry) => load(path.join(rootPath, entry));
}
test('schedule loader keeps source replacements and per-case modules isolated', () => {
  const entry = 'src/lib/class-schedule-planner.js';
  const original = () => modules(null, {})(entry);
  const replaced = (source, value) => modules(null, { '@test/value': { value } }, { [entry]: source })(entry);
  const source = 'exports.values = [require("@test/value").value];';
  assert.equal(typeof original().buildSchedulePlanForSave, 'function');
  const first = replaced(source, 'first');
  first.values.push('local change');
  assert.deepEqual(replaced(source, 'second').values, ['second']);
  assert.deepEqual(replaced(source + 'exports.values.push("variant");', 'third').values, ['third', 'variant']);
  assert.equal(typeof original().buildSchedulePlanForSave, 'function');
  assert.equal(original().values, undefined);
});

const id = (n) => `ab000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const academicFilters = { periodId: null, search: '', status: null, subject: null, grade: null, teacher: null, classroom: null, viewMode: 'all' };
const operationsFilters = { termId: null, search: '', subject: null, grade: null, teacher: null, syncGroupId: null };
function academicRow(n) {
  return { id: id(n), title: `수업 ${n}`, fullTitle: `[가] 수업 ${n}`, subject: '수학', subjectAreaKey: '', grade: '고1', term: '',
    teacherNames: ['교사'], teacherSummary: '교사', classroomNames: [], classroomSummary: '', schedule: '',
    status: '수강', statusFilter: '수강', classGroupIds: [id(900)], classGroupNames: ['학기'], classGroupLabel: '학기',
    textbookCount: 1, textbookCatalog: [], textbookTitles: [], textbookSummary: '1권 연결', textbookOverflowCount: 0, textbookScopeLabels: [],
    totalSessions: 1, completedSessions: 2, updatedSessions: 2, delayedSessions: 0, plannedSessions: 2, progressTargetSessions: 1,
    delayedProgressSessions: 0, plannedProgressSessions: 2, progressPercent: 200, progressTargetPercent: 200,
    lastUpdatedAt: '', stateLabel: '계획 완료', latestNoteSummary: '', latestNoteSessionLabel: '', pendingSessionLabels: [], nextSession: null, sessionSummaries: [], searchText: `수업 ${n}` };
}
const operationsRow = (n) => ({ id: id(n), name: `[가] 수업 ${n}`, subject: '수학', grade: '고1', schedule: '', termId: null,
  teacherName: null, termName: null, syncGroupId: null, syncGroupName: null, status: '', updatedAt: null });
function response(domain, request, totalCount = 260, patch = {}) {
  const { p_page: page, p_page_size: pageSize } = request.args;
  const rows = Array.from({ length: Math.min(pageSize, Math.max(0, totalCount - (page - 1) * pageSize)) }, (_, i) =>
    (domain === 'academic' ? academicRow : operationsRow)((page - 1) * pageSize + i + 1));
  return { page, pageSize, totalCount, rows, ...(domain === 'academic' ? {
    resolvedPeriodId: request.args.p_filters.periodId,
    stats: { total: totalCount, managedClassCount: totalCount, totalSessions: totalCount, completedSessions: 520, pendingSessions: 0,
      linkedTextbooks: 260, unlinkedClassCount: 0, noScheduleClassCount: 0, updateNeededClassCount: 0, completedClassCount: 260,
      viewModeCounts: { all: 270, unlinked: 10, unscheduled: 0, update: 0, done: 260 } },
    filterOptions: { periods: [{ value: id(900), label: '학기', isDefault: true }], statuses: ['수강'], subjects: ['수학'], grades: ['고1'], teachers: ['교사'], classrooms: [] },
  } : { stats: { total: totalCount, active: totalCount, draft: 0 }, filterOptions: { terms: [], subjects: ['수학'], grades: ['고1'], teachers: [], syncGroups: [{ value: id(900), label: '그룹' }] },
    syncGroupCounts: [{ groupId: id(900), memberCount: totalCount, representativeClassId: id(999) }] }), ...patch };
}
async function setup(t, domain, initial = {}) {
  const dom = new JSDOM('<div id="root"></div>', { url: `https://test.invalid/admin/${domain === 'academic' ? 'curriculum' : 'class-schedule'}${initial.search || ''}` });
  if (initial.route) dom.window.history.replaceState(null, '', `/admin/${initial.route}${initial.search || ''}`);
  globalThis.window = dom.window; globalThis.document = dom.window.document; globalThis.self = dom.window;
  for (const key of ['HTMLElement', 'Element', 'DocumentFragment', 'MutationObserver', 'CustomEvent', 'Event', 'Node', 'NodeFilter', 'HTMLInputElement']) globalThis[key] = dom.window[key];
  globalThis.getComputedStyle = dom.window.getComputedStyle;
  globalThis.ResizeObserver = class { observe() {} disconnect() {} };
  window.innerWidth = initial.width || 1440;
  window.matchMedia = (media) => ({
    media, matches: media === "(max-width: 767px)" && window.innerWidth < 768,
    addEventListener: (_, handler) => window.addEventListener('resize', handler),
    removeEventListener: (_, handler) => window.removeEventListener('resize', handler),
  });
  window.requestAnimationFrame = (callback) => window.setTimeout(callback, 0);
  window.cancelAnimationFrame = window.clearTimeout; window.scrollTo = () => {};
  window.HTMLElement.prototype.scrollIntoView = () => {};
  window.HTMLElement.prototype.scrollTo = function ({top = 0}) { this.scrollTop = top; };
  // react-dom was loaded before JSDOM; its legacy input-event fallback needs these DOM-only shims.
  window.HTMLElement.prototype.attachEvent = () => {};
  window.HTMLElement.prototype.detachEvent = () => {};
  window.localStorage.setItem('tips.data-table-page-size.v1', JSON.stringify({ 'academic:curriculum': { mode: 'manual', pageSize: initial.pageSize || 10 }, 'operations:class-schedule': { mode: 'manual', pageSize: initial.pageSize || 10 } }));
  const root = createRoot(document.getElementById('root'));
  t.after(async () => {
    await act(async () => root.unmount());
    // Radix restores focus on the next task, while the owning document is still alive.
    await new Promise(resolve => setTimeout(resolve, 0));
    dom.window.close();
  });
  let auth = { user: { id: id(800), app_metadata: { role: 'teacher' } }, role: 'admin', loading: false, session: null, ...initial.auth };
  const requests = []; let selectFailure = false; let authoritativeSessions = null;
  const supabase = { from(table) { return { update(payload) { const pending = Promise.withResolvers(), request = { name: 'update:' + table, args: payload, ...pending }; requests.push(request); const chain = { select() { return chain; }, eq() { return chain; }, order() { return chain; }, limit() { return chain; }, abortSignal() { return chain; }, retry() { return pending.promise; } }; return chain; },
    select(columns) { const request = { name: 'select:' + table, args: columns, filters: {} }; requests.push(request);
      const chain = { eq(column, value) { request.filters[column] = value; return chain; },
        gte(column, value) { request.filters[column + '>='] = value; return chain; },
        lte(column, value) { request.filters[column + '<='] = value; return chain; },
        is(column, value) { request.filters[column + ' is'] = value; return chain; },
        like(column, pattern) { request.filters[column + ' like'] = pattern; return chain; },
        neq(column, value) { request.filters[column + '!='] = value; return chain; },
        in(column, values) { request.filters[column + ' in'] = values; return chain; },
        order() { return chain; }, limit() { return chain; }, abortSignal() { return chain; },
        retry() {
          if (selectFailure) return Promise.resolve({ data: null, error: { message: 'synthetic select failure' } });
          if (table !== 'class_lesson_sessions') return Promise.resolve({ data: null, error: null });
          if ('class_id' in request.filters) {
            // Authoritative re-read: rows another editor may have committed
            // after this editor's bounded snapshot was loaded.
            const rows = (authoritativeSessions || []).filter(row =>
              (!request.filters.origin || row.origin === request.filters.origin)
              && (!('source_schedule_slot_id is' in request.filters)
                || (request.filters['source_schedule_slot_id is'] === null ? row.source_schedule_slot_id == null : row.source_schedule_slot_id === request.filters['source_schedule_slot_id is']))
              && (!('makeup_of_session_id is' in request.filters)
                || (request.filters['makeup_of_session_id is'] === null ? row.makeup_of_session_id == null : row.makeup_of_session_id === request.filters['makeup_of_session_id is']))
              && (!request.filters['session_key like']
                || (request.filters['session_key like'].endsWith('%')
                  ? String(row.session_key || '').startsWith(request.filters['session_key like'].slice(0, -1))
                  : row.session_key === request.filters['session_key like']))
              && (!request.filters['schedule_state!='] || row.schedule_state !== request.filters['schedule_state!='])
              && (!request.filters['session_date in'] || request.filters['session_date in'].includes(row.session_date))
              && (!request.filters['session_date>='] || row.session_date >= request.filters['session_date>='])
              && (!request.filters['session_date<='] || row.session_date <= request.filters['session_date<=']));
            return Promise.resolve({ data: rows.slice(0, 30), error: null });
          }
          const sessions = [...(normalized?.value?.data?.sessions || []), ...(authoritativeSessions || [])];
          const rows = sessions.filter(row => row.makeup_of_session_id === request.filters.makeup_of_session_id);
          return Promise.resolve({ data: rows, error: null });
        } };
      return chain; } }; }, rpc(name, args) {
    const pending = Promise.withResolvers(), request = { name, args, ...pending }; requests.push(request);
    return { then: pending.promise.then.bind(pending.promise), abortSignal(signal) { request.signal = signal; return this; }, retry(enabled) { request.retryEnabled = enabled; return pending.promise; } };
  } };
  let normalized = initial.normalized || { status: 'ready', value: {source: 'legacy', sessions: []} }; // Explicit read-only synthetic backend state; no network.

  let previousSearch = '', params = new URLSearchParams();
  let observed;
  const load = modules(supabase, {
    '@test/observer': { observe(value) { observed = value; } },
    '@/providers/auth-provider': { useAuth: () => auth },
    ...(initial.realSchedule ? {
      '@/features/academic/continuous-class-schedule-runtime-probe': {
        probeContinuousScheduleRuntime: async () => ({ mode: 'ready', version: 1 }),
        resetContinuousScheduleRuntimeProbe() {},
      },
    } : { './use-continuous-class-schedule': { useContinuousClassSchedule: () => normalized } }),
    '@/lib/public-classes-cache-invalidation.js': { invalidatePublicClassesCacheAfterMutation: async () => ({status: 'ready'}) },
    'next/navigation': { useRouter: () => router, usePathname: () => window.location.pathname, useSearchParams: () => {
      if (previousSearch !== window.location.search) { previousSearch = window.location.search; params = new URLSearchParams(previousSearch); } return params;
    } },
  }, initial.sourceOverrides || globalThis.__classScheduleTestSourceOverrides || {});
  const writes = [];
  const router = { replace(url) { writes.push(url); window.history.replaceState(null, '', url); }, push(url) { window.history.pushState(null, '', url); } };
  const useHook = load(`src/features/${domain}/use-${domain}-workspace-data.ts`)[domain === 'academic' ? 'useAcademicWorkspaceData' : 'useOperationsWorkspaceData'];
  const records = load(`src/features/${domain}/records.js`);
  let props = { mode: domain === 'academic' ? 'curriculum' : 'class_schedule', ...(domain === 'academic' ? academicFilters : operationsFilters), cursor: null, ...initial.request }, state, mountKey = 0;
  const Workspace = initial.workspace ? load(`src/features/${domain}/${domain === 'academic' ? 'curriculum' : 'class-schedule'}-workspace.tsx`)[domain === 'academic' ? 'AcademicCurriculumWorkspace' : 'ClassScheduleWorkspace'] : null;
  function Probe(props) {
    const result = useHook(props); useEffect(() => { state = result; });
    const rows = result.data?.page?.rows || [];
    const model = domain === 'academic' ? records.buildCurriculumWorkspaceModel({ precomputedRows: rows, numbered: true })
      : records.buildClassScheduleRouteModel({ classes: rows.map((row) => ({ ...row, teacher: row.teacherName, term_id: row.termId })), numbered: true,
        syncGroupCounts: result.data?.syncGroupCounts, syncGroups: result.data?.filterOptions?.syncGroups?.map((group) => ({ id: group.value, name: group.label })) });
    return createElement('div', null, model.rows.map((row) => createElement('p', { key: row.id }, row.title)));
  }
  const render = async (next = {}) => { props = { ...props, ...next }; await act(async () => {
    const element = createElement(Workspace || Probe, { ...props, key: mountKey });
    root.render(initial.strict ? createElement(StrictMode, null, element) : element);
  }); };
  await render();
  return { requests, render, load, domain, writes, normalized: async (next) => { normalized = next; await render(); }, unmount: async () => act(async () => root.unmount()), get state() { return state; }, get observed() { return observed; }, get props() { return props; },
    numbered: () => requests.filter((request) => request.name.includes('numbered_page')),
    finish: (request, total = 260, patch = {}) => request.resolve({ error: null, data: response(domain, request, total, patch) }),
    auth: async (patch) => { auth = { ...auth, ...patch }; await render(); }, remount: async () => { mountKey++; await render(); },
    setSelectFailure: (value) => { selectFailure = value; },
    setAuthoritativeSessions: (rows) => { authoritativeSessions = rows; },
  };
}

const detail = () => {
  // A saved legacy period is materialized in full, with canonical billing/occupancy
  // fields. A sparse single-row mock would fabricate unsaved historical lessons.
  const schedulePlan = buildSchedulePlanForSave({ className: 'SAFE CURRICULUM', subject: '수학', selectedDays: [1],
    billingPeriods: [{ id: 'period-one', month: 8, label: '8월', startDate: '2026-08-03', endDate: '2026-08-31' }],
    sessions: [] });
  Object.assign(schedulePlan.sessions[0], { id: 'session-one', sessionKey: 'session-one',
    textbookEntries: [{ id: 'entry-one', textbookId: id(700), plan: { start: '1', end: '2', label: '저장 범위' } }] });
  return { classItem: { id: id(999), name: 'SAFE CURRICULUM', subject: '수학', textbookIds: [id(700)],
    schedule: '월화일 17:00-19:00', teacher: '합성 담당', room: '합성 강의실', schedulePlan },
    textbooks: [{ id: id(700), title: '정확한 교재', subject: '수학' }],
    teacherCatalogs: [{id:id(101),name:'합성 담당',subjects:['수학'],isVisible:true}],
    classroomCatalogs: [{id:id(201),name:'합성 강의실',subjects:['수학'],isVisible:true}] };
};
async function resizeLessonWorkspace(width) {
  await act(async () => { window.innerWidth = width; window.dispatchEvent(new window.Event('resize')); });
}

async function editor(t, route = 'class-schedule', width = 1440) {
  const page = await setup(t, 'operations', { workspace: true, width, search: `?lessonDesign=1&classId=${id(999)}&section=lesson-design-board`, route });
  await act(async () => page.requests.find(r => r.name === 'get_operations_class_lesson_design_detail_v1').resolve({error: null, data: detail()}));
  if (page.numbered()[0]) await act(async () => page.finish(page.numbered()[0]));
  return page;
}
function editPlan(page, name) { return act(async () => page.observed.updateLessonPlanDraft(p => ({ ...p, billingPeriods: p.billingPeriods.map((period, index) => index ? period : {...period, color: name}) }))); }

test('legacy month count includes makeup and excludes cancelled lessons, and save preserves entered resources', async t => {
  const page = await editor(t, 'curriculum/lesson-design');
  await act(async () => page.observed.updateLessonPlanDraft(p => ({ ...p, selectedDays:[2,0], sessions:[],
    billingPeriods:[{id:'oct',month:10,label:'10월',startDate:'2026-09-29',endDate:'2026-10-27'}],
    sessionStates:{'2026-10-13':{state:'exception'},'2026-10-18':{state:'exception'},'2026-10-09':{state:'makeup'}},
  })));
  const period = document.querySelector('[id^="lesson-design-period-detail-"]');
  assert.equal(period.querySelector('[data-slot="badge"]').textContent, '8회');
  await act(async () => { void page.observed.handleSaveLessonPlan(); });
  assert.equal(saveRequests(page).length,1, 'missing inherited details do not block an authored date');
  assert.equal(saveRequests(page)[0].args.p_patch.schedule_plan.sessions.find(row => row.date === '2026-10-09').startTime, undefined);
  await act(async () => saveRequests(page)[0].resolve({ data: null, error: { code: 'synthetic_transport', message: 'synthetic unanswered save' } }));
  await act(async () => page.observed.updateLessonPlanDraft(p => ({...p,sessionSchedules:{'2026-10-09':{startTime:'19:20',endTime:'21:20',teacherCatalogId:id(101),classroomCatalogId:id(201)}}})));
  await act(async () => { void page.observed.handleSaveLessonPlan(); });
  assert.equal(saveRequests(page).length,2);
  const makeup = saveRequests(page)[1].args.p_patch.schedule_plan.sessions.find(s => s.date==='2026-10-09');
  assert.equal(makeup.startTime,'19:20'); assert.equal(makeup.classroomCatalogId,id(201));
});
async function refreshDetail(page, next = detail()) { await act(async () => page.observed.setLessonDesignDetail(next)); }
const saveRequests = page => page.requests.filter(r => r.name.startsWith('update:') || r.name.startsWith('save_') || r.name === 'update_class_operational_v1');

function septemberOctoberDetail() {
  const payload = detail();
  Object.assign(payload.classItem, { subject: '영어', schedule: '화목 17:00-19:00' });
  payload.teacherCatalogs = [
    {id:id(101),name:'합성 담당',subjects:['영어'],isVisible:true},
    {id:id(102),name:'다른 합성 담당',subjects:['영어'],isVisible:true},
  ];
  payload.classroomCatalogs = [
    {id:id(201),name:'합성 강의실',subjects:['영어'],isVisible:true},
    {id:id(202),name:'다른 합성 강의실',subjects:['영어'],isVisible:true},
  ];
  payload.classItem.schedulePlan = buildSchedulePlanForSave({ className: 'SAFE CURRICULUM', subject: '영어', selectedDays:[2,4],
    billingPeriods:[
      {id:'september',month:9,label:'9월',startDate:'2026-09-01',endDate:'2026-09-29'},
      {id:'october',month:10,label:'10월',startDate:'2026-10-02',endDate:'2026-10-27'},
    ],
    sessionStates:{'2026-09-24':{state:'exception'}},
    sessionSchedules:{'2026-10-08':{startTime:'16:00',endTime:'18:00',teacherCatalogId:id(102),classroomCatalogId:id(202)}},
    sessions:[],
  });
  for (const row of payload.classItem.schedulePlan.sessions) {
    row.teacherNote = `합성 저장 메모 ${row.date}`;
    row.textbookEntries = [{id:`entry-${row.date}`,textbookId:id(700),plan:{start:row.date,end:row.date,label:`합성 범위 ${row.date}`}}];
  }
  return payload;
}

function pickerTrigger(label, scope = document) {
  const trigger = scope.querySelector(`button[aria-haspopup="dialog"][aria-label^="${label}"]`);
  assert.ok(trigger, `picker for ${label}`);
  return trigger;
}

async function afterPickerClose(trigger) {
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
  assert.equal(document.querySelector('[data-slot="popover-content"]'), null);
  assert.equal(document.activeElement === trigger, true, 'return focus to the opening field');
}

async function chooseLessonMonth(value, label = '추가할 연월') {
  const trigger = pickerTrigger(label);
  assert.equal(trigger.disabled, false);
  const [year, month] = value.split('-').map(Number);
  const distance = year - Number(trigger.value.slice(0, 4));
  await act(async () => trigger.click());
  assert.equal(document.activeElement.getAttribute('aria-pressed'), 'true', 'focus the selected month on open');
  for (let i = 0; i < Math.abs(distance); i++) {
    await act(async () => document.querySelector(`button[aria-label="${distance < 0 ? '이전' : '다음'} 연도"]`).click());
  }
  const option = document.querySelector(`[data-slot="popover-content"] button[aria-label="${year}년 ${month}월"]`);
  assert.ok(option);
  await act(async () => option.click());
  await afterPickerClose(trigger);
  assert.equal(trigger.value, value);
}

async function chooseLessonDate(label, value, selectedLabel = label) {
  const trigger = pickerTrigger(label);
  assert.equal(trigger.disabled, false);
  if (!value) {
    await act(async () => document.querySelector(`button[aria-label="${label} 지우기"]`).click());
    assert.equal(trigger.getAttribute('aria-label'), label);
    assert.equal(document.activeElement === trigger, true);
    return;
  }
  await act(async () => trigger.click());
  const shownMonth = document.querySelector('[data-slot=calendar] button[data-selected-single=true]')?.dataset.day.slice(0, 7);
  if (shownMonth && shownMonth !== value.slice(0, 7)) {
    const direction = shownMonth < value.slice(0, 7) ? '다음' : '이전';
    await act(async () => document.querySelector(`[data-slot=calendar] button[aria-label="${direction} 달로 이동"]`).click());
  }
  const option = document.querySelector(`[data-slot=calendar] button[data-day="${value}"]`);
  assert.ok(option, `calendar option ${value}`);
  assert.equal(option.disabled, false);
  await act(async () => option.click());
  await afterPickerClose(trigger);
  assert.equal(trigger.getAttribute('aria-label'), selectedLabel + ': ' + value.replaceAll('-', '. ') + '.');
}

async function changeInput(label, value) {
  const input = document.querySelector(`input[aria-label="${label}"]`);
  assert.ok(input, `rendered input ${label}`);
  assert.equal(input.disabled, false);
  await act(async () => {
    input.focus();
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set.call(input,value);
    input.dispatchEvent(new window.Event('input',{bubbles:true}));
    input.dispatchEvent(new window.Event('change',{bubbles:true}));
    // React's input plugin was initialized before JSDOM. Exercise its native
    // keyboard fallback too, rather than invoking the component callback.
    input.dispatchEvent(new window.KeyboardEvent('keyup',{key:'1',bubbles:true}));
  });
  assert.equal(input.value,value);
}

async function changeTextarea(textarea, value) {
  assert.ok(textarea, 'rendered memo textarea');
  assert.equal(textarea.disabled, false);
  await act(async () => {
    textarea.focus();
    Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(textarea, value);
    textarea.dispatchEvent(new window.Event('input', { bubbles: true }));
    textarea.dispatchEvent(new window.Event('change', { bubbles: true }));
    textarea.dispatchEvent(new window.KeyboardEvent('keyup', { key: '1', bubbles: true }));
  });
  assert.equal(textarea.value, value);
}

function missingOctoberDetail() {
  const payload = detail();
  Object.assign(payload.classItem, { subject: '영어', schedule: '화목 19:30-21:30' });
  payload.classItem.schedulePlan = buildSchedulePlanForSave({ selectedDays: [2, 4],
    billingPeriods: [
      [4, '2026-04-02', '2026-04-30'], [6, '2026-05-05', '2026-06-02'],
      [6, '2026-06-04', '2026-06-30'], [7, '2026-07-02', '2026-07-30'],
      [8, '2026-08-04', '2026-08-27'], [9, '2026-09-01', '2026-09-29'],
      [11, '2026-11-03', '2026-11-26'], [12, '2026-12-01', '2026-12-24'],
    ].map(([month, startDate, endDate], index) => ({ id: `synthetic-period-${index}`, month, startDate, endDate })),
    sessionStates: { '2026-04-04': { state: 'force_active' }, '2026-04-11': { state: 'force_active' } },
  });
  for (const row of payload.classItem.schedulePlan.sessions) {
    row.teacherNote = `합성 보존 기록 ${row.date}`;
    row.textbookEntries = [{ textbookId: id(700), plan: { label: '합성 학습 기록' } }];
    row.progressStatus = 'done';
  }
  assert.equal(payload.classItem.schedulePlan.sessions.length, 70);
  return payload;
}

test('explicit past month adds October nine with matching billing labels and preserves all seventy saved rows', async t => {
  const payload = missingOctoberDetail(), saved = structuredClone(payload.classItem.schedulePlan);
  const page = await setup(t, 'operations', { workspace: true, route: 'curriculum/lesson-design',
    search: `?lessonDesign=1&classId=${id(999)}&section=lesson-design-periods` });
  await act(async () => page.requests.find(r => r.name === 'get_operations_class_lesson_design_detail_v1').resolve({ error: null, data: payload }));
  if (page.numbered()[0]) await act(async () => page.finish(page.numbered()[0]));
  await chooseLessonMonth('2026-10');
  await act(async () => [...document.querySelectorAll('button')].find(button => button.textContent.trim() === '월 추가').click());
  const october = document.getElementById('lesson-design-period-detail-2026-10');
  assert.ok(october);
  assert.match(october.textContent, /10월/);
  assert.equal(october.querySelector('[data-slot="badge"]').textContent, '9회');
  assert.equal(saveRequests(page).length, 0, 'adding a month only edits the draft');
  await act(async () => { void page.observed.handleSaveLessonPlan(); });
  assert.equal(saveRequests(page).length, 1);
  const request = saveRequests(page)[0], plan = request.args.p_patch.schedule_plan;
  assert.deepEqual(request.args.p_expected_schedule_plan, saved);
  assert.equal(plan.sessions.length, 79);
  for (const original of saved.sessions) assert.deepEqual(plan.sessions.find(row => row.id === original.id), original);
  const added = plan.sessions.filter(row => row.date.startsWith('2026-10'));
  assert.deepEqual(added.map(row => row.date), [1,6,8,13,15,20,22,27,29].map(day => `2026-10-${String(day).padStart(2,'0')}`));
  assert.ok(added.every(row => row.billingLabel === '10월'));
  assert.ok(added.every(row => row.startTime === '19:30' && row.endTime === '21:30'));
  assert.deepEqual(plan.billingPeriods.filter(period => saved.billingPeriods.some(old => old.id === period.id)), saved.billingPeriods);
  const addedPeriod = plan.billingPeriods.find(period => period.id === added[0].billingId);
  assert.deepEqual([addedPeriod.month, addedPeriod.label, addedPeriod.startDate, addedPeriod.endDate], [10, '10월', '2026-10-01', '2026-10-29']);
  assert.equal(plan.sessions.filter(row => row.date.startsWith('2026-11')).length, 8);
  assert.equal(plan.sessions.filter(row => row.date.startsWith('2026-12')).length, 8);
});

test('v1 authored month save keeps raw seventy-row order, whitespace and history through an uncertain response and explicit retry', async t => {
  const payload = missingOctoberDetail();
  payload.classItem.schedulePlan.sessions.reverse();
  payload.classItem.schedulePlan.sessions[0].memo = '  synthetic\n memo  ';
  payload.classItem.schedulePlan.sessions[0].opaqueAudit = { historical: true };
  const saved = structuredClone(payload.classItem.schedulePlan);
  const page = await recoveryEditor(t, payload);
  await page.normalized({ status: 'ready', value: { source: 'legacy', sessions: [],
    effectiveScheduleContext: { version: 1, basicSlots: [], catalogs: { teachers: [], rooms: [] } } } });
  assert.deepEqual(page.observed.lessonPlanForSave.sessions, saved.sessions, 'opening the v1 reader does not materialize weekly predictions');
  await chooseLessonMonth('2026-10');
  await act(async () => [...document.querySelectorAll('button')].find(button => button.textContent.trim() === '월 추가').click());
  await act(async () => { void page.observed.handleSaveLessonPlan(); });
  assert.equal(saveRequests(page).length, 1, page.observed.lessonDesignSaveError);
  const first = saveRequests(page)[0], sent = first.args.p_patch.schedule_plan;
  assert.deepEqual(sent.sessions.slice(0, 70), saved.sessions);
  assert.deepEqual(sent.history, saved.history);
  assert.deepEqual(sent.sessions.slice(70).map(row => row.date), [1,6,8,13,15,20,22,27,29].map(day => `2026-10-${String(day).padStart(2, '0')}`));
  assert.ok(sent.sessions.slice(70).every(row => !Object.hasOwn(row, 'teacherCatalogId') && !Object.hasOwn(row, 'startTime')));
  assert.equal(sent.billingPeriods.at(-1).month, 10);
  assert.equal(sent.sessions.filter(row => row.date.startsWith('2026-11')).length, 8);
  assert.equal(sent.sessions.filter(row => row.date.startsWith('2026-12')).length, 8);
  await act(async () => first.reject(new Error('synthetic response lost')));
  assert.equal(dirty(), true);
  assert.deepEqual(page.observed.lessonPlanForSave, sent);
  await act(async () => { void page.observed.handleSaveLessonPlan(); });
  assert.equal(saveRequests(page).length, 2);
  assert.deepEqual(saveRequests(page)[1].args, first.args, 'uncertain retry retains the identical body, CAS baseline and request key');
});

test('same-date distinct IDs edit only the selected explicit row and preserve sparse same-period peers', async t => {
  const payload = septemberOctoberDetail();
  const source = payload.classItem.schedulePlan.sessions.find(row => row.date === '2026-10-08');
  const peer = { ...source, id: 'synthetic-peer', sessionKey: 'synthetic-peer', memo: ' peer whitespace  ', startTime: '20:00', endTime: '21:00' };
  source.memo = '  selected\n memo  ';
  payload.classItem.schedulePlan.sessions = [peer, source];
  payload.classItem.schedulePlan.sessionSchedules = {};
  const saved = structuredClone(payload.classItem.schedulePlan), page = await recoveryEditor(t, payload);
  await page.normalized({ status: 'ready', value: { source: 'legacy', sessions: [], effectiveScheduleContext: {
    version: 1, basicSlots: [], catalogs: { teachers: payload.teacherCatalogs, rooms: payload.classroomCatalogs },
  } } });
  await act(async () => page.observed.setSelectedLessonSessionId(source.id));
  const details = document.querySelector('button[aria-label="10월 상세 보기"]');
  if (details) await act(async () => details.click());
  const row = [...document.querySelectorAll('[data-lesson-period-session-id]')].find(item => item.dataset.lessonPeriodSessionId === source.id);
  await act(async () => row.querySelector('button').click());
  assert.equal(document.querySelector(`textarea[aria-label="${page.observed.lessonDesignSnapshot.sessions.find(item => item.id === source.id).label} 메모"]`).value, source.memo);
  await changeInput('2026-10-08 시작', '15:30');
  await act(async () => { void page.observed.handleSaveLessonPlan(); });
  assert.equal(saveRequests(page).length, 1, page.observed.lessonDesignSaveError);
  const sent = saveRequests(page)[0].args.p_patch.schedule_plan;
  assert.deepEqual(sent.sessions, [saved.sessions[0], { ...saved.sessions[1], startTime: '15:30' }]);
  assert.deepEqual(sent.billingPeriods, saved.billingPeriods);
  assert.deepEqual(sent.history, saved.history);
  assert.equal(page.observed.lessonDesignSnapshot.sessions.length, 2, 'display never predicts missing weekly rows');
});

test('rolling legacy month generation preserves opaque historical elements at their original array positions', async t => {
  const payload = missingOctoberDetail();
  payload.classItem.schedulePlan.sessions.splice(1, 0, null, 'opaque historical element');
  const saved = structuredClone(payload.classItem.schedulePlan), page = await recoveryEditor(t, payload);
  assert.deepEqual(page.observed.lessonPlanForSave.sessions, saved.sessions);
  await chooseLessonMonth('2026-10');
  await act(async () => [...document.querySelectorAll('button')].find(button => button.textContent.trim() === '월 추가').click());
  await act(async () => { void page.observed.handleSaveLessonPlan(); });
  assert.equal(saveRequests(page).length, 1, page.observed.lessonDesignSaveError);
  const sent = saveRequests(page)[0].args.p_patch.schedule_plan;
  assert.deepEqual(sent.sessions.slice(0, saved.sessions.length), saved.sessions);
  assert.equal(sent.sessions.length, saved.sessions.length + 9);
  assert.deepEqual(sent.history, saved.history);
});

test('month picker distinguishes years, blocks duplicate months and retains the chosen month after rejected date edits', async t => {
  const payload = missingOctoberDetail();
  const page = await setup(t, 'operations', { workspace: true, route: 'curriculum/lesson-design',
    search: `?lessonDesign=1&classId=${id(999)}&section=lesson-design-periods` });
  await act(async () => page.requests.find(r => r.name === 'get_operations_class_lesson_design_detail_v1').resolve({ error: null, data: payload }));
  if (page.numbered()[0]) await act(async () => page.finish(page.numbered()[0]));
  const addButton = () => [...document.querySelectorAll('button')].find(button => button.textContent.trim() === '월 추가');
  assert.equal(pickerTrigger('추가할 연월').value, '2027-01');
  await chooseLessonMonth('2026-11');
  assert.equal(addButton().disabled, true);
  assert.match(document.getElementById('lesson-month-add-error').textContent, /이미 있습니다/);
  assert.equal(page.observed.lessonPlanForSave.sessions.length, 70);
  for (const month of ['2025-10', '2026-10', '2027-01']) {
    await chooseLessonMonth(month);
    assert.equal(addButton().disabled, false);
    await act(async () => addButton().click());
    assert.equal(addButton().disabled, true, 'the same month cannot be added twice');
    const card = document.getElementById(`lesson-design-period-detail-${month}`);
    assert.ok(card);
    assert.ok(pickerTrigger(Number(month.slice(5)) + '월 시작일', card).textContent.startsWith(month.replace('-', '. ') + '.'));
  }
  assert.equal(document.querySelectorAll('button[aria-label^="10월 시작일:"]').length, 2, 'same month in distinct years is supported');
  const start = pickerTrigger('10월 시작일', document.getElementById('lesson-design-period-detail-2026-10'));
  const originalDate = start.getAttribute('aria-label');
  await act(async () => start.click());
  const adjacentPrev = document.querySelector('[data-slot=calendar] button[data-day="2026-09-30"]');
  assert.ok(adjacentPrev && !adjacentPrev.disabled, 'adjacent previous month date is selectable for cross-month billing cycles');
  await act(async () => document.querySelector('[data-slot=calendar] button[aria-label="이전 달로 이동"]').click());
  const outOfBounds = document.querySelector('[data-slot=calendar] button[data-day="2026-08-31"]');
  assert.ok(outOfBounds?.disabled, 'dates before the adjacent previous month stay disabled');
  await act(async () => start.click());
  await afterPickerClose(start);
  // A stale UI event outside adjacent months must still be rejected independently of the calendar restriction.
  const addedId = page.observed.lessonPlanForSave.billingPeriods.find(period => period.startDate === '2026-10-01').id;
  await act(async () => page.observed.handleLessonPeriodChange(addedId, 'startDate', '2027-10-01'));
  assert.equal(start.getAttribute('aria-label'), originalDate);
  assert.match(page.observed.lessonDesignSaveError, /선택한 2026년 10월/);
  assert.equal(saveRequests(page).length, 0);

  await act(async () => page.observed.updateLessonPlanDraft(plan => ({ ...plan,
    billingPeriods: plan.billingPeriods.map(period => period.id === addedId ? { ...period, month: 1, label: '1월' } : period),
  })));
  await act(async () => { void page.observed.handleSaveLessonPlan(); });
  assert.equal(saveRequests(page).length, 0, 'the submit boundary also rejects a mismatched draft');
  assert.match(page.observed.lessonDesignSaveError, /일치해야/);
});

test('legacy October date edits snapshot only two new lessons, preserve stored history and retain a conflicted save for explicit retry', async t => {
  const payload = septemberOctoberDetail(), savedPlan = structuredClone(payload.classItem.schedulePlan);
  const octoberDates = ['2026-10-06','2026-10-08','2026-10-13','2026-10-15','2026-10-20','2026-10-22','2026-10-27'];
  assert.deepEqual(savedPlan.sessions.filter(row=>row.billingId==='october').map(row=>row.date),octoberDates);
  assert.equal(savedPlan.sessions.filter(row=>row.billingId==='september' && row.scheduleState==='active').length,8);
  const page = await setup(t,'operations',{workspace:true,search:`?lessonDesign=1&classId=${id(999)}&section=lesson-design-board`,route:'curriculum/lesson-design'});
  await act(async () => page.requests.find(r=>r.name==='get_operations_class_lesson_design_detail_v1').resolve({error:null,data:payload}));
  if (page.numbered()[0]) await act(async () => page.finish(page.numbered()[0]));
  assert.equal(dirty(),false);
  assert.equal(saveRequests(page).length,0);

  await chooseLessonDate('10월 시작일','2026-10-01');
  await chooseLessonDate('10월 종료일','2026-10-29');
  const draftRows = page.observed.lessonPlanForSave.sessions;
  for (const date of ['2026-10-01','2026-10-29']) {
    const row = draftRows.find(row=>row.date===date);
    assert.ok(row,`new ${date} lesson`);
    assert.deepEqual([row.startTime,row.endTime,row.teacherCatalogId,row.classroomCatalogId],['17:00','19:00',id(101),id(201)],`new ${date} gets a creation-time snapshot`);
    assert.equal(row.scheduleState,'active');
    assert.equal(row.isForced,false);
    assert.equal(row.originalDate,'');
  }

  const openDetails = document.querySelector('button[aria-label="10월 상세 보기"]');
  assert.ok(openDetails);
  await act(async () => openDetails.click());
  const newRow = draftRows.find(row=>row.date==='2026-10-01');
  const rowElement = [...document.querySelectorAll('[data-lesson-period-session-id]')].find(element=>element.dataset.lessonPeriodSessionId===newRow.id);
  assert.ok(rowElement);
  await act(async () => rowElement.querySelector('button').click());
  for (const label of ['시작','종료','선생님','강의실']) {
    const control = document.querySelector(`[aria-label="2026-10-01 ${label}"]`);
    assert.ok(control,`ordinary lesson exposes ${label}`);
    assert.equal(control.disabled,false);
  }
  await changeInput('2026-10-01 종료','19:30');
  assert.equal(page.observed.lessonPlanForSave.sessions.find(row=>row.date==='2026-10-01').endTime,'19:30');
  await changeInput('2026-10-01 종료','19:00');
  await changeInput('2026-10-01 시작','16:30');
  assert.equal(page.observed.lessonPlanForSave.sessions.find(row=>row.date==='2026-10-01').startTime,'16:30');
  await changeInput('2026-10-01 시작','17:00');
  const teacher = document.querySelector('select[aria-label="2026-10-01 선생님"]');
  await act(async () => { teacher.value=id(102); teacher.dispatchEvent(new window.Event('change',{bubbles:true})); });
  assert.equal(page.observed.lessonPlanForSave.sessions.find(row=>row.date==='2026-10-01').teacherCatalogId,id(102));
  await act(async () => { teacher.value=id(101); teacher.dispatchEvent(new window.Event('change',{bubbles:true})); });
  const classroom = document.querySelector('select[aria-label="2026-10-01 강의실"]');
  await act(async () => { classroom.value=id(202); classroom.dispatchEvent(new window.Event('change',{bubbles:true})); });
  assert.equal(page.observed.lessonPlanForSave.sessions.find(row=>row.date==='2026-10-01').classroomCatalogId,id(202));
  await act(async () => { classroom.value=id(201); classroom.dispatchEvent(new window.Event('change',{bubbles:true})); });

  const save = () => [...document.querySelectorAll('button')].find(button=>button.textContent.trim()==='일정 저장');
  assert.ok(save());
  await act(async () => save().click());
  assert.equal(saveRequests(page).length,1,page.observed.lessonDesignSaveError);
  const first = saveRequests(page)[0], sent = first.args.p_patch.schedule_plan;
  assert.equal(first.retryEnabled,false,'the real service explicitly disables SDK mutation retries');
  assert.deepEqual(first.args.p_expected_schedule_plan,savedPlan);
  assert.deepEqual(sent.sessions.filter(row=>row.billingId==='september'),savedPlan.sessions.filter(row=>row.billingId==='september'));
  assert.equal(sent.sessions.find(row=>row.date==='2026-09-24').scheduleState,'exception');
  assert.equal(sent.sessions.find(row=>row.date==='2026-09-29').scheduleState,'active');
  assert.deepEqual(sent.sessions.filter(row=>row.billingId==='october').map(row=>row.date),[...octoberDates,'2026-10-01','2026-10-29']);
  assert.deepEqual(sent.billingPeriods.map(period=>period.id),['september','october']);
  for (const stored of savedPlan.sessions.filter(row=>row.billingId==='october')) {
    const retained = sent.sessions.find(row=>row.date===stored.date);
    assert.deepEqual(retained,stored,`stored ${stored.date} retains identity, occupancy and learning content`);
  }
  for (const date of ['2026-10-01','2026-10-29']) {
    const row = sent.sessions.find(row=>row.date===date);
    assert.deepEqual([row.startTime,row.endTime,row.teacherCatalogId,row.classroomCatalogId],['17:00','19:00',id(101),id(201)]);
    assert.equal(row.scheduleState,'active'); assert.equal(row.isForced,false);
    assert.equal(row.teacherNote,undefined); assert.equal(row.textbookEntries,undefined);
  }
  assert.deepEqual(payload.classItem.schedulePlan,savedPlan,'read payload stays immutable');
  await act(async () => first.resolve({data:null,error:{code:'23P01',message:'timetable_resource_conflict'}}));
  assert.equal(page.observed.lessonDesignSaveError,'일정 확인을 통과하지 못해 저장하지 못했습니다. 입력은 유지되었습니다. 일정 정보를 확인해 주세요.');
  assert.equal(dirty(),true);
  assert.equal(saveRequests(page).length,1,'a conflict must not trigger an automatic write');
  assert.equal(page.observed.lessonPlanForSave.sessions.filter(row=>row.billingId==='october').length,9);
  await act(async () => save().click());
  assert.equal(saveRequests(page).length,2,'only the explicit retry issues another write');
  assert.deepEqual(saveRequests(page)[1].args,first.args,'identical retry retains payload, expected plan and request key');
});

function legacyRecoveryDetail({ firstState = 'skipped', blankDates = [] } = {}) {
  const payload = septemberOctoberDetail();
  payload.classItem.schedule = '화 17:00-19:00\n목 17:00-19:00';
  payload.classItem.schedulePlan = buildSchedulePlanForSave({
    className: 'SAFE CURRICULUM', subject: '영어', selectedDays: [2, 4],
    billingPeriods: [
      { id: 'september', month: 9, label: '9월', startDate: '2026-09-01', endDate: '2026-09-29' },
      { id: 'october', month: 10, label: '10월', startDate: '2026-10-01', endDate: '2026-10-29' },
    ],
    sessionStates: { '2026-09-24': { state: 'exception' }, '2026-10-01': { state: firstState } },
    sessionSchedules: Object.fromEntries(blankDates.map(date => [date, {
      startTime: '', endTime: '', teacherCatalogId: '', classroomCatalogId: '',
    }])),
    sessions: [],
  });
  for (const row of payload.classItem.schedulePlan.sessions) {
    row.teacherNote = `합성 보존 메모 ${row.date}`;
    row.textbookEntries = [{ id: `saved-${row.date}`, textbookId: id(700), plan: {
      start: row.date, end: row.date, label: `합성 보존 범위 ${row.date}`,
    } }];
  }
  return payload;
}

async function recoveryEditor(t, payload, initial = {}) {
  const page = await setup(t, 'operations', { workspace: true,
    search: `?lessonDesign=1&classId=${id(999)}&section=lesson-design-board`, route: 'curriculum/lesson-design', ...initial });
  await act(async () => page.requests.filter(request => request.name === 'get_operations_class_lesson_design_detail_v1').at(-1)
    .resolve({ error: null, data: payload }));
  if (page.numbered()[0]) await act(async () => page.finish(page.numbered()[0]));
  return page;
}

function restoredOctoberReadDetail() {
  const payload = legacyRecoveryDetail();
  const plan = buildSchedulePlanForSave({ ...payload.classItem.schedulePlan,
    sessionStates: { '2026-09-24': { state: 'exception' },
      '2026-10-01': { state: 'skipped' }, '2026-10-06': { state: 'exception' } },
  });
  // The correction producer restores state while retaining the materialized
  // identity and old ordinals. Reproduce its fresh read, rather than editing a
  // boundary and letting the planner create a new October 1 session.
  const restored = plan.sessions.find(row => row.date === '2026-10-01');
  restored.id = 'session:2026-10-01:october:skipped';
  restored.sessionKey = restored.id;
  Object.assign(restored, { state: 'active', scheduleState: 'active', sessionNumber: null, isForced: false });
  plan.sessionStates['2026-10-01'] = { state: 'active' };
  plan.history = [{ id: 'saved-history', savedAt: '2026-10-02T00:00:00Z', summary: '합성 저장 이력' }];
  for (const row of plan.sessions) {
    Object.assign(row, { startTime: '17:00', endTime: '19:00', teacherCatalogId: id(101), classroomCatalogId: id(201),
      publicNote: `합성 공지 ${row.date}`, teacherNote: `합성 보존 메모 ${row.date}`,
      textbookEntries: [{ id: `saved-${row.date}`, textbookId: id(700), plan: {
        start: row.date, end: row.date, label: `합성 보존 범위 ${row.date}`,
      } }],
    });
  }
  payload.classItem.schedulePlan = plan;
  return payload;
}

test('fresh persisted restored October lesson displays materialized ordinals without changing save or history identities', async t => {
  const payload = restoredOctoberReadDetail(), savedPlan = structuredClone(payload.classItem.schedulePlan);
  const rawOrdinals = [null, null, 1, 2, 3, 4, 5, 6, 7];
  const displayOrdinals = [1, null, 2, 3, 4, 5, 6, 7, 8];
  const octoberRows = savedPlan.sessions.filter(row => row.billingId === 'october');
  assert.equal(savedPlan.billingPeriods.find(period => period.id === 'october').startDate, '2026-10-01');
  assert.deepEqual(octoberRows.map(row => row.sessionNumber), rawOrdinals);
  const page = await recoveryEditor(t, payload, { route: 'curriculum',
    search: `?lessonDesign=1&classId=${id(999)}&section=lesson-design-periods&returnTo=%2Fadmin%2Fcurriculum`,
  });
  const initialSavePlan = structuredClone(page.observed.lessonPlanForSave);
  const readOnlyState = ({ expectedSaves = 0, savePlan = initialSavePlan } = {}) => {
    assert.equal(dirty(), false, 'a fresh read or detail selection does not author a schedule edit');
    assert.equal(saveRequests(page).length, expectedSaves, 'display recovery never submits another save');
    assert.deepEqual(page.observed.lessonPlanForSave.sessions, savedPlan.sessions, 'raw save rows retain every stored identity, ordinal and content field');
    assert.deepEqual(page.observed.lessonPlanForSave, savePlan, 'read-only display and selection leave the entire candidate save payload unchanged');
    assert.deepEqual(payload.classItem.schedulePlan, savedPlan, 'RPC detail remains immutable');
    assert.deepEqual(page.observed.lessonPlanDraft.history, savedPlan.history, 'accepted saved history is unchanged');
    assert.ok([...document.querySelectorAll('button')].find(button => button.textContent.trim() === '일정 저장'));
  };
  readOnlyState();
  for (const [index, stored] of octoberRows.entries()) {
    const view = page.observed.lessonDesignSnapshot.sessions.find(row => row.id === stored.id);
    assert.ok(view, `materialized ${stored.date} retains its canonical ID`);
    assert.equal(view.sessionNumber, Number(stored.sessionNumber || 0), 'history matching keeps the canonical stored ordinal');
    assert.equal(view.label, index === 1 ? '휴강' : `${displayOrdinals[index]}회차`);
    assert.equal(view.displaySessionNumber, displayOrdinals[index]);
    assert.equal(view.scheduleStateLabel, index === 1 ? '휴강' : '정상');
    assert.equal(view.teacherNote, stored.teacherNote);
    const cell = document.querySelector(`[data-lesson-calendar-month="2026-10"] [data-lesson-calendar-date="${stored.date}"]`);
    assert.ok(cell);
    assert.equal(cell.dataset.lessonCalendarSessionId, stored.id);
    assert.equal(cell.dataset.lessonCalendarState, stored.scheduleState);
    assert.match(cell.textContent, new RegExp(`${view.label}.*${view.scheduleStateLabel}`));
    assert.equal(cell.textContent.includes(stored.id), false, 'the calendar does not expose a raw identity as a lesson label');
  }
  await resizeLessonWorkspace(390);
  readOnlyState();
  for (const stored of octoberRows) {
    const view = page.observed.lessonDesignSnapshot.sessions.find(row => row.id === stored.id);
    const mobile = [...document.querySelectorAll('[data-lesson-calendar-month="2026-10"] [data-testid="lesson-mobile-session-list"] button')]
      .find(button => button.textContent.includes(view.dateLabel));
    assert.ok(mobile, `mobile ${stored.date} entry`);
    assert.match(mobile.textContent, new RegExp(`${view.label}.*${view.scheduleStateLabel}`));
  }
  await resizeLessonWorkspace(1440);
  readOnlyState();
  const selected = await selectLegacyRecoveryRow(page, '2026-10-01');
  assert.match(selected.querySelector('button').textContent, /1회차.*정상/);
  assert.equal(selected.dataset.lessonPeriodSessionId, octoberRows[0].id);
  for (const [index, stored] of octoberRows.entries()) {
    const element = [...document.querySelectorAll('[data-lesson-period-session-id]')]
      .find(row => row.dataset.lessonPeriodSessionId === stored.id);
    assert.ok(element, `month details retains ${stored.date}`);
    const label = index === 1 ? '휴강' : `${displayOrdinals[index]}회차`;
    const state = index === 1 ? '휴강' : '정상';
    assert.match(element.querySelector('button').textContent, new RegExp(`${label}.*${state}`));
  }
  selected.querySelector('button').focus();
  assert.equal(document.activeElement, selected.querySelector('button'), 'standard focus reaches the retained-identity detail header');
  readOnlyState();
  // The real history producer can use an old ordinal when a legacy log has no
  // session ID. Keep that match on October 8 (stored 1), not October 1 (display 1).
  const records = page.load('src/features/operations/records.js');
  const model = records.buildClassScheduleRouteModel({ classes: [payload.classItem], progressLogs: [
    { id: id(801), class_id: id(999), session_order: 1, teacher_note: '합성 raw 1회차 기록', content: '합성 10월 8일 기록', updated_at: '2026-10-08T10:00:00Z' },
    { id: id(802), class_id: id(999), session_order: 2, teacher_note: '합성 raw 2회차 기록', content: '합성 10월 13일 기록', updated_at: '2026-10-13T10:00:00Z' },
  ] });
  const buildSnapshot = page.load('src/features/operations/class-schedule-workspace.tsx').__testBuildLessonDesignSnapshot;
  const historySnapshot = buildSnapshot(model.rows[0], payload.textbooks, page.observed.lessonPlanForSave);
  assert.equal(historySnapshot.sessions.find(row => row.id === octoberRows[0].id).content, '수업 기록 없음');
  assert.equal(historySnapshot.sessions.find(row => row.dateValue === '2026-10-08').content, '합성 10월 8일 기록');
  assert.equal(historySnapshot.sessions.find(row => row.dateValue === '2026-10-13').content, '합성 10월 13일 기록');
  assert.deepEqual(page.observed.lessonDesignSnapshot.sessions.filter(row => row.monthKey === '2026-09').map(row => row.id),
    savedPlan.sessions.filter(row => row.billingId === 'september').map(row => row.id), 'September materialized history keeps all identities');
  readOnlyState();

  await clickLessonSave();
  assert.equal(saveRequests(page).length, 1, page.observed.lessonDesignSaveError);
  const save = saveRequests(page)[0], submitted = save.args.p_patch.schedule_plan;
  assert.deepEqual(submitted, initialSavePlan, 'explicit mock save receives the pre-existing canonical payload, not display projections');
  assert.deepEqual(save.args.p_expected_schedule_plan, savedPlan);
  assert.deepEqual(submitted.sessions.filter(row => row.billingId === 'october').map(row => row.sessionNumber), rawOrdinals);
  assert.deepEqual(submitted.sessions.filter(row => row.billingId === 'september'), savedPlan.sessions.filter(row => row.billingId === 'september'));
  assert.deepEqual(submitted.history.slice(0, savedPlan.history.length), savedPlan.history, 'normal save appends history without rewriting existing entries');
  assert.equal(submitted.sessions.some(row => Object.hasOwn(row, 'displaySessionNumber') || Object.hasOwn(row, 'label')), false);
  await act(async () => save.resolve({ error: null, data: null }));
  const reread = page.requests.filter(request => request.name === 'get_operations_class_lesson_design_detail_v1').at(-1);
  assert.notEqual(reread, page.requests.find(request => request.name === 'get_operations_class_lesson_design_detail_v1'));
  const freshPayload = structuredClone(payload);
  await act(async () => reread.resolve({ error: null, data: freshPayload }));
  assert.match(page.observed.lessonDesignSaveNotice, /저장했습니다/);
  assert.equal(page.observed.lessonDesignSnapshot.sessions.find(row => row.id === octoberRows[0].id).label, '1회차');
  assert.equal(page.observed.lessonDesignSnapshot.sessions.find(row => row.id === octoberRows[0].id).sessionNumber, 0);
  await page.remount();
  const reload = page.requests.filter(request => request.name === 'get_operations_class_lesson_design_detail_v1').at(-1);
  assert.notEqual(reload, reread, 'a new mount performs a fresh detail read');
  await act(async () => reload.resolve({ error: null, data: structuredClone(freshPayload) }));
  const reloadedSavePlan = structuredClone(page.observed.lessonPlanForSave);
  readOnlyState({ expectedSaves: 1, savePlan: reloadedSavePlan });
  await selectLegacyRecoveryRow(page, '2026-10-01');
  const toggle = () => document.querySelector('button[aria-label^="10월 상세 "]');
  await act(async () => toggle().click());
  assert.equal(toggle().getAttribute('aria-expanded'), 'false');
  await act(async () => toggle().click());
  assert.equal(toggle().getAttribute('aria-expanded'), 'true');
  for (const [index, stored] of octoberRows.entries()) {
    const view = page.observed.lessonDesignSnapshot.sessions.find(row => row.id === stored.id);
    assert.equal(view.label, index === 1 ? '휴강' : `${displayOrdinals[index]}회차`, `reloaded ${stored.date} display`);
    assert.equal(view.sessionNumber, Number(stored.sessionNumber || 0));
    const element = [...document.querySelectorAll('[data-lesson-period-session-id]')].find(row => row.dataset.lessonPeriodSessionId === stored.id);
    assert.ok(element);
    assert.match(element.querySelector('button').textContent, new RegExp(view.label));
  }
  readOnlyState({ expectedSaves: 1, savePlan: reloadedSavePlan });
  assert.deepEqual(freshPayload.classItem.schedulePlan, savedPlan);
});

async function selectLegacyRecoveryRow(page, date) {
  const month = Number(date.slice(5, 7));
  const details = document.querySelector(`button[aria-label^="${month}월 상세 "]`);
  assert.ok(details, `${month}월 details toggle`);
  if (details.getAttribute('aria-expanded') !== 'true') await act(async () => details.click());
  const row = page.observed.lessonPlanForSave.sessions.find(item => item.date === date);
  assert.ok(row, `stored ${date} row`);
  const element = [...document.querySelectorAll('[data-lesson-period-session-id]')]
    .find(item => item.dataset.lessonPeriodSessionId === row.id);
  assert.ok(element, `visible selectable ${date} row`);
  await act(async () => element.querySelector('button').click());
  assert.equal(document.querySelector('[data-lesson-selected-editor="true"]')?.dataset.lessonPeriodSessionId, row.id);
  return document.querySelector('[data-lesson-selected-editor="true"]');
}

function assertLegacyRecoveryFields(date, values) {
  for (const [index, label] of ['시작', '종료', '선생님', '강의실'].entries()) {
    const control = document.querySelector(`[aria-label="${date} ${label}"]`);
    assert.ok(control, `rendered ${date} ${label}`);
    assert.equal(control.disabled, false);
    assert.equal(control.value, values[index]);
  }
}

for (const action of ['unlink', 'tbd', 'active', 'calendar', 'skipped']) {
  test(`PR161: linked makeup ${action} retains the explicitly selected source state`, async t => {
    const payload = legacyRecoveryDetail({ firstState: 'active' });
    const plan = payload.classItem.schedulePlan;
    const source = plan.sessions.find(row => row.date === '2026-10-01');
    Object.assign(source, { state: 'exception', scheduleState: 'exception', makeupDate: '2026-10-02' });
    plan.sessionStates['2026-10-01'] = { state: 'exception', makeupDate: '2026-10-02', memo: 'keep source memo' };
    plan.sessions.push({ id: 'manual-makeup', sessionKey: 'manual-makeup', billingId: source.billingId,
      billingLabel: source.billingLabel, date: '2026-10-02', originalDate: source.date,
      state: 'makeup', scheduleState: 'makeup', sessionNumber: null });
    const saved = structuredClone(plan), page = await recoveryEditor(t, payload);
    const panel = await selectLegacyRecoveryRow(page, source.date);
    if (action === 'calendar') {
      await act(async () => document.querySelector('[data-lesson-calendar-month="2026-10"] [data-lesson-calendar-date="2026-10-01"]').click());
    } else if (action === 'skipped') {
      const button = document.querySelector('button[aria-label$=" 일정 해제"]');
      assert.ok(button, 'explicit selected lesson release'); await act(async () => button.click());
    } else {
      const label = { unlink: '보강 해제', tbd: '미정', active: '정상' }[action];
      const button = [...panel.querySelectorAll('button')].find(item => item.textContent.trim() === label);
      assert.ok(button, label); await act(async () => button.click());
    }
    const expectedState = action === 'unlink' ? 'exception' : ['tbd', 'skipped'].includes(action) ? action : 'active';
    const changed = page.observed.lessonPlanForSave;
    assert.equal(changed.sessions.find(row => row.id === source.id).scheduleState, expectedState);
    assert.equal(changed.sessions.some(row => row.id === 'manual-makeup'), false, 'linked child is removed');
    assert.equal(changed.sessionStates[source.date].makeupDate, '');
    await clickLessonSave();
    assert.equal(saveRequests(page).length, 1, page.observed.lessonDesignSaveError);
    const sent = saveRequests(page)[0].args.p_patch.schedule_plan;
    assert.deepEqual(sent.sessions.find(row => row.id === source.id), { ...source, state: expectedState, scheduleState: expectedState, makeupDate: '' });
    assert.deepEqual(sent.sessions.filter(row => row.id !== source.id), saved.sessions.filter(row => ![source.id, 'manual-makeup'].includes(row.id)));
    assert.deepEqual(sent.billingPeriods, saved.billingPeriods);
  });
}

test('PR161: newly prepended lesson keeps display ordinals out of stored identity and preserves the saved original', async t => {
  const payload = legacyRecoveryDetail({ firstState: 'active' });
  const saved = payload.classItem.schedulePlan;
  const source = saved.sessions.find(row => row.date === '2026-10-06');
  saved.sessions = [source]; saved.billingPeriods = [saved.billingPeriods.find(period => period.id === source.billingId)];
  saved.billingPeriods[0].startDate = '2026-10-06';
  const page = await recoveryEditor(t, payload);
  await act(async () => page.observed.updateLessonPlanDraft(current => ({ ...current,
    billingPeriods: current.billingPeriods.map(period => ({ ...period, startDate: '2026-10-01' })) })));
  const added = page.observed.lessonPlanForSave.sessions.find(row => row.date === '2026-10-01');
  assert.equal(added.sessionNumber, null);
  assert.deepEqual(page.observed.lessonPlanForSave.sessions[0], source);
  const shown = page.observed.lessonDesignSnapshot.sessions.find(row => row.id === added.id);
  assert.doesNotMatch(shown.label, new RegExp(added.id));
  assert.equal(shown.label, '1회차', 'existing presentation ordinals remain display-only');
  assert.equal(shown.displaySessionNumber, 1);
  assert.equal(shown.sessionNumber, 0, 'view model uses its existing no-stored-number sentinel');
  await selectLegacyRecoveryRow(page, added.date); await clickLessonSave();
  assert.equal(saveRequests(page).length, 1, page.observed.lessonDesignSaveError);
  const save = saveRequests(page)[0], sent = structuredClone(save.args.p_patch.schedule_plan);
  assert.equal(sent.sessions.find(row => row.id === added.id).sessionNumber, null);
  assert.equal(sent.sessions.some(row => Object.hasOwn(row, 'displaySessionNumber')), false);
  await act(async () => save.resolve({ error: null, data: null }));
  const read = page.requests.filter(request => request.name === 'get_operations_class_lesson_design_detail_v1').at(-1);
  const freshPayload = structuredClone(payload); freshPayload.classItem.schedulePlan = sent;
  await act(async () => read.resolve({ error: null, data: freshPayload }));
  assert.match(page.observed.lessonDesignSaveNotice, /저장했습니다/);
  assert.deepEqual(page.observed.lessonPlanForSave.sessions, sent.sessions);
  assert.deepEqual(page.observed.lessonPlanForSave.sessions.find(row => row.id === source.id), source);
  const rereadView = page.observed.lessonDesignSnapshot.sessions.find(row => row.id === added.id);
  assert.equal(rereadView.displaySessionNumber, 1);
  assert.equal(rereadView.sessionNumber, 0);
});

async function clickLessonSave() {
  const button = [...document.querySelectorAll('button')].find(item => item.textContent.trim() === '일정 저장');
  assert.ok(button, 'explicit schedule save');
  await act(async () => button.click());
}

test('legacy recovery restores a visible skipped row and cancels another row without rewriting stored history', async t => {
  const payload = legacyRecoveryDetail(), savedPlan = structuredClone(payload.classItem.schedulePlan);
  const savedFirst = savedPlan.sessions.find(row => row.date === '2026-10-01');
  const page = await recoveryEditor(t, payload);
  assert.equal(dirty(), false);
  assert.equal(saveRequests(page).length, 0, 'opening the editor never saves or fills historical dates');
  assert.equal(page.observed.lessonPlanForSave.sessions.find(row => row.date === '2026-10-01').startTime, undefined);
  assert.equal(savedPlan.sessions.filter(row => row.billingId === 'october' && row.scheduleState === 'active').length, 8);

  let selected = await selectLegacyRecoveryRow(page, '2026-10-01');
  assert.match(selected.querySelector('[data-slot="badge"]').textContent, /해제/);
  const normal = [...selected.querySelectorAll('button')].find(button => button.textContent.trim() === '정상');
  assert.ok(normal, 'the stored skipped date has an explicit normal-state action');
  await act(async () => normal.click());
  const restored = page.observed.lessonPlanForSave.sessions.find(row => row.date === '2026-10-01');
  assert.equal(restored.id, savedFirst.id);
  assert.equal(restored.scheduleState, 'active');
  assert.equal(restored.isForced, false);
  assert.equal(restored.originalDate, '');
  const restoredView = page.observed.lessonDesignSnapshot.sessions.find(row => row.id === restored.id);
  assert.equal(restoredView.label, '1회차');
  assert.equal(restoredView.scheduleStateLabel, '정상');
  const restoredCell = document.querySelector('[data-lesson-calendar-month="2026-10"] [data-lesson-calendar-date="2026-10-01"]');
  assert.equal(restoredCell.dataset.lessonCalendarState, 'active');
  assert.match(restoredCell.textContent, /1회차.*정상/);
  assertLegacyRecoveryFields('2026-10-01', ['', '', '', '']);
  assert.equal(saveRequests(page).length, 0, 'restoration only changes the authored state and never fills missing history');

  selected = await selectLegacyRecoveryRow(page, '2026-10-06');
  const cancel = [...selected.querySelectorAll('button')].find(button => button.textContent.trim() === '휴강');
  assert.ok(cancel);
  await act(async () => cancel.click());
  await clickLessonSave();
  assert.equal(saveRequests(page).length, 1, page.observed.lessonDesignSaveError);
  const request = saveRequests(page)[0], sent = request.args.p_patch.schedule_plan;
  assert.equal(request.retryEnabled, false);
  assert.deepEqual(request.args.p_expected_schedule_plan, savedPlan);
  assert.deepEqual(sent.billingPeriods, savedPlan.billingPeriods);
  assert.deepEqual(sent.sessions.map(row => row.date), savedPlan.sessions.map(row => row.date));
  assert.deepEqual(sent.sessions.filter(row => row.billingId === 'september'), savedPlan.sessions.filter(row => row.billingId === 'september'));
  assert.equal(sent.sessions.find(row => row.date === '2026-09-24').scheduleState, 'exception');
  assert.equal(sent.sessions.find(row => row.date === '2026-09-29').scheduleState, 'active');
  for (const stored of savedPlan.sessions.filter(row => row.billingId === 'october')) {
    const actual = sent.sessions.find(row => row.date === stored.date);
    const expected = { ...stored };
    if (stored.date === '2026-10-01') Object.assign(expected, {
      state: 'active', scheduleState: 'active',
    });
    if (stored.date === '2026-10-06') Object.assign(expected, { state: 'exception', scheduleState: 'exception' });
    assert.deepEqual(actual, expected, `${stored.date} retains identity, resources and learning content except the two authored changes`);
  }
  assert.deepEqual(sent.sessions.filter(row => row.billingId === 'october' && row.scheduleState === 'active').map(row => row.sessionNumber), [null, 2, 3, 4, 5, 6, 7, 8], 'stored ordinals are not renumbered by an unrelated state edit');
  assert.deepEqual(payload.classItem.schedulePlan, savedPlan, 'the read payload remains immutable');
});

test('legacy selected defaults repairs only the selected stored blank lesson through its explicit button', async t => {
  const payload = legacyRecoveryDetail({ blankDates: ['2026-10-22', '2026-10-29'] });
  const savedPlan = structuredClone(payload.classItem.schedulePlan), page = await recoveryEditor(t, payload);
  assert.equal(dirty(), false);
  assert.equal(saveRequests(page).length, 0);
  await selectLegacyRecoveryRow(page, '2026-10-29');
  assertLegacyRecoveryFields('2026-10-29', ['', '', '', '']);
  const apply = document.querySelector('button[aria-label="2026-10-29 기본 정보 적용"]');
  assert.ok(apply, 'the blank stored row exposes explicit recovery');
  await act(async () => apply.click());
  assertLegacyRecoveryFields('2026-10-29', ['17:00', '19:00', id(101), id(201)]);
  assert.equal(saveRequests(page).length, 0, 'applying defaults requires a separate save');
  await clickLessonSave();
  assert.equal(saveRequests(page).length, 1, page.observed.lessonDesignSaveError);
  const request = saveRequests(page)[0], sent = request.args.p_patch.schedule_plan;
  assert.deepEqual(request.args.p_expected_schedule_plan, savedPlan);
  assert.deepEqual(sent.billingPeriods, savedPlan.billingPeriods);
  assert.deepEqual(sent.sessions, savedPlan.sessions.map(stored => stored.date === '2026-10-29' ? { ...stored,
      startTime: '17:00', endTime: '19:00', teacherCatalogId: id(101), classroomCatalogId: id(201),
    } : stored), 'only the selected stored row changes, with no extra or duplicate sessions');
  assert.deepEqual(payload.classItem.schedulePlan, savedPlan);
});

test('legacy selected defaults preserves a typed time while filling missing fields and hides recovery once complete', async t => {
  const payload = legacyRecoveryDetail({ blankDates: ['2026-10-22', '2026-10-29'] });
  const savedPlan = structuredClone(payload.classItem.schedulePlan), page = await recoveryEditor(t, payload);
  await selectLegacyRecoveryRow(page, '2026-10-29');
  assertLegacyRecoveryFields('2026-10-29', ['', '', '', '']);
  await changeInput('2026-10-29 시작', '18:00');
  assertLegacyRecoveryFields('2026-10-29', ['18:00', '', '', '']);
  const apply = document.querySelector('button[aria-label="2026-10-29 기본 정보 적용"]');
  assert.ok(apply, 'partial input still allows explicit completion');
  await act(async () => apply.click());
  assertLegacyRecoveryFields('2026-10-29', ['18:00', '19:00', id(101), id(201)]);
  assert.equal(document.querySelector('button[aria-label="2026-10-29 기본 정보 적용"]'), null,
    'complete manually edited details cannot be reapplied with a defaults button');
  assert.equal(saveRequests(page).length, 0, 'completion does not submit a mutation');
  await clickLessonSave();
  assert.equal(saveRequests(page).length, 1, page.observed.lessonDesignSaveError);
  const request = saveRequests(page)[0], sent = request.args.p_patch.schedule_plan;
  assert.deepEqual(request.args.p_expected_schedule_plan, savedPlan);
  assert.deepEqual(sent.billingPeriods, savedPlan.billingPeriods);
  assert.deepEqual(sent.sessions, savedPlan.sessions.map(stored => stored.date === '2026-10-29' ? { ...stored,
    startTime: '18:00', endTime: '19:00', teacherCatalogId: id(101), classroomCatalogId: id(201),
  } : stored), 'the typed time is saved only on the selected date; every other stored row remains unchanged');
  assert.deepEqual(payload.classItem.schedulePlan, savedPlan);
});

test('authored partial past details remain partial and can be saved without occupancy preflight', async t => {
  const payload = legacyRecoveryDetail({ firstState: 'active' });
  const savedPlan = structuredClone(payload.classItem.schedulePlan), page = await recoveryEditor(t, payload);
  await selectLegacyRecoveryRow(page, '2026-10-01');
  await changeInput('2026-10-01 시작', '17:00');
  await clickLessonSave();
  assert.equal(saveRequests(page).length, 1, 'past/incomplete occupancy does not prevent storing the authored row');
  const plan = saveRequests(page)[0].args.p_patch.schedule_plan;
  const target = savedPlan.sessions.find(row => row.date === '2026-10-01');
  assert.deepEqual(plan.sessions.find(row => row.id === target.id), { ...target, startTime: '17:00' });
  assert.deepEqual(plan.sessions.filter(row => row.id !== target.id), savedPlan.sessions.filter(row => row.id !== target.id));
  assert.deepEqual(payload.classItem.schedulePlan, savedPlan);
});

test('lesson-detail team catalog populates the makeup selector and selection preserves entered times on save', async t => {
  const page = await setup(t, 'operations', { workspace: true, search: `?lessonDesign=1&classId=${id(999)}`, route:'curriculum/lesson-design' });
  const payload = detail();
  Object.assign(payload.classItem,{subject:'영어',teacher:'합성 담당',room:'합성 강의실'});
  payload.teacherCatalogs = [{id:id(101),name:'합성 담당',subjects:['영어팀'],isVisible:true}];
  payload.classroomCatalogs = [{id:id(201),name:'합성 강의실',subjects:['영어'],isVisible:true}];
  await act(async () => page.requests.find(r => r.name==='get_operations_class_lesson_design_detail_v1').resolve({error:null,data:payload}));
  await act(async () => page.observed.updateLessonPlanDraft(p => ({...p,selectedDays:[2,0],sessions:[],
    billingPeriods:[{id:'oct',month:10,label:'10월',startDate:'2026-09-29',endDate:'2026-10-27'}],
    sessionStates:{'2026-10-13':{state:'exception'},'2026-10-18':{state:'exception'},'2026-10-09':{state:'makeup'}},
    sessionSchedules:{'2026-10-09':{startTime:'19:20',endTime:'20:20'}},
  })));
  await act(async () => document.querySelector('button[aria-label="2026-10-09 보강"]').click());
  const teacher = document.querySelector('select[aria-label="2026-10-09 선생님"]');
  assert.ok(teacher);
  assert.deepEqual(Array.from(teacher.options).map(o=>[o.value,o.textContent]),[['','선택'],[id(101),'합성 담당']]);
  await act(async () => { teacher.value=id(101); teacher.dispatchEvent(new window.Event('change',{bubbles:true})); });
  await act(async () => { void page.observed.handleSaveLessonPlan(); });
  assert.equal(saveRequests(page).length,1);
  const makeup=saveRequests(page)[0].args.p_patch.schedule_plan.sessions.find(s=>s.date==='2026-10-09');
  assert.equal(makeup.teacherCatalogId,id(101)); assert.equal(makeup.classroomCatalogId,undefined, 'an unselected classroom is not inferred into the write');
  assert.equal(makeup.startTime,'19:20'); assert.equal(makeup.endTime,'20:20');
});

test('schedule-only page exposes one save and return action even for a legacy progress URL', async t => {
  const page = await editor(t, 'curriculum/lesson-design');
  const workspace = document.querySelector('[role="region"][aria-label="일정 편성 작업 영역"]');
  assert.ok(workspace);
  const buttons = [...workspace.querySelectorAll('button')];
  assert.equal(buttons.filter(button => button.textContent.trim() === '일정 저장').length, 1);
  const returns = buttons.filter(button => button.textContent.includes('돌아가기'));
  assert.equal(returns.length, 1);
  assert.equal(workspace.querySelector('[data-testid="lesson-design-mode-tabs"]'), null);
  assert.equal(workspace.querySelector('[data-testid="lesson-progress-dialog"]'), null);
  assert.equal(workspace.querySelector('#lesson-textbook-finder'), null);
  assert.ok(workspace.querySelector('[data-testid="lesson-desktop-calendar"] [data-lesson-calendar-date]'));
  assert.equal(workspace.querySelectorAll('[data-testid="lesson-mobile-session-list"] button').length, 0);
  await resizeLessonWorkspace(390);
  assert.ok(workspace.querySelector('[data-testid="lesson-mobile-session-list"] button'));
  assert.equal(workspace.querySelectorAll('[data-lesson-calendar-date]').length, 0);
  await resizeLessonWorkspace(1440);
  assert.equal(saveRequests(page).length, 0);
  assert.equal(dirty(), false);
  await act(async () => returns[0].click());
  assert.equal(window.location.pathname, '/admin/curriculum');
  assert.equal(saveRequests(page).length, 0);
});

test('schedule-only return keeps an edited draft when the operator continues editing', async t => {
  const page = await editor(t, 'curriculum/lesson-design');
  await editPlan(page, 'UNSAVED SCHEDULE');
  const returnButton = [...document.querySelectorAll('button')].find(button => button.textContent.includes('돌아가기'));
  assert.ok(returnButton);
  await act(async () => { returnButton.focus(); returnButton.click(); });
  const confirmation = document.querySelector('[data-testid="draft-navigation-confirm-dialog"]');
  assert.ok(confirmation);
  const continueButton = [...confirmation.querySelectorAll('button')].find(button => button.textContent === '계속 편집');
  assert.ok(continueButton);
  await act(async () => continueButton.click());
  assert.equal(window.location.pathname, '/admin/curriculum/lesson-design');
  assert.equal(page.observed.lessonPlanDraft.billingPeriods[0].color, 'UNSAVED SCHEDULE');
  assert.equal(dirty(), true);
  assert.equal(saveRequests(page).length, 0);
});

test('calendar: holiday cancellation and linked makeup on the same day are both named', async t => {
  const page = await editor(t, 'curriculum/lesson-design');
  const next = detail();
  next.classItem.schedulePlan = buildSchedulePlanForSave({
    selectedDays: [2, 4, 6],
    billingPeriods: [
      { id: 'september', label: '9월', month: 9, startDate: '2026-09-01', endDate: '2026-10-01' },
      { id: 'october', label: '10월', month: 10, startDate: '2026-10-03', endDate: '2026-10-31' },
    ],
    sessionStates: {
      '2026-09-26': { state: 'exception' },
      '2026-10-10': { state: 'exception', makeupDate: '2026-09-26', makeupMemo: '보강 11:00-13:00' },
    },
    sessions: [],
  });
  await refreshDetail(page, next);
  const cell = document.querySelector('[data-lesson-calendar-date="2026-09-26"]');
  assert.ok(cell);
  assert.match(cell.textContent, /휴강/);
  assert.match(cell.textContent, /보강/);
  assert.match(cell.getAttribute('aria-label'), /휴강.*보강/);
  assert.equal(page.observed.lessonDesignSnapshot.sessions.filter(s => s.dateValue === '2026-09-26').length, 2);
  assert.equal(saveRequests(page).length, 0);
  assert.equal(dirty(), false);
});
async function finishSave(page, data = null, failRead = false) {
  await act(async () => saveRequests(page).at(-1).resolve({error: null, data}));
  const read = page.requests.filter(r => r.name === 'get_operations_class_lesson_design_detail_v1').at(-1);
  await act(async () => failRead ? read.reject(new Error('synthetic read unavailable')) : read.resolve({error: null, data: detail()}));
}
async function normalizedEditor(t, sessionPatch = {}) {
  const page = await editor(t);
  await page.normalized({ status: 'ready', value: { source: 'normalized', data: {scheduleRevision: 1, contentHash: 'safe-hash', sessions: [
    {id: id(600), session_key: 'session-one', session_date: '2026-08-03', session_number: 1, revision: 1, schedule_state: 'active', memo: 'ORIGINAL', ...sessionPatch },
  ]} } });
  await act(async () => page.observed.setSelectedLessonSessionId(id(600)));
  assert.ok(page.observed.normalizedLessonSessionDraft, JSON.stringify(page.observed.lessonDesignSnapshot?.sessions));
  return page;
}

test('normalized display: newly generated October lessons use display ordinals without changing identities', async t => {
  const page = await normalizedEditor(t);
  await act(async () => page.observed.setFocusedLessonMonthKey('2026-10'));
  const sessions = [
    {id:id(650),session_key:'generated-october-a',session_date:'2026-10-02',revision:3,schedule_state:'active',start_time:'19:30:00',end_time:'21:30:00'},
    {id:id(651),session_key:'generated-october-b',session_date:'2026-10-05',revision:4,schedule_state:'active',start_time:'19:30:00',end_time:'21:30:00'},
  ];
  const before = structuredClone(sessions);
  await page.normalized({status:'ready',value:{source:'normalized',data:{scheduleRevision:2,contentHash:'synthetic-october',sessions}}});
  assert.deepEqual(page.observed.lessonDesignSnapshot.sessions.map(row => row.label), ['1회차','2회차']);
  assert.deepEqual(page.observed.lessonDesignSnapshot.sessions.map(row => row.id), sessions.map(row => row.id));
  assert.deepEqual(sessions,before,'read DTO is immutable');
  assert.ok(page.observed.lessonPlanForSave.sessions.every(row => row.sessionNumber == null),'display ordinal never becomes a stored number');
  assert.equal(saveRequests(page).length,0,'read-only projection never writes');
  assert.equal(dirty(),false,'display projection cannot dirty the form');
});

test('normalized display: old month labels retain the successful response range during a new read and failure', async t => {
  const page = await normalizedEditor(t);
  await act(async () => page.observed.setFocusedLessonMonthKey('2026-10'));
  await page.normalized({status:'ready',value:{source:'normalized',data:{scheduleRevision:2,contentHash:'october',sessions:[
    {id:id(650),session_key:'new-october',session_date:'2026-10-02',revision:3,schedule_state:'active'},
  ]}}});
  const labels = () => page.observed.lessonDesignSnapshot.sessions.map(row=>row.label);
  assert.deepEqual(labels(),['1회차']);
  await act(async () => page.observed.setFocusedLessonMonthKey('2026-11'));
  assert.deepEqual(labels(),['1회차'],'previous ready object is not relabelled with the new range');
  await page.normalized({status:'loading'});
  assert.deepEqual(labels(),['1회차']);
  await page.normalized({status:'ready',value:{source:'error',error:{message:'synthetic read failure'}}});
  assert.deepEqual(labels(),['1회차']);
  await page.normalized({status:'ready',value:{source:'normalized',data:{scheduleRevision:2,contentHash:'november',sessions:[
    {id:id(651),session_key:'new-november',session_date:'2026-11-02',revision:1,schedule_state:'active'},
  ]}}});
  assert.deepEqual(page.observed.lessonDesignSnapshot.sessions.map(row=>[row.dateValue,row.label]),[['2026-11-02','1회차']]);
  assert.equal(saveRequests(page).length,0);
});

test('normalized display: synthetic save still uses UUID and revision, never a display ordinal', async t => {
  const page = await normalizedEditor(t);
  await act(async () => page.observed.setFocusedLessonMonthKey('2026-11'));
  await page.normalized({status:'ready',value:{source:'normalized',data:{scheduleRevision:2,contentHash:'november',sessions:[
    {id:id(650),session_key:'new-november',session_date:'2026-11-02',revision:7,schedule_state:'active',start_time:'19:30:00',end_time:'21:30:00'},
  ]}}});
  await act(async () => page.observed.setSelectedLessonSessionId(id(650)));
  await act(async () => page.observed.updateNormalizedLessonSessionDraft({memo:'synthetic only'}));
  await act(async () => { void page.observed.saveNormalizedLessonSession(); });
  const request = saveRequests(page)[0];
  assert.equal(saveRequests(page).length,1);
  assert.equal(request.name,'save_class_lesson_session_v1');
  assert.equal(request.args.p_session_id,id(650));
  assert.equal(request.args.p_expected_revision,7);
  assert.equal(request.args.p_session_date,'2026-11-02');
  assert.doesNotMatch(JSON.stringify(request.args),/displaySession|sessionNumber|session_number/);
  await act(async () => request.resolve({data:null,error:{code:'synthetic_failure',message:'synthetic response only'}}));
  assert.equal(page.observed.normalizedLessonSessionDraft.memo,'synthetic only');
});
const monthRow = key => document.querySelector(`[data-lesson-month="${key}"]`);
const normalizedMonth = async (page, key, sessions) => {
  await act(async () => page.observed.setFocusedLessonMonthKey(key));
  await page.normalized({status:'ready',value:{source:'normalized',data:{scheduleRevision:2,sessions}}});
};
const octoberSession = () => ({id:id(650),session_key:'month-display-october',session_date:'2026-10-02',revision:3,schedule_state:'active'});

test('normalized month display never represents unqueried months as zero',async t=>{
  const page=await normalizedEditor(t);
  await normalizedMonth(page,'2026-10',[octoberSession()]);
  const sidebar=document.querySelector('[data-lesson-period-sidebar]');
  assert.match(sidebar.textContent,/미조회/);
  assert.match(monthRow('2026-08').textContent,/미조회/);
  assert.doesNotMatch(monthRow('2026-08').textContent,/0회/);
  assert.match(monthRow('2026-10').textContent,/1회/);
  const before=structuredClone(page.observed.lessonPlanForSave);
  const query=monthRow('2026-08').querySelector('button');
  await act(async()=>query.click());
  assert.equal(page.observed.focusedLessonMonthKey,'2026-08','unqueried month is a real navigation target');
  assert.deepEqual(page.observed.lessonPlanForSave,before);
  assert.equal(saveRequests(page).length,0);
  assert.equal(dirty(),false);
});

test('normalized month display separates loading, error, retry and confirmed empty from old results',async t=>{
  const page=await normalizedEditor(t);
  await normalizedMonth(page,'2026-10',[octoberSession()]);
  await act(async()=>page.observed.setFocusedLessonMonthKey('2026-11'));
  await page.normalized({status:'loading'});
  assert.match(monthRow('2026-11').textContent,/조회 중/);
  assert.doesNotMatch(monthRow('2026-11').textContent,/0회/);
  assert.match(document.querySelector('[data-lesson-month-feedback]').textContent,/2026.10.*이전 조회/);
  await page.normalized({status:'ready',value:{source:'error',error:{message:'synthetic failure'}}});
  assert.match(monthRow('2026-11').textContent,/조회 오류/);
  assert.doesNotMatch(monthRow('2026-11').textContent,/0회/);
  const nonce=page.observed.normalizedScheduleRefreshNonce;
  await act(async()=>monthRow('2026-11').querySelector('button').click());
  assert.equal(page.observed.normalizedScheduleRefreshNonce,nonce+1);
  await normalizedMonth(page,'2026-11',[]);
  assert.match(monthRow('2026-11').textContent,/0회/);
  assert.match(monthRow('2026-10').textContent,/미조회/,'annual navigation retains the month but never the previous detail count');
  assert.doesNotMatch(monthRow('2026-10').textContent,/1회|0회/);
  assert.match(document.querySelector('[data-lesson-calendar-empty]').textContent,/2026.11.*등록된 일정이 없습니다/);
  assert.equal(saveRequests(page).length,0);
});

test('normalized month display resolves saved cross-month billing ranges across year boundaries without changing stored metadata',async t=>{
  const page=await normalizedEditor(t);
  const next=detail();
  next.classItem.scheduleStorageMode='normalized';
  next.classItem.schedulePlan.billingPeriods=[{id:'legacy-july',label:'7월',startDate:'2026-06-29',endDate:'2026-07-31'},{id:'legacy-year',label:'1월',startDate:'2026-12-28',endDate:'2027-01-29'}];
  await refreshDetail(page,next);
  const storedBefore=structuredClone(page.observed.lessonPlanForSave.billingPeriods);
  await normalizedMonth(page,'2027-01',[{...octoberSession(),session_date:'2027-01-04'}]);
  assert.equal(Boolean(monthRow('2026-06')),false,'old-year metadata cannot leak into selected annual summary');
  assert.equal(Boolean(monthRow('2026-07')),false);
  assert.equal(Boolean(monthRow('2026-12')),false);
  assert.equal(document.querySelectorAll('[data-lesson-month]').length,12);
  assert.match(monthRow('2027-01').textContent,/1회/);
  assert.match(monthRow('2027-01').textContent,/2026.12.28.*2027.01.29/);
  assert.deepEqual(page.observed.lessonPlanForSave.billingPeriods,storedBefore);
  assert.equal(saveRequests(page).length,0);
});

test('normalized month display separates filtered zero and allows recovery without changing month or drafts',async t=>{
 const page=await normalizedEditor(t);
 await normalizedMonth(page,'2026-10',[octoberSession()]);
 const before=structuredClone(page.observed.lessonPlanForSave);
 await act(async()=>page.observed.setSelectedLessonScheduleState('makeup'));
 assert.match(monthRow('2026-10').textContent,/조건 0회/);
 assert.match(document.querySelector('[data-lesson-calendar-empty]').textContent,/현재 조건/);
 const clear=[...document.querySelectorAll('button')].find(b=>b.textContent==='조건 초기화');
 assert.ok(clear);await act(async()=>clear.click());
 assert.equal(page.observed.selectedLessonScheduleState,'all');
 assert.equal(page.observed.focusedLessonMonthKey,'2026-10');
 assert.match(monthRow('2026-10').textContent,/1회/);
 assert.deepEqual(page.observed.lessonPlanForSave,before);
 assert.equal(saveRequests(page).length,0);
});
test('normalized month display first-read failure has no false counts and can retry without an accepted snapshot',async t=>{
 const page=await setup(t,'operations',{workspace:true,search:`?lessonDesign=1&classId=${id(999)}&section=lesson-design-periods`,route:'curriculum/lesson-design',normalized:{status:'loading'}});
 await act(async()=>page.requests.find(r=>r.name==='get_operations_class_lesson_design_detail_v1').resolve({data:detail(),error:null}));
 assert.match(document.querySelector('[data-lesson-month-feedback]').textContent,/조회하고 있습니다/);
 await page.normalized({status:'ready',value:{source:'error',error:{message:'synthetic first failure'}}});
 assert.match(document.querySelector('[data-lesson-month-feedback]').textContent,/조회하지 못했습니다/);
 const sidebar=document.querySelector('[data-lesson-period-sidebar]');
 assert.doesNotMatch(sidebar.textContent,/0회/);
 const retry=[...sidebar.querySelectorAll('button')].find(b=>b.textContent==='다시 조회');
 assert.ok(retry);const nonce=page.observed.normalizedScheduleRefreshNonce;
 await act(async()=>retry.click());assert.equal(page.observed.normalizedScheduleRefreshNonce,nonce+1);
 const requested=page.observed.normalizedReadMonthKey;
 await page.normalized({status:'ready',value:{source:'normalized',data:{scheduleRevision:2,sessions:[]}}});
 assert.match(monthRow(requested).textContent,/0회/);
 assert.equal(saveRequests(page).length,0);
});

test('normalized exception remains a calendar row without counting as an actual lesson', async t => {
  const page = await editor(t, 'curriculum/lesson-design');
  await page.normalized({status:'ready',value:{source:'normalized',data:{scheduleRevision:1,contentHash:'override',sessions:[
    {id:id(600),session_key:'session-one',session_date:'2026-08-03',session_number:1,revision:1,schedule_state:'exception'},
  ]}}});
  const period = monthRow('2026-08');
  assert.equal(period.querySelector('[data-slot="badge"]').textContent, '전체 0회');
  assert.equal(page.observed.lessonDesignSnapshot.sessions.length, 1);
  assert.equal(page.observed.lessonDesignSnapshot.sessions[0].scheduleState, 'exception');
  assert.equal(saveRequests(page).length, 0);
});
test('plan: same-class refreshed source preserves an authored draft', async t => {
  const page = await editor(t); await editPlan(page, 'ADDITIONAL INPUT');
  const next = detail(); next.classItem.schedulePlan.className = 'SERVER REFRESH';
  await refreshDetail(page, next);
  assert.equal(page.observed.lessonPlanDraft.billingPeriods[0].color, 'ADDITIONAL INPUT');
});
test('plan: accepted save preserves input added while pending and failed re-read does not claim write failure', async t => {
  const page = await editor(t); await editPlan(page, 'SUBMITTED');
  await act(async () => { void page.observed.handleSaveLessonPlan(); });
  assert.equal(saveRequests(page).length, 1);
  assert.equal(saveRequests(page)[0].args.p_patch.schedule_plan.billingPeriods[0].color, 'SUBMITTED');
  await editPlan(page, 'ADDED WHILE SAVING');
  await finishSave(page, null, true);
  assert.equal(page.observed.lessonPlanDraft.billingPeriods[0].color, 'ADDED WHILE SAVING');
  assert.match(page.observed.lessonDesignSaveNotice, /저장/);
  assert.match(page.observed.lessonDesignSaveError, /다시 불러/);
  assert.equal(saveRequests(page).length, 1);
});
test('normalized session: real save reaches the service once and preserves edits made while pending', async t => {
  const page = await normalizedEditor(t);
  await act(async () => page.observed.updateNormalizedLessonSessionDraft({memo: 'SUBMITTED'}));
  await act(async () => { void page.observed.saveNormalizedLessonSession(); void page.observed.saveNormalizedLessonSession(); });
  assert.equal(saveRequests(page).length, 1, JSON.stringify({draft: page.observed.normalizedLessonSessionDraft, token: page.observed.mutationToken, error: page.observed.lessonDesignSaveError}));
  await act(async () => page.observed.updateNormalizedLessonSessionDraft({memo: 'ADDITIONAL INPUT'}));
  assert.equal(saveRequests(page)[0].args.p_expected_revision, 1);
  assert.equal(saveRequests(page)[0].args.p_session_date, '2026-08-03');
  await finishSave(page, {revision: 2});
  assert.equal(page.observed.normalizedLessonSessionDrafts[id(600)]?.memo, 'ADDITIONAL INPUT');
});

async function openNormalizedSidebarSession(sessionId, { openDetails = false } = {}) {
  const detailToggle = [...document.querySelectorAll('[data-lesson-period-sidebar] button')]
    .find(button => /상세 보기$/.test(button.getAttribute('aria-label') || ''));
  if (detailToggle) await act(async () => detailToggle.click());
  const rowButton = document.querySelector(`[data-lesson-period-session-id="${sessionId}"] button[aria-pressed]`);
  assert.ok(rowButton, `sidebar row for ${sessionId}`);
  await act(async () => rowButton.click());
  if (openDetails) {
    const detailsToggle = document.querySelector('[data-testid="normalized-lesson-session-details-toggle"]');
    if (detailsToggle?.getAttribute('aria-expanded') === 'false') {
      await act(async () => detailsToggle.click());
    }
  }
}

test('normalized session: rendered memo edit preserves spaces and newlines and leaves both other notes unchanged', async t => {
  const notes = { memo: '  stored\n memo  ', public_note: '\n  public note\n', teacher_note: '  teacher note\n  ' };
  const page = await normalizedEditor(t, notes);
  await openNormalizedSidebarSession(id(600));
  const textarea = document.querySelector('textarea[aria-label="1회차 메모"]');
  assert.equal(textarea?.value, notes.memo, 'the controlled input presents the exact saved note');
  const view = page.observed.lessonDesignSnapshot.sessions.find(row => row.id === id(600));
  assert.equal(view.memo, notes.memo);
  assert.equal(view.publicNote, notes.public_note);
  assert.equal(view.teacherNote, notes.teacher_note);
  const authored = '  submitted\n\n  next line  \n';
  await changeTextarea(textarea, authored);
  assert.equal(page.observed.normalizedLessonSessionDraft.memo, authored, 'the real textarea event updates the raw draft');
  const panel = textarea.closest('[data-lesson-period-session-id]');
  const save = [...panel.querySelectorAll('button')].find(button => button.textContent === '일정 저장');
  assert.ok(save);
  await act(async () => save.click());
  assert.equal(saveRequests(page).length, 1);
  const args = saveRequests(page)[0].args;
  assert.equal(args.p_memo, authored);
  assert.equal(args.p_public_note, notes.public_note, 'an untouched public note is sent byte-for-byte');
  assert.equal(args.p_teacher_note, notes.teacher_note, 'an untouched teacher note is sent byte-for-byte');
  assert.equal(args.p_expected_revision, 1);
  assert.equal(args.p_session_date, '2026-08-03');
  await finishSave(page, { revision: 2 }, true);
  assert.equal(page.observed.normalizedLessonSessionDraft.memo, authored);
  assert.equal(dirty(), false, 'accepted raw text becomes the clean baseline');
});

function dirty() { const event = new window.Event('beforeunload', {cancelable: true}); window.dispatchEvent(event); return event.defaultPrevented; }
async function confirm(text) {
  const dialog = document.querySelector('[data-testid="draft-navigation-confirm-dialog"]'); assert.ok(dialog);
  const button = [...dialog.querySelectorAll('button')].find(b => b.textContent === text); assert.ok(button);
  await act(async () => { button.click(); await new Promise(resolve => setTimeout(resolve, 10)); });
}
for (const route of ['class-schedule', 'curriculum', 'curriculum/lesson-design']) test(`${route}: clean read, revert, protected close and confirmed destination`, async t => {
  const page = await editor(t, route); assert.equal(dirty(), false);
  const original = page.observed.lessonPlanDraft.billingPeriods[0].color;
  await editPlan(page, 'CHANGED'); assert.equal(dirty(), true);
  await editPlan(page, original); assert.equal(dirty(), false);
  await editPlan(page, 'KEEP');
  await act(async () => page.observed.requestLessonDesignClose());
  assert.ok(document.querySelector('[data-testid="draft-navigation-confirm-dialog"]'));
  await confirm('계속 편집'); assert.equal(page.observed.lessonPlanDraft.billingPeriods[0].color, 'KEEP');
  await act(async () => page.observed.requestLessonDesignClose());
  await confirm('변경사항 버리기');
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 50)); });
  assert.equal(window.location.pathname, '/admin/curriculum');
  assert.equal(new URLSearchParams(window.location.search).has('classId'), false);
});
test('plan: submission then revert to old value remains dirty after accepted save; duplicate writes are blocked', async t => {
  const page = await editor(t), original = page.observed.lessonPlanDraft.billingPeriods[0].color;
  await editPlan(page, 'SUBMITTED');
  await act(async () => { void page.observed.handleSaveLessonPlan(); void page.observed.handleSaveLessonPlan(); });
  assert.equal(saveRequests(page).length, 1);
  await editPlan(page, original); assert.equal(dirty(), false);
  await finishSave(page);
  assert.equal(page.observed.lessonPlanDraft.billingPeriods[0].color, original);
  assert.equal(dirty(), true, 'the accepted value changed even though the user reverted before the response');
});
test('normalized session: unchanged/reverted draft is clean and accepted revision is reused', async t => {
  const page = await normalizedEditor(t); assert.equal(dirty(), false);
  await act(async () => page.observed.updateNormalizedLessonSessionDraft({memo: 'EDITED'})); assert.equal(dirty(), true);
  await act(async () => page.observed.updateNormalizedLessonSessionDraft({memo: 'ORIGINAL'})); assert.equal(dirty(), false);
  await act(async () => page.observed.updateNormalizedLessonSessionDraft({memo: 'SUBMITTED'}));
  await act(async () => { void page.observed.saveNormalizedLessonSession(); });
  await finishSave(page, {revision: 2}, true);
  assert.equal(dirty(), false, 'accepted write is clean even when its read fails');
  await act(async () => page.observed.updateNormalizedLessonSessionDraft({memo: 'NEXT'}));
  await act(async () => { void page.observed.saveNormalizedLessonSession(); });
  assert.equal(saveRequests(page).at(-1).args.p_expected_revision, 2);
});
test('normalized read: a loading read must never fall through to a legacy classes update', async t => {
  const page = await normalizedEditor(t); await editPlan(page, 'CONTENT');
  await page.normalized({status: 'loading'});
  await act(async () => { void page.observed.handleSaveLessonPlan(); });
  assert.equal(saveRequests(page).length, 0);
  assert.equal(dirty(), true);
});
test('plan: a response after eight seconds can finish without aborting an already committed save', async t => {
  const page = await editor(t); await editPlan(page, 'SLOW COMMIT');
  const deadlines = [];
  t.mock.method(AbortSignal, 'timeout', ms => {
    const controller = new AbortController(); deadlines.push({ms,controller}); return controller.signal;
  });
  await act(async () => { void page.observed.handleSaveLessonPlan(); });
  const request = saveRequests(page)[0];
  // Advance a deterministic virtual clock past the former browser deadline.
  for (const {ms,controller} of deadlines) if (ms <= 9000) controller.abort(new DOMException('signal timed out','TimeoutError'));
  assert.equal(request.signal.aborted, false, 'a 9-second successful response must remain receivable');
  assert.equal(deadlines[0].ms, 20_000);
  await finishSave(page);
  assert.match(page.observed.lessonDesignSaveNotice, /저장/);
  assert.equal(page.observed.lessonDesignSaveError, '');
});
test('plan: unknown timeout outcome preserves the draft and reuses the identical idempotent request', async t => {
  const page = await editor(t); await editPlan(page, 'RETAINED');
  await act(async () => { void page.observed.handleSaveLessonPlan(); });
  const first = saveRequests(page)[0];
  await act(async () => first.resolve({data:null,error:{code:'',message:'TimeoutError: signal timed out'}}));
  assert.match(page.observed.lessonDesignSaveError, /저장 결과를 확인하지 못했습니다/);
  assert.equal(page.observed.lessonPlanDraft.billingPeriods[0].color, 'RETAINED');
  assert.equal(saveRequests(page).length, 1, 'no automatic mutation retry');
  await act(async () => { void page.observed.handleSaveLessonPlan(); });
  assert.deepEqual(saveRequests(page)[1].args, first.args);
  await finishSave(page);
  assert.equal(page.observed.lessonDesignSaveError, '');
});

test('plan: failed write retains its draft and a retry submits the current values', async t => {
  const page = await editor(t); await editPlan(page, 'RETRY DRAFT');
  await act(async () => { void page.observed.handleSaveLessonPlan(); });
  await act(async () => saveRequests(page)[0].resolve({error: new Error('internal synthetic save error'), data: null}));
  assert.equal(dirty(), true); assert.equal(page.observed.lessonPlanDraft.billingPeriods[0].color, 'RETRY DRAFT');
  assert.match(page.observed.lessonDesignSaveError, /다시 저장/);
  assert.equal(page.observed.lessonDesignSaveError.includes('internal'), false);
  await act(async () => { void page.observed.handleSaveLessonPlan(); });
  assert.equal(saveRequests(page).length, 2);
  assert.equal(saveRequests(page).at(-1).args.p_patch.schedule_plan.billingPeriods[0].color, 'RETRY DRAFT');
});
test('actor: a late accepted save cannot replace the new actor draft or leave dirty protection enabled', async t => {
  const page = await editor(t); await editPlan(page, 'OLD ACTOR');
  await act(async () => { void page.observed.handleSaveLessonPlan(); });
  const oldSave = saveRequests(page)[0];
  await page.auth({user: null, role: null});
  await act(async () => oldSave.resolve({error: null, data: null}));
  assert.equal(dirty(), false); assert.equal(page.observed.lessonPlanDraft, null);
  assert.equal(page.observed.lessonDesignSaveNotice, '');
});
test('normalized session: accepted raw input becomes clean and later authoritative data replaces clean overrides', async t => {
  const page = await normalizedEditor(t);
  await act(async () => page.observed.updateNormalizedLessonSessionDraft({memo: '  submitted  '}));
  await act(async () => { void page.observed.saveNormalizedLessonSession(); });
  await finishSave(page, {revision: 2}, true);
  assert.equal(dirty(), false, 'exact submitted input is accepted when there is no newer edit');
  assert.equal(page.observed.normalizedLessonSessionDraft.memo, '  submitted  ');
  await page.normalized({status: 'ready', value: {source: 'normalized', data: {scheduleRevision: 1, contentHash: 'fresh', sessions: [
    {id: id(600), session_key: 'session-one', session_date: '2026-08-03', session_number: 1, revision: 3, schedule_state: 'active', memo: 'FRESH READ'},
  ]}}});
  assert.equal(page.observed.normalizedLessonSessionDraft.memo, 'FRESH READ');
  assert.equal(dirty(), false);
});
test('normalized schedule: calendar supports 1-click toggle, drag move, release, and read-only teacher boundary', async t => {
  const page = await normalizedEditor(t);
  window.history.replaceState(null, '', `?lessonDesign=1&classId=${id(999)}&section=lesson-design-periods&sessionId=${id(600)}`);await page.render();
  const add = [...document.querySelectorAll('button')].find(b => b.textContent === '월 추가');
  assert.ok(!add || add.disabled, 'normalized schedule must not offer a legacy-only month write');
  assert.equal([...document.querySelectorAll('button')].find(b => b.textContent.trim() === '일정 미리보기'), undefined,
    'normalized header must not show the legacy-divergent 일정 미리보기 button');
  assert.equal([...document.querySelectorAll('button')].find(b => b.textContent.trim() === '회차 추가'), undefined,
    'normalized sidebar must not show the standalone 회차 추가 form');
  const batchSave = document.querySelector('[data-testid="normalized-batch-save-button"]');
  assert.ok(batchSave, 'batch save button is always visible in the header');
  assert.equal(batchSave.disabled, true, 'batch save button is disabled when clean');
  assert.equal(batchSave.textContent.trim(), '일정 저장');
  const cell = document.querySelector('[data-lesson-calendar-date="2026-08-03"]');assert.ok(cell);
  const emptyCell = document.querySelector('[data-lesson-calendar-date="2026-08-04"]');
  assert.equal(emptyCell.tagName, 'BUTTON', 'an empty normalized day matches legacy toggle button');
  assert.equal(emptyCell.getAttribute('aria-label'), '2026-08-04 일정 없음');
  assert.equal(cell.draggable, true);
  await act(async () => cell.click());
  assert.equal(dirty(), true, '1-click toggle drafts normalized schedule state');
  assert.equal(page.observed.normalizedLessonSessionDraft.scheduleState, 'exception');
  assert.deepEqual(page.observed.lessonPlanDraft.sessionStates, {}, 'normalized toggle does not mutate legacy sessionStates');
  // Switching month while dirty is blocked until saved.
  await act(async () => monthRow('2026-09').querySelector('button').click());
  assert.match(page.observed.lessonDesignSaveError, /저장 전 일정 변경/);
  assert.equal(page.observed.focusedLessonMonthKey, '2026-08');
  assert.equal(batchSave.disabled, false);
  await act(async () => batchSave.click());
  assert.equal(saveRequests(page).length, 1);
  assert.equal(saveRequests(page)[0].name, 'save_class_lesson_session_v1');
  assert.equal(saveRequests(page)[0].args.p_session_id, id(600));
  assert.equal(saveRequests(page)[0].args.p_schedule_state, 'exception');
  await act(async () => saveRequests(page)[0].resolve({ data: { revision: 2 }, error: null }));
  const afterSaveRead = page.requests.filter(r => r.name === 'get_operations_class_lesson_design_detail_v1').at(-1);
  await act(async () => afterSaveRead.resolve({ error: null, data: detail() }));
  await page.normalized({ status: 'ready', value: { source: 'normalized', data: { scheduleRevision: 1, contentHash: 'rev2', sessions: [
    { id: id(600), session_key: 'session-one', session_date: '2026-08-03', session_number: 1, revision: 2, schedule_state: 'exception' },
  ] } } });

  // Dragging a session onto another visible date (including outside the month)
  // sets source = 휴강 and target = 보강 in draft with zero immediate RPCs.
  const source = document.querySelector('[data-lesson-calendar-date="2026-08-03"]');
  const target = document.querySelector('[data-lesson-calendar-date="2026-07-31"]');
  assert.ok(source && target);
  await act(async () => {
    const startEvent = new window.Event('dragstart', { bubbles: true, cancelable: true });
    startEvent.dataTransfer = { effectAllowed: '', setData() {} };
    source.dispatchEvent(startEvent);
  });
  await act(async () => {
    const overEvent = new window.Event('dragover', { bubbles: true, cancelable: true });
    overEvent.dataTransfer = { dropEffect: '' };
    target.dispatchEvent(overEvent);
  });
  await act(async () => {
    const dropEvent = new window.Event('drop', { bubbles: true, cancelable: true });
    dropEvent.dataTransfer = { getData: () => '2026-08-03' };
    target.dispatchEvent(dropEvent);
  });
  assert.equal(page.requests.filter(r => r.name === 'save_class_lesson_makeup_pair_v1').length, 0,
    'drag draft must not call makeup pair RPC immediately');
  assert.equal(document.querySelector('[data-lesson-calendar-date="2026-08-03"]').getAttribute('data-lesson-calendar-state'), 'exception');
  assert.equal(document.querySelector('[data-lesson-calendar-date="2026-07-31"]').getAttribute('data-lesson-calendar-state'), 'makeup');
  assert.ok(document.querySelector('[data-lesson-calendar-date="2026-07-31"] [data-slot="badge"]'));

  // Release button sets skipped cleanly without removing the row from view.
  const releaseBtn = document.querySelector('button[aria-label$="일정 해제"]');
  assert.ok(releaseBtn);
  await act(async () => releaseBtn.click());
  assert.equal(page.observed.normalizedLessonSessionDraft.scheduleState, 'skipped');
  assert.ok(document.querySelector('[data-lesson-calendar-date="2026-08-03"]'));
  assert.ok(pickerTrigger('일정 조회·생성 월'));

  // Read-only teacher cannot drag or toggle.
  await page.auth({ role: 'teacher' });
  const teacherPage = await setup(t, 'operations', { workspace: true, auth: { role: 'teacher' }, route: 'curriculum',
    search: `?lessonDesign=1&classId=${id(999)}&section=lesson-design-periods` });
  await act(async () => teacherPage.requests.find(r => r.name === 'get_operations_class_lesson_design_detail_v1').resolve({ error: null, data: detail() }));
  await teacherPage.normalized({ status: 'ready', value: { source: 'normalized', data: { scheduleRevision: 1, contentHash: 'safe', sessions: [
    { id: id(600), session_key: 'session-one', session_date: '2026-08-03', revision: 1, schedule_state: 'active' },
  ] } } });
  const teacherCell = document.querySelector('[data-lesson-calendar-date="2026-08-03"]');
  assert.equal(teacherCell.draggable, false);
  await act(async () => teacherCell.click());
  assert.equal(dirty(), false);
});

test('normalized generation: a late preview from another month cannot authorize current-month creation', async t => {
 const page = await normalizedEditor(t);
 await act(async()=>{void page.observed.previewLessonSessionGeneration();});
 const preview=page.requests.filter(r=>r.name==='preview_class_lesson_session_generation_v1').at(-1);assert.ok(preview);
 await act(async()=>page.observed.setFocusedLessonMonthKey('2026-10'));
 await act(async()=>preview.resolve({error:null,data:{creatableCount:1,existingCount:0,resourceConflictCount:0}}));
 assert.equal(page.observed.generationPreview,null);
});
test('normalized generation: preview and creation each reject same-turn duplicate clicks', async t => {
 const page = await normalizedEditor(t);
 await act(async()=>{void page.observed.previewLessonSessionGeneration();void page.observed.previewLessonSessionGeneration();});
 const previews=page.requests.filter(r=>r.name==='preview_class_lesson_session_generation_v1');assert.equal(previews.length,1);
 await act(async()=>previews[0].resolve({error:null,data:{creatableCount:1,existingCount:0,resourceConflictCount:0}}));
 await act(async()=>{void page.observed.confirmLessonSessionGeneration();void page.observed.confirmLessonSessionGeneration();});
 assert.equal(page.requests.filter(r=>r.name==='generate_class_lesson_sessions_v1').length,1);
});

test('normalized generation previews dates without mutating saved sessions and disables an all-existing confirmation', async t => {
 const page = await normalizedEditor(t);
 const original = page.observed.lessonDesignSnapshot.sessions.map(session => session.id);
 await act(async()=>{void page.observed.previewLessonSessionGeneration();});
 const preview = page.requests.filter(request => request.name === 'preview_class_lesson_session_generation_v1').at(-1);
 const month = preview.args.p_date_from.slice(0,7);
 await act(async()=>preview.resolve({error:null,data:{creatableCount:0,existingCount:1,candidates:[{sessionKey:'existing-key',sessionDate:`${month}-03`,status:'existing'}]}}));
 const list = document.querySelector('[aria-label="일정 생성 미리보기"]');
 assert.ok(list?.textContent.includes(`${month}-03`));
 assert.ok(list.textContent.includes('기존'));
 const button = [...document.querySelectorAll('button')].find(node => node.textContent === '추가할 일정 없음');
 assert.equal(button?.disabled,true);
 assert.deepEqual(page.observed.lessonDesignSnapshot.sessions.map(session => session.id),original);
 assert.equal(page.requests.some(request => request.name === 'generate_class_lesson_sessions_v1'), false);
});

function freezePastCorrectionClock(t) {
  const OriginalDate = globalThis.Date;
  globalThis.Date = class extends OriginalDate {
    constructor(...args) { super(...(args.length ? args : ['2026-10-10T12:00:00Z'])); }
    static now() { return OriginalDate.parse('2026-10-10T12:00:00Z'); }
  };
  t.after(() => { globalThis.Date = OriginalDate; });
}

function pastCorrectionDetail() {
  const payload = legacyRecoveryDetail();
  payload.classItem.status = '수강';
  const plan = payload.classItem.schedulePlan;
  plan.rawPlanMarker = { preserved: ['synthetic', 'original'] };
  plan.billingPeriods[0].rawPeriodMarker = 'preserve this raw period';
  const first = plan.sessions.find(row => row.date === '2026-10-01');
  Object.assign(first, { startTime: '17:00', endTime: '19:00', teacherCatalogId: id(101), classroomCatalogId: id(201), rawLessonMarker: 'preserve target wire fields' });
  plan.sessionSchedules['2026-10-01'] = { startTime: '17:00', endTime: '19:00', teacherCatalogId: id(101), classroomCatalogId: id(201) };
  const sixth = plan.sessions.find(row => row.date === '2026-10-06');
  Object.assign(sixth, { state: 'exception', scheduleState: 'exception', startTime: '17:00', endTime: '19:00', teacherCatalogId: id(101), classroomCatalogId: id(201) });
  plan.sessionStates['2026-10-06'] = { state: 'exception', memo: '' };
  plan.sessions.find(row => row.date === '2026-09-29').unknownOccupancy = { syntheticHistoricalFlag: true };
  return payload;
}

const pastPreviews = page => page.requests.filter(request => request.name === 'preview_past_lesson_state_correction_v1');
const pastCommits = page => page.requests.filter(request => request.name === 'save_past_lesson_state_correction_v1');
const correctionDialog = date => [...document.querySelectorAll('[role="dialog"]')]
  .find(node => node.querySelector(`[aria-label="${date} 정정 사유"]`));
function correctionButton(date, label) {
  const button = [...(correctionDialog(date)?.querySelectorAll('button') || [])].find(node => node.textContent.trim() === label);
  assert.ok(button, `rendered ${label}`);
  return button;
}
async function changeCorrectionField(date, label, value) {
  const control = correctionDialog(date)?.querySelector(`[aria-label="${date} ${label}"]`);
  assert.ok(control, `rendered correction ${label}`);
  await act(async () => {
    control.focus();
    const prototype = control.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype
      : control.tagName === 'SELECT' ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, 'value').set.call(control, value);
    control.dispatchEvent(new window.Event('input', { bubbles: true }));
    control.dispatchEvent(new window.Event('change', { bubbles: true }));
    control.dispatchEvent(new window.KeyboardEvent('keyup', { key: '1', bubbles: true }));
  });
  assert.equal(control.value, value);
}
async function openPastCorrection(page, date = '2026-10-01') {
  await selectLegacyRecoveryRow(page, date);
  const trigger = document.querySelector(`[aria-label="${date} 과거 상태 정정"]`);
  assert.ok(trigger, `eligible raw ${date} has an independent correction action`);
  assert.equal(trigger.disabled, false);
  await act(async () => trigger.click());
  assert.ok(correctionDialog(date), 'the real correction dialog opened');
  return correctionDialog(date);
}
function pastSummary(request, unknownCount = 0, committed = false) {
  return {
    kind: 'past_lesson_state_correction', classId: request.args.p_class_id,
    lessonId: request.args.p_lesson_id, date: request.args.p_session_date,
    expectedState: request.args.p_expected_state, state: request.args.p_schedule_state,
    planHash: 'a'.repeat(64), reviewRequired: !committed && unknownCount > 0,
    unknownOccupancyReviewHash: 'b'.repeat(64), unknownOccupancyCount: unknownCount,
    warnings: unknownCount ? [{ code: 'unknown_occupancy', count: unknownCount }] : [],
    ...(committed ? { requestKey: request.args.p_request_key, outcome: 'applied', notifications: { state: 'not_requested' } } : {}),
  };
}
async function previewPastCorrection(page, date = '2026-10-01', unknownCount = 0) {
  await changeCorrectionField(date, '정정 사유', '  합성 기록의 상태 정정  ');
  await act(async () => correctionButton(date, '정정 내용 확인').click());
  const preview = pastPreviews(page).at(-1);
  assert.ok(preview, 'explicit preview issued one read-only RPC');
  await act(async () => preview.resolve({ error: null, data: pastSummary(preview, unknownCount) }));
  return preview;
}

test('past correction: exact raw plan, required reason and explicit unknown acknowledgement gate one independent commit', async t => {
  freezePastCorrectionClock(t);
  const payload = pastCorrectionDetail(), raw = structuredClone(payload.classItem.schedulePlan);
  const page = await recoveryEditor(t, payload), date = '2026-10-01';
  const original = raw.sessions.find(row => row.date === date);
  await openPastCorrection(page, date);
  const emptyReasonPreview = correctionButton(date, '정정 내용 확인');
  assert.equal(emptyReasonPreview.disabled, true);
  await act(async () => emptyReasonPreview.click());
  assert.equal(pastPreviews(page).length, 0);
  const preview = await previewPastCorrection(page, date, 3);
  assert.deepEqual(preview.args, {
    p_class_id: id(999), p_expected_schedule_plan: raw, p_lesson_id: original.id,
    p_session_date: date, p_expected_state: 'skipped', p_schedule_state: 'active',
    p_reason: '합성 기록의 상태 정정', p_unknown_occupancy_review_hash: null,
    p_acknowledge_unknown_occupancy: false,
  });
  assert.equal(pastCommits(page).length, 0, 'preview and warnings never write');
  assert.equal(correctionButton(date, '상태 정정 저장').disabled, true);
  assert.equal(correctionDialog(date).querySelector('[role="alert"]').textContent,
    '시간·강사·강의실 정보가 부족한 일정 3건이 있습니다.');
  const warning = correctionDialog(date).querySelector('[role="checkbox"]');
  assert.ok(warning, 'unknown occupancy requires a real explicit checkbox');
  assert.match(correctionDialog(date).textContent, /확인이 필요한 일정 경고를 확인했습니다/);
  await act(async () => warning.click());
  assert.equal(correctionButton(date, '상태 정정 저장').disabled, false);
  const saveButton = correctionButton(date, '상태 정정 저장');
  await act(async () => { saveButton.click(); saveButton.click(); });
  assert.equal(pastCommits(page).length, 1);
  const commit = pastCommits(page)[0];
  assert.deepEqual(commit.args.p_expected_schedule_plan, raw, 'no planner projection is used as the expected version');
  assert.equal(commit.args.p_unknown_occupancy_review_hash, 'b'.repeat(64));
  assert.equal(commit.args.p_acknowledge_unknown_occupancy, true);
  assert.match(commit.args.p_request_key, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
  assert.equal(commit.retryEnabled, false);
  assert.equal(saveRequests(page).filter(request => request.name !== 'save_past_lesson_state_correction_v1').length, 0);
  assert.deepEqual(payload.classItem.schedulePlan, raw, 'all unrelated raw rows, fields and learning data stay immutable');
  await act(async () => commit.resolve({ error: null, data: pastSummary(commit, 3, true) }));
  const refreshed = structuredClone(payload);
  const accepted = refreshed.classItem.schedulePlan.sessions.find(row => row.id === original.id);
  Object.assign(accepted, { state: 'active', scheduleState: 'active' });
  delete refreshed.classItem.schedulePlan.sessionStates[date];
  const read = page.requests.filter(request => request.name === 'get_operations_class_lesson_design_detail_v1').at(-1);
  assert.notEqual(read, page.requests.find(request => request.name === 'get_operations_class_lesson_design_detail_v1'), 'accepted commit performs an exact detail reread');
  await act(async () => read.resolve({ error: null, data: refreshed }));
  assert.equal(correctionDialog(date), undefined);
  assert.equal(pastCommits(page).length, 1);
  assert.equal(dirty(), false);
});

test('past correction: known collision blocks commit and keeps the entered reason', async t => {
  freezePastCorrectionClock(t);
  const payload = pastCorrectionDetail(), raw = structuredClone(payload.classItem.schedulePlan);
  const page = await recoveryEditor(t, payload), date = '2026-10-01';
  await openPastCorrection(page, date);
  await changeCorrectionField(date, '정정 사유', '합성 충돌 확인');
  await act(async () => correctionButton(date, '정정 내용 확인').click());
  await act(async () => pastPreviews(page)[0].resolve({ data: null, error: { code: '23P01', message: 'synthetic private collision detail' } }));
  assert.match(correctionDialog(date).textContent, /겹치는 일정이 확인되어 정정할 수 없습니다/);
  assert.equal(document.activeElement, correctionDialog(date).querySelector('[role="alert"]'), 'the visible local error receives standard keyboard focus');
  assert.equal(correctionDialog(date).textContent.includes('synthetic private'), false);
  assert.equal(correctionDialog(date).querySelector(`[aria-label="${date} 정정 사유"]`).value, '합성 충돌 확인');
  const commit = [...correctionDialog(date).querySelectorAll('button')].find(button => button.textContent.trim() === '상태 정정 저장');
  assert.ok(!commit || commit.disabled, 'a rejected preview cannot authorize commit');
  assert.equal(pastCommits(page).length, 0);
  assert.deepEqual(payload.classItem.schedulePlan, raw);
});

test('past correction: uncertain save retains the draft and only explicit retry reuses the reviewed version and key', async t => {
  freezePastCorrectionClock(t);
  const page = await recoveryEditor(t, pastCorrectionDetail()), date = '2026-10-01';
  await openPastCorrection(page, date);
  await previewPastCorrection(page, date);
  await act(async () => correctionButton(date, '상태 정정 저장').click());
  const first = pastCommits(page)[0];
  assert.equal(first.args.p_acknowledge_unknown_occupancy, true, 'explicit commit acknowledges the reviewed snapshot even when it has zero warnings');
  await act(async () => first.resolve({ data: null, error: { code: '', message: 'TimeoutError: synthetic result unavailable' } }));
  assert.match(correctionDialog(date).textContent, /정정 결과를 확인하지 못했습니다/);
  assert.equal(correctionDialog(date).querySelector(`[aria-label="${date} 정정 사유"]`).value.trim(), '합성 기록의 상태 정정');
  assert.equal(dirty(), true, 'the correction input participates in the existing draft-navigation guard');
  assert.equal(pastCommits(page).length, 1, 'there is no automatic retry after an unknown outcome');
  await act(async () => correctionButton(date, '상태 정정 저장').click());
  assert.equal(pastCommits(page).length, 2);
  assert.deepEqual(pastCommits(page)[1].args, first.args, 'explicit identical retry preserves raw version, review hash, reason and idempotency key');
  assert.equal(saveRequests(page).filter(request => request.name !== 'save_past_lesson_state_correction_v1').length, 0);
});

test('past correction: changed reason invalidates pending preview and stale warning cannot authorize commit', async t => {
  freezePastCorrectionClock(t);
  const page = await recoveryEditor(t, pastCorrectionDetail()), date = '2026-10-01';
  await openPastCorrection(page, date);
  await changeCorrectionField(date, '정정 사유', '첫 합성 사유');
  await act(async () => correctionButton(date, '정정 내용 확인').click());
  const oldPreview = pastPreviews(page)[0];
  assert.equal(correctionDialog(date).querySelector(`[aria-label="${date} 정정 사유"]`).disabled, false);
  await changeCorrectionField(date, '정정 사유', '변경한 합성 사유');
  await act(async () => oldPreview.resolve({ data: pastSummary(oldPreview, 2), error: null }));
  assert.equal(correctionDialog(date).querySelector(`[aria-label="${date} 정정 사유"]`).value, '변경한 합성 사유');
  const commit = [...correctionDialog(date).querySelectorAll('button')].find(button => button.textContent.trim() === '상태 정정 저장');
  assert.ok(!commit || commit.disabled, 'the former reason review is stale');
  assert.equal(pastCommits(page).length, 0);
  await act(async () => correctionButton(date, '정정 내용 확인').click());
  assert.equal(pastPreviews(page).length, 2);
  assert.equal(pastPreviews(page)[1].args.p_reason, '변경한 합성 사유');
});

test('past correction: StrictMode lifecycle replay still allows an explicit current-session preview', async t => {
  freezePastCorrectionClock(t);
  const page = await recoveryEditor(t, pastCorrectionDetail(), { strict: true }), date = '2026-10-01';
  await openPastCorrection(page, date);
  await previewPastCorrection(page, date);
  assert.equal(pastPreviews(page).length, 1);
  assert.equal(correctionButton(date, '상태 정정 저장').disabled, false);
  assert.equal(pastCommits(page).length, 0);
});

test('past correction: exact selected-row state-only draft is eligible but unrelated authored input stays outside this path', async t => {
  freezePastCorrectionClock(t);
  const payload = pastCorrectionDetail(), page = await recoveryEditor(t, payload), date = '2026-10-06';
  const selected = await selectLegacyRecoveryRow(page, date);
  const normal = [...selected.querySelectorAll('button')].find(button => button.textContent.trim() === '정상');
  assert.ok(normal);
  await act(async () => normal.click());
  assert.equal(dirty(), true);
  assert.equal(saveRequests(page).length, 0);
  await openPastCorrection(page, date);
  await previewPastCorrection(page, date);
  assert.equal(pastPreviews(page)[0].args.p_expected_state, 'exception');
  assert.equal(pastPreviews(page)[0].args.p_schedule_state, 'active');
  assert.deepEqual(pastPreviews(page)[0].args.p_expected_schedule_plan, payload.classItem.schedulePlan);
});

test('past correction: unrelated dirty plan cannot enter the narrow correction route', async t => {
  freezePastCorrectionClock(t);
  const page = await recoveryEditor(t, pastCorrectionDetail()), date = '2026-10-01';
  await editPlan(page, 'UNRELATED AUTHORED PERIOD');
  await selectLegacyRecoveryRow(page, date);
  const trigger = document.querySelector(`[aria-label="${date} 과거 상태 정정"]`);
  assert.ok(!trigger || trigger.disabled);
  assert.equal(pastPreviews(page).length, 0);
  assert.equal(pastCommits(page).length, 0);
  assert.equal(page.observed.lessonPlanDraft.billingPeriods[0].color, 'UNRELATED AUTHORED PERIOD');
  assert.equal(dirty(), true);
});

test('past correction: refreshed raw version invalidates review instead of submitting an old expected plan', async t => {
  freezePastCorrectionClock(t);
  const payload = pastCorrectionDetail(), page = await recoveryEditor(t, payload), date = '2026-10-01';
  await openPastCorrection(page, date);
  await previewPastCorrection(page, date);
  const updated = structuredClone(payload);
  updated.classItem.schedulePlan.sessions.find(row => row.date === '2026-09-29').unknownOccupancy.syntheticHistoricalFlag = false;
  await refreshDetail(page, updated);
  const dialog = correctionDialog(date);
  const commit = [...(dialog?.querySelectorAll('button') || [])].find(button => button.textContent.trim() === '상태 정정 저장');
  assert.ok(!commit || commit.disabled, 'a changed authoritative raw plan revokes the accepted review');
  assert.equal(pastCommits(page).length, 0);
  assert.deepEqual(payload.classItem.schedulePlan.rawPlanMarker, { preserved: ['synthetic', 'original'] });
});

test('past correction: late preview from another class cannot populate or authorize the current editor', async t => {
  freezePastCorrectionClock(t);
  const page = await recoveryEditor(t, pastCorrectionDetail()), date = '2026-10-01';
  await openPastCorrection(page, date);
  await changeCorrectionField(date, '정정 사유', '이전 수업의 합성 사유');
  await act(async () => correctionButton(date, '정정 내용 확인').click());
  const old = pastPreviews(page)[0];
  window.history.replaceState(null, '', `?lessonDesign=1&classId=${id(998)}&section=lesson-design-periods`);
  await page.render();
  const next = pastCorrectionDetail(); next.classItem.id = id(998);
  const nextRead = page.requests.filter(request => request.name === 'get_operations_class_lesson_design_detail_v1').at(-1);
  assert.equal(nextRead.args.p_class_id, id(998));
  await act(async () => nextRead.resolve({ data: next, error: null }));
  await act(async () => old.resolve({ data: pastSummary(old, 3), error: null }));
  assert.equal(correctionDialog(date), undefined);
  assert.equal(pastCommits(page).length, 0);
  assert.equal(dirty(), false);
});

test('past correction: late accepted save after actor revocation cannot refresh or announce success for the new actor', async t => {
  freezePastCorrectionClock(t);
  const page = await recoveryEditor(t, pastCorrectionDetail()), date = '2026-10-01';
  await openPastCorrection(page, date);
  await previewPastCorrection(page, date);
  await act(async () => correctionButton(date, '상태 정정 저장').click());
  const old = pastCommits(page)[0];
  const readsBefore = page.requests.filter(request => request.name === 'get_operations_class_lesson_design_detail_v1').length;
  await page.auth({ user: null, role: null });
  await act(async () => old.resolve({ data: pastSummary(old, 0, true), error: null }));
  assert.equal(correctionDialog(date), undefined);
  assert.equal(dirty(), false);
  assert.equal(page.observed.lessonDesignSaveNotice, '');
  assert.equal(page.requests.filter(request => request.name === 'get_operations_class_lesson_design_detail_v1').length, readsBefore);
});

test('past correction: teacher actor cannot expose the administrator correction action or issue its RPCs', async t => {
  freezePastCorrectionClock(t);
  const payload = pastCorrectionDetail(), page = await recoveryEditor(t, payload), date = '2026-10-01';
  await page.auth({ role: 'teacher' });
  const read = page.requests.filter(request => request.name === 'get_operations_class_lesson_design_detail_v1').at(-1);
  await act(async () => read.resolve({ data: payload, error: null }));
  await selectLegacyRecoveryRow(page, date);
  assert.equal(document.querySelector(`[aria-label="${date} 과거 상태 정정"]`), null);
  assert.equal(pastPreviews(page).length, 0);
  assert.equal(pastCommits(page).length, 0);
});

const saveDiagnostic = () => ({ version: 1,
  confirmed: [{ className: '합성 충돌 수업', date: '2026-10-01', startMinute: 1020, endMinute: 1140,
    overlapStartMinute: 1080, overlapEndMinute: 1140, teacherName: '합성 선생님' }],
  unresolved: [{ className: '합성 과거 수업', date: '2026-09-24', missingFields: ['teacher', 'classroom'] }],
  confirmedCount: 1, unresolvedCount: 1, truncated: false });
const diagnosticError = payload => ({ code: '23P01', message: 'timetable_resource_conflict', details: JSON.stringify(payload) });
const scheduleSaveButton = () => [...document.querySelectorAll('button')].find(button => button.textContent.trim() === '일정 저장');

test('actual schedule Save shows confirmed and unresolved details beside its action, preserves scope and draft, and retries only explicitly', async t => {
  const page = await editor(t, 'curriculum/lesson-design');
  await editPlan(page, '합성 수정');
  const before = structuredClone({ draft: page.observed.lessonPlanDraft, baseline: page.observed.lessonPlanBaseline,
    month: page.observed.focusedLessonMonthKey, months: page.observed.selectedLessonMonthKeys, session: page.observed.selectedLessonSessionId });
  const button = scheduleSaveButton(); button.focus();
  await act(async () => button.click());
  assert.equal(saveRequests(page).length, 1);
  assert.equal(button.disabled, true);
  // Chromium drops a newly disabled button to body; emulate that browser result.
  button.blur();
  await act(async () => saveRequests(page)[0].resolve({ data: null, error: diagnosticError(saveDiagnostic()) }));
  const panel = document.querySelector('[data-testid="lesson-design-save-error"]');
  assert.ok(panel);
  assert.equal(panel.closest('[data-testid="lesson-design-page-scroll"]') !== null, true);
  assert.equal(panel.parentElement.querySelector('[data-testid="lesson-design-bottom-action-bar"]')?.contains(button), true);
  assert.equal(button.getAttribute('aria-describedby'), panel.id);
  assert.equal(document.activeElement, button);
  assert.match(panel.querySelector('[aria-label="확인된 일정 충돌"]').textContent, /합성 충돌 수업.*2026-10-01.*17:00–19:00.*겹친 시간 18:00–19:00.*같은 선생님 합성 선생님/s);
  const unknown = panel.querySelector('[aria-label="정보 확인 필요"]').textContent;
  assert.match(unknown, /합성 과거 수업.*2026-09-24.*선생님·강의실 정보 확인 필요/s);
  assert.doesNotMatch(unknown, /겹친 시간|같은 선생님|같은 강의실/);
  assert.deepEqual({ draft: page.observed.lessonPlanDraft, baseline: page.observed.lessonPlanBaseline,
    month: page.observed.focusedLessonMonthKey, months: page.observed.selectedLessonMonthKeys, session: page.observed.selectedLessonSessionId }, before);
  assert.equal(dirty(), true);
  assert.equal(saveRequests(page).length, 1);
  await act(async () => button.click());
  assert.equal(saveRequests(page).length, 2);
  assert.deepEqual(saveRequests(page)[1].args, saveRequests(page)[0].args);
  await act(async () => saveRequests(page)[1].resolve({ data: null, error: diagnosticError(saveDiagnostic()) }));
  await editPlan(page, '합성 다음 수정');
  assert.equal(document.querySelector('[data-testid="lesson-design-save-error"]'), null, 'edited input clears outdated feedback');
  assert.equal(dirty(), true);
});

test('unknown schedule information and a technical timeout cannot be presented as confirmed collisions', async t => {
  const page = await editor(t, 'curriculum/lesson-design');
  await editPlan(page, '합성 수정');
  const payload = saveDiagnostic(); payload.confirmed = []; payload.confirmedCount = 0;
  await clickLessonSave();
  await act(async () => saveRequests(page)[0].resolve({ data: null, error: diagnosticError(payload) }));
  const panel = document.querySelector('[data-testid="lesson-design-save-error"]');
  assert.equal(panel.querySelector('[aria-label="확인된 일정 충돌"]'), null);
  assert.match(page.observed.lessonDesignSaveError, /충돌 여부를 확인하지 못했습니다/);
  assert.ok(panel.querySelector('[aria-label="정보 확인 필요"]'));
  const draft = structuredClone(page.observed.lessonPlanDraft);
  await clickLessonSave();
  const input = pickerTrigger('추가할 연월');
  input.focus();
  assert.equal(document.activeElement === input, true);
  await act(async () => saveRequests(page)[1].resolve({ data: null, error: {
    code: '57014', message: 'canceling statement due to statement timeout', details: JSON.stringify(saveDiagnostic()),
  } }));
  assert.equal(document.activeElement, input, 'failure must not steal operator-moved focus');
  const timeout = document.querySelector('[data-testid="lesson-design-save-error"]');
  assert.match(timeout.textContent, /시간이 오래 걸려 저장이 중단/);
  assert.equal(timeout.querySelector('[aria-label="확인된 일정 충돌"]'), null);
  assert.equal(timeout.querySelector('[aria-label="정보 확인 필요"]'), null);
  assert.doesNotMatch(timeout.textContent, /합성 충돌 수업|canceling statement/);
  assert.deepEqual(page.observed.lessonPlanDraft, draft);
  assert.equal(dirty(), true);
  assert.equal(saveRequests(page).length, 2);
});

test('a late conflict reply after actor revocation cannot disclose old authorized schedule details', async t => {
  const page = await editor(t, 'curriculum/lesson-design');
  await editPlan(page, '합성 수정');
  await clickLessonSave();
  const old = saveRequests(page)[0];
  await page.auth({ user: null, role: null });
  await act(async () => old.resolve({ data: null, error: diagnosticError(saveDiagnostic()) }));
  assert.equal(page.observed.lessonPlanDraft, null);
  assert.equal(page.observed.lessonDesignSaveError, '');
  assert.equal(document.querySelector('[data-testid="lesson-design-save-error"]'), null);
  assert.doesNotMatch(document.body.textContent, /합성 충돌 수업|합성 과거 수업/);
  assert.equal(saveRequests(page).length, 1);
});

const sqlProducerFailures = JSON.parse(readFileSync(path.join(rootPath,
  'docs/qa/cycle-13-save-conflict-details/sql-producer-fixtures.json'), 'utf8'));
for (const kind of ['teacher', 'both', 'same-class', 'unknown-past']) {
  test(`actual SQL ${kind} DETAIL reaches the real schedule Save consumer`, async t => {
    const page = await editor(t, 'curriculum/lesson-design');
    await editPlan(page, '합성 계약 검증');
    const before = structuredClone(page.observed.lessonPlanDraft);
    const failure = sqlProducerFailures[kind], producer = JSON.parse(failure.details);
    assert.equal(failure.code, '23P01');
    assert.equal(failure.message, 'timetable_resource_conflict');
    await clickLessonSave();
    await act(async () => saveRequests(page)[0].resolve({ data: null, error: failure }));
    const panel = document.querySelector('[data-testid="lesson-design-save-error"]');
    assert.ok(panel);
    const confirmed = panel.querySelector('[aria-label="확인된 일정 충돌"]');
    const unknown = panel.querySelector('[aria-label="정보 확인 필요"]');
    if (kind === 'unknown-past') {
      assert.equal(confirmed, null);
      assert.ok(unknown);
      assert.match(unknown.textContent, new RegExp(producer.unresolved[0].className));
      assert.ok(unknown.textContent.includes(producer.unresolved[0].date));
      assert.match(unknown.textContent, /시간·선생님·강의실 정보 확인 필요/);
      assert.doesNotMatch(unknown.textContent, /겹친 시간|같은 선생님|같은 강의실/);
      assert.match(page.observed.lessonDesignSaveError, /충돌 여부를 확인하지 못했습니다/);
    } else {
      assert.ok(confirmed);
      assert.equal(unknown, null);
      const row = producer.confirmed[0];
      assert.ok(confirmed.textContent.includes(row.className));
      assert.ok(confirmed.textContent.includes(row.date));
      assert.match(confirmed.textContent, /09:00–10:00.*겹친 시간 09:30–10:00/s);
      if (row.teacherName) assert.ok(confirmed.textContent.includes(`같은 선생님 ${row.teacherName}`));
      else assert.doesNotMatch(confirmed.textContent, /같은 선생님/);
      if (row.classroomName) assert.ok(confirmed.textContent.includes(`같은 강의실 ${row.classroomName}`));
      else assert.doesNotMatch(confirmed.textContent, /같은 강의실/);
      if (row.sameClass) assert.match(confirmed.textContent, /같은 수업/);
    }
    assert.deepEqual(page.observed.lessonPlanDraft, before);
    assert.equal(dirty(), true);
    assert.equal(saveRequests(page).length, 1);
    assert.doesNotMatch(panel.textContent, /23P01|timetable_resource_conflict|dashboard_private|[0-9a-f]{8}-[0-9a-f]{4}-/i);
  });
}

test('approved legacy request rows stay selectable but cannot be edited by date or calendar', async t => {
  const payload = legacyRecoveryDetail({firstState:'active'});
  const before = payload.classItem.schedulePlan;
  const request = { id:id(750), teacher_catalog_id:id(101), request_kind:'cancel_makeup', cancel_date:'2026-10-01',
    makeup_slots:[{startAt:'2026-10-02T10:00:00+09:00',endAt:'2026-10-02T11:00:00+09:00',classroom:'합성 강의실'},
      {startAt:'2026-10-02T12:00:00+09:00',endAt:'2026-10-02T13:00:00+09:00',classroom:'합성 강의실'}] };
  payload.classItem.schedulePlan=buildLegacyMakeupApprovalPlan(before,request,{teacher:{id:id(101),name:'합성 담당'},classrooms:[{id:id(201),name:'합성 강의실'}]});
  const page = await recoveryEditor(t,payload);
  for (const date of ['2026-10-01','2026-10-02']) {
    const panel=await selectLegacyRecoveryRow(page,date);
    assert.match(panel.textContent,/승인된 휴보강 일정/);
    assert.equal(panel.querySelector('a[href="/admin/makeup-requests"]')?.textContent,'휴보강');
    assert.equal(panel.querySelector('input, button[aria-haspopup="dialog"]'),null);
    assert.equal(panel.querySelector('textarea'),null);
    assert.equal(panel.querySelector('button[aria-label$="일정 해제"]'),null);
    const cell=document.querySelector(`[data-lesson-calendar-date="${date}"]`);
    assert.ok(cell); assert.equal(cell.draggable,false);
    const previous=JSON.stringify(page.observed.lessonPlanDraft);
    await act(async()=>cell.click());
    assert.equal(JSON.stringify(page.observed.lessonPlanDraft),previous,'calendar click selects without changing state');
  }
  assert.equal(saveRequests(page).length,0);
});

test('ordinary lesson sharing an approved makeup date stays editable by ID while request rows remain opaque', async t => {
  const payload = legacyRecoveryDetail({ firstState: 'active' });
  const ordinary = { ...payload.classItem.schedulePlan.sessions.find(row => row.date === '2026-10-01'),
    id: 'ordinary-same-date', sessionKey: 'ordinary-same-date', date: '2026-10-02', sessionNumber: 99,
    memo: '  ordinary\n memo  ' };
  const request = { id: id(751), teacher_catalog_id: id(101), request_kind: 'cancel_makeup', cancel_date: '2026-10-01',
    makeup_slots: [{ startAt: '2026-10-02T10:00:00+09:00', endAt: '2026-10-02T11:00:00+09:00', classroom: '합성 강의실' }] };
  payload.classItem.schedulePlan = buildLegacyMakeupApprovalPlan(payload.classItem.schedulePlan, request,
    { teacher: { id: id(101), name: '합성 담당' }, classrooms: [{ id: id(201), name: '합성 강의실' }] });
  payload.classItem.schedulePlan.sessions.push(ordinary);
  const saved = structuredClone(payload.classItem.schedulePlan), page = await recoveryEditor(t, payload);
  await selectLegacyRecoveryRow(page, '2026-10-02');
  const panelFor = rowId => [...document.querySelectorAll('[data-lesson-period-session-id]')].find(row => row.dataset.lessonPeriodSessionId === rowId);
  await act(async () => panelFor(ordinary.id).querySelector('button').click());
  const panel = panelFor(ordinary.id), textarea = panel.querySelector('textarea');
  assert.ok(textarea, 'same-date ownership does not disable an unrelated ID');
  assert.equal(textarea.value, ordinary.memo);
  assert.doesNotMatch(panel.textContent, /승인된 휴보강 일정/);
  const authored = '  ordinary edited\n  exact text  ';
  await changeTextarea(textarea, authored);
  for (const row of saved.sessions.filter(row => row.makeupRequestId === request.id)) {
    await act(async () => panelFor(row.id).querySelector('button').click());
    const protectedPanel = panelFor(row.id);
    assert.match(protectedPanel.textContent, /승인된 휴보강 일정/);
    assert.equal(protectedPanel.querySelector('textarea'), null);
    assert.equal(protectedPanel.querySelector('input, button[aria-haspopup="dialog"]'), null);
    assert.equal(protectedPanel.querySelector('button[aria-label$="일정 해제"]'), null);
  }
  const cell = document.querySelector('[data-lesson-calendar-date="2026-10-02"]');
  assert.equal(cell.draggable, false, 'date-addressed calendar guard remains intact');
  const draftBeforeClick = JSON.stringify(page.observed.lessonPlanDraft);
  await act(async () => cell.click());
  assert.equal(JSON.stringify(page.observed.lessonPlanDraft), draftBeforeClick);
  await clickLessonSave();
  assert.equal(saveRequests(page).length, 1, page.observed.lessonDesignSaveError);
  const sent = saveRequests(page)[0].args.p_patch.schedule_plan;
  assert.deepEqual(sent.sessions, saved.sessions.map(row => row.id === ordinary.id ? { ...row, memo: authored } : row));
  assert.deepEqual(sent.sessionStates, saved.sessionStates, 'a duplicate-date edit does not rewrite shared date metadata');
  assert.deepEqual(sent.billingPeriods, saved.billingPeriods);
  assert.deepEqual(payload.classItem.schedulePlan, saved);
});

// Independent review fixtures retained with unchanged assertions.
test('independent: selecting an authored lesson after opaque null history must remain usable', async t => {
  const payload = missingOctoberDetail();
  const target = payload.classItem.schedulePlan.sessions.at(-1);
  payload.classItem.schedulePlan.sessions.splice(1, 0, null, 'opaque historical entry');
  const page = await recoveryEditor(t, payload);
  await act(async () => page.observed.setSelectedLessonSessionId(target.id));
  assert.ok(page.observed.lessonDesignSnapshot.sessions.some(row => row.id === target.id));
  assert.deepEqual(page.observed.lessonPlanForSave.sessions, payload.classItem.schedulePlan.sessions);
});


test('independent: canonical date-map fields and editing do not silently alter an untouched displayed field', async t => {
  const payload = septemberOctoberDetail();
  const target = payload.classItem.schedulePlan.sessions.find(row => row.date === '2026-10-08');
  target.startTime='09:00';target.endTime='10:00';
  payload.classItem.schedulePlan.sessions=[target];
  payload.classItem.schedulePlan.sessionSchedules={'2026-10-08':{startTime:'11:00',endTime:'12:00'}};
  const page = await recoveryEditor(t, payload);
  await page.normalized({status:'ready',value:{source:'legacy',sessions:[],effectiveScheduleContext:{version:1,basicSlots:[],catalogs:{teachers:payload.teacherCatalogs,rooms:payload.classroomCatalogs}}}});
  await act(async()=>page.observed.setSelectedLessonSessionId(target.id));
  const detailButton=document.querySelector('button[aria-label="10월 상세 보기"]');
  if(detailButton)await act(async()=>detailButton.click());
  const item=[...document.querySelectorAll('[data-lesson-period-session-id]')].find(row=>row.dataset.lessonPeriodSessionId===target.id);
  await act(async()=>item.querySelector('button').click());
  const shownStart=document.querySelector('input[aria-label="2026-10-08 시작"]').value;
  assert.equal(shownStart,'09:00','reproduction confirms candidate displays the raw value');
  await changeInput('2026-10-08 종료','13:00');
  assert.equal(page.observed.lessonPlanForSave.sessions[0].startTime,shownStart,'editing end preserves displayed start');
});

test('adjacent React: first calendar click cancels the existing ordinary lesson', async t => {
 const payload=septemberOctoberDetail();
 payload.classItem.schedulePlan.sessionStates={};
 payload.classItem.schedulePlan.sessionSchedules={};
 const page=await recoveryEditor(t,payload);
 const selector='[data-lesson-calendar-month="2026-10"] [data-lesson-calendar-date="2026-10-08"]';
 const cell=document.querySelector(selector);assert.ok(cell);assert.equal(cell.dataset.lessonCalendarState,'active');
 await act(async()=>cell.click());
 const stored=page.observed.lessonPlanForSave.sessions.find(row=>row.date==='2026-10-08');
 assert.ok(stored,'calendar preserves a stored lesson for this date');
 assert.equal(stored.scheduleState,'exception','actual calendar click must cancel exactly once');
 assert.equal(document.querySelector(selector).dataset.lessonCalendarState,'exception','calendar must display the cancellation');
});

test('adjacent date-map React: displayed edit and emitted save payload must agree with the operating resolver', async t => {
 const payload=septemberOctoberDetail();
 const row=payload.classItem.schedulePlan.sessions.find(row=>row.date==='2026-10-08');
 for(const field of ['startTime','endTime','teacherCatalogId','classroomCatalogId','teacherName','classroomName'])delete row[field];
 payload.classItem.schedulePlan.sessions=[row];
 payload.classItem.schedulePlan.sessionSchedules={'2026-10-08':{startTime:'12:00',endTime:'13:00',teacherCatalogId:id(101),classroomCatalogId:id(201)}};
 const context={version:1,basicSlots:[{id:'basic',weekday:4,startTime:'09:00',endTime:'10:00',teacherCatalogId:id(101),classroomCatalogId:id(201)}],catalogs:{teachers:payload.teacherCatalogs,rooms:payload.classroomCatalogs}};
 const page=await recoveryEditor(t,payload);
 await page.normalized({status:'ready',value:{source:'legacy',sessions:[],effectiveScheduleContext:context}});
 await selectLegacyRecoveryRow(page,'2026-10-08');
 assert.equal(document.querySelector('input[aria-label="2026-10-08 종료"]').value,'13:00');
 await changeInput('2026-10-08 종료','13:30');
 assert.equal(document.querySelector('input[aria-label="2026-10-08 종료"]').value,'13:30');
 await clickLessonSave();
 assert.equal(saveRequests(page).length,1,page.observed.lessonDesignSaveError);
 const sent=saveRequests(page)[0].args.p_patch.schedule_plan;
 assert.equal(sent.sessions[0].endTime,'13:30','actual save payload contains authored edit');
 const {effectiveInputForLesson,resolveEffectiveSchedule}=page.load('src/features/operations/legacy-effective-schedule.js');
 const result=resolveEffectiveSchedule(effectiveInputForLesson(sent,sent.sessions[0],context));
 t.diagnostic(JSON.stringify({raw:sent.sessions[0],dateMap:sent.sessionSchedules['2026-10-08'],resolved:result}));
 assert.equal(result.values.endTime,'13:30','operating resolver must consume the field emitted by the actual save path');
 t.diagnostic(JSON.stringify({lessonReaderCase:'actual-react-save-payload',input:effectiveInputForLesson(sent,sent.sessions[0],context),expected:result}));
});

const boundaryContext=payload=>({version:1,basicSlots:[{id:'basic',weekday:4,startTime:'09:00',endTime:'10:00',teacherCatalogId:id(101),classroomCatalogId:id(201)}],catalogs:{teachers:payload.teacherCatalogs,rooms:payload.classroomCatalogs}});
test('p3 boundary A: raw start remains displayed and an earlier edited end is rejected', async t=>{
 const payload=septemberOctoberDetail(),row=payload.classItem.schedulePlan.sessions.find(row=>row.date==='2026-10-08');
 Object.assign(row,{startTime:'14:00',endTime:'15:00'});payload.classItem.schedulePlan.sessions=[row];
 payload.classItem.schedulePlan.sessionSchedules={'2026-10-08':{startTime:'12:00',endTime:'13:00'}};
 const page=await recoveryEditor(t,payload),context=boundaryContext(payload);
 await page.normalized({status:'ready',value:{source:'legacy',sessions:[],effectiveScheduleContext:context}});
 await selectLegacyRecoveryRow(page,'2026-10-08');
 assert.equal(document.querySelector('input[aria-label="2026-10-08 시작"]').value,'14:00');
 await changeInput('2026-10-08 종료','13:30');
 assert.equal(document.querySelector('input[aria-label="2026-10-08 시작"]').value,'14:00');
 await clickLessonSave();

 assert.equal(saveRequests(page).length,0,'invalid end before the unchanged displayed start must not reach RPC');
 assert.match(page.observed.lessonDesignSaveError,/종료 시간을 시작 시간 이후로/);
});

test('p3 boundary B: explicit same-date edit must be represented by the operating resolver after save', async t=>{
 const payload=septemberOctoberDetail(),row=payload.classItem.schedulePlan.sessions.find(row=>row.date==='2026-10-08');
 Object.assign(row,{startTime:'14:00',endTime:'15:00',teacherCatalogId:id(101),classroomCatalogId:id(201)});
 const peer={...structuredClone(row),id:'peer-id',sessionKey:'peer-id',startTime:'16:00',endTime:'17:00'};
 payload.classItem.schedulePlan.sessions=[row,peer];
 payload.classItem.schedulePlan.sessionSchedules={'2026-10-08':{startTime:'12:00',endTime:'13:00',teacherCatalogId:id(101),classroomCatalogId:id(201)}};
 const page=await recoveryEditor(t,payload),context=boundaryContext(payload);
 await page.normalized({status:'ready',value:{source:'legacy',sessions:[],effectiveScheduleContext:context}});
 await selectLegacyRecoveryRow(page,'2026-10-08');
 assert.equal(document.querySelector('input[aria-label="2026-10-08 종료"]').value,'15:00');
 await changeInput('2026-10-08 종료','15:30');await clickLessonSave();
 assert.equal(saveRequests(page).length,1,page.observed.lessonDesignSaveError);
 const sent=saveRequests(page)[0].args.p_patch.schedule_plan;
 assert.equal(sent.sessions[0].endTime,'15:30');assert.deepEqual(sent.sessions[1],peer);
 const {effectiveInputForLesson,resolveEffectiveSchedule}=page.load('src/features/operations/legacy-effective-schedule.js');
 const input=effectiveInputForLesson(sent,sent.sessions[0],context),result=resolveEffectiveSchedule(input);
 t.diagnostic(JSON.stringify({lessonReaderCase:'same-date-shared-map',input,expected:result}));
 assert.equal(result.values.endTime,'15:30','a valid ID-addressed field edit must remain effective for that row');
});

test('p3 boundary C: editing only time preserves displayed name-only teacher and room', async t=>{
 const payload=septemberOctoberDetail(),row=payload.classItem.schedulePlan.sessions.find(row=>row.date==='2026-10-08');
 for(const field of ['teacherCatalogId','classroomCatalogId'])delete row[field];
 Object.assign(row,{startTime:'09:00',endTime:'10:00',teacherName:'합성 담당',classroomName:'합성 강의실'});
 payload.classItem.schedulePlan.sessions=[row];
 payload.classItem.schedulePlan.sessionSchedules={'2026-10-08':{startTime:'09:00',endTime:'10:00',teacherName:'다른 합성 담당',classroomName:'다른 합성 강의실'}};
 const page=await recoveryEditor(t,payload),context=boundaryContext(payload);
 await page.normalized({status:'ready',value:{source:'legacy',sessions:[],effectiveScheduleContext:context}});
 await selectLegacyRecoveryRow(page,'2026-10-08');
 const resourceValues=()=>({teacher:document.querySelector('[aria-label="2026-10-08 선생님"]').value,room:document.querySelector('[aria-label="2026-10-08 강의실"]').value});
 const before=resourceValues();assert.equal(before.teacher,id(102));assert.equal(before.room,id(202));
 await changeInput('2026-10-08 종료','13:30');const after=resourceValues();await clickLessonSave();
 assert.equal(saveRequests(page).length,1,page.observed.lessonDesignSaveError);
 const sent=saveRequests(page)[0].args.p_patch.schedule_plan;
 assert.equal(sent.sessions[0].endTime,'13:30');assert.equal(sent.sessions[0].teacherName,row.teacherName);assert.equal(sent.sessions[0].classroomName,row.classroomName);
 const {effectiveInputForLesson,resolveEffectiveSchedule}=page.load('src/features/operations/legacy-effective-schedule.js');
 const input=effectiveInputForLesson(sent,sent.sessions[0],context),result=resolveEffectiveSchedule(input);
 t.diagnostic(JSON.stringify({lessonReaderCase:'name-only-resources',input,expected:result}));
 assert.deepEqual(after,before,'editing only end time must not change either displayed resource');
 assert.equal(result.values.teacherCatalogId,before.teacher);assert.equal(result.values.classroomCatalogId,before.room);
});

test('field-priority reset: shared date fallback is labelled and only the selected row is reset', async t => {
 const payload=septemberOctoberDetail(),row=payload.classItem.schedulePlan.sessions.find(row=>row.date==='2026-10-08');
 Object.assign(row,{startTime:'14:00',endTime:'15:00',teacherCatalogId:id(101),classroomCatalogId:id(201)});
 const peer={...structuredClone(row),id:'peer-id',sessionKey:'peer-id',startTime:'16:00',endTime:'17:00'};
 payload.classItem.schedulePlan.sessions=[row,peer];
 const dateMap={startTime:'12:00',endTime:'13:00',teacherCatalogId:id(102),classroomCatalogId:id(202),opaque:true};
 payload.classItem.schedulePlan.sessionSchedules={'2026-10-08':dateMap};
 const page=await recoveryEditor(t,payload),context=boundaryContext(payload);
 await page.normalized({status:'ready',value:{source:'legacy',sessions:[],effectiveScheduleContext:context}});
 await selectLegacyRecoveryRow(page,'2026-10-08');
 const reset=document.querySelector('button[aria-label="2026-10-08 개별 설정 해제"]');
 assert.ok(reset);assert.match(reset.textContent,/날짜 설정 사용/);
 await act(async()=>reset.click());
 assert.equal(document.querySelector('input[aria-label="2026-10-08 시작"]').value,'12:00');
 await clickLessonSave();assert.equal(saveRequests(page).length,1,page.observed.lessonDesignSaveError);
 const sent=saveRequests(page)[0].args.p_patch.schedule_plan;
 assert.deepEqual(sent.sessions[1],peer);assert.deepEqual(sent.sessionSchedules['2026-10-08'],dateMap);
 const {effectiveInputForLesson,resolveEffectiveSchedule}=page.load('src/features/operations/legacy-effective-schedule.js');
 assert.equal(resolveEffectiveSchedule(effectiveInputForLesson(sent,sent.sessions[0],context)).values.startTime,'12:00');
 assert.equal(resolveEffectiveSchedule(effectiveInputForLesson(sent,sent.sessions[1],context)).values.startTime,'16:00');
});

for (const action of ['tbd','skipped','unlink']) {
 test(`PR161 P2: previously scheduled makeup on source date ${action} clears only selected link`,async t=>{
  const {setAuthoredLegacyMakeupDate}=await import('../src/features/operations/legacy-authored-lesson-plan.ts');
  const payload=legacyRecoveryDetail({firstState:'active'});
  let plan=payload.classItem.schedulePlan;
  const source=plan.sessions.find(row=>row.date==='2026-10-01'),september=plan.sessions.find(row=>row.date==='2026-09-29');
  plan=setAuthoredLegacyMakeupDate(plan,source.id,'2026-10-02');
  plan=setAuthoredLegacyMakeupDate(plan,september.id,source.date);
  const child=plan.sessions.find(row=>row.originalDate===source.date&&row.billingId===source.billingId);
  const peer=plan.sessions.find(row=>row.originalDate===september.date&&row.billingId===september.billingId);
  assert.ok(child);assert.ok(peer);assert.equal(peer.date,source.date);
  payload.classItem.schedulePlan=plan;
  const before=structuredClone(plan),page=await recoveryEditor(t,payload),panel=await selectLegacyRecoveryRow(page,source.date);
  const button=action==='skipped'?panel.querySelector('button[aria-label$=" 일정 해제"]'):[...panel.querySelectorAll('button')].find(item=>item.textContent.trim()===({tbd:'미정',unlink:'보강 해제'})[action]);
  assert.ok(button);await act(async()=>button.click());
  await clickLessonSave();assert.equal(saveRequests(page).length,1,page.observed.lessonDesignSaveError);
  const sent=saveRequests(page)[0].args.p_patch.schedule_plan;
  assert.deepEqual(sent.sessions.find(row=>row.id===peer.id),peer,'other original lesson\'s makeup is preserved');
  assert.deepEqual(sent.sessions.find(row=>row.id===september.id),before.sessions.find(row=>row.id===september.id),'other original source is preserved');
  t.diagnostic(JSON.stringify({reachable:true,action,source:sent.sessions.find(row=>row.id===source.id),child:sent.sessions.find(row=>row.id===child.id),peer:sent.sessions.find(row=>row.id===peer.id),saveRequests:saveRequests(page).length}));
  assert.equal(sent.sessions.some(row=>row.id===child.id),false,'selected link child must be removed');
  assert.equal(sent.sessions.find(row=>row.id===source.id).makeupDate,'');
  assert.equal(sent.sessions.find(row=>row.id===source.id).scheduleState,action==='unlink'?'exception':action);
  assert.deepEqual(sent.sessionStates,before.sessionStates,'shared date map is not reassigned to the selected source');
 });
}

test('PR161 P2: selecting a linked child resolves its exact same-date source in the React save path',async t=>{
 const {setAuthoredLegacyMakeupDate}=await import('../src/features/operations/legacy-authored-lesson-plan.ts');
 const payload=legacyRecoveryDetail({firstState:'active'});
 let plan=payload.classItem.schedulePlan;
 const source=plan.sessions.find(row=>row.date==='2026-10-01');
 const peer={...source,id:'same-date-source-peer',sessionKey:'same-date-source-peer',memo:' peer learning ',teacherNote:'keep peer'};
 plan={...plan,sessions:[...plan.sessions,peer]};
 plan=setAuthoredLegacyMakeupDate(plan,source.id,'2026-10-02',' own ');
 plan=setAuthoredLegacyMakeupDate(plan,peer.id,'2026-10-03',' other ');
 const own=plan.sessions.find(row=>row.originalSessionId===source.id),other=plan.sessions.find(row=>row.originalSessionId===peer.id);
 assert.ok(own);assert.ok(other);payload.classItem.schedulePlan=plan;
 const page=await recoveryEditor(t,payload),panel=await selectLegacyRecoveryRow(page,'2026-10-02');
 assert.equal(panel.dataset.lessonPeriodSessionId,own.id);
 const unlink=[...panel.querySelectorAll('button')].find(button=>button.textContent.trim()==='보강 해제');
 assert.ok(unlink);await act(async()=>unlink.click());await clickLessonSave();
 assert.equal(saveRequests(page).length,1,page.observed.lessonDesignSaveError);
 const saved=saveRequests(page)[0].args.p_patch.schedule_plan;
 assert.equal(saved.sessions.some(row=>row.id===own.id),false);
 assert.deepEqual(saved.sessions.find(row=>row.id===other.id),other);
 assert.deepEqual(saved.sessions.find(row=>row.id===peer.id),plan.sessions.find(row=>row.id===peer.id));
 assert.deepEqual(saved.sessions.find(row=>row.id===source.id),{...plan.sessions.find(row=>row.id===source.id),makeupDate:''});
});

function calendarPairDetail(withMakeup) {
  const payload = detail();
  if (withMakeup) {
    payload.classItem.schedulePlan = buildSchedulePlanForSave({
      selectedDays: [2, 4, 6],
      billingPeriods: [
        { id: 'september', label: '9월', month: 9, startDate: '2026-09-01', endDate: '2026-10-01' },
        { id: 'october', label: '10월', month: 10, startDate: '2026-10-03', endDate: '2026-10-31' },
      ],
      sessionStates: {
        '2026-09-26': { state: 'exception' },
        '2026-10-10': { state: 'exception', makeupDate: '2026-09-26', makeupMemo: '보강 11:00-13:00' },
      }, sessions: [],
    });
  } else {
    const plan = payload.classItem.schedulePlan, original = plan.sessions[0];
    plan.sessions.push(
      { ...original, id: 'same-date-second', sessionKey: 'same-date-second', memo: '두 번째 메모' },
      { ...original, id: 'same-date-third', sessionKey: 'same-date-third', memo: '세 번째 메모' },
    );
  }
  return payload;
}

function recordCalendarPairGeometry({ hidden = false } = {}) {
  const calendarDates = [], scrollCalls = [];
  const isSidebar = element => element.matches?.('[data-lesson-period-sidebar="true"]');
  const isDialog = element => element.getAttribute?.('data-testid') === 'lesson-design-dialog-scroll';
  const originalStyle = window.getComputedStyle.bind(window);
  window.getComputedStyle = element => {
    const styles = originalStyle(element);
    if (!isSidebar(element)) return styles;
    return new Proxy(styles, { get(target, key) {
      if (key === 'position') return hidden ? 'static' : 'sticky';
      if (key === 'overflowY') return 'auto';
      return Reflect.get(target, key, target);
    } });
  };
  globalThis.getComputedStyle = window.getComputedStyle;
  Object.defineProperty(window.HTMLElement.prototype, 'scrollHeight', { configurable: true, get() { return isDialog(this) ? 4000 : isSidebar(this) ? 2000 : 100; } });
  Object.defineProperty(window.HTMLElement.prototype, 'clientHeight', { configurable: true, get() { return isDialog(this) ? 800 : isSidebar(this) ? 500 : 100; } });
  window.HTMLElement.prototype.getClientRects = function () {
    return hidden && this.closest('[data-testid="lesson-desktop-calendar"]') ? [] : [{ width: 500, height: 84 }];
  };
  window.HTMLElement.prototype.getBoundingClientRect = function () {
    const date = this.getAttribute('data-lesson-calendar-date');
    if (date) calendarDates.push(date);
    const top = date ? 1200 + Number(date.slice(-2)) * 10 : this.hasAttribute('data-lesson-period-session-id') ? 300 : isSidebar(this) ? 100 : 0;
    const height = date ? 84 : this.hasAttribute('data-lesson-period-session-id') ? 120 : isSidebar(this) ? 500 : 800;
    return { top, y: top, left: 0, x: 0, width: 500, height, right: 500, bottom: top + height, toJSON() { return {}; } };
  };
  window.HTMLElement.prototype.scrollTo = function (options) {
    scrollCalls.push({ target: isDialog(this) ? 'dialog' : isSidebar(this) ? 'sidebar' : this.tagName, top: options.top });
    this.scrollTop = options.top || 0;
  };
  window.HTMLElement.prototype.scrollIntoView = function () {
    const date = this.getAttribute('data-lesson-calendar-date');
    if (date) calendarDates.push(date);
    scrollCalls.push({ target: date ? 'calendar' : this.tagName, date });
  };
  return { calendarDates, scrollCalls };
}

for (const scenario of [
  { name: 'primary ordinary session', target: 'primary' },
  { name: 'second ordinary same-date session', target: 'same-date-second' },
  { name: 'third ordinary same-date session', target: 'same-date-third' },
  { name: 'different-date session', target: 'different' },
  { name: 'same-date linked makeup', target: 'makeup', withMakeup: true },
  { name: 'primary session in a dialog', target: 'primary', route: 'class-schedule' },
  { name: 'secondary session in a dialog', target: 'same-date-second', route: 'class-schedule' },
  { name: 'hidden mobile calendar for primary session', target: 'primary', hidden: true },
  { name: 'hidden mobile calendar for secondary session', target: 'same-date-second', hidden: true },
]) test(`calendar pair: ${scenario.name} preserves identity and the draft without saving`, async t => {
  const page = await editor(t, scenario.route || 'curriculum/lesson-design');
  const payload = calendarPairDetail(scenario.withMakeup);
  await refreshDetail(page, payload);
  const sessions = page.observed.lessonDesignSnapshot.sessions;
  const firstDate = scenario.withMakeup ? '2026-09-26' : '2026-08-03';
  const cell = document.querySelector(`[data-lesson-calendar-date="${firstDate}"]`);
  assert.ok(cell);
  const primaryId = cell.getAttribute('data-lesson-calendar-session-id');
  const selected = scenario.target === 'primary' ? sessions.find(row => row.id === primaryId)
    : scenario.target === 'different' ? sessions.find(row => row.dateValue !== firstDate)
    : scenario.target === 'makeup' ? sessions.find(row => row.dateValue === firstDate && row.scheduleState === 'makeup')
    : sessions.find(row => row.id === scenario.target);
  assert.ok(selected, 'fixture contains the intended distinct lesson');
  const period = payload.classItem.schedulePlan.billingPeriods.find(row => row.id === selected.periodId)
    || payload.classItem.schedulePlan.billingPeriods[0];
  const open = document.querySelector(`button[aria-label="${period.label} 상세 보기"]`);
  if (open) await act(async () => open.click());
  await editPlan(page, 'UNSAVED PAIR COLOR');
  assert.equal(dirty(), true);
  const before = JSON.stringify(page.observed.lessonPlanDraft);
  const recorder = recordCalendarPairGeometry(scenario);
  const trigger = document.querySelector(`[data-lesson-period-session-id="${selected.id}"] button[aria-pressed]`);
  assert.ok(trigger, 'select via the real monthly-session button');
  await act(async () => {
    trigger.dispatchEvent(new window.Event('pointerdown', { bubbles: true }));
    trigger.click();
  });
  for (let step = 0; step < 5; step++) await act(async () => new Promise(resolve => window.setTimeout(resolve, 12)));
  assert.equal(page.observed.selectedLessonSessionId, selected.id);
  assert.equal(document.querySelector(`[data-lesson-period-session-id="${selected.id}"] button[aria-pressed]`).getAttribute('aria-pressed'), 'true');
  assert.equal(JSON.stringify(page.observed.lessonPlanDraft), before, 'selection preserves all lesson IDs, notes, learning, billing and unsaved inputs');
  assert.equal(dirty(), true);
  assert.equal(saveRequests(page).length, 0);
  if (scenario.hidden) {
    assert.deepEqual(recorder.calendarDates, [], 'never align to the hidden desktop calendar');
  } else {
    assert.ok(recorder.calendarDates.length > 0, 'the selected lesson resolves to its displayed calendar date cell');
    assert.ok(recorder.calendarDates.every(date => date === selected.dateValue), 'never align to a different date');
    if (scenario.route === 'class-schedule') assert.ok(recorder.scrollCalls.some(call => call.target === 'dialog' && call.top > 200), 'dialog alignment runs with the resolved whole date cell');
  }
});

for (const scenario of [
  { name: 'legacy page mouse', route: 'curriculum/lesson-design', pointerType: 'mouse' },
  { name: 'legacy dialog touch', route: 'class-schedule', pointerType: 'touch' },
  { name: 'normalized page mouse', route: 'curriculum/lesson-design', pointerType: 'mouse', normalized: true },
  { name: 'normalized dialog pen', route: 'class-schedule', pointerType: 'pen', normalized: true },
]) test(`calendar activation: ${scenario.name} waits for activation and preserves edited input`, async t => {
  const page = await editor(t, scenario.route);
  if (scenario.normalized) {
    await page.normalized({ status: 'ready', value: { source: 'normalized', data: {
      scheduleRevision: 1, contentHash: 'pointer-fixture', sessions: [
        { id: id(600), session_key: 'session-one', session_date: '2026-08-03', session_number: 1, revision: 1, schedule_state: 'active', memo: 'ORIGINAL' },
        { id: id(601), session_key: 'session-two', session_date: '2026-08-03', session_number: 2, revision: 1, schedule_state: 'active', memo: 'PEER' },
      ],
    } } });
    await act(async () => page.observed.setSelectedLessonSessionId(id(600)));
  } else await refreshDetail(page, calendarPairDetail(false));
  const originalId = page.observed.selectedLessonSessionId;
  const targetId = scenario.normalized ? id(601) : 'same-date-second';
  assert.notEqual(originalId, targetId);
  const originalSession = page.observed.lessonDesignSnapshot.sessions.find(row => row.id === originalId);
  const open = document.querySelector(`button[aria-label="${scenario.normalized ? '2026.08' : '8월'} 상세 보기"]`);
  if (open) await act(async () => open.click());
  const memo = `  unsaved ${scenario.name}\n마지막 입력 보존  `;
  await changeTextarea(document.querySelector(`textarea[aria-label="${originalSession.label} 메모"]`), memo);
  const before = {
    plan: JSON.stringify(page.observed.lessonPlanDraft),
    normalized: JSON.stringify(page.observed.normalizedLessonSessionDrafts),
    writes: page.writes.length,
    editor: document.querySelector('[data-lesson-selected-editor="true"]'),
  };
  const geometry = recordCalendarPairGeometry();
  const trigger = document.querySelector(`[data-lesson-period-session-id="${targetId}"] button[aria-pressed]`);
  assert.ok(trigger);
  const pointer = type => {
    const event = new window.Event(type, { bubbles: true });
    Object.defineProperty(event, 'pointerType', { value: scenario.pointerType });
    Object.defineProperty(event, 'button', { value: 0 });
    return event;
  };
  await act(async () => trigger.dispatchEvent(pointer('pointerdown')));
  assert.equal(page.observed.selectedLessonSessionId, originalId, 'pressing alone must not reflow the editor before pointerup/click');
  assert.equal(document.querySelector('[data-lesson-selected-editor="true"]'), before.editor);
  assert.equal(page.writes.length, before.writes, 'pointerdown alone must not navigate');
  await act(async () => trigger.dispatchEvent(pointer('pointercancel')));
  assert.equal(page.observed.selectedLessonSessionId, originalId, 'cancelled touch/drag must not select a different lesson');
  assert.equal(geometry.calendarDates.length, 0);
  assert.equal(JSON.stringify(page.observed.lessonPlanDraft), before.plan);
  assert.equal(JSON.stringify(page.observed.normalizedLessonSessionDrafts), before.normalized);
  await act(async () => trigger.dispatchEvent(pointer('pointerdown')));
  await act(async () => {
    trigger.dispatchEvent(pointer('pointerup'));
    trigger.click();
  });
  for (let step = 0; step < 5; step++) await act(async () => new Promise(resolve => window.setTimeout(resolve, 12)));
  assert.equal(page.observed.selectedLessonSessionId, targetId);
  assert.ok(geometry.calendarDates.includes('2026-08-03'), 'completed activation pairs the exact lesson with its date cell');
  assert.equal(JSON.stringify(page.observed.lessonPlanDraft), before.plan);
  assert.equal(JSON.stringify(page.observed.normalizedLessonSessionDrafts), before.normalized);
  const originalTrigger = document.querySelector(`[data-lesson-period-session-id="${originalId}"] button[aria-pressed]`);
  await act(async () => originalTrigger.click());
  assert.equal(document.querySelector(`textarea[aria-label="${originalSession.label} 메모"]`).value, memo);
  assert.equal(dirty(), true);
  assert.equal(saveRequests(page).length, 0);
});

test('teacher operations planning reads and selects sessions without creating drafts or writes', async t => {
  const page = await setup(t, 'operations', { workspace: true,
    auth: { role: 'teacher' }, route: 'curriculum/lesson-design',
    search: `?lessonDesign=1&classId=${id(999)}&section=lesson-design-board` });
  await act(async () => page.requests.find(r => r.name === 'get_operations_class_lesson_design_detail_v1').resolve({ error: null, data: detail() }));
  const saved = structuredClone(page.observed.lessonPlanDraft);
  await act(async () => page.observed.updateLessonPlanDraft(current => ({ ...current, teacherForbiddenEdit: true })));
  assert.deepEqual(page.observed.lessonPlanDraft, saved, 'read-only callback preserves original draft');
  await act(async () => { void page.observed.handleSaveLessonPlan(); });
  await act(async () => { void page.observed.previewLessonSessionGeneration(); void page.observed.confirmLessonSessionGeneration(); });
  assert.equal(saveRequests(page).length, 0);
  assert.equal(page.requests.some(r => r.name === 'preview_class_schedule_generation_v1'), false);
  assert.equal([...document.querySelectorAll('button')].some(b => b.textContent.trim() === '일정 저장'), false);
  const expand = document.querySelector('button[aria-label="8월 상세 보기"]');
  assert.ok(expand);
  await act(async () => expand.click());
  const session = document.querySelector('[data-lesson-period-session-id] button[aria-pressed]');
  assert.ok(session, 'saved sessions remain selectable');
  await act(async () => session.click());
  assert.ok(page.observed.selectedLessonSessionId);
  assert.equal(pickerTrigger('추가할 연월').disabled, true);
  assert.equal(pickerTrigger('8월 시작일').disabled, true);
  assert.equal(pickerTrigger('8월 종료일').disabled, true);
  assert.equal(document.querySelector('[data-lesson-time], button[aria-label*="시각 선택"], button[aria-label$="일 지우기"]'), null);
  assert.deepEqual(page.observed.lessonPlanDraft, saved);
  assert.equal(saveRequests(page).length, 0);
});


async function initialAuthoritativeMonth(t, now = '2026-10-27T10:42:00Z') {
  const NativeDate = Date;
  class Clock extends NativeDate {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return new NativeDate(now).getTime(); }
  }
  globalThis.Date = Clock;
  t.after(() => { globalThis.Date = NativeDate; });
  const page = await setup(t, 'operations', { workspace: true, realSchedule: true, route: 'curriculum',
    auth: { role: 'teacher' }, search: `?lessonDesign=1&classId=${id(999)}&section=lesson-design-periods` });
  const payload = detail();
  payload.classItem.scheduleStorageMode = 'normalized';
  payload.classItem.schedulePlan = buildSchedulePlanForSave({ className: 'SYNTHETIC', selectedDays: [1],
    billingPeriods: [{ id: 'saved-april', month: 4, label: '4월', startDate: '2026-04-01', endDate: '2026-04-30' }], sessions: [] });
  await act(async () => page.requests.find(r => r.name === 'get_operations_class_lesson_design_detail_v1').resolve({ error: null, data: payload }));
  return page;
}
const authoritativeReads = page => page.requests.filter(r => r.name === 'get_class_schedule_v1');
const acceptAuthoritativeMonth = (request, sessions = [], source = 'normalized') => act(async () => request.resolve({ error: null,
  data: { authoritativeSource: source, scheduleRevision: 1, sessions } }));
const initialMonthSession = (date, n = 651) => ({ id: id(n), session_key: `synthetic-${n}`, session_date: date, schedule_state: 'active', revision: 1 });

test('curriculum pickers: the initial month uses the Seoul date across UTC New Year', async t => {
  const page = await initialAuthoritativeMonth(t, '2026-12-31T15:01:00Z');
  assert.equal(authoritativeReads(page).length, 1);
  assert.equal(authoritativeReads(page)[0].args.p_date_from, '2027-01-01');
  assert.equal(authoritativeReads(page)[0].args.p_date_to, '2027-01-31');
  await acceptAuthoritativeMonth(authoritativeReads(page)[0], [initialMonthSession('2027-01-04')]);
  await chooseLessonMonth('2026-12', '일정 조회·생성 월');
  assert.equal(authoritativeReads(page).length, 2);
  assert.equal(authoritativeReads(page)[1].args.p_date_from, '2026-12-01');
  assert.equal(authoritativeReads(page)[1].args.p_date_to, '2026-12-31');
  assert.equal(saveRequests(page).length, 0);
});

test('initial normalized month waits for the actual read instead of selecting the earliest legacy period', async t => {
  const page = await initialAuthoritativeMonth(t);
  assert.equal(authoritativeReads(page).length, 1);
  assert.equal(authoritativeReads(page)[0].args.p_date_from, '2026-10-01');
  assert.equal(page.observed.focusedLessonMonthKey, '', 'pending metadata cannot change the requested month');
  await acceptAuthoritativeMonth(authoritativeReads(page)[0], [initialMonthSession('2026-10-02')]);
  assert.equal(page.observed.focusedLessonMonthKey, '2026-10');
  assert.equal(pickerTrigger('일정 조회·생성 월').value, '2026-10');
  assert.match(monthRow('2026-10').textContent, /1회/);
  assert.match(monthRow('2026-04').textContent, /미조회/);
  assert.equal(authoritativeReads(page).length, 1, 'no all-month fanout or redundant read');
  assert.equal(saveRequests(page).length, 0);
  assert.equal(dirty(), false);
});

test('initial normalized month preserves an explicitly selected month and rejects the old initial response', async t => {
  const page = await initialAuthoritativeMonth(t);
  const initial = authoritativeReads(page)[0];
  await act(async () => page.observed.setFocusedLessonMonthKey('2026-11'));
  const selected = authoritativeReads(page).at(-1);
  assert.equal(selected.args.p_date_from, '2026-11-01');
  await acceptAuthoritativeMonth(initial, [initialMonthSession('2026-10-02')]);
  assert.equal(page.observed.focusedLessonMonthKey, '2026-11');
  await acceptAuthoritativeMonth(selected, [initialMonthSession('2026-11-02', 652)]);
  assert.match(monthRow('2026-11').textContent, /1회/);
  assert.deepEqual(page.observed.lessonDesignSnapshot.sessions.map(row => row.dateValue), ['2026-11-02']);
  assert.equal(authoritativeReads(page).length, 2);
  assert.equal(saveRequests(page).length, 0);
});

test('initial normalized month retry keeps the requested month after a read error', async t => {
  const page = await initialAuthoritativeMonth(t);
  await act(async () => authoritativeReads(page)[0].resolve({ data: null, error: { code: 'synthetic', message: 'synthetic read failure' } }));
  assert.equal(page.observed.focusedLessonMonthKey, '');
  const retry = [...document.querySelectorAll('button')].find(el => el.textContent === '다시 조회');
  assert.ok(retry);
  await act(async () => retry.click());
  const request = authoritativeReads(page).at(-1);
  assert.equal(request.args.p_date_from, '2026-10-01');
  await acceptAuthoritativeMonth(request, [initialMonthSession('2026-10-02')]);
  assert.equal(page.observed.focusedLessonMonthKey, '2026-10');
  assert.match(monthRow('2026-10').textContent, /1회/);
  assert.equal(saveRequests(page).length, 0);
});

test('initial normalized month retains the current year and a confirmed empty month', async t => {
  const page = await initialAuthoritativeMonth(t, '2027-01-05T12:00:00Z');
  const request = authoritativeReads(page)[0];
  assert.equal(request.args.p_date_from, '2027-01-01');
  await acceptAuthoritativeMonth(request);
  assert.equal(page.observed.focusedLessonMonthKey, '2027-01');
  assert.match(monthRow('2027-01').textContent, /0회/);
  assert.equal(authoritativeReads(page).length, 1);
  assert.equal(saveRequests(page).length, 0);
});

test('initial legacy month keeps its established first-period selection after authoritative fallback', async t => {
  const page = await initialAuthoritativeMonth(t);
  await acceptAuthoritativeMonth(authoritativeReads(page)[0], [], 'legacy');
  assert.equal(page.observed.focusedLessonMonthKey, '2026-04');
  const request = authoritativeReads(page).at(-1);
  assert.equal(request.args.p_date_from, '2026-04-01');
  await acceptAuthoritativeMonth(request, [], 'legacy');
  assert.equal(page.observed.focusedLessonMonthKey, '2026-04');
  assert.match(document.querySelector('[data-lesson-period-sidebar]').textContent, /4월/);
  assert.equal(saveRequests(page).length, 0);
});

const annualReads = page => page.requests.filter(r => r.name === 'get_class_schedule_month_summary_v1');
const annualPayload = (year = 2026, counts = { 10: 1, 11: 2 }, classId = id(999)) => ({
  classId, year, authoritativeSource: 'normalized', months: Array.from({ length: 12 }, (_, i) => ({ month: i + 1, count: counts[i + 1] || 0 })),
});
const acceptAnnual = (request, payload = annualPayload()) => act(async () => request.resolve({ data: payload, error: null }));

test('annual lesson counts use one bounded summary without loading twelve detail months', async t => {
  const page = await initialAuthoritativeMonth(t);
  await acceptAuthoritativeMonth(authoritativeReads(page)[0], [initialMonthSession('2026-10-02')]);
  assert.equal(annualReads(page).length, 1);
  assert.deepEqual(annualReads(page)[0].args, { p_class_id: id(999), p_year: 2026 });
  await acceptAnnual(annualReads(page)[0]);
  assert.equal(document.querySelectorAll('[data-lesson-month]').length, 12);
  assert.match(monthRow('2026-11').textContent, /2회/);
  assert.match(monthRow('2026-02').textContent, /0회/);
  assert.equal(authoritativeReads(page).length, 1);
  assert.equal(saveRequests(page).length, 0);
});

test('confirmed empty annual month remains selected and detail is still requested independently', async t => {
  const page = await initialAuthoritativeMonth(t);
  await acceptAuthoritativeMonth(authoritativeReads(page)[0], [initialMonthSession('2026-10-02')]);
  await acceptAnnual(annualReads(page)[0]);
  await act(async () => monthRow('2026-02').querySelector('button').click());
  assert.equal(page.observed.focusedLessonMonthKey, '2026-02');
  assert.equal(authoritativeReads(page).at(-1).args.p_date_from, '2026-02-01');
  await acceptAuthoritativeMonth(authoritativeReads(page).at(-1));
  assert.equal(page.observed.focusedLessonMonthKey, '2026-02');
  assert.match(monthRow('2026-02').textContent, /0회/);
  assert.equal(annualReads(page).length, 1, 'same-year selection reuses the current summary only');
});

test('annual failure is not zero and retry preserves the loaded month and filters', async t => {
  const page = await initialAuthoritativeMonth(t);
  await acceptAuthoritativeMonth(authoritativeReads(page)[0], [initialMonthSession('2026-10-02')]);
  await act(async () => annualReads(page)[0].resolve({ data: null, error: { code: 'synthetic', message: 'synthetic' } }));
  assert.doesNotMatch(monthRow('2026-11').textContent, /0회/);
  assert.match(monthRow('2026-10').textContent, /1회/);
  await act(async () => page.observed.setSelectedLessonScheduleState('makeup'));
  await act(async () => document.querySelector('button[aria-label="월별 회차 집계 다시 조회"]').click());
  await acceptAnnual(annualReads(page).at(-1));
  assert.equal(page.observed.selectedLessonScheduleState, 'makeup');
  assert.match(monthRow('2026-10').textContent, /전체 1회.*조건 0회/);
  assert.match(monthRow('2026-11').textContent, /2회/);
  assert.doesNotMatch(monthRow('2026-11').textContent, /조건/);
  assert.equal(authoritativeReads(page).length, 1, 'summary-only retry does not refetch loaded detail');
});

test('annual responses cannot cross year or actor boundaries', async t => {
  const page = await initialAuthoritativeMonth(t);
  await acceptAuthoritativeMonth(authoritativeReads(page)[0], [initialMonthSession('2026-10-02')]);
  const old = annualReads(page)[0];
  await act(async () => page.observed.setFocusedLessonMonthKey('2027-01'));
  await acceptAuthoritativeMonth(authoritativeReads(page).at(-1));
  const next = annualReads(page).at(-1);
  assert.equal(next.args.p_year, 2027);
  await acceptAnnual(old);
  assert.equal(monthRow('2026-11'), null);
  await acceptAnnual(next, annualPayload(2027, { 3: 4 }));
  assert.match(monthRow('2027-03').textContent, /4회/);
  await page.auth({ user: null, role: null });
  assert.equal(document.querySelector('[data-lesson-month]'), null);
});

test('summary and selected-detail disagreement is marked unconfirmed without an automatic request loop', async t => {
  const page = await initialAuthoritativeMonth(t);
  await acceptAuthoritativeMonth(authoritativeReads(page)[0], [initialMonthSession('2026-10-02')]);
  await acceptAnnual(annualReads(page)[0], annualPayload(2026, { 10: 2, 11: 6 }));
  assert.match(monthRow('2026-10').textContent, /1회/);
  assert.doesNotMatch(monthRow('2026-11').textContent, /6회|0회/);
  assert.ok(document.querySelector('button[aria-label="월별 회차 집계 다시 조회"]'));
  assert.equal(annualReads(page).length, 1);
  assert.equal(authoritativeReads(page).length, 1);
});

test('annual and selected counts exclude cancellation states without removing their calendar cells', async t => {
  const page = await initialAuthoritativeMonth(t);
  await acceptAuthoritativeMonth(authoritativeReads(page)[0], ['active','makeup','exception','skipped','tbd'].map((state,i) => ({
    ...initialMonthSession(`2026-10-0${i+2}`, 651+i), schedule_state: state,
  })));
  await acceptAnnual(annualReads(page)[0], annualPayload(2026, { 10: 2, 11: 3 }));
  assert.match(monthRow('2026-10').textContent, /전체 2회/);
  assert.match(monthRow('2026-11').textContent, /전체 3회/);
  assert.equal(Boolean(document.querySelector('button[aria-label="월별 회차 집계 다시 조회"]')), false);
  assert.ok(page.observed.lessonDesignSnapshot.sessions.some(row => row.scheduleState === 'exception'));
  await act(async () => page.observed.setSelectedLessonScheduleState('exception'));
  assert.match(monthRow('2026-10').textContent, /전체 2회.*조건 0회/);
});

test('accepted mutation invalidates the annual summary even when metadata refresh fails', async t => {
  const page = await initialAuthoritativeMonth(t);
  await acceptAuthoritativeMonth(authoritativeReads(page)[0], [initialMonthSession('2026-10-02')]);
  await acceptAnnual(annualReads(page)[0]);
  let refresh;
  await act(async () => { refresh = page.observed.refreshSelectedLessonDetail(page.observed.mutationToken).catch(() => 'failed'); });
  assert.equal(annualReads(page).length,2,'annual invalidation starts before metadata success');
  assert.doesNotMatch(monthRow('2026-11').textContent,/전체 2회/);
  await act(async () => page.requests.filter(r=>r.name==='get_operations_class_lesson_design_detail_v1').at(-1).resolve({data:null,error:{code:'synthetic',message:'synthetic'}}));
  assert.equal(await refresh,'failed');
  await acceptAuthoritativeMonth(authoritativeReads(page).at(-1),[initialMonthSession('2026-10-02')]);
  await acceptAnnual(annualReads(page).at(-1),annualPayload(2026,{10:1,11:3}));
  assert.match(monthRow('2026-11').textContent,/전체 3회/);
  assert.equal(saveRequests(page).length,0,'fixture models the post-mutation refresh without any real mutation');
});

test('leaving the selected class hides an in-flight annual reply', async t => {
  const page = await initialAuthoritativeMonth(t);
  await acceptAuthoritativeMonth(authoritativeReads(page)[0],[initialMonthSession('2026-10-02')]);
  const old=annualReads(page)[0];
  window.history.replaceState(null,'',`/admin/curriculum/lesson-design?classId=${id(998)}&section=lesson-design-periods`);
  await page.render();
  await acceptAnnual(old);
  assert.equal(Boolean(document.querySelector('[data-lesson-month]')),false,'old class counts hidden before new detail');
  assert.equal(saveRequests(page).length,0);
});

test('lesson UX: choosing a mobile lesson opens its exact editor, restores focus and survives resizing without writing', async t => {
  const page = await editor(t, 'curriculum/lesson-design', 390);
  const list = document.querySelector('[data-testid="lesson-mobile-session-list"]');
  const target = list.querySelectorAll('button')[2];
  assert.ok(target);
  assert.equal(document.querySelectorAll('[data-lesson-calendar-date]').length, 0, 'avoid building desktop date controls on a phone');
  const session = page.observed.lessonDesignSnapshot.sessions[2];
  assert.ok(target.textContent.includes(session.dateLabel));
  const scrolled = [];
  window.HTMLElement.prototype.scrollIntoView = function () { scrolled.push(this.getAttribute('data-lesson-period-session-id')); };
  await act(async () => { target.focus(); target.click(); });
  await act(async () => { await new Promise(resolve => window.requestAnimationFrame(() => window.requestAnimationFrame(resolve))); });
  const editorRow = document.querySelector('[data-lesson-selected-editor="true"]');
  assert.equal(editorRow?.getAttribute('data-lesson-period-session-id'), session.id);
  assert.equal(document.activeElement === editorRow.querySelector('button'), true);
  assert.ok(scrolled.includes(session.id), 'editor is above the mobile list and must be revealed');
  assert.equal(target.getAttribute('aria-pressed'), 'true');
  assert.equal(dirty(), false);
  await changeTextarea(editorRow.querySelector('textarea'), '합성 메모\n두 번째 줄');
  assert.match(document.querySelector('[data-lesson-draft-status]').textContent, /저장 전/);
  await resizeLessonWorkspace(1440);
  assert.equal(document.querySelectorAll('[data-testid="lesson-mobile-session-list"] button').length, 0);
  assert.ok(document.querySelector('[data-lesson-calendar-date]'));
  assert.equal(document.querySelector('[data-lesson-selected-editor="true"] textarea').value, '합성 메모\n두 번째 줄');
  assert.equal(dirty(), true);
  assert.equal(saveRequests(page).length, 0);
});

for (const width of [390, 1440]) test(`curriculum pickers: legacy schedule at ${width}px keeps exact minutes and uses shared controls`, async t => {
  const payload = septemberOctoberDetail();
  const row = payload.classItem.schedulePlan.sessions.find(item => item.date === '2026-10-08');
  Object.assign(row, { startTime: '8:07:00', endTime: '24:00:00' });
  const page = await recoveryEditor(t, payload, { route: 'curriculum', width, auth: { role: 'staff' } });
  const panel = await selectLegacyRecoveryRow(page, row.date);
  const sidebar = document.querySelector('[data-lesson-period-sidebar]');
  assert.equal(sidebar.querySelectorAll('input:is([type=date],[type=time],[type=month],[type=datetime-local])').length, 0);
  assert.ok(sidebar.querySelector('button[aria-label^="10월 시작일"][aria-haspopup="dialog"]'));
  assert.ok(sidebar.querySelector('button[aria-label^="10월 종료일"][aria-haspopup="dialog"]'));
  assert.ok(sidebar.querySelector('button[aria-label^="추가할 연월"][aria-haspopup="dialog"]'));
  assert.ok(panel.querySelector('button[aria-label*="보강일"][aria-haspopup="dialog"]'));
  assert.equal(panel.querySelector('input[aria-label$="시작"]').value, '08:07');
  assert.equal(panel.querySelector('input[aria-label$="종료"]').value, '24:00');
  assert.match(panel.querySelector('[data-lesson-duration]').textContent, /953분.*24:00/);
  const time = panel.querySelector('button[aria-label*="시작 시각 선택"]');
  assert.ok(time);
  await act(async () => time.click());
  const selected = document.querySelector('[role=listbox] [aria-selected=true]');
  assert.equal(selected.textContent, '오전 08:07');
  await act(async () => selected.click());
  assert.equal(dirty(), false, 'reselecting the same minute must not rewrite the stored format');
  assert.equal(saveRequests(page).length, 0);
  await changeInput('2026-10-08 시작', '23:47');
  await clickLessonSave();
  assert.equal(saveRequests(page).length, 1);
  const saved = saveRequests(page)[0].args.p_patch.schedule_plan.sessions.find(item => item.id === row.id);
  assert.deepEqual([saved.startTime, saved.endTime], ['23:47', '24:00:00']);
});

test('curriculum pickers: a makeup date edits the selected legacy lesson and can be unlinked before save', async t => {
  const page = await recoveryEditor(t, septemberOctoberDetail(), { route: 'curriculum' });
  const panel = await selectLegacyRecoveryRow(page, '2026-10-08');
  const sourceId = panel.dataset.lessonPeriodSessionId;
  const makeup = panel.querySelector('button[aria-label$="보강일"]');
  const label = makeup.getAttribute('aria-label');
  await chooseLessonDate(label, '2026-10-09', '휴강 보강일');
  const rows = () => page.observed.lessonPlanForSave.sessions;
  const source = () => rows().find(row => row.id === sourceId);
  assert.equal(source().makeupDate, '2026-10-09');
  assert.equal(rows().find(row => row.originalSessionId === sourceId).date, '2026-10-09');
  await act(async () => [...panel.querySelectorAll('button')].find(b => b.textContent.trim() === '보강 해제').click());
  assert.equal(source().makeupDate, '');
  assert.equal(source().scheduleState, 'exception');
  assert.equal(rows().some(row => row.originalSessionId === sourceId), false);
  assert.equal(saveRequests(page).length, 0);
});

test('curriculum pickers: normalized date and time changes use the session draft and keep the revision', async t => {
  const page = await normalizedEditor(t, { start_time: '00:03:00', end_time: '01:17:00' });
  await openNormalizedSidebarSession(id(600), { openDetails: true });
  const panel = document.querySelector('[data-testid="normalized-lesson-session-details"]');
  assert.ok(panel);
  assert.equal(panel.querySelectorAll('input:is([type=date],[type=time],[type=month])').length, 0);
  const date = panel.querySelector('button[aria-label^="수업일"]');
  await act(async () => date.click());
  assert.ok(document.querySelector('[data-slot=calendar] button[data-day="2026-08-03"][data-selected-single=true]'));
  await act(async () => document.querySelector('[data-slot=calendar] button[data-day="2026-08-04"]').click());
  assert.equal(page.observed.normalizedLessonSessionDraft.sessionDate, '2026-08-04');
  await afterPickerClose(date);
  await act(async () => panel.querySelector('button[aria-label*="종료 시각 선택"]').click());
  const options = [...document.querySelectorAll('[role=listbox] [role=option]')];
  assert.ok(options.length > 0, 'the time list opens after selecting a date');
  assert.equal(options.find(item => item.getAttribute('aria-selected') === 'true').textContent, '오전 01:17');
  await act(async () => options.find(item => item.textContent === '오전 01:20').click());
  await afterPickerClose(panel.querySelector('button[aria-label*="종료 시각 선택"]'));
  assert.equal(page.observed.normalizedLessonSessionDraft.endTime, '01:20');
  assert.equal(saveRequests(page).length, 0);
  const save = () => act(async () => { void page.observed.saveNormalizedLessonSession(); });
  await changeInput('2026-08-04 종료', '24:01');
  await save();
  assert.equal(saveRequests(page).length, 0);
  assert.match(page.observed.lessonDesignSaveError, /시간/);
  assert.equal(panel.querySelector('input[aria-label$="종료"]').getAttribute('aria-invalid'), 'true');
  await changeInput('2026-08-04 종료', '24:00');
  await save();
  assert.equal(saveRequests(page).length, 1);
  const args = saveRequests(page)[0].args;
  assert.deepEqual([args.p_session_id, args.p_expected_revision, args.p_session_date, args.p_start_time, args.p_end_time],
    [id(600), 1, '2026-08-04', '00:03:00', '24:00']);
});

test('curriculum pickers: changing only the date preserves exact normalized seconds', async t => {
  const page = await normalizedEditor(t, { start_time: '08:07:01.125', end_time: '08:07:59' });
  await openNormalizedSidebarSession(id(600), { openDetails: true });
  await chooseLessonDate('수업일', '');
  const date = pickerTrigger('수업일');
  assert.ok(document.getElementById(date.getAttribute('aria-describedby'))?.textContent.includes('수업일'));
  await act(async () => { void page.observed.saveNormalizedLessonSession(); });
  assert.equal(saveRequests(page).length, 0);
  await chooseLessonDate('수업일', '2026-08-04');
  assert.equal(date.hasAttribute('aria-describedby'), false);
  await act(async () => { void page.observed.saveNormalizedLessonSession(); });
  assert.equal(saveRequests(page).length, 1);
  const { p_start_time, p_end_time } = saveRequests(page)[0].args;
  assert.deepEqual([p_start_time, p_end_time], ['08:07:01.125', '08:07:59']);
});

test('curriculum pickers: a normalized time pair can be cleared without inferring midnight', async t => {
  const page = await normalizedEditor(t, { start_time: '07:12:00', end_time: '08:47:00' });
  await openNormalizedSidebarSession(id(600), { openDetails: true });
  await changeInput('2026-08-03 시작', '');
  await changeInput('2026-08-03 종료', '');
  assert.equal(document.querySelector('[data-lesson-duration]').textContent, '');
  await act(async () => { void page.observed.saveNormalizedLessonSession(); });
  assert.equal(saveRequests(page).length, 1);
  const { p_start_time, p_end_time } = saveRequests(page)[0].args;
  assert.deepEqual([p_start_time, p_end_time], [null, null]);
});

test('lesson UX: actual legacy times show duration and immediately explain reversed times without writing', async t => {
  const page = await editor(t, 'curriculum/lesson-design');
  await act(async () => document.querySelector('button[aria-label="8월 상세 보기"]').click());
  const panel = () => document.querySelector('[data-lesson-selected-editor="true"]');
  assert.equal(panel().querySelector('button[aria-pressed="true"] ~ div button[aria-pressed="true"]')?.textContent, '정상');
  await changeInput('2026-08-03 시작', '18:10');
  await changeInput('2026-08-03 종료', '19:45');
  assert.match(panel().querySelector('[data-lesson-duration]').textContent, /95분/);
  await changeInput('2026-08-03 종료', '18:10');
  assert.match(panel().querySelector('[data-lesson-duration]').textContent, /종료.*시작/);
  await changeInput('2026-08-03 종료', '17:50');
  assert.equal(panel().querySelector('input[aria-label="2026-08-03 종료"]').getAttribute('aria-invalid'), 'true');
  await clickLessonSave();
  assert.equal(saveRequests(page).length, 0);
  assert.match(page.observed.lessonDesignSaveError, /종료.*시작/);
  assert.equal(dirty(), true);
  await changeInput('2026-08-03 종료', '19:30');
  assert.match(panel().querySelector('[data-lesson-duration]').textContent, /80분/);
  assert.notEqual(panel().querySelector('input[aria-label="2026-08-03 종료"]').getAttribute('aria-invalid'), 'true');
  await clickLessonSave();
  assert.equal(saveRequests(page).length, 1);
  assert.equal(saveRequests(page)[0].args.p_patch.schedule_plan.sessions[0].endTime, '19:30');
});

test('lesson UX: normalized month shows its selected range and pending edits remain identifiable per session', async t => {
  const page = await normalizedEditor(t, { start_time: '17:00', end_time: '18:30' });
  await normalizedMonth(page, '2026-08', [
    {id:id(600), session_key:'session-one',session_date:'2026-08-03',revision:1,schedule_state:'active',start_time:'17:00',end_time:'18:30'},
    {id:id(601), session_key:'session-two',session_date:'2026-08-04',revision:1,schedule_state:'active'},
  ]);
  assert.equal(monthRow('2026-08').querySelector('button')?.getAttribute('aria-pressed'), 'true');
  assert.match(document.querySelector('[data-lesson-loaded-range]').textContent, /2026.08.01.*2026.08.31/);
  await openNormalizedSidebarSession(id(600), { openDetails: true });
  const first = document.querySelector('[data-lesson-selected-editor="true"]');
  assert.match(first.querySelector('[data-lesson-duration]').textContent, /90분/);
  await changeTextarea(first.querySelector('textarea'), '회차별 메모');
  const secondRow = document.querySelector(`[data-lesson-period-session-id="${id(601)}"] button[aria-pressed]`);
  await act(async () => secondRow.click());
  assert.equal(document.querySelector('[data-lesson-selected-editor="true"]').getAttribute('data-lesson-period-session-id'), id(601));
  assert.match(first.textContent, /저장 전/);
  assert.doesNotMatch(document.querySelector('[data-lesson-selected-editor="true"]').textContent, /저장 전/);
  assert.match(document.querySelector('[data-lesson-draft-status]').textContent, /저장 전.*1/);
  assert.equal(saveRequests(page).length, 0);
});

test('lesson UX: deleting a month requires confirmation and cancellation leaves the entire draft intact', async t => {
  const page = await recoveryEditor(t, missingOctoberDetail());
  const before = structuredClone(page.observed.lessonPlanForSave);
  const remove = document.querySelector('button[aria-label="11월 삭제"]');
  assert.ok(remove);
  await act(async () => { remove.focus(); remove.click(); });
  const dialog = document.querySelector('[data-slot="confirmation-dialog-footer"]');
  assert.ok(dialog, 'use the shared cancel-first confirmation');
  assert.deepEqual(page.observed.lessonPlanForSave, before);
  await act(async () => dialog.querySelector('button').click());
  assert.deepEqual(page.observed.lessonPlanForSave, before);
  assert.equal(dirty(), false);
  await act(async () => remove.click());
  await act(async () => document.querySelector('[data-slot="confirmation-dialog-footer"] button[data-variant="destructive"]').click());
  assert.equal(page.observed.lessonPlanForSave.billingPeriods.length, before.billingPeriods.length - 1);
  assert.equal(dirty(), true);
  assert.equal(saveRequests(page).length, 0);
});

test('lesson UX: a normalized lesson rejects missing dates and incomplete or reversed time pairs before any write', async t => {
  const page = await normalizedEditor(t, { start_time: '17:00:00', end_time: '18:30:00' });
  await openNormalizedSidebarSession(id(600), { openDetails: true });
  const save = async () => act(async () => { void page.observed.saveNormalizedLessonSession(); });
  const change = async patch => act(async () => page.observed.updateNormalizedLessonSessionDraft(patch));
  await change({ sessionDate: '', memo: '유지할 메모' });
  await save();
  assert.equal(saveRequests(page).length, 0);
  assert.match(page.observed.lessonDesignSaveError, /수업일/);
  await change({ sessionDate: '2026-08-03', endTime: '' });
  await save();
  assert.equal(saveRequests(page).length, 0, 'a lone start time cannot be saved');
  assert.match(page.observed.lessonDesignSaveError, /시작.*종료/);
  await change({ startTime: '', endTime: '17:45' });
  await save();
  assert.equal(saveRequests(page).length, 0, 'a lone end time cannot be saved');
  for (const endTime of ['16:55', '17:00']) {
    await change({ startTime: '17:00:00', endTime });
    await save();
    assert.equal(saveRequests(page).length, 0);
    assert.match(page.observed.lessonDesignSaveError, /종료.*시작/);
  }
  await change({ startTime: '22:00:00', endTime: '24:00:00' });
  assert.match(document.querySelector('[data-lesson-duration]').textContent, /120분.*24:00/);
  await save();
  assert.equal(saveRequests(page).length, 1);
  const { p_memo, p_start_time, p_end_time } = saveRequests(page)[0].args;
  assert.deepEqual([p_memo, p_start_time, p_end_time], ['유지할 메모', '22:00:00', '24:00:00']);
});

test('lesson UX: the month picker does not also toggle details and the generation preview can be dismissed without writing', async t => {
  const page = await normalizedEditor(t);
  await normalizedMonth(page, '2026-08', [{ id:id(600), session_key:'session-one', session_date:'2026-08-03', revision:1, schedule_state:'active' }]);
  const picker = monthRow('2026-08').querySelector('button');
  const detail = document.querySelector('button[aria-label="2026.08 상세 보기"]');
  assert.ok(detail && detail !== picker);
  await act(async () => detail.click());
  await act(async () => picker.click());
  assert.equal(detail.getAttribute('aria-expanded'), 'true');
  await act(async () => { void page.observed.previewLessonSessionGeneration(); });
  const preview = page.requests.findLast(r => r.name === 'preview_class_lesson_session_generation_v1');
  await act(async () => preview.resolve({ error: null, data: { creatableCount: 1, existingCount: 0,
    candidates: [{sessionKey: 'new', sessionDate: '2026-08-31', status: 'creatable'}] } }));
  const cancel = document.querySelector('button[aria-label="일정 생성 미리보기 닫기"]');
  assert.ok(cancel);
  await act(async () => cancel.click());
  assert.equal(document.querySelectorAll('[aria-label="일정 생성 미리보기"]').length, 0);
  assert.equal(page.requests.some(request => request.name === 'generate_class_lesson_sessions_v1'), false);
  assert.equal(dirty(), false);
});

test('lesson UX: a new class without periods offers a first month instead of ineffective month filters', async t => {
  const payload = detail();
  Object.assign(payload.classItem, { subject: '영어', schedule: '월수 18:00-20:00',
    schedulePlan: { selectedDays: [1, 3], sessions: [], billingPeriods: [] } });
  const page = await recoveryEditor(t, payload);
  assert.equal(page.observed.lessonDesignSnapshot.billingPeriods.length, 0);
  assert.doesNotMatch(document.body.textContent, /현재 필터에 맞는 생성 일정|모든 월 보기/);
  assert.equal(dirty(), false);
  await chooseLessonMonth('2027-01');
  const add = [...document.querySelectorAll('button')].find(button => button.textContent === '월 추가');
  assert.equal(add.disabled, false);
  await act(async () => add.click());
  assert.ok(document.querySelector('[data-lesson-calendar-month="2027-01"]'));
  assert.equal(page.observed.lessonPlanForSave.sessions.length, 8);
  assert.equal(document.querySelector('button[aria-label="1월 삭제"]').disabled, true);
  assert.equal(saveRequests(page).length, 0);
});

test('lesson UX: a date on a non-sticky tablet opens the matching session above the calendar', async t => {
  const page = await setup(t, 'operations', { workspace: true, width: 1024, auth: { role: 'teacher' },
    route: 'curriculum/lesson-design', search: `?lessonDesign=1&classId=${id(999)}&section=lesson-design-board` });
  await act(async () => page.requests.find(r => r.name === 'get_operations_class_lesson_design_detail_v1').resolve({ error: null, data: detail() }));
  await normalizedMonth(page, '2026-08', [{ id:id(600), session_key:'session-one', session_date:'2026-08-03', revision:1, schedule_state:'active' }]);
  const scrolled = [];
  window.HTMLElement.prototype.scrollIntoView = function () { scrolled.push(this.getAttribute('data-lesson-period-session-id')); };
  await act(async () => document.querySelector('[data-lesson-calendar-date="2026-08-03"]').click());
  const panel = document.querySelector('[data-lesson-selected-editor="true"]');
  assert.equal(panel.dataset.lessonPeriodSessionId, id(600));
  assert.equal(panel.querySelector('button') === document.activeElement, true);
  assert.ok(scrolled.includes(id(600)));
  assert.equal(dirty(), false);
  assert.equal(saveRequests(page).length, 0);
});

test('normalized cross-month period pickers read, number, display, and preview outside-month dates without false mismatch', async t => {
  const page = await setup(t, 'operations', { workspace: true, realSchedule: true, route: 'curriculum',
    auth: { role: 'admin' }, search: `?lessonDesign=1&classId=${id(999)}&section=lesson-design-periods` });
  const payload = detail();
  payload.classItem.scheduleStorageMode = 'normalized';
  payload.classItem.schedulePlan = { selectedDays: [1, 3, 5], billingPeriods: [], sessions: [] };
  await act(async () => page.requests.find(r => r.name === 'get_operations_class_lesson_design_detail_v1').resolve({ error: null, data: payload }));
  const firstRead = authoritativeReads(page)[0];
  await acceptAuthoritativeMonth(firstRead, []);
  await act(async () => page.observed.setFocusedLessonMonthKey('2026-12'));
  const decRead = authoritativeReads(page).at(-1);
  assert.equal(decRead.args.p_date_from, '2026-12-01');
  assert.equal(decRead.args.p_date_to, '2026-12-31');
  await acceptAuthoritativeMonth(decRead, [
    { id: id(701), session_key: 'dec-2', session_date: '2026-12-02', schedule_state: 'active', revision: 1 },
  ]);
  await acceptAnnual(annualReads(page).at(-1), annualPayload(2026, { 12: 1 }));

  // Change 12월 start date to 2026-11-30 (cross-month billing start!).
  await chooseLessonDate('12월 시작일', '2026-11-30');
  const crossRead = authoritativeReads(page).at(-1);
  assert.equal(crossRead.args.p_date_from, '2026-11-30');
  assert.equal(crossRead.args.p_date_to, '2026-12-31');
  await acceptAuthoritativeMonth(crossRead, [
    { id: id(700), session_key: 'nov-30', session_date: '2026-11-30', schedule_state: 'active', revision: 1 },
    { id: id(701), session_key: 'dec-2', session_date: '2026-12-02', schedule_state: 'active', revision: 1 },
  ]);

  // Must NOT remain stuck loading and must NOT show annual summary mismatch alert.
  assert.equal(document.querySelector('[data-lesson-month-feedback]'), null);
  assert.equal(document.querySelector('button[aria-label="월별 회차 집계 다시 조회"]'), null);
  assert.match(document.querySelector('[data-lesson-loaded-range]').textContent, /2026\.11\.30.*2026\.12\.31/);

  // 2026-11-30 appears as 1회차 directly inside December's calendar card!
  const decCard = document.querySelector('[data-lesson-calendar-month="2026-12"]');
  assert.ok(decCard);
  const nov30Cell = decCard.querySelector('[data-lesson-calendar-date="2026-11-30"]');
  assert.ok(nov30Cell && nov30Cell.tagName === 'BUTTON');
  assert.match(nov30Cell.textContent, /11\/30/);
  assert.match(nov30Cell.textContent, /1회차/);

  // Preview generation uses the exact cross-month range.
  await act(async () => { void page.observed.previewLessonSessionGeneration(); });
  const preview = page.requests.filter(r => r.name === 'preview_class_lesson_session_generation_v1').at(-1);
  assert.equal(preview.args.p_date_from, '2026-11-30');
  assert.equal(preview.args.p_date_to, '2026-12-31');
});

test('lesson UX: editing a full-year plan only evaluates date ranges for missing totals', () => {
  const summarize = modules(null, { '@/providers/auth-provider': {} })('src/features/operations/class-schedule-workspace.tsx').__testSummarizePeriods;
  const periods = Array.from({ length: 12 }, (_, index) => {
    const month = '2027-' + String(index + 1).padStart(2, '0');
    return { id: month, startDate: month + '-01', endDate: month + '-28', sessionCount: index + 1 };
  });
  let dateReads = 0;
  const sessions = Array.from({ length: 104 }, (_, index) => ({
    monthKey: periods[index % 12].id, progressLabel: index % 2 ? '완료' : '대기',
    get dateValue() { dateReads++; return this.monthKey + '-01'; },
  }));
  const counts = summary => summary.periodSummariesWithSessionCounts.map(period => period.sessionCount);
  const annual = summarize(sessions, periods);
  assert.deepEqual(counts(annual), periods.map(period => period.sessionCount));
  assert.equal(annual.monthSummaries.length, 12);
  assert.equal(annual.completedSessionCount, 52);
  assert.equal(annual.pendingSessionCount, 52);
  assert.equal(dateReads, 0, 'supplied period totals already cover every month');

  const rows = [
    { dateValue: '2027-01-01' }, { dateValue: '2027-01-28' }, { dateValue: '2027-01-29' },
    { periodId: '2027-01' }, { dateValue: '2027-02-14' }, { dateValue: 'not-a-date' },
  ];
  const missing = { ...periods[0], sessionCount: 0 };
  assert.deepEqual(counts(summarize(rows, [missing, periods[1]])), [3, 2]);
  // A legacy plan may repeat a period ID. The fallback count aggregates that ID across both ranges.
  assert.deepEqual(counts(summarize(rows, [missing, { ...periods[1], id: missing.id }])), [5, 2]);
});

test('lesson UX: keyboard focus below the sticky save feedback uses its measured height', async t => {
  const page = await editor(t, 'curriculum/lesson-design', 390);
  const region = document.querySelector('[data-testid="lesson-design-page-scroll"]');
  const toolbar = region.querySelector('[data-testid="lesson-design-bottom-action-bar"]').closest('.sticky');
  const month = pickerTrigger('추가할 연월', region);
  assert.ok(month && toolbar);
  assert.match(region.style.getPropertyValue('--lesson-toolbar-height'), /^\d+px$/);
  const fieldRegion = [...region.children].find(child => child.contains(month));
  assert.equal(fieldRegion.contains(toolbar), false, 'the toolbar keeps its own focus behavior');
  assert.ok(fieldRegion.classList.contains('[&_:focus-visible]:scroll-mt-[var(--lesson-toolbar-height,96px)]'),
    'tabbing out of a long conflict message must leave the focused field below the toolbar');
  await act(async () => month.focus());
  assert.equal(document.activeElement, month);
  assert.equal(dirty(), false);
  assert.equal(saveRequests(page).length, 0);
});

function sharedPeriodDetail() {
  const payload = missingOctoberDetail(), plan = payload.classItem.schedulePlan;
  const november = plan.billingPeriods.find(period => period.month === 11);
  const december = plan.billingPeriods.find(period => period.month === 12);
  for (const row of plan.sessions) if (row.billingId === december.id) row.billingId = november.id;
  december.id = november.id;
  return payload;
}

test('release safety: a memo outside repeated periods never regenerates or drops other saved lessons', async t => {
  const payload = sharedPeriodDetail(), saved = structuredClone(payload.classItem.schedulePlan);
  const page = await recoveryEditor(t, payload, { auth: { role: 'staff' } });
  const panel = await selectLegacyRecoveryRow(page, '2026-09-01');
  const memo = '  9월 메모만\n수정  ';
  await changeTextarea(panel.querySelector('textarea'), memo);
  await clickLessonSave();
  assert.equal(saveRequests(page).length, 1, page.observed.lessonDesignSaveError);
  const { p_expected_schedule_plan, p_patch: { schedule_plan: sent } } = saveRequests(page)[0].args;
  assert.deepEqual(p_expected_schedule_plan, saved);
  assert.equal(sent.sessions.length, 70);
  assert.deepEqual(sent.sessions, saved.sessions.map(row => row.date === '2026-09-01' ? { ...row, memo } : row));
  assert.deepEqual(sent.billingPeriods, saved.billingPeriods);
  assert.deepEqual(payload.classItem.schedulePlan, saved);
});

test('release safety: repeated periods cannot be changed or removed, distinct periods remain editable', async t => {
  const payload = sharedPeriodDetail(), saved = structuredClone(payload.classItem.schedulePlan);
  const page = await recoveryEditor(t, payload);
  for (const month of [11, 12]) {
    const remove = document.querySelector('button[aria-label="' + month + '월 삭제"]');
    assert.equal(remove.disabled, true);
    await act(async () => remove.click());
    assert.equal(document.querySelector('[data-slot="confirmation-dialog-footer"]'), null);
    for (const label of ['시작일', '종료일']) {
      assert.equal(pickerTrigger(month + '월 ' + label).disabled, true);
    }
  }
  assert.equal(dirty(), false);
  assert.equal(scheduleSaveButton().disabled, true);
  await clickLessonSave();
  await act(async () => { void page.observed.handleSaveLessonPlan(); });
  assert.equal(saveRequests(page).length, 0);
  assert.deepEqual(page.observed.lessonPlanForSave.sessions, saved.sessions);
  assert.deepEqual(page.observed.lessonPlanForSave.billingPeriods, saved.billingPeriods);
  const remove = document.querySelector('button[aria-label="9월 삭제"]');
  assert.equal(remove.disabled, false);
  await act(async () => remove.click());
  await act(async () => document.querySelector('[data-slot="confirmation-dialog-footer"] button[data-variant="destructive"]').click());
  await clickLessonSave();
  assert.equal(saveRequests(page).length, 1, page.observed.lessonDesignSaveError);
  const sent = saveRequests(page)[0].args.p_patch.schedule_plan;
  assert.deepEqual(sent.billingPeriods, saved.billingPeriods.filter(period => period.month !== 9));
  assert.deepEqual(sent.sessions, saved.sessions.filter(row => !row.date.startsWith('2026-09-')));
});

test('release safety: calendar selects one editable lesson in shared periods without duplicating the editor', async t => {
  const payload = sharedPeriodDetail(), saved = structuredClone(payload.classItem.schedulePlan);
  const page = await recoveryEditor(t, payload);
  const date = '2026-12-01', row = saved.sessions.find(item => item.date === date);
  const cells = [...document.querySelectorAll('[data-lesson-calendar-date="' + date + '"]')];
  const cell = cells.find(item => item.dataset.lessonCalendarSessionId === row.id);
  assert.equal(cell.tagName, 'BUTTON');
  assert.equal(cells.filter(element => element.tagName === 'BUTTON').length, 1);
  assert.equal(cell.draggable, false);
  assert.equal(cell.title, '회차 보기');
  await act(async () => cell.click());
  assert.equal(dirty(), false);
  assert.equal(page.observed.selectedLessonSessionId, row.id);
  const panels = document.querySelectorAll('[data-lesson-selected-editor="true"]');
  assert.equal(panels.length, 1);
  assert.equal(document.querySelectorAll('[data-lesson-period-session-id]').length, 16);
  assert.equal(panels[0].dataset.lessonPeriodSessionId, row.id);
  const memo = '12월 한 회차만 변경';
  await changeTextarea(panels[0].querySelector('textarea'), memo);
  await clickLessonSave();
  assert.equal(saveRequests(page).length, 1, page.observed.lessonDesignSaveError);
  const sent = saveRequests(page)[0].args.p_patch.schedule_plan;
  assert.deepEqual(sent.sessions, saved.sessions.map(entry => entry.id === row.id ? { ...row, memo } : entry));
  assert.deepEqual(sent.billingPeriods, saved.billingPeriods);
});

test('release range: restoring a period preserves materialized lesson identity, progress and exact order in the request', async t => {
  const payload = septemberOctoberDetail(), before = structuredClone(payload.classItem.schedulePlan);
  const page = await recoveryEditor(t, payload);
  assert.equal(dirty(), false);
  await chooseLessonDate('9월 시작일', '2026-09-03');
  assert.equal(dirty(), true);
  assert.equal(saveRequests(page).length, 0);
  await chooseLessonDate('9월 시작일', '2026-09-01');
  const changed = dirty();
  assert.deepEqual(page.observed.lessonPlanForSave.sessions, before.sessions);
  await clickLessonSave();
  assert.equal(saveRequests(page).length, 1, page.observed.lessonDesignSaveError);
  const sent = saveRequests(page)[0].args.p_patch.schedule_plan;
  assert.deepEqual(sent.sessions, before.sessions);
  assert.deepEqual(sent.billingPeriods, before.billingPeriods);
  assert.deepEqual(sent.history, before.history);
  assert.equal(changed, false);
});

test('release race: a readback containing a peer edit never becomes the version of an older dirty lesson draft', async t => {
  const payload = septemberOctoberDetail();
  const page = await recoveryEditor(t, payload);
  const firstDate = '2026-09-01';
  await act(async () => document.querySelector('button[aria-label="9월 상세 보기"]').click());
  const first = payload.classItem.schedulePlan.sessions.find(row => row.date === firstDate);
  const item = [...document.querySelectorAll('[data-lesson-period-session-id]')].find(element => element.dataset.lessonPeriodSessionId === first.id);
  assert.ok(item);
  const textarea = () => item.querySelector('textarea');
  if (!textarea()) await act(async () => item.querySelector('button').click());
  await changeTextarea(textarea(), '첫 저장');
  await clickLessonSave();
  const firstSave = saveRequests(page)[0];
  assert.equal(pickerTrigger('9월 시작일').disabled, true);
  const submitted = structuredClone(firstSave.args.p_patch.schedule_plan);
  assert.equal(submitted.sessions[0].memo, '첫 저장');
  await changeTextarea(textarea(), '응답 대기 중 새 입력');
  await act(async () => firstSave.resolve({error: null, data: null}));
  const reads = page.requests.filter(request => request.name === 'get_operations_class_lesson_design_detail_v1');
  assert.equal(reads.length, 2);
  const fresh = structuredClone(payload);
  fresh.classItem.schedulePlan = structuredClone(submitted);
  fresh.classItem.schedulePlan.sessions.at(-1).teacherNote = '다른 사용자가 쓴 기록';
  await act(async () => reads.at(-1).resolve({error: null, data: fresh}));
  assert.equal(dirty(), true);
  assert.equal(page.observed.lessonPlanForSave.sessions[0].memo, '응답 대기 중 새 입력');
  assert.equal(pickerTrigger('9월 시작일').disabled, false);
  await clickLessonSave();
  assert.equal(saveRequests(page).length, 2);
  const attempt = saveRequests(page).at(-1);
  assert.deepEqual(attempt.args.p_expected_schedule_plan, submitted);
  assert.notDeepEqual(attempt.args.p_expected_schedule_plan, fresh.classItem.schedulePlan);
  assert.notEqual(attempt.args.p_request_key, firstSave.args.p_request_key);
  await act(async () => attempt.resolve({ data: null, error: { code: 'P0001', message: 'class_schedule_stale' } }));
  assert.equal(dirty(), true);
  assert.match(page.observed.lessonDesignSaveError, /변경.*저장하지 않았습니다.*새로고침/);
  assert.equal(page.observed.lessonPlanForSave.sessions[0].memo, '응답 대기 중 새 입력');
  assert.equal(saveRequests(page).length, 2);
});

for (const cleared of ['', '2026-08-31']) test(`release range: a first invalid end date (${cleared || 'empty'}) then a trim and undo keep the entire payload`, async t => {
  const payload = septemberOctoberDetail(), before = structuredClone(payload.classItem.schedulePlan);
  const page = await recoveryEditor(t, payload);
  await chooseLessonDate('9월 종료일', cleared);
  assert.equal(scheduleSaveButton().disabled, true);
  await chooseLessonDate('9월 종료일', '2026-09-24');
  assert.deepEqual(page.observed.lessonPlanForSave.sessions, before.sessions.filter(row => row.date !== '2026-09-29'));
  await chooseLessonDate('9월 종료일', '2026-09-29');
  await clickLessonSave();
  assert.equal(saveRequests(page).length, 1, page.observed.lessonDesignSaveError);
  assert.deepEqual(saveRequests(page)[0].args.p_patch.schedule_plan, before);
  assert.deepEqual(saveRequests(page)[0].args.p_expected_schedule_plan, before);
});

for (const withId of [true, false]) for (const position of [7, 8]) for (const partial of [false, true]) test(
  `release range: reapplying a clipped makeup preserves one original link and allows unlink (stable ID ${withId}, position ${position}, partial ${partial})`, async t => {
  const payload = septemberOctoberDetail();
  const plan = payload.classItem.schedulePlan;
  const source = plan.sessions.find(row => row.date === '2026-09-15');
  Object.assign(source, { state: 'exception', scheduleState: 'exception', makeupDate: '2026-09-28' });
  plan.sessionStates[source.date] = { state: 'exception', makeupDate: source.makeupDate };
  const linked = { id: 'retained-makeup', sessionKey: 'retained-makeup', billingId: source.billingId,
    date: source.makeupDate, originalDate: source.date, ...(withId ? { originalSessionId: source.id } : {}),
    state: 'makeup', scheduleState: 'makeup', sessionNumber: null, memo: '보강 메모', teacherNote: '기존 보강 기록' };
  plan.sessions.splice(position, 0, linked);
  const before = structuredClone(plan);
  const page = await recoveryEditor(t, payload);
  await chooseLessonDate('9월 종료일', '2026-09-24');
  const panel = await selectLegacyRecoveryRow(page, source.date);
  const apply = [...panel.querySelectorAll('button')].find(button => button.textContent === '보강 적용');
  assert.equal(apply.disabled, false);
  await act(async () => apply.click());
  if (partial) await chooseLessonDate('9월 종료일', '2026-09-25');
  await chooseLessonDate('9월 종료일', '2026-09-29');
  await clickLessonSave();
  assert.equal(saveRequests(page).length, 1, page.observed.lessonDesignSaveError);
  const sent = saveRequests(page)[0].args.p_patch.schedule_plan;
  assert.deepEqual(sent.sessions.filter(row => row.originalDate === source.date), [linked]);
  assert.deepEqual(sent.sessions, before.sessions);
  await act(async () => saveRequests(page)[0].resolve({data:null, error:{ code:'synthetic_transport', message: 'test retry' }}));
  const button = [...document.querySelectorAll('[data-lesson-selected-editor="true"] button')].find(item => item.textContent === '보강 해제');
  assert.ok(button);
  await act(async () => button.click());
  assert.equal(page.observed.lessonPlanForSave.sessions.filter(row => row.originalDate === source.date).length, 0);
  assert.equal(page.observed.lessonPlanForSave.sessions.find(row => row.id === source.id).makeupDate, '');
});

for (const route of ['curriculum', 'curriculum/lesson-design']) test(
  `release range: temporary selection fallback stays on ${route} and saves the typed draft`, async t => {
  const payload = septemberOctoberDetail(), before = structuredClone(payload.classItem.schedulePlan);
  const first = before.sessions[0], returnTo = '/admin/curriculum?classroom=A&page=2';
  const query = new URLSearchParams({ lessonDesign: '1', classId: id(999), section: 'lesson-design-periods', returnTo });
  const page = await recoveryEditor(t, payload, { route, search: '?' + query });
  const panel = await selectLegacyRecoveryRow(page, first.date);
  const memo = '기간을 바꾸기 전 입력한 메모';
  await changeTextarea(panel.querySelector('textarea'), memo);
  assert.equal(new URLSearchParams(window.location.search).get('sessionId'), first.id);
  const mark = page.writes.length;
  await chooseLessonDate('9월 시작일', '2026-09-03');
  assert.equal(dirty(), true);
  assert.equal(new URLSearchParams(window.location.search).get('sessionId'), before.sessions[1].id);
  await chooseLessonDate('9월 시작일', '2026-09-01');
  const writes = page.writes.slice(mark).map(href => new URL(href, window.location.origin));
  assert.ok(writes.length > 0, 'the temporary selection updated the URL');
  for (const url of writes) {
    assert.equal(url.pathname, '/admin/' + route, 'leaving this entry unmounts the unsaved editor');
    assert.equal(url.searchParams.get('returnTo'), returnTo);
    assert.equal(url.searchParams.get('classId'), id(999));
    assert.equal(url.searchParams.get('lessonDesign'), '1');
  }
  const restored = await selectLegacyRecoveryRow(page, first.date);
  assert.equal(restored.querySelector('textarea').value, memo);
  assert.equal(dirty(), true);
  assert.equal(saveRequests(page).length, 0);
  await clickLessonSave();
  assert.equal(saveRequests(page).length, 1);
  const args = saveRequests(page)[0].args;
  assert.deepEqual(args.p_expected_schedule_plan, before);
  assert.deepEqual(args.p_patch.schedule_plan.sessions, before.sessions.map(row => row.id === first.id ? { ...row, memo } : row));
});

test('normalized PR3: month range change is draft-only and batch save persists via save_class_billing_period_v1 LAST', async t => {
  const page = await normalizedEditor(t);
  const billing = () => page.requests.filter(r => r.name === 'save_class_billing_period_v1');
  const sessions = () => page.requests.filter(r => r.name === 'save_class_lesson_session_v1');
  const batchSave = () => document.querySelector('[data-testid="normalized-batch-save-button"]');
  // Edit both a session and the billing period before clicking 일정 저장.
  await act(async () => document.querySelector('[data-lesson-calendar-date="2026-08-03"]').click());
  await chooseLessonDate('8월 시작일', '2026-07-31');
  assert.equal(billing().length, 0, 'period change stays draft-only until 일정 저장');
  assert.equal(sessions().length, 0, 'session toggle stays draft-only until 일정 저장');
  // Changing range causes a read-only refresh for the wider window; resolve it.
  await page.normalized({ status: 'ready', value: { source: 'normalized', data: { scheduleRevision: 1, contentHash: 'wide', sessions: [
    { id: id(600), session_key: 'session-one', session_date: '2026-08-03', session_number: 1, revision: 1, schedule_state: 'active' },
  ] } } });
  assert.equal(batchSave().disabled, false);
  assert.match(batchSave().textContent, /일정 저장 \(2\)/);
  await act(async () => batchSave().click());
  assert.equal(sessions().length, 1, 'session edit commits before billing period retagging');
  assert.equal(billing().length, 0);
  await act(async () => sessions()[0].resolve({ error: null, data: { revision: 2 } }));
  assert.equal(billing().length, 1);
  assert.equal(billing()[0].args.p_class_id, id(999));
  assert.equal(billing()[0].args.p_expected_schedule_revision, 1);
  assert.equal(billing()[0].args.p_year, 2026);
  assert.equal(billing()[0].args.p_month, 8);
  assert.equal(billing()[0].args.p_start_date, '2026-07-31');
  assert.equal(billing()[0].args.p_end_date, '2026-08-31');
  assert.deepEqual(billing()[0].args.p_expected_period, { exists: false });
  const detailReadsBefore = page.requests.filter(r => r.name === 'get_operations_class_lesson_design_detail_v1').length;
  await act(async () => billing()[0].resolve({ data: null, error: { code: '22023', message: 'class_schedule_billing_period_overlap' } }));
  const reload = page.requests.filter(r => r.name === 'get_operations_class_lesson_design_detail_v1').at(-1);
  assert.equal(page.requests.filter(r => r.name === 'get_operations_class_lesson_design_detail_v1').length, detailReadsBefore + 1,
    'rejected period save reloads the authoritative range instead of pinning the pre-save override');
  await act(async () => reload.resolve({ error: null, data: detail() }));
  assert.match(page.observed.lessonDesignSaveError, /겹칩니다/);
  assert.match(pickerTrigger('8월 시작일').getAttribute('aria-label'), /2026\. 08\. 01\./, 'failed period save shows the authoritative range, not a stale override');
  assert.match(pickerTrigger('8월 종료일').getAttribute('aria-label'), /2026\. 08\. 31\./);
  await chooseLessonDate('8월 시작일', '2026-07-31');
  await page.normalized({ status: 'ready', value: { source: 'normalized', data: { scheduleRevision: 1, contentHash: 'wide2', sessions: [
    { id: id(600), session_key: 'session-one', session_date: '2026-08-03', session_number: 1, revision: 2, schedule_state: 'exception' },
  ] } } });
  await act(async () => batchSave().click());
  assert.equal(billing().length, 2);
  await act(async () => billing()[1].resolve({ error: null, data: { classId: id(999), scheduleRevision: 1, retaggedCount: 1,
    billingPeriod: { id: 'period:2026-08', month: 8, label: '8월', color: '#3182f6', startDate: '2026-07-31', endDate: '2026-08-31' } } }));
  const read = page.requests.filter(r => r.name === 'get_operations_class_lesson_design_detail_v1').at(-1);
  await act(async () => read.resolve({ error: null, data: detail() }));
  assert.match(page.observed.lessonDesignSaveNotice, /일정 변경/);
});

test('normalized PR3: empty calendar date cycles 5 states in draft and commits on 일정 저장', async t => {
  const page = await normalizedEditor(t, { start_time: '17:00:00', end_time: '19:00:00',
    teacher_catalog_id: id(101), classroom_catalog_id: id(201) });
  const creates = () => page.requests.filter(r => r.name === 'create_class_lesson_session_v1');
  const batchSave = () => document.querySelector('[data-testid="normalized-batch-save-button"]');
  const emptyCell = () => document.querySelector('[data-lesson-calendar-date="2026-08-04"]');
  assert.equal(emptyCell().tagName, 'BUTTON');
  // 1st click: active (정상)
  await act(async () => emptyCell().click());
  assert.equal(creates().length, 0, 'empty cell click drafts locally with zero immediate RPC');
  assert.equal(emptyCell().getAttribute('data-lesson-calendar-state'), 'active');
  assert.match(batchSave().textContent, /일정 저장 \(1\)/);
  // 2nd click: exception (휴강)
  await act(async () => emptyCell().click());
  assert.equal(emptyCell().getAttribute('data-lesson-calendar-state'), 'exception');
  // 3rd click: makeup (보강)
  await act(async () => emptyCell().click());
  assert.equal(emptyCell().getAttribute('data-lesson-calendar-state'), 'makeup');
  // 4th click: tbd (미정)
  await act(async () => emptyCell().click());
  assert.equal(emptyCell().getAttribute('data-lesson-calendar-state'), 'tbd');
  // 5th click: cleared (해제)
  await act(async () => emptyCell().click());
  assert.equal(emptyCell().getAttribute('data-lesson-calendar-state'), '');
  assert.equal(batchSave().disabled, true);
  assert.equal(creates().length, 0);
  // Draft again and commit as active.
  await act(async () => emptyCell().click());
  await act(async () => batchSave().click());
  assert.equal(creates().length, 1);
  assert.equal(creates()[0].args.p_class_id, id(999));
  assert.equal(creates()[0].args.p_expected_schedule_revision, 1);
  assert.equal(creates()[0].args.p_session_date, '2026-08-04');
  assert.equal(creates()[0].args.p_schedule_state, 'active');
  assert.equal(creates()[0].args.p_start_time, '17:00');
  assert.equal(creates()[0].args.p_end_time, '19:00');
  assert.equal(creates()[0].args.p_teacher_catalog_id, id(101));
  assert.equal(creates()[0].args.p_classroom_catalog_id, id(201));
  await act(async () => creates()[0].resolve({ error: null, data: { id: id(601), session_date: '2026-08-04', revision: 0 } }));
  const read = page.requests.filter(r => r.name === 'get_operations_class_lesson_design_detail_v1').at(-1);
  await act(async () => read.resolve({ error: null, data: detail() }));
  assert.match(page.observed.lessonDesignSaveNotice, /일정 변경/);
  assert.equal(batchSave().disabled, true);
});

test('normalized PR3: dragging saved session commits makeup pair via batch save with expectedMakeup CAS', async t => {
  const page = await editor(t);
  await page.normalized({ status: 'ready', value: { source: 'normalized', data: { scheduleRevision: 1, contentHash: 'safe-hash', sessions: [
    { id: id(600), session_key: 'session-one', session_date: '2026-08-03', revision: 2, schedule_state: 'active',
      start_time: '17:00:00', end_time: '19:00:00', teacher_catalog_id: id(101), classroom_catalog_id: id(201), memo: 'SOURCE' },
    { id: id(601), session_key: 'makeup-one', session_date: '2026-08-06', revision: 4, schedule_state: 'makeup',
      makeup_of_session_id: id(600), start_time: '15:00:00', end_time: '16:30:00',
      teacher_catalog_id: id(102), classroom_catalog_id: id(202), memo: 'EXISTING MAKEUP' },
  ] } } });
  const source = document.querySelector('[data-lesson-calendar-date="2026-08-03"]');
  const target = document.querySelector('[data-lesson-calendar-date="2026-08-08"]');
  await act(async () => {
    const startEvent = new window.Event('dragstart', { bubbles: true, cancelable: true });
    startEvent.dataTransfer = { effectAllowed: '', setData() {} };
    source.dispatchEvent(startEvent);
  });
  await act(async () => {
    const dropEvent = new window.Event('drop', { bubbles: true, cancelable: true });
    dropEvent.dataTransfer = { getData: () => '2026-08-03' };
    target.dispatchEvent(dropEvent);
  });
  const batchSave = document.querySelector('[data-testid="normalized-batch-save-button"]');
  assert.match(batchSave.textContent, /일정 저장 \(1\)/, 'dragged source exception + pair count as 1 change');
  await act(async () => batchSave.click());
  const pairs = page.requests.filter(r => r.name === 'save_class_lesson_makeup_pair_v1');
  assert.equal(pairs.length, 1);
  assert.equal(pairs[0].args.p_source_session_id, id(600));
  assert.equal(pairs[0].args.p_expected_source_revision, 2);
  assert.equal(pairs[0].args.p_makeup_date, '2026-08-08');
  assert.equal(pairs[0].args.p_makeup_start_time, '15:00:00');
  assert.equal(pairs[0].args.p_memo, 'EXISTING MAKEUP');
  assert.deepEqual(pairs[0].args.p_expected_makeup, { exists: true, id: id(601), revision: 4 });
  await act(async () => pairs[0].resolve({ error: null, data: {
    sourceSession: { id: id(600), revision: 3, schedule_state: 'exception' },
    makeupSession: { id: id(601), revision: 5, schedule_state: 'makeup', session_date: '2026-08-08' } } }));
  assert.equal(page.requests.filter(r => r.name === 'save_class_lesson_session_v1').length, 0,
    'pair save must not double-save the exception-only source draft');
  const read = page.requests.filter(r => r.name === 'get_operations_class_lesson_design_detail_v1').at(-1);
  await act(async () => read.resolve({ error: null, data: detail() }));
  assert.equal(batchSave.disabled, true);
});

test('normalized PR3: makeup pair save and unlink go through save_class_lesson_makeup_pair_v1', async t => {
  const page = await normalizedEditor(t, { start_time: '17:00:00', end_time: '19:00:00',
    teacher_catalog_id: id(101), classroom_catalog_id: id(201) });
  await openNormalizedSidebarSession(id(600));
  const pairs = () => page.requests.filter(r => r.name === 'save_class_lesson_makeup_pair_v1');
  await chooseLessonDate('1회차 보강일', '2026-08-06');
  const savePair = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === '휴강+보강 저장');
  assert.ok(savePair, 'makeup pair save button');
  assert.equal(savePair.disabled, false);
  await act(async () => savePair.click());
  assert.equal(pairs().length, 1);
  assert.equal(pairs()[0].args.p_source_session_id, id(600));
  assert.equal(pairs()[0].args.p_expected_source_revision, 1);
  assert.equal(pairs()[0].args.p_makeup_date, '2026-08-06');
  assert.equal(pairs()[0].args.p_makeup_start_time, '17:00:00');
  assert.equal(pairs()[0].args.p_makeup_end_time, '19:00:00');
  assert.equal(pairs()[0].args.p_teacher_catalog_id, id(101));
  assert.equal(pairs()[0].args.p_classroom_catalog_id, id(201));
  assert.deepEqual(pairs()[0].args.p_expected_makeup, { exists: false });
  await act(async () => pairs()[0].resolve({ error: null, data: {
    sourceSession: { id: id(600), revision: 2, schedule_state: 'exception' },
    makeupSession: { id: id(601), revision: 0, schedule_state: 'makeup', session_date: '2026-08-06' } } }));
  let read = page.requests.filter(r => r.name === 'get_operations_class_lesson_design_detail_v1').at(-1);
  await act(async () => read.resolve({ error: null, data: detail() }));
  assert.match(page.observed.lessonDesignSaveNotice, /휴강 후 2026-08-06 보강으로 저장했습니다/);
  assert.equal(page.observed.normalizedLessonSessionDraft.scheduleState, 'exception');
  assert.equal(page.observed.normalizedLessonSessionDraft.expectedRevision, 2);
  assert.equal(dirty(), false, 'accepted pair becomes the clean baseline');
  const unlink = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === '보강 해제');
  assert.ok(unlink && !unlink.disabled, 'unlink enabled for an exception source');
  await act(async () => unlink.click());
  assert.equal(pairs().length, 2);
  assert.equal(pairs()[1].args.p_makeup_date, null);
  assert.equal(pairs()[1].args.p_expected_source_revision, 2);
  assert.deepEqual(pairs()[1].args.p_expected_makeup, { exists: false });
  await act(async () => pairs()[1].resolve({ error: null, data: {
    sourceSession: { id: id(600), revision: 3, schedule_state: 'exception' }, makeupSession: null } }));
  read = page.requests.filter(r => r.name === 'get_operations_class_lesson_design_detail_v1').at(-1);
  await act(async () => read.resolve({ error: null, data: detail() }));
  assert.match(page.observed.lessonDesignSaveNotice, /보강을 해제했습니다/);
  assert.equal(page.observed.normalizedLessonSessionDraft.expectedRevision, 3);
});

test('normalized PR3: moving an existing linked makeup preserves its saved details', async t => {
  const page = await editor(t);
  await page.normalized({ status: 'ready', value: { source: 'normalized', data: { scheduleRevision: 1, contentHash: 'safe-hash', sessions: [
    { id: id(600), session_key: 'session-one', session_date: '2026-08-03', revision: 2, schedule_state: 'exception',
      start_time: '17:00:00', end_time: '19:00:00', teacher_catalog_id: id(101), classroom_catalog_id: id(201), memo: 'SOURCE' },
    { id: id(601), session_key: 'makeup-one', session_date: '2026-08-06', revision: 1, schedule_state: 'makeup',
      makeup_of_session_id: id(600), start_time: '15:00:00', end_time: '16:30:00',
      teacher_catalog_id: id(102), classroom_catalog_id: id(202), memo: 'MAKEUP MEMO' },
  ] } } });
  await act(async () => page.observed.setSelectedLessonSessionId(id(600)));
  await openNormalizedSidebarSession(id(600));
  const makeupPicker = document.querySelector('button[aria-haspopup="dialog"][aria-label*="보강일"]');
  assert.ok(makeupPicker, 'makeup date picker for the exception source');
  await chooseLessonDate(makeupPicker.getAttribute('aria-label').replace(/: .*$/, ''), '2026-08-07');
  const savePair = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === '휴강+보강 저장');
  assert.ok(savePair && !savePair.disabled);
  await act(async () => savePair.click());
  const pairs = page.requests.filter(r => r.name === 'save_class_lesson_makeup_pair_v1');
  assert.equal(pairs.length, 1);
  assert.equal(pairs[0].args.p_makeup_date, '2026-08-07');
  assert.equal(pairs[0].args.p_makeup_start_time, '15:00:00', 'existing makeup time is preserved, not reset to the source');
  assert.equal(pairs[0].args.p_makeup_end_time, '16:30:00');
  assert.equal(pairs[0].args.p_teacher_catalog_id, id(102));
  assert.equal(pairs[0].args.p_classroom_catalog_id, id(202));
  assert.equal(pairs[0].args.p_memo, 'MAKEUP MEMO');
  assert.deepEqual(pairs[0].args.p_expected_makeup, { exists: true, id: id(601), revision: 1 });
});

test('normalized PR3: re-pairing after unlink preserves the skipped makeup details', async t => {
  const page = await editor(t);
  await page.normalized({ status: 'ready', value: { source: 'normalized', data: { scheduleRevision: 1, contentHash: 'safe-hash', sessions: [
    { id: id(600), session_key: 'session-one', session_date: '2026-08-03', revision: 3, schedule_state: 'exception',
      start_time: '17:00:00', end_time: '19:00:00', teacher_catalog_id: id(101), classroom_catalog_id: id(201), memo: 'SOURCE' },
    { id: id(601), session_key: 'makeup-one', session_date: '2026-08-06', revision: 2, schedule_state: 'skipped',
      makeup_of_session_id: id(600), start_time: '15:00:00', end_time: '16:30:00',
      teacher_catalog_id: id(102), classroom_catalog_id: id(202), memo: 'OLD MAKEUP' },
  ] } } });
  await act(async () => page.observed.setSelectedLessonSessionId(id(600)));
  await openNormalizedSidebarSession(id(600));
  const makeupPicker = document.querySelector('button[aria-haspopup="dialog"][aria-label*="보강일"]');
  assert.ok(makeupPicker);
  await chooseLessonDate(makeupPicker.getAttribute('aria-label').replace(/: .*$/, ''), '2026-08-08');
  const savePair = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === '휴강+보강 저장');
  assert.ok(savePair && !savePair.disabled);
  await act(async () => savePair.click());
  const pairs = page.requests.filter(r => r.name === 'save_class_lesson_makeup_pair_v1');
  assert.equal(pairs.length, 1);
  assert.equal(pairs[0].args.p_makeup_date, '2026-08-08');
  assert.equal(pairs[0].args.p_makeup_start_time, '15:00:00');
  assert.equal(pairs[0].args.p_teacher_catalog_id, id(102));
  assert.equal(pairs[0].args.p_memo, 'OLD MAKEUP');
  assert.deepEqual(pairs[0].args.p_expected_makeup, { exists: true, id: id(601), revision: 2 });
});

test('normalized PR3: makeup pair aborts when linked makeup lookup fails', async t => {
  const page = await normalizedEditor(t, { schedule_state: 'exception', start_time: '17:00:00', end_time: '19:00:00',
    teacher_catalog_id: id(101), classroom_catalog_id: id(201) });
  await openNormalizedSidebarSession(id(600));
  const makeupPicker = document.querySelector('button[aria-haspopup="dialog"][aria-label*="보강일"]');
  assert.ok(makeupPicker, 'makeup date picker');
  await chooseLessonDate(makeupPicker.getAttribute('aria-label').replace(/: .*$/, ''), '2026-08-06');
  page.setSelectFailure(true);
  const savePair = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === '휴강+보강 저장');
  assert.ok(savePair && !savePair.disabled);
  await act(async () => savePair.click());
  assert.equal(page.requests.filter(r => r.name === 'select:class_lesson_sessions').length, 1);
  assert.equal(page.requests.filter(r => r.name === 'save_class_lesson_makeup_pair_v1').length, 0,
    'pair RPC must not run when linked details could not be read');
  assert.match(page.observed.lessonDesignSaveError, /연결된 보강 정보를 확인하지 못해 저장을 중단했습니다/);
  assert.equal(savePair.disabled, false, 'saving state is released after the aborted lookup');
});

test('normalized PR3: pending generation preview still renders confirm and keeps legacy-parity cells', async t => {
  const page = await normalizedEditor(t, { start_time: '17:00:00', end_time: '19:00:00',
    teacher_catalog_id: id(101), classroom_catalog_id: id(201) });
  await act(async () => { void page.observed.previewLessonSessionGeneration(); });
  const preview = page.requests.filter(r => r.name === 'preview_class_lesson_session_generation_v1').at(-1);
  assert.ok(preview);
  await act(async () => preview.resolve({ error: null, data: { creatableCount: 1, existingCount: 1,
    candidates: [
      { sessionKey: 'existing-key', sessionDate: '2026-08-03', status: 'existing' },
      { sessionKey: 'pending-key', sessionDate: '2026-08-04', status: 'creatable' },
    ] } }));
  const pendingCell = document.querySelector('[data-lesson-calendar-date="2026-08-04"]');
  assert.ok(pendingCell);
  assert.match(pendingCell.textContent, /생성 예정/);
  assert.doesNotMatch(pendingCell.textContent, /회차 추가/);
  assert.equal(page.requests.filter(r => r.name === 'create_class_lesson_session_v1').length, 0);
});

test('normalized PR3: later generation preview reconciles manual dates and blocks confirmation', async t => {
  const page = await normalizedEditor(t, { origin: 'manual', session_key: 'manual-one',
    source_schedule_slot_id: null, makeup_of_session_id: null,
    start_time: '17:00:00', end_time: '19:00:00',
    teacher_catalog_id: id(101), classroom_catalog_id: id(201) });
  await act(async () => { void page.observed.previewLessonSessionGeneration(); });
  const preview = page.requests.filter(r => r.name === 'preview_class_lesson_session_generation_v1').at(-1);
  assert.ok(preview);
  await act(async () => preview.resolve({ error: null, data: { creatableCount: 2, existingCount: 0,
    candidates: [
      { sessionKey: 'manual-date-key', sessionDate: '2026-08-03', status: 'creatable' },
      { sessionKey: 'new-key', sessionDate: '2026-08-05', status: 'creatable' },
    ] } }));
  assert.equal(page.observed.generationPreview.manualConflictCount, 1);
  assert.equal(page.observed.generationPreview.creatableCount, 1);
  assert.equal(page.observed.generationPreview.candidates[0].status, 'manual-conflict');
  const list = document.querySelector('[aria-label="일정 생성 미리보기"]');
  assert.ok(list?.textContent.includes('2026-08-03'));
  assert.ok(list.textContent.includes('수동 회차 있음'));
  const confirm = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === '수동 회차 충돌');
  assert.ok(confirm, 'confirm button shows the manual conflict');
  assert.equal(confirm.disabled, true);
  await act(async () => { void page.observed.confirmLessonSessionGeneration(); });
  assert.equal(page.requests.filter(r => r.name === 'generate_class_lesson_sessions_v1').length, 0,
    'generation must not confirm while a manual date is in the candidate set');
  assert.match(page.observed.lessonDesignSaveError, /수동 회차가 있는 날짜/);
});

test('normalized PR3: confirm rechecks authoritative manual rows and blocks duplicates', async t => {
  const page = await normalizedEditor(t, { start_time: '17:00:00', end_time: '19:00:00',
    teacher_catalog_id: id(101), classroom_catalog_id: id(201) });
  await act(async () => { void page.observed.previewLessonSessionGeneration(); });
  const preview = page.requests.filter(r => r.name === 'preview_class_lesson_session_generation_v1').at(-1);
  assert.ok(preview);
  await act(async () => preview.resolve({ error: null, data: { creatableCount: 1, existingCount: 1,
    candidates: [
      { sessionKey: 'existing-key', sessionDate: '2026-08-03', status: 'existing' },
      { sessionKey: 'new-key', sessionDate: '2026-08-05', status: 'creatable' },
    ] } }));
  assert.equal(page.observed.generationPreview.manualConflictCount, 0);
  // Another editor commits a manual lesson on the preview date after this
  // preview was reconciled against the bounded snapshot.
  page.setAuthoritativeSessions([
    { id: id(610), session_key: 'manual-610', source_schedule_slot_id: null, makeup_of_session_id: null,
      session_date: '2026-08-05', origin: 'manual', schedule_state: 'active' },
  ]);
  await act(async () => { void page.observed.confirmLessonSessionGeneration(); });
  assert.equal(page.requests.filter(r => r.name === 'select:class_lesson_sessions').length, 1,
    'confirmation re-reads authoritative manual rows');
  assert.equal(page.requests.filter(r => r.name === 'generate_class_lesson_sessions_v1').length, 0,
    'generation must not confirm over a manual row created after the preview');
  assert.equal(page.observed.generationPreview.manualConflictCount, 1);
  assert.equal(page.observed.generationPreview.candidates[1].status, 'manual-conflict');
  assert.match(page.observed.lessonDesignSaveError, /수동 회차가 있는 날짜/);
});

test('normalized PR3: confirm aborts when authoritative manual recheck fails', async t => {
  const page = await normalizedEditor(t, { start_time: '17:00:00', end_time: '19:00:00',
    teacher_catalog_id: id(101), classroom_catalog_id: id(201) });
  await act(async () => { void page.observed.previewLessonSessionGeneration(); });
  const preview = page.requests.filter(r => r.name === 'preview_class_lesson_session_generation_v1').at(-1);
  assert.ok(preview);
  await act(async () => preview.resolve({ error: null, data: { creatableCount: 1, existingCount: 0,
    candidates: [
      { sessionKey: 'new-key', sessionDate: '2026-08-05', status: 'creatable' },
    ] } }));
  page.setSelectFailure(true);
  await act(async () => { void page.observed.confirmLessonSessionGeneration(); });
  assert.equal(page.requests.filter(r => r.name === 'generate_class_lesson_sessions_v1').length, 0,
    'generation must not confirm when manual conflicts cannot be rechecked');
  assert.match(page.observed.lessonDesignSaveError, /수동 회차 정보를 확인하지 못해 생성 확정을 중단했습니다/);
});

test('normalized PR3: drafted cell blocks empty-day save error cleanly on validation', async t => {
  const page = await normalizedEditor(t, { start_time: '17:00:00', end_time: '19:00:00',
    teacher_catalog_id: id(101), classroom_catalog_id: id(201) });
  // Sidebar no longer renders the standalone 회차 추가 form.
  assert.equal([...document.querySelectorAll('button')].find(b => b.textContent.trim() === '회차 추가'), undefined);
  assert.equal(document.querySelector('[aria-label*="회차 추가 날짜"]'), null);
  assert.equal(page.requests.filter(r => r.name === 'create_class_lesson_session_v1').length, 0);
});

test('normalized PR3: pair save keeps unsaved source fields dirty', async t => {
  const page = await normalizedEditor(t, { start_time: '17:00:00', end_time: '19:00:00',
    teacher_catalog_id: id(101), classroom_catalog_id: id(201) });
  await openNormalizedSidebarSession(id(600));
  await act(async () => page.observed.updateNormalizedLessonSessionDraft({ memo: 'UNSAVED MEMO' }));
  assert.equal(dirty(), true, 'memo edit is dirty before pairing');
  await chooseLessonDate('1회차 보강일', '2026-08-06');
  const savePair = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === '휴강+보강 저장');
  assert.ok(savePair && !savePair.disabled);
  await act(async () => savePair.click());
  const pairs = page.requests.filter(r => r.name === 'save_class_lesson_makeup_pair_v1');
  assert.equal(pairs.length, 1);
  await act(async () => pairs[0].resolve({ error: null, data: {
    sourceSession: { id: id(600), revision: 2, schedule_state: 'exception' },
    makeupSession: { id: id(601), revision: 0, schedule_state: 'makeup', session_date: '2026-08-06' } } }));
  const read = page.requests.filter(r => r.name === 'get_operations_class_lesson_design_detail_v1').at(-1);
  await act(async () => read.resolve({ error: null, data: detail() }));
  assert.equal(page.observed.normalizedLessonSessionDraft.scheduleState, 'exception');
  assert.equal(page.observed.normalizedLessonSessionDraft.expectedRevision, 2);
  assert.equal(page.observed.normalizedLessonSessionDraft.memo, 'UNSAVED MEMO',
    'unsaved source memo survives the pair save');
  assert.equal(dirty(), true,
    'baseline comes from prior saved values, so the unsaved memo stays dirty');
});

test('normalized PR3: default slot session does not block another slot candidate', async t => {
  const page = await normalizedEditor(t, { origin: 'default', start_time: '17:00:00', end_time: '19:00:00',
    teacher_catalog_id: id(101), classroom_catalog_id: id(201) });
  await act(async () => { void page.observed.previewLessonSessionGeneration(); });
  const preview = page.requests.filter(r => r.name === 'preview_class_lesson_session_generation_v1').at(-1);
  assert.ok(preview);
  await act(async () => preview.resolve({ error: null, data: { creatableCount: 1, existingCount: 0,
    candidates: [
      { sessionKey: 'slot-b-key', sessionDate: '2026-08-03', status: 'creatable' },
    ] } }));
  assert.equal(page.observed.generationPreview.manualConflictCount, 0,
    'an existing default-slot session is not a manual conflict');
  assert.equal(page.observed.generationPreview.candidates[0].status, 'creatable',
    'another slot on the same date stays creatable');
  assert.equal(page.observed.generationPreview.creatableCount, 1);
});

test('normalized PR3: preview cannot start while a manual create is in flight', async t => {
  const page = await normalizedEditor(t, { start_time: '17:00:00', end_time: '19:00:00',
    teacher_catalog_id: id(101), classroom_catalog_id: id(201) });
  const emptyCell = document.querySelector('[data-lesson-calendar-date="2026-08-04"]');
  assert.equal(emptyCell.tagName, 'BUTTON');
  await act(async () => emptyCell.click());
  await act(async () => document.querySelector('[data-testid="normalized-batch-save-button"]').click());
  const creates = () => page.requests.filter(r => r.name === 'create_class_lesson_session_v1');
  assert.equal(creates().length, 1, 'manual create is in flight');
  await act(async () => { void page.observed.previewLessonSessionGeneration(); });
  assert.equal(page.requests.filter(r => r.name === 'preview_class_lesson_session_generation_v1').length, 0,
    'preview must not start during manual creation');
  assert.match(page.observed.lessonDesignSaveError, /회차 저장이 진행 중입니다/);
  await act(async () => creates()[0].resolve({ error: null, data: { id: id(601), session_date: '2026-08-04', revision: 0 } }));
  const read = page.requests.filter(r => r.name === 'get_operations_class_lesson_design_detail_v1').at(-1);
  await act(async () => read.resolve({ error: null, data: detail() }));
  assert.equal(page.observed.generationPreview, null,
    'no stale preview is applied after manual creation');
});

test('normalized PR3: linked makeup row does not trigger manual-conflict in preview or confirm', async t => {
  const page = await normalizedEditor(t, { origin: 'manual', session_key: 'makeup-one',
    source_schedule_slot_id: null, makeup_of_session_id: id(599), schedule_state: 'makeup',
    start_time: '17:00:00', end_time: '19:00:00',
    teacher_catalog_id: id(101), classroom_catalog_id: id(201) });
  await act(async () => { void page.observed.previewLessonSessionGeneration(); });
  const preview = page.requests.filter(r => r.name === 'preview_class_lesson_session_generation_v1').at(-1);
  assert.ok(preview);
  await act(async () => preview.resolve({ error: null, data: { creatableCount: 2, existingCount: 0,
    candidates: [
      { sessionKey: 'slot-a-key', sessionDate: '2026-08-03', status: 'creatable' },
      { sessionKey: 'slot-b-key', sessionDate: '2026-08-05', status: 'creatable' },
    ] } }));
  assert.equal(page.observed.generationPreview.manualConflictCount, 0,
    'linked makeup row in snapshot must not block default slot candidate');
  assert.equal(page.observed.generationPreview.creatableCount, 2);
  page.setAuthoritativeSessions([
    { id: id(611), session_key: 'makeup-611', source_schedule_slot_id: null, makeup_of_session_id: id(600),
      session_date: '2026-08-05', origin: 'manual', schedule_state: 'makeup' },
  ]);
  await act(async () => { void page.observed.confirmLessonSessionGeneration(); });
  assert.equal(page.requests.filter(r => r.name === 'generate_class_lesson_sessions_v1').length, 1,
    'linked makeup row in authoritative recheck must not block default generation');
});

test('normalized PR3: create RPC occupied-date error surfaces exact Korean message', async t => {
  const page = await normalizedEditor(t, { start_time: '17:00:00', end_time: '19:00:00',
    teacher_catalog_id: id(101), classroom_catalog_id: id(201) });
  const emptyCell = document.querySelector('[data-lesson-calendar-date="2026-08-04"]');
  assert.equal(emptyCell.tagName, 'BUTTON');
  await act(async () => emptyCell.click());
  await act(async () => document.querySelector('[data-testid="normalized-batch-save-button"]').click());
  const creates = page.requests.filter(r => r.name === 'create_class_lesson_session_v1');
  assert.equal(creates.length, 1);
  await act(async () => creates[0].resolve({
    error: { code: '22023', message: 'class_schedule_date_occupied' },
    data: null,
  }));
  assert.match(page.observed.lessonDesignSaveError, /이미 회차가 있는 날짜입니다/);
});

test('normalized PR3: confirm pushes standalone manual filters before limit(30)', async t => {
  const page = await normalizedEditor(t, { start_time: '17:00:00', end_time: '19:00:00',
    teacher_catalog_id: id(101), classroom_catalog_id: id(201) });
  await act(async () => { void page.observed.previewLessonSessionGeneration(); });
  const preview = page.requests.filter(r => r.name === 'preview_class_lesson_session_generation_v1').at(-1);
  assert.ok(preview);
  await act(async () => preview.resolve({ error: null, data: { creatableCount: 1, existingCount: 0,
    candidates: [
      { sessionKey: 'new-key', sessionDate: '2026-08-05', status: 'creatable' },
    ] } }));
  const linkedMakeups = Array.from({ length: 35 }, (_, i) => ({
    id: id(700 + i),
    session_key: `makeup-${i}`,
    source_schedule_slot_id: null,
    makeup_of_session_id: id(599),
    session_date: '2026-08-05',
    origin: 'manual',
    schedule_state: 'makeup',
  }));
  const realConflict = {
    id: id(900),
    session_key: 'manual-900',
    source_schedule_slot_id: null,
    makeup_of_session_id: null,
    session_date: '2026-08-05',
    origin: 'manual',
    schedule_state: 'active',
  };
  page.setAuthoritativeSessions([...linkedMakeups, realConflict]);
  await act(async () => { void page.observed.confirmLessonSessionGeneration(); });
  const selectReq = page.requests.filter(r => r.name === 'select:class_lesson_sessions').at(-1);
  assert.ok(selectReq);
  assert.equal(selectReq.filters['source_schedule_slot_id is'], null);
  assert.equal(selectReq.filters['makeup_of_session_id is'], null);
  assert.equal(selectReq.filters['session_key like'], 'manual-%');
  assert.equal(page.requests.filter(r => r.name === 'generate_class_lesson_sessions_v1').length, 0,
    '35 linked makeup rows must not crowd out a standalone manual-* conflict before limit(30)');
  assert.equal(page.observed.generationPreview.manualConflictCount, 1);
  assert.equal(page.observed.generationPreview.candidates[0].status, 'manual-conflict');
});

test('normalized PR3: billing period save sends expectedPeriod CAS and recovers from stale rejection', async t => {
  const page = await normalizedEditor(t);
  const initial = detail();
  initial.classItem.scheduleStorageMode = 'normalized';
  initial.classItem.schedulePlan.billingPeriods = [
    { id: 'period:2026-08', month: 8, label: '8월', color: '#3182f6', startDate: '2026-08-03', endDate: '2026-08-31' },
  ];
  await refreshDetail(page, initial);
  await chooseLessonDate('8월 시작일', '2026-07-31');
  const billing = () => page.requests.filter(r => r.name === 'save_class_billing_period_v1');
  assert.equal(billing().length, 0, 'period edit is draft-only before 일정 저장');
  await page.normalized({ status: 'ready', value: { source: 'normalized', data: { scheduleRevision: 1, contentHash: 'wide', sessions: [
    { id: id(600), session_key: 'session-one', session_date: '2026-08-03', session_number: 1, revision: 1, schedule_state: 'active' },
  ] } } });
  await act(async () => document.querySelector('[data-testid="normalized-batch-save-button"]').click());
  assert.equal(billing().length, 1);
  assert.deepEqual(billing()[0].args.p_expected_period, {
    exists: true,
    startDate: '2026-08-03',
    endDate: '2026-08-31',
  });
  await act(async () => billing()[0].resolve({
    data: null,
    error: { code: 'P0001', message: 'class_schedule_stale' },
  }));
  const fresh = detail();
  fresh.classItem.scheduleStorageMode = 'normalized';
  fresh.classItem.schedulePlan.billingPeriods = [
    { id: 'period:2026-08', month: 8, label: '8월', color: '#3182f6', startDate: '2026-08-03', endDate: '2026-08-29' },
  ];
  const reload = page.requests.filter(r => r.name === 'get_operations_class_lesson_design_detail_v1').at(-1);
  await act(async () => reload.resolve({ error: null, data: fresh }));
  assert.match(page.observed.lessonDesignSaveError, /다른 곳에서 일정이 변경되어 저장하지 않았습니다/);
  assert.match(pickerTrigger('8월 시작일').getAttribute('aria-label'), /2026\. 08\. 03\./);
  assert.match(pickerTrigger('8월 종료일').getAttribute('aria-label'), /2026\. 08\. 29\./);
});

test('normalized PR3: create + dragged makeup partial failure preserves pending pair for retry', async t => {
  const page = await normalizedEditor(t, { start_time: '17:00:00', end_time: '19:00:00',
    teacher_catalog_id: id(101), classroom_catalog_id: id(201) });
  const emptyCell = document.querySelector('[data-lesson-calendar-date="2026-08-04"]');
  const targetCell = document.querySelector('[data-lesson-calendar-date="2026-08-06"]');
  await act(async () => emptyCell.click());
  await act(async () => {
    const startEvent = new window.Event('dragstart', { bubbles: true, cancelable: true });
    startEvent.dataTransfer = { effectAllowed: '', setData() {} };
    document.querySelector('[data-lesson-calendar-date="2026-08-04"]').dispatchEvent(startEvent);
  });
  await act(async () => {
    const dropEvent = new window.Event('drop', { bubbles: true, cancelable: true });
    dropEvent.dataTransfer = { getData: () => '2026-08-04' };
    targetCell.dispatchEvent(dropEvent);
  });
  const batchSave = () => document.querySelector('[data-testid="normalized-batch-save-button"]');
  assert.match(batchSave().textContent, /일정 저장 \(1\)/);
  await act(async () => batchSave().click());
  const creates = page.requests.filter(r => r.name === 'create_class_lesson_session_v1');
  assert.equal(creates.length, 1);
  await act(async () => creates[0].resolve({ error: null, data: { id: id(601), session_date: '2026-08-04', revision: 0, schedule_state: 'exception' } }));
  const pairs = page.requests.filter(r => r.name === 'save_class_lesson_makeup_pair_v1');
  assert.equal(pairs.length, 1);
  assert.equal(pairs[0].args.p_source_session_id, id(601));
  assert.equal(pairs[0].args.p_makeup_date, '2026-08-06');
  await act(async () => pairs[0].resolve({ error: { code: 'XX000', message: 'temporary failure' }, data: null }));
  assert.match(batchSave().textContent, /일정 저장 \(1\)/, 'failed makeup pair remains queued for retry instead of being dropped');
  assert.equal(batchSave().disabled, false);
});

test('normalized PR3: narrowing period range past a dirty session is blocked while widening succeeds', async t => {
  const page = await normalizedEditor(t);
  await act(async () => document.querySelector('[data-lesson-calendar-date="2026-08-03"]').click());
  assert.equal(dirty(), true);
  // Narrowing start past 2026-08-03 is blocked (value stays 2026-08-01).
  const trigger = pickerTrigger('8월 시작일');
  await act(async () => trigger.click());
  const option = document.querySelector('[data-slot=calendar] button[data-day="2026-08-04"]');
  assert.ok(option);
  await act(async () => option.click());
  await afterPickerClose(trigger);
  assert.match(page.observed.lessonDesignSaveError, /저장 전 일정 변경이 있는 날짜가 새 범위 밖에 있습니다/);
  assert.match(pickerTrigger('8월 시작일').getAttribute('aria-label'), /2026\. 08\. 01\./);
  // Widening start to 2026-07-31 succeeds.
  await chooseLessonDate('8월 시작일', '2026-07-31');
  assert.equal(page.observed.lessonDesignSaveError, '');
  assert.match(pickerTrigger('8월 시작일').getAttribute('aria-label'), /2026\. 07\. 31\./);
});

test('normalized PR3: transient error on billing period save preserves draft for retry', async t => {
  const page = await normalizedEditor(t);
  await chooseLessonDate('8월 시작일', '2026-07-31');
  await page.normalized({ status: 'ready', value: { source: 'normalized', data: { scheduleRevision: 1, contentHash: 'wide', sessions: [
    { id: id(600), session_key: 'session-one', session_date: '2026-08-03', session_number: 1, revision: 1, schedule_state: 'active' },
  ] } } });
  const batchSave = () => document.querySelector('[data-testid="normalized-batch-save-button"]');
  await act(async () => batchSave().click());
  const billing = page.requests.filter(r => r.name === 'save_class_billing_period_v1');
  assert.equal(billing.length, 1);
  await act(async () => billing[0].resolve({ data: null, error: { message: 'Failed to fetch' } }));
  assert.match(batchSave().textContent, /일정 저장 \(1\)/, 'transient network failure keeps period draft for retry');
  assert.equal(batchSave().disabled, false);
  assert.match(pickerTrigger('8월 시작일').getAttribute('aria-label'), /2026\. 07\. 31\./);
});

test('normalized PR3: dirty linked makeup row commits before save_class_lesson_makeup_pair_v1', async t => {
  const page = await editor(t);
  await page.normalized({ status: 'ready', value: { source: 'normalized', data: { scheduleRevision: 1, contentHash: 'safe-hash', sessions: [
    { id: id(600), session_key: 'session-one', session_date: '2026-08-03', revision: 2, schedule_state: 'active',
      start_time: '17:00:00', end_time: '19:00:00', teacher_catalog_id: id(101), classroom_catalog_id: id(201), memo: 'SOURCE' },
    { id: id(601), session_key: 'makeup-one', session_date: '2026-08-06', revision: 4, schedule_state: 'makeup',
      makeup_of_session_id: id(600), start_time: '15:00:00', end_time: '16:30:00',
      teacher_catalog_id: id(102), classroom_catalog_id: id(202), memo: 'OLD MAKEUP' },
  ] } } });
  // Edit linked makeup memo via selection + draft update.
  await act(async () => page.observed.setSelectedLessonSessionId(id(601)));
  await openNormalizedSidebarSession(id(601));
  await act(async () => page.observed.updateNormalizedLessonSessionDraft({ memo: 'EDITED MAKEUP' }));
  // Drag source session onto 2026-08-08.
  const source = document.querySelector('[data-lesson-calendar-date="2026-08-03"]');
  const target = document.querySelector('[data-lesson-calendar-date="2026-08-08"]');
  await act(async () => {
    const startEvent = new window.Event('dragstart', { bubbles: true, cancelable: true });
    startEvent.dataTransfer = { effectAllowed: '', setData() {} };
    source.dispatchEvent(startEvent);
  });
  await act(async () => {
    const dropEvent = new window.Event('drop', { bubbles: true, cancelable: true });
    dropEvent.dataTransfer = { getData: () => '2026-08-03' };
    target.dispatchEvent(dropEvent);
  });
  await act(async () => document.querySelector('[data-testid="normalized-batch-save-button"]').click());
  const sessionSaves = page.requests.filter(r => r.name === 'save_class_lesson_session_v1');
  const pairSaves = page.requests.filter(r => r.name === 'save_class_lesson_makeup_pair_v1');
  assert.equal(sessionSaves.length, 1, 'linked makeup edit saves FIRST before pair RPC');
  assert.equal(sessionSaves[0].args.p_session_id, id(601));
  assert.equal(sessionSaves[0].args.p_memo, 'EDITED MAKEUP');
  assert.equal(pairSaves.length, 0);
  await act(async () => sessionSaves[0].resolve({ error: null, data: { revision: 5 } }));
  assert.equal(page.requests.filter(r => r.name === 'save_class_lesson_makeup_pair_v1').length, 1,
    'pair RPC runs cleanly right after the linked makeup edit commits');
});

test('normalized PR3: dragging then toggling source with out-of-range saved makeup still queues unlink', async t => {
  const page = await editor(t);
  const withOutOfRangeMakeup = detail();
  withOutOfRangeMakeup.classItem.scheduleStorageMode = 'normalized';
  withOutOfRangeMakeup.classItem.schedulePlan.sessions = [
    { id: 'session-one', sessionKey: 'session-one', date: '2026-08-03', state: 'exception', makeupDate: '2026-09-05' },
  ];
  await refreshDetail(page, withOutOfRangeMakeup);
  await page.normalized({ status: 'ready', value: { source: 'normalized', data: { scheduleRevision: 1, contentHash: 'safe-hash', sessions: [
    { id: id(600), session_key: 'session-one', session_date: '2026-08-03', revision: 2, schedule_state: 'exception',
      start_time: '17:00:00', end_time: '19:00:00', teacher_catalog_id: id(101), classroom_catalog_id: id(201), memo: 'SOURCE' },
  ] } } });
  const source = document.querySelector('[data-lesson-calendar-date="2026-08-03"]');
  const target = document.querySelector('[data-lesson-calendar-date="2026-08-08"]');
  await act(async () => {
    const startEvent = new window.Event('dragstart', { bubbles: true, cancelable: true });
    startEvent.dataTransfer = { effectAllowed: '', setData() {} };
    source.dispatchEvent(startEvent);
  });
  await act(async () => {
    const dropEvent = new window.Event('drop', { bubbles: true, cancelable: true });
    dropEvent.dataTransfer = { getData: () => '2026-08-03' };
    target.dispatchEvent(dropEvent);
  });
  // Now toggle the exception source back to active.
  await act(async () => document.querySelector('[data-lesson-calendar-date="2026-08-03"]').click());
  assert.equal(document.querySelector('[data-lesson-calendar-date="2026-08-03"]').getAttribute('data-lesson-calendar-state'), 'active');
  await act(async () => document.querySelector('[data-testid="normalized-batch-save-button"]').click());
  const pairs = page.requests.filter(r => r.name === 'save_class_lesson_makeup_pair_v1');
  assert.equal(pairs.length, 1, 'out-of-range saved linked makeup must still be unlinked on save');
  assert.equal(pairs[0].args.p_makeup_date, null);
});

test('normalized PR3: empty calendar draft is blocked during active/in-flight preview and staged draft marks preview conflict', async t => {
  const page = await normalizedEditor(t, { start_time: '17:00:00', end_time: '19:00:00',
    teacher_catalog_id: id(101), classroom_catalog_id: id(201) });
  // Stage a manual draft on 2026-08-05 before starting preview.
  await act(async () => document.querySelector('[data-lesson-calendar-date="2026-08-05"]').click());
  assert.equal(document.querySelector('[data-lesson-calendar-date="2026-08-05"]').getAttribute('data-lesson-calendar-state'), 'active');
  // Start preview (in flight): clicking 2026-08-04 is blocked.
  await act(async () => { void page.observed.previewLessonSessionGeneration(); });
  const preview = page.requests.filter(r => r.name === 'preview_class_lesson_session_generation_v1').at(-1);
  assert.ok(preview);
  await act(async () => document.querySelector('[data-lesson-calendar-date="2026-08-04"]').click());
  assert.match(page.observed.lessonDesignSaveError, /미리보기·확정이 진행 중/);
  assert.equal(document.querySelector('[data-lesson-calendar-date="2026-08-04"]').getAttribute('data-lesson-calendar-state'), '');
  // Resolve preview with 2026-08-04 and 2026-08-05 as creatable.
  await act(async () => preview.resolve({ error: null, data: { creatableCount: 2, existingCount: 0,
    candidates: [
      { sessionKey: 'k1', sessionDate: '2026-08-04', status: 'creatable' },
      { sessionKey: 'k2', sessionDate: '2026-08-05', status: 'creatable' },
    ] } }));
  // Staged draft on 2026-08-05 marks it manual-conflict and blocks confirmation.
  assert.equal(page.observed.generationPreview.manualConflictCount, 1);
  assert.equal(page.observed.generationPreview.candidates[1].status, 'manual-conflict');
  await act(async () => { void page.observed.confirmLessonSessionGeneration(); });
  assert.equal(page.requests.filter(r => r.name === 'generate_class_lesson_sessions_v1').length, 0);
  // Active creatable candidate on 2026-08-04 blocks staging a manual draft there.
  await act(async () => document.querySelector('[data-lesson-calendar-date="2026-08-04"]').click());
  assert.match(page.observed.lessonDesignSaveError, /생성 미리보기에 포함된 날짜/);
  assert.equal(document.querySelector('[data-lesson-calendar-date="2026-08-04"]').getAttribute('data-lesson-calendar-state'), '');
});

test('normalized PR3: narrowing range past an edited sessionDate draft is blocked even if saved date stays inside', async t => {
  const page = await normalizedEditor(t);
  await openNormalizedSidebarSession(id(600));
  await act(async () => page.observed.updateNormalizedLessonSessionDraft({ sessionDate: '2026-08-01' }));
  // Saved date 2026-08-03 is still inside [2026-08-02, 2026-08-31], but draft date 2026-08-01 is outside!
  const trigger = pickerTrigger('8월 시작일');
  await act(async () => trigger.click());
  const option = document.querySelector('[data-slot=calendar] button[data-day="2026-08-02"]');
  assert.ok(option);
  await act(async () => option.click());
  await afterPickerClose(trigger);
  assert.match(page.observed.lessonDesignSaveError, /저장 전 일정 변경이 있는 날짜가 새 범위 밖에 있습니다/);
  assert.match(pickerTrigger('8월 시작일').getAttribute('aria-label'), /2026\. 08\. 01\./);
});

test('normalized PR3: leaving exception via inline status editor unlinks linked makeup on both batch save and inline save', async t => {
  // 1) Batch save path
  const page = await editor(t);
  await page.normalized({ status: 'ready', value: { source: 'normalized', data: { scheduleRevision: 1, contentHash: 'safe-hash', sessions: [
    { id: id(600), session_key: 'session-one', session_date: '2026-08-03', revision: 2, schedule_state: 'exception',
      start_time: '17:00:00', end_time: '19:00:00', teacher_catalog_id: id(101), classroom_catalog_id: id(201), memo: 'SOURCE' },
    { id: id(601), session_key: 'makeup-one', session_date: '2026-08-06', revision: 1, schedule_state: 'makeup',
      makeup_of_session_id: id(600), start_time: '15:00:00', end_time: '16:30:00',
      teacher_catalog_id: id(102), classroom_catalog_id: id(202), memo: 'LINKED' },
  ] } } });
  await act(async () => page.observed.setSelectedLessonSessionId(id(600)));
  await openNormalizedSidebarSession(id(600));
  const stateGroup = document.querySelector('[role="group"][aria-label="회차 상태"]');
  const activeBtn = [...stateGroup.querySelectorAll('button')].find(b => b.textContent.trim() === '정상');
  await act(async () => activeBtn.click());
  await act(async () => document.querySelector('[data-testid="normalized-batch-save-button"]').click());
  const pairs = () => page.requests.filter(r => r.name === 'save_class_lesson_makeup_pair_v1');
  const sessions = () => page.requests.filter(r => r.name === 'save_class_lesson_session_v1');
  assert.equal(pairs().length, 1, 'batch save unlinks linked makeup first');
  assert.equal(pairs()[0].args.p_makeup_date, null);
  assert.deepEqual(pairs()[0].args.p_expected_makeup, { exists: true, id: id(601), revision: 1 });
  assert.equal(sessions().length, 0);
  await act(async () => pairs()[0].resolve({ error: null, data: {
    sourceSession: { id: id(600), revision: 3, schedule_state: 'exception' }, makeupSession: null } }));
  assert.equal(sessions().length, 1);
  assert.equal(sessions()[0].args.p_schedule_state, 'active');
  assert.equal(sessions()[0].args.p_expected_revision, 3);
  await act(async () => sessions()[0].resolve({ error: null, data: { revision: 4 } }));

  // 2) Inline single-session save path
  const page2 = await editor(t);
  await page2.normalized({ status: 'ready', value: { source: 'normalized', data: { scheduleRevision: 1, contentHash: 'safe-hash-2', sessions: [
    { id: id(600), session_key: 'session-one', session_date: '2026-08-03', revision: 2, schedule_state: 'exception',
      start_time: '17:00:00', end_time: '19:00:00', teacher_catalog_id: id(101), classroom_catalog_id: id(201), memo: 'SOURCE' },
    { id: id(601), session_key: 'makeup-one', session_date: '2026-08-06', revision: 1, schedule_state: 'makeup',
      makeup_of_session_id: id(600), start_time: '15:00:00', end_time: '16:30:00',
      teacher_catalog_id: id(102), classroom_catalog_id: id(202), memo: 'LINKED' },
  ] } } });
  await act(async () => page2.observed.setSelectedLessonSessionId(id(600)));
  await openNormalizedSidebarSession(id(600));
  const stateGroup2 = document.querySelector('[role="group"][aria-label="회차 상태"]');
  const activeBtn2 = [...stateGroup2.querySelectorAll('button')].find(b => b.textContent.trim() === '정상');
  await act(async () => activeBtn2.click());
  await act(async () => { void page2.observed.saveNormalizedLessonSession(); });
  const pairs2 = () => page2.requests.filter(r => r.name === 'save_class_lesson_makeup_pair_v1');
  const sessions2 = () => page2.requests.filter(r => r.name === 'save_class_lesson_session_v1');
  assert.equal(pairs2().length, 1, 'inline save unlinks linked makeup first');
  assert.equal(pairs2()[0].args.p_makeup_date, null);
  assert.deepEqual(pairs2()[0].args.p_expected_makeup, { exists: true, id: id(601), revision: 1 });
  assert.equal(sessions2().length, 0);
  await act(async () => pairs2()[0].resolve({ error: null, data: {
    sourceSession: { id: id(600), revision: 3, schedule_state: 'exception' }, makeupSession: null } }));
  assert.equal(sessions2().length, 1);
  assert.equal(sessions2()[0].args.p_schedule_state, 'active');
  assert.equal(sessions2()[0].args.p_expected_revision, 3);
  await act(async () => sessions2()[0].resolve({ error: null, data: { revision: 4 } }));
});

test('normalized PR3: batch save unlinks cross-month linked makeup absent from bounded read when source leaves exception', async t => {
  const page = await editor(t);
  await page.normalized({ status: 'ready', value: { source: 'normalized', data: { scheduleRevision: 1, contentHash: 'cross-month', sessions: [
    { id: id(600), session_key: 'session-one', session_date: '2026-08-03', revision: 2, schedule_state: 'exception',
      start_time: '17:00:00', end_time: '19:00:00', teacher_catalog_id: id(101), classroom_catalog_id: id(201), memo: 'SOURCE' },
  ] } } });
  page.setAuthoritativeSessions([
    { id: id(601), session_date: '2026-09-05', revision: 2, schedule_state: 'makeup',
      makeup_of_session_id: id(600), created_at: '2026-08-03T00:00:00Z' },
  ]);
  await act(async () => page.observed.setSelectedLessonSessionId(id(600)));
  await openNormalizedSidebarSession(id(600));
  const stateGroup = document.querySelector('[role="group"][aria-label="회차 상태"]');
  const activeBtn = [...stateGroup.querySelectorAll('button')].find(b => b.textContent.trim() === '정상');
  await act(async () => activeBtn.click());
  await act(async () => document.querySelector('[data-testid="normalized-batch-save-button"]').click());
  const pairs = () => page.requests.filter(r => r.name === 'save_class_lesson_makeup_pair_v1');
  const sessions = () => page.requests.filter(r => r.name === 'save_class_lesson_session_v1');
  assert.equal(pairs().length, 1, 'cross-month linked makeup must be unlinked before saving non-exception source');
  assert.equal(pairs()[0].args.p_makeup_date, null);
  assert.deepEqual(pairs()[0].args.p_expected_makeup, { exists: true, id: id(601), revision: 2 });
  assert.equal(sessions().length, 0);
  await act(async () => pairs()[0].resolve({ error: null, data: {
    sourceSession: { id: id(600), revision: 3, schedule_state: 'exception' }, makeupSession: null } }));
  assert.equal(sessions().length, 1);
  assert.equal(sessions()[0].args.p_schedule_state, 'active');
  assert.equal(sessions()[0].args.p_expected_revision, 3);
  await act(async () => sessions()[0].resolve({ error: null, data: { revision: 4 } }));
});

test('normalized empty month exposes 회차 생성 button, renders preview calendar grid, and confirms generation', async t => {
  const page = await normalizedEditor(t);
  await normalizedMonth(page, '2026-11', []);
  assert.equal([...document.querySelectorAll('button')].find(b => b.textContent.trim() === '일정 미리보기'), undefined);
  const sidebarBtn = document.querySelector('[data-testid="normalized-session-generate-button"]');
  const emptyBtn = document.querySelector('[data-testid="normalized-empty-session-generate-button"]');
  assert.ok(sidebarBtn && sidebarBtn.textContent.trim() === '회차 생성');
  assert.ok(emptyBtn && emptyBtn.textContent.trim() === '회차 생성');
  assert.match(document.querySelector('[data-lesson-calendar-empty]').textContent, /2026\.11.*등록된 일정이 없습니다/);

  await act(async () => emptyBtn.click());
  const preview = page.requests.filter(r => r.name === 'preview_class_lesson_session_generation_v1').at(-1);
  assert.ok(preview);
  assert.equal(preview.args.p_date_from, '2026-11-01');
  assert.equal(preview.args.p_date_to, '2026-11-30');
  await act(async () => preview.resolve({ error: null, data: {
    requestedCount: 2, creatableCount: 2, existingCount: 0,
    candidates: [
      { sessionKey: 'default:s1:2026-11-03', sessionDate: '2026-11-03', status: 'creatable' },
      { sessionKey: 'default:s1:2026-11-10', sessionDate: '2026-11-10', status: 'creatable' },
    ],
  } }));
  assert.equal(document.querySelector('[data-lesson-calendar-empty]'), null, 'calendar grid replaces empty box during preview');
  const novCard = document.querySelector('[data-lesson-calendar-month="2026-11"]');
  assert.ok(novCard, 'calendar month card renders for empty month preview');
  assert.match(novCard.querySelector('[data-lesson-calendar-date="2026-11-03"]').textContent, /생성 예정/);
  assert.match(novCard.querySelector('[data-lesson-calendar-date="2026-11-10"]').textContent, /생성 예정/);

  const confirmBtn = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === '생성 확정 · 추가 2');
  assert.ok(confirmBtn && !confirmBtn.disabled);
  await act(async () => confirmBtn.click());
  const generateReq = page.requests.filter(r => r.name === 'generate_class_lesson_sessions_v1').at(-1);
  assert.ok(generateReq);
  await act(async () => generateReq.resolve({ error: null, data: { generatedCount: 2, scheduleRevision: 1 } }));
  assert.match(page.observed.lessonDesignSaveNotice, /추가 2건/);

  // Read-only teacher must never see 회차 생성 buttons.
  const teacherPage = await setup(t, 'operations', { workspace: true, auth: { role: 'teacher' }, route: 'curriculum',
    search: `?lessonDesign=1&classId=${id(999)}&section=lesson-design-periods` });
  await act(async () => teacherPage.requests.find(r => r.name === 'get_operations_class_lesson_design_detail_v1').resolve({ error: null, data: detail() }));
  await normalizedMonth(teacherPage, '2026-11', []);
  assert.equal(document.querySelector('[data-testid="normalized-session-generate-button"]'), null);
  assert.equal(document.querySelector('[data-testid="normalized-empty-session-generate-button"]'), null);
});

test('normalized preview with zero requested candidates guides staff to register default weekly schedule', async t => {
  const page = await normalizedEditor(t);
  await normalizedMonth(page, '2026-11', []);
  const btn = document.querySelector('[data-testid="normalized-session-generate-button"]');
  assert.ok(btn);
  await act(async () => btn.click());
  const preview = page.requests.filter(r => r.name === 'preview_class_lesson_session_generation_v1').at(-1);
  assert.ok(preview);
  await act(async () => preview.resolve({ error: null, data: {
    requestedCount: 0, creatableCount: 0, existingCount: 0, candidates: [],
  } }));
  const list = document.querySelector('[aria-label="일정 생성 미리보기"]');
  assert.ok(list);
  assert.match(list.textContent, /기본 시간표/);
  assert.ok(document.querySelector('[data-lesson-calendar-empty]'));
});

test('legacy class with period but empty selectedDays shows weekly-day guidance', async t => {
  const payload = detail();
  Object.assign(payload.classItem, {
    schedule: '',
    schedulePlan: {
      selectedDays: [],
      billingPeriods: [{ id: 'p-1', label: '11월', startDate: '2026-11-01', endDate: '2026-11-30' }],
      sessions: [],
    },
  });
  await recoveryEditor(t, payload);
  assert.match(document.body.textContent, /수업 기본 요일이 등록되어 있지 않아/);
  assert.doesNotMatch(document.body.textContent, /모든 월 보기/);
});
