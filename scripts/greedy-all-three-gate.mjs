// Greedy-all-three gate — see docs/specs/2026-12-14-greedy-all-three.md (AC1) by pointer.
// Zero-dep, fail-closed. No fork of the shared SDLC core.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const REQUIRED = [
  'focusedTests',
  'fullSuite',
  'lint',
  'specMapping',
  'specCheckVerify',
  'freshEvidence',
  'diffClean',
];

export function checkCorrectnessFloor(evidence) {
  if (!evidence || typeof evidence !== 'object') return 'STOP:correctness-floor';
  return REQUIRED.every((k) => evidence[k] === true) ? 'PASS' : 'STOP:correctness-floor';
}

const isNonNegativeInt = (v) => Number.isInteger(v) && v >= 0;
const isNonEmptyString = (v) => typeof v === 'string' && v.trim() !== '';

export function checkResourceCeiling(state) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) return 'STOP:resource-ceiling';
  const { iterations, merges, scopeFiles, allowedFiles } = state;
  const maxIterations = state.maxIterations === undefined ? 3 : state.maxIterations;
  if (!isNonNegativeInt(iterations) || !isNonNegativeInt(merges)) return 'STOP:resource-ceiling';
  if (!Number.isInteger(maxIterations) || maxIterations <= 0) return 'STOP:resource-ceiling';
  if (!Array.isArray(scopeFiles) || !Array.isArray(allowedFiles)) return 'STOP:resource-ceiling';
  if (!scopeFiles.every(isNonEmptyString) || !allowedFiles.every(isNonEmptyString)) {
    return 'STOP:resource-ceiling';
  }
  const inScope = scopeFiles.every((f) => allowedFiles.includes(f));
  return iterations <= maxIterations && merges <= 1 && inScope ? 'PASS' : 'STOP:resource-ceiling';
}

const STRING_FIELDS = ['workload', 'dominantCost'];
const NUMBER_FIELDS = ['p50', 'p95', 'p99', 'budget', 'share', 'predictedGain'];

export function checkSpeedInsideFloors(proposal) {
  if (!proposal || typeof proposal !== 'object') return 'STOP:speed-gated';
  const { floorsPass, measurement, isSmallestFix } = proposal;
  if (floorsPass !== true || isSmallestFix !== true) return 'STOP:speed-gated';
  if (!measurement || typeof measurement !== 'object') return 'STOP:speed-gated';
  const stringsOk = STRING_FIELDS.every(
    (k) => typeof measurement[k] === 'string' && measurement[k].trim() !== '',
  );
  const numbersOk = NUMBER_FIELDS.every(
    (k) => typeof measurement[k] === 'number' && Number.isFinite(measurement[k]) && measurement[k] >= 0,
  );
  const shareOk = numbersOk && measurement.share > 0 && measurement.share <= 1;
  return stringsOk && numbersOk && shareOk ? 'PASS' : 'STOP:speed-gated';
}

const LEDGER_STRING_FIELDS = ['run', 'domain', 'budget', 'result', 'verdict'];
const LEDGER_ARRAY_FIELDS = ['sources', 'claims'];

export function validateLedger(entry) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return 'STOP:ledger-incomplete';
  const stringsOk = LEDGER_STRING_FIELDS.every((k) => isNonEmptyString(entry[k]));
  const arraysOk = LEDGER_ARRAY_FIELDS.every(
    (k) => Array.isArray(entry[k]) && entry[k].length > 0 && entry[k].every(isNonEmptyString),
  );
  const ev = entry.evidence;
  const evidenceOk =
    ev && typeof ev === 'object' && !Array.isArray(ev) && isNonEmptyString(ev.command) && isNonEmptyString(ev.outcome);
  return stringsOk && arraysOk && evidenceOk ? 'PASS' : 'STOP:ledger-incomplete';
}

export function decideStopOrEscalate(breach) {
  if (breach === null) return { decision: 'CONTINUE' };
  const reason =
    typeof breach === 'string' && breach.startsWith('STOP:') ? breach : 'STOP:unknown-breach';
  return {
    decision: 'STOP',
    handover: {
      state: `incomplete (${reason})`,
      remainingWork: `Resolve ${reason} by providing the missing evidence or approval, then re-run verification.`,
    },
    ceoBrief: {
      decision: reason,
      recommendation: 'Stop and escalate; do not weaken any floor or ceiling to proceed.',
      evidence: `Breach reported: ${reason}`,
      risk: 'Proceeding would claim PASS on incomplete or unverified work.',
      whyNow: 'A hard gate has breached; continuing would degrade correctness, scope, or evidence.',
      effectDefault:
        'Default effect: work remains incomplete and no PASS is claimed until the breach is resolved.',
    },
    clarification: {
      needs: [
        `Provide the missing evidence or approval needed to clear ${reason}.`,
        'Confirm whether to continue in scope or close this run as incomplete.',
      ],
    },
  };
}

export const USAGE = `Usage: node scripts/greedy-all-three-gate.mjs [--evidence <file> | --stdin]
Options:
  --help             Print this usage and exit 0
  --evidence <file>  Read JSON correctness-floor evidence from <file>
  --stdin            Read JSON correctness-floor evidence from stdin
With piped stdin and no flags, stdin is read as evidence. No input fails closed.
`;

export function main(argv = [], options = {}) {
  const stdout = options.stdout ?? process.stdout;
  const stderr = options.stderr ?? process.stderr;
  const writeOut = (s) => { try { stdout.write(s); } catch { /* ignore */ } };
  const writeErr = (s) => { try { stderr.write(s); } catch { /* ignore */ } };
  const fail = (msg) => { writeErr(`STOP:correctness-floor: ${msg}\n`); return 1; };
  const args = Array.isArray(argv) ? argv : [];
  if (args.includes('--help') || args.includes('-h')) { writeOut(USAGE); return 0; }

  let evidenceText;
  const evidenceIdx = args.findIndex((a) => a === '--evidence' || (typeof a === 'string' && a.startsWith('--evidence=')));
  const stdinFlag = args.includes('--stdin') || args.includes('-');
  if (evidenceIdx !== -1) {
    const expectedLen = String(args[evidenceIdx]).startsWith('--evidence=') ? 1 : 2;
    if (args.length !== expectedLen) {
      return fail('unknown arguments with --evidence');
    }
    let file;
    if (String(args[evidenceIdx]).startsWith('--evidence=')) {
      file = String(args[evidenceIdx]).slice('--evidence='.length);
    } else {
      file = args[evidenceIdx + 1];
    }
    if (!isNonEmptyString(file)) return fail('--evidence requires a file path');
    try {
      evidenceText = readFileSync(file, 'utf8');
    } catch {
      return fail(`unreadable evidence file: ${file}`);
    }
  } else if (stdinFlag) {
    if (args.length !== 1) return fail('unknown arguments with --stdin');
    if (typeof options.stdinText === 'string') {
      evidenceText = options.stdinText;
    } else {
      try { evidenceText = readFileSync(0, 'utf8'); } catch { return fail('unreadable stdin evidence'); }
    }
  } else if (args.length === 0) {
    const piped = typeof options.stdinText === 'string' || options.readStdinIfPiped === true;
    if (!piped) return fail('evidence required (pass --evidence <file> or --stdin)');
    if (typeof options.stdinText === 'string') {
      evidenceText = options.stdinText;
    } else {
      try { evidenceText = readFileSync(0, 'utf8'); } catch { return fail('unreadable stdin evidence'); }
    }
  } else {
    return fail(`unknown arguments: ${args.join(' ')}`);
  }

  if (!isNonEmptyString(evidenceText)) return fail('evidence required (empty input)');
  let evidence;
  try {
    evidence = JSON.parse(evidenceText);
  } catch {
    return fail('invalid JSON evidence');
  }
  if (checkCorrectnessFloor(evidence) !== 'PASS') {
    writeErr('STOP:correctness-floor\n');
    return 1;
  }
  writeOut('PASS\n');
  return 0;
}

const isMainModule =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMainModule) {
  process.exitCode = main(process.argv.slice(2), {
    readStdinIfPiped: process.stdin.isTTY !== true,
    ...(process.argv.slice(2).length === 0 && process.stdin.isTTY === true ? { stdinText: undefined } : {}),
  });
}
