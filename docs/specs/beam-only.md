# Beam-Only MUSCLE Pin (v2)

Status: approved
approved_by: parent-session
approved_at: 2026-11-30T10:52:50Z

> Spec v2 + 4-task plan approved in parent session (2026-11-30); updated scope
> covers the four out-of-scope test pins and active routing docs required for
> `npm run verify` green.

```mermaid
flowchart LR
  P["Probe gate (GET catalog + max_tokens:1)<br/>cost 0/0 · tool_call · caps proven"] -->|fail-closed| S["STOP + escalate"]
  P -->|pass| M["MUSCLE single pin<br/>opencode-go/beam-free#max"]
  M -->|429 / provider-error| C["Cooldown OPEN + ledger row<br/>resolveNextFreeLink -> null"]
  C --> S
  M -->|billing error| B["Never triggers failover"]
```

## Goal

Switch the MUSCLE worker tier from `opencode-go/hy4-flash-free#high` (currently
returning `Model unavailable`) to a single pinned free link:
`opencode-go/beam-free#max` (Console 2026-11-30 verified `0/0` active, variants
`low|medium|high|xhigh|max`, `112 reqs/$0`). Drop all `hy4` routing pins and
enforce a fail-closed cheap probe gate before phase dispatch.

## Non-goals

- No multi-link free fallback, round-robin, or dispatch-time free discovery.
- No retention of `opencode-go/hy4-flash-free` in `POOL`, `QUOTA_POOL`,
  `FALLBACK_TRIO`, agent frontmatter, or active routing tables.
- No automatic paid fallback (`FALLBACK = null`; BRAIN fallback requires
  admission + explicit spend approval + ask-to-extend).
- No changes to BRAIN roles (`orchestrator`, `planner`, `researcher`,
  `code-reviewer`, `security-reviewer`), which stay UNPINNED on the session model.

## Alternatives

| Alternative | Decision | Reason rejected |
|---|---|---|
| `v1-fallback` (multi-link pool rotation / dynamic dispatch-time pick) | Rejected | Reintroduces nondeterminism, stale/non-coding free models, and silent quality downgrade across links. |
| `reverse` (keep `hy4-flash-free#high` primary or fallback to `hy4`) | Rejected | `hy4-flash-free` is returning `Model unavailable`; keeping a dead model stalls every MUSCLE worker dispatch. |

## Trade-offs

- **Buys:** Immediate continuity of `$0` free MUSCLE execution (`live+free+fast`,
  verified `112 reqs/$0`), single-link determinism, and fail-closed probe
  verification of `cost === 0`, `tool_call`, and capabilities before dispatch.
- **Gives up:** Intelligence composite ceiling (`beam` AA 18 vs `Hy4-full` 35,
  single-source benchmark); accepts **Unknown** trust tier, limited-time promo
  availability, `geo-block-19`, and unproven-caps risk — mitigated by the
  fail-closed cheap probe gate, strict `secrets NEVER to free endpoints`,
  mandatory BRAIN critic gate (`code-reviewer` + `security-reviewer`), and
  hardship escalation to BRAIN.

## Trace

| Req | Contract | Design element | Verifying test / check |
|---|---|---|---|
| `PIN-1` | Single link `opencode-go/beam-free#max`; `hy4` dropped | `POOL == QUOTA_POOL == FALLBACK_TRIO == ['opencode-go/beam-free']`; 3 MUSCLE agents pin `#max`; `orchestrator.md` single-link routing & effort table | `tests/opencode/test-model-routing.mjs`, `tests/opencode/test-agent-permissions.mjs`, `tests/opencode/test-tiered-reasoning.mjs`, `tests/eval/free-models.mjs` |
| `PROBE-1` | Cheap probe gate (`GET` catalog + optional `max_tokens:1`, `PAID_PROBE_ALLOWED=false`), FAIL-closed if `tool_call`/caps/cost unproven | `probePinnedModel` / `assertPinnedModelProbe` / `runCheapProbeGate` in `sdlc-lean.js` and `phase.mjs` | `tests/opencode/test-sdk-live-discovery.mjs` |
| `TRIG-1` | `429` / `provider-error` -> cooldown OPEN + `null` -> STOP+escalate; billing never triggers; ledger `model+account+effort` | `resolveNextFreeLink`, `onWorkerQuotaError`, `recordCooldownOnFailure` (`#variant` + `beam-free` -> `'max'` effort default), `isDeniedModel` `#variant` strip | `tests/opencode/test-quota-tracker.mjs`, `tests/opencode/test-dynamic-fallback.mjs`, `tests/scripts/research/test-phase-failover.mjs` |
| `VIS-1` | Provenance & active docs/eval synced (`Unknown` trust, `geo-block-19`, limited-time, unproven caps) | `trusted-sources.md` Unknown entry; `autonomy-dial/SKILL.md`, `eval/probes.mjs`, `AUTONOMY.md`, `verify-recipe.md`, `dispatch-procedure.md`, `README.md`, `USAGE.md`, `CHANGELOG.md` | `npm run verify` |
| `SAFE-1` | Secrets never free, zero auto-paid fallback, rollback path | `isSecretLike` / `assertNotSecretLike` / `assertNoSecrets`, `FALLBACK = null`, `PAID_PROBE_ALLOWED = false`, rollback documented below | `npm run verify` (`tests/opencode/`) |

## Rollback

Revert `POOL`, `QUOTA_POOL`, `FALLBACK_TRIO`, the three MUSCLE agent frontmatter
pins (`explorer.md`, `implementer.md`, `test-writer.md`), and `orchestrator.md`
back to `opencode-go/hy4-flash-free#high` (e.g., `git revert <commit>` onto
baseline prior SHAs `2afca50`, `b4621b1`, `bca834a`).

## Review findings

| Perspective | Finding | Disposition |
|---|---|---|
| Requirements | Four out-of-scope test files (`test-agent-permissions.mjs`, `test-tiered-reasoning.mjs`, `tests/eval/free-models.mjs`, `test-phase-failover.mjs`) pin `hy4-flash-free` | Accepted — expand plan `files` list to update those pin assertions without weakening test strength; record `approved` scope in plan. |
| Failure modes | `isSafeModel('opencode-go/beam-free#max')` rejected `#variant` in `recordCooldownOnFailure`; `fetchConsoleModels` omits `tools` | Accepted — strip `#variant` safely in cooldown/denylist validation and implement probe gate additively so `LIVE-2` stays strict. |
| Operability | `spec-check` `approve`/`close` require an interactive human TTY | Accepted — report `spec-check status`/`verify --require-active` honestly without bypassing TTY controls. |

## Leading indicators

- Pre-implementation gaps caught: 3 (out-of-scope pin tests, `#variant` cooldown lookup, `LIVE-2` console fixture compatibility).
- Review coverage: 3/3 perspectives recorded.
- Requirements traced to tests: 5/5 (`PIN-1`, `PROBE-1`, `TRIG-1`, `VIS-1`, `SAFE-1`).
