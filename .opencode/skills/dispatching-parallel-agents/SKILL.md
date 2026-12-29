---
name: dispatching-parallel-agents
description: Use when 2 or more independent tasks can run concurrently (fan-out), or when results from several workers/agents/sources must be combined (fan-in). Covers dispatch, parallel execution, and the merge contract
---

# Fan-out / Fan-in

> Core seam: all work consumes the one shared core in `using-sdlc-lean` by pointer; never fork, duplicate, or restate it.

Two phases. Most parallel work fails at **fan-in** — merging without a contract
duplicates results, loses work, or silently hides conflicts.

```mermaid
flowchart LR
    O[Decompose] --> F{Independent?}
    F -- no --> S[Same stream, sequential]
    F -- yes --> D[Dispatch ALL workers in one message]
    D --> W1[worker 1 -> schema]
    D --> W2[worker 2 -> schema]
    D --> W3[worker 3 -> schema]
    W1 --> M[Fan-in: validate, dedupe, merge]
    W2 --> M
    W3 --> M
    M --> C{Conflicts or failures?}
    C -- yes --> R[Resolve by rule, or escalate]
    C -- no --> V[One review over the merged result]
```

## Fan-out (dispatch)

- **Independence test**: workers share no files/state AND neither depends on the
  other's outcome. Shared files or ordering → same stream, sequential.
- One worktree per writing stream (`using-git-worktrees`).
- Each brief is self-contained: objective, exact inputs, **output schema**,
  boundaries, budget. Workers can't see each other's work.
- For `deep-research`, the output schema is the `researcher` row contract:
  `claim | source url | date | confidence` (`researcher.md`). Round counts,
  global source targets, and budgets belong to the orchestrator
  (`deep-research/SKILL.md`); do not restate or fork them here.
- Dispatch **all** independent workers in a single message so they run concurrently.
- V2 2.7+: children wait for their non-persistent background work before reporting; start long checks with shell `background: true`, keep `persistent: true` only for servers that must outlive the call (stop them before fan-in). Compaction checkpoints retain active subagents and running background jobs.
- Workers stay dumb: no re-planning, no scope growth, no cross-talk; escalate surprises.
- Delegation never expands authorization: the child scope (task, phase,
  actions) must be a subset of the coordinator's. Only the coordinator opens
  phases, closes them, or grants retries
  (`assertDelegationWithin` in `scripts/research/phase.mjs`).

## Fan-in (merge) — the part people skip

- **Validate** every result against its schema; reject empty or malformed results.
- **Dedupe** by key (URL, file, symbol, claim) — never count one finding twice.
- **Merge in dependency order**; last-writer-wins only with an explicit
  source-of-truth rule, never silently.
- **Conflicts**: resolve with a stated rule (primary source / most recent /
  owner) or escalate to the human. Never average or hide a conflict.
- **Partial failure**: retry only with an explicit, narrowly scoped approval
  inside the phase authorization — a failed launch needs it (`planRetry`), and
  an uncertain outcome must be reconciled first. If it still fails, proceed
  with the rest and list the gap explicitly.
- **One final review** over the merged result (whole-branch, or the report).
  Never ship raw per-worker outputs unreviewed.
- In `deep-research`, fan-in is a **single writer** (`report-format.md`): dedupe
  by canonical URL, keep cited claims only, preserve numbers, never drop a
  supporting source.

Reused by `subagent-driven-development` (per-task workers → whole-branch review)
and `deep-research` (parallel `researcher` subagents → single cited report).
