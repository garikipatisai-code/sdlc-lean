---
name: xlsx
description: Use when creating, editing, or reading spreadsheets (.xlsx/.csv) - formulas, sheets, or tabular reports
---

# XLSX

> Core seam: all work consumes the one shared core in `using-sdlc-lean` by pointer; never fork, duplicate, or restate it.

The core emits the one provenance snapshot for the run; this domain adds no fields of its own.

## Domain guidance

- Put logic in formulas, not hardcoded outputs; keep cell references intact.
- Preserve formatting, merged cells, sheet names, and column widths when editing an existing workbook.
- Read deliberately as values or as formulas, and state which one the task needs.
- Watch for stale cached formula results: recalculate before reading computed cells.
- Use the spreadsheet library already installed in the project. Do not add a dependency for a single workbook.
