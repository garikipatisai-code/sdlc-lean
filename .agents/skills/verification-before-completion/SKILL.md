---
name: verification-before-completion
description: Use when about to claim work is complete, fixed, or passing, before committing, merging, or creating PRs. Fresh evidence required
---

# Verification Before Completion

> Core seam: all work consumes the one shared core in `using-sdlc-lean` by pointer; never fork, duplicate, or restate it.

**NO COMPLETION CLAIMS WITHOUT FRESH VERIFICATION EVIDENCE.** Stale results
(from before your last edit) do not count.

## Checklist (run now, cite results)

1. Focused tests for the change: command + pass result.
2. Full suite (or the repo's agreed scope): command + pass result.
3. Linters/type checks the repo uses: clean.
4. Spec/plan mapping: every requirement traces to a task with evidence.
5. Spec gate: `node scripts/spec-check.mjs verify --require-active` exits 0 with
   the same plan hash approved at the start; no out-of-scope files in the diff.
6. Diff self-review since last deploy/ref: `git diff <deploy-ref>...HEAD` (or full diff) read end to end — no strays, no secrets, no debug leftovers.

Test integrity. Never weaken, skip, delete, or rewrite a test/assertion, snapshot, fixture, or lint rule to pass; a changed assertion is a behavior change requiring approval.

If any item fails, fix and re-run from step 1. Report evidence inline
(command + outcome), never "should be passing" or "tests pass" without the run.
Verdict (one line): `SHIP` | `SHIP WITH FIXES` | `DO NOT SHIP` + blockers. Pre-ship scope = diff since last deploy ref. (wshobson e2e, https://github.com/wshobson/agents, 2025; anthropics webapp-testing, https://github.com/anthropics/skills, 2025)
Do not close the gate until the evidence above is recorded; do not report done
while `spec-check verify` fails.

## Verify recipe (write once, reuse every loop)

If `docs/verify-recipe.md` exists, run its commands and cite results. If it
does not, write it now from steps 1–3: the exact commands that must pass
before any completion claim. Autonomous loops reuse it — never re-derive
verification commands each round.
