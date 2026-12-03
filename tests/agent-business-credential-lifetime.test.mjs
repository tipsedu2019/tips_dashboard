// Business connection settings only. No external HTTP or real secret is used.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mountApiSettings } from './helpers/api-settings-ui.mjs';
import { agentOpenApi } from '../src/features/agent-api/server/openapi.ts';

test('finite is the default, unlimited requires an explicit selection', async t => {
  const ui = await mountApiSettings(t);
  await ui.tab('연결 키');
  await ui.flush(() => ui.button('연결 키 발급').click());
  const select = document.querySelector('#agent-days');
  assert.deepEqual([...select.options].map(o => [o.value, o.label]), [['1', '1일'], ['7', '7일'], ['30', '30일'], ['never', '무제한']]);
  assert.equal(select.value, '1');
  await ui.flush(() => { select.value = 'never'; select.dispatchEvent(new Event('change', { bubbles: true })); });
  await ui.flush(() => ui.button('키 발급').click());
  const calls = ui.rpcCalls.filter(call => call.name === 'create_agent_credential_v2');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].args.p_expires_at, 'infinity');
  assert.equal(ui.fetchCalls.length, 0);
});
test('business inventory labels explicit null as unlimited, not expired; no mutation on read', async t => {
  const base = { id:'1', label:'합성 연결', scopes:['classes:read'], classIds:[], revokedAt:null, lastUsedAt:null, expiresAt:null };
  const ui = await mountApiSettings(t, {response:{data:{items:[base,{...base,id:'2',label:'폐기 연결',revokedAt:'2026-01-01T00:00:00Z'},{...base,id:'3',label:'만료 연결',expiresAt:'2025-01-01T00:00:00Z'}],total:3},error:null}});
  await ui.tab('연결 키');
  const rows = [...document.querySelectorAll('tbody tr')];
  assert.match(rows[0].textContent,/사용 가능/);
  assert.equal(rows[0].querySelectorAll('td')[3].textContent, '무제한');
  assert.equal(rows[0].querySelector('button').disabled, false);
  assert.match(rows[1].textContent,/폐기됨/);
  assert.equal(rows[1].querySelector('button').disabled, true);
  assert.match(rows[2].textContent,/만료됨/);
  assert.equal(rows[2].querySelector('button').disabled, true);
  assert.deepEqual(ui.rpcCalls.map(call => call.name), ['list_agent_credentials_v1']);
});
test('only business credential expiry is nullable; preview tokens keep an ISO expiry', () => {
  const {Connection, Preview} = agentOpenApi.components.schemas;
  assert.deepEqual(Connection.properties.expiresAt.type, ['string','null']);
  assert.ok(Connection.required.includes('expiresAt'));
  assert.equal(Preview.properties.expiresAt.type, 'string');
  assert.equal(Preview.properties.expiresAt.format, 'date-time');
});
