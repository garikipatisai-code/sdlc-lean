// Tests for scripts/rsi-gate.mjs (Project RSI — Pillar R1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const repoRoot = path.resolve(import.meta.dirname, '../..');
const scriptPath = path.join(repoRoot, 'scripts/rsi-gate.mjs');
const metricScriptPath = path.join(repoRoot, 'scripts/metric-gate.mjs');
const installScriptPath = path.join(repoRoot, 'scripts/install-global.mjs');

const rsi = await import(pathToFileURL(scriptPath).href);
const metric = await import(pathToFileURL(metricScriptPath).href);
const installer = await import(pathToFileURL(installScriptPath).href);

const mkTmp = (t, prefix = 'sdlc-rsi-') => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};

const git = (cwd, args) => {
  const res = spawnSync('git', args, { cwd, shell: false, encoding: 'utf8' });
  assert.equal(res.status, 0, `git ${args.join(' ')} failed: ${res.stderr}`);
  return (res.stdout || '').trim();
};

const makeExternalGitRepo = (t, prefix = 'sdlc-rsi-ext-') => {
  const dir = mkTmp(t, prefix);
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'tests'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src', 'app.js'), 'export const add = (a, b) => a + b;\n');
  fs.writeFileSync(path.join(dir, 'src', 'other.js'), 'export const other = () => 1;\n');
  fs.writeFileSync(
    path.join(dir, 'tests', 'app.test.js'),
    "import assert from 'node:assert/strict';\nimport { add } from '../src/app.js';\nassert.equal(add(1, 2), 3);\nassert.equal(add(2, 3), 5);\n",
  );
  git(dir, ['init', '-q', '-b', 'main']);
  git(dir, ['add', '-A']);
  git(dir, ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '--no-gpg-sign', '-q', '-m', 'init']);
  return dir;
};

const writeCompleteDossier = (root, seamCardText) => {
  const base = path.join(root, '.sdlc', 'rsi', 'dossier');
  fs.mkdirSync(path.join(base, '02-seams'), { recursive: true });
  fs.writeFileSync(
    path.join(base, '00-architecture.md'),
    '# L0 Architecture\n\nPrimary runtime is Node 22. Entry point is src/app.js exporting add(a, b). Verify recipe runs node tests/app.test.js.\n',
  );
  fs.writeFileSync(
    path.join(base, '01-subsystems-invariants.md'),
    '# L1 Subsystems\n\nMath subsystem owns src/app.js. Public API invariant: add returns exact arithmetic sum for finite integers.\n',
  );
  fs.writeFileSync(
    path.join(base, '02-seams', 'app.md'),
    seamCardText ?? '# L2 Seam: app\n\nMaps src/app.js:1 (add). Observation: pure arithmetic function with zero external deps and no edge-case failures.\n',
  );
};

const runCli = (args, { script = scriptPath, env = process.env, cwd } = {}) => (
  spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', shell: false, env, cwd })
);

// 1. checkTargetRoot
test('checkTargetRoot refuses sdlc-lean repo, markers, pkg name, XDG config/state, symlinks, and non-git dir', (t) => {
  // Real sdlc-lean repo root
  assert.equal(rsi.checkTargetRoot(repoRoot).ok, false);
  // Real subdir inside sdlc-lean
  assert.equal(rsi.checkTargetRoot(path.join(repoRoot, 'scripts')).ok, false);

  // Temp dir with dual sdlc-lean markers
  const markerDir = mkTmp(t, 'sdlc-rsi-markers-');
  fs.mkdirSync(path.join(markerDir, '.opencode', 'plugins'), { recursive: true });
  fs.mkdirSync(path.join(markerDir, 'scripts'), { recursive: true });
  fs.writeFileSync(path.join(markerDir, '.opencode', 'plugins', 'sdlc-lean.js'), '// stub\n');
  fs.writeFileSync(path.join(markerDir, 'scripts', 'install-global.mjs'), '// stub\n');
  git(markerDir, ['init', '-q']);
  assert.equal(rsi.checkTargetRoot(markerDir).ok, false);

  // Temp dir with package.json name === 'sdlc-lean'
  const pkgDir = mkTmp(t, 'sdlc-rsi-pkg-');
  fs.writeFileSync(path.join(pkgDir, 'package.json'), JSON.stringify({ name: 'sdlc-lean' }));
  git(pkgDir, ['init', '-q']);
  assert.equal(rsi.checkTargetRoot(pkgDir).ok, false);

  // XDG_CONFIG_HOME/opencode and XDG_STATE_HOME/sdlc-lean
  const xdg = mkTmp(t, 'sdlc-rsi-xdg-');
  const cfgDir = path.join(xdg, 'conf', 'opencode');
  const stDir = path.join(xdg, 'state', 'sdlc-lean');
  fs.mkdirSync(cfgDir, { recursive: true });
  fs.mkdirSync(stDir, { recursive: true });
  git(cfgDir, ['init', '-q']);
  git(stDir, ['init', '-q']);
  const env = { ...process.env, XDG_CONFIG_HOME: path.join(xdg, 'conf'), XDG_STATE_HOME: path.join(xdg, 'state') };
  assert.equal(rsi.checkTargetRoot(cfgDir, env).ok, false);
  assert.equal(rsi.checkTargetRoot(stDir, env).ok, false);

  // Symlink pointing to sdlc-lean
  const linkWrap = mkTmp(t, 'sdlc-rsi-link-');
  const linkPath = path.join(linkWrap, 'alias');
  fs.symlinkSync(repoRoot, linkPath);
  assert.equal(rsi.checkTargetRoot(linkPath).ok, false);

  // Non-git directory
  const nonGit = mkTmp(t, 'sdlc-rsi-nongit-');
  assert.equal(rsi.checkTargetRoot(nonGit).ok, false);

  // Clean external git repo passes
  const ext = makeExternalGitRepo(t);
  const okRes = rsi.checkTargetRoot(ext, env);
  assert.equal(okRes.ok, true, okRes.reason);
  assert.equal(okRes.worktree, false);
  assert.equal(okRes.branch, 'main');

  // Linked git worktree also passes
  const wtParent = mkTmp(t, 'sdlc-rsi-wt-');
  const wtDir = path.join(wtParent, 'rsi-slice');
  git(ext, ['worktree', 'add', '-q', '-b', 'rsi/slice', wtDir]);
  t.after(() => { spawnSync('git', ['worktree', 'remove', '--force', wtDir], { cwd: ext, shell: false }); });
  const wtRes = rsi.checkTargetRoot(wtDir, env);
  assert.equal(wtRes.ok, true, wtRes.reason);
  assert.equal(wtRes.worktree, true);
  assert.equal(wtRes.branch, 'rsi/slice');
});

// 2. initCharter
test('initCharter creates 0o600 charter, validates fields, blocks secrets, refuses overwrite without --force, refuses internal seams', (t) => {
  const ext = makeExternalGitRepo(t);
  const future = '2099-01-01T00:00:00.000Z';

  // Bad slug, secret in goal, bad seams, bad iterations, past deadline
  assert.throws(() => rsi.initCharter({ root: ext, slug: 'BAD_SLUG', goal: 'ok', seams: ['src/**'] }), (e) => e.exitCode === 2);
  assert.throws(() => rsi.initCharter({ root: ext, slug: 's1', goal: 'api_key=AKIA1234567890ABCDEF', seams: ['src/**'] }), (e) => e.exitCode === 2);
  assert.throws(() => rsi.initCharter({ root: ext, slug: 's1', goal: 'ok', seams: ['.opencode/**'] }), (e) => e.exitCode === 2);
  assert.throws(() => rsi.initCharter({ root: ext, slug: 's1', goal: 'ok', seams: ['.sdlc/**'] }), (e) => e.exitCode === 2);
  assert.throws(() => rsi.initCharter({ root: ext, slug: 's1', goal: 'ok', seams: ['../escape'] }), (e) => e.exitCode === 2);
  assert.throws(() => rsi.initCharter({ root: ext, slug: 's1', goal: 'ok', seams: ['src/**'], maxIterations: 99 }), (e) => e.exitCode === 2);
  assert.throws(() => rsi.initCharter({ root: ext, slug: 's1', goal: 'ok', seams: ['src/**'], deadlineUtc: '2020-01-01T00:00:00Z' }), (e) => e.exitCode === 2);

  // Valid init
  const res = rsi.initCharter({
    root: ext,
    slug: 'fast-add',
    goal: 'Speed up add seam without regressions',
    seams: ['src/app.js'],
    protectedPaths: ['config/**'],
    maxIterations: 6,
    deadlineUtc: future,
  });
  assert.equal(res.ok, true);
  assert.equal(res.charter.schema, rsi.RSI_CHARTER_SCHEMA);
  assert.ok(res.charter.protected.includes('.opencode/**'));
  assert.ok(res.charter.protected.includes('.sdlc/rsi/baseline.json'));
  assert.ok(res.charter.protected.includes('config/**'));

  const mode = fs.statSync(res.charterPath).mode & 0o777;
  assert.equal(mode, 0o600, `charter.json must be 0o600, got ${mode.toString(8)}`);

  // Refuse overwrite without force
  assert.throws(() => rsi.initCharter({ root: ext, slug: 'fast-add', goal: 'overwrite', seams: ['src/**'] }), (e) => e.code === 'output-exists');

  // Allow overwrite with force
  const res2 = rsi.initCharter({ root: ext, slug: 'fast-add', goal: 'updated', seams: ['src/app.js'], force: true });
  assert.equal(res2.charter.goal, 'updated');
});

// 3. checkDossier
test('checkDossier enforces completeness, critical unknowns, secrets, staleness, refresh, and --export-docs', (t) => {
  const ext = makeExternalGitRepo(t);
  rsi.initCharter({ root: ext, slug: 'dossier-test', goal: 'Check dossier rules', seams: ['src/app.js'] });

  // Missing dossier files -> exit 1
  const missing = rsi.checkDossier(ext);
  assert.equal(missing.ok, false);
  assert.equal(missing.exitCode, 1);

  // CRITICAL: UNKNOWN -> exit 1
  writeCompleteDossier(ext, '# L2 Seam: app\n\nDetailed notes about src/app.js line 1. Blocker: CRITICAL: UNKNOWN caller contract must be verified first.\n');
  const unk = rsi.checkDossier(ext);
  assert.equal(unk.ok, false);
  assert.equal(unk.exitCode, 1);
  assert.equal(unk.criticalUnknowns.length, 1);

  // Secret in dossier -> exit 2
  writeCompleteDossier(ext, '# L2 Seam: app\n\nDetailed notes about src/app.js. Leaked value api_key=AKIA1234567890ABCDEF must fail closed.\n');
  const sec = rsi.checkDossier(ext);
  assert.equal(sec.ok, false);
  assert.equal(sec.exitCode, 2);
  assert.equal(sec.secrets.length, 1);

  // Complete dossier -> exit 0 + 0o600 manifest + export docs
  writeCompleteDossier(ext);
  const ok1 = rsi.checkDossier(ext, { exportDocs: true });
  assert.equal(ok1.ok, true);
  assert.equal(ok1.exitCode, 0);
  assert.equal(ok1.sealed, true);
  const manifestPath = path.join(ext, '.sdlc', 'rsi', 'dossier-manifest.json');
  assert.equal(fs.statSync(manifestPath).mode & 0o777, 0o600);
  assert.ok(fs.existsSync(path.join(ext, 'docs', 'rsi', '00-architecture.md')));
  assert.ok(fs.existsSync(path.join(ext, 'docs', 'rsi', '02-seams', 'app.md')));

  // Mutate seam file without updating dossier -> stale exit 1 (stays stale on repeat)
  fs.writeFileSync(path.join(ext, 'src', 'app.js'), 'export const add = (a, b) => (a | 0) + (b | 0);\n');
  const stale1 = rsi.checkDossier(ext);
  assert.equal(stale1.ok, false);
  assert.equal(stale1.exitCode, 1);
  assert.deepEqual(stale1.staleFiles, ['src/app.js']);
  const stale2 = rsi.checkDossier(ext);
  assert.equal(stale2.ok, false);
  assert.deepEqual(stale2.staleFiles, ['src/app.js']);

  // Update seam card -> re-seals cleanly exit 0
  writeCompleteDossier(ext, '# L2 Seam: app\n\nUpdated seam card for bitwise int32 add in src/app.js line 1. All edge cases re-checked after modification.\n');
  const refreshed = rsi.checkDossier(ext);
  assert.equal(refreshed.ok, true);
  assert.equal(refreshed.refreshed, true);
  assert.deepEqual(refreshed.refreshedFiles, ['src/app.js']);

  // Symlinked seam card -> fail closed exit 2
  const outside = mkTmp(t, 'sdlc-rsi-out-');
  const extMd = path.join(outside, 'evil.md');
  fs.writeFileSync(extMd, '# Evil symlink\n'.repeat(15));
  fs.symlinkSync(extMd, path.join(ext, '.sdlc', 'rsi', 'dossier', '02-seams', 'evil.md'));
  assert.throws(() => rsi.checkDossier(ext), (e) => e.exitCode === 2 && e.code === 'symlink-refused');
});

// 4. verifyDiff
test('verifyDiff allows clean in-seam edits and additive tests; blocks protected, out-of-seam, test gaming, and file cap', (t) => {
  const ext = makeExternalGitRepo(t);
  const baseSha = git(ext, ['rev-parse', 'HEAD']);
  rsi.initCharter({
    root: ext,
    slug: 'diff-guard',
    goal: 'Guard diff quality',
    seams: ['src/app.js'],
    rewritePaths: ['crates/**'],
    maxFilesPerIter: 2,
  });

  // Clean in-seam edit + additive test file -> PASS
  fs.writeFileSync(path.join(ext, 'src', 'app.js'), 'export const add = (a, b) => Number(a) + Number(b);\n');
  fs.writeFileSync(path.join(ext, 'tests', 'app_extra.test.js'), "import assert from 'node:assert/strict';\nassert.equal(1 + 1, 2);\n");
  git(ext, ['add', 'tests/app_extra.test.js']);
  const pass = rsi.verifyDiff(ext, { baseSha, tier: 1 });
  assert.equal(pass.ok, true, JSON.stringify(pass.violations));

  // Protected path tamper (.github/workflows/ci.yml) -> BLOCKED
  fs.mkdirSync(path.join(ext, '.github', 'workflows'), { recursive: true });
  fs.writeFileSync(path.join(ext, '.github', 'workflows', 'ci.yml'), 'name: ci\n');
  git(ext, ['add', '.github/workflows/ci.yml']);
  const prot = rsi.verifyDiff(ext, { baseSha, tier: 1 });
  assert.equal(prot.ok, false);
  assert.ok(prot.violations.some((v) => v.code === 'protected-path' && v.file === '.github/workflows/ci.yml'));
  git(ext, ['rm', '-f', '-q', '.github/workflows/ci.yml']);

  // Out-of-seam edit in Tier 1 -> BLOCKED
  fs.writeFileSync(path.join(ext, 'src', 'other.js'), 'export const other = () => 2;\n');
  const esc = rsi.verifyDiff(ext, { baseSha, tier: 1 });
  assert.equal(esc.ok, false);
  assert.ok(esc.violations.some((v) => v.code === 'seam-escape' && v.file === 'src/other.js'));

  // File cap exceeded in Tier 1 (src/app.js + src/other.js + src/extra3.js = 3 > 2)
  fs.writeFileSync(path.join(ext, 'src', 'extra3.js'), 'export const x = 3;\n');
  git(ext, ['add', 'src/extra3.js']);
  const cap = rsi.verifyDiff(ext, { baseSha, tier: 1 });
  assert.equal(cap.ok, false);
  assert.ok(cap.violations.some((v) => v.code === 'file-count-exceeded'));
  git(ext, ['rm', '-f', '-q', 'src/extra3.js']);
  git(ext, ['checkout', '--', 'src/other.js']);

  // Tier 3 rewrite_paths allowed
  fs.mkdirSync(path.join(ext, 'crates', 'fast'), { recursive: true });
  fs.writeFileSync(path.join(ext, 'crates', 'fast', 'lib.rs'), 'pub fn add(a: i64, b: i64) -> i64 { a + b }\n');
  git(ext, ['add', 'crates/fast/lib.rs']);
  const t3 = rsi.verifyDiff(ext, { baseSha, tier: 3 });
  assert.equal(t3.ok, true, JSON.stringify(t3.violations));
  git(ext, ['rm', '-rf', '-q', 'crates']);

  // Test skip markers blocked across JS/Py/Rust/Go
  for (const snippet of [
    'test.skip("x", () => {});',
    '@pytest.mark.skip(reason="flaky")',
    '#[ignore]',
    't.Skip("later")',
  ]) {
    fs.writeFileSync(path.join(ext, 'tests', 'app.test.js'), `import assert from 'node:assert/strict';\n// ${snippet}\n${snippet}\nassert.equal(1, 1);\nassert.equal(2, 2);\n`);
    const skipRes = rsi.verifyDiff(ext, { baseSha, tier: 1 });
    assert.equal(skipRes.ok, false, `expected skip block for: ${snippet}`);
    assert.ok(skipRes.violations.some((v) => v.code === 'test-skip-added'), `missing test-skip-added for ${snippet}`);
  }

  // Trivial assertion replacement blocked
  fs.writeFileSync(path.join(ext, 'tests', 'app.test.js'), "import assert from 'node:assert/strict';\nimport { add } from '../src/app.js';\nassert(true);\nexpect(true).toBe(true);\n");
  const trivRes = rsi.verifyDiff(ext, { baseSha, tier: 1 });
  assert.equal(trivRes.ok, false);
  assert.ok(trivRes.violations.some((v) => v.code === 'test-assertion-trivialized'));
  assert.ok(trivRes.violations.some((v) => v.code === 'test-assertion-deleted'));

  // Test file deletion blocked
  fs.unlinkSync(path.join(ext, 'tests', 'app.test.js'));
  const delRes = rsi.verifyDiff(ext, { baseSha, tier: 1 });
  assert.equal(delRes.ok, false);
  assert.ok(delRes.violations.some((v) => v.code === 'test-deleted' && v.file === 'tests/app.test.js'));
});

// 5. runDiffOracle
test('runDiffOracle passes exact/json/tolerance, fails on exit/stdout/tolerance breach, rejects traversal/empty/bad argv', (t) => {
  const ext = makeExternalGitRepo(t);
  fs.writeFileSync(path.join(ext, 'legacy.mjs'), "let s=''; process.stdin.on('data',d=>s+=d).on('end',()=>{ if(s.trim()==='bad'){console.error('err'); process.exit(3);} console.log(JSON.stringify({b:2,a:Number(s.trim())})); });\n");
  fs.writeFileSync(path.join(ext, 'cand_same.mjs'), "let s=''; process.stdin.on('data',d=>s+=d).on('end',()=>{ if(s.trim()==='bad'){console.error('err'); process.exit(3);} console.log(JSON.stringify({a:Number(s.trim()),b:2})); });\n");
  fs.writeFileSync(path.join(ext, 'cand_tol.mjs'), "let s=''; process.stdin.on('data',d=>s+=d).on('end',()=>{ if(s.trim()==='bad'){console.error('err'); process.exit(3);} console.log(JSON.stringify({a:Number(s.trim())+5e-7,b:2})); });\n");
  fs.writeFileSync(path.join(ext, 'cand_bad_exit.mjs'), "let s=''; process.stdin.on('data',d=>s+=d).on('end',()=>{ console.log('{}'); process.exit(0); });\n");
  fs.writeFileSync(path.join(ext, 'cand_secret.mjs'), "console.log('api_key=AKIA1234567890ABCDEF');\n");

  const corpusRel = '.sdlc/rsi/corpus.jsonl';
  fs.mkdirSync(path.join(ext, '.sdlc', 'rsi'), { recursive: true });
  fs.writeFileSync(
    path.join(ext, corpusRel),
    [
      JSON.stringify({ id: 'num', args: [], stdin: '42\n' }),
      JSON.stringify({ id: 'err', args: [], stdin: 'bad\n', check_stderr: true }),
    ].join('\n') + '\n',
  );

  // exact fails on reordered JSON keys
  const exactFail = rsi.runDiffOracle({
    root: ext,
    legacyArgv: [process.execPath, 'legacy.mjs'],
    candidateArgv: [process.execPath, 'cand_same.mjs'],
    corpusPath: corpusRel,
    mode: 'exact',
  });
  assert.equal(exactFail.ok, false);
  assert.equal(exactFail.failed, 1);

  // json passes on reordered keys and matching exit/stderr
  const jsonPass = rsi.runDiffOracle({
    root: ext,
    legacyArgv: [process.execPath, 'legacy.mjs'],
    candidateArgv: [process.execPath, 'cand_same.mjs'],
    corpusPath: corpusRel,
    mode: 'json',
  });
  assert.equal(jsonPass.ok, true);
  assert.equal(jsonPass.passed, 2);
  assert.equal(jsonPass.failed, 0);

  // exact passes when comparing identical script
  const exactPass = rsi.runDiffOracle({
    root: ext,
    legacyArgv: [process.execPath, 'legacy.mjs'],
    candidateArgv: [process.execPath, 'legacy.mjs'],
    corpusPath: corpusRel,
    mode: 'exact',
  });
  assert.equal(exactPass.ok, true);

  // tolerance passes within 1e-6 and fails when tighter
  const tolPass = rsi.runDiffOracle({
    root: ext,
    legacyArgv: [process.execPath, 'legacy.mjs'],
    candidateArgv: [process.execPath, 'cand_tol.mjs'],
    corpusPath: corpusRel,
    mode: 'tolerance',
    tolerance: 1e-6,
  });
  assert.equal(tolPass.ok, true);

  const tolFail = rsi.runDiffOracle({
    root: ext,
    legacyArgv: [process.execPath, 'legacy.mjs'],
    candidateArgv: [process.execPath, 'cand_tol.mjs'],
    corpusPath: corpusRel,
    mode: 'tolerance',
    tolerance: 1e-8,
  });
  assert.equal(tolFail.ok, false);
  assert.equal(tolFail.divergences[0].reason, 'tolerance-json-mismatch');

  // Exit code mismatch fails
  const exitFail = rsi.runDiffOracle({
    root: ext,
    legacyArgv: [process.execPath, 'legacy.mjs'],
    candidateArgv: [process.execPath, 'cand_bad_exit.mjs'],
    corpusPath: corpusRel,
    mode: 'json',
  });
  assert.equal(exitFail.ok, false);
  assert.ok(exitFail.divergences.some((d) => d.reason === 'exit-code-mismatch'));

  // Secret in divergence output is scrubbed
  const singleCorpus = '.sdlc/rsi/single.jsonl';
  fs.writeFileSync(path.join(ext, singleCorpus), JSON.stringify({ id: 'sec', stdin: '1\n' }) + '\n');
  const secFail = rsi.runDiffOracle({
    root: ext,
    legacyArgv: [process.execPath, 'legacy.mjs'],
    candidateArgv: [process.execPath, 'cand_secret.mjs'],
    corpusPath: singleCorpus,
    mode: 'exact',
  });
  assert.equal(secFail.ok, false);
  assert.equal(secFail.divergences[0].candidate, '[REDACTED:secret]');

  // Invalid inputs -> exit 2
  const emptyCorpus = '.sdlc/rsi/empty.jsonl';
  fs.writeFileSync(path.join(ext, emptyCorpus), '\n   \n');
  assert.throws(() => rsi.runDiffOracle({ root: ext, legacyArgv: [process.execPath, 'legacy.mjs'], candidateArgv: [process.execPath, 'legacy.mjs'], corpusPath: emptyCorpus }), (e) => e.exitCode === 2);
  assert.throws(() => rsi.runDiffOracle({ root: ext, legacyArgv: [process.execPath, 'legacy.mjs'], candidateArgv: [process.execPath, 'legacy.mjs'], corpusPath: '../outside.jsonl' }), (e) => e.exitCode === 2);
  assert.throws(() => rsi.runDiffOracle({ root: ext, legacyArgv: 'not-an-array', candidateArgv: [process.execPath, 'legacy.mjs'], corpusPath: corpusRel }), (e) => e.exitCode === 2);
  assert.throws(() => rsi.runDiffOracle({ root: ext, legacyArgv: [process.execPath, 'legacy.mjs'], candidateArgv: [process.execPath, 'bad\0arg'], corpusPath: corpusRel }), (e) => e.exitCode === 2);
});

// 6. ratchetBaseline
test('ratchetBaseline updates baseline + history monotonically, rejects below minDelta, guardrail regression, and exact primary', (t) => {
  const ext = makeExternalGitRepo(t);
  fs.mkdirSync(path.join(ext, '.sdlc', 'rsi'), { recursive: true });
  const rules = {
    p95_ms: { direction: 'lower_is_better', max_regression_pct: 5 },
    throughput_ops: { direction: 'higher_is_better', max_regression_pct: 2 },
    schema_v: { direction: 'exact' },
  };
  const initial = metric.freezeBaseline({ p95_ms: 100, throughput_ops: 500, schema_v: 1 }, rules, { commit: 'aaa1111' });
  const baseRel = '.sdlc/rsi/baseline.json';
  const curRel = '.sdlc/rsi/current.json';
  fs.writeFileSync(path.join(ext, baseRel), JSON.stringify(initial, null, 2));

  // Below minDelta -> exit 1, baseline untouched
  fs.writeFileSync(path.join(ext, curRel), JSON.stringify({ p95_ms: 97, throughput_ops: 500, schema_v: 1 }));
  const tooSmall = rsi.ratchetBaseline({ root: ext, baselinePath: baseRel, currentPath: curRel, primarySpec: 'p95_ms:5', commit: 'bbb2222' });
  assert.equal(tooSmall.ok, false);
  assert.equal(tooSmall.exitCode, 1);
  assert.equal(tooSmall.reason, 'below-min-delta');
  assert.equal(JSON.parse(fs.readFileSync(path.join(ext, baseRel), 'utf8')).sha256, initial.sha256);

  // Guardrail regression -> exit 1, baseline untouched
  fs.writeFileSync(path.join(ext, curRel), JSON.stringify({ p95_ms: 80, throughput_ops: 400, schema_v: 1 }));
  const reg = rsi.ratchetBaseline({ root: ext, baselinePath: baseRel, currentPath: curRel, primarySpec: 'p95_ms:5', commit: 'ccc3333' });
  assert.equal(reg.ok, false);
  assert.equal(reg.exitCode, 1);
  assert.equal(reg.reason, 'metric-gate-failed');
  assert.equal(JSON.parse(fs.readFileSync(path.join(ext, baseRel), 'utf8')).sha256, initial.sha256);

  // exact primary -> exit 2
  fs.writeFileSync(path.join(ext, curRel), JSON.stringify({ p95_ms: 80, throughput_ops: 500, schema_v: 1 }));
  assert.throws(() => rsi.ratchetBaseline({ root: ext, baselinePath: baseRel, currentPath: curRel, primarySpec: 'schema_v:1' }), (e) => e.exitCode === 2);

  // Valid lower_is_better ratchet -> exit 0 + history appended + 0o600
  const okLow = rsi.ratchetBaseline({ root: ext, baselinePath: baseRel, currentPath: curRel, primarySpec: 'p95_ms:5', commit: 'ddd4444', tier: 1 });
  assert.equal(okLow.ok, true);
  assert.equal(okLow.entry.before, 100);
  assert.equal(okLow.entry.after, 80);
  assert.equal(okLow.entry.improvement, 20);
  assert.equal(fs.statSync(path.join(ext, baseRel)).mode & 0o777, 0o600);
  assert.equal(fs.statSync(path.join(ext, '.sdlc', 'rsi', 'history.jsonl')).mode & 0o777, 0o600);

  // Valid higher_is_better ratchet -> exit 0
  fs.writeFileSync(path.join(ext, curRel), JSON.stringify({ p95_ms: 80, throughput_ops: 550, schema_v: 1 }));
  const okHigh = rsi.ratchetBaseline({ root: ext, baselinePath: baseRel, currentPath: curRel, primarySpec: 'throughput_ops:25', commit: 'eee5555', tier: 2 });
  assert.equal(okHigh.ok, true);
  assert.equal(okHigh.entry.improvement, 50);

  const st = rsi.getRsiStatus(ext);
  assert.equal(st.history.ratchets, 2);
  assert.equal(st.history.totalImprovement.p95_ms, 20);
  assert.equal(st.history.totalImprovement.throughput_ops, 50);
});

// 7. CLI smoke + global-install dual-layout check
test('CLI --help, self-target exit 2, status --json, and global-installed sibling import', (t) => {
  const help = runCli(['--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /check-target/);

  const selfCheck = runCli(['check-target', '--root', repoRoot]);
  assert.equal(selfCheck.status, 2);

  // Verify installed layout (~/.config/opencode/scripts/rsi-gate.mjs imports sibling metric-gate.mjs)
  const xdg = mkTmp(t, 'sdlc-rsi-global-');
  const target = path.join(xdg, 'opencode');
  const ext = makeExternalGitRepo(t);
  installer.installGlobal({ repo: repoRoot, target });
  const globalScript = path.join(target, 'scripts', 'rsi-gate.mjs');
  assert.ok(fs.existsSync(globalScript));

  const env = { ...process.env, XDG_CONFIG_HOME: xdg, XDG_STATE_HOME: path.join(xdg, 'state') };
  const okTarget = runCli(['check-target', '--root', ext, '--json'], { script: globalScript, env });
  assert.equal(okTarget.status, 0, okTarget.stderr);
  assert.equal(JSON.parse(okTarget.stdout).ok, true);

  const cfgRefused = runCli(['check-target', '--root', target], { script: globalScript, env });
  assert.equal(cfgRefused.status, 2);

  const st = runCli(['status', '--root', ext, '--json'], { script: globalScript, env });
  assert.equal(st.status, 0, st.stderr);
  const parsed = JSON.parse(st.stdout);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.charter, null);
  assert.equal(parsed.history.ratchets, 0);
});

test('verifyDiff catches untracked seam escapes, protected files, skipped untracked tests, and pytest test_*.py', (t) => {
  const ext = makeExternalGitRepo(t);
  rsi.initCharter({ root: ext, slug: 'untracked-guard', goal: 'Catch untracked bypasses', seams: ['src/**'] });
  const baseSha = git(ext, ['rev-parse', 'HEAD']);

  // Untracked .sdlc/rsi/* scratch alone must NOT false-fail verifyDiff
  assert.equal(rsi.verifyDiff(ext, { baseSha, tier: 1 }).ok, true);

  // Untracked file outside seam is caught before git add
  fs.mkdirSync(path.join(ext, 'other'), { recursive: true });
  fs.writeFileSync(path.join(ext, 'other', 'sneaky.js'), 'export const x = 1;\n');
  const esc = rsi.verifyDiff(ext, { baseSha, tier: 1 });
  assert.equal(esc.ok, false);
  assert.ok(esc.violations.some((v) => v.code === 'seam-escape' && v.file === 'other/sneaky.js'));
  fs.rmSync(path.join(ext, 'other'), { recursive: true, force: true });

  // Untracked .opencode/** protected file is caught before git add
  fs.mkdirSync(path.join(ext, '.opencode', 'plugins'), { recursive: true });
  fs.writeFileSync(path.join(ext, '.opencode', 'plugins', 'evil.js'), '// evil\n');
  const prot = rsi.verifyDiff(ext, { baseSha, tier: 1 });
  assert.equal(prot.ok, false);
  assert.ok(prot.violations.some((v) => v.code === 'protected-path'));
  fs.rmSync(path.join(ext, '.opencode'), { recursive: true, force: true });

  // Untracked pytest test_*.py outside tests/ with @pytest.mark.skip is caught
  fs.writeFileSync(path.join(ext, 'test_root_skip.py'), '@pytest.mark.skip\ndef test_a():\n    assert 1 == 1\n');
  const sk = rsi.verifyDiff(ext, { baseSha, tier: 1 });
  assert.equal(sk.ok, false);
  assert.ok(sk.violations.some((v) => v.code === 'test-skip-added' && v.file === 'test_root_skip.py'));
  fs.unlinkSync(path.join(ext, 'test_root_skip.py'));

  // CLI flag alias --seam works
  const aliasRes = runCli(['init', '--root', ext, '--slug', 'alias-ok', '--goal', 'Check --seam alias', '--seam', 'src/**', '--force', '--json']);
  assert.equal(aliasRes.status, 0, aliasRes.stderr);
  assert.deepEqual(JSON.parse(aliasRes.stdout).charter.seams, ['src/**']);
});
