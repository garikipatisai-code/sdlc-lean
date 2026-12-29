# OpenCode 2.7.0 adoption — spec

**Date**: 2026-12-29
**Status**: draft (human approval pending; implementation requested by operator "Plan and implement it")

## Requirements

- **R1**: On OpenCode 2.7.0 (standalone `webfetch` removed), `researcher` can fetch the pages it cites via Code Mode `fetch()` inside `execute`; its body instructs fetch-to-cite with the existing row schema, budget, and shell deny unchanged.
- **R2**: The new `opencode_api` permission action is explicitly denied on every agent that can reach Code Mode (orchestrator, researcher). All other workers keep `execute "*" deny`; orchestrator's final four nested denies stay last; existing edit/shell/task/subagent/`*_*` denies stay. Orchestrator also denies `opencode_session_*`; orchestrator and researcher deny `external_directory "*"`.
- **R3**: Tool mapping and OpenCode skills stop telling V2 agents to use the removed `webfetch` tool: plugin `V1_MAPPING` names Code Mode `fetch()` inside `execute` (V2 2.7+) and keeps V1 `webfetch`; `deep-research`, `acquiring-capabilities`, and their references are updated; the `brain-research` probe prompt asks for Code Mode fetch.
- **R4**: The eval parser collects http(s) URLs from legacy `webfetch`/`fetch` tool calls AND from Code Mode `execute` script input (`code`), deduped in order; `url-fetched` stays meaningful. Execute-code extraction is heuristic over script text (comments/strings included); `url-fetched` remains an eval signal, not proof of fetch.
- **R5**: Agent/skill guidance covers 2.7.0 behavior: subagents wait for non-persistent background work before reporting; `persistent: true` only for servers that must outlive the call and are stopped before returning; compaction retains active subagents and running background jobs; `worktree_create` requires `edit` (orchestrator denies → dispatch implementer); `session.create` checks `external_directory`.
- **R6**: `docs/threat-model.md` gets a `2026-12-29 — OpenCode 2.7.0 adoption` section with framework IDs and residual owner; `CHANGELOG.md` Unreleased records the change.
- **R7**: All existing tests/gates stay green; any changed existing assertion is spec-mandated (researcher execute expectation) and no existing assertion is weakened; bootstrap <= 5116 B; skill line caps hold.
