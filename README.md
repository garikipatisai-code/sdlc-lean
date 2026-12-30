# sdlc-lean

A generic OpenCode SDLC suite. You describe the work; it infers the pipeline and runs the skills and subagents. No modes, no setup questions.

**New here? See [USAGE.md](USAGE.md) for step-by-step install and workflows.**

## Overview

Router intake:

```mermaid
flowchart LR
    U[You describe work] --> R{Router infers intent}
    R --> F[feature]
    R --> B[bugfix]
    R --> RF[refactor]
    R --> S[security audit]
    R --> RE[reverse engineering]
    R --> RS[research protocol]
    R --> G[web game]
```

Feature flow:

```mermaid
flowchart LR
    F --> T[threat-model if trust boundary] --> D[brainstorming: design HARD GATE] --> P[writing-plans] --> A[approve plan: human /approve or Auto under envelope]
    A --> X[execute with TDD, fail before fix] --> V[review raw Verify output] --> W[verification-before-completion] --> E[evidence JSON] --> C[close gate: human or Auto under envelope]
```

Other flows:

```mermaid
flowchart LR
    B --> BD[systematic-debugging: reproduce, root cause, fix, fail-first proof]
    RF --> RI[impact analysis, then behavior-preserving steps]
    S --> SR[read-only traced-path findings]
    RE --> RR[observe, infer, unknown; never mutate]
    RS --> RP[frozen protocol; null counts as done]
    G --> GM[engine matrix + S-tier evidence] --> GD[brainstorming HARD GATE] --> GP[writing-plans] --> GT[TDD build, greybox first] --> GR[review + perf/a11y gate] --> GV[verify + ship checklist]
```

Scrutiny scales with the task: trivial work is built directly, standard work uses the lean ladder, architectural work runs `brainstorming` first.

Commands that bypass router inference:

- `/preview` — read-only.
- `/release` — drafts only.
- `/sdlc-lean` — reports status.
- `/approve <plan>` — V2 human-only gate activation; TTY fallback is `spec-check approve`.

## Glossary

| Term | Meaning |
|---|---|
| BRAIN | The orchestrator session model. UNPINNED; it inherits your session. |
| MUSCLE | Pinned free link(s) for worker dispatch (`MUSCLE_PIN` / `POOL[0]` in `.opencode/plugins/sdlc-lean.js` and `.opencode/agents/{explorer,implementer,test-writer,debugger,verifier}.md`, cost 0/0; switched via `npm run switch:muscle`). |
| POOL | Static git-tracked single-link vocabulary (`POOL == QUOTA_POOL == FALLBACK_TRIO`). Optional out-of-git runtime pool (`~/.config/opencode/muscle-pool.json`, 1–8 slots) rotates without dirtying git. |

## What's inside

Full skill and agent reference: [USAGE.md](USAGE.md#5-skills--agents-reference).

| Area | Contents |
|---|---|
| Skills (57) | Router, brainstorming, plans, TDD, debugging, verification, reviews, security, research, Project RSI (external repos only), docs, games, 16 thin domain skills. |
| Agents (10) | `orchestrator`, `explorer`, `researcher`, `planner`, `implementer`, `test-writer`, `debugger`, `verifier`, `code-reviewer`, `security-reviewer`. All 9 subagents end with `"*_*"` MCP deny for lean Turn-1 schemas (`orchestrator` keeps `execute` open). |
| Freebuff variant | `.agents/` — 10 AgentDefinition `.ts` (root `base3-free-deepseek-flash` + 9 workers), `types/`, skills; canonical bundle, loadable by Freebuff from repo root. |
| Commands (11) | `/feature`, `/bugfix`, `/security-audit`, `/refactor`, `/reverse-engineer`, `/rsi`, `/game`, `/preview`, `/release`, `/sdlc-lean`, `/determined`. |
| Research helpers | `scripts/research/`: protocol freeze, sha256 cache binding, device locks, clustering, phase ledger, `lit-search.mjs` (arXiv/OpenAlex). |
| R&D helpers | `~/.config/opencode/scripts/`: `metric-gate.mjs` (multi-pillar regression lock), `rsi-gate.mjs` (`npm run rsi`, external-only Project RSI self-guard/dossier/diff/diff-oracle/ratchet), `experiment-ledger.mjs` (`.sdlc/experiments.jsonl`), `code-outline.mjs` (Python/JS/TS/Go/Rust anchors; pair with `ast-grep`/`rg`), `rotate-muscle.mjs` (pool failover), `muscle-manager.mjs` (`npm run muscle`, global daily quota state + Bayesian rating engine), `session-retro.mjs` (`npm run retro`, read-only DB summary), `opencode-upgrade.mjs` (upstream release audit). Runtime gates: live `429` retry-hook failover (escalating daily ladder + immediate `X-RateLimit-Reset`/`retryAfterMs`/`Retry-After` fail-fast), Turn-1 auto-promotion, MUSCLE shell repo-write guard, inline post-edit `ruff`/`node --check` feedback. |
| Spec gate | An approved plan writes `.sdlc/spec-gate.json` with hashes and a `files`/`allow` scope. |
| Host evidence | Hash-only advisory log: `.sdlc/host-evidence.jsonl`. |
| Autonomy | `orchestrator` + `autonomous-loop` + `option-selection`: goal loops until acceptance or budget stop. |
| Status | `/sdlc-lean` — activation proof plus installed inventory. |
| Plugin | Per-session bootstrap, auto-routing, safety guards. Bootstrap <5KB; skill bodies load on demand. |
| Holistic core | `retrieve → verify → merge → prove` lives once in `using-sdlc-lean`; 16 domain skills consume it by pointer. |
| Model routing | BRAIN unpinned; one MUSCLE free link; see [Model routing](#model-routing). |
| Eval | `npm run eval` — dry by default; structural probes plus a coverage map. |

## Install

Project-local — this repo is the source of truth:

```sh
cp -r .opencode /path/to/your-project/
mkdir -p /path/to/your-project/scripts
cp scripts/spec-check.mjs scripts/host-evidence.mjs /path/to/your-project/scripts/
```

The project-local plugin finds `scripts/spec-check.mjs` relative to the project. Without it, the gate stays inactive (fail-open).

Global — available in every project:

```sh
npm run install:global
```

The installer copies skills, agents, commands, plugin, TUI part, and research scripts into `~/.config/opencode/`. It prunes files an earlier install placed that no longer exist. Your own skills and config stay untouched. The manual equivalent is in [USAGE.md](USAGE.md#1-install).

Update: `git pull && npm run install:global`. New machine: `git clone https://github.com/garikipatisai-code/sdlc-lean.git ~/sdlc-lean && cd ~/sdlc-lean && npm run install:global`.

### Freebuff variant — `sdlc-lean/.agents/` canonical bundle

Run `freebuff` from this repo root (the cwd where Freebuff loads `.agents/`) to load `sdlc-lean/.agents/` as the canonical bundle.

> TRUST WARNING: `.agents/*.ts` are eval'd unsandboxed — inspect all `.ts` files before trusting any clone. Trust persists per directory. Prefer the trust-free global home install (copy once to `~/.agents`, reviewed).

Global install commands (run from this repo root):

Preflight — stop if your agent ids or types already exist:
```sh
ls ~/.agents/*.ts ~/.agents/types 2>/dev/null
```

Copy agents + types (explicit file copies — no nested `types/types/`):
```sh
mkdir -p "$HOME/.agents" "$HOME/.agents/types" "$HOME/.agents/skills"
cp .agents/*.ts "$HOME/.agents/"
cp .agents/types/*.ts "$HOME/.agents/types/"
```

Skills — collision-safe loop (NEVER overwrite pre-existing `~/.agents/skills` dirs):
```sh
for d in .agents/skills/*/; do
  n=$(basename "$d")
  if [ -e "$HOME/.agents/skills/$n" ]; then
    echo "SKIP collision: $n"
  else
    cp -R "$d" "$HOME/.agents/skills/$n" || exit 1
  fi
done
```

Validate the installed copy:
```sh
node scripts/validate-freebuff-agents.mjs "$HOME/.agents"
```

Note: `npm run install:global` is OpenCode-only (`~/.config/opencode`) — not for Freebuff.

> Inside this repo, OpenCode loads both global and project plugins. V1 reported a load failure; V2.0.22 loads both (TUI and headless). If it fails, remove `~/.config/opencode/plugins/sdlc-lean.js` — the local plugin covers this directory.

Restart OpenCode after installing. No dependencies. V1 (1.18.x) and V2 (2.0–2.7, verified) both work. Pair with [snip](https://github.com/edouard-claude/snip) for 60–90% shell-output token savings; it is not bundled.

## Verify

```sh
npm run verify                          # skill lint + plugin, budget, and safety tests
node scripts/validate-skills.mjs        # lint only
node --test                             # tests only
node scripts/host-evidence.mjs status   # advisory host-evidence check
npm run eval                            # live harness, DRY by default
npm run switch:muscle -- <account>/<id>#<variant> --variants <v1|v2> --install  # probe, switch static MUSCLE pin (9 files), verify, install
npm run switch:muscle -- --runtime --pool '<s1>,<s2>[,...]' --probe-file <probe.json>  # out-of-git 1–8 slot runtime pool (clean git)
node scripts/switch-muscle.mjs --print-effective                                  # show active pool (runtime or static)
node ~/.config/opencode/scripts/rotate-muscle.mjs --dry-run                       # preview / rotate to next healthy slot
npm run muscle -- status|rate|select|exhaust|clear|set-tier                       # global daily quota state + ratings
npm run rsi -- check-target --root /path/to/external-repo                         # Project RSI gates (never targets sdlc-lean)
npm run retro -- --limit 5                                                        # read-only OpenCode session retrospective
```

The live harness uses a real OpenCode session in a throwaway project and records tokens and cost. It spends nothing without `--run`, and `--max-probes` caps it. It never runs in CI.

```sh
npm run eval                              # print the plan, spend nothing
node eval/run.mjs --run --max-probes 4    # run at most four probes
node eval/run.mjs --run --filter safety   # one group
```

Live results: [`eval/results/`](eval/results/).

## Model routing

- BRAIN is the orchestrator session model. It is UNPINNED and inherits your session; reviewers, planner, researcher synthesis, and brainstorming use it. Paid fallback is the session model only, with explicit spend approval and ask-to-extend. Optional cross-family milestone spot-critic (`spec`/`release` gates only): `~/.config/opencode/critic-override.json` (zero auto-spend; logs debt if unconfigured or same-family).
- Static MUSCLE pin is the single free link (`MUSCLE_PIN` / `POOL[0]` in `.opencode/plugins/sdlc-lean.js` + `.opencode/agents/{explorer,implementer,test-writer,debugger,verifier}.md`; cost 0/0; `POOL == QUOTA_POOL == FALLBACK_TRIO`, pin 2). Switch tracked pin in one command: `npm run switch:muscle -- <account>/<id>#<variant> --variants <v1|v2> --install` (validates spec, runs fail-closed probe gate, rewrites the 9 runtime/agent files atomically, runs `npm run verify`, and refreshes global install).
- **Runtime MUSCLE pool & rotation (recommended, out-of-git):** configure 1–8 pre-probed free slots in `~/.config/opencode/muscle-pool.json` without dirtying git — `npm run switch:muscle -- --runtime --pool '<s1>,<s2>[,...]' --probe-file <probe.json> [--auto-rotate|--no-auto-rotate]` (sets/preserves `auto_rotate_on_429` and optional `tier`/`reset_utc_hour`/`daily_cap`, syncs `~/.config/opencode/agents/*.md`, preserved across `npm run install:global`; optional `--probe-cache <path>` with 24h TTL). Global quota state (`~/.local/state/sdlc-lean/muscle-state.json`, `0o600`) tracks daily escalating `429` cooldowns (`5m → 30m → next UTC reset`, or immediate fail-fast on `X-RateLimit-Reset` / `retryAfterMs` / `Retry-After` `>= 30m`, clamped ≤24h), empirical scores, and Turn-1 root auto-promotion. Manage with `npm run muscle -- status|rate|select|exhaust|clear|set-tier` or rotate with `node ~/.config/opencode/scripts/rotate-muscle.mjs` (`--dry-run`, `--root <repo>`, `--json`). *(Inside this repo, repo-local `.opencode/agents/*.md` shadows the global pool so git stays clean; external repos use the rotating global pool.)*
- Context nudges stay KV-cache-safe (byte-identical static wording across growing turns and repeated resumes) using OpenCode `2.6.7+` token lookup. For `colab-mcp`, pin Python `3.13` (`uvx --python 3.13 ...`) if Python `3.14` wheel builds fail.
- When all free slots cool down → stop and escalate to BRAIN. Never discover at dispatch, substitute an unprobed model, or auto-spend.
- The critic gate is mandatory on BRAIN: every implementer and test-writer output faces `code-reviewer` and `security-reviewer` before any completion claim (max 3 critic-fix rounds; Round 2+ checks prior findings + regressions only).
- Secrets NEVER go to any free endpoint. Non-secret code may use any endpoint, including non-ZDR training endpoints.

Full rules, probe JSON format, cooldown circuit, admission caps, escalation ladder, and R&D helper commands: [USAGE.md](USAGE.md#model-routing).

## Spec gate

An approved plan writes `.sdlc/spec-gate.json`. It binds spec, plan, and CLI SHA-256 hashes plus a `files`/`allow` scope.

- Out-of-scope `edit`, `write`, `patch`, and `apply_patch` calls stop until `close` and re-approval.
- On V2, the TUI palette command `sdlc.approve` is primary. It shows the scope and plan hash, then writes the marker with `approved_via: tui-popup`.
- Typed `/approve` and the `spec-check approve` TTY fallback remain. Headless and SSH use the CLI; V1 loads no TUI part.
- `close` requires `docs/plans/<slug>-evidence.json` with one exit-0 row per task.
- Auto tier may machine-close under a once-authorized standing envelope. It enforces envelope, grader, and critic immutability, plus exact `--check` binding.
- Bare `close` skips drift checks. Approval and verification keep full drift enforcement.
- Bash writes remain a documented residual risk, not a sandbox. The `tui-popup` label is bash-forgeable; trust the close evidence, not the label.
- The installer refuses symlinked destinations. Fail-open applies when no marker exists; the plugin must come from a trusted install.

Full command list: [USAGE.md](USAGE.md#spec-gate-commands).

## Safety

Trust-boundary validation, data-loss handling, security, accessibility, and one runnable check for non-trivial logic are never cut by the lean ladder. The plugin blocks known-destructive shell commands and refuses to open `.env` or private keys at every level. No `#nosafety` bypass exists; the token is removed, so the agent cannot self-authorize.

## Output contract

All responses and generated docs follow `communicating-concisely`: about 120 words, answer-first, diagrams and tables over prose walls. Plans and designs are a diagram plus a table, not an essay. Long prose also applies `simplified-technical-english` (ASD-STE100-informed rules 1–20), never claimed as certified.

## Debt ledger

Record deliberate shortcuts in `docs/debt-ledger.md` (format in `lean-review`). `refactor` and `lean-review` read and write it, so side improvements never grow unrelated diffs.

## Reuse before rebuild

On a capability gap, `acquiring-capabilities` searches curated sources and reuses or installs code instead of reimplementing it. Trust tiers: verified installs directly, established needs review and approval, unknown is inspect-only. Third-party code is a trust boundary: no obfuscated source, no rogue hooks, pinned versions. Source-level audits inspect → reproduce → adapt → verify; evidence sits in `docs/research/upstream-audits/`. Sources: [trusted-sources.md](.opencode/skills/acquiring-capabilities/references/trusted-sources.md).

## Research

`deep-research` handles questions needing external evidence. It runs parallel searches and returns cited `claim | source | date | confidence` rows with per-claim entailment. Budgets stay hard: one wide round, one gap round, three to five searches per worker. It cites only fetched pages and reports "insufficient data" rather than inventing sources.

## Experiments

Experiments you run (hypothesis, splits, seeds, scores) use `research-protocol`, not `deep-research`. Freeze the protocol to sha256, hold a device-scoped lock, then prove completion with an evidence bundle. Record amendments: repair always, correction after results, protocol changes blocked after final results. Null or negative results count as completed research. Stale locks fail closed. Statistical analysis stays project-local; `scripts/research/` provides deterministic clustering and a checklist.

## Parallel work

`dispatching-parallel-agents` fans independent work out in one message, then merges it by schema validation, key dedupe, dependency order, and stated conflict rules. Partial failures are handled explicitly. One review covers the merged result.

## Web games

`web-game-development` (or `/game`) picks a web-first engine, keeps the simulation deterministic on a fixed step, and budgets frame time and assets before art. Authoritative netcode comes only when the design needs it. Ship gates cover playtest, accessibility, and portals.

## Credits

Built on MIT-licensed patterns from [obra/superpowers](https://github.com/obra/superpowers) (workflow, plugin skeleton), [DietrichGebert/ponytail](https://github.com/DietrichGebert/ponytail) (lean ladder), plus ideas from wshobson/agents, ClaudeTools/marketplace, osmontero/opencode-skills, opencode-snip, and awesome-opencode. Research patterns adapted, with no code copied, from [UKGovernmentBEIS/inspect_ai](https://github.com/UKGovernmentBEIS/inspect_ai) (MIT) and [microsoft/RD-Agent](https://github.com/microsoft/RD-Agent) (MIT). The vendored game corpus under `.opencode/skills/web-game-development/references/vendor/` is Apache-2.0, © Abhishek Barali and awesome-gamedev-agent-skills contributors (see `NOTICE`). See [LICENSE](LICENSE).
