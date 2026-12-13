import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { JSDOM } from "jsdom";
import { loadNotificationComponent } from "./helpers/notification-component-loader.mjs";

function notice(value) {
  const pass = ({children}) => children;
  const {default: Layout} = loadNotificationComponent("src/components/admin-dashboard-layout.tsx", new Map([
    ["@/providers/auth-provider", { useAuth: () => value }],
    ["@/components/app-sidebar", { AppSidebar: () => null }],
    ["@/components/site-header", { SiteHeader: () => null }],
    ["@/components/ui/sidebar", { SidebarProvider: pass, SidebarInset: pass }],
    ["@/hooks/use-sidebar-config", { useSidebarConfig: () => ({ config: { side: "left" } }) }],
    ["@/components/auth/auth-guard", { AuthGuard: pass }],
  ]));
  return JSDOM.fragment(renderToStaticMarkup(createElement(Layout,null,createElement("p",null,"퇴원 목록"))));
}

test("failed permission lookup gives a keyboard-accessible reload action and explains unsaved data", () => {
  const dom = notice({role:"viewer",user:{isFallbackRole:true},authError:"synthetic"});
  const alert = dom.querySelector('[data-testid="profile-resolution-notice"]');
  assert.ok(alert);
  assert.match(alert.textContent,/저장하지 않은/);
  const button=alert.querySelector("button");
  assert.ok(button);
  assert.equal(button.type,"button");
  assert.equal(button.textContent.trim(),"권한 다시 확인");
  assert.equal(alert.querySelector("a"),null);
});

test("confirmed viewer sees the existing access guidance, not an error or retry",()=>{
  const dom=notice({role:"viewer",user:{isFallbackRole:false},authError:null});
  assert.match(dom.querySelector('[data-testid="viewer-permission-notice"]').textContent,/관리팀/);
  assert.equal(dom.querySelector('[data-testid="profile-resolution-notice"]'),null);
});

test("verified staff have no retry banner",()=>{
  assert.equal(notice({role:"staff",user:{isFallbackRole:false},authError:null}).querySelector('[data-testid="profile-resolution-notice"]'),null);
});
