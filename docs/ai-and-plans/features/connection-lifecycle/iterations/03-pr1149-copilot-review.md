---
feature: connection-lifecycle
kind: review
status: active
prs: [1149, 1154]
created: 2026-12-01
verified: 2026-12-01
code:
    - src/documentdb/connectionTeardown.ts
    - src/commands/saveConnectionEdit.ts
    - src/commands/playground/newPlayground.ts
    - src/documentdb/shell/DocumentDBShellPty.ts
    - src/commands/openCollectionView/openCollectionView.ts
    - src/webviews/documentdb/clusterDashboard/clusterDashboardController.ts
    - src/webviews/documentdb/clusterDashboard/clusterDashboardRouter.ts
    - src/commands/llmEnhancedCommands/queryGenerationCommands.ts
    - src/documentdb/playground/PlaygroundService.ts
    - src/documentdb/connectionFailures.ts
    - src/webviews/_integration/connectionUnavailable.ts
    - src/webviews/documentdb/collectionView/components/queryEditor/QueryEditor.tsx
    - src/webviews/documentdb/useBoundViewRecovery.ts
    - src/webviews/documentdb/clusterDashboard/components/useDatabaseCollections.ts
    - src/webviews/documentdb/collectionView/indexesTab/IndexesTab.tsx
    - src/webviews/documentdb/documentView/documentView.tsx
---

# PR #1149: Copilot review evaluation

## Approved dispositions and implementation ledger

**Operator-approved on 2026-12-01; see inline progress for implementation status.** The operator approved the
recommended options except for C01, C06, C08 and C10, as recorded below and in
[decision 0033](../decisions.md#0033-approve-the-pr1149-review-dispositions-with-explicit-complexity-tradeoffs).
These dispositions take precedence over the original recommendations and acceptance criteria
later in this document. The original findings and evidence are retained, not reclassified.

| Item | Approved disposition                           | Scope                                                                                           |
| ---- | ---------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| C01  | Option 3: retain the existing latch/idle check | Accepted edge case; no completion-tracking fix                                                  |
| C02  | Option 1                                       | Retire the prior lifetime at the common edit boundary, including idle edits                     |
| C03  | Option 1                                       | Reject closed Shell origins, including previously captured callbacks                            |
| C04  | Option 1                                       | Carry the Dashboard origin through bound session creation and panel publication                 |
| C05  | Option 1                                       | Defer the full binding guard until after client resolution                                      |
| C06  | Option 2 direction                             | Clear a removed connection's Playground selection; reuse the existing Connect path              |
| C07  | Option 1                                       | Treat rejected Entra accounts as explicit same-account sign-in recovery, not binding retirement |
| C08  | Won't fix                                      | Keep the overlay and database guards; accept local query editing after dismissal                |
| C09  | Option 1                                       | Settle an invalidated current collections read as interrupted; enable manual Refresh            |
| C10  | Option 2                                       | Stop polling after a recoverable failure; only explicit manual Refresh can resume it            |
| C11  | Option 1                                       | Send localized title and detail through the existing notification contract                      |
| C12  | Option 1                                       | No standalone retained-state refactor                                                           |

This authorizes **nine code fixes**: C02, C03, C04, C05, C06, C07, C09, C10 and C11.
C01, C08 and C12 are approved no-code dispositions. All twelve still need their original
discussion thread answered. Record implementation progress, advisor acceptance, commit, push,
checks and reply URL inline under the corresponding item; approval alone is not completion.

**Execution:** [draft #1154](https://github.com/microsoft/vscode-documentdb/pull/1154) targets
`feature/connection-lifecycle`. The `claude-opus-5.5` advisor confirmed the handoff order and found
no new decision to escalate. Recommended implementation models: `gpt-6.1-sol` for C04's
cross-module startup and publication race; `mai-code-2` for C02, C03, C05, C06, C07, C09, C10
and C11. C04 and C07 share a client test file; the C11 notification-contract change follows the
C09 and C10 hook changes. The final workbench and live checks are separate from Case 1 and Case 2.

## Scope and verdict

Evaluated [Copilot's 2026-12-01 review](https://github.com/microsoft/vscode-documentdb/pull/1149#pullrequestreview-6128681886)
against PR head `f8da433c084d298bdecfe09a8003408dd7dcd708`. Local HEAD matched GitHub. All **12**
inline threads were unresolved and not outdated; a second GitHub read confirmed the same head,
review and thread inventory. The PR remains a draft.

This follows the [previous comment-evaluation workflow](./02-pr1136-copilot-review.md):
collect the comments with discussion links, verify each claim, independently assess severity,
compare solutions and recommend one with reasons. **The following is the original technical
evaluation. The approved dispositions above now govern implementation; no fixes, GitHub replies
or thread resolutions have been performed by this document update.**

**Result: 11 confirmed findings and one optional refactoring suggestion.** Copilot assigned four
High, seven Medium and one Low ratings. This assessment assigns **one High, six Medium, four Low
and one non-blocking optional item**:

| Item                                                                                                   | Finding                                                       | Copilot       | Reassessed | Verdict                                   |
| ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- | ------------- | ---------- | ----------------------------------------- |
| [C01](#c01-editing-can-start-before-teardown-finishes-or-after-it-fails)                               | Edit admitted before teardown succeeds                        | High          | Medium     | Confirmed                                 |
| [C02](#c02-idle-edits-do-not-retire-pending-playground-origins)                                        | Idle edit leaves a pending Playground origin valid            | High          | Medium     | Confirmed                                 |
| [C03](#c03-closing-a-shell-does-not-invalidate-its-captured-handoff-origin)                            | Closed Shell origin remains current                           | High          | Medium     | Confirmed                                 |
| [C04](#c04-dashboard-navigation-can-create-a-session-for-a-replacement-identity)                       | Dashboard opens a view on a replacement identity              | High          | High       | Confirmed                                 |
| [C05](#c05-query-generation-cannot-be-the-first-operation-to-recover-an-evicted-client)                | Generate Query cancels before client recovery                 | Medium        | Medium     | Confirmed                                 |
| [C06](#c06-removed-playground-connections-are-presented-as-connected)                                  | Removed Playground connection shown as connected              | Medium        | Low        | Confirmed                                 |
| [C07](#c07-a-rejected-entra-account-is-mistaken-for-a-permanently-ended-binding)                       | Wrong-account token freezes an otherwise recoverable tab      | Medium        | Medium     | Confirmed                                 |
| [C08](#c08-retained-collection-queries-remain-editable-after-notice-dismissal)                         | Copy-only Collection View still permits query edits           | Medium        | Low        | Confirmed                                 |
| [C09](#c09-a-recoverable-failure-can-leave-an-independent-dashboard-read-loading-forever)              | Invalidated Dashboard read never settles its loading state    | Medium        | Medium     | Confirmed                                 |
| [C10](#c10-index-build-polling-can-repeat-recoverable-error-notifications)                             | Background index poll repeats notifications                   | Medium        | Low        | Confirmed                                 |
| [C11](#c11-recovery-notifications-display-an-internal-reason-and-omit-the-title)                       | Notification exposes reason code instead of localized context | Medium        | Low        | Confirmed                                 |
| [C12](#c12-persistent-retained-state-would-clarify-rendering-but-no-rendering-defect-was-demonstrated) | Render persistent retention from state rather than a ref      | Low, optional | Optional   | No current functional defect demonstrated |

Severity reflects demonstrated impact, not just the presence of a race:

- **High:** an old-origin action can create a live view for a different connection identity.
- **Medium:** a lifecycle safety precondition is violated, a delayed action survives the intended
  session boundary, or a supported recovery workflow becomes unusable.
- **Low:** local retained-content editing or misleading/noisy presentation, without a demonstrated
  database-access or identity bypass.
- **Optional:** a maintainability improvement without an identified failing behavior.

The behavioral baseline for the original evaluation was [decisions 0030-0032](../decisions.md#0030-offer-disconnect-and-update-performing-the-ordinary-disconnect-flow-before-editing):
successful teardown before editing, guarded handoffs, permanently read-only retained views, and
usable existing tabs after same-account recovery. Decision 0033 qualifies the teardown guarantee
for C01's accepted edge case and the local Collection View editing policy for C08. It also selects
the simpler C06 and C10 alternatives. No additional general-purpose identity/lease framework is
approved.

## C01. Editing can start before teardown finishes or after it fails

**Discussion:** [Copilot comment](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4752057973).
**Copilot: High. Assessment: confirmed, Medium.**

**Approved disposition: option 3; no code fix.** The operator considers this an edge case and
rejects option 1's additional complexity. Keep the existing latch/idle eligibility check; do not
add teardown-completion tracking or claim this race has been fixed. The original option 1
acceptance criteria below are not requirements for this round.

**Done (2026-12-01), decision commit [`1b98521`](https://github.com/microsoft/vscode-documentdb/commit/1b985210362510facc41862314b712b785161fae):**
operator approved option 3 in Decision 0033; the edit/teardown race remains an accepted edge case.
No implementation or new tests. The checkpoint was pushed to draft #1154 after `npm run build`
passed. [Original-thread reply](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4757117308).

> The `userDisconnected` latch is set before `commitTeardown` finishes closing the driver client,
> so another Update command can pass this check and save while Disconnect is still pending. If
> close later fails, editing has already started despite the requirement that teardown must
> succeed first. Track teardown completion separately from the latch, and await it or reject
> edits until it succeeds.

**Evidence.** [canSaveEdit](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/documentdb/connectionTeardown.ts#L66)
treats `userDisconnected` as sufficient. [commitTeardown](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/documentdb/connectionTeardown.ts#L173)
sets that latch before awaiting driver close.
[deleteClient](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/documentdb/ClustersClient.ts#L1274)
also removes the cached client before the close promise settles. A second edit therefore passes
preflight and the [save-time guard](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/commands/saveConnectionEdit.ts#L34).

An offline probe held driver close, invoked the real second-edit preflight and save helper, and
observed the mocked storage save run before close settled. After close rejected, a fresh edit
check still returned true. The
[existing ordering test](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/documentdb/connectionTeardown.test.ts#L619)
covers the edit that initiates Disconnect, not another edit entering while it is pending.

**Why Medium rather than High:** this concretely violates the approved teardown-success
precondition. It does not by itself demonstrate a database write or cross-identity access; the
probe changed only synthetic storage.

**Options.**

1. **Recommended:** track the outcome of an actual teardown attempt at the existing per-cluster
   teardown boundary. An edit must await that attempt or fail explicitly while it is pending;
   a rejected attempt must not become eligible merely because its latch or empty registries
   remain. Recheck the epoch and task guard before saving. **Pros:** distinguishes intent from
   completed teardown and covers both pending and failed closes. **Cons:** requires explicit
   ownership/cleanup of the completion record and a defined retry path after failure.
2. Refuse an edit while teardown is pending, but discard that record on rejection.
   **Pros:** a smaller concurrency fix. **Cons:** fixes only the overlap; subsequent edits can
   still mistake failed teardown for safe disconnection.
3. Check only for an absent client or `userDisconnected`. **Pros:** no added state.
   **Cons:** those facts become true before close completes; this is the current defect.

**Why option 1:** the condition being enforced is successful teardown, not a request to
disconnect. Keep this bookkeeping local to teardown rather than building a second session system.

**Acceptance:** hold driver close and start a second Update command; neither its wizard nor save
may proceed prematurely. Reject close and verify later edits also remain blocked with explicit
failure feedback. A successful close permits editing; cancellation, task conflicts and a genuinely
unused connection retain their intended behavior.

## C02. Idle edits do not retire pending Playground origins

**Discussion:** [Copilot comment](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4752058063).
**Copilot: High. Assessment: confirmed, Medium.**

**Approved disposition: option 1.** Implement existing lifetime retirement at the common edit
boundary, including idle edits, without reintroducing C01's rejected completion-tracking design.
**Done (2026-12-01), commit [`d0132088`](https://github.com/microsoft/vscode-documentdb/commit/d0132088cbcf21ee56333c9668197c8d1409a076):**
the shared save boundary retires the prior lifetime after acquiring the update latch and before
storage changes, including idle edits. Earlier Disconnect retirement keeps its reason; eviction
alone does not retire. The operator approved option 1 in Decision 0033. Advised
(`claude-opus-5.5`), accepted at about 85% confidence based on the latch ordering and idempotent
retirement. Implementation: `mai-code-2`, as recommended. Added two `saveConnectionEdit` cases.
The exact-call assertions now pin both retirement reasons in order and retain the existing
Disconnect-before-prompt assertion; the advisor's optional extra call-count assertion was not needed.
Case 1 (`mai-code-2-flash`): `npm run build` and focused `npx vitest run` on `saveConnectionEdit`,
`updateCredentials`, `updateConnectionString` and `newPlayground` passed (105 tests, four suites).
Pushed to [draft #1154](https://github.com/microsoft/vscode-documentdb/pull/1154).
[Original-thread reply](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4757355849).

> The idle shortcut checks registered resources but does not account for pending handoffs. A
> tree-to-Playground handoff can be waiting when credential rejection evicts the last client;
> this branch then permits a password edit without retiring the old binding, allowing the
> delayed handoff to bind to the edited connection. Retire the previous lifetime even when
> the registries are empty, or track pending handoffs in the edit preflight.

**Evidence.** [Edit preflight](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/documentdb/connectionTeardown.ts#L73)
returns immediately for the idle case. The
[save helper](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/commands/saveConnectionEdit.ts#L34)
latches storage writes but does not retire bindings. A
[tree Playground launch](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/commands/playground/newPlayground.ts#L41)
captures a binding before opening the document; its
[late validation](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/commands/playground/newPlayground.ts#L169)
checks retirement and fingerprint, not every intervening epoch.

The probe paused document creation, reported a native-auth credential rejection through the real
client failure handler, and edited the now-idle connection through the real preflight/save path.
The old binding remained unretired. After a same-fingerprint replacement was published, resuming
the handoff bound the Playground. The
[fingerprint helper](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/documentdb/connectionFingerprint.ts#L18)
was also checked: changing only the URI authority password preserves the fingerprint.

**Why Medium rather than High:** a pending old-origin action crosses the intended edit boundary,
but the demonstrated case preserves identity/fingerprint. Creating the Playground does not run
its contents; a later explicit Run is needed for database effects.

**Options.**

1. **Recommended:** retire the prior logical lifetime at the common edit boundary, including the
   idle shortcut, before storage can change. Reuse the existing idempotent retirement helper and
   epoch/task checks. **Pros:** catches pending binding-based handoffs without enumerating every
   producer; a password-only edit cannot hide behind fingerprint equality. **Cons:** an empty
   registry can no longer be treated as proof that no old logical lifetime needs ending.
2. Register every pending handoff as a resource and include it in preflight.
   **Pros:** preflight can enumerate and cancel outstanding handoffs explicitly.
   **Cons:** adds registration/disposal obligations to every producer and can miss future ones.

**Why option 1:** an explicit saved edit is the lifetime boundary. Ordinary credential rejection
or physical-client eviction must remain recoverable and must not itself retire views.

**Acceptance:** hold a tree handoff, evict its last client, edit only the password, reconnect and
release the handoff. Preserve the document text, but leave the stale handoff unbound with guidance.
An ordinary same-account recovery without an edit must still permit a valid handoff.

## C03. Closing a Shell does not invalidate its captured handoff origin

**Discussion:** [Copilot comment](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4752058111).
**Copilot: High. Assessment: confirmed, Medium.**

**Approved disposition: option 1.**
**Done (2026-12-01), commit [`2e01db69`](https://github.com/microsoft/vscode-documentdb/commit/2e01db6951268337eb3804424bf82b36f2d9f320):**
closed Shells no longer supply a Playground origin, and previously captured callbacks reject
the handoff after closure. Disconnect and authentication behavior are unchanged. The operator
approved option 1 in Decision 0033. Advised (`claude-opus-5.5`), accepted at about 90% confidence
after tracing both close paths and the final handoff guard. Implementation: `mai-code-2`, as
recommended. Added one `DocumentDBShellPty` regression covering both lookups and the captured
callback. Case 1 (`mai-code-2-flash`): `npm run build` and focused `npx vitest run` on
`DocumentDBShellPty`, `ShellTerminalLinkProvider` and `newPlayground` passed (208 tests, three
suites). Pushed to [draft #1154](https://github.com/microsoft/vscode-documentdb/pull/1154).
[Original-thread reply](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4757418958).

> Closing the terminal sets `_closed` and unregisters the Shell, but this captured origin still
> reports itself current. If a Playground handoff is waiting during closure and a later
> Disconnect or password-only edit, teardown cannot reach that Shell and the matching fingerprint
> can let the old handoff bind to the replacement session. Include `_closed` in the validity check
> and cover terminal closure during a pending handoff.

**Evidence.** [close](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/documentdb/shell/DocumentDBShellPty.ts#L253)
sets `_closed` and unregisters the terminal, but does not advance `_disconnectRevision`.
[getPlaygroundOrigin](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/documentdb/shell/DocumentDBShellPty.ts#L329)
checks only the disconnect revision, authentication mode and fingerprint; its captured callback
also ignores closure. The
[handoff consumer](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/commands/playground/newPlayground.ts#L182)
accepts that callback plus expected-fingerprint equality.

A probe captured an origin, called the real PTY `close()` with mocked terminal/session resources,
and found both `origin.isCurrent() === true` and a newly queried origin still reporting `shell`.
Later teardown cannot call `disconnect()` on an unregistered terminal.

**Why Medium rather than High:** the demonstrated gap bypasses origin-lifetime validity, not
fingerprint or Entra-pin comparison. The stated password-only/same-identity replacement case is
valid; arbitrary different-identity adoption is not established by this finding.

**Options.**

1. **Recommended:** reject a closed PTY when creating an origin and include `!_closed` in the
   already-captured `isCurrent` callback. **Pros:** fixes both new and pending handoffs with the
   existing source-owned lifetime check. **Cons:** a handoff interrupted by terminal closure
   becomes an unbound document and needs explicit re-selection.
2. Increment `_disconnectRevision` during close. **Pros:** reuses the current invalidation test.
   **Cons:** conflates terminal closure with the separate Disconnect behavior; directly checking
   `_closed` expresses the missing condition more clearly.

**Why option 1:** a source that has closed cannot authorize delayed navigation. Checking only
future calls to `getPlaygroundOrigin` would leave previously captured callbacks valid.

**Acceptance:** close a terminal during a held Playground handoff, then Disconnect/edit/reconnect
with the same fingerprint. No stale binding is installed; text remains available. A still-open,
current Shell continues to support the handoff.

## C04. Dashboard navigation can create a session for a replacement identity

**Discussion:** [Copilot comment](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4752058182).
**Copilot: High. Assessment: confirmed, High.**

**Approved disposition: option 1.**
**Done (2026-12-01), commit [`5e39ca70`](https://github.com/microsoft/vscode-documentdb/commit/5e39ca709a59728ef89395bef9575ac9cfbc7f2b):**
both Dashboard paths pass the captured connection binding through session creation and panel
publication. The final guard rejects retired, changed or cancelled origins and closes the
unpublished session; a same-identity replacement within the lifetime can still open the view.
Decision: operator selected option 1 in Decision 0033; advised (`claude-opus-5.5`), accepted at
about 85% confidence based on the bound resolver, final synchronous guard, cleanup and both
entry points. Implementation: `gpt-6.1-sol`, as recommended. Added 15 cases across client, opener,
controller and router tests; updated the host action assertion to include the binding while keeping
the namespace, tab and no-relay assertions. Case 1 (`mai-code-2-flash`): `npm run build` passed;
focused `npx vitest run` on `ClustersClient`, `openCollectionView`, `clusterDashboardController`,
`clusterDashboardRouter`, `vscodeUriHandler` and `collectionViewRouter` passed (319 tests, six suites).
Pushed to [draft #1154](https://github.com/microsoft/vscode-documentdb/pull/1154).
[Original-thread reply](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4757276509).

> Open Collection and Manage Indexes call `openCollectionViewInternal`, which creates a session
> without the Dashboard's captured binding. If client startup spans Disconnect/Reconnect, that
> lookup can retry against the replacement and open a live view from the ended Dashboard. Carry
> the originating binding through session creation and check it before opening the panel; the
> Dashboard toolbar needs the same fix.

**Evidence.** Both the
[row-action path](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/webviews/documentdb/clusterDashboard/clusterDashboardController.ts#L281)
and [toolbar procedure](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/webviews/documentdb/clusterDashboard/clusterDashboardRouter.ts#L505)
check the Dashboard binding before calling the
[opening helper](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/commands/openCollectionView/openCollectionView.ts#L40),
but do not pass it. [Session creation](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/documentdb/ClusterSession.ts#L804)
awaits unbound `getClient(clusterId)` and captures whichever client's binding comes back.
[Client acquisition](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/documentdb/ClustersClient.ts#L1000)
can retry a stale startup after an epoch change.

The composition probe passed the source Dashboard guard, held client startup, completed explicit
teardown, published a different-fingerprint replacement and released the old startup. The real
acquisition/session/opening helpers created a new, unretired session for the replacement identity.
The originating Dashboard binding was retired. Only driver startup and the panel were mocked;
no database was read.

**Why High:** unlike C02/C03, the receiving session no longer has the originating fingerprint.
The opened view is live for a different identity, so its subsequent reads and writes are not
protected by the old Dashboard's binding. A pre-await guard or discarding a later RPC result is
too early or too late, respectively.

**Options.**

1. **Recommended:** carry the originating binding/lifetime through both Dashboard entry paths
   into session creation. Resolve through the existing bound-client mechanism, revalidate before
   publishing the panel, and clean up any abandoned session. Keep ordinary tree/deep-link entry
   semantics separate where there is no originating bound view. **Pros:** protects the point
   that creates the new live surface, including same-fingerprint Disconnect/Reconnect.
   **Cons:** changes the internal opening/session API and its directly dependent callers.
2. Check the Dashboard again only after `openCollectionViewInternal` returns.
   **Pros:** a small caller change. **Cons:** the replacement-bound panel already exists and can
   start its own work; rejecting the original RPC does not undo that side effect.
3. Disable these Dashboard navigation actions. **Pros:** fail-closed mitigation.
   **Cons:** removes useful navigation instead of preserving its origin.

**Why option 1:** this is a guarded-handoff requirement, not a need for more UI blocking.
Preserve the original lifetime across awaits and allow physical-client replacement only within
that still-live, same-identity lifetime.

**Acceptance:** hold startup for Open Collection, Manage Indexes and toolbar navigation; end the
source session and reconnect with both the same and a different fingerprint. Neither case may
publish a live view from the ended source. Normal navigation and ordinary same-identity recovery
must work, with no orphaned session when opening is cancelled.

## C05. Query generation cannot be the first operation to recover an evicted client

**Discussion:** [Copilot comment](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4752058252).
**Copilot: Medium. Assessment: confirmed, Medium.**

**Approved disposition: option 1.**
**Done (2026-12-01), commit [`94d6287e`](https://github.com/microsoft/vscode-documentdb/commit/94d6287e93d193e40e8fae2419eb7baf26e4e8e0):**
Generate Query checks cancellation before resolving a client, then validates the binding before
sampling or sending. It can recover an evicted same-identity client without another operation
running first. The operator approved option 1 in Decision 0033. Advised (`claude-opus-5.5`),
accepted at about 90% confidence based on the unchanged lifetime and identity checks and the
epoch staying current across same-identity publication. If Copilot is unavailable, its existing
notice can precede a stale-binding error; neither path sends a request. Implementation:
`mai-code-2`, as recommended. Added four `queryGenerationCommands` regressions.
Case 1 (`mai-code-2-flash`): `npm run build` and `npx vitest run
src/commands/llmEnhancedCommands/queryGenerationCommands.test.ts` passed (18 tests).
Pushed to [draft #1154](https://github.com/microsoft/vscode-documentdb/pull/1154).
[Original-thread reply](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4757492585).

> This preflight requires a cached client before the recovery path can resolve one. After a tree
> failure evicts the client without retiring the view, Generate Query repeatedly cancels here
> even after connectivity returns. Check cancellation here and defer the full binding guard
> until after resolution, where `runBoundViewOperation` already performs it.

**Evidence.** [generateQuery](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/commands/llmEnhancedCommands/queryGenerationCommands.ts#L179)
calls the full guard before `runBoundViewOperation`. That
[guard](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/webviews/documentdb/boundViewOperations.ts#L13)
throws `UserCancelledError` when `getBinding` returns no cached client, even if the binding is
unretired and there is no latch. The subsequent bound-resolution path is therefore never reached.

A probe supplied an unretired binding and non-aborted request with no cached client: generation
cancelled and made **zero** client-resolution calls. The
[existing replacement test](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/commands/llmEnhancedCommands/queryGenerationCommands.test.ts#L120)
has the replacement binding already cached, so its passing result does not cover this case.

**Impact:** Generate Query cannot initiate this recovery; another operation that repopulates the
client can make it work again. This is not a permanent retirement or an identity bypass.

**Options.**

1. **Recommended:** check request cancellation at preflight, then let bound resolution validate
   the lifetime/identity and create or recover the client. Keep the full guard after resolution
   and before sampling/model sends. **Pros:** restores recovery without weakening the existing
   side-effect fences. **Cons:** a request can enter client resolution before discovering that
   it cannot proceed, so cancellation and retirement tests remain important.
2. Change the shared guard to accept a missing cached client everywhere.
   **Pros:** avoids this particular early cancellation. **Cons:** broadens the guard's contract
   for callers that use it immediately before side effects.
3. Require a separate tree action first. **Pros:** no code change.
   **Cons:** contradicts the same-tab recovery design and leaves a silent cancellation trap.

**Why option 1:** the guard is appropriate after acquisition; it is misplaced before the path
that can supply the missing client.

**Acceptance:** an unretired view with valid connection settings and no cached client can recover,
sample and send once. Abort, explicit retirement and different-identity replacement must still
prevent sampling/model sends. No failed operation is automatically replayed.

## C06. Removed Playground connections are presented as connected

**Discussion:** [Copilot comment](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4752058319).
**Copilot: Medium. Assessment: confirmed, Low.**

**Approved disposition: option 2 direction.** Prefer clearing a removed connection's selected
Playground binding and reusing the existing **Connect** affordance/picker. The operator chose
this because it is simpler than adding shared reason-aware presentation. Keep the file text;
do not clear the selection for ordinary Disconnect or cancelled removal.

**Approved acceptance:** after successful Remove, the affected Playground has no selected
connection, no connected claim, and the existing Connect path can select another database.
File contents remain intact. This replaces the original option 1 presentation requirements below.
**Done (2026-12-01), commit [`eb57981f`](https://github.com/microsoft/vscode-documentdb/commit/eb57981f01ea3d06d9dfc559cf298ecfaad68844):**
successful connection or folder removal clears matching selections and remembered bindings after
the storage delete. Playground uses the existing Connect picker and keeps the file text.
Disconnect and cancelled or failed removal retain the selection. The operator approved option 2
in Decision 0033. Advised (`claude-opus-5.5`), accepted with high confidence based on ordering,
target scope, and the single state event. Implementation: `mai-code-2`, as recommended; added two
regressions for selection restoration and batch removal, and extended negative assertions.
Case 1 (`mai-code-2-flash`): `npm run build` and focused `npx vitest run` on `PlaygroundService`,
`connectionTeardown`, `deleteFolder` and `executePlaygroundCode` passed (126 tests, four suites).
Pushed to [draft #1154](https://github.com/microsoft/vscode-documentdb/pull/1154). Workbench
presentation remains unverified. [Original-thread reply](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4757815667).

> Remove Connection sets `connectionRemoved` but retains the Playground's selected connection,
> so this predicate returns false after its worker has stopped. The refreshed status bar, CodeLens
> and information action therefore claim that the removed connection is connected. Handle
> removal as an ended connection with guidance to select another database, rather than suggesting
> Reconnect for an item that no longer exists.

**Evidence.** [isUserDisconnected](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/documentdb/playground/PlaygroundService.ts#L320)
recognizes only `userDisconnected`. With a retained selection, the
[status bar](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/documentdb/playground/PlaygroundService.ts#L423),
[CodeLens](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/documentdb/playground/PlaygroundCodeLensProvider.ts#L84)
and [information action](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/commands/playground/connectDatabase.ts#L35)
fall through to connected wording for `connectionRemoved`. A real-method probe confirmed both
the false predicate and the connected status-bar tooltip after setting that latch.

**Why Low:** the selection's presentation is wrong, but this predicate does not authorize
execution. Removal's host-side latch and worker teardown remain in place; no database-access
bypass was demonstrated.

**Options.**

1. **Recommended:** expose a shared reason-aware ended-connection presentation for these three
   consumers. Keep the selected target/text, distinguish Remove from Disconnect, and offer the
   existing database picker for a removed connection. **Pros:** truthful and consistent guidance
   without changing execution policy. **Cons:** requires coordinated wording and assertions
   across the three surfaces.
2. Delete every selected Playground binding when its connection is removed.
   **Pros:** existing unbound UI offers Connect. **Cons:** loses the remembered target/context
   and changes selection behavior more broadly than this presentation defect.
3. Treat both reasons as a boolean disconnected state with the same Reconnect message.
   **Pros:** smallest code edit. **Cons:** Reconnect cannot recover an item that was removed.

**Why option 1:** absence of a connection and deliberate disconnection need different next
actions, not just the same warning icon.

**Acceptance:** Remove immediately updates all three surfaces with select-another-database
guidance and preserves file text. Disconnect still gives valid tree-reconnect guidance; ordinary
same-account recovery must not be reported as removal.

## C07. A rejected Entra account is mistaken for a permanently ended binding

**Discussion:** [Copilot comment](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4752058391).
**Copilot: Medium. Assessment: confirmed, Medium.**

**Approved disposition: option 1.**
**Done (2026-12-01), commit [`82723db3`](https://github.com/microsoft/vscode-documentdb/commit/82723db379c3bc89c5d499083b3623d57757593d):**
a rejected Entra account now requires sign-in without retiring the binding. The wrong account is
still rejected, the original account can repair the existing view explicitly, and actual identity
changes remain terminal. No operation replays. The bounded `connectionFailureKind` now records
`signInRequired` for this case. The operator approved option 1 in Decision 0033. Advised
(`claude-opus-5.5`), accepted with high confidence based on the unchanged pin checks and explicit
replacement path. Implementation: `mai-code-2`, as recommended; added one mocked host recovery
regression and updated classifier and host reason assertions without weakening the no-replay
assertion. Case 1 (`mai-code-2-flash`): `npm run build` and focused `npx vitest run` on
`connectionFailures`, `ClustersClient`, `signInAgain`, `startupFailureTelemetry` and diagnostics
`authenticate` passed (253 tests, five suites); live Entra was not exercised. Pushed to
[draft #1154](https://github.com/microsoft/vscode-documentdb/pull/1154).
[Original-thread reply](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4757586804).

> `identityChanged` also represents an `EntraIdentityMismatchError` from a silent token lookup,
> not just a changed connection binding: `classifyConnectionFailure` maps that error to this
> reason and evicts the client. A provider returning the wrong account therefore permanently
> freezes the tab, even if the user subsequently signs in with the original account; the hook
> never clears its terminal ref. Distinguish a rejected token/account from an actual binding
> change so same-account repair can keep the tab usable without accepting the wrong account.

**Evidence.** The
[silent token callback](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/documentdb/auth/MicrosoftEntraIDAuthHandler.ts#L244)
correctly rejects a different account. The
[classifier](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/documentdb/connectionFailures.ts#L98)
maps that error to `identityChanged` with eviction.
[runWithClient](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/documentdb/runWithClient.ts#L19)
preserves the reason, which the
[webview contract](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/webviews/_integration/connectionUnavailable.ts#L20)
classifies as terminal.

The probe reported a real `EntraIdentityMismatchError` against a synthetic Entra client. Its
logical binding was not retired, but the real recovery hook permanently blocked the view for
the resulting reason. Publishing a same-fingerprint replacement did not clear that block.

**Impact:** fail-closed behavior is maintained: the wrong account is rejected, not accepted.
The defect is unnecessarily losing same-tab recovery after repairing the original account.

**Options.**

1. **Recommended:** classify a typed token/account mismatch as requiring explicit same-account
   sign-in recovery, using the existing `signInRequired`/`replaceOnRecovery` path where possible.
   Preserve the original pin and error cause. Reserve terminal `identityChanged` for an actual
   incompatible binding. **Pros:** separates failed authentication from a changed identity
   without adding another general lifecycle state. **Cons:** changes the classifier's expected
   outcome and requires checking host/worker recovery consumers and wording.
2. Add a dedicated bounded account-mismatch reason through the host/webview protocol.
   **Pros:** can provide more specific original-account guidance.
   **Cons:** wider protocol, classifier and UI changes if existing sign-in recovery is sufficient.
3. Make every `identityChanged` response recoverable in the hook.
   **Pros:** tiny change. **Cons:** conflates actual binding changes with rejected tokens and
   weakens a boundary that must remain terminal. Do not choose this.

**Why option 1:** rejecting an offered account does not mean the established binding changed.
Retain the refusal and the pinned identity while allowing the approved explicit repair workflow.

**Acceptance:** a wrong account returned silently is never used. After explicit sign-in with
the original account, the same tab can execute one new user-requested operation. An actually
different fingerprint and explicit Disconnect/Remove remain permanently blocked. Preserve
worker pin checks, fresh-client recovery and the no-automatic-replay rule.

## C08. Retained Collection queries remain editable after notice dismissal

**Discussion:** [Copilot comment](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4752058453).
**Copilot: Medium. Assessment: confirmed, Low.**

**Approved disposition: won't fix.** The operator considers the existing overlay sufficient to
make the disabled connection clear; choosing to edit local query text after dismissing it is the
user's responsibility. Keep the overlay and all database-operation/lifetime guards. Do not add
query-editor read-only gates or treat the original acceptance criteria below as implementation
requirements. This does not authorize database access or relax Document View's existing guards.

**Done (2026-12-01), decision commit [`1b98521`](https://github.com/microsoft/vscode-documentdb/commit/1b985210362510facc41862314b712b785161fae):**
operator approved local Collection View query editing after notice dismissal in Decision 0033;
the overlay, database guards and Document View protections are unchanged. No implementation or
new tests. The pushed checkpoint passed `npm run build`.
[Original-thread reply](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4757120247).

> Passing the retained unavailable state here does not make the Collection View read-only:
> after dismissing the notice, `QueryEditor` still creates its Monaco editors with
> `readOnly: false`, and its Clear Query and skip/limit inputs remain active. Users can therefore
> overwrite the retained query even though the notice promises a copy-only snapshot. Apply
> this state to the query editors and mutating controls while keeping text selection and
> copying available.

**Evidence.** [Collection View](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/webviews/documentdb/collectionView/CollectionView.tsx#L818)
keeps terminal details in its lifecycle context after the dismissible notice is cleared.
However, [QueryEditor options](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/webviews/documentdb/collectionView/components/queryEditor/QueryEditor.tsx#L274)
hard-code `readOnly: false`; [Clear Query](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/webviews/documentdb/collectionView/components/queryEditor/QueryEditor.tsx#L688)
still resets values, and [Skip/Limit](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/webviews/documentdb/collectionView/components/queryEditor/QueryEditor.tsx#L817)
have neither read-only nor disabled state.

**Why Low:** this breaks the promised retained snapshot and can overwrite local query text,
but the operation/lifetime guards still block database submissions. It is not evidence that a
retained view can write to a replacement connection. This finding was verified by source tracing,
not by rendering production Monaco in VS Code.

**Options.**

1. **Recommended:** use persistent retained status to make all query editors and value-mutating
   controls read-only/disabled, including programmatic Clear/history replacement paths. Keep
   selection, copying and presentation-only navigation available. **Pros:** implements the
   accepted copy-only behavior without removing the retained contents. **Cons:** controls need
   consistent state and focused UI checks after notice dismissal.
2. Change the notice to allow local query editing while continuing to block execution.
   **Pros:** smaller implementation and potentially useful scratch editing.
   **Cons:** changes the approved permanent-read-only behavior and would require an explicit
   operator decision, not just a wording adjustment.

**Why option 1:** the existing decision is clear; this is missing application of that state,
not ambiguity about whether database operations should resume.

**Acceptance:** after Disconnect/Keep and X, typing, Clear Query, query replacement and Skip/Limit
cannot change retained values. Text selection/copy and access to already-loaded query fields work.
Recoverable sign-in/network failures leave the editors usable.

## C09. A recoverable failure can leave an independent Dashboard read loading forever

**Discussion:** [Copilot comment](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4752058526).
**Copilot: Medium. Assessment: confirmed, Medium.**

**Approved disposition: option 1.**
**Done (2026-12-01), commit [`0b81b831`](https://github.com/microsoft/vscode-documentdb/commit/0b81b83199ef0f7f47ae49cdf3ebf9241b65960a):**
invalidated collections reads settle as interrupted without replacing rows. Manual Refresh can
start a new request; background retry and terminal submissions stay blocked. Operator approved
option 1 in Decision 0033. Advised (`claude-opus-5.5`): the first review found a same-key return
navigation defect, and the first focused run exposed an unstable mocked client. `mai-code-2`
corrected the navigation state and test harness and added five focused cases overall. The advisor
accepted the revision at about 85% confidence. Workbench transition timing remains unverified.
Final Case 1 (`mai-code-2-flash`): `npm run build` and focused `npx vitest run` on
`useDatabaseCollections.test.tsx` and `useBoundViewRecovery.test.tsx` passed (14 tests, two suites).
Pushed to [draft #1154](https://github.com/microsoft/vscode-documentdb/pull/1154).
[Original-thread reply](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4757735541).

**Integration follow-up [`269d371f`](https://github.com/microsoft/vscode-documentdb/commit/269d371f7bda21aa828ecd5bf3cee9938c02619b):**
the Dashboard regression now depends on the stable ref objects to satisfy React Compiler lint.
Advised (`claude-opus-5.5`), about 85% confidence in the final correction; implemented by
`mai-code-2`. No runtime or assertion changes. Final lint, test type-check, affected tests and
the full runtime suite passed.

> A recoverable failure still advances the view-wide revision, so it discards unrelated pending
> reads without blocking submissions. If Dashboard storage refresh fails before its collections
> read returns, `useDatabaseCollections` drops that reply but never settles its request key,
> leaving Refresh disabled even after sign-in repair. Settle invalidated loads as interrupted,
> or use request-scoped invalidation so independent reads can finish.

**Evidence.** [showUnavailable](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/webviews/documentdb/useBoundViewRecovery.ts#L75)
increments the shared revision even for recoverable failures.
[Storage loading](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/webviews/documentdb/clusterDashboard/ClusterDashboard.tsx#L218)
calls it on a typed unavailable result. The independent
[collections hook](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/webviews/documentdb/clusterDashboard/components/useDatabaseCollections.ts#L81)
then ignores its late success/failure. Its abandonment bookkeeping only notices a submission
block, which recoverable failures no longer create.
[isLoading](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/webviews/documentdb/clusterDashboard/components/useDatabaseCollections.ts#L131)
stays true for the unsettled key, and
[Dashboard Refresh](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/webviews/documentdb/clusterDashboard/ClusterDashboard.tsx#L831)
is disabled.

A React probe composed the real recovery and collections hooks, held a collections reply,
reported a recoverable sign-in failure, then resolved the reply and rendered again. It observed
`isLoading=true`, `isInterrupted=false` and no submission block. The operation had finished, but
its UI request remained outstanding.

**Options.**

1. **Recommended:** explicitly settle an invalidated current collections request as interrupted,
   retaining existing rows and enabling manual Refresh. Do not let an old request settle or
   overwrite a newer database/request key. **Pros:** repairs the demonstrated dead end while
   preserving existing stale-result guards and the no-replay policy. **Cons:** still discards an
   independent read that might otherwise have been useful.
2. Make recoverable failures request-scoped and reserve view-wide invalidation for terminal
   transitions. **Pros:** unrelated valid reads can complete normally.
   **Cons:** requires auditing pending reads, mutations and loading resets across all hook
   consumers; broader than fixing this request's settlement.
3. Automatically reload discarded requests after failure. **Pros:** can clear the spinner.
   **Cons:** adds background work/retry policy and may repeatedly fail rather than repairing
   request accounting.

**Why option 1:** no UI request should remain loading after its completion has been deliberately
discarded. This can be fixed without weakening identity fences or automatically replaying work.

**Acceptance:** with storage and collections reads outstanding, fail storage first and complete
collections afterward. Preserve existing rows or show an interrupted state, stop the spinner and
enable explicit Refresh after repair. Also cover late rejection, database navigation, a newer
request and explicit terminal teardown.

## C10. Index build polling can repeat recoverable-error notifications

**Discussion:** [Copilot comment](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4752058577).
**Copilot: Medium. Assessment: confirmed, Low.**

**Approved disposition: option 2.** Stop index-build polling after a recoverable failure.
Connectivity returning or successful sign-in must not resume it automatically; the user must
explicitly refresh the table. Do not implement option 1's foreground/background callback expansion.

**Approved acceptance:** after the first recoverable poll failure, no new automatic poll or
repeated notification occurs, including after repair. Explicit manual Refresh is the only resume
action for that paused table; a failed refresh leaves it paused, and a successful one may resume
normal build polling while a row is still building. Terminal teardown still prevents submissions.
This replaces the original option 1 acceptance criteria below.
**Done (2026-12-01), commit [`700c6d1f`](https://github.com/microsoft/vscode-documentdb/commit/700c6d1f91960a4a4f17f3e19ad7d5c287192256):**
the first recoverable poll failure pauses periodic index loads, even through repair and
switching tabs within the same Collection View. Only a successful manual Refresh resumes polling;
failed Refresh and terminal blocking are unchanged. The operator approved option 2 in Decision 0033. Advised (`claude-opus-5.5`): the first review surfaced a pause lost on remount. The advisor
accepted the per-view correction with high confidence. Implementation: `mai-code-2`, as
recommended; five fake-timer regressions include the remount case. Final Case 1
(`mai-code-2-flash`): `npm run build` and focused `npx vitest run` on `IndexesTab.test.tsx`
passed (five tests). Pushed to [draft #1154](https://github.com/microsoft/vscode-documentdb/pull/1154).
Workbench timing remains unverified. [Original-thread reply](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4757984995).

> The Indexes tab's five-second build poll also sends recoverable failures through this
> notification path. Because these failures no longer block submissions, a retained building
> row keeps the poll running and produces another notification every five seconds until repair.
> Carry a foreground/background option through the lifecycle callback so background failures
> stay quiet or inline while explicit operations still show actionable errors.

**Evidence.** [Index refresh](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/webviews/documentdb/collectionView/indexesTab/IndexesTab.tsx#L289)
already limits ordinary rejected-request notifications to initial/manual loads. Its typed
unavailable branch instead always calls `showUnavailable`, which
[always notifies for recoverable reasons](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/webviews/documentdb/useBoundViewRecovery.ts#L73).
The [build timer](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/webviews/documentdb/collectionView/indexesTab/IndexesTab.tsx#L451)
re-arms while retained rows are building/creating and submissions remain permitted.

The actual hook produced three notifications for three successive recoverable callbacks, without
a terminal block. The polling route was source-traced, not exercised as a rendered five-second
timer. More precisely, the repetition is once per failed poll cycle: the five-second timer plus
request duration, not necessarily every five seconds of wall-clock time.

**Why Low:** this is disruptive notification noise and violates the background-presentation
policy, but does not itself execute a write, accept another identity or block explicit repair.

**Options.**

1. **Recommended:** carry foreground/background intent into unavailable presentation. Use the
   existing initial/manual distinction for index reads; keep background recoverable failures
   inline or otherwise quiet. Still apply terminal lifetime invalidation from any source.
   **Pros:** preserves actionable explicit-operation errors and quiet polling.
   **Cons:** requires propagating intent through the lifecycle callback/context and its callers.
2. Stop build polling after its first recoverable failure and require manual refresh to resume.
   **Pros:** prevents repetition and reduces failed requests.
   **Cons:** changes automatic build-status recovery and introduces an extra resume policy.
3. Suppress every repeated error globally. **Pros:** fewer notifications.
   **Cons:** can hide a later explicit user operation's failure and does not model intent.

**Why option 1:** the same failure needs different presentation depending on who initiated the
read. The existing rejected-request branch already follows that principle.

**Acceptance:** retain a building row and return typed recoverable failures over several poll
cycles: no repeated toast. A manual refresh still explains the failure. Explicit Disconnect stops
new polling/submissions, and a background terminal event still freezes the old view.

## C11. Recovery notifications display an internal reason and omit the title

**Discussion:** [Copilot comment](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4752058652).
**Copilot: Medium. Assessment: confirmed, Low.**

**Approved disposition: option 1.**
**Done (2026-12-01), commit [`dc4a95b7`](https://github.com/microsoft/vscode-documentdb/commit/dc4a95b7d2b0c07521354dde51d6572a9f14bb61):**
recoverable notices pass the existing localized title and detail to the non-modal host contract
instead of the internal reason. Terminal and close behavior are unchanged. The operator approved
option 1 in Decision 0033. Advised (`claude-opus-5.5`), accepted with high confidence based on
the host formatting contract and all five recoverable reasons. Implementation: `mai-code-2`, as
recommended. Expanded the hook regression and added a host-formatting test; updated the exact
Document View and browser scenario payloads without changing call counts or modality.
Case 1 (`mai-code-2-flash`): `npm run build`, five focused webview and host suites (35 tests), and
the separately configured static browser-scenario suite (47 tests) passed. This did not render
the journey or the workbench toast. No localization source strings changed. Pushed to
[draft #1154](https://github.com/microsoft/vscode-documentdb/pull/1154).
[Original-thread reply](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4758052211).

> `common.displayErrorMessage` appends a non-modal `cause` to the message, so this produces text
> such as "Sign in from the connection tree. (signInRequired)". It also drops the localized title
> that explains what failed. Use the localized title and detail instead of the internal reason
> code, and update the exact-payload assertions.

**Evidence.** The [recovery hook](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/webviews/documentdb/useBoundViewRecovery.ts#L87)
sends `message: failure.detail` and `cause: failure.reason`.
The [host procedure](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/webviews/_integration/appRouter.ts#L249)
appends a non-empty non-modal cause in parentheses. The real-hook probe observed that exact
payload for `signInRequired`; the localized `title` was absent. The existing hook test explicitly
asserts this payload, so test success does not establish correct user-facing wording.

**Why Low:** a bounded internal category is shown, not a credential or private raw error.
The remediation detail is still present, but its context/localization is unnecessarily degraded.

**Options.**

1. **Recommended:** send the existing localized title as `message` and localized detail as
   `cause`, following the current non-modal display contract. **Pros:** includes both explanation
   and action without a transport change or new reason-code prose. **Cons:** uses the existing
   parenthesized detail presentation rather than redesigning notification layout.
2. Format title and detail into a single localized message and send an empty cause.
   **Pros:** more control over readable sentence structure.
   **Cons:** adds a formatting string and changes the payload convention for this caller.
3. Change the shared host procedure to ignore non-modal causes.
   **Pros:** hides this enum. **Cons:** removes useful details for unrelated callers and still
   does not restore this title.

**Why option 1:** repair the incorrect caller payload, not a shared renderer that is doing what
its other callers expect.

**Acceptance:** exact-payload and rendered-message checks contain localized title/detail and no
raw reason token for each recoverable category. Preserve error-display failure reporting.
Update localization only if the chosen implementation adds or changes localization source strings.

## C12. Persistent retained state would clarify rendering, but no rendering defect was demonstrated

**Discussion:** [Copilot comment](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4752058722).
**Copilot: Low, explicitly optional. Assessment: optional, not a merge-blocking bug.**

**Approved disposition: option 1; no standalone refactor.** Keep the current behavior and
terminal/dismissal coverage. Option 2 is not an extra work item authorized by this round.
**Done (2026-12-01), decision commit [`1b98521`](https://github.com/microsoft/vscode-documentdb/commit/1b985210362510facc41862314b712b785161fae):**
operator approved option 1 in Decision 0033; no rendering defect warranted a standalone refactor.
No implementation or new tests. The pushed checkpoint passed `npm run build`.
[Original-thread reply](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4757120153).

> Optional: Save/Refresh disabled state and Monaco `readOnly` now read a mutable ref during render,
> so their updates depend on the separate dismissible state also triggering a render. Expose a
> persistent `retained` state from `useBoundViewRecovery` for rendering, while keeping the ref for
> synchronous operation guards.

**Evidence.** [Document View](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/webviews/documentdb/documentView/documentView.tsx#L448)
does read the ref for disabled/read-only props. However, the
[current terminal transition](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/webviews/documentdb/useBoundViewRecovery.ts#L75)
sets both the ref and `unavailable` state. Dismissing the notice changes that state again while
leaving the ref set. Both transitions schedule the render needed by these props.

A React probe using the same render-time ref pattern observed editable controls initially,
read-only/disabled controls after the terminal event, and continued read-only/disabled controls
after dismissal. This was not a production-Monaco/workbench test, but it does not support a claim
that these current transitions fail to render.

**Options.**

1. **Recommended disposition:** do not make a standalone refactor a requirement for this review.
   Keep the existing behavior and its terminal/dismissal coverage. **Pros:** avoids expanding a
   bug-fix round without demonstrated impact. **Cons:** the render dependency remains implicit.
2. If the hook is already changing for accepted findings, expose persistent retained state for
   rendering and keep the ref only for synchronous guards. **Pros:** expresses the distinction
   between retained state and visible notice, and can simplify C08's control wiring.
   **Cons:** adds state synchronization obligations and caller changes; must not accidentally
   make dismissing the notice restore access.

**Why option 1:** the observation is a valid maintainability suggestion, not evidence of broken
current behavior. Option 2 is reasonable as a small coordinated implementation choice, not a new
required lifecycle redesign.

**Acceptance if option 2 is chosen:** terminal event, notice dismissal, repeated notice and
subsequent unrelated renders all preserve disabled/read-only controls and immediate submission
guards. Recoverable errors must not set retained state.

## Approved execution handoff

### Branch and pull request

- Prepared local work branch: `dev/tnaum/connection-lifecycle-pr1149-review-fixes`, starting at
  reviewed head `f8da433c084d298bdecfe09a8003408dd7dcd708`.
- **The operator explicitly selected `feature/connection-lifecycle` as the new PR's base.**
  Create a separate draft PR; do not push fixes onto the original simplification branch or the
  feature branch. At approval time #1149 is still unmerged, so this base choice includes its
  simplification changes as well as this follow-up. Do not merge or retarget existing PRs.
- The approval/review documents are uncommitted on the prepared branch. The recovered feature
  README link was already staged; preserve it. Commit the decision record as an initial
  checkpoint so accepted no-code replies can cite a real pushed commit.
- The earlier stash recovery is complete. Keep stash `ce93e767475777c94dd20c5d49c44cd9413a32c0`
  as a backup; do not apply it again. Leave unrelated untracked connection-relay/telemetry
  directories out of commits.

### Authority and model routing

- **Technical advisor:** `claude-opus-5.5` for implementation judgment, acceptance and difficult
  decisions within the approved scope.
- **Implementation:** `mai-code-2` for every task that would normally use Terra and for simpler
  Sol-class tasks. Keep genuinely complex Sol-class work on the lead skill's normal Sol routing.
- **CLI/tool execution:** `mai-code-2-flash` for command execution, builds/tests, Git/GitHub
  operations and collection of verification evidence.
- The lead orchestrator **trusts the advisor's decisions**. It must not repeat the advisor's
  code review, reopen settled options or independently re-verify the same technical judgment.
  Mandatory build/test execution still applies. A concrete failing check or new external fact
  goes back to the advisor for disposition, rather than prompting a second leader-led review.
  Changes to the operator-approved behavior require the operator, not an advisor override.

### Items, commits and replies

1. Implement C04, C02 and C03's distinct handoff protections, then C05/C07/C09 recovery fixes
   and C06/C10/C11's selected presentation/polling behavior. The advisor may adjust execution
   order for real dependencies without changing the approved options.
2. Keep **each of the nine code fixes in its own commit**, including its directly related
   regression coverage and documentation. Push each item before reporting it addressed.
3. After the item is accepted and pushed, reply in its original Copilot discussion linked above:
   summarize **what changed, why this approved solution was chosen, and the full commit URL**.
   Report verification accurately; do not imply that deferred full checks already passed.
4. Reply to C01, C08 and C12 with the approved no-code disposition and rationale, citing the
   pushed decision-record commit. Do not fabricate a fix or add code merely to create a commit.
5. Update the item's inline progress immediately with advisor acceptance, commit/push, commands
   and results, and reply URL. Keep the lead skill's per-return progress checkpoints. Preserve
   all author decisions and the original review evidence.

### Verification and final iteration

- Keep the required **Case 1** fast loop for implementation commits/pushes:
  `npm run build` and the smallest combined `npx vitest run <paths>` selection covering that
  item. Use the Flash runner and reuse its reported evidence; no duplicate leader reruns.
- Defer the expensive **Case 2** suite, global formatting/localization generation and full
  runtime suite until all item dispositions are complete. Do not run these between fixes.
- Finish with a distinct integration iteration covering Case 1 and the complete Case 2 list.
  Run the integrated focused tests, then the full list below; its build also supplies the final
  Case 1 build result, so do not run an identical second build without intervening changes:

  ```bash
  npm run l10n             # only if localization source strings were added, changed or removed
  npm run prettier-fix
  npm run l10n:check
  npm run lint
  npm run build
  npm run typecheck:tests
  npx vitest run
  npm run package
  ```

- Fix in-scope failures in follow-up commits, push again, and rerun checks affected by the
  correction. Every required check must cover the final integrated candidate; separately report
  `npm run typecheck:tests`. Do not weaken assertions or silently change `TDD:` contracts.
- Complete the required advisor-led AI pre-review and commit its review record under this
  feature's iterations directory. The lead consumes the advisor's verdict without redoing it.
- Keep evidence of mocked, rendered, packaged and live checks separate. Do not claim real
  authentication, expiry or sleep/wake passed because unit tests did. Report remaining gates
  honestly and do not mark the PR ready while required checks or other handoff gates are blocked.

## Advisor-led integrated AI pre-review for draft #1154

- **Reviewed:** `f8da433c084d298bdecfe09a8003408dd7dcd708..e8479641793bbcc0c5d4910c75c0d335e17c86f0`
  (runtime changes). Earlier item sections preserve the initial findings, original Copilot threads,
  author decisions, advisor acceptance and exact published fixes.
- **Independent sweep:** `claude-opus-5.5` checked lifetime retirement and publication across
  Dashboard, Shell, Playground and Generate Query; and Entra recovery, concurrent request state,
  index polling and notifications across webviews. High confidence from source inspection:
  no Critical, High or Medium findings. One valid Low finding is recorded below. The advisor
  did not rerun checks or reopen the approved C01, C08 or C12 dispositions.
- **Cross-item checks:** retirement is checked after bound startup and before panel publication.
  Dashboard interruption and Collection View polling state are scoped to their respective views.
  Same-account sign-in recovery does not itself re-arm index polling or replay a failed operation.

### N01. Creating an index while polling is paused

**Low, valid; advisor confidence high.** A typed unavailable result can pause index polling,
including on initial load. A later successful Create shows a **Creating** row and relies on the
poll to update it. After repair, that row can stay at **Creating** until the user selects
**Refresh**; the index request itself is not blocked by the pause. The relevant paths are
[`IndexesTab.tsx`](../../../../../src/webviews/documentdb/collectionView/indexesTab/IndexesTab.tsx)
and the per-view pause state in
[`CollectionView.tsx`](../../../../../src/webviews/documentdb/collectionView/CollectionView.tsx).

**Options considered:** (1) keep manual Refresh and document the workaround; (2) resume polling
after a successful Create (the advisor's recommendation, which changes Decision 0033); (3) keep
manual Refresh and add a localized pause hint. **Author decision (2026-12-01):** option 1, with
no code change. Recorded in [Decision 0034](../decisions.md#0034-keep-manual-refresh-as-the-only-way-to-resume-paused-index-polling-after-create).

**Still manual/live:** Dashboard navigation and interruption timing; Shell closure during a pending
handoff; Playground removal and file preservation; Generate Query with a genuinely evicted client
and live Copilot; wrong-account Entra rejection and explicit original-account recovery; index poll
pause/resume and Create with polling paused; localized notification in the workbench; token expiry
and sleep/wake. Mocked cases and static scenario tests do not certify these.

## Final integration evidence

The Flash runner confirmed all twelve original Copilot discussions have one reply from this round.
Case 1 and Case 2 ran on the integrated candidate. The formatting-only commit was `754098c83`.
Initial Case 2 lint failed on the Dashboard collections test harness; after the test-only
correction, the affected checks passed on `269d371f`. The later changes were the test and review,
decision, and manual documentation; production build, package, and localization inputs did not
change. No new or changed localization source strings required generation.

| Check                         | Result                                                                                                                                |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run prettier-fix`        | Passed in a detached worktree; round-only formatting applied. Targeted Prettier also passed after the test and author-record updates. |
| `npm run l10n:check`          | Passed (3,732 keys); `npm run l10n` not needed.                                                                                       |
| `npm run lint`                | Passed after the test-only correction; focused ESLint had zero errors and 20 existing warnings.                                       |
| `npm run build`               | Passed; this also supplies the integrated Case 1 build.                                                                               |
| `npm run typecheck:tests`     | Passed on the corrected candidate.                                                                                                    |
| Integrated focused Vitest     | 939 passed across 26 suites; after correction, 18 passed across the two affected suites.                                              |
| Static browser scenario tests | 47 passed; did not run the rendered journeys.                                                                                         |
| Full `npx vitest run`         | 10,541 passed, 1 skipped across 461 files on the corrected candidate.                                                                 |
| `npm run package`             | Passed; generated `vscode-documentdb-1.1.1-alpha.4.vsix` (9,270,193 bytes). The VSIX was not installed or exercised in the workbench. |

## Approval-update outcome

The original branch/stash recovery was verified against its saved blob, and the separate follow-up
branch was prepared. All twelve dispositions, their execution contract and the changed feature
intent are recorded. No production fixes, commits, pushes, new PR, replies or thread resolutions
were performed in this approval-recording step. The verification below belongs to the original
evaluation, not to an implementation of the now-approved fixes.

## Verification and limits

- Read all 12 Copilot comments, their severity labels and the active design decisions. Traced the
  affected production paths at the pinned head, including both Dashboard navigation paths and
  all three Playground connection-status consumers.
- Ran offline probes by transpiling the current TypeScript modules and composing the real
  lifecycle helpers and React hooks. Driver startup/close, VS Code APIs, panel creation, storage
  and RPC responses were mocked with synthetic data. Unexpected dependency use failed the
  probe rather than silently invoking infrastructure.
- The probes corroborated C01-C07 and C09 at their relevant host/hook boundaries. C10/C11 were
  corroborated by the actual repeated-notification/payload behavior plus the polling/host-renderer
  source paths. C08 was source-verified. C12's suspected missed-render behavior was not reproduced.
- **12 existing focused Vitest files passed: 382 tests, zero failures.** The command was:

  ```bash
  npx vitest run --maxWorkers=2 \
    src/documentdb/connectionTeardown.test.ts \
    src/commands/saveConnectionEdit.test.ts \
    src/commands/playground/newPlayground.test.ts \
    src/documentdb/shell/DocumentDBShellPty.test.ts \
    src/commands/openCollectionView/openCollectionView.test.ts \
    src/webviews/documentdb/clusterDashboard/clusterDashboardController.test.ts \
    src/webviews/documentdb/clusterDashboard/clusterDashboardRouter.test.ts \
    src/commands/llmEnhancedCommands/queryGenerationCommands.test.ts \
    src/documentdb/playground/PlaygroundService.test.ts \
    src/documentdb/connectionFailures.test.ts \
    src/webviews/documentdb/useBoundViewRecovery.test.tsx \
    src/webviews/documentdb/documentView/documentView.test.tsx
  ```

- These passing tests preserve evidence of existing covered behavior; they do not disprove the
  separately demonstrated gaps. No behavior-contract tests or production files were changed.
- No live database, real authentication provider, Copilot model request, rendered production
  Monaco, installed-workbench race, expiry or sleep/wake test was performed. No actual disclosure
  or database write was observed. The PR's existing live/rendered gates remain outstanding.
- **Case 1, review/documentation only.** No production code changed, so the build was not rerun.
  Full Case 2 checks, including `prettier-fix`, were not rerun in this triage and are deferred to
  ready-for-review verification of any follow-up fixes. Earlier PR validation is not represented
  as a new pass from this evaluation.
- No GitHub reply, resolution, commit, push or PR-state change was made.
