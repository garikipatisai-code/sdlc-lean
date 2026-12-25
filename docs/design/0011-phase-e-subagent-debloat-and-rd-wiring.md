# 0011 — Phase E: Subagent Debloat, OpenCode 2.6.7 Context Fix & R&D Wiring

**Status:** Draft — ready for execution in a fresh Antigravity session (Helium)  
**Date:** 2026-12-25  
**Base commit:** `3feb917` on `main` (`sdlc-lean`, global install `dirty: false`, runtime pin `opencode-go/iceman-contributor-free`)  
**Companion invariants:** [0006-frontier-rd-roadmap.md](0006-frontier-rd-roadmap.md) (zero deps, V1+V2 compat, fail-open, `POOL.length === 1`, bootstrap `<= 5116` B, `orchestrator.md <= 16384` B, never auto-spend, never open/print `.env` or private keys)

---

## 1. Telemetry Motivation (Live OpenCode `2.6.7` Sessions)

Measured across 3 consecutive `epistemic-sheaf-hdc` workstreams on OpenCode `2.6.7`:

| Metric | WS 13.3a (`ses_d547c8c2`, old) | WS 14.1 (`ses_d53ec3fd`, mid) | WS 14.2 (`ses_d529fef5`, fresh daemon) |
|---|---|---|---|
| Root peak single-turn context | `547,314` | `250,191` | **`198,178`** (`< 200k`) |
| Root un-cached `input` tokens | `34,117,537` | `1,116,329` | **`467,334`** (`-98.6%`, `73×` cheaper) |
| Root direct `read`/`grep`/`glob` | `117` (`77` pre-subagent) | `13` | **`5`** (`4 read`, `1 grep`) |
| Max child resumes | `5` (`u=6`) | `2` (nudge fired & obeyed) | **`2`** |
| Repo shell file-writes | `17` | `11` | **`0`** (`100%` `write`/`edit`) |
| Post-edit `py_compile` | `0` | `5` workers | **`6 / 6`** edit workers |

Five concrete gaps remain:

1. **#1 Cost Leak — `5×–6.3×` Turn-1 subagent schema bloat (`P0`):**
   - `orchestrator.md` leaves `execute` open, so OpenCode `2.6.7` enables CodeMode (`22,073` Turn-1 tokens).
   - `planner.md` denies `execute` **and** `"*_*"`, starting at **`16,140`** Turn-1 tokens.
   - The other 8 subagents deny `execute` while only denying 4 MCP prefixes (`rea_*`, `bash_*`, `tui_*`, `playwright_*`). OpenCode disables CodeMode when `execute` is denied and injects full JSON schemas for every remaining MCP server (`gemini-notebook-mcp` 40 tools, `epistemic-sheaf` 10 tools).
   - Result: MUSCLE workers jumped from `~16k` → **`~80,000`** Turn-1 tokens; paid BRAIN reviewers (`code-reviewer` R1+R2, `security-reviewer` R1+R2) started at **`~101,600` un-cached tokens on every spawn** (`832,641` un-cached BRAIN input tokens across 4 short reviewer runs = **`1.78×`** the entire 112-minute `orchestrator` = **`64%`** of paid BRAIN input in WS 14.2).
2. **Full-file reviewer re-reads (`P1`):**
   - In WS 14.2, `code-reviewer` read `~247 KB` of whole 3,700-LOC files in Round 1 and **`~250 KB` again in Round 2** just to verify 6 targeted fixes.
3. **MUSCLE ergonomics & Linux `sg` false positive (`P2`):**
   - `_detectPathCli('sg', 'cli:ast-grep')` in `.opencode/plugins/sdlc-lean.js:528` matched `/usr/bin/sg` (Linux `shadow-utils` `setgroups`/`newgrp`), falsely advertising `cli:ast-grep`.
   - 4/5 explorers skipped `code-outline.mjs` and ran `13–51` `nl -ba | sed -n` or `rg` shell calls (`rg` missing from `~/.local/bin`, though cached at `~/.cache/opencode/bin/rg`).
   - Both `test-writer` (`ses_d5297348`, 48 steps / 35m writing a 969-LOC test file) and `implementer` (`ses_d53e2706`) burned an ~80k turn on `Invalid arguments: - path: Missing key` (passing `filePath` instead of `path`).
   - `verifier` (`ses_d52646ef`) accidentally launched a duplicate concurrent 45-minute `--live` eval after a wait boundary and had to `kill` it.
   - `ruff` (`~/.local/bin/ruff`, `<15ms`) is installed locally and catches undefined names (`F821`) that `py_compile` misses.
4. **Unwired R&D helpers, OpenCode `2.6.7` `session.context` mismatch & manual 429 rotation (`P3`):**
   - `metric-gate.mjs` and `experiment-ledger.mjs` had **`0`** live invocations across WS 13.3a, 14.1, and 14.2 because `orchestrator` loads `autonomous-loop`, whereas those scripts were only cited in `research-protocol`.
   - On OpenCode `2.6.7`, `/api/session/{sessionID}/context` SDK wrapper unwraps `.data` and returns `Session.Message.Info[]` directly (a bare `Array`), and message records use `type: "user"` (not `role: "user"`). `sdlc-lean.js` checked `lookup?.data?.messages ?? lookup?.messages` and `m?.role === 'user'`, so `ctx.session.hook('prompt')` (Turn-1 bootstrap + `~/.local/state/sdlc-lean/status.json`) and fallback `context` lookups bailed out silently.
   - `recordCooldownOnFailure` logs a manual rotate hint on `429`/provider errors; adding opt-in `"auto_rotate_on_429": true` enables automatic symlink-safe rotation to slot 2 (`opencode-go/beam-contributor#max`) with zero manual intervention and zero auto-spend.
5. **Local PC capability gaps (`P4`):**
   - `rg` is cached at `~/.cache/opencode/bin/rg` but missing from `~/.local/bin`; `@ast-grep/cli` and `pyright` are missing.
   - `colab-mcp` crashes 3× every OpenCode boot on Python `3.14` wheels (`pyyaml`/`diskcache`) while `/usr/bin/python3.12` is installed locally.

---

## 2. Pillar P0 — Uniform `"*_*"` MCP Schema Debloat Across All 9 Subagents

### Scope
Edit frontmatter `permissions:` in these **8** subagents (note `planner.md` already ends with `"*_*"` deny):
- `.opencode/agents/code-reviewer.md`
- `.opencode/agents/security-reviewer.md`
- `.opencode/agents/explorer.md`
- `.opencode/agents/implementer.md`
- `.opencode/agents/test-writer.md`
- `.opencode/agents/debugger.md`
- `.opencode/agents/verifier.md`
- `.opencode/agents/researcher.md`

**Do NOT modify `orchestrator.md` permissions.** `orchestrator.md` MUST keep `execute` open (for domain MCP servers via CodeMode) and keep its trailing 4 rules (`rea_*`, `bash_*`, `tui_*`, `playwright_*`).

### Exact Change
In each of the 8 subagent files, replace the trailing 4 MCP rules:
```yaml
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
```
with:
```yaml
  - action: "*_*"
    resource: "*"
    effect: deny
```

Built-in OpenCode tools (`read`, `write`, `edit`, `grep`, `glob`, `shell`, `webfetch`, `websearch`) have no `_` in their action names and stay unaffected; every `<server>_<tool>` MCP schema is stripped.

**Expected impact:** Turn-1 subagent context drops from `~80k` (MUSCLE) and `~101.6k` (BRAIN critics) to `~16k` — saving **`~60–70%` of paid BRAIN reviewer input tokens** and **`~15M` cached MUSCLE tokens per workstream**.

### Test Updates (`tests/opencode/test-agent-permissions.mjs`)
- Update exact `rules(permissions)` assertions for `explorer.md`, `verifier.md`, and `test-writer.md` (trailing 4 rules → single `{ action: '*_*', resource: '*', effect: 'deny' }`).
- Update `'all sdlc-lean agents deny rea_* MCP tools; orchestrator denies execute-nested command surfaces'`:
  - `orchestrator`: assert final 4 rules match `expectedNested` (`rea_*`, `bash_*`, `tui_*`, `playwright_*`).
  - All 9 `WORKERS`: assert final rule is `{ action: '*_*', resource: '*', effect: 'deny' }` and no redundant `rea_*` rule remains.

---

## 3. Pillar P1 — Scoped Diff-Hunk Read Discipline for BRAIN Critics

### `.opencode/agents/code-reviewer.md` & `.opencode/agents/security-reviewer.md`
Preserve every string pinned by `tests/opencode/test-brain-judge-guarantees.mjs`:
- `max 3 critic-fix rounds`
- `Round 2+: verify prior findings + regressions only`
- `CRITICAL`/`HIGH` `block`
- `steps: 24` and all `deny` rules (`edit`, `shell`, `task`, `subagent`, `execute`, `"*_*"`).

Add a concise **Scoped Read Budget** bullet under `Convergence`:
- Round 1: read `offset`/`limit` windows (`±60` lines around diff hunks) and `grep` direct callers/sinks — never read whole `>400`-LOC files end-to-end.
- Round 2+: read **only** the delta diff and touched line ranges for prior findings (`<= 5` targeted reads).

### `.opencode/agents/orchestrator.md`
**Hard cap:** strictly `<= 16384` bytes (currently `16,252` B — target `<= 16,300` B by trimming redundant words elsewhere in prose while keeping all regex/literal anchors intact in `test-model-routing.mjs`, `test-agent-permissions.mjs`, `test-brain-judge-guarantees.mjs`, and `test-large-file-stall.mjs`).

Add concise guidance (net-neutral/negative byte delta):
1. Round 2+ critic briefs pass delta diff + prior finding IDs only.
2. Split `>350`-LOC new test suites across 2 `test-writer` dispatches.
3. Never pipe allowlisted shell commands (e.g., no `| head`).

---

## 4. Pillar P2 — MUSCLE Ergonomics, `ruff` Syntax Gate, Single-Flight Guard & `ast-grep` Fix

### `.opencode/agents/explorer.md` (keep `steps: 18`)
- Replace `(or \`sg\` when \`cli:ast-grep\` is available)` with `(or \`ast-grep\` when \`cli:ast-grep\` is available — never bare \`sg\`, which is Linux setgroups)`.
- Tighten workflow: on `>400`-LOC files run `node ~/.config/opencode/scripts/code-outline.mjs outline|anchor|slice <rel-path>` first, then built-in `read` (`path`, `offset`, `limit`), `grep`, and `glob` — avoid multi-call `nl -ba | sed -n` loops in `shell`.

### `.opencode/agents/implementer.md` (keep `steps: 32`) & `.opencode/agents/test-writer.md` (keep `steps: 20`)
Preserve all pinned strings (`No shell file-writes`, `sed -i`, `bounded`/`offset`/`limit`/`max 2-3 reads`, `40%`, `requires_clarification`, `production edits` → `implementer`).
- Add V2 tool-argument reminder: pass `path` (not `filePath`) to `read`/`write`/`edit`.
- Upgrade Fast syntax check for `.py`: run `ruff check --select E9,F63,F7,F82 <file>` when `ruff` is on `PATH` (catches undefined names `F821` and broken imports in `<15ms`), falling back to `python3 -m py_compile <file>` (keep `node --check <file>` for `.js`/`.mjs`).

### `.opencode/agents/verifier.md` (keep `steps: 20`)
- Add **Single-Flight Long Command Guard**: before re-launching any benchmark/eval expected to take `>60s` after a wait or stream boundary, check `pgrep -af <script>` and output artifact mtime first — never spawn a duplicate concurrent benchmark.

### `.opencode/plugins/sdlc-lean.js` (line `528`)
- Change:
  ```js
  const sgPresent = _detectPathCli('sg', 'cli:ast-grep');
  ```
  to:
  ```js
  const sgPresent = _detectPathCli('ast-grep', 'cli:ast-grep');
  ```
  so `/usr/bin/sg` (`shadow-utils` `newgrp`) never produces a false positive.
- Add unit test in `tests/opencode/test-mcp-capabilities.mjs`: with a temp `PATH` containing only an executable `sg`, `autoDetectCapabilities()` must NOT register `cli:ast-grep`; with an executable `ast-grep`, it MUST register `cli:ast-grep`.

---

## 5. Pillar P3 — R&D Loop Wiring, OpenCode `2.6.7` `session.context` Fix & Opt-In `auto_rotate_on_429`

### 5.1 Wire `metric-gate.mjs` & `experiment-ledger.mjs` into `autonomous-loop`
- `.opencode/skills/autonomous-loop/SKILL.md` (`## Loop` step 5, `Verify`): add a concise 2-line empirical R&D rule: when tasks emit quantitative benchmark/eval metrics, `verifier` runs `node ~/.config/opencode/scripts/metric-gate.mjs check` (if `.sdlc/baseline-metrics.json` exists) and logs outcomes via `node ~/.config/opencode/scripts/experiment-ledger.mjs log ...` so `.sdlc/experiments.jsonl` survives compaction and session handoffs.
- `docs/research/falsification-checklist.md`: add 1 line documenting `uv pip install hypothesis z3-solver` inside project R&D virtualenvs for Layer 2–3 counterexample/invariant checks.

### 5.2 OpenCode `2.6.7` `session.context` & `Session.Message.Info` Fix (`.opencode/plugins/sdlc-lean.js`)
Add internal helpers near `checkContextBudget` / `countRootReconCalls`:
```js
const _extractContextMessages = (lookup) => {
  if (Array.isArray(lookup)) return lookup;
  if (Array.isArray(lookup?.data)) return lookup.data;
  const nested = lookup?.data?.messages ?? lookup?.messages;
  return Array.isArray(nested) ? nested : null;
};
const _isUserMessage = (m) => Boolean(
  m && (m.type === 'user' || m.role === 'user' || m.info?.role === 'user' || m.info?.type === 'user'),
);
```
- Replace `lookup?.data?.messages ?? lookup?.messages` with `_extractContextMessages(lookup)` in **both** `ctx.session.hook('prompt')` and `ctx.session.hook('context')`.
- Replace `m?.role === 'user' || m?.info?.role === 'user'` with `_isUserMessage(m)` in **both** `ctx.session.hook('prompt')` and `countRootReconCalls`.
- Keep V1 4-hook shape and fail-open behavior unchanged.

**Tests (`tests/opencode/test-v2-brain.mjs`):**
- Bare-array `session.context` returning `[]` on Turn 1 → injects bootstrap and updates `status.json`.
- Bare-array `session.context` returning `[{ type: 'user', text: 'hi' }]` on Turn 2 → skips bootstrap injection.
- `{ data: [{ type: 'assistant', tokens: { input: 205000, output: 100 } }] }` in `context` hook → triggers `checkContextBudget` handoff nudge.
- `countRootReconCalls` resets its window on `{ type: 'user' }` (`Session.Message.Info` shape).

### 5.3 Opt-In `auto_rotate_on_429` (`sdlc-lean.js`, `rotate-muscle.mjs`, `switch-muscle.mjs`)
- **`loadRuntimeMusclePool`** (`.opencode/plugins/sdlc-lean.js:3188–3251`):
  - If `parsed.auto_rotate_on_429 !== undefined && typeof parsed.auto_rotate_on_429 !== 'boolean'`, return `null` (strict all-or-nothing validation).
  - If `parsed.auto_rotate_on_429 === true`, set `out.auto_rotate_on_429 = true`.
- **`scripts/rotate-muscle.mjs`** (`rotateRuntimeMuscle`) & **`scripts/switch-muscle.mjs`** (`--auto-rotate` / `--no-auto-rotate` flags on `--runtime`):
  - Preserve `auto_rotate_on_429: true` whenever rewriting `muscle-pool.json`.
- **`recordCooldownOnFailure(event, root, env = process.env)`** (`.opencode/plugins/sdlc-lean.js:2951`):
  - After writing the 5-minute `OPEN` cooldown row and resolving `nextSlot`:
    - If `nextSlot` is truthy **AND** `rt?.auto_rotate_on_429 === true` **AND** `(env !== process.env || !process.execArgv.includes('--test'))`:
      - Synchronously, zero-spawn, symlink-safely (`lstatSync` + `O_NOFOLLOW` + temp file + atomic rename; `0o600` for `muscle-pool.json`; preserve existing mode for `agents/*.md`), update `model: <nextSlot>` in `<cfgDir>/agents/{explorer,implementer,test-writer,debugger,verifier}.md` (skipping missing files, refusing symlinks or non-single `model:` frontmatter matches) and update `muscle-pool.json` (`active_index`, `rotated_at`, preserving `auto_rotate_on_429: true`).
      - Log `[sdlc-lean] cooldown recorded for ${failedId}; auto-rotated MUSCLE pin -> ${nextSlot}`.
      - Return `{ handled: true, cooledUntil: cooldownUntil, escalated: true, rotatedTo: nextSlot }`.
    - Fail-open: if auto-rotation throws for any reason (e.g., symlink target, permission error), keep the cooldown recorded, emit the manual `rotate-muscle.mjs` hint, and return `{ handled: true, cooledUntil: cooldownUntil, escalated: true }`.
  - Keep `recordCooldownOnFailure` strictly free-only (never auto-spend / never touch paid models).

**Tests (`tests/scripts/test-muscle-runtime-pool.mjs`):**
- Pass a temp `XDG_CONFIG_HOME` `env` into `recordCooldownOnFailure(event, root, env)` to verify:
  1. `auto_rotate_on_429` absent or `false` → cooldown written, `agents/*.md` untouched, no `rotatedTo`.
  2. `auto_rotate_on_429: true` → rotates `slot1 → slot2` atomically across `agents/*.md` and `muscle-pool.json`, sets `rotatedTo: slot2`, preserves `auto_rotate_on_429: true` and `0o600` mode.
  3. Symlinked `agents/implementer.md` → refused fail-open without throwing, cooldown still recorded.
  4. `rotateRuntimeMuscle` preserves `auto_rotate_on_429: true`.

---

## 6. Pillar P4 — Local PC Capability Setup & Global Activation

All installs are **user-space only (no `sudo`)** and **never print secrets/tokens**:

1. **Expose cached `ripgrep` on `PATH`:**
   ```bash
   ln -sf ~/.cache/opencode/bin/rg ~/.local/bin/rg && rg --version
   ```
2. **Install `ast-grep` and `pyright` globally in user-space Node:**
   ```bash
   npm install -g @ast-grep/cli pyright && ast-grep --version && pyright --version
   ```
   (Verify `which ast-grep` and `which pyright`; confirm `sdlc-lean.js` `autoDetectCapabilities()` now detects `cli:ast-grep` via `ast-grep`, not `/usr/bin/sg`.)
3. **Fix `colab-mcp` Python `3.14` wheel crash in `~/.config/opencode/opencode.jsonc`:**
   - Surgically insert `"--python", "3.12",` right after `"/home/appusai/.local/bin/uvx",` inside `"colab-mcp".command` **only**.
   - Preserve all comments, formatting, other servers, and file permissions.
   - **Never print or log the contents of `opencode.jsonc`.**
4. **Enable `"auto_rotate_on_429": true` in `~/.config/opencode/muscle-pool.json`:**
   - Atomic `0o600` update keeping `active_index: 0`, slot 0 `opencode-go/iceman-contributor-free`, slot 1 `opencode-go/beam-contributor#max`.

---

## 7. Verification, Commit & Global Install Gate

1. `npm run verify` → `56` skills / `0` failures, `1008+` tests / `0` failures.
2. `npm run eval` → dry run, `44` probes, exit `0`.
3. Byte caps:
   - `getBootstrapContent()` `<= 5116` B
   - `.opencode/agents/orchestrator.md` `<= 16384` B
4. Commit cleanly on `main` (include `docs/design/0011-phase-e-subagent-debloat-and-rd-wiring.md` + all Phase E changes; do NOT push unless asked).
5. Run `npm run install:global` and confirm:
   - `~/.config/opencode/.sdlc-lean-install.json` has `dirty: false` and the new commit SHA.
   - `runtime-pin opencode-go/iceman-contributor-free` and `"auto_rotate_on_429": true` are preserved.
   - All 9 installed subagents end with `"*_*"` deny (while `orchestrator.md` keeps `execute` open).
6. Smoke-check `autoDetectCapabilities()` detects `cli:ast-grep` pointing to the real `ast-grep` binary (not `/usr/bin/sg`).
7. Remind user to restart `opencode serve --service` once any active session reaches a safe point so the new `sdlc-lean.js` loads (agent markdown changes hot-reload immediately via `agent.updated`).
