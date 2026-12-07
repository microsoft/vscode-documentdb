/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client'; // eslint-disable-line import/no-internal-modules
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type TreeNode } from '../../../../../utils/documentGrid/types';
import { DataViewPanelTree } from './DataViewPanelTree';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@vscode/l10n', () => ({ t: (message: string): string => message }));

const nodes: readonly TreeNode[] = [
    {
        key: '[0]',
        parentKey: null,
        depth: 0,
        field: '"zulu"',
        value: { display: '{ 1 field }', type: 'object' },
        expandable: true,
    },
    {
        key: '[0,"answer"]',
        parentKey: '[0]',
        depth: 1,
        field: 'answer',
        value: { display: '42', type: 'int32' },
        expandable: false,
    },
    {
        key: '[1]',
        parentKey: null,
        depth: 0,
        field: '"alpha"',
        value: { display: '{}', type: 'object' },
        expandable: false,
    },
];

let host: HTMLDivElement;
let root: Root;

function gridCell(rowIndex: number, columnIndex: number): HTMLElement {
    const cell = host.querySelector<HTMLElement>(
        `[role="row"][aria-rowindex="${rowIndex}"] [role="gridcell"][aria-colindex="${columnIndex}"]`,
    );
    if (!cell) {
        throw new Error(`Missing Tree cell at row ${rowIndex}, column ${columnIndex}`);
    }
    return cell;
}

function copyFrom(target: HTMLElement): ReturnType<typeof vi.fn> {
    const setData = vi.fn();
    const event = new Event('copy', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: { setData } });
    target.dispatchEvent(event);
    return setData;
}

beforeEach((): void => {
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
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
});

afterEach(async (): Promise<void> => {
    await act(async () => root.unmount());
    host.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
});

describe('DataViewPanelTree disclosure', (): void => {
    it('toggles from the full Field cell or its text but not from a leaf or another column', async (): Promise<void> => {
        await act(async () => root.render(<DataViewPanelTree nodes={nodes} columnResizeSessionId="session-tree" />));
        const fieldCell = gridCell(3, 1);
        const expander = fieldCell.querySelector('button');
        const label = fieldCell.querySelector<HTMLElement>('.treeFieldText');
        if (!expander || !label) {
            throw new Error('Missing Tree disclosure content');
        }

        await act(async () => fieldCell.click());

        expect(expander.getAttribute('aria-expanded')).toBe('true');
        expect(document.activeElement).toBe(fieldCell);
        expect(host.querySelectorAll('[role="gridcell"]')).toHaveLength(9);

        await act(async () => label.click());

        expect(expander.getAttribute('aria-expanded')).toBe('false');
        expect(document.activeElement).toBe(fieldCell);

        await act(async () => gridCell(3, 2).click());
        expect(expander.getAttribute('aria-expanded')).toBe('false');

        await act(async () => fieldCell.click());
        await act(async () => gridCell(4, 1).click());

        expect(expander.getAttribute('aria-expanded')).toBe('true');
        expect(host.querySelectorAll('[role="gridcell"]')).toHaveLength(9);
    });

    describe('DataViewPanelTree native Copy', (): void => {
        it.each([
            { rows: [], name: 'empty' },
            { rows: nodes, name: 'populated' },
        ])('copies exact header labels on a $name page', async ({ rows }): Promise<void> => {
            await act(async () => root.render(<DataViewPanelTree nodes={rows} columnResizeSessionId="session-tree" />));
            for (const [index, label] of ['Field', 'Value', 'Type'].entries()) {
                const header = host.querySelector<HTMLElement>(`[role="columnheader"][aria-colindex="${index + 1}"]`);
                if (!header) {
                    throw new Error(`Missing header ${label}`);
                }
                await act(async () => header.focus());
                expect(copyFrom(document.body)).toHaveBeenCalledExactlyOnceWith('text/plain', label);
            }
        });

        it('copies labels and supplies the remote placeholder for an addressed value before cancelling', async (): Promise<void> => {
            const pageId = 'c0f1e4f0-d5f8-4a46-8896-b09f8fcded5a';
            const placeholder = 'DocumentDB: value not copied yet. Copy the cell again if you see this.';
            const startValueCopy = vi.fn().mockReturnValue({ placeholder });
            await act(async () =>
                root.render(
                    <DataViewPanelTree
                        nodes={nodes}
                        columnResizeSessionId="session-tree"
                        copyPageId={pageId}
                        startValueCopy={startValueCopy}
                    />,
                ),
            );
            const rootField = gridCell(3, 1);
            const focused = gridCell(3, 2);
            await act(async () => rootField.focus());
            expect(copyFrom(document.body)).toHaveBeenCalledExactlyOnceWith('text/plain', '"zulu"');
            await act(async () => focused.focus());
            const event = new Event('copy', { bubbles: true, cancelable: true });
            const setData = vi.fn((): boolean => event.defaultPrevented);
            Object.defineProperty(event, 'clipboardData', { value: { setData } });
            document.body.dispatchEvent(event);
            expect(setData).toHaveBeenCalledExactlyOnceWith('text/plain', placeholder);
            expect(setData).toHaveReturnedWith(false);
            expect(event.defaultPrevented).toBe(true);

            await act(async () => rootField.click());
            const type = gridCell(4, 3);
            await act(async () => type.focus());
            expect(copyFrom(type)).toHaveBeenCalledExactlyOnceWith('text/plain', 'Int32');
            expect(startValueCopy).toHaveBeenCalledExactlyOnceWith({
                view: 'tree',
                pageId,
                nodeIndex: 0,
                column: 'value',
            });

            await act(async () => focused.focus());
            const clicked = gridCell(4, 2);
            clicked.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, button: 2 }));
            expect(document.activeElement).toBe(focused);
            expect(JSON.parse(clicked.dataset.vscodeContext ?? '{}')).toEqual({
                view: 'tree',
                pageId,
                nodeIndex: 1,
                column: 'value',
                preventDefaultContextMenuItems: true,
                collectionViewCopyKind: 'value',
                collectionViewSessionId: 'session-tree',
            });
            vi.useFakeTimers();
            try {
                act(() => {
                    focused.blur();
                    window.dispatchEvent(new FocusEvent('focus'));
                    vi.advanceTimersByTime(0);
                });
                expect(document.activeElement).toBe(focused);
            } finally {
                vi.useRealTimers();
            }
            await act(async () => rootField.click());
            expect(clicked.isConnected).toBe(false);
        });

        it('restores the keyboard menu cell only if the workbench leaves focus on the body', async (): Promise<void> => {
            await act(async () =>
                root.render(
                    <DataViewPanelTree
                        nodes={nodes}
                        columnResizeSessionId="session-tree"
                        copyPageId="c0f1e4f0-d5f8-4a46-8896-b09f8fcded5a"
                        startValueCopy={vi.fn()}
                    />,
                ),
            );
            const cell = gridCell(3, 2);
            const openKeyboardMenu = (): void => {
                cell.focus();
                cell.dispatchEvent(
                    new KeyboardEvent('keydown', { key: 'F10', shiftKey: true, bubbles: true, cancelable: true }),
                );
                cell.blur();
            };
            const returnFromMenu = (): void => {
                window.dispatchEvent(new FocusEvent('focus'));
                vi.advanceTimersByTime(0);
            };

            vi.useFakeTimers();
            try {
                act(() => {
                    openKeyboardMenu();
                    expect(document.activeElement).toBe(document.body);
                    returnFromMenu();
                });
                expect(document.activeElement).toBe(cell);

                const outside = document.createElement('button');
                host.appendChild(outside);
                act(() => {
                    openKeyboardMenu();
                    outside.focus();
                    returnFromMenu();
                });
                expect(document.activeElement).toBe(outside);
            } finally {
                vi.useRealTimers();
            }
        });
    });

    it('uses the shared button without adding a Tab stop and keeps Enter expansion on the Field cell', async (): Promise<void> => {
        await act(async () => root.render(<DataViewPanelTree nodes={nodes} columnResizeSessionId="session-tree" />));
        const fieldCell = gridCell(3, 1);
        const expander = fieldCell.querySelector('button');
        if (!expander) {
            throw new Error('Missing Tree root expander');
        }
        expect(expander.classList.contains('expandCollapseButton')).toBe(true);
        expect(expander.tabIndex).toBe(-1);
        await act(async () => gridCell(3, 2).focus());
        const mouseDown = new MouseEvent('mousedown', { bubbles: true, cancelable: true });

        await act(async () => {
            expander.dispatchEvent(mouseDown);
            expander.click();
        });

        expect(mouseDown.defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(fieldCell);
        expect(expander.getAttribute('aria-expanded')).toBe('true');
        expect(host.querySelectorAll('[role="gridcell"]')).toHaveLength(9);

        await act(async () => {
            fieldCell.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        });

        expect(document.activeElement).toBe(fieldCell);
        expect(expander.getAttribute('aria-expanded')).toBe('false');
        expect(host.querySelectorAll('[role="gridcell"]')).toHaveLength(6);
    });
});

describe('DataViewPanelTree replacement focus', (): void => {
    it('restores a removed descendant to its sorted root Value cell after a delayed refresh without stealing outside focus', async (): Promise<void> => {
        await act(async () => root.render(<DataViewPanelTree nodes={nodes} columnResizeSessionId="session-tree" />));
        const expander = gridCell(3, 1).querySelector('button');
        if (!expander) {
            throw new Error('Missing Tree root expander');
        }
        await act(async () => expander.click());

        let resolveRefresh!: (replacement: readonly TreeNode[]) => void;
        const refresh = new Promise<readonly TreeNode[]>((resolve): void => {
            resolveRefresh = resolve;
        });
        const descendant = gridCell(4, 2);
        await act(async () => descendant.focus());
        expect(descendant.textContent).toBe('42');
        expect(document.activeElement).toBe(descendant);

        await act(async () => {
            resolveRefresh([...nodes]);
            const replacement = await refresh;
            root.render(<DataViewPanelTree nodes={replacement} columnResizeSessionId="session-tree" />);
        });

        expect(descendant.isConnected).toBe(false);
        expect(host.querySelectorAll('[role="gridcell"]')).toHaveLength(6);
        expect(gridCell(3, 1).textContent).toContain('"zulu"');
        expect(document.activeElement).toBe(gridCell(3, 2));
        expect(document.activeElement?.textContent).toBe('{ 1 field }');

        await act(async () => expander.click());
        await act(async () => gridCell(4, 2).focus());
        const outside = document.createElement('button');
        host.appendChild(outside);
        outside.focus();
        await act(async () =>
            root.render(<DataViewPanelTree nodes={[...nodes]} columnResizeSessionId="session-tree" />),
        );

        expect(host.querySelectorAll('[role="gridcell"]')).toHaveLength(6);
        expect(document.activeElement).toBe(outside);

        await act(async () => expander.click());
        const samePositionDescendant = gridCell(4, 2);
        await act(async () => samePositionDescendant.focus());
        expect(document.activeElement).toBe(samePositionDescendant);

        const extraRoot: TreeNode = {
            key: '[2]',
            parentKey: null,
            depth: 0,
            field: '"mike"',
            value: { display: '{}', type: 'object' },
            expandable: false,
        };
        await act(async () =>
            root.render(<DataViewPanelTree nodes={[...nodes, extraRoot]} columnResizeSessionId="session-tree" />),
        );

        expect(samePositionDescendant.isConnected).toBe(false);
        expect(host.querySelectorAll('[role="gridcell"]')).toHaveLength(9);
        expect(gridCell(4, 1).textContent).toContain('"zulu"');
        expect(document.activeElement).toBe(gridCell(4, 2));
        expect(document.activeElement?.textContent).toBe('{ 1 field }');
    });
});
