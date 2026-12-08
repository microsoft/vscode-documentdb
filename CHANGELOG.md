# Change Log

## 1.2.0

### New Features

- **Connection Recovery**: Renews Microsoft Entra ID sign-in silently for the same account and tenant, including in Shell and Playground, and keeps open views usable after idle drops. Offers Retry sign-in or Sign in again when repair is needed; failed writes, commands, and scripts are never replayed. [#990](https://github.com/microsoft/vscode-documentdb/issues/990), [#1102](https://github.com/microsoft/vscode-documentdb/issues/1102), [#1136](https://github.com/microsoft/vscode-documentdb/pull/1136)
- **Disconnect and Reconnect**: Adds Disconnect with a Close all or Keep open choice; kept tabs become read-only snapshots that Reconnect does not revive. Delete Connection and credential or connection-string edits use the same flow, and active copy, import, or export blocks it. [#1059](https://github.com/microsoft/vscode-documentdb/issues/1059), [#1136](https://github.com/microsoft/vscode-documentdb/pull/1136)
- **Table and Tree Refresh**: Rebuilds Collection View's Table and Tree on React Data Grid, with nested-object step-in, breadcrumbs, Tree child counts, and keyboard column resizing. View, Edit, and Delete are withheld when a row's `_id` cannot safely identify the document. Tables with 16 or more columns start with fixed column widths so the horizontal scrollbar stays under the pointer while dragging. Deep breadcrumbs keep Root and the current level visible, with intermediate levels in a menu; Find Query and Ctrl/Cmd+Enter both return the Table to Root. Tree orders object fields like Table columns, with `_id` first, and keeps documents and array elements in query order. [#1101](https://github.com/microsoft/vscode-documentdb/issues/1101), [#1142](https://github.com/microsoft/vscode-documentdb/pull/1142), [#1189](https://github.com/microsoft/vscode-documentdb/pull/1189), [#1190](https://github.com/microsoft/vscode-documentdb/pull/1190)
- **Full-Value Cell Copy**: Copies the focused Table or Tree value in full as a Shell Literal, with Copy As Display Text or Extended JSON (Canonical). Headers, field names, and type names copy as labels; copy targets one cell. Invalid dates display as `Invalid Date`, and values containing one are not copied. [#1103](https://github.com/microsoft/vscode-documentdb/issues/1103), [#1160](https://github.com/microsoft/vscode-documentdb/issues/1160), [#1171](https://github.com/microsoft/vscode-documentdb/pull/1171), [#1179](https://github.com/microsoft/vscode-documentdb/pull/1179), [#1190](https://github.com/microsoft/vscode-documentdb/pull/1190)
- **Keyboard Playground Actions**: Adds Playground connect, run, and open-block actions to the Command Palette and editor menus, plus Focus Result, Focus Playground, and the `documentDB.playground.afterRun` setting. [#773](https://github.com/microsoft/vscode-documentdb/issues/773), [#774](https://github.com/microsoft/vscode-documentdb/issues/774), [#1147](https://github.com/microsoft/vscode-documentdb/pull/1147)

### Improvements

- **Projected Table Columns**: Keeps explicitly projected fields as Table headers even when every row lacks them or the page is empty, and honors `_id: 0`. [#1103](https://github.com/microsoft/vscode-documentdb/issues/1103), [#1171](https://github.com/microsoft/vscode-documentdb/pull/1171)
- **Remembered Document View**: Opens new Collection View tabs in the last selected Table, Tree, or JSON layout, across VS Code restarts. Already open tabs keep their layout. [#1099](https://github.com/microsoft/vscode-documentdb/issues/1099), [#1104](https://github.com/microsoft/vscode-documentdb/pull/1104)
- **JSON Folding Controls**: Adds Collapse all, Collapse nested fields, and Expand all buttons to Collection View's JSON view and the Document Editor, with always-visible folding arrows and active bracket-pair highlighting. Folding follows JSON structure and does not rerun the query, change the text, or mark a document as edited. [#1181](https://github.com/microsoft/vscode-documentdb/pull/1181), [#1190](https://github.com/microsoft/vscode-documentdb/pull/1190)
- **Nested Table Step-Out**: Adds Backspace and mouse Back to return one level in a nested Table, restoring focus to the originating object cell when possible. [#383](https://github.com/microsoft/vscode-documentdb/issues/383), [#1147](https://github.com/microsoft/vscode-documentdb/pull/1147), [#1166](https://github.com/microsoft/vscode-documentdb/pull/1166)
- **Column Width Commands**: Adds Set Column Width… and Size Column to Fit to Table and Tree header context menus, reachable with Shift+F10 or the Context Menu key. [#776](https://github.com/microsoft/vscode-documentdb/issues/776), [#1147](https://github.com/microsoft/vscode-documentdb/pull/1147)
- **Focus, Contrast, and Announcements**: Adds a Table focus ring, higher-contrast type markers and Query Insights icons, visible initial Document View focus, a Create Index result announcement, and a Documents tree accessible name. [#382](https://github.com/microsoft/vscode-documentdb/issues/382), [#768](https://github.com/microsoft/vscode-documentdb/issues/768), [#770](https://github.com/microsoft/vscode-documentdb/issues/770), [#771](https://github.com/microsoft/vscode-documentdb/issues/771), [#772](https://github.com/microsoft/vscode-documentdb/issues/772), [#775](https://github.com/microsoft/vscode-documentdb/issues/775), [#1147](https://github.com/microsoft/vscode-documentdb/pull/1147)
- **Hover Highlight Opt-Out**: Extends `documentDB.accessibility.disableHighlightOnHover` to Indexes, Cluster Dashboard, Connection Diagnostics, and Local Quick Start rows. Setting changes apply on panel reopen; reduced motion applies immediately. [#1157](https://github.com/microsoft/vscode-documentdb/issues/1157), [#1167](https://github.com/microsoft/vscode-documentdb/pull/1167)
- **Accessibility Guide**: Adds a user manual page covering keyboard shortcuts for Collection View and Query Playground, screen-reader options, contrast and motion settings, and known limitations with workarounds. [#1147](https://github.com/microsoft/vscode-documentdb/pull/1147)
- **Clearer Recovery Actions**: Distinguishes expired sign-in, rejected credentials, and retryable failures in the tree, and adds Open shell without authentication, which does not reuse the saved login. [#1136](https://github.com/microsoft/vscode-documentdb/pull/1136)
- **Dashboard Connection Diagnostics**: Adds a Connection Diagnostics action to the Cluster Dashboard toolbar, separate from View Raw Diagnostics. [#1141](https://github.com/microsoft/vscode-documentdb/issues/1141), [#1150](https://github.com/microsoft/vscode-documentdb/pull/1150)
- **Targeted Feedback Links**: Adds Report a bug and Suggest a feature links to the feedback sidebar without answering or dismissing the survey. [#1019](https://github.com/microsoft/vscode-documentdb/issues/1019), [#1134](https://github.com/microsoft/vscode-documentdb/pull/1134)
- **Azure Discovery Resilience**: Renews Azure management credentials, and lists the subscriptions it could load with a warning and Show Output when an account or tenant fails. [#1111](https://github.com/microsoft/vscode-documentdb/pull/1111), [#1136](https://github.com/microsoft/vscode-documentdb/pull/1136)
- **Minimum VS Code Version**: Raises the minimum supported VS Code version to 1.125.0. [#1142](https://github.com/microsoft/vscode-documentdb/pull/1142), [#1177](https://github.com/microsoft/vscode-documentdb/pull/1177)
- **Bundled Runtime Dependencies**: Updates the Babel packages used by the Interactive Shell and Query Playground code rewriter (`@babel/core` 7.29.13, `@babel/parser` 7.29.15), `ws` to 8.23.0 for the Kubernetes client, and `lru-cache` to 11.5.3 for shell connection proxy support. [#1177](https://github.com/microsoft/vscode-documentdb/pull/1177)

### Fixes

- **Explicit Falsy `_id` Values**: Document View saves keep an explicitly supplied `_id` of `0`, `false`, `""`, or `null`; only an absent `_id` generates a new one. [#1142](https://github.com/microsoft/vscode-documentdb/pull/1142)
- **Numeric Types in Document View**: Document View saves keep `Int32`, `Long`, and `Double` types and full `Long` precision, showing `$numberLong` and `$numberDouble` wrappers only where a plain number would lose the type. A typed integer outside the `Int32` range is now saved as a `Long` instead of a `Double`; a plain integer outside the safe integer range (±2^53) is refused instead of rounded. Thanks to [@alok-108](https://github.com/alok-108). [#1145](https://github.com/microsoft/vscode-documentdb/issues/1145), [#1148](https://github.com/microsoft/vscode-documentdb/pull/1148), [#1184](https://github.com/microsoft/vscode-documentdb/pull/1184)
- **Exact Document IDs**: Collection View sends and parses `_id` values as canonical Extended JSON, so a `Long` `_id` above 2^53 opens, saves, and deletes the right document and a whole-number `Double` `_id` stays a `Double`. Rows with a `Long` or whole-number `Double` `_id` now offer View, Edit, and Delete; rows whose `_id` contains Code with scope or a DBRef have no row actions. [#1145](https://github.com/microsoft/vscode-documentdb/issues/1145), [#1184](https://github.com/microsoft/vscode-documentdb/pull/1184)
- **Overwrite Confirmation for Edited `_id`**: Saving a document whose `_id` was changed to, or newly set to, the `_id` of another existing document now asks to Overwrite instead of silently replacing it. Cancelling writes nothing and keeps the edits. [#1184](https://github.com/microsoft/vscode-documentdb/pull/1184)
- **Lossless Document View Saves**: Document View refuses, with an explanation, to open stored documents that would change when saved back (for example legacy `Undefined` or `DBPointer` values, duplicate or integer-like field names) and to save editor input the Extended JSON reader would silently alter (out-of-range `$numberLong`, wrappers with extra fields, non-document content). Editing such documents is tracked in [#1186](https://github.com/microsoft/vscode-documentdb/issues/1186). [#1184](https://github.com/microsoft/vscode-documentdb/pull/1184)
- **Background Document Focus**: A Document View that finishes loading in the background no longer takes keyboard focus from another editor or the sidebar. [#770](https://github.com/microsoft/vscode-documentdb/issues/770), [#1147](https://github.com/microsoft/vscode-documentdb/pull/1147)
- **Reserved Field Names**: Queries returning documents with top-level fields named `__proto__`, `constructor`, `toString`, or `valueOf` no longer fail, and a `__proto__` field no longer modifies the extension host's shared object prototype. [#1190](https://github.com/microsoft/vscode-documentdb/pull/1190)
- **Embedded Fields Behind Other Types**: Autocomplete and Table step-in now find an embedded object's fields even when another BSON type, such as DBRef, is more common for that field. [#1190](https://github.com/microsoft/vscode-documentdb/pull/1190)
- **Escape in JSON Editors**: Escape first closes Find or a suggestion, or exits snippet mode, before leaving the editor. With nothing open, Escape in Collection View JSON results returns focus to Select view type. [#1190](https://github.com/microsoft/vscode-documentdb/pull/1190)
- **Document Editor Tab Titles**: Tab titles show ObjectId values as hex and quote string IDs instead of showing canonical Extended JSON, and keep every digit of large `Long` IDs. [#1190](https://github.com/microsoft/vscode-documentdb/pull/1190)
- **AI Prompt Underline**: Hides the input underline in the Collection View AI prompt while its progress indicator is active. [#1177](https://github.com/microsoft/vscode-documentdb/pull/1177)
- **Webview Borders and Backgrounds**: Updates Fluent UI to 9.75 to avoid a provider regression that could make borders and background colors disappear in extension webviews. [#1082](https://github.com/microsoft/vscode-documentdb/pull/1082)

### Security

- **Build and Packaging Dependencies**: Updates VSCE to 4.1.1, jsdom to 30.1.3, glob to 14.0.6, and typescript-eslint to 8.74.0. Pins `minimatch` 11.0.9 for VSCE and API Extractor (GHSA-g3hv-75wg-m249, GHSA-c859-jr93-m5j4) and `cross-spawn` 7.1.2. These are build-time tools and are not shipped in the extension. [#1173](https://github.com/microsoft/vscode-documentdb/pull/1173), [#1177](https://github.com/microsoft/vscode-documentdb/pull/1177)

## 1.1.0

### New Features

- **Connection Diagnostics**: Adds step-by-step connection checks with expandable evidence, timings, recovery guidance, and Markdown or JSON reports. Supports working and failed connections, identifier hiding for shared reports, cancellation, and explicit retries with longer diagnostic timeouts. [#100](https://github.com/microsoft/vscode-documentdb/issues/100), [#1066](https://github.com/microsoft/vscode-documentdb/pull/1066)
- **Podman for DocumentDB Local**: Adds Docker or Podman selection in Configure, falling back only when the preferred CLI is missing. Keeps existing instances on their recorded engine and offers explicit startup of eligible stopped Podman machines on macOS and Windows. [#1065](https://github.com/microsoft/vscode-documentdb/pull/1065), [#1076](https://github.com/microsoft/vscode-documentdb/pull/1076)
- **Azure Resource Links**: Opens Azure DocumentDB clusters and Azure Cosmos DB for MongoDB (RU) accounts by resource ID through Service Discovery. Both Azure-resource and connection-string links can request the Cluster Dashboard or Interactive Shell, optionally scoped to a database. [#1067](https://github.com/microsoft/vscode-documentdb/pull/1067)

### Improvements

- **Local Setup Details**: Adds expandable Details to completed and failed setup stages, including engine checks, image identity, container and volume details, readiness, and sample-data outcome. Shows image-download activity and calls out sample-data failures even when the instance is ready. [#1072](https://github.com/microsoft/vscode-documentdb/pull/1072)
- **Connection Link Confirmations**: Consolidates connection-string link confirmations into one target-aware decision, while always confirming new saved connections. Azure resource links guide sign-in and request approval before changing discovery visibility filters; failed or cancelled connections do not open the requested destination. [#1067](https://github.com/microsoft/vscode-documentdb/pull/1067)
- **Consistent Recovery Actions**: Uses direct tree labels such as Diagnose connection…, Open shell, and Retry. Orders repairs and investigation before retrying, puts Retry last, and keeps healthy Atlas discovery results above the relevant recovery action. [#1058](https://github.com/microsoft/vscode-documentdb/issues/1058), [#1088](https://github.com/microsoft/vscode-documentdb/pull/1088)

### Fixes

- **Local Credentials Layout**: Fixes username and password field alignment in DocumentDB Local setup. Places username guidance below both inputs as a full-width note with an info icon. [#1092](https://github.com/microsoft/vscode-documentdb/pull/1092)
- **Local Container Recreation**: Preserves a recorded image digest when recreating a container with existing data, avoiding an unintended upgrade through a floating tag. Older tag-only instances use the local image or stop with guidance if it is missing, rather than automatically downloading a potentially newer image. [#1083](https://github.com/microsoft/vscode-documentdb/pull/1083)

### Security

- **Entra ID Trusted Servers**: Restricts account and managed-identity tokens to recognized Azure DocumentDB service suffixes or a validated machine-scoped custom suffix. Enforces destination and certificate checks across saved connections, links, Interactive Shell, and Query Playground; URI options cannot override the selected authentication method or weaken these checks. [#1077](https://github.com/microsoft/vscode-documentdb/pull/1077)
- **Bundled Dependency Security**: Updates the runtime dependency `body-parser` to 2.4.0, incorporating the upstream security fix for CVE-2026-111181 in HTTP request parsing. [#1052](https://github.com/microsoft/vscode-documentdb/pull/1052)
- **Authentication and Proxy Dependencies**: Updates Azure Identity to 4.14.1 with MSAL Node 7.1.0, `proxy-addr` to 2.0.8, and `basic-ftp` to 6.2.6. Addresses upstream authorization-code disclosure, proxy address handling, and FTP parser denial-of-service and crash vulnerabilities, and removes the vulnerable `uuid` 8.3.2 dependency. [#1087](https://github.com/microsoft/vscode-documentdb/pull/1087)

## 1.0.2

### New Features & Improvements

- **Cloud-Aware Entra ID Authentication**: Requests tokens for the selected Azure public, US Government, China, or custom cloud, detects cloud mismatches before sign-in, and supports cloud-aware managed identity and copied connection strings. Sovereign sign-in still requires Microsoft-side preauthorization. [#1050](https://github.com/microsoft/vscode-documentdb/pull/1050)
- **Actionable Sign-in Diagnostics**: Explains Microsoft Entra ID errors and Windows broker failures with guidance on settings, administrator action, or Microsoft-side fixes. Adds cloud-resolution tracing and a sovereign-cloud configuration and troubleshooting guide. [#1050](https://github.com/microsoft/vscode-documentdb/pull/1050)
- **Credential Update Reliability**: Refreshes cached credentials and restarts the cluster's Query Playground worker after Update Credentials. Open Interactive Shell sessions retain their original connection and token-refresh credentials, with a notification explaining when new credentials take effect. [#1050](https://github.com/microsoft/vscode-documentdb/pull/1050)
- **SRV Resolver Test Reliability**: Makes resolver tests deterministic on Windows and restricted CI runners by controlling socket errors, timers, and TCP framing. Adds lifecycle regression coverage without changing production DNS behavior. [#1041](https://github.com/microsoft/vscode-documentdb/pull/1041)

### Security

- **Connection Links**: Always confirms links that add connections and displays their targets, regardless of confirmation settings. Allows links to disable TLS certificate validation only for local hosts after explicit approval. [#1040](https://github.com/microsoft/vscode-documentdb/pull/1040)
- **Microsoft Entra ID Token Protection**: Restricts token delivery to known Azure public and sovereign cloud domains, or an explicitly configured custom hostname suffix in machine-scoped user settings. Connection strings cannot widen their own allowlist. [#1040](https://github.com/microsoft/vscode-documentdb/pull/1040), [#1050](https://github.com/microsoft/vscode-documentdb/pull/1050)
- **No-Authentication Connections**: Applies the same host checks as other authentication methods before relaxing TLS certificate validation, and honors accepted TLS exceptions for local IP addresses such as `127.0.0.1` or `::1`. [#1040](https://github.com/microsoft/vscode-documentdb/pull/1040)

## 1.0.1

### Improvements

- **New Name**: The extension is now the DocumentDB extension for Visual Studio Code. The product UI, walkthrough, settings group and output channel use the short name DocumentDB; the extension ID, settings and commands are unchanged. [#1024](https://github.com/microsoft/vscode-documentdb/issues/1024), [#1027](https://github.com/microsoft/vscode-documentdb/issues/1027), [#1035](https://github.com/microsoft/vscode-documentdb/pull/1035)
- **Documentation**: Updates the README, user manual and documentation site header to the new name, and adds product name guidance for contributors and agents. [#1025](https://github.com/microsoft/vscode-documentdb/issues/1025), [#1029](https://github.com/microsoft/vscode-documentdb/issues/1029), [#1030](https://github.com/microsoft/vscode-documentdb/issues/1030), [#1035](https://github.com/microsoft/vscode-documentdb/pull/1035)

## 1.0.0

### New Features

- **Feedback Survey Invitation**: Restores the in-product satisfaction survey as an optional Secondary Sidebar invitation, shown after three active days of successful use and only when `telemetry.feedback.enabled` is on. Adds a `DocumentDB: Give Feedback` command; Don't ask again persists across releases. [#992](https://github.com/microsoft/vscode-documentdb/pull/992)

### Improvements

- **Unified Feedback Entry Points**: Replaces the Query Insights and Cluster Dashboard thumb dialogs with survey buttons, and adds feedback access from Collection View, setup wizards, Help and Feedback, and the `DocumentDB: Give Feedback` command, all opening the same feedback sidebar. Automatic invitations now appear only while you work in Collection View or the Cluster Dashboard. Tracks the entry point and distinguishes first invitations from reminders. [#1016](https://github.com/microsoft/vscode-documentdb/pull/1016)
- **Wizard Header Layout**: Updates `@microsoft/vscode-ext-webview-fluentui` to 1.2.0 with configurable content width and full-width headers. DocumentDB Local and MongoDB Atlas setup keep their previous content width while accommodating feedback actions. [#1016](https://github.com/microsoft/vscode-documentdb/pull/1016)
- **Minimum VS Code Version**: Raises the minimum supported VS Code version to 1.109.0. [#880](https://github.com/microsoft/vscode-documentdb/pull/880)
- **Webview Code Splitting**: Separates webview code by panel and loads it on demand. Local Quick Start and Atlas Credentials no longer load the Monaco editor or SlickGrid dependencies. [#880](https://github.com/microsoft/vscode-documentdb/pull/880)
- **Build and Test Tooling**: Replaces webpack with Vite for the extension host and webviews, moves unit tests from Jest to Vitest, and removes the legacy Mocha harness. Uses TypeScript 6 and ES modules for the extension and six workspace packages. [#880](https://github.com/microsoft/vscode-documentdb/pull/880)
- **ESM Package Releases**: Makes `@documentdb-js/operator-registry`, `@documentdb-js/shell-api-types`, and `@documentdb-js/shell-runtime` 0.9.0, plus `@documentdb-js/schema-analyzer` 2.0.0, ESM-only releases requiring Node.js 22.18.0 or later. Package consumers should review the migration notes before upgrading. [#880](https://github.com/microsoft/vscode-documentdb/pull/880)
- **Packaged Artifact Checks**: Adds CI inspection of the packaged VSIX with per-graph size reporting and installed-VSIX activation checks. Verifies npm packages in CI and the Azure DevOps npm build. [#880](https://github.com/microsoft/vscode-documentdb/pull/880)

## 0.11.1

### Fixes

- **SRV Connections on Affected Networks**: Fixes `mongodb+srv://` connections that fail with `querySrv EBADRESP` on networks returning compressed SRV replies. An in-memory fallback uses the system's configured DNS servers across the tree, Collection View, Interactive Shell, and Query Playground. [#993](https://github.com/microsoft/vscode-documentdb/issues/993), [#997](https://github.com/microsoft/vscode-documentdb/pull/997)

### Security

- **Tooltip and Documentation Hardening**: Escapes database-derived index and shard-key metadata so special characters render literally, and disables command links in index tooltips, operator hovers, and completion documentation. Preserves stored names, regular documentation links, and completion behavior. [#996](https://github.com/microsoft/vscode-documentdb/pull/996)

## 0.11.0

### New Features

- **Cluster Dashboard**: Adds a Cluster Dashboard webview opened from a cluster tree node, showing cluster identity, connection status, RTT, and Azure HA facts alongside database and collection inventory with storage, document, and index statistics, refresh, create, delete, and Open Shell actions. [#61](https://github.com/microsoft/vscode-documentdb/issues/61), [#823](https://github.com/microsoft/vscode-documentdb/pull/823)
- **Managed Identity Authentication**: Adds managed identity authentication for Azure DocumentDB (vCore) connections from Azure VMs, supported in Collection View, Query Playground, and Interactive Shell. Microsoft Entra ID authentication is reorganized so users pick an authentication family first, then an identity. [#886](https://github.com/microsoft/vscode-documentdb/pull/886)
- **Index Copy and Paste**: Adds Copy Index, Copy Selected Indexes, and Paste Indexes commands to recreate secondary indexes across collections and clusters without transferring documents, and lets Paste Collection optionally recreate eligible indexes before streaming documents. TTL and unique indexes are never created before their documents. [#848](https://github.com/microsoft/vscode-documentdb/pull/848), [#930](https://github.com/microsoft/vscode-documentdb/pull/930)

### Improvements

- **Settings Organization**: Groups the extension's settings into eight expandable sections (General, Connections & Discovery, Queries & Results, Copy & Paste, Query Playground, Interactive Shell, AI Assistant, Accessibility) in the Settings editor, renames nine settings, and consolidates shell and Query Playground timeouts into one `documentDB.connectionTimeout` setting. Old setting values are not migrated. [#957](https://github.com/microsoft/vscode-documentdb/pull/957)
- **Interactive Shell Reliability and Completions**: Hardens the Interactive Shell from startup through the first query: fixes terminal resize and width failures that could strand ghost text or the cursor, improves completion behavior with bracket-notation previews and history autosuggestions, and refactors shell help to keep its structured styling intact. [#937](https://github.com/microsoft/vscode-documentdb/pull/937), [#959](https://github.com/microsoft/vscode-documentdb/pull/959)
- **Connection Startup Diagnostics**: Separates and reports Microsoft Entra ID token acquisition time from database connection time across the Collection View, Interactive Shell, and Query Playground connection paths, making it possible to tell whether a slow or stalled connection is waiting on authentication or the database. [#978](https://github.com/microsoft/vscode-documentdb/pull/978)
- **Cluster Dashboard Navigation and Metric Scope**: Opens collections from their inventory rows, targets Open Shell at the database currently in view (or `test` from the database list), and labels the metric cards as covering all databases or the selected database. The inventory breadcrumb remains beside the list. [#980](https://github.com/microsoft/vscode-documentdb/pull/980)

- **Reduced Tree Trace Noise**: Replaces per-item trace log lines for storage wrappers and cluster models with count-based summaries when expanding the Connections, Azure Resources, and Discovery trees, reducing trace-output volume while preserving item-type and failure counts. [#929](https://github.com/microsoft/vscode-documentdb/pull/929)
- **Reusable Fluent UI Webview Package**: Extracts the extension's Fluent UI theming and reusable webview components (wizard steps, metric cards, badges) into the standalone `@microsoft/vscode-ext-webview-fluentui` package, independent of the transport layer. [#895](https://github.com/microsoft/vscode-documentdb/pull/895)
- **Development Workflow**: Replaces `ts-jest` with `@swc/jest` for extension unit tests to reduce CI memory usage, and adds regression coverage for webview configuration values, such as collection names containing apostrophes, surviving initialization unchanged. [#923](https://github.com/microsoft/vscode-documentdb/pull/923), [#924](https://github.com/microsoft/vscode-documentdb/pull/924)

### Fixes

- **Query Playground Connection Timeout**: The Query Playground now honors the `documentDB.connectionTimeout` setting instead of a fixed 30 seconds, and its timeout message links to the setting that applies. [#957](https://github.com/microsoft/vscode-documentdb/pull/957)
- **DocumentDB Local Data Loss on Setup**: Quick Start no longer deletes an existing local data volume before checking that setup can succeed. Previously, a plain Set up or a failed Start fresh could erase data it had no record of; the volume is now removed only immediately before the container is created. [#946](https://github.com/microsoft/vscode-documentdb/issues/946), [#958](https://github.com/microsoft/vscode-documentdb/pull/958)
- **DocumentDB Local Setup Failure Messages**: Quick Start now reports Docker's actual error, such as a bad image tag, a port already in use, or a paused container, instead of a bare "Process exited with code N" or a 3-minute wait before showing "still initializing". [#948](https://github.com/microsoft/vscode-documentdb/issues/948), [#954](https://github.com/microsoft/vscode-documentdb/pull/954)
- **DocumentDB Local Custom Credentials and Port**: The Configure step now rejects usernames and passwords that DocumentDB Local can't use, such as reserved or over-long usernames and passwords the driver can't encode, instead of failing minutes later. Values are no longer trimmed silently, and an empty port field uses the suggested port shown in the summary. [#949](https://github.com/microsoft/vscode-documentdb/issues/949), [#953](https://github.com/microsoft/vscode-documentdb/pull/953)
- **DocumentDB Local State Recovery**: Quick Start now recovers when its container or data was removed outside VS Code, when VS Code closed during setup, or after Start over on a timed-out setup, instead of refusing to set up or showing an instance that no longer exists. Start and Restart no longer report Running while another process holds the port, and Wait longer is no longer offered after Delete. [#950](https://github.com/microsoft/vscode-documentdb/issues/950), [#955](https://github.com/microsoft/vscode-documentdb/pull/955)
- **DocumentDB Local Failed Setup and Missing Credentials**: After a failed setup, the wizard uses the post-rollback state so Back and Retry do not offer to reuse nonexistent data or discard selected credentials and image settings. When an existing managed container has no saved secret in the current VS Code profile, Quick Start restores credentials from the container where possible; otherwise Review setup opens Configure with the recovery options. [#979](https://github.com/microsoft/vscode-documentdb/pull/979)
- **Cluster Dashboard Failed Database Reads**: A failed database listing reports unavailable database and collection counts instead of `0 / 0` and announces the read failure rather than a successful refresh. Successful reads with no user databases still show zero. [#979](https://github.com/microsoft/vscode-documentdb/pull/979)
- **Azure Discovery Connection Inputs**: Fixes intermittent `resourceGroupName cannot be null or undefined` failures when connecting to Azure Cosmos DB for MongoDB (RU) clusters by deriving the resource group and cluster name directly from the Azure resource ID. Azure VM Discovery also keeps VMs without a reachable address visible instead of building an invalid connection string. [#935](https://github.com/microsoft/vscode-documentdb/pull/935)
- **BSON Wrapper Type Completions**: Fixes field completions and the Collection View showing internal BSON wrapper properties (e.g. `_id.buffer`, `rating.value`) as document fields instead of the actual field names, and restores `MinKey`/`MaxKey` fields that previously disappeared entirely from completions. [#933](https://github.com/microsoft/vscode-documentdb/pull/933)
- **Create Index Drawer Focus Clipping**: Fixes keyboard focus outlines on the Create Index drawer's Standard and Vector tabs being clipped by the drawer's scrolling body, and keeps the focused tab in view instead of scrolling the outline away. [#962](https://github.com/microsoft/vscode-documentdb/pull/962)
- **Multi-Select Connection Deletion Label**: Renames the connection deletion context-menu command to Delete Selected Connections when multiple connections are selected, instead of showing the singular Delete Connection label while deleting every selected item. [#932](https://github.com/microsoft/vscode-documentdb/pull/932)

### Security

- **DocumentDB Local Credentials in Output Channel**: Quick Start no longer prints the instance password to the "DocumentDB Local Setup" output channel during setup, start, stop, refresh, or reconcile, and removes its temporary credentials file immediately after the container starts instead of leaving it for up to an hour. [#947](https://github.com/microsoft/vscode-documentdb/issues/947), [#951](https://github.com/microsoft/vscode-documentdb/pull/951)
- **Dependency Security Updates**: Updates `baseline-browser-mapping` to 2.11.23 to address CVE-2026-45819 and `js-yaml` to 3.15.2 to limit CPU usage from oversized YAML merge sequences. [#920](https://github.com/microsoft/vscode-documentdb/pull/920), [#917](https://github.com/microsoft/vscode-documentdb/pull/917)

## 0.10.2

### Fixes

- **DocumentDB Local Demo Data**: Restores sample-data loading in DocumentDB Local Quick Start for DocumentDB 0.116 and later, while retaining compatibility with earlier images that use the legacy initialization password argument. [#913](https://github.com/microsoft/vscode-documentdb/pull/913)

### Security

- **Dependency Security Updates**: Updates `fast-uri` in the extension and API package to 3.1.7, `postcss-selector-parser` to 7.1.6, and `fflate` to 0.8.3, addressing URI, selector parsing, and archive handling vulnerabilities. [#903](https://github.com/microsoft/vscode-documentdb/pull/903), [#902](https://github.com/microsoft/vscode-documentdb/pull/902), [#900](https://github.com/microsoft/vscode-documentdb/pull/900), [#906](https://github.com/microsoft/vscode-documentdb/pull/906)

## 0.10.1

### Improvements

- **Deep Links to DocumentDB Local Setup**: `vscode://` links can now open the DocumentDB Local setup wizard directly instead of only carrying a connection string, with clearer connection confirmations and actionable errors for malformed links. [#898](https://github.com/microsoft/vscode-documentdb/pull/898)
- **Development Workflow**: Restructures the AI-assisted feature documentation into per-feature folders, rewrites the release process guidance, and adds a `prepare-pull-request` skill for contributors readying a PR for review. [#892](https://github.com/microsoft/vscode-documentdb/pull/892)

### Security

- **Dependency Updates**: Updates `brace-expansion` to 1.1.18 and `JamesIves/github-pages-deploy-action` from 4.8.0 to 4.9.0. [#896](https://github.com/microsoft/vscode-documentdb/pull/896), [#893](https://github.com/microsoft/vscode-documentdb/pull/893)

## 0.10.0

### New Features

- **DocumentDB Local**: Adds a guided setup that provisions and manages the official DocumentDB Local container from the Connections view, with Docker readiness diagnostics, generated credentials, optional sample data, and start, stop, restart, and delete actions. [#798](https://github.com/microsoft/vscode-documentdb/pull/798)
  - Pre-release refinements: [#841](https://github.com/microsoft/vscode-documentdb/pull/841), [#849](https://github.com/microsoft/vscode-documentdb/pull/849), [#851](https://github.com/microsoft/vscode-documentdb/issues/851), [#852](https://github.com/microsoft/vscode-documentdb/issues/852), [#855](https://github.com/microsoft/vscode-documentdb/issues/855), [#856](https://github.com/microsoft/vscode-documentdb/issues/856), [#857](https://github.com/microsoft/vscode-documentdb/issues/857), [#858](https://github.com/microsoft/vscode-documentdb/issues/858), [#865](https://github.com/microsoft/vscode-documentdb/issues/865), [#866](https://github.com/microsoft/vscode-documentdb/pull/866), [#873](https://github.com/microsoft/vscode-documentdb/issues/873), [#876](https://github.com/microsoft/vscode-documentdb/pull/876), [#879](https://github.com/microsoft/vscode-documentdb/pull/879), [#883](https://github.com/microsoft/vscode-documentdb/pull/883)
- **MongoDB Atlas Service Discovery**: Adds an Atlas discovery provider that browses organizations, projects, and clusters and saves any of them as a connection. Supports Atlas API Keys and Service Accounts, multiple credentials side by side, and tree or list views. [#259](https://github.com/microsoft/vscode-documentdb/issues/259), [#261](https://github.com/microsoft/vscode-documentdb/issues/261), [#765](https://github.com/microsoft/vscode-documentdb/pull/765)
  - Pre-release refinements: [#799](https://github.com/microsoft/vscode-documentdb/pull/799), [#813](https://github.com/microsoft/vscode-documentdb/pull/813), [#834](https://github.com/microsoft/vscode-documentdb/pull/834), [#842](https://github.com/microsoft/vscode-documentdb/pull/842), [#850](https://github.com/microsoft/vscode-documentdb/pull/850), [#883](https://github.com/microsoft/vscode-documentdb/pull/883)
- **Index Management in Collection View**: Adds an Indexes tab with index metrics, filtering, sorting, and per-index details. Creates Standard, Wildcard, and Vector indexes through a guided drawer with JSON preview, and hides, unhides, or deletes existing indexes. [#732](https://github.com/microsoft/vscode-documentdb/pull/732)
  - Pre-release refinements: [#836](https://github.com/microsoft/vscode-documentdb/pull/836), [#837](https://github.com/microsoft/vscode-documentdb/pull/837)

### Improvements

- **Connection Failures Are Explained by the Component That Caused Them**: Failures caused by a stopped DocumentDB Local container, a broken Kubernetes port forward, or an Atlas TLS rejection are now explained in plain language instead of surfacing as raw driver errors. [#873](https://github.com/microsoft/vscode-documentdb/issues/873), [#876](https://github.com/microsoft/vscode-documentdb/pull/876)
- **Shell Terminal Survives a Failed Connect**: The interactive shell no longer closes itself when the initial connection fails. It keeps a prompt open so the next command retries, and reports the failure through a notification and the output channel. [#876](https://github.com/microsoft/vscode-documentdb/pull/876)
- **Improved Theme Support in Webviews**: Maps the remaining Fluent UI surfaces, interaction and disabled states, fields, and progress indicators to semantic VS Code theme colors, and corrects index-table zebra, hover, pressed, header, and badge styling across tinted themes. [#838](https://github.com/microsoft/vscode-documentdb/pull/838)

### Fixes

- **Collection View Import and Export**: Fixes import and export resolution for Atlas Discovery and DocumentDB Local collections, reports resolution failures with a Show Output action, and replaces the destructive credentials-missing tree action with a guided review step. [#871](https://github.com/microsoft/vscode-documentdb/pull/871)
- **Single-Click Collection View**: Based on user requests, restores opening the Collection View with one click on the Documents tree item. [#889](https://github.com/microsoft/vscode-documentdb/pull/889)
- **Document View Stuck on Loading**: Fixes a race condition where the Document View editor could stay on its loading placeholder forever if the document finished loading before Monaco mounted, most noticeable against fast local backends. Also disables Save and Reload while a document is loading, saving, or refreshing. [#891](https://github.com/microsoft/vscode-documentdb/pull/891)

### Security

- **Dependency Updates**: Updates `fast-uri` from 3.1.4 to 3.1.5 and `postcss` from 8.5.10 to 8.5.26. [#844](https://github.com/microsoft/vscode-documentdb/pull/844), [#845](https://github.com/microsoft/vscode-documentdb/pull/845)

## 0.9.2

### Improvements

- **Query Insights Reliability and Precision**: Caps query-plan explain operations at 30 seconds to prevent indefinite waits, and displays non-zero selectivity below 0.1% accurately instead of rounding it to 0%. [#335](https://github.com/microsoft/vscode-documentdb/issues/335), [#762](https://github.com/microsoft/vscode-documentdb/issues/762), [#763](https://github.com/microsoft/vscode-documentdb/pull/763), [#833](https://github.com/microsoft/vscode-documentdb/pull/833)
- **Kubernetes Discovery Reliability**: Adds bounded API requests, retryable per-namespace errors, reliable ClusterIP shell startup, and correct direct-connection strings without assuming replica set `rs0`. Also adds WSL scripts for local Kubernetes testing. [#735](https://github.com/microsoft/vscode-documentdb/issues/735), [#741](https://github.com/microsoft/vscode-documentdb/issues/741), [#742](https://github.com/microsoft/vscode-documentdb/issues/742), [#752](https://github.com/microsoft/vscode-documentdb/pull/752), [#803](https://github.com/microsoft/vscode-documentdb/pull/803), [#835](https://github.com/microsoft/vscode-documentdb/pull/835)
- **Reusable Webview Package**: Redesigns and migrates the extension to `@microsoft/vscode-ext-webview`, simplifies its telemetry integration, improves package documentation, and adds validated ESRP build and npm publishing pipelines through package version 0.10.1. [#563](https://github.com/microsoft/vscode-documentdb/pull/563), [#736](https://github.com/microsoft/vscode-documentdb/pull/736), [#766](https://github.com/microsoft/vscode-documentdb/pull/766), [#779](https://github.com/microsoft/vscode-documentdb/pull/779), [#795](https://github.com/microsoft/vscode-documentdb/pull/795), [#828](https://github.com/microsoft/vscode-documentdb/pull/828)
- **Development Workflow**: Adds a reusable skill and supporting templates for agent-assisted UX pull request reviews. [#800](https://github.com/microsoft/vscode-documentdb/pull/800)
- **Discovery State Cleanup**: Removes the obsolete `activeDiscoveryProviderIds` state key while preserving the opt-out provider visibility behavior introduced in 0.9.0. [#832](https://github.com/microsoft/vscode-documentdb/pull/832)

### Fixes

- **Service Discovery Activation Crash**: Prevents the `isNullOrUndefined is not a function` runtime failure by resolving conflicting Application Insights dependency versions in the extension bundle. [#830](https://github.com/microsoft/vscode-documentdb/pull/830)

### Security

- **Archive and WebSocket Security**: Updates `@xhmikosr/decompress` from 11.1.2 to 11.1.3 to prevent crafted archives escaping the extraction directory, and `websocket-driver` from 0.7.4 to 0.7.5. [#788](https://github.com/microsoft/vscode-documentdb/pull/788), [#797](https://github.com/microsoft/vscode-documentdb/pull/797)
- **Request and Link Parsing Security**: Updates `body-parser` from 2.2.2 to 2.3.0 and its legacy path from 1.20.5 to 1.20.6, `shell-quote` from 1.8.4 to 1.10.0, and `linkify-it` from 5.0.0 to 5.0.2. [#805](https://github.com/microsoft/vscode-documentdb/pull/805), [#806](https://github.com/microsoft/vscode-documentdb/pull/806), [#807](https://github.com/microsoft/vscode-documentdb/pull/807)
- **URI and Collection Security**: Updates `fast-uri` from 3.1.2 to 3.1.4 in both the extension and API package, and `immutable` from 5.1.5 to 5.1.9 to address URI validation, oversized-list, and hash-collision issues. [#808](https://github.com/microsoft/vscode-documentdb/pull/808), [#809](https://github.com/microsoft/vscode-documentdb/pull/809), [#812](https://github.com/microsoft/vscode-documentdb/pull/812)
- **Development Server Security**: Updates `webpack-dev-server` from 5.2.5 to 5.2.6, including improved request and header handling. [#810](https://github.com/microsoft/vscode-documentdb/pull/810)
- **GitHub Actions Supply Chain Hardening**: Pins third-party Actions to full commit SHAs and adds a seven-day Dependabot cooldown, reducing exposure to mutable tags and newly compromised releases. [#791](https://github.com/microsoft/vscode-documentdb/pull/791)
- **GitHub Actions Updates**: Updates `actions/checkout` from 6.0.3 through 7.0.1, `actions/setup-node` from 5.0.0 through 7.0.0, `actions/cache` from 5.1.0 to 6.1.0, `JS-DevTools/npm-publish` from 1.4.3 to 4.1.5, `peter-evans/create-pull-request` from 4.2.4 to 8.1.1, `actions/github-script` from 8.0.0 to 9.0.0, and `actions/upload-artifact` from 6.0.0 to 7.0.1. [#792](https://github.com/microsoft/vscode-documentdb/pull/792), [#801](https://github.com/microsoft/vscode-documentdb/pull/801), [#821](https://github.com/microsoft/vscode-documentdb/pull/821)

## 0.9.1

### New Features

- **"No Authentication" Connection Mode**: Adds a credential-free authentication option for DocumentDB clusters that require no username, password, or Entra ID. Works across the connection wizard, tree, integrated shell, and query playground. Switching an existing connection to this method automatically clears any previously stored credentials. [#755](https://github.com/microsoft/vscode-documentdb/pull/755)
- **Query Playground: Connect to Database**: Adds a `Connect to Database` command and CodeLens to (re)connect a playground to a cluster and database on demand. Running an unconnected playground opens the picker automatically. Also fixes connections lost on save (untitled-to-file, Save As) and within-session reopen. [#740](https://github.com/microsoft/vscode-documentdb/issues/740), [#758](https://github.com/microsoft/vscode-documentdb/pull/758)

### Fixes

- **Non-ObjectId `_id` Support**: Documents with string, numeric, UUID, or embedded-document `_id` values can now be deleted, read, and upserted correctly. Previously they threw "Invalid document ID" errors due to a hardcoded `ObjectId` assumption. Community contribution by [@hanhan761](https://github.com/hanhan761). [#217](https://github.com/microsoft/vscode-documentdb/issues/217), [#719](https://github.com/microsoft/vscode-documentdb/pull/719)
- **Shell Completions in Strings, Regex, and Comments**: Field-name completions now appear correctly when a query contains parentheses inside string literals, regex literals, or line and block comments. Community contribution by [@hanhan761](https://github.com/hanhan761). [#710](https://github.com/microsoft/vscode-documentdb/issues/710), [#712](https://github.com/microsoft/vscode-documentdb/pull/712)
- **Entra ID OIDC Host Allowlist**: The OIDC `ALLOWED_HOSTS` list for Entra ID authentication is now derived from the connection string hostname rather than hardcoded to `*.azure.com`, removing a restriction that could block token delivery for non-public-cloud Azure endpoints. Community contribution by [@hanhan761](https://github.com/hanhan761). [#639](https://github.com/microsoft/vscode-documentdb/issues/639), [#721](https://github.com/microsoft/vscode-documentdb/pull/721)
- **TypeScript Plugin Warning on Read-Only Installs**: When the TS plugin fails to bootstrap on a read-only extension install, the extension now shows a status bar warning with a click-to-retry action instead of failing silently. Community contribution by [@hanhan761](https://github.com/hanhan761). [#637](https://github.com/microsoft/vscode-documentdb/issues/637), [#720](https://github.com/microsoft/vscode-documentdb/pull/720)
- **Multi-Select Context Menu**: Single-item context menu commands in the Connections view are now hidden when multiple items are selected, preventing commands from silently acting on only the first item. Community contribution by [@hanhan761](https://github.com/hanhan761). [#668](https://github.com/microsoft/vscode-documentdb/issues/668), [#693](https://github.com/microsoft/vscode-documentdb/pull/693)
- **Aggregation Reference Text for Special Field Names**: Fields with special characters (e.g., `order-items`, `my field`) now emit valid MQL reference text in completions using `$getField` form instead of invalid `$`-prefix syntax. Community contribution by [@Jacquelinezhong](https://github.com/Jacquelinezhong). [#709](https://github.com/microsoft/vscode-documentdb/issues/709), [#713](https://github.com/microsoft/vscode-documentdb/pull/713)
- **URI Handler Diagnostics**: Failures in the VS Code URI handler now surface a user-visible warning and emit diagnostic telemetry instead of failing silently. Community contribution by [@hanhan761](https://github.com/hanhan761). [#655](https://github.com/microsoft/vscode-documentdb/issues/655), [#723](https://github.com/microsoft/vscode-documentdb/pull/723)
- **Query Insights Prompt Framing**: Aligned the AI prompt role and task strings with the resource-file framing convention. Community contribution by [@hanhan761](https://github.com/hanhan761). [#619](https://github.com/microsoft/vscode-documentdb/issues/619), [#728](https://github.com/microsoft/vscode-documentdb/pull/728)

### Improvements

- **Performance: Azure Tenant Sign-In Throttling**: Throttles parallel Azure tenant sign-in checks to 5 concurrent requests, preventing unbounded Entra API fan-outs for users with many tenants. Community contribution by [@hanhan761](https://github.com/hanhan761). [#688](https://github.com/microsoft/vscode-documentdb/issues/688), [#694](https://github.com/microsoft/vscode-documentdb/pull/694)
- **Performance: SchemaStore Memory Ceiling**: SchemaStore now enforces an LRU-based entry limit, preventing unbounded memory growth during long sessions with many collections. Community contribution by [@hanhan761](https://github.com/hanhan761). [#604](https://github.com/microsoft/vscode-documentdb/issues/604), [#724](https://github.com/microsoft/vscode-documentdb/pull/724)

### Security

- **Dependency Security Update**: Updated `undici` from 7.25.0 to 7.28.0 to address security vulnerabilities. [#754](https://github.com/microsoft/vscode-documentdb/pull/754)

## 0.9.0

### New Features

- **Kubernetes Service Discovery**: Adds Kubernetes service discovery in the Discovery view. Register kubeconfig sources and connect to discovered DocumentDB targets, with operator-managed cluster awareness and automatic port-forwarding for ClusterIP services. [#621](https://github.com/microsoft/vscode-documentdb/pull/621)
- **Streaming Query Insights**: Query Insights AI recommendations now stream progressively to the webview instead of appearing all at once after a ~15 s wait. Summary and educational content render line by line; each recommendation card appears as soon as the model completes it rather than all at once at the end. [#711](https://github.com/microsoft/vscode-documentdb/pull/711)

### Security

- **`ws` DoS Vulnerability Fix**: Upgraded `ws` from 8.20.0 to 8.21.0, fixing a remote memory exhaustion denial-of-service vulnerability (high-volume tiny WebSocket fragments). [#744](https://github.com/microsoft/vscode-documentdb/pull/744)
- **`form-data` Encoding Fix**: Upgraded `form-data` from 4.0.5 to 4.0.6, fixing improper escaping of CR, LF, and `"` characters in multipart field names and filenames. [#745](https://github.com/microsoft/vscode-documentdb/pull/745)

### Dependencies

- **Dependency Update**: Upgraded `launch-editor` from 2.13.2 to 2.14.1 (fixes UNC path handling). [#747](https://github.com/microsoft/vscode-documentdb/pull/747)

## 0.8.1

### New Features

- **Item Counts on Tree Nodes**: Database nodes now display a live collection count, and the Indexes folder shows an index count. Counts load asynchronously without blocking tree expansion. A new `documentDB.accessibility.hideCountPrefix` setting hides the `··` visual separator for accessibility or aesthetic preference. [#714](https://github.com/microsoft/vscode-documentdb/pull/714), [#658](https://github.com/microsoft/vscode-documentdb/issues/658), [#659](https://github.com/microsoft/vscode-documentdb/issues/659)
- **AI Model Transparency in Query Insights**: Query Insights now discloses which model processed the request and confirms upfront that the utility model does not count against the GitHub Copilot premium request quota. A model attribution byline ("Powered by {model} via GitHub Copilot") appears after each successful analysis. [#690](https://github.com/microsoft/vscode-documentdb/pull/690)
- **Batch Connection Deletion**: Multi-select connections in the Connections View and delete them all in one command. The confirmation message adapts to the count, deletion continues on individual failures, and a summary is reported on completion. [#667](https://github.com/microsoft/vscode-documentdb/pull/667)

### Improvements

- **Performance: Faster Connection Load and Startup**: Significant startup speedup, especially on Remote-WSL and large connection lists. Connections now load concurrently; a short-lived cache coalesces redundant reads; startup cleanup is gated to run once per version, not every launch. Also removes the legacy one-time Azure Databases extension connection import. **Note:** users who had un-imported connections in `ms-azuretools.vscode-cosmosdb` will need to re-add them manually. [#726](https://github.com/microsoft/vscode-documentdb/pull/726)
- **Performance: Throttled Background Document-Count Fetches**: A per-cluster concurrency limiter now caps simultaneous background count requests at 5 with a 250 ms inter-task delay, preventing connection pool saturation when expanding databases with many collections. [#685](https://github.com/microsoft/vscode-documentdb/pull/685)
- **Shard Key in Collection Tooltip**: Sharded collections now show their shard key in the hover tooltip. Extracted from the existing `listCollections()` response at no extra cost. [#670](https://github.com/microsoft/vscode-documentdb/pull/670), [#661](https://github.com/microsoft/vscode-documentdb/issues/661)
- **Contextual Query Playground Filenames**: New playground files opened from the tree now use context-derived names (e.g., `cluster_collection.documentdb.js`) with invalid-character sanitization and numeric suffixes for duplicates. [#664](https://github.com/microsoft/vscode-documentdb/pull/664), [#660](https://github.com/microsoft/vscode-documentdb/issues/660)
- **`_id_` Index Sorted First**: The `_id_` index now always appears at the top of the Indexes list regardless of other index names and locale sort order. [#662](https://github.com/microsoft/vscode-documentdb/pull/662), [#657](https://github.com/microsoft/vscode-documentdb/issues/657)
- **`credentialId` → `clusterId` Parameter Rename**: Renamed the `credentialId` parameter to `clusterId` in `ClustersClient` and `ClusterSession` for naming consistency. Community contribution by [@CalvinMagezi](https://github.com/CalvinMagezi), [@Jah-yee](https://github.com/Jah-yee), and [@Enocko](https://github.com/Enocko). [#652](https://github.com/microsoft/vscode-documentdb/pull/652), [#567](https://github.com/microsoft/vscode-documentdb/issues/567)
- **Hidden Index Tree Item**: Hidden indexes now show a `hidden` description label and only the appropriate context menu action (Hide or Unhide, not both). The `_id_` index shows neither action. [#674](https://github.com/microsoft/vscode-documentdb/pull/674), [#656](https://github.com/microsoft/vscode-documentdb/issues/656)
- **Removed Obsolete Notification Migration Code**: Cleaned up pre-0.7.0 transitional release-notes logic and leftover `0.8.0-bugbash` migration paths. [#622](https://github.com/microsoft/vscode-documentdb/pull/622), [#611](https://github.com/microsoft/vscode-documentdb/issues/611)

### Fixes

- **Node 24 Compatibility**: VS Code 1.123 (released June 3, 2026) ships with Node 24, which broke extension loading. Updated `@microsoft/vscode-azext-utils` (~3.3.1 → ~4.1.0) and `@microsoft/vscode-azext-azureutils` (~3.4.5 → ~4.2.0) to restore compatibility. [#699](https://github.com/microsoft/vscode-documentdb/pull/699)

### Dependencies

- **Dependency Updates**: Updated `webpack-dev-server` (5.2.3 → 5.2.4, CORP security header fix), `@nevware21/ts-utils` (0.13.0 → 0.14.0 in root and `/api`), and `qs`/`express` to their latest versions. [#654](https://github.com/microsoft/vscode-documentdb/pull/654), [#672](https://github.com/microsoft/vscode-documentdb/pull/672), [#673](https://github.com/microsoft/vscode-documentdb/pull/673), [#678](https://github.com/microsoft/vscode-documentdb/pull/678)

## 0.8.0

### New Features

- **Context-Aware Autocompletion in Collection View**: The filter, project, sort, and aggregation editors now provide schema-aware field suggestions, type-aware operator ordering, hover documentation, real-time syntax validation, and relaxed query syntax (unquoted keys, BSON constructors, JavaScript expressions). [#508](https://github.com/microsoft/vscode-documentdb/pull/508), [#506](https://github.com/microsoft/vscode-documentdb/pull/506), [#513](https://github.com/microsoft/vscode-documentdb/pull/513), [#518](https://github.com/microsoft/vscode-documentdb/pull/518)
- **Query Playground**: Introduces `.documentdb.js` files for writing and running JavaScript scripts against your cluster with CodeLens execution (per-block and Run All), `console.log()`/`print()`/`printjson()` support, per-file connections, and autocompletion for `db.*` chains and schema fields. No external tools required: the runtime is bundled and works with Entra ID. [#508](https://github.com/microsoft/vscode-documentdb/pull/508), [#573](https://github.com/microsoft/vscode-documentdb/pull/573), [#589](https://github.com/microsoft/vscode-documentdb/pull/589)
- **Interactive Shell**: A full REPL terminal in VS Code with shell commands (`show dbs`, `use <db>`, `help`, `it`, `exit`), persistent eval context (variables carry over between commands), syntax highlighting, tab completion with ghost text, `Ctrl+C` cancellation, and clickable result links. Bundled runtime, no external tools needed, works with Entra ID. [#508](https://github.com/microsoft/vscode-documentdb/pull/508), [#573](https://github.com/microsoft/vscode-documentdb/pull/573), [#576](https://github.com/microsoft/vscode-documentdb/pull/576), [#580](https://github.com/microsoft/vscode-documentdb/pull/580)
- **Cross-Feature Navigation**: Collection View, Query Playground, and Interactive Shell are linked with toolbar buttons, CodeLens actions, clickable terminal links, and clipboard copy/paste for seamless query movement between surfaces. [#589](https://github.com/microsoft/vscode-documentdb/pull/589)
- **About Dialog**: Adds an "About" entry to the Help & Feedback view with extension version, VS Code version, OS details, and registered plugins, plus a Copy button for bug reporting. [#612](https://github.com/microsoft/vscode-documentdb/pull/612)

### Improvements

- **Query Insights: Static Analysis**: Improved performance evaluation with selectivity and fetch overhead metrics, three-color badge system, index strategy advisories, and edge case fixes. AI analysis now aligns with static analysis to avoid contradictions. Demoted score for single-field bitmap indexes on high-selectivity queries. [#615](https://github.com/microsoft/vscode-documentdb/pull/615), [#616](https://github.com/microsoft/vscode-documentdb/pull/616), [#623](https://github.com/microsoft/vscode-documentdb/pull/623)
- **Double-Click to Open Collection View**: The Documents tree item now requires a double-click to open the Collection View, preventing tabs from opening accidentally on single-click browse.
- **Custom Editor Tab Icons**: Collection View, Document View, and Query Playground tabs now display dedicated icons instead of the default webview icon.
- **Telemetry**: Simplified and standardized telemetry instrumentation across connection, discovery, shell, and playground features. [#601](https://github.com/microsoft/vscode-documentdb/pull/601), [#544](https://github.com/microsoft/vscode-documentdb/pull/544), [#599](https://github.com/microsoft/vscode-documentdb/pull/599)
- **Internal Package Rename**: Renamed internal packages to `@documentdb-js` scope for consistency. [#613](https://github.com/microsoft/vscode-documentdb/pull/613)
- **Prerelease Version Migration**: Implemented migration for prerelease version handling in notifications. [#610](https://github.com/microsoft/vscode-documentdb/pull/610)

### Fixes

- **Duplicate Connection Reveal**: Fixed an issue where revealing a duplicate connection failed when the connection was inside a folder. [#602](https://github.com/microsoft/vscode-documentdb/pull/602)

### Dependencies

- **Dependency Updates**: Updated `fast-uri`, `fast-xml-builder`, `basic-ftp`, `path-to-regexp`, `fast-xml-parser`, and `@aws-sdk/xml-builder`. [#624](https://github.com/microsoft/vscode-documentdb/pull/624), [#606](https://github.com/microsoft/vscode-documentdb/pull/606), [#607](https://github.com/microsoft/vscode-documentdb/pull/607), [#609](https://github.com/microsoft/vscode-documentdb/pull/609), [#627](https://github.com/microsoft/vscode-documentdb/pull/627), [#628](https://github.com/microsoft/vscode-documentdb/pull/628), [#629](https://github.com/microsoft/vscode-documentdb/pull/629)

## 0.7.4

### New Features & Improvements

- **URL-Encoded Password Detection**: When a connection attempt fails and the password contains URL-encoded characters, the extension now offers a "Retry with Decoded Password" option. If the retry succeeds, the decoded password can be saved. [#444](https://github.com/microsoft/vscode-documentdb/issues/444), [#594](https://github.com/microsoft/vscode-documentdb/pull/594)
- **Rich Markdown Tooltips**: Cluster, database, and collection tree items in the Connections view now show rich markdown tooltips on hover, displaying useful details (host, auth method, document count, storage size) without requiring expansion or connection. [#579](https://github.com/microsoft/vscode-documentdb/issues/579), [#588](https://github.com/microsoft/vscode-documentdb/pull/588)
- **Copy Reference Context Menu**: Adds a "Copy Reference…" right-click option to database, collection, and index nodes with a QuickPick format picker. Databases offer name, shell command (`use dbName`), or qualified name; collections offer name, namespace, shell reference, or `db.getCollection()` form; indexes offer name, key definition, or shell command. Names with special characters automatically use safe escaping. [#545](https://github.com/microsoft/vscode-documentdb/pull/545), [#587](https://github.com/microsoft/vscode-documentdb/pull/587)

### Documentation

- **Improved CONTRIBUTING.md**: Adds a PR submission checklist, corrects Node/npm version requirements, and adds multi-platform setup stubs. [#565](https://github.com/microsoft/vscode-documentdb/pull/565)

### Dependencies

- **Dependency Updates**: Bumps `handlebars` (4.7.8 → 4.7.9), `lodash` (4.17.23 → 4.18.1), `lodash` and `@microsoft/api-extractor` in `/api`, and `follow-redirects` (1.15.11 → 1.16.0). [#552](https://github.com/microsoft/vscode-documentdb/pull/552), [#556](https://github.com/microsoft/vscode-documentdb/pull/556), [#558](https://github.com/microsoft/vscode-documentdb/pull/558), [#586](https://github.com/microsoft/vscode-documentdb/pull/586)

## 0.7.3

### New Features

- **Cancellable Connection**: Users can now cancel in-progress cluster connection attempts via the progress notification. [#529](https://github.com/microsoft/vscode-documentdb/pull/529)

### Improvements

- **Dependency Updates**: Upgrades Node.js from 20 to 22 and bumps `undici`, `handlebars`, `brace-expansion`, `picomatch`, and `flatted` to their latest versions. [#523](https://github.com/microsoft/vscode-documentdb/pull/523), [#534](https://github.com/microsoft/vscode-documentdb/pull/534), [#537](https://github.com/microsoft/vscode-documentdb/pull/537), [#539](https://github.com/microsoft/vscode-documentdb/pull/539), [#541](https://github.com/microsoft/vscode-documentdb/pull/541), [#542](https://github.com/microsoft/vscode-documentdb/pull/542)
- **Telemetry Improvements**: Refines connection and discovery action telemetry with more specific, actionable diagnostic properties. [#544](https://github.com/microsoft/vscode-documentdb/pull/544)

## 0.7.2

### Improvements

- **Data Migration Discoverability**: The "Data Migration…" menu is now always visible on cluster nodes and introduces announced providers infrastructure to help users discover and install migration extensions from the Marketplace. [#515](https://github.com/microsoft/vscode-documentdb/pull/515)
- **Reconnect Prompt After Credential Update**: Offers a reconnect prompt when updating credentials from an error recovery node, so users no longer need to manually retry the connection. [#504](https://github.com/microsoft/vscode-documentdb/pull/504)
- **Experimental AI Query Generation Setting**: Adds `documentDB.experimental.enableAIQueryGeneration` setting to control the AI query generation feature, disabled by default. Reports experimental feature status via activation telemetry. [#503](https://github.com/microsoft/vscode-documentdb/pull/503)
- **tRPC Upgrade and Abort Signal Support**: Upgrades `@trpc/client` and `@trpc/server` to v11.10.0 and adds `AbortSignal`-based cancellation for webview operations. [#320](https://github.com/microsoft/vscode-documentdb/issues/320), [#502](https://github.com/microsoft/vscode-documentdb/pull/502)
- **Connection String Validation**: Adds defensive trimming (including BOM, NBSP) at all input entry points and simplifies credential validation to avoid unnecessary parse/serialize round-trips. [#511](https://github.com/microsoft/vscode-documentdb/pull/511)
- **Feedback Collection Documentation**: Documents how the extension collects user feedback and its relation to VS Code's global telemetry setting in the README. [#509](https://github.com/microsoft/vscode-documentdb/pull/509)

### Security

- **Dependency Updates**: Updates `minimatch` (3.1.2 → 3.1.4), `qs`, and `body-parser` to address security vulnerabilities. [#505](https://github.com/microsoft/vscode-documentdb/pull/505), [#514](https://github.com/microsoft/vscode-documentdb/pull/514)

## 0.7.1 _skipped_

Version 0.7.1 was reserved for an internal validation build and was not released on the Marketplace.

## 0.7.0

### New Features

- **Collection Copy and Paste**: Adds lightweight data migration to copy collections across databases and connections, with conflict resolution options and throttling-aware batching. [#63](https://github.com/microsoft/vscode-documentdb/issues/63), [#170](https://github.com/microsoft/vscode-documentdb/pull/170)
- **Connection Folders**: Adds folders and subfolders in the Connections view to organize connections, including move/rename/delete workflows. [#426](https://github.com/microsoft/vscode-documentdb/pull/426)

### Improvements

- **Accessibility**: Improves screen reader announcements, keyboard navigation, and ARIA labeling across Query Insights and document editing. [#374](https://github.com/microsoft/vscode-documentdb/issues/374), [#375](https://github.com/microsoft/vscode-documentdb/issues/375), [#377](https://github.com/microsoft/vscode-documentdb/issues/377), [#378](https://github.com/microsoft/vscode-documentdb/issues/378), [#379](https://github.com/microsoft/vscode-documentdb/issues/379), [#380](https://github.com/microsoft/vscode-documentdb/issues/380), [#381](https://github.com/microsoft/vscode-documentdb/issues/381), [#384](https://github.com/microsoft/vscode-documentdb/issues/384), [#385](https://github.com/microsoft/vscode-documentdb/issues/385)
- **Alphabetical Collection Sorting**: Sorts collections alphabetically in the tree view. [#456](https://github.com/microsoft/vscode-documentdb/issues/456), [#465](https://github.com/microsoft/vscode-documentdb/pull/465)
- **Cancellable Imports**: Import operations can now be cancelled. [#496](https://github.com/microsoft/vscode-documentdb/pull/496)
- **Collection Paste Feedback**: Refreshes collection metadata after paste and improves error reporting for failed writes. [#482](https://github.com/microsoft/vscode-documentdb/pull/482), [#484](https://github.com/microsoft/vscode-documentdb/pull/484)
- **Collection Paste Validation and Input Trimming Consistency**: Fixes inconsistent trimming/validation of user input. [#493](https://github.com/microsoft/vscode-documentdb/pull/493)
- **Connection String Validation**: Trims and validates connection string input to avoid empty values. [#467](https://github.com/microsoft/vscode-documentdb/pull/467)
- **Copy Connection String with Password**: Adds an option to include the password when copying a connection string. [#436](https://github.com/microsoft/vscode-documentdb/pull/436)
- **Estimated Document Count**: Shows an estimated document count for collections in the tree view. [#170](https://github.com/microsoft/vscode-documentdb/pull/170)
- **Import/Export Feedback**: Improves user feedback and error handling for import/export operations. [#495](https://github.com/microsoft/vscode-documentdb/pull/495)
- **Query Insights Prompt Hardening**: Updates the Query Insights model/prompt and adds additional prompt-injection mitigations. [#468](https://github.com/microsoft/vscode-documentdb/pull/468)
- **Release Notes Notification**: Prompts users to view release notes after upgrading to a new major or minor version. [#487](https://github.com/microsoft/vscode-documentdb/pull/487)

### Fixes

- **Azure Resources View Expansion**: Fixes cluster expansion failures in the Azure Resources view by deriving resource group information from resource IDs. [#480](https://github.com/microsoft/vscode-documentdb/pull/480)
- **Connection String Deduplication**: Fixes an issue where connection string parameters were duplicated, ensuring valid connection strings and compliance with specifications. [#478](https://github.com/microsoft/vscode-documentdb/pull/478)
- **Dark Theme Rendering**: Fixes unreadable text in some dark themes by respecting theme colors. [#457](https://github.com/microsoft/vscode-documentdb/issues/457)
- **Import from Discovery View**: Fixes document import for Azure Cosmos DB for MongoDB (RU) discovery when connection metadata is not yet cached. [#368](https://github.com/microsoft/vscode-documentdb/issues/368), [#479](https://github.com/microsoft/vscode-documentdb/pull/479)
- **Invalid Query JSON**: Shows a clear error when query JSON fails to parse instead of silently using empty objects. [#458](https://github.com/microsoft/vscode-documentdb/issues/458), [#471](https://github.com/microsoft/vscode-documentdb/pull/471)
- **Keyboard Paste Shortcuts**: Restores Ctrl+V/Cmd+V in the Query Editor and Document View by pinning Monaco to 0.52.2. [#435](https://github.com/microsoft/vscode-documentdb/issues/435), [#470](https://github.com/microsoft/vscode-documentdb/pull/470)
- **Query Insights Markdown Rendering**: Restricts AI output formatting to avoid malformed markdown rendering. [#428](https://github.com/microsoft/vscode-documentdb/issues/428)

### Security

- **Dependency Updates**: Updates `qs` and `express` to address security vulnerabilities. [#434](https://github.com/microsoft/vscode-documentdb/pull/434)
- **Webpack Update**: Bumps `webpack` from 5.103.0 to 5.105.0. [#494](https://github.com/microsoft/vscode-documentdb/pull/494)

## 0.6.3

### Improvements

- **Query Insights**: The Query Insights feature has been updated to use the available `executionStats` instead of running the analysis in the AI context, improving performance and reliability. [#404](https://github.com/microsoft/vscode-documentdb/issues/404), [#423](https://github.com/microsoft/vscode-documentdb/pull/423)
- **API Telemetry Support**: Enhanced telemetry support in web views for better monitoring and diagnostics. [#429](https://github.com/microsoft/vscode-documentdb/pull/429)
- **Dependency Security Update**: Updated `tRPC` dependencies to address a security vulnerability. [#430](https://github.com/microsoft/vscode-documentdb/issues/430), [#431](https://github.com/microsoft/vscode-documentdb/pull/431)

## 0.6.2

### Fixes

- **Azure Tenant Filtering in Service Discovery**: Resolved an issue where users could not deselect tenants when filtering from a large number of available tenants. This update improves the Azure account, tenant, and subscription management workflow. For more details on the enhanced workflow, see the [updated documentation](https://microsoft.github.io/vscode-documentdb/user-manual/managing-azure-discovery). [#391](https://github.com/microsoft/vscode-documentdb/issues/391), [#415](https://github.com/microsoft/vscode-documentdb/pull/415)
- **Service Discovery Defaults**: The service discovery feature now starts with no pre-selected engines. Previously, the Azure Cosmos DB for MongoDB (RU) plugin was enabled by default, which has been corrected. [#390](https://github.com/microsoft/vscode-documentdb/issues/390), [#412](https://github.com/microsoft/vscode-documentdb/pull/412)
- **Accessibility in Query Insights**: Fixed a responsive layout issue in the "Query Insights" tab where the 'AI response may be inaccurate' text would overlap with other UI elements on resize. [#376](https://github.com/microsoft/vscode-documentdb/issues/376), [#416](https://github.com/microsoft/vscode-documentdb/pull/416)

### Improvements

- **Dependency Upgrades**:
  - Upgraded to React 19 and SlickGrid 9, enhancing UI performance and modernizing the webview components. This also includes updates to TypeScript, Webpack, and other build tools. [#406](https://github.com/microsoft/vscode-documentdb/issues/406), [#407](https://github.com/microsoft/vscode-documentdb/pull/407)
  - Updated various other dependencies to improve security and performance. [#386](https://github.com/microsoft/vscode-documentdb/pull/386)

## 0.6.1

### New Features & Improvements

- **Feedback Optimization**: Introduces privacy consent and feedback signal controls for the Query Insights feature, primarily to ensure compliance with organizational data protection requirements and user telemetry settings. It also disables survey functionality and refines the feedback dialog UI. [#392](https://github.com/microsoft/vscode-documentdb/pull/392)

### Fixes

- **Privacy Policy Link**: Updated the outdated privacy policy link in the README to the current Microsoft privacy statement URL. [#388](https://github.com/microsoft/vscode-documentdb/pull/388)

## 0.6.0

### New Features & Improvements

- **Query Insights with Performance Advisor**: Introduces a new "Query Insights" tab that provides a three-stage analysis of query performance. This includes a static query plan, detailed execution statistics, and AI-powered recommendations from GitHub Copilot to help understand performance bottlenecks and optimize slow queries.
- **Improved Query Specification**: The query editor now supports `projection`, `sort`, `skip`, and `limit` parameters, in addition to `filter`. Autocompletion is also enabled for `projection` and `sort` fields.
- **Index Management from the Tree View**: Users can now `drop`, `hide`, and `unhide` indexes directly from the context menu in the Connections View.
- **Azure Cosmos DB for MongoDB (vCore)** is now **Azure DocumentDB**: Renamed the service in the UI and in the documentation.

### Fixes

- **UI Element Visibility**: Fixed issues where the autocomplete list in the query editor and tooltips in tree/table views could be hidden by other UI elements.

## 0.5.2

### New Features & Improvements

- **Updated Migration API for Integrations**: This release introduces API versioning for the DocumentDB extension API and adds support for a new, more robust v0.3.0 API. The changes update documentation, interfaces, and implementation to reflect the new API version, including stricter provider registration and context validation. The migration provider workflow and usage examples have been clarified, and deprecated API versions are documented. Additional improvements include dependency updates, better credential handling, and minor localization and client registration changes. [#321](https://github.com/microsoft/vscode-documentdb/issues/321), [#322](https://github.com/microsoft/vscode-documentdb/pull/322)

## 0.5.1

### Fixes

- **Connection String Parsing**: Resolved an issue where connection strings containing special characters (e.g., `@`) in query parameters, such as those from Azure Cosmos DB (`appName=@myaccount@`), would fail to parse. The connection string parser now properly sanitizes query parameters before parsing, ensuring reliable connections. [#314](https://github.com/microsoft/vscode-documentdb/issues/314), [#316](https://github.com/microsoft/vscode-documentdb/pull/316)

## 0.5.0

### New Features & Improvements

- **Enhanced Microsoft Entra ID Support**: Overhauled Microsoft Entra ID integration for Azure Cosmos DB for MongoDB (vCore) to fully support multi-account and multi-tenant environments, enabling uninterrupted workflows for developers working across different organizations. This includes multi-account management and multi-tenant filtering. [#277](https://github.com/microsoft/vscode-documentdb/pull/277), [#285](https://github.com/microsoft/vscode-documentdb/issues/285), [#284](https://github.com/microsoft/vscode-documentdb/issues/284), [#265](https://github.com/microsoft/vscode-documentdb/issues/265), [#243](https://github.com/microsoft/vscode-documentdb/issues/243)
- **New "Help and Feedback" View**: Added a new view to the extension sidebar, providing a central place to access documentation, see the changelog, report issues, and request features. [#289](https://github.com/microsoft/vscode-documentdb/pull/289)

### Fixes

- **Password Re-entry on Shell Launch**: Fixed a regression where users with saved credentials were still prompted for a password when launching the shell. [#285](https://github.com/microsoft/vscode-documentdb/issues/285)
- **Tenant Information in Service Discovery**: Resolved an issue where the extension would fail to respect the tenant context when interacting with Azure resources from a non-default tenant. [#276](https://github.com/microsoft/vscode-documentdb/issues/276)
- **Connection Authentication Update**: Corrected a failure that occurred when updating a connection's authentication method from Entra ID to a username/password. [#284](https://github.com/microsoft/vscode-documentdb/issues/284)

## 0.4.1

### Improvement

- **Walkthrough Welcome Screen & Sidebar Icon Discovery**: The walkthrough welcome screen behavior has been updated to help users notice the updated extension icon in the VS Code sidebar. This change highlights the new branding so users can find the extension more easily from the environment they already use. [#253](https://github.com/microsoft/vscode-documentdb/pull/253)

## 0.4.0

### New Features & Improvements

- **Deep Azure Integration**: Introduces deep integration with the Azure Resources extension, providing a unified experience for discovering and managing Azure Cosmos DB for MongoDB (RU and vCore) resources directly within the Azure view. [#58](https://github.com/microsoft/vscode-documentdb/issues/58)
- **Service Discovery for MongoDB (RU)**: Adds a new service discovery provider for Azure Cosmos DB for MongoDB (RU) resources, enabling effortless connection and authentication through the Discovery View. [#244](https://github.com/microsoft/vscode-documentdb/issues/244)
- **Official DocumentDB Logo**: Updated the extension's icon and branding to use the official DocumentDB logo for better brand recognition and consistency. [#246](https://github.com/microsoft/vscode-documentdb/pull/246)

### Fixes

- **Connection String Password Support**: Restored support for passwords when creating new connections using a connection string, fixing a regression that affected certain configurations. [#247](https://github.com/microsoft/vscode-documentdb/pull/247)
- **Improved Debugging Information**: Enhanced internal error handling for `nonNull` checks to include file context, making it easier to diagnose and triage issues. [#236](https://github.com/microsoft/vscode-documentdb/pull/236)

## 0.3.1

### Fixes

- **Tree View Stability**: Improved the stability of the Connections View when adding or removing databases and collections. This change prevents internal warnings that could occur when displaying temporary items in the tree. [#233](https://github.com/microsoft/vscode-documentdb/pull/233)

## 0.3.0

### New Features & Improvements

- **Entra ID Authentication for Azure Cosmos DB for MongoDB (vCore)**: Added support for Microsoft Entra ID (formerly Azure AD) as an authentication method. This allows for secure, passwordless connections and is integrated into the service discovery and connection workflows. [#123](https://github.com/microsoft/vscode-documentdb/issues/123)

## 0.2.4

### New Features & Improvements

- **UUID Query Support**: Enabled querying for documents using UUIDs in MongoDB clusters, addressing a key workflow limitation for users with UUID-based identifiers. [#172](https://github.com/microsoft/vscode-documentdb/issues/172)

### Fixes

- **Azure Discovery Update**: Migrated to the new `@azure/arm-mongocluster` package for improved Azure vCore/DocumentDB discovery. [#194](https://github.com/microsoft/vscode-documentdb/issues/194)
- **Development Tooling**: Updated build pipelines to support extension signing, preparing for automated releases to the VS Code Marketplace. [#163](https://github.com/microsoft/vscode-documentdb/issues/163)

## 0.2.3

### New Features & Improvements

- **Connection Focus Enhancement**: Newly created connections are automatically selected and focused in the Connections View. If a connection already exists, the existing one is highlighted for better user awareness. [#122](https://github.com/microsoft/vscode-documentdb/issues/122)

### Fixes

- **JSON Schema Stability**: Improved JSON schema handling in the "Collection View" to prevent worker errors during rapid refresh operations. [#202](https://github.com/microsoft/vscode-documentdb/pull/202)
- **Complex Password Handling**: Improved connection string parsing and URL handler to properly support complex passwords with special characters. [#190](https://github.com/microsoft/vscode-documentdb/issues/190)
- **Dependency Updates**: Updated and removed obsolete dependencies to improve security and performance. [#167](https://github.com/microsoft/vscode-documentdb/issues/167)
- **Development Tooling**: Modernized ESLint, Prettier, and TypeScript configurations with updated dependencies and ES2023 target support. [#168](https://github.com/microsoft/vscode-documentdb/issues/168)

## 0.2.2

### New Features & Improvements

- **Data Migration Preview Support**: Introduced a new, experimental migration framework supporting extensible provider-based migrations. Enables advanced data movement scenarios across environments. Early adopters can join via GitHub. [#161](https://github.com/microsoft/vscode-documentdb/pull/161)
- **Connection URL Handling**: Added support for deep linking into the extension via `vscode://` URLs, allowing pre-configured database connections and navigation to specific collections. [#148](https://github.com/microsoft/vscode-documentdb/issues/148)
- **Import Performance Boost**: Imports are now buffered for significantly faster document loading. This greatly improves performance, especially for large datasets. _(Note: Currently disabled for Azure Cosmos DB for MongoDB (RU) until resource limit detection is refined.)_ [#130](https://github.com/microsoft/vscode-documentdb/issues/130)

### Fixes

- **Connection String Duplication**: Users are now notified if they attempt to add a connection string that already exists. [#88](https://github.com/microsoft/vscode-documentdb/issues/88)
- **Service Discovery UX**: Improved guidance after login in Azure Service Discovery — users now receive clear feedback and prompts following authentication. [#91](https://github.com/microsoft/vscode-documentdb/issues/91)
- **Challenge Dialog on macOS**: Fixed an issue where both default and active buttons were visually marked during confirmation dialogs, potentially leading to accidental confirmations. [#128](https://github.com/microsoft/vscode-documentdb/issues/128)
- **VM Discovery Port Customization**: Users can now specify a custom port when connecting via Azure VM discovery. [#85](https://github.com/microsoft/vscode-documentdb/issues/85)
- **Context Menu Cleanup**: Disabled default Cut/Copy/Paste options in table and tree views where those actions are not applicable. [#81](https://github.com/microsoft/vscode-documentdb/issues/81)
- **Language Server Conflict**: Resolved duplicate CodeLens actions caused by conflict with Azure Databases extension. [#109](https://github.com/microsoft/vscode-documentdb/issues/109)

## 0.2.1

### Fixes

- Fixed inconsistent icons between Connections and Discovery Views. [#84](https://github.com/ms/vscode-documentdb/issues/84)
- Updated Extension Output Console to use standard naming conventions. [#80](https://github.com/ms/vscode-documentdb/issues/80)
- Added missing hover labels for UI buttons. [#90](https://github.com/ms/vscode-documentdb/issues/90)
- Improved shell password handling for PowerShell and added detection for other terminal options. [#106](https://github.com/ms/vscode-documentdb/issues/106)

## 0.2.0 - First Public Preview Release

- Support for DocumentDB and MongoDB databases.
- Universal DoumentDB and MongoDB connectivity using connection strings.
- Built in Service Discovery with an extensible API:
  - Support for Azure Cosmos DB for MongoDB (vCore)
  - Support for Virtual Machines on Azure with a user-specified `tag`

- UI for executing find queries, with table, tree, and JSON views.
- UI for creating, viewing, and editing documents in a separate tab.
- Import and Export capability: JSON format
- Query playground support for executing queries and managing databases.
