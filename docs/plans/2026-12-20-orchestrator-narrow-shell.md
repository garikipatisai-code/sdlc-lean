---
spec: docs/specs/2026-12-20-orchestrator-narrow-shell.md
status: approved
approved_by: appusai
approved_at: 2026-12-21T01:22:11.360Z
files:
  - .opencode/agents/orchestrator.md
  - .opencode/agents/explorer.md
  - .opencode/agents/implementer.md
  - .opencode/agents/test-writer.md
  - .opencode/agents/debugger.md
  - .opencode/agents/researcher.md
  - .opencode/agents/planner.md
  - .opencode/agents/code-reviewer.md
  - .opencode/agents/security-reviewer.md
  - tests/opencode/test-agent-permissions.mjs
allow:
  - docs/plans/2026-12-20-orchestrator-narrow-shell-progress.md
  - docs/plans/2026-12-20-orchestrator-narrow-shell-evidence.json
---

# Orchestrator narrow shell allowlist — plan round 2 (2026-12-21)

## Goal

Correct the critic-gate defects on top of the prior implementation: remove the `node --test tests/*` wildcard shell allow and its two test-specific deny overrides (final orchestrator shell rules = 1 broad deny + 12 exact allows + 7 metachar deny overrides = 20; no shell wildcard allow); update the terminal command policy to route focused tests to workers; deny execute-nested command surfaces across all 9 agents (orchestrator + 7 workers final four `rea_*`, `bash_*`, `tui_*`, `playwright_*`; planner compact `*_*` deny within its 22-line cap); replace stale V1 fail-closed comments; fix code-reviewer test advisories and section-scope assertions; then full verify and fresh evidence. No plugin code, no new dependency.

```mermaid
flowchart LR
  S[Round-2 spec 2026-12-21] --> T1[1 Orchestrator 12-allow shell rules + policy + tests]
  T1 --> T2[2 All-worker nested denies + planner *_* + V1 comments + tests]
  T2 --> T3[3 Scoped assertions + full verify + evidence]
  T3 --> H[Human post-landing host acceptance matrix]
```

## Architecture

- Touched: `.opencode/agents/orchestrator.md` (frontmatter shell rules + policy section), the eight worker frontmatters (nested denies; planner `*_*`), stale V1 comments in 8 agent files (planner already has none), `tests/opencode/test-agent-permissions.mjs` (updated expectations/messages/scoped assertions), progress/evidence allow files.
- Consumed read-only interfaces: V2 ordered `permissions` list (`action`/`resource`/`effect`; last match wins; exact resource matching), `docs/verify-recipe.md` first `sh` block, `docs/threat-model.md` section, `package.json` scripts.
- Produced: 20-rule ordered shell block; 8 agents final four nested denies; planner `*_*` deny; updated policy; updated structural tests; fresh evidence. No plugin/API/command/skill change.

## Tech Stack

Markdown agent files with YAML-subset frontmatter parsed by line regex; Node.js 20/22/24; `node --test`; `node scripts/validate-skills.mjs`; npm scripts (`npm run verify`, `npm run lint`, `npm test`, `npm run eval`).

## Spec

[docs/specs/2026-12-20-orchestrator-narrow-shell.md](../specs/2026-12-20-orchestrator-narrow-shell.md) (R1-R6; threat-model section already revised at `docs/threat-model.md:160-193`, not edited during implementation).

## Global Constraints

- Repo conventions per `AGENTS.md`: zero-dep plugin untouched, no new dependency, no plugin changes, no new agent/command/skill, no secrets.
- Spec gate: edit only `files:` scope; plan/spec immutable while gate active; progress/evidence are the only always-writable control state.
- Test integrity: never weaken, skip, delete, or rewrite an existing assertion; explorer/test-writer expected arrays are extended to the new four denies; new tests are additive.
- V2-only change; no V1 safety claim; no automated host-matcher claim; no `install:global`, switch, approve/close, or live eval runs in this plan.
- Do not edit `docs/threat-model.md`, `docs/verify-recipe.md`, `.opencode/commands/reverse-engineer.md`, or the plugin during implementation.
- Human re-approval is pending for round 2; `status: draft` with empty `approved_by`/`approved_at`.

## Lean Constraints

- Ladder rung: configuration + structural test correction. Reuse existing parser/tests/npm scripts; no new helper module, no new test file, no abstraction.
- Every rule maps to spec R1-R6; no shell wildcard allow; no speculative rules.

## Review Focus

- Orchestrator shell rules: broad deny first, 12 exact allows (no resource containing `*`), 7 metachar deny overrides last; total 20; edit deny/task allowlist unchanged.
- Nested denies: orchestrator + 7 workers end with four denies `rea_*`, `bash_*`, `tui_*`, `playwright_*`; planner ends with `*_*` deny and stays ≤22 lines; stale V1 fail-closed comments replaced.
- Policy section: 12 allowed commands; focused `node --test tests/...` routed to workers; no wildcard/expansion claims; routes retained; section-scoped test.
- Tests: non-vacuous order check; messages/titles mention nested denies; explorer/test-writer arrays extended; threat-model assertion section-scoped; no existing assertion weakened.

## Task table

| # | Task | Spec req | Files | Test | Expected | Verify |
|---|---|---|---|---|---|---|
| 1 | Orchestrator shell allowlist correction (remove `node --test tests/*` + 2 test deny rules; 20 rules) + policy update + tests | R1, R2, R4 | `.opencode/agents/orchestrator.md`, `tests/opencode/test-agent-permissions.mjs` | updated ordered shell-rules test (1 deny + 12 allows + 7 denies = 20; no allow contains `*`; fixed non-vacuous order check) + recipe-drift test + section-scoped policy test (12 allowed commands, focused-test route token) | shell rules match 20-rule spec order; policy section lists 12 commands and routes focused tests to workers; no wildcard allow; edit deny/task allowlist unchanged | `node --test tests/opencode/test-agent-permissions.mjs` |
| 2 | All-worker nested denies (`rea_*`/`bash_*`/`tui_*`/`playwright_*`) + planner `*_*` + stale V1 comments + tests | R3, R6 | `.opencode/agents/orchestrator.md`, `.opencode/agents/{explorer,implementer,test-writer,debugger,researcher,planner,code-reviewer,security-reviewer}.md`, `tests/opencode/test-agent-permissions.mjs` | 8 agents final four denies in order; planner last `*_*` deny (≤22 lines); explorer/test-writer expected arrays extended to four denies; updated titles/messages; stale V1 comment replacement verified | all 9 agents deny nested command surfaces; planner cap passes; no existing assertion weakened; reverse-engineering route unaffected | `node --test tests/opencode/test-agent-permissions.mjs tests/opencode/test-brain-judge-guarantees.mjs` |
| 3 | Scoped threat-model assertion + final full verify + fresh evidence | R5 | `tests/opencode/test-agent-permissions.mjs`, progress/evidence allow files | threat-model assertion scoped to its section (heading + `LLM01` + `capture_process_scenario` + `*_*`); full suite via `npm run verify` | section-scoped assertions pass; lint 0 failures and all tests pass; evidence rows 1-3 exit 0; manual host acceptance matrix deferred to post-landing human step | `npm run verify` |

Dependency order: 1 → 2 → 3 (sequential; tasks 1-2 share orchestrator.md and test-agent-permissions.mjs; task 2 also touches the 8 worker files; task 3 touches test file + allow files).

## Per-task notes

### Task 1 — Orchestrator shell allowlist correction + policy

- In `.opencode/agents/orchestrator.md` frontmatter: remove the `node --test tests/*` allow block and the two deny blocks `node --test * *` and `node --test *..*`; keep broad `shell "*"` deny first, then the 12 exact allows in spec order (`npm run verify`, `npm run lint`, `npm test`, `npm run eval`, `node scripts/validate-skills.mjs`, `node scripts/spec-check.mjs verify --require-active`, `node scripts/spec-check.mjs status`, `git status`, `git status --short`, `git diff`, `git rev-parse HEAD`, `git log --oneline -5`), then the 7 deny overrides (`*>*`, `*<*`, `*;*`, `*&*`, `*|*`, backtick, `*$(*`). Keep edit deny, task deny+allows, and final four action denies unchanged.
- Policy section: update allowed command list to the 12 (remove `node --test tests/*`); update the "No pipes..." bullet to remove `node --test` mention and state no shell wildcard/expansion/glob/brace forms; add a route bullet `- focused tests (node --test tests/...) → dispatch implementer/debugger/test-writer with a thick brief; full suite via npm test/npm run verify.` Keep other routes/tokens (`spec-check close`, `switch:muscle`, `read/glob/grep`, `MCP`, `delegation`, etc.) and add token `node --test tests/`.
- Tests: update expected shell array to 20 rules; fix order check to compute all non-broad deny indexes and assert last allow < first deny; assert allow resources containing `*` is empty (`[]`); recipe-drift unchanged; policy test scoped to `## Terminal command policy` section, asserts tokens incl `node --test tests/` and all 12 allowed commands, asserts section does not contain `node --test tests/*`.
- RED then GREEN; Verify `node --test tests/opencode/test-agent-permissions.mjs`. Update progress/evidence (new plan_sha256 after approval; task 1 row).

### Task 2 — All-worker nested denies + planner `*_*` + stale V1 comments

- Orchestrator + 7 workers (`explorer`, `implementer`, `test-writer`, `debugger`, `researcher`, `code-reviewer`, `security-reviewer`): ensure final four permission rules are `rea_*`, `bash_*`, `tui_*`, `playwright_*` (resource `"*"`, effect deny) in that order. Orchestrator already has them; append `bash_*`, `tui_*`, `playwright_*` after existing `rea_*` in each of the 7 workers.
- `planner.md`: replace the `rea_*` action string with `*_*` (keep 3-line block, resource `"*"`, effect deny last); file must stay 22 lines (cap).
- Replace stale V1 comment line `# V1 fallback header: V1 hosts ignore V2 permissions – treat as edit deny/bash deny/task deny (fail-closed).` in orchestrator + 7 workers with `# V1: V2 permissions are ignored; V1 behavior is not covered or claimed safe by this change.` (planner has no V1 comment; keep its UNPINNED comment).
- Tests: update explorer/test-writer expected arrays to append four denies (`rea_*`, `bash_*`, `tui_*`, `playwright_*`); update titles/messages to mention nested denies; update 9-agent test: for 8 agents (`orchestrator` + 7 workers) assert final four rules equal the four denies in order; for planner assert last rule `{ action:'*_*', resource:'*', effect:'deny' }`; assert planner file line count ≤22 (or rely on test-brain-skills) and V1 fail-closed string absent.
- RED then GREEN; Verify `node --test tests/opencode/test-agent-permissions.mjs tests/opencode/test-brain-judge-guarantees.mjs`. Update progress/evidence task 2 row.

### Task 3 — Scoped threat-model assertion + full verify

- Update threat-model test to scope to the `## 2026-12-20 — orchestrator narrow shell allowlist` section slice; assert `LLM01`, `capture_process_scenario`, and `*_*` present in that section. Do not edit threat-model.
- Run `npm run verify` (expected exit 0, lint 0 failures, all tests pass), `npm run eval` (dry, 44 probes, zero spend), `node scripts/spec-check.mjs verify --require-active` (exit 0), JSON parse check (exit 0).
- Update progress/evidence task 3 row with verify `npm run verify`; manual host acceptance matrix (spec lines after Trace) remains post-landing human step after `npm run install:global` (includes worker nested checks and expansion cases); do not run install:global.

## Evidence schema reminder

`docs/plans/2026-12-20-orchestrator-narrow-shell-evidence.json` = `{ plan, plan_sha256, spec, tasks: [{ task, verify, exit, at }] }`; one row per task (3 rows), verify exactly the table cells, exit 0, at ISO-8601Z. Replace the prior round's evidence rows with round-2 rows keyed to the new plan_sha256. Progress ledger: `docs/plans/2026-12-20-orchestrator-narrow-shell-progress.md`.

## Rubric self-check

- [PASS] Every AC maps to >=1 task: R1→T1, R2→T1, R3→T2, R4→T1, R5→T3, R6→T2/T1.
- [PASS] Every task names a spec req; no orphan task.
- [PASS] No task edits its own grader to weaken it: test-agent-permissions additions/expectation updates are spec-mandated; existing assertions not weakened.
- [PASS] Task shape: multi-file interdependent → explicit order 1→2→3 plus impact notes.
- [PASS] Task table: exact paths, external Verify commands, observable Expected, one verifiable outcome per task.
- [PASS] Header/gate: frontmatter has spec/status/files; approved_by/approved_at empty; allow has ledger + evidence; Goal, Architecture, Tech Stack, Spec, Global/Lean Constraints, Review Focus present; plan/spec immutable while gate active.
- [PASS] No secrets, no new dependency, no plugin change, no threat-model edit.
