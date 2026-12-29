// Hermetic tests for scripts/opencode-upgrade.mjs. No network; fixtures in temp dirs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import * as mod from '../../scripts/opencode-upgrade.mjs';

const root = path.resolve(import.meta.dirname, '../..');
const script = path.join(root, 'scripts', 'opencode-upgrade.mjs');

const release = (tag, extra = {}) => ({
  tag_name: tag,
  name: tag,
  published_at: '2026-12-29T00:00:00Z',
  html_url: `https://github.com/anomalyco/opencode/releases/tag/${tag}`,
  body: `Notes for ${tag}`,
  draft: false,
  prerelease: false,
  ...extra,
});

const run = (args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });

test('semver compare + normalise/select filter stable vX.Y.Z only, sorted ascending', () => {
  assert.equal(mod.compareVersions('v2.7.0', 'v2.7.1'), -1);
  assert.equal(mod.compareVersions('v2.7.0', 'v2.7.0'), 0);
  assert.equal(mod.compareVersions('v2.10.0', 'v2.9.9'), 1);
  assert.throws(() => mod.compareVersions('2.7.0', 'v2.7.0'), /invalid release tag/);
  const list = mod.normalizeReleases([
    release('cli-rs-v0.1.0-preview.10'),
    release('v2.7.1'),
    release('v2.7.0'),
    release('v2.8.0', { prerelease: true }),
    release('v2.9.0', { draft: true }),
    { tag_name: 'v2.7.0-beta.1' },
  ]);
  assert.deepEqual(list.map((r) => r.tag), ['v2.7.0', 'v2.7.1']);
  assert.deepEqual(mod.selectNewerReleases(list, 'v2.7.0').map((r) => r.tag), ['v2.7.1']);
  assert.deepEqual(mod.selectNewerReleases(list, 'v2.7.1'), []);
});

test('sanitize strips ANSI/control and caps length; state schema validates', () => {
  const dirty = '\x1b[31mhi\x00there\x1b[0m';
  assert.equal(mod.sanitizeBody(dirty), 'hithere');
  const capped = mod.sanitizeBody('x'.repeat(50), 10);
  assert.ok(capped.startsWith('xxxxxxxxxx'));
  assert.ok(capped.includes('[truncated]'));
  assert.equal(mod.parseState({ schema: mod.STATE_SCHEMA, adopted: 'v2.7.0' }).adopted, 'v2.7.0');
  assert.throws(() => mod.parseState({ schema: 'nope', adopted: 'v2.7.0' }), /unsupported state schema/);
  assert.throws(() => mod.parseState({ schema: mod.STATE_SCHEMA, adopted: '2.7' }), /invalid adopted release/);
});

test('renderReport labels release notes untrusted and lists newer releases', () => {
  const releases = mod.normalizeReleases([release('v2.8.0', { body: 'removed tool x' })]);
  const newer = mod.selectNewerReleases(releases, 'v2.7.0');
  const report = mod.renderReport({ adopted: 'v2.7.0', releases, newer });
  assert.match(report, /untrusted external content/i);
  assert.match(report, /adopted: v2\.7\.0/);
  assert.match(report, /newer releases: v2\.8\.0/);
  assert.match(report, /removed tool x/);
  assert.match(report, /references\/opencode-release-adoption\.md/);
  const up = mod.renderReport({ adopted: 'v2.8.0', releases, newer: [] });
  assert.match(up, /Up to date/);
});

test('state file adopted matches ADOPTED_RELEASE constant', () => {
  const state = JSON.parse(fs.readFileSync(path.join(root, 'docs/opencode-release-state.json'), 'utf8'));
  assert.equal(state.adopted, mod.ADOPTED_RELEASE);
  assert.equal(state.schema, mod.STATE_SCHEMA);
});

test('CLI: --help exit 0; unknown/missing/invalid inputs exit 2', () => {
  assert.equal(run(['--help']).status, 0);
  assert.equal(run(['check', '--bogus']).status, 2);
  assert.equal(run(['nope']).status, 2);
  assert.equal(run(['check', '--releases-file', '/nonexistent/file.json', '--since', 'v2.7.0']).status, 2);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-opencode-upgrade-'));
  try {
    const bad = path.join(dir, 'bad.json');
    fs.writeFileSync(bad, '{not json');
    assert.equal(run(['check', '--releases-file', bad, '--since', 'v2.7.0']).status, 2);
    const link = path.join(dir, 'link.json');
    fs.symlinkSync(bad, link);
    assert.equal(run(['check', '--releases-file', link, '--since', 'v2.7.0']).status, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI: outdated fixture prints report and JSON; up-to-date fixture reports current', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-opencode-upgrade-'));
  try {
    const file = path.join(dir, 'releases.json');
    fs.writeFileSync(file, JSON.stringify([release('v2.7.0'), release('v2.8.0', { body: 'New release notes' })]));
    const md = run(['check', '--releases-file', file, '--since', 'v2.7.0']);
    assert.equal(md.status, 0, md.stderr);
    assert.match(md.stdout, /newer releases: v2\.8\.0/);
    assert.match(md.stdout, /New release notes/);
    assert.match(md.stdout, /untrusted external content/i);
    const js = run(['check', '--releases-file', file, '--since', 'v2.7.0', '--json']);
    assert.equal(js.status, 0, js.stderr);
    const out = JSON.parse(js.stdout);
    assert.equal(out.adopted, 'v2.7.0');
    assert.equal(out.latest, 'v2.8.0');
    assert.equal(out.outdated, true);
    assert.deepEqual(out.newer.map((r) => r.tag), ['v2.8.0']);
    const up = run(['check', '--releases-file', file, '--since', 'v2.8.0']);
    assert.equal(up.status, 0, up.stderr);
    assert.match(up.stdout, /Up to date/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('normalize sanitizes release line fields and rejects unsafe URLs', () => {
  const list = mod.normalizeReleases([
    release('v2.8.0', {
      name: 'bad\x1b[31m\nline',
      published_at: '2026-01-01\nINJECTED',
      html_url: 'https://evil.example/a\nInjected',
      body: 'ok\x00body',
    }),
  ]);
  assert.equal(list.length, 1);
  assert.ok(!/[\x00-\x1f\x7f]/.test(list[0].name));
  assert.ok(!/[\x00-\x1f\x7f]/.test(list[0].published));
  assert.equal(list[0].published, '2026-01-01 INJECTED');
  assert.equal(list[0].url, 'https://github.com/anomalyco/opencode/releases/tag/v2.8.0');
  assert.equal(list[0].body, 'okbody');
});

test('CLI: --state validation, invalid --since, and oversized releases file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-opencode-upgrade-'));
  try {
    const relFile = path.join(dir, 'releases.json');
    fs.writeFileSync(relFile, JSON.stringify([release('v2.7.0'), release('v2.8.0')]));
    const state = path.join(dir, 'state.json');
    fs.writeFileSync(state, JSON.stringify({ schema: mod.STATE_SCHEMA, adopted: 'v2.8.0' }));
    assert.equal(run(['check', '--releases-file', relFile, '--since', 'bad']).status, 2);
    const ok = run(['check', '--releases-file', relFile, '--state', state]);
    assert.equal(ok.status, 0, ok.stderr);
    assert.match(ok.stdout, /Up to date/);
    assert.equal(run(['check', '--releases-file', relFile, '--state', path.join(dir, 'missing.json')]).status, 2);
    const badState = path.join(dir, 'bad-state.json');
    fs.writeFileSync(badState, JSON.stringify({ schema: 'nope', adopted: 'v2.8.0' }));
    assert.equal(run(['check', '--releases-file', relFile, '--state', badState]).status, 2);
    assert.equal(run(['check', '--releases-file', relFile, '--since', 'v2.7.0', '--state', state]).status, 2);
    const big = path.join(dir, 'big.json');
    fs.writeFileSync(big, ' '.repeat(mod.MAX_RESPONSE_BYTES + 1));
    assert.equal(run(['check', '--releases-file', big, '--since', 'v2.7.0']).status, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI: invalid --since exits 2', () => {
  assert.equal(run(['check', '--since', '2.7.0']).status, 2);
});

test('CLI: --state valid overrides adopted (up to date)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-opencode-upgrade-'));
  try {
    const stateFile = path.join(dir, 'state.json');
    fs.writeFileSync(stateFile, JSON.stringify({ schema: mod.STATE_SCHEMA, adopted: 'v2.8.0', adopted_at: '2026-12-29', design: 'x', release_url: 'https://github.com/anomalyco/opencode/releases/tag/v2.8.0' }));
    const releasesFile = path.join(dir, 'releases.json');
    fs.writeFileSync(releasesFile, JSON.stringify([release('v2.7.0'), release('v2.8.0')]));
    const res = run(['check', '--releases-file', releasesFile, '--state', stateFile]);
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /Up to date/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI: missing --state exits 2', () => {
  assert.equal(run(['check', '--state', '/nonexistent/state.json']).status, 2);
});

test('CLI: bad-schema --state exits 2', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-opencode-upgrade-'));
  try {
    const stateFile = path.join(dir, 'state.json');
    fs.writeFileSync(stateFile, JSON.stringify({ schema: 'nope', adopted: 'v2.7.0' }));
    assert.equal(run(['check', '--state', stateFile]).status, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI: --since and --state together exits 2', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-opencode-upgrade-'));
  try {
    const stateFile = path.join(dir, 'state.json');
    fs.writeFileSync(stateFile, JSON.stringify({ schema: mod.STATE_SCHEMA, adopted: 'v2.7.0' }));
    assert.equal(run(['check', '--since', 'v2.7.0', '--state', stateFile]).status, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI: oversized --releases-file exits 2', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-opencode-upgrade-'));
  try {
    const file = path.join(dir, 'big.json');
    fs.writeFileSync(file, Buffer.alloc(mod.MAX_RESPONSE_BYTES + 1, 0x20));
    assert.equal(run(['check', '--releases-file', file, '--since', 'v2.7.0']).status, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
