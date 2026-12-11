/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as React from 'react';
import { type ColumnWidth, type ColumnWidths, type DataGridHandle } from 'react-data-grid';
import { flushSync } from 'react-dom';
import { isColumnResizeShortcut } from './useColumnResizeKeyboardGuard';

export const AUTO_COLUMN_MAX_WIDTH = 320;

export interface ColumnWidthCache {
    queryKey: string | undefined;
    readonly byPath: Map<string, ReadonlyMap<string, ColumnWidth>>;
}

/** The executed query and the path a Table page was loaded for. Widths reset when it changes. */
export interface ColumnWidthScope {
    readonly queryKey: string;
    readonly pathKey: string;
}

export interface StableColumnWidths {
    readonly columnWidths: ColumnWidths;
    readonly onColumnWidthsChange: (widths: ColumnWidths) => void;
    readonly resizeColumn: (columnKey: string, width: number) => void;
    readonly commitFittedWidth: (columnKey: string, width: number) => void;
    readonly overrideFor: (columnKey: string) => {
        readonly width?: number;
        readonly minWidth?: number;
        readonly maxWidth?: number;
    };
}

interface WidthState {
    readonly queryKey: string;
    readonly pathKey: string;
    readonly widths: ColumnWidths;
    readonly fill: ReadonlyMap<string, number>;
}

type HoldGesture = 'pointer' | 'keyboard' | 'doubleClick';

interface ResizeHold {
    readonly columnKey: string;
    readonly activeWidth: number;
    readonly widths: ReadonlyMap<string, number>;
    readonly gesture: HoldGesture;
}

// RDG ends each kind of resize in a root-delegated React handler for these events and does not stop
// their propagation, so a document listener in the bubble phase runs after RDG reported the widths.
const holdReleaseEvents: Readonly<Record<HoldGesture, readonly string[]>> = {
    pointer: ['lostpointercapture'],
    keyboard: ['keyup', 'focusout'],
    doubleClick: ['dblclick'],
};
const releaseEventTypes = Object.values(holdReleaseEvents).flat();

const emptyColumnWidths: ColumnWidths = new Map();
const emptyFill: ReadonlyMap<string, number> = new Map();

export function createColumnWidthCache(): ColumnWidthCache {
    return {
        queryKey: undefined,
        byPath: new Map(),
    };
}

export function columnWidthQueryKey(query: {
    readonly filter: string;
    readonly project: string;
    readonly sort: string;
    readonly skip: number;
    readonly limit: number;
}): string {
    return JSON.stringify([query.filter, query.project, query.sort, query.skip, query.limit]);
}

export function columnWidthScope(
    query: Parameters<typeof columnWidthQueryKey>[0],
    path: readonly string[],
): ColumnWidthScope {
    return { queryKey: columnWidthQueryKey(query), pathKey: JSON.stringify(path) };
}

export function resetColumnWidthCache(cache: ColumnWidthCache, queryKey: string): void {
    if (cache.queryKey === queryKey) {
        return;
    }
    cache.queryKey = queryKey;
    cache.byPath.clear();
}

function initialWidthState(cache: ColumnWidthCache, queryKey: string, pathKey: string): WidthState {
    return {
        queryKey,
        pathKey,
        widths: cache.queryKey === queryKey ? (cache.byPath.get(pathKey) ?? emptyColumnWidths) : emptyColumnWidths,
        fill: emptyFill,
    };
}

function innerInlineSize(element: HTMLElement): number {
    return element.getBoundingClientRect().width - (element.offsetWidth - element.clientWidth);
}

function computeFill(
    widths: ColumnWidths,
    columnKeys: readonly string[],
    innerWidth: number,
): ReadonlyMap<string, number> | undefined {
    if (!columnKeys.every((key) => widths.has(key))) {
        return undefined;
    }
    const automaticKeys = columnKeys.filter((key) => widths.get(key)?.type === 'measured');
    if (automaticKeys.length === 0) {
        return undefined;
    }
    const totalWidth = columnKeys.reduce((total, key) => total + (widths.get(key)?.width ?? 0), 0);
    const surplusPixels = Math.floor(innerWidth - totalWidth);
    if (surplusPixels <= 0) {
        return undefined;
    }
    const extraWidth = Math.floor(surplusPixels / automaticKeys.length);
    const remainder = surplusPixels % automaticKeys.length;
    return new Map(
        automaticKeys.map((key, index) => [
            key,
            (widths.get(key)?.width ?? 0) + extraWidth + (index < remainder ? 1 : 0),
        ]),
    );
}

export function useStableColumnWidths(
    gridRef: React.RefObject<DataGridHandle | null>,
    columnKeys: readonly string[],
    cache: ColumnWidthCache,
    queryKey: string,
    pathKey: string,
    attached: boolean,
    numericDefaults?: ReadonlyMap<string, number>,
): StableColumnWidths {
    const [state, setState] = React.useState(() => initialWidthState(cache, queryKey, pathKey));
    if (state.queryKey !== queryKey || state.pathKey !== pathKey) {
        // Reset while rendering, so no effect or callback ever sees the previous scope's widths.
        setState(initialWidthState(cache, queryKey, pathKey));
    }
    const [hold, setHold] = React.useState<ResizeHold | undefined>(undefined);
    const holdRef = React.useRef<ResizeHold | undefined>(undefined);
    const gridElementRef = React.useRef<HTMLDivElement | undefined>(undefined);
    const pendingFillRef = React.useRef(false);
    const columnKeySet = React.useMemo(() => new Set(columnKeys), [columnKeys]);
    const usesNumericDefaults = numericDefaults !== undefined;
    const stateWidths = React.useMemo(
        () =>
            usesNumericDefaults
                ? new Map([...state.widths].filter(([, width]) => width.type === 'resized'))
                : state.widths,
        [state.widths, usesNumericDefaults],
    );
    const columnWidths = React.useMemo<ColumnWidths>(() => {
        const active = hold;
        const activeEntry = active === undefined ? undefined : stateWidths.get(active.columnKey);
        if (active === undefined || activeEntry?.type === 'resized') {
            return stateWidths;
        }
        const widths = new Map(stateWidths);
        widths.set(active.columnKey, {
            type: activeEntry?.type ?? 'measured',
            width: active.activeWidth,
        });
        return widths;
    }, [hold, stateWidths]);
    const fill = state.fill;

    React.useLayoutEffect(() => {
        const grid = gridRef.current?.element;
        if (attached && grid) {
            gridElementRef.current = grid;
            if (pendingFillRef.current) {
                pendingFillRef.current = false;
                setState((current) => {
                    const nextFill = computeFill(current.widths, columnKeys, innerInlineSize(grid));
                    return nextFill === undefined ? current : { ...current, fill: nextFill };
                });
            }
        }
    });

    const onColumnWidthsChange = React.useCallback(
        (widths: ColumnWidths): void => {
            const liveGridElement = gridRef.current?.element;
            if (liveGridElement) {
                gridElementRef.current = liveGridElement;
            }
            const gridElement = liveGridElement ?? gridElementRef.current;
            const gestureColumnKey = holdRef.current?.columnKey;
            const innerWidth = gridElement === undefined ? undefined : innerInlineSize(gridElement);
            const measuringCellKeys =
                gridElement === undefined
                    ? undefined
                    : new Set(
                          [...gridElement.querySelectorAll<HTMLElement>('[data-measuring-cell-key]')].map(
                              (cell) => cell.dataset.measuringCellKey,
                          ),
                      );
            setState((current) => {
                const nextWidths = new Map(current.widths);
                let changed = false;
                let measuredChanged = false;
                for (const [key, width] of widths) {
                    if (!columnKeySet.has(key)) {
                        continue;
                    }
                    const previous = nextWidths.get(key);
                    const measuringCellPresent = measuringCellKeys === undefined || measuringCellKeys.has(key);
                    if (
                        (width.type === 'resized' && gestureColumnKey !== key) ||
                        (width.type === 'measured' && (usesNumericDefaults || previous?.type === 'resized'))
                    ) {
                        continue;
                    }
                    if (!measuringCellPresent && width.type !== 'resized') {
                        continue;
                    }
                    if (previous?.type !== width.type || previous.width !== width.width) {
                        nextWidths.set(key, width);
                        changed = true;
                        if (width.type === 'measured') {
                            measuredChanged = true;
                        }
                    }
                }
                let nextFill = current.fill;
                if (gestureColumnKey === undefined && measuredChanged) {
                    if (innerWidth === undefined) {
                        pendingFillRef.current = true;
                    } else {
                        nextFill = computeFill(nextWidths, columnKeys, innerWidth) ?? nextFill;
                    }
                }
                if (!changed && nextFill === current.fill) {
                    return current;
                }
                return { ...current, widths: nextWidths, fill: nextFill };
            });
        },
        [columnKeySet, columnKeys, gridRef, usesNumericDefaults],
    );

    const overrideFor = React.useCallback(
        (columnKey: string): { readonly width?: number; readonly minWidth?: number; readonly maxWidth?: number } => {
            const activeResizer = hold?.columnKey === columnKey;
            const fillWidth = usesNumericDefaults ? undefined : fill.get(columnKey);
            const defaultWidth = numericDefaults?.get(columnKey);
            let heldWidth: number | undefined;
            if (hold && !activeResizer) {
                heldWidth =
                    hold.widths.get(columnKey) ??
                    Math.max(columnWidths.get(columnKey)?.width ?? defaultWidth ?? 50, fillWidth ?? 0);
            }
            const width = columnWidths.get(columnKey);
            let minWidth: number | undefined;
            if (hold) {
                minWidth = heldWidth;
            } else if (width?.type !== 'resized') {
                minWidth = fillWidth;
            }
            return {
                width: heldWidth ?? defaultWidth,
                minWidth,
                // A fill minimum above 320 intentionally makes RDG ignore the lower content-fit max.
                maxWidth:
                    activeResizer || (!hold && width?.type === 'resized')
                        ? undefined
                        : (heldWidth ?? AUTO_COLUMN_MAX_WIDTH),
            };
        },
        [columnWidths, fill, hold, numericDefaults, usesNumericDefaults],
    );

    const resizeColumn = React.useCallback(
        (columnKey: string, width: number): void => {
            if (!columnKeySet.has(columnKey) || !Number.isSafeInteger(width) || width <= 0) {
                return;
            }
            setState((current) => {
                const previous = current.widths.get(columnKey);
                if (previous?.type === 'resized' && previous.width === width) {
                    return current;
                }
                const widths = new Map(current.widths);
                widths.set(columnKey, { type: 'resized', width });
                return { ...current, widths };
            });
        },
        [columnKeySet],
    );

    const commitFittedWidth = React.useCallback(
        (columnKey: string, width: number): void => {
            if (!columnKeySet.has(columnKey) || !Number.isFinite(width) || width <= 0) {
                return;
            }
            setState((current) => {
                if (current.widths.get(columnKey)?.type === 'resized') {
                    return current;
                }
                const widths = new Map(current.widths);
                widths.set(columnKey, { type: 'resized', width });
                return { ...current, widths };
            });
        },
        [columnKeySet],
    );

    React.useEffect(() => {
        if (cache.queryKey !== state.queryKey) {
            return;
        }
        const manualWidths = new Map([...state.widths].filter(([, width]) => width.type === 'resized'));
        if (manualWidths.size === 0) {
            cache.byPath.delete(state.pathKey);
        } else {
            cache.byPath.set(state.pathKey, manualWidths);
        }
    }, [cache, state]);

    React.useEffect(() => {
        if (!attached) {
            holdRef.current = undefined;
            pendingFillRef.current = false;
            setHold(undefined);
            return;
        }
        const grid = gridRef.current?.element;
        if (!grid) {
            return;
        }

        function columnKeyForHeader(header: Element): string | undefined {
            const columnIndex = Number(header.getAttribute('aria-colindex')) - 1;
            if (!Number.isInteger(columnIndex) || columnIndex < 0) {
                return undefined;
            }
            return columnKeys[columnIndex];
        }

        function startHold(target: EventTarget | null, gesture: HoldGesture): void {
            if (!(target instanceof Element)) {
                return;
            }
            const header = target.closest('[role="columnheader"]');
            if (!header || !grid?.contains(header)) {
                return;
            }
            const resizingColumnKey = columnKeyForHeader(header);
            if (resizingColumnKey === undefined) {
                return;
            }
            const heldWidths = new Map<string, number>();
            for (const renderedHeader of grid.querySelectorAll<HTMLElement>('[role="columnheader"]')) {
                const key = columnKeyForHeader(renderedHeader);
                if (key !== undefined && key !== resizingColumnKey) {
                    heldWidths.set(key, renderedHeader.getBoundingClientRect().width);
                }
            }
            const nextHold = {
                columnKey: resizingColumnKey,
                activeWidth: header.getBoundingClientRect().width,
                widths: heldWidths,
                gesture,
            };
            holdRef.current = nextHold;
            flushSync(() => {
                setHold(nextHold);
            });
        }

        function releaseHold(event: Event): void {
            const gesture = holdRef.current?.gesture;
            if (gesture === undefined || !holdReleaseEvents[gesture].includes(event.type)) {
                return;
            }
            holdRef.current = undefined;
            setHold(undefined);
        }

        function isResizeHandlePress(event: MouseEvent): boolean {
            return (
                event.button === 0 &&
                event.target instanceof Element &&
                event.target.closest('.rdg-resize-handle') !== null
            );
        }

        function onPointerDown(event: PointerEvent): void {
            if (isResizeHandlePress(event)) {
                startHold(event.target, 'pointer');
            }
        }

        function onDoubleClick(event: MouseEvent): void {
            if (isResizeHandlePress(event)) {
                startHold(event.target, 'doubleClick');
            }
        }

        function onKeyDown(event: KeyboardEvent): void {
            if (isColumnResizeShortcut(event)) {
                startHold(event.target, 'keyboard');
            }
        }

        // Holds start in the capture phase, before RDG re-measures the other columns, and end in
        // the bubble phase, after RDG has handled the same event.
        const ownerDocument = grid.ownerDocument;
        ownerDocument.addEventListener('pointerdown', onPointerDown, true);
        ownerDocument.addEventListener('dblclick', onDoubleClick, true);
        ownerDocument.addEventListener('keydown', onKeyDown, true);
        for (const type of releaseEventTypes) {
            ownerDocument.addEventListener(type, releaseHold);
        }
        return () => {
            holdRef.current = undefined;
            setHold(undefined);
            ownerDocument.removeEventListener('pointerdown', onPointerDown, true);
            ownerDocument.removeEventListener('dblclick', onDoubleClick, true);
            ownerDocument.removeEventListener('keydown', onKeyDown, true);
            for (const type of releaseEventTypes) {
                ownerDocument.removeEventListener(type, releaseHold);
            }
        };
    }, [attached, columnKeys, gridRef]);

    React.useEffect(() => {
        if (!attached) {
            return;
        }
        const grid = gridRef.current?.element;
        const ResizeObserverConstructor = grid?.ownerDocument.defaultView?.ResizeObserver;
        if (!grid || !ResizeObserverConstructor) {
            return;
        }
        let previousInlineSize: number | undefined;
        const observer = new ResizeObserverConstructor((entries) => {
            for (const entry of entries) {
                const inlineSize = entry.borderBoxSize[0]?.inlineSize;
                if (inlineSize === undefined) {
                    continue;
                }
                if (previousInlineSize !== undefined && Math.abs(inlineSize - previousInlineSize) > 0.5) {
                    setState((current) => {
                        const widths = new Map([...current.widths].filter(([, width]) => width.type === 'resized'));
                        if (widths.size === current.widths.size) {
                            return current.fill.size === 0 ? current : { ...current, fill: emptyFill };
                        }
                        return { ...current, widths, fill: emptyFill };
                    });
                }
                previousInlineSize = inlineSize;
            }
        });
        observer.observe(grid);
        return () => observer.disconnect();
    }, [attached, gridRef]);

    return { columnWidths, onColumnWidthsChange, resizeColumn, commitFittedWidth, overrideFor };
}
