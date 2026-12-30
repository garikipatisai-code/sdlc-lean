---
name: pptx
description: Use when creating, editing, or reading slide decks (.pptx) - templates, layouts, or presentations
---

# PPTX

> Core seam: all work consumes the one shared core in `using-sdlc-lean` by pointer; never fork, duplicate, or restate it.

The core emits the one provenance snapshot for the run; this domain adds no fields of its own.

## Domain guidance

- Start from the deck's template and layouts; keep the master and theme intact.
- Edit text and shapes in place; preserve slide order and speaker notes.
- Keep type sizes and colors consistent with the layout; avoid one-off overrides per slide.
- Use the presentation library already installed in the project. Do not add a dependency for a single deck.
- Before handoff, reopen the file and confirm the changed slides render.
