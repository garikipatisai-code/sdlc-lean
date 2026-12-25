#!/usr/bin/env node
// scripts/experiment-ledger.mjs
//
// Append-only cross-session experiment & dead-end memory (.sdlc/experiments.jsonl).
// Zero dependencies (Node builtins only).
//
// Usage:
//   node scripts/experiment-ledger.mjs log --hypothesis "..." --verdict kept|reverted|dead_end|inconclusive --why "..." [--commit sha] [--metrics '{"k":1}'] [--id exp-001] [--dead-end] [--root <dir>]
//   node scripts/experiment-ledger.mjs summary [--max-chars 1200] [--root <dir>]
//   node scripts/experiment-ledger.mjs list [--dead-ends] [--json] [--root <dir>]

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const EXPERIMENT_SCHEMA = 'sdlc-lean/experiment@1';
export const VALID_VERDICTS = Object.freeze(['kept', 'reverted', 'dead_end', 'inconclusive']);
export const MAX_LINE_BYTES = 2048;
const DEFAULT_MAX_LINES = 200;
const DEFAULT_MAX_BYTES = 262144;
const DEFAULT_SUMMARY_MAX_CHARS = 1200;
const ID_RE = /^[A-Za-z0-9._-]{1,64}$/;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

// Inlined from scripts/global-knowledge.mjs so this script stays standalone in global installs.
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

const cleanText = (value, maxLen) => (
  String(value ?? '').replace(/[\r\n\x00-\x1F\x7F]+/g, ' ').trim().slice(0, maxLen)
);

const isPlainObject = (value) => (
  value !== null && typeof value === 'object' && !Array.isArray(value)
);

const isUnderRoot = (realTarget, realRoot) => {
  if (realTarget === realRoot) return false;
  const sep = realRoot.endsWith(path.sep) ? realRoot : realRoot + path.sep;
  return realTarget.startsWith(sep);
};

const resolveLedgerPaths = (root) => {
  if (typeof root !== 'string' || root.trim() === '') {
    throw new Error('experiment-ledger: root directory is required');
  }
  const absRoot = path.resolve(root);
  const sdlcDir = path.join(absRoot, '.sdlc');
  const filePath = path.join(sdlcDir, 'experiments.jsonl');
  return { absRoot, sdlcDir, filePath };
};

const ensureSafeSdlcDir = (absRoot, sdlcDir) => {
  const realRoot = fs.realpathSync(absRoot);
  let st = null;
  try {
    st = fs.lstatSync(sdlcDir);
  } catch (err) {
    if (!err || err.code !== 'ENOENT') throw err;
  }
  if (!st) {
    fs.mkdirSync(sdlcDir, { mode: 0o700 });
    st = fs.lstatSync(sdlcDir);
  }
  if (st.isSymbolicLink() || !st.isDirectory()) {
    throw new Error('experiment-ledger: refused non-directory or symlink .sdlc');
  }
  const realSdlc = fs.realpathSync(sdlcDir);
  if (!isUnderRoot(realSdlc, realRoot)) {
    throw new Error('experiment-ledger: .sdlc escapes root via symlink');
  }
  return realRoot;
};

const checkSafeLedgerFileForRead = (root) => {
  const { absRoot, sdlcDir, filePath } = resolveLedgerPaths(root);
  let realRoot;
  try {
    realRoot = fs.realpathSync(absRoot);
  } catch {
    return null;
  }
  let dirSt;
  try {
    dirSt = fs.lstatSync(sdlcDir);
  } catch {
    return null;
  }
  if (dirSt.isSymbolicLink() || !dirSt.isDirectory()) return null;
  let realSdlc;
  try {
    realSdlc = fs.realpathSync(sdlcDir);
  } catch {
    return null;
  }
  if (!isUnderRoot(realSdlc, realRoot)) return null;
  let fileSt;
  try {
    fileSt = fs.lstatSync(filePath);
  } catch {
    return null;
  }
  if (fileSt.isSymbolicLink() || !fileSt.isFile()) return null;
  let realFile;
  try {
    realFile = fs.realpathSync(filePath);
  } catch {
    return null;
  }
  if (!isUnderRoot(realFile, realSdlc)) return null;
  return filePath;
};

const validateMetrics = (metrics) => {
  if (metrics === undefined) return undefined;
  if (!isPlainObject(metrics)) {
    throw new Error('experiment-ledger: metrics must be a plain JSON object');
  }
  const out = {};
  for (const key of Object.keys(metrics).sort()) {
    if (FORBIDDEN_KEYS.has(key)) continue;
    const val = metrics[key];
    if (typeof val !== 'number' || !Number.isFinite(val)) {
      throw new Error(`experiment-ledger: metric "${key}" must be a finite number`);
    }
    out[key] = val;
  }
  return out;
};

/**
 * Read experiments from `<root>/.sdlc/experiments.jsonl` (fail-open).
 */
export const readExperiments = (root, { maxLines = DEFAULT_MAX_LINES, maxBytes = DEFAULT_MAX_BYTES } = {}) => {
  const empty = { entries: [], skippedMalformed: 0, skippedSecrets: 0 };
  try {
    const filePath = checkSafeLedgerFileForRead(root);
    if (!filePath) return empty;
    const O_NOFOLLOW = fs.constants.O_NOFOLLOW ?? 0;
    let fd;
    try {
      fd = fs.openSync(filePath, fs.constants.O_RDONLY | O_NOFOLLOW);
    } catch {
      return empty;
    }
    let raw = '';
    try {
      const st = fs.fstatSync(fd);
      if (!st.isFile()) return empty;
      const cap = Math.max(1, Number.isFinite(maxBytes) ? Math.floor(maxBytes) : DEFAULT_MAX_BYTES);
      if (st.size <= cap) {
        raw = fs.readFileSync(fd, 'utf8');
      } else {
        const start = st.size - cap;
        const buf = Buffer.alloc(cap);
        let offset = 0;
        while (offset < cap) {
          const n = fs.readSync(fd, buf, offset, cap - offset, start + offset);
          if (n <= 0) break;
          offset += n;
        }
        const chunk = buf.subarray(0, offset).toString('utf8');
        // Drop partial leading line after tail-seek.
        const nl = chunk.indexOf('\n');
        raw = nl >= 0 ? chunk.slice(nl + 1) : '';
      }
    } catch {
      return empty;
    } finally {
      try { fs.closeSync(fd); } catch { /* already closed */ }
    }

    const lineCap = Math.max(1, Number.isFinite(maxLines) ? Math.floor(maxLines) : DEFAULT_MAX_LINES);
    const nonEmpty = raw.split(/\r?\n/).filter((l) => l.trim() !== '');
    const slice = nonEmpty.length > lineCap ? nonEmpty.slice(nonEmpty.length - lineCap) : nonEmpty;

    const entries = [];
    let skippedMalformed = 0;
    let skippedSecrets = 0;
    for (const line of slice) {
      if (scanSecrets(line).hit) {
        skippedSecrets += 1;
        continue;
      }
      let obj;
      try {
        obj = JSON.parse(line);
      } catch {
        skippedMalformed += 1;
        continue;
      }
      if (
        !isPlainObject(obj)
        || obj.schema !== EXPERIMENT_SCHEMA
        || !VALID_VERDICTS.includes(obj.verdict)
        || typeof obj.hypothesis !== 'string'
        || obj.hypothesis.trim() === ''
      ) {
        skippedMalformed += 1;
        continue;
      }
      entries.push(obj);
    }
    return { entries, skippedMalformed, skippedSecrets };
  } catch {
    return empty;
  }
};

const nextExperimentId = (root) => {
  const { entries } = readExperiments(root, { maxLines: 10000, maxBytes: 4 * 1024 * 1024 });
  let maxNum = 0;
  for (const e of entries) {
    const m = typeof e.id === 'string' ? e.id.match(/^exp-(\d+)$/) : null;
    if (m) {
      const n = Number.parseInt(m[1], 10);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  const next = Math.max(entries.length + 1, maxNum + 1);
  return `exp-${String(next).padStart(3, '0')}`;
};

/**
 * Append one validated experiment record to `<root>/.sdlc/experiments.jsonl`.
 * Fail-closed on invalid schema, secrets, oversize line (>2048 bytes), or symlinks.
 */
export const appendExperiment = (root, entry, { now } = {}) => {
  if (!isPlainObject(entry)) {
    throw new Error('experiment-ledger: entry must be a plain object');
  }
  const { absRoot, sdlcDir, filePath } = resolveLedgerPaths(root);
  if (typeof entry.hypothesis !== 'string' || entry.hypothesis.trim() === '') {
    throw new Error('experiment-ledger: hypothesis must be a non-empty string');
  }
  if (!VALID_VERDICTS.includes(entry.verdict)) {
    throw new Error(`experiment-ledger: invalid verdict "${entry.verdict}" (expected ${VALID_VERDICTS.join('|')})`);
  }
  const atDate = entry.at !== undefined
    ? new Date(entry.at)
    : (now instanceof Date ? now : new Date(now ?? Date.now()));
  if (!Number.isFinite(atDate.getTime())) {
    throw new Error('experiment-ledger: invalid timestamp');
  }
  const realRoot = ensureSafeSdlcDir(absRoot, sdlcDir);
  const realSdlc = fs.realpathSync(sdlcDir);
  if (!isUnderRoot(realSdlc, realRoot)) {
    throw new Error('experiment-ledger: .sdlc escapes root');
  }
  let fileSt = null;
  try {
    fileSt = fs.lstatSync(filePath);
  } catch (err) {
    if (!err || err.code !== 'ENOENT') throw err;
  }
  if (fileSt && (fileSt.isSymbolicLink() || !fileSt.isFile())) {
    throw new Error('experiment-ledger: refused symlink or non-regular experiments.jsonl');
  }

  let id = entry.id;
  if (id === undefined || id === null || id === '') {
    id = nextExperimentId(absRoot);
  } else if (typeof id !== 'string' || !ID_RE.test(id)) {
    throw new Error(`experiment-ledger: invalid id "${id}"`);
  }

  const record = {
    schema: EXPERIMENT_SCHEMA,
    at: atDate.toISOString(),
    id,
    hypothesis: entry.hypothesis.trim(),
  };
  if (entry.commit !== undefined && entry.commit !== null && String(entry.commit).trim() !== '') {
    record.commit = String(entry.commit).trim();
  }
  const metrics = validateMetrics(entry.metrics);
  if (metrics !== undefined) {
    record.metrics = metrics;
  }
  record.verdict = entry.verdict;
  record.why = typeof entry.why === 'string' ? entry.why.trim() : '';
  record.dead_end = entry.dead_end !== undefined ? Boolean(entry.dead_end) : entry.verdict === 'dead_end';

  const line = JSON.stringify(record);
  if (Buffer.byteLength(line, 'utf8') > MAX_LINE_BYTES) {
    throw new Error(`experiment-ledger: record exceeds ${MAX_LINE_BYTES} byte limit`);
  }
  if (scanSecrets(line).hit) {
    throw new Error('experiment-ledger: refused record containing secret-like content');
  }

  const O_NOFOLLOW = fs.constants.O_NOFOLLOW ?? 0;
  const flags = fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_APPEND | O_NOFOLLOW;
  let fd;
  try {
    fd = fs.openSync(filePath, flags, 0o600);
  } catch (err) {
    if (err && err.code === 'ELOOP') {
      throw new Error('experiment-ledger: experiments.jsonl is a symlink');
    }
    throw err;
  }
  try {
    const st = fs.fstatSync(fd);
    if (!st.isFile()) {
      throw new Error('experiment-ledger: experiments.jsonl is not a regular file');
    }
    const buf = Buffer.from(line + '\n', 'utf8');
    let off = 0;
    while (off < buf.length) {
      off += fs.writeSync(fd, buf, off, buf.length - off);
    }
  } finally {
    try { fs.closeSync(fd); } catch { /* already closed */ }
  }
  return record;
};

/**
 * Render a compact Markdown summary for compaction injection (fail-open).
 * Returns '' when absent or when no usable kept/dead_end/reverted entries exist.
 */
export const summarizeForContext = (root, { maxChars = DEFAULT_SUMMARY_MAX_CHARS } = {}) => {
  try {
    const cap = Number.isFinite(maxChars) ? Math.floor(maxChars) : DEFAULT_SUMMARY_MAX_CHARS;
    if (cap <= 0) return '';
    const { entries } = readExperiments(root);
    if (entries.length === 0) return '';

    const keptEntries = entries.filter((e) => e.verdict === 'kept');
    const latestKept = keptEntries.length > 0 ? keptEntries[keptEntries.length - 1] : null;
    const deadOrReverted = entries
      .filter((e) => e.dead_end === true || e.verdict === 'dead_end' || e.verdict === 'reverted')
      .slice(-8)
      .reverse();

    if (!latestKept && deadOrReverted.length === 0) return '';

    const lines = ['## Experiment ledger (.sdlc/experiments.jsonl)'];
    if (latestKept) {
      const id = cleanText(latestKept.id || 'kept', 64);
      let detail = '';
      if (isPlainObject(latestKept.metrics)) {
        const keys = Object.keys(latestKept.metrics).filter((k) => !FORBIDDEN_KEYS.has(k)).sort().slice(0, 3);
        const kvs = keys
          .filter((k) => typeof latestKept.metrics[k] === 'number' && Number.isFinite(latestKept.metrics[k]))
          .map((k) => `${cleanText(k, 48)}=${latestKept.metrics[k]}`);
        if (kvs.length > 0) detail = kvs.join(', ');
      }
      if (!detail) detail = cleanText(latestKept.hypothesis, 120);
      const line = `- [kept] ${id}: ${detail}`;
      if (!scanSecrets(line).hit) lines.push(line);
    }

    for (const e of deadOrReverted) {
      const tag = (e.dead_end === true || e.verdict === 'dead_end') ? 'dead_end' : 'reverted';
      const hyp = cleanText(e.hypothesis, 120);
      const why = cleanText(e.why, 120);
      const line = why ? `- [${tag}] ${hyp} — ${why}` : `- [${tag}] ${hyp}`;
      if (!scanSecrets(line).hit) lines.push(line);
    }

    if (lines.length <= 1) return '';
    const text = lines.join('\n');
    if (text.length <= cap) return text;
    if (cap <= 2) return text.slice(0, cap);
    return `${text.slice(0, cap - 2)}\n…`;
  } catch {
    return '';
  }
};

const usage = () => [
  'Usage:',
  '  node scripts/experiment-ledger.mjs log --hypothesis "..." --verdict kept|reverted|dead_end|inconclusive --why "..." [--commit sha] [--metrics \'{"k":1}\'] [--id exp-001] [--dead-end] [--root <dir>]',
  '  node scripts/experiment-ledger.mjs summary [--max-chars 1200] [--root <dir>]',
  '  node scripts/experiment-ledger.mjs list [--dead-ends] [--json] [--root <dir>]',
].join('\n');

const parseCliArgs = (argv) => {
  const sub = argv[0];
  if (!sub || sub === '--help' || sub === '-h') return { help: true };
  if (!['log', 'summary', 'list'].includes(sub)) {
    throw new Error(`unknown command: ${sub}`);
  }
  const opts = { command: sub, root: process.cwd(), deadEnds: false, json: false };
  const takeValue = (flag, idx) => {
    const val = argv[idx + 1];
    if (val === undefined) throw new Error(`${flag} requires a value`);
    return val;
  };
  for (let i = 1; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--hypothesis') { opts.hypothesis = takeValue(arg, i); i += 1; }
    else if (arg === '--verdict') { opts.verdict = takeValue(arg, i); i += 1; }
    else if (arg === '--why') { opts.why = takeValue(arg, i); i += 1; }
    else if (arg === '--commit') { opts.commit = takeValue(arg, i); i += 1; }
    else if (arg === '--metrics') { opts.metrics = takeValue(arg, i); i += 1; }
    else if (arg === '--id') { opts.id = takeValue(arg, i); i += 1; }
    else if (arg === '--max-chars') { opts.maxChars = Number(takeValue(arg, i)); i += 1; }
    else if (arg === '--root') { opts.root = path.resolve(takeValue(arg, i)); i += 1; }
    else if (arg === '--dead-end') { opts.deadEnd = true; }
    else if (arg === '--dead-ends') { opts.deadEnds = true; }
    else if (arg === '--json') { opts.json = true; }
    else if (arg === '--help' || arg === '-h') { return { help: true }; }
    else { throw new Error(`unknown argument: ${arg}`); }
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
    if (opts.command === 'log') {
      let metrics;
      if (opts.metrics !== undefined) {
        try {
          metrics = JSON.parse(opts.metrics);
        } catch (err) {
          throw new Error(`--metrics must be valid JSON: ${err.message}`);
        }
      }
      const record = appendExperiment(opts.root, {
        id: opts.id,
        hypothesis: opts.hypothesis,
        verdict: opts.verdict,
        why: opts.why ?? '',
        commit: opts.commit,
        metrics,
        ...(opts.deadEnd ? { dead_end: true } : {}),
      });
      console.log(JSON.stringify(record));
      process.exit(0);
    }
    if (opts.command === 'summary') {
      const out = summarizeForContext(opts.root, {
        maxChars: opts.maxChars !== undefined ? opts.maxChars : DEFAULT_SUMMARY_MAX_CHARS,
      });
      if (out) console.log(out);
      process.exit(0);
    }
    const { entries, skippedMalformed, skippedSecrets } = readExperiments(opts.root);
    const filtered = opts.deadEnds
      ? entries.filter((e) => e.dead_end === true || e.verdict === 'dead_end')
      : entries;
    if (opts.json) {
      console.log(JSON.stringify({ entries: filtered, skippedMalformed, skippedSecrets }, null, 2));
    } else {
      for (const e of filtered) {
        const tag = (e.dead_end === true || e.verdict === 'dead_end') ? 'dead_end' : e.verdict;
        console.log(`${e.id || '?'} [${tag}] ${cleanText(e.hypothesis, 120)}${e.why ? ` — ${cleanText(e.why, 120)}` : ''}`);
      }
    }
    process.exit(0);
  } catch (err) {
    console.error(`experiment-ledger: ERROR: ${err && err.message ? err.message : String(err)}`);
    process.exit(1);
  }
};

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main();
