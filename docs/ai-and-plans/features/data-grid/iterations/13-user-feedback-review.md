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
  - src/webviews/documentdb/documentView/documentsViewController.ts
  - src/webviews/documentdb/documentView/documentsViewRouter.ts
---

# User feedback review: Collection View grid, JSON view and Document Editor

## Scope

Two rounds of manual testing feedback, received on 2026-12-08, assessed against `main` at
[36ee81e16](https://github.com/microsoft/vscode-documentdb/commit/36ee81e16) (PR #1184 merged;
its tree matches the reviewed PR head `66b21c357` exactly). Every finding was traced in code.
Finding 1 was also reproduced in Node with the real schema analyzer, js-bson and Zod.

Nothing here is fixed yet. Line references are to `36ee81e16`.

### What testers confirmed working

- Copy formats, value round-trips, stepping in and out of empty objects, 40-level nesting.
- macOS: Table and Tree navigation (Enter, Backspace, double-click, Level Up, breadcrumb, mouse
  Back), Cmd+C and context-menu copy in every Copy As format, and JSON / Document Editor folding
  from the toolbar buttons and margin arrows.

### Not tested

- Cmd+Option+[ / ] fold shortcuts on macOS. Code reading cannot settle whether VS Code consumes
  them before Monaco inside the webview; this needs a manual check.

## Summary

| #   | Finding                                                                  | Severity | Origin                   |
| --- | ------------------------------------------------------------------------ | -------- | ------------------------ |
| F1  | `__proto__` field pollutes `Object.prototype`; reserved names fail query | High     | Pre-existing (v1.1.0)    |
| F2  | Failed query while stepped in desyncs breadcrumb and grid                | Medium   | New grid                 |
| F3  | Find Query resets path to root, Cmd/Ctrl+Enter does not                  | Low      | New grid                 |
| F4  | Step-in shows only `_id` when an earlier doc held a DBRef                | Medium   | Pre-existing analyzer    |
| F5  | JSON view loses BSON types (Long, MinKey/MaxKey, Infinity, bad dates)    | Medium   | Pre-existing             |
| F6  | Collapse nested fields folds whole documents past 5000 regions           | Low      | New (#1181)              |
| F7  | Escape does not close the JSON view find widget                          | Low      | Shared Monaco wrapper    |
| F8  | Tree View ignores query sort and reorders array elements                 | Medium   | Regression (WI-9)        |
| F9  | Shift+F10 on a column header opens no menu on macOS                      | Low      | New grid (accessibility) |
| F10 | Int32 and small Long show a "Double" badge                               | Low      | Pre-existing             |
| F11 | Document Editor Collapse all is a no-op when `{"a": {` is on line 1      | Low      | New (#1181)              |
| F12 | Tree double-click toggles twice                                          | Low      | New grid                 |
| F13 | Deep breadcrumbs overflow the webview                                    | Low      | New grid                 |
| F14 | Invalid dates copy as `new Date(NaN)`                                    | Low      | New copy formatter       |
| F15 | Document Editor tab title shows raw canonical EJSON id                   | Cosmetic | Pre-existing (v1.1.0)    |

## Findings

### F1 - `__proto__` and reserved field names in the schema analyzer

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

**Reproduction.** Real `SchemaAnalyzer` on `BSON.deserialize` output: all three names fail the
analysis, `Object.prototype` gains `x-occurrence`, and the copy schema's first `safeParse` throws
`Cannot read properties of undefined (reading 'values')`. With a copy parsed first, it succeeds.

**Wider impact.** The extension host is shared by all extensions, so any code that iterates
inherited keys in that window is exposed, not only copy. The same code ships in v1.1.0.

**Suggested fix.** Use own-key checks (`Object.hasOwn`) for property-map lookups at line 152 and
in `getSchemaAtPath` (line 544), and write keys with `Object.defineProperty`. Plain assignment of a
nested `__proto__` key sets the prototype instead of adding a field. A null-prototype `properties`
map alone is not enough, because `clone()` uses `structuredClone`, which restores the normal
prototype. Add tests for all four names. Backport candidate.

### F2 - Failed query while stepped in

**Report.** A failed query while stepped into a nested field resets the breadcrumb to Root, but
the grid keeps the nested columns. Copy, Enter and Backspace do nothing until the next query.

**Cause.** The table-page error path
([CollectionView.tsx:563-576](../../../../../src/webviews/documentdb/collectionView/CollectionView.tsx))
marks the load failed but leaves the path and the cached page out of sync. The grid keeps
rendering the old nested page
([DataViewPanelTable.tsx:237](../../../../../src/webviews/documentdb/collectionView/components/resultsTab/DataViewPanelTable.tsx)).

- Copy is withheld because `isCurrentTablePage` requires the page path to equal the current path
  (CollectionView.tsx:316).
- Backspace requires a non-root path (CollectionView.tsx:1159), so it is a no-op at Root.

**Suggested fix.** On failure, either keep the path with the cached nested page, or reset the path
and clear the page together. Never leave them disagreeing.

### F3 - Find Query and Cmd/Ctrl+Enter disagree on path reset

**Cause.** The Find Query button sets `currentPath: []`
([CollectionQueryActionBar.tsx:66-77](../../../../../src/webviews/documentdb/collectionView/components/toolbar/CollectionQueryActionBar.tsx)).
Cmd/Ctrl+Enter goes through `onExecuteRequest`
([QueryEditor.tsx:583-590](../../../../../src/webviews/documentdb/collectionView/components/queryEditor/QueryEditor.tsx))
to a handler that does not reset it (CollectionView.tsx:1355-1380).

No recorded decision covers path reset on re-query. The explicit reset on the button suggests root
is intended. **Suggested fix:** route both triggers through one execute function. Fix with F2.

### F4 - DBRef in an earlier document hides object fields on step-in

**Cause.** `BSONTypes.toJSONType(DBRef)` is `'object'`. `getSchemaAtPath` picks the first `anyOf`
entry whose JSON `type` is `'object'`
([SchemaAnalyzer.ts:550](../../../../../packages/documentdb-js-schema-analyzer/src/SchemaAnalyzer.ts)).
That is the DBRef entry, which has no `properties`, so `getPropertyNamesAtLevel` returns no headers
and only `_id` appears. CodeWithScope and Map are affected the same way. The schema store
accumulates per collection, so the DBRef can come from an earlier query.

**Suggested fix.** Match `'x-bsonType' === 'object'`, or merge the properties of every object-like
entry.

### F5 - JSON view loses BSON types

**Report.** Long above 2^53 shows as `{high,low,unsigned}`; MinKey/MaxKey as `{}`; Infinity and
out-of-range dates as `null`.

**Cause.** The JSON view uses plain `JSON.stringify(doc, null, 4)`
([ClusterSession.ts:444](../../../../../src/documentdb/ClusterSession.ts)). The Document Editor uses
the hybrid Extended JSON serializer from PR #1184
([documentEjson.ts](../../../../../src/webviews/documentdb/documentView/documentEjson.ts)).

- Long: its enumerable `high`, `low`, `unsigned` fields serialize as a plain object. Values that fit
  in 53 bits never reach this path because the driver promotes them to numbers (see F10).
- MinKey/MaxKey: no enumerable data fields, so `{}`.
- Infinity: `JSON.stringify` writes non-finite numbers as `null`.
- Invalid date: `Date.prototype.toJSON` returns `null`.

**Suggested fix.** Reuse the Document Editor serialization for the JSON view. Decide together with
F10.

### F6 - Collapse nested fields at page size 500

**Report.** Later documents fold whole instead of folding their nested fields.

**Cause.** No `foldingMaximumRegions` is set, so Monaco's default of 5000 applies. Past the cap,
`RangesCollector` keeps every shallower level and drops later ranges at the cut-off depth
(`syntaxRangeProvider.js:105-121`).
[useJsonFolding.ts](../../../../../src/webviews/components/useJsonFolding.ts) then calls
`editor.fold({ selectionLines })`. For a dropped depth-1 line, `getRegionAtLine` returns the
enclosing region, which is the whole document.

**Suggested fix.** Raise `foldingMaximumRegions` for the JSON view, or skip fold targets whose
start line has no region of its own.

### F7 - Escape does not close the find widget

**Cause.** The shared Monaco wrapper registers an Escape command when `onEscapeEditor` is set,
guarded only by `!suggestWidgetVisible && !inSnippetMode`
([MonacoEditor.tsx:78-92](../../../../../src/webviews/components/MonacoEditor.tsx)). The JSON
panel sets that callback
([DataViewPanelJSON.tsx:91-96](../../../../../src/webviews/documentdb/collectionView/components/resultsTab/DataViewPanelJSON.tsx)),
so the command takes Escape before the find widget.

**Suggested fix.** Add `!findWidgetVisible` to the command context.

### F8 - Tree View ignores the query sort

**Report.** With sort `{age: -1}`, Table shows 39, 38, 37… while Tree shows 10, 11 … 5, 50 … 9.

**Cause.** `buildTreeIndex` sorts every sibling list with `field.localeCompare`
([useTreeRows.ts:35](../../../../../src/webviews/documentdb/collectionView/components/resultsTab/useTreeRows.ts)),
including the top-level documents, whose label is the `_id` as text
([toTreeNodes.ts:35-42](../../../../../src/utils/documentGrid/toTreeNodes.ts)).

- Not reported, same cause: array elements are labelled `arr[0]`, `arr[1]`, `arr[10]`, `arr[2]`…
  and are reordered too.
- Regression: introduced with WI-9 (`59281cdbf`); v1.1.0 did not sort the tree.
  [design.md](../design.md) says `useTreeRows` "sorts siblings by field name". Reordering the page
  or array elements contradicts the query sort and stored array order.

**Suggested fix.** Keep page order for the top-level documents and stored order for array
elements; sort only object fields by name, matching the Table's alphabetical columns with `_id`
first. `localeCompare(..., { numeric: true })` would hide the symptom but still ignore the query
sort.

### F9 - Shift+F10 on a column header on macOS

**Report.** Right-click and Shift+F10 on cells work; Shift+F10 on a header opens nothing.

**Cause.** The keyboard menu bridge only handles `[role="gridcell"][data-vscode-context]`
([useCollectionViewColumnHeaderActions.ts:115-147](../../../../../src/webviews/documentdb/collectionView/components/resultsTab/useCollectionViewColumnHeaderActions.ts)).
Headers rely on the browser turning Shift+F10 into a `contextmenu` event, which Chromium does on
Windows and Linux but not on macOS. Headers also get `data-vscode-context` only inside the
`contextmenu` handler (lines 101-107), so without that event nothing opens.

**Suggested fix.** Accept a focused `[role="columnheader"]` in the key handler without requiring
the attribute, and dispatch the synthetic `contextmenu` at the header. The capture-phase listener
fills in the context before VS Code's bridge reads it; `preventDefault` prevents a duplicate menu
on Windows and Linux. Existing tests cover only body cells (CollectionView.test.tsx:613,
DataViewPanelTree.focus.test.tsx:222); add a header case.

### F10 - Int32 and small Long show a "Double" badge

**Cause.** The Collection View query sets `bsonRegExp: true` but keeps the driver default
`promoteValues` / `promoteLongs`
([ClustersClient.ts:1596](../../../../../src/documentdb/ClustersClient.ts)). Int32 and Long values
that fit in 53 bits arrive as JS numbers, and `BSONTypes.inferType` maps every `number` to `Double`
([BSONTypes.ts:178](../../../../../packages/documentdb-js-schema-analyzer/src/BSONTypes.ts)).
PR #1184 fixed this only for Document View reads (`promoteValues: false`, ClustersClient.ts:1852).

**Suggested fix.** Set `promoteValues: false` for Collection View reads. This touches the most
code: table, tree, JSON view, copy and the schema store all start seeing `Int32` / `Double` / `Long`
wrappers. Scope it together with F5.

### F11 - Document Editor Collapse all with `{"a": {` on line 1

**Cause.** [jsonFolding.ts](../../../../../src/webviews/components/jsonFolding.ts) keeps one range
per start line, the innermost, because Monaco keeps one region per start line. The inner object
closes first and claims line 0 at depth 1; the root range is then skipped. Collapse all selects
depth-0 ranges only, finds none, and does nothing.

**Suggested fix.** Record the smallest depth seen for each start line, so a shared line still
counts as a depth-0 target.

### F12 - Tree double-click toggles twice

**Cause.** `onCellClick` toggles on every primary click
([DataViewPanelTree.tsx:254-262](../../../../../src/webviews/documentdb/collectionView/components/resultsTab/DataViewPanelTree.tsx)).
A double-click delivers two clicks, so the row ends where it started.

**Suggested fix.** Ignore clicks with `event.detail > 1`.

### F13 - Deep breadcrumbs overflow the webview

**Cause.** [ToolbarTableNavigation.tsx](../../../../../src/webviews/documentdb/collectionView/components/toolbar/ToolbarTableNavigation.tsx)
renders every segment with no overflow, truncation or wrapping.

**Suggested fix.** Collapse middle segments into an overflow menu, or constrain the container and
scroll horizontally.

### F14 - Invalid dates copy as `new Date(NaN)`

**Cause.** The shell formatter emits `new Date(${getTime()})` without checking validity
([formatGridValue.ts:61-62](../../../../../src/utils/documentGrid/formatGridValue.ts)).

**Suggested fix.** Detect invalid dates and choose a deliberate representation.

### F15 - Document Editor tab title shows canonical EJSON

**Report.** The title reads `qa/people/{"$numberInt":"39"}`.

**Cause.** The title uses the document id key directly
([documentsViewController.ts:42](../../../../../src/webviews/documentdb/documentView/documentsViewController.ts),
[documentsViewRouter.ts:220](../../../../../src/webviews/documentdb/documentView/documentsViewRouter.ts)).
That key is canonical EJSON, as it was in v1.1.0 (`toSlickGridTable.ts:51`); an ObjectId has
always shown as `{"$oid":"…"}`. The key is correct for lookups; only the title is affected.

**Suggested fix.** Use a separate display label in both places (plain value, ObjectId hex) and
shorten long ids.

## Recommended order

1. **F1** first: it reaches v1.1.0, breaks copy for the rest of the window, and affects other
   extensions in the same host. Backport candidate.
2. **F2 + F3**, **F4**, **F8**: small, contained fixes for wrong or stuck results.
3. **F10 + F5**: a follow-up to PR #1184 that applies its numeric-type handling to the Collection
   View. Largest change; plan it separately.
4. **F9**, **F7**, **F6**, **F11**, **F12**: keyboard, accessibility and folding fixes.
5. **F13**, **F14**, **F15**: polish.

## Open questions for the operator

- F8: should Tree View sort object fields by name at all, or show stored field order as v1.1.0 did?
- F10 / F5: should the JSON view show the Document Editor's hybrid Extended JSON, or keep a
  plain-JSON look with only the lossy cases fixed?
