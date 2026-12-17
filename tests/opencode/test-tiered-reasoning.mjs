// Structural guardrail for tiered reasoning-effort defaults (Task 4).
// Hermetic presence asserts on guidance strings — no model/network calls.
// Fail-safe: missing or weakened guidance line → red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve(import.meta.dirname, '../..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const plugin = await import(pathToFileURL(path.join(root, '.opencode/plugins/sdlc-lean.js')).href);

const orchestrator = read('.opencode/agents/orchestrator.md');
const ledger = read('docs/audit-ledger.md');
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

test('tiered effort: Reasoning-effort defaults section exists', () => {
  assert.match(orchestrator, /^## Reasoning-effort defaults \(per tier\)/m);
});

test('tiered effort: never max by default (429 risk)', () => {
  assert.match(orchestrator, /never max by default \(429 risk\)/i);
  assert.match(orchestrator, /Never max-by-default/i);
  assert.match(orchestrator, /to avoid 429\/provider backoff/i);
});

test('tiered effort: MUSCLE effort & variants match canonical MUSCLE_PIN', () => {
  assert.equal(typeof plugin.MUSCLE_PIN, 'string');
  assert.equal(typeof plugin.MUSCLE_VARIANT, 'string');
  assert.equal(typeof plugin.MUSCLE_VARIANTS, 'string');
  assert.ok(plugin.MUSCLE_PIN, 'canonical MUSCLE_PIN exported');
  const expectedPin = plugin.MUSCLE_VARIANT ? `${plugin.POOL[0]}#${plugin.MUSCLE_VARIANT}` : plugin.POOL[0];
  assert.equal(plugin.MUSCLE_PIN, expectedPin, 'MUSCLE_PIN must equal bare POOL[0] or POOL[0]#variant');
  if (plugin.MUSCLE_VARIANT) { assert.match(orchestrator, new RegExp(`MUSCLE is already pinned at \`#${esc(plugin.MUSCLE_VARIANT)}\``)); } else { assert.match(orchestrator, /MUSCLE is variant-less \(bare pin\)/); }
});

test('tiered effort: BRAIN high (orchestrator session model)', () => {
  assert.match(orchestrator, /\*\*BRAIN\*\* — `high` reasoning effort \(orchestrator session model\)/);
});

test('tiered effort: brief-carry records effort + thinking as ledger row', () => {
  assert.match(
    orchestrator,
    /Every worker dispatch records the chosen reasoning effort \+ thinking setting → ledger row: model \+ account \+ effort \(\+ thinking\)\./,
  );
});

test('tiered effort: escalation +1 level capped at max for that tier', () => {
  assert.match(
    orchestrator,
    /Hardship or rework → reasoning effort \+1 level, capped at max for that tier\./,
  );
});

test('tiered effort: BRAIN judge/reviewer stays high (never stepped down)', () => {
  assert.match(
    orchestrator,
    /BRAIN judge\/reviewer pass stays `high` — never stepped down to save cost\./,
  );
});

test('tiered effort meters: audit-ledger tracks rework rate, 429 rate, 2-week cadence', () => {
  assert.match(ledger, /^## Meters \(sampled; no new infra\)/m);
  assert.match(ledger, /\*\*rework rate\*\* = reworked ÷ total dispatches\./);
  assert.match(ledger, /\*\*429 rate\*\* = 429s ÷ total calls\./);
  assert.match(ledger, /2-week cadence/i);
  assert.match(ledger, /per-call×rounds/i);
});
