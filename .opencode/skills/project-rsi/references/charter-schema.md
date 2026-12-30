# Project RSI — Schemas & `rsi-gate.mjs` CLI Reference

All state lives inside the **external target repository** under `.sdlc/rsi/` (`0o700` dirs, `0o600` files, `O_NOFOLLOW`, atomic temp-rename writes, secret-scanned). Never run against `sdlc-lean`, `~/.config/opencode/`, or `~/.local/state/sdlc-lean/`.

## 1. Charter — `.sdlc/rsi/charter.json`

Schema: `sdlc-lean/rsi-charter@1`

```json
{
  "schema": "sdlc-lean/rsi-charter@1",
  "slug": "parser-speedup",
  "goal": "Reduce median parse latency on benchmark corpus without parity regressions",
  "created_at": "2026-12-29T18:00:00.000Z",
  "seams": ["src/parser/**"],
  "protected": [
    ".opencode/**",
    ".sdlc/rsi/charter.json",
    ".sdlc/rsi/baseline.json",
    ".github/workflows/**"
  ],
  "rewrite_paths": [],
  "max_iterations": 5,
  "max_files_per_iter": 8,
  "deadline_utc": "2026-12-30T18:00:00.000Z",
  "allow_tiers": [1, 2, 3, 4],
  "export_docs": false
}
```

Validation rules:
- `slug`: `^[a-z0-9][a-z0-9-]{0,63}$`.
- `goal`: 1–500 chars, secret-free.
- `seams`: 1–20 relative globs, no `..`, no absolute paths, never `.opencode/**` or `.sdlc/**`.
- `protected`: always merged with the 4 default protected globs (cannot be stripped even if charter JSON is edited).
- `rewrite_paths`: optional globs opened only for Tier 3/4 after CEO Brief approval (cannot target `.opencode/**` or `.sdlc/**`).
- `max_iterations`: integer `1..50` (default `5`).
- `max_files_per_iter`: integer `1..50` (default `8`; excludes additive test files in Tier 1).
- `deadline_utc`: optional strict ISO UTC timestamp strictly in the future.
- `allow_tiers`: non-empty subset of `[1, 2, 3, 4]`.

## 2. Dossier Manifest — `.sdlc/rsi/dossier-manifest.json`

Schema: `sdlc-lean/rsi-dossier-manifest@1`

```json
{
  "schema": "sdlc-lean/rsi-dossier-manifest@1",
  "updated_at": "2026-12-29T18:10:00.000Z",
  "charter_slug": "parser-speedup",
  "dossier_hashes": {
    ".sdlc/rsi/dossier/00-architecture.md": "<sha256>"
  },
  "seam_hashes": {
    "src/parser/lexer.py": "<sha256>"
  }
}
```

## 3. Ratchet History — `.sdlc/rsi/history.jsonl`

Schema: `sdlc-lean/rsi-history@1` (append-only, `<= 1000` rows / `2 MB`)

```json
{"schema":"sdlc-lean/rsi-history@1","ts":"2026-12-29T19:00:00.000Z","commit":"abc1234","tier":1,"primary":"p95_ms","min_delta":5,"before":210,"after":185,"delta":-25,"improvement":25,"baseline_sha256":"<sha256>"}
```

## 4. Differential Oracle Corpus — JSONL (`<= 2 MB`, `<= 500` cases)

Each non-empty line:

```json
{"id":"basic-expr","args":["--json"],"stdin":"1 + 2 * 3\n","check_stderr":false}
```

Fields:
- `id` (optional string): label for divergence reporting.
- `args` (optional array of strings, no NUL): appended to `legacyArgv`/`candidateArgv`.
- `stdin` (optional string, default `""`).
- `check_stderr` (optional boolean, default `false`): when `true`, trimmed stderr must match exactly.

## 5. `rsi-gate.mjs` CLI Cheat Sheet

Exit codes: `0` pass/ok · `1` gate failure (stale/incomplete dossier, diff violation, oracle divergence, ratchet rejected) · `2` hard block / error (self-target, symlink/escape, secret, tamper, bad args, empty corpus).

```sh
# 1. Hard self-target check (MUST pass before any RSI action)
node ~/.config/opencode/scripts/rsi-gate.mjs check-target --root . [--json]

# 2. Initialize charter
node ~/.config/opencode/scripts/rsi-gate.mjs init --root . \
  --slug parser-speedup --goal "Cut parse p95 by >=20%" \
  --seams "src/parser/**" [--protected "config/**"] [--rewrite-paths "crates/parser/**"] \
  [--max-iterations 5] [--max-files 8] [--deadline-utc 2026-12-30T18:00:00Z] \
  [--allow-tiers 1,2,3,4] [--export-docs] [--force] [--json]

# 3. Validate dossier completeness, unknowns, secrets & freshness
node ~/.config/opencode/scripts/rsi-gate.mjs dossier-check --root . [--export-docs] [--json]

# 4. Anti-Goodhart diff gate (protected paths, seam scope, test deletions/skips/trivial asserts, Tier-1 file cap)
node ~/.config/opencode/scripts/rsi-gate.mjs verify-diff --root . --base <sha> [--tier 1|2|3|4] [--json]

# 5. Cross-language black-box differential parity oracle (strict shell:false)
node ~/.config/opencode/scripts/rsi-gate.mjs diff-oracle --root . \
  --legacy '["python3","legacy_cli.py"]' \
  --candidate '["./target/release/fast_cli"]' \
  --corpus .sdlc/rsi/corpus.jsonl \
  [--mode exact|json|tolerance] [--tolerance 1e-6] [--timeout-ms 10000] [--json]

# 6. Monotonic baseline ratchet (reuses metric-gate.mjs evaluateMetrics + freezeBaseline)
node ~/.config/opencode/scripts/rsi-gate.mjs ratchet --root . \
  --baseline .sdlc/rsi/baseline.json --current .sdlc/rsi/current.json \
  --primary p95_ms:5 [--commit <sha>] [--tier 1] [--json]

# 7. Inspect campaign status
node ~/.config/opencode/scripts/rsi-gate.mjs status --root . [--json]
```
