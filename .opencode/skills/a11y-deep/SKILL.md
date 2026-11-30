---
name: a11y-deep
description: Use when a deep accessibility audit or remediation is needed - WCAG conformance, screen readers, keyboard and focus order, contrast, or assistive technology
---

# A11y Deep

> Core seam: all work consumes the one shared core in `using-sdlc-lean` by pointer; never fork, duplicate, or restate it.

The core emits the one provenance snapshot for the run; this domain adds no fields of its own.

## Domain guidance

- Scope the audit by WCAG level and the exact surfaces in the brief; name the target level before listing findings.
- Start with semantic structure: landmarks, headings, labels, and reading order. Fix structure before styling.
- Check keyboard-only paths, focus order and visibility, 4.5:1 text contrast (3:1 for large text and controls), 24px targets, and 200% zoom.
- Run a screen reader on the real critical flow; automated scans alone miss naming, state, and live-region errors.
- Report each finding as `file:line`, impact, WCAG criterion, and the smallest fix; recheck the affected flow after the fix.
