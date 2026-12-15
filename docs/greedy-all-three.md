# Greedy-All-Three Operator Policy

Spec: `docs/specs/2026-12-14-greedy-all-three.md` (normative by pointer; this
doc states operator policy only and does not restate gate logic — the
authoritative checks are the exported functions in
`scripts/greedy-all-three-gate.mjs`).

Policy: maximize correctness, speed, and resource efficiency inside hard
floors and ceilings. On any conflict, STOP — never degrade a floor to gain
speed or resources, and never exceed the ceiling to gain correctness.

## Definitions

- **Correctness floor** — fresh verification evidence is present and passing:
  focused tests, full suite, lint, spec mapping, spec-check verify, fresh
  evidence, and a clean diff. Any missing or failing item is below the floor.
- **Resource ceiling** — work stays inside the declared budget and allowed
  file scope: iteration and merge counts do not exceed their caps, and every
  touched file is in the approved allow-list. Any breach is over the ceiling.
- **Speed inside floors** — a speed claim is admissible only when the floors
  above pass, the change is the smallest fix, and a recorded measurement
  (workload, dominant cost, p50/p95/p99, budget, share, predicted gain)
  backs it. An unmeasured speed claim is not admissible.

## CLI

```
node scripts/greedy-all-three-gate.mjs --help
node scripts/greedy-all-three-gate.mjs --evidence <file>
node scripts/greedy-all-three-gate.mjs --stdin
```

`--help` exits 0. JSON evidence (via `--evidence <file>`, `--stdin`, or piped
stdin) must satisfy `checkCorrectnessFloor` for PASS/exit 0; missing, invalid,
unreadable, or failing evidence fails closed with `STOP:correctness-floor` and
a nonzero exit. No args with no piped evidence also fails closed.

## Ledger Field Spec

Every run writes one ledger entry. All fields are required and non-empty;
an incomplete or stale entry is a stop (`STOP:ledger-incomplete`).

| Field | Requirement |
| --- | --- |
| `run` | Non-empty string identifying the run. |
| `domain` | Non-empty string naming the domain. |
| `sources` | Non-empty array of non-empty strings. |
| `claims` | Non-empty array of non-empty strings. |
| `budget` | Non-empty string stating the declared budget. |
| `result` | Non-empty string stating the outcome. |
| `verdict` | Non-empty string (`PASS` only when every check passes). |
| `evidence.command` | Non-empty string: the exact verification command run. |
| `evidence.outcome` | Non-empty string: that command's outcome (e.g. exit code). |

Completeness is judged solely by `validateLedger` in
`scripts/greedy-all-three-gate.mjs`; do not reimplement it elsewhere.

## Stop Template

On any floor, ceiling, speed, or ledger failure, stop and hand over honestly
using this template — never report PASS for incomplete work:

```
STOP:<reason>
- Missing/breached: <field or check that failed>
- Evidence present: <command + outcome, or "none">
- Needed to proceed: <exact evidence or approval required>
- State: incomplete — no PASS claimed
```

### Stop-or-Escalate Decision

`decideStopOrEscalate` in `scripts/greedy-all-three-gate.mjs` is the final
step: pass the breach returned by any gate check (`null` when none).

- `null` → `{ decision: 'CONTINUE' }`.
- Any `STOP:*` breach → `{ decision: 'STOP', handover, ceoBrief, clarification }`:
  - `handover.state` names the breach and `handover.remainingWork` states
    what is needed to proceed — hand over honestly, never claim PASS.
  - `ceoBrief` carries `decision`, `recommendation`, `evidence`, `risk`,
    `whyNow`, and `effectDefault` (all non-empty) for escalation.
  - `clarification.needs` lists at most two clarifying items.
- There is no degrade, bypass, or continue-anyway path: extra options
  (e.g. weaken/degrade flags) never downgrade a STOP, and a non-`null`,
  non-`STOP:*` input fails closed to STOP: `STOP:unknown-breach`.

Fill the Stop Template above from the returned `handover`, `ceoBrief`, and
`clarification` fields; do not reimplement the decision elsewhere.
