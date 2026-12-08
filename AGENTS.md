# Repository Instructions

## Design System Principles

1. 디자인은 어떻게 보이는가가 아니라, 어떻게 작동하는가다. 모든 UI 판단은 장식보다 사용자의 다음 행동을 더 빠르고 명확하게 만드는지를 기준으로 한다.

2. 단순함은 궁극의 정교함이다. 단순화는 기능을 덜어내는 일이 아니라, 사용자가 본질에 집중하도록 복잡함을 제거하는 일이다.

3. 최고의 UX/UI에는 설명이 필요 없다. 요약, 설명, 보조카드 없이도 직관적으로 바로 알 수 있고, 가장 최적의 동선으로 편리하게 사용할 수 있게 설계한다.

4. 미니멀리즘은 불필요한 장식과 버튼을 제거하고, 해당 화면의 핵심 기능만 남기는 운영 원칙이다. 남아 있는 요소는 모두 업무 흐름에 직접 기여해야 한다.

5. 직관성은 사용자가 설명서 없이 바로 사용할 수 있는 상태를 뜻한다. 이름, 위치, 상태, 다음 행동이 화면 안에서 자연스럽게 드러나야 한다.

6. 기술의 발전은 생각보다 빠르다. 바퀴를 새로 다시 만들지 말라. 업그레이드된 기술을 깊이 탐색하고, 선택하고, 응용해서 우리에게 적용해라.

## Agent skills

### Product boundaries

- `tips_dashboard` is the internal operations dashboard. Public landing pages and public class-guide UI are owned by `tips_dashboard_public`; do not recreate them here.
- Keep authenticated homepage management and the landing site's existing public data/content APIs in this repository, including their privacy, caching, and invalidation contracts.
- Do not add custom keyboard shortcuts or shortcut hints. Preserve standard keyboard access, text input, dialog dismissal, and focus restoration.

- Standalone 전자결재 (`/admin/approvals`) is retired. Exclude it from future roadmaps, menu polish, notification activation, and implementation tasks. Historical migrations and audit records are not active feature specifications. 휴보강 approval remains part of its independent workflow.

### Issue tracker

Issues, PRDs, and decomposed implementation tasks live in this repo's GitHub Issues. See `docs/agents/issue-tracker.md`.

### Triage labels

Use the default mattpocock/skills triage label vocabulary. See `docs/agents/triage-labels.md`.

### Domain docs

This is a single-context repo. Read root `CONTEXT.md` and `docs/adr/` when they exist. See `docs/agents/domain.md`.

### Quality guidance

For non-trivial UI, React performance, Supabase/Postgres, or quality-guideline work, read `.agents/skills/tips-quality/SKILL.md`. It routes to `DESIGN.md`, the affected implementation, and the maintained source record in `docs/agents/quality-sources.md` only when relevant.

### Evidence-first changes

- Start with the user journey, the measured bottleneck or failing behavior, and the outcomes that must stay unchanged. State what is out of scope. Specify the result and constraints rather than prescribing an implementation.
- Reproduce the problem with a test that fails for the intended reason before changing behavior. Exercise the real entry point and relevant roles, boundary cases and failure paths. Never count a skipped, zero-test, or weakened assertion as a pass.
- For performance changes, compare the exact baseline and candidate on the same workload, data, role, cache state and concurrency. Compare results first; then report sample size, median/p95 and the most relevant resource metric. Distinguish isolated and production findings. Prefer the simpler candidate when a gain is not repeatable.
- Put repeatable requirements in tests and existing CI checks, not more prose. Separate local, CI, independent review and production evidence. Make no claims about unmeasured gains and keep the existing release and approval gates.

### Design continuity

- Every menu-level UI task must first read `DESIGN.md`, especially **메뉴별 개선의 연속성**, and the relevant shared component source. Treat the current TIPS design system as the baseline; a request to improve one menu is not a request to invent a new visual language.
- Reuse semantic tokens from `src/app/globals.css`, components from `src/components/ui/`, and the table patterns in `src/components/data-table/README.md`. Do not fork button, input, toolbar, selection, dialog, or feedback styling inside a feature to make that menu look different.
- Improve content hierarchy, grouping and layout within that system. Preserve DB/API contracts, permissions, saved preferences and working business flows unless the task explicitly includes changing them.
- A shared visual rule belongs in the shared token/component and `DESIGN.md` in the same change. Verify affected sibling screens; do not introduce a global rule through a feature stylesheet or silently redefine a shared token in a route.
- Verify the affected screen against an existing reference with matching data, state, viewport and theme. Include the relevant design-contract checks and browser evidence in the PR; automated tests alone do not prove visual consistency.
- Specialized calendars, schedules, documents and domain colors may keep their necessary presentation. Document a new exception's reason and scope in `DESIGN.md`; do not copy an existing exception into an unrelated menu. Routine choices within these rules do not require another approval.

## Repository change and release process

These requirements apply even when GitHub does not enforce repository rules.

- Work on feature branches. Update `main` only through reviewed PR merges; do not commit or push directly to `main`, force-push it, or rewrite accepted history. Preserve existing collaborator access.
- Before merging, require successful `free-tier-guardrails`, `supabase-sql-review`, and `supabase-schema-contract` checks, all applicable suites, and independent review of the exact tested source. Record PR head/base and tested merge SHAs with evidence; source or base changes require current evidence.
- **Standing auto-merge & streamlined production release policy**: Run `npm run verify:pr` locally before pushing so CI surprises are caught in seconds instead of waiting on remote runners. Run ONE authoritative 1440px/390px browser QA pass directly against the Vercel Preview deployment (skip redundant localhost server spin-up when Preview is reachable; follow patch-id invariance so subsequent test/doc-only commits that leave runtime source untouched preserve the verified UI verdict). Once all required CI checks (`free-tier-guardrails`, `supabase-sql-review`, `supabase-schema-contract`), applicable regression tests, browser/visual checks, and independent review pass with zero blockers — and the PR contains no production SQL/schema migrations, secrets/credentials, authentication/permission policy changes, or external provider mutations — automatically merge the PR into `main` and run a concise post-merge production smoke check on `https://tipsdashboard.vercel.app` without pausing for another confirmation.
- **Encode lessons in structure**: Whenever a review or CI round catches a recurring defect class (e.g., dark-mode contrast mismatch, dangling ARIA, or bundle leak), encode it as an automated structural test or check instead of adding duplicate prose reminders.
- Missing, failed, errored, cancelled, blocked, or skipped required checks/tests do not satisfy the merge gate. Resolve the blocker; do not weaken assertions, omit required cases, or substitute diagnostic evidence for a passing suite.
- Before a merge that can trigger release, record the previous `main` SHA, last verified production release, and applicable SQL compatibility/recovery plan as rollback anchors. Verify the actual deployed source, schema state, and affected production flows after release; CI success alone does not prove production success.
- Secrets, credentials, authentication/permission changes, production SQL, and provider actions retain their separate approval scopes. CI or PR approval does not grant those approvals.
- Do not manually delete or weaken GitHub rulesets or branch protections to replace platform enforcement. Plan or visibility effects do not authorize additional settings changes.

## Code Review Rules

- Determine the final active PL/pgSQL definition from the ordered migration chain, not an earlier definition alone.
- Do not manually label business or domain-state conflicts as SQLSTATE `40001`; it is reserved for a real database concurrency collision.
- Require exact SQLSTATE evidence and a pgTAP assertion against the final function definition.
- Preserve authentication, RLS/ACL, locks, idempotency, and no-send boundaries.
