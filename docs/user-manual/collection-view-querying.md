---
title: 'Querying in Collection View'
parent: 'Querying'
nav_order: 1
---

# Collection View: Querying

The **Collection View** is the visual query interface for DocumentDB and MongoDB API databases. It provides three query editors (filter, project, sort) that let you build `find` queries with context-aware autocompletion, hover documentation, and real-time validation.

Use **Table** to compare fields across documents, **Tree** to expand one document in place, or
**JSON** to read the result as text. New collection tabs use the last layout you chose, even
after restarting VS Code. The first tab defaults to Table if you haven't chosen a layout yet.
Changing the layout does not switch other open tabs and does not require a setting.

## Opening the Collection View

There are several ways to open a collection in the Collection View:

1. **Double-click** the **Documents** node under a collection in the tree view.
2. **Click the inline button**: Each collection node in the tree view has an inline action button (the leftmost icon) that opens the Collection View directly.
3. **From the Interactive Shell**: Click the `↗ Collection View` link that appears after query results.
4. **From the Query Playground**: Use the CodeLens link or **Query Playground: Open Block in Collection View** from the Command Palette on a compatible query block in a connected playground.

<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="images/inline-action-buttons_dark.png"><img src="images/inline-action-buttons.png" alt="Inline action buttons on a collection node: Open Collection View, New Query Playground, Open Interactive Shell" width="800" style="max-width:100%;height:auto;"></picture></p>

The three inline icons next to each collection node are (from left to right): **Open Collection View**, **New Query Playground**, and **Open Interactive Shell**.

**Table of Contents**

- [The Three Query Editors](#the-three-query-editors)
- [Writing Filter Queries](#writing-filter-queries)
- [Writing Projections](#writing-projections)
- [Writing Sort Expressions](#writing-sort-expressions)
- [Skip, Limit, and Page Size](#skip-limit-and-page-size)
- [Autocompletion](#autocompletion)
  - [Field Name Suggestions](#field-name-suggestions)
  - [Field Types and Type-Aware Suggestions](#field-types-and-type-aware-suggestions)
  - [Context-Sensitive Completions](#context-sensitive-completions)
  - [Project and Sort Value Completions](#project-and-sort-value-completions)
- [Hover Documentation](#hover-documentation)
- [Real-Time Validation](#real-time-validation)
- [Relaxed Query Syntax](#relaxed-query-syntax)
- [Navigating Nested Results](#navigating-nested-results)
- [Selecting Documents for View, Edit, or Delete](#selecting-documents-for-view-edit-or-delete)
  - [Saving Numbers in Document View](#saving-numbers-in-document-view)
- [Copy a Table or Tree cell](#copy-a-table-or-tree-cell)
- [Results Column Widths](#results-column-widths)
- [Navigating to Other Features](#navigating-to-other-features)

## The Three Query Editors

Start with **Filter**. Select **Enhanced Query Configuration** (the gear beside the filter) to
show **Project**, **Sort**, **Skip**, and **Limit**. Use these three editors for query expressions:

| Editor      | Purpose                                   | Example                                  |
| ----------- | ----------------------------------------- | ---------------------------------------- |
| **Filter**  | Select which documents to return          | `{ status: "active", age: { $gt: 25 } }` |
| **Project** | Choose which fields to include or exclude | `{ name: 1, email: 1, _id: 0 }`          |
| **Sort**    | Control the order of results              | `{ createdAt: -1 }`                      |

Together, these editors produce a query equivalent to:

```javascript
db.collection.find(filter, project).sort(sort);
```

Each editor provides its own autocompletion behavior tailored to what you're writing: the filter editor suggests operators and value patterns, the project editor suggests `1` (include) and `0` (exclude), and the sort editor suggests `1` (ascending) and `-1` (descending).

## Writing Filter Queries

The filter editor accepts any valid DocumentDB API query expression. You can use all query operators, BSON constructors, and JavaScript expressions:

```javascript
// Simple equality
{ status: "active" }

// Comparison operators
{ age: { $gt: 25, $lte: 65 } }

// Logical operators
{ $or: [{ status: "active" }, { role: "admin" }] }

// Regular expressions
{ email: { $regex: /\.com$/ } }

// BSON constructors
{ _id: ObjectId("507f1f77bcf86cd799439011") }

// Date ranges
{ createdAt: { $gt: ISODate("2025-01-01"), $lt: ISODate("2025-12-31") } }
```

## Writing Projections

The project editor controls which fields appear in the results. Use `1` to include a field and `0` to exclude it:

```javascript
// Include only name and email
{ name: 1, email: 1 }

// Exclude the _id field
{ name: 1, email: 1, _id: 0 }

// Exclude large fields
{ rawData: 0, internalNotes: 0 }
```

> **Note:** You cannot mix inclusion and exclusion in the same projection, except for the `_id` field which can always be explicitly excluded.

In Table View, selected projection fields remain as columns even when no returned document contains them or the query returns no documents. Missing values are shown as unset, not as `null`. Fields actually returned on the current page also appear, including fields missing from some rows. Root `_id` stays first when returned or included by the projection. Exclusion-only projections discover columns from returned documents. Clear the projection and run the query again to restore normal column discovery.

## Writing Sort Expressions

The sort editor controls the order of returned documents. Use `1` for ascending and `-1` for descending:

```javascript
// Sort by creation date, newest first
{ createdAt: -1 }

// Sort by multiple fields
{ status: 1, createdAt: -1 }
```

## Skip, Limit, and Page Size

Use **Skip** and **Limit** to choose _which_ matches belong to the result. Use **page size** in
the results toolbar to choose how many of those matches to display at once.

- **Skip** leaves out the first _N_ matches in the query's sort order. `0` starts with the first match.
- **Limit** caps the total number of matches after Skip, across all pages. `0` means no query limit.
- **Page size** changes the number shown per page, not the query limit. Use the first, previous,
  and next page buttons to navigate. Changing page size returns you to page 1.

For example, to inspect the 21st through 45th matches, set **Sort** to `{ _id: 1 }`, **Skip**
to `20`, and **Limit** to `25`, then choose **Find Query**. With page size `10` and at least 45
matches, the three pages contain 10, 10, and 5 documents. To browse past the 45th match, raise
or clear **Limit** and run the query again. Use a unique sort key such as `_id` to break ties
when the order matters.

<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="images/query-skip-limit_dark.png"><img src="images/query-skip-limit.png" alt="Expanded query controls showing Project, Sort, Skip and Limit above the results; the separate page size selector reads 50 beside Page 1" width="800" style="max-width:100%;height:auto;"></picture></p>

## Autocompletion

The Collection View provides rich, context-aware autocompletion across all three editors. Suggestions appear automatically as you type, or you can trigger them manually with `Ctrl+Space`.

### Field Name Suggestions

As you type in any of the three editors, the extension suggests field names from your collection's actual data. Field names are discovered by analyzing documents you have already browsed or queried.

> **This analysis happens entirely locally:** the extension examines documents that are already being fetched for display, without making additional requests to your database or sending data to external services.

Each field appears with its inferred BSON type displayed next to it:

```
name        String
age         Int32
email       String
createdAt   Date
tags        Array
address     Object
```

If a field is **sparse** (not present in all documents), it is marked with a `(sparse)` indicator.

Fields with special characters in their names (dots, hyphens, spaces) are automatically quoted in the inserted text so the query remains valid.

### Field Types and Type-Aware Suggestions

The extension doesn't just know field names, it also knows their types. This knowledge powers two behaviors:

**Type-aware operator ordering**: When you type a `$` operator after a field, the completion list is sorted by relevance to that field's BSON type. For example:

- After a **number** field (`Int32`, `Double`, `Long`): comparison operators (`$gt`, `$gte`, `$lt`, `$lte`) appear first
- After a **string** field: `$regex` and `$in` are prioritized
- After a **boolean** field: `true`/`false` value suggestions appear at the top

<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="images/autocompletion-boolean-field_dark.png"><img src="images/autocompletion-boolean-field.png" alt="Autocompletion for a boolean field showing true/false values first, then comparison operators" width="800" style="max-width:100%;height:auto;"></picture></p>

In this example, the field `additionalInfo.isFamilyFriendly` is a boolean. The editor suggests `true` and `false` first, followed by comparison operators sorted by relevance. The documentation panel at the bottom describes the selected item.

**Type-aware value suggestions**: When the cursor is at a value position and the field's type is known, the editor suggests values appropriate for that type:

| Field Type                              | Suggestions                                                                 |
| --------------------------------------- | --------------------------------------------------------------------------- |
| `Boolean`                               | `true`, `false`                                                             |
| `Int32`, `Double`, `Long`, `Decimal128` | Range query snippets (`{ $gt: ..., $lt: ... }`)                             |
| `String`                                | String literal (`"..."`), regex pattern (`{ $regex: /.../ }`)               |
| `Date`                                  | `ISODate("...")`, date range snippet, relative date (`Date.now() - N days`) |
| `ObjectId`                              | `ObjectId("...")`                                                           |
| `Null`                                  | `null`                                                                      |

These type-aware suggestions appear at the top of the completion list, followed by the general operators and BSON constructors.

### Context-Sensitive Completions

The autocompletion is aware of where your cursor is within the query expression and adjusts what it suggests accordingly:

| Cursor Position                                         | What You See                                                                        |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| **At a key position** (e.g., `{ \| }`)                  | Field names and logical operators (`$and`, `$or`, `$nor`, `$not`)                   |
| **At a value position** (e.g., `{ age: \| }`)           | Type-aware suggestions, comparison operators, BSON constructors, JavaScript globals |
| **Inside an operator object** (e.g., `{ age: { \| } }`) | Comparison and query operators without outer braces                                 |
| **Inside an array** (e.g., `{ $and: [ \| ] }`)          | Same as key position (each array element is a query document)                       |

This means you see the right suggestions at the right time, instead of a flat list of everything.

### Project and Sort Value Completions

The project and sort editors have their own specialized value completions that reflect the specific values expected in each context:

**Project editor** (at a value position after a field name):

| Suggestion | Description   |
| ---------- | ------------- |
| `1`        | Include field |
| `0`        | Exclude field |

**Sort editor** (at a value position after a field name):

| Suggestion | Description |
| ---------- | ----------- |
| `1`        | Ascending   |
| `-1`       | Descending  |

These appear as the only value suggestions in their respective editors, keeping the completion list focused and unambiguous.

## Hover Documentation

Hovering over any element in the query editors provides inline documentation:

### Operators and BSON Constructors

Hover over any `$`-prefixed operator (e.g., `$gt`, `$regex`, `$elemMatch`) or BSON constructor (e.g., `ObjectId`, `ISODate`, `NumberDecimal`) to see:

- **A description** of what it does
- **A link** to the official DocumentDB API documentation page

### Field Names

Hover over a field name to see:

- **The field name** with an indication if it is sparse
- **The inferred BSON type(s)**: if a field holds different types across documents (e.g., some documents have a `String`, others an `Int32`), all observed types are listed

## Real-Time Validation

The editors validate your query as you type:

- **Syntax errors** are highlighted with red squiggles when the expression cannot be parsed (e.g., missing closing braces, invalid JavaScript syntax).
- **Near-miss typo warnings** appear as yellow squiggles when you type something close to a known BSON constructor or JavaScript global. For example, typing `ObjctId()` produces a "Did you mean `ObjectId`?" warning. This uses Levenshtein distance matching, so small typos are caught even if the misspelling is technically valid JavaScript.

Validation runs with a short debounce (300ms) so it doesn't interfere with your typing.

## Relaxed Query Syntax

The Collection View editors accept relaxed JavaScript expression syntax, not just strict JSON. This means you can write queries naturally:

| Syntax                          | Example                             | Supported? |
| ------------------------------- | ----------------------------------- | :--------: |
| Unquoted keys                   | `{ name: "Alice" }`                 |    Yes     |
| Single-quoted strings           | `{ status: 'active' }`              |    Yes     |
| Double-quoted keys (JSON-style) | `{ "name": "Alice" }`               |    Yes     |
| BSON constructors               | `ObjectId("...")`, `ISODate("...")` |    Yes     |
| JavaScript expressions          | `Date.now()`, `Math.min(a, b)`      |    Yes     |
| Regex literals                  | `{ email: /\.com$/ }`               |    Yes     |
| Comments                        | `{ /* filter */ name: "Alice" }`    |    Yes     |

This is a significant improvement over earlier versions of the extension, which required strict JSON and didn't support BSON constructors or unquoted keys.

## Navigating Nested Results

In **Table View**, focus an object cell and press **Enter**, or double-click the cell, to step into
that field. After **Enter**, focus moves to the first column of the same document row, so you can continue
with the arrow keys or press **Space** to select that row. To return one level, press
**Backspace** on a cell or column header in a nested table, or use **Level Up**. After
**Backspace** from a cell, focus returns to the object cell in the same document if available,
or to another cell in the grid. From a column header, focus stays in the header row. Activate an
ancestor breadcrumb to jump back to it, or choose **Root Level** to return to the document root.
If your mouse has a **Back** button, press it inside the nested Table results to go up one level.
It does not change result pages or navigate back through VS Code.

On deep paths, the breadcrumb shows Root, an ellipsis menu for intermediate levels, and the current
level. Open the ellipsis menu to jump to an exact parent level; long or repeated field names are
distinguishable by depth.
The help beside the navigation controls describes the breadcrumb and Level Up actions.
Running Find with the button or **Ctrl/Cmd+Enter** returns the Table to Root when the Find and
its page load successfully. If Find itself fails, the previous nested path and page stay visible
but are stale; value copy, document actions and nested navigation are disabled. Run Find again to
retry. Header, Field and Type label copy remains available. If Find succeeds but the initial Root
page load fails, use **Go to start** to retry from the first page, or switch views and return to
Table to retry the pending Root page without rerunning Find.

In **Tree View**, focus an expandable **Field** cell and press **Enter** to expand or collapse it.
Clicking anywhere in that **Field** cell, including the chevron, also toggles it. New results start collapsed. If a
refresh removes the nested cell you were on, focus returns to the same column of its root row,
or the first row if the root is no longer present. Focus on another control stays there.
Object fields in the root and nested levels use the same field-name order as Table columns,
with `_id` first. Documents and array elements keep their returned order.

Table object cells preview their first two fields, with placeholders for nested objects and
arrays. Tree containers show their direct field or element count; arrays with more than ten
elements show the count without expanding.

See [Copy a Table or Tree cell](#copy-a-table-or-tree-cell) for Copy and Copy As behavior.
Cells do not support selecting a substring.

In either grid, use the arrow keys to move through visible cells and **Tab** or **Shift+Tab** to
move forward or backward through the grid. In Table View, if rows are selected, press plain
**Escape** once to clear the selection while keeping focus on the current cell or header. Press
**Escape** again to return focus to the view picker. After clearing, press **Space** on a focused
data cell to select only that row if desired. With no selected rows, **Escape** returns to the
view picker immediately; in Tree View it exits immediately as well. A popup that handles
**Escape** takes precedence.

A brief polite Escape hint is announced once on entry to Table or Tree, not on each cell move.
Switching windows alone does not repeat the hint.

In **JSON View**, click the arrows in the left margin to collapse or expand multi-line documents,
objects, and arrays. As you move the cursor through the JSON, a guide highlights the active pair
of braces or brackets.
With no active Find, suggestion or snippet widget, plain **Escape** returns focus to **Select view
type** in Collection View JSON results, matching Table and Tree behavior. This escape behavior is
not a Tab behavior change.

In Collection View's **JSON View**, the three icon buttons beside the view picker control folding
on the current results page:

- **Collapse all** folds each document independently. Open any document with its margin arrow.
- **Collapse nested fields** opens each document but folds its top-level objects and arrays, so you
  can still scan the top-level fields.
- **Expand all** opens every document and nested field.

New results start expanded. Folding doesn't rerun the query or change the JSON text. If folding is
unavailable on a very large results page, try reducing the page size.

In the standalone **Document Editor**, the margin arrows follow JSON structure. You can collapse
or expand multi-line objects and arrays while viewing or editing without changing the document.
The same three toolbar buttons fold the whole document, fold only nested objects and arrays, or
open every fold. Standalone Document Editor Escape retains its toolbar destination; Tab behavior
is unchanged.

See [Focus, contrast and motion](./accessibility#focus-contrast-and-motion) to turn off row hover
highlights without hiding keyboard focus or selection. To suppress hover-only row or item highlights
in Collection View, enable
`documentDB.accessibility.disableHighlightOnHover` and close and reopen the affected view. The preference
also applies to Indexes, Cluster Dashboard namespace rows, Connection Diagnostics check rows and
Local Quick Start status and setup-setting rows. Reduced motion suppresses these highlights
immediately, even when the setting is off. Focus, selection, actionable controls and keyboard
feedback remain visible.

## Selecting Documents for View, Edit, or Delete

In Table, click to select one row, **Ctrl+click** (**Cmd+click** on macOS) to toggle a row, or
**Shift+click** to extend the selection. With a data cell focused, **Space** toggles that row and
**Shift+Space** extends the selection. Tree lets you explore fields but does not select rows.

You can browse a row and copy its values even when document actions are unavailable. To view,
edit or delete the stored document, the extension needs its original `_id`, unique on the current
page and safe to send back unchanged. For example, `{ name: 1, _id: 0 }` is useful for browsing,
but cannot identify a document to edit. Remove the `_id` exclusion and rerun the query. A computed
or partial `_id`, a duplicate on the page, or an object-valued `_id` whose field order cannot be preserved
also prevents these actions.

<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="images/document-actions-availability_dark.png"><img src="images/document-actions-availability.png" alt="Diagram of when View, Edit and Delete are available for a result row in the DocumentDB extension for Visual Studio Code. Every row can be browsed and copied, but document actions need a stored _id that is unique on the page: they are unavailable after projecting _id: 0, for a duplicated _id, and for a computed or partial _id." width="800" style="max-width:100%;height:auto;"></picture></p>

When saving in Document View, an explicit `_id` of `0`, `false`, `""` or `null` is kept as
supplied. Leave `_id` out when creating a document if you want an ID generated for you.

If you change `_id` to a value that another document already has, Document View asks before
replacing that document. Select **Overwrite** to replace it, or cancel to keep your edits and choose
another `_id`.

### Saving Numbers in Document View

Document View keeps each number's BSON type when you save. `Int32` values and non-whole `Double`
values appear as plain numbers. Values that a plain number would change appear in Extended JSON:

| Stored value            | Shown in Document View                  |
| ----------------------- | --------------------------------------- |
| `Int32` 7, `Double` 1.5 | `7`, `1.5`                              |
| `Long` 5                | `{ "$numberLong": "5" }`                |
| `Long` 9007199254740993 | `{ "$numberLong": "9007199254740993" }` |
| whole-number `Double` 1 | `{ "$numberDouble": "1.0" }`            |

Keep a wrapper to keep its type, or add one to choose a type. A plain integer you type is saved as
an `Int32` when it fits, and otherwise as a `Long`. A non-whole number, such as `1.5`, is saved as a
`Double`. To save `1` as a `Double`, type `{ "$numberDouble": "1.0" }`. A plain integer beyond
±9007199254740991 can't be stored exactly, so type it as a quoted `$numberLong`,
`$numberDouble` or `$numberDecimal` value instead.

Document View never saves content it would change. If your input can't be saved exactly, such as a
`$numberLong` outside the 64-bit range or a wrapper with extra fields, the save is refused with an
explanation. Document View also won't open a stored document that would change if saved back, such
as one with legacy `Undefined` or `DBPointer` values, duplicate field names, or field names like
`"1"`. You can still browse those documents in the Collection View.

## Copy a Table or Tree cell

Use native **Copy**, **Ctrl+C** (**Cmd+C** on macOS), or a platform alternative such as **Ctrl+Insert** to copy the focused cell, not a row or a range. To open its
menu, press **Shift+F10** or the **Context Menu** key. Right-clicking instead targets the clicked
cell, regardless of focus or row selection.

- A column header copies its name, even on an empty results page. Choose **Copy Column Name** from the header menu.
- Tree **Field** and **Type** cells copy their displayed labels. Choose **Copy Field Name** or **Copy Type Name** from the cell menu.
- Table cells and Tree **Value** cells copy the full returned value by default. The cell menu's **Copy Cell Value** does the same. Collapsed objects and arrays copy all their contents. A Tree root **Value** copies the entire returned document, as limited by the projection. No `_id` or new query is required.
- A direct invalid-date value displays `Invalid Date` in Table and Tree. **Copy** and **Copy As** refuse that value or a parent that contains it with `Cannot copy a value that contains an invalid date.` Valid siblings and Tree Field/Type labels remain unaffected.

Value cells also offer **Copy As**:

- **Shell Literal**: The default, ready to paste into a filter or shell expression. A string is quoted and escaped; an ObjectId is copied as `ObjectId("...")`.
- **Display Text**: The text shown in the grid, including a preview or count when applicable, without icons or accessibility labels.
- **Extended JSON (Canonical)**: The full value with the BSON type information available from the driver. It cannot recover numeric subtypes the driver already converted.

<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="images/copy-cell-formats_dark.png"><img src="images/copy-cell-formats.png" alt="Diagram of the three copy formats for a Table View cell in the DocumentDB extension for Visual Studio Code. An address object cell copies as a Shell Literal by default (with ObjectId and new Date), as Display Text (the two-field preview shown in the grid), or as Extended JSON (Canonical) with $oid and $date wrappers. Column headers and Tree Field and Type cells copy their names instead." width="800" style="max-width:100%;height:auto;"></picture></p>

A missing field or stale result leaves the clipboard unchanged. For an invalid-date value, remote native copy may already show the existing copy placeholder before the host refuses; the invalid value is not written. In **Shell Literal** format, a null value copies as `null` and an empty string as `""`.

## Results Column Widths

In Table and Tree, drag a column header edge to choose its width. With a header focused, you can
also use **Ctrl+Arrow Left** or **Ctrl+Arrow Right** (**Cmd+Arrow** on macOS), or double-click the
resize handle to fit the visible content.

For a single-pointer or keyboard-only alternative, open the focused column header's context menu
with a pointer, the **Context Menu** key, or **Shift+F10**, then choose:

- **Set Column Width…** to enter an exact width in pixels: 50–2000 in Table, 100–2000 in Tree.
  The prompt starts with the column's current rendered width. Cancel leaves the layout unchanged.
- **Size Column to Fit** to fit the header and the values currently rendered in that column, like
  double-clicking the column edge. This uses no new database query and is not limited to Table's
  320 px automatic width.

Both menu actions apply only to the selected column and store an explicit width. Automatic columns
can reflow when the pane changes width, while explicitly resized or content-fitted columns stay
fixed. In Table, neighboring columns stay still during pointer resizing, spare space is shared
among automatic columns when they fit, and an all-manual layout may leave unused space. Tree
automatic columns keep normal automatic sizing.

When a Table page shows 16 or more columns, counting `_id`, the first six columns are sized once to
fit their header and the first rows, up to 320 px, and the remaining columns start at 180 px. This
keeps the horizontal scrollbar under the pointer while you drag it across wide results. Dragging a
column edge, **Set Column Width…** and **Size Column to Fit** still change any column.

<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="images/column-widths-auto-manual_dark.png"><img src="images/column-widths-auto-manual.png" alt="Diagram of Table View column widths in the DocumentDB extension for Visual Studio Code at a wide and a narrower pane size. Automatic columns share the spare space and shrink with the pane, capped at a 320 px automatic fit, while a manually sized column keeps its width." width="800" style="max-width:100%;height:auto;"></picture></p>

Table manual widths are remembered for each inspected Table path while Collection View stays open,
including across pages and Table/Tree/JSON view switches. Running a different query or closing the
panel clears them; automatic widths are measured again for the available pane. Tree manual widths
last while the Tree view stays open and are not remembered across view switches.

## Navigating to Other Features

From the Collection View, you can move your query to other surfaces:

- **Open in Playground**: Click the toolbar button to export your current find query (filter, project, sort) into a new `.documentdb.js` playground file.
- **Open in Shell**: Click the toolbar button to pre-feed your current query into a new Interactive Shell session.
- **Copy**: Copy the full find expression to the clipboard for use elsewhere.
- **Paste**: Paste a find expression from the clipboard into the query editors. The extension parses the `find(filter, project).sort(sort)` format and populates each editor.
- **Indexes**: Open the Indexes tab to inspect, create, and manage indexes for the current collection. See [Manage Indexes in Collection View](./collection-view-index-management).

For more details, see the [Query Playground](./query-playground) and [Interactive Shell](./interactive-shell) documentation.
