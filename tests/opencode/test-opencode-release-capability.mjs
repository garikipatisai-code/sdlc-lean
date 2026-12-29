// Structural gate for the OpenCode release-adoption capability. No model calls, no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const skillDir = path.join(root, '.opencode/skills/dependency-upgrade');

test('dependency-upgrade triggers on OpenCode host releases and links the runbook', () => {
  const text = fs.readFileSync(path.join(skillDir, 'SKILL.md'), 'utf8');
  assert.match(text, /OpenCode host release/i, 'trigger must name OpenCode host releases');
  assert.match(text, /references\/opencode-release-adoption\.md/, 'skill must link the runbook');
  assert.ok(fs.existsSync(path.join(skillDir, 'references/opencode-release-adoption.md')), 'runbook must exist');
});

test('runbook covers detection, untrusted notes, design/plan, verification, authorized install/push, state', () => {
  const doc = fs.readFileSync(path.join(skillDir, 'references/opencode-release-adoption.md'), 'utf8');
  for (const token of [
    'opencode-upgrade.mjs check',
    'claim | source | date',
    'untrusted',
    'threat-model',
    'docs/opencode-release-state.json',
    'ADOPTED_RELEASE',
    'npm run verify',
    'npm run eval',
    'install:global',
    'git push',
    'authorization',
    'git apply --cached',
  ]) {
    assert.ok(doc.toLowerCase().includes(token.toLowerCase()), `runbook missing ${token}`);
  }
});

test('using-sdlc-lean routes OpenCode host releases to dependency-upgrade within bootstrap budget', async () => {
  const router = read('.opencode/skills/using-sdlc-lean/SKILL.md');
  assert.match(router, /OpenCode host release\/update → `dependency-upgrade`/);
  const { getBootstrapContent } = await import('../../.opencode/plugins/sdlc-lean.js');
  const boot = getBootstrapContent();
  assert.ok(boot.includes('OpenCode host release/update'), 'bootstrap must include the route');
  assert.ok(Buffer.byteLength(boot) <= 5116, `bootstrap is ${Buffer.byteLength(boot)} bytes (max 5116)`);
});

test('checker/state sync exists', async () => {
  const mod = await import('../../scripts/opencode-upgrade.mjs');
  const state = JSON.parse(read('docs/opencode-release-state.json'));
  assert.equal(state.adopted, mod.ADOPTED_RELEASE);
  assert.ok(fs.existsSync(path.join(root, 'scripts/opencode-upgrade.mjs')));
});
