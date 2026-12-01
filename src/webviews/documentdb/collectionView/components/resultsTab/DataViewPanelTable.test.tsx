/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom

import {
    act,
    type ClipboardEvent as ReactClipboardEvent,
    type KeyboardEvent as ReactKeyboardEvent,
    type ReactNode,
} from 'react';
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
    onCellCopy: undefined as DataGridProps<TableRow>['onCellCopy'],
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
            rdg.onCellCopy = props.onCellCopy;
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
                {props.rows.map((row, rowIdx) => {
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
                    columnWidthCache={columnWidthCache}
                    widthScope={widthScope}
                    focusRequest={focusRequest}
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

function copyCell(
    row: TableRow,
    columnIdx: number,
): { readonly preventDefault: ReturnType<typeof vi.fn>; readonly setData: ReturnType<typeof vi.fn> } {
    const handler = rdg.onCellCopy;
    if (!handler) {
        throw new Error('Missing onCellCopy handler');
    }
    const preventDefault = vi.fn();
    const setData = vi.fn();
    const event = {
        preventDefault,
        clipboardData: { setData },
    } as unknown as ReactClipboardEvent<HTMLDivElement>;
    handler(
        {
            row,
            column: { idx: columnIdx } as Parameters<typeof handler>[0]['column'],
        },
        event,
    );
    return { preventDefault, setData };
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
    rdg.onCellCopy = undefined;
    rdg.columnWidths = undefined;
    columnWidthCache = createColumnWidthCache();
    resetColumnWidthCache(columnWidthCache, columnWidthQueryKey(DefaultCollectionViewContext.activeQuery));
});

afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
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
    it('copies the focused display cell when the host retargets Copy to the body', async (): Promise<void> => {
        await render(page([firstRow]));
        gridCell('{...}').focus();

        const { event, setData } = copyFrom(document.body);

        expect(event.defaultPrevented).toBe(true);
        expect(setData).toHaveBeenCalledWith('text/plain', '{...}');
    });

    it('copies empty text for a missing focused field', async (): Promise<void> => {
        await render(page([positionalRow]));
        gridCell('').focus();

        const { event, setData } = copyFrom(document.body);

        expect(event.defaultPrevented).toBe(true);
        expect(setData).toHaveBeenCalledWith('text/plain', '');
    });

    it('ignores prevented, grid-origin, header, editor and outside Copy targets', async (): Promise<void> => {
        await render(page([firstRow]));
        const cell = gridCell('{...}');
        cell.focus();

        const prevented = new Event('copy', { bubbles: true, cancelable: true });
        const preventedSetData = vi.fn();
        Object.defineProperty(prevented, 'clipboardData', { value: { setData: preventedSetData } });
        prevented.preventDefault();
        document.body.dispatchEvent(prevented);
        expect(prevented.defaultPrevented).toBe(true);
        expect(preventedSetData).not.toHaveBeenCalled();

        const gridOrigin = copyFrom(cell);
        expect(gridOrigin.event.defaultPrevented).toBe(false);
        expect(gridOrigin.setData).not.toHaveBeenCalled();

        const grid = host.querySelector<HTMLElement>('[role="grid"]');
        if (!grid) {
            throw new Error('Missing grid');
        }
        const header = document.createElement('div');
        header.setAttribute('role', 'columnheader');
        header.tabIndex = -1;
        grid.append(header);
        header.focus();
        expect(copyFrom(document.body).setData).not.toHaveBeenCalled();

        const editor = document.createElement('input');
        cell.append(editor);
        editor.focus();
        expect(copyFrom(document.body).setData).not.toHaveBeenCalled();

        const outside = document.createElement('button');
        document.body.append(outside);
        outside.focus();
        expect(copyFrom(document.body).setData).not.toHaveBeenCalled();
    });

    it('uses the latest rendered page for body-targeted Copy', async (): Promise<void> => {
        await render(page([firstRow]));
        const replacement: TableRow = {
            rowKey: 'id:"second"',
            cells: {
                [ROOT_ID_COLUMN_KEY]: { display: 'second', type: 'string' },
                [detailsColumn.key]: { display: '{ fresh: true }', type: 'object' },
            },
        };
        await render(page([replacement]));
        gridCell('{ fresh: true }').focus();

        const { setData } = copyFrom(document.body);

        expect(setData).toHaveBeenCalledWith('text/plain', '{ fresh: true }');
    });

    it('copies the display string for a populated cell', async (): Promise<void> => {
        await render(page([firstRow]));

        const event = copyCell(firstRow, 0);

        expect(event.preventDefault).toHaveBeenCalledTimes(1);
        expect(event.setData).toHaveBeenCalledWith('text/plain', firstRow.cells[ROOT_ID_COLUMN_KEY]?.display);
    });

    it('copies an object preview as stored without truncating the display string', async (): Promise<void> => {
        const preview = '{ name: "Ada", profile: {...}, totals: [ 3 elements ] }';
        const row: TableRow = {
            ...firstRow,
            cells: {
                ...firstRow.cells,
                [detailsColumn.key]: { display: preview, type: 'object' },
            },
        };
        await render(page([row]));

        const event = copyCell(row, 1);

        expect(event.preventDefault).toHaveBeenCalledTimes(1);
        expect(event.setData).toHaveBeenCalledWith('text/plain', preview);
    });

    it('copies empty text for a missing cell', async (): Promise<void> => {
        await render(page([positionalRow]));

        const event = copyCell(positionalRow, 0);

        expect(event.preventDefault).toHaveBeenCalledTimes(1);
        expect(event.setData).toHaveBeenCalledWith('text/plain', '');
    });

    it('leaves the default copy untouched when the column key cannot be resolved', async (): Promise<void> => {
        await render(page([firstRow]));

        const event = copyCell(firstRow, 2);

        expect(event.preventDefault).not.toHaveBeenCalled();
        expect(event.setData).not.toHaveBeenCalled();
    });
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
});
