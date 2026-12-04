# L-011 OmO is not a V2 plugin; opencode.cafe stale
- Status: verified
- Last-verified: 2026-12-04
- Review-by: 2027-03-04 (quarterly) or sooner if picker/probe disagrees
- Scope: Evaluating OmO/opencode.cafe or similar plugin sources for this suite.
- Lesson: OmO is not an OpenCode V2 plugin; do not depend on it as a V2 plugin integration.
  `opencode.cafe` listings can be stale; verify against actual V2 plugin manifest/hooks before adopting.
- Verify (fresh every use, never trust blind): Check candidate's package/manifest for V2 plugin API (`@opencode-ai/plugin` hooks) vs actual usage; reject if not V2-compatible or only cafe-listed/stale.
- Evidence: claim | source | date — "OmO not V2 plugin + opencode.cafe stale (do not depend)" | operator session (plugin intake check) | 2026-12-04
- Confidence: medium (single-source assessment; re-verify against current plugin API)
