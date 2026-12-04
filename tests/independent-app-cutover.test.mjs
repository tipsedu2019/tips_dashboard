import test from "node:test"
import assert from "node:assert/strict"
import { access, readFile } from "node:fs/promises"
import { resolveLegacyTextbookPage, textbookAppUrl } from "../src/lib/independent-app-links.ts"
import { loadNotificationComponent } from "./helpers/notification-component-loader.mjs"

test("legacy textbook routes hand off to the correct tab without forwarding identifiers or unknown query strings", async () => {
  const { GET: manage } = loadNotificationComponent("src/app/admin/textbooks/route.ts")
  const { GET: requests } = loadNotificationComponent("src/app/admin/textbook-requests/route.ts")
  for (const tab of ["master", "requests", "purchase", "sales", "inventory"]) {
    const response = manage(new Request(`https://dashboard.invalid/admin/textbooks?textbookTab=${tab}&textbookDetail=not-an-id&filter=never-forward`))
    assert.equal(response.status, 307)
    assert.equal(response.headers.get("location"), textbookAppUrl(tab))
  }
  assert.equal(manage(new Request("https://dashboard.invalid/admin/textbooks?textbookTab=https://other.invalid")).headers.get("location"), textbookAppUrl("master"))
  assert.equal(requests(new Request("https://dashboard.invalid/admin/textbook-requests")).headers.get("location"), textbookAppUrl("requests"))
  const id = "12345678-1234-4123-8123-123456789abc"
  const params = `textbookTab=purchase&textbookDetailKind=purchase&textbookDetail=${id}`
  assert.equal(manage(new Request(`https://dashboard.invalid/admin/textbooks?${params}&filter=never-forward`)).headers.get("location"), `/admin/textbooks/history?${params}`)
  assert.equal(manage(new Request(`https://dashboard.invalid/admin/textbooks?${params}&textbookDetail=${id}`)).headers.get("location"), textbookAppUrl("purchase"))
  const requestParams = `textbookDetailKind=purchase&textbookDetail=${id}`
  assert.equal(requests(new Request(`https://dashboard.invalid/admin/textbook-requests?textbookTab=sales&${requestParams}&filter=never-forward`)).headers.get("location"),
    `/admin/textbooks/history?textbookTab=requests&${requestParams}`)
  assert.equal(requests(new Request(`https://dashboard.invalid/admin/textbook-requests?textbookDetailKind=sale&textbookDetail=${id}`)).headers.get("location"), textbookAppUrl("requests"))

})

test("old valid bookmarks preserve the explicit read-only record; invalid pairs and query arrays do not", () => {
  const id = "12345678-1234-4123-8123-123456789abc"
  for (const [tab, kind, mode] of [["master", "master"], ["sales", "sale"], ["requests", "purchase", "request"], ["purchase", "purchase", "order"]]) {
    const state = resolveLegacyTextbookPage({ textbookTab: tab, textbookDetailKind: kind, textbookDetail: id })
    assert.deepEqual(state, { href: textbookAppUrl(tab), detail: { kind, id, ...(mode ? { mode } : {}) } })
  }
  for (const value of [[id, id], "", "invalid"]) {
    assert.equal(resolveLegacyTextbookPage({ textbookDetailKind: "master", textbookDetail: value }).detail, undefined)
  }
  assert.equal(resolveLegacyTextbookPage({ textbookTab: "inventory", textbookDetailKind: "sale", textbookDetail: id }).detail, undefined)
})

test("the old operational entry points cannot mount the legacy heavy workspace or its writes", async () => {
  for (const pathname of ["textbooks", "textbook-requests"]) {
    await assert.rejects(access(new URL(`../src/app/admin/${pathname}/page.tsx`, import.meta.url)), { code: "ENOENT" })
  }
  for (const path of ["app/admin/textbooks/route.ts", "app/admin/textbook-requests/route.ts", "app/admin/textbooks/history/page.tsx", "features/textbooks/legacy-textbook-record.tsx"]) {
    const source = await readFile(new URL(`../src/${path}`, import.meta.url), "utf8")
    assert.doesNotMatch(source, /TextbookOperationsWorkspace|TeacherTextbookRequestWorkspace|textbookService|useTextbookNumberedData|useTextbookReferenceData|getTextbook\w*Summary|\.(insert|update|upsert|delete)\(/)
  }
})
