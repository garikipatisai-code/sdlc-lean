# AGENTS.md — sdlc-lean repo conventions

This repo ships an OpenCode SDLC suite. It is also the fallback ruleset:
keep this file short — it loads as context.

## Structure

- `.opencode/skills/<name>/SKILL.md` — one skill per dir, `name` == dir, `Use when...` descriptions only.
- `.opencode/agents/*.md` — agents (`mode: subagent` workers; `orchestrator` is the `mode: primary` autonomous runner); BRAIN agents inherit the session model, while MUSCLE workers (`explorer`, `implementer`, `test-writer`) pin `MUSCLE_PIN` (managed by `npm run switch:muscle`).
- `.opencode/commands/*.md` — slash commands, `$ARGUMENTS` for input.
- `.opencode/plugins/sdlc-lean.js` — zero-dep plugin. Keep it dependency-free.
- `scripts/validate-skills.mjs` — static lint, must pass on every skill change.
- `scripts/switch-muscle.mjs` — atomic single-command MUSCLE pin switcher (`npm run switch:muscle`), fail-closed probe + `npm run verify`.
- `scripts/spec-check.mjs` — spec-gate contract/CLI (`.sdlc/spec-gate.json`); ships with the global install.
- `scripts/install-global.mjs` — global install/update (`npm run install:global`); manifest-pruned, never touches user files.
- `tests/opencode/*.mjs` — `node --test`, must pass on every plugin change.
- `tests/scripts/*.mjs` — installer tests, same gate.
- `tests/eval/*.mjs` — unit tests for the eval harness (pure functions).
- `eval/run.mjs` — opt-in live harness; dry by default (`--run` to spend),
  never invoked by `npm run verify` or CI.

## Rules for edits

- New skill? Follow `writing-skills`: minimal, pressure-test the trigger, run the lint.
- Plugin changes must stay V1+V2 compatible and fail open (never break activation).
- Safety guards only grow by exact-known destructive patterns; benign must pass (add a test).
- Spec gate: an approved plan writes `.sdlc/spec-gate.json`. File edits outside the plan's `files`/`allow` scope are blocked, and the plan/spec are immutable while active. `close` + re-approve to change scope — never bypass a block with bash.
- Bootstrap budget: <5KB — router bootstrap only (getBootstrapContent, enforced by test). Skill bodies are on-demand, never injected, may exceed 5KB individually.
- All human-facing output follows `communicating-concisely`: 30s budget, visuals (mermaid/tables) over prose walls.
- Trusted-source list lives in `.opencode/skills/acquiring-capabilities/references/trusted-sources.md`; grow it deliberately, never auto-install unknown code.
