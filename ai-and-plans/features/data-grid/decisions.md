---
feature: data-grid
kind: decisions
status: active
created: 2026-11-26
---

# Data grid decisions

G1 was released by the operator on 2026-11-26. These entries record the accepted decisions;
implementation remains subject to the planned work items and later gates.

| #    | Decision                                          | Status                           | Changed from the proposal?                                | Date       | PR    |
| ---- | ------------------------------------------------- | -------------------------------- | --------------------------------------------------------- | ---------- | ----- |
| 0001 | React Data Grid, beta candidate and document tree | Accepted                         | Exact pin and VS Code support floor finalized             | 2026-11-26 | —     |
| 0002 | Migration workflow and menus                      | Accepted                         | Playwright checks are on demand, not in CI                | 2026-11-26 | —     |
| 0003 | Confirmed migration scope                         | Accepted                         | M/K retained; D rows use RDG defaults; G1 choices set     | 2026-11-26 | —     |
| 0004 | RDG migration review outcomes                     | R5 partly superseded by 0021     | R5 drops the tooltip instead of describing it             | 2026-11-27 | #1142 |
| 0005 | Object `_id` values with integer-like keys        | Accepted                         | The user-facing explanation moved to #1144                | 2026-11-27 | #1142 |
| 0006 | UX review: sizing gate, previews, copy and hover  | Accepted                         | Sizing accepted; native platform Copy clarified           | 2026-11-30 | #1142 |
| 0007 | Column-width hold release and width scope         | Accepted                         | Remount by scope rejected; frozen widths deferred         | 2026-12-01 | #1142 |
| 0008 | Position-based Tree node keys                     | Accepted                         | Replaces document-identity-based Tree keys                | 2026-12-01 | #1142 |
| 0009 | Header-menu column sizing without dragging        | Accepted                         | Fit uses RDG's double-click; Tree keeps auto sizing       | 2026-12-02 | #1147 |
| 0010 | Additive projection header hints                  | Accepted                         | Selected headers remain on empty projected pages          | 2026-12-03 | #1171 |
| 0011 | Synchronous native value Copy                     | Partly superseded by 0012        | Page carries shell literals; custom shortcut removed      | 2026-12-04 | —     |
| 0012 | Native value Copy uses a host clipboard write     | Accepted                         | Placeholder only in remote sessions                       | 2026-12-07 | —     |
| 0013 | Document View hybrid Extended JSON and exact IDs  | Accepted                         | Format choice deferred to #1182                           | 2026-12-08 | #1184 |
| 0014 | Fail closed on lossy document actions             | Accepted                         | Original BSON identity and editing deferred to #1186      | 2026-12-07 | #1184 |
| 0015 | Confirm before an edited `_id` replaces another   | Accepted                         | Check-then-write race window accepted                     | 2026-12-07 | #1184 |
| 0016 | JSON folding follows structure in both editors    | Accepted                         | Collection View also drops indentation folding            | 2026-12-07 | #1181 |
| 0017 | Schema analyzer field names are own properties    | Accepted                         | Fixed in our package; schema format unchanged             | 2026-12-08 | —     |
| 0018 | Tree View shows database order                    | Superseded by 0023               | Replaces WI-9 sibling sorting                             | 2026-12-08 | —     |
| 0019 | Collection View hybrid Extended JSON              | Accepted                         | Format choice deferred to #1182                           | 2026-12-08 | —     |
| 0020 | User feedback review outcomes                     | Amended for F7, F11, F13         | See 0026 (F11), 0027 (F7 test gate), 0028 (F13)           | 2026-12-08 | —     |
| 0021 | Type badges: short abbreviations, tooltip         | Accepted                         | Tooltip restored (0004 R5); amended to up to 3 characters | 2026-12-08 | —     |
| 0022 | JSON folding limit 20,000 with target guard       | Guard superseded by 0025         | 20,000 limit and shallow-first priority retained          | 2026-12-08 | —     |
| 0023 | Tree View orders fields like the Table            | Accepted                         | Replaces database order for fields (0018)                 | 2026-12-08 | —     |
| 0024 | Type badge set                                    | Accepted                         | `Abc` and spaced `{ }` / `[ ]` chosen by the operator     | 2026-12-08 | —     |
| 0025 | Bound JSON fold ranges in the provider            | Accepted                         | Toolbar uses the same ranges instead of predicting drops  | 2026-12-08 | —     |
| 0026 | One fold range can serve both collapse commands   | Accepted                         | Keep both targets instead of replacing the inner depth    | 2026-12-08 | —     |
| 0027 | Test Escape before changing widget precedence     | Accepted; fallback retest passed | Real 0020 option B fallback passed on `a15ad8528`         | 2026-12-08 | —     |
| 0028 | Fixed-count Table breadcrumbs                     | Accepted                         | No width measurement or new resize observer               | 2026-12-08 | —     |
| 0029 | Stable starting widths for wide tables            | Accepted                         | Cutoff lowered from 32 to 16; first six fit once          | 2026-12-08 | #1189 |

## 0001 - React Data Grid, beta candidate and document tree

**Status:** Accepted · **Date:** 2026-11-26

### Question

Which grid foundation and tree implementation should the migration use?

### Decision

Replace SlickGrid with upstream React Data Grid, without a fork, exact-pinned to
`react-data-grid@7.0.0-beta.64`. WI-4a installs the dependency; the pin is not yet installed.
Set the VS Code support floor to `^1.123.0`, committed in `a81d40fc`. The operator accepted the
shipped-release evidence and beta.64 standalone Chromium 148 smoke in lieu of an exact stable
1.123.0 workbench smoke; that workbench run was not done. No compatibility shim is required.

Build the arbitrary-depth document tree in the application rather than treating RDG's `TreeDataGrid`
as a drop-in. Keep a grid-neutral boundary.

Reopen the grid choice if SlickGrid's row selection and tree pass a future screen-reader check, if
RDG stalls or its API changes make exact pinning unworkable, or if the RDG tree or selection cannot
meet the accessibility gate after the planned retry.

### Evidence

- [Grid scorecard: priorities and conclusion](./grid-scorecard.md#our-priorities),
  [scorecard conclusion](./grid-scorecard.md#conclusion), and
  [sensitivity](./grid-scorecard.md#sensitivity).
- [RDG version recommendation and runtime caveats](./react-data-grid-capabilities.md#1-version-matters-more-than-the-beta-label-alone),
  [arbitrary document tree limitations](./react-data-grid-capabilities.md#3-available-library-features-that-are-not-cheap-database-features).
- [Tree parity contract](./migration-parity.md#3-tree-view-is-a-separate-release-gate).
- [Iteration 1 guiding rules](./iterations/01-rdg-migration-plan.md#guiding-rules) and
  [reversal trigger](./iterations/01-rdg-migration-plan.md#cross-cutting).
- [Iteration 2 G1](./iterations/02-rdg-execution-plan.md#g1-scope-pin-interfaces-gestures-operator-decision-gate)
  and [tree/selection escalation](./iterations/02-rdg-execution-plan.md#escalations).
- [Accepted VS Code 1.123.0 release evidence](./iterations/02-rdg-execution-plan.md#candidate-minimum-for-beta64)
  and [WI-4a support-floor change](./iterations/02-rdg-execution-plan.md#work-item-detail).

## 0002 - Migration workflow and menus

**Status:** Accepted · **Date:** 2026-11-26

### Question

How should the migration be organized, verified and integrate any grid menus?

### Decision

Use one feature branch, with no SlickGrid/RDG coexistence and automation-first verification.
Playwright contract checks run on demand only, not in CI. If a grid menu is later needed, use native
VS Code context menus with the
`webview/context` contribution, `data-vscode-context` on the target and host-executed commands, not
Fluent UI or grid-owned menus. The migration plan adds no menus; this rule applies if a menu is
introduced later.

### Evidence

- [Iteration 1 work organization](./iterations/01-rdg-migration-plan.md#how-the-work-is-organised)
  sets out the feature branch, no coexistence, automation-first verification and native-menu
  approach.
- [Iteration 2 WI-0a](./iterations/02-rdg-execution-plan.md#step-0) assigns drafting decisions to
  this entry and branch creation to the leader.
- [G1 decision](./iterations/02-rdg-execution-plan.md#g1-scope-pin-interfaces-gestures-operator-decision-gate)
  confirms on-demand Playwright checks.

## 0003 - Confirmed migration scope

**Status:** Accepted · **Date:** 2026-11-26

### Question

Which proposed migration scope rows are confirmed?

### Decision

Retain all M1–M7 and K1–K11 rows in the iteration 1 scope tables as requirements. Treat D1–D10 as
RDG defaults. The linked tables remain the definitions of those rows; this entry records their
accepted status.

Accept C1–C8 and the assigned per-item models as written in the G1 plan.

The exact pin is `react-data-grid@7.0.0-beta.64`, with VS Code minimum `^1.123.0`; Playwright
contract checks are on demand only, not in CI. The row gestures are provisional until G2: click
selects one row; Ctrl/Cmd+click or Space toggles; Shift+click or Shift+Space extends; Enter on an
object cell steps in. Shift+Arrow is future cell-range work (F-3), not part of this migration.

For O1–O5:

- **O1:** Keep the current nested root-`_id` presentation.
- **O2:** Keep tree siblings in Field-ascending order.
- **O3:** Withhold document actions when identity is not reliable.
- **O4:** All browsable rows remain selectable, even without a safe action target; selection does
  not imply action eligibility.
- **O5:** Cross-page/shard uniqueness mitigation is out of scope. Continue surfacing existing
  server errors, but do not promise duplicate documents will cause an error.

### Evidence

- [Iteration 1 proposed scope and operator scope check](./iterations/01-rdg-migration-plan.md#scope-what-the-migration-replicates).
- [Iteration 2 G1 decisions](./iterations/02-rdg-execution-plan.md#g1-scope-pin-interfaces-gestures-operator-decision-gate)
  and [WI-0b](./iterations/02-rdg-execution-plan.md#work-item-detail).
- [Accepted runtime and support-floor evidence](./iterations/02-rdg-execution-plan.md#candidate-minimum-for-beta64).
- [Accepted interface spec and O1–O5](./iterations/02-rdg-execution-plan.md#wi-1c-interface-spec).
- [No-loss contract](./migration-parity.md), which inventories current behavior but does not itself
  determine the migration scope.

## 0004 - RDG migration review outcomes

**Status:** Accepted; the R5 tooltip removal is superseded by [0021](#0021---type-badges-use-two-letter-abbreviations-with-a-hover-tooltip) · **Date:** 2026-11-27

### Question

Which findings from the iteration 3 review change #1142 before handover, and which
simplifications are applied?

### Decision

The operator's direction for this review was to avoid over-engineering and keep the code easy to
maintain. Items the operator did not address individually take the reviewer's recommendation.

- **R1:** Document View save keeps a falsy `_id` (`0`, `false`, `""`, `null`) by checking for an
  own `_id` property instead of truthiness. Add without an `_id` still generates one.
- **R2:** after keyboard step-in, focus moves to the root `_id` cell of the same row.
- **R3:** the packaged L2 check requires Collection View results.
- **R4:** no code change; the review thread is answered with the trigger analysis.
- **R5:** Table cells drop the BSON type tooltip. The type glyph is hidden from assistive
  technology, and the full type name is visually hidden text before the value, so a focused cell
  reads, for example, "Int32 7". Missing-field cells keep "This field is not set".
- **S1–S5:** collapse the overlapping stale-reply guards; use one selection-to-targets helper;
  step-in keeps only the current-page check, a defined field, the `_id` rule from O1 (with a
  comment) and the object-type check; remove `isRootId` from the wire type, cell props and tests;
  extract the inline Escape handler.
- **S6–S8:** keep the identity and column-key design, the `useTreeRows` reset and the
  verification infrastructure as they are.

### Evidence

- [Iteration 3 review: author decisions](./iterations/03-rdg-migration-review.md#author-decisions)
  and the [simplicity pass](./iterations/03-rdg-migration-review.md#simplicity-pass).
- `isRootId` was added in this migration and never read; the nested-`_id` handling is the older,
  separate O1 rule. See S3–S4 provenance in the same review.

## 0005 - Object `_id` values with integer-like keys

**Status:** Accepted · **Date:** 2026-11-27

### Question

Can document actions safely target an object `_id` whose keys change order when read, and should
a comparator make `_id` equality order-insensitive?

### Decision

Extend O3: withhold View, Edit and Delete for an object `_id` that, at any depth, has more than
one key where any key is integer-like (`/^(0|[1-9]\d*)$/`). JavaScript lists such keys first, so
the driver's plain-object read changes the stored order, and the server compares embedded
documents including field order. Rows stay browsable and selectable (O4). The check may also
withhold an `_id` whose stored order happens to match; that is accepted.

Rejected alternatives:

- An order-insensitive comparator: it would merge `_id`s that the server keeps distinct, and it
  cannot change the server filter, where the mismatch happens.
- Exact identity from raw BSON bytes with `Map` filters: correct, but too large for a rare shape.
- Won't fix: it leaves a possible wrong-document delete and a false "deleted" message.

Telling the user why actions are unavailable, with a link to a manual page, is follow-up
[#1144](https://github.com/microsoft/vscode-documentdb/issues/1144). The adjacent Document View
type change on save is tracked separately in
[#1145](https://github.com/microsoft/vscode-documentdb/issues/1145).

Reopen if js-bson gains order-preserving deserialization (upstream NODE-4508), or if users
report such `_id`s often enough to justify exact identity.

### Evidence

- [Object `_id` field order and document identity](./iterations/04-object-id-field-order.md),
  including the offline `bson` 7.2.0 experiment in its appendix. Server matching follows the
  MongoDB documentation and was not reproduced; DocumentDB was not verified.

## 0006 - UX review: sizing gate, previews, copy and hover

**Status:** Accepted; implemented on the feature branch, manual checks pending · **Date:** 2026-11-30

These O-numbers refer to the [iteration 6 UX review](./iterations/06-rdg-ux-review.md),
not the earlier migration gates.

- **O1 — approve the evaluation, not the width policy.** Prototype stable neighbors during
  header drag and reflow of automatic columns on pane resize. Stop for the operator to test
  it under F5 before proceeding. Decide the policy and automatic width cap at that hands-on
  test; if it cannot run yet, leave them undecided.
- **O2 — B in Table, A in Tree.** Preserve at-a-glance comparison by previewing the first two
  fields in Table. Use short type placeholders for nested objects and arrays; do not recurse
  or stringify them. In Tree, show direct field/element counts; contents can be expanded there
  within the existing expansion limit.
- **O3 — B now, C later.** Replace native substring selection with active-cell display-text
  copy (Ctrl/Cmd+C) in the migration. It can copy a preview as shown. Host-backed typed copy
  (e.g. EJSON) is future work and must not derive its output from that preview.
- **Item 6 — either preference suppresses hover.** Disable pointer tracking in Table and Tree
  when the extension opt-out is true **or** reduced motion is enabled. Preserve keyboard focus
  and selection feedback. The setting is `documentDB.accessibility.disableHighlightOnHover`, default
  `false`; the setting description must say reduced motion overrides it. The follow-up rollout
  reuses this rule for Collection View Indexes, Cluster Dashboard namespace rows, Connection
  Diagnostics check rows and Local Quick Start status and setup-setting rows. Workbench-rendered
  surfaces and control/link/tool-tip hover states stay outside its scope.
- **Item 7 — keep the Escape hint on entry.** Announce it once per entry to Table or Tree,
  not on each cell move. With Table rows selected, Escape clears selection before a second
  press exits. NVDA/Narrator checks verify delivery; they do not reopen the feature decision.

### F5 follow-up - selected prototypes, not final cap

The operator tested the sizing prototype in `cf26da52d`: drag stability, manual resizing
above the trial cap, pane resizing, paging and all-manual layouts passed. Offscreen behavior
was inconclusive. They reported that stepping out loses prior manual widths and that six or
seven columns leave unused pane space, then requested proposals before closing the gate.

The operator selected these follow-ups and explicitly approved recording the choices here:

- **Content cap, then fill:** bound content-fit sizing and distribute remaining pane space
  equally as extra width among automatic columns. Manual widths are not stretched. The final
  allocated automatic width may exceed the content-fit cap.
- **Panel-lifetime path cache:** keep manual widths in memory per executed query and visited
  path, restoring them on return. The cache survives Tree/JSON view switches within the same
  Collection View; a different query or panel close resets it. Do not cache stale automatic
  layouts or persist widths/query text across sessions.

These choices authorize the next prototypes, not release of G-F5. The cap field was left
blank; 320 px remains the existing trial value, not a finalized numeric decision. Repeat F5
for the changed sizing and path restoration before proceeding to the other UX work.
See [iteration 07](./iterations/07-rdg-ux-execution-plan.md) for interfaces and evidence.

### Final F5 acceptance

After correction `c3a1461d`, the operator explicitly selected
"Accept — the new F5 checks are complete" and "Keep 320 px".
G-F5 is released. The accepted policy caps content-fit measurements at 320 px, then
distributes spare pane space equally as extra width among automatic columns. Final
allocated widths may exceed 320 px; explicit manual widths are not capped or stretched.
The panel-lifetime manual path cache above is accepted with this policy.

The operator requested a fresh-session handoff instead of continuing implementation there.
At that handoff, O2, O3, hover suppression and the Escape entry hint remained authorized
but unimplemented. Their continuation evidence is recorded in iteration 07.

### Copy-command scope clarification

On continuation, the operator explicitly selected **A - Native platform Copy**.
Use RDG's native copy event for active-cell display text, including menu Copy
and platform copy shortcuts such as Ctrl+Insert, rather than restricting the
implementation to a remembered Ctrl/Cmd+C keydown. This clarifies O3's input
route; typed copy and range selection remain out of scope.

The display-only restriction was superseded on the unified Table/Tree Copy branch. See
[the current design](./design.md) for native label and value Copy. Range selection remains out of scope.

## 0007 - Column-width hold release and width scope

**Status:** Accepted · **Date:** 2026-12-01

### Question

An over-engineering review of #1142 found that `useStableColumnWidths` released the resize
hold with `setTimeout(0)` after `pointerup`, and checked the width scope in three places:
a page-identity snapshot in the Table, a reset effect, and `sameScope` guards in callbacks.
Can both be simpler without changing the accepted G-F5 behavior?

### Decision

- **Gesture-specific release.** A hold records the gesture that started it. A document
  bubble-phase listener releases it on the event that ends that gesture in RDG: lost pointer
  capture for a drag, `keyup` or `focusout` for keyboard resizing, and `dblclick` for
  autosize. React's delegated handlers run first, so RDG has reported the final width.
  `setTimeout(0)` was replaced because it depended on timing, not on RDG's event order.
- **Scope set when the page is accepted.** Collection View attaches the executed query and
  path to each Table page when it accepts the page. The hook resets its state during render
  when that scope changes. The page-identity snapshot, reset effect and `sameScope` guards
  were removed: the scope logic had been in three places.

Rejected alternative:

- Remounting the grid with `key` set to the scope: simpler state, but it loses the scroll
  position and the focused cell.

Deferred: freezing measured automatic widths as numbers.

The release depends on RDG not stopping the propagation of those events, and on RDG calling
`onColumnWidthsChange` before them. Recheck both on any RDG upgrade; see
[#1151](https://github.com/microsoft/vscode-documentdb/issues/1151). If lost pointer capture
never fires, the hold stays until the next gesture or column change.

### Evidence

- Ordering tests in `useStableColumnWidths.test.tsx` fail when the release listener is
  registered in the capture phase instead.
- `CollectionView.test.tsx` checks that each Table page keeps the query and path it was
  loaded for, through step-in, view switches and a new query.

## 0008 - Position-based Tree node keys

**Status:** Accepted · **Date:** 2026-12-01

The Tree key contract is `JSON.stringify([index, ...segments])`, where `index` is the document's
zero-based position in the current page and path segments retain their field-string or array-index
number types. Table row identity and document-action eligibility are unchanged and continue to
use `documentId`/`rowKey`. This changes only Tree node identity; root labels and display values,
field/path order, preorder, and the array expansion bound remain unchanged.

This approval is recorded as WI-R1/C4 option A in the
[Copilot PR review triage table](./iterations/08-copilot-pr-review-triage.md#operator-decisions-2026-12-01).

## 0009 - Header-menu column sizing without dragging

**Status:** Accepted · **Date:** 2026-12-02

### Question

[#776](https://github.com/microsoft/vscode-documentdb/issues/776) needs column resizing in
Table and Tree with a single pointer, without dragging or a physical keyboard. How should
**Size Column to Fit** measure the content, and how much of Table's width policy should Tree
share?

### Decision

- **Native header menu.** **Set Column Width…** and **Size Column to Fit** are host commands
  under `webview/context`. Each header gets its scoped `data-vscode-context` in a capture-phase
  `contextmenu` listener, because RDG virtualizes headers. Collection View's context-menu
  suppression exempts stamped headers, since VS Code ignores a prevented `contextmenu` event.
- **Set Column Width…** uses a VS Code input box prefilled with the rendered width. It accepts
  the column minimum up to 2000 px and stores `{ type: 'resized', width }` for that column only.
- **Size Column to Fit uses RDG's own fit.** It sends a synthetic `dblclick` to the header's
  `.rdg-resize-handle`, so RDG fits the column to `max-content` and reports a `resized` width.
  It fits **rendered rows only**. The operator chose this for minimal code and accepted the
  dependence on scroll position.
- **Tree keeps RDG's automatic sizing.** Tree has three columns and holds only explicit
  overrides in a plain `columnWidths` map. It does not use Table's 320 px cap, fill or holds.
- **Focus.** After a command, and when the webview regains focus after the menu closed with
  `body` active, focus returns to the invoking header. A later click on a data cell may need
  a second click; the operator accepted this.

Rejected alternatives:

- **Measuring every loaded row ourselves** with canvas text metrics. It included offscreen
  rows, but added measurement code that had to mirror cell fonts, padding and type glyphs.
- **Deleting the width override to refit,** as Cosmos DB's Query Editor does. That is reset to
  automatic, which belongs to [#1161](https://github.com/microsoft/vscode-documentdb/issues/1161),
  and the result is not fixed when the pane resizes.
- **A Fluent menu and dialog in the webview.** Decision 0002 requires native menus.
- **Sharing `useStableColumnWidths` with Tree.** It imposed Table's automatic-width policy.

Recheck the synthetic double-click and the header DOM on any RDG upgrade; see
[#1151](https://github.com/microsoft/vscode-documentdb/issues/1151#issuecomment-7349846705).

### Evidence

- `DataViewPanelTable.test.tsx` and `DataViewPanelTree.test.tsx` cover exact width, Cancel,
  one handle `dblclick` per fit, stable neighbors, pane-resize stability, menu context on a
  header rendered after mount, and focus return after focus moved elsewhere.
- An operator F5 pass on 2026-12-02 confirmed both commands, pointer and keyboard menus,
  scrolled-in headers, Tree sizing and focus after Escape.

## 0010 - Additive projection header hints

**Status:** Accepted · **Date:** 2026-12-03 · **PR:** #1171

### Decision

Merge header hints from the executed projection with columns discovered from the current page.
Hints retain selected columns even when every returned document lacks the field or the result
is empty. They never hide fields returned by the data or manufacture rows, cell values,
document identities or shared completion-schema knowledge.

Root `_id` remains first when returned or hinted. Other hinted columns follow projection order,
then additional returned columns follow discovery order. Positive selections and computed
outputs contribute hints at the active nested path; exclusions do not. Inclusion projections
retain their implicit root `_id` unless explicitly excluded.

### Rationale and alternatives

The operator approved additive hints because "it's just a hint and fields in data will still
show up." This replaces the draft's result-only discovery and its no-columns-on-empty-result
behavior, while retaining real data as the source of cell values.

A dummy document was considered and rejected in favor of explicit column metadata: hints do
not need synthetic result rows and cannot contaminate row identity, copy addresses or schema
inference.

## 0011 - Synchronous native value Copy

**Status:** Partly superseded by [0012](#0012---native-value-copy-uses-a-host-clipboard-write) · **Date:** 2026-12-04

### Decision and rationale

The operator requires native platform Copy to copy complete shell literals from focused Table
data and Tree Value cells, including collapsed containers and a complete returned Tree root.
Headers and Tree Field/Type cells copy exact visible labels. Remove the custom full-value
shortcut: it no longer distinguishes a different action.

The host includes complete shell literals alongside populated rendered-page values. The shared
document-level native Copy listener supplies `text/plain` synchronously before cancelling the
event. This also handles desktop body-targeted Copy and immediate focus-then-copy without a
focus-time request. Ownership follows focus rather than the event target, because Chromium
targets the element holding the last text selection. Grid cells are `user-select: none`, so
after the query editor had focus, Copy on a focused cell targets Monaco's textarea, and Monaco
would copy its current line. Context-menu addresses, host clipboard writes and Copy As formats remain
unchanged. Current-page guards reject stale value text.

The operator approved recording the payload trade-off: full literals increase rendered-page
size, especially for Tree ancestors, but allow native Copy to own one synchronous clipboard
transaction. The former asynchronous host write left the native clipboard transaction active;
it did not supply the value to that transaction. A keydown-only route would miss native Copy
and platform alternatives; cancelling without supplying data can clear the clipboard. Neither
is an acceptable substitute.

## 0012 - Native value Copy uses a host clipboard write

**Status:** Accepted · **Date:** 2026-12-07 · **Raised by:** operator review of #1179's payload cost

### Question

How should native Copy supply a focused Table or Tree value without precomputing every value's
shell literal into each rendered page?

### Decision

The operator selected variant 1b of the
[native Copy value source report](./iterations/10-native-copy-value-source.md): "I will adopt
1b, and I agree with the vscode.env.remoteName check suggestion and the updated wording that
suggests to copy again."

- Rendered pages no longer carry `copyText`. For a focused value cell on the current page, the
  capture-phase Copy listener cancels native Copy and, in the next task, asks the host to format
  the value and write it with `vscode.env.clipboard.writeText` (the existing `copyGridCell`
  path, which context-menu Copy already uses).
- In remote sessions (`vscode.env.remoteName` is set), the listener first supplies this
  placeholder with `setData`: "DocumentDB: value not copied yet. Copy the cell again if you see
  this." Locally, it cancels without supplying data.
- Unchanged from 0011: focus-based ownership in the capture phase, synchronous labels for headers
  and Tree Field/Type cells, no separate full-value shortcut, context-menu Copy and Copy As.

### Rationale

The operator questioned the cost of #1179's precompute: "changes in this file on that PR worry
me. explain the memory and computational cost here". The report measured Tree payload growing
with document size × depth (for 50 documents nested 200 levels deep, 147 → 220 MB and
265 ms → 5.7 s), with literals re-sent on every view switch and Table step-in.

This also corrects 0011. Cancelling native Copy without supplying data leaves the clipboard
unchanged in Chromium: a headless experiment showed it for both the keyboard and the
`execCommand('copy')` paths, and Chromium's `ScopedClipboardWriter` writes nothing when it holds
no data. 0011's statement that it "can clear the clipboard" was the reason an asynchronous design
was rejected; no evidence for it was recorded. Confirmation in desktop VS Code remains a manual
gate.

### Alternatives compared in the report

- Webview formatting from raw driver BSON (scored 74/100): synchronous, but adds `bson` to the
  webview bundle, a raw-BSON path through several layers, about one extra page of payload, and
  UI-thread decoding for large copies. It remains the fallback if an explicit placeholder proves
  unacceptable. Any Extended JSON wire format is disqualified because it changes values, for
  example by silently rounding large `NumberLong` values.
- #1179's precomputed literals (72/100): cost grows with document size × depth.
- A placeholder in every session: adds a clipboard-history entry per copy where the window is
  expected to be milliseconds.
- "Fetching data…" as the placeholder: misleading once it persists after a failure.

### Consequences

- An early paste gets the previous clipboard content locally, for one host round trip, and the
  placeholder in remote sessions.
- If the host fails or the page changes first, the clipboard is unchanged locally; in remote
  sessions the placeholder remains, and its wording covers that state.
- The host call must be posted after the Copy event, never inside the listener, so the
  placeholder cannot be committed after the value.
- Implementation and manual gates are tracked in the
  [development plan](./iterations/11-native-copy-host-write-plan.md).

## 0013 - Document View hybrid Extended JSON and exact IDs

**Status:** Accepted · **Date:** 2026-12-08 · **Raised by:** #1145, contributed in #1148

### Question

How should the Document View render and parse a document so that a save does not change numeric
BSON types (`Long(5)` and `Double(1)` became `Int32`) or round a `Long` above 2^53?

### Decision

The operator accepted the hybrid approach from #1148 ("1 is acceptable, but needs to be fixed")
and finalized it in #1184:

- Read documents with `promoteValues: false` and render relaxed Extended JSON, except that
  `Long` values and whole-number `Double` values (including `-0`) keep their canonical wrappers,
  `{"$numberLong": "…"}` and `{"$numberDouble": "1.0"}`. `Int32` and fractional `Double` values
  stay plain numbers. Numbers inside `DBRef` and `Code` scopes follow the same rule, and an own
  `__proto__` field is kept as data.
- Parse the editor text, and every stringified `_id`, as canonical Extended JSON
  (`relaxed: false`). The grid and the Document View both send canonical `_id` strings, so
  `Long` and whole-number `Double` `_id`s now round-trip exactly and grid rows with such `_id`s
  get row actions.

### Rationale and alternatives

- **Canonical Extended JSON everywhere:** lossless but wraps every number, which makes ordinary
  documents hard to read and edit.
- **Shell syntax** (`Long("…")`, `Double(1.0)`, `Int32(7)`): familiar and short, but not JSON. It
  needs its own formatter, a parser that never runs code, and editor support. The operator moved
  it to #1182 as one of several selectable rendering formats rather than part of this fix.
- **Keep the original BSON and apply only edited fields:** precise, but needs a diff and merge
  layer between the editor text and the stored document.
- **No change:** silently changes stored types and loses precision.

### Consequences

- A plain integer typed outside the Int32 range, such as `3000000000`, is saved as `Long`
  (previously `Double`). A `Double` must be written as `{"$numberDouble": "…"}`.
- `parseDocumentId` returns BSON wrappers (`Int32`, `Long`, `Double`) for numeric `_id`s instead
  of JavaScript numbers; the driver matches them as before.
- 2026-12-07: A promoted whole-number `Double` with magnitude greater than 2^53 can
  canonical-encode as an inexact `Long`. `stringifyDocumentId` restores `Double` wrappers,
  including inside composite IDs, for row actions and local delete reconciliation.
  Long promotion includes ±2^53, where `Long` and `Double` are ambiguous; canonical
  `$numberLong` encoding at that boundary is unchanged.

## 0014 - Fail closed on lossy document actions

**Status:** Accepted · **Date:** 2026-12-07 · **Raised by:** Data-loss review of #1184

The operator chose to keep hybrid Extended JSON and refuse unsafe operations in this PR.
A self-consistent Extended JSON string is not proof of the original `_id`: a promoted Double
inside a `Code` scope can already represent a different number by the time the string is parsed.
Likewise, replacing an entire document can discard untouched fields if a literal embedded
object is mistaken for a BSON wrapper. Canonical display alone fixes neither problem.

Keep unsafe rows browsable without actions; preserve regex flags; refuse ambiguous stored
objects and unsafe numeric edits before replacement. The trade-off is that some valid data
cannot be edited in Document View. The operator chose to track the alternatives together in
[#1186](https://github.com/microsoft/vscode-documentdb/issues/1186): carry the exact action
identity separately and retain original BSON so only explicit edits change. Coordinate that
work with [#1182](https://github.com/microsoft/vscode-documentdb/issues/1182) rather than
redesigning the editor or changing its default format in this fix.

## 0015 - Confirm before an edited `_id` replaces another document

**Status:** Accepted · **Date:** 2026-12-07 · **Raised by:** Data-loss review of #1184

### Question

A Document View save replaces (upserts) the document with the `_id` in the editor. If the
user edits the `_id` to one that another document already has, that document is silently
overwritten, and the originally opened document stays unchanged. The same happens when a
new document is given an existing `_id`. Should `_id` edits be blocked?

### Decision

No. Editing `_id` stays allowed: the operator uses it to create several documents with the
same content. Instead, when the editor `_id` differs from the view's own ID (the opened or
preallocated ID that the webview already sends), the save first asks the server whether
**another** document has the target `_id`: `{ _id: { $eq: target, $ne: original } }`. If one
exists, a modal asks whether to overwrite it. Declining keeps the edits in the editor and
writes nothing. Without a conflict, the check and the write run in one bound operation, so
an unchanged `_id` costs no extra query.

The server compares the IDs, so an `_id` opened from the promoted grid (`Long(5)` sent as
`{"$numberInt":"5"}`) is not reported as a different document.

### Rejected alternatives

- **Block `_id` edits:** breaks the copy workflow.
- **Insert-only for a changed `_id`:** refuses the save instead of letting the user choose.

### Consequences

- A document inserted with the target `_id` between the check and the write can still be
  replaced. The operator accepted this narrow window to avoid extra scaffolding; concurrent
  replacement in general remains with [#1186](https://github.com/microsoft/vscode-documentdb/issues/1186).
- Telemetry on the save event records `idChanged`, and `overwriteConfirmed` when the modal
  was shown; a declined overwrite is reported as `Canceled`.

## 0016 - JSON folding follows structure in both editors

**Status:** Accepted · **Date:** 2026-12-07 · **PR:** #1181 · **Raised by:** operator review of #1181

### Question

How should Collection JSON View and the Document Editor find folding ranges and bulk-fold targets
without waiting on Monaco's JSON worker?

### Decision

Both editors fold by JSON structure through one local `jsonc-parser` scanner in
`src/webviews/components/jsonFolding.ts`. In each webview it replaces only Monaco's worker-backed
folding provider for `json`. The same ranges drive the margin arrows and the Collapse all and
Collapse nested fields buttons. Host formatting is no longer part of the contract, so the
four-space format contract test in `ClusterSession.test.ts` is removed. Hover, completion,
diagnostics and formatting stay on the worker.

### Rationale

The operator chose the shared scanner after reviewing the first version of #1181: "this would help
with stability in the collection view and allow me to get rid of that tdd test. this will remove
the risky moving parts". That version used indentation folding and a line-text heuristic in
Collection View, which tied a webview detail to the layout of `ClusterSession.getCurrentPageAsJson`
and needed a `TDD:` contract test. The Document Editor had a second, structural path through
`vscode-json-languageservice`. One scanner gives both editors one algorithm, and the gutter and the
toolbar read the same ranges.

Monaco waits for every folding provider, so the worker's provider is disabled rather than
supplemented. Otherwise a worker that fails to start still leaves folding pending.

### Alternatives

- Indentation folding with the line-text heuristic in Collection View: depends on host layout and
  needs the format contract.
- `vscode-json-languageservice` for structural folding: about 136 KB minified in the webview for one
  function that the JSON worker already ships, against about 7 KB for the `jsonc-parser` scanner.

### Consequences

- The scan runs on the webview thread whenever Monaco recomputes folds, for each results page and
  on edits. [#1180](https://github.com/microsoft/vscode-documentdb/issues/1180) tracks worker
  startup and whether folding can move back off the UI thread.
- The provider stays registered for the life of the webview's Monaco instance, so any other `json`
  editor in the same webview folds the same way.

## 0017 - Schema analyzer treats document field names as own properties

**Status:** Accepted · **Date:** 2026-12-08 · **Raised by:** user feedback review
([F1](./iterations/13-user-feedback-review.md#f1---__proto__-and-reserved-field-names-in-the-schema-analyzer))

### Question

How should the schema analyzer store statistics for document fields whose names collide with
JavaScript object internals, such as `__proto__`, `constructor`, `toString` and `valueOf`?

### Decision

The operator chose to fix this inside `documentdb-js-schema-analyzer`, without changing the schema
format. Field names are document data and are only ever treated as own properties:

- Look up a field's schema entry only when `Object.hasOwn(properties, name)` is true, including
  in `getSchemaAtPath`.
- Create new entries with `Object.defineProperty` (enumerable, configurable, writable), so a
  `__proto__` key becomes an ordinary own property instead of changing a prototype.
- One helper serves the root and nested traversal loops.

### Rationale and alternatives

The root loop's inherited lookup let a `__proto__` field write `x-occurrence` onto
`Object.prototype` in the shared extension host, which broke Zod's lazy schema setup and with it
every cell copy until reload. Reserved names like `constructor` failed the whole query. The
operator chose the own-property approach and asked for it to be adapted in our package. Alternatives
from the review:

- **Null-prototype `properties` maps:** `clone()` uses `structuredClone`, which restores the normal
  prototype, and every place that creates `{}` would need to change.
- **`Map` for `properties`:** changes the exported `JSONSchema` type and its serialization for
  every consumer.
- **Prefixing keys:** breaks every consumer.

### Consequences

- The schema shape, `SchemaStore` and all consumers are unchanged; there is no memory cost, and
  `defineProperty` runs once per distinct field, not per document.
- Any future code that creates schema keys from document data must use the helper.
- The same defect ships in v1.1.0, so the fix is a backport candidate.

## 0018 - Tree View shows database order

**Status:** Superseded by [0023](#0023---tree-view-orders-fields-like-the-table) · **Date:** 2026-12-08 · **Raised by:** user feedback review
([F8](./iterations/13-user-feedback-review.md#f8---tree-view-ignores-the-query-sort))

### Question

In which order should the Collection View Tree show documents, fields and array elements?

### Decision

The operator asked whether the Tree could show the data "as it comes from the database", and chose
that. The Tree keeps page order for documents (so the query sort applies), stored field order for
object fields, and index order for array elements. `useTreeRows` no longer sorts siblings.

### Rationale and alternatives

WI-9 sorted every sibling list by its label. Because a document's label is its `_id` as text, the
Tree ignored the query sort (with `{age: -1}`: 10, 11 … 5, 50 … 9) and reordered arrays
(`arr[10]` before `arr[2]`). v1.1.0 did not sort. Alternatives from the review:

- **Sort only object fields by name:** matches the Table's alphabetical columns, but differs from
  the JSON view, the Document Editor and the stored document.
- **Numeric-aware sort (`localeCompare` with `numeric: true`):** hides the symptom for numeric ids
  and arrays but still ignores the query sort.

### Consequences

- Tree field order differs from Table column order, which stays alphabetical with `_id` first.
- "Database order" is the order js-bson produces: JavaScript objects list integer-like keys first
  in ascending order. The JSON view and Document Editor share this limit (see 0005).
- `design.md` ("sorts siblings by field name") is updated with the fix.

## 0019 - Collection View uses hybrid Extended JSON and unpromoted values

**Status:** Accepted · **Date:** 2026-12-08 · **Raised by:** user feedback review
([F5 + F10](./iterations/13-user-feedback-review.md#f5--f10---bson-types-in-the-collection-view))

### Question

How should the Collection View show numeric and special BSON types, given that the JSON view printed
Long as `{high,low,unsigned}`, MinKey/MaxKey as `{}`, Infinity and invalid dates as `null`, and the
Table and Tree badged Int32 and small Long values as Double?

### Decision

The operator chose the Document View's hybrid approach (0013) "for now", with letting users choose
the format left to [#1182](https://github.com/microsoft/vscode-documentdb/issues/1182):

- Collection View reads use `promoteValues: false`, so cells, badges, copy and the schema store see
  the stored types.
- The JSON view renders each document with the same hybrid Extended JSON serializer as the Document
  Editor.
- Shell-syntax copy follows the same rule: plain numbers for Int32 and fractional Double, explicit
  `Double(…)` for whole-number Double and `NumberLong("…")` for Long.
- #1182 is extended to cover the Collection View JSON view and copy formats.

### Rationale and alternatives

The two surfaces should show the same text for the same document, and 0013 already chose the
format and its trade-offs. Alternatives from the review:

- **Fix only the lossy cases in a plain-JSON view:** keeps today's look but adds a third format.
- **Canonical Extended JSON or shell syntax:** already weighed in 0013 and deferred to #1182.

### Consequences

- The largest of the feedback fixes: Table, Tree, JSON view, copy and the schema store all receive
  `Int32`/`Double`/`Long` wrappers, and their numeric handling must be re-tested.
- Schema store entries built before the change keep their `Double` classification until reload.
- Out-of-range BSON dates are already lost when js-bson decodes them; they are handled separately
  (F14 in the review).

## 0020 - User feedback review outcomes

**Status:** Accepted · **Date:** 2026-12-08 · **Raised by:**
[user feedback review](./iterations/13-user-feedback-review.md)

### Question

Which fix should each remaining finding of the user feedback review get? The review lists the
options and their trade-offs; this entry records the operator's choice for each.

### Decision

- **F2 + F3 (option A):** Find Query and Cmd/Ctrl+Enter share one execute path. Both return to
  the root level, and only after the query succeeds. A failed query keeps the current path, the
  previous page and the error.
- **F4 (option A):** stepping into a field and autocomplete (`getKnownFields`) select the schema
  entry whose `x-bsonType` is `object`, not the first entry whose JSON type is `object`, so a DBRef
  seen earlier no longer hides an object's fields.
- **F7 (option B):** the shared Monaco wrapper's Escape command yields to every Monaco widget that
  closes on Escape (`findWidgetVisible`, `renameInputVisible`, `parameterHintsVisible`,
  `editorHoverVisible` and similar keys), not only to suggestions and snippets.
- **F9 (option A):** the keyboard menu bridge also handles a focused column header and dispatches
  the `contextmenu` event there, so Shift+F10 and the Context Menu key open the header menu on
  every OS.
- **F11 (option A):** the folding scanner records the smallest depth seen for each start line, so
  Collapse all folds the region on a shared first line instead of doing nothing.
- **F12 (option A):** Tree expansion ignores clicks with `event.detail > 1`, so a double-click
  toggles once.
- **F13 (option A):** the Table breadcrumb uses Fluent's `partitionBreadcrumbItems` and moves the
  middle segments into an overflow menu, keeping Root and the current level visible.
- **F14 (option A):** a date that js-bson could not decode (`Invalid Date`) shows as "Invalid
  Date" in cells, the Tree and the JSON view, and value copy refuses it with a short message.
- **F15 (option A):** one helper formats the Document Editor title id: ObjectId as hex, strings
  quoted, numbers plain, other types as compact relaxed Extended JSON, truncated to about 40
  characters.

### Rationale and alternatives

The operator chose the review's recommended option for each item except F7, where the broader
option B was chosen over adding only `findWidgetVisible`. The rejected alternatives and their
trade-offs are in the review.

### Consequences

- F2 + F3: after a failed query the previous results stay visible, labelled by the error message.
- F12: a deliberate second click on the same row within the double-click interval is ignored.
- F14: the value of an out-of-range date cannot be copied; this follows 0014 (fail closed on lossy
  actions).
- F15: `Int32(39)` and `Long(39)` look the same in a tab title.

## 0021 - Type badges use two-letter abbreviations with a hover tooltip

**Status:** Accepted · **Date:** 2026-12-08 · **Raised by:** user feedback review
([F5 + F10](./iterations/13-user-feedback-review.md#f5--f10---bson-types-in-the-collection-view))
· **Partly supersedes:** 0004 R5

### Question

Once Collection View cells show their stored BSON types (0019), how should the type badge be
written, and should it explain itself on hover?

### Decision

- Every type badge is a two-letter abbreviation chosen to be recognizable, replacing today's mix
  of one- to four-character glyphs (`L`, `i32`, `d128`, `</>`, `Min`). The set is fixed in the fix
  PR; the review has a draft.
- Table cells get a hover tooltip on the badge with the full type name, restoring what 0004 R5
  removed.
- The tooltip is visual only (Fluent `relationship="inaccessible"`). Screen readers keep the
  visually hidden full type name from 0004 R5, so a focused cell still reads, for example,
  "Int32 7", and nothing is announced twice.

### Rationale and alternatives

The operator: the badges "need some smart two-letter acronyms", and the tooltips "were dropped,
but we need to add them back"; "accessibility is solved, we announce types already". Once Int32,
Long and Double are told apart, short glyphs such as `L` and `.12` are too cryptic to read
without help. 0004 R5 removed the tooltip because the screen-reader text made the type available;
that holds, so the tooltip comes back for sighted mouse users only.

### Consequences

- 0004 R5's "drop the tooltip" part is superseded; its screen-reader text stays.
- The tooltip is hover-only. Keyboard users rely on the announced type name, as today.
- Tree type cells already show the full type name in their own column and are unchanged.
- 2026-12-08: the operator amended the length: badges may use up to three characters ("I'll allow
  up to 3 characters"), which leaves room for readable stems such as `i32` and `oid`.

## 0022 - JSON folding limit of 20,000 regions with kept-region fold targets

**Status:** Accepted · **Date:** 2026-12-08 · **Raised by:** user feedback review
([F6](./iterations/13-user-feedback-review.md#f6---collapse-nested-fields-at-page-size-500))

### Question

"Collapse nested fields" folds later documents whole once a page has more than Monaco's default
5,000 folding regions. How far should the limit go, given the performance risk?

### Decision

- The JSON editors set `foldingMaximumRegions` to 20,000.
- Bulk folding only targets regions Monaco kept. When the scanner finds more ranges than the
  limit, it applies Monaco's rule (keep every shallower level, then the first ranges at the
  cut-off level) and folds only those start lines, so a document is never folded whole by mistake.

### Rationale and alternatives

The operator asked for performance evidence before raising the limit, then chose 20,000 with the
target guard. Measured in Node on a 500-document page, Monaco's decoration inserts cost 4.4 ms at
5,000 regions, 6.5 ms at 20,000 and 11-21 ms at 65,000; our scan (11, 39 and 122 ms at 5k, 20k and
65k ranges) runs regardless of the limit. Alternatives:

- **65,000 (Monaco's maximum):** covers more pages but is a storage limit, not a measured safe
  value, and the browser cost of folding that many regions at once was not measured.
- **Guard only, default limit:** no performance risk, but nested fields stay expanded on more
  pages.

### Consequences

- Pages with more than 20,000 folding ranges keep some nested fields expanded after "Collapse
  nested fields"; they never fold a whole document.
- The guard mirrors Monaco's truncation rule and must be re-checked when Monaco is upgraded.
- `jsonFolding` telemetry should report when the limit cuts targets, so the value can be tuned.

## 0023 - Tree View orders fields like the Table

**Status:** Accepted · **Date:** 2026-12-08 · **Raised by:** user feedback review
([F8](./iterations/13-user-feedback-review.md#f8---tree-view-ignores-the-query-sort))
· **Supersedes:** [0018](#0018---tree-view-shows-database-order)

### Question

After reopening 0018: should the Tree show fields in stored order, or in the Table's order?

### Decision

The Tree follows the Table:

- Documents in the order the query returns them, so the query sort is honored.
- Array elements in index order.
- Object fields alphabetical with `_id` first, at every level, using the same comparator as the
  Table's `getPropertyNamesAtLevel`.

### Rationale and alternatives

The operator compared the Tree with the Table, which honors the query's document order and sorts
its columns: option B "sounds more user friendly", and "json view can be seen as the 'raw view'
anyway". Stored field order therefore stays available in the JSON view and the Document Editor.
Rejected: database order for fields as well (0018), which matched the JSON view but made Tree and
Table disagree.

### Consequences

- `useTreeRows` stops sorting siblings; `toTreeNodes` orders only object fields. Root documents
  and array elements keep their order.
- Tree and Table list fields in the same order; the JSON view and the Document Editor show stored
  order.
- `design.md` ("sorts siblings by field name") is updated with the fix.

## 0024 - Type badge set

**Status:** Accepted · **Date:** 2026-12-08 · **Raised by:** 0021 (badges of up to three
characters, set to be chosen)

### Question

Which badge should each BSON type show, within three characters?

### Decision

| Type       | Badge | Type            | Badge         |
| ---------- | ----- | --------------- | ------------- |
| String     | `Abc` | Binary          | `bin`         |
| Int32      | `i32` | UUID            | `uid`         |
| Long       | `i64` | UUID (legacy)   | `ui~`         |
| Double     | `dbl` | DBRef           | `ref`         |
| Decimal128 | `dec` | Symbol          | `sym`         |
| Number     | `num` | Code            | `js`          |
| Boolean    | `t/f` | CodeWithScope   | `js+`         |
| ObjectId   | `ID`  | RegExp          | `/./`         |
| Date       | `dt`  | MinKey / MaxKey | `min` / `max` |
| Timestamp  | `ts`  | Map             | `map`         |
| Null       | `Ø`   | Unknown         | `??`          |
| Undefined  | `und` | Object / Array  | `{ }` / `[ ]` |

Casing: short words are lowercase; symbols keep their form (`{ }`, `[ ]`, `/./`, `Ø`, `t/f`);
`Abc` and `ID` keep their familiar form. The hover tooltip (0021) shows the full type name.

### Rationale and alternatives

The operator: "for the common ones still go with terms that users may better understand", with
`ID` over `oid` and `t/f` over `T/F`. The operator then accepted the review's recommendations, with
`Abc` for String and a space inside the object and array brackets "for better rendering". The
criteria:

- Common types favor instant recognition: `Abc` is the text-column icon in Excel, Power BI and
  Tableau; `ID` and `t/f` are familiar.
- Numeric badges exist to tell storage types apart (0019), so they name the type: `i32`, `i64`,
  `dbl`, `dec`. Rejected `.12` for Double: at the badge's smaller, dimmed size the dot disappears
  and it reads as an integer, and it suggests a fraction on whole-number Doubles such as `5`.
  Rejected `str` for String: programmer shorthand that blends into the numeric stems.
- No misleading glyphs: `Σ` (sum) became `sym`, `DB` (database) became `ref`.
- Distinct badges for distinct types: Code and CodeWithScope (both `</>` before) became `js` and
  `js+`; Undefined (`?`) no longer resembles Unknown (`??`).
- Other rejected drafts: `lng` for Long (does not pair with `i32`), `01` for Binary (can pass for a
  value), `uu` for UUID (meaningless), `nul` for Null (looks like a typo; the cell already shows
  `null`).

### Consequences

- Every badge changes except `i32`, `/./`, `map` and `??`; users of the current glyphs see new
  badges.
- `num` is practically unreachable in Collection View once reads stop promoting values (0019).

## 0025 - Bound JSON fold ranges in the provider

**Status:** Accepted · **Date:** 2026-12-08 · **Amends:** 0022 (F6)

Keep the 20,000-region limit in both JSON editors. When the scan exceeds it, select at most
20,000 ranges **before** handing them to Monaco: shallower ranges first, then earlier start
lines at the cutoff depth. Scanner output is in closing order, not priority order; taking its
first 20,000 would drop some parents before their children. Leave smaller pages alone.

The gutter provider and the toolbar derive their ranges from the same bounded selection. An
omitted child stays expanded; the toolbar never asks Monaco to fold its line and accidentally
folds the enclosing document. This replaces 0022's second implementation of Monaco's truncation
rule. Count omitted targets before handing off to Monaco, where that information is lost.

**Verification:** In a real JSON webview just over the cap, collapse nested fields. Check a kept
child, an omitted child whose document must stay open, and toolbar responsiveness. The earlier
Node measurements did not exercise applying those folds in a webview.

## 0026 - One fold range can serve both collapse commands

**Status:** Accepted · **Date:** 2026-12-08 · **Replaces:** 0020's F11 minimum-depth rule

When root and child open on the same line, keep the single innermost physical range the gutter
already shows. That start line can belong to **both** the document and nested-field target sets.
Do not overwrite its inner depth with the smallest depth: that would fix **Collapse all** by
removing a working **Collapse nested fields** target. Neither command changes the gutter extent.

**Verification:** With `{"a": {` on the first line and a later multiline sibling `"b"`, Collapse
all targets the first line; Collapse nested fields targets both `a` and `b`. Only retained ranges
are eligible, as in 0025.

## 0027 - Test Escape before changing widget precedence

**Status:** Accepted; real fallback retest passed · **Date:** 2026-12-08 · **Refines:** 0020 (F7)

Keep the behavior: Escape dismisses the active Monaco widget before it leaves the editor. Try
handling only an unconsumed plain Escape as it bubbles to the enclosing editor section, instead
of registering a competing Monaco command with a growing list of widget context keys.

**Adoption gate:** Use a real webview with Monaco, not a mocked key event. Check Find in read-only
JSON results and a suggestion or snippet in an editable query. The first Escape must dismiss the
widget or exit snippet mode without leaving the editor; with nothing left to dismiss, Escape
must move focus out. If the check fails, keep the explicit widget exclusions from 0020 option B
and check the same behavior. The test is required; the bubbling implementation is not assumed to work.

**Real gate outcome:** On commit `a15ad8528`, the operator real fallback retest passed:
the first Escape closed Find or suggestion, or exited snippet mode, without leaving the editor.
A later plain Escape with no widget open focused **Select view type** from JSON and left the query
editor; from standalone edit mode, it focused the toolbar. Tab behavior remains unchanged in the
implementation.

## 0028 - Fixed-count Table breadcrumbs

**Status:** Accepted · **Date:** 2026-12-08 · **Refines:** 0020 (F13)

Use Fluent's `partitionBreadcrumbItems` with a fixed visible-item count. Short paths stay
visible; deep paths show **Root › … › current**, with every omitted ancestor in order in the
keyboard-accessible menu. Navigate by original depth, not label: names can repeat. Allow a long
label to ellipsize without losing its full accessible name.

The operator prefers fewer resize observers for stability. An ancestor may sit in the menu even
when a wide pane could fit it; that trade-off is preferable to measuring widths and recomputing
the partition on resize. Check both a deep path and a narrow pane with a single long field name.

## 0029 - Stable starting widths for wide tables

**Status:** Accepted · **Date:** 2026-12-08 · **PR:** #1189

React Data Grid measures automatic widths as columns enter the viewport. On a 256-column
Table View, that changed the scroll range during the drag and the native thumb fell behind
the pointer. Keep the native scrollbar and virtualization; give wide tables numeric widths
before user input instead.

The operator chose 16 columns rather than the proposed 32. With the first six fitted and the
remaining ten at 180 px, a 16-column result is already substantially wider than a typical
pane. The leading columns still get sampled content-fit sizing (at most 320 px) to preserve
useful widths for the fields users see first. Below the cutoff, keep the existing sizing
policy. Manual resizing and Size Column to Fit stay available in both modes.

Do not expose the cutoff or default width as settings in this change. The cutoff addresses
scroll stability, while the width is a density preference worth revisiting if users ask
for it. Avoid measuring the entire grid up front or replacing its native scrollbar.
