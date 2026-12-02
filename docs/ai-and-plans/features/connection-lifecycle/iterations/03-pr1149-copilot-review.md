---
feature: connection-lifecycle
kind: review
status: historical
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

On 2026-12-01 the operator approved nine fixes and three no-code dispositions for
[draft #1154](https://github.com/microsoft/vscode-documentdb/pull/1154).
[Decision 0033](../decisions.md#0033-approve-the-pr1149-review-dispositions-with-explicit-complexity-tradeoffs)
accepted the recommendations **except C01, C06, C08 and C10**. Each finding below pairs the
evidence at the reviewed head with the choice actually made, the pushed commit and the reply.
The [unabridged ledger at `01590e0`](https://github.com/microsoft/vscode-documentdb/blob/01590e0617e3dcf70cb237acab3fd880ca908162/docs/ai-and-plans/features/connection-lifecycle/iterations/03-pr1149-copilot-review.md)
preserves the original alternatives, acceptance criteria, run instructions and per-item checks.
Neither the rejected proposals nor this historical ledger are a current product specification.

## Scope and verdict

Two reads confirmed [Copilot's review](https://github.com/microsoft/vscode-documentdb/pull/1149#pullrequestreview-6128681886)
of draft #1149 at `f8da433c084d298bdecfe09a8003408dd7dcd708`: local HEAD matched and all 12
threads were current and unresolved. Following the [previous evaluation](./02-pr1136-copilot-review.md),
the lead assessed 11 confirmed findings and one optional refactor. Ratings below are **Copilot →
assessment**: four High, seven Medium and one Low became one High, six Medium, four Low and one
optional. Only C04 demonstrated a live surface bound to a different identity.

[Decisions 0030–0032](../decisions.md#0030-offer-disconnect-and-update-performing-the-ordinary-disconnect-flow-before-editing)
were the baseline. Decision 0033 qualified teardown success for a concurrent edit (C01) and
copy-only retention for local Collection query text (C08); it did not approve a general lease
framework or relax database-operation guards.

## C01. Editing can start before teardown finishes or after it fails

[Discussion](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4752057973) · High → Medium.
[Teardown](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/documentdb/connectionTeardown.ts#L173)
sets the latch and [deletes the cached client](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/documentdb/ClustersClient.ts#L1274)
before close settles. A **second** edit passed [preflight](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/documentdb/connectionTeardown.ts#L66)
and the [save guard](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/commands/saveConnectionEdit.ts#L34)
against mocked storage while close was pending; another check still passed after rejection.
The [ordering test](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/documentdb/connectionTeardown.test.ts#L619)
covered the initiating command, which still waits for its own teardown. No database write was shown.

**Option 3, no fix:** keep the latch/idle check. The operator's reason: “this is an edge case, and
option 1 adds a lot of complexity.” The review recommended tracking actual teardown completion
through success **and** failure; tracking only pending close would miss the latter. Neither was
implemented or tested as a fix. [Decision checkpoint `1b98521`](https://github.com/microsoft/vscode-documentdb/commit/1b985210362510facc41862314b712b785161fae)
· [reply](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4757117308).

## C02. Idle edits do not retire pending Playground origins

[Discussion](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4752058063) · High → Medium.
The probe paused a [tree handoff](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/commands/playground/newPlayground.ts#L41),
evicted the last client on credential rejection, then used the [idle preflight](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/documentdb/connectionTeardown.ts#L73)
and [save helper](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/commands/saveConnectionEdit.ts#L34).
A password-only edit preserved the [fingerprint](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/documentdb/connectionFingerprint.ts#L18);
the [resumed handoff](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/commands/playground/newPlayground.ts#L169)
bound the document but did not run it.

**Option 1:** retire the prior lifetime at the common edit boundary, after acquiring the update
latch and before storage changes, even when idle. No registry of pending handoffs or C01
completion tracking. Earlier Disconnect keeps its reason; eviction alone does not retire.
[Fix `d0132088`](https://github.com/microsoft/vscode-documentdb/commit/d0132088cbcf21ee56333c9668197c8d1409a076):
two new cases pin retirement order without weakening Disconnect-before-prompt; 105 tests passed.
[Reply](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4757355849).

## C03. Closing a Shell does not invalidate its captured handoff origin

[Discussion](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4752058111) · High → Medium.
After [PTY close](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/documentdb/shell/DocumentDBShellPty.ts#L253)
unregistered the Shell, a probe could still obtain a [new origin and a current captured callback](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/documentdb/shell/DocumentDBShellPty.ts#L329).
Later teardown could not reach that Shell. The [consumer](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/commands/playground/newPlayground.ts#L182)
still checked fingerprint; this was stale authority within a matching identity, not arbitrary substitution.

**Option 1:** check closure at origin creation **and** in the captured callback, rather than
treating close as Disconnect. An interrupted handoff can keep its text without binding; normal
Disconnect/authentication behavior is unchanged. [Fix `2e01db69`](https://github.com/microsoft/vscode-documentdb/commit/2e01db6951268337eb3804424bf82b36f2d9f320):
one regression exercised both lookups and the callback; 208 tests passed. [Reply](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4757418958).

## C04. Dashboard navigation can create a session for a replacement identity

[Discussion](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4752058182) · High → High.
Both [row actions](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/webviews/documentdb/clusterDashboard/clusterDashboardController.ts#L281)
and the [toolbar](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/webviews/documentdb/clusterDashboard/clusterDashboardRouter.ts#L505)
checked but did not pass the source binding to the [opener](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/commands/openCollectionView/openCollectionView.ts#L40).
The probe held [client acquisition](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/documentdb/ClustersClient.ts#L1000)
across teardown/reconnect: [session creation](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/documentdb/ClusterSession.ts#L804)
opened a live view for a **different fingerprint** although the Dashboard was retired. Startup and
panel were mocked; no database read was needed to show the wrong binding.

**Option 1:** carry the originating binding through bound-client resolution and check it immediately
before panel publication for Open Collection, Manage Indexes and toolbar navigation. Checking
after the opener returns is too late. Reject retirement/change/cancellation and close the unpublished
session; allow physical-client replacement within the same live identity. Ordinary tree/deep-link
opens remain separate. [Fix `5e39ca70`](https://github.com/microsoft/vscode-documentdb/commit/5e39ca709a59728ef89395bef9575ac9cfbc7f2b):
15 cases added, 319 tests passed. [Reply](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4757276509).

## C05. Query generation cannot be the first operation to recover an evicted client

[Discussion](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4752058252) · Medium → Medium.
[Generate Query](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/commands/llmEnhancedCommands/queryGenerationCommands.ts#L179)
called the [full guard](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/webviews/documentdb/boundViewOperations.ts#L13)
too early. With an unretired binding and empty cache, the probe counted **zero** resolution
attempts; the [existing replacement test](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/commands/llmEnhancedCommands/queryGenerationCommands.test.ts#L120)
started with a cached replacement.

**Option 1:** check cancellation first, resolve the bound client, then validate lifetime/identity
before sampling or sending. Do not weaken the shared guard or require a separate tree action.
An unavailable-Copilot notice can precede a stale-binding error; neither path sends a request.
[Fix `94d6287e`](https://github.com/microsoft/vscode-documentdb/commit/94d6287e93d193e40e8fae2419eb7baf26e4e8e0):
four regressions added, 18 tests passed. [Reply](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4757492585).

## C06. Removed Playground connections are presented as connected

[Discussion](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4752058319) · Medium → Low.
The [predicate](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/documentdb/playground/PlaygroundService.ts#L320)
missed `connectionRemoved`; a probe saw a connected [status bar](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/documentdb/playground/PlaygroundService.ts#L423).
[CodeLens](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/documentdb/playground/PlaygroundCodeLensProvider.ts#L84)
and the [information action](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/commands/playground/connectDatabase.ts#L35)
used the same distinction. Misleading presentation did not authorize execution.

**Option 2 direction, not recommended option 1:** the operator preferred clearing the selected
binding and reusing **Connect** because it was simpler than retaining the target and adding shared
reason-aware wording. Successful connection/folder removal clears matching selections and remembered
bindings **after** storage deletion, preserving file text. Ordinary Disconnect and cancelled or
failed removal keep the selection. [Fix `eb57981f`](https://github.com/microsoft/vscode-documentdb/commit/eb57981f01ea3d06d9dfc559cf298ecfaad68844):
two regressions plus negative assertions, 126 tests passed. [Reply](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4757815667).

## C07. A rejected Entra account is mistaken for a permanently ended binding

[Discussion](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4752058391) · Medium → Medium.
The [token callback](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/documentdb/auth/MicrosoftEntraIDAuthHandler.ts#L244)
correctly rejected a different account. The [classifier](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/documentdb/connectionFailures.ts#L98)
mapped the mismatch to `identityChanged`; [runWithClient](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/documentdb/runWithClient.ts#L19)
carried that [terminal reason](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/webviews/_integration/connectionUnavailable.ts#L20)
to the hook. Even a same-fingerprint replacement could not unblock the synthetic client's view.

**Option 1:** classify the rejected account as `signInRequired`, keeping the original pin and
explicit same-account replacement path. Actual incompatible bindings remain terminal; the wrong
account is never used and no operation replays. No new protocol reason or blanket recovery for
`identityChanged`. [Fix `82723db3`](https://github.com/microsoft/vscode-documentdb/commit/82723db379c3bc89c5d499083b3623d57757593d):
mocked host recovery and updated classifier/telemetry expectations, 253 tests passed; not live Entra.
[Reply](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4757586804).

## C08. Retained Collection queries remain editable after notice dismissal

[Discussion](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4752058453) · Medium → Low.
After dismissing the [Collection View notice](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/webviews/documentdb/collectionView/CollectionView.tsx#L818),
[Monaco](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/webviews/documentdb/collectionView/components/queryEditor/QueryEditor.tsx#L274),
[Clear Query](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/webviews/documentdb/collectionView/components/queryEditor/QueryEditor.tsx#L688)
and [Skip/Limit](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/webviews/documentdb/collectionView/components/queryEditor/QueryEditor.tsx#L817)
could change retained local values. Source trace only; no database submission or rendered Monaco test.

**Won't fix:** the operator considered the overlay sufficient notice that the connection was
disabled; choosing to edit local query text after dismissal was the user's responsibility.
The proposed read-only/mutation gates were **not** required. The overlay, database/lifetime
guards and Document View's read-only/dirty protection were unchanged. No code or new tests.
[Decision checkpoint `1b98521`](https://github.com/microsoft/vscode-documentdb/commit/1b985210362510facc41862314b712b785161fae)
· [reply](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4757120247).

## C09. A recoverable failure can leave an independent Dashboard read loading forever

[Discussion](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4752058526) · Medium → Medium.
A recoverable [storage failure](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/webviews/documentdb/clusterDashboard/ClusterDashboard.tsx#L218)
advanced the [view revision](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/webviews/documentdb/useBoundViewRecovery.ts#L75).
The [collections hook](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/webviews/documentdb/clusterDashboard/components/useDatabaseCollections.ts#L81)
dropped its reply but did not settle the request. The React probe found [loading](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/webviews/documentdb/clusterDashboard/components/useDatabaseCollections.ts#L131)
true with no interruption or submission block; [Refresh](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/webviews/documentdb/clusterDashboard/ClusterDashboard.tsx#L831)
stayed disabled.

**Option 1:** settle only the invalidated current read as interrupted; retain existing rows and
enable manual Refresh. Do not settle a newer key, redesign view-wide invalidation or retry in
the background. Review caught a same-key return-navigation defect; the first run also exposed
an unstable mock. [Fix `0b81b831`](https://github.com/microsoft/vscode-documentdb/commit/0b81b83199ef0f7f47ae49cdf3ebf9241b65960a):
five cases added, 14 tests passed. [Reply](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4757735541).
[Integration correction `269d371f`](https://github.com/microsoft/vscode-documentdb/commit/269d371f7bda21aa828ecd5bf3cee9938c02619b)
used stable ref objects in the test for React Compiler lint; no runtime or assertion change.

## C10. Index build polling can repeat recoverable-error notifications

[Discussion](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4752058577) · Medium → Low.
The [poll](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/webviews/documentdb/collectionView/indexesTab/IndexesTab.tsx#L451)
re-armed while a row was building. Typed [index refresh failures](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/webviews/documentdb/collectionView/indexesTab/IndexesTab.tsx#L289)
always reached the [recoverable notification path](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/webviews/documentdb/useBoundViewRecovery.ts#L73).
Three hook callbacks gave three notifications. Source tracing established one per failed cycle
(five-second delay **plus request time**), not a rendered timer measurement.

**Option 2, not recommended option 1:** stop polling on the first recoverable failure rather
than extending callbacks to distinguish foreground/background errors. Repair, sign-in or switching
tabs must not restart that table. Only a **successful explicit Refresh** may resume polling if a
row is still building. Failed Refresh leaves it paused; terminal teardown still blocks submission.
Review found the pause initially lost on remount. [Fix `700c6d1f`](https://github.com/microsoft/vscode-documentdb/commit/700c6d1f91960a4a4f17f3e19ad7d5c287192256):
five fake-timer regressions passed, including remount. [Reply](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4757984995).

## C11. Recovery notifications display an internal reason and omit the title

[Discussion](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4752058652) · Medium → Low.
The [hook](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/webviews/documentdb/useBoundViewRecovery.ts#L87)
sent `failure.detail` and `failure.reason`; the [host](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/webviews/_integration/appRouter.ts#L249)
appended the raw category (e.g. `signInRequired`) in parentheses, omitting the localized title.
The prior exact-payload test asserted that behavior; the token was an enum, not a credential.

**Option 1:** send the localized title as `message` and detail as `cause` through the existing
non-modal contract. No shared formatter or localization-source change; terminal/close behavior
stayed intact. [Fix `dc4a95b7`](https://github.com/microsoft/vscode-documentdb/commit/dc4a95b7d2b0c07521354dde51d6572a9f14bb61):
all five recoverable reasons covered, 35 focused and 47 static scenario tests passed. Neither a
rendered journey nor a workbench toast was tested. [Reply](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4758052211).

## C12. Persistent retained state would clarify rendering, but no rendering defect was demonstrated

[Discussion](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4752058722) · Low (optional) → optional.
[Document View](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/webviews/documentdb/documentView/documentView.tsx#L448)
read a ref during render. The [terminal transition](https://github.com/microsoft/vscode-documentdb/blob/f8da433c084d298bdecfe09a8003408dd7dcd708/src/webviews/documentdb/useBoundViewRecovery.ts#L75)
also set notice state; dismissal changed state again without clearing the ref. A React probe
observed editable → disabled/read-only → still disabled/read-only. It did not render production Monaco.

**Option 1, no standalone refactor:** keep terminal/dismissal coverage and the implicit render
dependency. Separate persistent render state plus synchronous guard ref (option 2) might clarify
the code, but no failing behavior warranted the extra synchronization. No code or new tests.
[Decision checkpoint `1b98521`](https://github.com/microsoft/vscode-documentdb/commit/1b985210362510facc41862314b712b785161fae)
· [reply](https://github.com/microsoft/vscode-documentdb/pull/1149#discussion_r4757120153).

## Approved execution handoff

### Branch and pull request

The operator chose a **separate draft**, `dev/tnaum/connection-lifecycle-pr1149-review-fixes` →
`feature/connection-lifecycle`, starting at the reviewed #1149 head. Because #1149 was unmerged,
that base included the simplification in #1154. No merge, retarget or push onto either original
branch was authorized.

### Authority and model routing

`claude-opus-5.5` owned technical judgment and acceptance within scope; the lead reused it rather
than repeating reviews. New failures went back to the advisor; only the operator could change an
approved behavior. `gpt-6.1-sol` handled C04's cross-module publication race; `mai-code-2` handled
the other eight fixes (Terra-class and simpler Sol work); `mai-code-2-flash` ran commands and checks.

### Items, commits and replies

The decision checkpoint was pushed after a passing build. Each accepted fix had its own commit,
regression coverage, advisor acceptance, push and original-thread reply explaining the choice
with its commit URL. The three no-code replies cited the decision checkpoint instead. The Flash
runner counted one reply from this round in each of the 12 original threads; a reply is not a resolution.

### Verification and final iteration

Case 1 was `npm run build` plus focused Vitest for each fix (results above). Formatting,
localization checks, full tests and packaging were reserved for the integrated candidate. Its
build also counted for final Case 1. The separate advisor sweep, final checks and remaining live
gates follow; a passing package was not authorization to mark the PR ready.

## Advisor-led integrated AI pre-review for draft #1154

`claude-opus-5.5` independently swept `f8da433c084d298bdecfe09a8003408dd7dcd708..e8479641793bbcc0c5d4910c75c0d335e17c86f0`
for runtime interactions. It checked retirement after bound startup and before publication,
Shell/Playground origins, query generation, Entra recovery, concurrent Dashboard reads and
per-view polling/notification state. Same-account sign-in neither re-armed polling nor replayed
work. **No Critical, High or Medium; one valid Low (N01)**, high confidence from source. The
advisor did not rerun checks or reopen C01/C08/C12.

### N01. Creating an index while polling is paused

A typed unavailable result, even on initial load, can pause polling in
[IndexesTab](../../../../../src/webviews/documentdb/collectionView/indexesTab/IndexesTab.tsx);
[CollectionView](../../../../../src/webviews/documentdb/collectionView/CollectionView.tsx) retains
the pause. Create may succeed after repair while its row stays **Creating**. **Operator decision
(2026-12-01), option 1:** keep manual Refresh and document the workaround. Select **Refresh** for
current status; a successful refresh may resume polling if a build is active. The operator did
**not** select automatic resume after successful Create (the advisor's recommendation) or a localized
pause hint. [Decision 0034](../decisions.md#0034-keep-manual-refresh-as-the-only-way-to-resume-paused-index-polling-after-create)
made no runtime change or exception to C10.

## Final integration evidence

- **Formatting/localization:** `npm run prettier-fix` ran in a detached worktree; round-only
  formatting landed in [`754098c83`](https://github.com/microsoft/vscode-documentdb/commit/754098c83ffdb0f6e2b33f10df5a4adb1554e1f4).
  Targeted Prettier passed after the later edits. `npm run l10n:check` passed (3,732 keys);
  unchanged source strings did not require generation.
- **Static/build:** initial lint failed on the Dashboard test harness (C09); full `npm run lint`
  and `npm run typecheck:tests` passed on the corrected candidate. Focused ESLint: zero errors,
  20 existing warnings. `npm run build` passed; later test and documentation edits did not change
  production build, package or localization inputs.
- **Runtime:** integrated focused run **939 passed / 26 suites**; after correction, **18 passed /
  two affected suites**. Static browser scenarios: 47 passed, not rendered journeys. Full
  `npx vitest run` on the corrected candidate: **10,541 passed, 1 skipped / 461 files**.
- **Package:** `npm run package` produced `vscode-documentdb-1.1.1-alpha.4.vsix` (9,270,193 bytes).
  It was not installed or exercised in the workbench.

## Approval-update outcome

The earlier approval-only step verified branch/stash recovery against the saved blob, preserved
the staged README link and retained stash `ce93e767475777c94dd20c5d49c44cd9413a32c0` as backup.
The unrelated untracked relay/telemetry directories were excluded. That step prepared the branch;
it did not implement, publish, reply or resolve. Those implementation and reply results above
belong to the subsequent draft #1154 run.

## Verification and limits

**Initial #1149 triage, before fixes:** 382 existing tests passed in 12 files, zero failures.
Offline probes composed the real lifecycle helpers/hooks with synthetic storage, client/driver,
VS Code, panel and RPC boundaries. C01–C07 and C09 were corroborated at those boundaries; C10/C11
combined hook behavior with polling/host source tracing. C08 was source-only; C12 did not reproduce
a missed render. Passing tests did not disprove the gaps. No actual disclosure or database write,
production/test contract change, build, Case 2, GitHub reply or PR-state change in triage.

**Still manual/live at handoff:** Dashboard navigation and interruption timing; Shell closure during
a pending handoff; Playground removal and file preservation; Generate Query with a genuinely evicted
client and live Copilot; wrong-account Entra rejection and explicit original-account repair; index
poll pause/Refresh and Create while paused; localized notification in the workbench; production
Monaco, real authentication, token expiry and sleep/wake. Mocked, static and packaged checks did
not close those gates.
