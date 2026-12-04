---
feature: connection-lifecycle
kind: plan
status: historical
created: 2026-11-27
code:
    - src/tree/documentdb/ClusterItemBase.ts
    - src/tree/documentdb/DatabaseItem.ts
    - src/tree/documentdb/IndexesItem.ts
    - src/tree/BaseExtendedTreeDataProvider.ts
    - src/commands/openInteractiveShell/openInteractiveShell.ts
    - src/documentdb/shell/ShellSessionManager.ts
    - src/documentdb/shell/DocumentDBShellPty.ts
    - src/commands/playground/executePlaygroundCode.ts
    - src/webviews/documentdb/useBoundViewRecovery.ts
    - src/webviews/components/DisconnectedOverlay.tsx
    - src/documentdb/connectionTeardown.ts
    - src/tree/connections-view/DocumentDBClusterItem.ts
    - src/commands/showConnectionStats/showConnectionStats.ts
    - src/commands/showWorkerStats/showWorkerStats.ts
---

# Iteration 2: implement the connection-lifecycle UX review findings

> **Historical plan and execution record, 2026-11-27.** The [UX review](./01-pr1136-ux-review.md)
> holds the observations and alternatives. Below, each work item separates the original
> request from its disposition. The [unabridged plan and checkpoints](https://github.com/microsoft/vscode-documentdb/blob/01590e0617e3dcf70cb237acab3fd880ca908162/docs/ai-and-plans/features/connection-lifecycle/iterations/02-ux-implementation-plan.md)
> preserve the sequence between the initial local-only authorization and the later Case 2 run.

This is not a current specification. See the [feature overview](../README.md) and
[decisions](../decisions.md), especially 0031–0036: the later design no longer lets
an explicitly disconnected retained tab resume database operations.

## Goal and scope

The plan covered F1–F5 and F7–F12. Recovery must preserve the bound identity, never
replay an operation, keep tree recovery rows actionable and report failures on the
initiating surface. F6 was accepted as-is; Q1 needed no extension change; the
Dashboard diagnostics link went to #1141. Network resilience, account sign-out,
telemetry redesign and unrelated error copy were out of scope.

## Authority and decision gates

**At intake:** F2/F3 and F8–F12 had approved directions, not necessarily final copy.
F1's Shell behavior/label, F4's Retry feedback and F5's stale-click policy still
needed operator decisions; F7 needed live evidence. The plan required rechecking the
source, tests and localization, using existing surfaces, and recording significant
choices with the operator's rationale, not promoting suggestions to decisions.

### Execution authorization (2026-11-27)

The operator invoked `/lead` and approved the choices below for **local work and
commits**. No push, external edit or Case 2 handoff was initially requested.

- Advisor: `claude-opus-5.5`.
- WI-1 expansion, WI-2, WI-3 and WI-5: `mai-code-2`, substituted for the advisor's
  `gpt-6.1-terra` recommendations at the operator's request.
- WI-4: `gpt-6-luna`, the advisor's mechanical-copy recommendation.
- WI-1 stale recovery and WI-6: `gpt-6.1-sol`, retained for lifecycle/authentication logic.
- Tests, builds and other tool-running agents: `mai-code-2-flash`.
- F1: replace the error-row action with **Open shell without authentication**, using the
  bounded authentication/endpoint policy in [decision 0022](../decisions.md#0022-offer-a-separately-unauthenticated-shell-from-failure-rows-only).
- F4: option B, with the bounded copy and in-view announcement in
  [decision 0023](../decisions.md#0023-keep-retained-view-retry-failure-feedback-inside-the-unavailable-dialog).
- F5: option C, with the explicit-click and quiet-background policy in
  [decision 0024](../decisions.md#0024-classify-explicit-stale-recovery-clicks-and-explain-only-failed-actions).
- F3: explicit tree-origin commands are included; webview-origin feedback is unchanged
  ([decision 0025](../decisions.md#0025-tree-origin-failures-use-modals-webview-origin-command-feedback-stays-unchanged)).
- WI-2: the operator requested proposed copy for other unavailable reasons before editing;
  the subsequent reason-specific Shell/Playground proposals were approved. Changed
  identity/settings and sign-in messages remain unchanged. Single-line partial Shell input
  is preserved; partial multi-line and queued evaluation input are cleared, as approved.
- WI-4: F10 changes explanatory copy only; the opt-in credential-save branch is unchanged.
  The final approved wording retains the cluster and successful decoded-password context:
  **Connected to "{cluster}" using the decoded password. Would you like to update your
  saved credentials with the correctly formatted password?**
- F3 expansion: the operator selected extension-owned TreeViews only. Azure Resources
  remains unchanged, with enhancement [#1143](https://github.com/microsoft/vscode-documentdb/issues/1143)
  created at their request. Foreground-origin/event-order verification is still required
  before implementing owned-view expansion.
- F7: current source inspection has not established a defect. A live reproduction is
  still pending; no speculative menu change is authorized.

## Workstream order and dependencies

WI-0 checked the baseline. Its F5, F4 and F1 decisions gated WI-1's stale actions,
WI-3 and WI-6 respectively; WI-2, WI-4 and WI-5 needed no such choice. Only a
reproduced F7 would open WI-7. Work could be grouped by surface as long as each
behavior and its tests remained independently reviewable.

## WI-0: Revalidate findings and settle decision gates

**Plan:** compare source/tests to the review; present the [O2 Retry alternatives](./01-pr1136-ux-review.md#o2-where-should-a-failed-in-view-retry-be-explained-f4)
and [O3 stale-click alternatives](./01-pr1136-ux-review.md#o3-how-should-an-explicit-stale-action-end-f5).
Settle the failure-row Shell label without changing normal startup. Record each choice or blocker and
collect the F7 build, client, latch and refreshed context tag.

**Result:** the advisor checked `dd11ca7d3`; the operator settled F1/F4/F5 above. The
connected tag required a cached client without a hold; credential-save completion
released the update hold. That did not reproduce or disprove F7. The operator chose
live testing, not a speculative fix; WI-0 remained incomplete on that point.

## WI-1: Align tree-action failures and stale explicit recovery (F3, F5)

**Plan:** one modal per failed tree action, including database/index expansion, with a
translated heading and separate detail; children remain actions. Test the provider and
commands for duplicate feedback. For F5, test refresh on an explicit stale click, an
accurate explanation only on actual failure, and quiet cancellation/disposal/obsolete
background replies. Never bypass identity, epoch or latch guards to complete a click.

> **Deferred, escalated (2026-11-27), WI-1a/F3 descendant expansion:** the advisor
> (`claude-opus-5.5`, 40% confidence in origin attribution) found no documented ordering
> between `onDidExpandElement` and the first failing `getChildren`. Options were modals
> for all owned-view failures including background refresh, a workbench event-order probe
> without an API guarantee, or deferral. The operator explicitly chose to ship
> tree-command alignment and defer descendant expansion to
> [#1143](https://github.com/microsoft/vscode-documentdb/issues/1143) until foreground
> attribution is supported. No expansion code was changed. The issue records Azure
> scenarios, benefits, background-noise risks and host-coordination trade-offs.

**WI-1b — explicit tree commands (`57f96b23b`).** Cluster-associated commands got the
single modal. Changing Diagnostics in place resolved the wrapper choice without changing
registrations, public arguments or webview/no-cluster feedback. Review checked callers,
cancellation, original error identity and feedback ownership (advisor 90%; worker's azext
runtime check 99%). Fourteen tests added; Batch 1 build passed, 67 tests in seven files.
Case 2 had not run.

WI-1c split F5 by the surface that owned the action:

**WI-1c-tree — stale clicks (`c77ba2115`).** Under option C, supported actions
refreshed first; only a proven removal/change gave a modal. Disconnect during sign-in
retained the closed-connection explanation. Worker sign-in entry, identity checks,
key/latch mutations and unsupported Azure Workspace guards stayed intact. No helper
export/expansion. Epoch-only tests expected silence but still checked no auth started.
44 cases added across three command files; 73 passed (advisor 85%, worker 97%).

**WI-1c-worker — stale sign-in (`0a01a24e4`).** Only a click from a still-open
terminal/file with a typed removed/changed latch got worker-specific guidance.
Cancellation, closed work, reported revisions, epoch-only and no-latch states stayed
quiet; no reset, stop, restart or rebind. A helper-name error was corrected before edits
to reuse `handleWorkerFailure` and `getPlaygroundRecovery`. Ownership assertions stayed;
the telemetry mock suppressed only the fire-and-forget sign-in action. 38 cases added;
163 passed (advisor 85%).

## WI-2: Correct worker recovery guidance and Shell status output (F2, F8)

**Plan:** localize the rerun guidance and align the manual; do not promise worker-local
variables survive restart. Test same versus changed/removed bindings, and separate
system output from idle, partial and evaluating input. Check manual links/content where
available. WI-2a took the unit-testable wording first; WI-2b ran last because terminal
timing needed a live check. No concurrent Shell edits or added workstream.

**WI-2a (`a2eba522a`):** unchanged settings prompted a tree reconnect and new run in
the existing terminal/file, not a new Shell or pick. Stricter reasons stayed distinct.
The leader checked selector/direct-latch reuse (99%); tests kept no-start/no-replay
assertions and used `vi.waitFor`, not a fixed sleep. 18 new cases in two files; 118 passed.

**WI-2b (`9d434732d`):** “Disconnected” got its own line. The approved policy restored
single-line input and cleared partial multiline and queued evaluation input. Wrapped
input moved the caret to the end first so no old tail appeared beside the status.
Five cases added; 134 Shell tests and the post-fix build passed (advisor 88%).
Real terminal behavior remained a workbench gate.

## WI-3: Keep failed retained-view Retry feedback in context (F4)

**Plan:** if the operator chose O2/B, distinguish the unavailable reason from the
latest attempt. Test typed and thrown failures, restored controls (Retry/Close/X),
announcement, copy access and no replay in the shared hook/overlay and all three views.
No stacked host modal, speculative network diagnosis or raw stack.

**Correction:** the first implementation passed 19 tests and type-checking but could
hide a _new_ removal/settings/identity reason (advisor 80%). The operator qualified
the choice (**2.A**): show the true current reason, but do not take away a previously
offered Retry. They chose **1A**, the current unavailable episode: dismissal/reopening
does not end it; successful recovery does. A later Close-only episode does not inherit
Retry. Neither identity nor hold checks change.

**Result (`6d2e10715`):** each failure announced a separate bounded alert in the dialog.
Retained Retry dispatched `retry`, never `close` or the interrupted operation. Eight
cases added across two files; 23 passed (advisor 88%). An interim type-check met
unfinished WI-6 edits; WI-6 later passed the root check.

**Fixture repair (`039c1cbd8`):** six Document View routes failed because the fixture
did not acknowledge the void `reportDirty` mutation. Returning transport-compatible
`null` fixed the fixture, not the application (`mai-code-2`; leader review 99%).
The rerun exercised the mutation with no remaining page, CSP, RPC or assertion failures.
See [Verification](#verification) for the routes/themes; source scenarios did not verify
the live extension host or screen reader.

## WI-4: Clarify teardown and retained-content wording (F9–F11)

**Plan:** localize and test three wording changes, not new behavior. “Keep open” drops
the confusing disabled suffix, not the operation block or its help. The F10 prompt
above explains what the opt-in action saves without showing the password. “Dismiss
dialog to access view contents” names inspection as well as copying, not reconnection.

**Result (`5d00558cb`):** the operator corrected the leader's generic F10 wording
before commit to retain the cluster and successful decoded-password context. Teardown
settings, save branch and guards stayed unchanged (leader review 99%). One new workflow
test proved dismissal did not save; 26 tests passed in three files, including after
the correction. Batch 1 passed; live presentation was still unverified.

## WI-5: Unify human-readable debug-stat formatting (F12)

**Plan:** use labeled multiline records, consistent headings/indentation, explicit units,
one missing-value convention and no rulers. Test readable output and redaction, not
incidental whitespace. A cached client is not a ping; pending startup is not a live
connection. Keep host and worker counts, held states, Entra expiry, session IDs,
initialization durations and existing username facts only where available.

**Result (`e4a6ad337`):** both commands used **(not available)** for missing fields;
review confirmed the values and redaction boundaries stayed intact (leader 99%).
A typed evaluator with a mocked worker replaced an `as never` fixture. Five new tests;
nine passed across both files, also included in Batch 1.

## WI-6: Offer an unauthenticated Shell from connection failure rows (F1)

**Plan:** distinguish the error-row entry from ordinary authenticated context-menu
startup without reordering recovery rows. Test both paths: no credential read,
mutation or fallback on the anonymous path; if a database command is rejected,
report that failure. Opening a Shell does not authorize an operation.

> **Gate resolved (2026-11-27):** the worker stopped before edits because URI parser errors
> can contain credentials. Advisor `claude-opus-5.5` approved a constructor-only bounded
> replacement at 90%, and removing every mixed-case credential-key spelling at 95%.
> The operator selected **1.A**: **Invalid connection string.**, with the unsafe parser
> error/cause discarded entirely. WI-6 implementation resumed with the previously approved
> zero-cache, endpoint, trust and lifecycle constraints.

> **Completion scope approved (2026-11-27):** the operator questioned blanket removal of
> working suggestions, then agreed to an internal `includeClusterMetadata` flag that preserves
> local completion/ghost behavior but excludes authenticated shared metadata from the new
> anonymous diagnostic path. The completion provider and its existing tests are directly
> dependent owned files. Normal Shell behavior is unchanged; no fake IDs, new setting or
> blanket completion disablement was authorized.

> **Done (2026-11-27), commit `aea08108a`:** the failure-row Shell is a separate NoAuth entry
> with a sanitized, re-read endpoint and epoch/latch guards. It does not read `CredentialCache`,
> alter saved credentials/clients, use shared authenticated metadata, pin an authenticated
> identity, create a token relay, fall back to saved authentication or replay operations.
> Local completion/history/bracket behavior and normal Shell startup are preserved. Constructor
> parser errors become the approved bounded message without an unsafe cause. Pre-terminal
> failures use one modal; later driver failures stay in the terminal.
> Decisions: operator, explicit F1 authentication/endpoint/parser/metadata boundaries; advised
> (`claude-opus-5.5`), 88% full-path approval and 90% approval of the final pre-terminal hunk.
> Actual/recommended model: `gpt-6.1-sol`. Seventy-two cases were added across the existing/new
> test files; the initial eight-suite run passed 392 tests without TDD failures, the final
> command suite passed 29 and the strengthened Shell suite passed 111. Root type-check passed;
> build/localization followed in the final batch. No public command contract or manifest entry was added.

## WI-7: Investigate F7 only if WI-0 reproduces it

**Conditional plan:** fix only a demonstrated refresh/context-tag defect. Regression
test the exact repaired-and-connected transition and that Disconnect stays hidden for
disconnected/error items, no client or an active latch. A negative live run needed a
record of the build and state checks before closing F7 without code.

> **Deferred, escalated (2026-11-27), operator decision:** leave F7 pending live testing
> with no speculative implementation. On the current build, try failed saved-password
> connection → Update Credentials → **Yes, reconnect now** → databases appear →
> right-click the refreshed cluster. Capture whether **Disconnect** is present, the cached
> client/held state from **Show Connection Stats**, and whether collapse/expand or Refresh
> changes the menu. Record the actual build/commit and state; do not label a source-only
> check **not reproducible**.

## Cross-workstream verification

The plan called for a Case 1 build (`npm run build`) and focused tests
(`npx vitest run <touched test paths>`) for each implemented workstream, plus webview
scenarios where behavior changed. Check action-only rows, identity safety and
`vscode.l10n.t()` usage; regenerate localization for changed strings and edit the manual
only for changed guidance. Record deviations and negative evidence, not just passes.
Case 2 was a separate handoff gate. Results for both endpoints follow.

## Progress

| WI   | Status                                                      | Outcome / decision / verification                                 |
| ---- | ----------------------------------------------------------- | ----------------------------------------------------------------- |
| WI-0 | Gates approved; F7 live evidence pending                    | Current-code baseline checked; no live reproduction claim         |
| WI-1 | Implemented and locally verified; expansion deferred        | `57f96b23b`, `c77ba2115`, `0a01a24e4`; F3 expansion follows #1143 |
| WI-2 | Implemented and locally verified; terminal check pending    | `a2eba522a`, `9d434732d`; final Shell suite 134 passed            |
| WI-3 | Implemented and locally verified                            | `6d2e10715`, fixture `039c1cbd8`; 24 source routes passed         |
| WI-4 | Implemented and locally verified; live presentation pending | `5d00558cb`; generated localization current                       |
| WI-5 | Implemented and locally verified                            | `e4a6ad337`; Batch 1 build/tests passed                           |
| WI-6 | Implemented and locally verified                            | `aea08108a`; full-path approval 88%, final hunk 90%               |
| WI-7 | Deferred pending operator reproduction                      | No speculative code change; exact live sequence recorded          |

## Outcome

**Initial endpoint: local work, committed and Case 1 verified.** No push or review handoff was requested.
The only external edit was the operator-requested enhancement issue
[#1143](https://github.com/microsoft/vscode-documentdb/issues/1143). No CI run for a pushed head
is claimed. Case 2 (including `prettier-fix`, lint, strict package-test type-check, full runtime
suite and packaging) had not run at this point; see the [subsequent authorization and results](#case-2-follow-up-2026-11-27).

### Unverified workbench checks

1. **Shell output:** disconnect while idle, with partial single-line input, with a long wrapped
   input whose caret was moved Home, in multiline mode and while evaluating. Verify a separate
   system status line, preserved visible single-line input, cleared multiline/queued input and
   no stale output or replay. Try this before pushing.
2. **F7:** run the recorded failed-password → Update Credentials → reconnect → refreshed
   Disconnect-menu sequence on the current build. Capture client/held state; do not infer a
   regression from source or label it not reproducible without the live run.
3. **Presentation/accessibility:** inspect the Keep open/decoded-password/X copy in the workbench
   and verify a real screen reader notices each failed Retry. Source browser and ARIA tests are
   not a screen-reader or installed-extension check.

### Verification

- `npm run l10n`: passed; generated bundle committed separately as `6959c70f5`.
- `npm run build`: passed in the final batch and again after the last wrapped-cursor fix.
- Focused runtime batch: **18 files, 583 tests passed** (11.33 s).
- After the last added regression: the unchanged earlier files retain that result; the final
  Shell suite was rerun separately and **134 tests passed** (11.36 s). No combined 584-test
  invocation is claimed.
- Browser manifest/route tests: **47 passed** with the browser-specific Vitest config.
- Real source browser helpers: **24 unique routes ready** across all three themes:
  Collection View 9, Document View 9, Dashboard 6. A missing void-mutation fixture caused six
  initial Document View failures and was repaired in `039c1cbd8`; the rerun passed.
- No TDD contract failures. One interim root type-check saw concurrent unfinished NoAuth edits;
  the later root type-check and final builds passed.
- All owned browser/watch helpers were stopped. No dependency installation was required.
- Unrelated untracked `.copilot-connection-relays/` and `.copilot-connection-telemetry/` were
  left untouched.

### Decisions, review and model plan

Thirty substantive advisory packets ran across six `claude-opus-5.5` agents. The exact
code revisions received logic reviews under the approved model mapping. Decisions
0022–0025 record the operator's choices; WI-1, WI-3, WI-4 and WI-6 record where a
proposed implementation was rejected or corrected and why.

### Usage: cumulative run

Start **2026-11-27 11:06:38 UTC**, snapshot **14:23 UTC**: approximately 196 minutes wall-clock.
Model-request spans below sum to 162m20s; overlapping model/tool/check spans are not additive.
Build and localization durations were not separately reported. The final response and subsequent
progress-record writes are excluded from this snapshot. AIU are not dollars.

| Model            | Role    | Requests | Summed model time |    AIU | Share |
| ---------------- | ------- | -------: | ----------------: | -----: | ----: |
| claude-opus-5.5  | advisor |      146 |            21m16s | 1277.8 | 47.6% |
| gpt-6-luna       | coding  |       13 |             1m13s |    2.0 |  0.1% |
| gpt-6.1-sol      | leader  |      135 |            95m58s | 1019.3 | 37.9% |
| gpt-6.1-sol      | coding  |      123 |            23m46s |  321.0 | 11.9% |
| mai-code-2       | coding  |       89 |            16m13s |   64.5 |  2.4% |
| mai-code-2-flash | checks  |       41 |             3m54s |    1.7 |  0.1% |

| Role    | Requests | Summed model time |    AIU | Share |
| ------- | -------: | ----------------: | -----: | ----: |
| leader  |      135 |            95m58s | 1019.3 | 37.9% |
| coding  |      225 |            41m12s |  387.5 | 14.4% |
| advisor |      146 |            21m16s | 1277.8 | 47.6% |
| checks  |       41 |             3m54s |    1.7 |  0.1% |

**Totals:** leader 1019.3 AIU; subagents 1667.0 AIU; run 2686.3 AIU.

| Model / role              |      Input |  Output | Cache read | Cache write | Reasoning |
| ------------------------- | ---------: | ------: | ---------: | ----------: | --------: |
| claude-opus-5.5 / advisor | 11,507,254 | 125,393 |  9,846,990 |   1,659,908 |    66,048 |
| gpt-6-luna / coding       |    723,017 |   9,623 |    653,250 |      69,728 |     6,183 |
| gpt-6.1-sol / leader      | 30,887,461 | 244,993 | 30,106,530 |     780,526 |   174,956 |
| gpt-6.1-sol / coding      | 10,009,918 |  77,779 |  9,413,490 |     596,059 |    27,223 |
| mai-code-2 / coding       |  5,329,087 |  47,245 |  4,499,968 |           0 |    20,975 |
| mai-code-2-flash / checks |    923,922 |   9,468 |    708,096 |           0 |     4,554 |

Cache/reasoning fields may overlap input/output; do not sum them into a purported token total.

### Usage: resumed work

Separate window **12:37:15–14:24 UTC**, approximately 107 minutes wall-clock, following the
operator-reported authentication restoration. The original blocked edit succeeded on retry;
no alternative access route was used while it was denied. This window is a subset of the
cumulative run, not an additional charge to add to it.

| Model            | Role    | Requests | Summed model time |   AIU | Share |
| ---------------- | ------- | -------: | ----------------: | ----: | ----: |
| claude-opus-5.5  | advisor |       47 |             6m25s | 503.8 | 30.8% |
| gpt-6.1-sol      | leader  |       72 |            72m44s | 849.7 | 52.0% |
| gpt-6.1-sol      | coding  |       89 |            18m37s | 250.9 | 15.4% |
| mai-code-2       | coding  |       45 |             6m34s |  28.6 |  1.7% |
| mai-code-2-flash | checks  |       36 |             3m36s |   1.4 |  0.1% |

| Role    | Requests | Summed model time |   AIU | Share |
| ------- | -------: | ----------------: | ----: | ----: |
| leader  |       72 |            72m44s | 849.7 | 52.0% |
| coding  |      134 |            25m11s | 279.5 | 17.1% |
| advisor |       47 |             6m25s | 503.8 | 30.8% |
| checks  |       36 |             3m36s |   1.4 |  0.1% |

**Resumed totals:** leader 849.7 AIU; subagents 784.7 AIU; run 1634.4 AIU.

| Model / role              |      Input |  Output | Cache read | Cache write | Reasoning |
| ------------------------- | ---------: | ------: | ---------: | ----------: | --------: |
| claude-opus-5.5 / advisor |  3,209,592 |  37,413 |  2,449,519 |     759,947 |    19,439 |
| gpt-6.1-sol / leader      | 23,416,229 | 178,087 | 22,779,798 |     636,215 |   147,875 |
| gpt-6.1-sol / coding      |  7,974,254 |  62,647 |  7,521,903 |     452,084 |    21,678 |
| mai-code-2 / coding       |  2,962,098 |  17,172 |  2,607,104 |           0 |     7,978 |
| mai-code-2-flash / checks |    836,803 |   9,122 |    674,304 |           0 |     4,476 |

**Optimization:** advising was the largest cumulative category (47.6%); leading was the largest
resumed category (52.0%). Repeated contract clarification, broad initial reading and long leader
turns were substantial overhead compared with coding/checks. For a future run, consolidate UX and
ownership gates into one compact packet, correct exact interfaces before dispatch, and keep leader
handoffs short. Preserve the approved model plan; these unlike tasks do not establish a model-quality
ranking.

## Case 2 follow-up (2026-11-27)

The operator requested committing the work, running the full Case 2 list, addressing failures,
then pushing once. A dedicated draft head, `dev/tnaum/connection-lifecycle-ux`, targets
`feature/connection-lifecycle`; the milestone is 1.2.0. The earlier local-only outcome above is
the record of the preceding endpoint, not the current publishing authorization.

| Command                   | Result                                                |
| ------------------------- | ----------------------------------------------------- |
| `npm run l10n`            | Passed                                                |
| `npm run prettier-fix`    | Passed; 18 formatted files committed as `6a8ad8756`   |
| `npm run l10n:check`      | Passed                                                |
| `npm run lint`            | Passed with the default heap after the fixes below    |
| `npm run build`           | Passed; rerun after the scoped lint fixes             |
| `npm run typecheck:tests` | Passed (exact strict package-test script)             |
| `npx vitest run`          | 449 files passed; 10,205 tests passed, 1 skipped      |
| `npm run package`         | Passed; rerun after fixes, producing the current VSIX |

The first lint run exhausted the default Node heap. The operator identified the main-branch
worktree exclusion fix, which was ported from `f38e0282f` as `9553a3810`, without merging unrelated
main changes. Its regression test passed, and lint no longer required an increased heap.
The now-completing lint run exposed 20 diagnostics in seven changed files; `mai-code-2` corrected
only type-visible comparisons, mock/error typing, synchronous awaits and log inspection.
All existing assertions, unknown-error coverage, error identity, view identifiers and redaction
coverage were retained. Those fixes are committed as `feb640c3f`; targeted lint and 63 focused
tests passed. Final default-heap lint, build and packaging passed after targeted formatting.
The added worktree regression passed; its three ported files passed the formatting check.

Readiness remains separate from publishing: there is no committed Section 6 AI pre-review file
for this UX round. The dedicated PR stays draft. The live workbench/F7/screen-reader checks and
the explicit #1143 deferral remain as recorded above; no human-review readiness is claimed.
No unrelated untracked `.copilot-connection-*` directories were changed.
