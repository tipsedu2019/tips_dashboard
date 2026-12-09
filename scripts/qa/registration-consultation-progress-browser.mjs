// Local synthetic browser check. All resources served in memory; no live account, DB, or message dispatch.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const { chromium } = createRequire(process.env.PLAYWRIGHT_PACKAGE || import.meta.url)("playwright");
const { build } = createRequire(process.env.ESBUILD_PACKAGE || import.meta.url)("esbuild");
const origin = "http://127.0.0.1:39998";
const entry = `
import React,{useState} from "react"; import {createRoot} from "react-dom/client";
import {RegistrationConsultationOutcomeEditor} from "./src/features/tasks/registration-application-track-actions.tsx";
import {getRegistrationConsultationProgressPlan,REGISTRATION_WORKFLOW_STATUS_LABELS} from "./src/features/tasks/registration-workflow-status.js";
globalThis.__fixture={writes:[],focus:[],reloads:0};
function App(){
 const phase=location.search.slice(1);
 const status=phase==="protected"?"payment_in_progress":phase==="undecided"?"consultation_requested":phase==="waiting-refresh"?"waiting_new_class":"consultation_completed";
 const [track,setTrack]=useState({id:"synthetic-track",subject:"영어",workflowRevision:4,workflowStatus:status,observationCurrentStatus:phase==="legacy-booked"?"scheduled":null});
 const [consultation,setConsultation]=useState({id:"synthetic-consultation",mode:"phone",status:"completed",outcome:phase==="undecided"||phase==="protected"?null:phase==="waiting-refresh"?"waiting":"undecided",note:"",updatedAt:"initial"});
 const [warning,setWarning]=useState("");
 globalThis.__fixture.advance=()=>setTrack(t=>({...t,workflowStatus:"enrollment_requested",workflowRevision:5}));
 globalThis.__fixture.save = (input) => {
  globalThis.__fixture.writes.push(input);
  const progress=input.applyProgress?getRegistrationConsultationProgressPlan(input):null;
  globalThis.__fixture.receipt={trackId:track.id,workflowStatus:progress?.status||track.workflowStatus,workflowRevision:track.workflowRevision+1};
  globalThis.__fixture.input=input;
  return globalThis.__fixture.receipt;
 };
 return <main><output data-testid="fixture-stage">{REGISTRATION_WORKFLOW_STATUS_LABELS[track.workflowStatus]}</output>
  <RegistrationConsultationOutcomeEditor key={consultation.updatedAt} subject="영어" consultation={consultation} track={track} editable
   onWarning={setWarning} onReload={async()=>{globalThis.__fixture.reloads++; setTrack(t=>({...t,...globalThis.__fixture.receipt})); setConsultation(c=>({...c,outcome:globalThis.__fixture.input.outcome,note:globalThis.__fixture.input.note,updatedAt:String(globalThis.__fixture.reloads)}));}}
    onProgressSaved={v=>globalThis.__fixture.focus.push(v.section)}/>
  <p role="alert">{warning}</p></main>
}
createRoot(document.getElementById("root")).render(<App/>);`;
const stub = {
  name: "fixture-registration-services",
  setup(plugin) {
    plugin.onResolve({ filter: /^(?:\.\/registration-track-service|@\/lib\/supabase)$/ }, args =>
      ({ path: args.path, namespace: "fixtures" }));
    plugin.onLoad({ filter: /.*/, namespace: "fixtures" }, ({ path }) => {
      if (path.endsWith("supabase")) return { contents: "export const supabase={};" };
      const exports = [
        "assignRegistrationTrackDirector","createRegistrationMutationRequestKey","reopenRegistrationTrack","resolveRegistrationMigrationReview",
        "routeRegistrationInquiry","saveRegistrationWaitingDetails","saveRegistrationEnrollmentDetailsGuarded","cancelRegistrationAdmissionBatch",
        "saveRegistrationEnrollmentDetails","updateRegistrationEnrollmentStatus","saveRegistrationEnrollmentRows","saveRegistrationAdmissionChecklist",
        "getRegistrationEnrollmentRuntimeCapability","saveRegistrationEnrollmentDetailsGuardedV2","saveRegistrationAdmissionChecklistGuarded",
        "clearRegistrationTrackServiceCaches","loadOpsRegistrationWorkspaceOptionData","loadRegistrationCaseDetail","setRegistrationTrackMutationCacheInvalidator","cancelRegistrationEnrollment","loadRegistrationEnrollmentStartObservation","setRegistrationAdmissionChecklistItem",
      ];
      return { contents: exports.map(name => `export const ${name}=(...xs)=>"${name}:"+xs[0];`).join("\n")+
        "\nexport const saveRegistrationConsultationResult=(input)=>globalThis.__fixture.save(input);" };
    });
  },
};
const bundle=await build({stdin:{contents:entry,loader:"tsx",resolveDir:process.cwd()},tsconfig:"tsconfig.json",
  bundle:true,write:false,platform:"browser",format:"iife",jsx:"automatic",plugins:[stub],define:{"process.env.NODE_ENV":'"production"'}});
const browser=await chromium.launch({channel:"chrome",headless:true});
try{
 for(const width of [390,1440]){
  const p=await browser.newPage({viewport:{width,height:900},locale:"ko-KR",reducedMotion:"reduce",serviceWorkers:"block"});
  const errors=[], external=[];
  p.on("pageerror", e=>errors.push(e.message));
  await p.routeWebSocket(/.*/,s=>s.close());
  await p.route("**/*", r=>{
   const u=new URL(r.request().url());
   if(u.origin===origin&&u.pathname==="/")return r.fulfill({contentType:"text/html",body:'<!doctype html><html lang="ko"><div id="root"></div><script src="/fixture.js"></script></html>'});
   if(u.origin===origin&&u.pathname==="/fixture.js")return r.fulfill({contentType:"text/javascript",body:Buffer.from(bundle.outputFiles[0].contents)});
   external.push(u.pathname);return r.abort();
  });
  for(const [choice,stage,section] of [["대기","개강반 대기","waiting"],["청강","청강","observation"],["등록","등록","registration"]]){
   await p.goto(origin);
   await p.getByRole("heading",{name:"상담 완료",exact:true}).waitFor();
   assert.equal(await p.getByText("전화상담 결과",{exact:true}).count(),0);
   await p.getByRole("button",{name:"영어 상담 결과 "+choice,exact:true}).click();
   const save=p.getByRole("button",{name:"영어 상담 결과 저장",exact:true});
   if(choice==="대기"){
    assert.equal(await save.isEnabled(),false);
    assert.equal(await p.getByRole("group",{name:"대기 구분"}).getByRole("button").count(),2);
    await p.getByRole("button",{name:"영어 개강반 대기",exact:true}).click();
   }
   await p.getByText(/저장하면 진행상태가/).waitFor();
   await save.click();
   await p.waitForFunction(s=>document.querySelector('[data-testid="fixture-stage"]').textContent===s,stage);
   const state=await p.evaluate(()=>({count:__fixture.writes.length,focus:__fixture.focus,progress:__fixture.input.applyProgress,waitingKind:__fixture.input.waitingKind}));
   assert.deepEqual(state,{count:1,focus:[section],progress:true,waitingKind:choice==="대기"?"current_term_opening":""});
  }
  await p.goto(origin+"/?undecided");
  await p.getByRole("button",{name:"영어 상담 결과 미정",exact:true}).click();
  await p.getByRole("button",{name:"영어 상담 결과 저장",exact:true}).click();
  await p.waitForFunction(()=>document.querySelector('[data-testid="fixture-stage"]').textContent==="상담 완료");
  assert.deepEqual(await p.evaluate(()=>({writes:__fixture.writes.length,focus:__fixture.focus})),{writes:1,focus:[]});
  await p.goto(origin+"/?protected");
  assert.equal(await p.getByRole("button",{name:"영어 상담 결과 등록",exact:true}).isEnabled(),false);
  await p.getByLabel("상담 내용",{exact:true}).fill("합성 보완");
  await p.getByRole("button",{name:"영어 상담 결과 저장",exact:true}).click();
  assert.equal(await p.evaluate(()=>__fixture.input.applyProgress),false);
  assert.equal(await p.evaluate(()=>__fixture.input.outcome),null);
  await p.goto(origin+"/?legacy-booked");
  for(const name of ["대기","등록","미정","미등록"]){
   assert.equal(await p.getByRole("button",{name:"영어 상담 결과 "+name,exact:true}).isEnabled(),false);
  }
  assert.equal(await p.getByRole("button",{name:"영어 상담 결과 청강",exact:true}).isEnabled(),true);
  await p.goto(origin+"/?waiting-refresh");
  await p.getByRole("button",{name:"영어 개강반 대기",exact:true}).click();
  assert.equal(await p.getByRole("button",{name:"영어 상담 결과 저장",exact:true}).isEnabled(),false);
  await p.evaluate(()=>__fixture.advance());
  await p.waitForFunction(()=>document.querySelector('[data-testid="fixture-stage"]').textContent==="등록");
  assert.equal(await p.getByRole("button",{name:"영어 상담 결과 저장",exact:true}).isEnabled(),false);
  await p.getByLabel("상담 내용",{exact:true}).fill("합성 새 메모");
  await p.getByRole("button",{name:"영어 상담 결과 저장",exact:true}).click();
  assert.deepEqual(await p.evaluate(()=>[__fixture.input.applyProgress,__fixture.input.expectedWorkflowRevision]),[false,5]);
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  await p.close();
  console.log(`PASS ${width}px: one write per choice, two waits, next section, protected note only, no external calls`);
 }
} finally {await browser.close()}
