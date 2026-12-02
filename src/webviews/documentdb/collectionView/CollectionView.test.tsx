/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom

import { act, type ReactNode, type Ref } from 'react';
import { type ColumnWidth } from 'react-data-grid';
import { createRoot, type Root } from 'react-dom/client'; // eslint-disable-line import/no-internal-modules
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fieldColumnKey, ROOT_ID_COLUMN_KEY, type ColumnKey, type TablePage } from '../../../utils/documentGrid/types';
import { CollectionView } from './CollectionView';
import { Views } from './collectionViewContext';
import { type DataViewPanelTableFocusRequest } from './components/resultsTab/DataViewPanelTable';
import { type ColumnWidthCache, type ColumnWidthScope } from './components/resultsTab/useStableColumnWidths';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface DeferredTableRequest {
    readonly path: readonly string[];
    readonly resolve: (page: TablePage) => void;
    readonly reject: (error: unknown) => void;
}

interface TableHostProps {
    readonly page: TablePage | undefined;
    readonly focusRequest?: DataViewPanelTableFocusRequest;
    readonly selectedRowKeys: readonly string[];
    readonly onSelectedRowKeysChange: (rowKeys: readonly string[]) => void;
    readonly onStepIn: (rowKey: string, columnKey: ColumnKey, gesture: 'keyboard' | 'pointer') => void;
    readonly columnWidthCache: ColumnWidthCache;
    readonly widthScope?: ColumnWidthScope;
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
    latestTableProps: undefined as TableHostProps | undefined,
    announcerMounts: [] as {
        readonly message: string;
        readonly politeness: 'polite' | 'assertive' | undefined;
        readonly when: boolean;
    }[],
}));

const webviewConfiguration = vi.hoisted(() => ({
    disableHighlightOnHover: false,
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
                    deleteDocumentsById: { mutate: vi.fn(async (): Promise<boolean> => true) },
                    editDocumentById: mutation(),
                    getCurrentPageAsJson: { query: vi.fn(async (): Promise<string[]> => []) },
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
                    getCurrentPageAsTree: { query: vi.fn(async (): Promise<[]> => []) },
                    getFieldCompletionData: { query: vi.fn(async (): Promise<[]> => []) },
                    queryInsights: {
                        getQueryInsightsStage1: {
                            query: vi.fn(
                                async (): Promise<never> =>
                                    Promise.reject(new Error('Query Insights is not used in this test')),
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
        initialDocumentView: Views.TABLE,
        defaultPageSize: 50,
        enableAIQueryGeneration: false,
        disableHighlightOnHover: webviewConfiguration.disableHighlightOnHover,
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
vi.mock('../../query-language-support', () => ({ setCompletionContext: vi.fn() }));
vi.mock('@fluentui/react-icons', () => ({ EmojiRegular: (): null => null }));
vi.mock('@fluentui/react-components', () => ({
    Button: ({ children }: { readonly children?: ReactNode }): React.JSX.Element => <button>{children}</button>,
    ProgressBar: (): React.JSX.Element => <div role="progressbar" />,
    Tab: ({ children }: { readonly children?: ReactNode }): React.JSX.Element => <button>{children}</button>,
    TabList: ({ children }: { readonly children?: ReactNode }): React.JSX.Element => <div>{children}</div>,
}));
vi.mock('./components/queryEditor/QueryEditor', () => ({
    QueryEditor: ({ onExecuteRequest }: { readonly onExecuteRequest: () => void }): React.JSX.Element => (
        <button type="button" onClick={onExecuteRequest}>
            Execute query
        </button>
    ),
}));
vi.mock('./components/resultsTab/DataViewPanelTable', async () => {
    const { useContext } = await import('react');
    const { CollectionViewContext: ActualContext } = await import('./collectionViewContext');
    return {
        DataViewPanelTable: (props: TableHostProps): React.JSX.Element => {
            boundaries.latestTableProps = props;
            const [, setContext] = useContext(ActualContext);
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
                                    executionIntent: 'pagination',
                                },
                            }))
                        }
                    >
                        Next page
                    </button>
                </div>
            );
        },
    };
});
vi.mock('./components/resultsTab/DataViewPanelTree', () => ({
    DataViewPanelTree: (): React.JSX.Element => (
        <div role="treegrid">
            <button type="button" role="gridcell">
                Tree cell
            </button>
        </div>
    ),
}));
vi.mock('./components/resultsTab/DataViewPanelJSON', async () => {
    const { useContext } = await import('react');
    const { CollectionViewContext: ActualContext } = await import('./collectionViewContext');
    return {
        DataViewPanelJSON: (): React.JSX.Element => {
            const [, setContext] = useContext(ActualContext);
            return (
                <div>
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
    CollectionQueryActionBar: (): React.JSX.Element => <div />,
}));
vi.mock('./components/toolbar/ToolbarDocumentManipulation', () => ({
    ToolbarDocumentManipulation: (): React.JSX.Element => <div />,
}));
vi.mock('./components/toolbar/ToolbarTableNavigation', () => ({
    ToolbarTableNavigation: ({ onLevelUp }: { readonly onLevelUp: () => void }): React.JSX.Element => (
        <button type="button" onClick={onLevelUp}>
            Level up
        </button>
    ),
}));
vi.mock('./components/toolbar/ToolbarViewNavigation', () => ({
    ToolbarViewNavigation: (): React.JSX.Element => <div />,
}));
vi.mock('./components/toolbar/ViewSwitcher', () => ({
    ViewSwitcher: ({ focusTargetRef }: { readonly focusTargetRef?: Ref<HTMLButtonElement> }): React.JSX.Element => (
        <button ref={focusTargetRef} type="button" aria-label="Select view type">
            Table View
        </button>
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

async function render(): Promise<void> {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    mounted = true;
    client.tableResults.push(rootPage);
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

function focusRequests(): readonly DataViewPanelTableFocusRequest[] {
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
    boundaries.latestTableProps = undefined;
    boundaries.announcerMounts.length = 0;
    webviewConfiguration.disableHighlightOnHover = false;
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

        await click(button('Execute query'));
        const retry = client.tableRequests.shift();
        if (!retry) {
            throw new Error('Missing retry request');
        }
        await act(async () => retry.resolve(nestedPage));
        await flush();

        expect(focusRequests()).toEqual([]);
    });

    it('cancels an old intent when a newer query claims the same destination path', async (): Promise<void> => {
        await render();
        const old = await keyboardStepIn();
        await click(button('Execute query'));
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
