# L-009 networkidle is conditional
- Status: verified
- Last-verified: 2026-12-04
- Review-by: 2027-03-04 (quarterly) or sooner if picker/probe disagrees
- Scope: E2E/browser tests using Playwright or similar waits.
- Lesson: Use `networkidle` only where the page actually reaches idle; it hangs/flakes on long-polling or streaming pages.
  Prefer an explicit assertion or a specific element/state wait when idle is not stable.
- Verify (fresh every use, never trust blind): Review e2e tests: `rg -n "networkidle" tests/` and confirm each use is on a stable-idle page; otherwise replace with `expect(locator).toBeVisible()` / explicit wait.
- Evidence: claim | source | date — "networkidle conditional (where stable, else explicit assertion)" | operator session (e2e flake guidance) | 2026-12-04
- Confidence: medium (general Playwright practice; single-source session note)
