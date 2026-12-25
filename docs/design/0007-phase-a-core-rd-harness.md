# 0007 — Phase A: Core R&D Harness

Status: **design ready** (ready for build on Helium XHigh)  
Date: 2026-12-24  
Parent roadmap: [0006-frontier-rd-roadmap.md](0006-frontier-rd-roadmap.md)  
Estimated scope: 2 new scripts, 1 new agent, 1 new reference doc, edits to `install-global.mjs`, `sdlc-lean.js`, `orchestrator.md`, `switch-muscle.mjs`, `research-protocol/SKILL.md`, 2 new test files, 5 existing test files updated.

## Goal

Replace cheap-BRAIN guesswork on unknown-to-the-world experimental R&D with **executable ground truth and persistent cross-session memory**:
1. **A1 (`scripts/metric-gate.mjs`)** — fail-closed multi-pillar regression gate preventing oscillation between competing metrics (e.g., security vs. latency vs. AUROC).
2. **A2 (`scripts/experiment-ledger.mjs` + plugin wiring)** — append-only `.sdlc/experiments.jsonl` dead-end & baseline memory injected into compaction, plus a soft/hard ~180k–240k token handoff nudge.
3. **A3 (`.opencode/agents/verifier.md`)** — dedicated read-only polyglot verification/benchmark/falsification worker (`edit: deny`, `shell: allow`, `steps: 20`), stopping `implementer` from serving as a full-write shell taxi.
4. **A4 (`docs/research/falsification-checklist.md` + `research-protocol` pointer)** — executable falsification workflow tying A1, A2, and A3 together.

## Non-goals

- No changes to `getBootstrapContent()` (remains 5,087 bytes, `<= 5,116`).
- No wiring of `checkAgentPathScope` or `checkReviewerBash` into V1/V2 tool hooks.
- No automatic execution of third-party fuzzers or installs (scripts only invoke local tools explicitly run by the user or `verifier`).
- No tampering with static `POOL` (`length === 1`).

## Architecture Flow

```mermaid
flowchart LR
  H["Hypothesis\n(research-protocol)"] --> E["implementer\n(edits only)"]
  E --> V["verifier\n(read-only shell: pytest / bench / fuzz)"]
  V --> MG["scripts/metric-gate.mjs\n(baseline vs current)"]
  MG -- "PASS (exit 0)" --> EL["scripts/experiment-ledger.mjs\nverdict: kept"]
  MG -- "FAIL (exit 1)" --> EL2["scripts/experiment-ledger.mjs\nverdict: reverted / dead_end"]
  EL --> C["compactionContext(root)\nseparate part, <=1200 chars"]
  EL2 --> C
  C --> N["V2 context hook:\nwarn >=180k, handoff >=240k"]
```

---

## A1. Multi-Pillar Metric Regression Gate (`scripts/metric-gate.mjs`)

Generalizes `scripts/perf-gate.mjs` (zero dependencies, Node builtins only).

### Containment & Security
Reuse the `perf-gate.mjs` containment pattern verbatim (`containRepoPath(root, relInput)`):
- Reject empty, non-string, absolute paths, `..` segments, and any lexical escape from `root`.
- `lstatSync` + `realpathSync` containment against `realpathSync(root)` (for missing `--out`, resolve nearest existing ancestor and re-anchor remainder).
- Open reads with `fs.constants.O_RDONLY | O_NOFOLLOW` and verify `fstatSync(fd).isFile()`. Write `--out` atomically via temp file + `O_NOFOLLOW` check on destination (refuse symlinks, `mode: 0o644`).

### CLI Contract
```text
node scripts/metric-gate.mjs check  --baseline <rel.json> --current <rel.json> [--json]
node scripts/metric-gate.mjs freeze --current <rel.json> --rules <rel.json> --out <rel.json> [--commit <sha>] [--force]
```
Exit codes:
- `0` — `PASS` (all baseline metrics present, finite, and within tolerance & hard bounds) or `freeze` succeeded.
- `1` — `FAIL` (one or more metric regressions, missing metrics, non-finite values, or hard-bound breaches).
- `2` — Error (bad CLI args, malformed JSON, schema mismatch, symlink/path escape, `--out` exists without `--force`).

### Schemas

**Baseline (`sdlc-lean/metric-baseline@1`):**
```json
{
  "schema": "sdlc-lean/metric-baseline@1",
  "frozen_at": "2026-12-25T00:00:00.000Z",
  "commit": "fa397f8",
  "sha256": "<hex sha256 over canonicalized metrics object>",
  "metrics": {
    "cold_recall_p95_ms": {
      "value": 210.0,
      "direction": "lower_is_better",
      "max_regression_pct": 5.0,
      "hard_max": 250.0
    },
    "auroc_pooled": {
      "value": 0.6685,
      "direction": "higher_is_better",
      "max_regression_abs": 0.002,
      "hard_min": 0.65
    },
    "redteam_pass_count": {
      "value": 60,
      "direction": "exact_or_higher",
      "hard_min": 60
    }
  }
}
```
**Current (`--current`):** Flat JSON map `{ "<metric_name>": <finite_number> }` OR wrapped `{ "metrics": { "<metric_name>": <finite_number> } }`.  
**Rules (`--rules` for `freeze`):** `{ "<metric_name>": { "direction": "...", "max_regression_abs"?: n, "max_regression_pct"?: n, "hard_min"?: n, "hard_max"?: n } }`.

### Evaluation Rules (Fail-Closed)
For every `[name, spec]` in `baseline.metrics`:
- `cur = current[name]`: if missing, `typeof cur !== 'number'`, or `!Number.isFinite(cur)` → `FAIL` (`reason: 'missing-or-invalid'`).
- Check hard bounds first: if `spec.hard_min !== undefined && cur < spec.hard_min` → `FAIL` (`hard-min-breach`); if `spec.hard_max !== undefined && cur > spec.hard_max` → `FAIL` (`hard-max-breach`).
- Compute regression delta by `direction`:
  - `lower_is_better`: `regression = cur - base`. Check `max_regression_abs` and (when `base !== 0`) `regression / Math.abs(base) * 100 <= max_regression_pct`.
  - `higher_is_better`: `regression = base - cur`. Same tolerance checks.
  - `exact_or_higher`: pass iff `cur >= base` (tolerances optional, default 0).
  - `exact`: pass iff `cur === base`.
  - Any unknown `direction` → exit `2` (`invalid-direction`).
- If `baseline.sha256` is present, verify it matches the canonical SHA-256 of `baseline.metrics` (mismatch → exit `2`, `baseline-hash-mismatch`).
- Output: concise Markdown table (`metric | baseline | current | delta | bound | status`) or JSON report `{ ok, schema, results: [...], failures: [...] }` when `--json` is passed.

### Exports (for unit tests)
- `evaluateMetrics(baseline, current)` → `{ ok, results, failures }`
- `freezeBaseline(current, rules, { commit, now })` → baseline object with `sha256`
- `computeMetricsHash(metrics)` → hex SHA-256 string (sorted keys, deterministic JSON)

---

## A2. Cross-Session Experiment & Dead-End Ledger + 200k Context-Rot Nudge

### Script: `scripts/experiment-ledger.mjs`
Zero dependencies (imports `scanSecrets` from `./global-knowledge.mjs` — both live in `scripts/`! Verify `install-global.mjs` ships `scripts/global-knowledge.mjs` OR keep a tiny self-contained copy if `global-knowledge.mjs` is NOT shipped globally — **CHECK:** `scripts/install-global.mjs` `SOURCES` currently does NOT ship `global-knowledge.mjs`! Therefore **either** inline the ~15-line `SECRET_PATTERNS` + entropy helper in `experiment-ledger.mjs` OR add `global-knowledge.mjs` to `SOURCES`. **Decision:** inline the minimal `scanSecrets` helper in `experiment-ledger.mjs` with a cross-reference comment — preserves standalone zero-dep global install without adding extra manifest files!).

### Record Schema (`sdlc-lean/experiment@1`, `.sdlc/experiments.jsonl`)
```json
{
  "schema": "sdlc-lean/experiment@1",
  "at": "2026-12-25T04:00:00.000Z",
  "id": "exp-001",
  "hypothesis": "Vectorized inverted postings cut cold recall p95 < 200ms",
  "commit": "fa397f8",
  "metrics": { "cold_recall_p95_ms": 142.3, "auroc": 0.669 },
  "verdict": "kept",
  "why": "32% speedup with 0 recall loss",
  "dead_end": false
}
```
Constraints:
- `verdict` ∈ `['kept', 'reverted', 'dead_end', 'inconclusive']` (anything else rejected).
- `dead_end`: boolean (defaults to `verdict === 'dead_end'`).
- Line length `<= 2048` bytes (UTF-8); reject larger records.
- Secret scan on serialized JSON line before write AND on every line before summary injection (fail-closed on write, drop line on read/summarize).
- Control-char stripping (`[\r\n\x00-\x1F\x7F]+` → `' '`) on free-text fields in `summarizeForContext`.
- `.sdlc` dir created with mode `0o700`, `experiments.jsonl` with mode `0o600`; reject symlinks on BOTH `.sdlc` and `experiments.jsonl` (`lstatSync` + `O_NOFOLLOW`).

### Exports & CLI
- `appendExperiment(root, entry, { now })` → validated written record (auto-assigns `exp-NNN` if `id` omitted, UTC ISO `at` if omitted).
- `readExperiments(root, { maxLines = 200, maxBytes = 262144 })` → `{ entries, skippedMalformed, skippedSecrets }`. Fail-open on missing/corrupt/symlinked file (returns `{ entries: [], skippedMalformed: 0, skippedSecrets: 0 }`).
- `summarizeForContext(root, { maxChars = 1200 })` → compact Markdown block:
  - Header: `## Experiment ledger (.sdlc/experiments.jsonl)`
  - Latest `kept` entry metrics (top 3 sorted keys)
  - Up to 8 most recent `dead_end` / `reverted` entries (`- [dead_end|reverted] <hypothesis> — <why>`)
  - Truncated cleanly at `maxChars` with `\n…`. Returns `''` when absent or no usable entries.
- CLI:
  ```text
  node scripts/experiment-ledger.mjs log --hypothesis "..." --verdict kept|reverted|dead_end|inconclusive --why "..." [--commit sha] [--metrics '{"k":1}'] [--id exp-001] [--root <dir>]
  node scripts/experiment-ledger.mjs summary [--max-chars 1200] [--root <dir>]
  node scripts/experiment-ledger.mjs list [--dead-ends] [--json] [--root <dir>]
  ```

### Plugin Wiring (`.opencode/plugins/sdlc-lean.js`)
1. **Compaction injection (`compactionContext(root)`):**
   - Load `summarizeForContext` fail-open (via lazy `loadExperimentLedger()` matching `loadAwareness()` / `loadGlobalKnowledge()` pattern).
   - **CRITICAL PITFALL:** Push the experiment summary as its **own separate element** in `parts` (do **NOT** append it onto the project-awareness merged part — `tests/opencode/test-project-awareness.mjs:332` asserts the merged awareness part is `<= 1500` chars!).
   - When `root` is `undefined` or `.sdlc/experiments.jsonl` does not exist/is empty, push nothing (`tests/opencode/test-compaction-hook.mjs` requires `compactionContext(emptyTmp)` → `[]`).
2. **Optional `mcp:epistemic-sheaf` capability detection:**
   - Inside `autoDetectCapabilities()`, check OpenCode config / known MCP config keys for `epistemic-sheaf` (stat-only JSON check, fail-open, zero spawns, never hardcode server-qualified tool names). Register `mcp:epistemic-sheaf` if present so R&D repos using it can mirror dead ends voluntarily.
3. **200k Context-Rot Handoff Nudge:**
   - Export pure helper:
     ```js
     export const checkContextBudget = (input, { warnTokens = 180000, hardTokens = 240000 } = {}) => { ... };
     ```
   - Accepts either a numeric token count OR an array of messages (conservative estimate: `Math.ceil(totalChars / 4)` when numeric token metadata is absent).
   - Returns `null` when `< warnTokens` or invalid input (fail-open).
   - Returns `{ level: 'warn', tokens, message }` when `warnTokens <= tokens < hardTokens`.
   - Returns `{ level: 'handoff', tokens, message }` when `tokens >= hardTokens`.
   - Wire inside V2 `ctx.session.hook('context')` (fail-open, never throws, never touches bootstrap): when `ctx.session.context` is available or `event.tokens` / `event.messages` is provided, call `checkContextBudget(...)` and push at most one concise text note advising the orchestrator to persist `.sdlc/experiments.jsonl` + handoff and continue in a fresh phase session.
   - **Note:** Verify `tests/opencode/test-v2-brain.mjs` and `tests/opencode/test-plugin-loading.mjs` still pass with empty `event.system` on small sessions!

---

## A3. Dedicated Read-Only `verifier` Subagent

### New File: `.opencode/agents/verifier.md`
```yaml
---
description: Runs read-only verification, polyglot test suites, benchmarks, metric gates, and falsification probes (no edits, no commits)
mode: subagent
model: opencode-go/beam-contributor#max
steps: 20
# MUSCLE pin — single free link; must match POOL/QUOTA_POOL/FALLBACK_TRIO
# V1: V2 permissions are ignored; V1 behavior is not covered or claimed safe by this change.
permissions:
  - action: edit
    resource: "*"
    effect: deny
  - action: shell
    resource: "*"
    effect: allow
  - action: task
    resource: "*"
    effect: deny
  - action: subagent
    resource: "*"
    effect: deny
  - action: execute
    resource: "*"
    effect: deny
  - action: "rea_*"
    resource: "*"
    effect: deny
  - action: "bash_*"
    resource: "*"
    effect: deny
  - action: "tui_*"
    resource: "*"
    effect: deny
  - action: "playwright_*"
    resource: "*"
    effect: deny
---

> Core seam: shared core lives in `using-sdlc-lean` (pointer only — do not call `skill` to load it as a subagent).

You are a read-only verifier. Never edit source/test files (`edit` is denied) and
never run mutating git or filesystem commands (`git add`, `git commit`, `git push`,
`rm`, `sed -i`, inline script file writes).

Run the exact commands in your brief — polyglot test suites (`pytest`, `cargo test`,
`go test`, `npm test`), `node scripts/metric-gate.mjs check ...`, benchmarks, or
falsification probes (`hypothesis`, red-team harnesses) — and report verbatim:
- exact command run
- exit code
- key metric/assertion output (JSON or table)
- pass/fail verdict and any unexpected stderr

If a fix or commit is needed, stop and hand back to `implementer`.
```
> Note: Set `model:` to match the repo's current `MUSCLE_PIN` at build time (currently `opencode-go/beam-contributor#max`).

### Exact Coupled File & Test Touchpoints (Do NOT Miss Any!)
1. `.opencode/agents/verifier.md` — create file above.
2. `.opencode/agents/orchestrator.md`:
   - Add `task` allow `verifier` and `subagent` allow `verifier` in frontmatter.
   - Add `- \`verifier\` — read-only tests, benchmarks, metric-gate, and falsification probes (no edits, no commits).` under Subagents.
   - Add row in `## Model routing table`:
     `| verifier | MUSCLE | \`<MUSCLE_PIN>\` (single free link; 429 → stop + escalate) → BRAIN (orchestrator's own model) only after explicit spend approval | thick brief: file:line anchors, verbatim cmds, 3-5 steps, hashes |`
   - In `## Terminal command policy`: route read-only test/bench/metric-gate commands to `verifier` (keep edits & `git commit` routed to `implementer`).
3. `scripts/switch-muscle.mjs`:
   - Add `'.opencode/agents/verifier.md'` to `TARGET_FILES` (8 → 9) and `REWRITERS` (`rewriteAgentFrontmatter`).
   - Update `rewriteOrchestrator` routing-table regex:
     `/(?:\|\s*(?:explorer \(maps\)|implementer|test-writer|debugger|verifier)\s*\|\s*MUSCLE\s*\|\s*`)[^`]+(`\s*\(single free link)/g`
     with `expectedCount = 5` (was `4`).
4. `tests/scripts/test-switch-muscle.mjs`: update `res.files.length` assertions `8 → 9` (lines ~85, ~102).
5. `tests/opencode/test-agent-permissions.mjs`:
   - Add `'verifier'` to `WORKERS` (8 → 9) and `MUSCLE` (4 → 5) in `T2 pins`.
   - Add explicit `verifier.md` permissions test (`edit: deny`, `shell: allow`, `task: deny`, `subagent: deny`, `execute: deny`, trailing 4 denies).
6. `tests/opencode/test-model-routing.mjs`: add `'verifier'` to `MUSCLE_ROLES`.
7. `tests/opencode/test-large-file-stall.mjs`: verify `verifier.md` `steps === 20` (preserve exact `32/20/20/18` checks for the original 4).
8. `scripts/install-global.mjs`: add `metric-gate.mjs` and `experiment-ledger.mjs` to `SOURCES` + `summary` counters + CLI output line; update `tests/scripts/test-install-global.mjs` if it asserts exact summary fields or file lists.

---

## A4. Executable Falsification Checklist (`docs/research/falsification-checklist.md`)

Create `docs/research/falsification-checklist.md` (concise, reusable across Python/JS/Rust/Go R&D repos):
- **4 falsification layers** (all \$0/run, no LLM trust required):
  1. **Multi-pillar regression gate:** freeze prior pillars with `scripts/metric-gate.mjs freeze`, gate every change with `check`.
  2. **Property-based invariant fuzzing:** Hypothesis (Python) / `fast-check` (JS) / `proptest` (Rust) testing commutativity, idempotence, boundary inputs, Unicode/control chars, NaN/empty sets.
  3. **Symbolic / algebraic verification:** SymPy / Z3 checks for equations, inequalities, monotonicity, conservation laws, or finite-state protocol invariants.
  4. **Black-box adversarial red-team harness:** isolated runner script against read-only target repo/commit (codifying the `~/epistemic-sheaf-redteam` pattern).
- **Logging rule:** every falsification run appends one row (`kept` / `reverted` / `dead_end` / `inconclusive`) to `.sdlc/experiments.jsonl`.
- Add a 4-line `## Falsification & metric gates` pointer section to `.opencode/skills/research-protocol/SKILL.md` (currently **130 lines** → ~136 lines, well under 160-line cap).

---

## Security & Threat Boundaries

| Boundary | Threat | Mitigation |
|---|---|---|
| `--baseline`/`--current`/`--out` → FS | Path traversal or symlink escape outside repo | `lstatSync` + `realpathSync` + `O_NOFOLLOW` + atomic write |
| `.sdlc/experiments.jsonl` → compaction context | Secret leak or prompt injection via log line | `scanSecrets` fail-closed on write + re-scan on read; strip control chars; cap 1,200 chars; separate compaction part |
| `.sdlc` symlink attack | Pre-placed symlink redirects ledger append | `lstatSync` on both `.sdlc` and `experiments.jsonl` + `O_NOFOLLOW` |
| `verifier` shell authority | Accidental edits or commits via read-only runner | `edit: deny`, `task/subagent/execute: deny`, explicit body prohibition against mutating commands; spec-gate hash detects drift |
| `metric-gate` forged baseline | Weakened baseline silently passes regressions | `sha256` integrity hash over canonicalized metrics object; fail-closed exit `2` on mismatch |

## New Tests Required

- `tests/scripts/test-metric-gate.mjs`: pass, abs/pct regression fail, hard_min/hard_max fail, missing metric fail, NaN/null fail, baseline hash tamper exit 2, symlink/traversal exit 2, `freeze` round-trip + `--force` check, `--json` output.
- `tests/scripts/test-experiment-ledger.mjs`: append/read round-trip, verdict validation, secret rejection fail-closed, line >2048B rejection, symlink refusal (`.sdlc` & file), malformed-line skip, `summarizeForContext` maxChars + kept/dead_end formatting + empty file → `''`, CLI `log`/`summary`/`list --dead-ends`.
- Extend `tests/opencode/test-compaction-hook.mjs`: experiment ledger injected as separate part (does NOT inflate awareness part); absent ledger returns `[]`; symlinked ledger ignored.
- Extend `tests/opencode/test-v2-brain.mjs`: `checkContextBudget` returns `null` below 180k, `warn` at 180k–239k, `handoff` at `>= 240k`; V2 `context` hook stays clean below threshold and fails open on hostile inputs.

## Acceptance Criteria & Verification

- [ ] All 4 deliverables (`A1`–`A4`) implemented with zero new npm dependencies.
- [ ] `npm run verify` passes 100% (`56 skills, 0 failures`, all existing + new tests green).
- [ ] `npm run eval` exits `0` (44 probes listed, zero spend).
- [ ] `getBootstrapContent()` byte length stays `<= 5,116` bytes (ideally still `5,087`).
- [ ] `checkAgentPathScope` and `checkReviewerBash` remain unwired in V1/V2 tool hooks.
- [ ] `research-protocol/SKILL.md` `<= 160` lines (`wc -l`).
- [ ] `tests/scripts/test-switch-muscle.mjs` passes with `9` target files.
- [ ] Committed cleanly and `npm run install:global` reports `dirty: false`.
