---
spec: docs/specs/beam-only.md
status: approved
approved_by: parent-session
approved_at: 2026-11-30T10:52:50Z
files:
  - docs/specs/beam-only.md
  - docs/plans/beam-only.md
  - .opencode/agents/orchestrator.md
  - .opencode/agents/explorer.md
  - .opencode/agents/implementer.md
  - .opencode/agents/test-writer.md
  - .opencode/plugins/sdlc-lean.js
  - scripts/research/phase.mjs
  - eval/lib/free-models.mjs
  - eval/probes.mjs
  - .opencode/skills/acquiring-capabilities/references/trusted-sources.md
  - .opencode/skills/autonomy-dial/SKILL.md
  - tests/opencode/test-model-routing.mjs
  - tests/opencode/test-quota-tracker.mjs
  - tests/opencode/test-dynamic-fallback.mjs
  - tests/opencode/test-sdk-live-discovery.mjs
  - tests/opencode/test-agent-permissions.mjs
  - tests/opencode/test-tiered-reasoning.mjs
  - tests/eval/free-models.mjs
  - tests/scripts/research/test-phase-failover.mjs
  - docs/AUTONOMY.md
  - docs/verify-recipe.md
  - docs/eval/dispatch-procedure.md
  - README.md
  - USAGE.md
  - CHANGELOG.md
allow:
  - docs/plans/beam-only-progress.md
  - docs/plans/beam-only-evidence.json
---

# Plan — Switch MUSCLE to Single Pin opencode-go/beam-free#max

## Goal

Replace the unavailable `opencode-go/hy4-flash-free#high` MUSCLE pin with the
single verified free pin `opencode-go/beam-free#max` (Console 2026-11-30 `0/0`
active, variants `low|medium|high|xhigh|max`, `112 reqs/$0`), add a fail-closed
cheap probe gate before phase dispatch, keep single-link `429`/provider-error
cooldown escalation with `model+account+effort` ledger tracking, and sync all
pin tests and active routing docs cleanly.

```mermaid
flowchart LR
  T1[T1 Probe gate<br/>beam cost 0/0 · tool_call · caps FAIL-closed] --> T2[T2 Repin single link<br/>POOL + 4 agents + drop hy4]
  T2 --> T3[T3 Cooldown & ledger<br/>429/provider-error -> null + effort]
  T3 --> T4[T4 Safety, docs, full verify<br/>no secrets · rollback note · npm run verify]
```

## Architecture

- **Components touched:** `.opencode/plugins/sdlc-lean.js`, `scripts/research/phase.mjs`,
  `eval/lib/free-models.mjs`, `.opencode/agents/{orchestrator,explorer,implementer,test-writer}.md`,
  `.opencode/skills/acquiring-capabilities/references/trusted-sources.md`,
  `.opencode/skills/autonomy-dial/SKILL.md`, `eval/probes.mjs`, active routing docs,
  and unit/contract test suites.
- **Interfaces consumed:** Live catalog GET payloads (`models.dev`, OpenRouter,
  Console), error objects (`status: 429`, `code: 'provider-error'`, billing codes).
- **Interfaces produced:** `probePinnedModel`, `assertPinnedModelProbe`,
  `runCheapProbeGate` (and `phase.mjs` `probeQuotaPinnedModel` /
  `assertQuotaPinnedModelProbe` / `runQuotaCheapProbeGate` mirrors), updated
  `POOL` / `QUOTA_POOL` / `FALLBACK_TRIO` (`['opencode-go/beam-free']`), and
  variant-aware `recordCooldownOnFailure` (`model + account + effort`).

## Tech Stack

- Node.js ESM (`node --test`), zero external dependencies, `scripts/validate-skills.mjs`,
  `npm run verify` (`npm run lint && npm run test`).

## Spec

- **Link:** `docs/specs/beam-only.md` (`PIN-1`, `PROBE-1`, `TRIG-1`, `VIS-1`, `SAFE-1`).

## Global Constraints

- `AGENTS.md`: zero-dep plugin, V1+V2 compatible, fail-open hooks, no hardcoded
  BRAIN model, secrets NEVER to free endpoints, free-only execution.
- Prior baseline SHAs: `2afca50`, `b4621b1`, `bca834a`.
- No test weakening: update pin constants only to the new approved single pin
  `opencode-go/beam-free#max`; keep all negative/denylist/secret/fail-closed assertions.

## Lean Constraints

- Reuse existing vocab mirrors (`POOL`, `QUOTA_POOL`, `FALLBACK_TRIO`, keeping
  `QUOTA_VOCAB_PIN = '2'` for single-link vocab) and existing `isFreeCapable` /
  `recordCooldownOnFailure` / `resolveNextFreeLink` primitives; add only the
  minimal probe-gate validator.

## Review Focus

- Probe gate fails closed whenever `cost !== 0`, `tool_call` is unproven, or
  `caps`/`text` are missing (including Console `{id}`-only records).
- Zero remaining `hy4-flash-free` references in active code, agents, skills,
  eval probes, or active docs.
- `429`/`provider-error` returns `null` from `resolveNextFreeLink`, records
  cooldown `OPEN` + `model+account+effort` ledger row (handling `#max`), and
  billing errors never trigger.

## Task Table

| # | Task | Spec req | Files | Test | Expected | Verify |
|---|---|---|---|---|---|---|
| 1 | Add fail-closed cheap probe gate (`cost === 0`, `tool_call`, `caps`/`text` proven; `PAID_PROBE_ALLOWED=false`) in plugin + phase mirror, RED-first in SDK live-discovery tests | `PROBE-1` | `.opencode/plugins/sdlc-lean.js`, `scripts/research/phase.mjs`, `tests/opencode/test-sdk-live-discovery.mjs` | `tests/opencode/test-sdk-live-discovery.mjs` | Unproven `tool_call`, missing `caps`, non-zero cost, expired, or secret-like `beam-free` fails closed; proven `0/0` + `tool_call` + `caps` passes | `node --test tests/opencode/test-sdk-live-discovery.mjs` |
| 2 | Repin `POOL == QUOTA_POOL == FALLBACK_TRIO == ['opencode-go/beam-free']`, set `explorer`/`implementer`/`test-writer` frontmatter to `opencode-go/beam-free#max`, update `orchestrator.md` routing/effort tables and drop `hy4` refs | `PIN-1`, `VIS-1` | `.opencode/plugins/sdlc-lean.js`, `scripts/research/phase.mjs`, `eval/lib/free-models.mjs`, `.opencode/agents/orchestrator.md`, `.opencode/agents/explorer.md`, `.opencode/agents/implementer.md`, `.opencode/agents/test-writer.md`, `tests/opencode/test-model-routing.mjs`, `tests/opencode/test-agent-permissions.mjs`, `tests/opencode/test-tiered-reasoning.mjs`, `tests/eval/free-models.mjs` | `tests/opencode/test-model-routing.mjs` | MUSCLE pins `opencode-go/beam-free#max`, BRAIN stays UNPINNED, zero active `hy4` routing refs remain | `node --test tests/opencode/test-model-routing.mjs` |
| 3 | Verify single-link `429`/provider-error cooldown + `null` escalation (billing inert), variant-aware `#max` cooldown + `model+account+effort` ledger recording, and `#variant` denylist hardening | `TRIG-1` | `.opencode/plugins/sdlc-lean.js`, `scripts/research/phase.mjs`, `tests/opencode/test-quota-tracker.mjs`, `tests/opencode/test-dynamic-fallback.mjs`, `tests/scripts/research/test-phase-failover.mjs` | `tests/opencode/test-quota-tracker.mjs`, `tests/opencode/test-dynamic-fallback.mjs` | `resolveNextFreeLink` on `beam-free#max` returns `null`, `onWorkerQuotaError` escalates, `recordCooldownOnFailure` logs `effort: 'max'`, billing errors return `{ handled: false }` | `node --test tests/opencode/test-quota-tracker.mjs && node --test tests/opencode/test-dynamic-fallback.mjs` |
| 4 | Record Unknown-tier provenance in `trusted-sources.md` (`geo-block-19`, limited-time, unproven caps), sync `autonomy-dial` / `eval/probes.mjs` / active docs (`AUTONOMY`, `verify-recipe`, `dispatch-procedure`, `README`, `USAGE`, `CHANGELOG`) with rollback note, and verify full suite green | `VIS-1`, `SAFE-1` | `.opencode/skills/acquiring-capabilities/references/trusted-sources.md`, `.opencode/skills/autonomy-dial/SKILL.md`, `eval/probes.mjs`, `docs/AUTONOMY.md`, `docs/verify-recipe.md`, `docs/eval/dispatch-procedure.md`, `README.md`, `USAGE.md`, `CHANGELOG.md` | Full lint + test suite (`npm run verify`) | Secrets refused, zero auto-paid fallback, rollback path documented, `npm run verify` passes 100% | `npm run verify` |

## Notes

- Task 1: keep `fetchConsoleModels` `LIVE-2` behavior intact while ensuring the probe gate fails closed on `{ id, source: 'console' }` inputs lacking `tool_call`/caps/cost.
- Task 2: keep `QUOTA_VOCAB_PIN = '2'` (single-link vocab) and keep `'hy4'` in `eval/lib/free-models.mjs` `ALLOW_PREFIX` so existing resolver unit coverage in `tests/eval/free-models.mjs` remains intact without weakening tests.
- Task 3: `recordCooldownOnFailure` strips `#variant` to validate `bareModel` against `isSafeModel` and falls back to the `#variant` effort (or `'max'` for `opencode-go/beam-free`) when `event.effort` is omitted.
- Task 4: Rollback = revert `POOL`/`QUOTA_POOL`/`FALLBACK_TRIO`, the 3 MUSCLE agent frontmatter lines, and `orchestrator.md` back to `opencode-go/hy4-flash-free#high` (baseline SHAs `2afca50`, `b4621b1`, `bca834a`).
