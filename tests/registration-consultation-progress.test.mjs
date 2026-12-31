import assert from 'node:assert/strict'
import {test} from 'node:test'
import {
  getRegistrationConsultationProgressPlan, getRegistrationWorkflowStatusOptions,
  getRegistrationWorkflowViewKey, REGISTRATION_WORKFLOW_STATUS_LABELS,
} from '../src/features/tasks/registration-workflow-status.js'
import {getRegistrationConsultationProgressSaveState as getRegistrationConsultationOutcomeSaveState} from '../src/features/tasks/registration-track-model.js'

test('fact-first v1 keeps outcome intent at consultation completion until its next section is saved',()=>{
  const cases=[
    ['undecided','','consultation_completed',null],
    ['waiting','current_class','consultation_completed','waiting'],
    ['waiting','current_term_opening','consultation_completed','waiting'],
    ['waiting','next_term_opening','consultation_completed','waiting'],
    ['observation','','consultation_completed','observation'],
    ['enrollment','','consultation_completed','registration'],
    ['not_registered','','not_registered',null],
  ]
  for(const [outcome,waitingKind,status,section] of cases){
    const plan=getRegistrationConsultationProgressPlan({outcome,waitingKind})
    assert.deepEqual([plan?.status??null,plan?.section??null],[status,section])
  }
  assert.equal(getRegistrationWorkflowViewKey('observation_booking_pending'),'observation')
  assert.equal(REGISTRATION_WORKFLOW_STATUS_LABELS.observation_booking_pending,'청강 미예약')
})

test('waiting subtype belongs to the later waiting editor and cannot change consultation on its own',()=>{
  const base={canEdit:true,savedOutcome:'undecided',draftOutcome:'waiting',draftNote:'의사 확인'}
  for (const draftWaitingKind of ['', 'current_class', 'current_term_opening', 'next_term_opening']) {
    const state=getRegistrationConsultationOutcomeSaveState({...base,draftWaitingKind})
    assert.equal(state.canSave,true)
    assert.equal(state.applyProgress,true)
    assert.deepEqual(state.plan,{status:'consultation_completed',section:'waiting'})
  }
  const missingNote=getRegistrationConsultationOutcomeSaveState({...base,draftWaitingKind:'current_class',draftNote:'  '})
  assert.equal(missingNote.canSave,false)
  assert.equal(missingNote.needsNote,true)
  const corrected=getRegistrationConsultationOutcomeSaveState({
    canEdit:true,workflowStatus:'consultation_completed',savedOutcome:'waiting',draftOutcome:'waiting',
    savedNote:'의사 확인',draftNote:'의사 확인',savedWaitingKind:'current_class',draftWaitingKind:'current_term_opening',
    outcomeChoiceTouched:true,
  })
  assert.equal(corrected.canSave,false)
  assert.equal(corrected.applyProgress,false)
  const note=getRegistrationConsultationOutcomeSaveState({canEdit:true,savedOutcome:'waiting',draftOutcome:'waiting',savedNote:'이전',draftNote:'보완',draftWaitingKind:'',allowProgressSelection:false})
  assert.equal(note.canSave,true)
  assert.equal(note.applyProgress,false)
})

test('the compatibility helper keeps one opening alias and excludes booking pending as a target',()=>{
  for(const currentStatus of ['waiting_next_opening','waiting_new_class','consultation_completed']){
    const opts=getRegistrationWorkflowStatusOptions({viewerRole:'staff',currentStatus})
    assert.equal(opts.filter(x=>x.label==='개강예정반 대기').length,1)
    assert.equal(opts.find(x=>x.label==='개강예정반 대기')?.value,currentStatus==='waiting_next_opening'?currentStatus:'waiting_new_class')
    assert.ok(!opts.some(x=>x.value==='observation_booking_pending'))
  }
})

test('same retained waiting draft after another staff member moved to enrollment is a note-only edit',()=>{
  const plan=getRegistrationConsultationOutcomeSaveState({
    canEdit:true,savedOutcome:'waiting',draftOutcome:'waiting',savedNote:'이전',draftNote:'보완',
    savedWaitingKind:'',draftWaitingKind:'current_class',outcomeChoiceTouched:false,
    workflowStatus:'enrollment_requested',
  })
  assert.equal(plan.canSave,true)
  assert.equal(plan.applyProgress,false)
  assert.equal(plan.plan,null)
})

test('protected consultation without an outcome can save only its first note',()=>{
  const base={canEdit:true,savedOutcome:null,draftOutcome:"",workflowStatus:"registered",allowProgressSelection:false}
  assert.equal(getRegistrationConsultationOutcomeSaveState(base).canSave,false)
  const note=getRegistrationConsultationOutcomeSaveState({...base,draftNote:"내용"})
  assert.equal(note.canSave,true)
  assert.equal(note.applyProgress,false)
  assert.equal(note.plan,null)
})


test('saving a decline advances an active stage and explicitly reselecting repairs an existing mismatch',()=>{
  const draft={canEdit:true,draftOutcome:'not_registered',workflowStatus:'consultation_completed',savedNote:'합성',draftNote:'합성'}
  for(const savedOutcome of ['undecided', 'not_registered']){
    const state=getRegistrationConsultationOutcomeSaveState({...draft,savedOutcome,outcomeChoiceTouched:true})
    assert.equal(state.canSave,true)
    assert.equal(state.applyProgress,true)
    assert.deepEqual(state.plan,{status:'not_registered',section:null})
    const incomplete=getRegistrationConsultationOutcomeSaveState({
      ...draft,savedOutcome,outcomeChoiceTouched:true,draftNote:'  \t ',
    })
    assert.equal(incomplete.needsNote,true)
    assert.equal(incomplete.canSave,false)
    const payment=getRegistrationConsultationOutcomeSaveState({
      ...draft,savedOutcome,outcomeChoiceTouched:true,workflowStatus:'payment_in_progress',allowProgressSelection:true,
    })
    assert.equal(payment.canSave,false)
    assert.equal(payment.applyProgress,false)
  }
  const note=getRegistrationConsultationOutcomeSaveState({...draft,savedOutcome:'not_registered',draftNote:'메모만 수정'})
  assert.equal(note.canSave,true)
  assert.equal(note.applyProgress,false)
  const protectedStage=getRegistrationConsultationOutcomeSaveState({...draft,savedOutcome:'not_registered',
    workflowStatus:'registered',allowProgressSelection:false,outcomeChoiceTouched:true})
  assert.equal(protectedStage.canSave,false)
  assert.equal(protectedStage.applyProgress,false)
  const alreadyDeclined=getRegistrationConsultationOutcomeSaveState({...draft,savedOutcome:'not_registered',
    workflowStatus:'not_registered',outcomeChoiceTouched:true})
  assert.equal(alreadyDeclined.canSave,false)
})

test('rendered consultation editor saves a previously selected decline once, with no second status action', async (t)=>{
  const { JSDOM } = await import('jsdom')
  const { createElement, act } = await import('react')
  const { loadNotificationComponent } = await import('./helpers/notification-component-loader.mjs')
  const dom = new JSDOM('<div id="root"></div>', {url:'https://fixture.invalid/admin/registration'})
  const previous = {window:globalThis.window,document:globalThis.document,IS_REACT_ACT_ENVIRONMENT:globalThis.IS_REACT_ACT_ENVIRONMENT}
  Object.assign(globalThis,{window:dom.window,document:dom.window.document,IS_REACT_ACT_ENVIRONMENT:true})
  const { createRoot } = await import('react-dom/client')
  const root = createRoot(document.getElementById('root'))
  t.after(async()=>{await act(async()=>root.unmount());dom.window.close();Object.assign(globalThis,previous)})
  const calls=[]
  let reloads=0
  const {RegistrationConsultationOutcomeEditor}=loadNotificationComponent('src/features/tasks/registration-application-track-actions.tsx',new Map([
    ['./registration-track-service',{setRegistrationTrackMutationCacheInvalidator(){},createRegistrationMutationRequestKey:()=> 'fixture-save-decline',
      saveRegistrationConsultationResult:async(input)=>{calls.push(input);return {trackId:'track',consultationId:'consultation',workflowStatus:'not_registered'}}}],
  ]))
  await act(async()=>root.render(createElement(RegistrationConsultationOutcomeEditor,{
    subject:'영어',consultation:{id:'consultation',trackId:'track',outcome:'not_registered',status:'completed',updatedAt:'2026-12-12T09:00:00Z',note:'합성'},
    track:{id:'track',workflowStatus:'consultation_completed',workflowRevision:7},editable:true,
    onReload:async()=>{reloads++},onWarning:message=>assert.fail(message),
    onProgressSaved:()=>assert.fail('decline does not navigate to a follow-up editor'),
  })))
  const save=()=>document.querySelector('button[aria-label="영어 상담 결과 저장"]')
  assert.equal(save().disabled,true)
  await act(async()=>document.querySelector('button[aria-label="영어 상담 결과 미등록"]').click())
  assert.equal(calls.length,0)
  assert.equal(save().disabled,false)
  await act(async()=>save().click())
  assert.equal(calls.length,1)
  assert.equal(calls[0].outcome,'not_registered')
  assert.equal(calls[0].note,'합성')
  assert.equal(calls[0].applyProgress,true)
  assert.equal(calls[0].expectedWorkflowRevision,7)
  assert.equal(reloads,1)
})

test('terminal statuses (not_registered, inquiry_only, registered) remain editable in consultation outcome editor while payment_in_progress stays locked', async (t)=>{
  for (const workflowStatus of ['not_registered', 'inquiry_only', 'registered']) {
    const state = getRegistrationConsultationOutcomeSaveState({
      canEdit: true,
      savedOutcome: 'not_registered',
      draftOutcome: 'undecided',
      savedNote: '실수로 미등록 저장',
      draftNote: '상담 완료로 수정',
      workflowStatus,
      outcomeChoiceTouched: true,
    })
    assert.equal(state.canSave, true, `${workflowStatus} should allow changing outcome`)
    assert.equal(state.applyProgress, true, `${workflowStatus} should apply progress`)
    assert.deepEqual(state.plan, { status: 'consultation_completed', section: null })
  }
  const paymentLocked = getRegistrationConsultationOutcomeSaveState({
    canEdit: true,
    savedOutcome: 'enrollment',
    draftOutcome: 'undecided',
    savedNote: '합성',
    draftNote: '합성',
    workflowStatus: 'payment_in_progress',
    outcomeChoiceTouched: true,
  })
  assert.equal(paymentLocked.canSave, false)
  assert.equal(paymentLocked.applyProgress, false)

  const { JSDOM } = await import('jsdom')
  const { createElement, act } = await import('react')
  const { loadNotificationComponent } = await import('./helpers/notification-component-loader.mjs')
  const dom = new JSDOM('<div id="root"></div>', {url:'https://fixture.invalid/admin/registration'})
  const previous = {window:globalThis.window,document:globalThis.document,IS_REACT_ACT_ENVIRONMENT:globalThis.IS_REACT_ACT_ENVIRONMENT}
  Object.assign(globalThis,{window:dom.window,document:dom.window.document,IS_REACT_ACT_ENVIRONMENT:true})
  const { createRoot } = await import('react-dom/client')
  const root = createRoot(document.getElementById('root'))
  t.after(async()=>{await act(async()=>root.unmount());dom.window.close();Object.assign(globalThis,previous)})
  const calls=[]
  const {RegistrationConsultationOutcomeEditor}=loadNotificationComponent('src/features/tasks/registration-application-track-actions.tsx',new Map([
    ['./registration-track-service',{setRegistrationTrackMutationCacheInvalidator(){},createRegistrationMutationRequestKey:()=> 'fixture-unlock-decline',
      saveRegistrationConsultationResult:async(input)=>{calls.push(input);return {trackId:'track',consultationId:'consultation',workflowStatus:'consultation_completed'}}}],
  ]))
  await act(async()=>root.render(createElement(RegistrationConsultationOutcomeEditor,{
    subject:'영어',consultation:{id:'consultation',trackId:'track',outcome:'not_registered',status:'completed',updatedAt:'2026-12-31T09:00:00Z',note:'실수로 미등록'},
    track:{id:'track',workflowStatus:'not_registered',workflowRevision:3},editable:true,
    onReload:async()=>{},onWarning:message=>assert.fail(message),
  })))
  const undecided=document.querySelector('button[aria-label="영어 상담 결과 미정"]')
  assert.equal(undecided.disabled,false)
  await act(async()=>undecided.click())
  await act(async()=>document.querySelector('button[aria-label="영어 상담 결과 저장"]').click())
  assert.equal(calls.length,1)
  assert.equal(calls[0].outcome,'undecided')
  assert.equal(calls[0].applyProgress,true)
})
