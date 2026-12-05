// Regression: BOTH OpenRouter accounts must remain usable as MUSCLE pins.
// Guards against account1/account2 manual failover silently breaking a pin.
// Free-only, non-secret data (model IDs only).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const repoRoot = path.resolve(import.meta.dirname, '../..');
const switcher = await import(pathToFileURL(path.join(repoRoot, 'scripts/switch-muscle.mjs')).href);
const plugin = await import(pathToFileURL(path.join(repoRoot, '.opencode/plugins/sdlc-lean.js')).href);

// Each OpenRouter account's free MUSCLE pin (bare, no #variant).
const DUAL_PINS = Object.freeze([
  { account: 'console-openrouter', id: 'console-openrouter/baidu/ernie-5.5-flash-preview:free' },
  { account: 'console-openrouter2', id: 'console-openrouter2/baidu/ernie-5.5-flash-preview:free' },
]);

for (const { account, id } of DUAL_PINS) {
  test(`parseMuscleSpec yields bare pin for ${account}`, () => {
    const parsed = switcher.parseMuscleSpec(id);
    assert.deepEqual(parsed, {
      bareId: id,
      account,
      variant: '',
      variants: '',
      pin: id,
    });
  });

  test(`probePinnedModel proves free+tool_call+caps for ${account}`, () => {
    const probeData = [{
      id,
      cost: { input: 0, output: 0 },
      capabilities: { tools: true, tool_call: true, text: true },
    }];
    const res = plugin.probePinnedModel(probeData, { targetId: id, allowUnpinned: true });
    assert.equal(res.ok, true, `expected ok for ${id}: ${res.reason}`);
    assert.equal(res.allowed, true, `expected allowed for ${id}`);
    assert.equal(res.costZero, true, `expected costZero for ${id}`);
    assert.equal(res.toolCall, true, `expected toolCall for ${id}`);
    assert.equal(res.capsProven, true, `expected capsProven for ${id}`);
    assert.equal(res.id, id);
    assert.equal(res.reason, 'ok');
  });
}

test('parseMuscleSpec rejects non-allowed account', () => {
  assert.throws(() => switcher.parseMuscleSpec('console-openrouter3/baidu/ernie-5.5-flash-preview:free'), /not-allowed|invalid/i);
});