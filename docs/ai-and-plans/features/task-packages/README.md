---
feature: task-packages
kind: notes
status: active
created: 2026-11-05
code:
    - packages/vscode-ext-tasks/**
    - packages/vscode-ext-tasks-data-transfer/**
    - src/services/taskService/**
    - src/commands/pasteCollection/**
    - src/commands/pasteIndexes/**
---

# Task Service and Data Transfer Packages

**Status:** extracted into the feature branch; W1-W7 committed and Case 1-validated on
`task-packages-iteration-02`, unpublished · **Created:** 2026-11-05

> Extract the Task Service and the database-neutral document transfer engine from this extension
> into two shareable npm packages, so another VS Code extension can run the same copy-and-paste
> task over its own database without forking the code.

## Motivation

The Task Service was built a long time ago as a small framework: it registers and runs background
tasks, reports their progress in VS Code notifications, and blocks destructive operations on
resources that a running task uses. On top of it sits a document transfer engine (readers, a
streaming writer, adaptive batching, throttle recovery) and the Copy and Paste Collection task.
The engine was designed to be database independent from the start; only the readers, writers and
index copier for the DocumentDB API are database specific.

This extension covers DocumentDB and Azure Cosmos DB for MongoDB (RU). Another team will do the
same work for **Azure Cosmos DB for NoSQL** in `microsoft/vscode-cosmosdb`, where RU throttling is
the normal case rather than an edge case. Without shared packages, that team either rebuilds
throttle recovery, batching, keep-alive and the task UI, or copies them and the two copies drift.
That has already happened once: the webview theming layer existed as a near-identical fork in
`vscode-cosmosdb` before [`@microsoft/vscode-ext-webview-fluentui`](../webview-fluentui-package/README.md)
converged it. A code search of `vscode-cosmosdb` on 2026-11-05 found no copy of the Task Service,
so this time the second consumer is planned rather than an existing fork.

Extraction started with in-place refactors because the original code depended on `vscode`, the
extension's `ext` globals, or `@microsoft/vscode-azext-utils` telemetry, and throttle recovery
assumed ordered, MongoDB-style partial writes. The extracted packages remain unpublished pending
the NoSQL contract review and a publishing approach.

## Target shape

Two packages, named as a family, following the existing package conventions (ESM only, subpath
exports, peers for shared runtime dependencies, no product strings, no telemetry backend):

| Package                                     | Root entry (`.`)                                                                       | Subpaths                                                                   |
| ------------------------------------------- | -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `@microsoft/vscode-ext-tasks`               | Task lifecycle, registry, resource conflict rules, injected logger/telemetry/strings   | `./vscode`: progress notifications, conflict modal, lifecycle log observer |
| `@microsoft/vscode-ext-tasks-data-transfer` | Reader/writer contracts and engine: buffering, batching, retry, keep-alive, statistics | `./copy-collection`: the database-neutral Copy and Paste Collection task   |

The second package has the first as a required peer. Product UX, the DocumentDB adapters and all
product glue stay in this extension. See [design.md](./design.md) for the full boundary.

## Current iteration

The package extraction and documentation merged into the feature branch on 2026-11-24. Older
"in progress" notes in iteration 01 describe the state before those merges.

[Iteration 02](./iterations/02-consumer-follow-ups-plan.md) records seven small correctness and
API follow-ups. The operator later authorized implementation, and W1-W7 plus the post-review
cancellation regression fix are committed on `task-packages-iteration-02`. Final fresh 2026-12-02
Case 1 evidence is `npm run build` exit 0 and the exact nine-file targeted run at 211 tests passed,
0 failures; there were no source changes after 2026-11-30. The commit refs and exact commands are
recorded inline in the iteration plan. On 2026-12-02, explicit git/push/draft authorization
removed the earlier blocker for a draft PR targeting `feature/task-engine-refactor`; the exact
branch base is `86be0fbf77981c381fc61e20f0d799588dfb28a7`. No draft PR is claimed here.
Under
[decision 0020](./decisions.md#0020--small-follow-ups-then-consumer-led-integration), larger
changes still wait for the NoSQL team's actual integration experience. The recommended next
step is a consumer-led controlled workflow experiment, not an authorized pilot. The small
follow-ups do not establish the full requested consumer contract: safe unknown-write handling,
an honest bounded receipt, and awaited cleanup remain conditions for real-data use. They are not
production, A1-A7, consumer/main-branch, or publication readiness.

## Code map (today)

- `packages/vscode-ext-tasks/src/**`: task core and VS Code presentation
- `packages/vscode-ext-tasks-data-transfer/src/**`: transfer engine and Copy and Paste Collection task
- `src/services/taskService/data-api/**`: DocumentDB API adapters
- `src/services/taskService/tasks/**`: Copy Indexes and a demo task
- `src/commands/pasteCollection/**`, `src/commands/pasteIndexes/**`: wizards and task assembly
- `src/documentdb/ClustersExtension.ts`: attaches progress reporting, lifecycle logging, and the
  product-specific survey completion subscriber at activation

## Related documentation

- [Task package README](../../../../packages/vscode-ext-tasks/README.md) and
  [transfer package README](../../../../packages/vscode-ext-tasks-data-transfer/README.md):
  public contracts, consumer examples, and adapter guidance
- [Task Service integration](../../../../src/services/taskService/README.md) and
  [DocumentDB API adapters](../../../../src/services/taskService/data-api/README.md):
  extension-specific implementation
- [copy-paste-collections](../copy-paste-collections/README.md): the feature this engine serves
- [webview-ext-package](../webview-ext-package/README.md) and
  [webview-fluentui-package](../webview-fluentui-package/README.md): the package precedents this
  plan follows

## Decisions

Recorded in [decisions.md](./decisions.md).

## Timeline

| Date       | PR  | What changed                         | Docs                                                                   |
| ---------- | --- | ------------------------------------ | ---------------------------------------------------------------------- |
| 2026-11-05 | —   | Analysis, package structure and plan | [iterations/01-extraction-plan.md](./iterations/01-extraction-plan.md) |
| 2026-11-24 | #1125, #1126, #1127 | Packages and consumer documentation merged into the feature branch | [iterations/01-extraction-plan.md](./iterations/01-extraction-plan.md) |
| 2026-11-30 / 2026-12-02 | — | Small follow-ups implemented and committed on `task-packages-iteration-02`; fresh exact Case 1 validation passed; larger changes await controlled consumer evidence | [iterations/02-consumer-follow-ups-plan.md](./iterations/02-consumer-follow-ups-plan.md) |

## Open questions

- Partition key support and the meaning of `GenerateNewIds` for Azure Cosmos DB for NoSQL. To be
  settled in the contract review with the NoSQL team.
- Publishing: there is no publish workflow for the `@microsoft/vscode-ext-*` packages today.

## Reading order

1. This README
2. [design.md](./design.md)
3. [decisions.md](./decisions.md)
4. [iterations/01-extraction-plan.md](./iterations/01-extraction-plan.md)
5. [iterations/02-consumer-follow-ups-plan.md](./iterations/02-consumer-follow-ups-plan.md)
