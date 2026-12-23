---
feature: cli-sharing
kind: decisions
status: active
created: 2026-12-23
---

# Share with Agents and Terminals — Decisions

> Why the extension starts the CLI instead of doing the work itself, and what was left out.

| #    | Decision                                                      | Status   | Date       | PR  |
| ---- | ------------------------------------------------------------- | -------- | ---------- | --- |
| 0001 | Start the CLI the person installed, do not bundle one         | Proposed | 2026-12-23 | —   |
| 0002 | The setting is machine-scoped, and empty means hidden         | Proposed | 2026-12-23 | —   |
| 0003 | Approval happens in the CLI, not in a VS Code dialog          | Proposed | 2026-12-23 | —   |
| 0004 | A share ends with the connection, edit or window it came from | Proposed | 2026-12-23 | —   |
| 0005 | Unknown connection string options stop the share              | Proposed | 2026-12-23 | —   |
| 0006 | On Windows, a `.cjs` path needs `node` in terminals           | Proposed | 2026-12-23 | —   |

**Status vocabulary** (closed set of seven):

`Proposed` · `Open` · `Accepted` · `Accepted (modified)` · `Deferred` · `Superseded by D#` ·
`Rejected`

---

## 0001 — Start the CLI the person installed, do not bundle one

**Status:** Proposed · **Date:** 2026-12-23

The CLI has its own releases and is in preview. A path keeps the extension free of a second binary per
platform. Rejected: searching `PATH`, because the program receives a password and has to be one the person named.

## 0002 — The setting is machine-scoped, and empty means hidden

**Status:** Proposed · **Date:** 2026-12-23

A repository must not be able to name the program that receives a password, so workspace settings cannot
set it. Empty hides every entry, so nothing changes for people without the CLI.

## 0003 — Approval happens in the CLI, not in a VS Code dialog

**Status:** Proposed · **Date:** 2026-12-23

The CLI asks for the password before it lets a write through. An agent inside VS Code can press buttons and
run commands, but it does not know the password. Rejected: an Approve button in the notification.

## 0004 — A share ends with the connection, edit or window it came from

**Status:** Proposed · **Date:** 2026-12-23

A session that outlives what the person sees is easy to forget. Disconnect, an edit, removal and closing the
window all end it, and it has limits of its own. The extension does not touch sessions it did not start.

## 0005 — Unknown connection string options stop the share

**Status:** Proposed · **Date:** 2026-12-23

The address is an argument, which other programs of the same user can read. Options such as a key file password
or a session token are secrets, so only a list of plain options passes. Rejected: a list of known
secrets, which would let the next new one through.

## 0006 — On Windows, a `.cjs` path needs `node` in terminals

**Status:** Proposed · **Date:** 2026-12-23

VS Code's own Node.js runs the script in the background everywhere. In a Windows terminal it gets no keyboard
input, so the review could not ask for the password. The CLI program file does not have this limit.
