---
name: data-eng
description: Use when building or checking data pipelines, schemas, or datasets - validation rules, type and null checks, key uniqueness, freshness, row counts, or drift - thin D3 data pointer to the shared core
---

# Data Engineering

> Core seam: all work consumes the one shared core in `using-sdlc-lean` by pointer; never fork, duplicate, or restate it.

The core emits the one provenance snapshot for the run; this domain adds no fields of its own.

## Domain guidance

- Define validation as declarative rules beside the pipeline, not as a forked copy of another checker.
- Check schema, types, null rates, key uniqueness, row counts, and freshness against the agreed contract.
- Fail fast on drift; quarantine bad rows rather than silently dropping them.
- Reuse the project's existing data stack; do not add a dependency for one check.
- Keep rule outcomes as claims for the core to consume.
- Before handoff, confirm the checks run on a representative sample and report which rules failed.
