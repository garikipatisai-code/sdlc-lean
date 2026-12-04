# L-010 Canonical anomalyco/opencode repo
- Status: verified
- Last-verified: 2026-12-04
- Review-by: 2027-03-04 (quarterly) or sooner if picker/probe disagrees
- Scope: References/links to the OpenCode upstream repository in docs/scripts/config.
- Lesson: `sst/opencode` redirects; the canonical repo is `anomalyco/opencode`.
  Docs were cleaned, but stale refs can regress; re-grep quarterly and on dependency/docs changes.
- Verify (fresh every use, never trust blind): `rg -n "sst/opencode" docs .opencode README.md AGENTS.md` (expect no matches); confirm canonical links point to `github.com/anomalyco/opencode`.
- Evidence: claim | source | date — "sst redirects; docs already clean; re-grep quarterly" | operator session (repo reference audit) | 2026-12-04
- Confidence: high (redirect observed; verifiable by rg)
