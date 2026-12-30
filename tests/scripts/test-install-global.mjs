// Global installer/updater tests (node --test, no harness needed).
// Exercises scripts/install-global.mjs against temp targets and fake repos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { pathToFileURL } from 'url';
import { spawnSync } from 'node:child_process';

const scriptURL = pathToFileURL(path.resolve(import.meta.dirname, '../../scripts/install-global.mjs')).href;
const mod = await import(scriptURL);
const protocolURL = pathToFileURL(path.resolve(import.meta.dirname, '../../scripts/research/protocol.mjs')).href;
const { resolveProtocolModule } = await import(protocolURL);

const mkTmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const fakeRepo = (root, { skills = ['alpha'], agents = ['a.md'], tui = true, hostEvidence = true } = {}) => {
  fs.mkdirSync(path.join(root, '.opencode', 'plugins'), { recursive: true });
  fs.mkdirSync(path.join(root, '.opencode', 'commands'), { recursive: true });
  for (const s of skills) {
    fs.mkdirSync(path.join(root, '.opencode', 'skills', s), { recursive: true });
    fs.writeFileSync(path.join(root, '.opencode', 'skills', s, 'SKILL.md'), `# ${s}`);
  }
  for (const a of agents) {
    fs.mkdirSync(path.join(root, '.opencode', 'agents'), { recursive: true });
    fs.writeFileSync(path.join(root, '.opencode', 'agents', a), `# ${a}`);
  }
  fs.writeFileSync(path.join(root, '.opencode', 'commands', 'feature.md'), '# feature');
  fs.writeFileSync(path.join(root, '.opencode', 'plugins', 'sdlc-lean.js'), '// plugin');
  if (tui) {
    const tuiDir = path.join(root, '.opencode', 'plugins', 'sdlc-lean-tui');
    fs.mkdirSync(tuiDir, { recursive: true });
    for (const file of ['index.js', 'tui.js', 'register.js']) {
      fs.writeFileSync(path.join(tuiDir, file), `// ${file}`);
    }
  }
  if (hostEvidence) {
    fs.mkdirSync(path.join(root, 'scripts'), { recursive: true });
    fs.writeFileSync(path.join(root, 'scripts', 'host-evidence.mjs'), '// host evidence');
  }
  return root;
};

test('installGlobal copies skills/agents/commands/plugin and writes a manifest', () => {
  const target = mkTmp('sdlc-install-');
  const repo = fakeRepo(mkTmp('sdlc-repo-'));
  const summary = mod.installGlobal({ repo, target });
  assert.equal(summary.skills, 1);
  assert.equal(summary.agents, 1);
  assert.equal(summary.commands, 1);
  assert.equal(summary.plugin, 1);
  assert.ok(fs.existsSync(path.join(target, 'skills', 'alpha', 'SKILL.md')));
  assert.ok(fs.existsSync(path.join(target, 'agents', 'a.md')));
  assert.ok(fs.existsSync(path.join(target, 'commands', 'feature.md')));
  assert.ok(fs.existsSync(path.join(target, 'plugins', 'sdlc-lean.js')));
  const manifest = JSON.parse(fs.readFileSync(path.join(target, mod.MANIFEST), 'utf8'));
  assert.ok(Array.isArray(manifest.files) && manifest.files.length >= 4);
});

test('re-running is idempotent', () => {
  const target = mkTmp('sdlc-idem-');
  const repo = fakeRepo(mkTmp('sdlc-repo-'));
  mod.installGlobal({ repo, target });
  const before = fs.readdirSync(path.join(target, 'skills'));
  mod.installGlobal({ repo, target });
  assert.deepEqual(fs.readdirSync(path.join(target, 'skills')), before);
});

test('prune removes previously-installed files gone from the repo (and empty dirs)', () => {
  const target = mkTmp('sdlc-prune-');
  const repo = fakeRepo(mkTmp('sdlc-repo-'), { skills: ['alpha', 'beta'] });
  mod.installGlobal({ repo, target });
  assert.ok(fs.existsSync(path.join(target, 'skills', 'beta', 'SKILL.md')));
  fs.rmSync(path.join(repo, '.opencode', 'skills', 'beta'), { recursive: true });
  const summary = mod.installGlobal({ repo, target });
  assert.ok(!fs.existsSync(path.join(target, 'skills', 'beta')), 'stale skill dir must be pruned');
  assert.ok(fs.existsSync(path.join(target, 'skills', 'alpha', 'SKILL.md')), 'current skill must stay');
  assert.ok(summary.pruned >= 1);
});

test('never touches user files the installer did not place', () => {
  const target = mkTmp('sdlc-user-');
  const repo = fakeRepo(mkTmp('sdlc-repo-'));
  mod.installGlobal({ repo, target });
  const userFile = path.join(target, 'skills', 'my-own-skill', 'SKILL.md');
  fs.mkdirSync(path.dirname(userFile), { recursive: true });
  fs.writeFileSync(userFile, '# mine');
  mod.installGlobal({ repo, target });
  assert.ok(fs.existsSync(userFile), 'user-authored skill must survive an update');
});

test('a corrupt manifest cannot prune outside the target', () => {
  const target = mkTmp('sdlc-escape-');
  const repo = fakeRepo(mkTmp('sdlc-repo-'));
  mod.installGlobal({ repo, target });
  const outside = path.join(target, '..', `escape-${path.basename(target)}.txt`);
  fs.writeFileSync(outside, 'must survive');
  fs.writeFileSync(path.join(target, mod.MANIFEST), JSON.stringify({
    files: ['../' + path.basename(outside)],
  }));
  mod.installGlobal({ repo, target });
  assert.ok(fs.existsSync(outside), 'path traversal in manifest must be ignored');
  fs.rmSync(outside, { force: true });
});

test('defaultTarget honors XDG_CONFIG_HOME', () => {
  const prev = process.env.XDG_CONFIG_HOME;
  process.env.XDG_CONFIG_HOME = '/custom/conf';
  assert.equal(mod.defaultTarget(), path.join('/custom/conf', 'opencode'));
  if (prev === undefined) delete process.env.XDG_CONFIG_HOME;
  else process.env.XDG_CONFIG_HOME = prev;
});

test('installs scripts/research byte-identical and tracks it in the manifest', () => {
  const target = mkTmp('sdlc-research-');
  const summary = mod.installGlobal({ repo: mod.repoRoot, target });
  assert.equal(summary.research, 4);
  for (const f of ['protocol.mjs', 'cluster.mjs', 'phase.mjs', 'lit-search.mjs']) {
    const installed = fs.readFileSync(path.join(target, 'scripts', 'research', f));
    const repoCopy = fs.readFileSync(path.join(mod.repoRoot, 'scripts', 'research', f));
    assert.ok(installed.equals(repoCopy), `${f} must be byte-identical`);
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(target, mod.MANIFEST), 'utf8'));
  for (const f of ['protocol.mjs', 'cluster.mjs', 'phase.mjs', 'lit-search.mjs']) {
    assert.ok(manifest.files.includes(path.join('scripts', 'research', f)));
  }
});

test('installs scripts/spec-check.mjs byte-identical and tracks it in the manifest', () => {
  const target = mkTmp('sdlc-spec-check-');
  const summary = mod.installGlobal({ target });
  assert.equal(summary.specCheck, 1);
  const installed = fs.readFileSync(path.join(target, 'scripts', 'spec-check.mjs'));
  const repoCopy = fs.readFileSync(path.join(mod.repoRoot, 'scripts', 'spec-check.mjs'));
  assert.ok(installed.equals(repoCopy), 'spec-check.mjs must be byte-identical');
  const manifest = JSON.parse(fs.readFileSync(path.join(target, mod.MANIFEST), 'utf8'));
  assert.ok(manifest.files.includes(path.join('scripts', 'spec-check.mjs')));
});

test('installs scripts/metric-gate.mjs, rsi-gate.mjs, experiment-ledger.mjs, code-outline.mjs, rotate-muscle.mjs, muscle-manager.mjs, and session-retro.mjs byte-identical', () => {
  const target = mkTmp('sdlc-rd-scripts-');
  const summary = mod.installGlobal({ repo: mod.repoRoot, target });
  assert.equal(summary.metricGate, 1);
  assert.equal(summary.rsiGate, 1);
  assert.equal(summary.experimentLedger, 1);
  assert.equal(summary.codeOutline, 1);
  assert.equal(summary.rotateMuscle, 1);
  assert.equal(summary.muscleManager, 1);
  assert.equal(summary.sessionRetro, 1);
  assert.equal(summary.opencodeUpgrade, 1, 'the OpenCode release checker ships globally');
  const manifest = JSON.parse(fs.readFileSync(path.join(target, mod.MANIFEST), 'utf8'));
  for (const name of ['metric-gate.mjs', 'rsi-gate.mjs', 'experiment-ledger.mjs', 'code-outline.mjs', 'rotate-muscle.mjs', 'muscle-manager.mjs', 'session-retro.mjs', 'opencode-upgrade.mjs']) {
    const installed = fs.readFileSync(path.join(target, 'scripts', name));
    const repoCopy = fs.readFileSync(path.join(mod.repoRoot, 'scripts', name));
    assert.ok(installed.equals(repoCopy), `${name} must be byte-identical`);
    assert.ok(manifest.files.includes(path.join('scripts', name)));
  }
});

test('installs the TUI directory and host-evidence script and tracks them', () => {
  const target = mkTmp('sdlc-tui-');
  const repo = fakeRepo(mkTmp('sdlc-repo-'));
  const summary = mod.installGlobal({ repo, target });

  assert.equal(summary.tui, 3, 'the TUI part is a three-file directory source');
  assert.equal(summary.hostEvidence, 1, 'the host-evidence script is a file source');
  for (const file of ['index.js', 'tui.js', 'register.js']) {
    assert.ok(fs.existsSync(path.join(target, 'plugins', 'sdlc-lean-tui', file)), `${file} must be installed`);
  }
  assert.ok(fs.existsSync(path.join(target, 'scripts', 'host-evidence.mjs')));
  const manifest = JSON.parse(fs.readFileSync(path.join(target, mod.MANIFEST), 'utf8'));
  for (const file of ['index.js', 'tui.js', 'register.js']) {
    assert.ok(manifest.files.includes(path.join('plugins', 'sdlc-lean-tui', file)));
  }
  assert.ok(manifest.files.includes(path.join('scripts', 'host-evidence.mjs')));
});

test('installs the real TUI part and host-evidence script byte-identical', () => {
  const target = mkTmp('sdlc-tui-real-');
  const summary = mod.installGlobal({ repo: mod.repoRoot, target });

  assert.equal(summary.tui, 3);
  assert.equal(summary.hostEvidence, 1);
  for (const file of ['index.js', 'tui.js', 'register.js']) {
    const installed = fs.readFileSync(path.join(target, 'plugins', 'sdlc-lean-tui', file));
    const repoCopy = fs.readFileSync(path.join(mod.repoRoot, '.opencode', 'plugins', 'sdlc-lean-tui', file));
    assert.ok(installed.equals(repoCopy), `${file} must be byte-identical`);
  }
  const installedScript = fs.readFileSync(path.join(target, 'scripts', 'host-evidence.mjs'));
  const repoScript = fs.readFileSync(path.join(mod.repoRoot, 'scripts', 'host-evidence.mjs'));
  assert.ok(installedScript.equals(repoScript), 'host-evidence.mjs must be byte-identical');

  const manifest = JSON.parse(fs.readFileSync(path.join(target, mod.MANIFEST), 'utf8'));
  for (const file of ['index.js', 'tui.js', 'register.js']) {
    assert.ok(manifest.files.includes(path.join('plugins', 'sdlc-lean-tui', file)));
  }
  assert.ok(manifest.files.includes(path.join('scripts', 'host-evidence.mjs')));
});

test('prune removes a stale TUI file and keeps the rest', () => {
  const target = mkTmp('sdlc-tui-prune-');
  const repo = fakeRepo(mkTmp('sdlc-repo-'));
  mod.installGlobal({ repo, target });
  assert.ok(fs.existsSync(path.join(target, 'plugins', 'sdlc-lean-tui', 'tui.js')));

  fs.rmSync(path.join(repo, '.opencode', 'plugins', 'sdlc-lean-tui', 'tui.js'));
  const summary = mod.installGlobal({ repo, target });

  assert.equal(fs.existsSync(path.join(target, 'plugins', 'sdlc-lean-tui', 'tui.js')), false, 'stale TUI file must be pruned');
  assert.ok(fs.existsSync(path.join(target, 'plugins', 'sdlc-lean-tui', 'index.js')), 'current TUI files must stay');
  assert.ok(fs.existsSync(path.join(target, 'plugins', 'sdlc-lean-tui', 'register.js')));
  assert.ok(summary.pruned >= 1);
});

test('the V1 plugin installs as a regular file, not a directory', () => {
  const target = mkTmp('sdlc-v1-plugin-');
  mod.installGlobal({ repo: mod.repoRoot, target });
  const st = fs.lstatSync(path.join(target, 'plugins', 'sdlc-lean.js'));
  assert.ok(st.isFile(), 'plugins/sdlc-lean.js must stay a regular file');
  assert.ok(!st.isSymbolicLink());
});
test('prune removes stale research files but preserves user files', () => {
  const target = mkTmp('sdlc-research-prune-');
  const repo = fakeRepo(mkTmp('sdlc-repo-'));
  const researchDir = path.join(repo, 'scripts', 'research');
  fs.mkdirSync(researchDir, { recursive: true });
  fs.writeFileSync(path.join(researchDir, 'protocol.mjs'), '// protocol');
  fs.writeFileSync(path.join(researchDir, 'cluster.mjs'), '// cluster');
  mod.installGlobal({ repo, target });
  assert.ok(fs.existsSync(path.join(target, 'scripts', 'research', 'protocol.mjs')));
  const userFile = path.join(target, 'notes', 'mine.md');
  fs.mkdirSync(path.dirname(userFile), { recursive: true });
  fs.writeFileSync(userFile, '# mine');
  fs.rmSync(researchDir, { recursive: true });
  const summary = mod.installGlobal({ repo, target });
  assert.ok(!fs.existsSync(path.join(target, 'scripts', 'research', 'protocol.mjs')), 'stale research file must be pruned');
  assert.ok(!fs.existsSync(path.join(target, 'scripts', 'research', 'cluster.mjs')), 'stale research file must be pruned');
  assert.ok(fs.existsSync(userFile), 'unrelated user file must survive prune');
  assert.ok(summary.pruned >= 2);
});

test('global tier discovery resolves the installed research protocol', () => {
  const home = mkTmp('sdlc-research-home-');
  const target = path.join(home, 'opencode');
  mod.installGlobal({ repo: mod.repoRoot, target });
  const bare = mkTmp('sdlc-research-cwd-');
  const resolved = resolveProtocolModule({ cwd: bare, env: { XDG_CONFIG_HOME: home, HOME: home } });
  assert.equal(resolved, path.join(target, 'scripts', 'research', 'protocol.mjs'));
});

test('global tier discovery resolves the installed phase ledger', async () => {
  const home = mkTmp('sdlc-phase-home-');
  const target = path.join(home, 'opencode');
  mod.installGlobal({ repo: mod.repoRoot, target });
  const bare = mkTmp('sdlc-phase-cwd-');
  const { resolvePhaseModule } = await import(protocolURL);
  const resolved = resolvePhaseModule({ cwd: bare, env: { XDG_CONFIG_HOME: home, HOME: home } });
  assert.equal(resolved, path.join(target, 'scripts', 'research', 'phase.mjs'));
  assert.ok(fs.existsSync(resolved), 'the resolved phase module must exist');
});

test('non-git repo records null source commit and dirty', (t) => {
  const target = mkTmp('sdlc-src-nongit-');
  const repo = fakeRepo(mkTmp('sdlc-repo-'));
  t.after(() => { fs.rmSync(target, { recursive: true, force: true }); fs.rmSync(repo, { recursive: true, force: true }); });
  mod.installGlobal({ repo, target });
  const manifest = JSON.parse(fs.readFileSync(path.join(target, mod.MANIFEST), 'utf8'));
  assert.deepEqual(manifest.source, { commit: null, dirty: null });
});

test('clean git repo records commit sha and dirty false', (t) => {
  const gitCheck = spawnSync('git', ['--version']);
  if (gitCheck.status !== 0) return;
  const target = mkTmp('sdlc-src-clean-');
  const repo = mkTmp('sdlc-repo-');
  fakeRepo(repo);
  fs.writeFileSync(path.join(repo, 'README'), 'hi');
  assert.equal(spawnSync('git', ['init', '-q'], { cwd: repo }).status, 0);
  assert.equal(spawnSync('git', ['add', '-A'], { cwd: repo }).status, 0);
  assert.equal(spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '--no-gpg-sign', '-q', '-m', 'init'], { cwd: repo }).status, 0);
  t.after(() => { fs.rmSync(target, { recursive: true, force: true }); fs.rmSync(repo, { recursive: true, force: true }); });
  mod.installGlobal({ repo, target });
  const manifest = JSON.parse(fs.readFileSync(path.join(target, mod.MANIFEST), 'utf8'));
  const headRes = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' });
  assert.equal(headRes.status, 0);
  const head = headRes.stdout.trim();
  assert.match(manifest.source.commit, /^[0-9a-f]{40}$/);
  assert.equal(manifest.source.commit, head);
  assert.equal(manifest.source.dirty, false);
});

test('dirty flag becomes true after untracked file, commit unchanged', (t) => {
  const gitCheck = spawnSync('git', ['--version']);
  if (gitCheck.status !== 0) return;
  const target = mkTmp('sdlc-src-dirty-');
  const repo = mkTmp('sdlc-repo-');
  fakeRepo(repo);
  fs.writeFileSync(path.join(repo, 'README'), 'hi');
  assert.equal(spawnSync('git', ['init', '-q'], { cwd: repo }).status, 0);
  assert.equal(spawnSync('git', ['add', '-A'], { cwd: repo }).status, 0);
  assert.equal(spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '--no-gpg-sign', '-q', '-m', 'init'], { cwd: repo }).status, 0);
  t.after(() => { fs.rmSync(target, { recursive: true, force: true }); fs.rmSync(repo, { recursive: true, force: true }); });
  mod.installGlobal({ repo, target });
  const manifest1 = JSON.parse(fs.readFileSync(path.join(target, mod.MANIFEST), 'utf8'));
  const commitBefore = manifest1.source.commit;
  fs.writeFileSync(path.join(repo, 'UNTRACKED'), 'x');
  mod.installGlobal({ repo, target });
  const manifest2 = JSON.parse(fs.readFileSync(path.join(target, mod.MANIFEST), 'utf8'));
  assert.equal(manifest2.source.dirty, true);
  assert.equal(manifest2.source.commit, commitBefore);
});

test('global-installed plugin loads sibling scripts/experiment-ledger.mjs and injects compaction context', async (t) => {
  const target = mkTmp('sdlc-exp-global-');
  const project = mkTmp('sdlc-exp-proj-');
  t.after(() => {
    fs.rmSync(target, { recursive: true, force: true });
    fs.rmSync(project, { recursive: true, force: true });
  });
  mod.installGlobal({ repo: mod.repoRoot, target });
  const installedPlugin = await import(pathToFileURL(path.join(target, 'plugins/sdlc-lean.js')).href);
  const ledgerMod = installedPlugin.loadExperimentLedger();
  assert.ok(ledgerMod && typeof ledgerMod.summarizeForContext === 'function', 'global loadExperimentLedger must resolve sibling scripts/experiment-ledger.mjs');
  ledgerMod.appendExperiment(project, {
    hypothesis: 'Global compaction sentinel',
    verdict: 'dead_end',
    why: 'Verified from global install layout',
  });
  const parts = installedPlugin.compactionContext(project);
  assert.ok(parts.some((p) => p.includes('Global compaction sentinel')), 'global compactionContext must inject experiment ledger');
});

test('installGlobal preserves active runtime muscle-pool.json pin across reinstalls', (t) => {
  const target = mkTmp('sdlc-rt-preserve-');
  t.after(() => fs.rmSync(target, { recursive: true, force: true }));
  fs.writeFileSync(
    path.join(target, 'muscle-pool.json'),
    JSON.stringify({
      schema: 'sdlc-lean/muscle-pool@1',
      updated_at: '2026-12-25T05:00:00.000Z',
      active_index: 1,
      slots: [
        { id: 'opencode-go/beam-contributor', variant: 'max', variants: 'low|medium|high|xhigh|max', probe_ok: true },
        { id: 'opencode-go/iceman-contributor-free', variant: '', variants: '', probe_ok: true },
      ],
    }, null, 2) + '\n',
    { mode: 0o600 },
  );
  const summary = mod.installGlobal({ repo: mod.repoRoot, target });
  assert.equal(summary.runtimePin, 'opencode-go/iceman-contributor-free');
  for (const file of ['explorer.md', 'implementer.md', 'test-writer.md', 'debugger.md', 'verifier.md']) {
    const text = fs.readFileSync(path.join(target, 'agents', file), 'utf8');
    assert.match(text, /^model: opencode-go\/iceman-contributor-free$/m, `${file} must keep active runtime pin`);
  }
});

test('global-installed rotate-muscle.mjs resolves sibling plugin and rotates installed agents', async (t) => {
  const xdg = mkTmp('sdlc-rot-global-');
  const target = path.join(xdg, 'opencode');
  const project = mkTmp('sdlc-rot-gproj-');
  t.after(() => {
    fs.rmSync(xdg, { recursive: true, force: true });
    fs.rmSync(project, { recursive: true, force: true });
  });
  mod.installGlobal({ repo: mod.repoRoot, target });
  fs.writeFileSync(
    path.join(target, 'muscle-pool.json'),
    JSON.stringify({
      schema: 'sdlc-lean/muscle-pool@1',
      updated_at: new Date().toISOString(),
      active_index: 0,
      slots: [
        { id: 'opencode-go/subq-savant-1.4-free', variant: 'max', variants: 'low|medium|high|xhigh|max', probe_ok: true },
        { id: 'opencode-go/iceman-contributor-free', variant: '', variants: '', probe_ok: true },
      ],
    }),
    { mode: 0o600 },
  );
  const res = spawnSync(
    process.execPath,
    [path.join(target, 'scripts', 'rotate-muscle.mjs'), '--root', project, '--json'],
    { encoding: 'utf8', env: { ...process.env, XDG_CONFIG_HOME: xdg } },
  );
  assert.equal(res.status, 0, res.stderr);
  const parsed = JSON.parse(res.stdout);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.nextPin, 'opencode-go/subq-savant-1.4-free#max');
  assert.match(fs.readFileSync(path.join(target, 'agents', 'implementer.md'), 'utf8'), /model: opencode-go\/subq-savant-1\.4-free#max/);
});

test('installGlobal flags invalid muscle-pool.json instead of silently ignoring it', (t) => {
  const target = mkTmp('sdlc-rt-invalid-');
  t.after(() => fs.rmSync(target, { recursive: true, force: true }));
  fs.writeFileSync(
    path.join(target, 'muscle-pool.json'),
    JSON.stringify({
      schema: 'sdlc-lean/muscle-pool@1',
      updated_at: '2026-12-29T00:00:00.000Z',
      active_index: 0,
      slots: [{ id: 'evil-provider/foo-free', variant: '', variants: '', probe_ok: true }],
    }),
    { mode: 0o600 },
  );
  const summary = mod.installGlobal({ repo: mod.repoRoot, target });
  assert.equal(summary.runtimePoolInvalid, true);
  assert.equal(summary.runtimePin, undefined);
});
