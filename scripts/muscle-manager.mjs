#!/usr/bin/env node
/**
 * Unified MUSCLE daily-quota manager & empirical rating engine.
 *
 * Zero dependencies (Node builtins only; Node 20/22/24 compatible).
 * Works from both layouts:
 * - global install: ~/.config/opencode/scripts/muscle-manager.mjs -> ../plugins/sdlc-lean.js
 * - repo checkout:  scripts/muscle-manager.mjs -> ../.opencode/plugins/sdlc-lean.js
 *
 * Usage:
 *   node scripts/muscle-manager.mjs status [--json]
 *   node scripts/muscle-manager.mjs rate [--days 7] [--db <path>] [--dry-run] [--json] [--force-python]
 *   node scripts/muscle-manager.mjs select [--dry-run] [--json]
 *   node scripts/muscle-manager.mjs exhaust <idx|id|active> [--hours <N>|--until <ISO>|--utc-midnight] [--dry-run] [--json]
 *   node scripts/muscle-manager.mjs clear <idx|id|all> [--json]
 *   node scripts/muscle-manager.mjs set-tier <idx|id> <1|2|3> [--reset-hour <0..23>] [--daily-cap <N>] [--json]
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { writeRuntimePoolAtomic } from './rotate-muscle.mjs';

export const PRIOR_WEIGHT = 5;
export const PRIOR_SCORE = 85;
// Smooth Bayesian priors tuned so n = 0 naturally evaluates to exactly 85.0:
// 50 * 0.88 + 20 * (1 - 0.15) + 15 * 0.70 + 15 * (1 - 0.10) = 44 + 17 + 10.5 + 13.5 = 85.0
const PRIOR_RELIABILITY = 0.88;
const PRIOR_IMPURITY = 0.15;
const PRIOR_SPEED = 0.70;
const PRIOR_QUOTA_PENALTY = 0.10;
const MAX_MANUAL_HOURS = 24;
const MAX_MS = MAX_MANUAL_HOURS * 60 * 60 * 1000;
const STRIKE_WINDOW_MS = 2 * 60 * 60 * 1000;
const MUSCLE_AGENTS = Object.freeze(['explorer', 'implementer', 'test-writer', 'debugger', 'verifier']);
const EDIT_TOOLS = new Set(['edit', 'write', 'patch', 'apply_patch']);
const RATE_LIMIT_RE = /\b429\b|rate.?limit|too many requests|free-models-per-day/i;
const STEP_CUTOFF_RE = /step limit|maximum steps|steps exhausted/i;

const loadPlugin = async () => {
  const candidates = [
    path.resolve(import.meta.dirname, '..', 'plugins', 'sdlc-lean.js'),
    path.resolve(import.meta.dirname, '..', '.opencode', 'plugins', 'sdlc-lean.js'),
  ];
  let lastErr;
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) {
        return await import(pathToFileURL(candidate).href);
      }
    } catch (err) {
      lastErr = err;
    }
  }
  throw new Error(`Cannot locate sdlc-lean.js plugin${lastErr ? `: ${lastErr.message}` : ''}`);
};

const defaultDbPath = (env = process.env) => {
  const xdgData = typeof env?.XDG_DATA_HOME === 'string' ? env.XDG_DATA_HOME.trim() : '';
  if (xdgData !== '' && path.isAbsolute(xdgData)) {
    return path.join(xdgData, 'opencode', 'opencode.db');
  }
  const home = typeof env?.HOME === 'string' && env.HOME.trim() !== '' ? env.HOME.trim() : os.homedir();
  return path.join(home, '.local', 'share', 'opencode', 'opencode.db');
};

const _round1 = (n) => Math.round(n * 10) / 10;
const _clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

const _median = (nums) => {
  if (!nums.length) return 0;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

const _normalizeBareModel = (raw) => {
  if (!raw) return '';
  let obj = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return '';
    if (trimmed.startsWith('{')) {
      try { obj = JSON.parse(trimmed); } catch { return ''; }
    } else {
      const bare = trimmed.split('#')[0].trim();
      return bare.includes('/') ? bare : '';
    }
  }
  if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
    const p = typeof obj.providerID === 'string' ? obj.providerID.trim() : (typeof obj.provider === 'string' ? obj.provider.trim() : '');
    const id = typeof obj.id === 'string' ? obj.id.trim() : (typeof obj.model === 'string' ? obj.model.trim() : '');
    if (!p || !id) return '';
    return (id.startsWith(`${p}/`) ? id : `${p}/${id}`).split('#')[0];
  }
  return '';
};

const _neutralRating = (ratedAt) => ({
  score: PRIOR_SCORE,
  ok_pct: 0,
  stall_pct: 0,
  edit_err_pct: 0,
  med_sec: 0,
  sample_n: 0,
  rated_at: ratedAt,
});

/**
 * Pure empirical rating engine with Bayesian prior smoothing (k = PRIOR_WEIGHT, neutral = 85.0).
 */
export const computeSlotRatings = (rows, opts = {}) => {
  const ratedAt = typeof opts?.nowIso === 'string' ? opts.nowIso : new Date().toISOString();
  const buckets = new Map();
  const ensureBucket = (id) => {
    let b = buckets.get(id);
    if (!b) {
      b = { n: 0, ok: 0, stalls: 0, fails: 0, editErrRuns: 0, cutoffRuns: 0, rateLimitedRuns: 0, durations: [] };
      buckets.set(id, b);
    }
    return b;
  };

  if (Array.isArray(rows)) {
    for (const row of rows) {
      if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
      const bareId = _normalizeBareModel(row.model);
      if (!bareId || bareId === '__proto__' || bareId === 'constructor' || bareId === 'prototype') continue;
      const durRaw = Number(row.duration_sec);
      const dur = Number.isFinite(durRaw) && durRaw >= 0 ? durRaw : 0;
      const outcome = row.idle_outcome ?? null;
      if (outcome === null && dur < 30) continue;

      const b = ensureBucket(bareId);
      b.n += 1;
      if (outcome === 'succeeded') b.ok += 1;
      else if (outcome === 'interrupted') b.stalls += 1;
      else if (outcome === 'failed') b.fails += 1;
      if (Number(row.edit_errors) > 0) b.editErrRuns += 1;
      if (row.last_step_cutoff === true || Number(row.last_step_cutoff) > 0) b.cutoffRuns += 1;
      if (row.rate_limited_429 === true || Number(row.rate_limited_429) > 0) b.rateLimitedRuns += 1;
      if (Number.isFinite(durRaw) && durRaw >= 0) b.durations.push(durRaw);
    }
  }

  const out = {};
  for (const [bareId, b] of buckets.entries()) {
    const { n } = b;
    if (n === 0) {
      out[bareId] = _neutralRating(ratedAt);
      continue;
    }
    const medSecRaw = _median(b.durations);
    const reliability = (b.ok + PRIOR_WEIGHT * PRIOR_RELIABILITY) / (n + PRIOR_WEIGHT);
    const cleanliness = 1 - Math.min(1, ((b.editErrRuns * 0.7 + b.cutoffRuns * 0.3) + PRIOR_WEIGHT * PRIOR_IMPURITY) / (n + PRIOR_WEIGHT));
    const rawSpeed = _clamp(1 - (medSecRaw - 60) / 360, 0.2, 1.0);
    const speed = (rawSpeed * n + PRIOR_WEIGHT * PRIOR_SPEED) / (n + PRIOR_WEIGHT);
    const quotaHealth = 1 - Math.min(1, (b.rateLimitedRuns * 4 + PRIOR_WEIGHT * PRIOR_QUOTA_PENALTY) / (n + PRIOR_WEIGHT));
    const score = _round1(50 * reliability + 20 * cleanliness + 15 * speed + 15 * quotaHealth);
    out[bareId] = {
      score,
      ok_pct: _round1((b.ok / n) * 100),
      stall_pct: _round1((b.stalls / n) * 100),
      edit_err_pct: _round1((b.editErrRuns / n) * 100),
      med_sec: Math.round(medSecRaw),
      sample_n: n,
      rated_at: ratedAt,
    };
  }

  if (Array.isArray(opts?.slotIds)) {
    for (const rawId of opts.slotIds) {
      const bareId = _normalizeBareModel(rawId);
      if (bareId && !Object.prototype.hasOwnProperty.call(out, bareId)) {
        out[bareId] = _neutralRating(ratedAt);
      }
    }
  }
  return out;
};

const _chunk = (arr, size = 200) => {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
};

const _summarizeTelemetry = (sessions, msgFlags, partFlags) => sessions.map((s) => {
  const created = Number(s.time_created);
  const updated = Number(s.time_updated);
  const durSec = Number.isFinite(created) && Number.isFinite(updated) && updated >= created
    ? (updated - created) / 1000
    : 0;
  const mf = msgFlags.get(s.id) || { cutoff: false, rateLimited: false };
  const editErrs = partFlags.get(s.id) || 0;
  return {
    model: s.model,
    idle_outcome: s.idle_outcome ?? null,
    duration_sec: durSec,
    edit_errors: editErrs,
    last_step_cutoff: mf.cutoff,
    rate_limited_429: mf.rateLimited,
  };
});

const _loadTelemetryViaNodeSqlite = async (dbPath, cutoffMs) => {
  const mod = await import('node:sqlite');
  if (typeof mod?.DatabaseSync !== 'function') {
    const err = new Error('node:sqlite DatabaseSync unavailable');
    err.code = 'ERR_NO_NODE_SQLITE';
    throw err;
  }
  const db = new mod.DatabaseSync(dbPath, { readOnly: true });
  try {
    const phAgents = MUSCLE_AGENTS.map(() => '?').join(',');
    const sessions = db.prepare(`
      SELECT id, model, idle_outcome, time_created, time_updated
      FROM session_v2
      WHERE parent_id IS NOT NULL
        AND agent IN (${phAgents})
        AND time_created >= ?
    `).all(...MUSCLE_AGENTS, cutoffMs);
    if (!sessions.length) return [];

    const msgFlags = new Map();
    const partFlags = new Map();
    const ids = sessions.map((s) => s.id);
    for (const chunk of _chunk(ids)) {
      const ph = chunk.map(() => '?').join(',');
      const msgRows = db.prepare(`
        SELECT session_id,
               json_extract(data, '$.finish') AS finish,
               json_extract(data, '$.error') AS error
        FROM session_message
        WHERE session_id IN (${ph})
          AND (json_extract(data, '$.finish') = 'length' OR json_extract(data, '$.error') IS NOT NULL)
      `).all(...chunk);
      for (const m of msgRows) {
        const cur = msgFlags.get(m.session_id) || { cutoff: false, rateLimited: false };
        const errText = m.error == null ? '' : (typeof m.error === 'string' ? m.error : JSON.stringify(m.error));
        if (m.finish === 'length' || STEP_CUTOFF_RE.test(errText)) cur.cutoff = true;
        if (RATE_LIMIT_RE.test(errText)) cur.rateLimited = true;
        msgFlags.set(m.session_id, cur);
      }

      const partRows = db.prepare(`
        SELECT session_id,
               json_extract(data, '$.name') AS name,
               json_extract(data, '$.tool') AS tool
        FROM session_part
        WHERE session_id IN (${ph})
          AND type = 'tool'
          AND json_extract(data, '$.state.status') = 'error'
      `).all(...chunk);
      for (const p of partRows) {
        const toolName = String(p.name || p.tool || '').toLowerCase();
        if (EDIT_TOOLS.has(toolName)) {
          partFlags.set(p.session_id, (partFlags.get(p.session_id) || 0) + 1);
        }
      }
    }
    return _summarizeTelemetry(sessions, msgFlags, partFlags);
  } finally {
    db.close();
  }
};

const _PY_TELEMETRY_SCRIPT = `
import json, os, re, sqlite3, sys, urllib.parse
db_path, cutoff_ms = sys.argv[1], int(sys.argv[2])
if os.path.islink(db_path) or not os.path.isfile(db_path):
    sys.stderr.write("refused: symlinked or non-regular db\\n")
    sys.exit(2)
uri = "file:" + urllib.parse.quote(db_path, safe="/") + "?mode=ro"
con = sqlite3.connect(uri, uri=True)
con.row_factory = sqlite3.Row
rate_re = re.compile(r"\\b429\\b|rate.?limit|too many requests|free-models-per-day", re.I)
cut_re = re.compile(r"step limit|maximum steps|steps exhausted", re.I)
edit_tools = {"edit", "write", "patch", "apply_patch"}
try:
    agents = ("explorer", "implementer", "test-writer", "debugger", "verifier")
    sessions = [dict(r) for r in con.execute(
        "SELECT id, model, idle_outcome, time_created, time_updated "
        "FROM session_v2 WHERE parent_id IS NOT NULL "
        "AND agent IN (?,?,?,?,?) AND time_created >= ?",
        (*agents, cutoff_ms),
    ).fetchall()]
    if not sessions:
        print("[]")
        sys.exit(0)
    ids = [s["id"] for s in sessions]
    msg_flags = {}
    part_flags = {}
    for i in range(0, len(ids), 200):
        ch = ids[i:i+200]
        ph = ",".join("?" * len(ch))
        for m in con.execute(
            f"SELECT session_id, json_extract(data, '$.finish') AS finish, "
            f"json_extract(data, '$.error') AS error FROM session_message "
            f"WHERE session_id IN ({ph}) "
            f"AND (json_extract(data, '$.finish') = 'length' OR json_extract(data, '$.error') IS NOT NULL)",
            ch,
        ):
            sid = m["session_id"]
            cur = msg_flags.setdefault(sid, {"cutoff": False, "rateLimited": False})
            err_text = "" if m["error"] is None else str(m["error"])
            if m["finish"] == "length" or cut_re.search(err_text):
                cur["cutoff"] = True
            if rate_re.search(err_text):
                cur["rateLimited"] = True
        for p in con.execute(
            f"SELECT session_id, json_extract(data, '$.name') AS name, "
            f"json_extract(data, '$.tool') AS tool FROM session_part "
            f"WHERE session_id IN ({ph}) AND type = 'tool' "
            f"AND json_extract(data, '$.state.status') = 'error'",
            ch,
        ):
            tname = str(p["name"] or p["tool"] or "").lower()
            if tname in edit_tools:
                sid = p["session_id"]
                part_flags[sid] = part_flags.get(sid, 0) + 1
    out = []
    for s in sessions:
        c = s["time_created"] or 0
        u = s["time_updated"] or 0
        dur = (u - c) / 1000.0 if isinstance(c, (int, float)) and isinstance(u, (int, float)) and u >= c else 0.0
        mf = msg_flags.get(s["id"], {"cutoff": False, "rateLimited": False})
        out.append({
            "model": s["model"],
            "idle_outcome": s["idle_outcome"],
            "duration_sec": dur,
            "edit_errors": part_flags.get(s["id"], 0),
            "last_step_cutoff": mf["cutoff"],
            "rate_limited_429": mf["rateLimited"],
        })
    print(json.dumps(out))
finally:
    con.close()
`;

const _loadTelemetryViaPython = (dbPath, cutoffMs) => {
  const res = spawnSync(
    'python3',
    ['-c', _PY_TELEMETRY_SCRIPT, dbPath, String(Math.floor(cutoffMs))],
    { shell: false, timeout: 15000, maxBuffer: 64 * 1024 * 1024, encoding: 'utf8' },
  );
  if (!res || res.error) {
    const err = new Error(`python3 sqlite3 fallback failed: ${res?.error?.message || 'spawn error'}`);
    err.code = 'ERR_DB_FALLBACK';
    throw err;
  }
  if (res.status !== 0) {
    const err = new Error((res.stderr || `python3 exited ${res.status}`).trim());
    err.code = res.status === 2 ? 'EINVAL_SYMLINK' : 'ERR_DB_FALLBACK';
    throw err;
  }
  return JSON.parse(res.stdout || '[]');
};

/**
 * Load MUSCLE child-session metadata strictly read-only, refusing symlinks and non-regular files.
 */
export const loadMuscleTelemetry = async (dbPath, { days = 7, forcePython = false, nowMs = Date.now(), env = process.env } = {}) => {
  const target = typeof dbPath === 'string' && dbPath.trim() !== '' ? path.resolve(dbPath.trim()) : defaultDbPath(env);
  let st;
  try {
    st = fs.lstatSync(target);
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      const e = new Error(`OpenCode database not found: ${target}`);
      e.code = 'ENOENT';
      throw e;
    }
    throw err;
  }
  if (st.isSymbolicLink() || !st.isFile()) {
    const e = new Error(`Refusing symlinked or non-regular database: ${target}`);
    e.code = 'EINVAL_SYMLINK';
    throw e;
  }
  const winDays = Number(days);
  if (!Number.isFinite(winDays) || winDays <= 0 || winDays > 365) {
    const e = new Error(`Invalid --days value: ${days} (expected 1..365)`);
    e.code = 'EINVAL_DAYS';
    throw e;
  }
  const cutoffMs = nowMs - winDays * MAX_MS;
  if (forcePython !== true) {
    try {
      return await _loadTelemetryViaNodeSqlite(target, cutoffMs);
    } catch (err) {
      const code = err?.code;
      const msg = String(err?.message || '');
      const unavailable = code === 'ERR_UNKNOWN_BUILTIN_MODULE'
        || code === 'ERR_MODULE_NOT_FOUND'
        || code === 'ERR_NO_NODE_SQLITE'
        || /No such built-in module|Cannot find package 'node:sqlite'/i.test(msg);
      if (!unavailable) throw err;
    }
  }
  return _loadTelemetryViaPython(target, cutoffMs);
};

const _expireStateForDisplay = (state, nowMs) => {
  const slots = {};
  for (const [id, entry] of Object.entries(state?.slots || {})) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    if (entry.status && entry.status !== 'ready') {
      const exp = Date.parse(entry.blocked_until || '');
      if (!entry.blocked_until || !Number.isFinite(exp) || exp <= nowMs) {
        const prevWindowMs = Date.parse(typeof entry.strike_window_start === 'string' ? entry.strike_window_start : '');
        const windowExpired = !Number.isFinite(prevWindowMs) || (nowMs - prevWindowMs) > STRIKE_WINDOW_MS;
        const resetStrikes = entry.status === 'daily_exhausted' || windowExpired;
        slots[id] = {
          ...entry,
          status: 'ready',
          blocked_until: null,
          ...(resetStrikes ? { strikes: 0, strike_window_start: null } : {}),
        };
        continue;
      }
    } else if (Number.isInteger(entry.strikes) && entry.strikes > 0) {
      const prevWindowMs = Date.parse(typeof entry.strike_window_start === 'string' ? entry.strike_window_start : '');
      if (!Number.isFinite(prevWindowMs) || (nowMs - prevWindowMs) > STRIKE_WINDOW_MS) {
        slots[id] = { ...entry, strikes: 0, strike_window_start: null };
        continue;
      }
    }
    slots[id] = entry;
  }
  return { ...state, slots };
};

const _formatQuotaStatus = (entry, nowMs) => {
  const status = entry?.status || 'ready';
  if (status === 'ready') return 'READY';
  const expMs = Date.parse(entry?.blocked_until || '');
  if (!Number.isFinite(expMs) || expMs <= nowMs) return 'READY';
  if (status === 'cooling') {
    const mins = Math.max(1, Math.ceil((expMs - nowMs) / 60_000));
    return `COOLING (${mins}m)`;
  }
  const iso = new Date(expMs).toISOString();
  return `EXHAUSTED until ${iso.slice(0, 10)} ${iso.slice(11, 16)}Z`;
};

const _buildScoreboardRows = (rt, state, nowMs) => {
  const activeIdx = Number.isInteger(rt.active_index) && rt.active_index >= 0 && rt.active_index < rt.slots.length
    ? rt.active_index
    : 0;
  const viewState = _expireStateForDisplay(state, nowMs);
  return rt.slots.map((slot, index) => {
    const entry = viewState.slots[slot.id] || {};
    const rating = entry.rating && typeof entry.rating === 'object' ? entry.rating : null;
    const tier = Number.isInteger(slot.tier) ? slot.tier : 2;
    const score = rating && typeof rating.score === 'number' ? rating.score : PRIOR_SCORE;
    const sampleN = rating && Number.isInteger(rating.sample_n) ? rating.sample_n : 0;
    const okPct = rating && typeof rating.ok_pct === 'number' ? rating.ok_pct : null;
    const stallPct = rating && typeof rating.stall_pct === 'number' ? rating.stall_pct : null;
    const medSec = rating && typeof rating.med_sec === 'number' ? rating.med_sec : null;
    const strikes = Number.isInteger(entry.strikes) ? entry.strikes : 0;
    return {
      active: index === activeIdx,
      index,
      pin: rt.pins[index],
      id: slot.id,
      tier,
      reset_utc_hour: Number.isInteger(slot.reset_utc_hour) ? slot.reset_utc_hour : 0,
      reset_mode: slot.reset_mode === 'rolling' ? 'rolling' : 'utc',
      ...(Number.isInteger(slot.daily_cap) ? { daily_cap: slot.daily_cap } : {}),
      score,
      sample_n: sampleN,
      ok_pct: okPct,
      stall_pct: stallPct,
      med_sec: medSec,
      status: entry.status || 'ready',
      quota_display: _formatQuotaStatus(entry, nowMs),
      blocked_until: entry.blocked_until || null,
      strikes,
    };
  });
};

const _formatScoreboardTable = (rows) => {
  const lines = [
    '| Act | Idx | Pin | Tier | Score (n) | 7d OK% / Stall% / Med-s | Quota Status | Strikes |',
    '|---|---|---|---|---|---|---|---|',
  ];
  for (const r of rows) {
    const metrics = r.sample_n > 0
      ? `${r.ok_pct.toFixed(1)}% / ${r.stall_pct.toFixed(1)}% / ${r.med_sec}s`
      : 'unrated';
    lines.push(
      `| ${r.active ? '*' : ' '} | ${r.index} | ${r.pin} | T${r.tier} | ${r.score.toFixed(1)} (${r.sample_n}) | ${metrics} | ${r.quota_display} | ${r.strikes} |`,
    );
  }
  return lines.join('\n') + '\n';
};

const _resolveSlotIndex = (rt, target) => {
  const raw = String(target ?? '').trim();
  if (!raw) return -1;
  if (raw === 'active') {
    return Number.isInteger(rt.active_index) && rt.active_index >= 0 && rt.active_index < rt.slots.length
      ? rt.active_index
      : 0;
  }
  if (/^\d+$/.test(raw)) {
    const idx = Number(raw);
    return idx >= 0 && idx < rt.slots.length ? idx : -1;
  }
  const bare = raw.split('#')[0];
  return rt.slots.findIndex((s, i) => rt.pins[i] === raw || s.id === bare);
};

const _printHelp = () => {
  console.log([
    'Usage: node scripts/muscle-manager.mjs <command> [options]',
    '',
    'Commands:',
    '  status [--json]',
    '  rate [--days 7] [--db <path>] [--dry-run] [--json] [--force-python]',
    '  select [--dry-run] [--json]',
    '  exhaust <idx|id|active> [--hours <N>|--until <ISO>|--utc-midnight] [--dry-run] [--json]',
    '  clear <idx|id|all> [--json]',
    '  set-tier <idx|id> <1|2|3> [--reset-hour <0..23>] [--reset-mode <utc|rolling>] [--daily-cap <N>] [--json]',
    '  --help, -h',
  ].join('\n'));
};

const _parseFlags = (args) => {
  const pos = [];
  const flags = {};
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (a === '--json') flags.json = true;
    else if (a === '--dry-run') flags.dryRun = true;
    else if (a === '--utc-midnight') flags.utcMidnight = true;
    else if (a === '--force-python') flags.forcePython = true;
    else if (a === '--help' || a === '-h') flags.help = true;
    else if (a === '--days' || a === '--db' || a === '--hours' || a === '--until' || a === '--reset-hour' || a === '--reset-mode' || a === '--daily-cap') {
      const val = args[++i];
      if (val === undefined) throw new Error(`${a} requires a value`);
      flags[a.slice(2)] = val;
    } else if (a.startsWith('-')) {
      throw new Error(`Unknown flag: ${a}`);
    } else {
      pos.push(a);
    }
  }
  return { pos, flags };
};

const _runCli = async () => {
  const argv = process.argv.slice(2);
  if (argv.length === 0 || argv[0] === '--help' || argv[0] === '-h' || argv[0] === 'help') {
    _printHelp();
    return 0;
  }
  const cmd = argv[0];
  const { pos, flags } = _parseFlags(argv.slice(1));
  if (flags.help) {
    _printHelp();
    return 0;
  }

  const plugin = await loadPlugin();
  const env = process.env;
  const nowMs = Date.now();
  const rt = plugin.loadRuntimeMusclePool(env);
  const poolPath = plugin.resolveRuntimePoolPath(env);
  if (!rt || !poolPath) {
    console.error('no runtime muscle-pool.json found; bootstrap with: npm run switch:muscle -- --runtime --pool <s1>,<s2>[,...] --probe-file <probe.json>');
    return 2;
  }
  const cooldownDir = path.join(process.cwd(), '.sdlc');

  if (cmd === 'status') {
    const state = plugin.loadMuscleState(env);
    const rows = _buildScoreboardRows(rt, state, nowMs);
    if (flags.json) console.log(JSON.stringify({ schema: plugin.MUSCLE_STATE_SCHEMA, slots: rows }));
    else process.stdout.write(_formatScoreboardTable(rows));
    return 0;
  }

  if (cmd === 'rate') {
    const days = flags.days !== undefined ? Number(flags.days) : 7;
    const telemetry = await loadMuscleTelemetry(flags.db, {
      days,
      forcePython: flags.forcePython === true,
      nowMs,
      env,
    });
    const ratings = computeSlotRatings(telemetry, {
      nowIso: new Date(nowMs).toISOString(),
      slotIds: rt.slots.map((s) => s.id),
    });
    const prev = plugin.loadMuscleState(env);
    const nextSlots = { ...(prev.slots || {}) };
    for (const slot of rt.slots) {
      const r = ratings[slot.id];
      if (!r) continue;
      nextSlots[slot.id] = { ...(nextSlots[slot.id] || { status: 'ready', blocked_until: null, strikes: 0 }), rating: r };
    }
    const nextState = { schema: plugin.MUSCLE_STATE_SCHEMA, updated_at: new Date(nowMs).toISOString(), slots: nextSlots };
    if (!flags.dryRun) {
      plugin.saveMuscleState(nextState, env);
    }
    const rows = _buildScoreboardRows(rt, nextState, nowMs);
    if (flags.json) console.log(JSON.stringify({ schema: plugin.MUSCLE_STATE_SCHEMA, dryRun: Boolean(flags.dryRun), sample_runs: telemetry.length, slots: rows }));
    else process.stdout.write(_formatScoreboardTable(rows));
    return 0;
  }

  if (cmd === 'select') {
    const promo = plugin.reconcileMusclePromotion(env, {
      force: true,
      dryRun: flags.dryRun === true,
      nowMs,
      cooldownDir,
    });
    if (flags.json) console.log(JSON.stringify(promo));
    else if (promo.changed) console.log(`${flags.dryRun ? 'dry-run: ' : ''}selected: ${promo.from} -> ${promo.to}`);
    else if (promo.reason === 'all-cooling') console.error('all free MUSCLE slots cooling — escalate (never auto-paid)');
    else console.log(`active slot already best: ${promo.activePin}`);
    if (promo.reason === 'all-cooling') return 1;
    if (promo.reason === 'no-runtime-pool') return 2;
    return 0;
  }

  if (cmd === 'exhaust') {
    const target = pos[0];
    const idx = _resolveSlotIndex(rt, target);
    if (idx < 0) {
      console.error(`[muscle-manager] slot not found: ${target ?? '(missing)'}`);
      return 2;
    }
    const slot = rt.slots[idx];
    let untilMs;
    if (flags.until !== undefined) {
      const parsed = Date.parse(flags.until);
      if (!Number.isFinite(parsed) || parsed <= nowMs) {
        console.error(`[muscle-manager] --until must be a future ISO timestamp: ${flags.until}`);
        return 2;
      }
      untilMs = Math.min(parsed, nowMs + MAX_MS);
    } else if (flags.hours !== undefined) {
      const hrs = Number(flags.hours);
      if (!Number.isFinite(hrs) || hrs <= 0 || hrs > MAX_MANUAL_HOURS) {
        console.error(`[muscle-manager] --hours must be > 0 and <= ${MAX_MANUAL_HOURS}: ${flags.hours}`);
        return 2;
      }
      untilMs = nowMs + Math.round(hrs * 3600_000);
    } else if (!flags.utcMidnight && slot.reset_mode === 'rolling') {
      untilMs = nowMs + MAX_MS;
    } else {
      const hour = flags.utcMidnight ? 0 : (Number.isInteger(slot.reset_utc_hour) ? slot.reset_utc_hour : 0);
      untilMs = Math.min(plugin.computeNextUtcResetMs(nowMs, hour), nowMs + MAX_MS);
    }

    const prev = plugin.loadMuscleState(env);
    const prevEntry = prev.slots?.[slot.id] || {};
    const nextEntry = {
      ...prevEntry,
      status: 'daily_exhausted',
      blocked_until: new Date(untilMs).toISOString(),
      last_reason: 'manual_exhaust',
    };
    const nextState = {
      schema: plugin.MUSCLE_STATE_SCHEMA,
      updated_at: new Date(nowMs).toISOString(),
      slots: { ...(prev.slots || {}), [slot.id]: nextEntry },
    };
    if (!flags.dryRun) {
      plugin.saveMuscleState(nextState, env);
    }
    const promo = flags.dryRun
      ? { changed: false, reason: 'dry-run', candidate: plugin.selectBestMuscleSlot(rt, nextState, { nowMs, cooldownDir })?.pin ?? null }
      : plugin.reconcileMusclePromotion(env, { force: true, nowMs, cooldownDir });
    const payload = { ok: true, exhausted: rt.pins[idx], blocked_until: nextEntry.blocked_until, promotion: promo };
    if (flags.json) console.log(JSON.stringify(payload));
    else console.log(`exhausted ${rt.pins[idx]} until ${nextEntry.blocked_until}${promo.to ? `; promoted -> ${promo.to}` : ''}`);
    return 0;
  }

  if (cmd === 'clear') {
    const target = pos[0];
    if (!target) {
      console.error('[muscle-manager] clear requires <idx|id|all>');
      return 2;
    }
    const prev = plugin.loadMuscleState(env);
    const nextSlots = { ...(prev.slots || {}) };
    const cleared = [];
    if (target === 'all') {
      for (const slot of rt.slots) {
        const prevEntry = nextSlots[slot.id] || {};
        nextSlots[slot.id] = {
          ...prevEntry,
          status: 'ready',
          blocked_until: null,
          strikes: 0,
          strike_window_start: null,
          last_reason: null,
        };
        cleared.push(slot.id);
      }
    } else {
      const idx = _resolveSlotIndex(rt, target);
      if (idx < 0) {
        console.error(`[muscle-manager] slot not found: ${target}`);
        return 2;
      }
      const id = rt.slots[idx].id;
      const prevEntry = nextSlots[id] || {};
      nextSlots[id] = {
        ...prevEntry,
        status: 'ready',
        blocked_until: null,
        strikes: 0,
        strike_window_start: null,
        last_reason: null,
      };
      cleared.push(id);
    }
    plugin.saveMuscleState({ schema: plugin.MUSCLE_STATE_SCHEMA, updated_at: new Date(nowMs).toISOString(), slots: nextSlots }, env);
    if (flags.json) console.log(JSON.stringify({ ok: true, cleared }));
    else console.log(`cleared: ${cleared.join(', ')}`);
    return 0;
  }

  if (cmd === 'set-tier') {
    const target = pos[0];
    const tierRaw = pos[1];
    const idx = _resolveSlotIndex(rt, target);
    if (idx < 0) {
      console.error(`[muscle-manager] slot not found: ${target ?? '(missing)'}`);
      return 2;
    }
    const tier = Number(tierRaw);
    if (!Number.isInteger(tier) || tier < 1 || tier > 3) {
      console.error(`[muscle-manager] tier must be 1, 2, or 3: ${tierRaw ?? '(missing)'}`);
      return 2;
    }
    const updatedSlot = { ...rt.slots[idx], tier };
    if (flags['reset-hour'] !== undefined) {
      const hr = Number(flags['reset-hour']);
      if (!Number.isInteger(hr) || hr < 0 || hr > 23) {
        console.error(`[muscle-manager] --reset-hour must be integer 0..23: ${flags['reset-hour']}`);
        return 2;
      }
      updatedSlot.reset_utc_hour = hr;
    }
    if (flags['reset-mode'] !== undefined) {
      const mode = String(flags['reset-mode']).trim();
      if (mode !== 'utc' && mode !== 'rolling') {
        console.error(`[muscle-manager] --reset-mode must be utc or rolling: ${flags['reset-mode']}`);
        return 2;
      }
      updatedSlot.reset_mode = mode;
    }
    if (flags['daily-cap'] !== undefined) {
      const cap = Number(flags['daily-cap']);
      if (!Number.isInteger(cap) || cap < 1 || cap > 100000) {
        console.error(`[muscle-manager] --daily-cap must be integer 1..100000: ${flags['daily-cap']}`);
        return 2;
      }
      updatedSlot.daily_cap = cap;
    }
    const nextSlots = rt.slots.map((s, i) => (i === idx ? updatedSlot : s));
    const record = {
      schema: rt.schema,
      updated_at: new Date(nowMs).toISOString(),
      active_index: Number.isInteger(rt.active_index) ? rt.active_index : 0,
      ...(rt.auto_rotate_on_429 === true ? { auto_rotate_on_429: true } : {}),
      slots: nextSlots,
    };
    writeRuntimePoolAtomic(poolPath, record, plugin.RUNTIME_POOL_MAX_BYTES);
    if (flags.json) console.log(JSON.stringify({ ok: true, index: idx, pin: rt.pins[idx], slot: updatedSlot }));
    else console.log(`updated slot ${idx} (${rt.pins[idx]}): tier=T${tier}${updatedSlot.reset_utc_hour !== undefined ? ` reset_utc_hour=${updatedSlot.reset_utc_hour}` : ''}${updatedSlot.reset_mode !== undefined ? ` reset_mode=${updatedSlot.reset_mode}` : ''}${updatedSlot.daily_cap !== undefined ? ` daily_cap=${updatedSlot.daily_cap}` : ''}`);
    return 0;
  }

  console.error(`[muscle-manager] unknown command: ${cmd}`);
  return 2;
};

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  try {
    const code = await _runCli();
    process.exit(code);
  } catch (err) {
    console.error(`[muscle-manager] ERROR: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(2);
  }
}
