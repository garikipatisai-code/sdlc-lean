---
name: project-rsi
description: Use when running bounded recursive self-improvement (RSI), profiled optimization loops, native FFI hot-path extraction, or high-ROI drop-in language rewrites on an external repository — never on sdlc-lean itself
---

> Core seam: all work consumes the one shared core in `using-sdlc-lean` by pointer; never fork, duplicate, or restate it.

Run bounded, evidence-backed RSI on **external** projects inside an isolated `rsi/<slug>` worktree. **Hard block:** never target `sdlc-lean`, `~/.config/opencode/`, or `~/.local/state/sdlc-lean/`.

Script path: `scripts/rsi-gate.mjs` (`~/.config/opencode/scripts/rsi-gate.mjs` globally; `npm run rsi -- ...`). Schemas and CLI cheat sheet: `references/charter-schema.md`. Dossier templates: `references/dossier-template.md`. Escalation ladder and rewrite ROI rubric: `references/rewrite-roi-framework.md`.

## Phase 0 — Self-Guard & Charter

1. Run `node ~/.config/opencode/scripts/rsi-gate.mjs check-target --root .` first. Exit `2` is a **hard stop** — never bypass or self-target.
2. Check existing `docs/verify-recipe.md`, `.sdlc/experiments.jsonl` (`experiment-ledger.mjs summary`), and `docs/debt-ledger.md`.
3. Draft the campaign charter (slug, goal, seam globs, protected paths, primary metric + `min_delta`, guardrails, iteration cap, optional UTC deadline via `scripts/research/phase.mjs`).
4. Initialize with `rsi-gate.mjs init --root . --slug <slug> --goal "<goal>" --seams "<globs>"`.

## Phase 1 — 4-Layer Dossier (Before Any Edit)

Fan out `$0` MUSCLE `explorer` workers (`code-outline.mjs`, `ast-grep`, `rg` — never bare `sg`) to write `.sdlc/rsi/dossier/` per `references/dossier-template.md`:

- **L0** `00-architecture.md` — runtime flows, external interfaces, trust boundaries, verify recipe.
- **L1** `01-subsystems-invariants.md` — module ownership, public API contracts, compatibility invariants.
- **L2** `02-seams/<mod>.md` — `file:line` outlines, callers/callees, profiled hotspots, edge cases, test gaps.

Seal with `rsi-gate.mjs dossier-check --root .` (optional `--export-docs` mirrors sanitized markdown to `docs/rsi/`). Zero `CRITICAL: UNKNOWN` and zero secrets allowed before editing code.

## Phase 2 — Characterization Lock & Frozen Baseline

1. Dispatch MUSCLE `test-writer` to add characterization tests locking under-tested seam behavior (`tests_failed == 0`).
2. Dispatch MUSCLE `verifier` to run `docs/verify-recipe.md` (median of `N >= 3` runs for noisy timing metrics).
3. Freeze `.sdlc/rsi/baseline.json` with `metric-gate.mjs freeze --current <cur.json> --rules <rules.json> --out .sdlc/rsi/baseline.json --commit <sha>`.

## Phase 3 — Ranked Backlog & Tier 1–4 Escalation

Rank candidate hypotheses by expected ROI / effort inside the target seam. Start at **Tier 1**. On 2 seam dead ends or a profiled runtime ceiling, climb the 4-Tier Ladder in `references/rewrite-roi-framework.md`:

- **Tier 1** (auto): in-place algorithm, data-structure, caching, I/O, or reliability fix (`<= 5` files target, charter cap enforced).
- **Tier 2** (CEO Brief if widening scope): same-language architectural or data-layout shift.
- **Tier 3** (mandatory CEO Brief + spike): native FFI kernel (`PyO3`/`NAPI-RS`/C++/Go/WASM) behind existing facade; `>= 3x` spike speedup + `diff-oracle` 0 divergences.
- **Tier 4** (mandatory CEO Brief + spike): drop-in language rewrite (Rust/Go/Zig/C++) only when all 4 gates in `references/rewrite-roi-framework.md` hold + black-box conformance suite first + `diff-oracle` 0 divergences.

## Phase 4 — Worktree Keep-or-Revert Ratchet

Use `using-git-worktrees` on branch `rsi/<slug>`; never mutate `main`. Keep 90%+ of reconnaissance, tests, edits, and checks on free MUSCLE workers (`explorer`, `test-writer`, `implementer`, `verifier`); BRAIN runs synthesis, ranking, and critic gates.

Per iteration (1 hypothesis, small diff):

1. `rsi-gate.mjs dossier-check --root .` — refresh any reported stale seam card before editing.
2. `implementer` applies the single hypothesis (no protected files, no test weakening).
3. `verifier` runs existing + characterization tests, `rsi-gate.mjs verify-diff --root . --base <iter-sha> --tier <t>`, `metric-gate.mjs check`, and (Tier 3/4) `rsi-gate.mjs diff-oracle`.
4. Fail / regress / diverge → atomic revert + `experiment-ledger.mjs log --verdict dead_end --why "..."`.
5. Pass + `>= min_delta` → mandatory BRAIN `code-reviewer` + `security-reviewer` critics (`CRITICAL`/`HIGH` → fix `<= 2` rounds or revert).
6. Clean → `rsi-gate.mjs ratchet --root . --baseline .sdlc/rsi/baseline.json --current <cur.json> --primary <metric:minDelta> --commit <sha> --tier <t>`, commit on `rsi/<slug>`, log `--verdict kept`, refresh seam card.

## Stop Rules & Handoff

Stop on iteration cap, UTC deadline (`phase.mjs`), 2 consecutive seam plateaus after `lit-search.mjs`, diminishing ROI (`< min_delta` twice), or human interrupt. Emit a concise **RSI Campaign Report** (kept commits, baseline→final table, dead ends, next tier recommendation, PR-ready `rsi/<slug>` branch). **Human always approves Tier 3/4 rewrites and merges/publishes.**
