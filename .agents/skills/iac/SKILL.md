---
name: iac
description: Use when authoring or reviewing infrastructure-as-code (Terraform, Pulumi, CloudFormation) - thin D4 ops pointer to the shared core
---

# IaC

> Core seam: all work consumes the one shared core in `using-sdlc-lean` by pointer; never fork, duplicate, or restate it.

The core emits the one provenance snapshot for the run; this domain adds no fields of its own.

## Domain guidance

- Reuse modules and providers already in the repo; do not add a dependency for a single resource.
- Keep state remote and locked; never commit state files or credentials.
- Plan before apply; review the diff for drift and destructive changes.
- Pin versions; no mutable tags for production resources.
- Reference secrets by name or alias from the secret store; never inline values.
- Before handoff, confirm the plan is clean and no secret or state file is tracked.
