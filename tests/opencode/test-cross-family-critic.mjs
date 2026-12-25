// Tests for Phase C2 cross-family milestone spot-critic helpers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const repoRoot = path.resolve(import.meta.dirname, '../..');
const plugin = await import(pathToFileURL(path.join(repoRoot, '.opencode/plugins/sdlc-lean.js')).href);

const mkTmp = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-critic-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};

const writeCfg = (xdg, obj) => {
  const dir = path.join(xdg, 'opencode');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, 'critic-override.json');
  fs.writeFileSync(file, typeof obj === 'string' ? obj : JSON.stringify(obj), { mode: 0o600 });
  return file;
};

test('detectModelFamily classifies all 8 families deterministically', () => {
  assert.equal(plugin.detectModelFamily('opencode-go/deepseek-v4.1-flash#max'), 'deepseek');
  assert.equal(plugin.detectModelFamily('anthropic/claude-sonnet-4'), 'claude');
  assert.equal(plugin.detectModelFamily('google/gemini-2.5-pro'), 'gemini');
  assert.equal(plugin.detectModelFamily('openai/o3'), 'gpt');
  assert.equal(plugin.detectModelFamily('openai/gpt-5'), 'gpt');
  assert.equal(plugin.detectModelFamily('qwen/qwen3-coder'), 'qwen');
  assert.equal(plugin.detectModelFamily('z-ai/glm-4.6'), 'glm');
  assert.equal(plugin.detectModelFamily('meta/llama-4-maverick'), 'llama');
  assert.equal(plugin.detectModelFamily('custom/mystery-model'), 'other');
});

test('loadCriticOverride validates schema, spend cap, gates, secrets, relative XDG, and symlinks', (t) => {
  const xdg = mkTmp(t);
  assert.equal(plugin.loadCriticOverride({ XDG_CONFIG_HOME: xdg }), null);
  assert.equal(plugin.loadCriticOverride({ XDG_CONFIG_HOME: 'relative/path' }), null);

  const valid = {
    schema: 'sdlc-lean/critic-override@1',
    model: 'google/gemini-2.5-pro',
    family: 'gemini',
    approved_spend_cap_usd: 1.5,
    gates: ['spec', 'release'],
  };
  writeCfg(xdg, valid);
  assert.deepEqual(plugin.loadCriticOverride({ XDG_CONFIG_HOME: xdg }), valid);

  // Zero cap, negative cap, invalid gate, secret model, oversize, symlink -> null
  for (const bad of [
    { ...valid, approved_spend_cap_usd: 0 },
    { ...valid, approved_spend_cap_usd: -1 },
    { ...valid, gates: ['edit'] },
    { ...valid, model: `sk-${'A'.repeat(24)}` },
    ' '.repeat(5000),
  ]) {
    writeCfg(xdg, bad);
    assert.equal(plugin.loadCriticOverride({ XDG_CONFIG_HOME: xdg }), null);
  }

  const ext = path.join(mkTmp(t), 'critic.json');
  fs.writeFileSync(ext, JSON.stringify(valid));
  const target = path.join(xdg, 'opencode', 'critic-override.json');
  fs.unlinkSync(target);
  fs.symlinkSync(ext, target);
  assert.equal(plugin.loadCriticOverride({ XDG_CONFIG_HOME: xdg }), null);
});

test('checkCrossFamilyCritic distinguishes ok, same-family-warning, and unconfigured-skip', () => {
  const cfg = {
    schema: 'sdlc-lean/critic-override@1',
    model: 'google/gemini-2.5-pro',
    family: 'gemini',
    approved_spend_cap_usd: 1.0,
    gates: ['spec', 'release'],
  };
  const ok = plugin.checkCrossFamilyCritic('opencode-go/deepseek-v4.1-flash#max', cfg, 'spec');
  assert.equal(ok.status, 'ok');
  assert.equal(ok.brainFamily, 'deepseek');
  assert.equal(ok.criticFamily, 'gemini');
  assert.equal(ok.spendCapUsd, 1.0);

  const same = plugin.checkCrossFamilyCritic('google/gemini-2.5-flash', cfg, 'release');
  assert.equal(same.status, 'same-family-warning');

  const skipNoCfg = plugin.checkCrossFamilyCritic('opencode-go/deepseek-v4.1-flash', null, 'spec');
  assert.equal(skipNoCfg.status, 'unconfigured-skip');

  const skipGate = plugin.checkCrossFamilyCritic('opencode-go/deepseek-v4.1-flash', { ...cfg, gates: ['release'] }, 'spec');
  assert.equal(skipGate.status, 'unconfigured-skip');
});
