import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import test from "node:test"

import {
  getRegistrationManagementNotificationReadiness,
} from "../src/features/tasks/registration-consultation-notification.js"

const root = new URL("../", import.meta.url)

test("management notification readiness follows message facts without gating status edits", () => {
  assert.deepEqual(getRegistrationManagementNotificationReadiness({
    workflowStatus: "consultation_requested",
    studentName: "",
    subject: "영어",
    schoolGrade: "",
    inquiryAt: "",
  }), {
    ready: false,
    eventKey: "registration.case_created",
    missingFields: ["학생 이름", "학년", "문의 시각"],
  })

  assert.deepEqual(getRegistrationManagementNotificationReadiness({
    workflowStatus: "consultation_requested",
    studentName: "김학생",
    subject: "영어",
    schoolGrade: "중2",
    inquiryAt: "2026-09-01T10:00:00+09:00",
  }), {
    ready: true,
    eventKey: "registration.case_created",
    missingFields: [],
  })

  assert.deepEqual(getRegistrationManagementNotificationReadiness({
    workflowStatus: "waiting_current_class",
    studentName: "김학생",
    subject: "영어",
    schoolGrade: "",
    inquiryAt: "",
  }), {
    ready: true,
    eventKey: "registration.waiting_transitioned",
    missingFields: [],
  })

  assert.deepEqual(getRegistrationManagementNotificationReadiness({
    workflowStatus: "registered",
    studentName: "김학생",
    subject: "영어",
    schoolGrade: "중2",
    inquiryAt: "2026-09-01T10:00:00+09:00",
  }), {
    ready: false,
    eventKey: null,
    missingFields: ["현재 진행상태에는 보낼 관리 알림이 없습니다"],
  })
})

test("fact saves and explicit management notification are separate UI actions", async () => {
  const [editor, trackActions, appointmentEditor, actions, service] = await Promise.all([
    readFile(new URL("src/features/tasks/registration-track-editor.tsx", root), "utf8"),
    readFile(new URL("src/features/tasks/registration-application-track-actions.tsx", root), "utf8"),
    readFile(new URL("src/features/tasks/registration-appointment-editor.tsx", root), "utf8"),
    readFile(new URL("src/features/tasks/registration-management-notification-actions.tsx", root), "utf8"),
    readFile(new URL("src/features/tasks/registration-management-notification-preview-service.ts", root), "utf8"),
  ])
  const sliceSave = (source, start, end, anchor = 0) => {
    const from = source.indexOf(start, anchor)
    const to = source.indexOf(end, from + start.length)
    assert.ok(anchor >= 0 && from >= 0 && to > from, `exact fact save scope: ${start}`)
    return source.slice(from, to)
  }
  const factSaves = [
    [sliceSave(trackActions, "async function saveApplication", "useImperativeHandle(ref"), /await saveRegistrationConsultationApplication/u],
    [sliceSave(trackActions, "async function submit()", "async function retryRefresh()", trackActions.indexOf("function finishRefresh()")), /await saveRegistrationConsultationResult/u],
    [sliceSave(appointmentEditor, "async function completeAttempt", "\n  return ("), /await saveRegistrationLevelTestResult/u],
  ]
  const statusSave = sliceSave(editor, "async function changeWorkflowStatus", "const subjectPanelIdsByTrackId")
  assert.match(statusSave, /await setRegistrationWorkflowStatus/u)
  assert.doesNotMatch(statusSave, /ensureRegistrationWorkflowNotificationSourceIds|dispatchRegistrationManagementNotificationSources|previewService\.confirm/u)
  for (const [save, expectedWriter] of factSaves) {
    assert.match(save, expectedWriter)
    assert.doesNotMatch(save, /ensureRegistrationWorkflowNotificationSourceIds|dispatchRegistrationManagementNotificationSources|previewService\.confirm/u)
  }
  assert.match(actions, /previewService.confirm/u)
  assert.match(actions, /dispatchRegistrationManagementNotificationSources/u)
  assert.match(actions, /hasUnsavedChanges/u)
  assert.match(service, /ensure_registration_workflow_notification_v4/u)
  assert.match(actions, /관리팀 알림 보내기/u)
  assert.match(editor, /canManageCase && activeGenericTrack && notificationReadiness\.eventKey/u)
  assert.match(editor, /studentName: detail\.task\.studentName,/u)
  assert.doesNotMatch(editor, /studentName: detail\.task\.studentName \|\| detail\.task\.title/u)
  assert.match(editor, /notificationReadiness\.ready/u)
  assert.match(editor, /notificationReadiness\.missingFields\.join/u)
})

test("database rechecks notification readiness and uses a non-retryable domain error", async () => {
  const sql = await readFile(new URL(
    "supabase/migrations/20260901110400_registration_notification_readiness_decoupling.sql",
    root,
  ), "utf8")

  assert.match(sql, /actor\.role in \('admin', 'staff'\)/u)
  assert.match(sql, /registration_management_notification_not_ready/u)
  assert.match(sql, /errcode = '23514'/u)
  assert.match(sql, /student_name/u)
  assert.match(sql, /school_grade/u)
  assert.match(sql, /inquiry_at/u)
  assert.doesNotMatch(sql, /errcode = '40001'/u)
})
