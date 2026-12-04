# L-007 Critic gate and fresh verify before close
- Status: verified
- Last-verified: 2026-12-04
- Review-by: 2027-03-04 (quarterly) or sooner if picker/probe disagrees
- Scope: Closing any implementation/change task in this repo.
- Lesson: Do not close on stale confidence; require code + security critic PASS and a fresh `npm run verify` PASS.
  The recorded baseline at this lesson's capture was `npm run verify` exit 0 (799 tests) before close.
- Verify (fresh every use, never trust blind): `npm run verify` (expect exit 0); confirm code-reviewer and security-reviewer both PASS for the change set; record outputs.
- Evidence: claim | source | date — "code+security PASS + npm run verify 799 before close" | operator session (close gate) | 2026-12-04
- Confidence: high (verified by command output on 2026-12-04; test count may change)
