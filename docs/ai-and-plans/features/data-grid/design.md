---
feature: data-grid
kind: design
status: active
created: 2026-11-27
code:
  - src/utils/documentGrid/**
  - src/documentdb/ClusterSession.ts
  - src/webviews/documentdb/collectionView/CollectionView.tsx
  - src/webviews/documentdb/collectionView/collectionViewContext.ts
  - src/webviews/documentdb/collectionView/components/resultsTab/**
---

# Collection View Table and Tree

## Boundary and data flow

The Table and Tree use the exact-pinned `react-data-grid@7.0.0-beta.64` dependency. The root
`package.json` declares the VS Code engine as `^1.123.0` (minimum 1.123.0). `ClusterSession`
shapes fetched documents into the grid-neutral types in `src/utils/documentGrid/`; the React
components consume `TablePage` and `TreeNode` data rather than raw database documents.

`TablePage` contains the fields at the active nested path and rows in server order. A projected
page merges header hints from the executed projection with columns discovered in all returned
rows. Root `_id` stays first, followed by hinted columns in projection order and additional
returned fields in discovery order, deduplicated by column key. Positive selections, computed
outputs and the implicit `_id` of an inclusion projection supply hints; exclusions do not.
Dotted and nested selections supply hints at the active path without interpreting expression
arguments as output paths. Selected headers remain on empty pages, but hints never create rows,
cell values or document identities. Root and nested `_id` columns retain distinct keys.
An unprojected page keeps the root `_id` column and its collection-schema headers; projection
does not clear the shared completion schema, and hints never seed it.
See [decision 0010](./decisions.md#0010---additive-projection-header-hints).
Each cell has separate display text and BSON type
metadata. `toTreeNodes` creates hierarchical nodes from documents and orders root/nested object fields
with the shared schema-analyzer `compareFieldNames` comparator (`_id` first); `useTreeRows` does not
sort sibling lists and exposes only roots and descendants whose ancestors are expanded. Its node keys are
`JSON.stringify([index, ...segments])`, with a zero-based page index and typed string/number
path segments. The keys do not contain or depend on `_id`. The tree is application-owned rather
than RDG's `TreeDataGrid`, so it can represent arbitrary document nesting and the current array
expansion bound.

## JSON folding

Collection JSON results and the standalone Document Editor fold by JSON structure through one
shared local `jsonc-parser` scanner in `src/webviews/components/jsonFolding.ts`. It replaces only
Monaco's worker-backed folding provider in each webview, so folding no longer depends on host
indentation and has no format contract. Collection results are not wrapped in an array, copy
output is unchanged, and bulk folding acts on the current results page.

**Implemented follow-up:** [0025](./decisions.md#0025---bound-json-fold-ranges-in-the-provider)
limits the provider to 20,000 regions, shallowest first and then earliest at the cutoff. The gutter
and buttons use the exact same bounded selection. Under [0026](./decisions.md#0026---one-fold-range-can-serve-both-collapse-commands),
a single gutter range whose line opens both a root and a child can be targeted by either button.
Real-workbench responsiveness on large pages remains a manual check. [0027](./decisions.md#0027---test-escape-before-changing-widget-precedence)
activated option B after the real bubbling trial rejected unhandled Escape. The WI-13 implementation
uses editor-ID-aware keybinding commands to avoid shared-keybinding collisions. Collection View JSON
plain Escape returns to **Select view type**; standalone editor plain Escape retains its toolbar
destination. Tab behavior is unchanged in the implementation. The real fallback retest passed on
commit `a15ad8528`: the first Escape closed Find or suggestion, or exited snippet mode; a later
plain Escape with no widget open focused the JSON selector or standalone toolbar.

The scanner runs on the webview thread when Monaco recomputes folds. Hover, completion,
diagnostics, and formatting still use the worker.
[#1180](https://github.com/microsoft/vscode-documentdb/issues/1180) tracks worker startup and
whether folding can move back off the UI thread.

Both views report user folding as the `documentDB.webview.event.<view>.jsonFolding` event.
`action` is `collapseAll`, `collapseNestedFields` or `expandAll` with `ui: button`, or
`collapse` or `expand` with `ui: gutter` for margin arrow clicks. Button events add `outcome`
(`applied` or `failed`) and, for the collapse buttons, the `foldTargetCount` measurement; every
event measures `lineCount`. Automatic expansion when results change, keyboard shortcuts and
clicks on a folded `⋯` placeholder are not reported.

## Identity and action safety

Identity and action eligibility are distinct from whether a row can be browsed or selected:

- The projection must leave the root `_id` trustworthy. A partial `_id` projection or computed
  `_id` makes identity untrusted.
- A safe `_id` is serialized as canonical Extended JSON and must round-trip without changing
  representation. Unsupported or unsafe values are not action identities.
- Collection View reads still promote BSON numbers. For row actions and cached delete matching,
  promoted whole numbers with magnitude greater than 2^53 are encoded as Doubles, including
  inside composite IDs. At ±2^53 the promoted number is ambiguous and keeps its previous encoding.
  An ID containing `Code` with scope or `DBRef` has no row actions: BSON values inside these
  wrappers are not traversed by the identity serializer.
- An object `_id` is unsafe when it has more than one own key and any own key matches
  `/^(0|[1-9]\d*)$/`. The object check applies recursively at any depth, including objects inside
  arrays; array indexes are not treated as object keys, and integer-like strings above the
  JavaScript array-index range are still guarded.
- IDs are counted within the current fetched page. A unique safe ID yields `id:<canonical-id>`;
  otherwise the row gets a page-position key (`pos:<index>`) and no `documentId`.
- Table row identity remains separate from Tree node keys. Tree keys identify nodes only within
  the current page and never imply action eligibility.
- All rows remain visible and selectable. Document actions resolve selected keys against the
  current `TablePage` and fail closed if a page/key is stale or any row lacks `documentId`.
- A Document View save preserves an owned falsy `_id` (`0`, `false`, `""`, or `null`) by passing its
  serialized value. Only a missing `_id` uses the existing Add sentinel. The save response uses
  the exact `_id` from the unpromoted post-save read when available, rather than relying on the
  promoted write reply for Refresh.
- A Document View save may change `_id` (for example to create copies). When the editor `_id`
  differs from the view's own ID and another document already has it, the user must confirm
  the overwrite in a modal; declining writes nothing (decision 0015).
- For point reads and post-save reads, Document View decodes raw BSON with numeric promotion
  disabled and regex options preserved. If re-encoding changes the bytes, the read fails rather
  than offering a lossy replacement (for example a legacy Undefined field or a discarded DBRef
  field). The bytes are not retained as an edit baseline or a row-action ID.
  The editor refuses to render stored literal objects with an own `_bsontype` or a shape reserved for Extended JSON wrappers:
  reinterpreting one could drop fields on an unrelated edit. Before a replacement is issued,
  unsafe plain integers must be written with an explicit, quoted BSON type, and malformed or
  overflowing numeric wrappers are rejected. Plain numbers are checked against the original JSON
  token before rounding can hide a change. Date, timestamp, regex, binary and DBRef wrappers must
  have a supported representation without discarded fields. Top-level array-index field names are
  not writable because JS moves them before the server's `_id`. Safe plain integers outside Int32
  still become Long. Preserving unsupported BSON for editing and handling concurrent replacements are
  follow-up work in [#1186](https://github.com/microsoft/vscode-documentdb/issues/1186).

This deliberately does not introduce cross-page or cross-shard uniqueness handling. It also
does not promise that duplicate IDs will be rejected by the database.
The conservative object guard is a fail-closed transport rule: it does not compare reordered
objects or carry raw BSON bytes. Display and positional browsing/selection remain available.

## Table interactions

Plain click selects one row; Ctrl/Cmd-click toggles it; Shift-click extends the selection. Space
toggles the focused row and Shift+Space extends from the selection anchor. Enter on a focused
object cell, or double-clicking that cell, steps into that field. For a valid keyboard step-in,
the successful response matching the current query, request, and destination path restores focus
once, after the Table page is committed, to the same row's first column using its
`rowKey`, not its previous column or numeric index. It does not select the row.

The pending step-in focus restoration is permanently cancelled if focus leaves the initiating results
grid, the query or navigation supersedes the request, the load fails, the row disappears, or the
view unmounts. A stale intent cannot fire on a later load. Pointer step-in has no new focus
behavior. The handler rejects stale pages, the root `_id` column, and non-object
values before changing the nested path.

Level Up returns one level. The ancestor breadcrumb jumps to that level, and Root Level returns to
the document root. The localized help beside the navigation controls explains these actions.
Find from the button or keyboard shortcut uses explicit Find identity. A successful Table page
commits Root together with that page. Ordinary pagination keeps the current path, but can carry a
pending reset from an acknowledged Find, even when retrying the same page. A new Find, Refresh, or
connection loss does not carry that reset.
If Find itself fails, the prior nested path and page remain visible but stale; value copy,
document actions and nested navigation are disabled until Find runs again. Header, field and
type label copy remains available. If Find succeeds but the initial Root page load fails,
switching views and returning to Table retries the pending Root page without rerunning Find.
[The accepted overflow design](./decisions.md#0028---fixed-count-table-breadcrumbs) keeps Root
and the current level visible on deep paths and puts the intervening levels in a menu using a
fixed item count, not a resize observer. Short paths retain their visible segments; deep paths
use `Root › … › current`, with menu items ordered by depth. Repeated names navigate by exact
depth, and clipped labels preserve their full accessible names.
Mouse Back (button 3) inside the Table results area invokes the same Level Up action only when
the current field path is nested. Capture-phase handling keeps that gesture out of RDG's cell
mouse handlers; its matching release and auxiliary click are consumed even after reaching root.
Other mouse buttons, result paging, other views and input outside the results area are unchanged.

Plain Backspace from a focused cell or column header in a nested Table invokes Level Up once per
press. Key repeats, modified keys, editing, and keys already handled by a popup do not navigate.
On the matching parent page, a cell returns to the exited object on the same row, then falls back
to that row's `_id`, the first row's `_id`, or a header if there are no rows. A header stays in
the header row. Focus is not restored if the user moved it while the page was loading.

Long cell values ellipsize independently of the BSON type indicator; the full value text remains
in the DOM, with no additional per-cell Tab stop. For defined values, visually hidden text puts
the full BSON type before the value in the focused cell's accessible name, for example
`Int32 7`. Table cells show the exact agreed abbreviated badge and a visual-only Fluent Tooltip
with the full type name; the Tooltip is inaccessible to assistive technology, while the hidden
name remains the screen-reader source. Missing fields retain their blank presentation and
"This field is not set" Tooltip/label relationship.
The packaged-workbench path for inspecting a full value, especially when its row has no actionable
ID, remains to be verified.

Embedded objects use a bounded, shallow preview of the first two own enumerable fields.
Nested objects and arrays use placeholders rather than recursive formatting; a third field
adds an omission marker without reading its value. Table arrays retain `array[N]`.

Native platform Copy targets the focused Table or Tree cell. Column headers (even with no rows),
Tree Field cells, and Tree Type cells copy their visible labels. Table data and Tree Value cells
copy the full returned value as a shell literal by default, including collapsed containers and
the whole returned document at a Tree root. There is no separate full-value keyboard shortcut.
Missing and stale values leave the clipboard unchanged.

A single document-level Copy listener, registered in the capture phase, decides ownership from
focus, not from the event target. Chromium dispatches Copy at the element holding the last text
selection, which can be the body or a query-editor textarea that has since lost focus: grid
cells are `user-select: none`, so focusing one does not move the document selection. The listener
resolves the actual focused header or cell, stops propagation so a stale target such as Monaco
cannot copy its current line, and never copies while Monaco, JSON View, an input, or anything
outside the grid has focus. It uses model text rather than
DOM text with decorations. The ARIA index mapping assumes one header row and no summary rows.
The listener supplies labels synchronously. For a populated value on the current page, it cancels
native Copy without data locally, leaving the clipboard unchanged until the host write. In a remote
session, it first supplies the placeholder
`DocumentDB: value not copied yet. Copy the cell again if you see this.` and cancels. In the next
task, after Copy dispatch, Collection View posts the existing `copyGridCell` call; the host resolves
and formats the cached value and writes it to the clipboard, replacing the placeholder on success.
Missing or stale values take the existing no-op path: no placeholder or host call. Rendered pages
do not carry complete shell literals.
Invalid-date values display `Invalid Date` in Table and Tree cells. The shared copy formatter refuses
a direct value or parent containing an invalid date, while valid siblings and Field/Type labels
remain unchanged. In remote native copy, the existing placeholder may arrive before the host refusal,
but the invalid value is never written.
A layout effect installs the listener with the committed page; Collection View checks current
query, page ID, view and request before starting value Copy. See
[decision 0012](./decisions.md#0012---native-value-copy-uses-a-host-clipboard-write).

The native context menu targets the clicked cell independently of grid focus or row selection.
Shift+F10 and the Context Menu key use the native menu bridge. For body cells the grid explicitly
dispatches the event on the focused cell because desktop VS Code does not always dispatch it there.
On menu close, restore the former grid focus only if the workbench leaves focus on the body
and the target still belongs to the current grid.
Header resize actions remain alongside **Copy Column Name**. Field and type labels offer only
their label action. Populated values offer **Copy Cell Value** and **Copy As**: **Shell Literal**,
**Display Text**, and **Extended JSON (Canonical)**. Value copy shares a host formatter across
menu and keyboard, using display text only when explicitly requested. Canonical Extended JSON
preserves the driver-returned BSON type information, not types already promoted by the driver.

Menu metadata carries opaque addresses, not document contents. Table addresses use the rendered
page ID, original row index, and column index. Tree addresses use the rendered page ID and a node
index in the complete Tree, not its visible row index. The host resolves that node's typed path
segments against the cached documents, preserving literal dots in field names. Neither view
requires an `_id` or refetches values. Display-only native Copy and header exclusion are superseded;
copy remains a single target, not a row or range export.

In Table and Tree headers, Ctrl/Cmd+Left/Right Arrow resizes the focused column only
when no other modifiers are held. Shift, Alt, or holding both Ctrl and Cmd suppresses
RDG's resize handler without cancelling the native shortcut or starting a Table width hold.
Body-cell navigation and plain header arrows are unchanged.

### Table column sizing - G-F5 accepted

The Table controls RDG's width map and distinguishes automatic defaults from manual resizes.
Below 16 displayed columns, content-fit measurements use a 320 px cap; spare pane space is then shared
equally as extra width among automatic columns. Their final allocated width may exceed that
cap. Manual widths are never stretched. During a resize gesture, numeric neighbor widths
and matching minimum/maximum bounds hold the layout still, including at release. The hold
ends in a document bubble-phase listener for the event that ends the gesture in RDG (lost
pointer capture, key-up or focus loss, double-click), after RDG has reported the final width;
this relies on RDG not stopping their propagation (see #1151). A real pane
inline-size change clears automatic measurements and fill while preserving manual widths.
An intentional narrowing can leave a gap until the next pane-width change; an all-manual
layout may also leave unused space.

At 16 displayed columns or more (including `_id` when present), every starting width is
numeric before scrolling. The first six columns fit their headers and up to 20 rows of
display values, bounded from 50 px to 320 px. The rest start at 180 px. Revealing a column
or resizing the pane does not change those defaults; a replacement page can compute new
ones. Row and column virtualization remain enabled. Manual widths, including Size Column
to Fit, override the starting widths in both modes.

Collection View owns an in-memory cache of manual widths per executed query and visited path.
Returning to a path restores its manual widths, including after Tree/JSON view switches.
Paging and an identical-query rerun retain them; changing filter/project/sort/skip/limit or
closing the panel resets them. Automatic layouts and query text are not persisted.
Each Table page carries the executed query and path it was loaded for, so a page still on
screen after a new query runs neither restores nor saves widths.
The operator accepted the [iteration 07](./iterations/07-rdg-ux-execution-plan.md) combined
F5 checks and 320 px content-fit cap. These changes remain on the feature branch, not shipped.

## Tree behavior and grid focus

The application builds a flattened visible hierarchy with path-based node keys. Object and array
summaries show localized direct field/element counts; empty containers show `{}` and `[]`.
Arrays expand only up to the existing ten-element bound. The Tree uses RDG's `DataGrid` with `role="treegrid"`,
per-row `aria-level` and `aria-expanded`; it does not offer row selection. Enter on an expandable
Field cell toggles it without moving focus. The whole expandable Field cell, including its
chevron, text and empty space, is a single pointer target with a hand cursor. Value/Type cells
and leaf Field cells do not toggle expansion. Pointer expansion focuses the surviving Field cell.
The 24 px expander and matching leaf slot align field names. `ExpandCollapseButton` is shared with
the Indexes table; it renders the public Fluent 12 px chevron rather than depending on Fluent
Tree's internal, context-bound chevron component. It rotates downward when expanded and points
left when collapsed in RTL. Rotation takes 100 ms when motion is allowed; reduced-motion preference
or VS Code's reduce-motion class removes the transition. The Tree passes `tabIndex={-1}` and owns
its pointer/focus handling; Indexes keeps normal button keyboard behavior. The Tree fills the
results area and reserves a stable scrollbar gutter.

Each depth adds `spacingHorizontalXXL` (24 px) of indentation, matching Fluent Tree's per-level
spacing instead of measuring indentation in text spaces. Root rows have no depth indentation;
a node at depth five reserves 120 px before its expander or leaf slot. Logical inline sizing
keeps the same spacing in RTL and independent of font metrics.
Field cells use a centered flex layout so their text aligns vertically with Value and Type.
The label has `spacingHorizontalXXS` (2 px) inline padding, matching Fluent Tree's main-content
slot without changing indentation or the Indexes table's spacing.

A replacement Tree page starts collapsed. If that removes the focused descendant, focus returns
to its root row in the same column, or to the first row in that column if the root key is absent.
The restore runs only when focus is on the document body or inside the Tree grid.

RDG owns grid-cell navigation. Arrow keys move through visible cells; Tab and Shift+Tab traverse
cells and row boundaries. Focus capture synchronizes RDG's active position with the cell reached
by native Tab navigation. A popup gets Escape first. In Collection View JSON, plain Escape follows
the focused-editor callback and returns to **Select view type**; the standalone editor retains its
toolbar destination. Tab behavior is unchanged. In Table, when rows are selected, the first
plain Escape clears the selection and keeps focus on the current grid cell; a second returns focus
to the enabled view picker. With no Table selection, and in Tree, plain Escape exits immediately.
After clearing a Table selection, Space selects only the focused row if desired. Ctrl+Space is
not a row-selection binding. Styling removes the remembered active-cell outline when that cell is
not focused, so only the currently focused control shows a focus ring. Tree Space remains
scrolling, not selection or expansion.

## Hover preferences and entry guidance

Per [decision 0006](./decisions.md#0006---ux-review-sizing-gate-previews-copy-and-hover),
either `documentDB.accessibility.disableHighlightOnHover` (default `false`) or effective
reduced motion suppresses hover-only row backgrounds and selected-row hover foregrounds.
Focus and selection remain visible. The extension setting applies when an affected webview
reopens; VS Code's `body.vscode-reduce-motion` class takes effect live.

### Extension-owned hover inventory

Pointer presence itself comes from the browser's `:hover` or RDG's row rendering. No view
tracks the mouse in React state. The owning extension component controls the visual feedback,
so every surface below applies the same condition: hover is shown only when the setting is
off and VS Code has not added `body.vscode-reduce-motion`.

| Surface                                                             | Owning component / pointer tracking                                                                  | Off + normal                                   | On + normal                                                               | Off + reduced                                            | On + reduced                                             |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------- | -------------------------------------------------------- | -------------------------------------------------------- |
| Results Table and Tree                                              | RDG renders rows; `dataGridTheme.scss` owns background and selected-foreground variables             | Hover background and selected hover foreground | Base background; selected foreground remains the inactive selection color | Same as setting on                                       | Same as setting on                                       |
| Collection View Indexes rows                                        | Fluent `TableRow` in `IndexTable`; `indexesTab.scss` owns the row-cell `:hover`                      | Hover background                               | Alternating base background                                               | Alternating base background                              | Alternating base background                              |
| Cluster Dashboard namespace rows                                    | Fluent `TableRow` in `NamespaceTable`; `clusterDashboard.scss` owns the row `:hover`                 | Hover background                               | Base background                                                           | Base background                                          | Base background                                          |
| Connection Diagnostics check rows and Local Quick Start status rows | Package `StatusList`; Griffel owns the `listitem` `:hover`; each consumer supplies the setting state | Hover background                               | No pointer background; keyboard-focus background remains                  | No pointer background; keyboard-focus background remains | No pointer background; keyboard-focus background remains |
| Local Quick Start setup-setting and editor rows                     | Fluent `TableRow`; `localQuickStart.scss` owns the suppression of Fluent's row `:hover`              | Hover background and foreground                | Base background and foreground                                            | Base background and foreground                           | Base background and foreground                           |

The last two StatusList consumers do not have row selection. Index and namespace rows have
action controls, whose own hover, pressed and focus states are intentionally unchanged.
Links, tooltips, form controls, Fluent buttons/cards/menus/options, expanders and Monaco
widgets are not row/item tracking and are excluded. Dashboard row actions intentionally retain
their own hover and focus feedback. Native VS Code context menus, workbench-owned tree views,
quick picks, notifications and menus are also excluded because the extension does not own
their rendering.

Table and Tree mount a polite Escape hint once per confirmed grid entry. Its message is
chosen from the entry view/selection and stays frozen during cell moves or selection changes,
so delayed delivery is not cancelled. A known focus destination outside the grid rearms it;
null focus targets, including window/webview switching, do not. Re-entry gets a fresh keyed
Announcer. Existing selection-first Escape and popup precedence are unchanged.
The operator passed NVDA entry-hint delivery and the previous Table/Tree/header/JSON clipboard
contract after the document-Copy correction. Narrator remains unreported.

## Verification and limits

The Vite L2-dev scenario runner is used on demand, not in CI. Start `npm run watch:views`, open
`http://localhost:18080/scenarios/`, then use `/<view>/<scenario>/<theme>` (`dark`, `light`, or
`high-contrast`, with no query string). Fetch `/scenarios/run-all.js` and execute it outside the
page with a Playwright `page`; the runner drives typed steps, waits for `data-ready`, and reports
assertions, errors, and host calls. The complete recipe is in
[`build/verification/README.md`](../../../../build/verification/README.md#l2-dev-source-scenarios).

G2 follow-ups checked Tree sizing and scrolling, expander behavior and reduced motion, Table value
ellipsizing, and localized step-in/breadcrumb help in browser scenarios. Forced-colors browser
emulation was checked, including the Tree chevron against the grid cell. A9's isolated VSIX
install and activation on VS Code 1.123.0 passed; it did not exercise a live Collection View.
The exact stable-version Collection View interaction check and screen-reader manual checks were
not done. Windows contrast themes in a packaged workbench also remain unverified. See the
[execution plan](./iterations/02-rdg-execution-plan.md) for A9 evidence and remaining G2/G3b checks.

Out of scope are spreadsheet-style cell-range selection, Tree row selection, and cross-page/shard
duplicate-ID mitigation. See [decisions](./decisions.md) and the
[execution plan](./iterations/02-rdg-execution-plan.md) for accepted rationale and gate history.
