import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { loadDeskInbox, acknowledgeDeskVisit } from '../src/features/desk-console/inbox-contract.mjs';

const id = 'a1295da3-7866-4608-b8d1-7dd1f8fb106d';
const item = { id, site: '본관', purpose: 'consultation', createdAt: '2026-12-12T05:00:00Z' };
const serverNow = '2026-12-12T05:05:00Z';
test('asks for only the chosen site and projects an exact response', async () => {
  const calls = [];
  const result = await loadDeskInbox(async (...args) => {
    calls.push(args);
    return { data: { items: [item], hasMore: false, serverNow }, error: null };
  }, '본관');
  assert.equal(result.kind, 'ready');
  assert.deepEqual(result.items, [item]);
  assert.equal(result.serverNow,serverNow);
  assert.deepEqual(calls, [['desk_management_inbox_timed_v1', { p_site: '본관' }]]);
});
test('rejects unknown site without making a DB request', async () => {
  const result = await loadDeskInbox(() => assert.fail('read attempted'), '전체');
  assert.equal(result.kind, 'unavailable');
});
test('fails closed for malformed, nested, extra or unbounded data', async () => {
  const bad = [
    { items:[item], hasMore:false },
    { items:[item], hasMore:false, serverNow:"invalid" },
    { items: [{ ...item, name: '합성방문자' }], hasMore: false, serverNow },
    { items: [{ ...item, name: null }], hasMore: false, serverNow },
    { items: [{ id, purpose: item.purpose, name: '합성방문자', createdAt: item.createdAt }], hasMore: false, serverNow },
    { items: [{ ...item, site: '별관' }], hasMore: false, serverNow },
    { items: [{ ...item, purpose: '합성방문자' }], hasMore: false, serverNow },
    { items: [{ ...item, phone: 'synthetic' }], hasMore: false, serverNow },
    { items: [{ ...item, createdAt: '2026-02-30T01:00:00Z' }], hasMore: false, serverNow },
    { items: [item, item], hasMore: false, serverNow },
    { items: Array(21).fill(item), hasMore: true, serverNow },
    { items: [item], hasMore: false, allSites: true, serverNow },
  ];
  for (const data of bad) {
    assert.deepEqual(await loadDeskInbox(async () => ({ data, error: null }), '본관'), { kind: 'unavailable' });
  }
});
test('unavailable queue is not a successful empty inbox', async () => {
  assert.deepEqual(await loadDeskInbox(async () => ({ data: null, error: { code: '42501' } }), '별관'), { kind: 'unavailable' });
  assert.deepEqual(await loadDeskInbox(async () => ({ data: { items: [], hasMore: false, serverNow }, error: null }), '별관'), { kind: 'ready', items: [], hasMore: false, serverNow });
});
test('acknowledgement requires an exact site and receipt; unknown is not acknowledged', async () => {
  const calls = [];
  const success = await acknowledgeDeskVisit(async (...args) => {
    calls.push(args);
    return { data: { status: 'acknowledged' }, error: null };
  }, '본관', id);
  assert.equal(success.kind, 'acknowledged');
  assert.deepEqual(calls, [['desk_management_inbox_v1', { p_site: '본관', p_ack: id }]]);
  assert.equal((await acknowledgeDeskVisit(async () => ({ data: null, error: {} }), '본관', id)).kind, 'unavailable');
  assert.equal((await acknowledgeDeskVisit(async () => ({ data: { status: 'acknowledged', name: '합성방문자' } }), '본관', id)).kind, 'unavailable');
  assert.equal((await acknowledgeDeskVisit(() => assert.fail('ack attempted'), '본관', 'invalid')).kind, 'unavailable');
});
test('staff-only surface does not preload, poll, or persist requests', async () => {
  const source = await readFile(new URL('../src/features/desk-console/management-inbox.tsx', import.meta.url), 'utf8');
  assert.match(source, /onSubmit=/);
  assert.match(source, /visibilitychange/);
  assert.doesNotMatch(source, /setInterval|localStorage|sessionStorage|pushState|console\./);
  assert.doesNotMatch(source, /fetch\(|item\.name|visitor_?name|<Input|<Textarea/iu);
});
test('both private desk pages hide unusable controls from non-staff dashboard roles', async () => {
  for (const slug of ['desk','desk/lookup']) {
    const source = await readFile(new URL(`../src/app/admin/${slug}/page.tsx`, import.meta.url), 'utf8');
    assert.match(source, /<StaffDeskGate>/);
  }
  const gate = await readFile(new URL('../src/features/desk-console/staff-desk-gate.tsx', import.meta.url), 'utf8');
  assert.match(gate, /role !== "staff"/);
});
test('desk staff pages cannot access the production project from Preview', async () => {
  const { deskUiCompatible } = await import('../src/features/desk-console/ui-environment.mjs');
  const production = 'https://slnjqlzzhewblvttiidk.supabase.co';
  const isolated = 'https://a1234567890123456789.supabase.co';
  assert.equal(deskUiCompatible({ VERCEL_ENV:'preview', NEXT_PUBLIC_SUPABASE_URL:production, TIPS_DESK_PREVIEW_SUPABASE_URL:production }), false);
  assert.equal(deskUiCompatible({ VERCEL_ENV:'preview', NEXT_PUBLIC_SUPABASE_URL:isolated }), false);
  assert.equal(deskUiCompatible({ VERCEL_ENV:'preview', NEXT_PUBLIC_SUPABASE_URL:isolated, TIPS_DESK_PREVIEW_SUPABASE_URL:isolated+'/' }), true);
  assert.equal(deskUiCompatible({ VERCEL_ENV:'preview', NEXT_PUBLIC_SUPABASE_URL:'http://localhost:3333', TIPS_DESK_PREVIEW_SUPABASE_URL:'http://localhost:3333' }), false);
  assert.equal(deskUiCompatible({ NEXT_PUBLIC_SUPABASE_URL:'http://127.0.0.1:3333', TIPS_DESK_PREVIEW_SUPABASE_URL:'http://127.0.0.1:3333' }), true);
  assert.equal(deskUiCompatible({ VERCEL_ENV:'production', NEXT_PUBLIC_SUPABASE_URL:production }), true);
  assert.equal(deskUiCompatible({ VERCEL_ENV:'production', NEXT_PUBLIC_SUPABASE_URL:isolated }), false);
  assert.equal(deskUiCompatible({ NEXT_PUBLIC_SUPABASE_URL:'http://127.0.0.1:3333', TIPS_DESK_PREVIEW_SUPABASE_URL:'http://127.0.0.1:4444' }), false);
});
