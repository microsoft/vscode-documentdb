/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect } from 'react';

/**
 * Custom hook that selectively prevents context menus based on element selectors.
 * Allows context menus in Monaco editor elements and on grid column headers that carry a
 * `data-vscode-context` payload (stamped by a capture-phase listener before this bubble-phase
 * listener runs), so VS Code can show its native webview menu there. Context menus are
 * prevented everywhere else, including ordinary data cells and other UI elements.
 *
 * Additional editor selectors can be added to the allowlist as needed.
 */
/**
 * List of allowed selectors for context menus in the Monaco editor.
 * Update this list as needed to accommodate future editor changes.
 */
const ALLOWED_SELECTORS = [
    '.monaco-editor',
    '.monaco-editor-background',
    '.view-lines',
    '.monaco-scrollable-element',
    '.monaco-mouse-cursor-text',
    // Add other editor selectors here as needed
];

export const useSelectiveContextMenuPrevention = (): void => {
    useEffect(() => {
        const allowedSelectors = ALLOWED_SELECTORS;

        const handleContextMenu = (e: MouseEvent): void => {
            const target = e.target as HTMLElement;

            // Check if target is within any allowed element
            const isInAllowedElement = allowedSelectors.some((selector) => target.closest(selector) !== null);

            const hasNativeWebviewMenu = target.closest('[role="columnheader"][data-vscode-context]') !== null;

            if (!isInAllowedElement && !hasNativeWebviewMenu) {
                e.preventDefault();
            }
        };

        document.addEventListener('contextmenu', handleContextMenu);

        return () => {
            document.removeEventListener('contextmenu', handleContextMenu);
        };
    }, []);
};
