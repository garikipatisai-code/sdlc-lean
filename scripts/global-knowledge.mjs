#!/usr/bin/env node
/**
 * Global knowledge store (Tasks 1-4): resolve + containment + freshness + inject + hardening.
 * Stdlib only: fs, path, os. Fail-open. No secrets reads. Verify docs-only, never exec.
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

/**
 * Resolve canonical global knowledge root.
 * Prefers non-empty XDG_CONFIG_HOME, else ~/.config.
 * @param {object} env optional { XDG_CONFIG_HOME, HOME }
 * @returns {string} <base>/opencode/knowledge/
 */
export function resolveRoot(env) {
  try {
    const e = env && typeof env === 'object' ? env : process.env;
    const xdg = typeof e.XDG_CONFIG_HOME === 'string' ? e.XDG_CONFIG_HOME.trim() : '';
    const home = typeof e.HOME === 'string' && e.HOME ? e.HOME : os.homedir();
    let base = xdg !== '' ? xdg : path.join(home, '.config');
    if (!path.isAbsolute(base)) base = path.join(home, '.config');
    return path.join(base, 'opencode/knowledge/');
  } catch {
    try {
      return path.join(os.homedir(), '.config/opencode/knowledge/');
    } catch {
      return '';
    }
  }
}

function _isUnderRoot(real, rootReal) {
  try {
    if (real === rootReal) return true;
    const sep = rootReal.endsWith(path.sep) ? rootReal : rootReal + path.sep;
    return real.startsWith(sep);
  } catch {
    return false;
  }
}

const TAG_RE = /^[a-z0-9-]{1,32}$/;

/** Tag grammar: lowercase alnum + dash, 1-32 chars. */
export function isValidTag(tag) {
  try {
    return typeof tag === 'string' && TAG_RE.test(tag);
  } catch {
    return false;
  }
}

/**
 * Tag-scoped inject with caps: max 10 entries, max 1500 chars total,
 * per-entry pre-cap. Bad tags → ''. Fail-open, never throws.
 */
export function injectScoped(tags, entries, now) {
  try {
    if (!Array.isArray(tags) || tags.some((t) => !isValidTag(t))) return '';
    if (!Array.isArray(entries) || entries.length === 0) return '';
    const at = now instanceof Date ? now : new Date();
    const clean = (v, n) => String(v || '').replace(/[\r\n\x00-\x1F\x7F]+/g, ' ').trim().slice(0, n);
    const fresh = entries.filter((e) => !isStale(e, at));
    const scoped = fresh.filter((e) => {
      if (!Array.isArray(e.tags) || e.tags.length === 0) return true;
      return e.tags.some((t) => tags.includes(t));
    });
    const lines = [];
    let total = 0;
    for (const e of scoped.slice(0, 10)) {
      const line = `- ${clean(e.claim, 200)} | ${clean(e.source, 80)} | ${clean(e.date, 20)}`;
      if (scanSecrets(line).hit) continue;
      if (total + line.length + 1 > 1500) break;
      lines.push(line);
      total += line.length + 1;
    }
    return lines.join('\n').slice(0, 1500);
  } catch {
    return '';
  }
}

/**
 * Parse a global entry text into provenance fields.
 * Template: `claim | source | date` + `Verify:` + `Status:` + `Review-by:` lines.
 * Fail-open: returns minimal object, never throws.
 */
export function parseEntry(text) {
  try {
    const lines = String(text || '').split('\n');
    const head = (lines[0] || '').split('|').map((s) => s.trim());
    const get = (prefix) => {
      const line = lines.find((l) => l.trim().toLowerCase().startsWith(prefix));
      return line ? line.slice(line.indexOf(':') + 1).trim() : '';
    };
    return {
      claim: head[0] || '',
      source: head[1] || '',
      date: head[2] || '',
      verify: get('verify:'),
      status: (get('status:') || 'verified').toLowerCase(),
      reviewBy: get('review-by:'),
      tags: get('tags:')
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter((s) => isValidTag(s)),
    };
  } catch {
    return { claim: '', source: '', date: '', verify: '', status: 'stale', reviewBy: '' };
  }
}

/**
 * True if entry is stale: status stale or today past Review-by.
 * Stale blocks inject/promote until re-Verified with fresh Review-by.
 */
export function isStale(entry, now) {
  try {
    if (!entry || typeof entry !== 'object') return true;
    if (String(entry.status || '').toLowerCase() === 'stale') return true;
    const rb = String(entry.reviewBy || entry['review-by'] || '').trim();
    if (!rb) return true;
    const nowMs = now instanceof Date ? now.getTime() : Date.parse(String(now ?? Date.now()));
    const rbMs = Date.parse(rb);
    if (!Number.isFinite(rbMs)) return true;
    return nowMs > rbMs;
  } catch {
    return true;
  }
}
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

/**
 * Secret scan (block patterns + entropy): returns { hit } + audit signal.
 * Never throws, never logs content. Verify strings are data only.
 */
export function scanSecrets(text) {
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
}

/**
 * File safety: non-symlink regular file with exact expected mode.
 * Returns false (deny) on mismatch or on any error.
 */
export function checkFileMode(absPath, expected = 0o600) {
  try {
    if (!absPath || typeof absPath !== 'string') return false;
    const st = fs.lstatSync(absPath);
    if (st.isSymbolicLink() || !st.isFile()) return false;
    return (st.mode & 0o777) === expected;
  } catch {
    return false;
  }
}

/**
 * Read entries under root, fail-open. Rejects symlinks, non-regular files,
 * and realpath escapes. Returns [] on any error or violation.
 */
export function readEntries(root) {
  try {
    if (!root || typeof root !== 'string') return [];
    let st;
    try {
      st = fs.lstatSync(root);
    } catch {
      return []; // absent → fail-open
    }
    if (st.isSymbolicLink()) return [];
    if (!st.isDirectory()) return [];
    let rootReal;
    try {
      rootReal = fs.realpathSync(root);
    } catch {
      return [];
    }
    let names;
    try {
      names = fs.readdirSync(rootReal);
    } catch {
      return [];
    }
    const out = [];
    for (const name of names) {
      try {
        if (name === '__proto__' || name === 'constructor' || name === 'prototype') continue;
        const abs = path.join(rootReal, name);
        const lst = fs.lstatSync(abs);
        if (lst.isSymbolicLink()) continue;
        if (!lst.isFile()) continue;
        let real;
        try {
          real = fs.realpathSync(abs);
        } catch {
          continue;
        }
        if (!_isUnderRoot(real, rootReal)) continue;
        out.push({ name, path: real });
      } catch {
        continue;
      }
    }
    return out;
  } catch {
    return [];
  }
}
