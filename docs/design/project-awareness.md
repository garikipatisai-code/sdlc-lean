# Project awareness (always-fresh) — design

## Goal
Keep agent/project context accurate without manual refresh by producing a **fresh, low-cost project map** at decision time and auto-refreshing it when files change. Success means: (1) each “ask → decide” flow uses a current map snapshot (not stale cached docs), (2) refresh happens automatically via a stdlib hash watcher with bounded work, (3) the bootstrap injection path can include a small, safe summary when available, and (4) behavior is **fail-open** (missing/stale/errored awareness never blocks core flows).

## Non-goals
- No new external service, daemon dependency, or hosted index required to function.
- No API keys/secrets management changes; never read or open `.env`/private keys for awareness.
- No full code RAG/vector DB pipeline in this design (explicitly rejected below).
- No replacement of all existing docs; this is awareness plumbing (map + refresh + injection hooks), not authoring policy.
- No “always-on” heavy background full-repo parsing on every keystroke; work is bounded and incremental by hashes.

## Alternatives
| Option | Why rejected |
|---|---|
| Do-nothing (rely on existing docs + manual reads) | Stale context is the failure mode; agents waste tokens/retries and make wrong-file edits. No automatic freshness or bounded refresh. |
| Full RAG (embeddings + vector index + query service) | Violates lean ladder/stdlib-only intent; adds infra, keys/cost risk, and operational surface. Overkill for “where is what / what changed” awareness vs token-budgeted maps. |
| Periodic full re-scan on timer only | Wasteful and still can be stale between ticks; does not react to edits. Worse cost profile than hash-gated refresh. |
| Watcher + full rebuild on any change | Simple but expensive on large trees; no dedupe by content hash and can thrash during bursts. |
| **Chosen (this design)**: stdlib hash watcher + memoized map + bootstrap inject + fail-open loop | Balances freshness and cost: hash memo skips unchanged files; watcher triggers incremental refresh; small map injected at bootstrap/compaction boundaries; any error degrades to “no extra context” (fail-open). Stdlib-only, no new service/keys. |

## Trade-offs
- Buys: fresher “ask → decide” context, bounded refresh cost via content hashes, predictable integration points (`bootstrap inject`, compaction/refresh hooks), and safety via fail-open.
- Gives up: no semantic retrieval ranking beyond map heuristics; no cross-repo/global index; freshness bounded by watcher fidelity and debounce policy (not instantaneous hard guarantees in all environments).
- Would change the decision if: repo scale demands sub-second global queries at massive size (consider targeted index) OR the project standardizes on an approved RAG/MCP memory service with budgets (then integrate, don’t fork). For most repos, AST/token-budget map + hash memo is sufficient.

## Trace
| Requirement | Design | Test |
|---|---|---|
| R1: Fresh map at decision time | “ask → fresh map → decide” path reads current memoized map or triggers on-demand refresh if stale/missing (stdlib file hashes). | `node --test tests/.../project-awareness*` (or integration check) verifying map timestamp/hash invalidation drives refresh before decision hook. |
| R2: Auto-refresh on changes (stdlib, hash memo) | Filesystem watcher (stdlib) enqueues changes; refresh recomputes hashes, rebuilds only changed entries, updates memo cache. | Unit test: mutate fixture file → hash changes → map entry rebuilt; unchanged files skipped. |
| R3: Bootstrap injection (small, safe) | `getBootstrapContent`/bootstrap path appends a compact awareness summary when available; capped size; never includes secrets. | Test asserting bootstrap output includes summary when map present and omits it on error/absence (fail-open). |
| R4: Fail-open behavior | Any watcher/parse/hash error logs/returns empty awareness; core ask/plan/execute flows continue without injected map. | Unit test simulating read/parse failure → no throw, empty/absent injection, exit/flow success. |
| R5: No new deps/services/keys | Implementation limited to stdlib (fs/path/crypto/timers/watch APIs available in Node runtime used by repo); no network calls required. | Static review + lint/validate scripts unchanged; CI `npm run verify` remains green. |

## Review findings
| # | Perspective | Finding | Disposition |
|---|---|---|---|
| 1 | requirements | Concretize R1 “fresh map at decision time” path (docs/design/project-awareness.md:30): name exact entrypoint/hook that triggers on-demand refresh before loading memoized map. | defer (owner implementer) |
| 2 | operability | Define debounce + bounded queue/coalescing for AutoRefresh (docs/design/project-awareness.md:59-60): specify debounce window, max queue size, drop/coalesce policy with test coverage. | defer (owner implementer) |
| 3 | security | Prevent symlink escape in watcher/refresh traversal (docs/design/project-awareness.md:59-61): use lstat + realpath containment so resolved paths stay within repo root before hash/rebuild. | defer (owner implementer) |
| 4 | security | Harden R1/on-demand path handling (docs/design/project-awareness.md:31): normalize+resolve inputs/events and enforce startsWith(repoRoot) to block path traversal. | defer (owner implementer) |
| 5 | security | Avoid secret leakage via awareness content (docs/design/project-awareness.md:31-36, bootstrap notes): store only paths+hashes+bounded metadata; forbid/redact .env/private-key patterns and never embed file contents in injected summary. | defer (owner implementer) |
| 6 | failure | Bound refresh work under thrash/DoS (docs/design/project-awareness.md:59-60): cap enqueue size, coalesce duplicates, debounce; fail-open on overflow instead of unbounded rebuild loops. | defer (owner implementer) |
| 7 | operability | Prevent size blowup in map/injection (docs/design/project-awareness.md:27-36): enforce hard KB cap for memo map/bootstrap summary; deterministic truncation marker; fail-open if exceeded. | defer (owner implementer) |
| 8 | requirements | Make R5 stdlib-only check explicit (docs/design/project-awareness.md:34): list allowed Node stdlib modules/APIs and add static/CI note to prevent new deps/services/keys. | defer (owner implementer) |

## Leading indicators
- Issues caught pre-implementation: 7 (from code-reviewer + security-reviewer merged findings)
- Review coverage: 2/2 perspectives received (code-reviewer, security-reviewer)
- Requirements traced to tests: 5/5 traced (R1–R5 in Trace table); 3 deferred hardening notes (symlink containment, traversal guard, secret/redaction + size/queue bounds hardening) to be enforced in implementation/tests

## Flow (ask → fresh map → decide + auto-refresh loop)
```mermaid
flowchart TD
  A[User ask / task start] --> B{Awareness map cache fresh?}
  B -- yes --> C[Load memoized map (hash-validated)]
  B -- no/missing --> D[On-demand refresh: hash scan + rebuild changed entries]
  D --> C
  C --> E[Inject compact summary into bootstrap/decision context (fail-open if error)]
  E --> F[Decide / plan / act]

  subgraph AutoRefresh[Auto-refresh loop (background)]
    W[Stdlib FS watcher emits change events] --> Q[Debounce + enqueue paths]
    Q --> H[Re-hash changed files; skip unchanged]
    H --> M[Rebuild only dirty map entries; update memo]
    M --> S[Mark cache fresh; next ask uses updated map]
  end

  F -.-> W
```

Notes (design constraints): stdlib-only, content-hash memo to avoid redundant work, bootstrap injection is small and secret-safe, and any failure in watcher/refresh/injection is **fail-open** (awareness omitted, core flow continues).