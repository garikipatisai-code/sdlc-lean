# Orchestrator Narrow Shell — Progress

- Spec: `docs/specs/2026-12-20-orchestrator-narrow-shell.md`
- Plan: `docs/plans/2026-12-20-orchestrator-narrow-shell.md`

## Task 1 — Orchestrator narrow shell allowlist (TDD)

- Status: done
- Files touched: `.opencode/agents/orchestrator.md`, `tests/opencode/test-agent-permissions.mjs`, `docs/plans/2026-12-20-orchestrator-narrow-shell-progress.md`, `docs/plans/2026-12-20-orchestrator-narrow-shell-evidence.json`
- Notes: Added 2 additive tests (exact ordered shell allowlist 13 allows + 9 deny overrides; verify-recipe commands are exact shell allow resources). Inserted 13 shell allow rules + 9 deny overrides after broad shell `*` deny in orchestrator frontmatter; kept edit deny, task deny+allowlist, and body unchanged.

### RED
- Command: `node --test tests/opencode/test-agent-permissions.mjs`
- Result: exit 1 (12 tests, 10 pass, 2 fail)
- Failures:
  - `orchestrator.md: exact ordered shell allowlist (13 allows + 9 deny overrides)` — actual `[shell * deny]` vs expected 23-rule ordered list
  - `verify-recipe commands are exact shell allow resources` — `npm run verify` not an exact shell allow resource

### GREEN
- Command: `node --test tests/opencode/test-agent-permissions.mjs`
- Result: exit 0 (12 tests, 12 pass, 0 fail)

### Model/account
- Model: `opencode-go/iceman-contributor-free`
- Account: `opencode-go` (cost 0/0)
- No secrets.

## Task 2 — rea_* deny all agents; orchestrator denies execute-nested command surfaces (TDD)

- Status: done
- Files touched: `.opencode/agents/orchestrator.md`, `.opencode/agents/explorer.md`, `.opencode/agents/implementer.md`, `.opencode/agents/test-writer.md`, `.opencode/agents/debugger.md`, `.opencode/agents/researcher.md`, `.opencode/agents/planner.md`, `.opencode/agents/code-reviewer.md`, `.opencode/agents/security-reviewer.md`, `tests/opencode/test-agent-permissions.mjs`, `docs/plans/2026-12-20-orchestrator-narrow-shell-progress.md`, `docs/plans/2026-12-20-orchestrator-narrow-shell-evidence.json`
- Notes: Extended explorer + test-writer expected permission arrays with `rea_*` deny last; added test asserting all 9 agents deny `rea_*` (workers last rule) and orchestrator final 4 rules are `rea_*`, `bash_*`, `tui_*`, `playwright_*` denies in order. Appended matching frontmatter rules to all 9 agents; no existing rules/body reordered.

### RED
- Command: `node --test tests/opencode/test-agent-permissions.mjs tests/opencode/test-brain-judge-guarantees.mjs`
- Result: exit 1 (non-zero). 3 failures:
  - `explorer.md: V2 read-only reconnaissance...` — expected array missing `rea_*` deny (actual 3 rules vs expected 4)
  - `all sdlc-lean agents deny rea_* MCP tools; orchestrator denies execute-nested command surfaces` — `orchestrator.md: permissions must include rea_* "*" deny` (assertion actual false expected true)
  - `test-writer.md: V2 test-only edit scope` — expected array missing `rea_*` deny (actual 4 rules vs expected 5)

### GREEN
- Command: `node --test tests/opencode/test-agent-permissions.mjs tests/opencode/test-brain-judge-guarantees.mjs`
- Result: exit 0 (39 tests, 39 pass, 0 fail, 0 skipped)

### Model/account
- Model: `opencode-go/iceman-contributor-free`
- Account: `opencode-go` (cost 0/0)
- No secrets.

## Task 3 - Add terminal command policy + delegation/routing note
- Status: done
- Files touched: `.opencode/agents/orchestrator.md`, `tests/opencode/test-agent-permissions.mjs`, `docs/plans/2026-12-20-orchestrator-narrow-shell-progress.md`, `docs/plans/2026-12-20-orchestrator-narrow-shell-evidence.json`
- Notes: Added RED test asserting `## Terminal command policy` heading + stable tokens + 13 exact allowed command strings. Appended exact Terminal command policy section at EOF of orchestrator.md (add-only; no existing lines changed). No secrets.

### RED
- Command: `node --test tests/opencode/test-agent-permissions.mjs tests/opencode/test-brain-judge-guarantees.mjs tests/opencode/test-model-routing.mjs tests/opencode/test-tiered-reasoning.mjs tests/opencode/test-large-file-stall.mjs tests/opencode/test-trust-skills.mjs`
- Result: exit 1 (1 fail, 73 pass, 0 skipped). Failure: `orchestrator.md: terminal command policy names allowed commands and observed-command routes` — `orchestrator.md: missing Terminal command policy heading` (expected true, actual false).

### GREEN
- Command: `node --test tests/opencode/test-agent-permissions.mjs tests/opencode/test-brain-judge-guarantees.mjs tests/opencode/test-model-routing.mjs tests/opencode/test-tiered-reasoning.mjs tests/opencode/test-large-file-stall.mjs tests/opencode/test-trust-skills.mjs`
- Result: exit 0 (74 tests, 74 pass, 0 fail, 0 skipped)

### Model/account
- Model: `opencode-go/iceman-contributor-free`
- Account: `opencode-go` (cost 0/0)
- No secrets.

### Task 2 follow-up (formatting only)
- `planner.md` compacted 25 -> 22 lines (removed V1 fallback comment + blank line; merged final two body lines) to satisfy `test-brain-skills.mjs` planner cap; preserved `UNPINNED` marker, `rea_*` deny last, required body tokens (`task shape`, `external`, `Test integrity`), no `model:` line.
- Verify: `node --test tests/opencode/test-brain-skills.mjs` -> exit 0 (19 pass, 0 fail). `wc -l .opencode/agents/planner.md` = 22.
- Fresh Task 2 verify: `node --test tests/opencode/test-agent-permissions.mjs tests/opencode/test-brain-judge-guarantees.mjs` -> exit 0 (41 pass, 0 fail).

## Task 4 — Full verification + evidence close-out
- Status: done
- Files touched: `.opencode/agents/planner.md` (formatting compact), `docs/plans/2026-12-20-orchestrator-narrow-shell-progress.md`, `docs/plans/2026-12-20-orchestrator-narrow-shell-evidence.json`
- Notes: Threat-model test added earlier (out of scope this step; not edited). No other files touched.

### Verification
- `node --test tests/opencode/test-brain-skills.mjs` -> exit 0 (19 pass, 0 fail)
- `node --test tests/opencode/test-agent-permissions.mjs tests/opencode/test-brain-judge-guarantees.mjs` -> exit 0 (41 pass, 0 fail)
- `npm run verify` -> exit 0 (lint 0 failures; tests 957 pass, 0 fail, 0 skip; tail: `duration_ms 4461.221262`)
- `npm run eval` (dry) -> exit 0; plan listed 44 probes (advisory) + "zero spend" / `run for real with: node eval/run.mjs --run --max-probes 44`
- `node scripts/spec-check.mjs verify --require-active` -> exit 0 (`spec gate OK: docs/plans/2026-12-20-orchestrator-narrow-shell.md -> docs/specs/2026-12-20-orchestrator-narrow-shell.md (plan b92cf2a47b6e, spec 25610c7186b0)`)
- `node -e "JSON.parse(require('fs').readFileSync('docs/plans/2026-12-20-orchestrator-narrow-shell-evidence.json','utf8')); console.log('EVIDENCE_JSON_OK')"` -> exit 0 (`EVIDENCE_JSON_OK`)

### Model/account
- Model: `opencode-go/iceman-contributor-free`
- Account: `opencode-go` (cost 0/0)
- No secrets.

## Critic gate findings — deviation (2026-12-21)

- Status: implementation paused; gate close + re-approval requested for the fixes below (no spec/plan edits made while gate active).
- code-reviewer verdict: ACCEPT with 3 advisory findings:
  1. tests/opencode/test-agent-permissions.mjs:167-176 post-allow deny index check is vacuous (exact deepEqual still pins order) — fix to compute all non-broad deny indexes.
  2. explorer/test-writer failure messages/titles omit the appended `rea_*` deny — update messages/title.
  3. Task 4 progress note attribution for the threat-model test — corrected here: the assertion was added during Task 4 before the planner-cap stop; Task 4 evidence row was finalized after the planner fix.
- security-reviewer verdict: DEFECTS (2 blocking, 3 advisory):
  1. BLOCKING: wildcard allow `node --test tests/*` is shell-expansion bypassable (`tests/[.][.]/scripts/install-global.mjs`, brace/`?`/`${IFS}` forms) despite literal deny overrides — remove the wildcard allow; focused test runs delegate to workers; full suite stays `npm test`/`npm run verify`.
  2. BLOCKING: `bash_*`/`tui_*`/`playwright_*` denies exist only on orchestrator; all 8 workers can invoke execute-nested runners (planner line cap 22 prevents 4 block-style rules; proposed planner compact `*_*` deny or equivalent reviewed fix) — deny nested-surface denies on all workers, update 9-agent tests/matrix/threat model.
  3. advisory: exact `git status`/`git diff` can spawn repo-configured helpers (`core.fsmonitor`, `diff.external`/textconv) — document accepted residual with probe or disable helpers.
  4. advisory: stale V1 "fail-closed" comments remain in agent files while V1 claims are removed — replace/remove comments.
  5. advisory: verification coverage is token/string-based and matrix omits expansion/worker nested cases — scope assertions, add matrix rows, record live results.
- Planned remediation: after human runs `node scripts/spec-check.mjs close` and re-approves a revised spec/plan: remove `node --test tests/*` allow (12 exact allows + 7 metachar deny overrides = 20 shell rules), add nested-surface denies to all 8 workers (planner compact rule within 22-line cap), fix test advisories, update threat model/acceptance matrix/stale V1 comments, rerun all verifies + critic gate.
- No secrets.

## Revision round 2 — gate closed for critic fixes (2026-12-21)

- Gate closed by human; spec/threat-model/plan revised: remove node --test wildcard allow (12 exact allows, 7 metachar deny overrides = 20 shell rules); deny nested command surfaces across all 9 agents (8 explicit four denies, planner compact *_* deny within 22-line cap); fix critic advisories (order check, test messages, scoped assertions, stale V1 comments, git-helper residual). Re-approval pending.

## Round 2 — Task 1

- Status: done
- Files touched: `.opencode/agents/orchestrator.md`, `tests/opencode/test-agent-permissions.mjs`, `docs/plans/2026-12-20-orchestrator-narrow-shell-progress.md`, `docs/plans/2026-12-20-orchestrator-narrow-shell-evidence.json`
- Notes: Removed `node --test tests/*` allow and `node --test * *` / `node --test *..*` deny overrides from orchestrator frontmatter (12 exact allows + 7 metachar deny overrides remain). Replaced Terminal command policy section with round-2 text (no wildcard allow; focused tests routed to workers). Updated tests: ordered shell allowlist renamed/rewritten to 20-rule exact order with non-vacuous order check (allowIndexes.length 12, denyIndexes.length 7, last allow < first deny) and no wildcard-allow assertion; policy test scoped to `## Terminal command policy` section and asserts `node --test tests/*` absent. No secrets.

### RED
- Command: `node --test tests/opencode/test-agent-permissions.mjs`
- Result: exit 1 (2 fail, 13 pass)
- Failures:
  - `orchestrator.md: exact ordered shell allowlist (12 allows + 7 deny overrides)` — actual still had `node --test tests/*` allow and `node --test * *` / `node --test *..*` denies (23 rules) vs expected 20-rule list
  - `orchestrator.md: terminal command policy names allowed commands and observed-command routes` — `terminal command policy must not include node --test tests/*`

### GREEN
- Command: `node --test tests/opencode/test-agent-permissions.mjs`
- Result: exit 0 (15 tests, 15 pass, 0 fail)

### Model/account
- Model: `opencode-go/iceman-contributor-free`
- Account: `opencode-go` (cost 0/0)
- No secrets.

## Round 2 — Task 2

- Status: done
- Files touched: `.opencode/agents/orchestrator.md`, `.opencode/agents/explorer.md`, `.opencode/agents/implementer.md`, `.opencode/agents/test-writer.md`, `.opencode/agents/debugger.md`, `.opencode/agents/researcher.md`, `.opencode/agents/planner.md`, `.opencode/agents/code-reviewer.md`, `.opencode/agents/security-reviewer.md`, `tests/opencode/test-agent-permissions.mjs`, `docs/plans/2026-12-20-orchestrator-narrow-shell-progress.md`, `docs/plans/2026-12-20-orchestrator-narrow-shell-evidence.json`
- Notes: RED updated tests (explorer/test-writer expected arrays +4 nested denies; 9-agent test asserts final 4 `rea_*`,`bash_*`,`tui_*`,`playwright_*` for 8 agents, planner last `*_*` and no `rea_*`, and no stale V1 comment strings across 9 agents). GREEN: replaced stale V1 comment in orchestrator + 7 workers; appended `bash_*`,`tui_*`,`playwright_*` denies after `rea_*` in 7 workers; swapped planner `rea_*` -> `*_*` (22 lines preserved). No secrets.

### RED
- Command: `node --test tests/opencode/test-agent-permissions.mjs tests/opencode/test-brain-judge-guarantees.mjs`
- Result: exit 1 (PIPE_EXIT:1). Failing tests observed: `explorer.md: V2 read-only reconnaissance...` (missing bash_*/tui_*/playwright_* denies), `all sdlc-lean agents deny rea_* MCP tools; orchestrator denies execute-nested command surfaces` (nested denies/stale V1 comment/planner *_* assertions not satisfied), `test-writer.md: V2 test-only edit scope` (missing bash_*/tui_*/playwright_* denies).

### GREEN
- Command: `node --test tests/opencode/test-agent-permissions.mjs tests/opencode/test-brain-judge-guarantees.mjs`
- Result: exit 0 (41 tests, 41 pass, 0 fail)

### Planner line count
- Command: `wc -l .opencode/agents/planner.md`
- Result: `22 .opencode/agents/planner.md`

### Model/account
- Model: `opencode-go/iceman-contributor-free`
- Account: `opencode-go` (cost 0/0)
- No secrets.

## Round 2 — Task 3

- Status: done
- Files touched: `tests/opencode/test-agent-permissions.mjs`, `docs/plans/2026-12-20-orchestrator-narrow-shell-progress.md`, `docs/plans/2026-12-20-orchestrator-narrow-shell-evidence.json`
- Notes: Scoped threat-model test to `## 2026-12-20 — orchestrator narrow shell allowlist` section slice and asserted `LLM01`, `capture_process_scenario`, and `*_*` present in that section. No secrets.

### Verification
- `node --test tests/opencode/test-agent-permissions.mjs` -> exit 0 (15 tests, 15 pass, 0 fail)
- `npm run verify` -> exit 0 (lint 0 failures; tests 957 pass, 0 fail, 0 skip; duration_ms 4165.390069)
- `npm run eval` (dry) -> exit 0 (44 probes listed, zero spend)
- `node scripts/spec-check.mjs verify --require-active` -> exit 0 (`spec gate OK: docs/plans/2026-12-20-orchestrator-narrow-shell.md -> docs/specs/2026-12-20-orchestrator-narrow-shell.md (plan 344e8a9a2ea9, spec af457c4e30e7)`)
- `node -e "JSON.parse(require('fs').readFileSync('docs/plans/2026-12-20-orchestrator-narrow-shell-evidence.json','utf8')); console.log('EVIDENCE_JSON_OK')"` -> exit 0 (`EVIDENCE_JSON_OK`)

### Model/account
- Model: `opencode-go/iceman-contributor-free`
- Account: `opencode-go` (cost 0/0)
- No secrets.

## Round 2 critic gate — verdicts and dispositions (2026-12-21)

- code-reviewer: ACCEPT. Advisories dispositioned: (1) test-writer test title omits nested denies — accepted nit, deferred to follow-up (assertions/messages cover); (2) 9-agent test title says orchestrator-only — accepted nit, deferred; (3) plan line 57 says re-approval pending while frontmatter/gate are approved — plan immutable under active gate, frontmatter/gate authoritative; (4) pre-existing V1 parity comment in test-writer.md — accepted/deferred as advisory (see security #1).
- security-reviewer: ACCEPT. Advisories dispositioned: (1) stale `# V1 parity: ... enforces tests/** outside V1` comment in test-writer.md contradicts non-coverage wording and D-015 unwired seam — accepted as documentation nit, deferred to follow-up (no V2 bypass; V1 residual already accepted); (2) test titles understate nested-deny coverage — accepted nit, deferred.
- No blocking findings; no code/test edits after critic verdicts; evidence rows 1-3 remain fresh (npm run verify 957/957, eval dry 44 probes, spec-check verify OK).
- Residuals remain as recorded in docs/threat-model.md:191; close requested.
