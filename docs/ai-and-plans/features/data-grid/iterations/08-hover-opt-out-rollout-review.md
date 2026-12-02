---
kind: ai-review
status: completed
created: 2026-12-02
---

# Hover opt-out rollout pre-review

## Stage 1

The initial review found three medium-severity issues:

1. Fluent Table hover background or foreground could remain visible under the opt-out in
   Indexes and Cluster Dashboard.
2. The Indexes hover selector outranked its pressed-state selector.
3. Local Quick Start's setup-settings table was missing from the rollout.

All three were valid and fixed. The validation pass found no remaining code defects. Browser
checks confirmed the setting and live reduced-motion cases for Results, Indexes, Dashboard,
StatusList rows and the Local Quick Start table. No other extension-owned row/item hover
surfaces were found. Native VS Code controls and workbench-rendered trees, menus, quick picks
and notifications remain excluded.

## PR feedback

### C01 — Shareable component API

`StatusList` now exposes `disableHighlightOnHover`, which suppresses pointer-only feedback while
retaining row layout and keyboard focus. Its CSS customization points use component-neutral
`--status-list-*` names. Consumers continue to carry VS Code's live reduced-motion instruction
through those variables, rather than using a DocumentDB-specific class or variable namespace.

The package is bumped from `1.3.0` to `1.4.0`, and the changelog entry for this additive API is
recorded under `1.4.0` rather than modifying the existing `1.3.0` entry.

## Author decisions

- Keep the shared accessibility setting; do not add view-specific settings.
- Keep pointer-only hover disabled only for the combination
  `disableHighlightOnHover || body.vscode-reduce-motion`.
- Preserve Table selection, selected foreground, keyboard focus, pressed feedback, action
  controls, links and tooltips.
- Preserve the existing read-on-open configuration semantics. The reduced-motion body class
  remains live.

## Verification

- Focused hover tests: 68 passed.
- Build and strict test type checks passed.
- Browser-computed styles verified hover, opt-out and reduced-motion behavior.
- Full runtime suite passed after restoring lockfile-pinned dependencies: 10,161 passed,
  1 skipped.
- Packaging passed.
