# 0009 — Phase C: Frontier R&D Depth & Prompt Compression

Status: **design ready** (ready for build on Helium XHigh)  
Date: 2026-12-24  
Parent roadmap: [0006-frontier-rd-roadmap.md](0006-frontier-rd-roadmap.md)  
Estimated scope: 1 new research script (`scripts/research/lit-search.mjs`), updates to `deep-research/references/retrieval-quality.md`, `sdlc-lean.js` (capability detect + cross-family critic helper), `orchestrator.md` (compression), 2 new test files, 1 new size-ceiling test assertion.

## Goal

Raise **frontier R&D accuracy** when using a low-cost BRAIN (`deepseek-v4.1-flash`) on unknown-to-the-world tech, without adding prompt bloat or running expensive models in the inner loop:
1. **C1 (`scripts/research/lit-search.mjs` + `webfetch` arXiv/OpenAlex templates + `mcp:context7` detect)** — ground novel-domain claims in primary papers & live docs instead of shallow web snippets.
2. **C2 (Cross-family milestone spot-critic)** — break same-family correlated failure (the #1 residual risk in `docs/threat-model.md`) at **exactly 2 gates**: spec/architecture and pre-release red-team, never per edit.
3. **C3 (`orchestrator.md` de-bloat + skill tier map)** — compress `orchestrator.md` from **25,332 bytes → `<= 16,384` bytes** (`>= 35%` reduction) while preserving **100%** of test-pinned strings and `switch-muscle.mjs` regex anchors, improving instruction-following on low-cost BRAIN models.

## Non-goals

- Do **NOT** grant `shell` permissions to `researcher.md` (keep `shell: deny` untouched — see C1 design choice).
- Do **NOT** add an 11th agent file for the cross-family critic (reuse `code-reviewer`/`security-reviewer` with explicit milestone-gate checklist + helper).
- Do **NOT** delete or rename any of the 56 skills (`tests/opencode/test-skill-contracts.mjs` asserts `skillNames.length === 56`).
- Do **NOT** add bytes to `getBootstrapContent()`.
- Do **NOT** auto-spend on a cross-family critic when unconfigured or missing `approved_spend_cap_usd`.

---

## C1. Primary-Literature Search Helper (`scripts/research/lit-search.mjs`)

### Design Choice: Preserving `researcher.md` Least Privilege
`researcher.md` currently has `shell: deny`, `edit: deny`, `execute: deny`. Two options exist:
- **Option A (Selected):** Keep `researcher.md` strictly `shell: deny`. Provide:
  1. Direct `webfetch` query-URL templates for `export.arxiv.org` and `api.openalex.org` inside `.opencode/skills/deep-research/references/retrieval-quality.md` (usable directly by `researcher` with zero permission expansion).
  2. Standalone zero-dep CLI `scripts/research/lit-search.mjs` (automatically installed globally because `scripts/install-global.mjs` `SOURCES` already copies all of `scripts/research/`!), runnable by `verifier` or humans/scripts.
- **Option B (Rejected):** Granting `researcher.md` narrow shell allowlist for `lit-search.mjs` widens a web-content-reading agent's attack surface and breaks `test-agent-permissions.mjs` expectations.

### Security & Containment (`scripts/research/lit-search.mjs`)
- Zero external dependencies (Node 20+ native `fetch`, injectable `fetchFn` for hermetic tests).
- **Strict origin/path allowlist (refuse redirects to other hosts):**
  - `https://export.arxiv.org/api/query`
  - `https://api.openalex.org/works`
- Request timeout: **10,000 ms** (`AbortSignal.timeout(10000)`).
- Response byte cap: **524,288 bytes (512 KB)** per response (stream/length guard; abort if exceeded).
- Zero API keys required.
- Untrusted-content sanitization: strip XML/HTML tags, control chars (`[\x00-\x1F\x7F]+`), and collapse whitespace; cap abstract excerpt at **280 chars**; canonical-URL dedupe (lowercase host, strip tracking params & trailing slash, normalize `http://arxiv.org` → `https://arxiv.org`).
- No execution, no filesystem writes unless explicit `--out` (skip `--out` in v1 — stdout only!).

### CLI Contract & Output
```text
node scripts/research/lit-search.mjs --query "<q>" [--source arxiv|openalex|both] [--limit 8] [--since YYYY-MM-DD] [--json]
```
Output schema (aligned with `researcher.md` tabular findings):
- Markdown table: `title | authors | year | primary_url | doi_or_arxiv_id | venue | cited_by | abstract_excerpt`
- `--json`: `{ query, source, count, results: [{ title, authors, year, primary_url, doi_or_arxiv_id, venue, cited_by, abstract_excerpt, origin }] }`
- Exits `0` on success (even 0 results), `2` on bad args / disallowed source, `1` on network/timeout/parse failure (with clear error to stderr; never silent empty success on network error).

### Capability Detection (`.opencode/plugins/sdlc-lean.js`)
In `autoDetectCapabilities()`, check OpenCode MCP config for `context7` (stat-only JSON check, fail-open, zero spawns) and register `mcp:context7` when configured for live library/framework docs.

---

## C2. Cross-Family Milestone Spot-Critic (Anti-Correlated-Failure Gate)

### Scope (Strictly 2 Gates — Never Inner Edit Loop)
1. **Spec / Architecture Gate** — before a major experimental workstream begins (mathematical assumptions, train/test leakage, baseline selection, falsification criteria).
2. **Pre-Release Black-Box Red-Team Gate** — before tagging or shipping (end-to-end invariants, blind spots missed by same-family static critics).

No new agent file is added — run via `code-reviewer` / `security-reviewer` on the configured cross-family model when approved, OR log a debt row when skipped/same-family.

### Out-of-Git Config (`~/.config/opencode/critic-override.json`)
Optional, `XDG_CONFIG_HOME` honored (reject relative), `mode: 0o600`, max **4 KB**, `O_NOFOLLOW`:
```json
{
  "schema": "sdlc-lean/critic-override@1",
  "model": "google/gemini-2.5-pro",
  "family": "gemini",
  "approved_spend_cap_usd": 1.0,
  "gates": ["spec", "release"]
}
```
Validation:
- `approved_spend_cap_usd` must be a finite number `> 0` (else treated as unconfigured — **never auto-spend**).
- `gates` must be a non-empty subset of `['spec', 'release']`.
- `model` must pass `!isSecretLike(model)`.
- Missing/invalid/symlinked file → fail-open (`null`).

### Plugin Exports (`.opencode/plugins/sdlc-lean.js`)
1. `detectModelFamily(modelId)`: deterministic lowercase substring classifier returning one of:
   `'deepseek' | 'claude' | 'gemini' | 'gpt' | 'qwen' | 'glm' | 'llama' | 'other'`
   (e.g., `opencode-go/deepseek-v4.1-flash#max` → `'deepseek'`, `anthropic/claude-sonnet-4` → `'claude'`, `openai/o3` or `gpt-*` → `'gpt'`, `google/gemini-*` → `'gemini'`, `qwen/*` → `'qwen'`, `z-ai/glm-*` → `'glm'`, `meta/llama-*` → `'llama'`).
2. `loadCriticOverride(env = process.env)` → validated config or `null` (fail-open).
3. `checkCrossFamilyCritic(brainModelId, criticConfig, gate = 'spec')`:
   - If `!criticConfig` or `!criticConfig.gates.includes(gate)` or `!(criticConfig.approved_spend_cap_usd > 0)` → `{ status: 'unconfigured-skip', brainFamily, criticFamily: null, model: null, debtNote: 'Cross-family critic unconfigured; same-family residual accepted.' }`.
   - Compare `brainFamily = detectModelFamily(brainModelId)` vs `criticFamily = criticConfig.family || detectModelFamily(criticConfig.model)`.
   - If `brainFamily === criticFamily` (or both `'other'`) → `{ status: 'same-family-warning', brainFamily, criticFamily, model: criticConfig.model, debtNote: '...' }`.
   - Otherwise → `{ status: 'ok', brainFamily, criticFamily, model: criticConfig.model, spendCapUsd: criticConfig.approved_spend_cap_usd }`.

---

## C3. `orchestrator.md` Prompt De-Bloat (25,332 B → `<= 16,384` B)

### Why
`.opencode/agents/orchestrator.md` is currently **25,332 bytes / 441 lines**. It repeats the same phrases (`single free link`, `secrets never to any free endpoint`, `explicit spend approval + ask-to-extend`, `never auto-paid`, `allowlist admission is exact-ID/stem only`) 5–6× across `## Model routing`, `## Model routing table`, `## Delegation Quality checklist`, and `## Escalation ladder`. Compressing redundant prose by **`>= 35%`** frees attention on low-cost BRAIN models (`deepseek-v4.1-flash`) on every turn.

### EXACT Test-Pinned String Preservation Inventory (Do NOT Break Any!)

Every regex/substring below is actively checked by repo scripts or tests. Preserve verbatim during compression:

#### 1. `scripts/switch-muscle.mjs` `rewriteOrchestrator` (ALL 10 regex anchors & exact match counts)
1. Count **1**: `exactly one free link: \`<bareId>\``
2. Count **1**: `the only eligible free model is \`<bareId>\``
3. Count **1**: `MUSCLE workers pin\n\`model: <pin>\``
4. Count **1**: `MUSCLE pin only (\`<pin>\`)` (or `(\`<pin>\`, variant-less)`)
5. Count **1**: `Model: \`<pin>\` (variants\n  \`<variants>\`; cost 0/0).` (or `(variant-less;\n  cost 0/0).`)
6. Count **5** (4 before Phase A, **5** after adding `verifier`!): `| <role> | MUSCLE | \`<pin>\` (single free link` for `explorer (maps)`, `implementer`, `test-writer`, `debugger`, `verifier`.
7. Count **1**: `MUSCLE is already pinned at \`#<variant>\`, so hardship escalates the TASK to BRAIN instead of the effort knob.` (or bare variant equivalent).
8. Count **1**: `- **MUSCLE** — \`<variant>\` reasoning effort: \`<pin>\` (model variants \`<variants>\`).` (or bare equivalent).
9. Count **1**: `MUSCLE pins \`<pin>\` explicitly` (plus optional ` (variant-less)`).
10. Count **1**: `- MUSCLE dispatches go to \`<pin>\` —`

#### 2. `tests/opencode/test-model-routing.mjs`
- Frontmatter has NO `model:` key.
- Heading `## Model routing table`, rows for all BRAIN roles (`orchestrator (self)`, `researcher (synthesis)`, `planner`, `brainstorming facilitation`, `code-reviewer`, `security-reviewer`) and MUSCLE roles (`explorer (maps)`, `implementer`, `test-writer`, `debugger`, + `verifier` after Phase A).
- `**BRAIN** — orchestrator session model (UNPINNED` and `never free pool`.
- `**MUSCLE** — single pinned free link`, `All free exhausted → orchestrator's own model`, `cap + ask-to-extend`, `BRAIN fallback only;...cap + ask-to-extend`.
- Every MUSCLE row contains `<MUSCLE_PIN>` and `BRAIN (orchestrator's own model)`.
- Every BRAIN row contains `orchestrator session model` and no banned free IDs.
- Under `## Delegation Quality checklist`: `Pre-dispatch verify: check role→tier table before every dispatch; mismatch → stop + correct model, record ledger row (model+account).`

#### 3. `tests/opencode/test-tiered-reasoning.mjs`
- `## Reasoning-effort defaults (per tier)`
- `never max by default (429 risk)` / `Never max-by-default` / `to avoid 429/provider backoff`
- `**BRAIN** — \`high\` reasoning effort (orchestrator session model)`
- `Every worker dispatch records the chosen reasoning effort + thinking setting → ledger row: model + account + effort (+ thinking).`
- `Hardship or rework → reasoning effort +1 level, capped at max for that tier.`
- `BRAIN judge/reviewer pass stays \`high\` — never stepped down to save cost.`

#### 4. `tests/opencode/test-brain-judge-guarantees.mjs`
- `### Critic gate (mandatory, no exception)`
- `Every implementer/test-writer output → code-reviewer + security-reviewer pass on the orchestrator's model BEFORE any completion claim or close — no minor/docs exception.`
- `Reviewers run NO commands – evidence comes from implementer/test-writer only.`
- `Unwired seams are debt, not enforced: D-015 (\`checkReviewerBash\` read-only test allowlist) and D-019 (\`checkImplementerBash\`); no wiring promise. Reviewers are read-only: no bash, no fixes.`
- `Reviewers = BRAIN tier = whatever model the orchestrator session runs (never hardcode a provider model).`
- `Skipped gates are debt: record in ledger + retro-sweep before close.`
- `### Stop conditions` + exact bullets:
  - `- 2 no-progress loops → strategy change.`
  - `- Failure/uncertain outcome → stop + reconcile evidence; retry only under explicit, narrowly scoped approval.`
  - `- At cap → block + ask for an extension; never auto-extend and never auto-spend.`
  - `- Secrets never to any free endpoint.`
- `### Escalation ladder (hardship → brain pitches in)` + exact bullets:
  - `- Hardship trigger: free worker reports \`requires_clarification\`, rework>1, low confidence, or 2 no-progress loops.`
  - `- Response: orchestrator re-dispatches the SAME task on its own model (BRAIN, cap-counted, secrets never free) instead of downgrading quality.`
  - `- If the BRAIN attempt is also stuck: stop + reconcile evidence + explicit human approval.`
  - `- Never silently accept degraded output to save cost.`
- `Rule: ambiguous/complex synthesis defaults BRAIN; well-scoped execution defaults MUSCLE in the order above with file:line anchors + verbatim cmds + 3-5 steps + hashes. At cap: block, ask for extension, escalate — never auto-extend and never auto-spend. Secrets never to any free endpoint.`
- `- Ambiguous scope → researcher/explorer fan-out first; never guess.`
- `- Rework>1 → split the task, enrich the brief, and consider BRAIN (orchestrator's own model) for the reviewer pass.`
- `- Same-model ceiling: delegation does not add intelligence. Orchestrator and workers run on the same underlying model family, so quality comes from brief quality, scope discipline, and verification — never from an extra hop.`
- `- Free-worker limits: thin context. Every dispatch needs file:line anchors, verbatim commands, 3-5 steps max, expected exit codes, and prior hashes where relevant. Direct-free dispatches only for trivial docs (≤5 steps, no secrets).`

#### 5. `tests/opencode/test-large-file-stall.mjs`
- `1 target file` (or `1-file`), `verbatim`+`anchor`, `400 LOC`, `Zero-Edit`, `0 edits`.

#### 6. `tests/opencode/test-agent-permissions.mjs`
- Frontmatter permissions (exact `edit`, `shell` 19+7, `task`, `subagent`, trailing 4 denies).
- `UNPINNED` marker present in body.
- `## Terminal command policy` with tokens `MCP`, `delegation`, `spec-check close`, `switch:muscle`, `read/glob/grep`, `node --test tests/`, `Never spawn \`general\``, and all 19 exact allowed commands (never `node --test tests/*`).
- `Resume cap: max 2`, `Convergence cap (max 3 critic-fix rounds`, `Round 2+:`.

### Safe Regions to Compress
1. `## Model routing` prose paragraphs (lines ~185–240): collapse duplicate allowlist/fallback/denylist sentences so each rule is stated **once** while keeping the 5 `switch-muscle.mjs` anchor clauses intact.
2. `## Index`: remove redundant anchor links (saves ~700 bytes, zero model value).
3. `## Rules of engagement` & `## C2`: tighten verbose phrasing to crisp bullets (keep meaning 100% intact).
4. `## Delegation Quality checklist`: merge duplicate `file:line / verbatim cmds / 3-5 steps / hashes` repetitions into the one checklist block.
5. Note: add `test('orchestrator.md stays <= 16384 bytes', ...)` in `tests/opencode/test-model-routing.mjs` to lock in the de-bloat win.

---

## Skill Catalog Hygiene (Reference Map Only — Keep All 56 Skills)

Since `tests/opencode/test-skill-contracts.mjs` pins **56** top-level skills and only ~12–13 load in normal engineering + R&D work, categorize them here without deleting anything:

- **Tier-1 Core (12 skills — used across almost all repos):**
  `using-sdlc-lean`, `autonomous-loop`, `brainstorming`, `writing-plans`, `test-driven-development`, `systematic-debugging`, `requesting-code-review`, `reviewing-security`, `verification-before-completion`, `communicating-concisely`, `option-selection`, `lean-review`.
- **Tier-2 R&D & Engineering On-Demand (14 skills):**
  `deep-research`, `research-protocol`, `acquiring-capabilities`, `exploring-codebase`, `dispatching-parallel-agents`, `subagent-driven-development`, `executing-plans`, `managing-tasks`, `investigating-performance`, `threat-model`, `adr`, `incident-postmortem`, `dependency-upgrade`, `evolving-schemas`.
- **Tier-3 Specialized Domain Packs (30 skills — load only when domain matches):**
  `a11y-deep`, `autonomy-dial`, `cicd`, `colab-lifecycle`, `compliance`, `data-eng`, `db`, `diagnosing-sdlc`, `docx`, `finishing-a-development-branch`, `frontend-design`, `iac`, `intent-preview`, `k8s`, `mcp-builder`, `mlops`, `mobile`, `observability`, `pdf`, `pptx`, `receiving-code-review`, `reverse-engineering`, `simplified-technical-english`, `ui-review`, `using-git-worktrees`, `web-game-development`, `webapp-testing`, `writing-release-notes`, `writing-skills`, `xlsx`.

*(Opt-in future pruning: if you ever want to trim unused Tier-3 packs, remove the dirs + matching entries in `eval/coverage.mjs` + update the `56` count in `tests/opencode/test-skill-contracts.mjs` and `.opencode/commands/sdlc-lean.md` in a single dedicated PR.)*

---

## Security & Threat Boundaries

| Boundary | Threat | Mitigation |
|---|---|---|
| `lit-search.mjs` → network | SSRF / redirect hijack / oversized response | Hard allowlist (`export.arxiv.org`, `api.openalex.org`), `redirect: 'error'`, 10s timeout, 512 KB cap |
| arXiv / OpenAlex output → BRAIN | Prompt injection in paper abstracts | Strip HTML/XML/control chars, 280-char abstract cap, structured table only |
| `critic-override.json` → spend | Silent auto-spend on expensive model | `approved_spend_cap_usd > 0` required; missing/invalid → `unconfigured-skip` (never spend) |
| `orchestrator.md` compression | Accidental deletion of safety/routing invariant | Full pinned-string inventory above + `npm run verify` + `test-switch-muscle.mjs` round-trip |

## New Tests Required

- `tests/scripts/research/test-lit-search.mjs`: hermetic `fetchFn` tests for arXiv Atom XML parsing, OpenAlex JSON parsing, canonical-URL dedupe, HTML/control-char stripping, abstract cap, disallowed source exit 2, >512 KB response error, timeout error, `--json` output.
- `tests/opencode/test-cross-family-critic.mjs`: `detectModelFamily` across all 8 families, `loadCriticOverride` validation/fail-open/symlink/zero-cap, `checkCrossFamilyCritic` returning `ok` vs `same-family-warning` vs `unconfigured-skip`.
- Size assertion in `tests/opencode/test-model-routing.mjs`: `Buffer.byteLength(doc) <= 16384`.

## Acceptance Criteria & Verification

- [ ] `lit-search.mjs` ships under `scripts/research/` (auto-installed by `install-global.mjs`), passes hermetic tests with zero live network calls.
- [ ] `researcher.md` retains `shell: deny`; `deep-research/references/retrieval-quality.md` documents arXiv/OpenAlex `webfetch` URL templates.
- [ ] `checkCrossFamilyCritic` + `loadCriticOverride` + `detectModelFamily` implemented and tested, zero auto-spend.
- [ ] `orchestrator.md` is `<= 16,384` bytes (down from `25,332`) AND passes 100% of `test-model-routing`, `test-tiered-reasoning`, `test-brain-judge-guarantees`, `test-large-file-stall`, `test-agent-permissions`, and `test-switch-muscle` round-trip tests.
- [ ] All 56 skill dirs remain intact (`npm run verify` 100% green, `npm run eval` 44 probes exit `0`, bootstrap `<= 5,116` bytes).
- [ ] Committed cleanly and `npm run install:global` reports `dirty: false`.
