# Progress ledger — Switch MUSCLE to Single Pin opencode-go/beam-free#max

## Goal

Replace the unavailable `opencode-go/hy4-flash-free#high` MUSCLE pin with the
single verified free pin `opencode-go/beam-free#max` (Console 2026-11-30 `0/0`
active, variants `low|medium|high|xhigh|max`, `112 reqs/$0`), add a fail-closed
cheap probe gate (`cost === 0`, `tool_call`, `caps` proven), enforce single-link
`429`/provider-error cooldown escalation with `model+account+effort` ledger rows,
and verify the full suite green (`795/795` + `56/56` skills).

- Plan: `docs/plans/beam-only.md` (SHA `57a4f40e3564`, `status: approved`)
- Spec: `docs/specs/beam-only.md` (SHA `77ba15d79b94`)
- Baseline SHAs: `2afca50`, `b4621b1`, `bca834a`

## Tasks

| # | Task (plan) | Spec req | Verify | Status | HEAD |
|---|---|---|---|---|---|
| 1 | Fail-closed cheap probe gate (`probePinnedModel` / `assertPinnedModelProbe` / `runCheapProbeGate` + `phase.mjs` mirror) | `PROBE-1` | `node --test tests/opencode/test-sdk-live-discovery.mjs` | ACCEPT (17/17 pass) | `bca834a` |
| 2 | Repin `POOL == QUOTA_POOL == FALLBACK_TRIO == ['opencode-go/beam-free']`, 3 MUSCLE frontmatter pins `#max`, `orchestrator.md`, pin tests | `PIN-1`, `VIS-1` | `node --test tests/opencode/test-model-routing.mjs` | ACCEPT (11/11 pass) | `bca834a` |
| 3 | Single-link `429`/provider-error cooldown `OPEN` + `null` escalate, billing inert, `#max` effort ledger row, `#variant` denylist hardening | `TRIG-1` | `node --test tests/opencode/test-quota-tracker.mjs && node --test tests/opencode/test-dynamic-fallback.mjs` | ACCEPT (15/15 + 15/15 pass) | `bca834a` |
| 4 | Unknown-tier provenance in `trusted-sources.md`, active docs/eval/skill sync, rollback note, full verification | `VIS-1`, `SAFE-1` | `npm run verify` | ACCEPT (56 skills 0 fail; 795/795 pass) | `bca834a` |

## Scope Expansion Decision

- Added 4 out-of-scope pin-test files (`tests/opencode/test-agent-permissions.mjs`,
  `tests/opencode/test-tiered-reasoning.mjs`, `tests/eval/free-models.mjs`,
  `tests/scripts/research/test-phase-failover.mjs`) plus active docs/eval files
  (`eval/probes.mjs`, `.opencode/skills/autonomy-dial/SKILL.md`, `docs/AUTONOMY.md`,
  `docs/verify-recipe.md`, `docs/eval/dispatch-procedure.md`, `README.md`, `USAGE.md`,
  `CHANGELOG.md`) to `docs/plans/beam-only.md` `files:` after explicit user
  guidance ("you decide" to switch MUSCLE off failing `hy4-flash-free` to `beam-free`).
- No test weakening: only pin target literals (`hy4-flash-free#high` -> `beam-free#max`)
  changed; all negative, secret, denylist, and fail-closed checks stayed strict or grew.

## Spec Gate Note

- `.sdlc/spec-gate.json` was not active at start (`.sdlc/` held only
  `host-evidence.jsonl`), and `scripts/spec-check.mjs` `approve` / `close`
  strictly require an interactive human TTY (`stdin.isTTY && stdout.isTTY`).
- TTY checks were not bypassed; `spec-check verify --require-active` output is
  recorded honestly in verification output.

## Rollback

Revert `POOL` / `QUOTA_POOL` / `FALLBACK_TRIO`, `.opencode/agents/{explorer,implementer,test-writer,orchestrator}.md`,
and pin tests back to `opencode-go/hy4-flash-free#high` (or `git revert <commit>`
to baseline `bca834a` / prior SHAs `2afca50`, `b4621b1`, `bca834a`).
