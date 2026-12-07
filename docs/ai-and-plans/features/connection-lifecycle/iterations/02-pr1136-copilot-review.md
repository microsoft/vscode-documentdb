---
feature: connection-lifecycle
kind: review
status: historical
prs: [1136]
created: 2026-11-29
verified: 2026-11-29
code:
    - src/commands/runBoundNamespaceCommand.ts
    - src/commands/playground/newPlayground.ts
    - src/commands/llmEnhancedCommands/queryGenerationCommands.ts
    - src/documentdb/auth/entraErrors/EntraSignInRequiredErrorExplainer.ts
    - src/services/copilotService.ts
    - src/webviews/documentdb/collectionView/components/queryEditor/QueryEditor.tsx
    - src/webviews/documentdb/collectionView/queryInsights/queryInsightsEventsRouter.ts
---

# PR #1136: Copilot review evaluation

## Scope and verdict

Evaluated [Copilot's review](https://github.com/microsoft/vscode-documentdb/pull/1136#pullrequestreview-6102540168)
against PR head `1e362403bc13fb0c5451cb84b57a458b8fe6c999`. All five Copilot inline threads were
open and not outdated when retrieved on 2026-11-29. Source links below are pinned to that head.
Recommendations are proposals, not operator decisions.

Severity is assessed independently of Copilot: **High** is a plausible cross-identity disclosure;
**Medium** is a concrete write or wrong-target risk with a constrained trigger; **Low** affects
recovery guidance or telemetry. No actual disclosure or database write was observed.

| Item                                                                              | Finding                                         | Verdict   | Severity | Proposed direction                                       |
| --------------------------------------------------------------------------------- | ----------------------------------------------- | --------- | -------- | -------------------------------------------------------- |
| [C01](#c01-create-commands-can-start-after-a-credential-update-latch)             | Create after credential-update latch            | Confirmed | Medium   | Fence the bound command immediately before its operation |
| [C02](#c02-query-generation-can-sample-and-send-the-replacement-identitys-schema) | Replacement schema sent to Copilot              | Confirmed | High     | Bind and cancel the host generation path                 |
| [C03](#c03-playground-handoffs-can-adopt-a-replacement-identity)                  | Playground adopts a replacement identity        | Confirmed | Medium   | Carry and validate the originating binding and pin       |
| [C04](#c04-provider-changes-are-explained-as-expired-sign-in)                     | Provider change reported as expiry              | Confirmed | Low      | Use reason-aware, truthful recovery guidance             |
| [C05](#c05-stage-3-unavailability-is-recorded-as-cancellation)                    | Stage 3 unavailability recorded as cancellation | Confirmed | Low      | Set the bounded outcome before the terminal yield        |

The active [feature intent](../README.md#intent) says open surfaces must not move to a different
identity and saved edits lock old views. C02 and C03 expose gaps between that intent and the code.
The proposals preserve the intent; if a weaker behavior is deliberately chosen instead, the
feature documentation should be corrected to describe it.

## Operator decisions (2026-12-02)

- **C01-C03:** implemented on `feature/connection-lifecycle` by the H pass of the
  [complexity-reduction analysis](./03-complexity-reduction-analysis.md) (WI-H1 to WI-H3) before
  any thread was answered. Each item below records the commit; no separate decision was needed.
- **C04:** operator selected **option 1**. No additional rationale was supplied.
- **C05:** operator selected **option 1**. No additional rationale was supplied.
- **Threads:** reply in each Copilot thread with the outcome and commit, then resolve it.

## C01. Create commands can start after a credential-update latch

**Discussion:** [Copilot comment](https://github.com/microsoft/vscode-documentdb/pull/1136#discussion_r4731072530).

> Create Database and Create Collection pass no confirmation epoch, so a credential-update latch set
> after client resolution can still allow their write to start here. Capture the command epoch and
> check it and the current latch immediately before invoking `operation`, even without a delete
> confirmation. Add a regression that latches the connection between resolution and the callback and
> verifies that no write runs.

**Evidence.** [The bound-command guard](https://github.com/microsoft/vscode-documentdb/blob/1e362403bc13fb0c5451cb84b57a458b8fe6c999/src/commands/runBoundNamespaceCommand.ts#L22)
does nothing when `confirmationEpoch` is absent, as it is for
[Create Database](https://github.com/microsoft/vscode-documentdb/blob/1e362403bc13fb0c5451cb84b57a458b8fe6c999/src/commands/createDatabase/ExecuteStep.ts#L35)
and [Create Collection](https://github.com/microsoft/vscode-documentdb/blob/1e362403bc13fb0c5451cb84b57a458b8fe6c999/src/commands/createCollection/ExecuteStep.ts#L26).
After awaiting resolution, [runWithClient](https://github.com/microsoft/vscode-documentdb/blob/1e362403bc13fb0c5451cb84b57a458b8fe6c999/src/documentdb/runWithClient.ts#L43)
invokes the callback without another latch check. A saved edit
[sets the latch before writing settings](https://github.com/microsoft/vscode-documentdb/blob/1e362403bc13fb0c5451cb84b57a458b8fe6c999/src/commands/saveConnectionEdit.ts#L58).
The create methods then call the driver without their own latch check.

In a controlled microtask probe using the actual cached-client resolution and command wrappers,
the final resolution check completed, the update latch was set, and the create callback still ran.
The same schedule with a confirmation epoch stopped it. The client and write were mocked: a real
driver write could succeed or fail, and no database was modified.

**Options.**

1. **Recommended:** capture an operation epoch and check the current latch and epoch in the bound
   helper immediately before calling the operation. Keep the existing, separate delete-confirmation
   epoch semantics. **Pros:** closes the demonstrated boundary for both creates and shared bound
   reads; keeps stale delete confirmations cancelled. **Cons:** a concurrent lifecycle change can
   cancel an operation that the user must retry.
2. Check only whether the latch is currently set. **Pros:** smaller change. **Cons:** misses a
   latch that was set and cleared while client resolution was pending.
3. Add a universal fence to `runWithClient`. **Pros:** one shared enforcement point. **Cons:** affects
   unrelated consumers and their existing lifecycle semantics; broader than this finding.

**Why option 1:** it fences the last synchronous point before the driver call without changing
unbound tree commands or claiming to cancel writes already in flight.

**Acceptance:** both bound create commands must perform no write when a latch is set after
resolution; a latch cleared before the callback must also invalidate that attempt. Normal creates
and stale delete-confirmation behavior must remain intact, with appropriate unavailable or
cancellation feedback.

**Done (2026-11-30), commit [`95cd11d0`](https://github.com/microsoft/vscode-documentdb/commit/95cd11d0ad6249f16b8ea284a9236ca7379761ec)
(WI-H1):** the shared binding check now runs after client resolution, at the last synchronous
point before the operation callback, so Create Database and Create Collection are fenced without a
confirmation epoch. Nine regressions in `runBoundNamespaceCommand.test.ts` cover stale creates,
temporary holds, permanent retirement, same-account replacement and stale delete confirmation.

## C02. Query generation can sample and send the replacement identity's schema

**Discussion:** [Copilot comment](https://github.com/microsoft/vscode-documentdb/pull/1136#discussion_r4731072559).

> If a saved connection is edited and reconnected during Copilot availability lookup, this old
> view's request can sample the replacement identity and send its schema to Copilot; discarding the
> reply does not stop that access. Pass the originating session binding and cancellation through the
> host generation path, and validate them before sampling or sending the prompt. Preserve
> sampling-error causes and handle typed unavailable responses so authentication failures also
> reach the recovery dialog.

**Evidence.** [QueryEditor](https://github.com/microsoft/vscode-documentdb/blob/1e362403bc13fb0c5451cb84b57a458b8fe6c999/src/webviews/documentdb/collectionView/components/queryEditor/QueryEditor.tsx#L478)
aborts only locally and discards a late response. Its
[host procedure](https://github.com/microsoft/vscode-documentdb/blob/1e362403bc13fb0c5451cb84b57a458b8fe6c999/src/webviews/documentdb/collectionView/collectionViewRouter.ts#L497)
passes a cluster ID, not the originating session binding. After awaiting availability,
[generation looks up the current client, samples documents and sends the inferred schema](https://github.com/microsoft/vscode-documentdb/blob/1e362403bc13fb0c5451cb84b57a458b8fe6c999/src/commands/llmEnhancedCommands/queryGenerationCommands.ts#L176).
Its sampling catch creates a new error without `cause`, and the procedure does not return the
typed unavailable response consumed by the recovery dialog. The
[Copilot service](https://github.com/microsoft/vscode-documentdb/blob/1e362403bc13fb0c5451cb84b57a458b8fe6c999/src/services/copilotService.ts#L203)
also awaits model selection after the generator calls it, so a check only at that call boundary
does not cover a later lifecycle change before the actual model request.

A synthetic probe paused the availability lookup, replaced identity A with B, and observed B's
schema in the messages passed to a fake Copilot service, with no abort signal. A second probe
confirmed that a sampling failure lost its cause. A model-selection probe showed that a pre-call
check can miss invalidation before `sendRequest` when the abort signal has not arrived. The schema
inference sends field names, types and structure, not the sampled field values; nevertheless, it can
disclose B's schema and database/collection names to Copilot from a view belonging to A. No real
model or database was used.

**Options.**

1. **Recommended:** resolve the originating `ClusterSession` in the host, carry its binding and
   operation epoch through sampling, propagate the webview abort signal to the host and Copilot,
   and recheck availability after awaited work and immediately before sampling and the actual
   model request, including after model selection. A host-side lifecycle fence or abort must cover
   that interval; a delayed webview abort alone is insufficient. Preserve error causes, map
   classified connection failures to the existing typed unavailable response, and let the webview
   show that response. **Pros:** protects the identity boundary and restores actionable recovery.
   **Cons:** touches the host procedure, generator and webview; cancellation cannot retract a
   request already sent.
2. Abort locally or only discard the reply. **Pros:** simple and prevents stale UI updates.
   **Cons:** does not stop the host from sampling or sending the replacement schema.
3. Temporarily disable AI generation in retained views. **Pros:** fail-closed mitigation.
   **Cons:** removes useful functionality rather than repairing the binding.

**Why option 1:** the guard must be on the side that reads and sends data; a UI-only guard is too
late. Use the existing host-only session and cancellation mechanisms rather than transmitting a
fingerprint or credentials to the webview.

**Acceptance:** pause availability, sampling and model selection independently, then edit/reconnect
or abort; no replacement client is sampled and no model request starts after invalidation. A
sampling authentication failure retains its cause, reaches the unavailable dialog, and
cancellation remains cancellation. Cancellation of a request already started is best effort.

**Done (2026-11-30), commit [`54e89081`](https://github.com/microsoft/vscode-documentdb/commit/54e890813f08e7cf015116a430bc5da18e60ae4a)
(WI-H2):** query generation now carries the originating `ConnectionBinding` and the request's
`AbortSignal` from the Query Editor. Every schema sample is fenced against the captured origin, and
cancellation reaches the existing post-model-selection send fence. Sampling errors keep their
cause, and typed unavailable responses cross the telemetry wrapper and reach the Query Editor's
unavailable dialog. Twenty-four new effect cases include same-account replacement, stale
sampling, zero sends after selection and ignored-abort replies.

## C03. Playground handoffs can adopt a replacement identity

**Discussion:** [Copilot comment](https://github.com/microsoft/vscode-documentdb/pull/1136#discussion_r4731072567).

> This captures the current host identity only after document-opening awaits, so an edit and
> reconnect during the hand-off can silently bind the new Playground to a replacement connection.
> A retained Shell's Playground link also carries no originating fingerprint and can bind to the
> edited identity. Pass the originating fingerprint and Entra pin through both hand-offs and
> preserve or reject that binding rather than recapturing the current host identity.

**Evidence.** [New Playground](https://github.com/microsoft/vscode-documentdb/blob/1e362403bc13fb0c5451cb84b57a458b8fe6c999/src/commands/playground/newPlayground.ts#L142)
awaits document creation and display before
[capturing the current host binding](https://github.com/microsoft/vscode-documentdb/blob/1e362403bc13fb0c5451cb84b57a458b8fe6c999/src/documentdb/playground/PlaygroundService.ts#L169).
The [Collection View handoff](https://github.com/microsoft/vscode-documentdb/blob/1e362403bc13fb0c5451cb84b57a458b8fe6c999/src/webviews/documentdb/collectionView/collectionViewRouter.ts#L637)
checks its session before calling the command but does not pass its binding. The
[index drawer](https://github.com/microsoft/vscode-documentdb/blob/1e362403bc13fb0c5451cb84b57a458b8fe6c999/src/webviews/documentdb/collectionView/indexesTab/indexViewRouter.ts#L335)
does the same. A [Shell link](https://github.com/microsoft/vscode-documentdb/blob/1e362403bc13fb0c5451cb84b57a458b8fe6c999/src/documentdb/shell/ShellTerminalLinkProvider.ts#L310)
carries the cluster and namespace, not the Shell's fingerprint or pin, and remains available in
terminal scrollback.

In a synthetic probe, an A-origin handoff paused during document creation, the host changed to B,
and the real Playground binding service captured B's fingerprint and Entra identity. A retained,
uninitialized Shell link also invoked the command without either identity field. Opening the
Playground does not execute its contents automatically; the risk is a later user-run operation,
including an index-creation command prepared by the index drawer, targeting B.

**Options.**

1. **Recommended:** carry the originating host-only binding and Entra pin from Collection View,
   the index drawer and Shell; revalidate after document-opening awaits, and preserve the original
   binding or leave the document unbound with actionable feedback. Also capture the intended
   binding before awaits on the tree entry path when one exists. **Pros:** avoids silent rebinding
   while retaining navigation and user content. **Cons:** needs a safe policy for a Shell or tree
   selection that has no verified origin binding.
2. Pass only fingerprint and pin. **Pros:** smaller and prevents switching to a different
   fingerprint. **Cons:** a password-only saved edit can keep the same fingerprint; saved-view
   retirement is [generation-based](https://github.com/microsoft/vscode-documentdb/blob/1e362403bc13fb0c5451cb84b57a458b8fe6c999/src/documentdb/connectionBindingRetirement.ts#L8),
   so fingerprint equality alone cannot establish that the originating view is still valid.
3. Disable these handoffs. **Pros:** simple fail-closed behavior. **Cons:** loses normal
   cross-feature navigation.

**Why option 1:** it preserves the source's identity and the saved-edit retirement rule, not just
the current account name. Keep the pin and fingerprint in the extension host, and distinguish a
retired saved edit from an ordinary same-identity client replacement. An anonymous diagnostic
Shell must not silently acquire saved authentication through this handoff.

**Acceptance:** cover Collection View, index drawer, tree and retained Shell handoffs; edit and
reconnect during document opening; test both different identities and password-only edits with an
unchanged fingerprint. Missing origin identity must not silently adopt a later identity, while
ordinary same-identity recovery and explicit re-pick remain usable.

**Done (2026-11-30), commit [`c640d447`](https://github.com/microsoft/vscode-documentdb/commit/c640d447d15ddb68dec82f62517880cb3bd5c51e)
(WI-H3):** every Playground hand-off now passes a required `PlaygroundHandoffOrigin`: the
originating binding and Entra pin; a retained Shell's fingerprint, pin and disconnect revision; or
the saved tree epoch. After the document opens, that origin is validated rather than recapturing
the current host identity. A stale origin leaves the Playground unbound and asks the user to
re-pick its connection. Tests cover Collection View, the index drawer, the tree and retained
Shell links.

## C04. Provider changes are explained as expired sign-in

**Discussion:** [Copilot comment](https://github.com/microsoft/vscode-documentdb/pull/1136#discussion_r4731072583).

> `EntraSignInRequiredError` also represents a changed Azure cloud or sign-in provider, so this
> message can incorrectly claim expiry and recommend sign-in that cannot succeed with the pinned
> provider. Inspect the error's `reason`, including through causes, and direct `providerChanged`
> users to restore the original settings; use neutral wording for a missing session. Update the
> message expectations and localization too.

**Evidence.** The
[auth handler](https://github.com/microsoft/vscode-documentdb/blob/1e362403bc13fb0c5451cb84b57a458b8fe6c999/src/documentdb/auth/MicrosoftEntraIDAuthHandler.ts#L39)
uses `providerChanged` for cloud, authority or provider changes and `noSession` for a missing
session. The [explainer](https://github.com/microsoft/vscode-documentdb/blob/1e362403bc13fb0c5451cb84b57a458b8fe6c999/src/documentdb/auth/entraErrors/EntraSignInRequiredErrorExplainer.ts#L24)
ignores the reason and always says the sign-in expired. Its
[existing test](https://github.com/microsoft/vscode-documentdb/blob/1e362403bc13fb0c5451cb84b57a458b8fe6c999/src/documentdb/auth/entraErrors/EntraSignInRequiredErrorExplainer.test.ts#L15)
explicitly expects that wording for a wrapped `providerChanged` error; a synthetic probe produced
the same result. [Retry sign-in](https://github.com/microsoft/vscode-documentdb/blob/1e362403bc13fb0c5451cb84b57a458b8fe6c999/src/commands/signInAgain/signInAgain.ts#L246)
already has a specific restore-settings message for a directly recognized provider change.

**Scope caveat:** the [worker protocol](https://github.com/microsoft/vscode-documentdb/blob/1e362403bc13fb0c5451cb84b57a458b8fe6c999/src/documentdb/playground/workerTypes.ts#L67)
collapses sign-in causes into `signInRequired`, and the relay
[reconstructs it as `noSession`](https://github.com/microsoft/vscode-documentdb/blob/1e362403bc13fb0c5451cb84b57a458b8fe6c999/src/documentdb/auth/WorkerTokenRelay.ts#L40).
Shell and Playground also have their own expiry wording. A change to the explainer alone cannot
identify provider changes on those paths.

**Options.**

1. **Recommended:** explain a known `providerChanged` reason with restore-original-settings
   guidance; use neutral wording for `noSession` or missing/reconstructed reasons, retaining
   cycle-safe cause and per-server traversal. Make the worker-facing generic sign-in wording
   neutral as well. **Pros:** removes the false expiry claim without changing the worker protocol;
   reuses the established tree recovery guidance. **Cons:** a worker error whose reason was lost
   cannot give provider-specific advice.
2. Also preserve a bounded provider-change subreason across the worker relay and its recovery
   surfaces. **Pros:** specific guidance is possible in Shell and Playground too. **Cons:** a wider
   host/worker protocol and test change; the existing broad sign-in recovery behavior must remain
   compatible.
3. Use one neutral message everywhere. **Pros:** smallest truthful change. **Cons:** omits the
   actionable restore-settings instruction even when the real reason is known.

**Why option 1:** it fixes the reviewed host explanation and avoids making a false claim on the
lossy worker paths; option 2 is warranted only if precise worker-specific guidance is required.

**Acceptance:** test both reasons through direct, nested and driver per-server errors, plus a
name-only reconstructed error and cyclic causes. Update affected message expectations and
localization; preserve the pinned account and do not infer expiry from a missing session.

**Done (2026-12-02), commit [`f8a6ece4`](https://github.com/microsoft/vscode-documentdb/commit/f8a6ece47ef8eb7622ffd68e386077776432b904):**
the explainer now reads the error's `reason` while walking causes and driver per-server errors.
`providerChanged` gets restore-original-settings guidance for
`microsoft-sovereign-cloud.environment`. `noSession`, or a reconstructed error without a reason,
gets neutral wording: "Microsoft sign-in is required for this connection. Sign in again to
continue." The Shell and Playground messages for the collapsed worker `signInRequired` reason no
longer claim expiry. The worker protocol is unchanged, as option 1 specifies. New explainer cases
cover a nested provider change, a missing session, a name-only reconstructed error and a provider
change inside the driver's per-server errors. Localization was regenerated. Focused run: 206 tests
in three files passed; `npm run build` passed.

## C05. Stage 3 unavailability is recorded as cancellation

**Discussion:** [Copilot comment](https://github.com/microsoft/vscode-documentdb/pull/1136#discussion_r4731072594).

> When Stage 3 ends with `ConnectionUnavailableError` without an abort, this return leaves the
> completion outcome at `cancel`, incorrectly reporting `aborted='true'` and losing the failure
> reason. Set the error outcome and bounded `unavailableReason` before yielding, since the
> subscriber may immediately unsubscribe. Preserve the cancellation outcome if the request was
> already aborted.

**Evidence.** The [stream generator](https://github.com/microsoft/vscode-documentdb/blob/1e362403bc13fb0c5451cb84b57a458b8fe6c999/src/webviews/documentdb/collectionView/queryInsights/queryInsightsEventsRouter.ts#L151)
defaults `outcome` to `cancel`; its
[unavailable catch](https://github.com/microsoft/vscode-documentdb/blob/1e362403bc13fb0c5451cb84b57a458b8fe6c999/src/webviews/documentdb/collectionView/queryInsights/queryInsightsEventsRouter.ts#L598)
yields and returns without changing it or recording the reason. The completion event therefore
sets `aborted='true'`. The [subscriber](https://github.com/microsoft/vscode-documentdb/blob/1e362403bc13fb0c5451cb84b57a458b8fe6c999/src/webviews/documentdb/collectionView/queryInsightsTab/QueryInsightsTab.tsx#L616)
shows the unavailable state, whose effect can unsubscribe.

A controlled generator probe injected `credentialsChanged` without an abort, consumed the
unavailable event and immediately closed the iterator. It observed `outcome=cancel`,
`aborted=true` and no `unavailableReason`. This is a telemetry error, not evidence of a failed
recovery dialog.

**Related edge found during verification:** the generator also sets `success` only _after_
yielding `complete`. Immediate iterator closure after that event likewise recorded cancellation
in the probe. This is the same terminal-yield ordering problem, not another Copilot thread.

**Options.**

1. **Recommended:** if not already aborted, set `outcome=error` and the bounded unavailable
   reason before yielding `unavailable`; retain `cancel` for an already-aborted request. Set
   `success` before yielding `complete`, after the existing abort check. **Pros:** correct even
   when the consumer immediately stops; preserves the UI event and cancellation semantics.
   **Cons:** changes the dedicated completion event's classifications.
2. Record the outcome after the yield. **Pros:** minimal apparent change. **Cons:** iterator
   closure can skip the assignment, so the defect remains.
3. Keep all early exits as cancellations. **Pros:** no telemetry changes. **Cons:** failures and
   completed streams are counted as user aborts.

**Why option 1:** terminal outcomes must be determined before control is returned to the
subscriber. Record only the existing bounded reason, not error text or connection identifiers.

**Acceptance:** immediate unsubscribe after an unavailable event records `error`, `aborted=false`
and the reason; an already-aborted request stays `cancel`; immediate unsubscribe after a complete
event records `success`. Check the dedicated completion event separately from the outer RPC event.

**Done (2026-12-02), commit [`bd7cbee1`](https://github.com/microsoft/vscode-documentdb/commit/bd7cbee1651fc5466e4362e562214f72c8434c86):**
when Stage 3 ends with `ConnectionUnavailableError` and the request was not already aborted, it
now sets `outcome=error` and the bounded `unavailableReason` before yielding the `unavailable`
event. `outcome=success` is set before `complete` is yielded, which also fixes the related edge
found during verification. A request that was already aborted stays `cancel`. A new
`queryInsightsEventsRouter.test.ts` stops the subscription immediately after each terminal event
and checks the dedicated completion event. Without the fix, the unavailable case and the complete
case fail. `npm run build` passed.

## Verification and limits

- Read all five threads and traced their production call paths at the stated head. Controlled
  probes transpiled the current TypeScript with mocked clients, VS Code APIs and model responses;
  they exercised the interleavings described above without network or database access.
- Five existing focused Vitest files passed: **84 tests**. The existing same-fingerprint
  retirement test passed separately (**1 passed, 97 skipped**). These passing tests do not cover
  the demonstrated gaps.
- No live VS Code, database or Copilot end-to-end reproduction was performed; timing and
  external effects in a real installation remain to be verified.
- No implementation, GitHub reply, thread resolution, commit or push was made.
