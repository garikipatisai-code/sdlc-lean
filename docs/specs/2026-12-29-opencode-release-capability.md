# OpenCode release adoption capability — spec

**Date**: 2026-12-29
**Status**: draft (human approval pending; implementation requested by operator)

## Requirements

- **R1** — `scripts/opencode-upgrade.mjs check [--json] [--since <vX.Y.Z>] [--state <path>] [--releases-file <path>]` compares stable `vX.Y.Z` releases (draft/prerelease/non-v tags ignored) to the adopted release and prints a sanitized, capped Markdown report (or JSON with `schema`, `adopted`, `latest`, `outdated`, `newer`). `--help` exits 0; success (up to date or newer) exits 0; usage/file/JSON/network/invalid-state errors exit 2 with a clean error. Read-only; fixed GitHub API host; 15s timeout; 2MB cap; no credentials.
- **R2** — `docs/opencode-release-state.json` uses schema `sdlc-lean/opencode-release-state@1` with `adopted` (`v2.7.0`), `adopted_at`, `design`, `release_url`; the script exposes `ADOPTED_RELEASE` equal to the state `adopted` value (sync test); invalid/missing explicit state fails closed.
- **R3** — `dependency-upgrade` description triggers on OpenCode host releases and its body routes to `references/opencode-release-adoption.md`; the runbook covers detect → understand (claim/source/date, untrusted notes) → map surfaces → brainstorming/threat-model/spec/plan → TDD implement/state update → verify/critics → authorization-gated clean global install + scoped commit/push; `using-sdlc-lean` routes OpenCode host release/update to `dependency-upgrade` within the 5116 B bootstrap budget.
- **R4** — `scripts/install-global.mjs` ships `scripts/opencode-upgrade.mjs` (`summary.opencodeUpgrade === 1`, manifest-tracked); `tests/scripts/test-install-global.mjs` pins it.
- **R5** — `docs/threat-model.md` gets a `2026-12-29 — OpenCode release adoption capability` section with framework IDs, binary risk, residual owner; `CHANGELOG.md` Unreleased records the capability; design/spec/plan/state exist.
- **R6** — No new top-level skill/command/dependency (56 skills, 10 commands); all existing pinned tests/caps pass; `npm run verify` and `npm run eval` (dry) green.

## Trace

R1/R2 → `tests/scripts/test-opencode-upgrade.mjs`; R3 → `tests/opencode/test-opencode-release-capability.mjs` + `test-plugin-loading.mjs`; R4 → `tests/scripts/test-install-global.mjs`; R5 → `tests/opencode/test-opencode-release-docs.mjs`; R6 → count tests + `npm run verify` + `npm run eval`.
