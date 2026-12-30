---
name: using-sdlc-lean
description: Use when starting any conversation - establishes how to find and use SDLC skills, requiring a skill check before ANY response including clarifying questions
---

<SUBAGENT-STOP>
Dispatched subagent: ignore this skill — the parent already ran the workflow.
</SUBAGENT-STOP>

<EXTREMELY-IMPORTANT>
If there is even a 1% chance a skill might apply, you MUST invoke it — no choice, no negotiation.
Never ask the user to pick a mode or workflow — infer and proceed.
</EXTREMELY-IMPORTANT>

## The Rule

Check skills BEFORE any reply (questions too). Announce "Using [skill] to [purpose]"; follow it. Reply per `communicating-concisely` (STE-lite, 30s, visuals).

<!-- HOLISTIC-CORE:BEGIN -->
## Holistic core (single owner)

Router picks a domain by pointer; domain consumes the core. Never fork or copy it.

Steps, fixed order: `retrieve` → `verify` → `merge` → `prove`.

Budget + single merger live here only; no domain sets a budget or merges twice.

Provenance snapshot (one per run, same fields everywhere): `run`, `domain`, `sources`, `claims`, `budget`, `result`, `verdict`.
<!-- HOLISTIC-CORE:END -->

## Auto-Routing (infer intent, do not ask)

Classify, run, announce route in 1 line. Pipeline first.

- Web game → `web-game-development`.
- Feature / "build X" → **feature**: explore → `brainstorming` (HARD GATE) → `writing-plans` → execute → review → verify.
- Autonomy ("keep going until") → `orchestrator` (`autonomous-loop`).
- UI build → `frontend-design`. Review/a11y → `ui-review`. Approval → `intent-preview`. Tiers → `autonomy-dial`.
- Bug / failing test → **bugfix**: `systematic-debugging`, no guesses.
- Cleanup → **refactor**: impact first; side items → debt ledger.
- Security / auth / data → **security-audit** (read-only) + `reviewing-security`.
- Spec → `writing-plans`, `executing-plans` or `subagent-driven-development`.
- Done claim → `verification-before-completion`. Big diff → `lean-review`.
- Schemas → `evolving-schemas`. Perf → `investigating-performance`. Isolation → `using-git-worktrees`.
- Capability gap → `acquiring-capabilities` (reuse first).
- Research/SOTA → `deep-research`. Options → `option-selection`.
- Experiment → `research-protocol` (frozen).
- Many tasks → `dispatching-parallel-agents`.
- OpenCode host release/update → `dependency-upgrade` (OpenCode release-adoption runbook).
- Colab run/release → `colab-lifecycle`.
- Project RSI ("recursively improve", "/rsi") → `project-rsi` (external repos only, never self).
- Model routing → orchestrator Model routing.

Ambiguous? Pick safer route.

## Default posture (envelope-first)

Goal → draft envelope → one chat yes → commit envelope + auth ledger line → machine-approve → loop alone → machine-close. Human `/approve`+hash is fallback-only; widening needs its own commit+auth.

## Auto-Intensity

Match scrutiny to weight; never ask:

- **Trivial** (typo, 1-line): build directly; skip `brainstorming`.
- **Standard** (default): lean ladder.
- **Architectural** (new system/dep, cross-cutting): challenge needs, delete first, full `brainstorming`.

## Lean Ladder (every response)

Stop at first rung that holds:

1. **Need it?** Speculative = skip, say so. (YAGNI)
2. **In repo?** Reuse helper/pattern.
3. **Stdlib?** Use it.
4. **Native?** Platform over lib over code.
5. **Installed dep?** Reuse; never add for a few lines.
6. **One line?** One line. 7. **Else:** minimal working code.

No unrequested abstractions. Delete over add. Boring over clever.

## Safety Carve-Outs (ALWAYS ON)

Never cut: trust-boundary validation, data-loss handling, security, accessibility, explicit requests, one runnable check for non-trivial logic.

## Red Flags (STOP)

| Thought | Reality |
|---|---|
| "Just a question" | Still a task — check skills. |
| "No skill needed" | If one exists, use it. |
| "I remember it" | Re-read — skills evolve. |
| "Build it myself" | Reuse trusted sources first. |
| "From memory" | Cite sources — deep-research. |
| "Overkill" | Simple grows — check. |
| "Ask workflow?" | Never. Infer and go. |
| Long, no visual | 30s budget breached — cut. |
