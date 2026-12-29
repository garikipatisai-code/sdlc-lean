# OpenCode 2.7.0 adoption — design (0014)

**Date**: 2026-12-29
**Status**: draft — brainstorming HARD GATE; human approval pending. Implementation requested in-session by operator message "Plan and implement it".

## Goal

Keep the sdlc-lean agent at full strength on OpenCode 2.7.0, which removes the standalone `webfetch` tool (HTTP moves to Code Mode `fetch()`, still gated by the `webfetch` permission), adds the `opencode_api` permission for `fetch("opencode:///api/...")`, joins subagent background work before reporting, keeps `persistent: true` shells, records active subagents/background jobs in compaction checkpoints, and enforces `edit` for `worktree_create` / `external_directory` for `session.create`. Restore fetch-to-cite research via Code Mode `fetch()` inside `execute` on `researcher` only, deny the new `opencode_api` action on every Code-Mode-capable agent (orchestrator + researcher), update tool mapping/skills/eval URL parsing, and document the 2.7.0 background/persistent/compaction/worktree changes. No new dependency and no plugin hook logic change.

```mermaid
flowchart LR
  R[researcher agent] -->|execute allow| CM[Code Mode]
  CM -->|fetch HTTP; webfetch permission| W[web sources]
  CM -.->|opencode_api * deny| X[OpenCode API blocked]
  O[orchestrator] -->|execute open for domain MCP + HTTP fetch| CM
  O -.->|opencode_api * deny| X
  E[eval parser] -->|extract URLs from webfetch/fetch/execute code| P[url-fetched]
  S[skills/agents] -->|background/persistent/compaction/worktree guidance| H[OpenCode 2.7.0 behavior]
```

## Non-goals

- No new dependency, skill, command, or agent; no plugin hook/permission-hook change; no `ctx.permission` call.
- No `opencode:///` API adoption: the new `opencode_api` action is denied (orchestrator + researcher), not used by the suite.
- No execute allow for explorer or any worker other than researcher; their `execute "*"` deny stays.
- No V1 behavior change or V1 safety claim; V1 mapping keeps `webfetch` wording; V2 is primary.
- No Copilot mirror edits (`plugins/copilot/**`: Copilot host, not OpenCode); no historical docs/specs rewrite.
- No skill load-order/MCP-skill transform change, normalized-project-ID work, or Desktop Markdown table work: no suite defect or workflow depends on them; the removed experimental flags are absent from repo config.
- No change to model routing/POOL/step budgets; no install-global, commit/push, live eval (`--run`), or spec-gate marker (no human `/approve`; plan stays draft).

## Alternatives

| Option | Why rejected |
|---|---|
| Do nothing | `webfetch` removed in 2.7.0 → researcher cannot fetch cited pages; `url-fetched` eval fails; skills point at a missing tool. |
| Keep `execute` deny on researcher; rely on `websearch` only | Loses fetch-to-cite/entailment contract and `url-fetched` assertion; snippet-only citations violate deep-research. |
| Allow `execute` on all workers | Expands Code Mode surface (MCP/session/API tools) with no need; only researcher fetches. |
| Allow `opencode_api` on orchestrator for session/usage API | No concrete suite workflow needs it; API can create/switch sessions and bypass allowlisted subagents; native tools cover existing needs. |
| Keep legacy webfetch-only wording/skills | Incorrect on V2 2.7+; agent would call a missing tool or fail to use Code Mode fetch. |
| Add plugin hooks for background/jobs | 2.7.0 ships subagent join, persistent shells, and compaction job retention natively; docs-only guidance is the lean rung. |
| **Chosen: Code Mode fetch on researcher + `opencode_api` deny on Code-Mode agents + doc/parser updates** | Uses host-native permission and Code Mode features; zero new code abstraction; keeps least privilege. |

## Trade-offs

- Buys: working research on 2.7.0; parallel fetch inside Code Mode; least-privilege for the new API surface; `url-fetched` stays meaningful; long-running command/server guidance and compaction awareness.
- Gives up: researcher gains Code Mode (larger catalog), bounded by existing edit/shell/task/subagent denies, the final `*_*` deny, and the new `opencode_api` deny; no API adoption; V1 mapping still says webfetch; Copilot mirror stays verbatim-old.
- What would change the decision: a concrete suite workflow needing `opencode:///` routes → scoped `opencode_api` allow after review; explorer needs web fetch; host changes nested tool permissions.

## Trace

| Requirement | Design | Test |
|---|---|---|
| R1 researcher fetches on 2.7.0 | researcher execute allow + `opencode_api` deny + body Code Mode fetch | `tests/opencode/test-agent-permissions.mjs` updated leaves + researcher test |
| R2 new `opencode_api` surface denied | orchestrator + researcher `opencode_api "*"` deny; orchestrator `opencode_session_*` + both `external_directory` deny | `tests/opencode/test-agent-permissions.mjs` orchestrator/researcher tests + session/external_directory checks || R3 tool mapping + docs use Code Mode fetch | plugin `V1_MAPPING`; deep-research; acquiring-capabilities; retrieval-quality; trusted-sources; probe prompt | `tests/opencode/test-agent-permissions.mjs`, `tests/opencode/test-opencode-270-guidance.mjs` |
| R4 eval URL extraction covers Code Mode execute | parse execute code URLs; dedupe | `tests/eval/test-parse.mjs`, `tests/eval/test-probes.mjs` |
| R5 background/persistent/compaction/worktree guidance | verifier, dispatching-parallel-agents, autonomous-loop, webapp-testing, using-git-worktrees | `tests/opencode/test-opencode-270-guidance.mjs` |
| R6 threat-model + changelog | `docs/threat-model.md` section + `CHANGELOG.md` Unreleased | `tests/opencode/test-opencode-270-docs.mjs` |
| R7 caps, test integrity, green suite | no new deps; inline edits in capped skills; additive tests; spec-mandated researcher expectation update | `npm run verify`, `npm run eval`, `docs/plans/2026-12-29-opencode-270-adoption-evidence.json` |

## Review findings

| # | Perspective | Finding | Disposition |
|---|---|---|---|
| 1 | requirements | 2.7.0 removes `webfetch`; researcher `execute` deny blocks Code Mode fetch; all workers pinned execute deny by tests. | accept — allow execute on researcher only; update the spec-mandated test expectation; keep other 8 workers deny. |
| 2 | failure modes + security | Researcher execute allow exposes the Code Mode catalog; base `*: allow` permits `opencode_api`; `*_*` denies MCP/session actions but not `opencode_api`. | accept — add `opencode_api "*"` deny to researcher and orchestrator (execute already open). |
| 3 | operability | Eval parser only collects `webfetch`/`fetch` tool calls; brain-research probe asks webfetch; Code Mode fetch inside execute would fail `url-fetched`. | accept — parse execute code URLs; update probe prompt; add tests. |
| 4 | operability | Known caps: autonomous-loop 158/160 lines, using-git-worktrees 30/30, deep-research 105 lines, orchestrator 16384 B, bootstrap 4618/5116 B. | accept — edit in place / stay under caps; no added lines in capped skills; verify. |
| 5 | requirements | Copilot mirror copies skills verbatim; changing it applies OpenCode wording to Copilot. | accept — leave `plugins/copilot/**` untouched; document non-goal. |
| 6 | security | 2.7.0 enforces `edit` for `worktree_create` and `external_directory` for `session.create`; skill says `git worktree add`. | accept — one-line note in using-git-worktrees within the 30-line cap; no permission expansion. |
| 7 | critic gate (code-reviewer + security-reviewer) | code-reviewer APPROVE (LOW 4: researcher list spacing, threat-model plugin/parser wording, execute extraction heuristic + script fallback, design R7 trace); security-reviewer APPROVE (MEDIUM 3: external_directory/session deny, webfetch SSRF residual, execute extraction heuristic; LOW 1: researcher edit/shell test pin) | accept — researcher spacing, threat-model wording, parser `script` fallback/test, R7 trace fixed; added `external_directory "*" deny` to orchestrator + researcher and `opencode_session_* "*" deny` to orchestrator + tests; added webfetch-egress row + heuristic residual note; researcher edit/shell denies test-pinned. Persistent kill guard + heuristic extraction remain documented residual/debt. |

## Leading indicators

| Date | Issues caught pre-implementation | Review coverage | Requirements traced to tests |
|---|---|---|---|
| 2026-12-29 | 6 findings: researcher fetch loss, `opencode_api` default allow, eval parser gap, line/byte caps, Copilot mirror scope, worktree permission change | 3 assigned (requirements, failure modes, security) / 3 received | 6 / 6 |
| 2026-12-29 critic gate | code-reviewer APPROVE (LOW 4) + security-reviewer APPROVE (MEDIUM 3, LOW 1): wired external_directory/session denies, documented webfetch egress + parser heuristic, test pins | 2 assigned / 2 received | 7 / 7 |