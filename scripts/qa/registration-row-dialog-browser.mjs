// Use only the locally hosted synthetic registration fixtures.
import assert from "node:assert/strict"
import { createRequire } from "node:module"

const { chromium } = createRequire(process.env.PLAYWRIGHT_PACKAGE || import.meta.url)("playwright")
const base = process.env.QA_BASE_URL || "http://127.0.0.1:50114"
assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/)
const browser = await chromium.launch({ channel: "chrome", headless: true })
const statuses = [
  "inquiry", "level_test", "consultation_requested", "consultation_completed", "waiting_opening",
  "waiting_current_class", "observation", "enrollment", "payment", "registered", "not_registered", "inquiry_only",
]
try {
  for (const width of [390, 1440]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" })
    await context.route("**/*", route => new URL(route.request().url()).origin === base
      && ["GET", "HEAD"].includes(route.request().method()) ? route.continue() : route.abort())
    await context.routeWebSocket(/.*/, socket => socket.close())
    const page = await context.newPage()
    page.setDefaultTimeout(15000)
    const errors = []
    page.on("pageerror", error => errors.push(error.message))
    const path = "/admin/registration?fixture=registration-subject-tracks&fixtureRole=english_admin&flow="
    await page.goto(base + path + "inquiry")
    const row = page.locator('[data-registration-case-row][tabindex="0"]').first()
    await row.waitFor()
    assert.deepEqual(await page.locator("[data-registration-view-tab]").evaluateAll(
      tabs => tabs.map(tab => tab.getAttribute("data-registration-view-tab")),
    ), statuses)
    assert.equal(await page.getByRole("button", { name: /행에서 보기|행 편집/ }).count(), 0)
    assert.equal(await page.getByRole("columnheader", { name: "행 편집" }).count(), 0)
    await row.press("Enter")
    const dialog = page.getByRole("dialog").and(page.locator("[data-registration-application-host]"))
    await dialog.waitFor()
    const note = dialog.getByLabel("요청 사항")
    const original = await note.inputValue()
    await note.fill("합성 초안: 저장하지 않음")
    assert.equal(await page.locator("[data-registration-inline-editor]").count(), 0)
    const close = dialog.getByRole("button", { name: "닫기", exact: true })
    await close.click()
    const discard = page.getByRole("dialog", { name: "입력한 내용을 버릴까요?" })
    await discard.getByRole("button", { name: "계속 편집" }).click()
    assert.equal(await note.inputValue(), "합성 초안: 저장하지 않음")
    await close.click()
    await discard.getByRole("button", { name: "변경사항 버리기" }).click()
    await dialog.waitFor({ state: "hidden" })
    await page.waitForFunction(() => document.activeElement?.hasAttribute("data-registration-case-row"))
    await row.press("Enter")
    await note.waitFor()
    assert.equal(await note.inputValue(), original)
    const saved = "합성 문의 저장 확인"
    await note.fill(saved)
    await dialog.getByRole("button", { name: "문의 정보 저장" }).click()
    await dialog.locator('[data-registration-state="saved"]').first().waitFor({ state: "attached" })
    await page.locator("[data-registration-case-row]").filter({ hasText: saved }).waitFor({ state: "attached" })
    await close.click()
    await dialog.waitFor({ state: "hidden" })
    await page.locator("[data-registration-case-row]").filter({ hasText: saved }).press("Enter")
    await note.waitFor()
    assert.equal(await note.inputValue(), saved)
    await close.click()
    await dialog.waitFor({ state: "hidden" })
    await page.goto(base + path + "closed")
    await row.waitFor()
    await row.press("Enter")
    await dialog.waitFor()
    assert.equal(await page.locator("[data-registration-inline-editor]").count(), 0)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    await close.click()
    await dialog.waitFor({ state: "hidden" })
    assert.deepEqual(errors, [])
    console.log("PASS", width, "12 tabs, keyboard dialog, dirty protection, no inline, legacy link")
    await context.close()
  }
} finally {
  await browser.close()
}
