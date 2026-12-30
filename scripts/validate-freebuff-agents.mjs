import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Zero-dependency validator for the bundled .agents/ directory.
 * Node builtins only: text/regex extraction of .agent .ts files.
 * NEVER eval/import the agent .ts files.
 *
 * ROOT_ID: 'base3-free-deepseek-flash' — Task 1 mapping:
 * deepseek/deepseek-v4-flash → base3-free-deepseek-flash via
 * FREEBUFF_CLI_BASE3_AGENT_ID_BY_MODEL in free-agents.ts, recorded in
 * README §Upstream contracts.
 */

/**
 * POINTER: canonical .agents bundle = sdlc-lean/.agents/ (this script's
 * default target). Workspace scripts/validate-agents.mjs is a duplicated copy
 * of this file — keep in sync or delete when workspace install retires.
 */
const ROOT_ID = 'base3-free-deepseek-flash';

const FREE_MODELS = [
  'deepseek/deepseek-v4-flash',
  'deepseek/deepseek-v4-flash-fast',
  'deepseek/deepseek-v4-pro',
  'minimax/minimax-m3',
];

const SUBAGENT_IDS = [
  'planner',
  'researcher',
  'explorer',
  'implementer',
  'test-writer',
  'debugger',
  'verifier',
  'code-reviewer',
  'security-reviewer',
];

const EXPECTED_IDS = [ROOT_ID, ...SUBAGENT_IDS];
const WORKER_IDS = [...SUBAGENT_IDS];

const TOOL_NAMES = [
  'add_message',
  'apply_patch',
  'ask_user',
  'cloud_plan_ready',
  'code_search',
  'end_turn',
  'find_files',
  'glob',
  'gravity_index',
  'list_directory',
  'lookup_agent_info',
  'propose_str_replace',
  'propose_write_file',
  'read_docs',
  'read_files',
  'read_subtree',
  'read_tool_output',
  'read_url',
  'render_ui',
  'run_file_change_hooks',
  'run_terminal_command',
  'set_messages',
  'set_output',
  'skill',
  'spawn_agents',
  'str_replace',
  'suggest_followups',
  'task_completed',
  'think_deeply',
  'web_search',
  'write_file',
  'write_todos',
];

const BANNED = ['generate_image', 'handleSteps'];

// Exact expected model per agent id.
const EXPECTED_MODELS = {
  'base3-free-deepseek-flash': 'deepseek/deepseek-v4-flash',
  planner: 'deepseek/deepseek-v4-pro',
  researcher: 'minimax/minimax-m3',
  explorer: 'deepseek/deepseek-v4-flash-fast',
  implementer: 'deepseek/deepseek-v4-flash',
  'test-writer': 'deepseek/deepseek-v4-flash',
  debugger: 'deepseek/deepseek-v4-flash',
  verifier: 'deepseek/deepseek-v4-flash',
  'code-reviewer': 'deepseek/deepseek-v4-pro',
  'security-reviewer': 'deepseek/deepseek-v4-pro',
};

// Exact expected toolNames SET per agent id (order-insensitive set equality).
const EXPECTED_TOOLS = {
  'base3-free-deepseek-flash': [
    'spawn_agents',
    'ask_user',
    'think_deeply',
    'lookup_agent_info',
    'suggest_followups',
    'write_todos',
    'task_completed',
    'skill',
    'set_output',
    'end_turn',
  ],
  planner: [
    'read_files',
    'read_subtree',
    'read_docs',
    'find_files',
    'glob',
    'code_search',
    'gravity_index',
    'think_deeply',
    'ask_user',
    'skill',
    'set_output',
    'end_turn',
  ],
  researcher: [
    'read_docs',
    'code_search',
    'gravity_index',
    'read_url',
    'web_search',
    'think_deeply',
    'skill',
    'set_output',
    'end_turn',
  ],
  explorer: [
    'read_files',
    'read_subtree',
    'list_directory',
    'find_files',
    'glob',
    'code_search',
    'gravity_index',
    'read_docs',
    'lookup_agent_info',
    'skill',
    'set_output',
    'end_turn',
  ],
  implementer: [
    'read_files',
    'read_subtree',
    'read_docs',
    'find_files',
    'glob',
    'code_search',
    'gravity_index',
    'write_file',
    'str_replace',
    'apply_patch',
    'run_terminal_command',
    'read_tool_output',
    'write_todos',
    'task_completed',
    'skill',
    'set_output',
    'end_turn',
  ],
  'test-writer': [
    'read_files',
    'read_subtree',
    'read_docs',
    'find_files',
    'glob',
    'code_search',
    'gravity_index',
    'write_file',
    'str_replace',
    'apply_patch',
    'run_terminal_command',
    'read_tool_output',
    'skill',
    'set_output',
    'end_turn',
  ],
  debugger: [
    'read_files',
    'read_subtree',
    'list_directory',
    'find_files',
    'glob',
    'code_search',
    'gravity_index',
    'read_docs',
    'run_terminal_command',
    'read_tool_output',
    'think_deeply',
    'skill',
    'set_output',
    'end_turn',
  ],
  verifier: [
    'read_files',
    'read_subtree',
    'list_directory',
    'find_files',
    'glob',
    'code_search',
    'gravity_index',
    'read_docs',
    'run_terminal_command',
    'read_tool_output',
    'think_deeply',
    'skill',
    'set_output',
    'end_turn',
  ],
  'code-reviewer': [
    'read_files',
    'read_subtree',
    'read_docs',
    'find_files',
    'glob',
    'code_search',
    'gravity_index',
    'think_deeply',
    'skill',
    'set_output',
    'end_turn',
  ],
  'security-reviewer': [
    'read_files',
    'read_subtree',
    'read_docs',
    'find_files',
    'glob',
    'code_search',
    'gravity_index',
    'think_deeply',
    'skill',
    'set_output',
    'end_turn',
  ],
};

const ROOT_SPAWNABLE = [...WORKER_IDS].sort();

const AGENTS_DIR = process.argv[2]
  ? resolve(process.cwd(), process.argv[2])
  : join(dirname(fileURLToPath(import.meta.url)), '..', '.agents');
const TOOL_NAME_SET = new Set(TOOL_NAMES);
const failures = [];

function fail(file, reason) {
  failures.push(`${file}: ${reason}`);
}

function quotedStrings(text) {
  const out = [];
  const re = /["']([^'"]+)["']/g;
  let m;
  while ((m = re.exec(text)) !== null) out.push(m[1]);
  return out;
}

function extractArray(content, name) {
  const m = content.match(new RegExp(`${name}:\\s*\\[([\\s\\S]*?)\\]`));
  return m ? quotedStrings(m[1]) : [];
}

/**
 * Strip systemPrompt/instructionsPrompt string literals before scalar
 * extraction so a quoted prompt line cannot masquerade as an agent field
 * (first-match hazard in prompt strings). Pragmatic: removes the first
 * balanced single/double-quoted literal after each prompt key.
 */
function stripPromptStrings(content) {
  return content
    .replace(
      /(systemPrompt|instructionsPrompt):\s*([`"'])(?:(?!\2).|\n)*?\2/g,
      '',
    );
}

function extractScalarFrom(head, name) {
  const m = head.match(new RegExp(`${name}:\\s*["']([^'"]+)["']`));
  return m ? m[1] : undefined;
}

function setEqual(a, b) {
  return (
    a.length === b.length && [...a].every((v) => new Set(b).has(v))
  );
}

// Top-level .agents/*.ts files (exclude .agents/types/ directory)
let files;
try {
  files = readdirSync(AGENTS_DIR, { withFileTypes: true })
    .filter((d) => d.isFile() && d.name.endsWith('.ts'))
    .map((d) => d.name)
    .sort();
} catch {
  files = [];
}

if (files.length !== EXPECTED_IDS.length) {
  fail(
    '.agents',
    `expected ${EXPECTED_IDS.length} top-level .ts files, found ${files.length}`,
  );
}

const present = new Map();
const seenIds = new Set();
const declaredIds = new Set();
for (const name of files) {
  const id = name.replace(/\.ts$/, '');
  present.set(id, name);
  if (seenIds.has(id)) fail(`.agents/${name}`, `duplicate agent id ${id}`);
  seenIds.add(id);
}

// Missing files reported by expected id (no crash, no stack trace)
for (const id of EXPECTED_IDS) {
  if (!present.has(id)) fail(`.agents/${id}.ts`, `missing agent file for id ${id}`);
}

// Validate each present file; collect defined ids for spawnableAgents resolution
const definedIds = new Set(present.keys());
for (const name of files) {
  const id = name.replace(/\.ts$/, '');
  const fileLabel = `.agents/${name}`;
  if (!EXPECTED_IDS.includes(id)) {
    fail(fileLabel, `unexpected agent id ${id}`);
    continue;
  }
  let content;
  try {
    content = readFileSync(join(AGENTS_DIR, name), 'utf8');
  } catch {
    fail(fileLabel, `unreadable file`);
    continue;
  }

  // id format (uniqueness by filename tracked above)
  if (!/^[a-z0-9-]+$/.test(id)) {
    fail(fileLabel, `id ${id} does not match /^[a-z0-9-]+$/`);
  }

  // Anchor scalar extraction to the agent object: id/displayName/model appear
  // before systemPrompt in every definition, so pull them from the head only.
  const sysPromptIdx = content.indexOf('systemPrompt:');
  const head = sysPromptIdx === -1 ? content : content.slice(0, sysPromptIdx);

  // declared id must equal the filename-derived id
  const declaredId = extractScalarFrom(head, 'id');
  if (!declaredId) fail(fileLabel, 'missing or empty id');
  else if (declaredId !== id) fail(fileLabel, `declared id ${declaredId} does not match filename-derived id ${id}`);
  else {
    if (declaredIds.has(declaredId)) fail(fileLabel, `duplicate declared id ${declaredId}`);
    declaredIds.add(declaredId);
  }

  // non-empty displayName
  const displayName = extractScalarFrom(head, 'displayName');
  if (!displayName) fail(fileLabel, 'missing or empty displayName');

  // exact expected model (not just membership in the free list)
  const model = extractScalarFrom(head, 'model');
  const expectedModel = EXPECTED_MODELS[id];
  if (!model) fail(fileLabel, `missing or empty model`);
  else if (model !== expectedModel) fail(fileLabel, `model ${model} does not match expected ${expectedModel}`);
  else if (!FREE_MODELS.includes(model)) fail(fileLabel, `model ${model} not in free model list`);

  // toolNames non-empty, ⊆ 32-union, and exact expected set per agent
  const stripped = stripPromptStrings(content);
  const toolNames = extractArray(stripped, 'toolNames');
  if (toolNames.length === 0) fail(fileLabel, 'toolNames is empty');
  for (const t of toolNames) {
    if (!TOOL_NAME_SET.has(t)) fail(fileLabel, `tool ${t} not in ToolName union`);
  }
  const expectedTools = EXPECTED_TOOLS[id];
  if (expectedTools && !setEqual(toolNames, expectedTools)) {
    fail(
      fileLabel,
      `toolNames ${JSON.stringify(toolNames)} does not match expected set ${JSON.stringify(expectedTools)}`,
    );
  }

  // banned tokens anywhere in file
  for (const token of BANNED) {
    if (content.includes(token)) fail(fileLabel, `banned token ${token} present`);
  }
}

// spawnableAgents rules: root declares exactly the 9 workers; workers declare none
for (const name of files) {
  const id = name.replace(/\.ts$/, '');
  const fileLabel = `.agents/${name}`;
  let content;
  try {
    content = readFileSync(join(AGENTS_DIR, name), 'utf8');
  } catch {
    continue;
  }
  const entries = extractArray(content, 'spawnableAgents');
  if (id === ROOT_ID) {
    if (!setEqual(entries, WORKER_IDS)) {
      fail(
        fileLabel,
        `root spawnableAgents ${JSON.stringify(entries)} must equal exactly the 9 workers ${JSON.stringify(ROOT_SPAWNABLE)}`,
      );
    }
  } else if (entries.length > 0) {
    fail(fileLabel, `worker ${id} must declare no spawnableAgents entries, found ${JSON.stringify(entries)}`);
  }
}

if (failures.length) {
  for (const f of failures) console.error(f);
  process.exit(1);
}

console.log(
  `validate-agents: OK — ${files.length} agent files, ids: ${[...EXPECTED_IDS].join(', ')}`,
);
process.exit(0);
