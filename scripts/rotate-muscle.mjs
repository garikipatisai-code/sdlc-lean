#!/usr/bin/env node
/**
 * Standalone runtime MUSCLE pool rotator & installed-agent frontmatter syncer.
 *
 * Zero dependencies (Node builtins only). Works from both layouts:
 * - global install: ~/.config/opencode/scripts/rotate-muscle.mjs -> ../plugins/sdlc-lean.js
 * - repo checkout:  scripts/rotate-muscle.mjs -> ../.opencode/plugins/sdlc-lean.js
 *
 * Usage:
 *   node ~/.config/opencode/scripts/rotate-muscle.mjs [--root <repo>] [--failed <id>] [--dry-run] [--json]
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const MUSCLE_AGENT_FILES = Object.freeze([
  'explorer.md',
  'implementer.md',
  'test-writer.md',
  'debugger.md',
  'verifier.md',
]);

const DEFAULT_MAX_BYTES = 16384;
const O_NOFOLLOW = fs.constants.O_NOFOLLOW ?? 0;

const loadPlugin = async () => {
  const candidates = [
    path.resolve(import.meta.dirname, '..', 'plugins', 'sdlc-lean.js'),
    path.resolve(import.meta.dirname, '..', '.opencode', 'plugins', 'sdlc-lean.js'),
  ];
  let lastErr;
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) {
        return await import(pathToFileURL(candidate).href);
      }
    } catch (err) {
      lastErr = err;
    }
  }
  throw new Error(`Cannot locate sdlc-lean.js plugin${lastErr ? `: ${lastErr.message}` : ''}`);
};

const writeFileAtomicNoFollow = (targetPath, buf, mode, tmpPrefix) => {
  const dir = path.dirname(targetPath);
  const tmpPath = path.join(dir, `${tmpPrefix}-${process.pid}-${crypto.randomBytes(6).toString('hex')}`);
  let fd;
  let wroteTmp = false;
  try {
    fd = fs.openSync(tmpPath, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | O_NOFOLLOW, mode);
    wroteTmp = true;
    let off = 0;
    while (off < buf.length) {
      off += fs.writeSync(fd, buf, off, buf.length - off);
    }
    fs.closeSync(fd);
    fd = undefined;
    try {
      const dst = fs.lstatSync(targetPath);
      if (dst.isSymbolicLink() || !dst.isFile()) {
        throw new Error(`Refusing symlinked or non-regular destination: ${targetPath}`);
      }
    } catch (err) {
      if (!err || err.code !== 'ENOENT') throw err;
    }
    fs.renameSync(tmpPath, targetPath);
    wroteTmp = false;
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch { /* already closed */ }
    }
    if (wroteTmp) {
      try { fs.unlinkSync(tmpPath); } catch { /* best effort */ }
    }
  }
};

/**
 * Atomically write muscle-pool.json with O_NOFOLLOW, regular-file checks, and 0o600 mode.
 */
export const writeRuntimePoolAtomic = (poolPath, payloadObj, maxBytes = DEFAULT_MAX_BYTES) => {
  if (!poolPath || !path.isAbsolute(poolPath)) {
    throw new Error('Invalid runtime pool path (check XDG_CONFIG_HOME is absolute)');
  }
  const payload = Buffer.from(JSON.stringify(payloadObj, null, 2) + '\n', 'utf8');
  if (payload.length > maxBytes) {
    throw new Error(`Runtime pool exceeds ${maxBytes} bytes`);
  }
  const dir = path.dirname(poolPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  const dirSt = fs.lstatSync(dir);
  if (dirSt.isSymbolicLink() || !dirSt.isDirectory()) {
    throw new Error(`Refusing symlinked or non-directory runtime pool dir: ${dir}`);
  }
  try {
    const existing = fs.lstatSync(poolPath);
    if (existing.isSymbolicLink() || !existing.isFile()) {
      throw new Error(`Refusing symlinked or non-regular runtime pool target: ${poolPath}`);
    }
  } catch (err) {
    if (!err || err.code !== 'ENOENT') throw err;
  }
  writeFileAtomicNoFollow(poolPath, payload, 0o600, '.muscle-pool.tmp');
};

const readRegularFileNoFollow = (filePath) => {
  const st = fs.lstatSync(filePath);
  if (st.isSymbolicLink() || !st.isFile()) {
    throw new Error(`Refusing symlinked or non-regular file: ${filePath}`);
  }
  let fd;
  try {
    fd = fs.openSync(filePath, fs.constants.O_RDONLY | O_NOFOLLOW);
    const fst = fs.fstatSync(fd);
    if (!fst.isFile()) {
      throw new Error(`Refusing non-regular file: ${filePath}`);
    }
    return { text: fs.readFileSync(fd, 'utf8'), mode: fst.mode & 0o777 };
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch { /* already closed */ }
    }
  }
};

const readModelFromAgent = (agentPath) => {
  try {
    const { text } = readRegularFileNoFollow(agentPath);
    const fmMatch = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (!fmMatch) return null;
    const modelMatch = fmMatch[1].match(/^model:\s*(\S+)$/m);
    return modelMatch ? modelMatch[1] : null;
  } catch (err) {
    if (err && err.code === 'ENOENT') return null;
    throw err;
  }
};

/**
 * Sync the `model:` frontmatter pin across installed MUSCLE agents in `<cfgDir>/agents/*.md`.
 * Never modifies tracked git files. Symlink-safe (lstat + O_NOFOLLOW + atomic rename).
 */
export const syncInstalledMuscleAgents = (cfgDir, activePin) => {
  if (typeof cfgDir !== 'string' || cfgDir.trim() === '' || !path.isAbsolute(cfgDir)) {
    throw new Error(`syncInstalledMuscleAgents requires an absolute cfgDir: ${cfgDir}`);
  }
  if (typeof activePin !== 'string' || activePin.trim() === '' || /\s/.test(activePin.trim())) {
    throw new Error(`syncInstalledMuscleAgents requires a valid activePin: ${activePin}`);
  }
  const pin = activePin.trim();
  const agentsDir = path.join(cfgDir, 'agents');
  let dirSt;
  try {
    dirSt = fs.lstatSync(agentsDir);
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return { updated: [], skipped: true };
    }
    throw err;
  }
  if (dirSt.isSymbolicLink() || !dirSt.isDirectory()) {
    throw new Error(`Refusing symlinked or non-directory agents dir: ${agentsDir}`);
  }

  // Validate and compute all edits in memory before touching disk.
  const planned = [];
  for (const file of MUSCLE_AGENT_FILES) {
    const target = path.join(agentsDir, file);
    let content;
    try {
      content = readRegularFileNoFollow(target);
    } catch (err) {
      if (err && err.code === 'ENOENT') continue;
      throw err;
    }
    const fmMatch = content.text.match(/^(---\r?\n)([\s\S]*?)(\r?\n---)/);
    if (!fmMatch) {
      throw new Error(`[${file}] missing YAML frontmatter block`);
    }
    const matches = fmMatch[2].match(/^model:\s*\S+$/gm) || [];
    if (matches.length !== 1) {
      throw new Error(`[${file}] expected 1 frontmatter model: line, found ${matches.length}`);
    }
    const nextFm = fmMatch[2].replace(/^model:\s*\S+$/m, `model: ${pin}`);
    const nextText = fmMatch[1] + nextFm + fmMatch[3] + content.text.slice(fmMatch[0].length);
    planned.push({ file, target, nextText, prevText: content.text, mode: content.mode || 0o644 });
  }

  const updated = [];
  for (const item of planned) {
    if (item.nextText !== item.prevText) {
      writeFileAtomicNoFollow(item.target, Buffer.from(item.nextText, 'utf8'), item.mode, `.${item.file}.tmp`);
    }
    updated.push(item.file);
  }
  return { updated, skipped: false };
};

/**
 * Rotate the active runtime MUSCLE slot to the next healthy (non-cooling) pool entry.
 */
export const rotateRuntimeMuscle = async ({
  root = process.cwd(),
  failedId,
  env = process.env,
  dryRun = false,
} = {}) => {
  const plugin = await loadPlugin();
  const runtimePath = plugin.resolveRuntimePoolPath(env);
  const rt = plugin.loadRuntimeMusclePool(env);
  if (!rt || !runtimePath) {
    return { ok: false, reason: 'no-runtime-pool', runtimePath: runtimePath || null };
  }
  const cfgDir = path.dirname(runtimePath);
  const agentModel = readModelFromAgent(path.join(cfgDir, 'agents', 'implementer.md'));
  const explicitFailed = typeof failedId === 'string' && failedId.trim() !== '' ? failedId.trim() : null;
  const fallbackPin = rt.pins[Number.isInteger(rt.active_index) ? rt.active_index : 0] || rt.pins[0];
  const currentPin = explicitFailed || agentModel || fallbackPin;

  const absRoot = path.resolve(root);
  const currentBare = currentPin.split('#')[0];
  const currentIdx = rt.pins.findIndex((p) => p === currentPin || p.split('#')[0] === currentBare);
  const rtForSelect = {
    ...rt,
    active_index: currentIdx >= 0 ? currentIdx : rt.pins.length - 1,
  };
  const state = plugin.loadMuscleState(env);
  const nextPin = plugin.selectBestMuscleSlot(rtForSelect, state, {
    excludeId: currentPin,
    cooldownDir: path.join(absRoot, '.sdlc'),
  })?.pin ?? null;
  if (!nextPin) {
    return { ok: false, reason: 'all-cooling', currentPin, nextPin: null, runtimePath };
  }

  const nextIndex = rt.pins.indexOf(nextPin);
  let syncedAgents = { updated: [], skipped: true };
  if (!dryRun) {
    syncedAgents = syncInstalledMuscleAgents(cfgDir, nextPin);
    const updatedRecord = {
      schema: rt.schema,
      updated_at: rt.updated_at || new Date().toISOString(),
      active_index: nextIndex >= 0 ? nextIndex : 0,
      rotated_at: new Date().toISOString(),
      ...(rt.auto_rotate_on_429 === true ? { auto_rotate_on_429: true } : {}),
      slots: rt.slots,
    };
    writeRuntimePoolAtomic(runtimePath, updatedRecord, plugin.RUNTIME_POOL_MAX_BYTES);
  }

  return {
    ok: true,
    currentPin,
    nextPin,
    dryRun: Boolean(dryRun),
    runtimePath,
    syncedAgents,
  };
};

const parseCliArgs = (argv) => {
  const opts = {
    root: process.cwd(),
    failedId: undefined,
    dryRun: false,
    json: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--root') {
      const val = argv[++i];
      if (!val) throw new Error('--root requires a directory');
      opts.root = path.resolve(val);
    } else if (arg === '--failed') {
      const val = argv[++i];
      if (!val) throw new Error('--failed requires a model id');
      opts.failedId = val;
    } else if (arg === '--dry-run') {
      opts.dryRun = true;
    } else if (arg === '--json') {
      opts.json = true;
    } else if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return opts;
};

const printHelp = () => {
  console.log(
    [
      'Usage: node ~/.config/opencode/scripts/rotate-muscle.mjs [options]',
      '',
      'Options:',
      '  --root <repo>    Repository root holding .sdlc/cooldowns.jsonl (default: cwd)',
      '  --failed <id>    Treat <id> as the failed/current pin instead of reading implementer.md',
      '  --dry-run        Print the next healthy slot without modifying files',
      '  --json           Emit JSON result',
    ].join('\n'),
  );
};

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  try {
    const cli = parseCliArgs(process.argv.slice(2));
    if (cli.help) {
      printHelp();
      process.exit(0);
    }
    const res = await rotateRuntimeMuscle({
      root: cli.root,
      failedId: cli.failedId,
      dryRun: cli.dryRun,
    });
    if (cli.json) {
      console.log(JSON.stringify(res));
    } else if (res.ok) {
      console.log(`${res.dryRun ? 'dry-run: ' : ''}rotated: ${res.currentPin} -> ${res.nextPin}`);
    } else if (res.reason === 'no-runtime-pool') {
      console.error(
        'no runtime muscle-pool.json found; bootstrap with: npm run switch:muscle -- --runtime --pool <s1>,<s2>[,...] --probe-file <probe.json>',
      );
    } else {
      console.error('all free MUSCLE slots cooling — escalate (never auto-paid)');
    }
    if (res.ok) process.exit(0);
    process.exit(res.reason === 'no-runtime-pool' ? 2 : 1);
  } catch (err) {
    console.error(`[rotate-muscle] ERROR: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(2);
  }
}
