---
feature: accessibility
kind: research
status: active
created: 2026-12-02
---

# F6 trapped in webviews (#769) is a VS Code workbench defect

**Outcome:** F6 and Shift+F6 that stay inside Collection View, Document View or any other
webview tab are caused by VS Code itself, not by the extension. We decided not to work
around it in the extension ([decision 0013](../decisions.md#0013--keep-native-f6-no-extension-workaround-for-the-vs-code-webview-f6-trap)).
Read this before changing focus handling for an F6 report.

## Quick check

1. Reproduce with the built-in **Markdown Preview** (Ctrl+Shift+V on any `.md` file), ideally
   with `code --disable-extensions`. If F6 is trapped there too, the cause is VS Code's,
   not ours.
2. In the workbench's Developer Tools, look at the visible `.webview-overlay-content`
   element. An empty `data-parent-flow-to-element-id` means F6 will be trapped; the
   `webview-editor-element-<uuid>` value means F6 works.
3. Switching to another tab and back repairs it for that tab.

## Environment

| Item       | Value                                                                                                    |
| ---------- | -------------------------------------------------------------------------------------------------------- |
| VS Code    | 1.147.0, commit `8a14f0cc1b08d531eb83255ea3764ae22aa932b5`, Electron 43.8.9 (Chrome 150), Windows, x64   |
| Instance   | Isolated `--user-data-dir` and `--extensions-dir`, `--remote-debugging-port`; Developer Tools not opened |
| Extensions | Marketplace DocumentDB 1.0.1 and Cosmos DB 0.37.2 (copies of the installed builds)                       |
| Settings   | Default Dark Modern theme, no screen reader, screen-reader mode off                                      |
| Layout     | One editor group; primary sidebar left; Chat in the auxiliary bar (closed before E8); panel hidden       |

Keys were sent over CDP (`Input.dispatchKeyEvent`, received as trusted events). A passive probe
recorded key and focus events, `document.hasFocus()` and the active element in three contexts:
the workbench, the webview host frame and the extension content frame. It never called
`focus()`, prevented defaults or changed attributes. The tooling and full per-run logs
were kept on a local experimental branch (`exp/769-f6-trace`, not pushed).

## What happens

F6 / Shift+F6 always reached VS Code: the webview forwards the key, and the native
`workbench.action.focusNextPart` / `focusPreviousPart` runs. In the trapped runs:

1. The workbench's active element is the webview `<iframe>`, but no workbench part
   recognizes it (`layout.hasFocus(...)` is false for every part, including the editor).
2. `focusNextOrPreviousPart()` therefore has no current part and calls
   `focusPart(EDITOR_PART)`, which calls `WebviewEditor.focus()` → `webview.focus()`.
3. The probe shows exactly that call's signature on every F6: the host frame takes focus
   at about +1 ms (`contentWindow.focus()`), and the content frame at about +55 ms (the
   50 ms throttled `'focus'` message). No other part ever receives focus.

The page body is what ends up focused, so there is no visible focus indicator, and
Tab / Shift+Tab then move between controls inside the same view. That is consistent
with the original #769 report (Save / Go Back), but those Tab steps were not re-traced.

## Cause (VS Code source at `8a14f0cc`)

Webview content is drawn in an overlay outside the editor's DOM. VS Code links the
overlay back to the editor with a `data-parent-flow-to-element-id` attribute, which
`isAncestorUsingFlowTo()` follows. Two writers set that attribute:

- `WebviewEditor.claimWebview()` writes the correct ID (`webview-editor-element-<uuid>`).
- `OverlayLayoutElement.setAnchorElement()` writes the ID of its anchor element, the
  `.editor-instance` div, which has no ID, so it writes `""`. It only writes when the
  anchor changes.

When `""` is written last, `getElementById("")` finds nothing, the overlay is not
recognized as part of the editor, and F6 is trapped. Re-showing a tab re-applies the same
anchor (no write) after a correct write, which repairs it. Which writer runs last when a
tab is first shown varies between opens. The exact call order per open was not
captured; that would need pausing DOM breakpoints.

This combination exists since VS Code commit `157951669b` (2026-04-23, "Remove fallback
for anchor positioning"). Releases in between were not tested.

## Runs

| Run | View and history                                    | Flow-to ID | F6                                         |
| --- | --------------------------------------------------- | ---------- | ------------------------------------------ |
| E1  | Collection View, first shown, no interaction        | `""`       | Trapped (×4)                               |
| E2  | Cluster Dashboard, shown again                      | Valid      | Chat → status bar → activity bar → sidebar |
| E3  | **Same** Collection View as E1, shown again         | Valid      | Chat → status bar → activity bar → sidebar |
| E4  | Built-in Markdown Preview, first shown              | `""`       | Trapped (×3)                               |
| E5  | Same Markdown Preview, Shift+F6                     | `""`       | Trapped (×2)                               |
| E6  | MongoDB Atlas connection webview, first shown       | Valid      | Chat → status bar → activity bar           |
| E7  | New Dashboard, opened while a webview was active    | `""`       | Trapped (×3)                               |
| E8  | New Collection View, opened while `notes.md` active | Valid      | Status bar → activity bar → sidebar        |

E3 toggled the result on the same webview with Monaco still mounted, and E4 reproduced it
with a built-in webview. E7 recorded the write order with a passive `MutationObserver`:
the correct ID first, then `""`. The operator also observed the Cosmos DB extension's Query
Editor trapped.

## Ruled out

- **Monaco, Tabster and the `data-is-focus-trap-zone-bumper` element.** The bumper (copied
  from vscode-cosmosdb [#2492](https://github.com/microsoft/vscode-cosmosdb/pull/2492))
  makes Fluent treat the Monaco section as Tabster "uncontrolled completely". It is not
  involved: E3 works with it mounted, and Markdown Preview has none of it.
- **#770's initial-focus logic.** It runs once on mount and has no F6 handling.
- **Keybinding conflicts.** Keyboard troubleshooting logs show the built-in
  `workbench.action.focusNextPart` matching unmodified F6.
- **"Dashboard works, Collection View doesn't."** This depends on the tab's history, not the
  view: a re-shown Dashboard works (E2) and a newly opened one can be trapped (E7).

## Not covered

- The original F6 → Shift+Tab → Save and F6 → Tab → Go Back steps, as separate runs.
- Starting F6 from Table/Tree cells or Monaco text, and Document View traces. The
  same mechanism is expected.
- Real screen-reader speech: no assistive technology was run.
- Whether an upstream VS Code issue exists or is filed: none was found on 2026-12-02.

## Remedy options considered

| Option                                             | Why not                                                                                    |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Extension F6 handler or forced refocus             | Fights native navigation; would misbehave once VS Code fixes the defect                    |
| Remove the Monaco bumper or `useUncontrolledFocus` | Not the cause (E3, E4); would regress Tab inside Monaco (vscode-cosmosdb #2431)            |
| Re-show the panel programmatically after opening   | A timing hack against a VS Code race; can steal focus and flicker                          |
| **Keep native F6 and treat it as a VS Code issue** | Chosen; the defect stays until VS Code fixes it, and switching tabs is the user workaround |
