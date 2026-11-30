---
name: docx
description: Use when creating, editing, or reading Word documents (.docx) - templates, tracked changes, or structured reports
---

# DOCX

> Core seam: all work consumes the one shared core in `using-sdlc-lean` by pointer; never fork, duplicate, or restate it.

The core emits the one provenance snapshot for the run; this domain adds no fields of its own.

## Domain guidance

- Start from the supplied template or existing document; preserve styles, numbering, and section setup.
- Edit paragraphs, tables, and headers as structured content. Keep heading levels so navigation survives.
- Preserve tracked changes and comments; do not flatten them into plain text.
- Use the library already installed in the project. Do not add a dependency for a single document.
- Before handoff, reopen the file and confirm the edited sections render.
