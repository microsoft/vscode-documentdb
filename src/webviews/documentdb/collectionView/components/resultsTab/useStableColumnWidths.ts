/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as React from 'react';
import { flushSync } from 'react-dom';
import { type ColumnWidths, type DataGridHandle } from 'react-data-grid';

export const AUTO_COLUMN_MAX_WIDTH = 320;

export interface StableColumnWidths {
    readonly columnWidths: ColumnWidths;
    readonly onColumnWidthsChange: (widths: ColumnWidths) => void;
    readonly overrideFor: (columnKey: string) => {
        readonly width?: number;
        readonly maxWidth?: number;
    };
}

interface WidthState {
    readonly scopeKey: string;
    readonly widths: ColumnWidths;
}

interface ResizeHold {
    readonly columnKey: string;
    readonly widths: ReadonlyMap<string, number>;
}

const emptyColumnWidths: ColumnWidths = new Map();

export function useStableColumnWidths(
    gridRef: React.RefObject<DataGridHandle | null>,
    columnKeys: readonly string[],
    scopeKey: string,
    attached: boolean,
): StableColumnWidths {
    const [state, setState] = React.useState<WidthState>({
        scopeKey,
        widths: emptyColumnWidths,
    });
    const [hold, setHold] = React.useState<ResizeHold | undefined>(undefined);
    const releaseTimerRef = React.useRef<number | undefined>(undefined);
    const holdRef = React.useRef<ResizeHold | undefined>(undefined);
    const gridElementRef = React.useRef<HTMLDivElement | undefined>(undefined);
    const columnKeySet = React.useMemo(() => new Set(columnKeys), [columnKeys]);
    const columnWidths = state.scopeKey === scopeKey ? state.widths : emptyColumnWidths;

    React.useLayoutEffect(() => {
        if (gridRef.current?.element) {
            gridElementRef.current = gridRef.current.element;
        }
    });

    React.useEffect(() => {
        setState((current) =>
            current.scopeKey === scopeKey ? current : { scopeKey, widths: emptyColumnWidths },
        );
        if (releaseTimerRef.current !== undefined) {
            clearTimeout(releaseTimerRef.current);
            releaseTimerRef.current = undefined;
        }
        holdRef.current = undefined;
        setHold(undefined);
    }, [scopeKey]);

    const onColumnWidthsChange = React.useCallback(
        (widths: ColumnWidths): void => {
            const liveGridElement = gridRef.current?.element;
            if (liveGridElement) {
                gridElementRef.current = liveGridElement;
            }
            const gridElement = liveGridElement ?? gridElementRef.current;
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
                const nextWidths = new Map(current.scopeKey === scopeKey ? current.widths : []);
                let changed = current.scopeKey !== scopeKey;
                for (const [key, width] of widths) {
                    if (!columnKeySet.has(key)) {
                        continue;
                    }
                    const measuringCellPresent =
                        width.type === 'resized' ||
                        measuringCellKeys === undefined ||
                        measuringCellKeys.has(key);
                    if (!measuringCellPresent) {
                        continue;
                    }
                    const previous = nextWidths.get(key);
                    if (previous?.type !== width.type || previous.width !== width.width) {
                        nextWidths.set(key, width);
                        changed = true;
                    }
                }
                return changed ? { scopeKey, widths: nextWidths } : current;
            });
        },
        [columnKeySet, gridRef, scopeKey],
    );

    const overrideFor = React.useCallback(
        (columnKey: string): { readonly width?: number; readonly maxWidth?: number } => {
            const heldWidth = hold?.columnKey === columnKey ? undefined : hold?.widths.get(columnKey);
            const width = columnWidths.get(columnKey);
            return {
                width: heldWidth,
                maxWidth:
                    hold?.columnKey === columnKey || width?.type === 'resized'
                        ? undefined
                        : AUTO_COLUMN_MAX_WIDTH,
            };
        },
        [columnWidths, hold],
    );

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
                        if (current.scopeKey !== scopeKey) {
                            return current;
                        }
                        const widths = new Map(
                            [...current.widths].filter(([, width]) => width.type === 'resized'),
                        );
                        return widths.size === current.widths.size ? current : { scopeKey, widths };
                    });
                }
                previousInlineSize = inlineSize;
            }
        });
        observer.observe(grid);
        return () => observer.disconnect();
    }, [attached, gridRef, scopeKey]);

    return { columnWidths, onColumnWidthsChange, overrideFor };
}
