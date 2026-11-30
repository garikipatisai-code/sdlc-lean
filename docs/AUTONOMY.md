# AUTONOMY — standing rule: envelope-first, zero approvals inside

Default loop (zero keystrokes inside the envelope): goal → draft narrow
envelope → one chat yes (goal assignment IS the authorization) → commit
envelope + auth ledger line → machine-approve opens the gate → loop alone
(implement, named check, critics, evidence) → machine-close (check green +
audit row + reversal SHA). Repeat while the envelope covers the plan and
stays unchanged.

Template scope note: the shipped template keeps narrow pilot paths
(plan+impl+evidence only) because an empty Paths section fails
`envelope check`. Scope is filled by the bootstrap draft from the stated
goal, never pre-filled by the installer. Widening is its own
committed+authorized step (widened envelope commit + fresh auth ledger
line), never silent.

Fallback only (human `/approve`+hash): no envelope (bootstrap refused or
impossible), or the envelope was refused/changed. Typed `/approve` with the
plan SHA-256. The exception, not the norm.

ALWAYS-human (no envelope covers these — attempt = stop + escalate):
shared-remote merge/PR, publish/release, spend, prod or external network
writes, grader assertion changes, closing while checks are red.

No global self-sync (THREAT-NOSYNC): the agent never writes the shared
install to fix drift — it reports the drift and the human runs the
installer. The installer is additive-only: existing envelope/ledger files
are left untouched (`already present, skipped`).

## Optional console-managed accounts (BRAIN sessions)

Console accounts are optional and only matter when the BRAIN session model runs
there; no local config is needed. MUSCLE uses the opencode-go pin below, never
a console account.
Orchestrator stays UNPINNED (inherits the session
model). MUSCLE workers pin the canonical `MUSCLE_PIN` (`POOL[0]#MUSCLE_VARIANT`) in their own frontmatter; the orchestrator does not override it,
ledger-tracked per dispatch.
Paid link: MUSCLE never uses one; a paid BRAIN session model is allowed only with explicit spend approval + ask-to-extend.

ZDR: not asserted for the MUSCLE free link — secrets never free; non-secret, non-customer data only.

Prior north-mini-code / gemma pins are retired (historical only); do not route.
Optional: human verify-both-IDs steps — these verify a console-managed BRAIN
account, not MUSCLE (confirmation, not setup):

1. Optional: Verify both IDs selectable: `opencode models | grep console-openrouter` shows `console-openrouter` and `console-openrouter2`.
2. Optional: Confirm in the model picker and run a trivial prompt on each (confirm in your OpenCode version).

## Quota-aware routing (pinned free MUSCLE link)

Single link (frozen in `POOL` / `MUSCLE_PIN` inside `.opencode/plugins/sdlc-lean.js`; fail-closed cheap probe gate for `cost 0/0`, `tool_call`, caps; change pins via `npm run switch:muscle`):
- Canonical `MUSCLE_PIN` (`POOL[0]#MUSCLE_VARIANT`, variants in `MUSCLE_VARIANTS`) — cost `0/0` (see `.opencode/agents/{explorer,implementer,test-writer}.md`).
- then orchestrator's own session model (BRAIN fallback; cap + ask-to-extend; secrets never free). No other free model is a fallback.

Selection is a single allowlist, deny-rest-by-default: only
`POOL[0]` is selectable; every other free model is denied —
Allowlist admission is exact-ID/stem only; the paid gpt-oss family is denied by containment. `muse-spark*`, `laguna` (`poolside/laguna*`, expired), `lfm`
(`liquid/lfm*`, not-for-coding), `thinkingmachines/inkling-2-small:free`
(harness-only), and content-safety no-tools models are not allowlisted. BRAIN
stays on the orchestrator session model.

Fallback: the orchestrator session model only (inherits session; contributor-grade where paid) — explicit spend approval + ask-to-extend; the free pin is the only free route.
Orchestrator stays UNPINNED; MUSCLE workers pin the canonical `MUSCLE_PIN` in their own frontmatter; every dispatch records one ledger row (model + account + effort + thinking).
Delegation is narrow-only (allowed worker subagents only).

Trigger: `429` / `provider-error` only (billing codes never trigger).
On `429` / provider-error there is no account hop and no next free model;
`resolveNextFreeLink` returns null → stop + escalate with cooldown entry; paid
fallback needs explicit approval.
Circuit: `CLOSED` / `OPEN` / `HALF-OPEN`. Cooldown JSONL (strict schema): `{"type":"cooldown","model":"<pool-id>","account":"<account>","cooldown_until":"YYYY-MM-DDTHH:mm:ss.sssZ","circuit":"OPEN"}` (strict `YYYY-MM-DDTHH:mm:ss.sssZ`).
Cheap probe only: `GET /api/v1/models`, then tiny completion `max_tokens:1`;
never a paid probe. Exhaustion → stop + escalate.

Admission: `settled+outstanding+next<=cap`. At cap: block, ask the user for
an extension, escalate — never auto-extend and never auto-spend.
Privacy: secrets NEVER to any free endpoint.

Resolver: `eval/lib/free-models.mjs` (filter: `opencode-go/` prefix, cost `0/0`,
denylist, secrets-never-free, tool_call required; default fallback = the single pinned link).

## Reasoning effort (per tier; per dispatch)

- **MUSCLE** — pinned `MUSCLE_VARIANT` on `MUSCLE_PIN` (variants in `MUSCLE_VARIANTS`).
- **BRAIN** (orchestrator session model) — `high`.
- Hardship/rework → +1 effort, capped at `high` (BRAIN); MUSCLE at its pinned variant escalates task to BRAIN.
- Paid session fallback is kept: cap + ask-to-extend (fresh approval), never
  auto-paid; exhaustion → stop + escalate.

## Full-ID mapping table (single pinned link; re-probe via catalog)
Train route is routing policy, not a model rename: customer-code payloads
use the no-train route only; non-sensitive payloads use the provider
default. Expiry is per-catalog `expiration_date` — re-probe, never hardcode
(see `docs/verify-recipe.md` catalog re-probe procedure).

| Role / use | Full model ID | Train route | Expiry note |
|---|---|---|---|
| Pool (MUSCLE pin) | `POOL[0]` (`MUSCLE_PIN` in `.opencode/plugins/sdlc-lean.js`) | non-ZDR (non-secret only) | pinned; cost `0/0`; fail-closed cheap probe gate; switch via `npm run switch:muscle` |
| Fallback | orchestrator session model | provider default | contributor-grade required where paid; session-model identity (qualified ids resolve; paid only with approval); paid `openai/gpt-oss-120b` excluded |
| Not allowlisted — denied by default | `poolside/laguna*` | never (excluded) | excluded by allowlist (expired) |
| Not allowlisted — denied by default | `liquid/lfm-2.5*` | never (excluded) | excluded by allowlist (not-for-coding) |
| Not allowlisted — denied by default | `nemotron-3.5-content-safety*` | never (excluded — safety) | excluded by allowlist |
