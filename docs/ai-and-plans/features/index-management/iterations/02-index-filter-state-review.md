---
feature: index-management
kind: review
status: draft
---

# Index filter state indicators

Initial Codex review for [#1203](https://github.com/microsoft/vscode-documentdb/issues/1203).
Independent review and verification by the accessibility team are pending.

## Visual state

In `IndexListFilterBar.tsx`, selecting Hidden or Unused previously kept the same
icon. Users who could not distinguish the colour change lost the only visual
cue. Each active filter now uses a checkmark in the existing icon slot. The
labels stay visible so both buttons remain identifiable when both are active.

## Behaviour and coverage

The same two flags drive the icons and Fluent's checked values. No extra state
needs to be reset. The component test checks the four state combinations and
then clears both, comparing the checkmarks with the pressed states.

In isolated Chromium, pressing Space kept focus on each toggle. Both marks
appeared together and clearing the filters restored the original icons. This
passed with and without forced colours. Verification in the Windows VS Code
extension and with a screen reader remains open.
