---
spec: docs/specs/2026-11-30-stronger-researcher.md
status: approved
approved_by: appusai
approved_at: 2026-11-30T02:18:37.737Z
files:
  - .opencode/agents/researcher.md
  - .opencode/skills/deep-research/SKILL.md
  - .opencode/skills/deep-research/references/citation-check.md
  - .opencode/skills/deep-research/references/report-format.md
  - .opencode/skills/deep-research/references/retrieval-quality.md
  - .opencode/skills/deep-research/references/source-quality.md
  - .opencode/skills/dispatching-parallel-agents/SKILL.md
allow:
  - docs/plans/2026-11-30-stronger-researcher-progress.md
  - docs/plans/2026-11-30-stronger-researcher-evidence.json
---

# Plan: Stronger Researcher (no-cost adopt)

## Goal

Adopt the approved inline design (2026-11-30) so every `researcher` finding is a `claim | source url | date | confidence` row backed only by a fetched-and-read page with per-claim entailment and a citation-accuracy count, orchestrated as parallel discover then sequential verify with cutoff, merged once with canonical-URL dedupe, bounded to 1 wide + 1 gap round and 3–5 searches per worker, with reproducible `outline.json` / `citation_map.json` contracts and zero new API keys at same cost/latency.

```mermaid
flowchart LR
    S[Scope: 1 Q + 3-5 sub-Q<br/>outline.json] --> D[Parallel discover<br/>researcher x N, 3-5 searches each]
    D --> G{Gap analysis<br/>cutoff?}
    G -- gaps + budget left --> D2[1 gap round<br/>angles not synonyms]
    G -- agree / no new material / budget out --> V[Sequential verify<br/>fetch page, entailment per claim]
    D2 --> V
    V --> M[Single merger<br/>canonical-URL dedupe]
    M --> C[citation_map.json<br/>accuracy = supported / checked]
    C --> R[Cited report + gaps]
```

## Architecture

- **Components touched:** `researcher` subagent (row producer, `edit:deny, bash:deny` unchanged); `deep-research` orchestrator (round control, cutoff, verify); `dispatching-parallel-agents` (fan-out/fan-in merger rule); four reference contracts (retrieval, source, citation, report).
- **Interfaces consumed:** `websearch` + `webfetch` (search first, fetch-to-cite); `dispatching-parallel-agents` fan-out contract (all workers in one message, schema-validated fan-in).
- **Interfaces produced:** researcher row `claim | source url | date | confidence` + `unverified` label + unanswered line; orchestrator artifacts `outline.json` (question, sub-questions, in/out-of-scope, mode) and `citation_map.json` (`[n]` → canonical URL → fetch status → entailment verdict); final report per `report-format.md` with `sources_reviewed: N` and citation-accuracy.
- **Flow:** parallel discover (wide) → gap analysis → at most one gap round → sequential entailment verify → single-writer merge → report. No new services, no storage dependency (Gemini Notebook remains optional).

## Tech Stack

- **Repo auto-detect:** Node.js (`package.json`: `lint: node scripts/validate-skills.mjs`, `test: node --test`, `verify: npm run lint && npm run test`); spec-gate CLI `scripts/spec-check.mjs` (V1+V2 compatible, fail-open plugin).
- **Test commands for this plan:** `npm run lint` (skill frontmatter + structure gate), `npm run test` / `node --test tests/opencode/` (no grader edits), `npm run verify` (both, final task).

## Spec

- **Link:** docs/specs/2026-11-30-stronger-researcher.md (human-approved 2026-11-30).
- **Requirements traced:** R1 cited result (fetched-page entailment + citation-accuracy per row); R2 same cost (parallel discover → sequential verify + cutoff, single merger dedupe, 1 wide + 1 gap round, 3–5 searches cap, no new API keys, same latency); R3 reproducible (`outline.json` / `citation_map.json` contracts).
- **Alternatives rejected:** do-nothing (leaves snippet-citation unaddressed); full paper-orchestra clone (over-budget, new infra/keys — rejected for cost).

## Global Constraints

- Repo conventions (`AGENTS.md`): one skill per dir, `name == dir`; plugin stays zero-dep V1+V2 fail-open; safety guards grow by exact-known destructive patterns only; bootstrap <5KB; human output follows `communicating-concisely` (30s budget, visuals over prose).
- Spec gate: no implementation before gate succeeds (`spec-check approve` / machine-approve envelope); plan/spec immutable while active; `close` + re-approve to change scope; file edits outside `files` scope blocked.
- No secrets in scope; no unrelated agents touched.

## Lean Constraints

- Ladder rung: reuse-first — tighten existing `researcher` + `deep-research` + `dispatching-parallel-agents` contracts; no new agent, no new skill, no new dependency, no new MCP server.
- Reuse candidates checked: `acquiring-capabilities` trust rules (no re-specify, just reference); stdlib URL canonicalization (no dep); `option-selection` handoff (unchanged); `communicating-concisely` (unchanged).
- Deletion target: any task adding abstraction beyond the inline design is cut (e.g., no persistent store, no scorer service, no multi-writer reports).

## Review Focus

- Reviewers scrutinize: (1) entailment wording is enforceable (supported → keep / partial → qualify / unsupported → cut-or-`unverified`, never cite engine/snippets); (2) cutoff rules terminate the loop (3+ agree OR round adds nothing OR last two searches repeat); (3) `outline.json`/`citation_map.json` schemas are minimal and copy-pasteable; (4) single-merger rule prevents parallel writers and citation drift; (5) budgets (3–5 searches, 1 wide + 1 gap) appear exactly once as source of truth with no contradictions across the 7 files.

## Dependency Order (multi-file interdependent)

Shape: **multi-file interdependent**. Order is explicit: Task 1 (worker row contract) → Task 2 (retrieval/source budgets, depends on Task 1 row definition) → Task 3 (entailment + `citation_map.json`, depends on Tasks 1–2) → Task 4 (`outline.json` + report + single-merger dedupe, depends on Task 3 verdicts) → Task 5 (orchestrator wiring + cutoff + cost cap, integrates Tasks 1–4, touches only the two `SKILL.md` files). Task 5 must not start until Tasks 1–4 contracts are fixed; impact notes per task below.

## Task Table

| # | Task | Spec req | Files | Test | Expected | Verify |
|---|------|----------|-------|------|----------|--------|
| 1 | Tighten researcher row contract: every finding is `claim \| source url \| date \| confidence`; cite only fetched-and-read pages (never engine/snippets); single-source → `unverified`; fact/estimate/opinion split; `insufficient data found` + one unanswered line; restate 3–5 search cap + stop rule. Impact: worker output schema all downstream tasks validate against. | R1 cited result; R2 3–5 cap | `.opencode/agents/researcher.md` | Skill lint passes; agent frontmatter (`mode: subagent`, `edit:deny, bash:deny`) unchanged and row rule has no contradiction with citation-check | Researcher brief requiring row schema is rejectable if a row lacks any of the 4 fields or cites an unfetched URL | `npm run lint` — exit 0 |
| 2 | Fix discover budgets in retrieval + source contracts: 2–3 keyword variants per sub-question, diversity (independent domains/types, no single-domain stack) + freshness date-check, canonical-URL dedupe via stdlib rules, primary/authoritative-first with SIFT + red flags, SEO-farm/unsourced/AI-listicle exclusion. Impact: defines what parallel discover may return; feeds Task 3 verify input. | R2 parallel discover, same cost/latency, no new keys | `.opencode/skills/deep-research/references/retrieval-quality.md`, `.opencode/skills/deep-research/references/source-quality.md` | Reference pages render diversity + freshness + canonical-dedupe + hierarchy rules with no new dependency or key mentioned | A discover batch with two same-canonical URLs collapses to one before verify | `node scripts/validate-skills.mjs` — exit 0 |
| 3 | Harden entailment gate + `citation_map.json` contract: per-claim compare against fetched page (supported → keep, partial → qualify, unsupported → cut or `unverified`); `citation_map.json` fields `[n], canonical_url, fetched:true, verdict, quote_or_anchor`; citation-accuracy `supported ÷ checked` counted in report; snippet-only/engine/invented-URL citation is a failure. Impact: verdict vocabulary Tasks 4–5 rely on. | R1 entailment + citation-accuracy; R3 reproducible | `.opencode/skills/deep-research/references/citation-check.md` | Entailment checklist applied to a sample claim produces keep/qualify/cut decision and a filled `citation_map.json` row | Report with an unsupported claim either cuts it or marks `unverified`, and accuracy denominator equals claims checked | `npm run lint` — exit 0 |
| 4 | Fix report shape + `outline.json` contract + single-merger dedupe: `outline.json` fields (research question, 3–5 non-overlapping sub-questions, in/out-of-scope line, depth mode); fan-in rule — one writer merges, dedupe by canonical URL, merge duplicates, keep only cited claims, preserve numbers, never drop supporting source; output exec-summary-first + `sources_reviewed: N` + confidence labels + conflicts/open questions. Impact: consumer of Tasks 1–3; Task 5 wires this as the only merge path. | R3 reproducible (`outline.json`); R2 single merger dedupe; R1 confidence labels | `.opencode/skills/deep-research/references/report-format.md` | Report skeleton validates: every substantive claim has `[n]`, `## Sources` sequential no gaps, single-merger note present | Merging two workers citing the same canonical URL yields one source entry with both claims preserved | `node --test tests/opencode/` — exit 0 |
| 5 | Wire orchestrator: 1 wide + 1 gap round only (standard default; quick = 1 pass, deep = 2–3 rounds unchanged), parallel discover (all `researcher` in one message) then sequential verify + cutoff (stop on 3+ agree OR round adds nothing OR last two searches repeat), single-merger fan-in with conflict rule (primary/most-recent/owner or escalate, never average), global source target per mode, no new API keys / same cost note, rejected alternatives logged. Impact: integrates Tasks 1–4; sole place round/budget/cutoff stated authoritatively. | R2 1-wide+1-gap, parallel→sequential + cutoff, single merger, same cost, no new keys; R1–R3 trace | `.opencode/skills/deep-research/SKILL.md`, `.opencode/skills/dispatching-parallel-agents/SKILL.md` | Gap-analysis loop closes (each round's queries derive from what was read; no-change round ends loop); dispatch section references researcher contract without duplicating budgets | A run with agreeing sources after wide round skips gap round and still produces accuracy-counted report at same search budget | `npm run verify` — exit 0 |

Notes (per-task only, no narrative restatement):

- Task 1: keep `temperature: 0.2`, permissions block byte-identical; row separator is literal `|`.
- Task 2: canonicalization = stdlib URL rules only; cross-link don't duplicate `acquiring-capabilities` trust list.
- Task 3: `citation_map.json` is documentation contract, not a runtime writer; no code added.
- Task 4: `outline.json` likewise a scope artifact shape; `sources_reviewed: N` counts post-dedupe fetches.
- Task 5: `dispatching-parallel-agents` edit is a pointer (researcher → schema, single-writer fan-in), not a fork of its generic contract.

## Requirement Coverage Checklist

- [x] R1 every row `claim|source|date|confidence` with fetched-page entailment → Task 1 (row), Task 3 (entailment gate)
- [x] R1 citation-accuracy (`supported ÷ checked`) in report → Task 3 (count), Task 4 (report placement)
- [x] R3 `outline.json` contract → Task 4
- [x] R3 `citation_map.json` contract → Task 3
- [x] R2 parallel discover → Task 2 (budgets), Task 5 (fan-out wiring)
- [x] R2 sequential verify + cutoff → Task 5 (stop rules)
- [x] R2 single merger dedupe → Task 4 (merge rule), Task 5 (one-writer wiring)
- [x] R2 1 wide + 1 gap round → Task 5
- [x] R2 3–5 searches cap → Task 1 (worker), Task 5 (orchestrator reference)
- [x] R2 no new API keys, same cost/latency → Task 2 (no dep/key), Task 5 (cost note)
- [x] Rejected alternatives (do-nothing, paper-orchestra clone) recorded → Task 5
- [x] Every AC maps to ≥1 task; every task names a spec req; no orphan task; no task edits its own grader (no `tests/`, `scripts/`, or eval edits planned)

## Plan-Rubric Self-Review (binary gate)

- [x] Every AC maps to ≥1 task (see coverage above)
- [x] Every task names a spec requirement in `Spec req`
- [x] No orphan task
- [x] No task edits the tests that grade the work (scope is 7 docs-only files; `tests/`, `scripts/`, `eval/` untouched; grader-wrong → stop/escalate)
- [x] Multi-file interdependent → explicit dependency order + impact notes present (not localized 3–5, not unknown/spike — scope is known inline design)
- [x] `Files` lists exact paths where knowable (all 7 exact)
- [x] `Verify` is an external command in every row (`npm run lint`, `node scripts/validate-skills.mjs`, `node --test tests/opencode/`, `npm run verify`)
- [x] `Verify` never `reviewed it` / manual opinion
- [x] `Expected` is observable, not a task restatement
- [x] Every task has one verifiable outcome
- [x] Frontmatter has `spec`, `status`, `files`
- [x] `approved_by`/`approved_at` empty (status `draft`, planner never self-approves)
- [x] `allow` contains progress ledger + evidence (`-progress.md`, `-evidence.json`)
- [x] Goal, architecture, tech stack, spec link, global/lean constraints, review focus present
- [x] Plan/spec immutable while gate active (stated; no implementation before approval)

Files touched: none (read-only plan; `edit: deny` honored).
