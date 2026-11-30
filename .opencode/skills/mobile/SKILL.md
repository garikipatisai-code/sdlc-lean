---
name: mobile
description: Use when building or porting a mobile app across iOS, Android, or web - native, cross-platform, or hybrid; screen parity, offline behavior, or store release
---

# Mobile

> Core seam: all work consumes the one shared core in `using-sdlc-lean` by pointer; never fork, duplicate, or restate it.

The core emits the one provenance snapshot for the run; this domain adds no fields of its own.

## Domain guidance

- Pick the platform path from the brief: native per OS, one cross-platform codebase, or a hybrid wrapper. State the choice and its trade-off once.
- Design for the smallest supported screen first; keep layout, touch targets, and safe areas consistent across OS versions.
- Keep offline behavior explicit: cache what the app needs on launch, queue writes, and show sync state instead of guessing.
- Respect platform conventions for navigation, back, permissions, and notifications; do not reuse web-only patterns verbatim.
- Before handoff, run the app on each target OS or emulator and confirm the critical flow, cold start, and offline-to-online transition.
