---
feature: data-grid
kind: review
status: active
---

# Failed Find page recovery

This draft follows [F2](13-user-feedback-review.md) and [issue #1192](https://github.com/microsoft/vscode-documentdb/issues/1192). The host already retains the raw documents and projection when the database rejects a Find. Only the copy page needs to survive alongside them. A single session can retain one candidate until the next query or a successful claim.

## Initial edge-case review by OpenAI Codex

- **High. Wrong document after a reconnect or a newer query.** Reject recovery if the successful page came from a different connection epoch, another query started, or the raw documents changed. The session checks its binding again when the caller claims the page. A different tab cannot claim it through the router.
- **High. Copy from the wrong nested page.** The UI captures a page only when its query, path and request are current. Copy stays disabled while Find runs. The session checks the exact copy page ID before it reinstates the original page. If confirmation fails, the previous stale-page behavior remains in place.
- **Medium. Replaying a query on recovery.** The UI restores the previous query object to keep pagination aligned with the displayed result. The effect skips execution for that restoration. The regression test checks that the failed Find made only one query request and verifies copy, document identity and Level up.
- **Medium. Refresh and pagination.** Only an explicit failed Find can ask for recovery. A failed pagination request invalidates the host copy page as before.

## Pending review

Copilot review, independent review by another model vendor, author decisions and live extension verification are pending. In a connected Collection View, navigate into a nested object, run an invalid filter, copy the prior value, open the selected document, then return to Root. Confirm the failed filter remains editable and pagination still uses the successful query.
