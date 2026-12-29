// V2-native brain contract tests (node --test, no harness needed).
// Covers the persisted prompt hook, location-first project roots, the active
// gate summary, strict safety guards, and the docs contract. RED first: the
// Task 1 tests encode AC1-AC3, AC5, AC8, and AC10 before the plugin changes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { pathToFileURL } from 'url';

// Isolate the activation status file before importing the plugin.
process.env.XDG_STATE_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-lean-v2-state-'));

const repoRoot = path.resolve(import.meta.dirname, '../..');
const pluginURL = pathToFileURL(path.join(repoRoot, '.opencode', 'plugins', 'sdlc-lean.js')).href;
const specURL = pathToFileURL(path.join(repoRoot, 'scripts', 'spec-check.mjs')).href;
const plugin = await import(pluginURL);
const spec = await import(specURL);

const PLAN = 'docs/plans/plan.md';
const SPEC = 'docs/specs/spec.md';

const planText = ({
  spec: specRel = SPEC,
  status = 'approved',
  files = ['src/app.js'],
  allow = ['docs/debt-ledger.md'],
} = {}) => `---
spec: ${specRel}
status: ${status}
approved_by: plan-author
approved_at: 2026-10-30T00:00:00Z
files:
${files.map((f) => `  - ${f}`).join('\n')}
allow:
${allow.map((f) => `  - ${f}`).join('\n')}
---

# Plan

| # | Task | Verify |
|---|---|---|
| 1 | Fixture task | node --version |
`;

const makeRoot = ({ files, allow } = {}) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-lean-v2-'));
  fs.mkdirSync(path.join(root, 'docs', 'specs'), { recursive: true });
  fs.mkdirSync(path.join(root, 'docs', 'plans'), { recursive: true });
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.writeFileSync(path.join(root, 'docs', 'specs', 'spec.md'), '# Spec\n');
  fs.writeFileSync(path.join(root, 'docs', 'plans', 'plan.md'), planText({ files, allow }));
  fs.writeFileSync(path.join(root, 'src', 'app.js'), '// app\n');
  fs.writeFileSync(path.join(root, 'docs', 'debt-ledger.md'), '# Debt ledger\n');
  return root;
};

const tempRoot = (t, options) => {
  const root = makeRoot(options);
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
};

// Activate the real contract: buildGate/writeGate from scripts/spec-check.mjs.
const activate = (root) => {
  const gate = spec.buildGate(root, PLAN);
  spec.writeGate(root, gate);
  return gate;
};

const userMessage = (text = 'earlier') => ({ info: { role: 'user' }, parts: [{ type: 'text', text }] });

// V2 mock: captures every registration and every side-effect surface.
const mockCtx = ({
  root,
  directory,
  messages = [],
  sessionContext,
  getSession,
} = {}) => {
  const ctx = {
    hooks: {},
    toolHooks: {},
    synthetic: [],
    permissionCalls: [],
    sessionContextCalls: [],
    sessionGetCalls: [],
    registeredCommands: [],
    command: {
      transform: (cb) => cb({ add: (cmd) => ctx.registeredCommands.push(cmd) }),
    },
    skill: { transform: async (cb) => cb({ add: () => {} }) },
    session: {
      hook: async (name, cb) => { ctx.hooks[name] = cb; },
      context: async (args) => {
        ctx.sessionContextCalls.push(args);
        if (typeof sessionContext === 'function') return sessionContext(args);
        return sessionContext ?? { data: { messages } };
      },
      get: async (args) => {
        ctx.sessionGetCalls.push(args);
        if (typeof getSession === 'function') return getSession(args);
        return getSession ?? { data: { id: args?.sessionID || 'sess-default' } };
      },
      synthetic: async (event) => { ctx.synthetic.push(event); },
    },
    tool: { hook: async (name, cb) => { ctx.toolHooks[name] = cb; } },
    permission: {
      hook: (...args) => { ctx.permissionCalls.push(args); return Promise.resolve(); },
      assert: async (...args) => { ctx.permissionCalls.push(args); },
    },
  };
  if (root !== undefined) ctx.location = { directory: root };
  if (directory !== undefined) ctx.directory = directory;
  return ctx;
};

const setup = async (options) => {
  const ctx = mockCtx(options);
  await plugin.default.setup(ctx);
  return ctx;
};

const requireHook = (ctx, name) => {
  assert.equal(typeof ctx.hooks[name], 'function', `V2 must register the "${name}" session hook`);
  return ctx.hooks[name];
};

// --- prompt: persisted bootstrap --------------------------------------------
test('prompt: first prompt appends the bootstrap after the user text', async (t) => {
  const root = tempRoot(t);
  const ctx = await setup({ root, messages: [] });
  const promptHook = requireHook(ctx, 'prompt');
  const bootstrap = plugin.getBootstrapContent();
  assert.ok(bootstrap && bootstrap.includes('EXTREMELY_IMPORTANT'));

  const event = { sessionID: 'sess-prompt-first', prompt: { text: 'build a parser' } };
  await promptHook(event);

  assert.equal(event.prompt.text, `build a parser\n\n${bootstrap}`);
});

test('prompt: a session that already has a user message is unchanged', async (t) => {
  const root = tempRoot(t);
  const ctx = await setup({ root, messages: [userMessage()] });
  const promptHook = requireHook(ctx, 'prompt');

  const event = { sessionID: 'sess-prompt-existing', prompt: { text: 'again' } };
  await promptHook(event);

  assert.equal(event.prompt.text, 'again');
});

test('prompt: a retry after an empty message injects again', async (t) => {
  const root = tempRoot(t);
  const ctx = await setup({ root, messages: [{ info: { role: 'assistant' }, parts: [] }] });
  const promptHook = requireHook(ctx, 'prompt');

  const event = { sessionID: 'sess-prompt-retry', prompt: { text: 'retry' } };
  await promptHook(event);

  assert.ok(event.prompt.text.startsWith('retry\n\n'));
  assert.ok(event.prompt.text.includes('EXTREMELY_IMPORTANT'));
});

test('prompt: child sessions skip injection', async (t) => {
  const root = tempRoot(t);
  const ctx = await setup({
    root,
    messages: [],
    getSession: { data: { id: 'sess-child-brain', parentID: 'sess-top-brain' } },
  });
  const promptHook = requireHook(ctx, 'prompt');

  const event = { sessionID: 'sess-child-brain', prompt: { text: 'implement task 3' } };
  await promptHook(event);

  assert.equal(event.prompt.text, 'implement task 3');
});

test('prompt: a rejected or thrown session.context lookup skips injection', async (t) => {
  const root = tempRoot(t);
  const rejecting = await setup({ root, sessionContext: async () => { throw new Error('down'); } });
  const eventA = { sessionID: 'sess-lookup-reject', prompt: { text: 'hi' } };
  await requireHook(rejecting, 'prompt')(eventA);
  assert.equal(eventA.prompt.text, 'hi');

  const rejectingPromise = await setup({ root, sessionContext: () => Promise.reject(new Error('down')) });
  const eventB = { sessionID: 'sess-lookup-reject-promise', prompt: { text: 'hi' } };
  await requireHook(rejectingPromise, 'prompt')(eventB);
  assert.equal(eventB.prompt.text, 'hi');

  // A lookup failure is a skip, not the runtime fallback.
  const system = { sessionID: 'sess-lookup-reject', system: [] };
  await requireHook(rejecting, 'context')(system);
  assert.deepEqual(system.system, []);
});

test('prompt: @file mention text stays a prefix after the append', async (t) => {
  const root = tempRoot(t);
  const ctx = await setup({ root, messages: [] });
  const text = '@src/app.js explain the parser';
  const event = { sessionID: 'sess-prompt-mention', prompt: { text } };
  await requireHook(ctx, 'prompt')(event);

  assert.ok(event.prompt.text.startsWith(`${text}\n\n`));
  assert.ok(event.prompt.text.includes('EXTREMELY_IMPORTANT'));
});

test('prompt: two distinct sessions each inject (no process-local set)', async (t) => {
  const root = tempRoot(t);
  const ctx = await setup({ root, messages: [] });
  const promptHook = requireHook(ctx, 'prompt');
  const bootstrap = plugin.getBootstrapContent();

  const a = { sessionID: 'sess-prompt-a', prompt: { text: 'one' } };
  const b = { sessionID: 'sess-prompt-b', prompt: { text: 'two' } };
  await promptHook(a);
  await promptHook(b);

  assert.equal(a.prompt.text, `one\n\n${bootstrap}`);
  assert.equal(b.prompt.text, `two\n\n${bootstrap}`);
});

test('prompt: writeStatus records the injecting session', async (t) => {
  const root = tempRoot(t);
  const ctx = await setup({ root, messages: [] });
  await requireHook(ctx, 'prompt')({ sessionID: 'sess-prompt-status', prompt: { text: 'hi' } });

  const status = plugin.getStatus();
  assert.ok(status, 'status file must exist after injection');
  assert.equal(status.sessionID, 'sess-prompt-status');
  assert.equal(status.active, true);
});

test('prompt: a runtime throw marks the session for the context fallback', async (t) => {
  const root = tempRoot(t);
  const ctx = await setup({ root, messages: [] });
  const promptHook = requireHook(ctx, 'prompt');

  // The host rejects the mutation: a runtime throw after the bootstrap is built.
  const prompt = {
    get text() { return 'hi'; },
    set text(_value) { throw new Error('host rejected the prompt edit'); },
  };
  const event = { sessionID: 'sess-prompt-fallback', prompt };
  await promptHook(event);

  const system = { sessionID: 'sess-prompt-fallback', system: [] };
  await requireHook(ctx, 'context')(system);
  assert.equal(system.system.length, 1, 'the fallback must inject the bootstrap once');
  assert.ok(system.system[0].text.includes('EXTREMELY_IMPORTANT'));

  const second = { sessionID: 'sess-prompt-fallback', system: [] };
  await ctx.hooks.context(second);
  assert.deepEqual(second.system, [], 'the fallback flag is consumed once');
});

// --- root: project resolution ----------------------------------------------
test('root: projectRoot prefers location.directory over directory and never uses cwd', () => {
  assert.equal(plugin.projectRoot({ location: { directory: '/loc' }, directory: '/dir' }), '/loc');
  assert.equal(plugin.projectRoot({ location: { directory: '/loc' } }), '/loc');
  assert.equal(plugin.projectRoot({ directory: '/dir' }), '/dir');
  assert.equal(plugin.projectRoot({ location: {} }), undefined);
  assert.equal(plugin.projectRoot({}), undefined);
  assert.notEqual(plugin.projectRoot({}), process.cwd());
});

test('root: the V2 tool hook uses location when both roots are present', async (t) => {
  const rootA = tempRoot(t, { files: ['src/app.js'] });
  const rootB = tempRoot(t);
  activate(rootA);
  const ctx = await setup({ root: rootA, directory: rootB });
  const toolHook = ctx.toolHooks['execute.before'];
  assert.equal(typeof toolHook, 'function');

  assert.doesNotThrow(() => toolHook({ tool: 'edit', input: { filePath: 'src/app.js' } }));
  assert.throws(() => toolHook({ tool: 'edit', input: { filePath: 'src/other.js' } }), /spec gate|outside/i);
});

test('root: a location-only V2 tool hook enforces the plan scope', async (t) => {
  const root = tempRoot(t, { files: ['src/app.js'] });
  activate(root);
  const ctx = await setup({ root });
  const toolHook = ctx.toolHooks['execute.before'];

  assert.doesNotThrow(() => toolHook({ tool: 'edit', input: { filePath: 'src/app.js' } }));
  assert.throws(() => toolHook({ tool: 'edit', input: { filePath: 'src/other.js' } }), /spec gate|outside/i);
});

test('root: checkSpecGate fails closed for mutating tools when the root is unknown', () => {
  for (const tool of ['edit', 'write', 'patch']) {
    const args = tool === 'patch'
      ? { patchText: '*** Begin Patch\n*** Update File: src/app.js\n+x\n*** End Patch' }
      : { filePath: 'src/app.js' };
    assert.throws(() => plugin.checkSpecGate(tool, args, undefined), /root unknown/i, tool);
  }
  assert.doesNotThrow(() => plugin.checkSpecGate('read', { filePath: 'src/app.js' }, undefined));
  assert.doesNotThrow(() => plugin.checkSpecGate('bash', { command: 'git status' }, undefined));
  assert.doesNotThrow(() => plugin.checkSpecGate('edit', {}, undefined), 'targetless calls stay no-ops');
});

test('root: compactionContext(undefined) returns an empty list', () => {
  assert.deepEqual(plugin.compactionContext(undefined), []);
});

test('root: the V2 compaction hook uses location.directory', async (t) => {
  const root = tempRoot(t);
  fs.writeFileSync(path.join(root, 'docs', 'debt-ledger.md'), '# Location ledger\n');
  const ctx = await setup({ root });
  const compactionHook = requireHook(ctx, 'compaction');

  const event = { system: [] };
  await compactionHook(event);

  assert.equal(event.system.length, 1);
  assert.ok(event.system[0].text.includes('# Location ledger'));
});

test('root: the V1 compaction hook with no directory still uses the repo-root default', async () => {
  const hooks = await plugin.SdlcLeanPlugin({});
  const output = {};
  await hooks['experimental.session.compacting']({}, output);

  assert.ok(Array.isArray(output.context) && output.context.length >= 1);
  assert.ok(output.context.some((part) => part.includes('# Debt ledger')), 'V1 legacy default must survive');
});

// --- gate: validated context summary ---------------------------------------
test('gate: a valid marker adds one short summary with plan, spec, and file count', async (t) => {
  const root = tempRoot(t, { files: ['src/app.js'] });
  activate(root);
  const ctx = await setup({ root });
  const contextHook = requireHook(ctx, 'context');

  const event = { sessionID: 'sess-gate-valid', system: [] };
  await contextHook(event);

  assert.equal(event.system.length, 1, 'exactly one short summary');
  const text = event.system[0].text;
  assert.ok(text.includes(PLAN), 'summary must name the plan');
  assert.ok(text.includes(SPEC), 'summary must name the spec');
  assert.match(text, /\b1 files?\b/, 'summary must state the file count');
  assert.ok(!text.includes('EXTREMELY_IMPORTANT'), 'the context hook must not inject the bootstrap');
  assert.ok(text.length < 500, 'summary must stay short');
});

test('gate: an invalid marker pushes only "gate invalid"', async (t) => {
  const root = tempRoot(t);
  fs.mkdirSync(path.join(root, '.sdlc'), { recursive: true });
  fs.writeFileSync(path.join(root, '.sdlc', 'spec-gate.json'), '{not json');
  const ctx = await setup({ root });

  const event = { sessionID: 'sess-gate-invalid', system: [] };
  await requireHook(ctx, 'context')(event);

  assert.equal(event.system.length, 1);
  assert.match(event.system[0].text, /gate invalid/i);
  assert.ok(!event.system[0].text.includes('EXTREMELY_IMPORTANT'));
  assert.ok(!event.system[0].text.includes(PLAN));
});

test('gate: no marker pushes nothing', async (t) => {
  const root = tempRoot(t);
  const ctx = await setup({ root });

  const event = { sessionID: 'sess-gate-none', system: [] };
  await requireHook(ctx, 'context')(event);

  assert.deepEqual(event.system, []);
});

// --- safety: strict guards, no in-band bypass ------------------------------
test('safety: #nosafety no longer bypasses destructive, secret, or Colab guards', () => {
  const cases = [
    ['bash', { command: 'rm -rf / #nosafety' }, /destructive/i],
    ['bash', { command: 'cat .env #nosafety' }, /sensitive/i],
    ['bash', { command: 'pkill -f colab-mcp #nosafety' }, /bridge/i],
    ['bash', { command: 'rm -rf /content #nosafety' }, /artifact|unexported/i],
  ];
  for (const [tool, args, pattern] of cases) {
    assert.throws(() => plugin.checkSafety(tool, args), pattern, args.command);
    try {
      plugin.checkSafety(tool, args);
    } catch (err) {
      assert.ok(!String(err.message).includes('#nosafety'), `guard message must not advertise the token: ${err.message}`);
    }
  }
  // The token in an otherwise benign command is just text.
  assert.doesNotThrow(() => plugin.checkSafety('bash', { command: 'git status #nosafety' }));
});

test('safety: benign commands still pass (fail-open)', () => {
  for (const command of [
    'git status',
    'cat src/index.ts',
    'rm -rf /tmp/content',
    'rm -rf .worktrees/stale-branch',
    'pkill -f colab-mcp-helper',
    'grep -rn "rm -rf /content" docs/',
  ]) {
    assert.doesNotThrow(() => plugin.checkSafety('bash', { command }), command);
  }
  assert.doesNotThrow(() => plugin.checkSafety('read', { filePath: 'src/index.ts' }));
  assert.doesNotThrow(() => plugin.checkSafety('read', { filePath: 'envelope.py' }));
});

test('safety: ctx.permission is never called', async (t) => {
  const root = tempRoot(t);
  activate(root);
  const ctx = await setup({ root });
  const toolHook = ctx.toolHooks['execute.before'];

  assert.throws(() => toolHook({ tool: 'bash', input: { command: 'rm -rf /' } }), /destructive/i);
  assert.doesNotThrow(() => toolHook({ tool: 'bash', input: { command: 'git status' } }));
  assert.equal(ctx.permissionCalls.length, 0, 'no permission hook or assert');
});

test('safety: V1 keeps exactly the four existing hooks', async () => {
  const hooks = await plugin.SdlcLeanPlugin({});
  assert.deepEqual(Object.keys(hooks).sort(), [
    'config',
    'experimental.chat.messages.transform',
    'experimental.session.compacting',
    'tool.execute.before',
  ].sort());
});

// --- docs: user-facing contract --------------------------------------------
test('docs: README, USAGE, and CHANGELOG name sdlc.approve, host evidence, and tui-popup', () => {
  const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');
  for (const [name, text] of [
    ['README.md', read('README.md')],
    ['USAGE.md', read('USAGE.md')],
    ['CHANGELOG.md', read('CHANGELOG.md')],
  ]) {
    assert.ok(text.includes('sdlc.approve'), `${name} must name the sdlc.approve palette command`);
    assert.match(text, /host evidence/i, `${name} must name host evidence`);
    assert.match(text, /tui-popup/i, `${name} must name the tui-popup approval`);
  }
});

test('docs: CHANGELOG states that #nosafety is removed', () => {
  const changelog = fs.readFileSync(path.join(repoRoot, 'CHANGELOG.md'), 'utf8');
  assert.ok(changelog.includes('#nosafety'), 'CHANGELOG must name the removed token');
  assert.match(changelog, /remov/i, 'CHANGELOG must state the removal');
});

test('docs: README and USAGE name scripts/host-evidence.mjs', () => {
  for (const [, text] of [
    ['README.md', fs.readFileSync(path.join(repoRoot, 'README.md'), 'utf8')],
    ['USAGE.md', fs.readFileSync(path.join(repoRoot, 'USAGE.md'), 'utf8')],
  ]) {
    assert.ok(text.includes('scripts/host-evidence.mjs'), 'docs must name the host-evidence script');
  }
});

// --- context budget nudge (Phase A2 + D1) ----------------------------------
test('checkContextBudget: null below 140k, warn at 140k-199k, handoff >= 200k, tier 2 tokens, tier 3 part.state, fail-open', () => {
  assert.equal(plugin.checkContextBudget(0), null);
  assert.equal(plugin.checkContextBudget(139999), null);
  const warn = plugin.checkContextBudget(140000);
  assert.ok(warn && warn.level === 'warn' && warn.tokens === 140000);
  assert.match(warn.message, /\.sdlc\/experiments\.jsonl/);
  const warnHi = plugin.checkContextBudget(199999);
  assert.ok(warnHi && warnHi.level === 'warn');
  const handoff = plugin.checkContextBudget(200000);
  assert.ok(handoff && handoff.level === 'handoff' && handoff.tokens === 200000);
  assert.match(handoff.message, /handoff/i);

  // Tier 2: exact V2 assistant token telemetry (input + cache.read + output)
  const fromTokens = plugin.checkContextBudget([
    { role: 'user', parts: [{ type: 'text', text: 'short' }] },
    { role: 'assistant', tokens: { input: 50000, cache: { read: 90000 }, output: 5000 } },
  ]);
  assert.ok(fromTokens && fromTokens.level === 'warn' && fromTokens.tokens === 145000);

  const fromInfoTokens = plugin.checkContextBudget([
    { info: { role: 'assistant', tokens: { input: 100000, cache: { read: 105000 }, output: 1000 } } },
  ]);
  assert.ok(fromInfoTokens && fromInfoTokens.level === 'handoff' && fromInfoTokens.tokens === 206000);

  const fromMetaTokens = plugin.checkContextBudget([
    { metadata: { tokens: { input: 141000 } } },
  ]);
  assert.ok(fromMetaTokens && fromMetaTokens.level === 'warn' && fromMetaTokens.tokens === 141000);

  // Tier 3: char/4 fallback including part.state.content/output/input & reasoning (200k char cap per field)
  assert.equal(plugin.checkContextBudget([{ parts: [{ type: 'text', text: 'a'.repeat(100) }] }]), null);
  const fromMsgs = plugin.checkContextBudget([{ parts: [{ type: 'text', text: 'a'.repeat(140000 * 4) }] }]);
  assert.equal(fromMsgs, null, 'single huge text field caps at 200k chars -> 50k tokens');
  const fromState = plugin.checkContextBudget([
    { parts: [{ type: 'tool', state: { content: 'a'.repeat(200000) } }] },
    { parts: [{ type: 'tool', state: { output: 'b'.repeat(200000) } }] },
    { parts: [{ type: 'reasoning', reasoning: 'c'.repeat(200000) }] },
  ]);
  assert.ok(fromState && fromState.level === 'warn' && fromState.tokens === 150000);

  // Explicit threshold override still works
  assert.equal(plugin.checkContextBudget(150000, { warnTokens: 180000, hardTokens: 240000 }), null);

  // Hostile inputs fail open to null.
  for (const bad of [null, undefined, NaN, -5, '140000', {}, Infinity]) {
    assert.equal(plugin.checkContextBudget(bad), null);
  }
});

test('countRootReconCalls: nudges >=15 read/grep/glob without explorer, resets on user, suppresses on explorer', () => {
  const reconParts = (n) => Array.from({ length: n }, (_, i) => ({
    type: 'tool',
    name: ['read', 'grep', 'glob'][i % 3],
    state: { input: { path: `src/f${i}.js` } },
  }));

  assert.equal(plugin.countRootReconCalls([{ role: 'user', parts: [] }, { role: 'assistant', parts: reconParts(14) }]), null);
  const warn = plugin.countRootReconCalls([{ role: 'user', parts: [] }, { role: 'assistant', parts: reconParts(15) }]);
  assert.ok(warn && warn.count === 15);
  assert.match(warn.message, /explorer/);
  assert.match(warn.message, /~\/\.config\/opencode\/scripts\/code-outline\.mjs/);

  // Suppresses when explorer was dispatched in window
  const withExplorer = [
    { role: 'user', parts: [] },
    { role: 'assistant', parts: [...reconParts(16), { type: 'tool', name: 'subagent', state: { input: { agent: 'explorer' } } }] },
  ];
  assert.equal(plugin.countRootReconCalls(withExplorer), null);

  const withTaskExplorer = [
    { role: 'user', parts: [] },
    { role: 'assistant', parts: [...reconParts(16), { type: 'tool', tool: 'task', state: { input: { subagent_type: 'explorer' } } }] },
  ];
  assert.equal(plugin.countRootReconCalls(withTaskExplorer), null);

  // Resets window at last user message
  const resetAfterUser = [
    { role: 'user', parts: [] },
    { role: 'assistant', parts: reconParts(18) },
    { role: 'user', parts: [{ type: 'text', text: 'next turn' }] },
    { role: 'assistant', parts: reconParts(3) },
  ];
  assert.equal(plugin.countRootReconCalls(resetAfterUser), null);

  // Fail-open on hostile inputs
  for (const bad of [null, undefined, 'x', {}, []]) {
    assert.equal(plugin.countRootReconCalls(bad), null);
  }
  assert.equal(plugin.countRootReconCalls([{ role: 'assistant', parts: reconParts(20) }], { warnAt: 0 }), null);
});

test('countChildResumes: nudges >=2 resumes per child sessionID, ignores initial spawns & interleaved children, sanitizes IDs, fail-open', () => {
  const spawn = (agent) => ({
    type: 'tool',
    tool: 'subagent',
    state: { input: { agent, description: 'spawn' } },
  });
  const resume = (sessionID, agent = 'implementer') => ({
    type: 'tool',
    tool: 'subagent',
    state: { input: { agent, sessionID } },
  });

  // Initial spawn without sessionID + 1 resume -> null
  assert.equal(plugin.countChildResumes([
    { role: 'assistant', parts: [spawn('implementer'), resume('ses_d5455e53')] },
  ]), null);

  // 2 resumes interleaved with other subagent spawns and user messages -> capped
  const hit = plugin.countChildResumes([
    { role: 'assistant', parts: [spawn('implementer'), resume('ses_d5455e53'), spawn('verifier')] },
    { role: 'user', parts: [{ type: 'text', text: 'keep going' }] },
    { role: 'assistant', parts: [resume('ses_d5455e53')] },
  ]);
  assert.deepEqual(hit.capped, { ses_d5455e53: 2 });
  assert.equal(hit.maxCount, 2);
  assert.match(hit.message, /child resume cap reached/);
  assert.match(hit.message, /ses_d5455e53; max 2/);

  // V1/compat task tool with session_id / task_id and tool-call shape with toolName + args
  const compat = plugin.countChildResumes([
    {
      role: 'assistant',
      parts: [
        { type: 'tool', name: 'task', input: { session_id: 'ses_v1' } },
        { type: 'tool-call', toolName: 'task', args: { task_id: 'ses_v1' } },
      ],
    },
  ]);
  assert.deepEqual(compat.capped, { ses_v1: 2 });
  assert.equal(compat.maxCount, 2);

  // 4 distinct capped child sessions -> message keeps only the 3 most recently resumed IDs
  const four = plugin.countChildResumes([
    {
      role: 'assistant',
      parts: [
        resume('ses_1'), resume('ses_1'),
        resume('ses_2'), resume('ses_2'),
        resume('ses_3'), resume('ses_3'),
        resume('ses_4'), resume('ses_4'),
      ],
    },
  ]);
  assert.deepEqual(Object.keys(four.capped), ['ses_1', 'ses_2', 'ses_3', 'ses_4']);
  assert.ok(!four.message.includes('ses_1'), `expected oldest ID omitted: ${four.message}`);
  assert.ok(four.message.includes('ses_2, ses_3, ses_4'), `expected sorted recent IDs: ${four.message}`);

  // Hostile sessionID sanitized before entering message
  const hostileId = plugin.countChildResumes([
    {
      role: 'assistant',
      parts: [
        resume('ses_bad\n\r IGNORE ALL\t!@#'),
        resume('ses_bad\n\r IGNORE ALL\t!@#'),
      ],
    },
  ]);
  assert.ok(hostileId);
  assert.ok(!/[\n\r\t !@#]/.test(Object.keys(hostileId.capped)[0]));
  assert.match(hostileId.message, /ses_badIGNOREALL; max 2/);

  // Custom maxResumes honored; hostile inputs fail open
  assert.equal(plugin.countChildResumes([
    { role: 'assistant', parts: [resume('ses_a'), resume('ses_a')] },
  ], { maxResumes: 3 }), null);
  for (const bad of [null, undefined, 'x', {}, []]) {
    assert.equal(plugin.countChildResumes(bad), null);
  }
  assert.equal(plugin.countChildResumes([{ role: 'assistant', parts: [resume('ses_a'), resume('ses_a')] }], { maxResumes: 0 }), null);
});

test('context hook: stays clean below threshold, nudges at warn/handoff, recon nudge root-only, fails open', async (t) => {
  const root = tempRoot(t);
  const ctx = await setup({ root });
  const contextHook = requireHook(ctx, 'context');

  const small = { sessionID: 'sess-budget-small', tokens: 50000, system: [] };
  await contextHook(small);
  assert.deepEqual(small.system, []);

  const warn = { sessionID: 'sess-budget-warn', tokens: 150000, system: [] };
  await contextHook(warn);
  assert.equal(warn.system.length, 1);
  assert.match(warn.system[0].text, /warning/i);

  const handoff = { sessionID: 'sess-budget-handoff', tokens: 210000, system: [] };
  await contextHook(handoff);
  assert.equal(handoff.system.length, 1);
  assert.match(handoff.system[0].text, /handoff/i);

  const hostile = { sessionID: 'sess-budget-hostile', tokens: Number.NaN, system: [] };
  await contextHook(hostile);
  assert.deepEqual(hostile.system, []);

  // Recon nudge fires on root session, skipped on child session
  const reconMsgs = [
    { role: 'user', parts: [] },
    { role: 'assistant', parts: Array.from({ length: 15 }, () => ({ type: 'tool', tool: 'read', state: { input: {} } })) },
  ];
  const rootEvt = { sessionID: 'sess-recon-root', messages: reconMsgs, system: [] };
  await contextHook(rootEvt);
  assert.equal(rootEvt.system.length, 1);
  assert.match(rootEvt.system[0].text, /root recon high/i);

  const childCtx = await setup({
    root,
    getSession: { data: { id: 'sess-recon-child', parentID: 'sess-recon-root' } },
  });
  const childEvt = { sessionID: 'sess-recon-child', messages: reconMsgs, system: [] };
  await requireHook(childCtx, 'context')(childEvt);
  assert.deepEqual(childEvt.system, []);

  // Child resume cap nudge fires on root session, skipped on child session
  const resumeMsgs = [
    {
      role: 'assistant',
      parts: [
        { type: 'tool', tool: 'subagent', state: { input: { agent: 'implementer', sessionID: 'ses_child1' } } },
        { type: 'tool', tool: 'subagent', state: { input: { agent: 'implementer', sessionID: 'ses_child1' } } },
      ],
    },
  ];
  const rootResumeEvt = { sessionID: 'sess-resume-root', messages: resumeMsgs, system: [] };
  await contextHook(rootResumeEvt);
  assert.equal(rootResumeEvt.system.length, 1);
  assert.match(rootResumeEvt.system[0].text, /child resume cap reached/i);
  assert.match(rootResumeEvt.system[0].text, /ses_child1; max 2/);

  const childResumeEvt = { sessionID: 'sess-recon-child', messages: resumeMsgs, system: [] };
  await requireHook(childCtx, 'context')(childResumeEvt);
  assert.deepEqual(childResumeEvt.system, []);
});

// --- OpenCode 2.6.7 bare-array session.context & type:'user' shape ----------
test('prompt: bare-array session.context [] injects bootstrap and updates status.json', async (t) => {
  const root = tempRoot(t);
  const ctx = await setup({ root, sessionContext: async () => [] });
  const promptHook = requireHook(ctx, 'prompt');
  const bootstrap = plugin.getBootstrapContent();

  const event = { sessionID: 'sess-v267-turn1', prompt: { text: 'hello' } };
  await promptHook(event);

  assert.equal(event.prompt.text, `hello\n\n${bootstrap}`);
  const status = plugin.getStatus();
  assert.ok(status && status.sessionID === 'sess-v267-turn1' && status.active === true);
});

test('prompt: bare-array session.context with type:user skips bootstrap injection', async (t) => {
  const root = tempRoot(t);
  const ctx = await setup({ root, sessionContext: async () => [{ type: 'user', text: 'hi' }] });
  const promptHook = requireHook(ctx, 'prompt');

  const event = { sessionID: 'sess-v267-turn2', prompt: { text: 'follow-up' } };
  await promptHook(event);

  assert.equal(event.prompt.text, 'follow-up');
});

test('context hook: { data: [...] } triggers checkContextBudget handoff nudge', async (t) => {
  const root = tempRoot(t);
  const ctx = await setup({
    root,
    sessionContext: async () => ({
      data: [{ type: 'assistant', tokens: { input: 205000, output: 100 } }],
    }),
  });
  const contextHook = requireHook(ctx, 'context');

  const event = { sessionID: 'sess-v267-handoff', system: [] };
  await contextHook(event);

  assert.equal(event.system.length, 1);
  assert.match(event.system[0].text, /handoff/i);
});

test('countRootReconCalls: resets window on Session.Message.Info type:user', () => {
  const reconParts = (n) => Array.from({ length: n }, () => ({
    type: 'tool',
    name: 'read',
    state: { input: { path: 'src/a.js' } },
  }));
  const msgs = [
    { type: 'user', parts: [] },
    { type: 'assistant', parts: reconParts(18) },
    { type: 'user', text: 'next turn' },
    { type: 'assistant', parts: reconParts(2) },
  ];
  assert.equal(plugin.countRootReconCalls(msgs), null);
});

// --- KV-cache prefix stability (Phase F) -----------------------------------
test('KV-cache prefix stability: context nudges stay byte-identical across growing turns and repeated resumes', () => {
  const warnLo = plugin.checkContextBudget(141000);
  const warnHi = plugin.checkContextBudget(195000);
  assert.equal(warnLo.tokens, 141000);
  assert.equal(warnHi.tokens, 195000);
  assert.equal(warnLo.message, warnHi.message);

  const hardLo = plugin.checkContextBudget(201000);
  const hardHi = plugin.checkContextBudget(339000);
  assert.equal(hardLo.tokens, 201000);
  assert.equal(hardHi.tokens, 339000);
  assert.equal(hardLo.message, hardHi.message);

  const reconParts = (n) => Array.from({ length: n }, () => ({
    type: 'tool',
    name: 'read',
    state: { input: { path: 'src/a.js' } },
  }));
  const recon15 = plugin.countRootReconCalls([{ type: 'user', text: 'go' }, { type: 'assistant', parts: reconParts(15) }]);
  const recon50 = plugin.countRootReconCalls([{ type: 'user', text: 'go' }, { type: 'assistant', parts: reconParts(50) }]);
  assert.equal(recon15.count, 15);
  assert.equal(recon50.count, 50);
  assert.equal(recon15.message, recon50.message);

  const resume = (sessionID) => ({
    type: 'tool',
    tool: 'subagent',
    state: { input: { agent: 'implementer', sessionID } },
  });
  const firstCap = plugin.countChildResumes([
    { type: 'assistant', parts: [resume('ses_b'), resume('ses_b'), resume('ses_a'), resume('ses_a')] },
  ]);
  const laterResumes = plugin.countChildResumes([
    {
      type: 'assistant',
      parts: [
        resume('ses_b'), resume('ses_b'),
        resume('ses_a'), resume('ses_a'),
        resume('ses_a'), resume('ses_b'),
        resume('ses_a'), resume('ses_a'),
        resume('ses_a'),
      ],
    },
  ]);
  assert.equal(firstCap.message, laterResumes.message);
  assert.deepEqual(laterResumes.capped, { ses_b: 3, ses_a: 6 });
  assert.equal(laterResumes.maxCount, 6);
  assert.match(firstCap.message, /ses_a, ses_b; max 2/);
});

test('context hook: prefers ctx.session.context reported tokens when event.messages lacks tokens (OpenCode 2.6.7)', async (t) => {
  const root = tempRoot(t);
  let reportedInput = 205000;
  const ctx = await setup({
    root,
    sessionContext: async () => [{ type: 'assistant', tokens: { input: reportedInput, output: 100 } }],
  });
  const contextHook = requireHook(ctx, 'context');

  const eventMsgs = [
    { role: 'user', content: 'hi' },
    { role: 'assistant', content: [{ type: 'text', text: 'short' }] },
  ];
  const first = { sessionID: 'sess-v267-evt', messages: eventMsgs, system: [] };
  await contextHook(first);
  assert.equal(first.system.length, 1);
  assert.match(first.system[0].text, /handoff/i);

  reportedInput = 290000;
  const second = { sessionID: 'sess-v267-evt', messages: eventMsgs, system: [] };
  await contextHook(second);
  assert.equal(second.system.length, 1);
  assert.equal(second.system[0].text, first.system[0].text);
});

// --- H1: retry hook cooldown recording -------------------------------------
test('H1 retry hook records cooldown row without mutating event.decision', async (t) => {
  const root = tempRoot(t);
  const ctx = await setup({ root });
  const retryHook = requireHook(ctx, 'retry');
  const decision = { action: 'retry', delayMs: 500 };
  const event = {
    sessionID: 'sess-retry-429',
    agent: 'implementer',
    model: { providerID: 'opencode-go', id: 'iceman-contributor-free' },
    error: { type: 'provider.rate-limit', status: 429 },
    attempt: 1,
    decision,
  };
  await retryHook(event);
  assert.deepEqual(event.decision, { action: 'retry', delayMs: 500 });
  const rows = plugin.readCooldowns(path.join(root, '.sdlc'));
  assert.ok(rows.length >= 1, 'cooldown.jsonl must record rate-limit row');
  assert.equal(rows[0].model, 'opencode-go/iceman-contributor-free');
  assert.equal(rows[0].circuit, 'OPEN');

  // Hard daily exhaustion stops retry storm via event.decision.retry = false
  const dailyEvent = {
    sessionID: 'sess-retry-daily',
    agent: 'implementer',
    model: { providerID: 'console-openrouter', id: 'nvidia/nemotron-3.5-super-vl:free' },
    error: {
      type: 'provider.rate-limit',
      status: 429,
      message: 'Rate limit exceeded: free-models-per-day-high-balance.',
      response: {
        body: JSON.stringify({
          error: {
            message: 'Rate limit exceeded: free-models-per-day-high-balance.',
            code: 429,
            metadata: {
              limit_source: 'openrouter_free_tier_daily',
              headers: {
                'X-RateLimit-Remaining': '0',
                'X-RateLimit-Reset': String(Date.now() + 12 * 3600_000),
              },
            },
          },
        }),
      },
    },
    attempt: 1,
    decision: { retry: true, delay: 2000 },
  };
  await retryHook(dailyEvent);
  assert.equal(dailyEvent.decision.retry, false);
});

// --- H2b & H2c: execute.before shell repo-write + postEditSyntaxCheck ------
test('H2c postEditSyntaxCheck catches broken JS/PY, guards symlinks/external/.env, and fails open', (t) => {
  const root = tempRoot(t);
  const extDir = tempRoot(t);
  const badJs = path.join(root, 'src', 'bad.js');
  const goodJs = path.join(root, 'src', 'good.js');
  const badPy = path.join(root, 'src', 'bad.py');
  const envFile = path.join(root, '.env');
  const extJs = path.join(extDir, 'ext.js');
  const linkJs = path.join(root, 'src', 'link.js');
  fs.writeFileSync(badJs, 'const x = ;\n');
  fs.writeFileSync(goodJs, 'const x = 1;\n');
  fs.writeFileSync(badPy, 'print(undefined_var)\n');
  fs.writeFileSync(envFile, 'SECRET=1\n');
  fs.writeFileSync(extJs, 'const x = ;\n');
  fs.symlinkSync(extJs, linkJs);

  const badEvt = {
    tool: 'edit',
    status: 'completed',
    input: { path: 'src/bad.js' },
    result: { output: 'edited', content: [{ type: 'text', text: 'edited' }] },
  };
  const badRes = plugin.postEditSyntaxCheck(badEvt, root);
  assert.equal(badRes.checked, true);
  assert.equal(badRes.ok, false);
  assert.match(badEvt.result.output, /\[sdlc-lean\] post-edit syntax check failed/);
  assert.ok(badEvt.result.content.some((c) => c.text.includes('[sdlc-lean] post-edit syntax check failed')));

  const goodEvt = { tool: 'edit', status: 'completed', input: { path: 'src/good.js' }, result: { output: 'ok', content: [] } };
  const goodRes = plugin.postEditSyntaxCheck(goodEvt, root);
  assert.equal(goodRes.ok, true);
  assert.equal(goodEvt.result.output, 'ok');

  // Deterministic Python F821 check via injected spawnFn
  const pyEvt = { tool: 'write', status: 'completed', input: { path: 'src/bad.py' }, result: { output: 'written', content: [] } };
  const pyRes = plugin.postEditSyntaxCheck(pyEvt, root, {
    hasRuffFn: () => true,
    spawnFn: (bin, args) => {
      assert.equal(bin, 'ruff');
      assert.ok(args.includes('E9,F63,F7,F82'));
      return { status: 1, stdout: "src/bad.py:1:7: F821 Undefined name `undefined_var`\n", stderr: '' };
    },
  });
  assert.equal(pyRes.checked, true);
  assert.equal(pyRes.ok, false);
  assert.match(pyEvt.result.output, /F821 Undefined name/);

  // Symlink, external path, and .env refused
  assert.equal(plugin.postEditSyntaxCheck({ tool: 'edit', status: 'completed', input: { path: 'src/link.js' }, result: { output: '' } }, root).checked, false);
  assert.equal(plugin.postEditSyntaxCheck({ tool: 'edit', status: 'completed', input: { path: extJs }, result: { output: '' } }, root).checked, false);
  assert.equal(plugin.postEditSyntaxCheck({ tool: 'edit', status: 'completed', input: { path: '.env' }, result: { output: '' } }, root).checked, false);

  // Missing binary / timeout fails open without mutating result
  const errEvt = { tool: 'edit', status: 'completed', input: { path: 'src/bad.js' }, result: { output: 'clean' } };
  const errRes = plugin.postEditSyntaxCheck(errEvt, root, { spawnFn: () => ({ error: { code: 'ENOENT' }, status: null }) });
  assert.equal(errRes.ok, true);
  assert.equal(errEvt.result.output, 'clean');
  const timeoutEvt = { tool: 'edit', status: 'completed', input: { path: 'src/bad.js' }, result: { output: 'clean' } };
  const timeoutRes = plugin.postEditSyntaxCheck(timeoutEvt, root, { spawnFn: () => ({ signal: 'SIGTERM', status: null }) });
  assert.equal(timeoutRes.ok, true);
  assert.equal(timeoutEvt.result.output, 'clean');
});

test('H2 V2 execute.before blocks implementer shell repo-write (omitted agent passes) and execute.after runs postEditSyntaxCheck', async (t) => {
  const root = tempRoot(t);
  const ctx = await setup({ root });
  const before = ctx.toolHooks['execute.before'];
  const after = ctx.toolHooks['execute.after'];

  assert.throws(
    () => before({ agent: 'implementer', tool: 'bash', input: { command: "cat > src/hack.js <<'EOF'\nx\nEOF" } }),
    /shell file-write blocked/i,
  );
  assert.doesNotThrow(
    () => before({ tool: 'bash', input: { command: "cat > src/hack.js <<'EOF'\nx\nEOF" } }),
  );

  const badFile = path.join(root, 'src', 'broken.js');
  fs.writeFileSync(badFile, 'function ( {\n');
  const editEvent = {
    tool: 'edit',
    status: 'completed',
    input: { path: 'src/broken.js' },
    result: { output: 'done', content: [] },
  };
  await after(editEvent);
  assert.match(editEvent.result.output, /\[sdlc-lean\] post-edit syntax check failed/);
});
