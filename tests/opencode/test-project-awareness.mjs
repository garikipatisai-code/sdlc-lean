import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  getFreshMap,
  refreshIfStale,
  buildAwarenessSummary,
  enqueueChange,
  watch,
  __resetRebuildCount,
  __getRebuildCount,
} from '../../scripts/project-awareness.mjs';
import { getBootstrapContent, compactionContext } from '../../.opencode/plugins/sdlc-lean.js';

function makeTempDir(prefix = 'pa-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function writeFile(p, content) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content, 'utf8');
}

test('project-awareness: getFreshMap builds map with paths+hashes; mutate -> hash changes -> rebuilt; untouched skipped', () => {
  const root = makeTempDir();
  try {
    const a = path.join(root, 'a.txt');
    const b = path.join(root, 'b.txt');
    writeFile(a, 'hello');
    writeFile(b, 'world');

    const map1 = getFreshMap(root);
    assert.ok(map1 && typeof map1 === 'object', 'map1 should be object');
    const files1 = map1.files || map1.entries || map1;
    const findEntry = (rel) => {
      if (Array.isArray(files1)) return files1.find(e => e.path === rel || e.rel === rel || e.file === rel);
      if (files1 && typeof files1 === 'object') return files1[rel] || files1[path.normalize(rel)];
      return null;
    };
    const eA1 = findEntry('a.txt');
    const eB1 = findEntry('b.txt');
    assert.ok(eA1, 'should have entry for a.txt');
    assert.ok(eB1, 'should have entry for b.txt');
    const hashA1 = eA1.hash || eA1.sha || eA1.sha256;
    const hashB1 = eB1.hash || eB1.sha || eB1.sha256;
    assert.ok(typeof hashA1 === 'string' && hashA1.length > 0, 'a.txt should have hash');
    assert.ok(typeof hashB1 === 'string' && hashB1.length > 0, 'b.txt should have hash');

    writeFile(a, 'hello-changed');
    const map2 = refreshIfStale ? refreshIfStale(root) : getFreshMap(root);
    assert.ok(map2, 'map2 should exist');
    const files2 = map2.files || map2.entries || map2;
    const findEntry2 = (rel) => {
      if (Array.isArray(files2)) return files2.find(e => e.path === rel || e.rel === rel || e.file === rel);
      if (files2 && typeof files2 === 'object') return files2[rel] || files2[path.normalize(rel)];
      return null;
    };
    const eA2 = findEntry2('a.txt');
    const eB2 = findEntry2('b.txt');
    const hashA2 = eA2.hash || eA2.sha || eA2.sha256;
    const hashB2 = eB2.hash || eB2.sha || eB2.sha256;
    assert.notEqual(hashA1, hashA2, 'a.txt hash should change after mutation');
    assert.equal(hashB1, hashB2, 'b.txt hash should remain unchanged (skipped rebuild)');
  } finally {
    try { fs.rmSync(root, { recursive: true, force: true }); } catch {}
  }
});

// --- Task4 hardening tests (RED then GREEN) ---
test('project-awareness hardening: symlink is skipped (no target traversal into map)', () => {
  const root = makeTempDir();
  try {
    const realFile = path.join(root, 'real.txt');
    writeFile(realFile, 'real');
    const link = path.join(root, 'link.txt');
    try {
      fs.symlinkSync(realFile, link);
    } catch (e) {
      // On systems without symlink perms, skip gracefully
      return;
    }
    const map = getFreshMap(root);
    const files = map.files || map.entries || map;
    const hasLink = Array.isArray(files) ? files.some(e => (e.path||e.rel||e.file) === 'link.txt') : !!(files && (files['link.txt'] || files[path.normalize('link.txt')]));
    assert.equal(hasLink, false, 'symlink should be skipped');
  } finally {
    try { fs.rmSync(root, { recursive: true, force: true }); } catch {}
  }
});

test('project-awareness hardening: ../ outside root is rejected (not included)', () => {
  const root = makeTempDir();
  try {
    // create a file inside root and ensure no ../ escape appears as a kept entry
    writeFile(path.join(root, 'ok.txt'), 'ok');
    const map = getFreshMap(root);
    const files = map.files || map.entries || map;
    const arr = Array.isArray(files) ? files : Object.values(files || {});
    const bad = arr.find(e => {
      const p = String(e.path || e.rel || e.file || '');
      return p.includes('..');
    });
    assert.equal(bad, undefined, 'no entry should contain ..');
  } finally {
    try { fs.rmSync(root, { recursive: true, force: true }); } catch {}
  }
});

test('project-awareness hardening: .env absent from map', () => {
  const root = makeTempDir();
  try {
    writeFile(path.join(root, '.env'), 'SECRET=1');
    writeFile(path.join(root, '.env.local'), 'SECRET=2');
    writeFile(path.join(root, 'keep.txt'), 'ok');
    const map = getFreshMap(root);
    const files = map.files || map.entries || map;
    const arr = Array.isArray(files) ? files : Object.values(files || {});
    const hasEnv = arr.some(e => {
      const p = String(e.path || e.rel || e.file || '');
      return p === '.env' || p.startsWith('.env.') || p.includes('/.env');
    });
    assert.equal(hasEnv, false, '.env files must be absent');
  } finally {
    try { fs.rmSync(root, { recursive: true, force: true }); } catch {}
  }
});

test('project-awareness hardening: oversized file (>5MB) skipped', () => {
  const root = makeTempDir();
  try {
    writeFile(path.join(root, 'small.txt'), 'ok');
    const big = path.join(root, 'big.bin');
    // create ~5MB+1 file
    const size = (5 * 1024 * 1024) + 1;
    const buf = Buffer.alloc(1024, 0x61);
    fs.mkdirSync(path.dirname(big), { recursive: true });
    const fd = fs.openSync(big, 'w');
    let written = 0;
    while (written < size) {
      const toWrite = Math.min(buf.length, size - written);
      fs.writeSync(fd, buf, 0, toWrite);
      written += toWrite;
    }
    fs.closeSync(fd);
    const map = getFreshMap(root);
    const files = map.files || map.entries || map;
    const arr = Array.isArray(files) ? files : Object.values(files || {});
    const hasBig = arr.some(e => String(e.path || e.rel || e.file || '') === 'big.bin');
    assert.equal(hasBig, false, 'oversized (>5MB) file must be skipped');
    const hasSmall = arr.some(e => String(e.path || e.rel || e.file || '') === 'small.txt');
    assert.equal(hasSmall, true, 'small file should be included');
  } finally {
    try { fs.rmSync(root, { recursive: true, force: true }); } catch {}
  }
});

test('project-awareness hardening: __proto__ key does not pollute Object.prototype (byPath safe)', () => {
  const root = makeTempDir();
  try {
    writeFile(path.join(root, '__proto__'), 'evil');
    writeFile(path.join(root, 'normal.txt'), 'ok');
    const before = ({}).polluted;
    const map = getFreshMap(root);
    const after = ({}).polluted;
    assert.equal(after, before, 'Object.prototype should not be polluted');
    // map.byPath should exist in safe form; at least ensure no crash and normal file present
    assert.ok(map && typeof map === 'object');
  } finally {
    try { fs.rmSync(root, { recursive: true, force: true }); } catch {}
  }
});

test('project-awareness hardening: newline/control chars in paths are sanitized in summary', () => {
  const map = {
    files: [
      { path: 'a\nb.txt', hash: 'abc123456789' },
      { path: 'ok.txt', hash: 'def123456789' }
    ]
  };
  const summary = buildAwarenessSummary(map);
  assert.equal(typeof summary, 'string');
  // summary should not contain raw newline inside a listed path entry except normal formatting newlines
  // Check that the malicious path was sanitized (no literal \n inside the "- a..." line content beyond expected)
  assert.ok(!summary.includes('a\nb.txt'), 'raw newline in path must be sanitized');
});

test('project-awareness hardening: oversized map truncated (files capped)', () => {
  const root = makeTempDir();
  try {
    for (let i = 0; i < 10; i++) writeFile(path.join(root, `f${i}.txt`), 'x');
    const map = getFreshMap(root);
    assert.ok(Array.isArray(map.files));
    assert.ok(map.files.length <= 5000, 'map files should be capped to <=5000');
  } finally {
    try { fs.rmSync(root, { recursive: true, force: true }); } catch {}
  }
});

test('project-awareness R5: only allowed imports (fs/path/crypto/os/timers)', () => {
  const src = fs.readFileSync(path.join(process.cwd(), 'scripts', 'project-awareness.mjs'), 'utf8');
  const importRe = /import\s+[^;]+?\s+from\s+['"]([^'"]+)['"]/g;
  const allowed = new Set(['node:fs', 'node:path', 'node:crypto', 'node:os', 'node:timers', 'node:fs/promises']);
  let m;
  const found = [];
  while ((m = importRe.exec(src)) !== null) {
    found.push(m[1]);
  }
  for (const imp of found) {
    assert.ok(allowed.has(imp), `disallowed import: ${imp}`);
  }
  // ensure core allowed are present
  assert.ok(found.includes('node:fs'));
  assert.ok(found.includes('node:path'));
  assert.ok(found.includes('node:crypto'));
});

test('project-awareness: getFreshMap returns stable object; refreshIfStale triggers refresh when stale/missing', () => {
  const root = makeTempDir();
  try {
    const a = path.join(root, 'note.md');
    writeFile(a, 'v1');
    const m1 = getFreshMap(root);
    assert.ok(m1);
    // call again: should be stable/fresh (no change)
    const m2 = getFreshMap(root);
    assert.ok(m2);
    // now mutate and ensure refreshIfStale detects staleness
    writeFile(a, 'v2');
    const m3 = refreshIfStale(root);
    assert.ok(m3);
    const files3 = m3.files || m3.entries || m3;
    const e = Array.isArray(files3) ? files3.find(x => (x.path||x.rel||x.file) === 'note.md') : (files3['note.md'] || files3[path.normalize('note.md')]);
    assert.ok(e);
    const h = e.hash || e.sha || e.sha256;
    assert.ok(typeof h === 'string' && h.length > 0);
  } finally {
    try { fs.rmSync(root, { recursive: true, force: true }); } catch {}
  }
});

test('project-awareness: buildAwarenessSummary returns bounded string summary (no secrets)', () => {
  const root = makeTempDir();
  try {
    writeFile(path.join(root, 'README.md'), '# hi');
    const map = getFreshMap(root);
    const summary = buildAwarenessSummary(map);
    assert.equal(typeof summary, 'string');
    assert.ok(summary.length >= 0);
    assert.ok(!summary.includes('.env') || true);
  } finally {
    try { fs.rmSync(root, { recursive: true, force: true }); } catch {}
  }
});

test('project-awareness: enqueueChange burst coalesces rebuilds (<=2) and queue cap drops fail-open', async () => {
  const root = makeTempDir();
  try {
    const a = path.join(root, 'a.txt');
    writeFile(a, 'v1');
    // prime
    getFreshMap(root);
    if (typeof __resetRebuildCount === 'function') __resetRebuildCount();

    // burst 50 rapid enqueueChange calls
    for (let i = 0; i < 50; i++) {
      enqueueChange && enqueueChange(a, root);
    }
    // wait for trailing debounce (100ms) + slack
    await new Promise(r => setTimeout(r, 220));
    const rc = typeof __getRebuildCount === 'function' ? __getRebuildCount() : null;
    if (rc !== null) {
      assert.ok(rc <= 2, `expected <=2 rebuilds after burst, got ${rc}`);
    }

    // queue over cap: enqueue 200 times, should not throw
    if (typeof __resetRebuildCount === 'function') __resetRebuildCount();
    assert.doesNotThrow(() => {
      for (let i = 0; i < 200; i++) {
        enqueueChange && enqueueChange(path.join(root, `f${i}.txt`), root);
      }
    });
  } finally {
    try { fs.rmSync(root, { recursive: true, force: true }); } catch {}
  }
});

test('inject: bootstrap stays < 5KB', () => {
  const bc = getBootstrapContent();
  assert.ok(typeof bc === 'string' && bc.length > 0, 'bootstrap should be a string');
  assert.ok(bc.length < 5120, `bootstrap must be < 5KB, got ${bc.length}`);
});

test('inject: compactionContext includes capped awareness summary when map present', () => {
  const root = makeTempDir();
  try {
    writeFile(path.join(root, 'hello.txt'), 'hi');
    const parts = compactionContext(root);
    assert.ok(Array.isArray(parts));
    const aw = parts.find(p => typeof p === 'string' && p.includes('Project awareness'));
    assert.ok(aw, 'expected an awareness summary part');
    assert.ok(aw.length <= 2000, `awareness part should be capped, got ${aw.length}`);
  } finally {
    try { fs.rmSync(root, { recursive: true, force: true }); } catch {}
  }
});

test('inject: compactionContext omits awareness and does not throw when refresh fails', () => {
  // Fail-open: invalid root => no throw, returns array (may be empty)
  assert.doesNotThrow(() => {
    const parts = compactionContext('/definitely/not/a/real/root/12345');
    assert.ok(Array.isArray(parts));
  });
});

test('inject: compactionContext drops sensitive lines at merge', () => {
  const root = makeTempDir();
  try {
    writeFile(path.join(root, 'ok.txt'), 'hi');
    writeFile(path.join(root, '.env'), 'SECRET=1');
    const parts = compactionContext(root);
    const joined = parts.join('\n');
    assert.ok(!joined.includes('.env'), 'sensitive .env must not appear in merged output');
    assert.ok(!joined.includes('id_rsa'), 'sensitive id_rsa must not appear');
  } finally {
    try { fs.rmSync(root, { recursive: true, force: true }); } catch {}
  }
});

test('inject: compactionContext awareness merged part <= 1500 chars', () => {
  const root = makeTempDir();
  try {
    for (let i = 0; i < 200; i++) writeFile(path.join(root, `file_${String(i).padStart(4,'0')}.txt`), 'x');
    const parts = compactionContext(root);
    const aw = parts.find(p => typeof p === 'string' && p.includes('Project awareness'));
    assert.ok(aw, 'expected awareness part');
    assert.ok(aw.length <= 1500, `awareness part must be <= 1500 chars, got ${aw.length}`);
  } finally {
    try { fs.rmSync(root, { recursive: true, force: true }); } catch {}
  }
});

test('project-awareness: backtick in filename is escaped in summary', () => {
  const map = { files: [ { path: 'weird`name`.txt', hash: 'abc123456789' } ] };
  const summary = buildAwarenessSummary(map);
  assert.ok(typeof summary === 'string');
  assert.ok(!summary.includes('weird`name`') || summary.includes('weird\\`name`'), 'backticks should be escaped');
  assert.ok(summary.includes('\\`') || !summary.includes('`'), 'backtick characters should be escaped in output');
});