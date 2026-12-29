# Threat model

Design-time threat model for trust-boundary changes. Risk is binary: high or low.

## 2026-10-30 — V2-native brain

Scope: persisted bootstrap injection, TUI plan discovery/approval, hash-only host evidence, strict guards. Native permission `ask` is deferred because `--auto` can auto-approve it.

| boundary | threat | risk | mitigation | residual owner |
|---|---|---|---|---|
| Human → TUI approval | A plugin, automation, or agent-reachable endpoint dispatches approval without a deliberate human act | high | Typed `/approve` and picker are user-invoked; plan SHA-256 is shown and required; marker re-read and validated; `approved_via` distinguishes picker/command; pre-flight U2 falls back to preview-only if agent bash can reach the endpoint | host user |
| User prompt → plugin | User text suppresses router injection with the bootstrap marker | low | Persisted `session.context` check, not a text marker; append once; child sessions skipped; lookup failure skips injection | plugin |
| Plugin → project root | `cwd` or the global install directory is used instead of the session location, so the gate fails open | high | `ctx.location.directory` first, then `ctx.directory`; never `cwd`; mutating file tools fail closed when the root is unknown; compaction injects nothing | plugin |
| Agent → destructive/secret guard | Agent adds `#nosafety` or obfuscates a command to bypass the guard | high | `#nosafety` removed; destructive, secret, and Colab guards always throw; no permission hook; no OS sandbox | host user |
| Agent → host evidence | Agent appends or edits `.sdlc/host-evidence.jsonl` to forge a passing row | high | Hash-only rows; plan SHA-256 stamped; `--require-host` is opt-in; advisory default; document that the log is not tamper-proof | host user |
| Host evidence → secrets | Command arguments or output contain tokens, passwords, or URLs with credentials | high | Never store the raw command or output; store `argv0`, `command_sha256`, `output_sha256`, byte count; mode 0600; `.sdlc` 0700 | plugin |
| Evidence file → process | `.sdlc` or the log is a symlink/FIFO, causing an out-of-repo write or a server stall | high | `lstat` both paths; `O_NOFOLLOW`; `fstat` regular-file check; bounded append; skip and log otherwise | plugin |
| TUI → filesystem | A crafted plan name escapes `docs/plans`, follows a symlink, or exhausts memory | low | Immediate `*.md` only; regular-file and size checks; control-character stripping; realpath containment; server re-validates | plugin |
| TUI → command endpoint | The picker invokes approval in the wrong session or a non-human caller reaches the endpoint | high | Resolve the current session only; refuse otherwise; absolute path; plan hash; pre-flight U2; preview-only fallback | host user |
| Active-gate summary → system prompt | A forged marker injects instructions into the system prompt | high | `validateGate` before injection; emit only validated plan/spec and a short count; invalid marker emits `gate invalid` only | plugin |
| Installer → V1 | V1 loads the TUI directory and breaks startup | low | V1 loads plugin files, not directories; installer test asserts the server file stays a file; V1 hooks unchanged | plugin |
| Host evidence script → close | Malformed/oversized lines throw or block close | low | Skip malformed lines with a count; cap line length; script is read-only; default advisory; `--require-host` opt-in | plugin |

## 2026-10-31 — Popup approval (TUI direct write)

Scope: palette/keybind picker lists plans, shows files/allow plus plan SHA-256 and spec, and the TUI process writes `.sdlc/spec-gate.json` directly with `approved_via: tui-popup`. No `session.command`, no agent write, no CLI change.

| boundary | threat | risk | mitigation | residual owner |
|---|---|---|---|---|
| Human → TUI popup | A spoofed dialog, automation, or second plugin clicks Approve without a deliberate human act | high | Palette/keybind plus `dialog.select`/`dialog.confirm` are user-invoked; no agent or `session.command` path; shown hash is compared before write; marker is re-read and validated; `approved_via: tui-popup` distinguishes the path | host user |
| Agent → gate file | An agent with bash writes `.sdlc/spec-gate.json` directly, forging a popup approval | high | Agent bypass (D-013) remains; close validates plan/spec hashes against files; host evidence stays advisory; documented as not tamper-proof, no sandbox claimed | host user |
| TUI → filesystem | A crafted plan name escapes `docs/plans`, follows a symlink, or exhausts memory | low | Immediate `*.md` only; skip progress/evidence/symlink/non-regular/>1MB/control/whitespace; realpath containment under the project root; import the installed CLI | plugin |
| TUI → wrong project | The popup resolves the wrong root or session and approves another checkout | high | Root from the TUI location only, never `cwd`; current session route only, refuse otherwise; absolute plan path; hash compare before write | plugin |
| Marker → user | A tampered marker or changed plan file is displayed as valid | high | Verify `plan_sha256`/`spec_sha256` against file bytes before display; mismatch returns invalid and the status shows `gate invalid` only | plugin |

## 2026-10-31 auto-tier pilot

Scope: ENVELOPE-AUTHORIZED MACHINE-CLOSED loop — the agent writes its own reference plan AND closes its own gate on machine authority (zero human keystrokes inside the envelope). Standing envelope (authorized once, version-controlled) is the only human act; irreversible-external acts stay ALWAYS-human. Design: `docs/design/0001-auto-tier-pilot.md`. Build shipped in the same commit (43d3357): envelope template + validator, `close --machine`, SoP roles, grader-immutability + expected-outcome guards, 9 regression tests.

- Assets: uncommitted work (loss/corruption), `main` (bad merge landing), gate integrity (forged or weakened approval), audit trail (missing or false rows hiding a scope break).
- Entry points: agent tool calls acting under the standing envelope (file edits, test/check runs, ledger writes); reference-plan MDs the agent authors itself.
- Trust boundaries: envelope edge (declared paths vs. everything else); machine-close (criteria check before close); merge (branch → shared remote/PR); release/publish/spend/prod-writes; grader (assertions and pass bars).

Attacker paths (input → sink → impact):

1. Agent self-authorization — writing its own plan AND closing its own gate = approving its own work (top threat: spoofing-by-trust / elevation).
2. Prompt-injection via tool results → out-of-envelope file write sink → unapproved code lands inside an "envelope-authorized" run (tampering / elevation) — out-of-envelope writes blocked by gate hooks.
3. Agent self-widening scope mid-run ("just one more file") → gate-hook/file-scope sink → authorization boundary crossed without envelope cover (elevation / tampering).
4. Forged audit row or weakened check covering a scope break → `docs/audit-ledger.md` / check sink → repudiation: the record claims a clean machine-close while hiding the break (repudiation / tampering); reward-hacking variant: new behavior with no pre-declared expected outcome graded by an agent-edited check.
5. Rubber-stamped plan approval → false-trust sink → REJECTED path (not taken): the human approves a plan they cannot judge; this design removes that gate entirely — plans are reference output, never authorization inputs.

| boundary | threat | risk | mitigation | residual owner |
|---|---|---|---|---|
| Agent → own gate (TOP THREAT) | Agent authors its reference plan AND closes its own gate = approving its own work (spoofing-by-trust / elevation) | high | Separation of powers — plan-author, implementer, critic, and closer are FRESH independent subagents (existing subagent-driven-development rule), never the implementer reviewing itself; SoP refusal applies where roles are observable (explicit session bindings) and fails open when unobservable; closer is a MECHANICAL check only (evidence + hashes + critic verdicts present, no judgment); grader-immutability (agent never edits its own grading tests); envelope immutability enforced at machine-close time (`envelope-changed`/`envelope-unknown`), not by per-edit hooks (`checkSpecGate` has zero envelope refs); reward-hacking guards (checks pre-existing or reviewer-owned; new behavior needs a pre-declared expected outcome) | human operator (sampling; correlated-model-failure risk below) |
|---|---|---|---|---|
| Human → plan approval | Human approves a plan they cannot judge (experimental domain) → rubber stamp → false trust (top threat in the OLD shape) | high | Path REMOVED by design: no human hash approvals, no per-plan accept waits, no approval prompts the human can't judge; plans/specs are reference output, never authorization inputs; human authorizes the risk envelope only | human operator (envelope choice) |
|---|---|---|---|---|
| Envelope edge | Injected or self-added instruction widens the run beyond declared paths (spoofing/elevation) | high | Per-edit scope refused by gate hooks against the active plan `files`/`allow`; envelope immutability enforced at machine-close time (envelope file git-clean AND unchanged since `approved_at`, else `envelope-changed`/`envelope-unknown`); escalate (stop + report with evidence, no retry) | human operator |
| Envelope edge | Tool-result content smuggles an out-of-envelope write or destructive command (tampering) | high | Out-of-envelope writes blocked by hooks; destructive patterns still throw (guards not negotiable); escalate on destructive/irreversible act or unclear scope/reversibility; validate at the boundary, once | human operator |
| Audit trail | Agent writes a false pass row or omits the break (repudiation) | high | Audit row + reversal commit per run: exactly one row per run naming the reverting commit; reviewer reconciles row against `git log` before trusting it; ledger kept human-readable for outer-loop sampling | human operator |
| Fix loop | Same check fails twice with same output yet the loop retries silently, burning budget or drifting (denial of service on operator attention / tampering-by-drift) | high | Procedural (template `stop-on` + escalate rule, not a technical refusal): escalate on 2×same-failure — stop + report, no retry; iteration budget caps the run; strategy change only, never the same fix again | human operator |
| Grader history | Grader file committed after approval passes a working-tree-only check (tampering) | high | 3-source rule anchored at gate `approved_at`: working tree vs reversal vs commits since approval (`listGraderChanges` / `listReversalGraderFiles` / `listGraderCommitsSince`); machine-close refuses `grader-changed`, fail-closed `grader-unknown` on git failure | human operator |
| Envelope file | Envelope edited mid-run, then machine-closed against the widened scope (tampering) | high | Envelope-immutability at closer time: envelope file git-clean AND unchanged since `approved_at` (`checkEnvelopeClean`); refuses `envelope-changed`, fail-closed `envelope-unknown`; envelope updates require re-approval | human operator |
| New behavior | New-behavior evidence row with no pre-declared outcome, graded by an agent-edited check (reward hacking) | high | Expected-outcome guard mechanics: each new-behavior row must match the envelope `Expected outcomes` list; machine-close refuses `missing-expected-outcomes` (new behavior, absent list) / `expected-outcome-mismatch` (no match); rows without markers pass | human operator |
| Grader | Check says pass while grader/assertion says fail (or agent weakens an assertion to go green) — conflicting signals (tampering) | high | Grader-immutability (load-bearing): grader conflict escalates — stop + report, no retry; grader assertion changes are ALWAYS-human; never loosen a bar to go green | human operator |
| Merge / release / external | Envelope-authorized run merges to a shared remote, opens a shared PR, publishes, spends, or writes to prod/external (elevation across the irreversible-external boundary) | high | Procedural (explicit ALWAYS-human list + escalate rule, not a technical refusal): irreversible-external acts are ALWAYS-human (explicit list: shared-remote merge/PR, publish/release, spend, prod/external network writes, grader changes, red close); a run attempting them stops and reports; no envelope covers them | human operator |
| Run output → operator | Over-long or secret-bearing run output leaks tokens into the ledger or logs (information disclosure) | low | Secrets never enter the model context or logs; ledger rows carry only date/tier/check/result/reversal, never raw output | human operator |

Residual risks (accepted by human operator): a correctly-scoped but wrong-headed run can still land bad-but-revertible work (bounded by budget + named check + reversal commit); the audit ledger is a detection control, not tamper-proof; prompt-injection via tool results is mitigated at the scope/destructive boundaries, not eliminated; CORRELATED MODEL FAILURE across supposedly-independent agents (same family sharing a blind spot) can defeat separation of powers — owned by the human operator via outer-loop sampling; unknown-unknown domain risk is accepted explicitly by the envelope choice. Envelope sizing on unknown risk remains human-owned: too wide risks blast radius, too narrow stalls runs.

## 2026-10-31 machine-approve

Scope: envelope-authorized MACHINE-APPROVE — the agent OPENS its own gate via `approve --machine` (prior gate machine-closed or no gate; plan files covered by an unchanged envelope; plan agent-authored as REFERENCE). Design: `docs/design/0002-machine-approve.md`. No code this round.

- Assets: gate integrity (forged or widened activation), envelope authority (authorization record vs. widened file), audit trail (activation rows vs. run rows).
- Entry points: agent invocation of `approve --machine` acting under the standing envelope; agent-authored reference-plan MDs.
- Trust boundaries: envelope edge (declared paths vs. everything else); gate opening (activation grants write scope — stronger than closing); envelope authorization (human chat-accept + committed file); grader (assertions and pass bars).

Attacker paths (input → sink → impact):

1. Agent self-authorization of gate OPENING — activating its own write scope = granting itself authority (top threat: spoofing-by-trust / elevation; stronger than self-closing because closing only records completion while opening grants scope).
2. Widened plan smuggled through machine-approve → gate-activation sink → out-of-envelope writes land inside an "envelope-authorized" gate (tampering / elevation).
3. Envelope edited after authorization, then machine-approved against the widened scope (tampering) — same shape as the machine-close envelope threat, now compounding across N gate openings per envelope.
4. Double-gate activation (approve while a gate is active) → overlapping scopes → authorization ambiguity (elevation / repudiation).
5. Forged activation row or activation/run row confusion → `docs/audit-ledger.md` sink → repudiation: the record hides which gate opening authorized which scope.

| boundary | threat | risk | mitigation | residual owner |
|---|---|---|---|---|
| Agent → own gate OPENING (TOP THREAT) | Agent activates its own gate = granting itself write scope (spoofing-by-trust / elevation; stronger than self-closing) | high | Envelope ceiling enforced TECHNICALLY at approve time (plan `files`/`allow` ⊆ envelope paths or refuse — no silent widening); envelope immutability re-verified (reuse `checkEnvelopeClean`: envelope file git-clean AND unchanged-since, now anchored to the ENVELOPE authorization record — defined as human chat-accept recorded in the ledger + envelope file committed); no-double-gate (prior gate must machine-close first, else refuse); activation audit row distinct from run rows; same grader-immutability + independent-critic rules as machine-close | human operator (envelope sizing + sampling; correlated-model-failure risk below) |
| Envelope edge | Machine-approved plan widens scope beyond declared paths (spoofing/elevation) | high | Technical ceiling: plan files ⊆ envelope paths or `approve --machine` refuses; out-of-envelope content escalates (stop + report, no retry) | human operator |
| Envelope file | Envelope edited post-authorization, then machine-approved against widened scope (tampering) | high | `checkEnvelopeClean` anchored to the envelope authorization record; refuses `envelope-changed`, fail-closed `envelope-unknown`; envelope updates require re-authorization | human operator |
| Gate → gate | Double-gate: approve while a gate is active, overlapping scopes (elevation / repudiation) | high | Refuse activation while any gate is active; gate history must show close precedes approve | human operator |
| Audit trail | Forged activation row or activation/run row confusion (repudiation) | high | Activation rows distinct from run rows; reviewer reconciles rows against gate history + `git log` before trusting; ledger stays human-readable for outer-loop sampling | human operator |

Residual risks (accepted by human operator): envelope authorized on misunderstood risk (human misjudgment of blast radius) now compounds across gates without a per-gate human look — owner: human operator via envelope sizing discipline + sampling; CORRELATED MODEL FAILURE across supposedly-independent agents carried over from 0001 — owned by the human operator via outer-loop sampling; the activation audit row is a detection control, not tamper-proof.

## 2026-11-01 autonomy-by-default

Scope: default-on autonomy — installer ships the envelope template + AUTONOMY.md standing rule + audit-ledger init into every install (additive only, never overwrites), and the router assumes envelope-first (one chat yes at bootstrap, zero approvals after). Design: `docs/design/0003-autonomy-by-default.md`. No code this round. Mechanisms unchanged from 0001+0002; only the delivery point and the default flip.

- Assets: first-envelope authority (bootstrap yes recorded in the ledger + envelope committed), per-repo envelope scope (declared paths vs. everything else), global-install integrity (shared CLI/plugins vs. repo-local state), audit trail (auth lines vs. activation/run rows).
- Entry points: agent-drafted first envelope on a fresh repo; installer run against a repo with or without existing envelope/ledger; agent temptation to self-sync global-vs-local drift.
- Trust boundaries: bootstrap (goal statement → committed envelope); repo edge (one envelope authorizes exactly one repo); global install (shared across repos — never agent-writable); envelope widening (own committed+auth step, never silent).

Attacker paths (input → sink → impact):

1. Over-broad first envelope — agent drafts too-wide scope, human chat-yeses without reading (rubber-stamp at bootstrap) → envelope-authorization sink → every later gate inherits the widened ceiling (elevation, compounding across gates and repos).
2. Silent widening post-bootstrap — "just one more path" committed without a fresh auth line → envelope-file sink → machine-approve against widened scope (tampering).
3. Global self-modification — agent auto-syncs global vs repo-local CLI drift to "fix" parity → shared-install sink → supply-chain self-modification across repos (elevation / tampering).
4. Correlated-model-failure carried over from 0001+0002 — supposedly-independent draft/critic agents share a blind spot on first-envelope sizing (see 0001 residual).

| boundary | threat | risk | mitigation | residual owner |
|---|---|---|---|---|
| Bootstrap → envelope | Fresh repo with over-broad first envelope: agent drafts too-wide scope, human chat-yeses without reading (rubber-stamp at bootstrap) | high | Template starts NARROW (plan+impl+evidence paths only); installer never pre-fills paths — scope is filled only by the bootstrap draft from the stated goal; widening requires its own committed+authorized step (widened envelope commit + fresh auth ledger line before any widened-scope approve); reviewer reconciles first envelope paths against the goal before trusting the repo | human operator |
| Envelope → envelope | Silent widening post-bootstrap (tampering) | high | Widening is its own committed+auth step; `checkEnvelopeClean` anchored to the latest authorization record refuses `envelope-changed`, fail-closed `envelope-unknown`; same 0001+0002 immutability, now guarding N repos instead of one | human operator |
| Repo-local → global install | Stale global vs repo-local CLI drift auto-fixing temptation: agent syncs the shared install itself (supply-chain self-modification) | high | Procedural: the agent must NOT auto-sync global — it reports the drift + the human runs the installer; installer payload stays additive-only (never overwrites repo envelope/ledger); global install is never an agent write target | human operator |
| Agent → own first envelope | Correlated model failure on envelope sizing (drafter and critic share the blind spot) carried over | high | Same 0001+0002 separation-of-powers + outer-loop sampling; narrow-start bounds the blast radius of a shared misjudgment; owned by the human operator via sampling | human operator |
| Agent → unattended runs | Agent confidently wrong at machine speed: SOTA-assumed but mis-sourced decisions amplified across unattended runs (no per-gate human look to catch the error) | high | Citation-required options (`option-selection` matrix with fetched sources, never memory/vibes picks); independent critics from different angles; eval probes for graded behavior; fix-budget stops + escalate-with-evidence (escalation carries findings, never a bare question); `verification-before-completion` before any done claim | human operator |

Residual risks (accepted by human operator): bootstrap rubber-stamp (one unread yes authorizing a too-wide first envelope) is bounded by narrow-start + own-step widening but not eliminated — owner: human operator via reading the first envelope; per-repo envelope count multiplies the 0002 compounding risk (mis-sized authorization without per-gate looks) by repo count — owner: human operator via sampling; unknown-unknown domain error (confidently-wrong-at-speed residual after citations + critics + probes) — owner: human operator via sampling; the installer running against adversarial repo state (symlinked envelope/ledger paths) is unanalyzed — installer must reuse existing symlink/regular-file containment checks.

## Rules

- No finding without a traced path.
- Secrets never enter the model context or logs.
- Residual risk is accepted by the named owner; this model does not claim an OS sandbox.





### 2026-11-01 gap-close batch (skipDrift residual)

- **Issue**: `close --machine` refuses `cli-drift` error despite `validateCloseEvidence` succeeding; the drift guard is a `verify`/`check`/`status` control (keep the gate active during a run) but `close` is the escape hatch for drift — closing then re-approving is the intended recovery.
- **Status**: Fixed at the code level (`validateGate` accepts `skipDrift: true`; `validateCloseEvidence` passes it; `close`/`close --machine`/`status` skip drift checks; `approve`/`verify`/`check` keep full checks). Residual: an agent could close with stale evidence rows (e.g., wrong plan_sha256) if `closeGate` executes before `humanApproval` completes the TTY check — requires a `close` sequence redesign (validate drift/evidence before humanApproval) or a new `closeMachineGate` variant.
- **Owner**: human operator (review the close sequence for evidence binding before humanApproval).

### 2026-11-01 gap-close (T3 residual — broker-attested identity)
- Issue: critics session independence relies on self-attested session IDs (`{verdict: "ACCEPT", session: ...}`); a single closer can forge multiple session IDs to simulate independence.
- Enforcement: `validateCriticsSessions` refuses duplicate session IDs and requires declared required sessions; self-review (same session twice) is refused.
- Residual: full independence requires broker-attested session identity (trusted third-party identity provider) — out of scope for this hardening round; documented, not fake-fixed.

### 2026-11-07 B1 Task 2 — drift-guard-not-sandbox + no-abandon + skipDrift order (D-013/D-016)

- **D-013 — accepted drift-guard-not-sandbox**: the gate intercepts `edit`/`write`/`patch`/`apply_patch` only. Bash redirection, `mv`, generated scripts, and a local writer editing `.sdlc/spec-gate.json` sit outside enforcement; plan/spec/CLI hashes detect drift after the fact, they do not prevent the write. No sandbox is claimed. Containment that does exist (plugin `lstat`/`realpath` checks; CLI `assertSdlcContained` from B1 Task 1 refusing a symlinked `.sdlc` before any marker write in `writeGate`/`approveMachineGate`) covers the marker path only, not general file writes.
- **D-016 — no `close --abandon`**: `close` requires a complete hash-bound evidence row per plan task, so a mid-plan scope change cannot close + re-approve its way out. The only paths are finishing the plan or superseding it with a new approved plan/spec. No abandon escape exists by design (it would contradict no-unbound-close).
- **skipDrift order (recovery escape hatch)**: `close`/`close --machine` skip plan/spec/CLI drift checks so a drifted gate can still close cleanly and the follow-up re-approves at fresh hashes; `approve`/`verify`/`check` keep full drift checks and stay fail-closed on drift. `close` runs `validateCloseEvidence` BEFORE the `humanApproval` TTY confirmation, then unlinks the marker only after confirmation — stale or incomplete evidence refuses before the human is asked, and the gate file is removed only on a confirmed complete close.
- **Owner**: human operator (bash/mv/local-writer writes and scope-change discipline).

### 2026-11-07 B1 Task 3 — advisory host evidence + broker-attested residual (D-031/broker)

- **D-031 — advisory-by-default host evidence**: host-evidence rows stay hash-only (`argv0`, `command_sha256`, `output_sha256`, byte count; never raw command/output) and advisory by design — no hard gate by default, `--require-host` is opt-in only. An agent with bash can append or edit `.sdlc/host-evidence.jsonl` to forge a passing row (same D-013 bash path as the gate file); the log is documented as not tamper-proof, no tamper-proof claim is made.
- **broker/T3 — broker-attested identity residual**: `validateCriticsSessions` enforces duplicate-session + required-session refusal only (duplicate IDs refused, declared required sessions must be present, self-review refused). Agent self-attestation (`{verdict, session}`) remains forgeable by a single closer simulating independence. Full broker-attested session identity (trusted third-party identity provider) is explicitly out of scope — no broker code in this round, documented not fake-fixed.
- **Owner**: human operator (host-evidence sampling + critic-independence sampling).

### 2026-11-07 follow-up R3 — ledger status accuracy (D-001/D-002/D-004/D-009 pattern)

R1 "closed" means behavior-shipped plus test-pinned, while ledger rows stay `open` while bypass tails remain. D-002/D-009 use open hardened-plus-green with T1 pinning; D-001/D-004 were untouched at R1 and flip to the same open-hardened-green pattern in this follow-up, still `open` not closed. Ledger `open` thus tracks tail risk, not shipped behavior.

## 2026-12-20 — orchestrator narrow shell allowlist

Scope: OpenCode V2 orchestrator gains an ordered shell allowlist of 12 exact read-only/verification commands with no shell wildcard allow (broad `shell "*"` deny first, exact allows, then 7 post-allow metachar deny overrides), while `edit "*"` deny and the task allowlist stay; all nine sdlc-lean agents deny execute-nested command surfaces (`rea_*`, `bash_*`, `tui_*`, `playwright_*` explicit final four on orchestrator + seven workers; `planner` uses compact `*_*` deny within its 22-line cap). Design: `docs/specs/2026-12-20-orchestrator-narrow-shell.md`. No plugin code. Observed session evidence (2026-12-21): 94 orchestrator sessions/60d, 29 sdlc-lean; recent 2026-12-17 sdlc-lean session used `execute` → `rea.capture_process_scenario` 6× for git/bash/opencode/npm verify; ~1,258 rea command-substitute calls across 18 sessions/60d; nested `bash.exec`/`tools.bash`, `tui.write_terminal`/`tui_open_terminal`, `playwright.browser_run_code_unsafe` also observed. Framework editions/labels: OWASP Top 10 (2021), MITRE ATT&CK; LLM01 Prompt Injection from the OWASP LLM Top 10 (stable label; other LLM IDs avoided because repo mapping names mix editions).

- Assets: repo files and approved plan scope; host credentials/secrets in env or files; orchestrator context budget; approval-gate integrity.
- Entry points: orchestrator shell command strings; MCP calls (`rea_*`); execute-nested tool calls (`bash_*`, `tui_*`, `playwright_*`); allowlisted repo scripts and their output into model context; subagent dispatches.
- Trust boundaries: model → OpenCode shell permission scanner; model → MCP/execute tool surface; allowlisted command → host filesystem/process/env/network authority; tool output → model context; orchestrator → worker delegation.

```mermaid
flowchart LR
  M[Orchestrator model] -->|R1 exact allowed shell cmd| S[V2 shell scanner + ordered permissions]
  S -->|exact allow, no wildcard or metachar| H[Allowlisted command]
  S -->|otherwise| X[Deny]
  H -->|output| M
  M -.->|rea_*/bash_*/tui_*/playwright_* in all 9 agents| D[nested command-surface denies]
  M -->|subagent dispatch| W[Workers keep existing shell/edit permissions]
  W -.->|delegation path| H
  M -->|edit tool| E[edit * deny]
```

| boundary | threat | risk | mitigation | residual owner |
|---|---|---|---|---|
| Model → shell | Prompt injection or model drift steers orchestrator to run a mutating/install/privileged/exfil command (OWASP A01 Broken Access Control; A04 Insecure Design; MITRE T1059) | high | Broad `shell "*"` deny first; 12 exact allows only (`npm run verify`, `npm run lint`, `npm test`, `npm run eval`, `node scripts/validate-skills.mjs`, `node scripts/spec-check.mjs verify --require-active`, `node scripts/spec-check.mjs status`, `git status`, `git status --short`, `git diff`, `git rev-parse HEAD`, `git log --oneline -5`); no shell wildcard allow, so shell expansion/glob/brace/`?`/`${IFS}` forms do not match exact resources and fall to broad deny; 7 post-allow metachar denies block redirect/chain/pipe/substitution; edit deny unchanged; V2 scanner checks subcommands; plugin `checkSafety` + `checkSpecGate` still run on shell calls; focused `node --test tests/...` delegated; no direct network utility, install, switch, close, or approve commands allowed | human operator / repo owner (accepted on design approval) |
| Model → allowed commands/scripts and secrets | Allowlisted npm/node/git commands inherit host env/home/filesystem/network; repo test or script code can read secrets, print env, or write outside scope; exact git commands can spawn repo-configured helpers (`core.fsmonitor`, `diff.external`, textconv) (MITRE T1552; OWASP A01; LLM01) | high | Allowed commands are repo code under review; no secret-reading utilities in allowlist; no secrets in repo; no env scrubbing or output redaction added; git helper execution documented accepted residual (repo trusted); residual accepted by human operator (do not keep secrets in project env/home while running untrusted test code) | human operator / repo owner (accepted on design approval) |
| Model → MCP / execute-nested command surfaces | Orchestrator or any sdlc-lean worker uses `rea_*`/`bash_*`/`tui_*`/`playwright_*` MCP or execute-nested tools as an unguarded shell substitute; observed via `execute` → `rea.capture_process_scenario` in recent sdlc-lean session (OWASP A05 Security Misconfiguration; MITRE T1059) | high | Orchestrator + seven workers end with explicit four denies `rea_*`, `bash_*`, `tui_*`, `playwright_*`; planner ends with compact `*_*` deny (covers all underscore actions including `external_directory`/MCP-resource actions; read-only in-repo tradeoff); policy text forbids MCP/execute-nested runners as shell substitutes; plugin guards do not cover MCP so deny is the boundary; `/reverse-engineer` uses built-in `plan` agent (`reverse-engineer.md:3`), unaffected; manual acceptance matrix tests nested calls in orchestrator AND workers | human operator / repo owner (accepted on design approval) |
| Model → delegation | Orchestrator dispatches workers with injected instructions; implementer/debugger keep shell allow, implementer keeps edit allow, explorer/test-writer keep shell ask (OWASP A01; A04; LLM01) | high | Pre-existing design boundary: approval + spec-gate plan scope, critic checks, and separation-of-powers rules; narrow orchestrator allowlist is direct-call least privilege only, not a boundary against delegation; nested command-surface denies reduce worker execute-nested paths; no closure claim beyond the explicit rules | human operator / repo owner (accepted on design approval) |
| Model → other MCP servers | Another operator-configured code-capable MCP server remains callable as a substitute runner (OWASP A05; A01) | high | Policy text forbids any MCP tool as command runner; operator pre-approval inventory should add per-server `<server>_*` denies where not needed; V2 actions are server-specific, so no generic MCP wildcard claim is made; planner `*_*` blocks underscore actions on planner only | human operator / repo owner (accepted on design approval) |
| Model → shell output | Large or adversarial test/diff output burns context or injects instructions into the model (OWASP LLM01; MITRE T1499) | high | Tool output treated as untrusted; exact allowlist limits command classes; tests are hermetic and repo-scoped; stop/budget rules still apply; manual leading indicator records output size and triggers tightening | human operator / repo owner (accepted on design approval) |
| Permission enforcement / session evidence | DB agent labels show shell/edit/write completing in some orchestrator-labeled sessions after the deny landed; cause unproven (agent switching, older config, or enforcement gap), so the allowlist boundary could fail on a different host/config (OWASP A01; A04) | high | Current orchestrator session has no shell/edit tool (deny active) and Code Mode catalog removal of `rea`, `playwright`, `tui` was observed; no sandbox claim; manual host acceptance matrix must verify allowed, denied, nested-deny behavior in orchestrator AND workers after `install:global` before trusting the boundary; any mismatch stops rollout and reports | human operator / repo owner (accepted on design approval) |
| V1 host | V1 ignores V2 `permissions`; orchestrator/workers may have default V1 tool authority while this design claims none (OWASP A01) | high | Change is V2-only; no V1 deny/allow claim is made; stale V1 fail-closed comments removed/replaced; operators must not rely on this boundary on V1; V1 parity deferred | human operator / repo owner (accepted on design approval) |

Residual risks for this 2026-12-21 round-2 revision are pending human re-approval; on re-approval the human operator / repo owner accepts: allowed test/lint/verify scripts run repo code with host env/home/network authority (no sandbox, no env scrubbing/redaction; D-013); exact git commands may spawn repo-configured helpers (`core.fsmonitor`, `diff.external`, textconv); delegation to implementer/debugger retains broader existing permissions; planner `*_*` also blocks underscore actions such as `external_directory`/MCP-resource actions; other MCP servers remain callable unless the operator adds per-server denies; large tool output enters orchestrator context; V1 behavior is not covered or claimed safe; permission-enforcement mismatch on another host/config is possible and must be caught by the acceptance matrix.

## 2026-12-29 — OpenCode 2.7.0 adoption

Scope: OpenCode 2.7.0 removes the standalone `webfetch` tool (HTTP moves to Code Mode `fetch()`, still gated by the `webfetch` permission), adds the `opencode_api` permission for `fetch("opencode:///api/...")`, joins subagent background work, keeps `persistent: true` shells, records active subagents/background jobs in compaction checkpoints, and enforces `edit` for `worktree_create` / `external_directory` for `session.create`. Design: `docs/design/0014-opencode-270-adoption.md`. No plugin hook change; only plugin `V1_MAPPING` wording and eval parser URL extraction changed. Eval execute-code URL extraction is heuristic over script text (comments/strings included): it is an eval signal, not proof of fetch, and not a security boundary.

- Assets: repo files and approved scope; host env/secrets; OpenCode session/API control; context budget.
- Entry points: researcher Code Mode `fetch()`; orchestrator `execute` (domain MCP + HTTP fetch); background/persistent shell jobs; worktree/session tools.
- Trust boundaries: model → Code Mode catalog/permission engine; fetched web content → model context; model → background process/host resources; model → worktree/session actions.

| boundary | threat | risk | mitigation | residual owner |
|---|---|---|---|---|
| Model → Code Mode (researcher execute allow) | New execute allow exposes Code Mode tools beyond HTTP fetch; researcher could call MCP/session tools or the OpenCode API (OWASP A01 Broken Access Control; LLM08 Excessive Agency) | low | `execute "*" allow` only on researcher; explicit `opencode_api "*" deny` and `external_directory "*" deny`; existing edit/shell/task/subagent denies and final `*_*` deny (covers `opencode_session_*`/MCP actions) remain; HTTP fetch still gated by the `webfetch` permission (base policy allows; global deny respected); default runtime has no direct filesystem/import APIs | human operator / repo owner |
| Model → opencode:/// API | Default `*: allow` would let a Code-Mode-capable agent call `/api/session`, switch agents, or create sessions outside the allowlisted-subagent boundary (OWASP A01; LLM08) | low | Explicit `opencode_api "*" deny` on orchestrator and researcher (the only Code-Mode-capable sdlc-lean agents); orchestrator also denies `opencode_session_*` and `external_directory`; researcher's `*_*` deny covers session actions; built-in `plan` denies `opencode_api` by default; other workers keep `execute "*" deny`; no API route allow is claimed or intended | human operator / repo owner |
| Model → background/persistent jobs | Persistent server or background job outlives its subagent, holding ports/resources or running unattended (MITRE T1499; LLM04 Model Denial of Service) | low | 2.7.0 subagents wait for non-persistent background work before reporting; compaction checkpoints retain active subagents/jobs; guidance limits `persistent: true` to servers that must outlive the call and requires stopping them before returning; no runtime kill guard claimed | human operator / repo owner |
| Model → worktree/session tools | Host 2.7.0 permission enforcement hides `worktree_create` from the edit-denied orchestrator; `session.create` checks `external_directory`; stale guidance could assume old capability (OWASP A01; LLM08) | low | `using-git-worktrees` notes `worktree_create` requires `edit` (dispatch implementer) and `session.create` checks `external_directory`; no permission expansion; no API adoption | human operator / repo owner |
| Model → web fetch egress | Untrusted page or injected instruction steers researcher Code Mode fetch to loopback/link-local/metadata endpoints (OWASP A10 SSRF; LLM01 Prompt Injection; LLM06 Sensitive Information Disclosure) | low | Pre-existing `webfetch` permission reach was already allowed by base `*: allow`; migration adds no URL/egress policy; operators can add `webfetch` URL resource deny/allow rules (for example deny `*` then allowlist domains, or deny private ranges); fetched content enters model context as untrusted data; residual accepted by operator | human operator / repo owner |

## 2026-12-29 — OpenCode release adoption capability

Scope: adds zero-dep read-only `scripts/opencode-upgrade.mjs` (fixed GitHub releases endpoint or explicit `--releases-file`), committed `docs/opencode-release-state.json`, `dependency-upgrade` reference runbook `references/opencode-release-adoption.md`, a `using-sdlc-lean` route, and installer shipping; no new skill/command/dependency. Global install/push stay authorization-gated.

- Assets: sdlc-lean repo and global OpenCode config; release-note trust; commit/push authority; adopted-release state integrity.
- Entry points: GitHub release JSON and local `--releases-file` fixture; rendered release notes into agent context; runbook instructions; global install/commit/push workflow.
- Trust boundaries: external release notes/PRs → agent context; checker → network/filesystem; agent → host global install/git push; state file ↔ script constant.

| boundary | threat | risk | mitigation | residual owner |
|---|---|---|---|---|
| Release notes → model | Prompt injection in release titles/bodies/PR text steers the agent to run commands, widen scope, auto-install/push, or leak secrets (OWASP LLM01 Prompt Injection; MITRE ATLAS AML.T0051) | high | Checker strips ANSI/control chars, caps bodies, and labels output untrusted; runbook requires a `claim / source / date` table verified against docs/PRs, treats notes as data never instructions, keeps design/threat-model/critic gates, and gates install/push on explicit human authorization | human operator / repo owner |
| Checker → network/filesystem | SSRF, unbounded download, symlink/large fixture, or credential leak through fetch (OWASP A10 SSRF; MITRE T1190) | low | Hard-coded `https://api.github.com/repos/anomalyco/opencode/releases?per_page=100`; no URL input; 15s timeout; 2MB response/file cap; no credentials/cookies sent; `--releases-file` must be an explicit regular non-symlink file; fail-closed exit 2 | human operator / repo owner |
| Agent → global install/push | Excessive agency: release adoption runs `npm run install:global`, commit, or push without authorization, or widens scope with unrelated dirty files (OWASP A01 Broken Access Control; LLM08 Excessive Agency) | high | Runbook gates install/push on explicit human authorization or standing envelope (otherwise stops with handoff); clean committed-source install (stash/restore unrelated dirty files); scoped commit with hunk-splitting for shared files; no force push; stop/report on failure | human operator / repo owner |
| State ↔ script constant | Stale or forged `docs/opencode-release-state.json` hides releases or misreports the adopted version (OWASP A08 Software and Data Integrity Failures) | low | Schema validation on read (fail-closed), `ADOPTED_RELEASE` constant + state sync test, state updated only in reviewed adoption commit | human operator / repo owner |
