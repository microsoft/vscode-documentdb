/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export const COLLECTION_VIEW_COLUMN_CONTEXT_MENU_COMMANDS = {
    resize: 'vscode-documentdb.command.collectionView.column.resize',
    resizeByContent: 'vscode-documentdb.command.collectionView.column.resizeByContent',
} as const;

export type CollectionViewColumnContextMenuCommandId =
    (typeof COLLECTION_VIEW_COLUMN_CONTEXT_MENU_COMMANDS)[keyof typeof COLLECTION_VIEW_COLUMN_CONTEXT_MENU_COMMANDS];

export type CollectionViewColumnView = 'table' | 'tree';

/** Upper bound for exact and content-fitted column widths, in CSS pixels. */
export const MAX_COLUMN_WIDTH = 2000;

/** The `data-vscode-context` payload on a Results column header. */
export interface CollectionViewColumnContextMenuContext {
    readonly preventDefaultContextMenuItems: true;
    readonly collectionViewColumnHeader: true;
    readonly collectionViewSessionId: string;
    readonly collectionViewColumnView: CollectionViewColumnView;
    readonly collectionViewColumnKey: string;
    readonly collectionViewColumnLabel: string;
    readonly collectionViewColumnWidth: number;
}

export interface CollectionViewColumnResizeMessage {
    readonly type: 'collectionView.columnResize';
    readonly action: 'resize' | 'resizeByContent';
    readonly columnKey: string;
    readonly view: CollectionViewColumnView;
    /** `undefined` means the exact-width prompt was cancelled. */
    readonly width?: number;
}

export function isCollectionViewColumnResizeMessage(value: unknown): value is CollectionViewColumnResizeMessage {
    if (typeof value !== 'object' || value === null) {
        return false;
    }

    const message = value as Partial<CollectionViewColumnResizeMessage>;
    return (
        message.type === 'collectionView.columnResize' &&
        (message.action === 'resize' || message.action === 'resizeByContent') &&
        typeof message.columnKey === 'string' &&
        (message.view === 'table' || message.view === 'tree') &&
        (message.width === undefined || typeof message.width === 'number')
    );
}
