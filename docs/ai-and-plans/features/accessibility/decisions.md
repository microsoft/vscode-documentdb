---
feature: accessibility
kind: decisions
status: active
created: 2026-11-27
---

# Accessibility — Decisions

> The decisions that shape the accessibility work items, and what was rejected on the way.

| #    | Decision                                                                | Status                    | Changed from the proposal?                                  | Date       | PR    |
| ---- | ----------------------------------------------------------------------- | ------------------------- | ----------------------------------------------------------- | ---------- | ----- |
| 0001 | Park work items 1 and 2 until the grid update lands on `main`           | Accepted                  | Recorded in the README before this file existed             | 2026-11-27 | —     |
| 0002 | Playground actions use standard VS Code surfaces, no new keybindings    | Accepted                  | Confirms the 3a recommendation; makes "no keybindings" firm | 2026-11-27 | —     |
| 0003 | Playground editor-title layout and Connect follow the recommendations   | Partly superseded by 0014 | Accepted as proposed (3b, 3c)                               | 2026-11-27 | —     |
| 0004 | After a run, focus moves to the result only in screen-reader mode       | Accepted                  | Picks option B for `auto`; rejects C' as the default        | 2026-11-27 | —     |
| 0005 | A dedicated Accessibility page in the user manual                       | Accepted                  | New; not in the plan                                        | 2026-11-27 | —     |
| 0006 | Work items 4-6 and #768 proceed as recommended in the plan              | Accepted                  | Accepted as proposed                                        | 2026-11-27 | —     |
| 0007 | Playground telemetry groups indistinguishable invocation surfaces       | Accepted                  | Amends the plan's five-surface attribution requirement      | 2026-11-27 | —     |
| 0008 | Declare keyborg directly for the Document focus helper                  | Accepted                  | Rejects relying on the transitive dependency                | 2026-11-27 | —     |
| 0009 | Preserve undefined metadata for truthful completion summaries           | Accepted                  | Preserve rendered text while retaining the existing flag    | 2026-11-27 | —     |
| 0010 | Table focus ring uses Fluent's focus color at 2px                       | Accepted                  | Picks the single Fluent color over a two-tone ring          | 2026-12-02 | —     |
| 0011 | Query Insights info glyph uses `descriptionForeground`                  | Accepted                  | Replaces the faded label color; no opacity                  | 2026-12-02 | —     |
| 0012 | Table type markers at 80% opacity of the row color                      | Accepted                  | Picked over solid and `descriptionForeground`               | 2026-12-02 | —     |
| 0013 | Keep native F6; no extension workaround for the VS Code webview F6 trap | Accepted                  | Resolves WI4b/G4: the F6 target is VS Code-owned            | 2026-12-02 | —     |
| 0014 | Playground editor titles use one connection action                      | Accepted                  | Supersedes only the state-specific title part of 0003       | 2026-12-03 | #1147 |

> Entries below are **semantically** immutable: append new entries rather than
> rewriting old ones, and record reversals as a new entry plus a status change
> above. Editing for typos, broken links, or added verification metadata is fine.
> Heading text is frozen once written — a retitle means a new decision.

## 0001 — Park work items 1 and 2 until the grid update lands on `main`

**Decision.** Collection grid/tree keyboard interaction (#383, #775, #776) and the
visual-contrast pass (#382, #771, the table symptom of #778) wait for the grid update
([data-grid](../data-grid/README.md)). After it lands, reassess the reports against the
new implementation before changing anything.

**Why.** Fixing the current grid would be thrown away by the update. Recorded here so the
sequencing in the [README](./README.md) has a decision entry.

## 0002 — Playground actions use standard VS Code surfaces, no new keybindings

**Context.** #773: Connect, Shell and Collection View exist only as CodeLens items, which
are not in the Tab order. See
[01-plan-work-items-3-6.md §3.1-3.2](./iterations/01-plan-work-items-3-6.md).

**Decision.** CodeLens stays for mouse users. Every CodeLens action is also a regular
command, offered on:

- the Command Palette, while a playground is the active editor;
- the editor title toolbar (layout in 0003);
- the editor context menu, acting on the block at the cursor;
- the header comment of new playgrounds, which names these entry points.

**No new default keybindings.** The two existing ones stay unchanged:
`Ctrl+Enter` (Run block) and `Ctrl+Shift+Enter` (Run All), `Cmd` on macOS. Shell,
Collection View, Connect and the new focus commands from 0004 get no default shortcut;
users can bind them themselves.

**Clarification for 0004.** 0004 adds a second contribution of the **same** two
shortcuts, active only in screen-reader-optimized mode, that passes an argument to the
same commands. This adds no new key combination, so it does not conflict with this
decision.

**Rejected.** Default keybindings for Shell and Collection View: risk of conflicts with
user and other extensions' bindings, for little gain over the palette and context menu.
VS Code's "Show CodeLens Commands for Current Line" as the answer: it only lists lenses on
the cursor's line and has no default keybinding.

## 0003 — Playground editor-title layout and Connect follow the recommendations

**Decision.** As proposed in the plan (§3.2, decisions 3b and 3c):

- Inline in the editor title: **Run All** and **Connect / Change Connection**.
- In the overflow menu ("…") and the context menu: **Run Block**, **Open Block in
  Shell**, **Open Block in Collection View**.
- One title action per connection state (Connect when disconnected, the connection
  info and switch action when connected), matching CodeLens and the status bar.

## 0004 — After a run, focus moves to the result only in screen-reader mode

**Context.** #774 accepts either moving focus to the new result tab or notifying the
user. Moving focus for everyone breaks the edit-run loop, because the run shortcuts only
work while the playground editor has focus. See
[01-plan-work-items-3-6.md §3.3](./iterations/01-plan-work-items-3-6.md).

**Decision.** Option B, through one setting, `documentDB.playground.afterRun`:

| Value            | Run started in screen-reader mode                             | Any other run                             |
| ---------------- | ------------------------------------------------------------- | ----------------------------------------- |
| `auto` (default) | Move focus to the result                                      | Stay in the playground (today's behavior) |
| `stay`           | Stay                                                          | Stay                                      |
| `focusResult`    | Move focus to the result                                      | Move focus to the result                  |
| `notify`         | Stay and show a completion notification with **Focus Result** | Same                                      |

- "Run started in screen-reader mode" means the run came from the `Ctrl+Enter` or
  `Ctrl+Shift+Enter` contribution gated on screen-reader-optimized mode (see 0002).
- An explicit value overrides the screen-reader default for every run and entry point.
- Each run produces exactly one outcome. Errors keep today's error notification.
- "Focus Query Playground Result" and "Focus Query Playground" commands are added under
  every value, without default keybindings (0002).
- The behavior and the setting must be documented (0005).

**Rejected.**

- A, always moving focus: breaks the edit-run loop for everyone.
- C', announcing instead of moving focus in screen-reader mode: #774's primary
  expectation is a focus move, and the announcement path is still available through
  `notify`.
- D, a setting with an unchanged default: default behavior would still fail #774.

**Still open.** Confirm with "Developer: Inspect Context Keys" that the context key is
`accessibilityModeEnabled`. Ask on #774 which configuration the testers verify with. If
they test keyboard-only without screen-reader mode, the plan's first-run notification
fallback for `auto` needs a new decision.

## 0005 — A dedicated Accessibility page in the user manual

**Decision.** Add `docs/user-manual/accessibility.md` as a top-level User Manual page.
It collects the accessibility behavior and settings that are currently scattered or
undocumented, starting with:

- Query Playground: keyboard access to every action (0002, 0003) and the `afterRun`
  setting with its screen-reader default (0004).
- Interactive Shell: `documentDB.shell.display.colorSupport` for plain output; clickable
  links are underlined even with colors off, so they never rely on color alone
  ([interactive-shell iteration 11](../interactive-shell/iterations/11-visible-underline-shell-links.md)).
- Tree views: `documentDB.accessibility.hideCountPrefix`.
- Other settings and behavior related to accessibility, gathered when the page is
  written.

Feature pages, such as Query Playground and Interactive Shell, link to it rather than
repeating it. The page ships with or after the first fix it documents; it describes
only behavior that has shipped.

**Why.** The operator wants one place where users of assistive technology can find what
the extension offers.

## 0006 — Work items 4-6 and #768 proceed as recommended in the plan

**Decision.** Accepted as proposed in
[01-plan-work-items-3-6.md](./iterations/01-plan-work-items-3-6.md):

- Order: 5 (#768), 6 (#772), 4 (#769, #770), 3 (#773, #774). One PR per work item by
  default.
- #768: ask @Jacquelinezhong on the issue whether they still plan a PR before taking the
  fix; set `accessibilityInformation` on the Documents item; re-check Indexes.
- #772: announce with the existing `Announcer`; keep focus with `disabledFocusable`.
- #770: a shared helper that focuses an element with a visible indicator.
- #769: reproduce first; record it under upstream tracking if the F6 target belongs to
  VS Code.

## 0007 — Playground telemetry groups indistinguishable invocation surfaces

**Decision.** During `/lead` implementation on 2026-11-27, the operator approved
"honest grouped values (CodeLens, editor menu, screen-reader shortcut, other)" and
approved recording the decision. Use bounded attribution rather than infer whether
indistinguishable arguments came from the editor title, context menu, palette or
ordinary shortcut. Preserve the existing `playgroundCodeLens` value.

**Reason for the proposal.** The Opus advisor found that VS Code passes the same
argument shapes for some entry points. Grouping avoids reporting an unobserved
surface as fact. This amends the separate-surface requirement in the plan's
section 3.2; it does not change command availability or user behavior.

**Rejected alternative.** Add distinct command entry points solely to identify all
five surfaces. The operator selected grouped attribution instead.

## 0008 — Declare keyborg directly for the Document focus helper

**Decision.** During `/lead` implementation on 2026-11-27, the operator selected
"Declare keyborg as a direct dependency" rather than import the installed
transitive dependency without declaring it.

**Additional instruction.** Inspect `vscode-cosmosdb` for potential focus-helper
ideas, not as best practice. Any relevant idea must still fit this extension's
Fluent UI behavior and the accepted scope; inspection alone does not approve
adopting another implementation.

## 0009 — Preserve undefined metadata for truthful completion summaries

**Decision.** During `/lead` implementation on 2026-11-27, the operator approved
recording this constraint: preserve existing result text and the serialized
format, but carry the already-sent undefined flag into internal results so
notifications distinguish null, untyped values and no return value truthfully.
This introduces no saved or public schema change and no new notification wording.

**Reason for the proposal.** A missing result type does not establish an absent
value, and null is a valid value. The worker already sends `printableIsUndefined`;
discarding that metadata prevents a completion notification from reliably
distinguishing the two cases. Keep `printable` unchanged and use the flag only
for completion descriptions.

**Alternatives not used.** Inferring absence from null or a missing type can give
an incorrect answer. Restoring a different printable value during deserialization
would risk changing existing rendered output instead of preserving it.

## 0010 — Table focus ring uses Fluent's focus color at 2px

**Context.** #775 asks for a Table focus indicator of at least 3:1 against adjacent
colors (WCAG 2.2 SC 1.4.11). The grid drew a 2px inset outline in `focusBorder`.
Calculated from the VS Code 1.147.0 theme captures in
[theme-captures](./theme-captures/README.md), `focusBorder` gives 2.26-3.26:1 in
Dark 2026 and fails on headers and selected rows.

**Decision.** The operator asked the cell ring to match "the 'weight' of the fluent focus
ring used already throughout the extension", settled the width with "if fluent is 2px,
we'll go for 2px", and chose "the fluent focus color". `dataGridTheme.scss` sets
`--rdg-selection-color` and `--rdg-checkbox-focus-color` to `colorStrokeFocus2`, with
`focusBorder` as the fallback outside a Fluent provider. RDG's ring was already 2px, the
width of Fluent's `createFocusOutlineStyle`.

**Calculated result.** At least 12.90:1 in Dark 2026, 15.21:1 in Light 2026 and 11.97:1
in Default High Contrast (selected cell). Forced-colors mode is unchanged: the mapping
sits inside the existing `forced-colors: none` block.

**Consequence.** Like the other Fluent controls in the extension, the ring follows the
Fluent theme rather than a user's `focusBorder` customization.

**Alternatives not used.** A two-tone ring, since one color passes everywhere. Keeping
`focusBorder`, which fails in Dark 2026.

## 0011 — Query Insights info glyph uses `descriptionForeground`

**Context.** #771 asks for the Query Insights information icons at 3:1 or more. The
`MetricCard` glyph inherited `colorNeutralForeground4` at 60% opacity: 2.34:1 in Light
2026, calculated.

**Decision.** The operator chose `descriptionForeground`, with 80% opacity as the fallback
if it failed anywhere. It does not fail, so the glyph is solid
`var(--vscode-descriptionForeground)`, with `colorNeutralForeground4` as the fallback
outside VS Code. The glyph always sits on the card fill (`colorNeutralBackground1`); the
card is not interactive, so it has no hover or selected fill.

**Calculated result.** 6.29:1 Light 2026, 5.53:1 Dark 2026, 9.96:1 Default High
Contrast, 5.47:1 Default High Contrast Light.

## 0012 — Table type markers at 80% opacity of the row color

**Context.** #382 (`Ab`) and #771 (`{ }`) report the same `TypedValueCell` span, which
inherited the row color at 40% opacity. It is text, so it needs 4.5:1; at 40% it failed in
every captured theme and row state (2.27-3.81:1).

**Decision.** The operator chose 80%, "unless you have a better proposal".
[type-marker-proposals.html](./theme-captures/type-marker-proposals.html) compared the
candidates and none was better, so the span keeps the row color (and with it selected-row
colors and theme overrides) at `opacity: 0.8`.

**Calculated result.** At least 5.74:1 (Dark 2026, hovered row). The lowest opacity that
passes in every captured theme and row state is about 67%.

**Alternatives not used.**

- 70%: passes at 4.75:1, a thin margin for a small glyph.
- `descriptionForeground`: 3.84:1 on a hovered selected row in Dark 2026, because it does
  not follow the selection foreground.
- Solid: passes (8.12:1) but no longer reads as secondary to the value.

## 0013 — Keep native F6; no extension workaround for the VS Code webview F6 trap

**Context.** #769: F6 from the New Document editor showed no visible focus. The operator
then found F6 and Shift+F6 trapped in Collection View and Document View. Runtime traces in
VS Code 1.147.0 traced it to VS Code's webview overlay: an empty
`data-parent-flow-to-element-id` stops the workbench from recognizing the webview as part
of the editor area, so F6 falls back to refocusing the same webview. The built-in Markdown
Preview reproduces it, and re-showing a tab repairs it. Evidence:
[iterations/02-f6-webview-trap-investigation.md](./iterations/02-f6-webview-trap-investigation.md).

**Decision.** The operator decided not to fix this in the extension. Native F6 stays
untouched; #769 is explained to the accessibility testers as a VS Code issue, with a
Markdown Preview reproduction they can verify without the extension.

**Alternatives not used.**

- An extension F6 handler or forced refocus: fights native navigation and would misbehave
  once VS Code is fixed.
- Removing the Monaco focus-trap bumper or `useUncontrolledFocus`: not the cause, and it
  would bring back the Tab-in-Monaco problem from vscode-cosmosdb #2431.
- Programmatically re-showing panels after opening: a timing hack that can steal focus.

## 0014 — Playground editor titles use one connection action

**Context.** [PR #1147 review C01](./iterations/03-pr1147-copilot-review.md#c01--playground-title-actions-in-split-editors)
found that the active editor's global connection and code-block keys leak into the title
menus of other editor groups.

**Decision.** The operator approved one **Playground Connection…** title action instead of
the state-specific title actions in 0003. The action opens the picker for a disconnected
Playground or shows connection information and the switch action for a connected Playground.
The Command Palette keeps both state-specific labels. Run All remains inline; Run Block
and both Open Block actions remain in the title overflow. The title menu uses the target
resource's language; the Open Block commands check its connection and code when invoked.
The editor context menu, CodeLens and status bar are unchanged.

**Alternative not chosen.** Per-URI connection state would preserve the two title labels,
but cannot represent different caret positions when the same file is visible in two groups.
The operator approved the state-neutral title rather than adding that state tracker.
