---
description: End-to-end web-game pipeline - design, plan, build, perf/a11y gate, ship
agent: build
---

> Core seam: all work consumes the one shared core in `using-sdlc-lean` by pointer; never fork, duplicate, or restate it.

Web game end-to-end for: $ARGUMENTS.

Follow the pipeline, invoking each skill in order. Do not skip steps:

1. **Route** — load `web-game-development`; classify new/existing, pinned engine, 2D/3D, multiplayer, target portals/devices. Read the engine matrix before choosing.
2. **Design** — `brainstorming` (core loop, kill criteria, engine choice) is a HARD GATE. Refuse to plan content before the verb is fun.
3. **Plan** — `writing-plans` with tasks for deterministic sim, render, input, perf budgets, netcode (if any), accessibility, saves, and ship. After human approval: `node scripts/spec-check.mjs approve docs/plans/<slug>.md` (installed copy if the repo lacks it). Do not implement before it succeeds.
4. **Build** — `executing-plans` inline, or `subagent-driven-development` for independent tasks. TDD the sim/content logic; greybox before art.
5. **Review** — `requesting-code-review` (correctness, security, performance, maintainability) + `lean-review` on the diff. Address via `receiving-code-review`.
6. **Visual loop** — screenshot→critique→fix, max 2–3 rounds; cheapest-evidence-first (DOM/a11y snapshot/console before pixels; pixels only for layout/clipping/responsive/charts/canvas/design-fidelity); Playwright `toHaveScreenshot` with committed baselines, `--update-snapshots` only for intentional changes (note threshold/maxDiffPixels); Build→Test gates (local fast loop, human judges ambiguous diffs); when a Figma file exists, coordinator extracts variants/typography/spacing/grid into spec BEFORE implementers dispatch; non-convergence → escalate with raw screenshots, never silently loop.
7. **Verify** — `verification-before-completion` with fresh evidence: replay determinism, p95 frame time on mid-tier hardware, bundle/asset/GPU budgets, input latency, a11y checklist, portal build.
8. **Ship** — run the launch checklist in `references/web-shipping.md`; analytics, save migration, rollback artifact ready.
