---
name: deep-research
description: Use when a question needs external evidence rather than local code - "research this", "find everything about", "deep dive", "compare options/approaches", "state of the art", "is X better than Y", competitive analysis, due diligence, literature review, or any decision that depends on facts you must verify online. Not for quick factual lookups or questions answerable from the repo (use exploring-codebase)
---

# Deep Research

> Core seam: all work consumes the one shared core in `using-sdlc-lean` by pointer; never fork, duplicate, or restate it.

Evidence over vibes. Plan → parallel search → assess gaps → cite → synthesize.

```mermaid
flowchart LR
    S[Scope: outline.json<br/>1 Q + 3-5 sub-Q] --> P[Announce depth mode]
    P --> D[Parallel discover<br/>researcher x N, one message]
    D --> G{Gap analysis + cutoff}
    G -- gaps, budget left, no gap round used --> D2[1 gap round<br/>angles not synonyms]
    G -- 3+ agree / no change / repeat --> V[Sequential verify<br/>fetch page, entailment]
    D2 --> V
    V --> M[Single-writer merge<br/>canonical-URL dedupe]
    M --> C[citation_map.json + cited report]
```

## Depth modes (pick one, announce it, never ask the user to choose)

| Mode | Rounds | Sub-questions | Sources target | Use when |
|---|---|---|---|---|
| quick | 1 pass | 3–5 | ~5–10 | one focused factual question |
| standard (default) | 1 wide + 1 gap round | 3–5 | ~10–20 | comparisons, "what is the state of X" |
| deep | 2–3 rounds | 4–6 | 20–40+ | high-stakes decisions, due diligence |

**Standard is the default.** It is one wide round plus **at most one** gap round.
Quick stays one pass; deep stays 2–3 rounds unchanged. A gap round runs only
when the wide round leaves real gaps and budget remains.

## 1. Scope

Turn the request into **one explicit research question**; list **3–5 non-overlapping sub-questions**; state in-scope and out-of-scope in one line. Ask at most **one** clarifying question, only if the goal is genuinely ambiguous — otherwise state your interpretation and proceed.

## 2. Search (start wide, then narrow)

- 2–3 keyword variants per sub-question; broaden first, then drill in.
- Enforce **diversity** (independent domains/types, no single-domain stack) + **freshness** (date-check, prefer recent in fast-moving topics); dedupe by **canonical URL** — stdlib URL rules, no deps — see `references/retrieval-quality.md`.
- **Prefer primary/authoritative sources** over aggregators and SEO content: official docs, papers, filings, first-party sites, maintainers' own pages. See `references/source-quality.md` (evidence hierarchy + SIFT + red flags).
- Dispatch independent sub-questions via the `researcher` subagent — **all in one message** so they run in parallel (fan-out; contract in `dispatching-parallel-agents`). Give each: objective, the `researcher` row schema (`claim | source url | date | confidence`), source boundary, and search budget. Subagents return distilled findings, never raw pages. Round counts, global targets, and budgets are owned here (§ Hard budgets) — do not restate them in the dispatch brief. Extra personas are optional — never required; do not multiply perspectives.
- Researcher fetch (OpenCode 2.7+): Code Mode `fetch()` inside `execute` (the `webfetch` permission gates HTTP; V1: `webfetch`); never cite a URL that was not fetched.
- Reuse `acquiring-capabilities` trust rules: no random blogs, no unsourced forums, no AI-generated listicles.
- Grounded store (optional, web-first): if `hasCapability('mcp:gemini-notebook-mcp')`, persist verified sources/findings in a Gemini Notebook — web search stays first (`websearch` + Code Mode `fetch()` + `gh`), notebook is storage not the search engine. Call `usage_get` before heavy synthesis/Studio work; auto-create only with user pick; no auto-delete; no default-profile change; confirm for studio bulk. Detect via the capability contract only.

## 3. Assess (`think_tool`)

After each round, write one short gap analysis: what is supported, missing, conflicting. **Close the loop**: each round's queries derive from what was just read; a round that changes nothing ends the loop. Use **angles, not synonyms**; shrink breadth as depth increases. If 3+ independent sources already agree on every sub-question after the wide round, **skip the gap round** and go straight to verify.

## 4. Compress (fan-in)

Canonical order: scope → parallel discover → gap/cutoff → sequential verify → this single-writer merge → report.

Dedupe by canonical URL; merge duplicate facts; keep only claims carrying a citation; preserve citation numbers; never drop a source supporting a kept claim. At fan-in **one writer** merges: parallel section writers produce disjoint reports, so style and citations stay consistent. Resolve conflicts by the **primary / most-recent / owner** rule, or **escalate** to the human — **never average** or hide a conflict (see `dispatching-parallel-agents`). List what remains unanswered.

## 5. Synthesize + verify

Discover is parallel; **then verify is sequential** — open and read one cited
page at a time, then apply per-claim entailment before the report is finalized.
The single writer records the `citation_map.json` rows and the accuracy count.

- Output per `references/report-format.md` and `communicating-concisely`: executive summary first, then themed sections (mermaid/table where clarifying). Long reports go to a file; return summary + path + `sources_reviewed: N`.
- **Per-claim entailment**: every `[n]` points to a page you fetched and read — never the search engine, a snippet-only hit, or an invented URL. Compare each claim against that page (`references/citation-check.md`): supported → keep, partial → qualify, unsupported → cut or mark "unverified". Count citation accuracy (supported ÷ checked) in the report.
- End with confidence labels, unresolved conflicts, and open questions. When the report compares options, end with a decision: hand off to `option-selection` (matrix → pick → record). A comparison with no choice is an unfinished report. BrowseComp is a single-short-answer benchmark; do not optimize for it.

## Citation discipline

- Every substantive claim carries an inline `[n]`; `## Sources` lists them sequentially with no gaps.
- Label confidence: **high** (3+ independent sources agree), **medium** (2), **low** (1 source, or sources conflict).
- Single-source claims are marked "unverified". Separate fact / estimate / opinion. If evidence is missing, write "insufficient data found" — never pad.

## Hard budgets (stop even if not done)

Per subagent: 3–5 searches. **Global: the mode's source target** (§ Depth modes). **Stop** when 3+ independent sources agree, a round adds no new material, or the last two searches return the same information — in that case skip the gap round. At most one gap round on top of the wide round. This is the **single source of truth** for rounds, global budget, and cutoff; other files point here instead of restating them (the `researcher` contract repeats only its own per-worker cap). Report what remains unanswered.

## Cost and rejected alternatives

- **No new API keys, no new service**: existing `websearch` + Code Mode `fetch()` only; same cost and latency as today.
- **Do nothing** — rejected: leaves snippet-only citation and unverifiable rows.
- **Full paper-orchestra clone** — rejected: new infrastructure and keys break the cost/key constraint.

## Anti-patterns

- No subagents for a quick lookup; no synonym queries as separate agents.
- Never treat a search hit as validated; never cite the engine instead of the page.
- No blog-only sourcing for factual claims; no repeated sections; budget out, then report gaps honestly.
