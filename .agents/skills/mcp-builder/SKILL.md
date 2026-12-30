---
name: mcp-builder
description: Use when building an MCP server or client - tool, resource, and prompt design, transport and session behavior, auth, or capability contracts
---

# MCP Builder

> Core seam: all work consumes the one shared core in `using-sdlc-lean` by pointer; never fork, duplicate, or restate it.

The core emits the one provenance snapshot for the run; this domain adds no fields of its own.

## Domain guidance

- Keep each tool narrow: one clear purpose, a minimal typed input schema, and a short result that states success or failure without ambiguity.
- Describe tools, resources, and prompts for the model that will call them; name required inputs and side effects explicitly.
- Validate every inbound argument at the server boundary; treat tool output as untrusted when it returns to the model.
- Use the transport the host already supports (stdio or streamable HTTP); do not invent a new session protocol.
- Before handoff, exercise the full tool list from a real client connection and confirm error paths return usable messages.
