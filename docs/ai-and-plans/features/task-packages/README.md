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

**Status:** extracted into the feature branch; W1-W7 merged through
[`#1165`](https://github.com/microsoft/vscode-documentdb/pull/1165) on 2026-12-02; `0.1.0` cleared
for npm publication as an unstable API ([decision 0021](./decisions.md#0021--publish-0x-now-before-the-nosql-contract-review-as-an-unstable-api)) ·
**Created:** 2026-11-05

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
assumed ordered, MongoDB-style partial writes. The packages are published as 0.x before the NoSQL
contract review; their READMEs mark versions below 1.0.0 as an unstable API.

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

**Update 2026-12-11:** PR #1165 merged into the feature branch on 2026-12-02, so the "draft" wording
below is out of date. `origin/main` was merged into the feature branch the same day as this update.
Under [decision 0021](./decisions.md#0021--publish-0x-now-before-the-nosql-contract-review-as-an-unstable-api)
both packages are cleared for publication at `0.1.0` and released through the ADO npm pipelines (`build-npm-packages.yml`,
then `release-npm-packages.yml`, `vscode-ext-tasks` first).

The package extraction and documentation merged into the feature branch on 2026-11-24. Older
"in progress" notes in iteration 01 describe the state before those merges.

[Iteration 02](./iterations/02-consumer-follow-ups-plan.md) records seven small correctness and
API follow-ups. The operator later authorized implementation, and W1-W7 plus the post-review
cancellation regression fix are committed on `task-packages-iteration-02`. Final fresh 2026-12-02
Case 1 evidence is `npm run build` exit 0 and the exact nine-file targeted run at 211 tests passed,
0 failures. The commit refs and exact commands are recorded inline in the iteration plan. On
2026-12-02, the operator separately requested the Case 2 checks without requesting ready-for-review.
All eight commands were run: `l10n`, `prettier-fix`, `l10n:check`, lint, build,
`typecheck:tests`, full Vitest, and package. The initial lint run failed on a promise-returning
`onStats` test callback (`no-misused-promises`, line 559); after a bounded test-only typed
spy/options fix, lint and the strict package-test typecheck passed, as did the focused writer test
(1 file, 78 tests). The earlier intentional full run passed 440 files with 9,853 tests passed,
1 skipped in 137.39 s, and packaging produced `vscode-documentdb-1.1.1-alpha.0.vsix` (210 files,
8.99 MB). That full runtime/package result was before the test-only fix and was not rerun
afterward. No TDD failures occurred. See the iteration plan for exact exit scope.

PR #1165 targets `feature/task-engine-refactor` from the exact base
`86be0fbf77981c381fc61e20f0d799588dfb28a7`; it remains draft and is not merged. The current
Case 2 follow-ups are tracked with draft PR #1165: generated localization is committed as
`69ca9e4966590a0de1b14aabdba35f1749b80f07`, and the bounded W5 test-only lint fix and formatting
are committed as `ba72776e4d3d7d18595e309cb25d40b64ed0867a`. On 2026-12-02, the operator explicitly
authorized committing and pushing these fixes and this documentation follow-up to the same draft
PR. The documentation follow-up will be committed and pushed by the runner; no documentation
commit hash or completed push is claimed here. Ready-for-review is still blocked because a formal
Iteration 02 AI pre-review under `iterations/` and operator inline author decisions are missing;
only the iteration 01 review exists. No ready/merge/AI-review/publication action is claimed. Under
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

| Date                    | PR                                                                        | What changed                                                                                                                                                                                        | Docs                                                                                                    |
| ----------------------- | ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| 2026-11-05              | —                                                                         | Analysis, package structure and plan                                                                                                                                                                | [iterations/01-extraction-plan.md](./iterations/01-extraction-plan.md)                                  |
| 2026-11-24              | #1125, #1126, #1127                                                       | Packages and consumer documentation merged into the feature branch                                                                                                                                  | [iterations/01-extraction-plan.md](./iterations/01-extraction-plan.md)                                  |
| 2026-11-30 / 2026-12-02 | [#1165](https://github.com/microsoft/vscode-documentdb/pull/1165) (draft) | Small follow-ups implemented; exact Case 1 validation and requested Case 2 checks executed; focused reruns followed a bounded test-only lint fix; larger changes await controlled consumer evidence | [iterations/02-consumer-follow-ups-plan.md](./iterations/02-consumer-follow-ups-plan.md)                |
| 2026-12-11              | —                                                                         | Publishing gate lifted; ADO npm pipelines pack and release both packages; READMEs mark 0.x as unstable API                                                                                          | [decisions.md](./decisions.md#0021--publish-0x-now-before-the-nosql-contract-review-as-an-unstable-api) |

## Open questions

- Partition key support and the meaning of `GenerateNewIds` for Azure Cosmos DB for NoSQL. To be
  settled in the contract review with the NoSQL team.

## Reading order

1. This README
2. [design.md](./design.md)
3. [decisions.md](./decisions.md)
4. [iterations/01-extraction-plan.md](./iterations/01-extraction-plan.md)
5. [iterations/02-consumer-follow-ups-plan.md](./iterations/02-consumer-follow-ups-plan.md)
