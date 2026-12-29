// Tests for Global Daily-Quota Tracker & Empirical MUSCLE Rating Engine (0017).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const repoRoot = path.resolve(import.meta.dirname, '../..');
const plugin = await import(pathToFileURL(path.join(repoRoot, '.opencode/plugins/sdlc-lean.js')).href);
const managerPath = path.join(repoRoot, 'scripts/muscle-manager.mjs');
const manager = await import(pathToFileURL(managerPath).href);
const rotatePath = path.join(repoRoot, 'scripts/rotate-muscle.mjs');
const rotator = await import(pathToFileURL(rotatePath).href);

const mkTmp = (t, prefix = 'sdlc-mm-') => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};

const writePool = (xdg, obj) => {
  const dir = path.join(xdg, 'opencode');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, 'muscle-pool.json');
  fs.writeFileSync(file, JSON.stringify(obj, null, 2) + '\n', { mode: 0o600 });
  return file;
};

const seedAgents = (xdg, model) => {
  const agentsDir = path.join(xdg, 'opencode', 'agents');
  fs.mkdirSync(agentsDir, { recursive: true });
  for (const name of rotator.MUSCLE_AGENT_FILES) {
    fs.writeFileSync(path.join(agentsDir, name), `---\ndescription: t\nmodel: ${model}\n---\nbody\n`);
  }
  return agentsDir;
};

const makeTestDb = (dbPath, sessions, messages = [], parts = []) => {
  const py = `
import json, sqlite3, sys
db_path, s_json, m_json, p_json = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
con = sqlite3.connect(db_path)
con.execute("CREATE TABLE session_v2 (id TEXT PRIMARY KEY, parent_id TEXT, agent TEXT, model TEXT, idle_outcome TEXT, time_created INTEGER, time_updated INTEGER)")
con.execute("CREATE TABLE session_message (session_id TEXT, type TEXT, data TEXT)")
con.execute("CREATE TABLE session_part (session_id TEXT, type TEXT, data TEXT)")
for s in json.loads(s_json):
    con.execute("INSERT INTO session_v2 VALUES (?,?,?,?,?,?,?)", (s["id"], s["parent_id"], s["agent"], s["model"], s["idle_outcome"], s["time_created"], s["time_updated"]))
for m in json.loads(m_json):
    con.execute("INSERT INTO session_message VALUES (?,?,?)", (m["session_id"], m["type"], json.dumps(m["data"])))
for p in json.loads(p_json):
    con.execute("INSERT INTO session_part VALUES (?,?,?)", (p["session_id"], p["type"], json.dumps(p["data"])))
con.commit()
con.close()
`;
  const res = spawnSync('python3', ['-c', py, dbPath, JSON.stringify(sessions), JSON.stringify(messages), JSON.stringify(parts)], { encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
};

test('resolveMuscleStatePath enforces strict test isolation precedence', () => {
  assert.equal(
    plugin.resolveMuscleStatePath({ XDG_STATE_HOME: '/tmp/s', XDG_CONFIG_HOME: '/tmp/c', HOME: '/tmp/h' }),
    '/tmp/s/sdlc-lean/muscle-state.json',
  );
  assert.equal(
    plugin.resolveMuscleStatePath({ XDG_CONFIG_HOME: '/tmp/c', HOME: '/tmp/h' }),
    '/tmp/c/sdlc-lean-state/muscle-state.json',
  );
  assert.equal(
    plugin.resolveMuscleStatePath({ HOME: '/tmp/h' }),
    '/tmp/h/.local/state/sdlc-lean/muscle-state.json',
  );
  assert.equal(plugin.resolveMuscleStatePath({ XDG_STATE_HOME: 'relative/path' }), '');
  assert.equal(plugin.resolveMuscleStatePath({ XDG_CONFIG_HOME: 'relative/path' }), '');
});

test('loadMuscleState and saveMuscleState enforce 0o600 mode, symlink refusal, and max bytes', (t) => {
  const stateHome = mkTmp(t, 'sdlc-state-');
  const env = { XDG_STATE_HOME: stateHome };
  const empty = plugin.loadMuscleState(env);
  assert.equal(empty.schema, plugin.MUSCLE_STATE_SCHEMA);
  assert.deepEqual(empty.slots, {});

  const savedPath = plugin.saveMuscleState({
    schema: plugin.MUSCLE_STATE_SCHEMA,
    updated_at: '2026-12-29T12:00:00.000Z',
    slots: { 'opencode-go/iceman-contributor-free': { status: 'ready', strikes: 0 } },
  }, env);
  assert.equal(fs.statSync(savedPath).mode & 0o777, 0o600);
  assert.equal(fs.statSync(path.dirname(savedPath)).mode & 0o777, 0o700);
  assert.equal(plugin.loadMuscleState(env).slots['opencode-go/iceman-contributor-free'].status, 'ready');

  // Oversize refused
  assert.throws(() => plugin.saveMuscleState({
    schema: plugin.MUSCLE_STATE_SCHEMA,
    slots: { big: { note: 'x'.repeat(plugin.MUSCLE_STATE_MAX_BYTES + 100) } },
  }, env), /bytes/);

  // Corrupt JSON fails open
  fs.writeFileSync(savedPath, '{bad json');
  assert.deepEqual(plugin.loadMuscleState(env).slots, {});

  // Symlink target refused on both load and save
  const ext = path.join(mkTmp(t, 'sdlc-state-ext-'), 'muscle-state.json');
  fs.writeFileSync(ext, JSON.stringify({ schema: plugin.MUSCLE_STATE_SCHEMA, slots: { leak: { status: 'cooling' } } }));
  fs.unlinkSync(savedPath);
  fs.symlinkSync(ext, savedPath);
  assert.deepEqual(plugin.loadMuscleState(env).slots, {});
  assert.throws(() => plugin.saveMuscleState({ schema: plugin.MUSCLE_STATE_SCHEMA, slots: {} }, env), /symlink/i);
});

test('computeSlotRatings: neutral prior 85 at n=0, rewards reliability/speed/cleanliness, fails open on bad rows', () => {
  assert.equal(manager.PRIOR_WEIGHT, 5);
  assert.deepEqual(manager.computeSlotRatings(null), {});
  assert.deepEqual(manager.computeSlotRatings([]), {});

  const unrated = manager.computeSlotRatings(
    [{ model: 'console-nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b', idle_outcome: null, duration_sec: 5 }],
    { slotIds: ['console-nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b'], nowIso: '2026-12-29T12:00:00.000Z' },
  );
  assert.equal(unrated['console-nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b'].score, 85);
  assert.equal(unrated['console-nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b'].sample_n, 0);

  const rows = [
    null,
    'malformed',
    { model: 'bad-no-slash', idle_outcome: 'succeeded', duration_sec: 10 },
    ...Array.from({ length: 20 }, () => ({
      model: '{"providerID":"opencode-go","id":"iceman-contributor-free"}',
      idle_outcome: 'succeeded',
      duration_sec: 70,
      edit_errors: 0,
      last_step_cutoff: false,
      rate_limited_429: false,
    })),
    ...Array.from({ length: 20 }, (_, i) => ({
      model: 'opencode-go/beam-contributor#max',
      idle_outcome: i < 14 ? 'succeeded' : 'interrupted',
      duration_sec: 320,
      edit_errors: i % 3 === 0 ? 1 : 0,
      last_step_cutoff: i % 5 === 0,
      rate_limited_429: i % 6 === 0,
    })),
  ];
  const rated = manager.computeSlotRatings(rows, { nowIso: '2026-12-29T12:00:00.000Z' });
  const good = rated['opencode-go/iceman-contributor-free'];
  const weak = rated['opencode-go/beam-contributor'];
  assert.ok(good.score > weak.score, `expected ${good.score} > ${weak.score}`);
  assert.equal(good.ok_pct, 100);
  assert.equal(weak.stall_pct, 30);
  assert.equal(good.med_sec, 70);
  assert.equal(weak.med_sec, 320);
});

test('computeNextUtcResetMs and recordMuscleFailureInState escalating 429 ladder', () => {
  const t0 = Date.parse('2026-12-29T10:00:00.000Z');
  assert.equal(plugin.computeNextUtcResetMs(t0, 0), Date.parse('2026-12-30T00:00:00.000Z'));
  assert.equal(plugin.computeNextUtcResetMs(t0, 12), Date.parse('2026-12-29T12:00:00.000Z'));
  assert.equal(plugin.computeNextUtcResetMs(Date.parse('2026-12-29T12:00:00.000Z'), 12), Date.parse('2026-12-30T12:00:00.000Z'));

  const id = 'opencode-go/iceman-contributor-free';
  const baseState = {
    schema: plugin.MUSCLE_STATE_SCHEMA,
    updated_at: null,
    slots: { [id]: { rating: { score: 92.4, sample_n: 100 } } },
  };
  const s1 = plugin.recordMuscleFailureInState(baseState, id, { status: 429 }, { nowMs: t0 });
  assert.equal(s1.strikes, 1);
  assert.equal(s1.status, 'cooling');
  assert.equal(s1.dailyExhausted, false);
  assert.equal(s1.blockedUntilMs, t0 + 5 * 60_000);
  assert.equal(s1.nextState.slots[id].rating.score, 92.4);

  const s2 = plugin.recordMuscleFailureInState(s1.nextState, id, { status: 429 }, { nowMs: t0 + 6 * 60_000 });
  assert.equal(s2.strikes, 2);
  assert.equal(s2.status, 'cooling');
  assert.equal(s2.dailyExhausted, false);
  assert.equal(s2.blockedUntilMs, t0 + 6 * 60_000 + 30 * 60_000);

  const s3 = plugin.recordMuscleFailureInState(s2.nextState, id, { status: 429 }, { nowMs: t0 + 40 * 60_000 });
  assert.equal(s3.strikes, 3);
  assert.equal(s3.status, 'daily_exhausted');
  assert.equal(s3.dailyExhausted, true);
  assert.equal(s3.blockedUntilMs, Date.parse('2026-12-30T00:00:00.000Z'));

  // Window reset after > 2h starts back at strike 1
  const sReset = plugin.recordMuscleFailureInState(s3.nextState, id, { status: 429 }, { nowMs: t0 + 3 * 3600_000 });
  assert.equal(sReset.strikes, 1);
  assert.equal(sReset.status, 'cooling');

  // Explicit OpenRouter daily header jumps straight to daily_exhausted
  const resetAt = t0 + 11 * 3600_000;
  const sDaily = plugin.recordMuscleFailureInState(baseState, 'console-openrouter/nvidia/nemotron-3.5-super-vl:free', {
    status: 429,
    message: 'free-models-per-day',
    response: { headers: { 'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset': String(resetAt) } },
  }, { nowMs: t0 });
  assert.equal(sDaily.status, 'daily_exhausted');
  assert.equal(sDaily.dailyExhausted, true);
  assert.equal(sDaily.blockedUntilMs, resetAt);
  assert.equal(sDaily.nextState.slots['console-openrouter/nvidia/nemotron-3.5-super-vl:free'].last_reason, 'daily_header');
});

test('cross-repo global persistence, tiered selection, next-day auto-promotion, and hysteresis', async (t) => {
  const xdg = mkTmp(t, 'sdlc-xrepo-xdg-');
  const repoA = mkTmp(t, 'sdlc-xrepo-a-');
  const repoB = mkTmp(t, 'sdlc-xrepo-b-');
  const env = { XDG_CONFIG_HOME: xdg };
  const s0 = 'console-openrouter/nvidia/nemotron-3.5-super-vl:free';
  const s1 = 'opencode-go/iceman-contributor-free';
  const s2 = 'opencode-go/beam-contributor';
  writePool(xdg, {
    schema: 'sdlc-lean/muscle-pool@1',
    updated_at: '2026-12-29T00:00:00.000Z',
    active_index: 0,
    auto_rotate_on_429: true,
    slots: [
      { id: s0, variant: '', variants: '', probe_ok: true, tier: 1, reset_utc_hour: 0 },
      { id: s1, variant: '', variants: '', probe_ok: true, tier: 2 },
      { id: s2, variant: 'max', variants: 'max', probe_ok: true, tier: 2 },
    ],
  });
  const agentsDir = seedAgents(xdg, s0);

  // Exhaust s0 in repoA via explicit daily 429
  const now = Date.now();
  const rA = plugin.recordCooldownOnFailure({
    model: { providerID: 'console-openrouter', id: 'nvidia/nemotron-3.5-super-vl:free' },
    error: { status: 429, message: 'free-models-per-day', response: { headers: { 'X-RateLimit-Reset': String(now + 3600_000) } } },
  }, repoA, env);
  assert.equal(rA.handled, true);
  assert.equal(rA.dailyExhausted, true);
  assert.equal(rA.rotatedTo, s1);

  // repoB has NO .sdlc/cooldown.jsonl, yet rotateRuntimeMuscle skips globally exhausted s0
  const rotB = await rotator.rotateRuntimeMuscle({ root: repoB, env, dryRun: true });
  assert.equal(rotB.ok, true);
  assert.equal(rotB.nextPin, `${s2}#max`);

  // Before reset expires, reconcileMusclePromotion keeps s1 active
  const before = plugin.reconcileMusclePromotion(env, { nowMs: now + 60_000, cooldownDir: path.join(repoB, '.sdlc') });
  assert.equal(before.changed, false);

  // After reset expires, reconcileMusclePromotion clears lock and auto-promotes back to Tier-1 s0
  const after = plugin.reconcileMusclePromotion(env, { nowMs: now + 3700_000, cooldownDir: path.join(repoB, '.sdlc') });
  assert.equal(after.changed, true);
  assert.equal(after.from, s1);
  assert.equal(after.to, s0);
  assert.equal(after.expired, 1);
  assert.match(fs.readFileSync(path.join(agentsDir, 'implementer.md'), 'utf8'), /console-openrouter\/nvidia\/nemotron-3\.5-super-vl:free/);
  assert.equal(plugin.loadMuscleState(env).slots[s0].status, 'ready');

  // Hysteresis: equal-tier score delta < +2.0 does NOT churn; >= +2.0 DOES promote
  const st = plugin.loadMuscleState(env);
  st.slots[s1] = { status: 'ready', blocked_until: null, strikes: 0, rating: { score: 88.0, sample_n: 50 } };
  st.slots[s2] = { status: 'ready', blocked_until: null, strikes: 0, rating: { score: 89.9, sample_n: 50 } };
  plugin.saveMuscleState(st, env);
  writePool(xdg, {
    schema: 'sdlc-lean/muscle-pool@1',
    updated_at: '2026-12-29T00:00:00.000Z',
    active_index: 0,
    auto_rotate_on_429: true,
    slots: [
      { id: s1, variant: '', variants: '', probe_ok: true, tier: 2 },
      { id: s2, variant: 'max', variants: 'max', probe_ok: true, tier: 2 },
    ],
  });
  seedAgents(xdg, s1);
  assert.equal(plugin.reconcileMusclePromotion(env, { nowMs: now + 4000_000 }).changed, false);

  st.slots[s2].rating.score = 90.0;
  plugin.saveMuscleState(st, env);
  const prom = plugin.reconcileMusclePromotion(env, { nowMs: now + 4000_000 });
  assert.equal(prom.changed, true);
  assert.equal(prom.to, `${s2}#max`);
});

test('muscle-manager CLI: --help, status, set-tier, exhaust, clear, rate (node:sqlite + python3 fallback), missing/symlink db exit 2', (t) => {
  const xdg = mkTmp(t, 'sdlc-cli-xdg-');
  const dbDir = mkTmp(t, 'sdlc-cli-db-');
  const env = { ...process.env, XDG_CONFIG_HOME: xdg };
  delete env.XDG_STATE_HOME;
  const s0 = 'console-openrouter/nvidia/nemotron-3.5-super-vl:free';
  const s1 = 'opencode-go/iceman-contributor-free';
  writePool(xdg, {
    schema: 'sdlc-lean/muscle-pool@1',
    updated_at: '2026-12-29T00:00:00.000Z',
    active_index: 0,
    auto_rotate_on_429: true,
    slots: [
      { id: s0, variant: '', variants: '', probe_ok: true },
      { id: s1, variant: '', variants: '', probe_ok: true },
    ],
  });
  seedAgents(xdg, s0);

  const help = spawnSync(process.execPath, [managerPath, '--help'], { encoding: 'utf8', env });
  assert.equal(help.status, 0);
  assert.match(help.stdout, /set-tier/);

  const stRes = spawnSync(process.execPath, [managerPath, 'status', '--json'], { encoding: 'utf8', env });
  assert.equal(stRes.status, 0, stRes.stderr);
  assert.equal(JSON.parse(stRes.stdout).slots.length, 2);

  const tierRes = spawnSync(process.execPath, [managerPath, 'set-tier', '0', '1', '--reset-hour', '6', '--daily-cap', '50', '--json'], { encoding: 'utf8', env });
  assert.equal(tierRes.status, 0, tierRes.stderr);
  assert.equal(JSON.parse(tierRes.stdout).slot.tier, 1);
  assert.equal(JSON.parse(tierRes.stdout).slot.reset_utc_hour, 6);
  assert.equal(JSON.parse(tierRes.stdout).slot.daily_cap, 50);

  const exRes = spawnSync(process.execPath, [managerPath, 'exhaust', 'active', '--hours', '4', '--json'], { encoding: 'utf8', env });
  assert.equal(exRes.status, 0, exRes.stderr);
  const exJson = JSON.parse(exRes.stdout);
  assert.equal(exJson.exhausted, s0);
  assert.equal(exJson.promotion.to, s1);

  const clrRes = spawnSync(process.execPath, [managerPath, 'clear', 'all', '--json'], { encoding: 'utf8', env });
  assert.equal(clrRes.status, 0, clrRes.stderr);
  assert.equal(JSON.parse(clrRes.stdout).cleared.length, 2);

  const selRes = spawnSync(process.execPath, [managerPath, 'select', '--json'], { encoding: 'utf8', env });
  assert.equal(selRes.status, 0, selRes.stderr);
  assert.equal(JSON.parse(selRes.stdout).to, s0);

  // Missing DB -> exit 2
  const missRes = spawnSync(process.execPath, [managerPath, 'rate', '--db', path.join(dbDir, 'nope.db')], { encoding: 'utf8', env });
  assert.equal(missRes.status, 2);

  // Symlink DB -> exit 2
  const realDb = path.join(dbDir, 'opencode.db');
  const nowMs = Date.now();
  makeTestDb(
    realDb,
    [
      { id: 'c1', parent_id: 'r1', agent: 'implementer', model: JSON.stringify({ providerID: 'opencode-go', id: 'iceman-contributor-free' }), idle_outcome: 'succeeded', time_created: nowMs - 100_000, time_updated: nowMs - 20_000 },
      { id: 'c2', parent_id: 'r1', agent: 'explorer', model: JSON.stringify({ providerID: 'console-openrouter', id: 'nvidia/nemotron-3.5-super-vl:free' }), idle_outcome: 'interrupted', time_created: nowMs - 120_000, time_updated: nowMs - 10_000 },
    ],
    [{ session_id: 'c2', type: 'assistant', data: { error: { status: 429, message: 'Too Many Requests' } } }],
    [{ session_id: 'c2', type: 'tool', data: { name: 'edit', state: { status: 'error' } } }],
  );
  const symDb = path.join(dbDir, 'link.db');
  fs.symlinkSync(realDb, symDb);
  const symRes = spawnSync(process.execPath, [managerPath, 'rate', '--db', symDb], { encoding: 'utf8', env });
  assert.equal(symRes.status, 2);

  // Default loader (node:sqlite on Node 22+, fallback on Node 20)
  const rateNode = spawnSync(process.execPath, [managerPath, 'rate', '--db', realDb, '--json'], { encoding: 'utf8', env });
  assert.equal(rateNode.status, 0, rateNode.stderr);
  const rateNodeJson = JSON.parse(rateNode.stdout);
  assert.equal(rateNodeJson.sample_runs, 2);

  // Forced python3 ?mode=ro fallback produces identical scores
  const ratePy = spawnSync(process.execPath, [managerPath, 'rate', '--db', realDb, '--force-python', '--dry-run', '--json'], { encoding: 'utf8', env });
  assert.equal(ratePy.status, 0, ratePy.stderr);
  const ratePyJson = JSON.parse(ratePy.stdout);
  assert.equal(ratePyJson.slots[0].score, rateNodeJson.slots[0].score);
  assert.equal(ratePyJson.slots[1].score, rateNodeJson.slots[1].score);
  assert.equal(fs.statSync(path.join(xdg, 'sdlc-lean-state', 'muscle-state.json')).mode & 0o777, 0o600);
});

test('node --test workers with default process.env never mutate global muscle-state.json', (t) => {
  const stateHome = mkTmp(t, 'sdlc-no-leak-state-');
  const repo = mkTmp(t, 'sdlc-no-leak-repo-');
  const prevStateHome = process.env.XDG_STATE_HOME;
  process.env.XDG_STATE_HOME = stateHome;
  t.after(() => {
    if (prevStateHome === undefined) delete process.env.XDG_STATE_HOME;
    else process.env.XDG_STATE_HOME = prevStateHome;
  });

  const res = plugin.recordCooldownOnFailure(
    { error: { status: 429, message: 'Too Many Requests' }, model: 'opencode-go/beam-contributor#max' },
    repo,
  );
  assert.equal(res.handled, true);
  assert.equal(fs.existsSync(path.join(stateHome, 'sdlc-lean', 'muscle-state.json')), false);
});

test('opencode-go retryAfterMs (>=30m) and Retry-After header classify daily exhaustion on strike 1', () => {
  const now = Date.UTC(2026, 11, 29, 16, 52, 22);
  const empty = { schema: plugin.MUSCLE_STATE_SCHEMA, updated_at: null, slots: {} };

  // Real opencode-go/beam-contributor 429 payload: generic message, no x-ratelimit headers, retryAfterMs until 00:00Z
  const opencodeGo = plugin.recordMuscleFailureInState(
    empty,
    'opencode-go/beam-contributor',
    {
      type: 'provider.rate-limit',
      status: 429,
      message: 'Rate limit exceeded. Please try again later.',
      response: { body: '{"error":{"type":"rate_limit_error","message":"Rate limit exceeded. Please try again later."}}' },
      retryAfterMs: 25_658_000,
    },
    { nowMs: now, resetUtcHour: 0 },
  );
  assert.equal(opencodeGo.status, 'daily_exhausted');
  assert.equal(opencodeGo.dailyExhausted, true);
  assert.equal(opencodeGo.strikes, 1);
  assert.equal(opencodeGo.blockedUntilMs, now + 25_658_000);

  // Short burst retryAfterMs (15s) stays transient strike 1 (5m default), NOT daily exhausted
  const shortBurst = plugin.recordMuscleFailureInState(
    empty,
    'opencode-go/beam-contributor',
    { type: 'provider.rate-limit', status: 429, retryAfterMs: 15_000 },
    { nowMs: now },
  );
  assert.equal(shortBurst.status, 'cooling');
  assert.equal(shortBurst.dailyExhausted, false);
  assert.equal(shortBurst.blockedUntilMs, now + 5 * 60_000);

  // RFC 9110 Retry-After HTTP-date (>= 30m) also triggers immediate daily exhaustion, clamped at 24h
  const httpDate = plugin.recordMuscleFailureInState(
    empty,
    'opencode-go/iceman-contributor-free',
    {
      status: 429,
      response: { headers: { 'Retry-After': 'Wed, 30 Dec 2026 00:00:00 GMT' } },
    },
    { nowMs: now },
  );
  assert.equal(httpDate.status, 'daily_exhausted');
  assert.equal(httpDate.dailyExhausted, true);
  assert.equal(httpDate.blockedUntilMs, Date.UTC(2026, 11, 30, 0, 0, 0));

  // Hostile/negative/zero retryAfterMs fails safe; excessive value clamps at 24h
  const hostile = plugin.recordMuscleFailureInState(
    empty,
    'opencode-go/beam-contributor',
    { status: 429, retryAfterMs: -100, response: { headers: { 'Retry-After': '0' } } },
    { nowMs: now },
  );
  assert.equal(hostile.status, 'cooling');
  assert.equal(hostile.dailyExhausted, false);
  const clamped = plugin.recordMuscleFailureInState(
    empty,
    'opencode-go/beam-contributor',
    { status: 429, retryAfterMs: 999_999_999_999 },
    { nowMs: now },
  );
  assert.equal(clamped.dailyExhausted, true);
  assert.equal(clamped.blockedUntilMs, now + 24 * 3600_000);
});

test('reconcileMusclePromotion preserves strikes across short cooling expiry so header-less 429s escalate 1->2->3', (t) => {
  const xdg = mkTmp(t, 'sdlc-strikes-xdg-');
  const env = { ...process.env, XDG_CONFIG_HOME: xdg };
  delete env.XDG_STATE_HOME;
  const s0 = 'console-nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b';
  const s1 = 'opencode-go/iceman-contributor-free';
  writePool(xdg, {
    schema: 'sdlc-lean/muscle-pool@1',
    updated_at: '2026-12-29T00:00:00.000Z',
    active_index: 1,
    auto_rotate_on_429: true,
    slots: [
      { id: s0, variant: 'high', variants: 'none|low|high', probe_ok: true, tier: 1, reset_mode: 'rolling' },
      { id: s1, variant: '', variants: '', probe_ok: true, tier: 2 },
    ],
  });
  seedAgents(xdg, s1);

  const t0 = Date.UTC(2026, 11, 29, 23, 40, 0);
  // Strike 1 (5m cooling)
  const r1 = plugin.recordMuscleFailureInState(plugin.loadMuscleState(env), s0, { status: 429, message: 'Too Many Requests' }, { nowMs: t0, resetMode: 'rolling' });
  assert.equal(r1.strikes, 1);
  assert.equal(r1.status, 'cooling');
  plugin.saveMuscleState(r1.nextState, env);

  // At t0 + 6m, cooling expires — reconcileMusclePromotion must NOT wipe strikes within 2h window
  const promo1 = plugin.reconcileMusclePromotion(env, { nowMs: t0 + 6 * 60_000 });
  assert.equal(promo1.changed, true);
  assert.equal(promo1.to, `${s0}#high`);
  const stAfter1 = plugin.loadMuscleState(env);
  assert.equal(stAfter1.slots[s0].status, 'ready');
  assert.equal(stAfter1.slots[s0].strikes, 1);

  // Strike 2 at t0 + 7m escalates to 30m cooling (NOT reset back to Strike 1!)
  const r2 = plugin.recordMuscleFailureInState(stAfter1, s0, { status: 429, message: 'Too Many Requests' }, { nowMs: t0 + 7 * 60_000, resetMode: 'rolling' });
  assert.equal(r2.strikes, 2);
  assert.equal(r2.status, 'cooling');
  assert.equal(r2.blockedUntilMs, t0 + 37 * 60_000);
  plugin.saveMuscleState(r2.nextState, env);

  // At t0 + 38m, cooling expires with strikes still 2
  plugin.reconcileMusclePromotion(env, { nowMs: t0 + 38 * 60_000 });
  const stAfter2 = plugin.loadMuscleState(env);
  assert.equal(stAfter2.slots[s0].strikes, 2);

  // Strike 3 at t0 + 39m locks daily_exhausted for full rolling 24h (even though 00:00Z was crossed!)
  const t3 = t0 + 39 * 60_000;
  const r3 = plugin.recordMuscleFailureInState(stAfter2, s0, { status: 429, message: 'Too Many Requests' }, { nowMs: t3, resetMode: 'rolling' });
  assert.equal(r3.strikes, 3);
  assert.equal(r3.status, 'daily_exhausted');
  assert.equal(r3.dailyExhausted, true);
  assert.equal(r3.blockedUntilMs, t3 + 24 * 3600_000);
  plugin.saveMuscleState(r3.nextState, env);

  // After rolling 24h expires, daily_exhausted clears AND resets strikes to 0
  plugin.reconcileMusclePromotion(env, { nowMs: t3 + 24 * 3600_000 + 1000 });
  const stAfterReset = plugin.loadMuscleState(env);
  assert.equal(stAfterReset.slots[s0].status, 'ready');
  assert.equal(stAfterReset.slots[s0].strikes, 0);

  // set-tier --reset-mode rolling + exhaust without --hours/--until defaults to rolling 24h
  const setMode = spawnSync(process.execPath, [managerPath, 'set-tier', '1', '2', '--reset-mode', 'rolling', '--json'], { encoding: 'utf8', env });
  assert.equal(setMode.status, 0, setMode.stderr);
  assert.equal(JSON.parse(setMode.stdout).slot.reset_mode, 'rolling');

  const badMode = spawnSync(process.execPath, [managerPath, 'set-tier', '1', '2', '--reset-mode', 'weekly'], { encoding: 'utf8', env });
  assert.equal(badMode.status, 2);

  const beforeEx = Date.now();
  const exRoll = spawnSync(process.execPath, [managerPath, 'exhaust', '1', '--dry-run', '--json'], { encoding: 'utf8', env });
  assert.equal(exRoll.status, 0, exRoll.stderr);
  const blockedMs = Date.parse(JSON.parse(exRoll.stdout).blocked_until);
  assert.ok(blockedMs >= beforeEx + 23.9 * 3600_000 && blockedMs <= beforeEx + 24.1 * 3600_000, 'rolling exhaust defaults to ~24h');
});

test('OrcaRouter err_free_prompt_cap (HTTP 400) aborts retry, prefers cross-provider >128K slot, and keeps 0 strikes', (t) => {
  const xdg = mkTmp(t, 'sdlc-promptcap-xdg-');
  const repo = mkTmp(t, 'sdlc-promptcap-repo-');
  const env = { ...process.env, XDG_CONFIG_HOME: xdg };
  delete env.XDG_STATE_HOME;
  const s0 = 'console-orcarouter/deepseek/deepseek-v4.1-flash-1214-free';
  const s1SameAccount = 'console-orcarouter/z-ai/glm-5.3-flash-free';
  const s2CrossAccount = 'opencode-go/iceman-contributor-free';
  writePool(xdg, {
    schema: 'sdlc-lean/muscle-pool@1',
    updated_at: '2026-12-29T00:00:00.000Z',
    active_index: 0,
    auto_rotate_on_429: true,
    slots: [
      { id: s0, variant: 'max', variants: 'high|max', probe_ok: true, tier: 1 },
      { id: s1SameAccount, variant: '', variants: '', probe_ok: true, tier: 1 },
      { id: s2CrossAccount, variant: '', variants: '', probe_ok: true, tier: 2 },
    ],
  });
  seedAgents(xdg, `${s0}#max`);

  const errPayload = {
    type: 'provider.rate-limit',
    status: 400,
    message: 'This prompt is longer than the free tier allows for a single request.',
    response: {
      body: JSON.stringify({
        error: {
          message: 'This prompt is longer than the free tier allows for a single request.',
          type: 'invalid_request_error',
          code: 'free_rate_limited',
          metadata: { reason: 'err_free_prompt_cap', retryable: false },
        },
      }),
    },
  };
  const res = plugin.recordCooldownOnFailure({ model: `${s0}#max`, error: errPayload }, repo, env);
  assert.equal(res.handled, true);
  assert.equal(res.dailyExhausted, undefined);
  assert.equal(res.abortRetry, true);
  assert.equal(res.rotatedTo, s2CrossAccount);

  const st = plugin.loadMuscleState(env).slots[s0];
  assert.equal(st.status, 'cooling');
  assert.equal(st.strikes, 0);
  assert.equal(st.last_reason, 'prompt_cap_400');
  assert.match(fs.readFileSync(path.join(xdg, 'opencode', 'agents', 'implementer.md'), 'utf8'), /opencode-go\/iceman-contributor-free/);
});
