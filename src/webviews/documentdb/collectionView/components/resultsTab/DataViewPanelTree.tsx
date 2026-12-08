/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as l10n from '@vscode/l10n';
import * as React from 'react';
import { Cell, DataGrid, Row, type Column, type ColumnWidths, type DataGridHandle } from 'react-data-grid';
// eslint-disable-next-line import/no-internal-modules -- beta.64 explicitly exports this public stylesheet subpath.
import 'react-data-grid/lib/styles.css';
import { treeTypeText } from '../../../../../utils/documentGrid/typeToDisplayString';
import {
    type GridCellAddress,
    type TreeCellAddress,
    type TreeColumnKey,
    type TreeNode,
} from '../../../../../utils/documentGrid/types';
import { ExpandCollapseButton } from '../../../../components/ExpandCollapseButton';
import './dataGridTheme.scss';
import { useCollectionViewColumnHeaderActions } from './useCollectionViewColumnHeaderActions';
import { useColumnResizeKeyboardGuard } from './useColumnResizeKeyboardGuard';
import {
    gridCellCopyContext,
    useFocusedCellCopy,
    type FocusedCellCopy,
    type ValueCopyStart,
} from './useFocusedCellCopyFallback';
import { useTreeRows } from './useTreeRows';

interface DataViewPanelTreeProps {
    readonly nodes: readonly TreeNode[];
    readonly columnResizeSessionId: string;
    readonly copyPageId?: string;
    readonly startValueCopy?: (address: GridCellAddress) => ValueCopyStart | undefined;
}

interface TreeFocusRecord {
    readonly key: string;
    readonly idx: number;
    readonly rowIdx: number;
}

const TREE_COLUMN_MIN_WIDTH = 100;

const TREE_COLUMN_KEYS: ReadonlySet<string> = new Set(['field', 'value', 'type']);

export const DataViewPanelTree = ({
    nodes,
    columnResizeSessionId,
    copyPageId,
    startValueCopy,
}: DataViewPanelTreeProps): React.JSX.Element => {
    const gridRef = React.useRef<DataGridHandle>(null);
    useColumnResizeKeyboardGuard(gridRef);
    const focusedCellRef = React.useRef<TreeFocusRecord | undefined>(undefined);
    const previousNodesRef = React.useRef(nodes);
    const { rows, expandedKeys, setExpanded } = useTreeRows(nodes);
    const [columnWidths, setColumnWidths] = React.useState<ColumnWidths>(() => new Map());
    const resizeColumn = React.useCallback((columnKey: string, width: number): void => {
        if (!TREE_COLUMN_KEYS.has(columnKey) || !Number.isSafeInteger(width) || width <= 0) {
            return;
        }
        setColumnWidths((previous) => new Map(previous).set(columnKey, { type: 'resized', width }));
    }, []);
    const commitFittedWidth = React.useCallback((columnKey: string, width: number): void => {
        if (!TREE_COLUMN_KEYS.has(columnKey) || !Number.isFinite(width) || width <= 0) {
            return;
        }
        setColumnWidths((previous) =>
            previous.get(columnKey)?.type === 'resized'
                ? previous
                : new Map(previous).set(columnKey, { type: 'resized', width }),
        );
    }, []);
    const headerActions = React.useMemo(
        () =>
            [
                { key: 'field', label: l10n.t('Field'), minWidth: TREE_COLUMN_MIN_WIDTH },
                { key: 'value', label: l10n.t('Value'), minWidth: TREE_COLUMN_MIN_WIDTH },
                { key: 'type', label: l10n.t('Type'), minWidth: TREE_COLUMN_MIN_WIDTH },
            ] as const,
        [],
    );
    const columns = React.useMemo<readonly Column<TreeNode>[]>(
        () => [
            {
                key: headerActions[0].key,
                name: headerActions[0].label,
                cellClass: (row): string => (row.expandable ? 'treeFieldCell treeExpandableCell' : 'treeFieldCell'),
                renderCell: ({ row }): React.ReactNode => (
                    <>
                        <span className="treeIndent" aria-hidden="true">
                            {Array.from(
                                { length: row.depth },
                                (_, level): React.JSX.Element => (
                                    <span key={level} className="treeIndentLevel" />
                                ),
                            )}
                        </span>
                        {row.expandable ? (
                            <ExpandCollapseButton
                                expanded={expandedKeys.has(row.key)}
                                tabIndex={-1}
                                label={
                                    expandedKeys.has(row.key)
                                        ? l10n.t('Collapse fields for {0}', row.field)
                                        : l10n.t('Expand fields for {0}', row.field)
                                }
                                onMouseDown={(event): void => {
                                    event.preventDefault();
                                    event.stopPropagation();
                                }}
                            />
                        ) : (
                            <span className="treeExpanderSlot" aria-hidden="true" />
                        )}
                        <span className="treeFieldText">{row.field}</span>
                    </>
                ),
            },
            {
                key: headerActions[1].key,
                name: headerActions[1].label,
                renderCell: ({ row }): string => row.value.display,
            },
            {
                key: headerActions[2].key,
                name: headerActions[2].label,
                renderCell: ({ row }): string => treeTypeText(row),
            },
        ],
        [expandedKeys, headerActions],
    );
    useCollectionViewColumnHeaderActions({
        gridRef,
        sessionId: columnResizeSessionId,
        view: 'tree',
        columns: headerActions,
        resizeColumn,
        commitFittedWidth,
    });
    const nodeIndexes = React.useMemo(() => new Map(nodes.map((node, index) => [node.key, index])), [nodes]);
    function treeCellAddress(row: TreeNode, column: TreeColumnKey): TreeCellAddress | undefined {
        const nodeIndex = nodeIndexes.get(row.key);
        return copyPageId !== undefined && nodeIndex !== undefined
            ? { view: 'tree', pageId: copyPageId, nodeIndex, column }
            : undefined;
    }
    useFocusedCellCopy(gridRef, (rowIdx, columnIdx): FocusedCellCopy | undefined => {
        const header = headerActions[columnIdx];
        if (!header) {
            return undefined;
        }
        if (rowIdx === -1) {
            return { kind: 'label', text: header.label };
        }
        const row = rows[rowIdx];
        if (!row) {
            return undefined;
        }
        if (header.key === 'field' || header.key === 'type') {
            return { kind: 'label', text: header.key === 'field' ? row.field : treeTypeText(row) };
        }
        const address = treeCellAddress(row, header.key);
        const started = address ? startValueCopy?.(address) : undefined;
        return started ? { kind: 'value', ...started } : undefined;
    });

    React.useLayoutEffect(() => {
        if (previousNodesRef.current === nodes) {
            return;
        }
        previousNodesRef.current = nodes;
        const focusedCell = focusedCellRef.current;
        focusedCellRef.current = undefined;
        if (!focusedCell || rows.length === 0 || rows.some((row) => row.key === focusedCell.key)) {
            return;
        }
        const grid = gridRef.current?.element;
        if (!grid) {
            return;
        }
        const ownerDocument = grid.ownerDocument;
        const activeElement = ownerDocument.activeElement;
        if (activeElement !== ownerDocument.body && !grid.contains(activeElement)) {
            return;
        }
        let rootKey: string | undefined;
        try {
            const segments: unknown = JSON.parse(focusedCell.key);
            if (
                Array.isArray(segments) &&
                typeof segments[0] === 'number' &&
                Number.isInteger(segments[0]) &&
                segments[0] >= 0
            ) {
                rootKey = JSON.stringify([segments[0]]);
            }
        } catch {
            // A key without a positional root falls back to the first visible row.
        }
        const rowIdx = Math.max(
            0,
            rows.findIndex((row) => row.key === rootKey),
        );
        gridRef.current?.setActivePosition({ rowIdx, idx: focusedCell.idx }, { shouldFocus: true });
        if (rowIdx === focusedCell.rowIdx) {
            // RDG beta.64 does not refocus when the active coordinates are unchanged.
            grid.querySelector<HTMLElement>(
                `[role="row"][aria-rowindex="${rowIdx + 2}"] [role="gridcell"][aria-colindex="${focusedCell.idx + 1}"]`,
            )?.focus();
        }
    }, [nodes, rows]);

    function onTreeKeyDown(
        row: TreeNode,
        rowIdx: number,
        setActivePosition: DataGridHandle['setActivePosition'],
        event: React.KeyboardEvent<HTMLDivElement>,
    ): void {
        if (event.target !== event.currentTarget) {
            return;
        }
        // RDG's treegrid Left boundary otherwise selects the whole row (idx: -1).
        if (event.key === 'ArrowLeft') {
            event.stopPropagation();
            event.preventDefault();
            return;
        }
        if (event.key !== 'Enter' || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
            return;
        }

        event.stopPropagation();
        event.preventDefault();
        if (row.expandable && !event.repeat) {
            setActivePosition({ rowIdx, idx: 0 }, { shouldFocus: true });
            setExpanded(row, !expandedKeys.has(row.key));
        }
    }

    return (
        <DataGrid
            ref={gridRef}
            role="treegrid"
            aria-label={l10n.t('Tree View')}
            className="documentDataGrid"
            columns={columns}
            columnWidths={columnWidths}
            onColumnWidthsChange={setColumnWidths}
            rows={rows}
            getRowKey={(row): string => row.key}
            defaultColumnOptions={{ minWidth: 100, resizable: true }}
            onCellClick={({ column, row, setActivePosition }, event): void => {
                if (
                    column.key !== 'field' ||
                    !row.expandable ||
                    event.defaultPrevented ||
                    event.button !== 0 ||
                    event.detail > 1
                ) {
                    return;
                }
                // Focus the surviving cell before hiding any active descendant.
                event.currentTarget.focus();
                setActivePosition({ shouldFocus: true });
                setExpanded(row, !expandedKeys.has(row.key));
            }}
            renderers={{
                // Name the Field cell from its value, not its nested expander's action label.
                renderCell: (key, props): React.ReactNode => {
                    const column = headerActions[props.column.idx]?.key;
                    const address =
                        column && (column !== 'value' || startValueCopy) && treeCellAddress(props.row, column);
                    return (
                        <Cell
                            key={key}
                            {...props}
                            aria-label={props.column.key === 'field' ? props.row.field : undefined}
                            data-vscode-context={address && gridCellCopyContext(columnResizeSessionId, address)}
                            onFocusCapture={(event): void => {
                                props.onFocusCapture?.(event);
                                if (!event.defaultPrevented && event.target === event.currentTarget) {
                                    focusedCellRef.current = {
                                        key: props.row.key,
                                        idx: props.column.idx,
                                        rowIdx: props.rowIdx,
                                    };
                                    // Native Tab exit uses the remembered position, not the focused DOM cell.
                                    props.setActivePosition({ rowIdx: props.rowIdx, idx: props.column.idx });
                                }
                            }}
                            onKeyDown={(event): void => {
                                props.onKeyDown?.(event);
                                if (!event.defaultPrevented && props.column.key === 'field') {
                                    onTreeKeyDown(props.row, props.rowIdx, props.setActivePosition, event);
                                }
                            }}
                        />
                    );
                },
                renderRow: (key, props): React.ReactNode => (
                    <Row
                        key={key}
                        {...props}
                        aria-level={props.row.depth + 1}
                        aria-expanded={props.row.expandable ? expandedKeys.has(props.row.key) : undefined}
                    />
                ),
            }}
        />
    );
};
