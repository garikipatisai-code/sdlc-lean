---
spec: docs/specs/2026-12-14-greedy-all-three.md
status: draft
approved_by:
approved_at:
files:
  - scripts/greedy-all-three-gate.mjs
  - tests/scripts/test-greedy-all-three-gate.mjs
  - docs/greedy-all-three.md
allow:
  - scripts/greedy-all-three-gate.mjs
  - tests/scripts/test-greedy-all-three-gate.mjs
  - docs/greedy-all-three.md
---

# Greedy-All-Three Plan (2026-12-14)

Spec: docs/specs/2026-12-14-greedy-all-three.md
Status: draft / unapproved (`approved_by`/`approved_at` empty — human approval unverified; no active spec gate; never self-approve)

Goal: Every task maximizes correctness, speed, resources inside hard floors; on conflict stops, never degrades. Non-goals: no core fork, no auto-spend past cap, no skipped verification.

## Task 1 — Gate scaffold + correctness floor (AC1)

- Files: `scripts/greedy-all-three-gate.mjs`
- Create the greedy-all-three gate CLI (zero new deps, fail-closed on missing evidence): require fresh verification command + exit outcome before pass.
- Verify: `node scripts/greedy-all-three-gate.mjs --help` exits 0; missing verify evidence exits non-zero.

## Task 2 — Resource ceiling (AC2)

- Files: `scripts/greedy-all-three-gate.mjs`
- Enforce budget + scope ceiling: parse declared budget/files/allow scope; STOP on breach (over-budget, out-of-scope file, banned auto-spend past cap).
- Verify: unit case with over-budget/out-of-scope input returns STOP verdict, not pass.

## Task 3 — Speed-inside-floors + ledger fields (AC3, AC4)

- Files: `scripts/greedy-all-three-gate.mjs`
- Speed claim is measurement-gated (recorded measurement required, no bare speed claim); emit ledger fields `run,domain,sources,claims,budget,result,verdict` plus `cmd`+`outcome` per check.
- Verify: run with a measured command records cmd+outcome and all ledger fields; unmeasured speed claim is rejected.

## Task 4 — Tests for floors, ceiling, and stop+escalate (AC1–AC5)

- Files: `tests/scripts/test-greedy-all-three-gate.mjs`
- Cover: fresh-verify pass/fail (AC1), budget/scope breach (AC2), measurement-gated speed (AC3), ledger field completeness (AC4), STOP + honest handover + CEO brief + `requires_clarification` on breach (AC5).
- Verify: `node --test tests/scripts/test-greedy-all-three-gate.mjs` exits 0.

## Task 5 — Docs + full verification (AC4, AC5)

- Files: `docs/greedy-all-three.md`
- Document usage, floors/ceiling, ledger format, and stop+escalate / CEO 6-field brief behavior; reference the spec by pointer (no core fork/restate).
- Verify: `node scripts/validate-skills.mjs` exits 0; `node --test tests/scripts/test-greedy-all-three-gate.mjs` exits 0; `node scripts/spec-check.mjs status` exits 0 (no active gate claimed); no secrets.

| # | Task | Verify |
|---|---|---|
| 1 | Correctness floor lock | node --test tests/scripts/test-greedy-all-three-gate.mjs |
| 2 | Resource ceiling lock | node --test tests/scripts/test-greedy-all-three-gate.mjs |
| 3 | Speed-inside-floors | node --test tests/scripts/test-greedy-all-three-gate.mjs |
| 4 | Ledger evidence fields | node scripts/validate-skills.mjs |
| 5 | Stop+escalate path | node scripts/spec-check.mjs status |
