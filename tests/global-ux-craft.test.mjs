import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const readSource = (pathname) => readFile(new URL(pathname, root), "utf8");

test("globals.css gates smooth scrolling with no-preference and enforces scroll-padding, touch-action, tabular-nums, and overscroll containment", async () => {
  const css = await readSource("src/app/globals.css");

  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*no-preference\)\s*\{\s*html\s*\{\s*scroll-behavior:\s*smooth;/);
  assert.doesNotMatch(css, /^html\s*\{\s*scroll-behavior:\s*smooth;/m);
  assert.match(css, /scroll-padding-top:\s*calc\(var\(--shell-header-height-mobile\)/);
  assert.match(css, /scroll-padding-top:\s*calc\(var\(--shell-header-height\)/);
  assert.match(css, /touch-action:\s*manipulation;/);
  assert.match(css, /table\s*\{\s*font-variant-numeric:\s*tabular-nums;\s*\}/);
  assert.match(css, /overscroll-behavior:\s*contain;/);
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*no-preference\)\s*\{[\s\S]*?\.tips-skeleton::after[\s\S]*?transform:\s*translateX\(-100%\)/);
});

test("command search uses semantic tokens only, contains overscroll, and honors reduced motion", async () => {
  const source = await readSource("src/components/command-search.tsx");

  assert.doesNotMatch(source, /\b(bg-white|text-zinc-|border-zinc-|bg-zinc-|dark:bg-zinc-|dark:text-zinc-|dark:border-zinc-)/);
  assert.match(source, /bg-popover text-popover-foreground/);
  assert.match(source, /overscroll-contain/);
  assert.match(source, /motion-reduce:transition-none/);
  assert.match(source, /motion-reduce:data-\[selected=true\]:translate-x-0/);
});

test("site header exposes scrolled surface separation with reduced-motion protection", async () => {
  const source = await readSource("src/components/site-header.tsx");

  assert.match(source, /data-scrolled=\{scrolled \? "true" : "false"\}/);
  assert.match(source, /addEventListener\("scroll",\s*syncScrolled,\s*\{\s*passive:\s*true\s*\}\)/);
  assert.match(source, /data-\[scrolled=true\]:backdrop-blur-md/);
  assert.match(source, /motion-reduce:transition-none/);
});

test("shared overlays and data-table primitives enforce overscroll containment, reduced motion, and tabular numerals", async () => {
  const [dialog, sheet, popover, select, dropdown, skeleton, button, surface, pagination, navMain] = await Promise.all([
    readSource("src/components/ui/dialog.tsx"),
    readSource("src/components/ui/sheet.tsx"),
    readSource("src/components/ui/popover.tsx"),
    readSource("src/components/ui/select.tsx"),
    readSource("src/components/ui/dropdown-menu.tsx"),
    readSource("src/components/ui/skeleton.tsx"),
    readSource("src/components/ui/button.tsx"),
    readSource("src/components/data-table/data-table-surface.tsx"),
    readSource("src/components/data-table/data-table-pagination.tsx"),
    readSource("src/components/nav-main.tsx"),
  ]);

  assert.match(dialog, /backdrop-blur-\[2px\]/);
  assert.match(dialog, /overscroll-contain/);
  assert.match(sheet, /backdrop-blur-\[2px\]/);
  assert.match(sheet, /overscroll-contain/);
  assert.match(popover, /overscroll-contain/);
  assert.match(popover, /motion-reduce:animate-none/);
  assert.match(select, /overscroll-contain/);
  assert.match(select, /motion-reduce:animate-none/);
  assert.match(dropdown, /overscroll-contain/);
  assert.match(skeleton, /tips-skeleton/);
  assert.match(button, /select-none/);
  assert.match(surface, /overscroll-x-contain/);
  assert.match(pagination, /text-sm tabular-nums text-muted-foreground/);
  assert.match(pagination, /cn\("tabular-nums"/);
  assert.match(navMain, /<ChevronRight aria-hidden="true" className="transition-transform duration-200 motion-reduce:transition-none/);
});

test("shared alert and login form grid wrap long unbroken tokens cleanly on 390px viewports", async () => {
  const [alertSource, loginCss] = await Promise.all([
    readSource("src/components/ui/alert.tsx"),
    readSource("src/components/tips-login/login-design.module.css"),
  ]);

  assert.match(alertSource, /grid-cols-\[calc\(var\(--spacing\)\*4\)_minmax\(0,1fr\)\]/);
  assert.match(alertSource, /grid-cols-\[0_minmax\(0,1fr\)\]/);
  assert.match(alertSource, /data-slot="alert-description"[\s\S]*?min-w-0[\s\S]*?\[overflow-wrap:anywhere\]/);
  assert.match(loginCss, /\.controls,\s*\.form\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\);/);
});

test("form controls avoid dangling aria-describedby and auth pages use TipsLoginShell with 44px mobile targets", async () => {
  const [formSource, forgotPage, forgotForm, signInForm, authBrand] = await Promise.all([
    readSource("src/components/ui/form.tsx"),
    readSource("src/app/(auth)/forgot-password/page.tsx"),
    readSource("src/app/(auth)/forgot-password/components/forgot-password-form-1.tsx"),
    readSource("src/app/(auth)/sign-in/components/login-form-1.tsx"),
    readSource("src/components/auth/auth-brand-link.tsx"),
  ]);

  assert.match(formSource, /hasDescription \? formDescriptionId : null/);
  assert.match(formSource, /aria-describedby=\{describedBy \|\| undefined\}/);
  assert.match(forgotPage, /title:\s*"비밀번호 재설정 \| TIPS Dashboard"/);
  assert.match(forgotPage, /<TipsLoginShell/);
  assert.match(forgotForm, /noValidate/);
  assert.match(forgotForm, /min-h-12/);
  assert.match(signInForm, /비밀번호를 입력해 주세요\./);
  assert.match(signInForm, /min-h-11 sm:min-h-9/);
  assert.match(authBrand, /dark:invert/);
});

test("dark-mode PNG export, skeleton hygiene, mutation lock, and bundle boundaries remain intact", async () => {
  const [exportSource, loadingSource, sectionCards, aiAttempt, makeupWorkspace, timetableWorkspace, opsWorkspace] = await Promise.all([
    readSource("src/lib/export-as-image.ts"),
    readSource("src/app/loading.tsx"),
    readSource("src/app/admin/dashboard/components/section-cards.tsx"),
    readSource("src/features/ai-agent/ai-agent-request-attempt.ts"),
    readSource("src/features/makeup-requests/makeup-request-workspace.tsx"),
    readSource("src/features/academic/timetable-workspace.tsx"),
    readSource("src/features/tasks/ops-task-workspace.tsx"),
  ]);

  assert.match(exportSource, /classList\.contains\("dark"\)/);
  assert.match(exportSource, /prepareElementForImageExport[\s\S]*root\?\.classList\.remove\("dark"\)/);
  assert.match(exportSource, /prepareElementForImageExport[\s\S]*root\?\.classList\.add\("dark"\)/);
  assert.doesNotMatch(loadingSource, /animate-pulse/);
  assert.doesNotMatch(sectionCards, /animate-pulse/);
  assert.match(aiAttempt, /from '\.\/ai-agent-request-error'/);
  assert.doesNotMatch(aiAttempt, /from '\.\/ai-agent-request-service'/);
  assert.doesNotMatch(makeupWorkspace, /from "@\/features\/tasks\/ops-task-service"/);
  assert.doesNotMatch(timetableWorkspace, /^import\s+\{[^}]*clearRegistrationTrackServiceCaches[^}]*\}\s+from\s+['"]@\/features\/tasks\/registration-track-service['"]/m);
  assert.match(opsWorkspace, /const mutationLockRef = useRef<Set<string>>\(new Set\(\)\)/);
  assert.match(opsWorkspace, /runWithMutationLock\("form"/);
  assert.match(exportSource, /!root\?\.classList\.contains\("light"\)/);
});

async function walkTsx(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await walkTsx(full)));
    else if (entry.name.endsWith(".tsx")) files.push(full);
  }
  return files;
}

test("repo-wide invariant: dark-mode tinted alerts never leave nested text-*-950 without a dark foreground", async () => {
  const srcRoot = path.join(fileURLToPath(root), "src");
  const files = await walkTsx(srcRoot);
  const violations = [];

  for (const file of files) {
    const text = await readFile(file, "utf8");
    if (!/dark:bg-(amber|red|emerald)-950/.test(text)) continue;
    const lines = text.split(/\r?\n/);
    lines.forEach((line, idx) => {
      if (/\btext-(amber|red|emerald)-950\b/.test(line) && !/\bdark:text-/.test(line)) {
        violations.push(`${path.relative(srcRoot, file)}:${idx + 1}: ${line.trim()}`);
      }
    });
  }

  assert.deepEqual(violations, [], `Missing dark:text-* on dark-mode alert foregrounds:\n${violations.join("\n")}`);
});

test("local pre-push verify:pr script stays wired to free-tier-guardrails.yml without duplicating test lists", async () => {
  const [pkg, verifier] = await Promise.all([
    readSource("package.json"),
    readSource("scripts/verify-pr-fast.mjs"),
  ]);

  assert.match(pkg, /"verify:pr":\s*"node scripts\/verify-pr-fast\.mjs"/);
  assert.match(verifier, /\.github\/workflows\/free-tier-guardrails\.yml/);
  assert.match(verifier, /verify-free-tier-query-contracts\.mjs/);
});

test("Wave C: auth-guard uses zero-dep fixture flag, ops-task-workspace lazy-loads heavy subtrees, and public-content supports ETag 304", async () => {
  const [authGuard, opsWorkspace, contentRoutes] = await Promise.all([
    readSource("src/components/auth/auth-guard.tsx"),
    readSource("src/features/tasks/ops-task-workspace.tsx"),
    readSource("src/features/public-content/server/content-routes.ts"),
  ]);

  assert.match(authGuard, /from "@\/features\/tasks\/registration-track-fixture-flag"/);
  assert.doesNotMatch(authGuard, /from "@\/features\/tasks\/registration-track-fixture-runtime"/);
  assert.match(opsWorkspace, /const TeacherRequestActions = dynamic\(/);
  assert.match(opsWorkspace, /const ClassScheduleCalendarSurface = dynamic\(/);
  assert.match(opsWorkspace, /if \(process\.env\.NODE_ENV !== "production"\)/);
  assert.match(contentRoutes, /clearPublicContentResponseCache/);
  assert.match(contentRoutes, /status: 304/);
});

test("Wave D: calibrated surface elevation, unified control radii, scroll-driven tab fades, and single-primary settings hierarchy", async () => {
  const [css, selectSource, sidebarSource, workspaceTabs, opsWorkspace, registrationList, schoolSettings, teacherSettings, classroomSettings] = await Promise.all([
    readSource("src/app/globals.css"),
    readSource("src/components/ui/select.tsx"),
    readSource("src/components/ui/sidebar.tsx"),
    readSource("src/components/ui/workspace-tabs.tsx"),
    readSource("src/features/tasks/ops-task-workspace.tsx"),
    readSource("src/features/tasks/registration-case-list.tsx"),
    readSource("src/features/management/school-master-workspace.tsx"),
    readSource("src/features/management/teacher-master-workspace.tsx"),
    readSource("src/features/management/classroom-master-workspace.tsx"),
  ]);

  assert.match(css, /--shadow-surface:/);
  assert.match(css, /@property --fade-start/);
  assert.match(css, /\.tips-scroll-strip/);
  assert.match(css, /\.tips-deferred-card/);
  assert.match(css, /scrollbar-width:\s*thin;/);

  const triggerBlock = selectSource.slice(selectSource.indexOf("function SelectTrigger"), selectSource.indexOf("function SelectContent"));
  assert.match(triggerBlock, /rounded-md/);
  assert.doesNotMatch(triggerBlock, /rounded-\[var\(--radius-surface\)\]/);

  const groupLabelBlock = sidebarSource.slice(sidebarSource.indexOf("function SidebarGroupLabel"), sidebarSource.indexOf("function SidebarGroupAction"));
  assert.match(groupLabelBlock, /\btext-muted-foreground\b/);
  assert.doesNotMatch(groupLabelBlock, /text-muted-foreground\/85/);
  assert.doesNotMatch(groupLabelBlock, /tracking-\[0\.02em\]/);

  const templateBlock = registrationList.slice(
    registrationList.indexOf("REGISTRATION_CASE_VIEW_COLUMN_TEMPLATES"),
    registrationList.indexOf("TRACK_ALIGNED_VIEWS"),
  );
  assert.match(templateBlock, /minmax\(0,/);
  assert.doesNotMatch(templateBlock, /minmax\(\d+(?:\.\d+)?rem,/);

  assert.match(workspaceTabs, /tips-scroll-strip/);
  assert.match(workspaceTabs, /w-fit max-w-full/);

  const listboxBlock = opsWorkspace.slice(opsWorkspace.indexOf("function TodoFilterListbox"), opsWorkspace.indexOf("function TodoFilterListbox") + 3200);
  assert.match(listboxBlock, /<ChevronDown/);
  assert.doesNotMatch(listboxBlock, /<ChevronRight/);

  assert.match(schoolSettings, /variant="outline"[^>]*onClick=\{handleAdd\}/);
  assert.match(teacherSettings, /variant="outline"[^>]*onClick=\{handleAdd\}/);
  assert.match(classroomSettings, /variant="outline"[^>]*onClick=\{handleAdd\}/);
});

test("Wave E: shared overlay elevation, destructive badge foreground, CSS clobber removal, and modal/settings craft invariants", async () => {
  const [
    badgeSource,
    dialogSource,
    sheetSource,
    dropdownSource,
    settingsPopover,
    studentCss,
    inquiryFields,
    classroomSettings,
    publicContent,
    notificationPanel,
  ] = await Promise.all([
    readSource("src/components/ui/badge.tsx"),
    readSource("src/components/ui/dialog.tsx"),
    readSource("src/components/ui/sheet.tsx"),
    readSource("src/components/ui/dropdown-menu.tsx"),
    readSource("src/components/data-table/data-table-settings.tsx"),
    readSource("src/features/management/student-workspace.css"),
    readSource("src/features/tasks/registration-application-inquiry-fields.tsx"),
    readSource("src/features/management/classroom-master-workspace.tsx"),
    readSource("src/features/public-content/public-content-workspace.tsx"),
    readSource("src/features/notifications/notification-control-panel.tsx"),
  ]);

  assert.match(badgeSource, /text-destructive-foreground/);
  assert.doesNotMatch(badgeSource, /bg-destructive text-white/);
  assert.match(dialogSource, /dark:bg-card/);
  assert.match(sheetSource, /dark:bg-card/);
  assert.match(dropdownSource, /rounded-\[var\(--radius-surface\)\]/);
  assert.match(settingsPopover, /rounded-\[var\(--radius-surface\)\]/);
  assert.match(settingsPopover, /shadow-\[var\(--shadow-popover\)\]/);

  assert.doesNotMatch(studentCss, /\[data-slot="popover-content"\][\s\S]*?border-radius:\s*8px;/);
  assert.doesNotMatch(studentCss, /\.student-list-toolbar\s+\[data-slot="button"\]\s*\{[^}]*height:\s*32px;/);

  assert.doesNotMatch(inquiryFields, /<RegistrationSelect[^>]*className="[^"]*\bh-10\b/);
  assert.doesNotMatch(classroomSettings, /w-\[42%\]/);
  assert.match(publicContent, /change\.action === "delete"[\s\S]*?\?\s*"destructive"/);
  assert.match(notificationPanel, /text-amber-600 dark:text-amber-400/);
  assert.match(notificationPanel, /text-emerald-600 dark:text-emerald-400/);
});
