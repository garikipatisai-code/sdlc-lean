# L-004 Catalog flags differ across sources
- Status: verified
- Last-verified: 2026-12-04
- Review-by: 2027-03-04 (quarterly) or sooner if picker/probe disagrees
- Scope: Judging model availability/deprecation from catalogs (models.dev, provider pages, api.json).
- Lesson: Provider page flags, `api.json` `deprecated` markers, and the picker can disagree on the same model.
  Never trust one source; corroborate across sources and confirm with the picker/probe (L-001).
- Verify (fresh every use, never trust blind): Compare provider page vs `api.json` (`deprecated` field) vs `opencode models | grep -i <id>`; resolve conflicts by live `opencode run --model <id> "say ok"`.
- Evidence: claim | source | date — "provider page vs api.json deprecated disagree; corroborate + picker" | operator session (catalog audit) | 2026-12-04
- Confidence: medium (single-source observation; re-check each source when deciding)
