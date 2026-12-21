---
feature: index-management
kind: review
status: draft
---

# Index list at reduced viewport sizes

Initial Codex review for [#1202](https://github.com/microsoft/vscode-documentdb/issues/1202).
Independent review and Windows accessibility verification are pending.

## Finding

**High** — In `indexesTab.scss`, the metric cards wrap onto multiple rows while
the list and its scroll region can both shrink to zero. With a short editor
the table can be reduced to its focus padding. Scrolling inside that area
cannot bring a complete row into view.

The list now keeps the filter toolbar and a table area sized in rems. The
tab scrolls when the toolbar, metrics and list cannot fit together. With
enough height the list still grows and the rows scroll inside it. The
outer Collection View and its other tabs keep their existing overflow rules.

## Regression test

1. Open Indexes for a collection with enough indexes to scroll. Start with a
   large editor. Check that the rows scroll without moving the metric cards.
2. Reduce the editor width until the cards wrap, then reduce its height until
   the summary and filters take up the available space.
3. Tab from the filters into a sortable header. Check that focus brings the
   header into view. Scroll through the rows and check that the final row and
   count can be reached. Expand a row and check the same path.
4. Restore the original viewport. Check that the list fills the free space and
   that scrolling the rows again leaves the metrics in place.

## Local evidence

A Chromium layout test rendered the index toolbar, metrics and list with 32
synthetic indexes, the compiled webview styles and 90 CSS pixels reserved for
the collection header. The table scroll region had these client heights.

| Viewport in CSS pixels | Before | After |
| ---------------------- | -----: | ----: |
| 1280 × 768             |    484 |   484 |
| 640 × 384              |      8 |   168 |
| 540 × 420              |     32 |   168 |
| 480 × 310              |      8 |   168 |
| Back to 1280 × 768     |    484 |   484 |

The footer was reachable at every size with rows collapsed and with one row
expanded after the change. Keyboard traversal
brought the first focused table control into view, including in a separate
1280 × 768 run with a 32px root font. These viewport checks approximate a
constrained editor. The reported Windows 11 configuration at 1280 × 768 with
200% system text still needs verification in VS Code.
