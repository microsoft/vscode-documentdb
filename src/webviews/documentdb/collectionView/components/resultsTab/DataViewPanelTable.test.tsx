/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom

import { act, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import {
    type Column,
    type ColumnWidth,
    type DataGridHandle,
    type DataGridProps,
    type RenderRowProps,
} from 'react-data-grid';
import { createRoot, type Root } from 'react-dom/client'; // eslint-disable-line import/no-internal-modules
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    fieldColumnKey,
    getCell,
    ROOT_ID_COLUMN_KEY,
    type ColumnKey,
    type TablePage,
    type TableRow,
} from '../../../../../utils/documentGrid/types';
import {
    CollectionViewContext,
    DefaultCollectionViewContext,
    type CollectionViewContextType,
} from '../../collectionViewContext';
import { DataViewPanelTable, type DataViewPanelTableFocusRequest } from './DataViewPanelTable';
import { MAX_COLUMN_WIDTH } from './collectionViewColumnContextMenu';
import {
    columnWidthQueryKey,
    columnWidthScope,
    createColumnWidthCache,
    resetColumnWidthCache,
    type ColumnWidthCache,
    type ColumnWidthScope,
} from './useStableColumnWidths';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const rdg = vi.hoisted(() => ({
    setActivePosition: vi.fn(),
    onColumnWidthsChange: undefined as DataGridProps<TableRow>['onColumnWidthsChange'],
    columnWidths: undefined as DataGridProps<TableRow>['columnWidths'],
}));

vi.mock('@vscode/l10n', () => ({ t: (message: string): string => message }));
vi.mock('react-data-grid', async () => {
    const React = await import('react');

    const Row = ({
        children,
        onKeyDown,
        rowIdx,
    }: {
        readonly children: ReactNode;
        readonly onKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => void;
        readonly rowIdx: number;
    }): React.JSX.Element => (
        <div role="row" aria-rowindex={rowIdx + 2} onKeyDown={onKeyDown} tabIndex={-1}>
            {children}
        </div>
    );

    const DataGrid = React.forwardRef<DataGridHandle, DataGridProps<TableRow>>(function MockDataGrid(props, ref) {
        React.useLayoutEffect(() => {
            rdg.onColumnWidthsChange = props.onColumnWidthsChange;
            rdg.columnWidths = props.columnWidths;
        });
        const elementRef = React.useRef<HTMLDivElement>(null);
        React.useImperativeHandle(
            ref,
            (): DataGridHandle => ({
                element: elementRef.current,
                scrollToCell: vi.fn(),
                setActivePosition: rdg.setActivePosition,
            }),
        );
        const leafColumns = props.columns.map((column): Column<TableRow> => {
            if (!('key' in column)) {
                throw new Error('Unexpected column group in DataViewPanelTable');
            }
            return column;
        });

        return (
            <div ref={elementRef} role="grid">
                <div role="row">
                    {leafColumns.map((column, columnIdx) => (
                        <button
                            key={String(column.key)}
                            type="button"
                            role="columnheader"
                            aria-colindex={columnIdx + 1}
                        >
                            <span>{String(column.name)}</span>
                            <div className="rdg-resize-handle" />
                        </button>
                    ))}
                </div>
                {leafColumns.map((column) => (
                    <div key={`measure-${column.key}`} data-measuring-cell-key={column.key} />
                ))}
                {props.rows.slice(0, 20).map((row, rowIdx) => {
                    const children = leafColumns.map((column, columnIdx) => (
                        <button
                            key={String(column.key)}
                            type="button"
                            role="gridcell"
                            aria-colindex={columnIdx + 1}
                            onDoubleClick={(event): void => {
                                const args = {
                                    row,
                                    column: { ...column, idx: columnIdx },
                                } as Parameters<NonNullable<DataGridProps<TableRow>['onCellDoubleClick']>>[0];
                                props.onCellDoubleClick?.(
                                    args,
                                    event as unknown as Parameters<
                                        NonNullable<DataGridProps<TableRow>['onCellDoubleClick']>
                                    >[1],
                                );
                            }}
                        >
                            {getCell(row, column.key as ColumnKey)?.display ?? ''}
                        </button>
                    ));
                    const rowProps = { row, rowIdx, children } as unknown as RenderRowProps<TableRow, unknown>;
                    return props.renderers?.renderRow?.(row.rowKey, rowProps);
                })}
            </div>
        );
    });

    return {
        Cell: ({ children }: { readonly children?: ReactNode }): React.JSX.Element => <div>{children}</div>,
        DataGrid,
        Row,
    };
});

const idColumn = { key: ROOT_ID_COLUMN_KEY, label: '_id' } as const;
const detailsColumn = { key: fieldColumnKey('details'), label: 'details' } as const;

function page(rows: readonly TableRow[], path: readonly string[] = ['details']): TablePage {
    return {
        path,
        columns: [idColumn, detailsColumn],
        rows,
    };
}

const firstRow: TableRow = {
    rowKey: 'id:"first"',
    documentId: '"first"',
    cells: {
        [ROOT_ID_COLUMN_KEY]: { display: 'first', type: 'string' },
        [detailsColumn.key]: { display: '{...}', type: 'object' },
    },
};
const positionalRow: TableRow = {
    rowKey: 'pos:0',
    cells: {
        [detailsColumn.key]: { display: '{...}', type: 'object' },
    },
};

let host: HTMLDivElement;
let root: Root;
let columnWidthCache: ColumnWidthCache;
const startValueCopy = vi.fn();
let resizeObservers: Array<{
    readonly callback: ResizeObserverCallback;
    readonly targets: Set<Element>;
}>;
const outsideElements: HTMLElement[] = [];

async function render(
    currentPage: TablePage,
    focusRequest?: DataViewPanelTableFocusRequest,
    onStepIn: (
        rowKey: string,
        columnKey: TablePage['columns'][number]['key'],
        gesture: 'keyboard' | 'pointer',
    ) => void = vi.fn(),
    onSelectedRowKeysChange: (rowKeys: readonly string[]) => void = vi.fn(),
    contextOverride: Partial<CollectionViewContextType> = {},
    widthScope: ColumnWidthScope = columnWidthScope(DefaultCollectionViewContext.activeQuery, currentPage.path),
): Promise<void> {
    await act(async () => {
        root.render(
            <CollectionViewContext.Provider
                value={[{ ...DefaultCollectionViewContext, isFirstTimeLoad: false, ...contextOverride }, vi.fn()]}
            >
                <DataViewPanelTable
                    page={currentPage}
                    selectedRowKeys={[]}
                    onSelectedRowKeysChange={onSelectedRowKeysChange}
                    onStepIn={onStepIn}
                    columnResizeSessionId="session-table"
                    columnWidthCache={columnWidthCache}
                    widthScope={widthScope}
                    focusRequest={focusRequest}
                    startValueCopy={startValueCopy}
                />
            </CollectionViewContext.Provider>,
        );
    });
}

function gridCell(name: string): HTMLElement {
    const cell = [...host.querySelectorAll<HTMLElement>('[role="gridcell"]')].find(
        (candidate): boolean => candidate.textContent === name,
    );
    if (!cell) {
        throw new Error(`Missing grid cell: ${name}`);
    }
    return cell;
}

function rect(width: number): DOMRect {
    return {
        bottom: 20,
        height: 20,
        left: 0,
        right: width,
        top: 0,
        width,
        x: 0,
        y: 0,
        toJSON: (): object => ({}),
    };
}

function header(label: string): HTMLElement {
    const result = [...host.querySelectorAll<HTMLElement>('[role="columnheader"]')].find(
        (candidate) => candidate.textContent === label,
    );
    if (!result) {
        throw new Error(`Missing column header: ${label}`);
    }
    return result;
}

async function sendResizeMessage(data: object): Promise<void> {
    await act(async () => {
        window.dispatchEvent(new MessageEvent('message', { data }));
        await Promise.resolve();
    });
}

function focusElsewhere(): HTMLButtonElement {
    const outside = document.createElement('button');
    outside.textContent = 'outside';
    document.body.appendChild(outside);
    outsideElements.push(outside);
    outside.focus();
    expect(document.activeElement).toBe(outside);
    return outside;
}

function openContextMenu(target: Element): MouseEvent {
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    return event;
}

function stampedContext(element: HTMLElement): Record<string, unknown> {
    const raw = element.dataset.vscodeContext;
    if (raw === undefined) {
        throw new Error('Missing data-vscode-context');
    }
    return JSON.parse(raw) as Record<string, unknown>;
}

function notifyPaneResize(inlineSize: number): void {
    const grid = host.querySelector<HTMLElement>('[role="grid"]');
    if (!grid) {
        throw new Error('Missing grid');
    }
    act(() => {
        for (const observer of resizeObservers.filter((candidate) => candidate.targets.has(grid))) {
            observer.callback(
                [
                    {
                        borderBoxSize: [{ inlineSize, blockSize: 100 }],
                        contentBoxSize: [{ inlineSize, blockSize: 100 }],
                        contentRect: rect(inlineSize),
                        devicePixelContentBoxSize: [{ inlineSize, blockSize: 100 }],
                        target: grid,
                    },
                ],
                observer as unknown as ResizeObserver,
            );
        }
    });
}

function copyFrom(target: Node): {
    readonly event: Event;
    readonly setData: ReturnType<typeof vi.fn>;
} {
    const setData = vi.fn();
    const event = new Event('copy', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: { setData } });
    target.dispatchEvent(event);
    return { event, setData };
}

beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    rdg.setActivePosition.mockReset();
    startValueCopy.mockReset();
    rdg.onColumnWidthsChange = undefined;
    rdg.columnWidths = undefined;
    columnWidthCache = createColumnWidthCache();
    resetColumnWidthCache(columnWidthCache, columnWidthQueryKey(DefaultCollectionViewContext.activeQuery));
    resizeObservers = [];
    vi.stubGlobal(
        'ResizeObserver',
        class {
            public readonly targets = new Set<Element>();
            public readonly observe = vi.fn((target: Element): void => {
                this.targets.add(target);
            });
            public readonly disconnect = vi.fn();
            public constructor(public readonly callback: ResizeObserverCallback) {
                resizeObservers.push(this);
            }
        },
    );
});

afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    for (const element of outsideElements.splice(0)) {
        element.remove();
    }
    vi.unstubAllGlobals();
});

describe('TDD: DataViewPanelTable keyboard step-in focus', (): void => {
    it('settles a matching page once by row key after reordering and for positional rows', async (): Promise<void> => {
        const reordered = page([firstRow, positionalRow]);
        const request = { page: reordered, rowKey: positionalRow.rowKey };
        await render(reordered);
        gridCell('first').focus();
        await render(reordered, request);

        expect(rdg.setActivePosition).toHaveBeenCalledTimes(1);
        expect(rdg.setActivePosition).toHaveBeenCalledWith({ idx: 0, rowIdx: 1 }, { shouldFocus: true });

        await render(reordered, request);
        expect(rdg.setActivePosition).toHaveBeenCalledTimes(1);
    });

    it('suppresses stale page, missing row and outside-focus requests without changing selection', async (): Promise<void> => {
        const selected = vi.fn();
        const current = page([firstRow]);
        const stale = page([firstRow], []);
        const outside = document.createElement('button');
        document.body.appendChild(outside);
        outside.focus();
        await render(current, { page: stale, rowKey: firstRow.rowKey }, vi.fn(), selected);
        await render(current, { page: current, rowKey: 'missing' }, vi.fn(), selected);
        await render(current, { page: current, rowKey: firstRow.rowKey }, vi.fn(), selected);
        outside.remove();

        expect(rdg.setActivePosition).not.toHaveBeenCalled();
        expect(selected).not.toHaveBeenCalled();
    });

    it('allows focus restoration from body and preserves the no-selection side effect', async (): Promise<void> => {
        const selected = vi.fn();
        const current = page([firstRow]);
        (document.activeElement as HTMLElement | null)?.blur();
        await render(current, { page: current, rowKey: firstRow.rowKey }, vi.fn(), selected);

        expect(rdg.setActivePosition).toHaveBeenCalledWith({ idx: 0, rowIdx: 0 }, { shouldFocus: true });
        expect(selected).not.toHaveBeenCalled();
    });

    it('distinguishes keyboard and pointer step-in gestures', async (): Promise<void> => {
        const onStepIn = vi.fn();
        await render(page([firstRow]), undefined, onStepIn);
        const objectCell = gridCell('{...}');
        objectCell.focus();

        await act(async () => {
            objectCell.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
            objectCell.dispatchEvent(new MouseEvent('dblclick', { button: 0, bubbles: true, cancelable: true }));
        });

        expect(onStepIn).toHaveBeenNthCalledWith(1, firstRow.rowKey, detailsColumn.key, 'keyboard');
        expect(onStepIn).toHaveBeenNthCalledWith(2, firstRow.rowKey, detailsColumn.key, 'pointer');
    });
});

describe('DataViewPanelTable copy', (): void => {
    it.each([
        { rows: [], name: 'empty', label: 'details' },
        { rows: [firstRow], name: 'populated', label: 'details' },
        { rows: [firstRow], name: 'populated with an empty label', label: '' },
    ])('copies the exact header label on a $name page', async ({ rows, label }): Promise<void> => {
        await render({ ...page(rows), columns: [idColumn, { ...detailsColumn, label }] });
        const column = header(label);
        column.focus();

        for (const target of [document.body, column]) {
            const { event, setData } = copyFrom(target);
            expect(event.defaultPrevented).toBe(true);
            expect(setData).toHaveBeenCalledExactlyOnceWith('text/plain', label);
        }
        expect(startValueCopy).not.toHaveBeenCalled();
    });

    it('cancels local value Copy at the body or grid without supplying data, once per event', async (): Promise<void> => {
        const copyPageId = 'c0f1e4f0-d5f8-4a46-8896-b09f8fcded5a';
        startValueCopy.mockReturnValue({});
        await render({ ...page([{ ...firstRow, copyRowIndex: 5 }]), copyPageId });
        const focused = gridCell('{...}');
        focused.focus();

        for (const target of [document.body, gridCell('first')]) {
            const { event, setData } = copyFrom(target);
            expect(event.defaultPrevented).toBe(true);
            expect(setData).not.toHaveBeenCalled();
        }
        const withoutClipboard = new Event('copy', { bubbles: true, cancelable: true });
        document.body.dispatchEvent(withoutClipboard);
        expect(withoutClipboard.defaultPrevented).toBe(true);
        const expected = { view: 'table', pageId: copyPageId, rowIndex: 5, columnIndex: 1 };
        expect(startValueCopy.mock.calls).toEqual([[expected], [expected], [expected]]);
    });

    it('owns Copy for the focused cell when Chromium targets a previously focused query editor', async (): Promise<void> => {
        const copyPageId = 'c0f1e4f0-d5f8-4a46-8896-b09f8fcded5a';
        startValueCopy.mockReturnValueOnce({}).mockReturnValueOnce(undefined);
        await render({
            ...page([{ ...positionalRow, copyRowIndex: 0 }]),
            copyPageId,
        });
        const queryEditor = document.createElement('div');
        queryEditor.className = 'monaco-editor';
        const textarea = document.createElement('textarea');
        queryEditor.append(textarea);
        document.body.append(queryEditor);
        // Monaco copies its current line when its own selection is empty.
        const editorCopy = vi.fn((event: Event) => event.preventDefault());
        textarea.addEventListener('copy', editorCopy);
        const removeSelection = vi.spyOn(Selection.prototype, 'removeAllRanges');

        try {
            textarea.focus();
            gridCell('{...}').focus();
            const value = copyFrom(textarea);
            expect(value.event.defaultPrevented).toBe(true);
            expect(value.setData).not.toHaveBeenCalled();

            const stale = copyFrom(textarea);
            expect(stale.event.defaultPrevented).toBe(false);
            expect(stale.setData).not.toHaveBeenCalled();
            expect(removeSelection).toHaveBeenCalledOnce();

            gridCell('').focus();
            const missing = copyFrom(textarea);
            expect(missing.event.defaultPrevented).toBe(false);
            expect(missing.setData).not.toHaveBeenCalled();
            expect(editorCopy).not.toHaveBeenCalled();
            const expected = { view: 'table', pageId: copyPageId, rowIndex: 0, columnIndex: 1 };
            expect(startValueCopy.mock.calls).toEqual([[expected], [expected]]);

            textarea.focus();
            copyFrom(textarea);
            expect(editorCopy).toHaveBeenCalledOnce();
        } finally {
            removeSelection.mockRestore();
            queryEditor.remove();
        }
    });

    it('leaves the clipboard alone for missing fields, prevented events, and editors or focus outside the grid', async (): Promise<void> => {
        await render({
            ...page([{ ...positionalRow, copyRowIndex: 0 }]),
            copyPageId: 'c0f1e4f0-d5f8-4a46-8896-b09f8fcded5a',
        });
        gridCell('').focus();
        const missing = copyFrom(document.body);
        expect(missing.event.defaultPrevented).toBe(false);
        expect(missing.setData).not.toHaveBeenCalled();

        const cell = gridCell('{...}');
        cell.focus();

        const prevented = new Event('copy', { bubbles: true, cancelable: true });
        const preventedSetData = vi.fn();
        Object.defineProperty(prevented, 'clipboardData', { value: { setData: preventedSetData } });
        prevented.preventDefault();
        document.body.dispatchEvent(prevented);
        expect(prevented.defaultPrevented).toBe(true);
        expect(preventedSetData).not.toHaveBeenCalled();

        const editor = document.createElement('input');
        cell.append(editor);
        editor.focus();
        expect(copyFrom(document.body).setData).not.toHaveBeenCalled();

        focusElsewhere();
        expect(copyFrom(document.body).setData).not.toHaveBeenCalled();
        expect(startValueCopy).not.toHaveBeenCalled();
    });

    it.each(['input', 'textarea', '[contenteditable]', '[role="textbox"]', '.monaco-editor'])(
        'does not claim body-targeted Copy when the focused cell is inside %s',
        async (selector): Promise<void> => {
            startValueCopy.mockReturnValue({});
            await render({
                ...page([{ ...firstRow, copyRowIndex: 0 }]),
                copyPageId: 'c0f1e4f0-d5f8-4a46-8896-b09f8fcded5a',
            });
            const cell = gridCell('{...}');
            const editor = document.createElement('div');
            if (selector === '[contenteditable]') {
                editor.setAttribute('contenteditable', 'true');
            } else if (selector === '[role="textbox"]') {
                editor.setAttribute('role', 'textbox');
            } else if (selector === '.monaco-editor') {
                editor.className = 'monaco-editor';
            }
            if (selector === 'input' || selector === 'textarea') {
                const input = document.createElement(selector);
                cell.append(input);
                input.focus();
            } else {
                cell.parentElement?.insertBefore(editor, cell);
                editor.append(cell);
                cell.focus();
            }

            const { event, setData } = copyFrom(document.body);
            expect(event.defaultPrevented).toBe(false);
            expect(setData).not.toHaveBeenCalled();
            expect(startValueCopy).not.toHaveBeenCalled();
        },
    );
});

describe('DataViewPanelTable column widths', (): void => {
    it('restores manual widths for the supplied scope, not the edited query, and clears them for another scope', async (): Promise<void> => {
        const currentPage = page([firstRow]);
        const manualWidths = new Map<string, ColumnWidth>([[detailsColumn.key, { type: 'resized', width: 320 }]]);
        columnWidthCache.byPath.set(JSON.stringify(currentPage.path), manualWidths);

        await render(currentPage);
        expect(rdg.columnWidths?.get(detailsColumn.key)).toEqual({ type: 'resized', width: 320 });

        const changedQuery = { ...DefaultCollectionViewContext.activeQuery, filter: '{ "status": "active" }' };
        await render(currentPage, undefined, vi.fn(), vi.fn(), { activeQuery: changedQuery });
        expect(rdg.columnWidths?.get(detailsColumn.key)).toEqual({ type: 'resized', width: 320 });

        await render(
            page(currentPage.rows, currentPage.path),
            undefined,
            vi.fn(),
            vi.fn(),
            { activeQuery: changedQuery },
            columnWidthScope(changedQuery, currentPage.path),
        );
        expect(rdg.columnWidths?.size).toBe(0);
    });

    it('applies an exact width only to the invoking Table column and returns focus; cancel is unchanged', async (): Promise<void> => {
        const currentPage = page([firstRow]);
        const original = new Map<string, ColumnWidth>([
            [ROOT_ID_COLUMN_KEY, { type: 'resized', width: 90 }],
            [detailsColumn.key, { type: 'resized', width: 180 }],
        ]);
        columnWidthCache.byPath.set(JSON.stringify(currentPage.path), original);
        await render(currentPage);
        const invokingHeader = header('details');
        focusElsewhere();

        await sendResizeMessage({
            type: 'collectionView.columnResize',
            action: 'resize',
            view: 'table',
            columnKey: detailsColumn.key,
            width: 275,
        });

        expect(rdg.columnWidths?.get(ROOT_ID_COLUMN_KEY)).toEqual({ type: 'resized', width: 90 });
        expect(rdg.columnWidths?.get(detailsColumn.key)).toEqual({ type: 'resized', width: 275 });
        expect(document.activeElement).toBe(invokingHeader);

        focusElsewhere();
        await sendResizeMessage({
            type: 'collectionView.columnResize',
            action: 'resize',
            view: 'table',
            columnKey: detailsColumn.key,
        });

        expect(rdg.columnWidths?.get(detailsColumn.key)).toEqual({ type: 'resized', width: 275 });
        expect(document.activeElement).toBe(invokingHeader);
    });

    it('ignores an exact width above the maximum but still returns focus', async (): Promise<void> => {
        const currentPage = page([firstRow]);
        columnWidthCache.byPath.set(
            JSON.stringify(currentPage.path),
            new Map<string, ColumnWidth>([[detailsColumn.key, { type: 'resized', width: 180 }]]),
        );
        await render(currentPage);
        focusElsewhere();

        await sendResizeMessage({
            type: 'collectionView.columnResize',
            action: 'resize',
            view: 'table',
            columnKey: detailsColumn.key,
            width: MAX_COLUMN_WIDTH + 1,
        });

        expect(rdg.columnWidths?.get(detailsColumn.key)).toEqual({ type: 'resized', width: 180 });
        expect(document.activeElement).toBe(header('details'));
    });

    it('fits by content with one RDG resize-handle double-click on the invoking header and keeps the result after pane resize', async (): Promise<void> => {
        await render(page([firstRow]));
        act(() => {
            rdg.onColumnWidthsChange?.(
                new Map([
                    [ROOT_ID_COLUMN_KEY, { type: 'measured', width: 110 }],
                    [detailsColumn.key, { type: 'measured', width: 150 }],
                ]),
            );
        });
        const detailsHeader = header('details');
        vi.spyOn(detailsHeader, 'getBoundingClientRect').mockReturnValue(rect(150.5));
        const handleOf = (target: HTMLElement): HTMLElement => {
            const handle = target.querySelector<HTMLElement>('.rdg-resize-handle');
            if (!handle) {
                throw new Error('Missing resize handle');
            }
            return handle;
        };
        const detailsDoubleClicks: MouseEvent[] = [];
        const idDoubleClick = vi.fn();
        handleOf(detailsHeader).addEventListener('dblclick', (event) => {
            detailsDoubleClicks.push(event);
            // RDG's delegated onDoubleClick reports the max-content fit as an explicit width.
            rdg.onColumnWidthsChange?.(
                new Map([
                    [ROOT_ID_COLUMN_KEY, { type: 'measured', width: 110 }],
                    [detailsColumn.key, { type: 'resized', width: 420 }],
                ]),
            );
        });
        handleOf(header('_id')).addEventListener('dblclick', idDoubleClick);
        focusElsewhere();

        await sendResizeMessage({
            type: 'collectionView.columnResize',
            action: 'resizeByContent',
            view: 'table',
            columnKey: detailsColumn.key,
        });

        expect(detailsDoubleClicks).toHaveLength(1);
        expect(detailsDoubleClicks[0]).toMatchObject({ bubbles: true, cancelable: true, button: 0 });
        expect(idDoubleClick).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(detailsHeader);
        expect(rdg.columnWidths?.get(detailsColumn.key)).toEqual({ type: 'resized', width: 420 });
        expect(rdg.columnWidths?.get(ROOT_ID_COLUMN_KEY)).toEqual({ type: 'measured', width: 110 });

        notifyPaneResize(700);
        notifyPaneResize(900);

        expect(rdg.columnWidths?.get(detailsColumn.key)).toEqual({ type: 'resized', width: 420 });
    });

    it('pins an unchanged fit at its rendered fractional width across pane resize and path changes until the query changes', async (): Promise<void> => {
        const currentPage = page([firstRow]);
        await render(currentPage);
        act(() => {
            rdg.onColumnWidthsChange?.(
                new Map([
                    [ROOT_ID_COLUMN_KEY, { type: 'measured', width: 110 }],
                    [detailsColumn.key, { type: 'measured', width: 150 }],
                ]),
            );
        });
        vi.spyOn(header('details'), 'getBoundingClientRect').mockReturnValue(rect(184.5));

        await sendResizeMessage({
            type: 'collectionView.columnResize',
            action: 'resizeByContent',
            view: 'table',
            columnKey: detailsColumn.key,
        });

        expect(rdg.columnWidths?.get(detailsColumn.key)).toEqual({ type: 'resized', width: 184.5 });
        expect(rdg.columnWidths?.get(ROOT_ID_COLUMN_KEY)).toEqual({ type: 'measured', width: 110 });
        notifyPaneResize(700);
        notifyPaneResize(900);
        expect(rdg.columnWidths?.get(detailsColumn.key)).toEqual({ type: 'resized', width: 184.5 });
        expect(rdg.columnWidths?.has(ROOT_ID_COLUMN_KEY)).toBe(false);
        expect(columnWidthCache.byPath.get(JSON.stringify(currentPage.path))?.get(detailsColumn.key)).toEqual({
            type: 'resized',
            width: 184.5,
        });

        await render(page(currentPage.rows, ['other']));
        expect(rdg.columnWidths?.size).toBe(0);
        await render(currentPage);
        expect(rdg.columnWidths?.get(detailsColumn.key)).toEqual({ type: 'resized', width: 184.5 });

        const changedQuery = { ...DefaultCollectionViewContext.activeQuery, filter: '{ "status": "active" }' };
        resetColumnWidthCache(columnWidthCache, columnWidthQueryKey(changedQuery));
        await render(
            currentPage,
            undefined,
            vi.fn(),
            vi.fn(),
            { activeQuery: changedQuery },
            columnWidthScope(changedQuery, currentPage.path),
        );
        expect(rdg.columnWidths?.size).toBe(0);
    });

    it('does not replace a previously explicit Table width with the rendered fallback', async (): Promise<void> => {
        const currentPage = page([firstRow]);
        columnWidthCache.byPath.set(
            JSON.stringify(currentPage.path),
            new Map<string, ColumnWidth>([[detailsColumn.key, { type: 'resized', width: 275 }]]),
        );
        await render(currentPage);
        vi.spyOn(header('details'), 'getBoundingClientRect').mockReturnValue(rect(184.5));

        await sendResizeMessage({
            type: 'collectionView.columnResize',
            action: 'resizeByContent',
            view: 'table',
            columnKey: detailsColumn.key,
        });

        expect(rdg.columnWidths?.get(detailsColumn.key)).toEqual({ type: 'resized', width: 275 });
    });

    it('does not pin a width when the invoking header has no resize handle but still returns focus', async (): Promise<void> => {
        await render(page([firstRow]));
        act(() => {
            rdg.onColumnWidthsChange?.(new Map([[detailsColumn.key, { type: 'measured', width: 150 }]]));
        });
        const detailsHeader = header('details');
        vi.spyOn(detailsHeader, 'getBoundingClientRect').mockReturnValue(rect(184.5));
        detailsHeader.querySelector('.rdg-resize-handle')?.remove();
        focusElsewhere();

        await sendResizeMessage({
            type: 'collectionView.columnResize',
            action: 'resizeByContent',
            view: 'table',
            columnKey: detailsColumn.key,
        });

        expect(rdg.columnWidths?.get(detailsColumn.key)).toEqual({ type: 'measured', width: 150 });
        expect(document.activeElement).toBe(detailsHeader);
    });

    it('stamps scoped native menu context on the header only when its context menu opens', async (): Promise<void> => {
        await render(page([firstRow]));
        const detailsHeader = header('details');
        vi.spyOn(detailsHeader, 'getBoundingClientRect').mockReturnValue(rect(184.5));
        expect(detailsHeader.dataset.vscodeContext).toBeUndefined();

        const label = detailsHeader.querySelector('span');
        if (!label) {
            throw new Error('Missing header label');
        }
        const event = openContextMenu(label);

        expect(event.defaultPrevented).toBe(false);
        expect(detailsHeader.dataset.collectionViewColumnKey).toBe(detailsColumn.key);
        expect(stampedContext(detailsHeader)).toEqual({
            preventDefaultContextMenuItems: true,
            collectionViewColumnHeader: true,
            collectionViewSessionId: 'session-table',
            collectionViewColumnView: 'table',
            collectionViewColumnKey: detailsColumn.key,
            collectionViewColumnLabel: 'details',
            collectionViewColumnWidth: 184.5,
        });
        expect(header('_id').dataset.vscodeContext).toBeUndefined();

        vi.spyOn(detailsHeader, 'getBoundingClientRect').mockReturnValue(rect(260));
        expect(openContextMenu(detailsHeader).defaultPrevented).toBe(false);
        expect(stampedContext(detailsHeader)).toMatchObject({ collectionViewColumnWidth: 260 });
    });

    it('bridges menu keys once for the focused header and stamps its native menu context', async (): Promise<void> => {
        await render(page([firstRow]));
        const detailsHeader = header('details');
        vi.spyOn(detailsHeader, 'getBoundingClientRect').mockReturnValue(rect(184.5));
        detailsHeader.focus();
        const events: MouseEvent[] = [];
        const bridge = (event: MouseEvent): void => {
            if (!event.defaultPrevented) {
                events.push(event);
            }
        };
        window.addEventListener('contextmenu', bridge);

        try {
            expect(detailsHeader.dataset.vscodeContext).toBeUndefined();
            for (const [key, options] of [
                ['F10', { shiftKey: true }],
                ['ContextMenu', {}],
            ] as const) {
                const previousCount = events.length;
                const event = new KeyboardEvent('keydown', {
                    key,
                    bubbles: true,
                    cancelable: true,
                    ...options,
                });
                detailsHeader.dispatchEvent(event);

                expect(event.defaultPrevented).toBe(true);
                expect(events).toHaveLength(previousCount + 1);
                const menuEvent = events.at(-1);
                expect(menuEvent?.target).toBe(detailsHeader);
                expect(menuEvent?.clientX).toBe(0);
                expect(menuEvent?.clientY).toBe(20);
                expect(stampedContext(detailsHeader)).toMatchObject({
                    preventDefaultContextMenuItems: true,
                    collectionViewColumnHeader: true,
                    collectionViewSessionId: 'session-table',
                    collectionViewColumnView: 'table',
                    collectionViewColumnKey: detailsColumn.key,
                    collectionViewColumnLabel: 'details',
                    collectionViewColumnWidth: 184.5,
                });
            }

            const repeat = new KeyboardEvent('keydown', {
                key: 'F10',
                shiftKey: true,
                repeat: true,
                bubbles: true,
                cancelable: true,
            });
            detailsHeader.dispatchEvent(repeat);
            expect(repeat.defaultPrevented).toBe(true);

            for (const options of [
                { key: 'F10' },
                { key: 'Enter' },
                { key: 'F10', shiftKey: true, ctrlKey: true },
                { key: 'ContextMenu', shiftKey: true },
            ]) {
                const event = new KeyboardEvent('keydown', { ...options, bubbles: true, cancelable: true });
                detailsHeader.dispatchEvent(event);
                expect(event.defaultPrevented).toBe(false);
            }
            expect(events).toHaveLength(2);
        } finally {
            window.removeEventListener('contextmenu', bridge);
        }
    });

    it('restores the invoking header when the native menu closes with body focused, without stealing other focus', async (): Promise<void> => {
        vi.useFakeTimers();
        try {
            await render(page([firstRow]));
            const detailsHeader = header('details');
            detailsHeader.tabIndex = -1;
            detailsHeader.focus();
            openContextMenu(detailsHeader);
            detailsHeader.blur();
            expect(document.activeElement).toBe(document.body);

            act(() => {
                window.dispatchEvent(new FocusEvent('focus'));
                vi.runAllTimers();
            });
            expect(document.activeElement).toBe(detailsHeader);

            openContextMenu(detailsHeader);
            const outside = focusElsewhere();
            act(() => {
                window.dispatchEvent(new FocusEvent('focus'));
                vi.runAllTimers();
            });
            expect(document.activeElement).toBe(outside);

            detailsHeader.blur();
            outside.blur();
            act(() => {
                window.dispatchEvent(new FocusEvent('focus'));
                vi.runAllTimers();
            });
            expect(document.activeElement).toBe(document.body);
        } finally {
            vi.useRealTimers();
        }
    });

    it('stamps context on a header that is rendered after mount, as RDG does when scrolling columns into view', async (): Promise<void> => {
        await render(page([firstRow]));
        const headerRow = header('details').parentElement;
        if (!headerRow) {
            throw new Error('Missing header row');
        }
        const virtualizedHeader = document.createElement('div');
        virtualizedHeader.setAttribute('role', 'columnheader');
        virtualizedHeader.setAttribute('aria-colindex', '2');
        virtualizedHeader.textContent = 'details';
        headerRow.appendChild(virtualizedHeader);

        const event = openContextMenu(virtualizedHeader);

        expect(event.defaultPrevented).toBe(false);
        const context = stampedContext(virtualizedHeader);
        expect(context).toMatchObject({
            collectionViewSessionId: 'session-table',
            collectionViewColumnView: 'table',
            collectionViewColumnKey: detailsColumn.key,
            collectionViewColumnLabel: 'details',
        });
        expect(typeof context.collectionViewColumnWidth).toBe('number');
    });
});
