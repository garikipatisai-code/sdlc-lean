# Global knowledge progress

- [x] T1 store resolve + containment — 4/4 focused pass
- [x] T2 freshness + promotion gate — 6/6 focused pass
- [x] T3 scoped inject caps + plugin seams — 7/7 focused pass
- [x] T4 hardening secrets/mode/no-exec — 10/10 focused pass
- [x] Full `npm run verify` + review + close
- Full verify: 828 pass / 0 fail (2026-12-06). Code review dispatched; close after dispositions recorded.
- Review dispositions (2026-12-06): fixed 1 newline sanitize in injectScoped, 2 Tags: parsing in parseEntry, 3 secret-skip in injectScoped, 4 relative-XDG fallback, 5 plugin name sanitize both seams, 8 fail-closed wording, Q3 optional now param. Deferred needs-human: 7 shared slice helper (keep diff minimal while store is names-only), Q1 hardlink nlink + dir caps (content-reader task), Q2 extra seam coverage (plan cases covered 13/13).
- Post-review focused: 13/13 pass.
- Full verify post-review: 831 pass / 0 fail.
- Close refused once on evidence typo (my plan_sha256 `…7533a85f…` vs gate `…7533d75a85f…`); hash corrected, no plan drift — verify passes on full hashes.
