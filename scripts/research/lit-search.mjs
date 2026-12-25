#!/usr/bin/env node
// scripts/research/lit-search.mjs
//
// Zero-dependency primary-literature search helper (arXiv + OpenAlex).
// Strict origin/path allowlist, redirect: 'error', 10s timeout, 512 KB cap,
// untrusted-content sanitization, canonical-URL deduplication.
//
// Usage:
//   node scripts/research/lit-search.mjs --query "<q>" [--source arxiv|openalex|both] [--limit 8] [--since YYYY-MM-DD] [--json]
//
// Exit codes:
//   0 - success (even 0 results)
//   1 - network / timeout / oversize / parse failure
//   2 - bad args / disallowed source

import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ALLOWED_ENDPOINTS = Object.freeze({
  arxiv: 'https://export.arxiv.org/api/query',
  openalex: 'https://api.openalex.org/works',
});
export const REQUEST_TIMEOUT_MS = 10_000;
export const MAX_RESPONSE_BYTES = 524_288; // 512 KB
export const MAX_ABSTRACT_CHARS = 280;
const DEFAULT_LIMIT = 8;
const MAX_LIMIT = 50;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TRACKING_PARAM_RE = /^(?:utm_.*|fbclid|gclid|msclkid|mc_.*|_ga)$/i;

const decodeEntities = (str) => (
  String(str ?? '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => {
      const code = Number.parseInt(n, 10);
      return code >= 32 && code <= 126 ? String.fromCharCode(code) : ' ';
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, h) => {
      const code = Number.parseInt(h, 16);
      return code >= 32 && code <= 126 ? String.fromCharCode(code) : ' ';
    })
);

export const sanitizeText = (raw, maxLen = 280) => {
  const cleaned = decodeEntities(String(raw ?? '').replace(/<[^>]*>/g, ' '))
    .replace(/[\x00-\x1F\x7F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (maxLen > 0 && cleaned.length > maxLen) return `${cleaned.slice(0, maxLen - 1)}…`;
  return cleaned;
};

export const canonicalizeUrl = (raw) => {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  try {
    const u = new URL(s);
    if (u.hostname === 'arxiv.org' && u.protocol === 'http:') u.protocol = 'https:';
    u.hash = '';
    for (const key of [...u.searchParams.keys()]) {
      if (TRACKING_PARAM_RE.test(key)) u.searchParams.delete(key);
    }
    u.searchParams.sort();
    if (u.pathname.length > 1 && u.pathname.endsWith('/')) {
      u.pathname = u.pathname.replace(/\/+$/, '') || '/';
    }
    return u.href;
  } catch {
    return s;
  }
};

const reconstructAbstract = (inverted) => {
  if (!inverted || typeof inverted !== 'object' || Array.isArray(inverted)) return '';
  const words = [];
  for (const [word, positions] of Object.entries(inverted)) {
    if (!Array.isArray(positions)) continue;
    for (const pos of positions) {
      if (Number.isInteger(pos) && pos >= 0 && pos < 10_000) {
        words[pos] = word;
      }
    }
  }
  return sanitizeText(words.filter(Boolean).join(' '), MAX_ABSTRACT_CHARS);
};

const assertAllowedUrl = (urlStr) => {
  const u = new URL(urlStr);
  const base = `${u.protocol}//${u.host}${u.pathname}`;
  if (base !== ALLOWED_ENDPOINTS.arxiv && base !== ALLOWED_ENDPOINTS.openalex) {
    throw new Error(`disallowed endpoint: ${base}`);
  }
};

const fetchBoundedText = async (urlStr, fetchFn = globalThis.fetch, timeoutMs = REQUEST_TIMEOUT_MS, maxBytes = MAX_RESPONSE_BYTES) => {
  assertAllowedUrl(urlStr);
  if (typeof fetchFn !== 'function') throw new Error('fetch function unavailable');
  const signal = typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(timeoutMs) : undefined;
  const res = await fetchFn(urlStr, {
    method: 'GET',
    redirect: 'error',
    headers: { Accept: 'application/atom+xml, application/json;q=0.9, */*;q=0.1', 'User-Agent': 'sdlc-lean-lit-search/1.0' },
    ...(signal ? { signal } : {}),
  });
  if (!res || !res.ok) {
    throw new Error(`HTTP ${res ? res.status : 'error'} from ${new URL(urlStr).host}`);
  }
  const clHeader = res.headers && typeof res.headers.get === 'function' ? res.headers.get('content-length') : null;
  if (clHeader !== null && Number.isFinite(Number(clHeader)) && Number(clHeader) > maxBytes) {
    throw new Error(`response exceeds ${maxBytes} byte cap (content-length=${clHeader})`);
  }
  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const buf = Buffer.from(value);
        total += buf.length;
        if (total > maxBytes) {
          try { await reader.cancel(); } catch { /* ignore */ }
          throw new Error(`response exceeds ${maxBytes} byte cap`);
        }
        chunks.push(buf);
      }
    } finally {
      try { reader.releaseLock(); } catch { /* ignore */ }
    }
    return Buffer.concat(chunks, total).toString('utf8');
  }
  const text = await res.text();
  if (Buffer.byteLength(text, 'utf8') > maxBytes) {
    throw new Error(`response exceeds ${maxBytes} byte cap`);
  }
  return text;
};

const tagValue = (block, tag) => {
  const m = block.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'i'));
  return m ? m[1] : '';
};

export const parseArxivAtom = (xmlText, { since } = {}) => {
  const entries = [];
  const entryRe = /<entry\b[^>]*>([\s\S]*?)<\/entry>/gi;
  let m;
  while ((m = entryRe.exec(String(xmlText ?? ''))) !== null) {
    const block = m[1];
    const published = sanitizeText(tagValue(block, 'published'), 32);
    const pubDate = published.slice(0, 10);
    if (since && pubDate && pubDate < since) continue;
    const rawId = sanitizeText(tagValue(block, 'id'), 256);
    const primaryUrl = canonicalizeUrl(rawId);
    const arxivMatch = primaryUrl.match(/arxiv\.org\/abs\/([^/?#]+)/i);
    const doiMatch = sanitizeText(tagValue(block, 'arxiv:doi'), 128);
    const authors = [];
    const authorRe = /<author\b[^>]*>[\s\S]*?<name\b[^>]*>([\s\S]*?)<\/name>[\s\S]*?<\/author>/gi;
    let am;
    while ((am = authorRe.exec(block)) !== null) {
      const name = sanitizeText(am[1], 80);
      if (name) authors.push(name);
    }
    const year = /^\d{4}/.test(pubDate) ? Number.parseInt(pubDate.slice(0, 4), 10) : null;
    entries.push({
      title: sanitizeText(tagValue(block, 'title'), 200),
      authors: authors.slice(0, 5).join(', '),
      year,
      primary_url: primaryUrl,
      doi_or_arxiv_id: doiMatch || (arxivMatch ? `arXiv:${arxivMatch[1]}` : ''),
      venue: sanitizeText(tagValue(block, 'arxiv:journal_ref'), 100) || 'arXiv',
      cited_by: null,
      abstract_excerpt: sanitizeText(tagValue(block, 'summary'), MAX_ABSTRACT_CHARS),
      origin: 'arxiv',
    });
  }
  return entries;
};

export const parseOpenAlexJson = (jsonText) => {
  const data = JSON.parse(jsonText);
  if (!data || typeof data !== 'object' || !Array.isArray(data.results)) {
    throw new Error('unexpected OpenAlex JSON shape');
  }
  const out = [];
  for (const w of data.results) {
    if (!w || typeof w !== 'object') continue;
    const primaryLoc = w.primary_location && typeof w.primary_location === 'object' ? w.primary_location : null;
    const rawUrl = primaryLoc?.landing_page_url || w.doi || w.id || '';
    const doi = typeof w.doi === 'string' ? w.doi.replace(/^https?:\/\/doi\.org\//i, '') : '';
    const authorships = Array.isArray(w.authorships) ? w.authorships : [];
    const authors = authorships
      .map((a) => sanitizeText(a?.author?.display_name || '', 80))
      .filter(Boolean)
      .slice(0, 5)
      .join(', ');
    const venue = sanitizeText(primaryLoc?.source?.display_name || '', 100);
    out.push({
      title: sanitizeText(w.title || w.display_name || '', 200),
      authors,
      year: typeof w.publication_year === 'number' ? w.publication_year : null,
      primary_url: canonicalizeUrl(rawUrl),
      doi_or_arxiv_id: sanitizeText(doi || w.id || '', 128),
      venue,
      cited_by: typeof w.cited_by_count === 'number' ? w.cited_by_count : null,
      abstract_excerpt: reconstructAbstract(w.abstract_inverted_index),
      origin: 'openalex',
    });
  }
  return out;
};

export const dedupeResults = (results) => {
  const seen = new Set();
  const out = [];
  for (const r of results) {
    const urlKey = canonicalizeUrl(r.primary_url);
    const key = urlKey || `${r.origin}:${r.doi_or_arxiv_id}:${r.title.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...r, primary_url: urlKey });
  }
  return out;
};

export const searchLiterature = async ({ query, source = 'both', limit = DEFAULT_LIMIT, since, fetchFn = globalThis.fetch, timeoutMs = REQUEST_TIMEOUT_MS, maxBytes = MAX_RESPONSE_BYTES } = {}) => {
  const q = typeof query === 'string' ? query.trim() : '';
  if (!q) {
    const err = new Error('--query requires a non-empty string');
    err.code = 'bad-args';
    throw err;
  }
  if (!['arxiv', 'openalex', 'both'].includes(source)) {
    const err = new Error(`disallowed source "${source}" (expected arxiv|openalex|both)`);
    err.code = 'bad-args';
    throw err;
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    const err = new Error(`--limit must be an integer between 1 and ${MAX_LIMIT}`);
    err.code = 'bad-args';
    throw err;
  }
  if (since !== undefined && !DATE_RE.test(since)) {
    const err = new Error(`--since must be YYYY-MM-DD, got "${since}"`);
    err.code = 'bad-args';
    throw err;
  }

  let arxivRows = [];
  let openalexRows = [];
  if (source === 'arxiv' || source === 'both') {
    const url = `${ALLOWED_ENDPOINTS.arxiv}?search_query=all:${encodeURIComponent(q)}&start=0&max_results=${limit}&sortBy=submittedDate&sortOrder=descending`;
    const xml = await fetchBoundedText(url, fetchFn, timeoutMs, maxBytes);
    arxivRows = parseArxivAtom(xml, { since });
  }
  if (source === 'openalex' || source === 'both') {
    const params = new URLSearchParams({ search: q, 'per-page': String(limit) });
    if (since) params.set('filter', `from_publication_date:${since}`);
    const url = `${ALLOWED_ENDPOINTS.openalex}?${params.toString()}`;
    const json = await fetchBoundedText(url, fetchFn, timeoutMs, maxBytes);
    openalexRows = parseOpenAlexJson(json);
  }
  const collected = [];
  if (source === 'both') {
    const maxLen = Math.max(arxivRows.length, openalexRows.length);
    for (let i = 0; i < maxLen; i += 1) {
      if (i < arxivRows.length) collected.push(arxivRows[i]);
      if (i < openalexRows.length) collected.push(openalexRows[i]);
    }
  } else {
    collected.push(...arxivRows, ...openalexRows);
  }
  const results = dedupeResults(collected).slice(0, limit);
  return { query: q, source, count: results.length, results };
};

const escCell = (v) => String(v ?? '').replace(/\|/g, '\\|');

const formatMarkdown = (payload) => {
  const lines = [
    '| title | authors | year | primary_url | doi_or_arxiv_id | venue | cited_by | abstract_excerpt |',
    '|---|---|---:|---|---|---|---:|---|',
  ];
  for (const r of payload.results) {
    lines.push(
      `| ${escCell(r.title)} | ${escCell(r.authors)} | ${r.year ?? ''} | ${escCell(r.primary_url)} | ${escCell(r.doi_or_arxiv_id)} | ${escCell(r.venue)} | ${r.cited_by ?? ''} | ${escCell(r.abstract_excerpt)} |`,
    );
  }
  return lines.join('\n');
};

const usage = () => (
  'Usage: node scripts/research/lit-search.mjs --query "<q>" [--source arxiv|openalex|both] [--limit 8] [--since YYYY-MM-DD] [--json]'
);

const parseCliArgs = (argv) => {
  const opts = { query: '', source: 'both', limit: DEFAULT_LIMIT, since: undefined, json: false };
  const takeValue = (flag, idx) => {
    const val = argv[idx + 1];
    if (val === undefined || val.startsWith('--')) {
      const err = new Error(`${flag} requires a value`);
      err.code = 'bad-args';
      throw err;
    }
    return val;
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--query') { opts.query = takeValue(arg, i); i += 1; }
    else if (arg === '--source') { opts.source = takeValue(arg, i); i += 1; }
    else if (arg === '--limit') { opts.limit = Number(takeValue(arg, i)); i += 1; }
    else if (arg === '--since') { opts.since = takeValue(arg, i); i += 1; }
    else if (arg === '--json') { opts.json = true; }
    else if (arg === '--help' || arg === '-h') { return { help: true }; }
    else {
      const err = new Error(`unknown argument: ${arg}`);
      err.code = 'bad-args';
      throw err;
    }
  }
  return opts;
};

const main = async () => {
  try {
    const opts = parseCliArgs(process.argv.slice(2));
    if (opts.help) {
      console.log(usage());
      process.exit(0);
    }
    const payload = await searchLiterature(opts);
    if (opts.json) console.log(JSON.stringify(payload, null, 2));
    else console.log(formatMarkdown(payload));
    process.exit(0);
  } catch (err) {
    const code = err && err.code === 'bad-args' ? 2 : 1;
    console.error(`lit-search: ERROR: ${err && err.message ? err.message : String(err)}`);
    process.exit(code);
  }
};

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) await main();
