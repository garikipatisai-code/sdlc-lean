---
description: Run bounded Project RSI on an external repository (never on sdlc-lean itself)
agent: build
---

> Core seam: all work consumes the one shared core in `using-sdlc-lean` by pointer; never fork, duplicate, or restate it.

Bounded recursive self-improvement (RSI) on an **external** repository only — never `sdlc-lean`, `~/.config/opencode/`, or `~/.local/state/sdlc-lean/`. Target/goal: $ARGUMENTS.

Follow `project-rsi` in order:

1. **Self-guard & Charter** — run `node ~/.config/opencode/scripts/rsi-gate.mjs check-target --root .` first (hard stop on exit `2`), then `rsi-gate.mjs init`.
2. **4-Layer Dossier** — map L0/L1/L2 via `explorer` (`code-outline.mjs`, `ast-grep`, `rg`) and seal with `rsi-gate.mjs dossier-check`.
3. **Lock & Baseline** — add characterization tests (`test-writer`) and freeze `.sdlc/rsi/baseline.json` (`metric-gate.mjs freeze`).
4. **Tier 1–4 Ratchet** — iterate in isolated `rsi/<slug>` worktree (`verify-diff`, `metric-gate check`, `diff-oracle` for Tier 3/4, BRAIN critics, `ratchet`). Human approves Tier 3/4 rewrites (CEO Brief + spike) and ALWAYS merges.
