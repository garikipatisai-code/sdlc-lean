# AGENTS.md — sdlc-lean repo conventions

OpenCode SDLC suite. Source of truth: `.opencode/` + `scripts/`. Keep this file short (loaded as context).

## Structure

- `.opencode/skills/<name>/SKILL.md` — one skill/dir, `name`==dir, `Use when...` descriptions only.
- `.opencode/agents/*.md` — 10 subagent/primary definitions; `orchestrator` is `mode: primary` (`execute` open). All 9 subagents end with `"*_*"` MCP deny (schema debloat). BRAIN inherits session model; MUSCLE (`explorer`,`implementer`,`test-writer`,`debugger`,`verifier`) pins `MUSCLE_PIN` (or out-of-git `~/.config/opencode/muscle-pool.json` via `npm run switch:muscle -- --runtime --pool ... [--auto-rotate|--no-auto-rotate]`; `auto_rotate_on_429` preserved on rotate/install). Fast gates: `ruff`+`pyright` (Python), `node --check` (JS/MJS), `ast-grep`/`rg` (never bare `sg`). Context nudges are KV-cache-safe (static wording). `colab-mcp`: pin Python `3.13`.
- `.opencode/commands/*.md` — slash commands, `$ARGUMENTS`.
- `.opencode/plugins/sdlc-lean.js` — zero-dep, V1+V2 compat, fail-open. Never add deps.
- `scripts/validate-skills.mjs` (skill lint); `scripts/switch-muscle.mjs` + `scripts/rotate-muscle.mjs` + `scripts/muscle-manager.mjs` (`npm run muscle -- status|rate|select|exhaust|clear|set-tier`, global `~/.local/state/sdlc-lean/muscle-state.json` `0o600`, escalating daily `429` ladder `5m→30m→next UTC reset`, Turn-1 auto-promotion); `scripts/metric-gate.mjs`, `scripts/rsi-gate.mjs` (`npm run rsi`, `project-rsi`/`/rsi`, external repos only — hard exit `2` on `sdlc-lean`/config/state), `scripts/experiment-ledger.mjs`, `scripts/code-outline.mjs`, `scripts/session-retro.mjs` (`npm run retro`), `scripts/research/lit-search.mjs`; `scripts/spec-check.mjs` (`.sdlc/spec-gate.json`); `scripts/install-global.mjs` (`npm run install:global`, manifest-pruned, preserves runtime `muscle-pool.json` pin).
- `tests/opencode/*.mjs`, `tests/scripts/*.mjs` (`node --test`); `tests/eval/*.mjs` (pure). `eval/run.mjs` dry by default (`--run` to spend), never in verify/CI.
- `.agents/` Freebuff variant (10 `.ts` + `types/` + skills) — canonical bundle, validator `scripts/validate-freebuff-agents.mjs`. Trust warning: `.agents/*.ts` eval'd unsandboxed; inspect all `.ts` before trusting any clone.

## Commands

- `npm run verify` — `npm run lint && npm run test` (CI gate, `.github/workflows/ci.yml`, Node 20/22/24).
- `node scripts/validate-skills.mjs` — lint only. `node --test` — tests only.
- `npm run eval` — dry plan (no spend). `node eval/run.mjs --run --max-probes 4` — live, capped.
- `node scripts/perf-gate.mjs --log games/starter/frame-log.json --budget-ms 16.67` — perf gate.

## Rules

- New skill: follow `writing-skills`, minimal trigger, pressure-test, run lint. Trusted sources: `.opencode/skills/acquiring-capabilities/references/trusted-sources.md` (grow deliberately, never auto-install unknown code).
- Plugin: zero-dep, V1+V2 compat, fail-open. Bootstrap <5KB (`getBootstrapContent`, test-enforced); skill bodies on-demand. Safety guards grow only by exact-known destructive patterns + benign test. No `#nosafety` bypass; never open `.env`/private keys.
- Spec gate: approved plan writes `.sdlc/spec-gate.json` (hashes + `files`/`allow` scope). Out-of-scope edit/write/patch blocked until `close` + re-approve; plan/spec immutable while active. Never bypass with bash redirection. `node scripts/spec-check.mjs status|verify|check <path>|close`; `/approve docs/plans/<slug>.md`.
- Human output: `communicating-concisely` (30s/~120 words, visuals over prose).
- Inside repo OpenCode loads global+local plugins; if "failed to load plugin sdlc-lean" remove `~/.config/opencode/plugins/sdlc-lean.js` (local covers this dir).
