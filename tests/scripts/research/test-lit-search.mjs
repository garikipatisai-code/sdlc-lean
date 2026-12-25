// Hermetic tests for scripts/research/lit-search.mjs (Phase C1, zero live network).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const repoRoot = path.resolve(import.meta.dirname, '../../..');
const scriptPath = path.join(repoRoot, 'scripts/research/lit-search.mjs');
const lit = await import(pathToFileURL(scriptPath).href);

const ARXIV_XML = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:arxiv="http://arxiv.org/schemas/atom">
  <entry>
    <id>http://arxiv.org/abs/2612.00001v1?utm_source=rss</id>
    <published>2026-12-10T00:00:00Z</published>
    <title>Sheaf &amp; HDC <b>Memory</b></title>
    <summary>${'Word '.repeat(90)}&lt;script&gt;alert(1)&lt;/script&gt;\x07</summary>
    <author><name>Alice Example</name></author>
    <author><name>Bob Test</name></author>
  </entry>
  <entry>
    <id>http://arxiv.org/abs/2401.00002v1</id>
    <published>2024-01-01T00:00:00Z</published>
    <title>Old Paper</title>
    <summary>Old summary</summary>
    <author><name>Carol Old</name></author>
  </entry>
</feed>`;

const OPENALEX_JSON = JSON.stringify({
  results: [
    {
      id: 'https://openalex.org/W1',
      title: 'Sheaf & HDC Memory (duplicate URL)',
      publication_year: 2026,
      doi: 'https://doi.org/10.1234/sheaf',
      cited_by_count: 17,
      primary_location: {
        landing_page_url: 'https://arxiv.org/abs/2612.00001v1/',
        source: { display_name: 'NeurIPS' },
      },
      authorships: [{ author: { display_name: 'Alice Example' } }],
      abstract_inverted_index: { Hello: [0], world: [1], from: [2], OpenAlex: [3] },
    },
    {
      id: 'https://openalex.org/W2',
      title: 'Novel Spectral Bound',
      publication_year: 2026,
      doi: 'https://doi.org/10.1234/spec',
      cited_by_count: 5,
      primary_location: {
        landing_page_url: 'https://example.org/paper?utm_campaign=x&id=42',
        source: { display_name: 'ICML' },
      },
      authorships: [{ author: { display_name: 'Dan Bound' } }],
      abstract_inverted_index: { Tight: [0], bound: [1] },
    },
  ],
});

const fakeResponse = (body, { status = 200, headers = {} } = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: { get: (k) => headers[k.toLowerCase()] ?? null },
  text: async () => body,
});

test('searchLiterature parses arXiv + OpenAlex, dedupes canonical URLs, sanitizes HTML/control chars, caps abstract', async () => {
  const seenUrls = [];
  const fetchFn = async (url, init) => {
    seenUrls.push(url);
    assert.equal(init.redirect, 'error');
    if (url.startsWith(lit.ALLOWED_ENDPOINTS.arxiv)) return fakeResponse(ARXIV_XML);
    if (url.startsWith(lit.ALLOWED_ENDPOINTS.openalex)) return fakeResponse(OPENALEX_JSON);
    throw new Error(`unexpected URL: ${url}`);
  };

  const res = await lit.searchLiterature({ query: 'sheaf hdc', source: 'both', limit: 8, since: '2025-01-01', fetchFn });
  assert.equal(seenUrls.length, 2);
  assert.equal(res.count, 2); // Old Paper filtered by since, OpenAlex dup of 2612.00001v1 deduped!
  const first = res.results[0];
  assert.equal(first.title, 'Sheaf & HDC Memory');
  assert.equal(first.primary_url, 'https://arxiv.org/abs/2612.00001v1');
  assert.ok(first.abstract_excerpt.length <= lit.MAX_ABSTRACT_CHARS);
  assert.ok(!/<b>|<script>|\x07/.test(first.abstract_excerpt));
  assert.equal(res.results[1].primary_url, 'https://example.org/paper?id=42');
  assert.equal(res.results[1].abstract_excerpt, 'Tight bound');
});

test('searchLiterature rejects oversize (>512 KB), timeout, and disallowed source', async () => {
  const hugeFetch = async () => fakeResponse('x'.repeat(lit.MAX_RESPONSE_BYTES + 10));
  await assert.rejects(
    lit.searchLiterature({ query: 'q', source: 'openalex', fetchFn: hugeFetch }),
    /byte cap/i,
  );

  const timeoutFetch = async () => {
    const err = new Error('The operation was aborted due to timeout');
    err.name = 'TimeoutError';
    throw err;
  };
  await assert.rejects(
    lit.searchLiterature({ query: 'q', source: 'arxiv', fetchFn: timeoutFetch }),
    /timeout/i,
  );

  await assert.rejects(
    lit.searchLiterature({ query: 'q', source: 'google', fetchFn: hugeFetch }),
    (err) => err.code === 'bad-args',
  );
});

test('CLI exits 2 on disallowed source or missing query', () => {
  assert.equal(spawnSync(process.execPath, [scriptPath, '--query', 'x', '--source', 'evil'], { encoding: 'utf8' }).status, 2);
  assert.equal(spawnSync(process.execPath, [scriptPath], { encoding: 'utf8' }).status, 2);
});

test('searchLiterature with source=both interleaves arXiv and OpenAlex before limit slice', async () => {
  const arxivXml = `<?xml version="1.0" encoding="UTF-8"?><feed xmlns="http://www.w3.org/2005/Atom">${
    [1, 2, 3, 4].map((n) => `<entry><id>https://arxiv.org/abs/2612.1000${n}</id><published>2026-12-0${n}T00:00:00Z</published><title>ArXiv ${n}</title><summary>S${n}</summary><author><name>A${n}</name></author></entry>`).join('')
  }</feed>`;
  const openalexJson = JSON.stringify({
    results: [1, 2, 3, 4].map((n) => ({
      id: `https://openalex.org/W100${n}`,
      title: `OpenAlex ${n}`,
      publication_year: 2026,
      primary_location: { landing_page_url: `https://example.org/oa/${n}`, source: { display_name: 'Venue' } },
      authorships: [{ author: { display_name: `O${n}` } }],
      abstract_inverted_index: { abstract: [0] },
    })),
  });
  const fetchFn = async (url) => {
    if (url.startsWith(lit.ALLOWED_ENDPOINTS.arxiv)) return fakeResponse(arxivXml);
    if (url.startsWith(lit.ALLOWED_ENDPOINTS.openalex)) return fakeResponse(openalexJson);
    throw new Error(`unexpected URL: ${url}`);
  };
  const res = await lit.searchLiterature({ query: 'x', source: 'both', limit: 4, fetchFn });
  assert.equal(res.count, 4);
  assert.deepEqual(res.results.map((r) => r.origin), ['arxiv', 'openalex', 'arxiv', 'openalex']);
  assert.deepEqual(res.results.map((r) => r.title), ['ArXiv 1', 'OpenAlex 1', 'ArXiv 2', 'OpenAlex 2']);
});
