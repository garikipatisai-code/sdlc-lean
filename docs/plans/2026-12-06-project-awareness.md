---
spec: docs/design/project-awareness.md
status: approved
approved_by: appusai
approved_at: 2026-12-05T15:18:55.887Z
files:
  - scripts/project-awareness.mjs
  - .opencode/plugins/sdlc-lean.js
  - tests/opencode/test-project-awareness.mjs
allow:
  - docs/plans/2026-12-06-project-awareness-progress.md
  - docs/plans/2026-12-06-project-awareness-evidence.json
---

# Project Awareness Plan (2026-12-06)

## Goal
Deliver project-awareness: a small stdlib Node module that builds/refreshes a fresh file map and exposes a concise awareness summary for the agent, integrated into plugin seams with security hardening and verification.

```mermaid
flowchart LR
  A[Repo files] --> B[scripts/project-awareness.mjs\ngetFreshMap/refreshIfStale/enqueueChange/buildAwarenessSummary]
  B --> C[.opencode/plugins/sdlc-lean.js\ngetBootstrapContent (:84)\ncompactionContext (:494)]
  C --> D[Injected awareness summary\n(reuse safeReadDoc/SENSITIVE_PATH_RE/normalizePosixPath/MAX_INJECT)]
  B -. core pointer 2afca50 .-> E[using-sdlc-lean core pointer]
```

## Architecture
- `scripts/project-awareness.mjs` (stdlib `fs`/`path`/`crypto` only): implement `getFreshMap`, `refreshIfStale`, `enqueueChange`, `buildAwarenessSummary`. Use content hashing/memo for freshness (R1). Provide deterministic summary output suitable for injection.
- Seams in `.opencode/plugins/sdlc-lean.js`: integrate at `getBootstrapContent` (around line 84) and at `compactionContext` (around line 494). Reuse existing helpers: `safeReadDoc`, `SENSITIVE_PATH_RE`, `normalizePosixPath`, `MAX_INJECT`. Do not duplicate logic.
- Core pointer: follow `using-sdlc-lean` core pointer `2afca50` (all work consumes the one shared core by pointer; never fork/duplicate/restate).

## Tech stack
- Node.js 20/22/24
- Tests: `node --test`
- Validation: `node scripts/validate-skills.mjs`
- Full verify: `npm run verify`

## Spec link
- `docs/design/project-awareness.md`

## Global Constraints
- Zero-dep. V1+V2 plugin compatibility. Fail-open behavior.
- Bootstrap remains `< 5KB` (no bootstrap bloat). No `#nosafety` bypass.
- Never open `.env`/private keys. No secrets in repo output.
- No widening scope via bash redirection or generated scripts outside allowed files.

## Lean Constraints
- Minimum code to satisfy tasks; no speculative abstractions.
- Reuse existing helpers/seams; avoid new dependencies.
- Keep injected summary small and bounded by `MAX_INJECT`.

## Review Focus
- Correctness of freshness/hash memo (R1) and stale refresh behavior.
- Watcher/debounce behavior is safe and fail-open.
- Injection points respect `SENSITIVE_PATH_RE`, normalization, and size limits.
- No secrets leakage; no bootstrap size regression beyond constraints.
- Tests cover the 4 required coverage points and pass under Node 20/22/24.

## Tasks
1. **Task 1 — hash-memo + R1 (core map freshness)**
   - Implement `getFreshMap`/memo keyed by content hash (stdlib `crypto`) and R1 refresh rules in `scripts/project-awareness.mjs`.
   - Verify: `node --test tests/opencode/test-project-awareness.mjs`

2. **Task 2 — watcher + debounce**
   - Add change intake via `enqueueChange` and debounced `refreshIfStale` in `scripts/project-awareness.mjs` (fail-open on FS errors).
   - Verify: `node --test tests/opencode/test-project-awareness.mjs`

3. **Task 3 — bootstrap inject**
   - Wire awareness summary into `.opencode/plugins/sdlc-lean.js` at `getBootstrapContent` (:84) using `buildAwarenessSummary`, reusing `safeReadDoc`/`SENSITIVE_PATH_RE`/`normalizePosixPath`/`MAX_INJECT`.
   - Verify: `node --test tests/opencode/test-project-awareness.mjs`

4. **Task 4 — security hardening**
   - Enforce sensitive-path filtering and injection caps; ensure no `.env`/private key reads; keep fail-open behavior in `.opencode/plugins/sdlc-lean.js` and `scripts/project-awareness.mjs`.
   - Verify: `node --test tests/opencode/test-project-awareness.mjs`

5. **Task 5 — verify + evidence**
   - Run full verification and record evidence artifacts under allowlist paths.
   - Verify: `node --test tests/opencode/test-project-awareness.mjs` and `npm run verify`

## Dependency
1 -> 2 -> 3 -> 4 -> 5

## Coverage
- Coverage targets: true, true, true, true (4x). Tests in `tests/opencode/test-project-awareness.mjs` must cover the specified behaviors for Tasks 1–4 and remain green under `npm run verify`.
| # | Task | Spec req | Files | Test | Expected | Verify |
|---|---|---|---|---|---|---|
| 1 | hash-memo map | R1 | scripts/project-awareness.mjs | unit | fresh map | `node --test tests/opencode/test-project-awareness.mjs` |
| 2 | watcher queue | R2 | scripts/project-awareness.mjs | burst | coalesce | `node --test tests/opencode/test-project-awareness.mjs` |
| 3 | bootstrap inject | R3 | .opencode/plugins/sdlc-lean.js | inject | capped fail-open | `node --test tests/opencode/test-project-awareness.mjs` |
| 4 | hardening | R4 | scripts/project-awareness.mjs | security | caps contain | `node --test tests/opencode/test-project-awareness.mjs` |
| 5 | verify | R5 | docs/plans/2026-12-06-project-awareness-evidence.json | full | green | `node --test tests/opencode/test-project-awareness.mjs and npm run verify` |
