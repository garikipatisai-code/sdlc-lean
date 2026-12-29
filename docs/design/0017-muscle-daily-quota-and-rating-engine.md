# 0017 — Global Daily-Quota Tracker & Empirical MUSCLE Rating Engine

**Status:** Draft — ready for execution in a fresh Antigravity session  
**Date:** 2026-12-29  
**Base commit:** `747ef04` on `main` *(Note: finish/commit or stash local `0016` WIP before starting so `npm run verify` starts clean with 0 failures)*  
**Companion invariants:** [0006-frontier-rd-roadmap.md](0006-frontier-rd-roadmap.md), [0013-phase-h-live-failover-runtime-gates-and-retro.md](0013-phase-h-live-failover-runtime-gates-and-retro.md)

## Non-Negotiable Invariants

1. **Zero dependencies & Node 20/22/24 CI compatibility:** Zero packages added to `package.json`. DB reader in `scripts/muscle-manager.mjs` uses dynamic `import('node:sqlite')` with `python3` `?mode=ro` fallback (same pattern as `scripts/session-retro.mjs`).
2. **V1 + V2 compatibility & test pins intact:**
   - V1 `SdlcLeanPlugin({})` keeps **exactly 4 hooks**.
   - `checkAgentPathScope` and `checkReviewerBash` stay unwired.
   - Zero calls to `ctx.permission`.
   - `steps:` budgets (`32/20/20/18/20`), `POOL.length === 1`, `getBootstrapContent() <= 5116` B, and `.opencode/agents/orchestrator.md <= 16384` B are **untouched** (this phase does NOT edit `orchestrator.md` or `using-sdlc-lean/SKILL.md`).
3. **100% backward compatibility with existing tests & pool files:**
   - Existing `muscle-pool.json` files without `tier`/`reset_utc_hour`/`daily_cap` continue to validate cleanly.
   - When all slots share default `tier` (`2`) and unrated prior score (`85`), selection degrades to **exact round-robin** (`0 → 1 → 2 → … → 0`), keeping all existing `test-muscle-runtime-pool.mjs` assertions green.
   - Unit tests that isolate `XDG_CONFIG_HOME` (without `XDG_STATE_HOME`) MUST NEVER read or mutate the user's real `~/.local/state/sdlc-lean/muscle-state.json`.
4. **Security & fail-open:**
   - State file mode `0o600`, dir `0o700`, `lstatSync` symlink refusal, `O_NOFOLLOW` reads, atomic temp-rename writes, `MUSCLE_STATE_MAX_BYTES = 32768`.
   - Never persist API keys, credentials, prompts, or raw error bodies — only slot IDs, ISO timestamps, numeric counters, and numeric score summaries.
   - Every runtime hook path fails open and never auto-spends on paid models.

---

## Problem Statement (Evidence-Backed)

Observed across 840+ real MUSCLE subagent runs (Dec 22–29):
1. **Per-repo cooldown blindness & 500-row ceiling:** `<repo>/.sdlc/cooldown.jsonl` tracks cooldowns per repo even though free quotas are per provider account across the entire machine, and silently stops appending at `COOLDOWN_MAX_ROWS = 500`.
2. **Header-less daily limits:** OpenRouter returns `X-RateLimit-Reset`, but `opencode-go` and `console-nvidia` often emit bare `429`s without reset headers — causing repeated 5-min bounce-backs when daily quota is exhausted.
3. **Blind round-robin ignores quality/reliability:** Empirical 7-day data shows clear separation (`iceman`: 98.6% ok / 2 stalls; `openrouter nemotron`: 98.6% ok / 1 stall; `beam#max`: 95.7% ok / 10 stalls / 90 s median), yet rotation treats every slot identically.
4. **No next-day auto-promotion:** Falling back to a lower-tier backup today leaves you stuck on that backup tomorrow morning even after Tier-1 daily quotas reset at `00:00 UTC`.

---

## Pillar M1 — Global Daily State Store & Escalating Cooldown Ladder

### Target files
- `.opencode/plugins/sdlc-lean.js`
- `scripts/switch-muscle.mjs`
- `scripts/rotate-muscle.mjs`

### M1a — Optional Slot Metadata in `muscle-pool.json` (Backward-Compatible)
Extend `loadRuntimeMusclePool` (`.opencode/plugins/sdlc-lean.js` around line `3585`) to validate optional per-slot metadata (all-or-nothing rejection on invalid types/ranges):
- `tier`: optional integer `1`, `2`, or `3` (`1` = primary, `2` = secondary/default, `3` = backup). Reject non-integer or out-of-range values.
- `reset_utc_hour`: optional integer `0..23` (default `0` = UTC midnight).
- `daily_cap`: optional positive integer `1..100000` (informational / headroom hint).

Preserve these fields on every slot inside:
- `loadRuntimeMusclePool` (copy present optional fields onto `validatedSlots` entries)
- `_autoRotateRuntimePoolSync` (already writes `rt.slots`)
- `scripts/rotate-muscle.mjs` (already writes `rt.slots`)
- `scripts/switch-muscle.mjs` (`--runtime` preserves existing slot metadata for unchanged `bareId`s when updating a pool)

### M1b — Global State File (`muscle-state.json`)
Add exported constants and helpers in `.opencode/plugins/sdlc-lean.js`:
- `export const MUSCLE_STATE_SCHEMA = 'sdlc-lean/muscle-state@1';`
- `export const MUSCLE_STATE_MAX_BYTES = 32768;`
- `export const resolveMuscleStatePath = (env = process.env) => ...`
  - **Strict test-isolation precedence:**
    1. If `env.XDG_STATE_HOME` is non-empty string: require `path.isAbsolute`, return `path.join(xdgState, 'sdlc-lean', 'muscle-state.json')`, else `''`.
    2. Else if `env.XDG_CONFIG_HOME` is non-empty string: require `path.isAbsolute`, return `path.join(xdgConfig, 'sdlc-lean-state', 'muscle-state.json')`, else `''` *(guarantees tests setting only `XDG_CONFIG_HOME` never touch real `~/.local/state/sdlc-lean/`!)*.
    3. Else use `env.HOME` or `os.homedir()`: require `path.isAbsolute`, return `path.join(home, '.local', 'state', 'sdlc-lean', 'muscle-state.json')`.
- `export const loadMuscleState = (env = process.env, explicitPath) => ...`
  - Symlink-refused (`lstatSync`), `O_NOFOLLOW`, `<= MUSCLE_STATE_MAX_BYTES`, validates `schema === MUSCLE_STATE_SCHEMA` and `slots` plain object.
  - Fails open to `{ schema: MUSCLE_STATE_SCHEMA, updated_at: null, slots: {} }` on missing or corrupt file.
- `export const saveMuscleState = (state, env = process.env, explicitPath) => ...`
  - Creates parent dir `0o700`, refuses symlinked dir/target, enforces serialized size `<= MUSCLE_STATE_MAX_BYTES`, writes atomically via `_writeFileAtomicNoFollow(..., 0o600, '.muscle-state.tmp')`.

Per-slot entry shape in `state.slots[bareId]`:
```json
{
  "status": "ready | cooling | daily_exhausted",
  "blocked_until": "2026-12-30T00:00:00.000Z",
  "strikes": 3,
  "strike_window_start": "2026-12-29T16:10:00.000Z",
  "last_429_at": "2026-12-29T16:30:00.000Z",
  "last_reason": "daily_header | escalating_429 | transient_429 | manual_exhaust",
  "daily_count_date": "2026-12-29",
  "daily_uses": 42,
  "rating": {
    "score": 94.2,
    "ok_pct": 98.6,
    "stall_pct": 0.7,
    "edit_err_pct": 1.2,
    "med_sec": 184,
    "sample_n": 296,
    "rated_at": "2026-12-29T16:40:00.000Z"
  }
}
```

### M1c — Daily-First Escalating Cooldown Ladder
Add pure exported helpers in `.opencode/plugins/sdlc-lean.js`:
- `export const computeNextUtcResetMs = (nowMs = Date.now(), resetUtcHour = 0) => ...`
  - Computes next occurrence of `resetUtcHour:00:00.000Z` strictly after `nowMs` (always between `> 0` and `<= 24 h` ahead).
- `export const recordMuscleFailureInState = (state, slotId, err, opts = {}) => ...` (pure update returning `{ nextState, status, blockedUntilMs, dailyExhausted, strikes }`):
  - `nowMs = opts.nowMs ?? Date.now()`, `resetUtcHour = opts.resetUtcHour ?? 0`.
  - Runs `_parseRateLimitInfo(err, nowMs)` first.
  - **Branch 1 — Explicit daily exhaustion** (`dailyExhausted === true` from `free-models-per-day*`, `openrouter_free_tier_daily`, or `X-RateLimit-Remaining === "0"` with reset > 5 m):
    - `status = 'daily_exhausted'`, `blockedUntilMs = cooldownUntilMs` (exact `X-RateLimit-Reset` clamped to `[5m, 24h]`, or `computeNextUtcResetMs(nowMs, resetUtcHour)` if no reset header), `last_reason = 'daily_header'`, `dailyExhausted = true`.
  - **Branch 2 — Header-less `429` escalating ladder** (handles `opencode-go`, `console-nvidia`, etc.):
    - Reset strike counter to `0` if previous `strike_window_start` is missing or `nowMs - Date.parse(strike_window_start) > 2 * 3600_000`.
    - Increment `strikes` (`1, 2, 3...`).
    - `strikes === 1`: `status = 'cooling'`, `blockedUntilMs = nowMs + 5 * 60_000`, `last_reason = 'transient_429'`, `dailyExhausted = false`.
    - `strikes === 2` (and within `30 * 60_000` of previous `last_429_at`, else treat as `30 min` anyway within 2 h window): `status = 'cooling'`, `blockedUntilMs = nowMs + 30 * 60_000`, `last_reason = 'escalating_429'`, `dailyExhausted = false`.
    - `strikes >= 3` within 2 h: `status = 'daily_exhausted'`, `blockedUntilMs = Math.min(computeNextUtcResetMs(nowMs, resetUtcHour), nowMs + MAX_DAILY_COOLDOWN_MS)`, `last_reason = 'escalating_daily'`, `dailyExhausted = true`.
    - *(If `err` carried an explicit `X-RateLimit-Reset` larger than the ladder value, use `Math.min(resetMs, nowMs + MAX_DAILY_COOLDOWN_MS)`.)*

Wire `loadMuscleState` + `recordMuscleFailureInState` + `saveMuscleState` into `recordCooldownOnFailure` (gated so `env === process.env && process.execArgv.includes('--test')` skips writing real home state; isolated test `env` always writes). Keep writing `<repo>/.sdlc/cooldown.jsonl` + `dispatch-ledger.jsonl` unchanged for full backward compatibility.

---

## Pillar M2 — Tiered + Rated Slot Selector & Next-Day Auto-Promotion

### Target files
- `.opencode/plugins/sdlc-lean.js`
- `scripts/rotate-muscle.mjs`

### M2a — Pure Selector (`selectBestMuscleSlot`)
Export `selectBestMuscleSlot(rt, state, opts = {})` in `.opencode/plugins/sdlc-lean.js`:
- Inputs:
  - `rt`: validated runtime pool from `loadRuntimeMusclePool` (`rt.slots`, `rt.pins`, `rt.active_index`).
  - `state`: global state from `loadMuscleState`.
  - `opts`: `{ nowMs = Date.now(), excludeId = null, cooldownDir = null, isCoolingDown = null }`.
- Behavior:
  1. Build blocked set from:
     - Global `state.slots[bareId]` where `status !== 'ready'` and `Date.parse(blocked_until) > nowMs`.
     - Repo `cooldownDir` (`readCooldowns(cooldownDir)` with `cooldown_until > nowMs`) and optional `isCoolingDown`.
     - Optional `excludeId` (bare-ID match, used when rotating off a failing slot).
  2. Filter `rt.slots` to healthy, safe, non-denied, non-secret, non-blocked slots. If none → return `null`.
  3. Rank remaining candidates by tuple:
     - **1st:** `tier` ascending (`slot.tier ?? 2`: `1` < `2` < `3`).
     - **2nd:** `score` descending (`state.slots[slot.id]?.rating?.score ?? 85`, rounded to 1 decimal).
     - **3rd (tie-break):** round-robin distance after `activeIdx`: `((idx - activeIdx - 1) % len + len) % len`.
  4. Return `{ pin, index, bareId, tier, score }` for the winner.

### M2b — Auto-Promotion on New Day (`reconcileMusclePromotion`)
Export `reconcileMusclePromotion(env = process.env, opts = {})` in `.opencode/plugins/sdlc-lean.js`:
- Inputs: `env`, `opts = { nowMs = Date.now(), dryRun = false, cooldownDir = null }`.
- Steps:
  1. Load `rt = loadRuntimeMusclePool(env)`; if `!rt`, return `{ changed: false, reason: 'no-runtime-pool' }`.
  2. Load `state = loadMuscleState(env)`.
  3. **Expire elapsed blocks:** for every `entry` in `state.slots`, if `entry.status !== 'ready'` and `(!entry.blocked_until || Date.parse(entry.blocked_until) <= nowMs)`, set `entry.status = 'ready'`, `entry.blocked_until = null`, `entry.strikes = 0`, `entry.strike_window_start = null` (preserve `entry.rating`!). Save cleaned state if any entry expired and `!dryRun`.
  4. Evaluate `best = selectBestMuscleSlot(rt, state, { nowMs, cooldownDir: opts.cooldownDir })` (with `excludeId = null`!). If `!best`, return `{ changed: false, reason: 'all-cooling' }`.
  5. Compare `best` against current active slot (`activeIdx = rt.active_index ?? 0`, `activeSlot = rt.slots[activeIdx]`):
     - Promote if ANY of:
       - Current active slot is currently `cooling` or `daily_exhausted`, OR
       - `best.tier < (activeSlot.tier ?? 2)`, OR
       - `best.tier === (activeSlot.tier ?? 2)` AND `best.score >= activeScore + 2.0` (hysteresis of `2.0` points avoids flip-flopping on noise!).
     - If promotion triggers AND (`opts.force === true` OR `rt.auto_rotate_on_429 === true`):
       - When `!dryRun`, call `_autoRotateRuntimePoolSync(env, rt, best.pin)` (syncs `~/.config/opencode/agents/*.md` + `muscle-pool.json`, triggers OpenCode live `agent.updated` hot-reload in `<200 ms`).
       - Return `{ changed: true, from: rt.pins[activeIdx], to: best.pin, reason: 'promoted' }`.
  6. Else return `{ changed: false, reason: 'already-best', activePin: rt.pins[activeIdx] }`.

### M2c — Wire Into Rotation & Root Session Start
1. **`recordCooldownOnFailure`:** replace `resolveNextFreeLink(orderedPool, ...)` with `selectBestMuscleSlot(rt, nextState, { nowMs, excludeId: failedId, cooldownDir: dir })` when `hasRt` is true (keep `resolveNextFreeLink` fallback for static single-link `POOL`).
2. **`scripts/rotate-muscle.mjs`:** use `plugin.selectBestMuscleSlot(rt, state, { excludeId: currentPin, cooldownDir: path.join(absRoot, '.sdlc') })` so manual rotation respects global daily blocks, tiers, and ratings while staying round-robin on unrated equal-tier pools!
3. **V2 `ctx.session.hook('prompt')` (`.opencode/plugins/sdlc-lean.js` right after `writeStatus(sessionID)`):**
   ```js
   if (!process.execArgv.includes('--test')) {
     try {
       const promo = reconcileMusclePromotion(process.env, { cooldownDir: root ? path.join(root, '.sdlc') : null });
       if (promo?.changed) {
         console.error(`[sdlc-lean] auto-promoted MUSCLE pin -> ${promo.to}`);
       }
     } catch { /* fail-open */ }
   }
   ```
   - Runs ONLY on Turn-1 of a new root session (same gate as `writeStatus(sessionID)`), zero KV-cache impact, zero extra hooks, zero effect on child sessions or unit tests!

---

## Pillar M3 — Empirical Rating Engine (`computeSlotRatings`)

### Target file
- `scripts/muscle-manager.mjs` (new, zero deps, Node 20/22/24 compatible)

### Pure rating formula (`export const computeSlotRatings = (rows, opts = {}) => ...`)
- Input `rows`: array of MUSCLE child session summaries `{ model, idle_outcome, duration_sec, edit_errors, last_step_cutoff, rate_limited_429 }`.
- Constants (exported for test verification):
  - `PRIOR_WEIGHT = 5` (Bayesian smoothing so a brand-new slot like `console-nvidia#high` starts at neutral `85.0` instead of `0` and converges smoothly as `n` grows).
- Per normalized `bareId`:
  - `n` = total finished/interrupted runs (exclude currently running `idle_outcome === null && duration_sec < 30`).
  - `ok` = count where `idle_outcome === 'succeeded'`.
  - `stalls` = count where `idle_outcome === 'interrupted'`.
  - `fails` = count where `idle_outcome === 'failed'`.
  - `reliability = (ok + PRIOR_WEIGHT * 0.95) / (n + PRIOR_WEIGHT)` *(weight: **50**)*
  - `cleanliness = 1 - Math.min(1, (((edit_errors_runs * 0.7) + (cutoff_runs * 0.3)) + PRIOR_WEIGHT * 0.10) / (n + PRIOR_WEIGHT))` *(weight: **20**)*
  - `speed`: if `n > 0`, `rawSpeed = clamp(1 - (median_sec - 60) / 360, 0.2, 1.0)`; smoothed `(rawSpeed * n + PRIOR_WEIGHT * 0.75) / (n + PRIOR_WEIGHT)` *(weight: **15**)*
  - `quota_health = 1 - Math.min(1, ((rate_limited_runs * 4) + PRIOR_WEIGHT * 0.05) / (n + PRIOR_WEIGHT))` *(weight: **15**)*
  - `score = round(50 * reliability + 20 * cleanliness + 15 * speed + 15 * quota_health, 1)`
- Returns map `{ [bareId]: { score, ok_pct, stall_pct, edit_err_pct, med_sec, sample_n, rated_at } }`.

### Read-only OpenCode DB loader (`loadMuscleTelemetry(dbPath, { days = 7 })`)
- Default DB: `XDG_DATA_HOME/opencode/opencode.db` (`~/.local/share/opencode/opencode.db`).
- Strict `lstatSync` symlink & regular-file refusal (exit `2` on symlink or missing DB).
- Dual Node 22+ `node:sqlite` (`{ readOnly: true }`) + Node 20 `python3` `?mode=ro` fallback.
- Indexed query ONLY on `session_v2 WHERE parent_id IS NOT NULL AND agent IN ('explorer','implementer','test-writer','debugger','verifier') AND time_created >= ?`, then chunked `WHERE session_id IN (...)` on `session_message` (for `429` errors) and `session_part` (for `edit`/`write` errors) — finishes in `<1 s` on a 3.5 GB DB!

---

## Pillar M4 — Unified CLI (`scripts/muscle-manager.mjs`), Installer & `package.json`

### Target files
- `scripts/muscle-manager.mjs` (new)
- `scripts/install-global.mjs` (ship as `muscleManager`, manifest-tracked)
- `package.json` (add `"muscle": "node scripts/muscle-manager.mjs"`)

### CLI subcommands
Dual-layout plugin loader (`../plugins/sdlc-lean.js` and `../.opencode/plugins/sdlc-lean.js`, same pattern as `rotate-muscle.mjs`).

| Command | Behavior |
|---|---|
| `status [--json]` | Loads `muscle-pool.json` + `muscle-state.json` (expiring stale locks in memory for display), prints crisp Markdown table: Active (`*`), Index, Pin, Tier, Score (`n`), 7d OK%/Stalls/Med-s, Quota Status (`READY`, `COOLING (Xm)`, `EXHAUSTED until YYYY-MM-DD HH:MMZ`), Strikes. |
| `rate [--days 7] [--db <path>] [--dry-run] [--json]` | Reads `opencode.db` read-only, computes `computeSlotRatings`, updates `rating` block per slot in `muscle-state.json` (`0o600`), prints refreshed scoreboard. |
| `select [--dry-run] [--json]` | Runs `reconcileMusclePromotion(process.env, { force: true, dryRun })` — switches immediately to the highest-ranked `ready` slot (exits `0` if ready/promoted, `1` if all slots blocked, `2` if no runtime pool). |
| `exhaust <idx\|id\|active> [--hours <N>\|--until <ISO>\|--utc-midnight]` | Manually marks slot `daily_exhausted` (default: next `reset_utc_hour`, clamped ≤24 h) and immediately selects the next best `ready` slot (great for silent hangs!). |
| `clear <idx\|id\|all>` | Clears `cooling`/`daily_exhausted` status and strikes back to `ready`. |
| `set-tier <idx\|id> <1\|2\|3> [--reset-hour <0..23>] [--daily-cap <N>]` | Atomically updates slot metadata in `muscle-pool.json` (`0o600`) without requiring a re-probe. |
| `--help` / `-h` | Prints usage and exits `0`. |

### `scripts/install-global.mjs`
- Add `{ from: 'scripts/muscle-manager.mjs', to: 'scripts/muscle-manager.mjs', kind: 'file', key: 'muscleManager' }` to `SOURCES`.
- Add `muscleManager: 0` to `summary` and `muscle-manager ${s.muscleManager ? 'yes' : 'no'}` to CLI output line.

---

## Pillar M5 — Tests, Docs & Verification Gate

### Tests to add / update
1. **`tests/scripts/test-muscle-manager.mjs` (new):**
   - `computeSlotRatings`: neutral prior `85` for `n=0`; higher reliability/lower stalls/faster speed produces higher score; handles empty/malformed rows fail-open.
   - Escalating 429 ladder (`recordMuscleFailureInState`): strike 1 → 5 m `cooling`; strike 2 → 30 m `cooling`; strike 3 within 2 h → `daily_exhausted` until `computeNextUtcResetMs` + `dailyExhausted: true`; explicit OpenRouter `X-RateLimit-Reset` jumps straight to `daily_exhausted`.
   - Cross-repo global persistence: exhausting slot 0 in `repoA` makes `selectBestMuscleSlot` / `rotateRuntimeMuscle` in `repoB` skip slot 0 immediately.
   - Tiered selection & next-day auto-promotion (`reconcileMusclePromotion`): Tier 1 exhausted → falls back to Tier 2 → after `blocked_until` passes, `reconcileMusclePromotion` clears expired lock and auto-promotes back to Tier 1; hysteresis (`< 2.0` score delta) does NOT churn active slot.
   - CLI tests: `--help` (exit `0`), `status --json`, `set-tier`, `exhaust active` (marks exhausted + rotates), `clear all`, `rate --db /missing` (exit `2`), `rate --db <symlink>` (exit `2`).
2. **`tests/scripts/test-muscle-runtime-pool.mjs`:**
   - Optional `tier`/`reset_utc_hour`/`daily_cap` accepted and preserved; invalid values (`tier: 0`, `tier: 4`, `reset_utc_hour: 24`, `daily_cap: -1`) rejected all-or-nothing.
3. **`tests/scripts/test-install-global.mjs`:**
   - Assert `summary.muscleManager === 1` and installed `scripts/muscle-manager.mjs` exists.

### Docs to update (brief)
- `README.md`, `USAGE.md`, `AGENTS.md`: document `npm run muscle -- status|rate|select|exhaust|clear|set-tier`, global `~/.local/state/sdlc-lean/muscle-state.json`, daily escalating cooldowns, and Turn-1 auto-promotion. (Do **NOT** edit `orchestrator.md` or `using-sdlc-lean/SKILL.md`.)

### Final Verification Checklist
1. `npm run verify` → `56` skills / `0` fail, all tests pass (`0` fail).
2. `npm run eval` → dry run, `44` probes, exit `0`.
3. Byte caps unchanged: `getBootstrapContent() <= 5116` B, `orchestrator.md <= 16384` B, `POOL.length === 1`.
4. Live smoke against your real `~/.config/opencode/muscle-pool.json` + `~/.local/share/opencode/opencode.db`:
   - `node scripts/muscle-manager.mjs rate` (`< 2 s`, exit `0`, writes `~/.local/state/sdlc-lean/muscle-state.json` `0o600`).
   - `node scripts/muscle-manager.mjs status` (clean 5-slot scoreboard showing empirical scores + `READY` / `EXHAUSTED` state).
   - Verify `python3` fallback works too (`--force-python` or direct unit test).
5. Commit cleanly on `main` (include `docs/design/0017-muscle-daily-quota-and-rating-engine.md`; do **NOT** push unless asked), run `npm run install:global`, confirm `dirty: false`, `muscle-manager yes`, and 5-slot `muscle-pool.json` preserved.
6. Remind user to restart `opencode serve --service` once at a safe pause.
