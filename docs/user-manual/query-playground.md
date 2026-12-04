---
title: 'Query Playground'
parent: 'Querying'
nav_order: 2
---

# Query Playground

The **Query Playground** is a file-based scripting environment for DocumentDB and MongoDB API databases, built directly into VS Code. It lets you write JavaScript queries, run them with a single click, and see formatted results in a side panel.

Each playground file uses the `.documentdb.js` extension and behaves like a regular JavaScript file with extra powers: connection awareness, inline execution, and autocompletion for your database schema.

**Table of Contents**

- [Getting Started](#getting-started)
- [Writing Queries](#writing-queries)
- [Running Code](#running-code)
- [Results Panel](#results-panel)
- [Console Output](#console-output)
- [Autocompletion](#autocompletion)
- [Connections and Multiple Files](#connections-and-multiple-files)
- [Keyboard Shortcuts](#keyboard-shortcuts)
- [Navigating to Other Features](#navigating-to-other-features)
- [Settings](#settings)
- [Tips and Best Practices](#tips-and-best-practices)

## Getting Started

There are several ways to open a new Query Playground:

1. **From the tree view**: Right-click a database or collection node in the Connections, Discovery, or Azure views, then select **New Query Playground**. The playground will be pre-connected to that cluster and database.
2. **From the inline button**: Click the middle inline button next to a database or collection node in the tree view.
3. **From the Collection View**: Use the **Open in Playground** toolbar button to export your current find query into a new playground file.
4. **From the Command Palette**: Run `DocumentDB: New Query Playground`.

<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="images/inline-action-buttons_dark.png"><img src="images/inline-action-buttons.png" alt="Inline action buttons on a collection node: Open Collection View, New Query Playground, Open Interactive Shell" width="800" style="max-width:100%;height:auto;"></picture></p>

The three inline icons next to each collection node are (from left to right): Open Collection View, **New Query Playground**, and Open Interactive Shell.

When a playground opens, a CodeLens header at the top displays the connection status, showing which cluster and database the file is connected to.
If the connection expires or is disconnected, see [Keep connections usable](./connecting-to-databases#keep-connections-usable)
for the exact sign-in and reconnect behavior.

## Writing Queries

Playground files use standard JavaScript syntax. You have access to the `db` object, which represents the connected database:

```javascript
// Find all active users older than 25
db.users.find({ status: 'active', age: { $gt: 25 } });

// Aggregate orders by status
db.orders.aggregate([{ $group: { _id: '$status', total: { $sum: '$amount' } } }, { $sort: { total: -1 } }]);
```

### Script Blocks

A playground file is divided into **blocks** separated by blank lines. Each block can be run independently:

```javascript
// Block 1: Find recent orders
db.orders.find({ createdAt: { $gt: new Date('2025-01-01') } });

// Block 2: Count by category
db.products.aggregate([{ $group: { _id: '$category', count: { $sum: 1 } } }]);
```

You can also use variables, loops, and any JavaScript construct. Variables persist within a single execution (Run All), but not between separate block runs.

### Supported Syntax

Because the playground uses a full JavaScript runtime, you can write queries the way you naturally would:

- **Unquoted keys**: `{ name: "Alice" }` instead of `{ "name": "Alice" }`
- **Single-quoted strings**: `{ status: 'active' }`
- **BSON constructors**: `ObjectId("...")`, `ISODate("...")`, `NumberDecimal("...")`
- **JavaScript expressions**: `Date.now()`, `Math.random()`, `new Date()`
- **Multi-line scripts**: Declare variables, use loops, and build complex logic

## Running Code

The playground provides two execution modes. You can use CodeLens, the Command Palette, or the
editor title toolbar and overflow menu:

<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="images/query-playground-codelens_dark.png"><img src="images/query-playground-codelens.png" alt="Query Playground showing Run All at the top, and Run, Collection View, Shell CodeLens links on each block" width="800" style="max-width:100%;height:auto;"></picture></p>

| Mode          | Trigger                                                                                | Behavior                                  |
| ------------- | -------------------------------------------------------------------------------------- | ----------------------------------------- |
| **Run Block** | CodeLens, Command Palette, editor title overflow, or editor context menu; `Ctrl+Enter` | Executes the block at the cursor position |
| **Run All**   | CodeLens, Command Palette, or editor title; `Ctrl+Shift+Enter`                         | Executes the entire file, top to bottom   |

Each block also shows **Collection View** and **Shell** CodeLens links. The corresponding
**Query Playground: Open Block in Collection View** and **Query Playground: Open Block in Shell**
commands are available from the Command Palette, editor title overflow, and editor context menu.
They require a connection and code in the target block. The Shell opens with the block text ready
for execution. Some scripts (for example, loops, aggregations, or multi-statement blocks) may not
be convertible to the Collection View.

When a block action has no arguments, it uses the block at the cursor. If the cursor is on a blank
line, it falls back to the nearest preceding block.

Runs reuse the file's selected connection. If silent Microsoft Entra renewal fails, choose
**Sign in again** with the same account, then rerun the block yourself. The playground does not replay it.

### Execution Isolation

Playground code runs in a worker thread, one per cluster, shared by every playground file
connected to that cluster. This means:

- A long-running or infinite query does not freeze VS Code.
- Only one run at a time is allowed per cluster. If a playground on the same cluster is already
  running, the run is refused rather than queued. Playgrounds on different clusters run
  independently. See [Running Several Sessions at Once](./query-runtime#running-several-sessions-at-once).
- Queries have no extension-side time limit. Use **Cancel** to stop a running operation. Cancellation terminates the worker, and a fresh one is created for the next run.

## Results Panel

When you run code, results appear in a read-only tab next to your playground file. The results panel includes:

- **Header**: Shows the cluster name, database, timestamp, and a copy of the code that was executed.
- **Formatted output**: Query results are displayed as formatted JSON with syntax highlighting.
- **Document count**: The number of returned documents is shown in the header.
- **Error display**: If your code produces an error, it appears in the same results tab with a descriptive message.

The results tab is stable: re-running code replaces the content in the same tab rather than opening new ones.

## Console Output

The playground supports `console.log()`, `print()`, and `printjson()` for debugging and inspection:

```javascript
const users = db.users.find({ status: 'active' }).toArray();
console.log('Found', users.length, 'active users');

// print() and printjson() also work
print('Processing...');
printjson(users[0]);
```

Console output appears in a dedicated **DocumentDB Query Playground Output** channel in VS Code's Output panel. When console output is produced, a hint is added to the results tab pointing you to the Output panel.

## Autocompletion

The playground provides rich autocompletion as you type:

### Database and Collection Methods

Type `db.` to see a list of your database's collections. After selecting a collection (e.g., `db.users.`), you will see all available collection methods: `find()`, `findOne()`, `aggregate()`, `insertOne()`, `updateMany()`, `deleteOne()`, and more.

### Schema-Aware Field Suggestions

Inside query objects, field names are suggested based on your collection's actual data. The extension samples documents from the collection to learn its schema, then offers field names with their inferred BSON types (e.g., `String`, `Int32`, `Double`, `Date`, `ObjectId`, `Array`, `Object`) and an indicator if the field is sparse (not present in all documents):

```javascript
db.users.find({
  // Autocompletion suggests: name (String), age (Int32), email (String), createdAt (Date), ...
});
```

Hovering over a field name in your query shows a tooltip with the field's inferred type. If a field holds multiple types across documents, all observed types are listed.

### Operators and BSON Constructors

All DocumentDB API query operators (`$gt`, `$lt`, `$in`, `$regex`, etc.), aggregation stages (`$match`, `$group`, `$sort`, etc.), and BSON constructors (`ObjectId()`, `ISODate()`, etc.) are available with hover documentation.

### Discovering Fields

When no schema data is available for a collection (e.g., when you open a playground for a collection you haven't browsed yet), the autocompletion list shows a special **"Discover fields in collection..."** entry. Selecting it samples approximately 100 documents from the collection to learn its field names and types. Once complete, field suggestions appear immediately.

You can also trigger this manually at any time through the Command Palette: run **DocumentDB: Query Playground: Scan Collection Schema** to refresh the schema data for the current collection.

## Connections and Multiple Files

Each playground file is bound to a cluster and database, and the connection can be changed for the
active file:

- **Multiple playgrounds, multiple connections**: You can have several `.documentdb.js` files open at the same time, each connected to a different server or database.
- **Status bar indicator**: The VS Code status bar shows the active playground's connection details when the file is focused.
- **Connection actions**: Use **Playground Connection…** in the editor title to connect or show the current connection and switch databases. The Command Palette lists **Query Playground: Connect to Database** or **Query Playground: Change Connection**, depending on the active playground. The CodeLens header and status bar expose the same connection flow.
- **Run with no saved connection**: A playground prompts for a connection when you run it without one.

## Keyboard Shortcuts

| Shortcut           | Action                |
| ------------------ | --------------------- |
| `Ctrl+Enter`       | Run the current block |
| `Ctrl+Shift+Enter` | Run the entire file   |

Use `Cmd` on macOS. Connect, Shell, Collection View, and the focus commands have no default
shortcuts. See [Accessibility](./accessibility) for the keyboard-reachable surfaces and
screen-reader after-run behavior.

## Navigating to Other Features

The playground is connected to the other query surfaces in the extension:

- **Open in Collection View**: A CodeLens link or the keyboard-reachable **Open Block in Collection View** command opens the collection referenced in your script in the Collection View, where you can browse results visually.
- **Open in Interactive Shell**: A CodeLens link or the keyboard-reachable **Open Block in Shell** command launches an Interactive Shell session for the same connection, pre-filled with your code.
- **From the Collection View**: The Collection View toolbar has an **Open in Playground** button that exports your current find query (filter, project, sort) into a new playground file.

For more details on the Interactive Shell, see the [Interactive Shell](./interactive-shell) documentation.

## Settings

Open VS Code Settings and expand **Extensions** > **DocumentDB**. The Run All confirmation
is under **Query Playground**. The shared batch size is under **Queries & Results**, and the shared
connection timeout is under **Connections & Discovery**. You can also search for a setting ID from the table.

| Setting                               | Default | Description                                                                                                                            |
| ------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `documentDB.playground.confirmRunAll` | `true`  | Show a confirmation dialog before running the entire playground file with Run All                                                      |
| `documentDB.batchSize`                | `50`    | Number of documents to display per cursor iteration in the Query Playground and Interactive Shell                                      |
| `documentDB.connectionTimeout`        | `30`    | Maximum time (in seconds) to wait for the playground to connect and authenticate (shared with Interactive Shell)                       |
| `documentDB.playground.afterRun`      | `auto`  | Controls focus or notification behavior after a successful run; see the [Accessibility behavior table](./accessibility#screen-readers) |

The connection timeout does not limit query execution. Use **Cancel** to stop a long-running query,
or use `.maxTimeMS()` on a supported query to set a server-side limit.

## Tips and Best Practices

- **Use blocks for organization**: Separate distinct queries with blank lines so you can run them independently.
- **Use `console.log()` for debugging**: Print intermediate values to the Output panel while building complex aggregation pipelines.
- **Use variables in Run All**: When using "Run All," variables defined in earlier blocks are available in later blocks. This is useful for multi-step data processing.
- **Create playgrounds from the tree**: Right-clicking a collection automatically connects the playground and sets the right database context.
- **Copy from Collection View**: Use the **Copy** button in the Collection View to grab a find expression, then paste it into a playground for further refinement.

---

> **Related**: [Interactive Shell](./interactive-shell) | [Connection lifecycle](./connecting-to-databases#keep-connections-usable) | [How It Works Behind the Scenes](./query-runtime)
