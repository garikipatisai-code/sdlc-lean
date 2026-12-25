# Executable Falsification Checklist

Use this checklist for empirical or algorithmic R&D changes where static review is insufficient. Every layer runs locally for \$0 with zero LLM trust required. (Inside the `sdlc-lean` repo, `./scripts/...` is the same source file as `~/.config/opencode/scripts/...`.)

## 4 Falsification Layers

1. **Multi-pillar regression gate (`~/.config/opencode/scripts/metric-gate.mjs`)**
   - Freeze prior non-negotiable pillars once from a verified baseline:
     ```sh
     node ~/.config/opencode/scripts/metric-gate.mjs freeze --current metrics/baseline.json --rules metrics/rules.json --out metrics/frozen.json --commit <sha>
     ```
   - Gate every candidate change against the frozen baseline (`exit 0` PASS, `exit 1` FAIL, `exit 2` error/tamper):
     ```sh
     node ~/.config/opencode/scripts/metric-gate.mjs check --baseline metrics/frozen.json --current metrics/current.json
     ```
   - Do not weaken `hard_min`, `hard_max`, or tolerances without explicit re-approval and a fresh freeze.

2. **Property-based invariant fuzzing**
   - Run targeted fuzzing with the repo's native library: **Hypothesis** (Python), **`fast-check`** (JS/TS), or **`proptest`** (Rust).
   - Check commutativity, idempotence, round-trip serialization, boundary inputs, Unicode/control characters, `NaN`/`Infinity`, and empty/singleton sets.
   - Install Python Layer 2–3 tools inside project R&D virtualenvs via `uv pip install hypothesis z3-solver`.

3. **Symbolic / algebraic verification**
   - Use **SymPy** or **Z3** to check closed-form equations, inequalities, monotonicity, conservation laws, normalization bounds, or finite-state protocol invariants.
   - Save failing counterexamples verbatim as regression tests.

4. **Black-box adversarial red-team harness**
   - Run an isolated runner script against a read-only checkout/commit of the target repository (for example, the `~/epistemic-sheaf-redteam` pattern).
   - Never mutate the target repo from the harness; test prompt injection, path/symlink escapes, malformed state, and threshold edge cases end to end.

## Logging Rule

Every falsification run appends **one record** to `.sdlc/experiments.jsonl` via `~/.config/opencode/scripts/experiment-ledger.mjs` (`kept`, `reverted`, `dead_end`, or `inconclusive`):

```sh
node ~/.config/opencode/scripts/experiment-ledger.mjs log \
  --hypothesis "<falsifiable claim>" \
  --verdict kept|reverted|dead_end|inconclusive \
  --why "<concise evidence from metric-gate / fuzzer / red-team>" \
  --commit "<sha>" \
  --metrics '{"metric_name": 0.0}'
```

Execute verification commands via the read-only `verifier` subagent; hand fixes and commits back to `implementer`.
