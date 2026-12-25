#!/usr/bin/env node
// scripts/metric-gate.mjs
//
// Fail-closed multi-pillar metric regression gate.
// Zero dependencies (Node builtins only).
//
// Usage:
//   node scripts/metric-gate.mjs check  --baseline <rel.json> --current <rel.json> [--json] [--root <dir>]
//   node scripts/metric-gate.mjs freeze --current <rel.json> --rules <rel.json> --out <rel.json> [--commit <sha>] [--force] [--root <dir>]
//
// Exit codes:
//   0 - PASS (check) or freeze succeeded
//   1 - FAIL (regression, missing/non-finite metric, or hard-bound breach)
//   2 - Error (bad args, malformed JSON, schema/hash mismatch, symlink/path escape, --out exists without --force)

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const BASELINE_SCHEMA = 'sdlc-lean/metric-baseline@1';
const VALID_DIRECTIONS = new Set(['lower_is_better', 'higher_is_better', 'exact_or_higher', 'exact']);
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

// Repository root: parent of scripts/.
const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const fail = (code, message) => {
  const err = new Error(message);
  err.name = 'MetricGateError';
  err.code = code;
  throw err;
};

const isPlainObject = (value) => (
  value !== null && typeof value === 'object' && !Array.isArray(value)
);

// Resolve and contain a relative path to `root`. Mirrors scripts/perf-gate.mjs:
// rejects empty, non-string, NUL, absolute paths, ".." segments, and symlink escapes.
export const containRepoPath = (root, relInput, label = 'path') => {
  if (typeof relInput !== 'string' || relInput === '' || relInput.includes('\0')) {
    fail('invalid-path', `${label} requires a non-empty relative path`);
  }
  if (path.isAbsolute(relInput)) {
    fail('invalid-path', `${label} must be relative to repo root, got absolute path: ${relInput}`);
  }
  const segments = relInput.split(/[\\/]/);
  if (segments.includes('..')) {
    fail('invalid-path', `${label} must not contain ".." segments: ${relInput}`);
  }
  const absRoot = path.resolve(root);
  const abs = path.resolve(absRoot, relInput);
  const rel = path.relative(absRoot, abs);
  if (rel === '' || rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) {
    fail('invalid-path', `${label} escapes repo root: ${relInput}`);
  }
  // Witness entry with lstat/readlink before realpath.
  let lst = null;
  try {
    lst = fs.lstatSync(abs);
  } catch {
    lst = null;
  }
  if (lst && lst.isSymbolicLink()) {
    try {
      fs.readlinkSync(abs);
    } catch {
      // Fall through to realpath containment which will fail closed.
    }
  }
  let realRoot;
  try {
    realRoot = fs.realpathSync(absRoot);
  } catch {
    fail('invalid-path', `repo root cannot be resolved: ${absRoot}`);
  }
  let realTarget;
  try {
    realTarget = fs.realpathSync(abs);
  } catch {
    let ancestor = abs;
    while (!fs.existsSync(ancestor) && path.dirname(ancestor) !== ancestor) {
      ancestor = path.dirname(ancestor);
    }
    let realAncestor;
    try {
      realAncestor = fs.realpathSync(ancestor);
    } catch {
      fail('invalid-path', `${label} cannot be resolved: ${relInput}`);
    }
    const remainder = path.relative(ancestor, abs);
    realTarget = remainder ? path.join(realAncestor, remainder) : realAncestor;
  }
  const relReal = path.relative(realRoot, realTarget);
  if (relReal === '' || relReal === '..' || relReal.startsWith('..' + path.sep) || path.isAbsolute(relReal)) {
    fail('invalid-path', `${label} escapes repo root via symlink: ${relInput}`);
  }
  // Return lexical abs so openSync(O_NOFOLLOW) rejects a symlink swapped in after containment.
  return abs;
};

const canonicalize = (value) => {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (isPlainObject(value)) {
    const out = {};
    for (const key of Object.keys(value).sort()) {
      if (FORBIDDEN_KEYS.has(key)) continue;
      if (value[key] !== undefined) out[key] = canonicalize(value[key]);
    }
    return out;
  }
  return value;
};

/**
 * Deterministic SHA-256 hex digest over a canonicalized metrics object.
 */
export const computeMetricsHash = (metrics) => {
  if (!isPlainObject(metrics)) {
    fail('invalid-schema', 'metrics must be a plain object');
  }
  const canonical = JSON.stringify(canonicalize(metrics));
  return crypto.createHash('sha256').update(canonical, 'utf8').digest('hex');
};

const extractCurrentMap = (current) => {
  if (!isPlainObject(current)) {
    fail('invalid-schema', 'current metrics must be a JSON object');
  }
  if (Object.hasOwn(current, 'metrics')) {
    if (!isPlainObject(current.metrics)) {
      fail('invalid-schema', 'current.metrics must be a JSON object');
    }
    return current.metrics;
  }
  return current;
};

const readJsonContained = (absPath, label) => {
  const O_NOFOLLOW = fs.constants.O_NOFOLLOW ?? 0;
  let fd;
  try {
    fd = fs.openSync(absPath, fs.constants.O_RDONLY | O_NOFOLLOW);
  } catch (err) {
    if (err && err.code === 'ELOOP') {
      fail('invalid-path', `${label} is a symlink: ${absPath}`);
    }
    fail('read-error', `cannot read ${label} ${absPath}: ${err.message}`);
  }
  let text;
  try {
    const st = fs.fstatSync(fd);
    if (!st.isFile()) {
      fail('invalid-path', `${label} is not a regular file: ${absPath}`);
    }
    text = fs.readFileSync(fd, 'utf8');
  } catch (err) {
    if (err && err.name === 'MetricGateError') throw err;
    fail('read-error', `cannot read ${label} ${absPath}: ${err.message}`);
  } finally {
    try { fs.closeSync(fd); } catch { /* already closed */ }
  }
  try {
    return JSON.parse(text);
  } catch (err) {
    fail('invalid-json', `cannot parse JSON ${label} ${absPath}: ${err.message}`);
  }
};

const writeJsonAtomic = (absPath, obj, force = false) => {
  let existing = null;
  try {
    existing = fs.lstatSync(absPath);
  } catch (err) {
    if (!err || err.code !== 'ENOENT') {
      fail('write-error', `cannot inspect output path ${absPath}: ${err.message}`);
    }
  }
  if (existing) {
    if (existing.isSymbolicLink()) {
      fail('invalid-path', `output path is a symlink: ${absPath}`);
    }
    if (!existing.isFile()) {
      fail('invalid-path', `output path is not a regular file: ${absPath}`);
    }
    if (!force) {
      fail('output-exists', `output file already exists (pass --force to overwrite): ${absPath}`);
    }
  }
  const dir = path.dirname(absPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const O_NOFOLLOW = fs.constants.O_NOFOLLOW ?? 0;
  const tmpName = `.${path.basename(absPath)}.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
  const tmpPath = path.join(dir, tmpName);
  const payload = Buffer.from(JSON.stringify(obj, null, 2) + '\n', 'utf8');
  let fd;
  let wroteTmp = false;
  try {
    const flags = fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | O_NOFOLLOW;
    fd = fs.openSync(tmpPath, flags, 0o644);
    wroteTmp = true;
    const st = fs.fstatSync(fd);
    if (!st.isFile()) {
      fail('write-error', `temp output is not a regular file: ${tmpPath}`);
    }
    let off = 0;
    while (off < payload.length) {
      off += fs.writeSync(fd, payload, off, payload.length - off);
    }
    fs.closeSync(fd);
    fd = undefined;
    // Re-check destination before atomic rename so symlinks are refused.
    try {
      const dst = fs.lstatSync(absPath);
      if (dst.isSymbolicLink()) {
        fail('invalid-path', `output path became a symlink: ${absPath}`);
      }
      if (!dst.isFile()) {
        fail('invalid-path', `output path is not a regular file: ${absPath}`);
      }
      if (!force) {
        fail('output-exists', `output file already exists (pass --force to overwrite): ${absPath}`);
      }
    } catch (err) {
      if (err && err.name === 'MetricGateError') throw err;
      if (!err || err.code !== 'ENOENT') throw err;
    }
    fs.renameSync(tmpPath, absPath);
    wroteTmp = false;
  } catch (err) {
    if (err && err.name === 'MetricGateError') throw err;
    fail('write-error', `cannot write output ${absPath}: ${err.message}`);
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch { /* already closed */ }
    }
    if (wroteTmp) {
      try { fs.unlinkSync(tmpPath); } catch { /* best effort */ }
    }
  }
};

const validateOptionalBound = (val, label) => {
  if (val === undefined) return undefined;
  if (typeof val !== 'number' || !Number.isFinite(val)) {
    fail('invalid-schema', `${label} must be a finite number`);
  }
  return val;
};

const validateOptionalTolerance = (val, label) => {
  const n = validateOptionalBound(val, label);
  if (n !== undefined && n < 0) {
    fail('invalid-schema', `${label} must be >= 0`);
  }
  return n;
};

/**
 * Freeze a baseline object from current metric measurements and rule specs.
 */
export const freezeBaseline = (current, rules, { commit, now } = {}) => {
  const curMap = extractCurrentMap(current);
  if (!isPlainObject(rules)) {
    fail('invalid-schema', 'rules must be a plain JSON object');
  }
  const names = Object.keys(rules).filter((k) => !FORBIDDEN_KEYS.has(k)).sort();
  if (names.length === 0) {
    fail('invalid-schema', 'rules must define at least one metric');
  }
  const metrics = {};
  for (const name of names) {
    const rule = rules[name];
    if (!isPlainObject(rule)) {
      fail('invalid-schema', `rule for metric "${name}" must be an object`);
    }
    if (!VALID_DIRECTIONS.has(rule.direction)) {
      fail('invalid-direction', `invalid direction for metric "${name}": ${rule.direction}`);
    }
    const cur = Object.hasOwn(curMap, name) ? curMap[name] : undefined;
    if (typeof cur !== 'number' || !Number.isFinite(cur)) {
      fail('missing-or-invalid', `current metric "${name}" missing or non-finite`);
    }
    const spec = { value: cur, direction: rule.direction };
    const maxAbs = validateOptionalTolerance(rule.max_regression_abs, `${name}.max_regression_abs`);
    const maxPct = validateOptionalTolerance(rule.max_regression_pct, `${name}.max_regression_pct`);
    const hardMin = validateOptionalBound(rule.hard_min, `${name}.hard_min`);
    const hardMax = validateOptionalBound(rule.hard_max, `${name}.hard_max`);
    if (maxAbs !== undefined) spec.max_regression_abs = maxAbs;
    if (maxPct !== undefined) spec.max_regression_pct = maxPct;
    if (hardMin !== undefined) spec.hard_min = hardMin;
    if (hardMax !== undefined) spec.hard_max = hardMax;
    metrics[name] = spec;
  }
  const frozenDate = now instanceof Date ? now : new Date(now ?? Date.now());
  if (!Number.isFinite(frozenDate.getTime())) {
    fail('invalid-schema', 'invalid timestamp for freezeBaseline');
  }
  const baseline = {
    schema: BASELINE_SCHEMA,
    frozen_at: frozenDate.toISOString(),
  };
  if (commit !== undefined && commit !== null && String(commit).trim() !== '') {
    baseline.commit = String(commit).trim();
  }
  baseline.sha256 = computeMetricsHash(metrics);
  baseline.metrics = metrics;
  return baseline;
};

const formatBound = (spec) => {
  const parts = [spec.direction];
  if (spec.max_regression_abs !== undefined) parts.push(`abs<=${spec.max_regression_abs}`);
  if (spec.max_regression_pct !== undefined) parts.push(`pct<=${spec.max_regression_pct}%`);
  if (spec.hard_min !== undefined) parts.push(`min>=${spec.hard_min}`);
  if (spec.hard_max !== undefined) parts.push(`max<=${spec.hard_max}`);
  return parts.join(', ');
};

/**
 * Evaluate current metrics against a frozen baseline (fail-closed).
 */
export const evaluateMetrics = (baseline, current) => {
  if (!isPlainObject(baseline) || baseline.schema !== BASELINE_SCHEMA || !isPlainObject(baseline.metrics)) {
    fail('invalid-schema', `baseline must have schema "${BASELINE_SCHEMA}" and a metrics object`);
  }
  if (baseline.sha256 !== undefined) {
    const expected = computeMetricsHash(baseline.metrics);
    if (typeof baseline.sha256 !== 'string' || baseline.sha256 !== expected) {
      fail('baseline-hash-mismatch', 'baseline sha256 does not match canonicalized metrics');
    }
  }
  const curMap = extractCurrentMap(current);
  const names = Object.keys(baseline.metrics).filter((k) => !FORBIDDEN_KEYS.has(k));
  if (names.length === 0) {
    fail('invalid-schema', 'baseline.metrics must define at least one metric');
  }

  const results = [];
  const failures = [];

  for (const name of names) {
    const spec = baseline.metrics[name];
    if (!isPlainObject(spec) || typeof spec.value !== 'number' || !Number.isFinite(spec.value)) {
      fail('invalid-schema', `baseline metric "${name}" must have a finite numeric value`);
    }
    if (!VALID_DIRECTIONS.has(spec.direction)) {
      fail('invalid-direction', `invalid direction for metric "${name}": ${spec.direction}`);
    }
    const maxAbs = validateOptionalTolerance(spec.max_regression_abs, `${name}.max_regression_abs`);
    const maxPct = validateOptionalTolerance(spec.max_regression_pct, `${name}.max_regression_pct`);
    const hardMin = validateOptionalBound(spec.hard_min, `${name}.hard_min`);
    const hardMax = validateOptionalBound(spec.hard_max, `${name}.hard_max`);

    const base = spec.value;
    const bound = formatBound(spec);
    const cur = Object.hasOwn(curMap, name) ? curMap[name] : undefined;

    if (typeof cur !== 'number' || !Number.isFinite(cur)) {
      const row = { metric: name, baseline: base, current: cur ?? null, delta: null, bound, status: 'FAIL', reason: 'missing-or-invalid' };
      results.push(row);
      failures.push(row);
      continue;
    }

    const delta = cur - base;
    let reason = null;

    if (hardMin !== undefined && cur < hardMin) {
      reason = 'hard-min-breach';
    } else if (hardMax !== undefined && cur > hardMax) {
      reason = 'hard-max-breach';
    } else if (spec.direction === 'exact') {
      if (cur !== base) reason = 'exact-mismatch';
    } else if (spec.direction === 'exact_or_higher') {
      const regression = base - cur;
      if (maxAbs !== undefined || maxPct !== undefined) {
        if (maxAbs !== undefined && regression > maxAbs) reason = 'max-regression-abs';
        else if (maxPct !== undefined && base !== 0 && (regression / Math.abs(base)) * 100 > maxPct) reason = 'max-regression-pct';
        else if (maxPct !== undefined && base === 0 && maxAbs === undefined && regression > 0) reason = 'max-regression-pct';
      } else if (cur < base) {
        reason = 'exact-or-higher-breach';
      }
    } else if (spec.direction === 'lower_is_better' || spec.direction === 'higher_is_better') {
      const regression = spec.direction === 'lower_is_better' ? (cur - base) : (base - cur);
      if (maxAbs === undefined && maxPct === undefined) {
        if (regression > 0) reason = 'regression';
      } else {
        if (maxAbs !== undefined && regression > maxAbs) reason = 'max-regression-abs';
        else if (maxPct !== undefined && base !== 0 && (regression / Math.abs(base)) * 100 > maxPct) reason = 'max-regression-pct';
        else if (maxPct !== undefined && base === 0 && maxAbs === undefined && regression > 0) reason = 'max-regression-pct';
      }
    }

    const row = {
      metric: name,
      baseline: base,
      current: cur,
      delta,
      bound,
      status: reason ? 'FAIL' : 'PASS',
      ...(reason ? { reason } : {}),
    };
    results.push(row);
    if (reason) failures.push(row);
  }

  return { ok: failures.length === 0, results, failures };
};

const formatMarkdownTable = (report) => {
  const lines = [
    '| metric | baseline | current | delta | bound | status |',
    '|---|---:|---:|---:|---|---|',
  ];
  for (const r of report.results) {
    const curStr = r.current === null ? 'missing' : String(r.current);
    const deltaStr = r.delta === null ? 'n/a' : (r.delta > 0 ? `+${Number(r.delta.toPrecision(6))}` : String(Number(r.delta.toPrecision(6))));
    const statusStr = r.reason ? `${r.status} (${r.reason})` : r.status;
    lines.push(`| ${r.metric} | ${r.baseline} | ${curStr} | ${deltaStr} | ${r.bound} | ${statusStr} |`);
  }
  lines.push('');
  lines.push(`metric-gate: ${report.ok ? 'PASS' : 'FAIL'} (${report.results.length - report.failures.length}/${report.results.length} passed)`);
  return lines.join('\n');
};

const usage = () => [
  'Usage:',
  '  node scripts/metric-gate.mjs check  --baseline <rel.json> --current <rel.json> [--json] [--root <dir>]',
  '  node scripts/metric-gate.mjs freeze --current <rel.json> --rules <rel.json> --out <rel.json> [--commit <sha>] [--force] [--root <dir>]',
].join('\n');

const parseCliArgs = (argv) => {
  const sub = argv[0];
  if (!sub || sub === '--help' || sub === '-h') return { help: true };
  if (sub !== 'check' && sub !== 'freeze') {
    fail('unknown-command', `expected "check" or "freeze", got: ${sub}`);
  }
  const opts = { command: sub, root: process.cwd(), json: false, force: false };
  const takeValue = (flag, idx) => {
    const val = argv[idx + 1];
    if (val === undefined || val.startsWith('--')) {
      fail('missing-value', `${flag} requires a value`);
    }
    return val;
  };
  for (let i = 1; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--baseline') { opts.baseline = takeValue(arg, i); i += 1; }
    else if (arg === '--current') { opts.current = takeValue(arg, i); i += 1; }
    else if (arg === '--rules') { opts.rules = takeValue(arg, i); i += 1; }
    else if (arg === '--out') { opts.out = takeValue(arg, i); i += 1; }
    else if (arg === '--commit') { opts.commit = takeValue(arg, i); i += 1; }
    else if (arg === '--root') { opts.root = path.resolve(takeValue(arg, i)); i += 1; }
    else if (arg === '--json') { opts.json = true; }
    else if (arg === '--force') { opts.force = true; }
    else if (arg === '--help' || arg === '-h') { return { help: true }; }
    else { fail('unknown-arg', `unknown argument: ${arg}`); }
  }
  return opts;
};

const main = () => {
  try {
    const opts = parseCliArgs(process.argv.slice(2));
    if (opts.help) {
      console.log(usage());
      process.exit(0);
    }
    if (opts.command === 'check') {
      if (!opts.baseline || !opts.current) {
        fail('missing-value', 'check requires --baseline and --current');
      }
      const baselineAbs = containRepoPath(opts.root, opts.baseline, '--baseline');
      const currentAbs = containRepoPath(opts.root, opts.current, '--current');
      const baseline = readJsonContained(baselineAbs, '--baseline');
      const current = readJsonContained(currentAbs, '--current');
      const report = evaluateMetrics(baseline, current);
      if (opts.json) {
        console.log(JSON.stringify({ ok: report.ok, schema: BASELINE_SCHEMA, results: report.results, failures: report.failures }, null, 2));
      } else {
        console.log(formatMarkdownTable(report));
      }
      process.exit(report.ok ? 0 : 1);
    }
    if (!opts.current || !opts.rules || !opts.out) {
      fail('missing-value', 'freeze requires --current, --rules, and --out');
    }
    const currentAbs = containRepoPath(opts.root, opts.current, '--current');
    const rulesAbs = containRepoPath(opts.root, opts.rules, '--rules');
    const outAbs = containRepoPath(opts.root, opts.out, '--out');
    const current = readJsonContained(currentAbs, '--current');
    const rules = readJsonContained(rulesAbs, '--rules');
    const baseline = freezeBaseline(current, rules, { commit: opts.commit });
    writeJsonAtomic(outAbs, baseline, opts.force);
    console.log(`metric-gate: froze ${Object.keys(baseline.metrics).length} metrics to ${opts.out} (sha256=${baseline.sha256.slice(0, 12)})`);
    process.exit(0);
  } catch (err) {
    console.error(`metric-gate: ERROR: ${err && err.message ? err.message : String(err)}`);
    process.exit(2);
  }
};

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main();
