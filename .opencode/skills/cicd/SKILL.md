---
name: cicd
description: Use when building or changing CI/CD pipelines, release automation, or deployment gates - thin D4 ops pointer to the shared core
---

# CI/CD

> Core seam: all work consumes the one shared core in `using-sdlc-lean` by pointer; never fork, duplicate, or restate it.

The core emits the one provenance snapshot for the run; this domain adds no fields of its own.

## Domain guidance

- Reuse the repo's existing pipeline patterns; do not add a runner or service for a single job.
- Keep builds hermetic and reproducible; pin action and tool versions.
- Put secrets in the CI secret store, referenced by name; never echo or log them.
- Fail closed on lint and test gates; never weaken a check to make a build green.
- Keep deploy gates explicit: review, environment protection, rollback.
- Before handoff, confirm the pipeline passes with checks intact and no secret in logs.
