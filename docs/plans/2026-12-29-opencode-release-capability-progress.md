# OpenCode release adoption capability — progress

- **Plan**: docs/plans/2026-12-29-opencode-release-capability.md (draft; no `.sdlc/spec-gate.json` — human `/approve` not run)
- **Authorization**: operator chat request 2026-12-29 ("capability for this agent to take care of this all by itself for future opencode release")
- **Design/spec**: docs/design/0015-opencode-release-adoption-capability.md; docs/specs/2026-12-29-opencode-release-capability.md
- **Baseline**: commit 64e1372; pre-existing unrelated dirty files left untouched.

| # | Task | Status | Verify | Exit | Notes |
|---|---|---|---|---|---|
| 1 | Docs/state/threat-model/docs test | done | `node --test tests/opencode/test-opencode-release-docs.mjs` | 0 | 3 pass, 0 fail |
| 2 | Release checker + installer + tests | done | `node --test tests/scripts/test-opencode-upgrade.mjs tests/scripts/test-install-global.mjs` | 0 | 36 pass, 0 fail |
| 3 | Skill/reference/router + capability test | done | `node --test tests/opencode/test-opencode-release-capability.mjs tests/opencode/test-plugin-loading.mjs tests/opencode/test-skill-contracts.mjs tests/opencode/test-eval-coverage.mjs` | 0 | 60 pass, 0 fail |
| 4 | Final full verify + evidence/progress | done | `npm run verify` | 0 | 1052 pass, 0 fail (lint 0 failures) |

- **npm run eval (dry)**: exit 0, 44 probes (no model calls)
- **plan_sha256**: 254a7403520522c4b5f01641e3d26825d25d20e0a35f73f8b7b130f75a180b44
- **Evidence**: docs/plans/2026-12-29-opencode-release-capability-evidence.json

## Critic gate (2026-12-29)

- code-reviewer: APPROVE (0 CRITICAL/HIGH; MEDIUM 4 fixed: bounded response streaming + Content-Length/redirect:error, --state regular/size validation + --since/--state conflict fail-closed, name/published/url sanitization + unsafe-URL fallback, CLI state/since/oversize tests; LOW fixed: symlink-safe isMain realpath, state field assertions, installer blank line; residual low: lstat→readFileSync TOCTOU and sanitizer C1/OSC breadth).
- security-reviewer: APPROVE (0 CRITICAL/HIGH; MEDIUM 1 fixed: line-field sanitization; LOW fixed: stream/redirect/state file checks; residual: release notes remain untrusted input requiring runbook claim/source/date verification + human authorization for install/push).
- Spec gate: no `.sdlc/spec-gate.json` written (plan stays draft; human `/approve` not run).
