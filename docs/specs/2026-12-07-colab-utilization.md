# Spec — Colab utilization (L4 demo)

## Goal
Deliver one unified Colab lifecycle skill that drives an honest L4 utilization demo with a deterministic T4 fallback (1 retry). The skill unifies prepare → connect → inspect → execute → persist → release → verify around a pinned, auditable truth source.

## Non-goals
- No new Colab MCP server tools or forks; no invented capabilities.
- No GPU allocation beyond the approved L4/T4 demo scope; no model download.
- No secrets, tokens, cookies, or notebook URLs recorded in repo artifacts.
- No `.sdlc` gate edits, no global install, no OAuth grant, no remote push.
- No scope growth beyond the plan file list.

## Alternatives
| Option | Outcome | Why not |
|---|---|---|
| Separate skills per phase (connect/execute/release) | Fragmented flow, duplicated guards | Rejected: violates R1 unified flow and raises drift risk |
| Ad-hoc notebook-only flow with no core | Fast demo, untestable claims | Rejected: violates R3 frozen core and R5 honesty |
| T4-only path | Simpler | Rejected: misses L4 goal; kept as bounded fallback (R4) |

## Trade-offs
- L4 preferred for utilization demo value; T4 fallback (1 retry) bounds cost/failure blast radius (R4).
- Unified skill increases upfront structure but removes per-phase ambiguity (R1).
- Frozen core exports constrain flexibility but make release/ownership claims testable (R3, R5).
- Pinned truth source limits feature surface to what is provably supported (R2).

## Trace
| Req | Statement | Plan tasks |
|---|---|---|
| R1 | Unified flow: one skill covers prepare→connect→inspect→execute→persist→release→verify | T2 |
| R2 | Pinned truth: `colab-mcp` commit `b9ab3899`, v1.0.1, 7 tools (no invented tools) | T1, T2 |
| R3 | Core 7 exports frozen (pure decision core; no I/O) | T3 |
| R4 | L4 preferred; T4 fallback; 1 retry max | T2, T4 |
| R5 | Honesty: enforced-vs-advisory stated; no proof-by-absence; evidence ladder preserved | T2, T5 |

## Review findings
- The plan frontmatter was approved, but the gate was later abandoned per `docs/audit-ledger.md` (plan uses T1–T5, needs numeric 1–5; unlock to amend + re-approve). No active gate now (`node scripts/spec-check.mjs status` reports none at reconciliation), and no pending close is claimed.
- Known constraint: plugin safety guard inspects `bash`/`shell` tool args only; notebook-cell/MCP args remain advisory (must be stated, not overstated).

## Leading indicators (L4-T4-1retry)
- L4 path: demo reaches verified artifact export + release evidence on first attempt.
- T4 fallback: triggered only on L4 precondition failure; exactly 1 retry; no silent second retry.
- Honesty: every release claim maps to evidence class (`REQUESTED` / `VERIFIED_RELEASED` / `UNVERIFIED_POSSIBLY_ALLOCATED`); no "released" claim from disconnect/absence alone.
- Scope: no edits outside plan `files`/`allow`; `node scripts/validate-skills.mjs` and `node scripts/spec-check.mjs status` exit 0.
