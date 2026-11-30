import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const workspace = new URL("../src/features/makeup-requests/makeup-request-workspace.tsx", import.meta.url);

test("휴보강 list and form do not start reservation scans or require their results to submit", async () => {
  const source = await readFile(workspace, "utf8");
  assert.doesNotMatch(source, /readMakeupReservationContext|loadMakeupCollisionCatalogs|selectedRoomHasCollision|예약 충돌 정보 확인 중/);
  assert.match(source, /loadPage: [^\n]+readMakeupNumberedPage/);
  assert.match(source, /if \(!requestDialogOpen\) return[\s\S]{0,100}loadMakeupFormCatalogs/);
  assert.match(source, /canProcessRequest && currentUserId && formCatalogReady && isMakeupFormInputReady/);
  assert.match(source, /approvalRequest\.canDecideSubject !== true/);
  assert.match(source, /if \(!lifetime\.current \|\| savingRef\.current\) return/);
});
