# Project RSI — 4-Layer Dossier Template

Store working files under `.sdlc/rsi/dossier/` (`0o700` dir, `0o600` files) so upstream PR diffs remain clean. Use `rsi-gate.mjs dossier-check --root . --export-docs` to mirror sanitized markdown to `docs/rsi/` when requested.

Evidence grades on every non-trivial claim:
- `[observation]` — directly read from `file:line`, test output, or profiler output.
- `[inference]` — deduced from observations; state basis and risk.
- `[unknown]` — unverified. Prefix blockers with **`CRITICAL: UNKNOWN`** (blocks `dossier-check` until resolved).

Never record `.env` values, tokens, private keys, or high-entropy secrets in any dossier file.

---

## Layer 0 — `.sdlc/rsi/dossier/00-architecture.md`

```markdown
# L0 — Architecture Dossier: <project-name>

- **Commit:** `<sha>`
- **Primary language / runtime:** <e.g., Python 3.12 / Node 22 / Rust 1.84>
- **Entry points:** `<cli/server/lib path:line>`

## External Interfaces & Contracts
| Interface | Input / Protocol | Output / Exit Codes | Stability | Evidence |
|---|---|---|---|---|
| ... | ... | ... | stable / evolving | [observation] `file:line` |

## Runtime Flows (Big Picture)
```mermaid
flowchart LR
  In["Input"] --> Parse["Parse / Validate"] --> Core["Hot Core"] --> Out["Output"]
```

## Trust Boundaries & Security Notes
- <boundary, validation, untrusted inputs, sensitive paths>

## Canonical Verify & Benchmark Recipe
- Tests: `<cmd>` (pointer to `docs/verify-recipe.md`)
- Benchmark: `<cmd>` (median of `N >= 3` runs, hardware/flags recorded)
- Baseline profiler: `<cmd>`
```

Minimum size: `100` bytes (enforced by `rsi-gate.mjs dossier-check`).

---

## Layer 1 — `.sdlc/rsi/dossier/01-subsystems-invariants.md`

```markdown
# L1 — Subsystems & Invariants

| Subsystem | Paths | Responsibility | Public API Surface | Compatibility Invariants |
|---|---|---|---|---|
| ... | `src/...` | ... | ... | ... |

## Dependency & Bottleneck Map
- Heavyweight runtime costs (GIL, GC pauses, process startup, allocations, I/O syscalls) with `[observation]` profiler shares.
- External ceilings (network RTT, remote API, DB lock) — mark clearly if outside code control.

## Protected & High-Risk Areas
- Paths added to `charter.protected` (CI workflows, auth/crypto, migration history, lockfiles).

## Resolved / Open Unknowns
- None (or list non-critical `[unknown]` items; any `CRITICAL: UNKNOWN` blocks Phase 4).
```

Minimum size: `100` bytes (enforced by `rsi-gate.mjs dossier-check`).

---

## Layer 2 — `.sdlc/rsi/dossier/02-seams/<seam-slug>.md`

Create at least one seam card (one per focused module/subsystem inside `charter.seams`).

```markdown
# L2 — Seam Card: <seam-slug>

- **Files mapped:** `src/path/a.py`, `src/path/b.py`
- **Last checked commit:** `<sha>`

## Symbol Anchors (`code-outline.mjs` / `ast-grep`)
| Symbol | Location | Role | Callers | Callees |
|---|---|---|---|---|
| `fn_name` | `src/path/a.py:42-98` | ... | ... | ... |

## Profiled Hotspots & Complexity
- `<fn_name>`: `<% CPU / ms / allocs>` — `<O(...)>` `[observation]`

## Edge Cases & Implicit Contracts
- Empty input, Unicode/encoding, error/exit code behavior, ordering guarantees, concurrency.

## Characterization Test Gaps
- [ ] Gap 1: `<behavior lacking direct test>`
- [x] Gap 2: locked in `tests/test_seam_char.py::test_...`

## Candidate Hypotheses
1. `<hypothesis>` — expected delta `<metric>`, Tier `<1-4>`, risk `<low|med|high>`.
```

## Layer 3 — `.sdlc/rsi/dossier-manifest.json` (Generated)

Generated automatically by `rsi-gate.mjs dossier-check`: stores SHA-256 hashes of every dossier markdown file (`dossier_hashes`) and every file matched by `charter.seams` (`seam_hashes`). Whenever a seam file changes after sealing, `dossier-check` exits `1` and lists `staleFiles` so `explorer` updates only the affected seam card(s).
