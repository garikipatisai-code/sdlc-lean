// Structural guardrail for the Large-File Max-Steps Stall fixes.
// Reads agent markdown only — no model calls, no plugin.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const implementer = read('.opencode/agents/implementer.md');
const testWriter = read('.opencode/agents/test-writer.md');
const debuggerDoc = read('.opencode/agents/debugger.md');
const verifierDoc = read('.opencode/agents/verifier.md');
const explorer = read('.opencode/agents/explorer.md');
const orchestrator = read('.opencode/agents/orchestrator.md');

const stepsOf = (src) => {
  const m = src.match(/^steps:\s*(\d+)/m);
  assert.ok(m, 'steps: frontmatter present');
  return Number(m[1]);
};

test('agent steps budgets: implementer>=30, others>=18, exact 32/20/20/18', () => {
  const imp = stepsOf(implementer);
  const tw = stepsOf(testWriter);
  const dbg = stepsOf(debuggerDoc);
  const exp = stepsOf(explorer);

  assert.ok(imp >= 30, `implementer steps ${imp} >= 30`);
  assert.ok(tw >= 18, `test-writer steps ${tw} >= 18`);
  assert.ok(dbg >= 18, `debugger steps ${dbg} >= 18`);
  assert.ok(exp >= 18, `explorer steps ${exp} >= 18`);

  assert.equal(imp, 32, 'implementer steps exact 32');
  assert.equal(tw, 20, 'test-writer steps exact 20');
  assert.equal(dbg, 20, 'debugger steps exact 20');
  assert.equal(exp, 18, 'explorer steps exact 18');
  assert.equal(stepsOf(verifierDoc), 20, 'verifier steps exact 20');
});

test('implementer.md: bounded-read guard present', () => {
  assert.match(implementer, /bounded|offset.*limit|max 2-3 reads/i, 'bounded-read guard');
  assert.match(implementer, /40%/, '40% budget marker');
  assert.match(implementer, /requires_clarification/, 'requires_clarification marker');
});

test('orchestrator.md: large-file slice rule and zero-edit recovery rule', () => {
  assert.match(orchestrator, /1 target file|1-file/, '1-file slice rule');
  assert.match(orchestrator, /verbatim.*anchor|anchor.*verbatim/i, 'verbatim anchor rule');
  assert.match(orchestrator, /> 400|400 LOC/, '400 LOC threshold');

  assert.match(orchestrator, /Zero-Edit|zero-edit/i, 'zero-edit marker');
  const hasRecovery = /NEVER re-dispatch same broad brief/i.test(orchestrator) || /0 edits/.test(orchestrator);
  assert.ok(hasRecovery, 'zero-edit recovery rule');
});