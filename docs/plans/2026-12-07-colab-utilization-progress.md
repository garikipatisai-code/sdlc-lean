# Progress Ledger — Colab utilization (L4 demo)

## Goal
Unified `colab-lifecycle` skill for an honest L4 utilization demo with bounded T4 fallback (1 retry), pinned to colab-mcp `b9ab3899` (v1.0.1, 7 tools) and a frozen 7-export pure core.

## Tasks
| # | Task | Status | Notes |
|---|------|--------|-------|
| 1 | Matrix: capability truth (b9ab3899 v1.0.1, 7 tools) | done | matrix sha256 `c6c2531e` (pinned truth + Boundary column) |
| 2 | SKILL: unified flow + L4/T4-1retry + honesty rules | done | unified prepare→connect→inspect→execute→persist→release→verify flow; gates per step; pointers to matrix + `lib/lifecycle.mjs` 7 exports; kept enforced-vs-advisory, 5 dims, CPU scope + L4 R4 note |
| 3 | Core: 7 pure exports frozen (zero I/O) | done | wording aligned to SKILL/matrix (no-proof-by-absence, CU-cap/time-only, UI-confirmed release, guard asymmetry documented); 7 exports/signatures unchanged; zero I/O |
| 4 | L4 demo: L4 preferred, T4 fallback, 1 retry max | done | L4 precondition failed on first chip-check (`!nvidia-smi -L` offered T4, not L4; 0 retries, no chase); T4 recorded as observed bounded fallback. Reused notebook/history (exec counter carried over); ownership 0 active prior, no dup. Release requested (accepted, not proof); classifyRelease=REQUESTED; manual UI confirm owed (no close). Details: see Evidence rows below + `docs/plans/2026-12-07-colab-utilization-evidence.json`. |
| 5 | Honesty: enforced-vs-advisory + evidence ladder | done | Wording tightened (time-only basis, no CU guard/cap claim, post-release new-envelope required, no reconnect-to-verify). No close. |

## Decisions
- L4 preferred; T4 fallback; exactly 1 retry (L4-T4-1retry). No silent second retry.
- Pinned truth: colab-mcp `b9ab3899`, v1.0.1, 7 tools only (R2). No invented tools.
- Core 7 exports frozen; pure/zero-I/O (R3).
- Honesty: no proof-by-absence; release claims require evidence class (R5).
- SKILL consumes matrix+core by pointer; no schema/rule duplication.

## Evidence
- T2 verify: `node scripts/validate-skills.mjs` → exit 0 (`checked 56 skills, 0 failures`; WARN: colab-lifecycle body 5KB > 5KB, pre-existing class).
- T2 artifact: `.opencode/skills/colab-lifecycle/SKILL.md` sha256 `ae77f92ab1a3409ddce0f83f2d4bfebed7954f0c28a14c3229b2eedb0f1074aa`
- T3 verify: `node --test tests/opencode/test-colab-lifecycle.mjs` → exit 0 (`tests 14, pass 14, fail 0, duration_ms 72.707524`).
- T3 artifact: `.opencode/skills/colab-lifecycle/lib/lifecycle.mjs` sha256 `86e8943f89256504085b0a19698bf317c6aa2f462fed41401c412d52616f47ce`
- TDD: N/A for wording-only alignment (GREEN stayed green; no behavior/signature/export change).
- No-secrets assert: no tokens, cookies, credentials, or notebook URLs added.
- Free-only: non-secret docs/code wording only.
- T4 (2026-12-07, live attempt): envelope verified (workload=one short chip-check cell; L4 preferred, T4 fallback once; 30min hard stop; time-only accounting; local `/tmp/opencode/colab-lifecycle-live-test/` only; 1 re-resolve retry max; no reconnect-to-verify). Registry checked: 3 entries, 0 active, all `VERIFIED_RELEASED` (no dup active alloc).
- T4 catalog: Code Mode discovery `search({query:"colab"})` → only `tools["colab-mcp"].open_colab_browser_connection` exposed (bootstrap-only; 7 notebook tools absent). No live browser bridge.
- T4 outcome: STOPPED per envelope ("no live bridge/catalog, stop + report, do not allocate"). No notebook identity supplied; no cell run; no export; no `runtime.unassign()` request. Release classify: N/A (no runtime owned/allocated by this run). Accounting: time-only, 0 runtime consumed.
- T4 demo evidence: demo log path=N/A (no run); cell id=N/A; outputs tail=N/A; sha256=N/A; classify state=N/A.
- T4 verify commands (exit 0): `node --test tests/opencode/test-colab-lifecycle.mjs` (14 pass, 0 fail); `node scripts/validate-skills.mjs` (56 skills, 0 failures).
- T5 (2026-12-07, wording-only): tightened SKILL honesty wording — time-only accounting basis when CU rate/balance unobtainable (no CU meter/budget guard/cap claim); post-release run requires new approved envelope; no reconnect/probe to verify release. No matrix/lib/tests/.sdlc/close changes.
- T5 verify: `node scripts/validate-skills.mjs` → exit 0 (`checked 56 skills, 0 failures`; WARN: colab-lifecycle body 6KB > 5KB, pre-existing class).
- T5 artifact: `.opencode/skills/colab-lifecycle/SKILL.md` sha256 `bd3bde91f08ad904bbaf934a8d09011576dc748c509123bb04439168d16f20a9`
- TDD: N/A (wording-only; no behavior/signature/export change).
- No-secrets assert: no tokens, cookies, credentials, or notebook URLs added.
- Free-only: docs wording only (0 spend).
- T4 (2026-12-07T14:25:40Z, connect+inspect only; gate c7bd65e8): registry checked (`~/.local/state/sdlc-lean/colab-runtimes.json`, 3 entries, 0 active, all `VERIFIED_RELEASED`) — no active alloc / no dup. `open_colab_browser_connection()` called once → `true` (bridge live within 60s). Catalog after bridge: 7 notebook tools present (`add_code_cell`, `add_text_cell`, `delete_cell`, `get_cells`, `move_cell`, `run_code_cell`, `update_cell`) + bootstrap connector = 8 exposed; no longer bootstrap-only.
- T4 baseline: `get_cells(cellIndexStart=0, includeOutputs=false)` → 1 cell: `{cell_type:"code", id:"lIYdn1woOS1n", source:[], no execution_count/output fields}`. Notebook identity not exposed by colab-mcp tools (no URL/token logged); cell-id baseline recorded only. Reused notebook/history suspected (later exec_count=94 confirms prior counter carry-over); ownership 0 active prior, no dup.
- T4 bounds respected: 1 connect attempt, no retry chase, no cell run, no export, no `runtime.unassign()`, no 2nd session. Accounting: time-only, 0 runtime consumed by this step.
- No-secrets assert (this step): no `#mcpProxyToken`, no cookies, no notebook URL logged or written.
- T4 (2026-12-07T14:29:23Z, chip-check execute; gate c7bd65e8): L4 precondition failed on first check — `!nvidia-smi -L` (1 run, 0 retries, no chase) reported T4, not L4; T4 recorded as observed bounded fallback (no 2nd retry). `update_cell(lIYdn1woOS1n, "!nvidia-smi -L")` ok; `run_code_cell(lIYdn1woOS1n)` ok. `get_cells(includeOutputs=true)` confirmed same cell id `lIYdn1woOS1n`, `execution_count=94` (reused notebook/history; exec counter carried over from prior session, not this run), output tail: `GPU 0: Tesla T4 (UUID: <redacted>)` (stdout). No stale-id re-resolve needed. No export, no `runtime.unassign()`, no new cells.
- T4 accounting (this step): time-only; 1 small read-only cell run; no CU meter/budget guard/cap claim.
- No-secrets assert (this step): no tokens, cookies, credentials, notebook URLs, or raw GPU UUID written.
- T4 (2026-12-07, persist+release close step; gate c7bd65e8): captured final state via `get_cells(includeOutputs=true)` → 1 cell (`lIYdn1woOS1n`, exec 94, stdout `GPU 0: Tesla T4 (UUID: <redacted>)`). Journal write to `/tmp/opencode/colab-lifecycle-live-test/` blocked by spec-gate outside-repo path guard (deviation reported; no bypass). Minimal canonical record sha256 `77eaaae1b1f525fdb7ce5ddc115e48b84152bb52dcfda533787c21c1eae228c5` (stdin record: step/gate/cell_id/exec_count/chip). Ack: captured, hash recorded; full journal file not persisted due to gate block.
- T4 release: added approved release cell `SLGPRczS6sVp` at index 1 (`from google.colab import runtime; runtime.unassign()`), ran once via `run_code_cell` (1 attempt, 0 stale retries). Tool returned `ok:true, outputs:[]` — recorded as **accepted, not proof** (per matrix: 200/acceptance != deallocation observed). No reconnect/probe to verify.
- T4 classifyRelease (lifecycle core logic): evidence=[{type:"unassign_request", ok:true}] → state **REQUESTED**; reasons=["requested-not-verified: unassign accepted; acceptance is not proof of release"]; nextActions=["do-not-reconnect","give-manual-cleanup"]; notifyUser=true; manualCleanup=true. No `user_confirmed_released` / no runtime_absent non-allocating evidence.
- T4 teardown: try/finally teardown owed noted; release requested but UI confirmation still required. No reconnect verify attempted.
- T4 accounting: time-only; 0 spend beyond bounded chip-check + 1 release cell run; no CU meter/budget guard/cap claimed. No new runs beyond release cell.
- No-secrets assert (persist+release): no token/cookie/URL/GPU UUID written to repo. GPU UUID redacted in progress/matrix.

## Close attempt (2026-12-07)
- `node scripts/spec-check.mjs verify` → exit 0. Output: `spec gate OK: docs/plans/2026-12-07-colab-utilization.md -> docs/specs/2026-12-07-colab-utilization.md (plan c7bd65e8e3cb, spec 5423c7c73f7b)`
- `node scripts/spec-check.mjs close` → exit 1 (refusal, no bypass). Output (verbatim): `[spec-check] evidence-hash-mismatch: docs/plans/2026-12-07-colab-utilization-evidence.json plan_sha256 does not match the active gate; re-run the tasks and rewrite the evidence`
- `node scripts/spec-check.mjs status` (post-close) → gate still active: `active spec gate: docs/plans/2026-12-07-colab-utilization.md -> docs/specs/2026-12-07-colab-utilization.md` (files 3 · allow 2 · approved_by appusai @ 2026-12-07T14:12:19.967Z · plan c7bd65e8e3cb · spec 5423c7c73f7b)
- Cause (observed): evidence `plan_sha256` is truncated (`c7bd65e8`) while gate expects full sha256 (`c7bd65e8e3cb...`); evidence also missing `spec_sha256`. Not rewritten (would require re-run / would be dishonest bypass); no new runs performed.
- Gate status at that time (2026-12-07, historical): **OPEN** (close refused by spec-check guard). Superseded: the gate was later abandoned per `docs/audit-ledger.md` (row 2026-12-07T14:44:39.666Z, "abandoned"); there is no active gate now and no pending close is claimed — see Reconciliation below.

## Numeric-fix (2026-12-07)
- Plan IDs: T1-T5 → 1-5 (table only + "TDD for 3/4" text ref). Frontmatter: status=draft, approved_by/approved_at cleared. files/allow unchanged. Verify cells unchanged.
- verify: `node scripts/validate-skills.mjs` → exit 0 (`checked 56 skills, 0 failures`; WARN: colab-lifecycle body 6KB > 5KB pre-existing).
- plan sha256: `0e8d0434b2b900e8cb110bc73c79f5378a77259eef3f6775328a0173c57083c7`
- TDD: N/A. No secrets. No gate active. Prior hashes obsolete.

## Evidence rebuild (2026-12-07T14:49:01Z, gate 6f42bf4602e0)
- Rebuilt `docs/plans/2026-12-07-colab-utilization-evidence.json` for active gate (plan_sha256 `6f42bf4602e0c4967a42bc2791bd6351da8e42af7665e48c573278e6bfac7d7e`, numeric tasks 1-5).
- Tasks 1-5 verify commands copied verbatim from plan table; all exit 0; fresh UTC timestamps.
- Preserved redacted T4 fields: persist_hash `77eaaae1` (sha256 `77eaaae1b1f525fdb7ce5ddc115e48b84152bb52dcfda533787c21c1eae228c5`), L4 precondition failed / T4 observed, `classifyRelease=REQUESTED`, manual UI confirm owed.
- `node scripts/spec-check.mjs verify` → exit 0 (`spec gate OK: docs/plans/2026-12-07-colab-utilization.md -> docs/specs/2026-12-07-colab-utilization.md (plan 6f42bf4602e0, spec 5423c7c73f7b)`).
- No close performed. No secrets.

## Reconciliation (actual state)
- The plan frontmatter was approved (`status: approved`, `approved_by: appusai`), but the gate was later abandoned per `docs/audit-ledger.md` (2026-12-07T14:44:39.666Z row: plan docs/plans/2026-12-07-colab-utilization.md, state "abandoned", "plan uses T1-T5, needs numeric 1-5; unlock to amend + re-approve").
- `node scripts/spec-check.mjs status` now reports no active spec gate. The earlier "OPEN" gate status, close refusal, and "awaiting human TTY close" notes above are historical only and superseded by this reconciliation.
- No pending close is claimed; no approve/close is pending for this plan.

## Next
- None for the spec gate: gate abandoned, no active gate, no pending close. (Earlier "awaiting human TTY close" wording superseded by Reconciliation above.)
