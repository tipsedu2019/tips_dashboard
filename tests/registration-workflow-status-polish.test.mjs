import test from "node:test"
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"

test("changeWorkflowStatus guards unsaved draft changes via onRequestLocalNavigation", async () => {
  const source = await readFile(
    new URL("../src/features/tasks/registration-track-editor.tsx", import.meta.url),
    "utf8",
  )
  const start = source.indexOf("async function changeWorkflowStatus")
  const end = source.indexOf("const subjectPanelIdsByTrackId", start)
  assert.ok(start > 0 && end > start)
  const body = source.slice(start, end)

  assert.match(body, /if \(dirtyKeysRef\.current\.size > 0 && onRequestLocalNavigation\)/)
  assert.match(body, /onRequestLocalNavigation\(\(\) => \{ void commitStatusChange\(\) \}\)/)
  assert.match(body, /await commitStatusChange\(\)/)
})

test("changeWorkflowStatus maps known workflow status error codes to Korean and hides raw snake_case errors", async () => {
  const source = await readFile(
    new URL("../src/features/tasks/registration-track-editor.tsx", import.meta.url),
    "utf8",
  )
  const start = source.indexOf("async function changeWorkflowStatus")
  const end = source.indexOf("const subjectPanelIdsByTrackId", start)
  const body = source.slice(start, end)

  assert.match(body, /registration_workflow_status_refresh_required[\s\S]*?진행상태가 다른 작업에서 변경되었습니다/)
  assert.match(body, /registration_workflow_fact_required[\s\S]*?현재 데이터베이스 정책이 상태 변경을 제한하고 있습니다/)
  assert.match(body, /registration_workflow_status_forbidden[\s\S]*?진행상태를 변경할 권한이 없습니다/)
  assert.match(body, /registration_workflow_status_invalid[\s\S]*?선택한 진행상태로 변경할 수 없습니다/)
  assert.match(body, /registration_track_not_found[\s\S]*?해당 과목 등록 정보를 찾을 수 없습니다/)
  assert.match(body, /!\/\^\[a-z0-9_\]\+\$\/\.test\(rawMessage\)/)
})

test("RegistrationApplication passes all ordered track subjects to RegistrationAlimtalkPreviewDialog", async () => {
  const source = await readFile(
    new URL("../src/features/tasks/registration-track-editor.tsx", import.meta.url),
    "utf8",
  )
  assert.match(
    source,
    /<RegistrationAlimtalkPreviewDialog[\s\S]*?caseSubjects=\{orderedTracks\.map\(\(track\) => track\.subject\)\}/,
  )
})
