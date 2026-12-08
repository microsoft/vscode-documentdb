---
feature: data-grid
kind: review
status: active
created: 2026-12-08
prs: [1184]
code:
  - packages/documentdb-js-schema-analyzer/src/SchemaAnalyzer.ts
  - src/documentdb/ClusterSession.ts
  - src/documentdb/ClustersClient.ts
  - src/utils/documentGrid/**
  - src/webviews/components/MonacoEditor.tsx
  - src/webviews/components/jsonFolding.ts
  - src/webviews/components/useJsonFolding.ts
  - src/webviews/documentdb/collectionView/**
  - src/webviews/documentdb/documentView/documentEjson.ts
  - src/webviews/documentdb/documentView/documentsViewController.ts
  - src/webviews/documentdb/documentView/documentsViewRouter.ts
---

# User feedback review: Collection View grid, JSON view and Document Editor

## Scope

Two rounds of manual testing feedback, received on 2026-12-08, assessed against `main` at
[36ee81e16](https://github.com/microsoft/vscode-documentdb/commit/36ee81e16) (PR #1184 merged;
its tree matches the reviewed PR head `66b21c357` exactly). Every finding was traced in code.
Finding F1 was also reproduced in Node with the real schema analyzer, js-bson and Zod.

At the time of this baseline review, nothing was fixed yet. Line references are to `36ee81e16`.
Each finding lists the cause, the solution options with their trade-offs, and a recommendation.

### What testers confirmed working

- Copy formats, value round-trips, stepping in and out of empty objects, 40-level nesting.
- macOS: Table and Tree navigation (Enter, Backspace, double-click, Level Up, breadcrumb, mouse
  Back), Cmd+C and context-menu copy in every Copy As format, and JSON / Document Editor folding
  from the toolbar buttons and margin arrows.

### Not tested

- Cmd+Option+[ / ] fold shortcuts on macOS. Code reading cannot settle whether VS Code consumes
  them before Monaco inside the webview; this needs a manual check.

## Operator decisions

Recorded 2026-12-08 in [decisions.md](../decisions.md):

- **F1** ([0017](../decisions.md#0017---schema-analyzer-treats-document-field-names-as-own-properties)):
  fix in our schema analyzer package by treating document field names as own properties only
  (own-property checks on read, `Object.defineProperty` on create).
- **F5 + F10** ([0019](../decisions.md#0019---collection-view-uses-hybrid-extended-json-and-unpromoted-values)):
  use the Document Editor's hybrid Extended JSON (decision 0013) for the Collection View for now.
  Letting users choose the rendering format stays future work in
  [#1182](https://github.com/microsoft/vscode-documentdb/issues/1182).
- **Type badges** ([0021](../decisions.md#0021---type-badges-use-two-letter-abbreviations-with-a-hover-tooltip)): abbreviations of up to three characters (amended from two; set in [0024](../decisions.md#0024---type-badge-set)), and a visual-only hover tooltip with
  the full type name in Table cells, restoring what 0004 R5 removed. **Status: Done — 2026-12-08,
  commit `3a654ed85`.**
- **F2 + F3, F4, F9, F12, F14, F15:** option A ([0020](../decisions.md#0020---user-feedback-review-outcomes)).
- **F7** ([0027](../decisions.md#0027---test-escape-before-changing-widget-precedence)): test an unhandled Escape in a real Monaco webview; option B is the fallback, not a reason to skip the test.
- **F11** ([0026](../decisions.md#0026---one-fold-range-can-serve-both-collapse-commands)): keep one gutter range; its line can be a target for both collapse buttons.
- **F13** ([0028](../decisions.md#0028---fixed-count-table-breadcrumbs)): fixed-count Fluent overflow menu, not width measurement. The operator prefers fewer resize observers for stability.
- **F8** ([0023](../decisions.md#0023---tree-view-orders-fields-like-the-table), superseding 0018): the Tree orders like the Table. Documents in query
  order, array elements in index order, object fields alphabetical with `_id` first. The JSON view
  is the "raw view" with stored field order.
- **F6** ([0025](../decisions.md#0025---bound-json-fold-ranges-in-the-provider)): keep 0022's 20,000 limit; bound the ranges in our provider and use the same selection for the toolbar.

These are design decisions, not implemented fixes. For the other findings, see the
[implementation scope and proposed follow-up](#implementation-scope-and-proposed-follow-up).

## Work items

| ID    | Mapping / short title                                  | Status                                                                                                 | Coding model |
| ----- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ | ------------ |
| WI-1  | F1/0017 own schema fields                              | Done — 2026-12-08, commit `134dcca5e`                                                                  | mai-code-2   |
| WI-2  | F4/0020 object schema traversal                        | Done — 2026-12-08, commit `8c34267da`                                                                  | mai-code-2   |
| WI-3  | F2 + F3/0020 Find execution and failure state          | Done — 2026-12-08, commit `b8c5dc26e`                                                                  | gpt-6.2-sol  |
| WI-4  | F8/0023 Tree ordering                                  | Done — 2026-12-08, commit `14d996752`                                                                  | mai-code-2   |
| WI-5  | F9/0020 header keyboard menu                           | Done — 2026-12-08, commit `408ca5133`                                                                  | mai-code-2   |
| WI-6  | F12/0020 Tree double click                             | Done — 2026-12-08, commit `3e5869526`                                                                  | mai-code-2   |
| WI-7  | F14/0020 invalid date display and copy                 | Done — 2026-12-08, commit `ca332890d`                                                                  | mai-code-2   |
| WI-8  | F15/0020 Document Editor ID titles                     | Done — 2026-12-08, commit `bcedd6a3d`                                                                  | mai-code-2   |
| WI-9  | badges/0021+0024 type labels and visual hover          | Done — 2026-12-08, commit `3a654ed85`                                                                  | mai-code-2   |
| WI-10 | F11/0026 shared start line                             | Done — 2026-12-08, commit `9212c1ab1`                                                                  | mai-code-2   |
| WI-11 | F6/0025 capped shared JSON range selection             | Done — 2026-12-08, commit `9449d3abd`; real-workbench large-page test not done, remaining gap accepted | gpt-6.2-sol  |
| WI-12 | F13/0028 fixed Table breadcrumbs                       | Done — 2026-12-08, commit `140998539`; real-workbench tested, no failure reported                      | mai-code-2   |
| WI-13 | F7/0027 unhandled Escape experiment, real-webview gate | Code complete and real fallback retest passed — 2026-12-08, commit `a15ad8528`                         | mai-code-2   |

The coding-model assignments above are approved and confirmed by the advisor; no assignments changed.

F5 + F10, the retain-last-usable-page follow-up, #1182, #1186, and backport/release work are out
of scope for these work items.

### WI-1 — F1/0017 — Own schema fields

**Done (2026-12-08), commit `134dcca5e`:** Operator approval for 0017 and leader preservation of
missing false paths (high confidence: existing behavior and passing regression); model
mai-code-2. Added one shared own lookup/creation helper with enumerable, configurable and writable
properties for root and nested paths; `getSchemaAtPath` ignores inherited keys and preserves own
false branches. Scope was limited to this schema fix: no schema shape/API change and no new l10n
strings. Checks: package build and 47 tests passed across three focused files, including two
reserved-field/path tests.

### WI-2 — F4/0020 — Object schema traversal

**Done (2026-12-08), commit `8c34267da`:** Operator approved 0020 for F4; advisor claude-opus-5.5
recommended preserving scalar-dominant behavior and using one package-internal discriminator (high
confidence: package and autocomplete regression with DBRef first and a dominant type). Implementation
model mai-code-2. Step-in and child autocomplete now use the actual object schema, while the DBRef
parent keeps its dominant type; schema and API are unchanged. Checks: package build
`npm run build -w @documentdb-js/schema-analyzer` passed; 49 root focused Vitest tests passed across
the package and root suites, with two focused regressions added. No localization strings changed.

### WI-3 — F2 + F3/0020 — Find execution and failure state

**Done (2026-12-08), commit `b8c5dc26e`:** Operator approved 0020 and the implementation scope.
Implementation model gpt-6.2-sol. Advisor claude-opus-5.5 approved the final retry revision at 92%
confidence: Find has explicit request identity rather than inherited intent; Table commits Root
together with the successful page. A compatible pagination request can carry a pending acknowledged
Find Root reset, but ordinary pagination keeps the current path. After a failed Find or page fetch,
if Find itself fails, the visible prior nested path and page are stale and value copy, document
actions and nested navigation are disabled until Find is run again. Header, field and type label
copy remains available. If Find succeeds but the initial root page load fails, switching views and
returning to Table retries that pending Root page without rerunning Find. Existing host cache
invalidation is proven; no redesign was
needed for the retain-last-usable-page follow-up, which remains out of scope.

Checks: 69 focused tests passed across `CollectionView.test.tsx`,
`CollectionQueryActionBar.test.ts`, and `ClusterSession.test.ts`, with coverage added for both
Find triggers, deferred page/reset behavior, query failures and host rejection, view switches,
pagination and retry. A separate L2 late-query dark run passed 5 assertions. No localization keys
were added or removed. The real-workbench failed-Find test kept position and breadcrumbs. Value
copy, step-out and retry in the failed-Find state were not reported.

**Follow-up (2026-12-08), commit `269b58ca3`:** At the operator's request, simplified the retry
guard after the advisor identified a page-one edge case. **Go to start** now carries an
acknowledged Find's pending Root reset even when the page number does not change. New Finds,
Refresh, and connection loss still do not carry that reset. The new regression requested the old
nested path before the fix; afterward, build and all 44 Collection View tests passed.

### WI-4 — F8/0023 — Tree ordering

**Done (2026-12-08), commit `14d996752`:** Operator approved the additive export after the package
API gate. Implementation model mai-code-2. Advisor planning identified the shared comparator, and
the leader verified exact ordering with high confidence from tests. The schema analyzer now exports
`compareFieldNames` for both the Table schema and Tree root/nested object field order, with `_id`
first. The Tree index no longer sorts sibling lists, so document and array order is kept; the
ten-element expansion cap and projection behavior are unchanged. Two tests were added and the prior
sorting test was updated for the approved behavior while retaining parent associations. Package
build and 32 focused tests passed. Follow-up commit `f2cb8e013` passed 21 focused tests and
preserved keyboard, copy and focus behavior.

### WI-5 — F9/0020 — Header keyboard menu

**Done (2026-12-08), commit `408ca5133`:** Operator chose 0020 for F9; leader has high confidence
because the existing capture and cancellation path was reused, and the unit test traces exactly one
menu event/context. Implementation model mai-code-2 extended the native menu bridge to focused
column headers while preserving pointer and body behavior, repeat handling and modifier behavior.
Checks: one focused Table header regression passed in
`npx vitest run src/webviews/documentdb/collectionView/components/resultsTab/DataViewPanelTable.test.tsx`,
with 26 tests passed. No localization strings were added. Real macOS Shift+F10 verification remains
pending.

### WI-6 — F12/0020 — Tree double click

**Done (2026-12-08), commit `3e5869526`:** Operator chose 0020 for F12; leader has high confidence
in the one-guard fix (the component test confirms both paths). Implementation model mai-code-2.
One existing Field-cell pointer guard ignores repeat clicks with `event.detail > 1`; focus and
keyboard activation retain their detail-0 behavior. Checks: one component regression in
`DataViewPanelTree.test.tsx` passed in the focused run of 9 tests:
`npx vitest run src/webviews/documentdb/collectionView/components/resultsTab/DataViewPanelTree.test.tsx`.
No localization strings changed. L2 verification on deep nesting and in the dark theme passed:
the first Tree Field cell double-click expanded once. Manual real-Tree row double-click verification
remains pending. Follow-up commit `1923b9954` passed 9 focused tests; the change is documented as
pointer-only and the mock comment was updated.

### WI-7 — F14/0020 — Invalid date display and copy

**Done (2026-12-08), commit `ca332890d`:** Operator accepted 0020 for scoped F14 Table/Tree
invalid-date display and safe shared value copy. Implementation model mai-code-2; advisor
claude-opus-5.5 approved 88% confidence for the own nested guard and unchanged label/valid paths.
Table and Tree direct invalid-date values show `Invalid Date`; direct values and parents containing
an invalid date are refused by the shared copy formatter with
`Cannot copy a value that contains an invalid date.` Valid siblings and field/type labels remain
unchanged. Read-only JSON display remains open per the approved split; no F5/F10 or BSON-promotion
work is included. In remote-native copy, the existing placeholder may reach the clipboard before
the host refuses, but the invalid value is never written.

Checks: 29 focused tests across `formatGridValue.test.ts`, `toTablePage.test.ts`, and
`toTreeNodes.test.ts` passed, with seven added formatter cases and focused display assertions.
The localization keys `Invalid Date` and
`Cannot copy a value that contains an invalid date.` were added to the localization bundle in
commit `fe04a2295`. No issues were filed.

### WI-8 — F15/0020 — Document Editor ID titles

**Done (2026-12-08), commit `bcedd6a3d`:** Operator accepted 0020 for F15; leader chose the same
app-internal helper on serialized canonical input for both open and save title expressions (high
confidence: call sites unchanged except title expressions, with open/save regressions). Implementation
model mai-code-2. ObjectIds show as hex, strings are quoted, labels are compact and capped, and
Long values remain exact without numeric conversion. Canonical lookup and returned document IDs are
unchanged. Checks: 5 cases were added in `documentsViewController.test.ts`, and existing explicit
title pins were updated in `documentsViewRouter.test.ts` while canonical RPC ID assertions remain
preserved; focused Vitest for both suites passed 57 tests. `npx tsc --noEmit -p .` was run early
contrary to the work schedule and passed; this is not a full Case 2 verification. No localization
strings changed. Manual title verification is pending.

### WI-9 — badges/0021+0024 — Type labels and visual hover

**Done (2026-12-08), commit `3a654ed85`:** Operator accepted 0021/0024; leader has high confidence
after comparing the implementation with the mapping and accessibility pins. Implementation model
mai-code-2 implemented the exact agreed badge set and visual-only Tooltip with no extra Tab stop or
duplicated type. The hidden full type name remains in the accessible name. Existing 3
`TypedValueCell` tests were updated, plus browser expectations; no new tests were added. Focused
component Vitest passed 3 tests; static browser Vitest passed 83 tests. L2/live hover verification
is pending. No localization strings were added.

**Browser follow-up (2026-12-08), commit `be2a72f41`:** After L2 revealed that
`relationship="inaccessible"` left the Fluent popup in the accessibility tree, implementation model
mai-code-2 corrected the follow-up behavior. Operator requirement remains unchanged; leader has high
confidence from actual before/after browser results. Four focused tests pass. The visible full-type
hover remains, the popup is absent from the Playwright accessible-tooltip query, and the named cell
keeps one tab stop with no extra screen-reader name text. L2 normal routes also passed 41
mixed-type assertions. Manual live hover verification remains pending.

### WI-10 — F11/0026 — Shared start line

**Done (2026-12-08), commit `9212c1ab1`:** Operator accepted 0026; advisor claude-opus-5.5 checked
Monaco compatibility and recommended internal `minDepth` (high confidence: verified API behavior
and unchanged physical extents in tests); implementation model mai-code-2. The scanner retains the
same one innermost physical gutter range, records the shallowest eligible depth on its line without
overwriting the actual range depth, and makes that range available to both collapse commands.
Checks: `npx vitest run src/webviews/components/jsonFolding.test.ts` passed 6 tests. The existing
0026 shared-line case was enhanced to cover both target sets, the sibling, and one physical range;
no new test case was added and no `vscode.l10n.t` strings changed.

### WI-11 — F6/0025 — Capped shared JSON range selection

**Done (2026-12-08), commit `9449d3abd`:** Operator accepted 0025; advisor claude-opus-5.5 review
approved at 88% confidence: the gutter and toolbar retain the exact same bounded selection, WI-10
shared `minDepth` is prioritized at the cutoff, and the omitted-range mode count remains the
existing `foldTargetCount` event measurement. Implementation model gpt-6.2-sol. Remaining workbench
work is manual responsiveness at large pages. Focused `jsonFolding.test.ts` and
`useJsonFolding.test.tsx` passed 10 tests, including 2 new tests for exact/over-threshold provider
selection and toolbar omissions with telemetry. No localization or user-facing strings changed.
L2 synthetic verification with 20,001 candidates hid an earlier retained child and showed the
omitted marker in the open root; one Chromium run measured approximately 453 ms. These are structural
L2 assertions and one timing observation, not a benchmark. Six structural folding assertions passed
in the normal routes. The operator explicitly did not run the real-workbench large-page test and
accepted this remaining manual coverage gap.

### WI-12 — F13/0028 — Fixed Table breadcrumbs

**Done (2026-12-08), commit `140998539`:** Operator accepted 0028. Implementation model
mai-code-2; advisor claude-opus-5.5 reviewed the installed Fluent partition API and recommended
deep `2/head` partitioning with index `1`, while retaining the default six-item short-path
threshold. Leader high confidence is based on the reviewed breadcrumb CSS/types and Chromium
verification. Deep paths show **Root › … › current**: the overflow menu lists intermediate levels
in depth order and repeated names navigate by exact depth. Long visible labels ellipsize while
keeping their full accessible name. The implementation uses no resize observer.

Three tests were added in `ToolbarTableNavigation.test.tsx` and passed. L2 synthetic verification
of a seven-level path at 366 px showed three visible breadcrumb buttons, ellipsized a 179 px label
against a 1336 px control and preserved its full name, opened an ordered menu with Enter, and
navigated depth 3 from the second repeated label. The operator tested this in the real workbench
on 2026-12-08; no failure was reported.
One new l10n string, `Show parent levels`, is covered by generated commit `fe04a2295`.

### WI-13 — F7/0027 — Unhandled Escape experiment, real-webview gate

**Code complete and real fallback retest passed — 2026-12-08, commit `a15ad8528`:** Workers
mai-code-2 implemented the operator-approved 0027 activation of 0020 option B. The operator
rejected the bubbling trial: plain Escape failed in the real Collection View JSON test, so the
trial did not establish a real verdict for Find, suggestion or snippet widgets individually.
The real test also showed Tab working in JSON results. In standalone Document Editor edit mode,
neither Esc nor Tab left the editor.

Plain Escape now has an explicit callback based on the editor ID to avoid the shared keybinding
collision: Collection View JSON returns focus to **Select view type**, matching Table and Tree;
standalone Document Editor retains its toolbar destination. Tab behavior is unchanged. Advisor
claude-opus-5.5 identified the shared-keybinding collision, planning now checks each widget-aware
command by editor ID, and finally approved the implementation at 85% confidence.

Together, 47 focused tests passed. One new JSON callback test was added. L2 browser evidence found
Find/suggest/snippet dismissal before plain Escape exit, JSON focus to the view selector, and a
clean standalone path to Reload. The final scoped Filter callback remained preserved before,
during and after JSON callback use. Browser evidence is not the real workbench retest.

Operator real-workbench retest passed on commit `a15ad8528`: the first Escape closed Find or
suggestion, or exited snippet mode, without leaving the editor. A later plain Escape with no widget
open focused **Select view type** from JSON and left the query editor; from standalone edit mode,
it focused the toolbar. Tab behavior remains unchanged in the implementation.

L2 with actual Monaco arrays and dark theme observed Find close with editor focus kept,
suggestion close with editor focus kept, accepted `$gt` snippet mode cleared with focus kept, and
fresh plain Escape did not leave read-only or editable editors. Browser observation showed the
default action was prevented before the enclosing handler. This evidence is not a workbench
verdict. 0027 activated the fallback to Option B in 0020 after the real bubbling trial was
rejected, and the subsequent real fallback retest passed.

## Summary

| #   | Finding                                                                  | Severity | Origin                   | Direction                                       |
| --- | ------------------------------------------------------------------------ | -------- | ------------------------ | ----------------------------------------------- |
| F1  | `__proto__` field pollutes `Object.prototype`; reserved names fail query | High     | Pre-existing (v1.1.0)    | Done — commit `134dcca5e`                       |
| F2  | Failed Find Query while stepped in desyncs breadcrumb and grid           | Medium   | New grid                 | Done — commit `b8c5dc26e`                       |
| F3  | Find Query resets path to root, Cmd/Ctrl+Enter does not                  | Low      | New grid                 | Done — commit `b8c5dc26e`                       |
| F4  | Step-in shows only `_id` when an earlier doc held a DBRef                | Medium   | Pre-existing analyzer    | Done — commit `8c34267da`                       |
| F5  | JSON view loses BSON types (Long, MinKey/MaxKey, Infinity, bad dates)    | Medium   | Pre-existing             | Out of scope — deferred BSON preservation       |
| F6  | Collapse nested fields folds whole documents past 5000 regions           | Low      | New (#1181)              | Done — commit `9449d3abd`                       |
| F7  | Escape does not close the JSON view find widget                          | Low      | Shared Monaco wrapper    | Done — `a15ad8528`; real fallback retest passed |
| F8  | Tree View ignores query sort and reorders array elements                 | Medium   | Regression (WI-9)        | Done — commit `14d996752`                       |
| F9  | Shift+F10 on a column header opens no menu on macOS                      | Low      | New grid (accessibility) | Done — commit `408ca5133`                       |
| F10 | Int32 and small Long show a "Double" badge                               | Low      | Pre-existing             | Out of scope — deferred BSON preservation       |
| F11 | Document Editor Collapse all is a no-op when `{"a": {` is on line 1      | Low      | New (#1181)              | Done — commit `9212c1ab1`                       |
| F12 | Tree double-click toggles twice                                          | Low      | New grid                 | Done — commit `3e5869526`                       |
| F13 | Deep breadcrumbs overflow the webview                                    | Low      | New grid                 | Done — commit `140998539`                       |
| F14 | Invalid dates copy as `new Date(NaN)`                                    | Low      | New copy formatter       | Done — 2026-12-08, commit `ca332890d`           |
| F15 | Document Editor tab title shows raw canonical EJSON id                   | Cosmetic | Pre-existing (v1.1.0)    | Done — commit `bcedd6a3d`                       |

**Badge summary status (0021/0024): Done — 2026-12-08, commits `3a654ed85` and follow-up
`be2a72f41`; visual-only hover is implemented, with manual live hover verification pending.**

## Findings

### F1 - `__proto__` and reserved field names in the schema analyzer

**Status: Done (2026-12-08), commit `134dcca5e`.**

**Report.** A document with a top-level `__proto__` field pollutes `Object.prototype` in the
extension host. If such a query runs before the first copy in the window, every cell copy fails
until reload. Top-level fields named `constructor`, `toString` or `valueOf` fail the whole query.

**Cause.** The root loop looks up `schema.properties[name]` without an own-property check
([SchemaAnalyzer.ts:152](../../../../../packages/documentdb-js-schema-analyzer/src/SchemaAnalyzer.ts)).
The nested loop (line 233) does use `hasOwnProperty`.

- js-bson defines `__proto__` as an own enumerable key (`bson.cjs:3529`), so `Object.entries`
  yields it and the lookup returns `Object.prototype`. Line 165 then writes `x-occurrence` onto it.
- For `constructor`, `toString` and `valueOf`, the lookup returns the inherited function. Its
  `anyOf` is `undefined`, so `findTypeEntry` throws `Cannot read properties of undefined (reading
'find')`. A `__proto__` document throws the same way, after the pollution has happened, so that
  query also fails.
- Copy validates its input with a Zod 4 discriminated union
  ([tableCellClipboard.ts:24](../../../../../src/webviews/documentdb/collectionView/tableCellClipboard.ts)).
  Zod builds the discriminator map lazily on first parse with `for (const key in shape)`
  (`zod/v4/core/schemas.js:1024`). After pollution it sees the inherited `x-occurrence` key and
  throws. If one copy already ran, the map is cached and copy keeps working.
- The nested loop has a quieter variant: it creates entries by plain assignment
  (`properties[name] = {...}`, line 236), which for `__proto__` replaces the prototype of the
  `properties` object instead of adding a field. The field is miscounted but nothing global
  changes.

**Reproduction.** Real `SchemaAnalyzer` on `BSON.deserialize` output: all three names fail the
analysis, `Object.prototype` gains `x-occurrence`, and the copy schema's first `safeParse` throws
`Cannot read properties of undefined (reading 'values')`. With a copy parsed first, it succeeds.

**Wider impact.** The extension host is shared by all extensions, so any code that iterates
inherited keys in that window is exposed, not only copy. The same code ships in v1.1.0. The grid
itself is already safe: it reads document fields through `Object.hasOwn`
([toTablePage.ts:102](../../../../../src/utils/documentGrid/toTablePage.ts)) and keys columns in
a `Map`.

**Decision: own-property schema maps.**

- One helper that returns the property entry for a field name and creates it when missing:
  `Object.hasOwn(properties, name)` to test, `Object.defineProperty(properties, name, { value,
enumerable: true, configurable: true, writable: true })` to create. Once a key exists as an own
  data property, ordinary reads and writes of it (including `__proto__`) hit that property.
- The root and nested loops both call the helper. They are about 40 near-identical lines today,
  so the change is likely net-negative in code.
- `getSchemaAtPath` (line 544) checks `Object.hasOwn` before following a path segment. Without
  it, stepping into a field named `constructor` silently falls back to the parent's headers.
- `getKnownFields` iterates `Object.keys`, so it needs no change.
- Tests: `__proto__`, `constructor`, `toString`, `valueOf` at the root and nested; assert
  `Object.prototype` has no new keys afterwards; step into `constructor`.

| Pros                                                                                  | Cons                                                                                      |
| ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| No change to the exported `JSONSchema` shape, `SchemaStore`, or any consumer          | Every future write site that creates a key from document data must use the helper         |
| No memory cost; `Object.hasOwn` is one hash lookup per field visit, like today's read | `defineProperty` is slower than assignment, but runs once per distinct field, not per doc |
| `clone()` (`structuredClone`) keeps working, because the maps stay ordinary objects   |                                                                                           |

Rejected alternatives:

- **Null-prototype `properties` maps:** `structuredClone` in `clone()` restores the normal
  prototype, and every place that creates `{}` would need to change.
- **`Map` for `properties`:** changes the exported `JSONSchema` type and how schemas serialize,
  so every consumer (`getKnownFields`, `toTypeScriptDefinition`, `generateDescriptions`,
  `SchemaStore`) has to change.
- **Prefixing keys:** breaks every consumer.

Backport candidate.

### F2 + F3 - Find Query path reset and failed queries

**Status: Done (2026-12-08), commit `b8c5dc26e`; both F2 and F3 ship under the approved 0020 scope.**

**Report.** F2: a failed query while stepped into a nested field resets the breadcrumb to Root,
but the grid keeps the nested columns; copy, Enter and Backspace do nothing until the next query.
F3: Find Query resets to root and Cmd/Ctrl+Enter does not.

**Cause.** One cause for both. The Find Query button clears the path _before_ the query runs
([CollectionQueryActionBar.tsx:66-77](../../../../../src/webviews/documentdb/collectionView/components/toolbar/CollectionQueryActionBar.tsx));
it is the only place that resets the path. Cmd/Ctrl+Enter goes through `onExecuteRequest`
([QueryEditor.tsx:583-590](../../../../../src/webviews/documentdb/collectionView/components/queryEditor/QueryEditor.tsx))
to a handler that keeps it (CollectionView.tsx:1355-1380).

When the query then fails (`runFindQuery`, CollectionView.tsx:714-771), no new page is fetched,
so the old nested page stays under a Root breadcrumb:

- Copy is withheld because `isCurrentTablePage` requires the page path to equal the current path
  (CollectionView.tsx:316).
- Backspace requires a non-root path (CollectionView.tsx:1159), so it is a no-op at Root.

Cmd/Ctrl+Enter never desyncs, because it never changes the path. No recorded decision covers
path reset on re-query.

**Decided: option A** ([0020](../decisions.md#0020---user-feedback-review-outcomes)).

**Options.**

| Option                                                                                                | Pros                                                                                                                                      | Cons                                                                                                                              |
| ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| **A. Both triggers share one execute path; reset to root only when the query succeeds** (recommended) | Fixes F2 and F3 together. Path and page always change together. A failed query leaves the previous, still navigable, results and an error | The previous results stay visible after a failure (they are labelled by the error message, as at the root today)                  |
| B. Both triggers keep the current path                                                                | Users refining a filter keep their place                                                                                                  | New results may not contain the nested field, leaving empty columns. Changes the button's current behavior                        |
| C. Both reset eagerly; clear the page when the query fails                                            | Smallest change to the button                                                                                                             | A typo in the filter wipes the visible results. Still needs the failure path to clear the page, which none of the handlers do now |

### F4 - DBRef in an earlier document hides object fields on step-in

**Status: Done (2026-12-08), commit `8c34267da`.**

**Cause.** `BSONTypes.toJSONType(DBRef)` is `'object'`. `getSchemaAtPath` picks the first `anyOf`
entry whose JSON `type` is `'object'`
([SchemaAnalyzer.ts:550](../../../../../packages/documentdb-js-schema-analyzer/src/SchemaAnalyzer.ts)).
That is the DBRef entry, which has no `properties`, so `getPropertyNamesAtLevel` returns no headers
and only `_id` appears. CodeWithScope and Map are affected the same way. The schema store
accumulates per collection, so the DBRef can come from an earlier query.
[getKnownFields.ts:87](../../../../../packages/documentdb-js-schema-analyzer/src/getKnownFields.ts)
has the same blind spot when a DBRef entry is the most common type, which hides the object's
fields from autocomplete.

**Decided: option A** ([0020](../decisions.md#0020---user-feedback-review-outcomes)).

**Options.**

| Option                                                                 | Pros                                                                                 | Cons                                                                                                          |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| **A. Select the entry with `'x-bsonType' === 'object'`** (recommended) | One-line change in each place. Exact: only real embedded documents have `properties` | A field that is only ever a DBRef still shows no columns (correct: the analyzer does not descend into DBRefs) |
| B. Merge `properties` across every entry whose JSON type is `'object'` | Tolerates future types that do carry `properties`                                    | More code for no current benefit: DBRef, CodeWithScope and Map entries never get `properties`                 |

Apply the same rule in `getKnownFields`. Add a test with a DBRef first and an object second.

### F5 + F10 - BSON types in the Collection View

**Report.** F5: in the JSON view, Long above 2^53 shows as `{high,low,unsigned}`; MinKey/MaxKey as
`{}`; Infinity and out-of-range dates as `null`. F10: Int32 and small Long cells get a "Double"
badge.

**Cause.**

- The Collection View query sets `bsonRegExp: true` but keeps the driver default `promoteValues`
  ([ClustersClient.ts:1596](../../../../../src/documentdb/ClustersClient.ts)). Int32 and Long
  values that fit in 53 bits arrive as JS numbers, and `BSONTypes.inferType` maps every `number`
  to `Double`
  ([BSONTypes.ts:178](../../../../../packages/documentdb-js-schema-analyzer/src/BSONTypes.ts)).
  PR #1184 fixed this only for Document View reads (`promoteValues: false`, ClustersClient.ts:1852).
- The JSON view uses plain `JSON.stringify(doc, null, 4)`
  ([ClusterSession.ts:444](../../../../../src/documentdb/ClusterSession.ts)): Long serializes its
  `high`/`low`/`unsigned` fields, MinKey/MaxKey have no enumerable fields, and `JSON.stringify`
  writes non-finite numbers and invalid dates as `null`.

**Decision: hybrid Extended JSON, as in the Document Editor (decision 0013).**

The steps below describe the intended result, not the scope of the immediate patch. The
[proposed dedicated issue](#smaller-fix-now-dedicated-bson-issue) separates the cross-view
read change from F14 and distinguishes read-only rendering from edit validation.

1. Read Collection View pages with `promoteValues: false` (keep `bsonRegExp: true`). Badges then
   show the stored type, and the schema store records `Int32`/`Long`/`Double` separately.
2. Render each JSON view document with `stringifyDocumentForEditor`
   ([documentEjson.ts:151](../../../../../src/webviews/documentdb/documentView/documentEjson.ts)).
   Verified output: Long becomes `{"$numberLong": "…"}`, Infinity `{"$numberDouble": "Infinity"}`,
   MinKey/MaxKey `{"$minKey": 1}`/`{"$maxKey": 1}`, whole-number Double `{"$numberDouble": "1.0"}`;
   Int32 and fractional Double stay plain numbers. The serializer now serves two host features, so
   move it out of `webviews/documentdb/documentView/` into `src/utils/` (or similar).
3. Apply the same hybrid rule to shell-syntax copy so it does not get noisier: today
   [formatGridValue.ts](../../../../../src/utils/documentGrid/formatGridValue.ts) would turn every
   unpromoted Int32 into `NumberInt(5)` and every Double into `Double(1.5)`. Emit plain numbers for
   Int32 and fractional Double, `Double(1)` for whole-number Double and `NumberLong("…")` for Long.
   Plain integers in Int32 range and fractional numbers already round-trip through the driver to
   Int32 and Double.
4. Extend #1182 to cover the Collection View JSON view (and copy formats), so the format choice is
   designed once for both surfaces.

| Pros                                                                          | Cons                                                                                                                                      |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| JSON view and Document Editor show the same text for the same document        | Touches the most code of any finding: table, tree, JSON view, copy and the schema store all start seeing `Int32`/`Double`/`Long` wrappers |
| Badges, copy and JSON view all reflect stored types; Long above 2^53 is exact | `$numberLong`/`$numberDouble` wrappers are less familiar than plain numbers                                                               |
| Reuses an accepted, tested serializer instead of a third format               | Existing schema store entries keep their old `Double` classification until the store is rebuilt (reload)                                  |
| Analyzer statistics already handle wrappers (`Number(value)` uses `valueOf`)  | Every `instanceof` check on numeric values in grid code must be re-tested with wrappers                                                   |

Limit, not fixed by this: a BSON date outside the JavaScript range decodes to `Invalid Date` in
js-bson, so the stored value is already lost; the hybrid serializer prints
`{"$date": {"$numberLong": "NaN"}}`, which cannot be parsed back. See F14 for a shared
representation.

**Type badges ([0021](../decisions.md#0021---type-badges-use-two-letter-abbreviations-with-a-hover-tooltip)).** With stored types visible, the badges must tell Int32, Long and
Double apart at a glance. Every badge becomes an abbreviation of at most three characters (the
operator first asked for two letters, then allowed three), and Table cells get a hover tooltip
with the full type name. The tooltip uses Fluent `relationship="inaccessible"`: screen readers
already hear the visually hidden type name (0004 R5), so nothing is read twice.

The badge set is decided in [0024](../decisions.md#0024---type-badge-set): `Abc` String, `i32` Int32, `i64` Long, `dbl` Double,
`dec` Decimal128, `t/f` Boolean, `ID` ObjectId, `dt` Date, `{ }` Object and `[ ]` Array, among
others. The entry lists every type and the rejected drafts.

### F6 - Collapse nested fields at page size 500

**Status: Done (2026-12-08), commit `9449d3abd`; real-workbench responsiveness check pending.**

**Report.** Later documents fold whole instead of folding their nested fields.

**Cause.** No `foldingMaximumRegions` is set, so Monaco's default of 5000 applies. Past the cap,
`RangesCollector` keeps every shallower level and drops later ranges at the cut-off depth
(`syntaxRangeProvider.js:105-121`).
[useJsonFolding.ts](../../../../../src/webviews/components/useJsonFolding.ts) then calls
`editor.fold({ selectionLines })`. For a dropped depth-1 line, `getRegionAtLine` returns the
enclosing region, which is the whole document.

**Current decision ([0025](../decisions.md#0025---bound-json-fold-ranges-in-the-provider)):**
the provider selects at most 20,000 ranges, shallowest first and then earliest at the cutoff
depth. The gutter and buttons use that selection. Never target a discarded line. The original
[0022](../decisions.md#0022---json-folding-limit-of-20000-regions-with-kept-region-fold-targets)
chose the same limit based on the measurements below, but predicted Monaco's drops in the toolbar.

**What is known.** No published benchmark exists. The 65000 maximum is a storage limit, not a
measured threshold: Monaco keeps parent indexes in 16 bits (`MAX_FOLDING_REGIONS = 0xFFFF` in
`foldingRanges.js`; microsoft/vscode#147526). The 5000 default predates the setting
(microsoft/vscode#72994), and its description only says more regions "may" make the editor less
responsive. Each kept region costs Monaco one model decoration (`foldingModel.js`), replaced in
one batch whenever ranges are recomputed; rendering touches only visible lines.

**Measured (Node, 2026-12-08).** Synthetic page of 500 documents, each with 129 nested objects:
4.7 MB, 324,500 lines, 65,000 ranges. Monaco's own `sanitizeRanges` and `IntervalTree` (the
decoration store), run outside the browser:

| Limit | Regions kept | Monaco range sanitizing | Decoration inserts | 1000 viewport lookups |
| ----- | ------------ | ----------------------- | ------------------ | --------------------- |
| 5000  | 5,000        | 11-23 ms                | 4.4 ms             | ~2 ms                 |
| 20000 | 20,000       | 14-19 ms                | 6.5 ms             | ~1 ms                 |
| 65000 | 65,000       | 8-19 ms                 | 11-21 ms           | ~2 ms                 |

Our `getJsonFoldingRanges` scan returns every range whatever the limit: 11 ms at 5,000 ranges
(0.3 MB page), 39 ms at 20,000 (1.4 MB) and 122 ms at 65,000 (4.7 MB). It is the largest cost
and raising the limit does not change it. The JSON view is read-only, so ranges are recomputed
when a page loads, not on every keystroke.

Not measured: the browser-side work of applying many folds at once (hidden areas and the view
model when "Collapse nested fields" folds tens of thousands of regions), decoration memory, and
the cost inside the webview rather than Node. An L2 scenario with a large page would settle
those.

**Original options considered for 0022.** Decision 0025 retains the limit, not the toolbar-side
prediction in option B.

| Option                                                                                                                                                                                            | Pros                                                                           | Cons                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| A. Raise `foldingMaximumRegions` (to 65000, or to a measured middle value such as 20000) for the JSON editors                                                                                     | One option. Covers realistic pages (130 regions per document at 500 documents) | Still a cap. Monaco warns that more regions can make the editor less responsive       |
| B. Skip fold targets Monaco did not keep: when our range count exceeds the limit, apply Monaco's own rule (keep shallower levels, then the first ranges at the cut-off level) and fold only those | Never folds a whole document by mistake                                        | About 20 lines that mirror Monaco internals, which can change between Monaco versions |
| **A + B** (recommended)                                                                                                                                                                           | Large pages work; pathological pages degrade to "some fields stay expanded"    | Both costs, though B stays small                                                      |

Report the cut-off in the existing `jsonFolding` telemetry (`foldTargetCount` versus applied) so
the limit can be tuned from data.

### F7 - Escape does not close the find widget

**Status: Code complete — commit `a15ad8528` (2026-12-08); operator real fallback retest passed.**

**Cause.** The shared Monaco wrapper registers an Escape command when `onEscapeEditor` is set,
guarded only by `!suggestWidgetVisible && !inSnippetMode`
([MonacoEditor.tsx:78-92](../../../../../src/webviews/components/MonacoEditor.tsx)). The JSON
panel sets that callback
([DataViewPanelJSON.tsx:91-96](../../../../../src/webviews/documentdb/collectionView/components/resultsTab/DataViewPanelJSON.tsx)),
so the command takes Escape before the find widget.

**Required test ([0027](../decisions.md#0027---test-escape-before-changing-widget-precedence)):**
try a bubbling handler outside Monaco. In a real webview, Escape must close Find in JSON results
and dismiss a suggestion or exit a snippet in an editable query without moving focus out. Another
plain Escape with nothing open must leave the editor. Adopt the simpler handler only if this
passes; otherwise use [0020](../decisions.md#0020---user-feedback-review-outcomes)'s option B.

**Options.**

| Option                                                                                              | Pros                                                                              | Cons                                                                     |
| --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| **A. Add `!findWidgetVisible` to the command context** (recommended)                                | One condition, Monaco's own context key; fixes every editor that uses the wrapper | Other widgets that close on Escape need their own keys if they appear    |
| B. Also add `!renameInputVisible`, `!parameterHintsVisible`, `!editorHoverVisible` and similar keys | Escape always closes the innermost Monaco UI first                                | Longer condition; most of these widgets never appear in a read-only view |

**Implemented fallback.** The real bubbling trial was rejected because plain Escape failed in
Collection View JSON results, so 0027 activated 0020 option B. mai-code-2 workers added editor-ID
checks so each widget-aware command avoids the shared keybinding collision. Advisor
claude-opus-5.5 finally approved the implementation at 85% confidence. Collection View JSON plain
Escape now returns focus to **Select view type**; the standalone editor keeps its toolbar
destination. Tab behavior is unchanged in the implementation. 47 focused tests passed with one new JSON callback
test. L2 dismissed Find/suggest/snippet before plain Escape and preserved the final scoped Filter
callback around JSON use. These browser observations are not the real retest. The operator later
confirmed the real fallback retest passed: the first Escape closed Find or suggestion, or exited
snippet mode, without leaving the editor; a later plain Escape with no widget open focused
**Select view type** from JSON and left the query editor, and focused the toolbar from standalone edit.

### F8 - Tree View ignores the query sort

**Status: Done — commit `14d996752` (2026-12-08). The operator approved the additive export after
the package API gate; mai-code-2 implemented it, advisor planning identified the shared comparator,
and the leader verified exact ordering with high confidence from tests.**

**Report.** With sort `{age: -1}`, Table shows 39, 38, 37… while Tree shows 10, 11 … 5, 50 … 9.

**Cause.** `buildTreeIndex` sorts every sibling list with `field.localeCompare`
([useTreeRows.ts:35](../../../../../src/webviews/documentdb/collectionView/components/resultsTab/useTreeRows.ts)),
including the top-level documents, whose label is the `_id` as text
([toTreeNodes.ts:35-42](../../../../../src/utils/documentGrid/toTreeNodes.ts)). Array elements
(`arr[0]`, `arr[1]`, `arr[10]`, `arr[2]`…) are reordered too. This is a regression from WI-9
(`59281cdbf`); v1.1.0 did not sort the tree.

**Decided ([0023](../decisions.md#0023---tree-view-orders-fields-like-the-table)): option B, same order as the Table.** The operator: B "sounds more user
friendly", and "json view can be seen as the 'raw view' anyway". Implemented: the schema analyzer
exports `compareFieldNames` for the Table and Tree; `_id` sorts first and root/nested object fields
use the shared comparator. The Tree index no longer sorts sibling lists, so documents and arrays keep
their incoming order. Two tests were added, and the prior sorting test was updated to preserve
parent associations for the approved behavior. The ten-element expansion cap and projection behavior
are unchanged.

**How the Table orders data today**
([toTablePage.ts:134-189](../../../../../src/utils/documentGrid/toTablePage.ts)):

- **Rows:** one per document, in the order the query returns them, so the query sort is honored.
  This is the behavior the Tree lost.
- **Columns, normal query:** from the collection's accumulated schema, alphabetical with `_id`
  first (`getPropertyNamesAtLevel`, SchemaAnalyzer.ts:566-581).
- **Columns, projected query:** projection header hints first, then fields in the order they first
  appear in the returned documents, with `_id` first.

So the Table follows database order for documents, and sorts field names. The Tree today sorts
both.

| Option                                                                                                                     | Pros                                                                                     | Cons                                                                                                                                 |
| -------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| A. Database order for everything (decision 0018 as recorded)                                                               | Matches the JSON view, the Document Editor and v1.1.0; smallest change (remove the sort) | Tree field order differs from Table column order                                                                                     |
| B. Same as the Table: documents in query order, array elements in index order, object fields alphabetical with `_id` first | Table and Tree show fields in the same order; the query sort is honored either way       | Tree and JSON view differ on field order; a field order the user designed (for example, key fields first) is not visible in the Tree |

Both fix the reported bug (document order) and the array reordering. They differ only in how
fields inside one document are ordered.

**Superseded proposal (0018): show everything in database order.** `toTreeNodes` already emits each parent's
children in order (page order for documents, `Object.entries` order for fields, index order for
array elements), and `buildTreeIndex` groups them without reordering. The fix is to remove the
sort, update [design.md](../design.md) ("sorts siblings by field name"), and add a test with a
descending sort and an array of more than ten elements.

| Pros                                                                  | Cons                                                                                     |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Matches the query sort, v1.1.0, the JSON view and the Document Editor | Tree field order differs from Table column order, which is alphabetical with `_id` first |
| Smallest possible change: one line removed, no new state              | Wide documents are harder to scan by name                                                |
| Array elements keep their index order                                 |                                                                                          |

Limit: "database order" means the order js-bson produces. JavaScript objects list integer-like
keys (`"2"`, `"10"`) first in ascending order, so stored `z, 10, a, 2` appears as `2, 10, z, a`.
The JSON view and Document Editor have the same limit today; fixing it needs ordered decoding of
every document and is out of scope.

### F9 - Shift+F10 on a column header on macOS

**Status: Done (2026-12-08), commit `408ca5133`; real macOS Shift+F10 check pending.**

**Report.** Right-click and Shift+F10 on cells work; Shift+F10 on a header opens nothing.

**Cause.** The keyboard menu bridge only handles `[role="gridcell"][data-vscode-context]`
([useCollectionViewColumnHeaderActions.ts:115-147](../../../../../src/webviews/documentdb/collectionView/components/resultsTab/useCollectionViewColumnHeaderActions.ts)).
Headers rely on the browser turning Shift+F10 into a `contextmenu` event, which Chromium does on
Windows and Linux but not on macOS. Headers also get `data-vscode-context` only inside the
`contextmenu` handler (lines 101-107), so without that event nothing opens.

**Decided: option A** ([0020](../decisions.md#0020---user-feedback-review-outcomes)).

**Options.**

| Option                                                                                                                                                                     | Pros                                                                                                                                                                                  | Cons                                                                                                                          |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| **A. Let the bridge also accept a focused `[role="columnheader"]`, without requiring the attribute, and dispatch the synthetic `contextmenu` at the header** (recommended) | Same mechanism as cells, on every OS. The capture-phase listener fills in the header context before VS Code reads it; `preventDefault` prevents a duplicate menu on Windows and Linux | Needs a header test, since today's tests cover cells only (CollectionView.test.tsx:613, DataViewPanelTree.focus.test.tsx:222) |
| B. Add header actions (sort, resize) as toolbar or keyboard commands instead of a menu                                                                                     | Works without context menus                                                                                                                                                           | Duplicates the menu; a larger UX change than the bug calls for                                                                |

### F11 - Document Editor Collapse all with `{"a": {` on line 1

**Status: Done (2026-12-08), commit `9212c1ab1`.**

**Cause.** [jsonFolding.ts](../../../../../src/webviews/components/jsonFolding.ts) keeps one range
per start line, the innermost, because Monaco keeps one region per start line. The inner object
closes first and claims line 0 at depth 1; the root range is then skipped. Collapse all selects
depth-0 ranges only, finds none, and does nothing. The editor's own text always puts the root `{`
on its own line, so this only happens after a user types or pastes such text.

**Current decision ([0026](../decisions.md#0026---one-fold-range-can-serve-both-collapse-commands)):**
keep one physical range but allow the shared start line to be both a document and a nested-field
target. The original option A below would remove a working nested target by overwriting its depth.
With a later multiline sibling, check that Collapse all targets the first line and Collapse nested
fields still targets both.

**Original options.**

| Option                                                                  | Pros                                                                                         | Cons                                                                                                                         |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| **A. Record the smallest depth seen for each start line** (recommended) | Collapse all folds the region Monaco has on that line instead of doing nothing; small change | On that line Monaco only has the inner region, so Collapse all folds `"a"`'s contents, not the whole document                |
| B. Keep the outermost range per shared start line                       | Collapse all hides the whole document                                                        | Margin arrows would then fold the outer range, unlike VS Code's JSON folding, which the current comment deliberately matches |
| C. Leave as is                                                          | No change                                                                                    | A visible no-op on a button                                                                                                  |

### F12 - Tree double-click toggles twice

**Status: Done (2026-12-08), commit `3e5869526`; manual real-Tree check pending.**

**Cause.** `onCellClick` toggles on every primary click
([DataViewPanelTree.tsx:254-262](../../../../../src/webviews/documentdb/collectionView/components/resultsTab/DataViewPanelTree.tsx)).
A double-click delivers two clicks, so the row ends where it started.

**Decided: option A** ([0020](../decisions.md#0020---user-feedback-review-outcomes)).

**Options.**

| Option                                                                           | Pros                                                            | Cons                                                                                       |
| -------------------------------------------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| **A. Ignore clicks with `event.detail > 1`** (recommended)                       | One condition; a double-click toggles once, like a single click | A deliberate fast second click on the same row within the double-click interval is ignored |
| B. Toggle only from the expander icon and the keyboard, not the whole Field cell | No accidental toggles while selecting text                      | Smaller target; changes behavior testers confirmed as working                              |

### F13 - Deep breadcrumbs overflow the webview

**Status: Done (2026-12-08), commit `140998539`.**

**Cause.** [ToolbarTableNavigation.tsx](../../../../../src/webviews/documentdb/collectionView/components/toolbar/ToolbarTableNavigation.tsx)
renders every segment with no overflow, truncation or wrapping.

**Decided: fixed-count option A** ([0028](../decisions.md#0028---fixed-count-table-breadcrumbs)).
Short paths stay visible. Deep paths show Root, a menu of intermediate levels, and the current
level. Keep navigation keyed by depth and allow a long label to ellipsize. Accept unused space
on wide panes rather than adding a resize observer; verify a single long name on a narrow pane
as well as a deep path with repeated names.

**Options.**

| Option                                                                                                                                        | Pros                                                                                                        | Cons                                                                                         |
| --------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| **A. Fluent `partitionBreadcrumbItems` with an overflow menu for the middle segments** (recommended, ships with `@fluentui/react-breadcrumb`) | Fluent's own pattern; keeps Root and the current level visible; keyboard and screen-reader support built in | More code; the overflow menu needs tests and a fixed visible-item count or width measurement |
| B. Constrain the container and scroll horizontally                                                                                            | A few lines of CSS                                                                                          | Hidden segments; horizontal scrolling in a toolbar is awkward                                |
| C. Truncate long segment names with an ellipsis and tooltip                                                                                   | Simple; helps long field names                                                                              | Many short segments still overflow; combine with A rather than replace it                    |

### F14 - Invalid dates copy as `new Date(NaN)`

**Status: Done (2026-12-08), commit `ca332890d`; scoped to Table/Tree invalid-date display and
safe shared value copy. Read-only JSON display remains open under the approved split.**

**Cause.** The shell formatter emits `new Date(${getTime()})` without checking validity
([formatGridValue.ts:61-62](../../../../../src/utils/documentGrid/formatGridValue.ts)). The date is
invalid because js-bson decodes a stored value outside the JavaScript date range (±8.64e15 ms) to
`Invalid Date`; the original int64 is lost before any of our code runs.

**Decided: option A** ([0020](../decisions.md#0020---user-feedback-review-outcomes)).

**Options.**

| Option                                                                                                                            | Pros                                                                                        | Cons                                                                                            |
| --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| **A. Fail closed: refuse to copy the value with a short message, show "Invalid Date" in cells, tree and JSON view** (recommended) | Consistent with decision 0014 (fail closed on lossy actions); never pastes a different date | The user cannot copy that cell's value                                                          |
| B. Keep `new Date(NaN)`                                                                                                           | No change; valid JavaScript                                                                 | Pastes a different value than the one stored, with nothing saying so                            |
| C. Recover the stored int64 by re-reading raw BSON for the affected document                                                      | Exact                                                                                       | Needs raw reads and a second decoder for one rare case; far more code than the problem warrants |

### F15 - Document Editor tab title shows canonical EJSON

**Status: Done (2026-12-08), commit `bcedd6a3d`; manual title check pending.**

**Report.** The title reads `qa/people/{"$numberInt":"39"}`.

**Cause.** The title uses the document id key directly
([documentsViewController.ts:42](../../../../../src/webviews/documentdb/documentView/documentsViewController.ts),
[documentsViewRouter.ts:220](../../../../../src/webviews/documentdb/documentView/documentsViewRouter.ts)).
That key is canonical EJSON, as it was in v1.1.0 (`toSlickGridTable.ts:51`); an ObjectId has
always shown as `{"$oid":"…"}`. The key is correct for lookups; only the title is affected.

**Decided: option A** ([0020](../decisions.md#0020---user-feedback-review-outcomes)).

**Options.**

| Option                                                                                                                                                                                       | Pros                                                                 | Cons                                                                           |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| **A. One `formatDocumentIdForTitle` helper used in both places: ObjectId as hex, strings quoted, numbers plain, others compact relaxed EJSON, truncated around 40 characters** (recommended) | Readable; keeps strings and numbers distinguishable (`"39"` vs `39`) | `Int32(39)` and `Long(39)` look the same in a title, which is acceptable there |
| B. Hex for ObjectId only, canonical EJSON otherwise                                                                                                                                          | Smallest change; covers the most common id type                      | Numeric and composite ids keep the raw form the tester reported                |

A webview panel title has no tooltip, so a truncated id cannot be expanded in the tab; the full id
is visible in the editor.

## Implementation scope and proposed follow-up

The operator's rule for this review: choose the smallest fix that delivers the recorded
behavior and can be verified at the affected boundary. When a change needs a wider matrix of
checks or a redesign across consumers, split that work into a dedicated future-work issue.
Do not drop safety checks to keep a patch small. The recommendations below distinguish what
can ship independently from what would still be unfixed.

### Better fix now

- **F1 first:** fix creation and lookup together in the schema analyzer, at root and nested
  paths. A copy workaround would leave the shared extension host affected. One helper and
  reserved-name regressions are sufficient; no schema-format change. Backport candidate.
- **F2 + F3:** share the two execute triggers and commit the root breadcrumb with the successful
  root page, not with the Find acknowledgement. A failed Find also invalidates the
  [webview request](../../../../../src/webviews/documentdb/collectionView/CollectionView.tsx)
  and the [host copy page](../../../../../src/documentdb/ClusterSession.ts); a breadcrumb-only
  fix is not F2. Use the existing page/request checks. From a nested result, fail a Find,
  copy a value, then step back out. Both triggers must return to Root on success; pagination
  must not. **Stop if** this requires redesigning cache ownership across queries, reconnects
  or tabs. Split off **“Retain the last usable Collection View page after a failed Find”**;
  only ship the trigger consistency independently if it introduces no regression. Keep F2
  open and stale-page actions disabled until the retained page is verifiably safe.
- **F4:** select the real embedded-document entry for child traversal in both step-in and
  autocomplete. In autocomplete, still report the dominant type normally; test that children
  are found even when DBRef dominates. No general schema merging.
- **F8:** sort object fields at creation and preserve incoming sibling order in the Tree index.
  Keep the existing ten-element expansion limit. Test descending documents, unsorted fields
  and an expandable array; use `[2]` and `[10]` as synthetic siblings in the index test.
  An eleven-element array in the UI is **not** an ordering test: it has no rendered children.
  Do not add projection-aware Tree ordering.
- **F9, F12:** extend the existing keyboard menu bridge to focused headers (one menu, not two);
  ignore repeated clicks in the existing Field-cell toggle (a double-click toggles once).
  No new commands, timers or interaction model.
- **F14:** refuse lossy grid value copy at the shared formatting boundary, even when the
  selected value is a parent containing an invalid date. Show “Invalid Date” in the Table,
  Tree and read-only JSON view; keep valid siblings and label copy working. Verify a direct
  date, its parent and a valid sibling. No raw read or second decoder. If full JSON display
  needs the renderer below, ship the safe copy fix independently and leave that display item
  open rather than emitting a made-up date.
- **F15 and type badges:** use the same title-only helper on open and save. Format Long IDs
  without converting to a JS number; the truncated label never becomes the lookup key.
  Use the agreed badges and visual-only hover text without adding a Tab stop or announcing
  the type twice. The glyphs can ship independently; they cannot correct F10's source type.

### Smaller fix now; dedicated BSON issue

**Proposed future-work issue (recorded here only; not filed): “Preserve stored BSON types
across Collection View reads, JSON rendering and value copy” (F5 + F10).** Keep the hybrid
format from 0019. Changing `promoteValues` is one option on one read, but its result feeds
Table, Tree, JSON, shell copy, schema inference and action IDs. Checking that combination
belongs in one dedicated issue, not in this feedback patch.

- **Now:** take the independent F14 guard and presentation changes above. Do not infer a
  stored type from an already promoted JS number or claim F5/F10 are fixed by new badges.
- **In the issue:** switch Collection View reads to unpromoted values and reuse hybrid numeric
  formatting, not the editor's permission to edit. A valid literal object resembling an EJSON
  wrapper must still display without making the whole results page fail. Keep unsafe edits
  refused; do not fall back to plain `JSON.stringify` for an entire document.
- **Done when:** one mixed page distinguishes Int32, integral Double and Long in Table/Tree
  and schema inference; JSON and shell copy retain a Long above 2^53 exactly; MinKey/MaxKey,
  non-finite numbers and literal wrapper-shaped objects remain visible. Exact action IDs and
  existing unsafe-ID refusals must survive the read change. Include F14's JSON display check
  here if it could not ship separately.
- **Not this issue:** choosing formats is already [#1182](https://github.com/microsoft/vscode-documentdb/issues/1182);
  preserving original BSON for editing and restoring unsafe action IDs is
  [#1186](https://github.com/microsoft/vscode-documentdb/issues/1186). Neither is required
  for the targeted feedback fixes.

## Original recommended order (superseded by the implementation scope above)

1. **F1**: it reaches v1.1.0, breaks copy for the rest of the window, and affects other extensions
   in the same host. Backport candidate.
2. **F2 + F3**, **F4**, **F8**: small, contained fixes for wrong or stuck results. F8's document
   and array order can ship before the field-order question is settled.
3. **F10 + F5**: the Collection View follow-up to PR #1184. Largest change; plan it as one piece
   of work, together with the #1182 scope update.
4. **F9**, **F7**, **F6**, **F11**, **F12**: keyboard, accessibility and folding fixes.
5. **F13**, **F14**, **F15**: polish.

## Follow-ups

- Done: [#1182](https://github.com/microsoft/vscode-documentdb/issues/1182#issuecomment-7510772890)
  now covers the Collection View JSON view and copy formats (F5 + F10 decision).
- Draft/no AI pre-review. Case 2 evidence: ordered `l10n` PASS, `prettier-fix` PASS,
  `l10n:check` PASS, `lint` initially FAIL then PASS, `build` PASS,
  `typecheck:tests` PASS, Vitest initially reported 4 stale Tree ordering failures then
  PASS 493/493 files with 11,395 passed and 1 skipped, and `package` PASS. Only the lint
  rerun and full Vitest rerun ran on `f2cb8e013`. Generated commits:
  `fe04a2295`, `3680a6ff7`.
- Consolidated manual test status:
  - Start **Local F5 Default: Launch Extension (Vite)**.
  - WI-13: code complete at `a15ad8528`; operator real fallback retest passed. Its first Escape
    closed Find or suggestion, or exited snippet mode, without leaving the editor. A later plain
    Escape with no widget open focused **Select view type** from JSON and left the query editor;
    standalone edit focused the toolbar. 0027 activated 0020 option B. The earlier bubbling trial
    was rejected; it was not the passing real retest. Tab behavior is unchanged in the implementation.
  - WI-11: the real-workbench large-page test was not done and the gap was accepted; L2 evidence
    remains in the WI-11 section.
  - WI-5: macOS Shift+F10 on a header opens one menu.
  - WI-12: tested in the real workbench on 2026-12-08; no failure was reported.
  - WI-3: real-workbench failed-Find verification kept position and breadcrumbs; value copy,
    step-out and retry were not reported.
  - WI-6: real-Tree double-click opens or closes exactly once.
  - WI-9: real hover and accessibility behavior.
  - WI-8: ObjectId exact hex, Long exact, and quoted-string document titles.
  - macOS Cmd+Option+[ / ] folding shortcuts.
