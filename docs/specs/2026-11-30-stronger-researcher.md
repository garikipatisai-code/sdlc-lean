# Stronger Researcher

Status: draft
approved_by:
approved_at:

> Design approved inline by a human on 2026-11-30. Captured here as a real
> file so the spec gate can bind it (`spec:` must resolve to a regular file,
> not an inline token). This file records the approved design; it is not a
> machine approval action and does not change the plan's `draft` status.

## Goal

Every `researcher` finding is one row: `claim | source url | date | confidence`.
A row may cite only a page that was actually fetched and read; snippets and
search-engine text are never citable. Each claim gets an entailment check
against the fetched page (supported → keep, partial → qualify, unsupported →
cut or `unverified`) and the report carries a citation-accuracy count
(`supported ÷ checked`).

Orchestration is parallel discover then sequential verify: one wide round plus
at most one gap round, 3–5 searches per worker, a stop/cutoff rule, and a single
merger with canonical-URL dedupe. Two artifacts make runs reproducible:
`outline.json` (scope) and `citation_map.json` (per-citation fetch status and
verdict). No new API keys; same cost and latency as today.

## Non-goals

- No Semantic Scholar (S2) API or any new external search API/key.
- No dual-model setup and no automatic rater/LLM judge for claims.
- No visuals, charts, or UI work.
- No new agent, skill, dependency, MCP server, or storage layer.

## Alternatives

- **Do nothing** — rejected: leaves snippet-only citation and unverifiable
  rows unaddressed.
- **Full paper-orchestra clone** — rejected: over budget and needs new
  infrastructure and keys (cost and key constraint violated).

## Trade-offs

- Buys: per-claim entailment, canonical-URL dedupe, reproducible scope and
  citation contracts, and a measurable accuracy count — at no new cost.
- Gives up: S2 academic-index recall; citations now come only from pages the
  workers can fetch and read with the existing `websearch` + `webfetch` tools.

## Requirements and trace

- **R1 — cited result.** Every row has all four fields and cites a fetched
  page; entailment verdict and citation-accuracy are enforced. Traced to
  entailment verification (`citation-check.md`) and the row contract
  (`researcher.md`).
- **R2 — same cost.** Parallel discover then sequential verify with a cutoff;
  single-merger canonical-URL dedupe; 1 wide + 1 gap round; 3–5 searches per
  worker; no new API keys; same latency. Traced to the retrieval/source budget
  contracts and the orchestrator wiring (round control, stop rules, one-writer
  fan-in).
- **R3 — reproducible.** `outline.json` fixes scope (question, 3–5
  non-overlapping sub-questions, in/out-of-scope, depth mode) and
  `citation_map.json` maps `[n]` → canonical URL → fetch status → entailment
  verdict. Traced to the report/outline contract and the citation contract.

## Notes

- Contract-only spec: no runtime code, no new grader; documentation edits only.
- Zero-dep, no secrets, free-only; respects repo conventions in `AGENTS.md`.
