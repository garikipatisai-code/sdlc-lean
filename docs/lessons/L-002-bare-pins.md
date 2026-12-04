# L-002 Bare pins only (no OpenCode variants)
- Status: verified
- Last-verified: 2026-12-04
- Review-by: 2027-03-04 (quarterly) or sooner if picker/probe disagrees
- Scope: Any agent/model pin in `.opencode/agents/*.md` or MUSCLE switch config.
- Lesson: OpenCode model variants (e.g. `#variant` suffixes) error at runtime; pins must be bare model ids.
  When `VARIANT` is empty, `MUSCLE_PIN` must equal `POOL[0]` (the first pool entry).
- Verify (fresh every use, never trust blind): `rg -n "MUSCLE_PIN|#.+$" .opencode/agents/implementer.md scripts/switch-muscle.mjs` (no `#variant` pins); `npm run switch:muscle -- --dry-run` and confirm resolved pin is bare.
- Evidence: claim | source | date — "variant suffix errors; bare pin required; MUSCLE_PIN==POOL[0] when VARIANT empty" | operator session + switch-muscle behavior | 2026-12-04
- Confidence: high (confirmed by runtime error + script logic; single session)
