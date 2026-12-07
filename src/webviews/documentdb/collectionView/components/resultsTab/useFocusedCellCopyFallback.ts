/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as React from 'react';
import { type DataGridHandle } from 'react-data-grid';
import { type GridCellAddress } from '../../../../../utils/documentGrid/types';

interface FocusedPosition {
    readonly rowIdx: number;
    readonly columnIdx: number;
}

export interface ValueCopyStart {
    readonly placeholder?: string;
}

export type FocusedCellCopy =
    | { readonly kind: 'label'; readonly text: string }
    | { readonly kind: 'value'; readonly placeholder?: string };

export function gridCellCopyContext(sessionId: string, address: GridCellAddress): string {
    return JSON.stringify({
        preventDefaultContextMenuItems: true,
        collectionViewCopyKind: address.view === 'table' ? 'value' : address.column,
        collectionViewSessionId: sessionId,
        ...address,
    });
}

export function useFocusedCellCopy(
    gridRef: React.RefObject<DataGridHandle | null>,
    resolveCopy: (rowIdx: number, columnIdx: number) => FocusedCellCopy | undefined,
): void {
    React.useLayoutEffect(() => {
        function focusedPosition(): FocusedPosition | undefined {
            const grid = gridRef.current?.element;
            if (!grid) {
                return undefined;
            }
            // Ownership follows focus, not the event target: Chromium dispatches Copy at the element
            // holding the last text selection, such as the query editor's textarea after it lost focus,
            // because focusing a `user-select: none` cell does not move the selection.
            const activeElement = grid.ownerDocument.activeElement;
            if (
                !(activeElement instanceof HTMLElement) ||
                !grid.contains(activeElement) ||
                activeElement.closest('input, textarea, [contenteditable], [role="textbox"], .monaco-editor')
            ) {
                return undefined;
            }
            const role = activeElement.getAttribute('role');
            if (role !== 'columnheader' && role !== 'gridcell') {
                return undefined;
            }
            // Both grids have one header row and no summaries; the header is at RDG row -1.
            const rowIdx =
                role === 'columnheader' ? -1 : Number(activeElement.parentElement?.getAttribute('aria-rowindex')) - 2;
            const columnIdx = Number(activeElement.getAttribute('aria-colindex')) - 1;
            if (
                !Number.isInteger(columnIdx) ||
                columnIdx < 0 ||
                (role === 'gridcell' && (!Number.isInteger(rowIdx) || rowIdx < 0))
            ) {
                return undefined;
            }
            return { rowIdx, columnIdx };
        }

        function handleCopy(event: ClipboardEvent): void {
            const position = !event.defaultPrevented && focusedPosition();
            if (!position) {
                return;
            }
            // Keep a stale-selection target (e.g. Monaco, which copies its current line) from handling it.
            event.stopPropagation();
            const copy = resolveCopy(position.rowIdx, position.columnIdx);
            if (copy === undefined) {
                // Leave native Copy a no-op, not an empty or unrelated selection write.
                gridRef.current?.element?.ownerDocument.getSelection()?.removeAllRanges();
                return;
            }
            if (copy.kind === 'value') {
                if (copy.placeholder !== undefined) {
                    event.clipboardData?.setData('text/plain', copy.placeholder);
                }
                event.preventDefault();
            } else if (event.clipboardData) {
                event.clipboardData.setData('text/plain', copy.text);
                event.preventDefault();
            }
        }

        // Capture at the document so the grid owns Copy before any listener on the dispatch target runs.
        document.addEventListener('copy', handleCopy, true);
        return (): void => {
            document.removeEventListener('copy', handleCopy, true);
        };
    }, [gridRef, resolveCopy]);
}
