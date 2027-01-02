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

test("changeWorkflowStatus isolates post-commit notification dispatch error and still reloads", async () => {
  const source = await readFile(
    new URL("../src/features/tasks/registration-track-editor.tsx", import.meta.url),
    "utf8",
  )
  const start = source.indexOf("async function changeWorkflowStatus")
  const end = source.indexOf("const subjectPanelIdsByTrackId", start)
  assert.ok(start > 0 && end > start)
  const body = source.slice(start, end)

  // Commit, notification dispatch, and reload must not share a single try/catch
  // that reports a false save failure or skips reload after a committed write.
  const dispatchIdx = body.indexOf("dispatchRegistrationSubjectNotificationSources")
  const reloadIdx = body.indexOf("await onReload(activeTrack.id)")
  assert.ok(dispatchIdx > 0 && reloadIdx > dispatchIdx)
  const tryBlocks = [...body.matchAll(/\btry\s*\{/g)].length
  assert.ok(
    tryBlocks >= 3,
    `expected separate try blocks for commit, notification dispatch, and reload; found ${tryBlocks}`,
  )
  assert.match(body, /진행상태를 저장했습니다\. 최신 화면을 다시 불러오지 못했으니 새로고침해 주세요\./)
})
