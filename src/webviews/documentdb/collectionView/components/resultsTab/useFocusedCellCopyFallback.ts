/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as React from 'react';
import { type DataGridHandle } from 'react-data-grid';
import { type GridCellAddress } from '../../../../../utils/documentGrid/types';

type CopyTarget = { readonly label: string } | { readonly address: GridCellAddress };

interface FocusedPosition {
    readonly rowIdx: number;
    readonly columnIdx: number;
}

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
    copyTarget: (rowIdx: number, columnIdx: number) => CopyTarget | undefined,
    copyValue?: (address: GridCellAddress) => void,
): void {
    React.useEffect(() => {
        function focusedPosition(target: EventTarget | null): FocusedPosition | undefined {
            const grid = gridRef.current?.element;
            if (!grid) {
                return undefined;
            }
            const doc = grid.ownerDocument;
            const activeElement = doc.activeElement;
            if (
                !(activeElement instanceof HTMLElement) ||
                !grid.contains(activeElement) ||
                (target !== doc.body &&
                    target !== doc.documentElement &&
                    target !== doc &&
                    (!(target instanceof Element) ||
                        !grid.contains(target) ||
                        target.closest('input, textarea, [contenteditable], [role="textbox"]')))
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
            const position = !event.defaultPrevented && focusedPosition(event.target);
            if (!position) {
                return;
            }
            const target = copyTarget(position.rowIdx, position.columnIdx);
            if (target && 'label' in target) {
                if (event.clipboardData) {
                    event.clipboardData.setData('text/plain', target.label);
                    event.preventDefault();
                }
            } else {
                // Chromium commits an empty clipboard if Copy is cancelled without supplying data.
                // With no selection, its default is a no-op while the host resolves the address.
                const selection = document.getSelection();
                if (selection && !selection.isCollapsed) {
                    selection.removeAllRanges();
                }
                if (target) {
                    copyValue?.(target.address);
                }
            }
        }

        function handleValueShortcut(event: KeyboardEvent): void {
            if (
                event.defaultPrevented ||
                !event.altKey ||
                !event.shiftKey ||
                event.ctrlKey ||
                event.metaKey ||
                (event.code !== 'KeyC' && event.key.toLowerCase() !== 'c')
            ) {
                return;
            }
            const position = focusedPosition(event.target);
            const target = position && copyTarget(position.rowIdx, position.columnIdx);
            if (target && 'address' in target && copyValue) {
                event.preventDefault();
                if (!event.repeat) {
                    copyValue(target.address);
                }
            }
        }

        // VS Code can dispatch Copy at body instead of the grid. A single native listener handles both.
        document.addEventListener('copy', handleCopy);
        document.addEventListener('keydown', handleValueShortcut);
        return (): void => {
            document.removeEventListener('copy', handleCopy);
            document.removeEventListener('keydown', handleValueShortcut);
        };
    }, [gridRef, copyTarget, copyValue]);
}
