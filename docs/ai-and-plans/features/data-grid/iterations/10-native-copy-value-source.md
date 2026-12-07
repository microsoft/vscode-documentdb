---
feature: data-grid
kind: research
status: active
created: 2026-12-07
prs: [1179]
code:
  - src/documentdb/ClusterSession.ts
  - src/documentdb/ClustersClient.ts
  - src/utils/documentGrid/formatGridValue.ts
  - src/utils/documentGrid/types.ts
  - src/webviews/documentdb/collectionView/CollectionView.tsx
  - src/webviews/documentdb/collectionView/collectionViewRouter.ts
  - src/webviews/documentdb/collectionView/tableCellClipboard.ts
  - src/webviews/documentdb/collectionView/components/resultsTab/useFocusedCellCopyFallback.ts
---

# Native Copy value source: host write on Copy vs webview formatting

> **Selected (2026-12-07):** the operator adopted
> [variant 1b](#variant-1b--placeholder-while-the-host-formats) — Option 1 with the placeholder
> enabled only when `vscode.env.remoteName` is set, using the "copy the cell again" wording.
> Recorded as [decision 0012](../decisions.md#0012---native-value-copy-uses-a-host-clipboard-write);
> implemented by the [development plan](./11-native-copy-host-write-plan.md).

## Summary and rated recommendation

Draft PR #1179 makes native Copy (Ctrl+C, Cmd+C, Ctrl+Insert, platform Copy) copy a focused
Table or Tree cell's full shell literal. It does so by precomputing `copyText` for **every**
populated cell and Tree node on the host and sending it with each rendered page
([decision 0011](../decisions.md#0011---synchronous-native-value-copy)). The operator questioned
that cost. This report compares the two remaining candidates:

- **Option 1 — host write on Copy.** The grid's Copy listener cancels the native Copy without
  supplying data, and the host writes the value to the clipboard through the existing
  `copyGridCell` mutation.
- **Option 5 — webview formatting.** The host forwards each result document once as raw BSON;
  on Copy, the webview decodes the document and formats the value synchronously, supplying it
  to the native Copy event.

| Option                                  | Weighted score | Verdict                                                   |
| --------------------------------------- | -------------- | --------------------------------------------------------- |
| **1b — host write, remote placeholder** | **83 / 100**   | **Selected by the operator (2026-12-07)**                 |
| 1 — host write on Copy                  | 83 / 100       | Recommended, subject to the gates in [Gates](#gates)      |
| 5 — webview formatting                  | 74 / 100       | Viable fallback if Option 1's latency proves unacceptable |
| #1179 as drafted (reference)            | 72 / 100       | Not recommended: cost grows with document size × depth    |

Confidence: **medium-high**. The scoring is in [Scorecard](#scorecard). Option 1 wins on cost,
simplicity and fidelity; Option 5 wins only on timing. Option 1's timing risk is a short window
(one host round trip) in which the clipboard still holds its previous content. It is widest in
remote development, which is the main thing to measure before accepting it. A placeholder variant
([1b](#variant-1b--placeholder-while-the-host-formats)) makes an early paste explicit instead of
silently pasting the previous content; it is worth enabling only in remote sessions.

Both options keep #1179's real bug fix unchanged: Copy ownership follows focus, in the capture
phase, so a focused grid cell is no longer pre-empted by the query editor's stale selection.

## Background: what #1179 costs

Measured on the extension host with `ClusterSession.getCurrentPageAsTable/AsTree` on synthetic
pages, with and without `copyText` (JSON-serialized payload size; build time includes base
shaping):

| Page                                    | Table payload   | Tree payload | Tree build time |
| --------------------------------------- | --------------- | ------------ | --------------- |
| 500 typical documents                   | 482 KB → 1.0 MB | 4.2 → 5.8 MB | 44 → 164 ms     |
| 100 documents, 100 KB string at depth 3 | 26 KB → 10 MB   | 9.9 → 51 MB  | 2 → 95 ms       |
| 50 documents nested 200 levels deep     | 14 → 724 KB     | 147 → 220 MB | 265 ms → 5.7 s  |

- **Table** work is linear in the number of cells (rows × columns), and the added payload is
  about one extra serialization of the page at the current path. It is no longer bounded by the
  120-character previews: an object cell now carries its whole subdocument.
- **Tree** re-serializes each node's whole subtree, so every leaf is repeated once per ancestor
  (a root node carries the whole document): O(page size × depth), O(depth²) for a nested chain.
- Both are recomputed and re-sent on every view switch and every Table step-in, whether or not
  the user ever copies.

The Tree baseline is already O(nodes × depth) because `key` and `parentKey` are full JSON paths.
That is pre-existing and outside this comparison.

## Platform constraints (verified)

### Why the value cannot be fetched "inside" the Copy event

1. **There is no blocking channel to the host.** The webview reaches the extension host only by
   `postMessage`, across processes. The reply is delivered as a `message` event on the webview's
   single JavaScript thread, which cannot run until the Copy handler returns. Waiting inside the
   handler would deadlock. The only true blocking trick (synchronous XHR to a local server) is
   deprecated, freezes the webview, and breaks remote development, so it was not considered.
2. **`clipboardData` is usable only during dispatch.** Chromium dispatches the event, then — if
   it was cancelled — writes `clipboardData` to the system clipboard, and finally marks the
   `DataTransfer` `kNumb` ("Invalidate clipboard here for security"). A later `setData` is
   silently ignored. Source: `ClipboardCommands::DispatchClipboardEvent` in Chromium's
   [`clipboard_commands.cc`](https://source.chromium.org/chromium/chromium/src/+/main:third_party/blink/renderer/core/editing/commands/clipboard_commands.cc).
3. **In desktop VS Code, Copy arrives from script.** The webview preload calls `preventDefault()`
   on the Ctrl+C keydown, forwards it to the workbench, and the workbench sends `execCommand`
   back; the preload then runs `contentDocument.execCommand('copy')`
   ([`pre/index.html`](https://github.com/microsoft/vscode/blob/main/src/vs/workbench/contrib/webview/browser/pre/index.html),
   `handleInnerKeydown` and the `execCommand` handler). Because a script is on the stack, even an
   `await` of an already resolved promise resumes after the transaction has closed. In a browser
   workbench (Codespaces in a browser), Ctrl+C is left to the browser instead.

### Experiment: what each Copy handler leaves on the clipboard

Chromium headless shell (Playwright build 1255) with its in-memory clipboard; the system
clipboard was checked before and after and was not touched. The clipboard held `PREVIOUS` before
each run. "execCommand" mirrors the desktop VS Code path above.

| Copy handler                                         | Keyboard Ctrl+C     | `execCommand('copy')` |
| ---------------------------------------------------- | ------------------- | --------------------- |
| `setData` synchronously, then cancel (#1179)         | VALUE               | VALUE                 |
| `await` a resolved promise, then `setData` + cancel  | VALUE               | **PREVIOUS**          |
| Cancel now, `setData` after a timer                  | PREVIOUS            | PREVIOUS              |
| **Cancel, no data**                                  | **PREVIOUS**        | **PREVIOUS**          |
| No cancel, clear the selection (`main` before #1179) | PREVIOUS            | PREVIOUS              |
| Cancel, then an asynchronous clipboard write         | PREVIOUS → VALUE    | PREVIOUS → VALUE      |
| No listener, text selected (native default)          | selected text       | —                     |
| `setData` placeholder + cancel, value 30 ms later    | PLACEHOLDER → VALUE | PLACEHOLDER → VALUE   |
| `setData` placeholder + cancel, no later write       | PLACEHOLDER         | PLACEHOLDER           |

### Correction to decision 0011

Decision 0011 and the comment on `main` before #1179 state that cancelling Copy without
supplying data can clear the clipboard. That was the reason the simplest asynchronous design was
rejected. It is **not** what current Chromium does: the experiment kept `PREVIOUS` in both paths,
and Chromium's `ScopedClipboardWriter` destructor only writes when it has at least one
representation
([`scoped_clipboard_writer.cc`](https://source.chromium.org/chromium/chromium/src/+/main:ui/base/clipboard/scoped_clipboard_writer.cc)).
No evidence for the original claim was recorded (introduced in `5ad49839d`). It still has to be
confirmed in desktop VS Code (Electron) — see gate G1. Decision entries are kept unchanged; a
reversal belongs in a new entry.

## Option 1 — host write on Copy

### Mechanism

1. The document-level capture listener decides ownership from focus, exactly as in #1179.
2. Headers and Tree Field/Type cells: unchanged — the visible label is already in the page, so it
   is supplied synchronously with `setData`.
3. Value cells: `stopPropagation()` (so the query editor's handler never runs) and
   `preventDefault()` without data (so the native transaction writes nothing), then call the
   existing `copyGridCell` mutation with the cell address.
4. The host resolves the address against the retained `_currentGridPage`, formats it with
   `formatGridValue`, and calls `vscode.env.clipboard.writeText`
   (`tableCellClipboard.ts`, `copyGridCell`). Stale or missing addresses write nothing.

Most of this already exists: `copyGridCell` is still routed (`collectionViewRouter.ts`), and the
host's `getGridCellCopyText` is what #1179 calls in a loop today. The change is largely removal:
the `copyText` field, the per-cell and per-node maps in `getCurrentPageAsTable/AsTree`, and the
webview's value lookup.

### Cost

- **Payload:** zero beyond the page as it was before #1179 (previews and labels only).
- **Per copy:** one RPC and one `writeText`; host CPU proportional to the copied value only
  (for example, ~0.2 s to format a 2.2 MB document root, off the webview's UI thread).

### Pros

- Exact fidelity by construction: the host formats the same in-memory values that the
  context-menu **Copy Cell Value** and **Copy As** use — one code path, one formatter, one set of
  driver decoding options.
- No precompute, no size limit, no dependence on depth.
- One clipboard write: the cancelled native transaction writes nothing, so clipboard history
  (for example Windows Win+V) records one entry.
- Errors are observable on the host: the mutation already has RPC telemetry, and failures show a
  generic error without exposing document contents.
- Smallest change and blast radius; mostly a revert of #1179's payload work.

### Cons

- The value lands one round trip after the key press. Until then the clipboard keeps its
  previous content.
- The window grows with remote latency and extension host load, which the webview cannot control.
- Depends on gate G1 (cancel without data leaves the clipboard alone in Electron).

### Edge cases

| #   | Case                                                                     | Behavior                                                                                                                                                                                                                        | Severity                     |
| --- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| 1a  | Paste immediately after Copy (Ctrl+C, Ctrl+V faster than the round trip) | Pastes the **previous** clipboard content. Locally the round trip is expected to be a few milliseconds (not measured), below human key-press intervals; automation, macros and remote sessions can be faster than it.           | Medium remote, low local     |
| 1b  | Another copy elsewhere inside the window (another app, the query editor) | The late grid write lands last and overwrites the newer copy. Requires two copies within one round trip.                                                                                                                        | Low                          |
| 1c  | Remote development (SSH, WSL, containers, Codespaces)                    | The extension has no `extensionKind`, so it runs in the remote extension host while the webview is local. The request crosses the remote link and `writeText` comes back across it: the window is about one network round trip. | Medium; measure (G2)         |
| 1d  | Codespaces in a browser                                                  | `writeText` is performed by the browser workbench page, which needs focus and a recent user gesture. Expected to work (the gesture propagates to ancestors), not verified.                                                      | Unknown; verify (G3)         |
| 1e  | Extension host busy (a long synchronous task, another extension)         | The copy waits. For scale, building one depth-200 Tree page with #1179 took 5.7 s, during which a copy would have waited.                                                                                                       | Low–medium                   |
| 1f  | Page replaced between Copy and host resolution (refresh, paging, close)  | Page ID mismatch or missing session: nothing is written, the previous clipboard stays. Conservative, but silent.                                                                                                                | Low                          |
| 1g  | Extension host restart or crash                                          | Nothing is written.                                                                                                                                                                                                             | Low                          |
| 1h  | Rapid repeated copies of different cells                                 | Each copy resolves synchronously before its clipboard write, so writes are expected in arrival order and the last copy wins.                                                                                                    | None expected                |
| 1i  | Very large values                                                        | No page cost; formatting happens on the host only when copied. The window grows with value size.                                                                                                                                | Low                          |
| 1j  | Missing value (field absent in this row)                                 | Cancel without data, no RPC: clipboard unchanged. Simpler than #1179's clear-the-selection path, which relied on the disproved claim.                                                                                           | None                         |
| 1k  | Electron behaves differently from headless Chromium                      | If cancelling without data cleared the clipboard, the clipboard would be empty for one round trip, then correct.                                                                                                                | Degrades 1a only; G1 decides |
| 1l  | Read-only retained views (connection lifecycle)                          | `getGridCellCopyText` reads only the retained page, not the client, so copy keeps working.                                                                                                                                      | None                         |

### Variant 1b — placeholder while the host formats

The operator asked whether the webview can put a temporary text on the clipboard, so that an
early paste is explicit instead of silently pasting the previous content. It can.

**Mechanism.** For a value cell on the current page, the Copy listener supplies a localized
placeholder with `setData` and cancels, exactly as #1179 supplies the value. In the next task,
after the event has committed, it calls `copyGridCell`, and the host overwrites the placeholder
with the value. The last two experiment rows confirm both paths: an early read gets the
placeholder, the value replaces it about 30 ms later, and if the host never answers, the
placeholder stays.

**What changes compared with Option 1:**

| Aspect                                        | Option 1                                                                                 | Variant 1b                                                                                                                                                                                                                                                                                                         |
| --------------------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Paste before the host write                   | Previous clipboard content, silently. It can look like valid data and be run as a query. | The placeholder, explicitly.                                                                                                                                                                                                                                                                                       |
| Host fails, page changed, or host unreachable | Previous clipboard content is kept.                                                      | Previous content is lost; the placeholder remains.                                                                                                                                                                                                                                                                 |
| Clipboard history and sync                    | One entry per copy.                                                                      | Up to two entries per copy. Event-based history (Windows Win+V, cloud clipboard) can record the placeholder; polling managers may miss a fast replacement. Not verified. A webview cannot exclude text from history: the Windows exclusion formats are not available to `clipboardData` or `vscode.env.clipboard`. |
| Gate G1 (cancel without data)                 | Required for value cells.                                                                | Not needed for value cells: data is always supplied.                                                                                                                                                                                                                                                               |
| Clipboard writers                             | One.                                                                                     | Two; the placeholder must commit first (see ordering below).                                                                                                                                                                                                                                                       |
| Implementation                                | Minimal.                                                                                 | One localized string, and the RPC deferred to the next task.                                                                                                                                                                                                                                                       |

**Ordering.** Chromium commits the placeholder at the end of the Copy dispatch, before a deferred
RPC is even posted. The value then needs several process hops (webview → workbench → extension
host → main process). An inversion would leave the placeholder as the final clipboard content —
the worst outcome — so the RPC must not be posted from inside the listener. Deferring it to the
next task makes an inversion practically, not formally, impossible.

**Placeholder text.** The placeholder can persist (1f, 1g), so it must stay true after a failure;
"Fetching data…" alone would be misleading once nothing is fetching. Rules:

- One line, localized, prose rather than syntax, so it cannot run as a query, JSON or shell
  command.
- True in both states, so the host never needs a failure write and the webview needs no timeout.
  For example: `DocumentDB: value not copied yet. Copy the cell again if you see this.`
- No document content (field names or values), so history entries leak nothing.

**Where it pays off.** Locally the window is expected to be a few milliseconds, so the placeholder
buys almost nothing and adds a history entry per copy. In remote sessions (`vscode.env.remoteName`
is set: SSH, WSL, containers, Codespaces), the window is about one network round trip, which a
fast Ctrl+C, Ctrl+V can hit. Enable it **only in remote sessions**, passed to the webview in its
initial configuration. Always-on is not recommended.

**Rating.** Remote-only 1b raises Option 1's remote rating from 2 to 3 (early pastes become
explicit) and failure visibility from 3 to 4, and lowers complexity from 5 to 4. Timing stays 3:
the value is still not on the clipboard during the window. The weighted score is unchanged at
**83**: 1b turns a silent failure into an explicit one where it matters, for a small cost. It is
much cheaper than switching to Option 5.

## Option 5 — webview formatting

### Mechanism

1. The Collection View find path requests raw BSON from the driver (`raw: true`, supported in
   `mongodb.d.ts`), decodes it on the host with the same options as today (driver defaults plus
   `bsonRegExp: true`) for paging, schema and shaping, and keeps the raw bytes.
2. The host sends each result document's bytes **once per result**, keyed by original row index.
   VS Code transfers `ArrayBuffer`s and typed-array views in webview messages without JSON
   encoding (`serializeWebviewMessage` in
   [`extHostWebviewMessaging.ts`](https://github.com/microsoft/vscode/blob/main/src/vs/workbench/api/common/extHostWebviewMessaging.ts)),
   and the tRPC bridge posts results unchanged (`attachTrpc.ts`).
3. The webview bundles `bson` and the shared `formatGridValue`. On Copy, it decodes the owning
   document (optionally cached), resolves the cell path, formats the value and supplies it with
   `setData`, then cancels — the same synchronous transaction as #1179.
4. Table, Tree and step-in all read from the same stored bytes; nothing is re-sent on a view
   switch or path change.

### Why raw driver bytes and not a JSON wire format

A parity experiment formatted 33 stored edge-case values on the host (as the driver decodes
them) and after each candidate wire round trip, comparing the shell literals:

| Wire format                                       | Mismatches | What breaks                                                                                                                                    |
| ------------------------------------------------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Canonical EJSON → parse canonical                 | 16 / 33    | Every number gains a wrapper (`30` → `NumberInt(30)`, `5.5` → `Double(5.5)`); stored `$oid`/`$date`/`$numberInt` field names are read as types |
| Canonical EJSON → parse relaxed                   | 4 / 33     | `NumberLong("9223372036854775807")` silently becomes `9223372036854776000`; `$`-prefixed field names are read as types                         |
| Repository canonical formatter → parse relaxed    | 4 / 33     | Same as above                                                                                                                                  |
| Host re-serializes with `BSON.serialize`          | 0 / 33     | **Throws** `BSONVersionError` for a stored document with a `_bsontype` field, which #1179's tests already cover                                |
| **Raw driver bytes → decode with driver options** | **0 / 33** | Nothing, including the stored `_bsontype` field                                                                                                |

Any JSON-based wire either changes values or silently loses precision. Only the driver's raw
bytes, decoded with the driver's own options, reproduce the host literal exactly.

### Cost

- **Payload:** about the BSON size of the page, once per result. For 500 typical documents:
  448 KB (597 KB if it had to be base64). Compare #1179's +522 KB per Table request and
  +1.6 MB per Tree request.
- **Host memory:** the raw bytes are retained next to the decoded documents (about +1× BSON).
- **Webview memory:** the raw bytes for the current page, plus any decoded-document cache.
- **Bundle:** `bson` 7.2.0 is about 176 KB unminified; no webview module imports it today.
- **Per copy:** synchronous decode and format **on the webview's UI thread**. For a 2.2 MB
  document: decode 28 ms + format the root 194 ms (Node measurement). Typical cells are well
  under a millisecond.

### Pros

- The value is on the clipboard when the key press completes: immune to latency, remote links,
  extension host load and restarts.
- Exact parity with the host literal (0 / 33 with raw bytes).
- One store serves Table, Tree and every path, sent once per result; still far cheaper than #1179,
  which grows with depth and is re-sent per request.
- Keeping raw bytes would also allow a later order-preserving copy of documents whose
  integer-like keys the JavaScript decoder reorders (see the document identity notes for
  decision 0005). Out of scope here.

### Cons

- Two runtimes must decode and format identically. The formatter is shared, but the driver
  decoding options must become a single shared constant, and the `bson` version in the webview
  bundle must match the host's.
- New plumbing in several layers: a raw-BSON find path in `ClustersClient`, retained bytes in
  `ClusterSession`, binary data in tRPC results, a decode cache and its invalidation, and row
  index mapping that survives local deletes.
- Browser scenario fixtures are JSON and would need a binary encoding for document bytes.
- Payload still scales with the data even when nobody copies.
- Large copies freeze the webview for hundreds of milliseconds.
- The context-menu **Copy As** formats stay on the host, so two value paths exist.

### Edge cases

| #   | Case                                                     | Behavior                                                                                                                                                  | Severity                    |
| --- | -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| 5a  | Stored `_bsontype` field                                 | Correct with raw bytes; re-serializing on the host would throw.                                                                                           | Design constraint           |
| 5b  | Stored `$oid`, `$date`, `$numberInt`, `$ref` field names | Correct with raw bytes; any Extended JSON wire misreads them as types.                                                                                    | Design constraint           |
| 5c  | `NumberLong` beyond 2^53                                 | Correct with raw bytes; relaxed Extended JSON rounds it silently.                                                                                         | Design constraint           |
| 5d  | Integer-like keys (`"1"`, `"2024"`)                      | Same order as the host today (both decode to JavaScript objects): parity, not a fix.                                                                      | Known limitation, unchanged |
| 5e  | Very large documents or pages                            | Webview memory ≈ page BSON size; copy blocks the UI while decoding and formatting. A cap would need Option 1 as a fallback, which brings back both paths. | Medium                      |
| 5f  | Rows deleted locally in Table                            | The store must stay keyed by original row index (`copyRowIndex`), as the host's retained page is.                                                         | Implementation detail       |
| 5g  | Page changes during Copy                                 | Synchronous: the existing current-page guards in `CollectionView.tsx` apply unchanged.                                                                    | None                        |
| 5h  | Webview hidden and restored, or reloaded                 | The bytes must be re-sent with the restored page.                                                                                                         | Implementation detail       |
| 5i  | Driver decoding options change on the host later         | Silent drift unless the options are one shared constant used by both sides.                                                                               | Medium over time            |
| 5j  | Data exposure                                            | Full documents reach the webview in Table and Tree too. The JSON view already sends them, so no new trust boundary.                                       | None                        |

## Scorecard

Ratings are 1 (poor) to 5 (excellent). The weighted score is Σ(weight × rating) / 5.

| Criterion                                  | Weight  | Option 1 | Option 5 | #1179  |
| ------------------------------------------ | ------- | -------- | -------- | ------ |
| Fidelity of the copied text                | 20      | 5        | 4        | 5      |
| Timing: value present when the user pastes | 20      | 3        | 5        | 5      |
| Payload and memory cost                    | 15      | 5        | 3        | 1      |
| UI responsiveness (render and copy)        | 10      | 5        | 3        | 2      |
| Remote development and Codespaces          | 10      | 2        | 5        | 4      |
| Implementation complexity and blast radius | 15      | 5        | 2        | 3      |
| Testability                                | 5       | 4        | 3        | 4      |
| Failure visibility                         | 5       | 3        | 4        | 4      |
| **Weighted score**                         | **100** | **83**   | **74**   | **72** |

Notes on the ratings:

- Option 5 fidelity is 4, not 5, because exact parity depends on keeping two decoders aligned
  over time (5i), even though it is exact today.
- Option 1 timing is 3: correct after one round trip, and wrong only if the user pastes or copies
  elsewhere within that round trip (1a, 1b).
- #1179's remote score is 4 because large pages also cost transfer time over the remote link.
- #1179 scores close to Option 5 because it shares Option 5's timing advantage; it loses on cost,
  which is the concern that started this comparison.

## Recommendation

**Outcome (2026-12-07):** the operator selected variant 1b, with the placeholder only in remote
sessions, ahead of the G2 measurement. The gates below still apply as manual checks; the
[development plan](./11-native-copy-host-write-plan.md) carries them.

**Adopt Option 1 (83 / 100), with medium-high confidence**, provided the gates below pass.

It removes all precompute cost, reuses the existing host copy path and formatter, keeps one
source of truth for the copied text, and keeps #1179's focus-ownership fix. Its only weakness is
a round-trip window in which the clipboard still holds the previous content. Locally that window
is expected to be shorter than any human paste. Remote sessions are the case to measure; if they
show a reachable window, enable [variant 1b](#variant-1b--placeholder-while-the-host-formats)
for remote sessions before considering Option 5.

Keep Option 5 as the documented fallback for the case where even an explicit placeholder is not
acceptable. If it is implemented, use **raw driver bytes only** — any JSON-based wire is
disqualified by the parity results above.

### Gates

| Gate | Check                                                                                                                                                                                         | If it fails                                                                                     |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| G1   | Desktop VS Code on Windows and macOS: put known text on the clipboard, focus a value cell, press Ctrl+C / Cmd+C with a build that only cancels. The clipboard must still hold the known text. | Option 1 still ends correct, but the clipboard is empty for one round trip. Re-score timing.    |
| G2   | Remote SSH (and WSL): measure the time from Copy to the clipboard update, and try Ctrl+C then an immediate Ctrl+V in the query editor.                                                        | Enable variant 1b for remote sessions; prefer Option 5 only if a placeholder is not acceptable. |
| G3   | Codespaces in a browser: Copy a value cell, then paste outside the browser.                                                                                                                   | Write from the webview instead (`navigator.clipboard.writeText` after the reply).               |
| G4   | After release: watch `copyGridCell` RPC duration and failure telemetry for remote sessions.                                                                                                   | Revisit Option 5.                                                                               |
| G5   | Only with variant 1b, on Windows: copy a value cell in a remote session, then open Win+V. Record whether the placeholder appears as its own history entry.                                    | Accept it as the cost of 1b, or keep 1b off.                                                    |

### If Option 1 is adopted

Superseded on 2026-12-07 by decision 0012 and the
[development plan](./11-native-copy-host-write-plan.md); kept as written for history.

- Record a new decision (0012) that reverses 0011's value transport and records the
  disproved clipboard-clearing claim; leave 0011's text unchanged and update its status.
- Remove `copyText` from `GridCellValue` and the maps in `getCurrentPageAsTable/AsTree`.
- In `useFocusedCellCopy`, keep synchronous labels; for value cells, stop propagation, cancel
  without data, and call `copyGridCell`. A missing value also just cancels.
- If G2 calls for variant 1b: in remote sessions, supply the placeholder with `setData`, cancel,
  and post `copyGridCell` in the next task, never from inside the listener.
- Update the `react-webview-architecture` skill note on Copy and the data-grid design section.

## Appendix: reproduction notes

- **Payload measurements:** a temporary Vitest file drove `ClusterSession` with mocked
  `runFindQuery` results and compared `JSON.stringify` sizes with `copyText` stripped and kept.
- **Clipboard experiment:** `playwright-core` with Playwright's cached Chromium headless shell
  (build 1255), a page served from `http://localhost` (a secure context), clipboard permissions
  granted, and a capture-phase `copy` listener per scenario. Triggers were
  `page.keyboard.press('Control+C')` and `page.evaluate(() => document.execCommand('copy'))`.
- **Wire parity:** a temporary Vitest file stored each case with `BSON.serialize`, decoded it with
  `{ bsonRegExp: true }` as the driver does, and compared `formatGridValue(..., 'shell')` before
  and after each wire round trip. A stored `_bsontype` field was produced by renaming a
  same-length key in the serialized bytes.

None of the temporary files were committed.
