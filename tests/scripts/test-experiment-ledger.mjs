// Tests for scripts/experiment-ledger.mjs: cross-session dead-end memory (Phase A2).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const repoRoot = path.resolve(import.meta.dirname, '../..');
const scriptPath = path.join(repoRoot, 'scripts/experiment-ledger.mjs');
const ledger = await import(pathToFileURL(scriptPath).href);

const mkTmp = (t, prefix = 'sdlc-exp-') => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};

const runCli = (args) => spawnSync(process.execPath, [scriptPath, ...args], { encoding: 'utf8' });

test('appendExperiment + readExperiments round-trip, auto IDs, and modes', (t) => {
  const tmp = mkTmp(t);
  const r1 = ledger.appendExperiment(tmp, {
    hypothesis: 'Vectorize inverted postings',
    verdict: 'kept',
    why: '32% speedup',
    commit: 'fa397f8',
    metrics: { z_ms: 9, cold_recall_p95_ms: 142.3, auroc: 0.669, extra: 1 },
    now: new Date('2026-12-25T04:00:00.000Z'),
  });
  const r2 = ledger.appendExperiment(tmp, {
    hypothesis: 'Use Bloom filter pre-pass',
    verdict: 'dead_end',
    why: 'False positive rate exceeded budget',
  });
  assert.equal(r1.schema, 'sdlc-lean/experiment@1');
  assert.equal(r1.id, 'exp-001');
  assert.equal(r1.dead_end, false);
  assert.equal(r2.id, 'exp-002');
  assert.equal(r2.dead_end, true);

  const read = ledger.readExperiments(tmp);
  assert.equal(read.entries.length, 2);
  assert.equal(read.skippedMalformed, 0);
  assert.equal(read.skippedSecrets, 0);
});

test('appendExperiment rejects invalid verdicts, secrets, oversize lines (>2048B)', (t) => {
  const tmp = mkTmp(t);
  assert.throws(() => ledger.appendExperiment(tmp, { hypothesis: 'bad', verdict: 'maybe' }), /verdict/i);
  assert.throws(
    () => ledger.appendExperiment(tmp, { hypothesis: 'try bearer abcdefghijklmnop', verdict: 'dead_end', why: 'x' }),
    /secret/i,
  );
  assert.throws(
    () => ledger.appendExperiment(tmp, { hypothesis: 'api_key=12345', verdict: 'dead_end', why: 'x' }),
    /secret/i,
  );
  assert.throws(
    () => ledger.appendExperiment(tmp, { hypothesis: 'x'.repeat(2100), verdict: 'inconclusive', why: 'too big' }),
    /2048/,
  );
});

test('symlink refusal on both .sdlc directory and experiments.jsonl', (t) => {
  const tmpDirLink = mkTmp(t, 'sdlc-exp-dlink-');
  const outside = mkTmp(t, 'sdlc-exp-outside-');
  fs.symlinkSync(outside, path.join(tmpDirLink, '.sdlc'));
  assert.throws(() => ledger.appendExperiment(tmpDirLink, { hypothesis: 'escape', verdict: 'kept' }), /symlink/i);
  assert.deepEqual(ledger.readExperiments(tmpDirLink), { entries: [], skippedMalformed: 0, skippedSecrets: 0 });
  assert.equal(ledger.summarizeForContext(tmpDirLink), '');

  const tmpFileLink = mkTmp(t, 'sdlc-exp-flink-');
  fs.mkdirSync(path.join(tmpFileLink, '.sdlc'), { mode: 0o700 });
  const extFile = path.join(outside, 'experiments.jsonl');
  fs.writeFileSync(
    extFile,
    JSON.stringify({ schema: 'sdlc-lean/experiment@1', id: 'exp-001', hypothesis: 'LEAK', verdict: 'dead_end', why: 'bad', dead_end: true }) + '\n',
  );
  fs.symlinkSync(extFile, path.join(tmpFileLink, '.sdlc', 'experiments.jsonl'));
  assert.throws(() => ledger.appendExperiment(tmpFileLink, { hypothesis: 'escape', verdict: 'kept' }), /symlink/i);
  assert.deepEqual(ledger.readExperiments(tmpFileLink), { entries: [], skippedMalformed: 0, skippedSecrets: 0 });
  assert.equal(ledger.summarizeForContext(tmpFileLink), '');
});

test('readExperiments skips malformed and secret lines; summarizeForContext formats and caps', (t) => {
  const tmp = mkTmp(t);
  assert.equal(ledger.summarizeForContext(tmp), '');

  fs.mkdirSync(path.join(tmp, '.sdlc'), { mode: 0o700 });
  const file = path.join(tmp, '.sdlc', 'experiments.jsonl');
  const lines = [
    '{not json',
    JSON.stringify({ schema: 'sdlc-lean/experiment@1', id: 'exp-bad', hypothesis: 'token=supersecret', verdict: 'dead_end', why: 'leak' }),
    JSON.stringify({ schema: 'sdlc-lean/experiment@1', id: 'exp-001', hypothesis: 'Sorted index', verdict: 'kept', why: 'ok', metrics: { d: 4, b: 2, a: 1, c: 3 } }),
  ];
  for (let i = 0; i < 10; i += 1) {
    lines.push(JSON.stringify({
      schema: 'sdlc-lean/experiment@1',
      id: `exp-d${i}`,
      hypothesis: `Dead-end ${i}\nwith\tcontrol chars ${'y'.repeat(100)}`,
      verdict: i % 2 === 0 ? 'dead_end' : 'reverted',
      why: `failed check ${i}`,
      dead_end: i % 2 === 0,
    }));
  }
  fs.writeFileSync(file, lines.join('\n') + '\n');

  const read = ledger.readExperiments(tmp);
  assert.equal(read.skippedMalformed, 1);
  assert.equal(read.skippedSecrets, 1);
  assert.equal(read.entries.length, 11);

  const summary = ledger.summarizeForContext(tmp, { maxChars: 1200 });
  assert.ok(summary.startsWith('## Experiment ledger (.sdlc/experiments.jsonl)'));
  assert.ok(summary.includes('a=1, b=2, c=3'), 'kept entry must show top 3 sorted metric keys');
  assert.ok(!summary.includes('d=4'));
  assert.ok(!summary.includes('supersecret'));
  assert.ok(!/[\x00-\x08\x0B-\x1F\x7F]/.test(summary), 'control chars must be stripped');
  assert.ok(summary.length <= 1200, `summary must be <= 1200 chars, got ${summary.length}`);

  const tiny = ledger.summarizeForContext(tmp, { maxChars: 120 });
  assert.ok(tiny.length <= 120 && tiny.endsWith('\n…'));
});

test('CLI log, summary, and list --dead-ends work end-to-end', (t) => {
  const tmp = mkTmp(t);
  const log1 = runCli(['log', '--root', tmp, '--hypothesis', 'Baseline pass', '--verdict', 'kept', '--why', 'green', '--metrics', '{"auroc":0.71}']);
  assert.equal(log1.status, 0, log1.stderr);
  const log2 = runCli(['log', '--root', tmp, '--hypothesis', 'Prune layer 3', '--verdict', 'dead_end', '--why', 'auroc dropped']);
  assert.equal(log2.status, 0, log2.stderr);

  const summary = runCli(['summary', '--root', tmp, '--max-chars', '800']);
  assert.equal(summary.status, 0, summary.stderr);
  assert.match(summary.stdout, /auroc=0\.71/);
  assert.match(summary.stdout, /\[dead_end\] Prune layer 3/);

  const listAll = runCli(['list', '--root', tmp, '--json']);
  assert.equal(listAll.status, 0, listAll.stderr);
  assert.equal(JSON.parse(listAll.stdout).entries.length, 2);

  const listDead = runCli(['list', '--root', tmp, '--dead-ends', '--json']);
  assert.equal(listDead.status, 0, listDead.stderr);
  const dead = JSON.parse(listDead.stdout).entries;
  assert.equal(dead.length, 1);
  assert.equal(dead[0].hypothesis, 'Prune layer 3');
});
