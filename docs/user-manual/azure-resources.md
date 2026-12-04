---
title: 'Browse the Azure Resources View'
parent: 'Connecting to Databases'
nav_order: 8
---

# Browse databases in the Azure Resources view

If you already use the **Azure** sidebar in VS Code, you can open a database from the same
subscription tree you use for App Services or storage accounts. The
[Azure Resources extension](https://marketplace.visualstudio.com/items?itemName=ms-azuretools.vscode-azureresourcegroups)
lists the resources; the DocumentDB extension for Visual Studio Code lets you expand **Azure
DocumentDB** clusters and **Azure Cosmos DB for MongoDB (RU)** accounts and work with their data.
You don't need to copy a connection string or save a separate connection first.

## Open a collection from Azure

1. Enable both extensions, open **Azure** in the Activity Bar, and sign in to the Azure account
   that can see the resource. In **Resources**, expand its subscription.
2. Find your cluster or RU account. With resources grouped by type, expand **Azure DocumentDB**
   or **Azure Cosmos DB for MongoDB (RU)**. If you group by resource group, open the group that
   contains the database resource instead.
3. Expand the cluster or account, then the database. Follow any database authentication prompts:
   being able to see an Azure resource does not by itself grant access to its documents.
4. On a collection, choose [**Open Collection View**](./collection-view-querying) to browse it.
   The collection's inline buttons also open a [Query Playground](./query-playground) or an
   [Interactive Shell](./interactive-shell) for that collection.

<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="images/azure-resources_dark.png"><img src="images/azure-resources.png" alt="Azure Resources tree grouped by resource type, with the RU accounts and vCore clusters highlighted under a subscription" width="800" style="max-width:100%;height:auto;"></picture></p>

The screenshot uses the former name **Azure Cosmos DB for MongoDB (vCore)** for **Azure DocumentDB**.
The **RU** group is a separate resource type.

## Save the connection or troubleshoot access

- To keep the cluster alongside non-Azure connections, use the save icon on the cluster or
  account row (**Add To Connections In The "DocumentDB View"**). You can then
  [rename it or move it into a folder](./connecting-to-databases#organize-saved-connections-in-folders).
- If the **resource is missing**, check the Azure account, tenant, and selected subscriptions
  in the Azure view. If the resource appears but the **database won't open**, right-click the
  cluster or account and choose [**Diagnose Connection…**](./diagnose-connection).
- To browse by database provider instead of by Azure subscription, use
  [Service Discovery](./service-discovery) in the DocumentDB sidebar. It also covers databases
  on [Azure VMs](./service-discovery-azure-vms), Kubernetes and Atlas.
