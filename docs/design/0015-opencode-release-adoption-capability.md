# OpenCode release adoption capability — design (0015)

**Date**: 2026-12-29
**Status**: draft — brainstorming HARD GATE; human approval pending; implementation requested by operator ("capability for this agent to take care of this all by itself for future opencode release").

## Goal

Give sdlc-lean a durable, repeatable capability to detect and adopt future OpenCode host releases end-to-end: deterministic release detection since the last adopted version, an evidence-first investigation/threat-model/design/spec/plan runbook, implementation and verification guidance, and authorization-gated global install + push. Reuse the existing `dependency-upgrade` skill (no new skill or command; keep pinned 56/10 counts), add a zero-dependency read-only checker `scripts/opencode-upgrade.mjs`, a committed state file `docs/opencode-release-state.json`, a router route, installer shipping, and tests.

```mermaid
flowchart LR
  C[opencode-upgrade.mjs check] --> R{new stable vX.Y.Z?}
  R -- no --> S[report up to date; stop]
  R -- yes --> E[Release notes + PRs + opencode docs<br/>claim | source | date]
  E --> B[brainstorming + option-selection + threat-model]
  B --> P[writing-plans spec/plan draft]
  P --> I[implement via TDD subagents + update state/constant]
  I --> V[npm run verify + npm run eval + critics]
  V --> G[authorized: clean global install + scoped commit + push]
```

## Non-goals

- No new top-level skill, command, or dependency: keep exactly 56 skills and 10 commands; reuse `dependency-upgrade`.
- No plugin startup network checks, cron/automation creation, or host-state mutation; the script is read-only and the workflow stays explicit.
- No automatic live-model eval (`--run`), spend, or secret access; no change to model routing/POOL.
- No auto-approval of external acts: global install and push remain authorization-gated unless the human explicitly pre-authorized them (standing envelope / "do it all").
- No automatic code generation from release notes; a human-approved/automation-authorized design/spec/plan precedes implementation.
- No Copilot mirror edits; no rewrite of historical specs/plans.

## Alternatives

| Option | Why rejected |
|---|---|
| Add a new `opencode-upgrade` skill and `/opencode-upgrade` command | Adds pinned-count churn (56 skills/10 commands), coverage/test updates, and duplicates the existing major-version upgrade trigger; `dependency-upgrade` already owns version bumps. |
| Extend `dependency-upgrade` text only, no script/state | No deterministic "is there a newer stable release since adopted" check; agent must guess or depend on the user pasting release notes; no durable record of what was adopted. |
| Plugin startup/build-time version check | Network and IO in plugin hooks is fail-open/wrong layer; couples plugin bootstrap to GitHub availability/rate limits; no benefit over an explicit script. |
| Host-local scheduled automation only | Not portable in the repo; task requires a capability the agent carries; automation can invoke the skill/script later. |
| **Chosen: `dependency-upgrade` reference runbook + zero-dep `scripts/opencode-upgrade.mjs` + committed state + router route + installer shipping + tests** | Reuses existing skill/counts, gives deterministic detection and durable state, hermetic tests, and a proven end-to-end playbook from the 2.7.0 adoption. |

## Trade-offs

- Buys: repeatable detection (`check` vs committed state), machine-readable report (`--json`), offline fixture support, sanitized/capped untrusted release notes, a complete runbook (detect → investigate → design/threat-model → plan → implement → verify/critics → authorized install/push), state/constant sync test, and installer shipping.
- Gives up: the human still triggers the session (or configures an external automation); the script depends on GitHub API availability (fails closed exit 2; `--releases-file` offline path), caps long release bodies (full PRs/docs fetched during investigation), and cannot judge feature value — `brainstorming`/`option-selection`/`threat-model` remain agent work.
- What would change the decision: a stable OpenCode changelog API/RSS with version metadata, or an approved host automation primitive that can run the skill unattended.

## Trace

| Requirement | Design | Test |
|---|---|---|
| R1 release checker detects newer stable releases | `scripts/opencode-upgrade.mjs check` (GitHub or `--releases-file`; `--since`/`--state`/`--json`/`--help`; sanitize/cap; exit 0/2) | `tests/scripts/test-opencode-upgrade.mjs` |
| R2 state/constant stay in sync | `docs/opencode-release-state.json` schema `sdlc-lean/opencode-release-state@1`, `ADOPTED_RELEASE` constant + sync test | `tests/scripts/test-opencode-upgrade.mjs` |
| R3 skill/reference/router carry the runbook | `dependency-upgrade` trigger + `references/opencode-release-adoption.md`; `using-sdlc-lean` route; bootstrap <=5116 B | `tests/opencode/test-opencode-release-capability.mjs`, `test-plugin-loading.mjs` |
| R4 installer ships the checker | `scripts/install-global.mjs` source + summary `opencodeUpgrade` | `tests/scripts/test-install-global.mjs` |
| R5 threat-model + changelog + docs | design/spec/plan/state/threat-model section/CHANGELOG | `tests/opencode/test-opencode-release-docs.mjs` |
| R6 no new skill/command/deps; suite green | reuse existing skill; stdlib only | existing count tests, `npm run verify`, `npm run eval` |

## Review findings

| # | Perspective | Finding | Disposition |
|---|---|---|---|
| 1 | requirements | Existing 0006/0007 invariants pin exactly 56 top-level skills and 10 commands; a new skill/command would broaden churn and duplicate `dependency-upgrade`. | accept — extend `dependency-upgrade` + add reference + router route; no count changes. |
| 2 | failure modes + security | Release notes/PR bodies are untrusted external text that can contain prompt-injection instructions. | accept — script strips ANSI/control chars and caps bodies, labels output untrusted; runbook requires claim/source/date table, verification against docs/PRs, never follows note instructions, and keeps install/push authorization-gated + critic gate. |
| 3 | failure modes + security | A checker that fetches arbitrary URLs or buffers unbounded input could SSRF/RAM-bomb. | accept — hard-coded `https://api.github.com/repos/anomalyco/opencode/releases` URL, 15s timeout, 2MB response cap, no credentials; `--releases-file` explicit regular non-symlink file only; fail closed exit 2. |
| 4 | operability | State file and script constant could drift or hidden state could suppress releases. | accept — schema-validated parse fail-closed, `ADOPTED_RELEASE` constant + state sync test, state updated only in reviewed adoption commit; state records adopted tag/date/design. |
| 5 | operability | Install/push workflow previously hit dirty working-tree and shared-file hunk issues. | accept — runbook requires clean committed source install (stash/restore unrelated dirty), scoped commit with hunk splitting for shared files, no force push, stop/report on failure. |
| 6 | requirements | "All by itself" can conflict with the authorization boundary for external acts. | accept — detection/analysis/implementation/verification autonomous; global install + push explicitly gated on human authorization or standing envelope; otherwise stop with exact handoff. |

## Leading indicators

| Date | Issues caught pre-implementation | Review coverage | Requirements traced to tests |
|---|---|---|---|
| 2026-12-29 | 6 findings: count-pin reuse, release-note injection, network bounds, state/constant drift, dirty-install/commit hygiene, authorization boundary | 3 assigned (requirements, failure modes, security) / 3 received | 6 / 6 |
