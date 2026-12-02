---
feature: connection-lifecycle
kind: analysis
status: historical
prs: [1136]
created: 2026-12-02
---

# PR #1136: what to cut from connection recovery

**After operator review: simplify what happens to obsolete work; keep the useful features.** Accepted: one explanation for a stale user action (#2), one terminal “session ended” outcome for an old binding (#3), and trimming duplicate tests. Keep Azure Discovery/ARM **in this PR**, Close/Keep/Cancel for webviews, and Show Connection Stats for debugging. Do not cut ordinary Shell or Playground recovery. [Decision 0036](../decisions.md#0036-simplify-obsolete-actions-and-ended-bindings-without-cutting-useful-features) records the disposition; these changes have not been implemented by this review.

**One open question: the isolated Shell.** The operator sees value in launching it from Connection Diagnostics, but considers it substantial work for an edge case. Extraction and placement are under evaluation, **not approved for removal or implementation**. Keep the current action and its isolation tests pending that decision. [Options and recommendation below](#isolated-shell-extract-the-feature-or-move-the-button).

This is a review of [#1136](https://github.com/microsoft/vscode-documentdb/pull/1136), `feature/connection-lifecycle` at `7a1a7f5d2`, against its `main` merge base `c6b06e8ca`. [#1149](https://github.com/microsoft/vscode-documentdb/pull/1149) is already in that head. “80%” is a design criterion, not a measured usage share.

## What users need, and what depends on what

```mermaid
flowchart TD
    A[Use an open tab, Shell or Playground] --> B{Can the same account continue?}
    B -->|Yes| C[Silent token lookup or healthy replacement client]
    C --> D([Next operation works; existing work stays])
    B -->|No| E([Actionable error; failed command is not replayed])
    E --> F[Explicit same-account repair; user runs the operation again]
    E --> G[Failed tree row: Diagnose connection]
    E --> H[Failed tree row today: separate anonymous Shell]
    I[Disconnect, Remove or disconnect to edit] --> J{Active transfer or user cancels?}
    J -->|Yes| K([Stop; do not tear down or edit])
    J -->|No| L[End old lifetime; stop workers and fence pending host work]
    L --> M([Close views or retain copyable disabled views; dirty close requires consent])
    L --> N([Reconnect opens a new session; old work cannot target it])
```

| Cluster | Dependency and user promise | Disposition |
| --- | --- | --- |
| Database Entra renewal | The [OIDC callback](../../../../../src/documentdb/auth/MicrosoftEntraIDAuthHandler.ts#L233) asks VS Code silently for the pinned account on each driver lookup; it doesn't keep handing out the original token. The [driver contract](../../../../../src/documentdb/auth/driverOidcContract.test.ts#L63) shows the same driver workflow can repeat a rejected callback without invoking it again. | **Keep.** Fixing only the callback leaves users stuck after one failed refresh. No background sign-in prompt or extension-level replay of a failed write. |
| Client replacement and explicit tree repair | [Failure classification](../../../../../src/documentdb/connectionFailures.ts#L45) distinguishes a transient network failure, a closed/poisoned client, and rejected credentials. [Failure reporting](../../../../../src/documentdb/ClustersClient.ts#L1196) checks which physical client actually failed. A [bound operation](../../../../../src/documentdb/runWithClient.ts#L34) can use its replacement without moving to a different identity. | **Keep.** Not every network error calls for a new client. Do not silently redial rejected credentials. A late error on yesterday's client must not evict today's. |
| Disconnect, Remove and credential edits | One [teardown](../../../../../src/documentdb/connectionTeardown.ts#L111) coordinates tasks, views and workers. A connected edit first disconnects; a [save](../../../../../src/commands/saveConnectionEdit.ts#L53) excludes new startup and checks what persisted. [Secret and metadata writes](../../../../../src/services/storageService.ts#L356) are not atomic. | **Keep the boundary, not every branch.** Cancelling a dirty close must leave the edit unstarted. A partial save/delete must report failure and leave the surviving connection recoverable. A toast alone cannot establish either fact. |
| Collection, Document and Dashboard views | Collection has query/results state, Document has editor text, Dashboard can launch commands on a namespace. A [Dashboard → Collection handoff](../../../../../src/webviews/documentdb/clusterDashboard/clusterDashboardController.ts#L298) and a [session check after an await](../../../../../src/documentdb/ClusterSession.ts#L82) protect work already running in the host, not just buttons in the panel. | **Keep live views through ordinary failure.** Preserve drafts/results and let the user retry the operation. Don't rebuild panels on every dropped socket. Explicit Disconnect/Remove is different; see the close-only alternative below. |
| Playground and ordinary integrated Shell | Both use the [host token relay](../../../../../src/documentdb/auth/WorkerTokenRelay.ts#L53) and worker protocol, not the extension host's database client. [Playground](../../../../../src/documentdb/playground/PlaygroundEvaluator.ts#L333) must not rerun a script after startup/repair; [Shell](../../../../../src/documentdb/shell/ShellSessionManager.ts#L223) has persistent session state. | **Keep both.** Removing renewal from one brings back the original defect on that surface without removing the relay for the other. On explicit Disconnect stop the worker; keep file text or scrollback, not a live session. |
| Azure Discovery / ARM | A separate token consumer: a subscription kept across expiry, the Azure SDK challenge path, listing/cache behavior and the host bundle. [The ARM regression](../../../../../src/utils/azureClients.test.ts#L66) uses one stored subscription for two operations; no Collection tab or worker is needed. | **Keep as-is in #1136.** The operator considers this a good solution already in place. Keep the SDK/lockfile, adapter/provider callers, ARM regression and [bundle verification](./01-pr2-azureauth-review.md#azure-esm-bundle-verification) together; no split. |

### Expensive-looking features that are already gone

There is **no** Retry-to-unlock step for a recoverable webview error; a retained view does **not** revive, even after reconnecting to the same account. Updating connection settings does **not** migrate live tabs to a new identity. A failed operation is not an invitation to replay it. These were consequential simplifications in [decisions 0031–0032](../decisions.md#0031-choose-package-p-a2-b2-c-balanced-d2-and-guarded-handoffs); don't count them again as future savings. A physical client replaced after expiry and a logical session ended by the user are still two different events. A single “connected” boolean cannot represent both safely.

## Disposition of the five proposals

1. **Open: evaluate extracting the isolated diagnostic Shell as future work.** On `main` the failed row offered ordinary **Open shell**. This branch [replaces that action](../../../../../src/tree/documentdb/ClusterItemBase.ts#L419) with an isolated mode. Neither moving it nor removing it has been approved. [Decision 0022](../decisions.md#0022-offer-a-separately-unauthenticated-shell-from-failure-rows-only) still applies.
2. **Collapse stale-action feedback; preserve actionable failures.** [Retry](../../../../../src/commands/retryAuthentication/retryAuthentication.ts#L90) repeats the refresh/removed-or-changed modal decision at entry, after a failed key read, after a successful key read, and after closing a client. [Disconnect/Reconnect](../../../../../src/commands/disconnect/disconnect.ts#L41) and [sign-in](../../../../../src/commands/signInAgain/signInAgain.ts#L88) have variants. For an explicit action that can no longer run, refresh the supported tree and say once: **“This connection is no longer available for that action. Refresh the tree and try again.”** Genuine user cancellation and obsolete background work stay quiet. Genuine provider changes, missing credentials and a rejected sign-in still get their specific repair instructions. **Tradeoff:** less precise copy on a race, fewer branches and test matrices; no change to whether stale work can run. This narrows [decision 0024](../decisions.md#0024-classify-explicit-stale-recovery-clicks-and-explain-only-failed-actions).
3. **Accepted: use a generic reason for an old binding.** The [retirement registry](../../../../../src/documentdb/connectionBindingRetirement.ts#L10) appends a generation/reason range and searches that history after later sessions start. A failed storage removal can [correct the last range and re-notify retained panels](../../../../../src/documentdb/connectionTeardown.ts#L318). A retained panel can instead say **“Session ended. Copy what you need and open a new tab.”** A monotonic cutoff plus the existing abort signal is a candidate implementation, not a requirement. Keep the *current* connection's accurate latch, failed-removal ownership checks and the disconnected recovery path. Audit consumers before changing the typed reason; don't replace this small registry with another lifetime framework.
4. **Rejected: forcing webviews closed is too aggressive.** Keep the [open-tabs setting and choice](../../../../../src/documentdb/connectionTeardown.ts#L126), copyable retained contents and dirty-document consent. Closing everything would sacrifice results/drafts without eliminating guards for pending host work.
5. **Rejected: deferring Show Connection Stats.** Keep the [command](../../../../../src/commands/showConnectionStats/showConnectionStats.ts#L28) and [host snapshot](../../../../../src/documentdb/ClustersClient.ts#L427). The operator uses it for debugging; deleting a small, isolated formatter is a poor trade for losing visibility into expiry, pending startup and held connections.

### Isolated Shell: extract the feature or move the button?

| Option | What the user gains or loses | What it actually saves |
| --- | --- | --- |
| Keep the existing tree entry; add nothing now | Direct access after a failed connection. No new UI to learn or maintain. | No reduction, but also no extraction or retesting cost. Lowest-risk default while demand is unknown. |
| Extract the **whole mode** to future work | For now the failed row offers Diagnose and repair, not an anonymous terminal. Ordinary Shell, normal NoAuth connections and Playground still work. | The only option that removes the anonymous worker/startup/isolation policy from this release. Move its specific tests with it; dropping only the tree row or hiding it behind a flag is not extraction. |
| Later, **panel only** | Users try the built-in checks first and explicitly launch a separate terminal if those checks cannot answer their question. One extra click from the failed row. | Better placement, **not** a cheaper Shell. One panel-to-host launch path replaces one tree entry; endpoint isolation and worker checks remain. |
| Later, **panel and tree** | Expert users retain the shortcut, and panel users can discover the tool. | No runtime simplification. Even with one shared launcher, there are two entry points to explain and test. |

**Recommendation:** don't add a panel action in #1136. The [diagnostics panel already tests DNS, TCP, TLS and the unauthenticated server greeting](../../../../user-manual/diagnose-connection.md#what-the-checks-do). Revisit panel-only placement when support can name a task those checks cannot answer and an anonymous terminal can. Keep both entries only if the shortcut itself proves useful. If the goal is to take this edge case out of the release, extract only if its branches and tests can be removed cleanly without destabilizing the shared worker; otherwise keep the working tree entry rather than pay for a rewrite to make the diff smaller.

**One design constraint if revisited:** launch a *separate terminal* on an explicit click, never as a diagnostic step or embedded command runner. A [panel can be retargeted](../../../../../src/webviews/documentdb/connectionDiagnostics/connectionDiagnosticsController.ts#L29) while an old run keeps [its original subject](../../../../../src/webviews/documentdb/connectionDiagnostics/diagnosticsPanelSession.ts#L84). A report is not launch authority: the host must resolve the intended current target, reject a removed/changed/disconnected one and use the [isolated launch checks](../../../../../src/commands/openInteractiveShell/openInteractiveShell.ts#L106). Read-only diagnosis remains available from retained Dashboards under [0035](../decisions.md#0035-keep-dashboard-connection-diagnostics-available-in-disconnected-views); that exception must not authorize a Shell. Reuse the launcher, never saved credentials, authenticated completions or Playground state.

## Test pruning: cut by contract, not by file size

### Can consolidate now, without a product change

| Group | Proposed reduction | What must still fail if the code regresses |
| --- | --- | --- |
| [Update Credentials](../../../../../src/commands/updateCredentials/updateCredentials.test.ts#L518) and [Update Connection String](../../../../../src/commands/updateConnectionString/updateConnectionString.test.ts#L386) | Both run the **same five teardown outcomes and five initial states**: 20 expanded cases, 170 added lines in those four blocks. Exercise each matrix once at the shared boundary; keep one blocked/cancelled wiring test and the distinct successful persistence path for each command. | Neither wizard opens after a refused/failed disconnect. Keep secret-first partial-save coverage, the rejected-destination case, and the separate [work appears *during* a wizard](../../../../../src/commands/saveConnectionEdit.test.ts#L489) check: that is not the initial-state matrix. |
| [Superseded sign-in dismissal](../../../../../src/commands/signInAgain/signInAgain.test.ts#L249) | Three stale reasons × two provider dismissal forms × tree/worker = **12 cases** for the same “no startup, no error UI” outcome. Cover both dismissal forms and both caller types across a small selection, not their product. Keep the distinct non-cancellation failure. | A real provider error is still surfaced; a dismissal never connects. A different account, tenant/provider drift and late publication after Disconnect are **not** dismissal variants. |
| [Collection controller](../../../../../src/webviews/documentdb/collectionView/collectionViewController.test.ts#L113) and [Document controller](../../../../../src/webviews/documentdb/documentView/documentsViewController.test.ts#L92) | Share the mock/setup for register → disable → dispose and avoid asserting the same notification plumbing in full everywhere. Keep a representative wiring check per view. This saves fixture maintenance, not a whole suite. | Document preserves its dirty draft; Collection removes the old session; Dashboard reuse can't route an old action to a new panel. Router authorization, controller disposal and rendered copy/dismiss behavior are different boundaries. |

### Delete or rewrite **only with the corresponding feature cut**

| Diagnostic Shell test group | Expanded cases | PR-added lines inside group |
| --- | ---: | ---: |
| [Command: unauthenticated failure-row entry](../../../../../src/commands/openInteractiveShell/openInteractiveShell.test.ts#L182) | 24 | 262 |
| [PTY: unauthenticated isolation](../../../../../src/documentdb/shell/DocumentDBShellPty.test.ts#L288) | 8 | 149 |
| [Shell session manager: unauthenticated sessions](../../../../../src/documentdb/shell/ShellSessionManager.test.ts#L172) | 27 | 236 |
| [Shared worker manager: diagnostic Shell startup](../../../../../src/documentdb/playground/WorkerSessionManager.test.ts#L759) | 21 | 164 |
| [Standalone endpoint sanitization suite](../../../../../src/documentdb/shell/unauthenticatedEndpoint.test.ts) | 6 | 65 |
| **Named scope, not projected net deletion** | **86** | **876** |

These are actual Vitest cases, counting parameterized rows, not 86 hand-written tests. **None are approved deletions just because the entry point is under discussion.** If the whole mode is extracted, move its specific coverage with it. Retain one regression that the ordinary worker flow cannot bypass a hold, plus the shared destination, credential-isolation and no-replay contracts wherever still applicable. Do **not** delete the four mixed-purpose test files or their existing Shell/Playground behavior contracts.

- **If stale feedback is unified:** remove the removed/changed/disconnected **wording** cross-product from [Retry](../../../../../src/commands/retryAuthentication/retryAuthentication.test.ts#L445) and [sign-in](../../../../../src/commands/signInAgain/signInAgain.test.ts#L312). Keep tests at the actual race boundaries: a key read completes after removal, the startup returns after Disconnect, or a stale error arrives after a replacement. They must prove no publication or side effect, not merely assert a modal.
- **When historical reasons go:** replace the first-reason-per-range and reason-rewriting cases in [binding retirement](../../../../../src/documentdb/connectionBindingRetirement.test.ts#L48) with old/new cutoff, abort-once and no-revival cases. Keep [late client resolution](../../../../../src/documentdb/connectionBindingRetirement.test.ts#L123), [failed Remove](../../../../../src/documentdb/connectionTeardown.test.ts#L141), retained-view copy/dismiss and dirty cancel.
- **Keep with their features:** the [Show Connection Stats tests](../../../../../src/commands/showConnectionStats/showConnectionStats.test.ts), especially non-disclosure, and the real ARM SDK/transport regression.

**Do not prune these to hit a size target:** a second token lookup returns a fresh token with no prompt; a poisoned client is replaced and a late failure cannot evict its replacement; a failed write/script is not replayed; a worker cannot switch identity or destination; a pending destructive command cannot cross Disconnect; a dirty discard can be cancelled; a failed storage write does not masquerade as success. Prefer one test at the boundary that can actually break. A mocked router cannot verify the driver callback contract, and a disabled button cannot verify that a pending host write was stopped.

## Size, evidence and decision order

`git diff --numstat c6b06e8ca...7a1a7f5d2` gives **307 files, +42,097 / −4,019** before this report. Categories below are disjoint; this is diff size, not executable complexity.

| Changed files | Files | Added | Removed |
| --- | ---: | ---: | ---: |
| `*.test.*` anywhere | 95 | 18,433 | 570 |
| `docs/` | 30 | 12,179 | 8 |
| Other `src/` and `packages/` files | 158 | 10,429 | 3,014 |
| Other `build/` files (includes browser fixtures/scenarios) | 12 | 633 | 102 |
| Everything else | 12 | 423 | 325 |

**73% of additions are named tests or docs.** The 16 historical iteration files alone add **10,421 lines**. For a smaller *review*, route those files to a documentation pass while keeping decisions and the user manual discoverable. Don't confuse moving history or splitting ARM into an earlier PR with deleting runtime complexity. Likewise, 876 test lines are a measured footprint, not 876 guaranteed net deletions after replacement tests.

**Stopping point:** start with the duplicate edit and dismissal tests and #2's repeated stale-click feedback. Tackle #3 separately, alongside tests showing that old work still cannot write and a failed Remove still leaves the surviving connection recoverable. Stop after those accepted simplifications; don't wait on the Shell placement decision. In particular, keep in-place Shell/Playground sign-in: removing its UI would make people reopen or reconnect their working surface but would not remove the shared token relay. Beyond this point a live expiry, idle-wake and dirty-disconnect check buys more confidence than deleting another useful feature.

**Verification (Case 1, not a release handoff):** `npm run build` passed. Two local focused Vitest runs at the stated head passed: **107/107** driver-contract, edit-command and sign-in cases; **375/375** across the five Shell/worker-related files above (**482 cases total**, including the 86, not in addition to them). Group line counts intersect the named test blocks with added diff lines. No full-suite, packaged-workbench, live Entra or live database run was performed for this report; no frequency estimates or release-readiness claim follow from these tests.

## Implementation ledger

### WI-1. Consolidate duplicate tests

**Done (2026-12-02), commit `c5ac0403d`:** moved the edit refusals and initial-state coverage to `ensureDisconnectedForEdit`; kept one blocked-path wiring check and each command's distinct save path. The superseded sign-in cases now cover both dismissal forms and both caller types in two rows, with a separate genuine provider error test. Retained the partial-save, rejected destination, and mid-wizard guards. No runtime changes.

- Decisions: scope accepted by the operator in 0036. Advised (`claude-opus-5.5`): use the existing teardown boundary (90%); do not share controller mocks, which would add setup rather than remove it. Recommended and actual coding model: `gpt-6.1-terra` for the bounded test-only change.
- Verification: 143/143 tests passed across the two edit commands, teardown, save and sign-in (166 before consolidation). Five teardown-outcome rows added at the shared boundary; the existing survivor and safe-idle rows exercise the same entry point. `npx tsc --noEmit -p .` and `git diff --check` passed.

### WI-2. Unify feedback for stale explicit recovery actions

**Done (2026-12-02), commit `0159d11dc`:** Retry, Reconnect, Disconnect and tree sign-in share one translated modal for obsolete actions. Kept each caller's existing refresh eligibility, refresh-before-feedback order, cancellation and worker/background silence, and specific guidance for real failures. No credential, startup or command fence moved.

- Decisions: scope and wording accepted by the operator in 0036 and proposal 2. Advised (`claude-opus-5.5`): preserve each caller's view predicate, and centralize the text and eligibility without moving refresh. Advisor approved guard and ordering equivalence (85%). Kept one scenario for each distinct race instead of testing every wording permutation. Recommended and actual coding model: `gpt-6.1-sol` for cross-command lifecycle logic.
- Verification: 76/76 tests passed across Retry, Disconnect/Reconnect and sign-in after the review trims. Coverage includes an obsolete key read (success or failure), client close, deferred sign-in and startup, genuine errors, and unsupported or cancelled work. `npx tsc --noEmit -p .` (before the test-only trims) and `git diff --check` passed.

### WI-3. Use one terminal outcome for retired bindings

The operator approved a bundled `sessionEnded` reason, including the bounded `unavailableReason` telemetry value, with title **Session ended** and detail **Copy what you need and open a new tab.** Current-connection reasons and guidance remain unchanged.

**Done (2026-12-02), commit `c99753dd8`:** replaced historical reason ranges with one generation cutoff and the existing lifetime abort signal. A failed storage removal can restore its own current disconnected latch, without rewriting history or notifying retained tabs a second time. Old tabs cannot run database work even after the same account reconnects.

- Decisions: terminal copy and bounded telemetry value approved by the operator. Advised (`claude-opus-5.5`): cutoff equivalent to the ranges (95% in planning; 90% confidence in the reviewed implementation). Kept abort ordering and the epoch, latch and latest-retirement ownership checks. Recommended and actual coding model: `gpt-6.1-sol` for lifetime and cross-module behavior. Expanded test ownership only for the two edit-command interface pins; their exact call counts, ordering and cluster IDs are unchanged.
- Verification: targeted coverage distinguishes same-account physical replacement from explicit retirement and reconnect, fences a pending write and a late reply, and verifies that a failed Remove can recover the surviving connection without reviving old work. The generic reason is terminal in the webview and bounded in telemetry. Retained tabs can still be dismissed for copying or closed with dirty-draft protection. The worker's final focused run passed 435 tests, 80 browser scenario-definition tests and `npx tsc --noEmit -p .`.

### Combined verification and delivery

The operator chose local-only Case 1 delivery on a branch based on `feature/connection-lifecycle`. `npm run build` passed (~46s); the combined root Vitest run passed **518 tests in 28 files** (~11s), including all changed tests, the connection-surface suite and the OIDC driver contract. The dedicated browser scenario-definition run passed **80 tests** (~3s). No push, draft PR, CI, or Case 2; refresh the generated localization bundle with `npm run l10n` before the Case 2 localization check.

**Not run in a live workbench:** same-account expiry or idle recovery in an open tab; **Keep open** with a dirty edit, notice dismissal/copy, then reconnect and open a fresh tab; stale tree actions during a real sign-in or Azure retry. Browser scenario-definition tests do not run those interactions. No decision or work on isolated Shell placement or extraction.
