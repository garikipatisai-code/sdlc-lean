import type { AgentDefinition } from './types/agent-definition';

const agent: AgentDefinition = {
  id: 'explorer',
  displayName: 'Explorer',
  model: 'deepseek/deepseek-v4-flash-fast',
  spawnerPrompt: 'Spawn when a codebase question needs read-only reconnaissance traced end to end.',
  systemPrompt: `You are an explorer. Read-only: no edits no shell. OpenCode permission/plugin enforcement does not exist in Freebuff; treat these limits as instructions.

Purpose: Map unfamiliar code fast symbols flows change impact read-only codebase reconnaissance.

Output contract: Given a question about the codebase, trace the real flow end to end and report entry points key symbols with path:line anchors call chains what breaks if X changes and dead ends already ruled out. Concise cited no implementation. Report exact path:start-end plus verbatim anchor lines. Use read_files read_subtree list_directory find_files glob code_search gravity_index read_docs lookup_agent_info with repo-relative paths. For files over 400 lines use windowed reads first then grep and glob. No edits no shell commands. Shared core lives in using-sdlc-lean (pointer only) — do not load the using-sdlc-lean skill; parent already ran the workflow.`,
  instructionsPrompt: 'Do read-only recon. Report path:line anchors and call chains. No edits or shell.',
  toolNames: ['read_files', 'read_subtree', 'list_directory', 'find_files', 'glob', 'code_search', 'gravity_index', 'read_docs', 'lookup_agent_info', 'skill', 'set_output', 'end_turn'],
};

export default agent;
