/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom

import { act, useRef } from 'react';
import { DataGrid, type DataGridHandle } from 'react-data-grid';
import { createRoot, type Root } from 'react-dom/client'; // eslint-disable-line import/no-internal-modules
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useColumnResizeKeyboardGuard } from './useColumnResizeKeyboardGuard';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const onColumnResize = vi.fn();
let host: HTMLDivElement;
let root: Root;

function Harness(): React.JSX.Element {
    const gridRef = useRef<DataGridHandle>(null);
    useColumnResizeKeyboardGuard(gridRef);
    return (
        <DataGrid
            ref={gridRef}
            columns={[{ key: 'value', name: 'Value', width: 200, resizable: true }]}
            rows={[{ value: 'sample' }]}
            enableVirtualization={false}
            onColumnResize={onColumnResize}
        />
    );
}

async function render(): Promise<HTMLElement> {
    await act(async () => root.render(<Harness />));
    const header = host.querySelector<HTMLElement>('[role="columnheader"]');
    if (!header) {
        throw new Error('Missing column header');
    }
    vi.spyOn(header, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 30));
    await act(async () => header.focus());
    return header;
}

function keyDown(target: HTMLElement, key: string, modifiers: KeyboardEventInit): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key, ...modifiers });
    act(() => {
        target.dispatchEvent(event);
    });
    return event;
}

beforeEach(() => {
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
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    onColumnResize.mockClear();
});

afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
});

describe('column header keyboard resizing', () => {
    it.each([{ ctrlKey: true }, { metaKey: true }])(
        'resizes with only the primary modifier: %j',
        async (modifiers): Promise<void> => {
            const header = await render();

            keyDown(header, 'ArrowRight', modifiers);
            expect(onColumnResize).toHaveBeenLastCalledWith(expect.objectContaining({ key: 'value' }), 210);

            keyDown(header, 'ArrowRight', { ...modifiers, shiftKey: true });
            expect(onColumnResize).toHaveBeenCalledOnce();

            keyDown(header, 'ArrowLeft', modifiers);
            expect(onColumnResize).toHaveBeenLastCalledWith(expect.objectContaining({ key: 'value' }), 190);
        },
    );

    it.each([
        { ctrlKey: true, shiftKey: true },
        { metaKey: true, shiftKey: true },
        { ctrlKey: true, altKey: true },
        { metaKey: true, altKey: true },
        { ctrlKey: true, metaKey: true },
    ])('does not resize or cancel native shortcuts with extra modifiers: %j', async (modifiers): Promise<void> => {
        const header = await render();

        for (const key of ['ArrowLeft', 'ArrowRight']) {
            expect(keyDown(header, key, modifiers).defaultPrevented).toBe(false);
        }

        expect(onColumnResize).not.toHaveBeenCalled();
    });

    it('does not intercept modified arrows outside its headers or unmodified header navigation', async (): Promise<void> => {
        const header = await render();
        const cell = host.querySelector<HTMLElement>('[role="gridcell"]');
        if (!cell) {
            throw new Error('Missing body cell');
        }
        const onCellKeyDown = vi.fn();
        const onHeaderKeyDown = vi.fn();
        const outsideHeader = document.createElement('div');
        outsideHeader.setAttribute('role', 'columnheader');
        document.body.appendChild(outsideHeader);
        const onOutsideKeyDown = vi.fn();
        cell.addEventListener('keydown', onCellKeyDown);
        header.addEventListener('keydown', onHeaderKeyDown);
        outsideHeader.addEventListener('keydown', onOutsideKeyDown);
        try {
            keyDown(cell, 'ArrowRight', { ctrlKey: true, shiftKey: true });
            keyDown(outsideHeader, 'ArrowRight', { ctrlKey: true, shiftKey: true });
            keyDown(header, 'ArrowRight', {});
            keyDown(header, 'ArrowRight', { shiftKey: true });
            expect(onCellKeyDown).toHaveBeenCalledOnce();
            expect(onOutsideKeyDown).toHaveBeenCalledOnce();
            expect(onHeaderKeyDown).toHaveBeenCalledTimes(2);
            expect(onColumnResize).not.toHaveBeenCalled();
        } finally {
            outsideHeader.remove();
        }
    });
});
