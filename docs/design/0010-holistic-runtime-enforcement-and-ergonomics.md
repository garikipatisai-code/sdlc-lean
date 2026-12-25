# 0010 — Phase D: Holistic Runtime Enforcement & Ergonomics

Status: **design ready** (ready for build on Helium XHigh in a clean session)  
Date: 2026-12-24  
Parent roadmap: [0006-frontier-rd-roadmap.md](0006-frontier-rd-roadmap.md)  
Baseline commit: `9b8247b` (`main`, global install clean, `npm run verify` 994/994 green)  
Estimated scope: 1 new script (`scripts/rotate-muscle.mjs`), edits to `sdlc-lean.js`, `switch-muscle.mjs`, `install-global.mjs`, 9 agent files (`orchestrator.md`, `explorer.md`, `implementer.md`, `test-writer.md`, `debugger.md`, `researcher.md`, `planner.md`, `verifier.md` — `code-reviewer.md`/`security-reviewer.md` already have `execute "*" deny`), `docs/research/falsification-checklist.md`, `.opencode/skills/research-protocol/SKILL.md`, and 6 test files.

## Context & Evidence (Live Session `ses_d547c8c23f` — `epistemic-sheaf-hdc`, WS 13.3a)

The first live OpenCode session started after `9b8247b` (`04:44:08 → 04:53:02 UTC`, `deepseek-v4.1-flash#max` root + `beam-contributor#max` workers) confirmed key wins from Phases A–C:
- **Zero `general` escapes** (V2 `subagent` allowlist held).
- **Zero child `using-sdlc-lean` reloads** (subagent `> Core seam:` rewording worked).
- **Zero git denials** (`git diff --stat`, `git branch --show-current`, `git status --short`, `git log --oneline -5` all passed).
- **`verifier` adopted immediately** for read-only baseline RED + metrics.

It also exposed **6 systemic gaps** that prompt-only tweaks cannot fix reliably:

| # | Gap | Live Evidence (`ses_d547c8c23f`) | Root Cause | Solved By |
|---|---|---|---|---|
| 1 | Root `orchestrator` context bloat | Hit **235,669 input tokens in 8 min** before `implementer` even started (56 `read` + 23 `grep` + 8 `glob`, 0 `explorer` spawns) | `checkContextBudget(messages)` under-counts OpenCode V2 tokens by ~10× (ignores assistant `tokens` and `part.state.content`); no root recon-delegation nudge | **Pillar 1** |
| 2 | `test-writer` shell-write bypass & step burn | `ses_d5476ccaef` ran **31 `shell` calls (10 file writes, 0 `edit`/`write`)**, wrote 8 `/tmp` scratchpad probes, and hit step 20 with 0 test file created | `No shell file-writes` + `Budget-First Edit Guard` missing from `test-writer.md`; `parseBashWriteTargets` has a latent `tee` bug (`/\\s+/`) and ignores inline Python/Node writes | **Pillar 4** |
| 3 | Repo-only script paths break cross-repo | Neither `orchestrator`, `explorer`, nor `verifier` invoked `code-outline.mjs` or `metric-gate.mjs` on `epistemic-sheaf-hdc` | Agent/doc prompts cite relative `node scripts/...`, which only exists inside `sdlc-lean` (installed copies live at `~/.config/opencode/scripts/...`) | **Pillar 3** |
| 4 | Runtime MUSCLE pool disconnected from OpenCode dispatch | Subagents still dispatched on `beam-contributor#max` | Writing `~/.config/opencode/muscle-pool.json` does not sync `model:` in `~/.config/opencode/agents/*.md`, which is what OpenCode reads at dispatch | **Pillar 2** |
| 5 | Root redundant skill load & `execute` probe; subagents lack `execute` deny | `orchestrator` spent 1 turn loading `using-sdlc-lean` and 1 turn calling `execute` (`search("edit write file patch bash python shell")`) | `orchestrator.md` `> Core seam:` lacked `"do not call skill"`; 6 subagents (`explorer`, `implementer`, `test-writer`, `debugger`, `researcher`, `planner`) lack explicit `execute "*" deny` | **Pillars 1 & 4** |
| 6 | Unrelated host warning | `colab-mcp` failed to boot 3× (`diskcache`/`pyyaml` wheel invalid metadata) | Corrupted `uv` cache outside `sdlc-lean` (`uv cache clean` fixes it) | Out of scope |

## Goal

Close every remaining runtime enforcement and cross-repo ergonomics gap in one cohesive phase so low-cost **BRAIN** + free **MUSCLE** runs stay lean, in-bounds, and fast on **any** repository:
1. **Pillar 1** — Accurate OpenCode V2 token accounting + root recon-delegation nudge (`sdlc-lean.js` + `orchestrator.md`).
2. **Pillar 2** — End-to-end runtime MUSCLE pool activation + 1-command rotation (`switch-muscle.mjs` + `scripts/rotate-muscle.mjs` + `sdlc-lean.js`).
3. **Pillar 3** — Portable `~/.config/opencode/scripts/...` paths across all agent/doc prompts (zero repo-only path rot).
4. **Pillar 4** — Runtime shell-write parser hardening (`tee` bugfix + inline Python/Node write extraction), `execute "*" deny` on all 9 subagents, and full `test-writer.md` edit/budget guards.

## Non-goals

- Do **NOT** add bytes to `getBootstrapContent()` (stays **5,087 B**, `<= 5,116 B`).
- Do **NOT** exceed `16,384 B` in `.opencode/agents/orchestrator.md` (currently **15,694 B** → target **~15,950 B**).
- Do **NOT** deny `execute` on `orchestrator.md` (needed for configured domain MCP servers like `epistemic-sheaf`).
- Do **NOT** wire `checkAgentPathScope` or `checkReviewerBash` into V1/V2 tool hooks (pinned unwired by existing tests).
- Do **NOT** change static `POOL` length (`=== 1`).
- Do **NOT** touch the host `uv` cache / `colab-mcp`.

## Architecture Flow

```mermaid
flowchart TD
  subgraph P1["Pillar 1: Context & Recon Guard"]
    V2C["V2 ctx.session.hook('context')"] --> CB["checkContextBudget(messages)\nTier 1: number | Tier 2: msg.tokens\nTier 3: char/4 incl. part.state"]
    V2C --> RC["countRootReconCalls(messages)\n>=15 read/grep/glob w/o explorer"]
    CB -- ">=140k warn / >=200k handoff" --> SYS["event.system note"]
    RC -- "root only (skip child)" --> SYS
  end

  subgraph P2["Pillar 2: Runtime Pool Activation & Rotation"]
    SM["switch-muscle.mjs --runtime --pool ..."] --> MP["~/.config/opencode/muscle-pool.json (0o600)"]
    SM --> SA["syncInstalledMuscleAgents(cfgDir, activePin)\nupdates ~/.config/opencode/agents/*.md only"]
    CD["429 / provider-error\nrecordCooldownOnFailure"] --> LOG["logs next healthy slot +\nrotate-muscle command"]
    RM["~/.config/opencode/scripts/rotate-muscle.mjs"] --> MP
    RM --> SA
  end

  subgraph P4["Pillar 4: Shell-Write & Subagent Sealing"]
    PB["parseBashWriteTargets(cmd)\nfix tee /\\s+/ + py open/Path + node writeFile"] --> SG["checkSpecGate"]
    SUB["All 9 subagents: execute '*' deny\ntest-writer: No shell file-writes + 40% guard"]
  end
```

---

## Pillar 1 — Accurate OpenCode V2 Token Accounting & Root Recon Guard

### 1.1 Upgrade `checkContextBudget` (`.opencode/plugins/sdlc-lean.js`)
Tighten default thresholds for low-cost BRAIN models (`deepseek-v4.1-flash`):
- `warnTokens = 140000` (was `180000`)
- `hardTokens = 200000` (was `240000`)
- Keep explicit `{ warnTokens, hardTokens }` overrides supported.

Token resolution order (fail-open, never throws):
1. **Tier 1 (Direct numeric `input`):** If `typeof input === 'number'` and `Number.isFinite(input) && input >= 0`, use it directly.
2. **Tier 2 (Exact V2 assistant telemetry):** If `Array.isArray(input)`, scan every message for token metadata at `msg.tokens`, `msg.info?.tokens`, and `msg.metadata?.tokens`. Compute `size = (tok.input || 0) + (tok.cache?.read || 0) + (tok.output || 0)` (only when finite and `> 0`) and track the maximum `size` across the conversation. If `maxReported > 0`, use `maxReported` directly (matches `opencode.db` ground truth!).
3. **Tier 3 (Full char/4 fallback):** Only when no assistant `tokens` metadata is present, sum string lengths (each field capped at **200,000 chars** per part so huge payloads never stall) across:
   - `msg.content`, `msg.text`
   - `part.text`, `part.reasoning`
   - `part.state?.input`, `part.state?.content`, `part.state?.output` (if non-string object/array, `JSON.stringify` inside `try/catch`, capped at 200,000 chars)
   - Also support `msg.content` array parts using the same extraction.
   - Return `Math.ceil(totalChars / 4)`.

### 1.2 Add `countRootReconCalls` (`.opencode/plugins/sdlc-lean.js`)
Export pure helper:
```js
export const countRootReconCalls = (messages, { warnAt = 15 } = {}) => { ... };
```
Rules:
- Fail-open: return `null` on non-array input or invalid `warnAt` (`!Number.isFinite(warnAt) || warnAt < 1`).
- Find the index of the **last `user` message** (`msg.role === 'user' || msg.info?.role === 'user'`). Scan messages from that index forward (or from index `0` if none exists).
- Within that window, inspect tool parts (`part.type === 'tool'` or having `part.name` + `part.state`):
  - If any tool call is `subagent` or `task` targeting `explorer` (`input.agent === 'explorer' || input.subagent_type === 'explorer'`), return `null` (delegation already happened!).
  - Count tool calls whose name is `'read'`, `'grep'`, or `'glob'`.
- If `count >= warnAt`, return:
  ```js
  {
    count,
    message: `[sdlc-lean] root recon high (${count} read/grep/glob calls without explorer): delegate file mapping and anchors to explorer using ~/.config/opencode/scripts/code-outline.mjs to protect BRAIN context.`,
  }
  ```
- Otherwise return `null`.

### 1.3 Wire into V2 `ctx.session.hook('context')`
- Reuse the already-fetched `budgetInput` `messages` array (zero extra `ctx.session.context()` RPC calls!).
- Run `countRootReconCalls(messages)` **only for root sessions**: skip when `typeof ctx.session.get === 'function' && (await isChildSession((id) => ctx.session.get({ sessionID: id }), sessionID))`.
- Never throw; never touch `getBootstrapContent()`.

### 1.4 Update `.opencode/agents/orchestrator.md` (Stay `<= 16,384 B`!)
Current size is `15,694 B` (~690 B headroom). Apply these 3 compact edits (~250 B net):
1. Line 139 `> Core seam:`:
   ```markdown
   > Core seam: shared core lives in `using-sdlc-lean` (already loaded in bootstrap — do not call `skill` to load it).
   ```
2. Add 1-line root recon budget right after `Subagents:` (or inside `### Large-file & Zero-Edit rules`):
   ```markdown
   - Root recon budget: <=5 direct reads/greps in root; delegate multi-file or >400-LOC mapping to `explorer` with `node ~/.config/opencode/scripts/code-outline.mjs outline|anchor`.
   ```
3. Under `## Terminal command policy`, add 1 line:
   ```markdown
   - Never use `execute` to search for or invoke shell/edit/file tools (use `execute` only for configured domain MCP servers).
   ```

---

## Pillar 2 — End-to-End Runtime MUSCLE Pool Activation & 1-Command Rotation

### 2.1 Why
OpenCode dispatches subagents from the `model:` frontmatter in `~/.config/opencode/agents/{explorer,implementer,test-writer,debugger,verifier}.md`. Updating only `muscle-pool.json` leaves OpenCode pinned to the old model until those installed files are synced.

### 2.2 Upgrade `scripts/switch-muscle.mjs`
- Export `MUSCLE_AGENT_FILES = Object.freeze(['explorer.md', 'implementer.md', 'test-writer.md', 'debugger.md', 'verifier.md'])`.
- Export `syncInstalledMuscleAgents(cfgDir, activePin)`:
  - Validates `cfgDir` is absolute and non-empty; checks `<cfgDir>/agents` exists and is a non-symlink directory (if missing, returns `{ updated: [], skipped: true }` cleanly).
  - For each file in `MUSCLE_AGENT_FILES`:
    - Skip if missing (`ENOENT`).
    - Reject symlinks or non-regular files (`lstatSync`).
    - Read via `O_RDONLY | O_NOFOLLOW`, replace the single `^model:\s*\S+$` frontmatter line with `model: ${activePin}` (fail-closed if 0 or >1 matches), write atomically via temp file (`O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW`) + `renameSync` (preserving existing file mode or `0o644`).
    - **Never modifies tracked git files.**
- In `switchMuscle({ runtime: true, ... })`:
  - Call `syncInstalledMuscleAgents(path.dirname(runtimePath), parsedSlots[0].pin)` by default unless `options.syncAgents === false` (CLI flag `--no-sync-agents`).
  - Include `active_index: 0` in the written `muscle-pool.json` record and return `syncedAgents` in the result object.
- Add `--rotate` / `--next` CLI flag delegating to `rotateRuntimeMuscle` from `scripts/rotate-muscle.mjs`.

### 2.3 New Standalone Script: `scripts/rotate-muscle.mjs`
Zero dependencies (Node builtins only), installed globally to `~/.config/opencode/scripts/rotate-muscle.mjs`.
- CLI:
  ```text
  node ~/.config/opencode/scripts/rotate-muscle.mjs [--root <repo>] [--failed <id>] [--dry-run] [--json]
  ```
- Export `rotateRuntimeMuscle({ root = process.cwd(), failedId, env = process.env, dryRun = false } = {})`:
  1. Resolve `runtimePath = resolveRuntimePoolPath(env)` and load `rt = loadRuntimeMusclePool(env)` (if `null`, exit `2` with clear setup hint pointing to `npm run switch:muscle -- --runtime --pool ...`).
  2. Determine `currentPin`: explicit `failedId` if provided, else read `model:` from `<cfgDir>/agents/implementer.md` (fallback `rt.pins[rt.active_index ?? 0]` or `rt.pins[0]`).
  3. Call `resolveNextFreeLink(rt.pins, currentPin, { root, cooldownDir: path.join(path.resolve(root), '.sdlc') })` — skips any slot currently cooling down in `<root>/.sdlc/cooldowns.jsonl`.
  4. If `nextPin === null`: leave all files untouched, return `{ ok: false, reason: 'all-cooling', currentPin, nextPin: null }` (CLI prints `all free MUSCLE slots cooling — escalate (never auto-paid)` and exits `1`).
  5. If `nextPin` exists and `!dryRun`:
     - Call `syncInstalledMuscleAgents(path.dirname(runtimePath), nextPin)`.
     - Atomically update `muscle-pool.json` (`active_index`, `rotated_at`, preserving all validated fields and `0o600` mode).
  6. Return `{ ok: true, currentPin, nextPin, dryRun, runtimePath, syncedAgents }` (CLI prints `rotated: <currentPin> -> <nextPin>` or JSON with `--json` and exits `0`).
- **Import layout resilience:** Load plugin helpers from sibling `../plugins/sdlc-lean.js` (global install layout) first, then `../.opencode/plugins/sdlc-lean.js` (repo layout) — same dual-layout pattern as `loadExperimentLedger`!

### 2.4 Wire `recordCooldownOnFailure` (`.opencode/plugins/sdlc-lean.js`)
When a `429` / provider-error cooldown record is written:
- Fail-open: compute `nextSlot = resolveNextFreeLink(resolveEffectivePool(POOL, process.env), failedId, { root })`.
- Log one concise stderr/console notice:
  - If `nextSlot`: `[sdlc-lean] cooldown recorded for ${failedId}; run: node ~/.config/opencode/scripts/rotate-muscle.mjs (next: ${nextSlot})`
  - Else: `[sdlc-lean] cooldown recorded for ${failedId}; all free MUSCLE slots cooling — escalate (never auto-paid)`
- Preserve existing return shape (add `nextSlot` only if callers expect an object, or keep untouched if boolean/void — check callers before editing!).

### 2.5 Operational Runtime Pool Bootstrap Command (Run After Phase D Ships)
```sh
npm run switch:muscle -- --runtime \
  --pool 'opencode-go/subq-savant-1.4-free#max,opencode-go/iceman-contributor-free,opencode-go/beam-contributor#max' \
  --probe-file <probe.json>
```
*(Wait: confirm probe catalog satisfies `cost 0/0`, `tool_call`, `caps proven`; zero tracked git files modified!)*

---

## Pillar 3 — Portable Global Script Paths Everywhere

Replace bare repo-local `node scripts/<helper>.mjs` references with `~/.config/opencode/scripts/<helper>.mjs` so instructions work identically in every repository:

1. `.opencode/agents/orchestrator.md`: `node ~/.config/opencode/scripts/code-outline.mjs outline|anchor`
2. `.opencode/agents/explorer.md`: `node ~/.config/opencode/scripts/code-outline.mjs outline|anchor` (+ prefer `read`/`grep`/`glob` tools over `sed`/`cat` via shell)
3. `.opencode/agents/verifier.md`: `node ~/.config/opencode/scripts/metric-gate.mjs check ...`, `node ~/.config/opencode/scripts/experiment-ledger.mjs log ...` (+ prefer `read`/`grep` tools over `sed -n` via shell)
4. `docs/research/falsification-checklist.md`: update all 3 CLI examples to `node ~/.config/opencode/scripts/{metric-gate,experiment-ledger}.mjs` (add 1-line note: inside `sdlc-lean` repo, `./scripts/...` is the same source file)
5. `.opencode/skills/research-protocol/SKILL.md`: update `## Falsification & metric gates` to reference `~/.config/opencode/scripts/{metric-gate,experiment-ledger}.mjs` (keep `<= 160` lines!)
6. `scripts/install-global.mjs`: add `{ from: 'scripts/rotate-muscle.mjs', to: 'scripts/rotate-muscle.mjs', kind: 'file', key: 'rotateMuscle' }` to `SOURCES`, add `rotateMuscle: 0` to `summary`, and include `rotate-muscle` in the CLI status line.

---

## Pillar 4 — Runtime Shell-Write Hardening & Complete Subagent Least-Privilege

### 4.1 Fix Latent `tee` Bug + Extend `parseBashWriteTargets` (`.opencode/plugins/sdlc-lean.js` lines 885–918)
1. **Bugfix line 900:** change `seg.trim().split(/\\s+/)` → `seg.trim().split(/\s+/)` (the double-escaped backslash previously failed to split `tee -a file.js`!).
2. **Inline script file-write detection** (unambiguous write patterns only; zero false positives on read-only `open('f')` or `open('f', 'r')`):
   - Python `open(...)` with write/append/exclusive/update mode:
     `/\bopen\(\s*(['"])([^'"]+)\1\s*,\s*['"][wax+][^'"]*['"]/g` → capture group 2
   - Python `Path(...).write_text(` / `.write_bytes(`:
     `/\bPath\(\s*(['"])([^'"]+)\1\s*\)\s*\.\s*write_(?:text|bytes)\s*\(/g` → capture group 2
   - Node `writeFile` / `writeFileSync` / `appendFile` / `appendFileSync`:
     `/\b(?:writeFile|appendFile)(?:Sync)?\(\s*(['"])([^'"]+)\1/g` → capture group 2
   - Ignore `'/dev/null'` and deduplicate via `[...new Set(out)]`.
   - Note: `checkSpecGate` already calls `parseBashWriteTargets` on `bash`/`shell` calls whenever `.sdlc/spec-gate.json` is active!

### 4.2 Seal `execute "*" deny` Across ALL 9 Subagents
- Already sealed: `code-reviewer.md`, `security-reviewer.md`, `verifier.md`.
- Add right after `subagent "*" deny` (and BEFORE the trailing 4 `rea_*`/`bash_*`/`tui_*`/`playwright_*` denies):
  - `.opencode/agents/explorer.md`
  - `.opencode/agents/implementer.md`
  - `.opencode/agents/test-writer.md`
  - `.opencode/agents/debugger.md`
  - `.opencode/agents/researcher.md`
- Add right after `subagent "*" deny` (and BEFORE `*_*`) on:
  - `.opencode/agents/planner.md`
- Keep `execute` **open** on `orchestrator.md` (for domain MCP servers like `epistemic-sheaf`).

### 4.3 Harden `.opencode/agents/test-writer.md`
Match `implementer.md`'s discipline (eliminates the `ses_d5476ccaef` 31-shell / 0-edit stall):
- **No shell file-writes:** create/edit tests ONLY with `write`/`edit` tools — never `cat >`, `python3 - <<`, `sed -i`, `tee`, or writing `/tmp` scratchpad probes.
- **Budget-First Edit Guard:** make at most 2–3 targeted reads; make the first `write`/`edit` before consuming 40% of `steps: 20` (step 8); if anchors are missing after 3 reads, STOP and return `requires_clarification`.
- **Fast syntax check:** immediately after writing/editing `.py` / `.js` / `.mjs` / `.ts` test files, run `python3 -m py_compile <file>` or `node --check <file>` before invoking the test runner.

---

## Security & Threat Boundaries

| Boundary | Threat | Mitigation |
|---|---|---|
| `syncInstalledMuscleAgents` → `~/.config/opencode/agents/*.md` | Symlink redirect overwrites arbitrary file | `lstatSync` on dir & target, `O_NOFOLLOW`, regular-file check, atomic tmp+rename, `model:`-only single-match regex |
| `rotate-muscle.mjs` → runtime pool | Unvalidated/paid model written during rotation | Loads exclusively through `loadRuntimeMusclePool` (all-or-nothing allowlist validation) and `resolveNextFreeLink` |
| `parseBashWriteTargets` → spec gate | Inline Python/Node write or `tee -a` bypasses `.sdlc/spec-gate.json` | Fixed `tee` `/\s+/` bug + unambiguous write patterns; read-only `open(f, 'r')` stays unblocked |
| `countRootReconCalls` / `checkContextBudget` | Pathological tool output stalls context hook | Per-field 200k-char cap; fail-open `try/catch`; skipped on child sessions |
| Subagent `execute` tool | Free worker searches/runs MCP tools outside permissions | Explicit `execute "*" deny` on all 9 subagents |

---

## Exact Coupled-Test Inventory & Pitfalls

1. **`tests/opencode/test-agent-permissions.mjs`:**
   - Update `explorer.md` exact permissions array (add `execute "*" deny`).
   - Update `test-writer.md` exact permissions array (add `execute "*" deny`).
   - Update `leaves (V2)` test to assert ALL 9 workers deny `task "*"`, `subagent "*"`, AND `execute "*"`.
   - Assert `orchestrator.md` does NOT deny `execute`, warns `"do not call \`skill\`"` on `Core seam`, states root recon budget, and forbids using `execute` for shell/file tools.
   - Add assertion: NO `.opencode/agents/*.md` cites bare `node scripts/{code-outline,metric-gate,experiment-ledger,rotate-muscle}.mjs` (must use `~/.config/opencode/scripts/...`).
   - Assert `test-writer.md` contains `No shell file-writes`, `40%`, and `py_compile`/`node --check`.
2. **`tests/opencode/test-brain-skills.mjs`:**
   - Bump `planner.md` `cap: 25 → 28` (`+3 lines for V2 execute "*" deny`).
3. **`tests/opencode/test-bash-gate.mjs`:**
   - Add tests for `tee -a outside.js`, `python3 -c "open('outside.py', 'w').write('x')"`, `python3 -c "Path('outside.py').write_text('x')"`, `node -e "fs.writeFileSync('outside.js', 'x')"`, AND benign read-only negative test `python3 -c "open('outside.py', 'r').read()"` → `[]`.
4. **`tests/opencode/test-v2-brain.mjs`:**
   - Update any hardcoded `180000`/`240000` threshold tests to `140000`/`200000` (check existing tests first!).
   - Add tests for Tier-2 assistant `tokens` (`input + cache.read + output`), Tier-3 `part.state.content` fallback, and `countRootReconCalls` (`>= 15` warns, `explorer` dispatch suppresses, child session skipped).
5. **`tests/scripts/test-muscle-runtime-pool.mjs`:**
   - Test `switchMuscle({ runtime: true, pool, ... })` syncing temp `<cfgDir>/agents/*.md` without modifying git-tracked files (and `--no-sync-agents` skipping sync).
   - Test `rotateRuntimeMuscle` rotating `slot1 → slot2 → slot3 → exit 1 (all cooling)` against temp `.sdlc/cooldowns.jsonl` and updating `muscle-pool.json` + installed agents atomically.
6. **`tests/scripts/test-install-global.mjs`:**
   - Assert `rotateMuscle === 1` and `scripts/rotate-muscle.mjs` installed byte-identical.
7. **`tests/opencode/test-model-routing.mjs`:**
   - Confirm `orchestrator.md` stays `<= 16,384` bytes (expected `~15,950 B`).
8. **`tests/opencode/test-plugin-loading.mjs`:**
   - Confirm `getBootstrapContent()` stays `<= 5,116` bytes (still `5,087 B`).

---

## Acceptance Criteria & Verification

- [ ] `checkContextBudget` reads V2 assistant `tokens` (`140k`/`200k` defaults) + `part.state.*` fallback.
- [ ] `countRootReconCalls` nudges root sessions at `>= 15` direct `read`/`grep`/`glob` calls without `explorer` (skips children).
- [ ] `switch-muscle.mjs --runtime` syncs `<cfgDir>/agents/*.md` and `scripts/rotate-muscle.mjs` rotates cooling slots cleanly from any repo.
- [ ] Zero `.opencode/agents/*.md` or falsification/protocol docs reference bare repo-local `node scripts/{code-outline,metric-gate,experiment-ledger,rotate-muscle}.mjs`.
- [ ] `parseBashWriteTargets` handles `tee -a` and inline Python/Node writes without flagging read-only `open(..., 'r')`.
- [ ] All 9 subagents deny `task`, `subagent`, and `execute`; `test-writer.md` includes `No shell file-writes` + `40%` budget guard + fast syntax check.
- [ ] `npm run verify` passes 100%, `npm run eval` exits `0` (44 probes), `bootstrap <= 5,116 B`, `orchestrator.md <= 16,384 B`, `research-protocol/SKILL.md <= 160` lines.
- [ ] Committed cleanly, `npm run install:global` records `dirty: false`, live-verified against `~/.config/opencode/plugins/sdlc-lean.js`.

## Helium XHigh Starter Prompt

> `Implement Phase D from docs/design/0010-holistic-runtime-enforcement-and-ergonomics.md. Follow all invariants in docs/design/0006-frontier-rd-roadmap.md. Run npm run verify, npm run eval, byte-budget checks, commit cleanly, run npm run install:global (verify dirty: false), and live-test the installed global plugin.`
