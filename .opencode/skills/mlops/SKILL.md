---
name: mlops
description: Use when finetuning, evaluating, or promoting a model - pinned base model and dataset, seeds and hyperparameters, frozen holdout, run tracking, or promotion gates - thin D3 data pointer to the shared core
---

# MLOps Finetune

> Core seam: all work consumes the one shared core in `using-sdlc-lean` by pointer; never fork, duplicate, or restate it.

The core emits the one provenance snapshot for the run; this domain adds no fields of its own.

## Domain guidance

- Pin the base model, dataset version, seed, and hyperparameters in the run record so results are reproducible.
- Reuse the project's existing training harness; do not add a framework or a second tracking store for one run.
- Score on a frozen holdout that no training step has touched; report the metric and its baseline together.
- Promote only when the improvement clears the agreed gate; keep the prior version rollback-ready.
- Keep credentials and sensitive data out of logs and artifacts; redact at the source.
- Before handoff, confirm the run record, metric, and artifact location are retrievable and no secrets leaked.
