import assert from 'node:assert/strict';
import test from 'node:test';
import { act } from 'react';
import { requestAppNavigation } from '../src/lib/guarded-navigation.ts';
import { setup, button, row } from './helpers/makeup-numbered-harness.mjs';
const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 25)); });
async function ready(t, refund = false, status = 'approval_pending') {
  const p = await setup(t, refund ? { search:'?view=refundPending' } : {});
  window.navigation = Object.assign(new window.EventTarget(), { traverseTo() {} });
  window.HTMLElement.prototype.getClientRects = () => [{width:20,height:20}];
  await act(async () => p.finish(p.numbered()[0], 1, {rows:[row(1, {status: refund ? 'refund_pending' : status})]}));
  await p.catalogs();return p;
}
const confirm = () => document.querySelector('[data-testid="draft-navigation-confirm-dialog"]');
const click = async label => { await act(async () => button(label).click()); await settle(); };

test('untouched new makeup request closes without confirmation', async t => {
  await ready(t);await click('휴보강 신청');await click('저장하지 않고 닫기');
  assert.equal(confirm(),null);assert.equal(document.querySelector('#makeup-reason'),null);
});

test('request close keeps draft on cancel and discards only after confirmation', async t => {
  const p=await ready(t);await click('휴보강 신청');
  await act(async()=>p.observed.patch(value=>({...value,reason:'작성 중인 휴강 사유'})));
  document.querySelector('#makeup-reason').focus();
  await act(async()=>document.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true})));await settle();
  assert.ok(confirm());await click('계속 편집');
  assert.equal(p.observed.input.reason,'작성 중인 휴강 사유');assert.equal(document.activeElement.id,'makeup-reason');
  await click('저장하지 않고 닫기');assert.ok(confirm());await click('변경사항 버리기');
  assert.equal(document.querySelector('#makeup-reason'),null);assert.equal(p.observed.input.reason,'');
  assert.equal(p.requests.some(r=>/create_makeup|transition_makeup/.test(r.name||'')),false);
});

async function openDraftOnPendingList(t) {
  const p = await ready(t, false, 'makeup_pending');
  await click('휴보강 신청');
  await p.catalogs();
  const empty = structuredClone(p.observed.input);
  const slot = { id: 'discard-slot', date: '2026-09-03', startTime: '09:00', endTime: '10:00', classroom: 'B' };
  await act(async () => p.observed.patch(input => ({ ...input, reason: '버릴 합성 초안', makeupSlots: [slot] })));
  return { p, empty, slot };
}

function assertDraftDoesNotReadOrWrite(p) {
  assert.equal(p.context().length, 0, 'the list and draft never fetch reservations');
  assert.equal(p.requests.some(r => /occupancy|collision|create_makeup|transition_makeup|resubmit_makeup/.test(r.name || '') || r.table === 'academic_events'), false);
  assert.equal(button('예약 다시 확인'), undefined);
}

test('discarding a slot draft leaves the pending list in place without rereading or writing', async t => {
  const { p, empty } = await openDraftOnPendingList(t);
  const count = p.numbered().length;
  await click('저장하지 않고 닫기');
  assert.ok(confirm());
  await click('변경사항 버리기');
  assert.equal(document.querySelector('[role="dialog"]'), null);
  assert.deepEqual(p.observed.input, empty);
  assert.equal(p.numbered().length, count);
  assertDraftDoesNotReadOrWrite(p);
});

test('continuing a slot draft keeps its reason and slot without rereading or writing', async t => {
  const { p, slot } = await openDraftOnPendingList(t);
  await click('저장하지 않고 닫기');
  assert.ok(confirm());
  await click('계속 편집');
  assert.ok(document.querySelector('[role="dialog"]'));
  assert.equal(p.observed.input.reason, '버릴 합성 초안');
  assert.deepEqual(p.observed.input.makeupSlots, [slot]);
  assertDraftDoesNotReadOrWrite(p);
});

test('reopening after discarding a slot draft shows clean inputs without reviving an old lookup', async t => {
  const { p, empty } = await openDraftOnPendingList(t);
  await click('저장하지 않고 닫기');
  await click('변경사항 버리기');
  await click('휴보강 신청');
  await p.catalogs();
  assert.deepEqual(p.observed.input, empty);
  assertDraftDoesNotReadOrWrite(p);
});

test('quick search intent and unload protect a request until explicitly discarded', async t => {
  const p=await ready(t);await click('휴보강 신청');
  await act(async()=>p.observed.patch(value=>({...value,reason:'미저장 사유'})));
  const unload=new window.Event('beforeunload',{cancelable:true});window.dispatchEvent(unload);assert.equal(unload.defaultPrevented,true);
  const calls=[];await act(async()=>requestAppNavigation(()=>calls.push('route')));assert.ok(confirm());
  await click('계속 편집');assert.deepEqual(calls,[]);assert.equal(p.observed.input.reason,'미저장 사유');
  await act(async()=>{requestAppNavigation(()=>calls.push('route'));requestAppNavigation(()=>calls.push('repeat'));});
  await click('변경사항 버리기');assert.deepEqual(calls,['route']);
});

test('refund completion note shares navigation protection without triggering its mutation', async t => {
  const p=await ready(t,true);await click('환불완료');await act(async()=>p.observed.patchActionNote('처리 의견 초안'));
  const calls=[];await act(async()=>requestAppNavigation(()=>calls.push('route')));assert.ok(confirm());
  await click('계속 편집');assert.deepEqual(calls,[]);assert.match(document.querySelector('textarea').value,/처리 의견 초안/);
  await act(async()=>requestAppNavigation(()=>calls.push('route')));await click('변경사항 버리기');assert.deepEqual(calls,['route']);
  assert.equal(p.requests.some(r=>/transition_makeup/.test(r.name||'')),false);
});

test('refund failure stays inside the open processing dialog with its note and retry', async t => {
  const p = await ready(t, true);
  await click('환불완료');
  await act(async () => p.observed.patchActionNote('환불 처리 의견'));
  const dialog = document.querySelector('[role="dialog"]');
  const submit = [...dialog.querySelectorAll('button')].find(b => b.textContent.trim() === '환불완료');
  assert.ok(submit);
  const before = p.requests.length;
  await act(async () => submit.click());
  const processingRead = p.requests.slice(before).find(r => r.table);
  assert.ok(processingRead, 'processing validates current data before mutation');
  await act(async () => processingRead.reject(new Error('temporary upstream failure')));
  assert.ok(dialog.querySelector('[role="alert"]'), 'failure belongs to the current dialog');
  assert.equal(dialog.querySelector('textarea').value, '환불 처리 의견');
  assert.equal(submit.disabled, false);
});

test('makeup first read failure preserves search and does not claim no applications', async t => {
  const p = await setup(t);
  await act(async () => p.numbered()[0].reject(new Error('private read timeout')));
  assert.equal(document.body.textContent.includes('표시할 신청서가 없습니다.'), false);
  assert.equal(document.body.textContent.includes('private read timeout'), false);
  assert.ok(document.querySelector('input[type="search"]'));
});


test('long makeup request keeps its title and actions outside the scrollable input body', async t => {
  const p = await ready(t);
  await click('휴보강 신청');
  const dialog = document.querySelector('[role="dialog"]');
  const body = dialog.querySelector('[data-slot="scrollable-dialog-body"]');
  const footer = dialog.querySelector('[data-slot="scrollable-dialog-footer"]');
  assert.ok(body && footer, 'long input uses a bounded body with a separate action area');
  assert.equal(body.parentElement, dialog);
  assert.equal(footer.parentElement, dialog);
  assert.ok(!body.contains(dialog.querySelector('[data-slot="dialog-title"]')));
  assert.ok(body.contains(document.querySelector('#makeup-reason')));
  assert.ok(footer.contains(button('상신')));
  assert.equal(dialog.querySelector('form'), null, 'the layout must not introduce implicit Enter submission');
  await act(async () => p.observed.patch(value => ({...value, reason: '가상 미저장 내용'})));
  const submit = button('상신');
  const handler = submit[Object.keys(submit).find(key => key.startsWith('__reactProps'))].onClick;
  await act(async () => handler());
  assert.ok(footer.querySelector('[role="alert"]'), 'validation feedback stays with the visible actions');
  assert.equal(document.querySelector('#makeup-reason').value, '가상 미저장 내용');
  assert.equal(p.requests.some(r => /create_makeup|transition_makeup/.test(r.name || '')), false);
});
