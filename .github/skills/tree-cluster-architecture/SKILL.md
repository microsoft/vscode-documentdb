---
name: tree-cluster-architecture
description: Patterns for cluster nodes and tree data providers in vscode-documentdb. Use when adding or changing a cluster tree item, discovery provider, Connections/Azure/Discovery tree hierarchy, tree/list mode, cluster identity, treeId/clusterId lookup, Collection View import/export resolution, reveal behavior, credentials, shell actions, or copy connection string support.
---

# Tree Cluster Architecture

Use this skill whenever a tree node represents a database cluster or a hierarchy change can move a cluster node.

## Non-Negotiable Rule

Every **browsable cluster node** must extend `ClusterItemBase<TModel>` from `src/tree/documentdb/ClusterItemBase.ts`.

Do not implement a cluster as a plain `TreeElement` or `createGenericElement*` node. Hand-rolled cluster nodes silently lose shared behavior and force each feature to reimplement it:

- database and collection expansion
- credential/client cache integration
- retry and open-shell recovery nodes
- the canonical `treeItem_documentdbcluster` context tag
- standard command/menu eligibility
- `getCredentials()` used by Copy Connection String and Save/Add to Connections flows
- consistent connection progress, cancellation, and error handling

Generic tree elements are appropriate for structural parents, placeholders, actions, and **non-browsable state rows**. When a state becomes browsable, render a `ClusterItemBase` subclass.

## Implementing a Cluster Item

1. Define a model extending `BaseClusterModel`.
2. Construct a `TreeCluster<TModel>` containing both stable identity and tree position.
3. Extend `ClusterItemBase<TModel>` and call `super(cluster)`.
4. Implement:
   - `getCredentials(): Promise<EphemeralClusterCredentials | undefined>`
   - `authenticateAndConnect(): Promise<ClustersClient | null>`
5. Optionally override:
   - `beforeCachedClientConnect()` for tunnels or reachability preparation
   - presentation through `descriptionOverride`, `tooltipOverride`, `iconPath`, or a justified `getTreeItem()` override
6. Preserve the base context value. Add feature tags with `createContextValue([this.contextValue, ...extraTags])`; never replace it with a string that omits `treeItem_documentdbcluster`.
7. Use `this.cluster.clusterId` for `CredentialCache` and `ClustersClient`, never `this.id`.

Representative subclasses:

- Stored connection: `src/tree/connections-view/DocumentDBClusterItem.ts`
- Kubernetes discovery: `src/plugins/service-kubernetes/discovery-tree/documentdb/KubernetesResourceItem.ts`
- Atlas discovery: `src/plugins/service-atlas-mongodb/discovery-tree/AtlasClusterItem.ts`
- Managed synthetic cluster: `QuickStartClusterItem` in `src/tree/connections-view/LocalQuickStart/LocalQuickStartItem.ts`

## Dual Identity Contract

A cluster has two IDs with different ownership:

| ID          | Meaning                            | Stability                                      | Valid uses                                                                       |
| ----------- | ---------------------------------- | ---------------------------------------------- | -------------------------------------------------------------------------------- |
| `clusterId` | Stable resource/cache identity     | Must survive tree moves and layout changes     | credentials, clients, sessions, serialized webview context, reverse lookup input |
| `treeId`    | Current hierarchical tree position | May change with folders, parents, or view mode | `TreeElement.id`, child IDs, reveal/navigation                                   |

Rules:

- `clusterId` must not contain `/`.
- `treeId` must represent the node's actual rendered path.
- `viewId` must identify the branch provider that owns the rendered node.
- Child IDs derive from `treeId`, using helpers such as `buildDatabaseTreeId()` and `buildCollectionTreeId()`.
- Never cache by `treeId` or `this.id`.
- Never assume a stable ID is also a tree path unless the provider explicitly guarantees `clusterId === treeId`.
- Never change tree construction without checking reverse lookup from `clusterId`.

## Connection Binding Contract

A long-lived surface binds to `{ clusterId, fingerprint, generation }`, not to a `ClustersClient`
instance. Resolve the client for every operation through that shared binding with
`ClustersClient.resolveBoundClient()` or `runWithClient()`. Never retain a `ClustersClient` in view,
router, shell, playground, task, or clipboard state.

- A normal replacement advances the physical client generation while keeping the fingerprint.
  An operation bound to the old generation must not attribute its late failure to the replacement,
  but a later explicit operation may use the replacement for the same identity.
- Explicit Disconnect, Remove or Disconnect-before-update retires the logical host lifetime once.
  That cutoff is one-way: same-account `Reconnect` creates a new live session but does not revive
  retained views or canceled handoffs from the retired lifetime.
- A different fingerprint is an identity or settings change. Never rebind an existing surface.
- Use one shared per-operation resolution path. Assert binding/latch state after client resolution,
  and capture the originating lifetime or cancellation signal across async handoffs. Check it
  again immediately before external side effects, replies and Playground/model sends.
- An operation may hold the resolved client only for the duration of that operation. A stale reply
  must not mutate the new connection or replay a failed write.
- Shell and Playground workers may keep their own connection, but pin the originating identity and
  use equivalent renewal, cancellation and lifetime checks when they respawn.
- Ordinary token, sign-in or network repair is not retirement. Keep the same tab usable and show
  an actionable error for a failed operation; require no Retry-to-unlock step and no automatic
  replay. A retained tab after explicit teardown is permanently read-only: dismissing its notice
  exposes only copyable contents, and closing it requires the normal dirty confirmation.

The failure-row **Open shell without authentication** entry is separate from normal authenticated
Shell startup. It binds to a sanitized endpoint and re-reads it with epoch/latch checks, without
`CredentialCache`, an authentication pin or a token relay. Only credential-rejection/sign-in/missing
credential holds may be bypassed; Disconnect, removal and updates still block it. Keep local
completion behavior, but exclude shared authenticated metadata and credential-backed explainers.

## Design Rendering and Lookup Together

When adding a cluster hierarchy or a tree/list mode, specify these four functions before coding:

1. **Stable identity:** How is `clusterId` built and made collision-safe?
2. **Rendering:** How is `treeId` built in every layout?
3. **Ownership:** Which branch provider receives `viewId` and `clusterId` later?
4. **Reverse lookup:** How does that provider recover the current `treeId` and then the collection node?

The round trip must hold:

```text
rendered cluster
  -> { clusterId, treeId, viewId }
  -> open Collection View with { clusterId, viewId }
  -> owning provider resolves current treeId
  -> provider resolves <treeId>/<database>/<collection>
```

### Connections View

Persisted connections use `clusterId = storageId`. Reconstruct the current folder path from storage with `buildFullTreePath()`; do not persist or guess an old `treeId`.

Synthetic nodes are not in connection storage. Their feature must own:

- an exact, side-effect-free ownership predicate
- tree path builders used by rendering and reveal code
- stable-ID-to-tree-ID resolution

The Connections provider may dispatch to that feature before falling back to persisted storage. Classify ownership **before invoking feature code**, so a feature resolver failure cannot break ordinary stored connections. See:

- `src/tree/connections-view/resolveConnectionsClusterTreeId.ts`
- `src/tree/connections-view/LocalQuickStart/quickStartTreeIdentity.ts`

Do not put feature-specific ID prefixes or synthetic paths into `buildFullTreePath()`.

### Discovery View

`clusterId` is provider-prefixed. The current `DiscoveryBranchDataProvider` removes that prefix and finds a cached tree node by its final suffix. Therefore every layout for that provider must end the cluster `treeId` with the same stable unprefixed suffix.

- Preserve visible hierarchy in preceding path segments.
- Use one helper to build the stable suffix for both `clusterId` and every tree layout.
- Make the suffix collision-safe within the provider.
- Test tree and list modes separately.
- Do not rely on cluster display names alone when uniqueness is scoped by project, namespace, context, or source.

This suffix lookup is a current compatibility contract, not an ideal general identity mechanism. Issue #869 tracks exact stable-identity lookup. Until that changes, new Discovery providers must satisfy the suffix contract.

### Azure Resources View

Direct lookup is valid only where the provider intentionally guarantees `clusterId === treeId`. Document that invariant and test it.

## Provider Responsibilities

Branch providers must implement both when their clusters can open Collection View:

- `findClusterNodeByClusterId(clusterId)`
- `findCollectionByClusterId(clusterId, databaseName, collectionName)`

Prefer one shared cluster-ID-to-tree-ID resolver so cluster and collection lookup cannot drift. Once the cluster node is known, use scoped child lookup to avoid expanding unrelated branches.

Do not silently fall back between providers or storage zones unless identity ownership is explicit. An owned but currently unavailable synthetic cluster should return `undefined`, not masquerade as a persisted connection.

## Required Tests for New Cluster Nodes or Layouts

Add focused tests before considering the feature complete.

### 1. Base cluster behavior

- The browsable item is a `ClusterItemBase` subclass.
- Its context value retains `treeItem_documentdbcluster` plus feature tags.
- `getCredentials()` is implemented for commands that need connection material.
- Expansion returns database nodes and base failure paths return retry/open-shell nodes as applicable.

Use `src/tree/documentdb/ClusterItemBase.test.ts` as the base-behavior reference.

### 2. Identity invariants

- `clusterId` is stable and slash-free.
- Moving folders or switching layout changes only `treeId`, not `clusterId`.
- IDs remain unique where display names can repeat.
- Cache operations use `clusterId`, not `treeId`.

Use `src/tree/connections-view/models/ConnectionClusterModel.test.ts` as a reference.

### 3. Render-to-lookup round trip (mandatory)

Construct the cluster through the **real parent/root item**, not only as a model fixture, then assert:

```typescript
expect(rendered.cluster.clusterId).toBe(expectedStableId);
expect(rendered.cluster.treeId).toBe(expectedTreePath);
expect(await provider.findClusterNodeByClusterId(rendered.cluster.clusterId)).toBe(rendered);
expect(await provider.findCollectionByClusterId(rendered.cluster.clusterId, databaseName, collectionName)).toBe(
  expectedCollection,
);
```

This test must exist for every materially different layout: root/folder, tree/list, or other synthetic hierarchy. It would have caught both the Atlas suffix mismatch and the Quick Start storage-path mismatch.

### 4. Ownership isolation for synthetic nodes

- Exact owned ID uses the feature resolver.
- Ordinary IDs never invoke the feature resolver.
- Owned-but-unavailable IDs do not fall through to persisted lookup.
- A feature resolver failure cannot affect ordinary persisted lookup.

Use `src/tree/connections-view/resolveConnectionsClusterTreeId.test.ts` as a reference.

### 5. Command compatibility

At minimum, verify the context contract and `getCredentials()` path needed by:

- Copy Connection String
- Open Shell
- Save/Add to Connections when enabled

If a command is intentionally unavailable, gate it explicitly with context values and document why; do not omit base behavior accidentally.

## Failure Presentation: Actions Only

The tree shows **actions, never error or information rows**. When expanding a cluster fails, the
reason goes in a **modal** (`showErrorMessage(..., { modal: true, detail })`, translated through
`ErrorExplanationService` where available). The children are only recovery actions:
"Diagnose connection…", "Open shell without authentication" (on every failure, so experts can debug
in the shell even when connecting or sign-in failed), and provider-owned
actions such as "Update credentials…" via `errorRecoveryActions`
(`ClusterItemBase.createErrorRecoveryChildren`).

Keep a fixed relative order: configuration/targeted repairs, diagnosis/inspection, shell,
destructive recovery, and **Retry always last** (including "Retry setup…").
Providers prepend repairs; **Update connection string** precedes **Update credentials** when both
exist. Then `ClusterItemBase` renders **Retry sign-in** when a verified Entra identity can recover,
followed by **Diagnose connection…** and **Open shell without authentication**. **Retry** is last. When **Retry sign-in** or
the stored-credential rejection action replaces Retry, do not add an ordinary Retry row too.
Failure classification changes availability, never ordering. When healthy resources coexist with
recovery actions, render the healthy resources first and the recovery block last.

A connected cluster's `TreeItem.contextValue` includes the `connected` tag while a client exists
and no lifecycle latch blocks it. Preserve the base context value and use this tag to gate
Disconnect. A user-disconnected cluster renders its single **Reconnect** action instead of database
children; Remove and rejected credentials use their own states and must not be exposed as
user-disconnected.

Do not add a child whose purpose is to show a message (an error label, a "sign-in required" row,
a tooltip-only info node), even with an icon. Better wording belongs in the modal and in the
Diagnose connection panel, not in the tree.

## Review Checklist

Before approving a cluster tree change, answer yes to all:

- [ ] Browsable cluster extends `ClusterItemBase`.
- [ ] Base cluster context tag is preserved.
- [ ] `clusterId`, `treeId`, and `viewId` have documented owners.
- [ ] Credentials and clients use `clusterId` only.
- [ ] Long-lived surfaces retain bindings, not `ClustersClient` instances.
- [ ] Normal same-fingerprint generation replacement remains separate from one-way lifetime retirement.
- [ ] Per-operation resolution uses the shared path and checks the binding after resolution.
- [ ] Async handoffs fence external side effects with the captured lifetime or cancellation.
- [ ] Every rendered layout has a reverse lookup strategy.
- [ ] Cluster and collection lookup share one resolver.
- [ ] Synthetic ownership is exact and isolated from stored lookup.
- [ ] IDs are collision-safe beyond display names.
- [ ] A real render-to-lookup round-trip test covers every layout.
- [ ] Standard cluster commands work or are explicitly gated off.
- [ ] Failures show a modal; tree children are recovery actions only, never error or info rows.
- [ ] Recovery actions keep provider repairs first, diagnosis and shell next, and Retry last.
- [ ] The `connected` context tag gates Disconnect and disappears while a lifecycle latch applies.
