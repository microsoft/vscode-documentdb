---
feature: connection-lifecycle
kind: ux-review
status: historical
prs: [1136]
created: 2026-11-27
---

# Connection lifecycle — UX Review Pack

> **Historical review, 2026-11-27.** The F-items distinguish what the operator saw from
> what the source suggested. “Open” and quoted UI text refer to this pass, not today's
> extension. The [next iteration](./02-ux-implementation-plan.md) records what was
> authorized, implemented, deferred and tested.

- **Feature area:** connection-tree recovery; Disconnect / Reconnect; saved credential
  and destination edits; Collection, Document and Dashboard views; Interactive Shell;
  Query Playground; Azure Discovery account / tenant flows.
- **PR / branch:** [#1136](https://github.com/microsoft/vscode-documentdb/pull/1136) ·
  `feature/connection-lifecycle` · draft.
- **Code snapshot:** [`402b8e052`](https://github.com/microsoft/vscode-documentdb/commit/402b8e05251a5e2e688ac5d4a8eba8e8ce520139).
  This iteration is evidence about that revision, not a promise of current behavior.
- **Related design docs:** [feature overview](../README.md),
  [accepted decisions](../decisions.md), [implementation plan](./01-implementation-plan.md).
- **User-facing reference:** [connection and recovery manual](../../../../user-manual/connecting-to-databases.md).
- **Scope:** interaction, feedback, recoverability, retained work, identity continuity,
  and cancellation. Internals appear only to explain visible behavior. Infrastructure
  resilience beyond this PR, proactive account sign-out and stale-result indicators
  remain follow-ups #1105, #1119 and #1106, respectively.
- **Review date:** 2026-11-27.

For sample messages and review questions, see [Appendix C](#appendix-c--message-walkthrough-what-the-user-sees-and-when).
The [unabridged review pack](https://github.com/microsoft/vscode-documentdb/blob/01590e0617e3dcf70cb237acab3fd880ca908162/docs/ai-and-plans/features/connection-lifecycle/iterations/01-pr1136-ux-review.md)
preserves the full diagrams, message templates and source citations. Relative source
links name the files; their line numbers refer to `402b8e052`. For current intent, use the overview and manual:
explicit Disconnect now leaves retained views read-only even after Reconnect.

## How this review was run

The assistant traced the manifest, commands, tree, views, workers and Azure flows to seed
F1–F6. The operator then drove the extension and dictated observations, checked here
against source; transcripts omit the test hostname. Only an explicit operator decision
settled a recommendation.

**Case 1 preparation:** `npm run build` passed and local references resolved. No runtime
tests ran for the docs change. Case 2 (including `prettier-fix`) was deferred on the draft;
this was neither an AI code review nor a packaged-VSIX or telemetry gate.

## Legend

### Priority

| Priority | Meaning                                            |
| -------- | -------------------------------------------------- |
| **P0**   | Blocking — the user gets stuck                     |
| **P1**   | Broken / misleading, or a consistency & safety gap |
| **P2**   | Polish, expectation, or a smaller feature gap      |
| **P3**   | Nice-to-have / cosmetic / acknowledged             |

### Status

| Status             | Meaning                                                                  |
| ------------------ | ------------------------------------------------------------------------ |
| 🟠 **Open**        | Recorded + analyzed; carries a recommendation but stays a _suggestion_   |
| 🟡 **Open (soft)** | Open, but the recommendation depends on an investigation or is "as-is"   |
| ✅ **Implemented** | A change was made on this branch and verified (Decision + commit link)   |
| 🚫 **Closed**      | Won't fix — with a mandatory one-line reason                             |
| 🔗 **Tracked**     | Deferred to a repo issue (linked); dropped from the active priority list |

> Anything unresolved carries forward to the next iteration. An item leaves the active
> list only as Implemented, Closed with a reason, or Tracked with an issue link.

### Markers (inline)

| Marker            | Meaning                                                 |
| ----------------- | ------------------------------------------------------- |
| ⚠️ **Flag**       | Confirmed gap or bug                                    |
| 💡 **Suggestion** | A design/wording recommendation to react to             |
| 🔍 **Answered**   | A "how does this work?" question answered from the code |

Recommendations without an explicit decision remained open.

---

## User interaction map

Use I1–I13 for tree entry, repair and teardown; I14–I19 for retained views and
transfer guards; I20–I25 for workers, Azure and diagnostics. The inventory identifies
where each action ended.

### Interaction inventory

The primary tree source is
[ClusterItemBase.ts](../../../../../src/tree/documentdb/ClusterItemBase.ts);
the command surface and gating are in [the manifest](../../../../../package.json#L1349)
and [command registration](../../../../../src/documentdb/ClustersExtension.ts#L1014).

| #   | User action / entry                                                        | Implementation reference                                                                                                                                                                                                                                  | Terminal states / feedback                                                                                                           |
| --- | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| I1  | Expand cluster in Connections, Discovery or Azure Resources                | [connect and expand](../../../../../src/tree/documentdb/ClusterItemBase.ts#L153)                                                                                                                                                                          | Cancellable progress; databases; modal + repair rows; cancellation without an error dialog                                           |
| I2  | Click Create Database / Create Collection in an empty tree                 | [cluster empty state](../../../../../src/tree/documentdb/ClusterItemBase.ts#L649), [database empty state](../../../../../src/tree/documentdb/DatabaseItem.ts#L97)                                                                                         | Creation wizard, result/refresh or command error; cancel leaves the empty state                                                      |
| I3  | Expand an existing database or Indexes node                                | [database](../../../../../src/tree/documentdb/DatabaseItem.ts#L72), [indexes](../../../../../src/tree/documentdb/IndexesItem.ts#L66)                                                                                                                      | Collections/indexes or provider error feedback; F3                                                                                   |
| I4  | Refresh view/node or click Retry                                           | [Retry](../../../../../src/commands/retryAuthentication/retryAuthentication.ts#L63)                                                                                                                                                                       | Error cache reset and fresh expansion; some stale-state guards are silent, F5                                                        |
| I5  | Click Retry for a rejected Azure RU key                                    | [key replacement](../../../../../src/commands/retryAuthentication/retryAuthentication.ts#L92)                                                                                                                                                             | Explicit fresh ARM key read; reconnect on refresh; modal on key-read failure                                                         |
| I6  | Click Retry sign-in under failed Entra cluster                             | [sign-in](../../../../../src/commands/signInAgain/signInAgain.ts#L74)                                                                                                                                                                                     | Interactive authentication; tree refresh; translated failure modal; cancel/stale guard                                               |
| I7  | Click Diagnose connection… or invoke Diagnose from the palette             | [diagnose command](../../../../../src/commands/diagnoseConnection/diagnoseConnection.ts#L27)                                                                                                                                                              | Read-only diagnostics panel; palette first picks a stored cluster                                                                    |
| I8  | Click Open shell in failure rows / cluster context menu                    | [shell command](../../../../../src/commands/openInteractiveShell/openInteractiveShell.ts#L45)                                                                                                                                                             | Terminal and connection banner, or missing-credentials notification with no terminal, F1                                             |
| I9  | Click Update connection string… / Update credentials…                      | [destination edit](../../../../../src/commands/updateConnectionString/updateConnectionString.ts#L77), [credential edit](../../../../../src/commands/updateCredentials/updateCredentials.ts#L147)                                                          | Wizard; save feedback; changed settings retire webviews; error-node credential wizard asks whether to reconnect                      |
| I10 | Respond to old-Shell-settings notice after an edit                         | [Shell choice at review](https://github.com/microsoft/vscode-documentdb/blob/402b8e05251a5e2e688ac5d4a8eba8e8ce520139/src/commands/saveConnectionEdit.ts#L136)                                                                                            | Modal; Disconnect stops workers; dismissal keeps running workers on previous settings                                                |
| I11 | Right-click connected cluster → Disconnect                                 | [Disconnect](../../../../../src/commands/disconnect/disconnect.ts#L18), [tab choice](../../../../../src/documentdb/connectionTeardown.ts#L55)                                                                                                             | Hidden from palette; connected-only menu; task block, tab choice, dirty warning, or teardown                                         |
| I12 | Click Reconnect under a disconnected cluster                               | [Reconnect](../../../../../src/commands/disconnect/disconnect.ts#L32)                                                                                                                                                                                     | Unlatch and tree refresh; connection result follows expansion; stale guard is silent                                                 |
| I13 | Delete one/multiple saved connections or a folder                          | [connection removal](../../../../../src/commands/removeConnection/removeConnection.ts#L23), [folder removal](../../../../../src/commands/connections-view/deleteFolder/ExecuteStep.ts#L22)                                                                | Shared destructive confirmation + teardown; refresh; configured summary; failures surfaced                                           |
| I14 | Collection View: run, page, refresh, manipulate documents                  | [Collection View](../../../../../src/webviews/documentdb/collectionView/CollectionView.tsx#L179)                                                                                                                                                          | Current results or typed unavailable dialog; stale replies ignored; failed operations not replayed                                   |
| I15 | Collection View: Indexes and Query Insights actions                        | [Indexes tab](../../../../../src/webviews/documentdb/collectionView/indexesTab/IndexesTab.tsx), [Query Insights tab](../../../../../src/webviews/documentdb/collectionView/queryInsightsTab/QueryInsightsTab.tsx)                                         | Shared parent lifecycle blocking; results retained; repair through tree + Retry                                                      |
| I16 | Document View: edit, Save, Refresh                                         | [Document View](../../../../../src/webviews/documentdb/documentView/documentView.tsx#L90)                                                                                                                                                                 | Dirty draft tracked; server actions blocked when unavailable; close/discard confirmation                                             |
| I17 | Dashboard: refresh, create/drop, open views, copy/export                   | [Dashboard](../../../../../src/webviews/documentdb/clusterDashboard/ClusterDashboard.tsx), [row commands](../../../../../src/webviews/documentdb/clusterDashboard/clusterDashboardController.ts#L254)                                                     | Busy state and results; unavailable dialog; no pending delete replay; retained namespace reference can be copied                     |
| I18 | Unavailable webview: Retry / Close view / X                                | [overlay](../../../../../src/webviews/components/DisconnectedOverlay.tsx#L37), [recovery hook](../../../../../src/webviews/documentdb/useBoundViewRecovery.ts#L93)                                                                                        | Same-binding recovery without replay; typed reason remains in dialog; exception notification, F4; confirmed close; X permits copying |
| I19 | Import, export, copy/paste while attempting teardown/edit                  | [import lease](../../../../../src/commands/importDocuments/importDocuments.ts#L161), [export lease](../../../../../src/commands/exportDocuments/exportDocuments.ts#L57), [task guard](../../../../../src/services/taskService/resourceUsageHelper.ts#L19) | Registered task/lease blocks teardown in modal; running transfer is not interrupted                                                  |
| I20 | Retained Shell: run after disconnect/reconnect; Sign in again              | [worker evaluation](../../../../../src/documentdb/shell/ShellSessionManager.ts#L340), [sign-in action](../../../../../src/documentdb/shell/DocumentDBShellPty.ts#L941)                                                                                    | Same-settings worker restart; bounded failure output; warning action; successful sign-in has a rerun cue; F2/F5                      |
| I21 | Playground: Run All / Run Selected; unbound connect-on-run                 | [execution](../../../../../src/commands/playground/executePlaygroundCode.ts#L101)                                                                                                                                                                         | Database picker if unbound; progress + result document; latch warning; cancellation without execution                                |
| I22 | Playground CodeLens/status connection choice; Sign in again                | [connection picker](../../../../../src/commands/playground/connectDatabase.ts#L35), [recovery](../../../../../src/commands/playground/executePlaygroundCode.ts#L367)                                                                                      | Confirm switching; picker cancellation preserves binding; sign-in stops evaluator without replay or completion cue, F6               |
| I23 | Azure provider Refresh/Retry; Manage Accounts; Adjust Filters              | [provider root](../../../../../src/plugins/service-azure-mongo-vcore/discovery-tree/AzureServiceRootItem.ts#L38), [listing](../../../../../src/plugins/api-shared/azure/AzureSubscriptionProviderWithFilters.ts#L96)                                      | Fresh listing; partial warning + Show Output; empty-state modal and actionable Retry                                                 |
| I24 | New/edit Entra connection: tenant, manual ID, Retry, Manage Azure Accounts | [new tenant picker](../../../../../src/commands/newConnection/PromptTenantStep.ts#L32), [edit tenant picker](../../../../../src/commands/updateCredentials/PromptTenantStep.ts)                                                                           | Tenant selection/manual validation; recoverable lookup state; initial 5 s timeout and explicit retry up to 30 s                      |
| I25 | Show Connection Stats / Show Worker Stats during review                    | [connection stats](../../../../../src/commands/showConnectionStats/showConnectionStats.ts#L32)                                                                                                                                                            | Output channel; client state/generation and token expiry; worker stats are a separate surface                                        |

### Failure and feedback surface matrix

The same failure could look different depending on who initiated the action:

- **Tree:** first connect and cached acquisition/listing failures showed a translated
  modal with separate detail and action-only children. Explained database/index failures
  used a notification (F3). Tree sign-in and Azure key-read failures had dedicated modals.
- **Retained view:** a typed reason stayed over the content. An unexpected Retry error
  went to a host notification (F4); a failed close confirmation stayed in the dialog.
- **Worker:** bounded terminal/result text, with a sign-in warning only when safe. Distinguish
  F1's terminal startup failure from no terminal after cache eviction, and F5's explicit
  stale click from intentionally silent cancellation, background counts and obsolete replies.
- **Persistence:** saving credentials did not guarantee usability (C7). Partial removal used
  the summary setting; all-failed removal notified regardless. Check that a storage failure
  restores the Reconnect state (C10). A task-blocking modal did not stop the task.
- **Discovery:** partial listings warned and offered Show Output; empty listings offered
  account/filter repair. Tenant lookup failures kept Retry, manual ID and account management (C11).

---

## The story in one paragraph

The operator could reuse the same Shell and Playground after tree Reconnect, despite
instructions to start over. In contrast, Open shell on an invalid saved password
retried that password. The review separated misleading guidance from safety guards
that should stay: never replay an operation or silently switch identity.

---

## Priority index

| #   | Priority | Item                                                                              | Status         |
| --- | -------- | --------------------------------------------------------------------------------- | -------------- |
| F1  | **P1**   | Offer unauthenticated Shell from failure rows; choose a clear label               | 🟠 Open        |
| F2  | **P1**   | Worker recovery wording requests unnecessary new Shell / connection pick          | 🟠 Open        |
| F3  | **P1**   | Use modal failure feedback for tree-originated actions                            | 🟠 Open        |
| F7  | **P1**   | Disconnect missing after credential repair; version uncertain                     | 🟡 Open (soft) |
| F4  | **P2**   | Retry exceptions appear outside the retained-view dialog                          | 🟠 Open        |
| F5  | **P2**   | State-drift guards silently terminate explicit recovery clicks                    | 🟠 Open        |
| F8  | **P2**   | Shell Disconnected output looks like text entered at the prompt                   | 🟠 Open        |
| F9  | **P2**   | Shorten Keep open (disabled) to Keep open                                         | 🟠 Open        |
| F10 | **P2**   | Explain that decoded-password confirmation saves the correctly formatted password | 🟠 Open        |
| F11 | **P2**   | X label should describe access, not only copying                                  | 🟠 Open        |
| F12 | **P2**   | Unify connection/worker debug-stat format for human readability                   | 🟠 Open        |
| F6  | **P2**   | Playground sign-in succeeds without a completion or rerun cue                     | 🚫 Closed      |

## P0 — Blocking (the user gets stuck)

No P0 seeded. Promote an item only after confirming that no usable recovery path exists.

## P1 — Broken / misleading, or consistency & safety

### F1. Error-recovery Shell should not retry the failing authentication ⚠️

**Priority:** P1 · **Status:** 🟠 Open

**Observation (operator, 2026-11-27):** a No Authentication connection opened the Shell
and showed a prompt. An invalid key/password opened a Shell that attempted the saved
authentication and failed. Relevant output, with the host omitted:

```text
Connected to: {test host}
Authentication: No Authentication | Database: test
Type "help" for available commands.
test>
```

```text
Failed to connect: Invalid key
Run a command to try connecting again, or close this terminal.
test>
```

> **TN leans towards always offering Shell without authentication from error rows.**
> The label should make that difference explicit; “Open shell (w/o auth)” was offered
> as a possible name, not a final wording decision.

**Finding:**

- ⚠️ [Every cluster failure offers Open shell](../../../../../src/tree/documentdb/ClusterItemBase.ts#L431).
  The [current command uses ordinary Shell startup](../../../../../src/commands/openInteractiveShell/openInteractiveShell.ts#L60);
  [the worker builds Native authentication from cached credentials](../../../../../src/documentdb/shell/ShellSessionManager.ts#L435),
  rather than selecting an unauthenticated diagnostic session for failure rows.
  This supports the reported NoAuth-versus-invalid-key behavior.
- [Failed startup evicts non-recoverable credentials](../../../../../src/tree/documentdb/ClusterItemBase.ts#L324);
  [the stored connection calls that cleanup](../../../../../src/tree/connections-view/DocumentDBClusterItem.ts#L386)
  before returning its recovery children. The user can therefore receive “Not signed in”
  instead of the promised diagnostic terminal. This original pre-assessment branch
  remains conditional; it does **not** mean every invalid-key click fails to open.
  The operator's tested branch opened and then failed authentication instead.
- 🔍 This conflicts with the stated intent that experts can open a Shell on every failure
  in the [tree architecture guidance](../../../../../.github/skills/tree-cluster-architecture/SKILL.md#failure-presentation-actions-only).
  It is a command precondition gap, not evidence that Shell automatically repairs authentication.

💡 **Suggestion:** For error-row entry only, open a separately unauthenticated Shell
without changing saved credentials or the existing connection identity. Do not silently
fall back to saved credentials after a server rejects anonymous operations. A Shell
opening without authentication is not a promise that database commands are authorized.
Normal context-menu Open Shell should keep its existing authenticated behavior.

| Name option                           | Pros                                                   | Cons                                            |
| ------------------------------------- | ------------------------------------------------------ | ----------------------------------------------- |
| **Open shell without authentication** | Recommended; explicit, plain language, no abbreviation | Longer tree row                                 |
| Open unauthenticated shell            | Accurate and shorter                                   | More technical vocabulary                       |
| Open shell (no authentication)        | Consistent with the No Authentication method label     | Parenthetical is less readable in a narrow tree |
| Open shell (w/o auth)                 | Short                                                  | Two abbreviations; least clear for non-experts  |

**Decision state:** operator's preferred recovery direction recorded; final label and
implementation are still open. No anonymous-startup behavior has been added.

### F2. Retained-worker guidance overstates when reopening or re-picking is required ⚠️

**Priority:** P1 · **Status:** 🟠 Open

**Observation (operator, 2026-11-27):** the disconnected Shell requested a tree reconnect
and a new Shell, but after reconnecting the **same terminal** ran the query successfully.
The disconnected Playground warned:

> This connection is unavailable. Reconnect from the tree, then re-pick it here.

After tree Reconnect, running the retained Playground recovered without a connection
pick. The operator found “re-pick it here” difficult to interpret. The other two
observations reported with F2 are tracked separately as [F7](#f7-disconnect-menu-missing-after-credential-repair)
and [F8](#f8-disconnected-is-written-beside-the-active-shell-prompt).

**Finding:**

- ⚠️ [Shell user-disconnected output](../../../../../src/documentdb/shell/DocumentDBShellPty.ts#L895)
  says to reconnect and open a new shell. [Playground's generic unavailable guidance](../../../../../src/commands/playground/executePlaygroundCode.ts#L356)
  says to reconnect and re-pick.
- 🔍 Same-settings reuse is supported: teardown stops workers but preserves the
  [terminal](../../../../../src/documentdb/shell/DocumentDBShellPty.ts#L273);
  the [next Shell evaluation restarts its worker](../../../../../src/documentdb/shell/ShellSessionManager.ts#L340).
  [Playground checks the original fingerprint when spawning](../../../../../src/documentdb/playground/PlaygroundEvaluator.ts#L276)
  and can use the retained binding.
- The [manual at the reviewed revision described reuse without a new terminal or pick](https://github.com/microsoft/vscode-documentdb/blob/402b8e05251a5e2e688ac5d4a8eba8e8ce520139/docs/user-manual/connecting-to-databases.md#disconnect-and-reconnect).
  Source behavior supports that intent; the error wording is the mismatch. Identity or
  destination changes still require the stricter guidance.

> **Decision (Iteration 1):** for an unchanged disconnected connection, direct the person
> to reconnect from the tree and run the command/script again, not open a new Shell or
> re-pick the Playground. **Reason:** the operator verified in-place recovery; “re-pick
> it here” is not easy to follow.

💡 **Proposed copy:** Shell:
**“Disconnected. Reconnect from the tree, then run your command again.”**
Playground:
**“This connection is disconnected. Reconnect from the tree, then run the script again.”**
These are proposed exact strings for the approved direction, not current source copy.
Preserve separate guidance when the connection was removed or its host/identity changed;
do not promise recovery or preservation of worker-local variables in those cases.

### F3. Sibling tree expansion failures use modal versus notification feedback ⚠️

**Priority:** P1 · **Status:** 🟠 Open

**Observation / direction (operator, 2026-11-27):**
“yes, modal all the way please, that's our ux guideline.”
The later clarification is: **“I meant modals for tree actions.”**
This is a policy decision; the operator did not supply a new reproduction transcript
for each descendant failure.

**Finding:**

- ⚠️ [Cluster expansion renders a modal](../../../../../src/tree/documentdb/ClusterItemBase.ts#L527)
  with translated heading and separate detail.
- [Database](../../../../../src/tree/documentdb/DatabaseItem.ts#L81) and
  [index](../../../../../src/tree/documentdb/IndexesItem.ts#L121) failures propagate to
  [the shared provider catch](../../../../../src/tree/BaseExtendedTreeDataProvider.ts#L606),
  which renders an explanation and cause in a non-modal notification.
- The [error-translation guidance](../../../../../.github/skills/error-translation/SKILL.md#adding-a-call-site)
  shows modal-plus-detail tree presentation. The shared catch is an inherited boundary,
  not a newly introduced renderer; code wins for current behavior, while the discrepancy
  should be resolved explicitly rather than silently treating the guidance as implemented.

> **Decision (Iteration 1):** failures of tree-originated actions, including expansion
> and tree commands, use modal feedback. **Reason:** this is the operator's stated UX
> guideline. Keep tree children as recovery actions, not error paragraphs.

This does **not** make every worker or webview failure a host modal. It supersedes the
earlier suggestion here to leave tree database-command notification policy separate.
Use a translated heading and separate error detail consistently; avoid two modals for
one action. [O1](#o1-tree-modal-policy-and-in-view-feedback-are-separate-f3f4)
records the same scoped decision.

### F7. Disconnect menu missing after credential repair

**Priority:** P1 · **Status:** 🟡 Open (soft)

**Observation (operator, 2026-11-27):** failed connect → Update Credentials → allow
reconnect with fresh credentials → the cluster context menu did not offer Disconnect.
The operator explicitly questioned whether an older version was being tested.
After restart and a fresh healthy connection, Disconnect was available.

**Finding:**

- 🔍 [The manifest gates Disconnect](../../../../../package.json#L1355) on a cluster
  tree item with the `connected` context tag and no multi-selection.
- [The tag is emitted when a cached client exists and no latch applies](../../../../../src/tree/documentdb/ClusterItemBase.ts#L689);
  [the stored cluster uses that helper](../../../../../src/tree/connections-view/DocumentDBClusterItem.ts#L484).
- [Credential repair resets error state when reconnect was chosen, then refreshes](../../../../../src/commands/updateCredentials/updateCredentials.ts#L183).
  These are the current-code eligibility checks, **not a confirmed root cause**.

💡 **Suggestion:** reproduce that exact sequence in the current build before changing
the menu. Capture client existence/latch and the refreshed tree context tag. Do not
claim the old-version possibility has been ruled out or mark the feature fixed by restart.

## P2 — Polish, expectation, or feature gap

### F4. Retry exceptions leave the dialog intact but report elsewhere ⚠️

**Priority:** P2 · **Status:** 🟠 Open

**Observation:** Not yet observed live. Retry an unavailable view while the server remains
unreachable; compare a typed unavailable result and an unclassified thrown error.

**Finding:**

- 🔍 [Typed recovery failure updates the reason dialog](../../../../../src/webviews/documentdb/useBoundViewRecovery.ts#L112).
- ⚠️ [An unclassified exception instead sends a non-modal host error](../../../../../src/webviews/documentdb/useBoundViewRecovery.ts#L125)
  while retaining the previous dialog. This creates two different feedback locations for
  the same Retry interaction; whether the notification is missed requires runtime observation.
- [Close confirmation failure already stays in-context as an alert](../../../../../src/webviews/components/DisconnectedOverlay.tsx#L67).

💡 **Suggestion:** Walk this in all three retained views before deciding whether Retry
failure should update the dialog or remain a notification. Preserve the translated reason
and the ability to copy/close; never replay the failed operation.

**Operator request (Iteration 1):** provide options with pros/cons. Recommendation:
keep Retry failure **inside the existing in-view dialog**, without stacking a host modal.
[O2](#o2-where-should-a-failed-in-view-retry-be-explained-f4) gives the alternatives.
This remains a suggestion; F3's tree-modal decision does not decide F4 automatically.

### F5. Stale recovery actions can be safely rejected without explaining why ⚠️

**Priority:** P2 · **Status:** 🟠 Open

**Observation:** Not yet observed live. Leave a recovery row or Sign in again notification
available, change the connection's state elsewhere, then invoke the old action.

**Finding:**

- ⚠️ [Reconnect ignores an invalid target/state](../../../../../src/commands/disconnect/disconnect.ts#L32);
  [Retry ignores incompatible latches](../../../../../src/commands/retryAuthentication/retryAuthentication.ts#L85);
  [tree sign-in does the same](../../../../../src/commands/signInAgain/signInAgain.ts#L88).
- [Shell](../../../../../src/documentdb/shell/DocumentDBShellPty.ts#L949) and
  [Playground](../../../../../src/commands/playground/executePlaygroundCode.ts#L389)
  discard a stale sign-in notification choice when its epoch/owner no longer matches.
- 🔍 These guards correctly prevent recovery of the wrong connection. The code-level gap
  is acknowledgement, not the safety check. Whether a stale affordance remains visible
  long enough to confuse a person is still unverified.

💡 **Suggestion:** Distinguish user cancellation and obsolete background work, which
should stay quiet, from an explicit click on a still-visible stale action. Consider a
refresh or brief bounded next-step notice only for the latter.

**Operator request (Iteration 1):** provide options with pros/cons. Recommendation:
re-check and refresh on explicit stale clicks; show an actionable **modal for a failed
tree-originated action**, but keep cancellation/background disposal quiet and do not
report an already-completed action as an error. See
[O3](#o3-how-should-an-explicit-stale-action-end-f5). Decision remains open.

### F6. Playground sign-in has no equivalent of Shell's “run again” completion cue ⚠️

**Priority:** P2 · **Status:** 🚫 Closed

**Observation / comment (operator, 2026-11-27):** F6 is acceptable. The operator also did
not notice Shell's “Sign-in restored” line during testing, possibly because a `find()`
produced enough output to consume the visible scrollback. That explanation is a
possibility, not a verified cause.

**Finding:**

- [Playground writes the failed result before offering recovery](../../../../../src/commands/playground/executePlaygroundCode.ts#L276).
- ⚠️ [Successful sign-in only stops the evaluator](../../../../../src/commands/playground/executePlaygroundCode.ts#L397);
  this path does not replace the failed result or announce that the next run is available.
- [Shell explicitly prints “Sign-in restored. Run your command again.”](../../../../../src/documentdb/shell/DocumentDBShellPty.ts#L972).
  The authentication provider may show its own UI, but the Playground recovery handler
  supplies no equivalent completion/rerun cue.

> **Decision (Iteration 1):** leave the Playground completion behavior as-is.
> **Reason:** the operator accepts the lack of a dedicated completion/rerun cue.

**Closed reason:** accepted as-is; no implementation change and no commit claimed.
Shell's line is emitted only after the explicit Shell Sign in again route succeeds
([source](../../../../../src/documentdb/shell/DocumentDBShellPty.ts#L962)); ordinary
tree Reconnect/worker restart is not evidence that the line must have appeared.
See [Q1](#q1-can-the-shell-scrollback-buffer-be-configured) for the buffer question.

### F8. Disconnected is written beside the active Shell prompt

**Priority:** P2 · **Status:** 🟠 Open

**Observation (operator, 2026-11-27):**

```text
a11y-db>
a11y-db> Disconnected
a11y-db>
```

The system word looks like something the person entered at the prompt, rather than a
separate connection-state message.

**Finding:** [disconnect writes Disconnected without first moving off the current line](../../../../../src/documentdb/shell/DocumentDBShellPty.ts#L274);
[writeLine appends only a trailing CRLF](../../../../../src/documentdb/shell/DocumentDBShellPty.ts#L1120),
and [showPrompt leaves the cursor after the prompt](../../../../../src/documentdb/shell/DocumentDBShellPty.ts#L1081).
This directly supports the reported rendering.

> **Decision (Iteration 1):** render Disconnected on a separate system-output line
> before a fresh prompt. **Reason:** it must not look like user-entered input.

💡 **Suggestion:** verify idle, partially typed and evaluating states when implementing;
preserve input intentionally rather than blindly adding a newline in every output path.

### F9. Shorten the retained-tab choice

**Priority:** P2 · **Status:** 🟠 Open

**Observation / comment:** the host-modal option “Keep open (disabled)” (C0/C5) is too complex;
the operator knows the state is disabled but finds the label unclear.

**Finding:** [the teardown modal currently uses Keep open (disabled)](../../../../../src/documentdb/connectionTeardown.ts#L78).
The choice controls retained webviews; it does not close the Shell terminal or Playground
file. The later overlay can explain unavailable database operations.

> **Decision (Iteration 1):** change the visible choice to **“Keep open”**, dropping
> “(disabled)”. **Reason:** the suffix is unclear and unnecessarily complex.

Retain disabled-operation behavior; this is a label change, not permission to execute.

### F10. Explain what the decoded-password save will store

**Priority:** P2 · **Status:** 🟠 Open

**Observation / comment:** after decoding succeeds, enhance
“Connected to "Orders" using the decoded password. Would you like to update your saved credentials?”
so it states that the saved credentials will receive the correctly formatted password.

**Finding:** [the current successful-retry prompt](../../../../../src/tree/connections-view/DocumentDBClusterItem.ts#L350)
offers “Update saved password” and saves the decoded password only on that explicit action.
It does not reveal the password in the prompt.

**Requested change (Iteration 1):** explicitly describe saving the correctly formatted
password into the connection's saved credentials. The operator specified the information
to add; no separate rationale or final exact sentence was supplied.

💡 **Proposed copy:**
**“Connected to "Orders" using the decoded password. Would you like to update your saved credentials with the correctly formatted password?”**
Keep the existing “Update saved password” action and do not include the secret value.

### F11. X should describe access to retained contents

**Priority:** P2 · **Status:** 🟠 Open

**Observation / comment:** C6's X accessible name should describe accessing contents,
not only copying them.

**Finding:** [the overlay's current accessible name](../../../../../src/webviews/components/DisconnectedOverlay.tsx#L105)
is “Dismiss dialog to copy view contents”; dismissal exposes the retained content while
database-operation guards remain in place.

> **Decision (Iteration 1):** use **“Dismiss dialog to access view contents”**.
> **Reason:** dismissing enables access/inspection, not just the narrower act of copying.

No change to recovery or close semantics is implied.

### F12. Make connection and worker debugging output use one readable format

**Priority:** P2 · **Status:** 🟠 Open

**Observation / comment:** Show Connection Stats and Show Worker Stats use different
formats. The operator requests unification and authorizes selecting the better format,
emphasizing that humans also read this debugging output.

**Finding:** [connection stats compress multiple fields onto one Client line](../../../../../src/commands/showConnectionStats/showConnectionStats.ts#L40);
[worker stats use ruled headings and one field per line](../../../../../src/commands/showWorkerStats/showWorkerStats.ts#L18).
These commands report different things: host cached clients versus worker/session state.

> **Decision (Iteration 1):** unify presentation for human-readable debugging.
> **Reason:** the operator explicitly prioritizes readability for human investigation.

**Selected format recommendation:** use the worker-style **multiline labeled record**
structure for both commands, with consistent indentation, headings and units; omit
decorative ruler lines. Do not flatten it into the host command's dense key/value line.
Preserve the separate facts and field availability. A cached client is not proof of a
live socket, and worker count is not necessarily connection count.
See [O4](#o4-shared-debug-stat-format-f12) for a concrete shape and trade-offs.

## P3 — Nice-to-have / cosmetic / acknowledged

### Q1. Can the Shell scrollback buffer be configured?

🔍 **Answered**

**Observation:** the operator printed 50 documents and could not scroll back through
all output. Document count is not the same as terminal line count: multiline/wrapped
documents can consume many more lines.

**Answer:** yes. The DocumentDB Shell uses a VS Code terminal; the live scrollback is
controlled by **`terminal.integrated.scrollback`**, whose documented default is **1000
lines**. For example, in **user** settings:

```json
{
    "terminal.integrated.scrollback": 10000
}
```

This is a suggestion, not a setting changed by this review. Increase it before reproducing
the long-output case; output already discarded from scrollback is not recovered.
`terminal.integrated.persistentSessionScrollback` is a separate restored-session setting,
not the primary live-buffer control. The Shell's `clear` handling explicitly clears
scrollback, so increasing the limit does not preserve output across that action.

Sources: [VS Code terminal buffer documentation](https://code.visualstudio.com/docs/terminal/basics#_navigating-the-buffer),
[persistent sessions](https://code.visualstudio.com/docs/terminal/advanced#_persistent-sessions),
[Shell clear](../../../../../src/documentdb/shell/DocumentDBShellPty.ts#L1002).
No new extension-specific scrollback setting is proposed.

## Implemented

No fixes implemented in this UX review. Existing feature behavior is described above,
not relabeled as a fix from this pass.

---

## Iteration log

### Preparation — before Iteration 1

F1–F6 began as source-derived questions, not six live reproductions.

### Iteration 1 — operator feedback recorded, implementation pending

The [priority index](#priority-index) records the disposition at the end of the pass;
the F-items give the evidence and reasons where supplied. F1, F4 and F5 still needed design choices,
F7 needed a build-specific reproduction, and F6 was accepted as-is. Q1 was answered;
the Dashboard diagnostics request went to #1141. No product changes were requested
for execution in this pass.

---

## Open ideas — options, pros & cons

### O1. Tree modal policy and in-view feedback are separate (F3/F4)

Accepted design already places typed unavailable webview reasons in a modal and keeps
worker failures in bounded output/notifications. The open question is the _sibling
failure branches_, not whether every error in the extension should block the user.

| Option                                                                               | Pros                                                                           | Cons                                                                                                   |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| **A. Keep current feedback boundaries**                                              | Minimal change; preserves established command notifications                    | Sibling tree expansions and Retry outcomes remain asymmetric; guidance needs to describe this honestly |
| **B. Align tree-expansion errors; keep Retry failures inside their existing dialog** | One feedback location per journey; clearer relation between cause and recovery | Changes a shared tree boundary and needs explicit scope, accessibility and regression checks           |
| **C. Make every lifecycle failure a host modal**                                     | Prominent feedback everywhere                                                  | Can stack host/webview modals; disrupts workers and conflicts with deliberate surface-specific design  |

> **Decision (Iteration 1):** B's tree-alignment direction is accepted, with the
> operator's clarification **“I meant modals for tree actions.”**
> **Reason:** modal feedback for tree-originated failures is the UX guideline (F3).

Tree-originated expansion and command failures should therefore be aligned to modal
feedback. This is not option C: do not impose host modals on all worker/webview errors.
The original B bundled tree alignment with in-dialog Retry feedback; F4 remains open
because the operator separately requests its pros/cons. O2 records that recommendation
without treating the tree decision as approval of a particular in-dialog implementation.

### O2. Where should a failed in-view Retry be explained? (F4)

| Option                                                               | Pros                                                                                        | Cons                                                                                                                                                   |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **A. Keep the current host notification**                            | Minimal implementation; existing error renderer and translated cause                        | May be missed while an old reason dialog remains; two feedback locations                                                                               |
| **B. Show the Retry failure inside the existing unavailable dialog** | Recommended; keeps cause and actions together; no second modal; can announce the error once | Needs a clear distinction between the persistent unavailable reason and the failed attempt; detailed causes should not overwhelm the short explanation |
| **C. Open an additional host modal**                                 | Prominent, hard to miss                                                                     | Stacks host and webview modals; extra dismissal; does not follow from the tree-only modal policy                                                       |

💡 **Suggested:** B. Keep the existing reason and add a concise failure explanation,
for example **“Could not reconnect. Check the network or server, then try Retry again.”**
only when that cause is supported; otherwise use a bounded **“Unable to recover the connection.”**
Keep translated technical detail available without replacing the user's next step with
a raw stack. Retry/Close/X become usable again after failure; no operation replay.
Use an alert/live announcement so a keyboard/screen-reader user notices the failed attempt.
Exact wording and detail disclosure remain proposals, not approved behavior.

**Decision state:** awaiting the operator's choice. Modal **inside** the webview is
already the current unavailable presentation; the recommendation is to keep subsequent
failure feedback there, not open a new host modal.

### O3. How should an explicit stale action end? (F5)

| Option                                                                                            | Pros                                                                                                                | Cons                                                                                                |
| ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| **A. Preserve every silent early return**                                                         | Least intrusive; no accidental startup or identity changes                                                          | Person can click an apparent action and see nothing happen                                          |
| **B. Show a modal for every stale event**                                                         | Uniformly visible                                                                                                   | Noisy for background replies, cancellation and already-completed actions; can show obsolete errors  |
| **C. Classify the outcome of an explicit click, refresh, then explain only a failed user action** | Recommended; keeps safety guards; consistent with tree-modal guideline; silence remains appropriate for non-actions | Requires precise classification of missing/changed/already-completed state and foreground ownership |

💡 **Suggested:** C, with these separate endings:

- **Explicit tree click, removed/changed target:** refresh relevant tree state, then a
  bounded modal with a next step; proposed examples:
  **“This connection was removed. Choose another connection.”** or
  **“This connection changed. Refresh the tree and try again.”**
  Use the actual reason, not an inferred generic network failure.
- **Already healthy/completed:** refresh/reveal the current state; do not call a successful
  or no-longer-needed recovery an error. Any completion acknowledgement is optional.
- **Worker Sign in again notification became stale:** explain only if the terminal/file
  still exists and that person actually chose the action; use that worker's existing
  bounded surface, not the tree's host-modal rule by accident.
- **User cancelled, view disposed, obsolete background reply:** remain silent.

Do not auto-connect another identity or restart a disposed worker to make a stale click
look successful. **Decision state:** awaiting operator choice.

### O4. Shared debug-stat format (F12)

| Format                       | Pros                                                                                           | Cons                                                                                   |
| ---------------------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| **Multiline labeled blocks** | Recommended; scan and compare fields; explicit units; works in Output without column alignment | More vertical space                                                                    |
| Dense key/value lines        | Compact; easy to grep a whole record                                                           | Existing host format is harder for humans to scan                                      |
| Aligned tables               | Compact comparison for a small set of common columns                                           | Long IDs wrap; host/worker fields differ; missing cells can look like real zero values |

**Recommended shape**, illustrative rather than current output:

```text
[Connection Stats]
  Entries: 1
  Connection 1:
    Source: Extension host
    Client state: cached
    Generation: 4
    Age (ms): 32000
    Auth method: NativeAuth
    Startup ID: {startup ID}

[Worker Stats]
  Shell sessions: 1
  Shell 1:
    Terminal: {terminal title}
    Worker state: ready
    Initialized: true
    Evaluating: false
    Database: test
    Auth method: NativeAuth
```

Use the same record/field conventions for Playground workers, include the existing
counts, held/pending states, Entra expiry, session IDs and init-duration facts where
available, and choose one explicit missing-value representation. Preserve truthful
labels: client state `cached` is not equivalent to a successful ping; a pending startup
is not a live client. Keep existing redaction boundaries and do not add credential values.
This is the selected recommendation under the operator's request to choose a readable
format; no debug command has yet been changed.

### O5. Dashboard link to Connection Diagnostics

**Status:** 🔗 Tracked in [#1141](https://github.com/microsoft/vscode-documentdb/issues/1141).

The operator requested future work to make Connection Diagnostics reachable from the
Dashboard for its own connection. It is distinct from View Raw Diagnostics, which
exports different information. The issue asks for discoverable navigation and reuse
of the existing diagnostics flow, without silently selecting another connection.
It is not an active implementation item in #1136.

---

## Appendix A — current flow (reference)

### Retained-view state and action availability

At the reviewed revision, the [reason map](../../../../../src/webviews/_integration/describeUnavailableConnection.ts#L11)
offered Retry for sign-in required, credential rejection/missing/updating, user Disconnect
and unreachable. Changed identity/settings and removal were close-only. Dismissing the
dialog cleared only render state, not the
[blocking ref](../../../../../src/webviews/documentdb/useBoundViewRecovery.ts#L67).
[Host recovery](../../../../../src/webviews/documentdb/boundViewOperations.ts#L19)
resolved the original binding without rerunning the interrupted operation.

**Intentional asymmetries to confirm, not automatically flag:**

- Saved edits retired webviews even for password-only changes; workers had different
  restart rules (decision 0018).
- Reconnect can auto-retry an existing same-identity Dashboard when auto-open brings it
  forward; other retained views still require Retry. See
  [Dashboard reveal](../../../../../src/webviews/documentdb/clusterDashboard/clusterDashboardController.ts#L410).
- Tab choice covers registered webviews, not closing Shell terminals or Playground files.
  Their database workers stop; scrollback/text remains.
- Tree explicit sign-in and worker sign-in differ in permitted account-change handling.
  [Workers require the exact original identity](../../../../../src/commands/signInAgain/signInAgain.ts#L51);
  old views must not silently inherit another account.
- Silence for token renewal, user cancellation, background counts and stale replies is
  deliberate. Do not “fix” it by prompting from a callback.

## Appendix B — hands-on run order and setup

Use a dedicated development window and scratch database/connections owned by the
operator. Do not change shared accounts, cloud settings, services or real datasets just
to trigger a failure. This preparation did not launch servers or manipulate live data.

Have a Native-auth or credential-free local test connection and an Azure DocumentDB
Entra test connection available. Open Collection View, a dirty Document View, Dashboard,
Shell and a Playground against the same scratch connection. Keep token-expiry/account
checks separate from network failure checks; use the stats commands for observation,
not as proof that renewal worked.

| Phase                                | Exercise                                                                                                                                                       | Confirm before moving on                                                                                                                                        |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. First-run and entry parity        | Expand; directly open Dashboard/Shell before expanding; empty DB/collection; cancel auth; fail initial auth; click each recovery row                           | Entries are actionable; no passive error rows; correct repair order; F1 and F3                                                                                  |
| 2. Normal and silent recovery        | Read/query in tree, views, Shell and Playground after idle/token expiry; observe Dashboard/background work                                                     | No surprise sign-in; same identity; actual operations still succeed; no interrupted write replay                                                                |
| 3. Explicit authentication repair    | Tree Retry sign-in; worker Sign in again; cancel; wrong identity; Azure key Retry; stale notification                                                          | Failure explanation and next step; F5/F6; identity remains pinned where required                                                                                |
| 4. Disconnect and retained work      | `ask`, `closeAll`, `keepOpenDisabled`; dirty discard/cancel; X-copy and repeated blocked actions; reconnect and Retry                                          | Modal choices match settings; no data loss on cancel; F2/F4; workers restart only on a new run; Dashboard exception is legible                                  |
| 5. Saved edits                       | Cancel, unchanged save, password-only change, destination/account change; Shell keep/disconnect choice                                                         | Old webviews never resume after a changed save; unchanged save does not permanently lock them; copied drafts preserved; workers obey the documented distinction |
| 6. Transfers and destructive actions | Start scratch import/export/copy; attempt disconnect/remove/folder delete; later remove with retained views; cancel pending Dashboard delete across disconnect | Conflicting transfer continues; shared confirmation respected; no old delete replay; removal is distinct from Disconnect                                        |
| 7. Discovery and accessibility       | No accounts; filters hide results; partial listing; tenant lookup retry/manual ID; keyboard-only modal use in light/dark/high contrast                         | Account/filter exits work; Show Output is reachable; modal title/detail announced; focus and X-copy route usable                                                |

During Phase 4, also check whether long Retry waits have a perceivable busy signal:
[the overlay disables actions while recovering](../../../../../src/webviews/components/DisconnectedOverlay.tsx#L115),
but its labels do not change to a progress message. Record actual wait durations before
assigning a progress defect. Escape dismissal is currently ignored by
[the controlled dialog handler](../../../../../src/webviews/components/DisconnectedOverlay.tsx#L82);
confirm the keyboard journey rather than assuming the X requires a mouse.

Optional fixture-only previews already exist in
[browser scenarios](../../../../../build/verification/browser/scenarios.ts#L2435):
Document View `disconnected-dirty` / `stale-save-after-reconnect`, Dashboard `disconnected`, and
Collection View `disconnected-signInRequired` / `stale-page-after-disconnect`. They help
inspect retained-content presentation but do not verify real sign-in, tree menus, workers
or packaged extension behavior. Follow the
[L2-dev runner recipe](../../../../../build/verification/README.md#l2-dev-source-scenarios);
do not treat fixture success as the hands-on review.

## Appendix C — message walkthrough: what the user sees, and when

This was a **source-based script**, not a list of tests that passed. `Orders`,
`inventory` and `reviews` instantiate templates; `{error}`, `{host}`, account labels,
provider UI and timings vary. F-items above hold the actual observations and decisions.
For the full wording and renderer inventory from this review, see the [original message walkthrough](https://github.com/microsoft/vscode-documentdb/blob/01590e0617e3dcf70cb237acab3fd880ca908162/docs/ai-and-plans/features/connection-lifecycle/iterations/01-pr1136-ux-review.md#appendix-c--message-walkthrough-what-the-user-sees-and-when).

### C0. Know which surface you are reviewing

A host modal interrupted the window; a notification did not. Tree error children were
**actions**, not paragraphs repeating the modal. An overlay blocked one mounted webview;
a MessageBar stayed inline. Pickers and progress belonged to the action in flight.
Shell scrollback, Playground results and Output could outlast a notification. Badges,
CodeLens and tooltips conveyed state; accessible names and live announcements were not
toasts. Silent renewal, cancellation and obsolete replies could have no message at all.

### C1. “I expand Orders and connect for the first time”

Expand a fast, a slow and an empty scratch connection. Only the slow path might show
cancellable `Connecting to "Orders"…` (about 2 s); cancellation had no error dialog.
Success meant databases or “Create Database…” (within an empty database, “Create
Collection…”), not a toast. The optional Dashboard badge reflected periodic pings,
not the last command. Loading, reuse and failure details went to Output.

**Check:** did completion and automatic Dashboard opening make sense? After cancel,
could the person explain any remaining rows? See I1–I3.

### C2. “The server rejects my connection; now what do I read?”

Fail a scratch connection with an incorrect password. The first fallback modal said
**Failed to connect to "Orders"**, then “Revisit connection details and try again.” and
`Error: {driver message}`. Cached failures put the raw error in detail without that
preface; enumeration had its own “Failed to load databases” heading. A provider could
replace the heading (e.g. start a stopped DocumentDB Local instance versus recreate a
missing container); this was advice, not automatic repair.

**After dismissing the modal, review the action rows.** Examples:

| Failed state                                                      | Example children, in order                                                                       | Important absence                                                              |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| Stored Native credentials rejected                                | “Update connection string…”, “Update credentials…”, “Diagnose connection…”, “Open shell”         | No ordinary Retry while the stored-credential rejection latch requires editing |
| Recoverable verified Entra sign-in failure on a stored connection | Provider repair rows when applicable, then “Retry sign-in”, “Diagnose connection…”, “Open shell” | No ordinary Retry beside Retry sign-in                                         |
| Ordinary retryable failure                                        | Provider repair rows when applicable, then “Diagnose connection…”, “Open shell”, “Retry”         | No passive row containing the full driver error                                |
| Explicit user Disconnect                                          | “Reconnect”                                                                                      | Not the failed-authentication repair block                                     |

The detail distinguished sign-in required, verified Entra rejection (Retry sign-in),
Azure replacement key (Retry reads from Azure), stored credentials (Update credentials)
and reloadable credentials (Retry). F1 records what happened with invalid credentials
versus the source-only “Not signed in” branch after cache eviction.

**Encoded password:** “Try with decoded password” retried only by consent; success
then offered a _separate_ “Update saved password” action. F10 quotes the old and
proposed save prompts. After dismissing the modal, could the person choose the right
row unaided? Compare a database/Indexes failure's `{explanation} ({cause})` notification (F3).

### C3. “My Microsoft sign-in expires while I am working”

Successful silent renewal continued the operation. Only interactive recovery produced
the extension messages below; VS Code's provider owned browser/consent wording.

| Where the failure is encountered               | Exact extension wording                                                                                                                             | Where / next action                                                                                      |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Tree, typed expired sign-in explanation        | “Your Microsoft sign-in for this connection expired. Sign in again to continue.”                                                                    | Explanation heading in failure modal; tree offers “Retry sign-in” when the verified identity can recover |
| Tree, unexpected identity returned             | “A different Microsoft account was returned for this connection. Sign in with the account you originally used for this connection, then try again.” | Explanation heading in failure modal                                                                     |
| Existing webview                               | “Sign-in required” / “Sign in from the connection tree, then click Retry.”                                                                          | In-view dialog, not a Sign in again button; repair is in the tree                                        |
| Shell, explicit worker recovery available      | “Microsoft sign-in expired for this shell. Sign in again to continue.”                                                                              | Terminal error **and** warning notification with “Sign in again”                                         |
| Playground, explicit worker recovery available | “Microsoft sign-in expired for this playground. Sign in again to continue.”                                                                         | Failed result document **and** warning notification with “Sign in again”                                 |

Sources: [typed Entra explanation](../../../../../src/documentdb/auth/entraErrors/EntraSignInRequiredErrorExplainer.ts#L24),
[Shell auth feedback](../../../../../src/documentdb/shell/DocumentDBShellPty.ts#L907),
[Playground auth feedback](../../../../../src/commands/playground/executePlaygroundCode.ts#L313),
[provider invocation](../../../../../src/documentdb/auth/entraSession.ts#L30).

On success the tree refreshed without a toast; tabs still checked bindings. For Shell's
explicit rerun cue versus Playground's unchanged failed result, see F6. Cancellation
never replayed the operation; an old warning choice could end silently (F5). Failed
interactive sign-in used the tree's “Could not sign in again.” modal (or translated
heading), or a worker warning to open a new Shell / re-pick the Playground connection.

**Other worker-authentication branches:**

| Reason                                   | Shell terminal message                                                                                                       | Playground result message                                                                                                           |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Expired, no safe in-place sign-in action | “Microsoft sign-in expired for this shell. Open a new shell from the tree.”                                                  | “Microsoft sign-in expired for this playground. Re-pick its connection from the tree.”                                              |
| Different account                        | “This shell is bound to a different Microsoft account. Open a new shell from the tree.”                                      | “This playground is bound to a different Microsoft account. Re-pick its connection from the tree.”                                  |
| Destination not trusted                  | “This shell is not allowed to sign in to this connection. Review the trusted server settings, then reconnect from the tree.” | “This connection is not allowed for Microsoft sign-in. Review the trusted server settings, then re-pick the playground connection.” |
| Token refresh failed for another reason  | “The sign-in token could not be refreshed. Run the next command to reconnect with the same connection.”                      | “The sign-in token could not be refreshed. Run the query again to reconnect with the same connection.”                              |

Two **tree sign-in modal exceptions** are worth a separate read:

- **“The connection was closed while you were signing in.”** when a sign-in attempt
  finishes against a superseded connection.
- Heading **“The Azure cloud or sign-in provider changed.”**, detail:
  **“Restore "microsoft-sovereign-cloud.environment" to the setting used when this connection was established, then choose Retry sign-in. If it used the Azure public cloud, reset the setting.”**

Source: [sign-in race and provider checks](../../../../../src/commands/signInAgain/signInAgain.ts#L114).

For an untrusted destination the host modal explained that Microsoft Entra ID was
limited to Azure DocumentDB or trusted servers. It included `Server: {host}` (plus a
count for multiple hosts) and offered “Learn More”. Link failure warned “We couldn't
open this link.”

**Review checkpoint:** can the person tell whether to use the tree, the warning's
Sign in again button, or the tab's Retry? Does each successful route visibly end?
Do not deliberately change shared accounts or cloud configuration for this test.

### C4. “The server or network stops answering”

Compare the same scratch-server failure across surfaces. The tree used C2's modal.
Only a _mapped_ unavailable view showed “Connection lost” / “Check the network or
server, then click Retry.” Ordinary operations kept their own errors. Ordinary Shell
startup wrote the error, possible infrastructure explanation and retry-or-close cue
(F1); a notification also explained the failure. Playground retained an error result
plus the explanation or `Query playground execution failed: {error}`. A missing
Kubernetes tunnel suggested collapsing and expanding to re-establish the port-forward,
not general network recovery. Typed worker failures followed C3/C8 instead.

**The Dashboard has additional, non-overlay ways to say something is wrong:**

| When                                                | Message / affordance                                                                                                                        | Where it remains                                                     |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Periodic health samples fail                        | Badge becomes “Disconnected” after two consecutive failed samples; one failed sample does not immediately switch it to Disconnected         | Header; screen-reader announcement “Lost connection to the cluster.” |
| Initial cluster-information read fails ordinarily   | “Failed to read cluster information: {error}” with “Retry”                                                                                  | Persistent inline MessageBar                                         |
| Storage read fails but previous database rows exist | “Failed to read storage statistics: {error}” with “Retry”                                                                                   | Persistent inline MessageBar above retained inventory                |
| Manual storage refresh throws                       | “Failed to read storage statistics.” plus the cause                                                                                         | Non-modal host error; also an accessible failure announcement        |
| Another Dashboard action throws                     | For example “Failed to open the interactive shell.”, “Failed to copy the connection string.” or “Failed to export diagnostics.”, plus cause | Non-modal host error                                                 |

Sources: [health polling](../../../../../src/webviews/documentdb/clusterDashboard/ClusterDashboard.tsx#L348),
[threshold](../../../../../src/webviews/documentdb/clusterDashboard/ClusterDashboard.tsx#L62),
[inline errors](../../../../../src/webviews/documentdb/clusterDashboard/ClusterDashboard.tsx#L879),
[manual refresh](../../../../../src/webviews/documentdb/clusterDashboard/ClusterDashboard.tsx#L248).
The shared [notification renderer](../../../../../src/webviews/_integration/appRouter.ts#L248)
appends a non-empty cause in parentheses; for example, an illustrative raw cause gives
`Failed to read storage statistics. (ECONNREFUSED)`. The cause is not always that short.

**Review checkpoint:** compare the modal, toast, persistent banner, badge and retained
result. Which is still visible after attention moves elsewhere? Can “Disconnected”
from failed pings be distinguished from an explicit user Disconnect?

### C5. “I choose Disconnect, but I need to keep my work”

With Collection, dirty Document, Dashboard, Shell and Playground open, disconnect the
cluster. Record which steps appeared, in order:

1. An active transfer blocked teardown before any tab question (C10).
2. With registered views and `openTabsOnDisconnect=ask`, “Disconnect?” offered “Close all”
   or “Keep open (disabled)” (old wording; F9). Dismissal cancelled. `closeAll`,
   `keepOpenDisabled`, or no registered views skipped the question, even with workers.
3. Closing a dirty Document still required “Discard unsaved document changes?” →
   “Discard changes”, regardless of the default. Cancellation left teardown uncommitted.
4. Keeping views showed C6's dialog; Reconnect appeared in the tree. Workers stopped;
   the terminal printed “Disconnected” and the Playground file stayed open. No success toast.
5. At this revision, tree Reconnect restarted acquisition, not the interrupted query/write.
   Other retained views needed Retry; [revealing an auto-opened same-identity Dashboard](../../../../../src/webviews/documentdb/clusterDashboard/clusterDashboardController.ts#L410)
   could retry that Dashboard.

**Review checkpoint:** does “open tabs” sound like it includes the Shell terminal or
Playground file, even though neither closes? Is the two-modal Close all → Discard
sequence understandable? Capture what the person thinks Reconnect will resume.

### C6. “There is a dialog over my old results or unsaved document”

These mapped reasons applied inside Collection, Document and Dashboard views, not to
every low-level error. “Close view” alone meant the binding could not recover.

| Trigger / reason                | Title                           | Detail                                                                                         | Footer buttons    |
| ------------------------------- | ------------------------------- | ---------------------------------------------------------------------------------------------- | ----------------- |
| Sign-in must be repaired        | “Sign-in required”              | “Sign in from the connection tree, then click Retry.”                                          | Retry; Close view |
| Database rejected credentials   | “Authentication failed”         | “Repair the connection in the tree, then click Retry.”                                         | Retry; Close view |
| Credentials are unavailable     | “Disconnected”                  | “Connect from the connection tree, then click Retry.”                                          | Retry; Close view |
| Person explicitly disconnected  | “Disconnected”                  | “Reconnect from the connection tree, then click Retry.”                                        | Retry; Close view |
| Connection edit is in progress  | “Connection update in progress” | “Wait for the update to finish, then click Retry.”                                             | Retry; Close view |
| Saved settings changed          | “Connection changed”            | “This view is tied to the previous connection settings. Close it and reopen it from the tree.” | Close view        |
| Bound identity changed          | “Connection changed”            | “This view is tied to the previous connection settings. Close it and reopen it from the tree.” | Close view        |
| Saved connection was removed    | “Connection removed”            | “This connection is no longer in the tree. Close this view.”                                   | Close view        |
| Bound connection is unreachable | “Connection lost”               | “Check the network or server, then click Retry.”                                               | Retry; Close view |

Source: [all mapped titles/details](../../../../../src/webviews/_integration/describeUnavailableConnection.ts#L11).

The three actions had different consequences:

- **X** exposed retained contents without reconnecting. Another server action brought
  the reason back. F11 records the old accessible name and its approved replacement.
- **Retry** left controls disabled but focusable while pending, with no changed label or
  spinner. Success announced “Reconnected” without replay. Typed failure updated the
  reason; unexpected exceptions left it in place and notified the host (F4).
- **Close view** [asked “Close this view?”](../../../../../src/webviews/_integration/appRouter.ts#L266) even when clean, suggesting dismissal instead
  if the person needed to copy. Dirty views warned both inline and in the confirmation:
  “Closing this view discards unsaved changes.” A failed confirmation request showed
  “Unable to confirm closing the view. Try again.” inside the overlay.

**Review checkpoint:** can the person copy without accidentally closing or reconnecting?
Can they hear the title/detail, reach X by keyboard, and distinguish “Retry the binding”
from “rerun the query”? Try Escape: the controlled overlay only accepts the explicit
trigger-click dismissal, not every close request.

### C7. “I save changed credentials or a new connection string”

Try cancel, unchanged values, password-only change and changed destination/identity
with dirty views and a Shell open. After “Select an authentication method”, error-node
credential repair asked whether to reconnect now or save without reconnecting (F7).
`showOperationSummaries` controlled the successful credential/string update message,
not all warnings. Cancel/unchanged settings did not permanently retire views; compare
“Connection update in progress” with “Connection changed” after an actual save.

Even a password-only change retired old views without a tab-choice question. A separate
Shell modal said “Open shells are still using the previous connection settings.”
Disconnect stopped the workers and printed the status; dismissal kept the old settings.

**Failure and special-case copy to read on this journey:**

| Condition                                                    | Exact message                                                                                                           | Surface                                                                |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Cannot read original saved connection                        | “The connection could not be read from storage.”                                                                        | Error notification                                                     |
| Credential save fails                                        | “Failed to save credentials.”                                                                                           | Error notification; technical detail goes to Output                    |
| Connection-string save fails                                 | “Failed to update the connection.”                                                                                      | Error notification; technical detail goes to Output                    |
| Cannot verify what persisted                                 | “Could not verify the saved connection settings.”                                                                       | Output warning only                                                    |
| Persisted settings differ but save is incomplete/unverified  | “The connection update may be incomplete. Check the saved settings before reconnecting.”                                | Warning notification; old views may still be disabled for safety       |
| New destination no longer supports the selected Entra method | “Connection updated. Microsoft Entra ID isn't available for the new server, so choose another method when you connect.” | Information notification instead of the ordinary string-update summary |
| Concurrent edit/removal already owns the connection          | “A connection is already being updated or removed. Try again when it finishes.”                                         | Thrown error, reported by caller/command handling                      |

**Review checkpoint:** can “updated successfully” be mistaken for “old tabs are usable”?
Does the later Shell modal explain why Shell and webviews differ? Save success, reconnect
success and permission/identity continuity are three separate facts.

### C8. “I keep my Shell open and try the next command”

A new Shell showed “Connecting and authenticating...”, then host, authentication method,
optional identity, database and help cue (F1). Labels distinguished SCRAM, Entra Account,
Entra Managed Identity and No Authentication. A worker restart could show “Reconnecting...”.

| State when the command is attempted | Shell terminal wording                                                            |
| ----------------------------------- | --------------------------------------------------------------------------------- |
| Explicitly disconnected             | “Disconnected. Reconnect from the tree, then open a new shell.”                   |
| Different identity/settings binding | “This shell is bound to the previous connection. Open a new shell from the tree.” |
| Other typed unavailable state       | “This connection is unavailable. Reconnect from the tree, then open a new shell.” |

Source: [lifecycle worker failure](../../../../../src/documentdb/shell/DocumentDBShellPty.ts#L889).
These are output lines, not full-view overlays or necessarily host toasts. C3 lists
the separate authentication variants.

After reconnecting with unchanged settings, try the **same** terminal: a new worker can
start without opening a new Shell. The more restrictive wording above is F2, not the
intended rule. Scrollback and the selected database remain; worker-local variables and
cursors are not preserved. An unexpected worker exit can instead print
**“Shell session ended unexpectedly.”**

**Review checkpoint:** does the person trust the text or discover the less restrictive
working path? Are initial-connect error, explicit Disconnect, renewal failure and
worker restart distinguishable in scrollback?

### C9. “I run the Playground before and after a connection problem”

1. Unbound: “Connect” or Run All started the database picker; cancel ran nothing.
   Bound: `Orders / inventory` named the binding, not a live health probe. Clicking it
   offered “Connect to a different database…”; cancelling the picker preserved the binding.
2. Run: cancellable “Query Playground” progress went through “Initializing…”,
   “Authenticating…”, “Running query…”. CodeLens switched to “Running…”; a second run
   on the same cluster said to wait for the busy worker.
3. Failure **during** execution produced a read-only “Error executing query” result with
   the binding, timestamp, query preview, duration and bounded reason. Expired sign-in
   could also offer a “Sign in again” warning (C3). A changed binding directed the person
   to re-pick; F2 quotes the confusing same-connection warning.
4. Failure **before** execution due to a latch only warned; the previous result could
   still be on screen. Sign-in did not replace it or rerun code (F6).

Sources: [phase text](../../../../../src/documentdb/playground/PlaygroundEvaluator.ts#L265),
[result formatting](../../../../../src/documentdb/playground/resultFormatter.ts#L87).

**Review checkpoint:** read the connection CodeLens, old result and current warning
together. Do they tell a consistent story about binding versus live connectivity?
Can a person tell whether the latest click executed any code?

### C10. “I disconnect or remove while work is running, then remove for real”

Try Disconnect, update and remove during a scratch transfer. The host modal named the
blocked operation (“Cannot disconnect this connection”, for example), listed task names
and types against the **cluster ID**, and asked the person to stop them. It did not
stop the tasks. After the transfer finishes:

1. Delete one or several connections: “Are you sure?” named the target/count and warned
   “This cannot be undone.” Default word input required `delete` (validation repeated
   the instruction). Challenge mode offered three numbers; button mode offered Yes.
2. The separate “Remove the connection?” tab choice and dirty-discard confirmation
   followed as applicable (C5). Retained views became “Connection removed”, without Retry.
3. Success and partial-success counts respected `showOperationSummaries`; partial failure
   also logged each failed connection and cause. All-failed notified regardless of that
   setting and directed the person to Output.

**Folder variant:** the confirmation message can be
`Delete folder "reviews"?`, then `This will also delete 2 connections.`, then
**“This cannot be undone.”** It uses the same confirmation styles and descendant
teardown/tab choice. On success the summary is
**“The selected folder has been removed.”**
Sources: [folder confirmation](../../../../../src/commands/connections-view/deleteFolder/ConfirmDeleteStep.ts#L18),
[folder summary at review](https://github.com/microsoft/vscode-documentdb/blob/402b8e05251a5e2e688ac5d4a8eba8e8ce520139/src/commands/connections-view/deleteFolder/deleteFolder.ts#L60).

**Review checkpoint:** count the prompts a person actually encounters. Is each asking a
different understandable question? Are partial failures visible with summaries disabled?
Do not interpret “delete connection” as deleting the database service itself.

### C11. “Azure Discovery is empty or only some subscriptions appear”

Compare an empty listing, partial results and failed tenant lookup without changing shared accounts:

- **Empty listing:** “No Azure Subscriptions Found” explained sign-in and possibly hidden
  results. Manage Accounts / Adjust Filters offered exits; dismissal left Retry. The
  filter wizard omitted its own filter action and paragraph to avoid a loop.
- **Partial listing:** successful subscriptions stayed visible. One warning per listing
  offered Show Output; sanitized detail distinguished a skipped account's tenants from
  a skipped tenant's subscriptions, naming neither.
- **Manage Accounts:** the loading picker offered sign-in or Exit when empty; otherwise
  tenant/signed-in counts and a different-account option. Tenant rows distinguished
  “Signed in” from “Select to sign in”; an empty list offered Back or Exit. Explicit
  tenant sign-in could notify “Successfully signed in to {tenantName}”.
- **New/edit Entra tenant pickers:** both kept manual GUID entry and account management;
  the new flow said “Manage Azure Accounts…” and edit said “Sign in to other Azure
  accounts to access more tenants”. Retry distinguished timeout (5 s, then 30 s on
  explicit retry), load failure with Output detail, and no tenants returned. Manual
  input rejected empty or non-GUID text; hyphenated and compact GUIDs were valid.

**Azure RU key recovery** was separate from database sign-in: the [replacement-key read](../../../../../src/commands/retryAuthentication/retryAuthentication.ts#L107)
could show “Azure sign-in needed” / “Sign in to Azure and try Retry again.” or
“Could not read the database key from Azure.” / “Check access to the Azure resource and try again.”

**Review checkpoint:** can the person tell missing resources from hidden filters,
failed discovery and expired database authentication? Does Show Output provide enough
detail to act without disclosing account identities in the warning itself?

### C12. “I choose Diagnose, copy a report, or rely on assistive feedback”

- **Diagnose:** Connection Diagnostics showed checking, cancelled or incomplete status,
  Cancel/Re-run and, on completion, Show report / Share report. Opening an already-open
  completed panel offered Re-run or dismissal inline, not an error modal.
- **Share:** the panel said to review the report and whether placeholders would hide
  identifiers. With identifiers included, a host warning named host names, addresses
  and username; cancel and select Hide identifiers, or explicitly Copy report / Save
  report. Copy failure was inline; “Report copied” was a live announcement.

Successful retained-view Retry announced **“Reconnected”**. Dashboard transitions announce
**“Connected to the cluster.”** / **“Lost connection to the cluster.”**; manual storage
refresh can announce **“Refreshing storage statistics…”**, then, for example,
**“Storage statistics refreshed. 2 databases.”** These are live-region messages,
not guaranteed visible banners. Check them with a real screen reader; source ARIA or
a browser accessibility tree does not establish what is actually spoken.
Sources: [recovery announcement](../../../../../src/webviews/documentdb/useBoundViewRecovery.ts#L122),
[Dashboard announcements](../../../../../src/webviews/documentdb/clusterDashboard/ClusterDashboard.tsx#L210).

**Output/debug-only examples:** Show Connection Stats opens Output and begins
`[Connection Stats] Extension-host cache entries: {count}`. It also explains
**“Each cached client can own multiple sockets. Socket counts are not tracked here. For Shell and Playground, use Show Worker Stats.”**
Generation, held state and token-expiry diagnostics are evidence for the operator;
they are not normal end-user lifecycle notifications
([stats command](../../../../../src/commands/showConnectionStats/showConnectionStats.ts#L32)).

### C13. Capture the story, not just isolated strings

For each scenario, dictate a short sequence using this review card:

| Question                                              | What to record                                                                                  |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| What did I click / what changed externally?           | Entry point, connection type, open views/workers, relevant setting                              |
| What appeared first, second, and after dismissal?     | Exact title/detail/action labels; notification vs modal vs inline vs Output                     |
| Did two surfaces disagree?                            | For example, a bound Playground CodeLens, a failed old result and a current sign-in warning     |
| Could I explain the next action without opening docs? | Which button/row I expected to use, and what it actually did                                    |
| How did I know it finished?                           | View enabled, result changed, live announcement, tree refreshed, or no visible completion       |
| What was preserved or lost?                           | Draft, result, query text, scrollback, worker variables; whether anything unexpectedly replayed |
| Is this observed or only inferred?                    | Runtime evidence versus a source-only branch; link an existing F-item where applicable          |
