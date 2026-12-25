# 0008 — Phase B: MUSCLE Reliability & AST Navigation

Status: **design ready** (ready for build on Helium XHigh)  
Date: 2026-12-24  
Parent roadmap: [0006-frontier-rd-roadmap.md](0006-frontier-rd-roadmap.md)  
Estimated scope: 1 new script (`code-outline.mjs`), edits to `sdlc-lean.js`, `switch-muscle.mjs`, `install-global.mjs`, `explorer.md`, `implementer.md`, `orchestrator.md`, 2 new test files, minor test updates if `install-global` summary asserts exact keys.

## Goal

Eliminate the two biggest operational friction points when running **free MUSCLE models** (`subq-savant-1.4-free#max`, `iceman-contributor-free`, `beam-contributor#max`, OpenRouter `:free`) on large experimental repos:
1. **B1 (Out-of-git runtime pool + multi-slot failover):** Rotate across 1–3 pre-probed free MUSCLE slots automatically on `429`/provider-error **without dirtying the git repository** or breaking the 6 single-link static `POOL` parity tests.
2. **B2 (`scripts/code-outline.mjs` + AST/MCP capability detection):** Give `explorer` and `orchestrator` a zero-dep symbol outline, exact-anchor snippet extractor, and bounded slicer for Python/JS/TS/Go/Rust files — cutting wasted recon steps and `oldString` edit misses on 2,000+ LOC files.
3. **B3 (Fast post-edit syntax check):** Require `implementer` to run a 1-second parse check (`python3 -m py_compile` / `node --check`) immediately after editing before burning full test suites.

## Non-goals

- Do **NOT** change the git-tracked static `POOL`, `QUOTA_POOL`, or `FALLBACK_TRIO` length (`=== 1` pinned by 6 tests: `test-agent-permissions.mjs:457`, `test-model-routing.mjs:77`, `test-dynamic-fallback.mjs:17,124`, `test-quota-tracker.mjs:17`, `test-phase-failover.mjs:183`).
- Do **NOT** auto-paid fallback (when all 1–3 runtime slots cool down, `resolveNextFreeLink` returns `null` → stop + escalate).
- Do **NOT** add bytes to `getBootstrapContent()`.
- Do **NOT** spawn external tools during `autoDetectCapabilities()` (stat/PATH/config inspection only).

## Architecture Flow

```mermaid
flowchart TD
  subgraph B1["B1: Out-of-Git Multi-Slot Failover"]
    SM["npm run switch:muscle -- --runtime --pool s1,s2,s3"] --> PG["Cheap Probe Gate\n(cost 0/0, tool_call, caps)"]
    PG --> MP["~/.config/opencode/muscle-pool.json\n(0o600, max 16 KB, O_NOFOLLOW)"]
    MP --> EP["resolveEffectivePool(POOL, env)\nvalidates every slot; fail-open -> static POOL"]
    EP --> RN["resolveNextFreeLink(effectivePool, failedId, opts)\nskips cooling-down slots in .sdlc/cooldowns.jsonl"]
    RN -- "next slot ok" --> D["Dispatch next free slot"]
    RN -- "all slots cooling (null)" --> ESC["Stop + escalate\n(never auto-paid)"]
  end

  subgraph B2["B2: Zero-Dep Code Outline & Exact Anchors"]
    EX["explorer / orchestrator"] --> CO["scripts/code-outline.mjs\noutline | anchor | slice"]
    CO --> TB["Verbatim path:start-end + snippet\n-> implementer thick brief"]
    TB --> IM["implementer edit -> B3 syntax check\n(py_compile / node --check)"]
  end
```

---

## B1. Out-of-Git Runtime MUSCLE Pool Override + Multi-Slot Failover

### File Location & Schema
- Path: `<XDG_CONFIG_HOME or ~/.config>/opencode/muscle-pool.json` (must reject relative `XDG_CONFIG_HOME`, matching `scripts/global-knowledge.mjs` `resolveRoot`).
- File safety: `mode: 0o600`, max **16,384 bytes**, opened with `O_RDONLY | O_NOFOLLOW`, verified with `fstatSync(fd).isFile()`.
- Schema (`sdlc-lean/muscle-pool@1`):
```json
{
  "schema": "sdlc-lean/muscle-pool@1",
  "updated_at": "2026-12-25T04:00:00.000Z",
  "slots": [
    { "id": "opencode-go/subq-savant-1.4-free", "variant": "max", "variants": "low|medium|high|xhigh|max", "probe_ok": true },
    { "id": "opencode-go/iceman-contributor-free", "variant": "", "variants": "", "probe_ok": true },
    { "id": "console-openrouter2/baidu/ernie-5.5-flash-preview:free", "variant": "high", "variants": "none|high", "probe_ok": true }
  ]
}
```
Validation rules (fail-closed per file → return `null`, caller falls back to static `POOL`):
- `schema === 'sdlc-lean/muscle-pool@1'`.
- `Array.isArray(slots) && slots.length >= 1 && slots.length <= 3`.
- For EVERY slot:
  - `slot.probe_ok === true`
  - `slot.id` is a non-empty string with `<account>/<model>` (no `#` inside `id`; variant lives in `slot.variant`)
  - `ACCOUNTS.includes(account)`
  - `isQualifiedModelId(slot.id)`, `isSafeModel(slot.id)`, `!isDeniedModel(slot.id)`, `!isSecretLike(slot.id)`
  - Matches `FREE_MUSCLE_RE = /^(opencode-go\/.+-(free|contributor)|console-openrouter2?\/.*:free)$/`
  - `slot.variant` matches `''` or `/^[A-Za-z0-9_-]+$/`
  - No duplicate bare `slot.id` across slots (or allow same bare id on different accounts, e.g., `console-openrouter` + `console-openrouter2`).
- Note: **ALL-OR-NOTHING validation** on the runtime file prevents a partially tampered JSON from sneaking an unsafe model into Slot 2 or 3.

### New Exports in `.opencode/plugins/sdlc-lean.js`
1. `resolveRuntimePoolPath(env = process.env)` → absolute path to `opencode/muscle-pool.json`, or `''` on error.
2. `loadRuntimeMusclePool(env = process.env)` → validated parsed object (with computed `pins: string[]`, e.g., `id#variant` or `id`) or `null` (fail-open on missing/corrupt/oversize/symlink/invalid slot).
3. `resolveEffectivePool(staticPool = POOL, env = process.env)` → returns `runtime.pins` (length 1–3) when `loadRuntimeMusclePool(env)` succeeds, else `[...staticPool]`.
- Keep existing `resolveNextFreeLink(pool, failedId, predicates)` unchanged — it ALREADY skips cooling-down entries (both bare id and `#variant`) using `.sdlc/cooldowns.jsonl`!
- Keep `POOL`, `QUOTA_POOL`, `FALLBACK_TRIO` strictly length `1`!

### CLI Upgrade in `scripts/switch-muscle.mjs`
Add 3 new flags while keeping the existing tracked single-pin path 100% backwards-compatible:
- `--runtime`: write `<XDG_CONFIG_HOME or ~/.config>/opencode/muscle-pool.json` (`0o600`, atomic temp + rename, `O_NOFOLLOW` target check) instead of modifying the 8–9 git-tracked files. Leaves `git status` clean and avoids `dirty: true` manifest churn!
- `--pool <spec1>[,<spec2>[,<spec3>]]`: parse 1–3 comma-separated specs via `parseMuscleSpec`; reject `>3` or empty items; probe every slot via cheap probe gate (unless `--skip-probe`, which warns). Implies `--runtime` (reject `--pool` without `--runtime` with a clear error message so tracked single-pin files can never accidentally hold >1 slot).
- `--probe-cache <path>`: optional local JSON file storing `{ fetched_at: "<ISO>", catalog: [...] }`. Accepted only if age `<= 24h` (freshness check, fail-closed on stale/corrupt cache).
- Also add `--print-effective` helper flag: prints the active effective pool (runtime override if valid, else static `POOL`) + path so operators can inspect in 1 command.

### Agent / Orchestrator Documentation
Update `orchestrator.md` (Model routing section — preserving ALL 10 `switch-muscle.mjs` regex anchor lines and ALL `test-model-routing.mjs` assertions!):
- Note that when `~/.config/opencode/muscle-pool.json` is configured via `npm run switch:muscle -- --runtime --pool ...`, `resolveNextFreeLink(resolveEffectivePool(), failedId, ...)` hops to the next cooling-free slot (max 3) before returning `null` (stop + escalate; never auto-paid).

---

## B2. Zero-Dep Symbol/AST Outline & Exact-Anchor Tool (`scripts/code-outline.mjs`)

### Why
Free MUSCLE models struggle with >2k-LOC files (`memory.py`, `recall.py`, `sdlc-lean.js`), burning 15–30 steps grepping and causing ~48 `oldString` edit misses/week. Giving `explorer` and `orchestrator` a 1-step outline + exact numbered anchor extractor eliminates both.

### Containment & Security
- Repo-contained via `containRepoPath(root, relInput)` (`lstatSync` + `realpathSync` + `O_NOFOLLOW` + regular-file check, matching `scripts/perf-gate.mjs`).
- Refuse sensitive filenames matching plugin `SENSITIVE_PATH_RE` (`.env`, `.env.*`, `*.pem`, `*.key`, `id_rsa*`, etc.) — fail-closed exit `2`.
- File size cap: **2 MB** max per input file (avoid memory stalls on generated bundles).
- Zero dependencies (Node builtins only, no tree-sitter native addon).

### Supported Languages (Deterministic Heuristics)
1. **Python (`.py`):** Indentation-aware parser tracking decorators (`@...`), `class Name`, `def name(`, `async def name(`. Computes exact `endLine` by finding the next non-blank, non-comment line whose indentation is `<=` the definition's indentation (handling docstrings/multiline signatures gracefully). Tracks nested methods as `ClassName.method_name`.
2. **JS / TS (`.js`, `.mjs`, `.cjs`, `.ts`, `.tsx`):** Brace-depth tracker recognizing:
   - `[export] [default] [async] function name(`
   - `[export] class Name`
   - `[export] const name = [async] (...) =>` / `function(`
   - class methods inside `class` blocks (`ClassName.method`)
   - skips braces inside single/double/template strings and `//`/`/* */` comments (minimal lexer state machine so regexes/comments never corrupt brace depth).
3. **Go (`.go`):** `func (recv) Name(` / `func Name(` / `type Name struct|interface` with brace-depth end line.
4. **Rust (`.rs`):** `[pub[(...)]] [async] fn name` / `struct Name` / `enum Name` / `trait Name` / `impl [...] Name` with brace-depth end line.
5. **Fallback (other text files):** Returns line count + chunk ranges (`1-200`, `201-400`, ...) so callers can still slice cleanly.

### CLI Contract
```text
node scripts/code-outline.mjs outline <rel-path> [--json] [--root <dir>]
node scripts/code-outline.mjs anchor  <rel-path> --symbol <name> [--context 3] [--max-lines 40] [--root <dir>]
node scripts/code-outline.mjs slice   <rel-path> --start <N> --end <M> [--root <dir>]
```
Output formats:
- `outline`: compact Markdown table `kind | symbol | lines | loc | signature` (or JSON array `[{ kind, symbol, startLine, endLine, loc, signature }]` with `--json`).
- `anchor`: prints header `## <rel-path>:<start>-<end> (<symbol>)` followed by verbatim numbered lines (`123: ...`), capped at `--max-lines` (default 40, hard cap 120) around the opening signature (head + optional tail when symbol is long) so it pastes straight into an `implementer` brief!
- `slice`: bounded verbatim numbered slice (hard cap **200 lines** per call; refuses `--end - --start > 200` with exit `2`).

### Optional Host Capability Auto-Detection (`.opencode/plugins/sdlc-lean.js`)
Inside `autoDetectCapabilities()` (fail-open, stat/PATH/config check only, zero spawns):
- Check `PATH` for `sg` (`ast-grep`) → register `cli:ast-grep` if executable file found.
- Check `PATH` for `ctags` → register `cli:ctags` if executable file found.
- Check OpenCode MCP config for `serena` → register `mcp:serena` if configured.
> Use `fs.accessSync(candidate, fs.constants.X_OK)` across `process.env.PATH.split(path.delimiter)` — zero subprocess spawns, instant startup!

### Install & Agent Wiring
- `scripts/install-global.mjs`: add `{ from: 'scripts/code-outline.mjs', to: 'scripts/code-outline.mjs', kind: 'file', key: 'codeOutline' }` to `SOURCES` + `summary` + CLI output.
- `.opencode/agents/explorer.md`: add 2 lines instructing `explorer` to run `node scripts/code-outline.mjs outline|anchor` on files >400 LOC (or `sg` if `cli:ast-grep` is available) and report exact `path:start-end` + verbatim anchor lines.
- `.opencode/agents/orchestrator.md`: under `### Large-file thick-brief rule (>400 LOC target)`, note `node scripts/code-outline.mjs outline|anchor` as the preferred 1-step anchor source.

---

## B3. Post-Edit Fast Syntax Check Pattern

Add 2 lines to `.opencode/agents/implementer.md`:
> Fast syntax gate: immediately after editing `.py` / `.js` / `.mjs` / `.ts` files, run a single cheap parse check (`python3 -m py_compile <file>` or `node --check <file>`) before running full test suites, so broken syntax fails in 1 step instead of burning recon.

*(Keep `steps: 32`, `No shell file-writes`, and Budget-First Edit Guard intact.)*

---

## Security & Threat Boundaries

| Boundary | Threat | Mitigation |
|---|---|---|
| `muscle-pool.json` → routing | Tampered override injects paid or denied model | All-or-nothing validation against `ACCOUNTS`, `isQualifiedModelId`, `isSafeModel`, `!isDeniedModel`, `!isSecretLike`, `FREE_MUSCLE_RE`, `probe_ok === true`; `O_NOFOLLOW`, `0o600`, max 16 KB |
| `XDG_CONFIG_HOME` → override path | Relative/hijacked env redirects read/write | Reject relative `XDG_CONFIG_HOME` (same rule as `global-knowledge.mjs`) |
| `code-outline.mjs` → repo read | Path traversal, symlink escape, `.env`/key exfil | `lstatSync` + `realpathSync` + `O_NOFOLLOW` + `SENSITIVE_PATH_RE` deny + 2 MB size cap |
| `code-outline.mjs` → context | Unbounded slice floods context | Hard caps: `anchor` max 120 lines, `slice` max 200 lines |
| `autoDetectCapabilities` | Slow/unsafe subprocess spawn on startup | Pure `fs.accessSync(..., X_OK)` scan over `PATH`; zero spawns |

## New Tests Required

- `tests/scripts/test-muscle-runtime-pool.mjs`:
  - `resolveRuntimePoolPath` honors absolute `XDG_CONFIG_HOME` and rejects relative.
  - `loadRuntimeMusclePool` accepts valid 1–3 slot file; fails open (`null`) on missing, corrupt JSON, >16 KB, symlink, `>3` slots, `probe_ok: false`, denied model (`muse-spark`), paid model (`gpt-oss`), secret-like token, bad account.
  - `resolveEffectivePool` falls back to static `POOL` on invalid/missing runtime file; returns 3 pins when valid.
  - `resolveNextFreeLink(resolveEffectivePool(), slot1, { isCoolingDown })` hops `slot1 → slot2 → slot3 → null`.
  - `switch-muscle.mjs --runtime --pool ...` writes `muscle-pool.json` (`0o600`) without touching ANY tracked git file; rejects `--pool` without `--runtime`; `--probe-cache` rejects stale (>24h) cache.
- `tests/scripts/test-code-outline.mjs`:
  - Fixtures for Python (class, decorator, async def, nested method), JS/ESM (function, arrow export, class method, string/comment braces), Go (`func`, receiver, struct), Rust (`fn`, `impl`, `struct`), generic fallback.
  - `outline` (table + `--json`), `anchor` (`--symbol`, `--context`, missing symbol exit 1), `slice` (valid + `>200` lines rejected exit 2).
  - Security: `..` traversal, absolute path, symlink escape, `.env` / `id_rsa` rejected exit 2.

## Acceptance Criteria & Verification

- [ ] Static `POOL`, `QUOTA_POOL`, `FALLBACK_TRIO` remain length `1` (all 6 existing parity tests pass untouched).
- [ ] `npm run switch:muscle -- --runtime --pool ...` writes `~/.config/opencode/muscle-pool.json` with zero tracked git diff.
- [ ] `code-outline.mjs` handles Python, JS/TS, Go, Rust and enforces symlink/sensitive-file/line-cap guards.
- [ ] `implementer.md` includes the fast post-edit syntax check.
- [ ] `npm run verify` passes 100%, `npm run eval` exits `0`, `getBootstrapContent()` `<= 5,116` bytes.
- [ ] Committed cleanly and `npm run install:global` reports `dirty: false`.
