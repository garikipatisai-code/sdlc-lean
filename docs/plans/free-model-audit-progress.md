# Free-model audit — progress ledger
Goal: verify OpenCode activity logs use free models as desired.
Acceptance: model/provider counts + free% + verdict vs desired routing.
Budget: 3 iterations, live UTC 2026-11-17.
Tasks:
- [x] locate logs/DBs (/home/appusai/.local/share/opencode/log/opencode.log, opencode.db)
- [ ] query model/provider aggregates (explorer ses_e1666356bffeEB3nBnbWMKpGSN)
- [ ] verdict vs routing table (P: super-vl:free round-robin, S fallbacks)
Ledger rows: explorer MUSCLE console-openrouter/super-vl:free medium+thinking; implementer MUSCLE console-openrouter2/super-vl:free medium.

## Findings 2026-11-17 UTC (explorer ses_e1666356bffeEB3nBnbWMKpGSN)
- Total sessions opencode.db: 5034, opencode-local.db: 0
- Desired P free in use: super-vl:free 691 (538 console-openrouter +89 console-openrouter2 +64 thinking), beam-free 218, iceman-contributor-free 70, longcat-2.5-free 28, north-mini-code:free 21 — GOOD
- BLOCKED denylist in use: muse-spark-1.3-contributor 2156 + muse-spark-free 75 — VIOLATION, must remove from free-pool/MUSCLE
- Paid-heavy: deepseek-v4.1-flash ~1391+68free, deepseek-flash/v4-pro ~35 — 74% paid vs 26% free, NOT free-first
- Verdict: partially utilizing free as desired (P free present) but dominated by blocked+paid; fix routing to enforce P order super-vl -> north-mini -> beam/iceman/longcat.
- Critic debt: code-reviewer/security-reviewer skipped (read-only audit, no code diff) — retro-sweep noted.
