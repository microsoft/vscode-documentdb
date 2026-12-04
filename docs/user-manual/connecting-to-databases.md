---
title: 'Connecting to Databases'
parent: 'User Manual'
nav_order: 1
---

# Connecting to Databases

Use **Connections** in the DocumentDB sidebar to keep a named list of databases you work with.
If you don't have a connection string, you can [browse Azure Resources](./azure-resources),
find a cluster through [Service Discovery](./service-discovery), or
[start DocumentDB locally](./local-quick-start).

## Save a connection

1. In **Connections**, choose **New Connection…**, then **Connection String**. To save it inside
   an existing folder, right-click that folder and choose **New Connection…** instead.
2. Paste the database connection string (starting with `mongodb://` or `mongodb+srv://`).
   This is the address from your database provider, not a [link that opens VS Code](./how-to-construct-url).
3. If prompted, choose how to authenticate. Use **Username and Password** for a database user,
   **Microsoft Entra ID** for a supported Azure connection, or **No Authentication** for a server
   configured to allow it. The wizard can infer some choices from the connection string.
4. Expand the saved connection to browse its databases. Its initial name comes from the hosts;
   use **Rename Connection…** to give it a recognizable name. If the same hosts and sign-in
   details are already saved, the extension selects that entry instead of making a duplicate.

<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="images/authentication-methods_dark.png"><img src="images/authentication-methods.png" alt="Authentication picker with Microsoft Entra ID selected, followed by the choice to sign in with an account or a managed identity" width="800" style="max-width:100%;height:auto;"></picture></p>

With **Microsoft Entra ID**, use **Sign in with my account** for your own Azure identity. If
VS Code runs on an Azure VM, see [Connect with a Managed Identity](./connect-with-managed-identity)
to use the VM's identity instead. For Azure US Government, China, or a custom cloud, see
[Sovereign Clouds](./sovereign-clouds). Check [Trusted Servers](./entra-id-trusted-servers)
before trusting a custom service suffix.

## Organize saved connections in folders

For example, keep a production connection separate from your test clusters by choosing
**New Folder…** in the **Connections** toolbar and naming it `Production`. Right-click a folder
and choose **New Folder…** again to create a subfolder.

<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="images/connection-folders_dark.png"><img src="images/connection-folders.png" alt="The Demo Data folder's context menu showing New Folder, Rename Folder, Move to Folder and Delete Folder, with Production as a separate folder" width="800" style="max-width:100%;height:auto;"></picture></p>

- **Move:** Select one or more saved connections or folders, right-click the selection, and choose
  **Move to Folder…**. Pick a destination (or `/` for the top level) and confirm **Move**. This
  reorganizes the saved entries, not the databases. Local and regular connections stay in their
  respective areas; a folder cannot be moved into itself or one of its subfolders.
- **Rename:** Choose **Rename Folder…** or **Rename Connection…** from the item's menu. If a
  name conflicts at the destination, use another name or choose another folder.
- **Delete:** **Delete Folder…** also removes the saved connections and subfolders inside it.
  Move entries you want to keep before deleting the folder. This removes them from the extension;
  it does not delete the databases on the server.

## Recover from a failed connection

When expanding a cluster fails, a dialog explains the problem and the tree offers recovery actions.
The actions available depend on the connection and the failure:

1. **Update connection string…**, when offered, corrects the saved destination before you change credentials.
2. **Update credentials…**, when offered, lets you review the saved authentication.
3. **Diagnose connection…** opens [step-by-step connection diagnostics](./diagnose-connection).
4. **Open shell without authentication** opens a diagnostic Interactive Shell without using the
   failed saved login. The server can still reject database commands that require authentication.
5. **Retry** tries the connection again after you have corrected or investigated the problem.
   If Microsoft Entra sign-in is required, **Retry sign-in** replaces **Retry**.

These shorter labels apply to the recovery rows under a failed cluster;
context-menu and Command Palette titles can differ.

If a recovery action can no longer act on the original connection, refresh the tree and choose
the action available for the current connection. Actual sign-in and credential failures still
show their specific repair instructions.

The normal context-menu Shell still uses the connection's saved authentication. The diagnostic
Shell keeps local commands, methods, operators and history suggestions, but does not borrow
database, collection or field suggestions from an authenticated shared client. If the endpoint is
not available, the action explains that instead of retrying the saved authentication.

## Keep connections usable

The extension normally recovers from an expired Microsoft Entra ID token or an idle connection
without restarting VS Code. Silent recovery uses the account and tenant that established the
connection. It does not open a sign-in prompt from a background refresh.

<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="images/connection-outage-vs-disconnect_dark.png"><img src="images/connection-outage-vs-disconnect.png" alt="Two paths from an open Collection View, Document View or Cluster Dashboard tab. A temporary outage, when sign-in expires or the connection drops, is recovered silently with the same account and tenant; if sign-in can't renew, you select Retry sign-in or Sign in again and run the operation again, and the same tab stays live. A deliberate Disconnect asks whether to Close all or Keep open: closed tabs go away, kept tabs become read-only Session ended snapshots, and Reconnect starts a new session in which you open a fresh tab." width="800" style="max-width:100%;height:auto;"></picture></p>

If Microsoft sign-in can no longer be renewed, the tree offers **Retry sign-in**. The Interactive
Shell and Query Playground can instead offer **Sign in again**. Sign in with the identity originally
used for that connection. The old view is not moved to a different account. After the repair,
run the operation again in the same view when recovery was for the unchanged connection; failed
commands are not replayed automatically.

For example, if the connection drops during a document save, keep the draft open. After recovery,
check whether the change reached the server before saving again. There is no separate step to
unlock the tab.

## Disconnect and reconnect

Right-click a connected cluster and select **Disconnect** to end its live connections. If a copy,
export, or import is using the cluster, both the task and connection keep running. Select
**Disconnect** again after the task finishes or you stop it.

When open connection views exist and the setting `documentDB.connections.openTabsOnDisconnect` is
`ask`, the **Disconnect?** modal offers:

- **Close all**, which closes open connection views. Closing any editable Document View first
  asks whether to **Discard changes**, even if no edits have been reported. Read-only Document
  Views do not need this confirmation.
- **Keep open**, which retains a copyable snapshot but permanently prevents database operations in
  those views.
- **Cancel**, by closing the modal, which leaves the connection running.

This choice applies to Collection View, Document View, and Cluster Dashboard tabs. It does not close
the Interactive Shell terminal or the Query Playground file; Disconnect stops their database
workers.

<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="images/disconnect-effects_dark.png"><img src="images/disconnect-effects.png" alt="What Disconnect does: open Collection View, Document View and Cluster Dashboard tabs let you choose Close all or Keep open, with unsaved changes asking first; the Interactive Shell worker stops but the terminal and scrollback stay; the Query Playground worker stops, the file text stays and it shows Disconnected; a running copy, import or export blocks Disconnect and keeps running. The saved connection and its credentials are kept." width="800" style="max-width:100%;height:auto;"></picture></p>

The setting can use `closeAll` or `keepOpenDisabled` as a default instead of showing the choice each
time. It never bypasses the editable-document confirmation. **Disconnect** keeps the saved connection
and credentials. **Delete Connection…** uses the same task checks, tab choice and confirmation, but
also removes the saved connection and cached credentials. If deletion fails and the connection is
still listed, use **Reconnect** from the tree.

A retained Collection View, Document View, or Cluster Dashboard shows **Session ended**. Copy what
you need and open a new tab to resume database work:

- Use the **X** to dismiss the notice and inspect or copy the loaded contents. Database operations
  remain disabled.
- Select **Close view** to close the tab. A dirty Document View warns before closing.

Use the cluster's **Reconnect** action in the tree to start a new session, then open a fresh view.
Neither Reconnect nor same-account sign-in revives a retained view after an explicit Disconnect or
removal. This is different from an ordinary token, authentication or network recovery: those do not
turn a live view into a read-only snapshot.

Disconnect stops the connection's Shell and Playground workers, but keeps terminal scrollback and
Playground file text. The Playground shows **Disconnected** and remembers its selected connection.
Deleting that connection clears the selection instead; use **Connect** in the Playground to select
another database. Neither action reruns interrupted commands or scripts.

## After changing connection details

**Update Credentials…** and **Update Connection String…** cannot edit a live connection. When it
is connected, choose **Disconnect and update**. The extension performs the ordinary Disconnect
flow first, including its task checks, tab choice and editable-document confirmation. When you select
**Disconnect and update**, that command waits for its Disconnect to finish before opening the
wizard. Cancelling the flow, a task conflict or a Disconnect failure in that command prevents the edit.

If you keep tabs during that Disconnect, database operations remain disabled in those tabs, even
after a later reconnect with the same account. Loaded contents remain available for copying, and you
can still edit local query text in Collection View after dismissing the notice. Open fresh views
from the tree to use the updated settings. A cancelled edit leaves the connection disconnected
but does not partially save settings.

## Inspect local sessions

To see what the extension is holding open, use the Command Palette:

- **DocumentDB Developer: Show Connection Client Sessions** opens a snapshot in the **DocumentDB**
  output channel. It includes client state, pending connections and the last Entra token's declared
  expiry when available. It is not a count of network sockets.
- **DocumentDB Developer: Show Shell and Playground Sessions** reports those sessions separately,
  including whether their workers are running. Review identifying details before sharing output.

These commands report local state; they do not reconnect or test the server. To find out where
a connection fails, use [Diagnose a Connection](./diagnose-connection) instead.
