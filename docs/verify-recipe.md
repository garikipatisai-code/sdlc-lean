# Verify recipe (sdlc-lean)

Write-once-reuse verification for this project. Every completion claim in this
repo must cite fresh output of these commands (see `verification-before-completion`).

```sh
npm run verify        # skill lint + node --test (see run output for the current count)
npm run eval          # dry eval plan, 44 probes (23 core + 21 routing), zero spend — must list all probes
node scripts/spec-check.mjs verify --require-active   # active spec gate: no drift, no malformed marker # bare close skips drift (skipDrift escape hatch); approve/verify/keep full drift enforcement
```

Routing verify (free-only, no paid — live smoke is opt-in, never required for completion claims):

Single pinned link: `MUSCLE_PIN` (`POOL[0]#MUSCLE_VARIANT` in `.opencode/plugins/sdlc-lean.js`, cost 0/0; change via `npm run switch:muscle`).
`POOL == QUOTA_POOL == FALLBACK_TRIO` (`QUOTA_VOCAB_PIN@2`); no round-robin, no dispatch-time discovery, no dynamic free-first selection.
Fallback: orchestrator session model (BRAIN; admission + explicit spend approval + ask-to-extend; secrets never free; no approval → stop + escalate). No other free model is a fallback.
Trigger `429`/`provider-error` only (billing codes never trigger):
`resolveNextFreeLink` null → stop + escalate with cooldown entry. Admission `settled+outstanding+next<=cap`; at cap:
block + ask user for extension + escalate (never auto-extend/spend). Cooldown
JSONL: `{"type":"cooldown","model":"<pool-id>","account":"<account>","cooldown_until":"YYYY-MM-DDTHH:mm:ss.sssZ","circuit":"OPEN"}`
(`CLOSED`/`OPEN`/`HALF-OPEN`). Cheap probe only: `GET /api/v1/models` then
tiny completion `max_tokens:1` (never paid). Per-dispatch ledger row
(model + account); delegation narrow-only; secrets NEVER to free. Resolver:
`eval/lib/free-models.mjs` is eval/observability only; dispatch uses `POOL` only.
```sh
npm run eval          # exit 0; confirm 44 probes listed, routing group = 21 (canonical POOL[0] pin)
opencode run --archived --model "$(node -e "import('./.opencode/plugins/sdlc-lean.js').then(m=>console.log(m.POOL[0]))")" "ping: reply ok"
```

Catalog re-probe procedure (documented, not automated — switch pins explicitly via `npm run switch:muscle`):

```sh
curl -s -H "Authorization: Bearer $OPENROUTER_API_KEY" https://openrouter.ai/api/v1/models | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{for(const m of JSON.parse(d).data){if(/north-mini-code|flint-v1\.0|dots-3-note|nemotron-3-ultra|nemotron-3.5-super-vl|gpt-oss-120b|laguna|inkling|lfm-2\.5|content-safety|beam-free|hy4-flash-free/i.test(m.id))console.log(m.id,'|',m.expiration_date??'no-expiry');}})"
```

1. Compare each pinned/denylisted ID's `expiration_date` against the
   `docs/AUTONOMY.md` mapping table; refresh expiry notes by hand.
2. Expired or vanished free ID → stop + escalate (switch via `npm run switch:muscle -- <account>/<id>#<variant> --variants <v1|v2>`, never a silent manual partial edit).

Live probes are opt-in and never required for completion claims:
`node eval/run.mjs --run --max-probes N` (spends tokens; manual only).

Discovery aid (not a completion claim): `node scripts/spec-check.mjs envelope check <file>` + `close --machine` criteria (see `docs/design/0001-auto-tier-pilot.md`).
Discovery aid (not a required claim): `approve --machine` criteria (see `docs/design/0002-machine-approve.md`) — `approve --machine` opens the gate under envelope ceiling; critic sessions must be independent (validateCriticsSessions refuses duplicate/self-review sessions).
