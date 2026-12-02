---
feature: data-grid
kind: ux-review
status: historical
prs: [1142]
created: 2026-11-30
---

# Collection View data grid (React Data Grid) — UX Review Pack

> **Who this is for:** anyone triaging the hands-on UX findings for the React Data Grid (RDG)
> migration of the Collection View Table and Tree, or planning the grid follow-up features.
> **What this is:** a single catch-up document that records a round of runtime UX feedback,
> states what the code _actually does today_ (checked against the current branch), and offers a
> **suggestion** and a **status** for each item. It also says whether each fix belongs in #1142
> or in the planned future work. Items are **sorted by priority** (P0 → P3).

- **Feature area:** `src/webviews/documentdb/collectionView/components/resultsTab/`,
  `src/utils/documentGrid/`, `src/documentdb/ClusterSession.ts`
- **PR / branch:** [#1142](https://github.com/microsoft/vscode-documentdb/pull/1142) ·
  `feature/rdg-migration`
- **Related design docs:** [README](../README.md), [design](../design.md),
  [decisions](../decisions.md), [migration parity](../migration-parity.md),
  [migration plan, "After this feature"](./01-rdg-migration-plan.md#after-this-feature),
  [grid scorecard](../grid-scorecard.md)
- **Scope:** UX only: column sizing, cell presentation, pointer interaction, accessibility
  affordances. #1142 is a migration to RDG, so each item says whether it is a **fix now**
  candidate or a **future work** candidate.
- **Review date:** 2026-11-30

## How this review was run

The operator (TN) exercised the packaged extension and dictated observations. An AI assistant
checked each one against the code, traced its cause (including RDG `7.0.0-beta.64` sources in
`node_modules/react-data-grid/lib/`), and wrote it up. A research subagent read the partner
implementation in microsoft/vscode-cosmosdb (Query Editor results, also RDG, pinned to
`7.0.0-beta.61`) for items 1 and 2. Heavier trade-offs are in
[Open ideas](#open-ideas--options-pros--cons).

## Legend

### Priority

| Priority | Meaning                                            |
| -------- | -------------------------------------------------- |
| **P0**   | Blocking — the user gets stuck                     |
| **P1**   | Broken / misleading, or a consistency & safety gap |
| **P2**   | Polish, expectation, or a smaller feature gap      |
| **P3**   | Nice-to-have / cosmetic / acknowledged             |

### Status

| Status             | Meaning                                                                  |
| ------------------ | ------------------------------------------------------------------------ |
| 🟠 **Open**        | Recorded + analyzed; carries a recommendation but stays a _suggestion_   |
| 🟡 **Open (soft)** | Open, but depends on an investigation or is a soft "leave as-is"         |
| ✅ **Implemented** | Changed on this branch and verified (Decision + commit link recorded)    |
| 🚫 **Closed**      | Won't fix — with a mandatory one-line reason                             |
| 🔗 **Tracked**     | Deferred to a repo issue (linked); dropped from the active priority list |

> **Items are worked in iterations.** Anything still 🟠 Open at the end of an iteration
> **moves to the next one**. An item leaves this ledger only as ✅ Implemented, 🚫 Closed,
> or 🔗 Tracked.

### Markers (inline)

| Marker            | Meaning                                                 |
| ----------------- | ------------------------------------------------------- |
| ⚠️ **Flag**       | Confirmed gap or bug                                    |
| 💡 **Suggestion** | A design/wording recommendation to react to             |
| 🔍 **Answered**   | A "how does this work?" question answered from the code |

> **Decision versus delivery:** the [iteration log](#iteration-log) records the operator's
> choices. All seven items remain open for implementation or evaluation; approval is not
> evidence that the branch implements the behavior.

---

## Groups

The six observations fall into four groups. Related items are considered together, but Table
and Tree need not use the same presentation.

| Group                        | Items | Shared mechanism                                                                         |
| ---------------------------- | ----- | ---------------------------------------------------------------------------------------- |
| **G1. Column widths**        | 1, 2  | RDG `width: 'auto'` columns, measured and re-measured by RDG's `useColumnWidths`         |
| **G2. Composite-value text** | 3, 4  | `toGridCellValue` / `toTreeNodes` choose the display string for objects and arrays       |
| **G3. Pointer on cells**     | 5     | `user-select: text` on the Table (parity T11); the planned selection and copy features   |
| **G4. Accessibility aids**   | 6, 7  | Webview configuration plumbing and the existing `Announcer` / Escape-to-exit conventions |

## The story in one paragraph

The migration works and its behavior is largely sound. Hands-on use, though, shows a regression
that SlickGrid hid: RDG sizes columns to their content. A column holding an embedded document
therefore grows to the width of the document's full `JSON.stringify` text. Resizing one column
also re-measures its unresized neighbors, so the columns to its left move until they have been
resized themselves. A column drag and a window resize call for different behavior: keep the
other columns still during the drag, but let untouched columns use the space when the pane
changes size (G1). The full-JSON display is an older payload and size risk that RDG made
visible. In Table, keep a short preview so users can compare values without stepping in;
in Tree, a field count tells users what they can expand (G2). The text-selection cursor is a
parity decision (T11) that conflicts with the planned
range selection and context-menu copy, and it should be reversed deliberately (G3). A general
hover-highlight setting and an Escape announcement on grid entry are small additions that
follow existing patterns (G4).

---

## Priority index

| #   | Priority | Group | Item                                                                  | Proposed timing             | Status  |
| --- | -------- | ----- | --------------------------------------------------------------------- | --------------------------- | ------- |
| 1   | **P1**   | G1    | Auto-sized columns grow to the full width of embedded-document text   | Prototype; stop for F5      | 🟠 Open |
| 2   | **P1**   | G1    | Resizing a column moves its unresized left neighbors                  | Same F5 gate as item 1      | 🟠 Open |
| 3   | **P2**   | G2    | Embedded documents are stringified whole on the host for every cell   | B: two-field Table preview  | 🟠 Open |
| 4   | **P2**   | G2    | Tree shows `{...}` with no hint of size                               | A: direct-child counts      | 🟠 Open |
| 5   | **P2**   | G3    | Cells show the text cursor and allow substring selection              | B: copy display text now    | 🟠 Open |
| 6   | **P2**   | G4    | No setting to turn off the row hover highlight                        | Fix now; roll-out → issue   | 🟠 Open |
| 7   | **P2**   | G4    | Entering the grid does not tell screen-reader users that Escape exits | Fix now, verify in G3b pass | 🟠 Open |

---

## P0 — Blocking (the user gets stuck)

None.

## P1 — Broken / misleading, or consistency & safety

### 1. Auto-sized columns grow to the full width of embedded-document text ⚠️

**Priority:** P1 · **Status:** 🟠 Open · **Group:** G1

> **TN leans towards a width limit on the _initial_ autosize**, because a reasonable autosize
> for scalar values should not let one embedded document take over the table.

**Observation:** Columns autosize to their content, which is generally reasonable. For embedded
objects, though, the whole object is written out, so a single column can get very wide.

**Finding:**

- ⚠️ No column sets a width. [`DataViewPanelTable.tsx:31`](../../../../../src/webviews/documentdb/collectionView/components/resultsTab/DataViewPanelTable.tsx)
  passes only `{ resizable: true }`, so RDG applies its default `width: 'auto'` and
  `minWidth: 50` (`react-data-grid/lib/index.js:759-760`). RDG measures each `auto` column
  after its first render and stores it as a `measured` width (`useColumnWidths`, `index.js:1110-1175`).
- ⚠️ The measured content is the full display string. For objects, `toGridCellValue`
  ([`toTablePage.ts:13-23`](../../../../../src/utils/documentGrid/toTablePage.ts)) calls
  `valueToDisplayString`, which returns `JSON.stringify(value)` for `Object`, `Map`, `DBRef`,
  `Code` and unknown types
  ([`ValueFormatters.ts:70-83`](../../../../../packages/documentdb-js-schema-analyzer/src/ValueFormatters.ts)).
  `TypedValueCell` ellipsizes, but the `auto` track is sized to the unclipped text first.
- 🔍 This is not new data. SlickGrid on `main` used the same `valueToDisplayString`
  (`src/utils/slickgrid/mongo/toSlickGridTable.ts:83` on `main`), but it rendered fixed-width
  columns (`minWidth: 100`), so the long text stayed clipped. RDG's content sizing made it
  visible. Long strings have the same effect, though they are less common.
- ⚠️ `maxWidth` alone is not the fix. RDG applies it to pointer resizing as well
  (`clampColumnWidth` in the resizer's `onPointerMove`, `index.js:2796`), so a 320 px `maxWidth`
  would stop the user from widening the column by hand.
- 🔍 **Cosmos DB** (subagent): `ResultTabViewTable.tsx:116-135` sets no `width` or `maxWidth`.
  Its defaults are `{ resizable: true, minWidth: 50 }`. Objects render through
  `toStringUniversal`, which is `JSON.stringify(value, null, 2)` with no length cap
  (`src/utils/strings.ts:58-92`). A `truncateString` helper exists but is not used in cells.
  Cosmos DB therefore has the same exposure and offers nothing to copy here. Its widths are
  controlled (`columnWidths` + `onColumnWidthsChange`, lines 72 and 275-276), and its header
  menu has "Resize by Content" and a "Resize" dialog. Those are useful for F-5 and #776.

💡 **Suggestion (migration candidate):** try a cap on _automatic_ widths (320 px is a starting
point, not a chosen limit). Do not cap an explicit drag or content fit. Keep track of which
widths the user actually chose; a width RDG measured for the current layout is not a user
preference. [O1](#o1-how-should-initial-column-widths-be-bounded-items-1-2) compares what happens
to both kinds of width when the window changes size.

🔭 **Confirmed future work, not #1142:** the native column-header menu should offer **Resize by
Content** and **Resize…** (enter a width in pixels). Both set an explicit width for that column;
neither means “reset all columns.” See the [accessibility backlog](./01-rdg-migration-plan.md#next-remaining-accessibility-issues)
under #776. F-5 covers remembering and resetting widths separately.

### 2. Resizing a column moves its unresized left neighbors ⚠️

**Priority:** P1 · **Status:** 🟠 Open · **Group:** G1

**Observation:** When a column in the middle is resized from its right edge, its left edge moves
as well, probably because of the autosizing rules. Once the column to its left has been resized
by hand, the left edge stays in place, which is the expected behavior.

**Finding:**

- ⚠️ This is RDG's intended flex behavior, confirmed in `useColumnWidths.handleColumnResize`
  (`index.js:1177-1190`). When `columnsCanFlex` is true (every column is in the viewport,
  `columns.length === viewportColumns.length`, line 1116), each resize step re-measures **every
  other column** whose width is a string (`'auto'`) and whose stored type is not `'resized'`.
  Those columns go back to their `auto` tracks and the grid redistributes, so the neighbors, and
  with them the resized column's left edge, shift. After a column has been dragged, its entry
  becomes `{ type: 'resized' }` and it is no longer re-measured. That is exactly the "touch the
  left side first" workaround TN found.
- 🔍 The same rule (`ignorePreviouslyMeasuredColumnsOnGridWidthChange`, line 1117) re-measures
  unresized columns whenever the grid width changes, for example when the panel is resized. With
  many columns (horizontal virtualization, `columnsCanFlex === false`) the shifting stops. The
  behavior therefore depends on how wide the result is, which makes it feel inconsistent.
- 🔍 **Cosmos DB** (subagent): it controls `columnWidths` but has no code that freezes measured
  widths or converts `auto` to pixels. No issue or PR about columns shifting during resize was
  found (only #2482 and #2960 in microsoft/vscode-cosmosdb, the library search and the
  migration). It is on the same RDG mechanism (beta.61), so it **probably** behaves the same.
  We have not run it to check.

💡 **Suggestion (prototype before adopting):** while dragging a header edge, hold its neighbors
at their pre-drag widths, and keep that layout at pointer-up so the edge does not jump back.
On the next actual change to the pane's available width, reflow only the automatic columns.
Keep manual widths by column key across pages of the same query/path, not across unrelated
result sets. If this cannot be done without layout instability, keep native window reflow in
#1142 and defer drag stabilization to F-5 rather than silently freezing every column. See [O1](#o1-how-should-initial-column-widths-be-bounded-items-1-2).

---

## P2 — Polish, expectation, or feature gap

### 3. Embedded documents are stringified whole on the host for every cell ⚠️

**Priority:** P2 · **Status:** 🟠 Open · **Group:** G2

> **TN is worried about converting embedded documents to strings in general**, because they can
> be very, very large.

**Observation:** Same as item 1. Beyond width, turning an embedded document into a string is a
cost and size risk.

**Finding:**

- ⚠️ `toTablePage` runs on the extension host
  ([`ClusterSession.ts:330`](../../../../../src/documentdb/ClusterSession.ts)) and serializes
  every object cell of the page with `JSON.stringify`. The strings then cross `postMessage` to
  the webview. One page of 50–500 documents with large embedded documents can produce
  megabytes of display text that is mostly hidden by ellipsis.
- ⚠️ `JSON.stringify` is also a poor BSON rendering. `ObjectId`, `Date`, `Decimal128` and
  `Binary` values inside the object do not appear as the user knows them. The text is lossy as
  well as large.
- 🔍 Arrays already get a summary in the Table (`array[N]`, `toTablePage.ts:16`), so objects are
  the odd ones out.
- 🔍 The Table already supports step-in on objects (double-click or Enter,
  `DataViewPanelTable.tsx:180`). The Tree and JSON views show the content. A full inline value
  is not the only way to see it.

> **TN's follow-up:** users can compare a few embedded fields directly in Table today.
> Replacing two different addresses with identical `{ 2 fields }` labels could be a regression.

**Decision (O2-B, Table):** preview the first two fields. Show a short type placeholder for
a nested document or array **in that field's position**; do not recurse, flatten, or fall back
to a count for the entire cell. For example, `{ "address": {…}, "active": true, … }` preserves
both the field name and the neighboring scalar. Build the bounded text on the host rather than
stringifying the whole subtree. Keep step-in for inspection and leave the top-level Table
array summary alone. [O2](#o2-how-should-embedded-documents-be-displayed-in-a-table-cell-items-3-4)
records the limits.

**Copy boundary:** O3-B copies this display text intentionally. O3-C, the future typed-copy
path, must use the underlying value, never reconstruct BSON from a preview.

### 4. Tree shows `{...}` with no hint of size; wording differs from Table 💡

**Priority:** P2 · **Status:** 🟠 Open · **Group:** G2

**Observation:** In the Tree view, objects and arrays show `{...}`. They could show how many
fields they contain, such as `{ 7 fields }`.

**Finding:**

- 🔍 [`toTreeNodes.ts:34`](../../../../../src/utils/documentGrid/toTreeNodes.ts) (root document
  row) and `:57` (embedded objects) hard-code `{...}`. Arrays show `(elements: N)` (`:62`).
  The Table uses `array[N]`. The two views use three different shapes for related concepts.
- 🔍 Arrays with more than `ARRAY_EXPANSION_LIMIT = 10` elements (`toTreeNodes.ts:12`) are not
  expandable. Their count is the only information shown, so the count matters most there.
- 🔍 The strings are not localized today (they read like symbols). A count-bearing summary is a
  user-facing phrase and needs `l10n.t` with plural forms.

**Decision (O2-A, Tree):** use localized direct-child counts for the Tree
root and embedded objects (`{ 0 fields }`, `{ 1 field }`, `{ 7 fields }`). Reuse the entries
already enumerated for expansion; arrays already report their length even when not expandable.
Tree answers “what is inside this branch?” by expanding in place. Table answers “which row do
I want?” with a preview. The two need not share display text.

### 5. Cells show the text cursor and allow substring selection ⚠️

**Priority:** P2 · **Status:** 🟠 Open · **Group:** G3

> **TN prefers that the cursor does not change and that the user cannot select text.** The plan
> is to add multi-cell selection and a context menu to copy the selected cells. Individual cells
> will get a copy menu as well, with richer options (copy as text, as BSON, as date …), not only
> a copy of the rendered text. That work starts with not letting the user select a substring.

**Observation:** Hovering over cells shows the text (I-beam) cursor, and text can be selected.
Right-click is disabled, which is expected for now.

**Finding:**

- ⚠️ This is deliberate. [`dataViewPanelTable.scss`](../../../../../src/webviews/documentdb/collectionView/components/resultsTab/dataViewPanelTable.scss)
  sets `user-select: text` on `.dataViewPanelTable` (added in WI-5, `f301fa07`) and turns it off
  only during RDG's drag (`.rdg-viewport-dragging`). It implements the parity row
  **T11 — Preserve: "Native text selection inside cells remains possible"**
  ([`migration-parity.md:42`](../migration-parity.md)). RDG's own stylesheet sets
  `user-select: none` only on the draggable header and no `cursor` on cells. The I-beam is the
  browser default over selectable text.
- 🔍 The Tree has no rule, so the browser defaults apply. Its text is also selectable, with the
  same cursor.
- 🔍 The scorecard already names the conflict: range selection by drag
  "can no longer select text inside a cell. Decide which wins"
  ([`grid-scorecard.md:374-375`](../grid-scorecard.md)). The migration plan flags F-3 with
  "settle the drag-versus-text-selection conflict". TN's lean settles it in favor of cell
  selection. Note that double-click, the scorecard's example for entering text selection, is
  already taken by step-in.
- 🔍 **Cosmos DB** (subagent): no `cursor` / `user-select` rules, so text is selectable. It
  clears stray selection with `getSelection().removeAllRanges()` on double-click and on
  Shift-range selection. No cell context menu and no multi-cell selection exist.
- ⚠️ Turning selection off now removes the only pointer copy path in the Table until F-3/F-4
  ship. Keyboard copy is also absent: RDG's `onCellCopy` (Ctrl+C on the active cell) is
  available but not wired.

**Decision (O3-B now, C later):** replace substring selection with a default pointer and
Ctrl/Cmd+C on the active cell. Copy its display text, not the type glyph, accessible label,
selected rows, or raw BSON. An object preview copies as that preview. This deliberately
revises T11 without leaving users with no cell-copy shortcut. Typed copy of the underlying
value, range selection, and their native menus are follow-up work; see [O3](#o3-what-copies-a-value-between-now-and-f-3f-4-item-5).

### 6. No setting to turn off the row hover highlight 💡

**Priority:** P2 · **Status:** 🟠 Open · **Group:** G4

> **TN asks for a setting, perhaps in the Accessibility group, that disables row tracking on
> hover.** It should read as a _general_ setting, and a follow-up issue should roll it out
> across all surfaces.

**Finding:**

- 🔍 The hover color comes from
  [`dataGridTheme.scss`](../../../../../src/webviews/documentdb/collectionView/components/resultsTab/dataGridTheme.scss):
  `--rdg-row-hover-background-color: var(--vscode-list-hoverBackground)` and
  `--rdg-row-selected-hover-background-color: var(--vscode-list-activeSelectionBackground)`,
  plus a selected-row hover foreground rule. It applies to both Table and Tree.
- 🔍 An **Accessibility** settings group already exists (`package.json`, order 80) with
  `documentDB.accessibility.hideCountPrefix` (`settingsKeys.ts:55`).
- 🔍 Collection View reads settings once, when the panel opens, into its `configuration`
  (`collectionViewController.ts:34,57,65,73`, for example `defaultPageSize`). Nothing in the
  webview listens for configuration changes today.

**Decision:** suppress pointer row tracking when `disableHighlightOnHover || reducedMotion`.
Use the effective reduced-motion preference in VS Code. Only when **both are false** may the
row highlight follow the pointer. Thus a user can opt out without enabling reduced motion, but
cannot opt back in while reduced motion is enabled.

**Confirmed setting key:** `documentDB.accessibility.disableHighlightOnHover` (boolean, default
`false`). **Proposed setting description:** “Disable highlighting the row or item under the
pointer. Reduced motion overrides this setting and disables hover highlights.”

Start with Table and Tree. Suppress hover-only backgrounds and foregrounds, including on an
already selected row; keep the actual selection and keyboard focus visible. The same rule and
setting, not per-view switches, should roll out to other surfaces in a follow-up issue.

### 7. Entering the grid does not tell screen-reader users that Escape exits 💡

**Priority:** P2 · **Status:** 🟠 Open · **Group:** G4

> **TN asks for a brief announcement when focus enters the grid**, if that is easily feasible,
> saying that Escape leaves the grid from any position, in the same way as the Monaco editors.

**Finding:**

- 🔍 The precedent exists:
  [`MonacoEditor.tsx`](../../../../../src/webviews/components/MonacoEditor.tsx) renders
  `<Announcer when={shouldAnnounce} message={l10n.t('Press Escape to exit editor')} />`. It is
  set on editor focus, once per focus session, and reset on blur. The shared
  [`Announcer`](../../../../../src/webviews/components/accessibility/Announcer.tsx) is an
  `aria-live` region.
- 🔍 Escape-to-exit is implemented for the grid in
  [`CollectionView.tsx:810`](../../../../../src/webviews/documentdb/collectionView/CollectionView.tsx)
  (`handleResultsKeyDown`): from any cell or header, plain Escape moves focus to the view
  picker. **In the Table with rows selected, the first Escape clears the selection and only the
  second one exits**, so the hint must not promise a one-key exit there.
- 🔍 **Cosmos DB** (subagent): no grid-entry announcement and no Escape hint.
- ⚠️ Timing risk: entering the grid already makes the screen reader read the grid name and the
  focused cell, and query completion fires an **assertive** "Results found" announcement. A
  second live message can interrupt or be dropped. `aria-describedby` on the grid root is not
  reliably read when focus lands on a cell.

**Decision: keep the Escape hint on entry to both grids.** Announce it politely once when
focus crosses into the grid, not when moving between its cells or headers. Re-arm it when
focus leaves. Proposed text:
Table, `"Press Escape to leave the table."` (with rows selected:
`"Press Escape to clear the selection, then again to leave the table."`); Tree,
`"Press Escape to leave the tree."`. Verify with NVDA and Narrator in the pending G3b manual
pass. If the hint is missed, doubled or interrupts the cell name, revise the timing or
delivery and retest. This check is about how to deliver the hint, not whether to keep it.

---

## P3 — Nice-to-have / cosmetic / acknowledged

None in this round.

## Implemented

None yet.

---

## Iteration log

### Iteration 1

| Item | Operator disposition                                                                   | Still outstanding                                                         |
| ---- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| 1, 2 | Trial the hybrid sizing policy; stop for hands-on evaluation.                          | F5 verdict and final automatic width cap.                                 |
| 3, 4 | B in Table for comparison; A in Tree for expansion.                                    | Implementation; 120 characters is a trial text budget, not a fixed limit. |
| 5    | B now so one cell's display text can be copied; C later for typed values.              | Implementation; exact future copy formats belong to F-3/F-4.              |
| 6    | `documentDB.accessibility.disableHighlightOnHover` or reduced motion suppresses hover. | Implement the confirmed key and precedence.                               |
| 7    | Keep the brief Escape hint on entry to Table and Tree.                                 | Implement it; verify delivery with NVDA and Narrator.                     |

---

## Open ideas — options, pros & cons

### O1. How should initial column widths be bounded? (items 1, 2)

**What happens on a real viewport change?** We compared stock RDG beta.64 with the original
proposal (cap each first measurement at 320 px and mark it `resized`). This was an isolated
headless Edge grid, not a packaged VS Code run: three auto columns, one short row, middle
header dragged 55 px right. Each triple is the measured header widths, rounded to CSS pixels.

| Browser viewport / action | Stock RDG       | Freeze every measured width |
| ------------------------- | --------------- | --------------------------- |
| 840 px, before drag       | 279 / 279 / 279 | 320 / 320 / 198             |
| 840 px, after drag        | 233 / 371 / 233 | 320 / 375 / 198             |
| Widen to 1100 px          | 363 / 371 / 363 | 320 / 375 / 198             |
| Narrow to 480 px          | 53 / 371 / 53   | 320 / 375 / 198             |
| Restore to 840 px         | 233 / 371 / 233 | 320 / 375 / 198             |

Stock RDG moved the first column during the drag, but then kept the middle column at **371 px**
through every window resize. Freezing solved the drag drift but left **205 px unused** when
widened (1098 available minus 893 used); at 480 px it required horizontal scrolling for the same
893 px of columns. It also locked in uneven initial widths in this probe. A first measurement
is not necessarily the settled layout.

| Policy                                                          | On a column drag                            | On a wider / narrower pane                                                                                                                            | Trade-off                                                                                                |
| --------------------------------------------------------------- | ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Native RDG                                                      | Untouched neighbors can move.               | Auto columns share spare space or shrink; manual widths stay put. Horizontal virtualization limits remeasurement.                                     | Least change for the migration; does not resolve item 2.                                                 |
| Freeze all after initial fit                                    | Only the dragged column moves.              | Same pixel widths; blank space when wider, earlier horizontal scroll when narrower.                                                                   | Predictable for comparison, poor use of space after docking or splitting an editor.                      |
| **Keep manual widths; reflow automatic columns on pane resize** | Hold neighbors still, including on release. | Give space back to automatic columns up to the auto cap; shrink them to their minima before scrolling. Leave spare space if all are capped or manual. | Best match for the two gestures; needs a distinction between a temporary layout width and a user choice. |

**Recommended trial, not an accepted design:** use the third policy. Respond to a change in the
**containing pane's inline size**, not just a window event: sidebar toggles and editor splits
also change the space. Do not treat header drags, height-only changes or scrollbar appearance
as new window widths. Preserve the Tree's [stable scrollbar gutter](./02-rdg-execution-plan.md);
do not clear the whole width map on every observer notification. Size newly visible columns
when measured rather than rendering all columns to measure them.

**Acceptance example:** drag the middle header, widen the pane, split it until the automatic
columns hit their minima, then restore it. The left edge should stay put during the drag; the
chosen middle width should survive every step. Only automatic columns should regain width on
restore. Repeat with all columns manual and with columns initially offscreen. Reset (future F-5)
returns the relevant widths to automatic sizing; neither ordinary resize gesture is a reset.

**Required operator stop (not yet run):** as soon as the hybrid prototype is usable, pause
implementation. Launch **Default: Launch Extension (Vite)** with F5 and hand the operator a
Collection View with narrow, wide and nested values. Have them try the sequence above in the
Extension Development Host, including an explicit width wider than the trial auto cap. Record
their verdict **accept / adjust and retest / defer**, including the cap, before proceeding.
The operator will decide the sizing policy **at that F5 test**, not during planning. If the
test cannot run, leave the gate pending. Neither headless results nor an automated pass releases it.

### O2. How should embedded documents be displayed in a table cell? (items 3, 4)

| Option                                                            | Pros                                                                                                   | Cons                                                                                    |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| **A. Field-count summary `{ 7 fields }` (and `[ 12 elements ]`)** | Tiny payload; same wording as Tree; matches the existing array summary; step-in is the way to see more | Loses the at-a-glance preview of small objects such as `{ "x": 1 }`                     |
| **B. Bounded field/value preview**                                | Two small objects with different values remain distinguishable without opening either row              | Needs explicit limits and an omission marker; not a serialization format                |
| **C. Keep `JSON.stringify` but cap the length on the host**       | Smallest change                                                                                        | Still lossy BSON rendering; still uses CPU on large documents; inconsistent with arrays |

> **Approved:** **B for Table, A for Tree.** Use the first two own enumerable fields in display
> order, one level deep. Try a 120-character total text budget including omission markers
> (the exact character limit is not fixed). Show `{}` for an empty document and no ellipsis
> when everything fits. Stop inspecting after at most one extra field to detect omissions.
> Bound keys and scalar strings before escaping them, and use short type placeholders for nested
> documents, arrays or BSON values without a cheap display form. Do not enumerate all keys for
> an exact total or traverse omitted values. Compare two small addresses, a huge string and a
> deeply nested object: small values should remain distinguishable; neither of the latter two
> should require formatting the whole object. Full inspection and future typed copy still use
> the underlying value, not this preview.

### O3. What copies a value between now and F-3/F-4? (item 5)

| Option                                                                         | Pros                                                                     | Cons                                                                       |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| **A. Nothing new; JSON view and Document View are the copy route**             | No interim code to replace later                                         | A visible regression from SlickGrid-era text selection until F-3/F-4 ship  |
| **B. Ctrl/Cmd+C on the active cell via RDG `onCellCopy`, copying the display** | Keyboard-accessible copy without a new host operation                    | Copies a preview or count when that is the display text, not a typed value |
| **C. Ctrl+C on the active cell, value fetched raw from the host as EJSON**     | The first slice of the real F-4 copy design; correct for every BSON type | Needs a new tRPC procedure now, which is scope creep for a migration PR    |

> **Approved:** **B in #1142; C after the migration.** One cell's display text is useful now
> without waiting for typed copy. C must resolve the underlying host value for EJSON or other
> type-aware formats. No single-cell context menu or range copy is approved for this PR.

---

## Appendix A — future work mapping

How each item relates to the planned work in
[01-rdg-migration-plan.md, "After this feature"](./01-rdg-migration-plan.md#after-this-feature).

| Item | Planned work it touches                                             | Effect                                                                                                                                                  |
| ---- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1, 2 | **#776** resize without dragging; **F-5** remember and reset widths | Confirmed for follow-up: **Resize by Content** and **Resize…** set one explicit width. F-5 remembers user choices, not transient viewport measurements. |
| 3, 4 | **F-3** range copy; **F-4** context menu; **F-9** type badge        | Previews and counts are valid for display-text copy, never as the source for typed copy.                                                                |
| 5    | **F-3** range selection; **F-4** selection-aware context menu       | Settles the drag-versus-text-selection conflict in favor of cell selection (amend T11)                                                                  |
| 6    | Remaining accessibility iteration                                   | Starts a general setting; the roll-out to all surfaces becomes a follow-up issue                                                                        |
| 7    | Remaining accessibility iteration (S06/W09 announcements, G3b)      | Evaluate in the same NVDA/Narrator pass as the other announcements.                                                                                     |
