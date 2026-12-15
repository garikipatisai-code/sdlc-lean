# Capability matrix — pinned colab-mcp (utilization truth)

Everything here describes the **pinned** server only. This is the utilization
truth source: do not claim or call a capability that is not recorded here.
Forks and other versions differ; re-audit the source before claiming a
capability.

## Provenance

| Item | Value |
|---|---|
| Repo + commit | `googlecolab/colab-mcp@b9ab3899e0f1fa493390b1fd6d54aa2e464ecdf1` |
| Version | v1.0.1 |
| Launch | `uvx` (pinned) |
| Local config | MCP server `colab-mcp` in `~/.config/opencode/opencode.jsonc` |
| Timeouts | startup `30000` ms, catalog `30000` ms |
| Read date | 2026-10-12 |
| Observed scope | CPU-only live session (one session). L4 widening is R4 (later); this matrix does not claim L4/T4 allocation behavior beyond manual UI. |

## Re-audit status

Matrix pin stays at `b9ab3899`. Dynamic catalog re-audit owed on pin change. Scope remains one CPU-only live session: 7-tool catalog plus `run_code_cell` ambiguity documented-only (see `evidence-and-incidents.md` (g)). Observations are scoped to that CPU-only live run; re-audit the live catalog before relying on any parameter after a pin or frontend change.

## Architecture: proxy, not controller

```mermaid
flowchart LR
    A[Agent] --> S["colab-mcp server<br/>defines exactly ONE tool"]
    S -->|open_colab_browser_connection| B["Colab browser tab<br/>#mcpProxyToken + #mcpProxyPort"]
    B -. websocket .-> S
    S --> T[Dynamic tool catalog]
```

- `src/colab_mcp/session.py` defines exactly one tool itself:
  `open_colab_browser_connection`. It opens the Colab tab with
  `#mcpProxyToken=…&mcpProxyPort=…`, waits up to 60 s, and returns a bool.
- All other tools come from the **browser frontend** over a websocket. They
  appear and disappear as browser connectivity changes
  (`send_tool_list_changed()`).
- The server is a proxy, not a runtime controller: no allocation, no shutdown,
  no billing/rate/balance, no accelerator read-back.

## Capabilities (what is actually reachable)

| Capability | Status | Boundary | What is reachable | Source | Confidence |
|---|---|---|---|---|---|
| Notebook operations (read/add/update/move/delete cells, run a cell) | `available` | advisory (catalog-gated) | 7 frontend tools: `add_code_cell`, `add_text_cell`, `delete_cell`, `get_cells`, `move_cell`, `run_code_cell`, `update_cell` — only while the browser bridge is connected | browser frontend over websocket | tool names + schemas **observed live** 2026-10-12 on the pinned commit (single CPU-only session); frontend is closed source — **not a compatibility guarantee** |
| Runtime allocation & switching | `manual` | advisory (human UI) | Colab UI runtime menu only. The pinned server has no allocation tool; upstream removed runtime code and the old internal CCU client was never exposed. | pinned source `src/colab_mcp/session.py` | high |
| Runtime shutdown | `manual` | advisory (approved cell) | `from google.colab import runtime; runtime.unassign()` in an approved notebook cell | `colabtools/google/colab/runtime.py` | high |
| Session & billing information | `not available` | n/a (absent) | No compute-unit balance/rate, no remaining runtime time, no runtime status, no accelerator read-back. `colab usage` exists only in the separate `google-colab-cli` — out of scope, not authorized. | pinned source; colabtools tree | high |
| Evidence obtainable after shutdown | `manual` | advisory (human confirmation) | No API returns post-release state. A 200 from `unassign` means the request was accepted, not that deallocation was observed. A human check in the Colab UI is the only accepted confirmation. | `runtime.py`; `evidence-and-incidents.md` | high |

**Enforced-vs-advisory boundary (pinned reality):** no Colab MCP tool or
notebook-cell action is mechanically enforced by the plugin. The only plugin
enforcement is local `bash`/`shell` command-text guards (destructive process kill
targeting `colab-mcp`; `rm -r` of `/content`). Everything in this matrix is
advisory/observed unless marked absent; do not overstate enforcement.

## Notebook schemas (7 tools, live observation, 2026-10-12)

Observed in **one** CPU-only session on the pinned commit, after
`open_colab_browser_connection` returned true (the catalog had been
bootstrap-only before that). **Scope:** CPU-only observed; L4 widening note is
R4 (later) and does not widen this pinned truth. The browser frontend is closed
source and can change without notice, so this records what one session exposed —
not a compatibility guarantee. Re-observe the live catalog before relying on any
parameter.

| Tool | Parameters observed | Returns |
|---|---|---|
| `add_code_cell` | `cellIndex` (int), `language` (`python`\|`r`\|`julia`), `code` | `newCellId` |
| `add_text_cell` | `cellIndex` (int), `content` | `newCellId` |
| `delete_cell` | `cellId` | — |
| `get_cells` | `cellIndexStart`, `cellIndexEnd` (optional), `includeOutputs` (bool, default `false`) | `{ cells: [ { cell_type, id, source, outputs?, execution_count? } ] }` |
| `move_cell` | `cellId`, `cellIndex` | — |
| `run_code_cell` | `cellId` (code cells only) | outputs — the **response is not a reliable success signal**: see `evidence-and-incidents.md` (g) |
| `update_cell` | `cellId`, `content` | — |

The raw evidence for that run (catalog dump, cell outputs, artifact hash,
timeline) is kept **outside this repo** in a local run journal and local state
registry; it contains no proxy tokens, cookies, credentials, or notebook URLs.

## Release mechanics (verified)

`runtime.unassign()` is the only supported in-notebook release API. It does
`POST http://$TBE_RUNTIME_ADDR/unassign`, then `google.colab.kernel.disconnect()`.

It raises `google.colab.errors.RuntimeManagementError` when:

- the notebook is not external Colab — "This operation is only supported in
  external Colab."
- `TBE_RUNTIME_ADDR` is absent — "Unable to find the runtime management
  service."
- the response is non-200 — "Unable to request VM unassignment."

## Runtime volatility

- Colab VMs are deleted on idle timeout, and they have a maximum lifetime.
- Closing the browser is **not** a documented deletion trigger.
- `/content` is VM-local; it does not survive VM deletion.
- Official docs do not publish the exact idle or maximum limits.

## Do not invent tools

Never call, script, or document a tool that the pinned catalog does not expose.
The bootstrap catalog holds only `open_colab_browser_connection`; the 7
notebook tools appear only while the browser bridge lives. If a tool name is
not in the current catalog, it does not exist for this session.

## Forks are not the pinned server

Community forks add tools such as `shutdown_runtime`, allocation helpers, or
accelerator selectors. The pinned official server does **not** have them.
Do not assume fork behaviour, and do not copy fork documentation into a plan.

## Live demo observation (2026-12-07, Task 4)

- Catalog observed via tool discovery: bootstrap-only (1 tool exposed: `open_colab_browser_connection`); 7 notebook tools not present (no live browser bridge).
- Registry check (`colab-runtimes.json`): 3 entries, 0 active, all `VERIFIED_RELEASED` — no duplicate active allocation.
- Envelope: L4 preferred / T4 fallback once / 30 min hard stop / time-only accounting / local-only persist / 1 re-resolve retry max / no reconnect-to-verify. No fresh notebook identity supplied in-session; human UI creation not evidenced.
- Outcome: **STOPPED (no live bridge/catalog; no allocation attempted).** No `run_code_cell`, no export, no `runtime.unassign()` request issued. Release state: N/A (no runtime owned/allocated by this run). Accounting: time-only; no GPU/CPU runtime consumed by this run.

### T4 follow-up observation (2026-12-07, documented-only)

- Gate `c7bd65e8`: L4 precondition failed on first chip-check (`!nvidia-smi -L` offered T4, not L4; 0 retries, no chase); T4 recorded as observed bounded fallback. Release requested (`runtime.unassign()` accepted, not proof); classifyRelease=REQUESTED; manual UI confirm owed. Redacted details/hashes: `docs/plans/2026-12-07-colab-utilization-progress.md`, `docs/plans/2026-12-07-colab-utilization-evidence.json`.

## Confidence legend

- **high** — read directly in the pinned source or official source/docs.
- **medium** — observed live behaviour, not documented.
- **low / unverified** — third-party reconstruction, or undocumented and
  unconfirmed.
