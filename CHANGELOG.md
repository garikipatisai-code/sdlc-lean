# Changelog

All notable changes to this project are documented here. Format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versioning follows
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## Unreleased

### Changed
- OpenCode release adoption capability: `dependency-upgrade` now carries an OpenCode host-release runbook (`references/opencode-release-adoption.md`), a zero-dep read-only checker `scripts/opencode-upgrade.mjs` compares stable GitHub releases against committed `docs/opencode-release-state.json` (sanitized/capped untrusted notes, `--json`/`--since`/`--releases-file`), the `using-sdlc-lean` router routes host releases to it, and `npm run install:global` ships the checker; threat-model section `2026-12-29 — OpenCode release adoption capability` recorded. No new skill/command/dependency.
- OpenCode 2.7.0 adoption: `researcher` fetches cited pages via Code Mode `fetch()` inside `execute` (standalone `webfetch` tool removed in 2.7.0) and `orchestrator` + `researcher` deny the new `opencode_api` permission; tool mapping, deep-research/acquiring-capabilities skills, background/persistent/compaction/worktree guidance, and the eval URL parser (`execute` code URLs + probe prompt) updated; threat-model section `2026-12-29 — OpenCode 2.7.0 adoption` recorded.
- MUSCLE pin ergonomics (Option A): exported canonical `MUSCLE_PIN` / `MUSCLE_VARIANT` / `MUSCLE_VARIANTS` (`QUOTA_MUSCLE_*` in `phase.mjs`, `MUSCLE_*` in `free-models.mjs`), decoupled 8 parity tests and `eval/probes.mjs` from hardcoded model literals, added `npm run switch:muscle` (`scripts/switch-muscle.mjs` with fail-closed `allowUnpinned` probe gate + atomic 7-file rewrite + `npm run verify`), and pointed docs/skills to the canonical pin.
- MUSCLE pin (beam-only): switched single free MUSCLE link from unavailable `opencode-go/hy4-flash-free#high` to `opencode-go/beam-free#max` (variants `low|medium|high|xhigh|max`, cost `0/0`) with fail-closed cheap probe gate (`probePinnedModel` / `runCheapProbeGate`, `cost 0/0` + `tool_call` + `caps`) and variant-aware cooldown/effort ledger recording; `hy4` dropped from active routing (`docs/specs/beam-only.md`, rollback = revert `POOL` + 3 MUSCLE pins to `hy4`).
- MUSCLE pin (breaking): `explorer` / `implementer` / `test-writer` now pin the single free link `opencode-go/hy4-flash-free#high`; `POOL == QUOTA_POOL == FALLBACK_TRIO` (`QUOTA_VOCAB_PIN` 2), no round-robin or dispatch-time discovery, and `429`/provider-error stops + escalates instead of hopping. The 21 static `implementer-free-*` agents are removed (the base agents carry the pin). BRAIN is unchanged (orchestrator session model, UNPINNED). Variant-aware self-hop guard (`#high`) added to both resolvers.
- Four-wave evidence-backed hardening: TTY-bound approval, evidence-bound close, least-privilege agents, and eval trust (Wave 1); TDD/fail-before-fix, evidence-based review, merge gate, and worktree baseline (Wave 2); 40-skill contracts, 9-command coverage, `url-fetched`/`command-exit`, 35 probes, and calibration (Wave 3); five pending domain rules resolved, `/release`, and domain/claim corrections (Wave 4).
- Strict guards (breaking): the `#nosafety` in-band bypass is removed from the
  destructive, secret, and Colab guards. Those actions now always throw, the
  error messages no longer advertise the token, and the agent cannot
  self-authorize; humans can still run them outside the agent.
- Location-first project root: V2 resolves the project from
  `ctx.location.directory` before `directory` and never from `cwd`; mutating
  file tools fail closed when the root is unknown, and compaction returns `[]`.
- Approval integrity: `/approve` prefers the installed global CLI, accepts an
  optional `sha256:<hex>`, realpath-checks the plan and spec, and re-reads plus
  validates the marker after writing (`approved_via: tui-picker` with a hash,
  else `tui-command`). The plan file is never written.
- Popup approval primary: the V2 TUI palette `sdlc.approve` lists plans and
  Approve writes the normal marker (`approved_via: tui-popup`); typed
  `/approve` and `spec-check approve` TTY fallback stay; headless/SSH uses the
  TTY CLI; V1 loads no TUI part. `approved_via: tui-popup` is informational
  and bash-forgeable — trust comes from close evidence binding; no sandbox
  claimed.

### Added
- Holistic capabilities at HEAD `2afca50`: 16 thin domain skills (`docx`, `xlsx`, `pptx`, `pdf`, `mobile`, `a11y-deep`, `webapp-testing`, `mcp-builder`, `data-eng`, `mlops`, `db`, `compliance`, `iac`, `k8s`, `cicd`, `observability`) bring the suite to 56 skills. All consume the one shared core in `using-sdlc-lean` by pointer (`retrieve → verify → merge → prove`): one provenance snapshot, budgets and merger defined once, no fork or duplicate core. Adds `/determined` (10 commands) and stronger researcher contracts (per-claim entailment, single canonical-URL merger, hard budgets, citation-accuracy count). Green global: 44 eval probes, verification 788/788, no check weakened.
- Gap-close hardening (T1-T4): crash-safe gate mutation (ledger-first + retry-safe recovery), non-TTY `close` refused, `--check` bound to envelope check, human-approve clobber guard, `skipDrift` escape hatch for close-only drift recovery; critic session-independence (`validateCriticsSessions` refuses duplicate/self-review sessions); envelope `hash` + `sessions` parsing; installer dest-symlink refusal (`assertDestNotSymlink` before every `copyFileSync`); new probe suites (`test-gap-atomicity-probes`, `test-gap-parity`).
: `docs/auto-envelope.template.md` standing pre-approval + `envelope check` validator; `close --machine` (named check + critics + evidence + reversal + audit row, with `approved_at`-anchored grader-immutability, envelope-immutability, and expected-outcome guards); SoP role separation that fails open when roles are unobservable; design in `docs/design/0001-auto-tier-pilot.md`, pilot threat section in `docs/threat-model.md`.
- Persisted V2 prompt hook: `ctx.session.hook('prompt')` appends the bootstrap
  to the first user prompt once per session, skips child sessions, and falls
  back through the `context` hook on a runtime throw. V1's hook shape is
  unchanged.
- V2 TUI part `sdlc.approve` / `sdlc.status`: the picker is preview-only — it
  lists immediate plans, shows `files`/`allow` and the plan SHA-256, and prints
  the exact `/approve <absolute-path> sha256:<hex>` command; it never calls
  `session.command`. `sdlc.status` shows the active gate and the advisory
  host-evidence count, and activation emits one toast from the TUI part.
- Hash-only host evidence: `execute.after` appends advisory
  `.sdlc/host-evidence.jsonl` rows with hashes, `argv0`, and exit status but
  never the raw command or output; `scripts/host-evidence.mjs status` prints
  `host evidence: n/m matched (advisory)`, and `--require-host` opts into a
  nonzero exit.
- Installer parity: `npm run install:global` copies the TUI directory and
  `scripts/host-evidence.mjs`, tracks them in the manifest, and prunes stale
  files without touching user files.
- V2 TUI approval command `/approve <plan>`: a human-invoked OpenCode command
  writes the normal `.sdlc/spec-gate.json` marker with the host OS user and
  `approved_via: tui-command`; the TTY-bound `spec-check approve` CLI remains
  the fallback; no new dependency.
- Web-game capability: `web-game-development` skill + `/game` command — web-first
  engine matrix (Phaser 4, PixiJS v8, three.js, Babylon.js, PlayCanvas, Godot web
  export), fixed-step/WebGPU architecture, frame and asset budgets, authoritative
  netcode, game feel/playtest/accessibility, PWA/portal shipping gates. Vendors a
  curated Apache-2.0 reference corpus (Phaser/Pixi/three + 12 disciplines +
  itch/prototype) with attribution; no executable upstream helpers. Vendored
  Markdown/JSON plus the upstream Apache `LICENSE`/`NOTICE`; CI/credential
  guidance is hardened (SHA-256 pin, step-scoped secret, no creds-file reads)
  and helper scripts are not bundled. Adds a routing probe (40 skills).
- V1 trust core: CI workflow, root package manifest, debt-ledger format,
  `simplified-technical-english` skill, and hardened safety guards.
- Live eval harness (`eval/run.mjs`): dry-by-default probes with structural
  scoring and token/cost telemetry; never runs in CI.
- Lifecycle skills: `incident-postmortem`, `dependency-upgrade`,
  `threat-model`, and `adr` (description-triggered, no router growth).
- Autonomous orchestration: `orchestrator` primary agent + `autonomous-loop`
  skill (goal-driven loops with iteration budgets and honest stop rules) and
  `option-selection` skill (research-first compare-then-commit decisions:
  options matrix, Y-statement, ADR handoff).
- Verify-recipe memory in `verification-before-completion` (write once, reuse
  every loop) and compaction-state hook in the plugin (debt ledger + newest
  plan progress survive context compaction, fail-open).
- Spec-gate enforcement (`scripts/spec-check.mjs` + plugin hook): an approved
  plan binds spec/plan SHA-256 and a file scope in `.sdlc/spec-gate.json`;
  `edit`/`write`/`patch`/`apply_patch` outside that scope are blocked, plan/spec are immutable
  until `close` + re-approval, and repos without a marker are unaffected.
  Workflow docs treat design/plan/scope approval as an authorization boundary,
  not a checkpoint. Installer ships the CLI globally; bash writes remain a
  documented residual risk (D-013).
- Eval probes for autonomous-routing and option-selection triggers.
- Reverse-engineering capability: `reverse-engineering` skill + `/reverse-engineer`
  command — REA engine ladder (pinned, not vendored), full target routing,
  S-tier reconstruction gates, competitor best-of toolchain matrix; adds a
  routing probe (39 skills).
- UI/UX SOTA: `frontend-design` (adapted anthropics Apache-2.0), `ui-review` (vercel MIT, live-fetch), `intent-preview` + `/preview`, `autonomy-dial` + audit ledger, `uxStatus` plugin signal, `DESIGN.md` tokens pin, static `dashboard` (`npm run dashboard`), 3 routing probes. Router stays 5109B.
- Global install/update script (`npm run install:global`): copies the suite to
  `~/.config/opencode/`, prunes only previously-installed files that left the
  repo (manifest-tracked; user files untouched). Refresh any PC with
  `git pull && npm run install:global`.
- Empirical research mode: `research-protocol` skill (freeze → execute →
  evidence → amend; null/negative outcomes count as completed research),
  stdlib-only `scripts/research/` (`protocol.mjs` + `cluster.mjs`: streaming
  sha256 digests, 4-field score-cache binding, protocol lock, outcome taxonomy,
  run log + amendment gate, O_EXCL device locks, deterministic clustering,
  CLI), installer ships `scripts/research` globally with
  env → local → global → bundled discovery. Research route in the router,
  research-mode section in `autonomous-loop`, source-audit workflow in
  `acquiring-capabilities`. Closeout: fail-closed locks, release tokens, PID
  validation, evidence-bundle check. Router bootstrap 5029 B (≤5116).
  Patterns adapted (no code copied) from UKGovernmentBEIS/inspect_ai@a1dbea8
  and microsoft/RD-Agent@484776c (MIT).
- Orchestration/reliability hardening: stdlib-only `scripts/research/phase.mjs`
  phase ledger — checkpoints informational (no user-mediated "continue" per
  chunk), launch gated on the live clock against persisted absolute UTC
  deadlines and the required observation allowance, resume preserving deadline
  and cumulative usage, expired phases staying closed (a further phase needs its
  own approval record), cumulative/phase limits enforced, recovery denied by
  default (explicit narrow task+phase+action approval required; step-zero crash
  never self-authorizes; uncertain outcomes block re-dispatch until reconciled),
  delegation scope subset rule, and an atomic durable handoff that fails closed
  on malformed state (size-capped reads, credential-shape scan, strict phase
  identity checks). Referenced by `autonomous-loop`, `research-protocol`,
  `managing-tasks`, `dispatching-parallel-agents`, and the `orchestrator`
  agent — instruction layer only; no runtime hook yet (D-011). 20 offline
  scenarios in `tests/scripts/research/test-phase.mjs`.
- Colab lifecycle capability: `colab-lifecycle` skill — pinned capability audit
  (the official `colab-mcp` server is a proxy: notebook cells only, no
  allocation/status/shutdown/compute-unit API), five separate session-state
  dimensions, five-part workload envelope, release-evidence ladder
  (`REQUESTED` / `VERIFIED_RELEASED` / `UNVERIFIED_POSSIBLY_ALLOCATED`),
  ownership ledger, incident protocol, credential hygiene, and an explicit
  enforced-vs-advisory split. Deterministic core `lib/lifecycle.mjs` (pure,
  zero-dep, 13 mock-tested scenarios) plus plugin guards refusing bridge/kernel
  kills as a teardown substitute and `rm -r /content` (runtime stays allocated
  / unexported artifacts lost). Release path is the official
  `google.colab.runtime.unassign()` in an approved cell. Description-triggered,
  no router growth (bootstrap still 5029 B ≤5116).

- Safety-guard hardening: quoted-root and dot-segment `rm` bypasses closed
  (including quoted `$HOME`/tilde forms), env-prefix stripping for secret
  readers, basename case-insensitive sensitive-path matching with a `.env`
  regen pointer, and Colab bridge/content guards (launch prefixes, `sh -c`
  inners, flags-after-path, `sudo -u` users, subshell separators).
- CLI containment: the spec-check CLI refuses a symlinked `.sdlc` before any
  marker write; threat-model residuals recorded (drift-guard-not-sandbox,
  no-abandon, advisory hash-only host evidence).
- Orchestration enforcement seams: strict phase-ledger validation (anchored
  timestamps, exact schemas, post-write revalidation), invocation gate,
  test-writer path scope, reviewer read-only bash allowlist, a `uxStatus`
  caller plus read-only status query, and a wired `git merge` refusal
  (abort/quit still allowed, worktrees pass by design).
- Eval and docs: execution-probe boundary docs, Colab router line in budget,
  copilot mirror sync, dashboard live snapshot with staleness badge, TUI
  staleness honesty, and web-game/frontend skill notes.
- Follow-up pinning: 10 safety-guard blocks, 17 phase/permissions/merge
  blocks, and T5 guard nits pinned as tests (567 passing); machine-close
  session-independence validator fixed to see raw critic sessions.
- Router activation: every subagent pinned to `console-openrouter`
  `super-vl:free`; per-dispatch override alternation across both accounts;
  paid fallback removed; live both-account smokes run at $0.
- Frontend v2: `frontend-design` skill as five rules, AA review gate, game
  visual loop, and 44 probes.

### Fixed
- Machine-close critic check no longer validates session-stripped verdicts:
  duplicate critic sessions are refused again while plain verdicts still pass.
- Quoted-flag `rm` bypass now refused.
- `git merge` abort-decoy, attached `-C/tmp`, and multi-token `-c` bypasses
  now refused; safe `--abort`/`--quit` still pass.

## 1.0.0 - 2026-10-04

Initial tagged baseline. Reconstructed from git history before this date.

### Added
- Router (`using-sdlc-lean`) with intent inference, auto-routing, and the
  seven-rung lean ladder.
- Feature, bugfix, refactor, and security-audit pipelines (commands + skills).
- 25 skills including brainstorming, writing/executing plans, TDD,
  systematic-debugging, verification, review in/out, lean-review, security,
  performance, schemas, release notes, worktrees, parallel agents,
  managing-tasks, communicating-concisely, acquiring-capabilities, deep-research,
  writing-skills, and diagnosing-sdlc.
- 7 subagents: explorer, researcher, planner, implementer, test-writer,
  code-reviewer, security-reviewer.
- Zero-dependency OpenCode plugin (V1 + V2): per-session bootstrap injection,
  activation status/toast, and always-on safety guards.
- Static skill lint (`scripts/validate-skills.mjs`) and plugin/safety tests.
- Dogfood eval and cited deep-research report.
