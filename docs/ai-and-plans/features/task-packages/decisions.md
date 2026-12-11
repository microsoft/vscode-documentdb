---
feature: task-packages
kind: decisions
status: active
created: 2026-11-05
---

# Task Service and Data Transfer Packages Decisions

> Decisions for extracting the Task Service and the document transfer engine into shareable
> packages. The initial entries come from the planning discussion on 2026-11-05; later entries
> record subsequent operator decisions.

| #    | Decision                                                                     | Status              | Changed from the proposal?                                             | Date       | PR    |
| ---- | ---------------------------------------------------------------------------- | ------------------- | ---------------------------------------------------------------------- | ---------- | ----- |
| 0001 | Two packages, not four                                                       | Accepted            | Merged the maintainer's four-way split into two                        | 2026-11-05 | —     |
| 0002 | Task core and VS Code presentation ship in one package                       | Accepted            | Raised by the maintainer                                               | 2026-11-05 | —     |
| 0003 | Name the packages as a family                                                | Accepted (modified) | Renamed from `vscode-ext-data-transfer` after maintainer review        | 2026-11-05 | —     |
| 0004 | The tasks package is a required peer of the data transfer package            | Accepted            | Changed from an optional peer                                          | 2026-11-05 | —     |
| 0005 | Product UX, including option pickers, stays in the extension                 | Accepted            | Confirmed on the maintainer's question                                 | 2026-11-05 | —     |
| 0006 | Packages never call `vscode.l10n.t`; the consumer injects strings            | Accepted            | Follows from how `npm run l10n` extracts strings                       | 2026-11-05 | —     |
| 0007 | Delete `RetryOrchestrator`; keep the shipped inline retry loop               | Accepted            | Raised by the maintainer                                               | 2026-11-05 | —     |
| 0008 | Keep every refactor behavior-neutral for the DocumentDB path                 | Accepted            | —                                                                      | 2026-11-05 | —     |
| 0009 | Make partial-write reporting pluggable through one outcome shape             | Accepted            | Requested by the maintainer; outcome shape open until the NoSQL review | 2026-11-05 | —     |
| 0010 | Layer writer settings: package < adapter < caller                            | Accepted            | Requested by the maintainer                                            | 2026-11-05 | —     |
| 0011 | Treat a server-suggested wait as a floor, without a cap                      | Accepted            | Simplified by the maintainer                                           | 2026-11-05 | —     |
| 0012 | Keep task telemetry event and property names                                 | Proposed            | —                                                                      | 2026-11-05 | —     |
| 0013 | Ship 0.x until the contract review with the NoSQL team                       | Proposed            | —                                                                      | 2026-11-05 | —     |
| 0014 | Document packages with examples, reference code and a For agents section     | Accepted            | Requested by the maintainer                                            | 2026-11-05 | —     |
| 0015 | The DocumentDB reader receives a lazy client provider                        | Accepted            | Confirmed by the maintainer                                            | 2026-11-20 | —     |
| 0016 | An initialization failure ends the task and is shown once                    | Accepted            | Recommended option, chosen by the operator                             | 2026-11-23 | #1114 |
| 0017 | Keep at most N finished tasks, evicted at registration                       | Accepted            | Operator kept `deleteTask` public and asked for a configurable N       | 2026-11-23 | —     |
| 0018 | Conflict checks stay with the consumer; registerTask does not refuse         | Accepted            | Recommended option, chosen by the operator                             | 2026-11-23 | —     |
| 0019 | Extraction may start before the NoSQL contract review; only publishing waits | Superseded by 0021  | Decided by the operator                                                | 2026-11-23 | —     |
| 0020 | Small follow-ups first; let consumer integration guide the next iteration    | Accepted            | Operator deferred larger changes pending concrete consumer experience  | 2026-11-30 | —     |
| 0021 | Publish 0.x now, before the NoSQL contract review, as an unstable API        | Accepted            | Operator lifted the publishing gate of 0019                            | 2026-12-11 | —     |

> Entries below are semantically immutable. Append a new decision rather than rewriting an old one,
> and record a reversal as a new entry plus a status change in the table.

**Status vocabulary:** `Proposed` · `Open` · `Accepted` · `Accepted (modified)` · `Deferred` ·
`Superseded by D#` · `Rejected`

## 0001 — Two packages, not four

**Status:** Accepted · **Date:** 2026-11-05 · **Raised by:** maintainer

### Question

The maintainer considered four packages: the task service core, its UI, the data readers and
writers, and a dedicated copy-and-paste package. Is that the right granularity?

### Decision

Two packages: `@microsoft/vscode-ext-tasks` (task core with its VS Code presentation) and
`@microsoft/vscode-ext-tasks-data-transfer` (the engine, with the copy task under
`./copy-collection`). Runtime and audience differences are expressed as subpaths, as in
`@microsoft/vscode-ext-webview` (`.`, `/host`, `/webview`, `/react`).

### Reasoning

- The UI is about 350 lines, is useless without the core, and would always be released with it.
- The copy task is about 580 lines bound to the engine's types (`StreamWriteResult`,
  `StreamingWriterError`, `CollectionIndexCopier`); a package of its own adds publishing overhead
  without independent versioning value.
- The engine is kept apart from the task core because it is where throttling tuning and the NoSQL
  team's changes will happen; those should not force a release of the task core.

### Rejected alternatives

- **Four packages:** too granular; three of the four boundaries never version independently.
- **One package with four subpaths:** the lowest publishing overhead, but ties task core releases
  to engine changes. Kept as the fallback if publishing two packages proves costly.

## 0002 — Task core and VS Code presentation ship in one package

**Status:** Accepted · **Date:** 2026-11-05 · **Raised by:** maintainer

### Decision

The progress notifications, the conflict modal and the lifecycle log observer ship in
`@microsoft/vscode-ext-tasks` under `./vscode`. The root entry imports no `vscode` module.

### Reasoning

The presentation only consumes registry events. A subpath keeps the root testable without a VS Code
stub while sparing consumers a second package. A future webview task panel can be added as
`./react`.

## 0003 — Name the packages as a family

**Status:** Accepted (modified) · **Date:** 2026-11-05 · **Raised by:** maintainer

### Question

The first proposal named the second package `@microsoft/vscode-ext-data-transfer`. The maintainer
pointed out that it implements the task API. What should it be called?

### Decision

`@microsoft/vscode-ext-tasks` and `@microsoft/vscode-ext-tasks-data-transfer`.

### Reasoning

This follows webview-fluentui-package decision 0002: a shared stem keeps the pairing obvious, and
the suffix names the boundary rather than a category. The admission test becomes "does this exist
to move documents from a source to a target as a task?". Here the shared stem is more accurate than
in the webview pair, because these two packages do depend on each other.

### Rejected alternatives

- **`vscode-ext-data-transfer`:** accurate for the engine, but hides the dependency and the family.
- **`vscode-ext-tasks-collection-copy`:** too narrow if import or export to a file later reuses the
  engine.
- **Copy task at the root and the engine under `./engine`:** puts the task first, but makes adapter
  authors (the NoSQL team) import from a subpath.

## 0004 — The tasks package is a required peer of the data transfer package

**Status:** Accepted · **Date:** 2026-11-05 · **Raised by:** agent, after 0003

### Decision

`@microsoft/vscode-ext-tasks` is a required peer, not an optional one.

### Reasoning

Every known consumer, including the NoSQL team, wants the copy task and not only the engine. An
optional peer would serve a consumer that does not exist. The root entry still does not import
`Task`, so the layering stays clean.

## 0005 — Product UX, including option pickers, stays in the extension

**Status:** Accepted · **Date:** 2026-11-05 · **Raised by:** maintainer

### Question

Is the UI for choosing options, such as the conflict resolution strategy, part of a package?

### Decision

No. The packages own what an option means and how it behaves (`ConflictResolutionStrategy` and the
writer contract). The extension owns how a user chooses it and how it is worded: wizards, quick
picks, warnings, confirmations, tree annotations and copy and paste state. Writers declare
`supportedConflictStrategies` so the extension's picker can hide what a target cannot do.

### Reasoning

The wording is database specific ("Generate new `_id` values" versus `id` on NoSQL), the steps
are built on `AzureWizardPromptStep`, and ordering, defaults and warnings are product decisions. A
second consumer may ask in a webview instead. See [design.md §4](./design.md#4-what-stays-in-the-extension).

## 0006 — Packages never call `vscode.l10n.t`; the consumer injects strings

**Status:** Accepted · **Date:** 2026-11-05 · **Raised by:** agent, from repository constraints

### Decision

Packages take user-facing text through strings objects (`TaskStrings` and similar) with English
defaults. The extension passes `vscode.l10n.t` values built in `src/`.

### Reasoning

`l10n/scripts/build.l10n.mjs` extracts strings from `./src` only, so a string inside a package
would silently never be translated. It also matches the scope gate of webview-fluentui-package
decision 0001: no product strings in packages.

## 0007 — Delete `RetryOrchestrator`; keep the shipped inline retry loop

**Status:** Accepted · **Date:** 2026-11-05 · **Raised by:** maintainer

### Question

Two retry implementations exist. Which one moves into the package?

### Decision

The inline loop in `StreamingDocumentWriter.writeBatchWithRetry`. Delete `RetryOrchestrator` and
correct the README and JSDoc that describe it as the retry engine.

### Reasoning

The writer constructs a `RetryOrchestrator` but nothing calls it, and it has no tests. The inline
loop has shipped since the November 2025 rewrite of the writer and is the battle-tested behavior.
The two differ in defaults (1 s × 1.5 versus 100 ms × 2), so keeping both invites confusion.

## 0008 — Keep every refactor behavior-neutral for the DocumentDB path

**Status:** Accepted · **Date:** 2026-11-05 · **Raised by:** agent, on the maintainer's
"battle tested" concern

### Decision

Every new hook and setting defaults to today's behavior. The DocumentDB adapter needs no change to
keep working, and the existing writer test suite must pass unchanged. Behavior changes, such as
reading `RetryAfterMs` from 16500 errors, ship as separate follow-ups.

### Reasoning

The current engine is proven in production. Mixing extraction with behavior changes would make any
regression impossible to attribute.

## 0009 — Make partial-write reporting pluggable through one outcome shape

**Status:** Accepted · **Date:** 2026-11-05 · **Raised by:** maintainer

### Question

Throttle recovery assumes ordered writes that throw with a written count. NoSQL bulk operations are
unordered and often return per-operation 429s instead of throwing. How should an adapter report a
partial write?

### Decision

Either by throwing (today's route) or by returning the outcome from `writeBatch`. Both routes
produce one internal `BatchAttemptOutcome` with `result`, `remaining` documents, `errorType` and
`retryAfterMs`, and the retry loop handles only that shape. When an adapter reports only a count,
`remaining` defaults to dropping the written prefix, as today. The exact shape is in
[design.md §5.1](./design.md#51-pluggable-partial-write-reporting-gaps-1-and-2) and stays open
until the contract review with the NoSQL team.

### Rejected alternatives

- **Indices instead of documents for `remaining`:** error-prone and can drift from the batch.
- **Requiring NoSQL adapters to throw synthetic errors:** forces a fake exception path and still
  cannot express scattered successes.

## 0010 — Layer writer settings: package < adapter < caller

**Status:** Accepted · **Date:** 2026-11-05 · **Raised by:** maintainer

### Decision

Batch modes, the start mode, the minimum batch size, the buffer memory limit, the retry backoff and
the document size estimator become `StreamingWriterSettings`. Package defaults equal today's
constants; an adapter supplies its defaults through the protected constructor; the caller can
override them. VS Code settings are out of scope.

### Reasoning

A NoSQL adapter that knows the target is provisioned in RUs can start in RU-limited mode instead of
discovering it through a throttle, and can estimate size from the payload it already has.

## 0011 — Treat a server-suggested wait as a floor, without a cap

**Status:** Accepted · **Date:** 2026-11-05 · **Raised by:** maintainer

### Decision

When the adapter provides a suggested wait, the writer waits `max(computedBackoff, retryAfterMs)`.
It never retries earlier than the server asks. There is no cap; Stop interrupts the wait.

### Reasoning

The maintainer asked to keep it simple and at least never retry early. A cap would add a setting
and a policy question without a known need, and cancellation already prevents an unbounded wait.

## 0012 — Keep task telemetry event and property names

**Status:** Proposed · **Date:** 2026-11-05 · **Raised by:** agent

### Decision

The extension's telemetry runner keeps `taskService.taskInitialization`,
`taskService.taskExecution` and the `task_*` properties when the base class moves into the package.

### Reasoning

Renamed events break dashboard continuity, and new or renamed properties stay hidden until they are
classified.

## 0013 — Ship 0.x until the contract review with the NoSQL team

**Status:** Proposed · **Date:** 2026-11-05 · **Raised by:** agent

### Decision

Publish both packages as 0.x until the NoSQL team has reviewed the writer contract, including the
outcome shape (0009), partition keys and `GenerateNewIds` semantics.

### Reasoning

The writer contract is the part most likely to change once a second database implements it.

## 0014 — Document packages with examples, reference code and a For agents section

**Status:** Accepted · **Date:** 2026-11-05 · **Raised by:** maintainer

### Decision

Each package README, shipped in the npm tarball, contains:

1. simple, complete examples for the common paths, kept in a type-checked examples file in the
   package;
2. links to this repository's code as reference implementations (the DocumentDB adapters, the
   paste `ExecuteStep`, the activation wiring, the telemetry runner, the strings objects, the
   conflict checks), as absolute GitHub URLs pinned to a release tag;
3. the API and the consumer's responsibilities;
4. a **For agents** section with the technical detail a coding agent in another repository needs:
   the adapter and wiring checklists and their invariants, pitfalls, how to test an adapter, and a
   map from each concept to its reference implementation.

If the For agents section outgrows the README, it moves to an `AGENTS.md` listed in `files`.

### Reasoning

The packages are frameworks: the value is in implementing an adapter and wiring the task
correctly, and a working implementation already exists here. Pointing at it is cheaper and more
accurate than writing a parallel tutorial. Adopting teams increasingly work with coding agents; a
dense, checklist-style section lets an agent find the contract and invariants without reading this
repository's history, while keeping the human-facing part of the README short. Shipping it in the
tarball means an agent can read it from `node_modules` without network access.

### Rejected alternatives

- **Relative links into this repository:** they break for npm readers.
- **Links to `main`:** they rot when files move; a tag keeps them stable.
- **Agent guidance only in this repository's `.github/skills/`:** invisible to other repositories.
- **Untested README snippets:** they drift from the API silently.

## 0015 — The DocumentDB reader receives a lazy client provider

**Status:** Accepted · **Date:** 2026-11-20 · **Raised by:** maintainer

### Decision

Plan item 1.5 lands as a client provider, not a client instance. `DocumentDbDocumentReader` takes
`getClient: () => Promise<ClustersClient>` and calls it each time it counts or reads; it no longer
calls `ClustersClient.getClient` itself. `ExecuteStep` passes
`() => ClustersClient.getClient(sourceConnectionId)`. The writer keeps receiving a resolved client.

### Reasoning

The maintainer asked for 1.5 to be addressed now rather than deferred ("I'd like 1.5 addressed
now"). Of the options in the plan's 1.5 note, the provider is the only one that removes the static
lookup from the reader without changing behaviour (0008): the source client is still resolved
inside the task, so a source disconnected after Copy still fails in `validateSource` with the
friendly message, the cleared clipboard and the `sourceClusterDisconnected` telemetry. The provider
is not memoized, so each call happens exactly where the old `getClient` call was.

### Rejected alternatives

- **Resolved client instance, as the plan worded it:** `ExecuteStep` would resolve the source
  client before the task exists, so a missing-credentials source would fail in the wizard with the
  raw error and skip the PR #490 handling.
- **Fix the swallowed-initialization bug first, then pass an instance:** a deliberate behaviour
  change; it still needs validation before client resolution. Kept as a separate follow-up.
- **Make the writer lazy too, for symmetry:** changes when target failures surface; no need.
- **Defer or drop:** the maintainer chose to address it now.

## 0016 — An initialization failure ends the task and is shown once

**Status:** Accepted · **Date:** 2026-11-23 · **Raised by:** agent

### Decision

Plan item 3.3. When `onInitialize` rejects without a stop request, the task ends as Failed with the
original error in `status.error`, and `doWork` never runs. `Task.start()` records the failure inside
the telemetry callback and rethrows it there, so this holds even when the telemetry runner swallows
the error, as the extension's `callWithTelemetryAndErrorHandling` runner does. `start()` resolves
once initialization is over and no longer rejects on an initialization failure, for any runner; the
failure is observable through the task state. It still throws when the task is not Pending. A stop
during initialization still ends as Stopped, whether `onInitialize` resolves or rejects.

The failure is shown once, by the Failed notification from `TaskProgressReportingService`
("{0} failed: {1}" with Show Output). The extension runner sets
`context.errorHandling.suppressDisplay` for `taskService.taskInitialization`, as it already did for
`taskService.taskExecution`; telemetry still records the failure because the callback still throws
inside the runner.

The operator chose the recommended option for both questions.

### Reasoning

Before this change, the runner swallowed the error, so the catch in `start()` never ran: the task
moved to Running and ran `doWork` on a half-initialized task, which usually failed again with a
second notification. `TaskTelemetryRunner` legitimately returns `Promise<T | undefined>`, so the
fix belongs in `Task`, not in relying on a runner that rethrows. One route for failures (the task
state) keeps execution and initialization failures consistent: both are shown by the same
notification with Show Output, and callers no longer need different handling per runner.

### Rejected alternatives

- **Keep the azext notification and skip the Failed one:** the progress service would need to know
  in which phase a task failed, and initialization failures would lose Show Output and differ from
  execution failures.
- **Keep `start()` rejecting and remove the callers' displays:** `start()` would behave differently
  per runner (the extension's runner cannot rethrow), and callers that fire and forget
  `start()` would still need a catch for initialization failures.

## 0017 — Keep at most N finished tasks, evicted at registration

**Status:** Accepted · **Date:** 2026-11-23 · **Raised by:** agent

### Decision

Plan item 3.1. The registry keeps at most `maxFinishedTasks` finished (Completed, Failed or
Stopped) tasks. The option is part of the exported `TaskServiceOptions`; its default is the
exported `DEFAULT_MAX_FINISHED_TASKS` (20), and the extension's singleton passes it explicitly. It
must be an integer >= 0; 0 evicts every finished task at the next registration.

Eviction runs only in `registerTask`, before the new task is added, and removes the
oldest-finished tasks first (by the order they reached a terminal state, not the order they were
registered). Unfinished tasks are never evicted. A task becomes evictable only after the
synchronous delivery of its terminal state change is over, so a listener that registers a new task
while that event is delivered cannot evict the finishing task from under the other listeners.
Eviction uses the normal deletion path: the entry and its subscriptions are removed at once, then
`task.delete()` runs and `onDidDeleteTask` fires; an `onDelete` failure does not break
registration.

The operator chose this option, with two additions: `deleteTask` stays public, because a future
task UI may remove tasks explicitly, and N is easy to find and configure in code.

### Reasoning

Before this change no production code called `deleteTask`, so every task, with its reader, writer
and statistics, stayed registered for the whole session. Evicting at registration keeps memory
bounded without timers, and leaves the most recent finished tasks available for post-mortem
inspection. Listeners such as the lifecycle log observer and the survey hook look the task up
while its terminal event is delivered, so removal must never happen during that delivery.

### Rejected alternatives

- **Time-based TTL:** needs timers inside the package, and their lifetime and disposal.
- **Remove a task right after its terminal event:** breaks listeners that look the task up and
  removes post-mortem inspection.
- **Never remove finished tasks:** the current leak.

## 0018 — Conflict checks stay with the consumer; registerTask does not refuse conflicts

**Status:** Accepted · **Date:** 2026-11-23 · **Raised by:** agent

### Decision

Plan item 3.2, no code change. `registerTask` does not refuse a task whose resources conflict with
a running task. The consumer checks for conflicts before a destructive action, as the extension
already does: `checkCanProceedAndInformUser` in `resourceUsageHelper.ts` (delete collection,
delete database, remove connection) and `findConflictingTasks` in
`commands/connections-view/verificationUtils.ts` (move and delete folder). The pattern is
documented in the Task Service README.

The operator chose the recommended option.

### Reasoning

`ResourceDefinition` has no read or write mode, and a copy reports both its source and its target.
A registration check would therefore refuse legitimate work, such as two copies from the same
source, or an index copy and a collection copy into the same database. Only the consumer knows
whether an action is destructive for the resources it touches.

### Rejected alternatives

- **An opt-in `rejectConflicts` flag on registration:** the same false positives, only optional.
- **Add read and write access modes now and enforce write-write conflicts:** a possible later item,
  deferred until after the Phase 4 contract review with the NoSQL team.

## 0019 — Extraction may start before the NoSQL contract review; only publishing waits

**Status:** Accepted · **Date:** 2026-11-23 · **Raised by:** operator

### Decision

Plan steps 5.1 (create the packages) and 5.2 (move the code) may proceed before Phase 4, the
contract review with the Azure Cosmos DB for NoSQL team. Step 5.4 (publishing) stays gated on
Phase 4. Until then the packages stay 0.x and unpublished (0013), consumed only from this
repository's workspace.

The operator decided this.

### Reasoning

While the packages are 0.x and unpublished (0013), a contract change after the review is a change
inside this repository, with no external consumer to break, so it stays cheap. Publishing is the
step that makes the contract hard to change, and it still waits for the review.

### Rejected alternatives

- **Keep Phase 5 entirely behind Phase 4:** stalls the stack until the review has happened.

## 0020 — Small follow-ups, then consumer-led integration

**Status:** Accepted · **Date:** 2026-11-30 · **Raised by:** operator

### Decision

Plan the seven small changes from the consumer-feedback assessment: stopped-initialization
handling, final-retry cancellation/listener cleanup, confirmed-write capacity accounting,
preserved partial-error causes, cumulative statistics snapshots, cancellation parameters on
writer hooks, and enforcement of advertised conflict strategies.

The implementation plan is
[iteration 02](./iterations/02-consumer-follow-ups-plan.md). Preparing it does not start
implementation or a consumer pilot.

Defer the larger outcome, lifecycle, interaction, buffering, and generic-adapter redesigns.
Instead, propose that the NoSQL team attempt its actual workflows with the extracted library and
bring concrete integration gaps back to guide the next iteration. Individual API details in the
plan remain planned contracts, not claims about the existing implementation.

The consumer-first approach does not waive safe handling of unknown writes, honest partial
results, or settlement of owned work before reporting completion. Those behaviors can initially
be supplied by the consuming adapter/host; a restricted experiment is not full A1-A7 acceptance.
The existing DocumentDB network-replay risk is not fixed or declared safe by this decision.

Keep the two-package structure, required tasks peer, caller-owned resource checks, and existing
retention/removal policy. Decision 0019's publication gate and unpublished-workspace policy
remain in force; any different trial distribution arrangement needs explicit agreement.

### Reasoning

The operator requested a plan for the low-effort suggestions and preferred that the consuming
team first build what it needs with the new library, then use that experience to choose what
belongs in the next iteration. The operator did not see a clear larger change to select now
and asked whether any was essential. After the distinction between necessary safety behavior
and a larger shared API was explained, the operator approved saving the plan and this sequencing
decision.

### Alternatives deferred

- **Implement the entire feedback contract before consumer integration:** the operator preferred
  concrete integration experience before selecting that larger investment.
- **Select a generic executor, completion API, or interaction framework now:** no larger design
  was selected. Revisit with actual consumer cases and a clear benefit to our extension.
- **Treat a consumer experiment as permission to publish:** not selected; the existing contract
  review and publishing gates remain separate.

## 0021 — Publish 0.x now, before the NoSQL contract review, as an unstable API

**Status:** Accepted · **Date:** 2026-12-11 · **Raised by:** operator

### Decision

Publish `@microsoft/vscode-ext-tasks` and `@microsoft/vscode-ext-tasks-data-transfer` to npm now,
at `0.1.0`, from `feature/task-engine-refactor`, without waiting for the NoSQL contract review.
This supersedes the publishing gate of 0019 and the "unpublished-workspace" condition that 0020
kept in force. Packages stay 0.x, consistent with 0013.

Both package READMEs state that versions below 1.0.0 are an unstable API under development and
that any release may break consumers. The ADO npm build and release pipelines pack and offer both
packages; `vscode-ext-tasks` is published first because the transfer package has it as a peer.

The operator decided this.

### Reasoning

The operator: "we're under development and our teams work closely together and can update code
on both ends, that gate is only to protect us from potential complaints from others who'd use
this publicly available package." The unstable-API notice covers that risk for outside users.

### Rejected alternatives

- **Keep publishing behind the contract review (0019):** protects only against outside users
  depending on a changing API, which the unstable-API notice already addresses.
