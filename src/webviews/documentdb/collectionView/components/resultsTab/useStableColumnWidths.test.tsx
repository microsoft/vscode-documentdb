/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom

import { act, type RefObject, useLayoutEffect } from 'react';
import { type ColumnWidth, type ColumnWidths, type DataGridHandle } from 'react-data-grid';
import { createRoot, type Root } from 'react-dom/client'; // eslint-disable-line import/no-internal-modules
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    AUTO_COLUMN_MAX_WIDTH,
    type ColumnWidthCache,
    createColumnWidthCache,
    resetColumnWidthCache,
    type StableColumnWidths,
    useStableColumnWidths,
} from './useStableColumnWidths';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const columnKeys = ['first', 'middle', 'last'] as const;

interface ResizeObserverMock {
    readonly callback: ResizeObserverCallback;
    readonly observe: ReturnType<typeof vi.fn>;
    readonly disconnect: ReturnType<typeof vi.fn>;
}

let observers: ResizeObserverMock[];
let latest: StableColumnWidths;
let host: HTMLDivElement;
let root: Root;
let grid: HTMLDivElement;
let gridRef: RefObject<DataGridHandle | null>;
let cache: ColumnWidthCache;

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

function addHeader(key: string, width: number): HTMLElement {
    const index = columnKeys.indexOf(key as (typeof columnKeys)[number]);
    const header = document.createElement('div');
    header.setAttribute('role', 'columnheader');
    header.setAttribute('aria-colindex', String(index + 1));
    header.getBoundingClientRect = (): DOMRect => rect(width);
    grid.appendChild(header);
    return header;
}

function addMeasuringCell(key: string): void {
    const cell = document.createElement('div');
    cell.dataset.measuringCellKey = key;
    grid.appendChild(cell);
}

function Harness({
    keys = columnKeys,
    widthCache = cache,
    queryKey = 'query-a',
    pathKey = '[]',
    attached = true,
    numericDefaults,
}: {
    readonly keys?: readonly string[];
    readonly widthCache?: ColumnWidthCache;
    readonly queryKey?: string;
    readonly pathKey?: string;
    readonly attached?: boolean;
    readonly numericDefaults?: ReadonlyMap<string, number>;
}): null {
    const result = useStableColumnWidths(gridRef, keys, widthCache, queryKey, pathKey, attached, numericDefaults);
    useLayoutEffect(() => {
        latest = result;
    });
    return null;
}

async function render(props: Parameters<typeof Harness>[0] = {}): Promise<void> {
    await act(async () => root.render(<Harness {...props} />));
}

function resizeHandle(key: string): HTMLElement {
    const index = columnKeys.indexOf(key as (typeof columnKeys)[number]);
    const header = [...grid.querySelectorAll<HTMLElement>('[role="columnheader"]')].find(
        (candidate) => candidate.getAttribute('aria-colindex') === String(index + 1),
    );
    if (!header) {
        throw new Error(`Missing header for ${key}`);
    }
    const handle = document.createElement('div');
    handle.className = 'rdg-resize-handle';
    header.appendChild(handle);
    return handle;
}

/** RDG ends a pointer resize when the handle loses pointer capture, which follows pointerup. */
function endPointerResize(handle: HTMLElement): void {
    act(() => {
        handle.dispatchEvent(new Event('lostpointercapture', { bubbles: true }));
    });
}

function report(widths: ColumnWidths): void {
    act(() => latest.onColumnWidthsChange(widths));
}

function setGridMetrics(width: number, scrollbarWidth = 0): void {
    grid.getBoundingClientRect = (): DOMRect => rect(width);
    Object.defineProperties(grid, {
        offsetWidth: { configurable: true, value: Math.ceil(width) },
        clientWidth: { configurable: true, value: Math.ceil(width) - scrollbarWidth },
    });
}

function notifyResize(observer: ResizeObserverMock, inlineSize: number, blockSize = 100): void {
    act(() => {
        observer.callback(
            [
                {
                    borderBoxSize: [{ inlineSize, blockSize }],
                    contentBoxSize: [{ inlineSize, blockSize }],
                    contentRect: rect(inlineSize),
                    devicePixelContentBoxSize: [{ inlineSize, blockSize }],
                    target: grid,
                },
            ],
            observer as unknown as ResizeObserver,
        );
    });
}

beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    grid = document.createElement('div');
    document.body.appendChild(grid);
    gridRef = { current: { element: grid, scrollToCell: vi.fn(), setActivePosition: vi.fn() } };
    cache = createColumnWidthCache();
    resetColumnWidthCache(cache, 'query-a');
    root = createRoot(host);
    observers = [];
    vi.stubGlobal(
        'ResizeObserver',
        class {
            public readonly observe = vi.fn();
            public readonly disconnect = vi.fn();
            public constructor(public readonly callback: ResizeObserverCallback) {
                observers.push(this);
            }
        },
    );
});

afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    grid.remove();
    vi.unstubAllGlobals();
});

describe('useStableColumnWidths', () => {
    it('uses numeric defaults without carrying over auto-fit widths or replacing manual widths', async () => {
        await render();
        addMeasuringCell('first');
        report(new Map([['first', { type: 'measured', width: 90 }]]));
        act(() => latest.resizeColumn('middle', 420));

        const numericDefaults = new Map([
            ['first', 120],
            ['middle', 180],
            ['last', 180],
        ]);
        await render({ numericDefaults });
        report(new Map([['first', { type: 'measured', width: 250 }]]));

        expect(latest.overrideFor('first').width).toBe(120);
        expect(latest.columnWidths.has('first')).toBe(false);
        expect(latest.columnWidths.get('middle')).toEqual({ type: 'resized', width: 420 });
        expect(latest.overrideFor('middle').maxWidth).toBeUndefined();

        addHeader('first', 120);
        const handle = resizeHandle('first');
        act(() => {
            handle.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
        });
        expect(latest.overrideFor('last')).toMatchObject({ width: 180, minWidth: 180 });
        endPointerResize(handle);

        await render();
        expect(latest.overrideFor('first').width).toBeUndefined();
        expect(latest.columnWidths.get('first')).toEqual({ type: 'measured', width: 90 });
    });

    it('holds rendered neighbors with numeric widths until the pointer resize ends', async () => {
        await render();
        addHeader('first', 90);
        addHeader('middle', 180);
        addHeader('last', 120);
        const handle = resizeHandle('middle');

        act(() => {
            handle.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, cancelable: true }));
        });

        expect(latest.overrideFor('first')).toEqual({
            width: 90,
            minWidth: 90,
            maxWidth: 90,
        });
        expect(latest.overrideFor('last')).toEqual({
            width: 120,
            minWidth: 120,
            maxWidth: 120,
        });
        expect(latest.overrideFor('middle')).toEqual({
            width: undefined,
            minWidth: undefined,
            maxWidth: undefined,
        });

        act(() => {
            handle.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0 }));
        });
        expect(latest.overrideFor('first').width).toBe(90);
        endPointerResize(handle);
        expect(latest.overrideFor('first').width).toBeUndefined();
    });

    it('does not cap or forget a resized width and only caps automatic widths', async () => {
        await render();
        addMeasuringCell('first');
        addHeader('middle', 180);
        const handle = resizeHandle('middle');
        act(() => {
            handle.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
        });
        expect(latest.overrideFor('first')).toEqual({ width: 50, minWidth: 50, maxWidth: 50 });
        report(
            new Map<string, ColumnWidth>([
                ['first', { type: 'measured', width: 500 }],
                ['middle', { type: 'resized', width: 480 }],
            ]),
        );
        endPointerResize(handle);

        expect(latest.overrideFor('first').maxWidth).toBe(AUTO_COLUMN_MAX_WIDTH);
        expect(latest.overrideFor('middle')).toEqual({
            width: undefined,
            minWidth: undefined,
            maxWidth: undefined,
        });
        expect(latest.columnWidths.get('middle')).toEqual({ type: 'resized', width: 480 });

        await render({ queryKey: 'query-a' });
        expect(latest.columnWidths.get('middle')).toEqual({ type: 'resized', width: 480 });
        resetColumnWidthCache(cache, 'query-b');
        await render({ queryKey: 'query-b' });
        expect(latest.columnWidths.size).toBe(0);
        resetColumnWidthCache(cache, 'query-a');
        await render({ queryKey: 'query-a' });
        expect(latest.columnWidths.size).toBe(0);
    });

    it('keeps a pointer hold through pointerup, pointercancel, keyup and focusout, then releases it after RDG records the width', async () => {
        await render();
        addHeader('first', 80);
        addHeader('middle', 100);
        const handle = resizeHandle('middle');
        // Stands in for RDG's root-delegated lost-capture handler, which reports the final widths.
        grid.addEventListener('lostpointercapture', () => {
            latest.onColumnWidthsChange(new Map([['middle', { type: 'resized', width: 260 }]]));
        });
        act(() => {
            handle.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
            handle.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0 }));
            handle.dispatchEvent(new MouseEvent('pointercancel', { bubbles: true, button: 0 }));
            handle.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'Shift' }));
            handle.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
        });
        expect(latest.overrideFor('first').width).toBe(80);

        endPointerResize(handle);

        expect(latest.columnWidths.get('middle')).toEqual({ type: 'resized', width: 260 });
        expect(latest.overrideFor('first').width).toBeUndefined();
    });

    it('releases double-click and Ctrl or Cmd keyboard holds after RDG records the width', async () => {
        await render();
        const first = addHeader('first', 75);
        addHeader('middle', 115);
        const handle = resizeHandle('middle');
        let keyboardWidth = 200;
        // Stand-ins for RDG's root-delegated handlers, which report the resized column as the gesture ends.
        grid.addEventListener('dblclick', () => {
            latest.onColumnWidthsChange(new Map([['middle', { type: 'resized', width: 300 }]]));
        });
        for (const type of ['keyup', 'focusout']) {
            grid.addEventListener(type, () => {
                keyboardWidth += 10;
                latest.onColumnWidthsChange(new Map([['first', { type: 'resized', width: keyboardWidth }]]));
            });
        }

        act(() => {
            handle.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, button: 0 }));
        });
        expect(latest.columnWidths.get('middle')).toEqual({ type: 'resized', width: 300 });
        expect(latest.overrideFor('first').width).toBeUndefined();

        for (const [modifier, releaseEvent] of [
            ['ctrlKey', new KeyboardEvent('keyup', { bubbles: true, key: 'ArrowRight', ctrlKey: true })],
            ['metaKey', new KeyboardEvent('keyup', { bubbles: true, key: 'ArrowRight', metaKey: true })],
            ['ctrlKey', new FocusEvent('focusout', { bubbles: true })],
        ] as const) {
            act(() => {
                first.dispatchEvent(
                    new KeyboardEvent('keydown', {
                        bubbles: true,
                        key: 'ArrowRight',
                        [modifier]: true,
                    }),
                );
            });
            expect(latest.overrideFor('middle').width).toBe(115);
            act(() => {
                first.dispatchEvent(releaseEvent);
            });
            expect(latest.columnWidths.get('first')).toEqual({ type: 'resized', width: keyboardWidth });
            expect(latest.overrideFor('middle').width).toBeUndefined();
        }
    });

    it.each([
        { ctrlKey: true, shiftKey: true },
        { metaKey: true, shiftKey: true },
        { ctrlKey: true, altKey: true },
        { metaKey: true, altKey: true },
        { ctrlKey: true, metaKey: true },
    ])('does not start a keyboard resize hold with extra modifiers: %j', async (modifiers): Promise<void> => {
        await render();
        const first = addHeader('first', 75);
        addHeader('middle', 115);

        act(() => {
            first.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowRight', ...modifiers }));
        });

        expect(latest.overrideFor('middle').width).toBeUndefined();
        report(new Map([['first', { type: 'resized', width: 85 }]]));
        expect(latest.columnWidths.has('first')).toBe(false);
    });

    it('clears automatic widths including offscreen entries on pane width changes and preserves manual entries', async () => {
        await render();
        addMeasuringCell('first');
        addMeasuringCell('last');
        addHeader('middle', 180);
        const handle = resizeHandle('middle');
        act(() => {
            handle.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
        });
        report(
            new Map<string, ColumnWidth>([
                ['first', { type: 'measured', width: 100 }],
                ['last', { type: 'measured', width: 140 }],
                ['middle', { type: 'resized', width: 440 }],
            ]),
        );
        endPointerResize(handle);
        grid.querySelector('[data-measuring-cell-key="last"]')?.remove();
        notifyResize(observers[0], 600);
        notifyResize(observers[0], 650);

        expect([...latest.columnWidths]).toEqual([['middle', { type: 'resized', width: 440 }]]);
    });

    it('uses the first inline size as a baseline and ignores height-only and sub-pixel notifications', async () => {
        await render();
        addMeasuringCell('first');
        report(new Map<string, ColumnWidth>([['first', { type: 'measured', width: 120 }]]));

        notifyResize(observers[0], 500, 100);
        expect(latest.columnWidths.size).toBe(1);
        notifyResize(observers[0], 500, 140);
        expect(latest.columnWidths.size).toBe(1);
        notifyResize(observers[0], 500.4, 160);
        expect(latest.columnWidths.size).toBe(1);
    });

    it('rejects stale automatic echo for an offscreen column and keeps a same-map no-op', async () => {
        await render();
        addMeasuringCell('first');
        report(new Map<string, ColumnWidth>([['first', { type: 'measured', width: 120 }]]));
        const before = latest.columnWidths;
        grid.querySelector('[data-measuring-cell-key="first"]')?.remove();

        report(
            new Map<string, ColumnWidth>([
                ['first', { type: 'measured', width: 200 }],
                ['last', { type: 'measured', width: 300 }],
            ]),
        );

        expect(latest.columnWidths).toBe(before);
        expect(latest.columnWidths.get('first')).toEqual({ type: 'measured', width: 120 });
        expect(latest.columnWidths.has('last')).toBe(false);
    });

    it('accepts measured widths while RDG temporarily clears its imperative handle', async () => {
        await render();
        addMeasuringCell('first');
        gridRef.current = null;

        report(new Map<string, ColumnWidth>([['first', { type: 'measured', width: 180 }]]));

        expect(latest.columnWidths.get('first')).toEqual({ type: 'measured', width: 180 });
    });

    it('accepts the initial measured widths before any grid element is known', async () => {
        gridRef.current = null;
        await render();

        report(new Map<string, ColumnWidth>([['middle', { type: 'measured', width: 160 }]]));

        expect(latest.columnWidths.get('middle')).toEqual({ type: 'measured', width: 160 });
    });

    it('clears an active hold when the listener lifecycle changes', async () => {
        await render();
        addHeader('first', 80);
        addHeader('middle', 100);
        act(() => {
            resizeHandle('middle').dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
        });
        expect(latest.overrideFor('first').width).toBe(80);

        await render({ keys: [...columnKeys] });

        expect(latest.overrideFor('first').width).toBeUndefined();
        expect(latest.overrideFor('middle').maxWidth).toBe(AUTO_COLUMN_MAX_WIDTH);
    });

    it('restores only manual widths for each visited path', async () => {
        await render();
        addMeasuringCell('first');
        addHeader('middle', 180);
        const rootHandle = resizeHandle('middle');
        act(() => {
            rootHandle.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
        });
        report(
            new Map<string, ColumnWidth>([
                ['first', { type: 'measured', width: 210 }],
                ['middle', { type: 'resized', width: 480 }],
            ]),
        );
        endPointerResize(rootHandle);

        await render({ pathKey: '["details"]' });
        expect([...latest.columnWidths]).toEqual([]);
        addMeasuringCell('last');
        act(() => {
            rootHandle.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
        });
        report(
            new Map<string, ColumnWidth>([
                ['last', { type: 'measured', width: 260 }],
                ['middle', { type: 'resized', width: 360 }],
            ]),
        );
        endPointerResize(rootHandle);

        await render();
        expect([...latest.columnWidths]).toEqual([['middle', { type: 'resized', width: 480 }]]);
        expect(cache.byPath.get('[]')).toEqual(new Map([['middle', { type: 'resized', width: 480 }]]));

        await render({ pathKey: '["details"]' });
        expect([...latest.columnWidths]).toEqual([['middle', { type: 'resized', width: 360 }]]);
    });

    it('pins restored neighbors and rejects stale resized and measured echoes', async () => {
        resetColumnWidthCache(cache, 'query-a');
        cache.byPath.set(
            '[]',
            new Map<string, ColumnWidth>([
                ['first', { type: 'resized', width: 90 }],
                ['middle', { type: 'resized', width: 180 }],
                ['last', { type: 'resized', width: 140 }],
            ]),
        );
        await render();
        addHeader('first', 90);
        addHeader('middle', 180);
        addMeasuringCell('last');
        const handle = resizeHandle('middle');
        act(() => {
            handle.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
        });

        expect(latest.overrideFor('first')).toEqual({ width: 90, minWidth: 90, maxWidth: 90 });
        expect(latest.overrideFor('last')).toEqual({ width: 140, minWidth: 140, maxWidth: 140 });
        expect(latest.overrideFor('middle')).toEqual({
            width: undefined,
            minWidth: undefined,
            maxWidth: undefined,
        });

        report(
            new Map<string, ColumnWidth>([
                ['first', { type: 'resized', width: 190 }],
                ['middle', { type: 'resized', width: 480 }],
                ['last', { type: 'measured', width: 240 }],
            ]),
        );

        expect(latest.columnWidths.get('first')).toEqual({ type: 'resized', width: 90 });
        expect(latest.columnWidths.get('middle')).toEqual({ type: 'resized', width: 480 });
        expect(latest.columnWidths.get('last')).toEqual({ type: 'resized', width: 140 });
    });

    it.each([
        { automaticCount: 2, innerWidth: 1001.5, baseWidth: 400, expected: [101, 100] },
        {
            automaticCount: 7,
            innerWidth: 1000.4,
            baseWidth: 95,
            expected: [48, 48, 48, 48, 48, 48, 47],
        },
    ])(
        'allocates equal extra width to $automaticCount automatic columns',
        async ({ automaticCount, innerWidth, baseWidth, expected }) => {
            const keys = Array.from({ length: automaticCount }, (_, index) => `column-${index}`);
            await render({ keys });
            setGridMetrics(innerWidth);
            for (const key of keys) {
                addMeasuringCell(key);
            }

            report(new Map<string, ColumnWidth>(keys.map((key) => [key, { type: 'measured', width: baseWidth }])));

            const allocated = keys.map((key) => latest.overrideFor(key).minWidth ?? 0);
            expect(allocated.map((width) => width - baseWidth)).toEqual(expected);
            expect(innerWidth - allocated.reduce((sum, width) => sum + width, 0)).toBeLessThan(1);
        },
    );

    it('fills automatic widths only and ignores unused cached manual keys', async () => {
        cache.byPath.set('[]', new Map<string, ColumnWidth>([['middle', { type: 'resized', width: 400 }]]));
        cache.byPath.set('["other"]', new Map<string, ColumnWidth>([['unused', { type: 'resized', width: 900 }]]));
        await render();
        setGridMetrics(1001.5, 1.5);
        for (const key of columnKeys) {
            addMeasuringCell(key);
        }

        report(
            new Map<string, ColumnWidth>([
                ['first', { type: 'measured', width: 100 }],
                ['middle', { type: 'resized', width: 400 }],
                ['last', { type: 'measured', width: 100 }],
            ]),
        );

        expect(latest.overrideFor('middle')).toEqual({
            width: undefined,
            minWidth: undefined,
            maxWidth: undefined,
        });
        expect(latest.overrideFor('first').minWidth).toBe(300);
        expect(latest.overrideFor('last').minWidth).toBe(300);
        expect(cache.byPath.get('[]')).toEqual(new Map([['middle', { type: 'resized', width: 400 }]]));
    });

    it('defers fill until all current columns are known and never fits a wider-than-pane layout', async () => {
        await render({ keys: columnKeys });
        setGridMetrics(1000.4);
        for (const key of columnKeys.slice(0, 2)) {
            addMeasuringCell(key);
        }
        report(
            new Map<string, ColumnWidth>(columnKeys.slice(0, 2).map((key) => [key, { type: 'measured', width: 20 }])),
        );
        expect(latest.overrideFor(columnKeys[0]).minWidth).toBeUndefined();

        const hundredKeys = Array.from({ length: 100 }, (_, index) => `column-${index}`);
        await render({ keys: hundredKeys });
        for (const key of hundredKeys) {
            addMeasuringCell(key);
        }
        report(new Map<string, ColumnWidth>(hundredKeys.map((key) => [key, { type: 'measured', width: 20 }])));
        expect(latest.overrideFor(hundredKeys[99]).minWidth).toBeUndefined();
    });

    it('does not fill while a resize is held after pointerup and leaves the active resizer uncapped', async () => {
        await render();
        setGridMetrics(1000);
        for (const key of columnKeys) {
            addMeasuringCell(key);
        }
        addHeader('first', 90);
        addHeader('middle', 180);
        addHeader('last', 120);
        const handle = resizeHandle('middle');
        act(() => {
            handle.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
            handle.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0 }));
        });

        report(
            new Map<string, ColumnWidth>([
                ['first', { type: 'measured', width: 90 }],
                ['middle', { type: 'resized', width: 480 }],
                ['last', { type: 'measured', width: 120 }],
            ]),
        );

        expect(latest.overrideFor('first')).toEqual({ width: 90, minWidth: 90, maxWidth: 90 });
        expect(latest.overrideFor('middle')).toEqual({
            width: undefined,
            minWidth: undefined,
            maxWidth: undefined,
        });
        expect(latest.overrideFor('last')).toEqual({ width: 120, minWidth: 120, maxWidth: 120 });
    });

    it('clears fill on pane and scope changes without clearing manual widths', async () => {
        cache.byPath.set('[]', new Map<string, ColumnWidth>([['middle', { type: 'resized', width: 400 }]]));
        await render();
        setGridMetrics(1000);
        for (const key of columnKeys) {
            addMeasuringCell(key);
        }
        report(
            new Map<string, ColumnWidth>([
                ['first', { type: 'measured', width: 100 }],
                ['middle', { type: 'resized', width: 400 }],
                ['last', { type: 'measured', width: 100 }],
            ]),
        );
        expect(latest.overrideFor('first').minWidth).toBe(300);

        notifyResize(observers[0], 900);
        notifyResize(observers[0], 1100);
        expect(latest.overrideFor('first').minWidth).toBeUndefined();
        expect(latest.columnWidths.get('middle')).toEqual({ type: 'resized', width: 400 });

        setGridMetrics(1200);
        report(
            new Map<string, ColumnWidth>([
                ['first', { type: 'measured', width: 100 }],
                ['middle', { type: 'resized', width: 400 }],
                ['last', { type: 'measured', width: 100 }],
            ]),
        );
        expect(latest.overrideFor('first')).toMatchObject({
            minWidth: 400,
            maxWidth: AUTO_COLUMN_MAX_WIDTH,
        });
        await render({ pathKey: '["details"]' });
        expect(latest.overrideFor('first').minWidth).toBeUndefined();
    });

    it('preserves a filled width at pointer down and accepts the resize delta before release', async () => {
        await render();
        setGridMetrics(1314);
        for (const key of columnKeys) {
            addMeasuringCell(key);
        }
        report(
            new Map<string, ColumnWidth>([
                ['first', { type: 'measured', width: 320 }],
                ['middle', { type: 'measured', width: 50 }],
                ['last', { type: 'measured', width: 50 }],
            ]),
        );
        const first = addHeader('first', 320);
        addHeader('middle', 50);
        addHeader('last', 50);
        expect(latest.overrideFor('first').minWidth).toBe(618);
        first.getBoundingClientRect = (): DOMRect => rect(618);
        const handle = resizeHandle('first');

        act(() => {
            handle.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
        });
        expect(latest.columnWidths.get('first')).toEqual({ type: 'measured', width: 618 });
        expect(latest.overrideFor('first')).toEqual({
            width: undefined,
            minWidth: undefined,
            maxWidth: undefined,
        });

        report(new Map<string, ColumnWidth>([['first', { type: 'resized', width: 668 }]]));
        expect(latest.columnWidths.get('first')).toEqual({ type: 'resized', width: 668 });
        act(() => {
            handle.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0 }));
        });
        expect(latest.columnWidths.get('first')).toEqual({ type: 'resized', width: 668 });
        endPointerResize(handle);
        expect(latest.columnWidths.get('first')).toEqual({ type: 'resized', width: 668 });
        expect(latest.overrideFor('first').maxWidth).toBeUndefined();
    });

    it('keeps a no-movement filled resize automatic and retains a filled minimum', async () => {
        await render();
        setGridMetrics(1314);
        for (const key of columnKeys) {
            addMeasuringCell(key);
        }
        report(
            new Map<string, ColumnWidth>([
                ['first', { type: 'measured', width: 320 }],
                ['middle', { type: 'measured', width: 50 }],
                ['last', { type: 'measured', width: 50 }],
            ]),
        );
        addHeader('first', 618);
        addHeader('middle', 50);
        addHeader('last', 50);
        const handle = resizeHandle('first');
        act(() => {
            handle.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
            handle.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0 }));
        });
        report(new Map<string, ColumnWidth>([['first', { type: 'measured', width: 320 }]]));
        endPointerResize(handle);

        expect(latest.columnWidths.get('first')).toEqual({ type: 'measured', width: 320 });
        expect(latest.overrideFor('first')).toEqual({
            width: undefined,
            minWidth: 618,
            maxWidth: AUTO_COLUMN_MAX_WIDTH,
        });
        expect(cache.byPath.has('[]')).toBe(false);
    });

    it('seeds keyboard resizing from the filled header width and permits shrinking below fill', async () => {
        await render();
        setGridMetrics(1314);
        for (const key of columnKeys) {
            addMeasuringCell(key);
        }
        report(
            new Map<string, ColumnWidth>([
                ['first', { type: 'measured', width: 320 }],
                ['middle', { type: 'measured', width: 50 }],
                ['last', { type: 'measured', width: 50 }],
            ]),
        );
        const header = addHeader('first', 618);
        addHeader('middle', 50);
        addHeader('last', 50);
        act(() => {
            header.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowRight', ctrlKey: true }));
        });
        expect(latest.columnWidths.get('first')).toEqual({ type: 'measured', width: 618 });

        report(new Map<string, ColumnWidth>([['first', { type: 'resized', width: 628 }]]));
        expect(latest.columnWidths.get('first')).toEqual({ type: 'resized', width: 628 });
        report(new Map<string, ColumnWidth>([['first', { type: 'resized', width: 500 }]]));
        expect(latest.columnWidths.get('first')).toEqual({ type: 'resized', width: 500 });
        act(() => {
            header.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'ArrowRight', ctrlKey: true }));
        });
        expect(latest.columnWidths.get('first')).toEqual({ type: 'resized', width: 500 });
    });

    it('applies a pending initial fill when the grid element becomes available', async () => {
        const keys = ['left', 'right'] as const;
        gridRef.current = null;
        await render({ keys });
        report(
            new Map<string, ColumnWidth>([
                ['left', { type: 'measured', width: 100 }],
                ['right', { type: 'measured', width: 200 }],
            ]),
        );
        expect(latest.overrideFor('left').minWidth).toBeUndefined();

        setGridMetrics(1000);
        gridRef.current = { element: grid, scrollToCell: vi.fn(), setActivePosition: vi.fn() };
        await render({ keys });

        expect(latest.overrideFor('left').minWidth).toBe(450);
        expect(latest.overrideFor('right').minWidth).toBe(550);
    });

    it('discards pending initial fill after scope change or detachment', async () => {
        const keys = ['left', 'right'] as const;
        gridRef.current = null;
        await render({ keys });
        report(
            new Map<string, ColumnWidth>([
                ['left', { type: 'measured', width: 100 }],
                ['right', { type: 'measured', width: 200 }],
            ]),
        );

        await render({ keys, pathKey: '["nested"]' });
        gridRef.current = { element: grid, scrollToCell: vi.fn(), setActivePosition: vi.fn() };
        setGridMetrics(1000);
        await render({ keys, pathKey: '["nested"]' });
        expect(latest.overrideFor('left').minWidth).toBeUndefined();

        gridRef.current = null;
        report(
            new Map<string, ColumnWidth>([
                ['left', { type: 'measured', width: 100 }],
                ['right', { type: 'measured', width: 200 }],
            ]),
        );
        await render({ keys, pathKey: '["nested"]', attached: false });
        gridRef.current = { element: grid, scrollToCell: vi.fn(), setActivePosition: vi.fn() };
        await render({ keys, pathKey: '["nested"]' });
        expect(latest.overrideFor('left').minWidth).toBeUndefined();
    });

    it('disconnects the pane observer when unmounted', async () => {
        await render();

        await act(async () => root.unmount());

        expect(observers[0].disconnect).toHaveBeenCalledOnce();
        root = createRoot(host);
    });
});
