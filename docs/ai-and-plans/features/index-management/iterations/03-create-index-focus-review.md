---
feature: index-management
kind: review
status: draft
---

# Focus after hiding Create Index

Initial Codex review for [#1205](https://github.com/microsoft/vscode-documentdb/issues/1205).

## Focus order

The Create Index button and overlay drawer are siblings in the index tab.
When the drawer disappeared, focus fell back to the document body. Fluent UI
already restores focus when an overlay closes, provided it can identify the
trigger. Registering the button as a focus target lets Fluent UI coordinate
that restoration with its exit animation. No timer or form changes are needed.

## Verification

The regression test opens the drawer, focuses Hide, closes the drawer and
checks that focus returns to Create Index. It also checks the Refresh action.
The focus assertion failed on the original toolbar and passed with the fix.

In an isolated Chrome page with the real toolbar and drawer, Hide and Escape
both returned focus to Create Index. Tab then moved beyond the toolbar.
The page used a stubbed data client and a 1280 by 768 viewport with an enlarged
root font. Windows display settings, VS Code and a screen reader still need
verification. Independent review is pending.
