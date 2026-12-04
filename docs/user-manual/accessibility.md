---
title: 'Accessibility'
parent: 'User Manual'
nav_order: 5
---

# Accessibility

This guide covers keyboard navigation, screen-reader feedback and display settings in the
DocumentDB extension for Visual Studio Code. Screen-reader output can vary by screen reader and
VS Code configuration.

## Keyboard access

### Browse collection results

| What you want to do     | Keys in Collection View                                                                                                                                                             |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Move between cells      | Use the arrow keys. Use **Tab** or **Shift+Tab** to move forward or backward.                                                                                                       |
| Inspect nested data     | In Table, **Enter** on an object steps in; **Backspace** steps out one level. In Tree, **Enter** on an expandable **Field** cell expands or collapses it in place.                  |
| Select Table rows       | **Space** toggles the focused row; **Shift+Space** extends the selection. Simply moving focus does not select a row.                                                                |
| Copy one cell           | **Ctrl+C** (**Cmd+C** on macOS) copies the focused label or full value. **Shift+F10** or the **Context Menu** key opens its menu, including **Copy As** for values.                 |
| Resize without dragging | On a header, use **Ctrl+Left/Right Arrow** (**Cmd** on macOS), or open its context menu and choose **Set Column Width…** or **Size Column to Fit**.                                 |
| Leave the grid          | **Escape** returns to the view picker. If Table rows are selected, the first press clears selection without moving focus; press again to leave. An open popup handles Escape first. |

On entry, a screen-reader hint explains how to leave the grid. In Table, a cell's accessible name
gives the BSON type before the value, so you need not distinguish the type icons by sight.
See [Navigating nested results](./collection-view-querying#navigating-nested-results) for focus
behavior when stepping back or refreshing.

<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="images/collection-view-keyboard-map_dark.png"><img src="images/collection-view-keyboard-map.png" alt="Keyboard map for the Collection View Table in the DocumentDB extension for Visual Studio Code. Enter steps into an object and Backspace steps out; arrow keys, Tab and Shift+Tab move between cells; Space and Shift+Space select rows; Ctrl+C copies the focused cell; Shift+F10 or the Context Menu key opens the cell or header menu, including Copy As, Set Column Width… and Size Column to Fit; Escape clears row selection, then returns to the view picker. Use Cmd instead of Ctrl on macOS." width="800" style="max-width:100%;height:auto;"></picture></p>

### Run a Query Playground

The [Query Playground](./query-playground) keeps its CodeLens actions for mouse users and also
exposes them through standard VS Code surfaces:

| Action                        | Command Palette | Editor title or overflow menu | Editor context menu |
| ----------------------------- | --------------- | ----------------------------- | ------------------- |
| Connect or change connection  | Yes             | **Playground Connection…**    | No                  |
| Run All                       | Yes             | Yes, in the title             | No                  |
| Run Block                     | Yes             | Yes, in the overflow menu     | Yes                 |
| Open Block in Shell           | Yes             | Yes, in the overflow menu     | Yes                 |
| Open Block in Collection View | Yes             | Yes, in the overflow menu     | Yes                 |
| Focus Result                  | Yes             | No                            | No                  |

Open the Command Palette and search for **Query Playground**. Open the editor context menu with
`Shift+F10` or the Menu key. Block actions use the block containing the cursor; on a blank line,
they fall back to the nearest preceding block. **Open Block in Shell** and **Open Block in
Collection View** require a connected playground and a block containing code. The title
overflow lists both actions and checks those requirements when you invoke them. A collection
can only be inferred from compatible code.

The existing run shortcuts remain `Ctrl+Enter` for Run Block and `Ctrl+Shift+Enter` for Run All;
use `Cmd` instead of `Ctrl` on macOS. There are no default shortcuts for Connect, Shell,
Collection View, or the focus commands. You can assign your own VS Code keybindings.

The palette commands **Query Playground: Focus Result** and **Query Playground: Focus Playground**
move between an open result and its source playground. They are available without a default
keybinding.

After saving an untitled Playground for the first time or using **Save As**, rerun the query
from the saved file to open a result tab linked to it. The original result tab stays open
but is not relinked. An ordinary save keeps the existing result association.

## Screen readers

Use `documentDB.playground.afterRun` to choose what happens after a successful Playground run:

| Value            | What happens after the run                                                                                                                                                            |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auto` (default) | The default run shortcuts move focus to the result when VS Code screen-reader mode is on. Other ways of running a query, including the Command Palette, keep focus in the playground. |
| `stay`           | Focus stays in the playground, including in screen-reader mode.                                                                                                                       |
| `focusResult`    | Focus moves to the result, regardless of how you ran the query.                                                                                                                       |
| `notify`         | Focus stays in the playground. A notification describes the result count or type (or says there was no return value) and offers **Focus Result**.                                     |

Failed runs show an error instead. Cancelled runs do not show a completion notification.

<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="images/playground-result-navigation_dark.png"><img src="images/playground-result-navigation.png" alt="Diagram of keyboard navigation between a DocumentDB Query Playground and its result tab in the DocumentDB extension for Visual Studio Code. Focus Result moves focus to the result and Focus Playground moves it back. The documentDB.playground.afterRun setting chooses what happens after a run: auto (default), stay, focusResult or notify." width="800" style="max-width:100%;height:auto;"></picture></p>

After a Query Insights action such as **Create Index**, its success or failure is announced
without moving focus off the button. Index-management refreshes and Connection Diagnostics also
provide status announcements. In the Document editor and Collection View's JSON
editor, `Escape` leaves the embedded editor when no suggestion or snippet session is handling the
key. This is not a blanket Escape behavior for every editor or webview.

The Documents tree item exposes the visible **Documents** label as its accessibility label while
retaining its hover tooltip.

## Focus, contrast and motion

In the Document editor, initial focus is visible on the enabled **Save** or **Reload** button.
A document that finishes loading in the background does not take focus from your current editor
or the sidebar. In Collection View, an outline distinguishes the focused Table cell from a
selected row. Table type markers, Indexes key-direction labels, and Query Insights information
icons and **N/A** text use higher-contrast colors.

To stop rows from lighting up as the pointer moves, turn on
`documentDB.accessibility.disableHighlightOnHover` in VS Code Settings. **Close and reopen the
affected panel** for this setting to take effect. It applies to:

- Collection View's **Table**, **Tree**, and **Indexes** rows.
- Database and collection rows in **Cluster Dashboard**.
- Check rows in **Connection Diagnostics**.
- Progress, completed-step, and setup-setting rows in **Local Quick Start**.

When VS Code's **Workbench: Reduce Motion** (`workbench.reduceMotion`) is in effect, these highlights turn off immediately,
even if the extension setting is off. Neither option hides keyboard focus or selection. Links,
tooltips, buttons and menus keep their own feedback; the extension setting does not change
VS Code's Explorer trees or Quick Picks.

## Interactive Shell

Set `documentDB.shell.display.colorSupport` to `false` for plain shell syntax and result output
without ANSI colors. The default is `true`. Shell action links are underlined even when color
support is off, so they do not rely on color alone.

This is not a claim that the terminal is fully accessible. In particular, the broader Interactive
Shell terminal accessibility pass is still tracked by
[#941](https://github.com/microsoft/vscode-documentdb/issues/941).

## Settings reference

Open VS Code Settings and search for the setting ID.

| Setting                                            | Default | Effect                                                                                                                        |
| -------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `documentDB.accessibility.disableHighlightOnHover` | `false` | Suppresses row hover highlights in the panels listed above. Reopen the panel after changing it.                               |
| `documentDB.accessibility.hideCountPrefix`         | `false` | Removes the two-dot separator before database, collection, index, and Kubernetes namespace counts. The counts remain visible. |
| `documentDB.playground.afterRun`                   | `auto`  | Chooses where focus goes or whether to notify you after a successful Playground run.                                          |
| `documentDB.shell.display.colorSupport`            | `true`  | Set to `false` for plain Interactive Shell output without ANSI colors.                                                        |

## Known limitations and reporting

- If **F6** or **Shift+F6** stays in a webview instead of moving to another VS Code
  area, **switch to another editor tab and back**, then retry. This VS Code behavior
  also occurs in the built-in Markdown Preview; the extension does not override F6.
  See the [reproduction and explanation on #769](https://github.com/microsoft/vscode-documentdb/issues/769#issuecomment-7361365705).
- The native Quick Pick contrast symptoms in
  [#767](https://github.com/microsoft/vscode-documentdb/issues/767) and
  [#778](https://github.com/microsoft/vscode-documentdb/issues/778) are tracked upstream in
  VS Code.

Report accessibility problems in the
[DocumentDB extension issue tracker](https://github.com/microsoft/vscode-documentdb/issues).
Include the view, the keys you pressed, and the theme or screen reader you used so others can
reproduce the behavior.
