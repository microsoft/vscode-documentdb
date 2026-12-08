/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom

import { act, type JSX, type ReactNode } from 'react';
import {
    type CalculatedColumn,
    type CellMouseEvent,
    type ColumnWidth,
    type DataGridHandle,
    type DataGridProps,
} from 'react-data-grid';
import { createRoot, type Root } from 'react-dom/client'; // eslint-disable-line import/no-internal-modules
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type TreeNode } from '../../../../../utils/documentGrid/types';
import { DataViewPanelTree } from './DataViewPanelTree';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const rdg = vi.hoisted(() => ({
    onColumnWidthsChange: undefined as DataGridProps<TreeNode>['onColumnWidthsChange'],
    columnWidths: undefined as DataGridProps<TreeNode>['columnWidths'],
    columns: undefined as DataGridProps<TreeNode>['columns'] | undefined,
}));

vi.mock('@vscode/l10n', () => ({ t: (message: string): string => message }));
vi.mock('@fluentui/react-icons', () => ({
    ChevronRight12Regular: (): JSX.Element => <span />,
}));
vi.mock('react-data-grid', async () => {
    const React = await import('react');
    const DataGrid = React.forwardRef<DataGridHandle, DataGridProps<TreeNode>>(
        function MockDataGrid(props, ref): React.JSX.Element {
            React.useLayoutEffect(() => {
                rdg.onColumnWidthsChange = props.onColumnWidthsChange;
                rdg.columnWidths = props.columnWidths;
                rdg.columns = props.columns;
            });
            const elementRef = React.useRef<HTMLDivElement>(null);
            React.useImperativeHandle(
                ref,
                (): DataGridHandle => ({
                    element: elementRef.current,
                    scrollToCell: vi.fn(),
                    setActivePosition: vi.fn(),
                }),
            );
            return (
                <div ref={elementRef} role="treegrid">
                    <div role="row">
                        {props.columns.map((column, columnIdx) => {
                            if (!('key' in column)) {
                                throw new Error('Unexpected column group in DataViewPanelTree');
                            }
                            return (
                                <button
                                    key={column.key}
                                    type="button"
                                    role="columnheader"
                                    aria-colindex={columnIdx + 1}
                                >
                                    {String(column.name)}
                                    <div className="rdg-resize-handle" />
                                </button>
                            );
                        })}
                    </div>
                    {props.columns.map((column) => {
                        if (!('key' in column)) {
                            throw new Error('Unexpected column group in DataViewPanelTree');
                        }
                        return <div key={`measure-${column.key}`} data-measuring-cell-key={column.key} />;
                    })}
                    {props.rows.slice(0, 20).map((row, rowIdx) => (
                        <div key={row.key} role="row" aria-rowindex={rowIdx + 2}>
                            {props.columns.map((column, columnIdx) => {
                                if (!('key' in column)) {
                                    throw new Error('Unexpected column group in DataViewPanelTree');
                                }
                                return (
                                    // This pointer-only RDG mock tests click counts; keyboard behavior has focus-test coverage.
                                    // eslint-disable-next-line jsx-a11y/click-events-have-key-events
                                    <div
                                        key={column.key}
                                        role="gridcell"
                                        aria-colindex={columnIdx + 1}
                                        tabIndex={-1}
                                        onClick={(event): void => {
                                            let gridDefaultPrevented = false;
                                            const cellEvent: CellMouseEvent = Object.assign(event, {
                                                preventGridDefault: (): void => {
                                                    gridDefaultPrevented = true;
                                                },
                                                isGridDefaultPrevented: (): boolean => gridDefaultPrevented,
                                            });
                                            props.onCellClick?.(
                                                {
                                                    column: {
                                                        ...column,
                                                        idx: columnIdx,
                                                    } as CalculatedColumn<TreeNode>,
                                                    row,
                                                    rowIdx,
                                                    setActivePosition: vi.fn(),
                                                },
                                                cellEvent,
                                            );
                                        }}
                                    />
                                );
                            })}
                        </div>
                    ))}
                </div>
            );
        },
    );
    return {
        Cell: ({ children }: { readonly children?: ReactNode }): React.JSX.Element => <div>{children}</div>,
        DataGrid,
        Row: ({ children }: { readonly children?: ReactNode }): React.JSX.Element => <div>{children}</div>,
    };
});

const nestedNode: TreeNode = {
    key: '["id","answer"]',
    parentKey: null,
    depth: 1,
    field: 'answer',
    value: { display: '42', type: 'int32' },
    expandable: false,
};

let host: HTMLDivElement;
let root: Root;

async function render(nodes: readonly TreeNode[]): Promise<void> {
    await act(async () => {
        root.render(<DataViewPanelTree nodes={nodes} columnResizeSessionId="session-tree" />);
    });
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

async function clickCell(rowIdx: number, columnIdx: number, detail: number): Promise<void> {
    const cell = host.querySelector<HTMLElement>(
        `[role="row"][aria-rowindex="${rowIdx + 2}"] [role="gridcell"][aria-colindex="${columnIdx + 1}"]`,
    );
    if (!cell) {
        throw new Error(`Missing cell ${rowIdx}, ${columnIdx}`);
    }
    await act(async () => {
        cell.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, detail }));
    });
}

async function sendResizeMessage(data: object): Promise<void> {
    await act(async () => {
        window.dispatchEvent(new MessageEvent('message', { data }));
        await Promise.resolve();
    });
}

function focusOutsideGrid(): HTMLButtonElement {
    const outside = document.createElement('button');
    outside.type = 'button';
    document.body.appendChild(outside);
    outside.focus();
    expect(document.activeElement).toBe(outside);
    return outside;
}

function reportColumnWidths(widths: ReadonlyMap<string, ColumnWidth>): void {
    act(() => {
        rdg.onColumnWidthsChange?.(widths);
    });
}

beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    rdg.onColumnWidthsChange = undefined;
    rdg.columnWidths = undefined;
    rdg.columns = undefined;
});

afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    document.body.replaceChildren();
});

describe('DataViewPanelTree expansion', (): void => {
    it('ignores repeated clicks after the first click while preserving detail-zero toggles', async (): Promise<void> => {
        const parent: TreeNode = {
            key: '["document","details"]',
            parentKey: null,
            depth: 0,
            field: 'details',
            value: { display: '{…}', type: 'object' },
            expandable: true,
        };
        const child: TreeNode = {
            key: '["document","details","answer"]',
            parentKey: parent.key,
            depth: 1,
            field: 'answer',
            value: { display: '42', type: 'int32' },
            expandable: false,
        };
        await render([parent, child]);

        expect(host.querySelectorAll('[role="row"][aria-rowindex]')).toHaveLength(1);

        await clickCell(0, 0, 1);
        expect(host.querySelectorAll('[role="row"][aria-rowindex]')).toHaveLength(2);

        await clickCell(0, 0, 2);
        await clickCell(0, 0, 2);
        expect(host.querySelectorAll('[role="row"][aria-rowindex]')).toHaveLength(2);

        await clickCell(0, 0, 0);
        expect(host.querySelectorAll('[role="row"][aria-rowindex]')).toHaveLength(1);
    });
});

describe('DataViewPanelTree column widths', (): void => {
    it('keeps automatic Tree columns uncapped and uncontrolled until a width is set', async (): Promise<void> => {
        await render([nestedNode]);

        const value = rdg.columns?.find((column) => 'key' in column && column.key === 'value');
        expect(value).toBeDefined();
        expect(value).not.toHaveProperty('maxWidth');
        expect(value).not.toHaveProperty('width');
        expect(rdg.columnWidths?.size).toBe(0);
    });

    it('applies an exact width only to the invoking Tree column and returns focus to its header', async (): Promise<void> => {
        await render([nestedNode]);
        reportColumnWidths(
            new Map<string, ColumnWidth>([
                ['field', { type: 'resized', width: 140 }],
                ['value', { type: 'measured', width: 180 }],
                ['type', { type: 'measured', width: 100 }],
            ]),
        );
        const valueHeader = header('Value');
        focusOutsideGrid();

        await sendResizeMessage({
            type: 'collectionView.columnResize',
            action: 'resize',
            view: 'tree',
            columnKey: 'value',
            width: 275,
        });

        expect(rdg.columnWidths?.get('field')).toEqual({ type: 'resized', width: 140 });
        expect(rdg.columnWidths?.get('value')).toEqual({ type: 'resized', width: 275 });
        expect(rdg.columnWidths?.get('type')).toEqual({ type: 'measured', width: 100 });
        expect(document.activeElement).toBe(valueHeader);
    });

    it('leaves the width unchanged when Resize is cancelled and returns focus to the header', async (): Promise<void> => {
        await render([nestedNode]);
        await sendResizeMessage({
            type: 'collectionView.columnResize',
            action: 'resize',
            view: 'tree',
            columnKey: 'value',
            width: 275,
        });
        const valueHeader = header('Value');
        focusOutsideGrid();

        await sendResizeMessage({
            type: 'collectionView.columnResize',
            action: 'resize',
            view: 'tree',
            columnKey: 'value',
        });

        expect(rdg.columnWidths?.get('value')).toEqual({ type: 'resized', width: 275 });
        expect(rdg.columnWidths?.has('field')).toBe(false);
        expect(document.activeElement).toBe(valueHeader);
    });

    it('fits by content through the Value header resize handle and returns focus to that header', async (): Promise<void> => {
        await render([nestedNode]);
        reportColumnWidths(
            new Map<string, ColumnWidth>([
                ['field', { type: 'measured', width: 110 }],
                ['value', { type: 'measured', width: 184.5 }],
                ['type', { type: 'measured', width: 100 }],
            ]),
        );
        const doubleClicks = new Map<string, number>();
        for (const label of ['Field', 'Value', 'Type']) {
            const handle = header(label).querySelector('.rdg-resize-handle');
            if (!handle) {
                throw new Error(`Missing resize handle: ${label}`);
            }
            doubleClicks.set(label, 0);
            handle.addEventListener('dblclick', (): void => {
                doubleClicks.set(label, (doubleClicks.get(label) ?? 0) + 1);
            });
        }
        const valueHeader = header('Value');
        vi.spyOn(valueHeader, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 184.5, 20));
        focusOutsideGrid();

        await sendResizeMessage({
            type: 'collectionView.columnResize',
            action: 'resizeByContent',
            view: 'tree',
            columnKey: 'value',
        });

        expect(Object.fromEntries(doubleClicks)).toEqual({ Field: 0, Value: 1, Type: 0 });
        expect(document.activeElement).toBe(valueHeader);
        const fitted = rdg.columnWidths?.get('value');
        expect(fitted).toEqual({ type: 'resized', width: 184.5 });
        if (!fitted) {
            throw new Error('Missing fitted width');
        }

        reportColumnWidths(
            new Map<string, ColumnWidth>([
                ['field', { type: 'measured', width: 130 }],
                ['value', fitted],
                ['type', { type: 'measured', width: 120 }],
            ]),
        );

        expect(rdg.columnWidths?.get('value')).toEqual({ type: 'resized', width: 184.5 });
        expect(rdg.columnWidths?.get('field')).toEqual({ type: 'measured', width: 130 });
        expect(rdg.columnWidths?.get('type')).toEqual({ type: 'measured', width: 120 });
    });

    it('keeps an RDG-reported fractional fit instead of the stale rendered Tree width', async (): Promise<void> => {
        await render([nestedNode]);
        reportColumnWidths(
            new Map<string, ColumnWidth>([
                ['field', { type: 'measured', width: 110 }],
                ['value', { type: 'measured', width: 150 }],
                ['type', { type: 'measured', width: 100 }],
            ]),
        );
        const valueHeader = header('Value');
        vi.spyOn(valueHeader, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 150.5, 20));
        const handle = valueHeader.querySelector('.rdg-resize-handle');
        if (!handle) {
            throw new Error('Missing Value resize handle');
        }
        handle.addEventListener('dblclick', (): void => {
            rdg.onColumnWidthsChange?.(
                new Map<string, ColumnWidth>([
                    ['field', { type: 'measured', width: 110 }],
                    ['value', { type: 'resized', width: 420.25 }],
                    ['type', { type: 'measured', width: 100 }],
                ]),
            );
        });

        await sendResizeMessage({
            type: 'collectionView.columnResize',
            action: 'resizeByContent',
            view: 'tree',
            columnKey: 'value',
        });

        expect(rdg.columnWidths?.get('value')).toEqual({ type: 'resized', width: 420.25 });
        expect(rdg.columnWidths?.get('field')).toEqual({ type: 'measured', width: 110 });
        expect(rdg.columnWidths?.get('type')).toEqual({ type: 'measured', width: 100 });
    });

    it('does not replace a previously explicit Tree width with the rendered fallback', async (): Promise<void> => {
        await render([nestedNode]);
        reportColumnWidths(new Map<string, ColumnWidth>([['value', { type: 'resized', width: 275 }]]));
        vi.spyOn(header('Value'), 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 184.5, 20));

        await sendResizeMessage({
            type: 'collectionView.columnResize',
            action: 'resizeByContent',
            view: 'tree',
            columnKey: 'value',
        });

        expect(rdg.columnWidths?.get('value')).toEqual({ type: 'resized', width: 275 });
    });

    it('keeps an explicit width when RDG re-measures neighboring automatic columns', async (): Promise<void> => {
        await render([nestedNode]);
        reportColumnWidths(
            new Map<string, ColumnWidth>([
                ['field', { type: 'measured', width: 110 }],
                ['value', { type: 'measured', width: 150 }],
                ['type', { type: 'measured', width: 100 }],
            ]),
        );
        await sendResizeMessage({
            type: 'collectionView.columnResize',
            action: 'resize',
            view: 'tree',
            columnKey: 'value',
            width: 420,
        });
        const resized = rdg.columnWidths?.get('value');
        expect(resized).toEqual({ type: 'resized', width: 420 });
        if (!resized) {
            throw new Error('Missing resized width');
        }

        reportColumnWidths(
            new Map<string, ColumnWidth>([
                ['field', { type: 'measured', width: 130 }],
                ['value', resized],
                ['type', { type: 'measured', width: 120 }],
            ]),
        );

        expect(rdg.columnWidths?.get('value')).toEqual({ type: 'resized', width: 420 });
        expect(rdg.columnWidths?.get('field')).toEqual({ type: 'measured', width: 130 });
        expect(rdg.columnWidths?.get('type')).toEqual({ type: 'measured', width: 120 });
    });
    it('publishes scoped native menu context for Tree headers', async (): Promise<void> => {
        await render([nestedNode]);
        const fieldHeader = header('Field');
        fieldHeader.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));

        const context = JSON.parse(fieldHeader.dataset.vscodeContext ?? '{}') as Record<string, unknown>;
        expect(context).toMatchObject({
            preventDefaultContextMenuItems: true,
            collectionViewColumnHeader: true,
            collectionViewSessionId: 'session-tree',
            collectionViewColumnView: 'tree',
            collectionViewColumnKey: 'field',
            collectionViewColumnLabel: 'Field',
        });
        expect(typeof context.collectionViewColumnWidth).toBe('number');
    });
});
