---
feature: accessibility
kind: plan
status: active
created: 2026-11-27
prs: [1147]
---

# Accessibility work items

**Triage outcome (2026-12-03): all 13 original `a11y` reports have a disposition.
No extension implementation is outstanding in the agreed scope.** All 13 issues
are still open; implementation, tester verification and issue closure are separate.

- **10 addressed on the extension side:** #382, #383, #768, #770, #771, #772,
  #773, #774, #775 and #776.
- **1 split by surface:** #778's focused Table-row text met the threshold in the
  four-theme calculation without a code change; its native Quick Pick belongs to VS Code.
- **2 with no extension fix:** #767 (native Quick Pick placeholder) and #769
  (native F6 navigation). See [upstream tracking](#upstream-tracking).

## Scope and sequencing

The operator's decision on 2026-11-27 was to **park work items 1 and 2 until the grid
update lands on `main`**. The update merged in [#1142](https://github.com/microsoft/vscode-documentdb/pull/1142)
on 2026-12-01. Grid navigation was checked on the new grid; the additional resize and
contrast changes are on `dev/tnaum/a11y-issues`, not in that merge.

The plan for work items 3-6 is in
[iterations/01-plan-work-items-3-6.md](./iterations/01-plan-work-items-3-6.md); the
operator's decisions are in [decisions.md](./decisions.md).

Implementation is published in [#1147](https://github.com/microsoft/vscode-documentdb/pull/1147),
targeting `main` with milestone `1.2.0`. At the 2026-12-03 triage (`b14b82296`), the PR is
open, not merged. Its description records the checks for each change; those checks
do not replace installed-workbench or accessibility-tester verification.

The grid update is documented under [data-grid](../data-grid/README.md).

## Work items

Status as of 2026-12-03, checked against the branch commits and issue records.
"Addressed in PR" means implemented, **not** verified by accessibility testers.

| Item                              | Issues                            | Status in #1147                                    | Remaining work                                                                                                             |
| --------------------------------- | --------------------------------- | -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| 1. Grid/tree keyboard interaction | #383, #775, #776                  | #383 Backspace added; #775 and #776 addressed      | Verify Backspace and #775 in the workbench; #776 passed operator F5 checks and awaits tester verification.                 |
| 2. Visual contrast                | #382, #771, table symptom of #778 | Addressed                                          | Verify in the installed workbench in Light 2026, Dark 2026 and both high-contrast themes.                                  |
| 3. Playground keyboard workflow   | #773, #774                        | Addressed                                          | Verify in the installed workbench; confirm tester configuration and whether keyboard-only `auto` needs a further decision. |
| 4. New Document focus             | #770, #769                        | #770 implemented; #769 classified as VS Code-owned | Verify initial focus in the workbench; testers to confirm #769 with the Markdown Preview reproduction.                     |
| 5. Explorer accessible names      | #768                              | Addressed for Documents; Indexes guarded           | Verify both names with assistive technology; contributor reply remains pending.                                            |
| 6. Index-creation announcement    | #772                              | Addressed                                          | Verify actual screen-reader announcements and focus retention.                                                             |
| 7. Accessibility manual           | —                                 | Addressed                                          | Keep documentation aligned with the verified behavior.                                                                     |

### 1. Collection grid/tree keyboard interaction

**Issues:** [#383](https://github.com/microsoft/vscode-documentdb/issues/383),
[#775](https://github.com/microsoft/vscode-documentdb/issues/775),
[#776](https://github.com/microsoft/vscode-documentdb/issues/776).

- **#383 — navigation:** the operator reports the Table and Tree keyboard checks passed
  after #1142. Enter steps into an embedded Table object; Level Up and mouse Back
  already step out. `88e281a44` adds plain Backspace to step up one level while keeping
  grid focus. From a cell, focus returns to the same document's object cell when available.
  Case 1 passed (build and 44 focused tests); installed-workbench verification is pending.
- **#775 — focus contrast:** the Table ring changed in `739fe11f3`; see the four-theme
  results below. Installed-workbench verification is still pending.
- **#776 — non-drag sizing:** `22493d7ff` and `7b678f13c` added **Set Column Width…**
  and **Size Column to Fit** to the native Table and Tree header menus. Fit uses
  **rendered rows**, not all loaded rows, and leaves an explicit width.
  [Data-grid decision 0009](../data-grid/decisions.md#0009---header-menu-column-sizing-without-dragging)
  records that choice. The [operator F5 pass](https://github.com/microsoft/vscode-documentdb/issues/776#issuecomment-7352150921)
  covered both views with pointer and keyboard. The fix is pushed in #1147; #776
  stays open for TCS/C+AI. Reset to automatic remains separate under #1161.

### 2. Collection and Query Insights visual contrast

**Status:** addressed using contrast ratios calculated from captured theme colors
([decisions 0010-0012](./decisions.md)); installed-workbench verification pending.
**Issues:** [#382](https://github.com/microsoft/vscode-documentdb/issues/382),
[#771](https://github.com/microsoft/vscode-documentdb/issues/771).

- Grid "AB" text with at least **4.5:1 contrast** against its background.
- Query Insights information icons and grid `{}` icons with at least **3:1 contrast**
  in Light 2026 and Dark 2026 themes.
- Retain the secondary report of low-contrast focused table-row text from
  [#778](https://github.com/microsoft/vscode-documentdb/issues/778) in this contrast
  pass. Its Quick Pick disposition does not establish that the table symptom is
  outside extension control.

These reports belong together as a visual-contrast pass; the issues do not establish
a shared implementation root cause. The first-pass theme captures, collection
recipe and browser comparison page are in
[theme-captures](./theme-captures/README.md); they are evidence inputs, not an
accessibility sign-off or a replacement for installed-workbench verification.

Outcome, **calculated from theme definitions** (VS Code 1.147.0 Light 2026, Dark 2026,
Default High Contrast and Default High Contrast Light, no color customizations):

| Element                                                  | Change                                    | Weakest case                                     |
| -------------------------------------------------------- | ----------------------------------------- | ------------------------------------------------ |
| Table `Ab` and `{ }` type markers (one `TypedValueCell`) | Opacity 0.4 to 0.8, still the row color   | 5.74:1, Dark 2026 hovered row (needs 4.5:1)      |
| Query Insights info glyph (`MetricCard`)                 | `descriptionForeground`, no opacity       | 5.47:1, High Contrast Light (needs 3:1)          |
| Table cell focus ring (#775)                             | Fluent `colorStrokeFocus2`, 2px as before | 11.97:1, High Contrast selected cell (needs 3:1) |
| Focused table-row text (#778)                            | None; focus adds only an outline          | 8.12:1, Dark 2026 hovered row (needs 4.5:1)      |

The focus ring, type markers and info glyph landed on the branch in `739fe11f3`,
`f48c5b770` and `d29f871b4`, respectively. Three follow-ups are also in #1147:
Query Insights **N/A** placeholders use solid `descriptionForeground` (`6848bb902`,
calculated 5.47–9.96:1); index key-direction labels use the full badge foreground
(`7def850a5`, calculated 4.96–21:1); and the Indexes expand/collapse button uses a
2px Fluent focus ring with a `focusBorder` fallback (`98d38161e`). Its forced-colors
`Highlight` rule is unchanged. The contrast implementation is complete on the branch;
the four-theme installed-workbench pass and accessibility-tester verification are not.

### 3. Query Playground keyboard workflow

**Status:** implemented in `9bee0fb6`, `58c679d3` and `4c65547f`; documented in `66f64d92`; workbench verification pending.
**Issues:** [#773](https://github.com/microsoft/vscode-documentdb/issues/773),
[#774](https://github.com/microsoft/vscode-documentdb/issues/774).

- Keyboard access and activation for "Connect to..." and "Shell", with visible focus.
- Make newly opened query results discoverable through focus movement **or
  notification**, as #774 permits.

Treat these as an editor-to-results workflow. The accepted approach keeps CodeLens
and adds standard palette/title/context commands, with the `afterRun` setting for
result focus (decisions 0002-0004). The editor title uses one **Playground Connection…**
action in each group; the Command Palette retains the state-specific connection commands
([decision 0014](./decisions.md#0014--playground-editor-titles-use-one-connection-action)).

### 4. New Document focus management

**Status:** initial focus (#770) implemented in `0274a8dd`; automated/browser checks passed. The F6 trap (#769) was traced on 2026-12-02 to VS Code and will not be fixed in the extension ([decision 0013](./decisions.md#0013--keep-native-f6-no-extension-workaround-for-the-vs-code-webview-f6-trap)).
**Issues:** [#769](https://github.com/microsoft/vscode-documentdb/issues/769),
[#770](https://github.com/microsoft/vscode-documentdb/issues/770).

- F6 must not land on invisible, non-interactive content.
- Save must show a visible focus indicator when initially focused, not only after
  navigating away and back.
- Cover initial opening and subsequent F6, Tab, and Shift+Tab navigation together.

Initial focus applies only while the Document View has focus; finishing a load in the
background does not move focus or retry when the user returns.

No F6 redirect or focus-bumper change was made. Installed-workbench traces in VS Code
1.147.0 showed that F6 can be trapped in a webview tab, including the built-in Markdown
Preview: VS Code's overlay sometimes loses its link to the editor area, so F6 refocuses the
same webview. Re-showing the tab repairs it. Evidence, the quick check and the ruled-out
causes (Monaco, Tabster, the focus-trap bumper) are in
[iterations/02-f6-webview-trap-investigation.md](./iterations/02-f6-webview-trap-investigation.md).
The original F6 → Tab / Shift+Tab steps and screen-reader speech were not re-traced.

### 5. Explorer tree accessible names

**Status:** implemented in `04affdf7`; focused tests passed; workbench verification pending.
**Issue:** [#768](https://github.com/microsoft/vscode-documentdb/issues/768).

The Documents fix adds its visible label to the accessible name. @Jacquelinezhong's
2026-08-20 comment also reported a problem for "Indexes"; the implementation added
an Indexes guard rather than changing its name. A coordination question was posted
before implementation and remains unanswered; both names still need real
assistive-technology verification.

### 6. Index-creation completion announcement

**Status:** implemented in `91dd07c4`; focused tests passed; screen-reader verification pending.
**Issue:** [#772](https://github.com/microsoft/vscode-documentdb/issues/772).

Announce successful index creation from AI Performance Insights without requiring
users to locate or focus the confirmation manually. This is a distinct status-message
fix, separate from visual contrast.

### 7. Accessibility manual page

**Status:** implemented in `66f64d92`; local light/dark docs preview passed.
**Decision:** [0005](./decisions.md#0005--a-dedicated-accessibility-page-in-the-user-manual).

The [Accessibility page](../../../user-manual/accessibility.md) collects keyboard
entry points, the Playground after-run setting, shell display settings and known
limitations. Feature guides link to it. It does not claim that the open
installed-workbench or screen-reader verification gates have passed.

## Upstream tracking

The Quick Pick is native VS Code UI. Both local reports below are open; their linked
upstream reports are closed as of 2026-12-03. Upstream closure is not verification
of either symptom in this extension.

| Local issue                                                       | Report                                | Upstream                                                                     |
| ----------------------------------------------------------------- | ------------------------------------- | ---------------------------------------------------------------------------- |
| [#767](https://github.com/microsoft/vscode-documentdb/issues/767) | Quick Pick placeholder text contrast  | [microsoft/vscode#321135](https://github.com/microsoft/vscode/issues/321135) |
| [#778](https://github.com/microsoft/vscode-documentdb/issues/778) | Quick Pick focused-item text contrast | [microsoft/vscode#325289](https://github.com/microsoft/vscode/issues/325289) |

[microsoft/vscode#321135](https://github.com/microsoft/vscode/issues/321135) was replaced by
[microsoft/vscode#338627](https://github.com/microsoft/vscode/issues/338627), also closed.
The focused Table-row symptom of #778 was assessed separately under work item 2.

[#769](https://github.com/microsoft/vscode-documentdb/issues/769) (F6 trapped in webview
tabs) is also VS Code-owned ([decision 0013](./decisions.md#0013--keep-native-f6-no-extension-workaround-for-the-vs-code-webview-f6-trap)).
The local issue is open and labelled `wontfix`. The [research and Markdown Preview
reproduction](https://github.com/microsoft/vscode-documentdb/issues/769#issuecomment-7361365705)
were posted and [tester closure was requested](https://github.com/microsoft/vscode-documentdb/issues/769#issuecomment-7361399528).
No upstream VS Code issue was identified in the investigation.

## Verification and closure

Implementation commits and automated checks are recorded in the work-item plan.
They do not establish what a real screen reader announces or how the installed
workbench handles focus. Reports that reserve closure for TCS/C+AI accessibility
testers remain open until those testers verify the fixes.
