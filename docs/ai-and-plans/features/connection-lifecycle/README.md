---
feature: connection-lifecycle
kind: notes
status: active
created: 2026-11-19
code:
    - src/documentdb/ClustersClient.ts
    - src/documentdb/ClusterSession.ts
    - src/documentdb/runWithClient.ts
    - src/documentdb/connectionTeardown.ts
    - src/documentdb/auth/MicrosoftEntraIDAuthHandler.ts
    - src/documentdb/auth/entraErrors/EntraSignInRequiredErrorExplainer.ts
    - src/documentdb/shell/ShellSessionManager.ts
    - src/documentdb/playground/PlaygroundEvaluator.ts
    - src/tree/documentdb/ClusterItemBase.ts
    - src/webviews/components/DisconnectedOverlay.tsx
---

# Connection lifecycle

Connections recover silently from Entra token expiry or an idle drop when the same account can
continue. An explicit Disconnect ends the session: retained tabs stay copyable but cannot run
database operations, even after reconnecting.

**Landed on the feature branch, not yet on `main` (2026-12-02).** The open
[umbrella PR #1136](https://github.com/microsoft/vscode-documentdb/pull/1136) includes the
[recovery and retained-tab changes (#1149)](https://github.com/microsoft/vscode-documentdb/pull/1149),
their [review fixes (#1154)](https://github.com/microsoft/vscode-documentdb/pull/1154), and the
[simpler stale-action and ended-session handling (#1169)](https://github.com/microsoft/vscode-documentdb/pull/1169).
See the [decision log](./decisions.md), particularly 0031–0036, for what was chosen and why.
The [user guide](../../../user-manual/connecting-to-databases.md#disconnect-and-reconnect) describes what users see.

**Verification still open.** [Automated checks passed for #1169](./iterations/04-pr1136-scope-and-test-review.md#case-2-follow-up-2026-12-02).
That does not establish real Entra expiry or sleep/wake recovery, dirty-tab copy after Disconnect,
or a Retry/sign-in overtaken by Disconnect in the workbench. Use the
[candidate verification runbook](./iterations/03-complexity-reduction-analysis.md#evidence-the-agent-collects-directly)
for the separate host, rendered, live-worker and telemetry checks.

## Problem

Before this work, connections could stop working after an hour or more and require restarting VS
Code. The original defects were:

1. Interactive Entra ID returns a captured token from the OIDC callback forever.
2. Azure Discovery holds subscriptions whose ARM token is frozen, and the ARM 401 challenge crashes.
3. Nothing evicted or recreated a failed client, Retry reused it, and Collection View tabs held
   the old instance.

Evidence, telemetry and source pointers: [research-findings.md](./research-findings.md).

Tracking: [#1102](https://github.com/microsoft/vscode-documentdb/issues/1102),
[#1059](https://github.com/microsoft/vscode-documentdb/issues/1059),
[#566](https://github.com/microsoft/vscode-documentdb/issues/566) and
[#990](https://github.com/microsoft/vscode-documentdb/issues/990). Deferred: [Kubernetes tunnels
and network resilience](https://github.com/microsoft/vscode-documentdb/issues/1105),
[out-of-date results](https://github.com/microsoft/vscode-documentdb/issues/1106) and
[Microsoft account sign-out](https://github.com/microsoft/vscode-documentdb/issues/1119).

## Code map

| Area                             | Primary implementation                                                                                  |
| -------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Client and binding lifecycle     | `ClustersClient`, `ClusterSession`, `runWithClient`                                                     |
| Entra token renewal and errors   | `MicrosoftEntraIDAuthHandler`, `entraSession`, `entraErrors/*`, `entraTokenFailures`                    |
| Shell and playground token relay | `ShellSessionManager`, `PlaygroundEvaluator`, `WorkerSessionManager`, `playgroundWorker`                |
| Disconnect and removal           | `connectionTeardown`, Disconnect command, connection and folder removal callers                         |
| Bound webviews and stale replies | `connectionSurfaces`, `DisconnectedOverlay`, bound-view routers and controllers                         |
| Tree recovery                    | `ClusterItemBase`, provider `errorRecoveryActions`, `showClusterConnectFailure`                         |
| Dashboard lifecycle polling      | Cluster Dashboard controller, router and sampler                                                        |
| Measurement                      | [Renewal, blocked operations and subsequent same-tab reads](./telemetry.md); field verification pending |

## WI-10 documentation choice

The lifecycle manual stays in
[connecting-to-databases.md](../../../user-manual/connecting-to-databases.md) rather than adding a
separate page. The existing page already owns failed-connection recovery, so the continuation is
discoverable without another navigation level. The three requested workflow pages link to that
section. The operator chose no screenshots; no placeholders were added. Release notes and changelog
entries are unpublished drafts and do not represent a shipped release.

## Intent

- **Recover database connections silently** from token expiry and idle drops. For database
  authentication, prompt only on a user click, never from a token callback. Separately, an Azure
  Resource Manager challenge can prompt during Azure Discovery. Subscription listing keeps
  successful results and records a sanitized diagnostic if an account or tenant cannot be listed.
  A partial listing shows one warning with a **Show Output** action, and telemetry counts
  skipped accounts and tenants without identifying them.
- **Keep one client per cluster.** Preserve same-identity physical-client replacement and its
  internal generation check for late failures. Keep the fingerprint and identity checks where
  async callers are not yet covered by an equivalent host lifetime. A one-way host lifetime ends
  on explicit Disconnect; pending work from that lifetime must not adopt a later connection.
- **Change identity only while disconnected** (0003, 0026, 0027, 0030, 0033). **Update Credentials** and
  **Update Connection String** offer **Disconnect and update**, perform the ordinary Disconnect
  flow, and explain that edits require a disconnected connection. The command initiating Disconnect
  waits for its own teardown; cancellation, a task conflict or failure in that flow does not fall
  through to editing. C01's concurrent-edit edge remains accepted: another edit can observe the
  disconnected latch before the driver close settles; no additional completion tracking is required
  (0033). Disconnect and Remove Connection still offer Close, Keep open
  and Cancel. A kept view stays open and copyable under a shaded, disabled dialog, but it is
  permanently disabled for database access. **X** dismisses the notice so the user can select and copy existing text;
  **Close view** closes the tab. Neither restores database access. Open fresh views from the tree.
  Local Collection View query editing after dismissal is accepted at the user's discretion;
  C08 does not require additional read-only gates. Document View's existing read-only and dirty
  protections remain unchanged (0033).
  **Sign in again** accepts only the pinned account and tenant. Credential repair stays in the tree.
  **Close view** closes directly unless a dirty Document View needs an unsaved-changes warning.
  By contrast, Disconnect/Remove **Close all** conservatively confirms every editable Document View,
  even when reported clean; an editable tab not present when that confirmation opens is kept disabled.
  Dashboard **Connection Diagnostics** stays available in a retained view; it opens a separate,
  read-only diagnosis and restores no database access (0035).
  On an ordinary recoverable operation failure, keep the
  tab usable, retain its query, results or draft, and show a translated actionable error. After
  repairing the cause, the user explicitly runs the operation again. There is no separate
  Retry-to-unlock step and failed writes are never replayed automatically. A network drop or
  same-account tree sign-in does not end the session or freeze its tabs (0032).
- After an explicit Disconnect, the tree offers **Reconnect**. Views kept open across the
  Disconnect do not resume; **Reconnect** creates a new session and does not revive old tabs
  (0027, 0032). New live views are opened from the tree.
- A pending Dashboard delete confirmation does not survive Disconnect, even when the
  user reconnects as the same identity. Dashboard **Copy Collection** keeps a tree reference;
  **Paste Collection** stays in the tree and uses the current connection.
- After a database rejects a verified Entra identity, discard the client but keep its in-memory
  connection settings for explicit sign-in. Do not retain the rejected token or retry silently.
  When the tree offers **Retry sign-in**, it does not also offer **Retry**.
- Failure rows offer **Open shell without authentication** as a separate diagnostic entry.
  It never uses the failed saved authentication or shared authenticated metadata, and does not
  promise that anonymous commands are authorized. Normal context-menu Shell startup is unchanged.
  Pre-terminal failures use a tree modal; later failures stay in the terminal.
  Extraction or a Connection Diagnostics panel entry is under evaluation, not approved (0036).
- **Obsolete recovery actions and ended sessions (0036):** one actionable explanation for a stale
  explicit tree action, and one **Session ended** notice for a retired tab. The current connection
  still reports its specific failure and repair steps. A single generation cutoff and the lifetime
  abort signal keep old work from reaching a new session. Azure Discovery/ARM, retained views and
  **DocumentDB Developer: Show Connection Client Sessions** stay in scope.
- **Session reports:** **Show Connection Client Sessions** covers the extension host, and
  **Show Shell and Playground Sessions** covers workers. Both reports show counts followed by
  separate session blocks with state in each heading.
- **Disconnect and Remove Connection** share a teardown and a tab choice. Saving a change to
  connection details uses the disconnected edit flow (0026, 0030), subject to C01's accepted
  concurrency limitation (0033). A connected edit starts with **Disconnect and update**; preserve
  that flow's cancellation, task-conflict and failure handling. Retire the prior logical lifetime
  at the edit boundary even when resource registries are empty (C02). Enforce the boundary across asynchronous
  saves/reconnects; pending host work still needs cancellation at side-effect boundaries. Silent
  token renewal and a network reconnect for the unchanged identity remain supported. Workers stay
  pinned to their originating identity and do not replay interrupted work.
- A selected Playground displays **Disconnected** immediately after explicit Disconnect, without
  requiring a failed Run first. Keep its file text and selected connection for Disconnect.
  After Remove, clear the removed connection's Playground selection and reuse the existing
  **Connect** affordance while preserving the file text (C06, 0033). Refreshing the indicator must
  not start a worker or run a script.
- After a recoverable index-build poll failure, stop polling the table. Network or sign-in repair
  does not resume it automatically; explicit manual **Refresh** is required. A successful manual
  refresh may resume normal build polling, while a failed one leaves it paused (C10, 0033).
- Disconnect uses the existing task-conflict guard: if a copy or export is using the cluster,
  leave the task and connection running. The user can retry after the task finishes or is stopped.

## Documents

- **Why the design looks this way:** [operator decisions](./decisions.md), [original defect evidence](./research-findings.md), [telemetry definitions and queries](./telemetry.md).
- **Original delivery:** the [implementation plan](./iterations/01-implementation-plan.md) gives the proposal and dependencies; the [dev ledger](./iterations/01-dev-plan.md) records deviations, commits, operator checks and limits.
- **Stage reviews:** [Entra renewal](./iterations/01-pr1-entra-renewal-review.md), [Azure Discovery](./iterations/01-pr2-azureauth-review.md), [client identity](./iterations/01-pr3-client-identity-review.md), [recovery](./iterations/01-pr4-connection-recovery-review.md), [bound views](./iterations/01-pr5-bound-surfaces-review.md), [worker relays](./iterations/01-pr6a-worker-token-relays-review.md), [telemetry and docs](./iterations/01-pr7-telemetry-and-docs-review.md).
- **What users saw:** [hands-on UX review](./iterations/01-pr1136-ux-review.md), [resulting changes](./iterations/02-ux-implementation-plan.md), [#1146 review dispositions](./iterations/02-pr1146-copilot-review.md).
- **Umbrella review:** [initial combined review](./iterations/01-pr1136-final-review.md) and [#1136 inline findings and outcomes](./iterations/02-pr1136-copilot-review.md).
- **What was simplified or deliberately kept:** [design alternatives and live runbook](./iterations/03-complexity-reduction-analysis.md), [#1149 dispositions](./iterations/03-pr1149-copilot-review.md), [scope and test cuts delivered in #1169](./iterations/04-pr1136-scope-and-test-review.md).

## Decisions index

See [decisions.md](./decisions.md):

- 0001 silent renewal, never prompt from the callback;
- 0002 a cached client with identity and generation;
- 0003 no silent identity change; restated by 0026 as a precondition (identity changes only while disconnected);
- 0004 the Disconnect tab choice;
- 0005 azureauth v6;
- 0006 delivery through a feature branch with stacked sub-PRs, shipped once;
- 0007 the Disconnect choice is a modal, not remembered, with a setting for the default;
- 0008 the azext stack is upgraded as high as viable, with Azure Resources as the reference;
- 0009 Kubernetes tunnel recovery, stable tunnel fingerprints, case handling and wider network-resilience testing move to #1105;
- 0010 rely on the server to reject expired tokens; same-identity client replacement is transparent;
- 0011 Disconnect keeps the cached credentials and the verified identity; only Remove drops them;
- 0012 a minimal lifecycle design: no state machine, one epoch, no prompts in `getClient`, one-step teardown;
- 0013 corrections to 0012: latch before a credential save, epoch checks on replies, bindings carried through handoffs, an operation wrapper, folder deletion runs teardown.
- 0014 retain in-memory settings for explicit sign-in recovery after verified Entra rejection.
- 0015 use the existing latch to block startup after authentication rejection until explicit recovery.
- 0016 keep a notice on frozen webviews; 0031–0032 distinguish it from ordinary recoverable errors.
- 0017 view-level Retry and Close policy (superseded by 0031).
- 0018 saved connection edits permanently lock existing views (superseded by 0026 and 0027).
- 0019 require a fresh Dashboard delete after Disconnect and retain tree-only Paste.
- 0020 defer the late-failure comparison across releases and retain descriptive telemetry.
- 0021 key the in-memory connection fingerprint per extension host.
- 0022 separately unauthenticated Shell entry from failure rows only.
- 0023 retained-view Retry feedback (superseded by 0031).
- 0024 classify explicit stale recovery clicks without disturbing quiet background paths; 0036 simplifies their feedback.
- 0025 use modal feedback for tree-origin commands, leaving webview feedback unchanged;
  descendant expansion is deferred to #1143 until foreground attribution is supported.
- 0026 Update Credentials and Update Connection String require a closed connection; Sign in again keeps the pin; A1 refusal replaced by A2 in 0030.
- 0027 views kept open after Disconnect are permanently disabled; Disconnect still asks Close or Keep open.
- 0028 broad binding removal rejected by 0031; keep internal generation and guarded host lifetimes.
- 0029 land the simplification inside #1136 before 1.2.0.
- 0030 offer Disconnect and update and perform the ordinary teardown before editing (A2).
- 0031 choose package P: A2, B2, C-balanced, D2 and guarded handoffs.
- 0032 same-account recovery keeps the tab live; only an explicit session end freezes it, and X
  dismisses only the terminal notice.
- 0033 approve the PR #1149 review dispositions: accept C01's concurrency edge, clear removed
  Playground selections for C06, leave C08's local editing unchanged, and require manual refresh
  after a stopped index-build poll for C10; C12 remains a no-code disposition.
- 0036 simplify obsolete actions and ended bindings, retain useful features and trim duplicate tests;
  isolated Shell extraction and placement remain open.
- 0037 reuse the Collection View tab ID to measure a later successful database read without a new recovery event.

## Timeline

| Date       | Event                                                                                |
| ---------- | ------------------------------------------------------------------------------------ |
| 2026-11-18 | Investigation: code read, telemetry attribution, vscode-cosmosdb comparison          |
| 2026-11-19 | Operator decisions 0001–0005; implementation plan (iteration 1)                      |
| 2026-11-19 | Decision 0006: delivery model (feature branch, sub-PRs, one release)                 |
| 2026-11-23 | WI-1 through WI-5 implement renewal, Azure auth, bindings and recovery               |
| 2026-11-24 | WI-6 through WI-8 implement bound views, teardown and Dashboard behavior             |
| 2026-11-25 | WI-2 review fixes and WI-9 lifecycle measurements                                    |
| 2026-11-26 | WI-10 documentation draft, skill updates and unpublished 1.2.0 notes                 |
| 2026-11-27 | UX review findings organized into a draft implementation plan                        |
| 2026-11-29 | Complexity analysis (iteration 3); decisions 0026, 0027 and 0029; 0028 proposed      |
| 2026-11-30 | A2 approved (0030); package P chosen (0031–0032); implementation partially committed |
| 2026-12-01 | PR #1149 review dispositions approved (0033); follow-up implementation pending       |
| 2026-12-02 | #1136 includes the #1154 review fixes and #1169 scope reductions (0036)              |
