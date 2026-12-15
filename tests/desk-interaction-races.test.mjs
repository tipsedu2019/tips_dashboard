import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { JSDOM } from "jsdom";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import ts from "typescript";

const require = createRequire(import.meta.url);
const receipt = "12121212-1234-4123-8123-121212121211";
const native = (tag) => ({children, size, variant, ...props}) => React.createElement(tag, props, children);

async function fixture(t, filename, exportName) {
  const dom = new JSDOM("<div id='root'></div>", { url:"https://fixture.invalid/", pretendToBeVisual:true });
  const { window } = dom;
  const restore = new Map();
  for (const [key, value] of Object.entries({
    window, document:window.document, HTMLElement:window.HTMLElement,
    FormData:window.FormData, requestAnimationFrame:window.requestAnimationFrame.bind(window),
    IS_REACT_ACT_ENVIRONMENT:true,
  })) {
    restore.set(key,Object.getOwnPropertyDescriptor(globalThis,key));
    Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
  }
  const rpc = [], lookups = [];
  const deferred = (queue) => (...args) => new Promise(resolve => queue.push({args,resolve}));
  const stub = {
    auth:{
      getSession:async () => ({data:{session:{access_token:"synthetic-staff"}}}),
      onAuthStateChange:() => ({data:{subscription:{unsubscribe(){}}}}),
    },
    rpc:(...args) => ({abortSignal: deferred(rpc).bind(null,...args)}),
  };
  restore.set("fetch",Object.getOwnPropertyDescriptor(globalThis,"fetch"));
  globalThis.fetch = deferred(lookups);
  const title = new URL("../src/features/desk-console/"+filename, import.meta.url);
  const contracts = {
    "./inbox-contract.mjs":await import("../src/features/desk-console/inbox-contract.mjs"),
    "./private-lookup-contract.mjs":await import("../src/features/desk-console/private-lookup-contract.mjs"),
  };
  const override = {
    ...contracts, "@/lib/supabase":{supabase:stub}, "@/components/ui/button":{Button:native("button")},
    "@/components/ui/input":{Input:native("input")}, "@/components/ui/native-select":{NativeSelect:native("select")},
    "@/components/data-table/data-table-surface":{DATA_TABLE_LAYOUT_CLASS_NAME:"",DataTableToolbar:native("div")},
  };
  const compiled = ts.transpileModule(readFileSync(title,"utf8"),{fileName:filename,compilerOptions:{
    target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,
  }}).outputText;
  const mod={exports:{}};
  new Function("require","module","exports",compiled)(key => override[key] ?? require(key),mod,mod.exports);
  const root=createRoot(window.document.querySelector("#root"));
  t.after(async () => {
    await act(async () => root.unmount());
    window.close();
    for(const [key,value] of restore) {
      if(value) Object.defineProperty(globalThis,key,value);
      else delete globalThis[key];
    }
  });
  await act(async () => root.render(React.createElement(mod.exports[exportName])));
  const query = (q) => window.document.querySelector(q);
  const event = (node,type) => node.dispatchEvent(new window.Event(type,{bubbles:true,cancelable:true}));
  const submit = () => act(async () => event(query("form"),"submit"));
  const input = async (name,value) => act(async () => {
    const element = query(`[name="${name}"]`);
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,"value").set.call(element,value);
    event(element,"input");
  });
  return {query,event,submit,input,rpc,lookups};
}

const result = (name) => Response.json({
  outcome:"matched",student:{name,school:"합성학교",grade:"고2",gradeMismatch:false},
  classes:[{className:"합성수업",status:"confirmed",date:"2026-12-14",startTime:"13:00",site:"본관",room:"3강"}],
});

test("editing any lookup field clears a displayed match and discards an unresolved older match", async t => {
  const f=await fixture(t,"private-lookup.tsx","PrivateDeskLookup");
  await f.input("name","첫 합성학생");
  await f.submit();
  await act(async () => f.lookups[0].resolve(result("첫 합성학생")));
  assert.match(f.query("h2").textContent,/첫 합성학생/);
  await f.input("school","다른학교");
  assert.equal(Boolean(f.query("h2")),false,"an edit clears the previous person without another request");
  await f.submit();
  assert.equal(f.lookups.length,2);
  await f.input("grade","고2");
  await f.submit();
  assert.equal(f.lookups.length,3);
  assert.equal(f.lookups[1].args[1].signal.aborted,true);
  await act(async () => f.lookups[2].resolve(result("최신 합성학생")));
  await act(async () => f.lookups[1].resolve(result("오래된 합성학생")));
  assert.match(f.query("h2").textContent,/최신 합성학생/);
  assert.equal(f.lookups.length,3);
});

test("site remains pinned while an acknowledgement may commit, then unlocks with the receipt", async t => {
  const f=await fixture(t,"management-inbox.tsx","ManagementDeskInbox");
  await act(async () => { f.query("select").value="본관"; f.event(f.query("select"),"change"); });
  await f.submit();
  await act(async () => f.rpc[0].resolve({data:{items:[{id:receipt,site:"본관",purpose:"class",createdAt:new Date().toISOString()}],hasMore:false,serverNow:new Date().toISOString()},error:null}));
  assert.match(f.query("li").textContent,/본관.*수업/);
  assert.match(f.query("[data-desk-receipt]").getAttribute("aria-label"),/본관.*수업.*확인/);
  assert.equal(f.query("input,textarea"),null);
  await act(async () => f.query("[data-desk-receipt]").click());
  assert.equal(f.query("select").disabled,true);
  assert.deepEqual(f.rpc[1].args[1],{p_site:"본관",p_ack:receipt});
  // A frame can run while React still has the reload button disabled.
  globalThis.requestAnimationFrame = callback => { callback(0); return 1; };
  await act(async () => f.rpc[1].resolve({data:{status:"acknowledged"},error:null}));
  assert.equal(document.activeElement === f.query("button[type=submit]"),true,"focus after the acknowledgement commit");
  assert.equal(f.query("select").disabled,false);
  assert.match(f.query('[role="status"]').textContent,/확인했어요/);
  assert.equal(Boolean(f.query("[data-desk-receipt]")),false,"acknowledgement removes its row");
  assert.equal(f.rpc.length,2);
});

test("the inbox drops legacy identities and uncertain acknowledgements without a second action", async t => {
  const f=await fixture(t,"management-inbox.tsx","ManagementDeskInbox");
  await act(async () => { f.query("select").value="본관"; f.event(f.query("select"),"change"); });
  const serverNow=new Date().toISOString();
  const item={id:receipt,site:"본관",purpose:"payment",createdAt:serverNow};
  const reply=(row) => ({data:{items:[row],hasMore:false,serverNow},error:null});
  await f.submit();
  await act(async () => f.rpc[0].resolve(reply({...item,name:"합성방문"})));
  assert.equal(f.query("li"),null);
  assert.doesNotMatch(document.body.innerHTML,/합성방문/);
  assert.match(f.query('[role="status"]').textContent,/열 수 없어요/);

  await f.submit();
  await act(async () => f.rpc[1].resolve(reply(item)));
  const button=f.query("[data-desk-receipt]");
  await act(async () => { button.click(); button.click(); });
  assert.equal(f.rpc.length,3,"double click must acknowledge at most once");
  await act(async () => f.rpc[2].resolve({data:null,error:{message:"합성방문"}}));
  assert.equal(f.query("li"),null);
  assert.doesNotMatch(document.body.innerHTML,/합성방문|확인했어요/);
  assert.match(f.query('[role="status"]').textContent,/불확실/);
  assert.equal(document.activeElement === f.query("button[type=submit]"),true);
  assert.equal(f.rpc.length,3,"no resend or automatic refresh");
  assert.equal(f.lookups.length,0,"a visitor request never performs a student lookup");
});
