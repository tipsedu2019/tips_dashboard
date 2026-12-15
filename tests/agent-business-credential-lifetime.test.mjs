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

test('full administrator issuance requires deliberate all-roster confirmation, and leaves older issuance alone', async t => {
  const ui = await mountApiSettings(t);
  await ui.tab('연결 키');
  await ui.flush(() => ui.button('연결 키 발급').click());
  const roster = document.querySelector('#agent-student-roster');
  assert.ok(roster, 'student roster selection must be visible with all classes');
  assert.equal(roster.getAttribute('aria-checked'), 'false');
  await ui.flush(() => roster.click());
  const confirm=document.querySelector('#agent-student-roster-confirm-all');
  assert.ok(confirm);
  assert.equal(ui.button('키 발급').disabled,true);
  const field=(id,value)=>ui.flush(()=>{const e=document.getElementById(id);e.value=value;e.dispatchEvent(new Event('change',{bubbles:true}));});
  await field('agent-mode','write');
  for(const scope of ['class-info:write','weekly-plan:write','lesson-plan:write']) await ui.flush(()=>document.getElementById('agent-'+scope).click());
  await field('agent-calendar','write');
  await field('agent-days','never');
  assert.equal(ui.button('키 발급').disabled,true);
  await ui.flush(()=>confirm.click());
  await ui.flush(()=>ui.button('키 발급').click());
  const result=ui.rpcCalls.filter(call=>call.name.startsWith('create_agent_credential_'));
  assert.equal(result.length,1);
  assert.equal(result[0].name,'create_agent_credential_v3');
  assert.equal(result[0].args.p_confirm_all_student_roster,true);
  assert.equal(result[0].args.p_all_classes,true);
  assert.equal(result[0].args.p_expires_at,'infinity');
  assert.deepEqual(result[0].args.p_class_ids,[]);
  assert.deepEqual([...result[0].args.p_scopes].sort(),['calendar:read','calendar:write','class-details:read','class-info:write','classes:read','lesson-plan:write','schedule:preview','schedule:write','students:read','weekly-plan:write']);
  assert.equal(ui.fetchCalls.length,0);
});

test('changing class access clears both roster consents before returning to all classes', async t => {
  const ui = await mountApiSettings(t);
  await ui.tab('연결 키');
  await ui.flush(() => ui.button('연결 키 발급').click());
  const byId = id => document.getElementById(id);
  await ui.flush(() => byId('agent-student-roster').click());
  await ui.flush(() => byId('agent-student-roster-confirm-all').click());
  const changeClassAccess = value => ui.flush(() => {
    const field = byId('agent-class-access');
    field.value = value;
    field.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await changeClassAccess('selected');
  assert.equal(byId('agent-student-roster').getAttribute('aria-checked'), 'false');
  assert.equal(byId('agent-student-roster-confirm-all'), null);
  await changeClassAccess('all');
  await ui.flush(() => byId('agent-student-roster').click());
  assert.equal(byId('agent-student-roster-confirm-all').getAttribute('aria-checked'), 'false');
  assert.equal(ui.button('키 발급').disabled, true);
  assert.equal(ui.rpcCalls.filter(call => call.name.startsWith('create_agent_credential_')).length, 0);
});

test('protected preview opens the real settings form but cannot issue or search when API is disabled', async t => {
  const ui = await mountApiSettings(t, {apiEnabled:false, previewSettings:true});
  await ui.tab('연결 키');
  await ui.flush(() => ui.button('발급 설정 미리보기').click());
  const byId = id => document.getElementById(id);
  const changeField = (id,value) => ui.flush(() => {
    const field = byId(id);
    field.value = value;
    field.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await changeField('agent-class-access','selected');
  assert.equal(byId('agent-classes'), null);
  await changeField('agent-class-access','all');
  await ui.flush(() => byId('agent-student-roster').click());
  await ui.flush(() => byId('agent-student-roster-confirm-all').click());
  assert.equal(ui.button('키 발급').disabled, true);
  await ui.flush(() => document.querySelector('[role=dialog] form').dispatchEvent(new Event('submit', { bubbles:true,cancelable:true })));
  assert.deepEqual(ui.rpcCalls.map(call => call.name), ['list_agent_credentials_v1']);
  assert.equal(ui.fetchCalls.length, 0);
});
