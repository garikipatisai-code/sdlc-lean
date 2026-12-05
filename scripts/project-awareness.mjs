#!/usr/bin/env node
/**
 * Project awareness (Task 1): hash-memo map builder + R1 entrypoint.
 * Stdlib only: fs, path, crypto. Fail-open. No secrets/.env reads.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

// Mirror plugin sensitive pattern (do not import). Skip sensitive files.
const SENSITIVE_PATH_RE = /(^|\/)[^/]*\.env(?:\.(?!example$|sample$|template$)[^/]*)?$|(^|\/)(id_rsa|id_ed25519)$|\.pem$|\.key$/i;

const _memo = new Map(); // rootReal -> { map, fileHashes: { rel: hash } }

// test/debug counters
let _rebuildCount = 0;
export function __resetRebuildCount() { _rebuildCount = 0; }
export function __getRebuildCount() { return _rebuildCount; }

function _isSensitive(relPath) {
  try {
    const norm = String(relPath || '').replace(/\\/g, '/');
    return SENSITIVE_PATH_RE.test(norm);
  } catch {
    return true; // fail-safe: treat as sensitive if unsure
  }
}

function _sha256File(absPath) {
  let fd = null;
  try {
    const flags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0);
    try {
      fd = fs.openSync(absPath, flags);
    } catch {
      return null;
    }
    const st = fs.fstatSync(fd);
    if (!st || !st.isFile()) return null;
    if (st.size > 5 * 1024 * 1024) return null;
    const buf = fs.readFileSync(fd);
    return crypto.createHash('sha256').update(buf).digest('hex');
  } catch {
    return null;
  } finally {
    try { if (fd !== null) fs.closeSync(fd); } catch {}
  }
}

function _resolveRoot(root) {
  try {
    if (!root || typeof root !== 'string') return null;
    const resolved = path.resolve(root);
    const real = fs.realpathSync(resolved);
    return real;
  } catch {
    return null;
  }
}

function _walkAndBuild(rootReal, relBase = '', depth = 0, state = { count: 0 }) {
  const out = [];
  const MAX_FILES = 5000;
  const MAX_DEPTH = 8;
  if (state.count >= MAX_FILES) return out;
  if (depth > MAX_DEPTH) return out;
  try {
    const absBase = path.join(rootReal, relBase);
    let st;
    try {
      st = fs.lstatSync(absBase);
    } catch {
      return out;
    }
    if (st.isSymbolicLink()) return out;
    if (st.isDirectory()) {
      // ignore common dirs
      const baseName = path.basename(absBase);
      if (relBase !== '' && (baseName === 'node_modules' || baseName === '.git' || baseName === 'dist')) return out;
      let entries = [];
      try {
        entries = fs.readdirSync(absBase, { withFileTypes: true });
      } catch {
        return out;
      }
      for (const ent of entries) {
        if (state.count >= MAX_FILES) break;
        const rel = relBase ? path.join(relBase, ent.name) : ent.name;
        if (_isSensitive(rel)) continue;
        // ignore dirs by name early
        if (ent.isDirectory() && (ent.name === 'node_modules' || ent.name === '.git' || ent.name === 'dist')) continue;
        try {
          if (ent.isSymbolicLink()) continue; // skip symlinks
          const childAbs = path.join(rootReal, rel);
          try {
            const childReal = fs.realpathSync(childAbs);
            const rootWithSep = rootReal.endsWith(path.sep) ? rootReal : rootReal + path.sep;
            if (childReal !== rootReal && !childReal.startsWith(rootWithSep)) continue;
          } catch {
            continue;
          }
          const cst = fs.lstatSync(childAbs);
          if (cst.isSymbolicLink()) continue;
          if (cst.isDirectory()) {
            out.push(..._walkAndBuild(rootReal, rel, depth + 1, state));
          } else if (cst.isFile()) {
            const h = _sha256File(childAbs);
            if (h) {
              out.push({ rel: rel.split(path.sep).join('/'), hash: h });
              state.count++;
            }
          }
        } catch {
          continue;
        }
      }
    } else if (st.isFile()) {
      if (_isSensitive(relBase)) return out;
      try {
        const real = fs.realpathSync(absBase);
        const rootWithSep = rootReal.endsWith(path.sep) ? rootReal : rootReal + path.sep;
        if (real !== rootReal && !real.startsWith(rootWithSep)) return out;
        const h = _sha256File(absBase);
        if (h) { out.push({ rel: relBase.split(path.sep).join('/'), hash: h }); state.count++; }
      } catch {
        return out;
      }
    }
  } catch {
    return out;
  }
  return out;
}

function _buildMap(rootReal) {
  const entries = _walkAndBuild(rootReal, '', 0, { count: 0 });
  const files = entries.map(e => ({ path: e.rel, hash: e.hash }));
  const byPath = Object.create(null);
  for (const f of files) {
    if (f.path === '__proto__' || f.path === 'constructor' || f.path === 'prototype') continue;
    byPath[f.path] = { path: f.path, hash: f.hash };
  }
  return { files, byPath };
}

/**
 * Get fresh project awareness map (R1). Triggers refresh if missing/stale.
 * @param {string} root
 * @returns {object} map { files: [{path, hash}], byPath? }
 */
export function getFreshMap(root) {
  try {
    const rootReal = _resolveRoot(root);
    if (!rootReal) return { files: [] };
    const cached = _memo.get(rootReal);
    if (cached && cached.map) {
      const fresh = _buildMap(rootReal);
      const prevHashes = cached.fileHashes || {};
      let stale = false;
      if (fresh.files.length !== (cached.map.files || []).length) stale = true;
      if (!stale) {
        for (const f of fresh.files) {
          if (prevHashes[f.path] !== f.hash) { stale = true; break; }
        }
        if (!stale) {
          const freshSet = new Set(fresh.files.map(f => f.path));
          for (const k of Object.keys(prevHashes)) {
            if (!freshSet.has(k)) { stale = true; break; }
          }
        }
      }
      if (!stale) return cached.map;
      // stale -> rebuild
      _rebuildCount++;
      const fileHashes = {};
      for (const f of fresh.files) fileHashes[f.path] = f.hash;
      _memo.set(rootReal, { map: fresh, fileHashes });
      return fresh;
    }
    // missing -> build
    _rebuildCount++;
    const built = _buildMap(rootReal);
    const fileHashes = {};
    for (const f of built.files) fileHashes[f.path] = f.hash;
    _memo.set(rootReal, { map: built, fileHashes });
    return built;
  } catch {
    return { files: [] };
  }
}

/**
 * Refresh if stale/missing (explicit). Returns map.
 */
export function refreshIfStale(root) {
  try {
    const rootReal = _resolveRoot(root);
    if (!rootReal) return { files: [] };
    _rebuildCount++;
    const built = _buildMap(rootReal);
    const fileHashes = {};
    for (const f of built.files) fileHashes[f.path] = f.hash;
    _memo.set(rootReal, { map: built, fileHashes });
    return built;
  } catch {
    return { files: [] };
  }
}

// --- Watcher / debounce / queue (Task 2) ---
const _watchState = new Map(); // rootReal -> { queue: Map<string,true>, timer: any, watchers: any[] }

function _enqueueFlush(rootReal) {
  try {
    const st = _watchState.get(rootReal);
    if (!st) return;
    if (st.timer) {
      clearTimeout(st.timer);
      st.timer = null;
    }
    st.timer = setTimeout(() => {
      try {
        const cur = _watchState.get(rootReal);
        if (!cur) return;
        cur.timer = null;
        // drain queue
        cur.queue.clear();
        // refresh using existing getFreshMap
        getFreshMap(rootReal);
      } catch {
        // fail-open
      }
    }, 100);
  } catch {
    // fail-open
  }
}

/**
 * enqueueChange(p, rootOpt): normalize+resolve+startsWith check, bounded queue cap 128 coalesce by path.
 */
export function enqueueChange(p, rootOpt) {
  try {
    const rootReal = _resolveRoot(rootOpt || process.cwd());
    if (!rootReal) return;
    if (!p || typeof p !== 'string') return;
    let abs;
    try {
      abs = path.isAbsolute(p) ? path.resolve(p) : path.resolve(rootReal, p);
    } catch {
      return;
    }
    // normalize + resolve + startsWith check
    let absReal;
    try {
      // try realpath if exists, else use resolved
      try { absReal = fs.realpathSync(abs); } catch { absReal = path.normalize(abs); }
    } catch {
      absReal = path.normalize(abs);
    }
    const rootWithSep = rootReal.endsWith(path.sep) ? rootReal : rootReal + path.sep;
    if (absReal !== rootReal && !absReal.startsWith(rootWithSep)) return;
    if (_isSensitive(path.relative(rootReal, absReal))) return;

    let st = _watchState.get(rootReal);
    if (!st) {
      st = { queue: new Map(), timer: null, watchers: [] };
      _watchState.set(rootReal, st);
    }
    // bounded queue cap 128 coalesce by path (use absReal as key)
    if (!st.queue.has(absReal)) {
      if (st.queue.size >= 128) {
        // drop fail-open (drop new)
        return;
      }
      st.queue.set(absReal, true);
    }
    _enqueueFlush(rootReal);
  } catch {
    // fail-open
  }
}

/**
 * watch(root): fs.watch fail-open, enqueue changes.
 */
export function watch(root) {
  try {
    const rootReal = _resolveRoot(root);
    if (!rootReal) return null;
    let st = _watchState.get(rootReal);
    if (!st) {
      st = { queue: new Map(), timer: null, watchers: [] };
      _watchState.set(rootReal, st);
    }
    try {
      const w = fs.watch(rootReal, { recursive: true }, (eventType, filename) => {
        try {
          if (!filename) return;
          const fp = path.isAbsolute(filename) ? filename : path.join(rootReal, String(filename));
          enqueueChange(fp, rootReal);
        } catch {
          // fail-open
        }
      });
      try { w.on && w.on('error', () => {}); } catch {}
      st.watchers.push(w);
      return w;
    } catch {
      return null;
    }
  } catch {
    return null;
  }
}

/**
 * Build a small, safe awareness summary string from map. No secrets, bounded.
 */
export function buildAwarenessSummary(map) {
  try {
    if (!map) return '';
    const files = Array.isArray(map.files) ? map.files : (Array.isArray(map) ? map : []);
    if (!files.length) return '(no awareness files)';
    const sanitize = (s) => {
      let str = String(s || '').replace(/[\x00-\x1F\x7F]/g, '');
      // neutralize HTML comment markers and long dashes to avoid breaking the wrapper
      str = str.replace(/<!--|-->/g, '');
      str = str.replace(/-{2,}/g, '—');
      return str.slice(0, 200);
    };
    const lines = files.slice(0, 50).map(f => {
      const raw = (f && (f.path || f.rel || f.file)) ? String(f.path || f.rel || f.file) : '';
      // escape backticks and wrap path in backticks (data-only quoting)
      let p = sanitize(raw).replace(/`/g, '\\`');
      const h = (f && (f.hash || f.sha || f.sha256)) ? String(f.hash || f.sha || f.sha256).slice(0, 12) : '';
      return p ? `- \`${p}\`${h ? ` (${h})` : ''}` : null;
    }).filter(Boolean);
    let out = `Project awareness (${files.length} files):\n` + lines.join('\n');
    if (files.length > 50) out += `\n... (+${files.length - 50} more)`;
    // wrap as data-only comment block
    let wrapped = `<!-- project-awareness:data\n${out}\n-->`;
    if (wrapped.length > 1500) wrapped = wrapped.slice(0, 1496) + '\n-->';
    return wrapped;
  } catch {
    return '';
  }
}
