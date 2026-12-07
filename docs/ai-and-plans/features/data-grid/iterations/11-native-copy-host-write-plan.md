---
feature: data-grid
kind: plan
status: active
created: 2026-12-07
prs: [1179]
code:
  - src/documentdb/ClusterSession.ts
  - src/documentdb/ClusterSession.test.ts
  - src/utils/documentGrid/types.ts
  - src/webviews/documentdb/collectionView/collectionViewController.ts
  - src/webviews/documentdb/collectionView/collectionViewController.test.ts
  - src/webviews/documentdb/collectionView/CollectionView.tsx
  - src/webviews/documentdb/collectionView/CollectionView.test.tsx
  - src/webviews/documentdb/collectionView/components/resultsTab/DataViewPanelTable.tsx
  - src/webviews/documentdb/collectionView/components/resultsTab/DataViewPanelTree.tsx
  - src/webviews/documentdb/collectionView/components/resultsTab/useFocusedCellCopyFallback.ts
  - build/verification/browser/**
---

# Native Copy through a host clipboard write — development plan

**Approved by the operator on 2026-12-07.** Implements
[decision 0012](../decisions.md#0012---native-value-copy-uses-a-host-clipboard-write), variant 1b
of the [native Copy value source report](./10-native-copy-value-source.md). The work items below
are accepted.

- **Branch:** `dev/tnaum/grid-copy-focus` (draft PR #1179), on top of its existing commits.
- **Endpoint:** local commits only. Do not push. The PR stays in draft.
- **Authorized:** updating the PR #1179 description to match (WI-5).

## Target behavior

| Focused target                                                      | Local session                                                                   | Remote session (`vscode.env.remoteName` set)                                         |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Table or Tree header, Tree **Field** or **Type** cell               | Label supplied with `setData`, synchronously (unchanged from #1179)             | Same                                                                                 |
| Table data cell or Tree **Value** cell, current page, populated     | Cancel native Copy without data; the host writes the value one round trip later | Supply the placeholder with `setData`, cancel; the host overwrites it with the value |
| Value cell that is missing (field absent) or on a stale page        | Unchanged #1179 no-op path; no host call                                        | Same; no placeholder                                                                 |
| Focus in the query editor, JSON view, an input, or outside the grid | Not handled by the grid (unchanged)                                             | Same                                                                                 |

Placeholder text, approved verbatim:
`DocumentDB: value not copied yet. Copy the cell again if you see this.`

## Invariants

1. Copy ownership follows focus in the capture phase and stops propagation, exactly as in #1179.
2. The host call is posted **after** the Copy event (next task), never from inside the listener.
   Otherwise the value could reach the clipboard before the placeholder and be overwritten.
3. Rendered pages carry no `copyText`. The host remains the only formatter for values:
   `ClusterSession.getGridCellCopyText` and `formatGridValue` are unchanged.
4. Context-menu **Copy Cell Value** and **Copy As** are unchanged, and so is the host's
   `copyGridCell` resolution, including its stale-page guard.
5. Missing and stale values make no host call and supply no placeholder.

## Work items

Suggested models follow the lead skill's tiers; the advisor confirms or changes them in the
planning consultation.

### WI-1 — Remote-session flag in the Collection View configuration

- **Goal:** the webview knows at startup whether the window is connected to a remote.
- **Scope:** add `isRemoteSession: boolean` to `CollectionViewWebviewConfigurationType`, computed
  in `openCollectionWebview` as `vscode.env.remoteName !== undefined`, and excluded from the
  caller-supplied `initialData` type like the other computed fields. Update every place that
  builds this configuration type (unit-test configs and the browser scenario default config);
  find them by searching, not from this list.
- **Tests:** `collectionViewController.test.ts` pins `false` when `remoteName` is undefined and
  `true` for `ssh-remote`, following the existing `Object.defineProperty(vscode.env,
'remoteName', …)` pattern used in the connection diagnostics tests.
- **Suggested model:** `gpt-6.1-terra`.
- **Depends on:** none.

**Done (2026-12-07), commit `4d5d0ed62`:** Collection View startup config now carries the
host-derived remote-session flag, without changing Copy yet. The operator approved the exact
`remoteName !== undefined` check; preflight confirmed it (advisor `claude-opus-5.5`, high
confidence). Implemented by `gpt-6.1-terra` as advised. Added controller cases for local,
SSH remote, and a defined empty name; 49 focused tests passed.

### WI-2 — Native Copy for value cells uses the host write

- **Goal:** the behavior in [Target behavior](#target-behavior).
- **Scope:** `useFocusedCellCopyFallback.ts`, `DataViewPanelTable.tsx`, `DataViewPanelTree.tsx`,
  `CollectionView.tsx`, and their tests. Value cells stop reading `copyText`: `CollectionView`
  keeps its synchronous current-page and populated-cell checks, and starts the existing
  `copyGridCell` mutation in the next task when they pass. The placeholder is a webview
  `l10n.t(...)` string, supplied only when `configuration.isRemoteSession` is true. Labels keep
  their synchronous path. Leave the `copyText` field and the host precompute in place for WI-3,
  so this commit builds. Update the hook's comments to match.
- **Proposed interface** (the advisor confirms or replaces it before the first prompt): the
  panels' `getCopyText` prop becomes
  `startValueCopy?: (address: GridCellAddress) => { readonly placeholder?: string } | undefined`.
  It returns `undefined` when there is nothing to copy (missing or stale). Otherwise it has
  scheduled the host write for the next task and returns the placeholder to supply, if any. The
  hook supplies the placeholder when present, then cancels and stops propagation.
- **Tests:**
  - local value copy: `preventDefault`, no `setData`, `copyGridCell` not called synchronously and
    called exactly once with the address after timers run;
  - remote value copy: `setData('text/plain', <placeholder>)` and `preventDefault`, then
    `copyGridCell` once after timers run;
  - headers and Tree Field/Type cells: label via `setData`, no host call;
  - missing and stale values: no `setData`, no `preventDefault`, no host call;
  - the #1179 regression (query editor focused before the cell) still passes;
  - browser scenario: restore the fixture
    `'mongoClusters.collectionView.copyGridCell': { type: 'mutation', results: [null] }` and add
    a `calls` scenario: focus a value cell, press `Control+C`, expect one `copyGridCell` call with
    the cell's address.
- **Existing tests that change:** `DataViewPanelTable.test.tsx`,
  `DataViewPanelTree.focus.test.tsx` and `CollectionView.test.tsx` pin #1179's synchronous value
  text. Moving them to decision 0012's behavior is approved; keep their ownership, label and
  stale-page assertions.
- **Suggested model:** `gpt-6.1-sol` (cross-module change with event-ordering constraints).
- **Depends on:** WI-1.

**Done (2026-12-07), commit `b47bf6841`:** Native value Copy uses the existing host writer
in a later task. The operator approved remote-only placeholder text, local cancellation
without data, and moving the pinned tests to decision 0012. The advisor confirmed
`startValueCopy` and timer scheduling rather than a synchronous call or microtask, then
approved the diff (advised `claude-opus-5.5`, high confidence). Implemented by `gpt-6.2-sol`
per the operator's replacement of `gpt-6.1-sol`. Added six net tests for value Copy,
ordering and reporting, and the static no-ID scenario. Focused runs passed: 68 source and
83 browser-scenario contract tests; the live journey and workbench gates remain pending.

### WI-3 — Remove the host-side precompute

- **Goal:** pages are back to their pre-#1179 size and shaping cost.
- **Scope:** `ClusterSession.getCurrentPageAsTree` and `getCurrentPageAsTable` return the shaped
  page without the per-node and per-cell `copyText` maps; remove `copyText` from `GridCellValue`
  in `types.ts`; remove any remaining `copyText` from test fixtures. Search the repository for
  `copyText` to find every use.
- **Tests:** `ClusterSession.test.ts` assertions that read `copyText` move to
  `getGridCellCopyText(address)` with the same expected literals, so the value-correctness intent
  is kept.
- **Suggested model:** `gpt-6.1-terra`.
- **Depends on:** WI-2.

**Done (2026-12-07), commit `db9fa8dc8`:** Removed the Table and Tree literal precompute
and the `copyText` payload field. The operator approved retaining the existing host resolver;
the advisor confirmed the targeted removal, and the leader verified the resolver stayed
unchanged against the diff (high confidence). Implemented by `gpt-6.1-terra` as advised.
No new tests; the existing shell-literal assertions now exercise host resolution instead.
All 22 focused `ClusterSession` tests passed.

### WI-4 — Correct the documentation and the skill note

- **Goal:** no document still claims synchronous page literals or that cancelling Copy without
  data can clear the clipboard.
- **Scope:**
  - `.github/skills/react-webview-architecture/SKILL.md`, the clipboard section added by #1179:
    keep the focus and selection warning. Replace "Do not cancel without supplying data, which can
    clear the clipboard" with: data can only be supplied synchronously during dispatch, cancelling
    without data leaves the clipboard unchanged, and an asynchronous value needs a separate write
    posted after the event. Reference decision 0012.
  - `docs/ai-and-plans/features/data-grid/design.md`: the Copy paragraph that describes page
    literals and the synchronous value transaction.
  - `docs/ai-and-plans/features/data-grid/README.md`: the verification-status paragraph about the
    2026-12-04 full-value correction.
  - `docs/user-manual/collection-view-querying.md`: change only if a statement becomes inaccurate.
- **Suggested model:** `gpt-6-luna`.
- **Depends on:** WI-2 and WI-3 (describes their result). May run in parallel with WI-3, as it
  touches no code.

**Done (2026-12-07), commit `6d4fbe6e5`:** Updated current documentation and the skill warning
to distinguish synchronous labels, local cancellation, and the remote placeholder followed
by the host write. The operator approved the documentation correction; the advisor identified
the second inaccurate README paragraph and the conflicting manual passage. The leader confirmed
both against the current behavior (high confidence). Implemented by `gpt-6.1-terra` instead of
`gpt-6-luna` as advised for cross-document accuracy. No tests added; historical evidence and the
decision 0011 entry are unchanged.

### WI-5 — PR description (leader)

- **Goal:** PR #1179's description matches the new behavior, for release notes.
- **Scope:** the leader edits the description (authorized): value Copy uses a host clipboard
  write; remote sessions show the placeholder until the value arrives; the page precompute is
  removed; the corrected clipboard claim; validation actually run; manual gates still pending.
  Say that the branch head with these commits has not been pushed yet.
- **Depends on:** WI-1 to WI-4.

**Done (2026-12-07), [draft PR #1179](https://github.com/microsoft/vscode-documentdb/pull/1179),
description only:** The operator authorized this final external edit, with no push and no change
to draft state. The leader (`gpt-6.2-sol`) updated the description with decision 0012, the
verified local checks and pending workbench gates, and confirmed the description and unchanged
draft head `4e947b933` by reading it back (high confidence). There is no code commit or new test
for this item.

## Operator gates (manual, after all items)

Only a running workbench can verify these. They are not blockers for the local endpoint; report
them as pending.

| Gate | Where                                     | Steps                                                                                                                                                                                                           | Expected                                                                                                          |
| ---- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| G1   | Desktop VS Code, Windows and macOS, local | Copy a Table value, a Tree Value, a header and a Tree Field/Type cell, then paste each. Copy a missing value. Focus the query editor, then a cell, then Ctrl+C. Check context-menu Copy As and **Edit → Copy**. | Values and labels paste correctly; a missing value leaves the clipboard unchanged; the cell wins over the editor. |
| G2   | Remote SSH or WSL                         | Ctrl+C on a value cell then an immediate Ctrl+V into the query editor; then paste again after a moment.                                                                                                         | The first paste is the value or the placeholder, never stale content; the second is the value.                    |
| G3   | Codespaces in a browser                   | Copy a value cell, then paste outside the browser.                                                                                                                                                              | The value. If not, the report's fallback is a webview `navigator.clipboard.writeText` write.                      |
| G5   | Windows, remote session                   | Copy a value cell, then open Win+V.                                                                                                                                                                             | Record whether the placeholder appears as its own history entry. Information only.                                |

## Verification

- Case 1 only (local endpoint): `npm run build` and focused Vitest runs for the files each item
  touches. Browser scenario definitions use their own config:
  `npx vitest run --config build/verification/browser/vitest.config.ts build/verification/browser/scenarios.test.ts`.
- Case 1 passed on `6d4fbe6e5`: build (45.69 s), 107 focused source tests across 5 files
  (9.40 s), and 83 static browser-scenario contract tests (3.42 s). The live browser journey
  and manual workbench gates did not run.
- WI-2 adds a localized string, so the later Case 2 handoff needs `npm run l10n`.

## Not in scope

- Telemetry that tells native Copy apart from context-menu Copy; gate G4 uses the existing
  `copyGridCell` RPC telemetry after release.
- Option 5 (webview formatting from raw BSON); it remains the documented fallback.
- Simplifying the missing-value no-op path to a plain cancel.
- The pre-existing O(nodes × depth) size of Tree `key` and `parentKey` paths.
- A placeholder in local sessions.
