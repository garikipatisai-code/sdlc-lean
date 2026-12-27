# 0013 — Phase H: Live 429 Failover, Deterministic Runtime Gates & Session Retro

**Status:** Draft — ready for execution in a fresh Antigravity session  
**Date:** 2026-12-27  
**Base commit:** `022c051` on `main` (`origin/main`, global install `dirty: false`, 4-slot runtime pool active on `console-openrouter/nvidia/nemotron-3.5-super-vl:free`, `auto_rotate_on_429: true`)  
**Companion invariants:** [0006-frontier-rd-roadmap.md](0006-frontier-rd-roadmap.md)

## Non-Negotiable Invariants (Verify Before & After)

1. **Zero dependencies:** No `package.json` deps added. All scripts and plugin run on **Node 20, 22, and 24** (`.github/workflows/ci.yml`).
2. **V1 + V2 compatibility:** V1 `SdlcLeanPlugin({})` MUST keep **exactly 4 hooks** (`config`, `experimental.chat.messages.transform`, `experimental.session.compacting`, `tool.execute.before`) — pinned by `tests/opencode/test-v2-brain.mjs:420`.
3. **Unwired debt pins preserved:** Do **NOT** wire `checkAgentPathScope` or `checkReviewerBash` into `tool.execute.before` or `execute.before` — pinned by `tests/opencode/test-agent-permissions.mjs:467-472` and `tests/opencode/test-brain-judge-guarantees.mjs:208-217`.
4. **Never touch `ctx.permission`:** Zero calls to `ctx.permission` — pinned by `tests/opencode/test-v2-brain.mjs:409`.
5. **Exact step budgets preserved:** Keep `steps:` frontmatter exact (`implementer: 32`, `test-writer: 20`, `debugger: 20`, `verifier: 20`, `explorer: 18`) — pinned by `tests/opencode/test-large-file-stall.mjs:24-39`.
6. **Byte caps & static pool:** `POOL.length === 1`, `getBootstrapContent() <= 5116` B (currently `4618` B), `.opencode/agents/orchestrator.md <= 16384` B (currently `15768` B; target `<= 16100` B).
7. **Fail-open & no auto-spend:** Every new hook/check fails open on unexpected input/timeouts; never auto-paid fallback; never open/print `.env` or private keys.

---

## Forensic Context (Why These 4 Pillars)

Verified directly against OpenCode `2.6.7` (`~/.opencode/bin/opencode`) and WS 16.1 + WS 16.2 (`143` child sessions, `$2.84`):
- `recordCooldownOnFailure` was wired only to `ctx.tool.hook('execute.after')`, which never observes LLM provider `429`s — AND OpenCode `2.6.7` passes `event.model` as `{ providerID, id, variant }`, which `typeof rawModel === 'string'` silently drops.
- OpenCode `2.6.7` exposes `ctx.session.hook('retry', ...)` with `{ sessionID, agent, model, error, attempt, decision }` AND automatically hot-reloads `~/.config/opencode/agents/*.md` in `<200 ms` via `agent.updated` (no server restart needed!).
  - **DO NOT** hook `experimental.model.resolve` for cross-provider failover: verified in OpenCode `2.6.7` binary that `N.providerID !== _.providerID` returns `undefined` and throws `ModelNotFoundError`. File-sync via `_autoRotateRuntimePoolSync` is the correct hot-reload mechanism.
- OpenCode `2.6.7` passes `event.agent` on both `execute.before` and `execute.after`, and `execute.after` returns mutated `event.result.output` / `event.result.content` directly to the LLM (`q4(Ue.result.content, Ue.result.output)`).
- WS 16.2 children ran `ruff` in only `4/22` implementers and `pyright` in `0/22` (causing avoidable `NameError`/uninitialized-var follow-up dispatches), executed `79` `cat >`/`cat >>` shell heredoc writes (writing directly into repo test files 9×), executed `1,236` shell file-reads (`490` `sed -n`), and hit `external_directory` 20+ times on absolute path typos (`epistemic_sheaf_hdc` vs `epistemic-sheaf-hdc`).
- Existing `parseBashWriteTargets` has a latent false-positive bug: `python3 -c "assert len(x) > 0"` returns `['0']` and `echo "a -> b"` returns `['b']`.

---

## Pillar H1 — Live `429` Auto-Rotation via `ctx.session.hook('retry')`

### Target files
- `.opencode/plugins/sdlc-lean.js`
- `tests/scripts/test-muscle-runtime-pool.mjs`
- `tests/opencode/test-v2-brain.mjs`

### Exact design
1. **Model normalization helper (`_normalizeModelRef(raw)`):**
   - If `typeof raw === 'string'`: return `raw.trim()`.
   - If `raw && typeof raw === 'object' && !Array.isArray(raw)`:
     - Read `providerID = raw.providerID ?? raw.provider`, `id = raw.id ?? raw.model ?? raw.modelID`, `variant = raw.variant`.
     - If `providerID` and `id` are non-empty strings: build `base = id.startsWith(providerID + '/') ? id : `${providerID}/${id}``; append `#${variant}` only if `typeof variant === 'string' && /^[A-Za-z0-9_-]+$/.test(variant.trim()) && variant.trim() !== 'default'`.
   - Else return `''`.
2. **Quota error recognition (`classifyQuotaError`, `.opencode/plugins/sdlc-lean.js:2677`):**
   - Keep existing checks (`err.status === 429`, `err.code === 'provider-error'`).
   - Add **only** `if (err.type === 'provider.rate-limit') return true;` (exact OpenCode `2.6.7` rate-limit error type; billing codes `402`, `403`, `500`, `billing-error`, `quota-billing`, `payment-required`, and `provider.go-limit` continue to return `false` — keeps `tests/opencode/test-quota-tracker.mjs` 100% green).
3. **`recordCooldownOnFailure(event, root, env = process.env)` (`.opencode/plugins/sdlc-lean.js:3090-3180`):**
   - Use `_normalizeModelRef(rawModel)` instead of `typeof rawModel === 'string' ? rawModel.trim() : ''` so OpenCode `2.6.7` `{ providerID, id, variant }` objects work identically to strings.
   - **Round-robin + active-slot cascade guard (critical for multi-attempt retries):**
     - When `rt` is loaded (`rt && Array.isArray(rt.pins) && rt.pins.length >= 1`):
       - Compute `activeIdx = Number.isInteger(rt.active_index) && rt.active_index >= 0 && rt.active_index < rt.pins.length ? rt.active_index : 0`.
       - Compute `activeBare = rt.pins[activeIdx].split('#')[0]`.
       - Compute `orderedPool = [...rt.pins.slice(activeIdx + 1), ...rt.pins.slice(0, activeIdx + 1)]`.
       - Call `resolveNextFreeLink(orderedPool, failedId, { cooldownDir: dir })` (matches `rotate-muscle.mjs` round-robin semantics across 1–8 slots).
       - Only trigger `_autoRotateRuntimePoolSync(env, rt, nextSlot)` when `rt.auto_rotate_on_429 === true` **AND `failedId === activeBare`** (prevents `attempt: 2, 3` on an already-rotated subagent from cascade-rotating away healthy slots 1 and 2!).
       - When `failedId !== activeBare`, cooldown + ledger are still recorded cleanly and `{ handled: true, cooledUntil, escalated: true }` is returned without re-rotating.
4. **Wire `ctx.session.hook('retry', ...)` in V2 setup (`.opencode/plugins/sdlc-lean.js` near line `4590`):**
   ```js
   try {
     await ctx.session.hook('retry', async (event) => {
       try {
         recordCooldownOnFailure(event, root);
       } catch (err) {
         console.error('[sdlc-lean] retry cooldown hook failed:', err);
       }
     });
   } catch (err) {
     console.error('[sdlc-lean] retry hook registration failed:', err);
   }
   ```
   - Keep `recordCooldownOnFailure(event, root)` inside `ctx.tool.hook('execute.after')` too for backward compatibility with existing tests.
   - Do **NOT** mutate `event.decision` in the `retry` hook (leave OpenCode's retry policy untouched).

### Required tests (H1)
- `tests/scripts/test-muscle-runtime-pool.mjs`:
  - `recordCooldownOnFailure` accepts OpenCode `2.6.7` object model `{ providerID: 'console-openrouter', id: 'nvidia/nemotron-3.5-super-vl:free', variant: 'default' }` + `{ type: 'provider.rate-limit', status: 429 }`, records cooldown, and auto-rotates slot `0 → 1`.
  - **Cascade guard:** second call with the SAME slot-0 model (`attempt: 2`) records cooldown without rotating slot `1 → 2` (`active_index` stays `1`).
  - **4-slot round-robin under `recordCooldownOnFailure`:** failing slot `1` advances to slot `2` (`iceman`), failing slot `2` advances to slot `3` (`beam`), not bouncing back to `0`.
  - Billing/non-rate-limit errors (`{ type: 'provider.go-limit' }`, `{ status: 402 }`) return `{ handled: false }` and never rotate.
- `tests/opencode/test-v2-brain.mjs`:
  - V2 setup registers `ctx.hooks.retry`; invoking `ctx.hooks.retry({ sessionID, agent: 'implementer', model: { providerID: 'opencode-go', id: 'iceman-contributor-free' }, error: { type: 'provider.rate-limit', status: 429 }, attempt: 1 })` writes a cooldown row to `<root>/.sdlc/cooldowns.jsonl` without throwing or mutating `event.decision`.

---

## Pillar H2 — Deterministic Runtime Gates (`execute.before` + `execute.after`)

### Target files
- `.opencode/plugins/sdlc-lean.js`
- `tests/opencode/test-bash-gate.mjs`
- `tests/opencode/test-v2-brain.mjs`

### H2a — Quote-Aware `parseBashWriteTargets` Fix (`.opencode/plugins/sdlc-lean.js:898-947`)
- Add a tiny zero-dep helper `_stripQuotedForShellRedirects(s)` that replaces `'...'` and `"..."` literals with spaces **except** when a quoted token immediately follows `>{1,2}\s*` (so `echo hi > "out file.txt"` still captures `out file.txt` or `out`, while `python3 -c "assert len(x) > 0"`, `python3 -c "if a >> 2:"`, and `echo "a -> b"` yield **zero** false-positive redirect targets).
- Also strip heredoc bodies (`<<\s*['"]?([A-Za-z_][A-Za-z0-9_]*)['"]?` through the matching closing delimiter line) before scanning shell redirections, so Python/JS comparisons inside `python3 - <<'PY' ... if x > 0 ... PY` never trigger false positives.
- For `>{1,2}` matching on the unquoted shell text, require the character immediately before `>` NOT to be `-`, `=`, or `<` (rejects `->`, `=>`, `<>`).
- Run `tee` and `sed -i` matchers on the unquoted shell text; keep inline Python (`open(..., mode)`, `Path(...).write_text|write_bytes(`) and Node (`writeFile|appendFile[Sync](`) matchers on the full raw string `s` (since those live inside `-c "..."` / `-e "..."` or heredocs).

### H2b — MUSCLE Shell Repo-Write Guard (`checkShellRepoWrite`)
- Export `checkShellRepoWrite(agent, tool, args = {}, root)` in `.opencode/plugins/sdlc-lean.js`.
- Constant: `const _MUSCLE_AGENT_NAMES = new Set(['explorer', 'implementer', 'test-writer', 'debugger', 'verifier']);`
- Constant: `const _REPO_WRITE_EXT_RE = /\.(?:py|js|mjs|cjs|ts|tsx|jsx|json|jsonc|yaml|yml|toml|md|sh|sql|rs|go|c|cc|cpp|h|hpp|html|css)$/i;`
- Pass-through (`return null`) when:
  - `typeof agent !== 'string' || !_MUSCLE_AGENT_NAMES.has(agent.trim())`, OR
  - `tool !== 'bash' && tool !== 'shell'`, OR
  - `typeof root !== 'string' || !root || !path.isAbsolute(root)`.
- Extract `cmd = String(args?.command ?? args?.cmd ?? '')`; if empty, `return null`.
- Determine base working dir for relative targets: start with `baseDir = path.resolve(root)`; if `cmd` starts with `cd\s+(['"]?)([^\s'";|&]+)\1\s*(?:&&|;)`, resolve that `cd` target against `baseDir` (so `cd /tmp && echo x > scratch.py` resolves outside `root` and is **allowed**, while `cd /repo && cat > tests/foo.py <<'PY'` resolves inside `root` and is **blocked**!).
- Resolve `realRoot` (`fs.realpathSync(root)` fallback `path.resolve(root)`).
- Call `parseBashWriteTargets(cmd)`. For each `target`:
  - Ignore `/dev/null` and empty strings.
  - Resolve `absTarget = path.isAbsolute(target) ? path.resolve(target) : path.resolve(baseDir, target)`.
  - Compute containment against both `path.resolve(root)` and `realRoot` (resolving nearest existing parent via `realpathSync` if target does not yet exist — fail-open on errors).
  - If `absTarget` is **outside** `root` (e.g. `/tmp/...`, `os.tmpdir()`), skip (allowed).
  - If `absTarget` is **inside** `root` AND (`_REPO_WRITE_EXT_RE.test(absTarget)` OR `fs.existsSync(absTarget)`):
    - Throw `new Error(\`[sdlc-lean] shell file-write blocked for ${agent} (${target}): use edit/write tools for repo files (or /tmp for scratch scripts).\`)`.
- Wire into V2 `ctx.tool.hook('execute.before')` right after `checkSpecGate`:
  ```js
  await ctx.tool.hook('execute.before', (event) => {
    checkSafety(event.tool, event.input || {});
    checkSpecGate(event.tool, event.input || {}, root);
    checkShellRepoWrite(event.agent, event.tool, event.input || {}, root);
  });
  ```
- **Invariant check:** Does NOT touch `checkAgentPathScope`, `checkReviewerBash`, or V1 `tool.execute.before`. Missing `event.agent` returns `null` (100% backward compatible).

### H2c — Inline Post-Edit Fast Syntax Check (`postEditSyntaxCheck`)
- Export `postEditSyntaxCheck(event, root, opts = {})` in `.opencode/plugins/sdlc-lean.js`.
- **When it runs:**
  - `event && typeof event === 'object'`
  - `event.status === 'completed' || (event.status === undefined && !event.error)`
  - `event.tool === 'edit' || event.tool === 'write'`
  - `typeof root === 'string' && root && path.isAbsolute(root)`
  - Extract raw path: `const rawPath = event.input?.path ?? event.input?.filePath ?? '';`
  - Ignore empty path, sensitive path (`SENSITIVE_PATH_RE.test(rawPath)`), or unsupported extension (only `.py`, `.js`, `.mjs`, `.cjs`).
  - Resolve `absPath = path.isAbsolute(rawPath) ? path.resolve(rawPath) : path.resolve(root, rawPath)`.
  - **Containment & symlink safety:** `lstatSync(absPath)` must be a regular file (not symlink); `realpathSync(absPath)` must be inside `realpathSync(root)`.
- **Checker command (`shell: false`, `timeout: 2000`, `maxBuffer: 64 * 1024`, injectable `spawnFn = spawnSync` and `hasRuffFn` for tests):**
  - `.py`:
    - If `ruff` is on `PATH` (reuse cached `_detectPathCli('ruff', 'cli:ruff')` or injectable `hasRuffFn`), run `['ruff', ['check', '--select', 'E9,F63,F7,F82', '--no-fix', '--quiet', absPath]]`.
    - Else run `['python3', ['-m', 'py_compile', absPath]]`.
  - `.js` / `.mjs` / `.cjs`:
    - Run `[resolveNodeExecutable(), ['--check', absPath]]`.
- **On exit code !== 0 (and not `ENOENT` / timeout signal):**
  - Combine `stderr` + `stdout`, strip ANSI/control chars (`\x00-\x08,\x0B-\x1F,\x7F`), trim, truncate to `<= 600` chars.
  - Build diagnostic:
    ```
    [sdlc-lean] post-edit syntax check failed (${label}):
    ${excerpt}
    Fix this syntax/name error immediately before running tests.
    ```
  - **Mutate `event.result` in place (matches OpenCode `2.6.7` `execute.after` return path):**
    - Ensure `event.result` exists as an object if present; if `typeof event.result?.output === 'string'`, append `\n\n${diag}` to `event.result.output`.
    - If `Array.isArray(event.result?.content)`, push `{ type: 'text', text: diag }`.
  - Return `{ checked: true, ok: false, tool: label, diagnostic: diag }`.
- **On exit code `0`, missing binary (`ENOENT`), timeout, or any exception:** return `{ checked: true, ok: true }` / `{ checked: false }` without mutating `event.result` and **never throw**.
- Wire into V2 `ctx.tool.hook('execute.after')`:
  ```js
  await ctx.tool.hook('execute.after', async (event) => {
    await recordHostEvidence(event, root);
    try {
      recordCooldownOnFailure(event, root);
    } catch (err) {
      console.error('[sdlc-lean] cooldown hook failed:', err);
    }
    try {
      postEditSyntaxCheck(event, root);
    } catch (err) {
      console.error('[sdlc-lean] post-edit syntax check failed:', err);
    }
  });
  ```

### Required tests (H2)
- `tests/opencode/test-bash-gate.mjs`:
  - Quote-aware `parseBashWriteTargets`: `python3 -c "assert len(x) > 0"` → `[]`, `python3 -c "if a >> 2: pass"` → `[]`, `echo "a -> b"` → `[]`, heredoc `python3 - <<'PY'\nassert x > 0\nPY` → `[]`; real writes (`cat > tests/t.py <<'PY'`, `cat >> tests/t.py`, `echo hi > "out.js"`, `tee -a outside.js`, `python3 -c "open('src/a.py','w')..."`) still detected.
  - `checkShellRepoWrite`:
    - Blocks `implementer` / `test-writer` / `verifier` writing via `cat > tests/x.py`, `cat >> src/a.js`, `sed -i 's/a/b/' src/a.py`, `python3 -c "open('src/a.py','w').write('x')"` inside `root`.
    - Allows `/tmp/probe.py`, `cd /tmp && cat > probe.py <<'PY'`, `pytest 2>&1`, `python3 -c "assert len(x) > 0"`, `git status`, non-MUSCLE agent (`orchestrator` / `undefined`), and non-shell tools (`edit`, `write`).
- `tests/opencode/test-v2-brain.mjs`:
  - `postEditSyntaxCheck` on broken `.js` (`const x = ;`) appends `[sdlc-lean] post-edit syntax check failed` to `event.result.output` and `event.result.content` (and passes cleanly without mutation on valid `.js`).
  - `postEditSyntaxCheck` on `.py` with `F821` undefined name (real `ruff` or `py_compile` + mocked `spawnFn` for deterministic Node CI without `ruff`) appends diagnostic; refuses symlinks, external paths, and `.env` files; fails open on missing tool/timeout.
  - V2 `execute.before` blocks `implementer` shell repo-write when `event.agent = 'implementer'` and passes when `event.agent` is omitted.
  - V2 `execute.after` triggers `postEditSyntaxCheck` on `edit` of broken `.js` file inside `root`.

---

## Pillar H3 — BRAIN→MUSCLE Brief Hygiene & Tool Preference

### Target files
- `.opencode/agents/orchestrator.md` (currently `15,768` B; keep **`<= 16,100` B**, hard cap `16,384` B)
- `.opencode/agents/explorer.md`, `.opencode/agents/implementer.md`, `.opencode/agents/test-writer.md`, `.opencode/agents/debugger.md`, `.opencode/agents/verifier.md`

### Exact edits
1. **`.opencode/agents/orchestrator.md`:**
   - Line ~193: update `rotates up to 3 cooling-free slots` → `rotates up to 8 cooling-free slots` (sync with `022c051`).
   - Under `### Brief carries`: add concise phrase requiring **repo-relative paths** (prevents `external_directory` typos) and **design stays on BRAIN; bounded 1-concern diffs + 10–30 line verbatim target snippets go to MUSCLE**.
   - Under `### Critic gate`: add 1 short clause: for large diffs, run `verifier` first to pass critics a compact `git diff --stat` + changed hunk list + raw test output.
   - Verify EVERY regex/string pinned by `switch-muscle.mjs`, `test-model-routing.mjs`, `test-agent-permissions.mjs`, `test-brain-judge-guarantees.mjs`, and `test-large-file-stall.mjs` stays intact, and byte count stays `<= 16,100` B.
2. **MUSCLE agent prompts (`implementer.md`, `test-writer.md`, `debugger.md`, `explorer.md`, `verifier.md`):**
   - Keep `steps:` frontmatter **exact** (`32/20/20/18/20`).
   - Ensure each file has a concise 1-line tool hygiene reminder (deduplicating where `explorer.md`/`verifier.md` already mention `read`/`grep`/`glob`): prefer `read`/`grep`/`glob` tools (with repo-relative paths) over shell `sed`/`cat`/`grep`, and write scratch scripts only under `/tmp`.

---

## Pillar H4 — Zero-Spend Session Retrospective CLI (`scripts/session-retro.mjs`)

### Target files
- `scripts/session-retro.mjs` (new, zero deps, Node 20/22/24 compatible)
- `scripts/install-global.mjs` (ship `scripts/session-retro.mjs` as `sessionRetro`, manifest-tracked)
- `package.json` (add `"retro": "node scripts/session-retro.mjs"`)
- `tests/scripts/test-session-retro.mjs` (new)
- `tests/scripts/test-install-global.mjs` (assert `summary.sessionRetro === 1`)

### Exact design
1. **Pure analysis core (`export const analyzeSessions = (sessions, messagesBySession, partsBySession) => ...`):**
   - Zero I/O, 100% unit-testable with synthetic fixtures on Node 20/22/24.
   - Identifies root `orchestrator` sessions (`!s.parent_id && s.agent === 'orchestrator'`, excluding `/tmp*` unless `--include-tmp`).
   - Computes per root session:
     - `id`, `title`, `directory`, `updated_at`
     - `cost`: `{ root, critics, total }`
     - `cache_hit_pct`: `100 * tokens_cache_read / (tokens_input + tokens_cache_read)`
     - `children`: `{ total, by_agent, interrupted_stalls, last_step_cutoffs, avg_implementer_turns, max_implementer_turns }`
     - `briefs`: `{ count, median_bytes, snippet_pct, neg_constraint_pct }` (from parent `subagent`/`task` tool calls)
     - `hygiene`: `{ shell_file_reads, shell_repo_writes, edit_errors, external_dir_denials, root_recon_calls }`
     - `adoption`: `{ spec_check, metric_gate, experiment_ledger, code_outline, ast_grep, ruff, pyright, skill }`
2. **Safe read-only DB loader (`export const loadOpenCodeDb = (dbPath, opts = {})`):**
   - Default path: `path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'opencode', 'opencode.db')`.
   - Security: `lstatSync(dbPath)` refuses symlinks and non-regular files (exit `2`); missing DB prints clean error and exits `2`; opens strictly read-only (`?mode=ro`).
   - **Node 20/22/24 compatibility (zero npm deps):**
     - First try dynamic `await import('node:sqlite')` (`DatabaseSync` with `{ readOnly: true }`).
     - Fallback (Node 20): spawn `python3` (`shell: false`, 15s timeout, static inline query script reading `?mode=ro` URI and emitting JSON on stdout). Query ONLY the last `--limit N` root orchestrator sessions + their child sessions (`WHERE session_id IN (...)`) so queries finish in `<1 s` even on a 3.5 GB `opencode.db` (never full-scan `session_part`!).
3. **CLI flags:**
   - `--limit <N>` (default `5`, capped `1..50`)
   - `--repo <substring>` (filter by `directory` substring)
   - `--db <path>` (override DB path)
   - `--include-tmp` (include `/tmp` scratch sessions)
   - `--json` (machine-readable output)
   - `--help` / `-h` (exit `0`)
   - Compact Markdown/table human output by default (under ~35 lines for `--limit 5`), highlighting anomalies (`stalls > 0`, `last_step_cutoffs > 0`, `shell_repo_writes > 0`, `snippet_pct < 50%`, `cache_hit_pct < 80%`).
4. **Global install (`scripts/install-global.mjs`):**
   - Add `{ from: 'scripts/session-retro.mjs', to: 'scripts/session-retro.mjs', kind: 'file', key: 'sessionRetro' }` to `SOURCES` and include `session-retro ${summary.sessionRetro ? 'yes' : 'no'}` in the CLI summary line.

### Required tests (H4)
- `tests/scripts/test-session-retro.mjs`:
  - Pure `analyzeSessions` test covering cost/cache hit, child resume avg, `last_step_cutoffs`, `interrupted_stalls`, brief `snippet_pct`, `shell_file_reads`, `shell_repo_writes`, `external_dir_denials`, and `adoption` counters.
  - CLI `--help` exits `0`.
  - Missing `--db` exits `2`.
  - Symlinked `--db` is refused with exit `2`.
- `tests/scripts/test-install-global.mjs`:
  - Assert `summary.sessionRetro === 1` and `scripts/session-retro.mjs` present in installed target.

---

## Pillar H5 — Docs Sync & Verification Gate

### Docs to update (brief, accurate)
- `README.md`: mention `npm run retro` (`scripts/session-retro.mjs`), live `429` retry-hook failover, inline post-edit `ruff`/`node --check` feedback, and MUSCLE shell repo-write guard.
- `USAGE.md`: add `node ~/.config/opencode/scripts/session-retro.mjs --limit 5` to the R&D / operations commands block and note live hot-reload on `429` rotation.
- `AGENTS.md`: add `scripts/session-retro.mjs` (`npm run retro`) to the scripts line (keep `AGENTS.md` short!).

### Final verification checklist (ALL MUST PASS)
1. `npm run verify` → `56` skills / `0` failures, all tests pass (`1025+` tests, `0` fail).
2. `npm run eval` → dry run, `44` probes, exit `0`.
3. Byte caps:
   - `getBootstrapContent()` `<= 5116` B (unchanged ~`4618` B).
   - `.opencode/agents/orchestrator.md` `<= 16100` B (hard cap `16384` B).
4. Live smoke test `node scripts/session-retro.mjs --limit 3` against `~/.local/share/opencode/opencode.db` → finishes in `<2 s`, exit `0`, prints clean table for recent WS 16.x sessions.
5. Commit cleanly on `main` (include `docs/design/0013-phase-h-live-failover-runtime-gates-and-retro.md` + all Phase H files; do **NOT** push unless asked).
6. Run `npm run install:global` and confirm:
   - Output says `source: <sha> (clean)` (`dirty: false`) and `session-retro yes`.
   - `~/.config/opencode/muscle-pool.json` still has all 4 slots, `0o600`, `auto_rotate_on_429: true`, and active pin preserved.
7. Remind the user to restart `opencode serve --service` once at a safe pause so the server loads the new `session.hook('retry')`, `checkShellRepoWrite`, and `postEditSyntaxCheck` hooks.
