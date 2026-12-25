// Tests for out-of-git runtime MUSCLE pool override & multi-slot failover (Phase B1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const repoRoot = path.resolve(import.meta.dirname, '../..');
const plugin = await import(pathToFileURL(path.join(repoRoot, '.opencode/plugins/sdlc-lean.js')).href);
const switchPath = path.join(repoRoot, 'scripts/switch-muscle.mjs');

const mkTmp = (t, prefix = 'sdlc-rtpool-') => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};

const writePool = (xdg, obj) => {
  const dir = path.join(xdg, 'opencode');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, 'muscle-pool.json');
  fs.writeFileSync(file, typeof obj === 'string' ? obj : JSON.stringify(obj), { mode: 0o600 });
  return file;
};

const VALID_POOL = {
  schema: 'sdlc-lean/muscle-pool@1',
  updated_at: '2026-12-25T04:00:00.000Z',
  slots: [
    { id: 'opencode-go/subq-savant-1.4-free', variant: 'max', variants: 'low|medium|high|xhigh|max', probe_ok: true },
    { id: 'opencode-go/iceman-contributor-free', variant: '', variants: '', probe_ok: true },
    { id: 'console-openrouter2/baidu/ernie-5.5-flash-preview:free', variant: 'high', variants: 'none|high', probe_ok: true },
  ],
};

test('resolveRuntimePoolPath honors absolute XDG_CONFIG_HOME and rejects relative', () => {
  assert.equal(
    plugin.resolveRuntimePoolPath({ XDG_CONFIG_HOME: '/tmp/custom-xdg' }),
    '/tmp/custom-xdg/opencode/muscle-pool.json',
  );
  assert.equal(plugin.resolveRuntimePoolPath({ XDG_CONFIG_HOME: 'relative/xdg' }), '');
  assert.equal(plugin.resolveRuntimePoolPath({ HOME: '/tmp/my-home', XDG_CONFIG_HOME: '' }), '/tmp/my-home/.config/opencode/muscle-pool.json');
});

test('loadRuntimeMusclePool accepts valid 1-3 slot file and fails open on any violation', (t) => {
  const xdg = mkTmp(t);
  assert.equal(plugin.loadRuntimeMusclePool({ XDG_CONFIG_HOME: xdg }), null);

  writePool(xdg, VALID_POOL);
  const loaded = plugin.loadRuntimeMusclePool({ XDG_CONFIG_HOME: xdg });
  assert.ok(loaded);
  assert.deepEqual(loaded.pins, [
    'opencode-go/subq-savant-1.4-free#max',
    'opencode-go/iceman-contributor-free',
    'console-openrouter2/baidu/ernie-5.5-flash-preview:free#high',
  ]);

  // Corrupt JSON
  writePool(xdg, '{not json');
  assert.equal(plugin.loadRuntimeMusclePool({ XDG_CONFIG_HOME: xdg }), null);

  // Oversize (>16 KB)
  writePool(xdg, ' '.repeat(17000));
  assert.equal(plugin.loadRuntimeMusclePool({ XDG_CONFIG_HOME: xdg }), null);

  // Symlink rejected
  const ext = path.join(mkTmp(t, 'sdlc-rtpool-ext-'), 'muscle-pool.json');
  fs.writeFileSync(ext, JSON.stringify(VALID_POOL));
  const poolPath = path.join(xdg, 'opencode', 'muscle-pool.json');
  fs.unlinkSync(poolPath);
  fs.symlinkSync(ext, poolPath);
  assert.equal(plugin.loadRuntimeMusclePool({ XDG_CONFIG_HOME: xdg }), null);
  fs.unlinkSync(poolPath);

  // All-or-nothing invalid slots
  const badPools = [
    { ...VALID_POOL, slots: [...VALID_POOL.slots, { id: 'opencode-go/extra-free', variant: '', variants: '', probe_ok: true }] },
    { ...VALID_POOL, slots: [{ id: 'opencode-go/subq-savant-1.4-free', variant: 'max', probe_ok: false }] },
    { ...VALID_POOL, slots: [VALID_POOL.slots[0], { id: 'opencode-go/muse-spark-1.3-free', variant: '', probe_ok: true }] },
    { ...VALID_POOL, slots: [{ id: 'openai/gpt-oss-120b', variant: '', probe_ok: true }] },
    { ...VALID_POOL, slots: [{ id: `opencode-go/sk-${'A'.repeat(20)}-free`, variant: '', probe_ok: true }] },
    { ...VALID_POOL, slots: [{ id: 'evil-account/foo-free', variant: '', probe_ok: true }] },
  ];
  for (const bad of badPools) {
    writePool(xdg, bad);
    assert.equal(plugin.loadRuntimeMusclePool({ XDG_CONFIG_HOME: xdg }), null, JSON.stringify(bad));
    assert.deepEqual(plugin.resolveEffectivePool(plugin.POOL, { XDG_CONFIG_HOME: xdg }), [...plugin.POOL]);
  }
});

test('resolveEffectivePool + resolveNextFreeLink hops slot1 -> slot2 -> slot3 -> null', (t) => {
  const xdg = mkTmp(t);
  writePool(xdg, VALID_POOL);
  const eff = plugin.resolveEffectivePool(plugin.POOL, { XDG_CONFIG_HOME: xdg });
  assert.equal(eff.length, 3);
  const [s1, s2, s3] = eff;

  const cooled = new Set([s1]);
  const n1 = plugin.resolveNextFreeLink(eff, s1, { isCoolingDown: (id) => cooled.has(id) });
  assert.equal(n1, s2);

  cooled.add(s2);
  const n2 = plugin.resolveNextFreeLink(eff, s2, { isCoolingDown: (id) => cooled.has(id) });
  assert.equal(n2, s3);

  cooled.add(s3);
  const n3 = plugin.resolveNextFreeLink(eff, s3, { isCoolingDown: (id) => cooled.has(id) });
  assert.equal(n3, null);
});

test('switch-muscle CLI: --runtime --pool writes 0o600 override, rejects --pool without --runtime, rejects stale --probe-cache', (t) => {
  const xdg = mkTmp(t);
  const cacheDir = mkTmp(t, 'sdlc-pcache-');
  const catalog = [
    { id: 'opencode-go/subq-savant-1.4-free', cost: { input: 0, output: 0 }, capabilities: { tools: true, tool_call: true, text: true } },
    { id: 'opencode-go/iceman-contributor-free', cost: { input: 0, output: 0 }, capabilities: { tools: true, tool_call: true, text: true } },
  ];
  const freshCache = path.join(cacheDir, 'fresh.json');
  fs.writeFileSync(freshCache, JSON.stringify({ fetched_at: new Date().toISOString(), catalog }));

  const staleCache = path.join(cacheDir, 'stale.json');
  fs.writeFileSync(staleCache, JSON.stringify({ fetched_at: new Date(Date.now() - 25 * 3600 * 1000).toISOString(), catalog }));

  // --pool without --runtime rejected
  const noRuntime = spawnSync(
    process.execPath,
    [switchPath, '--pool', 'opencode-go/subq-savant-1.4-free#max,opencode-go/iceman-contributor-free', '--probe-cache', freshCache],
    { encoding: 'utf8', env: { ...process.env, XDG_CONFIG_HOME: xdg } },
  );
  assert.notEqual(noRuntime.status, 0);
  assert.match(noRuntime.stderr, /--runtime/);

  // stale probe cache rejected
  const staleRes = spawnSync(
    process.execPath,
    [switchPath, '--runtime', '--pool', 'opencode-go/subq-savant-1.4-free#max,opencode-go/iceman-contributor-free', '--probe-cache', staleCache],
    { encoding: 'utf8', env: { ...process.env, XDG_CONFIG_HOME: xdg } },
  );
  assert.notEqual(staleRes.status, 0);
  assert.match(staleRes.stderr, /stale/i);

  // valid --runtime --pool succeeds with 0o600 mode
  const okRes = spawnSync(
    process.execPath,
    [switchPath, '--runtime', '--pool', 'opencode-go/subq-savant-1.4-free#max,opencode-go/iceman-contributor-free', '--probe-cache', freshCache],
    { encoding: 'utf8', env: { ...process.env, XDG_CONFIG_HOME: xdg } },
  );
  assert.equal(okRes.status, 0, okRes.stderr);
  const outPath = path.join(xdg, 'opencode', 'muscle-pool.json');
  const st = fs.statSync(outPath);
  assert.equal(st.mode & 0o777, 0o600);
  const loaded = plugin.loadRuntimeMusclePool({ XDG_CONFIG_HOME: xdg });
  assert.deepEqual(loaded.pins, ['opencode-go/subq-savant-1.4-free#max', 'opencode-go/iceman-contributor-free']);

  // --print-effective reports runtime pool
  const effRes = spawnSync(
    process.execPath,
    [switchPath, '--print-effective'],
    { encoding: 'utf8', env: { ...process.env, XDG_CONFIG_HOME: xdg } },
  );
  assert.equal(effRes.status, 0, effRes.stderr);
  assert.equal(JSON.parse(effRes.stdout).source, 'runtime');
});
