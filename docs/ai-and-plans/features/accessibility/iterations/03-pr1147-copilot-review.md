---
feature: accessibility
kind: review
status: active
---

# PR #1147 Copilot review

[Improve accessibility and keyboard workflows](https://github.com/microsoft/vscode-documentdb/pull/1147),
branch `dev/tnaum/a11y-issues`. Intake refreshed against head `835741e6b` on 2026-12-03.
All seven threads were open and current. The proposals below are hypotheses until the
independent advisor review and operator decisions are recorded.

## C01 — Playground title actions in split editors

[Copilot thread](https://github.com/microsoft/vscode-documentdb/pull/1147#discussion_r4777784810)

**Finding:** Global connected and code-block context keys describe only the active editor,
but also gate the title actions of other visible Playgrounds.

**Intake proposal:** Use one **Playground Connection…** title action through the existing
connection-info handler, with `resourceLangId` and `shortTitle`. Keep the Command Palette
labels and title-overflow Open Block actions. Validate the target's connection and code when
invoked. Check two groups with the same URI and different carets before considering group
tracking. Compare URI membership only if retaining the state-specific labels matters.
Changing [decision 0003](../decisions.md#0003--playground-editor-title-layout-and-connect-follow-the-recommendations)
requires operator approval.

**Advisor verdict:** Valid; blocking, high confidence. Each editor group has its own `resource`
and `resourceLangId` but inherits the global connection and block keys. Opus recommends
retaining both title labels with a connected-URI context key (option B); the intake prefers one
state-neutral title action (option A). `showConnectionInfo` can handle both states. The VS Code
title menu renders `shortTitle`, so option A would not rename the Palette actions. In either
option, the two Open Block handlers need to reject a block containing no code. For a file
visible in two groups, the title command supplies the URI and editor selection currently prefers
the active editor; whether VS Code activates the clicked group first is a workbench check, not
established by the review. Coding model: `gpt-6.1-sol` (manifest and cross-module behavior).

**Accepted (operator, 2026-12-03):** Option A, one state-neutral title action, with Open Block
title-overflow entries shown by language and validated on invocation. This supersedes decision
0003's state-specific title labels. Option B preserves those labels with connected URI membership
but still cannot express per-group caret state. If the installed-workbench check identifies a
wrong-group invocation, pause for an explicit choice before changing target resolution.

**Verification planned:** Installed workbench: connected and disconnected Playgrounds in
separate groups, then the same file in both with different carets. Check title and Palette
actions, the target connection and block, and safe handling when a target is not eligible.

**Done (2026-12-03), commit `b5e4114db`:** Use a localized `shortTitle` on the existing
connection handler and the target resource language for all five Playground title actions.
Both Open Block handlers reject an inferred block without code. The operator approved the
state-neutral title (decision 0014); advised (`claude-opus-5.5`, 85% confidence before the
desktop check). `gpt-6.1-sol` added 13 cases and updated manifest expectations for the approved
title change. Palette and editor-context gating, explicit CodeLens ranges, and target
resolution are unchanged. Verify the disconnected tooltip and same-file split caret in the
workbench. The title now invokes `showConnectionInfo` in both connection states, so any
dashboard counting title connects by command ID must account for the shared command.

## C02 — Result navigation after first save or Save As

[Copilot thread](https://github.com/microsoft/vscode-documentdb/pull/1147#discussion_r4777784876)

**Finding:** Saving to a different URI can strand the existing result association on the
source URI, breaking both focus commands and subsequent reuse.

**Intake proposal:** Transfer only when the source-to-destination transition is unambiguous.
Keep the existing result tab and preserve both focus directions and next-run reuse.

**Advisor verdict:** Valid; blocking. The existing provider derives the result tab URI from the
source URI, so neither direction can follow a URI change and the next run opens a new tab.
Opus initially proposed the connection-transfer event and in-memory result aliases. The leader
escalated two gaps: a regular save of an unbound identical file can satisfy the existing
content-matching heuristic, and reusing the original URI can collide with an aliased result.
On follow-up, Opus concluded with high confidence that native VS Code save events cannot
prove source-to-destination identity: the event only supplies the saved document, and tab
events report separate opens and closes, not replacements. A saved source can also stay open
in a split. Even an untitled-only heuristic cannot prove identity from tab closure.

**Accepted no-fix disposition (operator, 2026-12-03):** The operator accepted the limitation
because it does not prevent running queries. A first save or Save As can leave the old result
tab open without linking it to the saved file. Rerunning from the saved file restores both
focus directions for the new Playground/result pair; later runs reuse that result tab.
An ordinary save to the same URI does not change the result association.
[Known issue #1172](https://github.com/microsoft/vscode-documentdb/issues/1172), labeled `wontfix`,
records the reproduction, workaround, and reason.

**Alternative not chosen:** An extension-owned save flow could use the destination URI returned
by `workspace.save` or `workspace.saveAs` as proof and transfer the association without guessing.
It would not cover native commands without taking over user-facing save behavior. Do not copy
the existing content-match heuristic for results. Advised (`claude-opus-5.5`, high confidence).
No coding model dispatched and no fix commit. The user manual records the workaround.

## C03 — BSON numeric results announced as “object”

[Copilot thread](https://github.com/microsoft/vscode-documentdb/pull/1147#discussion_r4777784936)

**Finding:** Canonical EJSON can produce a BSON numeric wrapper that the completion summary
classifies by JavaScript `typeof`, reporting it as an object.

**Intake proposal:** Recognize the numeric wrappers in the summary only. Keep result
rendering unchanged.

**Advisor verdict:** Valid; non-blocking, high confidence. The advisor confirmed canonical EJSON
produces `Int32`, `Double`, and `Long` for plain numeric values; handle those and `Decimal128`
as `number` in the untyped summary without changing result rendering or nonnumeric summaries.
Coding model: `gpt-6-luna` (local classification and tests).

**Accepted (operator, 2026-12-03):** Implement the summary-only numeric classification.

**Verification planned:** Test numeric values after canonical EJSON round-trips and check
that ordinary objects are still classified as objects.

**Done (2026-12-03), commit `866dbe4a6`:** Completion summaries recognize the four numeric
classes from the same BSON module used by the host parser. The leader chose class checks
(high confidence) so an ordinary document with a `_bsontype` property is not mislabeled.
The operator approved summary-only scope; advised (`claude-opus-5.5`).
`gpt-6-luna` added seven numeric round-trip and object-classification cases. Diff reviewed;
the focused run is deferred to the joint gate.

## C04 — Missing telemetry for column header commands

[Copilot thread](https://github.com/microsoft/vscode-documentdb/pull/1147#discussion_r4777784986)

**Finding:** The two native Collection View header commands bypass the extension's standard
telemetry and error wrapper.

**Intake proposal:** Follow the Cluster Dashboard wrapper with bounded action and view
properties only. Retain the focus-only reply when the input is canceled.

**Advisor verdict:** Valid; non-blocking, high confidence. Wrap both commands after the current
context and controller guards, using the existing dashboard pattern. Limit custom properties to
the action and validated Table/Tree view as requested; do not capture labels, keys, width, or
additional markers. Coding model: `gpt-6.1-terra` (self-contained controller change and tests).

**Accepted (operator, 2026-12-03):** Wrap both commands and keep bounded action/view metadata.

**Verification planned:** Exercise both command actions and view variants, including
cancellation. Verify bounded properties and the absence of user data.

**Done (2026-12-03), commit `d080a14e0`:** The standard wrapper tracks the command ID and
validated Table/Tree view, and cancellation still posts a focus-only response. The operator
approved action/view-only metadata; advised (`claude-opus-5.5`, high confidence).
`gpt-6.1-terra` added two tests and instrumented assertions in two existing tests without
relaxing their post/prompt assertions. Diff reviewed; the focused run is deferred to the
joint gate.

## C05 — Collection View disposed while width prompt is open

[Copilot thread](https://github.com/microsoft/vscode-documentdb/pull/1147#discussion_r4777785012)

**Finding:** Closing the panel while the input is open can lead the resumed handler to
access a disposed webview.

**Intake proposal:** Recheck disposal after the prompt and before posting. Implement after
C04 because both touch the same controller, but commit separately.

**Advisor verdict:** Valid; non-blocking, high confidence. The VS Code panel's `webview` getter
throws after disposal. The controller's disposal flag is synchronous, so an immediate recheck
after `showInputBox` is sufficient. Fit has no intervening await before the post. Coding model:
`gpt-6.1-terra` (a narrow guard and disposal regression).

**Accepted (operator, 2026-12-03):** Add the post-prompt disposal guard.

**Verification planned:** Dispose the owner before the input settles, and verify neither
a post nor an error follows.

**Done (2026-12-03), commit `125aa6784`:** Recheck the owning controller immediately
after the input resolves. The operator approved the guard; advised (`claude-opus-5.5`,
90% confidence). `gpt-6.1-terra` added accepted-input and canceled-input regressions with
a throwing webview getter to prove it is never accessed. Live focus and telemetry
behavior is unchanged. Diff reviewed; the focused run is deferred to the joint gate.

## C06 — Size Column to Fit does not stick at an unchanged width

[Copilot thread](https://github.com/microsoft/vscode-documentdb/pull/1147#discussion_r4777785062)

**Finding:** The pinned grid does not mark a fitting column as resized if the measured
width equals the current automatic width.

**Intake proposal:** Keep the grid's rendered-row measurement and persist an unchanged
fit as an explicit width without overriding a changed fit that the grid reports.

**Advisor verdict:** Valid; non-blocking, high confidence on the pinned grid behavior. After
dispatching RDG's double click, use the rendered header width as a fallback explicit width only
when the column is not already marked resized. A functional update must preserve a preceding RDG
resize update, including fractional widths; no handle means no fit. Coding model:
`gpt-6.1-sol` (shared action, Table and Tree state, and RDG update timing).

**Accepted (operator, 2026-12-03):** Persist unchanged fits without overwriting RDG's new width.

**Verification planned:** In Table and Tree, fit an automatic column at its current
width, resize the pane, and verify that the fitted width stays put. Also cover changed fit.

**Done (2026-12-03), commit `27f2cbc20`:** After the native menu dispatches the grid's
fit gesture, pin the rendered width only if the column is still automatic. The operator
approved the behavior; advised (`claude-opus-5.5`) on the ordering. The leader accepted
the functional updater with high confidence: it follows RDG's synchronous report and
preserves any explicit or changed fitted width. `gpt-6.1-sol` added five cases and
strengthened the existing Table and Tree fit cases. The focused run and workbench check
are deferred to the joint gate.

## C07 — Document View steals focus after a slow load

[Copilot thread](https://github.com/microsoft/vscode-documentdb/pull/1147#discussion_r4777785096)

**Finding:** A slow document may finish loading after focus has moved elsewhere, while
its webview still reports `body` as the active element.

**Intake proposal:** Evaluate `document.hasFocus()` before the initial focus move.
Do not add a delayed focus retry or change native F6 behavior.

**Advisor verdict:** Valid as a code gap; non-blocking, high confidence in the guard, with real
focus behavior still to verify in the workbench. Require `document.hasFocus()` in addition to
the existing active-element guard. Keep the one-shot behavior: a background load does not defer
focus until the user returns. Coding model: `gpt-6-luna` (one guard and focused tests).

**Accepted (operator, 2026-12-03):** Add the focus guard without a retry or F6 change.

**Verification planned:** Installed workbench: check foreground initial focus and verify
that a delayed response never pulls focus from a different editor or the sidebar.

**Done (2026-12-03), commit `045dc0c7d`:** Check that the webview document has focus before
the initial toolbar focus move. No retry or native F6 change. The operator approved the guard;
advised (`claude-opus-5.5`, high confidence). `gpt-6-luna` added two tests for foreground Save
focus and a deferred background load, keeping the already-focused input assertion. Foreground
edit-mode load timing is not separately covered by these tests; workbench checks and the
focused run are deferred to the joint gate.

## Delivery gates

All seven dispositions are approved: six fixes and one accepted limitation (C02). Each fix has
a focused local commit with the Cxx ID in the subject. Run the dedicated Case 1 checks, full
Case 2 checks and focused workbench checks before publication.
Push only after the required checks pass, then reply to each thread with its disposition and
evidence. The operator owns thread resolution and PR state.

- **Case 1 (2026-12-03):** `npm run build` passed; the single focused Vitest run passed
  193 tests across 11 files.
- **Case 2 initial pass (2026-12-03):** `prettier-fix`, `l10n:check`, `lint`, `build`,
  strict `typecheck:tests`, and `package` passed. No runtime translation strings changed,
  so `l10n` generation was not applicable. Full Vitest had 10,336 passing and 37 skipped
  tests; the OIDC harness could not find `openssl` on `PATH` and the Fluent UI
  components-import invariant timed out.
- **Case 2 full Vitest rerun (2026-12-03):** All 446 files passed (10,366 tests passed,
  8 skipped, no failures). The rerun used Git for Windows' OpenSSL on `PATH` and limited
  Vitest to two local workers, without changing tests or timeouts.
- **Workbench (2026-12-03):** Not run. The operator declined launching the locally built
  development extension. The split-title and same-file caret checks (C01), column fit
  checks (C06), and foreground and delayed focus checks (C07) remain unverified. Do not
  push or reply until the publication gate is satisfied.
