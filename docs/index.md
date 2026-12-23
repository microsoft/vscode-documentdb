---
title: 'Overview'
nav_order: 1
---

# DocumentDB extension for Visual Studio Code

[Install from Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=ms-azuretools.vscode-documentdb) · [Join the Discussion Board](https://github.com/microsoft/vscode-documentdb/discussions) · [Report Issues](https://github.com/microsoft/vscode-documentdb/issues)

---

**A powerful, open-source DocumentDB and MongoDB GUI for everyone.**

The **DocumentDB extension for Visual Studio Code** helps you browse, manage, and query **DocumentDB** and **MongoDB** databases across any cloud, hybrid, or local environment.

<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="./vscode-documentdb-hero-screenshot_dark.png"><img src="./vscode-documentdb-hero-screenshot.png" alt="DocumentDB with a Collection View and auto-completion" width="800" style="max-width:100%;height:auto;"></picture></p>

## Features

### Universal DocumentDB and MongoDB Support

Connect to any MongoDB or DocumentDB instance: cloud, hybrid cloud, on-premises, or a local machine.

- **Flexible Connections:** Use a connection string or browse your cloud providers.
- **Cross-Platform Service Discovery:** Connect to DocumentDB and MongoDB instances hosted with your provider.
- **Wide Compatibility:** Full support for all DocumentDB and MongoDB databases.

### Developer-Centric Experience

The extension focuses on providing developer productivity features with minimal setup.

- **Query Your Data, Your Way**: Three integrated query surfaces: the visual **Collection View** with context-aware autocompletion, the file-based **Query Playground** for JavaScript scripts, and the built-in **Interactive Shell** for ad-hoc exploration. All three share schema awareness and are linked with navigation actions.
- **Multiple Data Views**: Inspect collections using **Table**, **Tree**, or **JSON** layouts, with built-in pagination.
- **Document Management**: Create, edit, and delete documents directly from VS Code.
- **Data Import/Export**: Quickly import JSON files or export documents, query results, or collections.
- **Query Insights**: Analyze query performance with explain plans, static analysis badges, and AI-powered index recommendations.

### Open Development

We believe in building in the open. All development, roadmap planning, and feature discussions happen publicly on GitHub.
Your feedback, contributions, and ideas shape the future of the extension.

To report a specific problem or request an improvement, run **DocumentDB: Give Feedback** in
the Command Palette and choose **Report a bug** or **Suggest a feature**. Each opens a new GitHub
issue with the appropriate label preselected, without answering or dismissing the survey.

## User Manual

The User Manual provides guidance on using the extension. It contains detailed documentation for specific features and concepts. These documents provide additional context and examples for features you encounter while using the extension:

### Connecting to Databases

- [Save a connection and organize it in folders](./user-manual/connecting-to-databases#save-a-connection)
- [Browse databases in the Azure Resources view](./user-manual/azure-resources)
- [Recover a connection, disconnect, or reopen a session](./user-manual/connecting-to-databases#keep-connections-usable)
- [Connecting with a URL](./user-manual/how-to-construct-url)
- [Connect with a Managed Identity](./user-manual/connect-with-managed-identity)
- [Troubleshoot SRV DNS Lookups (`querySrv EBADRESP`)](./user-manual/troubleshooting-srv-dns)
- [Diagnose a Connection](./user-manual/diagnose-connection)
- [Share a Connection with Agents and Terminals (Preview)](./user-manual/share-with-agents-and-terminals)
- [Service Discovery](./user-manual/service-discovery)
  - [Azure DocumentDB](./user-manual/service-discovery-azure-cosmosdb-for-mongodb-vcore)
  - [Azure Cosmos DB for MongoDB (RU)](./user-manual/service-discovery-azure-cosmosdb-for-mongodb-ru)
  - [Azure VMs (DocumentDB)](./user-manual/service-discovery-azure-vms)
  - [Kubernetes](./user-manual/service-discovery-kubernetes)
    - [Kubernetes getting started and test lab](./user-manual/service-discovery-kubernetes-getting-started)
  - [MongoDB Atlas](./user-manual/service-discovery-mongodb-atlas)
  - [Managing Azure Subscriptions](./user-manual/managing-azure-discovery)
- [Connecting to Local Instances](./user-manual/local-connection)
  - [Set up DocumentDB Local](./user-manual/local-quick-start)
  - [Azure Cosmos DB for MongoDB (RU) Emulator](./user-manual/local-connection-mongodb-ru)
  - [DocumentDB Local](./user-manual/local-connection-documentdb-local)

### Data Management

- [Browse databases and diagnose a connection in Cluster Dashboard](./user-manual/cluster-dashboard)
- [Manage Indexes in Collection View](./user-manual/collection-view-index-management)
- [Data Migrations (Experimental)](./user-manual/data-migrations)
- [Copy and Paste Collections](./user-manual/copy-and-paste.md)
- [Copy Connection String](./user-manual/copy-connection-string)

### Querying

- [Collection View: Querying](./user-manual/collection-view-querying)
- [Query Playground](./user-manual/query-playground)
- [Interactive Shell](./user-manual/interactive-shell)
- [How It Works Behind the Scenes](./user-manual/query-runtime)

### AI Features

- [AI Performance Insights: Model and Billing](./user-manual/ai-utility-model)

### Accessibility

- [Keyboard navigation, screen-reader feedback, contrast and motion settings](./user-manual/accessibility)

## Release Notes

Explore the history of updates and improvements to the extension. Each release brings new features, enhancements, and fixes to improve your experience.

- [1.2](./release-notes/1.2)
- [1.1](./release-notes/1.1)
- [1.0](./release-notes/1.0), [1.0.1](./release-notes/1.0#patch-release-v101), [1.0.2](./release-notes/1.0#patch-release-v102)
- [0.11](./release-notes/0.11), [0.11.1](./release-notes/0.11#patch-release-v0111), [0.11.2](./release-notes/0.11#patch-release-v0112)
- [0.10](./release-notes/0.10), [0.10.1](./release-notes/0.10#patch-release-v0101), [0.10.2](./release-notes/0.10#patch-release-v0102)
- [0.9](./release-notes/0.9), [0.9.1](./release-notes/0.9#patch-release-v091), [0.9.2](./release-notes/0.9#patch-release-v092)
- [0.8](./release-notes/0.8), [0.8.1](./release-notes/0.8#patch-release-v081)
- [0.7](./release-notes/0.7), [0.7.2](./release-notes/0.7#patch-release-v072), [0.7.3](./release-notes/0.7#patch-release-v073), [0.7.4](./release-notes/0.7#patch-release-v074)
- [0.6](./release-notes/0.6), [0.6.1](./release-notes/0.6#patch-release-v061), [0.6.2](./release-notes/0.6#patch-release-v062), [0.6.3](./release-notes/0.6#patch-release-v063)
- [0.5](./release-notes/0.5), [0.5.1](./release-notes/0.5#patch-release-v051), [0.5.2](./release-notes/0.5#patch-release-v052)
- [0.4](./release-notes/0.4), [0.4.1](./release-notes/0.4#patch-release-v041)
- [0.3](./release-notes/0.3), [0.3.1](./release-notes/0.3#patch-release-v031)
- [0.2.4](./release-notes/0.2.4)
- [0.2.3](./release-notes/0.2.3)
- [0.2.2](./release-notes/0.2.2)
- [0.2.1](./release-notes/0.2.1)
