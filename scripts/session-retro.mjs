#!/usr/bin/env node
/**
 * Zero-spend read-only OpenCode session retrospective CLI (zero dependencies).
 *
 * Works on Node 20/22/24: prefers `node:sqlite` (DatabaseSync readOnly) and
 * falls back to `python3` sqlite3 `?mode=ro` URI on older Node versions.
 * Queries ONLY the last N root orchestrator sessions and their direct children
 * via indexed `WHERE session_id IN (...)` lookups so it stays <2s even on
 * multi-gigabyte `opencode.db` files.
 *
 * Usage:
 *   node scripts/session-retro.mjs [--limit 5] [--repo <substr>] [--db <path>] [--include-tmp] [--json]
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const AGENT_STEP_LIMITS = Object.freeze({
  implementer: 32,
  'test-writer': 20,
  debugger: 20,
  verifier: 20,
  explorer: 18,
  'code-reviewer': 24,
  'security-reviewer': 24,
});

const CRITIC_AGENTS = new Set(['code-reviewer', 'security-reviewer']);
const RECON_TOOLS = new Set(['read', 'grep', 'glob']);
const EDIT_TOOLS = new Set(['edit', 'write', 'patch', 'apply_patch']);
const SHELL_TOOLS = new Set(['bash', 'shell']);
const BRIEF_TOOLS = new Set(['subagent', 'task']);
const _REPO_WRITE_EXT_RE = /\.(?:py|js|mjs|cjs|ts|tsx|jsx|json|jsonc|yaml|yml|toml|md|sh|sql|rs|go|c|cc|cpp|h|hpp|html|css)$/i;
const _SNIPPET_RE = /```|(?:^|[\s(`])[\w./-]+\.[A-Za-z0-9]+:\d+(?:-\d+)?\b|#L\d+/;
const _NEG_CONSTRAINT_RE = /\b(?:do not|don't|never|no edits|no commit|only edit|out-of-scope|must not|read-only)\b/i;
const _STEP_LIMIT_RE = /maximum steps|step limit reached|steps exhausted/i;

const _loadParseBashWriteTargets = async () => {
  const candidates = [
    path.resolve(import.meta.dirname, '..', 'plugins', 'sdlc-lean.js'),
    path.resolve(import.meta.dirname, '..', '.opencode', 'plugins', 'sdlc-lean.js'),
  ];
  for (const candidate of candidates) {
    try {
      const mod = await import(pathToFileURL(candidate).href);
      if (typeof mod.parseBashWriteTargets === 'function') return mod.parseBashWriteTargets;
    } catch {
      // try next layout
    }
  }
  return (command) => {
    const s = String(command ?? '');
    const out = [];
    for (const m of s.matchAll(/\b(?:cat|echo|printf)\b[^>]*?(?:^|[^-=<])>{1,2}\s*(?:"([^"]+)"|'([^']+)'|([^\s'";|&<>]+))/g)) {
      const t = m[1] ?? m[2] ?? m[3] ?? '';
      if (t && t !== '/dev/null') out.push(t);
    }
    return [...new Set(out)];
  };
};

const _parseBashWriteTargets = await _loadParseBashWriteTargets();

export const defaultDbPath = (env = process.env) => {
  const e = env && typeof env === 'object' ? env : process.env;
  const xdg = typeof e.XDG_DATA_HOME === 'string' && e.XDG_DATA_HOME.trim() !== ''
    ? e.XDG_DATA_HOME.trim()
    : path.join(os.homedir(), '.local', 'share');
  return path.join(xdg, 'opencode', 'opencode.db');
};

const _parseJsonSafe = (raw) => {
  if (raw && typeof raw === 'object') return raw;
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

const _round = (val, digits = 1) => {
  const f = 10 ** digits;
  return Math.round((Number.isFinite(val) ? val : 0) * f) / f;
};

const _median = (nums) => {
  if (!nums.length) return 0;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return Math.round((sorted[mid - 1] + sorted[mid]) / 2);
};

const _isShellFileRead = (cmd) => {
  const segments = cmd.split(/[;&|\n]/);
  for (const raw of segments) {
    const seg = raw.trim();
    if (!seg) continue;
    if (/^(?:sed\s+-n|head|tail|nl|awk)\b/.test(seg)) return true;
    if (/^cat\s+/.test(seg) && !/^cat\s*(?:>{1,2}|<<)/.test(seg)) return true;
  }
  return false;
};

const _isInsideRepoWrite = (target, rootDir, cmd) => {
  if (!target || target === '/dev/null') return false;
  if (!rootDir || !path.isAbsolute(rootDir)) {
    return !target.startsWith('/tmp/') && target !== '/tmp' && !target.startsWith('/var/tmp/')
      && _REPO_WRITE_EXT_RE.test(target);
  }
  let baseDir = path.resolve(rootDir);
  const cdMatch = cmd.match(/^\s*cd\s+(['"]?)([^\s'";|&]+)\1\s*(?:&&|;)/);
  if (cdMatch && cdMatch[2]) {
    baseDir = path.isAbsolute(cdMatch[2]) ? path.resolve(cdMatch[2]) : path.resolve(baseDir, cdMatch[2]);
  }
  const absTarget = path.isAbsolute(target) ? path.resolve(target) : path.resolve(baseDir, target);
  const resolvedRoot = path.resolve(rootDir);
  const inside = absTarget === resolvedRoot || absTarget.startsWith(resolvedRoot + path.sep);
  return inside && _REPO_WRITE_EXT_RE.test(absTarget);
};

const _extractToolPart = (raw) => {
  const obj = _parseJsonSafe(raw?.data) || (raw && typeof raw === 'object' ? raw : null);
  if (!obj) return null;
  const type = raw?.type ?? obj.type;
  if (type && type !== 'tool' && type !== 'tool-call') return null;
  const name = String(obj.name ?? obj.tool ?? obj.toolName ?? '').trim();
  if (!name) return null;
  const state = obj.state && typeof obj.state === 'object' ? obj.state : {};
  const input = state.input ?? obj.input ?? obj.args ?? {};
  const status = state.status ?? obj.status ?? '';
  const error = state.error ?? obj.error ?? null;
  return { name, input: (input && typeof input === 'object' ? input : {}), status, error };
};

const _errorText = (err) => {
  if (!err) return '';
  if (typeof err === 'string') return err;
  if (typeof err === 'object') {
    return `${err.type ?? ''} ${err.message ?? ''} ${JSON.stringify(err)}`;
  }
  return String(err);
};

const _extractMessages = (rows) => {
  if (!Array.isArray(rows)) return [];
  const list = rows.map((m, idx) => {
    const data = _parseJsonSafe(m?.data);
    return {
      seq: typeof m?.seq === 'number' ? m.seq : idx,
      type: String(m?.type ?? data?.role ?? ''),
      finish: m?.finish ?? data?.finish ?? null,
      error: m?.error ?? data?.error ?? null,
      text: typeof m?.text === 'string' ? m.text : (typeof data?.text === 'string' ? data.text : ''),
    };
  });
  list.sort((a, b) => a.seq - b.seq);
  return list;
};

/**
 * Pure analysis core (zero I/O). Summarizes root orchestrator sessions and
 * their direct child subagent sessions.
 */
export const analyzeSessions = (sessions, messagesBySession = {}, partsBySession = {}, opts = {}) => {
  const list = Array.isArray(sessions) ? sessions : [];
  const includeTmp = opts?.includeTmp === true;
  const repoFilter = typeof opts?.repo === 'string' && opts.repo.trim() !== '' ? opts.repo.trim() : null;

  const childrenByParent = new Map();
  const rootCandidates = [];
  for (const s of list) {
    if (!s || typeof s !== 'object') continue;
    const parentId = s.parent_id ?? s.parentID ?? null;
    if (parentId) {
      if (!childrenByParent.has(parentId)) childrenByParent.set(parentId, []);
      childrenByParent.get(parentId).push(s);
    } else if (s.agent === 'orchestrator') {
      const dir = String(s.directory ?? '');
      if (!includeTmp && dir.startsWith('/tmp')) continue;
      if (repoFilter && !dir.includes(repoFilter)) continue;
      rootCandidates.push(s);
    }
  }

  rootCandidates.sort((a, b) => {
    const ta = typeof a.time_updated === 'number' ? a.time_updated : Date.parse(a.updated_at || '') || 0;
    const tb = typeof b.time_updated === 'number' ? b.time_updated : Date.parse(b.updated_at || '') || 0;
    return tb - ta;
  });

  const roots = rootCandidates.map((root) => {
    const kids = childrenByParent.get(root.id) || [];
    const byAgent = {};
    let criticsCost = 0;
    let childrenCost = 0;
    let interruptedStalls = 0;
    let lastStepCutoffs = 0;
    const implementerTurns = [];

    const hygiene = {
      shell_file_reads: 0,
      shell_repo_writes: 0,
      edit_errors: 0,
      external_dir_denials: 0,
      root_recon_calls: 0,
    };
    const adoption = {
      spec_check: 0,
      metric_gate: 0,
      experiment_ledger: 0,
      code_outline: 0,
      ast_grep: 0,
      ruff: 0,
      pyright: 0,
      skill: 0,
    };

    const tallyAdoption = (toolName, cmd) => {
      if (toolName === 'skill') {
        adoption.skill += 1;
        return;
      }
      if (!cmd) return;
      if (/spec-check\.mjs/.test(cmd)) adoption.spec_check += 1;
      if (/metric-gate\.mjs/.test(cmd)) adoption.metric_gate += 1;
      if (/experiment-ledger\.mjs/.test(cmd)) adoption.experiment_ledger += 1;
      if (/code-outline\.mjs/.test(cmd)) adoption.code_outline += 1;
      if (/\bast-grep\b/.test(cmd)) adoption.ast_grep += 1;
      if (/\bruff\b/.test(cmd)) adoption.ruff += 1;
      if (/\bpyright\b/.test(cmd)) adoption.pyright += 1;
    };

    const scanParts = (parts, isRoot, rootDir) => {
      const briefBytes = [];
      let briefCount = 0;
      let snippetCount = 0;
      let negCount = 0;

      for (const rawPart of (Array.isArray(parts) ? parts : [])) {
        const part = _extractToolPart(rawPart);
        if (!part) continue;
        const errStr = _errorText(part.error);
        if (errStr.includes('external_directory')) hygiene.external_dir_denials += 1;
        if (EDIT_TOOLS.has(part.name) && part.status === 'error') hygiene.edit_errors += 1;

        if (isRoot && RECON_TOOLS.has(part.name)) {
          hygiene.root_recon_calls += 1;
        }
        if (isRoot && BRIEF_TOOLS.has(part.name)) {
          const prompt = String(part.input?.prompt ?? part.input?.task ?? '');
          briefCount += 1;
          briefBytes.push(Buffer.byteLength(prompt, 'utf8'));
          if (_SNIPPET_RE.test(prompt)) snippetCount += 1;
          if (_NEG_CONSTRAINT_RE.test(prompt)) negCount += 1;
        }

        const cmd = SHELL_TOOLS.has(part.name)
          ? String(part.input?.command ?? part.input?.cmd ?? '')
          : '';
        tallyAdoption(part.name, cmd);
        if (!isRoot && cmd) {
          if (_isShellFileRead(cmd)) hygiene.shell_file_reads += 1;
          const targets = _parseBashWriteTargets(cmd);
          if (targets.some((t) => _isInsideRepoWrite(t, rootDir, cmd))) {
            hygiene.shell_repo_writes += 1;
          }
        }
      }

      return {
        count: briefCount,
        median_bytes: _median(briefBytes),
        snippet_pct: briefCount ? _round((snippetCount / briefCount) * 100) : 0,
        neg_constraint_pct: briefCount ? _round((negCount / briefCount) * 100) : 0,
      };
    };

    const rootDir = String(root.directory ?? '');
    const briefs = scanParts(partsBySession?.[root.id], true, rootDir);

    for (const child of kids) {
      const ag = String(child.agent || 'unknown');
      byAgent[ag] = (byAgent[ag] || 0) + 1;
      const cCost = Number(child.cost || 0);
      childrenCost += cCost;
      if (CRITIC_AGENTS.has(ag)) criticsCost += cCost;

      const msgs = _extractMessages(messagesBySession?.[child.id]);
      const outcome = child.idle_outcome ?? null;
      const aborted = msgs.some((m) => {
        const e = _errorText(m.error);
        return /aborted|interrupted/i.test(e);
      });
      if (outcome === 'interrupted' || aborted) {
        interruptedStalls += 1;
      }

      let assistantTotal = 0;
      let segTurns = 0;
      let explicitCutoff = false;
      const stepLimit = AGENT_STEP_LIMITS[ag] ?? null;
      for (const m of msgs) {
        if (m.type === 'user') {
          if (stepLimit !== null && segTurns >= stepLimit) lastStepCutoffs += 1;
          segTurns = 0;
        } else if (m.type === 'assistant') {
          assistantTotal += 1;
          segTurns += 1;
          if (m.finish === 'length' || (m.text && _STEP_LIMIT_RE.test(m.text))) {
            explicitCutoff = true;
          }
        } else if (m.text && _STEP_LIMIT_RE.test(m.text)) {
          explicitCutoff = true;
        }
      }
      if (stepLimit !== null && segTurns >= stepLimit) lastStepCutoffs += 1;
      else if (explicitCutoff) lastStepCutoffs += 1;

      if (ag === 'implementer') {
        implementerTurns.push(assistantTotal);
      }

      scanParts(partsBySession?.[child.id], false, String(child.directory || rootDir));
    }

    const rootCost = Number(root.cost || 0);
    const totalCost = rootCost + childrenCost;
    const tokIn = Number(root.tokens_input || 0);
    const tokCache = Number(root.tokens_cache_read || 0);
    const cacheDenom = tokIn + tokCache;
    const cacheHitPct = cacheDenom > 0 ? _round((tokCache / cacheDenom) * 100) : 0;

    const avgImpl = implementerTurns.length
      ? _round(implementerTurns.reduce((a, b) => a + b, 0) / implementerTurns.length)
      : 0;
    const maxImpl = implementerTurns.length ? Math.max(...implementerTurns) : 0;

    const updatedRaw = root.time_updated ?? root.updated_at ?? null;
    const updatedAt = typeof updatedRaw === 'number' && Number.isFinite(updatedRaw)
      ? new Date(updatedRaw).toISOString()
      : (typeof updatedRaw === 'string' ? updatedRaw : null);

    return {
      id: root.id,
      title: String(root.title ?? ''),
      directory: rootDir,
      updated_at: updatedAt,
      cost: {
        root: _round(rootCost, 4),
        critics: _round(criticsCost, 4),
        total: _round(totalCost, 4),
      },
      cache_hit_pct: cacheHitPct,
      children: {
        total: kids.length,
        by_agent: byAgent,
        interrupted_stalls: interruptedStalls,
        last_step_cutoffs: lastStepCutoffs,
        avg_implementer_turns: avgImpl,
        max_implementer_turns: maxImpl,
      },
      briefs,
      hygiene,
      adoption,
    };
  });

  return {
    generated_at: new Date().toISOString(),
    roots,
  };
};

const _chunk = (arr, size = 200) => {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
};

const _loadViaNodeSqlite = async (dbPath, { limit, repo, includeTmp }) => {
  const mod = await import('node:sqlite');
  if (typeof mod?.DatabaseSync !== 'function') {
    const err = new Error('node:sqlite DatabaseSync unavailable');
    err.code = 'ERR_NO_NODE_SQLITE';
    throw err;
  }
  const db = new mod.DatabaseSync(dbPath, { readOnly: true });
  try {
    const clauses = ["parent_id IS NULL", "agent = 'orchestrator'"];
    const params = [];
    if (!includeTmp) clauses.push("directory NOT LIKE '/tmp%'");
    if (repo) {
      clauses.push('directory LIKE ?');
      params.push(`%${repo}%`);
    }
    params.push(limit);
    const rootSql = `
      SELECT id, parent_id, directory, title, agent, model, cost,
             tokens_input, tokens_output, tokens_cache_read, idle_outcome,
             time_created, time_updated
      FROM session_v2
      WHERE ${clauses.join(' AND ')}
      ORDER BY time_updated DESC
      LIMIT ?
    `;
    const roots = db.prepare(rootSql).all(...params);
    if (!roots.length) return { sessions: [], messagesBySession: {}, partsBySession: {} };

    const rootIds = roots.map((r) => r.id);
    const children = [];
    for (const chunk of _chunk(rootIds)) {
      const ph = chunk.map(() => '?').join(',');
      const rows = db.prepare(`
        SELECT id, parent_id, directory, title, agent, model, cost,
               tokens_input, tokens_output, tokens_cache_read, idle_outcome,
               time_created, time_updated
        FROM session_v2
        WHERE parent_id IN (${ph})
      `).all(...chunk);
      children.push(...rows);
    }

    const sessions = [...roots, ...children];
    const allIds = sessions.map((s) => s.id);
    const messagesBySession = {};
    const partsBySession = {};

    for (const chunk of _chunk(allIds)) {
      const ph = chunk.map(() => '?').join(',');
      const msgRows = db.prepare(`
        SELECT session_id, type, seq,
               json_extract(data, '$.finish') AS finish,
               json_extract(data, '$.error') AS error
        FROM session_message
        WHERE session_id IN (${ph}) AND type IN ('user', 'assistant', 'idle')
        ORDER BY session_id, seq
      `).all(...chunk);
      for (const m of msgRows) {
        if (!messagesBySession[m.session_id]) messagesBySession[m.session_id] = [];
        messagesBySession[m.session_id].push({
          seq: m.seq,
          type: m.type,
          finish: m.finish ?? null,
          error: _parseJsonSafe(m.error) ?? m.error ?? null,
        });
      }

      const partRows = db.prepare(`
        SELECT session_id, type, data
        FROM session_part
        WHERE session_id IN (${ph}) AND type = 'tool'
      `).all(...chunk);
      for (const p of partRows) {
        if (!partsBySession[p.session_id]) partsBySession[p.session_id] = [];
        partsBySession[p.session_id].push({ type: p.type, data: p.data });
      }
    }

    return { sessions, messagesBySession, partsBySession };
  } finally {
    db.close();
  }
};

const _PY_QUERY_SCRIPT = `
import json, os, sqlite3, sys, urllib.parse
db_path, limit_s, repo, inc_tmp = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
if os.path.islink(db_path) or not os.path.isfile(db_path):
    sys.stderr.write("refused: symlinked or non-regular db\\n")
    sys.exit(2)
uri = "file:" + urllib.parse.quote(db_path, safe="/") + "?mode=ro"
con = sqlite3.connect(uri, uri=True)
con.row_factory = sqlite3.Row
try:
    clauses = ["parent_id IS NULL", "agent = 'orchestrator'"]
    params = []
    if inc_tmp != "1":
        clauses.append("directory NOT LIKE '/tmp%'")
    if repo:
        clauses.append("directory LIKE ?")
        params.append("%" + repo + "%")
    params.append(int(limit_s))
    roots = [dict(r) for r in con.execute(
        "SELECT id, parent_id, directory, title, agent, model, cost, "
        "tokens_input, tokens_output, tokens_cache_read, idle_outcome, "
        "time_created, time_updated FROM session_v2 WHERE " + " AND ".join(clauses) +
        " ORDER BY time_updated DESC LIMIT ?", params
    ).fetchall()]
    if not roots:
        print(json.dumps({"sessions": [], "messagesBySession": {}, "partsBySession": {}}))
        sys.exit(0)
    children = []
    rids = [r["id"] for r in roots]
    for i in range(0, len(rids), 200):
        ch = rids[i:i+200]
        ph = ",".join("?" * len(ch))
        children.extend(dict(r) for r in con.execute(
            f"SELECT id, parent_id, directory, title, agent, model, cost, "
            f"tokens_input, tokens_output, tokens_cache_read, idle_outcome, "
            f"time_created, time_updated FROM session_v2 WHERE parent_id IN ({ph})", ch
        ).fetchall())
    sessions = roots + children
    all_ids = [s["id"] for s in sessions]
    msgs = {}
    parts = {}
    for i in range(0, len(all_ids), 200):
        ch = all_ids[i:i+200]
        ph = ",".join("?" * len(ch))
        for m in con.execute(
            f"SELECT session_id, type, seq, json_extract(data, '$.finish') AS finish, "
            f"json_extract(data, '$.error') AS error FROM session_message "
            f"WHERE session_id IN ({ph}) AND type IN ('user', 'assistant', 'idle') "
            f"ORDER BY session_id, seq", ch
        ):
            err = m["error"]
            if isinstance(err, str) and err.startswith("{"):
                try:
                    err = json.loads(err)
                except Exception:
                    pass
            msgs.setdefault(m["session_id"], []).append({
                "seq": m["seq"], "type": m["type"], "finish": m["finish"], "error": err
            })
        for p in con.execute(
            f"SELECT session_id, type, data FROM session_part "
            f"WHERE session_id IN ({ph}) AND type = 'tool'", ch
        ):
            parts.setdefault(p["session_id"], []).append({"type": p["type"], "data": p["data"]})
    print(json.dumps({"sessions": sessions, "messagesBySession": msgs, "partsBySession": parts}))
finally:
    con.close()
`;

const _loadViaPython = (dbPath, { limit, repo, includeTmp }) => {
  const res = spawnSync(
    'python3',
    ['-c', _PY_QUERY_SCRIPT, dbPath, String(limit), repo || '', includeTmp ? '1' : '0'],
    { shell: false, timeout: 15000, maxBuffer: 64 * 1024 * 1024, encoding: 'utf8' },
  );
  if (!res || res.error) {
    const err = new Error(`python3 sqlite3 fallback failed: ${res?.error?.message || 'spawn error'}`);
    err.code = 'ERR_DB_FALLBACK';
    throw err;
  }
  if (res.status !== 0) {
    const err = new Error((res.stderr || `python3 exited ${res.status}`).trim());
    err.code = res.status === 2 ? 'EINVAL_SYMLINK' : 'ERR_DB_FALLBACK';
    throw err;
  }
  return JSON.parse(res.stdout || '{}');
};

/**
 * Safely open an OpenCode SQLite DB strictly read-only, refusing symlinks and
 * non-regular files. Prefers `node:sqlite`, falling back to `python3` sqlite3
 * on Node 20.
 */
export const loadOpenCodeDb = async (dbPath, opts = {}) => {
  const target = typeof dbPath === 'string' && dbPath.trim() !== '' ? path.resolve(dbPath.trim()) : defaultDbPath();
  let st;
  try {
    st = fs.lstatSync(target);
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      const e = new Error(`OpenCode database not found: ${target}`);
      e.code = 'ENOENT';
      throw e;
    }
    throw err;
  }
  if (st.isSymbolicLink() || !st.isFile()) {
    const e = new Error(`Refusing symlinked or non-regular database: ${target}`);
    e.code = 'EINVAL_SYMLINK';
    throw e;
  }

  const rawLimit = Number(opts?.limit ?? 5);
  const limit = Number.isInteger(rawLimit) && rawLimit >= 1 ? Math.min(rawLimit, 50) : 5;
  const queryOpts = {
    limit,
    repo: typeof opts?.repo === 'string' && opts.repo.trim() !== '' ? opts.repo.trim() : null,
    includeTmp: opts?.includeTmp === true,
  };

  if (opts?.forcePython !== true) {
    try {
      return await _loadViaNodeSqlite(target, queryOpts);
    } catch (err) {
      const code = err?.code;
      const msg = String(err?.message || '');
      const unavailable = code === 'ERR_UNKNOWN_BUILTIN_MODULE'
        || code === 'ERR_MODULE_NOT_FOUND'
        || code === 'ERR_NO_NODE_SQLITE'
        || /No such built-in module|Cannot find package 'node:sqlite'/i.test(msg);
      if (!unavailable) throw err;
    }
  }
  return _loadViaPython(target, queryOpts);
};

export const formatRetroTable = (report) => {
  const roots = Array.isArray(report?.roots) ? report.roots : [];
  if (!roots.length) return 'No matching root orchestrator sessions found.\n';
  const lines = [
    '| Session | Title | Cost (tot/crit) | Cache% | Kids (stalls/cut) | Impl avg/max | Briefs (medB/snip%) | Reads/Wr/Ext/Recon | Ruff/Pyr/Out/Spec | Flags |',
    '|---|---|---|---|---|---|---|---|---|---|',
  ];
  for (const r of roots) {
    const flags = [];
    if (r.children.interrupted_stalls > 0) flags.push(`stalls:${r.children.interrupted_stalls}`);
    if (r.children.last_step_cutoffs > 0) flags.push(`cut:${r.children.last_step_cutoffs}`);
    if (r.hygiene.shell_repo_writes > 0) flags.push(`sh-wr:${r.hygiene.shell_repo_writes}`);
    if (r.briefs.count > 0 && r.briefs.snippet_pct < 50) flags.push(`snip:${r.briefs.snippet_pct}%`);
    if (r.cache_hit_pct < 80) flags.push(`cache:${r.cache_hit_pct}%`);
    const title = (r.title || r.directory.split('/').pop() || '').replace(/\|/g, '/').slice(0, 28);
    lines.push(
      `| \`${String(r.id).slice(0, 12)}\` | ${title} | $${r.cost.total.toFixed(2)}/$${r.cost.critics.toFixed(2)} | ${r.cache_hit_pct}% | ${r.children.total} (${r.children.interrupted_stalls}/${r.children.last_step_cutoffs}) | ${r.children.avg_implementer_turns}/${r.children.max_implementer_turns} | ${r.briefs.count} (${r.briefs.median_bytes}/${r.briefs.snippet_pct}%) | ${r.hygiene.shell_file_reads}/${r.hygiene.shell_repo_writes}/${r.hygiene.external_dir_denials}/${r.hygiene.root_recon_calls} | ${r.adoption.ruff}/${r.adoption.pyright}/${r.adoption.code_outline}/${r.adoption.spec_check} | ${flags.length ? flags.join(',') : 'ok'} |`,
    );
  }
  return `${lines.join('\n')}\n`;
};

const _usage = () => [
  'Usage: node scripts/session-retro.mjs [options]',
  '  --limit <N>      Root orchestrator sessions to inspect (1-50, default 5)',
  '  --repo <substr>  Filter sessions by directory substring',
  '  --db <path>      Override OpenCode SQLite DB path',
  '  --include-tmp    Include /tmp scratch sessions',
  '  --json           Print JSON output',
  '  -h, --help       Show this help',
].join('\n');

const _parseArgs = (argv) => {
  const opts = { limit: 5, repo: null, db: null, includeTmp: false, json: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--include-tmp') opts.includeTmp = true;
    else if (a === '--json') opts.json = true;
    else if (a === '--limit') {
      const n = Number(argv[++i]);
      if (!Number.isInteger(n) || n < 1 || n > 50) throw new Error('--limit must be an integer between 1 and 50');
      opts.limit = n;
    } else if (a === '--repo') {
      const v = argv[++i];
      if (!v) throw new Error('--repo requires a substring');
      opts.repo = v;
    } else if (a === '--db') {
      const v = argv[++i];
      if (!v) throw new Error('--db requires a path');
      opts.db = v;
    } else {
      throw new Error(`Unknown option: ${a}`);
    }
  }
  return opts;
};

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    const opts = _parseArgs(process.argv.slice(2));
    if (opts.help) {
      console.log(_usage());
      process.exit(0);
    }
    const dbPath = opts.db ? path.resolve(opts.db) : defaultDbPath();
    const raw = await loadOpenCodeDb(dbPath, opts);
    const report = analyzeSessions(raw.sessions, raw.messagesBySession, raw.partsBySession, opts);
    if (opts.json) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    else process.stdout.write(formatRetroTable(report));
  } catch (err) {
    console.error(`[session-retro] ${err?.message || err}`);
    const exit2 = err?.code === 'ENOENT' || err?.code === 'EINVAL_SYMLINK' || /--limit|--repo|--db|Unknown option/i.test(String(err?.message || ''));
    process.exit(exit2 ? 2 : 1);
  }
}
