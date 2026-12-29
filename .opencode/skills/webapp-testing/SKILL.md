---
name: webapp-testing
description: Use when testing a web application - unit, integration, and end-to-end coverage, browser automation, flaky tests, or CI test strategy
---

# Webapp Testing

> Core seam: all work consumes the one shared core in `using-sdlc-lean` by pointer; never fork, duplicate, or restate it.

The core emits the one provenance snapshot for the run; this domain adds no fields of its own.

## Domain guidance

- Match test level to risk: fast unit tests for logic, integration tests at boundaries, and a small end-to-end set for critical user flows.
- Use the test runner and browser tooling already installed in the project; do not add a framework for one test.
- Prefer `data-testid` over CSS/XPath selectors; keep native Playwright per suite, no new deps. (wshobson e2e, https://github.com/wshobson/agents, 2025)
- E2E recon-then-action: `networkidle` where stable, else explicit assertion (no blind wait on streams) → screenshot+DOM → act; re-recon before retry. (anthropics webapp-testing, https://github.com/anthropics/skills, 2025)
- Prefer hermetic fakes and local fixtures over live services; keep tests deterministic and parallel-safe.
- Name tests after the behavior they cover and assert one thing per test; do not weaken an existing assertion to make a run pass.
- Long-lived dev servers (OpenCode 2.7+): start with shell `background: true` + `persistent: true` so the server outlives the tool call; stop it before finishing. Non-persistent background work is joined before a subagent reports.
- Triage flakiness at root cause (timing, shared state, network) before retry/skip; debug headed with trace/video, never fixed sleeps; report skips as findings.
