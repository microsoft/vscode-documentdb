---
feature: completions-and-schema
kind: review
status: draft
---

# Embedded field descriptions

Initial Codex review for [#1196](https://github.com/microsoft/vscode-documentdb/issues/1196).
Independent validation and author review are pending.

## Child occurrence and statistics

In `generateDescriptions`, a DBRef can be the most frequent type without
having child properties. For three references and two embedded documents,
a child present in one document occurs in 50% of the embedded documents.
The regression test checks that percentage and the string length. The
parent still gets statistics from its most frequent entry.

## Compatibility

**Medium risk, covered by a regression test.** Using only the BSON helper
would skip a plain object entry with properties and no BSON annotation.
The traversal falls back to the dominant object in that case. The test
checks that its child retains the type and percentage.

The build and 210 focused tests passed. The VS Code hover UI was not exercised.
