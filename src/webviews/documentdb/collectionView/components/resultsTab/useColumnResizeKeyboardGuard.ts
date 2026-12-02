/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as React from 'react';
import { type DataGridHandle } from 'react-data-grid';

export function isColumnResizeShortcut(event: KeyboardEvent): boolean {
    return (
        event.ctrlKey !== event.metaKey &&
        !event.shiftKey &&
        !event.altKey &&
        (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
    );
}

export function useColumnResizeKeyboardGuard(gridRef: React.RefObject<DataGridHandle | null>): void {
    React.useEffect(() => {
        function onKeyDown(event: KeyboardEvent): void {
            if (
                !(event.ctrlKey || event.metaKey) ||
                (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') ||
                isColumnResizeShortcut(event) ||
                !(event.target instanceof Element)
            ) {
                return;
            }
            const header = event.target.closest('[role="columnheader"]');
            if (header && gridRef.current?.element?.contains(header)) {
                // RDG ignores extra modifiers; stop its handler without cancelling native shortcuts.
                event.stopPropagation();
            }
        }

        document.addEventListener('keydown', onKeyDown, true);
        return (): void => document.removeEventListener('keydown', onKeyDown, true);
    }, [gridRef]);
}
