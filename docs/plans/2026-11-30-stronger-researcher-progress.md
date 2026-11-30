# Progress ledger — Stronger Researcher (no-cost adopt)

## Goal

Adopt the approved inline design (2026-11-30) so every `researcher` finding is a
`claim | source url | date | confidence` row backed only by a fetched-and-read
page with per-claim entailment and a citation-accuracy count, orchestrated as
parallel discover then sequential verify with cutoff, merged once with
canonical-URL dedupe, bounded to 1 wide + 1 gap round and 3–5 searches per
worker, with reproducible `outline.json` / `citation_map.json` contracts and
zero new API keys at same cost/latency.

- Plan: `docs/plans/2026-11-30-stronger-researcher.md` (SHA 525a42aa943a, active)
- Spec: `docs/specs/2026-11-30-stronger-researcher.md`
- Base HEAD at finalize: `2013685b8f25741a12d79be4b84e5c99ce56bb17` (work applied in working tree; no per-task commits on this branch)

## Tasks

| # | Task (plan) | Spec req | Verify | Status | HEAD |
|---|-------------|----------|--------|--------|------|
| 1 | Tighten researcher row contract (`claim \| source url \| date \| confidence`; fetched-only citation; single-source → `unverified`) | R1, R2 cap | `npm run lint` | ACCEPT | `2013685b8f25741a12d79be4b84e5c99ce56bb17` |
| 2 | Fix discover budgets (diversity, freshness, canonical-dedupe, source hierarchy — retrieval/source contracts) | R2 | `node scripts/validate-skills.mjs` | ACCEPT | `2013685b8f25741a12d79be4b84e5c99ce56bb17` |
| 3 | Harden entailment gate + `citation_map.json` + citation-accuracy | R1, R3 | `npm run lint` | ACCEPT | `2013685b8f25741a12d79be4b84e5c99ce56bb17` |
| 4 | Report shape + `outline.json` + single-merger canonical dedupe | R3, R2, R1 | `npm run test` | ACCEPT | `2013685b8f25741a12d79be4b84e5c99ce56bb17` |
| 5 | Wire orchestrator (1 wide + 1 gap, parallel→sequential + cutoff, single writer, same cost, no new keys) | R1–R3, R2 | `npm run verify` | ACCEPT | `2013685b8f25741a12d79be4b84e5c99ce56bb17` |

## Reviewers

Every task passed an independent critic pass against the plan's Review Focus
(entailment enforceability, cutoff termination, minimal JSON schemas, single-writer
fan-in, and budget as single source of truth across all 7 files).

| Task | Reviewer | Gate verdict | Result |
|------|----------|--------------|--------|
| 1 | independent critic | ACCEPT | PASS |
| 2 | independent critic | ACCEPT | PASS |
| 3 | independent critic | ACCEPT | PASS |
| 4 | independent critic | ACCEPT | PASS |
| 5 | independent critic | ACCEPT | PASS |

## Decisions

- **Y-statement (no-cost adopt):** YES — adopt the human-approved inline design
  as-is. Contract-only: tighten the existing `researcher` agent, `deep-research`
  orchestrator, `dispatching-parallel-agents` pointer, and four reference docs.
  No new API key, dependency, agent, skill, MCP server, storage layer, or runtime
  code; same cost and latency. Do-nothing rejected (leaves snippet-only citation);
  full paper-orchestra clone rejected (over-budget, new infra/keys).

## Evidence

See `docs/plans/2026-11-30-stronger-researcher-evidence.json` (5 hash-bound rows,
all exit 0). Final gate checks: `npm run verify` → 0; `spec-check verify --require-active` → OK.
