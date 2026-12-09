import assert from 'node:assert/strict'
import {test} from 'node:test'
import {
  getRegistrationConsultationProgressPlan, getRegistrationWorkflowStatusOptions,
  getRegistrationWorkflowViewKey, REGISTRATION_WORKFLOW_STATUS_LABELS,
} from '../src/features/tasks/registration-workflow-status.js'
import {getRegistrationConsultationProgressSaveState as getRegistrationConsultationOutcomeSaveState} from '../src/features/tasks/registration-track-model.js'

test('each consultation outcome has the intended progress and next input without completing enrollment',()=>{
  const cases=[
    ['undecided','','consultation_completed',null],
    ['waiting','current_class','waiting_current_class','waiting'],
    ['waiting','current_term_opening','waiting_new_class','waiting'],
    ['waiting','next_term_opening','waiting_next_opening','waiting'],
    ['observation','','observation_booking_pending','observation'],
    ['enrollment','','enrollment_requested','registration'],
    ['not_registered','',null,null],
  ]
  for(const [outcome,waitingKind,status,section] of cases){
    const plan=getRegistrationConsultationProgressPlan({outcome,waitingKind})
    assert.deepEqual([plan?.status??null,plan?.section??null],[status,section])
  }
  assert.equal(getRegistrationWorkflowViewKey('observation_booking_pending'),'observation')
  assert.equal(REGISTRATION_WORKFLOW_STATUS_LABELS.observation_booking_pending,'청강')
})

test('waiting subtype is needed only to advance; notes alone never choose it or regress status',()=>{
  const base={canEdit:true,savedOutcome:'undecided',draftOutcome:'waiting'}
  assert.equal(getRegistrationConsultationOutcomeSaveState({...base,draftWaitingKind:''}).canSave,false)
  assert.equal(getRegistrationConsultationOutcomeSaveState({...base,draftWaitingKind:'current_class'}).canSave,true)
  const corrected=getRegistrationConsultationOutcomeSaveState({canEdit:true,savedOutcome:'waiting',draftOutcome:'waiting',savedWaitingKind:'current_class',draftWaitingKind:'current_term_opening',outcomeChoiceTouched:true})
  assert.equal(corrected.canSave,true)
  const note=getRegistrationConsultationOutcomeSaveState({canEdit:true,savedOutcome:'waiting',draftOutcome:'waiting',savedNote:'이전',draftNote:'보완',draftWaitingKind:'',allowProgressSelection:false})
  assert.equal(note.canSave,true)
  assert.equal(note.applyProgress,false)
})

test('old opening status stays selectable as one alias; booking pending is not a manual target',()=>{
  for(const currentStatus of ['waiting_next_opening','waiting_new_class','consultation_completed']){
    const opts=getRegistrationWorkflowStatusOptions({viewerRole:'staff',currentStatus})
    assert.equal(opts.filter(x=>x.label==='개강반 대기').length,1)
    assert.equal(opts.find(x=>x.label==='개강반 대기')?.value,currentStatus==='waiting_next_opening'?currentStatus:'waiting_new_class')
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
