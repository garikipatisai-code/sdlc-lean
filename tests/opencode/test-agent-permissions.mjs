// Structural permission gate for the trust-core agents and the security-audit
// route. Reads frontmatter with a line regex — no YAML dependency, no model
// calls. Contract: docs/plans/2026-10-30-trust-core-hardening.md (task 3, AC7).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const value = (raw) => raw.trim().replace(/^(["'])(.*)\1$/, '$2');

const frontmatter = (rel) => {
  const text = read(rel);
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  assert.ok(match, `${rel}: missing YAML frontmatter block`);
  return { text, yaml: match[1] };
};

// Top-level scalar (`key: value` at column 0).
const top = (yaml, key) => {
  const match = yaml.match(new RegExp(`^${key}:\\s*(.*)$`, 'm'));
  return match ? value(match[1]) : null;
};

// The indented lines of a top-level `name:` block.
const section = (yaml, name) => {
  const lines = yaml.split(/\r?\n/);
  const start = lines.findIndex((line) => new RegExp(`^${name}:\\s*$`).test(line));
  assert.ok(start >= 0, `missing "${name}:" block`);
  const picked = [];
  for (const line of lines.slice(start + 1)) {
    if (!line.trim()) continue;
    if (!line.startsWith('  ')) break;
    picked.push(line);
  }
  return picked;
};

// `  key: value` inside a section.
const entry = (lines, key) => {
  const prefix = `  ${key}:`;
  const line = lines.find((l) => l.startsWith(prefix));
  return line ? value(line.slice(prefix.length)) : null;
};

// A nested two-space map (`  key:` followed by four-space children).
const map = (lines, key) => {
  const start = lines.findIndex((l) => l.trimEnd() === `  ${key}:`);
  if (start < 0) return null;
  const out = {};
  for (const line of lines.slice(start + 1)) {
    const match = line.match(/^ {4}(["']?)([^"':]+)\1:\s*(.*)$/);
    if (!match) break;
    out[match[2]] = value(match[3]);
  }
  return out;
};

// A V2 `permissions:` list of { action, resource, effect } maps.
const rules = (lines) => {
  const out = [];
  for (const line of lines) {
    const item = line.match(/^ {2}-\s+(\w+):\s*(.*)$/);
    if (item) {
      out.push({ [item[1]]: value(item[2]) });
      continue;
    }
    const pair = line.match(/^ {4}(\w+):\s*(.*)$/);
    if (pair && out.length > 0) out[out.length - 1][pair[1]] = value(pair[2]);
  }
  return out;
};

const WORKERS = [
  'explorer',
  'researcher',
  'planner',
  'implementer',
  'test-writer',
  'debugger',
  'verifier',
  'code-reviewer',
  'security-reviewer',
];

test('explorer.md: V2 read-only reconnaissance (edit deny, shell ask, task/subagent/execute deny, nested command-surface denies)', () => {
  const { yaml } = frontmatter('.opencode/agents/explorer.md');
  assert.equal(top(yaml, 'permission'), null, 'explorer.md: V1 singular "permission:" must not be used');
  const permissions = section(yaml, 'permissions');
  assert.deepEqual(
    rules(permissions),
    [
      { action: 'edit', resource: '*', effect: 'deny' },
      { action: 'shell', resource: '*', effect: 'ask' },
      { action: 'task', resource: '*', effect: 'deny' },
      { action: 'subagent', resource: '*', effect: 'deny' },
      { action: 'execute', resource: '*', effect: 'deny' },
      { action: '*_*', resource: '*', effect: 'deny' },
    ],
    'explorer.md: permissions must be edit "*" deny, shell "*" ask, task/subagent/execute "*" deny, then "*_*" deny',
  );
});


test('verifier.md: V2 read-only runner (edit/task/subagent/execute deny, shell allow, "*_*" deny)', () => {
  const { yaml } = frontmatter('.opencode/agents/verifier.md');
  assert.equal(top(yaml, 'permission'), null, 'verifier.md: V1 singular "permission:" must not be used');
  const permissions = section(yaml, 'permissions');
  assert.deepEqual(
    rules(permissions),
    [
      { action: 'edit', resource: '*', effect: 'deny' },
      { action: 'shell', resource: '*', effect: 'allow' },
      { action: 'task', resource: '*', effect: 'deny' },
      { action: 'subagent', resource: '*', effect: 'deny' },
      { action: 'execute', resource: '*', effect: 'deny' },
      { action: '*_*', resource: '*', effect: 'deny' },
    ],
    'verifier.md: permissions must deny edit/task/subagent/execute, allow shell, and trail with "*_*" deny',
  );
});

test('leaves (V2): task "*" and subagent "*" deny; workers deny execute "*" except researcher Code Mode fetch', () => {
  for (const leaf of WORKERS) {
    const { yaml } = frontmatter(`.opencode/agents/${leaf}.md`);
    assert.equal(top(yaml, 'permission'), null, `${leaf}.md: V1 singular "permission:" must not be used`);
    const permissions = section(yaml, 'permissions');
    const parsed = rules(permissions);
    const taskRule = parsed.find((r) => r.action === 'task' && r.resource === '*');
    assert.ok(taskRule, `${leaf}.md: permissions must include a task "*" rule`);
    assert.equal(taskRule.effect, 'deny', `${leaf}.md: permissions task "*" must be deny`);
    const subagentRule = parsed.find((r) => r.action === 'subagent' && r.resource === '*');
    assert.ok(subagentRule, `${leaf}.md: permissions must include a subagent "*" rule`);
    assert.equal(subagentRule.effect, 'deny', `${leaf}.md: permissions subagent "*" must be deny`);
    const executeRule = parsed.find((r) => r.action === 'execute' && r.resource === '*');
    assert.ok(executeRule, `${leaf}.md: permissions must include an execute "*" rule`);
    const expectedExecute = leaf === 'researcher' ? 'allow' : 'deny';
    assert.equal(executeRule.effect, expectedExecute, `${leaf}.md: permissions execute "*" must be ${expectedExecute}`);
  }
});

test('researcher.md: 2.7.0 Code Mode fetch (execute allow, opencode_api deny, last *_* deny)', () => {
  const { text, yaml } = frontmatter('.opencode/agents/researcher.md');
  assert.equal(top(yaml, 'permission'), null, 'researcher.md: V1 singular "permission:" must not be used');
  const parsed = rules(section(yaml, 'permissions'));
  assert.ok(parsed.some((r) => r.action === 'execute' && r.resource === '*' && r.effect === 'allow'), 'researcher.md: execute "*" allow (Code Mode fetch on 2.7+)');
  assert.ok(parsed.some((r) => r.action === 'opencode_api' && r.resource === '*' && r.effect === 'deny'), 'researcher.md: opencode_api "*" deny');
  assert.ok(parsed.some((r) => r.action === 'edit' && r.resource === '*' && r.effect === 'deny'), 'researcher.md: edit "*" deny stays');
  assert.ok(parsed.some((r) => r.action === 'shell' && r.resource === '*' && r.effect === 'deny'), 'researcher.md: shell "*" deny stays');
  assert.ok(parsed.some((r) => r.action === 'external_directory' && r.resource === '*' && r.effect === 'deny'), 'researcher.md: external_directory "*" deny');
  assert.ok(!parsed.some((r) => r.action === 'webfetch' && r.effect === 'deny'), 'researcher.md: must not deny webfetch HTTP permission');
  assert.deepEqual(parsed[parsed.length - 1], { action: '*_*', resource: '*', effect: 'deny' }, 'researcher.md: last rule must stay *_* deny');
  assert.match(text, /Code Mode `fetch\(\)` inside `execute`/, 'researcher.md: body must name Code Mode fetch');
});

test('orchestrator.md: V2 dispatches workers but never edits', () => {
  const { yaml } = frontmatter('.opencode/agents/orchestrator.md');
  assert.equal(top(yaml, 'permission'), null, 'orchestrator.md: V1 singular "permission:" must not be used');
  const permissions = section(yaml, 'permissions');
  const parsed = rules(permissions);
  const editRule = parsed.find((r) => r.action === 'edit' && r.resource === '*');
  assert.ok(editRule, 'orchestrator.md: permissions must include an edit "*" rule');
  assert.equal(editRule.effect, 'deny', 'orchestrator.md: permission.edit must be deny');
  for (const action of ['task', 'subagent']) {
    const denyRule = parsed.find((r) => r.action === action && r.resource === '*');
    assert.ok(denyRule, `orchestrator.md: permissions must include a ${action} "*" rule`);
    assert.equal(denyRule.effect, 'deny', `orchestrator.md: permissions ${action} "*" must stay deny`);
    const missing = WORKERS.filter(
      (worker) => !parsed.some((r) => r.action === action && r.resource === worker && r.effect === 'allow'),
    );
    assert.deepEqual(missing, [], `orchestrator.md: permissions ${action} must still allow ${missing.join(', ')}`);
    const extras = parsed.filter((r) => r.action === action && r.effect === 'allow' && !WORKERS.includes(r.resource));
    assert.deepEqual(extras, [], `orchestrator.md: permissions ${action} must not allow non-listed agents`);
  }
});

test('orchestrator.md: opencode_api "*" deny while execute stays open', () => {
  const { yaml } = frontmatter('.opencode/agents/orchestrator.md');
  const parsed = rules(section(yaml, 'permissions'));
  assert.ok(parsed.some((r) => r.action === 'opencode_api' && r.resource === '*' && r.effect === 'deny'), 'orchestrator.md: opencode_api "*" deny');
  assert.ok(parsed.some((r) => r.action === 'opencode_session_*' && r.resource === '*' && r.effect === 'deny'), 'orchestrator.md: opencode_session_* "*" deny');
  assert.ok(parsed.some((r) => r.action === 'external_directory' && r.resource === '*' && r.effect === 'deny'), 'orchestrator.md: external_directory "*" deny');
  assert.equal(parsed.some((r) => r.action === 'execute' && r.resource === '*' && r.effect === 'deny'), false, 'orchestrator.md: execute stays open for domain MCP/HTTP fetch');
});

test('orchestrator.md: exact ordered shell allowlist (21 allows + 7 deny overrides)', () => {
  const { yaml } = frontmatter('.opencode/agents/orchestrator.md');
  const parsed = rules(section(yaml, 'permissions'));
  const shellRules = parsed.filter((r) => r.action === 'shell');
  assert.deepEqual(
    shellRules,
    [
      { action: 'shell', resource: '*', effect: 'deny' },
      { action: 'shell', resource: 'npm run verify', effect: 'allow' },
      { action: 'shell', resource: 'npm run lint', effect: 'allow' },
      { action: 'shell', resource: 'npm test', effect: 'allow' },
      { action: 'shell', resource: 'npm run eval', effect: 'allow' },
      { action: 'shell', resource: 'node scripts/validate-skills.mjs', effect: 'allow' },
      { action: 'shell', resource: 'node scripts/spec-check.mjs verify --require-active', effect: 'allow' },
      { action: 'shell', resource: 'node scripts/spec-check.mjs status', effect: 'allow' },
      { action: 'shell', resource: 'git status', effect: 'allow' },
      { action: 'shell', resource: 'git status --short', effect: 'allow' },
      { action: 'shell', resource: 'git diff', effect: 'allow' },
      { action: 'shell', resource: 'git rev-parse HEAD', effect: 'allow' },
      { action: 'shell', resource: 'git log --oneline -5', effect: 'allow' },
      { action: 'shell', resource: 'git status -s', effect: 'allow' },
      { action: 'shell', resource: 'git diff --stat', effect: 'allow' },
      { action: 'shell', resource: 'git diff --name-only', effect: 'allow' },
      { action: 'shell', resource: 'git diff --cached --stat', effect: 'allow' },
      { action: 'shell', resource: 'git diff HEAD~1 --stat', effect: 'allow' },
      { action: 'shell', resource: 'git branch --show-current', effect: 'allow' },
      { action: 'shell', resource: 'git log --oneline -n 5', effect: 'allow' },
      { action: 'shell', resource: 'git log --oneline -10', effect: 'allow' },
      { action: 'shell', resource: 'git log --oneline -20', effect: 'allow' },
      { action: 'shell', resource: '*>*', effect: 'deny' },
      { action: 'shell', resource: '*<*', effect: 'deny' },
      { action: 'shell', resource: '*;*', effect: 'deny' },
      { action: 'shell', resource: '*&*', effect: 'deny' },
      { action: 'shell', resource: '*|*', effect: 'deny' },
      { action: 'shell', resource: '*`*', effect: 'deny' },
      { action: 'shell', resource: '*$(*', effect: 'deny' },
    ],
    'orchestrator.md: shell rules must match exact ordered allowlist (21 allows + 7 deny overrides)',
  );
  assert.equal(shellRules[0]?.resource, '*', 'orchestrator.md: broad shell "*" deny must be first');
  assert.equal(shellRules[0]?.effect, 'deny', 'orchestrator.md: broad shell "*" deny must be first');
  const allowIndexes = shellRules.map((r, i) => (r.effect === 'allow' ? i : -1)).filter((i) => i >= 0);
  const denyIndexes = shellRules.map((r, i) => (r.effect === 'deny' && i > 0 ? i : -1)).filter((i) => i >= 0);
  assert.equal(allowIndexes.length, 21, 'orchestrator.md: must have 21 shell allows');
  assert.equal(denyIndexes.length, 7, 'orchestrator.md: must have 7 post-allow deny overrides');
  assert.ok(
    allowIndexes.at(-1) < denyIndexes[0],
    'orchestrator.md: every allow index must be < every deny-override index',
  );
  const allowWildcard = shellRules.filter((r) => r.effect === 'allow' && r.resource.includes('*'));
  assert.deepEqual(
    allowWildcard.map((r) => r.resource),
    [],
    'orchestrator.md: no allow resource may contain *',
  );
  // edit deny and task allowlist still exist (existing test covers, keep it).
  const editRule = parsed.find((r) => r.action === 'edit' && r.resource === '*');
  assert.equal(editRule?.effect, 'deny', 'orchestrator.md: edit "*" deny must still exist');
  const missing = WORKERS.filter(
    (worker) => !parsed.some((r) => r.action === 'task' && r.resource === worker && r.effect === 'allow'),
  );
  assert.deepEqual(missing, [], `orchestrator.md: task allowlist must still exist (missing ${missing.join(', ')})`);
});

test('verify-recipe commands are exact shell allow resources', () => {
  const { yaml } = frontmatter('.opencode/agents/orchestrator.md');
  const shellAllows = rules(section(yaml, 'permissions')).filter(
    (r) => r.action === 'shell' && r.effect === 'allow',
  );
  const allowResources = shellAllows.map((r) => r.resource);

  const recipe = read('docs/verify-recipe.md');
  const blockMatch = recipe.match(/```sh\r?\n([\s\S]*?)\r?\n```/);
  assert.ok(blockMatch, 'verify-recipe.md: missing first sh fenced block');
  const commands = blockMatch[1]
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+#.*$/, '').trim())
    .filter((line) => line.length > 0);
  assert.ok(commands.length >= 3, `verify-recipe.md: expected >=3 commands, got ${commands.length}`);
  for (const cmd of commands) {
    assert.ok(allowResources.includes(cmd), `verify-recipe command not an exact shell allow resource: ${cmd}`);
    assert.equal(cmd.includes('*'), false, `verify-recipe command must be exact (no *): ${cmd}`);
  }
  assert.ok(commands.includes('npm run verify'), 'verify-recipe must include npm run verify');
  assert.ok(commands.includes('npm run eval'), 'verify-recipe must include npm run eval');
  assert.ok(
    commands.includes('node scripts/spec-check.mjs verify --require-active'),
    'verify-recipe must include spec-check verify --require-active',
  );
});

test('orchestrator.md: terminal command policy names allowed commands and observed-command routes', () => {
  const doc = read('.opencode/agents/orchestrator.md');
  const start = doc.indexOf('## Terminal command policy');
  assert.ok(start >= 0, 'orchestrator.md: missing Terminal command policy heading');
  const section = doc.slice(start);
  for (const token of [
    'Terminal command policy',
    'MCP',
    'delegation',
    'git status --short',
    'git log --oneline -5',
    'spec-check close',
    'switch:muscle',
    'read/glob/grep',
    'node --test tests/',
  ]) {
    assert.ok(section.includes(token), `orchestrator.md: terminal command policy missing token: ${token}`);
  }
  for (const cmd of [
    'npm run verify',
    'npm run lint',
    'npm test',
    'npm run eval',
    'node scripts/validate-skills.mjs',
    'node scripts/spec-check.mjs verify --require-active',
    'node scripts/spec-check.mjs status',
    'git status',
    'git status --short',
    'git status -s',
    'git diff',
    'git diff --stat',
    'git diff --name-only',
    'git diff --cached --stat',
    'git diff HEAD~1 --stat',
    'git branch --show-current',
    'git rev-parse HEAD',
    'git log --oneline -5',
    'git log --oneline -n 5',
    'git log --oneline -10',
    'git log --oneline -20',
  ]) {
    assert.ok(section.includes(cmd), `orchestrator.md: terminal command policy missing allowed command: ${cmd}`);
  }
  assert.match(section, /Never spawn `general`/, 'orchestrator.md: terminal command policy must forbid general');
  assert.ok(!section.includes('node --test tests/*'), 'orchestrator.md: terminal command policy must not include node --test tests/*');
});

test('threat-model.md: orchestrator narrow shell allowlist section present with framework ID', () => {
  const threatModel = read('docs/threat-model.md');
  const marker = '## 2026-12-20 — orchestrator narrow shell allowlist';
  const idx = threatModel.indexOf(marker);
  assert.ok(idx >= 0, 'threat-model.md: missing orchestrator narrow shell allowlist heading');
  const section = threatModel.slice(idx);
  assert.ok(section.includes('LLM01'), 'threat-model.md: missing LLM01 framework ID token');
  assert.ok(section.includes('capture_process_scenario'), 'threat-model.md: missing capture_process_scenario in allowlist section');
  assert.ok(section.includes('*_*'), 'threat-model.md: missing *_* in allowlist section');
});

test('all sdlc-lean agents deny rea_* MCP tools; orchestrator denies execute-nested command surfaces', () => {
  const expectedRea = { action: 'rea_*', resource: '*', effect: 'deny' };
  const expectedNested = [
    { action: 'rea_*', resource: '*', effect: 'deny' },
    { action: 'bash_*', resource: '*', effect: 'deny' },
    { action: 'tui_*', resource: '*', effect: 'deny' },
    { action: 'playwright_*', resource: '*', effect: 'deny' },
  ];
  for (const agent of ['orchestrator', ...WORKERS]) {
    const { text, yaml } = frontmatter(`.opencode/agents/${agent}.md`);
    const parsed = rules(section(yaml, 'permissions'));
    assert.ok(!text.includes('V1 fallback header'), `${agent}.md: stale V1 fallback header comment must be absent`);
    assert.ok(
      !text.includes('treat as edit deny/bash deny/task deny (fail-closed)'),
      `${agent}.md: stale V1 fallback fail-closed comment must be absent`,
    );
    if (agent === 'orchestrator') {
      assert.ok(
        parsed.some((r) => r.action === 'rea_*' && r.resource === '*' && r.effect === 'deny'),
        'orchestrator.md: permissions must include rea_* "*" deny',
      );
      assert.deepEqual(
        parsed.slice(-4),
        expectedNested,
        'orchestrator.md: final 4 permission rules must be rea_*, bash_*, tui_*, playwright_* denies in order',
      );
      continue;
    }
    assert.deepEqual(
      parsed[parsed.length - 1],
      { action: '*_*', resource: '*', effect: 'deny' },
      `${agent}.md: last permission rule must be *_* "*" deny`,
    );
    assert.ok(
      !parsed.some((r) => r.action === 'rea_*'),
      `${agent}.md: rea_* rule must be absent when *_* deny is present`,
    );
  }
  // keep expectedRea referenced for clarity of contract
  assert.deepEqual(expectedNested[0], expectedRea);
});

test('test-writer.md: V2 test-only edit scope', () => {
  const { text, yaml } = frontmatter('.opencode/agents/test-writer.md');
  assert.equal(top(yaml, 'permission'), null, 'test-writer.md: V1 singular "permission:" must not be used');
  assert.ok(!/^temperature:/m.test(yaml), 'test-writer.md: temperature is V1-only and must be removed');
  const permissions = section(yaml, 'permissions');
  assert.deepEqual(
    rules(permissions),
    [
      { action: 'edit', resource: '*', effect: 'deny' },
      { action: 'edit', resource: 'tests/**', effect: 'allow' },
      { action: 'shell', resource: '*', effect: 'ask' },
      { action: 'task', resource: '*', effect: 'deny' },
      { action: 'subagent', resource: '*', effect: 'deny' },
      { action: 'execute', resource: '*', effect: 'deny' },
      { action: '*_*', resource: '*', effect: 'deny' },
    ],
    'test-writer.md: permissions must be edit "*" deny, then edit "tests/**" allow, then shell "*" ask, then task/subagent/execute "*" deny, then "*_*" deny',
  );
  assert.match(
    text,
    /production edits?[\s\S]{0,80}implementer|implementer[\s\S]{0,80}production edits?/i,
    'test-writer.md: body must hand production edits to implementer',
  );
});

test('security-audit command: routes to security-reviewer', () => {
  const { yaml } = frontmatter('.opencode/commands/security-audit.md');
  assert.equal(
    top(yaml, 'agent'),
    'security-reviewer',
    'security-audit.md: frontmatter must set agent: security-reviewer',
  );
});

test('Phase C T3 pin: test-writer scope throws outside tests/**, passes inside', async () => {
  const plugin = await import('../../.opencode/plugins/sdlc-lean.js');
  assert.equal(typeof plugin.checkAgentPathScope, 'function');
  assert.throws(() => plugin.checkAgentPathScope('test-writer', 'edit', 'src/app.js'), /outside tests/);
  assert.equal(plugin.checkAgentPathScope('test-writer', 'edit', 'tests/opencode/test-x.mjs'), true);
  assert.throws(() => plugin.checkAgentPathScope('test-writer', 'edit', '/repo/src/a.js'), /outside tests/);
  assert.equal(plugin.checkAgentPathScope('test-writer', 'edit', '/repo/tests/a.mjs'), true);
  assert.throws(() => plugin.checkAgentPathScope('test-writer', 'patch', { patchText: '*** Update File: src/a.js\n+x' }), /outside tests/);
  assert.equal(plugin.checkAgentPathScope('test-writer', 'patch', { patchText: '*** Update File: tests/a.mjs\n+x' }), true);
  assert.equal(plugin.checkAgentPathScope('test-writer', 'bash', 'src/app.js'), true);
  assert.equal(plugin.checkAgentPathScope('implementer', 'edit', 'src/app.js'), null);
  assert.equal(plugin.checkAgentPathScope(undefined, 'edit', 'src/app.js'), null);
});

test('Phase C T3 pin: reviewer allowlist passes node --test and git reads, refuses all else', async () => {
  const plugin = await import('../../.opencode/plugins/sdlc-lean.js');
  assert.equal(typeof plugin.checkReviewerBash, 'function');
  assert.equal(plugin.checkReviewerBash('code-reviewer', 'node --test tests/opencode/test-agent-permissions.mjs'), true);
  assert.equal(plugin.checkReviewerBash('code-reviewer', 'git status'), true);
  assert.equal(plugin.checkReviewerBash('code-reviewer', 'git diff --stat'), true);
  assert.equal(plugin.checkReviewerBash('code-reviewer', 'git log --oneline -5'), true);
  for (const cmd of [
    'rm -rf /tmp/x',
    'node scripts/research/phase.mjs',
    'node --test tests/x.mjs && rm -rf /tmp/x',
    'node --test tests/x.mjs | cat',
    'node --test tests/x.mjs > /tmp/out',
    '',
    '   ',
  ]) {
    assert.throws(() => plugin.checkReviewerBash('code-reviewer', cmd), /refused|empty/, cmd);
  }
  assert.equal(plugin.checkReviewerBash('implementer', 'rm -rf /'), null);
});

test('Phase C T3 round-2 pin: D1 chain, D2 unparseable, D3 .. escape', async () => {
  const plugin = await import('../../.opencode/plugins/sdlc-lean.js');
  assert.throws(() => plugin.checkReviewerBash('code-reviewer', 'node --test tests/x.mjs\nrm -rf /tmp/x'), /refused/);
  assert.throws(() => plugin.checkReviewerBash('code-reviewer', 'node --test tests/x.mjs&rm -rf /'), /refused/);
  assert.equal(plugin.checkReviewerBash('code-reviewer', 'node --test --test-name-pattern="foo"'), true);
  assert.equal(plugin.checkReviewerBash('code-reviewer', 'git diff abc123'), true);
  assert.throws(() => plugin.checkReviewerBash('code-reviewer', 'node --flag --test'), /refused/);
  assert.throws(() => plugin.checkAgentPathScope('test-writer', 'patch', { patchText: 'no paths here' }), /fail-closed/);
  assert.throws(() => plugin.checkAgentPathScope('test-writer', 'edit', []), /fail-closed/);
  assert.throws(() => plugin.checkAgentPathScope('test-writer', 'edit', { filePath: [] }), /fail-closed/);
  assert.equal(plugin.checkAgentPathScope('test-writer', 'patch', undefined), true);
  assert.equal(plugin.checkAgentPathScope('test-writer', 'patch', null), true);
  assert.equal(plugin.checkAgentPathScope('test-writer', 'patch', {}), true);
  assert.throws(() => plugin.checkAgentPathScope('test-writer', 'edit', 'tests/../src/app.js'), /outside tests/);
  assert.throws(() => plugin.checkAgentPathScope('test-writer', 'edit', '../tests/a.mjs'), /outside tests/);
  assert.equal(plugin.checkAgentPathScope('test-writer', 'edit', './tests/a.mjs'), true);
  assert.equal(plugin.checkAgentPathScope('test-writer', 'edit', '/a/tests/b.mjs'), true, 'absolute /tests/ tolerance kept (residual, no root anchoring)');
});

test('Phase C T3 seam pin: tasks 1-2 intact plus hooks unwired', async () => {
  const plugin = await import('../../.opencode/plugins/sdlc-lean.js');
  const phase = await import('../../scripts/research/phase.mjs');
  const T0 = Date.parse('2026-10-17T00:00:00.000Z');
  const at = (m) => new Date(T0 + m * 60_000);
  const iso = (m) => at(m).toISOString();
  const ledger = phase.createLedger({ taskId: 'task-1', authorizationRef: 'approval-001', now: at(0) });
  phase.openPhase(ledger, {
    phaseId: 'p1', authorizationRef: 'approval-001', deadlineUtc: iso(60), observationAllowanceMs: 10 * 60_000, now: at(0),
  });
  phase.resumePhase(ledger, { now: at(61) });
  assert.throws(() => phase.openPhase(ledger, {
    phaseId: 'p2', authorizationRef: 'approval-002', deadlineUtc: iso(120), observationAllowanceMs: 10 * 60_000,
    approval: {
      approved: true, approver: 'user', at: iso(62),
      scope: { taskId: 'task-1', phaseId: 'p2', authorizationRef: 'approval-002' },
    },
    now: at(61),
  }), /approval-required/);
  assert.equal(plugin.checkPhaseLedgerGate({}, undefined), null);
  assert.throws(() => plugin.checkPhaseLedgerGate(null, { phaseId: 'p1' }), /ledger-unreadable/);
  plugin.checkSafety('read', { filePath: 'src/index.ts' });
  plugin.checkSafety('bash', { command: 'git status' });
  const text = read('.opencode/plugins/sdlc-lean.js');
  const v1Start = text.indexOf("'tool.execute.before'");
  const v1 = text.slice(v1Start, v1Start + 500);
  assert.ok(!v1.includes('checkAgentPathScope') && !v1.includes('checkReviewerBash'), 'V1 hook stays unwired');
  const v2Start = text.indexOf("ctx.tool.hook('execute.before'");
  const v2 = text.slice(v2Start, v2Start + 500);
  assert.ok(!v2.includes('checkAgentPathScope') && !v2.includes('checkReviewerBash'), 'V2 hook stays unwired');
});

test('T2 pins: MUSCLE pinned to single free link, BRAIN + orchestrator UNPINNED', async () => {
  const plugin = await import('../../.opencode/plugins/sdlc-lean.js');
  const BRAIN = ['researcher', 'planner', 'code-reviewer', 'security-reviewer'];
  const MUSCLE = ['explorer', 'implementer', 'test-writer', 'debugger', 'verifier'];
  assert.equal(plugin.POOL.length, 1, 'POOL must hold exactly one free MUSCLE link');
  const [bare] = plugin.POOL;
  assert.match(bare, /^(opencode-go\/.+-(free|contributor)|console-openrouter2?\/.*:free)$/, 'POOL[0] must be a qualified opencode-go free link');
  assert.equal(plugin.isSafeModel(bare), true, 'POOL[0] must pass isSafeModel');
  assert.equal(plugin.isDeniedModel(bare), false, 'POOL[0] must not be denylisted');
  assert.equal(plugin.isSecretLike(bare), false, 'POOL[0] must not be secret-like');
  const PIN = plugin.MUSCLE_PIN;
  const expectedPin = plugin.MUSCLE_VARIANT ? `${bare}#${plugin.MUSCLE_VARIANT}` : bare;
  assert.equal(PIN, expectedPin, `MUSCLE_PIN (${PIN}) must equal ${expectedPin}`);
  // BRAIN roles stay UNPINNED: no model: and UNPINNED marker present.
  for (const agent of BRAIN) {
    const { yaml } = frontmatter(`.opencode/agents/${agent}.md`);
    assert.equal(top(yaml, 'model'), null, `${agent}.md: model must be UNPINNED (no model:)`);
    assert.match(yaml, /UNPINNED/, `${agent}.md: UNPINNED marker must be present`);
  }
  // Orchestrator stays UNPINNED (no model:); UNPINNED remains in its guidance.
  const orch = frontmatter('.opencode/agents/orchestrator.md');
  assert.equal(top(orch.yaml, 'model'), null, 'orchestrator.md: model must be UNPINNED (no model:)');
  assert.match(orch.text, /UNPINNED/, 'orchestrator.md: UNPINNED marker must be present');
  // MUSCLE pins to the one free link; UNPINNED marker removed.
  for (const agent of MUSCLE) {
    const { yaml } = frontmatter(`.opencode/agents/${agent}.md`);
    assert.equal(top(yaml, 'model'), PIN, `${agent}.md: model must be pinned to ${PIN}`);
    assert.doesNotMatch(yaml, /UNPINNED/, `${agent}.md: UNPINNED marker must be absent`);
  }
  const agentsDir = path.join(root, '.opencode', 'agents');
  // No static implementer-free-* pins remain; MUSCLE pins live only in the
  // five MUSCLE agent frontmatter lines (explorer/implementer/test-writer/debugger/verifier).
  const SURVIVING_PINS = [];
  const frees = fs
    .readdirSync(agentsDir)
    .filter((f) => f.startsWith('implementer-free-') && f.endsWith('.md'))
    .sort();
  assert.deepEqual(frees, [...SURVIVING_PINS].sort(), 'no static implementer-free-* pins may remain');
  // No static model pin outside the 5 MUSCLE agents.
  const ALLOWED_PINNED = new Set([...MUSCLE.map((a) => `${a}.md`), ...SURVIVING_PINS]);
  for (const f of fs.readdirSync(agentsDir)) {
    if (!f.endsWith('.md') || ALLOWED_PINNED.has(f)) continue;
    const text = fs.readFileSync(path.join(agentsDir, f), 'utf8');
    const fm = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    assert.ok(fm, `${f}: missing frontmatter`);
    for (const line of fm[1].split(/\r?\n/)) {
      assert.ok(!/^model:/.test(line), `${f}: static model pin forbidden outside the 5 MUSCLE agents`);
    }
  }
});

test('audit hardening: V1_MAPPING never recommends general; worker headers avoid redundant skill load; implementer bans shell writes; orchestrator caps resumes and critic rounds', async () => {
  const plugin = await import('../../.opencode/plugins/sdlc-lean.js');
  assert.doesNotMatch(plugin.V1_MAPPING, /subagent_type:\s*"general"|agent:\s*"general"/, 'V1_MAPPING must not recommend general');
  assert.match(plugin.V1_MAPPING, /never `general`/i, 'V1_MAPPING must warn against general');
  assert.match(plugin.V1_MAPPING, /Code Mode `fetch\(\)` inside `execute`/, 'V1_MAPPING must name Code Mode fetch for V2 2.7+');

  for (const worker of WORKERS) {
    const text = read(`.opencode/agents/${worker}.md`);
    assert.match(text, /do not call `skill` to load it/i, `${worker}.md: Core seam header must prevent redundant using-sdlc-lean skill load`);
  }

  const impl = read('.opencode/agents/implementer.md');
  assert.match(impl, /No shell file-writes/i, 'implementer.md must forbid shell file-writes');
  assert.match(impl, /sed -i/i, 'implementer.md must name sed -i');

  const orch = read('.opencode/agents/orchestrator.md');
  assert.match(orch, /Resume cap:\s*max 2/i, 'orchestrator.md must cap child session resumes at 2');
  assert.match(orch, /Convergence cap \(max 3 critic-fix rounds/i, 'orchestrator.md must cap critic-fix rounds at 3');
  assert.match(orch, /Round 2\+:/i, 'orchestrator.md must scope round 2+ reviews');
});

test('Phase D: orchestrator keeps execute open with guardrails; portable global script paths; test-writer edit/budget guards', () => {
  const { text: orchText, yaml: orchYaml } = frontmatter('.opencode/agents/orchestrator.md');
  const orchRules = rules(section(orchYaml, 'permissions'));
  assert.equal(
    orchRules.some((r) => r.action === 'execute' && r.resource === '*' && r.effect === 'deny'),
    false,
    'orchestrator.md must NOT deny execute (needed for domain MCP servers)',
  );
  assert.match(orchText, /Core seam:.*do not call `skill`/i, 'orchestrator.md must warn not to call skill for using-sdlc-lean');
  assert.match(orchText, /Root recon budget:/i, 'orchestrator.md must state root recon budget');
  assert.match(orchText, /Never use `execute` to search for or invoke shell\/edit\/file tools/i, 'orchestrator.md must forbid execute probing for shell/file tools');

  const bareScriptRe = /node scripts\/(?:code-outline|metric-gate|experiment-ledger|rotate-muscle)\.mjs/;
  for (const agent of ['orchestrator', ...WORKERS]) {
    const content = read(`.opencode/agents/${agent}.md`);
    assert.doesNotMatch(content, bareScriptRe, `${agent}.md must use ~/.config/opencode/scripts/... instead of bare node scripts/...`);
  }
  assert.doesNotMatch(read('docs/research/falsification-checklist.md'), bareScriptRe, 'falsification-checklist.md must use portable global script paths');
  assert.doesNotMatch(read('.opencode/skills/research-protocol/SKILL.md'), bareScriptRe, 'research-protocol/SKILL.md must use portable global script paths');

  const tw = read('.opencode/agents/test-writer.md');
  assert.match(tw, /No shell file-writes/i, 'test-writer.md must forbid shell file-writes');
  assert.match(tw, /40%/, 'test-writer.md must include 40% edit guard');
  assert.match(tw, /py_compile/, 'test-writer.md must include py_compile fast syntax check');
  assert.match(tw, /node --check/, 'test-writer.md must include node --check fast syntax check');
});
