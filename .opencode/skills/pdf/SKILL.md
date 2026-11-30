---
name: pdf
description: Use when creating, editing, or extracting text from PDF documents - page order, metadata, or scanned pages
---

# PDF

> Core seam: all work consumes the one shared core in `using-sdlc-lean` by pointer; never fork, duplicate, or restate it.

The core emits the one provenance snapshot for the run; this domain adds no fields of its own.

## Domain guidance

- Prefer the PDF tooling already installed in the project. Do not add a dependency for a single document.
- For extraction, keep reading order and page boundaries; flag tables and figures for a visual check.
- For edits, preserve page order, metadata, links, and bookmarks; do not rasterize a text PDF just to change it.
- Scanned pages need OCR; say so rather than guessing at text.
- Before handoff, confirm the changed pages render with the expected content.
