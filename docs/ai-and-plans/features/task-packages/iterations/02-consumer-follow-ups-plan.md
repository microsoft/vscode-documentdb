---
feature: task-packages
kind: plan
status: active
created: 2026-11-30
verified: 2026-12-02
code:
    - packages/vscode-ext-tasks/**
    - packages/vscode-ext-tasks-data-transfer/**
    - src/services/taskService/extension/**
---

# Iteration 02: Small consumer follow-ups

**Status: W1-W7 implemented and committed; intentional 2026-12-02 Case 2 checks were run for
PR [#1165](https://github.com/microsoft/vscode-documentdb/pull/1165), which remains a draft and
tracks the authorized Case 2 follow-ups.**

Implement the seven low-effort follow-ups identified in the November 30 assessment. Then ask the
NoSQL team to build its actual workflows against the library and bring concrete integration gaps
back for the next iteration. Do not design the larger framework in advance of that experience.
This sequencing is recorded in [decision 0020](../decisions.md#0020--small-follow-ups-then-consumer-led-integration).

## Baseline and boundaries

- Checked-out baseline: `86be0fbf77981c381fc61e20f0d799588dfb28a7`, on
  `feature/task-engine-refactor`. The dedicated implementation branch is
  `task-packages-iteration-02`; its exact branch base is that same
  `86be0fbf77981c381fc61e20f0d799588dfb28a7`, and the current feature target is
  `feature/task-engine-refactor`.
- Extraction and documentation merged into the feature branch through
  [#1125](https://github.com/microsoft/vscode-documentdb/pull/1125),
  [#1126](https://github.com/microsoft/vscode-documentdb/pull/1126), and
  [#1127](https://github.com/microsoft/vscode-documentdb/pull/1127). This is a follow-up, not
  unfinished folder extraction.
- The team's evaluation used pre-extraction snapshot `5c564e4`. The extracted writer differs
  from that snapshot only in its imports, so extraction did not resolve the reported retry and
  outcome gaps.
- Earlier in this session, 111 focused tests passed and public-export probes reproduced the
  initialization, deletion, network replay, missing item outcomes, and final-wait cancellation
  limitations. Those results describe the baseline, not validation of this unimplemented plan.
- Preserve package boundaries, normal Copy/Paste UX, existing telemetry names, caller-owned
  conflict checks, and finished-task retention. Correctness changes are explicit follow-ups to
  the behavior-neutral extraction, not changes hidden inside it.
- Preparing the original plan authorized no implementation, consumer pilot, PR, publication, or
  change to the publishing gate.
- **Implementation authorization addendum (2026-11-30):** the operator later explicitly
  authorized implementation of W1-W7. This status note supersedes only that planning-only
  restriction; it does not rewrite decision 0020's original rationale or the separate gates for
  consumer acceptance and publication.
- **Git/draft authorization addendum (2026-12-02):** the operator explicitly authorized commit,
  push, and a draft PR to `feature/task-engine-refactor` (not merge or publication). This
  removed the earlier authorization blocker and resulted in draft PR #1165. The historical
  planning-only restriction remains as history. A later explicit authorization on the same date
  covers committing and pushing the Case 2 fixes and this documentation follow-up to that existing
  draft PR, without authorizing a ready-for-review transition.

## Work items

All seven items are implemented and covered by the final exact targeted run in the committed
branch. XS means a localized fix with focused tests; S means a small API or accounting change
with compatibility checks. These are relative estimates, not delivery dates.

| Item | Work                                                           | Effort | Delivery group    |
| ---- | -------------------------------------------------------------- | ------ | ----------------- |
| W1   | Prevent work from starting after cancellation                  | XS     | A: correctness    |
| W2   | Fix cancellation at the retry limit and release wait listeners | XS     | A: correctness    |
| W3   | Use confirmed writes, not skips, as evidence of capacity       | S      | A: correctness    |
| W4   | Preserve structured partial errors through the copy task       | XS     | A: correctness    |
| W5   | Expose cumulative snapshots of existing write statistics       | S      | B: additive seams |
| W6   | Pass cancellation to writer and preparation hooks              | S      | B: additive seams |
| W7   | Enforce declared conflict-strategy capabilities                | XS     | B: additive seams |

Implement group A before group B. Keep their changes independently reviewable; do not amend the
original extraction commits. W2, W3, W5, W6, and W7 share the writer, so integrate them serially
rather than making competing edits. Record implementation progress and verification under each
item when it actually lands.

### W1. Prevent work from starting after cancellation

**Code:** [Task lifecycle](../../../../../packages/vscode-ext-tasks/src/taskService.ts).

- After initialization resolves with an aborted signal, finish as Stopped without entering
  `runWork`.
- Check cancellation immediately before calling `doWork` as well. This covers Stop from a Running
  listener or while an injected telemetry runner has delayed its callback.
- Preserve initialization-failure handling and the existing meaning of `start()`: it waits for
  initialization, not completion.
- Do not add a cleanup hook, change deletion ordering, or claim that terminal observation waits
  for deletion cleanup. Initialization-owned resources must still be cleaned up by their owner.

**Acceptance:** in `taskService.test.ts`, gate initialization, request Stop, resolve normally, and
assert zero work calls and one terminal transition to Stopped. Also stop at the Running
transition and verify no work enters. Retain the rejecting-initialization and swallowing-runner
cases.

**Benefit:** removes a framework trap for both extensions without introducing a new lifecycle API.

**Progress (2026-11-30):** implemented and tested in the working tree. Successful initialization
now checks the aborted signal before leaving initialization or dispatching `runWork`, and
cancellation from a `Running` transition cannot enter `doWork`. `start()` remains
initialization-only. The final review fix also covers rejection from an outer delayed telemetry
runner after Stop: the task finishes as Stopped, performs zero work calls, and emits one terminal
Stopped transition rather than Failed. No cleanup/lifecycle ownership contract was added.
**Committed:** `92f1a4e4bc23ab357d3374861a45d357f419b496`.

### W2. Fix cancellation at the retry limit

**Code:** [Writer retry loop and delay](../../../../../packages/vscode-ext-tasks-data-transfer/src/data-api/writers/StreamingDocumentWriter.ts).

- Check cancellation before reporting retry exhaustion, including after the last permitted wait.
  Follow the existing cancellation return path and preserve already-recorded progress.
- Dispose the wait's abort listener both when its timer finishes and when cancellation wins.
- Preserve retry budgets, backoff, server-hint behavior, and the accepted extreme timer-delay
  limitation. Do not add a new terminal-result shape in this item.

**Acceptance:** in `StreamingDocumentWriter.retryAfter.test.ts`, use fake timers to cancel during
the last permitted wait after an earlier confirmed partial result. Assert no next write, no
retry-exhaustion error, and preserved counts. Verify completed and cancelled waits release their
listeners/timers. Keep existing server-floor tests.

**Benefit:** truthful cancellation rather than an artificial failure, plus bounded listener
lifetime in long transfers. This does not make an SDK call abortable.

**Progress (2026-11-30):** implemented and tested in the working tree. Cancellation after the
final retry wait takes the graceful path and preserves recorded progress; completed and
cancelled waits remove their abort listeners.
**Committed:** `293069122a80eed1f2b3ec9b91298773dbec5139`.

### W3. Separate capacity from processed counts

**Code:** [Writer accounting](../../../../../packages/vscode-ext-tasks-data-transfer/src/data-api/writers/StreamingDocumentWriter.ts),
[strategy results](../../../../../packages/vscode-ext-tasks-data-transfer/src/data-api/types.ts).

- Calculate confirmed writes from `insertedCount`, or `replacedCount + createdCount`, according
  to the result shape. Do not use `processedCount` as proven write capacity.
- Track confirmed writes and conflicts across pre-filtering, partial attempts, and the final
  result when deciding whether a batch may grow.
- An entirely skipped batch must neither prove capacity nor trigger growth.
- Keep processed counts for statistics, progress, and draining pending documents. Preserve the
  existing retry-budget reset policy: removing/skipping work may still count as progress toward
  draining the batch, but never as evidence of write capacity.
- Do not change batch defaults, retry-subset semantics, or introduce charge-aware adaptation.

**Acceptance:** extend the existing writer/outcome/settings tests with all-skipped pre-filtering,
mixed skipped/written throttle outcomes, and a partial-success attempt followed by completion.
Assert submitted document IDs and subsequent batch sizes, unchanged processed/skipped totals,
and no double-counted writes. Prefer observable adapter calls over private retry counters.

**Benefit:** more truthful adaptive behavior for our Skip-based copies and unordered consumers.
This is a small accounting fix, not a one-line substitution of one counter for another.

**Progress (2026-11-30):** implemented and tested in the working tree. Capacity accounting
accumulates confirmed `insertedCount` or `replacedCount + createdCount` across pre-filter and
retry outcomes, while processed/skipped work continues to drain the batch and reset retry
progress without proving write capacity.
**Committed:** `53787baf91d6f95c7857e0fe3eb406cfdaefd768`.

### W4. Preserve structured partial errors

**Code:** [Copy task error handling](../../../../../packages/vscode-ext-tasks-data-transfer/src/tasks/copy-and-paste/CopyPasteCollectionTask.ts).

- When adding the existing localized partial-completion message, retain the original
  `StreamingWriterError` as the new error's `cause`.
- Keep the displayed message and existing telemetry behavior unchanged.
- Do not add a generic task result, change every exception type, or claim that all failures now
  carry a complete receipt.

**Acceptance:** in `CopyPasteCollectionTask.test.ts`, run a task with a fake writer that reports
partial completion and fails. Through the public task status, verify the existing message and
the original error/partial statistics in its cause.

**Benefit:** preserves information for diagnosis and consumers without a new reporting framework.

**Progress (2026-11-30):** implemented and tested in the working tree. The copy-task wrapper
keeps the localized message and existing telemetry while attaching the original
`StreamingWriterError` as `cause`, preserving its structured partial statistics.
**Committed:** `c7528d2e4264e67f05d288b5d3efa8d138fc3851`.

### W5. Expose existing cumulative statistics

**Code:** [StreamWriteOptions and writer](../../../../../packages/vscode-ext-tasks-data-transfer/src/data-api/writers/StreamingDocumentWriter.ts),
[WriteStats](../../../../../packages/vscode-ext-tasks-data-transfer/src/data-api/writers/WriteStats.ts).

Planned additive API:

```typescript
onStats?: (snapshot: Readonly<StreamWriteResult>) => void;
```

- Deliver fresh cumulative snapshots after accounting changes, and a final snapshot on normal
  or graceful-cancellation return, including the final flush count. An empty successful stream
  still produces its final zero-work snapshot.
- Keep `onProgress(processedCount, details?)`, its delta semantics, and the existing return shape.
- Preserve the current meaning of every counter, including omission of counters that are zero. No
  failed/unknown counts, fabricated totals, units, phases, attempt IDs, or decision events.
- This is a synchronous callback, like the existing progress callback. Do not create an async
  observer queue or silently swallow callback errors. Promise-returning observers are not
  awaited; consumers must keep handlers short and bound any downstream async delivery.
- Do not promise a final snapshot on every exceptional exit. Existing rejection behavior stays
  intact; this is not the proposed full failure-aware terminal summary.
- Update the transfer README and an existing type-checked example together. A UI migration is
  not required to expose the seam.

**Acceptance:** verify cumulative snapshots through public `streamDocuments` calls with scattered
partial successes and retry, Skip pre-filtering, empty input, and cancellation after progress.
Earlier snapshots must remain unchanged, and the final snapshot must match the returned result.
Verify that legacy progress callbacks still receive their existing deltas.

**Benefit:** consumers can use numbers rather than localized text; our copy task can adopt the
same totals later without forcing new UX now.

**Progress (2026-11-30):** implemented and tested in the working tree. `onStats` reports fresh
synchronous `Readonly<StreamWriteResult>` cumulative snapshots after accounting and final
normal/graceful cancellation returns, including flush/empty-stream totals. It preserves
`getFinalStats()` with undefined-valued optional zero counters (the keys are not removed), does
not promise an exceptional final snapshot, propagates observer throws, and does not await
returned promises; consumers bound and own asynchronous delivery.
**Committed:** `2c39de0def0604e52540ff1519486db6f953837c`. The synchronized package guides and
type-checked examples committed as `833a3956c34f27423cfb8c48c663621afd911d5a`.

### W6. Pass the signal to adapter hooks

**Code:** [Writer hooks](../../../../../packages/vscode-ext-tasks-data-transfer/src/data-api/writers/StreamingDocumentWriter.ts),
[copy initialization](../../../../../packages/vscode-ext-tasks-data-transfer/src/tasks/copy-and-paste/CopyPasteCollectionTask.ts).

- Append an optional `signal?: AbortSignal` after the existing telemetry argument in `writeBatch`
  and `preFilterForSkipStrategy`. Do not replace or reorder existing parameters.
- Add an optional signal to `ensureTargetExists` and pass the task's signal from copy
  initialization. Direct streaming must continue not to call provisioning.
- Pass the streaming signal to preparation and every attempt. Check cancellation before
  preparation and again before dispatch after an awaited preparation step.
- Existing subclasses that accept fewer parameters must still compile. Reader cancellation
  already has a seam; retain it.
- Do not change `ClustersClient`, force-close a shared client, race an active write against an
  abort promise, or claim end-to-end SDK cancellation. Adapters remain responsible for honoring
  the signal and settling their owned operations.

**Acceptance:** fake adapters receive the exact caller signal during preparation and an active
attempt; cancellation during preparation prevents dispatch. Copy provisioning receives the task
signal. Existing signal-ignorant adapters and documented examples continue to build and behave
as before.

**Benefit:** a standard cancellation seam for consumers. Immediate active-write benefit to our
extension is limited until its SDK path can use it safely.

**Progress (2026-11-30):** implemented and tested in the working tree. The optional signal is
appended after telemetry on `writeBatch` and `preFilterForSkipStrategy`, supplied as the optional
argument to `ensureTargetExists`, passed from copy initialization, and guarded before/after
awaited preparation and before every attempt. Fewer-argument overrides remain valid. This does
not promise active SDK abort, force-close a shared client, or transfer adapter-owned cleanup.
**Committed:** `1ae8fb991f8cd106fcfabaaee8ca051ac8b642f1`.

### W7. Enforce advertised strategy capabilities

**Code:** [Writer entrypoint](../../../../../packages/vscode-ext-tasks-data-transfer/src/data-api/writers/StreamingDocumentWriter.ts),
[host strings](../../../../../packages/vscode-ext-tasks-data-transfer/src/data-api/dataTransferHost.ts),
[extension strings](../../../../../src/services/taskService/extension/extensionDataTransferOptions.ts).

- Reject a requested strategy absent from `supportedConflictStrategies` before consuming input
  or invoking preparation/write hooks.
- Use an injected error string with an English default and extension-owned localization.
- Retain the existing default list for compatibility; an adapter must still declare its real
  capabilities accurately. Do not change the DocumentDB picker or its configured policies.

**Acceptance:** a limited-capability fake rejects an unsupported strategy with the injected
message and zero source/preparation/write calls; its supported strategy works. Keep existing
DocumentDB strategy behavior.

**Benefit:** catches configuration mistakes before side effects. Our picker already prevents
most such mistakes, so this is primarily consumer hardening.

**Progress (2026-11-30):** implemented and tested in the working tree. The writer now requires
an advertised capability before it consumes source input or invokes preparation/write hooks.
`DataTransferStrings.unsupportedConflictStrategy: (strategy: string) => string` is required, has an
English default, and is localized by the extension host. The default capability list remains all
four strategies for compatibility; limited adapters must declare their actual support.
**Committed:** `6c700b08e906d2327879e457c2d7a0b90929219b`.

## Verification and documentation

While implementing, follow Case 1: build, then run only tests covering that change. Build before
root tests so imports through package `dist` exercise current code.

```bash
npm run build
```

The combined targeted set for the completed seven-item batch is:

```bash
npx vitest run \
  packages/vscode-ext-tasks/src/taskService.test.ts \
  packages/vscode-ext-tasks-data-transfer/src/data-api/writers/StreamingDocumentWriter.test.ts \
  packages/vscode-ext-tasks-data-transfer/src/data-api/writers/StreamingDocumentWriter.outcome.test.ts \
  packages/vscode-ext-tasks-data-transfer/src/data-api/writers/StreamingDocumentWriter.retryAfter.test.ts \
  packages/vscode-ext-tasks-data-transfer/src/data-api/writers/StreamingDocumentWriter.settings.test.ts \
  packages/vscode-ext-tasks-data-transfer/src/data-api/dataTransferHost.test.ts \
  packages/vscode-ext-tasks-data-transfer/src/tasks/copy-and-paste/CopyPasteCollectionTask.test.ts \
  src/services/taskService/packageDocumentation.test.ts \
  src/services/taskService/packageBoundary.test.ts
```

Use the relevant subset while working, not this entire list after every edit. Add focused cases
to existing test files rather than creating a parallel acceptance framework. Respect the TDD
contract rule if a `TDD:` test fails.

Update the two package guides and existing type-checked examples for the changed contracts;
keep README snippets synchronized. At an actual ready-for-review handoff, run the full Case 2 list, including
`npm run typecheck:tests` separately from runtime tests. W7 introduces an extension localization
string, so generation belongs to that handoff, not Case 1. The 2026-12-02 checks below were
initially requested and run as Case 2 checks only; that checks-only request did not itself
authorize commit or push. The operator subsequently authorized those actions for the identified
Case 2 fixes and this documentation follow-up, while still not authorizing ready-for-review,
merge, AI review, or publication.

Initial Group A work passed `npm run build`. A later runner invocation accidentally appended `.`
and therefore ran a broad suite: 440 files, 9,833 passed, and 1 skipped. That is recorded as an
execution deviation, not as a substitute for exact W1-W7 validation. The integrated nine-file
targeted run initially passed 210 tests, then code review found the W1 outer-delayed telemetry
runner rejection case. After that fix, the final fresh 2026-12-02 CLI runner evidence was:

- `npm run build`: exit 0.
- The exact nine-file `npx vitest run` command above after all W1-W7 changes and the review fix:
  exit 0, 9 files, 211 tests passed, 0 failures.

There were no package production-source changes after the 2026-11-30 implementation. The
committed package code matches the validated final working tree, including the final W1
regression fix; this was not re-established by a broad rerun. The later test-only lint
correction is separate from that production implementation. The initial accidental Group A
broad-suite deviation remains historical provenance and is not part of the Dec 2 exact
acceptance result.

The package build/type-check coverage was inspected without running another command: the root
`prebuild` invokes each workspace build; both changed package builds compile their `type-tests`
projects. Their `type-tests/tsconfig.json` files include `./*.ts`, so the changed README-backed
example files were actually typechecked by `npm run build`. The targeted documentation test also
passed and verifies that every TypeScript fence maps to exactly one type-test file and that its
contents exactly match the compiled file. README prose outside those fenced examples was not
typechecked as TypeScript.

**Case 2 evidence (2026-12-02, checks only):** the operator requested all eight Case 2 commands
without requesting a ready-for-review handoff. The exact results were:

| Command                   | Result                                                                                                                    |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `npm run l10n`            | Exit 0                                                                                                                    |
| `npm run prettier-fix`    | Exit 0                                                                                                                    |
| `npm run l10n:check`      | Exit 0                                                                                                                    |
| `npm run lint`            | Initially exit 1: `@typescript-eslint/no-misused-promises` on the new promise-returning `onStats` callback at line 559    |
| `npm run build`           | Exit 0                                                                                                                    |
| `npm run typecheck:tests` | Exit 0; exact strict package-test script passed separately from runtime Vitest                                            |
| `npx vitest run`          | Exit 0: 440 files, 9,853 passed, 1 skipped in 137.39 s; intentional full run, not the earlier accidental broad invocation |
| `npm run package`         | Exit 0: `vscode-documentdb-1.1.1-alpha.0.vsix`, 210 files, 8.99 MB                                                        |

The initial lint failure was a test-only async-callback type issue. A bounded test-only
typed-spy/options correction was made, after which `npm run lint` and `npm run typecheck:tests`
each exited 0, and
`npx vitest run packages/vscode-ext-tasks-data-transfer/src/data-api/writers/StreamingDocumentWriter.test.ts`
exited 0 with 1 file and 78 tests. No `TDD:` test failed. The successful full runtime and package
runs above are the fresh full-run evidence from before that test-only correction; neither was
rerun after it, so they are not claimed as post-correction full runs. No build source or production
behavior changed in the bounded correction. The formatter has not been claimed to have rerun after
the subsequent documentation edits.

Draft PR [#1165](https://github.com/microsoft/vscode-documentdb/pull/1165) remains open as a draft
and is not merged. Case 2 follow-ups are tracked with that draft PR: generated localization is
committed as `69ca9e4966590a0de1b14aabdba35f1749b80f07`, and the bounded W5 test-only lint fix and
formatting are committed as `ba72776e4d3d7d18595e309cb25d40b64ed0867a`. The operator's later
2026-12-02 authorization covers committing and pushing these fixes and this documentation
follow-up to the same draft PR. The documentation follow-up will be committed and pushed by the
runner; no documentation commit hash or completed push is claimed here. A formal Iteration 02 AI
pre-review is not present under `iterations/`; only the iteration 01 review exists, and the
required operator inline author-decision review is also missing. Those omissions are the remaining
ready-for-review blockers even though the requested checks have evidence. The commit/push
authorization does not authorize marking the draft ready or changing its review state.

## Deferred work and the essential safety boundary

No larger abstraction is essential before a controlled consumer experiment. These seven changes
do not establish full compliance with the team's A1-A7 acceptance scenarios.

| Deferred area                                  | Interim consumer approach                                                                                                 | Evidence that would justify library work                                                             |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Minimal function-only transfer API             | A small subclass around an already-open target; use a plain async source                                                  | Repeated adapter boilerplate or an actual workflow blocked by the current contract                   |
| Rich outcomes and unknown-write reconciliation | Adapter normalizes SDK evidence, retries only known-safe subsets, stops on ambiguity, and keeps an honest bounded receipt | A concrete failing case or duplicated accounting that should be common to both extensions            |
| Cleanup-safe completion and active deletion    | Keep owned acquisition/work/awaited cleanup together; clean interrupted initialization; do not delete active tasks        | A real need for active deletion or cleanup ownership that the host cannot safely express             |
| Batch/attempt events and interactive policies  | Own SDK request observations and a bounded UI channel; start with unattended policies                                     | A UI or diagnostic need that coarse snapshots cannot serve; do not parse logs to infer engine events |
| Strict buffering and keep-alive limits         | Bound parser/SDK work, record size and batch sizes; omit keep-alive for file sources                                      | Measured retention or cursor constraints, particularly in our existing keep-alive copy path          |
| Worker support                                 | Consumer-owned Node.js 24 fixture, local clients/sources/signals, explicit final receipt                                  | An actual Worker integration failure; no production IPC layer or worker pool by default              |

Before using real target data, the consumer must establish these behaviors:

1. **No blind replay of ambiguous writes.** Return only operations affirmatively safe to retry.
   If a dispatched operation's outcome is unknown, stop and report it as unknown unless the
   adapter can reconcile it or establish a real idempotency guarantee. Stable IDs or user approval
   alone are not that guarantee. An ambiguous adapter error must not enter the current engine's
   automatic network-retry path.
2. **No invented success counts.** Keep confirmed writes, skips, failures and unknowns distinct
   in the consumer's receipt where the current library cannot express them. The new snapshot
   callback does not change this limitation.
3. **No false completion.** Wait for owned work and cleanup; retain resource holds while work
   is active. A cancellation race or a Worker exit is not proof that a write did not commit.

If these cannot be established, limit the experiment to fakes/disposable data or lifecycle-only
work rather than claiming production readiness. These are safety conditions, not approval of a
specific larger package API.

Our DocumentDB adapter's ambiguous network replay remains a separate known risk, especially for
GenerateNewIds: it removes IDs per attempt and the client requests server-generated IDs. This
plan does not resolve or declare that behavior safe. If one larger investment is selected next,
evidence-aware retries plus truthful outcomes have the clearest benefit to both extensions.
Do not silently expand this iteration into that redesign.

## Consumer handoff and next iteration

After the small follow-ups:

- Recommend a consumer-led, controlled NoSQL experiment using import, mutation, and file-backed
  export workflows against the public entrypoints, with an honest adapter receipt that separates
  confirmed, skipped, failed, and unknown outcomes; no blind replay of unknown writes; and
  awaited ownership/cleanup conditions. This is a recommendation, not an authorized pilot.
- Arrange access under the existing unpublished-workspace policy. If a separate local artifact
  distribution arrangement is needed, agree it explicitly; public npm publication is not a
  prerequisite for collecting feedback.
- Ask for concrete reproductions through public APIs, the SDK retry/cancellation constraints,
  duplicated orchestration/accounting, and measured workload limits.
- Select the next shared improvements from that evidence and their benefit to our extension,
  rather than treating every wish in the original evaluation as an implementation commitment.
- Publication still requires the NoSQL contract review and an agreed publishing approach
  (decision 0019). A successful restricted experiment is not automatically full contract
  acceptance, main integration, or publishing readiness.

## Outcome

Plan and sequencing decision recorded on 2026-11-30. No source changes, new runtime validation,
consumer trial, or publication were performed as part of preparing this plan.

**Implementation status update (2026-11-30):** W1-W7 and the post-review W1 regression fix are
implemented and tested under the operator's later explicit authorization, with the implementation
now recorded in the commit refs inline above.
Package guides and their type-checked examples are synchronized. The final exact Case 1 evidence
was freshly validated on 2026-12-02 as the build and 211-test nine-file targeted run above; the
earlier 210-test integrated run and the accidental broad run are preserved as provenance, not
substitutes for that result. The same date's intentional full Case 2 run and its bounded
post-lint-fix reruns are recorded in the Case 2 evidence above.

Historically, no commit, push, or draft pull request was created while clarification for that
authorization was unavailable twice. On 2026-12-02 the operator explicitly authorized git
actions and a draft PR for the dedicated `task-packages-iteration-02` branch and exact
base/current target `feature/task-engine-refactor` at
`86be0fbf77981c381fc61e20f0d799588dfb28a7`. PR #1165 now exists, remains draft, and is not merged.
The later request for checks authorized no additional commit, push, ready-for-review transition,
merge, AI review, or publication at the time it was made. After those checks, the operator
explicitly authorized committing and pushing the identified localization and bounded test fixes
plus this documentation follow-up to the same draft PR, still without ready-for-review, merge, AI
review, or publication authorization. Generated localization is committed as
`69ca9e4966590a0de1b14aabdba35f1749b80f07`; the bounded W5 test-only lint fix and formatting are
committed as `ba72776e4d3d7d18595e309cb25d40b64ed0867a`. The documentation follow-up will be
committed and pushed by the runner, and no documentation commit hash or completed push is claimed.
This is an addendum to the implementation history, not a rewrite of decision 0020 or the planning
record. These changes are not production, full A1-A7, consumer-acceptance, main-branch, or
publication readiness. No consumer pilot, rich receipt framework, unknown-write reconciliation, or
ownership/deletion redesign is authorized or claimed.
