// Tests for scripts/session-retro.mjs (Phase H4, zero deps, Node 20/22/24).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const repoRoot = path.resolve(import.meta.dirname, '../..');
const scriptPath = path.join(repoRoot, 'scripts', 'session-retro.mjs');
const retro = await import(pathToFileURL(scriptPath).href);

const mkTmp = (t, prefix = 'sdlc-retro-') => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};

test('analyzeSessions computes cost, cache hit, stalls, cutoffs, brief quality, hygiene, and adoption', () => {
  const sessions = [
    {
      id: 'ses_root1',
      parent_id: null,
      agent: 'orchestrator',
      directory: '/work/proj',
      title: 'WS 16.2 test',
      cost: 1.0,
      tokens_input: 1000,
      tokens_cache_read: 9000,
      time_updated: 1798380000000,
    },
    {
      id: 'ses_tmp',
      parent_id: null,
      agent: 'orchestrator',
      directory: '/tmp/scratch',
      title: 'skip me',
      cost: 0.5,
      tokens_input: 100,
      tokens_cache_read: 0,
      time_updated: 1798380001000,
    },
    {
      id: 'ses_impl1',
      parent_id: 'ses_root1',
      agent: 'implementer',
      directory: '/work/proj',
      cost: 0.0,
      idle_outcome: 'succeeded',
    },
    {
      id: 'ses_impl2',
      parent_id: 'ses_root1',
      agent: 'implementer',
      directory: '/work/proj',
      cost: 0.0,
      idle_outcome: 'interrupted',
    },
    {
      id: 'ses_rev1',
      parent_id: 'ses_root1',
      agent: 'code-reviewer',
      directory: '/work/proj',
      cost: 0.25,
      idle_outcome: 'succeeded',
    },
  ];

  const impl1Msgs = [
    { seq: 1, type: 'user' },
    ...Array.from({ length: 32 }, (_, i) => ({ seq: i + 2, type: 'assistant', finish: i === 31 ? 'stop' : 'tool-calls' })),
  ];
  const impl2Msgs = [
    { seq: 1, type: 'user' },
    { seq: 2, type: 'assistant', finish: 'error', error: { type: 'aborted', message: 'Step interrupted' } },
    { seq: 3, type: 'assistant', finish: 'stop' },
  ];

  const messagesBySession = {
    ses_impl1: impl1Msgs,
    ses_impl2: impl2Msgs,
    ses_rev1: [{ seq: 1, type: 'user' }, { seq: 2, type: 'assistant', finish: 'stop' }],
  };

  const partsBySession = {
    ses_root1: [
      { type: 'tool', data: JSON.stringify({ name: 'read', state: { status: 'completed', input: { path: 'a.py' } } }) },
      { type: 'tool', data: JSON.stringify({ name: 'grep', state: { status: 'completed', input: { pattern: 'x' } } }) },
      {
        type: 'tool',
        data: JSON.stringify({
          name: 'subagent',
          state: {
            status: 'completed',
            input: {
              agent: 'implementer',
              prompt: 'Edit src/a.py:10-20\n```py\nx = 1\n```\nDo not touch tests.',
            },
          },
        }),
      },
      {
        type: 'tool',
        data: JSON.stringify({
          name: 'task',
          state: {
            status: 'completed',
            input: {
              agent: 'code-reviewer',
              prompt: 'Review the diff.',
            },
          },
        }),
      },
      { type: 'tool', data: JSON.stringify({ name: 'shell', state: { status: 'completed', input: { command: 'node scripts/spec-check.mjs status' } } }) },
      { type: 'tool', data: JSON.stringify({ name: 'skill', state: { status: 'completed', input: { name: 'autonomous-loop' } } }) },
    ],
    ses_impl1: [
      { type: 'tool', data: JSON.stringify({ name: 'shell', state: { status: 'completed', input: { command: 'sed -n 1,20p src/a.py' } } }) },
      { type: 'tool', data: JSON.stringify({ name: 'shell', state: { status: 'completed', input: { command: "cat > src/a.py <<'PY'\nx=2\nPY" } } }) },
      { type: 'tool', data: JSON.stringify({ name: 'shell', state: { status: 'completed', input: { command: 'ruff check src/a.py && pyright src/a.py' } } }) },
      { type: 'tool', data: JSON.stringify({ name: 'shell', state: { status: 'completed', input: { command: 'node scripts/code-outline.mjs outline src/a.py' } } }) },
      { type: 'tool', data: JSON.stringify({ name: 'shell', state: { status: 'completed', input: { command: 'ast-grep -p x src/' } } }) },
      { type: 'tool', data: JSON.stringify({ name: 'shell', state: { status: 'completed', input: { command: 'node scripts/metric-gate.mjs check' } } }) },
      { type: 'tool', data: JSON.stringify({ name: 'shell', state: { status: 'completed', input: { command: 'node scripts/experiment-ledger.mjs summary' } } }) },
    ],
    ses_impl2: [
      { type: 'tool', data: JSON.stringify({ name: 'read', state: { status: 'error', error: { type: 'permission.rejected', message: 'Permission denied: external_directory' } } }) },
      { type: 'tool', data: JSON.stringify({ name: 'edit', state: { status: 'error', error: { type: 'tool.execution', message: 'oldString not found' } } }) },
    ],
  };

  const report = retro.analyzeSessions(sessions, messagesBySession, partsBySession);
  assert.equal(report.roots.length, 1);
  const r = report.roots[0];
  assert.equal(r.id, 'ses_root1');
  assert.deepEqual(r.cost, { root: 1, critics: 0.25, total: 1.25 });
  assert.equal(r.cache_hit_pct, 90);
  assert.equal(r.children.total, 3);
  assert.deepEqual(r.children.by_agent, { implementer: 2, 'code-reviewer': 1 });
  assert.equal(r.children.interrupted_stalls, 1);
  assert.equal(r.children.last_step_cutoffs, 1);
  assert.equal(r.children.avg_implementer_turns, 17);
  assert.equal(r.children.max_implementer_turns, 32);
  assert.equal(r.briefs.count, 2);
  assert.equal(r.briefs.snippet_pct, 50);
  assert.equal(r.briefs.neg_constraint_pct, 50);
  assert.deepEqual(r.hygiene, {
    shell_file_reads: 1,
    shell_repo_writes: 1,
    edit_errors: 1,
    external_dir_denials: 1,
    root_recon_calls: 2,
  });
  assert.deepEqual(r.adoption, {
    spec_check: 1,
    metric_gate: 1,
    experiment_ledger: 1,
    code_outline: 1,
    ast_grep: 1,
    ruff: 1,
    pyright: 1,
    skill: 1,
  });

  const withTmp = retro.analyzeSessions(sessions, messagesBySession, partsBySession, { includeTmp: true });
  assert.equal(withTmp.roots.length, 2);
});

test('CLI flags: --help exits 0, missing --db exits 2, symlinked --db exits 2', (t) => {
  const help = spawnSync(process.execPath, [scriptPath, '--help'], { encoding: 'utf8' });
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Usage:/);

  const tmp = mkTmp(t);
  const missing = spawnSync(process.execPath, [scriptPath, '--db', path.join(tmp, 'nope.db')], { encoding: 'utf8' });
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /not found/i);

  const realDb = path.join(tmp, 'real.db');
  const linkDb = path.join(tmp, 'link.db');
  fs.writeFileSync(realDb, '');
  fs.symlinkSync(realDb, linkDb);
  const sym = spawnSync(process.execPath, [scriptPath, '--db', linkDb], { encoding: 'utf8' });
  assert.equal(sym.status, 2);
  assert.match(sym.stderr, /symlink/i);
});
