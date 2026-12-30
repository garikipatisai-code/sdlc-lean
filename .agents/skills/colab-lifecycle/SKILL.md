---
name: colab-lifecycle
description: Use when work connects to, inspects, runs code on, or releases a Google Colab runtime through the colab-mcp server, or when a Colab session must be shut down and the release state is uncertain. Not for local Python, generic Jupyter, or non-Colab compute.
---

# Colab Lifecycle

> Core seam: all work consumes the one shared core in `using-sdlc-lean` by pointer; never fork, duplicate, or restate it.

Run approved Colab workloads end to end. Pinned server is a **proxy with no runtime controls** (edits/runs cells only; no allocate/inspect/shut down). Allocation is **manual** (Colab UI). Release is `runtime.unassign()` in an approved cell. Capability truth/schemas/release mechanics: `references/capability-matrix.md` (pinned; re-audit on pin change).

**Scope (observed):** CPU-only live run (7-tool catalog; `run_code_cell` ambiguity documented-only). **L4 (R4):** L4 preferred; T4 fallback; 1 retry max; manual UI allocation; time-only accounting when CU rate/balance unobtainable. Never chase accelerator by repeated requests.

## Unified flow (gates per step)

```mermaid
flowchart LR
    P[prepare] --> C[connect] --> I[inspect] --> E[execute] --> X[persist] --> R[release] --> V[verify]
```

| Step | Gate (must hold before/at step) | Pointer (authoritative) |
|---|---|---|
| **prepare** | Complete approved envelope; no allocation without it; CU cap only if rate+balance verifiable, else approved time-only fallback. Register owned session. | `lib/lifecycle.mjs` → `validateEnvelope`, `registerOwned` |
| **connect** | Open browser bridge via pinned tool only; no probe/reconnect used as verification. | matrix: "Architecture / Capabilities" (`open_colab_browser_connection` only server-defined tool) |
| **inspect** | Catalog+cells+hardware inspected before execution; treat bootstrap-only catalog / dropped bridge as unknown (not proof). Derive state from signals. | `lib/lifecycle.mjs` → `deriveSessionState`, `reconcileCells`; matrix: "Notebook schemas (7 tools)" |
| **execute** | Approved cell only; bounded retries; guard action against session/catalog state; no Drive mount/private upload without approval. | `lib/lifecycle.mjs` → `guardAction`, `foldRun` |
| **persist** | Export artifacts and verify hash before release/teardown claims. | `lib/lifecycle.mjs` → `foldRun` (persist stage) |
| **release** | Request `runtime.unassign()` in an approved cell (only sanctioned path). Never kill MCP bridge/kernel or unrelated MCP process as "cleanup". | matrix: "Release mechanics"; `lib/lifecycle.mjs` → `guardAction` |
| **verify** | Classify evidence; release claims only supported by `VERIFIED_RELEASED` evidence — never claim "released" from absence/disconnect/reconnect. Never reconnect/probe to verify release. A reconnect can allocate a fresh runtime; a post-release run requires a new approved envelope. | `lib/lifecycle.mjs` → `classifyRelease`, `deriveSessionState`; `references/evidence-and-incidents.md` |

## Hard rules (policy; decisions in core)

1. **No teardown substitute.** Only sanctioned release = `runtime.unassign()` in an approved cell (`guardAction`/matrix).
2. **No reconnect/probe to verify shutdown.** Verify by evidence classification (`classifyRelease`), not a new connection.
3. **No secrets in logs/artifacts.** Proxy token lives in URL fragment `#mcpProxyToken=`.
4. **No allocation without complete approved envelope** (see `validateEnvelope` fields), including any post-release run (new envelope required); no Drive mount/private upload without approval.
5. **No repeated accelerator (GPU) requests** to chase better hardware.
6. **Label observed vs estimated usage.** Never present an estimate as a meter reading; accounting basis is time-only when CU rate/balance is unobtainable (no CU meter or budget guard).

## Enforced vs advisory (be honest)

| Level | Items | Backing |
|---|---|---|
| **Enforced** (deterministic, test-backed) | Plugin refuses **local shell commands** (`bash`/`shell`) whose text matches (i) `pkill`/`killall`/`kill $(pgrep\|ps …)` targeting a `colab-mcp` process, or (ii) `rm -r` of `/content`. | plugin guards + tests |
| **Advisory** (agent judgment) | Envelope completeness, ownership/duplicate-allocation prevention, duration accounting, bounded retries, export/hash verification, release-evidence classification, incident escalation, no reconnect/probe to verify release, credential hygiene, no Drive mount/private upload. The decision core makes these checkable; it does not intercept. | skill + decision core |

Notebook-cell code (`!pkill …`, `!rm -rf /content`) and MCP tool arguments are
**never inspected**: the guard only sees the `bash`/`shell` tool's command
text, so those paths remain advisory.

For Colab lifecycle, those two plugin refusals are **all** that is
mechanically enforced. Policy text is not a budget guard. No compute-unit cap
or CU guard is claimed: the compute-unit rate and balance are unavailable in
reach, so accounting basis is time-only and conservative.

## Five state dimensions (never conflate)

Local MCP server · browser bridge · dynamic tool catalog · notebook identity ·
runtime allocation status.

- A bootstrap-only tool catalog is **not** proof that compute stopped.
- A live MCP server is **not** proof that compute is allocated.
- Catalogs change as browser connectivity changes (`send_tool_list_changed()`).

## References

- `references/capability-matrix.md` — pinned provenance; capability truth; notebook schemas (7 tools); release mechanics; do-not-invent-tools. Observed scope: CPU-only live run.
- `references/evidence-and-incidents.md` — release evidence ladder, ownership ledger, timeout honesty, incident protocol, cleanup template, credential hygiene.

## Decision core

When a lifecycle decision is ambiguous, consult `lib/lifecycle.mjs`: pure,
zero-dep, no-I/O normative decisions (7 exports): `validateEnvelope`,
`deriveSessionState`, `registerOwned`, `reconcileCells`, `guardAction`,
`classifyRelease`, `foldRun` — pinned by `tests/opencode/test-colab-lifecycle.mjs`.
The core decides; this skill explains the policy.
