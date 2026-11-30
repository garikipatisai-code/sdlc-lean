# Report format

Keep it inside the 30-second budget (`communicating-concisely`): summary first,
detail after; diagrams and tables over prose walls. This is the consumer of the
row contract (`researcher.md`), the verdicts (`citation-check.md`), and the
canonical-URL dedupe rules (`retrieval-quality.md`).

## Scope artifact: `outline.json`

Documentation contract — the scope shape fixed before dispatch, not a runtime
writer; no code is added. One copy-pasteable object per run:

```json
{
  "research_question": "one explicit question the run must answer",
  "sub_questions": ["non-overlapping sub-question 1", "non-overlapping sub-question 2"],
  "scope": "in-scope: ...; out-of-scope: ... (one line)",
  "depth_mode": "quick|standard|deep"
}
```

Field rules:

- `research_question` — the single research question from `SKILL.md` §1; every kept claim serves it.
- `sub_questions` — 3–5 non-overlapping questions (`SKILL.md` §1); no overlap, no restatement of the main question.
- `scope` — one line stating in-scope and out-of-scope; out-of-scope leads become open questions, never findings.
- `depth_mode` — the announced depth mode (`SKILL.md` "Depth modes"); it fixes rounds and source target, so no budget is restated here.

## Fan-in: one writer merges

**One writer** merges all worker outputs into the single report — no parallel
section writers editing the same file. Apply, in order:

1. **Dedupe by canonical URL** (`retrieval-quality.md`): collapse raw variants
   to one entry, keep the earliest citation number. **Merge duplicates** —
   two workers citing the same canonical URL yield one `## Sources` entry with
   **both claims preserved**.
2. **Keep only cited claims**: drop any claim without a `[n]` pointing to a
   fetched-and-read page; never cite the engine, a snippet, or an invented URL.
3. **Preserve numbers**: citation numbers and every verified numeric value,
   unit, and date stay exact — never renumber survivors, never round or drop a
   figure during the merge.
4. **Never drop a supporting source**: if a page backs any kept claim it stays
   in `## Sources`, even when its duplicate siblings were merged into it.
5. **Resolve conflicts** by the primary / most-recent / owner rule
   (`dispatching-parallel-agents`); never average. Unresolved conflicts go to
   `## Conflicts and gaps` with both citations.

`sources_reviewed: N` counts post-dedupe fetched pages, not raw search hits.

## Skeleton

```md
# <Title>
_<date> · depth: <mode> · sources_reviewed: N · confidence: high|medium|low · citation_accuracy: <supported>/<checked>_

## Executive summary
- 3–5 bullets: the answer, the strongest evidence, the biggest caveat.

## <Theme 1>
Claim [1]. Claim [2].  (mermaid/table if it clarifies)

## <Theme 2>
...

## Conflicts and gaps
- Contested points + why; unverified verdicts; sub-questions still unanswered.

## Sources
1. <title> — <url> (YYYY-MM-DD when it matters)
2. ...
```

## Citations

- Inline `[n]` next to every substantive claim; numbers map to `## Sources`.
- Sequential, no gaps, each URL fetched and read (never snippet-only).
- Every entry: title — url (add author/org + date when it matters).
- Deduped by canonical URL at fan-in, so two raw variants are one numbered entry.

## Verdicts → report (`citation-check.md`)

Apply the five verdicts, then reflect them in the prose:

| Verdict | In the report |
|---|---|
| supported | Keep claim and its `[n]` |
| partial | Qualify the claim to what the page states |
| unsupported | Cut, or mark "unverified" with the reason |
| contested | Keep both citations; state the disagreement in `## Conflicts and gaps` |
| unverified | Cut, or mark "unverified" and name what would settle it |

Report `citation_accuracy: supported ÷ checked` in the header (`checked` = cited
claims deduped by canonical URL, per `citation-check.md` §6), and list every
partial / unsupported / contested / unverified claim by id.

## Confidence

- **high** — 3+ independent sources agree.
- **medium** — 2 sources, or one authoritative primary.
- **low** — single source or unresolved conflict; mark "unverified".
- Single-source factual claims are "unverified" (not "supported"). Report-level
  confidence reflects the weakest key claim. Separate fact / estimate / opinion;
  if evidence is missing, write "insufficient data found" — never pad.

## Long reports

Write the full report to a file (e.g. `docs/research/<slug>.md`) and return:
the executive summary, the file path, `sources_reviewed: N`, confidence, and
citation_accuracy. Never paste the entire report into chat.
