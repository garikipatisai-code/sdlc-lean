# Lessons Index

Rule: on hardship or ambiguity, check this INDEX first. Re-run the lesson's **Verify** command(s) fresh; never trust blind. Update `Last-verified` when confirmed, or mark `Status: stale` when it no longer holds.

| ID | Title | Status | Last-verified | Review-by | Verify (one-liner) |
| --- | --- | --- | --- | --- | --- |
| L-001 | Picker truth over catalog | verified | 2026-12-04 | 2027-03-04 | `opencode models \| grep -iE free` then `opencode run --model <id> "say ok"` |
| L-002 | Bare pins only (no variants) | verified | 2026-12-04 | 2027-03-04 | `grep -n MUSCLE_PIN .opencode/agents/implementer.md` (expect bare id, no `#`) |
| L-003 | Switch fail-closed via probe file | verified | 2026-12-04 | 2027-03-04 | `npm run switch:muscle -- --dry-run` then live; confirm 8 files updated |
| L-004 | Catalog flags differ across sources | verified | 2026-12-04 | 2027-03-04 | Compare provider page vs api.json `deprecated` vs `opencode models` picker |
| L-005 | Steal patterns, not skills | verified | 2026-12-04 | 2027-03-04 | `git diff --unified=5 -- .opencode/skills/` (adapted lines cited, no wholesale copy) |
| L-006 | Grader edits are human-gated | verified | 2026-12-04 | 2027-03-04 | Review grader diff: RED->GREEN recorded, no assertion weakening |
| L-007 | Critic gate + fresh verify before close | verified | 2026-12-04 | 2027-03-04 | `npm run verify` (expect exit 0) + code/security critic PASS recorded |
| L-008 | Secrets never free; probe fail-closed | verified | 2026-12-04 | 2027-03-04 | `rg -n -- "--skip-probe|sk-proj|AIza" .` (expect no secret; no skip-probe path) |
| L-009 | networkidle conditional | verified | 2026-12-04 | 2027-03-04 | In e2e: use `networkidle` only where stable, else explicit assertion/wait |
| L-010 | Canonical anomalyco/opencode repo | verified | 2026-12-04 | 2027-03-04 | `rg -n "sst/opencode" docs .opencode README.md` (expect no stale refs) |
| L-011 | OmO not a V2 plugin; opencode.cafe stale | verified | 2026-12-04 | 2027-03-04 | Check plugin manifest/hooks against V2 API; reject cafe-only/stale deps |
| L-012 | Search 402 fallback | verified | 2026-12-04 | 2027-03-04 | `gh api search/repositories?q=...` or raw github + stars/license/pushedAt check |
