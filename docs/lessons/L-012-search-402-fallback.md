# L-012 Search 402 fallback
- Status: verified
- Last-verified: 2026-12-04
- Review-by: 2027-03-04 (quarterly) or sooner if picker/probe disagrees
- Scope: GitHub/code search when API returns 402/payment or search is degraded.
- Lesson: When hosted search fails (e.g. 402), fall back to raw GitHub sources and `api.github.com` repo metadata.
  Evaluate candidates by stars, license, pushedAt, and manifest/hooks before reuse (pairs with L-005).
- Verify (fresh every use, never trust blind): `curl -s https://api.github.com/repos/<owner>/<repo> | jq '{stargazers_count,license: .license.spdx_id,pushed_at}'`; inspect raw files/manifests via `raw.githubusercontent.com`.
- Evidence: claim | source | date — "search 402 fallback: raw github + api.github.com stars/license/pushedAt + manifest hooks" | operator session (search fallback) | 2026-12-04
- Confidence: medium (single-source session; commands are standard/observable)
