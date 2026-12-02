import assert from "node:assert/strict"
import { access, readFile } from "node:fs/promises"
import test from "node:test"
import { getNotificationWorkflowAdapter } from "../src/features/notifications/server/notification-workflow-registry.ts"
import { validateNotificationAppDeepLink } from "../src/features/notifications/server/notification-app-deep-link.ts"
import { NOTIFICATION_GOOGLE_CHAT_WORKFLOW_OPTIONS } from "../src/features/notifications/notification-control-plane-types.ts"


test("standalone tasks route, route metadata and adapter are retired", async () => {
  await assert.rejects(access(new URL("../src/app/admin/tasks/page.tsx", import.meta.url)), { code: "ENOENT" })
  await assert.rejects(access(new URL("../src/features/notifications/server/adapters/tasks-notification-adapter.ts", import.meta.url)), { code: "ENOENT" })
  for (const path of ["../src/lib/navigation.ts", "../src/components/nav-main.tsx",
    "../src/features/notifications/server/notification-app-deep-link.ts"]) {
    assert.doesNotMatch(await readFile(new URL(path, import.meta.url), "utf8"), /\/admin\/tasks/u)
  }
  assert.equal(getNotificationWorkflowAdapter("tasks"), null)
  for (const key of ["registration", "transfer", "withdrawal", "makeup_requests"]) {
    assert.equal(getNotificationWorkflowAdapter(key)?.workflowKey, key)
  }
})

test("retired tasks links are rejected while independent workflow links remain valid", () => {
  const id = "11111111-1111-4111-8111-111111111111"
  assert.throws(() => validateNotificationAppDeepLink(`/admin/tasks?taskId=${id}`, "tasks"),
    /notification_app_deep_link_invalid/u)
  for (const [key, link] of [
    ["registration", `/admin/registration?taskId=${id}`],
    ["transfer", `/admin/transfer?flow=operations&taskId=${id}`],
    ["withdrawal", `/admin/withdrawal?flow=operations&taskId=${id}`],
    ["makeup_requests", `/admin/makeup-requests?request=${id}`],
  ]) assert.equal(validateNotificationAppDeepLink(link, key), link)
  assert.deepEqual(NOTIFICATION_GOOGLE_CHAT_WORKFLOW_OPTIONS.map(({ key }) => key),
    ["registration", "transfer", "withdrawal", "makeup_requests"])
})
