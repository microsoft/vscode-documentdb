---
feature: connection-lifecycle
kind: decisions
status: active
created: 2026-11-19
---

# Connection lifecycle: decisions

> Why connections stay usable across token expiry and idle drops, and how open surfaces behave
> when credentials or the identity change. Evidence: [research-findings.md](./research-findings.md).

| #    | Decision                                                                                                   | Status                            | Changed from the proposal?                                                         | Date       | PR                                                                  |
| ---- | ---------------------------------------------------------------------------------------------------------- | --------------------------------- | ---------------------------------------------------------------------------------- | ---------- | ------------------------------------------------------------------- |
| 0001 | Entra tokens are renewed silently in every OIDC callback; the callback never prompts                       | Accepted                          | Operator accepted the explanation (2026-11-19)                                     | 2026-11-19 | —                                                                   |
| 0002 | Keep one cached client per cluster; surfaces resolve it per operation with identity + generation           | Accepted (modified by 0010)       | Operator position: per-operation clients cost too much                             | 2026-11-19 | —                                                                   |
| 0003 | An open surface never moves to a different identity; it becomes disconnected, keeps its state and says why | Accepted (modified by 0026)       | Operator requirement                                                               | 2026-11-19 | —                                                                   |
| 0004 | Disconnect lets the user choose: close all affected tabs, or keep them open and disabled                   | Accepted                          | Operator position; the default is still open (Q2)                                  | 2026-11-19 | —                                                                   |
| 0005 | Fix stale ARM credentials by upgrading azureauth to v6 (#990), not with a local shim                       | Accepted                          | Operator: open to updating dependencies                                            | 2026-11-19 | —                                                                   |
| 0006 | Deliver through `feature/connection-lifecycle` with stacked sub-PRs, ship once                             | Accepted (amended)                | Operator removed the intermediate merge wait                                       | 2026-11-19 | —                                                                   |
| 0007 | The Disconnect choice is a VS Code modal with nothing remembered; a setting can set the default            | Accepted (modified by 0018)       | Operator: modal cannot pre-select; saved edits are close-only                      | 2026-11-19 | —                                                                   |
| 0008 | Upgrade the azext stack as high as viable without breaking workflows, using Azure Resources as reference   | Accepted                          | Operator: replaces the "minimal versions" proposal                                 | 2026-11-19 | —                                                                   |
| 0009 | Kubernetes tunnel recovery, cluster ID case handling and wider network-resilience testing move to #1105    | Accepted                          | Operator: keep 1.2.0 focused; schedule after release                               | 2026-11-19 | —                                                                   |
| 0010 | Rely on the server to reject expired tokens; replacing a client for the same identity is transparent       | Accepted                          | Operator: no rotation, no out-of-date notices                                      | 2026-11-19 | —                                                                   |
| 0011 | Disconnect keeps the cached credentials and the verified identity; only Remove drops them                  | Accepted                          | Operator: reverses the #1059 proposal (plan Q3)                                    | 2026-11-19 | —                                                                   |
| 0012 | Keep the lifecycle design minimal: no state machine, one epoch, no prompts in getClient, one-step teardown | Accepted                          | Operator: approved every proposed simplification                                   | 2026-11-19 | —                                                                   |
| 0013 | Correct the minimal design where it lost edits, identity or recovery: latch before save, epoch checks      | Accepted (modifies 0012)          | Operator: "update the plan" after the omissions review                             | 2026-11-19 | —                                                                   |
| 0014 | Keep in-memory connection settings after a rejection for a verified Entra identity                         | Accepted                          | Operator selected A to make sign-in recovery smoother                              | 2026-11-23 | Yes; WI-5 previously said to delete the entry                       |
| 0015 | Use the existing latch to block startup after authentication rejection                                     | Accepted (modified by 0022)       | Operator selected A; keep the approach simple and pragmatic                        | 2026-11-23 | Yes; expands the existing latch rather than adding a second hold    |
| 0016 | Keep disconnected webviews open under a full-view overlay                                                  | Accepted (modified by 0031–0032)  | Dismissible notice for ended sessions, not for unlocking a recoverable view        | 2026-11-24 | Yes; retains copy access                                            |
| 0017 | Limit unavailable webview recovery to Retry and Close view                                                 | Superseded by 0031                | No view-level Retry; same-account repair stays in the tree                         | 2026-11-24 | See 0032 for notice dismissal versus closing a tab                  |
| 0018 | Saved connection edits permanently lock existing views                                                     | Superseded by 0026, 0027          | Operator prefers simple reconnect for unchanged settings over recovery after edits | 2026-11-24 | Yes; removes same-identity recovery after a saved edit              |
| 0019 | Require a fresh Dashboard delete after Disconnect and keep Paste Collection in the tree                    | Accepted                          | Operator: a lifecycle change cancels the pending delete and never replays it       | 2026-11-24 | —                                                                   |
| 0020 | Defer the cross-release comparison of late failures                                                        | Accepted                          | Operator: keep descriptive telemetry and defer the comparison                      | 2026-11-26 | Yes; removes the WI-9 before/after comparison for 1.2.0             |
| 0021 | Key the in-memory connection fingerprint per extension host                                                | Accepted                          | Operator: use HMAC and verify CodeQL without dismissing a remaining alert          | 2026-11-26 | Yes; replaces unkeyed SHA-256 without changing identity rules       |
| 0022 | Offer a separately unauthenticated Shell from failure rows only                                            | Accepted                          | Operator approved the bounded F1 policy in the iteration 2 lead run                | 2026-11-27 | Modifies 0015 only for this explicit anonymous entry                |
| 0023 | Keep retained-view Retry failure feedback inside the unavailable dialog                                    | Superseded by 0031                | D2 removes the retained-view Retry episode                                         | 2026-11-27 | No automatic operation replay                                       |
| 0024 | Classify explicit stale recovery clicks and explain only failed actions                                    | Accepted (modified by 0036)       | Operator selected F5 option C; 0036 simplifies stale-click feedback                | 2026-11-27 | Cancellation, disposed work and obsolete replies remain quiet       |
| 0025 | Tree-origin failures use modals; webview-origin command feedback stays unchanged                           | Accepted                          | Operator confirmed F3 scope                                                        | 2026-11-27 | Shared command registrations must preserve origin                   |
| 0026 | Update Credentials and Update Connection String require a closed connection; Sign in again keeps the pin   | Accepted (modified by 0030)       | Operator initially chose A1; 0030 replaces it with A2                              | 2026-11-29 | Yes; removes the edit-while-connected path                          |
| 0027 | Views kept open after Disconnect are permanently disabled; Disconnect still asks Close or Keep open        | Accepted                          | Operator chose B2 over B1 (always close): "still ask the user"                     | 2026-11-29 | Yes; no rebinding or revival of retained views                      |
| 0028 | Surfaces hold only the cluster ID; remove the fingerprint, generation and binding carry-through            | Rejected by 0031                  | Operator chose C-balanced; preserve internal client generation and lifetime guards | 2026-11-29 | Broad removal weakens same-client failure and async lifetime checks |
| 0029 | Land the simplification inside #1136 before 1.2.0                                                          | Accepted                          | Operator: before 1.2.0, as part of the feature PR                                  | 2026-11-29 | —                                                                   |
| 0030 | Offer Disconnect and update, performing the ordinary Disconnect flow before editing                        | Accepted (modified by 0033)       | A2 remains; 0033 accepts C01's concurrent teardown/edit edge case                  | 2026-11-30 | Modifies 0026; pinned-account rule and pre-release timing remain    |
| 0031 | Choose package P: A2, B2, C-balanced, D2 and guarded handoffs                                              | Accepted (modified by 0033)       | 0033 records the review dispositions and bounded complexity tradeoffs              | 2026-11-30 | Lifecycle and worker guards remain; see C01/C08 exceptions          |
| 0032 | Keep tabs live through same-account recovery; X on a frozen tab dismisses only its notice                  | Accepted (modified by 0033, 0038) | 0033 permits local query editing; 0038 changes Close all confirmation              | 2026-11-30 | Database access stays permanently disabled on retained views        |
| 0033 | Approve the PR1149 review dispositions with explicit complexity tradeoffs                                  | Accepted                          | C01 option 3; C06 option 2 direction; C08 won't fix; C10 option 2                  | 2026-12-01 | Nine code fixes; C01/C08/C12 are no-code dispositions               |
| 0034 | Keep manual Refresh as the only way to resume paused index polling after Create                            | Accepted                          | Document the workaround; no code change                                            | 2026-12-01 | Clarifies 0033 for pre-review finding N01                           |
| 0035 | Keep Dashboard Connection Diagnostics available in disconnected views                                      | Accepted                          | Not gated like the other tree-command actions                                      | 2026-12-02 | Exception to 0031/0032: diagnosis opens a separate, read-only view  |
| 0036 | Simplify obsolete actions and ended bindings without cutting useful features                               | Accepted                          | Operator accepted #2/#3 and duplicate-test trimming, not broad feature cuts        | 2026-12-02 | Isolated Shell extraction or panel placement remains open           |
| 0037 | Measure a later successful read in the same Collection View tab                                            | Accepted                          | Reuse the tab ID on an existing RPC instead of adding a recovery event             | 2026-12-02 | Extends 0020 within a version; no cross-release rate                |
| 0038 | Confirm Close all for the exact editable Document Views it will close                                      | Accepted                          | Operator selected the conservative fix for PR #1136 C06                            | 2026-12-03 | Retained-view Close view stays dirty-only                           |

> Entries below are **semantically** immutable: append new entries rather than rewriting old ones,
> and record reversals as a new entry plus a status change above. Heading text is frozen once
> written; a retitle means a new decision.

**Status vocabulary:** `Proposed` · `Open` · `Accepted` · `Accepted (modified)` · `Deferred` ·
`Superseded by D#` · `Rejected`

---

## 0001. Entra tokens are renewed silently in every OIDC callback; the callback never prompts

**Accepted** by the operator on 2026-11-19.

The OIDC callback calls `getSession` with `silent: true` and pins the account and tenant that the
connection started with. VS Code's MSAL refreshes the access token from its refresh token, so the
normal case is silent. The driver already calls the callback again after a code 18 rejection
(`automated_callback_workflow.js`), so a callback that returns a fresh token is enough to recover.

When silent renewal is impossible, the operation fails with a typed "sign-in required" error, and
the UI offers a single **Sign in again** action. Silent renewal is impossible when:

- the refresh token has expired or been revoked;
- a Conditional Access sign-in frequency policy, an MFA challenge or a CAE event requires the user;
- the account was signed out of, or removed from, VS Code.

The action calls `getSession` with `createIfNone` for the same account and tenant, then reconnects.

Rejected:

- **`createIfNone: true` inside the callback.** This is what vscode-cosmosdb does as a last resort,
  and it is behind their open P1 microsoft/vscode-cosmosdb#3110 (repeated prompts, even after
  dismissal). It is rejected for four reasons:
  - The callback also runs for background work: pool reconnects, dashboard polling, tree refresh
    and completions. Prompts would appear with no user action.
  - The driver gives `OIDC_CALLBACK` a hard 60 s timeout, and an MFA sign-in can take longer.
  - The callback runs under a driver lock, so every operation queues behind the modal.
  - The prompt lets the user pick another account, which changes the identity behind open tabs
    (see 0003).
- **Proactive refresh timers.** Unnecessary, because the driver's code 18 retry together with
  silent acquisition covers expiry.

## 0002. Keep one cached client per cluster; surfaces resolve it per operation with identity + generation

**Accepted** by the operator on 2026-11-19 ("keeping versions or username/clusterid hash would be
sufficient/better").

`ClustersClient._clients` keeps one `MongoClient` per `clusterId`. Each client records:

- an **identity fingerprint**: the existing `getConnectionAuthIdentity` plus the signed-in Entra
  account;
- a **generation** that increases every time the client is replaced.

Surfaces hold `{ clusterId, fingerprint, generation }` and resolve the client per operation:

- same fingerprint and generation: proceed;
- same fingerprint, new generation: reconnect transparently, and re-run reads from the first page
  because cursors are lost;
- different fingerprint, or no client: disconnected (0003).

Rejected:

- **A new client for each operation** (vscode-cosmosdb). Creating a client costs about 1.1 s (p50)
  and 4.3 s (p90) for Native, and about 2.0 s and 9.0 s for Entra. It also loses cursors (pagination),
  server sessions and monitoring. This fits Cosmos's stateless HTTP; it does not fit a `MongoClient`.
- **Caching by `clusterId` + identity.** Two clients for one cluster could coexist, and tabs opened
  under the old credentials would keep working after Update Credentials. That is the permission
  risk 0003 removes, and it also leaks pools.

## 0003. An open surface never moves to a different identity; it becomes disconnected, keeps its state and says why

**Accepted.** Operator requirement (2026-11-19):

> we need to be careful about ensuring that a connection is tied to the user name, otherwise.. a
> user could change credentials and the user name, then the tabs would get a new permissions
> possibly, this is risky. so basically, when a user disconnects/updates credentials, we might need
> to "disconnect" the open tabs, like have valid disconnected state with discoverable info why no
> 'actions' are now allowed

- Triggers:
  - Disconnect;
  - Remove Connection;
  - Update Credentials or Update Connection String, when the fingerprint changes;
  - sign-out or removal of the bound Entra account (`onDidChangeSessions`);
  - silent renewal that is impossible (reason "Sign-in expired").
- A disconnected surface disables every action that talks to the server. It keeps the query text,
  filter, sort, projection, page position and unsaved document edits. It shows the reason and the
  matching action: Reconnect, Sign in again, or Close.
- A password change for the **same** user keeps the fingerprint. Tabs continue on the new client,
  because the permissions follow the user.
- Today, Document View, the index and Query Insights routers, and the Cluster Dashboard already
  resolve a client per operation **without** an identity check. They would quietly continue under
  the new identity, so they are in scope.

## 0004. Disconnect lets the user choose: close all affected tabs, or keep them open and disabled

**Accepted** in principle by the operator on 2026-11-19 ("we could give an option to the user:
close all, or keep open but disabled"). The default, and whether the choice is remembered, are
still open (plan Q2). The proposal is to keep tabs open and disabled by default, and to remember the
choice in `globalState`, the same way the Atlas and Kubernetes view modes are remembered.

## 0005. Fix stale ARM credentials by upgrading azureauth to v6 (#990), not with a local shim

**Accepted.** The operator is open to updating dependencies, and the upgrade is already planned for
1.2.0 in #990.

azureauth v6 calls `getSessionFromVSCode(..., { silent: true })` for every `getToken`. It also
satisfies the request-object contract that azureutils 4.2's `BearerChallengePolicy` already expects.

Rejected:

- **A local wrapper in `AzureSubscriptionProviderWithFilters`.** It would duplicate upstream v6
  logic, and it would be thrown away when #990 lands.
- **Staying on 5.1.1, the latest stable.** It still captures the token.

## 0006. Deliver through `feature/connection-lifecycle` with stacked sub-PRs, ship once

**Accepted** by the operator on 2026-11-19. Source: operator input during planning.

> I'm for 'one big PR', I had some bad experience with stacked PRs and the need of moving updates up
> the chain before being able to recover and in the end, I had to merge them individually anyway. so
> maybe a 'feature' branch for this and then PRs against it, sometimes on top of other PRs, but
> without the 'stack' feature from github. [...] it won't be a partial release, it all will go out
> at once.

After the evaluation, the operator initially asked to reduce PRs opened on top of other open PRs:
"not required, just welcomed".

**Amended by the operator on 2026-11-19:** Approvals will take time, so build and open each next
sub-PR on the preceding PR's branch without waiting for it to merge. The operator will follow up
with approvals and merges. This changes neither the explicit operator test gates nor the single
release from the feature branch.

**Amended by the operator on 2026-11-20:** PR publication is pre-approved. Push the topic branch
and open its draft PR without asking for separate confirmation. This does not authorize merges
or remove review, verification, or operator test gates.

- It follows CONTRIBUTING §1.4 (large features).
- It fits the repository's enforcement:
  - CI runs on PRs to `feature/**`;
  - the `feature/**` ruleset requires a reviewed PR and blocks force pushes;
  - only merge commits are allowed, and head branches are deleted on merge.
- Merge commits keep the original commits. A PR opened on top of another one therefore shrinks to
  its own diff once its base merges and GitHub retargets it. Verify the retargeting after each merge.
- The split and the rules are in [the plan's Delivery section](./iterations/01-implementation-plan.md#delivery).

Rejected:

- **One big PR to `main`:**
  - The diff mixes a dependency migration, host lifecycle changes, three webviews and teardown, so
    review and AI pre-review get worse.
  - Each push dismisses the approval.
  - There are no reviewed checkpoints, and conflicts with `main` are resolved only at the end.
- **GitHub's stack feature:** not needed; use ordinary PRs targeting the preceding branch.
- **Shipping WI-1 and WI-2 early as a patch (plan Q5):** no partial release.

## 0007. The Disconnect choice is a VS Code modal with nothing remembered; a setting can set the default

**Accepted** by the operator on 2026-11-19. It answers plan Q2, which decision 0004 left open. Source:
operator input on the dev plan's provisional answer A2.

> this will be a modal dialog from vs code, so we can't preselect, we don't need to remember. we can add
> a setting for users to control their default if they want.

- The Close all / Keep open (disabled) choice from 0004 is a VS Code modal. A modal has no pre-selected
  button, and its built-in Cancel cancels the whole operation.
- The choice is **not remembered** between uses.
- A setting lets users pick a default: `ask` (the default) shows the modal; `closeAll` or
  `keepOpenDisabled` skips it. The setting never skips the unsaved-edits confirmation.
- The choice applies to Disconnect and Remove Connection. Decision 0018 makes a saved identity or
  settings edit close-only instead: existing views keep their contents but are not moved to the
  new connection.

Rejected:

- **Pre-select Keep open and remember the last choice in `globalState`** (the earlier proposal): a modal
  cannot pre-select a button, and a remembered answer that silently changes what the next Disconnect does
  is less predictable than an explicit setting.

## 0008. Upgrade the azext stack as high as viable without breaking workflows, using Azure Resources as reference

**Accepted** by the operator on 2026-11-19. Source: operator input on the dev plan's provisional
answer A4.

> check what 'azure resoruces' extension is using, that's the same team that's behind the auzreauth
> package, and that azure resources extnesion is heavily used., I'd update / upgrade as hihgh as viable
> and not breaking our fworkflows.

- The #990 upgrade (0005) targets the highest versions of azureauth, azureutils, utils and
  `@microsoft/vscode-azureresources-api` that keep our workflows working, with one installed copy of each.
- The Azure Resources extension is the reference, because the same team owns azureauth and the extension
  is heavily used. On 2026-11-19 its `main` used azureauth `^6.1.0-alpha.2`, azureutils `^4.3.0` and
  utils `^4.1.0`.
- The dev plan ([iterations/01-dev-plan.md](./iterations/01-dev-plan.md), WI-3 step 1) holds the version
  ladder, the evidence and the workflow checks that define "not breaking".

Rejected:

- **The minimal set** (azureauth `6.0.0-alpha.8` with azureutils 4.2 and utils 4.1, the earlier
  proposal): it stays behind the line the azureauth owners run, and it would mean a second migration
  later. It remains only as the last fallback if a higher level breaks a workflow that cannot be fixed.

## 0009. Kubernetes tunnel recovery, cluster ID case handling and wider network-resilience testing move to #1105

**Accepted** by the operator on 2026-11-19. Source: operator input during dev planning.

> I'd consider moving kubernetes fixes and the adding 'network resilience' as a new issue to work on
> once 1.2.0 ships, this would also simplify this dev plan.

Moved to [#1105](https://github.com/microsoft/vscode-documentdb/issues/1105), to be scheduled after
1.2.0:

- re-creating Kubernetes port-forward tunnels outside the tree. Today only `beforeCachedClientConnect`
  restores a tunnel, when a tree node expands;
- tunnel ownership on Disconnect and Remove, and running the teardown when a kubeconfig source is
  removed;
- provider-specific cluster ID matching, which the approved plan had put in WI-7. Today
  `CredentialCache` folds case, so Kubernetes `Prod` and `prod` collide, and task conflict matching does
  not fold, so it misses Azure case aliases. Both behaviors already exist today;
- Kubernetes API credential expiry (the AKS exec plugin);
- a network-resilience test matrix beyond OT-4, including a Kubernetes acceptance test.

**Amended by the operator on 2026-11-23:** Stable fingerprints across Kubernetes forwarded-port
changes also move to #1105. Until then, keep the identity check unchanged: if a closed binding
still exists and the forwarded port changes, automatic replacement can reject it as an identity
change. Do not ignore port changes for ordinary connections or bypass the fingerprint check.

**Stays in iteration 1:** generic idle and network-drop recovery. That means closed-client and transient
classification, the cancelled-reuse fix, closed-client replacement and OT-4, which together are #1102's
"recover on the next operation without a restart".

**Guard:** tunneled connections must not get worse.

- Connection refused against a port-forward port is `transient`: the client is kept, not evicted.
- Per-operation resolution does no less than today's tree path.

A tab whose tunnel died therefore behaves exactly as it does today.

Rejected:

- **Doing it in 1.2.0:** it adds a second layer (tunnels) to a release that is already the largest
  connection change so far, for an authentication method that does not expire. The case-handling bugs
  already exist and are rarely hit (two contexts that differ only in case).

## 0010. Rely on the server to reject expired tokens; replacing a client for the same identity is transparent

**Accepted** by the operator on 2026-11-19. It answers T-1 in the dev plan. It modifies 0002's "re-run
reads from the first page", and drops the approved plan's WI-1 requirement that a known-expired token is
never offered on a new socket. Source: operator input at planning.

> I wouldn't worry about this guarantee, the server will tell us, then we can act, this is easier. sure
> we can have a local check for some expirations, but that's unreliable anyway.

> no banners about out of date, this can be another future work issue [...] this is really an edge case.

- **Expired tokens:**
  - No proactive client rotation and no local expiry checks.
  - The server rejects an expired token with code 18; the driver then calls the OIDC callback again,
    which renews silently (0001).
  - The operator test OP-1 in the dev plan confirms what the server actually returns. If it closes the
    socket instead, the failure classifier acts on that: the next foreground operation gets a new client
    with a fresh token cache.
- **Replacing a client for the same identity** (recovery from a closed client, Sign in again with the same
  account) is **transparent**: open views continue on the new client, with no re-run of the query and no
  notice. 0002's reason for re-running, lost cursors, does not apply: Collection View pages with offset
  queries.
- **No "results may be out of date" notice anywhere in this iteration,** including when a view returns
  from the disconnected state. Whether to indicate stale data (after a reconnect, a long idle, or writes)
  is [#1106](https://github.com/microsoft/vscode-documentdb/issues/1106).

Rejected:

- **Proactive rotation when the issued token expires:** it covers only host operations, not the pool's own
  sockets or the shell and playground workers, unless rotation is coordinated across all of them. It
  costs a reconnect about every hour, and local expiry checks are unreliable anyway.
- **Re-run page 1 with a "results are no longer current" notice** (0002 as written): it would appear after
  every reconnect, for no correctness benefit.

## 0011. Disconnect keeps the cached credentials and the verified identity; only Remove drops them

**Accepted** by the operator on 2026-11-19. It answers plan Q3 (dev plan A3), reversing the #1059
proposal that Disconnect drops `CredentialCache`. Source: operator input on the pre-hand-over review of
the dev plan.

> we should not drop the credential cache, that was too premature

- **Disconnect** closes the client, stops the shell and playground workers, latches the cluster and
  handles open surfaces (0004, 0007). It keeps the `CredentialCache` entry and `lastVerifiedIdentity`.
- **Remove Connection** drops both. An identity-changing credential update keeps the new credentials and
  replaces the verified identity on its next successful connect.
- Evidence from the review (the operator's reason is the quote above): `ClustersClient` can start a client only from a `CredentialCache` entry, and only the tree fills it
  (dev plan F-20). Dropping it on Disconnect would leave a tab's Reconnect with nothing to connect from,
  because surfaces never prompt. Keeping `lastVerifiedIdentity` makes that Reconnect silent and pinned to
  the same identity. If the Entra session is gone, it fails with **Sign in again** (0001), never with a
  prompt for another account.
- The same review found that the tree drops `CredentialCache` on **every** connect failure, including
  network errors. The dev plan (WI-5 step 3) now keeps the entry for recoverable failures and evicts it
  only when credentials were rejected.

Rejected:

- **Drop `CredentialCache` on Disconnect (#1059, the earlier provisional answer A3):** it needs a second
  credential-loading path outside the tree for every provider (storage, ARM, Atlas, Kubernetes), and the
  user must retype a password that was typed only for a discovery connection.

## 0012. Keep the lifecycle design minimal: no state machine, one epoch, no prompts in getClient, one-step teardown

**Accepted** by the operator on 2026-11-19, after a review of the dev plan for over-engineering. Source:
operator input.

> the premise is simple, so I don't want to have too many managers, controllers, and reconcile tools
> processes in the plan.

> apply all simplifications to the plan, and I approve all simplifications.

The dev plan ([iterations/01-dev-plan.md](./iterations/01-dev-plan.md)) now follows these rules:

- **No stored connection state.** There is no cluster state machine, no projected surface state, no state
  service with change events, and no tRPC state subscription. A surface learns its state when it resolves
  its binding; routers return a structured "unavailable" result. The only push is teardown calling
  `disable(reason)` on each registered surface, and that registry is a plain list.
- **One staleness guard:** the per-client generation plus one per-cluster epoch. The separate startup,
  lifecycle and surface epochs, the dashboard loop token and the worker instance IDs are gone. A stale
  result is checked once on the host, before it changes anything; the webview ignores responses while its
  banner shows.
- **`getClient` never prompts.** The `interaction` parameter and the audit of every call site are gone.
  Only the tree's first connect and Sign in again may prompt. Background callers pass `background: true`
  and never replace a client.
- **Teardown is two plain functions** (confirm, then commit), with a conflict recheck right before the
  commit. No reservation in TaskService and no rollback.
- **No `onDidChangeSessions` listener.** This changes the approved plan's WI-5. The next operation's
  silent lookup finds a signed-out account.
- **Four error classes:** `EntraSignInRequiredError`, `EntraIdentityMismatchError`, `TokenCallbackError`
  for any other callback throw (all auth methods), and `ConnectionUnavailableError { reason }`.
- **The fingerprint hashes the stored connection string without its password, plus the principal.** No
  normalization; any connection-string edit counts as an identity change.
- **Smaller removals:** the 30 s replacement backoff; startup abort only when every waiter aborted;
  two Sign in again paths (it always uses `forceNewSession`); shells and the playground in the surface
  registry; the changed-token telemetry, the remaining-validity measures and `connection.recovered`
  (this changes the approved plan's WI-9); the "outcome unknown" wording for writes; checkpoints CP-1 and
  CP-3, which become ordinary PR review. PR 5 stays one PR unless its diff becomes too large.

Unchanged: everything that carries an accepted decision (0001 to 0011), the single-flight startup, the
cancelled-reuse fix, closed-client replacement, the failure classifier and the export and import lease.

## 0013. Correct the minimal design where it lost edits, identity or recovery: latch before save, epoch checks

**Accepted** by the operator on 2026-11-19. It modifies 0012. Source: a review of the dev plan against the
code for omissions that could lose data, break reconnection or force a redesign; the operator agreed with
every finding and asked to "update the plan".

The findings, each confirmed in the code, and the corrections now in the dev plan
([iterations/01-dev-plan.md](./iterations/01-dev-plan.md)):

- **A credential change could be stored while teardown was refused**, and a failed save can still have
  written the secrets (F-21). Correction: an identity-changing update sets the latch **before** it saves,
  and new tasks and leases are refused while latched. After the save, the re-read stored connection
  decides: a changed fingerprint commits the teardown, an unchanged one clears the latch. This keeps 0012's
  "no reservation"; the latch is the only thing that can be undone.
- **An old reply could overwrite a newer edit after a Reconnect as the same user.** Correction: host-side
  results check the per-cluster epoch, not only the fingerprint and the latch, and the Document View
  applies a reply only if the editor has not changed since the request.
- **The binding was lost in handoffs** (F-23). Correction: a playground stores its fingerprint on the
  document's connection, not on the shared evaluator; Collection View passes its fingerprint to import and
  export, which check it before their first `getClient`.
- **Recovery was tied to tree expansion.** 0012 removed the operation wrapper. Correction: one stateless
  function, `runWithClient`, reports failures that happen during an operation; the dashboard sampler
  classifies errors before it turns them into strings (F-24).
- **Folder deletion bypassed teardown** (F-23). Correction: it runs the teardown for every connected
  descendant, with one combined confirmation.
- **Gates.** OP-1 is split: before the handler change it can only tell code 18 apart from a socket close;
  renewal is proven after it, on a new socket of the same client (`maxIdleTimeMS`). OT-7 no longer
  requires in-flight saves to fail, because `close(force)` cancels nothing (F-22); it requires no new
  submission, no replay, no stale UI update and no claim that an unacknowledged write was not applied.

None of the corrections adds a state machine or a service; 0012's other rules stand.

## 0014. Keep in-memory connection settings after a rejection for a verified Entra identity

A final Entra database authentication rejection still evicts the client. If the connection has a
verified Entra identity, keep its existing in-memory connection settings so **Sign in again** can
start from that identity, including when invoked with only `clusterId`. The operator chose this
over deleting the settings and losing that recovery action, to keep recovery smooth.

This does not retain the rejected token, write anything to persistent storage, change destination
checks, or start a silent retry. Native authentication and RU key handling are unchanged. The
explicit sign-in path still checks the epoch after prompting and never moves an open surface to a
different identity.

## 0015. Use the existing latch to block startup after authentication rejection

Evicting a rejected client is not enough: a subsequent operation could immediately start a new
one with the same settings. Set the existing in-memory latch to `credentialsRejected` before
evicting the rejected generation. The matching explicit recovery can clear that reason only if
the epoch still matches. It cannot clear a latch set by Disconnect, Remove or a credential change.

The operator chose to reuse the existing latch rather than introduce a separate authentication
hold, keeping one place to check for an unavailable connection. The rejection latch uses the
existing epoch and does not add a subscription, new persistence, or a retry loop.

## 0016. Keep disconnected webviews open under a full-view overlay

The operator chose a simple disabled state instead of the planned warning banner. Keep the
webview and its contents mounted, but make the background unavailable for interaction. Shade
the whole view and show a calm, centered explanation with a row of actions.

Always offer **Close**. If the connection has a supported recovery action, offer it alongside
Close. If there is no repair the tab can perform, show only **Close** and leave the tab open
until the user chooses it. Do not retry rejected credentials or navigate away automatically.
Keep this component local to the lifecycle webviews for now rather than adding a general
feature to the webview framework.

## 0017. Limit unavailable webview recovery to Retry and Close view

The operator decided that editing credentials from an open webview is not needed, including as
a WI-7 follow-up. Users repair credentials or sign in again from the tree. An unavailable view
keeps its contents under the Fluent dialog and offers **Close view** and, where safe, **Retry**.
Retry may attempt a connection with the credentials already available; it must not open a
credential wizard, bypass a credential rejection or removal, silently switch identities, or
resubmit the failed operation.

Retry keeps the tab bound to its original identity and does not clear a latch. After a
same-identity repair in the tree, Retry can use the repaired connection. After an identity
change, reopen from the tree instead of moving the old view or its draft to the new identity.
A dirty Document View warns that Close view discards unsaved changes, without a second prompt.

The operator approved testing the identity guard in OP-4 and testing the WI-7 **Keep open
(disabled)** choice and its disable message in OP-5. Neither check is dropped.

## 0018. Saved connection edits permanently lock existing views

The operator chose to optimize for the common workflow: reconnect with unchanged settings.
Recovering existing tabs after an explicit credentials or connection-string edit adds complexity
for an uncommon workflow. In WI-7, any such edit saved in this VS Code window that changes stored
connection details, including a password-only change, makes existing views **Close view** only.
Keep their contents and allow dismissal for copying. Do not prompt about tabs or close them when
saving; open new views from the tree after the edit. The Disconnect and Remove tab choices are
unchanged.

Silent renewal, a network reconnect and signing back in as the same account with unchanged
settings remain supported. A cancelled edit or a save that leaves storage unchanged does not lock
views. If a failed save partially changed storage, retire the old views and tell the user the
change may be incomplete. No cross-window watcher is added. The identity guard still checks
changes from other sources, and commands still check their originating binding after pickers
and confirmations.

## 0019. Require a new Dashboard delete after Disconnect

The operator chose to cancel any pending Dashboard delete confirmation when the
connection lifecycle changes, even if the user reconnects as the same identity.
The user must start a fresh delete. This check is limited to Dashboard deletes:
ordinary same-identity replacement remains transparent, and tree commands keep
their existing behavior.

The operator also kept **Copy Collection** in the Dashboard and **Paste Collection**
in the tree only. Copy stores a tree reference, not a snapshot of the data or
credentials. The later tree Paste uses the current connection; it does not resume
a Dashboard operation. Binding the whole clipboard and index-copy flow was not
part of this change.

## 0020. Defer the cross-release comparison of late failures

The operator chose to keep descriptive telemetry and defer the WI-9 before/after comparison
for 1.2.0. Auth and closed-client unavailability can now be returned as normal RPC responses,
which the SDK records as successes without a failure signature. An apparent drop across releases
could be a reporting change rather than improved recovery.

Keep renewal, client age and entry generation, and ARM challenge queries for a single version.
Do not add an instrumentation path or keep a socket-only comparison in this release. CP-5 still
checks pre-release ingestion and records that the late-failure trend is unmeasured.

**Bounded amendment (2026-11-26):** The operator accepted [final review F3](./iterations/01-pr1136-final-review.md#f3-blocked-webview-operations-look-like-successes-in-telemetry-medium).
A valid unavailable RPC response now adds only the allowlisted `unavailableReason` property to
the existing event. The SDK result does not change. The cross-release comparison stays
deferred; CP-5 checks ingestion of the new property for a single prerelease.

## 0021. Key the in-memory connection fingerprint per extension host

The operator chose HMAC-SHA-256 with a random key held only by the extension host.
Fingerprints are compared within one running host; they are not passwords or stored
verifiers. Keep the existing URI comparison, including exclusion of the database password
in its authority, and keep the verified principal in the fingerprint. The URI's other
options may contain credentials and are not treated as sanitized data.

Do not retain historical connection strings in an identity map or persist the HMAC key.
Recheck [CodeQL alert 39](https://github.com/microsoft/vscode-documentdb/security/code-scanning/39).
If it still reports the HMAC call, leave it open for review rather than suppressing it.

## 0022. Offer a separately unauthenticated Shell from failure rows only

**Accepted** by the operator on 2026-11-27 during
[iteration 2](./iterations/02-ux-implementation-plan.md).

Replace the failure-row Shell action with **Open shell without authentication**.
Normal context-menu Shell startup remains authenticated. The anonymous entry may bypass
rejected or missing authentication holds, but must honor removal, credential-update and
explicit Disconnect guards. It does not clear a latch, use or modify `CredentialCache`,
change saved credentials or connection identity, or fall back to saved authentication.

Use an available model or stored endpoint stripped of credentials and authentication
options. Do not fetch an endpoint from ARM on this path; report an unavailable endpoint
honestly. Retain the existing host-gated TLS and emulator rules. Opening the terminal
does not promise that anonymous database operations are authorized.

This is the operator's explicit approval of the proposed policy, including its authentication
boundary. No additional rationale was supplied. Implementation remains subject to verifying
the endpoint and lifecycle contracts against the current source.

**Execution clarification (2026-11-27):** the operator approved a code-only internal command,
the missing-endpoint message **Cannot open a shell without authentication for "{0}": its
endpoint is not available.**, and stripping database, proxy and client-certificate
authentication credentials while preserving server TLS validation.

**Completion boundary (2026-11-27):** the operator questioned disabling already-working
suggestions, then agreed to metadata-only isolation for the new diagnostic anonymous path.
Normal Shell behavior remains unchanged. An internal `includeClusterMetadata` capability,
defaulting to the existing behavior, preserves local methods, commands, operators, history and
bracket suggestions while excluding shared-client database/collection/field/schema lookups in
anonymous sessions. Prewarming, schema feeds and credential-backed error explanations are also
excluded there. No fake cluster IDs or blanket suggestion disablement are authorized.
The completion provider and its existing tests are directly dependent owned files for WI-6.

**Parse-error clarification (2026-11-27):** the operator selected **1.A**: show
**Invalid connection string.** when anonymous endpoint parsing fails and discard the
original parser error/cause completely. Dependency parser errors can contain the credential-bearing
URI or username, so retaining the unsafe cause is not permitted. The bounded replacement applies
only to constructor parsing, not arbitrary startup errors.

## 0023. Keep retained-view Retry failure feedback inside the unavailable dialog

**Accepted** by the operator on 2026-11-27: F4 option B.

Keep the original unavailable reason distinct from the latest failed attempt. Use the bounded
copy **Unable to recover the connection. Try Retry again, or close this view.** for an
unclassified failure, without exposing a raw exception or stack. Announce the failure in-view
and restore Retry, Close view and X after the attempt. Do not add a host modal, change the
bound identity, or replay the failed database operation. No additional rationale was supplied.

**Runtime-control clarification (2026-11-27):** after a review found that Retry can return
a new Close-only unavailable reason, the operator selected **2.A**, qualified by:
**when a user had a Retry button visible, it should never be gone after a retry**.
The displayed reason must remain truthful without removing an already-visible Retry control
because state changes at runtime. Identity and lifecycle guards
continue to reject unsafe attempts; keeping a control visible does not authorize rebinding.

**Episode scope (2026-11-27):** the operator explicitly selected **1A**. An unavailable episode
persists while its dialog is dismissed and reopened, and ends when recovery succeeds. Once Retry
has been offered, runtime reason changes or a failed attempt do not remove it within that episode.
After success, a later initially Close-only episode does not inherit Retry.

This qualifies 0018's visible **Close view**-only policy only for an already-unavailable episode
that previously offered Retry. Saved edits still permanently block database operations and old
views never rebind to changed settings. The explicit Retry remains a guarded attempt, not a promise
that the current reason can recover. This records the operator's qualified instruction; no new
rationale is inferred.

## 0024. Classify explicit stale recovery clicks and explain only failed actions

**Accepted** by the operator on 2026-11-27: F5 option C.
The reason-specific modal copy below was superseded by [0036](#0036-simplify-obsolete-actions-and-ended-bindings-without-cutting-useful-features); the quiet paths still apply.

Refresh current tree state and explain actually failed explicit clicks using their real reason:
**This connection was removed. Choose another connection.** or
**This connection changed. Refresh the tree and try again.**
Already-completed recovery refreshes or reveals current state without an error.
Cancellation, disposed work and obsolete background replies remain quiet.

An explicit stale worker sign-in click uses its existing bounded worker surface when that
terminal or file still exists, not the tree's host-modal policy. Never connect another identity
or restart disposed work to make a stale action appear successful. No additional rationale
was supplied.

## 0025. Tree-origin failures use modals; webview-origin command feedback stays unchanged

**Accepted** by the operator on 2026-11-27.

F3 covers explicit tree-origin actions, including tree expansion and commands, but does not
turn shared webview-origin command failures into host modals. One failed action gives one
modal with a translated heading and separate detail. Tree children remain recovery actions,
not error or information rows. Background replies and cancellations stay quiet.
No additional rationale was supplied.

**Execution scope clarification (2026-11-27):** the operator selected descendant-expansion
alignment only for extension-owned Connections and Discovery TreeViews, leaving Azure Resources
unchanged. `getChildren` does not identify foreground versus background origin, and the Azure
Resources host owns its TreeView. The operator requested
[#1143](https://github.com/microsoft/vscode-documentdb/issues/1143) to investigate Azure support,
with motivating scenarios and the trade-offs of consistent feedback versus background modal
noise and host coordination. The own-view origin/event-order contract still needs verification.

**Disposition (2026-11-27):** after the advisor found no documented expansion-event ordering,
the operator selected **Ship tree-command alignment now; defer descendant expansion to #1143
until foreground attribution is supported**. This supersedes the earlier own-view-only
expansion scope for this iteration. No descendant-expansion modal change is authorized here.

## 0026. Update Credentials and Update Connection String require a closed connection

**Accepted** by the operator on 2026-11-29: option **A1** (refuse) of
[iteration 3](./iterations/03-complexity-reduction-analysis.md) proposal A. Source: operator
input after the PR 1136 Copilot review showed that C01 to C03 were all missed identity fences.

> why not say that to update credntials one needs to disconnect first. disconnect disables all
> surfaces. then a new connectin is a clear state.

> updating credentials whiel haveing a query tab oben is a true edge case and a user can work
> around limitaitons we inmpose.

> even 10 exra lines of code for a specific scenario is something ta has to maintained in the
> future and tested. this is a hidden cost that will stay with us.

- **Update Credentials** and **Update Connection String** on a connection that has a client or a
  pending startup are refused with a short message that says to Disconnect first. The refusal
  changes nothing: no latch, no teardown, no wizard. A disconnected connection (0011 keeps its
  cached credentials) can be edited.
- After Disconnect, the edit runs as on `main`: it saves, clears the cached credentials and the
  verified identity, and the next connect is a new connection with a clear state. This replaces the
  edit path of 0013 (latch before save, restore `previous`) and the `credentialsUpdating` and
  `credentialsChanged` reasons. 0018's edit lock is superseded, because no edit can be saved while
  a surface is bound to a live client.
- **Sign in again** accepts only the account and tenant the connection is pinned to. Switching
  accounts means Disconnect, Update Credentials, and connect. This removes the account label
  heuristic in `signInAgain.ts`.
- 0003 is restated: it stays a requirement, but it is met by a precondition that holds in one
  place (identity changes only while disconnected) instead of a fence at every call site.
  Disconnect, Remove, sign-out of the bound account and a rejected credential still disable
  surfaces; the trigger "Update Credentials when the fingerprint changes" is gone.

**Rejected:** A2, asking once and then running the Disconnect teardown before the wizard. It is
friendlier but adds a flow that every later change must keep working. No additional rationale was
supplied for choosing A1 beyond the quoted position.

**Accepted risks** (analysis, section 7): one extra manual step to switch credentials on an open
connection, and a wizard that starts before Disconnect can finish after an edit and Reconnect, so
it would run as the new identity. Another window can still edit stored settings; the existing
identity guard (0018) stays until 0028 is decided.

## 0027. Views kept open after Disconnect are permanently disabled; Disconnect still asks

**Accepted** by the operator on 2026-11-29: option **B2** of
[iteration 3](./iterations/03-complexity-reduction-analysis.md) proposal B, with the qualification
**"but still ask the user"**.

- Disconnect and Remove Connection keep the Close or Keep open choice, the dirty Document View
  discard prompt, and the `documentDB.connections.openTabsOnDisconnect` default (0004, 0007).
- A view that was kept open becomes **permanently disabled**. It keeps its contents for copying
  and offers **Close** only. It is never rebound, retried or revived: not after Reconnect, not
  after a sign-in, not for the same identity. After reconnecting, open new views from the tree.
  This replaces Retry on views retained across a Disconnect (0016, 0017) and the Reconnect that
  retries the Dashboard.
- The state is a boolean "disabled", not a comparison of identity, fingerprint or generation.
  A view cannot return from it, so the retirement map and the Reconnect resuming the Dashboard
  are not needed.

**Rejected:** B1, always closing the views and removing Keep open and its setting. The analysis
recommended B1 because Keep open is the one feature that forces permanent retired-view state, but
the operator chose to keep the user's ability to copy results out after Disconnect.

**Not decided here:** whether the in-view recovery overlay for failures on a live connection
(sign-in required, unreachable; **Retry** in 0016, 0017, 0023, 0024) stays. That is proposal D of
the analysis. Those decisions remain in force until the operator decides it.

## 0028. Surfaces hold only the cluster ID; remove the fingerprint, generation and binding carry-through

**Proposed** on 2026-11-29. Not yet accepted by the operator.

Once 0026 and 0027 hold, a live surface can no longer be bound to an identity that changed under
it. The analysis proposes to remove what only existed to detect that: the connection fingerprint
and its HMAC key (0021), the generation counter, `ConnectionBinding`, `resolveBoundClient`,
`connectionBindingRetirement`, `runBoundNamespaceCommand`, `boundViewOperations` and the Dashboard
delete epoch (0019). Views would carry a `clusterId`. Staleness would use one per-cluster epoch,
for startup races only, and a comparison of the failed client instance with the current one.

This would modify 0002 and 0013 and supersede 0019 and 0021. It dissolves C01 to C03 of the
[PR 1136 Copilot review](./iterations/02-pr1136-copilot-review.md). It is **Proposed**, not
Accepted, because the analysis did not audit the Shell, Playground and router footprint line by
line, and the operator has not confirmed proposals C and E. Next step: that audit, then a
decision.

## 0029. Land the simplification inside #1136 before 1.2.0

**Accepted** by the operator on 2026-11-29: "Before 1.2.0, as part of PR #1136".

0026 and 0027 change behavior that would become a compatibility obligation once 1.2.0 ships (the
edit-while-connected flow, retained views that revive, the documented "Keep your place"
behavior). The work lands on `feature/connection-lifecycle` under 0006, in policy-first order:
refuse edits while connected, make retained views permanently disabled, then delete the
machinery that stops being reachable. No additional rationale was supplied.

## 0030. Offer Disconnect and update, performing the ordinary Disconnect flow before editing

**Accepted** by the operator on 2026-11-30:

> I reconsidered 5A, and approve the option A2 (the user recieving the otiin to disconect and having that happen for them).

This changes 0026's **A1 refusal** to **A2 assistance**. Update Credentials and Update Connection
String still require a disconnected connection, but the extension offers to perform Disconnect
instead of requiring the user to find and invoke it separately. Reuse the ordinary Disconnect
flow, including its Close/Keep choice, task-conflict guard and dirty-document confirmation.
Do not begin editing if that flow is cancelled, blocked or fails. A connection already safely
disconnected does not need a redundant Disconnect.

The operator's stated distinction is that the user receives the option and has Disconnect
performed for them. No additional rationale is inferred. The pinned-account restriction on
Sign in again and 0029's pre-1.2.0 timing are unchanged.

**Implementation implications, not implementation completed:** the deeper
[analysis, section 5A](./iterations/03-complexity-reduction-analysis.md#a-identity-changes-only-while-disconnected-s7-s9)
finds that the current Disconnect command can return without teardown when the client is absent
or held. A2 must also account for pending startup and surviving surfaces/workers, and distinguish
successful teardown from those early returns. Disconnected editing still needs exclusion against
concurrent reconnect/storage writes and explicit partial-save failure reporting. Reusing teardown
does not mean deleting every latch or checking only whether a cached client exists.

**Scope clarification:** the previous analysis overstated what A/B policy choices establish.
Neither 0026/0027 nor this approval authorizes a pending write, AI request or Playground handoff
to adopt a replacement identity. Closing or freezing a view does not cancel already-running host
work automatically. The "accepted risks" wording in 0026 was not a separate operator approval of
unguarded handoffs. Broad deletion in 0028 remains unaccepted; the revised analysis recommends
keeping internal client generation, startup guards, source cancellation and worker identity pins.

## 0031. Choose package P: A2, B2, C-balanced, D2 and guarded handoffs

**Accepted** by the operator on 2026-11-30:

> please record the proposals as choosen options.

This selects **package P** in
[iteration 3, section 6](./iterations/03-complexity-reduction-analysis.md#6-packages-regenerated-2026-11-30).
It confirms B2 and chooses the recommended C-balanced and D2 proposals. This is a decision about
the target behavior and architecture; **no implementation is implied**.

- **A2 (0030):** Offer Disconnect and update, and perform the ordinary Disconnect flow before
  editing. Do not edit if Disconnect is cancelled, blocked or fails.
- **B2 (0027, reaffirmed):** Preserve the Close/Keep choice. Kept tabs retain copyable contents
  but enter a permanent read-only state on explicit Disconnect/Remove; they never reconnect,
  retry or resume. New operations use newly opened views. Ensure old Dashboard actions cannot
  route to a newer live Dashboard.
- **C-balanced:** Keep the physical-client generation inside `ClustersClient` for attributing
  late failures to the client that produced them; same-identity replacement remains supported.
  Keep startup cancellation/epochs and a one-way host-side surface lifetime. Propagate that
  lifetime/cancellation across async handoffs and check immediately before external side effects.
  Do not add a second, general-purpose ID/lease framework alongside equivalent guards. Do not
  remove the fingerprint or identity checks until their remaining callers are covered by an
  equivalent host-side lifetime contract. Worker Entra pins remain.
- **D2:** Remove the separate Retry-to-unlock workflow for recoverable webview failures. Surface
  translated, actionable operation errors; after the user repairs the cause, they explicitly
  run the operation again. Do not automatically replay writes or prompt from background polling.
  B2's permanent read-only notice still applies after an explicit Disconnect/Remove. Retain
  authentication holds, cancellation, background restraint and stale-result protection.
- **Guarded handoffs:** Do not allow a wizard, schema/model request, command or Playground opened
  from an old view to silently adopt a later connection. Preserve same-identity client recovery,
  task-conflict checks, partial-save reporting and stale Dashboard-delete cancellation.

**Rejected:** the broader 0028 proposal to reduce surfaces to `clusterId` alone and remove
fingerprint, generation and binding checks wholesale. A physical client generation and a logical
connection lifetime answer different questions; collapsing them would either invalidate ordinary
same-identity recovery or fail to stop async work across Disconnect. The chosen design keeps the
small internal generation and narrows its spread rather than adding a second universal generation
parameter to every caller.

**Rationale:** package P keeps the user-valued ability to copy from retained tabs while dropping
their harder-to-maintain promise of revival. It removes an extra Retry/unlock step after the
connection has already been repaired, without mistaking UI simplification for cancellation of
work already running on the host. A2 improves the edit flow without restoring live credential
migration.

**Implementation remains pending** on `feature/connection-lifecycle`, before 1.2.0 as required
by 0029. Follow the ordered work and required verification scenarios in iteration 3, section 6.

## 0032. Keep tabs live through same-account recovery; X on a frozen tab dismisses only its notice

**Accepted** on 2026-11-30 as a clarification of 0031. The operator selected:

> Keep it live after same-account recovery, including tree sign-in; freeze only when the old session is explicitly ended (recommended).

A token expiry, sleep/wake, socket drop, physical client replacement or sign-in requirement is
not Disconnect. If recovery is silent, leave the tab alone. If an action failed, keep the query,
results or draft and explain the next action. After repair with the pinned account the same tab
can be used again; there is no separate unlock or automatic replay of the failed operation.

Explicit Disconnect, Remove, or the successful Disconnect step of **Disconnect and update** ends
the old session. A tab the user keeps is permanently read-only. Its notice explains that the tab
is finished. **X dismisses the notice**, exposing already-loaded contents for copying; **Close
view closes the tab**. Neither action reconnects it. A new connection opens fresh live views,
even for the same account. Freezing on every drop, or on same-account tree sign-in, was not chosen:
it would force users to reopen their work in precisely the recovery scenario they want to preserve.

**Operator clarification after manual testing (2026-11-30):** **Close view** in the disconnected
notice closes Dashboard, Collection View and a clean Document View directly, without another modal.
Only a dirty Document View retains the unsaved-changes warning. This replaces the earlier blanket
close-confirmation implementation; it does not change X dismissal, permanent read-only state or
Disconnect's own Close/Keep/Cancel and dirty-document checks.

## 0033. Approve the PR1149 review dispositions with explicit complexity tradeoffs

**Accepted** by the operator on 2026-12-01:

> record the recommended solutions as approved, except:

The source is the [PR #1149 Copilot evaluation](./iterations/03-pr1149-copilot-review.md).
The operator approved its recommended options except for C01, C06, C08 and C10. This records
the choices and their stated reasoning; it does not claim that the fixes have been implemented.

| Item | Approved choice                                                                               |
| ---- | --------------------------------------------------------------------------------------------- |
| C01  | Option 3: retain the existing latch/idle eligibility check; accept the edge case              |
| C02  | Option 1: retire the prior lifetime at the common edit boundary, including idle edits         |
| C03  | Option 1: reject closed Shell origins, including callbacks captured before closure            |
| C04  | Option 1: carry the Dashboard binding/lifetime through session creation and panel publication |
| C05  | Option 1: defer the full binding guard until after bound-client resolution                    |
| C06  | Option 2 direction: clear the removed connection's Playground selection and reuse Connect     |
| C07  | Option 1: make a rejected Entra account recoverable through explicit same-account sign-in     |
| C08  | Won't fix: retain the overlay and database guards without adding local query read-only gates  |
| C09  | Option 1: settle an invalidated current collections read as interrupted                       |
| C10  | Option 2: stop failed index-build polling; require explicit manual Refresh to resume          |
| C11  | Option 1: use the localized title and detail in the existing notification contract            |
| C12  | Option 1: no standalone retained-state refactor                                               |

### Accepted exceptions and rejected alternatives

- **C01:** the operator chose option 3 because "this is an edge case, and option 1 adds a lot of
  complexity." Do not introduce the proposed teardown-completion record. A concurrent edit can
  still observe the disconnected latch before another teardown's driver close settles, including
  the reviewed close-failure case. This is an accepted limitation, not a fixed race. The command
  initiating Disconnect still awaits its own teardown and retains its existing cancellation,
  task-conflict and error handling. This qualifies 0030's absolute teardown-success wording; it
  does not remove C02's separately approved lifetime retirement.
- **C06:** the operator preferred the simpler option 2 direction because the existing **Connect**
  affordance already provides recovery. Clear the selected binding for a removed connection and
  preserve the Playground file text. Do not add option 1's shared reason-aware presentation layer.
  Ordinary Disconnect still retains its selection; removal uses the existing unbound Connect path.
- **C08:** the operator considers the existing overlay sufficient to show that the connection is
  disabled, and local editing after dismissal is the user's responsibility. Do not add the
  proposed query-editor read-only controls or treat the previous copy-only local-editing
  requirement as a blocker. This narrowly qualifies 0031/0032: retained views still cannot regain
  database access, while local Collection View query editing is accepted. Document View's
  existing read-only/dirty protection and all host lifetime/identity guards remain unchanged.
- **C10:** the operator chose stopping the poll, not option 1's new foreground/background callback
  policy. Once stopped after a recoverable failure, the table must not resume polling merely
  because connectivity or sign-in has recovered. The user must explicitly refresh the table.
  A successful manual refresh may resume normal build polling; a failed one leaves it paused.
- **C12:** the recommended no-standalone-refactor disposition is approved. The optional state
  redesign is not another required fix in this round.

The other seven recommended options are accepted as evaluated in the linked review; no additional
operator rationale is inferred. There are nine code-fix items and three no-code dispositions.
The [approved execution handoff](./iterations/03-pr1149-copilot-review.md#approved-execution-handoff)
records the separate branch/PR, model routing, advisor authority, per-fix commit/push/thread-reply
requirements and final verification iteration.

## 0034. Keep manual Refresh as the only way to resume paused index polling after Create

**Accepted** by the operator on 2026-12-01: keep Decision 0033's manual-Refresh-only rule and
document the workaround for [pre-review finding N01](./iterations/03-pr1149-copilot-review.md#n01-creating-an-index-while-polling-is-paused).
If polling was paused before a successful Create, its row can still say **Creating**. Select
**Refresh** to get the current status and resume polling if a build is still active.

The operator did not select either resuming polling on successful Create or adding a
localized pause indicator. No runtime change or exception to Decision 0033 was approved.

## 0035. Keep Dashboard Connection Diagnostics available in disconnected views

**Accepted** by the operator on 2026-12-02 while merging `main` into the feature branch, which brought
the Dashboard **Connection Diagnostics** action from [#1150](https://github.com/microsoft/vscode-documentdb/pull/1150).
The merge initially guarded it like **Copy Connection String** and **Data Migration**, so a
retained or identity-changed Dashboard returned an unavailable response instead of diagnosing.
The operator rejected that: "connection diagnostics should not be blocked."

Diagnosis is read-only and is most useful when the connection is unavailable. The Dashboard
procedure and button are therefore not bound to the view's connection lifetime; they run the tree's
existing diagnose command against the current saved node. If the connection was removed, the
missing-node error applies. This does not restore database access to a retained view, and the other
Dashboard tree-command actions keep their guards.

## 0036. Simplify obsolete actions and ended bindings without cutting useful features

**Accepted direction, not implemented by this decision.** In the [#1136 scope review](./iterations/04-pr1136-scope-and-test-review.md), the operator agreed to proposals 2 and 3 and to trimming duplicate tests. Their criterion was to keep beneficial features that are cheap to maintain.

- Use one actionable explanation for an obsolete explicit recovery action. Keep real repair instructions specific, and keep cancellation and obsolete background work quiet.
- An old binding need only say that its session ended, not preserve each historical reason. Keep the current connection's precise state, cancellation before side effects, dirty-data protection, and recovery after failed removal. No particular replacement data structure was approved.
- Consolidate repeated command-state and dismissal matrices. Retain tests that prove different safety boundaries: wrong identity, command replay, stale work or lost drafts.
- Keep Azure Discovery/ARM in #1136: the operator considers it a good solution already in place. Reject #4 (always closing views) as too aggressive; preserve Close/Keep/Cancel. Reject #5: Show Connection Stats stays because it is useful for debugging.

**Open, not a reversal of 0022:** the operator asked to evaluate extracting the isolated Shell as future work and exposing it in Connection Diagnostics, either instead of or alongside the tree entry. They see diagnostic value but substantial cost for an edge case. No removal, additional entry point or deletion of isolation tests is approved.

## 0037. Measure a later successful read in the same Collection View tab

The operator asked for fidelity without excessive tracking and approved recording this choice.
Reuse `collectionSessionId` on the existing first-page Find/Refresh RPC. It identifies the
original tab across physical client replacement, whereas `connectionCorrelationId` identifies
the physical client. A successful read in a fresh tab, a token returned, or a repair click is
not evidence that the affected tab is usable again. A new `connection.recovered` event, a
cluster-wide tracking ID and per-operation tracing are unnecessary for this question.

Report [within-version counts](./telemetry.md#did-an-affected-collection-view-tab-complete-another-database-read)
with an explicit unknown group. This measures subsequent use, not the cause of recovery,
worker or write recovery, or a release-wide improvement. Keep 0020's cross-release deferral.

## 0038. Confirm Close all for the exact editable Document Views it will close

For [PR #1136 C06](https://github.com/microsoft/vscode-documentdb/pull/1136#discussion_r4777769769),
the operator selected the conservative fix: Disconnect and Remove Connection must confirm
discarding changes before closing editable Document Views, even if the host last heard that
they were clean. Only editable views covered by that confirmation can be closed. This changes
the teardown confirmation in 0032, not the dirty-only warning on a retained tab's **Close view**.
