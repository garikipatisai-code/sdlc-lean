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
  'code-reviewer',
  'security-reviewer',
];

test('explorer.md: V2 read-only reconnaissance (edit deny, shell ask, task deny)', () => {
  const { yaml } = frontmatter('.opencode/agents/explorer.md');
  assert.equal(top(yaml, 'permission'), null, 'explorer.md: V1 singular "permission:" must not be used');
  const permissions = section(yaml, 'permissions');
  assert.deepEqual(
    rules(permissions),
    [
      { action: 'edit', resource: '*', effect: 'deny' },
      { action: 'shell', resource: '*', effect: 'ask' },
      { action: 'task', resource: '*', effect: 'deny' },
    ],
    'explorer.md: permissions must be edit "*" deny, then shell "*" ask, then task "*" deny',
  );
});


test('leaves (V2): task "*" deny — no delegation from workers', () => {
  for (const leaf of ['implementer', 'explorer', 'planner', 'researcher', 'code-reviewer', 'security-reviewer']) {
    const { yaml } = frontmatter(`.opencode/agents/${leaf}.md`);
    assert.equal(top(yaml, 'permission'), null, `${leaf}.md: V1 singular "permission:" must not be used`);
    const permissions = section(yaml, 'permissions');
    const taskRule = rules(permissions).find((r) => r.action === 'task' && r.resource === '*');
    assert.ok(taskRule, `${leaf}.md: permissions must include a task "*" rule`);
    assert.equal(taskRule.effect, 'deny', `${leaf}.md: permissions task "*" must be deny`);
  }
});

test('orchestrator.md: V2 dispatches workers but never edits', () => {
  const { yaml } = frontmatter('.opencode/agents/orchestrator.md');
  assert.equal(top(yaml, 'permission'), null, 'orchestrator.md: V1 singular "permission:" must not be used');
  const permissions = section(yaml, 'permissions');
  const parsed = rules(permissions);
  const editRule = parsed.find((r) => r.action === 'edit' && r.resource === '*');
  assert.ok(editRule, 'orchestrator.md: permissions must include an edit "*" rule');
  assert.equal(editRule.effect, 'deny', 'orchestrator.md: permission.edit must be deny');
  const taskDeny = parsed.find((r) => r.action === 'task' && r.resource === '*');
  assert.ok(taskDeny, 'orchestrator.md: permissions must include a task "*" rule');
  assert.equal(taskDeny.effect, 'deny', 'orchestrator.md: permissions task "*" must stay deny');
  const missing = WORKERS.filter(
    (worker) => !parsed.some((r) => r.action === 'task' && r.resource === worker && r.effect === 'allow'),
  );
  assert.deepEqual(missing, [], `orchestrator.md: permissions task must still allow ${missing.join(', ')}`);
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
    ],
    'test-writer.md: permissions must be edit "*" deny, then edit "tests/**" allow, then shell "*" ask, then task "*" deny',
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
  const MUSCLE = ['explorer', 'implementer', 'test-writer', 'debugger'];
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
  // four MUSCLE agent frontmatter lines (explorer/implementer/test-writer/debugger).
  const SURVIVING_PINS = [];
  const frees = fs
    .readdirSync(agentsDir)
    .filter((f) => f.startsWith('implementer-free-') && f.endsWith('.md'))
    .sort();
  assert.deepEqual(frees, [...SURVIVING_PINS].sort(), 'no static implementer-free-* pins may remain');
  // No static model pin outside the 4 MUSCLE agents.
  const ALLOWED_PINNED = new Set([...MUSCLE.map((a) => `${a}.md`), ...SURVIVING_PINS]);
  for (const f of fs.readdirSync(agentsDir)) {
    if (!f.endsWith('.md') || ALLOWED_PINNED.has(f)) continue;
    const text = fs.readFileSync(path.join(agentsDir, f), 'utf8');
    const fm = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    assert.ok(fm, `${f}: missing frontmatter`);
    for (const line of fm[1].split(/\r?\n/)) {
      assert.ok(!/^model:/.test(line), `${f}: static model pin forbidden outside the 4 MUSCLE agents`);
    }
  }
});
