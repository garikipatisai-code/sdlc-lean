# 0006 — Frontier R&D Roadmap (Phases A–C)

Status: **design ready** (ready for build on Helium XHigh, one phase per clean session)  
Date: 2026-12-24  
Baseline commit: `a590e09` (`main`, global install clean, `npm run verify` 959/959 green)  
Documents:
- **Master Roadmap (this file):** `docs/design/0006-frontier-rd-roadmap.md`
- **Phase A — Core R&D Harness:** [0007-phase-a-core-rd-harness.md](0007-phase-a-core-rd-harness.md)
- **Phase B — MUSCLE Reliability & AST Navigation:** [0008-phase-b-muscle-reliability-and-ast.md](0008-phase-b-muscle-reliability-and-ast.md)
- **Phase C — Frontier Depth & Prompt Compression:** [0009-phase-c-frontier-depth-and-debloat.md](0009-phase-c-frontier-depth-and-debloat.md)
- **Phase D — Holistic Runtime Enforcement & Ergonomics:** [0010-holistic-runtime-enforcement-and-ergonomics.md](0010-holistic-runtime-enforcement-and-ergonomics.md)

## Problem Statement

Running a low-cost **BRAIN** (`deepseek-v4.1-flash`) with free **MUSCLE** workers (`subq-savant-1.4-free#max`, `iceman-contributor-free`, `beam-contributor#max`) on unknown-to-the-world experimental R&D (`epistemic-sheaf-hdc`, `Interventome`) does **not** stall from missing prompt skills — the suite already ships **56 skills** (only ~9–13 invoked recently). It stalls because of **6 harness, oracle, reliability, and context bottlenecks** observed in the Dec 2026 OpenCode session audit (30-day window + 905-session 7-day deep dive):

| # | Bottleneck | Observed Telemetry (Dec 2026) | Root Cause | Solved By |
|---|---|---|---|---|
| 1 | Same-family static critic blind spots | Internal `deepseek` static critics passed Phase 9/10 while `~/epistemic-sheaf-redteam` caught real blockers (`41/50` FAIL) | Correlated model failure (documented residual in `docs/threat-model.md`); no executable falsification harness | **A4** (`falsification-checklist.md`) + **C2** (cross-family milestone spot-critic) |
| 2 | Multi-pillar ping-pong regressions | `ses_d69a0cc57f` ran 22.5 hrs / 309 children oscillating between security hardening and `<250ms` latency | No machine-checked multi-metric regression gate locking prior pillars | **A1** (`scripts/metric-gate.mjs`) |
| 3 | Context rot at 500k–850k input tokens | 15+ `orchestrator` roots hit 500k–850k input tokens with multiple compactions | No cross-session dead-end memory; no ~180k–200k handoff nudge | **A2** (`scripts/experiment-ledger.mjs` + context-budget nudge) |
| 4 | Shell-taxi overhead & edit misses on >2k-LOC files | `implementer` had 3,424 spawns (30d), ~35–42% zero-edit shell taxis, 48 `oldString` edit misses/wk | No read-only polyglot `verifier` agent; no zero-dep AST/symbol anchor tool; no fast post-edit syntax check | **A3** (`verifier.md`) + **B2** (`scripts/code-outline.mjs`) + **B3** (fast syntax check) |
| 5 | Single-slot MUSCLE pin quota churn | `ses_db8c81315f` took 53 user messages rotating single-link pins manually, dirtying the git tree each time | Runtime pool locked to static 1-item tracked `POOL`; cooldown failover primitives exist in `sdlc-lean.js` but are idle | **B1** (`~/.config/opencode/muscle-pool.json` + `--runtime`/`--pool`) |
| 6 | Under-grounded novel R&D & bloated orchestrator prompt | Only 39 `researcher` vs 3,424 `implementer` spawns (1.1%); `orchestrator.md` is **25,332 bytes / 441 lines** repeating routing rules 5–6× | No primary-literature arXiv/OpenAlex helper; redundant prose diluting low-cost BRAIN attention | **C1** (`scripts/research/lit-search.mjs`) + **C3** (`orchestrator.md` compression) |

## Non-goals (Across All Three Phases)

- **No new generic domain skills** (keep exactly 56 top-level skill directories; `tests/opencode/test-skill-contracts.mjs` pins `56`).
- **No extra orchestration tiers or manager subagents** (more hops lose context on cheap models).
- **No frontier models in the inner edit loop** (reserve cross-family spot-critics strictly for spec and pre-release gates).
- **No external npm dependencies** in `.opencode/plugins/sdlc-lean.js` or `scripts/*.mjs`.
- **No loosening of safety guards, spec gate, or existing parity pins** (including single-link static `POOL` parity tests).

## Phase Dependency Diagram

```mermaid
flowchart LR
  subgraph PA["Phase A — Core R&D Harness (0007)"]
    A1["A1: scripts/metric-gate.mjs"]
    A2["A2: scripts/experiment-ledger.mjs\n+ compaction & 200k nudge"]
    A3["A3: .opencode/agents/verifier.md"]
    A4["A4: falsification-checklist.md\n+ research-protocol pointer"]
    A1 --> A4
    A2 --> A4
    A3 --> A4
  end

  subgraph PB["Phase B — MUSCLE Reliability & AST (0008)"]
    B1["B1: Runtime muscle-pool.json\n+ switch-muscle --runtime/--pool"]
    B2["B2: scripts/code-outline.mjs\n+ AST/MCP capability detect"]
    B3["B3: implementer post-edit\nfast syntax check"]
  end

  subgraph PC["Phase C — Frontier Depth & De-Bloat (0009)"]
    C1["C1: scripts/research/lit-search.mjs\n+ webfetch templates + context7 detect"]
    C2["C2: Cross-family milestone\nspot-critic helper & config"]
    C3["C3: orchestrator.md compression\n(25.3 KB -> <=16 KB)"]
  end

  A3 -->|"uses verifier for CLI checks"| C1
  A3 -->|"updates MUSCLE_ROLES &\nswitch-muscle count (4->5)"| C3
  B1 -->|"finalizes routing prose\nbefore compression"| C3
  B2 -->|"finalizes Large-file rule\nbefore compression"| C3
  A1 -.->|"independent of B1/B2"| B1
  A2 -.->|"independent of B1/B2"| B2
```

Recommended execution order: **Phase A → commit & install → Phase B → commit & install → Phase C → commit & install**. Within each phase, deliverables are small and cleanly testable.

## Shared Non-Negotiable Repo Invariants

Every phase **MUST** preserve all of the following invariants:

1. **Zero external dependencies:** `.opencode/plugins/sdlc-lean.js` and every script under `scripts/` use Node 20/22/24 builtins only (`fs`, `path`, `os`, `crypto`, `child_process`, `url`, native `fetch`).
2. **V1 + V2 compatibility & fail-open hooks:** Plugin hooks must never crash host startup or block benign tool calls on missing files, malformed state, or unknown project roots (no `process.cwd()` fallback for V2 roots).
3. **Bootstrap byte cap (CRITICAL):** `getBootstrapContent()` is currently **5,087 bytes** and tests enforce `<= 5,116` bytes (`tests/opencode/test-plugin-loading.mjs`). Only **29 bytes of headroom** remain — **none of Phases A–C may add bytes to `getBootstrapContent()`** (neither via `using-sdlc-lean/SKILL.md` nor via `V1_MAPPING` nor via injected summaries).
4. **Security & symlink containment:** Every new script reading/writing repo or XDG paths must apply `lstatSync` + `realpathSync` + `O_NOFOLLOW` containment (following `scripts/perf-gate.mjs` and `scripts/global-knowledge.mjs`), reject absolute repo-arg paths and `..` traversal, scan text for secrets before injecting into model context or compaction, never read `.env` or private keys, and never add `#nosafety`.
5. **Unwired hook seam pins:** `checkAgentPathScope` and `checkReviewerBash` **MUST remain unwired** in V1 `'tool.execute.before'` and V2 `ctx.tool.hook('execute.before')` (`tests/opencode/test-agent-permissions.mjs` and `tests/opencode/test-brain-judge-guarantees.mjs` assert this explicitly).
6. **Skill contract caps:** Keep **exactly 56** top-level skill directories in `.opencode/skills/`, every `SKILL.md` `<= 160` lines (`wc -l` semantics), frontmatter `name` matching directory, `description` starting with `Use when`, and zero core-contract forks outside `using-sdlc-lean`.
7. **Git-tracked static single-link `POOL` stays length 1:** Do NOT turn the tracked `POOL`, `QUOTA_POOL`, or `FALLBACK_TRIO` constants into multi-element arrays — 6 parity tests assert `.length === 1`. Multi-slot failover lives in the out-of-git runtime override (`~/.config/opencode/muscle-pool.json`, Phase B1).
8. **End-of-phase gate:** Every phase must pass:
   - `npm run verify` (`node scripts/validate-skills.mjs && node --test`)
   - `npm run eval` (dry plan, 44 probes, zero spend)
   - `node -e "import('./.opencode/plugins/sdlc-lean.js').then(m => console.log('bootstrap bytes:', Buffer.byteLength(m.getBootstrapContent())))"` (`<= 5116`)
   - `git commit`, then `npm run install:global` so `~/.config/opencode/.sdlc-lean-install.json` records `dirty: false` for the committed SHA.

## Helium XHigh Build Handoff Protocol

Build **one phase per clean session** to stay well under context-rot thresholds:

| Session | Starter Prompt |
|---|---|
| **Session 1 (Phase A)** | `Implement Phase A from docs/design/0007-phase-a-core-rd-harness.md. Follow all invariants in docs/design/0006-frontier-rd-roadmap.md. Run npm run verify, npm run eval, and bootstrap byte check, then summarize changes.` |
| **Session 2 (Phase B)** | `Implement Phase B from docs/design/0008-phase-b-muscle-reliability-and-ast.md. Follow all invariants in docs/design/0006-frontier-rd-roadmap.md. Run npm run verify, npm run eval, and bootstrap byte check, then summarize changes.` |
| **Session 3 (Phase C)** | `Implement Phase C from docs/design/0009-phase-c-frontier-depth-and-debloat.md. Preserve every pinned string in its checklist. Run npm run verify, npm run eval, orchestrator byte check, and bootstrap byte check, then summarize changes.` |

Before starting Session 1, verify `git status -s` is clean (only the 4 new `docs/design/0006–0009*.md` files or committed beforehand).
