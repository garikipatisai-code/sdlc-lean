---
spec: docs/specs/2026-12-07-colab-utilization.md
status: approved
approved_by: appusai
approved_at: 2026-12-07T14:48:03.903Z
files:
  - .opencode/skills/colab-lifecycle/SKILL.md
  - .opencode/skills/colab-lifecycle/references/capability-matrix.md
  - .opencode/skills/colab-lifecycle/lib/lifecycle.mjs
allow:
  - docs/plans/2026-12-07-colab-utilization-progress.md
  - docs/plans/2026-12-07-colab-utilization-evidence.json
---

# Plan — Colab utilization (L4 demo)

**Goal**: ship a unified `colab-lifecycle` skill + frozen decision core that runs an honest L4 utilization demo with a bounded T4 fallback (1 retry).

**Spec**: [`docs/specs/2026-12-07-colab-utilization.md`](../specs/2026-12-07-colab-utilization.md) (plan frontmatter was approved; the gate was later abandoned per `docs/audit-ledger.md` — no active gate now, and no pending close is claimed)

**Architecture**: one skill (SKILL.md) owns the unified flow; a reference capability matrix pins the audited server truth; a pure zero-I/O core (`lifecycle.mjs`) freezes 7 exports for testable decisions. No new deps, no server forks, no guard bypass.

**Tech stack**: Node 20+ ESM, `node --test`, `scripts/validate-skills.mjs`, `scripts/spec-check.mjs`.

**Global constraints**: zero-dep plugin/skill/lib; V1+V2 compatible; fail open where existing; no secrets; no `.sdlc` edits; no global install; `npm run verify` green before close.

**Lean constraints**: rung 2 (reuse existing skill/lint/test/installer mechanisms); rung 7 for core only where spec mandates testable claims. No new framework, no CLI, no transport.

## Tasks

| # | Task | Files | Test | Expected | Verify |
|---|------|-------|------|----------|--------|
| 1 | Matrix: pin capability truth (colab-mcp `b9ab3899`, v1.0.1, 7 tools) in reference matrix; mark enforced-vs-advisory boundaries | `.opencode/skills/colab-lifecycle/references/capability-matrix.md` | doc review (manual); no invented tools | Matrix lists exactly 7 pinned tools; no fork-only tools; advisory/enforced column present | `node scripts/validate-skills.mjs` |
| 2 | SKILL: unified flow (prepare→connect→inspect→execute→persist→release→verify) with L4 preferred / T4 fallback (1 retry) and honesty rules | `.opencode/skills/colab-lifecycle/SKILL.md` | lint frontmatter (`name`==dir, trigger-only description) | Skill triggers on Colab lifecycle/utilization; flow + R4/R5 rules explicit; no overstated enforcement | `node scripts/validate-skills.mjs` |
| 3 | Core: freeze 7 pure exports (zero I/O) for envelope/state/ownership/release/cell-reconcile/guard/fold decisions | `.opencode/skills/colab-lifecycle/lib/lifecycle.mjs` | `node --test` unit cases for 7 exports (RED→GREEN) | 7 named exports stable; deterministic outputs; no I/O/import side effects | `node --test tests/opencode/test-colab-lifecycle.mjs` |
| 4 | L4 demo: run L4 path; on precondition failure fall back to T4 with exactly 1 retry; capture evidence | `.opencode/skills/colab-lifecycle/SKILL.md`, `.opencode/skills/colab-lifecycle/lib/lifecycle.mjs` | offline/mock fold path + demo evidence record | L4 first; T4 only after L4 precondition failure; retry count <= 1; evidence recorded | `node --test tests/opencode/test-colab-lifecycle.mjs` |
| 5 | Honesty: verify enforced-vs-advisory wording, evidence ladder, no proof-by-absence; finalize docs/evidence | `.opencode/skills/colab-lifecycle/SKILL.md`, `.opencode/skills/colab-lifecycle/references/capability-matrix.md` | review checklist + lint | No "released" from absence; release states map to evidence; advisory limits stated | `node scripts/validate-skills.mjs && node scripts/spec-check.mjs status` |

## Execution note
TDD for 3/4 (tests land with implementation). This plan was approved in frontmatter, but its gate was later abandoned per `docs/audit-ledger.md`; no active gate and no pending close are claimed now. Any out-of-scope file is a deviation: stop and report (no bash workaround).
