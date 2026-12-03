/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom

import { act, type JSX, type ClipboardEvent as ReactClipboardEvent, type ReactNode } from 'react';
import { type ColumnWidth, type DataGridHandle, type DataGridProps } from 'react-data-grid';
import { createRoot, type Root } from 'react-dom/client'; // eslint-disable-line import/no-internal-modules
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type TreeNode } from '../../../../../utils/documentGrid/types';
import { DataViewPanelTree } from './DataViewPanelTree';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const rdg = vi.hoisted(() => ({
    onCellCopy: undefined as DataGridProps<TreeNode>['onCellCopy'],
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
                rdg.onCellCopy = props.onCellCopy;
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
                                    <div key={column.key} role="gridcell" aria-colindex={columnIdx + 1} tabIndex={-1} />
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

function copyCell(
    row: TreeNode,
    key: string,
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
            column: { key } as Parameters<typeof handler>[0]['column'],
        },
        event,
    );
    return { preventDefault, setData };
}

function copyFromBody(): {
    readonly event: Event;
    readonly setData: ReturnType<typeof vi.fn>;
} {
    const setData = vi.fn();
    const event = new Event('copy', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: { setData } });
    document.body.dispatchEvent(event);
    return { event, setData };
}

beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    rdg.onCellCopy = undefined;
    rdg.onColumnWidthsChange = undefined;
    rdg.columnWidths = undefined;
    rdg.columns = undefined;
});

afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    document.body.replaceChildren();
});

describe('DataViewPanelTree copy', (): void => {
    it('copies the focused display cell when the host retargets Copy to the body', async (): Promise<void> => {
        await render([nestedNode]);
        const valueCell = host.querySelector<HTMLElement>(
            '[role="row"][aria-rowindex="2"] [role="gridcell"][aria-colindex="2"]',
        );
        if (!valueCell) {
            throw new Error('Missing Tree value grid cell');
        }
        valueCell.focus();

        const { event, setData } = copyFromBody();

        expect(event.defaultPrevented).toBe(true);
        expect(setData).toHaveBeenCalledWith('text/plain', '42');
    });

    it('uses the latest visible Tree node for body-targeted Copy', async (): Promise<void> => {
        await render([nestedNode]);
        const replacement: TreeNode = {
            ...nestedNode,
            key: '["id","answer","replacement"]',
            value: { display: '99', type: 'int32' },
        };
        await render([replacement]);
        const valueCell = host.querySelector<HTMLElement>(
            '[role="row"][aria-rowindex="2"] [role="gridcell"][aria-colindex="2"]',
        );
        if (!valueCell) {
            throw new Error('Missing Tree value grid cell');
        }
        valueCell.focus();

        const { setData } = copyFromBody();

        expect(setData).toHaveBeenCalledWith('text/plain', '99');
    });

    it('copies the field without indentation or expander content', async (): Promise<void> => {
        await render([nestedNode]);

        const event = copyCell(nestedNode, 'field');

        expect(event.preventDefault).toHaveBeenCalledTimes(1);
        expect(event.setData).toHaveBeenCalledWith('text/plain', 'answer');
    });

    it('copies the value display text without type content', async (): Promise<void> => {
        await render([nestedNode]);

        const event = copyCell(nestedNode, 'value');

        expect(event.preventDefault).toHaveBeenCalledTimes(1);
        expect(event.setData).toHaveBeenCalledWith('text/plain', '42');
    });

    it('copies the displayed BSON type name for nested values', async (): Promise<void> => {
        await render([nestedNode]);

        const event = copyCell(nestedNode, 'type');

        expect(event.preventDefault).toHaveBeenCalledTimes(1);
        expect(event.setData).toHaveBeenCalledWith('text/plain', 'Int32');
    });

    it('copies Document for a root type cell', async (): Promise<void> => {
        const documentNode: TreeNode = {
            ...nestedNode,
            depth: 0,
            field: '0',
            value: { display: '{ 2 fields }', type: 'object' },
        };
        await render([documentNode]);

        const event = copyCell(documentNode, 'type');

        expect(event.preventDefault).toHaveBeenCalledTimes(1);
        expect(event.setData).toHaveBeenCalledWith('text/plain', 'Document');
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
