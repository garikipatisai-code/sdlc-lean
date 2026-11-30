# Holistic Capabilities

Status: draft
approved_by:
approved_at:
Date: 2026-11-30

> Design approved inline as v2 on 2026-11-30 and captured here as a real file.
> This records the approved design; it is not a machine approval action and does
> not change a plan's status.

## Goal

One coherent capability suite. Every experiment — document build, app build,
data work, ops work — runs through the same router and the same core, and emits
the same provenance. There is no per-experiment special path: the router picks a
domain, the domain calls the core, and the core produces one traced result.

"Verify green global works" is the acceptance bar: after a change, the global
suite must pass its lint and verification gates with no weakened checks. A
capability is not done until the whole suite is green with the check unchanged.

## Non-goals

- No stitched one-offs: no standalone per-experiment skill or agent wired by ad
  hoc pointers.
- No SEO, payments, or web3 capabilities.
- No test-weakening: no deleted, skipped, or relaxed check to make a run green.

## Alternatives

- **4-adapts-only** (four thin domain adapters over the existing setup, no
  shared core) — rejected: leaves coverage gaps and each adapter re-implements
  retrieval, verification, merging, and budgeting.
- **Stitched drop-ins** (paste in standalone capability packs that call each
  other by pointer) — rejected: creates duplicate cores and drifts between
  packs; provenance and budgets diverge.

## Trade-offs

- Buys: experiment-anything — any of the declared domains can be run — plus
  suite-wide coherence (one router, one core, one provenance shape).
- Gives up: minimal diff. A shared core is a larger up-front change than four
  local adapters or pasted drop-ins.

## Trace

- **T1 — core owns the primitives.** Retrieval, verification, merging, and
  budgeting live in one holistic core; no domain owns its own copy.
  - Verify: each primitive is defined once in the core; domains contain no
    local implementation of it.
- **T2 — all capabilities share the core.** Every declared domain (D1–D5)
  consumes the same core and calls it through the one router; provenance is the
  shared output contract.
  - Verify: no standalone path from a router entry to a capability that skips
    the core; provenance emitted by each domain has the same shape.
- **T3 — no stitch, pointer not fork.** Composition is by pointer to the shared
  core, never by forking or copying core code into a domain.
  - Verify: no duplicated core implementation under a domain; no fork of the
    core with a separate budget or merger.
- **T4 — green global.** A change is accepted only when the global lint and
  verification gates pass with checks intact.
  - Verify: `npm run lint` exits 0; `npm run verify` passes; no check is removed
    or relaxed.

Note: the approved v2 trace text refers to D1–D5. The architecture below declares
four domain bundles (D1–D4); D5 is a reserved slot for a future bundle and adds
no new core.

## Architecture

Single entry path, single core, four declared domain bundles:

```
using-sdlc-lean (router)
        |
        v
holistic core: retrieve -> verify -> merge -> prove
        |
        +--> D1 build: docs / pdf / media   (docx, xlsx, pptx; pdf)
        +--> D2 app:   web / mobile / a11y / testing
        |              (mobile multi-platform, a11y-deep,
        |               webapp-testing, mcp-builder)
        +--> D3 data:  data / ml / db
        |              (data-eng validation, MLOps finetune,
        |               db design + migrations)
        +--> D4 ops:   compliance / infra
                       (compliance SOC2/HIPAA,
                        IaC + K8s + CICD + observability)
```

- `using-sdlc-lean` is the only router. It selects a domain and hands off to the
  core.
- The holistic core owns four steps, in order: **retrieve**, **verify**,
  **merge**, **prove**. It emits provenance as its output.
- Domains are thin consumers of the core. Each adds only its domain-specific
  guidance:
  - **D1 build** — documents and PDFs and media: `docx`, `xlsx`, `pptx`, `pdf`.
  - **D2 app** — web and mobile and accessibility and testing: mobile
    multi-platform, a11y-deep, webapp-testing, mcp-builder.
  - **D3 data** — data engineering and ML and databases: data-eng validation,
    MLOps finetune, database design and migrations.
  - **D4 ops** — compliance and infrastructure: compliance (SOC2, HIPAA), IaC,
    Kubernetes, CI/CD, observability.

## Coherence rules

1. **Uniform skill shape.** Every capability skill uses the same structure and
   routing as the rest of the suite; no special-case layout per domain.
2. **Core owns budgets and merger once.** Budget limits and the single merger
   are defined in the core only. Domains never set their own budget or run a
   second merge.
3. **Domains consume only.** A domain calls the core; it does not implement
   retrieval, verification, merging, or proof itself.
4. **Provenance snapshot.** Each run produces one provenance snapshot with the
   same shape across all domains.
5. **No fork.** Composition is a pointer to the shared core. Copying core code
   into a domain, or branching the core, is not allowed.
