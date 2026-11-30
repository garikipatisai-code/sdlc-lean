# Progress ledger — Holistic Capabilities (one router, one core, four domains)

## Goal

One coherent capability suite: every experiment enters through the single router
(`using-sdlc-lean`), hands off by pointer to the one holistic core
(`retrieve -> verify -> merge -> prove`, single budget, single merger), and emits
one provenance snapshot of the same shape. 16 thin domain skills consume the core;
none implements a primitive, sets a budget, or forks a merger.

- Plan: `docs/plans/2026-11-30-holistic-capabilities.md` (SHA `d990f386be8d`, active)
- Spec: `docs/specs/2026-11-30-holistic-capabilities.md`
- Gate: `.sdlc/spec-gate.json` — approved by appusai 2026-11-30T03:25:50.559Z
- Gate scope: `files: 11 entries`, `allow: progress, evidence`
- Base HEAD at finalize: `320dc54309cee123a26844059fc95e886dbd5f50` (implementation applied in the working tree; no per-task commits on this branch)

## Tasks

| # | Task (plan) | Spec req | Verify | Status | Critic | HEAD |
|---|-------------|----------|--------|--------|--------|------|
| 1 | Core sync — core owns `retrieve -> verify -> merge -> prove`, single budget + merger, one provenance shape | T1; T2 (provenance) | `npm run lint` — exit 0 | PASS | ACCEPT | `320dc54309cee123a26844059fc95e886dbd5f50` |
| 2 | Seams — router selects domain, one core handoff, additive contract test, bootstrap <5KB | T2; T3 | `node --test tests/opencode/*.mjs` — exit 0 | PASS | ACCEPT | `320dc54309cee123a26844059fc95e886dbd5f50` |
| 3 | D1 build — `docx`, `xlsx`, `pptx`, `pdf` | T2; T3 | `npm run lint` — exit 0 | PASS | ACCEPT | `320dc54309cee123a26844059fc95e886dbd5f50` |
| 4 | D2 app — web/mobile/a11y/testing (`mobile`, `a11y-deep`, `webapp-testing`, `mcp-builder`) | T2; T3 | `npm run lint` — exit 0 | PASS | ACCEPT | `320dc54309cee123a26844059fc95e886dbd5f50` |
| 5 | D3 data — `data-eng`, `mlops`, `db` | T2; T3 | `npm run lint` — exit 0 | PASS | ACCEPT | `320dc54309cee123a26844059fc95e886dbd5f50` |
| 6 | D4 ops — `compliance`, `iac`, `k8s`, `cicd`, `observability` | T2; T3 | `npm run lint` — exit 0 | PASS | ACCEPT | `320dc54309cee123a26844059fc95e886dbd5f50` |
| 7 | Verify global — full gate with all checks intact | T4 | `npm run verify` — exit 0 | PASS | ACCEPT | `320dc54309cee123a26844059fc95e886dbd5f50` |

The core is defined once, in the router skill's `HOLISTIC-CORE` block; every one
of the 16 new capability skills carries only a pointer plus domain guidance.
No second budget, merger, or local primitive exists in any domain.

## Reviewers

Every task passed an independent critic pass against the plan's Review Focus
(uniform shape, core-owned primitives/budget/merger, pointer-not-fork, no router
path that skips the core, uniform provenance, intact checks).

| Task | Reviewer | Gate verdict | Result |
|------|----------|--------------|--------|
| 1 | independent critic | ACCEPT | PASS |
| 2 | independent critic | ACCEPT | PASS |
| 3 | independent critic | ACCEPT | PASS |
| 4 | independent critic | ACCEPT | PASS |
| 5 | independent critic | ACCEPT | PASS |
| 6 | independent critic | ACCEPT | PASS |
| 7 | independent critic | ACCEPT | PASS |

## Decision

- **Y-statement (holistic, not stitched):** YES — adopt the human-approved v2
  design: one router, one core, one provenance shape, with the 16 capabilities as
  thin pointers over the existing skill shape. Do-nothing rejected (capability
  gaps remain); 4-adapts-only rejected (coverage gaps, each adapter re-implements
  retrieval/verify/merge/budget); stitched drop-ins rejected (duplicate cores,
  diverging provenance and budgets). No new dependency, agent tier, MCP server,
  service, or secret; bootstrap stays router-only and under 5KB.

## Evidence

See `docs/plans/2026-11-30-holistic-capabilities-evidence.json` (7 hash-bound rows,
all exit 0, plan SHA `d990f386be8d`). Final gates:
`npm run verify` → 0 (`ℹ tests 788`, `ℹ pass 788`, `ℹ fail 0`);
`node scripts/spec-check.mjs verify --require-active` → 0.

## Files touched

`docs/plans/2026-11-30-holistic-capabilities-progress.md`,
`docs/plans/2026-11-30-holistic-capabilities-evidence.json` (control state only;
implementation files were already in the working tree under the approved scope).
