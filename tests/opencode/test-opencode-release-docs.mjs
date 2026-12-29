// Structural gate for the OpenCode release-adoption capability docs/state. No model calls, no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('0015 design, spec, plan, state exist with required headings/schema', () => {
  for (const rel of [
    'docs/design/0015-opencode-release-adoption-capability.md',
    'docs/specs/2026-12-29-opencode-release-capability.md',
    'docs/plans/2026-12-29-opencode-release-capability.md',
    'docs/opencode-release-state.json',
  ]) {
    assert.ok(fs.existsSync(path.join(root, rel)), `missing ${rel}`);
  }
  const design = read('docs/design/0015-opencode-release-adoption-capability.md');
  for (const heading of [
    '## Goal',
    '## Non-goals',
    '## Alternatives',
    '## Trade-offs',
    '## Trace',
    '## Review findings',
    '## Leading indicators',
  ]) {
    assert.ok(design.includes(heading), `design missing ${heading}`);
  }
  const plan = read('docs/plans/2026-12-29-opencode-release-capability.md');
  assert.match(plan, /^spec: docs\/specs\/2026-12-29-opencode-release-capability\.md$/m);
  assert.match(plan, /^status: draft$/m, 'plan must stay draft without human approval');
  assert.match(plan, /^\|\s*#\s*\|\s*Task\s*\|/m, 'plan must carry a task table');
  const state = JSON.parse(read('docs/opencode-release-state.json'));
  assert.equal(state.schema, 'sdlc-lean/opencode-release-state@1');
  assert.equal(state.adopted, 'v2.7.0');
  assert.equal(state.adopted_at, '2026-12-29');
  assert.equal(state.release_url, 'https://github.com/anomalyco/opencode/releases/tag/v2.7.0');
  assert.equal(state.design, 'docs/design/0014-opencode-270-adoption.md');
});

test('2026-12-29 release-adoption threat-model section records boundaries', () => {
  const doc = read('docs/threat-model.md');
  const idx = doc.indexOf('## 2026-12-29 — OpenCode release adoption capability');
  assert.ok(idx >= 0, 'missing release-adoption threat-model section');
  const section = doc.slice(idx);
  for (const token of [
    '| boundary | threat | risk | mitigation | residual owner |',
    'LLM01',
    'A01',
    'opencode-upgrade',
    'human operator',
  ]) {
    assert.ok(section.includes(token), `threat-model section missing ${token}`);
  }
});

test('CHANGELOG Unreleased records the OpenCode release adoption capability', () => {
  const changelog = read('CHANGELOG.md');
  const start = changelog.indexOf('## Unreleased');
  assert.ok(start >= 0, 'missing Unreleased heading');
  const next = changelog.indexOf('\n## ', start + 1);
  const section = next > 0 ? changelog.slice(start, next) : changelog.slice(start);
  assert.match(section, /opencode-upgrade\.mjs/);
  assert.match(section, /opencode-release-state\.json/);
  assert.match(section, /opencode-release-adoption\.md/);
});
