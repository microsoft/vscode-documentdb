/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom

import { act, type ClipboardEvent as ReactClipboardEvent, type JSX, type ReactNode } from 'react';
import { type DataGridHandle, type DataGridProps } from 'react-data-grid';
import { createRoot, type Root } from 'react-dom/client'; // eslint-disable-line import/no-internal-modules
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type TreeNode } from '../../../../../utils/documentGrid/types';
import { DataViewPanelTree } from './DataViewPanelTree';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const rdg = vi.hoisted(() => ({
    onCellCopy: undefined as DataGridProps<TreeNode>['onCellCopy'],
}));

vi.mock('@vscode/l10n', () => ({ t: (message: string): string => message }));
vi.mock('@fluentui/react-icons', () => ({
    ChevronRight12Regular: (): JSX.Element => <span />,
}));
vi.mock('react-data-grid', async () => {
    const React = await import('react');
    const DataGrid = React.forwardRef<DataGridHandle, DataGridProps<TreeNode>>(
        function MockDataGrid(props, ref): React.JSX.Element {
            rdg.onCellCopy = props.onCellCopy;
            React.useImperativeHandle(
                ref,
                (): DataGridHandle => ({
                    element: null,
                    scrollToCell: vi.fn(),
                    setActivePosition: vi.fn(),
                }),
            );
            return <div role="treegrid" />;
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
        root.render(<DataViewPanelTree nodes={nodes} />);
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

beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    rdg.onCellCopy = undefined;
});

afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
});

describe('DataViewPanelTree copy', (): void => {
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
