import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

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
