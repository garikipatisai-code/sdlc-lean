# L-006 Grader edits are human-gated
- Status: verified
- Last-verified: 2026-12-04
- Review-by: 2027-03-04 (quarterly) or sooner if picker/probe disagrees
- Scope: Any change to graders, evals, or tests that define pass/fail.
- Lesson: Grader/test edits require human review; never weaken assertions to make a failing case pass.
  Record the RED->GREEN transition as evidence so the fix proves behavior, not a loosened grader.
- Verify (fresh every use, never trust blind): Inspect diff: `git diff -- tests/ eval/` shows no weakened assertions; commit/notes record RED (failing) then GREEN (passing) with commands.
- Evidence: claim | source | date — "grader edits human-gated; RED->GREEN recorded, no weakening" | operator session (eval discipline) | 2026-12-04
- Confidence: high (explicit project rule; single session)
