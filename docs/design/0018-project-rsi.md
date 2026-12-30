# 0018 — Project RSI (Safe Recursive Self-Improvement & High-ROI Language Rewrites on External Projects)

**Status:** Draft — ready for execution (in-session or fresh Antigravity Helium xhigh session)  
**Date:** 2026-12-29  
**Base commit:** `0b20fbb` on `main`  
**Companion invariants:** [0006-frontier-rd-roadmap.md](0006-frontier-rd-roadmap.md), [0007-phase-a-core-rd-harness.md](0007-phase-a-core-rd-harness.md), [0017-muscle-daily-quota-and-rating-engine.md](0017-muscle-daily-quota-and-rating-engine.md)

---

## Executive Goal

Enable `sdlc-lean` to run **bounded, evidence-driven Recursive Self-Improvement (RSI)** on any **external** project — including mature open-source repositories — **never on `sdlc-lean` itself**, without breaking existing functionality.

Before editing a single line of target code, the agent must build a **4-layer big-picture-to-minute-level Dossier**, lock under-tested behavior with **characterization tests**, freeze a **multi-pillar regression baseline**, and then iterate inside an isolated git worktree using a **keep-or-revert ratchet**. When incremental optimizations plateau or profiling proves a runtime ceiling, the agent systematically evaluates **fundamental architectural shifts, native FFI hot-path kernels (PyO3/NAPI-RS/C++/WASM), or full drop-in language rewrites (Rust, Go, Zig/C++)** via a **spike-first ROI framework** and **cross-language black-box differential parity oracle**.

---

## Non-Negotiable Invariants

1. **Never RSI Self (Mechanical Hard Block):**
   - `scripts/rsi-gate.mjs check-target` MUST fail closed (exit `2`) whenever the resolved target root (`fs.realpathSync`) is:
     - `sdlc-lean` itself (detected by `.opencode/plugins/sdlc-lean.js` + `scripts/install-global.mjs`, or `package.json` `name === 'sdlc-lean'`, or `repoRoot` realpath match),
     - OpenCode's global config dir (`XDG_CONFIG_HOME/opencode` or `~/.config/opencode`),
     - `sdlc-lean`'s global state dir (`XDG_STATE_HOME/sdlc-lean` or `~/.local/state/sdlc-lean`),
     - or any symlink/path resolving inside those directories.
   - `verify-diff` MUST fail closed (exit `1`) if any candidate diff touches `.opencode/`, `.sdlc/rsi/charter.json`, `.sdlc/rsi/baseline.json`, or protected verifier/CI files.
2. **Zero Dependencies & Node 20/22/24 Compatibility:**
   - Zero new npm packages. `scripts/rsi-gate.mjs` uses Node builtins only (`node:crypto`, `node:fs`, `node:os`, `node:path`, `node:child_process`, `node:url`) and reuses `scripts/metric-gate.mjs` (`evaluateMetrics`, `freezeBaseline`, `containRepoPath`) via dual-layout import (works from both repo checkout and `~/.config/opencode/scripts/`).
   - Never use `shell: true` when spawning `git` or `diff-oracle` target binaries (static `argv` arrays only).
3. **Byte Caps, Lint & Existing Pins Intact:**
   - `getBootstrapContent()` MUST stay `<= 5116` B (currently `4766` B; adding 1 routing line to `using-sdlc-lean/SKILL.md` keeps it `~4845` B).
   - `.opencode/agents/orchestrator.md` stays **untouched** (`16178 <= 16384` B).
   - `.opencode/skills/project-rsi/SKILL.md` body MUST stay `<= 5120` B (0 `validate-skills.mjs` warnings) and MUST NOT restate the holistic core steps (`retrieve -> verify -> merge -> prove`) in order; detailed templates/rubrics live under `references/`.
   - V1 plugin hooks (`4`), V2 hooks, `POOL.length === 1`, and subagent `steps:` budgets (`32/20/20/18/20`) are **untouched**.
4. **Human Authority & Anti-Goodhart:**
   - All RSI work runs on an isolated branch/worktree (`rsi/<slug>`); `main` is never mutated.
   - **Human ALWAYS merges/publishes** and approves Tier 3/4 rewrites (via 6-field CEO Brief backed by a measured spike proof).
   - Never auto-spend on paid models; 90%+ of cartography, characterization tests, candidate edits, and verification runs on the free MUSCLE pool (`explorer`, `test-writer`, `implementer`, `verifier`), while BRAIN handles synthesis, opportunity ranking, and mandatory `code-reviewer` + `security-reviewer` critic gates.
5. **Security & Containment:**
   - All `.sdlc/rsi/` files use dir `0o700`, file `0o600`, `O_NOFOLLOW` + `lstatSync` symlink refusal, atomic temp-rename writes, secret scanning (never persist `.env`, private keys, tokens), and strict repo-root containment.

---

## Reusing Existing `sdlc-lean` Capabilities (~80% Already Shipped)

| Existing Primitive | Role in `project-rsi` |
|---|---|
| `exploring-codebase` + `code-outline.mjs` + `ast-grep` / `rg` + `project-awareness.mjs` | `$0` MUSCLE repo cartography (L0/L1/L2 dossier construction & symbol outlines) |
| `using-git-worktrees` | Isolated `rsi/<slug>` experiment worktree; atomic keep-or-revert |
| `metric-gate.mjs` (`freeze` + `check`, SHA-256 baseline) | Immutable multi-pillar oracle (primary metric + guardrails) |
| `experiment-ledger.mjs` (`.sdlc/experiments.jsonl`, compaction-injected) | Cross-session memory of `kept` / `reverted` / `dead_end` hypotheses (stops `A→B→A` loops) |
| `autonomous-loop` (R1–R7, CEO Brief, 2-no-progress pivot) | Bounded iteration loop, timely-stop, skeptic evaluation, honest stopping |
| `research-protocol` (`scripts/research/phase.mjs`) | Multi-session UTC deadlines, cumulative budget tracking, durable handoffs |
| `deep-research` + `lit-search.mjs` + `acquiring-capabilities` | Finding proven SOTA algorithms, papers, or libraries before inventing |
| `option-selection` | Weighted Language-Fit & Architecture-Shift decision matrix |
| `code-reviewer` + `security-reviewer` (BRAIN) + optional cross-family spot-critic | Mandatory correctness + security sign-off before ratcheting any kept commit |
| `docs/verify-recipe.md` + `docs/debt-ledger.md` | Canonical runnable test/bench recipe + deferred side findings |

---

## Architecture Overview

```mermaid
flowchart LR
  G["Phase 0: Hard Self-Guard<br/>rsi-gate check-target"] --> D["Phase 1: 4-Layer Dossier<br/>L0 Arch → L1 Invariants → L2 Seams → L3 Manifest"]
  D --> L["Phase 2: Characterization Lock<br/>+ Freeze Multi-Pillar Baseline"]
  L --> B["Phase 3: Profiled Backlog<br/>& Tier 1–4 Escalation Matrix"]
  B --> I["Phase 4: Worktree Iteration<br/>(1 Hypothesis, Small Diff)"]
  I --> V["Fail-Closed Gates (MUSCLE verifier)<br/>1. Existing + Characterization Tests<br/>2. rsi-gate verify-diff (Anti-Goodhart)<br/>3. metric-gate check / rsi-gate diff-oracle"]
  V -- "FAIL / Regress / Diverge" --> RV["Atomic Revert + Log dead_end<br/>(experiment-ledger.mjs)"]
  V -- "PASS + >= min_delta" --> C["BRAIN Critic Gate<br/>(code-reviewer + security-reviewer)"]
  C -- "CRITICAL/HIGH" --> F["Fix (<=2 rounds) or Revert"]
  C -- "CLEAN" --> R["rsi-gate ratchet + Commit on rsi/<slug><br/>+ Refresh Seam Card"]
  R --> S{"Stop Rule?<br/>(iterations / deadline /<br/>2 plateaus / diminishing ROI)"}
  RV --> S
  S -- "Continue" --> B
  S -- "Stop" --> PR["RSI Campaign Report + PR-Ready Branch<br/>(Human ALWAYS merges)"]
```

---

## The 4-Tier RSI Escalation Ladder (Evidence-Backed Rewrite Strategy)

Grounded in industry evidence (`Ruff`, `uv`, `Oxc`, `TypeScript-Go / tsgo`, `Cloudflare Pingora`, `Polars`, `Ripgrep`) and 2025–2026 agentic migration research (closed-loop differential parity verification):

| Tier | Scope | Evidence Trigger | Parity & Safety Contract | Authorization |
|---|---|---|---|---|
| **Tier 1 — In-Place Micro-RSI** | Algorithmic, data-structure, caching, I/O batching, concurrency, reliability/edge-case fixes in existing language | Profiled hotspot / defect in `02-seams/<mod>.md` | `<= 5` files; existing + characterization tests + `verify-diff` + `metric-gate` + BRAIN critics | **Auto** inside approved charter |
| **Tier 2 — Same-Language Architectural Shift** | Data-layout redesign (SoA/arena/zero-copy), async/worker model, storage/index redesign | `2` Tier-1 dead ends on seam OR `> 50%` time in structural overhead | Black-box seam tests frozen first; `option-selection` matrix; phased commits in worktree | **CEO Brief** if widening charter scope |
| **Tier 3 — Native Hot-Path Extension (Strangler FFI)** | Rewrite ONLY the measured `10–20%` compute/parsing/I/O kernel in Rust (`PyO3` / `NAPI-RS`), C++/Cython, Go, or WASM behind an existing facade | Profile proves interpreter/GIL/GC ceiling, hot path `>= 60%` of cost, **1-iteration spike proves `>= 3×` speedup** while preserving host ecosystem/plugins | Drop-in facade + **`rsi-gate diff-oracle`** (legacy vs native on golden + property/fuzz corpus: **0 divergences**) + build/wheel matrix + fallback flag | **Mandatory CEO Brief** (new toolchain/build dep; spike runs isolated in worktree first) |
| **Tier 4 — Full Clean-Room / Strangler Language Rewrite** | Drop-in replacement binary/library in optimal language (e.g., Python→Rust like `ruff`/`uv`, TS→Go like `tsgo`, C/JS→Rust like `oxc`/`Pingora`) | **All 4 must hold:**<br>1. Runtime-wide bottleneck (startup latency, memory floor, GIL/V8 overhead, single-binary distribution — Tier 3 FFI cannot eliminate it)<br>2. Mature, stable spec/interface (no shifting product requirements)<br>3. Language-Fit Matrix proves **`>= 5×` ROI** outweighing ecosystem/plugin/contributor cost<br>4. **Vertical-Slice Spike Proof** built & benchmarked vs legacy passes first | **Language-agnostic black-box conformance suite FIRST** (CLI stdout/stderr/exit codes, JSON/wire/API fixtures) → **`rsi-gate diff-oracle`** across corpus + randomized fuzzing (**0 unexpected divergences**) → **vertical-slice strangler build** (dependency order, never one-shot big bang) → side-by-side `metric-gate` parity + speedup proof | **Mandatory CEO Brief** with spike benchmark numbers + ecosystem cost + explicit human go-ahead; human ALWAYS merges/publishes |

### Language-Fit Selection Matrix (Baked Into `references/rewrite-roi-framework.md`)
- **Rust:** CPU/parsing/SIMD-bound, zero-GC tail latency, replacing unsafe C/C++, tight memory ceiling, PyO3/NAPI-RS native kernels, `< 10 ms` CLI startup (`ruff`, `uv`, `oxc`, `ripgrep`, `Pingora`, `polars`).
- **Go:** Cyclic AST/graph-heavy tools where fast low-latency GC preserves structural parity with JS/TS/Python while still delivering ~10× speedup (`tsgo`, `esbuild`), network proxies/daemons/CLIs prioritizing fast builds + trivial cross-compilation + goroutines.
- **Zig / C / C++:** Direct C ABI drop-in, embedded/GPU/SIMD kernels, ultra-tiny zero-runtime binaries.
- **When NOT to rewrite (explicit abstain criteria):**
  - External bottleneck (network RTT, remote API latency, unindexed DB query — language change yields ~0% wall speedup).
  - Unstable/shifting product requirements.
  - Heavy in-process host-language plugin ecosystem (use **Tier 3 FFI kernel** instead of Tier 4 full rewrite).
  - Literal line-by-line port without hardware-aware data layout / allocation / concurrency redesign.

---

## Pillar R1 — Deterministic Gate Script (`scripts/rsi-gate.mjs`)

### Target files
- New: `scripts/rsi-gate.mjs` (zero-dep, dual-layout loader for `metric-gate.mjs`: sibling `./metric-gate.mjs` in both repo checkout and `~/.config/opencode/scripts/`!)
- Updated: `scripts/install-global.mjs`, `package.json` (`"rsi": "node scripts/rsi-gate.mjs"`)

### Constants & Storage Layout (Inside Target Project Only)
- Default state dir inside target repo: `.sdlc/rsi/` (`0o700` dir, `0o600` files — keeps upstream OSS PR diffs 100% clean; optional `--export-docs` mirrors sanitized markdown dossier to `docs/rsi/`).
- Schemas:
  - `RSI_CHARTER_SCHEMA = 'sdlc-lean/rsi-charter@1'` → `.sdlc/rsi/charter.json`
  - `RSI_MANIFEST_SCHEMA = 'sdlc-lean/rsi-dossier-manifest@1'` → `.sdlc/rsi/dossier-manifest.json`
  - `RSI_HISTORY_SCHEMA = 'sdlc-lean/rsi-history@1'` → `.sdlc/rsi/history.jsonl` (append-only, `<= 1000` rows / `2 MB`)
- Dossier files under `.sdlc/rsi/dossier/`:
  - `00-architecture.md` (Layer 0: big picture, external interfaces, runtime flows, trust boundaries, verify recipe)
  - `01-subsystems-invariants.md` (Layer 1: module ownership, public API surface, state/compat invariants)
  - `02-seams/<seam-slug>.md` (Layer 2: minute-level `file:line` outlines, callers/callees, edge cases, profiled hotspots, coverage gaps; at least 1 file required)

### Exported Pure Functions & CLI Subcommands

1. **`checkTargetRoot(root, env = process.env)` / `rsi-gate check-target --root <dir> [--json]`**
   - Resolves `fs.realpathSync(root)` (refuses missing/non-dir/NUL).
   - **Self-targeting block (fail-closed, exit `2`):** refuses if `realRoot` equals or sits inside:
     - the directory containing `sdlc-lean`'s repo markers (`.opencode/plugins/sdlc-lean.js` AND `scripts/install-global.mjs` both present, OR `package.json` with `name === 'sdlc-lean'`),
     - `XDG_CONFIG_HOME/opencode` (or `~/.config/opencode`),
     - `XDG_STATE_HOME/sdlc-lean` (or `~/.local/state/sdlc-lean`),
     - or the script's own parent repo when running from a checkout (unless explicitly bypassed in unit tests via injected `selfRoots` option — **never** a CLI bypass flag!).
   - Verifies target is a git repository (`.git` dir or worktree `.git` file exists) so atomic revert/worktree safety holds.
   - Returns `{ ok: true, root: realRoot, branch, worktree }` or `{ ok: false, reason }` (exit `2`).

2. **`initCharter({ root, slug, goal, seams, protectedPaths, maxIterations, deadlineUtc, allowTiers, exportDocs })` / `rsi-gate init ...`**
   - Runs `checkTargetRoot(root)` first (fail-closed exit `2`).
   - Validates `slug` (`^[a-z0-9][a-z0-9-]{0,63}$`), non-empty `goal` (secret-scanned, `<= 500` chars), `seams` (1–20 relative glob patterns, no `..`, no absolute paths, none targeting `.opencode/**` or `.sdlc/**`), `maxIterations` (`1..50`, default `5`), optional `deadlineUtc` (strict ISO UTC in future), `allowTiers` (default `[1, 2, 3, 4]`).
   - Merges default protected patterns (`['.opencode/**', '.sdlc/rsi/charter.json', '.sdlc/rsi/baseline.json', '.github/workflows/**']`) with user `--protected` patterns.
   - Writes `.sdlc/rsi/charter.json` atomically (`0o600`, `O_NOFOLLOW`, refuses overwrite unless `--force`).
   - Creates `.sdlc/rsi/dossier/02-seams/` (`0o700`).

3. **`checkDossier(root, { exportDocs = false } = {})` / `rsi-gate dossier-check --root <dir> [--export-docs] [--json]`**
   - Runs `checkTargetRoot(root)` + loads `.sdlc/rsi/charter.json`.
   - Verifies `00-architecture.md` (>= 100 bytes), `01-subsystems-invariants.md` (>= 100 bytes), and >= 1 `.md` file in `02-seams/` exist (regular files, no symlinks).
   - Scans all dossier markdown files for unresolved **`CRITICAL: UNKNOWN`** (case-insensitive `/\bCRITICAL\s*:\s*UNKNOWN\b/i`) and secrets (`scanSecrets` inlined, same patterns as `experiment-ledger.mjs`). Any critical unknown or secret → fail closed (exit `1` / `2`).
   - Resolves concrete files matching `charter.seams` (bounded walk, skips `.git`/`node_modules`/sensitive files), computes SHA-256 of each mapped seam file, compares against previous `.sdlc/rsi/dossier-manifest.json` (if present) to report `staleFiles: [...]`, and writes/updates `dossier-manifest.json` atomically (`0o600`).
   - If `--export-docs`, copies sanitized L0/L1/L2 markdown into `docs/rsi/` (symlink-refused, secret-scanned).
   - Exit `0` when complete and fresh (or first-time manifest sealed), `1` when incomplete / critical unknown / stale files detected (with exact stale file list so `explorer` updates only changed seam cards!).

4. **`verifyDiff(root, { baseSha, tier = 1 })` / `rsi-gate verify-diff --root <dir> --base <sha> [--tier 1|2|3|4] [--json]`**
   - Runs `checkTargetRoot(root)` + loads `.sdlc/rsi/charter.json`.
   - Validates `baseSha` (`/^[0-9a-f]{7,40}$/i` or `HEAD~1`/`HEAD` validated via `git rev-parse --verify`).
   - Runs static-argv `git diff --name-status <baseSha>` and `git diff -U0 <baseSha>` (`shell: false`, 10s timeout, 16 MB maxBuffer).
   - **Fail-closed checks (any violation → exit `1` with structured reasons):**
     1. **Protected path tamper:** Any modified/added/deleted file matching `charter.protected` or `.opencode/**` or `.sdlc/rsi/baseline.json` or `.sdlc/rsi/charter.json`.
     2. **Seam scope escape (Tier 1 & Tier 2):** Any modified non-test file outside `charter.seams` (Tier 3/4 allow declared new target-language paths when `charter.rewrite_paths` is set in charter after CEO approval).
     3. **Test-gaming / Goodharting guard:** Across any changed test file (`/(^|\/)(tests?|__tests__|spec)\//i` or `/\.(test|spec)\.[a-z]+$|_test\.(go|py|rs)$/i`):
        - Deleting a test file (`status === 'D'`) → BLOCKED.
        - Adding skip/ignore markers in added diff lines (`+` lines matching `\b(it|test|describe)\.skip\b`, `\b(xit|xtest|xdescribe)\b`, `@pytest\.mark\.(skip|xfail)\b`, `@unittest\.skip`, `#\[ignore\]`, `\bt\.Skip(f|Now)?\s*\(`) → BLOCKED.
        - Deleting existing assertions (`-` lines matching `\bassert(\.|_eq!|_ne!|\s)|\bexpect\s*\(` without a matching or stricter replacement in the same hunk, or replacing an assertion with `assert True`/`assert(true)`/`expect(true).toBe(true)`) → BLOCKED (heuristic catches blatant assertion deletion/trivialization; BRAIN `code-reviewer` catches subtle semantic weakening).
     4. **File-count cap (Tier 1):** `> charter.max_files_per_iter` (default `8`, excluding additive test files) → BLOCKED to enforce small, attributable iterations.

5. **`runDiffOracle({ root, legacyArgv, candidateArgv, corpusPath, mode = 'exact', tolerance = 1e-6, timeoutMs = 10000 })` / `rsi-gate diff-oracle ...`**
   - Runs `checkTargetRoot(root)`.
   - Reads `corpusPath` (strictly contained in `root` via `containRepoPath`, `<= 2 MB`, JSONL with `<= 500` test cases; each line: `{ "id": "...", "args": [...], "stdin": "...", "check_stderr": false }`).
   - Parses `legacyArgv` and `candidateArgv` (JSON array of strings, non-empty, static argv, **`shell: false`**, refuses NUL bytes).
   - For each corpus case, runs legacy and candidate with `spawnSync(argv[0], [...argv.slice(1), ...caseArgs], { input: stdin, cwd: root, shell: false, timeout: timeoutMs, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 })`.
   - Compares:
     - `exitCode`: MUST match exactly (and neither may time out unless both are expected).
     - `stdout`:
       - `exact`: byte-identical string match.
       - `json`: parses both outputs as JSON and compares structurally (sorted keys, exact primitives).
       - `tolerance`: structural JSON or whitespace-tokenized numeric comparison where numbers within `abs(a - b) <= tolerance` match and all non-numeric tokens match exactly.
     - `stderr`: if `check_stderr === true`, compares trimmed stderr (or presence/absence of non-empty stderr on non-zero exits).
   - Returns `{ ok, total, passed, failed, legacyTotalMs, candidateTotalMs, speedup, divergences: [...] }` (divergences capped at 10 entries, truncated safely to `<= 240` chars, control chars stripped, secret-scrubbed).
   - Exit `0` iff `failed === 0 && total > 0`; exit `1` on any divergence; exit `2` on invalid input/escape/empty corpus.

6. **`ratchetBaseline({ root, baselinePath, currentPath, commit, primarySpec, tier = 1 })` / `rsi-gate ratchet ...`**
   - Runs `checkTargetRoot(root)`.
   - Parses `primarySpec` (`<metricName>:<minDelta>`, e.g. `p95_ms:5` or `throughput_ops:100`, finite positive `minDelta`).
   - Calls `metric-gate.mjs`'s `evaluateMetrics(baseline, current)` — if `pass !== true`, **refuses to ratchet** (exit `1`, baseline untouched).
   - Checks that `primarySpec.metric` exists in both `baseline.metrics` and `current`, and strictly improved in its declared `direction` by `>= minDelta`:
     - `lower_is_better`: `baselineVal - currentVal >= minDelta`
     - `higher_is_better` / `exact_or_higher`: `currentVal - baselineVal >= minDelta`
     - `exact`: refused as primary improvement target (exit `2`).
   - Atomically updates `baselinePath` via `freezeBaseline` (recomputing canonical `sha256` and recording `commit`) AND appends a monotonic entry (`ts`, `commit`, `tier`, `primary`, `before`, `after`, `delta`, `baseline_sha256`) to `.sdlc/rsi/history.jsonl` (`0o600`, `O_NOFOLLOW`).
   - Exit `0` on successful ratchet, `1` if `metric-gate` failed or improvement `< minDelta`, `2` on error/tamper/escape.

7. **`getRsiStatus(root)` / `rsi-gate status --root <dir> [--json]`**
   - Reports target root, charter slug/goal/tier limits, dossier completeness + stale file count, baseline hash + metric snapshot, and history count (`ratchets`, total primary delta).

---

## Pillar R2 — Skill, References, Slash Command & Router Pointer

### Target files
1. **New skill:** `.opencode/skills/project-rsi/SKILL.md` (**body `<= 4,500 B`**, 0 lint warnings, `name: project-rsi`, `Use when...` description, core seam pointer, NO restatement of `retrieve -> verify -> merge -> prove`)
   - Concise 5-phase operational contract:
     - **Phase 0 (Self-Guard & Charter):** Run `rsi-gate.mjs check-target --root .` first (hard stop on exit `2` — never RSI `sdlc-lean` or `~/.config/opencode/`). Draft charter (seam, primary metric + `min_delta`, guardrail metrics, budget/deadline via `phase.mjs`), initialize via `rsi-gate.mjs init`.
     - **Phase 1 (4-Layer Dossier):** Fan out `$0` MUSCLE `explorer` workers (`code-outline.mjs`, `ast-grep`, `rg`) to produce L0 `00-architecture.md`, L1 `01-subsystems-invariants.md`, L2 `02-seams/<mod>.md` per `references/dossier-template.md`; seal & check via `rsi-gate.mjs dossier-check` (zero `CRITICAL: UNKNOWN`).
     - **Phase 2 (Characterization Lock & Frozen Baseline):** `test-writer` adds characterization tests for any under-tested seam behavior (`tests_failed == 0`); `verifier` runs `docs/verify-recipe.md` (median of `N >= 3` for noisy perf metrics) and freezes `.sdlc/rsi/baseline.json` via `metric-gate.mjs freeze`.
     - **Phase 3 (Ranked Backlog & Tier 1–4 Escalation):** Rank hypotheses by expected ROI/effort. Start at Tier 1; on 2 dead ends or profiled runtime ceiling, escalate up the 4-Tier Ladder (`references/rewrite-roi-framework.md`: Tier 2 arch shift → Tier 3 FFI kernel → Tier 4 drop-in language rewrite, requiring a measured micro-spike + CEO Brief before Tier 3/4 commitment).
     - **Phase 4 (Worktree Keep-or-Revert Ratchet):** Use `using-git-worktrees` (`rsi/<slug>`). Each iteration: `dossier-check` (refresh stale seam cards) → 1 hypothesis (`implementer`) → `verifier` runs tests + `rsi-gate.mjs verify-diff` + `metric-gate.mjs check` (+ `rsi-gate.mjs diff-oracle` for Tier 3/4) → BRAIN `code-reviewer` + `security-reviewer` → `rsi-gate.mjs ratchet` + `experiment-ledger.mjs log --verdict kept` (or atomic revert + `--verdict dead_end`).
     - **Stop Rules:** Budget/deadline hit (`phase.mjs`), 2 consecutive seam plateaus after literature search (`lit-search.mjs`), diminishing returns (`< min_delta` across 2 opportunities), or human interrupt → emit concise **RSI Campaign Report** with PR-ready `rsi/<slug>` branch. Human ALWAYS merges.
2. **New references under `.opencode/skills/project-rsi/references/`:**
   - `references/dossier-template.md` — exact L0/L1/L2 markdown templates, `observation | inference | unknown` grades, `CRITICAL: UNKNOWN` gate.
   - `references/charter-schema.md` — exact JSON/JSONL schemas for `charter.json`, `dossier-manifest.json`, `history.jsonl`, and `diff-oracle` corpus + CLI cheat sheet.
   - `references/rewrite-roi-framework.md` — 4-Tier Escalation Ladder, Rust/Go/Zig/C++/FFI Language-Fit Matrix, 4 mandatory Tier-4 gates, Micro-Spike Proof protocol, differential testing workflow, and anti-patterns (when NOT to rewrite).
3. **New slash command:** `.opencode/commands/rsi.md` (`/rsi $ARGUMENTS` — thin pointer invoking `project-rsi`, reminding that it targets external repos only and never `sdlc-lean`).
4. **Router pointer (1 line only):** `.opencode/skills/using-sdlc-lean/SKILL.md` under `## Auto-Routing`:
   - `- Project RSI ("recursively improve", "/rsi") → \`project-rsi\` (external repos only, never self).` (~90 B; keeps `getBootstrapContent()` around `4,856 / 5,116 B`!).

---

## Pillar R3 — Installer, Tests & Docs

### Target files
- `scripts/install-global.mjs`: add `{ from: 'scripts/rsi-gate.mjs', to: 'scripts/rsi-gate.mjs', kind: 'file', key: 'rsiGate' }`, `rsiGate: 0` in `summary`, and `rsi-gate ${s.rsiGate ? 'yes' : 'no'}` in CLI summary output.
- `package.json`: add `"rsi": "node scripts/rsi-gate.mjs"`.
- `tests/scripts/test-rsi-gate.mjs` (new, comprehensive):
  1. `checkTargetRoot`: refuses real `sdlc-lean` repo root, refuses temp dir with `.opencode/plugins/sdlc-lean.js` + `scripts/install-global.mjs`, refuses temp dir with `package.json` `name: 'sdlc-lean'`, refuses `XDG_CONFIG_HOME/opencode`, refuses `XDG_STATE_HOME/sdlc-lean`, refuses symlink pointing to `sdlc-lean`, refuses non-git dir; accepts clean external git repo (and git worktree!).
  2. `initCharter`: creates `0o600` `.sdlc/rsi/charter.json`, validates slug/seams/maxIterations/deadlineUtc, refuses secrets in goal, refuses overwrite without `--force`, refuses `.opencode/**` seam.
  3. `checkDossier`: fails when L0/L1/L2 missing, fails on `CRITICAL: UNKNOWN`, fails on secret in dossier, passes when complete and writes `0o600` `dossier-manifest.json` with SHA-256 of seam files, detects stale file when seam file mutates, `--export-docs` copies cleanly to `docs/rsi/`.
  4. `verifyDiff`: passes clean in-seam edit + additive test; blocks protected path edit (`.sdlc/rsi/baseline.json`, `.github/workflows/...`, `.opencode/...`), blocks out-of-seam edit in Tier 1, blocks deleting a test file, blocks adding `test.skip` / `@pytest.mark.skip` / `#[ignore]` / `t.Skip()`, blocks replacing assertion with `assert True` / `expect(true).toBe(true)`, blocks `> max_files_per_iter`.
  5. `runDiffOracle`: passes `exact`, `json` (reordered keys), and `tolerance` (float delta within `1e-6`) across two tiny Node/Python scripts; fails exit `1` on exit-code mismatch, stdout mismatch, or tolerance breach; rejects path traversal / empty corpus / non-array argv (exit `2`); executes strictly with `shell: false`.
  6. `ratchetBaseline`: passes + updates baseline SHA-256 + appends `history.jsonl` when `metric-gate` passes AND primary improves `>= min_delta` (both `lower_is_better` and `higher_is_better`); refuses (exit `1`, baseline untouched) when improvement `< min_delta` or guardrail regresses; refuses `exact` primary metric (exit `2`).
  7. CLI smoke (`--help`, `status --json`, exit codes `0`/`1`/`2`).
- `tests/scripts/test-install-global.mjs`: assert `summary.rsiGate === 1` and byte-identical `scripts/rsi-gate.mjs` in manifest.
- `README.md`, `USAGE.md`, `AGENTS.md`: concise 1–2 line updates documenting `project-rsi`, `/rsi`, `scripts/rsi-gate.mjs` (`npm run rsi`), and the never-RSI-self boundary (keeping `AGENTS.md` short and updating skill/command counts `56 → 57`, `10 → 11` in `README.md`).

---

## Verification Gate (All Must Pass Before Commit & Global Install)

1. `node --check scripts/rsi-gate.mjs`
2. `npm run verify` — **57 skills / 0 failures**, **0 new lint warnings** on `project-rsi`, **100% tests pass** (and `~/.local/state/sdlc-lean/muscle-state.json` SHA-256 unchanged!).
3. `npm run eval` (dry run, exit `0`, `44` probes).
4. Byte caps verified:
   - `getBootstrapContent()` `<= 5,116` B
   - `.opencode/agents/orchestrator.md` `<= 16,384` B (untouched)
   - `.opencode/skills/project-rsi/SKILL.md` body `<= 5,120` B
5. Live CLI smoke:
   - `node scripts/rsi-gate.mjs check-target --root .` → **exits `2`** (proves self-targeting refusal on live `sdlc-lean`!)
   - `node scripts/rsi-gate.mjs check-target --root ~/.config/opencode` → **exits `2`**
   - `node scripts/rsi-gate.mjs --help` → **exits `0`**
6. Commit cleanly on `main` (do not push unless explicitly asked), run `npm run install:global` (`dirty: false`, `rsi-gate yes`, runtime pool preserved).

---

## Ready-to-Run Handoff Prompt (for a Fresh Low-Cost Helium xhigh Session)

```text
Implement docs/design/0018-project-rsi.md (Pillars R1–R3) in /home/appusai/Documents/Projects/sdlc-lean.

Hard constraints:
- Read docs/design/0018-project-rsi.md, AGENTS.md, scripts/metric-gate.mjs, scripts/validate-skills.mjs, and scripts/install-global.mjs first.
- Zero new npm dependencies; Node 20/22/24 builtins only; never use shell:true for git or diff-oracle spawns.
- Do NOT edit .opencode/agents/orchestrator.md or .opencode/plugins/sdlc-lean.js.
- Keep .opencode/skills/project-rsi/SKILL.md body <= 5120 bytes (0 validate-skills warnings; never restate retrieve->verify->merge->prove in order) and getBootstrapContent() <= 5116 bytes.
- Run full verification: node --check scripts/rsi-gate.mjs, npm run verify (confirm 57 skills / 0 failures, all tests green, and ~/.local/state/sdlc-lean/muscle-state.json SHA-256 unchanged), npm run eval (dry run), byte-cap checks, and live smoke confirming `node scripts/rsi-gate.mjs check-target --root .` exits 2.
- Commit cleanly on main (do NOT push), run `npm run install:global` verifying `dirty: false` and `rsi-gate yes` while preserving `~/.config/opencode/muscle-pool.json`, and report a concise verification table.
```
