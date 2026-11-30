---
feature: data-grid
kind: plan
status: active
prs: [1142]
created: 2026-11-30
---

# RDG UX execution: sizing trial, previews, copy, hover and Escape

## Authority and starting point

Execute the five items the operator approved in this run, using the current working tree,
[iteration 06](./06-rdg-ux-review.md) and [decision 0006](../decisions.md).
The operator explicitly requested this plan and its execution; the sizing policy itself
is **not** approved. The initial working tree was clean on `feature/rdg-migration`,
at `8182e886`; no uncommitted review/decision edits were present to preserve.
Do not push, change PR state, or modify unrelated work.

Leader: `gpt-6.1-sol`. Advisor explicitly chosen for this run: `claude-opus-5.5`.
Coding: `mai-code-2` for medium and simpler Sol work. Tools, builds, focused tests and
browser checks: `mai-code-2-flash`. Flag genuinely difficult Sol work before dispatch.
No coding uses an advisor-level model without operator permission.

Five accepted implementation items are counted below. Gates, planning, verification and
progress records are coordination, not extra accepted implementation scope.

## Schedule and stop

| Item | Goal | Dependencies | Recommended / actual model | Status |
| --- | --- | --- | --- | --- |
| WI-1 / O1 | Usable Table sizing prototype | Settled sizing interfaces | `mai-code-2` / pending | Design refinement |
| G-F5 | Operator sizing policy and cap verdict | Usable WI-1, supporting checks | Operator; preparation `mai-code-2-flash` | Pending |
| WI-2 / O2 | Two-field Table preview and Tree direct counts | G-F5 released | `mai-code-2` / pending | Queued |
| WI-3 / O3 | No substring selection; display-text copy | G-F5 released; WI-1 sizing follow-up finished | `mai-code-2` / pending | Queued |
| WI-4 / Hover | General hover opt-out plus reduced-motion override | WI-3; shared theme file | `mai-code-2` / pending | Queued |
| WI-5 / Escape | Polite entry hint, selection-first Escape | WI-4; shared Collection View file | `mai-code-2` / pending | Queued |

WI-2 may run alongside a later item only when their searched file ownership is disjoint.
Shared scenario/fixture pins count as overlap. All code changes go through coding workers,
review and separate item commits. Progress notes are committed separately as documentation.

**Mandatory operator stop G-F5:** as soon as WI-1 is usable, pause implementation.
Do not start WI-2 through WI-5, even if independent. Hand the operator the F5
**Default: Launch Extension (Vite)** test. The hybrid policy and 320 px automatic cap
are trials. Only an explicit operator **accept / adjust and retest / defer** verdict,
with the cap, releases this gate. An unavailable F5 session leaves the gate pending;
headless evidence is not approval.

## Planning and interface gate

The advisor searched the current code, pinned RDG source/types, consumers, tests,
fixtures and documentation. Its first proposal found that RDG ignores controlled
`columnWidths` during a drag: neighboring column definitions must have numeric widths
before RDG's resize handler runs. Its proposed native-only pane reflow also leaves
offscreen columns unreflowed. The first sizing proposal therefore does not clear the
advisor confidence gate and is **not authorized for coding**.

**Planning return (2026-11-30):** advisor
`c7ff33e1-6f8c-49e7-8e42-8d08073499f7`, `claude-opus-5.5`.
Initial consultation: 16m42s elapsed, 76 model requests / 15m50s summed, 547.2 AIU,
42s tool spans; no tests/builds. Tokens: input 11.2M, output 97k, cache-read 10.9M,
cache-write 268k; reasoning not reported by host. Leader requested a narrow same-agent
WI-1 revision, rather than sending its 65%-confidence first-pass design to a worker.
This is a technical gate, not generic reapproval of the operator's five-item scope.

**Operator clarification (2026-11-30):** keyboard resizing gets the same hold and
automatic-cap exemption as dragging. The new hover setting takes effect on reopening
Collection View; VS Code's effective reduced motion continues to update live.
These choices were made by the operator, explicitly, not inferred from silence.

## WI-1 / O1 - Sizing prototype

**Goal:** keep neighboring columns stable during a middle-header drag and at release,
while automatic columns reflow when the containing pane changes inline size.
Preserve explicit widths above the trial automatic cap, including keyboard widths.
Preserve explicit widths by key across pages of the same query/path, not unrelated results.

**Model recommendation:** `mai-code-2`; moderate event/state work with an exact
advisor-set design. Actual model and any substitution are recorded on dispatch.
If the refined design remains genuinely difficult Sol work, flag it separately.

**Searched initial ownership:** new `useStableColumnWidths.ts` and its focused test;
`DataViewPanelTable.tsx`; `dataViewPanelTable.scss`, all under
`src/webviews/documentdb/collectionView/components/resultsTab/`.
Existing `DataViewPanelTable.test.tsx` and step-in focus scenarios are acceptance pins.
No public/wire schema change is needed. Final exact interfaces and any revised ownership
must be appended here before the first worker prompt.

**Constraints:** do not freeze every auto column permanently, use a global `maxWidth`
that caps manual resizing, or treat height/scrollbar changes as pane resizing.
Do not replace/fork RDG or render all offscreen columns merely to measure them.
Keep current keyboard step-in focus. A substantive deviation goes back to the advisor.

**Acceptance:** middle-header left edge and neighbors do not drift during drag/release;
only automatic widths reflow after pane widening/splitting/restoring; manual widths survive;
all-manual and initially-offscreen cases remain valid; query/path resets do not break focus.
Test pointer and keyboard holds, cap exemption, scope reset and manual preservation.

**Commands:** `npx vitest run --project extension src/webviews/documentdb/collectionView/components/resultsTab/`;
`npm run build`. Supporting browser probe uses actual RDG; report measured pixel
changes, not only mocked hook assertions. Existing L2-dev Collection View scenarios
cover step-in focus. These checks support usability, not policy approval.

### G-F5 - Required operator test

In VS Code select **Default: Launch Extension (Vite)** and press F5.
Its existing `Watch` prelaunch task supplies the Extension Development Host.
Open a Collection View with narrow scalars, a long string, embedded values and
enough fields to include initially-offscreen columns.

1. Drag a middle header both ways; its left edge and neighbors stay still at release.
2. Widen the pane, toggle the sidebar, split it narrow, then restore it.
3. Check that automatic columns reflow and the explicitly dragged width survives.
4. Explicitly resize beyond 320 px, including Ctrl/Cmd+Arrow keyboard resizing.
5. Repeat with all columns manual and with initially-offscreen columns.
6. Change pages within the same query/path, then run another query and step into a field;
   explicit widths persist only within the intended scope and keyboard focus still works.

**Reply required:** accept / adjust and retest / defer, plus the automatic cap.
On adjustment, use a separately reviewed follow-up commit and repeat the gate.
On deferral, revert the prototype commit; do not silently choose a different policy.

## WI-2 / O2 - Table preview and Tree counts

**Goal:** compare small embedded documents in Table without formatting the whole subtree.
Preview the first two own enumerable fields in display order, one level deep.
Use short type placeholders for nested objects/arrays in their field positions.
Keep Table's top-level `array[N]` summary. Tree shows localized direct field/element
counts, reusing entries already collected for expansion; preserve its expansion limit.

**Model:** recommended `mai-code-2`; bounded host-side formatting, no package-source change.
**Ownership:** `src/utils/documentGrid/toTablePage.ts` and `.test.ts`,
`toTreeNodes.ts` and `.test.ts`; update directly affected pre-shaped fixture/scenario
pins when necessary, never silently accept materially misleading fixtures.
The advisor identified pins in `collectionViewFixtures.ts`, `scenarios.ts` and
`build/verification/browser/scenarios.test.ts`; confirm exact paths before dispatch.

**Proposed local interface:** `toObjectPreview(value: object, maxLength = 120): string`.
`GridCellValue` and the host/webview wire schema stay unchanged. The 120-character
budget is a trial, not a durable decision. Inspect at most one extra field for omission;
never read omitted values or enumerate all keys for a total. Bound keys/scalar strings
before escaping. Empty objects display `{}` without a false omission marker.
Localize count wording separately from literal braces, because l10n parses braces.

**Acceptance/tests:** distinct small addresses; bounded huge keys/strings; nested
`toJSON` never called; third/later getters never read; correct empty/singular/plural
Tree counts and unchanged expansion limit.
`npx vitest run --project extension src/utils/documentGrid/`.
Final wording/cheap BSON forms must be settled before the worker prompt.

## WI-3 / O3 - Display-text copy and pointer behavior

**Goal:** disable substring selection and the text cursor on Table/Tree read-only cells.
Ctrl/Cmd+C copies the active cell's rendered display text only, not a type glyph,
accessible type label, selected-row payload or raw BSON. An object preview copies as shown.
Typed copy, range selection and menus remain future work. This explicitly amends T11.

**Model:** recommended `mai-code-2`; local keyboard integration.
**Ownership:** Table/Tree components and their focused tests, Table SCSS,
`dataGridTheme.scss`, and a small shared copy helper only if justified.
No host-backed operation or public API is authorized.

**Technical gate:** advisor's initial keydown/clipboard proposal has unverified
workbench assumptions and a 60% first-pass forecast. Settle its precise behavior,
failure reporting and missing-field semantics before coding. Do not silently swallow
clipboard failure or substitute an unrelated copy route.

**Acceptance:** keyboard-only active cell copies exact visible text under Ctrl and Cmd;
Alt/Shift variants do not copy; headers are excluded; missing-field behavior is explicit;
no substring selection/I-beam; expander remains usable. Test through existing
render paths and verify clipboard in a real browser, then record workbench uncertainty.
Focused Table/Tree/copy tests under `resultsTab/`; no new menu/range scenarios.

## WI-4 / Hover - Opt-out and effective reduced motion

**Goal:** implement `documentDB.accessibility.disableHighlightOnHover`, boolean, default
`false`, in the Accessibility group. Description:
"Disable highlighting the row or item under the pointer. Reduced motion overrides this setting and disables hover highlights."
Suppress hover-only backgrounds/foregrounds when the setting is true **or** VS Code's
effective reduced motion is enabled; retain focus and selection.

**Model:** recommended `mai-code-2`; configuration plus theme plumbing.
**Ownership:** `package.json`, `settingsKeys.ts`, `collectionViewController.ts` and test,
`CollectionView.tsx`, `dataGridTheme.scss`,
`build/verification/browser/fixtures.ts`; settings contribution tests are pins.

**Exact config addition:** `disableHighlightOnHover: boolean` in
`CollectionViewWebviewConfigurationType`; settings key constant uses the exact spelling
above. Producer and typed fixture consumers must change together.
Use VS Code's live `body.vscode-reduce-motion` class, not just an OS media query.
Operator approved reopen-only timing for the new setting; reduced motion stays live.

**Acceptance:** both suppression conditions independently work, including selected-row
hover text; actual focus/selection feedback survives. Default behavior is unchanged.
Focused controller/settings tests and computed-style browser checks.
`npx vitest run --project extension src/settingsContributions.test.ts src/webviews/documentdb/collectionView/collectionViewController.test.ts`.
Table/Tree only; other surfaces remain follow-up work.

## WI-5 / Escape - Polite entry hint

**Goal:** keep a brief polite hint once per entry to Table or Tree, rearming after exit,
not on cell/header moves. Table's first Escape clears selected rows; its second exits.
Use the existing Announcer; freeze entry wording to avoid canceling delayed delivery.

**Model:** recommended `mai-code-2`; focused entry/exit state handling.
**Ownership:** `CollectionView.tsx` and `.test.tsx`; related fixture pins only if required.
No new L2 route-count churn. Exact proposed messages from the approved review:
"Press Escape to leave the table.",
"Press Escape to clear the selection, then again to leave the table.",
"Press Escape to leave the tree."

**Acceptance:** one polite hint per real entry; no repeat on cell moves; rearm on exit;
selected-entry wording; Table selection-first Escape; Tree exit. Explicitly settle
null-relatedTarget/window-focus behavior before coding.
`npx vitest run --project extension src/webviews/documentdb/collectionView/CollectionView.test.tsx`.
NVDA/Narrator verify delivery, not whether the hint is retained.

## Verification and documentation

Operator requested **Case 1** only: `npm run build` and focused Vitest tests.
Run after larger items/batches, not after every commit. Supporting browser harness
requires `--config build/verification/browser/vitest.config.ts`; L2-dev uses
`npm run watch:views` and `/scenarios/`, no query-string routes.
Do not run compile, lint, prettier, l10n generation or package here.
PR #1142 is currently non-draft; this is an implementation/evaluation stop, not
ready-for-review handover. Full Case 2 has not been requested or satisfied.
Record new localized strings so later Case 2 includes generation.

Before final delivery, update directly misleading feature README/design/parity and
user documentation in docs-only commits. Keep "Resize by Content" and "Resize..." in
the post-migration backlog. Record usage with explicit advisor/coding/checks roles;
AIU are not dollars, and missing host figures are not zero.

## Not in scope

Host-backed typed copy, range selection, context menus, persistent width settings,
reset-width commands, resize dialogs/content commands, hover rollout beyond Table/Tree,
unrelated hardening/refactors, PR publication/state changes and pushing.
