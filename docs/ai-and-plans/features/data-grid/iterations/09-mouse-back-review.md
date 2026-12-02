---
feature: data-grid
kind: review
status: active
created: 2026-12-02
prs: [1166]
code:
  - src/webviews/documentdb/collectionView/CollectionView.tsx
  - src/webviews/documentdb/collectionView/CollectionView.test.tsx
  - src/webviews/documentdb/collectionView/components/toolbar/ToolbarTableNavigation.tsx
---

# Mouse Back for Table embedded-document navigation

## Scope and operator direction

The operator requested mouse Back as Level Up for embedded Table documents, not result
paging or navigation history, and required stopping if integration was risky. Other Table
mouse handlers must remain unchanged.

The implementation shares the existing Level Up transition. Results-area capture handlers
intercept only button 3 when Table has a nested path. The whole handled press/release/auxiliary
click sequence is consumed, including when the press returns to root. No window listeners or
RDG implementation changes are introduced.

## Initial edge-case review

The implementing agent (GPT-6.1 Sol) reviewed the transition, capture order, root behavior,
other buttons and views, and asynchronous page/focus cancellation. No actionable findings.
Production implementation: [161a74e95](https://github.com/microsoft/vscode-documentdb/commit/161a74e957fea6366c40e8ae9d4bd5c9497d1b74).
Case 2 formatting: [bfb2355d5](https://github.com/microsoft/vscode-documentdb/commit/bfb2355d5).

## GitHub Copilot review

[Review](https://github.com/microsoft/vscode-documentdb/pull/1166#pullrequestreview-6149188748):
no open issues or inline findings. Its overview notes that synthetic-event tests do not prove
native mouse Back delivery or default-action suppression inside installed VS Code.

This is a validation limitation, not a confirmed implementation defect. It remains explicitly
unverified; no physical-mouse result or operator acceptance of that limitation is claimed.

## Independent cross-vendor validation and sweep

The operator selected Claude Opus 5.5 for the independent review. The read-only reviewer
identified itself as Claude (Anthropic), reviewed the branch against `origin/main`, and found
no significant issues. It assessed implementation risk as low.

The review checked the actual RDG cell/header mouse-down handlers and column-resize/drag
pointer guards, plus Collection View page-request and focus-intent lifecycles. Capture
handling prevents a consumed Back gesture from reaching RDG cell/header mouse handlers;
other buttons bypass it. Existing RDG resize/drag pointer handlers reject non-primary
mouse buttons. Numbered page requests reject superseded responses, and step-up cancels
pending keyboard focus restoration.

The independent sweep also considered rapid repeated presses, a release outside the results
area, retained paths across Tree/JSON switches, other tabs, and existing toolbar parity.
It reported no additional actionable findings and independently reran all 18
`CollectionView.test.tsx` tests successfully.

### Author decisions

There are no actionable review findings requiring an author disposition, solution selection,
or fix. The requested scope is unchanged. The native installed-workbench check remains
unperformed rather than being recorded as passed.

## Verification

Case 1:

- `npm run build`: passed.
- Focused `CollectionView.test.tsx` and `DataViewPanelTable.test.tsx`: 31 passed.

Case 2:

- `npm run l10n`: not applicable; no localized strings added, changed, or removed.
- `npm run prettier-fix`: passed.
- `npm run l10n:check`: passed.
- `npm run lint`: passed.
- `npm run build`: passed.
- `npm run typecheck:tests`: passed across all participating workspaces.
- `npx vitest run --reporter=dot`: 434 files passed; 10,145 tests passed, 8 skipped.
- `npm run package`: passed.

The first full runtime run could not start the existing offline OIDC harness because
`openssl` was absent from PATH. Repeating the full suite with the already-installed
`C:\Program Files\Git\usr\bin` on the process PATH passed, without changing repository
code or installing dependencies. No existing TDD contract was changed or failed.

The initial draft CI run reported the pre-Case-2 formatting difference. Commit
`bfb2355d5` corrects it. Final remote checks are tracked on the PR rather than asserted here
before completion.

Remaining manual check: in installed VS Code, step into an object in Table View, use a physical
mouse Back button to return one level, and confirm ordinary/modified selection, double-click
step-in, right-click, middle/Forward buttons, and column resizing retain their behavior.
