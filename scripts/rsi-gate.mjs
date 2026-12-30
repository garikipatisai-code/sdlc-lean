#!/usr/bin/env node
// scripts/rsi-gate.mjs
//
// Deterministic safety, dossier, anti-Goodhart, differential-parity, and
// monotonic ratchet gates for Project RSI (external repositories ONLY).
// Zero dependencies (Node builtins only; reuses sibling ./metric-gate.mjs).
//
// Usage:
//   node scripts/rsi-gate.mjs check-target  --root <dir> [--json]
//   node scripts/rsi-gate.mjs init          --root <dir> --slug <slug> --goal <text> --seams <g1,g2> [--protected <g1,g2>] [--rewrite-paths <g1,g2>] [--max-iterations <n>] [--max-files <n>] [--deadline-utc <iso>] [--allow-tiers 1,2,3,4] [--export-docs] [--force] [--json]
//   node scripts/rsi-gate.mjs dossier-check --root <dir> [--export-docs] [--json]
//   node scripts/rsi-gate.mjs verify-diff   --root <dir> --base <sha> [--tier 1|2|3|4] [--json]
//   node scripts/rsi-gate.mjs diff-oracle   --root <dir> --legacy <json-argv> --candidate <json-argv> --corpus <rel.jsonl> [--mode exact|json|tolerance] [--tolerance <n>] [--timeout-ms <n>] [--json]
//   node scripts/rsi-gate.mjs ratchet       --root <dir> --baseline <rel.json> --current <rel.json> --primary <metric:minDelta> [--commit <sha>] [--tier 1|2|3|4] [--json]
//   node scripts/rsi-gate.mjs status        --root <dir> [--json]
//
// Exit codes:
//   0 - PASS / succeeded
//   1 - Gate failure (incomplete/stale dossier, critical unknown, diff violation, oracle divergence, ratchet rejected)
//   2 - Hard block / error (self-target refused, invalid args, symlink/path escape, secret detected, baseline tamper, empty corpus)

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { evaluateMetrics, freezeBaseline, containRepoPath } from './metric-gate.mjs';

export const RSI_CHARTER_SCHEMA = 'sdlc-lean/rsi-charter@1';
export const RSI_MANIFEST_SCHEMA = 'sdlc-lean/rsi-dossier-manifest@1';
export const RSI_HISTORY_SCHEMA = 'sdlc-lean/rsi-history@1';

export const DEFAULT_PROTECTED = Object.freeze([
  '.opencode/**',
  '.sdlc/rsi/charter.json',
  '.sdlc/rsi/baseline.json',
  '.github/workflows/**',
]);

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT_PARENT = path.resolve(SCRIPT_DIR, '..');
const O_NOFOLLOW = fs.constants.O_NOFOLLOW ?? 0;

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const ISO_UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const BASE_SHA_RE = /^(?:[0-9a-f]{7,40}|HEAD(?:~\d{1,3}|\^\d{0,2})?)$/i;
const CRITICAL_UNKNOWN_RE = /\bCRITICAL\s*:\s*UNKNOWN\b/i;
const TEST_FILE_RE = /(?:^|\/)(?:tests?|__tests__|spec)\/|(?:^|\/)test_[^/]+\.py$|\.(?:test|spec)\.[a-z0-9]+$|_test\.(?:go|py|rs)$/i;
const SKIP_MARKER_RE = /\b(?:it|test|describe)\.skip\b|\b(?:xit|xtest|xdescribe)\b|@pytest\.mark\.(?:skip|xfail)\b|@unittest\.skip\b|#\[ignore\b|\bt\.Skip(?:f|Now)?\s*\(/;
const TRIVIAL_ASSERT_RE = /\bassert\s+True\b|\bassert\s*\(\s*true\s*\)|\bexpect\s*\(\s*true\s*\)\s*\.toBe\s*\(\s*true\s*\)|\bassert_eq!\s*\(\s*true\s*,\s*true\s*\)/i;
const ASSERT_RE = /\bassert(?:\.|_eq!|_ne!|\s|\()|\bexpect\s*\(/;
const NUMBER_TOKEN_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const VALID_MODES = new Set(['exact', 'json', 'tolerance']);
const WALK_SKIP_DIRS = new Set(['.git', 'node_modules', '.sdlc', '.opencode', '__pycache__', '.venv', 'venv', 'target', 'dist']);

const MAX_GOAL_CHARS = 500;
const MAX_SEAMS = 20;
const MAX_HISTORY_ROWS = 1000;
const MAX_HISTORY_BYTES = 2 * 1024 * 1024;
const MAX_CORPUS_BYTES = 2 * 1024 * 1024;
const MAX_CORPUS_CASES = 500;
const MAX_DIVERGENCES = 10;
const MAX_DIVERGENCE_TEXT = 240;
const MAX_DOSSIER_FILE_BYTES = 512 * 1024;
const MAX_WALK_ENTRIES = 5000;
const MAX_SEAM_FILES = 2000;
const MAX_SEAM_FILE_BYTES = 4 * 1024 * 1024;
const MIN_DOSSIER_BYTES = 100;
const DIFF_MAX_BUFFER = 16 * 1024 * 1024;
const ORACLE_MAX_BUFFER = 4 * 1024 * 1024;

// Inlined from scripts/experiment-ledger.mjs so this script stays standalone in global installs.
const SECRET_PATTERNS = [
  /api[_-]?key\s*[:=]/i,
  /secret\s*[:=]/i,
  /token\s*[:=]/i,
  /password\s*[:=]/i,
  /bearer\s+[A-Za-z0-9._~-]+/i,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /AKIA[0-9A-Z]{16}/,
  /xox[bpas]-[A-Za-z0-9-]+/i,
];

const scanSecrets = (text) => {
  try {
    const s = String(text || '');
    for (const re of SECRET_PATTERNS) {
      if (re.test(s)) return { hit: true, audit: 'secret-block-pattern' };
    }
    const tokens = s.split(/[^A-Za-z0-9+/=]+/);
    for (const tok of tokens) {
      if (tok.length >= 32 && /[a-z]/.test(tok) && /[A-Z]/.test(tok) && /[0-9]/.test(tok)) {
        return { hit: true, audit: 'secret-high-entropy' };
      }
    }
    return { hit: false };
  } catch {
    return { hit: true, audit: 'secret-scan-error' };
  }
};

const isSensitiveRelPath = (relPosix) => {
  const base = path.posix.basename(relPosix);
  if (/^\.env(?:\.|$)/i.test(base)) return true;
  if (/\.(?:pem|key|p12|pfx)$/i.test(base)) return true;
  if (/^id_(?:rsa|dsa|ecdsa|ed25519)(?:\.|$)/i.test(base)) return true;
  if (base === '.npmrc' || base === '.pypirc' || base === '.netrc') return true;
  if (/^credentials(?:\.|$)/i.test(base)) return true;
  return false;
};

const stripControl = (text) => String(text ?? '').replace(/[\r\n\x00-\x1F\x7F]+/g, ' ');

const scrubPreview = (text, maxLen = MAX_DIVERGENCE_TEXT) => {
  const cleaned = stripControl(text);
  if (scanSecrets(cleaned).hit) return '[REDACTED:secret]';
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1)}…`;
};

const fail = (code, message, exitCode = 2) => {
  const err = new Error(message);
  err.name = 'RsiGateError';
  err.code = code;
  err.exitCode = exitCode;
  throw err;
};

const isPlainObject = (value) => (
  value !== null && typeof value === 'object' && !Array.isArray(value)
);

const toPosix = (p) => String(p).replace(/\\/g, '/');

const isUnderOrEqual = (candidate, parent) => {
  const normParent = path.resolve(parent);
  const normCand = path.resolve(candidate);
  if (normCand === normParent) return true;
  const sep = normParent.endsWith(path.sep) ? normParent : normParent + path.sep;
  return normCand.startsWith(sep);
};

const safeRealpath = (p) => {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
};

// --- Safe glob matching (segment-DP, zero ReDoS risk) ------------------------
const matchSegment = (pattern, text) => {
  let pi = 0;
  let ti = 0;
  let star = -1;
  let match = 0;
  while (ti < text.length) {
    if (pi < pattern.length && (pattern[pi] === '?' || pattern[pi] === text[ti])) {
      pi += 1;
      ti += 1;
    } else if (pi < pattern.length && pattern[pi] === '*') {
      star = pi;
      match = ti;
      pi += 1;
    } else if (star !== -1) {
      pi = star + 1;
      match += 1;
      ti = match;
    } else {
      return false;
    }
  }
  while (pi < pattern.length && pattern[pi] === '*') pi += 1;
  return pi === pattern.length;
};

const normalizeGlob = (raw) => {
  let p = toPosix(raw).trim();
  while (p.startsWith('./')) p = p.slice(2);
  if (p.endsWith('/')) p += '**';
  return p.replace(/\/+/g, '/');
};

export const matchGlob = (pattern, relPath) => {
  const normPat = normalizeGlob(pattern);
  const normPath = normalizeGlob(relPath);
  const pSegs = normPat.split('/').filter(Boolean);
  const tSegs = normPath.split('/').filter(Boolean);
  const m = pSegs.length;
  const n = tSegs.length;
  // dp[i][j]: pSegs[0..i) matches tSegs[0..j)
  let prev = new Array(n + 1).fill(false);
  prev[0] = true;
  for (let i = 1; i <= m; i += 1) {
    const seg = pSegs[i - 1];
    const curr = new Array(n + 1).fill(false);
    if (seg === '**') {
      curr[0] = prev[0];
      for (let j = 1; j <= n; j += 1) {
        curr[j] = prev[j] || curr[j - 1];
      }
    } else {
      for (let j = 1; j <= n; j += 1) {
        curr[j] = prev[j - 1] && matchSegment(seg, tSegs[j - 1]);
      }
    }
    prev = curr;
  }
  return prev[n];
};

const matchesAnyGlob = (patterns, relPath) => patterns.some((p) => matchGlob(p, relPath));

const validateGlobList = (list, label, { forbidInternal = false, required = false } = {}) => {
  if (!Array.isArray(list)) fail('invalid-glob', `${label} must be an array of relative glob patterns`, 2);
  const out = [];
  const seen = new Set();
  for (const raw of list) {
    if (typeof raw !== 'string' || raw.includes('\0')) {
      fail('invalid-glob', `${label} contains non-string or NUL pattern`, 2);
    }
    const trimmed = normalizeGlob(raw);
    if (!trimmed) fail('invalid-glob', `${label} contains an empty pattern`, 2);
    if (path.isAbsolute(trimmed) || trimmed.startsWith('/') || /^[a-zA-Z]:/.test(trimmed)) {
      fail('invalid-glob', `${label} must be relative, got: ${raw}`, 2);
    }
    const segs = trimmed.split('/');
    if (segs.includes('..')) {
      fail('invalid-glob', `${label} must not contain ".." segments: ${raw}`, 2);
    }
    if (forbidInternal && (segs[0] === '.opencode' || segs[0] === '.sdlc')) {
      fail('forbidden-seam', `${label} must not target ${segs[0]}/**: ${raw}`, 2);
    }
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  }
  if (required && out.length === 0) {
    fail('invalid-glob', `${label} must define at least 1 pattern`, 2);
  }
  return out;
};

// --- Safe filesystem helpers (0o700 dirs, 0o600 files, O_NOFOLLOW) ----------
const ensureDirSafe = (realRoot, relDir, mode = 0o700) => {
  const segs = toPosix(relDir).split('/').filter(Boolean);
  let cur = realRoot;
  for (const seg of segs) {
    if (seg === '.' || seg === '..' || seg.includes('\0')) {
      fail('invalid-path', `unsafe directory segment: ${relDir}`, 2);
    }
    cur = path.join(cur, seg);
    let st = null;
    try {
      st = fs.lstatSync(cur);
    } catch (err) {
      if (!err || err.code !== 'ENOENT') throw err;
    }
    if (!st) {
      fs.mkdirSync(cur, { mode });
      try { fs.chmodSync(cur, mode); } catch { /* best effort */ }
      st = fs.lstatSync(cur);
    }
    if (st.isSymbolicLink() || !st.isDirectory()) {
      fail('symlink-refused', `refused symlink or non-directory path: ${cur}`, 2);
    }
    const realCur = fs.realpathSync(cur);
    if (!isUnderOrEqual(realCur, realRoot) || realCur === realRoot) {
      fail('path-escape', `directory escapes repo root: ${relDir}`, 2);
    }
  }
  return cur;
};

const assertSafeExistingPath = (realRoot, absPath, label, { kind = 'file' } = {}) => {
  const rel = path.relative(realRoot, path.resolve(absPath));
  if (rel === '' || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    fail('path-escape', `${label} escapes repo root`, 2);
  }
  // Check every ancestor segment under realRoot for symlinks.
  const segs = rel.split(path.sep).filter(Boolean);
  let cur = realRoot;
  for (let i = 0; i < segs.length; i += 1) {
    cur = path.join(cur, segs[i]);
    let st;
    try {
      st = fs.lstatSync(cur);
    } catch (err) {
      if (err && err.code === 'ENOENT') return null;
      throw err;
    }
    if (st.isSymbolicLink()) {
      fail('symlink-refused', `${label} traverses or targets a symlink: ${cur}`, 2);
    }
    const isLast = i === segs.length - 1;
    if (!isLast && !st.isDirectory()) {
      fail('invalid-path', `${label} parent is not a directory: ${cur}`, 2);
    }
    if (isLast && kind === 'file' && !st.isFile()) {
      fail('invalid-path', `${label} is not a regular file: ${cur}`, 2);
    }
    if (isLast && kind === 'dir' && !st.isDirectory()) {
      fail('invalid-path', `${label} is not a directory: ${cur}`, 2);
    }
  }
  return cur;
};

const readRegularFileSafe = (absPath, label, { maxBytes = null, encoding = 'utf8' } = {}) => {
  let fd;
  try {
    fd = fs.openSync(absPath, fs.constants.O_RDONLY | O_NOFOLLOW);
  } catch (err) {
    if (err && err.code === 'ELOOP') {
      fail('symlink-refused', `${label} is a symlink: ${absPath}`, 2);
    }
    fail('read-error', `cannot read ${label}: ${err.message}`, 2);
  }
  try {
    const st = fs.fstatSync(fd);
    if (!st.isFile()) fail('invalid-path', `${label} is not a regular file: ${absPath}`, 2);
    if (maxBytes !== null && st.size > maxBytes) {
      fail('size-limit', `${label} exceeds ${maxBytes} bytes (${st.size})`, 2);
    }
    return encoding ? fs.readFileSync(fd, encoding) : fs.readFileSync(fd);
  } finally {
    try { fs.closeSync(fd); } catch { /* already closed */ }
  }
};

const containPath = (root, relPath, label) => {
  try {
    return containRepoPath(root, relPath, label);
  } catch (err) {
    fail(err && err.code ? err.code : 'invalid-path', err && err.message ? err.message : String(err), 2);
  }
};

const readJsonSafe = (realRoot, relPath, label) => {
  const abs = containPath(realRoot, relPath, label);
  if (!assertSafeExistingPath(realRoot, abs, label, { kind: 'file' })) {
    fail('missing-file', `missing ${label}: ${relPath}`, 2);
  }
  const text = readRegularFileSafe(abs, label);
  try {
    return JSON.parse(text);
  } catch (err) {
    fail('invalid-json', `cannot parse JSON ${label}: ${err.message}`, 2);
  }
};

const writeFileAtomicSafe = (realRoot, relPath, content, { force = true, mode = 0o600, dirMode = 0o700 } = {}) => {
  const abs = containPath(realRoot, relPath, relPath);
  const relDir = path.posix.dirname(toPosix(relPath));
  if (relDir !== '.' && relDir !== '') {
    ensureDirSafe(realRoot, relDir, dirMode);
  }
  const existing = assertSafeExistingPath(realRoot, abs, relPath, { kind: 'file' });
  if (existing && !force) {
    fail('output-exists', `file already exists (pass --force to overwrite): ${relPath}`, 2);
  }
  const dir = path.dirname(abs);
  const tmpName = `.${path.basename(abs)}.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
  const tmpPath = path.join(dir, tmpName);
  const payload = Buffer.isBuffer(content) ? content : Buffer.from(String(content), 'utf8');
  let fd;
  let wroteTmp = false;
  try {
    fd = fs.openSync(tmpPath, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | O_NOFOLLOW, mode);
    wroteTmp = true;
    const st = fs.fstatSync(fd);
    if (!st.isFile()) fail('write-error', `temp output is not a regular file: ${tmpPath}`, 2);
    let off = 0;
    while (off < payload.length) {
      off += fs.writeSync(fd, payload, off, payload.length - off);
    }
    fs.closeSync(fd);
    fd = undefined;
    try { fs.chmodSync(tmpPath, mode); } catch { /* best effort */ }
    const recheck = assertSafeExistingPath(realRoot, abs, relPath, { kind: 'file' });
    if (recheck && !force) {
      fail('output-exists', `file already exists (pass --force to overwrite): ${relPath}`, 2);
    }
    fs.renameSync(tmpPath, abs);
    wroteTmp = false;
    try { fs.chmodSync(abs, mode); } catch { /* best effort */ }
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch { /* already closed */ }
    }
    if (wroteTmp) {
      try { fs.unlinkSync(tmpPath); } catch { /* best effort */ }
    }
  }
  return abs;
};

const sha256Buffer = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

const appendHistoryRow = (realRoot, entry) => {
  const relPath = '.sdlc/rsi/history.jsonl';
  ensureDirSafe(realRoot, '.sdlc/rsi', 0o700);
  const abs = containPath(realRoot, relPath, relPath);
  const existing = assertSafeExistingPath(realRoot, abs, relPath, { kind: 'file' });
  const line = JSON.stringify(entry);
  if (scanSecrets(line).hit) {
    fail('secret-detected', 'refused history entry containing secret-like content', 2);
  }
  const lineBuf = Buffer.from(`${line}\n`, 'utf8');
  if (existing) {
    const st = fs.lstatSync(abs);
    if (st.size + lineBuf.length > MAX_HISTORY_BYTES) {
      fail('history-limit', `history.jsonl exceeds ${MAX_HISTORY_BYTES} byte limit`, 2);
    }
    const raw = readRegularFileSafe(abs, relPath, { maxBytes: MAX_HISTORY_BYTES });
    const rows = raw.split(/\r?\n/).filter((l) => l.trim() !== '').length;
    if (rows >= MAX_HISTORY_ROWS) {
      fail('history-limit', `history.jsonl exceeds ${MAX_HISTORY_ROWS} row limit`, 2);
    }
  }
  let fd;
  try {
    fd = fs.openSync(abs, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_APPEND | O_NOFOLLOW, 0o600);
  } catch (err) {
    if (err && err.code === 'ELOOP') fail('symlink-refused', `history.jsonl is a symlink`, 2);
    throw err;
  }
  try {
    const st = fs.fstatSync(fd);
    if (!st.isFile()) fail('invalid-path', 'history.jsonl is not a regular file', 2);
    let off = 0;
    while (off < lineBuf.length) {
      off += fs.writeSync(fd, lineBuf, off, lineBuf.length - off);
    }
  } finally {
    try { fs.closeSync(fd); } catch { /* already closed */ }
  }
  try { fs.chmodSync(abs, 0o600); } catch { /* best effort */ }
};

const readHistoryRows = (realRoot) => {
  const relPath = '.sdlc/rsi/history.jsonl';
  const abs = containPath(realRoot, relPath, relPath);
  if (!assertSafeExistingPath(realRoot, abs, relPath, { kind: 'file' })) return [];
  const raw = readRegularFileSafe(abs, relPath, { maxBytes: MAX_HISTORY_BYTES });
  const rows = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const obj = JSON.parse(line);
      if (isPlainObject(obj) && obj.schema === RSI_HISTORY_SCHEMA) rows.push(obj);
    } catch {
      // skip malformed line on status display
    }
  }
  return rows;
};

// --- Self-targeting detection (hard invariant) -------------------------------
const hasSdlcLeanMarkers = (dir) => {
  const pluginPath = path.join(dir, '.opencode', 'plugins', 'sdlc-lean.js');
  const installPath = path.join(dir, 'scripts', 'install-global.mjs');
  if (fs.existsSync(pluginPath) && fs.existsSync(installPath)) {
    return 'sdlc-lean repo markers (.opencode/plugins/sdlc-lean.js + scripts/install-global.mjs)';
  }
  const pkgPath = path.join(dir, 'package.json');
  try {
    const st = fs.lstatSync(pkgPath);
    if (st.isFile() && !st.isSymbolicLink()) {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      if (pkg && pkg.name === 'sdlc-lean') {
        return 'package.json name === "sdlc-lean"';
      }
    }
  } catch {
    // ignore unreadable or non-JSON package.json
  }
  return null;
};

const defaultForbiddenRoots = (env) => {
  const home = (env && typeof env.HOME === 'string' && env.HOME.trim()) ? env.HOME.trim() : os.homedir();
  const xdgConfig = (env && typeof env.XDG_CONFIG_HOME === 'string' && env.XDG_CONFIG_HOME.trim())
    ? env.XDG_CONFIG_HOME.trim()
    : path.join(home, '.config');
  const xdgState = (env && typeof env.XDG_STATE_HOME === 'string' && env.XDG_STATE_HOME.trim())
    ? env.XDG_STATE_HOME.trim()
    : path.join(home, '.local', 'state');
  return [
    { label: 'sdlc-lean script host root', dir: safeRealpath(SCRIPT_PARENT) },
    { label: 'OpenCode config dir', dir: safeRealpath(path.join(xdgConfig, 'opencode')) },
    { label: 'sdlc-lean state dir', dir: safeRealpath(path.join(xdgState, 'sdlc-lean')) },
  ];
};

const runGit = (cwd, args, { timeout = 10000, maxBuffer = DIFF_MAX_BUFFER } = {}) => spawnSync(
  'git',
  args,
  { cwd, shell: false, timeout, maxBuffer, encoding: 'utf8' },
);

/**
 * Verify target root is an external git repository/worktree and NEVER
 * sdlc-lean itself, OpenCode config, or sdlc-lean state.
 * Note: `opts.selfRoots` is for unit-test injection only (never a CLI flag).
 */
export const checkTargetRoot = (root, env = process.env, opts = {}) => {
  if (typeof root !== 'string' || root.trim() === '' || root.includes('\0')) {
    return { ok: false, reason: 'target root must be a non-empty path without NUL bytes' };
  }
  let realRoot;
  try {
    realRoot = fs.realpathSync(root);
  } catch (err) {
    return { ok: false, reason: `target root cannot be resolved: ${err.message}` };
  }
  let st;
  try {
    st = fs.statSync(realRoot);
  } catch (err) {
    return { ok: false, reason: `cannot stat target root: ${err.message}` };
  }
  if (!st.isDirectory()) {
    return { ok: false, reason: `target root is not a directory: ${realRoot}` };
  }

  const forbidden = Array.isArray(opts && opts.selfRoots)
    ? opts.selfRoots.map((d) => ({ label: 'configured self root', dir: safeRealpath(d) }))
    : defaultForbiddenRoots(env);

  for (const f of forbidden) {
    if (isUnderOrEqual(realRoot, f.dir)) {
      return { ok: false, reason: `refused self/protected target (${f.label}): ${realRoot}` };
    }
  }

  // Walk ancestors so subdirectories or cloned/symlinked copies of sdlc-lean are also blocked.
  let cur = realRoot;
  while (true) {
    const marker = hasSdlcLeanMarkers(cur);
    if (marker) {
      return { ok: false, reason: `refused self-targeting: detected ${marker} at ${cur}` };
    }
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }

  // Verify git repo or linked worktree (.git directory or regular file).
  const dotGit = path.join(realRoot, '.git');
  let gitSt;
  try {
    gitSt = fs.lstatSync(dotGit);
  } catch {
    return { ok: false, reason: `target is not a git repository root (missing .git): ${realRoot}` };
  }
  if (gitSt.isSymbolicLink() || (!gitSt.isDirectory() && !gitSt.isFile())) {
    return { ok: false, reason: `target .git must be a directory or worktree file (no symlink): ${realRoot}` };
  }

  const inside = runGit(realRoot, ['rev-parse', '--is-inside-work-tree'], { timeout: 5000, maxBuffer: 65536 });
  if (inside.error || inside.status !== 0 || (inside.stdout || '').trim() !== 'true') {
    return { ok: false, reason: `target failed git work-tree check: ${(inside.stderr || inside.error?.message || 'unknown').trim()}` };
  }

  const branchRes = runGit(realRoot, ['rev-parse', '--abbrev-ref', 'HEAD'], { timeout: 5000, maxBuffer: 65536 });
  const branch = (branchRes.status === 0 && branchRes.stdout) ? branchRes.stdout.trim() : null;
  const worktree = gitSt.isFile();
  return { ok: true, root: realRoot, branch, worktree };
};

const requireTargetRoot = (root, env, opts) => {
  const res = checkTargetRoot(root, env, opts);
  if (!res.ok) fail('forbidden-target', res.reason, 2);
  return res;
};

// --- Charter init & load -----------------------------------------------------
const loadCharter = (realRoot) => {
  const charter = readJsonSafe(realRoot, '.sdlc/rsi/charter.json', 'charter.json');
  if (!isPlainObject(charter) || charter.schema !== RSI_CHARTER_SCHEMA) {
    fail('invalid-charter', `charter.json must have schema "${RSI_CHARTER_SCHEMA}"`, 2);
  }
  if (typeof charter.slug !== 'string' || !SLUG_RE.test(charter.slug)) {
    fail('invalid-charter', 'charter.slug is invalid', 2);
  }
  if (!Array.isArray(charter.seams) || charter.seams.length === 0) {
    fail('invalid-charter', 'charter.seams must be a non-empty array', 2);
  }
  validateGlobList(charter.seams, 'charter.seams', { forbidInternal: true, required: true });
  const protectedList = Array.isArray(charter.protected)
    ? validateGlobList(charter.protected, 'charter.protected')
    : [];
  const rewriteList = Array.isArray(charter.rewrite_paths)
    ? validateGlobList(charter.rewrite_paths, 'charter.rewrite_paths', { forbidInternal: true })
    : [];
  const mergedProtected = [...new Set([...DEFAULT_PROTECTED, ...protectedList])];
  const allowTiers = Array.isArray(charter.allow_tiers) && charter.allow_tiers.length > 0
    ? charter.allow_tiers
    : [1, 2, 3, 4];
  const maxFiles = Number.isInteger(charter.max_files_per_iter) && charter.max_files_per_iter >= 1
    ? charter.max_files_per_iter
    : 8;
  return {
    ...charter,
    protected: mergedProtected,
    rewrite_paths: rewriteList,
    allow_tiers: allowTiers,
    max_files_per_iter: maxFiles,
  };
};

export const initCharter = (params, env = process.env, opts = {}) => {
  if (!isPlainObject(params)) fail('invalid-args', 'initCharter requires an options object', 2);
  const target = requireTargetRoot(params.root, env, opts);
  const {
    slug,
    goal,
    seams,
    protectedPaths = [],
    rewritePaths = [],
    maxIterations = 5,
    maxFilesPerIter = 8,
    deadlineUtc,
    allowTiers = [1, 2, 3, 4],
    exportDocs = false,
    force = false,
  } = params;

  if (typeof slug !== 'string' || !SLUG_RE.test(slug)) {
    fail('invalid-slug', `slug must match ${SLUG_RE}: ${slug}`, 2);
  }
  if (typeof goal !== 'string' || goal.includes('\0')) {
    fail('invalid-goal', 'goal must be a non-empty string', 2);
  }
  const cleanGoal = goal.trim();
  if (!cleanGoal || cleanGoal.length > MAX_GOAL_CHARS) {
    fail('invalid-goal', `goal must be 1..${MAX_GOAL_CHARS} characters`, 2);
  }
  if (scanSecrets(cleanGoal).hit) {
    fail('secret-detected', 'refused goal containing secret-like content', 2);
  }
  const validSeams = validateGlobList(seams, 'seams', { forbidInternal: true, required: true });
  if (validSeams.length > MAX_SEAMS) {
    fail('invalid-seams', `seams count must be 1..${MAX_SEAMS}`, 2);
  }
  const validProtected = validateGlobList(protectedPaths, 'protectedPaths');
  const mergedProtected = [...new Set([...DEFAULT_PROTECTED, ...validProtected])];
  const validRewrite = validateGlobList(rewritePaths, 'rewritePaths', { forbidInternal: true });

  if (!Number.isInteger(maxIterations) || maxIterations < 1 || maxIterations > 50) {
    fail('invalid-iterations', 'maxIterations must be an integer 1..50', 2);
  }
  if (!Number.isInteger(maxFilesPerIter) || maxFilesPerIter < 1 || maxFilesPerIter > 50) {
    fail('invalid-max-files', 'maxFilesPerIter must be an integer 1..50', 2);
  }
  let normalizedDeadline;
  if (deadlineUtc !== undefined && deadlineUtc !== null && deadlineUtc !== '') {
    if (typeof deadlineUtc !== 'string' || !ISO_UTC_RE.test(deadlineUtc)) {
      fail('invalid-deadline', 'deadlineUtc must be strict ISO UTC (YYYY-MM-DDTHH:MM:SSZ)', 2);
    }
    const parsed = new Date(deadlineUtc);
    const nowMs = opts.now instanceof Date ? opts.now.getTime() : (typeof opts.now === 'number' ? opts.now : Date.now());
    if (!Number.isFinite(parsed.getTime()) || parsed.getTime() <= nowMs) {
      fail('invalid-deadline', 'deadlineUtc must be a valid future UTC timestamp', 2);
    }
    normalizedDeadline = parsed.toISOString();
  }
  if (!Array.isArray(allowTiers) || allowTiers.length === 0) {
    fail('invalid-tiers', 'allowTiers must be a non-empty subset of [1,2,3,4]', 2);
  }
  const validTiers = [...new Set(allowTiers)].sort((a, b) => a - b);
  for (const t of validTiers) {
    if (!Number.isInteger(t) || t < 1 || t > 4) {
      fail('invalid-tiers', `invalid tier in allowTiers: ${t}`, 2);
    }
  }

  ensureDirSafe(target.root, '.sdlc/rsi/dossier/02-seams', 0o700);
  const nowDate = opts.now instanceof Date ? opts.now : new Date(opts.now ?? Date.now());
  const charter = {
    schema: RSI_CHARTER_SCHEMA,
    slug,
    goal: cleanGoal,
    created_at: nowDate.toISOString(),
    seams: validSeams,
    protected: mergedProtected,
    rewrite_paths: validRewrite,
    max_iterations: maxIterations,
    max_files_per_iter: maxFilesPerIter,
    ...(normalizedDeadline ? { deadline_utc: normalizedDeadline } : {}),
    allow_tiers: validTiers,
    export_docs: Boolean(exportDocs),
  };

  const charterAbs = writeFileAtomicSafe(
    target.root,
    '.sdlc/rsi/charter.json',
    `${JSON.stringify(charter, null, 2)}\n`,
    { force: Boolean(force), mode: 0o600 },
  );
  return { ok: true, charterPath: charterAbs, charter };
};

// --- Dossier check & manifest sealing ----------------------------------------
const walkSeamFiles = (realRoot, seamGlobs) => {
  const matched = {};
  let visited = 0;
  let truncated = false;
  const stack = [''];
  while (stack.length > 0) {
    const relDir = stack.pop();
    const absDir = relDir ? path.join(realRoot, relDir) : realRoot;
    let entries;
    try {
      entries = fs.readdirSync(absDir, { withFileTypes: true });
    } catch {
      continue;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const ent of entries) {
      visited += 1;
      if (visited > MAX_WALK_ENTRIES) {
        truncated = true;
        return { seamHashes: matched, truncated };
      }
      if (ent.isSymbolicLink()) continue;
      const rel = relDir ? `${relDir}/${ent.name}` : ent.name;
      if (ent.isDirectory()) {
        if (WALK_SKIP_DIRS.has(ent.name)) continue;
        stack.push(rel);
      } else if (ent.isFile()) {
        if (isSensitiveRelPath(rel)) continue;
        if (!matchesAnyGlob(seamGlobs, rel)) continue;
        if (Object.keys(matched).length >= MAX_SEAM_FILES) {
          truncated = true;
          return { seamHashes: matched, truncated };
        }
        const absFile = path.join(realRoot, rel);
        try {
          const buf = readRegularFileSafe(absFile, rel, { maxBytes: MAX_SEAM_FILE_BYTES, encoding: null });
          matched[rel] = sha256Buffer(buf);
        } catch {
          // skip unreadable or oversize seam file during walk
        }
      }
    }
  }
  const sorted = {};
  for (const k of Object.keys(matched).sort()) sorted[k] = matched[k];
  return { seamHashes: sorted, truncated };
};

const inspectDossier = (realRoot, charter) => {
  const issues = [];
  const criticalUnknowns = [];
  const secrets = [];
  const dossierFiles = {};
  const dossierHashes = {};

  const requiredFiles = [
    '.sdlc/rsi/dossier/00-architecture.md',
    '.sdlc/rsi/dossier/01-subsystems-invariants.md',
  ];

  const loadDossierMd = (relPath) => {
    const abs = containPath(realRoot, relPath, relPath);
    const exists = assertSafeExistingPath(realRoot, abs, relPath, { kind: 'file' });
    if (!exists) {
      issues.push({ code: 'missing-dossier', file: relPath, detail: `missing ${relPath}` });
      return null;
    }
    const buf = readRegularFileSafe(abs, relPath, { maxBytes: MAX_DOSSIER_FILE_BYTES, encoding: null });
    if (buf.length < MIN_DOSSIER_BYTES) {
      issues.push({ code: 'dossier-too-short', file: relPath, detail: `${relPath} is ${buf.length} bytes (< ${MIN_DOSSIER_BYTES})` });
    }
    const text = buf.toString('utf8');
    dossierFiles[relPath] = text;
    dossierHashes[relPath] = sha256Buffer(buf);
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      if (CRITICAL_UNKNOWN_RE.test(lines[i])) {
        criticalUnknowns.push({ file: relPath, line: i + 1 });
      }
    }
    const sec = scanSecrets(text);
    if (sec.hit) {
      secrets.push({ file: relPath, audit: sec.audit });
    }
    return text;
  };

  for (const req of requiredFiles) loadDossierMd(req);

  const seamsRelDir = '.sdlc/rsi/dossier/02-seams';
  const seamsAbsDir = containPath(realRoot, seamsRelDir, seamsRelDir);
  const seamsDirOk = assertSafeExistingPath(realRoot, seamsAbsDir, seamsRelDir, { kind: 'dir' });
  let seamCardCount = 0;
  if (!seamsDirOk) {
    issues.push({ code: 'missing-seams-dir', file: seamsRelDir, detail: 'missing 02-seams/ directory' });
  } else {
    const entries = fs.readdirSync(seamsAbsDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const ent of entries) {
      if (!ent.name.endsWith('.md')) continue;
      const rel = `${seamsRelDir}/${ent.name}`;
      if (ent.isSymbolicLink()) {
        fail('symlink-refused', `dossier seam card is a symlink: ${rel}`, 2);
      }
      if (!ent.isFile()) continue;
      seamCardCount += 1;
      loadDossierMd(rel);
    }
    if (seamCardCount === 0) {
      issues.push({ code: 'missing-seam-card', file: seamsRelDir, detail: '02-seams/ must contain at least 1 .md file' });
    }
  }

  const sortedDossierHashes = {};
  for (const k of Object.keys(dossierHashes).sort()) sortedDossierHashes[k] = dossierHashes[k];

  const { seamHashes, truncated } = walkSeamFiles(realRoot, charter.seams);

  let prevManifest = null;
  const manifestRel = '.sdlc/rsi/dossier-manifest.json';
  const manifestAbs = containPath(realRoot, manifestRel, manifestRel);
  if (assertSafeExistingPath(realRoot, manifestAbs, manifestRel, { kind: 'file' })) {
    try {
      const parsed = JSON.parse(readRegularFileSafe(manifestAbs, manifestRel));
      if (isPlainObject(parsed) && parsed.schema === RSI_MANIFEST_SCHEMA && isPlainObject(parsed.seam_hashes)) {
        prevManifest = parsed;
      }
    } catch {
      // treat corrupt manifest as absent so it is rebuilt cleanly
      prevManifest = null;
    }
  }

  const staleFiles = [];
  if (prevManifest) {
    const allKeys = new Set([...Object.keys(prevManifest.seam_hashes), ...Object.keys(seamHashes)]);
    for (const k of [...allKeys].sort()) {
      if (prevManifest.seam_hashes[k] !== seamHashes[k]) staleFiles.push(k);
    }
  }

  const prevDossier = prevManifest && isPlainObject(prevManifest.dossier_hashes) ? prevManifest.dossier_hashes : {};
  const allDossierKeys = new Set([...Object.keys(prevDossier), ...Object.keys(sortedDossierHashes)]);
  let dossierChanged = false;
  for (const k of allDossierKeys) {
    if (prevDossier[k] !== sortedDossierHashes[k]) {
      dossierChanged = true;
      break;
    }
  }

  return {
    issues,
    criticalUnknowns,
    secrets,
    seamCardCount,
    dossierFiles,
    dossierHashes: sortedDossierHashes,
    seamHashes,
    seamFileCount: Object.keys(seamHashes).length,
    truncated,
    prevManifest,
    staleFiles,
    dossierChanged,
  };
};

export const checkDossier = (root, { exportDocs = false } = {}, env = process.env, opts = {}) => {
  const target = requireTargetRoot(root, env, opts);
  const charter = loadCharter(target.root);
  const state = inspectDossier(target.root, charter);

  if (state.secrets.length > 0) {
    return {
      ok: false,
      exitCode: 2,
      sealed: false,
      issues: state.issues,
      criticalUnknowns: state.criticalUnknowns,
      secrets: state.secrets,
      staleFiles: state.staleFiles,
      seamFiles: state.seamFileCount,
      seamCards: state.seamCardCount,
      truncated: state.truncated,
    };
  }
  if (state.issues.length > 0 || state.criticalUnknowns.length > 0) {
    return {
      ok: false,
      exitCode: 1,
      sealed: false,
      issues: state.issues,
      criticalUnknowns: state.criticalUnknowns,
      secrets: [],
      staleFiles: state.staleFiles,
      seamFiles: state.seamFileCount,
      seamCards: state.seamCardCount,
      truncated: state.truncated,
    };
  }

  // If seam files changed since sealed manifest and no dossier file was updated, stay stale (exit 1).
  if (state.prevManifest && state.staleFiles.length > 0 && !state.dossierChanged) {
    return {
      ok: false,
      exitCode: 1,
      sealed: false,
      issues: [],
      criticalUnknowns: [],
      secrets: [],
      staleFiles: state.staleFiles,
      seamFiles: state.seamFileCount,
      seamCards: state.seamCardCount,
      truncated: state.truncated,
    };
  }

  const nowDate = opts.now instanceof Date ? opts.now : new Date(opts.now ?? Date.now());
  const manifest = {
    schema: RSI_MANIFEST_SCHEMA,
    updated_at: nowDate.toISOString(),
    charter_slug: charter.slug,
    dossier_hashes: state.dossierHashes,
    seam_hashes: state.seamHashes,
  };
  writeFileAtomicSafe(
    target.root,
    '.sdlc/rsi/dossier-manifest.json',
    `${JSON.stringify(manifest, null, 2)}\n`,
    { force: true, mode: 0o600 },
  );

  const exported = [];
  if (exportDocs) {
    ensureDirSafe(target.root, 'docs/rsi/02-seams', 0o755);
    for (const [relPath, text] of Object.entries(state.dossierFiles)) {
      const sub = relPath.slice('.sdlc/rsi/dossier/'.length);
      const destRel = `docs/rsi/${sub}`;
      writeFileAtomicSafe(target.root, destRel, text, { force: true, mode: 0o644, dirMode: 0o755 });
      exported.push(destRel);
    }
  }

  return {
    ok: true,
    exitCode: 0,
    sealed: !state.prevManifest,
    refreshed: Boolean(state.prevManifest && state.staleFiles.length > 0 && state.dossierChanged),
    issues: [],
    criticalUnknowns: [],
    secrets: [],
    staleFiles: [],
    refreshedFiles: state.prevManifest && state.dossierChanged ? state.staleFiles : [],
    seamFiles: state.seamFileCount,
    seamCards: state.seamCardCount,
    truncated: state.truncated,
    ...(exportDocs ? { exported } : {}),
  };
};

// --- Diff anti-Goodhart guard ------------------------------------------------
const isTestFile = (relPosix) => TEST_FILE_RE.test(relPosix);

const parseNameStatusZ = (stdout) => {
  const parts = String(stdout || '').split('\0');
  const changes = [];
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const status = parts[i];
    const filePath = parts[i + 1];
    if (!status || !filePath) continue;
    changes.push({ status: status.trim(), file: toPosix(filePath) });
  }
  return changes;
};

const analyzeTestDiff = (patchText) => {
  const violations = [];
  let currentFile = null;
  let inHunk = false;
  let hunkStart = 0;
  let deletedAssertions = 0;
  let addedNonTrivialAssertions = 0;

  const flushHunk = () => {
    if (inHunk && currentFile && isTestFile(currentFile) && deletedAssertions > addedNonTrivialAssertions) {
      violations.push({
        code: 'test-assertion-deleted',
        file: currentFile,
        detail: `hunk at line ${hunkStart}: deleted ${deletedAssertions} assertion(s) with only ${addedNonTrivialAssertions} non-trivial replacement(s)`,
      });
    }
    inHunk = false;
    deletedAssertions = 0;
    addedNonTrivialAssertions = 0;
  };

  for (const line of String(patchText || '').split(/\r?\n/)) {
    if (line.startsWith('diff --git ')) {
      flushHunk();
      currentFile = null;
      continue;
    }
    if (line.startsWith('+++ b/')) {
      currentFile = toPosix(line.slice(6));
      continue;
    }
    if (line.startsWith('+++ /dev/null')) {
      // deleted file is already handled via name-status === 'D'
      currentFile = null;
      continue;
    }
    if (line.startsWith('@@ ')) {
      flushHunk();
      inHunk = true;
      const m = line.match(/\+(\d+)/);
      hunkStart = m ? Number.parseInt(m[1], 10) : 0;
      continue;
    }
    if (!inHunk || !currentFile || !isTestFile(currentFile)) continue;

    if (line.startsWith('+') && !line.startsWith('+++')) {
      const content = line.slice(1);
      if (SKIP_MARKER_RE.test(content)) {
        violations.push({
          code: 'test-skip-added',
          file: currentFile,
          detail: `added skip/ignore marker: ${scrubPreview(content, 120)}`,
        });
      }
      if (TRIVIAL_ASSERT_RE.test(content)) {
        violations.push({
          code: 'test-assertion-trivialized',
          file: currentFile,
          detail: `added trivial assertion: ${scrubPreview(content, 120)}`,
        });
      } else if (ASSERT_RE.test(content)) {
        addedNonTrivialAssertions += 1;
      }
    } else if (line.startsWith('-') && !line.startsWith('---')) {
      const content = line.slice(1);
      if (ASSERT_RE.test(content)) {
        deletedAssertions += 1;
      }
    }
  }
  flushHunk();
  return violations;
};

export const verifyDiff = (root, { baseSha, tier = 1 } = {}, env = process.env, opts = {}) => {
  const target = requireTargetRoot(root, env, opts);
  const charter = loadCharter(target.root);
  if (!Number.isInteger(tier) || tier < 1 || tier > 4) {
    fail('invalid-tier', `tier must be an integer 1..4, got: ${tier}`, 2);
  }
  if (!charter.allow_tiers.includes(tier)) {
    fail('tier-disallowed', `tier ${tier} is not allowed by charter (allow_tiers=${charter.allow_tiers.join(',')})`, 2);
  }
  if (typeof baseSha !== 'string' || !BASE_SHA_RE.test(baseSha.trim())) {
    fail('invalid-base-sha', `invalid --base commit reference: ${baseSha}`, 2);
  }
  const rev = runGit(target.root, ['rev-parse', '--verify', `${baseSha.trim()}^{commit}`], { timeout: 10000, maxBuffer: 65536 });
  if (rev.error || rev.status !== 0) {
    fail('invalid-base-sha', `cannot resolve base commit ${baseSha}: ${(rev.stderr || rev.error?.message || '').trim()}`, 2);
  }
  const resolvedSha = (rev.stdout || '').trim();

  const nameRes = runGit(target.root, ['diff', '--name-status', '-z', '--no-renames', resolvedSha]);
  if (nameRes.error || nameRes.status !== 0) {
    fail('git-error', `git diff --name-status failed: ${(nameRes.stderr || nameRes.error?.message || '').trim()}`, 2);
  }
  const patchRes = runGit(target.root, ['diff', '-U0', '--no-color', '--no-renames', resolvedSha]);
  if (patchRes.error || patchRes.status !== 0) {
    fail('git-error', `git diff -U0 failed: ${(patchRes.stderr || patchRes.error?.message || '').trim()}`, 2);
  }
  const untrackedRes = runGit(target.root, ['ls-files', '--others', '--exclude-standard', '-z']);
  if (untrackedRes.error || untrackedRes.status !== 0) {
    fail('git-error', `git ls-files --others failed: ${(untrackedRes.stderr || untrackedRes.error?.message || '').trim()}`, 2);
  }

  const changes = parseNameStatusZ(nameRes.stdout);
  const trackedSet = new Set(changes.map((c) => c.file));
  const untrackedFiles = String(untrackedRes.stdout || '')
    .split('\0')
    .map((f) => toPosix(f).trim())
    .filter((f) => f !== '' && !trackedSet.has(f) && f !== '.sdlc' && !f.startsWith('.sdlc/'));
  for (const uf of untrackedFiles) {
    changes.push({ status: 'A', file: uf, untracked: true });
  }

  const violations = [];
  const allowedGlobs = (tier >= 3 && charter.rewrite_paths.length > 0)
    ? [...charter.seams, ...charter.rewrite_paths]
    : charter.seams;

  let nonAdditiveTestCount = 0;
  for (const ch of changes) {
    const fileIsTest = isTestFile(ch.file);
    if (matchesAnyGlob(charter.protected, ch.file)) {
      violations.push({ code: 'protected-path', file: ch.file, detail: `modified protected path (${ch.status})` });
    }
    if (!fileIsTest && !matchesAnyGlob(allowedGlobs, ch.file)) {
      violations.push({
        code: 'seam-escape',
        file: ch.file,
        detail: `tier ${tier} non-test edit outside charter scope`,
      });
    }
    if (fileIsTest && ch.status === 'D') {
      violations.push({ code: 'test-deleted', file: ch.file, detail: 'deleted test file' });
    }
    if (fileIsTest && ch.untracked) {
      try {
        const absTest = containPath(target.root, ch.file, ch.file);
        if (assertSafeExistingPath(target.root, absTest, ch.file, { kind: 'file' })) {
          const content = readRegularFileSafe(absTest, ch.file, { maxBytes: MAX_DOSSIER_FILE_BYTES });
          for (const line of content.split(/\r?\n/)) {
            if (SKIP_MARKER_RE.test(line)) {
              violations.push({ code: 'test-skip-added', file: ch.file, detail: `added skip/ignore marker: ${scrubPreview(line, 120)}` });
            }
            if (TRIVIAL_ASSERT_RE.test(line)) {
              violations.push({ code: 'test-assertion-trivialized', file: ch.file, detail: `added trivial assertion: ${scrubPreview(line, 120)}` });
            }
          }
        }
      } catch {
        // fail-closed: unreadable/symlinked untracked test file flags a violation
        violations.push({ code: 'test-unreadable', file: ch.file, detail: 'untracked test file unreadable or symlinked' });
      }
    }
    if (!(fileIsTest && ch.status === 'A')) {
      nonAdditiveTestCount += 1;
    }
  }

  violations.push(...analyzeTestDiff(patchRes.stdout));

  if (tier === 1 && nonAdditiveTestCount > charter.max_files_per_iter) {
    violations.push({
      code: 'file-count-exceeded',
      file: '*',
      detail: `tier 1 changed ${nonAdditiveTestCount} files (excluding additive tests), exceeding max_files_per_iter=${charter.max_files_per_iter}`,
    });
  }

  return {
    ok: violations.length === 0,
    tier,
    baseSha: resolvedSha,
    changedFiles: changes.length,
    countedFiles: nonAdditiveTestCount,
    maxFilesPerIter: charter.max_files_per_iter,
    violations,
  };
};

// --- Cross-language black-box differential parity oracle ---------------------
const validateArgv = (argv, label) => {
  if (!Array.isArray(argv) || argv.length === 0) {
    fail('invalid-argv', `${label} must be a non-empty JSON array of strings`, 2);
  }
  for (const item of argv) {
    if (typeof item !== 'string' || item.includes('\0')) {
      fail('invalid-argv', `${label} must contain only strings without NUL bytes`, 2);
    }
  }
  if (argv[0].trim() === '') {
    fail('invalid-argv', `${label}[0] executable must be non-empty`, 2);
  }
  return argv;
};

const compareValues = (a, b, tol) => {
  if (typeof a === 'number' && typeof b === 'number') {
    if (tol !== null) return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= tol;
    return Object.is(a, b) || (a === 0 && b === 0);
  }
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
    return a === b;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (!compareValues(a[i], b[i], tol)) return false;
    }
    return true;
  }
  const aKeys = Object.keys(a).filter((k) => !FORBIDDEN_KEYS.has(k)).sort();
  const bKeys = Object.keys(b).filter((k) => !FORBIDDEN_KEYS.has(k)).sort();
  if (aKeys.length !== bKeys.length) return false;
  for (let i = 0; i < aKeys.length; i += 1) {
    if (aKeys[i] !== bKeys[i]) return false;
    if (!compareValues(a[aKeys[i]], b[bKeys[i]], tol)) return false;
  }
  return true;
};

const compareOutputs = (outA, outB, mode, tolerance) => {
  if (mode === 'exact') {
    return { ok: outA === outB, reason: outA === outB ? null : 'stdout-mismatch' };
  }
  if (mode === 'json') {
    if (outA.trim() === '' && outB.trim() === '') return { ok: true, reason: null };
    let ja;
    let jb;
    try {
      ja = JSON.parse(outA);
      jb = JSON.parse(outB);
    } catch {
      return { ok: false, reason: 'invalid-json-output' };
    }
    const eq = compareValues(ja, jb, null);
    return { ok: eq, reason: eq ? null : 'json-mismatch' };
  }
  // mode === 'tolerance'
  let parsedBoth = false;
  let ja;
  let jb;
  try {
    ja = JSON.parse(outA);
    jb = JSON.parse(outB);
    parsedBoth = true;
  } catch {
    parsedBoth = false;
  }
  if (parsedBoth) {
    const eq = compareValues(ja, jb, tolerance);
    return { ok: eq, reason: eq ? null : 'tolerance-json-mismatch' };
  }
  const trimA = outA.trim();
  const trimB = outB.trim();
  if (trimA === '' && trimB === '') return { ok: true, reason: null };
  const tokA = trimA === '' ? [] : trimA.split(/\s+/);
  const tokB = trimB === '' ? [] : trimB.split(/\s+/);
  if (tokA.length !== tokB.length) return { ok: false, reason: 'token-count-mismatch' };
  for (let i = 0; i < tokA.length; i += 1) {
    if (NUMBER_TOKEN_RE.test(tokA[i]) && NUMBER_TOKEN_RE.test(tokB[i])) {
      const na = Number(tokA[i]);
      const nb = Number(tokB[i]);
      if (!Number.isFinite(na) || !Number.isFinite(nb) || Math.abs(na - nb) > tolerance) {
        return { ok: false, reason: 'numeric-tolerance-breach' };
      }
    } else if (tokA[i] !== tokB[i]) {
      return { ok: false, reason: 'token-mismatch' };
    }
  }
  return { ok: true, reason: null };
};

export const runDiffOracle = (params, env = process.env, opts = {}) => {
  if (!isPlainObject(params)) fail('invalid-args', 'runDiffOracle requires an options object', 2);
  const target = requireTargetRoot(params.root, env, opts);
  const legacyArgv = validateArgv(params.legacyArgv, 'legacyArgv');
  const candidateArgv = validateArgv(params.candidateArgv, 'candidateArgv');
  const mode = params.mode ?? 'exact';
  if (!VALID_MODES.has(mode)) fail('invalid-mode', `mode must be exact|json|tolerance, got: ${mode}`, 2);
  const tolerance = params.tolerance ?? 1e-6;
  if (typeof tolerance !== 'number' || !Number.isFinite(tolerance) || tolerance < 0) {
    fail('invalid-tolerance', 'tolerance must be a finite number >= 0', 2);
  }
  const timeoutMs = params.timeoutMs ?? 10000;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 60000) {
    fail('invalid-timeout', 'timeoutMs must be an integer 100..60000', 2);
  }

  const corpusAbs = containPath(target.root, params.corpusPath, '--corpus');
  if (!assertSafeExistingPath(target.root, corpusAbs, '--corpus', { kind: 'file' })) {
    fail('missing-corpus', `corpus file not found: ${params.corpusPath}`, 2);
  }
  const corpusRaw = readRegularFileSafe(corpusAbs, '--corpus', { maxBytes: MAX_CORPUS_BYTES });
  const rawLines = corpusRaw.split(/\r?\n/).filter((l) => l.trim() !== '');
  if (rawLines.length === 0) fail('empty-corpus', 'corpus contains 0 test cases', 2);
  if (rawLines.length > MAX_CORPUS_CASES) {
    fail('corpus-too-large', `corpus has ${rawLines.length} cases (> ${MAX_CORPUS_CASES})`, 2);
  }

  const cases = rawLines.map((line, idx) => {
    let obj;
    try {
      obj = JSON.parse(line);
    } catch (err) {
      fail('invalid-corpus', `corpus line ${idx + 1} is invalid JSON: ${err.message}`, 2);
    }
    if (!isPlainObject(obj)) fail('invalid-corpus', `corpus line ${idx + 1} must be a JSON object`, 2);
    const args = obj.args ?? [];
    if (!Array.isArray(args) || args.some((a) => typeof a !== 'string' || a.includes('\0'))) {
      fail('invalid-corpus', `corpus line ${idx + 1} args must be strings without NUL`, 2);
    }
    const stdin = obj.stdin ?? '';
    if (typeof stdin !== 'string') {
      fail('invalid-corpus', `corpus line ${idx + 1} stdin must be a string`, 2);
    }
    return {
      id: typeof obj.id === 'string' && obj.id.trim() ? scrubPreview(obj.id, 64) : `case-${idx + 1}`,
      args,
      stdin,
      checkStderr: Boolean(obj.check_stderr),
    };
  });

  let passed = 0;
  let failed = 0;
  let legacyTotalMs = 0;
  let candidateTotalMs = 0;
  const divergences = [];

  const recordDivergence = (item) => {
    failed += 1;
    if (divergences.length < MAX_DIVERGENCES) divergences.push(item);
  };

  for (const tc of cases) {
    const t0 = performance.now();
    const leg = spawnSync(legacyArgv[0], [...legacyArgv.slice(1), ...tc.args], {
      cwd: target.root,
      input: tc.stdin,
      shell: false,
      timeout: timeoutMs,
      encoding: 'utf8',
      maxBuffer: ORACLE_MAX_BUFFER,
    });
    legacyTotalMs += performance.now() - t0;

    const t1 = performance.now();
    const cand = spawnSync(candidateArgv[0], [...candidateArgv.slice(1), ...tc.args], {
      cwd: target.root,
      input: tc.stdin,
      shell: false,
      timeout: timeoutMs,
      encoding: 'utf8',
      maxBuffer: ORACLE_MAX_BUFFER,
    });
    candidateTotalMs += performance.now() - t1;

    if (leg.error || cand.error) {
      recordDivergence({
        id: tc.id,
        reason: 'spawn-error-or-timeout',
        legacy: scrubPreview(leg.error ? leg.error.message : `exit=${leg.status}`),
        candidate: scrubPreview(cand.error ? cand.error.message : `exit=${cand.status}`),
      });
      continue;
    }

    if (leg.status !== cand.status) {
      recordDivergence({
        id: tc.id,
        reason: 'exit-code-mismatch',
        legacy: `exit=${leg.status}`,
        candidate: `exit=${cand.status}`,
      });
      continue;
    }

    const outCmp = compareOutputs(leg.stdout || '', cand.stdout || '', mode, tolerance);
    if (!outCmp.ok) {
      recordDivergence({
        id: tc.id,
        reason: outCmp.reason,
        legacy: scrubPreview(leg.stdout || ''),
        candidate: scrubPreview(cand.stdout || ''),
      });
      continue;
    }

    if (tc.checkStderr) {
      const legErr = (leg.stderr || '').trim();
      const candErr = (cand.stderr || '').trim();
      if (legErr !== candErr) {
        recordDivergence({
          id: tc.id,
          reason: 'stderr-mismatch',
          legacy: scrubPreview(legErr),
          candidate: scrubPreview(candErr),
        });
        continue;
      }
    }

    passed += 1;
  }

  const legMs = Number(legacyTotalMs.toFixed(3));
  const candMs = Number(candidateTotalMs.toFixed(3));
  return {
    ok: failed === 0,
    total: cases.length,
    passed,
    failed,
    mode,
    tolerance,
    legacyTotalMs: legMs,
    candidateTotalMs: candMs,
    speedup: candMs > 0 ? Number((legMs / candMs).toFixed(3)) : null,
    divergences,
  };
};

// --- Monotonic baseline ratchet ----------------------------------------------
const parsePrimarySpec = (spec) => {
  if (typeof spec !== 'string' || !spec.includes(':')) {
    fail('invalid-primary', `primarySpec must be <metric>:<minDelta>, got: ${spec}`, 2);
  }
  const idx = spec.lastIndexOf(':');
  const metric = spec.slice(0, idx).trim();
  const deltaStr = spec.slice(idx + 1).trim();
  if (!metric || FORBIDDEN_KEYS.has(metric)) {
    fail('invalid-primary', `invalid primary metric name: ${metric}`, 2);
  }
  const minDelta = Number(deltaStr);
  if (!deltaStr || !Number.isFinite(minDelta) || minDelta <= 0) {
    fail('invalid-primary', `primary minDelta must be a finite number > 0, got: ${deltaStr}`, 2);
  }
  return { metric, minDelta };
};

const extractMetricMap = (current) => {
  if (!isPlainObject(current)) fail('invalid-schema', 'current metrics must be a JSON object', 2);
  if (Object.hasOwn(current, 'metrics') && isPlainObject(current.metrics)) return current.metrics;
  return current;
};

export const ratchetBaseline = (params, env = process.env, opts = {}) => {
  if (!isPlainObject(params)) fail('invalid-args', 'ratchetBaseline requires an options object', 2);
  const target = requireTargetRoot(params.root, env, opts);
  const tier = params.tier ?? 1;
  if (!Number.isInteger(tier) || tier < 1 || tier > 4) {
    fail('invalid-tier', `tier must be an integer 1..4, got: ${tier}`, 2);
  }
  const { metric, minDelta } = parsePrimarySpec(params.primarySpec);
  const baselineAbs = containPath(target.root, params.baselinePath, '--baseline');
  const baseline = readJsonSafe(target.root, params.baselinePath, '--baseline');
  const current = readJsonSafe(target.root, params.currentPath, '--current');

  // Reuses metric-gate.mjs verbatim (validates schema + SHA-256 hash + all guardrails).
  const report = evaluateMetrics(baseline, current);
  if (!report.ok) {
    return { ok: false, exitCode: 1, reason: 'metric-gate-failed', report };
  }

  if (!Object.hasOwn(baseline.metrics, metric)) {
    fail('missing-primary', `primary metric "${metric}" not found in baseline`, 2);
  }
  const curMap = extractMetricMap(current);
  const spec = baseline.metrics[metric];
  if (spec.direction === 'exact') {
    fail('invalid-primary-direction', `primary metric "${metric}" has direction "exact" and cannot be ratcheted`, 2);
  }
  const before = spec.value;
  const after = Object.hasOwn(curMap, metric) ? curMap[metric] : undefined;
  if (typeof after !== 'number' || !Number.isFinite(after)) {
    fail('missing-primary', `primary metric "${metric}" missing or non-finite in current`, 2);
  }

  const improvement = spec.direction === 'lower_is_better' ? (before - after) : (after - before);
  if (improvement < minDelta) {
    return {
      ok: false,
      exitCode: 1,
      reason: 'below-min-delta',
      primary: metric,
      direction: spec.direction,
      before,
      after,
      improvement: Number(improvement.toPrecision(12)),
      minDelta,
      report,
    };
  }

  // Rebuild rules from baseline so bounds/directions remain invariant across ratchets.
  const rules = {};
  for (const [k, s] of Object.entries(baseline.metrics)) {
    if (FORBIDDEN_KEYS.has(k)) continue;
    rules[k] = {
      direction: s.direction,
      ...(s.max_regression_abs !== undefined ? { max_regression_abs: s.max_regression_abs } : {}),
      ...(s.max_regression_pct !== undefined ? { max_regression_pct: s.max_regression_pct } : {}),
      ...(s.hard_min !== undefined ? { hard_min: s.hard_min } : {}),
      ...(s.hard_max !== undefined ? { hard_max: s.hard_max } : {}),
    };
  }
  const commit = params.commit ? stripControl(params.commit).trim().slice(0, 64) : undefined;
  const nowDate = opts.now instanceof Date ? opts.now : new Date(opts.now ?? Date.now());
  const nextBaseline = freezeBaseline(curMap, rules, { commit, now: nowDate });

  writeFileAtomicSafe(
    target.root,
    params.baselinePath,
    `${JSON.stringify(nextBaseline, null, 2)}\n`,
    { force: true, mode: 0o600 },
  );

  const entry = {
    schema: RSI_HISTORY_SCHEMA,
    ts: nowDate.toISOString(),
    ...(commit ? { commit } : {}),
    tier,
    primary: metric,
    min_delta: minDelta,
    before,
    after,
    delta: Number((after - before).toPrecision(12)),
    improvement: Number(improvement.toPrecision(12)),
    baseline_sha256: nextBaseline.sha256,
  };
  appendHistoryRow(target.root, entry);

  return { ok: true, exitCode: 0, baselinePath: baselineAbs, baseline: nextBaseline, entry, report };
};

// --- Status ------------------------------------------------------------------
export const getRsiStatus = (root, env = process.env, opts = {}) => {
  const target = requireTargetRoot(root, env, opts);
  const charterRel = '.sdlc/rsi/charter.json';
  const charterAbs = containPath(target.root, charterRel, charterRel);
  let charter = null;
  let dossier = null;
  if (assertSafeExistingPath(target.root, charterAbs, charterRel, { kind: 'file' })) {
    charter = loadCharter(target.root);
    const st = inspectDossier(target.root, charter);
    dossier = {
      complete: st.issues.length === 0 && st.criticalUnknowns.length === 0 && st.secrets.length === 0,
      issues: st.issues.length,
      criticalUnknowns: st.criticalUnknowns.length,
      secrets: st.secrets.length,
      seamCards: st.seamCardCount,
      seamFiles: st.seamFileCount,
      staleFiles: st.staleFiles,
    };
  }

  let baseline = null;
  const baseRel = '.sdlc/rsi/baseline.json';
  const baseAbs = containPath(target.root, baseRel, baseRel);
  if (assertSafeExistingPath(target.root, baseAbs, baseRel, { kind: 'file' })) {
    try {
      const parsed = JSON.parse(readRegularFileSafe(baseAbs, baseRel));
      baseline = {
        schema: parsed.schema ?? null,
        sha256: parsed.sha256 ?? null,
        commit: parsed.commit ?? null,
        metrics: isPlainObject(parsed.metrics)
          ? Object.fromEntries(Object.entries(parsed.metrics).map(([k, v]) => [k, v?.value]))
          : null,
      };
    } catch {
      baseline = { corrupt: true };
    }
  }

  const history = readHistoryRows(target.root);
  const totalDelta = {};
  for (const row of history) {
    if (typeof row.primary === 'string' && typeof row.improvement === 'number' && Number.isFinite(row.improvement)) {
      totalDelta[row.primary] = Number(((totalDelta[row.primary] || 0) + row.improvement).toPrecision(12));
    }
  }

  return {
    ok: true,
    root: target.root,
    branch: target.branch,
    worktree: target.worktree,
    charter: charter ? {
      slug: charter.slug,
      goal: charter.goal,
      seams: charter.seams,
      max_iterations: charter.max_iterations,
      allow_tiers: charter.allow_tiers,
      ...(charter.deadline_utc ? { deadline_utc: charter.deadline_utc } : {}),
    } : null,
    dossier,
    baseline,
    history: {
      ratchets: history.length,
      totalImprovement: totalDelta,
      latest: history.length > 0 ? history[history.length - 1] : null,
    },
  };
};

// --- CLI ---------------------------------------------------------------------
const usage = () => [
  'Usage:',
  '  node scripts/rsi-gate.mjs check-target  --root <dir> [--json]',
  '  node scripts/rsi-gate.mjs init          --root <dir> --slug <slug> --goal <text> --seams <g1,g2> [--protected <g1,g2>] [--rewrite-paths <g1,g2>] [--max-iterations <n>] [--max-files <n>] [--deadline-utc <iso>] [--allow-tiers 1,2,3,4] [--export-docs] [--force] [--json]',
  '  node scripts/rsi-gate.mjs dossier-check --root <dir> [--export-docs] [--json]',
  '  node scripts/rsi-gate.mjs verify-diff   --root <dir> --base <sha> [--tier 1|2|3|4] [--json]',
  '  node scripts/rsi-gate.mjs diff-oracle   --root <dir> --legacy <json-argv> --candidate <json-argv> --corpus <rel.jsonl> [--mode exact|json|tolerance] [--tolerance <n>] [--timeout-ms <n>] [--json]',
  '  node scripts/rsi-gate.mjs ratchet       --root <dir> --baseline <rel.json> --current <rel.json> --primary <metric:minDelta> [--commit <sha>] [--tier 1|2|3|4] [--json]',
  '  node scripts/rsi-gate.mjs status        --root <dir> [--json]',
].join('\n');

const splitCsv = (vals) => vals
  .flatMap((v) => String(v).split(','))
  .map((s) => s.trim())
  .filter(Boolean);

const parseCliArgs = (argv) => {
  const sub = argv[0];
  if (!sub || sub === '--help' || sub === '-h') return { help: true };
  const valid = new Set(['check-target', 'init', 'dossier-check', 'verify-diff', 'diff-oracle', 'ratchet', 'status']);
  if (!valid.has(sub)) fail('unknown-command', `unknown subcommand: ${sub}`, 2);
  const opts = {
    command: sub,
    root: process.cwd(),
    json: false,
    force: false,
    exportDocs: false,
    seams: [],
    protectedPaths: [],
    rewritePaths: [],
  };
  const takeValue = (flag, idx) => {
    const val = argv[idx + 1];
    if (val === undefined) fail('missing-value', `${flag} requires a value`, 2);
    return val;
  };
  for (let i = 1; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--root') { opts.root = takeValue(arg, i); i += 1; }
    else if (arg === '--slug') { opts.slug = takeValue(arg, i); i += 1; }
    else if (arg === '--goal') { opts.goal = takeValue(arg, i); i += 1; }
    else if (arg === '--seams' || arg === '--seam') { opts.seams.push(takeValue(arg, i)); i += 1; }
    else if (arg === '--protected') { opts.protectedPaths.push(takeValue(arg, i)); i += 1; }
    else if (arg === '--rewrite-paths') { opts.rewritePaths.push(takeValue(arg, i)); i += 1; }
    else if (arg === '--max-iterations') { opts.maxIterations = Number(takeValue(arg, i)); i += 1; }
    else if (arg === '--max-files') { opts.maxFilesPerIter = Number(takeValue(arg, i)); i += 1; }
    else if (arg === '--deadline-utc' || arg === '--deadline') { opts.deadlineUtc = takeValue(arg, i); i += 1; }
    else if (arg === '--allow-tiers') { opts.allowTiers = splitCsv([takeValue(arg, i)]).map(Number); i += 1; }
    else if (arg === '--base') { opts.baseSha = takeValue(arg, i); i += 1; }
    else if (arg === '--tier') { opts.tier = Number(takeValue(arg, i)); i += 1; }
    else if (arg === '--legacy' || arg === '--legacy-argv') { opts.legacyRaw = takeValue(arg, i); i += 1; }
    else if (arg === '--candidate' || arg === '--candidate-argv') { opts.candidateRaw = takeValue(arg, i); i += 1; }
    else if (arg === '--corpus') { opts.corpusPath = takeValue(arg, i); i += 1; }
    else if (arg === '--mode') { opts.mode = takeValue(arg, i); i += 1; }
    else if (arg === '--tolerance' || arg === '--tol') { opts.tolerance = Number(takeValue(arg, i)); i += 1; }
    else if (arg === '--timeout-ms') { opts.timeoutMs = Number(takeValue(arg, i)); i += 1; }
    else if (arg === '--baseline') { opts.baselinePath = takeValue(arg, i); i += 1; }
    else if (arg === '--current') { opts.currentPath = takeValue(arg, i); i += 1; }
    else if (arg === '--primary') { opts.primarySpec = takeValue(arg, i); i += 1; }
    else if (arg === '--commit') { opts.commit = takeValue(arg, i); i += 1; }
    else if (arg === '--export-docs') { opts.exportDocs = true; }
    else if (arg === '--force') { opts.force = true; }
    else if (arg === '--json') { opts.json = true; }
    else if (arg === '--help' || arg === '-h') { return { help: true }; }
    else { fail('unknown-arg', `unknown argument: ${arg}`, 2); }
  }
  return opts;
};

const emit = (json, obj, text) => {
  if (json) console.log(JSON.stringify(obj, null, 2));
  else console.log(text);
};

const parseJsonArgv = (raw, flag) => {
  if (typeof raw !== 'string') fail('missing-value', `${flag} requires a JSON array string`, 2);
  try {
    return JSON.parse(raw);
  } catch (err) {
    fail('invalid-argv', `${flag} must be valid JSON: ${err.message}`, 2);
  }
};

const main = () => {
  try {
    const opts = parseCliArgs(process.argv.slice(2));
    if (opts.help) {
      console.log(usage());
      process.exit(0);
    }

    if (opts.command === 'check-target') {
      const res = checkTargetRoot(opts.root);
      emit(
        opts.json,
        res,
        res.ok
          ? `rsi-gate check-target: OK (${res.root}, branch=${res.branch ?? 'detached'}, worktree=${res.worktree})`
          : `rsi-gate check-target: REFUSED (${res.reason})`,
      );
      process.exit(res.ok ? 0 : 2);
    }

    if (opts.command === 'init') {
      const res = initCharter({
        root: opts.root,
        slug: opts.slug,
        goal: opts.goal,
        seams: splitCsv(opts.seams),
        protectedPaths: splitCsv(opts.protectedPaths),
        rewritePaths: splitCsv(opts.rewritePaths),
        maxIterations: opts.maxIterations ?? 5,
        maxFilesPerIter: opts.maxFilesPerIter ?? 8,
        deadlineUtc: opts.deadlineUtc,
        allowTiers: opts.allowTiers ?? [1, 2, 3, 4],
        exportDocs: opts.exportDocs,
        force: opts.force,
      });
      emit(
        opts.json,
        { ok: true, charterPath: res.charterPath, charter: res.charter },
        `rsi-gate init: wrote ${res.charterPath} (slug=${res.charter.slug}, seams=${res.charter.seams.length})`,
      );
      process.exit(0);
    }

    if (opts.command === 'dossier-check') {
      const res = checkDossier(opts.root, { exportDocs: opts.exportDocs });
      const lines = [
        `rsi-gate dossier-check: ${res.ok ? 'PASS' : 'FAIL'} (cards=${res.seamCards}, seamFiles=${res.seamFiles}, stale=${res.staleFiles.length}, criticalUnknowns=${res.criticalUnknowns.length}, secrets=${res.secrets.length})`,
        ...res.issues.map((i) => `  issue: ${i.file} — ${i.detail}`),
        ...res.criticalUnknowns.map((u) => `  critical-unknown: ${u.file}:${u.line}`),
        ...res.secrets.map((s) => `  secret: ${s.file} (${s.audit})`),
        ...res.staleFiles.map((f) => `  stale: ${f}`),
      ];
      emit(opts.json, res, lines.join('\n'));
      process.exit(res.exitCode);
    }

    if (opts.command === 'verify-diff') {
      if (!opts.baseSha) fail('missing-value', 'verify-diff requires --base <sha>', 2);
      const res = verifyDiff(opts.root, { baseSha: opts.baseSha, tier: opts.tier ?? 1 });
      const lines = [
        `rsi-gate verify-diff: ${res.ok ? 'PASS' : 'FAIL'} (tier=${res.tier}, changed=${res.changedFiles}, counted=${res.countedFiles}, violations=${res.violations.length})`,
        ...res.violations.map((v) => `  [${v.code}] ${v.file}: ${v.detail}`),
      ];
      emit(opts.json, res, lines.join('\n'));
      process.exit(res.ok ? 0 : 1);
    }

    if (opts.command === 'diff-oracle') {
      if (!opts.corpusPath) fail('missing-value', 'diff-oracle requires --corpus <rel.jsonl>', 2);
      const res = runDiffOracle({
        root: opts.root,
        legacyArgv: parseJsonArgv(opts.legacyRaw, '--legacy'),
        candidateArgv: parseJsonArgv(opts.candidateRaw, '--candidate'),
        corpusPath: opts.corpusPath,
        mode: opts.mode ?? 'exact',
        tolerance: opts.tolerance ?? 1e-6,
        timeoutMs: opts.timeoutMs ?? 10000,
      });
      const lines = [
        `rsi-gate diff-oracle: ${res.ok ? 'PASS' : 'FAIL'} (${res.passed}/${res.total} passed, legacy=${res.legacyTotalMs}ms, candidate=${res.candidateTotalMs}ms, speedup=${res.speedup ?? 'n/a'}x)`,
        ...res.divergences.map((d) => `  [${d.reason}] ${d.id}: legacy="${d.legacy}" candidate="${d.candidate}"`),
      ];
      emit(opts.json, res, lines.join('\n'));
      process.exit(res.ok ? 0 : 1);
    }

    if (opts.command === 'ratchet') {
      if (!opts.baselinePath || !opts.currentPath || !opts.primarySpec) {
        fail('missing-value', 'ratchet requires --baseline, --current, and --primary', 2);
      }
      const res = ratchetBaseline({
        root: opts.root,
        baselinePath: opts.baselinePath,
        currentPath: opts.currentPath,
        primarySpec: opts.primarySpec,
        commit: opts.commit,
        tier: opts.tier ?? 1,
      });
      const text = res.ok
        ? `rsi-gate ratchet: PASS (${res.entry.primary}: ${res.entry.before} -> ${res.entry.after}, improvement=${res.entry.improvement}, sha256=${res.baseline.sha256.slice(0, 12)})`
        : `rsi-gate ratchet: FAIL (${res.reason})`;
      emit(opts.json, res, text);
      process.exit(res.exitCode);
    }

    const res = getRsiStatus(opts.root);
    const lines = [
      `rsi-gate status: ${res.root} (branch=${res.branch ?? 'detached'}, worktree=${res.worktree})`,
      `  charter: ${res.charter ? `${res.charter.slug} (tiers=${res.charter.allow_tiers.join(',')}, maxIter=${res.charter.max_iterations})` : 'none'}`,
      `  dossier: ${res.dossier ? `complete=${res.dossier.complete}, cards=${res.dossier.seamCards}, seamFiles=${res.dossier.seamFiles}, stale=${res.dossier.staleFiles.length}` : 'none'}`,
      `  baseline: ${res.baseline ? `sha256=${String(res.baseline.sha256 || '').slice(0, 12)}` : 'none'}`,
      `  history: ratchets=${res.history.ratchets}`,
    ];
    emit(opts.json, res, lines.join('\n'));
    process.exit(0);
  } catch (err) {
    const code = (err && Number.isInteger(err.exitCode)) ? err.exitCode : 2;
    console.error(`rsi-gate: ERROR: ${err && err.message ? err.message : String(err)}`);
    process.exit(code);
  }
};

const isMain = process.argv[1] && safeRealpath(process.argv[1]) === safeRealpath(fileURLToPath(import.meta.url));
if (isMain) main();
