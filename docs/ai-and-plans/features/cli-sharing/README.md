---
feature: cli-sharing
kind: notes
status: active
created: 2026-12-23
verified: 2026-12-23
code:
  - src/services/cliSharing/**
  - src/commands/cliSharing/**
  - src/tree/connections-view/cliSharingPresentation.ts
---

# Share with Agents and Terminals

**Status:** preview, off until `documentDB.cli.path` is set · **Verified:** 2026-12-23

> One action on a saved connection opens a DocumentDB CLI session with read access. AI agents and
> terminals then use the database without the password, and each change waits for the person.

Without it, a person who wants an agent to look at a database copies the connection string, with the
password, into a terminal or a chat. The extension already holds that password. It hands it once to
the CLI, which keeps the session, answers reads and holds every write until it is approved.

## Code map

- `src/services/cliSharing/cliProtocol.ts`: the CLI arguments and JSON replies, checked with zod. Pure.
- `src/services/cliSharing/cliProgram.ts`: finds the program from the setting and runs it without a shell.
- `src/services/cliSharing/shareTarget.ts`: saved connection to sign-in input, or the reason it cannot be shared.
- `src/services/cliSharing/CliSharingService.ts`: the shares of this window, by `clusterId`. Knows nothing of VS Code.
- `src/services/cliSharing/shareTexts.ts`, `terminalCli.ts`: the agent prompt and command lines for terminals.
- `src/commands/cliSharing/**`: menu commands, messages, terminals and telemetry.
- `src/tree/connections-view/cliSharingPresentation.ts`: row text and menu tags.
- `src/documentdb/connectionTeardown.ts`, `src/commands/disconnect/disconnect.ts`: a share counts as a live connection.

## Architecture

```mermaid
flowchart LR
    menu[Connection menu] --> service[CliSharingService]
    service -- "start: password on stdin" --> cli[DocumentDB CLI session]
    service -- "list, every 2 to 5 s" --> cli
    service -- events --> ui[Row text and messages]
    ui -- "share allow <id>" --> terminal[Review in a terminal]
    terminal --> cli
    agent[Agent or terminal] --> cli
```

- **The password** goes from secret storage to the stdin of `share start`. It is never in arguments,
  environment, logs, telemetry or messages, and only goes to a program that first answered like the CLI.
- **A share is registered before the saved connection is read.** An edit or disconnect that comes later
  ends the new session, and one that came earlier is what the start reads.
- **Every way to end a connection ends the share**, because they all pass `commitTeardown`.
- **Approval stays in the CLI.** The extension says that a write waits and opens the CLI's own review.
- **The session list is polled**, and each poll starts a process. It runs every 2 s while the session is used or a
  write waits, and every 5 s after a quiet minute. It does not extend the idle time of the session.
- **A window can close while a start still runs.** The CLI finishes without VS Code, so a small detached process
  repeats the stop until the session is gone.
- **A failed stop keeps the share.** Until it is stopped, ends or the window reloads, the connection counts as in use
  and an edit is not saved.

## Timeline

| Date       | What                                                |
| ---------- | --------------------------------------------------- |
| 2026-12-23 | First version, tried on Windows with a local server |

## Decisions

See [decisions.md](./decisions.md).

## Open gaps

- Tried on Windows only. The macOS and Linux paths have unit tests but were not run in VS Code.
- With a `.cjs` path, Windows terminals need `node` on `PATH`, and PowerShell must allow local scripts.
- The CLI is not publicly available yet, so the manual has no download link or minimum version.
- A share is known only to the window that started it. Editing or removing the connection in a second window does not end it.
- One poll of the CLI program took about 0.5 s of processor time on Windows, for each shared connection.
- At the default width the row cuts off "shared: 1 change waiting". The tooltip has the full text.
- VS Code cannot withdraw a message, so one about a decided change stays in the notification list.
- A window that crashes leaves its session open until it has been idle for 30 minutes. There is no clean-up at the next start.
- Not covered: Microsoft Entra ID, managed identity, no authentication, Discovery and Azure views, and the instance under **Your own DocumentDB**.
