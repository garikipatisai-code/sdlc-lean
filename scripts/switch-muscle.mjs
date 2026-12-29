#!/usr/bin/env node
/**
 * Single-command MUSCLE pin switcher for sdlc-lean.
 *
 * Validates `<account>/<model>#<variant>`, enforces the fail-closed cheap probe
 * gate (`cost 0/0`, `tool_call`, caps proven), atomically rewrites the 9 runtime
 * and agent files, and runs `npm run verify` (and optionally `npm run install:global`).
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import {
  MUSCLE_AGENT_FILES,
  rotateRuntimeMuscle,
  syncInstalledMuscleAgents,
  writeRuntimePoolAtomic,
} from './rotate-muscle.mjs';
import {
  ACCOUNTS,
  FREE_MUSCLE_RE,
  POOL,
  RUNTIME_POOL_MAX_BYTES,
  RUNTIME_POOL_MAX_SLOTS,
  RUNTIME_POOL_SCHEMA,
  isQualifiedModelId,
  isDeniedModel,
  isSecretLike,
  loadRuntimeMusclePool,
  resolveEffectivePool,
  resolveRuntimePoolPath,
} from '../.opencode/plugins/sdlc-lean.js';

export { MUSCLE_AGENT_FILES, syncInstalledMuscleAgents };

const DEFAULT_ROOT = path.resolve(import.meta.dirname, '..');

const TARGET_FILES = Object.freeze([
  '.opencode/plugins/sdlc-lean.js',
  'scripts/research/phase.mjs',
  'eval/lib/free-models.mjs',
  '.opencode/agents/explorer.md',
  '.opencode/agents/implementer.md',
  '.opencode/agents/test-writer.md',
  '.opencode/agents/debugger.md',
  '.opencode/agents/verifier.md',
  '.opencode/agents/orchestrator.md',
]);

const VARIANT_RE = /^[A-Za-z0-9_-]+$/;
const PROBE_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * Replace `expectedCount` matches of `regex` in `text`, throwing if count mismatches.
 */
const replaceChecked = (text, regex, replacer, expectedCount, fileLabel, anchorDesc) => {
  const globalFlags = regex.flags.includes('g') ? regex.flags : `${regex.flags}g`;
  const countMatches = text.match(new RegExp(regex.source, globalFlags)) || [];
  if (countMatches.length !== expectedCount) {
    throw new Error(
      `[${fileLabel}] expected ${expectedCount} match(es) for ${anchorDesc}, found ${countMatches.length}`,
    );
  }
  return text.replace(regex, replacer);
};

/**
 * Parse and safety-validate a MUSCLE pin spec `<account>/<id>` or `<account>/<id>#<variant>`.
 * Variant is optional; when omitted/empty the pin is bare (no `#variant`).
 */
export const parseMuscleSpec = (rawSpec, rawVariants = '') => {
  if (typeof rawSpec !== 'string' || rawSpec.trim() === '') {
    throw new Error('Invalid MUSCLE spec: non-empty <account>/<id> or <account>/<id>#<variant> required');
  }
  const trimmed = rawSpec.trim();
  if (/\s/.test(trimmed)) {
    throw new Error(`Invalid MUSCLE spec: whitespace not allowed (${trimmed})`);
  }
  if (isSecretLike(trimmed)) {
    throw new Error('Refusing secret-like token in MUSCLE spec');
  }

  const hashParts = trimmed.split('#');
  if (hashParts.length > 2 || !hashParts[0]) {
    throw new Error(`Invalid MUSCLE spec: expected <account>/<id> or <account>/<id>#<variant> (${trimmed})`);
  }
  const bareId = hashParts[0];
  const variant = hashParts.length === 2 ? hashParts[1] : '';
  if (variant !== '' && !VARIANT_RE.test(variant)) {
    throw new Error(`Invalid MUSCLE variant: ${variant}`);
  }

  const slash = bareId.indexOf('/');
  if (slash <= 0 || slash === bareId.length - 1 || bareId.includes('//')) {
    throw new Error(`Invalid MUSCLE model id: expected <account>/<model> (${bareId})`);
  }
  const account = bareId.slice(0, slash);
  if (!ACCOUNTS.includes(account)) {
    throw new Error(`Account not-allowed for MUSCLE pin: ${account}`);
  }
  if (isDeniedModel(bareId)) {
    throw new Error(`Denied MUSCLE model: ${bareId}`);
  }
  if (!isQualifiedModelId(bareId) || !FREE_MUSCLE_RE.test(bareId)) {
    throw new Error(`Invalid or non-free MUSCLE model id (opencode-go/*-(free|contributor), console-openrouter2?/*:free, console-nvidia/nvidia/nemotron-*, or console-orcarouter/*/*-free required): ${bareId}`);
  }

  let variants = variant;
  if (typeof rawVariants === 'string' && rawVariants.trim() !== '') {
    const cleanVariants = rawVariants.trim();
    if (/\s/.test(cleanVariants)) {
      throw new Error(`Invalid variants list (whitespace not allowed): ${cleanVariants}`);
    }
    const list = cleanVariants.split('|').map((v) => v.trim());
    if (list.some((v) => v !== '' && !VARIANT_RE.test(v))) {
      throw new Error(`Invalid variant token in variants list: ${cleanVariants}`);
    }
    if (!list.includes(variant)) {
      throw new Error(`Variants list (${cleanVariants}) must include pinned variant (${variant})`);
    }
    variants = list.join('|');
  }

  return {
    bareId,
    account,
    variant,
    variants,
    pin: variant ? `${bareId}#${variant}` : bareId,
  };
};

const rewritePlugin = (text, { bareId, variant, variants }, fileLabel) => {
  let out = replaceChecked(
    text,
    /(\/\/ == the single MUSCLE link ')[^']+('\.)/,
    `$1${bareId}$2`,
    1,
    fileLabel,
    'CROSS-PIN link comment',
  );
  out = replaceChecked(
    out,
    /(export const POOL = Object\.freeze\(\[')[^']+('\]\);)/,
    `$1${bareId}$2`,
    1,
    fileLabel,
    'POOL export',
  );
  out = replaceChecked(
    out,
    /(export const MUSCLE_VARIANT = ')[^']*(';)/,
    `$1${variant}$2`,
    1,
    fileLabel,
    'MUSCLE_VARIANT export',
  );
  out = replaceChecked(
    out,
    /(export const MUSCLE_VARIANTS = ')[^']*(';)/,
    `$1${variants}$2`,
    1,
    fileLabel,
    'MUSCLE_VARIANTS export',
  );
  out = replaceChecked(
    out,
    /(\/\/ MUSCLE pin: POOL is a single link \()[^)]+(\)\. On)/,
    `$1${bareId}$2`,
    1,
    fileLabel,
    'POOL doc comment',
  );
  return out;
};

const rewritePhase = (text, { bareId, variant, variants }, fileLabel) => {
  let out = replaceChecked(
    text,
    /(\/\/ == the single MUSCLE link ')[^']+('\. QUOTA_DENYLIST)/,
    `$1${bareId}$2`,
    1,
    fileLabel,
    'CROSS-PIN link comment',
  );
  out = replaceChecked(
    out,
    /(export const QUOTA_POOL = Object\.freeze\(\[')[^']+('\]\);)/,
    `$1${bareId}$2`,
    1,
    fileLabel,
    'QUOTA_POOL export',
  );
  out = replaceChecked(
    out,
    /(export const QUOTA_MUSCLE_VARIANT = ')[^']*(';)/,
    `$1${variant}$2`,
    1,
    fileLabel,
    'QUOTA_MUSCLE_VARIANT export',
  );
  out = replaceChecked(
    out,
    /(export const QUOTA_MUSCLE_VARIANTS = ')[^']*(';)/,
    `$1${variants}$2`,
    1,
    fileLabel,
    'QUOTA_MUSCLE_VARIANTS export',
  );
  return out;
};

const rewriteFreeModels = (text, { bareId, variant, variants }, fileLabel) => {
  let out = replaceChecked(
    text,
    /(\/\/ QUOTA_POOL == the single MUSCLE link ')[^']+('\. No)/,
    `$1${bareId}$2`,
    1,
    fileLabel,
    'CROSS-PIN link comment',
  );
  out = replaceChecked(
    out,
    /(export const FALLBACK_TRIO = Object\.freeze\(\[')[^']+('\]\);)/,
    `$1${bareId}$2`,
    1,
    fileLabel,
    'FALLBACK_TRIO export',
  );
  out = replaceChecked(
    out,
    /(export const MUSCLE_VARIANT = ')[^']*(';)/,
    `$1${variant}$2`,
    1,
    fileLabel,
    'MUSCLE_VARIANT export',
  );
  out = replaceChecked(
    out,
    /(export const MUSCLE_VARIANTS = ')[^']*(';)/,
    `$1${variants}$2`,
    1,
    fileLabel,
    'MUSCLE_VARIANTS export',
  );
  return out;
};

const rewriteAgentFrontmatter = (text, { pin }, fileLabel) =>
  replaceChecked(text, /^(model:\s*)\S+$/m, `$1${pin}`, 1, fileLabel, 'agent frontmatter model');

const rewriteOrchestrator = (text, { bareId, variant, variants, pin }, fileLabel) => {
  const effortLine = variant
    ? `- **MUSCLE** — \`${variant}\` reasoning effort: \`${pin}\` (model variants \`${variants}\`).`
    : `- **MUSCLE** — variant-less (bare): \`${pin}\` (no \`#variant\`; cost 0/0).`;
  const modelLine = variant
    ? `Model: \`${pin}\` (variants\n  \`${variants}\`; cost 0/0).`
    : `Model: \`${pin}\` (variant-less;\n  cost 0/0).`;
  const hardshipLine = variant
    ? `MUSCLE is already pinned at \`#${variant}\`, so hardship escalates the TASK to BRAIN instead of the effort knob.`
    : `MUSCLE is variant-less (bare pin), so hardship escalates the TASK to BRAIN instead of an effort knob.`;

  let out = replaceChecked(
    text,
    /(exactly one free link:\s*`)[^`]+(`)/,
    `$1${bareId}$2`,
    1,
    fileLabel,
    'Pool single free link',
  );
  out = replaceChecked(
    out,
    /(the only eligible free model is\s*`)[^`]+(`)/,
    `$1${bareId}$2`,
    1,
    fileLabel,
    'Selection allowlist free model',
  );
  out = replaceChecked(
    out,
    /(MUSCLE workers pin\s*\r?\n`model:\s*)[^`]+(`)/,
    `$1${pin}$2`,
    1,
    fileLabel,
    'MUSCLE workers pin line',
  );
  out = replaceChecked(
    out,
    /(MUSCLE pin only \(`)[^`]+(`[^)]*\))/,
    `$1${pin}\`${variant ? ')' : ', variant-less)'}`,
    1,
    fileLabel,
    'MUSCLE pin only clause',
  );
  out = replaceChecked(
    out,
    /Model:\s*`[^`]+`\s*\((?:variants\s*\r?\n\s*`[^`]+`;?|variant-less;?\s*\r?\n\s*)\s*cost 0\/0\)\./,
    `${modelLine}`,
    1,
    fileLabel,
    'Tier MUSCLE summary line',
  );
  out = replaceChecked(
    out,
    /(\|\s*(?:explorer \(maps\)|implementer|test-writer|debugger|verifier)\s*\|\s*MUSCLE\s*\|\s*`)[^`]+(`\s*\(single free link)/g,
    `$1${pin}$2`,
    5,
    fileLabel,
    'Agent routing table MUSCLE rows',
  );
  out = replaceChecked(
    out,
    /MUSCLE (?:is already pinned at `#[^`]+`|is variant-less \(bare pin\)), so hardship escalates the TASK to BRAIN instead of (?:the effort knob|an effort knob)\./,
    hardshipLine,
    1,
    fileLabel,
    'Hardship MUSCLE pinned variant note',
  );
  out = replaceChecked(
    out,
    /- \*\*MUSCLE\*\* — (?:`[^`]+` reasoning effort: `[^`]+` \(model variants `[^`]+`\)|variant-less \(bare\): `[^`]+` \(no `#variant`; cost 0\/0\))\./,
    effortLine,
    1,
    fileLabel,
    'MUSCLE reasoning effort bullet',
  );
  out = replaceChecked(
    out,
    /(MUSCLE pins `)[^`]+(` explicitly)(?: \(variant-less\))?/,
    `$1${pin}$2${variant ? '' : ' (variant-less)'}`,
    1,
    fileLabel,
    'Never max-by-default MUSCLE pin clause',
  );
  out = replaceChecked(
    out,
    /(- MUSCLE dispatches go to `)[^`]+(` —)/,
    `$1${pin}$2`,
    1,
    fileLabel,
    'Dispatch checklist MUSCLE pin',
  );
  return out;
};

const REWRITERS = Object.freeze({
  '.opencode/plugins/sdlc-lean.js': rewritePlugin,
  'scripts/research/phase.mjs': rewritePhase,
  'eval/lib/free-models.mjs': rewriteFreeModels,
  '.opencode/agents/explorer.md': rewriteAgentFrontmatter,
  '.opencode/agents/implementer.md': rewriteAgentFrontmatter,
  '.opencode/agents/test-writer.md': rewriteAgentFrontmatter,
  '.opencode/agents/debugger.md': rewriteAgentFrontmatter,
  '.opencode/agents/verifier.md': rewriteAgentFrontmatter,
  '.opencode/agents/orchestrator.md': rewriteOrchestrator,
});

const runNpmScript = (root, scriptName) => {
  const res = spawnSync('npm', ['run', scriptName], {
    cwd: root,
    stdio: 'inherit',
  });
  if (res.status !== 0) {
    throw new Error(`npm run ${scriptName} failed with exit code ${res.status ?? 1}`);
  }
};

const loadProbeCache = (cachePath) => {
  const abs = path.resolve(cachePath);
  const raw = JSON.parse(fs.readFileSync(abs, 'utf8'));
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Probe cache must be a JSON object with fetched_at and catalog');
  }
  const fetchedMs = Date.parse(String(raw.fetched_at || ''));
  if (!Number.isFinite(fetchedMs)) {
    throw new Error('Probe cache missing valid fetched_at ISO timestamp');
  }
  const ageMs = Date.now() - fetchedMs;
  if (ageMs > PROBE_CACHE_MAX_AGE_MS) {
    throw new Error(`Probe cache is stale (${Math.round(ageMs / 3600000)}h > 24h max)`);
  }
  if (ageMs < -60_000) {
    throw new Error('Probe cache fetched_at is in the future');
  }
  if (!Array.isArray(raw.catalog)) {
    throw new Error('Probe cache must include a catalog array');
  }
  return raw.catalog;
};

/**
 * Switch the canonical MUSCLE pin across runtime modules and agent files,
 * OR write an out-of-git runtime pool override when `options.runtime` is true.
 */
export const switchMuscle = async (options = {}) => {
  const root = path.resolve(options.root || DEFAULT_ROOT);
  const env = options.env && typeof options.env === 'object' ? options.env : process.env;

  if (options.pool !== undefined && options.pool !== '' && !options.runtime) {
    throw new Error('--pool requires --runtime (tracked single-pin files only hold 1 slot)');
  }

  if (options.runtime) {
    const rawList = options.pool !== undefined && options.pool !== ''
      ? String(options.pool).split(',')
      : [options.spec];
    if (rawList.length < 1 || rawList.length > RUNTIME_POOL_MAX_SLOTS) {
      throw new Error(`Runtime pool requires 1-${RUNTIME_POOL_MAX_SLOTS} slots, got ${rawList.length}`);
    }
    const parsedSlots = [];
    const seenBare = new Set();
    for (const rawItem of rawList) {
      const item = typeof rawItem === 'string' ? rawItem.trim() : '';
      if (!item) throw new Error('Runtime pool contains an empty slot');
      const parsed = parseMuscleSpec(item, rawList.length === 1 ? options.variants : '');
      if (seenBare.has(parsed.bareId)) {
        throw new Error(`Duplicate slot in runtime pool: ${parsed.bareId}`);
      }
      seenBare.add(parsed.bareId);
      parsedSlots.push(parsed);
    }

    const probeCatalog = options.probeData !== undefined
      ? options.probeData
      : (options.probeCache ? loadProbeCache(options.probeCache) : undefined);

    if (!options.skipProbe) {
      const pluginPath = path.join(root, '.opencode/plugins/sdlc-lean.js');
      const targetPlugin = await import(pathToFileURL(pluginPath).href);
      for (const slot of parsedSlots) {
        const probeOpts = { targetId: slot.pin, allowUnpinned: true };
        const probeRes = probeCatalog !== undefined
          ? targetPlugin.probePinnedModel(probeCatalog, probeOpts)
          : await targetPlugin.runCheapProbeGate(options.fetchFn || globalThis.fetch, probeOpts);
        if (
          !probeRes
          || !probeRes.ok
          || !probeRes.allowed
          || !probeRes.costZero
          || !probeRes.toolCall
          || !probeRes.capsProven
        ) {
          throw new Error(
            `Probe gate failed (fail-closed) for ${slot.pin}: ${probeRes?.reason || 'unproven'}`,
          );
        }
      }
    }

    const runtimePath = resolveRuntimePoolPath(env);
    if (!runtimePath) {
      throw new Error('Cannot resolve runtime pool path (XDG_CONFIG_HOME must be absolute)');
    }
    const existingRt = loadRuntimeMusclePool(env);
    const prevById = new Map((existingRt?.slots || []).map((slot) => [slot.id, slot]));
    const autoRotate = typeof options.autoRotate === 'boolean'
      ? options.autoRotate
      : (existingRt?.auto_rotate_on_429 === true);
    const record = {
      schema: RUNTIME_POOL_SCHEMA,
      updated_at: new Date().toISOString(),
      active_index: 0,
      ...(autoRotate ? { auto_rotate_on_429: true } : {}),
      slots: parsedSlots.map((s) => {
        const prev = prevById.get(s.bareId);
        return {
          id: s.bareId,
          variant: s.variant,
          variants: s.variants,
          probe_ok: true,
          ...(options.skipProbe ? { probe_skipped: true } : {}),
          ...(prev && prev.tier !== undefined ? { tier: prev.tier } : {}),
          ...(prev && prev.reset_utc_hour !== undefined ? { reset_utc_hour: prev.reset_utc_hour } : {}),
          ...(prev && prev.reset_mode !== undefined ? { reset_mode: prev.reset_mode } : {}),
          ...(prev && prev.daily_cap !== undefined ? { daily_cap: prev.daily_cap } : {}),
        };
      }),
    };
    let syncedAgents = { updated: [], skipped: true };
    if (!options.dryRun) {
      writeRuntimePoolAtomic(runtimePath, record, RUNTIME_POOL_MAX_BYTES);
      if (options.syncAgents !== false) {
        syncedAgents = syncInstalledMuscleAgents(path.dirname(runtimePath), parsedSlots[0].pin);
      }
    }
    return {
      runtime: true,
      dryRun: Boolean(options.dryRun),
      runtimePath,
      pins: parsedSlots.map((s) => s.pin),
      slots: record.slots,
      syncedAgents,
      files: [],
    };
  }

  const parsed = parseMuscleSpec(options.spec, options.variants);
  const probeCatalog = options.probeData !== undefined
    ? options.probeData
    : (options.probeCache ? loadProbeCache(options.probeCache) : undefined);

  if (!options.skipProbe) {
    const pluginPath = path.join(root, '.opencode/plugins/sdlc-lean.js');
    const targetPlugin = await import(pathToFileURL(pluginPath).href);
    const probeOpts = { targetId: parsed.pin, allowUnpinned: true };
    const probeRes = probeCatalog !== undefined
      ? targetPlugin.probePinnedModel(probeCatalog, probeOpts)
      : await targetPlugin.runCheapProbeGate(options.fetchFn || globalThis.fetch, probeOpts);

    if (
      !probeRes ||
      !probeRes.ok ||
      !probeRes.allowed ||
      !probeRes.costZero ||
      !probeRes.toolCall ||
      !probeRes.capsProven
    ) {
      throw new Error(
        `Probe gate failed (fail-closed) for ${parsed.pin}: ${probeRes?.reason || 'unproven'}`,
      );
    }
  }

  // Compute all target updates in memory before writing anything to disk.
  const updates = [];
  for (const relPath of TARGET_FILES) {
    const absPath = path.join(root, relPath);
    if (!fs.existsSync(absPath)) {
      throw new Error(`Required MUSCLE target file missing: ${relPath}`);
    }
    const before = fs.readFileSync(absPath, 'utf8');
    const after = REWRITERS[relPath](before, parsed, relPath);
    updates.push({ relPath, absPath, after });
  }

  if (!options.dryRun) {
    for (const { absPath, after } of updates) {
      fs.writeFileSync(absPath, after, 'utf8');
    }
    if (options.verify !== false) {
      runNpmScript(root, 'verify');
    }
    if (options.install === true) {
      runNpmScript(root, 'install:global');
    }
  }

  return {
    ...parsed,
    dryRun: Boolean(options.dryRun),
    files: updates.map((u) => u.relPath),
  };
};

const parseCliArgs = (argv) => {
  const opts = {
    spec: '',
    variants: '',
    probeData: undefined,
    probeCache: '',
    skipProbe: false,
    dryRun: false,
    verify: true,
    install: false,
    runtime: false,
    syncAgents: true,
    autoRotate: undefined,
    rotate: false,
    pool: '',
    printEffective: false,
    root: DEFAULT_ROOT,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--variants') {
      opts.variants = argv[++i] ?? '';
    } else if (arg === '--probe-file') {
      const file = argv[++i];
      if (!file) throw new Error('--probe-file requires a path');
      opts.probeData = JSON.parse(fs.readFileSync(path.resolve(file), 'utf8'));
    } else if (arg === '--probe-cache') {
      const file = argv[++i];
      if (!file) throw new Error('--probe-cache requires a path');
      opts.probeCache = file;
    } else if (arg === '--pool') {
      const poolArg = argv[++i];
      if (!poolArg) throw new Error(`--pool requires 1-${RUNTIME_POOL_MAX_SLOTS} comma-separated specs`);
      opts.pool = poolArg;
    } else if (arg === '--runtime') {
      opts.runtime = true;
    } else if (arg === '--auto-rotate') {
      opts.autoRotate = true;
    } else if (arg === '--no-auto-rotate') {
      opts.autoRotate = false;
    } else if (arg === '--no-sync-agents') {
      opts.syncAgents = false;
    } else if (arg === '--rotate' || arg === '--next') {
      opts.rotate = true;
    } else if (arg === '--print-effective') {
      opts.printEffective = true;
    } else if (arg === '--live-probe') {
      opts.skipProbe = false;
    } else if (arg === '--skip-probe') {
      opts.skipProbe = true;
    } else if (arg === '--dry-run') {
      opts.dryRun = true;
    } else if (arg === '--no-verify') {
      opts.verify = false;
    } else if (arg === '--install') {
      opts.install = true;
    } else if (arg === '--root') {
      opts.root = path.resolve(argv[++i] ?? '');
    } else if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else if (!arg.startsWith('-') && !opts.spec) {
      opts.spec = arg;
    } else {
      throw new Error(`Unknown or duplicate argument: ${arg}`);
    }
  }
  return opts;
};

const printHelp = () => {
  console.log(
    [
      'Usage: node scripts/switch-muscle.mjs <account>/<id>[#variant] [options]',
      '       node scripts/switch-muscle.mjs --runtime --pool <s1>[,<s2>,...] [options]',
      '       node scripts/switch-muscle.mjs --rotate [--root <dir>] [--dry-run]',
      '       node scripts/switch-muscle.mjs --print-effective',
      '',
      'Options:',
      '  --variants <v1|v2>   Pipe-separated variants including <variant>',
      '  --runtime            Write out-of-git ~/.config/opencode/muscle-pool.json (0o600)',
      '  --auto-rotate        Set auto_rotate_on_429: true on --runtime (preserved by default)',
      '  --no-auto-rotate     Clear auto_rotate_on_429 on --runtime',
      '  --no-sync-agents     Skip syncing ~/.config/opencode/agents/*.md during --runtime',
      '  --rotate, --next     Rotate active runtime slot to next healthy pool entry',
      `  --pool <s1,s2,...>   1-${RUNTIME_POOL_MAX_SLOTS} comma-separated free MUSCLE specs (requires --runtime)`,
      '  --probe-cache <path> Local JSON { fetched_at, catalog } (<=24h old)',
      '  --print-effective    Print active effective MUSCLE pool and exit',
      '  --probe-file <path>  Validate against local JSON probe catalog/entry',
      '  --live-probe         Run live free probe gate (default when no --probe-file)',
      '  --skip-probe         Skip probe gate (unsafe; warns before editing)',
      '  --dry-run            Validate + preview without writing files',
      '  --no-verify          Skip `npm run verify` after writing',
      '  --install            Run `npm run install:global` after verify',
      '  --root <dir>         Target repository root',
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
    if (cli.printEffective) {
      const runtimePath = resolveRuntimePoolPath(process.env);
      const rt = loadRuntimeMusclePool(process.env);
      const pins = resolveEffectivePool(POOL, process.env);
      console.log(JSON.stringify({ source: rt ? 'runtime' : 'static', path: runtimePath || null, pins }));
      process.exit(0);
    }
    if (cli.rotate) {
      const res = await rotateRuntimeMuscle({ root: cli.root, dryRun: cli.dryRun });
      if (res.ok) {
        console.log(`${res.dryRun ? 'dry-run: ' : ''}rotated: ${res.currentPin} -> ${res.nextPin}`);
        process.exit(0);
      }
      if (res.reason === 'no-runtime-pool') {
        console.error(
          'no runtime muscle-pool.json found; bootstrap with: npm run switch:muscle -- --runtime --pool <s1>,<s2>[,...] --probe-file <probe.json>',
        );
        process.exit(2);
      }
      console.error('all free MUSCLE slots cooling — escalate (never auto-paid)');
      process.exit(1);
    }
    if (!cli.spec && !cli.pool) {
      printHelp();
      process.exit(1);
    }
    if (cli.skipProbe) {
      console.warn('[switch-muscle] WARNING: --skip-probe used; capability probe skipped.');
    }
    const result = await switchMuscle(cli);
    if (result.runtime) {
      console.log(
        `[switch-muscle] runtime ${result.dryRun ? 'dry-run OK' : 'updated'}: ${result.pins.join(', ')} -> ${result.runtimePath}`,
      );
    } else {
      console.log(
        `[switch-muscle] ${result.dryRun ? 'dry-run OK' : 'switched'}: ${result.pin} (variants ${result.variants}) across ${result.files.length} files`,
      );
    }
  } catch (err) {
    console.error(`[switch-muscle] ERROR: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
