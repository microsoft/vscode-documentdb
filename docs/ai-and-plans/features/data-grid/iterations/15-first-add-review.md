---
feature: data-grid
kind: review
status: active
---

# First Add save review

[Issue #1153](https://github.com/microsoft/vscode-documentdb/issues/1153) follows the [earlier review of duplicate IDs](./08-copilot-pr-review-triage.md). OpenAI Codex assisted with this initial assessment.

## High severity — replacing a document on Add

The Add tab preallocates an ID for retry. Comparing a supplied ID with this placeholder through the Edit path can prompt for replacement. A first Add should instead perform one insert. The router now branches before the conflict lookup. MongoDB enforces uniqueness atomically and reports E11000 to the existing error handler. Changing an ID on Edit still uses the existing confirmation.

## High severity — explicit null identity

The Node driver normally generates an ObjectId for a null ID. The client supplies the exact ID and uses forceServerObjectId to prevent that substitution. A local MongoDB 8.2.7 run checked null, zero, false, an empty string, a nonempty string, an ObjectId and a generated ID. For each case the duplicate failed with E11000, the original field was unchanged, and a later update succeeded.

## Medium severity — delayed or missing acknowledgment

Only a successful response sets the saved identity. A late success still transitions the tab to Edit behavior while retaining newer editor content. A lost response leaves the tab in Add mode with its preallocated ID. A retry can therefore report a duplicate instead of silently replacing an already inserted document.

## Pending

Copilot review, independent model review, author decisions and interactive extension verification are pending.
