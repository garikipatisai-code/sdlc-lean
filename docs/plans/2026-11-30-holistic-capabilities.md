---
spec: docs/specs/2026-11-30-holistic-capabilities.md
status: approved
approved_by: appusai
approved_at: 2026-11-30T03:10:48.625Z
files:
  - .opencode/skills/using-sdlc-lean/SKILL.md
  - .opencode/skills/**/SKILL.md
  - .opencode/agents/*
  - .opencode/plugins/sdlc-lean.js
  - .opencode/plugins/sdlc-lean-tui/*
  - .opencode/commands/*.md
  - scripts/validate-skills.mjs
  - scripts/spec-check.mjs
  - scripts/install-global.mjs
  - tests/opencode/*.mjs
  - tests/scripts/*.mjs
allow:
  - progress
  - evidence
---

# Plan — Holistic Capabilities (one router, one core, four domains)

## Goal

One coherent capability suite: every experiment — document build, app build, data
work, ops work — enters through the single router (`using-sdlc-lean`), calls the
single holistic core, and emits one provenance snapshot of the same shape. There
is no per-experiment special path and no forked core: the router picks a domain,
the domain points to the core, and the core produces one traced result.

Acceptance bar: **verify green global**. After a change, the global lint and
verification gates pass with every check intact — no deleted, skipped, or
relaxed check. A capability is not done until the whole suite is green with the
check unchanged.

```mermaid
flowchart TD
    R[using-sdlc-lean — only router] --> C[Holistic core<br/>retrieve -> verify -> merge -> prove<br/>budgets + merger defined once]
    C --> D1[D1 build: docx / xlsx / pptx / pdf]
    C --> D2[D2 app: web / mobile / a11y / testing]
    C --> D3[D3 data: data-eng / MLOps / db]
    C --> D4[D4 ops: SOC2-HIPAA / IaC / K8s / CICD / observability]
    D1 --> P[One provenance snapshot per run<br/>same shape across all domains]
    D2 --> P
    D3 --> P
    D4 --> P
    P --> G{npm run lint + npm run verify<br/>checks intact?}
    G -- green --> OK[Accepted]
    G -- any weakened check --> STOP[Stop / escalate]
```

## Architecture

- **Components touched:** the router skill (`using-sdlc-lean/SKILL.md`); a new
  holistic-core skill that owns the four primitives and the provenance contract;
  four thin domain skills (D1 build, D2 app, D3 data, D4 ops); commands and
  agents that expose the domains; the plugin bootstrap and spec-gate/installer
  scripts as needed; additive contract tests.
- **Interfaces consumed:** existing suite conventions (`AGENTS.md`), the
  `validate-skills` lint gate, the spec-gate CLI, and the plugin bootstrap
  (`getBootstrapContent`, <5KB).
- **Interfaces produced:** a single core contract — `retrieve -> verify -> merge
  -> prove` — with budgets and the single merger defined once; a fixed provenance
  snapshot shape emitted by every domain; domain skills that are pointers to the
  core, never copies of it.
- **Flow:** router selects a domain → domain hands off to core → core runs the
  four steps in order → core emits the provenance snapshot. D5 is a reserved
  future slot: it adds a domain pointer only, never a new core.
- **Dependency order:** Task 1 (core contract) → Task 2 (router + domain seams)
  → Tasks 3–6 (four domains, each depends on Tasks 1–2) → Task 7 (global gate,
  depends on 1–6). Tasks 3–6 are independent of each other and may run in
  parallel; Task 7 must not start before they land.

## Tech Stack

- **Repo auto-detect:** Node.js ESM (`package.json`: `lint` = `node
  scripts/validate-skills.mjs`, `test` = `node --test`, `verify` = `npm run lint
  && npm run test`); spec-gate CLI `scripts/spec-check.mjs` (V1+V2 compatible,
  fail-open plugin).
- **Test commands for this plan:** `npm run lint` (skill frontmatter + structure),
  `node --test tests/opencode/*.mjs` and `node --test tests/scripts/*.mjs`
  (additive contract tests), `npm run verify` (both gates, final task).
- **No new dependency, no new service, no secrets, no network/env assumption.**
  Bootstrap stays router-only and under 5KB.

## Spec

- **Link:** [`docs/specs/2026-11-30-holistic-capabilities.md`](../specs/2026-11-30-holistic-capabilities.md) — approved inline as v2 on 2026-11-30; parent-pinned SHA `26a93d11`. Read-only while this plan is active.
- **Requirements traced (spec Trace):** T1 core owns the primitives; T2 all
  capabilities share the core through the one router with uniform provenance; T3
  no stitch — pointer, not fork; T4 green global with checks intact.
- **Alternatives rejected (spec):** 4-adapts-only (coverage gaps, duplicated
  retrieval/verify/merge/budget per adapter) and stitched drop-ins (duplicate
  cores, diverging provenance and budgets).

## Global Constraints

- Repo conventions (`AGENTS.md`): one skill per dir, `name == dir`; plugin stays
  zero-dep, V1+V2 compatible, fail-open; safety guards grow only by exact-known
  destructive patterns with a benign-pass test; bootstrap <5KB router-only; all
  human-facing output follows `communicating-concisely` (30s, visuals over walls).
- Spec gate: no implementation before approval; plan and spec immutable while
  active; file edits outside the frontmatter `files`/`allow` scope are blocked;
  scope changes require `close` + re-approve — never a bypass.
- **No test-weakening:** no deleted, skipped, or relaxed check to make a run
  green. `tests/` and `scripts/` entries are for additive contract tests only;
  existing graders are frozen. A grader found wrong → stop and escalate.
- No secrets in scope; no unrelated work absorbed.

## Lean Constraints

- Ladder rung: reuse-first — reuse the existing router, skill shape, lint gate,
  and spec-gate CLI; add one core skill plus thin domain pointers; no new
  dependency, agent tier, or MCP server.
- Reuse candidates checked: `using-sdlc-lean` routing rules (extend, don't
  duplicate); `writing-skills` shape (uniform skill structure); existing
  `validate-skills` lint and `spec-check` gate (unchanged behavior); D5 reserved
  slot (pointer only).
- Deletion target: any task that introduces a second budget, second merger,
  domain-local primitive implementation, or core copy is cut.

## Review Focus

- Uniform skill shape across core and all four domains; no special-case layout.
- Budgets and the single merger appear exactly once, in the core, with no
  contradictory restatement in a domain.
- Domains consume only: no local retrieval, verification, merging, or proof; no
  forked core with separate budget or merger.
- Router has one entry path to a domain and one handoff to the core; no standalone
  path skips the core; bootstrap stays <5KB.
- Every domain emits the same provenance snapshot shape.
- `npm run lint` exits 0 and `npm run verify` passes with no check removed,
  skipped, or relaxed.

## Task Table

| # | Task | Spec req | Files | Test | Expected | Verify |
|---|------|----------|-------|------|----------|--------|
| 1 | **Core sync.** Define the holistic core once: `retrieve -> verify -> merge -> prove` in order, budgets and the single merger as the only source of truth, and one fixed provenance snapshot shape as the output contract. State that domains consume, never implement, these primitives. Impact: every later task validates against this contract; no restatement elsewhere. | T1; T2 (provenance shape) | `.opencode/skills/holistic-core/SKILL.md` (new, under `.opencode/skills/**/SKILL.md`) | Skill structure check; core defines each primitive once, states single budget + single merger, and lists provenance fields | Core skill passes frontmatter/structure lint; each of the four primitives appears once as a core-owned step; no domain-local primitive implementation named | `npm run lint` — exit 0 |
| 2 | **Seams.** Wire the single entry path: router selects a domain then hands off to the core by pointer; add the domain handoff lines to commands/agents without duplicating core text. Keep bootstrap router-only and <5KB. Add an additive contract test that no router entry reaches a capability without the core. Impact: fixes the only path into the suite; Tasks 3–6 are pointers that depend on this seam. | T2 (one router, no skip path); T3 (pointer not fork) | `.opencode/skills/using-sdlc-lean/SKILL.md`, `.opencode/commands/*.md`, `.opencode/agents/*`, `tests/opencode/*.mjs` (new additive test) | `node --test tests/opencode/*.mjs` | Router test shows one domain selection + one core handoff; no standalone router→capability path; bootstrap stays under 5120 bytes | `node --test tests/opencode/*.mjs` — exit 0 |
| 3 | **D1 build.** Thin domain pointer for documents/PDF/media: `docx`, `xlsx`, `pptx`, `pdf`. Domain adds only domain-specific guidance and consumes the core; no local retrieve/verify/merge/proof or budget. Impact: consumer of Tasks 1–2; emits the Task 1 provenance shape unchanged. | T2 (share core, uniform provenance); T3 (no fork) | `.opencode/skills/**/SKILL.md` (D1 domain skill) | Skill lint + core-pointer check | D1 skill names the core handoff and its four formats; no core step or budget redefined; provenance fields match the core exactly | `npm run lint` — exit 0 |
| 4 | **D2 app.** Thin domain pointer for web/mobile/a11y/testing: mobile multi-platform, a11y-deep, webapp-testing, mcp-builder. Consumes the core only. Impact: consumer of Tasks 1–2; parallel to D1/D3/D4. | T2; T3 | `.opencode/skills/**/SKILL.md` (D2 domain skill) | Skill lint + core-pointer check | D2 skill names the core handoff and its four capabilities; no core step or budget redefined; provenance shape matches core | `npm run lint` — exit 0 |
| 5 | **D3 data.** Thin domain pointer for data/ML/db: data-eng validation, MLOps finetune, database design + migrations. Consumes the core only. Impact: consumer of Tasks 1–2; parallel to D1/D2/D4. | T2; T3 | `.opencode/skills/**/SKILL.md` (D3 domain skill) | Skill lint + core-pointer check | D3 skill names the core handoff and its three tracks; no core step or budget redefined; provenance shape matches core | `npm run lint` — exit 0 |
| 6 | **D4 ops.** Thin domain pointer for compliance/infra: compliance (SOC2, HIPAA), IaC, Kubernetes, CI/CD, observability. Consumes the core only. Impact: consumer of Tasks 1–2; parallel to D1/D2/D3. | T2; T3 | `.opencode/skills/**/SKILL.md` (D4 domain skill) | Skill lint + core-pointer check | D4 skill names the core handoff and its concerns; no core step or budget redefined; provenance shape matches core | `npm run lint` — exit 0 |
| 7 | **Verify global.** Run the full gate after Tasks 1–6: lint + test with checks intact; confirm no check deleted, skipped, or relaxed; confirm bootstrap size and single-router/single-core invariants hold suite-wide. Impact: final acceptance; any failure or weakened check stops the plan. | T4 (green global, checks intact) | `scripts/validate-skills.mjs`, `scripts/spec-check.mjs`, `scripts/install-global.mjs`, `tests/opencode/*.mjs`, `tests/scripts/*.mjs`, `.opencode/plugins/sdlc-lean.js`, `.opencode/plugins/sdlc-lean-tui/*` (additive tests/guards only) | `npm run verify` | Full gate passes; lint 0 failures; all existing checks present and unchanged; bootstrap <5120 bytes; no domain-local core copy | `npm run verify` — exit 0 |

Notes (per-task only, no narrative restatement):

- Task 1: the core is a new skill body; bootstrap stays router-only, so core text
  adds no bootstrap bytes. Provenance fields are a documentation contract, not a
  new runtime service.
- Task 2: domain handoff is a pointer, not a copy; the router skill stays the only
  bootstrap source and must remain under 5KB (enforced by existing test).
- Tasks 3–6: each domain is one thin skill; its only core interaction is the
  pointer. D5 is reserved and adds no core — do not create it in this plan.
- Task 7: additive tests/guards only; no existing check is deleted, skipped, or
  relaxed. If a check fails, stop and escalate — never regrade.

## Requirement Coverage Checklist

- [x] T1 core owns primitives (retrieve/verify/merge/prove defined once) → Task 1
- [x] T2 all domains share the core through one router → Task 2 (seam), Tasks 3–6 (pointers)
- [x] T2 uniform provenance snapshot shape → Task 1 (contract), Tasks 3–6 (match)
- [x] T3 pointer not fork (no domain-local core, no second budget/merger) → Task 2, Tasks 3–6
- [x] T4 green global with no weakened check → Task 7
- [x] Rejected alternatives (4-adapts-only, stitched drop-ins) recorded → Spec section
- [x] Every spec Trace item maps to ≥1 task; every task names a spec req; no orphan task
- [x] No task edits its own grader (tests/scripts entries are additive only; existing checks frozen)

## Plan-Rubric Self-Review (binary gate)

- [x] Every AC (T1–T4) maps to ≥1 task (coverage above)
- [x] Every task names a spec requirement in `Spec req`
- [x] No orphan task
- [x] No task edits the tests that grade the work (only additive contract tests; no deletion/skip/relax — T4)
- [x] Multi-file interdependent → explicit dependency order (Task 1→2→3–6→7) + impact notes present
- [x] Scope is the approved inline v2 design, not an unknown/spike
- [x] `Files` lists exact paths where knowable; scope set reproduced verbatim from the planner brief (globs where the set of files is defined by the suite, e.g. `.opencode/skills/**/SKILL.md`)
- [x] `Verify` is an external command in every row (`npm run lint`, `node --test ...`, `npm run verify`)
- [x] `Verify` never "reviewed it" / manual opinion
- [x] `Expected` is observable, not a task restatement
- [x] Every task has one verifiable outcome
- [x] Frontmatter has `spec`, `status`, `files`
- [x] `approved_by`/`approved_at` empty (status `draft`; planner never self-approves)
- [x] `allow` contains progress + evidence
- [x] Goal (with mermaid), architecture, tech stack, spec link, global/lean constraints, review focus present
- [x] Plan/spec immutable while gate active; no implementation before human approval

Files touched: 1 — `docs/plans/2026-11-30-holistic-capabilities.md` (this draft; no implementation files edited by the planner).
