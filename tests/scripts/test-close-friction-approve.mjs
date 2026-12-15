// Close-friction fix (T1): approve (human + machine) refuses plans without
// a valid task table with missing-task-table BEFORE any marker/frontmatter
// write. Hermetic: tmp roots only, never the repo .sdlc.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'url';

const specURL = pathToFileURL(path.resolve(import.meta.dirname, '../../scripts/spec-check.mjs')).href;
const spec = await import(specURL);
const scriptPath = path.resolve(import.meta.dirname, '../../scripts/spec-check.mjs');

const TASK_HEADER = '# | Task | Spec req | Files | Test | Expected | Verify';
const ENVELOPE_REL = 'docs/envelope.md';
const PLAN_REL = 'docs/plans/plan.md';
const SPEC_REL = 'docs/specs/spec.md';
const LEDGER_REL = 'docs/audit-ledger.md';
const markerRel = path.join('.sdlc', 'spec-gate.json');

const tablelessPlan = `---
spec: ${SPEC_REL}
status: draft
approved_by: 
approved_at: 
files:
  - src/app.js
---

# Plan

Envelope: ${ENVELOPE_REL}

No task table here.
`;

const tablePlan = (status = 'approved') => `---
spec: ${SPEC_REL}
status: ${status}
approved_by: tester
approved_at: ${new Date(Date.now() - 60_000).toISOString()}
files:
  - src/app.js
---

# Plan

Envelope: ${ENVELOPE_REL}

| ${TASK_HEADER} |
|---|---|---|---|---|---|---|
| 1 | Do task | MA-1 | src/app.js | unit | green | true |
`;

const tablelessApprovedPlan = () => tablelessPlan.replace('status: draft', 'status: approved').replace('approved_by: \n', 'approved_by: tester\n').replace('approved_at: \n', `approved_at: ${new Date(Date.now() - 60_000).toISOString()}\n`);

const envelopeText = (paths = ['src/app.js', 'docs/specs/spec.md']) => `# Envelope — standing pre-approval (test fixture)

## Paths (allowed scope, relative only)

${paths.map((p) => `- ${p}`).join('\n')}

## Reversibility (reversal = commit SHA per run)

- reversal: git commit SHA of the reverting commit, recorded per run in the audit ledger row
- strategy: git revert <SHA> restores the tree

## No external effects (nothing leaves this machine)

- publish: no
- release: no
- spend: no
- network-prod: no
- grader-changes: no
- red-close: no

## Budgets (loop caps for the unattended run)

- max-iterations: 3
- check: npm run verify
`;

const git = (root, args) => {
  const res = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  assert.equal(res.status, 0, `git ${args.join(' ')} failed: ${res.stderr || res.stdout}`);
  return res;
};

const makeRoot = (t, plan) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'close-friction-approve-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'docs', 'specs'), { recursive: true });
  fs.mkdirSync(path.join(root, 'docs', 'plans'), { recursive: true });
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.writeFileSync(path.join(root, SPEC_REL), '# Spec\n');
  fs.writeFileSync(path.join(root, 'src', 'app.js'), '// app\n');
  fs.writeFileSync(path.join(root, PLAN_REL), plan);
  return root;
};

const makeMachineRepo = (t, plan) => {
  const root = makeRoot(t, plan);
  fs.writeFileSync(path.join(root, ENVELOPE_REL), envelopeText());
  fs.writeFileSync(
    path.join(root, LEDGER_REL),
    `# Audit ledger\n\n| date | tier | check | result | reversal |\n|---|---|---|---|---|\n| 2026-10-31T12:00:00.000Z | Human | manual | accept | ${ENVELOPE_REL} |\n`,
  );
  git(root, ['init']);
  git(root, ['config', 'user.email', 'test@example.com']);
  git(root, ['config', 'user.name', 'Test']);
  git(root, ['add', '-A']);
  git(root, ['commit', '--no-gpg-sign', '-m', 'init']);
  return root;
};

const codeOf = (fn) => {
  try { fn(); } catch (err) { return String(err?.code ?? err?.message ?? err); }
  return null;
};

test('human approve refuses a table-less plan (missing-task-table, file untouched, no marker)', (t) => {
  const root = makeRoot(t, tablelessPlan);
  const planAbs = path.join(root, PLAN_REL);
  const before = fs.readFileSync(planAbs, 'utf8');
  const errors = [];
  const origError = console.error;
  const origLog = console.log;
  console.error = (...args) => { errors.push(args.join(' ')); };
  console.log = () => {};
  let code;
  try {
    code = spec.main(['--root', root, 'approve', PLAN_REL], { stdinTTY: true, stdoutTTY: true });
  } finally {
    console.error = origError;
    console.log = origLog;
  }
  assert.equal(code, 1, `expected refusal exit 1, got ${code}: ${errors.join('\n')}`);
  assert.match(errors.join('\n'), /missing-task-table/);
  assert.equal(fs.readFileSync(planAbs, 'utf8'), before, 'refusal must leave the plan file byte-identical');
  assert.equal(fs.existsSync(path.join(root, markerRel)), false, 'refusal must write no marker');
});

test('machine approve refuses a table-less plan (missing-task-table, file untouched, no marker)', (t) => {
  const root = makeMachineRepo(t, tablelessApprovedPlan());
  const planAbs = path.join(root, PLAN_REL);
  const before = fs.readFileSync(planAbs, 'utf8');
  const ledgerBefore = fs.readFileSync(path.join(root, LEDGER_REL), 'utf8');
  const code = codeOf(() => spec.approveMachineGate(root, { plan: PLAN_REL, envelope: ENVELOPE_REL }));
  assert.match(code, /missing-task-table/);
  assert.equal(fs.readFileSync(planAbs, 'utf8'), before, 'refusal must leave the plan file byte-identical');
  assert.equal(fs.existsSync(path.join(root, markerRel)), false, 'refusal must write no marker');
  assert.equal(fs.readFileSync(path.join(root, LEDGER_REL), 'utf8'), ledgerBefore, 'refusal must not append the ledger');
});

test('human approve still approves a plan with a valid task table', (t) => {
  const root = makeRoot(t, tablePlan('draft'));
  const origLog = console.log;
  console.log = () => {};
  let code;
  try {
    code = spec.main(['--root', root, 'approve', PLAN_REL], { stdinTTY: true, stdoutTTY: true });
  } finally {
    console.log = origLog;
  }
  assert.equal(code, 0);
  assert.equal(fs.existsSync(path.join(root, markerRel)), true, 'valid approval must write the marker');
});

test('machine approve still approves a plan with a valid task table', (t) => {
  const root = makeMachineRepo(t, tablePlan());
  const first = spec.approveMachineGate(root, { plan: PLAN_REL, envelope: ENVELOPE_REL });
  assert.equal(first.plan, PLAN_REL);
  assert.equal(fs.existsSync(path.join(root, markerRel)), true, 'valid approval must write the marker');
});

assert.ok(scriptPath.endsWith('spec-check.mjs'));
