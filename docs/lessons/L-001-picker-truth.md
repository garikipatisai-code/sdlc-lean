# L-001 Picker truth over catalog
- Status: verified
- Last-verified: 2026-12-04
- Review-by: 2027-03-04 (quarterly) or sooner if picker/probe disagrees
- Scope: Choosing any model id (MUSCLE/BRAIN/free) for OpenCode config or switches.
- Lesson: `models.dev` catalog and Console listings are not runtime truth; a model can appear listed but be unusable.
  Use the picker output plus a live probe as the source of truth; baseline on bare `iceman` (no variant).
- Verify (fresh every use, never trust blind): `opencode models | grep -iE free` then `opencode run --model <id> "say ok"` (expect `ok`); confirm bare `iceman` works before pinning variants.
- Evidence: claim | source | date — "catalog != Console != runtime; bare iceman is baseline" | operator session (model-picker probe) | 2026-12-04
- Confidence: medium (single-source: operator session; re-probe before relying)
