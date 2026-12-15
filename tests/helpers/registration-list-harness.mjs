// Exercise the actual v2 reader, its controller and the registration route.
// Only auth, routing and Supabase I/O are replaced by synthetic boundaries.
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { act, createElement, useEffect } from 'react';
import { createNotificationComponentLoader } from './notification-component-loader.mjs';

const load = createNotificationComponentLoader();
export const id = (n) => `91000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const row = (n, patch = {}) => ({
  id: id(n), title: `업무 ${n}`, type: 'general', status: 'requested', priority: 'normal', requestedById: null,
  requestedByLabel: '', requestedTeam: '', assigneeId: null, assigneeLabel: '', assigneeTeam: '', secondaryAssigneeId: null,
  secondaryAssigneeLabel: '', studentId: null, studentName: '', classId: null, className: '', textbookId: null, textbookTitle: '',
  campus: '', subject: '', startAt: null, dueAt: null, completedAt: null, completedById: null, completedByLabel: '', memo: '',
  createdAt: '2026-08-31T00:00:00+00:00', updatedAt: '2026-08-31T00:00:00+00:00', summaryFlags: [], ...patch,
});
const strings = (names) => Object.fromEntries(names.split(' ').map((name) => [name, '']));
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

const capabilities = ['영어', '수학', '과학'].map((subject, index) => ({
  subject, is_active: true, registration_create_enabled: true, sort_order: index,
  default_director_profile_id: index === 2 ? id(805) : null, grade_levels: ['고1'],
}));

function transport(catalogs) {
  const requests = [], tables = [], bookReads = [], classReads = [];
  const supabase = {
    rpc(name, args) {
      const pending = Promise.withResolvers();
      const request = { name, args, ...pending };
      requests.push(request);
      if (name === 'list_registration_subject_capabilities_v1') pending.resolve({ data: capabilities });
      if (name === 'registration_observation_runtime_version') pending.resolve({ data: 1 });
      if (name === 'registration_subject_tracks_runtime_version') pending.resolve({ data: 1 });
      return {
        limit() { return this; },
        abortSignal(signal) { request.signal = signal; return this; },
        retry(enabled) { assert.equal(enabled, false); return pending.promise; },
      };
    },
    from(name) {
      tables.push(name);
      if (catalogs && Object.hasOwn(catalogs, name)) return {
        select(columns) { this.columns = columns; return this; },
        in(column, ids) {
          assert.equal(column, "id");
          assert.ok(ids.length > 0 && ids.length <= 30);
          if (name === "classes") {
            assert.equal(this.columns, "id,name,status");
            classReads.push(ids);
          } else {
            assert.equal(name, "textbooks");
            assert.equal(this.columns, "id,title,name,publisher,subject,status");
            bookReads.push(ids);
          }
          this.linked = catalogs[name].filter(row => ids.includes(row.id));
          return this;
        },
        filter() { return this; },
        range() { return this; },
        limit() { return this; },
        order() { return this; },
        abortSignal() { return this; },
        retry(enabled) { assert.equal(enabled, false); return Promise.resolve({ data: this.linked ?? catalogs[name], error: null }); },
      };
      throw new Error("Unexpected raw table read in registration owner scope");
    },
  };
  return { requests, tables, bookReads, classReads, supabase };
}

async function setup(t, initial) {
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://test.invalid/admin/registration' + (initial.search || '') });
  if (initial.historyState) dom.window.history.replaceState(initial.historyState, '');
  const saved = new Map();
  const expose = (key, value) => {
    saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { value, writable: true, configurable: true });
  };
  for (const key of ['window', 'document', 'HTMLElement', 'Element', 'DocumentFragment', 'MutationObserver', 'CustomEvent', 'Event', 'Node', 'NodeFilter', 'HTMLInputElement', 'getComputedStyle']) expose(key, dom.window[key]);
  expose('IS_REACT_ACT_ENVIRONMENT', true);
  window.matchMedia = media => ({ media, matches: false, addEventListener() {}, removeEventListener() {} });
  window.HTMLElement.prototype.attachEvent = function (name, fn) { this.addEventListener(name.replace(/^on/, ''), fn); };
  window.HTMLElement.prototype.detachEvent = function (name, fn) { this.removeEventListener(name.replace(/^on/, ''), fn); };
  window.HTMLElement.prototype.scrollIntoView = () => {};
  window.scrollTo = () => {};
  expose('ResizeObserver', class { observe() {} disconnect() {} });
  expose('requestAnimationFrame', window.requestAnimationFrame = callback => window.setTimeout(callback, 0));
  expose('cancelAnimationFrame', window.cancelAnimationFrame = window.clearTimeout);
  const { createRoot } = await import('react-dom/client');
  const root = createRoot(document.getElementById('root'));
  t.after(async () => {
    await act(async () => { root.unmount(); await new Promise(resolve => setTimeout(resolve, 25)); });
    dom.window.close();
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });
  return { root, ...transport(initial.catalogs) };
}

export async function mountRegistrationPageHook(t, initial) {
  const { root, ...io } = await setup(t, initial);
  const { useOpsTaskNumberedPage } = load('src/features/tasks/use-ops-task-numbered-page.ts', new Map([['@/lib/supabase', { supabase: io.supabase }]]));
  let state, props = { viewerId: id(800), viewerRole: 'staff', enabled: true, ...initial };
  function Probe(props) {
    const result = useOpsTaskNumberedPage(props);
    useEffect(() => { state = result; });
    return null;
  }
  const render = async next => { props = { ...props, ...next }; await act(async () => root.render(createElement(Probe, props))); };
  await render();
  return { ...io, render, get state() { return state; } };
}

export async function mountRegistrationList(t, initial = {}) {
  const { root, ...io } = await setup(t, initial);
  const role = initial.viewerRole || 'staff';
  const user = { id: initial.viewerId || id(998), role, name: '합성 담당자' };
  let params = new URLSearchParams(window.location.search);
  const Page = load('src/app/admin/registration/page.tsx', new Map([
    ['@/lib/supabase', { supabase: io.supabase }],
    ['@/providers/auth-provider', { useAuth: () => ({
      user, role, loading: false, isAdmin: role === 'admin', isStaff: role === 'staff', isTeacher: role === 'teacher',
      isAssistant: role === 'assistant', canManageAll: ['staff', 'admin'].includes(role),
    }) }],
    ['next/navigation', {
      usePathname: () => window.location.pathname,
      useRouter: () => ({}),
      useSearchParams: () => {
        const next = new URLSearchParams(window.location.search);
        if (params.toString() !== next.toString()) params = next;
        return params;
      },
    }],
  ])).default;
  await act(async () => root.render(createElement(Page)));
  return io;
}

export function scopedRegistrationRow(n, view, matched) {
  const patch = registrationPatch(n, '합성 담당 ' + n);
  for (const track of patch.registrationTracks) {
    track.workflowStatus = view;
    track.directorProfileId = (track.subject === '영어') === matched ? id(800) : id(801);
    track.directorName = '동명이인';
  }
  return row(n, patch);
}
export const scopedPageReads = page => page.requests.filter(r => r.name === 'list_ops_task_numbered_page_v2');
