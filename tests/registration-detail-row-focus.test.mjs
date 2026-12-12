import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import { JSDOM } from "jsdom"
import { createRegistrationRowFocus } from "../src/features/tasks/registration-row-focus.ts"

const source = (file) => readFileSync(new URL(`../src/features/tasks/${file}`, import.meta.url), "utf8")

test("row activation remembers the originating row before requesting a detail", () => {
  const list = source("registration-case-list.tsx")
  assert.match(list, /onRememberRow\?\.\(item\.taskId, row\)/)
  assert.match(list, /onClick=\{entryAvailable \? \(event\) => openRegistrationCase\(item, event\.currentTarget\)/)
  assert.match(list, /event\.preventDefault\(\)\s+openRegistrationCase\(item, event\.currentTarget\)/)
})

test("workspace uses one focus receipt through the common-data dialog handoff", () => {
  const workspace = source("ops-task-workspace.tsx")
  assert.match(workspace, /registrationRowFocus\.handoff\(taskId\)\s+openDetail\(task, null/)
  assert.match(workspace, /onCloseAutoFocus=\{\(event\) => restoreRegistrationRowFocus\(event, "detail"\)\}/)
  assert.match(workspace, /onCloseAutoFocus=\{\(event\) => restoreRegistrationRowFocus\(event, "application"\)\}/)
})

function fixture() {
  const dom = new JSDOM('<div tabindex="0" id="row"></div><input id="search"><button id="detail">닫기</button>', {url: "https://fixture.invalid/admin/registration"})
  const { document } = dom.window
  const row = document.querySelector("#row"), search = document.querySelector("#search"), detail = document.querySelector("#detail")
  for (const node of [row,search]) node.getClientRects = () => node.hidden ? [] : [{width: 30}]
  const focus = createRegistrationRowFocus()
  const scope = { pathname: "/admin/registration", viewerId: "fixture-teacher" }
  focus.remember("case-1", row, scope)
  detail.focus()
  const close = (source, nextScope = scope, taskId = "case-1") => {
    const event = new dom.window.Event("closeAutofocus", {cancelable: true})
    focus.restore({event, source, scope: nextScope, taskId, fallback: search})
    return event
  }
  return { document, focus, scope, close, row, search, detail }
}

test("closing the loading shell during a read-only handoff never steals the detail focus; Esc restores the row", () => {
  const p = fixture()
  p.focus.handoff("case-1")
  assert.ok(p.close("application").defaultPrevented)
  assert.equal(p.document.activeElement, p.detail)
  assert.ok(p.close("detail").defaultPrevented)
  assert.equal(p.document.activeElement, p.row)
  p.detail.focus()
  assert.equal(p.close("detail").defaultPrevented, false)
})

test("closing the loading shell without a handoff returns to the opening row", () => {
  const p = fixture()
  assert.ok(p.close("application").defaultPrevented)
  assert.equal(p.document.activeElement, p.row)
})

test("a disappeared row falls back to search, and route, task or viewer changes do not redirect focus", () => {
  const first = fixture()
  first.row.remove()
  assert.ok(first.close("detail").defaultPrevented)
  assert.equal(first.document.activeElement, first.search)
  for (const change of ["pathname", "viewerId", "taskId"]) {
    const p = fixture()
    const scope = change === "taskId" ? p.scope : { ...p.scope, [change]: "other" }
    assert.equal(p.close("detail", scope, change === "taskId" ? "case-2" : "case-1").defaultPrevented, false)
    assert.equal(p.document.activeElement, p.detail)
  }
})
