---
name: observability
description: Use when adding metrics, logs, traces, dashboards, or alerting to a service - thin D4 ops pointer to the shared core
---

# Observability

> Core seam: all work consumes the one shared core in `using-sdlc-lean` by pointer; never fork, duplicate, or restate it.

The core emits the one provenance snapshot for the run; this domain adds no fields of its own.

## Domain guidance

- Reuse the project's existing metrics/log/trace stack; do not add an agent or backend for one signal.
- Instrument at trust boundaries and key transitions; use structured logs with correlation IDs.
- Define SLIs/SLOs and alerts with actionable thresholds; avoid alert storms.
- Never log secrets or PHI; redact sensitive fields at the source.
- Keep dashboard and trace naming consistent with existing conventions.
- Before handoff, confirm the signal is queryable and no sensitive data is exposed.
