# Trusted sources for capabilities

Search the fast path first, inspect before trusting. This list is deliberately
small and curated — adding to it requires a maintainer-visible source.

## Verified — official / curated

| Source | What it provides | How to use |
|---|---|---|
| https://opencode.ai/docs/ecosystem | OpenCode plugins, tools, SDKs | Code Mode `fetch()` (V1: `webfetch`); install via `opencode.json` `plugin` |
| https://github.com/anthropics/skills | Official Anthropic skills | `gh skill install anthropics/skills <name>` or copy `skills/<name>/` |
| https://github.com/obra/superpowers | Workflow skills (vendored here) | `gh skill install obra/superpowers` |
| https://github.com/awesome-opencode/awesome-opencode | Curated OpenCode plugins/agents | Code Mode `fetch()` (V1: `webfetch`); follow each entry's repo |
| https://github.com/wshobson/agents | 200+ agents/skills, multi-harness | `gh skill install wshobson/agents <skill>` |
| npm registry, keyword `opencode-plugin` | Published OpenCode plugins | `opencode plugin <pkg> --global` |

## Established — require approval before install

Criteria: ≥1k stars, commit within ~6 months, MIT/Apache-2.0 (or similar),
identifiable maintainer, readable source. Verify with:

```sh
gh repo view <owner>/<repo> --json stargazerCount,licenseInfo,pushedAt,description
```

Only after the human approves: inspect the manifest for lifecycle hooks, pin an
exact version or commit, prefer vendoring the file(s) into the project.

Pre-cleared candidate: `morluto/rea` (REA, npm `rea-agents`) — MIT, ~189k★,
active 2026-10; the engine behind the `reverse-engineering` skill (upstream
documents local-only analysis). Inspect the published manifest, then register
with explicit approval only, pinned:
`npx rea-agents@6.4.0 setup --client opencode --skill=false` (dry-run first).
Verified 2026-10-13: 6.4.0 runs no install-time lifecycle hooks.

Pre-cleared candidate: `gamedev-skills/awesome-gamedev-agent-skills` —
Apache-2.0, ~4.3k★, active 2026-10-24; audited 2026-10-25: vendored subset is Markdown/JSON plus the
upstream Apache `LICENSE`/`NOTICE`; upstream Python helpers were not copied (some
write preview images), and no lifecycle hooks or shell scripts were found in the
vendored subset. Vendored under `web-game-development/references/vendor/` at commit
`184b72be02884f782a0058f2eeae2ce4277453e4`; no executable helpers copied. The
embedded itch CI recipe was hardened to require a hash pin and a step-scoped
secret; treat its remaining install commands as approval-gated.

## Unknown — inspect only, never auto-install

Anything not meeting the above. Read it, summarize risk, hand the decision to
the human.

- `opencode-go/beam-free` (MUSCLE availability pin, 2026-11-30): Unknown trust
  tier, limited-time `$0` promo (`112 reqs/$0`), `geo-block-19`, unproven
  capability flags in bare Console listings. Gate every phase with the
  fail-closed cheap probe (`cost 0/0` + `tool_call` + `caps`), keep secrets
  NEVER on free endpoints, and do not substitute other free models.

## Where things install (OpenCode)

| Artifact | Project | Global |
|---|---|---|
| Skill | `.opencode/skills/<name>/SKILL.md` | `~/.config/opencode/skills/` |
| Agent | `.opencode/agents/<name>.md` | `~/.config/opencode/agents/` |
| Command | `.opencode/commands/<name>.md` | `~/.config/opencode/commands/` |
| Plugin (local) | `.opencode/plugins/<file>.js` | `~/.config/opencode/plugins/` |
| Plugin (npm) | `opencode.json` → `"plugin": ["<pkg>"]` | global `opencode.json` |
| MCP server | `.opencode`/`opencode.json` config | global `opencode.json` |

## Solving code problems (reuse, don't reinvent)

Authoritative, in order: the project's own patterns → language stdlib docs →
official framework docs → MDN (web) → well-known reference repos. Cite the
source next to adapted code.
