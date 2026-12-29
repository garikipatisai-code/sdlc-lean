# OpenCode 2.7.0 adoption — progress

- **Plan**: docs/plans/2026-12-29-opencode-270-adoption.md (draft; no `.sdlc/spec-gate.json` — human `/approve` not run in this session)
- **Authorization**: operator chat request 2026-12-29 ("Understand this agent ... Brainstorm and investigate ... Plan and implement it.")
- **Design/spec**: docs/design/0014-opencode-270-adoption.md; docs/specs/2026-12-29-opencode-270-adoption.md
- **Baseline**: git working tree at start of session; no worktree; gate inactive.

| # | Task | Status | Verify | Exit | Notes |
|---|---|---|---|---|---|
| 1 | Docs/threat-model/changelog/docs test | done | `node --test tests/opencode/test-opencode-270-docs.mjs` | 0 | 3/3 pass |
| 2 | Core permissions + mapping + tests | done | `node --test tests/opencode/test-agent-permissions.mjs tests/opencode/test-plugin-loading.mjs` | 0 | 40/40 pass |
| 3 | Eval parser + probe | done | `node --test tests/eval/test-parse.mjs tests/eval/test-probes.mjs` | 0 | 34/34 pass |
| 4 | Research/capability skill docs | done | `node --test tests/opencode/test-skill-contracts.mjs tests/opencode/test-brain-skills.mjs` | 0 | 47/47 pass |
| 5 | Worker/skill guidance + test | done | `node --test tests/opencode/test-opencode-270-guidance.mjs tests/opencode/test-execution-skills.mjs` | 0 | 32/32 pass |
| 6 | Final full verify + evidence/progress | done | `npm run verify` | 0 | 1038/1038 pass |

- `npm run eval` (dry): 44 probes, exit 0.
- plan_sha256: 51d7fe7cf36b50211736c1a839beee01cacba58a5895e4b9aa1613808f5f5c90
- Evidence: docs/plans/2026-12-29-opencode-270-adoption-evidence.json

## Critic gate (2026-12-29)

- code-reviewer: APPROVE (0 CRITICAL/HIGH; LOW 4 fixed/documented: researcher list spacing, threat-model wording, parser script fallback + test, design R7 trace; execute-code URL extraction heuristic documented residual).
- security-reviewer: APPROVE (0 CRITICAL/HIGH; MEDIUM 3: external_directory + opencode_session_* denies added with tests; webfetch egress residual documented in threat-model; parser heuristic documented; LOW 1: researcher edit/shell denies test-pinned; persistent-job kill guard remains guidance-only debt).
- Spec gate: no `.sdlc/spec-gate.json` written (plan stays draft; human `/approve` not run in this session).