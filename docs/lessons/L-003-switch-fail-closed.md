# L-003 Switch fail-closed with probe file
- Status: verified
- Last-verified: 2026-12-04
- Review-by: 2027-03-04 (quarterly) or sooner if picker/probe disagrees
- Scope: Running `npm run switch:muscle` or changing MUSCLE model pins.
- Lesson: Switch must fail closed on probe failure; use the probe-file mechanism, never `--skip-probe`.
  Always do a dry-run before a live switch; a complete switch updates 7→8 files (including debugger) as defined by the script.
- Verify (fresh every use, never trust blind): `npm run switch:muscle -- --dry-run` (inspect planned files/count); then live run; `git status --short` confirms exactly the expected files changed (incl. debugger).
- Evidence: claim | source | date — "probe-file over --skip-probe; dry-run before live; 7->8 files incl debugger" | operator session + scripts/switch-muscle.mjs | 2026-12-04
- Confidence: high (script-observed; re-verify count against current script before live switch)
