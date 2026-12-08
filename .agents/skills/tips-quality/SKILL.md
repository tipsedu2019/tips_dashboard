---
name: tips-quality
description: Route TIPS dashboard UI, React performance, Supabase/Postgres, and quality-guideline work to the repository's current contracts and the relevant maintained skill or canonical source. Use for non-trivial implementation, review, or guideline changes in this repository.
---

# TIPS Quality

Use the smallest relevant route below. User instructions and `AGENTS.md` remain authoritative.

## Shared grounding

1. Read [DESIGN.md](../../../DESIGN.md) for product priorities, existing tokens and components, interaction standards, the management-list contract, and **메뉴별 개선의 연속성**. Name the reference screen and shared components before changing a menu.
2. Inspect the affected source, its callers, and relevant tests before deciding what should change.
3. Keep code inspection, automated tests, browser evidence, production data, deployment, and provider outcomes as separate claims.

## UI and interaction work

- Start with the existing `components.json`, `src/app/globals.css`, `src/components/ui/`, and the feature's real states. Reuse or repair local components before adding another pattern.
- For lists, also read [the table composition guide](../../../src/components/data-table/README.md). Keep visual tokens and repeated interaction mechanics in the shared layer; keep feature data and business state in the feature.
- Use the component map and change checklist in `DESIGN.md`. Menu polish preserves the established design; new shared patterns require updating their common implementation and that document together, with checks on sibling consumers.
- When available, use the provided `vercel:shadcn` skill for component mechanics. Apply it to this repository's installed components and configuration; do not migrate or overwrite components merely to match newer examples.
- For accessibility or UX review, use the official Vercel Web Interface Guidelines source pinned in [quality-sources.md](../../../docs/agents/quality-sources.md).
- The separate official Vercel `design.md` applies to Vercel-authored reports and proposals. Reuse its evaluation and feedback-routing method only; do not apply its logo, Geist, stylesheet, or brand system to TIPS.
- Verify the affected route at representative desktop and 390px mobile widths. Check the relevant keyboard, focus, loading, empty, error, dense-data, and long-content states.
- Apply interaction and visual craft discipline: use GPU-compositor-only motion (`transform`, `translate`, `opacity` — never animate `margin`, `top`, or `width`), gate smooth scrolling and decorative motion with `@media (prefers-reduced-motion: no-preference)`, preserve sticky-header `scroll-padding-top`, contain scroll chaining on overlays and table scrollports (`overscroll-behavior: contain`), enforce `tabular-nums` for tables/counts/pagination and `text-wrap: balance` + Korean `word-break: keep-all` for headings, and reject AI-slop decorative gradients or redundant KPI banners.
- Use a binary **PASS/FAIL** visual and interaction gate on representative 1440px desktop and 390px mobile viewports (0 console errors, 0 horizontal overflow, WCAG AA ≥ 4.5:1 contrast, focus restoration, reduced-motion honored, no scroll chaining) instead of vague subjective ratings.
- Run the applicable tests from the `Verify shared dashboard design contracts` CI step. For visual changes, also compare screenshots under matching conditions; these tests protect selected contracts, not every visual decision.

## React performance work

- Establish a reproducible symptom and measurement first. Do not refactor only because a generic rule sounds faster.
- When available, use `vercel:react-best-practices`; otherwise read the revisioned canonical source in [quality-sources.md](../../../docs/agents/quality-sources.md).
- Apply the **Simplicity Criterion** and **Encode Lessons in Structure**: deleting complexity for equal or better measured metrics is always a win; turn every recurring review/QA failure into a structural property test or automated check instead of adding prose reminders.
- Prefer **single-pass verification with patch-id reuse**: run `npm run verify:pr` locally before pushing, run 1440px/390px browser QA once against Vercel Preview (avoiding redundant localhost duplication), and do not re-run browser QA after test/doc-only commits that leave runtime code unchanged.
- Re-measure under the same conditions and report the observed tradeoff. Preserve auth, role, data, and interaction behavior.

## Supabase and Postgres work

- Use `supabase:supabase` for Supabase product and security behavior. Add `supabase:supabase-postgres-best-practices` for query, index, schema, RLS, locking, or performance work. If unavailable, use the revisioned canonical sources in [quality-sources.md](../../../docs/agents/quality-sources.md).
- Determine the final active PL/pgSQL definition from the ordered migration chain. Preserve authentication, RLS/ACL, locks, idempotency, and no-send boundaries.
- For RPC mappings, pass representative producer output into the real consumer contract; include non-empty data and nullable role/ownership fields. Keep display metadata separate from identity.
- Require the exact SQLSTATE evidence and a meaningful pgTAP assertion against that final definition. Reserve `40001` for a real concurrency collision.
- Keep local migration verification separate from production application and runtime evidence. External mutation still requires the authority established by the user's request.

## Guideline maintenance

- Read [quality-sources.md](../../../docs/agents/quality-sources.md) before changing this skill, `DESIGN.md`, or source attribution.
- When adopting or revising external guidance, recheck its official text, revision, license, installed version, and actual repository behavior. Repository-owned rules must match current source and user decisions; do not present them as newly verified external guidance or vendor whole external skills.
- Resolve conflicts in this order: user instruction, repository policy and domain contract, actual installed stack, task-relevant official guidance.

Choose verification proportional to the change. This skill does not add blanket approval, full-suite testing, or subagent requirements to ordinary small edits.
