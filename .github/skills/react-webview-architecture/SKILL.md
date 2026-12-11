---
name: react-webview-architecture
description: Architecture patterns for React-based webviews in the vscode-documentdb extension. Use when creating new webview components, modifying existing views (CollectionView, DocumentView), working with state management (Context API), integrating Fluent UI components or React Data Grid, handling Monaco, handling copy/cut/paste or clipboard events, or debugging webview rendering or focus issues. Does NOT cover tRPC messaging (see webview-trpc-messaging skill) or accessibility/ARIA (see accessibility-aria-expert skill).
---

# React Webview Architecture

Patterns and conventions for React webviews in vscode-documentdb.

**Related skills** (do not duplicate):

- **webview-trpc-messaging** — tRPC routers, procedures, telemetry, AbortSignal, subscriptions, WebviewController
- **accessibility-aria-expert** — ARIA labels, Announcer, focus management, screen reader patterns

**Full reference**: See [references/REACT_ARCHITECTURE_GUIDELINES.md](./references/REACT_ARCHITECTURE_GUIDELINES.md)

## When to Use

- Creating or modifying a webview (DocumentView, CollectionView)
- Adding new components inside `src/webviews/`
- Working with CollectionView context or state management
- Integrating Monaco Editor or Collection View's React Data Grid
- Debugging stale closure issues in event handlers

## Rendering Pipeline

Every webview boots through `src/webviews/index.tsx`:

```tsx
root.render(
  <VSCodeFluentProvider>
    <WithWebviewContext vscodeApi={vscodeApi}>
      <Component />
    </WithWebviewContext>
  </VSCodeFluentProvider>,
);
```

- **`VSCodeFluentProvider`** — adapts Fluent UI theming to VS Code's active color theme. Lives in `@microsoft/vscode-ext-webview-fluentui`, not in `src/`; importing it also injects that package's Fluent overrides.
- **`WithWebviewContext`** — provides `vscodeApi` (postMessage) via React Context
- **`WebviewRegistry`** — maps webview names → React components (in `_integration/WebviewRegistry`)

Configuration from the extension host is read via `useConfiguration<T>()`.

## File Organization

```
viewName/
├── ViewName.tsx            # Main component
├── viewName.scss           # Styles
├── viewNameContext.ts      # Context + state types (if complex)
├── viewNameController.ts   # WebviewController subclass (extension-side)
├── viewNameRouter.ts       # tRPC router (extension-side, see webview-trpc-messaging skill)
├── constants.ts
├── components/             # Sub-components
├── hooks/                  # Custom React hooks
├── types/                  # TypeScript types
└── utils/                  # Helpers
```

## Component Hierarchy

**DocumentView** (simpler, good reference pattern):

```
DocumentView
├── ProgressBar (conditional: isLoading)
├── ToolbarDocuments
└── MonacoEditor
```

**CollectionView** (complex, multi-tab):

```
CollectionView
├── ProgressBar (conditional)
├── ToolbarMainView
├── QueryEditor
│   └── MonacoAutoHeight (multiple: filter, project, sort)
├── TabList (Results | Query Insights [PREVIEW])
├── Results Tab:
│   ├── ToolbarViewNavigation + ToolbarDocumentManipulation + ViewSwitcher
│   ├── DataViewPanelTable / DataViewPanelTree / DataViewPanelJSON
│   └── ToolbarTableNavigation (Table View only)
└── Query Insights Tab:
    └── QueryInsightsMain (3-stage progressive loading)
```

## State Management

### Simple views (DocumentView): local `useState` + props

### Complex views (CollectionView): React Context with `[state, setState]` tuple

```tsx
export const CollectionViewContext = createContext<
    [CollectionViewContextType, React.Dispatch<React.SetStateAction<CollectionViewContextType>>]
>([DefaultCollectionViewContext, () => {}]);

// Provider in parent
const [currentContext, setCurrentContext] = useState(DefaultCollectionViewContext);
<CollectionViewContext.Provider value={[currentContext, setCurrentContext]}>

// Consumer in child
const [currentContext, setCurrentContext] = useContext(CollectionViewContext);
```

**Always use functional updates** when state depends on previous value:

```tsx
setCurrentContext((prev) => ({
  ...prev,
  isLoading: true,
  activeQuery: { ...prev.activeQuery, pageNumber: 1 },
}));
```

## Event Handler Freshness

React event handlers passed through component props are refreshed during rendering; do not add
refs by default. Use a ref only when a long-lived subscription or imperative API requires a stable
callback, and keep it synchronized with the current value. Prefer correct effect dependencies and
cleanup when the API permits replacing the callback.

## Collection View Grid

The Table and Tree use the exact-pinned `react-data-grid@7.0.0-beta.64`. Keep their data boundary
grid-neutral (`src/utils/documentGrid/`): `TablePage` and `TreeNode` carry display values and
identity metadata, not RDG-specific row models. The Tree is flattened and expanded by the
application; do not replace it with `TreeDataGrid` without revisiting arbitrary-depth behavior,
keyboard contracts, and accessibility verification.

Row keys identify rendered rows; they do not by themselves authorize document actions. Resolve
selected keys against the current Table page and require its safe `documentId` before exposing or
running document actions. Position-keyed rows remain browsable and selectable.

### ⚠️ Clipboard events follow the text selection, not focus

Grid cells are `user-select: none` (RDG's root plus `dataGridTheme.scss`). Focusing such a cell
moves `document.activeElement` but **not** the document selection. Chromium dispatches `copy`,
`cut`, and `paste` (including VS Code's `execCommand('copy')` for Ctrl+C) at the element holding
the last selection. After the query editor had focus, Ctrl+C on a focused cell therefore targets
Monaco's hidden textarea, and Monaco copies its current line instead of the cell.

- Decide clipboard ownership from `document.activeElement`, never from `event.target`.
- Listen on `document` in the capture phase, and `stopPropagation()` when the grid owns the event,
  so a stale target such as Monaco never sees it. Clipboard data can only be supplied with
  `clipboardData.setData()` synchronously during Copy dispatch. In Chromium, cancelling without
  data leaves the clipboard unchanged; an asynchronous value needs a separate clipboard write
  posted after the event.
- Ignore the event when focus is in Monaco, an input, an editable element, or outside the grid.
- Expect the same trap for any new non-selectable focusable surface next to a text editor.
  Reproduce it by focusing the editor, then the surface, then pressing Ctrl+C.

See `useFocusedCellCopyFallback.ts` and
[data-grid decision 0012](../../../docs/ai-and-plans/features/data-grid/decisions.md#0012---native-value-copy-uses-a-host-clipboard-write).

## Monaco Editor

### Required patterns:

1. **Manual layout** — Monaco doesn't auto-resize:

```tsx
useEffect(() => {
  const handler = debounce(() => editorRef.current?.layout(), 200);
  window.addEventListener('resize', handler);
  handleResize(); // initial layout
  return () => window.removeEventListener('resize', handler);
}, []);
```

2. **Dispose on unmount**:

```tsx
return () => {
  editorRef.current?.dispose();
};
```

3. **MonacoAutoHeight** — self-sizing editor for query fields:

```tsx
<MonacoAutoHeight
  adaptiveHeight={{ enabled: true, maxLines: 10, minLines: 1, lineHeight: 19 }}
  onExecuteRequest={() => onExecuteRequest()}
  onMount={(editor, monaco) => handleEditorDidMount(editor, monaco)}
/>
```

4. **JSON Schema delay** — Monaco's JSON worker may not be ready immediately after mount. An AbortController-guarded delay is used (see QueryEditor for the pattern).

## Fluent UI Integration

Use `@fluentui/react-components` (v9), themed via `VSCodeFluentProvider`:

| Component                  | Usage                     |
| -------------------------- | ------------------------- |
| `ProgressBar`              | Loading states            |
| `Button`, `ToggleButton`   | Toolbar actions           |
| `Tab`, `TabList`           | View switching            |
| `Dropdown`, `Option`       | Selection (ViewSwitcher)  |
| `Badge`                    | Status/preview indicators |
| `MessageBar`               | Info/warning messages     |
| `Skeleton`, `SkeletonItem` | Loading placeholders      |

Animations: `Collapse` from `@fluentui/react-motion-components-preview`

## Styling

- Each component gets its own `.scss` file, imported directly
- Shared styles in `sharedStyles.scss`, applied via `@extend`
- **Consistent spacing unit: `10px`** with flexbox `row-gap`/`column-gap`
- **No inline styles** — move to SCSS files
- Avoid negative margins — fix layout with proper flexbox

```scss
.documentView {
  display: flex;
  flex-direction: column;
  height: 100vh;
  row-gap: 10px;
}
```

## Custom Hooks

| Hook                                  | Purpose                                                                                      |
| ------------------------------------- | -------------------------------------------------------------------------------------------- |
| `useSelectiveContextMenuPrevention()` | Prevents browser context menu everywhere except Monaco editors. Call once in top-level view. |

## Conditional Rendering Patterns

**Object-based switch:**

```tsx
{{
    'Table View': <DataViewPanelTable {...props} />,
    'Tree View': <DataViewPanelTree {...props} />,
    'JSON View': <DataViewPanelJSON {...props} />,
}[currentContext.currentView]}
```

## Loading State

```tsx
const [isLoading, setIsLoading] = useState(false);
setIsLoading(true);
try {
  await op();
} finally {
  setIsLoading(false);
}

// In render:
{
  isLoading && <ProgressBar thickness="large" shape="square" className="progressBar" />;
}
```

## Common Pitfalls

1. **Using refs for event-handler freshness** → event handlers refresh during rendering; use refs only for a stable callback in a long-lived subscription or imperative API, and keep current values synchronized
2. **Not cleaning up** event listeners, Monaco instances, AbortControllers in `useEffect` return
3. **Not calling `editor.layout()`** after resize → blank Monaco panels
4. **Using `any`** → use proper types or `unknown` with type guards
5. **Missing `l10n.t()`** on user-facing strings
6. **Inline styles** instead of SCSS files
7. **Negative margins** to fix spacing — restructure layout with flexbox gap instead
