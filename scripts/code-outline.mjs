#!/usr/bin/env node
// scripts/code-outline.mjs
//
// Zero-dependency symbol outline, exact-anchor snippet extractor, and bounded slicer
// for Python, JS/TS, Go, Rust, and generic text files.
//
// Usage:
//   node scripts/code-outline.mjs outline <rel-path> [--json] [--root <dir>]
//   node scripts/code-outline.mjs anchor  <rel-path> --symbol <name> [--context 3] [--max-lines 40] [--root <dir>]
//   node scripts/code-outline.mjs slice   <rel-path> --start <N> --end <M> [--root <dir>]
//
// Exit codes:
//   0 - success
//   1 - symbol not found (anchor)
//   2 - error (bad args, path/symlink escape, sensitive filename, >2 MB file, >200-line slice)

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_SLICE_LINES = 200;
const MAX_ANCHOR_HARD_CAP = 120;
const DEFAULT_ANCHOR_MAX_LINES = 40;
const DEFAULT_CONTEXT = 3;
const FALLBACK_CHUNK_SIZE = 200;

// Mirrors SENSITIVE_PATH_RE in .opencode/plugins/sdlc-lean.js (also refuses id_rsa*/id_ed25519*).
const SENSITIVE_PATH_RE = /(^|\/)[^/]*\.env(?:\.(?!example$|sample$|template$)[^/]*)?$|(^|\/)(id_rsa|id_ed25519)[^/]*$|\.pem$|\.key$/i;

const JS_KEYWORDS = new Set([
  'if', 'else', 'for', 'while', 'switch', 'catch', 'return', 'new', 'super',
  'do', 'try', 'finally', 'with', 'typeof', 'void', 'delete', 'throw', 'await',
  'yield', 'import', 'export', 'function', 'class', 'var', 'let', 'const',
]);

const fail = (code, message) => {
  const err = new Error(message);
  err.name = 'CodeOutlineError';
  err.code = code;
  throw err;
};

export const containRepoPath = (root, relInput, label = 'path') => {
  if (typeof relInput !== 'string' || relInput === '' || relInput.includes('\0')) {
    fail('invalid-path', `${label} requires a non-empty relative path`);
  }
  if (path.isAbsolute(relInput)) {
    fail('invalid-path', `${label} must be relative to repo root, got absolute path: ${relInput}`);
  }
  const normalizedPosix = relInput.replace(/\\/g, '/');
  if (SENSITIVE_PATH_RE.test(normalizedPosix)) {
    fail('sensitive-path', `refusing sensitive file: ${relInput}`);
  }
  const segments = relInput.split(/[\\/]/);
  if (segments.includes('..')) {
    fail('invalid-path', `${label} must not contain ".." segments: ${relInput}`);
  }
  const absRoot = path.resolve(root);
  const abs = path.resolve(absRoot, relInput);
  const rel = path.relative(absRoot, abs);
  if (rel === '' || rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) {
    fail('invalid-path', `${label} escapes repo root: ${relInput}`);
  }
  if (SENSITIVE_PATH_RE.test(rel.replace(/\\/g, '/'))) {
    fail('sensitive-path', `refusing sensitive file: ${relInput}`);
  }
  const realRoot = fs.realpathSync(absRoot);
  let lst = null;
  try {
    lst = fs.lstatSync(abs);
  } catch (err) {
    if (!err || err.code !== 'ENOENT') fail('invalid-path', `cannot inspect ${label}: ${relInput}`);
  }
  if (lst && lst.isSymbolicLink()) {
    fail('invalid-path', `${label} must not be a symlink: ${relInput}`);
  }
  let realTarget;
  try {
    realTarget = fs.realpathSync(abs);
  } catch {
    fail('invalid-path', `${label} cannot be resolved: ${relInput}`);
  }
  const relReal = path.relative(realRoot, realTarget);
  if (relReal === '' || relReal === '..' || relReal.startsWith('..' + path.sep) || path.isAbsolute(relReal)) {
    fail('invalid-path', `${label} escapes repo root via symlink: ${relInput}`);
  }
  if (SENSITIVE_PATH_RE.test(relReal.replace(/\\/g, '/'))) {
    fail('sensitive-path', `refusing sensitive file via symlink: ${relInput}`);
  }
  return abs;
};

const readContainedFile = (absPath, relInput) => {
  const O_NOFOLLOW = fs.constants.O_NOFOLLOW ?? 0;
  let fd;
  try {
    fd = fs.openSync(absPath, fs.constants.O_RDONLY | O_NOFOLLOW);
  } catch (err) {
    if (err && err.code === 'ELOOP') fail('invalid-path', `file is a symlink: ${relInput}`);
    fail('read-error', `cannot open ${relInput}: ${err.message}`);
  }
  try {
    const st = fs.fstatSync(fd);
    if (!st.isFile()) fail('invalid-path', `not a regular file: ${relInput}`);
    if (st.size > MAX_FILE_BYTES) {
      fail('file-too-large', `${relInput} is ${st.size} bytes (max ${MAX_FILE_BYTES})`);
    }
    return fs.readFileSync(fd, 'utf8');
  } finally {
    try { fs.closeSync(fd); } catch { /* already closed */ }
  }
};

// Strip comments and string literals on a line while maintaining multi-line lexer state.
const scanLineBraces = (line, state, lang) => {
  let clean = '';
  let opens = 0;
  let closes = 0;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    const next = line[i + 1];
    if (state.blockComment) {
      if (ch === '*' && next === '/') {
        state.blockComment = false;
        i += 1;
      }
      continue;
    }
    if (state.stringQuote) {
      if (ch === '\\' && state.stringQuote !== '`') {
        i += 1;
        continue;
      }
      if (ch === '\\' && state.stringQuote === '`') {
        i += 1;
        continue;
      }
      if (ch === state.stringQuote) {
        state.stringQuote = null;
      }
      continue;
    }
    if (ch === '/' && next === '/') break;
    if (ch === '/' && next === '*') {
      state.blockComment = true;
      i += 1;
      continue;
    }
    if (ch === '"' || ch === '\'' || (lang === 'js' && ch === '`')) {
      state.stringQuote = ch;
      continue;
    }
    if (ch === '{') opens += 1;
    else if (ch === '}') closes += 1;
    clean += ch;
  }
  return { clean, opens, closes };
};

const findBraceEnd = (lines, startIdx, lang, startCol = 0) => {
  const state = { blockComment: false, stringQuote: null };
  let depth = 0;
  let sawOpen = false;
  for (let i = startIdx; i < lines.length; i += 1) {
    const seg = i === startIdx && startCol > 0 ? lines[i].slice(startCol) : lines[i];
    const { opens, closes } = scanLineBraces(seg, state, lang);
    if (opens > 0) sawOpen = true;
    depth += opens - closes;
    if (sawOpen && depth <= 0) return i + 1;
    if (!sawOpen && i > startIdx && /[;]\s*$/.test(lines[i].trim())) return i + 1;
  }
  return lines.length;
};

const parsePython = (lines) => {
  const symbols = [];
  const stack = []; // { indent, kind, name }
  let pendingDecoratorLine = null;
  let inTriple = null;

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    const trimmed = raw.trim();

    if (inTriple) {
      let idx = 0;
      while ((idx = raw.indexOf(inTriple, idx)) !== -1) {
        if (idx === 0 || raw[idx - 1] !== '\\') {
          inTriple = null;
          break;
        }
        idx += 3;
      }
      continue;
    }

    if (trimmed === '' || trimmed.startsWith('#')) continue;

    const indent = raw.match(/^[ \t]*/)[0].replace(/\t/g, '    ').length;
    if (trimmed.startsWith('@')) {
      if (pendingDecoratorLine === null) pendingDecoratorLine = i;
      continue;
    }

    while (stack.length > 0 && indent <= stack[stack.length - 1].indent) {
      stack.pop();
    }

    const classMatch = trimmed.match(/^class\s+([A-Za-z_][A-Za-z0-9_]*)\b/);
    const defMatch = trimmed.match(/^(async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/);
    if (classMatch || defMatch) {
      const kind = classMatch ? 'class' : 'def';
      const rawName = classMatch ? classMatch[1] : defMatch[2];
      const enclosingClass = [...stack].reverse().find((s) => s.kind === 'class');
      const fullName = kind === 'def' && enclosingClass ? `${enclosingClass.name}.${rawName}` : rawName;
      const startIdx = pendingDecoratorLine !== null ? pendingDecoratorLine : i;
      pendingDecoratorLine = null;

      // Compute end line: find next non-blank, non-comment line with indent <= def indent (skipping multiline signature).
      let parenDepth = 0;
      let headerEnd = i;
      for (let j = i; j < lines.length; j += 1) {
        const lineStr = lines[j];
        for (const ch of lineStr) {
          if (ch === '#') break;
          if (ch === '(') parenDepth += 1;
          else if (ch === ')') parenDepth = Math.max(0, parenDepth - 1);
        }
        headerEnd = j;
        if (parenDepth === 0 && /:\s*(#.*)?$/.test(lineStr.trim())) break;
      }

      let endIdx = lines.length - 1;
      let bodyTriple = null;
      for (let j = headerEnd + 1; j < lines.length; j += 1) {
        const ln = lines[j];
        const tr = ln.trim();
        if (bodyTriple) {
          if (tr.includes(bodyTriple)) bodyTriple = null;
          continue;
        }
        if (tr === '' || tr.startsWith('#')) continue;
        const nextIndent = ln.match(/^[ \t]*/)[0].replace(/\t/g, '    ').length;
        if (nextIndent <= indent) {
          // Walk back past trailing blank/comment lines
          let k = j - 1;
          while (k > i && (lines[k].trim() === '' || lines[k].trim().startsWith('#'))) k -= 1;
          endIdx = k;
          break;
        }
        const tq = tr.match(/^(?:[rRuUfFbB]{0,2})("""|''')/);
        if (tq) {
          const rest = tr.slice(tq[0].length);
          if (!rest.includes(tq[1])) bodyTriple = tq[1];
        }
      }
      if (endIdx < startIdx) endIdx = i;

      symbols.push({
        kind,
        symbol: fullName,
        startLine: startIdx + 1,
        endLine: endIdx + 1,
        loc: endIdx - startIdx + 1,
        signature: trimmed.slice(0, 120),
      });
      stack.push({ indent, kind, name: rawName });
      continue;
    }

    pendingDecoratorLine = null;
    const tq = trimmed.match(/^(?:[rRuUfFbB]{0,2})("""|''')/);
    if (tq) {
      const rest = trimmed.slice(tq[0].length);
      if (!rest.includes(tq[1])) inTriple = tq[1];
    }
  }
  return symbols;
};

const parseJsTs = (lines) => {
  const symbols = [];
  const state = { blockComment: false, stringQuote: null };
  let depth = 0;
  const classStack = []; // { name, depth }

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    const depthBefore = depth;
    const { clean, opens, closes } = scanLineBraces(raw, state, 'js');
    const trimmed = clean.trim();

    if (trimmed) {
      const fnMatch = trimmed.match(/^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/);
      const classMatch = trimmed.match(/^(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][A-Za-z0-9_$]*)\b/);
      const varFnMatch = trimmed.match(/^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][A-Za-z0-9_$]*)\s*=>/)
        || trimmed.match(/^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:async\s+)?function\b/);

      // Detect multiline destructured arrow functions (e.g., `export const fn = async ({\n ...\n}) => {`).
      let multiVarFn = null;
      if (!varFnMatch) {
        const mlStart = trimmed.match(/^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:async\s*)?\(/);
        if (mlStart) {
          const lookState = { blockComment: false, stringQuote: null };
          let parenDepth = 0;
          const limit = Math.min(lines.length, i + 16);
          for (let j = i; j < limit; j += 1) {
            const { clean: lookClean } = scanLineBraces(lines[j], lookState, 'js');
            const segStart = j === i ? lookClean.indexOf('(') : 0;
            for (let k = Math.max(0, segStart); k < lookClean.length; k += 1) {
              const ch = lookClean[k];
              if (ch === '(') parenDepth += 1;
              else if (ch === ')') {
                parenDepth -= 1;
                if (parenDepth === 0) {
                  const afterParen = lookClean.slice(k + 1);
                  const arrowRel = afterParen.match(/^\s*=>/);
                  if (arrowRel) {
                    const arrowEndCol = lines[j].indexOf('=>', Math.max(0, k + 1));
                    multiVarFn = {
                      name: mlStart[1],
                      arrowLineIdx: j,
                      startCol: arrowEndCol >= 0 ? arrowEndCol + 2 : 0,
                    };
                  }
                  break;
                }
              }
            }
            if (multiVarFn || parenDepth <= 0) break;
          }
        }
      }

      const activeClass = classStack.length > 0 ? classStack[classStack.length - 1] : null;
      const inClassBody = activeClass && depthBefore === activeClass.depth + 1;
      const methodMatch = inClassBody
        ? trimmed.match(/^(?:public\s+|private\s+|protected\s+|static\s+|async\s+|get\s+|set\s+)*([A-Za-z_$][A-Za-z0-9_$]*)\s*\([^)]*\)\s*(?::[^{]+)?\{?/)
        : null;

      if (classMatch) {
        const endLine = findBraceEnd(lines, i, 'js');
        symbols.push({
          kind: 'class',
          symbol: classMatch[1],
          startLine: i + 1,
          endLine,
          loc: endLine - i,
          signature: raw.trim().slice(0, 120),
        });
        if (opens > closes) {
          classStack.push({ name: classMatch[1], depth: depthBefore });
        }
      } else if (fnMatch) {
        const endLine = findBraceEnd(lines, i, 'js');
        symbols.push({
          kind: 'function',
          symbol: fnMatch[1],
          startLine: i + 1,
          endLine,
          loc: endLine - i,
          signature: raw.trim().slice(0, 120),
        });
      } else if (varFnMatch) {
        const hasBlockBrace = opens > 0;
        const endLine = hasBlockBrace ? findBraceEnd(lines, i, 'js') : i + 1;
        symbols.push({
          kind: 'function',
          symbol: varFnMatch[1],
          startLine: i + 1,
          endLine,
          loc: endLine - i,
          signature: raw.trim().slice(0, 120),
        });
      } else if (multiVarFn) {
        const endLine = findBraceEnd(lines, multiVarFn.arrowLineIdx, 'js', multiVarFn.startCol);
        symbols.push({
          kind: 'function',
          symbol: multiVarFn.name,
          startLine: i + 1,
          endLine,
          loc: endLine - i,
          signature: raw.trim().slice(0, 120),
        });
      } else if (methodMatch && !JS_KEYWORDS.has(methodMatch[1])) {
        const endLine = findBraceEnd(lines, i, 'js');
        symbols.push({
          kind: 'method',
          symbol: `${activeClass.name}.${methodMatch[1]}`,
          startLine: i + 1,
          endLine,
          loc: endLine - i,
          signature: raw.trim().slice(0, 120),
        });
      }
    }

    depth = Math.max(0, depth + opens - closes);
    while (classStack.length > 0 && depth <= classStack[classStack.length - 1].depth) {
      classStack.pop();
    }
  }
  return symbols;
};

const parseGo = (lines) => {
  const symbols = [];
  const state = { blockComment: false, stringQuote: null };
  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    const { clean } = scanLineBraces(raw, state, 'go');
    const trimmed = clean.trim();
    if (!trimmed) continue;
    const recvFn = trimmed.match(/^func\s+\([^)]+\)\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/);
    const fn = !recvFn && trimmed.match(/^func\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/);
    const typeMatch = trimmed.match(/^type\s+([A-Za-z_][A-Za-z0-9_]*)\s+(struct|interface)\b/);
    if (recvFn || fn || typeMatch) {
      const kind = typeMatch ? typeMatch[2] : 'func';
      const symbol = recvFn ? recvFn[1] : (fn ? fn[1] : typeMatch[1]);
      const endLine = findBraceEnd(lines, i, 'go');
      symbols.push({
        kind,
        symbol,
        startLine: i + 1,
        endLine,
        loc: endLine - i,
        signature: raw.trim().slice(0, 120),
      });
    }
  }
  return symbols;
};

const parseRust = (lines) => {
  const symbols = [];
  const state = { blockComment: false, stringQuote: null };
  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    const { clean } = scanLineBraces(raw, state, 'rs');
    const trimmed = clean.trim();
    if (!trimmed) continue;
    const fnMatch = trimmed.match(/^(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?(?:unsafe\s+)?(?:const\s+)?fn\s+([A-Za-z_][A-Za-z0-9_]*)\b/);
    const itemMatch = trimmed.match(/^(?:pub(?:\([^)]*\))?\s+)?(struct|enum|trait)\s+([A-Za-z_][A-Za-z0-9_]*)\b/);
    const implMatch = trimmed.match(/^impl(?:<[^>]+>)?\s+(?:[A-Za-z0-9_:<>]+\s+for\s+)?([A-Za-z_][A-Za-z0-9_]*)\b/);
    if (fnMatch) {
      const endLine = findBraceEnd(lines, i, 'rs');
      symbols.push({
        kind: 'fn',
        symbol: fnMatch[1],
        startLine: i + 1,
        endLine,
        loc: endLine - i,
        signature: raw.trim().slice(0, 120),
      });
    } else if (itemMatch) {
      const endLine = /;\s*$/.test(trimmed) ? i + 1 : findBraceEnd(lines, i, 'rs');
      symbols.push({
        kind: itemMatch[1],
        symbol: itemMatch[2],
        startLine: i + 1,
        endLine,
        loc: endLine - i,
        signature: raw.trim().slice(0, 120),
      });
    } else if (implMatch) {
      const endLine = findBraceEnd(lines, i, 'rs');
      symbols.push({
        kind: 'impl',
        symbol: implMatch[1],
        startLine: i + 1,
        endLine,
        loc: endLine - i,
        signature: raw.trim().slice(0, 120),
      });
    }
  }
  return symbols;
};

const parseFallback = (lines) => {
  const out = [];
  for (let start = 0; start < lines.length; start += FALLBACK_CHUNK_SIZE) {
    const end = Math.min(lines.length, start + FALLBACK_CHUNK_SIZE);
    out.push({
      kind: 'chunk',
      symbol: `lines-${start + 1}-${end}`,
      startLine: start + 1,
      endLine: end,
      loc: end - start,
      signature: `${lines.length} total lines`,
    });
  }
  return out;
};

export const extractOutline = (text, filePath = '') => {
  const lines = String(text ?? '').split(/\r?\n/);
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.py') return parsePython(lines);
  if (['.js', '.mjs', '.cjs', '.ts', '.tsx'].includes(ext)) return parseJsTs(lines);
  if (ext === '.go') return parseGo(lines);
  if (ext === '.rs') return parseRust(lines);
  return parseFallback(lines);
};

export const extractAnchor = (text, filePath, symbolName, { context = DEFAULT_CONTEXT, maxLines = DEFAULT_ANCHOR_MAX_LINES } = {}) => {
  if (typeof symbolName !== 'string' || symbolName.trim() === '') {
    fail('missing-value', '--symbol requires a non-empty name');
  }
  const lines = String(text ?? '').split(/\r?\n/);
  const outline = extractOutline(text, filePath);
  const exact = outline.find((s) => s.symbol === symbolName);
  const suffix = exact || outline.find((s) => s.symbol.endsWith(`.${symbolName}`));
  if (!suffix) return null;

  const ctx = Math.max(0, Number.isFinite(context) ? Math.floor(context) : DEFAULT_CONTEXT);
  const cap = Math.min(MAX_ANCHOR_HARD_CAP, Math.max(1, Number.isFinite(maxLines) ? Math.floor(maxLines) : DEFAULT_ANCHOR_MAX_LINES));
  const start = Math.max(1, suffix.startLine - ctx);
  const end = Math.min(lines.length, suffix.endLine + ctx);
  const total = end - start + 1;

  const out = [`## ${filePath}:${suffix.startLine}-${suffix.endLine} (${suffix.symbol})`];
  if (total <= cap) {
    for (let ln = start; ln <= end; ln += 1) {
      out.push(`${ln}: ${lines[ln - 1]}`);
    }
  } else {
    const tailCount = Math.min(5, Math.floor(cap / 4));
    const headCount = Math.max(1, cap - tailCount - 1);
    for (let ln = start; ln < start + headCount && ln <= end; ln += 1) {
      out.push(`${ln}: ${lines[ln - 1]}`);
    }
    out.push('... (truncated) ...');
    const tailStart = Math.max(start + headCount, end - tailCount + 1);
    for (let ln = tailStart; ln <= end; ln += 1) {
      out.push(`${ln}: ${lines[ln - 1]}`);
    }
  }
  return { match: suffix, text: out.join('\n') };
};

export const extractSlice = (text, filePath, startLine, endLine) => {
  if (!Number.isInteger(startLine) || !Number.isInteger(endLine) || startLine < 1 || endLine < startLine) {
    fail('invalid-range', '--start and --end must be positive integers with --end >= --start');
  }
  const span = endLine - startLine + 1;
  if (span > MAX_SLICE_LINES) {
    fail('slice-too-large', `slice of ${span} lines exceeds hard cap of ${MAX_SLICE_LINES}`);
  }
  const lines = String(text ?? '').split(/\r?\n/);
  const clampedEnd = Math.min(lines.length, endLine);
  const out = [`## ${filePath}:${startLine}-${clampedEnd}`];
  for (let ln = startLine; ln <= clampedEnd; ln += 1) {
    out.push(`${ln}: ${lines[ln - 1]}`);
  }
  return out.join('\n');
};

const formatOutlineTable = (entries) => {
  const lines = [
    '| kind | symbol | lines | loc | signature |',
    '|---|---|---|---:|---|',
  ];
  for (const e of entries) {
    const sig = String(e.signature || '').replace(/\|/g, '\\|');
    lines.push(`| ${e.kind} | ${e.symbol} | ${e.startLine}-${e.endLine} | ${e.loc} | ${sig} |`);
  }
  return lines.join('\n');
};

const usage = () => [
  'Usage:',
  '  node scripts/code-outline.mjs outline <rel-path> [--json] [--root <dir>]',
  '  node scripts/code-outline.mjs anchor  <rel-path> --symbol <name> [--context 3] [--max-lines 40] [--root <dir>]',
  '  node scripts/code-outline.mjs slice   <rel-path> --start <N> --end <M> [--root <dir>]',
].join('\n');

const parseCliArgs = (argv) => {
  const sub = argv[0];
  if (!sub || sub === '--help' || sub === '-h') return { help: true };
  if (!['outline', 'anchor', 'slice'].includes(sub)) {
    fail('unknown-command', `expected outline|anchor|slice, got: ${sub}`);
  }
  const opts = { command: sub, file: '', root: process.cwd(), json: false };
  const takeValue = (flag, idx) => {
    const val = argv[idx + 1];
    if (val === undefined || val.startsWith('--')) fail('missing-value', `${flag} requires a value`);
    return val;
  };
  for (let i = 1; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--symbol') { opts.symbol = takeValue(arg, i); i += 1; }
    else if (arg === '--context') { opts.context = Number(takeValue(arg, i)); i += 1; }
    else if (arg === '--max-lines') { opts.maxLines = Number(takeValue(arg, i)); i += 1; }
    else if (arg === '--start') { opts.start = Number(takeValue(arg, i)); i += 1; }
    else if (arg === '--end') { opts.end = Number(takeValue(arg, i)); i += 1; }
    else if (arg === '--root') { opts.root = path.resolve(takeValue(arg, i)); i += 1; }
    else if (arg === '--json') { opts.json = true; }
    else if (arg === '--help' || arg === '-h') { return { help: true }; }
    else if (!arg.startsWith('-') && !opts.file) { opts.file = arg; }
    else { fail('unknown-arg', `unknown argument: ${arg}`); }
  }
  if (!opts.file) fail('missing-value', `${sub} requires <rel-path>`);
  return opts;
};

const main = () => {
  try {
    const opts = parseCliArgs(process.argv.slice(2));
    if (opts.help) {
      console.log(usage());
      process.exit(0);
    }
    const absPath = containRepoPath(opts.root, opts.file, '<rel-path>');
    const content = readContainedFile(absPath, opts.file);
    if (opts.command === 'outline') {
      const entries = extractOutline(content, opts.file);
      if (opts.json) console.log(JSON.stringify(entries, null, 2));
      else console.log(formatOutlineTable(entries));
      process.exit(0);
    }
    if (opts.command === 'anchor') {
      const res = extractAnchor(content, opts.file, opts.symbol, {
        context: opts.context,
        maxLines: opts.maxLines,
      });
      if (!res) {
        console.error(`code-outline: symbol not found: ${opts.symbol}`);
        process.exit(1);
      }
      console.log(res.text);
      process.exit(0);
    }
    const sliced = extractSlice(content, opts.file, opts.start, opts.end);
    console.log(sliced);
    process.exit(0);
  } catch (err) {
    console.error(`code-outline: ERROR: ${err && err.message ? err.message : String(err)}`);
    process.exit(2);
  }
};

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main();
