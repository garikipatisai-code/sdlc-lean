# L-008 Secrets never free; fail-closed probe
- Status: verified
- Last-verified: 2026-12-04
- Review-by: 2027-03-04 (quarterly) or sooner if picker/probe disagrees
- Scope: Any probe, switch, test, or script that touches model/provider access.
- Lesson: Never pass secrets to free/untrusted paths or log them; probes must fail closed.
  Do not add or use `--skip-probe` to bypass a failing probe; fix the probe or the environment instead.
- Verify (fresh every use, never trust blind): `rg -n -- "--skip-probe|sk-proj|AIza" .` (expect no secret material; no skip-probe bypass in scripts/usage); confirm probe path exits non-zero on failure.
- Evidence: claim | source | date — "secrets never free + fail-closed probe + no --skip-probe" | operator session (switch/probe hardening) | 2026-12-04
- Confidence: high (explicit project rule; verify by grep before trust)
