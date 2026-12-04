// Tests for scripts/switch-muscle.mjs: single-command MUSCLE pin switcher.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const repoRoot = path.resolve(import.meta.dirname, '../..');
const modURL = pathToFileURL(path.join(repoRoot, 'scripts/switch-muscle.mjs')).href;
const switcher = await import(modURL);

const copyRepoSubset = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-switch-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const sub of ['.opencode', 'scripts', 'eval', 'tests', 'docs', 'package.json']) {
    fs.cpSync(path.join(repoRoot, sub), path.join(dir, sub), { recursive: true });
  }
  return dir;
};

test('parseMuscleSpec validates <account>/<id> (bare or #variant) and refuses unsafe/denied specs', () => {
  const parsed = switcher.parseMuscleSpec('opencode-go/hy4-flash-free#high', 'none|high');
  assert.deepEqual(parsed, {
    bareId: 'opencode-go/hy4-flash-free',
    account: 'opencode-go',
    variant: 'high',
    variants: 'none|high',
    pin: 'opencode-go/hy4-flash-free#high',
  });

  const bare = switcher.parseMuscleSpec('opencode-go/beam-free');
  assert.deepEqual(bare, {
    bareId: 'opencode-go/beam-free',
    account: 'opencode-go',
    variant: '',
    variants: '',
    pin: 'opencode-go/beam-free',
  });

  for (const bad of [
    '',
    'beam-free#max',
    'openai/gpt-oss-120b#high',
    'opencode-go/muse-spark-1.3#high',
    `opencode-go/sk-${'A'.repeat(20)}-free#max`,
    'evil-account/foo-free#high',
    'opencode-go/beam-free#bad variant',
  ]) {
    assert.throws(() => switcher.parseMuscleSpec(bad), /invalid|denied|secret|not-allowed/i, bad);
  }
});

test('switchMuscle fails closed on unproven probeData without touching any files', async (t) => {
  const tmp = copyRepoSubset(t);
  const before = fs.readFileSync(path.join(tmp, '.opencode/agents/implementer.md'), 'utf8');
  await assert.rejects(
    switcher.switchMuscle({
      root: tmp,
      spec: 'opencode-go/hy4-flash-free#high',
      variants: 'none|high',
      probeData: [{ id: 'opencode-go/hy4-flash-free', source: 'console' }],
      verify: false,
    }),
    /probe/i,
  );
  const after = fs.readFileSync(path.join(tmp, '.opencode/agents/implementer.md'), 'utf8');
  assert.equal(after, before, 'failed probe must leave all files untouched');
});

test('switchMuscle dry-run validates probe and leaves files untouched', async (t) => {
  const tmp = copyRepoSubset(t);
  const before = fs.readFileSync(path.join(tmp, '.opencode/agents/implementer.md'), 'utf8');
  const res = await switcher.switchMuscle({
    root: tmp,
    spec: 'opencode-go/hy4-flash-free#high',
    variants: 'none|high',
    probeData: [{ id: 'opencode-go/hy4-flash-free', cost: 0, capabilities: { tools: true, text: true } }],
    dryRun: true,
    verify: false,
  });
  assert.equal(res.dryRun, true);
  assert.equal(res.pin, 'opencode-go/hy4-flash-free#high');
  assert.equal(res.files.length, 8);
  assert.equal(fs.readFileSync(path.join(tmp, '.opencode/agents/implementer.md'), 'utf8'), before);
});

test('switchMuscle switches pin end-to-end in temp repo and parity tests pass without test edits', async (t) => {
  const tmp = copyRepoSubset(t);
  const probeData = [{
    id: 'opencode-go/hy4-flash-free',
    cost: { input: 0, output: 0 },
    capabilities: { tools: true, tool_call: true, text: true },
  }];
  const res = await switcher.switchMuscle({
    root: tmp,
    spec: 'opencode-go/hy4-flash-free#high',
    variants: 'none|high',
    probeData,
    verify: false,
  });
  assert.equal(res.pin, 'opencode-go/hy4-flash-free#high');
  assert.equal(res.files.length, 8);

  // Run the decoupled parity tests inside the switched temp repo — ZERO test edits!
  const testRun = spawnSync(
    process.execPath,
    [
      '--test',
      'tests/opencode/test-agent-permissions.mjs',
      'tests/opencode/test-model-routing.mjs',
      'tests/opencode/test-tiered-reasoning.mjs',
      'tests/opencode/test-quota-tracker.mjs',
      'tests/opencode/test-dynamic-fallback.mjs',
      'tests/opencode/test-sdk-live-discovery.mjs',
      'tests/eval/free-models.mjs',
      'tests/scripts/research/test-phase-failover.mjs',
    ],
    { cwd: tmp, encoding: 'utf8' },
  );
  assert.equal(testRun.status, 0, `switched repo parity tests failed:\n${testRun.stdout}\n${testRun.stderr}`);
});
