/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom

import { act, type ReactNode, type Ref } from 'react';
import { type ColumnWidth } from 'react-data-grid';
import { createRoot, type Root } from 'react-dom/client'; // eslint-disable-line import/no-internal-modules
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    fieldColumnKey,
    ROOT_ID_COLUMN_KEY,
    type ColumnKey,
    type GridCellAddress,
    type TablePage,
    type TreePage,
} from '../../../utils/documentGrid/types';
import { CollectionView } from './CollectionView';
import { Views } from './collectionViewContext';
import type * as DataViewPanelTableModule from './components/resultsTab/DataViewPanelTable';
import { type DataViewPanelTree } from './components/resultsTab/DataViewPanelTree';
import { type ValueCopyStart } from './components/resultsTab/useFocusedCellCopyFallback';
import { type ColumnWidthCache, type ColumnWidthScope } from './components/resultsTab/useStableColumnWidths';
import { type QueryInsightsStage1Response } from './types/queryInsights';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface DeferredTableRequest {
    readonly path: readonly string[];
    readonly resolve: (page: TablePage) => void;
    readonly reject: (error: unknown) => void;
}

interface TableHostProps {
    readonly page: TablePage | undefined;
    readonly focusRequest?: DataViewPanelTableModule.DataViewPanelTableFocusRequest;
    readonly selectedRowKeys: readonly string[];
    readonly onSelectedRowKeysChange: (rowKeys: readonly string[]) => void;
    readonly onStepIn: (rowKey: string, columnKey: ColumnKey, gesture: 'keyboard' | 'pointer') => void;
    readonly columnWidthCache: ColumnWidthCache;
    readonly widthScope?: ColumnWidthScope;
    readonly startValueCopy?: (address: GridCellAddress) => ValueCopyStart | undefined;
}

const rootPage: TablePage = {
    path: [],
    columns: [
        { key: ROOT_ID_COLUMN_KEY, label: '_id' },
        { key: fieldColumnKey('details'), label: 'details' },
    ],
    rows: [
        {
            rowKey: 'pos:0',
            cells: {
                [fieldColumnKey('details')]: { display: '{...}', type: 'object' },
            },
        },
    ],
};

const nestedPage: TablePage = {
    path: ['details'],
    columns: [
        { key: ROOT_ID_COLUMN_KEY, label: '_id' },
        { key: fieldColumnKey('nestedName'), label: 'nestedName' },
    ],
    rows: [
        {
            rowKey: 'pos:0',
            cells: {
                [fieldColumnKey('nestedName')]: { display: 'nested', type: 'string' },
            },
        },
    ],
};

const boundaries = vi.hoisted(() => ({
    useRealTable: false,
    latestTableProps: undefined as TableHostProps | undefined,
    latestTreeProps: undefined as Parameters<typeof DataViewPanelTree>[0] | undefined,
    announcerMounts: [] as {
        readonly message: string;
        readonly politeness: 'polite' | 'assertive' | undefined;
        readonly when: boolean;
    }[],
}));

const webviewConfiguration = vi.hoisted(() => ({
    disableHighlightOnHover: false,
    initialDocumentView: undefined as Views | undefined,
    isRemoteSession: false,
}));

const client = vi.hoisted(() => {
    const tableResults: TablePage[] = [];
    const tableRequests: DeferredTableRequest[] = [];
    const mutation = (): { mutate: ReturnType<typeof vi.fn<() => Promise<void>>> } => ({
        mutate: vi.fn(async (): Promise<void> => undefined),
    });
    return {
        tableResults,
        tableRequests,
        trpc: {
            common: {
                displayErrorMessage: mutation(),
                explainOperationFailure: { query: vi.fn(async (): Promise<null> => null) },
                openFeedback: mutation(),
                reportEvent: mutation(),
            },
            mongoClusters: {
                collectionView: {
                    addDocument: mutation(),
                    copyGridCell: mutation(),
                    deleteDocumentsById: { mutate: vi.fn(async (): Promise<boolean> => true) },
                    editDocumentById: mutation(),
                    getCurrentPageAsJson: { query: vi.fn(async (): Promise<string[]> => []) },
                    restoreFailedFindPage: { mutate: vi.fn((_id: string): Promise<boolean> => Promise.resolve(false)) },
                    getCurrentPageAsTable: {
                        query: vi.fn((path: readonly string[]): Promise<TablePage> => {
                            const result = tableResults.shift();
                            if (result !== undefined) {
                                return Promise.resolve(result);
                            }
                            return new Promise<TablePage>((resolve, reject) => {
                                tableRequests.push({ path, resolve, reject });
                            });
                        }),
                    },
                    getCurrentPageAsTree: {
                        query: vi.fn(async (): Promise<TreePage> => ({ nodes: [], copyPageId: 'tree-page' })),
                    },
                    getFieldCompletionData: { query: vi.fn(async (): Promise<[]> => []) },
                    queryInsights: {
                        getQueryInsightsStage1: {
                            query: vi.fn(
                                async (): Promise<QueryInsightsStage1Response> => ({
                                    executionTime: 1,
                                    stages: [{ stage: 'COLLSCAN', name: 'COLLSCAN', nReturned: 0 }],
                                    efficiencyAnalysis: {
                                        executionStrategy: 'Collection Scan',
                                        indexUsed: null,
                                        hasInMemorySort: false,
                                    },
                                }),
                            ),
                        },
                    },
                    runFindQuery: {
                        query: vi.fn(async (): Promise<{ documentCount: number }> => ({ documentCount: 1 })),
                    },
                    setCollectionDocumentView: mutation(),
                    viewDocumentById: mutation(),
                },
            },
        },
    };
});

vi.mock('@vscode/l10n', () => ({
    t: (message: string, ...args: unknown[]): string =>
        args.reduce<string>((result, value, index) => result.replace(`{${index}}`, String(value)), message),
}));
vi.mock('@microsoft/vscode-ext-webview/react', () => ({
    useConfiguration: () => ({
        sessionId: 'session',
        clusterId: 'cluster',
        clusterDisplayName: 'cluster',
        viewId: 'view',
        databaseName: 'database',
        collectionName: 'collection',
        initialDocumentView: webviewConfiguration.initialDocumentView ?? Views.TABLE,
        defaultPageSize: 50,
        enableAIQueryGeneration: false,
        disableHighlightOnHover: webviewConfiguration.disableHighlightOnHover,
        isRemoteSession: webviewConfiguration.isRemoteSession,
    }),
}));
vi.mock('../../_integration/useTrpcClient', () => ({ useTrpcClient: () => client.trpc }));
vi.mock('../../_integration/useViewLoadTelemetry', () => ({
    useViewLoadTelemetry: () => ({ reportFirstData: vi.fn() }),
}));
vi.mock('../../components/accessibility', async () => {
    const { useRef } = await import('react');
    return {
        Announcer: ({
            message,
            politeness,
            when,
        }: {
            readonly message: string;
            readonly politeness?: 'polite' | 'assertive';
            readonly when: boolean;
        }): null => {
            const recorded = useRef(false);
            if (!recorded.current) {
                boundaries.announcerMounts.push({ message, politeness, when });
                recorded.current = true;
            }
            return null;
        },
    };
});
vi.mock('../../components/useSelectiveContextMenuPrevention', () => ({
    useSelectiveContextMenuPrevention: (): void => undefined,
}));
vi.mock('../../components/DisconnectedOverlay', () => ({
    DisconnectedOverlay: ({
        children,
        unavailable,
        onDismiss,
    }: {
        readonly children: ReactNode;
        readonly unavailable?: { readonly title: string };
        readonly onDismiss: () => void;
    }): React.JSX.Element => (
        <>
            <div inert={unavailable !== undefined}>{children}</div>
            {unavailable && <button onClick={onDismiss}>{unavailable.title}</button>}
        </>
    ),
}));
vi.mock('../../query-language-support', () => ({ setCompletionContext: vi.fn() }));
vi.mock('@fluentui/react-icons', () => ({ EmojiRegular: (): null => null }));
vi.mock('@fluentui/react-components', () => ({
    Button: ({ children }: { readonly children?: ReactNode }): React.JSX.Element => <button>{children}</button>,
    makeStyles: () => (): Record<string, string> => ({}),
    ProgressBar: (): React.JSX.Element => <div role="progressbar" />,
    Skeleton: ({ children }: { readonly children?: ReactNode }): React.JSX.Element => <div>{children}</div>,
    SkeletonItem: (): null => null,
    Tab: ({ children }: { readonly children?: ReactNode }): React.JSX.Element => <button>{children}</button>,
    TabList: ({ children }: { readonly children?: ReactNode }): React.JSX.Element => <div>{children}</div>,
    Tooltip: ({ children }: { readonly children: React.JSX.Element }): React.JSX.Element => children,
}));
vi.mock('./components/queryEditor/QueryEditor', () => ({
    QueryEditor: ({ onExecuteRequest }: { readonly onExecuteRequest: () => void }): React.JSX.Element => (
        <button type="button" onClick={onExecuteRequest}>
            Execute query
        </button>
    ),
}));
vi.mock('./components/resultsTab/DataViewPanelTable', async (importOriginal) => {
    const { useContext } = await import('react');
    const { CollectionViewContext: ActualContext } = await import('./collectionViewContext');
    const { DataViewPanelTable } = await importOriginal<typeof DataViewPanelTableModule>();
    return {
        DataViewPanelTable: (props: Parameters<typeof DataViewPanelTable>[0]): React.JSX.Element => {
            boundaries.latestTableProps = props;
            const [, setContext] = useContext(ActualContext);
            if (boundaries.useRealTable) {
                return <DataViewPanelTable {...props} />;
            }
            return (
                <div role="grid" data-focus-row={props.focusRequest?.rowKey}>
                    <button
                        type="button"
                        role="gridcell"
                        onClick={(event): void => {
                            event.currentTarget.focus();
                            props.onStepIn('pos:0', fieldColumnKey('details'), 'keyboard');
                        }}
                    >
                        {'{...}'}
                    </button>
                    <button
                        type="button"
                        onClick={(): void => props.onStepIn('pos:0', fieldColumnKey('details'), 'pointer')}
                    >
                        Pointer step-in
                    </button>
                    <button type="button" role="columnheader" onClick={(): void => undefined}>
                        Details header
                    </button>
                    <button type="button" onClick={(): void => props.onSelectedRowKeysChange(['pos:0'])}>
                        Select row
                    </button>
                    <button
                        type="button"
                        onClick={(): void =>
                            setContext((previous) => ({
                                ...previous,
                                currentViewState: { currentPath: [] },
                            }))
                        }
                    >
                        Root
                    </button>
                    <button
                        type="button"
                        onClick={(): void => setContext((previous) => ({ ...previous, currentView: Views.JSON }))}
                    >
                        JSON view
                    </button>
                    <button
                        type="button"
                        onClick={(): void => setContext((previous) => ({ ...previous, currentView: Views.TREE }))}
                    >
                        Tree view
                    </button>
                    <button
                        type="button"
                        onClick={(): void =>
                            setContext((previous) => ({
                                ...previous,
                                pendingPaste: { filter: '{ unexecuted: true }' },
                            }))
                        }
                    >
                        Edit query text
                    </button>
                    <button
                        type="button"
                        onClick={(): void =>
                            setContext((previous) => ({
                                ...previous,
                                activeQuery: {
                                    ...previous.activeQuery,
                                    pageNumber: previous.activeQuery.pageNumber + 1,
                                },
                            }))
                        }
                    >
                        Next page
                    </button>
                    <button
                        type="button"
                        onClick={(): void =>
                            setContext((previous) => ({
                                ...previous,
                                activeQuery: { ...previous.activeQuery, pageNumber: 1 },
                            }))
                        }
                    >
                        Go to start
                    </button>
                </div>
            );
        },
    };
});
vi.mock('./components/resultsTab/DataViewPanelTree', () => ({
    DataViewPanelTree: (props: Parameters<typeof DataViewPanelTree>[0]): React.JSX.Element => {
        boundaries.latestTreeProps = props;
        return (
            <div role="treegrid">
                <button type="button" role="gridcell">
                    Tree cell
                </button>
            </div>
        );
    },
}));
vi.mock('./components/resultsTab/DataViewPanelJSON', async () => {
    const { useContext } = await import('react');
    const { CollectionViewContext: ActualContext } = await import('./collectionViewContext');
    return {
        DataViewPanelJSON: ({ onEscapeEditor }: { readonly onEscapeEditor: () => void }): React.JSX.Element => {
            const [, setContext] = useContext(ActualContext);
            return (
                <div>
                    <button type="button" onClick={onEscapeEditor}>
                        Escape JSON editor
                    </button>
                    <button
                        type="button"
                        onClick={(): void =>
                            setContext((previous) => ({
                                ...previous,
                                currentView: Views.TABLE,
                            }))
                        }
                    >
                        Table view
                    </button>
                    <button
                        type="button"
                        onClick={(): void =>
                            setContext((previous) => ({
                                ...previous,
                                activeQuery: {
                                    ...previous.activeQuery,
                                    filter: previous.activeQuery.filter === '{ query: 2 }' ? '{  }' : '{ query: 2 }',
                                    pageNumber: 1,
                                    executionIntent: 'refresh',
                                },
                            }))
                        }
                    >
                        Run other query
                    </button>
                </div>
            );
        },
    };
});
vi.mock('./components/toolbar/CollectionQueryActionBar', () => ({
    CollectionQueryActionBar: ({ onExecuteQuery }: { readonly onExecuteQuery: () => void }): React.JSX.Element => (
        <button type="button" onClick={onExecuteQuery}>
            Find Query
        </button>
    ),
}));
vi.mock('./components/toolbar/ToolbarDocumentManipulation', () => ({
    ToolbarDocumentManipulation: ({ onViewClick }: { onViewClick: () => void }): React.JSX.Element => (
        <button type="button" onClick={onViewClick}>
            View selected
        </button>
    ),
}));
vi.mock('../../components/ToolbarJsonFolding', () => ({
    ToolbarJsonFolding: (): React.JSX.Element => <div />,
}));
vi.mock('./components/toolbar/ToolbarTableNavigation', async () => {
    const { useContext } = await import('react');
    const { CollectionViewContext } = await import('./collectionViewContext');
    return {
        ToolbarTableNavigation: ({
            onLevelUp,
            onNavigateToDepth,
            navigationDisabled,
        }: {
            readonly onLevelUp: () => void;
            readonly onNavigateToDepth: (depth: number) => void;
            readonly navigationDisabled: boolean;
        }): React.JSX.Element => {
            const [context] = useContext(CollectionViewContext);
            return (
                <>
                    <output data-table-path>{JSON.stringify(context.currentViewState?.currentPath ?? [])}</output>
                    <button type="button" disabled={navigationDisabled} onClick={onLevelUp}>
                        Level up
                    </button>
                    <button type="button" disabled={navigationDisabled} onClick={() => onNavigateToDepth(0)}>
                        Root Level
                    </button>
                </>
            );
        },
    };
});
vi.mock('./components/toolbar/ToolbarViewNavigation', () => ({
    ToolbarViewNavigation: (): React.JSX.Element => <div />,
}));
vi.mock('./components/toolbar/ViewSwitcher', () => ({
    ViewSwitcher: ({
        focusTargetRef,
        onViewChanged,
    }: {
        readonly focusTargetRef?: Ref<HTMLButtonElement>;
        readonly onViewChanged: (view: Views) => void;
    }): React.JSX.Element => (
        <>
            <button ref={focusTargetRef} type="button" aria-label="Select view type">
                Table View
            </button>
            <button type="button" onClick={() => onViewChanged(Views.TREE)}>
                Switch to Tree
            </button>
            <button type="button" onClick={() => onViewChanged(Views.TABLE)}>
                Switch to Table
            </button>
        </>
    ),
}));
vi.mock('./indexesTab/IndexesTab', () => ({ IndexesTab: (): React.JSX.Element => <div /> }));
vi.mock('./queryInsightsTab/QueryInsightsTab', () => ({ QueryInsightsMain: (): React.JSX.Element => <div /> }));

let host: HTMLDivElement;
let root: Root;
let mounted: boolean;

async function flush(): Promise<void> {
    await act(async () => {
        for (let index = 0; index < 5; index += 1) {
            await Promise.resolve();
        }
    });
}

async function render(initialPage = rootPage): Promise<void> {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    mounted = true;
    client.tableResults.push(initialPage);
    await act(async () => root.render(<CollectionView />));
    await flush();
}

function button(name: string): HTMLButtonElement {
    const element = [...host.querySelectorAll<HTMLButtonElement>('button')].find(
        (candidate): boolean => candidate.textContent?.includes(name) ?? false,
    );
    if (!element) {
        throw new Error(`Missing button: ${name}`);
    }
    return element;
}

async function click(element: HTMLElement): Promise<void> {
    await act(async () => element.click());
    await flush();
}

async function pressEscape(element: HTMLElement, repeat: boolean): Promise<void> {
    await act(async () => {
        element.dispatchEvent(
            new KeyboardEvent('keydown', {
                key: 'Escape',
                bubbles: true,
                cancelable: true,
                repeat,
            }),
        );
    });
    await flush();
}

function politeHints(): readonly string[] {
    return boundaries.announcerMounts
        .filter((mount) => mount.politeness === 'polite' && mount.when)
        .map((mount) => mount.message);
}

async function keyboardStepIn(): Promise<DeferredTableRequest> {
    await click(button('{...}'));
    const request = client.tableRequests.shift();
    if (!request) {
        throw new Error('No table request was started');
    }
    return request;
}

function focusRequests(): readonly DataViewPanelTableModule.DataViewPanelTableFocusRequest[] {
    return boundaries.latestTableProps?.focusRequest ? [boundaries.latestTableProps.focusRequest] : [];
}

function tableWidthCache(): ColumnWidthCache {
    const cache = boundaries.latestTableProps?.columnWidthCache;
    if (!cache) {
        throw new Error('Missing Table column width cache');
    }
    return cache;
}

beforeEach(() => {
    client.tableResults.length = 0;
    client.tableRequests.length = 0;
    boundaries.useRealTable = false;
    boundaries.latestTableProps = undefined;
    boundaries.latestTreeProps = undefined;
    boundaries.announcerMounts.length = 0;
    webviewConfiguration.disableHighlightOnHover = false;
    webviewConfiguration.initialDocumentView = undefined;
    webviewConfiguration.isRemoteSession = false;
    document.body.classList.remove('vscode-reduce-motion');
    vi.clearAllMocks();
});

afterEach(async () => {
    if (mounted) {
        await act(async () => root.unmount());
        mounted = false;
    }
    host?.remove();
    document.body.classList.remove('vscode-reduce-motion');
});

describe('CollectionView hover highlight policy', (): void => {
    it.each([
        { setting: false, reducedMotion: false, disabled: false },
        { setting: true, reducedMotion: false, disabled: true },
        { setting: false, reducedMotion: true, disabled: true },
        { setting: true, reducedMotion: true, disabled: true },
    ])(
        'applies the same effective condition for setting=$setting and reducedMotion=$reducedMotion',
        async ({ setting, reducedMotion, disabled }): Promise<void> => {
            webviewConfiguration.disableHighlightOnHover = setting;
            document.body.classList.toggle('vscode-reduce-motion', reducedMotion);

            await render();

            const settingDisabled = host
                .querySelector('.collectionView')
                ?.classList.contains('disableHighlightOnHover');
            const effectiveDisabled =
                settingDisabled === true || document.body.classList.contains('vscode-reduce-motion');
            expect(effectiveDisabled).toBe(disabled);
        },
    );
});

describe('CollectionView Backspace step-up', (): void => {
    const detailKey = fieldColumnKey('details');
    const nestedColumn = { key: fieldColumnKey('inner'), label: 'inner' };
    const objectValue = { display: '{...}', type: 'object' };
    const rootWithTwoRows: TablePage = {
        ...rootPage,
        rows: [
            { rowKey: 'id:1', cells: { [detailKey]: objectValue } },
            { rowKey: 'id:2', cells: { [detailKey]: objectValue } },
        ],
    };
    const detailsPage: TablePage = {
        path: ['details'],
        columns: [rootPage.columns[0], nestedColumn],
        rows: rootWithTwoRows.rows.map(({ rowKey }) => ({
            rowKey,
            cells: { [nestedColumn.key]: objectValue },
        })),
    };
    const innerPage: TablePage = { ...nestedPage, path: ['details', 'inner'], rows: detailsPage.rows };

    beforeEach(() => {
        boundaries.useRealTable = true;
        vi.stubGlobal('CSS', { escape: (value: string): string => value });
        const querySelector = Element.prototype.querySelector;
        vi.spyOn(Element.prototype, 'querySelector').mockImplementation(function (
            this: Element,
            selector: string,
        ): Element | null {
            // jsdom's selector engine does not support RDG's nesting selector.
            return Reflect.apply<Element, [string], Element | null>(querySelector, this, [
                selector.replace(/^&/, ':scope'),
            ]);
        });
        vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
        vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
        Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
        Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
    });

    function cell(rowIdx: number, colIdx: number): HTMLElement {
        const element = host.querySelector<HTMLElement>(
            `[role="row"][aria-rowindex="${rowIdx + 2}"] [role="gridcell"][aria-colindex="${colIdx + 1}"]`,
        );
        if (!element) {
            throw new Error(`Missing Table cell at ${rowIdx}, ${colIdx}`);
        }
        return element;
    }

    function header(colIdx: number): HTMLElement {
        const element = host.querySelector<HTMLElement>(`[role="columnheader"][aria-colindex="${colIdx + 1}"]`);
        if (!element) {
            throw new Error(`Missing Table header at ${colIdx}`);
        }
        return element;
    }

    async function key(target: HTMLElement, key: string, options: KeyboardEventInit = {}): Promise<KeyboardEvent> {
        const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options });
        await act(async () => target.dispatchEvent(event));
        await flush();
        return event;
    }

    async function enter(target: HTMLElement, destination: TablePage): Promise<void> {
        client.tableResults.push(destination);
        await act(async () => target.focus());
        await key(target, 'Enter');
    }

    it('sends Shift+F10 and the Context Menu key to the native menu bridge for the focused populated cell', async (): Promise<void> => {
        const pageId = 'c0f1e4f0-d5f8-4a46-8896-b09f8fcded5a';
        await render({
            ...rootWithTwoRows,
            copyPageId: pageId,
            rows: rootWithTwoRows.rows.map((row, copyRowIndex) => ({ ...row, copyRowIndex })),
        });
        const target = cell(1, 1);
        const events: MouseEvent[] = [];
        const bridge = (event: MouseEvent): void => {
            if (!event.defaultPrevented) {
                events.push(event);
            }
        };
        window.addEventListener('contextmenu', bridge);
        try {
            await act(async () => target.focus());
            expect((await key(target, 'F10', { shiftKey: true })).defaultPrevented).toBe(true);
            expect((await key(target, 'F10', { shiftKey: true, repeat: true })).defaultPrevented).toBe(true);
            expect((await key(target, 'ContextMenu')).defaultPrevented).toBe(true);
            expect((await key(target, 'F10')).defaultPrevented).toBe(false);
            const missing = cell(1, 0);
            await act(async () => missing.focus());
            expect((await key(missing, 'F10', { shiftKey: true })).defaultPrevented).toBe(false);
            expect(events.map((event) => event.target)).toEqual([target, target]);
            expect(JSON.parse(target.dataset.vscodeContext ?? '{}')).toMatchObject({
                view: 'table',
                pageId,
                rowIndex: 1,
                columnIndex: 1,
            });
        } finally {
            window.removeEventListener('contextmenu', bridge);
        }
    });

    it.each([0, 1])(
        'returns from nested column %i to the object cell in the same document and continues navigating',
        async (column) => {
            await render(rootWithTwoRows);
            await enter(cell(1, 1), detailsPage);
            expect(document.activeElement).toBe(cell(1, 0));
            if (column === 1) {
                // Use the same coordinates as the destination, but a different field and DOM node.
                await key(cell(1, 0), 'ArrowRight');
                expect(document.activeElement).toBe(cell(1, 1));
            }

            client.tableResults.push(rootWithTwoRows);
            expect((await key(cell(1, column), 'Backspace')).defaultPrevented).toBe(true);
            expect(document.activeElement).toBe(cell(1, 1));

            await key(cell(1, 1), 'ArrowUp');
            expect(document.activeElement).toBe(cell(0, 1));
        },
    );

    it('steps one level per distinct press from a header, ignoring repeats before and after the render', async () => {
        await render(rootWithTwoRows);
        await enter(cell(0, 1), detailsPage);
        await enter(cell(0, 1), innerPage);
        await act(async () => header(1).focus());

        await key(header(1), 'Backspace');
        const request = client.tableRequests[0];
        expect(request?.path).toEqual(['details']);
        await key(header(1), 'Backspace', { repeat: true });
        await act(async () => request.resolve(detailsPage));
        await flush();
        expect(document.activeElement).toBe(header(1));
        await key(header(1), 'Backspace', { repeat: true });
        expect(client.tableRequests.map(({ path }) => path)).toEqual([['details']]);

        await key(header(1), 'Backspace');
        expect(client.tableRequests.map(({ path }) => path)).toEqual([['details'], []]);
    });

    it('reopens the notice without navigating when Backspace is used in a retained table', async () => {
        await render(rootWithTwoRows);
        await enter(cell(0, 1), detailsPage);
        await act(async () => {
            window.dispatchEvent(
                new MessageEvent('message', {
                    data: {
                        type: 'collectionView.connectionUnavailable',
                        unavailable: { reason: 'sessionEnded', title: 'Session ended', detail: 'Open a new tab.' },
                    },
                }),
            );
        });
        await act(async () => button('Session ended').click());
        client.trpc.mongoClusters.collectionView.getCurrentPageAsTable.query.mockClear();
        client.trpc.common.reportEvent.mutate.mockClear();

        await key(cell(0, 0), 'Backspace');

        expect(button('Session ended')).toBeDefined();
        expect(boundaries.latestTableProps?.page?.path).toEqual(['details']);
        expect(client.trpc.mongoClusters.collectionView.getCurrentPageAsTable.query).not.toHaveBeenCalled();
        expect(client.trpc.common.reportEvent.mutate).not.toHaveBeenCalled();
    });

    it('leaves Backspace alone at root, on editable controls, with modifiers, or when already handled', async () => {
        await render(rootWithTwoRows);
        await act(async () => cell(0, 1).focus());
        expect((await key(cell(0, 1), 'Backspace')).defaultPrevented).toBe(false);
        expect(client.tableRequests).toHaveLength(0);

        await enter(cell(0, 1), detailsPage);
        const focusedCell = cell(0, 0);
        const input = document.createElement('input');
        // Even a directly editable gridcell should keep its editing keystrokes.
        input.setAttribute('role', 'gridcell');
        focusedCell.append(input);
        await act(async () => input.focus());
        expect((await key(input, 'Backspace')).defaultPrevented).toBe(false);

        await act(async () => focusedCell.focus());
        for (const modifiers of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }]) {
            expect((await key(focusedCell, 'Backspace', modifiers)).defaultPrevented).toBe(false);
        }
        focusedCell.addEventListener('keydown', (event) => event.preventDefault(), { once: true });
        await key(focusedCell, 'Backspace');
        expect(client.tableRequests).toHaveLength(0);
        expect(document.activeElement).toBe(focusedCell);
    });

    it('falls back to the ID cell in the same document if the parent object is unavailable', async () => {
        await render(rootWithTwoRows);
        await enter(cell(1, 1), detailsPage);
        client.tableResults.push({
            ...rootWithTwoRows,
            rows: [{ rowKey: 'id:2', cells: {} }, rootWithTwoRows.rows[0]],
        });

        await key(cell(1, 0), 'Backspace');
        expect(document.activeElement).toBe(cell(0, 0));
    });

    it.each(['inside', 'outside'])(
        'does not pull focus back after a focus move %s the grid while the parent was loading',
        async (location) => {
            await render(rootWithTwoRows);
            await enter(cell(1, 1), detailsPage);
            await key(cell(1, 0), 'Backspace');
            const destination = location === 'inside' ? cell(0, 0) : button('Execute query');
            await act(async () => destination.focus());

            await act(async () => client.tableRequests[0].resolve(rootWithTwoRows));
            await flush();

            expect(document.activeElement).toBe(destination);
        },
    );
});

describe('CollectionView mouse Back step-up', (): void => {
    async function mouse(
        target: HTMLElement,
        type: string,
        buttonNumber = 3,
        modifiers: MouseEventInit = {},
    ): Promise<MouseEvent> {
        const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: buttonNumber, ...modifiers });
        await act(async () => {
            target.dispatchEvent(event);
        });
        await flush();
        return event;
    }

    it('steps up once per Back press, not per release event, without paging or reaching the grid handler', async (): Promise<void> => {
        await render();
        client.tableResults.push(rootPage);
        await click(button('Next page'));
        const queryCalls = client.trpc.mongoClusters.collectionView.runFindQuery.query.mock.calls.length;
        const first = await keyboardStepIn();
        await act(async () => first.resolve({ ...rootPage, path: ['details'] }));
        await flush();
        const second = await keyboardStepIn();
        await act(async () => second.resolve({ ...rootPage, path: ['details', 'details'] }));
        await flush();
        const cell = button('{...}');
        const gridMouseDown = vi.fn();
        cell.addEventListener('mousedown', gridMouseDown);
        client.trpc.common.reportEvent.mutate.mockClear();

        expect((await mouse(cell, 'mousedown')).defaultPrevented).toBe(true);
        expect(client.tableRequests.map((request) => request.path)).toEqual([['details']]);
        expect((await mouse(cell, 'mouseup')).defaultPrevented).toBe(true);
        expect((await mouse(cell, 'auxclick')).defaultPrevented).toBe(true);
        expect(client.tableRequests).toHaveLength(1);
        expect(gridMouseDown).not.toHaveBeenCalled();

        expect((await mouse(cell, 'mousedown')).defaultPrevented).toBe(true);
        expect((await mouse(cell, 'mouseup')).defaultPrevented).toBe(true);
        expect((await mouse(cell, 'auxclick')).defaultPrevented).toBe(true);
        expect(client.tableRequests.map((request) => request.path)).toEqual([['details'], []]);
        expect(client.trpc.common.reportEvent.mutate.mock.calls).toEqual([
            [{ eventName: 'stepIn', properties: { source: 'mouse-back-button' }, measurements: { depth: 1 } }],
            [{ eventName: 'stepIn', properties: { source: 'mouse-back-button' }, measurements: { depth: 0 } }],
        ]);
        expect(client.trpc.mongoClusters.collectionView.runFindQuery.query).toHaveBeenCalledTimes(queryCalls);

        expect((await mouse(cell, 'mousedown')).defaultPrevented).toBe(false);
        expect((await mouse(cell, 'mouseup')).defaultPrevented).toBe(false);
        expect((await mouse(cell, 'auxclick')).defaultPrevented).toBe(false);
        expect(client.tableRequests).toHaveLength(2);
    });

    it('leaves other mouse buttons and modified selection gestures untouched inside a nested table', async (): Promise<void> => {
        await render();
        await keyboardStepIn();
        const cell = button('{...}');
        const gridMouseDown = vi.fn();
        cell.addEventListener('mousedown', gridMouseDown);
        client.trpc.common.reportEvent.mutate.mockClear();

        for (const buttonNumber of [0, 1, 2, 4]) {
            for (const type of ['mousedown', 'mouseup', 'auxclick']) {
                expect((await mouse(cell, type, buttonNumber)).defaultPrevented).toBe(false);
            }
        }
        for (const modifiers of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }]) {
            expect((await mouse(cell, 'mousedown', 0, modifiers)).defaultPrevented).toBe(false);
        }
        expect(gridMouseDown).toHaveBeenCalledTimes(8);
        expect(client.tableRequests).toHaveLength(0);
        expect(client.trpc.common.reportEvent.mutate).not.toHaveBeenCalled();
    });

    it('ignores Back outside results and in Tree and JSON views even with a retained nested path', async (): Promise<void> => {
        await render();
        await keyboardStepIn();
        client.trpc.common.reportEvent.mutate.mockClear();

        expect((await mouse(button('Execute query'), 'mousedown')).defaultPrevented).toBe(false);
        await click(button('JSON view'));
        expect((await mouse(button('Table view'), 'mousedown')).defaultPrevented).toBe(false);
        await click(button('Table view'));
        await click(button('Tree view'));
        expect((await mouse(button('Tree cell'), 'mousedown')).defaultPrevented).toBe(false);
        expect(client.trpc.common.reportEvent.mutate).not.toHaveBeenCalledWith(
            expect.objectContaining({ eventName: 'stepIn' }),
        );
    });

    it('cancels pending keyboard step-in focus and uses the same step-up action as Level Up', async (): Promise<void> => {
        await render();
        const pending = await keyboardStepIn();
        expect((await mouse(button('{...}'), 'mousedown')).defaultPrevented).toBe(true);
        const back = client.tableRequests.pop();
        if (!back) {
            throw new Error('Missing step-up request');
        }
        await act(async () => {
            pending.resolve(nestedPage);
            back.resolve(rootPage);
        });
        await flush();
        expect(boundaries.latestTableProps?.page?.path).toEqual([]);
        expect(focusRequests()).toEqual([]);

        await keyboardStepIn();
        await click(button('Level up'));
        expect(client.tableRequests.at(-1)?.path).toEqual([]);
        expect(client.trpc.common.reportEvent.mutate).toHaveBeenCalledWith({
            eventName: 'stepIn',
            properties: { source: 'step-out-button' },
            measurements: { depth: 0 },
        });
    });
});

describe('CollectionView native value Copy', (): void => {
    const copyPageId = 'c0f1e4f0-d5f8-4a46-8896-b09f8fcded5a';
    const tablePage: TablePage = {
        ...rootPage,
        copyPageId,
        rows: rootPage.rows.map((row, copyRowIndex) => ({ ...row, copyRowIndex })),
    };
    const address = { view: 'table', pageId: copyPageId, rowIndex: 0, columnIndex: 1 } as const;
    const copyGridCell = client.trpc.mongoClusters.collectionView.copyGridCell.mutate;

    beforeEach((): void => {
        vi.useFakeTimers();
    });

    afterEach((): void => {
        vi.useRealTimers();
    });

    it.each([
        { isRemoteSession: false, expected: {} },
        {
            isRemoteSession: true,
            expected: { placeholder: 'DocumentDB: value not copied yet. Copy the cell again if you see this.' },
        },
    ])(
        'defers the addressed Table copy with isRemoteSession=$isRemoteSession',
        async ({ isRemoteSession, expected }): Promise<void> => {
            webviewConfiguration.isRemoteSession = isRemoteSession;
            await render(tablePage);

            expect(boundaries.latestTableProps?.startValueCopy?.(address)).toEqual(expected);
            expect(copyGridCell).not.toHaveBeenCalled();
            await Promise.resolve();
            expect(copyGridCell).not.toHaveBeenCalled();
            await vi.advanceTimersByTimeAsync(0);
            expect(copyGridCell).toHaveBeenCalledExactlyOnceWith(address);
        },
    );

    it('does not copy missing or stale Table values, including during keyboard step-in', async (): Promise<void> => {
        await render(tablePage);
        const startValueCopy = boundaries.latestTableProps?.startValueCopy;
        if (!startValueCopy) {
            throw new Error('Missing Table cell copy handler');
        }
        expect(startValueCopy({ ...address, pageId: 'stale' })).toBeUndefined();
        expect(startValueCopy({ ...address, columnIndex: 0 })).toBeUndefined();
        expect(startValueCopy({ ...address, columnIndex: 2 })).toBeUndefined();
        expect(startValueCopy({ ...address, rowIndex: 1 })).toBeUndefined();

        await keyboardStepIn();
        expect(boundaries.latestTableProps?.startValueCopy).toBeUndefined();
        expect(startValueCopy(address)).toBeUndefined();
        await vi.advanceTimersByTimeAsync(0);
        expect(copyGridCell).not.toHaveBeenCalled();
    });

    it('restores nested actions only after the host confirms the failed Find page', async (): Promise<void> => {
        await render();
        const displayed = {
            ...nestedPage,
            copyPageId,
            rows: nestedPage.rows.map((row, copyRowIndex) => ({ ...row, copyRowIndex, documentId: 'previous-id' })),
        };
        const stepIn = await keyboardStepIn();
        await act(async () => {
            stepIn.resolve(displayed);
            await Promise.resolve();
        });
        const rpc = client.trpc.mongoClusters.collectionView;
        rpc.runFindQuery.query.mockClear().mockRejectedValueOnce(new Error('invalid filter'));
        rpc.restoreFailedFindPage.mutate.mockResolvedValueOnce(true);
        await click(button('Find Query'));
        expect(rpc.restoreFailedFindPage.mutate).toHaveBeenCalledExactlyOnceWith(copyPageId);
        expect(boundaries.latestTableProps?.startValueCopy?.(address)).toEqual({});
        await vi.advanceTimersByTimeAsync(0);
        expect(copyGridCell).toHaveBeenCalledExactlyOnceWith(address);
        await click(button('Select row'));
        await click(button('View selected'));
        expect(rpc.viewDocumentById.mutate).toHaveBeenCalledExactlyOnceWith('previous-id');
        await click(button('Level up'));
        expect(client.tableRequests.at(-1)?.path).toEqual([]);
        expect(rpc.runFindQuery.query).toHaveBeenCalledTimes(1);
    });

    it('keeps the nested page visible but blocks stale copy and up navigation after a failed Find', async (): Promise<void> => {
        await render();
        const displayed = {
            ...nestedPage,
            copyPageId,
            rows: nestedPage.rows.map((row, copyRowIndex) => ({ ...row, copyRowIndex })),
        };
        const stepIn = await keyboardStepIn();
        await act(async () => stepIn.resolve(displayed));
        const startValueCopy = boundaries.latestTableProps?.startValueCopy;
        expect(startValueCopy?.(address)).toEqual({});
        await vi.advanceTimersByTimeAsync(0);
        expect(copyGridCell).toHaveBeenCalledExactlyOnceWith(address);
        copyGridCell.mockClear();

        const rpc = client.trpc.mongoClusters.collectionView;
        rpc.getCurrentPageAsTable.query.mockClear();
        rpc.runFindQuery.query.mockRejectedValueOnce(new Error('invalid filter'));
        await click(button('Find Query'));

        expect(client.trpc.common.displayErrorMessage.mutate).toHaveBeenCalledExactlyOnceWith({
            message: 'Error while running the query',
            modal: true,
            cause: 'invalid filter',
        });
        expect(host.querySelector('[data-table-path]')?.textContent).toBe('["details"]');
        expect(boundaries.latestTableProps?.page).toBe(displayed);
        expect(boundaries.latestTableProps?.startValueCopy).toBeUndefined();
        expect(startValueCopy?.(address)).toBeUndefined();
        await vi.advanceTimersByTimeAsync(0);
        expect(copyGridCell).not.toHaveBeenCalled();

        expect(button('Level up').disabled).toBe(true);
        expect(button('Root Level').disabled).toBe(true);
        await click(button('Level up'));
        await click(button('Root Level'));
        const cell = button('{...}');
        await act(async () => {
            cell.focus();
            cell.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true }));
            cell.dispatchEvent(new MouseEvent('mousedown', { button: 3, bubbles: true, cancelable: true }));
        });
        expect(host.querySelector('[data-table-path]')?.textContent).toBe('["details"]');
        expect(rpc.getCurrentPageAsTable.query).not.toHaveBeenCalled();

        client.tableResults.push(rootPage);
        await click(button('Execute query'));
        expect(rpc.getCurrentPageAsTable.query).toHaveBeenCalledExactlyOnceWith([]);
        expect(host.querySelector('[data-table-path]')?.textContent).toBe('[]');
        expect(boundaries.latestTableProps?.page).toBe(rootPage);
    });

    it('copies an existing Tree value with empty display text but not a label, absent node, or stale page', async (): Promise<void> => {
        const treePageId = 'tree-page';
        webviewConfiguration.initialDocumentView = Views.TREE;
        client.trpc.mongoClusters.collectionView.getCurrentPageAsTree.query.mockResolvedValueOnce({
            copyPageId: treePageId,
            nodes: [
                {
                    key: '[0]',
                    parentKey: null,
                    depth: 0,
                    field: 'empty',
                    value: { display: '', type: 'string' },
                    expandable: false,
                },
            ],
        });
        await render();
        const startValueCopy = boundaries.latestTreeProps?.startValueCopy;
        if (!startValueCopy) {
            throw new Error('Missing Tree cell copy handler');
        }
        const treeAddress = { view: 'tree', pageId: treePageId, nodeIndex: 0, column: 'value' } as const;
        expect(startValueCopy({ ...treeAddress, column: 'field' })).toBeUndefined();
        expect(startValueCopy({ ...treeAddress, nodeIndex: 1 })).toBeUndefined();
        expect(startValueCopy({ ...treeAddress, pageId: 'stale' })).toBeUndefined();
        expect(startValueCopy(treeAddress)).toEqual({});
        expect(copyGridCell).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(0);
        expect(copyGridCell).toHaveBeenCalledExactlyOnceWith(treeAddress);
    });

    describe('CollectionView Find path reset', (): void => {
        it.each([
            ['Find Query', 'button'],
            ['Execute query', 'shortcut'],
        ])('commits Root once the new Table page arrives via %s', async (trigger, ui): Promise<void> => {
            await render();
            const stepIn = await keyboardStepIn();
            await act(async () => stepIn.resolve(nestedPage));
            const rpc = client.trpc.mongoClusters.collectionView;
            rpc.getCurrentPageAsTable.query.mockClear();

            client.tableResults.push(nestedPage);
            await click(button('Next page'));
            expect(rpc.getCurrentPageAsTable.query).toHaveBeenCalledExactlyOnceWith(['details']);
            expect(host.querySelector('[data-table-path]')?.textContent).toBe('["details"]');
            rpc.getCurrentPageAsTable.query.mockClear();
            rpc.runFindQuery.query.mockClear();

            await click(button(trigger));
            expect(rpc.runFindQuery.query).toHaveBeenCalledExactlyOnceWith({
                filter: '{  }',
                project: '{  }',
                sort: '{  }',
                skip: 0,
                limit: 0,
                pageNumber: 1,
                pageSize: 50,
                executionIntent: 'initial',
            });
            expect(client.trpc.common.reportEvent.mutate).toHaveBeenCalledWith({
                eventName: 'executeQuery',
                properties: { ui },
                measurements: { queryLength: 4 },
            });
            expect(rpc.getCurrentPageAsTable.query).toHaveBeenCalledExactlyOnceWith([]);
            expect(host.querySelector('[data-table-path]')?.textContent).toBe('["details"]');
            expect(boundaries.latestTableProps?.page).toBe(nestedPage);

            await act(async () => client.tableRequests[0].resolve(rootPage));
            expect(host.querySelector('[data-table-path]')?.textContent).toBe('[]');
            expect(boundaries.latestTableProps?.page).toBe(rootPage);
            expect(rpc.getCurrentPageAsTable.query).toHaveBeenCalledExactlyOnceWith([]);
        });

        it('carries a pending Find reset across pagination, but keeps the path on regular pagination', async (): Promise<void> => {
            await render();
            const stepIn = await keyboardStepIn();
            await act(async () => stepIn.resolve(nestedPage));
            await click(button('Find Query'));
            const obsolete = client.tableRequests[0];
            expect(obsolete?.path).toEqual([]);

            const rpc = client.trpc.mongoClusters.collectionView;
            await click(button('Next page'));
            const current = client.tableRequests[1];
            expect(current?.path).toEqual([]);
            expect(rpc.runFindQuery.query).toHaveBeenLastCalledWith(
                expect.objectContaining({ pageNumber: 2, executionIntent: 'initial' }),
            );
            await act(async () => obsolete.resolve({ ...rootPage, copyPageId: 'obsolete' }));
            expect(host.querySelector('[data-table-path]')?.textContent).toBe('["details"]');
            expect(boundaries.latestTableProps?.page).toBe(nestedPage);

            await act(async () => current.resolve(rootPage));
            expect(host.querySelector('[data-table-path]')?.textContent).toBe('[]');
            expect(boundaries.latestTableProps?.page).toBe(rootPage);
            expect(client.tableRequests.map(({ path }) => path)).toEqual([[], []]);
            client.tableRequests.length = 0;

            const stepIntoFindResults = await keyboardStepIn();
            await act(async () => stepIntoFindResults.resolve(nestedPage));
            rpc.getCurrentPageAsTable.query.mockClear();
            client.tableResults.push(nestedPage);
            await click(button('Next page'));
            expect(rpc.getCurrentPageAsTable.query).toHaveBeenCalledExactlyOnceWith(['details']);
            expect(host.querySelector('[data-table-path]')?.textContent).toBe('["details"]');
            expect(boundaries.latestTableProps?.page).toBe(nestedPage);
        });

        it('commits Root on a same-query view-switch retry after the first Root page fails', async (): Promise<void> => {
            await render();
            const stepIn = await keyboardStepIn();
            await act(async () => stepIn.resolve(nestedPage));
            const runFind = client.trpc.mongoClusters.collectionView.runFindQuery.query;
            runFind.mockClear();

            await click(button('Find Query'));
            const first = client.tableRequests[0];
            expect(first?.path).toEqual([]);
            await act(async () => first.reject(new Error('root page failed')));
            expect(client.trpc.common.displayErrorMessage.mutate).toHaveBeenCalledExactlyOnceWith({
                message: 'Error while loading the data',
                modal: false,
                cause: 'root page failed',
            });
            expect(button('Level up').disabled).toBe(true);
            expect(host.querySelector('[data-table-path]')?.textContent).toBe('["details"]');
            expect(boundaries.latestTableProps?.page).toBe(nestedPage);

            await click(button('Switch to Tree'));
            await click(button('Switch to Table'));
            const retry = client.tableRequests[1];
            expect(retry?.path).toEqual([]);
            expect(host.querySelector('[data-table-path]')?.textContent).toBe('["details"]');
            await act(async () => retry.resolve(rootPage));

            expect(host.querySelector('[data-table-path]')?.textContent).toBe('[]');
            expect(boundaries.latestTableProps?.page).toBe(rootPage);
            expect(client.tableRequests.map(({ path }) => path)).toEqual([[], []]);
            expect(runFind).toHaveBeenCalledTimes(1);
        });

        it('commits Root when Go to start retries a failed Root page on page one', async (): Promise<void> => {
            await render();
            const stepIn = await keyboardStepIn();
            await act(async () => stepIn.resolve(nestedPage));
            const runFind = client.trpc.mongoClusters.collectionView.runFindQuery.query;
            runFind.mockClear();

            await click(button('Find Query'));
            const first = client.tableRequests[0];
            expect(first.path).toEqual([]);
            await act(async () => first.reject(new Error('root page failed')));

            await click(button('Go to start'));
            expect(runFind).toHaveBeenCalledTimes(2);
            expect(runFind).toHaveBeenLastCalledWith(expect.objectContaining({ pageNumber: 1 }));
            const retry = client.tableRequests[1];
            expect(retry.path).toEqual([]);
            expect(host.querySelector('[data-table-path]')?.textContent).toBe('["details"]');
            expect(boundaries.latestTableProps?.page).toBe(nestedPage);

            await act(async () => retry.resolve(rootPage));
            expect(host.querySelector('[data-table-path]')?.textContent).toBe('[]');
            expect(boundaries.latestTableProps?.page).toBe(rootPage);
        });

        it('applies only the current Root page when switching views during a Find page load', async (): Promise<void> => {
            await render();
            const stepIn = await keyboardStepIn();
            await act(async () => stepIn.resolve(nestedPage));
            await click(button('Find Query'));
            const obsolete = client.tableRequests[0];
            expect(obsolete?.path).toEqual([]);

            await click(button('Switch to Tree'));
            await click(button('Switch to Table'));
            const current = client.tableRequests[1];
            expect(current?.path).toEqual([]);
            await act(async () => obsolete.resolve({ ...rootPage, copyPageId: 'obsolete' }));
            expect(host.querySelector('[data-table-path]')?.textContent).toBe('["details"]');
            expect(boundaries.latestTableProps?.page).toBe(nestedPage);

            await act(async () => current.resolve(rootPage));
            expect(host.querySelector('[data-table-path]')?.textContent).toBe('[]');
            expect(boundaries.latestTableProps?.page).toBe(rootPage);
            expect(client.tableRequests.map(({ path }) => path)).toEqual([[], []]);
        });
    });

    it('reports a rejected copy mutation as an unexpected error', async (): Promise<void> => {
        copyGridCell.mockRejectedValueOnce(new Error('transport failed'));
        await render(tablePage);

        expect(boundaries.latestTableProps?.startValueCopy?.(address)).toEqual({});
        await vi.advanceTimersByTimeAsync(0);

        expect(copyGridCell).toHaveBeenCalledExactlyOnceWith(address);
        expect(client.trpc.common.displayErrorMessage.mutate).toHaveBeenCalledExactlyOnceWith({
            message: 'An unexpected error occurred',
            modal: false,
            cause: '',
        });
    });
});

describe('CollectionView column width cache', (): void => {
    it('keeps one cache across paging, unexecuted edits and view switches', async (): Promise<void> => {
        await render();
        const cache = tableWidthCache();
        const manualWidths = new Map<string, ColumnWidth>([['details', { type: 'resized', width: 420 }]]);
        cache.byPath.set('[]', manualWidths);

        await click(button('Edit query text'));
        await click(button('Execute query'));
        await click(button('Next page'));
        expect(tableWidthCache()).toBe(cache);
        expect(cache.byPath.get('[]')).toBe(manualWidths);

        await click(button('JSON view'));
        await click(button('Table view'));
        expect(tableWidthCache()).toBe(cache);
        expect(cache.byPath.get('[]')).toBe(manualWidths);
    });

    it('clears executed-query widths even while Table is unmounted', async (): Promise<void> => {
        await render();
        const cache = tableWidthCache();
        cache.byPath.set('[]', new Map<string, ColumnWidth>([['details', { type: 'resized', width: 420 }]]));

        await click(button('JSON view'));
        await click(button('Run other query'));
        expect(cache.byPath.size).toBe(0);
        cache.byPath.set('["details"]', new Map<string, ColumnWidth>([['nested', { type: 'resized', width: 260 }]]));

        await click(button('Run other query'));
        expect(cache.byPath.size).toBe(0);
        await click(button('Table view'));
        expect(tableWidthCache()).toBe(cache);
        expect(cache.byPath.size).toBe(0);
    });

    it('scopes each table page to its executed query and path when the page arrives', async (): Promise<void> => {
        await render();
        const rootScope = boundaries.latestTableProps?.widthScope;
        expect(rootScope?.pathKey).toBe('[]');

        const request = await keyboardStepIn();
        expect(boundaries.latestTableProps?.widthScope).toBe(rootScope);
        await act(async () => request.resolve(nestedPage));
        await flush();
        const nestedScope = boundaries.latestTableProps?.widthScope;
        expect(nestedScope).toEqual({ queryKey: rootScope?.queryKey, pathKey: '["details"]' });

        await click(button('JSON view'));
        await click(button('Run other query'));
        await click(button('Table view'));
        expect(boundaries.latestTableProps?.widthScope).toBe(nestedScope);

        client.tableResults.push(rootPage);
        await click(button('Root'));
        expect(boundaries.latestTableProps?.widthScope).toEqual({
            queryKey: expect.stringContaining('{ query: 2 }') as unknown,
            pathKey: '[]',
        });
    });
});

describe('CollectionView grid entry hint', (): void => {
    it('announces once per confirmed grid entry and not on internal moves', async (): Promise<void> => {
        await render();
        const objectCell = button('{...}');
        const header = button('Details header');
        const picker = button('Table View');

        await act(async () => objectCell.focus());
        await flush();
        await act(async () => header.focus());
        await flush();
        expect(politeHints()).toEqual(['Press Escape to leave the table.']);

        await act(async () => picker.focus());
        await flush();
        await act(async () => objectCell.focus());
        await flush();
        expect(politeHints()).toEqual(['Press Escape to leave the table.', 'Press Escape to leave the table.']);
    });

    it('does not rearm for null-related-target blur and focus', async (): Promise<void> => {
        await render();
        const objectCell = button('{...}');
        const header = button('Details header');
        await act(async () => objectCell.focus());
        await flush();

        await act(async () => {
            objectCell.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }));
            header.dispatchEvent(new FocusEvent('focusin', { bubbles: true, relatedTarget: null }));
        });
        await flush();

        expect(politeHints()).toEqual(['Press Escape to leave the table.']);
    });

    it('freezes selected-entry wording through selection-first and held Escape', async (): Promise<void> => {
        await render();
        await click(button('Select row'));
        const objectCell = button('{...}');
        const picker = button('Table View');
        await act(async () => objectCell.focus());
        await flush();

        expect(politeHints()).toEqual(['Press Escape to clear the selection, then again to leave the table.']);
        await pressEscape(objectCell, false);
        expect(document.activeElement).toBe(objectCell);
        expect(politeHints()).toEqual(['Press Escape to clear the selection, then again to leave the table.']);
        await pressEscape(objectCell, true);
        expect(document.activeElement).toBe(objectCell);
        await pressEscape(objectCell, false);
        expect(document.activeElement).toBe(picker);
    });

    it('announces and exits the tree grid', async (): Promise<void> => {
        await render();
        await click(button('Tree view'));
        const treeCell = button('Tree cell');
        const picker = button('Table View');
        await act(async () => treeCell.focus());
        await flush();

        expect(politeHints()).toEqual(['Press Escape to leave the tree.']);
        await pressEscape(treeCell, false);
        expect(document.activeElement).toBe(picker);
    });

    it('returns focus to the view picker after escaping the JSON editor', async (): Promise<void> => {
        await render();
        await click(button('JSON view'));
        const picker = button('Table View');

        await click(button('Escape JSON editor'));

        expect(document.activeElement).toBe(picker);
    });
});

describe('TDD: CollectionView keyboard step-in focus intent', (): void => {
    it('sets focus only for the matching successful claimed request and cleans its listener', async (): Promise<void> => {
        const add = vi.spyOn(document, 'addEventListener');
        const remove = vi.spyOn(document, 'removeEventListener');
        await render();
        const request = await keyboardStepIn();
        const listenerCall = add.mock.calls.find((call) => call[0] === 'focusin');
        expect(listenerCall?.[2]).toBe(true);

        await act(async () => request.resolve(nestedPage));
        await flush();

        expect(focusRequests()).toEqual([{ page: nestedPage, rowKey: 'pos:0' }]);
        expect(remove).toHaveBeenCalledWith('focusin', listenerCall?.[1], true);
        add.mockRestore();
        remove.mockRestore();
    });

    it('does not revive an intent when a failed request is followed by retry', async (): Promise<void> => {
        await render();
        const failed = await keyboardStepIn();
        await act(async () => failed.reject(new Error('table failed')));
        await flush();

        await click(button('Next page'));
        const retry = client.tableRequests.shift();
        if (!retry) {
            throw new Error('Missing retry request');
        }
        expect(retry.path).toEqual(failed.path);
        await act(async () => retry.resolve(nestedPage));
        await flush();

        expect(focusRequests()).toEqual([]);
    });

    it('cancels an old intent when a newer query claims the same destination path', async (): Promise<void> => {
        await render();
        const old = await keyboardStepIn();
        await click(button('Next page'));
        const newer = client.tableRequests.shift();
        if (!newer) {
            throw new Error('Missing newer same-path request');
        }
        expect(newer.path).toEqual(old.path);

        await act(async () => old.resolve(nestedPage));
        await flush();
        const newerPage = { ...nestedPage, rows: nestedPage.rows.map((row) => ({ ...row })) };
        await act(async () => newer.resolve(newerPage));
        await flush();

        expect(focusRequests()).toEqual([]);
    });

    it('cancels the intent when navigation changes away from its destination', async (): Promise<void> => {
        await render();
        const intended = await keyboardStepIn();
        await click(button('Root'));
        const rootRequest = client.tableRequests.shift();
        if (!rootRequest) {
            throw new Error('Missing root navigation request');
        }
        await act(async () => {
            intended.resolve(nestedPage);
            rootRequest.resolve(rootPage);
        });
        await flush();

        expect(focusRequests()).toEqual([]);
    });

    it('permanently cancels on outside focus even if focus later returns', async (): Promise<void> => {
        const add = vi.spyOn(document, 'addEventListener');
        const remove = vi.spyOn(document, 'removeEventListener');
        await render();
        const request = await keyboardStepIn();
        const picker = host.querySelector<HTMLButtonElement>('[aria-label="Select view type"]');
        const objectCell = button('{...}');
        if (!picker) {
            throw new Error('Missing view picker');
        }

        await act(async () => {
            picker.focus();
            objectCell.focus();
            request.resolve(nestedPage);
        });
        await flush();

        const listenerCall = add.mock.calls.find((call) => call[0] === 'focusin');
        expect(remove).toHaveBeenCalledWith('focusin', listenerCall?.[1], true);
        expect(focusRequests()).toEqual([]);
        add.mockRestore();
        remove.mockRestore();
    });

    it('does not create a focus intent for pointer step-in', async (): Promise<void> => {
        const add = vi.spyOn(document, 'addEventListener');
        await render();
        await click(button('Pointer step-in'));
        const request = client.tableRequests.shift();
        if (!request) {
            throw new Error('Missing pointer step-in request');
        }
        await act(async () => request.resolve(nestedPage));
        await flush();

        expect(add.mock.calls.filter((call) => call[0] === 'focusin')).toEqual([]);
        expect(focusRequests()).toEqual([]);
        add.mockRestore();
    });

    it('removes a pending focus listener on unmount', async (): Promise<void> => {
        const add = vi.spyOn(document, 'addEventListener');
        const remove = vi.spyOn(document, 'removeEventListener');
        await render();
        await keyboardStepIn();
        const listenerCall = add.mock.calls.find((call) => call[0] === 'focusin');

        await act(async () => root.unmount());
        mounted = false;

        expect(remove).toHaveBeenCalledWith('focusin', listenerCall?.[1], true);
        add.mockRestore();
        remove.mockRestore();
    });
});
