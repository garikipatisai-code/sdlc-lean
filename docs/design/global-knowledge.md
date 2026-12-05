# Global general knowledge (design)

## Goal
Reduce repeat mistakes and repeated re-search across projects by providing a shared, vetted knowledge layer that is global (not inside any single repo) and aligned with existing project-awareness behavior. Success is measurable as fewer repeat errors/incidents of known classes and less time spent re-investigating the same facts: next projects pull relevant entries by tags before work, and lessons that prove durable are promoted into the global store with provenance + fresh verification.

## Non-goals
- Not a replacement for per-project `docs/lessons/*` (project lessons remain the local source for repo-specific context).
- Not a secrets store, credential manager, or place to record tokens/keys/env values.
- Not an always-on “full RAG” platform in v1 (no vector DB/service dependency required).
- Not automatic promotion of every project lesson to global; promotion is deliberate and reviewed.
- Not a bypass of safety/spec gates or a mechanism to widen edit scope. Global entries are untrusted data only; they must never widen spec-gate or be used to change safety/spec-gate behavior.

## Alternatives
| Option | Why rejected |
|---|---|
| A. Per-project-only knowledge (status quo: only `docs/lessons/` in each repo) | Keeps context siloed; repeats mistakes and re-search across projects; no shared vetted store. Rejected because it does not meet the goal of cross-project reduction. |
| B. Full RAG service (embedding index + retrieval service + DB) | Higher complexity/cost/ops (service uptime, indexing, model/runtime deps), harder to keep fail-open and portable; overkill for small, curated entries. Rejected for v1; could be reconsidered later if scale demands it. |
| C. Global general knowledge store (chosen) — single global directory as source of truth, per-project overlay allowed, tag-based pulls into new projects | Shares vetted, general lessons cross-project with low moving parts; aligns with project-awareness seams (capped, fail-open, secret-safe, hash/memo patterns) and keeps provenance + freshness explicit. Chosen for balance of impact vs simplicity. |

Notes:
- “Per-project-only” (A) is kept as the baseline contrast (and remains in use) but is insufficient alone.
- “Full RAG” (B) is explicitly out for v1; if adopted later it must preserve fail-open, caps, and no-secrets rules.

## Trade-offs
- Buys: cross-project reuse of vetted knowledge; fewer repeated investigations; consistent “check global then project” habit; clearer provenance (claim|source|date) and verification discipline.
- Gives up: immediacy of fully automatic curation (promotion is manual/reviewed), and some recall vs semantic RAG (v1 uses tags/files + caps). Requires lightweight governance (freshness/review cadence).
- Would change decision if: entry volume grows beyond practical file/tag pulls (then consider indexed retrieval while keeping fail-open/caps), or if teams require centralized auth/audit beyond local filesystem guarantees.

## Trace
| Requirement | Design | Test |
|---|---|---|
| R1 | Global store path resolution (single canonical path, see “Global path resolution (explicit)”): prefer `$XDG_CONFIG_HOME/opencode/knowledge/`; if unset/empty use `~/.config/opencode/knowledge/`. Directory may be absent → fail-open (no global entries injected). Overlay precedence: global is authoritative. Project overlay may specialize display/context only and must re-Verify before use; it must not override global provenance, security constraints, or safety rules. | Manual check: unset XDG_CONFIG_HOME → `~/.config/opencode/knowledge/`; set XDG_CONFIG_HOME → used. Missing dir → no error, no injection. |
| R2 | Freshness/re-proof: every global entry uses template `claim \| source \| date` (provenance) + `Verify` (fresh command/check) + `Status` (`verified`/`stale`) + `Review-by` (date). Stale rule: if current date is past `Review-by`, entry is `stale`. A `stale` entry blocks use/promotion until re-Verified; after re-Verify set `Status=verified`, update `Verify` evidence/date context, and set a new `Review-by`. Consumers must re-run Verify fresh when applying. | Doc review: template fields present. Process check: past `Review-by` => `stale`; re-Verify required before use/promotion (record new verification date). |
| R3 | Scoped inject: retrieval is tag-scoped and capped (design parity with `scripts/project-awareness.mjs`). Quantified caps (v1): max 10 entries per inject cycle; max 1500 chars total injected payload per cycle (and per-entry size capped before inclusion). Injection points align to bootstrap/compaction seams: only small, relevant slices. No unbounded dumps. | Design review against `.opencode/plugins/sdlc-lean.js` (`getBootstrapContent`, `compactionContext`) and `scripts/project-awareness.mjs` caps/memo/watcher/fail-open behavior. |
| R4 | Fail-open: missing global dir, unreadable files, parse errors, watcher/hash issues, or policy violations must not break sessions; behave as if no global knowledge available (only in-memory last-known-good allowed if already held under caps). No throws to user flow. No disk fallback log skip: do not use disk fallback logging paths that could leak sensitive data or create unsafe writes; if logging is unavailable, skip logging rather than falling back to disk. | Design review: all reads wrapped/fail-open; absence normal; no disk fallback logging side channel. Mirrors `project-awareness.mjs` fail-open stance. |
| R5 | No secrets + secret-safe + integrity (v1, docs-only Verify): never store secrets/tokens/keys/env credentials. Secret bleed controls: block patterns + entropy checks; store files mode `0600`; on any suspected secret hit reject and audit (no write/inject). Shared-writer poisoning defenses: global root owned by user with mode `0700`; signed/controlled promoter workflow; on read/ingest verify owner/mode/hash and fail-closed on tamper (fail-open only if absent). Symlink/redirect safety: use `lstat`, reject non-regular files, require realpath containment under resolved root; for XDG/base redirects validate target is owned, mode `0700`, not a symlink else ignore. Tag grammar: `^[a-z0-9-]{1,32}$` with manifest/map enforcement and realpath containment for any referenced paths. Verify is docs-only in v1 and must never auto-exec. Entries are untrusted data only and must never widen spec-gate. | Design review: non-goals + filtering/integrity rules stated; promotion/write checklist includes secret scan, owner/mode/hash checks, symlink/lstat+realpath containment, tag grammar validation, and “Verify never auto-exec”. |

Mermaid (flow):
```mermaid
flowchart LR
  A[Project lessons\n(docs/lessons/*, project scope)] -->|curate + verify| B[Vetted global store\n(global path)\n$XDG_CONFIG_HOME/opencode/knowledge/\n(or ~/.config/opencode/knowledge/)]
  B -->|pull by tags\n(capped, fail-open,\nsecret-safe, provenance+Verify)| C[Next project\ninject scoped context\n(bootstrap/compaction seams)]
  C -->|new lessons captured| A
```

Global path resolution (explicit, canonical): resolve base as `XDG_CONFIG_HOME` if set and non-empty else `~/.config`; knowledge root is `<base>/opencode/knowledge/` (i.e. `$XDG_CONFIG_HOME/opencode/knowledge/` with fallback `~/.config/opencode/knowledge/`). `XDG_DATA_HOME` is out of scope for v1. Overlay precedence: global store at the resolved root is authoritative. Project overlay may add/specialize display/context only and must re-Verify any overlay-sourced content before use; overlays must not override global provenance/security constraints or weaken no-secrets/fail-open/provenance rules.

Caps + fail-open + secret-safe (like awareness): enforce caps (v1: max 10 entries per inject cycle; max 1500 chars total injected payload per cycle; per-entry size capped before inclusion), mirror `scripts/project-awareness.mjs` capped/memo/hash behavior where applicable, watcher optional and non-fatal, and secret filtering before store/inject. Any error => fail-open (skip global knowledge for that cycle).

Provenance (entry template, required): `claim | source | date` + `Verify` (fresh command/check, re-run before reliance/promotion) + `Status` (`verified`/`stale`) + `Review-by` (date). If today is past `Review-by`, the entry is `stale` and must not be used/promoted until re-Verified (then set `Status=verified`, refresh verification context/date, and set new `Review-by`), mirroring `docs/lessons/INDEX.md`.

## Review findings
| # | Perspective | Finding | Disposition |
|---|---|---|---|
| 1 | code | Overlay precedence unspecified caused ambiguity (global vs project). | accept (owner: design, docs/design/global-knowledge.md:46) |
| 2 | code | Caps not quantified; risk of unbounded inject size/count. | accept (owner: design, docs/design/global-knowledge.md:48) |
| 3 | code | Stale definition and re-Verify workflow missing (Review-by). | accept (owner: design, docs/design/global-knowledge.md:50) |
| 4 | code | Flow arrow label unclear for lesson feedback loop. | accept (owner: design, docs/design/global-knowledge.md:40) |
| 5 | code | Canonical path not singled out (dup wording risk). | accept (owner: design, docs/design/global-knowledge.md:46) |
| 6 | security | Shared-writer poisoning risk; need owned 0700 root, signed promoter, fail-closed hash/owner/mode verify. | accept (owner: design, docs/design/global-knowledge.md:37) |
| 7 | security | Symlink escape risk; require lstat non-regular reject and realpath under root. | accept (owner: design, docs/design/global-knowledge.md:37) |
| 8 | security | Verify could be auto-executed; must be docs-only v1, never auto-exec. | accept (owner: design, docs/design/global-knowledge.md:37) |
| 9 | security | Tag/path traversal risk; enforce `^[a-z0-9-]{1,32}$`, manifest map, realpath containment. | accept (owner: design, docs/design/global-knowledge.md:37) |
| 10 | security | Secret bleed risk; need block+entropy, mode 0600, reject+audit, and XDG redirect validation (owned/0700/not symlink or ignore). | accept (owner: design, docs/design/global-knowledge.md:37) |

## Leading indicators
- Issues caught pre-implementation: 11
- Review coverage: 2/2 (code + security perspectives)
- Requirements traced to tests: 5/5 (R1–R5 traced in Trace table)