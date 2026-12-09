---
title: 'Cluster Dashboard'
parent: 'Data Management'
nav_order: 5
---

# Cluster Dashboard

Use the **Cluster Dashboard** to answer questions like “Which database uses the most disk space?”
and “Which collections account for its index size?” Start with the cluster totals, compare the
databases underneath, then open a collection to inspect its documents or indexes.

<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="images/cluster-dashboard_dark.png"><img src="images/cluster-dashboard.png" alt="Contoso Production dashboard showing 2.18 TB of storage across five databases. The telemetry row has the largest size on disk and index size." width="800" style="max-width:100%;height:auto;"></picture></p>

## Open the dashboard

Right-click a cluster in the tree and choose **Cluster Dashboard**. By default, expanding a
cluster to connect also opens its dashboard. To open it only on demand, clear **Show dashboard
when connecting** in the footer, or turn off `documentDB.userInterface.showDashboardOnConnect`
in VS Code Settings.

## Check which cluster you're looking at

The header shows the connection name, status and most recent ping round-trip time. In the example
above, **Connected · 18 ms** means the server answered a ping in 18 milliseconds, not that a
query took 18 milliseconds. The dashboard checks connectivity while visible; it doesn't track
running queries.

The remaining facts depend on what the server and cloud provider report. The **DocumentDB** and
**API** versions can differ: one describes the database engine and the other its API compatibility.
You may also see server uptime, a **Read-only connection** badge, or the Azure region, compute
tier and high-availability setting. A missing high-availability badge does not mean HA is disabled.

## Read the summary cards

Look at **Scope** above the cards. **All databases** covers user databases visible to the
connection, excluding `admin`, `local` and `config`. Open a database and the cards describe
that database instead. Filtering rows by name does not change the cards' scope.

| Card                        | How to read it                                                                                                                              |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| **Storage Used**            | The reported size on disk. The **2.18 TB** in the example is storage used, not provisioned disk capacity or space remaining.                |
| **Documents**               | An approximate count from server metadata. **3.4B** means about 3.4 billion documents; the dashboard does not count them one by one.        |
| **Databases / Collections** | **5 / 47** means five user databases containing 47 collections between them. Inside one database, the card shows only its collection count. |
| **Indexes / Size**          | **124 / 275 GB** means 124 indexes occupying 275 GB in total. It measures their footprint, not how often they're used.                      |

## Find the collection behind a large number

1. In **Databases**, select **Size on disk** to sort; select it again to reverse the order. In
   the example, `telemetry` uses **720 GB** on disk and has **95 GB** of indexes. **Data** is the
   logical size of the documents, which can differ from their size on disk.
2. Select the `telemetry` row or its **Show collections** button. Sort by **Index size** to find
   the collection with the largest index footprint. The bars compare rows within each column:
   a full bar means _largest visible row_, not _disk full_. Use **Filter collections…** to
   narrow the list by name.
3. Select a collection to [browse its documents](./collection-view-querying), or choose
   [**Manage Indexes**](./collection-view-index-management) from its row menu to inspect individual
   indexes and their reported usage. To compare another database, use the **Databases** breadcrumb,
   **Back to Databases** in the footer, or your mouse's Back button.

### When a figure is missing

The inventory is a snapshot. The footer shows when it was updated; **Refresh** rereads the storage
figures and the list you're viewing. **N/A** means the server didn't report a figure, not zero.
In the collections list, **View** in the size column means a database view with no storage of
its own.

The dashboard inspects up to 20 user databases and up to 100 collections in the database you open.
It tells you when entries are omitted or statistics could not be read. In that case, don't treat
the reported sums as complete totals: **≥** on **Storage Used** means _at least this much_.
If the list itself couldn't be read, use **Retry** rather than assuming the database is empty.

## Work from the dashboard

- **Create or delete:** Choose **New Database** at the cluster level or **New Collection** inside
  a database. To delete one, open that row's **More actions** menu and choose **Delete Database**
  or **Delete Collection**. Check the name in the confirmation before proceeding.
- **Run a query:** **Open Shell** on the toolbar opens the [Interactive Shell](./interactive-shell)
  in the database you're viewing, or in `test` from the database list. Use a row's context menu to
  open a shell or a [Query Playground](./query-playground) for that database or collection.
- **Move data:** A collection's menu offers **Import Documents**, **Export Documents** and
  **Copy Collection**. To [paste a copied collection](./copy-and-paste), use the destination
  database in the tree, not the dashboard. For a provider-based migration, choose
  [**Data Migration…**](./data-migrations) from the cluster toolbar's ellipsis menu.
- **Use the connection elsewhere:** [**Copy Connection String**](./copy-connection-string) is on
  the cluster toolbar. In a narrow tab, look in **More cluster actions** (the ellipsis).

## Diagnose the connection or inspect server details

To find out why a connection fails, select **Connection Diagnostics** on the toolbar, or under
**More cluster actions** in a narrow tab. This opens [step-by-step checks](./diagnose-connection) for the
dashboard's connection, not whichever cluster is selected in the tree.

Choose **Show details** to inspect the hosts, storage engines, topology and connection mode when
available. For an Azure resource, the details can also include the resource group, subscription,
shard count, provisioned storage and replication role. Use the copy button beside a host list or
subscription ID if you need that value elsewhere.

If you need the underlying server replies, choose **View Raw Diagnostics**. This produces a
point-in-time report, not a connection test. Review database names, collection names and server
addresses before sharing it.

If you [disconnect and keep the dashboard open](./connecting-to-databases#disconnect-and-reconnect),
dismiss **Session ended** to inspect the loaded inventory. You can still open separate connection
diagnostics if the connection is available, but this does not reactivate the dashboard. Reconnect
from the tree and open a fresh dashboard for live data.
