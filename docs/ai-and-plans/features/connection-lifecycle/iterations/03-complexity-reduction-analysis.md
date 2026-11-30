---
feature: connection-lifecycle
kind: analysis
status: active
prs: [1136]
created: 2026-11-29
verified: 2026-11-30
code:
    - src/commands/saveConnectionEdit.ts
    - src/documentdb/ClustersClient.ts
    - src/documentdb/ClusterSession.ts
    - src/documentdb/connectionTeardown.ts
    - src/documentdb/connectionBindingRetirement.ts
    - src/documentdb/connectionFingerprint.ts
    - src/documentdb/connectionSurfaces.ts
    - src/documentdb/ConnectionUnavailableError.ts
    - src/commands/runBoundNamespaceCommand.ts
    - src/commands/signInAgain/signInAgain.ts
    - src/webviews/documentdb/boundViewOperations.ts
    - src/webviews/documentdb/useBoundViewRecovery.ts
    - src/webviews/components/DisconnectedOverlay.tsx
---

# PR #1136: can the connection lifecycle be much simpler?

## Verdict

**Recover the connection, not a retired tab.** A socket closing does not mean the user chose
Disconnect. The “80%” is a product priority, not a measured usage share. Build and verify the
common path first. [Decisions 0031–0032](../decisions.md) define the following minimum for #1136;
[section 6](#6-packages-regenerated-2026-11-30) compares packages. **Implementers:** read this
table, then use the [implementation handoff](#implementation-handoff).

| What the user does or sees                                                | What must happen                                                                                                                                                                                                                       |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Work continues across Entra token expiry or the machine wakes after sleep | Renew silently or recover the connection for the same account. Keep the tab, query and draft. If an operation failed, report it; don't silently replay it.                                                                             |
| Silent renewal needs help                                                 | Offer **Sign in again** in the tree for the pinned account. Once repaired, the user can run the next operation **in the same tab**. No separate Retry to unlock it.                                                                    |
| Explicit **Disconnect** or **Remove**                                     | Honor Close/Keep/Cancel and protect unsaved edits. A **kept** tab is permanently read-only, even after reconnecting to the same account. New work belongs in a fresh tab.                                                              |
| Look at a kept tab                                                        | Show a notice such as **“This tab is disconnected and read-only. You can copy its contents. Open a new tab to run commands.”** **X** dismisses the notice for copying; **Close view** closes the tab. Neither enables database access. |
| Change credentials or the connection string                               | Offer **Disconnect and update**. Edit only once the old session has ended. This is a new session, not same-account repair.                                                                                                             |
| Use Shell or Playground                                                   | Renew and recover for the pinned account without a background prompt. Keep scrollback or file text on Disconnect, stop the worker, and never replay a command or silently bind old work to another identity.                           |

**Scope cutoff.** The things missing from that user-facing list are safeguards, not new flows:
keep unsaved text, block teardown during an active transfer, and prevent old work from acting on
a new connection. No multi-identity reconnect, tab revival, cross-window synchronization or new
recovery setting. The separate Azure Discovery token fix, existing diagnostic Shell option and
telemetry are already on the branch; none requires more features for this minimum to be met.

The deeper read corrects four claims in the first version:

1. **A closed or disabled panel can still have host work in flight.** A picker, schema lookup or
   model-selection await can outlive it. A2/B2 simplify identity policy, but do not make
   [C01-C03](./02-pr1136-copilot-review.md) disappear without replacement cancellation guards.
2. **B2 needs host enforcement, not just a React boolean.** It is still substantially simpler
   than recoverable retained tabs. Closing all tabs is not required to get that saving.
3. **Same-identity client replacement is part of today's token recovery**, not a speculative
   edge case. The small internal generation counter is not the main maintenance cost.
4. **The earlier 70% and 2,000-3,000-line savings are not verified deletion budgets.** Keyword
   counts measure footprint, not removable code; some guards and tests must survive.

The useful new precondition is: **before changing connection settings, end the old connection's
ability to start work, including its retained surfaces and pending handoffs**. This is narrower
than continuous fingerprint comparison, but needs enforcement at asynchronous side-effect
boundaries. No software or GitHub discussions are changed by this document.

## 1. How the complexity grew

[Decision 0012](../decisions.md) approved a minimal design on 2026-11-19: no state machine, one
epoch, no prompts in `getClient`, one-step teardown, "I don't want too many managers, controllers,
and reconcile tools." The same day, 0013 added back latch-before-save, epoch checks on replies,
bindings through handoffs and the `runWithClient` wrapper. Each addition answered a real omission
found in review. The pattern since then is that every review of an invariant finds another place
where it is not enforced.

| Date       | Decision  | What it added                                                                            |
| ---------- | --------- | ---------------------------------------------------------------------------------------- |
| 2026-11-19 | 0003      | The invariant: an open surface never moves to a different identity                       |
| 2026-11-19 | 0004/0007 | Disconnect asks Close all / Keep open; a setting stores the default                      |
| 2026-11-19 | 0012      | **Minimal design approved**                                                              |
| 2026-11-19 | 0013      | Latch before save, epoch on replies, bindings through handoffs, `runWithClient`          |
| 2026-11-23 | 0014/0015 | Keep settings after rejection; reuse the latch to block startup                          |
| 2026-11-24 | 0016/0017 | Full-view overlay; Retry and Close view only                                             |
| 2026-11-24 | 0018      | Saved edits lock views permanently (a simplification that still needs a retirement map)  |
| 2026-11-24 | 0019      | Dashboard delete confirmation does not survive Disconnect                                |
| 2026-11-26 | 0021      | HMAC-keyed fingerprint, plus a CodeQL exception                                          |
| 2026-11-27 | 0022–0025 | Anonymous Shell entry, in-dialog retry feedback, stale-click classification, tree modals |

The cost shows up as review findings, not only as lines:

- **PR 5 review** ([bound surfaces](./01-pr5-bound-surfaces-review.md)): all six validated findings
  (F1–F4, N1, N2) are about operations that continue, or are interrupted, across a binding change.
- **Iteration 2 review** ([02-pr1146](./02-pr1146-copilot-review.md)): by title, five of twelve
  findings are "stale action after a lifecycle change" (C03, C04, C05, C06, C12).
- **This PR's Copilot review**: C01, C02 and C03 are call sites that forgot the fence.

The checks are costly to propagate consistently. They also expose real asynchronous hazards:
removing the checks does not remove those hazards. The simplification should reduce the number of
policies and representations while keeping a small shared cancellation contract.

## 2. Measured footprint

Merge base `60e17e46` with `origin/main`, head `1e362403`.

| Measure                                                                                                                                                              | Value                                                          |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Files changed                                                                                                                                                        | 281                                                            |
| Production code (src + packages)                                                                                                                                     | +10,008 / −2,807                                               |
| Tests                                                                                                                                                                | +13,417 / −427                                                 |
| Docs                                                                                                                                                                 | +8,517                                                         |
| `ClustersClient.ts`                                                                                                                                                  | 1,477 → 2,096 lines                                            |
| Added production lines that use the binding vocabulary (`binding`, `fingerprint`, `epoch`, `latch`, `assertCurrent`, `unavailable`, `retire`, the nine reason names) | **1,428 of 9,587 (15%)**; 645 of 3,325 (19%) in `src/webviews` |

The keyword share measures the spread of the vocabulary, **not a lower bound on deletable code**.
Neighbouring lines also participate, but many matching guards remain useful after simplification.

Concept spread in production code (grep hits / files):

| Concept                                                 | Hits / files |
| ------------------------------------------------------- | ------------ |
| epoch, `assertCurrent`, `beginOperation`                | 344 / 51     |
| `ConnectionUnavailableError`                            | 118 / 33     |
| `entraIdentity`, `lastVerifiedIdentity`                 | 112 / 24     |
| `ConnectionBinding`, `getBinding`, `resolveBoundClient` | 80 / 24      |
| latch (`latch`, `getLatchReason`, `unlatch`)            | 77 / 21      |
| `fingerprint`                                           | 64 / 10      |
| `describeUnavailable`, `ConnectionUnavailableReason`    | 58 / 18      |

Latches are set only by the rejection paths (`credentialsRejected`), teardown (`userDisconnected`,
`connectionRemoved`, and `credentialsChanged` as a teardown reason) and the edit path
(`credentialsUpdating`, plus restoring `previous`). `identityChanged` is never latched: it comes from
binding mismatches and failure classification, and appears in about 20 production sites.
These other reasons are not merely presentation: typed failures stop operations and the classifier
can evict or hold a client. Reducing UI reasons does not justify deleting authentication policy.

## 3. Scenario map

"Wanted" means it belongs to the original ask (renewal, reconnect) or is a safety need.

| #   | Scenario                                                                                  | Wanted?  | Cost today                                                               | Proposal                                                             |
| --- | ----------------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| S1  | Token expires, silent renewal                                                             | Original | Core callback; small                                                     | **Keep**                                                             |
| S2  | Sleep or network drop, reconnect                                                          | Original | Closed-client replacement; moderate                                      | **Keep**                                                             |
| S3  | Silent renewal impossible, sign-in needed                                                 | Original | Tree action plus overlay, Retry, binding re-check                        | **Keep tree sign-in; D2 removes the recovery dialog**                |
| S4  | Server rejects credentials                                                                | Safety   | Latch prevents retry storms and lockout                                  | **Keep** (one latch reason)                                          |
| S5  | Disconnect                                                                                | Added    | Close/Keep modal, setting, retained disabled views, Reconnect, Retry     | **Keep the choice; B2 retained views never revive**                  |
| S6  | Remove connection or folder                                                               | Added    | Batch latching, epoch and latch recovery, retained views                 | **Limit: same teardown as Disconnect**                               |
| S7  | Update credentials or connection string while connected                                   | Added    | `saveConnectionEdit`, retirement map, pin diffing, shell modal           | **Limit: disconnect first**                                          |
| S8  | Update credentials while not connected                                                    | Main     | Was a few lines on `main`                                                | **Keep editing; serialize save against reconnect**                   |
| S9  | Sign in again as a different account                                                      | Added    | Account-label heuristic, `identityChanged` for open views                | **Limit: pinned account only**                                       |
| S10 | Retained disabled view: Keep open, Retry, Reconnect resumes                               | Added    | Binding, generation, overlay, hook, revision guards in three views       | **Keep copyable contents; drop revival**                             |
| S11 | Handoffs from a bound view (create, delete, import, export, indexes, playground, Copilot) | Added    | `runBoundNamespaceCommand`, `boundViewOperations`, binding carry-through | **Simpler host lifetime/cancellation; not unguarded clusterId**      |
| S12 | Dashboard delete confirmation across Disconnect (0019)                                    | Added    | Epoch snapshot per pending delete                                        | **Keep cancellation; share the lifetime guard**                      |
| S13 | Shell and Playground after a lifecycle change                                             | Partly   | Per-worker pins, anonymous Shell entry (0022)                            | **Keep pins; worker simplification needs an explicit rebind policy** |
| S14 | Worker token renewal (`WorkerTokenRelay`)                                                 | Original | 307 lines                                                                | **Keep**                                                             |
| S15 | Running transfer blocks teardown                                                          | Safety   | Task guard                                                               | **Keep**                                                             |
| S16 | Another window edits the same connection                                                  | None     | No cross-window watcher; equality guards can reject observed changes     | **Do not confuse no watcher with no protection**                     |

### S1. Token expires (same before and after)

```mermaid
flowchart LR
    A["User connected, working"] --> B["Token expires"]
    B --> C["Driver calls the OIDC callback"]
    C --> D{"VS Code refreshes the session silently?"}
    D -- yes --> E(["Operation continues, user sees nothing"])
    D -- no --> F["Typed sign-in-required error"]
    F --> G["Tree: Sign in again"]
    G --> H(["Same account signs in, next operation works"])
```

### S2. Sleep or network drop (same before and after, except the last node)

```mermaid
flowchart LR
    A["Machine sleeps or network drops"] --> B["Next operation"]
    B --> C{"Connection usable?"}
    C -- "driver reconnects" --> D(["Callback renews token, operation succeeds"])
    C -- "client was closed" --> E["Closed client replaced on next use"]
    E --> D
    C -- "network still down" --> F(["Ordinary error: connection lost, try again"])
```

Today's behavior varies by path: Collection View already adds "Run the query again" to some
closed-client failures; the bound namespace helper converts transient failures to `unreachable`,
which can produce an overlay. D2 removes that recovery-dialog distinction, not driver recovery.
An operation that already failed is not automatically replayed, especially a write.

### S3. Sign-in needed while a view is open

Today:

```mermaid
flowchart TD
    A["Operation fails: sign-in required"] --> B["Whole view blocked by overlay, blocking ref set"]
    B --> C["User signs in from the tree"]
    C --> D["User clicks Retry in the overlay"]
    D --> E{"Binding, retirement, latch, epoch checks"}
    E -- ok --> F(["Announces Reconnected; the failed operation is not replayed"])
    E -- failed --> B
```

Proposed B2:

```mermaid
flowchart TD
    A["Operation fails: sign-in required"] --> B["Ordinary error with 'Sign in again from the tree'"]
    B --> C["User signs in from the tree"]
    C --> D(["User runs the operation again; it works"])
```

### S5. Disconnect

Today:

```mermaid
flowchart TD
    D["Disconnect"] --> T{"Transfer running?"}
    T -- yes --> B(["Blocked, modal lists tasks"])
    T -- no --> Q{"Views open? Modal or setting: Close all, Keep open, Cancel"}
    Q -- Cancel --> X(["No change"])
    Q -- "Close all" --> DIRTY{"Dirty Document View, discard?"}
    DIRTY -- no --> X
    DIRTY -- yes --> C
    Q -- "Keep open" --> C["Commit: latch, epoch, disable views, stop workers, close client"]
    C --> R["Reconnect row"]
    R --> N["Reconnect: unlatch, new client"]
    N --> V["Each kept view: Retry with binding check; Dashboard may auto-retry"]
```

Proposed:

```mermaid
flowchart TD
    D["Disconnect"] --> T{"Transfer running?"}
    T -- yes --> B(["Blocked, modal lists tasks"])
    T -- no --> Q{"Close tabs, keep read-only, or cancel?"}
    Q -- cancel --> X(["No change"])
    Q -- close --> DIRTY{"Unsaved edits: discard confirmed?"}
    DIRTY -- no --> X
    DIRTY -- yes --> C["End host lifetimes; close selected views"]
    Q -- keep --> K["End host lifetimes; keep contents permanently read-only"]
    C --> R["Stop workers and close client; tree offers Reconnect"]
    K --> R
    R --> N(["Reconnect; open fresh views; old snapshots stay read-only"])
```

The existing setting can supply the tab choice; its default is the asking path. This does not
authorize a new remembered-choice mechanism. If "still ask" means ignoring an explicitly configured
Close/Keep setting, that would be a separate change. None is proposed here.

### S7. Update credentials or connection string while connected

Today (credential prompts precede the save latch):

```mermaid
flowchart TD
    U["Update credentials / connection string"] --> WIZ["Prompt for new settings"]
    WIZ --> M["confirmTeardown before save"]
    M --> L["Latch credentialsUpdating"]
    L --> W["Execute save: secrets, then metadata (not atomic)"]
    W --> R{"Re-read storage: changed?"}
    R -- no --> UL["Restore or clear the latch, case by case"]
    R -- yes --> RT["Retire views by generation, disable surfaces, stop playground, delete client and credentials"]
    RT --> P{"Auth method or tenant changed?"}
    P -- yes --> PC["Clear or discard the Entra pin"]
    P -- no --> UL
    PC --> UL
    UL --> SH["Shell modal: disconnect workers?"]
    SH --> E(["Old views permanently dead; reopen from the tree"])
```

Approved A2 (reuses Disconnect, including its tab choice and task/dirty checks):

```mermaid
flowchart TD
    U["Update credentials / connection string"] --> K{"Connection open?"}
    K -- no --> W
    K -- yes --> Q{"Offer Disconnect and update"}
    Q -- Cancel --> X(["No change"])
    Q -- Confirm --> D{"Disconnect completed?"}
    D -- "cancelled, blocked, failed" --> X
    D -- yes --> W["Edit while reconnect is excluded; save"]
    W --> C["Clear stale cached credentials and pin before any later connect"]
    C --> R(["Reconnect row; the new connection starts clean"])
```

A1 was accepted on 2026-11-29 and replaced by A2 on 2026-11-30. A2 need not be one dialog total:
the tab choice and dirty-document confirmation still apply. Cancelling the edit after a completed
Disconnect leaves the connection disconnected; do not add automatic rollback/reconnect.

This removes the need to preserve a live identity during an edit. It does **not** remove the need
to serialize saving against reconnect or to report a partially failed storage write (section 5A).

### S6. Remove connection or folder

Today: confirmation, then a batch latch of every descendant, the Close/Keep choice, a conflict
re-check, a commit, and recovery of epochs and latches if the removal is refused midway.

Proposed:

```mermaid
flowchart TD
    A["Delete connection or folder"] --> B["Confirm destructive action"]
    B --> C{"Any transfer running on a descendant?"}
    C -- yes --> D(["Blocked, modal lists tasks"])
    C -- no --> E["For each connected descendant: same teardown as Disconnect"]
    E --> F(["Delete from storage, drop credentials and pin, refresh tree"])
```

Keep the existing commit-time task recheck and batch invalidation. The preflight alone is not a
replacement for them; partial storage removal and cancellation still need a truthful outcome.

### S9. Sign in again as a different account

Today the tree command lets the user choose another account when VS Code reports a different
account label, which changes the identity under open views and is why `identityChanged` exists.

Proposed:

```mermaid
flowchart TD
    A["Tree: Sign in again"] --> B["Sign in; session must be the pinned account"]
    B --> C{"Same account?"}
    C -- yes --> D(["Connection restored"])
    C -- no --> E(["Refused: use Update credentials to switch accounts"])
```

This removes account switching from Sign in again and permits deleting its label heuristic
(about 15 lines). It does not eliminate identity mismatch errors from authentication: the provider
can still return an unexpected account or change environment. Worker identity pinning stays.

### S11. Handoffs from a view

```mermaid
flowchart LR
    V["View action"] --> H["Capture host lifetime and cancellation"]
    H --> W["Await picker, client, or model selection"]
    W --> G{"Origin still active at side-effect boundary?"}
    G -- yes --> O(["Perform operation once"])
    G -- no --> X(["Cancel; do not adopt a replacement connection"])
```

Today's coverage is incomplete, as C01-C03 show. Ending a panel does not unwind already-running
JavaScript. Preserve cancellation before database writes, sampling, model sends and binding a
new Playground. The original document incorrectly treated the wizard-spanning-reconnect risk as
accepted; the operator has not approved dropping these guards.

## 4. Measured components, not a deletion budget

Line counts rechecked at `1e362403` on 2026-11-30 (including comments and blank lines):

| Component                                                 |   Lines | Revised disposition                                                                                       |
| --------------------------------------------------------- | ------: | --------------------------------------------------------------------------------------------------------- |
| `connectionSurfaces`                                      |      39 | Keep registration; B2 needs host lifetime invalidation as well as notification                            |
| `connectionTeardown`                                      |     337 | Keep Close/Keep, dirty checks, task guard and removal cleanup; shrink edit-specific policy                |
| `saveConnectionEdit`                                      |     152 | Replace live-edit reconciliation with disconnected editing; save exclusion and failure reporting remain   |
| `useBoundViewRecovery`                                    |     192 | D2 replaces its recovery workflow; retain simpler frozen-state and stale-reply checks                     |
| `DisconnectedOverlay` + stylesheet                        | 145 + 3 | B2 keeps or simplifies the copy/Close presentation; not wholly removable                                  |
| `describeUnavailableConnection` + `connectionUnavailable` | 83 + 83 | Narrow/rework under D2; actionable error translation and frozen notification remain                       |
| `boundViewOperations`                                     |     127 | Recovery part shrinks; side-effect and late-reply guards survive in a smaller form                        |
| `runBoundNamespaceCommand`                                |      49 | May consolidate, but do not remove cancellation before create/delete                                      |
| Fingerprint + retirement modules                          | 39 + 17 | Retirement can be replaced by permanent surface lifetime; fingerprint removal needs C's coverage gate     |
| `useBoundViewRecovery.test.tsx`                           |     436 | Some episode/Retry tests disappear; frozen state, cancellation and dirty-close contracts still need tests |

The four recovery/presentation TypeScript files total **503 lines**; including the stylesheet,
**506**. They are a concrete simplification target, not 506 deletable lines. The old "about 1,095
measured removals" combined measurements with assumed replacement sizes and was mislabeled.

## 5. Proposals

The 2026-11-30 follow-up distinguishes product choices from correctness mechanisms. References
below point to code read at `1e362403`; proposed APIs and states are not implemented.

### A. Identity changes only while disconnected (S7, S9)

**Approved: A2.** Offer **Disconnect and update** instead of sending the user to find Disconnect.
Perform the ordinary Disconnect flow, then edit only after it completes. Keep the tab choice and
task/dirty guards. A2 is orchestration around one teardown, not a second teardown implementation.

**What becomes simpler:** no live client has to coexist with partially changed credentials; no
password-versus-tenant diff is needed to decide whether an old tab can survive the save. After a
write attempt, stale authentication state must not be reused. Cancel before writing leaves stored
credentials unchanged; cancel after Disconnect does not silently reconnect.

**What the earlier estimate missed:**

- `exists(clusterId)` is not "there is nothing left to disconnect." Authentication rejection can
  evict the host client while panels or workers remain. There can also be pending startup.
  [Disconnect](../../../../../src/commands/disconnect/disconnect.ts) currently returns early when
  there is no client or a latch, and `commitTeardown` can return `superseded`. A2 must cover these
  cases and distinguish completion from cancellation; blindly calling the command is insufficient.
- During a wizard, another command can reconnect. The minimum is a **safe save**, not a lock
  for the time the user spends typing: revalidate after the prompts and refuse a stale save if
  the session or settings changed. Once a save starts, exclude conflicting local saves and
  reconnect until the storage writes finish. Prefer the existing latch/epoch; do not queue
  reconnects, resume stale wizards, or try to roll back Disconnect.
- [saveConnectionEdit](../../../../../src/commands/saveConnectionEdit.ts) handles non-atomic
  secrets/metadata writes. Ending the old lifetime removes the need to reconcile _live views_ on
  partial failure, not the obligation to report an incomplete save and clear stale cached auth.

**Trade-off:** A1 is marginally smaller, but A2 removes a navigation dead end without adding
live credential migration. This is a good UX/maintenance trade. The accepted account restriction
remains: Sign in again is for the pinned account; switching accounts uses this edit flow.

### B. Keep tabs without keeping their connection alive

**Chosen: B2 (decision 0031, reaffirming 0027).** Preserve the user's Close/Keep choice, but make Keep mean
**keep the contents read-only, not keep a connection that can be resumed**.

| Choice                        | User experience                                                              | Maintenance cost                                                         |
| ----------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| B1: close                     | Copy first; all result tabs disappear at Disconnect                          | Smallest UI, but still needs cancellation of host work                   |
| B2: keep a frozen view        | Copy loaded results, queries or unsaved text; reconnect opens new live views | One-way host lifetime + presentation; no recovery negotiation            |
| Current recoverable retention | Reconnect/sign in, then Retry may revive the tab                             | Identity comparison, retirement exceptions, recovery RPC and UI episodes |

The useful boundary is **one-way versus reversible**, not open versus closed. B2 has only
`active -> frozen -> closed`; no `frozen -> active` transition. An ordinary temporary network
failure does **not** freeze the tab permanently; that is D's separate choice.

#### Actual work B2 requires

1. **Retain what is already loaded.** No new persistence, serialization, or duplicate snapshot
   model. A kept tab consumes memory until closed; it does not promise restoration after VS Code
   restarts. Copying existing text is supported, not fetching the next page or server-side export.
2. **Make the host state terminal before closing the client.** Collection and Document controllers
   currently implement `disable` by posting a message:
   [collection controller](../../../../../src/webviews/documentdb/collectionView/collectionViewController.ts),
   [document controller](../../../../../src/webviews/documentdb/documentView/documentsViewController.ts).
   Their host routers rely on bindings/latches, not a permanent disabled flag. Once those guards
   shrink, a delayed message or direct RPC must still be unable to start database work.
3. **Use a shared host lifetime reference, not a copied boolean in an RPC context.**
   [attachTrpc](../../../../../packages/vscode-ext-webview/src/host/attachTrpc.ts) shallow-clones
   the context per request (lines 351 and 235). A shared state object, closure or cancellation
   signal stays observable across awaits; a primitive copied at dispatch does not.
   Gate database/handoff routes and native context-menu commands, while keeping local Copy and
   Close available. Do not duplicate credential fingerprints in React.
4. **Cancel pending work, not only future clicks.** Close aborts the transport; Keep does not.
   A B2 host lifetime must invalidate active requests too. Both B1 and B2 still need cooperative
   checks at external side-effect boundaries: JavaScript promises do not stop just because the
   transport discards their replies.
5. **Keep the dismissible notice.** Show why the tab is permanently read-only. Its **X** must
   expose the existing query, results and draft for local selection/copy without closing the tab
   or re-enabling operations. **Close view** is separate and retains the dirty-document warning.
   The notice needs no Retry, recovery RPC or success transition.
6. **Fix Dashboard reuse for old and new panels.**
   [openClusterDashboardWebview](../../../../../src/webviews/documentdb/clusterDashboard/clusterDashboardController.ts)
   currently reveals any matching panel, and may auto-retry it. A frozen panel must not block
   opening a fresh live Dashboard. Its native menu context currently identifies only
   cluster/database, not the originating panel
   ([contract](../../../../../src/webviews/documentdb/clusterDashboard/clusterDashboardContextMenu.ts)).
   A command from an old snapshot must not look up the new live panel and run there. Use an
   originating panel/session handle for host validation, or remove operational menus from frozen
   snapshots with equivalent host rejection. Merely replacing the `openPanels` entry is unsafe.

**Cost assessment:** more than "one React boolean", but bounded. Registration, dirty tracking,
the Close/Keep prompt, loaded content and much of the presentation already exist. The incremental
cost over B1 is frozen-state enforcement, copy/Close presentation and panel routing; host
cancellation is needed under **both** choices. The 337-line teardown is not B2's incremental
cost: much of it is removal, telemetry, task exclusion and cleanup.

**Why choose B2:** it retains a concrete benefit without promising revival. The earlier 70%
estimate had no defensible denominator; withdraw it. Evaluate this choice by the small number of
states and required boundary tests, not a speculative deletion percentage.

#### Workers are not ordinary retained webviews

- [Shell disconnect](../../../../../src/documentdb/shell/DocumentDBShellPty.ts) (line 289) kills
  the worker but leaves the prompt enabled. `ShellSessionManager` retains a fingerprint and Entra
  pin when restarting. Scrollback also contains active Playground links. B2 for webviews does not
  automatically authorize removing those worker checks.
- [PlaygroundService](../../../../../src/documentdb/playground/PlaygroundService.ts) retains a
  document connection separately from its evaluator. Stopping the evaluator does not make the
  file unbound. `PlaygroundEvaluator` checks both worker replacement and document identity.
- **Recommended scope:** keep worker authentication/pins in this package. A later simplification
  can make old Shells copy-only and require an explicit Playground connection re-pick after
  Disconnect, but that is another user-visible restriction, not a free consequence of B2.

### C. What a generation protects, and whether one ID is enough

**Short answer:** yes, a client-generated ID supplied by the caller is a generation/token.
Its name is not important. **When it changes and who must retain it are important.**

There are three different questions in the current code:

| Question                                                              | Current mechanism                                      | Necessary after A2/B2?                                                                                  |
| --------------------------------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| Did this error come from the client still in the cache?               | Physical client `generation` in `reportFailure`        | Yes; generation or object identity is sufficient                                                        |
| Did Disconnect/recovery supersede an unfinished startup or operation? | `_epochs`, latches and cancellation                    | Yes; a generation assigned only after successful startup cannot cover this                              |
| May an old surface use a different physical client?                   | Fingerprint equality plus retirement-generation cutoff | Simpler with immutable live settings and one-way frozen surfaces; still needs host lifetime enforcement |

#### Same identity, failed client: this is existing recovery, not future speculation

Most ordinary network drops can be handled by the driver's own pool; they do not require a new
`MongoClient`. But an explicitly closed topology or a failed OIDC callback can require replacement.
In the installed driver, `CallbackWorkflow.withLock` awaits the prior lock **before** assigning the
promise that could recover it. Once the callback rejects, later calls hit that rejected lock.
The same account signing in successfully does not repair that old workflow object.

This is reflected in
[failure classification](../../../../../src/documentdb/connectionFailures.ts) (closed-client,
callback-failed and sign-in-required policies) and
[replacement tests](../../../../../src/documentdb/ClustersClient.test.ts) (lines 832-863).
It belongs to the original request to recover without restarting VS Code. No production frequency
was measured here, so this is a verified mechanism, not a claim that it happens often.

Example:

```text
Query A uses client 7
    -> callback fails
    -> explicit recovery / next foreground operation publishes client 8, same account
    -> Query A reports a late error from client 7
    -> ignore that error for cache mutation; do not evict healthy client 8
```

The generation check is enough for this question. A reference comparison with the actual failed
client is equivalent within one host. Keep the existing generation if changing it saves little:
it already supports connection diagnostics and `clientGeneration` telemetry
([ClustersClient](../../../../../src/documentdb/ClustersClient.ts), lines 90-110, 1174-1209, 2095).
It need not be exposed to React or copied into every command's inputs.

#### Why the existing generation is not a lifetime ID for the tab

Every successful physical-client publication increments it (line 1137). In contrast,
`resolveBoundClient` deliberately permits a newer generation with the same fingerprint
(lines 889-908). Thus `oldTab.generation === currentClient.generation` would change behavior:
**a same-account repair would invalidate the tab**.

You can choose that restriction, but it makes token recovery less transparent. Updating every
tab's generation after a successful repair recreates the rebinding coordination we want to remove.
Checking only the current latch also fails: Disconnect and Reconnect may both finish while a
request is awaiting a picker, so the latch is clear by the time it resumes.

#### Your ID idea: viable if it represents a logical connection lifetime

```text
Connection lifetime L1
    -> driver 7 replaced by driver 8 for the same account: still L1
    -> explicit Disconnect: L1 ends permanently
    -> reconnect (even same account): L2
    -> old caller supplies L1: reject; new caller supplies L2: allow
```

Capture the token in a **host** session/controller once and let a shared operation boundary ask
`ClustersClient` to validate it. It can be an opaque object/cancellation signal in this host; a
monotonic ID is useful when crossing a process boundary. It is not a credential and need not be
persisted. A request must not recapture the current token after an await, because that silently
adopts L2.

This removes identity inference from most surface code, but not all propagation: commands that
outlive their source still need the source lifetime/signal, and non-database side effects such as
`sendRequest` need a check at their actual boundary. A guard only inside `getClient` is too early.
The existing `_epoch` cannot simply become this permanent lifetime token: it also advances on
unlatch, sign-in recovery and client deletion (lines 342-359, 920-937, 1197, 1257).

**Chosen: C-balanced (decision 0031):**

- Keep the small physical-client generation **inside client acquisition/failure accounting**.
  Swapping it for object identity is optional cleanup, not the architectural prize.
- Keep startup epoch/cancellation. For B2, use a one-way host surface lifetime and carry that
  through pending handoffs. Reuse the current wrappers and transport signals; do not introduce a
  general lease manager, state machine, or public caller-ID framework.
- A centrally issued logical lifetime ID is a reasonable alternative if it genuinely replaces
  scattered surface guards. Do not add it alongside every old mechanism and call that simpler.
- Retire fingerprint/retirement plumbing only after all settings mutations and worker/surface
  entry paths either preserve the live lifetime's authentication or end it. Keep exact Entra
  account/tenant/provider checks at authentication. A lifetime ID cannot detect an identity
  change that bypassed its issuer.

#### Potential future uses

A logical lifetime is useful for more asynchronous commands, cursors and background work that
must stop at Disconnect. The existing internal generation remains useful for stale failures and
diagnostics. Neither requires storing credential-derived equality data on every view.

A fingerprint can be useful if a future requirement allows tabs to follow changed settings,
revalidates independently started workers, or coordinates changes observed from another source.
Those are precisely the policies to decide explicitly, not speculative reasons to preserve all
current plumbing. A host-keyed HMAC is not itself a cross-window coordination protocol.

**Bottom line:** keep a small generation; reduce how far lifecycle policy leaks. "Cluster ID
only, no cancellation" and "one generation does every job" are both misleading simplifications.

### D. Separate permanent disconnection from a failed operation

D originally bundled two different UI responsibilities:

1. **B2's permanent state:** this tab can never run again. Its contents and a read-only explanation
   must remain, with a Close action.
2. **Recoverable failure:** this connection can work again after the network returns or the same
   account signs in. Today the UI can put the whole tab behind a recovery dialog.

Removing responsibility 2 does **not** require removing responsibility 1.

#### What happens today

[useBoundViewRecovery](../../../../../src/webviews/documentdb/useBoundViewRecovery.ts) has:

- rendered dialog state plus a separate blocking ref that survives dismissal;
- a revision/disposed guard, recovering flag, latest recovery failure and announcement;
- an episode-level `retryOffered` flag: once visible, Retry stays even if the reason changes;
- a recovery RPC and different reset/advance options for the three views.

[recoverBoundView](../../../../../src/webviews/documentdb/boundViewOperations.ts) checks the
binding, retirement and latch and obtains a client. **It does not rerun the failed query/save.**
Success says "Reconnected"; the user then performs the operation again. The
[overlay](../../../../../src/webviews/components/DisconnectedOverlay.tsx) adds Close confirmation,
dismissal, inert content and retry-failure feedback.

Ordinary errors already coexist with this mechanism. For example,
[ClusterSession](../../../../../src/documentdb/ClusterSession.ts) (lines 351-374) can say to run
the query again, and Dashboard has inline failure reporting and background failure counts. D
does not mean replacing every current error with a new notification system.

#### Choices

| Choice                                              | Behavior                                                                                                                      | Pros                                                             | Cons                                                                               |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| D1: keep recoverable overlay                        | Failure blocks the tab; tree repair, then Retry to unlock                                                                     | Most explicit global connection status; closest to current UX    | Keeps recovery RPC, episode rules and duplicate host/UI recovery state             |
| **D2: frozen notice + ordinary recoverable errors** | Only explicit Disconnect/Remove freezes; otherwise report failure and let the next explicit operation use the repaired client | Removes a recovery step and most episode machinery; preserves B2 | A user can repeat an operation while still offline and receive another error       |
| D3: permanently freeze on every connection failure  | Error means reopen a fresh view                                                                                               | One-way state everywhere                                         | Punishes transient failures and same-account sign-in; undermines the original goal |

**Chosen: D2 (decision 0031).** Concrete flows:

```text
Query -> silent token refresh succeeds -> query succeeds; no new UI

Query -> sign-in required -> actionable operation error
      -> Sign in again in tree, same account -> Run query again

Query -> network still down -> operation error, keep query/results
      -> network restored -> Run query again

Save -> uncertain connection failure -> explain failure; keep edited text
     -> user checks/retries deliberately; never automatically replay the write

Credentials rejected -> repair requires editing settings -> Disconnect and update
                     -> old kept tab stays read-only; run in a NEW tab

Disconnect -> Keep open -> read-only notice -> X -> select/copy loaded text
           -> Reconnect -> open a NEW tab; old tab never offers Retry
```

Retain translated, actionable errors and authentication holds. Removing `describeUnavailableConnection`
as a recovery-dialog mapper is not permission to display raw driver exceptions or erase error
causes. In particular, no automatic prompts from token callbacks and no repeated attempts after
credential rejection.

**Background work needs its own restraint:** frozen tabs stop polling. A live Dashboard can keep
its existing failure counts/inline status for transient reads, but background requests must not
start a replacement client, prompt for auth, or raise repeated dialogs. Preserve
`background: true` acquisition policy and quiet failure handling; if a timer still checks a held
connection, it must not repeatedly hit the database. Removing the overlay alone does not prove
these properties.

**What D2 can remove:** the retry/unlock mutation and success response, Retry-episode bookkeeping,
recovery-failed-versus-original-reason state, and auto-retry-after-reconnect. Frozen notification,
Close/dirty handling, ordinary errors, cancellation and latest-result guards remain. In particular,
Document View's editor revision prevents overwriting a user's edits with a late read; it is not
disposable "recovery complexity".

This changes 0016/0017/0023 for recoverable webview failures. It does not automatically supersede
0024's tree/worker stale-click behavior or 0025's origin-specific feedback. D2 is selected by 0031;
its implementation remains pending.

### E. Simplify handoff guards; do not delete their contract (S11, S12)

Fold repeated identity comparisons into C's host lifetime boundary. Keep source cancellation
through create/delete confirmations, query generation and Playground opening. In C02, stopping a
late UI update cannot stop the host from sending a prompt; in C03, closing the originating view
cannot undo a later capture of the replacement identity.

**Recommendation:** consolidate existing helpers where their contracts align. Do not promise to
delete both helpers in section 4 or cancel only at RPC entry. Keep decision 0019's no-stale-delete
behavior, implemented through the common lifetime rather than a separate Dashboard policy where
possible. C01-C03 require boundary fixes or an explicit product limitation; they are not resolved
by a documentation decision.

### F. Keep the core

Silent Entra renewal pinned to account and tenant (0001, 0010), failure classification and
closed-client replacement (`reportFailure`, `connectionFailures`), single-flight startup,
`WorkerTokenRelay`, tree **Sign in again** and Retry, the credential-rejection latch, the transfer
guard on Disconnect, and the azureauth upgrade (0005). These carry the feature the operator asked for.

No map-count target or unrelated anonymous-Shell redesign is part of this simplification.

## 6. Packages (regenerated 2026-11-30)

**Chosen package: P (decision 0031).** A2, B2, C-balanced and D2 are selected, with guarded
handoffs. All packages retain F: renewal, pinned sign-in,
same-account client replacement, startup single-flight, rejection holds, worker token relay and
the transfer guard.

| Package                                  | Contents                                     | What becomes simpler                                                                                                            | What remains / trade-off                                                                                 |
| ---------------------------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| **P: practical simplification (chosen)** | A2 + B2 + C-balanced + D2 + guarded handoffs | No live credential migration, no revival of retained tabs, no separate recoverable-view Retry workflow; consolidate host guards | Keep copyable snapshots, internal client generation, startup epochs, cancellation and worker pins        |
| U: preserve recovery UI                  | A2 + B2 + C-balanced + D1                    | Removes live edits and post-Disconnect revival only                                                                             | Lower UX change, but retains most recovery hook/mapper/episode machinery; smaller architectural saving   |
| X: close-only                            | A2 + B1 + C-balanced + D2                    | P plus no frozen-tab UI or old/new Dashboard snapshot coexistence                                                               | Smallest surface policy, but loses the user benefit explicitly valued here; host guards are still needed |

**Why P:** it limits the hard-to-maintain promise (resume a retained view), rather than the useful
one (read/copy its contents). It also removes a redundant recovery step: repairing the connection
in the tree and then unlocking the view through Retry. It does not spend engineering effort
removing a cheap, useful generation counter.

#### How much simplification is actually supported by the evidence?

- **High confidence, structural:** one-way frozen lifetime replaces recovery after explicit
  Disconnect; one shared disconnected-edit flow replaces live-edit reconciliation; D2 removes
  the separate recoverable-view episode/unlock workflow.
- **Measured work area:** 506 lines of recovery presentation/protocol, 152 of live-edit handling,
  and the 17-line retirement module: **675 current lines to rework**, plus integrations in the
  three views/controllers. Some of those 675 lines must remain or be replaced. This is **not**
  675 net deletions, nor an exhaustive total.
- **Conditional:** broad fingerprint and bound-command deletion needs the lifecycle coverage gate
  in C, especially Shell/Playground and alternative settings sources. Do not count it in P's
  guaranteed saving. Worker pins stay in the bounded package.
- **Tests:** shrink tests for removed retry episodes and live-edit permutations, but preserve
  stale-request, save-failure, dirty-content, worker renewal and same-identity replacement tests.
  The 436-line hook suite measures current test footprint, not deletable test lines.

Withdraw the original R/M estimates (2,000-3,000 production lines and "70%") as decision criteria.
A defensible net deletion count requires an implementation diff; this analysis verifies the
mechanisms and boundaries, not that hypothetical diff.

#### Implementation handoff

**Deliverable:** implement P on the feature line for #1136. The table at the top and decisions
0030–0032 are the target; old tests which revive a _deliberately disconnected_ view describe the
previous target. Preserve their protections for dirty text and late replies, not the revival. Do
not add a recovery framework, redesign unrelated worker features, or pursue a line-count target.

**First run:** record the starting SHA, run `npm run build`, then run the relevant existing tests
before modifying their area. For example, from the repository root:

```sh
npx vitest run src/documentdb/ClustersClient.test.ts src/documentdb/auth/MicrosoftEntraIDAuthHandler.test.ts src/documentdb/shell/ShellSessionManager.test.ts src/documentdb/playground/PlaygroundEvaluator.test.ts
```

Use the [repository verification rules](../../../../../.github/copilot-instructions.md#verification-two-cases):
build and focused Vitest during implementation; full Case 2 only for review handoff. Record any
baseline failure separately. Reuse passing behavior tests; for a missing contract, add the
smallest regression that distinguishes old and new behavior. Do not add a test-only production
switch. Respect the repository's `TDD:` contract rule if an existing contract conflicts.

**Work and progress ledger.** All rows start **not run** for this iteration. Start R first; R and
W can be characterized independently. Settle the F host invalidation boundary before integrating
E, U or H; their test cases can be prepared in parallel. Integrate and rerun affected rows on the
combined revision before P. Plan the live gate early; unavailable live infrastructure does not
block independent deterministic work.

**Run started (2026-11-30, 12:16 UTC):** baseline
`3d66aa9374fefadcde8c236e0384cc8d18310372`; implementation branch
`dev/tnaum/connection-lifecycle-simplification`, targeting `feature/connection-lifecycle`.
The operator requested a stacked draft PR, then Case 2 after the implementation push, fixes for
any failures, and readiness only after the required gates pass. The existing untracked relay
and telemetry directories are outside this work.

**Baseline evidence (2026-11-30):** at the starting revision, `npm run build` passed
(exit 0, 51.09 s). The exact first-run Vitest command above passed all 271 tests in four
files (5.44 s wall time). Evidence: command-runner agent
`6fe1d510-b864-4fc4-81f1-2667393cb664`, completed baseline report. This establishes the
pre-change host baseline, not R/W completion, rendered behavior, packaged activation or live
expiry/sleep-wake. Planning advisor: `claude-opus-5.5`; command runner: `mai-code-2-flash`.
At docs-only revision `17225d6f938c80b52e9dc2e543539f0b78cb07b6`, the expanded baseline
command passed 413 tests in 13 files (16.52 s), including sign-in, worker/PTY execution,
teardown and all three controller/router suites. No failures or `TDD:` failures occurred.
Exact command/evidence: agent `666c92f9-15bf-4764-a3c9-fa13a6cebfeb`, baseline-extension
report; the original build and four initial suites were not rerun for docs-only changes.

```sh
npx vitest run src/commands/signInAgain/signInAgain.test.ts src/documentdb/playground/WorkerSessionManager.test.ts src/documentdb/shell/DocumentDBShellPty.test.ts src/commands/playground/executePlaygroundCode.test.ts src/documentdb/connectionTeardown.test.ts src/documentdb/connectionSurfaces.test.ts src/commands/disconnect/disconnect.test.ts src/webviews/documentdb/collectionView/collectionViewController.test.ts src/webviews/documentdb/collectionView/collectionViewRouter.test.ts src/webviews/documentdb/documentView/documentsViewController.test.ts src/webviews/documentdb/documentView/documentsViewRouter.test.ts src/webviews/documentdb/clusterDashboard/clusterDashboardController.test.ts src/webviews/documentdb/clusterDashboard/clusterDashboardRouter.test.ts
```

| ID / status                                                    | Deliverable                                                                                            | How the agent demonstrates it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **R — host pass; integrated/live pending**                     | Token expiry/drop is not Disconnect. Same-account tree repair keeps the same tab usable.               | In the client/auth and `signInAgain.test.ts` suites, drive silent success, no session and a rejected callback. Replace the client, then release an old client's failure: no extra replacement or eviction. Assert no background interactive request; wrong account cannot repair; next explicit operation on the repaired connection runs once. Commit/revision/command evidence is recorded under R below.                                                                                                                                                                                                                                          |
| **W — host pass; integrated/live pending**                     | Shell and Playground renew independently; explicit teardown stops the old worker, not the user's text. | Exercise both manager/evaluator suites, PTY and `executePlaygroundCode.test.ts`. Hold a token reply or evaluation across Disconnect, release it after reconnect: no delivery to the replacement worker, automatic command replay or silent rebinding; scrollback/file contents survive. Positive control: a valid pinned worker receives its reply and executes once. Commit/revision/command evidence is recorded under W below.                                                                                                                                                                                                                    |
| **F — host pass; integrated pending**                          | End the old host lifetime once; freezing is permanent. Cover Collection, Document and Dashboard.       | In `connectionTeardown.test.ts`, controller and router suites, keep an old dirty view, reconnect, open a fresh view, then disconnect again. Old snapshot retains its draft and is not included in the second Close all. Invoke an old RPC and an old Dashboard native menu action directly, not just disabled buttons: **zero** database calls on the new client. A fresh panel's action must work. Advance polling while frozen: zero new polls; background work cannot redial or prompt. Commit/revision/command evidence is recorded under F1/F2 below.                                                                                           |
| **E — host pass; integrated pending**                          | A2 uses ordinary Disconnect; edits cannot cross a reconnect or expose mixed credentials.               | Cover **both** `updateCredentials.test.ts` and `updateConnectionString.test.ts`. Successful teardown precedes wizard/save; already safely disconnected skips redundant teardown. Cancel, active transfer, dirty-close refusal or teardown failure: zero saves, active transfer unaffected. Cancel after Disconnect stays disconnected. Include evicted-client/pending-startup cases. Pause between storage writes, attempt reconnect, then fail metadata: no client sees mixed settings, no success report; partial failure is visible. A wizard superseded before save does not write. Commit/revision/command evidence is recorded under E below.  |
| **U — host/unit pass; rendered pending**                       | X dismisses the frozen notice; Close closes the tab. Ordinary recoverable errors do not freeze it.     | Update the existing rendered scenarios below. Keep a draft, dismiss with X, select/copy the original text, attempt Save, release a stale response: draft unchanged, no new save RPC. Close/cancel the dirty-close confirmation separately. Pair with a failed live query → same-account repair → user runs again in the **same tab**, with no unlock RPC and no automatic replay. On uncertain write outcome retain text and never claim nothing was written. Commit/revision/command evidence is recorded under U1/U2 below.                                                                                                                        |
| **H — host pass; integrated pending**                          | Shared host checks stop delayed side effects without making ordinary reads carry identity policy.      | Exercise [review cases C01–C03](./02-pr1136-copilot-review.md): pause create after client resolution; pause query generation before sampling and again at model selection; pause Playground document opening, including a retained Shell link. End the old lifetime, install the replacement, release the pause. Assert zero stale writes, replacement-schema samples, model sends after invalidation, or replacement bindings, as applicable. Run the same paths without invalidation to rule out a blanket disable. Use fake DB/model boundaries, not real data or model calls. Commit/revision/command evidence is recorded under H1/H2/H3 below. |
| **P — draft published; final receipts in #1149; live blocked** | Combined candidate and release evidence.                                                               | Rerun affected checks after integration. Walk a normal read and a delayed write/send in the diff: the read uses a shared path, the delayed side effect checks its captured origin. Record obsolete recovery handlers/tests removed and guards intentionally retained. Update user-facing docs/localization and affected telemetry contracts for the behavior actually shipped. Run the repository handoff gates and the live checks below on the identified candidate. The draft's validation section records the final pushed-head results; manual/live readiness gates remain outstanding.                                                         |

**Implementation mapping (2026-11-30, advised by `claude-opus-5.5`):** the seven
accepted checkpoints remain the plan; the lettered slices below do not expand its scope.
Advisor verdict: follow the mapping, **82/100 confidence**. The remaining technical risks
require direct effects checks for synchronous cutoff retirement, retained-registry exclusion
and originating Dashboard menu routing; they are not substitutes for passing tests.
Coordination decision (leader, 99% confidence): run disjoint files in parallel, but serialize
shared controllers/routers and teardown edits so every work-item commit has clear ownership.

- **R / `mai-code-2`, implementation committed; integrated checks pending:** agent
  `48d5a5d1-32c4-4352-a808-ae0dd072317f`. Enforce the existing pinned-account tree sign-in contract and add
  recovery/late-failure controls in the sign-in, client and auth tests. It is independent of W
  and F, but must not edit F's client implementation. The advisor recommended this model for
  the small source change and focused tests.
  **Done (2026-11-30), commit `b58b74501`:** tree recovery now rejects every different account
  ID, retaining the pinned-account success path and existing messages. Seven regressions
  cover account rejection, silent callbacks, same-account replacement and late-failure
  attribution. Decision: implement the operator's pinned-account contract without new wording;
  advised (`claude-opus-5.5`), review approved at 88% confidence. The changed acceptance test
  preserves exact pinned-session/startup assertions and adds zero-startup/unchanged-pin/hold
  assertions for rejection; no `TDD:` contract was weakened.
  **Interim host pass:** the three R suites passed within the R/W command below at
  `af8ace13b` plus the working changes; the combined command failed in W, not R.
  Build and affected suites are being rerun on the stabilized R/F1 candidate before
  claiming the integrated gate.
  **Stabilized host pass:** at `8c4854f0d` plus F1 working changes, `npm run build`
  passed (exit 0, 43 s), and the combined R/F1 command recorded below passed all
  302 tests in 11 files (5 s). Evidence: runner
  `cb8fea69-b6fd-4ce2-95b1-b2d18f2a7bb2`, corrected F1 rerun. R's same-account
  repair and late-failure tests are green; this still does not pass the live gates.
- **W / `mai-code-2`, host pass; integrated rerun pending:** agent
  `6b87164b-c07d-4fb5-a918-488b29840278`. Characterize held worker-token replies and evaluations across
  Disconnect/reconnect, including a valid-worker positive control and retained text. Own the
  manager/evaluator, PTY and execution tests; preserve `TDD:` contracts. Existing production
  guards should suffice; a discovered production lifecycle defect returns to the advisor.
  **Host fail (2026-11-30), revision `af8ace13b` plus R/W/F1 working changes:**
  `npx vitest run src/commands/signInAgain/signInAgain.test.ts src/documentdb/ClustersClient.test.ts src/documentdb/auth/MicrosoftEntraIDAuthHandler.test.ts src/documentdb/shell/ShellSessionManager.test.ts src/documentdb/playground/PlaygroundEvaluator.test.ts src/documentdb/playground/WorkerSessionManager.test.ts src/documentdb/shell/DocumentDBShellPty.test.ts src/commands/playground/executePlaygroundCode.test.ts`
  passed 601 tests in seven files but failed the new held-evaluation test in
  `PlaygroundEvaluator.test.ts` after 15 s, with one unhandled rejection: expected
  `Worker terminated`, received `The connection is unavailable.` The credential-cleanup
  assertion also failed. Evidence: runner `05e84afa-064f-49cb-95bb-5e07f6ac1441`
  (22.22 s). Technical diagnosis is assigned to the advisor; no production behavior or
  existing contract has been changed to make this failure disappear.
  **Done (2026-11-30), commit `4c5ff5fa2`:** added held-token and in-flight evaluation
  regressions. The first attempt latched before the evaluation reached the worker; advised
  (`claude-opus-5.5`), about 90% confidence, the correction waits for the actual `old`
  `sendEval` effect before teardown. Exact no-replay sequence, replacement reply count and
  silent pinned-account assertions are unchanged. No production behavior or existing
  `TDD:` contract changed.
  **Host pass:** at `d6be5ea89` plus W/F1 working changes,
  `npx vitest run src/documentdb/shell/ShellSessionManager.test.ts src/documentdb/playground/PlaygroundEvaluator.test.ts src/documentdb/playground/WorkerSessionManager.test.ts src/documentdb/shell/DocumentDBShellPty.test.ts src/commands/playground/executePlaygroundCode.test.ts`
  passed all 391 tests in five files (14.58 s), no failures/unhandled errors/TDD failures.
  Evidence: runner `05e84afa-064f-49cb-95bb-5e07f6ac1441`, corrected-test rerun.
  The root build also passed on the stabilized R/W/F1 working candidate (43 s);
  no test type errors remained. Integrated candidate rerun is still required.
- **F1 / `gpt-6.1-sol`, committed and host-verified:** agent
  `3c5e8387-8a8d-45bf-bd21-39c89459d597`. Reuse the existing binding-retirement cutoff as the one-way host
  lifetime end, with its reason and synchronous cancellation. Explicit teardown ends that
  lifetime before awaiting; same-account replacement does not. Detach retained surfaces from
  the active registry and cover absent/held clients and pending startup.
  **Review/checks fail (2026-11-30):** advised (`claude-opus-5.5`), changes requested at
  85% confidence. Failed storage removal must not leave kept tabs/old RPCs claiming the
  connection was removed; the detached-surface failure path needs truthful disconnected
  feedback without reviving the lifetime. This is an introduced regression, not an accepted
  cosmetic exception.
  At `af8ace13b` plus working R/F1 changes, `npm run build` failed after 55 s with TS2352
  in `src/commands/disconnect/disconnect.test.ts:190`: the new shell fixture lacks its
  required terminal and complete info. The F1 command above, preceded by the three R suites,
  passed 292/293 tests in 10/11 files (5 s), failing
  `keeps teardown scoped to the current registered surfaces for one cluster` because a new
  `it()` was nested inside it. Evidence: runner `cb8fea69-b6fd-4ce2-95b1-b2d18f2a7bb2`
  and advisor `873c8316-29fd-47c1-aa2d-ff9dce2f1254`. Neither failure is a `TDD:`
  behavior-contract failure; fix the fixture/registration, not the assertions.
  **Correction authorized by the advisor:** only the matching newest failed-removal
  retirement range can be corrected to `userDisconnected`, under the existing epoch/latch
  guard. Captured detached surfaces receive the truthful notice; their signals stay aborted
  and earlier/later lifetimes are untouched. Fix the shell fixture with complete proper types
  and move the surface test to top level. Worker rework is running; review and checks must rerun.
  **Rerun pass, review still pending:** at `8c4854f0d` plus F1 working changes,
  `npm run build` passed (43 s), and the exact command below passed 302/302 tests
  in 11/11 files (5 s). Evidence: runner `cb8fea69-b6fd-4ce2-95b1-b2d18f2a7bb2`.
  Advisor review then found a repeated-failed-Remove regression: a no-op retirement
  correction must not prevent the epoch/latch-guarded restoration of `userDisconnected`.
  Decision: advisor, 88% confidence, restore that latch unconditionally inside the existing
  guard and add two regressions; keep the exact-range correction and all supersession guards.
  This corrective slice must be checked and reviewed before F1 is committed.
  **Technical gate, no edits made:** the worker found that the new `laterGeneration`
  superseded-delete fixture keeps the epoch unchanged, so the unconditional restoration
  would change its latch/redisable expectations. The advisor must distinguish incidental
  fixture expectations from a real newer-lifetime protection before approving a correction.
  Preserve the epoch-superseded case and retirement-range immutability; do not weaken the
  newer-lifetime contract to make the tests green.
  **Gate resolved, advised (`claude-opus-5.5`), 85% confidence:** use the narrower helper
  eligibility contract instead of the unconditional caller proposal. A matching latest
  generation returns true even when its reason is already truthful; rewrite only
  `connectionRemoved`, never existing `userDisconnected`/`credentialsChanged`. Missing or
  later generations return false. The caller's existing epoch/latch/eligibility guards and
  both superseded-test branches stay unchanged. Add repeated-failure and already-ended
  reason cases; the operator's newer-lifetime contract is preserved without a new framework.
  **Done (2026-11-30), commit `b7fd8bff5`:** explicit teardown now synchronously retires the
  old host lifetime and detaches retained Collection/Document surfaces before async cleanup;
  same-account client replacement stays live. Direct stale RPC/background-effect tests have
  fresh-client positive controls. Failed storage removal restores truthful feedback without
  reviving the lifetime or touching earlier/later ranges; repeated failures remain retryable.
  Decisions: reuse the existing cutoff/cancellation boundary, advised (`claude-opus-5.5`);
  final exact revision approved at 90% confidence. Correct the introduced failed-removal
  feedback and idempotency defects within that boundary, advised at 85-88% confidence.
  No user wording, persisted schema or `TDD:` contract changed.
  **Final affected host pass:** at `dce388d99` plus final F1 changes,
  `npx vitest run src/documentdb/connectionBindingRetirement.test.ts src/documentdb/connectionTeardown.test.ts`
  passed 40/40 tests in two files (4 s, exit 0). Evidence: runner
  `cb8fea69-b6fd-4ce2-95b1-b2d18f2a7bb2`; final advisor
  `873c8316-29fd-47c1-aa2d-ff9dce2f1254`. The preceding root build and 302-test
  R/F1 run passed before the final small helper/test delta. Rerun the integrated candidate
  after F2/E/U/H; Dashboard native-menu coverage is still F2, not passed by F1.

  ```sh
  npx vitest run src/commands/signInAgain/signInAgain.test.ts src/documentdb/ClustersClient.test.ts src/documentdb/auth/MicrosoftEntraIDAuthHandler.test.ts src/documentdb/connectionTeardown.test.ts src/documentdb/connectionSurfaces.test.ts src/documentdb/connectionBindingRetirement.test.ts src/commands/disconnect/disconnect.test.ts src/webviews/documentdb/collectionView/collectionViewController.test.ts src/webviews/documentdb/collectionView/collectionViewRouter.test.ts src/webviews/documentdb/documentView/documentsViewController.test.ts src/webviews/documentdb/documentView/documentsViewRouter.test.ts
  ```

- **F2 / `gpt-6.1-sol`, running after F1:** agent
  `3c5e8387-8a8d-45bf-bd21-39c89459d597`. Route native Dashboard actions to the originating panel
  session, never a replacement panel; remove frozen panels from the live-panel lookup.
  F1/F2 are genuinely complex host lifecycle and cross-module work.
  **F2 pre-edit gate resolved:** the existing ordinary-unreachable/Retry-lock test predates
  D2. Advisor `4b1a9f9a-4c67-40c4-8e3f-2a8fcdeb5cbe`, 85% confidence, confirmed that
  it must now preserve same-account/no-replay coverage while allowing the next explicit
  native action without Retry. Keep explicit-end copy-only/frozen protections. NamespaceTable
  already has `configuration.dashboardSessionId`; no extra parent prop wiring is needed.
  The worker is implementing those scoped changes and its direct H1 mock dependencies.
  **F2 implementation returned; first host check failed:** at `95cd11d0a` plus F2/E
  working changes,
  `npx vitest run src/webviews/documentdb/clusterDashboard/clusterDashboardController.test.ts src/webviews/documentdb/clusterDashboard/clusterDashboardRouter.test.ts`
  passed 48/49 tests in one of two files (2.57 s runtime). The new
  `blocks frozen poll timers before acquisition, database calls or prompts and lets a fresh poll run once`
  failed before its behavior assertions because the VS Code mock lacked `authentication`.
  Source inspection confirmed neither suite nor test has a `TDD:` prefix; fix only the
  fixture, retaining the effect assertions. Evidence: runner
  `786c177f-56f7-4d20-9574-ac466cb4ac5a`. F2 advisor review and the fixture correction
  are active; no F2 pass is claimed.
  **Done (2026-11-30), commit `7417e01ea`:** native actions resolve the originating
  Dashboard session only; retained snapshots leave the live-panel index without deleting a
  newer panel. Ordinary failures do not lock the next explicit action. Decisions: advised
  (`claude-opus-5.5`), source approved at 88% confidence; poll evidence reviewed at 87%.
  Eight focused regressions were added; five scheduled frozen polls are explicitly awaited
  and resolved, with zero acquisition/DB effects and a fresh-poll positive control.
  The missing authentication fixture and two terminal `retry` expectations were corrected
  without relaxing zero-delete, reason, ordering or polling assertions.
  **F2 host pass:** at `b322b7463` plus F2/E/U1/H2 working changes, the same two-suite
  command above passed all 49 tests in two files (2.70 s). Evidence: runner
  `786c177f-56f7-4d20-9574-ac466cb4ac5a`. Final wave build also passed
  (43.19 s); integrated rerun remains required.
- **E / `gpt-6.1-sol`, running after F1 in parallel with F2:** agent
  `dfd29c24-8a4e-4f14-990e-6ad883077a38`. Ordinary Disconnect completes before either edit
  wizard. Preserve the epoch/latch across disconnected editing and both storage writes;
  cancellation or supersession writes nothing and partial failures remain visible.
  The settled internal interface is
  `ensureDisconnectedForEdit(clusterId: string, refreshTree: () => void): Promise<number>`.
  Capture its returned epoch after ordinary teardown, before wizard/storage reads; pass the
  epoch guard to the existing save path. Reuse `Disconnect?` and the approved
  `Disconnect and update` button, remove the obsolete post-save Shell notice, and retain
  the existing partial-save warning. No new persisted schema or general source parameter.
  Coordination decision: E's owned teardown/save/update files do not overlap F2's Dashboard
  files, so F1 approval is the actual prerequisite; F2 is not an edit dependency.
  **Partial implementation returned, not verified:** the worker added 35 cases and the
  ordinary-disconnect edit flow, then stopped on an idle-startup race: a new client can start
  during an unlatched idle wizard without changing its epoch. No completion is claimed.
  **Gate resolved:** advisor `06b2055c-d1d9-416f-a12c-7a2af7657e55`, 85% confidence,
  chose a behavior-preserving atomic pre-save predicate, not a new wizard hold or changed
  cancellation/presentation. Export `canSaveEdit(clusterId, epoch)` using matching epoch
  and either `userDisconnected` or the existing idle predicate; use it after prompts and
  in `canStart`. Registered disconnected shells must remain allowed under `userDisconnected`.
  The existing synchronous task guard/latch then excludes startup during both storage writes.
  Add concurrent-work/no-write cases and positive controls; the worker is finishing this correction.
  **E first host check failed:** at `b322b7463` plus E/F2/U1 working changes,
  `npx vitest run src/commands/updateCredentials src/commands/updateConnectionString src/commands/saveConnectionEdit.test.ts src/documentdb/connectionTeardown.test.ts`
  passed 143 tests and failed two failed-startup/disappearance positive controls (3.22 s).
  Their real startup error path hit a missing `vscode.CancellationError` in the fixture
  parser; the worker repaired only the parser fixture, keeping the original failure and
  zero/positive-save assertions. Evidence: runner `3b7b403c-c6b3-46fc-b2cf-23a2860b3158`.
  **E review:** advisor approved the atomic edit flow at 87% confidence, then confirmed
  that the existing Yes/Reconnect choice became a no-op after restoring `userDisconnected`.
  Correct it at 90% confidence: only a successful error-node Yes choice clears that hold
  before resetting errors and refreshing; No, failure and another hold never clear it.
  This honors the existing choice without reviving old views. Four regressions were added.
  **Done (2026-11-30), commit `1d971f4c1`:** ordinary Disconnect now precedes either edit;
  atomic save eligibility prevents newly started work from crossing an idle wizard, and the
  existing storage latch prevents mixed settings. Existing partial-save feedback is retained.
  Successful explicit Yes/Reconnect starts a fresh session; kept dirty tabs stay retired.
  Decisions: advised (`claude-opus-5.5`), core review 87%, final Reconnect correction
  approved at 92%. No temporary wizard hold, schema change or cancellation-policy change.
  New effect cases cover both actual command paths, failed startup, active/pending work,
  storage exclusion and the four Reconnect outcomes.
  **E host pass:** at `b322b7463` plus final E/F2/U1/H2 working changes, the exact E
  command above passed 149 tests in eight files (3.28 s), no failures. Evidence: runner
  `3b7b403c-c6b3-46fc-b2cf-23a2860b3158`. Final root build passed
  (43.19 s), including the typed fixture repairs. Integrated candidate rerun remains.
- **H1 / `mai-code-2`, after F1:** fence the shared client-operation callback and add C01
  effect-level regressions. **H2/H3 / `gpt-6.1-sol`, after F2:** propagate the captured host
  lifetime/cancellation through schema/model and Playground handoffs; serialize H2/H3 because
  they share the Collection router. The Sol slices involve multiple async side-effect boundaries.
  **H1 preparation returned:** agent `12d342e8-2c9c-42f2-b4d8-619c13473792` added nine
  create-command race/control cases in the new namespace-helper test file. No production
  code or existing tests changed and no tests were run. The shared source guard remains
  gated on F1 approval; preparation alone is not H host evidence.
  **H1 source implementation running after F1 approval:** the same `mai-code-2` worker
  now owns the shared last-synchronous operation check and the prepared namespace-helper
  tests. E/F2 use disjoint files. Review and focused runtime evidence remain pending.
  **H1 implementation returned:** the shared operation fence and nine effect cases are
  written. Direct-dependent Class mock fixtures need the new method; the H1 worker owns
  the five disjoint fixtures, and F2 owns its two Dashboard fixtures. No existing test
  assertions or behavior are being changed merely to accommodate a mock method. Advisor
  `789b6f3c-8f68-4bed-ba93-3fd0c2ec9d78` is reviewing the source boundary.
  **H1 Done (2026-11-30), commit `95cd11d0a`:** the shared binding check now runs after
  client resolution at the last synchronous point before the operation callback. Nine
  regressions cover stale creates, temporary holds, permanent retirement, same-account
  replacement and stale delete confirmation. Decisions: advised (`claude-opus-5.5`),
  source review approved at about 90% confidence; retain the existing failure-attribution path.
  Existing fixtures gained the required mock method without changing assertions.
  **H1 host pass:** at `a0cb19066` plus H1/F2/E working changes, the command below passed
  151 tests in seven files (4.55 s), no failures. Evidence: runner
  `14f3d87b-cf9c-40f6-96f0-3650c02abfd8`, advisor
  `789b6f3c-8f68-4bed-ba93-3fd0c2ec9d78`. H2/H3 and integrated rerun remain pending.

  ```sh
  npx vitest run src/commands/runBoundNamespaceCommand.test.ts src/commands/dashboardBoundCommands.test.ts src/commands/importDocuments/importDocuments.test.ts src/webviews/documentdb/collectionView/collectionViewController.test.ts src/webviews/documentdb/documentView/documentsViewController.test.ts src/webviews/documentdb/documentView/documentsViewRouter.test.ts src/documentdb/ClustersClient.test.ts
  ```

- **H2 / `gpt-6.1-sol`, implementation running:** agent
  `b07a97fc-1db9-4155-9be9-3983e34df17c`; planned by advisor
  `77bcdc61-58c3-480b-8775-0fee9bcbe27b` at 88% confidence. The sole producer is
  Collection View, so `QueryGenerationContext` replaces `clusterId` with required
  `binding: ConnectionBinding` and `signal: AbortSignal`. Capture the origin before
  availability, but create the operation-epoch guard afterwards so same-account replacement
  stays usable. Guard every sample; cancellation reaches the existing post-model-selection
  send fence. Catch typed unavailable inside the telemetry callback rather than letting it
  be swallowed, and pass client cancellation from QueryEditor.
  **Done (2026-11-30), commit `54e890813`:** captured-origin sampling and combined
  cancellation now fence schema/model side effects; typed unavailability and original
  cancellation cross the telemetry wrapper correctly. Decisions: advised
  (`claude-opus-5.5`), initial review 85%, final model-boundary correction approved at 90%.
  Preserve DB epoch guards, but use the lifetime/request signal around the model call so
  same-account repair does not discard a valid result. Twenty-four new effect cases include
  same-account replacement, stale sampling, post-selection zero sends and ignored-abort replies.
  The new cancellation assertion was corrected to `stepName`, not the generic translated message.
  **H2 host pass:** at `b322b7463` plus working changes, `npm run build` passed
  (43.19 s) and the three-suite H2 command passed 31 tests (4.07 s) before the final two
  model cases. At `52a70c00b` plus final H2 changes,
  `npx vitest run src/commands/llmEnhancedCommands/queryGenerationCommands.test.ts`
  passed all 14 generator cases (4.15 s). Evidence: runner
  `9a70e0df-465b-417f-9b58-3a680ee602b0`; integrated rerun still required.
- **H3 / `gpt-6.1-sol`, exact contract settled; queued after H2:** advisor follow-up,
  85% confidence, reuses `DocumentDBShellPty._disconnectRevision`, not the host epoch.
  Same-account recovery does not change that counter; explicit teardown does. A retained
  Shell's links capture origin at click and remain unbound after any Disconnect.
  Required `PlaygroundHandoffOrigin` has four cases: binding plus optional original pin/signal;
  shell fingerprint/pin with an `isCurrent()` counter check; saved tree origin with epoch;
  or none for anonymous/uninitialized/disconnected Shells. The saved case has no fingerprint
  because no identity was captured. Validate after document display, remove any restored
  connection on rejection, and preserve the supplied original pin using the existing service API.
  No new lifetime framework or `PlaygroundService` change is authorized.
  **H3 implementation running:** the same Sol worker starts only after the H2 commit,
  with exclusive ownership of the shared Collection router. Docs-only P work is independent.
  **H3 source review approved, 87% confidence; checks failed:** thirty effect cases were
  added across six tests. At `1a1c6ceff` plus H3 working changes, `npm run build` failed
  (47.31 s) with twelve TS2352 diagnostics from incomplete Uri/TextDocument fixtures in
  four new/extended test files. The nine-suite H3 command below passed 395 tests and failed
  eleven (16.43 s): the new Playground/index table cases accumulated earlier spy calls.
  Exact-once and anonymous-no-warning assertions must stay; fix fixture types and clear each
  owned mock's history between cases. No product logic change is indicated by these failures.
  Evidence: runner `25c30672-1fd3-44ee-b249-979bd51c8647`, advisor
  `77bcdc61-58c3-480b-8775-0fee9bcbe27b`. Source approval is not a host pass.
  **Done (2026-11-30), commit `c640d447d`:** all four handoffs capture their originating
  lifetime/pin before document-opening awaits. Rejected handoffs clear any restored binding
  but retain text. Anonymous/missing/ended Shell origins stay unbound; same-account Shell
  recovery uses the existing PTY disconnect counter rather than the host recovery epoch.
  Decision: advised (`claude-opus-5.5`), exact source approved at 87% confidence; retain
  existing explicit re-pick and the service API, without a new framework or worker pin removal.
  Thirty regressions were added. Proper existing Uri/document builders and per-case mock
  cleanup fixed the fixture failures without changing production logic or effect assertions.
  **H3 host pass:** at `1a1c6ceff` plus final H3 changes, `npm run build` passed
  (exit 0; precise wall duration not reported by runner), and the nine-suite command below
  passed all 406 tests in nine files (15.29 s). Evidence: runner
  `25c30672-1fd3-44ee-b249-979bd51c8647`. Integrated candidate rerun remains required.

  ```sh
  npx vitest run src/commands/playground/newPlayground.test.ts src/documentdb/playground/PlaygroundService.test.ts src/documentdb/playground/PlaygroundEvaluator.test.ts src/documentdb/shell/ShellTerminalLinkProvider.test.ts src/documentdb/shell/ShellSessionManager.test.ts src/documentdb/shell/DocumentDBShellPty.test.ts src/commands/openInteractiveShell/openInteractiveShell.test.ts src/webviews/documentdb/collectionView/collectionViewRouter.test.ts src/webviews/documentdb/collectionView/indexesTab/indexViewRouter.test.ts
  ```

- **U1 / `mai-code-2`, running after F1 in parallel with F2:** agent
  `559eab2f-1c5b-4190-9c53-0e959a8c756e`. Terminal notice only, X/copy without writes, ordinary
  recoverable errors without freezing, and rendered-scenario updates. Exclude F2's Dashboard
  row/session wiring from parallel ownership. **U2 / `mai-code-2`, after H2/H3:** remove
  obsolete host Retry/unlock procedures and protocol; shared routers/controllers require serialization.
  Coordination decision: F2's existing session configuration makes its files disjoint from U1.
  Keep the approved notice and existing translated repair instruction, removing only the obsolete
  Retry clause rather than introducing new recovery prose; uncertain-write cautions remain.
  Rendered runs stay last, on the integrated candidate, not during parallel source edits.
  **Close-path gate resolved:** advisor `439e40a0-1e6c-4d2a-9322-3c127897f0e9`,
  85% confidence, approved temporary close-only use of the existing recovery RPC for U1.
  The hook accepts only `{ action: 'close' }`; keep dirty confirmation, cancellation,
  double-click guard and translated close failures. U1 must remove all Retry/unlock calls from the UI.
  U2 must replace this with a dedicated `closeView` procedure and remove the old protocol,
  including its action field, after H2/H3. This is an intermediate compatibility slice,
  not final protocol-removal evidence.
  **U1 review/checks:** the one-way notice, close confirmation and stale-text protections
  are present, but the advisor found repeating Dashboard recoverable-poll toasts and a
  stale-close busy flag. Fix only failed-sample accounting for nonterminal polls and clear
  the busy flag when still mounted; preserve the latest notice. A poll scenario and the
  close-race assertion were added.
  At `b322b7463` plus working changes, the wave `npm run build` failed (43.16 s) on
  13 E test-fixture overload/unused-import diagnostics and one U1 deferred-resolver type.
  U1 unit command passed 20/25 tests (11.01 s); five Document View normal-save/dirty/ID/error
  cases failed and require root-cause diagnosis, not assertion changes. The browser manifest
  command passed 47 tests (1.96 s), which is not rendered proof. Evidence: runner
  `35fcbb46-f009-4eeb-90ee-cae3703b37de`. Owners are fixing the typed fixtures and the
  advisor is investigating valid Save completion suppression.
  **Done (2026-11-30), commit `674ab9c41`:** terminal tabs keep a copy-only notice;
  ordinary recoverable failures no longer lock the tab, and the UI has no Retry/unlock.
  X only hides the notice. Close retains confirmation, dirty warning, cancellation and
  error feedback through the temporary close-only RPC, pending U2 removal.
  Decisions: advised (`claude-opus-5.5`), final source review 85%. Corrected the introduced
  unstable callback dependency that falsely marked normal rerenders disposed (90%
  diagnosis); existing Save/dirty/ID/error assertions are unchanged and all pass.
  Repeating recoverable polls count failed samples without toasts; Close always clears its
  busy flag while mounted. The new poll scenario waits for handled failed-sample readiness
  rather than racing an exact repeating call count.
  **U1 unit/fixture pass:** at `b322b7463` plus the corrected working changes, the four
  UI suites passed 25/25 tests (10.62 s), including the five previously failing Save cases.
  At `52a70c00b` plus U1 changes, the browser-manifest command passed 47/47 tests
  (2.36 s), with 189 routes including the new three-theme poll scenario; only incidental
  total counts changed. Evidence: runner `35fcbb46-f009-4eeb-90ee-cae3703b37de`.
  Root build passed in the same wave before the final small hook/scenario correction.
  **Rendered U, final U2 protocol and integrated checks remain pending.**
  **U2 implementation running:** `mai-code-2` agent
  `efa3a45f-b1e8-4d2a-882d-36cdc2232126`, after H3 commit. Advisor mapping approved
  at 85% confidence: dedicated no-input `closeView` disposes the original controller;
  remove old recovery callbacks, request/response/action types and Retry episodes. A shared
  terminal-reason predicate preserves the exact prior terminal/recoverable split. Keep
  frontend dirty confirmation and all F/E/H guards unchanged. The automatic RPC event
  becomes `...closeView`; `unavailableReason` enrichment is unchanged.
  **Blocked (2026-11-30), CONTENT-POLICY:** U2 returned 27 changed files and three
  added close-router tests, with no build or runtime validation. Its final inspection
  reported organization content exclusions for `src/webviews/`,
  `src/webviews/documentdb/`, `documentsViewRouter.test.ts` and
  `src/documentdb/connectionBindingRetirement.ts`. No alternate access, reconstruction
  or validation that would access excluded code is authorized. U2 remains uncommitted
  and unverified; its worker's zero-symbol claim is not an integrated verdict.
  Further inspection, integrated/rendered checks, final pre-review and publication are
  blocked until the organization policy administrator reviews access. Do not mark the PR
  ready or infer a pass from earlier candidate checks. The already committed work through
  `c640d447d` and docs commit `1a1c6ceff` remains separate from this unfinished slice.
  **Access restored and Done (2026-11-30), commit `6bcf634e7`:** the operator confirmed
  administrator restoration; a direct source read succeeded before normal checks resumed.
  U2 removes the obsolete recovery/action protocol and supplies dedicated no-input
  `closeView` RPCs. Three close-router cases prove disposal does not acquire a client or
  revive a retired binding. Decision: advised (`claude-opus-5.5`), final corrections
  approved at 90% confidence. Unique retirement IDs prevent test-state pollution, and the
  hook retains the prior fire-and-forget callback shape with its existing error/busy guards.
  No assertions were weakened. Automatic telemetry uses the new close procedure name.
  **Integrated host/unit pass:** at `9222ec8f1` plus final U2 changes, `npm run build`
  passed (7 s), all 1,157 tests in the 51 affected suites passed (31.58 s), and the
  browser-manifest command passed 47/47 tests (1.30 s). Evidence: runner
  `82a22618-e841-49f1-af0c-df4bb76f3613`, corrected integrated run. Rendered and live
  results are separate; this is not a packaged or expiry pass.
  **Latest endpoint clarification (2026-11-30):** the organization administrator restored
  source access before this runbook was written; that updates the access prerequisite, not the
  historical fact that U2's earlier inspection was content-restricted. H3 source is committed
  at `c640d447d`; U2 remains pending review and integrated validation. Source access is no longer
  a blocker. Manual live gates and the missing dedicated environments do not block an
  implementation commit, the authorized stacked draft PR, or execution of Case 2; they block
  readiness. Do not infer that any such commit, PR, Case 2 run, or manual pass has occurred from
  this documentation clarification.
- **P / `mai-code-2` documentation, `mai-code-2-flash` checks:** align only directly affected
  docs/contracts, rerun the integrated effects, collect rendered and packaged evidence, and
  preserve separate live gates. The authorized order is implementation push and stacked
  draft PR, then Case 2, then readiness only if all required gates and pre-review pass.
  **Case 1 integrated pass (2026-11-30):** the candidate containing the committed U2
  source passed the build, 1,157 focused runtime tests and 47 fixture-manifest tests.
  The exact root focused command follows. Publication is authorized now; Case 2 follows
  the implementation push even with manual gates outstanding. The draft must not imply
  readiness, final AI pre-review, packaged activation or live evidence that has not run.

  ```sh
  npm run build
  npx vitest run src/documentdb/ClustersClient.test.ts src/documentdb/auth/MicrosoftEntraIDAuthHandler.test.ts src/commands/signInAgain/signInAgain.test.ts src/documentdb/shell/ShellSessionManager.test.ts src/documentdb/playground/PlaygroundEvaluator.test.ts src/documentdb/playground/WorkerSessionManager.test.ts src/documentdb/shell/DocumentDBShellPty.test.ts src/commands/playground/executePlaygroundCode.test.ts src/documentdb/connectionTeardown.test.ts src/documentdb/connectionSurfaces.test.ts src/documentdb/connectionBindingRetirement.test.ts src/commands/disconnect/disconnect.test.ts src/commands/updateCredentials src/commands/updateConnectionString src/commands/saveConnectionEdit.test.ts src/commands/runBoundNamespaceCommand.test.ts src/commands/dashboardBoundCommands.test.ts src/commands/importDocuments/importDocuments.test.ts src/commands/llmEnhancedCommands/queryGenerationCommands.test.ts src/services/copilotService.test.ts src/commands/playground/newPlayground.test.ts src/documentdb/playground/PlaygroundService.test.ts src/documentdb/shell/ShellTerminalLinkProvider.test.ts src/commands/openInteractiveShell/openInteractiveShell.test.ts src/webviews/_integration src/webviews/components/DisconnectedOverlay.test.tsx src/webviews/documentdb/useBoundViewRecovery.test.tsx src/webviews/documentdb/documentView src/webviews/documentdb/collectionView/collectionViewController.test.ts src/webviews/documentdb/collectionView/collectionViewRouter.test.ts src/webviews/documentdb/collectionView/indexesTab/indexViewRouter.test.ts src/webviews/documentdb/clusterDashboard
  npx vitest run --config build/verification/browser/vitest.config.ts build/verification/browser/scenarios.test.ts
  ```

  **Documentation slice Done (2026-11-30), commit `1a1c6ceff`:** aligned the feature
  intent/index, user manual, existing unpublished 1.2 draft and shared cluster skill with
  one-way teardown and live same-account repair. Removed Retry-unlock/revival and post-save
  Shell-choice instructions; no new release, screenshots or announcement. The feature README
  links this ledger instead of duplicating per-slice progress. Telemetry documentation required
  no change for this slice. Decisions: leader review, 95% confidence, keep public instructions
  concise and verification records here; no design deviation. Docs-only; no checks required.
  **Live blocked, operator response (2026-11-30):** an authorized disposable Entra target is
  unavailable; the operator will have manual tests performed at a selected candidate checkpoint.
  A dedicated physical sleep/wake environment is unavailable. Deterministic implementation
  continues; these responses are not live passes or permission to waive required readiness gates.
  **Prerequisite evidence:** runner `f2f3b0ec-2762-4135-b213-b7778305f791` verified an
  integrated browser page at `about:blank` (`readyState: complete`). Direct cached Chromium
  launches failed because `libatk-1.0.so.0` is missing; pinned VS Code 1.109.0 is cached and
  the X11 display socket is reachable, but packaged activation is untested. Use the working
  integrated browser for U; attempt candidate packaged checks or matching candidate CI for P.
  Neither a blank-page check nor an old VSIX is candidate rendered/activation/live evidence.
  **Delivery preflight (2026-11-30):** origin's feature branch is still
  `1e362403b`; it lacks the two pre-existing baseline commits through `3d66aa937`.
  The new implementation branch has not been pushed and has no PR yet. Publish the exact
  baseline to the feature ref before opening the stacked PR, so its diff contains only this
  work. Parent #1136 uses milestone 1.2.0. Live gates block readiness, not publication
  of the authorized draft or Case 2 execution.
  Cached Linux VS Code 1.109.0 cannot even report its version: exit 127, missing
  `libatk-1.0.so.0`. No system installation was attempted on this shared host. Actual candidate
  packaged activation must use a working isolated runtime or matching full CI; a draft's
  default fast CI tier is not that evidence. The repository has an explicit full-tier CI
  request workflow. Evidence: runner `bb424424-de74-4168-9f05-f12f723fe609`.
  Final AI pre-review remains a separate gate; per-item approvals do not pass it.
  **Published draft (2026-11-30):** [#1149](https://github.com/microsoft/vscode-documentdb/pull/1149),
  base `feature/connection-lifecycle`, milestone 1.2.0, first pushed head
  `c4cc00e5663312e0f6a3002d936e13ccf30ad80b`. The feature baseline was safely advanced
  to `3d66aa937` separately. All implementation and the detailed manual runbook were committed
  before publication. The operator explicitly authorized full CI while retaining draft status;
  run [46452303937](https://github.com/microsoft/vscode-documentdb/actions/runs/46452303937)
  targets that first head, not later generated changes.
  **Case 2 first post-push run:** at `c4cc00e56`, `npm run l10n`,
  `npm run prettier-fix`, `npm run l10n:check`, `npm run build`,
  `npm run typecheck:tests` and `npm run package` passed. Strict package-test type-checking
  passed separately (17.169 s). Lint failed on eleven test-only import-type/unnecessary-cast
  findings. Full `npx vitest run` passed 10,448 tests with one skipped, but one of 458 suites
  could not load: `ClusterItemBase.test.ts` omitted the `AzureWizardPromptStep` dependency
  from its partial azext mock. This is a failing suite, not a full runtime pass.
  Formatting and localization output was committed separately as `37917fc74`; the mechanical
  lint and mock-load repairs are in progress. Evidence: runner
  `241b37a8-7866-4868-805f-274116b2843b`; all eight requested commands ran.
  The intermediate VSIX packaged successfully, but is not the final candidate artifact.
  **Rendered attempt, not a lifecycle pass:** runner
  `45ca6ac4-9aa9-443f-aebb-82f1dd848693` attempted 27 affected routes across three themes
  on first pushed head `c4cc00e56` (source hash
  `cd5c27f83944864115f422ec1f7463079cbd65218a1f68e8ca41d03e5431a5bc`).
  Only Document View default routes completed their layout assertions (3/3).
  Collection routes timed out at readiness; dirty/stale Document scenarios timed out replacing
  Monaco contents or lost execution context; Dashboard scenarios showed readiness/healthy-status
  or held-reply-release mismatches. The lifecycle effect assertions were not established.
  Do not attribute every mismatch to the product or environment without evidence, and do not
  claim rendered X/copy/no-save or same-tab recovery passed. The runner stopped its own Vite
  server and browser page. Keep rendered/workbench verification outstanding in the draft and
  use the detailed manual runbook below; deterministic host evidence remains separately valid.
  **Case 2 repair review:** the six changed test files replace prohibited inline module types
  and unnecessary assertions without changing test expectations. The tree suite now forwards
  real azext exports while retaining its custom telemetry/error mocks. Namespace imports that
  accidentally included repository-restricted null helpers were replaced with the existing
  opaque-export record pattern. The focused six-suite repair run passed 135 tests; a final lint
  check and complete post-push Case 2 rerun follow. No production behavior was changed.
  **Integrated path walk:** ordinary Collection reads still use `ClusterSession` and the shared
  `runWithClient` resolution path. Delayed writes are fenced immediately before the operation
  callback; query generation carries the originating lifetime/request signal through sampling
  and the post-model-selection send boundary. Playground handoffs validate their captured
  origin after document-opening awaits. Same-account client replacement does not retire the
  logical lifetime. Intentionally retained safeguards are physical-client generation attribution,
  startup/operation epochs, current holds, fingerprint guards, worker Entra pins and cancellation.
  Removed mechanisms include the Retry/unlock RPC/action protocol, revival of explicitly ended
  views, redundant post-save teardown and the post-save Shell choice.
  **Delivery policy:** the final test/format repair commits are pushed before rerunning all eight
  Case 2 commands. The draft PR's validation section and linked CI runs carry the exact final
  head/VSIX receipt and results. These receipts do not turn unrun manual, rendered or author
  pre-review gates into passes; #1149 must remain draft.
  **E/H/U pre-edit baseline pass:** at `8c4854f0d` plus F1 working changes,
  the command below passed 167 tests in 14 files (12.82 s). The distinct browser-manifest
  command passed 47 tests in one file (1.28 s). No missing paths, failures or `TDD:`
  failures. Evidence: runner `83db6668-3669-435b-b1a0-76a8ed2c89d0`.
  These are host/fixture baselines, not rendered U or candidate P gates.

  ```sh
  npx vitest run src/commands/updateCredentials src/commands/updateConnectionString src/services/copilotService.test.ts src/commands/playground/newPlayground.test.ts src/documentdb/playground/PlaygroundService.test.ts src/documentdb/shell/ShellTerminalLinkProvider.test.ts src/webviews/documentdb/useBoundViewRecovery.test.tsx src/webviews/components/DisconnectedOverlay.test.tsx src/webviews/documentdb/documentView/documentView.test.tsx src/webviews/_integration/describeUnavailableConnection.test.ts
  npx vitest run --config build/verification/browser/vitest.config.ts build/verification/browser/scenarios.test.ts
  ```

**F shared boundary:** `retireConnectionBindings(clusterId, generation, reason)` records
an ended lifetime without lowering its cutoff; `getRetiredBindingReason(binding)` preserves
the first end reason; `getBindingLifetimeSignal(binding)` aborts synchronously on teardown.
On failed Remove, correct only the matching latest retirement range to the truthful
`userDisconnected` reason; its lifetime remains permanently ended.
`ClustersClient.assertBindingActive(binding)` rejects ended lifetimes or current holds at
side-effect boundaries. `takeConnectionSurfaces(clusterId)` removes and returns the active
surfaces, so an old frozen snapshot is not closed by the next session's Close all.
Keep the existing internal physical generation and binding guards until replacement coverage
exists; no second general-purpose lifetime framework or worker-pin removal is authorized.

For each completed slice update **its row** with status, revision, exact command or test name,
observed result and a short evidence pointer. Use `pass`, `fail`, or `blocked: <prerequisite>`;
where layers differ, record them separately (e.g. `host pass; live blocked: test account`).
A rerun on a different revision needs its own result. Report failures, fix and rerun, or give
the smallest reproducible blocker and continue independent rows. The orchestrator owns the
integrated verdict; a worker's “done” or a green suite from the pre-change baseline is not it.

#### Manual-test follow-up (2026-11-30, 20:25 UTC)

The operator reported three follow-ups on the same draft. These are three additional accepted
items, not a reinterpretation of the original seven checkpoints. Baseline `2f704aaad` has the
previously recorded passing Case 1, Case 2 and matching full CI; no tracked edits were present
at this follow-up's intake. The unrelated relay/telemetry directories remain out of scope.

- **FUP-1 — contextual edit prompt; committed/verified (`mai-code-2`):** explain in the shared
  Disconnect-and-update modal that credentials and connection strings can only be updated
  while disconnected. Keep the existing heading/button and all teardown/cancellation guards.
  Acceptance: both commands use the same explanatory path; ordinary Disconnect is unchanged.
  **Done (2026-11-30), commit `e1757115d`:** added the shared modal detail,
  "You can only update credentials or the connection string while disconnected." The original
  heading, button and teardown guards are unchanged. Decision: operator's requested wording
  context, implemented directly; leader review 98% confidence. Existing real-dialog assertions
  now include the explanation.
- **FUP-2 — direct clean-view close; committed/verified (`mai-code-2`):** Close view dismisses
  Dashboard, Collection View and clean Document View without a confirmation. Preserve the
  existing warning, cancel, busy and error handling when Document View is dirty. This is the
  operator-approved clarification recorded under decision 0032.
  **Done (2026-11-30), commit `dcbf37fd8`:** confirmation runs only with the existing dirty
  flag. Default/clean views close directly; dirty confirm, cancel, busy and failure protections
  remain. Two focused cases assert zero confirmation RPCs and exactly one close for clean views.
  Decision: operator's explicit clean-versus-dirty behavior; leader review 97% confidence.
  **Combined focused pass:** at `2f704aaad` plus both follow-ups, the teardown/update/save and
  overlay/hook/Document suites passed 170 tests in 11 files (12.29 s). Evidence: runner
  `03fdc6df-e172-48e9-82b4-e88d7c893512`. Root build follows the Playground slice.
- **FUP-3 — truthful Playground status; committed/verified (`mai-code-2`):** the CodeLens must
  stop claiming Connected after explicit Disconnect without needing a failed Run first.
  Preserve file text, selected connection metadata where appropriate, pinned-account recovery,
  execution holds and no automatic replay. Advisor diagnosis (`claude-opus-5.5`, 85%
  confidence): display used only the selected-connection map, while Run checks a lifecycle hold.
  Add a lazy internal latch-change event and reuse the service's existing disposable state-change
  notification to refresh CodeLens/status bar. A shared service predicate distinguishes only
  explicit `userDisconnected`, without altering selection, saved bindings or other recovery holds.
  The existing information action must also describe that state truthfully. This is presentation
  synchronization, not new connection or execution policy.
  **Done (2026-11-30), commit `39be627c4`:** the lazy host latch event forwards through the
  service's existing disposable state notification. CodeLens, status bar and the information action
  share the explicit-disconnect predicate. Selection, file text, pins, remembered bindings and Run's
  execution guard are unchanged. Ten regressions cover immediate refresh before Run, retained
  selection, unlatch recovery, other holds, disposal and truthful information/switch actions.
  Decision: advised (`claude-opus-5.5`), implementation reviewed and approved at 88% confidence.
  **Combined Case 1 pass:** at `dcbf37fd8` plus the final Playground changes, `npm run build`
  passed (44.305 s) and the command below passed 587 tests in 25 files (13.664 s). Evidence:
  runner `dbf71ff3-5eeb-4e81-9301-b59b48c73cbe`. No runtime failures or contract changes.

  ```sh
  npx vitest run src/documentdb/playground src/commands/playground src/documentdb/ClustersClient.test.ts src/documentdb/connectionTeardown.test.ts src/commands/updateCredentials src/commands/updateConnectionString src/commands/saveConnectionEdit.test.ts src/webviews/components/DisconnectedOverlay.test.tsx src/webviews/documentdb/useBoundViewRecovery.test.tsx src/webviews/documentdb/documentView/documentView.test.tsx
  ```

The first two slices own disjoint source/tests and run independently of Playground changes.
Focused coding verification is Case 1. The operator subsequently chose to push the follow-up
commits to draft #1149 and rerun Case 2 after that push. Previous-head Case 2 results remain
historical until the new requested full run completes; manual/live readiness gates stay pending.

**Follow-up post-push Case 2, first run:** on `117e9cce5`, localization, formatting,
localization check, lint, build, strict `typecheck:tests` and packaging passed. The full runtime
suite passed 10,493 tests but failed eight setup-dependent cases in
`TDD: CollectionNameCache`: its automatic client mock omitted the new latch-change subscription.
The operator explicitly approved a **mock-only update, keeping every TDD assertion unchanged**.
No contract expectation or production guard is being weakened. That fixture repair and its
focused verification must be committed/pushed before repeating the full eight-command run.
Final follow-up head, Case 2 outcomes and VSIX receipt are recorded in draft #1149.
The next post-push run on `a9d540c83` passed all 10,501 runtime tests (one skipped),
localization, formatting, lint, strict package-test type checks and packaging, but root build
rejected Vitest's getter-spy overload for a function-valued event getter. The mock fixture uses a
typed property descriptor instead; the event contract and every TDD assertion remain unchanged.
Root build, lint and the focused fixture must pass before publishing that typing correction.

**Short manual retest for this feedback (not yet run by the agent):** open each update command on
a connected disposable target and verify the shared explanation before accepting or cancelling.
Disconnect with kept views, then Close view on Dashboard, Collection View and a clean Document:
each should close directly. A dirty Document must still allow cancelling the unsaved-changes
warning. With a selected Playground open, invoke Disconnect and do not run it first: both its
connection CodeLens and status bar should show Disconnected while the file and selection remain.
Run must still be blocked; tree Reconnect should refresh the label without automatically executing
the script. These observations supplement, not replace, the longer A–H live verification below.

#### Evidence the agent collects directly

- **Host/race evidence:** run the affected suites with `npx vitest run <paths>`. Use deferred
  promises at real production boundaries, fake timers only for timers, and spies at the _effect_
  (driver write, prompt, worker reply, model send). Don't infer “nothing happened” from an empty
  screen or a cancelled return value. Never try to undo an operation already sent.
- **Rendered UI evidence:** adapt the checked-in [`disconnected-dirty`, `stale-save-after-reconnect`
  and Dashboard `disconnected` scenarios](../../../../../build/verification/browser/scenarios.ts);
  some fixtures currently expect Retry. Test both X/copy on a frozen tab and same-tab recovery
  on a still-live one. Run `npm run watch:views` on port 18080 and drive the affected routes with
  the [L2-dev Playwright runner](../../../../../build/verification/README.md#l2-dev-source-scenarios).
  Retain the route, readiness, assertions, errors and relevant RPC call counts; stop the server
  afterwards. The manifest test below validates fixtures, **not** rendered behavior. Browser RPCs
  are fixtures: pair U with F's real host code tests rather than claiming end-to-end coverage.

  ```sh
  npx vitest run --config build/verification/browser/vitest.config.ts build/verification/browser/scenarios.test.ts
  ```

- **Packaged/live evidence ([OP-6 and CP-5](./01-dev-plan.md#pr-f-featureconnection-lifecycle--main)):**
  use an authorized test cluster, disposable data and an isolated VS Code profile. Use an existing
  matching VSIX for baselining when available; identify the final artifact by SHA/version and hash.
  At handoff run the Case 2 list; use the [packaged checks](../../../../../build/verification/README.md)
  or matching CI results for VSIX contents and activation. Activation alone does not test renewal.
  Drive the actual workbench when available, including both worker paths and a blocked transfer.
  For OP-6 record separately: continuous queries for ~90 min across expiry without a prompt;
  a dirty document idle ≥2 h with `retrywrites=false` and **Save as the first DB operation**, no
  warm-up read; genuine sleep/wake across expiry; Shell and Playground use after expiry. Use
  separate sessions for continuous traffic and first-write idle; pause incidental Dashboard
  traffic on the idle target. Capture elapsed time, sanitized callback evidence, prompt count,
  operation count and observed outcome per surface. Follow the existing telemetry gate for
  ingestion; local emission is not proof of ingestion.

  ##### Manual OP-6 / CP-5 execution runbook — NOT RUN for the candidate

  **Gate status and scope:** every group below is **NOT RUN** until a tester returns the evidence
  requested in that group for the candidate identified in A. Pending manual evidence blocks
  readiness only; it does not block publication of the authorized draft PR or the Case 2 checks.
  Never copy a pass from another revision, package, profile, machine or account. Fake clocks,
  mocked tokens, socket interruption or screenshots of a completed UI do not satisfy an expiry
  gate; VM/simulated suspend does not satisfy the physical sleep/wake gate; local telemetry
  emission does not satisfy ingestion.

  **Common safety boundary:** use only an authorized, disposable, non-production Entra-backed
  DocumentDB test database and collection. The authorized administrator supplies two harmless
  test documents and the normal test connection; do not request or record passwords, tokens,
  access-token contents, tenant secrets or a complete connection string. Keep screenshots,
  notes and logs free of account details, host names, resource IDs and database contents beyond
  synthetic manual-test markers. Use the test ID instead of a person's name or email address.
  Stop on a wrong target before saving, creating or deleting anything.

  Run A–H in the order below, but use a fresh session for each runtime group as stated. A is
  common candidate preflight, B is continuous use, C is an independent first-write-after-idle
  run, D is an independent physical sleep/wake run, E is an independent forced-repair run, F is
  an independent teardown matrix, G is independent worker/workbench verification and H is
  receipt/ingestion verification. A candidate may have mixed results; each group has its own
  `pass`, `fail` or `blocked` result.

  ###### A. Isolated candidate and safe baseline (NOT RUN)

  **Prerequisites**
  - The leader has supplied, for the candidate only: the candidate ID, exact commit SHA, VSIX
    file name/version and expected SHA-256. Blank fields remain blocked; do not invent them.
  - The operator is authorized to use a disposable Entra test database and collection containing
    two synthetic documents. The account used to establish the connection is recorded under a
    neutral alias such as `account-A`; use the same underlying account throughout A–G.
  - A separate VS Code user-data directory or isolated VS Code Profile is available. It must not
    inherit credentials, extensions, settings or synced state from the tester's normal profile.

  **Ordered steps**
  1. Assign `A-<candidate>-<UTC-date>-01` as the run's test ID. Record UTC start time, OS and
     OS build, VS Code version, hardware class, and authentication path (`interactive Entra`,
     `silent cached Entra`, or another candidate-supported path). Record `Entra account alias A`
     only; do not record the sign-in address.
  2. Calculate the VSIX SHA-256 with the operator's local hashing tool. Record the result, VSIX
     file name/version, candidate ID and commit SHA. Mismatch against the supplied tuple means
     `fail`; a missing expected value means `blocked`.
  3. Install that VSIX into the isolated profile and enable only the extensions needed for the
     test. Reload once and record the installed extension version. Do not continue if it differs
     from the candidate tuple.
  4. Establish the named, disposable connection with the approved account. In the collection,
     verify that the two expected synthetic documents are present, then record their count
     without copying document IDs or real field values.
  5. Open a Collection View. Enter the synthetic filter for the two documents and select
     **Find Query**. Open a Cluster Dashboard. Open one document, make a synthetic local-only
     marker change and keep it dirty; capture the text without saving. Open an Interactive
     Shell and run one read-only command, for example
     `db.<collection>.findOne({ manualRun: "<test ID>" })`. Open a Query Playground, use the
     same read-only shape in one block and select **Run** or press `Ctrl+Enter`.
  6. Before saving anything, confirm that the Collection query, Dashboard, dirty Document draft,
     Shell result and Playground result retain the expected state. Record one prompt counter
     (zero is expected) and one database-operation counter for the baseline. Count only explicit
     user operations plus any clearly attributable database callback observed in sanitized logs;
     do not count UI redraws or keystrokes as database operations.

  **Pass / fail / uncertain**
  - **Pass:** one matching candidate is installed in an isolated profile; all five surfaces are
    usable; the draft is still dirty and unchanged; the baseline has no background sign-in prompt;
    records contain no secret or personal data.
  - **Fail:** candidate mismatch, wrong target, unexpected prompt, lost dirty text, an operation
    unexpectedly writes, or a surface cannot use the same account alias and target.
  - **Uncertain:** any result depends on a blank profile check, unidentified server, missing
    operation counter or sensitive value removal. Mark `blocked` and preserve only the safe
    observation; do not turn uncertainty into `pass`.

  **Evidence and independence:** return the candidate tuple; sanitized environment/profile record;
  baseline prompt and operation counts; and one observation line per surface. Baseline A is not
  evidence for B–E elapsed or environmental prerequisites.

  ###### B. Continuous real-token-expiry use for about 90 minutes (NOT RUN)

  **Prerequisites**
  - Use a fresh isolated run after A. The authorized tenant/test administrator confirms that the
    normal issued Entra token has a real expiry inside the roughly 90-minute window and supplies
    a safe way to record the expiry and renewal callback timestamps. The confirmation must not
    contain the token or reveal its claims. If expiry cannot be demonstrated, the result is
    `blocked: real expiry timestamp unavailable`.
  - Prepare one read-only Collection query, a dirty Document draft, one Interactive Shell and one
    Playground block as in A. Keep all four open. This is active use, not the idle-first-write
    session in C.

  **Ordered steps**
  1. At `T0`, record UTC time, expected real-token expiry time, account alias, extension candidate
     and the marker count. Establish the periodic query cadence: at `T0` and every 10 minutes
     thereafter, select **Find Query** for the same filter or **Refresh** to rerun the last query.
     Do not use an invented command palette action, script or other client.
  2. After each query, record the time, success/failure, result count, interactive prompt count and
     explicit database-operation count. Keep the dirty Document draft open and do not save it;
     record that its text remains unchanged.
  3. Continue this cadence through the observed real expiry and for at least one full post-expiry
     interval. Capture only a sanitized callback outcome and timestamp proving that expiry/renewal
     handling was crossed; never capture the callback payload or token.
  4. After confirmed expiry, issue a separate explicit read-only Interactive Shell command and
     select **Run** once for the prepared Playground block. Record each command's visible result,
     timestamp and prompt count. Do not type **Run All** or use more than the single prepared block.
  5. End only after at least about 90 real minutes have elapsed and after all Collection,
     Shell and Playground post-expiry operations have completed. Record UTC end time and exact
     elapsed duration; then compare the collection count/markers with the initial server-side
     baseline.

  **Pass / fail / uncertain**
  - **Pass:** elapsed time is about 90 minutes, real expiry is evidenced, post-expiry Collection,
    Shell and Playground reads succeed, prompt count is zero, operation count equals the explicit
    query/command attempts (no duplicate replay), server-side markers/counts did not change, and
    the original query and dirty draft remain available.
  - **Fail:** any interactive background prompt, wrong-account use, automatic command replay,
    unexplained database write, lost query/draft, post-expiry operation failure, or duplicate
    operation submission.
  - **Uncertain:** no timestamped expiry proof, incomplete operation accounting or missing
    server-side final count. Record `blocked`/`uncertain`, not a silent-renewal pass.

  **Evidence and independence:** return the cadence log, start/end/expiry times, sanitized callback
  summary, per-surface prompt/operation counts and before/after marker counts. B must not be
  reused as C: B intentionally creates database traffic and is not an idle-first-write test.

  ###### C. Independent idle first-write for at least two hours (NOT RUN)

  **Prerequisites**
  - Start a new, non-sleeping session after A. The named disposable connection must be configured
    with `retryWrites=false`. To configure the existing connection without exposing its value:
    first end any live session through **Update Connection String…** → **Disconnect and update**,
    edit the connection-string input locally, add `retryWrites=false` to the URI option portion
    (after `?` when it has no options, or after `&` when it already has options), then save through
    the existing flow. Do not paste, print, quote, screenshot or copy the full string into the
    evidence. Reconnect and sanitize any log that contains it. If the operator cannot prove this
    named connection uses `retryWrites=false`, the group is `blocked`.
  - Close the Dashboard. Close Shell and Playground surfaces. Stop copy/export/import tasks and
    all other database clients. Do not leave another VS Code window, polling tab or tree refresh
    targeting the same collection.
  - Create a unique, local-only marker in an existing test document and leave the Document View
    dirty. The marker identifies this run and changes exactly one harmless field.

  **Ordered steps**
  1. Record `idle-start` immediately after the last connection operation. From this point, do not
     expand/collapse the tree, open another surface, refresh, query, connect, diagnose or perform
     a server-side check. Keep the machine awake; do not suspend it.
  2. Leave the one dirty Document View untouched for at least 7,200 real seconds. Record
     `idle-end` and exact elapsed time. Keep the marker text visible; a screenshot is not required
     and must exclude connection/account details.
  3. Select **Save** once. This Save must be the first database operation after the idle start;
     there is no warm-up read, Find Query, tree expansion or Shell command. Start capturing the
     sanitized host/driver observation before clicking, and stop when Save reaches a definite
     acknowledged or failed result. Count matching submissions sent to the driver/server.
  4. Do not click Save again if the result is delayed, canceled or uncertain. Do not rely on a UI
     spinner disappearing as an acknowledgement. Preserve the dirty draft text on an uncertain
     result and record the visible outcome; never accept or initiate automatic replay.
  5. Only after the submission capture is complete, perform a separate explicit server-side check
     through the authorized test method. Verify one target document has the exact marker and that
     no second document or duplicate field update appeared. Record the check's time, marker
     equality and resulting count.

  **Pass / fail / uncertain**
  - **Pass:** real idle time is at least two hours; the first post-idle database operation is one
    Save; exactly one driver/server submit is observed; the post-capture server result matches the
    unique marker once; there was no automatic replay or warm-up; and the draft remained available
    and its text was not replaced throughout any acknowledgement uncertainty. After a definite
    acknowledgement the editor may show its normal saved state, but the exact draft text remains
    captured until the post-ack server check; an uncertain result retains the dirty editor draft
    and is not a zero-write pass.
  - **Fail:** any pre-Save operation, more than one submit, duplicate write, wrong target, lost
    draft, unexplained prompt, automatic retry, or a different server result.
  - **Uncertain:** missing before-Save request capture, unavailable server-side result, inability
    to distinguish acknowledgement from timeout, or inability to prove `retryWrites=false`.
    Do not claim zero writes; retain the draft and report the exact unknown.

  **Evidence and independence:** return start/end/elapsed, configuration proof without the
  connection string, the marker identifier, first-operation observation, submit count, final
  dirty/saved state and post-capture server result. C must be separate from B and D.

  ###### D. Dedicated physical sleep/wake across real expiry (NOT RUN)

  **Prerequisites**
  - Use a dedicated physical machine assigned to this test. A shared host, remote/shared VM,
    container, VM save state, fake clock or simulated sleep is not an allowed substitute. Record
    the machine assignment and confirm it has no unrelated users or workloads.
  - A is complete on the machine and the approved test path can provide a real token expiry
    timestamp without exposing a token. Prepare Collection, dirty Document, Shell and Playground
    surfaces while still connected.

  **Ordered steps**
  1. Record `suspend-start` UTC, token expiry UTC, system uptime/power state and account alias.
     Put the physical machine into its actual suspend/sleep mode. Do not perform network or
     database traffic after that point.
  2. Leave it suspended until after the real token expiry. Record the physical `resume` UTC, power
     event and elapsed suspended time. Do not inspect the token.
  3. Do not refresh the tree or open a new client. Explicitly, in this order, record the first
     post-resume action and outcome on each existing surface:
     1. Collection View: select **Find Query** for the same read-only query.
     2. Document View: select **Save** once for its one unique dirty marker.
     3. Interactive Shell: press Enter for one prepared read-only command.
     4. Query Playground: select **Run** once for the one prepared read-only block.
  4. After each action, record prompts, operation count and visible result. A failed action must
     remain failed unless the tester explicitly reruns it once for the tested account; no worker,
     view or timer may replay it.
  5. Verify the Document draft/text state and perform the server marker/count check only after all
     four submissions have been captured. Record account alias again to prove it was unchanged.

  **Pass / fail / uncertain**
  - **Pass:** actual physical suspend/resume is evidenced, the resume follows real token expiry,
    each first explicit action either succeeds silently or gives the documented explicit-repair
    path, prompt count is zero for the silent path, no action is replayed, the Document text is
    preserved, no duplicate write occurs and the account alias is unchanged.
  - **Fail:** a shared/virtual/fake sleep substitute; unexplained interactive sign-in during
    otherwise-silent renewal; lost text/query; automatic command replay; duplicate write; or
    post-resume action binding to another account.
  - **Uncertain:** missing physical power/resume evidence or proof that expiry occurred while
    suspended. Record `blocked`; a resume before expiry is not the sleep gate.

  **Evidence and independence:** return machine description, suspend/expiry/resume timestamps,
  elapsed duration, first-action log per surface, prompt/replay counts, account alias check and
  final server result. D is one physical run separate from B and C.

  If manual sign-in is actually required on any D step, record `manual sign-in required` with the
  timestamp and affected surface; do not label D a silent-recovery pass even if the operation
  succeeds after signing in. Continue only as directed for E's explicit-repair gate.

  ###### E. Approved real renewal failure and same-tab sign-in repair (NOT RUN)

  **Prerequisites**
  - An authorized tenant administrator has intentionally established a real test condition in
    which silent renewal cannot complete and interactive sign-in is required. Obtain the
    administrator's safe confirmation and test window, not instructions to revoke an arbitrary
    account or token. If that condition is unavailable or not authorized, the result is
    `blocked: real Sign-in condition unavailable`; do not fabricate it with mocks, a deleted
    profile, a network break or token revocation instructions.
  - Start with one live Collection View under account alias A and a prepared read-only query.
    A Shell/Playground may be opened separately for their own explicit-repair observations.

  **Ordered steps**
  1. At the approved condition, run the read-only Collection query once. Capture its failure and
     the Document/Collection state. Confirm no failed write or query result is replayed.
  2. In the tree, select **Retry sign-in**. First have the operator choose a different, authorized
     test account alias B. Expected result: the repair is rejected; alias A remains pinned;
     the view stays on the same tab and no database write occurs.
  3. Select **Retry sign-in** again and choose alias A, the account that established the
     connection. Capture only the outcome, not the account address. Keep the same tab open; do
     not use a separate unlock or reopen flow.
  4. Return to the same Collection tab and rerun the failed query exactly once through **Find
     Query**. Repeat the same one-explicit-rerun rule for a Shell **Sign in again** and a
     Playground **Sign in again** in their separate surfaces; never let a held command or code
     block replay by itself.
  5. Verify server counts and markers did not change. Record prompt count and the number of
     explicit repair/rerun operations. Close the approved condition only through the tenant
     administrator's normal cleanup process.

  **Pass / fail / uncertain**
  - **Pass:** the real Sign-in condition is observed; alias B is rejected without changing the
    pin; alias A repairs the same tab; the tester explicitly reruns once; failed operations are
    not replayed; no duplicate/automatic write occurs; and Shell/Playground retain their local text.
  - **Fail:** alias B repairs or rebinds the old tab, a failed write/command automatically runs,
    the same tab is permanently disabled despite an unchanged-account repair, or a connection
    operation changes server data.
  - **Uncertain:** setup is synthetic, callback/failure reason is unavailable, the same account
    cannot be demonstrated under the alias record, or outcome cannot be separated from a manual
    reopen. Mark `blocked` or `fail` according to the missing evidence; never infer repair.

  **Evidence and independence:** return the approved condition window/confirmation reference,
  account-alias rejection and acceptance results, same-tab rerun counts, per-surface prompt counts
  and unchanged marker/count check. E is separate from the silent paths in B and D.

  ###### F. Explicit end, edit, retained-view and fresh-view matrix (NOT RUN)

  **Prerequisites**
  - The target is a disposable named connection. Prepare unique markers for: one dirty document,
    one harmless document to create, one harmless document to delete, and one small copy/export or
    import task. Keep all within the authorized collection and record baseline counts.
  - Open Collection View, Document View and Cluster Dashboard. Set
    `documentDB.connections.openTabsOnDisconnect` to `ask` for the choice matrix so the dialog
    labels from the user manual are visible.
  - Use distinct runs for **Disconnect**, **Remove**, and **Disconnect and update** so deletion
    of the saved connection and edits do not contaminate later observations.

  **Ordered steps**
  1. For **Disconnect**, exercise:
     1. **Cancel** by closing the **Disconnect?** modal: connection and all views remain live,
        and no database write or removal occurs.
     2. **Close all** with a dirty Document: at the unsaved confirmation choose the refusal/cancel
        path, proving teardown does not continue. Repeat, choose **Discard changes**, and prove
        the old views close only after teardown.
     3. **Keep open** with a fresh dirty local marker: old Collection/Document/Dashboard contents
        remain copyable snapshots; dismiss the notice with **X**, copy loaded text and continue
        with the negative/positive test below.
  2. Repeat the three choice paths for **Remove** in a disposable saved-connection run. A refused
     dirty close or Cancel must leave the saved connection and cached account path intact; Close
     all or Keep open removes only after ordinary teardown succeeds.
  3. Repeat the choice/cancel paths for **Disconnect and update**:
     Cancel, a dirty-close refusal or teardown failure writes no connection-string/credential
     change. A successful teardown alone opens the edit wizard. Cancel that wizard after teardown
     and verify the connection remains disconnected and no partial setting was saved.
  4. Hold a small, safe copy/export/import long enough to invoke Disconnect. The extension must
     report the active-transfer conflict and leave both task and live connection running.
     Never kill the extension/host to create a race. After the task ends normally, perform a
     new explicit Disconnect to complete the test.
  5. For a retained old session, complete this precise negative/positive sequence:
     1. Choose **Keep open**, reconnect the named connection and open fresh Collection,
        Document and Dashboard views. Record the server baseline and the unique markers.
     2. In the old snapshot after X, attempt the enabled old Document **Save**, Collection create,
        Collection delete and the Dashboard's existing native safe delete action. Use only
        visible product controls. If a control is unavailable/disabled, record that the manual
        run did not reach the host boundary; do not use DevTools, crafted requests or a claimed
        manual RPC pass.
     3. Check actual database state: the old marker must not be saved, old create marker must
        not appear, delete target must still exist, and Dashboard target/count must be unchanged.
        A disabled appearance by itself is not evidence of zero database writes.
     4. In the newly opened fresh views, perform equivalent disposable Save/create/delete actions
        with fresh unique markers and verify positive server-side changes. This positive control
        proves the server and test permissions can observe writes.
  6. Start another old-session/fresh-session sequence, retain the old snapshot, then Disconnect
     the replacement connection and choose **Close all**. The replacement session's views close;
     the older retained snapshot and its dirty/copyable contents must remain open and read-only.

  **Pass / fail / uncertain**
  - **Pass:** every selected choice follows the user-manual labels; Cancel/dirty refusal makes no
    change; active transfer blocks teardown safely; edits start only after successful teardown;
    kept tabs cannot change the database after replacement; fresh views prove positive writes;
    old snapshots survive the second Close all; and no old view adopts the new settings.
  - **Fail:** any zero-write claim lacks a server check; an old action changes data or binds to
    the replacement client; a fresh action cannot make its positive control; Cancel/refusal
    partially edits/removes; or the second Close all closes an older snapshot.
  - **Uncertain:** manual controls cannot exercise an old host boundary. Record the UI limitation
    and pair it with the deterministic host-race evidence; manual workbench evidence alone must
    not be described as old-RPC coverage.

  **Evidence and independence:** return one matrix row per entry action/choice, transfer outcome,
  the four-step old/fresh server checks, prompt/operation counts, and a second-Disconnect tab
  inventory. Each entry action is a new connection/session; do not combine F with B/C/D timing.

  ###### G. Shell, Playground and retained-link workbench (NOT RUN)

  **Prerequisites**
  - Start a fresh, independent real-expiry session after A; do not reuse B or D's operation counts
    as G evidence. Keep terminal scrollback and the Playground file text. The deterministic host
    race gate (holding a token reply or evaluation across Disconnect and releasing it after
    reconnect) belongs to automated tests; the manual operator must not kill, pause or inject it
    and must not rerun that suite.

  **Ordered steps**
  1. After real expiry, run one visible, read-only Shell command and one Playground **Run** in a
     normal, non-held flow. Record result, prompt count, explicit operation count and retained
     terminal/file text. Do not claim coverage from the command merely appearing in the editor.
  2. Explicitly Disconnect the connection. The Shell worker and Playground worker must stop; the
     terminal scrollback and file text remain. Record that the interrupted command/evaluation is
     not replayed after Disconnect or a later Reconnect.
  3. From a retained Shell result produced **before** the explicit end, click its Shell result/link
     while the same-account recoverable connection is still live: it may recover/use that same
     pinned account. After explicit end and reconnect, repeat with a retained old link: it opens
     an unbound Shell, does not silently adopt the replacement worker, and requests an explicit
     selection when a database operation is attempted.
  4. Use a retained Playground file after explicit end. Choosing a database/connection again must
     be explicit; an allowed repick may open a fresh worker, but no old evaluation automatically
     runs and no new account is adopted.

  **Pass / fail / uncertain**
  - **Pass:** both normal post-expiry paths work once; text survives teardown; no command/evaluation
    replays; pre-end same-account recovery remains usable; post-end links/files remain unbound
    until explicit repick.
  - **Fail:** a worker rebinds silently, a stopped command/evaluation replays, text disappears, a
    post-end link uses the new connection without a user choice, or a different account is used.
  - **Uncertain:** a held token/evaluation race was attempted manually or no worker identity/state
    can be observed. Report automated host-race coverage separately and do not call the manual
    run a race pass.

  **Evidence and independence:** return per-surface explicit operation/replay counts, preserved
  text observations, pre-end versus post-end link behavior and repick choice. G is a workbench
  complement to, not a replacement for, the automated worker-race tests.

  ###### H. Packaged candidate receipt and telemetry ingestion (NOT RUN)

  **Prerequisites**
  - The leader supplies a candidate-matched package/activation receipt tying the candidate ID,
    commit, VSIX version and SHA-256 to packaged contents and successful activation. A generic
    fast-CI receipt or baseline VSIX is insufficient. The operator does not rerun automated checks
    already performed by the implementation/handoff process.
  - An authorized workspace viewer can query the extension's Application Insights workspace for
    the exact UTC windows from A–G. If workspace/ingestion access is absent, record
    `blocked: telemetry workspace access unavailable`.

  **Ordered steps**
  1. Verify and transcribe the supplied receipt fields into the H result; do not rebuild,
     repackage or claim a successful Case 2 from local activation. A missing or mismatched receipt
     is `blocked` until the leader supplies the matching one.
  2. Ask the authorized viewer for aggregate counts only, using the candidate version (including
     prerelease suffix), each test's start/end UTC window and the existing queries in
     [`telemetry.md`](../telemetry.md). Request `connection.tokenRenewal` by surface/outcome,
     operations by family/result/failure class, and the other candidate-relevant lifecycle event
     classes represented in that document. Do not request user IDs, event rows, raw properties,
     host names, tenant/account IDs, tokens or connection values.
  3. Return one count table per run window showing event class, surface, outcome/result and count,
     plus explicit `0`, `missing` or `not queryable` where applicable. Compare B–G observed
     operations with the ingested aggregates. Local log emission alone is not ingestion proof.
  4. Reconcile any expected event count mismatch with the receipt/candidate version/time window.
     If the candidate, window or identity of the event class cannot be established, mark the
     telemetry gate `uncertain`/`blocked` rather than passing on a nonzero total.

  **Pass / fail / uncertain**
  - **Pass:** the packaged receipt matches the candidate tuple and aggregate ingestion covers the
    relevant test windows/classes for the matching extension version.
  - **Fail:** package/hash/commit/version mismatch, activation receipt failure or an ingested
    count/class proving a prohibited failure path that the manual report did not explain.
  - **Uncertain:** no authorized ingestion query, wrong/missing candidate version/window, local
    emission only, or counts that cannot be tied safely to this test.

  **Evidence and independence:** return the matched receipt reference, candidate tuple, UTC query
  windows and aggregate-only class counts. H is not a substitute for B–G observations.

  ###### Copyable manual result template

  Return one block per group/run; never combine unrelated runs to hide a failure or missing
  prerequisite.

  ```text
  Candidate ID:
  Commit SHA:
  VSIX version/file:
  SHA-256:
  Group (A-H):
  Test ID / independent run ID:
  Start UTC:
  End UTC:
  Elapsed:
  Environment (OS/build, VS Code, profile, physical/shared):
  Auth path / account alias:
  Token expiry, suspend/resume or idle timestamps (if applicable):
  Preconditions completed (including target and retryWrites=false where applicable):
  Ordered observations (timestamp | surface | explicit action | outcome | prompt count):
  Operation counts (expected / submitted / replayed / writes / duplicates):
  Database marker/count check and when it was performed:
  Draft/query/terminal/file retention:
  Sanitized evidence references (no tokens, secrets, personal IDs or connection strings):
  Result: PASS | FAIL | BLOCKED | UNCERTAIN
  Failure/uncertainty and exact remaining prerequisite:
  ```

- **Operator exception, not the default:** the agent sets up, drives and records everything its
  authorized environment permits. Request only the missing input/action (e.g. MFA, a disposable
  live target, genuine suspend/resume on a dedicated machine, or access to ingested telemetry).
  Never suspend a shared host, use personal/production data, or request tokens, passwords or
  connection strings. Give the candidate ID, exact remaining steps, expected result and safe
  evidence needed. A mocked token, fake clock, browser screenshot or socket interruption does
  **not** pass a real Entra expiry or physical sleep gate. Leave it explicitly blocked rather
  than waiving it or making the operator repeat local tests.

**Completion:** hand back the per-row evidence, outstanding live/CI gates and a clear verdict:
implemented, verified at each named layer, or still blocked. Do not declare release readiness
while a required gate is failing, unrun or tied to a superseded candidate.

## 7. What is not reduced

- **Reliability work in `ClustersClient`:** the F1 fix (a failed callback must not leave a dead
  client cached) and F2 (the unverified first write after expiry) are not about identity.
- **Shell and Playground token renewal:** `WorkerTokenRelay` still pins the account so a worker
  never refreshes as a different VS Code account.
- **Telemetry:** most events survive. The reason-based ones need a pass in `telemetry.md`.

## 8. Trade-offs and risks, not blanket operator acceptance

The previous version labeled risks "accepted" without a corresponding decision. That was too
strong. A2 approval and B2 acceptance do not authorize stale writes or unintended data disclosure.

- **Accepted direction:** A2 adds a Disconnect flow before editing. Under B2, old tabs remain
  useful for copying but never resume. Reopening views costs user effort, and old snapshots retain
  memory until closed.
- **Chosen D2:** recoverable failures use ordinary actionable errors; repeating an operation
  before repair may produce another error. Preserve background restraint.
- **Not accepted:** an old wizard, AI request or Playground handoff silently adopting a replacement
  connection. Server authorization is not enough: an authorized operation on the wrong target,
  or sending the wrong schema to a model, can still be harmful.
- **Not accepted:** interpreting absence of a cross-window watcher as absence of all protection.
  Current equality checks may still reject an observed mismatch.
- **Not included:** making old Shell prompts freely adopt new settings, deleting worker Entra
  pins, dropping removal/task rechecks, or suppressing partial-save errors.

## 9. Decisions this would change

| Decision  | Revised effect                                                                                                                 |
| --------- | ------------------------------------------------------------------------------------------------------------------------------ |
| 0002      | C-balanced keeps internal generation; surface lifetime representation may change                                               |
| 0003      | Keep no implicit identity switch; enforce through edit preconditions **and** lifetime cancellation                             |
| 0004/0007 | Keep Close/Keep and the existing setting under B2                                                                              |
| 0011      | Keep credentials/pin on Disconnect; avoid stale cached auth after an edit write                                                |
| 0012/0013 | Simplify representations, but retain startup, save exclusion and handoff guards                                                |
| 0016/0017 | B2 ends revival after explicit Disconnect; D2 removes recoverable-view Retry as well                                           |
| 0018      | Live-edit policy superseded by disconnected editing; its risks still require coverage                                          |
| 0019      | Keep no stale Dashboard delete; consolidate its guard if equivalent                                                            |
| 0021      | Remains relevant until fingerprint callers are actually removed                                                                |
| 0022      | Worker/anonymous Shell policy unchanged in this package                                                                        |
| 0023      | D2 removes recoverable-view Retry episodes; B2 is Close-only after explicit Disconnect                                         |
| 0024/0025 | Retain tree/worker stale-click and origin-specific feedback contracts                                                          |
| 0026      | A1 selection modified by 0030; pinned-account requirement retained                                                             |
| 0027      | B2 reaffirmed by 0031                                                                                                          |
| 0028      | Broad deletion rejected by 0031; section 5C's C-balanced replacement chosen                                                    |
| 0029      | Before 1.2.0, inside #1136, unchanged                                                                                          |
| 0030      | A2 approved on 2026-11-30                                                                                                      |
| 0031/0032 | Package P chosen; same-account repair keeps tabs live, explicit session end freezes kept tabs, and X only dismisses the notice |

Decisions are immutable: record each reversal as a new entry plus a status change in the index.

Documents that would need implementation-aligned updates if adopted: the feature README,
`telemetry.md`, the user manual's Disconnect/Reconnect section and the unpublished 1.2 release
notes. Keep `documentDB.connections.openTabsOnDisconnect`; change its text only if the semantics
require clarification. Update `.github/codeql-exceptions.md` only if the corresponding fingerprint
code actually disappears. Existing code, manual and release drafts still describe the older runtime;
this task updates analysis and approved intent, not shipped behavior.

## 10. Open questions and verification limits

Package P, pinned-only Sign in again and pre-1.2.0 timing are approved. Implementation is pending.

Limits of this analysis:

- No application code was changed or run for this follow-up. Measurements refer to head
  `1e362403`; the original diff comparison used base `60e17e46`.
- The deeper read covered client acquisition/replacement/failure accounting, teardown, live edit,
  all three webview controllers, representative router/React operations, RPC cancellation and
  context cloning, Dashboard native routing, and Shell/Playground restart/binding paths.
- It is not an exhaustive audit of every worker, router or credential-cache mutation. This is why
  package P does not claim a repository-wide fingerprint deletion or a verified net line saving.
- The installed driver's lock and relevant tests were read; the application tests were not rerun.
  The original eleven Mermaid diagrams were parser-checked on 2026-11-29; diagrams revised in this
  follow-up have not been rerun through that parser.
- On `main` an edit deleted the client, replaced the cached credentials, stopped the Playground
  worker and showed an informational modal for open shells. Views obtained the client by
  `clusterId` per operation (confirmed in `documentsViewRouter.ts`; the Collection View router
  follows the same documented pattern but I did not re-check every call).

## 11. Operator responses

### 2026-11-29 (historical selection)

The operator answered the questions of section 10 and asked to record the direction. Recorded in
[decisions.md](../decisions.md) as 0026 to 0029.

| Question                      | Answer                                                                                                           | Differs from the recommendation? |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| 1. A1 or A2                   | **A1**: refuse and tell the user to Disconnect first (0026)                                                      | Yes (recommended A2)             |
| 2. B1 or B2                   | **B2**, "but still ask the user": the Close or Keep open modal stays; kept views are permanently disabled (0027) | Yes (recommended B1)             |
| 3. Overlay (D)                | Not answered. The in-view Retry overlay (0016, 0017, 0023, 0024) stays in force until decided                    | Open                             |
| 4. Sign in again, pinned only | **Yes** (0026)                                                                                                   | No                               |
| 5. Before or after 1.2.0      | **Before 1.2.0, inside #1136** (0029)                                                                            | No                               |

The original package shorthand was "M with A1". It is historical; section 6 above is the revised
recommendation, and the earlier broad deletion estimate is withdrawn.

### 2026-11-30

- **A2 approved instead of A1:** the user receives an option to disconnect and the extension
  performs it. Recorded as decision 0030, modifying 0026 without rewriting its historical entry.
- **B:** the operator values keeping tabs and asked for a closer cost assessment of B2. Section
  5B now recommends B2 and identifies host enforcement, Dashboard reuse and worker boundaries.
- **C:** the operator asked whether a generation or caller-supplied client ID is sufficient.
  Section 5C separates physical client identity, startup cancellation and logical lifetime.
- **D:** the operator requested explanation, not approval. Section 5D separates frozen tabs from
  recoverable errors and recommends D2.
- **Subsequent choices:** 0031 accepted package P. In 0032 the operator confirmed same-account
  recovery keeps the existing tab live, including tree sign-in. Only an explicit session end
  freezes a kept tab; X exposes its contents for copying without reviving it. Section 6 puts
  packaged verification of token renewal, recovery and workers first. Implementation is pending.
