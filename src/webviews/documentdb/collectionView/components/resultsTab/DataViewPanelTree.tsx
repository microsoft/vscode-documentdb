/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ChevronRight12Regular } from '@fluentui/react-icons';
import * as l10n from '@vscode/l10n';
import * as React from 'react';
import { Cell, DataGrid, Row, type Column, type DataGridHandle } from 'react-data-grid';
// eslint-disable-next-line import/no-internal-modules -- beta.64 explicitly exports this public stylesheet subpath.
import 'react-data-grid/lib/styles.css';
import { type TreeNode } from '../../../../../utils/documentGrid/types';
import { bsonStringToDisplayString } from '../../../../utils/documentGrid/typeToDisplayString';
import './dataGridTheme.scss';
import { useFocusedCellCopyFallback } from './useFocusedCellCopyFallback';
import { useTreeRows } from './useTreeRows';

interface DataViewPanelTreeProps {
    readonly nodes: readonly TreeNode[];
}

function treeCellText(row: TreeNode, key: Column<TreeNode>['key']): string {
    switch (key) {
        case 'field':
            return row.field;
        case 'value':
            return row.value.display;
        case 'type':
            return row.depth === 0 ? l10n.t('Document') : bsonStringToDisplayString(row.value.type);
        default:
            return '';
    }
}

export const DataViewPanelTree = ({ nodes }: DataViewPanelTreeProps): React.JSX.Element => {
    const gridRef = React.useRef<DataGridHandle>(null);
    const { rows, expandedKeys, setExpanded } = useTreeRows(nodes);
    const columns = React.useMemo<readonly Column<TreeNode>[]>(
        (): readonly Column<TreeNode>[] => [
            {
                key: 'field',
                name: l10n.t('Field'),
                renderCell: ({ row, rowIdx }): React.ReactNode => (
                    <>
                        <span aria-hidden="true">{'\u00a0\u00a0'.repeat(row.depth)}</span>
                        {row.expandable ? (
                            <button
                                className="treeExpanderButton"
                                type="button"
                                tabIndex={-1}
                                aria-label={
                                    expandedKeys.has(row.key)
                                        ? l10n.t('Collapse fields for {0}', row.field)
                                        : l10n.t('Expand fields for {0}', row.field)
                                }
                                aria-expanded={expandedKeys.has(row.key)}
                                onMouseDown={(event): void => {
                                    event.preventDefault();
                                    event.stopPropagation();
                                }}
                                onClick={(event): void => {
                                    event.stopPropagation();
                                    // Focus the surviving cell before hiding any active descendant.
                                    event.currentTarget.closest<HTMLElement>('[role="gridcell"]')?.focus();
                                    gridRef.current?.setActivePosition({ rowIdx, idx: 0 }, { shouldFocus: true });
                                    setExpanded(row, !expandedKeys.has(row.key));
                                }}
                            >
                                <ChevronRight12Regular className="treeExpanderIcon" aria-hidden="true" />
                            </button>
                        ) : (
                            <span className="treeExpanderSlot" aria-hidden="true" />
                        )}
                        {treeCellText(row, 'field')}
                    </>
                ),
            },
            {
                key: 'value',
                name: l10n.t('Value'),
                renderCell: ({ row }): string => treeCellText(row, 'value'),
            },
            {
                key: 'type',
                name: l10n.t('Type'),
                renderCell: ({ row }): string => treeCellText(row, 'type'),
            },
        ],
        [expandedKeys, setExpanded],
    );
    const focusedCellText = React.useCallback(
        (rowIdx: number, columnIdx: number): string | undefined => {
            const row = rows[rowIdx];
            const column = columns[columnIdx];
            return row === undefined || column === undefined ? undefined : treeCellText(row, column.key);
        },
        [columns, rows],
    );
    useFocusedCellCopyFallback(gridRef, focusedCellText);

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
            rows={rows}
            getRowKey={(row): string => row.key}
            defaultColumnOptions={{ minWidth: 100, resizable: true }}
            onCellCopy={({ column, row }, event): void => {
                event.preventDefault();
                event.clipboardData.setData('text/plain', treeCellText(row, column.key));
            }}
            renderers={{
                // Name the Field cell from its value, not its nested expander's action label.
                renderCell: (key, props): React.ReactNode => (
                    <Cell
                        key={key}
                        {...props}
                        aria-label={props.column.key === 'field' ? props.row.field : undefined}
                        onFocusCapture={(event): void => {
                            props.onFocusCapture?.(event);
                            if (!event.defaultPrevented && event.target === event.currentTarget) {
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
                ),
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
