import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as spec from '../../scripts/spec-check.mjs';

const CLI = fileURLToPath(new URL('../../scripts/spec-check.mjs', import.meta.url));

const makeRoot = (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'spec-check-evidence-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'docs/plans'), { recursive: true });
  return root;
};

const writePlan = (root, rows) => {
  const planAbs = path.join(root, 'docs/plans/plan.md');
  const text = ['# Plan', '', '| # | Task | Verify |', '|---|---|---|', ...rows, ''].join('\n');
  fs.writeFileSync(planAbs, text);
  return { planAbs, text };
};

// Approved plan + spec + active gate, for --run/--out cases which now require one.
const writeApprovedPlan = (root, rows) => {
  fs.mkdirSync(path.join(root, 'docs/specs'), { recursive: true });
  fs.writeFileSync(path.join(root, 'docs/specs/spec.md'), '# Spec\n');
  const planAbs = path.join(root, 'docs/plans/plan.md');
  const text = [
    '---',
    'spec: docs/specs/spec.md',
    'status: approved',
    'approved_by: tester',
    'approved_at: 2026-10-24T00:00:00Z',
    'files:',
    '  - src/app.js',
    '---',
    '',
    '# Plan',
    '',
    '| # | Task | Verify |',
    '|---|---|---|',
    ...rows,
    '',
  ].join('\n');
  fs.writeFileSync(planAbs, text);
  spec.writeGate(root, spec.buildGate(root, 'docs/plans/plan.md'));
  return { planAbs, text };
};

const GREEN_ROWS = [
  '| 1 | alpha | `node -e "process.exit(0)"` |',
  '| 2 | beta | `node --version` |',
];

const runEvidence = (root, args) =>
  spawnSync(process.execPath, [CLI, 'evidence', ...args], { cwd: root, encoding: 'utf8', timeout: 30000 });

const sha256Of = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

test('evidence skeleton mirrors the plan table 1:1 and writes nothing', (t) => {
  const root = makeRoot(t);
  const { planAbs, text } = writePlan(root, GREEN_ROWS);

  const res = runEvidence(root, ['docs/plans/plan.md']);
  assert.equal(res.status, 0, res.stderr);
  const doc = JSON.parse(res.stdout);

  assert.equal(doc.plan, 'docs/plans/plan.md');
  assert.equal(doc.plan_sha256, sha256Of(planAbs));
  assert.match(doc.plan_sha256, /^[0-9a-f]{64}$/);
  const expected = spec
    .parsePlanTasks(text)
    .map(({ task, verify }) => ({ task, verify, exit: null, at: null }));
  assert.deepEqual(doc.tasks, expected);
  // Backticked cell normalized once by the parser (parsePlanTasks), copied verbatim.
  assert.equal(doc.tasks[0].verify, 'node -e "process.exit(0)"');
  assert.equal(fs.existsSync(path.join(root, 'docs/plans/plan-evidence.json')), false);
});

test('evidence --run without an active gate is refused and writes nothing', (t) => {
  const root = makeRoot(t);
  writePlan(root, [
    `| 1 | marker | \`node -e "require('fs').writeFileSync('executed.txt', 'x')"\` |`,
  ]);

  const res = runEvidence(root, ['docs/plans/plan.md', '--run']);
  assert.notEqual(res.status, 0, `expected refusal, got stdout=${res.stdout} stderr=${res.stderr}`);
  assert.equal(fs.existsSync(path.join(root, 'docs/plans/plan-evidence.json')), false);
  assert.equal(fs.existsSync(path.join(root, 'executed.txt')), false);
});

test('evidence --out without an active gate is refused and writes nothing', (t) => {
  const root = makeRoot(t);
  writePlan(root, GREEN_ROWS);

  const res = runEvidence(root, ['docs/plans/plan.md', '--out', 'docs/plans/plan-evidence.json']);
  assert.notEqual(res.status, 0, `expected refusal, got stdout=${res.stdout} stderr=${res.stderr}`);
  assert.equal(fs.existsSync(path.join(root, 'docs/plans/plan-evidence.json')), false);
});

test('evidence --run fills real exits and UTC at on a green plan', (t) => {
  const root = makeRoot(t);
  writeApprovedPlan(root, GREEN_ROWS);

  const res = runEvidence(root, ['docs/plans/plan.md', '--run']);
  assert.equal(res.status, 0, res.stderr);
  const doc = JSON.parse(res.stdout);
  assert.deepEqual(doc.tasks.map((row) => row.exit), [0, 0]);
  for (const row of doc.tasks) {
    assert.match(row.at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/);
  }
  // --run without --out writes the default evidenceFor path.
  const written = JSON.parse(fs.readFileSync(path.join(root, 'docs/plans/plan-evidence.json'), 'utf8'));
  assert.deepEqual(written, doc);
});

test('evidence --run --out writes the JSON file at the default evidence path', (t) => {
  const root = makeRoot(t);
  const { planAbs } = writeApprovedPlan(root, GREEN_ROWS);

  const res = runEvidence(root, ['docs/plans/plan.md', '--run', '--out', 'docs/plans/plan-evidence.json']);
  assert.equal(res.status, 0, res.stderr);
  const doc = JSON.parse(fs.readFileSync(path.join(root, 'docs/plans/plan-evidence.json'), 'utf8'));
  assert.equal(doc.plan_sha256, sha256Of(planAbs));
  assert.deepEqual(doc.tasks.map((row) => row.exit), [0, 0]);
  assert.deepEqual(doc, JSON.parse(res.stdout));
});

test('evidence --out at a non-default path is refused and writes nothing', (t) => {
  const root = makeRoot(t);
  writeApprovedPlan(root, GREEN_ROWS);

  const res = runEvidence(root, ['docs/plans/plan.md', '--run', '--out', 'docs/plans/custom-evidence.json']);
  assert.notEqual(res.status, 0, `expected refusal, got stdout=${res.stdout} stderr=${res.stderr}`);
  assert.equal(fs.existsSync(path.join(root, 'docs/plans/custom-evidence.json')), false);
  assert.equal(fs.existsSync(path.join(root, 'docs/plans/plan-evidence.json')), false);
});

test('evidence runs Verify without a shell: quotes intact, nonzero honest', (t) => {
  const root = makeRoot(t);
  writeApprovedPlan(root, [
    `| 1 | quoted-space | \`node -e "process.exit('x y'.length === 3 ? 0 : 1)"\` |`,
    '| 2 | honestly-red | `node -e "process.exit(3)"` |',
  ]);

  const res = runEvidence(root, ['docs/plans/plan.md', '--run', '--out', 'docs/plans/plan-evidence.json']);
  assert.equal(res.status, 0, res.stderr);
  const doc = JSON.parse(fs.readFileSync(path.join(root, 'docs/plans/plan-evidence.json'), 'utf8'));
  // Quoted script with a space ran intact (0); exit 3 recorded, never masked.
  assert.deepEqual(doc.tasks.map((row) => row.exit), [0, 3]);
});

test('evidence --run refuses compound-shell Verify before executing any task', (t) => {
  const root = makeRoot(t);
  writeApprovedPlan(root, [
    `| 1 | marker | \`node -e "require('fs').writeFileSync('executed.txt', 'x')"\` |`,
    '| 2 | shellish | `node -e "process.exit(0)" ; touch shell-pwned.txt` |',
  ]);

  const res = runEvidence(root, ['docs/plans/plan.md', '--run']);
  assert.notEqual(res.status, 0, `expected refusal, got stdout=${res.stdout} stderr=${res.stderr}`);
  assert.equal(fs.existsSync(path.join(root, 'executed.txt')), false, 'no task may run before validation');
  assert.equal(fs.existsSync(path.join(root, 'shell-pwned.txt')), false);
  assert.equal(fs.existsSync(path.join(root, 'docs/plans/plan-evidence.json')), false, 'no evidence written on refusal');
});

test('evidence --out under symlinked dir is refused, nothing written outside', (t) => {
  const root = makeRoot(t);
  writeApprovedPlan(root, GREEN_ROWS);
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'spec-check-outside-'));
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  const outsideFile = path.join(outside, 'evil.json');
  fs.writeFileSync(outsideFile, 'untouched\n');
  // Default evidence path itself is a symlink escaping the repo.
  fs.symlinkSync(outsideFile, path.join(root, 'docs/plans/plan-evidence.json'));

  const res = runEvidence(root, ['docs/plans/plan.md', '--run']);
  assert.notEqual(res.status, 0, `expected refusal, got stdout=${res.stdout} stderr=${res.stderr}`);
  assert.equal(fs.readFileSync(outsideFile, 'utf8'), 'untouched\n');
});
