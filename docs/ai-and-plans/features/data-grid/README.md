---
feature: data-grid
kind: readme
status: active
created: 2026-10-14
code:
  - src/webviews/documentdb/collectionView/components/resultsTab/DataViewPanelTable.tsx
  - src/webviews/documentdb/collectionView/components/resultsTab/DataViewPanelTree.tsx
  - src/webviews/documentdb/collectionView/components/resultsTab/useStableColumnWidths.ts
  - src/utils/documentGrid/**
  - src/documentdb/ClusterSession.ts
  - src/webviews/documentdb/collectionView/CollectionView.tsx
---

# Collection View data grid

The Table and Tree result views now use React Data Grid. The migration is implemented on the
feature branch; G2 was released on 2026-11-27, with follow-up decisions recorded in the execution
plan. The approved WI-G3-1 through WI-G3-5 source changes are also implemented. G3a and G3b are
not released.
This feature folder records the current architecture and its rationale. It does not imply a
released extension version or completion of the remaining handover gates.

## Current shape

- `react-data-grid@7.0.0-beta.64` renders the Table and the application-owned document Tree.
  The independent [JSON folding controls](#json-folding) remain separate from the grids.
- `src/utils/documentGrid/` defines grid-neutral `TablePage`, `TreePage`, and `TreeNode` shapes, BSON display
  values, and the identity helpers used by host shaping. `ClusterSession` creates those shapes;
  React components do not depend on database documents directly.
- The Table supports nested-object step-in. The Tree flattens visible descendants from an
  arbitrary-depth document model rather than using RDG's `TreeDataGrid`.
- Tree root and nested object fields use the schema-analyzer's shared `compareFieldNames`
  comparator, with `_id` first. The Tree preserves returned document and array order; it does not
  sort sibling lists, change the ten-element expansion cap, or alter projection behavior.
- Mouse Back inside a nested Table result steps up one embedded-object level, like Level Up.
  It does not change result pages; root-level, other views and other mouse buttons are unchanged.
- Plain Backspace on a nested Table cell or header also steps up one level. From a cell, focus
  returns to the same document's object cell when available; from a header, it stays on the header row.
- Results Tree and Indexes share `ExpandCollapseButton`, a compact Fluent-tree-style rotating
  chevron. Tree keeps cell-owned keyboard focus; Indexes keeps a normally tabbable button.
- Each Tree depth adds Fluent's `spacingHorizontalXXL` (24 px), independent of the font; leaves
  retain the same 24 px chevron slot as branches.
- Tree Field content is vertically centered with the other columns and uses Fluent's 2 px
  label padding after the chevron slot. The whole expandable Field cell is a pointer target;
  Value/Type cells and leaves do not toggle expansion.
- After keyboard step-in, focus moves to the same row's first column after the matching Table
  page is applied. Pointer step-in is unchanged.
- Projected Table pages merge executed-projection header hints with the union of fields returned
  across rows. Selected headers remain even when every row lacks the field or the page is empty;
  hints never create values or hide returned fields. The shared completion schema is not cleared,
  seeded by hints or used as projected headers. See [decision 0010](./decisions.md#0010---additive-projection-header-hints).
- Long Table values ellipsize without hiding the BSON type indicator or adding per-cell Tab stops.
  The exact agreed abbreviations expose Int32, Long and other BSON types as compact badges.
  Table cells use a visual-only hover tooltip for the full type name; the already-hidden full type
  in the accessible name is retained, with no extra Tab stop or duplicate screen-reader text.
- Row selection and document-action eligibility are separate. Rows without a safe, unique
  identity remain browsable and selectable, but cannot become View/Edit/Delete targets.
  This includes IDs containing scoped BSON `Code` or `DBRef`. Document View also refuses
  lossy Extended JSON edits rather than replacing the original document; see
  [decision 0014](./decisions.md#0014---fail-closed-on-lossy-document-actions).
- Find uses one explicit execution path for the button and keyboard shortcut. A successful Table
  response commits the Root breadcrumb with its page; pagination, including a same-page retry,
  carries a pending Root reset for an acknowledged Find. If Find fails, the originating tab can
  [recover the prior Table page](./iterations/14-failed-find-page-review.md) when the host confirms
  the same copy page, raw documents and connection epoch. Otherwise value copy, document actions
  and nested navigation stay disabled. If Find succeeds but the initial Root page load fails,
  switching views and returning to Table retries Root without rerunning Find.
- Tree node keys use the zero-based page position plus typed field/array path segments, so their
  size does not depend on `_id`; Table identity and actions keep the existing `rowKey` contract.
- A replacement Tree page starts collapsed. When that removes the focused cell, the Tree restores
  focus in the same column at the root row, or the first row if the root is absent. It leaves
  focus on controls outside the grid alone.
- Object `_id` values with more than one own key and an integer-like key at any depth are
  conservatively ineligible for document actions. Their rows remain displayed and selectable.
- Table column sizing keeps neighbors stable during resizing, then reflows
  automatic columns on pane-width changes. Content-fit sizing is bounded before spare space
  is shared among automatic columns; manual widths are cached per query/path for the panel
  lifetime. The operator accepted the combined F5 checks and the 320 px content-fit cap;
  final allocated automatic widths may exceed that cap.
- Deep Table breadcrumb paths use a fixed overflow pattern: Root, an ellipsis menu for
  intermediate levels, and the current level stay visible. Repeated field names in the menu
  navigate to their exact depth, and no resize observer is used.
- Tables with at least 16 columns use stable starting widths so the native scroll thumb
  does not drift. The first six fit a sample once; later columns start at 180 px. Manual
  resizing and Size Column to Fit still override the starting widths.
- Table and Tree headers resize with Ctrl/Cmd+Left/Right Arrow only. Adding Shift, Alt,
  or both Ctrl and Cmd does not resize a column.
- Embedded Table objects preview their first two fields without expanding nested values;
  Table arrays retain `array[N]`. Tree containers show direct field/element counts.
- Native platform Copy copies the focused header, Tree Field, or Tree Type label, or a full Table
  or Tree value as a shell literal. The capture-phase listener decides ownership from
  `document.activeElement`, not the event target, and supplies labels synchronously. For a
  populated value on the current page, local Copy cancels without data, leaving the clipboard
  unchanged until the host write; remote Copy first supplies the placeholder
  `DocumentDB: value not copied yet. Copy the cell again if you see this.` and cancels. The existing
  host write is requested in the next task, after Copy dispatch, and replaces the placeholder on success.
  Table and Tree invalid-date values display `Invalid Date`. The shared copy formatter refuses
  direct values and parents containing an invalid date, while valid siblings and field/type
  labels remain unaffected. In remote native copy, the existing placeholder may arrive before
  the host refusal, but the invalid value is never written.
  Missing and stale values remain a no-op, with no placeholder or host call. Rendered pages no
  longer carry complete literals; the host formats values on request from its cache, without an
  ID or refetch. Context-menu Copy and **Copy As** remain unchanged and target the clicked cell.
  There is no separate full-value shortcut; see
  [decision 0012](./decisions.md#0012---native-value-copy-uses-a-host-clipboard-write).
- The hover opt-out setting or effective reduced motion suppresses hover-only row/item feedback
  in the owned grid, Indexes, dashboard, status-list and Local Quick Start setup-table surfaces,
  retaining keyboard feedback and Results selection. A polite Escape hint is frozen once per
  confirmed grid entry.

The exact VS Code support declaration is `^1.123.0` in the root `package.json` (minimum
`1.123.0`). A9's isolated VSIX install and activation on VS Code 1.123.0 passed, but did not
exercise a live Collection View. The exact stable-version Collection View interaction check and
screen-reader manual checks were not done. See the [execution plan](./iterations/02-rdg-execution-plan.md)
for A9 evidence and the remaining workbench checks.

## JSON folding

Collection JSON View and the standalone Document Editor share the same folding controls without
changing the underlying text. Both fold by JSON structure through a shared local scanner, including
unindented edits. The provider keeps at most 20,000 ranges, and gutter and toolbar actions use the
same bounded selection; a shared gutter line can be dual-targeted by the two collapse modes. See
[JSON folding in the design](./design.md#json-folding) and the worker follow-up
[#1180](https://github.com/microsoft/vscode-documentdb/issues/1180).

## Code map

| Area                                      | Source                                                                                                                                                                                                                                                                                                                                                              |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Grid-neutral model and host shapers       | [`types.ts`](../../../../src/utils/documentGrid/types.ts), [`toTablePage.ts`](../../../../src/utils/documentGrid/toTablePage.ts), [`toTreeNodes.ts`](../../../../src/utils/documentGrid/toTreeNodes.ts), [`documentIdentity.ts`](../../../../src/utils/documentGrid/documentIdentity.ts)                                                                            |
| Query-session shaping                     | [`ClusterSession.ts`](../../../../src/documentdb/ClusterSession.ts)                                                                                                                                                                                                                                                                                                 |
| Table, Tree, and tree expansion           | [`DataViewPanelTable.tsx`](../../../../src/webviews/documentdb/collectionView/components/resultsTab/DataViewPanelTable.tsx), [`DataViewPanelTree.tsx`](../../../../src/webviews/documentdb/collectionView/components/resultsTab/DataViewPanelTree.tsx), [`useTreeRows.ts`](../../../../src/webviews/documentdb/collectionView/components/resultsTab/useTreeRows.ts) |
| Navigation, action guards, and view focus | [`CollectionView.tsx`](../../../../src/webviews/documentdb/collectionView/CollectionView.tsx), [`collectionViewContext.ts`](../../../../src/webviews/documentdb/collectionView/collectionViewContext.ts)                                                                                                                                                            |

## Durable references

- [Design](./design.md): current architecture, interaction contracts, identity invariants,
  verification, and exclusions.
- [Decisions](./decisions.md): accepted rationale and constraints.
- [Grid scorecard](./grid-scorecard.md) and [migration parity contract](./migration-parity.md):
  evaluation evidence and the behavior inventory.
- [Execution plan](./iterations/02-rdg-execution-plan.md): gates, implementation record, and
  outstanding handover checks.
- [Review-fix plan](./iterations/05-review-fixes-plan.md): proposed implementation of the
  approved "do now" findings, excluding the explanation and numeric-fidelity follow-up issues.
- [UX review](./iterations/06-rdg-ux-review.md): hands-on UX findings (column widths, composite
  value display, cell text selection, hover setting, Escape announcement). [Decision 0006](./decisions.md#0006---ux-review-sizing-gate-previews-copy-and-hover)
  records the accepted directions and the required operator debug stop for sizing.
- [UX execution plan](./iterations/07-rdg-ux-execution-plan.md): the sizing F5 gate is released.
  Previews, display-text copy, hover suppression and the Escape entry hint are implemented;
  the plan distinguishes source/test evidence from remaining browser and workbench checks.
- [Post-migration accessibility backlog](./iterations/01-rdg-migration-plan.md#next-remaining-accessibility-issues):
  **Resize by Content** and **Resize…** (exact width in pixels) from a column header, without dragging.
- [Native Copy value source](./iterations/10-native-copy-value-source.md): rated comparison of a
  host clipboard write on Copy against webview formatting from raw BSON, with the verified
  Chromium clipboard behavior that corrects decision 0011's clipboard-clearing claim.
- [Native Copy development plan](./iterations/11-native-copy-host-write-plan.md): accepted work
  items for [decision 0012](./decisions.md#0012---native-value-copy-uses-a-host-clipboard-write),
  with the manual workbench gates.
- [User feedback review](./iterations/13-user-feedback-review.md): verified findings F1-F15,
  operator decisions and [what to fix now versus defer](./iterations/13-user-feedback-review.md#implementation-scope-and-proposed-follow-up).
  The implemented WI-4 shares field comparison with the Table while preserving document and array
  order. Decisions 0025-0028
  cover the shared fold limit and targets, the real-webview Escape test, and fixed-count
  breadcrumbs. These are intended changes, not implemented fixes.

WI-G3-1 through WI-G3-5 are now implemented; the plan records their earned source evidence.

## Verification status

The L2-dev Collection View scenarios are on-demand, not CI checks. The recipe is in
[`build/verification/README.md`](../../../../build/verification/README.md#l2-dev-source-scenarios).
Focused test/build evidence for all five G3 code items and affected source-scenario runs are
recorded in the [review-fix plan](./iterations/05-review-fixes-plan.md); R1 save/filter coverage is
mocked, not live:

- WI-G3-1: 76/76 focused tests, build, and failing-first identity/save contracts.
- WI-G3-2: 29/29 focused tests, 146/146 harness tests, build, and 21 affected source journeys
  with 228/228 assertions.
- WI-G3-3: 11 component tests, 78/78 harness tests, build, and 9 source journeys with 90/90
  assertions.
- WI-G3-4: 3 cell tests, 79/79 harness tests, build, and 15 source journeys with 261/261
  assertions across three themes. Browser-computed names matched `Int32 7` and `Decimal128 12.50`;
  this is not spoken screen-reader verification.
- WI-G3-5: 154/154 focused/harness tests, build, and 15 source journeys with 177/177 assertions.

This is source evidence, with mocked save-path coverage; no live collection was exercised.
Final verification on 2026-11-30 passed Case 1 (build and 112 focused tests) and the
full Case 2 list: localization generation/checking, formatting, lint, build, the exact
`npm run typecheck:tests`, full runtime tests and packaging. The runtime result was
**10,116 passed, 8 skipped, zero failed** across 430 files. A render-purity lint correction
preserved the accepted page-identity width scope, with 52 focused grid tests passing.
See iteration 07 for the correction, earlier source/browser evidence and remaining
unreported manual gates.

The final Case 2 VSIX SHA-256 is
`3b8701f7ec18a59362f5c60821643c7fac89b1bdfd16f380857833169e27859f`.
This is packaging evidence, not a new packaged/native G3b acceptance run.

Operator workbench feedback on 2026-11-30 accepted the hover checks and NVDA entry
hints. Narrator was not reported. Actual-host Ctrl+C initially retained the previous
clipboard contents because body-targeted Copy events bypassed RDG's grid-root handler.
The focused-cell document fallback in `e62dfff69` resolved this: the operator passed
all listed Table/Tree Copy, then-current header-exclusion and JSON Copy checks. The correction's
Case 1 build and 51 focused tests passed; temporary tracing was removed before commit.

The 2026-12-04 full-value correction formerly supplied host-formatted shell literals synchronously
to native Copy. Its Case 1 build and 114 affected source tests passed, as did 82 browser-scenario
contract tests (not browser journeys). Actual desktop clipboard verification was blocked:
development-host automation attempts lost focus or reported input interruptions, so they
established no clipboard-content result. That synchronous value path was superseded by
[decision 0012](./decisions.md#0012---native-value-copy-uses-a-host-clipboard-write); the
manual G1, G2, G3 and G5 gates for the host-write path remain pending.

R3's packaged checks are now earned from
`vscode-documentdb-1.1.1-alpha.0.vsix` at `3429b30f` (SHA-256
`b8599529968b826f965f8fc1dbbd0bbc7b977f62a64a90e8c2b6e5c8ee66faa1`): the fresh normal
Collection View run verified its result-row markers and grid display/layout, and the broken-CSS
negative control produced exactly four expected style errors with no unrelated, CSP or HTTP
errors. Six normal packaged views verified with empty error lists, and every recorded response
was HTTP 200; Collection's `$computeUnicodeHighlights` and Document's JSON `doValidation`
worker round trips also succeeded.

Case 1 and the full automated Case 2 checks passed on 2026-11-28 after approved test-only
environment-resilience corrections. The focused DNS/shell run passed 500/500; the full runtime
suite passed **10,063 tests, with zero failures and eight unchanged pre-existing skipped cases**.
Formatting, localization generation/checking, lint, build, the exact strict package-test
typecheck and packaging passed. The committed AI pre-review was confirmed. Each command's
result and the original failures are recorded in the
[review-fix plan](./iterations/05-review-fixes-plan.md). Actual
NVDA/Narrator announcements, native Windows contrast themes and the remaining manual G3b checks
remain unverified. Browser emulation is not a substitute for them, and neither G3a nor G3b has
been released.

The migration does not add spreadsheet-style cell-range selection, Tree row selection, or
cross-page/shard duplicate-ID mitigation.

With Table rows selected, plain Escape clears the selection while retaining focus on the current
cell or header; a second plain Escape returns focus to the view picker. With no Table selection,
or from Tree, plain Escape exits immediately; popups that handle Escape take precedence. After
clearing, Space on a focused data cell selects only that row if desired. No Ctrl+Space binding is
added. In Collection View JSON, plain Escape returns focus to **Select view type**; the standalone
Document Editor retains its toolbar destination. Tab behavior is unchanged in the implementation.
WI-13 is complete, and the operator real fallback retest passed on commit `a15ad8528`: the first
Escape closed Find or suggestion, or exited snippet mode; a later plain Escape exited with no widget
open, focusing the JSON selector or standalone toolbar.
