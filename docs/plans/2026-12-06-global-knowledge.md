---
spec: docs/design/global-knowledge.md
status: approved
approved_by: appusai
approved_at: 2026-12-05T17:33:32.580Z
files:
  - scripts/global-knowledge.mjs
  - .opencode/plugins/sdlc-lean.js
  - tests/scripts/test-global-knowledge.mjs
allow:
  - docs/plans/2026-12-06-global-knowledge-progress.md
  - docs/plans/2026-12-06-global-knowledge-evidence.json
---

# Global knowledge store plan

## Goal

Share vetted cross-project lessons from one global store without breaking sessions, leaking secrets, or widening safety gates. Next projects pull small tag-scoped slices; stale entries block use until re-Verified.

```mermaid
flowchart LR
  A[Project lessons] -->|curate + verify| B[Global store<br/>XDG_CONFIG_HOME or ~/.config]
  B -->|tag pull, capped, fail-open| C[Bootstrap / compaction inject]
  C -->|new lessons| A
```

## Architecture

- New `scripts/global-knowledge.mjs`: `resolveRoot()` → `readEntries()` → `injectScoped(tags)`; pure resolve/read/filter helpers reused from `scripts/project-awareness.mjs` (caps/memo/hash/fail-open).
- Consumes: global dir `$XDG_CONFIG_HOME/opencode/knowledge/` fallback `~/.config/opencode/knowledge/`; entry template files.
- Produces: capped string slice (≤1500 chars, ≤10 entries) for `getBootstrapContent` (:84) and `compactionContext` (:494) in `.opencode/plugins/sdlc-lean.js`.
- Dependency order: 1 (resolve+containment) → 2 (freshness/promotion) → 3 (scoped inject) → 4 (hardening + gate verify). Each builds on prior; no parallel edits to same helper.

## Tech Stack

- Node 20/22/24, zero-dep ESM (mirror `project-awareness.mjs` + plugin constraints).
- Tests: `node --test`; gate: `npm run verify` (`lint` + `node --test`).

## Spec

- Approved design: `docs/design/global-knowledge.md` (R1–R5 + Trace table lines 32–36, canonical path line 46, caps line 48, provenance line 50).

## Global Constraints

- Repo: `AGENTS.md` — plugin zero-dep/V1+V2/fail-open, bootstrap <5KB, safety guards by exact-known patterns only; `node scripts/validate-skills.mjs` + `node --test` via `npm run verify`; never touch `.env`/keys.

## Lean Constraints

- Ladder: reuse `project-awareness.mjs` caps/memo/fail-open + plugin `safeReadDoc`/`MAX_INJECT` patterns before new code; stdlib `fs/path/os` only; no new dep; no vector DB/RAG (design non-goal).
- Core pointer: prior `2afca50` core pointer reused, never forked.

## Review Focus

- Realpath containment + symlink/XDG-redirect rejection; secret block+entropy + `0600`/`0700` checks; `Verify` docs-only never exec; stale blocks use/promotion; caps enforced pre-inject; fail-open with no disk-fallback logging.

## Task table

| # | Task | Spec req | Files | Test | Expected | Verify |
|---|------|----------|-------|------|----------|--------|
| 1 | Store resolve + containment: `resolveRoot()` prefers non-empty `XDG_CONFIG_HOME`, else `~/.config`, root `<base>/opencode/knowledge/`; absent → empty fail-open; validate redirect owned + `0700` + not-symlink else ignore; all reads `lstat` non-regular reject + `realpath` under root | R1 (design:46) | `scripts/global-knowledge.mjs`, `tests/scripts/test-global-knowledge.mjs` | `node --test` cases: unset XDG→fallback; set XDG→used; missing dir→`[]` no throw; symlink-escape + outside-root rejected | `resolveRoot()` returns canonical root; missing/redirect-violation yields no entries, session continues | `node --test tests/scripts/test-global-knowledge.mjs` |
| 2 | Freshness + promotion gate: entry template `claim\|source\|date` + `Verify` + `Status` + `Review-by`; `past Review-by → stale`; stale blocks inject/promote until fresh re-`Verify` (then `verified` + new `Review-by`); promotion checklist requires re-run evidence | R2 (design:50) | `scripts/global-knowledge.mjs`, `tests/scripts/test-global-knowledge.mjs` | `node --test` cases: past `Review-by`→`stale` excluded; re-Verified→included with new date | Stale entries never injected/promoted; fresh entries carry provenance | `node --test tests/scripts/test-global-knowledge.mjs` |
| 3 | Scoped inject with caps: tag grammar `^[a-z0-9-]{1,32}$` + manifest-map + realpath containment; per-cycle ≤10 entries, ≤1500 chars total, per-entry pre-cap; wire slices into `getBootstrapContent`/`compactionContext` seams only | R3 (design:48; seams `.opencode/plugins/sdlc-lean.js:84/:494`) | `scripts/global-knowledge.mjs`, `.opencode/plugins/sdlc-lean.js`, `tests/scripts/test-global-knowledge.mjs` | `node --test` cases: bad tags rejected; 11-entry/oversize payload truncated to caps; bootstrap stays <5KB | Tag pull returns ≤10 entries / ≤1500 chars of relevant slices at seams | `node --test tests/scripts/test-global-knowledge.mjs` |
| 4 | Hardening + gate verify: root owned `0700`, files `0600`, owner/mode/hash fail-closed (fail-open only if absent); secret block+entropy → reject+audit, no write/inject; no disk-fallback logging; `Verify` never auto-exec; entries untrusted, never widen spec-gate; then full gate | R4, R5 (design:37) | `scripts/global-knowledge.mjs`, `.opencode/plugins/sdlc-lean.js`, `tests/scripts/test-global-knowledge.mjs` | `node --test` cases: secret-hit rejected + audit signal, no inject; bad mode/owner→fail-closed; tampered hash→excluded; Verify-string never executed | Secret/tamper inputs produce empty inject + audit, no throw, no exec, no gate widening | `npm run verify` |

## Requirement coverage

- [x] every AC maps to ≥1 task (R1→T1, R2→T2, R3→T3, R4+R5→T4)
- [x] every task names a spec req
- [x] no orphan task
- [x] no task edits its own grader

## Plan rubric (binary gate)

- [x] ACs mapped; tasks name reqs; no orphan; no grader edits
- [x] Localized multi-file with explicit order 1→2→3→4 + impact notes (no spike; scope known)
- [x] Files exact; Verify is a command; never "reviewed it"; Expected observable; one outcome/task
- [x] Frontmatter spec/status/files; approved_* empty; allow has progress+evidence; Goal+arch+stack+spec+constraints+review present; plan/spec immutable
