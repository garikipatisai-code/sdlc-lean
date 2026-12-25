import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const pluginURL = pathToFileURL(path.resolve(import.meta.dirname, '../../.opencode/plugins/sdlc-lean.js')).href;
const plugin = await import(pluginURL);
const specURL = pathToFileURL(path.resolve(import.meta.dirname, '../../scripts/spec-check.mjs')).href;
const spec = await import(specURL);

const makeRepo = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bash-gate-'));
  fs.mkdirSync(path.join(root, 'docs', 'specs'), { recursive: true });
  fs.mkdirSync(path.join(root, 'docs', 'plans'), { recursive: true });
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.writeFileSync(path.join(root, 'docs', 'specs', 'spec.md'), '# Spec\n');
  fs.writeFileSync(path.join(root, 'docs', 'plans', 'plan.md'), '---\nspec: docs/specs/spec.md\nstatus: approved\napproved_by: t\napproved_at: 2026-10-24T00:00:00Z\nfiles:\n  - src/app.js\nallow:\n  - docs/debt-ledger.md\n---\n# Plan\n\n| # | Task | Verify |\n|---|---|---|\n| 1 | Fixture task | node --version |\n');
  fs.writeFileSync(path.join(root, 'docs', 'debt-ledger.md'), '# Debt\n');
  fs.writeFileSync(path.join(root, 'src', 'app.js'), '// app\n');
  return root;
};

test('parse redirect writes', () => {
  assert.deepEqual(plugin.parseBashWriteTargets('cat > outside.js'), ['outside.js']);
  assert.deepEqual(plugin.parseBashWriteTargets('echo hi >> outside.js'), ['outside.js']);
});

test('parse tee -a and inline python/node writes without flagging read-only open', () => {
  assert.deepEqual(plugin.parseBashWriteTargets('echo x | tee -a outside.js'), ['outside.js']);
  assert.deepEqual(
    plugin.parseBashWriteTargets(`python3 -c "open('outside.py', 'w').write('x')"`),
    ['outside.py'],
  );
  assert.deepEqual(
    plugin.parseBashWriteTargets(`python3 -c "open('outside.py', 'r+').write('x')"`),
    ['outside.py'],
  );
  assert.deepEqual(
    plugin.parseBashWriteTargets(`python3 -c "Path('outside.py').write_text('x')"`),
    ['outside.py'],
  );
  assert.deepEqual(
    plugin.parseBashWriteTargets(`python3 -c "Path('outside.bin').write_bytes(b'x')"`),
    ['outside.bin'],
  );
  assert.deepEqual(
    plugin.parseBashWriteTargets(`node -e "fs.writeFileSync('outside.js', 'x')"`),
    ['outside.js'],
  );
  assert.deepEqual(
    plugin.parseBashWriteTargets(`node -e "fs.appendFile('outside.log', 'x')"`),
    ['outside.log'],
  );
  assert.deepEqual(
    plugin.parseBashWriteTargets(`python3 -c "open('/dev/null', 'w').write('x')"`),
    [],
  );
  assert.deepEqual(
    plugin.parseBashWriteTargets(`python3 -c "open('outside.py', 'r').read()"`),
    [],
  );
  assert.deepEqual(
    plugin.parseBashWriteTargets(`python3 -c "open('outside.py', 'rb').read()"`),
    [],
  );
});

test('bash tee/inline python write outside scope blocked', (t) => {
  const root = makeRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const gate = spec.buildGate(root, 'docs/plans/plan.md');
  spec.writeGate(root, gate);
  assert.throws(() => plugin.checkSpecGate('bash', { command: 'echo hi | tee -a outside.js' }, root), /spec gate|outside|blocked/i);
  assert.throws(
    () => plugin.checkSpecGate('bash', { command: `python3 -c "open('outside.py', 'w').write('x')"` }, root),
    /spec gate|outside|blocked/i,
  );
  assert.doesNotThrow(
    () => plugin.checkSpecGate('bash', { command: `python3 -c "open('outside.py', 'r').read()"` }, root),
  );
});

test('bash redirect outside scope blocked', (t) => {
  const root = makeRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const gate = spec.buildGate(root, 'docs/plans/plan.md');
  spec.writeGate(root, gate);
  assert.throws(() => plugin.checkSpecGate('bash', { command: 'cat > outside.js' }, root), /spec gate|outside|blocked/i);
});

test('allowlisted test/verify/git-read pass', () => {
  assert.equal(plugin.checkImplementerBash('implementer', 'node --test tests/x.mjs'), true);
  assert.equal(plugin.checkImplementerBash('implementer', 'npm run verify'), true);
  assert.equal(plugin.checkImplementerBash('implementer', 'git status'), true);
});

test('fail open on unparseable/missing root', () => {
  assert.doesNotThrow(() => plugin.checkSpecGate('bash', { command: 'cat > outside.js' }, undefined));
  assert.doesNotThrow(() => plugin.checkSpecGate('bash', { command: 'totally unparseable ???' }, undefined));
});