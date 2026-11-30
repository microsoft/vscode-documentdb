/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as React from 'react';
import { flushSync } from 'react-dom';
import { type ColumnWidth, type ColumnWidths, type DataGridHandle } from 'react-data-grid';

export const AUTO_COLUMN_MAX_WIDTH = 320;

export interface ColumnWidthCache {
    queryKey: string | undefined;
    readonly byPath: Map<string, ReadonlyMap<string, ColumnWidth>>;
}

export interface StableColumnWidths {
    readonly columnWidths: ColumnWidths;
    readonly onColumnWidthsChange: (widths: ColumnWidths) => void;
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

interface ResizeHold {
    readonly columnKey: string;
    readonly widths: ReadonlyMap<string, number>;
}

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

export function resetColumnWidthCache(cache: ColumnWidthCache, queryKey: string): void {
    if (cache.queryKey === queryKey) {
        return;
    }
    cache.queryKey = queryKey;
    cache.byPath.clear();
}

function restoredWidths(cache: ColumnWidthCache, queryKey: string, pathKey: string): ColumnWidths {
    return cache.queryKey === queryKey ? (cache.byPath.get(pathKey) ?? emptyColumnWidths) : emptyColumnWidths;
}

export function useStableColumnWidths(
    gridRef: React.RefObject<DataGridHandle | null>,
    columnKeys: readonly string[],
    cache: ColumnWidthCache,
    queryKey: string,
    pathKey: string,
    attached: boolean,
): StableColumnWidths {
    const [state, setState] = React.useState<WidthState>({
        queryKey,
        pathKey,
        widths: restoredWidths(cache, queryKey, pathKey),
        fill: emptyFill,
    });
    const [hold, setHold] = React.useState<ResizeHold | undefined>(undefined);
    const releaseTimerRef = React.useRef<number | undefined>(undefined);
    const holdRef = React.useRef<ResizeHold | undefined>(undefined);
    const gridElementRef = React.useRef<HTMLDivElement | undefined>(undefined);
    const columnKeySet = React.useMemo(() => new Set(columnKeys), [columnKeys]);
    const columnWidths =
        state.queryKey === queryKey && state.pathKey === pathKey
            ? state.widths
            : restoredWidths(cache, queryKey, pathKey);
    const fill =
        state.queryKey === queryKey && state.pathKey === pathKey ? state.fill : emptyFill;

    React.useLayoutEffect(() => {
        if (gridRef.current?.element) {
            gridElementRef.current = gridRef.current.element;
        }
    });

    React.useEffect(() => {
        setState((current) =>
            current.queryKey === queryKey && current.pathKey === pathKey
                ? current
                : {
                      queryKey,
                      pathKey,
                      widths: restoredWidths(cache, queryKey, pathKey),
                      fill: emptyFill,
                  },
        );
        if (releaseTimerRef.current !== undefined) {
            clearTimeout(releaseTimerRef.current);
            releaseTimerRef.current = undefined;
        }
        holdRef.current = undefined;
        setHold(undefined);
    }, [cache, pathKey, queryKey]);

    const onColumnWidthsChange = React.useCallback(
        (widths: ColumnWidths): void => {
            const liveGridElement = gridRef.current?.element;
            if (liveGridElement) {
                gridElementRef.current = liveGridElement;
            }
            const gridElement = liveGridElement ?? gridElementRef.current;
            const gestureColumnKey = holdRef.current?.columnKey;
            const gridRectWidth = gridElement?.getBoundingClientRect().width;
            const innerWidth =
                gridElement === undefined || gridRectWidth === undefined
                    ? undefined
                    : gridRectWidth - (gridElement.offsetWidth - gridElement.clientWidth);
            const measuringCellKeys =
                gridElement === undefined
                    ? undefined
                    : new Set(
                          [
                              ...gridElement.querySelectorAll<HTMLElement>(
                                  '[data-measuring-cell-key]',
                              ),
                          ].map((cell) => cell.dataset.measuringCellKey),
                      );
            setState((current) => {
                const sameScope = current.queryKey === queryKey && current.pathKey === pathKey;
                const nextWidths = new Map(
                    sameScope ? current.widths : restoredWidths(cache, queryKey, pathKey),
                );
                let changed = !sameScope;
                let measuredChanged = false;
                for (const [key, width] of widths) {
                    if (!columnKeySet.has(key)) {
                        continue;
                    }
                    const previous = nextWidths.get(key);
                    const measuringCellPresent =
                        measuringCellKeys === undefined || measuringCellKeys.has(key);
                    if (
                        (width.type === 'resized' && gestureColumnKey !== key) ||
                        (width.type === 'measured' && previous?.type === 'resized')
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
                let nextFill = sameScope ? current.fill : emptyFill;
                if (
                    gestureColumnKey === undefined &&
                    measuredChanged &&
                    innerWidth !== undefined &&
                    columnKeys.every((key) => nextWidths.has(key))
                ) {
                    const automaticKeys = columnKeys.filter(
                        (key) => nextWidths.get(key)?.type === 'measured',
                    );
                    if (automaticKeys.length > 0) {
                        const totalWidth = columnKeys.reduce(
                            (total, key) => total + (nextWidths.get(key)?.width ?? 0),
                            0,
                        );
                        const surplusPixels = Math.floor(innerWidth - totalWidth);
                        if (surplusPixels > 0) {
                            const extraWidth = Math.floor(surplusPixels / automaticKeys.length);
                            const remainder = surplusPixels % automaticKeys.length;
                            nextFill = new Map(
                                automaticKeys.map((key, index) => [
                                    key,
                                    (nextWidths.get(key)?.width ?? 0) +
                                        extraWidth +
                                        (index < remainder ? 1 : 0),
                                ]),
                            );
                        }
                    }
                }
                if (!changed && nextFill === current.fill) {
                    return current;
                }
                return { queryKey, pathKey, widths: nextWidths, fill: nextFill };
            });
        },
        [cache, columnKeySet, columnKeys, gridRef, pathKey, queryKey],
    );

    const overrideFor = React.useCallback(
        (
            columnKey: string,
        ): { readonly width?: number; readonly minWidth?: number; readonly maxWidth?: number } => {
            const activeResizer = hold?.columnKey === columnKey;
            const fillWidth = fill.get(columnKey);
            let heldWidth: number | undefined;
            if (hold && !activeResizer) {
                heldWidth =
                    hold.widths.get(columnKey) ??
                    Math.max(columnWidths.get(columnKey)?.width ?? 50, fillWidth ?? 0);
            }
            const width = columnWidths.get(columnKey);
            let minWidth: number | undefined;
            if (hold) {
                minWidth = heldWidth;
            } else if (width?.type !== 'resized') {
                minWidth = fillWidth;
            }
            return {
                width: heldWidth,
                minWidth,
                // A fill minimum above 320 intentionally makes RDG ignore the lower content-fit max.
                maxWidth:
                    activeResizer || (!hold && width?.type === 'resized')
                        ? undefined
                        : (heldWidth ?? AUTO_COLUMN_MAX_WIDTH),
            };
        },
        [columnWidths, fill, hold],
    );

    React.useEffect(() => {
        if (cache.queryKey !== state.queryKey) {
            return;
        }
        const manualWidths = new Map(
            [...state.widths].filter(([, width]) => width.type === 'resized'),
        );
        if (manualWidths.size === 0) {
            cache.byPath.delete(state.pathKey);
        } else {
            cache.byPath.set(state.pathKey, manualWidths);
        }
    }, [cache, state]);

    React.useEffect(() => {
        if (!attached) {
            if (releaseTimerRef.current !== undefined) {
                clearTimeout(releaseTimerRef.current);
                releaseTimerRef.current = undefined;
            }
            holdRef.current = undefined;
            setHold(undefined);
            return;
        }
        const grid = gridRef.current?.element;
        const ownerWindow = grid?.ownerDocument.defaultView;
        if (!grid || !ownerWindow) {
            return;
        }

        function columnKeyForHeader(header: Element): string | undefined {
            const columnIndex = Number(header.getAttribute('aria-colindex')) - 1;
            if (!Number.isInteger(columnIndex) || columnIndex < 0) {
                return undefined;
            }
            return columnKeys[columnIndex];
        }

        function clearReleaseTimer(): void {
            if (releaseTimerRef.current !== undefined) {
                ownerWindow?.clearTimeout(releaseTimerRef.current);
                releaseTimerRef.current = undefined;
            }
        }

        function startHold(target: EventTarget | null): void {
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
            clearReleaseTimer();
            const heldWidths = new Map<string, number>();
            for (const renderedHeader of grid.querySelectorAll<HTMLElement>('[role="columnheader"]')) {
                const key = columnKeyForHeader(renderedHeader);
                if (key !== undefined && key !== resizingColumnKey) {
                    heldWidths.set(key, renderedHeader.getBoundingClientRect().width);
                }
            }
            const nextHold = { columnKey: resizingColumnKey, widths: heldWidths };
            holdRef.current = nextHold;
            flushSync(() => {
                setHold(nextHold);
            });
        }

        function releaseHold(): void {
            if (holdRef.current === undefined) {
                return;
            }
            clearReleaseTimer();
            releaseTimerRef.current = ownerWindow?.setTimeout(() => {
                holdRef.current = undefined;
                setHold(undefined);
                releaseTimerRef.current = undefined;
            }, 0);
        }

        function onPointerDown(event: PointerEvent): void {
            if (
                event.button === 0 &&
                event.target instanceof Element &&
                event.target.closest('.rdg-resize-handle') !== null
            ) {
                startHold(event.target);
            }
        }

        function onDoubleClick(event: MouseEvent): void {
            if (
                event.button === 0 &&
                event.target instanceof Element &&
                event.target.closest('.rdg-resize-handle') !== null
            ) {
                startHold(event.target);
                releaseHold();
            }
        }

        function onKeyDown(event: KeyboardEvent): void {
            if (
                (event.ctrlKey || event.metaKey) &&
                (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
            ) {
                startHold(event.target);
            }
        }

        const eventOptions = { capture: true };
        const ownerDocument = grid.ownerDocument;
        ownerDocument.addEventListener('pointerdown', onPointerDown, eventOptions);
        ownerDocument.addEventListener('pointerup', releaseHold, eventOptions);
        ownerDocument.addEventListener('pointercancel', releaseHold, eventOptions);
        ownerDocument.addEventListener('dblclick', onDoubleClick, eventOptions);
        ownerDocument.addEventListener('keydown', onKeyDown, eventOptions);
        ownerWindow.addEventListener('keyup', releaseHold, true);
        return () => {
            clearReleaseTimer();
            holdRef.current = undefined;
            setHold(undefined);
            ownerDocument.removeEventListener('pointerdown', onPointerDown, eventOptions);
            ownerDocument.removeEventListener('pointerup', releaseHold, eventOptions);
            ownerDocument.removeEventListener('pointercancel', releaseHold, eventOptions);
            ownerDocument.removeEventListener('dblclick', onDoubleClick, eventOptions);
            ownerDocument.removeEventListener('keydown', onKeyDown, eventOptions);
            ownerWindow.removeEventListener('keyup', releaseHold, true);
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
                if (
                    previousInlineSize !== undefined &&
                    Math.abs(inlineSize - previousInlineSize) > 0.5
                ) {
                    setState((current) => {
                        if (current.queryKey !== queryKey || current.pathKey !== pathKey) {
                            return current;
                        }
                        const widths = new Map(
                            [...current.widths].filter(([, width]) => width.type === 'resized'),
                        );
                        return widths.size === current.widths.size
                            ? current.fill.size === 0
                                ? current
                                : { ...current, fill: emptyFill }
                            : { queryKey, pathKey, widths, fill: emptyFill };
                    });
                }
                previousInlineSize = inlineSize;
            }
        });
        observer.observe(grid);
        return () => observer.disconnect();
    }, [attached, gridRef, pathKey, queryKey]);

    return { columnWidths, onColumnWidthsChange, overrideFor };
}
