---
feature: connection-lifecycle
kind: review
status: historical
prs: [1146]
created: 2026-11-27
verified: 2026-11-27
---

# PR #1146: Copilot comment validation

## Scope and review policy

On 2026-11-27, the lead validated [Copilot's 12 comments](https://github.com/microsoft/vscode-documentdb/pull/1146#pullrequestreview-6090776593)
on [PR #1146](https://github.com/microsoft/vscode-documentdb/pull/1146) at `dec9ac64cbdb18f295fb0f05a7ebe12955703c47`
against `feature/connection-lifecycle`. All threads were current and unresolved. The PR had become
non-draft independently of this review. This ledger records the decisions and checks at the time,
not the current behavior or release status. The [unabridged ledger at `01590e0`](https://github.com/microsoft/vscode-documentdb/blob/01590e0617e3dcf70cb237acab3fd880ca908162/docs/ai-and-plans/features/connection-lifecycle/iterations/02-pr1146-copilot-review.md)
has the complete options, commands and host usage tables.

The operator prioritized ordinary workflows without machinery for implausible races, but not at
the cost of data loss, wrong-target execution or automatic replay. All 12 findings were confirmed;
the severity pairs below are **Copilot → assessment**, not a vote on whether to fix. No database
loss was observed.

## Operator-selected disposition

The operator selected the recommendation for every item except C10: **"c10, ignore/wont fix."**
Nine fixes were accepted; C05, C10 and C12 were no-code decisions. The technical reasons below
are the review's unless attributed to the operator; no additional operator rationale was supplied.

### Lead run intake (2026-11-27, 17:17 UTC)

The operator withdrew **"we skip work items 1 and 2 for now."** as a different-project instruction:
**"here we don't skip 1 and 2"**, then **"we work on all decided/accepted work items."** The initial
endpoint was a committed plan, separate local fixes and Case 1 checks, with replies **"always in
the thread, no one multi-comment."** Push, Case 2, PR-state changes and thread resolution were not
part of that authorization; the later pre-push snapshot records the expanded endpoint.

### Advisor implementation mapping

The operator confirmed `claude-opus-5.5` for advice, `gpt-6.1-sol` for C01/C02/C06/C09,
`mai-code-2` for C03/C04/C07/C08/C11 and `mai-code-2-flash` for checks. Actual assignments
matched, without substitutions. C01 preceded C03; the PTY work ran sequentially, with one coder
for C08 then C07 (separate commits), and C07's restore primitive available for C09.

## C01. Diagnostic worker startup rejects authentication holds

[Discussion](https://github.com/microsoft/vscode-documentdb/pull/1146#discussion_r4721515405) · High → High.
The [Shell filter](https://github.com/microsoft/vscode-documentdb/blob/dec9ac64cbdb18f295fb0f05a7ebe12955703c47/src/documentdb/shell/ShellSessionManager.ts#L462)
allowed three authentication holds, but the [worker startup assertion](https://github.com/microsoft/vscode-documentdb/blob/dec9ac64cbdb18f295fb0f05a7ebe12955703c47/src/documentdb/playground/WorkerSessionManager.ts#L351)
rejected all three before spawn. Shell tests mocked that boundary; a real Shell-to-worker probe
showed recovery failed safely even for `credentialsRejected`.

**Selected and implemented:** pass an explicit, host-only diagnostic capability through startup
and share the narrow three-hold predicate. Inferring permission from `NoAuth` would exempt saved
anonymous sessions too. Ordinary Shell/Playground, other holds, abort and epoch checks stayed
strict; no credentials, relay, wire flag or hold clearing. [Fix `476e65176`](https://github.com/microsoft/vscode-documentdb/commit/476e6517689381399f1809dd676782c4e3def625)
added 21 cases; 224 tests passed across four files. [Reply](https://github.com/microsoft/vscode-documentdb/pull/1146#discussion_r4722230665).

## C02. VM diagnostic Shell can use the wrong port

[Discussion](https://github.com/microsoft/vscode-documentdb/pull/1146#discussion_r4721515477) · High → Medium.
[Discovery](https://github.com/microsoft/vscode-documentdb/blob/dec9ac64cbdb18f295fb0f05a7ebe12955703c47/src/plugins/service-azure-vm/discovery-tree/AzureSubscriptionItem.ts#L105)
seeded port 27017; the [credentials path](https://github.com/microsoft/vscode-documentdb/blob/dec9ac64cbdb18f295fb0f05a7ebe12955703c47/src/plugins/service-azure-vm/discovery-tree/vm/AzureVMResourceItem.ts#L123)
used the user's port without updating the model. The inherited reader could thus target another
server after a custom-port failure. A visible banner was not a guard; no destructive command was observed.

**Selected and implemented:** remember the credential-free endpoint actually attempted on that VM
node. The reader reflects later attempts, survives credential-cache eviction and fails closed on
unknown/recreated nodes. No diagnostic port prompt, credential fetch, ARM lookup or default fallback.
The lead rejected a silent sanitizer catch even after initial advisor approval. The accepted
revision used outer failure handling; its new test required a cleared endpoint, no client startup
and bounded feedback. [Fix `e3bd77b21`](https://github.com/microsoft/vscode-documentdb/commit/e3bd77b21759f7ca65e8fd9e5c770718e0f9a9d1):
eight cases added, 69 tests passed across three files. [Reply](https://github.com/microsoft/vscode-documentdb/pull/1146#discussion_r4722266137).

## C03. Stale diagnostic Shell click has generic feedback

[Discussion](https://github.com/microsoft/vscode-documentdb/pull/1146#discussion_r4721515571) · Medium → Low.
The [command](https://github.com/microsoft/vscode-documentdb/blob/dec9ac64cbdb18f295fb0f05a7ebe12955703c47/src/commands/openInteractiveShell/openInteractiveShell.ts#L105)
blocked startup but gave a generic modal. The stale-node claim was qualified: removal/update
could already refresh the provider. **Selected and implemented:** refresh supported views and use
removed/changed wording only when the current typed latch proves the cause. Epoch mismatch alone
is not proof of an edit. Unknown causes and unsupported views kept generic feedback; cancellation
stayed quiet and the original error survived. [Fix `c952e9624`](https://github.com/microsoft/vscode-documentdb/commit/c952e9624c8394205056b297751df4300ffb7a6e):
five cases added, 34 passed. [Reply](https://github.com/microsoft/vscode-documentdb/pull/1146#discussion_r4722266186).

## C04. Old Playground sign-in can warn a new connection

[Discussion](https://github.com/microsoft/vscode-documentdb/pull/1146#discussion_r4721515627) · Medium → Low.
After a document switched from A to B and A was removed, [both stale-feedback branches](https://github.com/microsoft/vscode-documentdb/blob/dec9ac64cbdb18f295fb0f05a7ebe12955703c47/src/commands/playground/executePlaygroundCode.ts#L414)
could warn about A against B (before the click or during sign-in). **Selected and implemented:**
check the document's current connection in both branches, not full evaluator ownership:
removal can dispose the evaluator while feedback for the same connection is still legitimate.
No evaluator reset or replay. [Fix `1fdcfd43d`](https://github.com/microsoft/vscode-documentdb/commit/1fdcfd43d8c1421fd3749846c7555e151877b37d):
four race cases added, 38 passed. [Reply](https://github.com/microsoft/vscode-documentdb/pull/1146#discussion_r4722213773).

## C05. Completed edit can silently supersede tree sign-in

[Discussion](https://github.com/microsoft/vscode-documentdb/pull/1146#discussion_r4721515692) · Medium → Low.
A [completed save](https://github.com/microsoft/vscode-documentdb/blob/dec9ac64cbdb18f295fb0f05a7ebe12955703c47/src/commands/saveConnectionEdit.ts#L120)
can clear the latch. [Sign-in](https://github.com/microsoft/vscode-documentdb/blob/dec9ac64cbdb18f295fb0f05a7ebe12955703c47/src/commands/signInAgain/signInAgain.ts#L146)
still rejected the old credentials/epoch. The probe modeled completion (no real write): tree
refresh, no modal, no client startup. **Selected: won't fix / defer.** Keep quiet supersession
and refresh. Epoch or object inequality cannot distinguish an edit from Retry, reconnect or a
concurrent sign-in; richer attribution would need history or sensitive settings comparisons for
a missing explanation. No guard was relaxed. [No-code reply](https://github.com/microsoft/vscode-documentdb/pull/1146#discussion_r4722321228).

## C06. Genuine sign-in dismissal can show a stale modal

[Discussion](https://github.com/microsoft/vscode-documentdb/pull/1146#discussion_r4721515749) · Medium → Low.
The [catch order](https://github.com/microsoft/vscode-documentdb/blob/dec9ac64cbdb18f295fb0f05a7ebe12955703c47/src/commands/signInAgain/signInAgain.ts#L211)
showed a stale modal when acquisition returned `User did not consent to login.` after removal.
Internal stale acquisition also used cancellation, so reversing the checks would suppress real
stale-action feedback. **Selected and implemented:** identify genuine dismissal at the acquisition
boundary and keep it quiet. Accepted-but-superseded sign-in still explains; worker-origin recovery,
error identity and provider/identity/epoch fences were preserved. [Fix `2688f86ca`](https://github.com/microsoft/vscode-documentdb/commit/2688f86cac9f813df05b63218b50ca2e9d6574bf):
13 cases added, 41 passed. [Reply](https://github.com/microsoft/vscode-documentdb/pull/1146#discussion_r4722213722).

## C07. Disconnect restores text but not the cursor

[Discussion](https://github.com/microsoft/vscode-documentdb/pull/1146#discussion_r4721515827) · Medium → Low.
After [Disconnect](https://github.com/microsoft/vscode-documentdb/blob/dec9ac64cbdb18f295fb0f05a7ebe12955703c47/src/documentdb/shell/DocumentDBShellPty.ts#L282),
inserting `X` at the former position 2 submitted `abcdefX`, not `abXcdef`. The cursor move was
visible; nothing ran automatically. **Selected and implemented:** capture idle single-line text
and its logical cursor together; `restoreLine` uses the wrap-aware renderer, not synthetic arrows.
Share it with C09; do not restore incomplete multiline or queued executing input, reconnect or replay.
[Fix `ce2cf8d8b`](https://github.com/microsoft/vscode-documentdb/commit/ce2cf8d8b11a64260fffafa307e1c897bc46462c):
five cases added, 228 passed. The wrapped Home output changed intentionally; the End assertion did not.
[Reply](https://github.com/microsoft/vscode-documentdb/pull/1146#discussion_r4722303779).

## C08. Anonymous startup failure also notifies the host

[Discussion](https://github.com/microsoft/vscode-documentdb/pull/1146#discussion_r4721515913) · Medium → Low.
The [startup catch](https://github.com/microsoft/vscode-documentdb/blob/dec9ac64cbdb18f295fb0f05a7ebe12955703c47/src/documentdb/shell/DocumentDBShellPty.ts#L673)
produced both terminal output and a host notification. The advisor considered retaining normal
background visibility a reasonable won't-fix. The lead disagreed: the [feature intent](../README.md#intent)
and [error-translation guidance](../../../../../.github/skills/error-translation/SKILL.md) placed later
diagnostic failures in the terminal. **Selected and implemented:** guard only the anonymous host
notification; keep terminal feedback, safe logging, retry prompt and normal Shell notifications.
[Fix `bd70e3298`](https://github.com/microsoft/vscode-documentdb/commit/bd70e3298ee841fa50ff0bf10981b950dcfec995):
assertions added to two existing tests, 134 passed. Advisor-approved design; lead reviewed the
one-line guard. [Reply](https://github.com/microsoft/vscode-documentdb/pull/1146#discussion_r4722276450).

## C09. Late Shell sign-in output corrupts the visible prompt

[Discussion](https://github.com/microsoft/vscode-documentdb/pull/1146#discussion_r4721515975) · Medium → Medium.
[Delayed success/failure](https://github.com/microsoft/vscode-documentdb/blob/dec9ac64cbdb18f295fb0f05a7ebe12955703c47/src/documentdb/shell/DocumentDBShellPty.ts#L1007)
wrote over a live prompt without redrawing input; [writeLine](https://github.com/microsoft/vscode-documentdb/blob/dec9ac64cbdb18f295fb0f05a7ebe12955703c47/src/documentdb/shell/DocumentDBShellPty.ts#L1200)
did not own input state. The advisor rated this upper-Low because the logical buffer survived.
The lead retained Medium: the next submitted command need not match what the user sees.

**Selected and implemented:** separate asynchronous output from idle input, then restore text
and cursor using C07. The advisor's `showPrompt()`-then-restore proposal would reset multiline
state. Instead, move to End using the old render origin and reset only the physical origin with
`setPromptWidth` at the new prompt. During evaluation or disabled input, queue feedback until a
safe prompt; discard it on Disconnect/close. No history reset or automatic evaluation.
[Fix `b32d0a0dc`](https://github.com/microsoft/vscode-documentdb/commit/b32d0a0dc0e71840d93b55a81c6813520329ecf6):
21 cases added, 249 passed. Six exact-output assertions added the intended redraw without losing
message/no-replay checks. **Accepted residual:** after dismissal of a paste-choice dialog that
doesn't emit a prompt, queued feedback waits for the next prompt. [Reply](https://github.com/microsoft/vscode-documentdb/pull/1146#discussion_r4722358367).

## C10. Anonymous command result is discarded on host-client churn

[Discussion](https://github.com/microsoft/vscode-documentdb/pull/1146#discussion_r4721516027) · Medium → Medium for outcome messaging; Low for the rare overlap.
[Anonymous evaluation](https://github.com/microsoft/vscode-documentdb/blob/dec9ac64cbdb18f295fb0f05a7ebe12955703c47/src/documentdb/shell/ShellSessionManager.ts#L399)
discarded a reply after an epoch change, even [host-client deletion](https://github.com/microsoft/vscode-documentdb/blob/dec9ac64cbdb18f295fb0f05a7ebe12955703c47/src/documentdb/ClustersClient.ts#L1252)
at the same endpoint. A command may already have completed; rejecting its reply is not rollback.
Endpoint equality cannot exclude an intervening Disconnect/update.

**Operator override: "c10, ignore/wont fix."** The review recommended retaining the epoch/latch
fences but changing **evaluation-only** feedback to “This command may have completed, but its result
is no longer current. Check the database before running it again.” The operator did **not** select
that warning or any guard/classification change, and supplied no further rationale. No replay or
second epoch mechanism. [No-code reply](https://github.com/microsoft/vscode-documentdb/pull/1146#discussion_r4722321276).

## C11. Index failures can show two tree modals

[Discussion](https://github.com/microsoft/vscode-documentdb/pull/1146#discussion_r4721516084) · Medium → Medium.
[Hide](https://github.com/microsoft/vscode-documentdb/blob/dec9ac64cbdb18f295fb0f05a7ebe12955703c47/src/commands/index.hideIndex/hideIndex.ts#L74),
drop and unhide presented an error and rethrew; their [tree wrapper](https://github.com/microsoft/vscode-documentdb/blob/dec9ac64cbdb18f295fb0f05a7ebe12955703c47/src/documentdb/ClustersExtension.ts#L1087)
presented it again. The advisor identified the counterexample: [bound-command errors](https://github.com/microsoft/vscode-documentdb/blob/dec9ac64cbdb18f295fb0f05a7ebe12955703c47/src/commands/rethrowBoundCommandUnavailable.ts#L9)
can set `suppressDisplay` without presenting anything. **Selected and implemented:** mark the
particular invocation and error only when the callback presents it. No generic suppression or
extra explanation notification. Early validation, primitives and different cleanup errors remain
visible; original identity, telemetry and webview behavior survive. [Fix `61f09ffcd`](https://github.com/microsoft/vscode-documentdb/commit/61f09ffcd6eef8b0e4e035145ab9e8c943df8cf1):
12 cases added, 26 passed including callback/wrapper integration. [Reply](https://github.com/microsoft/vscode-documentdb/pull/1146#discussion_r4722240271).

## C12. Host-side stale Retry cancellation becomes an alert

[Discussion](https://github.com/microsoft/vscode-documentdb/pull/1146#discussion_r4721516133) · Medium → Low.
The [host guard](https://github.com/microsoft/vscode-documentdb/blob/dec9ac64cbdb18f295fb0f05a7ebe12955703c47/src/webviews/documentdb/boundViewOperations.ts#L55)
could cancel a stale Retry without a new unavailable event. The [hook](https://github.com/microsoft/vscode-documentdb/blob/dec9ac64cbdb18f295fb0f05a7ebe12955703c47/src/webviews/documentdb/useBoundViewRecovery.ts#L150)
then showed a generic failure; the [transport](https://github.com/microsoft/vscode-documentdb/blob/dec9ac64cbdb18f295fb0f05a7ebe12955703c47/src/webviews/_integration/trpc.ts#L149)
had no reliable client-side cancellation discriminator. This was a hook probe, not end-to-end RPC.
**Selected: won't fix / defer.** Keep bounded “Try Retry again” feedback and Retry itself. The view
stays blocked and contents survive; nothing replays. A typed result across three routers was not
selected; string matching or suppressing all internal errors could hide real failures.
[No-code reply](https://github.com/microsoft/vscode-documentdb/pull/1146#discussion_r4722321308).

## Verification and outcome

**Validation, before fixes:** explicit REST and GraphQL reads agreed on head and threads; the
active-PR tool had returned an unrelated cached PR. There was no additional substantive human
feedback. Source tracing covered all 12 items; the advisor's counterexample/provider sweep was
narrow, not a feature-wide audit. Nine files passed 428 tests (eight temporary probes); a second
run of three overlapping files passed 72 (four more probes). These were **12 distinct probes, not
500 distinct tests**. They asserted observed behavior, including defects, and were removed. No
`TDD:` contract failed. No production edit, commit, push or reply occurred in validation.

## Lead outcome (2026-11-27, 17:53 UTC snapshot)

### Unverified live checks first

- **C02:** real Azure VM, failed custom-port attempt, diagnostic Shell banner/target, then a
  refreshed/recreated node with no known endpoint. Expected: unavailable, never fallback to 27017.
- **C07/C09:** installed terminal, idle/mid-line/wrapped Disconnect; delayed success and failure
  with partial, multiline and evaluating input. Compare visible text to the next read-only submission.
- No live account dialog, real server mutation, screen-reader or full transport cancellation test.
  Mocked VM attempts and PTY output do not establish these results.

### Endpoint and completed work

The nine fixes were separate **local** commits when the individual replies were posted; the remote
head was still `dec9ac64c`. All 12 threads received individual replies, none were resolved, and
there was no omnibus comment or PR-state change. The lead recorded two planning and ten logic
consultations across nine advisor contexts. All final logic revisions were accepted (C08 used a
lead mechanical review); C02 required rework. No unresolved technical question was parked.

### Final verification

**Case 1:** `npm run build`, then 13 targeted Vitest files with `--maxWorkers=2`: **652 passed,
0 skipped, 0 failed** (17.58s). This superseded the build-pending notes in the replies. No `TDD:`
failure or dependency/localization change. The tracked tree was clean; the two pre-existing
untracked connection directories were untouched. This was not a full
[CONTRIBUTING §6](../../../../../CONTRIBUTING.md#6-ai-assisted-review-workflow) review or a live check.

### Usage snapshot

17:17:00.522Z–17:53 UTC, lead run only: **917.2 AIU** (249.0 leader, 668.2 subagents). Advisor:
522.2 (56.9%), including 334.5 for the planning context with the late C09 follow-up. The audit
suggested smaller planning packets and a fresh context for late questions, not a model downgrade.
[Per-model requests, times and tokens](https://github.com/microsoft/vscode-documentdb/blob/01590e0617e3dcf70cb237acab3fd880ca908162/docs/ai-and-plans/features/connection-lifecycle/iterations/02-pr1146-copilot-review.md#usage-snapshot)
exclude later persistence and the final response. AIU are not dollars; request spans overlap.

## Case 2 pre-push verification (2026-11-27, 18:24 UTC snapshot)

The operator expanded the endpoint: **"run case 2 checks, address issues, then push."** This
snapshot is **after local verification, before the authorized push**; it does not attest delivery or CI.

### All eight commands passed

`npm run l10n` left the bundle unchanged; `npm run prettier-fix` formatted nine tracked files
([`e33bb7bb1`](https://github.com/microsoft/vscode-documentdb/commit/e33bb7bb11f0fba90c59afcd7c29b9610ff993f3)).
`npm run l10n:check`, `npm run build`, `npm run typecheck:tests` and `npm run package` passed
(VSIX `vscode-documentdb-1.1.1-alpha.4.vsix`, 9,268,165 bytes). Full `npx vitest run`: **10,294
passed, 1 skipped, 451 files** (118.89s), before the test-only corrections below. Afterwards
`npm run lint` passed in full and the two affected suites passed 26/26, not 26 additional unique
tests. No production change after build, strict test type-check and package; no `TDD:` failure,
dependency change, larger heap or worktree-ignore workaround.

### C11 fixture correction

[`2589ec75d`](https://github.com/microsoft/vscode-documentdb/commit/2589ec75d3a4a4b2169598858487bd045d813e5d)
replaced a primitive throw with a typed `mockRejectedValue(error)` and called a typed throwing
cleanup function in `finally`. An intermediate `Promise.reject(error)` had also failed lint.
No rule was disabled; rejection identity, modal counts, explanation telemetry, cleanup precedence
and exact replacement-error assertions remained intact.

### Publishing and remaining checks

The authorized destination was `dev/tnaum/connection-lifecycle-ux` → `feature/connection-lifecycle`
in #1146, milestone 1.2.0. Thread updates were to cite published commits, not resolve threads.
Case 2 did not complete the VM/terminal checks above or certify all §6 initial-review, validation
and sweep stages.

### Case 2 follow-up usage

17:59:57.853Z–18:24 UTC, separate from the lead run: **364.7 AIU** (336.1 leader, 28.6 subagents).
Leading accounted for 92.2%; a smaller verification context was suggested. The
[follow-up audit](https://github.com/microsoft/vscode-documentdb/blob/01590e0617e3dcf70cb237acab3fd880ca908162/docs/ai-and-plans/features/connection-lifecycle/iterations/02-pr1146-copilot-review.md#case-2-follow-up-usage)
excludes publication, later persistence and final response; rounded rows and overlapping
cache/reasoning fields are not additive.
