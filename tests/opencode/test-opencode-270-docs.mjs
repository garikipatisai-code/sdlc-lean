// Structural gate for the OpenCode 2.7.0 adoption docs. No model calls, no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('OpenCode 2.7.0 design, spec, and plan artifacts exist with required headings', () => {
  for (const rel of [
    'docs/design/0014-opencode-270-adoption.md',
    'docs/specs/2026-12-29-opencode-270-adoption.md',
    'docs/plans/2026-12-29-opencode-270-adoption.md',
  ]) {
    assert.ok(fs.existsSync(path.join(root, rel)), `missing ${rel}`);
  }
  const design = read('docs/design/0014-opencode-270-adoption.md');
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
  const plan = read('docs/plans/2026-12-29-opencode-270-adoption.md');
  assert.match(plan, /^spec: docs\/specs\/2026-12-29-opencode-270-adoption\.md$/m);
  assert.match(plan, /^status: draft$/m, 'plan must stay draft without human approval');
  assert.match(plan, /^\|\s*#\s*\|\s*Task\s*\|/m, 'plan must carry a task table');
});

test('2026-12-29 threat-model section records 2.7.0 boundaries with framework IDs', () => {
  const doc = read('docs/threat-model.md');
  const idx = doc.indexOf('## 2026-12-29 — OpenCode 2.7.0 adoption');
  assert.ok(idx >= 0, 'missing 2026-12-29 threat-model section');
  const section = doc.slice(idx);
  for (const token of [
    '| boundary | threat | risk | mitigation | residual owner |',
    'opencode_api',
    'webfetch',
    'persistent',
    'LLM08',
    'A01',
  ]) {
    assert.ok(section.includes(token), `threat-model 2026-12-29 missing ${token}`);
  }
  assert.match(section, /human operator/i, 'residual owner must be named');
});

test('CHANGELOG Unreleased records OpenCode 2.7.0 adoption', () => {
  const changelog = read('CHANGELOG.md');
  const start = changelog.indexOf('## Unreleased');
  assert.ok(start >= 0, 'missing Unreleased heading');
  const next = changelog.indexOf('\n## ', start + 1);
  const section = next > 0 ? changelog.slice(start, next) : changelog.slice(start);
  assert.match(section, /2\.7\.0/);
  assert.match(section, /Code Mode `fetch\(\)`/);
  assert.match(section, /opencode_api/);
});
