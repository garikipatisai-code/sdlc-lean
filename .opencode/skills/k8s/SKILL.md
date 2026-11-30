---
name: k8s
description: Use when designing, deploying, or troubleshooting Kubernetes workloads and manifests - thin D4 ops pointer to the shared core
---

# K8s

> Core seam: all work consumes the one shared core in `using-sdlc-lean` by pointer; never fork, duplicate, or restate it.

The core emits the one provenance snapshot for the run; this domain adds no fields of its own.

## Domain guidance

- Prefer existing manifests and charts; do not hand-roll what the chart already provides.
- Declare resource requests/limits and probes; keep images pinned and immutable.
- Scope RBAC to least privilege; no wildcard roles in production.
- Mount secrets by reference; never place literals in manifests or env values.
- Roll out with readiness checks and a rollback path.
- Before handoff, validate manifests and confirm no secret is embedded.
