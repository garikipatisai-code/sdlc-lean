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

test('loadRuntimeMusclePool accepts valid 1-8 slot file (incl. 4-slot pool) and fails open on any violation', (t) => {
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

  // 6-slot pool accepted (dual OpenRouter + dual opencode-go + console-nvidia #high + console-orcarouter deepseek-free #max)
  const fivePool = {
    schema: 'sdlc-lean/muscle-pool@1',
    updated_at: '2026-12-29T00:00:00.000Z',
    slots: [
      { id: 'console-openrouter/nvidia/nemotron-3.5-super-vl:free', variant: '', variants: '', probe_ok: true },
      { id: 'console-openrouter2/nvidia/nemotron-3.5-super-vl:free', variant: '', variants: '', probe_ok: true },
      { id: 'opencode-go/iceman-contributor-free', variant: '', variants: '', probe_ok: true },
      { id: 'opencode-go/beam-contributor', variant: 'max', variants: '', probe_ok: true },
      { id: 'console-nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b', variant: 'high', variants: 'high', probe_ok: true },
      { id: 'console-orcarouter/deepseek/deepseek-v4.1-flash-1214-free', variant: 'max', variants: 'high|max', probe_ok: true },
    ],
  };
  writePool(xdg, fivePool);
  const loadedFive = plugin.loadRuntimeMusclePool({ XDG_CONFIG_HOME: xdg });
  assert.ok(loadedFive);
  assert.deepEqual(loadedFive.pins, [
    'console-openrouter/nvidia/nemotron-3.5-super-vl:free',
    'console-openrouter2/nvidia/nemotron-3.5-super-vl:free',
    'opencode-go/iceman-contributor-free',
    'opencode-go/beam-contributor#max',
    'console-nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b#high',
    'console-orcarouter/deepseek/deepseek-v4.1-flash-1214-free#max',
  ]);

  // All-or-nothing invalid slots (> RUNTIME_POOL_MAX_SLOTS, unprobed, denied, paid, secret, bad account)
  const overLimitSlots = Array.from({ length: plugin.RUNTIME_POOL_MAX_SLOTS + 1 }, (_, i) => ({
    id: `opencode-go/model-${i}-free`,
    variant: '',
    variants: '',
    probe_ok: true,
  }));
  const badPools = [
    { ...VALID_POOL, slots: overLimitSlots },
    { ...VALID_POOL, slots: [{ id: 'opencode-go/subq-savant-1.4-free', variant: 'max', probe_ok: false }] },
    { ...VALID_POOL, slots: [VALID_POOL.slots[0], { id: 'opencode-go/muse-spark-1.3-free', variant: '', probe_ok: true }] },
    { ...VALID_POOL, slots: [{ id: 'openai/gpt-oss-120b', variant: '', probe_ok: true }] },
    { ...VALID_POOL, slots: [{ id: `opencode-go/sk-${'A'.repeat(20)}-free`, variant: '', probe_ok: true }] },
    { ...VALID_POOL, slots: [{ id: 'evil-account/foo-free', variant: '', probe_ok: true }] },
    { ...VALID_POOL, slots: [{ id: 'console-nvidia/nvidia/llama-3.1-nemotron-safety-guard-8b-v3', variant: '', probe_ok: true }] },
    { ...VALID_POOL, slots: [{ id: 'console-nvidia/poolside/laguna-xs-2.1', variant: '', probe_ok: true }] },
    { ...VALID_POOL, slots: [{ id: 'console-orcarouter/deepseek/deepseek-v4.1-flash-1017', variant: 'max', probe_ok: true }] },
    { ...VALID_POOL, slots: [{ id: 'console-orcarouter/orcarouter/free', variant: '', probe_ok: true }] },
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

test('switchMuscle --runtime syncs installed agents/*.md (and --no-sync-agents skips); sync rejects symlinks', async (t) => {
  const switcher = await import(pathToFileURL(switchPath).href);
  const xdg = mkTmp(t, 'sdlc-rtsync-');
  const agentsDir = path.join(xdg, 'opencode', 'agents');
  fs.mkdirSync(agentsDir, { recursive: true });
  for (const name of switcher.MUSCLE_AGENT_FILES) {
    fs.writeFileSync(path.join(agentsDir, name), `---\ndescription: t\nmodel: opencode-go/beam-contributor#max\n---\nbody\n`);
  }
  const catalog = [
    { id: 'opencode-go/subq-savant-1.4-free', cost: { input: 0, output: 0 }, capabilities: { tools: true, tool_call: true, text: true } },
    { id: 'opencode-go/iceman-contributor-free', cost: { input: 0, output: 0 }, capabilities: { tools: true, tool_call: true, text: true } },
  ];

  // syncAgents: false leaves agents untouched
  await switcher.switchMuscle({
    runtime: true,
    pool: 'opencode-go/subq-savant-1.4-free#max,opencode-go/iceman-contributor-free',
    probeData: catalog,
    syncAgents: false,
    env: { XDG_CONFIG_HOME: xdg },
  });
  assert.match(fs.readFileSync(path.join(agentsDir, 'implementer.md'), 'utf8'), /model: opencode-go\/beam-contributor#max/);

  // default syncs all 5 installed agent files and sets active_index: 0
  const res = await switcher.switchMuscle({
    runtime: true,
    pool: 'opencode-go/subq-savant-1.4-free#max,opencode-go/iceman-contributor-free',
    probeData: catalog,
    env: { XDG_CONFIG_HOME: xdg },
  });
  assert.equal(res.syncedAgents.updated.length, 5);
  for (const name of switcher.MUSCLE_AGENT_FILES) {
    assert.match(fs.readFileSync(path.join(agentsDir, name), 'utf8'), /model: opencode-go\/subq-savant-1\.4-free#max/);
  }
  const rawPool = JSON.parse(fs.readFileSync(path.join(xdg, 'opencode', 'muscle-pool.json'), 'utf8'));
  assert.equal(rawPool.active_index, 0);

  // Symlinked target file rejected
  const ext = path.join(mkTmp(t, 'sdlc-symext-'), 'victim.md');
  fs.writeFileSync(ext, '---\nmodel: opencode-go/beam-contributor#max\n---\n');
  fs.unlinkSync(path.join(agentsDir, 'debugger.md'));
  fs.symlinkSync(ext, path.join(agentsDir, 'debugger.md'));
  assert.throws(
    () => switcher.syncInstalledMuscleAgents(path.join(xdg, 'opencode'), 'opencode-go/iceman-contributor-free'),
    /symlink/i,
  );
  assert.match(fs.readFileSync(ext, 'utf8'), /beam-contributor#max/);
});

test('rotateRuntimeMuscle rotates slot1 -> slot2 -> slot3 -> exit 1 (all cooling) and handles missing pool (exit 2)', async (t) => {
  const rotatePath = path.join(repoRoot, 'scripts/rotate-muscle.mjs');
  const rotator = await import(pathToFileURL(rotatePath).href);
  const xdg = mkTmp(t, 'sdlc-rot-xdg-');
  const repo = mkTmp(t, 'sdlc-rot-repo-');
  const stateDir = path.join(repo, '.sdlc');
  const cfgDir = path.join(xdg, 'opencode');
  const agentsDir = path.join(cfgDir, 'agents');
  fs.mkdirSync(agentsDir, { recursive: true });
  for (const name of rotator.MUSCLE_AGENT_FILES) {
    fs.writeFileSync(path.join(agentsDir, name), `---\nmodel: opencode-go/subq-savant-1.4-free#max\n---\n`);
  }

  // Missing pool -> exit 2
  const noPool = spawnSync(process.execPath, [rotatePath, '--root', repo], {
    encoding: 'utf8',
    env: { ...process.env, XDG_CONFIG_HOME: xdg },
  });
  assert.equal(noPool.status, 2);
  assert.match(noPool.stderr, /switch:muscle -- --runtime/);

  writePool(xdg, VALID_POOL);
  const [s1, s2, s3] = VALID_POOL.slots.map((s) => (s.variant ? `${s.id}#${s.variant}` : s.id));
  const future = new Date(Date.now() + 300_000).toISOString();

  // Dry-run does not mutate files
  const dry = await rotator.rotateRuntimeMuscle({ root: repo, env: { XDG_CONFIG_HOME: xdg }, dryRun: true });
  assert.equal(dry.ok, true);
  assert.equal(dry.currentPin, s1);
  assert.equal(dry.nextPin, s2);
  assert.match(fs.readFileSync(path.join(agentsDir, 'implementer.md'), 'utf8'), /subq-savant-1\.4-free#max/);

  // Cool slot1 -> rotate to slot2
  plugin.appendCooldown(stateDir, { model: VALID_POOL.slots[0].id, account: 'opencode-go', cooldown_until: future, circuit: 'OPEN' });
  const r1 = spawnSync(process.execPath, [rotatePath, '--root', repo], {
    encoding: 'utf8',
    env: { ...process.env, XDG_CONFIG_HOME: xdg },
  });
  assert.equal(r1.status, 0, r1.stderr);
  assert.match(r1.stdout, /rotated:.*iceman-contributor-free/);
  assert.match(fs.readFileSync(path.join(agentsDir, 'implementer.md'), 'utf8'), /model: opencode-go\/iceman-contributor-free/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(cfgDir, 'muscle-pool.json'), 'utf8')).active_index, 1);
  assert.equal(fs.statSync(path.join(cfgDir, 'muscle-pool.json')).mode & 0o777, 0o600);

  // Cool slot2 -> rotate to slot3 via switch-muscle.mjs --rotate
  plugin.appendCooldown(stateDir, { model: VALID_POOL.slots[1].id, account: 'opencode-go', cooldown_until: future, circuit: 'OPEN' });
  const r2 = spawnSync(process.execPath, [switchPath, '--rotate', '--root', repo], {
    encoding: 'utf8',
    env: { ...process.env, XDG_CONFIG_HOME: xdg },
  });
  assert.equal(r2.status, 0, r2.stderr);
  assert.match(fs.readFileSync(path.join(agentsDir, 'explorer.md'), 'utf8'), /ernie-5\.5-flash-preview:free#high/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(cfgDir, 'muscle-pool.json'), 'utf8')).active_index, 2);

  // Cool slot3 -> all cooling -> exit 1, files untouched
  plugin.appendCooldown(stateDir, { model: VALID_POOL.slots[2].id, account: 'console-openrouter2', cooldown_until: future, circuit: 'OPEN' });
  const r3 = spawnSync(process.execPath, [rotatePath, '--root', repo], {
    encoding: 'utf8',
    env: { ...process.env, XDG_CONFIG_HOME: xdg },
  });
  assert.equal(r3.status, 1);
  assert.match(r3.stderr, /all free MUSCLE slots cooling/);
  assert.match(fs.readFileSync(path.join(agentsDir, 'implementer.md'), 'utf8'), /ernie-5\.5-flash-preview:free#high/);
  assert.equal(s3, 'console-openrouter2/baidu/ernie-5.5-flash-preview:free#high');

  // Round-robin across 4 slots with no cooldowns visits 0 -> 1 -> 2 -> 3 -> 0
  const rrXdg = mkTmp(t, 'sdlc-rr-xdg-');
  const rrRepo = mkTmp(t, 'sdlc-rr-repo-');
  const rrAgents = path.join(rrXdg, 'opencode', 'agents');
  fs.mkdirSync(rrAgents, { recursive: true });
  const fourPins = [
    'console-openrouter/nvidia/nemotron-3.5-super-vl:free',
    'console-openrouter2/nvidia/nemotron-3.5-super-vl:free',
    'opencode-go/iceman-contributor-free',
    'opencode-go/beam-contributor#max',
  ];
  for (const name of rotator.MUSCLE_AGENT_FILES) {
    fs.writeFileSync(path.join(rrAgents, name), `---\nmodel: ${fourPins[0]}\n---\n`);
  }
  writePool(rrXdg, {
    schema: 'sdlc-lean/muscle-pool@1',
    updated_at: '2026-12-27T14:00:00.000Z',
    active_index: 0,
    slots: [
      { id: 'console-openrouter/nvidia/nemotron-3.5-super-vl:free', variant: '', variants: '', probe_ok: true },
      { id: 'console-openrouter2/nvidia/nemotron-3.5-super-vl:free', variant: '', variants: '', probe_ok: true },
      { id: 'opencode-go/iceman-contributor-free', variant: '', variants: '', probe_ok: true },
      { id: 'opencode-go/beam-contributor', variant: 'max', variants: '', probe_ok: true },
    ],
  });
  for (const expected of [fourPins[1], fourPins[2], fourPins[3], fourPins[0]]) {
    const step = await rotator.rotateRuntimeMuscle({ root: rrRepo, env: { XDG_CONFIG_HOME: rrXdg } });
    assert.equal(step.ok, true);
    assert.equal(step.nextPin, expected);
  }
});

test('auto_rotate_on_429: validation, opt-in atomic rotation, symlink fail-open, and rotate/switch preservation', async (t) => {
  const rotatePath = path.join(repoRoot, 'scripts/rotate-muscle.mjs');
  const rotator = await import(pathToFileURL(rotatePath).href);
  const switcher = await import(pathToFileURL(switchPath).href);

  // Helper to seed a clean runtime pool + 5 installed agents
  const seed = (extraPoolFields = {}) => {
    const xdg = mkTmp(t, 'sdlc-autorot-xdg-');
    const repo = mkTmp(t, 'sdlc-autorot-repo-');
    const cfgDir = path.join(xdg, 'opencode');
    const agentsDir = path.join(cfgDir, 'agents');
    fs.mkdirSync(agentsDir, { recursive: true });
    for (const name of rotator.MUSCLE_AGENT_FILES) {
      fs.writeFileSync(path.join(agentsDir, name), `---\ndescription: t\nmodel: opencode-go/subq-savant-1.4-free#max\n---\nbody\n`);
    }
    writePool(xdg, { ...VALID_POOL, ...extraPoolFields });
    return { xdg, repo, cfgDir, agentsDir, poolPath: path.join(cfgDir, 'muscle-pool.json'), env: { XDG_CONFIG_HOME: xdg } };
  };

  // Invalid non-boolean auto_rotate_on_429 fails strict validation
  const bad = seed({ auto_rotate_on_429: 'yes' });
  assert.equal(plugin.loadRuntimeMusclePool(bad.env), null);

  // 1. Absent or false -> cooldown written, agents untouched, no rotatedTo
  for (const extra of [{}, { auto_rotate_on_429: false }]) {
    const fx = seed(extra);
    const res = plugin.recordCooldownOnFailure(
      { error: { status: 429, message: 'Too Many Requests' }, model: 'opencode-go/subq-savant-1.4-free#max' },
      fx.repo,
      fx.env,
    );
    assert.equal(res.handled, true);
    assert.equal(res.escalated, true);
    assert.equal(res.rotatedTo, undefined);
    assert.match(fs.readFileSync(path.join(fx.agentsDir, 'implementer.md'), 'utf8'), /subq-savant-1\.4-free#max/);
    assert.ok(plugin.readCooldowns(path.join(fx.repo, '.sdlc')).length >= 1);
  }

  // 2. auto_rotate_on_429: true -> rotates slot1 -> slot2 atomically across agents/*.md and muscle-pool.json
  const fxOn = seed({ auto_rotate_on_429: true });
  const loadedOn = plugin.loadRuntimeMusclePool(fxOn.env);
  assert.equal(loadedOn.auto_rotate_on_429, true);
  const resOn = plugin.recordCooldownOnFailure(
    { error: { status: 429, message: 'Too Many Requests' }, model: 'opencode-go/subq-savant-1.4-free#max' },
    fxOn.repo,
    fxOn.env,
  );
  assert.equal(resOn.handled, true);
  assert.equal(resOn.rotatedTo, 'opencode-go/iceman-contributor-free');
  for (const name of rotator.MUSCLE_AGENT_FILES) {
    assert.match(fs.readFileSync(path.join(fxOn.agentsDir, name), 'utf8'), /model: opencode-go\/iceman-contributor-free/);
  }
  const poolAfter = JSON.parse(fs.readFileSync(fxOn.poolPath, 'utf8'));
  assert.equal(poolAfter.active_index, 1);
  assert.equal(poolAfter.auto_rotate_on_429, true);
  assert.ok(typeof poolAfter.rotated_at === 'string' && poolAfter.rotated_at.length > 0);
  assert.equal(fs.statSync(fxOn.poolPath).mode & 0o777, 0o600);

  // 3. Symlinked agents/implementer.md -> refused fail-open without throwing, cooldown still recorded
  const fxSym = seed({ auto_rotate_on_429: true });
  const extTarget = path.join(mkTmp(t, 'sdlc-autorot-ext-'), 'victim.md');
  fs.writeFileSync(extTarget, '---\nmodel: opencode-go/subq-savant-1.4-free#max\n---\n');
  fs.unlinkSync(path.join(fxSym.agentsDir, 'implementer.md'));
  fs.symlinkSync(extTarget, path.join(fxSym.agentsDir, 'implementer.md'));
  const resSym = plugin.recordCooldownOnFailure(
    { error: { status: 429, message: 'Too Many Requests' }, model: 'opencode-go/subq-savant-1.4-free#max' },
    fxSym.repo,
    fxSym.env,
  );
  assert.equal(resSym.handled, true);
  assert.equal(resSym.rotatedTo, undefined);
  assert.ok(plugin.readCooldowns(path.join(fxSym.repo, '.sdlc')).length >= 1);
  assert.match(fs.readFileSync(extTarget, 'utf8'), /subq-savant-1\.4-free#max/);
  assert.equal(JSON.parse(fs.readFileSync(fxSym.poolPath, 'utf8')).active_index, undefined);

  // 4. rotateRuntimeMuscle preserves auto_rotate_on_429: true
  const rotRes = await rotator.rotateRuntimeMuscle({
    root: fxOn.repo,
    env: fxOn.env,
  });
  assert.equal(rotRes.ok, true);
  assert.equal(rotRes.nextPin, 'console-openrouter2/baidu/ernie-5.5-flash-preview:free#high');
  assert.equal(JSON.parse(fs.readFileSync(fxOn.poolPath, 'utf8')).auto_rotate_on_429, true);

  // switch-muscle --runtime preserves auto_rotate_on_429: true and supports --auto-rotate / --no-auto-rotate
  const catalog = [
    { id: 'opencode-go/subq-savant-1.4-free', cost: { input: 0, output: 0 }, capabilities: { tools: true, tool_call: true, text: true } },
    { id: 'opencode-go/iceman-contributor-free', cost: { input: 0, output: 0 }, capabilities: { tools: true, tool_call: true, text: true } },
  ];
  await switcher.switchMuscle({
    runtime: true,
    pool: 'opencode-go/subq-savant-1.4-free#max,opencode-go/iceman-contributor-free',
    probeData: catalog,
    env: fxOn.env,
  });
  assert.equal(JSON.parse(fs.readFileSync(fxOn.poolPath, 'utf8')).auto_rotate_on_429, true);

  const cacheFile = path.join(mkTmp(t, 'sdlc-autorot-cache-'), 'cache.json');
  fs.writeFileSync(cacheFile, JSON.stringify({ fetched_at: new Date().toISOString(), catalog }));
  const offRes = spawnSync(
    process.execPath,
    [switchPath, '--runtime', '--no-auto-rotate', '--pool', 'opencode-go/subq-savant-1.4-free#max,opencode-go/iceman-contributor-free', '--probe-cache', cacheFile],
    { encoding: 'utf8', env: { ...process.env, XDG_CONFIG_HOME: fxOn.xdg } },
  );
  assert.equal(offRes.status, 0, offRes.stderr);
  assert.equal(JSON.parse(fs.readFileSync(fxOn.poolPath, 'utf8')).auto_rotate_on_429, undefined);

  const onRes = spawnSync(
    process.execPath,
    [switchPath, '--runtime', '--auto-rotate', '--pool', 'opencode-go/subq-savant-1.4-free#max,opencode-go/iceman-contributor-free', '--probe-cache', cacheFile],
    { encoding: 'utf8', env: { ...process.env, XDG_CONFIG_HOME: fxOn.xdg } },
  );
  assert.equal(onRes.status, 0, onRes.stderr);
  assert.equal(JSON.parse(fs.readFileSync(fxOn.poolPath, 'utf8')).auto_rotate_on_429, true);
});

test('H1 recordCooldownOnFailure: object model refs, provider.rate-limit, cascade guard, 4-slot round-robin, billing ignored', (t) => {
  const xdg = mkTmp(t, 'sdlc-h1-xdg-');
  const repo = mkTmp(t, 'sdlc-h1-repo-');
  const cfgDir = path.join(xdg, 'opencode');
  const agentsDir = path.join(cfgDir, 'agents');
  fs.mkdirSync(agentsDir, { recursive: true });
  const poolPath = path.join(cfgDir, 'muscle-pool.json');
  const env = { XDG_CONFIG_HOME: xdg };

  const fourPool = {
    schema: 'sdlc-lean/muscle-pool@1',
    updated_at: '2026-12-27T14:00:00.000Z',
    active_index: 0,
    auto_rotate_on_429: true,
    slots: [
      { id: 'console-openrouter/nvidia/nemotron-3.5-super-vl:free', variant: '', variants: '', probe_ok: true },
      { id: 'console-openrouter2/nvidia/nemotron-3.5-super-vl:free', variant: '', variants: '', probe_ok: true },
      { id: 'opencode-go/iceman-contributor-free', variant: '', variants: '', probe_ok: true },
      { id: 'opencode-go/beam-contributor', variant: 'max', variants: '', probe_ok: true },
    ],
  };
  writePool(xdg, fourPool);
  for (const name of ['explorer.md', 'implementer.md', 'test-writer.md', 'debugger.md', 'verifier.md']) {
    fs.writeFileSync(path.join(agentsDir, name), '---\nmodel: console-openrouter/nvidia/nemotron-3.5-super-vl:free\n---\n');
  }

  // Billing / non-rate-limit errors never trigger cooldown or rotation
  const goLimit = plugin.recordCooldownOnFailure(
    { model: { providerID: 'console-openrouter', id: 'nvidia/nemotron-3.5-super-vl:free', variant: 'default' }, error: { type: 'provider.go-limit' } },
    repo,
    env,
  );
  assert.equal(goLimit.handled, false);
  const payErr = plugin.recordCooldownOnFailure(
    { model: { providerID: 'console-openrouter', id: 'nvidia/nemotron-3.5-super-vl:free' }, error: { status: 402 } },
    repo,
    env,
  );
  assert.equal(payErr.handled, false);
  assert.equal(JSON.parse(fs.readFileSync(poolPath, 'utf8')).active_index, 0);

  // OpenCode 2.6.7 object model + provider.rate-limit rotates 0 -> 1
  const r0 = plugin.recordCooldownOnFailure(
    {
      attempt: 1,
      model: { providerID: 'console-openrouter', id: 'nvidia/nemotron-3.5-super-vl:free', variant: 'default' },
      error: { type: 'provider.rate-limit', status: 429 },
    },
    repo,
    env,
  );
  assert.equal(r0.handled, true);
  assert.equal(r0.rotatedTo, 'console-openrouter2/nvidia/nemotron-3.5-super-vl:free');
  assert.equal(JSON.parse(fs.readFileSync(poolPath, 'utf8')).active_index, 1);
  assert.ok(plugin.readCooldowns(path.join(repo, '.sdlc')).some((r) => r.model === 'console-openrouter/nvidia/nemotron-3.5-super-vl:free'));

  // Cascade guard: retry attempt 2 on same slot-0 model records cooldown without rotating 1 -> 2
  const r0Retry = plugin.recordCooldownOnFailure(
    {
      attempt: 2,
      model: { providerID: 'console-openrouter', id: 'nvidia/nemotron-3.5-super-vl:free', variant: 'default' },
      error: { type: 'provider.rate-limit', status: 429 },
    },
    repo,
    env,
  );
  assert.equal(r0Retry.handled, true);
  assert.equal(r0Retry.rotatedTo, undefined);
  assert.equal(JSON.parse(fs.readFileSync(poolPath, 'utf8')).active_index, 1);

  // Round-robin: failing slot 1 advances to slot 2 (iceman), failing slot 2 advances to slot 3 (beam)
  const r1 = plugin.recordCooldownOnFailure(
    {
      model: { providerID: 'console-openrouter2', id: 'nvidia/nemotron-3.5-super-vl:free' },
      error: { type: 'provider.rate-limit' },
    },
    repo,
    env,
  );
  assert.equal(r1.handled, true);
  assert.equal(r1.rotatedTo, 'opencode-go/iceman-contributor-free');
  assert.equal(JSON.parse(fs.readFileSync(poolPath, 'utf8')).active_index, 2);

  const r2 = plugin.recordCooldownOnFailure(
    {
      model: { providerID: 'opencode-go', id: 'iceman-contributor-free' },
      error: { type: 'provider.rate-limit' },
    },
    repo,
    env,
  );
  assert.equal(r2.handled, true);
  assert.equal(r2.rotatedTo, 'opencode-go/beam-contributor#max');
  assert.equal(JSON.parse(fs.readFileSync(poolPath, 'utf8')).active_index, 3);
});

test('recordCooldownOnFailure honors X-RateLimit-Reset (capped at 24h) and prevents bounce-back on daily 429', (t) => {
  const xdg = mkTmp(t, 'sdlc-daily-xdg-');
  const repo = mkTmp(t, 'sdlc-daily-repo-');
  const cfgDir = path.join(xdg, 'opencode');
  const agentsDir = path.join(cfgDir, 'agents');
  fs.mkdirSync(agentsDir, { recursive: true });
  writePool(xdg, {
    schema: 'sdlc-lean/muscle-pool@1',
    updated_at: '2026-12-29T00:00:00.000Z',
    active_index: 0,
    auto_rotate_on_429: true,
    slots: [
      { id: 'console-openrouter/nvidia/nemotron-3.5-super-vl:free', variant: '', variants: '', probe_ok: true },
      { id: 'console-openrouter2/nvidia/nemotron-3.5-super-vl:free', variant: '', variants: '', probe_ok: true },
      { id: 'opencode-go/iceman-contributor-free', variant: '', variants: '', probe_ok: true },
    ],
  });
  for (const name of ['explorer.md', 'implementer.md', 'test-writer.md', 'debugger.md', 'verifier.md']) {
    fs.writeFileSync(path.join(agentsDir, name), '---\nmodel: console-openrouter/nvidia/nemotron-3.5-super-vl:free\n---\n');
  }
  const env = { XDG_CONFIG_HOME: xdg };
  const now = Date.now();
  const resetIn14h = now + 14 * 3600_000;
  const r0 = plugin.recordCooldownOnFailure(
    {
      model: { providerID: 'console-openrouter', id: 'nvidia/nemotron-3.5-super-vl:free' },
      error: {
        type: 'provider.rate-limit',
        status: 429,
        message: 'Rate limit exceeded: free-models-per-day-high-balance.',
        response: {
          body: JSON.stringify({
            error: {
              message: 'Rate limit exceeded: free-models-per-day-high-balance.',
              code: 429,
              metadata: {
                limit_source: 'openrouter_free_tier_daily',
                headers: { 'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset': String(resetIn14h) },
              },
            },
          }),
        },
      },
    },
    repo,
    env,
  );
  assert.equal(r0.handled, true);
  assert.equal(r0.dailyExhausted, true);
  assert.equal(r0.rotatedTo, 'console-openrouter2/nvidia/nemotron-3.5-super-vl:free');
  const cooledMs = Date.parse(r0.cooledUntil);
  assert.ok(cooledMs >= resetIn14h - 2000 && cooledMs <= resetIn14h + 2000, `expected ~14h cooldown, got ${r0.cooledUntil}`);

  // Failing slot 1 skips daily-cooled slot 0 and advances to slot 2 (iceman)
  const r1 = plugin.recordCooldownOnFailure(
    {
      model: { providerID: 'console-openrouter2', id: 'nvidia/nemotron-3.5-super-vl:free' },
      error: {
        type: 'provider.rate-limit',
        status: 429,
        response: { headers: { 'X-RateLimit-Reset': String(now + 48 * 3600_000) } },
      },
    },
    repo,
    env,
  );
  assert.equal(r1.rotatedTo, 'opencode-go/iceman-contributor-free');
  assert.ok(Date.parse(r1.cooledUntil) <= now + 24 * 3600_000 + 5000, 'cooldown capped at 24h');
  assert.equal(JSON.parse(fs.readFileSync(path.join(cfgDir, 'muscle-pool.json'), 'utf8')).active_index, 2);
});

test('loadRuntimeMusclePool validates optional tier/reset_utc_hour/daily_cap and switch-muscle preserves them', async (t) => {
  const switcher = await import(pathToFileURL(switchPath).href);
  const xdg = mkTmp(t, 'sdlc-meta-xdg-');
  const env = { XDG_CONFIG_HOME: xdg };
  const validMetaPool = {
    schema: 'sdlc-lean/muscle-pool@1',
    updated_at: '2026-12-29T00:00:00.000Z',
    slots: [
      { id: 'opencode-go/subq-savant-1.4-free', variant: 'max', variants: 'max', probe_ok: true, tier: 1, reset_utc_hour: 0, daily_cap: 100 },
      { id: 'opencode-go/iceman-contributor-free', variant: '', variants: '', probe_ok: true, tier: 3, reset_utc_hour: 23, daily_cap: 100000 },
    ],
  };
  writePool(xdg, validMetaPool);
  const loaded = plugin.loadRuntimeMusclePool(env);
  assert.ok(loaded);
  assert.equal(loaded.slots[0].tier, 1);
  assert.equal(loaded.slots[0].reset_utc_hour, 0);
  assert.equal(loaded.slots[0].daily_cap, 100);
  assert.equal(loaded.slots[1].tier, 3);
  assert.equal(loaded.slots[1].reset_utc_hour, 23);
  assert.equal(loaded.slots[1].daily_cap, 100000);

  // switch-muscle --runtime preserves metadata for unchanged bareIds
  const catalog = [
    { id: 'opencode-go/subq-savant-1.4-free', cost: { input: 0, output: 0 }, capabilities: { tools: true, tool_call: true, text: true } },
    { id: 'opencode-go/iceman-contributor-free', cost: { input: 0, output: 0 }, capabilities: { tools: true, tool_call: true, text: true } },
  ];
  await switcher.switchMuscle({
    runtime: true,
    pool: 'opencode-go/subq-savant-1.4-free#max,opencode-go/iceman-contributor-free',
    probeData: catalog,
    syncAgents: false,
    env,
  });
  const preserved = plugin.loadRuntimeMusclePool(env);
  assert.equal(preserved.slots[0].tier, 1);
  assert.equal(preserved.slots[0].reset_utc_hour, 0);
  assert.equal(preserved.slots[0].daily_cap, 100);
  assert.equal(preserved.slots[1].tier, 3);

  // Invalid metadata rejected all-or-nothing
  const invalidCases = [
    { tier: 0 },
    { tier: 4 },
    { tier: 1.5 },
    { reset_utc_hour: -1 },
    { reset_utc_hour: 24 },
    { daily_cap: -1 },
    { daily_cap: 0 },
    { daily_cap: 100001 },
  ];
  for (const bad of invalidCases) {
    writePool(xdg, {
      ...validMetaPool,
      slots: [{ ...validMetaPool.slots[0], ...bad }, validMetaPool.slots[1]],
    });
    assert.equal(plugin.loadRuntimeMusclePool(env), null, JSON.stringify(bad));
  }
});
