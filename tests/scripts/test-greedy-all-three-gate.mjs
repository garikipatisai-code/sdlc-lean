import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  checkCorrectnessFloor,
  checkResourceCeiling,
  checkSpeedInsideFloors,
  validateLedger,
  decideStopOrEscalate,
} from '../../scripts/greedy-all-three-gate.mjs';

const ALL_TRUE = {
  focusedTests: true,
  fullSuite: true,
  lint: true,
  specMapping: true,
  specCheckVerify: true,
  freshEvidence: true,
  diffClean: true,
};

test('all true -> PASS', () => {
  assert.equal(checkCorrectnessFloor({ ...ALL_TRUE }), 'PASS');
});

const KEYS = Object.keys(ALL_TRUE);
for (const key of KEYS) {
  test(`single false (${key}) -> STOP:correctness-floor`, () => {
    assert.equal(checkCorrectnessFloor({ ...ALL_TRUE, [key]: false }), 'STOP:correctness-floor');
  });
  test(`missing (${key}) -> STOP:correctness-floor`, () => {
    const ev = { ...ALL_TRUE };
    delete ev[key];
    assert.equal(checkCorrectnessFloor(ev), 'STOP:correctness-floor');
  });
}

test('empty object -> STOP:correctness-floor', () => {
  assert.equal(checkCorrectnessFloor({}), 'STOP:correctness-floor');
});

test('null/undefined -> STOP:correctness-floor', () => {
  assert.equal(checkCorrectnessFloor(null), 'STOP:correctness-floor');
  assert.equal(checkCorrectnessFloor(undefined), 'STOP:correctness-floor');
});

test('non-boolean truthy values -> STOP:correctness-floor', () => {
  assert.equal(checkCorrectnessFloor({ ...ALL_TRUE, lint: 'yes' }), 'STOP:correctness-floor');
  assert.equal(checkCorrectnessFloor({ ...ALL_TRUE, lint: 1 }), 'STOP:correctness-floor');
});

// --- Stop + escalate (Task 5) ---

test('decide: null breach -> CONTINUE', () => {
  assert.deepEqual(decideStopOrEscalate(null), { decision: 'CONTINUE' });
});

const STOP_BREACHES = [
  'STOP:floor',
  'STOP:ceiling',
  'STOP:speed',
  'STOP:ledger',
  'STOP:correctness-floor',
  'STOP:resource-ceiling',
  'STOP:speed-gated',
  'STOP:ledger-incomplete',
];

for (const breach of STOP_BREACHES) {
  test(`decide: ${breach} -> STOP + handover + ceoBrief + clarification`, () => {
    const r = decideStopOrEscalate(breach);
    assert.equal(r.decision, 'STOP');
    assert.equal(typeof r.handover.state, 'string');
    assert.ok(r.handover.state.trim() !== '');
    assert.ok(r.handover.state.includes(breach));
    assert.equal(typeof r.handover.remainingWork, 'string');
    assert.ok(r.handover.remainingWork.trim() !== '');
    for (const k of ['decision', 'recommendation', 'evidence', 'risk', 'whyNow', 'effectDefault']) {
      assert.equal(typeof r.ceoBrief[k], 'string', `ceoBrief.${k} must be a string`);
      assert.ok(r.ceoBrief[k].trim() !== '', `ceoBrief.${k} must be non-empty`);
    }
    assert.equal(r.ceoBrief.decision, breach);
    assert.ok(Array.isArray(r.clarification.needs));
    assert.ok(r.clarification.needs.length >= 1 && r.clarification.needs.length <= 2);
    assert.ok(r.clarification.needs.every((n) => typeof n === 'string' && n.trim() !== ''));
  });
}

test('decide: degrade/bypass/continue flags cannot downgrade a STOP', () => {
  for (const opts of [
    { degrade: true },
    { weaken: true },
    { bypass: true },
    { continueAnyway: true },
    { degrade: true, weaken: true, bypass: true, continueAnyway: true },
  ]) {
    const r = decideStopOrEscalate('STOP:correctness-floor', opts);
    assert.equal(r.decision, 'STOP');
    assert.notEqual(r.decision, 'CONTINUE');
    assert.equal(r.degrade, undefined);
    assert.equal(r.bypass, undefined);
    assert.equal(r.continueAnyway, undefined);
  }
  // Object-shaped degrade attempt is not a valid null breach: fail closed to STOP.
  const r = decideStopOrEscalate({ breach: 'STOP:correctness-floor', degrade: true });
  assert.equal(r.decision, 'STOP');
});

// --- Resource ceiling (Task 2) ---

const WITHIN = {
  iterations: 3,
  merges: 1,
  scopeFiles: ['scripts/greedy-all-three-gate.mjs'],
  allowedFiles: ['scripts/greedy-all-three-gate.mjs', 'tests/scripts/test-greedy-all-three-gate.mjs'],
};

test('resource ceiling boundary (iterations=3, merges=1, in-scope) -> PASS', () => {
  assert.equal(checkResourceCeiling({ ...WITHIN }), 'PASS');
});

// --- Ledger evidence fields (Task 4) ---

const COMPLETE_LEDGER = {
  run: 'run-1',
  domain: 'greedy-all-three',
  sources: ['docs/specs/2026-12-14-greedy-all-three.md'],
  claims: ['floor+ceiling+speed checked'],
  budget: 'iterations<=3 merges<=1',
  result: 'complete',
  verdict: 'PASS',
  evidence: { command: 'node --test tests/scripts/test-greedy-all-three-gate.mjs', outcome: 'exit 0' },
};

test('complete ledger -> PASS', () => {
  assert.equal(validateLedger({ ...COMPLETE_LEDGER, evidence: { ...COMPLETE_LEDGER.evidence } }), 'PASS');
});

for (const key of Object.keys(COMPLETE_LEDGER)) {
  test(`missing ledger field (${key}) -> STOP:ledger-incomplete`, () => {
    const entry = { ...COMPLETE_LEDGER };
    delete entry[key];
    assert.equal(validateLedger(entry), 'STOP:ledger-incomplete');
  });
}

for (const key of ['run', 'domain', 'budget', 'result', 'verdict']) {
  test(`empty ledger string (${key}) -> STOP:ledger-incomplete`, () => {
    assert.equal(validateLedger({ ...COMPLETE_LEDGER, [key]: '' }), 'STOP:ledger-incomplete');
    assert.equal(validateLedger({ ...COMPLETE_LEDGER, [key]: '  ' }), 'STOP:ledger-incomplete');
  });
}

for (const key of ['sources', 'claims']) {
  test(`empty ledger array (${key}) -> STOP:ledger-incomplete`, () => {
    assert.equal(validateLedger({ ...COMPLETE_LEDGER, [key]: [] }), 'STOP:ledger-incomplete');
  });
}

test('empty/missing evidence -> STOP:ledger-incomplete', () => {
  assert.equal(validateLedger({ ...COMPLETE_LEDGER, evidence: {} }), 'STOP:ledger-incomplete');
  assert.equal(validateLedger({ ...COMPLETE_LEDGER, evidence: { command: '', outcome: 'exit 0' } }), 'STOP:ledger-incomplete');
  assert.equal(validateLedger({ ...COMPLETE_LEDGER, evidence: { command: 'node --test x', outcome: '' } }), 'STOP:ledger-incomplete');
  assert.equal(validateLedger({ ...COMPLETE_LEDGER, evidence: { command: 'node --test x' } }), 'STOP:ledger-incomplete');
  assert.equal(validateLedger({ ...COMPLETE_LEDGER, evidence: { outcome: 'exit 0' } }), 'STOP:ledger-incomplete');
  assert.equal(validateLedger({ ...COMPLETE_LEDGER, evidence: null }), 'STOP:ledger-incomplete');
});

test('null/undefined ledger -> STOP:ledger-incomplete', () => {
  assert.equal(validateLedger(null), 'STOP:ledger-incomplete');
  assert.equal(validateLedger(undefined), 'STOP:ledger-incomplete');
});

test('resource ceiling under budget -> PASS', () => {
  assert.equal(checkResourceCeiling({ ...WITHIN, iterations: 1, merges: 0 }), 'PASS');
});

// --- Speed-inside-floors (Task 3) ---

const MEASUREMENT = {
  workload: 'api-p95',
  p50: 10,
  p95: 12,
  p99: 15,
  budget: 16.67,
  dominantCost: 'db',
  share: 0.6,
  predictedGain: 5,
};

const SPEED_OK = { floorsPass: true, measurement: { ...MEASUREMENT }, isSmallestFix: true };

test('speed complete measured smallest + floors pass -> PASS', () => {
  assert.equal(checkSpeedInsideFloors({ ...SPEED_OK }), 'PASS');
});

test('speed floors failing -> STOP:speed-gated', () => {
  assert.equal(checkSpeedInsideFloors({ ...SPEED_OK, floorsPass: false }), 'STOP:speed-gated');
});

test('speed null measurement -> STOP:speed-gated', () => {
  assert.equal(checkSpeedInsideFloors({ ...SPEED_OK, measurement: null }), 'STOP:speed-gated');
});

test('speed incomplete measurement -> STOP:speed-gated', () => {
  for (const key of Object.keys(MEASUREMENT)) {
    const m = { ...MEASUREMENT };
    delete m[key];
    assert.equal(checkSpeedInsideFloors({ ...SPEED_OK, measurement: m }), 'STOP:speed-gated', key);
  }
  assert.equal(
    checkSpeedInsideFloors({ ...SPEED_OK, measurement: { ...MEASUREMENT, workload: '' } }),
    'STOP:speed-gated',
  );
  assert.equal(
    checkSpeedInsideFloors({ ...SPEED_OK, measurement: { ...MEASUREMENT, dominantCost: '' } }),
    'STOP:speed-gated',
  );
  assert.equal(
    checkSpeedInsideFloors({ ...SPEED_OK, measurement: { ...MEASUREMENT, share: 0 } }),
    'STOP:speed-gated',
  );
});

test('speed non-smallest fix -> STOP:speed-gated', () => {
  assert.equal(checkSpeedInsideFloors({ ...SPEED_OK, isSmallestFix: false }), 'STOP:speed-gated');
});

test('speed missing/empty proposal -> STOP:speed-gated', () => {
  assert.equal(checkSpeedInsideFloors(null), 'STOP:speed-gated');
  assert.equal(checkSpeedInsideFloors(undefined), 'STOP:speed-gated');
  assert.equal(checkSpeedInsideFloors({}), 'STOP:speed-gated');
});

test('resource ceiling default maxIterations=3 exceeded -> STOP:resource-ceiling', () => {
  assert.equal(checkResourceCeiling({ ...WITHIN, iterations: 4 }), 'STOP:resource-ceiling');
});

test('resource ceiling custom maxIterations exceeded -> STOP:resource-ceiling', () => {
  assert.equal(checkResourceCeiling({ ...WITHIN, iterations: 2, maxIterations: 1 }), 'STOP:resource-ceiling');
});

test('resource ceiling double-merge -> STOP:resource-ceiling', () => {
  assert.equal(checkResourceCeiling({ ...WITHIN, merges: 2 }), 'STOP:resource-ceiling');
});

test('resource ceiling out-of-scope file -> STOP:resource-ceiling', () => {
  assert.equal(checkResourceCeiling({ ...WITHIN, scopeFiles: ['.sdlc/spec-gate.json'] }), 'STOP:resource-ceiling');
});

test('resource ceiling null/undefined -> STOP:resource-ceiling', () => {
  assert.equal(checkResourceCeiling(null), 'STOP:resource-ceiling');
  assert.equal(checkResourceCeiling(undefined), 'STOP:resource-ceiling');
});

// --- Fail-closed hardening: resource ceiling ---

test('resource ceiling missing scope/allowed arrays -> STOP:resource-ceiling', () => {
  const noScope = { ...WITHIN }; delete noScope.scopeFiles;
  const noAllowed = { ...WITHIN }; delete noAllowed.allowedFiles;
  assert.equal(checkResourceCeiling(noScope), 'STOP:resource-ceiling');
  assert.equal(checkResourceCeiling(noAllowed), 'STOP:resource-ceiling');
  assert.equal(checkResourceCeiling({ iterations: 1, merges: 0 }), 'STOP:resource-ceiling');
  assert.equal(checkResourceCeiling({ ...WITHIN, scopeFiles: undefined }), 'STOP:resource-ceiling');
  assert.equal(checkResourceCeiling({ ...WITHIN, allowedFiles: null }), 'STOP:resource-ceiling');
  assert.equal(checkResourceCeiling({ ...WITHIN, scopeFiles: 'scripts/greedy-all-three-gate.mjs' }), 'STOP:resource-ceiling');
});

test('resource ceiling non-string/empty file elements -> STOP:resource-ceiling', () => {
  assert.equal(checkResourceCeiling({ ...WITHIN, scopeFiles: [''] }), 'STOP:resource-ceiling');
  assert.equal(checkResourceCeiling({ ...WITHIN, scopeFiles: ['  '] }), 'STOP:resource-ceiling');
  assert.equal(checkResourceCeiling({ ...WITHIN, allowedFiles: [42] }), 'STOP:resource-ceiling');
  assert.equal(checkResourceCeiling({ ...WITHIN, allowedFiles: ['scripts/greedy-all-three-gate.mjs', null] }), 'STOP:resource-ceiling');
});

for (const bad of [-1, -Infinity, Infinity, NaN, 1.5]) {
  test(`resource ceiling iterations=${bad} -> STOP:resource-ceiling`, () => {
    assert.equal(checkResourceCeiling({ ...WITHIN, iterations: bad }), 'STOP:resource-ceiling');
  });
  test(`resource ceiling merges=${bad} -> STOP:resource-ceiling`, () => {
    assert.equal(checkResourceCeiling({ ...WITHIN, merges: bad }), 'STOP:resource-ceiling');
  });
}

for (const badMax of [0, -1, -Infinity, Infinity, NaN, 1.5, null, '3']) {
  test(`resource ceiling maxIterations=${String(badMax)} invalid -> STOP:resource-ceiling`, () => {
    assert.equal(checkResourceCeiling({ ...WITHIN, iterations: 0, merges: 0, maxIterations: badMax }), 'STOP:resource-ceiling');
  });
}

test('resource ceiling valid custom maxIterations boundary -> PASS', () => {
  assert.equal(checkResourceCeiling({ ...WITHIN, iterations: 2, merges: 1, maxIterations: 2 }), 'PASS');
  assert.equal(checkResourceCeiling({ ...WITHIN, iterations: 0, merges: 0 }), 'PASS');
});

// --- Fail-closed hardening: speed inside floors ---

for (const field of ['p50', 'p95', 'p99', 'budget', 'predictedGain']) {
  test(`speed negative ${field} -> STOP:speed-gated`, () => {
    assert.equal(checkSpeedInsideFloors({ ...SPEED_OK, measurement: { ...MEASUREMENT, [field]: -1 } }), 'STOP:speed-gated');
  });
  test(`speed Infinity ${field} -> STOP:speed-gated`, () => {
    assert.equal(checkSpeedInsideFloors({ ...SPEED_OK, measurement: { ...MEASUREMENT, [field]: Infinity } }), 'STOP:speed-gated');
    assert.equal(checkSpeedInsideFloors({ ...SPEED_OK, measurement: { ...MEASUREMENT, [field]: NaN } }), 'STOP:speed-gated');
  });
}

test('speed share bounds: >1, negative, Infinity, NaN -> STOP; =1 -> PASS', () => {
  for (const share of [1.01, 2, -0.1, Infinity, NaN]) {
    assert.equal(checkSpeedInsideFloors({ ...SPEED_OK, measurement: { ...MEASUREMENT, share } }), 'STOP:speed-gated', String(share));
  }
  assert.equal(checkSpeedInsideFloors({ ...SPEED_OK, measurement: { ...MEASUREMENT, share: 1 } }), 'PASS');
  assert.equal(checkSpeedInsideFloors({ ...SPEED_OK, measurement: { ...MEASUREMENT, p50: 0, predictedGain: 0 } }), 'PASS');
});

// --- CLI ---

const SCRIPT = fileURLToPath(new URL('../../scripts/greedy-all-three-gate.mjs', import.meta.url));
const runCli = (args, input = '') => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', input });

test('CLI --help exits 0 and prints usage', () => {
  const r = runCli(['--help']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Usage/);
  assert.match(r.stdout, /--evidence/);
});

test('CLI no args / missing evidence exits nonzero fail-closed', () => {
  const r = runCli([]);
  assert.notEqual(r.status, 0);
  assert.match(`${r.stdout}${r.stderr}`, /STOP:correctness-floor|evidence required/i);
});

test('CLI passing evidence via --evidence exits 0 PASS', () => {
  const dir = mkdtempSync(join(tmpdir(), 'greedy-gate-'));
  const file = join(dir, 'evidence.json');
  writeFileSync(file, JSON.stringify(ALL_TRUE));
  const r = runCli(['--evidence', file]);
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
  assert.match(r.stdout, /PASS/);
});

test('CLI passing evidence via stdin (--stdin and piped) exits 0', () => {
  const a = runCli(['--stdin'], JSON.stringify(ALL_TRUE));
  assert.equal(a.status, 0, `${a.stdout}${a.stderr}`);
  const b = runCli([], JSON.stringify(ALL_TRUE));
  assert.equal(b.status, 0, `${b.stdout}${b.stderr}`);
});

test('CLI false/missing-field evidence exits nonzero', () => {
  const dir = mkdtempSync(join(tmpdir(), 'greedy-gate-'));
  const falseFile = join(dir, 'false.json');
  writeFileSync(falseFile, JSON.stringify({ ...ALL_TRUE, lint: false }));
  assert.notEqual(runCli(['--evidence', falseFile]).status, 0);
  const missingFile = join(dir, 'missing.json');
  const partial = { ...ALL_TRUE }; delete partial.freshEvidence;
  writeFileSync(missingFile, JSON.stringify(partial));
  assert.notEqual(runCli(['--evidence', missingFile]).status, 0);
  assert.notEqual(runCli(['--stdin'], JSON.stringify({ ...ALL_TRUE, fullSuite: false })).status, 0);
});

test('CLI missing/invalid/unreadable input exits nonzero', () => {
  assert.notEqual(runCli(['--evidence', '/nonexistent/greedy-evidence.json']).status, 0);
  assert.notEqual(runCli(['--evidence']).status, 0);
  assert.notEqual(runCli(['--stdin'], 'not json').status, 0);
  assert.notEqual(runCli(['--unknown-flag']).status, 0);
});
