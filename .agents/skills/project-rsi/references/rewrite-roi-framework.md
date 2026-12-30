# Project RSI — 4-Tier Escalation Ladder & Rewrite ROI Framework

Grounded in empirical industry rewrites (`Ruff`, `uv`, `Oxc`, `TypeScript-Go / tsgo`, `Cloudflare Pingora`, `Polars`, `Ripgrep`) and closed-loop differential parity verification.

## 1. The 4-Tier Escalation Ladder

| Tier | Scope | Evidence Trigger | Parity & Safety Contract | Authorization |
|---|---|---|---|---|
| **Tier 1 — In-Place Micro-RSI** | Algorithmic, data-structure, caching, I/O batching, concurrency, edge-case fixes in existing language | Profiled hotspot / defect in `02-seams/<mod>.md` | Small diff (`<= 5` target, charter `max_files_per_iter`); tests + `verify-diff` + `metric-gate` + BRAIN critics | **Auto** inside approved charter |
| **Tier 2 — Same-Language Architectural Shift** | Data-layout redesign (SoA/arena/zero-copy), async/worker model, storage/index redesign | `2` Tier-1 dead ends on seam OR `> 50%` runtime in structural overhead | Frozen black-box seam tests; `option-selection` matrix; phased worktree commits | **CEO Brief** if widening charter scope |
| **Tier 3 — Native Hot-Path Extension (Strangler FFI)** | Rewrite ONLY the measured `10–20%` compute/parsing/I/O kernel in Rust (`PyO3`/`NAPI-RS`), C++/Cython, Go, or WASM behind an existing facade | Interpreter/GIL/GC ceiling proven, hot path `>= 60%` of cost, **1-iteration spike proves `>= 3×` speedup** preserving host ecosystem/plugins | Drop-in facade + `rsi-gate diff-oracle` (**0 divergences** on golden + fuzz corpus) + wheel/build matrix + fallback flag | **Mandatory CEO Brief** (isolated spike first) |
| **Tier 4 — Full Drop-In Language Rewrite** | Clean-room / strangler replacement binary or library in optimal language | **All 4 gates below hold** | Black-box conformance suite FIRST + `rsi-gate diff-oracle` (**0 divergences**) + vertical-slice strangler build + side-by-side `metric-gate` proof | **Mandatory CEO Brief** + explicit human go-ahead; human ALWAYS merges |

## 2. Language-Fit Selection Matrix

| Target Language | Best Fit | Real-World Precedents | Trade-offs |
|---|---|---|---|
| **Rust** | CPU/parsing/SIMD-bound, zero-GC tail latency, replacing unsafe C/C++, tight memory ceiling, PyO3/NAPI-RS kernels, `< 10 ms` CLI startup | `ruff`, `uv`, `oxc`, `ripgrep`, `Pingora`, `polars` | Steepest contributor ramp; slower cold compile; strict borrow rules on cyclic ASTs |
| **Go** | Cyclic AST/graph tools where low-latency GC preserves JS/TS/Python structure at ~10× speedup, network proxies/daemons/CLIs with fast builds & easy cross-compile | `tsgo`, `esbuild` | GC pauses & larger runtime footprint than Rust/Zig; weaker C/Python FFI ergonomics |
| **Zig / C / C++** | Direct C ABI drop-in, embedded/GPU/SIMD kernels, ultra-tiny zero-runtime binaries | systems kernels, native codecs | Manual memory safety risk (prefer Rust unless C ABI / ecosystem mandates) |
| **WASM** | Sandboxed portable compute kernels shared across browser + server runtimes | client-side parsers/codecs | Boundary serialization overhead; no direct OS syscalls without WASI |

Use `option-selection` to score candidate languages against: bottleneck type, data-graph shape (tree/DAG vs cyclic), host plugin ecosystem, build/distribution matrix, and maintainer familiarity.

## 3. Four Mandatory Gates for Tier 4 (Full Rewrite)

ALL four must have recorded evidence before proposing a Tier 4 rewrite:

1. **Runtime-wide bottleneck:** Startup latency, memory floor, or pervasive GIL/V8 overhead prevents Tier 3 FFI from eliminating the ceiling.
2. **Stable interface/spec:** Mature CLI, wire protocol, or API contract (no rapidly shifting product requirements).
3. **Weighted ROI `>= 5×`:** Measured speedup, reliability, or operating-cost win outweighs migration, packaging, plugin breakage, and contributor cost (`option-selection` matrix).
4. **Measured vertical-slice spike proof:** Minimal end-to-end slice built in the isolated worktree, passing conformance fixtures and benchmarked side-by-side against legacy.

## 4. Micro-Spike Proof Protocol (Tier 3 & Tier 4)

1. Isolate the spike inside the `rsi/<slug>` worktree under a declared spike directory (`rewrite_paths` only after approval).
2. Freeze a language-agnostic black-box corpus (`.sdlc/rsi/corpus.jsonl`: CLI stdout/stderr/exit codes, JSON/wire fixtures, boundary & error cases, plus randomized fuzz cases).
3. Implement ONLY the hot kernel (Tier 3) or one thin end-to-end slice (Tier 4) with hardware-aware data layout / allocations / concurrency (never a literal line-by-line port).
4. Run `rsi-gate.mjs diff-oracle --mode exact|json|tolerance` → require `failed === 0`.
5. Measure median of `N >= 3` runs against legacy with `metric-gate.mjs`.
6. Submit the **6-field CEO Brief**: (a) Goal & tier, (b) Spike speedup & parity numbers, (c) New toolchain/dep & build matrix, (d) Ecosystem/plugin impact, (e) Fallback/reversal plan, (f) Exact ask (`approve Tier 3/4` vs `stay Tier 1/2` vs `stop`).

## 5. When NOT to Rewrite (Explicit Abstain Criteria)

- **External bottleneck:** Network RTT, remote API latency, or unindexed DB query dominates wall time (~0% language-rewrite speedup).
- **Shifting requirements:** Spec churn destroys parity-verification ROI.
- **Heavy host-language plugin ecosystem:** Prefer **Tier 3 FFI kernel** behind the existing host API instead of breaking plugins with Tier 4.
- **Line-by-line literal port:** Replicating slow algorithms and allocation patterns in a faster language wastes the rewrite; redesign data layout first.
