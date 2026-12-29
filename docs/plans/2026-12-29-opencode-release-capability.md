---
spec: docs/specs/2026-12-29-opencode-release-capability.md
status: draft
approved_by:
approved_at:
files:
  - .opencode/skills/dependency-upgrade/SKILL.md
  - .opencode/skills/dependency-upgrade/references/opencode-release-adoption.md
  - .opencode/skills/using-sdlc-lean/SKILL.md
  - scripts/opencode-upgrade.mjs
  - scripts/install-global.mjs
  - docs/opencode-release-state.json
  - docs/design/0015-opencode-release-adoption-capability.md
  - docs/specs/2026-12-29-opencode-release-capability.md
  - docs/plans/2026-12-29-opencode-release-capability.md
  - docs/threat-model.md
  - CHANGELOG.md
  - tests/opencode/test-opencode-release-docs.mjs
  - tests/opencode/test-opencode-release-capability.mjs
  - tests/scripts/test-opencode-upgrade.mjs
  - tests/scripts/test-install-global.mjs
allow:
  - docs/plans/2026-12-29-opencode-release-capability-progress.md
  - docs/plans/2026-12-29-opencode-release-capability-evidence.json
---

# OpenCode release adoption capability — plan (2026-12-29)

## Goal

Add a durable self-service capability for future OpenCode releases: zero-dep release checker against committed state, `dependency-upgrade` runbook + router route, installer shipping, threat-model/docs, tests. No new skill/command/dependency.

```mermaid
flowchart LR
  T1[1 Docs/state/threat-model/docs test] --> T2[2 Checker + installer + tests]
  T2 --> T3[3 Skill/reference/router + capability test]
  T3 --> T4[4 Full verify + evidence]
```

## Architecture

- New: `scripts/opencode-upgrade.mjs` (pure exports + read-only CLI; GitHub releases API or `--releases-file`; sanitize/cap), `docs/opencode-release-state.json`, `tests/scripts/test-opencode-upgrade.mjs`, `tests/opencode/test-opencode-release-docs.mjs`, `tests/opencode/test-opencode-release-capability.mjs`, `dependency-upgrade` reference runbook.
- Updated: `dependency-upgrade/SKILL.md`, `using-sdlc-lean/SKILL.md` (router), `scripts/install-global.mjs` (ship script), `tests/scripts/test-install-global.mjs`, `docs/threat-model.md`, `CHANGELOG.md`, design/spec/plan/progress/evidence.
- Consumed interfaces: Node 20/22/24 stdlib (`fetch`, `AbortSignal.timeout`, `fs`, `path`), existing skill/coverage/installer tests, existing router bootstrap budget `<=5116 B`, existing validation (skills 56, commands 10).

## Tech Stack

Zero-dep Node ESM script + `node --test`; Markdown skill/references; npm scripts (`npm run verify`, `npm run eval`).

## Spec

[docs/specs/2026-12-29-opencode-release-capability.md](../specs/2026-12-29-opencode-release-capability.md) (R1–R6). Design: [docs/design/0015-opencode-release-adoption-capability.md](../design/0015-opencode-release-adoption-capability.md).

## Global Constraints

- Zero new dependencies; no new top-level skill/command; keep 56/10 counts; no secrets; no live eval.
- Spec gate: no `.sdlc/spec-gate.json` (human `/approve` not run); plan stays draft; implementation requested by operator.
- Bootstrap stays <=5116 B; all existing assertions stay intact (new tests additive).
- Global install/push remain authorization-gated in the runbook; no host automation creation.

## Lean Constraints

- Reuse `dependency-upgrade` (no new skill); script stdlib only; pure exports + tiny CLI; no state writes in script; no extra flags beyond check/json/since/state/releases-file/help.

## Review Focus

- Checker filters only stable `vX.Y.Z`, sorts semver, handles adopted > latest / missing state / invalid state / network / oversize / symlink fixture; sanitizes ANSI/control, caps bodies, labels untrusted.
- State schema/constant sync; installer ships script and manifest; summary key.
- Runbook covers all adoption stages, untrusted notes, dirty-tree clean install/scoped commit, authorization boundary; router route + byte budget; skill description trigger.
- Threat-model rows include LLM01/A01/human operator and script bounds.

## Task table

| # | Task | Spec req | Files | Test | Expected | Verify |
|---|---|---|---|---|---|---|
| 1 | Docs/state/threat-model/docs test | R5, R6 | `docs/design/0015-opencode-release-adoption-capability.md`, `docs/specs/2026-12-29-opencode-release-capability.md`, `docs/plans/2026-12-29-opencode-release-capability.md`, `docs/plans/2026-12-29-opencode-release-capability-progress.md`, `docs/opencode-release-state.json`, `docs/threat-model.md`, `CHANGELOG.md`, `tests/opencode/test-opencode-release-docs.mjs` | docs test asserts artifacts/headings/state/threat-model tokens/CHANGELOG | docs test passes | `node --test tests/opencode/test-opencode-release-docs.mjs` |
| 2 | Release checker + installer + tests | R1, R2, R4 | `scripts/opencode-upgrade.mjs`, `tests/scripts/test-opencode-upgrade.mjs`, `scripts/install-global.mjs`, `tests/scripts/test-install-global.mjs` | checker pure/CLI tests + state sync; installer summary.opencodeUpgrade=1 | checker + installer tests pass | `node --test tests/scripts/test-opencode-upgrade.mjs tests/scripts/test-install-global.mjs` |
| 3 | Skill/reference/router + capability test | R3 | `.opencode/skills/dependency-upgrade/SKILL.md`, `.opencode/skills/dependency-upgrade/references/opencode-release-adoption.md`, `.opencode/skills/using-sdlc-lean/SKILL.md`, `tests/opencode/test-opencode-release-capability.mjs` | trigger/reference/runbook tokens; router route; bootstrap <=5116; skill/count tests | capability + plugin/skill/coverage tests pass | `node --test tests/opencode/test-opencode-release-capability.mjs tests/opencode/test-plugin-loading.mjs tests/opencode/test-skill-contracts.mjs tests/opencode/test-eval-coverage.mjs` |
| 4 | Final full verify + evidence/progress | R6 | progress/evidence allow files | `npm run verify` exit 0; `npm run eval` dry 44 probes; evidence rows 1-4 | suite + dry eval green; evidence consistent | `npm run verify` |

Dependency order: 1 → 2 → 3 → 4.

## Per-task notes

- T1: create docs/state, append threat-model section, insert CHANGELOG bullet under Unreleased Changed, create docs test.
- T2: create script with exports `ADOPTED_RELEASE`, `STATE_SCHEMA`, `parseSemver`, `compareVersions`, `sanitizeBody`, `parseState`, `normalizeReleases`, `selectNewerReleases`, `renderReport`, `runCli`; tests hermetic (`--releases-file` fixtures in temp dir, pure tests, state sync); installer source + summary `opencodeUpgrade`.
- T3: update `dependency-upgrade` description + body section linking `references/opencode-release-adoption.md`; create runbook; add router route line; create capability test.
- T4: run all task verifies + `npm run verify` + `npm run eval`; write progress/evidence with plan_sha256 and fresh timestamps.

## Evidence schema reminder

`docs/plans/2026-12-29-opencode-release-capability-evidence.json` = `{ plan, plan_sha256, spec, tasks: [{ task, verify, exit, at }] }`; 4 rows; verify strings exactly table cells; exit 0; ISO-8601Z. Progress: `docs/plans/2026-12-29-opencode-release-capability-progress.md`.

## Rubric self-check

- [PASS] Every R maps to >=1 task; no orphan task.
- [PASS] No task edits its own grader to weaken it; tests additive; counts preserved.
- [PASS] Task table exact paths/verify/expected; dependency order stated.
- [PASS] Frontmatter draft/empty approvers/files/allow; required headings present; no new dependency/skill/command.
