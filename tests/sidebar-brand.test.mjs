import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { JSDOM } from "jsdom";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { loadNotificationComponent } from "./helpers/notification-component-loader.mjs";
import * as brandAssets from "../src/components/brand-assets.ts";

const sidebarBrand = brandAssets.sidebarBrand ?? brandAssets.default?.sidebarBrand;
const root = new URL("../", import.meta.url);

async function readSource(pathname) {
  return readFile(new URL(pathname, root), "utf8");
}

test("sidebar brand uses the official TIPS logo asset", () => {
  assert.ok(sidebarBrand);
  assert.equal(sidebarBrand.src, "/logo_tips.png");
  assert.equal(sidebarBrand.alt, "TIPS 운영 포털 로고");
});

test("sidebar brand keeps the logo size and only repositions it in icon collapse mode", async () => {
  const source = await readSource("src/components/app-sidebar.tsx");

  assert.match(source, /group-data-\[collapsible=icon\]:size-9!/);
  assert.match(source, /group-data-\[collapsible=icon\]:justify-center/);
  assert.match(source, /group-data-\[collapsible=icon\]:hidden/);
  assert.match(source, /width=\{36\}/);
  assert.match(source, /height=\{36\}/);
  assert.match(source, /size-\[var\(--shell-logo-size\)\]/);
});

test("the sidebar keeps role homes and puts all independent apps first under the favorites disclosure", () => {
  const { getRoleCapabilities } = loadNotificationComponent("src/lib/auth-utils.ts");
  let capabilities;
  const childrenOnly = ({ children }) => children;
  const section = ({ children }) => createElement("nav", null, children);
  const { AppSidebar } = loadNotificationComponent("src/components/app-sidebar.tsx", new Map([
    ["@/providers/auth-provider", { useAuth: () => capabilities }],
    ["@/components/nav-main", { NavMain: ({ items }) => items.map(({ title, url }) => createElement("a", { key: url, href: url }, title)) }],
    ["@/components/nav-user", { NavUser: () => null }],
    ["@/components/ui/sidebar", {
      Sidebar: childrenOnly, SidebarContent: section, SidebarFooter: childrenOnly, SidebarGroup: (props) => createElement("div", props),
      SidebarHeader: childrenOnly, SidebarMenu: childrenOnly, SidebarMenuButton: ({ asChild, tooltip, ...props }) => asChild ? props.children : createElement("button", { ...props, title: tooltip }),
      SidebarMenuItem: childrenOnly, SidebarRail: () => null, useSidebar: () => ({ isMobile: false }),
    }],
  ]));
  for (const [role, home] of [
    ["admin", "/admin/registration"], ["staff", "/admin/registration"], ["assistant", "/admin/word-retests"],
    ["teacher", "/admin/academic-calendar"], ["viewer", "/admin/academic-calendar"],
  ]) {
    capabilities = { ...getRoleCapabilities(role), user: { id: role }, isAdmin: role === "admin" };
    const sidebar = JSDOM.fragment(renderToStaticMarkup(createElement(AppSidebar)));
    const logo = sidebar.querySelector('a[aria-label="첫 화면으로 이동"]');
    assert.equal(logo?.getAttribute("href"), home, role);
    assert.equal(logo?.getAttribute("title"), "첫 화면");
    const menuLinks = [...sidebar.querySelectorAll("nav a")];
    const favorites = sidebar.querySelector('[role="group"][aria-label="즐겨찾기"]');
    const trigger = favorites.querySelector('button[aria-label="즐겨찾기"]');
    assert.equal(trigger.getAttribute("aria-expanded"), "true", role);
    assert.ok(favorites.querySelector("[id]")?.id === trigger.getAttribute("aria-controls"), role);
    const expected = [
      ["TIPS To Do", "https://tipsedu.co.kr/todo"],
      ["TIPS 학사일정", "https://tipsedu.co.kr/academic-calendar"],
      ["TIPS 교재", "https://tipsedu.co.kr/textbooks"],
      ["TIPS 북커버메이커", "https://tipsedu.co.kr/bookcovermaker"],
      ["TIPS 영단어 재시험", "https://tipsedu.co.kr/word-retest"],
      ...(role === "assistant" ? [] : [["영어지문 OX/변형문제메이커", "https://tipsedu.co.kr/test-gen"]]),
    ];
    const links = [...favorites.querySelectorAll("a")];
    assert.deepEqual(links, menuLinks.slice(0, expected.length), role);
    assert.deepEqual(links.map((link) => [link.textContent.trim(), link.getAttribute("href")]), expected, role);
    for (const link of links) {
      assert.equal(link.getAttribute("target"), "_blank", role);
      assert.match(link.getAttribute("rel"), /\bnoopener\b/, role);
      assert.match(link.getAttribute("aria-label"), /새 탭/, role);
    }
    const regularLinks = menuLinks.slice(expected.length);
    // Keep role-home URLs (top logo), but retire the duplicate Retest sidebar link.
    if (role === "admin" || role === "staff") {
      assert.ok(regularLinks.some((link) => link.getAttribute("href") === home), role);
    }
    assert.ok(!regularLinks.some((link) => link.getAttribute("href") === "/admin/word-retests"), role);
    if (role === "assistant") assert.equal(regularLinks.length, 0, role);
    assert.ok(!regularLinks.some((link) => /^\/admin\/academic-calendar(?:\/|$)/.test(link.getAttribute("href"))), role);
    if (role !== "assistant") {
      assert.ok(regularLinks.some((link) => link.getAttribute("href") === "/admin/timetable"), role);
      assert.ok(regularLinks.some((link) => link.getAttribute("href") === "/admin/makeup-requests"), role);
    }
    assert.ok(!regularLinks.some((link) => link.getAttribute("href") === "https://tipsedu.co.kr/test-gen"), role);
    assert.ok(!menuLinks.some((link) => /^\/admin\/textbook(s|-requests)$/.test(link.getAttribute("href"))), role);
  }
});
