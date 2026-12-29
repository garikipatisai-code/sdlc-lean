---
name: acquiring-capabilities
description: Use when a task needs a capability, skill, plugin, agent, MCP server, or solution the suite lacks, or when a proven/verified implementation likely exists. Search trusted sources and reuse or install before reimplementing
---

# Acquiring Capabilities

> Core seam: all work consumes the one shared core in `using-sdlc-lean` by pointer; never fork, duplicate, or restate it.

Don't burn tokens rebuilding what already exists and is trusted. When you hit a
capability gap or an unfamiliar domain, **search first, then reuse, then build**.

```mermaid
flowchart TD
    T[Task arrives] --> G{Gap? suite lacks a skill/plugin/solution}
    G -- no --> P[Proceed with existing skills]
    G -- yes --> S[Search trusted sources]
    S --> A{Trusted match?}
    A -- verified --> I[Reuse or install]
    A -- established --> V[Propose plus review, get approval]
    A -- unknown --> X[Inspect only, never auto-install]
    A -- none --> B[Build minimally, note why]
```

## 1. Recognize the gap (do this early, cheaply)

Before implementing anything non-trivial, ask: does a skill/plugin/agent/MCP
server or a well-known solution already cover this? Signals: unfamiliar
framework, auth/payments/parsing/date-time, a whole category your suite has no
skill for.

## 2. Search trusted sources (not random)

Use `websearch` + Code Mode `fetch()` (V2 2.7+; V1: `webfetch`) + `gh` for the fast path — never crawl blindly.
Curated source list and install snippets: `references/trusted-sources.md`.

## Grounded store (Gemini Notebook) — optional, web-first

- Detect the grounded store only via the capability contract — `hasCapability('mcp:gemini-notebook-mcp')` / `getCapability('mcp:gemini-notebook-mcp')` — never hardcode a server-qualified tool name; stat-only detection, fail open.
- Web-first: search the open web (`websearch` + Code Mode `fetch()` + `gh`) first; the notebook is a grounded store for saved sources, not the search engine.
- Call `usage_get` (account-scoped read, no profile switch) before heavy chat/Studio work.
- Auto-create a notebook is allowed only when the user picks/consents; never auto-delete notebooks or sources (explicit confirm required).
- Never change the default profile; use `profile` switch without `make_default` unless the user asks.
- Studio bulk generation requires explicit confirm/approval.

Trust tiers (see the reference for the list):

- **Verified** — official/curated (opencode.ai ecosystem, `anthropics/*`, the
  upstreams this suite already vendors) or already pinned in the project →
  reuse/install directly.
- **Established** — popular (≥1k stars), active (<6mo), permissive license,
  identifiable maintainer, readable source → propose with a 3-line summary and
  get approval before installing.
- **Unknown** — anything else → inspect read-only, surface it to the human,
  never auto-install.

When several eligible options remain, choose with `option-selection`
(research-scaled matrix → pick → record the decision) — do not guess.

## 3. Security review before any install (mandatory)

Third-party code is a trust boundary. Reject if: obfuscated/minified source,
`postinstall`/`preinstall` hooks that fetch-and-exec, unexplained network
calls, hardcoded secrets, or missing license. Prefer vendoring into the
project (reviewable in the diff) and pin exact versions/commits so installs
are reproducible. Never auto-install on behalf of the human without the tier
rule above.

## 4. Reuse proven solutions, don't reinvent

For code/config problems, prefer an authoritative source over ad-hoc: the
project's own patterns, the stdlib, official docs, MDN, framework docs, and
well-known reference repos. Cite the source (`url` or `path:line`) next to
what you copied or adapted, and keep only the minimal part.

## 5. Fallback

Nothing trustworthy found → build the minimum (lean ladder) and add a one-line
note: source searched, why reuse was rejected, and the ceiling/upgrade path.

## Source-level capability audit

For unfamiliar mechanisms worth adapting, audit before extracting:

```mermaid
flowchart LR
  I[Inspect: shallow clone, pin commit, read source+tests, record identity/license] --> R[Reproduce: minimal read-only run; demonstrated behavior vs docs claims]
  R --> E[Extract/Adapt: lean ladder; attribution + obligations]
  E --> V[Verify: acceptance check + danger scan; adopt/adapt/reference/reject]
```

- **Inspect** — shallow read-only clone, pin the commit, read source + tests,
  record identity (canonical URL, commit, date), license, maintenance.
- **Reproduce** — minimal read-only run or import-free check; separate
  demonstrated behavior from docs claims (note divergences).
- **Extract/Adapt** — lean ladder: adapt the pattern first, licensed
  mini-extraction only if needed, new code for the remaining gap; record
  attribution + license obligations.
- **Verify** — executable acceptance check + danger scan (no lifecycle hooks
  run); decide adopt/adapt/reference/reject via `option-selection`.
- Worked example: `docs/research/upstream-audits/` (Inspect AI + RD-Agent
  adapted, MLflow/AI-Scientist-v2 reference-only, AgentLaboratory rejected).
