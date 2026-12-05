// Regression: amend must emit a pipe-leading task table that parsePlanTasks accepts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'url';

const scriptPath = path.resolve(import.meta.dirname, '../../scripts/spec-check.mjs');
const moduleURL = pathToFileURL(path.resolve(import.meta.dirname, '../../scripts/spec-check.mjs')).href;

const planTextNoTable = ({
  spec = 'docs/specs/spec.md',
  status = 'approved',
  approvedBy = 'tester',
  approvedAt = '2026-10-24T00:00:00Z',
  files = ['src/app.js'],
} = {}) => `---
spec: ${spec}
status: ${status}
approved_by: ${approvedBy}
approved_at: ${approvedAt}
files:
${files.map((f) => `  - ${f}`).join('\n')}
---

# Plan

Body without a task table.
`;

const makeRepoNoTable = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'spec-check-amend-'));
  fs.mkdirSync(path.join(root, 'docs', 'specs'), { recursive: true });
  fs.mkdirSync(path.join(root, 'docs', 'plans'), { recursive: true });
  fs.writeFileSync(path.join(root, 'docs', 'specs', 'spec.md'), '# Spec\n\nApproved.\n');
  fs.writeFileSync(path.join(root, 'docs', 'plans', 'plan.md'), planTextNoTable());
  return root;
};

test('amend inserts parseable minimal task table', async () => {
  const root = makeRepoNoTable();
  const res = spawnSync(process.execPath, [scriptPath, 'amend', 'docs/plans/plan.md'], { cwd: root, encoding: 'utf8' });
  assert.equal(res.status, 0, `amend failed: ${res.stderr || res.stdout}`);

  const amended = fs.readFileSync(path.join(root, 'docs', 'plans', 'plan.md'), 'utf8');
  const mod = await import(moduleURL);
  const tasks = mod.parsePlanTasks(amended);
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].task, 1);
  assert.equal(tasks[0].verify, 'npm run verify');
});
