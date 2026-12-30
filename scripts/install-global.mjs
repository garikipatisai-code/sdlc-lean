#!/usr/bin/env node
// Global installer/updater for sdlc-lean (zero dependencies).
//
// Copies skills, agents, commands, and the plugin into the OpenCode global
// config dir (~/.config/opencode by default, XDG_CONFIG_HOME honored). Files
// this installer placed previously are tracked in a manifest and pruned when
// they no longer exist in the repo — user-authored files are never touched.
//
// Usage:
//   node scripts/install-global.mjs            # install/update
//   npm run install:global                     # same via npm
//   node scripts/install-global.mjs --target <dir>   # custom target (tests)
//
// Update flow on any machine with a clone:  git pull && npm run install:global
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { spawnSync } from 'node:child_process';
import { syncInstalledMuscleAgents } from './rotate-muscle.mjs';
import { loadRuntimeMusclePool } from '../.opencode/plugins/sdlc-lean.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const repoRoot = path.resolve(__dirname, '..');

export const MANIFEST = '.sdlc-lean-install.json';

export const defaultTarget = () => path.join(
  process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'),
  'opencode',
);


/** Refuse to write through a symlinked destination — fail closed so an
 *  attacker cannot pre-place a symlink to redirect an install write. */
const assertDestNotSymlink = (dest, label) => {
  try {
    const st = fs.lstatSync(dest);
    if (st.isSymbolicLink()) {
      console.error(`[install-global] refused: destination is a symlink: ${label} (${dest})`);
      process.exit(1);
    }
  } catch (err) {
    if (err.code !== 'ENOENT') throw err; // missing is fine — install below
  }
};

const SOURCES = [
  { from: '.opencode/skills', to: 'skills', kind: 'dir', key: 'skills' },
  { from: '.opencode/agents', to: 'agents', kind: 'dir', key: 'agents' },
  { from: '.opencode/commands', to: 'commands', kind: 'dir', key: 'commands' },
  { from: '.opencode/plugins/sdlc-lean.js', to: 'plugins/sdlc-lean.js', kind: 'file', key: 'plugin' },
  { from: '.opencode/plugins/sdlc-lean-tui', to: 'plugins/sdlc-lean-tui', kind: 'dir', key: 'tui' },
  { from: 'scripts/spec-check.mjs', to: 'scripts/spec-check.mjs', kind: 'file', key: 'specCheck' },
  { from: 'scripts/host-evidence.mjs', to: 'scripts/host-evidence.mjs', kind: 'file', key: 'hostEvidence' },
  { from: 'scripts/metric-gate.mjs', to: 'scripts/metric-gate.mjs', kind: 'file', key: 'metricGate' },
  { from: 'scripts/rsi-gate.mjs', to: 'scripts/rsi-gate.mjs', kind: 'file', key: 'rsiGate' },
  { from: 'scripts/experiment-ledger.mjs', to: 'scripts/experiment-ledger.mjs', kind: 'file', key: 'experimentLedger' },
  { from: 'scripts/code-outline.mjs', to: 'scripts/code-outline.mjs', kind: 'file', key: 'codeOutline' },
  { from: 'scripts/rotate-muscle.mjs', to: 'scripts/rotate-muscle.mjs', kind: 'file', key: 'rotateMuscle' },
  { from: 'scripts/muscle-manager.mjs', to: 'scripts/muscle-manager.mjs', kind: 'file', key: 'muscleManager' },
  { from: 'scripts/session-retro.mjs', to: 'scripts/session-retro.mjs', kind: 'file', key: 'sessionRetro' },
  { from: 'scripts/opencode-upgrade.mjs', to: 'scripts/opencode-upgrade.mjs', kind: 'file', key: 'opencodeUpgrade' },
  { from: 'scripts/research', to: 'scripts/research', kind: 'dir', key: 'research' },
  { from: 'docs/auto-envelope.template.md', to: 'docs/auto-envelope.template.md', kind: 'file', key: 'envelope', additive: true },
  { from: 'docs/AUTONOMY.md', to: 'docs/AUTONOMY.md', kind: 'file', key: 'autonomy', additive: true },
  { from: 'docs/audit-ledger.md', to: 'docs/audit-ledger.md', kind: 'file', key: 'ledger', additive: true },
];

// All files under a directory, relative to it.
const walk = (base, rel = '') => {
  const out = [];
  for (const e of fs.readdirSync(path.join(base, rel), { withFileTypes: true })) {
    const r = rel ? path.join(rel, e.name) : e.name;
    if (e.isDirectory()) out.push(...walk(base, r));
    else if (e.isFile()) out.push(r);
  }
  return out;
};

// Top-level entry count (skill dirs, agent files, ...).
const countTop = (dir) => fs.readdirSync(dir, { withFileTypes: true })
  .filter((e) => e.isDirectory() || e.isFile()).length;

const readManifest = (target) => {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(target, MANIFEST), 'utf8'));
    return Array.isArray(parsed.files) ? parsed.files : [];
  } catch (err) {
    return []; // first run or corrupt manifest — nothing to prune
  }
};

const writeManifest = (target, files, source) => {
  fs.writeFileSync(path.join(target, MANIFEST), JSON.stringify({
    at: new Date().toISOString(),
    source: source || { commit: null, dirty: null },
    files,
  }, null, 2) + '\n');
};

export const gitSource = (repo) => {
  try {
    const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: repo, timeout: 5000, encoding: 'utf8' });
    if (!head || head.status !== 0) return { commit: null, dirty: null };
    const commit = (head.stdout || '').trim();
    const status = spawnSync('git', ['status', '--porcelain'], { cwd: repo, timeout: 5000, encoding: 'utf8' });
    let dirty = null;
    if (status && status.status === 0) {
      dirty = (status.stdout || '').trim().length > 0;
    }
    return { commit, dirty };
  } catch (err) {
    return { commit: null, dirty: null };
  }
};

// Remove empty parent dirs left behind by pruning, up to (not including) target.
const pruneEmptyDirs = (dir, target) => {
  let cur = dir;
  while (cur !== target && cur.startsWith(target + path.sep)) {
    try {
      if (fs.readdirSync(cur).length > 0) break;
      fs.rmdirSync(cur);
      cur = path.dirname(cur);
    } catch (err) {
      break;
    }
  }
};

export const installGlobal = ({ repo = repoRoot, target = defaultTarget() } = {}) => {
  const previous = readManifest(target);
  const installed = [];
  const skipped = new Set();
  const summary = { skills: 0, agents: 0, commands: 0, plugin: 0, tui: 0, specCheck: 0, hostEvidence: 0, metricGate: 0, rsiGate: 0, experimentLedger: 0, codeOutline: 0, rotateMuscle: 0, muscleManager: 0, sessionRetro: 0, opencodeUpgrade: 0, research: 0, envelope: 0, autonomy: 0, ledger: 0, pruned: 0 };
  const source = gitSource(repo);

  for (const src of SOURCES) {
    const from = path.join(repo, src.from);
    if (!fs.existsSync(from)) continue;
    if (src.kind === 'file') {
      const dest = path.join(target, src.to);
      if (src.additive) {
        try {
          fs.lstatSync(dest);
          console.log(`${src.to} already present, skipped`);
          skipped.add(src.to);
          continue;
        } catch (err) {
          // missing — install below
        }
      }
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      assertDestNotSymlink(dest, src.to);
      fs.copyFileSync(from, dest);
      installed.push(src.to);
      summary[src.key] = 1;
      continue;
    }
    summary[src.key] = countTop(from);
    for (const rel of walk(from)) {
      const destRel = path.join(src.to, rel);
      const dest = path.join(target, destRel);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      assertDestNotSymlink(dest, destRel);
      fs.copyFileSync(path.join(from, rel), dest);
      installed.push(destRel);
    }
  }

  // Prune only files this installer placed before (manifest), never user files.
  // Containment guard: a corrupt manifest must never delete outside target.
  const installedSet = new Set(installed);
  const targetAbs = path.resolve(target);
  for (const rel of previous) {
    if (skipped.has(rel)) continue;
    if (installedSet.has(rel)) continue;
    const abs = path.resolve(target, rel);
    if (abs !== targetAbs && !abs.startsWith(targetAbs + path.sep)) continue;
    try {
      const st = fs.lstatSync(abs);
      if (st.isFile() && !st.isSymbolicLink()) {
        fs.unlinkSync(abs);
        pruneEmptyDirs(path.dirname(abs), target);
        summary.pruned++;
      }
    } catch (err) {
      // already gone or unreadable — nothing to prune
    }
  }

  // Preserve an active out-of-git runtime MUSCLE pool override across reinstalls.
  try {
    const poolPath = path.join(target, 'muscle-pool.json');
    const st = fs.lstatSync(poolPath);
    if (!st.isSymbolicLink() && st.isFile()) {
      const rt = loadRuntimeMusclePool(process.env, poolPath);
      if (rt && Array.isArray(rt.pins) && rt.pins.length >= 1) {
        const idx = Number.isInteger(rt.active_index) && rt.active_index >= 0 && rt.active_index < rt.pins.length ? rt.active_index : 0;
        const activePin = rt.pins[idx];
        if (activePin) {
          syncInstalledMuscleAgents(target, activePin);
          summary.runtimePin = activePin;
        }
      } else {
        summary.runtimePoolInvalid = true;
        console.warn(`[sdlc-lean] WARNING: ${poolPath} failed validation and was ignored; installed MUSCLE agents reset to static POOL pin`);
      }
    }
  } catch (err) {
    if (!err || err.code !== 'ENOENT') {
      // fail-open: preserve install if runtime pool is missing or unreadable
    }
  }

  writeManifest(target, installed, source);
  summary.commit = source.commit;
  summary.dirty = source.dirty;
  return summary;
};

// --- CLI ---------------------------------------------------------------------
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const ti = args.indexOf('--target');
  const target = ti >= 0 ? path.resolve(args[ti + 1] || '') : defaultTarget();
  try {
    const s = installGlobal({ target });
    console.log(`sdlc-lean -> ${target}`);
    const commitShort = s.commit ? String(s.commit).slice(0, 12) : 'unknown';
    const dirtySuffix = s.dirty === true ? ' (dirty working tree — commit and reinstall)' : (s.dirty === false ? ' (clean)' : '');
    console.log(`  source: ${commitShort}${dirtySuffix}`);
    const pinSuffix = s.runtimePin ? ` · runtime-pin ${s.runtimePin}` : '';
    console.log(`  skills ${s.skills} · agents ${s.agents} · commands ${s.commands} · plugin ${s.plugin ? 'yes' : 'no'} · tui ${s.tui} · spec-check ${s.specCheck ? 'yes' : 'no'} · host-evidence ${s.hostEvidence ? 'yes' : 'no'} · metric-gate ${s.metricGate ? 'yes' : 'no'} · rsi-gate ${s.rsiGate ? 'yes' : 'no'} · experiment-ledger ${s.experimentLedger ? 'yes' : 'no'} · code-outline ${s.codeOutline ? 'yes' : 'no'} · rotate-muscle ${s.rotateMuscle ? 'yes' : 'no'} · muscle-manager ${s.muscleManager ? 'yes' : 'no'} · session-retro ${s.sessionRetro ? 'yes' : 'no'} · opencode-upgrade ${s.opencodeUpgrade ? 'yes' : 'no'} · research ${s.research} · envelope ${s.envelope ? 'yes' : 'no'} · autonomy ${s.autonomy ? 'yes' : 'no'} · ledger ${s.ledger ? 'yes' : 'no'} · pruned ${s.pruned}${pinSuffix}`);
    console.log('restart OpenCode to pick up changes');
  } catch (err) {
    console.error(`[sdlc-lean] install failed: ${err.message}`);
    process.exit(1);
  }
}
