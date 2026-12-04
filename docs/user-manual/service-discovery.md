---
title: 'Service Discovery'
parent: 'Connecting to Databases'
nav_order: 4
has_toc: false
---

# Service Discovery in the DocumentDB extension for Visual Studio Code

The **DocumentDB extension for Visual Studio Code** is built with an open architecture. While the extension focuses on developer productivity (data exploration, running queries, and importing/exporting data), the core connectivity is centered around connection strings.

## How Service Discovery Works

A **Service Discovery plugin** is designed to understand a specific vendor environment. Its responsibilities include:

- **Authentication:** Handling the process of logging in or obtaining credentials for the target platform.
- **Navigation:** Guiding the user through the internal platform, systems, or APIs to locate relevant resources.
- **Discovery:** Identifying available database services or endpoints.
- **Connection Sharing:** Once discovery is complete, the plugin provides a connection string to the extension. From there, the extension manages the connection and enables you to work with your data.

<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="images/service-discovery-overview_dark.png"><img src="images/service-discovery-overview.png" alt="Three steps. 1: Sign in or add a source: sign in to Azure for Azure Cosmos DB for MongoDB (RU), Azure DocumentDB and Azure VMs (DocumentDB), add a kubeconfig for Kubernetes, or add Atlas credentials for MongoDB Atlas. 2: Browse the providers in the Service Discovery view down to a cluster. 3: Connect: the plugin provides a connection string, and you explore, query, import and export data." width="800" style="max-width:100%;height:auto;"></picture></p>

This approach allows you to connect to a variety of platforms without needing to manually gather connection details. The plugin handles the complexity of each environment, so you can focus on your development tasks.

## Available Service Discovery Plugins

Currently, the following service discovery plugins are available:

- **[Azure Cosmos DB for MongoDB (RU)](./service-discovery-azure-cosmosdb-for-mongodb-ru)**
- **[Azure DocumentDB](./service-discovery-azure-cosmosdb-for-mongodb-vcore)**
- **[Azure VMs (DocumentDB)](./service-discovery-azure-vms)**
- **[Kubernetes](./service-discovery-kubernetes)**
  - [Kubernetes getting started and test lab](./service-discovery-kubernetes-getting-started)
- **[MongoDB Atlas](./service-discovery-mongodb-atlas)**

See each plugin guide for provider-specific setup, filtering, credential handling, and troubleshooting steps.

All service discovery plugins are visible by default. If a provider is not relevant to your workflow, you can hide it from the Service Discovery tree and bring it back later with **Explore Providers...**.

## API and Extensibility

The Service Discovery API is under active development and refinement. At present, service providers are implemented directly within our repository. Once the API stabilizes, we plan to make it even easier to add new providers through a pluggable architecture.

If you are interested in contributing, now is a great time to get involved and help shape the direction of this feature.

## Get Involved

Would you like to add your own service discovery provider? Would you like to suggest a provider to be added? Do you have feedback or suggestions about the existing plugins?

We encourage you to [join the discussion board](https://github.com/microsoft/vscode-documentdb/discussions) and share your ideas or questions. Collaboration and feedback from developers like you are essential to making the extension more useful and adaptable to a wide range of environments.
