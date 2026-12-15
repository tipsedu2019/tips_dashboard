import { createObservationDraftFixtureState } from "./helpers/registration-observation-draft-fixture.mjs";
import { clickTab, pressTabKey } from "./helpers/tab-interactions.mjs";
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { JSDOM } from 'jsdom';
import { act, createElement, useEffect } from 'react';
import { createRoot } from 'react-dom/client';

const require = createRequire(import.meta.url);
const rootPath = path.resolve(import.meta.dirname, '..');
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
function modules(supabase, overrides = {}) {
  const cache = new Map();
  function load(file) {
    if (cache.has(file)) return cache.get(file).exports;
    const runtime = { exports: {} }; cache.set(file, runtime);
    // Observe private production consumers without adding production exports or replacing them.
    const testExports = file.endsWith('/ops-task-workspace.tsx')
      ? '\nexport { WithdrawalDetailPanel, WithdrawalDataTable, TransferDataTable, mergeOpsTaskWorkspaceOptionData, getWithdrawalClassOptions, getWithdrawalProgressLabel, getWithdrawalTableValue };' : '';
    const source = ts.transpileModule(readFileSync(file, 'utf8') + testExports, { fileName: file, compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
    } }).outputText;
    const resolve = (specifier) => {
      if (specifier in overrides) return overrides[specifier];
      if (specifier === '@/lib/supabase') return { supabase };
      if (!specifier.startsWith('.') && !specifier.startsWith('@/')) return require(specifier);
      const base = specifier.startsWith('@/') ? path.join(rootPath, 'src', specifier.slice(2)) : path.resolve(path.dirname(file), specifier);
      const target = [base, `${base}.ts`, `${base}.tsx`, `${base}.js`].find(existsSync);
      assert.ok(target, `module ${specifier}`);
      return load(target);
    };
    vm.runInThisContext(`(function(require,module,exports){${source}\n})`, { filename: file })(resolve, runtime, runtime.exports);
    return runtime.exports;
  }
  return (entry) => load(path.join(rootPath, entry));
}
const id = (n) => `91000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const row = (n, patch = {}) => ({
  id: id(n), title: `업무 ${n}`, type: 'general', status: 'requested', priority: 'normal', requestedById: null,
  requestedByLabel: '', requestedTeam: '', assigneeId: null, assigneeLabel: '', assigneeTeam: '', secondaryAssigneeId: null,
  secondaryAssigneeLabel: '', studentId: null, studentName: '', classId: null, className: '', textbookId: null, textbookTitle: '',
  campus: '', subject: '', startAt: null, dueAt: null, completedAt: null, completedById: null, completedByLabel: '', memo: '',
  createdAt: '2026-08-31T00:00:00+00:00', updatedAt: '2026-08-31T00:00:00+00:00', summaryFlags: [], ...patch,
});
const strings = (names) => Object.fromEntries(names.split(' ').map((name) => [name, '']));
function operationPatch(type, studentName = '서버 학생') {
  if (type === 'word_retest') return { type, status: 'in_progress', studentName, inlineState: {
    retryOfTaskId: null, retryTaskId: null, teacherId: null, branch: '본관', teacherName: '담당', className: '수업', studentName,
    textbookName: '교재', unit: '1', requestNote: '', testAt: null, expectedRetestAt: null,
    totalQuestionCount: 30, cutoffQuestionCount: 25, firstScore: null, secondScore: null, thirdScore: null, retestStatus: 'in_progress',
  }, displayValues: strings('status testAt expectedRetestAt teacher class student textbook unit note total cutoff score result') };
  if (type === 'withdrawal') return { type, studentName, inlineState: {
    ...strings('teacherName withdrawalSession customerReason teacherOpinion undistributedTextbooks'), withdrawalDate: null,
    completedLessonHours: null, fourWeekLessonHours: null, makeeduWithdrawalDone: false, feeProcessed: false, textbookFeeProcessed: false,
  }, displayValues: strings('status subject teacher className student withdrawalDate withdrawalSession completedLessonHours fourWeekLessonHours progress customerReason teacherOpinion undistributedTextbooks operationsChecklist') };
  return { type, studentName, inlineState: {
    fromClassId: null, toClassId: null, fromClassEndDate: null, toClassStartDate: null,
    ...strings('fromTeacherName toTeacherName fromClassName toClassName fromClassEndSession toClassStartSession transferReason fromUndistributedTextbooks toUndistributedTextbooks'),
    makeeduTransferDone: false, feeProcessed: false, textbookFeeProcessed: false,
  }, displayValues: strings('status subject fromTeacher fromClassName student transferReason fromUndistributedTextbooks fromClassEndDate fromClassEndSession toTeacher toClassName toClassStartDate toClassStartSession toUndistributedTextbooks operationsChecklist') };
}
function registrationPatch(n, studentName = '등록 학생') {
  return { type: 'registration', studentName, registration: {
    ...strings('pipelineStatus schoolGrade schoolName parentPhone studentPhone levelTestResult levelTestPlace levelTestMaterialLink counselor classStartSession requestNote'),
    ...Object.fromEntries('inquiryAt levelTestAt levelTestCompletedAt phoneConsultationAt visitConsultationAt consultationAt classStartDate'.split(' ').map((key) => [key, null])),
  }, registrationTracks: ['영어', '수학'].map((subject, i) => ({
    id: id(1000 + n * 2 + i), taskId: id(n), subject, status: 'inquiry', workflowStatus: 'inquiry', workflowRevision: 1,
    workflowStatusEnteredAt: '2026-08-31T00:00:00Z', stageEnteredAt: '2026-08-31T00:00:00Z', legacy: false,
    ...strings('directorName directorAssignmentRuleKey directorAssignmentSource waitingKind waitingDetailKind waitingDetailRetakeDecision levelTestRetakeDecision'),
    ...Object.fromEntries('directorProfileId waitingDetailClassId observationCurrentId observationCurrentAppointmentId phoneReadyAt levelTestScheduledAt visitScheduledAt observationNearestScheduledAt levelTestPlace visitPlace phoneReadySource observationAttemptCount observationNotificationRevision observationRevision observationFeedbackRevision observationCurrentStatus observationNearestPlace'.split(' ').map((key) => [key, null])),
    enrollmentDetailRows: [], migrationReviewRequired: false, observationSummaryVisible: true,
  })) };
}
// The fake transport retains the requested procedure name. Assert V2 only
// on workspaces whose terminal pages have switched to lookahead.
const version2Workspace = kind => ['registration', 'transfer', 'withdrawal'].includes(kind);
const listRpc = kind => version2Workspace(kind) ? 'list_ops_task_numbered_page_v2' : 'list_ops_task_numbered_page_v1';
const statsRpc = kind => version2Workspace(kind) ? 'get_ops_task_list_stats_v2' : 'get_ops_task_list_stats_v1';
function terminalFixture({ taskType, view }) {
  return taskType === 'registration' ? ['registered', 'not_registered', 'inquiry_only', 'completed'].includes(view)
    : ['transfer', 'withdrawal'].includes(taskType) && view === 'closed';
}
function transport(pendingRpcNames = []) {
  const requests = [];
  return { requests, supabase: { rpc(name, args) {
    const pending = Promise.withResolvers();
    const request = { name, args, ...pending }; requests.push(request);
    return { ...(name === 'add_ops_task_comment_v2' || pendingRpcNames.includes(name) ? { then: pending.promise.then.bind(pending.promise) } : {}), abortSignal(signal) { request.signal = signal; return this; }, retry() { return pending.promise; } };
  } }, finish(index, totalCount = 260, patches = []) {
    const request = requests[index], { p_page: page, p_page_size: pageSize } = request.args;
    const terminal = terminalFixture(request.args.p_filters);
    if (terminal) assert.equal(request.name, 'list_ops_task_numbered_page_v2');
    request.resolve({ error: null, data: { page, pageSize,
      ...(terminal ? { totalCount: null, hasNextPage: page * pageSize < totalCount } : { totalCount }),
      rows: Array.from({ length: Math.min(pageSize, Math.max(0, totalCount - (page - 1) * pageSize)) }, (_, i) => row((page - 1) * pageSize + i + 1, patches[i])),
    } });
  } };
}
async function setup(t, url = 'https://test.invalid/admin/tasks') {
  const dom = new JSDOM('<div id="root"></div>', { url });
  globalThis.window = dom.window; globalThis.document = dom.window.document;
  // ReactDOM is loaded before JSDOM. Install its legacy listener adapter on
  // every fresh window so focus retained between test cases is also detachable.
  supportRegistrationRetryFocus();
  window.matchMedia = (media) => ({ media, matches: false, addEventListener() {}, removeEventListener() {} });
  for (const key of ['HTMLElement', 'Element', 'DocumentFragment', 'MutationObserver', 'CustomEvent', 'Event', 'Node', 'NodeFilter', 'HTMLInputElement']) globalThis[key] = dom.window[key];
  globalThis.getComputedStyle = dom.window.getComputedStyle;
  globalThis.ResizeObserver = class { observe() {} disconnect() {} };
  window.requestAnimationFrame = (callback) => window.setTimeout(callback, 0);
  window.cancelAnimationFrame = window.clearTimeout; window.scrollTo = () => {};
  globalThis.requestAnimationFrame = window.requestAnimationFrame; globalThis.cancelAnimationFrame = window.cancelAnimationFrame;
  window.HTMLElement.prototype.scrollIntoView = () => {};
  window.localStorage.setItem('tips.data-table-page-size.v1', JSON.stringify({ 'ops-task:general': { mode: 'manual', pageSize: 10 } }));
  const root = createRoot(document.getElementById('root'));
  t.after(async () => {
    // Radix schedules close autofocus after unmount; keep this window alive.
    await act(async () => { root.unmount(); await new Promise(resolve => setTimeout(resolve, 25)); });
    dom.window.close();
  });
  return { root };
}
async function hook(t, initial = {}) {
  const { root } = await setup(t);
  const io = transport(), load = modules(io.supabase);
  const hookPath = 'src/features/tasks/use-ops-task-numbered-page.ts';
  assert.ok(existsSync(path.join(rootPath, hookPath)), 'task numbered hook must exist');
  const { useOpsTaskNumberedPage } = load(hookPath);
  const { createDefaultOpsTaskPageFilters } = load('src/features/tasks/ops-task-service.ts');
  let state, props = { viewerId: 'actor-a', viewerRole: 'staff', enabled: true, filters: createDefaultOpsTaskPageFilters('general', 'actor-a'), ...initial };
  function Probe(props) { const result = useOpsTaskNumberedPage(props); useEffect(() => { state = result; }); return createElement('div', null, result.rows.map((task) => createElement('p', { key: task.id }, task.title))); }
  const render = async (next = {}) => { props = { ...props, ...next }; await act(async () => root.render(createElement(Probe, props))); };
  await render();
  return { ...io, render, get state() { return state; }, get props() { return props; } };
}
test('real hook jumps directly to page 11, retains displayed page on failure, retries and clamps refresh', async (t) => {
  const page = await hook(t);
  assert.equal(page.requests.length, 1);
  await act(async () => page.finish(0));
  await act(async () => { void page.state.goToPage(11); });
  assert.equal(page.requests.length, 2); assert.equal(page.requests[1].args.p_page, 11);
  assert.equal(page.state.page, 1); assert.equal(page.state.rows[0].title, '업무 1');
  await act(async () => page.requests[1].reject(new Error('offline')));
  assert.equal(page.state.page, 1); assert.ok(page.state.error);
  await act(async () => { void page.state.retry(); });
  assert.equal(page.requests[2].args.p_page, 11);
  await act(async () => page.finish(2));
  assert.equal(page.state.page, 11); assert.equal(page.state.rows[0].title, '업무 101');
  await act(async () => { void page.state.refresh(); });
  assert.equal(page.requests[3].args.p_page, 11);
  await act(async () => page.finish(3, 97));
  assert.equal(page.requests[4].args.p_page, 10);
  await act(async () => page.finish(4, 97));
  assert.equal(page.state.page, 10); assert.equal(page.state.totalCount, 97);
});
test('filter and size changes request page one atomically and reject obsolete responses', async (t) => {
  const page = await hook(t); await act(async () => page.finish(0));
  await act(async () => { void page.state.goToPage(11); });
  await page.render({ filters: { ...page.props.filters, search: '새 검색' } });
  assert.equal(page.requests[1].signal.aborted, true);
  assert.deepEqual(page.requests.slice(1).map((r) => [r.args.p_page, r.args.p_filters.search]), [[11, ''], [1, '새 검색']]);
  await act(async () => page.finish(2, 2)); await act(async () => page.finish(1));
  assert.equal(page.state.page, 1); assert.equal(page.state.totalCount, 2);
  await act(async () => { page.state.setPageSizePreference(15); });
  assert.deepEqual(page.requests.slice(3).map((r) => [r.args.p_page, r.args.p_page_size]), [[1, 15]]);
});
test('restoration is edge-triggered and only successful commits notify the workspace without URL writes', async (t) => {
  const commits = [];
  const page = await hook(t, { restoredPage: 11, restorationKey: 'entry-A', onPageCommit: (value) => commits.push(value) });
  assert.equal(page.requests[0].args.p_page, 11);
  const before = window.location.href;
  await act(async () => page.finish(0));
  assert.equal(commits.length, 1); assert.equal(commits[0].page, 11); assert.equal(window.location.href, before);
  await page.render({ restoredPage: 12 });
  assert.equal(page.requests.length, 1, 'same restoration key is not another command');
  await act(async () => { void page.state.goToPage(12); });
  await act(async () => page.requests[1].reject(new Error('offline')));
  assert.equal(commits.length, 1);
  await page.render({ filters: { ...page.props.filters, search: 'new' } });
  assert.equal(page.requests[2].args.p_page, 1, 'unchanged restoration key cannot restore stale page11 on filter change');
  await page.render({ restorationKey: 'entry-B', restoredPage: 7 });
  assert.equal(page.requests[3].args.p_page, 7);
});
for (const outcome of ['pending', 'failed']) test(`refresh preserves a new scope restored page seven while ${outcome}`, async (t) => {
  const commits = [];
  const page = await hook(t, { restoredPage: 11, restorationKey: 'old', onPageCommit: (value) => commits.push(value) });
  await act(async () => page.finish(0));
  await page.render({ filters: { ...page.props.filters, search: 'RESTORED' }, restoredPage: 7, restorationKey: 'new' });
  if (outcome === 'failed') await act(async () => page.requests[1].reject(new Error('restore offline')));
  await act(async () => { void page.state.refresh(); });
  assert.deepEqual(page.requests.map((request) => [request.args.p_page, request.args.p_filters.search]), [[11, ''], [7, 'RESTORED'], [7, 'RESTORED']]);
  assert.equal(page.state.page, 11); assert.equal(page.state.rows[0].title, '업무 101');
  assert.equal(page.state.totalCount, 260); assert.deepEqual(commits.map((commit) => commit.page), [11]);
  await act(async () => page.finish(2, 70));
  assert.equal(page.state.page, 7); assert.equal(page.state.rows[0].title, '업무 61');
  assert.deepEqual(commits.map((commit) => commit.page), [11, 7]);
  if (outcome === 'pending') {
    await act(async () => page.finish(1));
    assert.equal(page.state.totalCount, 70); assert.deepEqual(commits.map((commit) => commit.page), [11, 7]);
  }
});
test('explicit complete fixture adapter replaces rows and counts parent items', async () => {
  const { getCompleteOpsTaskFixturePage } = modules(null)('src/features/tasks/use-ops-task-numbered-page.ts');
  const rows = Array.from({ length: 26 }, (_, i) => ({ id: String(i + 1) }));
  assert.deepEqual(getCompleteOpsTaskFixturePage(rows, 2, 15), { rows: rows.slice(15), page: 2, pageSize: 15, totalCount: 26 });
  assert.deepEqual(getCompleteOpsTaskFixturePage([], 7, 10), { rows: [], page: 1, pageSize: 10, totalCount: 0 });
});

test('query readiness pauses without clearing the successful actor page', async (t) => {
  const page = await hook(t);
  await act(async () => page.finish(0));
  await page.render({ enabled: false, filters: { ...page.props.filters, search: '복원 중' } });
  assert.equal(page.requests.length, 1);
  assert.equal(page.state.rows[0]?.title, '업무 1');
  await page.render({ enabled: true, restoredPage: 7, restorationKey: 'back' });
  assert.equal(page.requests[1].args.p_page, 7);
  await act(async () => page.requests[1].reject(new Error('restoration offline')));
  assert.equal(page.state.rows[0]?.title, '업무 1');
  assert.equal(page.state.totalCount, 260);
});
test('refresh cannot restart a new-scope request while reads are paused', async (t) => {
  const page = await hook(t); await act(async () => page.finish(0));
  await page.render({ filters: { ...page.props.filters, search: 'NEW SCOPE' } });
  await page.render({ enabled: false });
  await act(async () => { void page.state.refresh(); });
  assert.equal(page.requests.length, 2);
});
for (const outcome of ['complete', 'reject']) test(`paused in-flight ${outcome} resumes its requested page without page-one replay`, async (t) => {
  const page = await hook(t);
  await act(async () => page.finish(0));
  await act(async () => { void page.state.goToPage(2); });
  await page.render({ enabled: false });
  await act(async () => outcome === 'complete' ? page.finish(1) : page.requests[1].reject(new Error('paused offline')));
  assert.equal(page.state.rows[0].title, '업무 1'); assert.equal(page.state.totalCount, 260);
  await page.render({ enabled: true });
  assert.equal(page.requests.length, 3);
  assert.equal(page.requests[2].args.p_page, 2);
  await act(async () => page.finish(2));
  assert.equal(page.state.loading, false); assert.equal(page.state.error, null);
  assert.equal(page.state.page, 2); assert.equal(page.state.rows[0].title, '업무 11');
});
test('paused request recovery yields to a restored target and rejects an old-scope completion', async (t) => {
  const page = await hook(t);
  await act(async () => page.finish(0));
  await act(async () => { void page.state.goToPage(2); });
  await page.render({ enabled: false });
  await page.render({ enabled: false, filters: { ...page.props.filters, search: 'NEW SCOPE' }, restoredPage: 7, restorationKey: 'restore-seven' });
  await act(async () => page.finish(1));
  await page.render({ enabled: true });
  assert.equal(page.requests.length, 3); assert.equal(page.requests[2].args.p_page, 7);
  assert.equal(page.requests[2].args.p_filters.search, 'NEW SCOPE');
  assert.equal(page.state.rows[0].title, '업무 1');
  await act(async () => page.finish(2, 70));
  assert.equal(page.state.page, 7); assert.equal(page.state.loading, false);
});
test('paused old-actor request cannot resume into the new actor or publish late completion', async (t) => {
  const page = await hook(t);
  await act(async () => page.finish(0));
  await act(async () => { void page.state.goToPage(2); });
  await page.render({ enabled: false });
  await page.render({ viewerId: 'actor-b', enabled: false });
  await act(async () => page.finish(1));
  assert.equal(page.state.rows.length, 0);
  await page.render({ enabled: true });
  assert.equal(page.requests.length, 3); assert.equal(page.requests[2].args.p_page, 1);
  await act(async () => page.finish(2, 1, [{ title: 'B ONLY' }]));
  assert.equal(page.state.rows[0].title, 'B ONLY'); assert.equal(page.state.loading, false);
});
test('same-id role change, logout, actor switch and unresolved profile clear output without anonymous reads', async (t) => {
  const page = await hook(t, { enabled: false, viewerRole: '' }); assert.equal(page.requests.length, 0);
  await page.render({ enabled: true, viewerRole: 'staff' }); assert.equal(page.requests.length, 1);
  await act(async () => page.finish(0));
  await page.render({ viewerRole: 'teacher' });
  assert.equal(page.state.rows.length, 0); assert.equal(page.state.totalCount, null);
  await act(async () => page.finish(1));
  await act(async () => { void page.state.goToPage(11); });
  await page.render({ viewerId: '', viewerRole: '', enabled: false });
  assert.equal(page.state.rows.length, 0); assert.equal(page.requests.length, 3); assert.equal(page.requests[2].signal.aborted, true);
  await act(async () => page.finish(2)); assert.equal(page.state.rows.length, 0);
  await page.render({ viewerId: 'actor-b', viewerRole: 'staff', enabled: true });
  assert.equal(page.requests[3].args.p_page, 1);
  await act(async () => page.finish(3, 1, [{ title: 'B 업무' }])); assert.equal(document.body.textContent, 'B 업무');
});

async function workspace(t, initial = {}) {
  const { root } = await setup(t, `https://test.invalid/admin/${initial.workspace || 'tasks'}${initial.search || ''}`);
  if (initial.historyState) window.history.replaceState(initial.historyState, '', window.location.href);
  const io = transport(initial.pendingRpcNames);
  // Table/auth/router are external boundaries; hook, service DTO and workspace models stay real.
  const queries = [], tableRequests = [];
  io.supabase.from = (table) => {
    const pending = Promise.withResolvers();
    const request = { table, ...pending, filters: [] }; tableRequests.push(request);
    const query = new Proxy({}, { get(_target, key) {
      if (key === 'then') return pending.promise.then.bind(pending.promise);
      return (...args) => { request.filters.push([key, ...args]); return query; };
    } });
    if (!initial.deferTables && table !== 'ops_tasks') pending.resolve(initial.tableResponse?.(table) ?? { data: initial.tableData?.[table] || [], error: null });
    queries.push(table); return query;
  };
  let props = { workspace: 'todo', viewerId: 'actor-a', viewerRole: 'staff', loading: false, ...initial };
  const router = { replace(url) { window.history.replaceState(null, '', url); }, push(url) { window.history.pushState(null, '', url); } };
  let previousSearch = '', params = new URLSearchParams();
  const load = modules(io.supabase, {
    '@/providers/auth-provider': { useAuth: () => ({ user: props.viewerId ? { id: props.viewerId, role: props.viewerRole, name: 'Actor' } : null,
      session: props.session ?? null, loading: props.loading, role: props.viewerRole, canManageAll: ['staff', 'admin'].includes(props.viewerRole),
      isAdmin: props.viewerRole === 'admin', isStaff: props.viewerRole === 'staff', isTeacher: props.viewerRole === 'teacher', isAssistant: props.viewerRole === 'assistant' }) },
    'next/navigation': { useRouter: () => router, usePathname: () => window.location.pathname, useSearchParams: () => {
      const currentSearch = initial.readRouterSearch ? initial.readRouterSearch() : window.location.search;
      if (previousSearch !== currentSearch) { previousSearch = currentSearch; params = new URLSearchParams(previousSearch); }
      return params;
    } },
  });
  // Match the real Next entry: install the history dispatcher before any
  // workspace effect subscribes to popstate, including the legacy Back test.
  load('src/instrumentation-client.ts');
  if (initial.expandWordFixture) {
    const fixture = load('src/features/tasks/word-retest-browser-fixture.ts');
    const original = fixture.getWordRetestBrowserFixtureData;
    fixture.getWordRetestBrowserFixtureData = (role) => {
      const data = original(role), source = data.tasks[0];
      return { ...data, tasks: Array.from({ length: 12 }, (_, i) => {
        const name = `정렬학생${String(12 - i).padStart(2, '0')}`;
        return { ...source, id: id(i + 1), studentName: name, wordRetest: { ...source.wordRetest, studentName: name } };
      }) };
    };
  }
  if (initial.observationDraftMode) {
    const fixture = load('src/features/tasks/registration-track-fixtures.ts');
    const fixtureState = createObservationDraftFixtureState(fixture.createRegistrationSubjectTrackFixtureState(), initial.observationDraftMode);
    fixture.createRegistrationSubjectTrackFixtureState = () => structuredClone(fixtureState);
    load("src/features/tasks/registration-track-service.ts").toObservationAwareCaseDetail(fixtureState.caseDetails["20000000-0000-4000-8000-000000000002"]);
  }
  const Page = initial.registrationPage
    ? load('src/app/admin/registration/page.tsx').default
    : load('src/features/tasks/ops-task-workspace.tsx').OpsTaskWorkspace;
  let mountKey = 0;
  const render = async (next = {}) => {
    props = { ...props, ...next };
    const pageProps = initial.registrationPage ? { key: mountKey } : { workspace: props.workspace, key: mountKey };
    await act(async () => root.render(createElement(Page, pageProps)));
  };
  await render();
  return { ...io, queries, tableRequests, render, load, remount: async () => { mountKey++; await render(); }, get props() { return props; } };
}
function currentComponentProps(name, predicate = () => true) {
  const container = document.getElementById('root');
  const rootFiber = container[Object.keys(container).find((key) => key.startsWith('__reactContainer'))].stateNode.current;
  function visit(fiber) {
    if (!fiber) return null;
    if (fiber.type?.name === name && predicate(fiber.memoizedProps)) return fiber.memoizedProps;
    return visit(fiber.child) || visit(fiber.sibling);
  }
  const props = visit(rootFiber);
  assert.ok(props, `committed production ${name} consumer`);
  return props;
}
for (const storedLabel of ['STORED ACTOR', '']) test(`completed workspace catalog keeps stored actor ${storedLabel || 'unrecorded'} across same-page refresh and replacement`, async (t) => {
  const page = await workspace(t, { workspace: 'withdrawal', deferTables: true });
  const completed = [...document.querySelectorAll('[role="tab"]')].find((tab) => tab.textContent.includes('완료'));
  await act(async () => clickTab(completed));
  const numbered = () => page.requests.filter((request) => request.name === 'list_ops_task_numbered_page_v2');
  assert.equal(numbered().at(-1).args.p_filters.view, 'closed');
  const patch = { ...operationPatch('withdrawal'), status: 'done', completedAt: '2026-08-30T00:00:00Z', completedById: id(800), completedByLabel: storedLabel,
    requestedById: id(800), requestedByLabel: 'OLD REQUESTER', assigneeId: id(800), assigneeLabel: 'OLD ASSIGNEE' };
  const finish = async () => act(async () => page.finish(page.requests.indexOf(numbered().at(-1)), 11, Array.from({ length: 10 }, () => patch)));
  await finish();
  assert.equal(currentComponentProps('WithdrawalDataTable').tasks[0].completedByLabel, storedLabel);
  // Actual table filter callback triggers the lazy catalog; no service/model stub.
  await act(async () => currentComponentProps('WithdrawalDataTable').onFilterOpen());
  await act(async () => {
    for (const pending of page.tableRequests) pending.resolve({ error: null, data: pending.table === 'profiles'
      ? [{ id: id(800), name: 'RENAMED LIVE ACTOR', role: 'staff' }] : [] });
  });
  const output = document.createElement('div'); document.body.appendChild(output);
  const detailRoot = createRoot(output);
  t.after(async () => act(async () => detailRoot.unmount()));
  const { WithdrawalDetailPanel } = page.load('src/features/tasks/ops-task-workspace.tsx');
  const assertStored = async (expectedId) => {
    const task = currentComponentProps('WithdrawalDataTable').tasks[0];
    assert.equal(task.id, expectedId); assert.equal(task.status, 'done');
    assert.equal(task.completedByLabel, storedLabel, 'catalog cannot rewrite or infer the historical actor');
    assert.equal(task.requestedByLabel, 'RENAMED LIVE ACTOR'); assert.equal(task.assigneeLabel, 'RENAMED LIVE ACTOR');
    // Separate downstream rendering proof, not the normal independent exact-detail dialog.
    await act(async () => detailRoot.render(createElement(WithdrawalDetailPanel, { task })));
    const label = [...output.querySelectorAll('dt')].find((element) => element.textContent === '처리자');
    assert.equal(label.nextElementSibling.textContent, storedLabel || '처리자 미기록');
  };
  await assertStored(id(1));
  await act(async () => currentComponentProps('DataTablePagination').onPageChange(1));
  assert.equal(numbered().at(-1).args.p_page, 1);
  await finish(); await assertStored(id(1));
  assert.equal(document.querySelector('button[aria-label="2 페이지"]'), null, 'uncounted history has no guessed page numbers');
  const next = document.querySelector('button[aria-label="다음 페이지"]');
  assert.equal(next.disabled, false);
  await act(async () => next.click());
  assert.equal(numbered().at(-1).args.p_page, 2);
  await finish(); await assertStored(id(11));
});
test('catalog preserves absent actor snapshots while enriching live comment attachment and event labels', () => {
  const { mergeOpsTaskWorkspaceOptionData } = modules(null, { '@/providers/auth-provider': {} })('src/features/tasks/ops-task-workspace.tsx');
  const task = { completedBy: id(800), requestedBy: id(800), assigneeId: id(800), secondaryAssigneeId: id(800),
    comments: [{ authorId: id(800), authorLabel: 'OLD' }], attachments: [{ uploadedBy: id(800), uploadedByLabel: 'OLD' }], events: [{ actorId: id(800), actorLabel: 'OLD' }] };
  const options = { profiles: [{ id: id(800), label: 'LIVE' }], students: [], classes: [], textbooks: [], teachers: [] };
  const [result] = mergeOpsTaskWorkspaceOptionData({ tasks: [task] }, options).tasks;
  assert.equal(Object.hasOwn(result, 'completedByLabel'), false);
  assert.equal(result.secondaryAssigneeLabel, 'LIVE'); assert.equal(result.comments[0].authorLabel, 'LIVE');
  assert.equal(result.attachments[0].uploadedByLabel, 'LIVE'); assert.equal(result.events[0].actorLabel, 'LIVE');
});
for (const change of ['filter', 'size']) for (const outcome of ['pending', 'failed']) test(`actual workspace refresh preserves ${change} reset while ${outcome}`, async (t) => {
  const page = await workspace(t, { search: '?taskPage=11&taskPageType=general' });
  const numbered = () => page.requests.filter((request) => request.name === 'list_ops_task_numbered_page_v1');
  await act(async () => page.finish(page.requests.indexOf(numbered()[0])));
  assert.equal(window.history.state.tipsOpsTaskList.page, 11);
  if (change === 'filter') {
    const input = document.querySelector('input[placeholder*="검색"]');
    await act(async () => input[Object.keys(input).find((key) => key.startsWith('__reactProps'))].onChange({ target: { value: 'NEW FILTER' } }));
  } else {
    const selector = document.querySelector('[aria-label="페이지당 행 수"]');
    await act(async () => selector.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })));
    const option = [...document.querySelectorAll('[role="option"]')].find((option) => option.textContent.includes('15개'));
    assert.ok(option);
    await act(async () => option.click());
  }
  const reset = numbered()[1];
  assert.equal(reset.args.p_page, 1);
  if (outcome === 'failed') await act(async () => reset.reject(new Error('scope offline')));
  const refresh = document.querySelector('button[aria-label="새로고침"]');
  assert.equal(refresh.disabled, false);
  await act(async () => refresh.click());
  assert.deepEqual(numbered().map((request) => [request.args.p_page, request.args.p_page_size, request.args.p_filters.search]),
    change === 'filter' ? [[11, 10, ''], [1, 10, 'NEW FILTER'], [1, 10, 'NEW FILTER']] : [[11, 10, ''], [1, 15, ''], [1, 15, '']]);
  assert.equal(window.history.state.tipsOpsTaskList.page, 11, 'refresh cannot commit an unaccepted target');
  assert.ok(document.body.textContent.includes('업무 101'));
  assert.ok(document.body.textContent.includes('260건 · 101–110번째'));
  await act(async () => page.finish(page.requests.indexOf(numbered()[2]), 2, [{ title: 'NEW ACCEPTED' }]));
  assert.equal(window.history.state.tipsOpsTaskList.page, 1);
  assert.ok(document.body.textContent.includes('NEW ACCEPTED'));
  assert.ok(document.body.textContent.includes('2건 · 1–2번째'));
  if (outcome === 'pending') {
    assert.equal(reset.signal.aborted, true);
    await act(async () => page.finish(page.requests.indexOf(reset)));
    assert.ok(document.body.textContent.includes('2건 · 1–2번째'));
  }
});
for (const fixture of [
  { label: 'literal descending', titles: ['Z 업무', 'A 업무'] },
  { label: 'natural numeric', titles: ['업무 2', '업무 10'] },
  { label: 'secondary tie', titles: ['Z tie', 'Y tie', 'A other'] },
]) test(`actual workspace preserves RPC ${fixture.label} row order and numbered total`, async (t) => {
  const page = await workspace(t);
  const index = page.requests.findIndex((r) => r.name === 'list_ops_task_numbered_page_v1');
  assert.notEqual(index, -1, 'workspace must issue a direct numbered RPC');
  await act(async () => page.finish(index, fixture.titles.length, fixture.titles.map((title, i) => ({ title, dueAt: `2026-09-${String(10 - i).padStart(2, '0')}T00:00:00+00:00` }))));
  const table = document.querySelector('[data-testid="todo-table-task-list"]');
  assert.ok(table, 'actual task table renders');
  const rendered = table.textContent;
  let previous = -1;
  for (const title of fixture.titles) { const position = rendered.indexOf(title); assert.ok(position > previous, `${title} retains RPC position`); previous = position; }
  assert.ok(document.body.textContent.includes(`${fixture.titles.length}건 · 1–${fixture.titles.length}번째`));
});
test('actual workspace suppresses unresolved auth reads and remounts same-id role state', async (t) => {
  const page = await workspace(t, { loading: true, viewerRole: '' });
  assert.equal(page.requests.length, 0); assert.equal(page.queries.length, 0);
  await page.render({ loading: false, viewerRole: 'staff' });
  let index = page.requests.findIndex((r) => r.name === 'list_ops_task_numbered_page_v1');
  await act(async () => page.finish(index, 1, [{ title: '이전 역할 업무' }]));
  assert.ok(document.body.textContent.includes('이전 역할 업무'));
  await page.render({ viewerRole: 'teacher' });
  assert.equal(document.body.textContent.includes('이전 역할 업무'), false);
  const newPages = page.requests.filter((r) => r.name === 'list_ops_task_numbered_page_v1');
  assert.equal(newPages.length, 2);
  index = page.requests.indexOf(newPages[1]);
  await act(async () => page.finish(index, 1, [{ title: '새 역할 업무' }]));
  assert.ok(document.body.textContent.includes('새 역할 업무'));
});
test('registration list renders every delivered parent on both mirrors without a second window', async (t) => {
  const { root } = await setup(t);
  const load = modules(null);
  const { RegistrationCaseList } = load('src/features/tasks/registration-case-list.tsx');
  const { buildRegistrationCaseListItems, filterRegistrationCaseListItems } = load('src/features/tasks/registration-case-list-model.ts');
  const tasks = Array.from({ length: 41 }, (_, index) => ({ ...row(index + 1), type: 'registration', studentName: `학생 ${index + 1}`,
    registration: { parentPhone: '', studentPhone: '', schoolGrade: '', schoolName: '', requestNote: '' },
    registrationTracks: ['영어', '수학'].map((subject, i) => ({ id: id(1000 + index * 2 + i), taskId: id(index + 1), subject, status: 'inquiry', workflowStatus: 'inquiry', directorName: '', stageEnteredAt: '2026-08-31T00:00:00Z', migrationReviewRequired: false })) }));
  const items = filterRegistrationCaseListItems(buildRegistrationCaseListItems(tasks), 'inquiry');
  assert.equal(items.length, 41, 'two tracks remain one parent');
  await act(async () => root.render(createElement(RegistrationCaseList, { items, viewerId: 'actor-a', viewerRole: 'staff', classes: [], textbooks: [], canDelete: () => false, onOpen() {}, onEdit() {}, onStatusChange() {}, onDelete() {} })));
  assert.equal(document.querySelectorAll('[data-testid="registration-case-mobile-list"] [data-registration-case-row]').length, 41);
  assert.equal(document.querySelectorAll('[data-testid="registration-case-desktop-list"] [data-registration-case-row]').length, 41);
  assert.equal(document.body.textContent.includes('더 보기'), false);
});

for (const role of ['admin', 'staff', 'teacher']) test('parent-only inquiry opens canonical case without inventing track actions: ' + role, async t => {
  const { root } = await setup(t);
  const load = modules(null);
  const { RegistrationCaseList } = load('src/features/tasks/registration-case-list.tsx');
  const { buildRegistrationCaseListItems, filterRegistrationCaseListItems } = load('src/features/tasks/registration-case-list-model.ts');
  const parent = { ...row(1), ...registrationPatch(1, '합성 과목 미지정 문의'), registrationTracks: [] };
  const items = filterRegistrationCaseListItems(buildRegistrationCaseListItems([parent]), 'inquiry', '', { includeServerSelectedInquiryParents: true });
  const opened = [], unexpected = [];
  const props = { items, viewerId: 'actor-a', viewerRole: role, canDelete: () => true,
    onOpenCase: taskId => opened.push(taskId), onOpen: () => unexpected.push('track-open'), onEdit: () => unexpected.push('edit'),
    onStatusChange: () => unexpected.push('status'), onDelete: () => unexpected.push('delete') };
  await act(async () => root.render(createElement(RegistrationCaseList, props)));
  assert.equal(document.querySelectorAll('[data-registration-case-row]').length, 1);
  for (const row of document.querySelectorAll('[data-registration-case-row]')) {
    assert.equal(row.tabIndex, 0);
    assert.equal(row.querySelector('button'), null, 'even a permissive caller cannot add a parent-only delete/status action');
    for (const event of [new window.MouseEvent('click', { bubbles: true }), ...['Enter', ' '].map(key => new window.KeyboardEvent('keydown', { key, bubbles: true }))]) {
      await act(async () => row.dispatchEvent(event));
    }
  }
  assert.deepEqual(opened, Array(3).fill(id(1)));
  assert.deepEqual(unexpected, []);
  assert.deepEqual(parent.registrationTracks, []);
  assert.equal(document.querySelector('[data-registration-inline-editor]'), null,
    'parent-only inquiries open only the canonical modal, not a second editor')
  await act(async () => root.render(createElement(RegistrationCaseList, { ...props, disabled: true })));
  for (const row of document.querySelectorAll('[data-registration-case-row]')) {
    assert.equal(row.hasAttribute('tabindex'), false);
    await act(async () => row.click());
  }
  assert.equal(opened.length, 3);
  await act(async () => root.render(createElement(RegistrationCaseList, { ...props, onOpenCase: undefined })));
  for (const row of document.querySelectorAll('[data-registration-case-row]')) assert.equal(row.hasAttribute('tabindex'), false, 'no dead keyboard target without a case reader');
});

test('numbered general page retains authorized textbook parent rows and its count', async (t) => {
  const page = await workspace(t);
  const index = page.requests.findIndex((r) => r.name === 'list_ops_task_numbered_page_v1');
  await act(async () => page.finish(index, 1, [{ type: 'textbook', title: '서버가 선택한 교재 업무' }]));
  assert.ok(document.body.textContent.includes('서버가 선택한 교재 업무'));
  assert.ok(document.body.textContent.includes('1건 · 1–1번째'));
});
test('workspace restores nondefault local filters sort and page atomically on detail-return remount and real Back', async (t) => {
  const filters = { taskType: 'general', search: '복원 검색', statuses: [], queue: 'sent', requestedById: id(900), requestedTeam: null, assigneeId: null, assigneeTeam: null, focus: 'none', sort: 'priority' };
  const saved = { version: 1, actorScope: '["actor-a","staff"]', pathname: '/admin/tasks', filters, page: 7, pageSize: 10, scrollY: 420 };
  const page = await workspace(t, { search: '?list=sent&sort=priority&taskPage=7&taskPageType=general', historyState: { __NA: true, tipsOpsTaskList: saved } });
  let requests = page.requests.filter((r) => r.name === 'list_ops_task_numbered_page_v1');
  assert.equal(requests.length, 1); assert.equal(requests[0].args.p_page, 7); assert.deepEqual(requests[0].args.p_filters, filters);
  const stats = page.requests.filter(r => r.name === 'get_ops_task_list_stats_v1');
  assert.deepEqual(stats.map(r => r.args.p_filters), [{ ...filters, sort: 'due' }],
    'a restored screen requests stats exactly once and only for the restored filter scope');
  await act(async () => page.finish(page.requests.indexOf(requests[0]), 61, [{ title: '복원 검색 결과' }]));
  assert.equal(window.history.state.__NA, true);
  const open = [...document.querySelectorAll('button')].find((button) => button.textContent.includes('복원 검색 결과'));
  await act(async () => open.click());
  assert.ok(new URLSearchParams(window.location.search).has('taskId'));
  await page.remount();
  requests = page.requests.filter((r) => r.name === 'list_ops_task_numbered_page_v1');
  assert.equal(requests.length, 2); assert.equal(requests[1].args.p_page, 7); assert.deepEqual(requests[1].args.p_filters, filters);
  await act(async () => page.finish(page.requests.indexOf(requests[1]), 61, [{ title: '복원 검색 결과' }]));
  await act(async () => { const popped = new Promise((resolve) => window.addEventListener('popstate', resolve, { once: true })); window.history.back(); await popped; });
  requests = page.requests.filter((r) => r.name === 'list_ops_task_numbered_page_v1');
  assert.equal(requests.at(-1).args.p_page, 7); assert.deepEqual(requests.at(-1).args.p_filters, filters);
  assert.equal(new URLSearchParams(window.location.search).has('taskId'), false);
  assert.equal(Boolean(document.querySelector('[role="dialog"][data-state="open"]')), false);
  assert.equal(requests.length, 3, 'Back consumes one restore command; own URL writes do not restore again');
});
for (const type of ['withdrawal', 'transfer', 'word_retest']) test(`${type} restored child controls retain server order without a post-load page-one reset`, async (t) => {
  const filters = type === 'word_retest'
    ? { taskType: type, search: '복원', statuses: [], queue: 'assistant', branch: null, period: 'all', dateFrom: null, dateTo: null, teacherId: id(900), classId: id(901), includeClosed: false, tableSortColumn: 'student', tableSortDirection: 'desc' }
    : { taskType: type, search: '복원', statuses: [], view: 'applicant', subject: '영어', teacher: '담당', period: 'all', dateFrom: null, dateTo: null, filterColumn: 'student', sortColumn: 'student', sortDirection: 'desc' };
  const saved = { version: 1, actorScope: '["actor-a","staff"]', pathname: `/admin/${type}`, filters, page: 7, pageSize: 10, scrollY: 0 };
  const page = await workspace(t, { workspace: type, historyState: { tipsOpsTaskList: saved } });
  let requests = page.requests.filter((r) => r.name === listRpc(type));
  assert.equal(requests.length, 1); assert.equal(requests[0].args.p_page, 7); assert.deepEqual(requests[0].args.p_filters, filters);
  await act(async () => page.finish(page.requests.indexOf(requests[0]), 62, [operationPatch(type, 'Z 학생'), operationPatch(type, 'A 학생')]));
  requests = page.requests.filter((r) => r.name === listRpc(type));
  assert.equal(requests.length, 1, 'child mount cannot replace restored controls with defaults');
  assert.ok(document.body.textContent.includes('Z 학생'));
  assert.ok(document.body.textContent.indexOf('Z 학생') < document.body.textContent.indexOf('A 학생'));
});
test('real Back with a different deferred search retains successful rows and count while restoration fails', async (t) => {
  const page = await workspace(t);
  const numbered = () => page.requests.filter((request) => request.name === 'list_ops_task_numbered_page_v1');
  await act(async () => page.finish(page.requests.indexOf(numbered()[0]), 21));
  window.history.pushState(window.history.state, '', '?entry=second');
  const input = document.querySelector('input[placeholder*="검색"]');
  assert.ok(input);
  await act(async () => input[Object.keys(input).find((key) => key.startsWith('__reactProps'))].onChange({ target: { value: '현재검색' } }));
  assert.equal(numbered().at(-1).args.p_filters.search, '현재검색');
  await act(async () => page.finish(page.requests.indexOf(numbered().at(-1)), 1, [{ title: '현재 성공 페이지' }]));
  const before = numbered().length;
  await act(async () => { const popped = new Promise((resolve) => window.addEventListener('popstate', resolve, { once: true })); window.history.back(); await popped; });
  assert.equal(numbered().length, before + 1);
  assert.equal(numbered().at(-1).args.p_filters.search, '');
  assert.ok(document.body.textContent.includes('현재 성공 페이지'));
  assert.ok(document.body.textContent.includes('1건 · 1–1번째'));
  await act(async () => numbered().at(-1).reject(new Error('back offline')));
  assert.ok(document.body.textContent.includes('현재 성공 페이지'));
  assert.ok(document.body.textContent.includes('1건 · 1–1번째'));
});
test('incoming URL-owned controls override an inherited snapshot without blocking restored local controls', async (t) => {
  const filters = { taskType: 'general', search: 'local search', statuses: [], queue: 'sent', requestedById: id(900), requestedTeam: null, assigneeId: null, assigneeTeam: null, focus: 'none', sort: 'priority' };
  const page = await workspace(t, { search: '?list=inbox&sort=due', historyState: { tipsOpsTaskList: { version: 1, actorScope: '["actor-a","staff"]', pathname: '/admin/tasks', filters, page: 7, pageSize: 10, scrollY: 0 } } });
  const requests = page.requests.filter((request) => request.name === 'list_ops_task_numbered_page_v1');
  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0].args.p_filters, { ...filters, queue: 'inbox', sort: 'due' });
  assert.equal(requests[0].args.p_page, 1);
});
test('same-id role transition from page 11 does not restore prior-role page or late stats/catalog/detail', async (t) => {
  const page = await workspace(t, { deferTables: true, search: '?taskPage=11&taskPageType=general' });
  const oldPage = page.requests.find((r) => r.name === 'list_ops_task_numbered_page_v1');
  assert.equal(oldPage.args.p_page, 11);
  await act(async () => page.finish(page.requests.indexOf(oldPage), 101, [{ title: 'STAFF OLD', requestedById: id(900), requestedByLabel: 'Staff requester' }]));
  const oldStats = page.requests.find((r) => r.name === 'get_ops_task_list_stats_v1');
  const oldCatalog = page.load('src/features/tasks/ops-task-service.ts').loadOpsTaskWorkspaceOptionData({ taskType: 'general', viewerId: 'actor-a' });
  const oldTables = [...page.tableRequests];
  const open = [...document.querySelectorAll('button')].find((button) => button.textContent.includes('STAFF OLD'));
  assert.ok(open); await act(async () => open.click());
  assert.ok(document.querySelector('[role="dialog"]'));
  const oldDetail = page.tableRequests.find((r) => r.table === 'ops_tasks');
  assert.ok(oldDetail);
  await page.render({ viewerRole: 'teacher' });
  assert.equal(document.body.textContent.includes('STAFF OLD'), false);
  assert.equal(Boolean(document.querySelector('[role="dialog"][data-state="open"]')), false, document.querySelector('[role="dialog"]')?.textContent.slice(0, 240));
  const newPage = page.requests.filter((r) => r.name === 'list_ops_task_numbered_page_v1').at(-1);
  assert.equal(newPage.args.p_page, 1, 'new actor role cannot inherit page11');
  const newStats = page.requests.filter((r) => r.name === 'get_ops_task_list_stats_v1');
  assert.equal(newStats.length, 2, 'new role must not share old-role in-flight stats');
  await act(async () => {
    newStats[1].resolve({ error: null, data: { total: 777, byView: { inbox: 7 }, facets: { requestedBy: [{ value: id(900), label: 'Teacher facet', count: 1 }] } } });
    page.finish(page.requests.indexOf(newPage), 1, [{ title: 'TEACHER NEW' }]);
    oldStats.resolve({ error: null, data: { total: 999, byView: { inbox: 999 }, facets: { requestedBy: [{ value: id(900), label: 'OLD FACET', count: 999 }] } } });
    oldTables.forEach((r) => r.resolve({ error: null, data: r.table === 'profiles' ? [{ id: id(900), name: 'OLD CATALOG', role: 'staff' }] : [] }));
    oldDetail.resolve({ error: null, data: { id: id(101), type: 'general', title: 'LATE DETAIL' } });
    await oldCatalog;
  });
  assert.ok(document.body.textContent.includes('TEACHER NEW'));
  assert.ok(document.body.textContent.includes('1건 · 1–1번째'), 'pager ignores supplemental 777 total');
  assert.equal(/OLD FACET|OLD CATALOG|LATE DETAIL/.test(document.body.textContent), false);
  assert.equal(Boolean(document.querySelector('[role="dialog"][data-state="open"]')), false);
});
test('initial unresolved login preserves an incoming nonregistration deep link and loads outside-page detail without adding rows', async (t) => {
  const page = await workspace(t, { loading: true, viewerRole: '', search: `?taskId=${id(999)}` });
  assert.equal(page.requests.length, 0);
  await page.render({ loading: false, viewerRole: 'staff' });
  assert.equal(new URLSearchParams(window.location.search).get('taskId'), id(999));
  const request = page.requests.find((r) => r.name === 'list_ops_task_numbered_page_v1');
  await act(async () => page.finish(page.requests.indexOf(request), 1, [{ title: '목록 행' }]));
  const detail = page.tableRequests.find((r) => r.table === 'ops_tasks');
  assert.ok(detail); assert.ok(detail.filters.some((f) => f[0] === 'eq' && f[1] === 'id' && f[2] === id(999)));
  await act(async () => detail.resolve({ error: null, data: { id: id(999), title: '독립 상세', type: 'general', status: 'requested', priority: 'normal' } }));
  assert.ok(document.querySelector('[role="dialog"]')?.textContent.includes('독립 상세'));
  assert.equal(document.querySelector('[data-testid="todo-table-task-list"]')?.textContent.includes('독립 상세'), false);
  assert.ok(document.body.textContent.includes('1건 · 1–1번째'));
});
test('general detail read recovery reports a failed exact read without exposing an empty composer', async (t) => {
  const page = await workspace(t, { tableData: {
    ops_task_comments: [{ id: id(801), task_id: id(1), author_id: null, body: 'EXISTING SYNTHETIC COMMENT', created_at: '2026-08-31T00:00:00Z' }],
  } });
  const list = page.requests.findIndex(request => request.name === 'list_ops_task_numbered_page_v1');
  await act(async () => page.finish(list, 1, [{ title: 'SUMMARY WITH UNREAD COMMENTS' }]));
  const rpcStarts = page.requests.length;
  await act(async () => [...document.querySelectorAll('button')].find(button => button.textContent.includes('SUMMARY WITH UNREAD COMMENTS')).click());
  const detail = page.tableRequests.find(request => request.table === 'ops_tasks');
  assert.ok(detail);
  await act(async () => detail.resolve({ data: null, error: { code: 'SYNTHETIC_OFFLINE', message: 'SYNTHETIC INTERNAL ERROR' } }));
  const dialog = document.querySelector('[role="dialog"]');
  const observation = {
    summaryRetained: dialog.textContent.includes('SUMMARY WITH UNREAD COMMENTS'),
    errorPresented: Boolean(dialog.querySelector('[role="alert"]')),
    retryAvailable: [...dialog.querySelectorAll('button')].some(button => button.textContent.trim() === '다시 불러오기'),
    incompleteComposerPresented: Boolean(dialog.querySelector('textarea[placeholder="댓글"]')),
    newRpcStarts: page.requests.length - rpcStarts,
  };
  t.diagnostic(JSON.stringify({ metric: 'general-detail-failed-exact-read', ...observation }));
  assert.deepEqual(observation, { summaryRetained: true, errorPresented: true, retryAvailable: true, incompleteComposerPresented: false, newRpcStarts: 0 });
  assert.equal(dialog.textContent.includes('SYNTHETIC INTERNAL ERROR'), false);
});

test('general detail read recovery retries a comment read failure once without rewriting history or the list', async (t) => {
  let commentReads = 0;
  const page = await workspace(t, { tableResponse: table => table === 'ops_task_comments'
    ? ++commentReads === 1
      ? { data: null, error: { message: 'SYNTHETIC PRIVATE COMMENT ERROR' } }
      : { data: [{ id: id(801), task_id: id(1), author_id: null, body: 'RECOVERED EXISTING COMMENT', created_at: '2026-08-31T00:00:00Z' }], error: null }
    : undefined });
  const list = page.requests.findIndex(request => request.name === 'list_ops_task_numbered_page_v1');
  await act(async () => page.finish(list, 1, [{ title: 'RETRY SUMMARY' }]));
  const rpcStarts = page.requests.length;
  await act(async () => [...document.querySelectorAll('button')].find(button => button.textContent.includes('RETRY SUMMARY')).click());
  const dialog = () => document.querySelector('[role="dialog"]');
  assert.ok(dialog().querySelector('[role="status"]'));
  assert.equal(dialog().querySelector('textarea[placeholder="댓글"]'), null);
  const exact = { id: id(1), title: 'FULL RETRY DETAIL', type: 'general', status: 'requested', priority: 'normal' };
  await act(async () => page.tableRequests.find(request => request.table === 'ops_tasks').resolve({ data: exact, error: null }));
  assert.ok(dialog().querySelector('[role="alert"]'));
  assert.equal(dialog().textContent.includes('FULL RETRY DETAIL'), false, 'partial reads never become accepted detail');
  assert.equal(dialog().textContent.includes('SYNTHETIC PRIVATE COMMENT ERROR'), false);
  const url = window.location.href, historyLength = window.history.length;
  const retry = [...dialog().querySelectorAll('button')].find(button => button.textContent.trim() === '다시 불러오기');
  await act(async () => { retry.click(); retry.click(); });
  const attempts = page.tableRequests.filter(request => request.table === 'ops_tasks');
  assert.equal(attempts.length, 2, 'same-tick retry clicks start only one new read');
  assert.ok(attempts[1].filters.some(filter => filter[0] === 'eq' && filter[1] === 'id' && filter[2] === id(1)));
  assert.ok(dialog().querySelector('[role="status"]'));
  await act(async () => attempts[1].resolve({ data: exact, error: null }));
  assert.ok(dialog().textContent.includes('FULL RETRY DETAIL'));
  assert.ok(dialog().textContent.includes('RECOVERED EXISTING COMMENT'));
  assert.ok(dialog().querySelector('textarea[placeholder="댓글"]'));
  assert.equal(dialog().querySelector('[role="alert"]'), null);
  assert.equal(window.location.href, url);
  assert.equal(window.history.length, historyLength);
  assert.equal(page.requests.length, rpcStarts);
  assert.ok(document.getElementById('root').textContent.includes('RETRY SUMMARY'));
  assert.equal(document.getElementById('root').textContent.includes('FULL RETRY DETAIL'), false);
  assert.equal(page.tableRequests.some(request => request.filters.some(([method]) => ['insert', 'update', 'upsert', 'delete'].includes(method))), false);
});

function exposeSyntheticDetailLayout(t) {
  // JSDOM has no layout; the real shared Dialog excludes invisible openers.
  window.HTMLElement.prototype.getClientRects = function () {
    return this.hidden || this.style.display === 'none' ? [] : [{ width: 32, height: 32 }];
  };
  // ReactDOM is imported before JSDOM exists in this file and selects its legacy
  // input listener path. Preserve those listeners through standard DOM APIs.
  window.HTMLElement.prototype.attachEvent = function (name, listener) { this.addEventListener(name.replace(/^on/, ''), listener); };
  window.HTMLElement.prototype.detachEvent = function (name, listener) { this.removeEventListener(name.replace(/^on/, ''), listener); };
  const errors = [];
  window.addEventListener('error', event => errors.push(event.error));
  t.after(() => assert.deepEqual(errors, [], 'focus lifecycle has no unhandled DOM exceptions'));
}
const settleDetailFocus = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 25)); });
async function closeGeneralDetailForFocus(method) {
  await act(async () => {
    if (method === 'Escape') document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    else document.querySelector('[role="dialog"] button[aria-label="닫기"]').click();
  });
  await settleDetailFocus();
  assert.equal(document.querySelector('[role="dialog"]'), null);
}

for (const method of ['Escape', 'close button']) test(`general detail focus returns to the opener after failed-read retry and ${method}`, async t => {
  const page = await workspace(t);
  exposeSyntheticDetailLayout(t);
  const list = page.requests.findIndex(request => request.name === 'list_ops_task_numbered_page_v1');
  await act(async () => page.finish(list, 1, [{ title: 'FOCUS RETRY SUMMARY' }]));
  const opener = document.querySelector('button[aria-label="FOCUS RETRY SUMMARY 상세 보기"]');
  await act(async () => { opener.focus(); opener.click(); });
  await settleDetailFocus();
  assert.ok(document.querySelector('[role="dialog"]').contains(document.activeElement));
  const first = page.tableRequests.find(request => request.table === 'ops_tasks');
  await act(async () => first.resolve({ data: null, error: { code: 'SYNTHETIC_OFFLINE' } }));
  assert.ok(document.querySelector('[role="dialog"] [role="alert"]'));
  const retry = [...document.querySelectorAll('[role="dialog"] button')].find(button => button.textContent.trim() === '다시 불러오기');
  await act(async () => { retry.focus(); retry.click(); });
  const second = page.tableRequests.filter(request => request.table === 'ops_tasks').at(-1);
  assert.notEqual(first, second);
  await act(async () => second.resolve({ data: { id: id(1), title: 'FOCUS RECOVERED FULL DETAIL', type: 'general', status: 'requested', priority: 'normal' }, error: null }));
  assert.ok(document.querySelector('[role="dialog"]').textContent.includes('FOCUS RECOVERED FULL DETAIL'));
  await closeGeneralDetailForFocus(method);
  assert.ok(document.activeElement === opener, 'recovered general detail restores its actual list opener');
  assert.equal(new URLSearchParams(window.location.search).has('taskId'), false);
  assert.equal(page.tableRequests.filter(request => request.table === 'ops_tasks').length, 2);
});

test('general detail focus returns to the opener when closing a pending exact read', async t => {
  const page = await workspace(t);
  exposeSyntheticDetailLayout(t);
  const list = page.requests.findIndex(request => request.name === 'list_ops_task_numbered_page_v1');
  await act(async () => page.finish(list, 1, [{ title: 'PENDING FOCUS SUMMARY' }]));
  const opener = document.querySelector('button[aria-label="PENDING FOCUS SUMMARY 상세 보기"]');
  await act(async () => { opener.focus(); opener.click(); });
  await settleDetailFocus();
  assert.ok(document.querySelector('[role="dialog"] [role="status"]'));
  await closeGeneralDetailForFocus('close button');
  assert.ok(document.activeElement === opener, 'pending read does not lose the opener on close');
});

for (const directLink of [false, true]) test(`general detail focus uses search when ${directLink ? 'opened by a direct link' : 'its opener becomes unavailable'}`, async t => {
  const page = await workspace(t, { search: directLink ? `?taskId=${id(1)}` : '' });
  exposeSyntheticDetailLayout(t);
  const list = page.requests.findIndex(request => request.name === 'list_ops_task_numbered_page_v1');
  await act(async () => page.finish(list, 1, [{ title: 'FALLBACK FOCUS SUMMARY' }]));
  if (!directLink) {
    const opener = document.querySelector('button[aria-label="FALLBACK FOCUS SUMMARY 상세 보기"]');
    await act(async () => { opener.focus(); opener.click(); });
    await settleDetailFocus();
    opener.hidden = true;
  } else await settleDetailFocus();
  const search = document.querySelector('input[placeholder*="검색"]');
  assert.ok(search);
  await closeGeneralDetailForFocus('Escape');
  assert.ok(document.activeElement === search, 'same-route general detail falls back to the existing search input');
});

test('general detail read recovery routes an on-page URL summary through one exact read and reports missing detail', async (t) => {
  const page = await workspace(t, { search: `?taskId=${id(1)}` });
  const list = page.requests.findIndex(request => request.name === 'list_ops_task_numbered_page_v1');
  await act(async () => page.finish(list, 1, [{ title: 'URL SUMMARY' }]));
  const attempts = page.tableRequests.filter(request => request.table === 'ops_tasks');
  assert.equal(attempts.length, 1);
  const dialog = document.querySelector('[role="dialog"]');
  assert.ok(dialog.querySelector('[role="status"]'));
  assert.equal(dialog.querySelector('textarea[placeholder="댓글"]'), null);
  await act(async () => attempts[0].resolve({ data: null, error: { code: 'PGRST116' } }));
  assert.ok(dialog.querySelector('[role="alert"]'));
  assert.ok([...dialog.querySelectorAll('button')].some(button => button.textContent.trim() === '다시 불러오기'));
  assert.equal(new URLSearchParams(window.location.search).get('taskId'), id(1));
  assert.equal(page.tableRequests.filter(request => request.table === 'ops_tasks').length, 1, 'failed reads do not automatically retry');
});

for (const [target, outcome] of [['same', 'success'], ['other', 'failure']]) {
  test(`general detail read recovery ignores an old ${outcome} after reopening ${target} detail`, async (t) => {
    const page = await workspace(t);
    const list = page.requests.findIndex(request => request.name === 'list_ops_task_numbered_page_v1');
    await act(async () => page.finish(list, 2, [{ title: 'OWNER A' }, { title: 'OWNER B' }]));
    const open = title => act(async () => [...document.querySelectorAll('button')].find(button => button.textContent.trim() === title).click());
    await open('OWNER A');
    const old = page.tableRequests.find(request => request.table === 'ops_tasks');
    const close = document.querySelector('[role="dialog"] button[aria-label="닫기"]');
    assert.ok(close);
    await act(async () => close.click());
    await open(target === 'same' ? 'OWNER A' : 'OWNER B');
    const current = page.tableRequests.filter(request => request.table === 'ops_tasks').at(-1);
    assert.notEqual(current, old);
    if (outcome === 'success') await act(async () => old.resolve({ data: { id: id(1), title: 'STALE FULL DETAIL', type: 'general', status: 'requested', priority: 'normal' }, error: null }));
    else await act(async () => old.reject(new Error('STALE PRIVATE ERROR')));
    const dialog = document.querySelector('[role="dialog"]');
    assert.ok(dialog.querySelector('[role="status"]'));
    assert.equal(dialog.querySelector('[role="alert"]'), null);
    assert.equal(dialog.querySelector('textarea[placeholder="댓글"]'), null);
    assert.equal(/STALE FULL DETAIL|STALE PRIVATE ERROR/.test(dialog.textContent), false);
    const targetId = target === 'same' ? id(1) : id(2);
    await act(async () => current.resolve({ data: { id: targetId, title: 'CURRENT FULL DETAIL', type: 'general', status: 'requested', priority: 'normal' }, error: null }));
    assert.ok(dialog.textContent.includes('CURRENT FULL DETAIL'));
    assert.ok(dialog.querySelector('textarea[placeholder="댓글"]'));
    assert.equal(new URLSearchParams(window.location.search).get('taskId'), targetId);
  });
}

test('general detail read recovery does not restore a removed detail URL after its read finishes', async (t) => {
  const page = await workspace(t);
  const list = page.requests.findIndex(request => request.name === 'list_ops_task_numbered_page_v1');
  await act(async () => page.finish(list, 1, [{ title: 'LEAVING DETAIL' }]));
  await act(async () => [...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'LEAVING DETAIL').click());
  const detail = page.tableRequests.find(request => request.table === 'ops_tasks');
  await act(async () => window.history.replaceState(null, '', '/admin/tasks'));
  await page.render();
  await act(async () => detail.resolve({ data: { id: id(1), title: 'LATE LEFT DETAIL', type: 'general', status: 'requested', priority: 'normal' }, error: null }));
  assert.equal(document.querySelector('[role="dialog"]'), null);
  assert.equal(new URLSearchParams(window.location.search).has('taskId'), false);
  await act(async () => [...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'LEAVING DETAIL').click());
  const attempts = page.tableRequests.filter(request => request.table === 'ops_tasks');
  assert.equal(attempts.length, 2, 'reopening after Back owns a new read instead of a settled stale lock');
  await act(async () => attempts[1].resolve({ data: { id: id(1), title: 'REOPENED FULL DETAIL', type: 'general', status: 'requested', priority: 'normal' }, error: null }));
  assert.ok(document.querySelector('[role="dialog"]').textContent.includes('REOPENED FULL DETAIL'));
});

test('general detail read recovery starts a new read after an unresolved off-page detour', async (t) => {
  const page = await workspace(t);
  const list = page.requests.findIndex(request => request.name === 'list_ops_task_numbered_page_v1');
  await act(async () => page.finish(list, 1, [{ title: 'DETOUR SUMMARY' }]));
  const open = () => act(async () => [...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'DETOUR SUMMARY').click());
  await open();
  const abandoned = page.tableRequests.find(request => request.table === 'ops_tasks');
  await act(async () => window.history.replaceState(null, '', `/admin/tasks?taskId=${id(999)}`));
  await page.render();
  const offPage = page.tableRequests.filter(request => request.table === 'ops_tasks').at(-1);
  assert.notEqual(offPage, abandoned);
  await act(async () => abandoned.resolve({ data: { id: id(1), title: 'ABANDONED FULL DETAIL', type: 'general', status: 'requested', priority: 'normal' }, error: null }));
  await open();
  const attempts = page.tableRequests.filter(request => request.table === 'ops_tasks');
  assert.equal(attempts.length, 3, 'an unresolved detour cannot retain the abandoned same-ID lock');
  await act(async () => offPage.resolve({ data: { id: id(999), title: 'STALE DETOUR DETAIL', type: 'general', status: 'requested', priority: 'normal' }, error: null }));
  await act(async () => attempts[2].resolve({ data: { id: id(1), title: 'RESTORED CURRENT DETAIL', type: 'general', status: 'requested', priority: 'normal' }, error: null }));
  assert.ok(document.querySelector('[role="dialog"]').textContent.includes('RESTORED CURRENT DETAIL'));
});

test('general detail read recovery ignores a prior off-page general result while another read is pending', async (t) => {
  const page = await workspace(t, { search: `?taskId=${id(999)}` });
  const list = page.requests.findIndex(request => request.name === 'list_ops_task_numbered_page_v1');
  await act(async () => page.finish(list, 1, [{ title: 'CURRENT SUMMARY TARGET' }]));
  const previous = page.tableRequests.find(request => request.table === 'ops_tasks');
  await act(async () => [...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'CURRENT SUMMARY TARGET').click());
  const current = page.tableRequests.filter(request => request.table === 'ops_tasks').at(-1);
  assert.notEqual(current, previous);
  await act(async () => previous.resolve({ data: { id: id(999), title: 'STALE OFF-PAGE FULL DETAIL', type: 'general', status: 'requested', priority: 'normal' }, error: null }));
  const dialog = document.querySelector('[role="dialog"]');
  assert.ok(dialog.textContent.includes('CURRENT SUMMARY TARGET'));
  assert.equal(dialog.textContent.includes('STALE OFF-PAGE FULL DETAIL'), false);
  assert.ok(dialog.querySelector('[role="status"]'));
  await act(async () => current.resolve({ data: { id: id(1), title: 'ACCEPTED CURRENT DETAIL', type: 'general', status: 'requested', priority: 'normal' }, error: null }));
  assert.ok(dialog.textContent.includes('ACCEPTED CURRENT DETAIL'));
  assert.ok(dialog.querySelector('textarea[placeholder="댓글"]'));
});

for (const taskType of ['general', 'textbook']) test(`on-page exact ${taskType} detail owns its full payload while numbered summary rows stay unchanged`, async (t) => {
  const page = await workspace(t, { tableData: {
    ops_task_comments: [{ id: id(801), task_id: id(1), author_id: 'actor-a', body: 'DETAIL ONLY COMMENT', created_at: '2026-08-31T00:00:00Z' }],
    ops_task_attachments: [{ id: id(803), task_id: id(1), file_name: 'DETAIL ONLY FILE', file_kind: 'link', drive_file_id: '', drive_link: 'https://example.invalid/detail-file', uploaded_by: 'actor-a', uploaded_at: '2026-08-31T00:00:00Z' }],
    ops_task_events: [1, 2].map((n) => ({ id: id(803 + n), task_id: id(1), actor_id: 'actor-a', event_type: 'status_changed', field_name: 'status', before_value: 'requested', after_value: 'confirmed', created_at: '2026-08-31T00:00:00Z' })),
  } });
  const numbered = () => page.requests.filter((request) => request.name === 'list_ops_task_numbered_page_v1');
  await act(async () => page.finish(page.requests.indexOf(numbered()[0]), 2, [{ type: taskType, title: 'LIST SUMMARY', memo: 'LIST MEMO' }, { title: 'SECOND ROW' }]));
  const open = [...document.querySelectorAll('button')].find((button) => button.textContent.includes('LIST SUMMARY'));
  await act(async () => open.click());
  const detail = page.tableRequests.find((request) => request.table === 'ops_tasks');
  await act(async () => detail.resolve({ error: null, data: { id: id(1), title: 'FULL DETAIL', memo: 'FULL DETAIL MEMO', type: taskType, status: 'requested', priority: 'normal' } }));
  const dialog = document.querySelector('[role="dialog"]');
  assert.ok(dialog.textContent.includes('FULL DETAIL'));
  assert.ok(dialog.textContent.includes('FULL DETAIL MEMO'));
  assert.ok(dialog.textContent.includes('DETAIL ONLY COMMENT'));
  if (taskType === 'textbook') {
    assert.equal(dialog.querySelector('a[href="https://example.invalid/detail-file"]')?.textContent, 'DETAIL ONLY FILE');
    assert.ok(dialog.textContent.includes('이력 2'));
  }
  const table = document.getElementById('root');
  assert.ok(table.textContent.includes('LIST SUMMARY')); assert.equal(table.textContent.includes('FULL DETAIL'), false);
  assert.ok(table.textContent.indexOf('LIST SUMMARY') < table.textContent.indexOf('SECOND ROW'));
  assert.ok(document.body.textContent.includes('2건 · 1–2번째'));
  const input = dialog.querySelector('textarea[placeholder="댓글"]');
  await act(async () => input[Object.keys(input).find((key) => key.startsWith('__reactProps'))].onChange({ target: { value: 'NEW COMMENT' } }));
  await act(async () => [...dialog.querySelectorAll('button')].find((button) => button.textContent === '댓글 추가').click());
  const mutationDetail = page.tableRequests.filter((request) => request.table === 'ops_tasks').at(-1);
  assert.notEqual(mutationDetail, detail);
  await act(async () => mutationDetail.resolve({ error: null, data: { id: id(1), title: 'FULL DETAIL', memo: 'FULL DETAIL MEMO', type: taskType, status: 'requested', priority: 'normal' } }));
  // The real producer hashes its idempotency request before issuing the RPC.
  for (let attempt = 0; attempt < 20 && !page.requests.some((request) => request.name === 'add_ops_task_comment_v2'); attempt++) await act(async () => new Promise((resolve) => setTimeout(resolve, 5)));
  const mutation = page.requests.find((request) => request.name === 'add_ops_task_comment_v2');
  assert.ok(mutation);
  await act(async () => mutation.resolve({ error: null, data: { sourceId: id(802), sourceEventIds: [], comment: { id: id(802), task_id: id(1), author_id: 'actor-a', body: 'NEW COMMENT', created_at: '2026-08-31T00:01:00Z' } } }));
  assert.equal(numbered().length, 2);
  await act(async () => page.finish(page.requests.indexOf(numbered()[1]), 2, [{ title: 'REFRESHED LIST SUMMARY' }, { title: 'SECOND ROW' }]));
  assert.ok(dialog.textContent.includes('NEW COMMENT'));
  assert.ok(dialog.textContent.includes('DETAIL ONLY COMMENT'));
  assert.ok(dialog.textContent.includes('FULL DETAIL MEMO'));
  assert.ok(document.getElementById('root').textContent.includes('REFRESHED LIST SUMMARY'));
});
for (const statsOutcome of ['pending', 'unavailable']) test(`ordinary catalogs become visible with optional stats ${statsOutcome}`, async (t) => {
  const page = await workspace(t, { workspace: 'word_retest', deferTables: true });
  const request = page.requests.find((r) => r.name === 'list_ops_task_numbered_page_v1');
  await act(async () => page.finish(page.requests.indexOf(request), 1, [operationPatch('word_retest')]));
  if (statsOutcome === 'unavailable') await act(async () => page.requests.find((r) => r.name === 'get_ops_task_list_stats_v1').reject(new Error('stats unavailable')));
  assert.equal(page.tableRequests.length, 0, 'catalog remains lazy until Add');
  const add = [...document.querySelectorAll('button')].find((button) => button.textContent.includes('추가') && !button.getAttribute('aria-label'));
  assert.ok(add);
  await act(async () => add.click());
  await act(async () => {
    for (const pending of page.tableRequests) pending.resolve({ error: null, data: pending.table === 'teacher_catalogs'
      ? [{ id: id(800), name: 'CATALOG TEACHER', subjects: ['영어'], is_visible: true, sort_order: 1, profile_id: id(801), account_email: 'teacher@example.invalid' }]
      : pending.table === 'profiles' ? [{ id: id(801), name: 'CATALOG TEACHER', role: 'teacher', email: 'teacher@example.invalid', login_id: 'catalog-teacher' }] : [] });
  });
  const dialog = document.querySelector('[role="dialog"]');
  assert.ok(dialog);
  const selector = [...dialog.querySelectorAll('button[aria-labelledby]')].find((button) => document.getElementById(button.getAttribute('aria-labelledby'))?.textContent === '담당선생님');
  assert.ok(selector);
  await act(async () => selector.click());
  assert.ok(document.body.textContent.includes('CATALOG TEACHER'), `${selector.outerHTML}\n${document.body.textContent.slice(-800)}`);
  assert.equal(page.requests.filter((r) => r.name === 'list_ops_task_numbered_page_v1').length, 1);
});

test('registration linked catalogs render independently while optional stats remain pending', async (t) => {
  const page = await workspace(t, { workspace: 'registration', search: '?flow=waiting_current_class', deferTables: true, pendingRpcNames: ['registration_subject_tracks_runtime_version'] });
  t.after(async () => act(async () => { for (const request of page.requests.filter((r) => r.name === 'registration_subject_tracks_runtime_version')) request.resolve({ error: null, data: 1 }); }));
  const request = page.requests.find((r) => r.name === 'list_ops_task_numbered_page_v2');
  const patch = registrationPatch(1);
  patch.registrationTracks = patch.registrationTracks.map((track) => ({ ...track, status: 'waiting', workflowStatus: 'waiting_current_class', waitingKind: 'current_class', waitingDetailKind: 'current_class', waitingDetailClassId: id(800) }));
  await act(async () => page.finish(page.requests.indexOf(request), 1, [patch]));
  assert.ok(document.body.textContent.includes('수업 확인 중…'), document.body.textContent);
  assert.doesNotMatch(document.body.textContent, /수업 정보 확인 필요/, 'loading is distinct from a missing label');
  assert.deepEqual(page.tableRequests.map(q=>q.table), ['classes']);
  assert.deepEqual(page.tableRequests[0].filters.find(([key])=>key==='in'), ['in','id',[id(800)]]);
  assert.equal(document.body.textContent.includes(id(800)), false, 'waiting rows must not display the internal class ID while the catalog loads');
  await act(async () => {
    for (const pending of page.tableRequests) pending.resolve({ error: null, data: pending.table === 'classes'
      ? [{ id: id(800), name: 'INDEPENDENT CLASS', subject: '영어', grade: '중1', teacher: '담당', room: '101', textbook_ids: [], status: 'active' }] : [] });
  });
  assert.ok(document.body.textContent.includes('INDEPENDENT CLASS'));
  assert.equal(document.body.textContent.includes(id(800)), false);
  assert.ok(document.body.textContent.includes('1건 · 1–1번째'));
});
test('late rejected old-actor exact detail cannot erase a new actor detail URL', async (t) => {
  const page = await workspace(t, { search: `?taskId=${id(999)}` });
  const oldPage = page.requests.find((r) => r.name === 'list_ops_task_numbered_page_v1');
  await act(async () => page.finish(page.requests.indexOf(oldPage), 1));
  const oldDetail = page.tableRequests.find((r) => r.table === 'ops_tasks');
  await page.render({ viewerRole: 'teacher' });
  const nextPage = page.requests.filter((r) => r.name === 'list_ops_task_numbered_page_v1').at(-1);
  await act(async () => page.finish(page.requests.indexOf(nextPage), 1, [{ title: '새 역할 상세 대상' }]));
  const open = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('새 역할 상세 대상'));
  await act(async () => open.click());
  const currentUrl = window.location.href;
  await act(async () => oldDetail.reject(new Error('late old-role rejection')));
  assert.equal(window.location.href, currentUrl);
});
test('generic incoming taskId identifies a registration task and delegates to the real registration case reader', async (t) => {
  const page = await workspace(t, { search: `?taskId=${id(999)}` });
  const request = page.requests.find((r) => r.name === 'list_ops_task_numbered_page_v1');
  await act(async () => page.finish(page.requests.indexOf(request), 1));
  const exact = page.tableRequests.find((r) => r.table === 'ops_tasks');
  await act(async () => exact.resolve({ error: null, data: { id: id(999), title: '등록 상세', type: 'registration', status: 'requested', priority: 'normal' } }));
  assert.equal(page.tableRequests.filter((r) => r.table === 'ops_tasks').length, 2);
  assert.ok(page.tableRequests.some((r) => r.table === 'ops_registration_subject_tracks' && r.filters.some((f) => f[0] === 'eq' && f[1] === 'task_id' && f[2] === id(999))));
  assert.equal(new URLSearchParams(window.location.search).get('taskId'), id(999));
  assert.equal(document.querySelector('[data-testid="todo-table-task-list"]')?.textContent.includes('등록 상세'), false);
});
test('word-retest drafts survive numbered replacement while selection and bulk targets stay on the displayed page', async (t) => {
  const page = await workspace(t, { workspace: 'word_retest' });
  const requests = () => page.requests.filter((r) => r.name === 'list_ops_task_numbered_page_v1');
  const finish = async (patches) => { const request = requests().at(-1); await act(async () => page.finish(page.requests.indexOf(request), 12, patches)); };
  const first = Array.from({ length: 10 }, (_, i) => operationPatch('word_retest', `학생${i + 1}`));
  await finish(first);
  const select = document.querySelector('[role=checkbox][aria-label="학생1 단어 재시험 선택"]');
  await act(async () => select.click()); assert.ok(document.body.textContent.includes('1건 선택'));
  const score = document.querySelector('input[aria-label="학생1 1차 점수"]');
  assert.ok(score); assert.equal(score.disabled, false);
  await act(async () => {
    const props = score[Object.keys(score).find((key) => key.startsWith('__reactProps'))];
    props.onChange({ target: { value: '27' } });
  });
  await act(async () => document.querySelector('button[aria-label="2 페이지"]').click());
  await finish([operationPatch('word_retest', '학생11'), operationPatch('word_retest', '학생12')]);
  assert.equal(document.body.textContent.includes('1건 선택'), false, JSON.stringify({pages: requests().map(r=>r.args.p_page), text:document.body.textContent.slice(-1200), url:window.location.href}));
  await act(async () => document.querySelector('[role=checkbox][aria-label="보이는 단어 재시험 전체 선택"]').click());
  assert.ok(document.body.textContent.includes('2건 선택'));
  await act(async () => document.querySelector('button[aria-label="1 페이지"]').click()); await finish(first);
  assert.equal(document.body.textContent.includes('2건 선택'), false);
  assert.equal(document.querySelector('input[aria-label="학생1 1차 점수"]').value, '27');
  await page.render({ viewerRole: 'teacher' });
  assert.equal(Boolean(document.querySelector('input[aria-label="학생1 1차 점수"]')), false);
  await page.render({ viewerRole: 'staff' }); await finish(first);
  assert.equal(document.querySelector('input[aria-label="학생1 1차 점수"]').value, '', 'role session cannot inherit score drafts');
});
function wordFilterRows() {
  return ['A', 'B'].map((letter, index) => {
    const patch = operationPatch('word_retest', `합성학생${letter}`);
    return { ...row(index + 1, patch), classId: id(700 + index), className: `합성수업${letter}`,
      inlineState: { ...patch.inlineState, teacherId: id(600 + index), teacherName: `합성담당${letter}`, className: `합성수업${letter}`, testAt: '2099-01-01T00:00:00Z' },
      displayValues: { ...patch.displayValues, teacher: `합성담당${letter}`, class: `합성수업${letter}`, student: `합성학생${letter}` } };
  });
}
async function wordDetailFocusWorkspace(t, { viewerRole = 'staff', directLink = false, settleExactRead = true } = {}) {
  const rows = wordFilterRows().map((item, index) => ({ ...item, id: id(index + 11), status: 'done',
    completedAt: '2099-01-02T00:00:00Z', inlineState: { ...item.inlineState, retestStatus: 'done' } }));
  const filters = { taskType: 'word_retest', search: '합성', statuses: [], queue: viewerRole === 'teacher' ? 'teacher' : 'assistant', branch: null,
    period: 'all', dateFrom: null, dateTo: null, teacherId: null, classId: null, includeClosed: true,
    tableSortColumn: 'student', tableSortDirection: 'desc' };
  const saved = { version: 1, actorScope: JSON.stringify(['actor-a', viewerRole]), pathname: '/admin/word_retest',
    filters, page: 2, pageSize: 10, scrollY: 420 };
  const search = new URLSearchParams({ role: filters.queue });
  if (directLink) search.set('taskId', rows[0].id);
  const page = await workspace(t, { workspace: 'word_retest', viewerRole, search: `?${search}`,
    historyState: { tipsOpsTaskList: saved }, tableResponse: table => table === 'ops_word_retests'
      ? { data: { task_id: rows[0].id, student_name: rows[0].studentName, class_name: rows[0].className,
        teacher_catalog_id: rows[0].inlineState.teacherId, teacher_name: rows[0].inlineState.teacherName,
        textbook_name: '합성 교재', unit: '1', retest_status: 'done', total_question_count: 30,
        cutoff_question_count: 25, first_score: 28 }, error: null } : undefined });
  exposeSyntheticDetailLayout(t);
  if (!settleExactRead) {
    // Statistics can arrive before the numbered rows in the real workspace.
    await act(async () => {
      const stats = page.requests.filter(request => request.name === 'get_ops_task_list_stats_v1' && !request.signal?.aborted).at(-1);
      assert.ok(stats, 'current statistics request exists after list-scope restoration');
      stats.wordFocusSettled = true;
      stats.resolve({ error: null, data: { total: 12, byStatus: { done: 12 }, byView: {}, metrics: {}, facets: {} } });
    });
    assert.equal(page.tableRequests.filter(request => request.table === 'ops_tasks').length, 1, 'direct link starts its off-page read before the numbered rows arrive');
  }
  const acceptReads = async () => act(async () => {
    for (const request of page.requests.filter(request => !request.wordFocusSettled)) {
      request.wordFocusSettled = true;
      assert.ok(['list_ops_task_numbered_page_v1', 'get_ops_task_list_stats_v1'].includes(request.name), 'detail round trip uses read RPCs only');
      if (request.name === 'list_ops_task_numbered_page_v1') {
        assert.equal(request.args.p_page, 2, 'detail round trip preserves the non-first page');
        assert.deepEqual(request.args.p_filters, filters, 'detail round trip preserves accepted search, period, role queue and sort');
        request.resolve({ error: null, data: { rows, page: 2, pageSize: 10, totalCount: 12 } });
      } else request.resolve({ error: null, data: { total: 12, byStatus: { done: 12 }, byView: { assistant: 0, teacher: 0, completed: 12 }, metrics: {}, facets: {} } });
    }
  });
  await acceptReads();
  const opener = document.querySelector(`button[aria-label="${rows[0].studentName} 단어 재시험 수정"]`);
  assert.ok(opener, 'synthetic completed row has its real list control');
  if (!directLink) await act(async () => { opener.focus(); opener.click(); });
  await settleDetailFocus();
  const exact = page.tableRequests.find(request => request.table === 'ops_tasks');
  assert.ok(exact, 'read-only detail loads its exact task');
  const exactResponse = { data: { id: rows[0].id, title: '합성 완료 재시험', type: 'word_retest', status: 'done',
    priority: 'normal', student_name: rows[0].studentName, class_id: rows[0].classId, class_name: rows[0].className,
    completed_at: rows[0].completedAt }, error: null };
  if (settleExactRead) await act(async () => exact.resolve(exactResponse));
  await settleDetailFocus();
  const dialog = document.querySelector('[role="dialog"]');
  assert.ok(dialog?.textContent.includes(rows[0].studentName), 'actual word read-detail is rendered');
  assert.ok(dialog.contains(document.activeElement), 'focus enters the real dialog');
  t.after(() => {
    assert.ok(page.requests.every(request => ['list_ops_task_numbered_page_v1', 'get_ops_task_list_stats_v1'].includes(request.name)), 'including close, the whole detail focus test uses read RPCs only');
    assert.equal(page.tableRequests.some(request => request.filters.some(([method]) => ['insert', 'update', 'upsert', 'delete'].includes(method))), false, 'detail focus tests never write business data');
  });
  return { page, opener, filters, acceptReads, exact, exactResponse };
}

for (const [viewerRole, method] of [['staff', 'Escape'], ['staff', 'close button'], ['staff', 'Back'],
  ['admin', 'Escape'], ['assistant', 'Escape'], ['teacher', 'Escape']]) {
  test(`word detail focus returns to the ${viewerRole} ${method === 'Back' ? 'search fallback' : 'opener'} after ${method} without losing list context`, async t => {
    const { page, opener, filters, acceptReads } = await wordDetailFocusWorkspace(t, { viewerRole });
    if (method === 'Back') {
      await act(async () => { const popped = new Promise(resolve => window.addEventListener('popstate', resolve, { once: true })); window.history.back(); await popped; });
      await acceptReads();
      await settleDetailFocus();
      assert.equal(document.querySelector('[role="dialog"]'), null);
    } else await closeGeneralDetailForFocus(method);
    assert.equal(new URLSearchParams(window.location.search).has('taskId'), false);
    assert.deepEqual(generalPageReads(page).at(-1).args.p_filters, filters);
    assert.equal(generalPageReads(page).at(-1).args.p_page, 2);
    if (method === 'Back') {
      assert.equal(opener.isConnected, false, 'restoring the history page replaces the old list control');
      assert.ok(document.activeElement === document.querySelector('input[type="search"]'), 'Back uses the existing search fallback after its original opener unmounts');
    } else assert.ok(document.activeElement === opener, 'read-only word detail restores its actual list opener');
  });
}
for (const directLink of [false, true]) test(`word detail focus uses search when ${directLink ? 'opened by a direct link' : 'its opener becomes unavailable'}`, async t => {
  const { opener } = await wordDetailFocusWorkspace(t, { directLink });
  if (!directLink) opener.hidden = true;
  const search = document.querySelector('input[type="search"]');
  assert.ok(search);
  await closeGeneralDetailForFocus('Escape');
  assert.ok(document.activeElement === search, 'same-route word detail falls back to the existing search input');
});
test('word detail focus does not reopen a closed direct link after its earlier off-page read resolves', async t => {
  const { page, exact, exactResponse, filters } = await wordDetailFocusWorkspace(t, { directLink: true, settleExactRead: false });
  assert.equal(page.tableRequests.filter(request => request.table === 'ops_tasks').length, 2, 'initial off-page read remains pending while the numbered result opens its own detail read');
  await closeGeneralDetailForFocus('Escape');
  assert.equal(new URLSearchParams(window.location.search).has('taskId'), false, 'explicit close removes the direct link');
  await act(async () => exact.resolve(exactResponse));
  await settleDetailFocus();
  assert.ok(!document.querySelector('[role="dialog"]'), 'late direct-link data cannot reopen a detail the user closed');
  assert.equal(new URLSearchParams(window.location.search).has('taskId'), false, 'late read cannot recreate the closed task URL');
  assert.equal(page.tableRequests.filter(request => request.table === 'ops_tasks').length, 2, 'late read cannot start another detail request');
  assert.deepEqual(generalPageReads(page).at(-1).args.p_filters, filters);
  assert.equal(generalPageReads(page).at(-1).args.p_page, 2);
});
test('word detail focus accepts a delayed off-page read while its direct link is still current', async t => {
  const { page, exact, exactResponse } = await wordDetailFocusWorkspace(t, { directLink: true, settleExactRead: false });
  assert.equal(page.tableRequests.filter(request => request.table === 'ops_tasks').length, 2);
  assert.equal(document.querySelector('[role="dialog"]').textContent.includes('합성 완료 재시험'), false, 'list summary is visible before the pending exact read');
  await act(async () => exact.resolve(exactResponse));
  await settleDetailFocus();
  assert.equal(new URLSearchParams(window.location.search).get('taskId'), exactResponse.data.id);
  assert.ok(document.querySelector('[role="dialog"]').textContent.includes('합성 완료 재시험'), 'current exact detail remains accepted after a slower read');
  await closeGeneralDetailForFocus('Escape');
  assert.equal(new URLSearchParams(window.location.search).has('taskId'), false);
  assert.ok(document.activeElement === document.querySelector('input[type="search"]'));
});
async function acceptWordFilterReads(page, rows = wordFilterRows()) {
  const matches = (row, filters, ignored) => (!filters.search || row.studentName.includes(filters.search))
    && (ignored === 'teacherId' || !filters.teacherId || row.inlineState.teacherId === filters.teacherId)
    && (ignored === 'classId' || !filters.classId || row.classId === filters.classId);
  await act(async () => {
    for (const request of page.requests.filter(request => !request.wordFilterSettled)) {
      request.wordFilterSettled = true;
      const filters = request.args.p_filters;
      assert.ok(['list_ops_task_numbered_page_v1', 'get_ops_task_list_stats_v1'].includes(request.name), 'synthetic filter flow must issue only read RPCs');
      const selected = rows.filter(row => matches(row, filters));
      if (request.name === 'list_ops_task_numbered_page_v1') {
        request.resolve({ error: null, data: { rows: selected, page: request.args.p_page, pageSize: request.args.p_page_size, totalCount: selected.length } });
      } else {
        const facet = (key, label) => rows.filter(row => matches(row, filters, key)).map(row => ({
          value: key === 'teacherId' ? row.inlineState.teacherId : row.classId, label: row.displayValues[label], count: 1,
        }));
        request.resolve({ error: null, data: { total: selected.length, byStatus: {}, byView: { assistant: selected.length, teacher: 0 }, metrics: {},
          facets: { teacher: facet('teacherId', 'teacher'), class: facet('classId', 'class') } } });
      }
    }
  });
}
function wordFilterTrigger(label) {
  const button = document.querySelector(`button[aria-label="${label}"][aria-haspopup="listbox"]`);
  assert.ok(button, `visible ${label} control`);
  return button;
}
async function chooseWordFilter(label, optionLabel) {
  await act(async () => wordFilterTrigger(label).click());
  const option = [...document.querySelectorAll('[role="option"]')].find(option => option.textContent.startsWith(optionLabel));
  assert.ok(option, `available option ${optionLabel}`);
  await act(async () => option.click());
}
async function searchWordFilter(value) {
  const input = document.querySelector('input[type="search"]');
  assert.ok(input);
  await act(async () => input[Object.keys(input).find(key => key.startsWith('__reactProps'))].onChange({ target: { value } }));
}
for (const [key, label, selectedLabel, fallback, allLabel] of [
  ['teacherId', '담당선생님', '합성담당A', '선택한 선생님', '담당선생님 전체'],
  ['classId', '수업', '합성수업A', '선택한 수업', '수업 전체'],
]) test(`word filter selection: ${key} stays visibly applied through successful empty search and clears only explicitly`, async t => {
  const originalFetch = globalThis.fetch;
  let networkCalls = 0;
  globalThis.fetch = () => { networkCalls++; throw new Error('external network forbidden in synthetic word filter test'); };
  t.after(() => { globalThis.fetch = originalFetch; });
  const page = await workspace(t, { workspace: 'word_retest' });
  await acceptWordFilterReads(page);
  await chooseWordFilter(label, selectedLabel);
  await acceptWordFilterReads(page);
  const selectedId = generalPageReads(page).at(-1).args.p_filters[key];
  assert.ok(selectedId);
  assert.match(wordFilterTrigger(label).textContent, new RegExp(selectedLabel));
  assert.deepEqual(currentComponentProps('WordRetestTaskList').tasks.map(row => row.studentName), ['합성학생A']);

  await searchWordFilter('합성학생B');
  // Pending facets also must not advertise a wider scope or retain an old private label.
  const pendingLabel = wordFilterTrigger(label).textContent;
  await acceptWordFilterReads(page);
  assert.equal(generalPageReads(page).at(-1).args.p_filters[key], selectedId);
  assert.equal(currentComponentProps('WordRetestTaskList').tasks.length, 0, 'A plus a B-only search is a successful zero result');
  assert.equal(wordFilterTrigger(label).textContent, fallback, 'missing facet must not claim all while the request remains scoped');
  assert.equal(pendingLabel, fallback);
  assert.notEqual(wordFilterTrigger(label).textContent, allLabel);
  await act(async () => wordFilterTrigger(label).click());
  assert.equal([...document.querySelectorAll('[role="option"]')].some(option => option.textContent.includes(selectedLabel)), false, 'do not restore a stale option or disclose its label');
  assert.equal(document.querySelector('[role="option"][aria-selected="true"]'), null, 'the real all option is not selected');
  await act(async () => wordFilterTrigger(label).click());

  await searchWordFilter('');
  await acceptWordFilterReads(page);
  assert.equal(generalPageReads(page).at(-1).args.p_filters[key], selectedId, 'clearing search preserves the chosen scope');
  assert.match(wordFilterTrigger(label).textContent, new RegExp(selectedLabel));
  assert.deepEqual(currentComponentProps('WordRetestTaskList').tasks.map(row => row.studentName), ['합성학생A']);
  const renamed = wordFilterRows();
  renamed[0].displayValues[key === 'teacherId' ? 'teacher' : 'class'] = '현재 허용된 이름';
  await searchWordFilter('합성학생A');
  await acceptWordFilterReads(page, renamed);
  assert.match(wordFilterTrigger(label).textContent, /현재 허용된 이름/, 'use only the current authorized facet label, never a cached old name');
  assert.equal(wordFilterTrigger(label).textContent.includes(selectedLabel), false);
  await searchWordFilter('합성학생B');
  await acceptWordFilterReads(page);
  await chooseWordFilter(label, allLabel);
  await acceptWordFilterReads(page);
  assert.equal(generalPageReads(page).at(-1).args.p_filters[key], null);
  assert.equal(wordFilterTrigger(label).textContent, allLabel);
  assert.deepEqual(currentComponentProps('WordRetestTaskList').tasks.map(row => row.studentName), ['합성학생B'], 'explicit all recovers the matching B row');
  assert.equal(networkCalls, 0);
});
test('word filter selection: actor change and empty authorized facets never retain old labels or options', async t => {
  const page = await workspace(t, { workspace: 'word_retest' });
  await acceptWordFilterReads(page);
  await chooseWordFilter('담당선생님', '합성담당A');
  await acceptWordFilterReads(page);
  await searchWordFilter('합성학생B');
  const obsolete = generalStatsReads(page).at(-1);
  await page.render({ viewerId: 'actor-b', viewerRole: 'assistant' });
  await acceptWordFilterReads(page, []);
  assert.equal(document.body.textContent.includes('합성담당A'), false);
  assert.equal(document.body.textContent.includes('합성수업A'), false);
  assert.equal(currentComponentProps('WordRetestTaskList').tasks.length, 0);
  assert.equal(obsolete.signal.aborted, true, 'old actor response cannot supply current facet labels');
  const trigger = document.querySelector('button[aria-label="담당선생님"][aria-haspopup="listbox"]');
  if (trigger) {
    await act(async () => trigger.click());
    assert.deepEqual([...document.querySelectorAll('[role="option"]')].map(option => option.textContent), ['담당선생님 전체']);
  }
});
test('word phase1 toolbar reset restores conditions without losing custom dates, score drafts or table preferences', async t => {
  const page = await workspace(t, { workspace: 'word_retest', search: '?role=assistant&branch=본관&period=custom&from=2099-01-01&to=2099-01-31' });
  exposeSyntheticDetailLayout(t);
  await acceptWordFilterReads(page);
  const search = document.querySelector('input[type="search"]');
  const command = search.closest('[data-slot="data-table-command-row"]');
  assert.ok(command.querySelector('button[aria-label="컬럼 구성"]'));
  assert.ok(command.querySelector('button[aria-label="영어 단어 재시험 업무 매뉴얼"]'));
  assert.ok([...command.querySelectorAll('button')].some(button => button.textContent === '추가'));
  assert.equal(document.querySelectorAll('button[aria-label="컬럼 구성"]').length, 1);
  const score = document.querySelector('input[aria-label="합성학생A 1차 점수"]');
  await act(async () => score[Object.keys(score).find(key => key.startsWith('__reactProps'))].onChange({ target: { value: '27' } }));
  await act(async () => document.querySelector('button[aria-label="컬럼 구성"]').click());
  await act(async () => currentComponentProps('DataTableColumnVisibilitySetting', props => props.label === '담당선생님').onVisibleChange(true));
  const preferences = window.localStorage.getItem('tips:word-retest:columns');
  await act(async () => [...document.querySelectorAll('button')].find(button => button.textContent === '완료').click());
  await chooseWordFilter('담당선생님', '합성담당A'); await acceptWordFilterReads(page);
  await chooseWordFilter('수업', '합성수업A'); await acceptWordFilterReads(page);
  await searchWordFilter('합성학생B'); await acceptWordFilterReads(page);
  assert.equal(currentComponentProps('WordRetestTaskList').tasks.length, 0);
  assert.equal(document.querySelector('input[type="search"]'), search, 'search stays mounted through zero results');
  const reset = [...document.querySelectorAll('button')].find(button => button.textContent === '조건 초기화');
  assert.equal(reset.disabled, false);
  const start = generalPageReads(page).length;
  await act(async () => reset.click()); await acceptWordFilterReads(page);
  const reads = generalPageReads(page).slice(start);
  assert.ok(reads.length > 0);
  for (const request of reads) {
    assert.equal(request.args.p_page, 1);
    assert.equal(request.args.p_filters.queue, 'assistant');
    assert.equal(request.args.p_filters.branch, null);
    assert.equal(request.args.p_filters.period, 'all');
    assert.equal(request.args.p_filters.teacherId, null);
    assert.equal(request.args.p_filters.classId, null);
  }
  assert.equal(generalPageReads(page).at(-1).args.p_filters.search, '');
  assert.equal(reset.disabled, true);
  assert.equal(new URL(window.location.href).searchParams.get('role'), 'assistant');
  for (const key of ['branch', 'period']) assert.equal(new URL(window.location.href).searchParams.has(key), false);
  assert.equal(generalPageReads(page).at(-1).args.p_filters.dateFrom, null);
  assert.equal(generalPageReads(page).at(-1).args.p_filters.dateTo, null);
  assert.equal(document.querySelector('input[aria-label="합성학생A 1차 점수"]').value, '27');
  assert.equal(window.localStorage.getItem('tips:word-retest:columns'), preferences);
  await act(async () => document.querySelector('button[aria-label="직접입력 단어 재시험 보기"]').click());
  const period = currentComponentProps('WordRetestPeriodFilterBar');
  assert.equal(period.startDate, '2099-01-01'); assert.equal(period.endDate, '2099-01-31');
  assert.ok(page.requests.every(request => ['list_ops_task_numbered_page_v1', 'get_ops_task_list_stats_v1'].includes(request.name)));
});
test('word phase1 search protects IME and retains its node, selection controls and drafts through read recovery', async t => {
  const page = await workspace(t, { workspace: 'word_retest' }); await acceptWordFilterReads(page);
  const input = document.querySelector('input[type="search"]');
  const settings = document.querySelector('button[aria-label="컬럼 구성"]');
  const manual = document.querySelector('button[aria-label="영어 단어 재시험 업무 매뉴얼"]');
  await act(async () => document.querySelector('[role=checkbox][aria-label="합성학생A 단어 재시험 선택"]').click());
  assert.equal(document.querySelector('input[type="search"]'), input);
  assert.equal(document.querySelector('button[aria-label="컬럼 구성"]'), settings);
  assert.equal(document.querySelector('button[aria-label="영어 단어 재시험 업무 매뉴얼"]'), manual);
  assert.match(input.closest('[data-slot="data-table-command-row"]').textContent, /1건 선택/);
  await act(async () => currentComponentProps('DataTableSelectionActions').onClear());
  assert.equal(document.activeElement, input);
  await searchWordFilter('합성학생A'); await acceptWordFilterReads(page);
  const count = page.requests.length;
  for (const composition of [{ isComposing: true }, { keyCode: 229 }]) {
    await act(async () => input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true, ...composition })));
    assert.equal(input.value, '합성학생A'); assert.equal(page.requests.length, count);
  }
  await act(async () => input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
  exposeSyntheticDetailLayout(t);
  await acceptWordFilterReads(page);
  assert.equal(input.value, ''); assert.equal(document.activeElement, input);
  const score = document.querySelector('input[aria-label="합성학생A 1차 점수"]');
  await act(async () => score[Object.keys(score).find(key => key.startsWith('__reactProps'))].onChange({ target: { value: '26' } }));
  await searchWordFilter('합성학생A');
  const stableSettings = document.querySelector('button[aria-label="컬럼 구성"]');
  const stableManual = document.querySelector('button[aria-label="영어 단어 재시험 업무 매뉴얼"]');
  await act(async () => stableManual.click());
  const manualDialog = document.querySelector('[role="dialog"]');
  assert.match(manualDialog.textContent, /업무 매뉴얼/);
  const failed = generalPageReads(page).at(-1); failed.wordFilterSettled = true;
  await act(async () => failed.reject(new Error('synthetic read unavailable')));
  assert.equal(document.querySelector('[role="dialog"]'), manualDialog, 'pending to failure cannot unmount or reopen the manual');
  assert.equal(document.querySelector('button[aria-label="컬럼 구성"]'), stableSettings);
  assert.equal(document.querySelector('button[aria-label="영어 단어 재시험 업무 매뉴얼"]'), stableManual);
  await act(async () => document.querySelector('button[aria-label="영어 단어 재시험 업무 매뉴얼 닫기"]').click());
  await settleDetailFocus();
  assert.equal(document.activeElement, stableManual);
  const retry = document.querySelector('button[aria-label="목록 다시 불러오기"]');
  assert.ok(retry.closest('[data-slot="data-table-actions"]'));
  assert.equal(document.querySelector('input[type="search"]'), input);
  assert.match(document.querySelector('[role=alert]').textContent, /이전 조회 결과/);
  await act(async () => retry.click()); await acceptWordFilterReads(page);
  assert.equal(document.activeElement, input);
  assert.equal(input.value, '합성학생A');
  assert.equal(document.querySelector('input[aria-label="합성학생A 1차 점수"]').value, '26');
  assert.equal(document.querySelector('button[aria-label="목록 다시 불러오기"]'), null);
  assert.equal(document.querySelector('[role="dialog"]'), null, 'read recovery must not reopen the manual');
  assert.equal(document.querySelector('button[aria-label="컬럼 구성"]'), stableSettings);
  assert.ok(page.requests.every(request => ['list_ops_task_numbered_page_v1', 'get_ops_task_list_stats_v1'].includes(request.name)));
});
test('word phase1 reset restores the existing English teacher default rather than forcing all', async t => {
  const page = await workspace(t, { workspace: 'word_retest', tableData: {
    teacher_catalogs: [{ id: id(600), name: '합성담당A', subjects: ['영어'], is_visible: true, profile_id: 'actor-a', sort_order: 1 }],
  } });
  exposeSyntheticDetailLayout(t);
  await acceptWordFilterReads(page);
  // The normal filter opening loads the existing minimal catalog; no fixture
  // invokes a private setter or changes the production default policy.
  await act(async () => wordFilterTrigger('담당선생님').click()); await acceptWordFilterReads(page);
  await act(async () => wordFilterTrigger('담당선생님').click());
  assert.equal(generalPageReads(page).at(-1).args.p_filters.teacherId, id(600));
  await chooseWordFilter('담당선생님', '담당선생님 전체'); await acceptWordFilterReads(page);
  assert.equal(generalPageReads(page).at(-1).args.p_filters.teacherId, null);
  await act(async () => [...document.querySelectorAll('button')].find(button => button.textContent === '조건 초기화').click());
  await acceptWordFilterReads(page);
  assert.equal(generalPageReads(page).at(-1).args.p_filters.teacherId, id(600));
  assert.equal(generalPageReads(page).at(-1).args.p_filters.queue, 'assistant');
  await searchWordFilter('합성학생B'); await acceptWordFilterReads(page);
  assert.equal(wordFilterTrigger('담당선생님').textContent, '선택한 선생님');
  await act(async () => [...document.querySelectorAll('button')].find(button => button.textContent === '조건 초기화').click());
  await acceptWordFilterReads(page); await acceptWordFilterReads(page);
  assert.equal(generalPageReads(page).at(-1).args.p_filters.teacherId, id(600), 'current authorized facets restore the existing own-teacher default after zero search');
  assert.equal(generalPageReads(page).at(-1).args.p_filters.search, '');
});
test('registration fixture legacy Back restores the edited host before confirmation and cancellation keeps it', async (t) => {
  const env = process.env.NODE_ENV; process.env.NODE_ENV = 'test';
  t.after(() => { process.env.NODE_ENV = env; });
  const page = await workspace(t, { workspace: 'registration', search: '?fixture=registration-subject-tracks&fixtureRole=staff' });
  const entry = document.querySelector('[data-testid="registration-case-desktop-list"] [data-registration-case-row]');
  assert.ok(entry, document.body.textContent.slice(0, 300));
  await act(async () => entry.click());
  assert.ok(document.querySelector('[role="dialog"]'));
  const input = [...document.querySelectorAll('[role="dialog"] input')].find((input) => input.type === 'text' && !input.disabled);
  assert.ok(input, document.querySelector('[role="dialog"]')?.textContent.slice(0, 600));
  await act(async () => input[Object.keys(input).find((key) => key.startsWith('__reactProps'))].onChange({ target: { value: '변경된 초안' } }));
  const detailUrl = window.location.href;
  await act(async () => { window.history.back(); await new Promise(resolve => setTimeout(resolve, 60)); });
  assert.equal(window.location.href, detailUrl, 'legacy guard restores the owned entry before prompting');
  assert.ok(document.body.textContent.includes('입력한 내용을 버릴까요?'));
  const cancel = [...document.querySelectorAll('button')].find((button) => /계속 편집|돌아가기|계속 수정/.test(button.textContent));
  assert.ok(cancel, [...document.querySelectorAll('button')].map((b) => b.textContent).join('|').slice(-600));
  await act(async () => { cancel.click(); await new Promise(resolve => setTimeout(resolve, 30)); });
  assert.equal(window.location.href, detailUrl);
  assert.equal(page.requests.length, 0, 'fixture never calls production page/detail authority');
});
test('complete word fixture sorts the full set before taking the numbered page', async (t) => {
  const page = await workspace(t, { workspace: 'word_retest', expandWordFixture: true, search: '?fixture=word-retest-expected-schedule&fixtureRole=assistant&role=assistant' });
  const header = document.querySelector('button[aria-label="학생 정렬"]');
  assert.ok(header);
  await act(async () => header.click());
  assert.ok(document.body.textContent.includes('정렬학생01'));
  assert.equal(document.body.textContent.includes('정렬학생12'), false);
  assert.equal(page.requests.length, 0, page.requests.map((request) => request.name).join(','));
});
test('eligible nonfixture word task still starts the existing automatic absent mutation through mocked transport', async (t) => {
  const page = await workspace(t, { workspace: 'word_retest' });
  const request = page.requests.find((r) => r.name === 'list_ops_task_numbered_page_v1');
  const patch = operationPatch('word_retest');
  patch.status = 'requested';
  patch.inlineState.retestStatus = 'not_started';
  patch.inlineState.testAt = '2020-01-01T09:00:00+09:00';
  patch.inlineState.expectedRetestAt = '2020-01-02T09:00:00+09:00';
  await act(async () => page.finish(page.requests.indexOf(request), 1, [patch]));
  assert.ok(page.requests.some((r) => r.name === 'report_word_retest_absent_v1'));
});
test('registration numbered DTO traverses real case models as one parent with two tracks and exact observation URLs stay unchanged', async (t) => {
  const search = `?taskId=${id(900)}&trackId=${id(901)}&appointmentId=${id(902)}&observationId=${id(903)}&view=calendar`;
  const page = await workspace(t, { workspace: 'registration', search });
  const request = page.requests.find((r) => r.name === 'list_ops_task_numbered_page_v2');
  assert.ok(request);
  await act(async () => page.finish(page.requests.indexOf(request), 1, [registrationPatch(1)]));
  assert.deepEqual([...new URLSearchParams(window.location.search).keys()].sort(), ['appointmentId', 'observationId', 'taskId', 'trackId', 'view']);
  assert.equal(window.history.state.tipsOpsTaskList.page, 1);
  window.history.replaceState(window.history.state, '', '/admin/registration');
  await page.remount();
  const next = page.requests.filter((r) => r.name === 'list_ops_task_numbered_page_v2').at(-1);
  await act(async () => page.finish(page.requests.indexOf(next), 1, [registrationPatch(1)]));
  assert.equal(document.querySelectorAll('[data-testid="registration-case-desktop-list"] [data-registration-case-row]').length, 1);
  assert.ok(document.body.textContent.includes('영어')); assert.ok(document.body.textContent.includes('수학'));
  assert.ok(document.body.textContent.includes('1건 · 1–1번째'));
});

test('registration tab pending and failure hide the unrelated parent and matching tracks with its pager', async (t) => {
  const page = await workspace(t, { workspace: 'registration' });
  const first = page.requests.find((request) => request.name === 'list_ops_task_numbered_page_v2');
  await act(async () => page.finish(page.requests.indexOf(first), 1, [registrationPatch(1, '유지 학생')]));
  const list = () => document.querySelector('[data-testid="registration-case-desktop-list"]');
  assert.match(list().textContent, /유지 학생/);
  assert.ok(document.body.textContent.includes('1건 · 1–1번째'));
  const nextTab = [...document.querySelectorAll('[role="tab"]')].find((tab) => tab.getAttribute('aria-selected') === 'false' && /대기/.test(tab.textContent));
  assert.ok(nextTab);
  await act(async () => clickTab(nextTab));
  const pending = page.requests.filter((request) => request.name === 'list_ops_task_numbered_page_v2').at(-1);
  assert.notEqual(pending, first);
  assert.equal(list(), null, 'pending tab must not expose prior tracks');
  assert.ok(document.querySelector('[data-ops-list-skeleton]'));
  assert.doesNotMatch(document.body.textContent, /유지 학생|1건 · 1–1번째/);
  await act(async () => pending.reject(new Error('tab offline')));
  assert.equal(list(), null, 'failed tab must not expose prior tracks');
  assert.match(document.body.textContent, /목록을 불러오지 못했습니다/);
  assert.doesNotMatch(document.body.textContent, /유지 학생|1건 · 1–1번째/);
});
for (const kind of ['normalized', 'canonical']) test(`registration enrollment tab accepts ${kind} textbookIds and retains its page after refresh failure`, async (t) => {
  const page = await workspace(t, { workspace: 'registration', search: '?flow=enrollment' });
  const numbered = () => page.requests.filter((request) => request.name === 'list_ops_task_numbered_page_v2');
  assert.deepEqual(numbered()[0].args.p_filters, { taskType: 'registration', search: '', statuses: [], view: 'enrollment', consultationOwnerId: null, registrationScope: { subject: 'all', owner: 'all' } });
  const enrollment = {
    id: kind === 'canonical' ? id(920) : null, classId: id(921), sortOrder: 0,
    textbookId: id(922), textbookIds: [id(922), id(923)], classStartDate: null, classStartSessionKey: null,
    classStartLessonSessionId: null, classStartSession: null, classStartSourceObservationId: null,
    ...(kind === 'canonical' ? { trackId: id(1002), studentId: null, admissionBatchId: null, status: 'planned',
      makeeduRegistered: false, rosterActive: false, rosterReleasedAt: null, rosterReleaseReason: null,
      rosterReleaseSourceTaskId: null, rosterReleaseKind: null } : {}),
  };
  const patch = registrationPatch(1, '합성 등록 목록');
  patch.registrationTracks = [{ ...patch.registrationTracks[0], status: 'enrollment_decided', workflowStatus: 'enrollment_requested', enrollmentDetailRows: [enrollment] }];
  await act(async () => page.finish(page.requests.indexOf(numbered()[0]), 1, [patch]));
  const item = currentComponentProps('RegistrationCaseList').items[0];
  assert.equal(item.viewKey, 'enrollment');
  assert.equal(item.matchingTracks[0].directorProfileId, null);
  assert.deepEqual(item.matchingTracks[0].enrollmentDetailRows, [enrollment]);
  for (const mirror of ['desktop', 'mobile']) {
    const list = document.querySelector(`[data-testid="registration-case-${mirror}-list"]`);
    assert.equal(list.querySelectorAll('[data-registration-case-row]').length, 1);
    assert.ok(list.textContent.includes('합성 등록 목록'));
  }
  assert.ok(document.body.textContent.includes('1건 · 1–1번째'));
  assert.equal(document.body.textContent.includes('목록을 불러오지 못했습니다.'), false);
  const accepted = document.querySelector('[data-testid="registration-case-desktop-list"]').textContent;
  await act(async () => currentComponentProps('DataTablePagination').onPageChange(1));
  await act(async () => numbered().at(-1).reject(new Error('synthetic refresh failure')));
  assert.equal(document.querySelector('[data-testid="registration-case-desktop-list"]').textContent, accepted);
  assert.ok(document.body.textContent.includes('이전 조회 결과: 검색어 없음 · 1페이지'));
});
for (const view of ['consultation_requested', 'consultation_completed']) for (const transition of ['mine', 'pending', 'failed', 'all']) test(`registration ${view} ${transition} presents accepted owners and opens its representative`, async (t) => {
  const page = await workspace(t, { workspace: 'registration', viewerId: id(800), search: `?flow=${view}&owner=mine`,
    historyState: { tipsOpsTaskList: { version: 1, actorScope: JSON.stringify([id(800), 'staff']), pathname: '/admin/registration',
      filters: { taskType: 'registration', search: 'SERVER MATCHED METADATA', statuses: [], view, consultationOwnerId: id(800) }, page: 1, pageSize: 10, scrollY: 0 } },
  });
  const numbered = () => page.requests.filter((request) => request.name === 'list_ops_task_numbered_page_v2');
  assert.equal(numbered()[0].args.p_filters.consultationOwnerId, null);
  assert.deepEqual(numbered()[0].args.p_filters.registrationScope, { subject: 'all', owner: 'mine' });
  assert.equal(numbered()[0].args.p_filters.search, 'SERVER MATCHED METADATA', 'server search must not be reapplied to the narrower displayed fields');
  const patch = registrationPatch(1, 'MATCHED PARENT');
  patch.registrationTracks = patch.registrationTracks.map((track, i) => ({ ...track,
    status: 'consultation_waiting', workflowStatus: view, directorProfileId: id(800 + i), directorName: i ? 'OTHER DIRECTOR' : 'OWN DIRECTOR',
    phoneReadyAt: i ? '2026-08-01T00:00:00Z' : '2026-08-02T00:00:00Z',
  }));
  // Preserve server parent order even though the second parent has an earlier phone time.
  const second = registrationPatch(2, 'SECOND PARENT');
  second.registrationTracks = [{ ...patch.registrationTracks[0], id: id(1004), taskId: id(2), phoneReadyAt: '2026-07-01T00:00:00Z' }];
  await act(async () => page.finish(page.requests.indexOf(numbered()[0]), 2, [patch, second]));
  if (transition !== 'mine') {
    const all = [...document.querySelectorAll('[aria-label="상담 목록 범위"] button')].find((button) => button.textContent.startsWith('전체'));
    await act(async () => all.click());
    assert.equal(numbered()[1].args.p_filters.consultationOwnerId, null);
    assert.deepEqual(numbered()[1].args.p_filters.registrationScope, { subject: 'all', owner: 'all' });
    if (transition !== 'all') {
      assert.equal(document.querySelector('[data-registration-case-row]'), null);
      assert.equal(document.querySelector('[aria-label="페이지당 행 수"]'), null);
      assert.ok(document.querySelector('[data-ops-list-skeleton]'));
      assert.doesNotMatch(document.body.textContent, /MATCHED PARENT|2건 · 1–2번째/);
    }
    if (transition === 'failed') {
      await act(async () => numbered()[1].reject(new Error('owner scope offline')));
      assert.match(document.body.textContent, /목록을 불러오지 못했습니다/);
      assert.equal(document.querySelector('[data-registration-case-row]'), null);
      assert.equal(document.querySelector('[aria-label="페이지당 행 수"]'), null);
      await act(async () => document.querySelector('button[aria-label="목록 다시 불러오기"]').click());
    }
    // V2 projects the selected subject first and keeps authorized siblings.
    // Only the all-scope consultation queue picks the earlier phone-ready track.
    const projected = view === 'consultation_requested'
      ? { ...patch, registrationTracks: [...patch.registrationTracks].reverse() }
      : patch;
    await act(async () => page.finish(page.requests.indexOf(numbered().at(-1)), 2, [projected, second]));
  }
  const item = currentComponentProps('RegistrationCaseList').items[0];
  assert.equal(item.viewKey, view);
  assert.deepEqual(item.task.registrationTracks.map((track) => track.directorProfileId),
    transition !== 'mine' && view === 'consultation_requested' ? [id(801), id(800)] : [id(800), id(801)],
    'the server-selected track stays first and the authorized sibling remains on the detail DTO');
  const owners = transition !== 'mine' ? (view === 'consultation_requested' ? [id(801), id(800)] : [id(800), id(801)]) : [id(800)];
  assert.deepEqual(item.matchingTracks.map((track) => track.directorProfileId), owners);
  const representative = transition !== 'mine' && view === 'consultation_requested' ? id(1003) : id(1002);
  assert.equal(item.representativeTrack.trackId, representative);
  for (const mirror of ['desktop', 'mobile']) {
    const list = document.querySelector(`[data-testid="registration-case-${mirror}-list"]`);
    assert.ok(list.textContent.includes('OWN DIRECTOR'));
    assert.equal(list.textContent.includes('OTHER DIRECTOR'), transition !== 'mine');
    assert.ok(list.textContent.indexOf('MATCHED PARENT') < list.textContent.indexOf('SECOND PARENT'));
  }
  assert.ok(document.body.textContent.includes('2건 · 1–2번째'));
  await act(async () => document.querySelector('[data-testid="registration-case-desktop-list"] [data-registration-case-row]').click());
  assert.equal(new URLSearchParams(window.location.search).get('trackId'), representative, 'actual row action opens the accepted owner track');
});

for (const kind of ['todo', 'registration', 'withdrawal', 'transfer', 'word_retest']) {
  test(`${kind} tabs move focus without requests and use the existing route writer only on activation`, async (t) => {
    const page = await workspace(t, { workspace: kind });
    const accepted = document.querySelector('[role="tab"][aria-selected="true"]');
    const panel = document.querySelector('[role="tabpanel"]');
    assert.ok(accepted); assert.ok(panel);
    const originalUrl = window.location.href;
    const numbered = () => page.requests.filter((r) => r.name === listRpc(kind));
    const count = numbered().length;
    await act(async () => accepted.focus());
    await act(async () => pressTabKey(accepted, 'End'));
    const target = document.activeElement;
    assert.equal(target.getAttribute('role'), 'tab');
    assert.notEqual(target, accepted);
    assert.equal(numbered().length, count);
    assert.equal(window.location.href, originalUrl);
    assert.equal(panel.getAttribute('aria-labelledby'), accepted.id);
    await act(async () => pressTabKey(target, 'Enter'));
    assert.notEqual(window.location.href, originalUrl, 'uses the existing URL sync handler');
    assert.equal(document.querySelector('[role="tabpanel"]'), panel);
    assert.equal(target.getAttribute('aria-controls'), panel.id);
    assert.equal(document.activeElement, target);
  });
}

test('registration calendar kind tabs use manual activation and keep their shared panel mounted', async (t) => {
  await workspace(t, { workspace: 'registration' });
  const modeButton = [...document.querySelectorAll('[aria-label="등록 화면 보기"] button')].find((button) => button.textContent.includes('달력'));
  await act(async () => modeButton.click());
  const list = document.querySelector('[role="tablist"][aria-label="등록 예약 종류"]');
  assert.ok(list);
  const accepted = list.querySelector('[aria-selected="true"]'), panel = document.querySelector('[role="tabpanel"]');
  const originalUrl = window.location.href;
  await act(async () => accepted.focus());
  await act(async () => pressTabKey(accepted, 'ArrowRight'));
  const target = document.activeElement;
  assert.notEqual(target, accepted);
  assert.equal(window.location.href, originalUrl);
  assert.equal(panel.getAttribute('aria-labelledby'), accepted.id);
  await act(async () => pressTabKey(target, ' '));
  assert.notEqual(window.location.href, originalUrl);
  assert.equal(document.querySelector('[role="tabpanel"]'), panel);
  assert.equal(target.getAttribute('aria-selected'), 'true');
  assert.equal(panel.getAttribute('aria-labelledby'), target.id);
});

for (const first of ['list', 'runtime']) {
  test(`registration keeps the fast calendar click when ${first} settles before the other read`, async (t) => {
    const listName = 'list_ops_task_numbered_page_v2';
    const runtimeName = 'registration_observation_runtime_version';
    // Next can expose the initial search snapshot until its history update
    // settles; live location already reflects the explicit view click.
    let routerSearch = '';
    const page = await workspace(t, { workspace: 'registration',
      pendingRpcNames: [runtimeName], readRouterSearch: () => routerSearch });
    const list = page.requests.find(r => r.name === listName);
    const runtime = page.requests.find(r => r.name === runtimeName);
    assert.ok(list && runtime, 'both initial reads are still in flight');
    const mode = (text) => [...document.querySelectorAll('[aria-label="등록 화면 보기"] button')]
      .find(button => button.textContent.trim() === text);
    const assertCalendar = (message) => {
      assert.equal(new URLSearchParams(window.location.search).get('view'), 'calendar', message);
      assert.equal(mode('달력').getAttribute('aria-pressed'), 'true', message);
      assert.ok(document.querySelector('[aria-label="등록 예약 종류"]'), message);
    };
    await act(async () => mode('달력').click());
    assertCalendar('initial click enters calendar');
    const settle = (type) => act(async () => {
      if (type === 'list') page.finish(page.requests.indexOf(list), 1, [registrationPatch(1)]);
      else runtime.resolve({ error: null, data: 1 });
    });
    await settle(first);
    assertCalendar('first settled read does not undo the click');
    await settle(first === 'list' ? 'runtime' : 'list');
    assertCalendar('the second settled read does not undo the click');
    routerSearch = window.location.search;
    await page.render();
    assertCalendar('the router catches up');
    await act(async () => mode('목록').click());
    assert.equal(mode('목록').getAttribute('aria-pressed'), 'true');
    assert.equal(new URLSearchParams(window.location.search).get('view'), null);
  });
}

test('inline word scores protect application navigation before any detail form opens', async (t) => {
  const page = await workspace(t, { workspace: 'word_retest', search: '?fixture=word-retest-expected-schedule&fixtureRole=assistant&role=assistant' });
  const editor = currentComponentProps('WordRetestInlineScoreEditor');
  await act(async () => editor.onDraftChange(editor.task, 'firstScore', '17'));
  const { requestAppNavigation } = page.load('src/lib/guarded-navigation.ts');
  const routes = [];
  await act(async () => requestAppNavigation(() => routes.push('/admin/dashboard')));
  assert.deepEqual(routes, [], 'an inline draft must reach the page guard');
  assert.ok(document.body.textContent.includes('입력한 내용을 버릴까요?'));
  await act(async () => [...document.querySelectorAll('button')].find(b => b.textContent === '계속 편집').click());
  assert.equal(currentComponentProps('WordRetestInlineScoreEditor').draft.firstScore, '17');
});

const settleDraftUi = (fn) => act(async () => { fn?.(); await new Promise(resolve => setTimeout(resolve, 50)); });
const draftAction = (label) => { const button = [...document.querySelectorAll('button')].findLast(b => b.textContent === label); assert.ok(button, label); button.click(); };
const unloadIsBlocked = () => !window.dispatchEvent(new window.Event('beforeunload', { cancelable: true }));

test('inline word score failure retains ownership; retry commits only the submitted value and rejects duplicate clicks', async t => {
  const page = await workspace(t, { workspace: 'word_retest' });
  const numbered = () => page.requests.filter(request => request.name === 'list_ops_task_numbered_page_v1').at(-1);
  await settleDraftUi(() => page.finish(page.requests.indexOf(numbered()), 1, [operationPatch('word_retest')]));
  window.navigation = Object.assign(new window.EventTarget(), { traverseTo: () => ({ committed: Promise.resolve(), finished: Promise.resolve() }) });
  const service = page.load('src/features/tasks/ops-task-service.ts'), writes = [];
  service.updateOpsTask = (taskId, input) => { const pending = Promise.withResolvers(); writes.push({ ...pending, taskId, input }); return pending.promise; };
  service.loadOpsTaskById = async () => null;
  const editor = () => currentComponentProps('WordRetestInlineScoreEditor');
  await settleDraftUi(() => editor().onDraftChange(editor().task, 'firstScore', '17'));
  const first = editor();
  await settleDraftUi(() => { first.onSave(first.task); first.onSave(first.task); });
  assert.equal(writes.length, 1);
  await settleDraftUi(() => writes[0].reject(new Error('synthetic score save failed')));
  assert.equal(editor().draft.firstScore, '17'); assert.equal(unloadIsBlocked(), true);
  await settleDraftUi(() => editor().onSave(editor().task));
  assert.equal(writes.length, 2);
  // A queued input from the same editor must not be cleared by an earlier submission.
  await settleDraftUi(() => editor().onDraftChange(editor().task, 'firstScore', '18'));
  await settleDraftUi(() => writes[1].resolve({ sourceEventIds: [] }));
  const submitted = operationPatch('word_retest'); submitted.inlineState.firstScore = 17;
  await settleDraftUi(() => page.finish(page.requests.indexOf(numbered()), 1, [submitted]));
  assert.equal(editor().draft.firstScore, '18'); assert.equal(unloadIsBlocked(), true);
  await settleDraftUi(() => editor().onDraftChange(editor().task, 'firstScore', '17'));
  assert.equal(unloadIsBlocked(), false, 'reverting to the accepted submission clears the draft');
  await settleDraftUi(() => editor().onDraftChange(editor().task, 'firstScore', '19'));
  await settleDraftUi(() => editor().onSave(editor().task));
  await settleDraftUi(() => writes[2].resolve({ sourceEventIds: [] }));
  submitted.inlineState.firstScore = 19;
  await settleDraftUi(() => page.finish(page.requests.indexOf(numbered()), 1, [submitted]));
  assert.equal(unloadIsBlocked(), false, 'successful save without later input is clean');
});

for (const navigationMode of ['native', 'legacy']) test(`registration ${navigationMode} Back cancellation then accepted traversal does not reopen the dirty confirmation`, async t => {
  const env = process.env.NODE_ENV; process.env.NODE_ENV = 'test'; t.after(() => { process.env.NODE_ENV = env; });
  const page = await workspace(t, { workspace: 'registration', search: '?fixture=registration-subject-tracks&fixtureRole=staff' });
  const listUrl = window.location.href;
  let native, traversals = 0;
  const traversalEvent = () => Object.assign(new window.Event('navigate', { cancelable: true }), { navigationType: 'traverse', destination: { key: 'list', url: listUrl, sameDocument: true } });
  if (navigationMode === 'native') {
    native = Object.assign(new window.EventTarget(), { traverseTo: () => {
      const event = traversalEvent(); native.dispatchEvent(event); assert.equal(event.defaultPrevented, false, 'accepted native traversal has one bypass');
      traversals++; window.history.replaceState(null, '', listUrl); window.dispatchEvent(new window.PopStateEvent('popstate'));
      return { committed: Promise.resolve(), finished: Promise.resolve() };
    } }); window.navigation = native;
  }
  await settleDraftUi(() => document.querySelector('[data-testid="registration-case-desktop-list"] [data-registration-case-row]').click());
  const input = [...document.querySelectorAll('[role="dialog"] input')].find(input => input.type === 'text' && !input.disabled);
  await settleDraftUi(() => input[Object.keys(input).find(key => key.startsWith('__reactProps'))].onChange({ target: { value: '유지되는 등록 초안' } }));
  const detailUrl = window.location.href;
  const back = async () => settleDraftUi(() => { if (native) { const event = traversalEvent(); native.dispatchEvent(event); assert.equal(event.defaultPrevented, true); } else window.history.back(); });
  await back(); assert.ok(document.querySelector('[data-testid="ops-draft-navigation-confirm-dialog"]'));
  await settleDraftUi(() => draftAction('계속 편집'));
  assert.equal(input.value, '유지되는 등록 초안'); assert.equal(window.location.href, detailUrl);
  await back(); await settleDraftUi(() => draftAction('변경사항 버리기'));
  await settleDraftUi();
  assert.equal(document.querySelector('[data-testid="ops-draft-navigation-confirm-dialog"]'), null);
  assert.equal(document.querySelector('[data-registration-application-dirty]'), null);
  assert.equal(new URLSearchParams(window.location.search).has('taskId'), false);
  assert.equal(unloadIsBlocked(), false);
  if (native) assert.equal(traversals, 1);
  assert.equal(page.requests.length, 0);
});

for (const mode of ['booking']) test(`real registration ${mode} child protects parent close, subject replacement and remaining sibling drafts`, async t => {
  const env = process.env.NODE_ENV; process.env.NODE_ENV = 'test'; t.after(() => { process.env.NODE_ENV = env; });
  const page = await workspace(t, { workspace: 'registration', observationDraftMode: mode, search: `?fixture=registration-subject-tracks&fixtureRole=staff&observationDraftQa=${mode}` });
  await settleDraftUi(() => document.querySelector('[data-testid="registration-case-desktop-list"] [data-registration-case-row]').click());
  const app = () => currentComponentProps('RegistrationApplication');
  await settleDraftUi(() => app().onFocusTrack('20000000-0000-4000-8000-000000000001'));
  assert.ok(document.querySelector("[data-registration-application-dirty]"), document.body.textContent.slice(-4000));
  assert.ok(app());
  assert.ok(document.querySelector('[aria-label="청강 수업"], [id^="observation-decision-"]'), JSON.stringify({runtime:app().observationRuntime,body:document.body.textContent.slice(-9000)}));
  const choice = mode === 'booking' ? '20000000-0000-4000-8000-000000000003' : 'waiting_current_class';
  const selector = () => currentComponentProps('RegistrationSelect', p => mode === 'booking' ? p['aria-label'] === '청강 수업' : p.id?.startsWith('observation-decision-'));
  await settleDraftUi(() => selector().onValueChange(choice));
  assert.equal(unloadIsBlocked(), true);
  const { requestAppNavigation } = page.load('src/lib/guarded-navigation.ts'); const routes = [];
  await settleDraftUi(() => requestAppNavigation(() => routes.push('outside')));
  assert.equal(routes.length, 0); await settleDraftUi(() => draftAction('계속 편집'));
  assert.equal(selector().value, choice);
  // An inquiry draft is retained by the mounted parent while the active observation is replaced.
  const inquiry = [...document.querySelectorAll('[role="dialog"] input')].find(input => input.type === 'text' && !input.disabled);
  await settleDraftUi(() => inquiry[Object.keys(inquiry).find(key => key.startsWith('__reactProps'))].onChange({ target: { value: '남는 본체 초안' } }));
  const subjectTab = [...document.querySelectorAll('[role="tab"]')].find(tab => tab.textContent.includes('수학'));
  assert.ok(subjectTab);
  await settleDraftUi(() => clickTab(subjectTab));
  assert.ok(document.querySelector('[data-testid="ops-draft-navigation-confirm-dialog"]'));
  await settleDraftUi(() => draftAction('계속 편집')); assert.equal(selector().value, choice);
  await settleDraftUi(() => clickTab(subjectTab)); await settleDraftUi(() => draftAction('변경사항 버리기'));
  const expectedTrackId = subjectTab.id.replace('registration-subject-tab-', '');
  const transitionState = () => ({
    capturedConnected: subjectTab.isConnected,
    sameNode: document.getElementById(subjectTab.id) === subjectTab,
    freshSelected: document.getElementById(subjectTab.id)?.getAttribute('aria-selected'),
    focusTrackId: app().focusTrackId,
    confirmationPresent: Boolean(document.querySelector('[data-testid="ops-draft-navigation-confirm-dialog"]')),
  });
  const beforeTransitionSettles = transitionState();
  // React commits the close at the end of the action's act; Radix then queues
  // close autofocus, which commits the pending navigation. Wait for that real
  // transition, not a longer sleep inside the same action act.
  const deadline = Date.now() + 500;
  while (Date.now() < deadline) {
    const state = transitionState();
    if (state.freshSelected === 'true' && state.focusTrackId === expectedTrackId && !state.confirmationPresent) break;
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  }
  const afterTransitionSettles = transitionState();
  t.diagnostic(JSON.stringify({ beforeTransitionSettles, afterTransitionSettles }));
  assert.equal(afterTransitionSettles.capturedConnected, true, 'captured subject tab is still mounted');
  assert.equal(afterTransitionSettles.sameNode, true, 'captured and fresh subject tab are the same node');
  assert.equal(afterTransitionSettles.focusTrackId, expectedTrackId, 'subject navigation committed to the requested track');
  assert.equal(afterTransitionSettles.confirmationPresent, false, 'discard confirmation finished closing');
  assert.equal(subjectTab.getAttribute('aria-selected'), 'true');
  assert.equal(inquiry.value, '남는 본체 초안'); assert.equal(unloadIsBlocked(), true);
  await settleDraftUi(() => requestAppNavigation(() => routes.push('remaining')));
  assert.equal(routes.length, 0); assert.ok(document.querySelector('[data-testid="ops-draft-navigation-confirm-dialog"]'));
  await settleDraftUi(() => draftAction('계속 편집'));
  assert.equal(page.requests.length, 0);
});

test('real registration legacy observation history is read-only and survives parent drafts', async t => {
  const env = process.env.NODE_ENV; process.env.NODE_ENV = 'test'; t.after(() => { process.env.NODE_ENV = env; });
  const page = await workspace(t, { workspace: 'registration', observationDraftMode: 'decision', search: '?fixture=registration-subject-tracks&fixtureRole=staff&observationDraftQa=decision' });
  await settleDraftUi(() => document.querySelector('[data-testid="registration-case-desktop-list"] [data-registration-case-row]').click());
  const app = () => currentComponentProps('RegistrationApplication');
  const trackId = '20000000-0000-4000-8000-000000000001';
  await settleDraftUi(() => app().onFocusTrack(trackId));
  const manager = () => currentComponentProps('RegistrationObservationEditor', props => props.trackId === trackId).detail;
  const managerBefore = structuredClone(manager());
  assert.equal(managerBefore.currentObservation.status, 'completed');
  assert.equal(managerBefore.attempts.length, 1);
  const observationId = managerBefore.currentObservation.observationId;
  const feedback = () => currentComponentProps('RegistrationObservationFeedbackPanel', props => props.detail.observationId === observationId).detail;
  const feedbackBefore = structuredClone(feedback());
  const caseBefore = structuredClone(app().detail);
  assert.equal(feedbackBefore.attendance, 'attended');
  assert.equal(feedbackBefore.suitabilityResult, 'fit');
  assert.equal(feedbackBefore.decisionKind, null);
  assert.ok(feedbackBefore.feedbackReason);
  assert.ok(feedbackBefore.className);
  assert.ok(feedbackBefore.teacherName);

  const assertReadOnlyHistory = () => {
    const history = document.querySelector(`section[aria-labelledby="observation-review-${observationId}"]`);
    assert.ok(history, 'existing observation history remains visible');
    assert.equal(history.querySelector('h3').textContent, '기존 청강 이력');
    assert.ok(history.textContent.includes('청강 기록 완료'));
    assert.ok(history.textContent.includes(feedbackBefore.className));
    assert.ok(history.textContent.includes(feedbackBefore.teacherName));
    const value = label => {
      const term = [...history.querySelectorAll('dt')].find(node => node.textContent === label);
      assert.ok(term, `history field ${label}`);
      return term.nextElementSibling.textContent;
    };
    assert.equal(value('출석 이력'), '참석');
    assert.equal(value('원장 결정'), '미결정');
    assert.ok(history.querySelector('section[aria-label="기존 피드백 기록"]'));
    assert.equal(value('적합 여부'), '적합');
    assert.equal(value('기존 사유'), feedbackBefore.feedbackReason);
    assert.equal(history.querySelector('button, input, select, textarea, form, [role="combobox"]'), null, 'historical feedback has no editing controls');
    assert.equal(document.querySelector('[id^="observation-decision-"]'), null, 'retired decision control stays absent');
    assert.equal(document.querySelector('[aria-label="청강 수업"], [aria-label="청강 회차"]'), null, 'completed history has no booking editor');
    assert.equal([...document.querySelectorAll('button')].some(button => ['청강 확인', '참석 확인'].includes(button.textContent.trim())), false, 'retired confirmation actions stay absent');
    assert.deepStrictEqual(structuredClone(manager()), managerBefore, 'manager history and revisions are preserved');
    assert.deepStrictEqual(structuredClone(feedback()), feedbackBefore, 'legacy feedback is preserved');
    assert.deepStrictEqual(structuredClone(app().detail), caseBefore, 'canonical case data is preserved');
  };
  assertReadOnlyHistory();
  assert.equal(unloadIsBlocked(), false, 'viewing historical feedback does not create a draft');
  const { requestAppNavigation } = page.load('src/lib/guarded-navigation.ts'); const routes = [];
  await settleDraftUi(() => requestAppNavigation(() => routes.push('history-only')));
  assert.deepEqual(routes, ['history-only']);
  assert.equal(document.querySelector('[data-testid="ops-draft-navigation-confirm-dialog"]'), null);

  const memo = () => document.querySelector('section[aria-label="등록 문의 정보"] textarea');
  assert.ok(memo()); assert.equal(memo().disabled, false);
  const draft = '합성 부모 메모 보존';
  await settleDraftUi(() => memo()[Object.keys(memo()).find(key => key.startsWith('__reactProps'))].onChange({ target: { value: draft } }));
  assert.equal(unloadIsBlocked(), true, 'current inquiry drafts retain their navigation guard');
  await settleDraftUi(() => requestAppNavigation(() => routes.push('outside')));
  assert.deepEqual(routes, ['history-only']);
  assert.ok(document.querySelector('[data-testid="ops-draft-navigation-confirm-dialog"]'));
  await settleDraftUi(() => draftAction('계속 편집'));
  assert.equal(memo().value, draft, 'cancelling navigation preserves the current inquiry draft');
  assert.equal(unloadIsBlocked(), true);
  assertReadOnlyHistory();
  assert.equal(page.requests.length, 0, 'history viewing and local drafts do not issue RPCs');
});

test('a new inline score draft uses the latest accepted server row after an earlier draft was reverted', async t => {
  const page = await workspace(t, { workspace: 'word_retest' });
  const numbered = () => page.requests.filter(request => request.name === 'list_ops_task_numbered_page_v1').at(-1);
  const finish = async firstScore => { const patch = operationPatch('word_retest'); patch.inlineState.firstScore = firstScore; await settleDraftUi(() => page.finish(page.requests.indexOf(numbered()), 1, [patch])); };
  await finish(null);
  const editor = () => currentComponentProps('WordRetestInlineScoreEditor');
  await settleDraftUi(() => editor().onDraftChange(editor().task, 'firstScore', '17'));
  await settleDraftUi(() => editor().onDraftChange(editor().task, 'firstScore', ''));
  assert.equal(unloadIsBlocked(), false);
  const search = document.querySelector('input[placeholder*="검색"]');
  await settleDraftUi(() => search[Object.keys(search).find(key => key.startsWith('__reactProps'))].onChange({ target: { value: '최신 행' } }));
  await finish(23); assert.equal(editor().draft.firstScore, '23');
  await settleDraftUi(() => editor().onDraftChange(editor().task, 'secondScore', '7'));
  assert.equal(editor().draft.firstScore, '23', 'an untouched score must not revert to the retired draft baseline');
  assert.equal(editor().draft.secondScore, '7');
});


test('retired task hotkeys do not move focus or request form submission', async (t) => {
  const page = await workspace(t);
  // React is imported before JSDOM in this harness; its input polyfill expects these legacy hooks.
  window.HTMLElement.prototype.attachEvent = () => {};
  window.HTMLElement.prototype.detachEvent = () => {};
  const sentinel = document.createElement('button');
  sentinel.textContent = '현재 작업 유지'; document.body.appendChild(sentinel); sentinel.focus();
  t.after(() => sentinel.remove());
  for (const key of ['n', '/']) {
    const event = new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    await act(async () => sentinel.dispatchEvent(event));
    assert.equal(event.defaultPrevented, false);
    assert.equal(document.activeElement, sentinel);
  }
  const opener = document.querySelector('[aria-label="입력창으로 할 일 요청"]');
  assert.ok(opener);
  await act(async () => opener.click());
  const form = document.querySelector('[role="dialog"] form');
  assert.ok(form, 'structured task entry is still reachable by click');
  let submissions = 0;
  form.requestSubmit = () => { submissions++; };
  const before = page.requests.length;
  for (const modifier of ['ctrlKey', 'metaKey']) {
    const event = new window.KeyboardEvent('keydown', { key: 'Enter', [modifier]: true, bubbles: true, cancelable: true });
    await act(async () => form.dispatchEvent(event));
    assert.equal(event.defaultPrevented, false);
  }
  assert.equal(submissions, 0);
  assert.equal(page.requests.length, before);
});

for (const type of ['withdrawal', 'transfer', 'word_retest']) test(`${type} date drafts issue no page or stats requests until the range is complete`, async t => {
  const page = await workspace(t, { workspace: type, search: type === 'word_retest' ? '' : '?flow=closed' });
  const first = page.requests.find(r => r.name === listRpc(type));
  await act(async () => page.finish(page.requests.indexOf(first), 1, [operationPatch(type, '기간 유지 학생')]));
  const initialRequestCount = page.requests.length;
  const custom = [...document.querySelectorAll('button')].find(b => b.textContent === (type === 'word_retest' ? '직접입력' : '직접 입력'));
  assert.ok(custom);
  await act(async () => custom.click());
  assert.equal(page.requests.length, initialRequestCount, 'empty range must not reach either RPC');
  assert.ok(document.body.textContent.includes('기간 유지 학생'));
  const period = () => currentComponentProps(type === 'word_retest' ? 'WordRetestPeriodFilterBar' : 'WithdrawalPeriodFilterBar');
  await act(async () => period().onStartDateChange('2026-09-01'));
  assert.equal(page.requests.length, initialRequestCount, 'one bound keeps the accepted result');
  assert.ok(document.body.textContent.includes('기간 유지 학생'));
  await act(async () => period().onEndDateChange('2026-08-31'));
  assert.equal(page.requests.length, initialRequestCount, 'reversed range remains a draft');
  assert.ok(document.body.textContent.includes('기간 유지 학생'));
  assert.ok(document.querySelector('[role="alert"]')?.textContent.includes('종료일은 시작일보다 빠를 수 없습니다.'));
  await act(async () => period().onEndDateChange('2026-09-30'));
  const reads = page.requests.slice(initialRequestCount);
  assert.deepEqual(reads.map(r => r.name).sort(), [statsRpc(type), listRpc(type)]);
  for (const request of reads) {
    assert.equal(request.args.p_filters.period, 'custom');
    assert.equal(request.args.p_filters.dateFrom, '2026-09-01');
    assert.equal(request.args.p_filters.dateTo, '2026-09-30');
  }
  assert.equal(reads.find(r => r.name === listRpc(type)).args.p_page, 1);
  assert.equal(document.querySelector('[role="alert"]'), null);
});

for (const type of ['withdrawal', 'transfer', 'word_retest']) test(`${type} incomplete period cannot retain another tab's results`, async t => {
  const page = await workspace(t, { workspace: type, search: type === 'word_retest' ? '' : '?flow=closed' });
  const first = page.requests.find(r => r.name === listRpc(type));
  await act(async () => page.finish(page.requests.indexOf(first), 1, [operationPatch(type, '이전 탭 학생')]));
  await act(async () => [...document.querySelectorAll('button')].find(b => b.textContent === (type === 'word_retest' ? '직접입력' : '직접 입력')).click());
  const before = page.requests.length;
  const tab = document.querySelector('[role="tab"][aria-selected="true"]');
  await act(async () => tab.focus());
  await act(async () => pressTabKey(tab, type === 'word_retest' ? 'End' : 'Home'));
  const target = document.activeElement;
  assert.notEqual(target, tab);
  await act(async () => pressTabKey(target, 'Enter'));
  const reads = page.requests.slice(before);
  const key = type === 'word_retest' ? 'queue' : 'view';
  const latest = reads.find(r => r.name === listRpc(type));
  assert.ok(latest, 'the newly selected tab must load its own page');
  assert.notEqual(latest.args.p_filters[key], first.args.p_filters[key]);
  for (const request of reads) {
    assert.equal(request.args.p_filters[key], latest.args.p_filters[key]);
    assert.equal(request.args.p_filters.period, 'all');
    assert.equal(request.args.p_filters.dateFrom, null);
    assert.equal(request.args.p_filters.dateTo, null);
  }
  if (type !== 'word_retest') {
    assert.equal(document.querySelector('[data-ops-period-buttons]'), null);
    assert.doesNotMatch(document.body.textContent, /이전 탭 학생/);
  }
  await act(async () => page.finish(page.requests.indexOf(latest), 0));
  assert.equal(document.body.textContent.includes('이전 탭 학생'), false);
});

test('period draft commitment preserves prior scope and resets on viewer change or invalid initial dates', async t => {
  const { root } = await setup(t);
  const load = modules({});
  const { useOpsTaskPeriodFilters } = load('src/features/tasks/use-ops-task-period-filters.ts');
  const { createDefaultOpsTaskPageFilters } = load('src/features/tasks/ops-task-service.ts');
  let result;
  function Probe({ filters, owner }) {
    const committed = useOpsTaskPeriodFilters(filters, owner);
    useEffect(() => { result = committed; });
    return null;
  }
  const defaults = createDefaultOpsTaskPageFilters('withdrawal', 'actor-a');
  const render = async (filters, owner = 'actor-a:withdrawal') => act(async () => root.render(createElement(Probe, { filters, owner })));
  await render({ ...defaults, period: 'today' });
  const today = result;
  for (const [dateFrom, dateTo] of [[null, null], ['2026-09-01', null], ['2026-09-02', '2026-09-01'], ['2026-02-30', '2026-03-01'], ['0000-01-01', '2026-09-30']]) {
    await render({ ...defaults, search: 'draft search', period: 'custom', dateFrom, dateTo });
    assert.equal(result, today, 'all consumers retain the same accepted filter object');
  }
  const invalid = { ...defaults, period: 'custom', dateFrom: '2026-09-01', dateTo: null };
  await render(invalid, 'actor-b:withdrawal');
  assert.equal(result.period, 'week');
  assert.equal(result.dateFrom, null);
  assert.equal(result.dateTo, null);
  await render({ ...defaults, period: 'custom', dateFrom: '2024-02-29', dateTo: '2024-02-29' });
  assert.equal(result.period, 'custom');
  assert.equal(result.dateFrom, '2024-02-29');
});

for (const type of ['withdrawal', 'transfer', 'word_retest']) test(`${type} first read failure is recoverable without a false empty result`, async t => {
  const page = await workspace(t, { workspace: type });
  const request = page.requests.find(r => r.name === listRpc(type));
  await act(async () => request.resolve({ error: { message: 'private timeout' }, data: null }));
  assert.equal(document.body.textContent.includes(type === 'word_retest' ? '영어 단어 재시험 없음' : type === 'transfer' ? '전반 신청 없음' : '퇴원 신청 없음'), false);
  const alert = document.querySelector('[role="alert"]');
  assert.ok(alert?.textContent.includes('불러오지 못했습니다'));
  assert.equal(document.body.textContent.includes('private timeout'), false);
  const retry = [...alert.querySelectorAll('button')].find(b => b.textContent.includes('다시'));
  await act(async () => { retry.focus(); retry.click(); });
  if (type !== "word_retest") assert.equal(document.activeElement?.getAttribute("type"), "search");
  const replacement = page.requests.filter(r => r.name === request.name).at(-1);
  assert.notEqual(replacement, request);
  await act(async () => page.finish(page.requests.indexOf(replacement), 1, [operationPatch(type, '복구 학생')]));
  assert.ok(document.body.textContent.includes('복구 학생'));
  assert.equal(document.querySelector('[role="alert"]'), null);
});
for (const type of ['withdrawal', 'transfer']) test(`${type} search is visible and header sorting cannot change its explicit scope`, async t => {
  const { root } = await setup(t);
  const load = modules({}, { '@/providers/auth-provider': { useAuth: () => ({}) } });
  const Table = load('src/features/tasks/ops-task-workspace.tsx')[type === 'withdrawal' ? 'WithdrawalDataTable' : 'TransferDataTable'];
  let controls;
  await act(async () => root.render(createElement(Table, {
    tasks: [], todayKey: '2026-09-22', loading: false, onOpen() {}, onEdit() {}, onStatusChange() {}, onChecklistChange() {}, onCreate() {},
    initialControls: { search: '가온', subject: null, teacher: null, period: 'all', dateFrom: null, dateTo: null, filterColumn: 'student', sortColumn: null, sortDirection: null },
    onPageControlsChange(value) { controls = value; },
  })));
  assert.ok(document.querySelector('input[type="search"]'), 'search remains available for an empty list');
  const header = document.querySelector('[role="columnheader"] button[aria-label="상태 정렬"]');
  assert.ok(header);
  await act(async () => header.click());
  assert.equal(controls.filterColumn, 'student');
  assert.equal(controls.search, '가온');
  assert.equal(controls.sortColumn, 'status');
  await act(async () => document.querySelector('[role="combobox"]').click());
  const studentOptions=[...document.querySelectorAll('[role="option"]')].filter(node=>node.textContent.trim()==='학생');
  assert.equal(studentOptions.length,1,'search scope contains only the valid student column, without an all sentinel');
  await act(async () => studentOptions[0].click());
  assert.equal(controls.filterColumn,'student');
});

for(const type of ['withdrawal','transfer']) test(`${type} failed search identifies the accepted criteria beside retained rows`,async t=>{
  const p=await workspace(t,{workspace:type});
  const table=()=>currentComponentProps(type==='withdrawal'?'WithdrawalDataTable':'TransferDataTable');
  await act(async()=>p.finish(0,1,[operationPatch(type,'기존학생')]));
  await act(async()=>table().onPageControlsChange({...table().initialControls,search:'기존학생',filterColumn:'student'}));
  const reads=()=>p.requests.filter(r=>r.name==='list_ops_task_numbered_page_v2');
  await act(async()=>p.finish(p.requests.indexOf(reads().at(-1)),1,[operationPatch(type,'기존학생')]));
  await act(async()=>table().onPageControlsChange({...table().initialControls,search:'새학생',filterColumn:'student'}));
  await act(async()=>reads().at(-1).reject(new Error('Synthetic unavailable')));
  const alert=document.querySelector('[role="alert"]').textContent;
  assert.match(alert,/기존학생/);assert.doesNotMatch(alert,/새학생/);
});


const completedPatch = (n) => {
  const patch = registrationPatch(n, '합성 완료 ' + n);
  patch.registrationTracks = patch.registrationTracks.map((track, index) => ({
    ...track, status: index === 0 ? 'registered' : 'not_registered',
    workflowStatus: index === 0 ? 'registered' : 'not_registered',
  }));
  return patch;
};
const registrationReads = (page, name = 'list_ops_task_numbered_page_v2') => page.requests.filter(request => request.name === name);
const finishRegistrationStats = (page, total, view = 'registered', byView = { registered: 44 }, metrics = {}) => {
  const request = registrationReads(page, 'get_ops_task_list_stats_v2').findLast(request => request.args.p_filters.view === view);
  assert.ok(request, 'requested stats scope exists');
  request.resolve({ error: null, data: { total: terminalFixture(request.args.p_filters) ? null : total, byStatus: {}, byView, metrics, facets: {} } });
};
const assertNoHistoryStats = page => {
  for (const view of ['registered', 'not_registered', 'inquiry_only', 'completed']) {
    assert.equal(registrationReads(page, 'get_ops_task_list_stats_v2').some(r => r.args.p_filters.view === view), false);
    const tab = document.querySelector('[data-registration-view-tab="' + view + '"]');
    if (tab) assert.doesNotMatch(tab.textContent, /[0-9]/, 'lookahead pages never show old totals');
  }
};
const registeredTab = () => {
  const tab = document.querySelector('[data-registration-view-tab="registered"]');
  assert.ok(tab);
  assert.equal(tab.textContent, '등록 완료');
  return tab;
};
const assertNoRegistrationFalseEmpty = () => assert.doesNotMatch(document.body.textContent, /단계에 등록 업무가 없습니다/);

for (const order of ['stats-first', 'page-first']) test('registration server-selected inquiry without active subjects remains visible: ' + order, async t => {
  const page = await workspace(t, { workspace: 'registration', search: '?taskPage=1&taskPageType=registration' });
  assert.equal(document.querySelector('[aria-label="페이지당 행 수"]'), null);
  await act(async () => page.finish(page.requests.indexOf(registrationReads(page)[0]), 0));
  await act(async () => currentComponentProps('DataTablePagination').onPageSizeChange(15));
  const read = registrationReads(page).at(-1);
  assert.equal(read.args.p_page, 1);
  assert.equal(read.args.p_page_size, 15);
  assert.equal(read.args.p_filters.view, 'inquiry');
  assert.equal(read.args.p_filters.search, '');
  const patch = registrationPatch(1, '합성 과목 미지정 문의');
  patch.registrationTracks = []; // The numbered SQL also returns archived-only parents this way.
  const finishPage = () => page.finish(page.requests.indexOf(read), 1, [patch]);
  const finishStats = () => finishRegistrationStats(page, 1, 'inquiry', { inquiry: 1 });
  if (order === 'stats-first') {
    await act(async () => finishStats());
    await act(async () => finishPage());
  } else {
    await act(async () => finishPage());
    await act(async () => finishStats());
  }
  for (const mirror of ['desktop', 'mobile']) {
    const rows = document.querySelectorAll('[data-testid="registration-case-' + mirror + '-list"] [data-registration-case-row]');
    assert.equal(rows.length, 1, 'a server-selected parent does not need a synthetic subject to be visible');
    assert.match(rows[0].textContent, /합성 과목 미지정 문의/);
    assert.match(rows[0].textContent, /과목 미지정/);
    assert.equal(rows[0].querySelector('[data-registration-track-line]'), null);
    assert.equal(rows[0].querySelector('button'), null, 'no status or delete operation is invented');
  }
  assert.equal(document.querySelector('[role="alert"]'), null);
  assert.match(document.body.textContent, /1건 · 1–1번째/);
  assert.deepEqual(currentComponentProps('RegistrationCaseList').items[0].task.registrationTracks, []);
  const readRpcNames = new Set(['list_ops_task_numbered_page_v2', 'get_ops_task_list_stats_v2', 'registration_observation_runtime_version', 'registration_subject_tracks_runtime_version', 'list_registration_subject_capabilities_v1']);
  assert.deepEqual(page.requests.filter(request => !readRpcNames.has(request.name)).map(request => request.name), [], 'display performs only known read RPCs');
});

test('parent-only inquiry uses the authorized case reader and retains its permission failure', async t => {
  const page = await workspace(t, { workspace: 'registration', pendingRpcNames: ['registration_subject_tracks_runtime_version'] });
  const patch = { ...registrationPatch(1, '합성 조회 전용 문의'), registrationTracks: [] };
  await act(async () => {
    page.finish(page.requests.indexOf(registrationReads(page)[0]), 1, [patch]);
    for (const request of page.requests.filter(request => request.name === 'registration_subject_tracks_runtime_version')) request.resolve({ error: null, data: 1 });
  });
  const start = page.tableRequests.length;
  await act(async () => document.querySelector('[data-testid="registration-case-desktop-list"] [data-registration-case-row]').click());
  const parentRead = page.tableRequests.slice(start).find(request => request.table === 'ops_tasks');
  assert.ok(parentRead, 'open uses the canonical case service, not legacy summary detail');
  assert.ok(parentRead.filters.some(filter => filter[0] === 'eq' && filter[1] === 'id' && filter[2] === id(1)));
  assert.equal(new URLSearchParams(window.location.search).get('taskId'), id(1));
  assert.equal(new URLSearchParams(window.location.search).has('trackId'), false);
  await act(async () => parentRead.resolve({ data: null, error: { code: '42501', message: 'private synthetic denial' } }));
  const host = document.querySelector('[data-registration-application-host]');
  assert.equal(host?.getAttribute('data-registration-application-mode'), 'refresh_failed');
  assert.match(host.textContent, /등록 상세를 불러오지 못했습니다/);
  assert.doesNotMatch(host.textContent, /private synthetic denial/);
  const knownReads = /^(list_|get_|read_)|_runtime_version$/;
  assert.deepEqual(page.requests.filter(request => !knownReads.test(request.name)).map(request => request.name), []);
  assert.equal(page.tableRequests.some(request => request.filters.some(([method]) => ['insert', 'update', 'delete', 'upsert'].includes(method))), false);
});

function supportRegistrationRetryFocus() {
  // React was imported before JSDOM; only these synthetic retry/focus cases
  // need its legacy input-event fallback. Leave the shared harness unchanged.
  window.HTMLElement.prototype.attachEvent = function (name, listener) { this.addEventListener(name.replace(/^on/, ''), listener); };
  window.HTMLElement.prototype.detachEvent = function (name, listener) { this.removeEventListener(name.replace(/^on/, ''), listener); };
}

test('the registration page reads its own list and never starts retired dashboard work after one minute', async t => {
  const urls = [];
  t.mock.method(globalThis, 'fetch', async request => {
    urls.push(typeof request === 'string' ? request : request.url ?? String(request));
    return Response.json({});
  });
  const retired = /dashboard[-_/](?:workload|daily[-_]brief|duties)/;
  const startedAt = Date.now();
  t.mock.timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now: startedAt });
  try {
    const page = await workspace(t, { workspace: 'registration', registrationPage: true,
      viewerId: id(800), viewerRole: 'staff', session: { access_token: 'synthetic' } });
    const pageReads = () => page.requests.filter(({ name }) => /^list_ops_task_numbered_page_v[12]$/.test(name));
    const [first] = pageReads();
    assert.ok(first, 'the authenticated registration page actually requests its task list');
    assert.equal(pageReads().length, 1);
    assert.equal(first.name, 'list_ops_task_numbered_page_v2');
    assert.equal(first.args.p_type, 'registration');
    assert.equal(first.args.p_filters.taskType, 'registration');
    assert.equal(first.args.p_filters.view, 'inquiry');
    await act(async () => page.finish(page.requests.indexOf(first), 1, [registrationPatch(1, '합성 등록 조회')]));
    assert.ok(document.querySelector('input[aria-label="등록 검색"]'));
    const rendered = document.querySelector('[data-testid="registration-case-desktop-list"] [data-registration-case-row]');
    assert.match(rendered?.textContent ?? '', /합성 등록 조회/);
    const retiredCalls = () => [...page.requests.map(request => request.name), ...page.queries, ...urls].filter(value => retired.test(value));
    assert.deepEqual(retiredCalls(), []);
    await act(async () => t.mock.timers.tick(61_000));
    assert.equal(Date.now() - startedAt, 61_000);
    assert.deepEqual(retiredCalls(), []);
    assert.ok(pageReads().every(({ name, args }) => name === 'list_ops_task_numbered_page_v2'
      && args.p_type === 'registration' && args.p_filters.taskType === 'registration'), 'boot never reads another workspace or falls back to V1');
  } finally {
    t.mock.timers.reset();
  }
});

test('registration shared search commits after a quiet interval and guards composing Escape', async t => {
  const page = await workspace(t, { workspace: 'registration', search: '?taskPage=2&taskPageType=registration' });
  supportRegistrationRetryFocus();
  const first = registrationReads(page)[0];
  assert.equal(first.args.p_page, 2);
  await act(async () => page.finish(page.requests.indexOf(first), 12, [registrationPatch(11), registrationPatch(12)]));
  const input = document.querySelector('input[aria-label="등록 검색"]');
  const change = value => input[Object.keys(input).find(key => key.startsWith('__reactProps'))].onChange({ target: { value } });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  try {
    await act(async () => { input.focus(); change('가상 한글'); });
    await act(async () => t.mock.timers.tick(249));
    assert.equal(registrationReads(page).length, 1, 'typing does not query an intermediate name');
    await act(async () => t.mock.timers.tick(1));
  } finally {
    t.mock.timers.reset();
  }
  const selected = registrationReads(page).at(-1);
  assert.equal(selected.args.p_page, 1);
  assert.deepEqual(selected.args.p_filters, { taskType: 'registration', search: '가상 한글', statuses: [], view: 'inquiry', consultationOwnerId: null, registrationScope: { subject: 'all', owner: 'all' } });
  const reads = registrationReads(page).length;
  for (const composition of [{ isComposing: true }, { keyCode: 229 }]) {
    await act(async () => input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true, ...composition })));
    assert.equal(input.value, '가상 한글');
    assert.equal(registrationReads(page).length, reads);
  }
  await act(async () => input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })));
  assert.equal(registrationReads(page).length, reads, 'Enter on the same committed value must not refetch it');
  await act(async () => input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
  assert.equal(input.value, '');
  assert.ok(document.activeElement === input);
  assert.equal(registrationReads(page).at(-1).args.p_filters.search, '');
  assert.equal(registrationReads(page).at(-1).args.p_page, 1);
  await act(async () => change('   '));
  await act(async () => document.querySelector('button[aria-label="검색 지우기"]').click());
  assert.equal(input.value, '');
  assert.ok(document.activeElement === input);
  assert.ok(document.querySelector('input[aria-label="등록 검색"]') === input);
  assert.equal(new URLSearchParams(window.location.search).has('search'), false, 'no new query-string persistence is introduced');
  assert.ok(page.requests.every(request => /^(list_|get_|read_)|_runtime_version$/.test(request.name)), 'search only issues existing read RPCs');
});

test('registration changed search hides previous rows and keeps consultation scope and create trigger through retry', async t => {
  const page = await workspace(t, { workspace: 'registration', viewerId: id(800), search: '?flow=consultation_requested&owner=mine' });
  supportRegistrationRetryFocus();
  const patch = registrationPatch(1, '합성 상담 학생');
  patch.registrationTracks.forEach(track => Object.assign(track, { workflowStatus: 'consultation_requested', directorProfileId: id(800) }));
  await act(async () => page.finish(page.requests.indexOf(registrationReads(page)[0]), 1, [patch]));
  const input = document.querySelector('input[aria-label="등록 검색"]');
  const command = input.closest('[data-slot="data-table-command-row"]');
  const create = [...command.querySelectorAll('button')].find(button => button.textContent.includes('등록 추가'));
  const list = document.querySelector('[data-testid="registration-case-desktop-list"]');
  assert.match(list.textContent, /합성 상담 학생/);
  assert.ok(document.querySelector('[aria-label="페이지당 행 수"]'));
  await act(async () => input[Object.keys(input).find(key => key.startsWith('__reactProps'))].onChange({ target: { value: '새 합성 조건' } }));
  assert.equal(registrationReads(page).length, 1);
  assert.equal(document.querySelector('[data-registration-case-row]'), null);
  await act(async () => input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })));
  const failed = registrationReads(page).at(-1);
  assert.equal(failed.args.p_filters.search, '새 합성 조건');
  assert.equal(failed.args.p_filters.consultationOwnerId, null);
  assert.deepEqual(failed.args.p_filters.registrationScope, { subject: 'all', owner: 'mine' });
  assert.ok(command.querySelector('[role="status"]'));
  assert.ok(document.querySelector('[data-ops-list-skeleton]'));
  assert.equal(document.querySelector('[data-registration-case-row]'), null);
  assert.equal(document.querySelector('[aria-label="페이지당 행 수"]'), null);
  await act(async () => failed.reject(new Error('synthetic unavailable')));
  const feedback = command.querySelector('[role="alert"]');
  assert.match(feedback.textContent, /목록을 불러오지 못했습니다/);
  assert.doesNotMatch(feedback.textContent, /이전 조회 결과/);
  assert.equal(document.querySelectorAll('[role="alert"]').length, 1, 'there is one main read failure, not an extra row or count-conflict alert');
  assert.equal(document.querySelector('[data-registration-case-row]'), null);
  assert.equal(document.querySelector('[aria-label="페이지당 행 수"]'), null);
  assert.ok([...command.querySelectorAll('button')].find(button => button.textContent.includes('등록 추가')) === create);
  assert.ok(document.querySelector('[aria-label="상담 목록 범위"]'));
  await act(async () => command.querySelector('button[aria-label="목록 다시 불러오기"]').click());
  assert.ok(document.activeElement === input);
  const retried = registrationReads(page).at(-1);
  assert.deepEqual(retried.args, failed.args);
  assert.ok(command.querySelector('[role="status"]'));
  assert.equal(command.querySelector('[role="alert"]'), null);
  await act(async () => page.finish(page.requests.indexOf(retried), 0));
  assert.ok(document.querySelector('input[aria-label="등록 검색"]') === input);
  assert.equal(input.value, '새 합성 조건');
  assert.equal(new URLSearchParams(window.location.search).get('owner'), 'mine');
  assert.equal(window.history.state.tipsOpsTaskList.filters.search, '새 합성 조건');
  assert.match(document.body.textContent, /검색 결과가 없습니다/);
});

test('registration late list failure retains an open create draft and restores focus to its unchanged trigger', async t => {
  const page = await workspace(t, { workspace: 'registration' });
  exposeSyntheticDetailLayout(t);
  await act(async () => page.finish(page.requests.indexOf(registrationReads(page)[0]), 1, [registrationPatch(1)]));
  const search = document.querySelector('input[aria-label="등록 검색"]');
  const create = [...search.closest('[data-slot="data-table-command-row"]').querySelectorAll('button')].find(button => button.textContent.includes('등록 추가'));
  await act(async () => search[Object.keys(search).find(key => key.startsWith('__reactProps'))].onChange({ target: { value: '가상 조회' } }));
  const pending = registrationReads(page).at(-1);
  await act(async () => { create.focus(); create.click(); });
  const host = document.querySelector('[data-registration-application-host]');
  assert.equal(host?.getAttribute('data-registration-application-mode'), 'create');
  const form = host.querySelector('form');
  const body = form?.querySelector('[data-slot="scrollable-dialog-body"]');
  const footer = form?.querySelector('[data-slot="scrollable-dialog-footer"]');
  assert.ok(body && footer, 'registration fields and actions have separate scroll/layout owners');
  const submit = footer.querySelector('button[type="submit"]');
  assert.equal(submit?.form, form, 'the original native form owns the footer submit');
  assert.equal(body.contains(submit), false);
  assert.equal(host.querySelectorAll('form').length, 1);
  assert.equal(host.querySelectorAll('button[aria-label="닫기"]').length, 1);
  await act(async () => currentComponentProps('RegistrationApplicationCreate').onFormPatch({ studentName: '전송하지 않는 합성 초안' }));
  await act(async () => pending.reject(new Error('synthetic late read failure')));
  assert.ok(document.querySelector('[data-registration-application-host]') === host);
  assert.equal(currentComponentProps('RegistrationApplicationCreate').form.studentName, '전송하지 않는 합성 초안');
  assert.ok(create.isConnected);
  await act(async () => host.querySelector('button[aria-label="닫기"]').click());
  assert.ok(document.querySelector('[data-testid="ops-draft-navigation-confirm-dialog"]'));
  await settleDraftUi(() => draftAction('계속 편집'));
  assert.equal(host.querySelector('form'), form, 'continuing preserves the same native form');
  assert.equal(form.querySelector('[data-slot="scrollable-dialog-body"]'), body);
  assert.equal(submit.form, form);
  assert.equal(currentComponentProps('RegistrationApplicationCreate').form.studentName, '전송하지 않는 합성 초안');
  await act(async () => host.querySelector('button[aria-label="닫기"]').click());
  await settleDraftUi(() => draftAction('변경사항 버리기'));
  await settleDetailFocus();
  assert.equal(document.querySelector('[data-registration-application-host]'), null);
  assert.ok(document.activeElement === create, 'closing returns to the same command even while list failure remains');
  assert.ok(page.requests.every(request => /^(list_|get_|read_)|_runtime_version$/.test(request.name)), 'the synthetic draft never submits a write RPC');
  assert.equal(page.tableRequests.some(request => request.filters.some(([method]) => ['insert', 'update', 'delete', 'upsert'].includes(method))), false);
});

for (const [bookmark, aggregate] of [['waiting', 'waiting'], ['completed', 'completed'], ['closed', 'completed']]) {
  test('registration legacy bookmark retains aggregate ' + bookmark, async t => {
    const page = await workspace(t, { workspace: 'registration', search: '?flow=' + bookmark });
    assert.equal(registrationReads(page).at(-1).args.p_filters.view, aggregate);
    assert.ok(document.querySelector('[data-registration-legacy-view="' + aggregate + '"]'));
    assert.equal(document.querySelector('[data-registration-view-tab="' + aggregate + '"]'), null);
  });
}
for (const order of ['stats-first', 'page-first']) test('registration counted inquiry conflict is explicit and manual retry reloads both reads: ' + order, async t => {
  const page = await workspace(t, { workspace: 'registration', search: '?flow=inquiry' });
  supportRegistrationRetryFocus();
  const finishPage = () => page.finish(page.requests.indexOf(registrationReads(page)[0]), 0);
  if (order === 'stats-first') {
    await act(async () => finishRegistrationStats(page, 44, 'inquiry', { inquiry: 44 }));
    await act(async () => finishPage());
  } else {
    await act(async () => finishPage());
    await act(async () => finishRegistrationStats(page, 44, 'inquiry', { inquiry: 44 }));
  }
  assert.equal(document.querySelectorAll('[data-registration-case-row]').length, 0);
  assert.ok(document.querySelector('[role="tab"][aria-selected="true"]').textContent.includes('44'));
  assertNoRegistrationFalseEmpty();
  const alert = document.querySelector('[role="alert"]');
  assert.match(alert?.textContent || '', /목록.*건수.*일치하지/);
  const before = page.requests.length;
  const retry = [...alert.querySelectorAll('button')].find(button => button.textContent.includes('다시'));
  await act(async () => retry.click());
  assert.equal(document.activeElement, document.querySelector('input[type="search"]'));
  assert.deepEqual(page.requests.slice(before).filter(r => ['list_ops_task_numbered_page_v2','get_ops_task_list_stats_v2'].includes(r.name)).map(r => r.name).sort(), ['get_ops_task_list_stats_v2', 'list_ops_task_numbered_page_v2']);
  const next = registrationReads(page).at(-1);
  assert.equal(next.args.p_page, 1);
  assert.equal(next.args.p_filters.search, '');
  await act(async () => page.finish(page.requests.indexOf(next), 44, Array.from({ length: 10 }, (_, i) => registrationPatch(i + 1))));
  await act(async () => finishRegistrationStats(page, 44, 'inquiry', { inquiry: 44 }));
  for (const mirror of ['desktop', 'mobile']) assert.equal(document.querySelectorAll('[data-testid="registration-case-' + mirror + '-list"] [data-registration-case-row]').length, 10);
  assert.equal(document.querySelector('[role="alert"]'), null);
  assertNoRegistrationFalseEmpty();
});

for (const outcome of ['pending', 'failed']) test('registration empty previous stage never claims completed is empty while ' + outcome, async t => {
  const page = await workspace(t, { workspace: 'registration', search: '?flow=enrollment' });
  await act(async () => page.finish(page.requests.indexOf(registrationReads(page)[0]), 0));
  await act(async () => finishRegistrationStats(page, 0, 'enrollment'));
  const completed = registeredTab();
  await act(async () => clickTab(completed));
  const read = registrationReads(page).at(-1);
  assert.equal(read.args.p_filters.view, 'registered');
  assertNoHistoryStats(page);
  if (outcome === 'failed') await act(async () => read.reject(new Error('synthetic private timeout')));
  assertNoRegistrationFalseEmpty();
  assert.equal(document.body.textContent.includes('synthetic private timeout'), false);
  const feedback = document.querySelector('[data-slot="data-table-command-row"]');
  assert.match(feedback.textContent, outcome === 'pending' ? /목록을 불러오고/ : /불러오지 못했습니다/);
});

for (const scope of ['empty', 'search', 'mine']) test('registration legitimate empty scope remains explained: ' + scope, async t => {
  const page = await workspace(t, { workspace: 'registration', search: scope === 'mine' ? '?flow=consultation_requested' : '?flow=registered' });
  if (scope === 'search') {
    const input = document.querySelector('input[type="search"]');
    await act(async () => input[Object.keys(input).find(key => key.startsWith('__reactProps'))].onChange({ target: { value: '일치없음' } }));
    await act(async () => input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })));
    assert.equal(registrationReads(page).at(-1).args.p_filters.search, '일치없음');
  }
  const read = registrationReads(page).at(-1);
  await act(async () => page.finish(page.requests.indexOf(read), 0));
  if (scope === 'mine') {
    await act(async () => finishRegistrationStats(page, 0, read.args.p_filters.view,
      { consultation_requested: 6, registered: 44 }, { consultationMine: 0, consultationAll: 6 }));
  }
  assertNoHistoryStats(page);
  assert.equal(document.querySelector('[role="alert"]'), null);
  assert.match(document.body.textContent, scope === 'mine' ? /내 담당 상담 신청이 없습니다/ : scope === 'search' ? /검색 결과가 없습니다/ : /등록 완료 단계에 등록 업무가 없습니다/);
});

for (const tracks of ['missing', 'wrong-stage']) test('registration nonempty page with no presentable completed track reports conflict: ' + tracks, async t => {
  const page = await workspace(t, { workspace: 'registration', search: '?flow=registered' });
  const patch = registrationPatch(1, '합성 범위 불일치');
  if (tracks === 'missing') patch.registrationTracks = [];
  await act(async () => page.finish(page.requests.indexOf(registrationReads(page)[0]), 1, [patch]));
  assertNoRegistrationFalseEmpty();
  assert.match(document.querySelector('[role="alert"]')?.textContent || '', /목록.*건수.*일치하지/);
  assert.equal(registrationReads(page).length, 1, 'never auto-retry a conflicting page');
});

test('registration late previous stats and rejected page cannot create a count conflict for a valid empty scope', async t => {
  const page = await workspace(t, { workspace: 'registration', search: '?flow=inquiry' });
  const oldPage = registrationReads(page)[0];
  const oldStats = registrationReads(page, 'get_ops_task_list_stats_v2')[0];
  await act(async () => clickTab([...document.querySelectorAll('[role="tab"]')].find(tab => tab.textContent === '등록 신청')));
  const nextPage = registrationReads(page).at(-1);
  await act(async () => page.finish(page.requests.indexOf(nextPage), 0));
  await act(async () => finishRegistrationStats(page, 0, 'enrollment'));
  await act(async () => {
    oldStats.resolve({ error: null, data: { total: 44, byView: { inquiry: 44 }, metrics: {}, facets: {} } });
    oldPage.reject(new Error('obsolete private failure'));
  });
  assert.equal(document.querySelector('[role="alert"]'), null);
  assert.match(document.body.textContent, /등록 신청 단계에 등록 업무가 없습니다/);
  assert.equal(document.body.textContent.includes('obsolete private failure'), false);
});

test('registration registered 44 parents paginate 15 rows without including terminal siblings across resize', async t => {
  const page = await workspace(t, { workspace: 'registration', search: '?flow=enrollment' });
  await act(async () => page.finish(page.requests.indexOf(registrationReads(page)[0]), 0));
  await act(async () => finishRegistrationStats(page, 0, 'enrollment'));
  await act(async () => clickTab(registeredTab()));
  assert.equal(document.querySelector('[aria-label="페이지당 행 수"]'), null);
  await act(async () => page.finish(page.requests.indexOf(registrationReads(page).at(-1)), 0));
  await act(async () => currentComponentProps('DataTablePagination').onPageSizeChange(15));
  const read = registrationReads(page).at(-1);
  assert.equal(read.args.p_page, 1); assert.equal(read.args.p_page_size, 15);
  const patches = Array.from({ length: 15 }, (_, i) => completedPatch(i + 1));
  patches[0].registrationTracks[1] = { ...patches[0].registrationTracks[1], status: 'inquiry_closed', workflowStatus: 'inquiry_only' };
  await act(async () => page.finish(page.requests.indexOf(read), 44, patches));
  assertNoHistoryStats(page);
  const next = () => document.querySelector('button[aria-label="다음 페이지"]');
  const assertPage = n => {
    const pagination = currentComponentProps('DataTablePagination');
    assert.equal(pagination.page, n);
    assert.equal(pagination.totalCount, null);
    assert.equal(pagination.hasNextPage, n < 3);
    assert.equal(next().disabled, n === 3);
    assert.match(document.querySelector('[aria-current="page"]').textContent, new RegExp(n + '페이지'));
    assert.doesNotMatch(document.body.textContent, /44건/);
  };
  for (const width of [390, 1200]) {
    Object.defineProperty(window, 'innerWidth', { value: width, configurable: true });
    await act(async () => window.dispatchEvent(new window.Event('resize')));
    for (const mirror of ['desktop', 'mobile']) assert.equal(document.querySelectorAll('[data-testid="registration-case-' + mirror + '-list"] [data-registration-case-row]').length, 15);
    assertPage(1);
    const list = document.querySelector('[data-testid="registration-case-mobile-list"]');
    assert.equal(list.querySelectorAll('[data-registration-subject-anchor]').length, 15);
    assert.doesNotMatch(list.textContent, /문의만|미등록/);
    assert.equal(document.querySelector('[role="alert"]'), null);
  }
  assert.equal(registrationReads(page).at(-1), read, 'viewport alone makes no new read');
  await act(async () => next().click());
  const middle = registrationReads(page).at(-1);
  assert.equal(middle.args.p_page, 2);
  await act(async () => page.finish(page.requests.indexOf(middle), 44, Array.from({ length: 15 }, (_, i) => completedPatch(i + 16))));
  assertPage(2);
  assert.equal(document.querySelectorAll('[data-registration-case-row]').length, 15);
  await act(async () => next().click());
  const last = registrationReads(page).at(-1);
  await act(async () => page.finish(page.requests.indexOf(last), 44, Array.from({ length: 14 }, (_, i) => completedPatch(i + 31))));
  assertPage(3);
  assert.equal(last.args.p_page, 3);
  assert.equal(document.querySelectorAll('[data-registration-case-row]').length, 14);
  assert.match(document.body.textContent, /합성 완료 44/);
  assertNoHistoryStats(page);
});

test('registration count conflict retry can confirm a genuinely empty counted inquiry scope', async t => {
  const page = await workspace(t, { workspace: 'registration', search: '?flow=inquiry' });
  supportRegistrationRetryFocus();
  await act(async () => finishRegistrationStats(page, 44, 'inquiry', { inquiry: 44 }));
  await act(async () => page.finish(page.requests.indexOf(registrationReads(page)[0]), 0));
  const retry = [...document.querySelector('[role="alert"]').querySelectorAll('button')].find(button => button.textContent.includes('다시'));
  await act(async () => retry.click());
  await act(async () => finishRegistrationStats(page, 0, 'inquiry', { inquiry: 0 }));
  await act(async () => page.finish(page.requests.indexOf(registrationReads(page).at(-1)), 0));
  assert.equal(document.querySelector('[role="alert"]'), null);
  assert.match(document.body.textContent, /문의 단계에 등록 업무가 없습니다/);
  assert.equal(document.querySelector('[role="tab"][aria-selected="true"]').textContent, '문의');
});

test('registration first-read permission failure remains an error on uncounted history', async t => {
  const page = await workspace(t, { workspace: 'registration', search: '?flow=registered', viewerRole: 'teacher' });
  assertNoHistoryStats(page);
  await act(async () => registrationReads(page)[0].resolve({ data: null, error: { code: '42501', message: 'private denied' } }));
  assert.match(document.querySelector('[role="alert"]')?.textContent || '', /목록을 불러오지 못했습니다/);
  assertNoRegistrationFalseEmpty();
  assert.equal(document.body.textContent.includes('private denied'), false);
  assert.equal(registrationReads(page).length, 1);
});


const completedLabelRows = {
  classes: [{ id: id(800), name: '합성 완료 수업 A', subject: '영어', grade: '중1', teacher: '합성 교사', room: '101', textbook_ids: [id(901)], status: 'active' }],
  profiles: [{ id: id(900), name: '합성 교사', role: 'teacher', email: 'teacher@synthetic.invalid', login_id: 'synthetic' }],
  textbooks: [{ id: id(901), title: '합성 교재', status: 'active' }],
  teacher_catalogs: [{ id: id(902), name: '합성 교사', subjects: ['영어'], is_visible: true, sort_order: 1, profile_id: id(900), account_email: 'teacher@synthetic.invalid' }],
  academic_schools: [{ id: id(903), name: '합성 학교', category: 'middle', sort_order: 1 }],
};
async function completedLabelPage(t, options = {}) {
  const page = await workspace(t, { workspace: 'registration', search: '?flow=registered', deferTables: true, pendingRpcNames: ['registration_subject_tracks_runtime_version'], ...options });
  supportRegistrationRetryFocus();
  assert.deepEqual(page.tableRequests, [], 'wait for the authorized rows before reading labels');
  assertNoHistoryStats(page);
  const patch = registrationPatch(1, '합성 완료 학생');
  patch.registrationTracks = [{ ...patch.registrationTracks[0], status: 'registered', workflowStatus: 'registered', directorName: '기록된 책임자', enrollmentDetailRows: [{
    id: null, classId: id(800), sortOrder: 0, textbookId: id(901), textbookIds: [id(901)], classStartDate: null, classStartSessionKey: null, classStartLessonSessionId: null, classStartSession: null, classStartSourceObservationId: null,
  }] }];
  await act(async () => {
    page.finish(page.requests.findIndex(r => r.name === 'list_ops_task_numbered_page_v2'), options.pageTotal ?? 1, [patch]);
    for (const r of page.requests) {
      if (r.name === 'registration_subject_tracks_runtime_version' || r.name === 'registration_observation_runtime_version') r.resolve({ error: null, data: 1 });
    }
  });
  return { ...page, completedPatch: patch };
}
function assertCompletedClassLabel(label) {
  for (const mode of ['desktop', 'mobile']) {
    const list = document.querySelector(`[data-testid="registration-case-${mode}-list"]`);
    assert.ok(list);
    assert.ok(list.textContent.includes(label), list.textContent);
    assert.ok(list.textContent.includes('기록된 책임자'));
  }
}
for (const textbookOutcome of ['pending', 'failure']) test(`008 completed class label survives unrelated textbooks ${textbookOutcome}`, async t => {
  const page = await completedLabelPage(t);
  await act(async () => {
    for (const request of page.tableRequests) {
      if (request.table !== 'textbooks') request.resolve({ data: completedLabelRows[request.table], error: null });
      else if (textbookOutcome === 'failure') request.resolve({ data: null, error: { code: 'XX000', message: 'synthetic textbook unavailable' } });
    }
  });
  assertCompletedClassLabel('합성 완료 수업 A');
  assert.deepEqual(page.tableRequests.map(r => r.table), ['classes']);
  assert.equal(document.body.textContent.includes('수업 정보 확인 필요'), false);
});


test('008 classes failure is explicit and retry reads only classes with focus retained', async t => {
  const page = await completedLabelPage(t);
  await act(async () => page.tableRequests[0].resolve({ data: null, error: new Error('synthetic classes unavailable') }));
  assertCompletedClassLabel('수업 정보 확인 필요');
  const retry = [...document.querySelectorAll('button')].find(b => b.textContent === '수업명 다시 불러오기');
  assert.ok(retry);
  await act(async () => { retry.focus(); retry.click(); });
  assert.equal(document.activeElement?.getAttribute('type'), 'search');
  assert.deepEqual(page.tableRequests.map(r => r.table), ['classes', 'classes']);
  await act(async () => page.tableRequests[1].resolve({ data: completedLabelRows.classes, error: null }));
  assertCompletedClassLabel('합성 완료 수업 A');
  assert.equal(document.body.textContent.includes('수업명을 불러오지 못했습니다.'), false);
  assert.equal(document.activeElement?.getAttribute('type'), 'search');
});

for (const outcome of ['success', 'failure']) test(`008 late completed classes ${outcome} cannot replace enrollment options`, async t => {
  const page = await completedLabelPage(t);
  const oldClasses = page.tableRequests[0];
  await act(async () => clickTab(document.querySelector('[data-registration-view-tab="enrollment"]')));
  assert.ok(oldClasses.filters.find(([op]) => op === 'abortSignal')[1].aborted);
  assert.equal(page.tableRequests.length, 1);
  const enrollment = { ...page.completedPatch, registrationTracks: page.completedPatch.registrationTracks.map(track => ({
    ...track, status: 'enrollment_decided', workflowStatus: 'enrollment_requested',
  })) };
  await act(async () => page.finish(page.requests.indexOf(registrationReads(page).at(-1)), 1, [enrollment]));
  const full = page.tableRequests.slice(1);
  assert.deepEqual(full.map(r => r.table).sort(), ['classes', 'textbooks']);
  for (const request of full) {
    assert.deepEqual(request.filters.find(([op]) => op === 'in'), ['in', 'id', [id(request.table === 'classes' ? 800 : 901)]]);
  }
  await act(async () => { for (const r of full) r.resolve({ data: r.table === 'classes' ? [{ ...completedLabelRows.classes[0], name: '현재 수강 수업' }] : completedLabelRows[r.table], error: null }); });
  const assertEnrollment = () => {
    const row = document.querySelector('[data-registration-case-row]');
    assert.match(row.textContent, /현재 수강 수업/);
    assert.match(row.textContent, /합성 교재/);
    assert.doesNotMatch(row.textContent, /오래된 완료 수업/);
  };
  assertEnrollment();
  await act(async () => oldClasses.resolve(outcome === 'success' ? { data: [{ ...completedLabelRows.classes[0], name: '오래된 완료 수업' }], error: null } : { data: null, error: new Error('old classes failure') }));
  assertEnrollment();
  assert.equal(document.body.textContent.includes('수업명을 불러오지 못했습니다.'), false);
  await act(async () => clickTab(document.querySelector('[data-registration-view-tab="registered"]')));
  await act(async () => page.finish(page.requests.indexOf(registrationReads(page).at(-1)), 1, [page.completedPatch]));
  const fresh = page.tableRequests.at(-1);
  assert.notEqual(fresh, oldClasses);
  assert.equal(fresh.table, 'classes');
  await act(async () => {
    fresh.resolve({ data: completedLabelRows.classes, error: null });
  });
  assert.equal(currentComponentProps('RegistrationCaseList').classes[0].label, '합성 완료 수업 A');
});

for (const outcome of ['success', 'failure']) for (const actorChange of [{ viewerId: 'actor-b' }, { viewerRole: 'teacher' }]) test('008 actor or role replacement ignores old class ' + outcome + ': ' + JSON.stringify(actorChange), async t => {
  const page = await completedLabelPage(t);
  const old = page.tableRequests[0];
  await page.render(actorChange);
  assert.ok(old.filters.find(([op]) => op === 'abortSignal')[1].aborted);
  await act(async () => page.finish(page.requests.indexOf(registrationReads(page).at(-1)), 1, [page.completedPatch]));
  if (!actorChange.viewerRole) {
    const fresh = page.tableRequests.at(-1);
    assert.notEqual(fresh, old);
    await act(async () => fresh.resolve({ data: [{ ...completedLabelRows.classes[0], name: '새 사용자 수업' }], error: null }));
    assertCompletedClassLabel('새 사용자 수업');
  } else {
    assert.equal(page.tableRequests.length, 1, 'the teacher must never read raw classes');
    assertCompletedClassLabel('수업 정보 확인 필요');
  }
  await act(async () => old.resolve(outcome === 'success' ? { data: [{ ...completedLabelRows.classes[0], name: '이전 사용자 수업' }], error: null } : { data: null, error: new Error('old actor failure') }));
  assertCompletedClassLabel(actorChange.viewerRole ? '수업 정보 확인 필요' : '새 사용자 수업');
  assert.doesNotMatch(document.body.textContent, /이전 사용자 수업|수업명을 불러오지 못했습니다/);
});


for (const outcome of ['pending', 'failure']) test(`008 completed class labels remain cached without exposing rows under enrollment ${outcome}`, async t => {
  const page = await completedLabelPage(t);
  await act(async () => page.tableRequests[0].resolve({ data: completedLabelRows.classes, error: null }));
  assertCompletedClassLabel('합성 완료 수업 A');
  await act(async () => clickTab(document.querySelector('[data-registration-view-tab="enrollment"]')));
  if (outcome === 'failure') await act(async () => page.requests.findLast(r => r.name === 'list_ops_task_numbered_page_v2').resolve({ data: null, error: new Error('next page unavailable') }));
  assert.equal(document.querySelector('[data-registration-case-row]'), null);
  assert.doesNotMatch(document.body.textContent, /합성 완료 수업 A/);
  assert.equal(Boolean(document.querySelector('[data-ops-list-skeleton]')), outcome === 'pending');
  await act(async () => clickTab(document.querySelector('[data-registration-view-tab="registered"]')));
  const read = registrationReads(page).at(-1);
  await act(async () => page.finish(page.requests.indexOf(read), 1, [page.completedPatch]));
  assertCompletedClassLabel('합성 완료 수업 A');
  assert.deepEqual(page.tableRequests.map(r => r.table), ['classes'], 'the same actor and IDs reuse accepted labels on a return without refresh');
});

test('008 same-view refresh retains loaded class catalog through failure then retries', async t => {
  const page = await completedLabelPage(t);
  await act(async () => page.tableRequests[0].resolve({ data: completedLabelRows.classes, error: null }));
  assertCompletedClassLabel('합성 완료 수업 A');
  // History has no count RPC. An unpresentable parent still requires the same
  // explicit reload, which must refresh an already accepted set of labels.
  await act(async () => currentComponentProps('DataTablePagination').onPageChange(1));
  assert.equal(registrationReads(page).length, 2);
  await act(async () => page.finish(page.requests.indexOf(registrationReads(page).at(-1)), 1, [registrationPatch(1)]));
  assert.match(document.querySelector('[role="alert"]')?.textContent || '', /목록.*건수.*일치하지/);
  const reload = [...document.querySelectorAll('button')].find(b => b.textContent === '다시 조회');
  assert.ok(reload);
  await act(async () => reload.click());
  await act(async () => page.finish(page.requests.findLastIndex(r => r.name === 'list_ops_task_numbered_page_v2'), 1, [page.completedPatch]));
  assert.equal(currentComponentProps('RegistrationCaseList').classes[0].label, '합성 완료 수업 A');
  assert.deepEqual(page.tableRequests.map(r => r.table), ['classes', 'classes']);
  await act(async () => page.tableRequests[1].resolve({ data: null, error: new Error('refresh unavailable') }));
  assert.equal(currentComponentProps('RegistrationCaseList').classes[0].label, '합성 완료 수업 A');
  const retry = [...document.querySelectorAll('button')].find(b => b.textContent === '수업명 다시 불러오기');
  assert.ok(retry);
  await act(async () => retry.click());
  await act(async () => page.tableRequests[2].resolve({ data: [{ ...completedLabelRows.classes[0], name: '갱신된 합성 수업' }], error: null }));
  assert.equal(currentComponentProps('RegistrationCaseList').classes[0].label, '갱신된 합성 수업');
});


test('008 opening registration create still requests the full catalog and ignores late list-only classes', async t => {
  const page = await completedLabelPage(t);
  const oldClasses = page.tableRequests[0];
  const create = [...document.querySelectorAll('button')].find(b => b.textContent === '등록 추가');
  assert.ok(create, [...document.querySelectorAll('button')].map(b => b.textContent).join('|'));
  await act(async () => create.click());
  const full = page.tableRequests.slice(1);
  assert.equal(currentComponentProps('RegistrationApplicationCreate').catalogStatus, 'loading');
  assert.deepEqual(full.map(r => r.table).sort(), ['academic_schools', 'classes', 'profiles', 'teacher_catalogs']);
  await act(async () => { for (const r of full) r.resolve({ data: r.table === 'classes' ? [{ ...completedLabelRows.classes[0], name: '등록 화면 수업' }] : completedLabelRows[r.table], error: null }); });
  assert.equal(full.some(r => r.table === 'textbooks'), false, 'the editor reads books on demand');
  const form = currentComponentProps('RegistrationApplicationCreate');
  assert.equal(form.catalogStatus, 'ready');
  assert.equal(form.schools[0].name, '합성 학교');
  await act(async () => oldClasses.resolve({ data: [{ ...completedLabelRows.classes[0], name: '늦은 목록 수업' }], error: null }));
  assert.equal(currentComponentProps('RegistrationApplicationCreate').catalogStatus, 'ready');
  assert.equal(currentComponentProps('RegistrationApplicationCreate').schools[0].name, '합성 학교');
  assert.equal(page.requests.some(r => /^(create|save|set|update|delete)_/.test(r.name)), false);
});


function generalStatsReads(page) { return page.requests.filter(r => r.name === statsRpc(page.props.workspace)); }
function generalPageReads(page) { return page.requests.filter(r => r.name === listRpc(page.props.workspace)); }
for (const kind of ['transfer', 'withdrawal']) test(`ops auxiliary stats recovery: ${kind} reports stats failure after a successful primary page`, async t => {
  // The real service receives only this file's deferred Supabase transport.
  // Fail immediately if an unexpected code path tries a real network request.
  const originalFetch = globalThis.fetch;
  let networkCalls = 0;
  globalThis.fetch = () => { networkCalls += 1; throw new Error('unexpected external request in isolated stats fixture'); };
  t.after(() => { globalThis.fetch = originalFetch; });
  const page = await workspace(t, { workspace: kind });
  const primary = generalPageReads(page)[0];
  const stats = generalStatsReads(page)[0];
  assert.ok(primary, 'real numbered primary read starts');
  assert.ok(stats, 'independent stats read starts');
  await act(async () => page.finish(page.requests.indexOf(primary), 2, [operationPatch(kind, '합성 보존 행 A'), operationPatch(kind, '합성 보존 행 B')]));
  await act(async () => stats.resolve({ data: null, error: { code: 'XX000', message: 'SYNTHETIC_PRIVATE_STATS_FAILURE' } }));
  assert.match(document.body.textContent, /합성 보존 행 A/);
  assert.match(document.body.textContent, /합성 보존 행 B/);
  assert.equal(generalPageReads(page).length, 1, 'stats failure must not replay the successful primary read');
  assert.equal(networkCalls, 0);
  assert.deepEqual(page.requests.filter(request => !['list_ops_task_numbered_page_v2', 'get_ops_task_list_stats_v2'].includes(request.name)).map(request => request.name), [], 'this read-only recovery starts no writes or extra permission requests');
  assert.doesNotMatch(document.body.textContent, /SYNTHETIC_PRIVATE_STATS_FAILURE/);
  const alert = [...document.querySelectorAll('[role="alert"]')].find(node => node.textContent.includes('건수와 필터 선택 정보를 불러오지 못했습니다.'));
  assert.ok(alert, 'successful primary rows need a separate visible warning when their supplemental stats fail');
  assert.ok([...alert.querySelectorAll('button')].some(button => button.getAttribute('aria-label') === '집계 다시 불러오기'), 'failed stats provide their own retry action');
});
const operationStatsWarning = '건수와 필터 선택 정보를 불러오지 못했습니다.';
const operationStatsPending = '건수와 필터 선택 정보를 불러오는 중입니다.';
function operationStatsAlert() {
  return [...document.querySelectorAll('[role="alert"]')].find(node => node.textContent.includes(operationStatsWarning));
}
function operationStatsRetry() {
  const retry = [...document.querySelectorAll('button')].find(button => button.getAttribute('aria-label') === '집계 다시 불러오기');
  assert.ok(retry, 'real supplemental retry button');
  return retry;
}
function operationApplicantTab() {
  const tab = [...document.querySelectorAll('[role="tab"]')].find(node => node.textContent.startsWith('신청'));
  assert.ok(tab, 'real operation applicant tab');
  return tab;
}
async function failOperationStats(read) {
  await act(async () => read.resolve({ data: null, error: { code: 'XX000', message: 'SYNTHETIC_PRIVATE_STATS_FAILURE' } }));
}
async function acceptOperationStats(read, total = 12, facets = {}) {
  await act(async () => read.resolve({ error: null, data: { total, byStatus: { requested: total }, byView: { applicant: total, operations: 0, closed: 0 }, metrics: {}, facets } }));
}
function assertOnlyOperationReads(page) {
  assert.deepEqual(page.requests.filter(request => !['list_ops_task_numbered_page_v2', 'get_ops_task_list_stats_v2'].includes(request.name)).map(request => request.name), [], 'recovery starts no writes or extra permission RPCs');
}
async function changeOperationSearch(search, value) {
  await act(async () => search[Object.keys(search).find(key => key.startsWith('__reactProps'))].onChange({ target: { value } }));
}
async function restoreOperationStatsPage(t, kind) {
  const { createDefaultOpsTaskPageFilters } = modules(null)('src/features/tasks/ops-task-service.ts');
  const filters = { ...createDefaultOpsTaskPageFilters(kind, 'actor-a'), search: '합성 검색', subject: '수학', teacher: '합성 담당', filterColumn: 'student' };
  const page = await workspace(t, { workspace: kind, historyState: { tipsOpsTaskList: {
    version: 1, actorScope: '["actor-a","staff"]', pathname: `/admin/${kind}`, filters, page: 2, pageSize: 10, scrollY: 0,
  } } });
  const primary = generalPageReads(page)[0];
  assert.deepEqual(primary.args.p_filters, filters);
  assert.equal(primary.args.p_page, 2);
  await act(async () => page.finish(page.requests.indexOf(primary), 12, [operationPatch(kind, '합성 보존 행 A'), operationPatch(kind, '합성 보존 행 B')]));
  return { page, filters, search: document.querySelector(`input[aria-label="${kind === 'transfer' ? '전반' : '퇴원'} 검색"]`) };
}
for (const kind of ['transfer', 'withdrawal']) test(`ops auxiliary stats recovery: ${kind} retries only stats once and preserves restored controls page and focus`, async t => {
  const { page, filters, search } = await restoreOperationStatsPage(t, kind);
  assert.ok(search);
  assert.equal(search.value, filters.search);
  assert.equal(operationApplicantTab().getAttribute('aria-label'), '신청 건수 확인 중');
  assert.ok([...document.querySelectorAll('[role="status"]')].some(node => node.textContent.includes(operationStatsPending)));
  const failedStats = generalStatsReads(page).at(-1);
  const initialStatsCount = generalStatsReads(page).length;
  await failOperationStats(failedStats);
  assert.equal(operationApplicantTab().getAttribute('aria-label'), '신청 건수 확인 불가');
  const labels = () => ['과목 필터', '선생님 필터'].map(label => {
    const control = document.querySelector(`[role="combobox"][aria-label="${label}"]`);
    assert.ok(control, `real ${label} control remains available`);
    return control.textContent;
  });
  assert.deepEqual(labels(), ['수학', '합성 담당'], 'unavailable facets must not relabel selected values as all');
  const retry = operationStatsRetry();
  retry.focus();
  await act(async () => { retry.click(); retry.click(); });
  assert.equal(generalStatsReads(page).length, initialStatsCount + 1, 'same-tick repeated activation owns only one stats read');
  assert.equal(generalPageReads(page).length, 1, 'dedicated stats retry never replays primary');
  assert.deepEqual(generalStatsReads(page).at(-1).args, failedStats.args);
  assert.equal(document.activeElement, search, 'shared feedback returns focus before the pending retry replaces its button');
  assert.equal(retry.isConnected, false, 'pending feedback replaces the retry inside the fixed command lane');
  assert.equal(search.value, filters.search);
  assert.ok(document.querySelector('[aria-label="2 페이지"][aria-current="page"]'));
  assert.match(document.body.textContent, /합성 보존 행 A/);
  await acceptOperationStats(generalStatsReads(page).at(-1));
  assert.equal(operationStatsAlert(), undefined);
  assert.equal(document.activeElement, search, 'successful retry preserves focus on the stable search');
  assert.equal(operationApplicantTab().getAttribute('aria-label'), '신청 12건');
  assert.equal(search.value, filters.search);
  assert.deepEqual(labels(), ['수학', '합성 담당']);
  assert.equal(generalPageReads(page).length, 1);
  assertOnlyOperationReads(page);
});
for (const kind of ['transfer', 'withdrawal']) test(`ops auxiliary stats recovery: ${kind} retains known stats when returning to the same criteria fails`, async t => {
  const { page, search } = await restoreOperationStatsPage(t, kind);
  await acceptOperationStats(generalStatsReads(page).at(-1), 12, { subject: [{ value: '수학', label: '수학', count: 12 }], teacher: [{ value: '합성 담당', label: '합성 담당', count: 12 }] });
  page.load('src/features/tasks/ops-task-service.ts').clearOpsTaskPageStatsCache();
  await changeOperationSearch(search, '임시 합성 검색');
  await changeOperationSearch(search, '합성 검색');
  assert.equal(operationApplicantTab().getAttribute('aria-label'), '신청 12건', 'same criteria retain the last accepted stats while refreshing');
  assert.match(document.body.textContent, /이전 집계를 표시합니다/);
  const primary = generalPageReads(page).at(-1);
  await act(async () => page.finish(page.requests.indexOf(primary), 12, [operationPatch(kind, '합성 보존 행 A'), operationPatch(kind, '합성 보존 행 B')]));
  await failOperationStats(generalStatsReads(page).at(-1));
  assert.match(operationStatsAlert().textContent, /이전 집계를 표시합니다/);
  assert.equal(operationApplicantTab().getAttribute('aria-label'), '신청 12건');
  assert.equal(search.value, '합성 검색');
  const primaryCount = generalPageReads(page).length;
  const retry = operationStatsRetry();
  await act(async () => retry.click());
  const otherFocusedControl = operationApplicantTab();
  otherFocusedControl.focus();
  await acceptOperationStats(generalStatsReads(page).at(-1), 13);
  assert.equal(document.activeElement, otherFocusedControl, 'settled stats never steal focus from another active control');
  assert.equal(operationApplicantTab().getAttribute('aria-label'), '신청 13건');
  assert.equal(generalPageReads(page).length, primaryCount);
  assertOnlyOperationReads(page);
});
for (const kind of ['transfer', 'withdrawal']) for (const primaryOutcome of ['empty', 'failed']) test(`ops auxiliary stats recovery: ${kind} keeps ${primaryOutcome} primary distinct from successful zero stats`, async t => {
  const page = await workspace(t, { workspace: kind });
  const primary = generalPageReads(page)[0];
  if (primaryOutcome === 'empty') await act(async () => page.finish(page.requests.indexOf(primary), 0));
  else await act(async () => primary.resolve({ data: null, error: { code: 'XX000', message: 'SYNTHETIC_PRIMARY_FAILURE' } }));
  await acceptOperationStats(generalStatsReads(page)[0], 0);
  assert.equal(operationStatsAlert(), undefined);
  assert.doesNotMatch(document.body.textContent, new RegExp(operationStatsPending));
  assert.equal(operationApplicantTab().getAttribute('aria-label'), '신청', 'accepted zero is not an unknown count');
  assert.equal(operationApplicantTab().textContent.includes('—'), false);
  const primaryAlert = [...document.querySelectorAll('[role="alert"]')].find(node => node.textContent.includes('목록을 불러오지 못했습니다.'));
  assert.equal(Boolean(primaryAlert), primaryOutcome === 'failed');
  assert.equal([...document.querySelectorAll('button')].some(button => button.getAttribute('aria-label') === '집계 다시 불러오기'), false);
  assertOnlyOperationReads(page);
});
for (const kind of ['transfer', 'withdrawal']) for (const lateOutcome of ['success', 'failure']) test(`ops auxiliary stats recovery: ${kind} excludes cancelled ${lateOutcome} after a search scope change`, async t => {
  const { page, search } = await restoreOperationStatsPage(t, kind);
  await acceptOperationStats(generalStatsReads(page).at(-1), 12);
  page.load('src/features/tasks/ops-task-service.ts').clearOpsTaskPageStatsCache();
  await changeOperationSearch(search, '이전 합성 검색');
  const oldStats = generalStatsReads(page).at(-1);
  const oldPrimary = generalPageReads(page).at(-1);
  await changeOperationSearch(search, '다른 합성 검색');
  const nextStats = generalStatsReads(page).at(-1);
  assert.notEqual(nextStats, oldStats);
  assert.equal(oldStats.signal.aborted, true);
  assert.equal(nextStats.args.p_filters.search, '다른 합성 검색');
  assert.equal(operationApplicantTab().getAttribute('aria-label'), '신청 건수 확인 중', 'a new criteria scope never borrows the former count');
  const nextPrimary = generalPageReads(page).at(-1);
  await act(async () => page.finish(page.requests.indexOf(nextPrimary), 1, [operationPatch(kind, '새 합성 행')]));
  await acceptOperationStats(nextStats, 1);
  if (lateOutcome === 'success') await acceptOperationStats(oldStats, 999, { subject: [{ value: '오래된 과목', label: '오래된 과목', count: 999 }] });
  else await failOperationStats(oldStats);
  await act(async () => page.finish(page.requests.indexOf(oldPrimary), 12, [operationPatch(kind, '오래된 합성 행')]));
  assert.equal(operationStatsAlert(), undefined);
  assert.equal(operationApplicantTab().getAttribute('aria-label'), '신청 1건');
  assert.equal(search.value, '다른 합성 검색');
  assert.doesNotMatch(document.body.textContent, /999|오래된 과목|오래된 합성 행|SYNTHETIC_PRIVATE_STATS_FAILURE/);
  assert.match(document.body.textContent, /새 합성 행/);
  assertOnlyOperationReads(page);
});
for (const kind of ['transfer', 'withdrawal']) test(`ops auxiliary stats recovery: ${kind} detaches an old role stats failure without new writes`, async t => {
  const page = await workspace(t, { workspace: kind });
  const oldStats = generalStatsReads(page)[0];
  await page.render({ viewerRole: 'teacher' });
  assert.equal(oldStats.signal.aborted, true);
  const freshStats = generalStatsReads(page).at(-1);
  assert.notEqual(freshStats, oldStats);
  const primary = generalPageReads(page).at(-1);
  await act(async () => page.finish(page.requests.indexOf(primary), 1, [operationPatch(kind, '합성 교사 조회 행')]));
  await acceptOperationStats(freshStats, 1);
  await failOperationStats(oldStats);
  assert.equal(operationStatsAlert(), undefined);
  assert.equal(operationApplicantTab().getAttribute('aria-label'), '신청 1건');
  assert.match(document.body.textContent, /합성 교사 조회 행/);
  assertOnlyOperationReads(page);
});
for (const { kind, denial } of [
  { kind: 'transfer', denial: { code: '42501', message: 'SYNTHETIC_DENIED' } },
  { kind: 'withdrawal', denial: { status: 403, message: 'SYNTHETIC_FORBIDDEN' } },
]) test(`ops auxiliary stats recovery: ${kind} removes stats retry after teacher primary denial ${denial.code || denial.status} and recovers for a new actor`, async t => {
  const page = await workspace(t, { workspace: kind, viewerRole: 'teacher' });
  const primary = generalPageReads(page)[0];
  const stats = generalStatsReads(page)[0];
  await failOperationStats(stats);
  assert.ok(operationStatsAlert(), 'stats error is visible before the primary permission result');
  assert.ok(operationStatsRetry());
  await act(async () => primary.resolve({ data: null, error: denial }));
  const statsCountAfterDenial = generalStatsReads(page).length;
  assert.equal(operationStatsAlert(), undefined, 'permission denial removes the supplemental recovery surface');
  assert.equal([...document.querySelectorAll('button')].some(button => button.getAttribute('aria-label') === '집계 다시 불러오기'), false, 'a denied viewer has no stats retry click path');
  assert.doesNotMatch(document.body.textContent, new RegExp(`${operationStatsWarning}|${operationStatsPending}`));
  assert.ok([...document.querySelectorAll('[role="alert"]')].some(node => node.textContent.includes('목록을 불러오지 못했습니다.')), 'the primary permission failure remains visible');
  await page.render();
  assert.equal(generalStatsReads(page).length, statsCountAfterDenial, 'the denied actor cannot restart supplemental reads on render');
  await page.render({ viewerId: 'actor-b' });
  const freshStats = generalStatsReads(page).at(-1);
  const freshPrimary = generalPageReads(page).at(-1);
  assert.notEqual(freshStats, stats, 'the new authenticated owner receives its own stats read');
  assert.notEqual(freshPrimary, primary);
  await act(async () => page.finish(page.requests.indexOf(freshPrimary), 1, [operationPatch(kind, '새 계정 합성 조회 행')]));
  await acceptOperationStats(freshStats, 1);
  assert.equal(operationStatsAlert(), undefined);
  assert.equal(operationApplicantTab().getAttribute('aria-label'), '신청 1건');
  assert.match(document.body.textContent, /새 계정 합성 조회 행/);
  assert.doesNotMatch(document.body.textContent, /SYNTHETIC_DENIED|SYNTHETIC_FORBIDDEN|SYNTHETIC_PRIVATE_STATS_FAILURE/);
  assertOnlyOperationReads(page);
});
async function acceptGeneralStats(read, total = 40) {
  await act(async () => read.resolve({ error: null, data: { total, byStatus: { requested: total }, byView: { inbox: total, sent: 0, completed: 0 }, metrics: {}, facets: {} } }));
}
async function clickGeneralSort(label) {
  const button = document.querySelector(`button[aria-label="${label} 정렬"]`);
  assert.ok(button, 'real general sort button');
  await act(async () => button.click());
}
for (const initiallyPending of [false, true]) test(`general stats survive sort-only transitions with initial stats ${initiallyPending ? 'pending' : 'ready'}`, async t => {
  const page = await workspace(t);
  const firstStats = generalStatsReads(page)[0];
  await act(async () => page.finish(page.requests.indexOf(generalPageReads(page)[0]), 40));
  if (!initiallyPending) await acceptGeneralStats(firstStats);
  const countTab = () => [...document.querySelectorAll('[role="tab"]')].find(tab => tab.textContent.startsWith('받은함'))?.textContent;
  if (!initiallyPending) assert.equal(countTab(), '받은함40');
  const page2 = document.querySelector('button[aria-label="2 페이지"]');
  await act(async () => page2.click());
  await act(async () => page.finish(page.requests.indexOf(generalPageReads(page).at(-1)), 40));
  for (const [sort, label, expectedPages] of [['priority', '우선순위', 3], ['status', '상태', 4], ['due', '시작/마감', 5]]) {
    await clickGeneralSort(label);
    assert.equal(generalStatsReads(page).length, 1, 'sort must not restart the equivalent aggregate');
    assert.equal(firstStats.signal.aborted, false, 'sorting must not cancel the still-valid aggregate owner');
    if (!initiallyPending) assert.equal(countTab(), '받은함40', 'accepted count remains visible while new order is pending');
    const read = generalPageReads(page).at(-1);
    assert.equal(generalPageReads(page).length, expectedPages);
    assert.equal(read.args.p_filters.sort, sort);
    assert.equal(read.args.p_page, 1);
    await act(async () => page.finish(page.requests.indexOf(read), 40, [{ title: `${sort} accepted` }]));
    assert.ok(document.body.textContent.includes(`${sort} accepted`));
  }
  if (initiallyPending) await acceptGeneralStats(firstStats);
  assert.equal(countTab(), '받은함40');
  assert.equal(page.requests.some(r => !['get_ops_task_list_stats_v1', 'list_ops_task_numbered_page_v1'].includes(r.name)), false);
});

test('general stats search changes reject a late prior aggregate after sort and error retry is explicit', async t => {
  const page = await workspace(t);
  const oldStats = generalStatsReads(page)[0];
  await act(async () => page.finish(page.requests.indexOf(generalPageReads(page)[0]), 40));
  await clickGeneralSort('우선순위');
  const search = document.querySelector('input[placeholder*="검색"]');
  await act(async () => search[Object.keys(search).find(key => key.startsWith('__reactProps'))].onChange({ target: { value: '새 검색' } }));
  const freshStats = generalStatsReads(page).at(-1);
  assert.notEqual(freshStats, oldStats);
  assert.equal(freshStats.args.p_filters.search, '새 검색');
  assert.equal(oldStats.signal.aborted, true);
  const freshPage = generalPageReads(page).at(-1);
  await act(async () => page.finish(page.requests.indexOf(freshPage), 2, [{ title: '검색 결과' }]));
  await acceptGeneralStats(freshStats, 2);
  await acceptGeneralStats(oldStats, 999);
  assert.match([...document.querySelectorAll('[role="tab"]')].find(tab => tab.textContent.startsWith('받은함')).textContent, /받은함2$/);
  assert.equal(document.body.textContent.includes('999'), false);
  // A failed aggregate is not cached or automatically retried by reordering.
  await act(async () => search[Object.keys(search).find(key => key.startsWith('__reactProps'))].onChange({ target: { value: '실패 검색' } }));
  const failedStats = generalStatsReads(page).at(-1);
  await act(async () => failedStats.resolve({ error: { message: 'synthetic unavailable' }, data: null }));
  const beforeRetry = generalStatsReads(page).length;
  await clickGeneralSort('상태');
  assert.equal(generalStatsReads(page).length, beforeRetry, 'sort does not turn an error into implicit retry');
  await act(async () => document.querySelector('button[aria-label="새로고침"]').click());
  assert.equal(generalStatsReads(page).length, beforeRetry + 1, 'explicit refresh retries unavailable stats');
  await acceptGeneralStats(generalStatsReads(page).at(-1), 1);
  assert.match([...document.querySelectorAll('[role="tab"]')].find(tab => tab.textContent.startsWith('받은함')).textContent, /받은함1$/);
});

test('general stats service shares settled sorts but isolates selecting filters and viewers', async t => {
  const page = await workspace(t);
  const first = generalStatsReads(page)[0];
  const filters = first.args.p_filters;
  await acceptGeneralStats(first);
  const service = page.load('src/features/tasks/ops-task-service.ts');
  let result;
  await act(async () => { result = await service.startOpsTaskPageStatsSupplementLoad({ viewerId: 'actor-a', filters: { ...filters, sort: 'priority' }, signal: new AbortController().signal }); });
  assert.equal(result.total, 40);
  assert.equal(generalStatsReads(page).length, 1, 'settled semantic stats are reused across sort and owner');
  for (const options of [
    { viewerId: 'actor-b', filters: { ...filters, sort: 'priority' } },
    { viewerId: 'actor-a', filters: { ...filters, statuses: ['requested'], sort: 'status' } },
    { viewerId: 'actor-a', filters: { ...filters, queue: 'sent' } },
  ]) {
    const before = generalStatsReads(page).length;
    let pending;
    await act(async () => { pending = service.startOpsTaskPageStatsSupplementLoad(options); });
    assert.equal(generalStatsReads(page).length, before + 1);
    await acceptGeneralStats(generalStatsReads(page).at(-1), 7);
    assert.equal((await pending).total, 7);
  }
  let invalid;
  await act(async () => { invalid = service.startOpsTaskPageStatsSupplementLoad({ viewerId: 'actor-a', filters: { ...filters, sort: 'invalid' } }); });
  const invalidRead = generalStatsReads(page).at(-1);
  assert.equal(invalidRead.args.p_filters.sort, 'invalid', 'invalid sort is not repaired into a cached valid request');
  await act(async () => invalidRead.resolve({ data: null, error: { code: '22023', message: 'ops_task_filters_invalid' } }));
  assert.equal(await invalid, undefined);
});

for (const kind of ['transfer', 'withdrawal']) test(`teacher operational ${kind} offers own application creation while shared rows stay read-only`, async t => {
  const page = await workspace(t, { workspace: kind, viewerRole: 'teacher' });
  const numbered = page.requests.find(r => r.name === 'list_ops_task_numbered_page_v2');
  await act(async () => numbered.resolve({ data: { rows: [row(1, operationPatch(kind))], page: numbered.args.p_page, pageSize: numbered.args.p_page_size, totalCount: 1 }, error: null }));
  assert.ok(document.body.textContent.includes("서버 학생"), "actual teacher row renders before asserting read-only controls");
  const controls = [...document.querySelectorAll('button')];
  assert.equal(controls.some(b => /수정/.test(b.textContent.trim()) && !/필터/.test(b.getAttribute('aria-label') || '')), false);
  assert.ok(controls.find(b => b.textContent.trim() === '내 신청'));
  const create = controls.find(b => b.textContent.trim() === '추가');
  assert.ok(create, 'the approved teacher policy exposes a separate own-application entry');
  assert.equal(page.queries.includes('students'), false, 'read-only view never loads editing options');
  await act(async () => create.click());
  const references = page.requests.filter(r => r.name === 'get_teacher_request_references_v1');
  assert.equal(references.length, 0, 'opening a blank application does not fetch global references');
  const labelled = label => [...document.querySelectorAll('button[aria-labelledby]')].find(el => document.getElementById(el.getAttribute('aria-labelledby'))?.textContent.replace(/필수 입력|필수입력|\*/g, '').trim() === label);
  assert.equal(labelled('과목').disabled, false, 'management subject-first sequence is available');
  assert.equal(labelled(kind === 'transfer' ? '전 수업' : '수업').disabled, true, 'source class waits for subject and teacher selection');
  assert.equal(labelled('학생').disabled, true, 'students are unavailable until the selected class references load');
  assert.equal(page.queries.includes('students'), false, 'own creation never uses the legacy raw editor');
  assert.equal(page.requests.some(r => r.name === 'mutate_teacher_own_request_v1'), false, 'opening a blank application never writes');
});

// Role-specific common-reader regressions use the same real workspace harness.
const rpc = (h, name) => h.requests.filter(r => r.name === name);
const commonReads = h => rpc(h, 'get_operational_common_detail_v1');
const pages = h => rpc(h, 'list_ops_task_numbered_page_v2');
async function settle(h, request, data) { await act(async()=> { request.resolve({data,error:null}); await Promise.resolve(); }); }
async function finishOneRegistration(h, name='LIST COMMON') {
  const request=pages(h).at(-1); assert.ok(request,'numbered registration page starts');
  await act(async()=>h.finish(h.requests.indexOf(request),1,[registrationPatch(1,name)]));
}
function noRawOrWrites(h) {
  assert.equal(h.tableRequests.length,0,`raw relation reads: ${h.tableRequests.map(r=>r.table).join(',')}`);
  assert.deepEqual(h.requests.filter(r=>/^(create|save|update|delete|transition|approve|request_|correct|complete|add_)/.test(r.name)).map(r=>r.name),[]);
}
async function stabilize(h) { for(let i=0;i<3;i++) { await h.render(); await act(async()=>Promise.resolve()); } }

test('teacher list click uses one safe detail and stays stable without canonical/options/raw reads',async t=>{
  const h=await workspace(t,{workspace:'registration',viewerRole:'teacher'});
  await finishOneRegistration(h);
  const target=document.querySelector('[data-registration-case-row]'); assert.ok(target,'real registration row renders');
  await act(async()=>target.click());
  assert.equal(commonReads(h).length,1);
  await settle(h,commonReads(h)[0],row(1,registrationPatch(1,'SAFE DETAIL ONE')));
  assert.match(document.querySelector('[role="dialog"]')?.textContent||'',/SAFE DETAIL ONE/);
  assert.equal(new URLSearchParams(window.location.search).get('taskId'),id(1));
  const stableUrl=window.location.href, before=h.requests.length;
  await stabilize(h);
  assert.equal(h.requests.length,before,'rerender/route acknowledgement starts no reads');
  assert.equal(commonReads(h).length,1); assert.equal(window.location.href,stableUrl);
  noRawOrWrites(h);
});

for(const variant of ['case','track','appointment']) test(`teacher ${variant} direct URL resolves once to common dialog`,async t=>{
  const query=new URLSearchParams({taskId:id(999)});
  if(variant!=='case')query.set('trackId',id(2999));
  if(variant==='appointment')query.set('appointmentId',id(3999));
  const h=await workspace(t,{workspace:'registration',viewerRole:'teacher',search:`?${query}`});
  await finishOneRegistration(h);
  assert.equal(commonReads(h).length,1);
  await settle(h,commonReads(h)[0],row(999,registrationPatch(999,'OFFPAGE COMMON')));
  await stabilize(h);
  assert.match(document.querySelector('[role="dialog"]')?.textContent||'',/OFFPAGE COMMON/);
  assert.equal(commonReads(h).length,1);
  const current=new URLSearchParams(window.location.search); assert.equal(current.get('taskId'),id(999));
  assert.equal(current.has('trackId'),false); assert.equal(current.has('appointmentId'),false);
  noRawOrWrites(h);
});

test('late offpage A cannot replace selected common B or its URL',async t=>{
  const h=await workspace(t,{workspace:'registration',viewerRole:'teacher',search:`?taskId=${id(999)}`});
  await finishOneRegistration(h,'B LIST');
  const a=commonReads(h)[0];assert.ok(a);
  await act(async()=>document.querySelector('[data-registration-case-row]').click());
  const b=commonReads(h).find(r=>r.args.p_id===id(1));assert.ok(b);
  const nextUrl=window.location.href;
  await settle(h,a,row(999,registrationPatch(999,'STALE A NEVER DISPLAY')));
  assert.equal(window.location.href,nextUrl);
  assert.doesNotMatch(document.body.textContent,/STALE A NEVER DISPLAY/);
  await settle(h,b,row(1,registrationPatch(1,'CURRENT B')));
  await stabilize(h);
  assert.match(document.querySelector('[role="dialog"]')?.textContent||'',/CURRENT B/);
  assert.equal(new URLSearchParams(window.location.search).get('taskId'),id(1));
  assert.equal(commonReads(h).length,2);noRawOrWrites(h);
});

for(const change of ['role','user']) test(`common offpage response is detached after ${change} replacement`,async t=>{
  const h=await workspace(t,{workspace:'registration',viewerRole:'teacher',search:`?taskId=${id(999)}`});
  await finishOneRegistration(h);
  const stale=commonReads(h)[0];assert.ok(stale);
  await h.render(change==='role'?{viewerRole:'staff'}:{viewerId:'actor-b'});
  const currentUrl=window.location.href;
  await settle(h,stale,row(999,registrationPatch(999,'DETACHED OLD ACTOR')));
  assert.equal(window.location.href,currentUrl);assert.doesNotMatch(document.body.textContent,/DETACHED OLD ACTOR/);
  assert.deepEqual(h.requests.filter(r=>/^(create|save|update|delete|transition|approve)/.test(r.name)).map(r=>r.name),[]);
});

for(const kind of ['withdrawal','transfer']) test(`restored teacher ${kind} private controls are safe on the first actual request`,async t=>{
  const {createDefaultOpsTaskPageFilters}=modules(null)('src/features/tasks/ops-task-service.ts');
  const privateColumn=kind==='withdrawal'?'teacherOpinion':'transferReason';
  const filters={...createDefaultOpsTaskPageFilters(kind,'actor-a'),search:'공통 검색어',filterColumn:privateColumn,sortColumn:privateColumn,sortDirection:'desc'};
  const historyState={tipsOpsTaskList:{version:1,actorScope:JSON.stringify(['actor-a','teacher']),pathname:`/admin/${kind}`,filters,page:1,pageSize:15,scrollY:0}};
  const h=await workspace(t,{workspace:kind,viewerRole:'teacher',historyState});
  const request=pages(h)[0];assert.ok(request,'safe normalized history must not leave filtersReady permanently false');
  assert.ok([null,'student'].includes(request.args.p_filters.filterColumn),'wire null is the canonical common-all default, student is UI default');assert.equal(request.args.p_filters.sortColumn,null);assert.equal(request.args.p_filters.sortDirection,null);
  await stabilize(h);
  for(const current of pages(h)) { assert.ok([null,'student'].includes(current.args.p_filters.filterColumn));assert.equal(current.args.p_filters.sortColumn,null);assert.equal(current.args.p_filters.sortDirection,null); }
  assert.equal(h.tableRequests.length,0,'initial readonly filter restore starts no edit catalogs');
});

for(const kind of ['withdrawal','transfer']) test(`restored manager ${kind} private controls preserve the original permitted contract`,async t=>{
  const {createDefaultOpsTaskPageFilters}=modules(null)('src/features/tasks/ops-task-service.ts');
  const privateColumn=kind==='withdrawal'?'teacherOpinion':'transferReason';
  const filters={...createDefaultOpsTaskPageFilters(kind,'actor-a'),search:'공통 검색어',filterColumn:privateColumn,sortColumn:privateColumn,sortDirection:'desc'};
  const historyState={tipsOpsTaskList:{version:1,actorScope:JSON.stringify(['actor-a','staff']),pathname:`/admin/${kind}`,filters,page:1,pageSize:15,scrollY:0}};
  const h=await workspace(t,{workspace:kind,viewerRole:'staff',historyState});
  assert.ok(pages(h).length,'manager history query starts');
  await stabilize(h);
  for(const request of pages(h)) {assert.equal(request.args.p_filters.filterColumn,privateColumn);assert.equal(request.args.p_filters.sortColumn,privateColumn);assert.equal(request.args.p_filters.sortDirection,'desc');}
});

async function acceptedWithPendingNextPage(t){
  const h=await workspace(t,{workspace:'registration',viewerRole:'teacher'});
  const first=pages(h)[0];assert.ok(first);
  await act(async()=>h.finish(h.requests.indexOf(first),12,Array.from({length:10},(_,i)=>registrationPatch(i+1,`AUTH OLD STUDENT ${i+1}`))));
  const stats=rpc(h,'get_ops_task_list_stats_v2').at(-1);
  if(stats)await settle(h,stats,{total:12,byView:{inquiry:12},byStatus:{requested:12},metrics:{},facets:{}});
  const next=document.querySelector('[aria-label="2 페이지"]');assert.ok(next,'actual page2 control');
  await act(async()=>next.click());
  const pending=pages(h).at(-1);assert.notEqual(pending,first);
  const rowElement=document.querySelector('[data-registration-case-row]');assert.ok(rowElement,'old accepted rows remain interactive during pending page');
  await act(async()=>rowElement.click());
  const detail=commonReads(h).at(-1);assert.ok(detail);
  return {h,pending,detail};
}
for(const denial of [{code:'42501',message:'SYNTHETIC_DENIED'},{status:401,message:'SYNTHETIC_UNAUTHORIZED'},{status:403,message:'SYNTHETIC_FORBIDDEN'}]) test(`final teacher accepted detail and page are cleared after permission error ${JSON.stringify(denial)}`,async t=>{
  const {h,pending,detail}=await acceptedWithPendingNextPage(t);
  await settle(h,detail,row(1,registrationPatch(1,'ACCEPTED DETAIL TO REVOKE')));
  assert.equal(document.body.textContent.includes('ACCEPTED DETAIL TO REVOKE'),true);
  await act(async()=>pending.resolve({data:null,error:denial}));
  const seen={rowCount:document.querySelectorAll('[data-registration-case-row]').length,hasOldDetail:document.body.textContent.includes('ACCEPTED DETAIL TO REVOKE'),hasOldCount:document.body.textContent.includes('12건'),alertText:document.querySelector('[role="alert"]')?.textContent||''};
  console.log('AUTH_REJECTION_STATE',JSON.stringify({denial,...seen}));
  assert.equal(seen.rowCount,0,'permission denial clears accepted list rows');
  assert.equal(seen.hasOldDetail,false,'permission denial clears the separately accepted common detail');
  assert.equal(seen.hasOldCount,false,'permission denial clears accepted count metadata');
  noRawOrWrites(h);
});
test('final teacher page permission denial invalidates an already pending common detail completion',async t=>{
  const {h,pending,detail}=await acceptedWithPendingNextPage(t);
  await act(async()=>pending.resolve({data:null,error:{code:'42501',message:'SYNTHETIC_DENIED'}}));
  await settle(h,detail,row(1,registrationPatch(1,'LATE DETAIL AFTER DENIAL')));
  await stabilize(h);
  console.log('AUTH_LATE_DETAIL',JSON.stringify({rowCount:document.querySelectorAll('[data-registration-case-row]').length,hasLate:document.body.textContent.includes('LATE DETAIL AFTER DENIAL'),commonReads:commonReads(h).length}));
  assert.equal(document.body.textContent.includes('LATE DETAIL AFTER DENIAL'),false,'an old detail completion cannot resurrect data after permission denial');
  noRawOrWrites(h);
});


for (const kind of ['transfer', 'withdrawal']) test(`ops aggregate feedback stays in the shared command lane: ${kind}`, async t => {
  const { page, search } = await restoreOperationStatsPage(t, kind);
  const toolbar = document.querySelector(`[aria-label="${kind === 'transfer' ? '전반' : '퇴원'} 전체 필터"]`);
  const filters = toolbar.querySelector(`[aria-label="${kind === 'transfer' ? '전반' : '퇴원'} 누가 필터"]`);
  const initialStatsCount = generalStatsReads(page).length;
  const command = toolbar.querySelector('[data-slot="data-table-command-row"]');
  assert.ok(command, 'aggregate states use the shared command row, not a new workspace row');
  const settings = toolbar.querySelector('[aria-label="컬럼 구성"]');
  assert.ok(settings?.closest('[data-slot="data-table-actions"]'), 'column settings shares the fixed actions lane');
  const conditions = toolbar.querySelector('[data-slot="data-table-condition-row"]');
  const assertStableNodes = () => {
    assert.equal(toolbar.querySelector('input[type="search"]'), search);
    assert.equal(toolbar.querySelector('[data-slot="data-table-command-row"]'), command);
    assert.equal(toolbar.querySelector('[data-slot="data-table-condition-row"]'), conditions);
    assert.equal(toolbar.querySelector(`[aria-label="${kind === 'transfer' ? '전반' : '퇴원'} 누가 필터"]`), filters);
    assert.equal(toolbar.querySelector('[aria-label="컬럼 구성"]'), settings, 'column settings remains mounted through feedback changes');
    assert.equal(search.value, '합성 검색');
  };
  const pending = [...document.querySelectorAll('[role="status"]')].find(node => node.textContent.includes(operationStatsPending));
  assert.ok(pending?.closest('[data-slot="data-table-actions"]'), 'loading stays in the reserved command lane');
  await failOperationStats(generalStatsReads(page).at(-1));
  assert.equal(operationStatsAlert()?.closest('[data-slot="data-table-command-row"]'), command);
  assertStableNodes();
  const retry = operationStatsRetry();
  retry.focus();
  await act(async () => retry.click());
  assert.equal(document.activeElement, search, 'shared feedback returns focus before replacing retry');
  assertStableNodes();
  await acceptOperationStats(generalStatsReads(page).at(-1));
  assert.equal(operationStatsAlert(), undefined);
  assertStableNodes();
  assert.equal(generalPageReads(page).length, 1);
  assert.equal(generalStatsReads(page).length, initialStatsCount + 1, 'only the requested stats retry starts after restored initial reads');
  assertOnlyOperationReads(page);
});

for (const type of ['todo', 'word_retest', 'transfer', 'withdrawal']) test(`long task dialog keeps the native form and draft owner: ${type}`, async t => {
  const page = await workspace(t, { workspace: type });
  exposeSyntheticDetailLayout(t);
  const initialRead = page.requests.findIndex(request => request.name === listRpc(type));
  await act(async () => page.finish(initialRead, 0));
  const create = [...document.querySelectorAll('button')].find(button => /^(추가|할 일 추가|전반 신청|퇴원 신청)$/.test(button.textContent.trim()));
  assert.ok(create, 'existing allowed create action');
  await act(async () => { create.focus(); create.click(); });
  const dialog = document.querySelector('[role="dialog"]');
  const body = dialog?.querySelector('[data-slot="scrollable-dialog-body"]');
  const footer = dialog?.querySelector('[data-slot="scrollable-dialog-footer"]');
  assert.ok(body && footer, 'long fields and actions have separate layout owners');
  const form = body.querySelector('form');
  const submit = footer.querySelector('button[type="submit"]');
  assert.ok(form && submit);
  assert.equal(submit.form, form, 'external action still belongs to the original native form');
  assert.equal(form.contains(submit), false);
  assert.equal(dialog.querySelectorAll('form').length, 1);
  assert.ok([...form.elements].includes(submit), 'implicit/native submission discovers the action');
  assert.equal(footer.querySelectorAll('button:not([type])').length, 0);
  if (type === 'todo') {
    const title = form.querySelector('input[placeholder="무엇을 해야 하나요?"]');
    assert.ok(title);
    await act(async () => submit.click());
    assert.match(dialog.textContent, /할 일을 입력하세요/);
    assert.ok(body.querySelector('form') === form, 'validation retains the form owner');
    await act(async () => title[Object.keys(title).find(key => key.startsWith('__reactProps'))].onChange({ target: { value: '전송하지 않는 가상 초안' } }));
    await act(async () => footer.querySelector('button[type="button"]').click());
    assert.ok(document.querySelector('[data-testid="ops-draft-navigation-confirm-dialog"]'));
    await settleDraftUi(() => draftAction('계속 편집'));
    assert.ok(body.querySelector('form') === form);
    assert.equal(title.value, '전송하지 않는 가상 초안');
  }
  assert.ok(page.requests.every(request => /^(list_|get_|read_)|_runtime_version$/.test(request.name)), 'no write request leaves this synthetic test');
  assert.equal(page.tableRequests.some(request => request.filters.some(([method]) => ['insert', 'update', 'delete', 'upsert'].includes(method))), false);
});

for (const selectedId of ['', 'ended']) test(`management transfer/withdrawal choices filter ended classes while retaining selection (${selectedId || 'new'})`, () => {
  const { getWithdrawalClassOptions } = modules(null, { '@/providers/auth-provider': { useAuth: () => ({ role: 'admin', user: null }) } })('src/features/tasks/ops-task-workspace.tsx');
  const classes = [
    { id: 'active', label: '가상 진행 수업', status: '수강', subject: '영어', teacher: '가상 교사' },
    { id: 'ended', label: '가상 종강 수업', status: '종강', subject: '영어', teacher: '가상 교사' },
    { id: 'other', label: '가상 다른 수업', status: '수강', subject: '수학', teacher: '다른 교사' },
  ];
  const before = structuredClone(classes);
  assert.deepEqual(getWithdrawalClassOptions(classes, '영어', '가상 교사', selectedId).map(item => item.id), selectedId ? ['ended', 'active'] : ['active']);
  assert.deepEqual(getWithdrawalClassOptions(classes, '수학', '다른 교사', selectedId).map(item => item.id), selectedId ? ['ended', 'other'] : ['other']);
  assert.deepEqual(classes, before);
});

test('saved withdrawal metric presentation distinguishes missing, explicit zero and invalid values without writes', async (t) => {
  const { root } = await setup(t);
  const { WithdrawalDetailPanel } = modules(null, { '@/providers/auth-provider': {} })('src/features/tasks/ops-task-workspace.tsx');
  const fetch = t.mock.method(globalThis, 'fetch', () => assert.fail('saved metric presentation must not fetch or write'));
  const missing = '계산된 값 없음';
  const cases = [
    ['both missing', undefined, undefined, [missing, missing, missing]],
    ['missing completed', '', '16', [missing, '16', missing]],
    ['missing denominator', '4', '', ['4', missing, missing]],
    ['explicit zero', '0', '16', ['0', '16', '0%']],
    ['normal', '4', '16', ['4', '16', '25%']],
    ['decimal', '1.5', '6', ['1.5', '6', '25%']],
    ['zero denominator', '4', '0', ['4', '0', missing]],
    ['both explicit zero', '0', '0', ['0', '0', missing]],
    ['invalid completed', 'not-a-number', '16', [missing, '16', missing]],
    ['nonfinite denominator', '4', 'Infinity', ['4', missing, missing]],
    ['NaN', 'NaN', '16', [missing, '16', missing]],
    ['negative completed', '-1', '16', [missing, '16', missing]],
    ['negative denominator', '4', '-16', ['4', missing, missing]],
    ['hexadecimal is not a stored decimal', '0x10', '16', [missing, '16', missing]],
    ['whitespace missing', '   ', '16', [missing, '16', missing]],
    ['existing percentage cap', '20', '16', ['20', '16', '100%']],
  ];
  for (const [name, completedLessonHours, fourWeekLessonHours, expected] of cases) await t.test(name, async () => {
    const task = row(1, { type: 'withdrawal', withdrawal: { completedLessonHours, fourWeekLessonHours } });
    const before = structuredClone(task);
    await act(async () => root.render(createElement(WithdrawalDetailPanel, { task })));
    const actual = ['진행 수업시수', '4주 기준 수업시수', '수업진행률'].map(label =>
      [...document.querySelectorAll('dt')].find(element => element.textContent === label)?.nextElementSibling?.textContent);
    assert.deepEqual(actual, expected);
    assert.deepEqual(task, before);
  });
  assert.equal(fetch.mock.callCount(), 0);
});

test('saved withdrawal progress retains table unknown sentinel and server redaction precedence', () => {
  const { getWithdrawalProgressLabel, getWithdrawalTableValue } = modules(null, { '@/providers/auth-provider': {} })('src/features/tasks/ops-task-workspace.tsx');
  const task = row(1, { type: 'withdrawal', withdrawal: { completedLessonHours: '', fourWeekLessonHours: '16' } });
  assert.equal(getWithdrawalProgressLabel(task), '-', 'a missing numerator is not a measured zero');
  assert.equal(getWithdrawalTableValue(task, 'progress'), '-', 'table fallback/filter semantics keep the unknown sentinel');
  task.withdrawal.completedLessonHours = '4';
  task.displayValues = { completedLessonHours: '', fourWeekLessonHours: '', progress: '' };
  for (const key of ['completedLessonHours', 'fourWeekLessonHours', 'progress']) {
    assert.equal(getWithdrawalTableValue(task, key), '', 'an explicit server-redacted blank must not be filled from other values');
  }
});

test('numbered withdrawal numeric DTOs retain measured values through the real mapper and detail', async (t) => {
  const { root } = await setup(t);
  const load = modules(null, { '@/providers/auth-provider': {} });
  const { mapOpsTaskPageRow } = load('src/features/tasks/ops-task-service.ts');
  const { WithdrawalDetailPanel } = load('src/features/tasks/ops-task-workspace.tsx');
  const missing = '계산된 값 없음';
  for (const [completedLessonHours, fourWeekLessonHours, expected] of [
    [4, 16, ['4', '16', '25%']], [0, 16, ['0', '16', '0%']], [1.5, 6, ['1.5', '6', '25%']],
    [null, 16, [missing, '16', missing]], [4, null, ['4', missing, missing]],
    [4, 0, ['4', '0', missing]], [-1, 16, [missing, '16', missing]],
  ]) await t.test(`${completedLessonHours}/${fourWeekLessonHours}`, async () => {
    const patch = operationPatch('withdrawal');
    const dto = row(1, { ...patch, inlineState: { ...patch.inlineState, completedLessonHours, fourWeekLessonHours } });
    const before = structuredClone(dto);
    const task = mapOpsTaskPageRow(dto);
    assert.equal(task.withdrawal.completedLessonHours, completedLessonHours);
    assert.equal(task.withdrawal.fourWeekLessonHours, fourWeekLessonHours);
    await act(async () => root.render(createElement(WithdrawalDetailPanel, { task })));
    const actual = ['진행 수업시수', '4주 기준 수업시수', '수업진행률'].map(label =>
      [...document.querySelectorAll('dt')].find(element => element.textContent === label)?.nextElementSibling?.textContent);
    assert.deepEqual(actual, expected);
    assert.deepEqual(dto, before);
  });
});

for (const [kind, viewerRole] of [['transfer', 'staff'], ['withdrawal', 'staff'], ['transfer', 'teacher'], ['withdrawal', 'teacher'], ['word_retest', 'staff']]) {
  test(`${kind}/${viewerRole} count RPC is not repeated by status sorting`, async t => {
    const page = await workspace(t, { workspace: kind, viewerRole });
    const initial = generalPageReads(page)[0];
    const stats = generalStatsReads(page)[0];
    assert.ok(initial && stats);
    await act(async () => page.finish(page.requests.indexOf(initial), 1, [operationPatch(kind)]));
    const header = document.querySelector('button[aria-label="상태 정렬"]');
    assert.ok(header, 'real status-sort control');
    await act(async () => header.click());
    const after = generalPageReads(page).at(-1);
    assert.notEqual(after, initial, 'row order has a fresh page request');
    assert.equal(after.args.p_filters[kind === 'word_retest' ? 'tableSortColumn' : 'sortColumn'], 'status');
    assert.equal(after.args.p_page, 1);
    assert.equal(generalStatsReads(page).length, 1, 'only the real row-order request should run');
    assert.equal(stats.signal.aborted, false, 'an equivalent pending aggregate remains useful');
    await acceptOperationStats(stats, 7);
    if (kind !== 'word_retest') assert.equal(operationApplicantTab().getAttribute('aria-label'), '신청 7건');
  });
}

for (const type of ['withdrawal','transfer']) test(`${type} requests this week only for history with matching controls and can still read older history when empty`, async t => {
  const page = await workspace(t, { workspace: type, search: '?flow=closed' });
  const first = page.requests.find(r => r.name === 'list_ops_task_numbered_page_v2');
  assert.equal(first.args.p_filters.period, 'week');
  const scope = document.querySelector('[data-slot="data-table-search"]');
  const input = scope.querySelector('input[type="search"]');
  const scopeButton = scope.querySelector('button[aria-haspopup="listbox"], button[role="combobox"]');
  assert.ok(input && scopeButton);
  assert.ok(scopeButton.compareDocumentPosition(input) & 4);
  await act(async () => page.finish(page.requests.indexOf(first), 0));
  const labels = [...document.querySelectorAll('[data-ops-period-buttons] button')].map(b => b.textContent.trim());
  assert.deepEqual(labels, ['이번주','이번달','전체 기간','직접 입력']);
  const presets = document.querySelector('[data-ops-period-buttons]');
  assert.equal(presets.querySelector('[aria-pressed="true"]').textContent.trim(), '이번주');
  assert.equal(document.querySelector('[data-ops-custom-dates]'), null);
  const before = page.requests.length;
  await act(async () => [...presets.querySelectorAll('button')].at(-1).click());
  assert.equal(page.requests.length, before);
  const dates = document.querySelector('[data-ops-custom-dates]');
  assert.equal(presets.closest('[data-ops-condition-facets]').nextElementSibling, dates);
  const widen = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === '전체 기간 보기');
  assert.ok(widen, 'an empty week must offer the full history without changing other filters');
  await act(async () => widen.click());
  assert.equal(page.requests.filter(r => r.name === first.name).at(-1).args.p_filters.period, 'all');
});

for (const type of ['withdrawal','transfer']) test(`${type} restores legacy today as a single Seoul date without an all-history read`, async t => {
  t.mock.timers.enable({apis:['Date'],now:new Date('2026-08-30T15:01:00Z')});
  const filters={taskType:type,search:'',statuses:[],view:'closed',subject:null,teacher:null,period:'today',
    dateFrom:null,dateTo:null,filterColumn:null,sortColumn:null,sortDirection:null};
  const page=await workspace(t,{workspace:type,historyState:{tipsOpsTaskList:{
    version:1,actorScope:'["actor-a","staff"]',pathname:'/admin/'+type,filters,page:3,pageSize:10,scrollY:0,
  }}});
  const first=page.requests.find(r=>r.name==='list_ops_task_numbered_page_v2');
  assert.deepEqual([first.args.p_filters.view, first.args.p_filters.period, first.args.p_filters.dateFrom, first.args.p_filters.dateTo,first.args.p_page],
    ['closed','custom','2026-08-31','2026-08-31',1]);
});

for (const type of ['withdrawal', 'transfer']) test(`${type} old active bookmark reads every date and new history starts this week`, async t => {
  const filters = { taskType:type, search:'', statuses:[], view:'operations', subject:null, teacher:null, period:'custom',
    dateFrom:'2026-08-01', dateTo:'2026-08-15', filterColumn:null, sortColumn:null, sortDirection:null };
  const page = await workspace(t, { workspace:type, search:'?flow=operations', historyState:{ tipsOpsTaskList:{
    version:1, actorScope:'["actor-a","staff"]', pathname:'/admin/'+type, filters, page:3, pageSize:10, scrollY:0
  } } });
  const reads = name => page.requests.filter(r => r.name === name);
  const list = () => reads('list_ops_task_numbered_page_v2').at(-1);
  const active = list();
  assert.equal(active.args.p_page, 1, 'when an old narrower active scope is widened, start on page one');
  assert.deepEqual(active.args.p_filters, { ...filters, period:'all', dateFrom:null, dateTo:null });
  assert.equal(reads('get_ops_task_list_stats_v2').at(-1).args.p_filters.period, 'all');
  assert.equal(document.querySelector('[data-ops-period-buttons]'), null);
  await acceptOperationStats(reads('get_ops_task_list_stats_v2').at(-1), 11);
  assert.equal(operationApplicantTab().getAttribute('aria-label'), '신청 11건');
  await act(async () => page.finish(page.requests.indexOf(active), 1, [operationPatch(type, '오래 전부터 진행 중')]));
  assert.match(document.body.textContent, /오래 전부터 진행 중/);
  const current = document.querySelector('[role="tab"][aria-selected="true"]');
  await act(async () => current.focus());
  await act(async () => pressTabKey(current, 'End'));
  await act(async () => pressTabKey(document.activeElement, 'Enter'));
  assert.equal(list().args.p_filters.view, 'closed');
  assert.equal(list().args.p_filters.period, 'week');
  assert.doesNotMatch(document.body.textContent, /오래 전부터 진행 중/, 'active rows are not shown in history');
  await acceptOperationStats(reads('get_ops_task_list_stats_v2').at(-1), 2);
  assert.equal(operationApplicantTab().getAttribute('aria-label'), '신청', 'a narrowed history query must not give an active badge a misleading number');
  await act(async () => page.finish(page.requests.indexOf(list()), 0));
  assert.equal(document.querySelector('[data-ops-period-buttons] [aria-pressed="true"]').textContent.trim(), '이번주');
});

for (const kind of ['transfer', 'withdrawal']) test(`ops loading stays in the ${kind} table on delayed reads`, async t => {
  const page = await workspace(t, { workspace: kind });
  const skeleton = () => document.querySelector('[data-ops-list-skeleton]');
  const status = () => document.querySelector('[data-ops-list-read-status]');
  assert.ok(skeleton(), 'initial pending read uses in-place skeleton rows');
  const first = generalPageReads(page)[0];
  assert.ok(first);
  const name = '합성 갱신 유지 학생';
  const patch = kind === 'registration' ? registrationPatch(1, name) : operationPatch(kind, name);
  const defer = kind === 'registration' ? '대기' : '신청';
  const before = [...document.querySelectorAll('[role="tab"]')].find(tab => tab.getAttribute('aria-selected') === 'false' && tab.textContent.includes(defer))
    || [...document.querySelectorAll('[role="tab"]')].find(tab => tab.getAttribute('aria-selected') === 'false');
  await act(async () => page.finish(page.requests.indexOf(first), 1, [patch]));
  assert.match(document.body.textContent, new RegExp(name));
  assert.equal(skeleton(), null);
  assert.ok(before);
  await act(async () => clickTab(before));
  const next = generalPageReads(page).at(-1);
  assert.notEqual(next, first);
  assert.match(document.body.textContent, new RegExp(name), 'accepted rows remain present');
  assert.equal(skeleton(), null, 'background reads must not replace accepted rows');
  assert.ok(status()?.classList.contains('sr-only'), 'background progress cannot move rows');
  assert.doesNotMatch(document.body.textContent, /목록을 갱신하는 중입니다\./);
  await act(async () => next.reject(new Error('synthetic outage')));
  assert.match(document.body.textContent, /목록을 불러오지 못했습니다/);
  assert.match(document.body.textContent, new RegExp(name));
  assert.equal(skeleton(), null);
});

test('registration held same-scope pagination retains acceptance; a different status hides it until freshly accepted', async t => {
  const page = await workspace(t, { workspace: 'registration' });
  supportRegistrationRetryFocus();
  const skeleton = () => document.querySelector('[data-ops-list-skeleton]');
  const row = () => document.querySelector('[data-registration-case-row]');
  const pager = () => document.querySelector('[aria-label="다음 페이지"]');
  assert.ok(skeleton());
  const first = registrationReads(page)[0];
  await act(async () => page.finish(page.requests.indexOf(first), 20, Array.from({ length: 10 }, (_, i) => registrationPatch(i + 1, `합성 이전학생${i + 1}`))));
  await act(async () => finishRegistrationStats(page, 20, first.args.p_filters.view, { inquiry: 20, registered: 44 }));
  assert.ok(row());
  assert.ok(pager());
  const accepted = row();
  await act(async () => pager().click());
  const sameScope = registrationReads(page).at(-1);
  assert.equal(sameScope.args.p_page, 2);
  assert.equal(row(), accepted, 'true same-scope refresh retains the original mounted row');
  assert.equal(skeleton(), null);
  assert.ok(document.querySelector('[data-ops-list-read-status]').classList.contains('sr-only'));
  const completed = registeredTab();
  const inquiry = document.querySelector('[data-registration-view-tab="inquiry"]');
  assert.match(inquiry.textContent, /20/, 'accepted active stats remain visible before selection');
  assertNoHistoryStats(page);
  await act(async () => clickTab(completed));
  const changed = registrationReads(page).at(-1);
  assert.equal(changed.args.p_page, 1);
  assert.equal(changed.args.p_filters.view, 'registered');
  assert.equal(row(), null);
  assert.equal(pager(), null);
  assert.ok(skeleton());
  assert.doesNotMatch(inquiry.textContent, /20/, 'prior stats disappear before the new scope is accepted');
  assertNoHistoryStats(page);
  await act(async () => changed.reject(new Error('synthetic changed-scope failure')));
  assert.match(document.body.textContent, /목록을 불러오지 못했습니다/);
  assert.equal(row(), null);
  assert.equal(pager(), null);
  await act(async () => document.querySelector('button[aria-label="목록 다시 불러오기"]').click());
  assert.ok(skeleton());
  const retry = registrationReads(page).at(-1);
  await act(async () => page.finish(page.requests.indexOf(retry), 1, [completedPatch(1)]));
  assert.ok(row(), 'fresh accepted scope makes its own actions visible');
  assert.doesNotMatch(document.body.textContent, /합성 이전학생/);
  assert.equal(skeleton(), null);
});

for (const next of [{ viewerId: 'actor-b' }, { viewerRole: 'teacher' }]) {
  test('completed labels never cross a viewer or role change ' + JSON.stringify(next), async t => {
    const page = await completedLabelPage(t);
    await act(async () => page.tableRequests[0].resolve({ data: completedLabelRows.classes, error: null }));
    assertCompletedClassLabel('합성 완료 수업 A');
    await page.render(next);
    const request = registrationReads(page).at(-1);
    assert.notEqual(request, registrationReads(page)[0], 'replacement must request the new scope');
    await act(async () => page.finish(page.requests.indexOf(request), 1, [page.completedPatch]));
    const list = document.querySelector('[data-registration-case-row]');
    assert.ok(list, 'a replacement actor has a real matching row');
    assert.doesNotMatch(list.textContent, /합성 완료 수업 A/, 'do not reuse accepted class labels across identities');
    if (next.viewerRole === 'teacher') assert.equal(page.tableRequests.length, 1, 'teachers use their existing projection');
    else {
      assert.equal(page.tableRequests.length, 2);
      await act(async () => page.tableRequests[1].resolve({ data: [{ ...completedLabelRows.classes[0], name: '다른 직원의 수업' }], error: null }));
      assertCompletedClassLabel('다른 직원의 수업');
    }
  });
}

test('completed list fetches one linked label after the page and never loads unrelated classes on an empty result', async t => {
  const page = await completedLabelPage(t);
  assert.equal(page.tableRequests.length, 1);
  const req = page.tableRequests[0];
  assert.equal(req.table, 'classes');
  assert.deepEqual(req.filters.find(([op]) => op === 'in'), ['in', 'id', [id(800)]]);
  assert.deepEqual(req.filters.find(([op]) => op === 'select'), ['select', 'id,name,status']);
  await act(async () => req.resolve({ data: completedLabelRows.classes, error: null }));
  assertCompletedClassLabel('합성 완료 수업 A');
  await act(async () => clickTab(document.querySelector('[data-registration-view-tab="not_registered"]')));
  const read = registrationReads(page).at(-1);
  await act(async () => page.finish(page.requests.indexOf(read), 0));
  assert.equal(document.querySelector('[data-registration-case-row]'), null);
  assert.equal(page.tableRequests.length, 1);
});
