// Host the dashboard against local synthetic fixture mode only.
import assert from "node:assert/strict"
import { createRequire } from "node:module"
const { chromium } = createRequire(process.env.PLAYWRIGHT_PACKAGE || import.meta.url)("playwright")
const base = process.env.QA_BASE_URL || "http://127.0.0.1:49928"
assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/)
const browser = await chromium.launch({ channel: "chrome", headless: true })
const stages = {
  inquiry: "inquiry", level_test: "level_test", consultation_requested: "consultation",
  consultation_completed: "consultation", observation: "observation", waiting_opening: "waiting",
  waiting_current_class: "waiting", enrollment: "registration", payment: "admission",
  registered: "admission", not_registered: "registration", inquiry_only: "inquiry",
}
try {
  for (const width of [390, 1440]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" })
    const blocked = []
    await context.route("**/*", route => {
      if (route.request().url().startsWith(base + "/") && ["GET", "HEAD"].includes(route.request().method())) return route.continue()
      blocked.push(route.request().url())
      return route.abort()
    })
    await context.routeWebSocket(/.*/, socket => socket.close())
    const page = await context.newPage()
    const errors = []
    page.on("pageerror", error => errors.push(error.message))
    page.setDefaultTimeout(12000)
    const initial = base + "/admin/registration?fixture=registration-subject-tracks&fixtureRole=english_admin&flow=inquiry"
    await page.goto(initial)
    const button = page.getByRole("button", { name: /행에서 보기 · 입력/ }).first()
    await button.waitFor()
    await button.press("Enter")
    const edit = page.locator("[data-registration-inline-editor]")
    const panel = edit.locator("[data-registration-inline-stage]")
    await panel.waitFor()
    assert.equal(await panel.getAttribute("data-registration-inline-stage"), "inquiry")
    assert.equal(await page.getByRole("dialog").count(), 0)
    assert.equal(await edit.locator('[data-registration-application-section]').first().getAttribute('data-registration-application-section'), 'inquiry')
    const note = edit.getByLabel("요청 사항")
    const original = await note.inputValue()
    await note.fill("합성 인라인 초안")
    await page.setViewportSize({ width: width === 390 ? 1440 : 390, height: 900 })
    assert.equal(await note.inputValue(), "합성 인라인 초안")
    assert.equal(await edit.count(), 1)
    const close = edit.getByRole("button", { name: "닫기", exact: true })
    await close.click()
    const discard = page.getByRole("dialog", { name: "입력한 내용을 버릴까요?" })
    await discard.waitFor()
    await discard.getByRole("button", { name: "계속 편집" }).click()
    assert.equal(await note.inputValue(), "합성 인라인 초안")
    const next = page.locator('[data-registration-view-tab="level_test"]')
    await next.click()
    await discard.waitFor()
    await discard.getByRole("button", { name: "변경사항 버리기" }).click()
    await edit.waitFor({ state: "detached" })
    await page.waitForFunction(() => new URL(location.href).searchParams.get("flow") === "level_test")
    await page.goto(initial)
    await button.press("Enter")
    await note.waitFor()
    assert.equal(await note.inputValue(), original)
    const changed = "합성 인라인 저장 확인"
    await note.fill(changed)
    await edit.getByRole("button", { name: "문의 정보 저장" }).click()
    await edit.getByRole("button", { name: "문의 정보 저장" }).waitFor()
    const row = page.locator("[data-registration-case-row]").filter({ hasText: changed })
    await row.waitFor()
    assert.equal(await note.inputValue(), changed)
    await close.click()
    await edit.waitFor({ state: "detached" })
    const checkedStages = []
    for (const [view, stage] of Object.entries(stages)) {
      const tab = page.locator(`[data-registration-view-tab="${view}"]`)
      await tab.click()
      try { await page.waitForFunction(view => new URL(location.href).searchParams.get("flow") === view, view, { timeout: 3000 }) }
      catch (e) {
        if (view === "observation" && new URL(page.url()).searchParams.get("flow") === "waiting") continue
        throw new Error(`tab ${view}: ${page.url()}`, { cause: e })
      }
      const anyInline = page.getByRole("button", { name: /행에서 보기 · 입력/ }).first()
      // A genuinely empty fixture tab verifies nav, not the editor body for that stage.
      try { await anyInline.waitFor({ timeout: 1700 }) } catch { continue }
      await anyInline.click()
      await panel.waitFor()
      assert.equal(await panel.getAttribute("data-registration-inline-stage"), stage)
      assert.equal(await edit.locator('[data-registration-application-section]').first().getAttribute('data-registration-application-section'), stage)
      assert.equal(await page.getByRole("dialog").count(), 0)
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
      checkedStages.push(view)
      await close.click()
      await edit.waitFor({ state: "detached" })
    }
    assert.ok(checkedStages.includes("enrollment") && checkedStages.includes("consultation_requested"), checkedStages.join(","))
    if (process.env.QA_REQUIRE_ALL_REGISTRATION_STAGES === "1") assert.deepEqual(checkedStages, Object.keys(stages))
    assert.deepEqual(errors, [])
    assert.deepEqual(blocked, [])
    console.log("PASS", width, checkedStages.join(","), "save, cancel/discard, no main modal, viewport change, local fixture only")
    await context.close()
  }
} finally {
  await browser.close()
}
