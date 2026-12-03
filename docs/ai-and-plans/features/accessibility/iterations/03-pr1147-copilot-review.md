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

**Verification planned:** Installed workbench: connected and disconnected Playgrounds in
separate groups, then the same file in both with different carets. Check title and Palette
actions, the target connection and block, and safe handling when a target is not eligible.

## C02 — Result navigation after first save or Save As

[Copilot thread](https://github.com/microsoft/vscode-documentdb/pull/1147#discussion_r4777784876)

**Finding:** Saving to a different URI can strand the existing result association on the
source URI, breaking both focus commands and subsequent reuse.

**Intake proposal:** Transfer only when the source-to-destination transition is unambiguous.
Keep the existing result tab and preserve both focus directions and next-run reuse.

**Verification planned:** First save, Save As, ordinary save, identical open Playgrounds,
and a destination that already has a result. Verify both focus commands and tab reuse.

## C03 — BSON numeric results announced as “object”

[Copilot thread](https://github.com/microsoft/vscode-documentdb/pull/1147#discussion_r4777784936)

**Finding:** Canonical EJSON can produce a BSON numeric wrapper that the completion summary
classifies by JavaScript `typeof`, reporting it as an object.

**Intake proposal:** Recognize the numeric wrappers in the summary only. Keep result
rendering unchanged.

**Verification planned:** Test numeric values after canonical EJSON round-trips and check
that ordinary objects are still classified as objects.

## C04 — Missing telemetry for column header commands

[Copilot thread](https://github.com/microsoft/vscode-documentdb/pull/1147#discussion_r4777784986)

**Finding:** The two native Collection View header commands bypass the extension's standard
telemetry and error wrapper.

**Intake proposal:** Follow the Cluster Dashboard wrapper with bounded action and view
properties only. Retain the focus-only reply when the input is canceled.

**Verification planned:** Exercise both command actions and view variants, including
cancellation. Verify bounded properties and the absence of user data.

## C05 — Collection View disposed while width prompt is open

[Copilot thread](https://github.com/microsoft/vscode-documentdb/pull/1147#discussion_r4777785012)

**Finding:** Closing the panel while the input is open can lead the resumed handler to
access a disposed webview.

**Intake proposal:** Recheck disposal after the prompt and before posting. Implement after
C04 because both touch the same controller, but commit separately.

**Verification planned:** Dispose the owner before the input settles, and verify neither
a post nor an error follows.

## C06 — Size Column to Fit does not stick at an unchanged width

[Copilot thread](https://github.com/microsoft/vscode-documentdb/pull/1147#discussion_r4777785062)

**Finding:** The pinned grid does not mark a fitting column as resized if the measured
width equals the current automatic width.

**Intake proposal:** Keep the grid's rendered-row measurement and persist an unchanged
fit as an explicit width without overriding a changed fit that the grid reports.

**Verification planned:** In Table and Tree, fit an automatic column at its current
width, resize the pane, and verify that the fitted width stays put. Also cover changed fit.

## C07 — Document View steals focus after a slow load

[Copilot thread](https://github.com/microsoft/vscode-documentdb/pull/1147#discussion_r4777785096)

**Finding:** A slow document may finish loading after focus has moved elsewhere, while
its webview still reports `body` as the active element.

**Intake proposal:** Evaluate `document.hasFocus()` before the initial focus move.
Do not add a delayed focus retry or change native F6 behavior.

**Verification planned:** Installed workbench: check foreground initial focus and verify
that a delayed response never pulls focus from a different editor or the sidebar.

## Delivery gates

Approve all dispositions before coding. Keep a focused local commit per implemented fix,
with the Cxx ID in the subject, and record the commit and verification inline. Run the
dedicated Case 1 checks, full Case 2 checks and focused workbench checks after implementation.
Push only after the required checks pass, then reply to each thread with its disposition and
evidence. The operator owns thread resolution and PR state.
