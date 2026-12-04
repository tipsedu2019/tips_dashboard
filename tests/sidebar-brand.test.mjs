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
    assert.deepEqual([...favorites.querySelectorAll("a")], menuLinks.slice(0, 3), role);
    assert.deepEqual(menuLinks.slice(0, 3).map((link) => [link.textContent.trim(), link.getAttribute("href")]), [
      ["TIPS To Do", "https://tipsedu.co.kr/todo"],
      ["TIPS 교재", "https://tips-textbooks.vercel.app/textbooks"],
      ["TIPS 북커버메이커", "https://tipsedu.co.kr/bookcovermaker"],
    ], role);
    assert.ok(menuLinks.slice(3).some((link) => link.getAttribute("href") === home), role);
    const hasLink = (href) => menuLinks.some((link) => link.getAttribute("href") === href);
    assert.equal(hasLink("/admin/textbooks"), ["admin", "staff"].includes(role), role);
    assert.equal(hasLink("/admin/textbook-requests"), ["admin", "staff", "teacher"].includes(role), role);
  }
});
