/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as React from 'react';
import { type DataGridHandle } from 'react-data-grid';

export type FocusedCellText = (rowIdx: number, columnIdx: number) => string | undefined;

export function useFocusedCellCopyFallback(
    gridRef: React.RefObject<DataGridHandle | null>,
    cellText: FocusedCellText,
): void {
    React.useEffect(() => {
        const handleCopy = (event: Event): void => {
            const grid = gridRef.current?.element;
            const clipboardData = (event as ClipboardEvent).clipboardData;
            if (
                event.defaultPrevented ||
                !grid ||
                (event.target instanceof Node && grid.contains(event.target)) ||
                !clipboardData
            ) {
                return;
            }
            const activeElement = document.activeElement;
            if (
                !(activeElement instanceof HTMLElement) ||
                activeElement.getAttribute('role') !== 'gridcell' ||
                !grid.contains(activeElement)
            ) {
                return;
            }
            // Both grids have one header row and no summaries, so data rows begin at aria-rowindex 2.
            const rowIdx = Number(activeElement.parentElement?.getAttribute('aria-rowindex')) - 2;
            const columnIdx = Number(activeElement.getAttribute('aria-colindex')) - 1;
            if (
                !Number.isInteger(rowIdx) ||
                rowIdx < 0 ||
                !Number.isInteger(columnIdx) ||
                columnIdx < 0
            ) {
                return;
            }
            const text = cellText(rowIdx, columnIdx);
            if (text === undefined) {
                return;
            }
            event.preventDefault();
            clipboardData.setData('text/plain', text);
        };

        document.addEventListener('copy', handleCopy);
        return (): void => document.removeEventListener('copy', handleCopy);
    }, [gridRef, cellText]);
}
