---
name: writing-release-notes
description: Use when preparing a release, changelog entry, or version bump. Reader-change entries only - never code descriptions
---

# Writing Release Notes

> Core seam: all work consumes the one shared core in `using-sdlc-lean` by pointer; never fork, duplicate, or restate it.

**Refusal: an entry that describes the code instead of the reader's change.**

Each entry answers: what changes for the reader (upgrade? action? break?).
Sections: Breaking (with migration), Added, Fixed, Deprecated (with removal date).
Derive from merged diffs/PRs, propose a version bump (breaking → major), and
provide the copy-pasteable release command. No internals, no file lists.
Route: `/release` reads the diff read-only, drafts the sections and version bump,
and stops. Publishing requires explicit human approval; never infer consent.
A version bump driven by a dependency? See `dependency-upgrade`.
