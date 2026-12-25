// Tests for scripts/metric-gate.mjs: multi-pillar regression gate (Phase A1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const repoRoot = path.resolve(import.meta.dirname, '../..');
const scriptPath = path.join(repoRoot, 'scripts/metric-gate.mjs');
const gate = await import(pathToFileURL(scriptPath).href);

const mkTmp = (t, prefix = 'sdlc-metric-') => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};

const runCli = (args) => spawnSync(process.execPath, [scriptPath, ...args], { encoding: 'utf8' });

const sampleRules = {
  cold_recall_p95_ms: { direction: 'lower_is_better', max_regression_pct: 5.0, hard_max: 250.0 },
  auroc_pooled: { direction: 'higher_is_better', max_regression_abs: 0.002, hard_min: 0.65 },
  redteam_pass_count: { direction: 'exact_or_higher', hard_min: 60 },
  schema_version: { direction: 'exact' },
};

const sampleCurrent = {
  cold_recall_p95_ms: 210.0,
  auroc_pooled: 0.6685,
  redteam_pass_count: 60,
  schema_version: 2,
};

test('freezeBaseline + evaluateMetrics PASS within tolerances (flat & wrapped current)', () => {
  const baseline = gate.freezeBaseline(sampleCurrent, sampleRules, {
    commit: 'fa397f8',
    now: new Date('2026-12-25T00:00:00.000Z'),
  });
  assert.equal(baseline.schema, 'sdlc-lean/metric-baseline@1');
  assert.equal(baseline.commit, 'fa397f8');
  assert.equal(baseline.sha256, gate.computeMetricsHash(baseline.metrics));

  const flatPass = gate.evaluateMetrics(baseline, {
    cold_recall_p95_ms: 220.0, // +4.76% <= 5%
    auroc_pooled: 0.667, // -0.0015 <= 0.002
    redteam_pass_count: 62,
    schema_version: 2,
  });
  assert.equal(flatPass.ok, true);
  assert.equal(flatPass.failures.length, 0);

  const wrappedPass = gate.evaluateMetrics(baseline, { metrics: sampleCurrent });
  assert.equal(wrappedPass.ok, true);
});

test('evaluateMetrics fails on abs/pct regression, hard_min/hard_max, exact, missing, and NaN/null', () => {
  const baseline = gate.freezeBaseline(sampleCurrent, sampleRules);

  const pctFail = gate.evaluateMetrics(baseline, { ...sampleCurrent, cold_recall_p95_ms: 221.0 });
  assert.equal(pctFail.ok, false);
  assert.equal(pctFail.failures[0].reason, 'max-regression-pct');

  const absFail = gate.evaluateMetrics(baseline, { ...sampleCurrent, auroc_pooled: 0.665 });
  assert.equal(absFail.ok, false);
  assert.equal(absFail.failures[0].reason, 'max-regression-abs');

  const hardMinFail = gate.evaluateMetrics(baseline, { ...sampleCurrent, auroc_pooled: 0.64 });
  assert.equal(hardMinFail.ok, false);
  assert.equal(hardMinFail.failures[0].reason, 'hard-min-breach');

  const hardMaxFail = gate.evaluateMetrics(baseline, { ...sampleCurrent, cold_recall_p95_ms: 251.0 });
  assert.equal(hardMaxFail.ok, false);
  assert.equal(hardMaxFail.failures[0].reason, 'hard-max-breach');

  const exactFail = gate.evaluateMetrics(baseline, { ...sampleCurrent, schema_version: 3 });
  assert.equal(exactFail.ok, false);
  assert.equal(exactFail.failures[0].reason, 'exact-mismatch');

  const missingFail = gate.evaluateMetrics(baseline, { cold_recall_p95_ms: 200.0, auroc_pooled: 0.67, schema_version: 2 });
  assert.equal(missingFail.ok, false);
  assert.equal(missingFail.failures[0].reason, 'missing-or-invalid');

  for (const badVal of [Number.NaN, Number.POSITIVE_INFINITY, null, '210']) {
    const r = gate.evaluateMetrics(baseline, { ...sampleCurrent, cold_recall_p95_ms: badVal });
    assert.equal(r.ok, false);
    assert.equal(r.failures[0].reason, 'missing-or-invalid');
  }
});

test('evaluateMetrics rejects tampered baseline sha256 and unknown direction', () => {
  const baseline = gate.freezeBaseline(sampleCurrent, sampleRules);
  const tampered = structuredClone(baseline);
  tampered.metrics.redteam_pass_count.value = 1;
  assert.throws(() => gate.evaluateMetrics(tampered, sampleCurrent), (err) => err.code === 'baseline-hash-mismatch');

  const badDir = {
    schema: 'sdlc-lean/metric-baseline@1',
    metrics: { m: { value: 1, direction: 'sideways' } },
  };
  assert.throws(() => gate.evaluateMetrics(badDir, { m: 1 }), (err) => err.code === 'invalid-direction');
});

test('CLI freeze/check round-trip, --force check, --json output, tamper exit 2, and symlink/traversal exit 2', (t) => {
  const tmp = mkTmp(t);
  const outside = mkTmp(t, 'sdlc-metric-out-');
  fs.writeFileSync(path.join(tmp, 'current.json'), JSON.stringify(sampleCurrent));
  fs.writeFileSync(path.join(tmp, 'rules.json'), JSON.stringify(sampleRules));

  // freeze creates baseline
  const f1 = runCli(['freeze', '--root', tmp, '--current', 'current.json', '--rules', 'rules.json', '--out', 'frozen.json', '--commit', 'abc1234']);
  assert.equal(f1.status, 0, f1.stderr);

  // refuse overwrite without --force
  const f2 = runCli(['freeze', '--root', tmp, '--current', 'current.json', '--rules', 'rules.json', '--out', 'frozen.json']);
  assert.equal(f2.status, 2);

  // allow overwrite with --force
  const f3 = runCli(['freeze', '--root', tmp, '--current', 'current.json', '--rules', 'rules.json', '--out', 'frozen.json', '--force']);
  assert.equal(f3.status, 0, f3.stderr);

  // check PASS markdown & JSON
  const cPass = runCli(['check', '--root', tmp, '--baseline', 'frozen.json', '--current', 'current.json']);
  assert.equal(cPass.status, 0, cPass.stderr);
  assert.match(cPass.stdout, /metric-gate: PASS/);

  const cJson = runCli(['check', '--root', tmp, '--baseline', 'frozen.json', '--current', 'current.json', '--json']);
  assert.equal(cJson.status, 0, cJson.stderr);
  const parsed = JSON.parse(cJson.stdout);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.schema, 'sdlc-lean/metric-baseline@1');
  assert.equal(parsed.results.length, 4);

  // check FAIL exit 1
  fs.writeFileSync(path.join(tmp, 'regressed.json'), JSON.stringify({ ...sampleCurrent, redteam_pass_count: 59 }));
  const cFail = runCli(['check', '--root', tmp, '--baseline', 'frozen.json', '--current', 'regressed.json', '--json']);
  assert.equal(cFail.status, 1);
  assert.equal(JSON.parse(cFail.stdout).ok, false);

  // tampered baseline hash -> exit 2
  const tampered = JSON.parse(fs.readFileSync(path.join(tmp, 'frozen.json'), 'utf8'));
  tampered.metrics.redteam_pass_count.value = 10;
  fs.writeFileSync(path.join(tmp, 'tampered.json'), JSON.stringify(tampered));
  const cTamper = runCli(['check', '--root', tmp, '--baseline', 'tampered.json', '--current', 'current.json']);
  assert.equal(cTamper.status, 2);

  // path traversal and absolute paths -> exit 2
  assert.equal(runCli(['check', '--root', tmp, '--baseline', '../outside.json', '--current', 'current.json']).status, 2);
  assert.equal(runCli(['check', '--root', tmp, '--baseline', path.join(tmp, 'frozen.json'), '--current', 'current.json']).status, 2);

  // symlink escape -> exit 2
  const extFile = path.join(outside, 'ext.json');
  fs.writeFileSync(extFile, JSON.stringify(sampleCurrent));
  fs.symlinkSync(extFile, path.join(tmp, 'link.json'));
  assert.equal(runCli(['check', '--root', tmp, '--baseline', 'frozen.json', '--current', 'link.json']).status, 2);
  assert.equal(runCli(['freeze', '--root', tmp, '--current', 'current.json', '--rules', 'rules.json', '--out', 'link.json', '--force']).status, 2);
});

test('metric-gate CLI defaults --root to process.cwd() when omitted', (t) => {
  const tmp = mkTmp(t);
  fs.writeFileSync(path.join(tmp, 'current.json'), JSON.stringify(sampleCurrent));
  fs.writeFileSync(path.join(tmp, 'rules.json'), JSON.stringify(sampleRules));
  const f = spawnSync(process.execPath, [scriptPath, 'freeze', '--current', 'current.json', '--rules', 'rules.json', '--out', 'cwd-frozen.json'], { cwd: tmp, encoding: 'utf8' });
  assert.equal(f.status, 0, f.stderr);
  const c = spawnSync(process.execPath, [scriptPath, 'check', '--baseline', 'cwd-frozen.json', '--current', 'current.json'], { cwd: tmp, encoding: 'utf8' });
  assert.equal(c.status, 0, c.stderr);
  assert.match(c.stdout, /metric-gate: PASS/);
});
