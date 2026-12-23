---
title: 'Share with Agents and Terminals'
parent: 'Connecting to Databases'
nav_order: 8
---

# Share a Connection with Agents and Terminals (Preview)

The DocumentDB extension for Visual Studio Code can share a saved connection with AI agents and terminals
on your computer. They read the database through the DocumentDB CLI and never get the password. Each change
waits until you approve it.

> This feature is a preview. It needs the DocumentDB CLI, which is also in preview and not publicly available yet.
> Without it, the menu entries stay hidden.

**Table of Contents**

- [Set up](#set-up)
- [Share a connection](#share-a-connection)
- [Give it to an agent](#give-it-to-an-agent)
- [Use it in a terminal](#use-it-in-a-terminal)
- [Review a change](#review-a-change)
- [Stop sharing](#stop-sharing)
- [What is not supported](#what-is-not-supported)

## Set up

Set `documentDB.cli.path` in your user settings to the full path of the DocumentDB CLI, for example
`C:\Tools\documentdb.exe` or `/usr/local/bin/documentdb`. The menu entries appear when the setting has a value.
The CLI receives the password of each connection you share, so use only a program you trust. Workspace settings
cannot change this path.

## Share a connection

1. In the **Connections** view, right-click a saved connection that has a user name and password.
2. Select **Share with Agents and Terminals…**.
3. Read what is shared, then select **Start Sharing**.

The row shows **shared**. You do not need to expand the connection first.

Programs that run as you on this computer can now read everything that user can read on that server. What an
agent reads may go to its AI provider.

## Give it to an agent

Right-click the shared connection and select **Copy Prompt for Agent**. Paste it into your agent and write your
task at the end. The prompt has no password in it.

## Use it in a terminal

Select **Open Terminal for This Connection**. In that terminal, `documentdb` uses the shared connection:

```shell
documentdb ls shop
documentdb find shop.orders '{"status":"late"}'
```

In Windows PowerShell 5.1, write `\"` for each double quote inside the JSON, or use PowerShell 7.

If you change data here, the command stops and says that it needs approval. [Review the change](#review-a-change),
then run the same command again with the `--request` option that the reply shows.

## Review a change

When an agent or terminal wants to change data, VS Code shows a message and the row shows
**1 change waiting**. Nothing has changed yet.

- **Review in Terminal** opens the review of that change in the DocumentDB CLI, in an editor tab.
- **Show Change** opens the change as read-only JSON.

If you close the message, use **Review Waiting Change…** in the connection menu.

The review lets you allow this one change, allow more, or deny it. To allow something, enter the password of the
database user. After you approve, a waiting agent makes the change at once. In a terminal, run the same command
again with `--request`.

If you allow more than one change, **every** agent and terminal can make such changes without asking until sharing
ends. The row then shows **writes allowed**. To take that back, stop sharing and share again.

## Stop sharing

Select **Stop Sharing**. Sharing also ends when you disconnect, edit or remove the connection, or close the
VS Code window. It ends by itself after 30 minutes without use, or after 8 hours.

If the same connection is open in a second VS Code window, stop sharing in the window that started it. A change made
to the connection in the other window does not end sharing.

## What is not supported

- Microsoft Entra ID, managed identity and connections without authentication
- Connections through a Kubernetes port forward
- Connections in the Discovery and Azure views, and the instance under **Your own DocumentDB**
- Connection strings with options that hold a secret, such as a key file password

On Windows, if the path is a `.cjs` file, terminals also need `node` on `PATH`.
