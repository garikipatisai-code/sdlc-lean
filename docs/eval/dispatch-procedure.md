# Free-model dispatch procedure

This resolver is eval/observability only. Dispatch selects the fixed `POOL[0]`
pin (canonical `MUSCLE_PIN` in `.opencode/plugins/sdlc-lean.js`), never a discovered set.
The resolver is pure (stdlib-only, no network); callers supply the model list.

## API (resolver)

Source: `eval/lib/free-models.mjs`

- `FALLBACK_TRIO` — single frozen default link mirroring `POOL[0]`.
- `resolveFreeModels(models, opts?) -> string[]` — filters a model list and
  returns a **new** array of qualifying ids. `opts`: `denylist` (ids to
  exclude), `toolCallRequired` (default `true`), `fallback` (custom fallback
  array; defaults to `FALLBACK_TRIO`). Empty, corrupt, throwing, or
  all-filtered input returns a **copy** of the fallback (never the frozen
  constant reference). Input is not mutated.
- `getFreeModelsCached(fetcher, opts?) -> Promise<string[]>` — fetches raw
  models (accepts `[]`, `{ models }`, `{ data: { models } }`, `{ data }`),
  resolves them, and memoizes by **fetcher identity** (WeakMap) for `ttlMs`
  (default `60000`). `opts`: `ttlMs`, `now` (`() => ms` clock or fixed ms;
  defaults to `Date.now()`), plus `resolveOpts` forwarded to
  `resolveFreeModels`. On fetcher throw, returns/memoizes the resolved
  fallback for the TTL (a failing fetcher is not hammered). Returns a copy.

## Query → filter → fallback flow

1. **Query**: obtain the candidate model list (caller/network layer). Feed raw
   models to `getFreeModelsCached(fetcher, ...)` for TTL-memoized resolution,
   or pass an already-fetched list to `resolveFreeModels(models, ...)`.
2. **Filter** (per model, in order of effect): keep only ids that pass every
   guard below. The resolver normalizes common cost and tool-call shapes; a
   model that cannot prove it is free + capable is excluded.
3. **Fallback**: if the resolved set is empty (nothing qualified, empty input,
   corrupt input, or an error), return a **copy** of `FALLBACK_TRIO` (or the
   custom `fallback`). Never return the frozen constant itself.

## Guards (must hold for every resolved model)

- **Prefix**: id is a string starting with `opencode-go/`.
- **Allowlist**: only IDs admitted by ALLOW_EXACT / prefix stems (with a -free/:free suffix); deny-rest-by-default.
- **Both costs zero**: cost data is present and **every** supplied cost
  dimension is `0`. Supported shapes include `cost: 0`,
  `cost: { input, output }` / `{ inputCost, outputCost }` (both required;
  a partial split rejects), `cost: { total|value }`, and top-level
  `inputCost`/`outputCost` (both required). Missing cost or any non-zero →
  excluded (never treated as free).
- **Denylist**: id not in `opts.denylist`.
- **Secrets never free**: ids matching the secret-like pattern
  (`/secret|key|token/i`) are excluded, regardless of cost/capability.
- **tool_call required** (default): model advertises tool-call capability
  (boolean flags/capability names/tools variants normalized). Set
  `toolCallRequired: false` only when tool use is not required.
- **Cheap probe only**: the eval harness/probes use the resolved set; dispatch
  uses `POOL` only for low-cost/free probing; never route paid/secret-bearing
  traffic through this path.
- **Cap + ask-to-extend**: dispatch is bounded (count/time/budget caps).
  When a cap is reached, stop and ask to extend rather than widening scope or
  escalating to paid/secret models silently.

## Mirror sync + back-compat

The frozen fallback is a single id, mirrored/referenced across quota-routing
surfaces (e.g. the phase/plugin quota pool vocabulary such as `QUOTA_POOL` and
related circuit/fallback constants). **Mirror sync note:** when the default
link or quota vocabulary changes, update the resolver constant and every
mirror in lockstep — use `npm run switch:muscle` so all three vocabularies (`POOL`,
`QUOTA_POOL`, `FALLBACK_TRIO`) and agent pins change together (tests verify parity)
— never change one side alone.

**Back-compat:** old ids may remain in historical ledgers, plan/progress
records, and evidence bundles, but are not dispatch-selectable — dispatch uses
the single frozen `POOL` pin only; existing references are not rewritten. The
eval resolver still ignores non-`opencode-go/` prefixes, so old
`console-openrouter` ids are not resolved by it. No migration is needed.
