# PR #1184 Copilot review

## C01 - Preserve large whole-number Double collection IDs

- **Review:** [Collection View loses precision on Double IDs during row actions](https://github.com/microsoft/vscode-documentdb/pull/1184#discussion_r4829237362)
- **Severity:** Copilot High; reassessed Medium (regression affecting unsafe-integer Double IDs).
- **Verified:** Yes. With the installed BSON dependency, a promoted Double with exact value
  `1000000000000000128` becomes `$numberLong: "1000000000000000100"`. Canonical parsing yields
  different BSON bytes. Wrapping the number in a Double restores the stored bytes. Collection
  View uses the inexact number both for row actions and for updating its local page after Delete.
- **Accepted fix:** Add `stringifyDocumentId` to preserve unsafe-integer promoted numbers as
  Doubles, including inside composite IDs. Use it in row identity and for the cached document
  side of the delete comparison. Keep the identity guard, Collection View read options, and
  rendering unchanged. Cover scalar and composite identities and delete-page reconciliation.
- **Operator decision:** fix all (operator instruction).

## C02 - Return the ID from the post-save read

- **Review:** [Serialize upsert IDs from the reread document](https://github.com/microsoft/vscode-documentdb/pull/1184#discussion_r4829237500)
- **Severity:** Copilot High; reassessed Low to Medium (the affected save response can break Refresh).
- **Verified:** Yes. The router serializes the promoted reply ID instead of the ID from the exact
  post-save read. The installed BSON dependency encodes the promoted Double inexactly as in C01
  and encodes a promoted `Long(5)` as `$numberInt`.
- **Accepted fix:** Prefer the post-save document's `_id` in `saveDocument`, falling back to
  `upsertResult.documentId` with the C01 serializer. Keep the client return types unchanged.
  Cover the large Double and small Long response IDs.
- **Operator decision:** fix all (operator instruction).

## C03 - Pin numeric promotion options in client tests

- **Review:** [Test promoteValues options on point reads and upsert rereads](https://github.com/microsoft/vscode-documentdb/pull/1184#discussion_r4829237577)
- **Severity:** Copilot Medium; reassessed Low (test gap, not a current production failure).
- **Verified:** Yes. Both client methods pass `{ promoteValues: false }`, but the typed test mock
  only records the filter and there is no dedicated point-read test.
- **Accepted fix:** Extend the typed `findOne` mock to accept options and assert
  `{ promoteValues: false }` for both the upsert reread and a new point-read test. No production change.
- **Operator decision:** fix all (operator instruction).

**Done (2026-12-07), commit `fd68556df`:** Extended the existing upsert filter test and added a
point-read test to pin `{ promoteValues: false }` on both reads without changing production behavior.
The operator approved the test-only fix; the advisor recommended `gpt-6-luna`, which implemented
it. The leader confirmed the scoped test diff (100% confidence). The focused file passed 118 tests.
