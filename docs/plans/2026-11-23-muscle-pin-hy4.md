---
spec: (chat decision 2026-11-23)
status: approved
approved_by: CEO chat instruction
approved_at: 2026-11-23
files:
  - docs/plans/2026-11-23-muscle-pin-hy4.md
  - .opencode/plugins/sdlc-lean.js
  - scripts/research/phase.mjs
  - eval/lib/free-models.mjs
  - tests/opencode/test-dynamic-fallback.mjs
  - tests/eval/free-models.mjs
  - tests/scripts/research/test-dynamic-fallback.mjs
  - tests/scripts/research/test-quota-tracker.mjs
  - .opencode/agents/explorer.md
  - .opencode/agents/implementer.md
  - .opencode/agents/test-writer.md
  - .opencode/agents/orchestrator.md
  - tests/opencode/test-agent-permissions.mjs
  - tests/opencode/test-model-routing.mjs
  - tests/opencode/test-tiered-reasoning.mjs
  - tests/opencode/test-brain-judge-guarantees.mjs
  - tests/opencode/test-quota-tracker.mjs
  - .opencode/agents/implementer-free-*.md
  - README.md
  - USAGE.md
  - docs/AUTONOMY.md
  - docs/eval/dispatch-procedure.md
  - CHANGELOG.md
  - .opencode/skills/autonomy-dial/SKILL.md
  - docs/verify-recipe.md
  - eval/probes.mjs
  - tests/scripts/research/test-phase-failover.mjs
  - tests/eval/free-models.mjs
  - tests/opencode/test-free-rotation-cooldown.mjs
  - tests/opencode/test-free-pool-live.mjs
allow:
  - docs/plans/2026-11-23-muscle-pin-hy4.md
  - .opencode/plugins/sdlc-lean.js
  - scripts/research/phase.mjs
  - eval/lib/free-models.mjs
  - tests/opencode/test-dynamic-fallback.mjs
  - tests/eval/free-models.mjs
  - tests/scripts/research/test-dynamic-fallback.mjs
  - tests/scripts/research/test-quota-tracker.mjs
  - .opencode/agents/explorer.md
  - .opencode/agents/implementer.md
  - .opencode/agents/test-writer.md
  - .opencode/agents/orchestrator.md
  - tests/opencode/test-agent-permissions.mjs
  - tests/opencode/test-model-routing.mjs
  - tests/opencode/test-tiered-reasoning.mjs
  - tests/opencode/test-brain-judge-guarantees.mjs
  - tests/opencode/test-quota-tracker.mjs
  - .opencode/agents/implementer-free-*.md
  - README.md
  - USAGE.md
  - docs/AUTONOMY.md
  - docs/eval/dispatch-procedure.md
  - CHANGELOG.md
  - .opencode/skills/autonomy-dial/SKILL.md
  - docs/verify-recipe.md
  - eval/probes.mjs
  - tests/scripts/research/test-phase-failover.mjs
  - tests/eval/free-models.mjs
  - tests/opencode/test-free-rotation-cooldown.mjs
  - tests/opencode/test-free-pool-live.mjs
---

# Plan — Pin MUSCLE to opencode-go/hy4-flash-free

Human decision 2026-11-23: the MUSCLE tier is pinned to **one** model,
`opencode-go/hy4-flash-free` (variants none|high, cost 0/0, verified live via
the models API). It is the only capable free model on the opencode-go plan.
Remove the multi-model free pool and the "re-discover at dispatch" behavior.

```mermaid
flowchart LR
  T1[T1 pool collapse<br/>plugin · phase · free-models + 3 test literals] --> T2[T2 agent pin<br/>MUSCLE model line · delete 20 free agents]
  T2 --> T3[T3 docs<br/>README · USAGE · AUTONOMY · dispatch · CHANGELOG]
  T3 --> T4[T4 cleanup<br/>delete hy4 survivor · survivor list []]
```

## Goal

One MUSCLE link: `POOL == QUOTA_POOL == FALLBACK_TRIO == ['opencode-go/hy4-flash-free']`.
`QUOTA_VOCAB_PIN` bumps `'1'` → `'2'`. On 429/provider-error the link fails
closed: `resolveNextFreeLink` returns `null` → stop + escalate. No substitute
free model, no auto-paid fallback, no silent quality downgrade.

## Non-goals

- BRAIN stays the orchestrator session model, UNPINNED. No other model removals.
- No agent/docs edits in T1 (Tasks 2/3 own them).

## Constraints

- Secrets never free; 429 / provider-error → stop + escalate, never auto-paid.
- Never silently downgrade quality; fallback only on explicit pin.
- Keep exports intact: `DENYLIST`, `ACCOUNTS`, circuit states, `isFreeCapable`, `buildUnifiedFreePool` (unused by dispatch).
- No shared import between the three vocab copies (zero-dep / V1+V2 compat).
- Do not commit. No secrets in commands or output. Free endpoint only.

## Tasks

### T1 — Pool collapse (this task)

- Files: `.opencode/plugins/sdlc-lean.js`, `scripts/research/phase.mjs`, `eval/lib/free-models.mjs`,
  `tests/opencode/test-dynamic-fallback.mjs`, `tests/eval/free-models.mjs`; the two
  `tests/scripts/research/*` files only on exact-equality failure.
- RED: set both test literals to the single pinned id → equality assertions fail.
- GREEN: set all three vocabularies to the single id, bump pin to `'2'`, update
  CROSS-PIN comments (single link, no 3-tail, no round-robin, 429 → null →
  escalate, never substitute/auto-paid). Keep no-shared-import and denylist
  notes; drop the beam-free "example pin" paragraph in `free-models.mjs`.
- Verify: `node --test tests/opencode/test-dynamic-fallback.mjs tests/eval/free-models.mjs`
- Discovery (T4): tests/opencode/test-quota-tracker.mjs also pinned the old five-model pool; expectation synced to the single link (no behavior change).

### T2 — Agent pin

- Files: `.opencode/agents/{explorer,implementer,test-writer,orchestrator}.md`,
  `tests/opencode/{test-agent-permissions,test-model-routing,test-tiered-reasoning}.mjs`,
  delete 20 `implementer-free-*.md` (keep `implementer-free-go-hy4-flash.md`).
- Verify: `node --test tests/opencode/test-agent-permissions.mjs tests/opencode/test-model-routing.mjs tests/opencode/test-tiered-reasoning.mjs tests/opencode/test-brain-judge-guarantees.mjs`

### T3 — Docs

- Files: `README.md`, `USAGE.md`, `docs/AUTONOMY.md`,
  `docs/eval/dispatch-procedure.md`, `CHANGELOG.md`.
- Verify: `npm run lint`
- Review discovery: active routing surfaces (autonomy-dial skill, verify-recipe, eval probes) synced in post-review Fix B.
- Review discovery 2: final consistency pass (anchors, pin assertions, variant cooling tests).

### T4 — Cleanup

- Delete `.opencode/agents/implementer-free-go-hy4-flash.md`; update survivor
  list in `tests/opencode/test-agent-permissions.mjs` to `[]`.
- Verify: `npm test` (full).
