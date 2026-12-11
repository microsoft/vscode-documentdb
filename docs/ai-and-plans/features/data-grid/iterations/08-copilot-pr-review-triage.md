---
feature: data-grid
kind: review
status: historical
prs: [1142]
created: 2026-12-01
---

# PR #1142: triage of the Copilot reviewer comments

> **Who this is for:** the PR author, who will reply to each review thread on GitHub.
> **What this is:** every comment from the Copilot reviewer on #1142 (reviews on 27 Nov, 29 Nov and
> 1 Dec 2026). Each comment was checked against `feature/rdg-migration` at `52e1ce26`. Each entry
> has a severity, fix options with their pros and cons, and a recommendation. Won't-fix is an
> accepted outcome.

## Severity scale

| Label        | Meaning                                                                                   |
| ------------ | ----------------------------------------------------------------------------------------- |
| **Critical** | Data loss or security issue that the PR introduces. Blocks merge.                         |
| **High**     | Users are likely to hit a broken flow or a serious accessibility failure. Fix in this PR. |
| **Medium**   | A real defect, but it needs unusual input or timing, or it already exists on `main`.      |
| **Low**      | A small correctness, accessibility or efficiency issue. Fixing it is cheap and optional.  |
| **Nit**      | Cosmetic, or already addressed.                                                           |

## Summary

| #   | Thread                                                                                         | Area                                                          | Verdict                                               | Severity   | Recommendation                                                                               |
| --- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | ----------------------------------------------------- | ---------- | -------------------------------------------------------------------------------------------- |
| C1  | [r4719030349](https://github.com/microsoft/vscode-documentdb/pull/1142#discussion_r4719030349) | Table: focus after keyboard step-in                           | Already fixed (`9eb782bd7`), thread resolved          | Nit        | Reply with the fix commit                                                                    |
| C2  | [r4719030434](https://github.com/microsoft/vscode-documentdb/pull/1142#discussion_r4719030434) | Tree: focus after a replacement page                          | Confirmed and reproduced                              | Low–Medium | Fix: refocus a surviving cell (option A)                                                     |
| C3  | [r4719030494](https://github.com/microsoft/vscode-documentdb/pull/1142#discussion_r4719030494) | Type tooltip on a span that can't take focus                  | Already fixed (decision 0004 R5), thread resolved     | Nit        | Reply with R5                                                                                |
| C4  | [r4731075196](https://github.com/microsoft/vscode-documentdb/pull/1142#discussion_r4731075196) | Tree keys repeat the full `_id`                               | Confirmed and measured                                | Medium     | Fix: compact Tree keys (option A); needs a contract decision                                 |
| C5  | [r4731075215](https://github.com/microsoft/vscode-documentdb/pull/1142#discussion_r4731075215) | Add mode upsert overwrites                                    | Already on `main`; this PR adds the four falsy IDs    | Medium     | Keep the PR change; open a follow-up for `insertOne`                                         |
| C6  | [r4731075237](https://github.com/microsoft/vscode-documentdb/pull/1142#discussion_r4731075237) | Tree: focus after a replacement page                          | Duplicate of C2                                       | (see C2)   | Reply as a duplicate of C2                                                                   |
| C7  | [r4731075251](https://github.com/microsoft/vscode-documentdb/pull/1142#discussion_r4731075251) | Tree index rebuilt on every expand                            | Confirmed; costs under one frame                      | Low        | Fix: memoize the index (cheap); won't-fix is defensible                                      |
| C8  | [r4731075266](https://github.com/microsoft/vscode-documentdb/pull/1142#discussion_r4731075266) | Last breadcrumb not marked current                            | Confirmed (also on `main`)                            | Low        | Fix: `current` + no handler                                                                  |
| C9  | [r4731075276](https://github.com/microsoft/vscode-documentdb/pull/1142#discussion_r4731075276) | Accessible name "Up" vs. help "Level Up"                      | Confirmed; the PR's new help text causes the mismatch | Low        | Fix: Tooltip `relationship="label"`                                                          |
| C10 | [r4753656709](https://github.com/microsoft/vscode-documentdb/pull/1142#discussion_r4753656709) | Test DNS stub leaks a UDP socket                              | Confirmed (test-only)                                 | Low        | Fix: always close the UDP socket                                                             |
| C11 | [r4753656794](https://github.com/microsoft/vscode-documentdb/pull/1142#discussion_r4753656794) | Code and CodeWithScope share a glyph                          | Partially confirmed (the collision is on `main` too)  | Low        | Fix: give CodeWithScope its own glyph (**operator: won't fix, option C**)                    |
| C12 | [r4753656866](https://github.com/microsoft/vscode-documentdb/pull/1142#discussion_r4753656866) | Type glyph at 40% opacity is too faint                        | Confirmed (also on `main`)                            | Low–Medium | Fix: `descriptionForeground` instead of opacity (**operator: won't fix here; #382 / #1147**) |
| C13 | [r4753656957](https://github.com/microsoft/vscode-documentdb/pull/1142#discussion_r4753656957) | Skill docs describe a deleted hook and an old selection shape | Confirmed                                             | Low        | Fix: update both docs                                                                        |

Nothing is Critical or High. The fixes worth doing in this PR are cheap ones: C2, C8, C9, C10,
C11, C12 and C13, plus C7 if you want it. C4 changes a spec contract, so it needs your decision
first. C5 is better as a tracked follow-up than as a change in this PR.

## Operator decisions (2026-12-01)

The operator accepted every recommendation in this document, except C11 (option C, won't fix)
and C12 (won't fix in #1142; tracked in #382 and the accessibility PR #1147 for release 1.2.0).
These decisions are binding work items. The C4 decision approves changing the Tree key format,
which `02-rdg-execution-plan.md:669` specified, and the test that pins it.

| WI     | Comments | Accepted option                                                                                                                                                     | Outcome                             |
| ------ | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| WI-R1  | C4       | A: Tree keys from page position, `JSON.stringify([index, ...segments])`; update the key-format test and docs                                                        | Code commit + reply                 |
| WI-R2  | C2, C6   | A: after a replacement page, refocus a surviving Tree cell (root ancestor, same column, else row 0), only if focus was on the body or in the grid; interaction test | Code commit + reply on both threads |
| WI-R3  | C7       | A: memoize the sorted parent-to-children index on `nodes`; traverse on `expandedKeys`                                                                               | Code commit + reply                 |
| WI-R4  | C8       | A: `current` on the last `BreadcrumbButton`, no `onClick`                                                                                                           | Code commit + reply                 |
| WI-R5  | C9       | A: Tooltip `relationship="label"` "Level up", remove `aria-label`, regenerate l10n                                                                                  | Code commit + reply                 |
| WI-R6  | C10      | A: always close the UDP socket in `close()`; no regression test                                                                                                     | Code commit + reply                 |
| WI-R7  | C13      | A: remove both hook references, align the refs pitfall, update the selection shape                                                                                  | Docs commit + reply                 |
| WI-R8  | C5       | Keep the PR change; open a follow-up issue for option A (insert-only first Add save), linked to the `upsertDocument` TODO                                           | Issue + reply                       |
| WI-R9  | C1, C3   | No change; already fixed (`9eb782bd7`, decision 0004 R5 / `c09cdb6d`)                                                                                               | Reply only                          |
| WI-R10 | C11      | C: won't fix; the Tree view's Type column shows the full type, and the full value tells them apart                                                                  | Reply only                          |
| WI-R11 | C12      | Won't fix in #1142; covered by #382 and #1147 (milestone 1.2.0)                                                                                                     | Reply only                          |

---

## C1: Table, focus lost after keyboard step-in

- **Thread:** <https://github.com/microsoft/vscode-documentdb/pull/1142#discussion_r4719030349> (resolved)
- **File:** `src/webviews/documentdb/collectionView/components/resultsTab/DataViewPanelTable.tsx`
- **Claim:** pressing Enter to step into an object unmounts the focused column, which leaves focus on the document body.

**Verification: already fixed.** Commit `9eb782bd7` ("restore keyboard step-in focus (WI-G3-3)") landed about 5 hours after the comment.

- `CollectionView.tsx:778-825` records the row key and destination path for a keyboard step-in. A `focusin` listener cancels the request if focus leaves the results area.
- `CollectionView.tsx:442-469` creates `setTableFocusRequest({ page: result, rowKey })` only for the matching response.
- `DataViewPanelTable.tsx:74-90` acts only if focus is on the body or inside the grid. It then calls `setActivePosition({ idx: 0, rowIdx }, { shouldFocus: true })`.
- Reproduced with the real RDG beta.64 in jsdom. Without the focus request, focus ended on `BODY`. With it, focus moved to `gridcell row=2 col=1`.
- The existing tests at `CollectionView.test.tsx:572` and `DataViewPanelTable.test.tsx:285` cover this.

**Left as designed:** pointer step-in doesn't move focus. If the stepped-into row is missing from the nested page, focus stays on the body.

**Severity:** Nit, because it's fixed.

**Recommendation:** reply with a link to `9eb782bd7` and the two tests. Keep the thread resolved.

**WI-R9 done (2026-12-01), existing commit `9eb782bd7`:** The operator accepted the existing
keyboard step-in fix and its two tests. [Reply posted](https://github.com/microsoft/vscode-documentdb/pull/1142#discussion_r4755487506);
no code or tests changed, and the thread state was left alone.

---

## C2: Tree, focus lost when replacement results arrive (C6 is a duplicate)

- **Thread:** <https://github.com/microsoft/vscode-documentdb/pull/1142#discussion_r4719030434>
- **File:** `src/webviews/documentdb/collectionView/components/resultsTab/DataViewPanelTree.tsx:136`
- **Claim:** when new Tree results arrive while a descendant cell has focus, `useTreeRows` collapses every branch and the focused cell is removed. Focus ends up outside the grid.

**Verification: confirmed and reproduced.**

- `useTreeRows.ts:74-76` collapses everything whenever a new array arrives, even when the contents are identical:
  ```ts
  if (state.nodes !== nodes) {
      setState({ nodes, expandedKeys: COLLAPSED_KEYS });
  }
  ```
- `CollectionView.tsx:497-500` creates a new `treeNodes` array for every Tree response.
- RDG's `useActivePosition.ts:91-97` resets an out-of-bounds active position but never sets `positionToFocus`. Nothing moves focus to a cell that still exists.
- Reproduced with the real RDG. Focus was on `gridcell row=3 col=2 text=42`. After a refresh with identical data it was on `BODY`, with 1 row showing. A focused root row keeps focus, because root keys don't change.
- No other code restores focus. The Tree's focus handling covers only expander clicks and Enter (`DataViewPanelTree.tsx:64-67`, `:128`).

**How users hit it:** Run, Refresh and paging all start outside the grid. The user has to move focus into an expanded descendant while a slow response is still loading. That's uncommon, but it breaks the "never leave focus on a removed DOM node" requirement in `migration-parity.md` (W09, R07).

**Severity:** Low to Medium. Screen-reader users lose their place, but only within a narrow timing window.

| Option                                                                                                                                                                                                                                          | Pros                                                                            | Cons                                                                                | Size                     |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------ |
| **A. Refocus a surviving cell.** On focus, record the node key and column index. After the reset, in a layout effect, act only if focus is on the body or in the grid: focus the root ancestor in the same column, or row 0 if there isn't one. | Keeps the collapsed-page policy (R03). Matches the Table focus-request pattern. | Adds one ref, one effect, and a test that renders the real RDG.                     | ~30–50 lines plus a test |
| **B. Keep expansion when results are identical.** Compare node keys and skip the collapse.                                                                                                                                                      | An identical refresh keeps the user's place.                                    | Changes policy R03. Focus is still lost when results change, so A is needed anyway. | Small, plus a decision   |
| **C. Won't fix.** Record it as a known limitation in `design.md`.                                                                                                                                                                               | No code.                                                                        | The W09 gap stays open.                                                             | Docs only                |

**Recommendation:** **A**, for the Tree only, with one interaction test: a delayed refresh while a descendant has focus. If it doesn't fit in this PR, do C and open a follow-up issue.
The same kind of loss can also happen in the Table when a delayed refresh changes the columns. Copilot didn't raise that case. Consider covering it in the same follow-up.

**WI-R2 done (2026-12-01), commit `5bafef2e7`:** `gpt-6.1-sol` implemented the operator-approved
same-column focus restore on collapsed replacement pages, without taking focus from outside
the grid. Advised (`claude-opus-5.5`, ~90% on the final revision) to focus the target cell
directly when RDG beta.64 sees unchanged coordinates and skips a focus request. One real-RDG
interaction test covers delayed refresh, outside focus, and the same-coordinate regression; 12
focused tests passed. Replies: [C2](https://github.com/microsoft/vscode-documentdb/pull/1142#discussion_r4755768619),
[C6](https://github.com/microsoft/vscode-documentdb/pull/1142#discussion_r4755768636) (duplicate).

---

## C3: Type tooltip on a span that can't take focus

- **Thread:** <https://github.com/microsoft/vscode-documentdb/pull/1142#discussion_r4719030494> (resolved, outdated)
- **File:** `src/webviews/documentdb/collectionView/components/resultsTab/TypedValueCell.tsx`
- **Claim:** keyboard focus lands on the outer grid cell, but the tooltip and `aria-describedby` sit on an inner span that can't take focus.

**Verification: already fixed.** Commit `c09cdb6d` made the change deliberately, following operator decision 0004 R5 (`decisions.md:148-150`). For values that are set, the tooltip is gone. A visually hidden full type name now comes before the value (`TypedValueCell.tsx:97`), and the glyph is `aria-hidden`. A focused cell is announced as, for example, "Int32 7".
Missing-field cells still put the tooltip on a span (`:86-87`), but "This field is not set" is part of the cell's accessible name, so screen readers still hear it. R5 keeps this on purpose.

**Severity:** Nit.

**Recommendation:** reply with links to R5 and `c09cdb6d`. Won't fix the missing-field tooltip.

**WI-R9 done (2026-12-01), existing commit `c09cdb6d`:** The operator accepted decision 0004 R5:
defined values expose their full type in the cell's accessible name.
[Reply posted](https://github.com/microsoft/vscode-documentdb/pull/1142#discussion_r4755489561);
no code or tests changed, and the thread state was left alone.

---

## C4: Tree keys repeat the full `_id`

- **Thread:** <https://github.com/microsoft/vscode-documentdb/pull/1142#discussion_r4731075196>
- **File:** `src/utils/documentGrid/toTreeNodes.ts:68`
- **Claim:** every descendant key and parent key contains the full canonical `_id`. A pathological composite `_id` produces about 62 MB of key text.

**Verification: confirmed and measured.**

- The extension host builds the nodes (`ClusterSession.ts:330`) and sends the full array to the webview over tRPC (`collectionViewRouter.ts:298`).
- The row key is `id:${documentId}`, the full EJSON of `_id` with no length limit (`documentIdentity.ts:90`). The root key is `JSON.stringify([rowKey])` (`toTreeNodes.ts:36`). Each descendant key is `JSON.stringify([rowKey, ...segments])` (`:68`). Because `parentKey` repeats the parent's key, the `_id` text appears twice per node.
- `main` used short keys (`${index}/${randomId}-${n}`), so this growth is new in the PR.
- The webview never reads the `_id` back out of a Tree key. It uses the keys only for Map and Set lookups.

| Case                                          | Nodes  | Key + parentKey | Serialized payload        |
| --------------------------------------------- | ------ | --------------- | ------------------------- |
| 1 doc, 1000-field `_id` (Copilot's case)      | 2,002  | 67.93 MB        | 98.72 MB                  |
| 500 docs × 50 fields, 1 KB string `_id`       | 58,500 | 113.69 MB       | 122.12 MB                 |
| 100 docs × 50 fields, 10-field compound `_id` | 12,700 | 4.86 MB         | 8.42 MB                   |
| 500 docs × 50 fields, ObjectId `_id`          | 58,500 | 6.06 MB         | 13.99 MB (43% of it keys) |

**Realism:** Azure DocumentDB caps `_id` at 2 KB, so Copilot's 19 KB `_id` can't exist there. On MongoDB 4.2 and later, `_id` is limited only by the 16 MB document size. An `_id` of 1–2 KB (a URL or a natural composite key) is legal on both. On a 500-row page that produces a message of more than 100 MB.

**Severity:** Medium. Typical pages are fine, but a legal input can stall both the host and the webview. Execution-plan risk A1 already listed this ("deep-tree payload size", `02-rdg-execution-plan.md:839`).

| Option                                                                                   | Pros                                                                                                                         | Cons                                                                                                                     | Size                     |
| ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------ |
| **A. Key by page position:** `JSON.stringify([index, ...segments])`                      | Key size no longer depends on `_id` size. Nothing reads `_id` from Tree keys. The Tree has no selection or document actions. | Changes the documented key format and the "independent of root document position" test (`02-rdg-execution-plan.md:669`). | S (~5 lines plus a test) |
| **B. Full `rowKey` on the root node only; descendants use `[rootOrdinal, ...segments]`** | The root keeps the document identity, and descendant keys stay small.                                                        | Two key formats to maintain.                                                                                             | S–M                      |
| **C. Send nested documents and build child nodes in the webview when a row is expanded** | Also removes the up-front node build, which the PR carried over from SlickGrid.                                              | Moves the conversion into the webview. Much larger change.                                                               | L                        |

**Recommendation:** **A** in this PR, after you confirm the contract change. Position-independent keys don't help at runtime today, because every new page starts collapsed (`useTreeRows.ts:73`). If the PR has to ship first, defer this with a tracked issue.

**WI-R1 done (2026-12-01), commit `67c5ef934`:** Tree keys now use the page index and typed
path segments, without repeating `_id`. The operator approved the contract change; advised
(`claude-opus-5.5`, ~90%) to remove Tree's unused identity argument and leave Table identity
unchanged. `mai-code-2` updated the existing contract tests, fixtures, and docs. No new tests;
7 Tree and 80 harness tests passed. [Reply posted](https://github.com/microsoft/vscode-documentdb/pull/1142#discussion_r4755543068).

---

## C5: Add mode, a falsy `_id` reaches the upsert and can overwrite a document

- **Thread:** <https://github.com/microsoft/vscode-documentdb/pull/1142#discussion_r4731075215>
- **File:** `src/webviews/documentdb/documentView/documentsViewRouter.ts:96`
- **Claim:** on the first save in Add mode, a falsy `_id` (`0`, `false`, `""` or `null`) now reaches `upsertDocument`. Its `replaceOne(..., { upsert: true })` can silently overwrite an existing document.

**Verification: the claim is true, but the overwrite already exists on `main`.**

- `main` checked truthiness: `if (documentBson['_id']) { documentId = documentBson['_id']; }`. HEAD checks whether `_id` is present: `Object.prototype.hasOwnProperty.call(documentBson, '_id') ? EJSON.stringify(documentBson._id) : ''`. The change came in commit `8cc23e156` (WI-G3-1).
- This PR doesn't change `ClustersClient.upsertDocument` (`ClustersClient.ts:1215-1250`). It always runs `replaceOne({ _id }, doc, { upsert: true })`. A TODO there already asks for a dedicated insert function.
- The router has no Add or Edit mode, so every save targets the `_id` written in the editor.

| Add-mode input                        | `main`                                               | HEAD                                                                        |
| ------------------------------------- | ---------------------------------------------------- | --------------------------------------------------------------------------- |
| No `_id`                              | Generates a new ObjectId and inserts                 | Same                                                                        |
| `{_id: 5}` (truthy)                   | **Silently overwrites an existing `_id: 5`**         | Same                                                                        |
| `_id` of `0`, `false`, `""` or `null` | Ignores the `_id` and saves under a new ObjectId     | Saves with the correct `_id`, and overwrites a document that already has it |
| Edit a document with a falsy `_id`    | **Silently creates a duplicate** (High in review R1) | Fixed                                                                       |

There is no test for an Add save whose `_id` matches an existing document.

**Severity:** Medium. Silent overwrite is real data loss, but it has always happened for every truthy `_id`. The PR adds four rare values to that set and fixes a more likely duplicate bug, so overall it is an improvement.

| Option                                                                                                                                                                                          | Pros                                                                                                          | Cons                                                                                          | Size                     |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------ |
| **A. Insert-only first save.** Pass `isNew` to `saveDocument` and add `ClustersClient.insertDocument` (`insertOne`). Show duplicate-key errors (E11000). Later saves target the returned `_id`. | Fixes the root cause for every `_id`. Resolves the existing TODO. Can also handle `_id` changes in Edit mode. | Touches the webview, router and client. Adds a new l10n string.                               | ~60–100 lines plus tests |
| **B. Revert to the truthiness check**                                                                                                                                                           | Removes the four new overwrite cases.                                                                         | Brings back the High-severity R1 duplicate bug, which is the more likely of the two.          | ~5 lines                 |
| **C. `replaceOne` without upsert when an `_id` is present**                                                                                                                                     | Edit can't create stray documents.                                                                            | Breaks Add with a user-chosen `_id` unless you also do A. Doesn't fix overwrites in Add mode. | ~15 lines                |

**Recommendation:** keep the PR change. Reply that the overwrite already exists for every `_id`, that this PR adds only the four falsy values, and that it fixes a worse duplicate bug. Open a follow-up issue for **A**, linked to the `upsertDocument` TODO. If the reviewer insists on a fix in this PR, A is the right one, not B.

**WI-R8 done (2026-12-01), no code commit:** The operator kept the #1142 fix and deferred
insert-only first saves to [#1153](https://github.com/microsoft/vscode-documentdb/issues/1153).
`mai-code-2-flash` filed it via the GitHub REST API after `gh issue create` failed, and
[posted the C5 reply](https://github.com/microsoft/vscode-documentdb/pull/1142#discussion_r4755576445).
No tests or product code changed.

---

## C6: Tree refresh collapses branches and loses focus

- **Thread:** <https://github.com/microsoft/vscode-documentdb/pull/1142#discussion_r4731075237>
- **File:** `src/webviews/documentdb/collectionView/components/resultsTab/useTreeRows.ts:75`

**Verification:** this is a **duplicate of C2**. It points at the same reset in `useTreeRows.ts:73-76`. It adds a correct point about RDG: its out-of-bounds reset doesn't request focus on a replacement cell, even at beta.64.

**Severity:** see C2.

**Recommendation:** reply "tracked in C2" (link the C2 thread) and resolve both threads with the same fix.

---

## C7: The Tree index is rebuilt on every expand

- **Thread:** <https://github.com/microsoft/vscode-documentdb/pull/1142#discussion_r4731075251>
- **File:** `src/webviews/documentdb/collectionView/components/resultsTab/useTreeRows.ts:78`
- **Claim:** grouping and sorting depend only on `nodes`, but `getVisibleTreeRows(nodes, expandedKeys)` repeats them on every expand.

**Verification: confirmed, but the cost is small.** `useTreeRows.ts:23-34` groups every node and sorts every list of siblings with `localeCompare`, including collapsed ones. Measured in Node without React, averaged over 10 expands:

| Page                 | Nodes  | Current, per expand | Memoized, per expand | One-time index |
| -------------------- | ------ | ------------------- | -------------------- | -------------- |
| 100 docs × 25 fields | 6,600  | 1.28 ms             | 0.031 ms             | 2.24 ms        |
| 100 docs × 50 fields | 11,700 | 1.25 ms             | 0.033 ms             | 1.52 ms        |
| 500 docs × 50 fields | 58,500 | 7.70 ms             | 0.020 ms             | 11.95 ms       |

Even the worst case is under one 16 ms frame. Long `_id` keys (C4) make the Map lookups slower, so fixing C4 helps here too.

**Severity:** Low.

| Option                                                                                                                 | Pros                                                                          | Cons                                             | Size      |
| ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------ | --------- |
| **A. Split into `buildTreeIndex(nodes)`, memoized on `[nodes]`, plus a traversal memoized on `[index, expandedKeys]`** | Expanding becomes almost free. Low risk, and the existing tests keep passing. | One more `useMemo`.                              | ~15 lines |
| **B. Sort once on the host in `toTreeNodes`**                                                                          | Takes the sorting off the UI thread.                                          | Changes what the host guarantees to the webview. | S–M       |
| **C. Won't fix**                                                                                                       | No change.                                                                    | Keeps the small amount of wasted work.           | —         |

**Recommendation:** **A**, which is cheap and safe. C is also defensible, given the measurements.

**WI-R3 done (2026-12-01), commit `e70794034`:** `mai-code-2` split index construction from
traversal as the operator approved. The Tree rebuilds the sorted index only when `nodes` changes;
expand/collapse reuses it and preserves visible row order. No new tests; 11 focused tests passed
with the existing assertions retained. [Reply posted](https://github.com/microsoft/vscode-documentdb/pull/1142#discussion_r4755618873).

---

## C8: The last breadcrumb isn't marked as current

- **Thread:** <https://github.com/microsoft/vscode-documentdb/pull/1142#discussion_r4731075266>
- **File:** `src/webviews/documentdb/collectionView/components/toolbar/ToolbarTableNavigation.tsx:119`

**Verification: confirmed. `main` has the same line.** Every crumb is `<BreadcrumbButton onClick={() => jumpToLevel(index)}>`, and no crumb gets `current`. The pattern Copilot cites exists in `DashboardBreadcrumb.tsx:22-25`: `current={...}` and `onClick={current ? undefined : ...}`. In Fluent, `current` sets `aria-current="page"`. Clicking the last crumb today changes nothing on screen, but it still sends a `stepIn` telemetry event with `source: 'breadcrumb'`.

**Severity:** Low.

| Option                                                       | Pros                                                                 | Cons                                     |
| ------------------------------------------------------------ | -------------------------------------------------------------------- | ---------------------------------------- |
| **A. `current={isLast}` and no `onClick` on the last crumb** | Two lines. Matches the Dashboard. Removes the no-op telemetry event. | None.                                    |
| **B. Set `aria-current` only**                               | Smallest change.                                                     | Keeps the no-op click and its telemetry. |
| **C. Show the last crumb as plain text**                     | Clear.                                                               | Looks different from the other crumbs.   |

**Recommendation:** **A**.

**WI-R4 done (2026-12-01), commit `be840c6b6`:** `gpt-6-luna` marked the final crumb current
and removed its click handler so it no longer reports a no-op step-in. The operator approved
option A. Ancestor navigation is unchanged; no tests added, and 80 harness tests passed.
[Reply posted](https://github.com/microsoft/vscode-documentdb/pull/1142#discussion_r4755550580).

---

## C9: The help says "Level Up", but the button's accessible name is "Up"

- **Thread:** <https://github.com/microsoft/vscode-documentdb/pull/1142#discussion_r4731075276>
- **File:** `src/webviews/documentdb/collectionView/components/toolbar/ToolbarTableNavigation.tsx:132`

**Verification: confirmed.** Help text added in this PR (`ada44f40`, WI-G2-4) says "Use Level Up to return one level…". The button (`:100-103`) has `aria-label={l10n.t('Up')}`, and its Tooltip uses `relationship="description"`, so "Level up" is only a description. The button is icon-only, so WCAG 2.5.3 (Label in Name) doesn't strictly apply. Still, a voice-control user who says "click Level up" won't match it, and the help text doesn't match what screen readers announce.

**Severity:** Low.

| Option                                                                                                  | Pros                                                                    | Cons                                         |
| ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | -------------------------------------------- |
| **A. Tooltip `relationship="label"` with "Level up", remove the `aria-label`, then run `npm run l10n`** | The standard Fluent pattern for icon-only buttons. Name and help match. | "Up" leaves the l10n bundle (no cost).       |
| **B. Change the `aria-label` to "Level up" and keep the description**                                   | Minimal change.                                                         | Screen readers announce the same text twice. |
| **C. Change the help text to "Up"**                                                                     | No l10n change.                                                         | "Up" is a less clear name.                   |

**Recommendation:** **A**.

**WI-R5 done (2026-12-01), commit `2caae4e56`:** `gpt-6-luna` implemented the operator-approved
Tooltip label, so the button's name matches the help without a separate `Up` label. Updated only
the existing navigation scenario selector, not its behavior assertions; 80 harness tests passed.
`npm run l10n` removed only the generated `Up` key.
[Reply posted](https://github.com/microsoft/vscode-documentdb/pull/1142#discussion_r4755640159).

---

## C10: The test DNS stub leaks a UDP socket after a failed bind

- **Thread:** <https://github.com/microsoft/vscode-documentdb/pull/1142#discussion_r4753656709>
- **File:** `packages/documentdb-js-srv-resolver/src/test/dnsStubServer.ts:71`

**Verification: confirmed.** `dgram.createSocket` allocates the handle in the constructor. When `bind()` fails with `EADDRINUSE`, `udpBound` stays `false`, so `close()` skips `this.udp.close()`. `start()` retries with a new stub up to 9 times, which leaves the failed socket open on each retry.

Repro script (Node):

```js
const dgram = require('node:dgram');
const a = dgram.createSocket('udp4');
a.bind(0, '127.0.0.1', () => {
    const port = a.address().port;
    const before = process._getActiveHandles().length;
    const b = dgram.createSocket('udp4');
    b.once('error', (e) => {
        setTimeout(() => {
            console.log('bind error:', e.code);
            console.log('handles before second socket:', before, 'after failed bind (not closed):', process._getActiveHandles().length);
            b.close(() => { a.close(); });
        }, 50);
    });
    b.bind(port, '127.0.0.1');
});
```

```
bind error: EADDRINUSE
handles before second socket: 3 after failed bind (not closed): 4
```

A second run showed that an unbound socket left open does **not** keep the process alive, so the test runner won't hang. The cost is at most 9 descriptors per `start()`, and only when a randomly chosen port is already taken. `close()` on an unbound dgram socket doesn't throw.

**Severity:** Low (test-only, rare, bounded).

| Option                                                                                                                | Pros                                    | Cons                                                                                                         | Size      |
| --------------------------------------------------------------------------------------------------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------ | --------- |
| **A. Always close the UDP socket in `close()`: drop the `udpBound` guard and track only whether it's already closed** | Correct, simple, and removes one field. | None.                                                                                                        | ~5 lines  |
| **B. Close the UDP socket in the `bind` error path before rejecting**                                                 | Fixes the leak where it happens.        | Two close paths to keep in sync.                                                                             | ~5 lines  |
| **C. A + a collision regression test** (pre-bind a port and force `start()` to choose it)                             | Copilot's full request.                 | `randomInt` must be injectable or mocked to force the collision, and the test checks a private handle count. | ~30 lines |

**Recommendation:** **A**. Skip the regression test: it would need a seam added just for the test, and it would check Node internals, not product behavior.

**WI-R6 done (2026-12-01), commit `9722e1f20`:** `gpt-6-luna` made `close()` close the UDP
socket even after a bind failure. The operator approved option A and no new regression test.
Two existing parameterized tests now expect a close per failed attempt, retaining all retry,
error identity, and idempotence coverage; all 28 focused tests passed. Advised
(`claude-opus-5.5`, ~90%) that the cleanup preserves the Node socket lifecycle and TCP handling.
[Reply posted](https://github.com/microsoft/vscode-documentdb/pull/1142#discussion_r4755583278).

---

## C11: Code and CodeWithScope share the same glyph

- **Thread:** <https://github.com/microsoft/vscode-documentdb/pull/1142#discussion_r4753656794>
- **File:** `src/webviews/documentdb/collectionView/components/resultsTab/TypedValueCell.tsx:36`

**Verification: partially confirmed.** In the glyph map (`:12-40`), `code` and `codewithscope` both use `</>`. This is the only collision between two real BSON types (`_unknown_` and `unknown` both map to `??` on purpose). `main` had the same collision (`content: '</>'` in the old SCSS), but its hover tooltip told the two apart. Decision R5 removed that tooltip on purpose. If the value isn't truncated, it still shows the difference (`{"code":…}` vs `{"code":…,"scope":…}`). The Tree view's "Type" column (`DataViewPanelTree.tsx:84-86`) shows the full type name.

**Severity:** Low. CodeWithScope is rare and deprecated.

| Option                                                               | Pros                                          | Cons                                                             |
| -------------------------------------------------------------------- | --------------------------------------------- | ---------------------------------------------------------------- |
| **A. A distinct glyph for CodeWithScope, such as `{</>}` or `</>+`** | A one-line change that removes the ambiguity. | One more symbol for users to learn.                              |
| **B. Bring back a hover-only tooltip on the glyph**                  | Shows the full name.                          | Goes against decision R5.                                        |
| **C. Won't fix; point to the Tree view's Type column**               | No change.                                    | The two stay ambiguous in the Table when the value is truncated. |

**Recommendation:** **A**. C is acceptable if you'd rather not add glyphs.

**Operator decision (2026-12-01):** **C**, won't fix (WI-R10).

**WI-R10 done (2026-12-01), no code commit:** The
[reply](https://github.com/microsoft/vscode-documentdb/pull/1142#discussion_r4755480841)
records the operator's option C: CodeWithScope is rare and deprecated, and is distinguishable by
its full value or the Tree view's Type column. No tests added; thread left unchanged.

---

## C12: The type glyph at 40% opacity doesn't meet text contrast requirements

- **Thread:** <https://github.com/microsoft/vscode-documentdb/pull/1142#discussion_r4753656866>
- **File:** `src/webviews/documentdb/collectionView/components/resultsTab/TypedValueCell.tsx:62`

**Verification: confirmed. `main` uses the same `opacity: 0.4`.** The glyphs are text ("Ab", "i32") at `fontSize: 'smaller'`, so the 4.5:1 text contrast requirement (WCAG 1.4.3) applies. They carry meaning for sighted users, so they don't count as decoration. Blended colour = 0.4·fg + 0.6·bg:

| Theme               | fg / bg           | 40%        | 60%  | 70%  | 100%  |
| ------------------- | ----------------- | ---------- | ---- | ---- | ----- |
| Dark Modern         | #CCCCCC / #1F1F1F | **2.79:1** | 4.59 | 5.71 | 10.26 |
| Light Modern        | #3B3B3B / #FFFFFF | **2.14:1** | 3.50 | 4.54 | 11.20 |
| High Contrast Dark  | #FFFFFF / #000000 | **3.66:1** | —    | —    | —     |
| High Contrast Light | #292929 / #FFFFFF | **2.35:1** | —    | —    | —     |

The selected-row background lowers these values further. The full type name is available to screen readers and in the Tree view's Type column, but sighted Table users have no other way to see it.

**Severity:** Low to Medium. It fails in every theme, including High Contrast, but it isn't new.

| Option                                                                       | Pros                                                                            | Cons                                                                       |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| **A. Replace the opacity with `color: var(--vscode-descriptionForeground)`** | Still looks secondary. Each theme, High Contrast included, supplies the colour. | Each theme needs a visual check, and the contrast in each wasn't measured. |
| **B. Use opacity 0.7**                                                       | Passes in the four themes measured (Light Modern only just).                    | Opacity combines unpredictably with selection and focus backgrounds.       |
| **C. Use full opacity (Copilot's suggestion)**                               | Always passes.                                                                  | The glyph competes with the value for attention.                           |

**Recommendation:** **A**. Check it in Dark, Light and High Contrast through the L2-dev scenarios.

**Operator decision (2026-12-01):** won't fix in #1142. The glyph contrast is tracked in #382 and
handled by the accessibility PR #1147 for release 1.2.0 (WI-R11).

**WI-R11 done (2026-12-01), no code commit:** The
[reply](https://github.com/microsoft/vscode-documentdb/pull/1142#discussion_r4755481100)
links #382 and #1147 (milestone 1.2.0), as the operator directed. No tests added; thread left
unchanged.

---

## C13: The skill docs describe the deleted hook and the old selection shape

- **Thread:** <https://github.com/microsoft/vscode-documentdb/pull/1142#discussion_r4753656957>
- **File:** `.github/skills/react-webview-architecture/SKILL.md:123`

**Verification: confirmed.**

- This PR deletes `useHideScrollbarsDuringResize.ts`, and nothing under `src/` references it anymore. Two docs still describe it: `SKILL.md:210` (hook table) and `references/REACT_ARCHITECTURE_GUIDELINES.md:772-780` (example).
- `SKILL.md:243`, pitfall 1 ("Forgetting refs with third-party components → stale data"), contradicts the new "Event Handler Freshness" section at `:120-125`, which says refs should be the exception.
- `REACT_ARCHITECTURE_GUIDELINES.md:130-133` still shows `selectedDocumentObjectIds` / `selectedDocumentIndexes`. The current shape is `{ readonly selectedRowKeys: readonly string[] }` (`collectionViewContext.ts:326`).

**Severity:** Low. Agents that follow the stale docs would write code that doesn't compile, or would add unnecessary refs.

| Option                                    | Pros                                       | Cons                                                          |
| ----------------------------------------- | ------------------------------------------ | ------------------------------------------------------------- |
| **A. Make the three edits Copilot lists** | The docs match the code. Docs-only change. | None.                                                         |
| **B. Remove only the hook references**    | Smallest change.                           | Leaves the pitfall contradiction and the old selection shape. |

**Recommendation:** **A**.

**WI-R7 done (2026-12-01), commit `8bc293a77`:** Removed both references to the deleted hook,
aligned the refs pitfall with the event-handler freshness guidance, and updated the selection
example to `selectedRowKeys`. The operator accepted option A; `gpt-6-luna` implemented the
docs-only changes. No tests added. [Reply posted](https://github.com/microsoft/vscode-documentdb/pull/1142#discussion_r4755513673).

## Verification for the review-fix PR (#1152)

- **Case 1:** `npm run build`, 61 focused Vitest tests, and 80 browser-harness tests passed.
- **Case 2:** `npm run l10n`, `npm run prettier-fix`, `npm run l10n:check`, `npm run lint`,
  `npm run build`, `npm run typecheck:tests`, `npx vitest run`, and `npm run package` passed after
  the rechecks below. Full Vitest: 431 files, 10,117 passed, 8 skipped.
- Formatting landed separately in `2e018004d`. The WI-R2 test-only lint correction in
  `1d31b5fcc` did not change product behavior. A temporary PATH entry for the existing Git for
  Windows OpenSSL resolved the OIDC harness setup failure. One unrelated Fluent UI import test
  timed out on the first full rerun; it passed alone and on the next full run without changes.
- The real-grid interaction was tested in jsdom, not in an installed VS Code workbench or with a
  screen reader.
