/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as l10n from '@vscode/l10n';
import * as React from 'react';
import { Cell, DataGrid, Row, type Column, type DataGridHandle, type DefaultColumnOptions } from 'react-data-grid';
// eslint-disable-next-line import/no-internal-modules -- beta.64 explicitly exports this public stylesheet subpath.
import 'react-data-grid/lib/styles.css';
import {
    getCell,
    type ColumnKey,
    type TableCellAddress,
    type TablePage,
    type TableRow,
} from '../../../../../utils/documentGrid/types';
import { CollectionViewContext } from '../../collectionViewContext';
import './dataGridTheme.scss';
import './dataViewPanelTable.scss';
import { LoadingAnimationTable } from './LoadingAnimationTable';
import { TypedValueCell } from './TypedValueCell';
import { useCollectionViewColumnHeaderActions } from './useCollectionViewColumnHeaderActions';
import { useColumnResizeKeyboardGuard } from './useColumnResizeKeyboardGuard';
import { useFocusedCellCopyFallback } from './useFocusedCellCopyFallback';
import { useStableColumnWidths, type ColumnWidthCache, type ColumnWidthScope } from './useStableColumnWidths';

interface DataViewPanelTableProps {
    readonly page: TablePage | undefined;
    readonly selectedRowKeys: readonly string[];
    readonly onSelectedRowKeysChange: (rowKeys: readonly string[]) => void;
    readonly onStepIn: (rowKey: string, columnKey: ColumnKey, gesture: 'keyboard' | 'pointer') => void;
    readonly columnResizeSessionId: string;
    readonly columnWidthCache: ColumnWidthCache;
    /** Decided when the page was accepted; without it, widths are neither restored nor remembered. */
    readonly widthScope?: ColumnWidthScope;
    readonly focusRequest?: DataViewPanelTableFocusRequest;
    readonly copyCell?: {
        readonly sessionId: string;
        readonly copyValue: (address: TableCellAddress) => void;
    };
}

export interface DataViewPanelTableFocusRequest {
    readonly page: TablePage;
    readonly rowKey?: string;
    readonly stepOut?: { readonly origin: HTMLElement; readonly columnKey: ColumnKey };
}

const defaultColumnOptions: DefaultColumnOptions<TableRow, unknown> = {
    resizable: true,
};

function tableCellText(row: TableRow, key: ColumnKey): string {
    return getCell(row, key)?.display ?? '';
}

export function DataViewPanelTable({
    page,
    selectedRowKeys,
    onSelectedRowKeysChange,
    onStepIn,
    columnResizeSessionId,
    columnWidthCache,
    widthScope,
    focusRequest,
    copyCell,
}: DataViewPanelTableProps): React.JSX.Element {
    const [currentContext] = React.useContext(CollectionViewContext);
    const gridRef = React.useRef<DataGridHandle>(null);
    useColumnResizeKeyboardGuard(gridRef);
    const handledFocusRequestRef = React.useRef<DataViewPanelTableFocusRequest | undefined>(undefined);
    const anchorRef = React.useRef<string | undefined>(undefined);
    const selectionScopeRef = React.useRef({
        query: currentContext.activeQuery,
        path: page?.path,
    });
    const columnKeys = React.useMemo(() => (page?.columns ?? []).map((column) => column.key), [page?.columns]);
    const stableColumnWidths = useStableColumnWidths(
        gridRef,
        columnKeys,
        columnWidthCache,
        // An empty query key never matches the cache, so nothing is restored or written.
        widthScope?.queryKey ?? '',
        widthScope?.pathKey ?? '[]',
        !currentContext.isFirstTimeLoad,
    );
    const { overrideFor } = stableColumnWidths;
    const selectedRows = React.useMemo(() => new Set(selectedRowKeys), [selectedRowKeys]);
    const headerActions = React.useMemo(
        () =>
            (page?.columns ?? []).map((column) => ({
                key: column.key,
                label: column.label,
                minWidth: 50,
            })),
        [page?.columns],
    );
    useCollectionViewColumnHeaderActions({
        gridRef,
        sessionId: columnResizeSessionId,
        view: 'table',
        columns: headerActions,
        resizeColumn: stableColumnWidths.resizeColumn,
        commitFittedWidth: stableColumnWidths.commitFittedWidth,
    });
    React.useEffect(() => (): void => onSelectedRowKeysChange([]), [onSelectedRowKeysChange]);
    React.useLayoutEffect(() => {
        if (
            focusRequest === undefined ||
            handledFocusRequestRef.current === focusRequest ||
            focusRequest.page !== page ||
            page.columns.length === 0
        ) {
            return;
        }
        handledFocusRequestRef.current = focusRequest;
        const { rows, columns } = focusRequest.page;
        const rowIdx = rows.findIndex((row) => row.rowKey === focusRequest.rowKey);
        const gridHandle = gridRef.current;
        const grid = gridHandle?.element;
        const activeElement = document.activeElement;
        if (!grid || (activeElement !== document.body && !grid.contains(activeElement))) {
            return;
        }

        const { stepOut } = focusRequest;
        if (!stepOut) {
            if (rowIdx !== -1) {
                gridHandle.setActivePosition({ idx: 0, rowIdx }, { shouldFocus: true });
            }
            return;
        }

        if (activeElement !== stepOut.origin && (activeElement !== document.body || stepOut.origin.isConnected)) {
            return;
        }
        const fromHeader = stepOut.origin.matches('[role="columnheader"]');
        const row = rows[rowIdx];
        const objectColumn = columns.findIndex((column) => column.key === stepOut.columnKey);
        const idx =
            fromHeader || (row && getCell(row, stepOut.columnKey)?.type === 'object') ? Math.max(0, objectColumn) : 0;
        const targetRow = fromHeader || rows.length === 0 ? -1 : Math.max(0, rowIdx);
        gridHandle.setActivePosition({ idx, rowIdx: targetRow }, { shouldFocus: true });

        // RDG does not refocus when the coordinates are unchanged but the old cell was replaced.
        const selector =
            targetRow === -1
                ? `[role="columnheader"][aria-colindex="${idx + 1}"]`
                : `[role="row"][aria-rowindex="${targetRow + 2}"] [role="gridcell"][aria-colindex="${idx + 1}"]`;
        grid.querySelector<HTMLElement>(selector)?.focus();
    }, [focusRequest, page]);

    function selectRow(row: TableRow, gesture: 'replace' | 'toggle' | 'extend'): void {
        const rows = page?.rows;
        if (!rows || !rows.includes(row)) {
            return;
        }
        if (
            selectionScopeRef.current.query !== currentContext.activeQuery ||
            selectionScopeRef.current.path !== page?.path
        ) {
            selectionScopeRef.current = { query: currentContext.activeQuery, path: page?.path };
            anchorRef.current = undefined;
        }
        const next = new Set(selectedRowKeys);
        if (gesture === 'extend') {
            const anchorIndex = rows.findIndex((candidate) => candidate.rowKey === anchorRef.current);
            const rowIndex = rows.indexOf(row);
            if (anchorIndex === -1) {
                anchorRef.current = row.rowKey;
                next.add(row.rowKey);
            } else {
                const range = rows.slice(Math.min(anchorIndex, rowIndex), Math.max(anchorIndex, rowIndex) + 1);
                for (const candidate of range) {
                    next.add(candidate.rowKey);
                }
            }
        } else {
            anchorRef.current = row.rowKey;
            if (gesture === 'replace') {
                next.clear();
                next.add(row.rowKey);
            } else if (!next.delete(row.rowKey)) {
                next.add(row.rowKey);
            }
        }
        onSelectedRowKeysChange([...next]);
    }

    function handleRowKeyDown(row: TableRow, event: React.KeyboardEvent<HTMLDivElement>): void {
        if (event.key !== ' ' && event.key !== 'Enter') {
            return;
        }
        event.stopPropagation();
        if (
            event.defaultPrevented ||
            event.altKey ||
            event.ctrlKey ||
            event.metaKey ||
            !(event.target instanceof HTMLElement) ||
            event.target.getAttribute('role') !== 'gridcell' ||
            event.target.parentElement !== event.currentTarget
        ) {
            return;
        }
        event.preventDefault();
        if (!event.repeat) {
            const columnIndex = Number(event.target.getAttribute('aria-colindex')) - 1;
            const rowIndex = page?.rows.indexOf(row) ?? -1;
            const columnKey = page?.columns[columnIndex]?.key;
            if (rowIndex === -1 || !Number.isInteger(columnIndex) || columnIndex < 0 || columnKey === undefined) {
                return;
            }
            // RDG's active position can lag direct focus, so sync it from the actual focused cell.
            gridRef.current?.setActivePosition({ idx: columnIndex, rowIdx: rowIndex }, { shouldFocus: false });
            if (event.key === 'Enter') {
                if (!event.shiftKey) {
                    onStepIn(row.rowKey, columnKey, 'keyboard');
                }
            } else {
                selectRow(row, event.shiftKey ? 'extend' : 'toggle');
            }
        }
    }

    const columns = React.useMemo<readonly Column<TableRow>[]>(
        () =>
            (page?.columns ?? []).map(
                (column): Column<TableRow> => ({
                    key: column.key,
                    name: column.label,
                    renderCell: ({ row }): React.ReactNode => <TypedValueCell value={getCell(row, column.key)} />,
                    ...overrideFor(column.key),
                }),
            ),
        [page?.columns, overrideFor],
    );
    const focusedCellText = React.useCallback(
        (rowIdx: number, columnIdx: number): string | undefined => {
            const row = page?.rows[rowIdx];
            const key = page?.columns[columnIdx]?.key;
            return row === undefined || key === undefined ? undefined : tableCellText(row, key);
        },
        [page],
    );
    useFocusedCellCopyFallback(gridRef, focusedCellText);

    if (currentContext.isFirstTimeLoad) {
        return <LoadingAnimationTable />;
    }

    return (
        <DataGrid
            ref={gridRef}
            aria-label={l10n.t('Table View')}
            className="documentDataGrid dataViewPanelTable"
            columns={columns}
            columnWidths={stableColumnWidths.columnWidths}
            onColumnWidthsChange={stableColumnWidths.onColumnWidthsChange}
            defaultColumnOptions={defaultColumnOptions}
            getRowKey={(row): string => row.rowKey}
            rows={page?.rows ?? []}
            selectedRows={selectedRows}
            onSelectedRowsChange={(rowKeys): void => onSelectedRowKeysChange([...rowKeys])}
            onCellClick={({ row }, event): void => {
                if (event.defaultPrevented || event.button !== 0 || event.altKey) {
                    return;
                }
                if (event.shiftKey) {
                    selectRow(row, 'extend');
                } else {
                    selectRow(row, event.ctrlKey || event.metaKey ? 'toggle' : 'replace');
                }
            }}
            onCellDoubleClick={({ column, row }, event): void => {
                if (event.defaultPrevented || event.button !== 0) {
                    return;
                }
                const columnKey = page?.columns[column.idx]?.key;
                if (columnKey !== undefined) {
                    onStepIn(row.rowKey, columnKey, 'pointer');
                }
            }}
            onCellCopy={({ column, row }, event): void => {
                const columnKey = page?.columns[column.idx]?.key;
                if (columnKey === undefined) {
                    return;
                }
                event.preventDefault();
                event.clipboardData.setData('text/plain', tableCellText(row, columnKey));
            }}
            renderers={{
                renderCell: (key, props): React.JSX.Element => {
                    const columnKey = page?.columns[props.column.idx]?.key;
                    const rowIndex = props.row.copyRowIndex;
                    const address: TableCellAddress | undefined =
                        copyCell &&
                        page?.copyPageId &&
                        rowIndex !== undefined &&
                        columnKey !== undefined &&
                        getCell(props.row, columnKey)
                            ? { pageId: page.copyPageId, rowIndex, columnIndex: props.column.idx }
                            : undefined;
                    return (
                        <Cell
                            key={key}
                            {...props}
                            data-vscode-context={
                                copyCell && address
                                    ? JSON.stringify({
                                          preventDefaultContextMenuItems: true,
                                          collectionViewTableCell: true,
                                          collectionViewSessionId: copyCell.sessionId,
                                          ...address,
                                      })
                                    : undefined
                            }
                            aria-keyshortcuts={address ? 'Alt+Shift+C' : undefined}
                            onKeyDown={(event): void => {
                                props.onKeyDown?.(event);
                                if (
                                    !copyCell ||
                                    !address ||
                                    event.defaultPrevented ||
                                    event.target !== event.currentTarget ||
                                    !event.altKey ||
                                    !event.shiftKey ||
                                    event.ctrlKey ||
                                    event.metaKey ||
                                    (event.code !== 'KeyC' && event.key.toLowerCase() !== 'c')
                                ) {
                                    return;
                                }
                                event.preventDefault();
                                event.stopPropagation();
                                if (!event.repeat) {
                                    copyCell.copyValue(address);
                                }
                            }}
                            onFocusCapture={(event): void => {
                                props.onFocusCapture?.(event);
                                if (!event.defaultPrevented && event.target === event.currentTarget) {
                                    // Native Tab exit uses the remembered position, not the focused DOM cell.
                                    props.setActivePosition({ rowIdx: props.rowIdx, idx: props.column.idx });
                                }
                            }}
                        />
                    );
                },
                renderRow: (key, props): React.JSX.Element => (
                    <Row key={key} {...props} onKeyDown={(event): void => handleRowKeyDown(props.row, event)} />
                ),
            }}
        />
    );
}
