/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as React from 'react';
import { type DataGridHandle } from 'react-data-grid';
import {
    type CollectionViewColumnContextMenuContext,
    type CollectionViewColumnView,
    isCollectionViewColumnResizeMessage,
    MAX_COLUMN_WIDTH,
} from './collectionViewColumnContextMenu';

export interface CollectionViewColumnHeader {
    readonly key: string;
    readonly label: string;
    readonly minWidth: number;
}

interface UseCollectionViewColumnHeaderActionsOptions {
    readonly gridRef: React.RefObject<DataGridHandle | null>;
    readonly sessionId: string;
    readonly view: CollectionViewColumnView;
    readonly columns: readonly CollectionViewColumnHeader[];
    readonly resizeColumn: (columnKey: string, width: number) => void;
    readonly commitFittedWidth: (columnKey: string, width: number) => void;
}

function columnIndexOf(element: Element): number {
    return Number(element.getAttribute('aria-colindex')) - 1;
}

function findHeader(grid: HTMLElement, columnIndex: number): HTMLElement | undefined {
    return [...grid.querySelectorAll<HTMLElement>('[role="columnheader"]')].find(
        (header) => columnIndexOf(header) === columnIndex,
    );
}

export function useCollectionViewColumnHeaderActions({
    gridRef,
    sessionId,
    view,
    columns,
    resizeColumn,
    commitFittedWidth,
}: UseCollectionViewColumnHeaderActionsOptions): void {
    const latestRef = React.useRef({ sessionId, view, columns });
    React.useLayoutEffect(() => {
        latestRef.current = { sessionId, view, columns };
    }, [columns, sessionId, view]);

    // RDG virtualizes headers, so their context is stamped on demand. Body cells already have it.
    const listenerRef = React.useRef<{ readonly grid: HTMLElement; readonly dispose: () => void } | undefined>(
        undefined,
    );
    const menuFocusTargetRef = React.useRef<(() => HTMLElement | undefined) | undefined>(undefined);
    React.useEffect(() => {
        const grid = gridRef.current?.element ?? undefined;
        if (listenerRef.current?.grid === grid) {
            return;
        }
        listenerRef.current?.dispose();
        listenerRef.current = undefined;
        if (!grid) {
            return;
        }

        const handleContextMenu = (event: MouseEvent): void => {
            menuFocusTargetRef.current = undefined;
            const target = event.target;
            if (!(target instanceof Element)) {
                return;
            }
            const header = target.closest<HTMLElement>('[role="columnheader"]');
            if (!header || !grid.contains(header)) {
                const cell = target.closest('[role="gridcell"][data-vscode-context]');
                const focused = grid.ownerDocument.activeElement;
                if (
                    cell &&
                    grid.contains(cell) &&
                    focused instanceof HTMLElement &&
                    grid.contains(focused) &&
                    focused.matches('[role="gridcell"], [role="columnheader"]')
                ) {
                    // A pointer menu can target a different cell; preserve keyboard focus, not the menu target.
                    const context = focused.dataset.vscodeContext;
                    menuFocusTargetRef.current = () =>
                        grid.contains(focused) && focused.dataset.vscodeContext === context ? focused : undefined;
                }
                return;
            }
            const latest = latestRef.current;
            const columnIndex = columnIndexOf(header);
            const column = latest.columns[columnIndex];
            if (!column) {
                delete header.dataset.vscodeContext;
                delete header.dataset.collectionViewColumnKey;
                return;
            }
            const context: CollectionViewColumnContextMenuContext = {
                preventDefaultContextMenuItems: true,
                collectionViewColumnHeader: true,
                collectionViewSessionId: latest.sessionId,
                collectionViewColumnView: latest.view,
                collectionViewColumnKey: column.key,
                collectionViewColumnLabel: column.label,
                collectionViewColumnWidth: header.getBoundingClientRect().width,
            };
            header.dataset.collectionViewColumnKey = column.key;
            header.dataset.vscodeContext = JSON.stringify(context);
            menuFocusTargetRef.current = () => findHeader(grid, columnIndex);
        };

        const handleContextMenuKey = (event: KeyboardEvent): void => {
            const isMenuKey =
                (event.key === 'F10' && event.shiftKey) || (event.key === 'ContextMenu' && !event.shiftKey);
            const cell = event.target;
            if (
                !isMenuKey ||
                event.defaultPrevented ||
                event.altKey ||
                event.ctrlKey ||
                event.metaKey ||
                event.isComposing ||
                !(cell instanceof HTMLElement) ||
                grid.ownerDocument.activeElement !== cell ||
                !cell.matches('[role="gridcell"][data-vscode-context], [role="columnheader"]')
            ) {
                return;
            }

            // Desktop VS Code does not reliably emit contextmenu for focused grid targets. Dispatch one
            // at the focused target for its native menu bridge, and suppress the default to avoid duplicates.
            event.preventDefault();
            if (!event.repeat) {
                const { left, bottom } = cell.getBoundingClientRect();
                cell.dispatchEvent(
                    new MouseEvent('contextmenu', {
                        bubbles: true,
                        cancelable: true,
                        button: 2,
                        clientX: left,
                        clientY: bottom,
                    }),
                );
            }
        };

        grid.addEventListener('contextmenu', handleContextMenu, true);
        grid.addEventListener('keydown', handleContextMenuKey, true);
        listenerRef.current = {
            grid,
            dispose: (): void => {
                grid.removeEventListener('contextmenu', handleContextMenu, true);
                grid.removeEventListener('keydown', handleContextMenuKey, true);
            },
        };
    });
    React.useEffect(
        () => (): void => {
            listenerRef.current?.dispose();
            listenerRef.current = undefined;
        },
        [],
    );

    // Closing the native menu can refocus the webview with `body` active. Restore grid focus
    // only if the workbench did not already place focus somewhere else.
    React.useEffect(() => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const handleWindowFocus = (): void => {
            const getTarget = menuFocusTargetRef.current;
            menuFocusTargetRef.current = undefined;
            if (!getTarget) {
                return;
            }
            clearTimeout(timer);
            timer = setTimeout(() => {
                const grid = gridRef.current?.element;
                const active = document.activeElement;
                if (grid && (active === null || active === document.body || active === document.documentElement)) {
                    const target = getTarget();
                    if (target && grid.contains(target)) {
                        target.focus({ preventScroll: true });
                    }
                }
            }, 0);
        };

        window.addEventListener('focus', handleWindowFocus);
        return () => {
            clearTimeout(timer);
            window.removeEventListener('focus', handleWindowFocus);
        };
    }, [gridRef]);

    React.useEffect(() => {
        const handleMessage = (event: MessageEvent<unknown>): void => {
            if (!isCollectionViewColumnResizeMessage(event.data) || event.data.view !== view) {
                return;
            }
            const message = event.data;
            const columnIndex = columns.findIndex((column) => column.key === message.columnKey);
            const column = columns[columnIndex];
            const grid = gridRef.current?.element;
            if (columnIndex === -1 || !column || !grid) {
                return;
            }

            if (message.action === 'resize') {
                if (
                    message.width !== undefined &&
                    Number.isSafeInteger(message.width) &&
                    message.width >= column.minWidth &&
                    message.width <= MAX_COLUMN_WIDTH
                ) {
                    resizeColumn(column.key, message.width);
                }
            } else {
                const header = findHeader(grid, columnIndex);
                const resizeHandle = header?.querySelector<HTMLElement>('.rdg-resize-handle');
                if (header && resizeHandle) {
                    resizeHandle.dispatchEvent(
                        new MouseEvent('dblclick', { bubbles: true, cancelable: true, button: 0 }),
                    );
                    // RDG reports only changed fits; pin the rendered width when it leaves the column automatic.
                    commitFittedWidth(column.key, header.getBoundingClientRect().width);
                }
            }
            queueMicrotask(() => {
                const currentGrid = gridRef.current?.element;
                if (currentGrid) {
                    findHeader(currentGrid, columnIndex)?.focus();
                }
            });
        };

        window.addEventListener('message', handleMessage);
        return () => window.removeEventListener('message', handleMessage);
    }, [columns, commitFittedWidth, gridRef, resizeColumn, view]);
}
