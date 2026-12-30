---
name: db
description: Use when designing schemas or writing database migrations - normalization, keys and indexes, forward and rollback steps, idempotency, or safe rollout - thin D3 data pointer to the shared core
---

# Database Design and Migrations

> Core seam: all work consumes the one shared core in `using-sdlc-lean` by pointer; never fork, duplicate, or restate it.

The core emits the one provenance snapshot for the run; this domain adds no fields of its own.

## Domain guidance

- Design keys, constraints, and indexes from the actual query and write patterns; avoid speculative indexes.
- Write migrations as forward plus rollback steps; make them idempotent and safe to retry.
- Use expand/contract for breaking changes: add the new shape, migrate data, then retire the old shape in a later change.
- Never ship a destructive or data-losing migration without explicit approval; prefer a reversible copy-first step.
- Reuse the project's existing migration tool; do not add a second schema tracker.
- Before handoff, apply the migration to a representative copy and confirm both forward and rollback paths.
