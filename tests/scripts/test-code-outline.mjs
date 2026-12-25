// Tests for scripts/code-outline.mjs: zero-dep symbol outline & anchors (Phase B2).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const repoRoot = path.resolve(import.meta.dirname, '../..');
const scriptPath = path.join(repoRoot, 'scripts/code-outline.mjs');

const mkTmp = (t, prefix = 'sdlc-outline-') => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};

const runCli = (args) => spawnSync(process.execPath, [scriptPath, ...args], { encoding: 'utf8' });

test('Python outline and anchor track decorators, async def, class, and nested methods', (t) => {
  const tmp = mkTmp(t);
  fs.writeFileSync(
    path.join(tmp, 'sample.py'),
    [
      'def top_fn(x):',
      '    return x + 1',
      '',
      'class Engine:',
      '    @staticmethod',
      '    async def run(a, b):',
      '        """doc"""',
      '        return a + b',
      '',
      '    def stop(self):',
      '        return True',
      '',
    ].join('\n'),
  );
  const out = runCli(['outline', 'sample.py', '--json', '--root', tmp]);
  assert.equal(out.status, 0, out.stderr);
  const syms = JSON.parse(out.stdout);
  assert.deepEqual(syms.map((s) => s.symbol), ['top_fn', 'Engine', 'Engine.run', 'Engine.stop']);
  const runSym = syms.find((s) => s.symbol === 'Engine.run');
  assert.equal(runSym.startLine, 5); // includes @staticmethod decorator

  const anch = runCli(['anchor', 'sample.py', '--symbol', 'run', '--context', '1', '--root', tmp]);
  assert.equal(anch.status, 0, anch.stderr);
  assert.match(anch.stdout, /## sample\.py:5-8 \(Engine\.run\)/);
  assert.match(anch.stdout, /6:\s+async def run/);

  const miss = runCli(['anchor', 'sample.py', '--symbol', 'nonexistent', '--root', tmp]);
  assert.equal(miss.status, 1);
});

test('JS/ESM outline ignores braces inside strings and comments', (t) => {
  const tmp = mkTmp(t);
  fs.writeFileSync(
    path.join(tmp, 'app.mjs'),
    [
      'export function alpha() {',
      '  const s = "} } }"; // }',
      '  /* { */',
      '  return s;',
      '}',
      'export const beta = async (x) => {',
      '  return x;',
      '};',
      'export class Store {',
      '  get(k) {',
      '    return k;',
      '  }',
      '}',
    ].join('\n'),
  );
  const out = runCli(['outline', 'app.mjs', '--json', '--root', tmp]);
  assert.equal(out.status, 0, out.stderr);
  const syms = JSON.parse(out.stdout);
  assert.deepEqual(syms.map((s) => s.symbol), ['alpha', 'beta', 'Store', 'Store.get']);
  assert.equal(syms[0].startLine, 1);
  assert.equal(syms[0].endLine, 5);
});

test('Go, Rust, and fallback chunk outlines', (t) => {
  const tmp = mkTmp(t);
  fs.writeFileSync(
    path.join(tmp, 'svc.go'),
    [
      'package main',
      'type Server struct {',
      '  Port int',
      '}',
      'func (s *Server) Start() error {',
      '  return nil',
      '}',
      'func Helper() int {',
      '  return 1',
      '}',
    ].join('\n'),
  );
  const goOut = JSON.parse(runCli(['outline', 'svc.go', '--json', '--root', tmp]).stdout);
  assert.deepEqual(goOut.map((s) => s.symbol), ['Server', 'Start', 'Helper']);

  fs.writeFileSync(
    path.join(tmp, 'lib.rs'),
    [
      'pub struct Config {',
      '  pub n: usize,',
      '}',
      'impl Config {',
      '  pub async fn load() -> Self {',
      '    Self { n: 1 }',
      '  }',
      '}',
    ].join('\n'),
  );
  const rsOut = JSON.parse(runCli(['outline', 'lib.rs', '--json', '--root', tmp]).stdout);
  assert.deepEqual(rsOut.map((s) => s.symbol), ['Config', 'Config', 'load']);

  fs.writeFileSync(path.join(tmp, 'notes.txt'), Array.from({ length: 250 }, (_, i) => `line ${i + 1}`).join('\n'));
  const txtOut = JSON.parse(runCli(['outline', 'notes.txt', '--json', '--root', tmp]).stdout);
  assert.equal(txtOut.length, 2);
  assert.equal(txtOut[0].kind, 'chunk');
});

test('slice enforces 200-line cap and security guards block traversal, symlinks, and sensitive files', (t) => {
  const tmp = mkTmp(t);
  const outside = mkTmp(t, 'sdlc-outline-out-');
  fs.writeFileSync(path.join(tmp, 'big.txt'), Array.from({ length: 300 }, (_, i) => `L${i + 1}`).join('\n'));
  fs.writeFileSync(path.join(tmp, '.env'), 'SECRET=1\n');
  fs.writeFileSync(path.join(tmp, 'id_rsa'), 'PRIVATE\n');
  fs.writeFileSync(path.join(outside, 'ext.js'), 'function x() {}\n');
  fs.symlinkSync(path.join(outside, 'ext.js'), path.join(tmp, 'link.js'));

  const okSlice = runCli(['slice', 'big.txt', '--start', '1', '--end', '200', '--root', tmp]);
  assert.equal(okSlice.status, 0, okSlice.stderr);

  const bigSlice = runCli(['slice', 'big.txt', '--start', '1', '--end', '201', '--root', tmp]);
  assert.equal(bigSlice.status, 2);

  for (const bad of ['../ext.js', path.join(tmp, 'big.txt'), 'link.js', '.env', 'id_rsa']) {
    const r = runCli(['outline', bad, '--root', tmp]);
    assert.equal(r.status, 2, `expected exit 2 for ${bad}`);
  }
});

test('code-outline CLI defaults --root to process.cwd() when omitted', (t) => {
  const tmp = mkTmp(t);
  fs.writeFileSync(path.join(tmp, 'mod.py'), 'def greet():\n    return "hi"\n');
  const r = spawnSync(process.execPath, [scriptPath, 'outline', 'mod.py', '--json'], { cwd: tmp, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const parsed = JSON.parse(r.stdout);
  assert.deepEqual(parsed.map((s) => s.symbol), ['greet']);
});

test('code-outline detects multiline destructured JS/ESM arrow functions', (t) => {
  const tmp = mkTmp(t);
  fs.writeFileSync(
    path.join(tmp, 'multi.mjs'),
    [
      'export const multi = async ({',
      '  a = 1,',
      '  b = 2,',
      '}) => {',
      '  return a + b;',
      '};',
      'export const after = () => 42;',
    ].join('\n'),
  );
  const out = JSON.parse(runCli(['outline', 'multi.mjs', '--json', '--root', tmp]).stdout);
  assert.deepEqual(out.map((s) => s.symbol), ['multi', 'after']);
  assert.equal(out[0].startLine, 1);
  assert.equal(out[0].endLine, 6);
  const anc = runCli(['anchor', 'multi.mjs', '--symbol', 'multi', '--root', tmp]);
  assert.equal(anc.status, 0, anc.stderr);
  assert.match(anc.stdout, /export const multi = async/);
});
