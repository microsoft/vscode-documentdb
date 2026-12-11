/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect } from 'react';

/**
 * Custom hook that selectively prevents context menus based on element selectors.
 * Allows context menus in Monaco, stamped grid column headers and an optional caller-provided
 * native menu target. Context menus are prevented everywhere else.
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

export const useSelectiveContextMenuPrevention = (nativeMenuSelector?: string): void => {
    useEffect(() => {
        const allowedSelectors = nativeMenuSelector ? [...ALLOWED_SELECTORS, nativeMenuSelector] : ALLOWED_SELECTORS;

        const handleContextMenu = (e: MouseEvent): void => {
            const target = e.target;

            // Check if target is within any allowed element
            const isInAllowedElement =
                target instanceof Element && allowedSelectors.some((selector) => target.closest(selector) !== null);

            const hasNativeWebviewMenu =
                target instanceof Element && target.closest('[role="columnheader"][data-vscode-context]') !== null;

            if (!isInAllowedElement && !hasNativeWebviewMenu) {
                e.preventDefault();
            }
        };

        document.addEventListener('contextmenu', handleContextMenu);

        return () => {
            document.removeEventListener('contextmenu', handleContextMenu);
        };
    }, [nativeMenuSelector]);
};
