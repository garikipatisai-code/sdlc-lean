// Structural gate for OpenCode 2.7.0 worker/skill guidance. No model calls, no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const skill = (name) => read(`.opencode/skills/${name}/SKILL.md`);
const prose = (text) => text.replace(/\s+/g, ' ').trim();
const lineCount = (text) => text.split('\n').length - (text.endsWith('\n') ? 1 : 0);

test('researcher + verifier carry 2.7.0 Code Mode fetch and background/persistent guidance', () => {
  const researcher = read('.opencode/agents/researcher.md');
  assert.match(researcher, /Code Mode `fetch\(\)` inside `execute`/, 'researcher must name Code Mode fetch');
  const verifier = read('.opencode/agents/verifier.md');
  assert.match(verifier, /background: true/, 'verifier must name background: true');
  assert.match(verifier, /persistent: true/, 'verifier must name persistent: true');
  assert.match(prose(verifier), /waits for non-persistent background work before reporting/i);
});

test('background/persistent/compaction guidance lands in dispatching-parallel-agents, autonomous-loop, webapp-testing', () => {
  for (const name of ['dispatching-parallel-agents', 'autonomous-loop', 'webapp-testing']) {
    const text = skill(name);
    assert.match(text, /persistent: true/, `${name}: missing persistent guidance`);
    assert.match(text, /background: true/, `${name}: missing background guidance`);
  }
  assert.match(prose(skill('dispatching-parallel-agents')), /children wait for their non-persistent background work before reporting/i);
  assert.match(prose(skill('dispatching-parallel-agents')), /compaction checkpoints retain active subagents and running background jobs/i);
  assert.match(prose(skill('autonomous-loop')), /compaction retains active subagents and running background jobs/i);
});

test('using-git-worktrees records 2.7.0 worktree/session permission checks within cap', () => {
  const wt = skill('using-git-worktrees');
  assert.match(wt, /worktree_create.*requires `edit`/i);
  assert.match(wt, /session\.create.*external_directory/i);
  assert.ok(lineCount(wt) <= 30, `using-git-worktrees is ${lineCount(wt)} lines (cap 30)`);
});

test('capped skills stay within their line budgets', () => {
  assert.ok(lineCount(skill('autonomous-loop')) <= 160, 'autonomous-loop <= 160 lines');
  assert.ok(lineCount(skill('deep-research')) <= 105, 'deep-research <= 105 lines');
});
