---
name: compliance
description: Use when work touches SOC2 or HIPAA controls, audit evidence, or regulatory control mapping - thin D4 ops pointer to the shared core
---

# Compliance

> Core seam: all work consumes the one shared core in `using-sdlc-lean` by pointer; never fork, duplicate, or restate it.

The core emits the one provenance snapshot for the run; this domain adds no fields of its own.

## Domain guidance

- Map each control to explicit, reviewable evidence; do not infer compliance from a passing test.
- Treat PHI and regulated data as a trust boundary: minimize, restrict access, keep an audit trail.
- Keep SOC2/HIPAA control IDs traceable to the artifact that satisfies them.
- Never claim certification or compliance; state what is evidenced and what is not.
- Reference secrets by name only, never by value; no secrets in evidence or notes.
- Before handoff, confirm every claimed control has a concrete artifact to back it.
