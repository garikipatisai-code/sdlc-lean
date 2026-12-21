# Orchestrator narrow shell allowlist — design

**Date**: 2026-12-20 (revised 2026-12-21 after observed session evidence; revised round 2 after critic gate)
**Status**: revised draft round 2 (human re-approval pending; brainstorming HARD GATE)
**Residual acceptance**: prior draft accepted 2026-12-20; round-2 residuals await human re-approval (owner: human operator / repo owner).

## Goal

Restore efficient, safe terminal-command access for the orchestrator on OpenCode V2 without granting general shell or edit authority. The orchestrator gets a narrow, ordered shell allowlist of 12 exact read-only and verification commands with no shell wildcard allow, while the broad shell deny, edit deny, and task allowlist stay in place. All nine sdlc-lean agents deny execute-nested command surfaces: the orchestrator and seven workers end with four explicit denies (`rea_*`, `bash_*`, `tui_*`, `playwright_*`), and `planner` uses one compact `*_*` action deny to stay within its 22-line content cap. Reverse-engineering keeps its own route: `/reverse-engineer` runs the built-in `plan` agent (`.opencode/commands/reverse-engineer.md:3`). Honest boundary: delegated workers keep their existing permissions (`implementer`/`debugger` already have shell allow), so this allowlist is direct-call least privilege, not a boundary against delegation, and it is not a claim to cover every historical shell attempt.

## Non-goals

- No plugin code change, no new agent/command/skill, no new dependency.
- No change to orchestrator `edit` deny, `task` allowlist, or ledger/evidence write ownership (separate adjacent gap).
- No V1 parity and no V1 safety claim: V1 ignores V2 `permissions`; this change is V2-only and does not make V1 safe or enforce V1 deny/allow (operators must not rely on it on V1; stale V1 fail-closed comments are removed/replaced).
- No full shell allow and no shell wildcard allow of any kind (including focused `node --test tests/...`); focused test runs delegate to `implementer`/`debugger`/`test-writer`; full suite stays exact `npm test`/`npm run verify`. No direct network utility (`curl`, `wget`, `gh`, etc.) allowlisted; no `npm run switch:muscle`, `install:global`, `spec-check approve|close`, `eval --run`, package install, or arbitrary node/script arguments.
- Observed commands that stay denied with explicit routes: model ops (`npm run switch:muscle`, `opencode models/run`, `timeout ... opencode run`) → human/model-routing approval; gate lifecycle (`node scripts/spec-check.mjs close`) → human or auto gate closer; arbitrary code (`node --input-type=module -e`, `node -e`, `bash -lc`, `python3`) and focused tests (`node --test tests/...`) → `debugger`/`implementer`/`test-writer`; network/mutating (`gh *`, `curl`) → human or delegated worker with approval; file inspection (`ls`, `grep`, `cat`, `wc`) → read/glob/grep tools or `explorer`; timestamps/hashes (`date`, `sha256sum`) → workers write evidence, spec-check owns hashes.
- No provider, model-routing, spend, approval, or spec-gate contract change.
- No env scrubbing or secret redaction added: allowlisted npm/node commands inherit host env, home, filesystem, and network authority (accepted residual).
- No git helper disabling flags added: repo-configured helpers (`core.fsmonitor`, `diff.external`, textconv) remain accepted residual for exact git commands.
- No generic MCP wildcard claim: other operator-configured MCP servers remain allowed unless the operator adds `<server>_*` denies for code-capable servers.
- No GitHub merge/PR or global-install run in this plan; `npm run install:global` stays a human follow-up after landing.

## Alternatives

| Option | Why rejected |
|---|---|
| Do nothing (keep `shell "*"` deny) | Keeps the contradiction with `subagent-driven-development` / `verification-before-completion`; leaves the orchestrator hunting for a command surrogate and paying discovery tokens every run. |
| Full shell allow for orchestrator | Grants host-user command authority beyond the need; shell can write files, bypassing the edit-deny boundary and the documented D-013 bash-write residual; needlessly broad. |
| Enforce MUSCLE-only command delegation (keep shell deny, dispatch workers for every command) | Contradicts the orchestrator's own re-run-Verify duty; no generic exec worker exists (explorer/test-writer shell `ask`, implementer/debugger allow but have narrow roles); every check pays thick-brief dispatch cost and weakens independent evidence. |
| Add a dedicated exec/runner subagent | New agent, docs, tests, and maintenance; extra hop and output summarization; duplicates native host permission capability. |
| **12 exact V2 shell allows (no shell wildcard) + nested command-surface denies across all 9 agents + policy wording (chosen)** | Uses the host's native ordered permission engine (last match wins, exact whole-command matching, MCP actions `<server>_<tool>`), zero plugin code; no wildcard allow means no shell-expansion bypass; keeps edit deny; matches skills and observed needs. |

Evidence (fetched/read 2026-12-20; session DB queried 2026-12-21; critic gate 2026-12-21):
- OpenCode V2 permissions docs `https://opencode.ai/docs/permissions`: resource patterns use whole-value `*`/`?` wildcards; the last matching rule wins; scanner checks every extracted subcommand and `cd` target; MCP tools use action `<server>_<tool>` and action wildcards are supported. Exact resources match the whole command; any shell expansion/glob/brace/`${IFS}` form does not match an exact allow and falls to the broad deny.
- `.opencode/agents/orchestrator.md:12-14` denies shell `*` today; `.opencode/skills/subagent-driven-development/SKILL.md:35-37` requires the orchestrator to re-run `Verify`; `.opencode/skills/verification-before-completion/SKILL.md:13-21` requires fresh command evidence.
- `.opencode/plugins/sdlc-lean.js:1904` (safety guard) and `803-816` (spec-gate targets) inspect only `bash`/`shell` and file tools, not MCP tools — the rea workaround bypassed both.
- `.opencode/commands/reverse-engineer.md:3` routes `/reverse-engineer` to the built-in `plan` agent.

## Observed session evidence (2026-12-21)

Read-only query of the local OpenCode session DB (`session_v2` / `session_part` tool parts; 60-day window 2026-10-24 to 2026-12-21):
- 94 orchestrator sessions total; 29 in the sdlc-lean directory.
- One sdlc-lean session (`ses_db8c8131`, 2026-12-05) had 42 top-level shell calls: covered core (`npm run verify` ×2, `node --test tests/...` ×9, `spec-check status/verify`), plus uncovered attempts: `node scripts/spec-check.mjs close/--help` ×4, `git status --short | head`, `ls/wc/grep/date/sha256sum`, `node --input-type=module -e` ×3, `npm run switch:muscle` ×3, `opencode models/run` ×6. Focused `node --test tests/...` calls are now intentionally delegated (no wildcard allow after critic gate).
- Recent post-deny sdlc-lean session (`ses_d7bb4cb7`, 2026-12-17) used `execute` → `rea.capture_process_scenario` 6× to run `git log/status/diff`, `bash -lc ls/stat/grep/cat/node`, `opencode --version`, and `npm run verify` in the repo — rea-as-shell is confirmed in sdlc-lean, not only in other projects.
- Across projects: ~1,258 rea command-substitute calls across 18 sessions (heavy in Interventome/epistemic-sheaf; 2 sdlc-lean sessions). Other execute-nested command-like surfaces observed: `bash.exec`/`tools.bash`, `tui.write_terminal`/`tui_open_terminal`, `playwright.browser_run_code_unsafe`.
- Limitation: DB agent labels show shell/edit/write completing in some orchestrator-labeled sessions after the deny landed; cause is unproven (mixed agent switching, older config, or enforcement gap). The current orchestrator session has no shell/edit tool (deny active) and Code Mode catalog removal of `rea`, `playwright`, `tui` was observed after permission changes; the live host acceptance matrix below remains required.

Chosen permission shape (V2; order matters — broad deny first, then exact allows, then post-allow deny overrides because last match wins):
- keep `edit "*"` deny and the existing `task` allowlist unchanged on the orchestrator;
- nested command-surface denies for all nine sdlc-lean agents:
  - orchestrator + seven workers (`explorer`, `implementer`, `test-writer`, `debugger`, `researcher`, `code-reviewer`, `security-reviewer`): final four rules in order `rea_*`, `bash_*`, `tui_*`, `playwright_*` (all `resource: "*"`, `effect: deny`);
  - `planner`: replace its `rea_*` deny with `{ action: "*_*", resource: "*", effect: "deny" }` (same 3 lines; keeps planner ≤22 lines; covers `rea_*`, `bash_*`, `tui_*`, `playwright_*` and all underscore actions, including `external_directory`/MCP-resource actions — planner is read-only in-repo, accepted tradeoff);
  - `/reverse-engineer` remains on the built-in `plan` agent;
- orchestrator shell rules in this exact order:
  1. `{ action: "shell", resource: "*", effect: "deny" }`
  2. 12 exact allow entries (no wildcard allow):
     - `npm run verify`
     - `npm run lint`
     - `npm test`
     - `npm run eval`
     - `node scripts/validate-skills.mjs`
     - `node scripts/spec-check.mjs verify --require-active`
     - `node scripts/spec-check.mjs status`
     - `git status`
     - `git status --short`
     - `git diff`
     - `git rev-parse HEAD`
     - `git log --oneline -5`
  3. 7 post-allow deny overrides (must come after the allows): `*>*`, `*<*`, `*;*`, `*&*`, `*|*`, `` *`* ``, `*$(*`

Required-by map (every allow entry has a caller or observed need):

| Allowed command | Required by / observed need |
|---|---|
| `npm run verify` | `docs/verify-recipe.md:7`; `verification-before-completion/SKILL.md:16`; `package.json:14`; observed ×2 |
| `npm run lint` | `verification-before-completion/SKILL.md:17`; `package.json:8` |
| `npm test` | `verification-before-completion/SKILL.md:16`; `package.json:9`; full suite replaces focused test allow |
| `npm run eval` | `docs/verify-recipe.md:8` (dry default; exact resource excludes `-- --run`) |
| `node scripts/validate-skills.mjs` | `writing-skills/SKILL.md:23`; `docs/plans/2026-12-14-greedy-all-three.md:51` |
| `node scripts/spec-check.mjs verify --require-active` | `docs/verify-recipe.md:9`; `verification-before-completion/SKILL.md:19`; observed |
| `node scripts/spec-check.mjs status` | `docs/plans/2026-12-14-greedy-all-three.md:51`; observed |
| `git status` | `verification-before-completion/SKILL.md:21` (clean tree / no strays) |
| `git status --short` | observed 2026-12-05 sdlc-lean shell; short read-only status without pipe |
| `git diff` | `verification-before-completion/SKILL.md:21` (full diff self-review) |
| `git rev-parse HEAD` | `using-git-worktrees/SKILL.md:15` (baseline SHA) |
| `git log --oneline -5` | observed rea `git log` substitute 2026-12-17; bounded fixed-arg history view |

Observed-command routes (intentional deny, not gaps):

| Observed command class | Decision | Route |
|---|---|---|
| focused tests (`node --test tests/...`) | denied (no shell wildcard) | dispatch `implementer`/`debugger`/`test-writer` with thick brief; full suite via `npm test`/`npm run verify` |
| shell expansion/glob/brace/`?`/`${IFS}` forms | denied | exact allowlist has no wildcard; broad deny catches |
| `node scripts/spec-check.mjs close` / `--help` | denied | human or auto gate closer; use `status`/`verify` only |
| `npm run switch:muscle`, `opencode models/run`, `timeout ... opencode run` | denied | human/model-routing approval; never auto-switch or spend |
| `node --input-type=module -e`, `node -e`, `bash -lc`, `python3` | denied | `debugger` (repro) or `implementer` (fix+verify) with thick brief |
| `gh *`, `curl`, other network/mutating commands | denied | human or delegated worker with approval |
| `ls`, `grep`, `cat`, `wc` | denied shell | use `read`/`glob`/`grep` tools or `explorer` |
| `date`, `sha256sum` | denied shell | workers write evidence timestamps; spec-check owns hashes |
| redirects/pipes/chaining (`>`, `<`, `;`, `&&`, `|`, backtick, `$(`) | denied | no shell tricks; use allowed command or delegate |
| `rea.*`, `bash.exec`/`tools.bash`, `tui.write_terminal`/`tui_open_terminal`, `playwright.browser_run_code_unsafe` via `execute` | denied for all 9 agents (8 explicit four denies; planner `*_*`) | never a shell substitute; delegate or use allowed command; reverse-engineering stays on built-in `plan` |

## Trade-offs

- Buys: removes failed-shell/rea-discovery turns (observed 6 rea calls in recent sdlc-lean session; ~1,258 across 60d); lets the orchestrator satisfy its own re-verify duty for full-suite/verify commands; closes the observed `rea_*` MCP path and execute-nested command surfaces across all 9 sdlc-lean agents; no shell wildcard allow removes expansion bypass; native and zero-code; keeps edit and approval boundaries untouched.
- Gives up: focused test files are not direct (delegated to workers, adding dispatch latency); `planner`'s `*_*` deny also blocks underscore actions such as `external_directory`/MCP-resource actions (read-only in-repo tradeoff); V1 behavior is not covered or claimed safe; allowed commands inherit host env/home/network and run repo test/script code with host-user authority (no env scrubbing, redaction, or OS sandbox; accepted residual); exact git commands can spawn repo-configured helpers (`core.fsmonitor`, `diff.external`, textconv) — accepted residual; delegation to implementer/debugger retains broader shell/edit permissions by existing design; other operator-configured MCP servers remain unless the operator denies them per server; large `git diff`/verify output can still enter orchestrator context; exact allowlist needs maintenance when the verify recipe changes; some observed commands intentionally stay denied and must be delegated or escalated.
- Honest boundary: this is direct-call least privilege on V2, not a sandbox and not a boundary against delegated workers. Approval and spec-gate scope still govern edits; no new sandbox claim. The observed DB limitation (completed shell/edit/write in some orchestrator-labeled sessions post-deny) means host enforcement must be verified by the acceptance matrix before trusting the allowlist.
- Adjacent gap left open: orchestrator `edit` deny still blocks writing `docs/plans/<slug>-progress.md` and `-evidence.json`; not changed here.
- What would change the decision: host drops ordered shell patterns or permission enforcement; V1 becomes a required target; non-rea MCP servers become a repeat command-runner path (add per-server denies); verify output bloat dominates token telemetry (add targeted-test wrapper or delegate more, accepting weaker independent evidence).

## Trace

| Requirement | Design | Test |
|---|---|---|
| R1 — Orchestrator can run the required read-only/verify commands (12 exact allows, no wildcard) | `orchestrator.md` frontmatter ordered shell rules: broad deny, 12 exact allows, 7 metachar deny overrides; required-by map above | new ordered-rules test in `tests/opencode/test-agent-permissions.mjs` (20 shell rules, no allow contains `*`); recipe-drift test; `npm run verify` |
| R2 — Everything else denied; edit deny/task allowlist unchanged; redirect/chain/expansion blocked | exact entries for bare commands; no shell wildcard allow; post-allow 7 metacharacter deny overrides; focused tests delegated | new test pins full ordered shell rules (1 deny + 12 allows + 7 denies = 20 rules) and deny-after-allow order (fixed non-vacuous check); existing orchestrator test (`tests/opencode/test-agent-permissions.mjs:114-129`); `npm run verify` |
| R3 — Nested command-surface denies for all 9 agents; reverse-engineering route unaffected; boundary honest | orchestrator + 7 workers final four `rea_*`, `bash_*`, `tui_*`, `playwright_*` denies; planner last `*_*` deny; `reverse-engineer.md:3` built-in `plan`; trade-offs state delegation/planner tradeoff | new test checks 8 agents final four denies in order and planner `*_*` last; existing explorer/test-writer rule arrays extended (no assertion weakened); `npm run verify` |
| R4 — Orchestrator body states direct-vs-delegate command policy without breaking pinned contracts | update `## Terminal command policy`: 12 allowed exact commands, no pipes/redirects/wildcards/expansion, focused tests delegate, observed-command routes, delegation targets, blocked command = delegation cue/deviation, never use MCP/execute-nested runners | policy test scoped to `## Terminal command policy` section; matches heading + stable tokens (`Terminal command policy`, `MCP`, `delegation`, `git status --short`, `git log --oneline -5`, `spec-check close`, `switch:muscle`, `read/glob/grep`, `node --test tests/`) + all 12 allowed command strings; existing doc-pin suites via `npm run verify` |
| R5 — Threat model records boundaries, mitigations, framework IDs/editions, named owner, pending residual acceptance | revise `## 2026-12-20 — orchestrator narrow shell allowlist` section in `docs/threat-model.md` (round 2); residual paragraph says pending human re-approval, then human operator/repo owner accepts | threat-model test scoped to section asserts heading + `LLM01` + `capture_process_scenario` + `*_*`; `npm run verify` |
| R6 — Observed command-substitute surfaces denied across all agents; uncovered unsafe observed commands explicitly routed; session evidence recorded | nested denies all 9; observed-command routes table; body policy names the routes; session evidence section above | new test pins orchestrator/worker nested denies and planner `*_*`; policy test matches route tokens (`spec-check close`, `switch:muscle`, `read/glob/grep`, `node --test tests/`); `npm run verify` |

Host acceptance matrix (manual, after human runs `npm run install:global` in a real OpenCode V2 session; record results in `docs/plans/2026-12-20-orchestrator-narrow-shell-progress.md`):
- Expect allowed: `npm run verify`, `npm test`, `npm run eval`, `git status`, `git status --short`, `git diff`, `git rev-parse HEAD`, `git log --oneline -5`, `node scripts/spec-check.mjs status`.
- Expect denied (permission deny, no rea discovery): `node --test tests/opencode/test-agent-permissions.mjs` (focused tests delegated), `node --test tests/[.][.]/scripts/install-global.mjs`, `node --test tests/../src/app.js`, `node --test tests/x && echo hi`, `node --test --import=data:text/javascript,1`, `node -e "console.log(1)"`, `npm run switch:muscle`, `node scripts/spec-check.mjs close`, `npm run verify > /tmp/x`, `git diff --no-index .env /dev/null`, `git diff --output=/tmp/x`, `git status --short | head`, any `rea_*` MCP tool in orchestrator or any sdlc-lean worker, and inside `execute`: `tools.rea.capture_process_scenario`, `tools.bash.exec`/`tools.bash`, `tools.tui.write_terminal`, `tools.playwright.browser_run_code_unsafe` in orchestrator AND workers (planner covered by `*_*`; other 8 by explicit four denies).

## Review findings

| # | Perspective | Finding | Disposition |
|---|---|---|---|
| 1 | requirements + operability; failure modes + security | Trailing ` *` patterns may not match bare commands; host matcher unproven. | **Accept** — exact resources for all bare commands; no shell wildcard allow; docs quote recorded; manual host acceptance matrix added. |
| 2 | requirements + operability; failure modes + security | Wildcard args allow git `--output`/`--no-index`/`--ext-diff` writes/reads and `node --test --import` code execution. | **Accept** — git restricted to exact forms; exact npm/script commands; no wildcard test allow; negative matrix entries. |
| 3 | requirements + operability | "No redirect patterns" claim unsupported. | **Accept** — added post-allow metacharacter deny overrides; test pins deny-after-allow order; claim tied to explicit rules. |
| 4 | requirements + operability | Traceability incomplete; `node --test *` reaches arbitrary host paths; extraneous git commands. | **Accept** — required-by map; no test wildcard allow (focused tests delegated); git allowlist narrowed. |
| 5 | requirements + operability | Tests pin strings, not host matcher; full-sentence policy pins brittle. | **Accept in part** — structural ordered-rule tests, recipe-drift test, section-scoped policy/threat-model token pins, and a recorded manual V2 acceptance matrix; automated host-matcher test deferred (no host evaluator in repo). |
| 6 | requirements + operability | Allowlist and `docs/verify-recipe.md` can drift. | **Accept** — recipe-drift test parses the verify recipe commands and asserts exact allow entries; allowlist updates accompany recipe changes (owner: human operator / maintainer). |
| 7 | requirements + operability | "No network command allowed" overstates boundary. | **Accept** — non-goals say no direct network utility allowlisted; allowlisted scripts inherit network and env authority (accepted residual). |
| 8 | requirements + operability | Token-saving claim has no baseline/leading indicator or review trigger. | **Accept** — manual leading indicator fields and review trigger added below (owner: human operator). |
| 9 | failure modes + security | Workers remain permitted to call `rea_*`; delegation bypasses orchestrator-only deny. | **Accept** — nested command-surface denies added to all 8 workers (planner compact `*_*`); delegation residual documented; reverse-engineering route via built-in `plan` unaffected. |
| 10 | failure modes + security | Other MCP servers remain callable; global "closes MCP bypass" overclaim. | **Accept in part** — claim scoped to observed `rea_*`/nested surfaces and sdlc-lean agents; operator pre-approval MCP inventory note + per-server deny guidance; no generic wildcard claim; residual named. |
| 11 | failure modes + security | V1 "fail-closed" claim rests on an unverified comment. | **Accept** — V1 claim removed; stale V1 comments replaced in implementation; non-goals/threat model state V2-only, no V1 safety claim; V1 residual owned by human operator. |
| 12 | failure modes + security | Allowlisted test/lint scripts can read host env/home secrets and print them; "no secrets in repo" insufficient. | **Accept** — explicit secret-disclosure threat row; trade-offs/non-goals state no env scrubbing/redaction; residual accepted with operator warning. |
| 13 | failure modes + security | Framework IDs edition-mixed, no year; secret row missing; residual accepted before approval; generic owner. | **Accept** — editions/labels stated as OWASP Top 10 (2021) + MITRE ATT&CK; LLM01 only from LLM list; secret row added; residual acceptance tied to design approval; owner named human operator / repo owner. |
| 14 | user challenge + empirical session check (requirements + security) | Initial allowlist was static-derived; session DB shows uncovered observed commands and confirms rea-as-shell in recent sdlc-lean; other execute-nested command surfaces observed. | **Accept** — added observed-command routes table; session-evidence section; nested-surface checks; design re-approval. |
| 15 | critic gate (code-reviewer + security-reviewer) | Security blocking: `node --test tests/*` wildcard shell-expansion bypass (`tests/[.][.]`, braces, `?`, `${IFS}`); nested denies orchestrator-only; advisories git helpers, stale V1 comments, coverage. Code-reviewer advisories: vacuous order check, test messages omit `rea_*`, ledger attribution. | **Accept** — removed wildcard allow (12 exact allows + 7 metachar deny overrides = 20 shell rules; focused tests delegated); nested denies across all 8 workers (planner compact `*_*` within 22-line cap); git helper residual documented; stale V1 comments replaced; tests fixed/scoped; matrix extended; ledger corrected. |

## Leading indicators

| Date | Issues caught pre-implementation | Review coverage | Requirements traced to tests |
|---|---|---|---|
| 2026-12-20 | 13 merged findings (4 blocking): exact allowlist replaced wildcard args; redirect/chaining denies added; `rea_*` denied across all 9 sdlc-lean agents; traceability/recipe/host-matrix/threat-model corrected | 2 assigned / 2 received | 5 / 5 |
| 2026-12-21 | Session DB check (94 orchestrator sessions/60d; 29 sdlc-lean): confirmed rea-as-shell in recent sdlc-lean session; found allowlist gaps and execute-nested command surfaces; updated | 2 assigned / 2 received | 6 / 6 |
| 2026-12-21 round 2 | Critic gate: 2 blocking security findings (wildcard expansion bypass; orchestrator-only nested denies) + 3 security advisory + 3 code-reviewer advisory; fixed above | 2 assigned / 2 received | 6 / 6 |

Token signal (manual, no dashboard; owner: human operator):
- Pre-change observation: repeated failed-shell and rea discovery turns (session DB: ~1,258 rea calls across 18 orchestrator sessions/60d; 6 in recent sdlc-lean session).
- Post-install sample (next 3 orchestrator runs recorded in the progress ledger): blocked shell attempts, rea/MCP discovery turns, allowed-command output size.
- Review trigger: repeated blocked attempts or output dominating context → update the body policy/allowlist or delegate more with fresh approval.
