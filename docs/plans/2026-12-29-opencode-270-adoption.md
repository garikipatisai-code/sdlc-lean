---
spec: docs/specs/2026-12-29-opencode-270-adoption.md
status: draft
approved_by:
approved_at:
files:
  - .opencode/agents/researcher.md
  - .opencode/agents/orchestrator.md
  - .opencode/agents/verifier.md
  - .opencode/plugins/sdlc-lean.js
  - .opencode/skills/deep-research/SKILL.md
  - .opencode/skills/deep-research/references/retrieval-quality.md
  - .opencode/skills/acquiring-capabilities/SKILL.md
  - .opencode/skills/acquiring-capabilities/references/trusted-sources.md
  - .opencode/skills/dispatching-parallel-agents/SKILL.md
  - .opencode/skills/autonomous-loop/SKILL.md
  - .opencode/skills/using-git-worktrees/SKILL.md
  - .opencode/skills/webapp-testing/SKILL.md
  - eval/lib/parse.mjs
  - eval/probes.mjs
  - tests/opencode/test-agent-permissions.mjs
  - tests/eval/test-parse.mjs
  - tests/eval/test-probes.mjs
  - tests/opencode/test-opencode-270-guidance.mjs
  - tests/opencode/test-opencode-270-docs.mjs
  - docs/design/0014-opencode-270-adoption.md
  - docs/specs/2026-12-29-opencode-270-adoption.md
  - docs/plans/2026-12-29-opencode-270-adoption.md
  - docs/threat-model.md
  - CHANGELOG.md
allow:
  - docs/plans/2026-12-29-opencode-270-adoption-progress.md
  - docs/plans/2026-12-29-opencode-270-adoption-evidence.json
---

# OpenCode 2.7.0 adoption — plan (2026-12-29)

## Goal

Adopt OpenCode 2.7.0's web-fetch/Code Mode/background-job/permission changes in sdlc-lean without new dependencies or plugin hooks: researcher fetches cited pages via Code Mode `fetch()`; orchestrator + researcher deny `opencode_api`; tool mapping/skills/probe/parser updated; guidance covers background/persistent/compaction/worktree permission changes; threat-model + changelog recorded.

```mermaid
flowchart LR
  T1[1 Docs/threat-model/changelog] --> T2[2 Core permissions + mapping]
  T2 --> T3[3 Eval parser + probe]
  T3 --> T4[4 Research/capability skills]
  T4 --> T5[5 Worker/skill guidance + test]
  T5 --> T6[6 Final verify + evidence]
```

## Architecture

- Touched: agents `researcher`/`orchestrator`/`verifier`; plugin `V1_MAPPING` text only; skills `deep-research`, `acquiring-capabilities`, `dispatching-parallel-agents`, `autonomous-loop`, `using-git-worktrees`, `webapp-testing`; eval parser/probe; structural eval/permission tests; docs/threat-model/changelog.
- Consumed read-only interfaces: OpenCode 2.7.0 `permissions` (`action`/`resource`/`effect`, last match wins; base `*: allow`), Code Mode `execute`/`fetch` (`webfetch` permission), `opencode_api` action resources `<METHOD> <pathname>`, subagent background join/persistent shells, compaction job/subagent retention, worktree/session permission checks; existing `eval/lib/parse.mjs` event walker; existing skill caps.
- Produced: researcher execute allow + `opencode_api` deny; orchestrator `opencode_api` deny; updated mapping/skill/probe wording; Code Mode URL extraction; guidance lines; docs + tests. No plugin hook logic change.

## Tech Stack

Markdown agent/skill files; zero-dep Node.js 20/22/24 plugin/eval; `node --test`; `npm run verify`; `npm run eval` (dry).

## Spec

[docs/specs/2026-12-29-opencode-270-adoption.md](../specs/2026-12-29-opencode-270-adoption.md) (R1–R7). Design: [docs/design/0014-opencode-270-adoption.md](../design/0014-opencode-270-adoption.md).

## Global Constraints

- Repo conventions per `AGENTS.md`: zero-dep plugin, no new dependency, no new skill/command/agent, no secrets.
- Spec gate: no `.sdlc/spec-gate.json` written (human `/approve` not run); plan stays draft; user chat request 2026-12-29 authorized planning + implementation.
- Test integrity: existing assertions are not weakened; only the spec-mandated researcher execute expectation changes; new tests are additive.
- Caps: autonomous-loop 158/160 lines (edit line in place), using-git-worktrees 30/30 lines (edit line in place), deep-research 105 lines, bootstrap <= 5116 B, orchestrator <= 16384 B, step budgets unchanged.
- No edits to `plugins/copilot/**`, historical specs/plans, model routing/POOL, or `docs/verify-recipe.md`.

## Lean Constraints

- Ladder rung: reuse native OpenCode 2.7.0 permission/Code Mode/background features; docs + 1 parser branch + tests only; no new helper module or abstraction.

## Review Focus

- Researcher: execute allow + `opencode_api` deny + last `*_*` deny; other 8 workers still execute deny; orchestrator `opencode_api` deny before final four nested denies; V1_MAPPING names Code Mode fetch.
- Eval: execute code URL extraction only from execute inputs, deduped, non-fetch tool URLs ignored; legacy tests unchanged.
- Guidance: background/persistent/compaction/worktree notes accurate (2.7.0 semantics) and within caps.
- Docs: threat-model table header + framework IDs + binary risk + residual owner; CHANGELOG Unreleased.

## Task table

| # | Task | Spec req | Files | Test | Expected | Verify |
|---|---|---|---|---|---|---|
| 1 | Docs/threat-model/changelog/docs test | R6, R7 | `docs/design/0014-opencode-270-adoption.md`, `docs/specs/2026-12-29-opencode-270-adoption.md`, `docs/plans/2026-12-29-opencode-270-adoption.md`, `docs/plans/2026-12-29-opencode-270-adoption-progress.md`, `docs/threat-model.md`, `CHANGELOG.md`, `tests/opencode/test-opencode-270-docs.mjs` | docs test asserts design headings, 3 artifacts, threat-model section tokens, CHANGELOG Unreleased mention | docs test passes | `node --test tests/opencode/test-opencode-270-docs.mjs` |
| 2 | Core permissions + mapping + tests | R1, R2, R3 | `.opencode/agents/researcher.md`, `.opencode/agents/orchestrator.md`, `.opencode/plugins/sdlc-lean.js`, `tests/opencode/test-agent-permissions.mjs` | researcher execute allow/opencode_api deny; orchestrator opencode_api deny; others execute deny; V1_MAPPING Code Mode fetch | permission + plugin tests pass | `node --test tests/opencode/test-agent-permissions.mjs tests/opencode/test-plugin-loading.mjs` |
| 3 | Eval parser + probe | R3, R4 | `eval/lib/parse.mjs`, `eval/probes.mjs`, `tests/eval/test-parse.mjs`, `tests/eval/test-probes.mjs` | parse execute code URLs + dedupe; probe prompt names Code Mode fetch | eval unit tests pass | `node --test tests/eval/test-parse.mjs tests/eval/test-probes.mjs` |
| 4 | Research/capability skill docs | R3 | `.opencode/skills/deep-research/SKILL.md`, `.opencode/skills/deep-research/references/retrieval-quality.md`, `.opencode/skills/acquiring-capabilities/SKILL.md`, `.opencode/skills/acquiring-capabilities/references/trusted-sources.md` | skills name Code Mode fetch; caps hold | skill contract + brain cap tests pass | `node --test tests/opencode/test-skill-contracts.mjs tests/opencode/test-brain-skills.mjs` |
| 5 | Worker/skill guidance + test | R5 | `.opencode/agents/verifier.md`, `.opencode/skills/dispatching-parallel-agents/SKILL.md`, `.opencode/skills/autonomous-loop/SKILL.md`, `.opencode/skills/using-git-worktrees/SKILL.md`, `.opencode/skills/webapp-testing/SKILL.md`, `tests/opencode/test-opencode-270-guidance.mjs` | guidance tests pass; caps hold (autonomous-loop 158 lines, using-git-worktrees 30 lines) | guidance + execution skill tests pass | `node --test tests/opencode/test-opencode-270-guidance.mjs tests/opencode/test-execution-skills.mjs` |
| 6 | Final full verify + evidence/progress | R7 | progress/evidence allow files | `npm run verify` exit 0; `npm run eval` dry lists 44 probes; evidence rows 1-6 | full suite + dry eval green; evidence consistent | `npm run verify` |

Dependency order: 1 → 2 → 3 → 4 → 5 → 6 (T6 re-runs T1-T5 verify commands for evidence rows).

## Per-task notes

- T1: create the three docs + progress skeleton + docs test; append threat-model section; insert CHANGELOG bullet.
- T2: researcher permissions `execute allow` + `opencode_api "*" deny` + last `*_*` deny + body line; orchestrator `opencode_api "*" deny` inserted before the final four nested denies + policy note; plugin `V1_MAPPING` fetch line + comment; update `test-agent-permissions` leaves/researcher/orchestrator/V1_MAPPING assertions.
- T3: parse `execute` input `code`/`script` http(s) URLs (dedupe with `webfetch`/`fetch` tool urls), update comment; probe prompt "Code Mode fetch() inside execute"; add execute tests and prompt test.
- T4: replace `webfetch` tool mentions with Code Mode `fetch()` (V1 fallback parenthetical where useful); keep caps and required strings.
- T5: insert verifier background/persistent paragraph; add bullets to dispatching-parallel-agents, webapp-testing; edit autonomous-loop line in place (no new lines); append worktree note to existing using-git-worktrees rule line; add guidance test.
- T6: run T1-T5 verify commands + `npm run verify` + `npm run eval` (dry), write progress + evidence JSON with plan_sha256, exact verify cells, exit 0, UTC timestamps.

## Evidence schema reminder

`docs/plans/2026-12-29-opencode-270-adoption-evidence.json` = `{ plan, plan_sha256, spec, tasks: [{ task, verify, exit, at }] }`; one row per task (6 rows), `verify` exactly the table Verify cell, `exit` 0, `at` ISO-8601Z. Progress ledger: `docs/plans/2026-12-29-opencode-270-adoption-progress.md`.

## Rubric self-check

- [PASS] Every R maps to >=1 task: R1→T2, R2→T2, R3→T3/T4/T2, R4→T3, R5→T5, R6→T1, R7→T6/T1.
- [PASS] Every task names a spec req; no orphan task.
- [PASS] No task edits its own grader to weaken it: researcher expectation change + new assertions are spec-mandated; existing assertions kept.
- [PASS] Task shape: multi-file interdependent → explicit order 1→2→3→4→5→6.
- [PASS] Task table: exact paths, external Verify commands, observable Expected, one verifiable outcome per task.
- [PASS] Header/gate: frontmatter spec/status draft/empty approvers/files/allow; Goal/Architecture/Tech Stack/Spec/Global/Lean/Review Focus present.
- [PASS] No secrets, no new dependency, no plugin hook change, no Copilot mirror edit.
